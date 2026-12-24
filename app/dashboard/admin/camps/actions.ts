'use server';

import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import Razorpay from 'razorpay';
import { sendCampDevoteeWelcomeAccountEmail, dispatchEmail, sendCampTransferRejectedPocEmail, sendCampTransferCorrectionEmail, sendCampAccommodationCorrectionEmail, sendCampSpotRegistrationInviteEmail } from '@/lib/utils/email';
import { isCampEligibleForSpotRegistration } from '@/lib/camps/spot-registration';
import { ensureAccommodationCorrectionSchema, isPassReleaseEligible, getAlreadyPaidAmount } from '@/lib/camps/accommodation-correction';
import { ensureRegistrationDeskSchema } from '@/lib/camps/registration-desk';
import { expireStaleExtensionAllowances } from '@/lib/camps/extension';
import { normalizeToIsoDate } from '@/lib/camps/guest-passes';
import { ensureGuestPassesSchema } from '@/lib/camps/guest-passes-db';

import pool, { query } from '@/lib/db';
import { getAuthUserFromCookies } from '@/lib/supabase/admin';
import { Camp, CampRegistration, CampRefundRequest, CampAuditTransaction, CampAdminAllocation } from '@/types';
import { buildMealMatrix, sortMealDays, parseMealDayToIso, calculateDynamicCampCost, isCampLateFeeActive } from '@/lib/camp-cost';
import { calculateCampRefundForRegistrations } from '@/lib/camp-refund';
import { revalidatePath } from 'next/cache';
import { autoCompleteCampOrderRegistration } from '@/lib/camps/auto-register';
import { buildCampDates, matchCampDateToIndex } from '@/lib/utils/camp-capacity';

/**
 * Verify if the caller is an authorized admin (Super Admin / Higher Admin / Event Admin)
 */
async function verifyAdminAuth() {
  const user = await getAuthUserFromCookies();
  if (!user) {
    throw new Error('Unauthorized: Authentication required');
  }

  const uRes = await query('SELECT role FROM users WHERE id = $1', [user.id]);
  if (uRes.rows.length === 0) {
    throw new Error('User record not found');
  }

  const role = uRes.rows[0].role;
  const roles = (Array.isArray(role) ? role : [role])
    .map((r: any) => Number(r))
    .filter((r: number) => !isNaN(r));

  const isSuperAdmin = roles.includes(8) || (Array.isArray(role) && role.includes('super_admin' as any));
  const isHigherAdmin = isSuperAdmin || roles.some((r: number) => [9, 10, 11, 12, 13, 14, 15, 16, 17, 21, 30].includes(r));

  // Check assigned camp allocations
  const allocRes = await query(
    'SELECT camp_id, permission_type FROM camp_admin_allocations WHERE user_id = $1',
    [user.id]
  );
  const campAllocations = allocRes.rows as { camp_id: string; permission_type: 'attendance' | 'refunds' | 'both' | 'scan_pass' | 'prasadam' | 'payment_approvals' | 'spot_registration' | 'registration_desk' | 'journey_prasadam' }[];

  if (!isHigherAdmin && campAllocations.length === 0) {
    throw new Error('Forbidden: Super Admin or Camp Coordinator privileges required');
  }

  return { user, isSuperAdmin, isHigherAdmin, campAllocations };
}

/**
 * Get all camps with summary stats (total registrations count, total revenue)
 * Super Admins see all camps; assigned coordinators see only their allocated camps.
 */
export async function getCampsAction() {
  try {
    const { isSuperAdmin, campAllocations } = await verifyAdminAuth();

    let sql = `
      SELECT 
        c.*,
        COUNT(r.id)::int AS registration_count,
        COALESCE(SUM(r.total_cost), 0)::numeric AS total_revenue
      FROM camps c
      LEFT JOIN camp_registrations r ON r.camp_id = c.id
    `;

    const params: any[] = [];
    if (!isSuperAdmin) {
      if (campAllocations.length === 0) {
        return { success: true, camps: [] };
      }
      const allowedCampIds = campAllocations.map(a => a.camp_id);
      sql += ` WHERE c.id = ANY($1::uuid[]) `;
      params.push(allowedCampIds);
    }

    sql += `
      GROUP BY c.id
      ORDER BY c.created_at DESC
    `;

    const res = await query(sql, params);

    // Attach user permissions to each camp (supporting multiple concurrent roles)
    const campsWithPermissions = res.rows.map((camp: any) => {
      if (isSuperAdmin) {
        return {
          ...camp,
          user_permission: 'both',
          user_permissions: ['attendance', 'refunds', 'prasadam', 'scan_pass', 'payment_approvals', 'journey_prasadam', 'both']
        };
      }
      const allocs = campAllocations.filter(a => a.camp_id === camp.id);
      const perms = allocs.map(a => a.permission_type);
      const primary = perms.includes('both')
        ? 'both'
        : (perms.includes('attendance') && perms.includes('refunds'))
          ? 'both'
          : perms[0] || 'attendance';

      return {
        ...camp,
        user_permission: primary,
        user_permissions: perms.length > 0 ? perms : [primary]
      };
    });

    return { success: true, camps: campsWithPermissions as (Camp & { registration_count: number; total_revenue: number; user_permission?: string; user_permissions?: string[] })[] };
  } catch (error: any) {
    console.error('getCampsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get a single camp by ID or Slug (Public / Admin)
 */
export async function getCampBySlugAction(slug: string) {
  try {
    const res = await query('SELECT * FROM camps WHERE slug = $1', [slug]);
    if (res.rows.length === 0) {
      return { success: false, error: 'Camp not found' };
    }
    return { success: true, camp: res.rows[0] as Camp };
  } catch (error: any) {
    console.error('getCampBySlugAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Create a new camp
 */
export async function createCampAction(data: Omit<Camp, 'id' | 'created_at' | 'updated_at'>) {
  try {
    const { isSuperAdmin, isHigherAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin && !isHigherAdmin) {
      throw new Error('Forbidden: Super Admin privileges required to create camps');
    }

    // Generate unique slug if not provided
    const slug = data.slug
      ? data.slug.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '')
      : data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');

    const checkRes = await query('SELECT id FROM camps WHERE slug = $1', [slug]);
    if (checkRes.rows.length > 0) {
      throw new Error(`A camp with slug "${slug}" already exists. Please choose a different title or slug.`);
    }

    // Ensure camp columns exist if migration 043 / 055 was not manually executed yet
    try {
      await query(`
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS poster_url TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS criteria_message TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS banner_message TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS require_poc BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS default_poc_name TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS default_poc_contact TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS email_instructions TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS email_links JSONB DEFAULT '[]'::jsonb;
      `);
    } catch (e: any) {
      console.warn('Notice: DDL auto-check for camp poster/poc/email columns:', e?.message);
    }

    let res;
    try {
      const sql = `
        INSERT INTO camps (
          slug, title, description, venue, status,
          start_date, end_date,
          registration_start_date, late_fee_start_date, registration_deadline,
          late_fee, tracks, participant_types, meal_pricing,
          accommodation_pricing, special_waivers, payment_config, refund_config,
          eligible_centers, poster_url, criteria_message, banner_message,
          require_poc, default_poc_name, default_poc_contact,
          email_instructions, email_links
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7,
          $8, $9, $10,
          $11, $12, $13, $14,
          $15, $16, $17, $18,
          $19, $20, $21, $22,
          $23, $24, $25,
          $26, $27
        ) RETURNING *
      `;

      res = await query(sql, [
        slug,
        data.title,
        data.description || null,
        data.venue || 'Central VOICE, Pune',
        data.status || 'draft',
        data.start_date,
        data.end_date,
        data.registration_start_date || null,
        data.late_fee_start_date || null,
        data.registration_deadline || null,
        data.late_fee || 0,
        JSON.stringify(data.tracks || []),
        JSON.stringify(data.participant_types || []),
        JSON.stringify(data.meal_pricing || []),
        JSON.stringify(data.accommodation_pricing || {}),
        JSON.stringify(data.special_waivers || {}),
        JSON.stringify(data.payment_config || {}),
        JSON.stringify(data.refund_config || {}),
        JSON.stringify(data.eligible_centers || []),
        data.poster_url || null,
        data.criteria_message || null,
        data.banner_message || null,
        Boolean(data.require_poc),
        data.default_poc_name || null,
        data.default_poc_contact || null,
        data.email_instructions || null,
        JSON.stringify(data.email_links || [])
      ]);
    } catch (insertErr: any) {
      if (
        insertErr?.message?.includes('poster_url') ||
        insertErr?.message?.includes('criteria_message') ||
        insertErr?.message?.includes('banner_message')
      ) {
        console.warn('Falling back to INSERT without poster columns:', insertErr?.message);
        const fallbackSql = `
          INSERT INTO camps (
            slug, title, description, venue, status,
            start_date, end_date,
            registration_start_date, late_fee_start_date, registration_deadline,
            late_fee, tracks, participant_types, meal_pricing,
            accommodation_pricing, special_waivers, payment_config, refund_config,
            eligible_centers
          ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7,
            $8, $9, $10,
            $11, $12, $13, $14,
            $15, $16, $17, $18,
            $19
          ) RETURNING *
        `;
        res = await query(fallbackSql, [
          slug,
          data.title,
          data.description || null,
          data.venue || 'Central VOICE, Pune',
          data.status || 'draft',
          data.start_date,
          data.end_date,
          data.registration_start_date || null,
          data.late_fee_start_date || null,
          data.registration_deadline || null,
          data.late_fee || 0,
          JSON.stringify(data.tracks || []),
          JSON.stringify(data.participant_types || []),
          JSON.stringify(data.meal_pricing || []),
          JSON.stringify(data.accommodation_pricing || {}),
          JSON.stringify(data.special_waivers || {}),
          JSON.stringify(data.payment_config || {}),
          JSON.stringify(data.refund_config || {}),
          JSON.stringify(data.eligible_centers || [])
        ]);
      } else {
        throw insertErr;
      }
    }

    revalidatePath('/dashboard/admin/camps');
    return { success: true, camp: res.rows[0] as Camp };
  } catch (error: any) {
    console.error('createCampAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Update an existing camp
 */
export async function updateCampAction(id: string, data: Partial<Camp>) {
  try {
    const { isSuperAdmin, isHigherAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin && !isHigherAdmin) {
      throw new Error('Forbidden: Super Admin privileges required to update camp configurations');
    }

    // Ensure camp columns exist if migration 043 / 055 was not manually executed yet
    try {
      await query(`
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS poster_url TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS criteria_message TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS banner_message TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS require_poc BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS default_poc_name TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS default_poc_contact TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS email_instructions TEXT;
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS email_links JSONB DEFAULT '[]'::jsonb;
      `);
    } catch (e: any) {
      console.warn('Notice: DDL auto-check for camp poster/poc/email columns:', e?.message);
    }

    let res;
    try {
      const sql = `
        UPDATE camps SET
          title = COALESCE($1, title),
          description = COALESCE($2, description),
          venue = COALESCE($3, venue),
          status = COALESCE($4, status),
          start_date = COALESCE($5, start_date),
          end_date = COALESCE($6, end_date),
          registration_start_date = $7,
          late_fee_start_date = $8,
          registration_deadline = $9,
          late_fee = COALESCE($10, late_fee),
          tracks = COALESCE($11, tracks),
          participant_types = COALESCE($12, participant_types),
          meal_pricing = COALESCE($13, meal_pricing),
          accommodation_pricing = COALESCE($14, accommodation_pricing),
          special_waivers = COALESCE($15, special_waivers),
          payment_config = COALESCE($16, payment_config),
          refund_config = COALESCE($17, refund_config),
          eligible_centers = COALESCE($18, eligible_centers),
          poster_url = COALESCE($19, poster_url),
          criteria_message = COALESCE($20, criteria_message),
          banner_message = COALESCE($21, banner_message),
          require_poc = COALESCE($22, require_poc),
          default_poc_name = COALESCE($23, default_poc_name),
          default_poc_contact = COALESCE($24, default_poc_contact),
          email_instructions = COALESCE($25, email_instructions),
          email_links = COALESCE($26, email_links),
          updated_at = NOW()
        WHERE id = $27
        RETURNING *
      `;

      res = await query(sql, [
        data.title,
        data.description,
        data.venue,
        data.status,
        data.start_date,
        data.end_date,
        data.registration_start_date ?? null,
        data.late_fee_start_date ?? null,
        data.registration_deadline ?? null,
        data.late_fee,
        data.tracks ? JSON.stringify(data.tracks) : null,
        data.participant_types ? JSON.stringify(data.participant_types) : null,
        data.meal_pricing ? JSON.stringify(data.meal_pricing) : null,
        data.accommodation_pricing ? JSON.stringify(data.accommodation_pricing) : null,
        data.special_waivers ? JSON.stringify(data.special_waivers) : null,
        data.payment_config ? JSON.stringify(data.payment_config) : null,
        data.refund_config ? JSON.stringify(data.refund_config) : null,
        data.eligible_centers !== undefined ? JSON.stringify(data.eligible_centers) : null,
        data.poster_url !== undefined ? data.poster_url : null,
        data.criteria_message !== undefined ? data.criteria_message : null,
        data.banner_message !== undefined ? data.banner_message : null,
        data.require_poc !== undefined ? Boolean(data.require_poc) : null,
        data.default_poc_name !== undefined ? data.default_poc_name : null,
        data.default_poc_contact !== undefined ? data.default_poc_contact : null,
        data.email_instructions !== undefined ? data.email_instructions : null,
        data.email_links !== undefined ? JSON.stringify(data.email_links) : null,
        id
      ]);
    } catch (updateErr: any) {
      if (
        updateErr?.message?.includes('poster_url') ||
        updateErr?.message?.includes('criteria_message') ||
        updateErr?.message?.includes('banner_message')
      ) {
        console.warn('Falling back to UPDATE without poster columns:', updateErr?.message);
        const fallbackSql = `
          UPDATE camps SET
            title = COALESCE($1, title),
            description = COALESCE($2, description),
            venue = COALESCE($3, venue),
            status = COALESCE($4, status),
            start_date = COALESCE($5, start_date),
            end_date = COALESCE($6, end_date),
            registration_start_date = $7,
            late_fee_start_date = $8,
            registration_deadline = $9,
            late_fee = COALESCE($10, late_fee),
            tracks = COALESCE($11, tracks),
            participant_types = COALESCE($12, participant_types),
            meal_pricing = COALESCE($13, meal_pricing),
            accommodation_pricing = COALESCE($14, accommodation_pricing),
            special_waivers = COALESCE($15, special_waivers),
            payment_config = COALESCE($16, payment_config),
            refund_config = COALESCE($17, refund_config),
            eligible_centers = COALESCE($18, eligible_centers),
            updated_at = NOW()
          WHERE id = $19
          RETURNING *
        `;
        res = await query(fallbackSql, [
          data.title,
          data.description,
          data.venue,
          data.status,
          data.start_date,
          data.end_date,
          data.registration_start_date ?? null,
          data.late_fee_start_date ?? null,
          data.registration_deadline ?? null,
          data.late_fee,
          data.tracks ? JSON.stringify(data.tracks) : null,
          data.participant_types ? JSON.stringify(data.participant_types) : null,
          data.meal_pricing ? JSON.stringify(data.meal_pricing) : null,
          data.accommodation_pricing ? JSON.stringify(data.accommodation_pricing) : null,
          data.special_waivers ? JSON.stringify(data.special_waivers) : null,
          data.payment_config ? JSON.stringify(data.payment_config) : null,
          data.refund_config ? JSON.stringify(data.refund_config) : null,
          data.eligible_centers !== undefined ? JSON.stringify(data.eligible_centers) : null,
          id
        ]);
      } else {
        throw updateErr;
      }
    }

    if (res.rows.length === 0) {
      throw new Error('Camp not found');
    }

    revalidatePath('/dashboard/admin/camps');
    return { success: true, camp: res.rows[0] as Camp };
  } catch (error: any) {
    console.error('updateCampAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Update announcement share configuration for a camp (Super Admin only).
 * Saves custom procedure guide links, WhatsApp community links, support email, notes, or message override.
 */
export async function updateCampShareConfigAction(
  campId: string,
  config: {
    procedure_guide_url?: string;
    support_email?: string;
    whatsapp_group_url?: string;
    custom_note?: string;
    custom_whatsapp_override?: string;
  }
) {
  try {
    const { isSuperAdmin, isHigherAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin && !isHigherAdmin) {
      throw new Error('Forbidden: Super Admin privileges required to update announcement settings');
    }

    // Ensure share_announcement_config column exists
    try {
      await query(`
        ALTER TABLE camps ADD COLUMN IF NOT EXISTS share_announcement_config JSONB DEFAULT '{}'::jsonb;
      `);
    } catch (e: any) {
      console.warn('Notice: DDL auto-check for camp share_announcement_config column:', e?.message);
    }

    const { rows } = await query(
      `UPDATE camps 
       SET share_announcement_config = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING id, title, slug, share_announcement_config`,
      [JSON.stringify(config), campId]
    );

    if (rows.length === 0) {
      return { success: false, error: 'Camp not found' };
    }

    revalidatePath('/dashboard/admin/camps');
    revalidatePath('/dashboard/camp');
    return { success: true, camp: rows[0], config };
  } catch (error: any) {
    console.error('updateCampShareConfigAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Toggle camp active status
 */
export async function toggleCampStatusAction(id: string, newStatus: 'draft' | 'active' | 'closed' | 'completed' | 'archived') {
  try {
    const { isSuperAdmin, isHigherAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin && !isHigherAdmin) {
      throw new Error('Forbidden: Super Admin privileges required to change camp status');
    }

    const res = await query(
      'UPDATE camps SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, status',
      [newStatus, id]
    );

    if (res.rows.length === 0) {
      throw new Error('Camp not found');
    }

    revalidatePath('/dashboard/admin/camps');
    return { success: true, status: res.rows[0].status };
  } catch (error: any) {
    console.error('toggleCampStatusAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Archive a camp
 */
export async function archiveCampAction(id: string) {
  return toggleCampStatusAction(id, 'archived');
}

/**
 * Restore an archived camp
 */
export async function unarchiveCampAction(id: string) {
  return toggleCampStatusAction(id, 'closed');
}

/**
 * Delete a camp (and cascade registrations)
 */
export async function deleteCampAction(id: string) {
  try {
    const { isSuperAdmin, isHigherAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin && !isHigherAdmin) {
      throw new Error('Forbidden: Super Admin privileges required to delete a camp');
    }

    await query('DELETE FROM camps WHERE id = $1', [id]);
    revalidatePath('/dashboard/admin/camps');
    return { success: true };
  } catch (error: any) {
    console.error('deleteCampAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get all registrations for a camp with optional search and filters
 */
export async function getCampRegistrationsAction(campId: string, searchTerm?: string) {
  try {
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    // Enforce role isolation: Non-superadmins must have explicit 'attendance', 'payment_approvals', or 'both' permission for this camp
    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some((a) => a.camp_id === campId && ['attendance', 'payment_approvals', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: true, registrations: [], error: 'Forbidden: Attendance or Payment Approvals desk permission required' };
      }
    }

    // Auto-reset any date modification allowances older than 24 hours
    await expireStaleExtensionAllowances(campId);

    let sql = `
      WITH camp_serials AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY camp_id ORDER BY created_at ASC) AS serial_no
        FROM camp_registrations
        WHERE camp_id = $1
      )
      SELECT 
        r.*, 
        cs.serial_no,
        u.current_center AS user_current_center,
        u.center AS user_center,
        u.other_center AS user_other_center,
        u.hierarchy AS user_hierarchy
      FROM camp_registrations r
      JOIN camp_serials cs ON cs.id = r.id
      LEFT JOIN LATERAL (
        SELECT current_center, center, other_center, hierarchy
        FROM users
        WHERE LOWER(email) = LOWER(r.email) AND email <> ''
        LIMIT 1
      ) u ON TRUE
      WHERE r.camp_id = $1
    `;
    const params: any[] = [campId];

    if (searchTerm && searchTerm.trim()) {
      params.push(`%${searchTerm.trim()}%`);
      sql += ` AND (
        r.participant_name ILIKE $2 OR
        r.whatsapp ILIKE $2 OR
        r.email ILIKE $2 OR
        r.poc_name ILIKE $2 OR
        r.voice_name ILIKE $2 OR
        r.parent_temple ILIKE $2 OR
        r.counselor_name ILIKE $2
      )`;
    }

    sql += ' ORDER BY r.created_at DESC';

    const res = await query(sql, params);
    return { success: true, registrations: res.rows as (CampRegistration & { serial_no?: number })[] };
  } catch (error: any) {
    console.error('getCampRegistrationsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Helper to dispatch official digital camp passes & welcome emails to devotees
 * once an offline transfer (ITT/IDT) or registration batch is verified and approved by admin.
 */
async function dispatchCampPassesForVerifiedRegistrations(regs: any[]) {
  if (!regs || regs.length === 0) return;
  const campId = regs[0].camp_id;
  if (!campId) return;

  let camp: any = null;
  try {
    const campRes = await query('SELECT * FROM camps WHERE id = $1', [campId]);
    if (campRes.rows.length > 0) {
      camp = campRes.rows[0];
    }
  } catch (campErr) {
    console.warn('[Pass Dispatch] Failed to load camp metadata:', campErr);
  }

  const campTitle = camp?.title || 'Camp Retreat';

  for (const reg of regs) {
    if (!isPassReleaseEligible(reg)) {
      console.log(`[Pass Dispatch] Holding pass for ${reg.id} (payment_status=${reg.payment_status}, is_waiting_list=${reg.is_waiting_list}, upgrade_payment_status=${reg.upgrade_payment_status})`);
      continue;
    }
    const rawEmail = (reg.email || '').trim().toLowerCase();
    if (!rawEmail) continue;

    try {
      const userCheck = await query(
        'SELECT id, name FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [rawEmail]
      );
      const isExistingAccount = userCheck.rows.length > 0;
      const rawPhone = String(reg.whatsapp || reg.poc_contact || '');
      const entryWhatsapp = rawPhone.replace(/[^0-9]/g, '').slice(-10);
      const first4Digits = entryWhatsapp.slice(0, 4) || '1234';
      const plainPassword = `${first4Digits}HareKrishna@108`;

      sendCampDevoteeWelcomeAccountEmail({
        userEmail: rawEmail,
        userName: reg.participant_name || userCheck.rows[0]?.name || 'Participant',
        tempPassword: isExistingAccount ? undefined : plainPassword,
        campTitle: campTitle,
        trackName: reg.camp_track || 'Standard Track',
        centerName: reg.current_center || reg.voice_name || 'Central VOICE',
        templeName: reg.current_temple || reg.parent_temple || 'ISKCON NVCC • PUNE',
        isExistingAccount: isExistingAccount,
        emailInstructions: camp?.email_instructions || undefined,
        emailLinks: camp?.email_links || undefined,
        registrationId: reg.id,
        userPhone: reg.whatsapp || '',
        campStartDate: camp?.start_date,
        campEndDate: camp?.end_date,
        venue: camp?.venue,
        mealInfo: {
          firstMealDate: reg.first_meal_date,
          firstMealType: reg.first_meal_type,
          lastMealDate: reg.last_meal_date,
          lastMealType: reg.last_meal_type,
          dinnerType: reg.dinner_type,
          accommodation: reg.accommodation,
        },
      }).catch((mailErr) => console.warn(`[Pass Dispatch] Error sending pass email to ${rawEmail}:`, mailErr));
    } catch (err) {
      console.warn(`[Pass Dispatch] Error processing pass for ${rawEmail}:`, err);
    }
  }
}

/**
 * Verify and approve an Inter-Temple Transfer (ITT) registration
 */
let _correctionColsEnsured = false;
async function ensureCorrectionColumns() {
  if (_correctionColsEnsured) return;
  try {
    await query(`
      ALTER TABLE camp_registrations
        ADD COLUMN IF NOT EXISTS correction_requested BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS correction_reason TEXT,
        ADD COLUMN IF NOT EXISTS correction_requested_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS correction_requested_by TEXT,
        ADD COLUMN IF NOT EXISTS submitted_by_user_id TEXT,
        ADD COLUMN IF NOT EXISTS submitted_by_email TEXT,
        ADD COLUMN IF NOT EXISTS verification_remarks TEXT,
        ADD COLUMN IF NOT EXISTS upgrade_verification_remarks TEXT
    `);
    _correctionColsEnsured = true;
  } catch (e) {
    console.warn('[ensureCorrectionColumns] schema check warning:', e);
  }
}

async function resolveBatchSubmitterEmail(firstReg: any): Promise<string> {
  const directSubmitted = (firstReg?.submitted_by_email || '').trim().toLowerCase();
  if (directSubmitted && directSubmitted.includes('@')) return directSubmitted;

  if (firstReg?.submitted_by_user_id) {
    try {
      const uRes = await query('SELECT email FROM users WHERE id = $1 LIMIT 1', [firstReg.submitted_by_user_id]);
      const uEmail = (uRes.rows[0]?.email || '').trim().toLowerCase();
      if (uEmail && uEmail.includes('@')) return uEmail;
    } catch { /* ignore */ }
  }

  const pocPhone = String(firstReg?.poc_contact || '').replace(/\D/g, '').slice(-10);
  if (pocPhone.length === 10) {
    try {
      const uRes = await query(
        `SELECT email FROM users WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $1 LIMIT 1`,
        [pocPhone]
      );
      const uEmail = (uRes.rows[0]?.email || '').trim().toLowerCase();
      if (uEmail && uEmail.includes('@')) return uEmail;
    } catch { /* ignore */ }
  }

  const fallback = (firstReg?.email || firstReg?.poc_contact || '').trim().toLowerCase();
  return fallback.includes('@') ? fallback : '';
}

export async function verifyAndApproveCampRegistrationAction(
  registrationId: string,
  data: { transactionId: string; receivedDate: string; remarks?: string }
) {
  try {
    const { user, isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    if (!data.transactionId || !data.transactionId.trim()) {
      return { success: false, error: 'Transaction ID / UTR is required for verification.' };
    }
    if (!data.receivedDate || !data.receivedDate.trim()) {
      return { success: false, error: 'Payment received date is required.' };
    }

    const regLookup = await query('SELECT camp_id FROM camp_registrations WHERE id = $1', [registrationId]);
    if (regLookup.rows.length === 0) {
      return { success: false, error: 'Registration record not found' };
    }
    const campId = regLookup.rows[0].camp_id;

    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some(a => String(a.camp_id) === String(campId) && ['payment_approvals', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Payment Approvals desk permission required to approve registrations for this camp.' };
      }
    }

    await ensureCorrectionColumns();
    const adminIdentifier = user.email || user.id;
    const verificationRemarks = data.remarks?.trim() || null;

    const sql = `
      UPDATE camp_registrations
      SET 
        payment_status = 'completed',
        payment_id = $1,
        payment_date = $2,
        correction_requested = false,
        correction_reason = NULL,
        verified_at = NOW(),
        verified_by = $3,
        verification_remarks = $4,
        updated_at = NOW()
      WHERE id = $5
      RETURNING *
    `;

    const res = await query(sql, [
      data.transactionId.trim(),
      data.receivedDate.trim(),
      adminIdentifier,
      verificationRemarks,
      registrationId
    ]);

    if (res.rows.length === 0) {
      return { success: false, error: 'Registration record not found' };
    }

    const reg = res.rows[0];
    // Dispatch official camp pass email to devotee now that payment is verified
    dispatchCampPassesForVerifiedRegistrations([reg]).catch(e => console.warn('[verifyAndApproveCampRegistrationAction] Pass dispatch error:', e));
    revalidatePath(`/dashboard/admin/camps/${reg.camp_id}/registrations`);
    return { success: true, registration: reg as CampRegistration };
  } catch (error: any) {
    console.error('verifyAndApproveCampRegistrationAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin / Payment Desk: Reject an ITT / IDT transfer registration
 */
export async function rejectCampRegistrationAction(
  registrationId: string,
  reason: string
) {
  try {
    const { user, isSuperAdmin, campAllocations } = await verifyAdminAuth();

    const regLookup = await query('SELECT camp_id FROM camp_registrations WHERE id = $1', [registrationId]);
    if (regLookup.rows.length === 0) {
      return { success: false, error: 'Registration record not found' };
    }
    const campId = regLookup.rows[0].camp_id;

    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some(a => String(a.camp_id) === String(campId) && ['payment_approvals', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Payment Approvals desk permission required to cancel/reject registrations for this camp.' };
      }
    }

    await ensureCorrectionColumns();
    const adminIdentifier = user.email || user.id;
    const cleanReason = (reason || 'Transfer verification cancelled by admin').trim();

    const sql = `
      UPDATE camp_registrations
      SET 
        payment_status = 'rejected',
        is_cancelled = true,
        cancelled_at = NOW(),
        cancellation_reason = $1,
        correction_requested = false,
        verified_at = NOW(),
        verified_by = $2,
        updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `;

    const res = await query(sql, [
      cleanReason,
      adminIdentifier,
      registrationId
    ]);

    if (res.rows.length === 0) {
      return { success: false, error: 'Registration record not found' };
    }

    const reg = res.rows[0];
    const pocEmail = (reg.email || reg.poc_contact || '').trim().toLowerCase();
    if (pocEmail && pocEmail.includes('@')) {
      query('SELECT title FROM camps WHERE id = $1', [reg.camp_id])
        .then(cRes => {
          const campTitle = cRes.rows[0]?.title || 'Camp Retreat';
          return sendCampTransferRejectedPocEmail({
            pocEmail,
            pocName: reg.participant_name || reg.poc_name || 'Participant',
            campTitle,
            participantCount: 1,
            paymentMethod: reg.payment_method || 'Inter-Temple Transfer',
            transactionRef: reg.transaction_ref || reg.payment_id || undefined,
            rejectionReason: cleanReason,
          });
        })
        .catch(err => console.warn('[rejectCampRegistrationAction] Rejection email error:', err));
    }
    revalidatePath(`/dashboard/admin/camps/${reg.camp_id}/registrations`);
    return { success: true, registration: reg as CampRegistration };
  } catch (error: any) {
    console.error('rejectCampRegistrationAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin: Verify and approve an entire payment batch (ITT, IDT, or Manual)
 */
export async function verifyAndApproveCampBatchAction(
  batchId: string,
  data: { transactionId: string; receivedDate: string; remarks?: string }
) {
  try {
    const { user, isSuperAdmin, campAllocations } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      const checkRes = await query(
        'SELECT camp_id FROM camp_registrations WHERE group_id = $1 OR payment_id = $1 OR id::text = $1 LIMIT 1',
        [batchId]
      );
      if (checkRes.rows.length === 0) {
        return { success: false, error: 'No matching transaction records found.' };
      }
      const targetCampId = checkRes.rows[0].camp_id;
      const hasPerm = campAllocations.some(a => String(a.camp_id) === String(targetCampId) && ['payment_approvals', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Payment Approvals desk permission required to approve batches for this camp.' };
      }
    }

    await ensureCorrectionColumns();
    if (!data.transactionId || !data.transactionId.trim()) {
      return { success: false, error: 'Transaction ID / UTR is required for verification.' };
    }
    if (!data.receivedDate || !data.receivedDate.trim()) {
      return { success: false, error: 'Payment received date is required.' };
    }

    const adminIdentifier = user.email || user.id;
    const verificationRemarks = data.remarks?.trim() || null;

    const sql = `
      UPDATE camp_registrations
      SET 
        payment_status = 'completed',
        payment_id = $1,
        payment_date = $2,
        correction_requested = false,
        correction_reason = NULL,
        verified_at = NOW(),
        verified_by = $3,
        verification_remarks = $4,
        updated_at = NOW()
      WHERE (group_id = $5 OR payment_id = $5 OR id::text = $5)
        AND COALESCE(is_cancelled, false) = false
      RETURNING *
    `;

    const res = await query(sql, [
      data.transactionId.trim(),
      data.receivedDate.trim(),
      adminIdentifier,
      verificationRemarks,
      batchId
    ]);

    if (res.rows.length === 0) {
      return { success: false, error: 'No matching transaction records found to verify.' };
    }

    const campId = res.rows[0].camp_id;
    // Dispatch official camp pass emails to all devotees in the approved batch
    dispatchCampPassesForVerifiedRegistrations(res.rows).catch(e => console.warn('[verifyAndApproveCampBatchAction] Pass dispatch error:', e));
    revalidatePath(`/dashboard/admin/camps/${campId}/registrations`);
    revalidatePath(`/dashboard/admin/camps`);
    return { success: true, count: res.rows.length };
  } catch (error: any) {
    console.error('verifyAndApproveCampBatchAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin / Payment Desk: Reject an entire payment batch (ITT, IDT, or Manual)
 */
export async function rejectCampBatchAction(
  batchId: string,
  reason: string
) {
  try {
    const { user, isSuperAdmin, campAllocations } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      const checkRes = await query(
        'SELECT camp_id FROM camp_registrations WHERE group_id = $1 OR payment_id = $1 OR id::text = $1 LIMIT 1',
        [batchId]
      );
      if (checkRes.rows.length === 0) {
        return { success: false, error: 'No matching transaction records found.' };
      }
      const targetCampId = checkRes.rows[0].camp_id;
      const hasPerm = campAllocations.some(a => String(a.camp_id) === String(targetCampId) && ['payment_approvals', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Payment Approvals desk permission required to cancel/reject batches for this camp.' };
      }
    }

    await ensureCorrectionColumns();
    const adminIdentifier = user.email || user.id;
    const cleanReason = (reason || 'Payment batch cancelled by admin').trim();

    const sql = `
      UPDATE camp_registrations
      SET 
        payment_status = 'rejected',
        is_cancelled = true,
        cancelled_at = NOW(),
        cancellation_reason = $1,
        correction_requested = false,
        verified_at = NOW(),
        verified_by = $2,
        updated_at = NOW()
      WHERE group_id = $3 OR payment_id = $3 OR id::text = $3
      RETURNING *
    `;

    const res = await query(sql, [
      cleanReason,
      adminIdentifier,
      batchId
    ]);

    if (res.rows.length === 0) {
      return { success: false, error: 'No matching transaction records found to reject.' };
    }

    const firstReg = res.rows[0];
    const campId = firstReg.camp_id;
    const pocEmail = await resolveBatchSubmitterEmail(firstReg);
    if (pocEmail && pocEmail.includes('@')) {
      query('SELECT title FROM camps WHERE id = $1', [campId])
        .then(cRes => {
          const campTitle = cRes.rows[0]?.title || 'Camp Retreat';
          return sendCampTransferRejectedPocEmail({
            pocEmail,
            pocName: firstReg.poc_name || 'Camp Coordinator',
            campTitle,
            participantCount: res.rows.length,
            paymentMethod: firstReg.payment_method || 'Inter-Temple Transfer',
            transactionRef: firstReg.transaction_ref || firstReg.payment_id || undefined,
            rejectionReason: cleanReason,
          });
        })
        .catch(err => console.warn('[rejectCampBatchAction] Rejection email error:', err));
    }
    revalidatePath(`/dashboard/admin/camps/${campId}/registrations`);
    revalidatePath(`/dashboard/admin/camps`);
    return { success: true, count: res.rows.length };
  } catch (error: any) {
    console.error('rejectCampBatchAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin / Payment Desk: Send an entire pending transfer batch (IDT / ITT) back for user correction.
 * Keeps payment_status = 'processing' and is_cancelled = false so accommodation & prasadam counts stay reserved.
 */
export async function requestCorrectionCampBatchAction(
  batchId: string,
  reason: string
) {
  try {
    const { user, isSuperAdmin, campAllocations } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      const checkRes = await query(
        'SELECT camp_id FROM camp_registrations WHERE group_id = $1 OR payment_id = $1 OR id::text = $1 LIMIT 1',
        [batchId]
      );
      if (checkRes.rows.length === 0) {
        return { success: false, error: 'No matching transaction records found.' };
      }
      const targetCampId = checkRes.rows[0].camp_id;
      const hasPerm = campAllocations.some(a => String(a.camp_id) === String(targetCampId) && ['payment_approvals', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Payment Approvals desk permission required to request corrections for this camp.' };
      }
    }

    await ensureCorrectionColumns();
    const adminIdentifier = user.email || user.id;
    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      return { success: false, error: 'Please provide a reason / correction note for the user.' };
    }

    const sql = `
      UPDATE camp_registrations
      SET 
        correction_requested = true,
        correction_reason = $1,
        correction_requested_at = NOW(),
        correction_requested_by = $2,
        updated_at = NOW()
      WHERE (group_id = $3 OR payment_id = $3 OR id::text = $3)
        AND COALESCE(is_cancelled, false) = false
        AND payment_status = 'processing'
      RETURNING *
    `;

    const res = await query(sql, [cleanReason, adminIdentifier, batchId]);

    if (res.rows.length === 0) {
      return { success: false, error: 'No active pending records found to send for correction.' };
    }

    const firstReg = res.rows[0];
    const campId = firstReg.camp_id;
    const pocEmail = await resolveBatchSubmitterEmail(firstReg);
    if (pocEmail && pocEmail.includes('@')) {
      query('SELECT title FROM camps WHERE id = $1', [campId])
        .then(cRes => {
          const campTitle = cRes.rows[0]?.title || 'Camp Retreat';
          return sendCampTransferCorrectionEmail({
            pocEmail,
            pocName: firstReg.poc_name || 'Camp Coordinator',
            campTitle,
            participantCount: res.rows.length,
            paymentMethod: firstReg.payment_method || 'IDT',
            transactionRef: firstReg.transaction_ref || firstReg.payment_id || undefined,
            correctionReason: cleanReason,
          });
        })
        .catch(err => console.warn('[requestCorrectionCampBatchAction] Correction email error:', err));
    }

    revalidatePath(`/dashboard/admin/camps/${campId}/registrations`);
    revalidatePath(`/dashboard/admin/camps`);
    return { success: true, count: res.rows.length };
  } catch (error: any) {
    console.error('requestCorrectionCampBatchAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin / Payment Desk: Send a single pending transfer registration back for correction.
 * Keeps payment_status = 'processing' and is_cancelled = false so accommodation & prasadam counts stay reserved.
 */
export async function requestCorrectionCampRegistrationAction(
  registrationId: string,
  reason: string
) {
  try {
    const { user, isSuperAdmin, campAllocations } = await verifyAdminAuth();
    const regLookup = await query('SELECT camp_id FROM camp_registrations WHERE id = $1', [registrationId]);
    if (regLookup.rows.length === 0) {
      return { success: false, error: 'Registration record not found' };
    }
    const campId = regLookup.rows[0].camp_id;

    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some(a => String(a.camp_id) === String(campId) && ['payment_approvals', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Payment Approvals desk permission required to request corrections for this camp.' };
      }
    }

    await ensureCorrectionColumns();
    const adminIdentifier = user.email || user.id;
    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      return { success: false, error: 'Please provide a reason / correction note for the user.' };
    }

    const res = await query(
      `UPDATE camp_registrations
       SET 
         correction_requested = true,
         correction_reason = $1,
         correction_requested_at = NOW(),
         correction_requested_by = $2,
         updated_at = NOW()
       WHERE id = $3
         AND COALESCE(is_cancelled, false) = false
         AND payment_status = 'processing'
       RETURNING *`,
      [cleanReason, adminIdentifier, registrationId]
    );

    if (res.rows.length === 0) {
      return { success: false, error: 'Registration is not in pending state or not found.' };
    }

    const reg = res.rows[0];
    const pocEmail = (reg.email || reg.poc_contact || '').trim().toLowerCase();
    if (pocEmail && pocEmail.includes('@')) {
      query('SELECT title FROM camps WHERE id = $1', [reg.camp_id])
        .then(cRes => {
          const campTitle = cRes.rows[0]?.title || 'Camp Retreat';
          return sendCampTransferCorrectionEmail({
            pocEmail,
            pocName: reg.participant_name || reg.poc_name || 'Participant',
            campTitle,
            participantCount: 1,
            paymentMethod: reg.payment_method || 'IDT',
            transactionRef: reg.transaction_ref || reg.payment_id || undefined,
            correctionReason: cleanReason,
          });
        })
        .catch(err => console.warn('[requestCorrectionCampRegistrationAction] Correction email error:', err));
    }

    revalidatePath(`/dashboard/admin/camps/${reg.camp_id}/registrations`);
    return { success: true, registration: reg as CampRegistration };
  } catch (error: any) {
    console.error('requestCorrectionCampRegistrationAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Manager / Devotee / Admin: Directly cancel one or more registrations from a PENDING IDT batch
 * before the Accounts Department executes the inter-department transfer.
 * 
 * Since money has NOT been transferred between temple accounts yet:
 * - No monetary refund or payout bank/UPI details are required.
 * - The batch total is reduced automatically so Accounts only transfers for active attendees.
 * - Devotees are marked as is_cancelled = true, payment_status = 'cancelled'.
 * - Strictly restricted to payment_method === 'IDT' in pending status.
 */
export async function cancelPendingIdtRegistrationAction(
  registrationIds: string[],
  reason?: string,
  callerUserId?: string
) {
  try {
    if (!registrationIds || registrationIds.length === 0) {
      return { success: false, error: 'No registrations specified to cancel.' };
    }

    const regRes = await query(
      `SELECT * FROM camp_registrations WHERE id = ANY($1::uuid[])`,
      [registrationIds]
    );

    if (regRes.rows.length === 0) {
      return { success: false, error: 'No matching registrations found.' };
    }

    const regs = regRes.rows as CampRegistration[];

    // Security Check: Verify caller identity & authorization strictly from authenticated session
    const callerUser = await getAuthUserFromCookies().catch(() => null);
    const resolvedUserId = callerUser?.id;
    let managerLoc: {
      isSuperAdmin: boolean;
      isTempleLeadership: boolean;
      isManager: boolean;
      assignedTempleNames: string[];
      assignedCenterNames: string[];
      directlyAssignedCenterNames: string[];
    } = {
      isSuperAdmin: false,
      isTempleLeadership: false,
      isManager: false,
      assignedTempleNames: [],
      assignedCenterNames: [],
      directlyAssignedCenterNames: [],
    };
    let authUserEmail = '';
    let authUserPhone = '';
    let authUserName = '';

    if (resolvedUserId) {
      try {
        const uRes = await query('SELECT id, name, email, phone, role FROM users WHERE id = $1', [resolvedUserId]);
        const dbUser = uRes.rows[0];
        authUserName = (dbUser?.name || '').trim();
        authUserEmail = (dbUser?.email || callerUser?.email || '').trim().toLowerCase();
        authUserPhone = (dbUser?.phone || '').replace(/\D/g, '').slice(-10);

        const role = dbUser?.role;
        const roles = (Array.isArray(role) ? role : [role]).map((r: any) => Number(r)).filter((r: number) => !isNaN(r));
        managerLoc = await getManagerAssignedLocations(resolvedUserId, roles);
      } catch {
        // ignore
      }
    }

    for (const reg of regs) {
      // 1. Must be IDT
      const method = (reg.payment_method || '').toUpperCase();
      if (method !== 'IDT') {
        return {
          success: false,
          error: `Attendee "${reg.participant_name}" registered via ${reg.payment_method}. Pre-transfer direct cancellation is strictly reserved for IDT. For Razorpay/ITT, please use standard refund request.`
        };
      }

      // 2. Must be pending (unapproved)
      if (reg.payment_status === 'completed' || reg.payment_status === 'refunded') {
        return {
          success: false,
          error: `Attendee "${reg.participant_name}" has already been approved & confirmed by Accounts. Cancellation now requires a formal refund request.`
        };
      }

      if (reg.is_cancelled) {
        return {
          success: false,
          error: `Attendee "${reg.participant_name}" has already been cancelled.`
        };
      }

      // 3. Authorization check
      const regEmail = (reg.email || '').trim().toLowerCase();
      const regPhone = (reg.whatsapp || '').replace(/\D/g, '').slice(-10);
      const regPocPhone = (reg.poc_contact || '').replace(/\D/g, '').slice(-10);

      let isAuthorized = false;
      if (managerLoc.isSuperAdmin) {
        isAuthorized = true;
      } else if (managerLoc.isTempleLeadership) {
        const isOwn = Boolean(
          (authUserEmail && regEmail === authUserEmail) ||
          (authUserPhone && (regPhone === authUserPhone || regPocPhone === authUserPhone))
        );
        const lowerTemples = managerLoc.assignedTempleNames.map(t => t.trim().toLowerCase()).filter(Boolean);
        const lowerCenters = managerLoc.assignedCenterNames.map(c => c.trim().toLowerCase()).filter(Boolean);
        const pt = (reg.parent_temple || '').trim().toLowerCase();
        const vn = (reg.voice_name || '').trim().toLowerCase();
        const cc = (reg.current_center || '').trim().toLowerCase();

        const inAssignedTemple = lowerTemples.some(t => pt === t);
        const inAssignedCenter = lowerCenters.some(c => vn === c || cc === c);
        isAuthorized = isOwn || inAssignedTemple || inAssignedCenter;
      } else if (managerLoc.isManager) {
        // Center Managers: only their directly assigned centers or their own registrations
        const isOwn = Boolean(
          (authUserEmail && regEmail === authUserEmail) ||
          (authUserPhone && (regPhone === authUserPhone || regPocPhone === authUserPhone))
        );
        const lowerDirectCenters = managerLoc.directlyAssignedCenterNames.map((c: string) => c.trim().toLowerCase()).filter(Boolean);
        const vn = (reg.voice_name || '').trim().toLowerCase();
        const cc = (reg.current_center || '').trim().toLowerCase();

        const inAssignedCenter = lowerDirectCenters.some((c: string) => vn === c || cc === c);
        isAuthorized = isOwn || inAssignedCenter;
      } else if (resolvedUserId) {
        isAuthorized = Boolean(
          (authUserEmail && regEmail === authUserEmail) ||
          (authUserPhone && (regPhone === authUserPhone || regPocPhone === authUserPhone))
        );
      } else {
        isAuthorized = true;
      }

      if (!isAuthorized) {
        return {
          success: false,
          error: `Unauthorized: You do not have permission to cancel attendee "${reg.participant_name}".`
        };
      }
    }

    const cleanReason = (reason || 'Cancelled by manager/devotee prior to IDT transfer approval').trim();

    await query(
      `UPDATE camp_registrations
       SET is_cancelled = true,
           cancelled_at = NOW(),
           cancellation_reason = $1,
           payment_status = 'cancelled',
           updated_at = NOW()
       WHERE id = ANY($2::uuid[])`,
      [cleanReason, registrationIds]
    );

    const campIds = Array.from(new Set(regs.map(r => r.camp_id)));
    for (const cId of campIds) {
      revalidatePath(`/dashboard/admin/camps/${cId}/registrations`);
    }
    revalidatePath(`/dashboard/camp`);
    revalidatePath(`/dashboard/admin/camps`);

    return { success: true, count: regs.length };
  } catch (error: any) {
    console.error('cancelPendingIdtRegistrationAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get all refund requests for a specific camp (Admin)
 */
export async function getCampRefundRequestsAction(campId: string) {
  try {
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    // Enforce role isolation: Non-superadmins must have explicit 'refunds' or 'both' permission for this camp
    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some((a) => a.camp_id === campId && ['refunds', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: true, requests: [], error: 'Forbidden: Refunds desk permission required' };
      }
    }

    const sql = `
      SELECT r.*, 
        c.title AS camp_title,
        c.slug AS camp_slug,
        orig_pay.payment_method,
        orig_pay.deduction_source,
        orig_pay.passcode,
        orig_pay.payment_id,
        orig_pay.order_id,
        orig_pay.transaction_ref,
        orig_pay.payment_screenshot_url,
        orig_pay.payment_status AS orig_payment_status,
        orig_pay.verified_at AS orig_verified_at,
        orig_pay.verified_by AS orig_verified_by,
        orig_pay.payment_date AS orig_payment_date,
        orig_pay.coupon_code AS orig_coupon_code,
        orig_pay.discount_amount AS orig_discount_amount,
        orig_pay.parent_temple AS orig_parent_temple,
        orig_pay.voice_name AS orig_voice_name
      FROM camp_refund_requests r
      JOIN camps c ON c.id = r.camp_id
      LEFT JOIN LATERAL (
        SELECT 
          cr.payment_method,
          cr.deduction_source,
          cr.passcode,
          cr.payment_id,
          cr.order_id,
          cr.transaction_ref,
          cr.payment_screenshot_url,
          cr.payment_status,
          cr.verified_at,
          cr.verified_by,
          cr.payment_date,
          cr.coupon_code,
          cr.discount_amount,
          cr.parent_temple,
          cr.voice_name
        FROM camp_registrations cr
        WHERE cr.id = r.registration_id 
           OR cr.cancellation_id = r.id
           OR (r.group_id IS NOT NULL AND cr.group_id = r.group_id)
        ORDER BY cr.created_at ASC
        LIMIT 1
      ) orig_pay ON true
      WHERE r.camp_id = $1
      ORDER BY r.created_at DESC
    `;

    const res = await query(sql, [campId]);
    const requests = res.rows.map((r: any) => {
      if (r.payout_date && r.payout_date instanceof Date) {
        r.payout_date = r.payout_date.toISOString().split('T')[0];
      }
      return r;
    });
    return { success: true, requests: requests as CampRefundRequest[] };
  } catch (error: any) {
    console.error('getCampRefundRequestsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Process a refund request (mark as refunded / money transferred, or reject)
 */
export async function processCampRefundAction(
  refundRequestId: string,
  data: {
    status: 'refunded' | 'rejected' | 'pending';
    payout_txn_ref?: string;
    payout_date?: string;
    admin_notes?: string;
  }
) {
  try {
    const { user, isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    const refundLookup = await query('SELECT camp_id FROM camp_refund_requests WHERE id = $1', [refundRequestId]);
    if (refundLookup.rows.length === 0) {
      return { success: false, error: 'Refund request record not found.' };
    }
    const campId = refundLookup.rows[0].camp_id;

    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === campId && ['refunds', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Refunds desk permission required to process refunds for this camp.' };
      }
    }

    const adminIdentifier = user.email || user.id;

    if (data.status === 'refunded') {
      if (!data.payout_txn_ref || !data.payout_txn_ref.trim()) {
        return { success: false, error: 'Transaction UTR / Reference ID is required to mark as refunded.' };
      }
      if (!data.payout_date || !data.payout_date.trim()) {
        return { success: false, error: 'Payout transfer date is required.' };
      }
    }

    const updateSql = `
      UPDATE camp_refund_requests
      SET 
        status = $1,
        payout_txn_ref = $2,
        payout_date = $3,
        admin_notes = $4,
        processed_by = $5,
        updated_at = NOW()
      WHERE id = $6
      RETURNING *
    `;

    const payoutTxnRef = data.status === 'refunded' ? data.payout_txn_ref?.trim() || null : null;
    const payoutDate = data.status === 'refunded' ? data.payout_date?.trim() || null : null;
    const adminNotes = data.admin_notes?.trim() || null;

    const res = await query(updateSql, [
      data.status,
      payoutTxnRef,
      payoutDate,
      adminNotes,
      adminIdentifier,
      refundRequestId
    ]);

    if (res.rows.length === 0) {
      return { success: false, error: 'Refund request record not found.' };
    }

    const refundReq = res.rows[0];

    // Sync camp_registrations ONLY for full/partial-attendee cancellations (never cancel passes for PARTIAL_DAYS date reductions!)
    if (refundReq.cancellation_type !== 'PARTIAL_DAYS' && Array.isArray(refundReq.cancelled_registrations)) {
      const regIds = refundReq.cancelled_registrations
        .map((cr: any) => cr.reg_id)
        .filter(Boolean);

      if (regIds.length > 0) {
        if (data.status === 'refunded') {
          await query(
            `UPDATE camp_registrations 
             SET is_cancelled = true, payment_status = 'refunded', updated_at = NOW() 
             WHERE id = ANY($1::uuid[])`,
            [regIds]
          );
        } else if (data.status === 'rejected') {
          // If rejected, un-cancel attendee registrations so they remain active (and can re-apply if appropriate)
          await query(
            `UPDATE camp_registrations 
             SET is_cancelled = false, cancellation_id = null, cancellation_reason = null, payment_status = 'completed', updated_at = NOW() 
             WHERE id = ANY($1::uuid[])`,
            [regIds]
          );
        } else if (data.status === 'pending') {
          await query(
            `UPDATE camp_registrations 
             SET is_cancelled = true, cancellation_id = $2, payment_status = 'pending', updated_at = NOW() 
             WHERE id = ANY($1::uuid[])`,
            [regIds, refundReq.id]
          );
        }
      }
    }

    revalidatePath(`/dashboard/admin/camps/${refundReq.camp_id}/registrations`);
    return { success: true, refundRequest: refundReq as CampRefundRequest };
  } catch (error: any) {
    console.error('processCampRefundAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Restore / revert one or more cancelled passes back to valid ('completed', is_cancelled = false)
 * from a single or bulk refund request, recalculating the remaining refund amount.
 */
export async function restoreCancelledCampPassAction(
  refundRequestId: string,
  regIdsToRestore: string[],
  options?: { allowRefunded?: boolean; reason?: string }
) {
  try {
    const { user, isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    if (!regIdsToRestore || regIdsToRestore.length === 0) {
      return { success: false, error: 'Please select at least one attendee pass to restore.' };
    }

    const reqRes = await query('SELECT * FROM camp_refund_requests WHERE id = $1', [refundRequestId]);
    if (reqRes.rows.length === 0) {
      return { success: false, error: 'Refund request record not found.' };
    }
    const refundReq = reqRes.rows[0];
    if (refundReq.cancellation_type === 'PARTIAL_DAYS') {
      return {
        success: false,
        error: 'This is a date-reduction partial refund (passes are already active). No pass restoration is needed.'
      };
    }
    const campId = refundReq.camp_id;

    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === campId && ['refunds', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Refunds desk permission required to restore cancelled passes for this camp.' };
      }
    }

    if (refundReq.status === 'refunded' && !options?.allowRefunded) {
      return {
        success: false,
        error: 'This refund was already marked as Money Transferred. Confirm override to restore the pass.'
      };
    }

    const adminIdentifier = user.email || user.id;
    const currentList: any[] = Array.isArray(refundReq.cancelled_registrations) ? refundReq.cancelled_registrations : [];
    const restoreSet = new Set(regIdsToRestore);

    const toRestore = currentList.filter(cr => cr?.reg_id && restoreSet.has(cr.reg_id));
    const remaining = currentList.filter(cr => !cr?.reg_id || !restoreSet.has(cr.reg_id));

    if (toRestore.length === 0) {
      return { success: false, error: 'Selected attendee(s) were not found in this cancellation request.' };
    }

    const restoredRegIds = toRestore.map(cr => cr.reg_id);

    // 2. Recalculate remaining refund totals & breakdown
    const existingBreakdown = (refundReq.breakdown && typeof refundReq.breakdown === 'object') ? refundReq.breakdown : {};
    const prevReverted: any[] = Array.isArray(existingBreakdown.reverted_passes) ? existingBreakdown.reverted_passes : [];
    const nowIso = new Date().toISOString();
    const newRevertedEntries = toRestore.map(cr => ({
      reg_id: cr.reg_id,
      participant_name: cr.participant_name || 'Devotee',
      reverted_by: adminIdentifier,
      reverted_at: nowIso,
      refund_amount: Number(cr.refund_amount || 0),
    }));

    const newOriginalTotal = remaining.reduce(
      (sum, cr) => sum + Number(cr.actual_paid ?? cr.original_total ?? 0),
      0
    );
    const newRefundAmount = remaining.reduce(
      (sum, cr) => sum + Number(cr.refund_amount ?? 0),
      0
    );

    const basePercent = Number(existingBreakdown.base_refund_percent ?? 100);
    const newBaseRefund = remaining.reduce(
      (sum, cr) => sum + Math.round(Number(cr.base_cost || 0) * (basePercent / 100)),
      0
    );
    const newMealRefund = remaining.reduce(
      (sum, cr) => sum + Math.round(Number(cr.meal_cost || 0) * (basePercent / 100)),
      0
    );
    const newAccRefund = remaining.reduce(
      (sum, cr) => sum + Math.round(Number(cr.acc_cost || 0) * (basePercent / 100)),
      0
    );
    const newLateFee = remaining.reduce(
      (sum, cr) => sum + Number(cr.late_fee || 0),
      0
    );

    const restoredNames = toRestore.map(cr => cr.participant_name).filter(Boolean).join(', ');
    const restoreNote = `Restored pass for ${restoredNames} by ${adminIdentifier}${options?.reason ? ` (${options.reason.trim()})` : ''}`;
    const combinedNotes = refundReq.admin_notes
      ? `${refundReq.admin_notes} | ${restoreNote}`
      : restoreNote;

    const allReverted = remaining.length === 0;
    const updatedBreakdown = {
      ...existingBreakdown,
      base_fee_refund: allReverted ? 0 : Math.min(newBaseRefund, newRefundAmount),
      meal_refund: allReverted ? 0 : newMealRefund,
      acc_refund: allReverted ? 0 : newAccRefund,
      late_fee: allReverted ? 0 : newLateFee,
      reverted_passes: [...prevReverted, ...newRevertedEntries],
      all_reverted: allReverted,
    };

    const nextStatus = allReverted ? 'rejected' : refundReq.status;
    const nextProcessedBy = allReverted ? adminIdentifier : refundReq.processed_by;
    const nextCancellationType = remaining.length > 0 && refundReq.cancellation_type === 'FULL'
      ? 'PARTIAL_ATTENDEES'
      : refundReq.cancellation_type;
    const nextRegistrationId = (remaining.length > 0 && restoredRegIds.includes(refundReq.registration_id))
      ? remaining[0].reg_id
      : refundReq.registration_id;

    // Run both updates atomically in a single transaction so registrations and refund requests never go out of sync
    const client = await pool.connect();
    let updatedRefundRequest: CampRefundRequest;
    try {
      await client.query('BEGIN');

      // 1. Restore only the selected registrations back to valid active passes
      await client.query(
        `UPDATE camp_registrations
         SET is_cancelled = false,
             cancellation_id = null,
             cancellation_reason = null,
             cancelled_at = null,
             payment_status = 'completed',
             updated_at = NOW()
         WHERE id = ANY($1::uuid[]) AND camp_id = $2`,
        [restoredRegIds, campId]
      );

      // 2. Update the refund request with remaining cancelled passes and recalculated totals
      const updateRes = await client.query(
        `UPDATE camp_refund_requests
         SET cancelled_registrations = $1::jsonb,
             original_total_amount = $2,
             refund_amount = $3,
             breakdown = $4::jsonb,
             status = $5,
             cancellation_type = $6,
             admin_notes = $7,
             processed_by = $8,
             registration_id = $9,
             updated_at = NOW()
         WHERE id = $10
         RETURNING *`,
        [
          JSON.stringify(remaining),
          newOriginalTotal,
          newRefundAmount,
          JSON.stringify(updatedBreakdown),
          nextStatus,
          nextCancellationType,
          combinedNotes,
          nextProcessedBy,
          nextRegistrationId,
          refundRequestId
        ]
      );

      await client.query('COMMIT');
      updatedRefundRequest = updateRes.rows[0] as CampRefundRequest;
    } catch (txError) {
      await client.query('ROLLBACK');
      throw txError;
    } finally {
      client.release();
    }

    revalidatePath(`/dashboard/admin/camps/${campId}/registrations`);
    revalidatePath('/dashboard/camp');
    return {
      success: true,
      restoredCount: toRestore.length,
      remainingCount: remaining.length,
      refundRequest: updatedRefundRequest
    };
  } catch (error: any) {
    console.error('restoreCancelledCampPassAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Resolves assigned temples and centers for leadership roles (11-16, 17, 8, etc.)
 * Strictly derives assignments from database allocation records (temples, centers, user_centers).
 * DOES NOT use caller's personal home or living center/temple.
 */
export async function getManagerAssignedLocations(userId: string, userRoles: number[]) {
  const isSuperAdmin = userRoles.includes(8);
  const isManagerialRole = isSuperAdmin || userRoles.some(r => [9, 10, 11, 12, 13, 14, 15, 16, 17, 21].includes(r));

  if (!isManagerialRole) {
    return {
      isSuperAdmin: false,
      isTempleLeadership: false,
      isManager: false,
      assignedTempleNames: [] as string[],
      assignedCenterNames: [] as string[],
      directlyAssignedCenterNames: [] as string[],
    };
  }

  const assignedTempleNames: string[] = [];
  const assignedCenterNames: string[] = [];
  const directlyAssignedCenterNames: string[] = [];

  // Check if caller is high-level temple leadership (Roles 8, 9, 10, 11, 12, 13)
  const isTempleLeadership = isSuperAdmin || userRoles.some(r => [8, 9, 10, 11, 12, 13].includes(r));

  // 1. Fetch allocated temples from temples table for temple leadership (11 MD, 12 Dir, 13 CVM, 9 VP, 10 Pres, 21 YP)
  try {
    const tAllocRes = await query(
      `SELECT name FROM temples 
       WHERE managing_director_id = $1 
          OR director_id = $1 
          OR central_voice_manager_id = $1 
          OR yp_id = $1`,
      [userId]
    );
    tAllocRes.rows.forEach(r => {
      if (r.name && r.name.trim()) assignedTempleNames.push(r.name.trim());
    });
  } catch (e) {
    console.warn('Error fetching temple assignments:', e);
  }

  // 2. Fetch allocated centers from centers table for center leadership (14 PA, 15 PM, 16 Acting Manager, 17 OC)
  try {
    const cAllocRes = await query(
      `SELECT c.name, COALESCE(c.temple_name, t.name) as temple_name 
       FROM centers c
       LEFT JOIN temples t ON c.temple_id = t.id
       WHERE c.project_manager_id = $1 
          OR c.project_advisor_id = $1 
          OR c.acting_manager_id = $1
          OR c.oc_id = $1`,
      [userId]
    );
    cAllocRes.rows.forEach(r => {
      if (r.name && r.name.trim()) {
        assignedCenterNames.push(r.name.trim());
        directlyAssignedCenterNames.push(r.name.trim());
      }
      if (isTempleLeadership && r.temple_name && r.temple_name.trim()) {
        assignedTempleNames.push(r.temple_name.trim());
      }
    });
  } catch (e) {
    console.warn('Error fetching center assignments:', e);
  }

  // 3. ONLY for temple leadership (MD, Director, CVM, Super Admin, VP, President),
  // automatically include all centers belonging to their assigned temples.
  // Center managers (PM, PA, Acting Manager, OC) should NEVER pull other centers under the temple.
  if (isTempleLeadership && assignedTempleNames.length > 0) {
    try {
      const lowerTemples = Array.from(new Set(assignedTempleNames.map(t => t.toLowerCase())));
      const tCenters = await query(
        `SELECT name FROM centers WHERE LOWER(temple_name) = ANY($1)`,
        [lowerTemples]
      );
      tCenters.rows.forEach(r => {
        if (r.name && r.name.trim()) assignedCenterNames.push(r.name.trim());
      });
    } catch (e) {
      console.warn('Error fetching centers for assigned temples:', e);
    }
  }

  const uniqueCenterNames = Array.from(new Set(assignedCenterNames));
  const uniqueTempleNames = Array.from(new Set(assignedTempleNames));
  const uniqueDirectCenterNames = Array.from(new Set(directlyAssignedCenterNames));

  const hasAssignedLocations = uniqueCenterNames.length > 0 || uniqueTempleNames.length > 0;
  const isManager = isSuperAdmin || hasAssignedLocations;

  return {
    isSuperAdmin,
    isTempleLeadership,
    isManager,
    assignedTempleNames: uniqueTempleNames,
    assignedCenterNames: uniqueCenterNames,
    directlyAssignedCenterNames: uniqueDirectCenterNames,
  };
}

/**
 * Lookup camp registrations by WhatsApp / Phone, Email, or Booking Group ID
 * (Supports devotees, public guests with Group ID, and role 11-16 assigned center/temple managers)
 */
export async function lookupCampRegistrationsAction(
  campSlugOrId: string,
  identifier: string,
  callerUserId?: string
) {
  try {
    let rawId = (identifier || '').trim();
    if (!rawId || rawId.length < 5) {
      return { success: false, error: 'Please enter a complete 10-digit WhatsApp number, valid Email, or Booking Group ID (minimum 5 characters).' };
    }

    // 1. Fetch camp
    const campRes = await query(
      'SELECT id, title, slug, payment_config, refund_config FROM camps WHERE slug = $1 OR id::text = $1',
      [campSlugOrId]
    );

    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp retreat not found.' };
    }

    const camp = campRes.rows[0] as Camp;

    // Check if identifier is email, phone, or group ID
    let isEmail = rawId.includes('@');
    let digitsOnly = rawId.replace(/[^0-9]/g, '');
    let isPhone = digitsOnly.length >= 10;
    let phone10 = isPhone ? digitsOnly.slice(-10) : '';
    // Booking Group ID must strictly start with GRP_ (never loosely treat any 8+ char phone or string as group ID)
    let isGroupId = rawId.toUpperCase().startsWith('GRP_');

    if (!isEmail && !isPhone && !isGroupId) {
      return {
        success: false,
        error: 'Please enter a complete 10-digit mobile number, valid email address, or Booking Group ID (e.g. GRP_...).'
      };
    }

    // Security check: Check authenticated session & managerial roles
    const sessionUser = await getAuthUserFromCookies().catch(() => null);
    const resolvedUserId = sessionUser?.id;

    let managerLoc: {
      isSuperAdmin: boolean;
      isTempleLeadership: boolean;
      isManager: boolean;
      assignedTempleNames: string[];
      assignedCenterNames: string[];
      directlyAssignedCenterNames: string[];
    } = {
      isSuperAdmin: false,
      isTempleLeadership: false,
      isManager: false,
      assignedTempleNames: [],
      assignedCenterNames: [],
      directlyAssignedCenterNames: [],
    };
    let authEmail = '';
    let authPhone = '';

    if (resolvedUserId) {
      const uRes = await query('SELECT id, email, phone, role FROM users WHERE id = $1', [resolvedUserId]);
      const dbUser = uRes.rows[0];
      const role = dbUser?.role;
      const roles = (Array.isArray(role) ? role : [role]).map((r: any) => Number(r)).filter((r: number) => !isNaN(r));

      authEmail = (dbUser?.email || sessionUser?.email || '').trim().toLowerCase();
      authPhone = (dbUser?.phone || '').replace(/[^0-9]/g, '').slice(-10);

      managerLoc = await getManagerAssignedLocations(resolvedUserId, roles);

      if (!managerLoc.isManager) {
        // Ordinary user: strictly verify ownership to prevent scraping other users
        const isOwnEmail = isEmail && rawId.toLowerCase() === authEmail;
        const isOwnPhone = isPhone && phone10 === authPhone;

        if (!isOwnEmail && !isOwnPhone) {
          if (isGroupId) {
            const groupOwnerCheck = await query(
              `SELECT id FROM camp_registrations WHERE camp_id = $1 AND LOWER(group_id) = LOWER($2) AND (
                ($3 <> '' AND LOWER(email) = $3) OR
                ($4 <> '' AND (RIGHT(REGEXP_REPLACE(whatsapp, '[^0-9]', '', 'g'), 10) = $4 OR RIGHT(REGEXP_REPLACE(poc_contact, '[^0-9]', '', 'g'), 10) = $4))
              ) LIMIT 1`,
              [camp.id, rawId, authEmail, authPhone]
            );
            if (groupOwnerCheck.rows.length === 0) {
              return { success: false, error: 'Unauthorized: You can only look up registrations made under your own account.' };
            }
          } else {
            return {
              success: false,
              error: 'Unauthorized: You can only look up and cancel registrations made under your own account.'
            };
          }
        }
      }
    } else if (!isGroupId) {
      // For unauthenticated guests on the public page, require the unique Booking Group ID from confirmation email
      return {
        success: false,
        error: 'Please enter your unique Booking Group ID (e.g. GRP_...) from your confirmation email, or log in to manage your bookings.'
      };
    }

    // 2. Fetch registrations strictly matching exact identifier (No loose wildcard substring scraping)
    const regSql = `
      SELECT 
        id, camp_id, group_id, poc_name, poc_contact, email,
        parent_temple, voice_name, current_temple, current_center,
        participant_name, whatsapp, counselor_name,
        gender, age, married_since_year, camp_track, participant_type,
        first_meal_date, first_meal_type, last_meal_date, last_meal_type,
        dinner_type, accommodation,
        meal_cost, acc_cost, ac_cost, late_fee, entry_cost, total_cost,
        discount_amount, coupon_code,
        payment_method, payment_status, is_cancelled, cancellation_id,
        meals_served, checked_in, checked_in_at, created_at
      FROM camp_registrations
      WHERE camp_id = $1
        AND (
          ($2 <> '' AND LOWER(email) = LOWER($2)) OR
          ($3 <> '' AND (RIGHT(REGEXP_REPLACE(whatsapp, '[^0-9]', '', 'g'), 10) = $3 OR RIGHT(REGEXP_REPLACE(poc_contact, '[^0-9]', '', 'g'), 10) = $3)) OR
          ($4 <> '' AND LOWER(group_id) = LOWER($4))
        )
      ORDER BY created_at ASC
    `;

    const regRes = await query(regSql, [
      camp.id,
      isEmail ? rawId : '',
      phone10,
      isGroupId ? rawId : ''
    ]);

    if (regRes.rows.length === 0) {
      return {
        success: false,
        error: `No registrations found for "${rawId}" in this camp retreat.`
      };
    }

    const pendingUnapproved = regRes.rows.filter(r => r.payment_status !== 'completed' && !r.is_cancelled && r.payment_status !== 'refunded');
    const confirmedRegs = regRes.rows.filter(r => r.payment_status === 'completed' || r.is_cancelled || r.payment_status === 'refunded');

    const hasPendingIdt = pendingUnapproved.some(r => (r.payment_method || '').toUpperCase() === 'IDT');

    if (confirmedRegs.length === 0 && pendingUnapproved.length > 0 && !hasPendingIdt) {
      return {
        success: false,
        error: 'This booking is currently awaiting payment approval (ITT) and has not been confirmed yet. Registrations cannot be cancelled or refunded until payment is approved and confirmed.'
      };
    }

    let matchingRegs = regRes.rows as CampRegistration[];

    // If caller is a manager (and not super admin), verify that the registrations belong to their assigned temple or center
    if (managerLoc.isManager && !managerLoc.isSuperAdmin) {
      if (managerLoc.isTempleLeadership) {
        const lowerTemples = managerLoc.assignedTempleNames.map(t => t.trim().toLowerCase()).filter(Boolean);
        const lowerCenters = managerLoc.assignedCenterNames.map(c => c.trim().toLowerCase()).filter(Boolean);

        matchingRegs = matchingRegs.filter(r => {
          const pt = (r.parent_temple || '').trim().toLowerCase();
          const ct = (r.current_temple || '').trim().toLowerCase();
          const vn = (r.voice_name || '').trim().toLowerCase();
          const cc = (r.current_center || '').trim().toLowerCase();
          const rEmail = (r.email || '').trim().toLowerCase();
          const rPhone = (r.whatsapp || '').replace(/\D/g, '').slice(-10);
          const rPocPhone = (r.poc_contact || '').replace(/\D/g, '').slice(-10);

          const isOwn = Boolean(
            (authEmail && rEmail === authEmail) ||
            (authPhone && (rPhone === authPhone || rPocPhone === authPhone))
          );
          const inAssignedTemple = lowerTemples.some(t => pt === t || ct === t);
          const inAssignedCenter = lowerCenters.some(c => vn === c || cc === c);
          return isOwn || inAssignedTemple || inAssignedCenter;
        });
      } else {
        // Center Managers: strictly restricted to their directly assigned center(s) or own
        const lowerDirectCenters = managerLoc.directlyAssignedCenterNames.map((c: string) => c.trim().toLowerCase()).filter(Boolean);

        matchingRegs = matchingRegs.filter(r => {
          const vn = (r.voice_name || '').trim().toLowerCase();
          const cc = (r.current_center || '').trim().toLowerCase();
          const rEmail = (r.email || '').trim().toLowerCase();
          const rPhone = (r.whatsapp || '').replace(/\D/g, '').slice(-10);
          const rPocPhone = (r.poc_contact || '').replace(/\D/g, '').slice(-10);

          const isOwn = Boolean(
            (authEmail && rEmail === authEmail) ||
            (authPhone && (rPhone === authPhone || rPocPhone === authPhone))
          );
          const inAssignedCenter = lowerDirectCenters.some((c: string) => vn === c || cc === c);
          return isOwn || inAssignedCenter;
        });
      }

      if (matchingRegs.length === 0) {
        return {
          success: false,
          error: 'No registrations found matching this devotee in your assigned temple or center.'
        };
      }
    }

    // 3. Fetch any existing refund requests for these registrations
    const regIds = matchingRegs.map(r => r.id);
    const existingRefundsRes = await query(
      `SELECT * FROM camp_refund_requests WHERE camp_id = $1 AND (
         registration_id = ANY($2::uuid[]) OR 
         ($3 <> '' AND REGEXP_REPLACE(poc_contact, '[^0-9]', '', 'g') LIKE '%' || $3 || '%') OR 
         ($4 <> '' AND LOWER(email) = LOWER($4)) OR
         poc_contact ILIKE '%' || $5 || '%'
       ) ORDER BY created_at DESC`,
      [camp.id, regIds, phone10, isEmail ? rawId : '', rawId]
    );

    return {
      success: true,
      camp,
      registrations: matchingRegs,
      existingRefunds: existingRefundsRes.rows as CampRefundRequest[]
    };
  } catch (error: any) {
    console.error('lookupCampRegistrationsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Submit a cancellation & refund request by devotee (supports full, partial batch attendees, or partial days)
 */
export async function submitCampRefundRequestAction(
  data: {
    campId: string;
    poc_name: string;
    poc_contact: string;
    email: string;
    cancellation_type: 'FULL' | 'PARTIAL_ATTENDEES' | 'PARTIAL_DAYS';
    cancelled_reg_ids: string[];
    updated_itineraries?: Record<string, { first_meal_date: string; first_meal_type: string; last_meal_date: string; last_meal_type: string }>;
    payout_type: 'UPI' | 'BANK';
    upi_id?: string;
    account_name?: string;
    account_number?: string;
    bank_name?: string;
    ifsc_code?: string;
    reason?: string;
  },
  callerUserId?: string
) {
  try {
    if (!data.campId) {
      return { success: false, error: 'Camp ID is required.' };
    }
    if (!data.cancelled_reg_ids || data.cancelled_reg_ids.length === 0) {
      return { success: false, error: 'Please select at least one attendee to cancel or modify.' };
    }

    if (data.payout_type === 'UPI') {
      if (!data.upi_id || !data.upi_id.trim()) {
        return { success: false, error: 'Please enter a valid UPI ID (e.g. devotee@okhdfcbank).' };
      }
    } else {
      if (!data.account_number || !data.account_number.trim()) {
        return { success: false, error: 'Bank account number is required.' };
      }
      if (!data.ifsc_code || !data.ifsc_code.trim()) {
        return { success: false, error: 'Bank IFSC code is required.' };
      }
      if (!data.account_name || !data.account_name.trim()) {
        return { success: false, error: 'Account holder name is required.' };
      }
    }

    // 1. Fetch Camp to get refund_config
    const campRes = await query('SELECT * FROM camps WHERE id = $1', [data.campId]);
    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp not found.' };
    }
    const camp = campRes.rows[0] as Camp;
    const refundConfig = camp.refund_config || {
      enable_refunds: true,
      refund_policy_rules: [],
      refund_meals: true,
      refund_accommodation: true
    };

    if (refundConfig.enable_refunds === false) {
      return { success: false, error: 'Cancellations and refunds are currently not accepted for this camp retreat.' };
    }

    // 2. Fetch the registrations being cancelled
    const regRes = await query(
      `SELECT * FROM camp_registrations WHERE id = ANY($1::uuid[]) AND camp_id = $2`,
      [data.cancelled_reg_ids, data.campId]
    );

    if (regRes.rows.length === 0) {
      return { success: false, error: 'No matching registration records found.' };
    }

    const regs = regRes.rows as CampRegistration[];

    // Security Check: Verify Ownership & Prevent Cancellation / Refund Hijacking
    const callerUser = await getAuthUserFromCookies().catch(() => null);
    const resolvedUserId = callerUser?.id;
    let managerLoc: {
      isSuperAdmin: boolean;
      isTempleLeadership: boolean;
      isManager: boolean;
      assignedTempleNames: string[];
      assignedCenterNames: string[];
      directlyAssignedCenterNames: string[];
    } = {
      isSuperAdmin: false,
      isTempleLeadership: false,
      isManager: false,
      assignedTempleNames: [],
      assignedCenterNames: [],
      directlyAssignedCenterNames: [],
    };
    let authUserEmail = '';
    let authUserPhone = '';
    let authUserName = '';

    if (resolvedUserId) {
      try {
        const uRes = await query('SELECT id, name, email, phone, role FROM users WHERE id = $1', [resolvedUserId]);
        const dbUser = uRes.rows[0];
        authUserName = (dbUser?.name || '').trim();
        authUserEmail = (dbUser?.email || callerUser?.email || '').trim().toLowerCase();
        authUserPhone = (dbUser?.phone || '').replace(/\D/g, '').slice(-10);

        const role = dbUser?.role;
        const roles = (Array.isArray(role) ? role : [role]).map((r: any) => Number(r)).filter((r: number) => !isNaN(r));
        managerLoc = await getManagerAssignedLocations(resolvedUserId, roles);
      } catch {
        // ignore
      }
    }

    for (const reg of regs) {
      if (reg.is_cancelled || reg.payment_status === 'refunded') {
        return {
          success: false,
          error: `Attendee "${reg.participant_name}" has already been cancelled/refunded.`
        };
      }

      if (reg.payment_status !== 'completed') {
        const isIdt = (reg.payment_method || '').toUpperCase() === 'IDT';
        if (!isIdt) {
          return {
            success: false,
            error: `Attendee "${reg.participant_name}" is currently awaiting payment approval (${reg.payment_status}) and is not confirmed yet. Neither the devotee nor the manager can cancel or apply for a refund on an unconfirmed registration.`
          };
        }
      }

      const regEmail = (reg.email || '').trim().toLowerCase();
      const regPhone = (reg.whatsapp || '').replace(/\D/g, '').slice(-10);
      const regPocPhone = (reg.poc_contact || '').replace(/\D/g, '').slice(-10);

      let isAuthorized = false;
      if (managerLoc.isSuperAdmin) {
        isAuthorized = true;
      } else if (managerLoc.isTempleLeadership) {
        // Temple leadership can cancel for own, assigned temple, or assigned centers
        const isOwn = Boolean(
          (authUserEmail && regEmail === authUserEmail) ||
          (authUserPhone && (regPhone === authUserPhone || regPocPhone === authUserPhone))
        );
        const lowerTemples = managerLoc.assignedTempleNames.map(t => t.trim().toLowerCase()).filter(Boolean);
        const lowerCenters = managerLoc.assignedCenterNames.map(c => c.trim().toLowerCase()).filter(Boolean);
        const pt = (reg.parent_temple || '').trim().toLowerCase();
        const ct = (reg.current_temple || '').trim().toLowerCase();
        const vn = (reg.voice_name || '').trim().toLowerCase();
        const cc = (reg.current_center || '').trim().toLowerCase();

        const inAssignedTemple = lowerTemples.some(t => pt === t || ct === t);
        const inAssignedCenter = lowerCenters.some(c => vn === c || cc === c);
        isAuthorized = isOwn || inAssignedTemple || inAssignedCenter;
      } else if (managerLoc.isManager) {
        // Center Managers (Roles 14, 15, 16, 17) can ONLY cancel registrations for their OWN DIRECTLY ASSIGNED CENTER(S) or their own personal registration!
        // They CANNOT cancel registrations belonging to other centers!
        const isOwn = Boolean(
          (authUserEmail && regEmail === authUserEmail) ||
          (authUserPhone && (regPhone === authUserPhone || regPocPhone === authUserPhone))
        );
        const lowerDirectCenters = managerLoc.directlyAssignedCenterNames.map((c: string) => c.trim().toLowerCase()).filter(Boolean);
        const vn = (reg.voice_name || '').trim().toLowerCase();
        const cc = (reg.current_center || '').trim().toLowerCase();

        const inAssignedCenter = lowerDirectCenters.some((c: string) => vn === c || cc === c);
        isAuthorized = isOwn || inAssignedCenter;
      } else if (resolvedUserId) {
        // Authenticated ordinary users can ONLY cancel registrations matching their OWN verified credentials
        isAuthorized = Boolean(
          (authUserEmail && regEmail === authUserEmail) ||
          (authUserPhone && (regPhone === authUserPhone || regPocPhone === authUserPhone))
        );
      } else {
        // Unauthenticated guests must match the registration's email or phone
        const cleanPocContact = (data.poc_contact || '').replace(/\D/g, '').slice(-10);
        const dataEmail = (data.email || '').trim().toLowerCase();
        isAuthorized = Boolean(
          (dataEmail && regEmail && dataEmail === regEmail) ||
          (cleanPocContact && (regPhone === cleanPocContact || regPocPhone === cleanPocContact))
        );
      }

      if (!isAuthorized) {
        return {
          success: false,
          error: `Security verification failed: You are not authorized to cancel attendee "${reg.participant_name}". Cancellation is only allowed for your own bookings or devotees in your assigned temple/center.`
        };
      }
    }

    // 3. Calculate per-registration refund (supports pre-camp date tiers + during-camp per-sub-camp rules)
    const refundCalc = calculateCampRefundForRegistrations(camp, regs);
    const baseRefundPercent = refundCalc.baseRefundPercent;
    const tierLabel = refundCalc.tierLabel;

    const totalOriginalAmount = refundCalc.totalOriginalAmount;
    const totalBaseFeeRefund = refundCalc.totalBaseFeeRefund;
    const totalMealRefund = refundCalc.totalMealRefund;
    const totalAccRefund = refundCalc.totalAccRefund;
    const totalLateFee = refundCalc.totalLateFee;
    const calculatedRefundAmount = refundCalc.totalRefundAmount;

    const cancelledRegistrationsSummary = refundCalc.registrations.map((r) => ({
      reg_id: r.reg_id,
      participant_name: r.participant_name,
      camp_track: r.camp_track,
      original_total: r.original_total,
      actual_paid: r.actual_paid,
      discount_amount: r.discount_amount,
      base_cost: r.base_cost,
      meal_cost: r.meal_cost,
      acc_cost: r.acc_cost,
      late_fee: r.late_fee,
      refund_amount: r.refund_amount,
      refund_percent: r.refund_percent,
      policy_mode: r.policy_mode,
      tier_label: r.tier_label,
      voice_name: r.voice_name,
      parent_temple: r.parent_temple,
      notes: r.notes
    }));

    // 4. Insert Refund Request
    const insertSql = `
      INSERT INTO camp_refund_requests (
        camp_id, registration_id, group_id,
        poc_name, poc_contact, email,
        cancellation_type, cancelled_registrations,
        original_total_amount, refund_amount, breakdown,
        payout_type, upi_id, account_name, account_number, bank_name, ifsc_code,
        reason, status, admin_notes
      ) VALUES (
        $1, $2, $3,
        $4, $5, $6,
        $7, $8,
        $9, $10, $11,
        $12, $13, $14, $15, $16, $17,
        $18, 'pending', $19
      ) RETURNING *
    `;

    const primaryReg = regs[0];
    const initialAdminNote = totalLateFee > 0 && calculatedRefundAmount === 0
      ? `Registration included ₹${totalLateFee} late fee which is strictly non-refundable.`
      : null;

    const cancelledByRole = managerLoc.isSuperAdmin
      ? 'Super Admin'
      : managerLoc.isTempleLeadership
        ? 'Temple Leadership'
        : managerLoc.isManager
          ? 'Center Manager'
          : resolvedUserId
            ? 'Devotee (Self)'
            : 'Guest / POC';

    const breakdown = {
      base_fee_refund: totalBaseFeeRefund,
      meal_refund: totalMealRefund,
      acc_refund: totalAccRefund,
      late_fee: totalLateFee,
      tier_label: tierLabel,
      base_refund_percent: baseRefundPercent,
      non_refundable_fee: totalLateFee + Math.max(0, (totalOriginalAmount - totalLateFee) - calculatedRefundAmount),
      cancelled_by_user_id: resolvedUserId || null,
      cancelled_by_name: authUserName || data.poc_name || primaryReg.poc_name || null,
      cancelled_by_email: authUserEmail || data.email || primaryReg.email || null,
      cancelled_by_role: cancelledByRole,
    };

    // 4 & 5. Atomically lock registrations, insert refund request, and mark registrations cancelled
    const client = await pool.connect();
    let newRefundReq: any;
    try {
      await client.query('BEGIN');

      const lockRes = await client.query(
        `SELECT id, participant_name, is_cancelled, payment_status
         FROM camp_registrations
         WHERE id = ANY($1::uuid[]) AND camp_id = $2
         FOR UPDATE`,
        [data.cancelled_reg_ids, data.campId]
      );
      for (const lockedReg of lockRes.rows) {
        if (lockedReg.is_cancelled || lockedReg.payment_status === 'refunded') {
          await client.query('ROLLBACK');
          return {
            success: false,
            error: `Attendee "${lockedReg.participant_name}" has already been cancelled/refunded.`
          };
        }
      }

      const insertRes = await client.query(insertSql, [
        data.campId,
        primaryReg.id,
        primaryReg.group_id || null,
        data.poc_name || primaryReg.poc_name,
        data.poc_contact || primaryReg.poc_contact,
        data.email || primaryReg.email,
        data.cancellation_type,
        JSON.stringify(cancelledRegistrationsSummary),
        totalOriginalAmount,
        calculatedRefundAmount,
        JSON.stringify(breakdown),
        data.payout_type,
        data.upi_id?.trim() || null,
        data.account_name?.trim() || null,
        data.account_number?.trim() || null,
        data.bank_name?.trim() || null,
        data.ifsc_code?.trim() || null,
        data.reason?.trim() || null,
        initialAdminNote
      ]);

      newRefundReq = insertRes.rows[0];

      await client.query(
        `UPDATE camp_registrations
         SET is_cancelled = true,
             cancellation_id = $1,
             cancelled_at = NOW(),
             cancellation_reason = $2,
             payment_status = 'pending',
             updated_at = NOW()
         WHERE id = ANY($3::uuid[]) AND camp_id = $4`,
        [newRefundReq.id, data.reason || 'Devotee cancellation request', data.cancelled_reg_ids, data.campId]
      );

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    revalidatePath(`/dashboard/admin/camps/${data.campId}/registrations`);
    return {
      success: true,
      refundRequest: newRefundReq as CampRefundRequest,
      refundAmount: calculatedRefundAmount,
      breakdown
    };
  } catch (error: any) {
    console.error('submitCampRefundRequestAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Financial Accounting & Audit: Get transactions grouped by payment batch
 * Super Admins can query all camps or a specific camp.
 * Camp Finance/Payment Approvals coordinators can query their assigned camp.
 */
export async function getAllCampTransactionsAction(targetCampId?: string) {
  try {
    const { isSuperAdmin, campAllocations } = await verifyAdminAuth();

    const hasFinanceAccess = isSuperAdmin || (
      targetCampId && campAllocations.some(a => a.camp_id === targetCampId && (a.permission_type === 'payment_approvals' || a.permission_type === 'both'))
    );

    if (!hasFinanceAccess) {
      return { success: false, error: 'Forbidden: Financial audit & payment approval privileges required.' };
    }

    await ensureAccommodationCorrectionSchema();

    const txSql = `
      SELECT 
        COALESCE(r.group_id, r.payment_id, r.id::text) AS txn_id,
        r.camp_id,
        c.title AS camp_title,
        c.slug AS camp_slug,
        MAX(r.poc_name) AS poc_name,
        MAX(r.poc_contact) AS poc_contact,
        MAX(r.email) AS email,
        MAX(r.payment_method) AS payment_method,
        MAX(r.payment_status) AS payment_status,
        MAX(r.payment_id) AS payment_id,
        MAX(r.order_id) AS order_id,
        MAX(r.deduction_source) AS deduction_source,
        MAX(r.passcode) AS passcode,
        MAX(r.payment_screenshot_url) AS payment_screenshot_url,
        MAX(r.verified_at) AS verified_at,
        MAX(r.verified_by) AS verified_by,
        MAX(r.upgrade_payment_method) AS upgrade_payment_method,
        MAX(r.upgrade_payment_status) AS upgrade_payment_status,
        MAX(r.upgrade_transaction_ref) AS upgrade_transaction_ref,
        MAX(r.upgrade_transaction_date) AS upgrade_transaction_date,
        MAX(r.upgrade_deduction_source) AS upgrade_deduction_source,
        MAX(r.upgrade_payment_screenshot_url) AS upgrade_payment_screenshot_url,
        MAX(r.upgrade_verified_at) AS upgrade_verified_at,
        COALESCE(SUM(CASE WHEN COALESCE(r.is_cancelled, false) = false THEN COALESCE(r.upgrade_amount, 0) ELSE 0 END), 0)::numeric AS total_upgrade_amount,
        MIN(r.created_at) AS created_at,
        COUNT(r.id)::int AS participant_count,
        COALESCE(SUM(r.total_cost), 0)::numeric AS gross_amount,
        COALESCE(SUM(
          CASE 
            WHEN r.payment_method IN ('COUPON', 'ROLE_WAIVER', 'FREE') THEN 0
            ELSE GREATEST(0, r.total_cost - COALESCE(r.discount_amount, 0))
          END
        ), 0)::numeric AS total_amount,
        COALESCE(SUM(r.meal_cost), 0)::numeric AS total_meal_cost,
        COALESCE(SUM(r.acc_cost + COALESCE(r.ac_cost, 0)), 0)::numeric AS total_acc_cost,
        COALESCE(SUM(r.late_fee), 0)::numeric AS total_late_fee,
        COALESCE(SUM(r.entry_cost), 0)::numeric AS total_entry_cost,
        COALESCE(SUM(
          CASE
            WHEN r.payment_method IN ('COUPON', 'ROLE_WAIVER', 'FREE') THEN r.total_cost
            ELSE COALESCE(r.discount_amount, 0)
          END
        ), 0)::numeric AS total_discount,
        MAX(r.coupon_code) AS coupon_code,
        JSON_AGG(
          json_build_object(
            'id', r.id,
            'participant_name', r.participant_name,
            'whatsapp', r.whatsapp,
            'camp_track', r.camp_track,
            'participant_type', r.participant_type,
            'gender', r.gender,
            'voice_name', r.voice_name,
            'parent_temple', r.parent_temple,
            'counselor_name', r.counselor_name,
            'accommodation', r.accommodation,
            'first_meal_date', r.first_meal_date,
            'first_meal_type', r.first_meal_type,
            'last_meal_date', r.last_meal_date,
            'last_meal_type', r.last_meal_type,
            'total_cost', r.total_cost,
            'meal_cost', r.meal_cost,
            'acc_cost', r.acc_cost,
            'ac_cost', r.ac_cost,
            'late_fee', r.late_fee,
            'entry_cost', r.entry_cost,
            'discount_amount', r.discount_amount,
            'is_cancelled', r.is_cancelled,
            'payment_status', r.payment_status
          )
        ) AS participants
      FROM camp_registrations r
      JOIN camps c ON c.id = r.camp_id
      ${targetCampId ? 'WHERE r.camp_id = $1' : ''}
      GROUP BY COALESCE(r.group_id, r.payment_id, r.id::text), r.camp_id, c.title, c.slug
      ORDER BY MIN(r.created_at) DESC
    `;

    const txRes = targetCampId ? await query(txSql, [targetCampId]) : await query(txSql);
    const transactions = txRes.rows as CampAuditTransaction[];

    // Fetch tracked online payment orders from camp_payment_orders
    let campOrders: any[] = [];
    try {
      const ordersRes = targetCampId
        ? await query('SELECT * FROM camp_payment_orders WHERE camp_id = $1 ORDER BY created_at DESC LIMIT 200', [targetCampId])
        : await query('SELECT * FROM camp_payment_orders ORDER BY created_at DESC LIMIT 200');
      campOrders = ordersRes.rows;
    } catch (orderErr) {
      console.warn('camp_payment_orders query warning:', orderErr);
    }

    // Fetch active/known camps to resolve camp titles
    const campsRes = targetCampId
      ? await query('SELECT id, title, slug, tracks, meal_pricing, special_waivers, payment_config FROM camps WHERE id = $1', [targetCampId])
      : await query('SELECT id, title, slug, tracks, meal_pricing, special_waivers, payment_config FROM camps');
    const allCamps = campsRes.rows;

    // Fetch recent live payments from Razorpay API
    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const isTestGateway = Boolean(keyId && keyId.startsWith('rzp_test_'));
    let rzpPayments: any[] = [];
    if (keyId && keySecret) {
      try {
        const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
        const rzpRes = await razorpay.payments.all({ count: 100 });
        rzpPayments = rzpRes.items || [];
      } catch (rzpErr) {
        console.warn('Warning fetching Razorpay payments:', rzpErr);
      }
    }

    const handledPaymentIds = new Set<string>();
    const handledOrderIds = new Set<string>();

    // Pre-register all Journey Prasadam Razorpay payment/order IDs so the camp reconciliation loop never flags them as missing camp bookings
    try {
      const jpIdsRes = targetCampId
        ? await query(
            `SELECT razorpay_payment_id, razorpay_order_id
             FROM public.camp_journey_prasadam_orders
             WHERE camp_id = $1`,
            [targetCampId]
          )
        : await query(
            `SELECT razorpay_payment_id, razorpay_order_id
             FROM public.camp_journey_prasadam_orders
             ORDER BY created_at DESC LIMIT 500`
          );
      for (const row of jpIdsRes.rows) {
        if (row.razorpay_payment_id) handledPaymentIds.add(String(row.razorpay_payment_id));
        if (row.razorpay_order_id) handledOrderIds.add(String(row.razorpay_order_id));
      }
    } catch (jpIdErr) {
      console.warn('Warning pre-indexing Journey Prasadam IDs:', jpIdErr);
    }

    const ordersByOrderId = new Map<string, any>();
    const ordersByPaymentId = new Map<string, any>();
    const confirmedExtensionsByRegId = new Map<string, any[]>();
    for (const o of campOrders) {
      if (o.order_id) ordersByOrderId.set(o.order_id, o);
      if (o.payment_id) ordersByPaymentId.set(o.payment_id, o);
      if (o.order_type === 'extension' && o.booking_status === 'confirmed' && o.extension_registration_id) {
        if (o.order_id) handledOrderIds.add(o.order_id);
        if (o.payment_id) handledPaymentIds.add(o.payment_id);
        const list = confirmedExtensionsByRegId.get(o.extension_registration_id) || [];
        list.push(o);
        confirmedExtensionsByRegId.set(o.extension_registration_id, list);
      }
    }

    // Index existing registrations & enrich with live gateway status if available
    for (const t of transactions) {
      t.booking_status = 'confirmed';
      if (t.payment_id) handledPaymentIds.add(t.payment_id);
      if (t.order_id) handledOrderIds.add(t.order_id);

      const matchedOrder = (t.order_id && ordersByOrderId.get(t.order_id)) || (t.payment_id && ordersByPaymentId.get(t.payment_id));
      const matchedRzp = rzpPayments.find(p => p.id === t.payment_id || (t.order_id && p.order_id === t.order_id));
      if (matchedRzp) {
        t.gateway_status = matchedRzp.status;
        t.gateway_fee = matchedRzp.fee ? matchedRzp.fee / 100 : undefined;
        t.gateway_tax = matchedRzp.tax ? matchedRzp.tax / 100 : undefined;
        t.gateway_method = matchedRzp.method;
      }

      const campForTxn = allCamps.find((c: any) => c.id === t.camp_id);
      const surchargePct = Number(
        campForTxn?.payment_config?.surcharge_percent ??
        (campForTxn as any)?.online_payment_surcharge_percent ??
        0
      );

      // Net camp fee received by Gurukul/Camp
      t.net_camp_fee = Number(t.total_amount || 0);

      // Collect any confirmed date-extension orders linked to participants in this transaction
      const participantIds: string[] = Array.isArray(t.participants)
        ? t.participants.map((p: any) => p?.id).filter(Boolean)
        : [];
      const linkedExtensions: any[] = [];
      for (const pid of participantIds) {
        const exts = confirmedExtensionsByRegId.get(pid);
        if (exts && exts.length > 0) {
          linkedExtensions.push(...exts);
        }
      }

      let extensionGrossTotal = 0;
      const extensionLogRows: any[] = [];
      if (linkedExtensions.length > 0) {
        (t as any).extensions = linkedExtensions.map((ext) => {
          const meta = typeof ext.extension_metadata === 'string'
            ? JSON.parse(ext.extension_metadata || '{}')
            : (ext.extension_metadata || {});
          const extRzp = rzpPayments.find(p => p.id === ext.payment_id || (ext.order_id && p.order_id === ext.order_id));
          if (extRzp?.id) handledPaymentIds.add(extRzp.id);
          if (ext.order_id) handledOrderIds.add(ext.order_id);
          const extGross = Number(ext.amount || 0) > 0
            ? Number(ext.amount)
            : (extRzp && Number(extRzp.amount) > 0 ? Number(extRzp.amount) / 100 : 0);
          extensionGrossTotal += extGross;
          const extraBase = Number(meta.extraBaseAmount || 0);
          const surchargeAmt = Number(meta.surchargeAmount || Math.max(0, extGross - extraBase));

          extensionLogRows.push({
            txn_id: `ext_${ext.order_id || ext.id}`,
            camp_id: t.camp_id,
            camp_title: t.camp_title,
            camp_slug: t.camp_slug,
            poc_name: ext.payer_name || t.poc_name,
            poc_contact: ext.payer_contact || t.poc_contact,
            email: ext.payer_email || t.email,
            payment_method: 'RAZORPAY',
            payment_status: 'completed',
            booking_status: 'confirmed',
            is_extension_log: true,
            parent_order_id: t.order_id || '',
            parent_payment_id: t.payment_id || '',
            parent_registration_id: ext.extension_registration_id || '',
            extension_dates: meta.firstMealDate && meta.lastMealDate
              ? `${meta.firstMealDate} (${meta.firstMealType || 'Breakfast'}) → ${meta.lastMealDate} (${meta.lastMealType || 'Dinner'})`
              : '',
            payment_id: ext.payment_id || extRzp?.id || '',
            order_id: ext.order_id || '',
            created_at: ext.created_at || t.created_at,
            participant_count: 1,
            gross_amount: extraBase,
            total_amount: extraBase,
            net_camp_fee: extraBase,
            gross_paid_amount: extGross,
            gateway_surcharge: surchargeAmt,
            gateway_status: extRzp?.status || 'captured',
            gateway_fee: extRzp?.fee ? extRzp.fee / 100 : undefined,
            gateway_tax: extRzp?.tax ? extRzp.tax / 100 : undefined,
            gateway_method: extRzp?.method,
            participants: t.participants?.filter((p: any) => p?.id === ext.extension_registration_id) || [],
          });

          return {
            order_id: ext.order_id,
            payment_id: ext.payment_id || extRzp?.id || '',
            amount: extGross,
            extra_base_amount: extraBase,
            surcharge_amount: surchargeAmt,
            first_meal_date: meta.firstMealDate,
            first_meal_type: meta.firstMealType,
            last_meal_date: meta.lastMealDate,
            last_meal_type: meta.lastMealType,
            created_at: ext.created_at,
          };
        });
      }
      // Link Accommodation Correction / Upgrade Balance payments as a separate transaction row
      const upgradeAmt = Number((t as any).total_upgrade_amount || 0);
      if (upgradeAmt > 0) {
        // Keep the parent row strictly for the 1st (original) payment amount
        t.total_amount = Math.max(0, Number(t.total_amount || 0) - upgradeAmt);
        t.gross_amount = Math.max(0, Number(t.gross_amount || 0) - upgradeAmt);
        t.net_camp_fee = Math.max(0, Number(t.net_camp_fee || 0) - upgradeAmt);

        const upgRef = (t as any).upgrade_transaction_ref || '';
        const upgMethod = String((t as any).upgrade_payment_method || 'RAZORPAY').toUpperCase();
        const upgStatus = String((t as any).upgrade_payment_status || 'completed').toLowerCase();
        const upgRzp = upgMethod === 'RAZORPAY' && upgRef
          ? rzpPayments.find((p) => p.id === upgRef || p.order_id === upgRef)
          : undefined;

        if (upgRzp?.id) handledPaymentIds.add(upgRzp.id);
        if (upgRzp?.order_id) handledOrderIds.add(upgRzp.order_id);
        if (upgRef) handledPaymentIds.add(upgRef);

        const upgGross = upgRzp && Number(upgRzp.amount) > 0
          ? Number(upgRzp.amount) / 100
          : upgradeAmt;
        const upgSurcharge = upgMethod === 'RAZORPAY' ? Math.max(0, upgGross - upgradeAmt) : 0;

        (t as any).accommodation_upgrades = [
          {
            order_id: upgRzp?.order_id || upgRef || `upg_${t.txn_id}`,
            payment_id: upgRef || upgRzp?.id || '',
            amount: upgGross,
            upgrade_amount: upgradeAmt,
            payment_method: upgMethod,
            payment_status: upgStatus,
            created_at: (t as any).upgrade_verified_at || (t as any).upgrade_transaction_date || t.created_at,
          },
        ];

        extensionLogRows.push({
          txn_id: `upg_${upgRef || t.txn_id}`,
          camp_id: t.camp_id,
          camp_title: t.camp_title,
          camp_slug: t.camp_slug,
          poc_name: t.poc_name,
          poc_contact: t.poc_contact,
          email: t.email,
          payment_method: upgMethod,
          payment_status: upgStatus,
          booking_status: 'confirmed',
          is_accommodation_upgrade_log: true,
          parent_order_id: t.order_id || t.payment_id || t.txn_id,
          parent_payment_id: t.payment_id || '',
          payment_id: upgRef || upgRzp?.id || '',
          order_id: upgRzp?.order_id || '',
          deduction_source: (t as any).upgrade_deduction_source || t.deduction_source || '',
          payment_screenshot_url: (t as any).upgrade_payment_screenshot_url || '',
          created_at: (t as any).upgrade_verified_at || (t as any).upgrade_transaction_date || t.created_at,
          participant_count: t.participant_count,
          gross_amount: upgradeAmt,
          total_amount: upgradeAmt,
          net_camp_fee: upgradeAmt,
          gross_paid_amount: upgGross,
          gateway_surcharge: upgSurcharge,
          gateway_status: upgRzp?.status || (upgStatus === 'completed' ? 'captured' : upgStatus),
          gateway_fee: upgRzp?.fee ? upgRzp.fee / 100 : undefined,
          gateway_tax: upgRzp?.tax ? upgRzp.tax / 100 : undefined,
          gateway_method: upgRzp?.method,
          participants: t.participants || [],
        });
      }

      if (extensionLogRows.length > 0) {
        (t as any)._extensionLogRows = extensionLogRows;
      }

      // Gross amount paid by devotee at checkout (including gateway surcharge + any extension/upgrade payments)
      if (t.payment_method === 'RAZORPAY') {
        let baseGross = 0;
        if (matchedOrder && Number(matchedOrder.amount) > 0) {
          baseGross = Number(matchedOrder.amount);
        } else if (matchedRzp && Number(matchedRzp.amount) > 0) {
          baseGross = Number(matchedRzp.amount) / 100;
        } else {
          const baseNetWithoutExt = Math.max(
            0,
            t.net_camp_fee - linkedExtensions.reduce((s, ext) => {
              const m = typeof ext.extension_metadata === 'string' ? JSON.parse(ext.extension_metadata || '{}') : (ext.extension_metadata || {});
              return s + Number(m.extraBaseAmount || 0);
            }, 0)
          );
          baseGross = surchargePct > 0 ? Math.round(baseNetWithoutExt * (1 + surchargePct / 100)) : baseNetWithoutExt;
        }
        t.gross_paid_amount = baseGross + extensionGrossTotal;
        t.gateway_surcharge = Math.max(0, t.gross_paid_amount - t.net_camp_fee);
      } else {
        t.gross_paid_amount = t.net_camp_fee;
        t.gateway_surcharge = 0;
      }
    }

    // Process Razorpay payments not yet in camp_registrations
    for (const p of rzpPayments) {
      if (handledPaymentIds.has(p.id) || (p.order_id && handledOrderIds.has(p.order_id))) {
        continue;
      }

      const orderDoc = (p.order_id && ordersByOrderId.get(p.order_id)) || ordersByPaymentId.get(p.id);
      if (orderDoc && (orderDoc.status === 'reconciled_externally' || orderDoc.status === 'dismissed')) {
        continue;
      }

      const isJourneyPrasadamPayment =
        (p.description || '').toLowerCase().includes('journey prasadam') ||
        (p.notes?.payment_for || '').toLowerCase().includes('journey prasadam') ||
        (p.notes?.type || '').toLowerCase() === 'camp_journey_prasadam';
      if (isJourneyPrasadamPayment) {
        continue;
      }

      const isCampDescription = (p.description || '').toLowerCase().includes('camp');
      const isCampNotes = (p.notes?.payment_for || '').toLowerCase().includes('camp') || (p.notes?.website || '').includes('camp');
      const isCampOrder = !!orderDoc || isCampDescription || isCampNotes;

      // Only include camp-related transactions
      if (!isCampOrder) {
        continue;
      }

      let matchedCamp = allCamps.find((c: any) =>
        c.id === orderDoc?.camp_id ||
        (p.notes?.camp_id && c.id === p.notes.camp_id) ||
        (p.notes?.payment_for && c.title.toLowerCase() === p.notes.payment_for.toLowerCase()) ||
        (p.description && p.description.toLowerCase().includes(c.title.toLowerCase()))
      );

      // Do NOT arbitrarily assign unmapped or old test camp payments to unrelated camps
      if (!matchedCamp) {
        continue;
      }

      if (targetCampId && matchedCamp?.id !== targetCampId) {
        continue;
      }

      handledPaymentIds.add(p.id);
      if (p.order_id) handledOrderIds.add(p.order_id);

      const campTitle = matchedCamp?.title || p.notes?.payment_for || 'Camp Retreat';
      const campSlug = matchedCamp?.slug || '';
      const campId = matchedCamp?.id || '';

      const payerName = orderDoc?.payer_name || p.notes?.payer_name || (p.email ? p.email.split('@')[0] : 'Devotee');
      const payerContact = orderDoc?.payer_contact || p.contact || '';
      const payerEmail = orderDoc?.payer_email || p.email || '';
      const paidGrossAmount = Number(p.amount || 0) / 100;
      const paymentCreatedAt = new Date((p.created_at || Date.now() / 1000) * 1000).toISOString();
      const surchargePct = Number(
        matchedCamp?.payment_config?.surcharge_percent ??
        (matchedCamp as any)?.online_payment_surcharge_percent ??
        0
      );
      const calculatedNetCampFee = surchargePct > 0 ? Math.round(paidGrossAmount / (1 + surchargePct / 100)) : paidGrossAmount;
      const gatewaySurcharge = Math.max(0, paidGrossAmount - calculatedNetCampFee);

      let bookingStatus: 'confirmed' | 'missing_booking' | 'failed' | 'abandoned' = 'missing_booking';
      let paymentStatus = 'missing_booking';
      let errorMsg: string | undefined = undefined;

      if (p.status === 'captured') {
        bookingStatus = 'missing_booking';
        paymentStatus = 'missing_booking';
        errorMsg = '⚠️ Razorpay payment was successful, but NO camp booking exists in Gurukul! Reconcile or refund required.';
      } else if (p.status === 'failed') {
        bookingStatus = 'failed';
        paymentStatus = 'failed';
        errorMsg = p.error_description || p.error_reason || 'Payment failed on gateway';
      } else {
        bookingStatus = 'abandoned';
        paymentStatus = 'abandoned';
        errorMsg = `Gateway status: ${p.status}`;
      }

      const entriesPayload = orderDoc?.entries_payload
        ? (typeof orderDoc.entries_payload === 'string' ? JSON.parse(orderDoc.entries_payload) : orderDoc.entries_payload)
        : [];

      transactions.push({
        txn_id: p.id,
        camp_id: campId,
        camp_title: campTitle,
        camp_slug: campSlug,
        poc_name: payerName,
        poc_contact: payerContact,
        email: payerEmail,
        payment_method: 'RAZORPAY',
        payment_status: paymentStatus,
        booking_status: bookingStatus,
        gateway_status: p.status,
        gateway_fee: p.fee ? p.fee / 100 : undefined,
        gateway_tax: p.tax ? p.tax / 100 : undefined,
        gateway_method: p.method,
        error_code: p.error_code,
        error_message: errorMsg,
        entries_payload: entriesPayload,
        payment_id: p.id,
        order_id: p.order_id,
        created_at: paymentCreatedAt,
        participant_count: Array.isArray(entriesPayload) ? entriesPayload.length : 0,
        gross_amount: paidGrossAmount,
        total_amount: calculatedNetCampFee,
        net_camp_fee: calculatedNetCampFee,
        gross_paid_amount: paidGrossAmount,
        gateway_surcharge: gatewaySurcharge,
        is_test_mode: isTestGateway,
        total_meal_cost: 0,
        total_acc_cost: 0,
        total_late_fee: 0,
        total_entry_cost: 0,
        total_discount: 0,
        participants: Array.isArray(entriesPayload) ? entriesPayload.map((ep: any, idx: number) => ({
          id: `payload_${idx}`,
          participant_name: ep.participant_name || ep.participantName || payerName,
          whatsapp: ep.whatsapp || ep.phone || payerContact,
          camp_track: ep.camp_track || ep.campTrack || 'Standard',
          participant_type: ep.participant_type || ep.participantType || 'Camp Participant',
          gender: ep.gender || 'Male',
          voice_name: ep.voice_name || ep.voiceName,
          parent_temple: ep.parent_temple || ep.parentTemple,
          counselor_name: ep.counselor_name || ep.counselorName,
          accommodation: ep.accommodation || 'No',
          first_meal_date: ep.first_meal_date || ep.firstMealDate,
          first_meal_type: ep.first_meal_type || ep.firstMealType,
          last_meal_date: ep.last_meal_date || ep.lastMealDate,
          last_meal_type: ep.last_meal_type || ep.lastMealType,
          total_cost: Number(ep.total_cost || 0),
          meal_cost: Number(ep.meal_cost || 0),
          acc_cost: Number(ep.acc_cost || 0),
          payment_status: paymentStatus,
        })) : [],
        refund: null,
      });
    }

    // Process remaining records in camp_payment_orders
    for (const o of campOrders) {
      if (handledOrderIds.has(o.order_id) || (o.payment_id && handledPaymentIds.has(o.payment_id))) {
        continue;
      }
      if (o.status === 'reconciled_externally' || o.status === 'dismissed') {
        continue;
      }

      let matchedCamp = allCamps.find((c: any) => c.id === o.camp_id);
      if (!matchedCamp) {
        continue;
      }
      if (targetCampId && matchedCamp?.id !== targetCampId && o.camp_id !== targetCampId) {
        continue;
      }

      handledOrderIds.add(o.order_id);
      if (o.payment_id) handledPaymentIds.add(o.payment_id);

      const campTitle = matchedCamp?.title || 'Camp Retreat';
      const campSlug = matchedCamp?.slug || '';
      const campId = matchedCamp?.id || o.camp_id || '';
      const amount = Number(o.amount || 0);

      const grossOrderAmount = Number(o.amount || 0);
      const surchargePct = Number(
        matchedCamp?.payment_config?.surcharge_percent ??
        (matchedCamp as any)?.online_payment_surcharge_percent ??
        0
      );
      const calculatedNetCampFee = surchargePct > 0 ? Math.round(grossOrderAmount / (1 + surchargePct / 100)) : grossOrderAmount;
      const gatewaySurcharge = Math.max(0, grossOrderAmount - calculatedNetCampFee);

      const entriesPayload = o.entries_payload
        ? (typeof o.entries_payload === 'string' ? JSON.parse(o.entries_payload) : o.entries_payload)
        : [];

      let bookingStatus: 'confirmed' | 'missing_booking' | 'failed' | 'abandoned' = 'abandoned';
      let paymentStatus = 'abandoned';
      if (o.status === 'captured' || o.status === 'registration_failed') {
        bookingStatus = 'missing_booking';
        paymentStatus = 'missing_booking';
      } else if (o.status === 'failed') {
        bookingStatus = 'failed';
        paymentStatus = 'failed';
      }

      transactions.push({
        txn_id: o.order_id,
        camp_id: campId,
        camp_title: campTitle,
        camp_slug: campSlug,
        poc_name: o.payer_name || 'Devotee',
        poc_contact: o.payer_contact || '',
        email: o.payer_email || '',
        payment_method: 'RAZORPAY',
        payment_status: paymentStatus,
        booking_status: bookingStatus,
        gateway_status: o.status,
        error_code: o.error_code,
        error_message: o.error_message || (bookingStatus === 'missing_booking' ? 'Registration failed after payment' : 'Order abandoned'),
        entries_payload: entriesPayload,
        payment_id: o.payment_id,
        order_id: o.order_id,
        created_at: new Date(o.created_at).toISOString(),
        participant_count: Array.isArray(entriesPayload) ? entriesPayload.length : 0,
        gross_amount: grossOrderAmount,
        total_amount: calculatedNetCampFee,
        net_camp_fee: calculatedNetCampFee,
        gross_paid_amount: grossOrderAmount,
        gateway_surcharge: gatewaySurcharge,
        is_test_mode: isTestGateway,
        total_meal_cost: 0,
        total_acc_cost: 0,
        total_late_fee: 0,
        total_entry_cost: 0,
        total_discount: 0,
        participants: Array.isArray(entriesPayload) ? entriesPayload.map((ep: any, idx: number) => ({
          id: `order_payload_${idx}`,
          participant_name: ep.participant_name || ep.participantName || o.payer_name || 'Devotee',
          whatsapp: ep.whatsapp || ep.phone || o.payer_contact || '',
          camp_track: ep.camp_track || ep.campTrack || 'Standard',
          participant_type: ep.participant_type || ep.participantType || 'Camp Participant',
          gender: ep.gender || 'Male',
          voice_name: ep.voice_name || ep.voiceName,
          parent_temple: ep.parent_temple || ep.parentTemple,
          counselor_name: ep.counselor_name || ep.counselorName,
          accommodation: ep.accommodation || 'No',
          first_meal_date: ep.first_meal_date || ep.firstMealDate,
          first_meal_type: ep.first_meal_type || ep.firstMealType,
          last_meal_date: ep.last_meal_date || ep.lastMealDate,
          last_meal_type: ep.last_meal_type || ep.lastMealType,
          total_cost: Number(ep.total_cost || 0),
          meal_cost: Number(ep.meal_cost || 0),
          acc_cost: Number(ep.acc_cost || 0),
          payment_status: paymentStatus,
        })) : [],
        refund: null,
      });
    }

    // Sort all transactions chronologically (latest first)
    transactions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    // Fetch all refunds across camps to cross-reference
    const refundsSql = `
      SELECT r.*, 
        c.title AS camp_title, 
        c.slug AS camp_slug,
        orig_pay.payment_method,
        orig_pay.deduction_source,
        orig_pay.passcode,
        orig_pay.payment_id,
        orig_pay.order_id,
        orig_pay.transaction_ref,
        orig_pay.payment_screenshot_url,
        orig_pay.payment_status AS orig_payment_status,
        orig_pay.verified_at AS orig_verified_at,
        orig_pay.verified_by AS orig_verified_by,
        orig_pay.payment_date AS orig_payment_date,
        orig_pay.coupon_code AS orig_coupon_code,
        orig_pay.discount_amount AS orig_discount_amount,
        orig_pay.parent_temple AS orig_parent_temple,
        orig_pay.voice_name AS orig_voice_name
      FROM camp_refund_requests r
      JOIN camps c ON c.id = r.camp_id
      LEFT JOIN LATERAL (
        SELECT 
          cr.payment_method,
          cr.deduction_source,
          cr.passcode,
          cr.payment_id,
          cr.order_id,
          cr.transaction_ref,
          cr.payment_screenshot_url,
          cr.payment_status,
          cr.verified_at,
          cr.verified_by,
          cr.payment_date,
          cr.coupon_code,
          cr.discount_amount,
          cr.parent_temple,
          cr.voice_name
        FROM camp_registrations cr
        WHERE cr.id = r.registration_id 
           OR cr.cancellation_id = r.id
           OR (r.group_id IS NOT NULL AND cr.group_id = r.group_id)
        ORDER BY cr.created_at ASC
        LIMIT 1
      ) orig_pay ON true
      ORDER BY r.created_at DESC
    `;
    const refundsRes = await query(refundsSql);
    const allRefunds = refundsRes.rows as (CampRefundRequest & { camp_title: string; camp_slug: string })[];

    for (const ref of allRefunds) {
      if (ref.payout_date && (ref.payout_date as any) instanceof Date) {
        ref.payout_date = (ref.payout_date as unknown as Date).toISOString().split('T')[0];
      }
    }

    let totalCollected = 0;
    let totalGrossFee = 0;
    let totalDiscounts = 0;
    let totalCouponsCount = 0;
    let totalParticipants = 0;
    let totalRefunded = 0;
    let pendingVerificationCount = 0;

    for (const t of transactions) {
      // Numerical conversions
      t.gross_amount = Number((t as any).gross_amount || t.total_amount || 0);
      t.total_amount = Number(t.total_amount || 0);
      t.net_camp_fee = Number(t.net_camp_fee || t.total_amount || 0);
      t.gross_paid_amount = Number(t.gross_paid_amount || t.gross_amount || t.total_amount || 0);
      t.gateway_surcharge = Number(t.gateway_surcharge || Math.max(0, t.gross_paid_amount - t.net_camp_fee));
      t.total_meal_cost = Number(t.total_meal_cost || 0);
      t.total_acc_cost = Number(t.total_acc_cost || 0);
      t.total_late_fee = Number((t as any).total_late_fee || 0);
      t.total_entry_cost = Number((t as any).total_entry_cost || 0);
      t.total_discount = Number(t.total_discount || 0);
      t.participant_count = Number(t.participant_count || 0);

      // Match refund accurately for this transaction's participants
      const participantIds = Array.isArray(t.participants) ? t.participants.map(p => p.id) : [];
      let txRefundAmount = 0;
      let partialReductionAdjustment = 0;
      let matchedRefund: CampRefundRequest | null = null;

      for (const ref of allRefunds) {
        let isMatch = false;
        let refMatchedAmount = 0;
        if (ref.group_id && ref.group_id === t.txn_id) {
          isMatch = true;
        }
        if (ref.registration_id && participantIds.includes(ref.registration_id)) {
          isMatch = true;
        }

        // Sum up specific refund items for this transaction
        if (Array.isArray(ref.cancelled_registrations)) {
          for (const cr of ref.cancelled_registrations) {
            if (participantIds.includes(cr.reg_id)) {
              isMatch = true;
              if (cr.refund_amount != null) {
                refMatchedAmount += Number(cr.refund_amount);
              }
            }
          }
        }

        if (isMatch) {
          if (refMatchedAmount === 0 && ref.refund_amount) {
            refMatchedAmount = Math.min(t.total_amount + Number(ref.refund_amount), Number(ref.refund_amount));
          }
          txRefundAmount += refMatchedAmount;
          if (ref.cancellation_type === 'PARTIAL_DAYS') {
            // Since camp_registrations.total_cost was already lowered on date reduction,
            // add back the reduced amount to gross/collected so totalCollected - totalRefunded is exact (no double counting).
            partialReductionAdjustment += refMatchedAmount;
          }
          if (!matchedRefund || ref.cancellation_type !== 'PARTIAL_DAYS') {
            matchedRefund = ref;
          }
        }
      }

      if (partialReductionAdjustment > 0) {
        t.total_amount += partialReductionAdjustment;
        t.gross_amount += partialReductionAdjustment;
        t.net_camp_fee = (t.net_camp_fee || 0) + partialReductionAdjustment;
        t.gross_paid_amount = (t.gross_paid_amount || 0) + partialReductionAdjustment;
      }

      t.refund = matchedRefund;
      t.transaction_refund_amount = txRefundAmount > 0 ? txRefundAmount : (matchedRefund ? Number(matchedRefund.refund_amount || 0) : 0);

      if (t.booking_status === 'confirmed' && (t.payment_status === 'completed' || t.payment_status === 'refunded')) {
        totalCollected += t.total_amount;
        totalGrossFee += t.gross_amount;
        totalDiscounts += t.total_discount;
        if (t.total_discount > 0 || t.coupon_code) {
          totalCouponsCount++;
        }
      }
      totalParticipants += t.participant_count;

      if (t.payment_status === 'pending' || (t.payment_method === 'INTER_TEMPLE_TRANSFER' && !t.verified_at)) {
        pendingVerificationCount++;
      }
    }

    for (const r of allRefunds) {
      if (r.status === 'refunded') {
        totalRefunded += Number(r.refund_amount || 0);
      }
    }

    const missingBookingsCount = transactions.filter(t => t.booking_status === 'missing_booking').length;
    const missingBookingsAmount = transactions.filter(t => t.booking_status === 'missing_booking').reduce((sum, t) => sum + (Number(t.total_amount) || 0), 0);
    const failedPaymentsCount = transactions.filter(t => t.booking_status === 'failed').length;

    // Flatten dedicated Pass Extension audit entries into the visible ledger after stats are computed (avoids double-counting)
    const extLogRows: any[] = [];
    for (const t of transactions) {
      if (Array.isArray((t as any)._extensionLogRows) && (t as any)._extensionLogRows.length > 0) {
        extLogRows.push(...(t as any)._extensionLogRows);
        delete (t as any)._extensionLogRows;
      }
    }
    if (extLogRows.length > 0) {
      transactions.push(...extLogRows);
      transactions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    // Include Journey Prasadam Razorpay orders in Financial Audit (clearly tagged as journey_prasadam)
    try {
      const jpSql = targetCampId
        ? `SELECT o.*, c.title AS camp_title, c.slug AS camp_slug
           FROM public.camp_journey_prasadam_orders o
           JOIN public.camps c ON c.id = o.camp_id
           WHERE o.camp_id = $1 AND o.payment_status = 'completed'
           ORDER BY o.created_at DESC`
        : `SELECT o.*, c.title AS camp_title, c.slug AS camp_slug
           FROM public.camp_journey_prasadam_orders o
           JOIN public.camps c ON c.id = o.camp_id
           WHERE o.payment_status = 'completed'
           ORDER BY o.created_at DESC
           LIMIT 300`;
      const jpRes = targetCampId ? await query(jpSql, [targetCampId]) : await query(jpSql);
      for (const jp of jpRes.rows) {
        const baseAmt = Number(jp.base_amount || 0);
        const surchargeAmt = Number(jp.surcharge_amount || 0);
        const totalPaid = Number(jp.total_paid || baseAmt + surchargeAmt);
        const mealCount = Number(jp.total_meal_count || 0);
        const jpItems = Array.isArray(jp.items) ? jp.items : [];

        transactions.push({
          txn_id: `jp_${jp.id}`,
          camp_id: jp.camp_id,
          camp_title: jp.camp_title,
          camp_slug: jp.camp_slug,
          poc_name: jp.poc_name,
          poc_contact: jp.phone,
          email: jp.email || '',
          payment_method: 'RAZORPAY',
          payment_status: jp.payment_status || 'completed',
          booking_status: jp.payment_status === 'completed' ? 'confirmed' : 'failed',
          payment_id: jp.razorpay_payment_id || undefined,
          order_id: jp.razorpay_order_id || undefined,
          created_at: jp.created_at,
          participant_count: mealCount,
          gross_amount: baseAmt,
          total_amount: baseAmt,
          net_camp_fee: baseAmt,
          gross_paid_amount: totalPaid,
          gateway_surcharge: surchargeAmt,
          total_meal_cost: baseAmt,
          total_acc_cost: 0,
          total_discount: 0,
          participants: jpItems.map((it: any, idx: number) => ({
            id: `${jp.id}_item_${idx}`,
            participant_name: `${it.quantity}× ${it.name} (Journey Prasadam)`,
            whatsapp: jp.phone || '',
            camp_track: `${jp.slot_date} • ${jp.slot_time}`,
            participant_type: 'Journey Prasadam',
            gender: '-',
            voice_name: jp.center_name || '',
            total_cost: Number(it.subtotal || 0),
            meal_cost: Number(it.subtotal || 0),
            acc_cost: 0,
            payment_status: jp.payment_status || 'completed',
          })),
          record_type: 'journey_prasadam',
          journey_prasadam_details: {
            order_id: jp.id,
            center_name: jp.center_name || '',
            slot_date: jp.slot_date,
            slot_time: jp.slot_time,
            collection_location: jp.collection_location || '',
            total_meal_count: mealCount,
            items: jpItems,
            is_collected: Boolean(jp.is_collected),
            collected_at: jp.collected_at || undefined,
            collected_by_name: jp.collected_by_name || undefined,
            custom_field_values: jp.custom_field_values || {},
          },
        } as any);

        if (jp.payment_status === 'completed') {
          totalGrossFee += baseAmt;
          totalCollected += baseAmt;
        }
      }
      transactions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    } catch (jpErr) {
      console.warn('Journey Prasadam audit query warning:', jpErr);
    }

    return {
      success: true,
      transactions,
      refunds: allRefunds,
      stats: {
        total_gross_fee: totalGrossFee,
        total_discounts: totalDiscounts,
        total_coupons_count: totalCouponsCount,
        total_collected: totalCollected,
        total_refunded: totalRefunded,
        net_revenue: Math.max(0, totalCollected - totalRefunded),
        total_transactions: transactions.length,
        total_participants: totalParticipants,
        pending_verifications: pendingVerificationCount,
        pending_refunds: allRefunds.filter(r => r.status === 'pending').length,
        missing_bookings_count: missingBookingsCount,
        missing_bookings_amount: missingBookingsAmount,
        failed_payments_count: failedPaymentsCount
      }
    };
  } catch (error: any) {
    console.error('getAllCampTransactionsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin: Manually reconcile and create camp booking from an orphaned/missing Razorpay payment
 */
export async function reconcileAndCreateCampBookingAction(params: {
  campId: string;
  paymentId: string;
  orderId?: string;
  payerName: string;
  payerContact: string;
  email: string;
  amount: number;
  entries?: any[];
  notes?: string;
}) {
  try {
    const { isSuperAdmin, campAllocations, user } = await verifyAdminAuth();
    const hasFinanceAccess = isSuperAdmin || campAllocations.some(
      a => a.camp_id === params.campId && (a.permission_type === 'payment_approvals' || a.permission_type === 'both')
    );
    if (!hasFinanceAccess) {
      return { success: false, error: 'Forbidden: Super Admin or Camp Finance approval privileges required.' };
    }

    const { campId, paymentId, orderId, payerName, payerContact, email, amount, entries, notes } = params;

    if (!campId || !paymentId) {
      return { success: false, error: 'Camp ID and Payment ID are required' };
    }

    // Check if registration already exists
    const existingCheck = await query(
      'SELECT id FROM camp_registrations WHERE payment_id = $1 LIMIT 1',
      [paymentId]
    );
    if (existingCheck.rows.length > 0) {
      return { success: false, error: 'A camp booking with this Payment ID already exists.' };
    }

    // Fetch camp details
    const campRes = await query('SELECT * FROM camps WHERE id = $1', [campId]);
    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp not found.' };
    }
    const camp = campRes.rows[0];

    const groupId = `camp_group_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    // Format camp dates safely as YYYY-MM-DD for meals
    const campStartIso = camp.start_date
      ? new Date(camp.start_date).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0];
    const campEndIso = camp.end_date
      ? new Date(camp.end_date).toISOString().split('T')[0]
      : campStartIso;

    // Resolve entries list
    const participantEntries = (Array.isArray(entries) && entries.length > 0) ? entries : [{
      participant_name: payerName || 'Devotee',
      whatsapp: payerContact || '',
      email: email || '',
      camp_track: (camp.tracks && camp.tracks[0]?.name) || 'GS Camp - 1st Timer',
      participant_type: 'Camp Participant',
      gender: 'Male - Bachelor',
      first_meal_date: campStartIso,
      first_meal_type: 'Breakfast',
      last_meal_date: campEndIso,
      last_meal_type: 'Dinner',
      dinner_type: 'Dinner Meal',
      accommodation: 'No',
      total_cost: amount,
      meal_cost: 0,
      acc_cost: 0,
    }];

    const insertedRegistrations: any[] = [];
    const unitCost = Math.round(amount / participantEntries.length);

    for (const entry of participantEntries) {
      const pName = entry.participant_name || entry.participantName || payerName || 'Devotee';
      const pPhone = entry.whatsapp || entry.phone || payerContact || '';
      const pEmail = (entry.email || email || '').trim().toLowerCase();
      const pTrack = entry.camp_track || entry.campTrack || (camp.tracks && camp.tracks[0]?.name) || 'GS Camp - 1st Timer';
      const pType = entry.participant_type || entry.participantType || 'Camp Participant';
      const pGender = entry.gender || 'Male - Bachelor';
      const pAcc = entry.accommodation || 'No';
      const pFirstMealDate = String(entry.first_meal_date || entry.firstMealDate || campStartIso);
      const pFirstMealType = String(entry.first_meal_type || entry.firstMealType || 'Breakfast');
      const pLastMealDate = String(entry.last_meal_date || entry.lastMealDate || campEndIso);
      const pLastMealType = String(entry.last_meal_type || entry.lastMealType || 'Dinner');
      const pDinnerType = String(entry.dinner_type || entry.dinnerType || 'Dinner Meal');
      const pCenter = entry.current_center || entry.currentCenter || entry.voice_name || entry.voiceName || 'Central VOICE';
      const pTemple = entry.current_temple || entry.currentTemple || entry.parent_temple || entry.parentTemple || 'ISKCON NVCC • PUNE';
      const pCounselor = entry.counselor_name || entry.counselorName || null;
      const pAge = entry.age ? Number(entry.age) : null;
      const pMarriedYear = entry.married_since_year ? Number(entry.married_since_year) : null;

      const isLate = isCampLateFeeActive(camp);
      const entryLateFee =
        entry.late_fee !== undefined && entry.late_fee !== null
          ? Number(entry.late_fee) || 0
          : entry.lateFee !== undefined && entry.lateFee !== null
            ? Number(entry.lateFee) || 0
            : Number(entry.entry_cost || 0) > 0 && Number(entry.total_cost || 0) > Number(entry.entry_cost || 0)
              ? Number(entry.total_cost) - Number(entry.entry_cost)
              : calculateDynamicCampCost(camp, {
                  firstMealDate: pFirstMealDate,
                  firstMealType: pFirstMealType,
                  lastMealDate: pLastMealDate,
                  lastMealType: pLastMealType,
                  accommodation: pAcc,
                  participantType: pType,
                  campTrack: pTrack,
                }, isLate).lateFee;

      const insertSql = `
        INSERT INTO camp_registrations (
          camp_id, group_id, poc_name, poc_contact, email,
          parent_temple, voice_name, current_temple, current_center,
          participant_name, whatsapp, counselor_name,
          gender, age, married_since_year, camp_track, participant_type,
          first_meal_date, first_meal_type, last_meal_date, last_meal_type,
          dinner_type, accommodation,
          meal_cost, acc_cost, ac_cost, late_fee, entry_cost, total_cost,
          payment_method, payment_status, payment_id, order_id,
          verified_at, verified_by
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9,
          $10, $11, $12,
          $13, $14, $15, $16, $17,
          $18, $19, $20, $21,
          $22, $23,
          $24, $25, $26, $27, $28, $29,
          'RAZORPAY', 'completed', $30, $31,
          NOW(), $32
        ) RETURNING *
      `;

      const values = [
        campId,
        groupId,
        payerName,
        payerContact,
        pEmail,
        pTemple,
        pCenter,
        pTemple,
        pCenter,
        pName,
        pPhone,
        pCounselor,
        pGender,
        pAge,
        pMarriedYear,
        pTrack,
        pType,
        pFirstMealDate,
        pFirstMealType,
        pLastMealDate,
        pLastMealType,
        pDinnerType,
        pAcc,
        Number(entry.meal_cost || 0),
        Number(entry.acc_cost || 0),
        Number(entry.ac_cost || 0),
        entryLateFee,
        Number(entry.entry_cost || 0),
        Number(entry.total_cost || unitCost || 0),
        paymentId,
        orderId || null,
        user.email || 'Super Admin'
      ];

      const res = await query(insertSql, values);
      insertedRegistrations.push(res.rows[0]);

      // Create / link student account if email provided
      if (pEmail) {
        try {
          const userCheck = await query(
            `SELECT id, name, email FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
            [pEmail]
          );

          if (userCheck.rows.length === 0) {
            const newUserId = crypto.randomUUID();
            const first4Digits = (pPhone || '1234').replace(/\D/g, '').slice(0, 4) || '1234';
            const plainPassword = `${first4Digits}HareKrishna@108`;
            const salt = await bcrypt.genSalt(10);
            const passwordHash = await bcrypt.hash(plainPassword, salt);

            const hierarchyObj = {
              center: pCenter,
              currentCenter: pCenter,
              parentCenter: pCenter,
              currentTemple: pTemple,
              parentTemple: pTemple,
              ashram: 'Student and Not decided',
              ...(pCounselor ? { counselor: pCounselor } : {}),
            };

            await query(
              `INSERT INTO users (
                id, email, name, phone,
                role, verification_status, ashram,
                current_temple, parent_temple, current_center, parent_center, center,
                hierarchy, password_hash,
                created_at, updated_at
              ) VALUES (
                $1, $2, $3, $4,
                ARRAY[1], 'approved', 'Student and Not decided',
                $5, $5, $6, $6, $6,
                $7, $8,
                NOW(), NOW()
              )`,
              [newUserId, pEmail, pName, pPhone, pTemple, pCenter, JSON.stringify(hierarchyObj), passwordHash]
            );

            sendCampDevoteeWelcomeAccountEmail({
              userEmail: pEmail,
              userName: pName,
              tempPassword: plainPassword,
              campTitle: camp.title,
              trackName: pTrack,
              centerName: pCenter,
              templeName: pTemple,
              emailInstructions: camp.email_instructions || undefined,
              emailLinks: camp.email_links || undefined,
            }).catch(e => console.warn('[Reconcile Camp Booking] Email notice error:', e));
          } else {
            sendCampDevoteeWelcomeAccountEmail({
              userEmail: pEmail,
              userName: userCheck.rows[0].name || pName,
              campTitle: camp.title,
              trackName: pTrack,
              centerName: pCenter,
              templeName: pTemple,
              emailInstructions: camp.email_instructions || undefined,
              emailLinks: camp.email_links || undefined,
            }).catch(e => console.warn('[Reconcile Camp Booking] Email notice error:', e));
          }
        } catch (accErr) {
          console.warn('[Reconcile Camp Booking] Account creation notice:', accErr);
        }
      }
    }

    // Update camp_payment_orders
    try {
      await query(
        `UPDATE camp_payment_orders 
         SET status = 'registration_completed', payment_id = $1, error_message = $2, updated_at = NOW() 
         WHERE order_id = $3 OR payment_id = $1`,
        [paymentId, notes ? `Reconciled: ${notes}` : 'Manually reconciled by Super Admin', orderId || paymentId]
      );
    } catch (upErr) {
      console.warn('Failed to update camp_payment_orders on manual reconcile:', upErr);
    }

    // Send welcome emails
    for (const reg of insertedRegistrations) {
      if (reg.email) {
        sendCampDevoteeWelcomeAccountEmail({
          userEmail: reg.email,
          userName: reg.participant_name,
          campTitle: camp.title,
          trackName: reg.camp_track || 'General',
          emailInstructions: camp.email_instructions || undefined,
          emailLinks: camp.email_links || undefined,
        }).catch(e => {
          console.warn('[Reconcile Camp Booking] Email notice error:', e);
        });
      }
    }

    revalidatePath('/dashboard/admin/camps');
    return {
      success: true,
      message: `Successfully created ${insertedRegistrations.length} booking(s) for ${payerName}!`,
      count: insertedRegistrations.length,
      groupId
    };
  } catch (error: any) {
    console.error('reconcileAndCreateCampBookingAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin: Mark an orphaned payment as reconciled externally (e.g. refunded or manually settled)
 */
export async function markCampPaymentReconciledAction(params: {
  paymentId: string;
  orderId?: string;
  notes?: string;
  campId?: string;
}) {
  try {
    const { isSuperAdmin, campAllocations, user } = await verifyAdminAuth();
    const hasFinanceAccess = isSuperAdmin || Boolean(
      params.campId && campAllocations.some(
        a => a.camp_id === params.campId && (a.permission_type === 'payment_approvals' || a.permission_type === 'both')
      )
    );
    if (!hasFinanceAccess) {
      return { success: false, error: 'Forbidden: Super Admin or Camp Finance approval privileges required.' };
    }

    const { paymentId, orderId, notes } = params;

    await query(
      `INSERT INTO camp_payment_orders (
         order_id, payment_id, amount, status, error_message, updated_at
       ) VALUES ($1, $2, 0, 'reconciled_externally', $3, NOW())
       ON CONFLICT (order_id) DO UPDATE SET
         status = 'reconciled_externally',
         payment_id = COALESCE(EXCLUDED.payment_id, camp_payment_orders.payment_id),
         error_message = EXCLUDED.error_message,
         updated_at = NOW()`,
      [orderId || paymentId, paymentId, notes ? `Reconciled by ${user.email}: ${notes}` : `Reconciled by ${user.email}`]
    );

    revalidatePath('/dashboard/admin/camps');
    return { success: true, message: 'Payment marked as reconciled externally.' };
  } catch (error: any) {
    console.error('markCampPaymentReconciledAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Public & Devotee check: Check if the user has a captured gateway payment that has not yet
 * been converted into a camp booking. Safe, server-side verified, and prevents panic or double-payment.
 */
export async function checkDevoteePendingPaymentAction(params: {
  campId: string;
  phone?: string;
  email?: string;
  orderId?: string;
}) {
  try {
    const { campId, phone, email, orderId } = params;
    if (!campId) return { success: false, error: 'campId is required' };

    // Get session user if logged in
    const sessionUser = await getAuthUserFromCookies();
    let authPhone = '';
    let authEmail = '';

    if (sessionUser?.id) {
      const uRes = await query('SELECT email, phone FROM users WHERE id = $1', [sessionUser.id]);
      if (uRes.rows.length > 0) {
        authPhone = (uRes.rows[0].phone || '').replace(/\D/g, '').slice(-10);
        authEmail = (uRes.rows[0].email || '').trim().toLowerCase();
      }
    }

    const cleanInputPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';
    const cleanInputEmail = email ? email.trim().toLowerCase() : '';

    const effectivePhone = cleanInputPhone || authPhone;
    const effectiveEmail = cleanInputEmail || authEmail;
    const cleanOrderId = orderId ? orderId.trim() : '';

    if (!effectivePhone && !effectiveEmail && !cleanOrderId) {
      return { success: true, hasPendingPayment: false };
    }

    // Build query conditions
    const queryParams: any[] = [campId];
    const identityConds: string[] = [];

    if (cleanOrderId) {
      queryParams.push(cleanOrderId);
      // Match both Razorpay order_id and payment_id when devotee pastes pay_...
      identityConds.push(`(order_id = $${queryParams.length} OR payment_id = $${queryParams.length})`);
    }
    if (effectivePhone && effectivePhone.length === 10) {
      queryParams.push(effectivePhone);
      identityConds.push(`RIGHT(REGEXP_REPLACE(COALESCE(payer_contact, ''), '[^0-9]', '', 'g'), 10) = $${queryParams.length}`);
    }
    if (effectiveEmail && effectiveEmail.includes('@')) {
      queryParams.push(effectiveEmail);
      identityConds.push(`LOWER(payer_email) = $${queryParams.length}`);
    }

    if (identityConds.length === 0) {
      return { success: true, hasPendingPayment: false };
    }

    // IMPORTANT: When we have a known orderId (mobile UPI return), include 'created' orders too.
    // Webhook may not have marked captured yet — autoComplete will live-verify with Razorpay.
    const statusClause = cleanOrderId
      ? `(status IN ('created', 'paid', 'captured', 'registration_completed', 'attempted') OR payment_id IS NOT NULL)`
      : `(status IN ('paid', 'captured', 'registration_completed') OR payment_id IS NOT NULL)`;

    const sql = `
      SELECT id, order_id, payment_id, payer_name, payer_contact, payer_email, amount, created_at, status, booking_status
      FROM camp_payment_orders
      WHERE camp_id = $1
        AND (${identityConds.join(' OR ')})
        AND ${statusClause}
        AND COALESCE(status, '') <> 'underpaid_flagged'
        AND COALESCE(status, '') <> 'failed'
        AND COALESCE(status, '') <> 'registration_completed'
        AND COALESCE(booking_status, '') <> 'confirmed'
      ORDER BY created_at DESC
      LIMIT 1
    `;

    const res = await query(sql, queryParams);
    if (res.rows.length === 0) {
      // If orderId was provided and booking already confirmed, tell client to show pass
      if (cleanOrderId) {
        const done = await query(
          `SELECT o.order_id, o.payment_id, o.payer_name, o.payer_contact, o.payer_email, o.amount, o.status, o.booking_status,
                  r.group_id, COUNT(r.id)::int AS reg_count
           FROM camp_payment_orders o
           LEFT JOIN camp_registrations r ON (r.order_id = o.order_id OR r.payment_id = o.payment_id)
           WHERE o.camp_id = $1 AND (o.order_id = $2 OR o.payment_id = $2)
             AND (o.status = 'registration_completed' OR o.booking_status = 'confirmed')
           GROUP BY o.order_id, o.payment_id, o.payer_name, o.payer_contact, o.payer_email, o.amount, o.status, o.booking_status, r.group_id
           LIMIT 1`,
          [campId, cleanOrderId]
        );
        if (done.rows.length > 0) {
          const row = done.rows[0];
          return {
            success: true,
            hasPendingPayment: false,
            isAlreadyConfirmed: true,
            confirmation: {
              groupId: row.group_id,
              count: row.reg_count || 1,
              amount: Number(row.amount) || 0,
              payerName: row.payer_name || 'Devotee',
              payerContact: row.payer_contact || '',
              payerEmail: row.payer_email || '',
              paymentId: row.payment_id || row.order_id,
              orderId: row.order_id,
            }
          };
        }
      }
      return { success: true, hasPendingPayment: false };
    }

    const order = res.rows[0];

    // Double check if a camp_registration already exists for this payment_id or order_id
    if (order.payment_id || order.order_id) {
      const regCheck = await query(
        `SELECT id, group_id FROM camp_registrations 
         WHERE (payment_id IS NOT NULL AND payment_id = $1) 
            OR (order_id IS NOT NULL AND order_id = $2) 
         LIMIT 1`,
        [order.payment_id || '', order.order_id || '']
      );
      if (regCheck.rows.length > 0) {
        const countRes = await query(
          `SELECT COUNT(*)::int AS c FROM camp_registrations WHERE group_id = $1 OR payment_id = $2 OR order_id = $3`,
          [regCheck.rows[0].group_id, order.payment_id || '', order.order_id || '']
        );
        await query(
          `UPDATE camp_payment_orders
           SET booking_status = 'confirmed', status = 'registration_completed', updated_at = NOW()
           WHERE id = $1`,
          [order.id]
        );
        return {
          success: true,
          hasPendingPayment: false,
          isAlreadyConfirmed: true,
          confirmation: {
            groupId: regCheck.rows[0].group_id,
            count: countRes.rows[0]?.c || 1,
            amount: Number(order.amount) || 0,
            payerName: order.payer_name || 'Devotee',
            payerContact: order.payer_contact || '',
            payerEmail: order.payer_email || '',
            paymentId: order.payment_id || order.order_id,
            orderId: order.order_id,
          }
        };
      }

      // Mobile UPI recovery: live-verify with Razorpay and auto-complete booking.
      // Works even when status is still 'created' (webhook delayed) as long as we have order_id.
      const autoRes = await autoCompleteCampOrderRegistration(order.order_id, order.payment_id || undefined);
      if (autoRes.success) {
        await query(
          `UPDATE camp_payment_orders
           SET booking_status = 'confirmed', status = 'registration_completed', updated_at = NOW()
           WHERE id = $1`,
          [order.id]
        );
        return {
          success: true,
          hasPendingPayment: false,
          isAlreadyConfirmed: true,
          confirmation: {
            groupId: autoRes.groupId,
            count: autoRes.count || 1,
            amount: autoRes.amount || Number(order.amount) || 0,
            payerName: autoRes.payerName || order.payer_name || 'Devotee',
            payerContact: autoRes.payerContact || order.payer_contact || '',
            payerEmail: autoRes.payerEmail || order.payer_email || '',
            paymentId: order.payment_id || order.order_id,
            orderId: order.order_id,
          }
        };
      }

      // Underpayment: do NOT show as "pending confirmation" — block misuse path
      if (autoRes.underpaid) {
        return {
          success: true,
          hasPendingPayment: false,
          underpaidBlocked: true,
          error: autoRes.error || 'Payment amount is less than required camp fee. Booking was not created.'
        };
      }
    }

    // Payment captured / known but auto-register still pending (rare) — reassure devotee, do not ask to repay
    if (order.payment_id || order.status === 'captured' || order.status === 'paid') {
      return {
        success: true,
        hasPendingPayment: true,
        pendingPayment: {
          paymentId: order.payment_id || order.order_id,
          orderId: order.order_id,
          amount: Number(order.amount),
          payerName: order.payer_name || 'Devotee',
          createdAt: order.created_at,
          status: 'pending_accountant_review'
        }
      };
    }

    // Order exists but Razorpay has no captured payment yet (user dismissed without paying)
    return { success: true, hasPendingPayment: false };
  } catch (error: any) {
    console.error('checkDevoteePendingPaymentAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin: Get all refund requests across all camps with linked camp info
 */
export async function getAllCampRefundsAction() {
  try {
    const { isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      return { success: false, error: 'Forbidden: Super Admin privileges are required.' };
    }

    const sql = `
      SELECT r.*, 
        c.title AS camp_title,
        c.slug AS camp_slug,
        orig_pay.payment_method,
        orig_pay.deduction_source,
        orig_pay.passcode,
        orig_pay.payment_id,
        orig_pay.order_id,
        orig_pay.transaction_ref,
        orig_pay.payment_screenshot_url,
        orig_pay.payment_status AS orig_payment_status,
        orig_pay.verified_at AS orig_verified_at,
        orig_pay.verified_by AS orig_verified_by,
        orig_pay.payment_date AS orig_payment_date,
        orig_pay.coupon_code AS orig_coupon_code,
        orig_pay.discount_amount AS orig_discount_amount,
        orig_pay.parent_temple AS orig_parent_temple,
        orig_pay.voice_name AS orig_voice_name
      FROM camp_refund_requests r
      JOIN camps c ON c.id = r.camp_id
      LEFT JOIN LATERAL (
        SELECT 
          cr.payment_method,
          cr.deduction_source,
          cr.passcode,
          cr.payment_id,
          cr.order_id,
          cr.transaction_ref,
          cr.payment_screenshot_url,
          cr.payment_status,
          cr.verified_at,
          cr.verified_by,
          cr.payment_date,
          cr.coupon_code,
          cr.discount_amount,
          cr.parent_temple,
          cr.voice_name
        FROM camp_registrations cr
        WHERE cr.id = r.registration_id 
           OR cr.cancellation_id = r.id
           OR (r.group_id IS NOT NULL AND cr.group_id = r.group_id)
        ORDER BY cr.created_at ASC
        LIMIT 1
      ) orig_pay ON true
      ORDER BY r.created_at DESC
    `;

    const res = await query(sql);
    return { success: true, refunds: res.rows as (CampRefundRequest & { camp_title: string; camp_slug: string })[] };
  } catch (error: any) {
    console.error('getAllCampRefundsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Fetch all registered centers for camp eligibility configuration
 */
export async function getAllCentersForCampConfigAction() {
  try {
    const res = await query(
      `SELECT id, name, temple_name 
       FROM centers 
       WHERE name IS NOT NULL AND name != ''
       ORDER BY name ASC`
    );
    return {
      success: true,
      centers: res.rows as { id: string; name: string; temple_name?: string }[]
    };
  } catch (error: any) {
    console.error('getAllCentersForCampConfigAction error:', error);
    return { success: false, error: error.message, centers: [] };
  }
}

/**
 * Public & User Dashboard: Fetch all currently active camps for devotee registration
 * Automatically filters camps based on center eligibility restrictions.
 */
export async function getActiveCampsForUserAction(clientUserId?: string) {
  try {
    const sessionUser = await getAuthUserFromCookies().catch(() => null);
    const resolvedUserId = sessionUser?.id || clientUserId;

    const sql = `
      SELECT 
        c.*,
        COUNT(r.id)::int AS registration_count
      FROM camps c
      LEFT JOIN camp_registrations r ON r.camp_id = c.id
      WHERE c.status = 'active'
         OR (
           $1::uuid IS NOT NULL
           AND c.status IN ('active', 'closed')
           AND (c.end_date IS NULL OR c.end_date::date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date)
           AND EXISTS (
             SELECT 1 FROM camp_spot_registrations sr
             WHERE sr.camp_id = c.id AND sr.user_id = $1::uuid AND sr.status = 'pending'
           )
         )
      GROUP BY c.id
      ORDER BY c.start_date ASC, c.created_at DESC
    `;
    const res = await query(sql, [resolvedUserId || null]);
    const allCamps = res.rows as (Camp & { registration_count?: number })[];

    // Attach spot registration invite metadata for authenticated users
    if (resolvedUserId && allCamps.length > 0) {
      try {
        const spotRes = await query(
          `SELECT id, camp_id FROM camp_spot_registrations WHERE user_id = $1 AND status = 'pending'`,
          [resolvedUserId]
        );
        const spotMap = new Map<string, string>();
        for (const row of spotRes.rows) {
          spotMap.set(row.camp_id, row.id);
        }
        for (const camp of allCamps) {
          if (spotMap.has(camp.id)) {
            camp.has_spot_registration_invite = true;
            camp.spot_registration_invite_id = spotMap.get(camp.id);
          }
        }
      } catch (spotErr) {
        console.warn('Spot registration lookup in getActiveCampsForUserAction skipped:', spotErr);
      }
    }

    if (!resolvedUserId) {
      // Unauthenticated view: only camps open to all centers are visible
      return {
        success: true,
        camps: allCamps.filter(c => {
          const eligible = Array.isArray(c.eligible_centers) ? c.eligible_centers : [];
          return eligible.length === 0;
        })
      };
    }

    // Lookup user to resolve all associated centers and managerial roles
    const uRes = await query(
      `SELECT id, role, current_center, center, other_center, hierarchy FROM users WHERE id = $1`,
      [resolvedUserId]
    );

    if (uRes.rows.length === 0) {
      return {
        success: true,
        camps: allCamps.filter(c => {
          const eligible = Array.isArray(c.eligible_centers) ? c.eligible_centers : [];
          return eligible.length === 0;
        })
      };
    }

    const caller = uRes.rows[0];
    const roles = (Array.isArray(caller.role) ? caller.role : [caller.role])
      .map((r: any) => Number(r))
      .filter((r: number) => !isNaN(r));

    const isSuperAdmin = roles.includes(8) || caller.role === 'super_admin' || (Array.isArray(caller.role) && caller.role.includes('super_admin' as any));

    // Super Admin can see ALL camps without restrictions
    if (isSuperAdmin) {
      return { success: true, camps: allCamps };
    }

    // Collect all centers belonging directly to this user or directly managed by them
    const userCenterSet = new Set<string>();
    const addCenter = (val?: string | null) => {
      if (val && typeof val === 'string' && val.trim() && val.trim().toLowerCase() !== 'none') {
        const clean = val.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
        if (clean) userCenterSet.add(clean);
      }
    };

    addCenter(caller.current_center);
    addCenter(caller.center);
    addCenter(caller.other_center);
    addCenter(caller.hierarchy?.currentCenter);
    addCenter(caller.hierarchy?.center);
    if (caller.hierarchy?.currentCenter?.name) addCenter(caller.hierarchy.currentCenter.name);

    // If manager, check their directly assigned centers (PM, PA, Acting Manager, OC)
    // NOTE: We only include directlyAssignedCenterNames so that managers do NOT see camps restricted to other centers!
    const isManagerRole = roles.some((r: any) => [8, 9, 10, 11, 12, 13, 14, 15, 16, 17].includes(Number(r)));
    if (isManagerRole) {
      try {
        const managerLoc = await getManagerAssignedLocations(caller.id, roles);
        (managerLoc.directlyAssignedCenterNames || []).forEach(c => addCenter(c));
      } catch (locErr) {
        console.warn('Error fetching manager assigned locations in getActiveCampsForUserAction:', locErr);
      }
    }

    // Filter camps: either open to all (eligible_centers is empty), user has a spot registration invite, or user's center is in eligible_centers
    const visibleCamps = allCamps.filter(c => {
      if (c.has_spot_registration_invite) return true;
      const eligible = Array.isArray(c.eligible_centers) ? c.eligible_centers : [];
      if (eligible.length === 0) return true; // Open to all centers

      return eligible.some(ec => {
        const ecNorm = ec.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
        for (const uc of userCenterSet) {
          if (uc === ecNorm || uc.includes(ecNorm) || ecNorm.includes(uc)) {
            return true;
          }
        }
        return false;
      });
    });

    return { success: true, camps: visibleCamps };
  } catch (error: any) {
    console.error('getActiveCampsForUserAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * User Dashboard: Fetch camp registrations belonging to the current user (by phone or email)
 */
export async function getUserCampRegistrationsAction(identifier?: { email?: string; phone?: string; callerUserId?: string }) {
  try {
    const sessionUser = await getAuthUserFromCookies().catch(() => null);
    const resolvedUserId = sessionUser?.id;
    if (!resolvedUserId) {
      return { success: false, error: 'Authentication required' };
    }

    const uRes = await query('SELECT id, email, phone, role FROM users WHERE id = $1', [resolvedUserId]);
    const dbUser = uRes.rows[0];
    const roles = (Array.isArray(dbUser?.role) ? dbUser.role : [dbUser?.role]).map((r: any) => Number(r)).filter((r: number) => !isNaN(r));

    const cleanEmail = (dbUser?.email || sessionUser?.email || '').trim().toLowerCase();
    const rawPhone = dbUser?.phone || '';
    const cleanPhone = rawPhone.replace(/[^0-9]/g, '').slice(-10);

    // Auto-reset any date modification allowances older than 24 hours
    await expireStaleExtensionAllowances();

    const managerLoc = await getManagerAssignedLocations(resolvedUserId, roles);

    let sql = `
      WITH camp_serials AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY camp_id ORDER BY created_at ASC) AS serial_no
        FROM camp_registrations
      ),
      users_by_email AS (
        SELECT DISTINCT ON (LOWER(email))
          LOWER(email) AS norm_email,
          current_center, center, other_center, current_temple, parent_temple, hierarchy
        FROM users
        WHERE email IS NOT NULL AND email <> ''
        ORDER BY LOWER(email), created_at DESC
      ),
      users_by_phone AS (
        SELECT DISTINCT ON (RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10))
          RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) AS norm_phone,
          current_center, center, other_center, current_temple, parent_temple, hierarchy
        FROM users
        WHERE phone IS NOT NULL AND phone <> ''
        ORDER BY RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10), created_at DESC
      ),
      unique_regs AS (
        SELECT
          r.*,
          cs.serial_no,
          c.title AS camp_title,
          c.slug AS camp_slug,
          c.venue AS camp_venue,
          c.start_date AS camp_start_date,
          c.end_date AS camp_end_date,
          COALESCE(ue.current_center, up.current_center) AS user_current_center,
          COALESCE(ue.center, up.center) AS user_center,
          COALESCE(ue.other_center, up.other_center) AS user_other_center,
          COALESCE(ue.hierarchy, up.hierarchy) AS user_hierarchy,
          CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
            'id', a.id,
            'registration_id', a.registration_id,
            'unit_id', a.unit_id,
            'bed_label', a.bed_label,
            'center_name', a.center_name,
            'allotted_at', a.allotted_at,
            'unit_name', u.unit_name,
            'unit_type', u.unit_type,
            'floor', u.floor,
            'amenities', u.amenities,
            'venue_name', v.name,
            'venue_type', v.venue_type,
            'location_address', v.location_address,
            'map_url', v.map_url,
            'contact_name', v.contact_name,
            'contact_phone', v.contact_phone
          ) ELSE NULL END AS accommodation_allotment
        FROM camp_registrations r
        JOIN camp_serials cs ON cs.id = r.id
        JOIN camps c ON c.id = r.camp_id
        LEFT JOIN camp_accommodation_allotments a ON a.registration_id = r.id
        LEFT JOIN camp_accommodation_units u ON u.id = a.unit_id
        LEFT JOIN camp_accommodation_venues v ON v.id = u.venue_id
        LEFT JOIN users_by_email ue ON r.email IS NOT NULL AND r.email <> '' AND ue.norm_email = LOWER(r.email)
        LEFT JOIN users_by_phone up ON r.whatsapp IS NOT NULL AND r.whatsapp <> '' AND up.norm_phone = RIGHT(REGEXP_REPLACE(r.whatsapp, '[^0-9]', '', 'g'), 10)
        WHERE (
          ($1 <> '' AND LOWER(r.email) = $1) OR
          ($2 <> '' AND (
            RIGHT(r.poc_contact, 10) = $2 OR 
            RIGHT(r.whatsapp, 10) = $2
          ))
    `;

    const params: any[] = [cleanEmail, cleanPhone];

    if (managerLoc.isSuperAdmin) {
      sql += ` OR TRUE `;
    } else if (managerLoc.isTempleLeadership) {
      // High-level Temple Leadership (Roles 8, 9, 10, 11, 12, 13) can see all centers under their assigned temple(s)
      const lowerTemples = managerLoc.assignedTempleNames.map(t => t.toLowerCase());
      const lowerCenters = managerLoc.assignedCenterNames.map(c => c.toLowerCase());
      const conditions: string[] = [];

      if (lowerTemples.length > 0) {
        params.push(lowerTemples);
        const pIdx = params.length;
        conditions.push(`LOWER(r.parent_temple) = ANY($${pIdx}) OR LOWER(r.current_temple) = ANY($${pIdx}) OR LOWER(COALESCE(ue.current_temple, up.current_temple)) = ANY($${pIdx}) OR LOWER(COALESCE(ue.parent_temple, up.parent_temple)) = ANY($${pIdx})`);
      }
      if (lowerCenters.length > 0) {
        params.push(lowerCenters);
        const pIdx = params.length;
        conditions.push(`LOWER(r.voice_name) = ANY($${pIdx}) OR LOWER(r.current_center) = ANY($${pIdx}) OR LOWER(COALESCE(ue.current_center, up.current_center)) = ANY($${pIdx}) OR LOWER(COALESCE(ue.center, up.center)) = ANY($${pIdx}) OR LOWER(COALESCE(ue.other_center, up.other_center)) = ANY($${pIdx})`);
      }

      if (conditions.length > 0) {
        sql += ` OR (${conditions.join(' OR ')}) `;
      }
    } else if (managerLoc.isManager) {
      // Center Managers (PM, PA, Acting Manager, OC - Roles 14, 15, 16, 17):
      // STRICTLY RESTRICTED to their DIRECTLY ASSIGNED CENTERS ONLY!
      // They must NEVER see registrations from other centers under the same temple!
      const lowerDirectCenters = managerLoc.directlyAssignedCenterNames.map((c: string) => c.toLowerCase());
      if (lowerDirectCenters.length > 0) {
        params.push(lowerDirectCenters);
        const pIdx = params.length;
        sql += ` OR (
          LOWER(r.voice_name) = ANY($${pIdx}) OR
          LOWER(r.current_center) = ANY($${pIdx}) OR
          LOWER(COALESCE(ue.current_center, up.current_center)) = ANY($${pIdx}) OR
          LOWER(COALESCE(ue.center, up.center)) = ANY($${pIdx}) OR
          LOWER(COALESCE(ue.other_center, up.other_center)) = ANY($${pIdx})
        ) `;
      }
    }

    sql += `
        )
      )
      SELECT * FROM unique_regs
      ORDER BY created_at DESC
    `;

    const res = await query(sql, params);
    const registrations = res.rows.map((r: any) => {
      const rEmail = (r.email || '').trim().toLowerCase();
      const rPhone = (r.whatsapp || r.poc_contact || '').replace(/\D/g, '').slice(-10);
      const isOwn = Boolean(
        (cleanEmail && rEmail === cleanEmail) ||
        (cleanPhone && rPhone === cleanPhone)
      );
      return {
        ...r,
        is_own_registration: isOwn
      };
    }) as (CampRegistration & {
      serial_no?: number;
      camp_title: string;
      camp_slug: string;
      camp_venue: string;
      camp_start_date: string;
      camp_end_date: string;
      camp_refund_config?: any;
      camp_payment_config?: any;
      camp_meal_pricing?: any[];
      camp_accommodation_pricing?: any;
      camp_special_waivers?: any;
      camp_tracks?: any[];
      is_own_registration: boolean;
    })[];

    let campConfigs: Record<string, { refund_config?: any; payment_config?: any; meal_pricing?: any[]; accommodation_pricing?: any; special_waivers?: any }> = {};
    if (registrations.length > 0) {
      const campIds = Array.from(new Set(registrations.map(r => r.camp_id).filter(Boolean)));
      if (campIds.length > 0) {
        const cfgRes = await query(
          `SELECT id, refund_config, payment_config, meal_pricing, accommodation_pricing, special_waivers FROM camps WHERE id = ANY($1)`,
          [campIds]
        );
        for (const c of cfgRes.rows) {
          campConfigs[c.id] = {
            refund_config: c.refund_config,
            payment_config: c.payment_config,
            meal_pricing: c.meal_pricing,
            accommodation_pricing: c.accommodation_pricing,
            special_waivers: c.special_waivers,
          };
        }
      }
    }

    let refundRequests: CampRefundRequest[] = [];
    if (registrations.length > 0) {
      const regIds = registrations.map(r => r.id).filter(Boolean);
      const regIdStrings = regIds.map(id => String(id));
      const groupIds = Array.from(new Set(registrations.map(r => r.group_id).filter(Boolean)));

      const refundSql = `
        SELECT * FROM camp_refund_requests 
        WHERE registration_id = ANY($1) 
           OR group_id = ANY($2)
           OR ($3 <> '' AND LOWER(email) = $3)
           OR EXISTS (
             SELECT 1
             FROM jsonb_array_elements(COALESCE(cancelled_registrations, '[]'::jsonb)) elem
             WHERE elem->>'reg_id' = ANY($4::text[])
           )
        ORDER BY created_at DESC
      `;
      const refundRes = await query(refundSql, [regIds, groupIds, cleanEmail, regIdStrings]);
      refundRequests = refundRes.rows;
    }

    // Also fetch any captured/unconfirmed Razorpay payments for this user that don't have a registration pass yet
    let pendingGatewayPayments: any[] = [];
    if (cleanEmail || (cleanPhone && cleanPhone.length === 10)) {
      try {
        const pendingOrdersRes = await query(
          `SELECT
             o.id, o.camp_id, o.order_id, o.payment_id, o.payer_name, o.payer_email, o.payer_contact,
             o.amount, o.status, o.booking_status, o.error_message, o.created_at,
             c.title AS camp_title, c.slug AS camp_slug
           FROM camp_payment_orders o
           JOIN camps c ON c.id = o.camp_id
           WHERE o.payment_id IS NOT NULL
             AND COALESCE(o.status, '') NOT IN ('registration_completed', 'failed')
             AND COALESCE(o.booking_status, '') <> 'confirmed'
             AND (
               ($1 <> '' AND LOWER(o.payer_email) = $1) OR
               ($2 <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(o.payer_contact, ''), '[^0-9]', '', 'g'), 10) = $2)
             )
             AND NOT EXISTS (
               SELECT 1 FROM camp_registrations r WHERE r.payment_id = o.payment_id
             )
           ORDER BY o.created_at DESC
           LIMIT 10`,
          [cleanEmail, cleanPhone]
        );
        pendingGatewayPayments = pendingOrdersRes.rows;

        // Also check recent 'created' orders (last 7 days) where payment_id is still NULL in DB
        // (e.g., user paid via UPI/browser closed before callback updated camp_payment_orders)
        const recentCreatedRes = await query(
          `SELECT
             o.id, o.camp_id, o.order_id, o.payment_id, o.payer_name, o.payer_email, o.payer_contact,
             o.amount, o.status, o.booking_status, o.error_message, o.created_at,
             c.title AS camp_title, c.slug AS camp_slug
           FROM camp_payment_orders o
           JOIN camps c ON c.id = o.camp_id
           WHERE o.payment_id IS NULL
             AND COALESCE(o.status, 'created') IN ('created', 'attempted')
             AND COALESCE(o.booking_status, '') <> 'confirmed'
             AND o.created_at >= NOW() - INTERVAL '7 days'
             AND (
               ($1 <> '' AND LOWER(o.payer_email) = $1) OR
               ($2 <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(o.payer_contact, ''), '[^0-9]', '', 'g'), 10) = $2)
             )
             AND NOT EXISTS (
               SELECT 1 FROM camp_registrations r WHERE r.order_id = o.order_id
             )
           ORDER BY o.created_at DESC
           LIMIT 3`,
          [cleanEmail, cleanPhone]
        );

        if (recentCreatedRes.rows.length > 0) {
          const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
          const keySecret = process.env.RAZORPAY_KEY_SECRET;
          if (keyId && keySecret) {
            const Razorpay = (await import('razorpay')).default;
            const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });
            await Promise.all(
              recentCreatedRes.rows.map(async (ord: any) => {
                try {
                  const rzpPayments = await rzp.orders.fetchPayments(ord.order_id);
                  const captured = (rzpPayments?.items || []).find((p: any) => p.status === 'captured');
                  if (captured) {
                    // Persist payment_id on the order row so future lookups are instant
                    await query(
                      `UPDATE camp_payment_orders SET payment_id = $1, status = 'captured', updated_at = NOW() WHERE id = $2`,
                      [captured.id, ord.id]
                    );
                    pendingGatewayPayments.push({
                      ...ord,
                      payment_id: captured.id,
                      status: 'captured',
                    });
                  }
                } catch {
                  // Ignore individual order lookup failures
                }
              })
            );
          }
        }
      } catch (pErr) {
        console.warn('Could not query pending gateway payments:', pErr);
      }
    }

    return {
      success: true,
      registrations,
      campConfigs,
      refundRequests,
      pendingGatewayPayments,
      isManager: managerLoc.isManager,
      assignedTemples: managerLoc.assignedTempleNames,
      assignedCenters: managerLoc.assignedCenterNames,
    };
  } catch (error: any) {
    console.error('getUserCampRegistrationsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Public/Admin QR Verification: Fetch a camp registration and meal validity by registration ID
 */
export async function verifyCampRegistrationAction(registrationId: string) {
  try {
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    const cleanId = (registrationId || '').trim();
    if (!cleanId) {
      return { success: false, error: 'Invalid or missing registration ID.' };
    }

    const sql = `
      WITH camp_serials AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY camp_id ORDER BY created_at ASC) AS serial_no
        FROM camp_registrations
      )
      SELECT 
        r.*,
        cs.serial_no,
        c.title AS camp_title,
        c.slug AS camp_slug,
        c.venue AS camp_venue,
        c.start_date AS camp_start_date,
        c.end_date AS camp_end_date,
        c.meal_pricing AS camp_meal_pricing,
        c.tracks AS camp_tracks,
        c.status AS camp_status,
        u.current_center AS user_current_center,
        u.center AS user_center,
        u.other_center AS user_other_center,
        u.hierarchy AS user_hierarchy
      FROM camp_registrations r
      JOIN camp_serials cs ON cs.id = r.id
      JOIN camps c ON c.id = r.camp_id
      LEFT JOIN LATERAL (
        SELECT current_center, center, other_center, hierarchy
        FROM users
        WHERE LOWER(email) = LOWER(r.email) AND email <> ''
        LIMIT 1
      ) u ON TRUE
      WHERE r.id::text = $1
    `;
    const res = await query(sql, [cleanId]);
    if (res.rows.length === 0) {
      // Fallback: check camp-independent Guest Passes if cleanId is a UUID
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)) {
        try {
          await ensureGuestPassesSchema();
          const gpRes = await query(
            `SELECT gp.id, gp.camp_id, c.title AS camp_title, gp.guest_name, gp.valid_from::text AS valid_from, gp.valid_to::text AS valid_to, gp.allowed_meals, gp.notes, gp.is_active, gp.meals_served, gp.created_at::text AS created_at
             FROM camp_guest_passes gp
             LEFT JOIN camps c ON c.id = gp.camp_id
             WHERE gp.id = $1
             LIMIT 1`,
            [cleanId]
          );
          if (gpRes.rows.length > 0) {
            return {
              success: true,
              isGuestPass: true,
              guestPass: gpRes.rows[0],
              registration: null,
              refund: null,
              partialRefund: null,
            };
          }
        } catch (gpErr) {
          console.error('Guest pass lookup error:', gpErr);
        }
      }
      return { success: false, error: 'Registration pass not found or invalid QR code.' };
    }

    const registration = res.rows[0];

    // Enforce camp allocation isolation for staff members
    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === registration.camp_id);
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: You do not have permissions for this camp.' };
      }
    }

    // Check for refund requests (separate full cancellation refunds from PARTIAL_DAYS date reductions)
    const refundSql = `
      SELECT * FROM camp_refund_requests 
      WHERE registration_id = $1 
         OR EXISTS (
           SELECT 1
           FROM jsonb_array_elements(COALESCE(cancelled_registrations, '[]'::jsonb)) elem
           WHERE elem->>'reg_id' = $1::text
         )
      ORDER BY created_at DESC
    `;
    const refundRes = await query(refundSql, [cleanId]);
    const refund = refundRes.rows.find((r: any) => r.cancellation_type !== 'PARTIAL_DAYS') || null;
    const partialRefund = refundRes.rows.find((r: any) => r.cancellation_type === 'PARTIAL_DAYS') || null;

    return {
      success: true,
      registration,
      refund,
      partialRefund,
    };
  } catch (error: any) {
    console.error('verifyCampRegistrationAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Gate Check-In & Meal Attendance punch for a devotee pass
 */
export async function checkInCampAttendeeAction(registrationId: string, mealKey?: string) {
  try {
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();
    const cleanId = (registrationId || '').trim();
    if (!cleanId) {
      return { success: false, error: 'Registration ID required' };
    }

    const regLookup = await query('SELECT camp_id, payment_status, is_cancelled FROM camp_registrations WHERE id = $1', [cleanId]);
    if (regLookup.rows.length === 0) return { success: false, error: 'Registration not found' };
    const { camp_id: campId, payment_status, is_cancelled } = regLookup.rows[0];

    if (is_cancelled || payment_status === 'refunded') {
      return { success: false, error: 'Registration is cancelled / refunded. Gate entry and meals cannot be recorded.' };
    }
    if (payment_status === 'processing' || payment_status === 'pending') {
      return { success: false, error: 'Payment is pending approval (IDT/ITT). Devotee pass is not active until approved.' };
    }

    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === campId && ['scan_pass', 'prasadam', 'attendance', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: You do not have check-in privileges for this camp.' };
      }
    }

    if (mealKey) {
      // Mark meal served in meals_served jsonb map
      const sql = `
        UPDATE camp_registrations
        SET meals_served = jsonb_set(COALESCE(meals_served, '{}'::jsonb), ARRAY[$2], 'true'::jsonb),
            checked_in = true,
            checked_in_at = COALESCE(checked_in_at, NOW()),
            updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `;
      const res = await query(sql, [cleanId, mealKey]);
      if (res.rows.length === 0) return { success: false, error: 'Registration not found' };
      return { success: true, registration: res.rows[0], message: `Meal recorded: ${mealKey}` };
    } else {
      // Mark gate entry check-in
      const sql = `
        UPDATE camp_registrations
        SET checked_in = true,
            checked_in_at = NOW(),
            updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `;
      const res = await query(sql, [cleanId]);
      if (res.rows.length === 0) return { success: false, error: 'Registration not found' };
      return { success: true, registration: res.rows[0], message: 'Attendee check-in recorded!' };
    }
  } catch (error: any) {
    console.error('checkInCampAttendeeAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Search users to allocate as staff (Super Admin only)
 */
export async function searchUsersForStaffAction(searchTerm: string) {
  try {
    const { isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      throw new Error('Forbidden: Super Admin privileges required');
    }

    const term = `%${(searchTerm || '').trim()}%`;
    const sql = `
      SELECT id, name, email, phone, current_center, role
      FROM users
      WHERE name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1
      ORDER BY name ASC
      LIMIT 20
    `;
    const res = await query(sql, [term]);
    return { success: true, users: res.rows };
  } catch (error: any) {
    console.error('searchUsersForStaffAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Fetch staff allocations for camps (Super Admin only)
 */
export async function getCampAllocationsAction(campId?: string) {
  try {
    const { isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      throw new Error('Forbidden: Super Admin privileges required');
    }

    let sql = `
      SELECT 
        a.*,
        u.name AS user_name,
        u.email AS user_email,
        u.phone AS user_phone,
        c.title AS camp_title
      FROM camp_admin_allocations a
      JOIN users u ON u.id = a.user_id
      JOIN camps c ON c.id = a.camp_id
    `;
    const params: any[] = [];
    if (campId) {
      sql += ' WHERE a.camp_id = $1 ';
      params.push(campId);
    }
    sql += ' ORDER BY a.created_at DESC ';

    const res = await query(sql, params);
    return { success: true, allocations: res.rows as CampAdminAllocation[] };
  } catch (error: any) {
    console.error('getCampAllocationsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Assign staff member to a camp with granular permissions (Super Admin only)
 */
export async function assignCampStaffAction(data: {
  userId: string;
  campId: string;
  permissionType?: 'attendance' | 'refunds' | 'both' | 'scan_pass' | 'prasadam' | 'payment_approvals' | 'spot_registration' | 'registration_desk' | 'journey_prasadam';
  permissionTypes?: ('attendance' | 'refunds' | 'both' | 'scan_pass' | 'prasadam' | 'payment_approvals' | 'spot_registration' | 'registration_desk' | 'journey_prasadam')[];
  notes?: string;
}) {
  try {
    const { user, isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      throw new Error('Forbidden: Super Admin privileges required to assign staff');
    }

    await ensureRegistrationDeskSchema();

    const typesToAssign: ('attendance' | 'refunds' | 'both' | 'scan_pass' | 'prasadam' | 'payment_approvals' | 'spot_registration' | 'registration_desk' | 'journey_prasadam')[] =
      data.permissionTypes && data.permissionTypes.length > 0
        ? data.permissionTypes
        : data.permissionType
          ? [data.permissionType]
          : ['attendance'];

    // Sync permissions: Delete any previous roles for this user & camp that were not selected
    await query(
      `DELETE FROM camp_admin_allocations 
       WHERE user_id = $1 AND camp_id = $2 AND NOT (permission_type = ANY($3::text[]))`,
      [data.userId, data.campId, typesToAssign]
    );

    const insertedRows = [];
    for (const pType of typesToAssign) {
      const sql = `
        INSERT INTO camp_admin_allocations (user_id, camp_id, permission_type, assigned_by, notes)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (user_id, camp_id, permission_type)
        DO UPDATE SET 
          notes = EXCLUDED.notes,
          assigned_by = EXCLUDED.assigned_by,
          updated_at = NOW()
        RETURNING *
      `;
      const res = await query(sql, [
        data.userId,
        data.campId,
        pType,
        user.id,
        data.notes || null,
      ]);
      if (res.rows[0]) insertedRows.push(res.rows[0]);
    }

    revalidatePath('/dashboard/admin/camps');
    return { success: true, allocations: insertedRows, allocation: insertedRows[0] };
  } catch (error: any) {
    console.error('assignCampStaffAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Revoke staff member allocation from a camp (Super Admin only)
 */
export async function revokeCampStaffAction(allocationId: string) {
  try {
    const { isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      throw new Error('Forbidden: Super Admin privileges required to revoke staff');
    }

    // Check if row exists and delete any duplicate matching rows for this (user_id, camp_id, permission_type)
    const findRes = await query('SELECT user_id, camp_id, permission_type FROM camp_admin_allocations WHERE id = $1', [allocationId]);
    if (findRes.rows.length > 0) {
      const { user_id, camp_id, permission_type } = findRes.rows[0];
      await query(
        'DELETE FROM camp_admin_allocations WHERE user_id = $1 AND camp_id = $2 AND permission_type = $3',
        [user_id, camp_id, permission_type]
      );
    } else {
      await query('DELETE FROM camp_admin_allocations WHERE id = $1', [allocationId]);
    }

    revalidatePath('/dashboard/admin/camps');
    return { success: true };
  } catch (error: any) {
    console.error('revokeCampStaffAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Revoke ALL staff roles for a specific user in a camp (Super Admin only)
 */
export async function revokeCampStaffUserAction(userId: string, campId: string) {
  try {
    const { isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      throw new Error('Forbidden: Super Admin privileges required to revoke staff');
    }

    await query('DELETE FROM camp_admin_allocations WHERE user_id = $1 AND camp_id = $2', [userId, campId]);
    revalidatePath('/dashboard/admin/camps');
    return { success: true };
  } catch (error: any) {
    console.error('revokeCampStaffUserAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get allocated camps for the currently logged-in user (Super Admin gets all active camps)
 * Groups multiple role allocations per camp into user_roles array.
 */
export async function getUserAllocatedCampsAction() {
  try {
    const user = await getAuthUserFromCookies();
    if (!user) {
      return { success: false, error: 'Unauthorized' };
    }

    const uRes = await query('SELECT role FROM users WHERE id = $1', [user.id]);
    const role = uRes.rows[0]?.role;
    const roles = (Array.isArray(role) ? role : [role])
      .map((r: any) => Number(r))
      .filter((r: number) => !isNaN(r));
    const isSuperAdmin = roles.includes(8) || (Array.isArray(role) && role.includes('super_admin' as any));

    if (isSuperAdmin) {
      const res = await query('SELECT id, title, slug, status, start_date, end_date, venue, created_at FROM camps WHERE status IN (\'active\', \'completed\', \'closed\') ORDER BY created_at DESC');
      const camps = res.rows.map(c => ({
        ...c,
        user_role: 'super_admin',
        user_roles: ['attendance', 'refunds', 'prasadam', 'scan_pass', 'payment_approvals', 'spot_registration', 'registration_desk', 'both'],
      }));
      return { success: true, camps, isSuperAdmin: true };
    }

    const allocRes = await query(
      `SELECT a.permission_type, a.notes AS staff_notes,
              c.id, c.title, c.slug, c.status, c.start_date, c.end_date, c.venue, c.created_at
       FROM camp_admin_allocations a
       JOIN camps c ON c.id = a.camp_id
       WHERE a.user_id = $1
       ORDER BY c.start_date DESC`,
      [user.id]
    );

    // Group allocations by camp ID so a devotee assigned multiple roles sees all their privileges
    const campMap = new Map<string, any>();
    for (const row of allocRes.rows) {
      const cid = row.id;
      if (!campMap.has(cid)) {
        campMap.set(cid, {
          ...row,
          user_role: row.permission_type || 'scan_pass',
          user_roles: [row.permission_type || 'scan_pass'],
        });
      } else {
        const existing = campMap.get(cid);
        if (!existing.user_roles.includes(row.permission_type)) {
          existing.user_roles.push(row.permission_type);
        }
        // If has both attendance and refunds, or has 'both', promote primary user_role
        if (existing.user_roles.includes('both') || (existing.user_roles.includes('attendance') && existing.user_roles.includes('refunds'))) {
          existing.user_role = 'both';
        }
      }
    }

    return { success: true, camps: Array.from(campMap.values()), isSuperAdmin: false };
  } catch (error: any) {
    console.error('getUserAllocatedCampsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Check logged-in user's exact permissions for a specific camp:
 * Supports multiple roles assigned to the same user for this camp.
 */
export async function getCampUserAccessAction(campId: string) {
  try {
    const { isSuperAdmin, campAllocations } = await verifyAdminAuth();
    if (isSuperAdmin) {
      return {
        success: true,
        isSuperAdmin: true,
        permission: 'super_admin' as const,
        permissions: ['attendance', 'refunds', 'prasadam', 'scan_pass', 'payment_approvals', 'spot_registration', 'registration_desk', 'journey_prasadam', 'both'] as string[],
        canAttendance: true,
        canRefunds: true,
        canPrasadam: true,
        canScan: true,
        canPaymentApprovals: true,
        canRegistrationDesk: true,
        canJourneyPrasadam: true,
      };
    }

    const matching = campAllocations.filter((a) => a.camp_id === campId);
    const permissions = matching.map((a) => a.permission_type);

    const hasBoth = permissions.includes('both');
    const canAttendance = isSuperAdmin || hasBoth || permissions.includes('attendance') || permissions.includes('payment_approvals');
    const canRefunds = isSuperAdmin || hasBoth || permissions.includes('refunds');
    const canPrasadam = isSuperAdmin || hasBoth || permissions.includes('prasadam');
    const canScan = isSuperAdmin || hasBoth || permissions.includes('scan_pass') || permissions.includes('attendance') || permissions.includes('prasadam');
    const canPaymentApprovals = isSuperAdmin || hasBoth || permissions.includes('payment_approvals');
    const canRegistrationDesk = isSuperAdmin || hasBoth || permissions.includes('registration_desk') || permissions.includes('attendance');
    const canJourneyPrasadam = isSuperAdmin || hasBoth || permissions.includes('journey_prasadam');

    const primaryPermission = hasBoth
      ? 'both'
      : (permissions[0] as 'attendance' | 'refunds' | 'prasadam' | 'scan_pass' | 'payment_approvals' | 'spot_registration' | 'registration_desk' | 'journey_prasadam' | null) || null;

    return {
      success: true,
      isSuperAdmin: false,
      permission: primaryPermission,
      permissions,
      canAttendance,
      canRefunds,
      canPrasadam,
      canScan,
      canPaymentApprovals,
      canRegistrationDesk,
      canJourneyPrasadam,
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message,
      isSuperAdmin: false,
      permission: null,
      permissions: [],
      canAttendance: false,
      canRefunds: false,
      canPrasadam: false,
      canScan: false,
      canPaymentApprovals: false,
      canRegistrationDesk: false,
      canJourneyPrasadam: false,
    };
  }
}

/**
 * Real-time Scanner Action:
 * Verifies scanned pass for specific Camp, Date, and Meal, preventing duplicates and automatically punching meal!
 */
export async function verifyAndPunchMealPassAction(data: {
  rawPassInput: string;
  campId: string;
  mealDate: string;
  mealName: string;
}) {
  try {
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    if (data.campId && !isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === data.campId && ['scan_pass', 'prasadam', 'attendance', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, status: 'UNAUTHORIZED_CAMP', message: 'You are not assigned scanning or prasadam privileges for this camp.' };
      }
    }

    let cleanId = (data.rawPassInput || '').trim();
    if (!cleanId) {
      return { success: false, status: 'EMPTY_INPUT', message: 'No QR code or registration ID provided.' };
    }

    // 1. Extract standard UUID if present anywhere in the string (e.g. from ?id=UUID or /verify-pass?id=UUID)
    const uuidMatch = cleanId.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (uuidMatch) {
      cleanId = uuidMatch[0].toLowerCase();
    } else {
      // Extract from URL query parameter or path if not a raw UUID
      try {
        if (cleanId.includes('?')) {
          const parsedUrl = new URL(cleanId.startsWith('http') ? cleanId : `https://example.com/${cleanId}`);
          const idParam = parsedUrl.searchParams.get('id');
          if (idParam) cleanId = idParam.trim();
        } else if (cleanId.startsWith('http') || cleanId.includes('/')) {
          const parsedUrl = new URL(cleanId.startsWith('http') ? cleanId : `https://example.com/${cleanId}`);
          const parts = parsedUrl.pathname.split('/').filter(Boolean);
          const lastPart = parts[parts.length - 1];
          if (lastPart) cleanId = lastPart.trim();
        }
      } catch {
        // not a url
      }
    }

    const regSql = `
      WITH camp_serials AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY camp_id ORDER BY created_at ASC) AS serial_no
        FROM camp_registrations
      )
      SELECT 
        r.*,
        cs.serial_no,
        c.title AS camp_title,
        c.venue AS camp_venue,
        c.start_date AS camp_start_date,
        c.end_date AS camp_end_date,
        c.meal_pricing AS camp_meal_pricing,
        u.current_center AS user_current_center,
        u.center AS user_center,
        u.other_center AS user_other_center,
        u.profile_image AS user_profile_image
      FROM camp_registrations r
      JOIN camp_serials cs ON cs.id = r.id
      JOIN camps c ON c.id = r.camp_id
      LEFT JOIN LATERAL (
        SELECT current_center, center, other_center, profile_image
        FROM users
        WHERE LOWER(email) = LOWER(r.email) AND email <> ''
        LIMIT 1
      ) u ON TRUE
      WHERE r.id::text = $1 OR r.whatsapp = $1 OR r.poc_contact = $1
      LIMIT 1
    `;
    const regRes = await query(regSql, [cleanId]);
    if (regRes.rows.length === 0) {
      // Fallback: Check camp-independent SuperAdmin Guest Passes
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)) {
        await ensureGuestPassesSchema();
        const gpRes = await query(
          `SELECT gp.id, gp.camp_id, c.title AS camp_title, gp.guest_name, gp.valid_from::text AS valid_from, gp.valid_to::text AS valid_to, gp.allowed_meals, gp.notes, gp.is_active, gp.meals_served
           FROM camp_guest_passes gp
           LEFT JOIN camps c ON c.id = gp.camp_id
           WHERE gp.id = $1
           LIMIT 1`,
          [cleanId]
        );
        if (gpRes.rows.length > 0) {
          const gp = gpRes.rows[0];
          const guestToken = `GUEST-${String(gp.id).slice(0, 4).toUpperCase()}`;

          if (gp.camp_id && data.campId && gp.camp_id !== data.campId) {
            return {
              success: false,
              status: 'WRONG_CAMP',
              message: `Guest pass is assigned to "${gp.camp_title || 'another camp'}", not the selected camp!`,
              attendee: {
                id: gp.id,
                name: gp.guest_name,
                campTitle: gp.camp_title || 'Assigned Camp',
                token: guestToken,
                isGuestPass: true,
              },
            };
          }

          if (!gp.is_active) {
            return {
              success: false,
              status: 'CANCELLED',
              message: 'Guest pass is INACTIVE / REVOKED. Meal cannot be served.',
              attendee: {
                id: gp.id,
                name: gp.guest_name,
                track: 'Guest Pass',
                token: guestToken,
                isGuestPass: true,
              },
            };
          }

          const inputDate = (data.mealDate || '').trim();
          if (!inputDate) {
            return {
              success: false,
              status: 'EMPTY_DATE',
              message: 'No meal date was selected. Please select a valid Meal Date in the desk header.',
            };
          }

          let campStart: string | null = null;
          let campEnd: string | null = null;
          if (data.campId && !/^\d{4}-\d{2}-\d{2}$/.test(inputDate)) {
            const cRes = await query(`SELECT start_date, end_date FROM camps WHERE id = $1 LIMIT 1`, [data.campId]);
            campStart = cRes.rows[0]?.start_date || null;
            campEnd = cRes.rows[0]?.end_date || null;
          }

          const mealDateIso = normalizeToIsoDate(inputDate, campStart, campEnd);
          if (!mealDateIso) {
            return {
              success: false,
              status: 'EMPTY_DATE',
              message: `Could not normalize meal date "${inputDate}".`,
            };
          }

          if (mealDateIso < gp.valid_from || mealDateIso > gp.valid_to) {
            return {
              success: false,
              status: 'NOT_ELIGIBLE',
              message: `Guest pass for ${gp.guest_name} is valid from ${gp.valid_from} to ${gp.valid_to} only (not valid for ${mealDateIso}).`,
              attendee: {
                id: gp.id,
                name: gp.guest_name,
                track: 'Guest Pass',
                token: guestToken,
                firstMeal: gp.valid_from,
                lastMeal: gp.valid_to,
                isGuestPass: true,
              },
            };
          }

          const allowedMeals: string[] = Array.isArray(gp.allowed_meals) ? gp.allowed_meals : [];
          if (
            allowedMeals.length > 0 &&
            !allowedMeals.some((m) => String(m).toLowerCase() === data.mealName.toLowerCase())
          ) {
            return {
              success: false,
              status: 'NOT_ELIGIBLE',
              message: `${data.mealName} is NOT enabled on this Guest Pass (Allowed: ${allowedMeals.join(', ')}).`,
              attendee: {
                id: gp.id,
                name: gp.guest_name,
                track: 'Guest Pass',
                token: guestToken,
                firstMeal: gp.valid_from,
                lastMeal: gp.valid_to,
                isGuestPass: true,
              },
            };
          }

          const mealKey = `${mealDateIso}_${data.mealName}`;
          const existingPunch = gp.meals_served?.[mealKey];
          if (existingPunch) {
            const servedAtRaw = typeof existingPunch === 'string' ? existingPunch : existingPunch?.served_at;
            let timeFormatted = 'earlier today';
            let secondsAgo = 9999;
            try {
              const d = new Date(servedAtRaw);
              if (!isNaN(d.getTime())) {
                timeFormatted = d.toLocaleTimeString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true,
                }).toUpperCase();
                secondsAgo = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
              }
            } catch {
              // ignore
            }

            if (secondsAgo <= 15) {
              return {
                success: true,
                status: 'JUST_PUNCHED',
                message: `GUEST PASS ALREADY CLEARED (${secondsAgo}s ago) • ALLOW GUEST TO PROCEED`,
                servedAt: timeFormatted,
                secondsAgo,
                attendee: {
                  id: gp.id,
                  name: gp.guest_name,
                  track: 'Guest Pass',
                  token: guestToken,
                  center: 'Special Guest',
                  whatsapp: `${gp.valid_from} → ${gp.valid_to}`,
                  isGuestPass: true,
                },
              };
            }

            const timeAgoDesc = secondsAgo < 60 ? `${secondsAgo}s ago` : `${Math.floor(secondsAgo / 60)} min ago`;
            return {
              success: false,
              status: 'ALREADY_SERVED',
              message: `DUPLICATE SCAN! Guest already collected ${data.mealName} at ${timeFormatted} (${timeAgoDesc}).`,
              servedAt: timeFormatted,
              secondsAgo,
              attendee: {
                id: gp.id,
                name: gp.guest_name,
                track: 'Guest Pass',
                token: guestToken,
                center: 'Special Guest',
                whatsapp: `${gp.valid_from} → ${gp.valid_to}`,
                isGuestPass: true,
              },
            };
          }

          const punchPayload = JSON.stringify({
            served_at: new Date().toISOString(),
            camp_id: data.campId || null,
          });
          const gpUpdateRes = await query(
            `UPDATE camp_guest_passes
             SET meals_served = jsonb_set(
                   COALESCE(meals_served, '{}'::jsonb),
                   ARRAY[$2],
                   $3::jsonb
                 ),
                 updated_at = NOW()
             WHERE id = $1 AND (meals_served->$2) IS NULL
             RETURNING meals_served`,
            [gp.id, mealKey, punchPayload]
          );

          if (gpUpdateRes.rows.length === 0) {
            return {
              success: false,
              status: 'ALREADY_SERVED',
              message: `DUPLICATE SCAN! Another counter just punched ${data.mealName} for this guest pass!`,
              servedAt: 'just now',
              secondsAgo: 1,
              attendee: {
                id: gp.id,
                name: gp.guest_name,
                track: 'Guest Pass',
                token: guestToken,
                center: 'Special Guest',
                whatsapp: `${gp.valid_from} → ${gp.valid_to}`,
                isGuestPass: true,
              },
            };
          }

          // Compute updated session served count including guest passes punched at this camp
          let devoteeCount = 0;
          let extraServed = 0;
          let guestPassCount = 1;
          if (data.campId) {
            const countRes = await query(
              `SELECT COUNT(*)::int AS count
               FROM camp_registrations
               WHERE camp_id = $1 AND COALESCE(is_cancelled, false) = false
                 AND ((meals_served->$2) IS NOT NULL OR (meals_served->$3) IS NOT NULL)`,
              [data.campId, mealKey, `${inputDate}_${data.mealName}`]
            );
            devoteeCount = countRes.rows[0]?.count || 0;

            const gpCountRes = await query(
              `SELECT COUNT(*)::int AS count
               FROM camp_guest_passes
               WHERE (meals_served->$1) IS NOT NULL
                 AND (meals_served->$1->>'camp_id') = $2`,
              [mealKey, data.campId]
            );
            guestPassCount = gpCountRes.rows[0]?.count || 1;

            try {
              const extraRes = await query(
                `SELECT COALESCE(extra_served_count, 0) AS extra_served_count
                 FROM camp_kitchen_extra_meals
                 WHERE camp_id = $1 AND (meal_date = $2 OR meal_date = $3) AND meal_name = $4
                 LIMIT 1`,
                [data.campId, data.mealDate, mealDateIso, data.mealName]
              );
              extraServed = Number(extraRes.rows[0]?.extra_served_count) || 0;
            } catch {
              // ignore
            }
          }

          return {
            success: true,
            status: 'ALLOWED',
            message: `GUEST PASS ALLOWED • ${data.mealName.toUpperCase()} PUNCHED`,
            totalServed: devoteeCount + guestPassCount + extraServed,
            devoteeServed: devoteeCount + guestPassCount,
            extraServed,
            attendee: {
              id: gp.id,
              name: gp.guest_name,
              track: 'Guest Pass',
              token: guestToken,
              center: 'Special Guest',
              whatsapp: `${gp.valid_from} → ${gp.valid_to}`,
              accommodation: 'Guest Pass',
              profileImage: null,
              isGuestPass: true,
            },
          };
        }
      }

      return {
        success: false,
        status: 'NOT_FOUND',
        message: 'Pass not found. Verify the registration ID or QR code.'
      };
    }

    const r = regRes.rows[0];

    // Check Camp Match
    if (data.campId && r.camp_id !== data.campId) {
      return {
        success: false,
        status: 'WRONG_CAMP',
        message: `Pass belongs to "${r.camp_title}", not the selected camp!`,
        attendee: {
          name: r.participant_name,
          campTitle: r.camp_title,
          token: r.serial_no || r.id?.slice(0, 5),
        }
      };
    }

    // Check Cancellation / Refund (exclude PARTIAL_DAYS date-reduction partial refunds since passes remain active)
    const refundRes = await query(
      `SELECT status FROM camp_refund_requests 
       WHERE (
         registration_id = $1 OR EXISTS (
           SELECT 1
           FROM jsonb_array_elements(COALESCE(cancelled_registrations, '[]'::jsonb)) elem
           WHERE elem->>'reg_id' = $1::text
         )
       )
       AND COALESCE(cancellation_type, 'FULL') <> 'PARTIAL_DAYS'
       ORDER BY created_at DESC LIMIT 1`,
      [r.id]
    );
    const refund = refundRes.rows[0];
    if (r.is_cancelled || r.payment_status === 'refunded' || refund?.status === 'refunded') {
      return {
        success: false,
        status: 'CANCELLED',
        message: 'Pass is CANCELLED / REFUNDED. Meal cannot be served.',
        attendee: {
          name: r.participant_name,
          track: r.camp_track,
          token: r.serial_no || r.id?.slice(0, 5)
        }
      };
    }

    // Check Pending Payment
    if (r.payment_status === 'pending' || r.payment_status === 'processing') {
      return {
        success: false,
        status: 'PENDING_PAYMENT',
        message: 'Payment verification pending. Devotee must obtain approval from Payment Approvals desk before pass is valid.',
        attendee: {
          name: r.participant_name,
          track: r.camp_track,
          token: r.serial_no || r.id?.slice(0, 5)
        }
      };
    }

    // Evaluate Meal Eligibility in Matrix
    const matrix = buildMealMatrix(
      r.camp_meal_pricing || [],
      r.first_meal_date,
      r.first_meal_type,
      r.last_meal_date,
      r.last_meal_type,
      r.camp_start_date,
      r.camp_end_date
    );

    const inputDate = (data.mealDate || '').trim();
    if (!inputDate) {
      return {
        success: false,
        status: 'EMPTY_DATE',
        message: 'No meal date was selected. Please select a valid Meal Date in the desk header.',
      };
    }

    // Helper to format date key into friendly label (e.g. "30 - Oct")
    const getFriendlyDateLabel = (dateKey: string) => {
      const match = (r.camp_meal_pricing || []).find((m: any) => String(m.date) === String(dateKey) || m.full_date === String(dateKey));
      if (match?.label) return match.label;
      if (match?.full_date) {
        const [y, m, d] = match.full_date.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      }
      return dateKey;
    };

    const dayCol = matrix.find(col =>
      col.date === inputDate ||
      (col.full_date && col.full_date === inputDate) ||
      (inputDate.includes('-') && (
        col.date === inputDate.split('-')[2] ||
        col.date === String(parseInt(inputDate.split('-')[2], 10))
      )) ||
      (col.date.includes('-') && (
        inputDate === col.date.split('-')[2] ||
        inputDate === String(parseInt(col.date.split('-')[2], 10))
      ))
    );
    const normMeal = data.mealName.toLowerCase();
    const isOnlyMilk = String(r.dinner_type || '').toLowerCase().includes('milk');
    let isEligible = false;
    if (dayCol) {
      if (normMeal.startsWith('b')) isEligible = dayCol.breakfast;
      else if (normMeal.startsWith('l')) isEligible = dayCol.lunch;
      else if (normMeal.startsWith('d')) isEligible = dayCol.dinner && !isOnlyMilk;
      else if (normMeal.startsWith('m')) isEligible = dayCol.dinner && isOnlyMilk;
    }

    if (!isEligible) {
      let customMsg = `${data.mealName} on ${dayCol?.label || dayCol?.full_date || data.mealDate} is NOT included in this devotee's pass.`;
      if (dayCol?.dinner && normMeal.startsWith('d') && isOnlyMilk) {
        customMsg = `Devotee chose 'Only Milk' for dinner preference. Complete Dinner Meal is NOT included on ${dayCol?.label || data.mealDate}.`;
      } else if (dayCol?.dinner && normMeal.startsWith('m') && !isOnlyMilk) {
        customMsg = `Devotee chose 'Dinner Meal' for dinner preference. Night Milk pass is NOT included on ${dayCol?.label || data.mealDate}.`;
      }

      return {
        success: false,
        status: 'NOT_ELIGIBLE',
        message: customMsg,
        attendee: {
          name: r.participant_name,
          track: r.camp_track,
          token: r.serial_no || r.id?.slice(0, 5),
          firstMeal: `${getFriendlyDateLabel(r.first_meal_date)} (${r.first_meal_type})`,
          lastMeal: `${getFriendlyDateLabel(r.last_meal_date)} (${r.last_meal_type})`
        }
      };
    }

    // Check Duplicate Scan (Already Served)
    // Key uses canonical ISO date when available, but checks day number and raw formats too
    const canonicalDate = dayCol?.full_date || dayCol?.date || data.mealDate;
    const mealKey = `${canonicalDate}_${data.mealName}`;
    const altMealKey = dayCol?.date ? `${dayCol.date}_${data.mealName}` : mealKey;
    const rawMealKey = `${data.mealDate}_${data.mealName}`;
    const alreadyServedTime = r.meals_served?.[mealKey] || r.meals_served?.[altMealKey] || r.meals_served?.[rawMealKey];
    if (alreadyServedTime) {
      let timeFormatted = 'earlier today';
      let secondsAgo = 9999;
      try {
        const d = new Date(alreadyServedTime);
        if (!isNaN(d.getTime())) {
          timeFormatted = d.toLocaleTimeString('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          }).toUpperCase();
          secondsAgo = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
        }
      } catch {
        // ignore
      }

      // If scanned within the last 15 seconds, it is the exact same attendee still standing at the camera.
      // Reassure volunteer that the pass was successfully cleared just seconds ago!
      if (secondsAgo <= 15) {
        return {
          success: true,
          status: 'JUST_PUNCHED',
          message: `PASS ALREADY CLEARED (${secondsAgo}s ago) • ALLOW DEVOTEE TO PROCEED`,
          servedAt: timeFormatted,
          secondsAgo,
          attendee: {
            id: r.id,
            name: r.participant_name,
            track: r.camp_track,
            token: r.serial_no || r.id?.slice(0, 5),
            center: r.voice_name || r.user_current_center || r.user_center || 'Central VOICE',
            whatsapp: r.whatsapp || r.poc_contact,
            profileImage: r.user_profile_image || null,
          }
        };
      }

      const timeAgoDesc = secondsAgo < 60 ? `${secondsAgo}s ago` : `${Math.floor(secondsAgo / 60)} min ago`;
      return {
        success: false,
        status: 'ALREADY_SERVED',
        message: `DUPLICATE SCAN! Already collected ${data.mealName} at ${timeFormatted} (${timeAgoDesc}).`,
        servedAt: timeFormatted,
        secondsAgo,
        attendee: {
          id: r.id,
          name: r.participant_name,
          track: r.camp_track,
          token: r.serial_no || r.id?.slice(0, 5),
          center: r.voice_name || r.user_current_center || r.user_center || 'Central VOICE',
          whatsapp: r.whatsapp || r.poc_contact,
          profileImage: r.user_profile_image || null,
        }
      };
    }

    // Automatically Punch Meal with ACID Concurrency Lock (prevents friends double-scanning at different counters)
    const updateSql = `
      UPDATE camp_registrations
      SET meals_served = jsonb_set(
            COALESCE(meals_served, '{}'::jsonb),
            ARRAY[$2],
            to_jsonb(NOW()::text)
          ),
          checked_in = true,
          checked_in_at = COALESCE(checked_in_at, NOW()),
          updated_at = NOW()
      WHERE id = $1 AND (
        (meals_served->$2) IS NULL AND 
        (meals_served->$3) IS NULL AND 
        (meals_served->$4) IS NULL
      )
      RETURNING meals_served
    `;
    const updateRes = await query(updateSql, [r.id, mealKey, altMealKey, rawMealKey]);
    if (updateRes.rows.length === 0) {
      // Concurrency protection: Another volunteer at Counter B punched this pass in the exact same fraction of a second!
      return {
        success: false,
        status: 'ALREADY_SERVED',
        message: `DUPLICATE SCAN! Another counter just punched ${data.mealName} for this pass!`,
        servedAt: 'just now',
        secondsAgo: 1,
        attendee: {
          id: r.id,
          name: r.participant_name,
          track: r.camp_track,
          token: r.serial_no || r.id?.slice(0, 5),
          center: r.voice_name || r.user_current_center || r.user_center || 'Central VOICE',
          whatsapp: r.whatsapp || r.poc_contact,
          profileImage: r.user_profile_image || null,
        }
      };
    }

    // Count Total Meals Served in this Session
    const countSql = `
      SELECT COUNT(*)::int AS count 
      FROM camp_registrations 
      WHERE camp_id = $1 AND (
        (meals_served->$2) IS NOT NULL OR 
        (meals_served->$3) IS NOT NULL OR 
        (meals_served->$4) IS NOT NULL
      )
    `;
    const countRes = await query(countSql, [r.camp_id, mealKey, altMealKey, rawMealKey]);
    const devoteeCount = countRes.rows[0]?.count || 1;

    let extraServed = 0;
    try {
      const extraServedRes = await query(`
        SELECT COALESCE(extra_served_count, 0) as extra_served_count
        FROM camp_kitchen_extra_meals
        WHERE camp_id = $1 AND (meal_date = $2 OR meal_date = $3) AND meal_name = $4
        LIMIT 1
      `, [r.camp_id, data.mealDate, altMealKey.split('_')[0], data.mealName]);
      extraServed = Number(extraServedRes.rows[0]?.extra_served_count) || 0;
    } catch (e) {
      // fallback
    }
    const totalServedCount = devoteeCount + extraServed;

    return {
      success: true,
      status: 'ALLOWED',
      message: `MEAL ALLOWED • ${data.mealName.toUpperCase()} PUNCHED`,
      totalServed: totalServedCount,
      devoteeServed: devoteeCount,
      extraServed,
      attendee: {
        id: r.id,
        name: r.participant_name,
        track: r.camp_track,
        token: r.serial_no || r.id?.slice(0, 5),
        center: r.voice_name || r.user_current_center || r.user_center || 'Central VOICE',
        whatsapp: r.whatsapp || r.poc_contact,
        accommodation: r.accommodation === 'Yes' ? 'Provided (Included)' : 'Day Scholar',
        profileImage: r.user_profile_image || null,
      }
    };
  } catch (error: any) {
    console.error('verifyAndPunchMealPassAction error:', error);
    return { success: false, status: 'ERROR', message: error.message };
  }
}

/**
 * Helper to resolve Devotee Center and Temple with historical snapshot priority:
 * 1. Priority 1 (Audit Snapshot): Registration record fields (voice_name / parent_temple)
 *    frozen at the time of registration so that 2+ years later history does not mutate.
 * 2. Fallback (Old/Blank records): Attendee's live user profile (current_center, center, other_center, current_temple, parent_temple).
 * 3. Fallback: POC profile if attendee profile is blank or None.
 */
function resolveDevoteeCenterAndTemple(r: any): { center: string; temple: string } {
  const resolveField = (cur: any, oth: any, def: any): string => {
    const c = (cur || '').trim();
    const o = (oth || '').trim();
    const d = (def || '').trim();
    if (c) {
      if (c.toLowerCase() === 'other') return o ? o : 'Other';
      if (c.toLowerCase() === 'none') return 'None';
      return c;
    }
    if (d) {
      if (d.toLowerCase() === 'other') return o ? o : 'Other';
      if (d.toLowerCase() === 'none') return 'None';
      return d;
    }
    return '';
  };

  // 1. Priority 1: Frozen Registration Record Snapshots
  let center = '';
  const regVoice = (r.voice_name || r.center || '').trim();
  if (regVoice && regVoice.toLowerCase() !== 'none') {
    center = regVoice.toLowerCase() === 'other' ? (r.other_center || 'Other') : regVoice;
  }

  let temple = '';
  const regTemple = (r.parent_temple || '').trim();
  if (regTemple && regTemple.toLowerCase() !== 'none') {
    temple = regTemple.toLowerCase() === 'other' ? (r.other_temple || 'Other') : regTemple;
  }

  // 2. Fallback: Attendee live profile if registration snapshot is missing
  if (!center || center === 'None') {
    const attCenter = resolveField(r.user_current_center, r.user_other_center, r.user_center);
    if (attCenter && attCenter !== 'None') {
      center = attCenter;
    }
  }

  if (!temple || temple === 'None') {
    const attTemple = resolveField(r.user_current_temple, r.user_other_temple, r.user_parent_temple);
    if (attTemple && attTemple !== 'None') {
      temple = attTemple;
    }
  }

  // 3. Fallback: POC's profile if attendee has no center or temple
  if (!center || center === 'None') {
    const pocCenter = resolveField(r.poc_current_center, r.poc_other_center, r.poc_center);
    if (pocCenter && pocCenter !== 'None') {
      center = pocCenter;
    }
  }

  if (!temple || temple === 'None') {
    const pocTemple = resolveField(r.poc_current_temple, r.poc_other_temple, r.poc_parent_temple);
    if (pocTemple && pocTemple !== 'None') {
      temple = pocTemple;
    }
  }

  if (!center) center = 'None';
  if (!temple) temple = 'None';

  return { center, temple };
}

/**
 * 1. Fetch comprehensive Prasadam Logs, Kitchen Headcount Tally & Attendee Status for a single camp
 */
export async function getCampPrasadamLogsAction(campId: string) {
  try {
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === campId && ['prasadam', 'attendance', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Prasadam or Attendance desk permission required for this camp.' };
      }
    }

    // Camp details
    const campRes = await query(`
      SELECT id, title, start_date, end_date, meal_pricing, tracks, venue
      FROM camps
      WHERE id = $1
    `, [campId]);

    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp not found' };
    }
    const camp = campRes.rows[0];

    // Registrations with attendee user AND POC user joins
    const regSql = `
      WITH camp_serials AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY camp_id ORDER BY created_at ASC) AS serial_no
        FROM camp_registrations
      )
      SELECT 
        r.id,
        cs.serial_no,
        r.participant_name,
        r.whatsapp,
        r.email,
        r.camp_track,
        r.first_meal_date,
        r.first_meal_type,
        r.last_meal_date,
        r.last_meal_type,
        r.meals_served,
        r.parent_temple,
        r.voice_name,
        r.poc_name,
        r.poc_contact,
        r.dinner_type,
        r.is_cancelled,
        u.current_center AS user_current_center,
        u.center AS user_center,
        u.other_center AS user_other_center,
        u.current_temple AS user_current_temple,
        u.other_temple AS user_other_temple,
        u.parent_temple AS user_parent_temple,
        poc_u.current_center AS poc_current_center,
        poc_u.center AS poc_center,
        poc_u.other_center AS poc_other_center,
        poc_u.current_temple AS poc_current_temple,
        poc_u.other_temple AS poc_other_temple,
        poc_u.parent_temple AS poc_parent_temple
      FROM camp_registrations r
      JOIN camp_serials cs ON cs.id = r.id
      LEFT JOIN LATERAL (
        SELECT current_center, center, other_center, current_temple, other_temple, parent_temple
        FROM users
        WHERE (
          (r.email IS NOT NULL AND r.email <> '' AND LOWER(email) = LOWER(r.email))
          OR (r.whatsapp IS NOT NULL AND r.whatsapp <> '' AND phone = r.whatsapp)
        )
        LIMIT 1
      ) u ON TRUE
      LEFT JOIN LATERAL (
        SELECT current_center, center, other_center, current_temple, other_temple, parent_temple
        FROM users
        WHERE (
          (r.poc_contact IS NOT NULL AND r.poc_contact <> '' AND phone = r.poc_contact)
        )
        LIMIT 1
      ) poc_u ON TRUE
      WHERE r.camp_id = $1 AND COALESCE(r.is_cancelled, false) = false
      ORDER BY cs.serial_no ASC
    `;
    const regRes = await query(regSql, [campId]);
    const registrations = [...regRes.rows];

    // Include active Guest Passes assigned specifically to this camp
    try {
      await ensureGuestPassesSchema();
      const gpRowsRes = await query(
        `SELECT id, guest_name, valid_from::text AS valid_from, valid_to::text AS valid_to, allowed_meals, meals_served
         FROM camp_guest_passes
         WHERE camp_id = $1 AND is_active = true
         ORDER BY created_at ASC`,
        [campId]
      );
      gpRowsRes.rows.forEach((gp: any) => {
        const allowed: string[] = Array.isArray(gp.allowed_meals) ? gp.allowed_meals : [];
        const hasMilkOnly = allowed.includes('Milk') && !allowed.includes('Dinner');
        registrations.push({
          id: gp.id,
          serial_no: `G-${String(gp.id).slice(0, 4).toUpperCase()}`,
          participant_name: `${gp.guest_name} (Guest)`,
          whatsapp: '',
          email: '',
          camp_track: 'Guest Pass',
          first_meal_date: gp.valid_from,
          first_meal_type: allowed.includes('Breakfast') ? 'Breakfast' : allowed.includes('Lunch') ? 'Lunch' : 'Dinner',
          last_meal_date: gp.valid_to,
          last_meal_type: allowed.includes('Dinner') || allowed.includes('Milk') ? 'Dinner' : allowed.includes('Lunch') ? 'Lunch' : 'Breakfast',
          meals_served: gp.meals_served || {},
          parent_temple: '',
          voice_name: 'Guest Pass',
          poc_name: '',
          poc_contact: '',
          dinner_type: hasMilkOnly ? 'Only Milk' : 'Dinner Meal',
          is_cancelled: false,
        });
      });
    } catch {
      // ignore if table not ready
    }

    // Extra / Guest meals for kitchen
    const extraRes = await query(`
      SELECT meal_date, meal_name, extra_count, COALESCE(extra_served_count, 0) as extra_served_count, notes, added_by_name, updated_at
      FROM camp_kitchen_extra_meals
      WHERE camp_id = $1
    `, [campId]);
    const extrasMap = new Map<string, any>();
    extraRes.rows.forEach((e: any) => {
      const dStr = e.meal_date instanceof Date ? e.meal_date.toISOString().split('T')[0] : String(e.meal_date);
      extrasMap.set(`${dStr}_${e.meal_name}`, e);
      extrasMap.set(`${e.meal_date}_${e.meal_name}`, e);
      const rawD = dStr.split('-').pop() || dStr;
      extrasMap.set(`${rawD}_${e.meal_name}`, e);
    });

    const mealPricing = camp.meal_pricing || [];
    const sortedPricing = sortMealDays(mealPricing, camp.start_date);

    // Build unique schedule dates and kitchen tally
    const kitchenTally: any[] = [];
    const attendeeLogs: any[] = [];
    const devotees: any[] = [];
    const tracksSet = new Set<string>();
    const centersSet = new Set<string>();
    const templesSet = new Set<string>();
    const datesSet = new Set<string>();

    const centerAggMap = new Map<string, { totalDevotees: number; totalTaken: number; totalExpected: number }>();
    const templeAggMap = new Map<string, { totalDevotees: number; totalTaken: number; totalExpected: number }>();

    // Cache matrix for each registration
    const regMatrices = new Map<string, any[]>();
    registrations.forEach((r: any) => {
      const m = buildMealMatrix(
        sortedPricing,
        r.first_meal_date,
        r.first_meal_type,
        r.last_meal_date,
        r.last_meal_type,
        camp.start_date,
        camp.end_date
      );
      regMatrices.set(r.id, m);

      if (r.camp_track) tracksSet.add(r.camp_track);

      // Resolve center and temple with POC fallback
      const { center, temple } = resolveDevoteeCenterAndTemple(r);
      r._resolvedCenter = center;
      r._resolvedTemple = temple;
      centersSet.add(center);
      templesSet.add(temple);

      // Initialize Aggregations
      if (!centerAggMap.has(center)) {
        centerAggMap.set(center, { totalDevotees: 0, totalTaken: 0, totalExpected: 0 });
      }
      centerAggMap.get(center)!.totalDevotees++;

      if (!templeAggMap.has(temple)) {
        templeAggMap.set(temple, { totalDevotees: 0, totalTaken: 0, totalExpected: 0 });
      }
      templeAggMap.get(temple)!.totalDevotees++;
    });

    // 1. Build Kitchen Tally per meal session
    sortedPricing.forEach((day: any) => {
      let dateKey = day.full_date;
      if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        dateKey = parseMealDayToIso(day, camp.start_date) || String(day.date);
      }
      const rawDate = String(day.date);
      const dateLabel = (day.label || rawDate).replace(/\s*-\s*/g, ' ');
      datesSet.add(dateKey);

      (['Breakfast', 'Lunch', 'Dinner', 'Milk'] as const).forEach((mealName) => {
        let scheduledCount = 0;
        let takenCount = 0;

        registrations.forEach((r: any) => {
          const matrix = regMatrices.get(r.id) || [];
          const col = matrix.find((c: any) =>
            c.full_date === dateKey ||
            c.date === rawDate ||
            (c.full_date && dateKey.includes('-') && c.full_date === dateKey)
          );
          if (!col) return;

          const isOnlyMilk = String(r.dinner_type || '').toLowerCase().includes('milk');
          let isEligible = false;
          if (mealName === 'Breakfast') isEligible = col.breakfast;
          else if (mealName === 'Lunch') isEligible = col.lunch;
          else if (mealName === 'Dinner') isEligible = col.dinner && !isOnlyMilk;
          else if (mealName === 'Milk') isEligible = col.dinner && isOnlyMilk;

          if (isEligible) {
            scheduledCount++;
            const mealKey = `${dateKey}_${mealName}`;
            const altKey = `${rawDate}_${mealName}`;
            const servedTime = r.meals_served?.[mealKey] || r.meals_served?.[altKey];
            if (servedTime) {
              takenCount++;
            }

            // Flat log for Excel export and granular tracking
            attendeeLogs.push({
              regId: r.id,
              token: r.serial_no,
              name: r.participant_name,
              phone: r.whatsapp || r.poc_contact || '',
              track: r.camp_track || 'General Track',
              center: r._resolvedCenter,
              temple: r._resolvedTemple,
              date: dateKey,
              rawDate,
              dateLabel,
              meal: mealName,
              status: servedTime ? 'TAKEN' : 'NOT_TAKEN',
              servedAt: servedTime || null,
            });
          }
        });

        const extraKey = `${dateKey}_${mealName}`;
        const altExtraKey = `${rawDate}_${mealName}`;
        const extraRec = extrasMap.get(extraKey) || extrasMap.get(altExtraKey);
        const extraCount = Number(extraRec?.extra_count) || 0;
        const extraServedCount = Number(extraRec?.extra_served_count) || 0;

        kitchenTally.push({
          date: dateKey,
          rawDate,
          dateLabel,
          meal: mealName,
          scheduledCount,
          takenCount,
          notTakenCount: Math.max(0, scheduledCount - takenCount),
          extraCount,
          extraServedCount,
          totalHonored: takenCount + extraServedCount,
          totalKitchenTarget: scheduledCount + extraCount,
          totalServedSoFar: takenCount + extraServedCount,
          notes: extraRec?.notes || '',
          updatedAt: extraRec?.updated_at || null,
          addedBy: extraRec?.added_by_name || null,
        });
      });
    });

    // 2. Build Devotee Matrix (1 row per devotee with BF / LN / DN columns per day)
    registrations.forEach((r: any) => {
      const mealsServedMap = r.meals_served || {};
      let devEligible = 0;
      let devTaken = 0;

      const dateMatrix = sortedPricing.map((day: any) => {
        let dateKey = day.full_date;
        if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
          dateKey = parseMealDayToIso(day, camp.start_date) || String(day.date);
        }
        const rawDate = String(day.date);
        const dateLabel = (day.label || rawDate).replace(/\s*-\s*/g, ' ');

        const matrix = regMatrices.get(r.id) || [];
        const col = matrix.find((c: any) =>
          c.full_date === dateKey ||
          c.date === rawDate ||
          (c.full_date && dateKey.includes('-') && c.full_date === dateKey)
        );

        const isOnlyMilk = String(r.dinner_type || '').toLowerCase().includes('milk');
        const bfEligible = !!col?.breakfast;
        const lnEligible = !!col?.lunch;
        const dnEligible = !!col?.dinner && !isOnlyMilk;
        const mlEligible = !!col?.dinner && isOnlyMilk;

        const bfPunch = mealsServedMap[`${dateKey}_Breakfast`] || mealsServedMap[`${rawDate}_Breakfast`] || null;
        const lnPunch = mealsServedMap[`${dateKey}_Lunch`] || mealsServedMap[`${rawDate}_Lunch`] || null;
        const dnPunch = mealsServedMap[`${dateKey}_Dinner`] || mealsServedMap[`${rawDate}_Dinner`] || null;
        const mlPunch = mealsServedMap[`${dateKey}_Milk`] || mealsServedMap[`${rawDate}_Milk`] || null;

        if (bfEligible) {
          devEligible++;
          if (bfPunch) devTaken++;
        }
        if (lnEligible) {
          devEligible++;
          if (lnPunch) devTaken++;
        }
        if (dnEligible) {
          devEligible++;
          if (dnPunch) devTaken++;
        }
        if (mlEligible) {
          devEligible++;
          if (mlPunch) devTaken++;
        }

        return {
          date: dateKey,
          rawDate,
          dateLabel,
          breakfast: {
            eligible: bfEligible,
            punched: !!bfPunch,
            punchedAt: bfPunch,
          },
          lunch: {
            eligible: lnEligible,
            punched: !!lnPunch,
            punchedAt: lnPunch,
          },
          dinner: {
            eligible: dnEligible,
            punched: !!dnPunch,
            punchedAt: dnPunch,
          },
          milk: {
            eligible: mlEligible,
            punched: !!mlPunch,
            punchedAt: mlPunch,
          }
        };
      });

      // Update Center & Temple Aggregates
      const centerAgg = centerAggMap.get(r._resolvedCenter);
      if (centerAgg) {
        centerAgg.totalExpected += devEligible;
        centerAgg.totalTaken += devTaken;
      }
      const templeAgg = templeAggMap.get(r._resolvedTemple);
      if (templeAgg) {
        templeAgg.totalExpected += devEligible;
        templeAgg.totalTaken += devTaken;
      }

      devotees.push({
        regId: r.id,
        token: r.serial_no,
        name: r.participant_name,
        phone: r.whatsapp || r.poc_contact || '',
        track: r.camp_track || 'General Track',
        center: r._resolvedCenter,
        temple: r._resolvedTemple,
        pocName: r.poc_name,
        pocContact: r.poc_contact,
        dinnerType: r.dinner_type || 'Dinner Meal',
        firstMeal: `${r.first_meal_date} (${r.first_meal_type})`,
        lastMeal: `${r.last_meal_date} (${r.last_meal_type})`,
        eligibleCount: devEligible,
        takenCount: devTaken,
        dateMatrix,
      });
    });

    const totalScheduled = kitchenTally.reduce((sum, k) => sum + k.scheduledCount, 0);
    const totalTaken = kitchenTally.reduce((sum, k) => sum + k.takenCount, 0);
    const totalExtraGuests = kitchenTally.reduce((sum, k) => sum + k.extraCount, 0);
    const totalExtraServed = kitchenTally.reduce((sum, k) => sum + (k.extraServedCount || 0), 0);
    const totalPlatesHonored = totalTaken + totalExtraServed;

    const centerSummary = Array.from(centerAggMap.entries()).map(([center, val]) => ({
      center,
      ...val,
      clearancePercent: val.totalExpected > 0 ? Math.round((val.totalTaken / val.totalExpected) * 100) : 0,
    })).sort((a, b) => b.totalDevotees - a.totalDevotees);

    const templeSummary = Array.from(templeAggMap.entries()).map(([temple, val]) => ({
      temple,
      ...val,
      clearancePercent: val.totalExpected > 0 ? Math.round((val.totalTaken / val.totalExpected) * 100) : 0,
    })).sort((a, b) => b.totalDevotees - a.totalDevotees);

    return {
      success: true,
      camp: {
        id: camp.id,
        title: camp.title,
        venue: camp.venue,
        startDate: camp.start_date,
        endDate: camp.end_date,
      },
      stats: {
        totalScheduled,
        totalTaken,
        totalPending: Math.max(0, totalScheduled - totalTaken),
        totalExtraGuests,
        totalExtraServed,
        totalPlatesHonored,
        totalKitchenTarget: totalScheduled + totalExtraGuests,
        clearancePercent: totalScheduled > 0 ? Math.round((totalTaken / totalScheduled) * 100) : 0,
      },
      kitchenTally,
      attendeeLogs,
      devotees,
      centerSummary,
      templeSummary,
      filterOptions: {
        dates: Array.from(datesSet).map((d) => {
          const m = sortedPricing.find((p: any) => p.full_date === d || String(p.date) === d);
          return { date: d, label: m?.label || d };
        }),
        tracks: Array.from(tracksSet).sort(),
        centers: Array.from(centersSet).sort(),
        temples: Array.from(templesSet).sort(),
      },
    };
  } catch (error: any) {
    console.error('getCampPrasadamLogsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * 2. Save Extra / Guest Meals for Kitchen Headcount Tally
 */
export async function saveCampKitchenExtraMealsAction(data: {
  campId: string;
  mealDate: string;
  mealName: string;
  extraCount: number;
  extraServedCount?: number;
  notes?: string;
}) {
  try {
    const { user, isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();
    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === data.campId && ['prasadam', 'attendance', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Kitchen & Prasadam desk permission required for this camp.' };
      }
    }
    let adminName = (user as any)?.name || user?.user_metadata?.name || 'Camp Admin';
    if (user?.id) {
      try {
        const uRes = await query('SELECT name FROM users WHERE id = $1', [user.id]);
        if (uRes.rows[0]?.name) {
          adminName = uRes.rows[0].name;
        }
      } catch (e) {
        // fallback to adminName
      }
    }

    if (data.extraServedCount !== undefined) {
      await query(`
        INSERT INTO camp_kitchen_extra_meals (
          camp_id, meal_date, meal_name, extra_count, extra_served_count, notes, added_by_name, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
        ON CONFLICT (camp_id, meal_date, meal_name)
        DO UPDATE SET
          extra_count = EXCLUDED.extra_count,
          extra_served_count = EXCLUDED.extra_served_count,
          notes = EXCLUDED.notes,
          added_by_name = EXCLUDED.added_by_name,
          updated_at = NOW()
      `, [
        data.campId,
        data.mealDate,
        data.mealName,
        Math.max(0, Number(data.extraCount) || 0),
        Math.max(0, Number(data.extraServedCount) || 0),
        data.notes || '',
        adminName,
      ]);
    } else {
      await query(`
        INSERT INTO camp_kitchen_extra_meals (
          camp_id, meal_date, meal_name, extra_count, notes, added_by_name, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, NOW())
        ON CONFLICT (camp_id, meal_date, meal_name)
        DO UPDATE SET
          extra_count = EXCLUDED.extra_count,
          notes = EXCLUDED.notes,
          added_by_name = EXCLUDED.added_by_name,
          updated_at = NOW()
      `, [
        data.campId,
        data.mealDate,
        data.mealName,
        Math.max(0, Number(data.extraCount) || 0),
        data.notes || '',
        adminName,
      ]);
    }

    revalidatePath(`/dashboard/admin/camps/${data.campId}/registrations`);
    revalidatePath(`/dashboard/admin/camps`);
    return { success: true };
  } catch (err: any) {
    console.error('saveCampKitchenExtraMealsAction error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 2b. Record Extra Guest Meals Served Directly from Scanner (Without QR)
 */
export async function recordExtraGuestMealPunchAction(data: {
  campId: string;
  mealDate: string;
  mealName: string;
  increment?: number;
  setExactCount?: number;
  notes?: string;
}) {
  try {
    const { user, isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();
    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === data.campId && ['scan_pass', 'prasadam', 'attendance', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Pass Scanner or Kitchen & Prasadam desk permission required for this camp.' };
      }
    }
    let adminName = (user as any)?.name || user?.user_metadata?.name || 'Gate Scanner Desk';
    if (user?.id) {
      try {
        const uRes = await query('SELECT name FROM users WHERE id = $1', [user.id]);
        if (uRes.rows[0]?.name) {
          adminName = uRes.rows[0].name;
        }
      } catch (e) { }
    }

    const increment = Number(data.increment) || 0;
    let extraServedCount = 0;
    let extraCount = 0;

    if (data.setExactCount !== undefined) {
      const exactVal = Math.max(0, Number(data.setExactCount) || 0);
      const res = await query(`
        INSERT INTO camp_kitchen_extra_meals (
          camp_id, meal_date, meal_name, extra_count, extra_served_count, notes, added_by_name, updated_at
        ) VALUES (
          $1, $2, $3, 0, $4, $5, $6, NOW()
        )
        ON CONFLICT (camp_id, meal_date, meal_name)
        DO UPDATE SET
          extra_served_count = $4,
          notes = CASE WHEN $5 <> '' THEN $5 ELSE camp_kitchen_extra_meals.notes END,
          updated_at = NOW()
        RETURNING extra_count, extra_served_count
      `, [
        data.campId,
        data.mealDate,
        data.mealName,
        exactVal,
        data.notes || '',
        adminName
      ]);
      extraServedCount = Number(res.rows[0]?.extra_served_count) || exactVal;
      extraCount = Number(res.rows[0]?.extra_count) || 0;
    } else {
      const res = await query(`
        INSERT INTO camp_kitchen_extra_meals (
          camp_id, meal_date, meal_name, extra_count, extra_served_count, notes, added_by_name, updated_at
        ) VALUES (
          $1, $2, $3, 0, GREATEST(0, $4::int), $5, $6, NOW()
        )
        ON CONFLICT (camp_id, meal_date, meal_name)
        DO UPDATE SET
          extra_served_count = GREATEST(0, camp_kitchen_extra_meals.extra_served_count + $4::int),
          notes = CASE WHEN $5 <> '' THEN $5 ELSE camp_kitchen_extra_meals.notes END,
          updated_at = NOW()
        RETURNING extra_count, extra_served_count
      `, [
        data.campId,
        data.mealDate,
        data.mealName,
        increment,
        data.notes || '',
        adminName
      ]);
      extraServedCount = Number(res.rows[0]?.extra_served_count) || 0;
      extraCount = Number(res.rows[0]?.extra_count) || 0;
    }

    // Calculate total devotees punched for this session
    const mealKey = `${data.mealDate}_${data.mealName}`;
    let altMealKey = mealKey;
    if (data.mealDate.includes('-')) {
      try {
        const [y, m, d] = data.mealDate.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        altMealKey = `${dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}_${data.mealName}`;
      } catch { }
    }
    const rawMealKey = `${data.mealDate.split('-').slice(1).join('-')}_${data.mealName}`;

    const countSql = `
      SELECT COUNT(*)::int AS count 
      FROM camp_registrations 
      WHERE camp_id = $1 
        AND COALESCE(is_cancelled, false) = false
        AND (
          (meals_served->$2) IS NOT NULL OR 
          (meals_served->$3) IS NOT NULL OR 
          (meals_served->$4) IS NOT NULL
        )
    `;
    const countRes = await query(countSql, [data.campId, mealKey, altMealKey, rawMealKey]);
    const devoteeServedCount = countRes.rows[0]?.count || 0;

    revalidatePath(`/dashboard/admin/camps/${data.campId}/registrations`);
    revalidatePath(`/dashboard/admin/camps`);

    return {
      success: true,
      extraServedCount,
      extraCount,
      devoteeServedCount,
      totalServedCount: devoteeServedCount + extraServedCount,
      message: increment > 0
        ? `Added +${increment} Extra Guest Plate(s) without QR.`
        : increment < 0
          ? `Reverted 1 Extra Guest Plate.`
          : `Updated Extra Guest count to ${extraServedCount}.`
    };
  } catch (err: any) {
    console.error('recordExtraGuestMealPunchAction error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 2c. Get Live Session Meal Stats for Scanner Desk
 */
export async function getSessionMealStatsAction(data: {
  campId: string;
  mealDate: string;
  mealName: string;
}) {
  try {
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();
    if (!data.campId || !data.mealDate || !data.mealName) {
      return { success: false, error: 'Missing parameters' };
    }
    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === data.campId && ['prasadam', 'attendance', 'scan_pass', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Prasadam desk permission required for this camp.' };
      }
    }

    const extraRes = await query(`
      SELECT extra_count, COALESCE(extra_served_count, 0) as extra_served_count, notes
      FROM camp_kitchen_extra_meals
      WHERE camp_id = $1 AND meal_date = $2 AND meal_name = $3
      LIMIT 1
    `, [data.campId, data.mealDate, data.mealName]);
    const extraRec = extraRes.rows[0];
    const extraServedCount = Number(extraRec?.extra_served_count) || 0;
    const extraCount = Number(extraRec?.extra_count) || 0;

    const mealKey = `${data.mealDate}_${data.mealName}`;
    let altMealKey = mealKey;
    if (data.mealDate.includes('-')) {
      try {
        const [y, m, d] = data.mealDate.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        altMealKey = `${dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}_${data.mealName}`;
      } catch { }
    }
    const rawMealKey = `${data.mealDate.split('-').slice(1).join('-')}_${data.mealName}`;

    const countSql = `
      SELECT COUNT(*)::int AS count 
      FROM camp_registrations 
      WHERE camp_id = $1 
        AND COALESCE(is_cancelled, false) = false
        AND (
          (meals_served->$2) IS NOT NULL OR 
          (meals_served->$3) IS NOT NULL OR 
          (meals_served->$4) IS NOT NULL
        )
    `;
    const countRes = await query(countSql, [data.campId, mealKey, altMealKey, rawMealKey]);
    const regServedCount = countRes.rows[0]?.count || 0;

    let guestPassServedCount = 0;
    try {
      await ensureGuestPassesSchema();
      const gpCountRes = await query(
        `SELECT COUNT(*)::int AS count
         FROM camp_guest_passes
         WHERE (meals_served->$1) IS NOT NULL
           AND (meals_served->$1->>'camp_id') = $2`,
        [mealKey, data.campId]
      );
      guestPassServedCount = gpCountRes.rows[0]?.count || 0;
    } catch {
      // ignore if table not ready
    }

    const devoteeServedCount = regServedCount + guestPassServedCount;

    return {
      success: true,
      devoteeServedCount,
      extraServedCount,
      extraCount,
      totalServedCount: devoteeServedCount + extraServedCount,
      notes: extraRec?.notes || ''
    };
  } catch (err: any) {
    console.error('getSessionMealStatsAction error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 3. Quick Manual Toggle Punch / Unpunch for a Devotee
 */
export async function toggleManualDevoteeMealPunchAction(
  regId: string,
  mealDate: string,
  mealName: string,
  shouldPunch: boolean
) {
  try {
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    const regRes = await query(`SELECT id, camp_id, meals_served FROM camp_registrations WHERE id = $1`, [regId]);
    if (regRes.rows.length === 0) return { success: false, error: 'Registration not found' };

    const reg = regRes.rows[0];
    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(a => a.camp_id === reg.camp_id && ['prasadam', 'attendance', 'both'].includes(a.permission_type));
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Prasadam or Attendance desk permission required for this camp.' };
      }
    }
    const mealsServed = { ...(reg.meals_served || {}) };
    const key = `${mealDate}_${mealName}`;

    if (shouldPunch) {
      mealsServed[key] = new Date().toISOString();
    } else {
      delete mealsServed[key];
    }

    await query(
      `UPDATE camp_registrations SET meals_served = $1, updated_at = NOW() WHERE id = $2`,
      [JSON.stringify(mealsServed), regId]
    );

    revalidatePath(`/dashboard/admin/camps/${reg.camp_id}/registrations`);
    return { success: true, mealsServed };
  } catch (error: any) {
    console.error('toggleManualDevoteeMealPunchAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * 4. Super Admin Global Prasadam Audit across ALL camps
 */
export async function getGlobalPrasadamAuditAction() {
  try {
    await verifyAdminAuth();

    // Fetch all camps
    const campsRes = await query(`
      SELECT id, title, start_date, end_date, meal_pricing, tracks, venue, status
      FROM camps
      ORDER BY created_at DESC
    `);
    const camps = campsRes.rows;

    // Fetch all kitchen extra meals across camps
    const extraRes = await query(`
      SELECT camp_id, meal_date, meal_name, extra_count, COALESCE(extra_served_count, 0) as extra_served_count, notes, added_by_name, updated_at
      FROM camp_kitchen_extra_meals
    `);
    const allExtras = extraRes.rows;
    const extrasMap = new Map<string, any>();
    allExtras.forEach((e: any) => {
      const dStr = e.meal_date instanceof Date ? e.meal_date.toISOString().split('T')[0] : String(e.meal_date);
      extrasMap.set(`${e.camp_id}_${dStr}_${e.meal_name}`, e);
      extrasMap.set(`${e.camp_id}_${e.meal_date}_${e.meal_name}`, e);
      const rawD = dStr.split('-').pop() || dStr;
      extrasMap.set(`${e.camp_id}_${rawD}_${e.meal_name}`, e);
    });

    // Fetch all active registrations with attendee and POC user details
    const regSql = `
      WITH camp_serials AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY camp_id ORDER BY created_at ASC) AS serial_no
        FROM camp_registrations
      )
      SELECT 
        r.id,
        r.camp_id,
        cs.serial_no,
        r.participant_name,
        r.whatsapp,
        r.email,
        r.camp_track,
        r.first_meal_date,
        r.first_meal_type,
        r.last_meal_date,
        r.last_meal_type,
        r.meals_served,
        r.parent_temple,
        r.voice_name,
        r.poc_name,
        r.poc_contact,
        r.dinner_type,
        c.title AS camp_title,
        u.current_center AS user_current_center,
        u.center AS user_center,
        u.other_center AS user_other_center,
        u.current_temple AS user_current_temple,
        u.other_temple AS user_other_temple,
        u.parent_temple AS user_parent_temple,
        poc_u.current_center AS poc_current_center,
        poc_u.center AS poc_center,
        poc_u.other_center AS poc_other_center,
        poc_u.current_temple AS poc_current_temple,
        poc_u.other_temple AS poc_other_temple,
        poc_u.parent_temple AS poc_parent_temple
      FROM camp_registrations r
      JOIN camp_serials cs ON cs.id = r.id
      JOIN camps c ON c.id = r.camp_id
      LEFT JOIN LATERAL (
        SELECT current_center, center, other_center, current_temple, other_temple, parent_temple
        FROM users
        WHERE (
          (r.email IS NOT NULL AND r.email <> '' AND LOWER(email) = LOWER(r.email))
          OR (r.whatsapp IS NOT NULL AND r.whatsapp <> '' AND phone = r.whatsapp)
        )
        LIMIT 1
      ) u ON TRUE
      LEFT JOIN LATERAL (
        SELECT current_center, center, other_center, current_temple, other_temple, parent_temple
        FROM users
        WHERE (
          (r.poc_contact IS NOT NULL AND r.poc_contact <> '' AND phone = r.poc_contact)
        )
        LIMIT 1
      ) poc_u ON TRUE
      WHERE COALESCE(r.is_cancelled, false) = false
      ORDER BY c.created_at DESC, cs.serial_no ASC
    `;
    const regRes = await query(regSql);
    const registrations = regRes.rows;

    const campSummaries: any[] = [];
    const allAttendeeLogs: any[] = [];
    const allDevotees: any[] = [];
    const globalKitchenTally: any[] = [];
    const campsList = camps.map((c: any) => ({ id: c.id, title: c.title, status: c.status }));
    const tracksSet = new Set<string>();
    const centersSet = new Set<string>();
    const templesSet = new Set<string>();
    const datesSet = new Set<string>();

    const centerAggMap = new Map<string, { totalDevotees: number; totalTaken: number; totalExpected: number }>();
    const templeAggMap = new Map<string, { totalDevotees: number; totalTaken: number; totalExpected: number }>();

    let totalGlobalScheduled = 0;
    let totalGlobalTaken = 0;
    let totalGlobalExtras = 0;
    let totalGlobalExtraServed = 0;

    camps.forEach((camp: any) => {
      const campRegs = registrations.filter((r: any) => r.camp_id === camp.id);
      const mealPricing = camp.meal_pricing || [];
      const sortedPricing = sortMealDays(mealPricing, camp.start_date);

      let campScheduled = 0;
      let campTaken = 0;
      let campExtras = 0;
      let campExtraServed = 0;

      // Cache matrix for each registration in this camp
      const regMatrices = new Map<string, any[]>();
      campRegs.forEach((r: any) => {
        const m = buildMealMatrix(
          sortedPricing,
          r.first_meal_date,
          r.first_meal_type,
          r.last_meal_date,
          r.last_meal_type,
          camp.start_date,
          camp.end_date
        );
        regMatrices.set(r.id, m);

        if (r.camp_track) tracksSet.add(r.camp_track);
        const { center, temple } = resolveDevoteeCenterAndTemple(r);
        r._resolvedCenter = center;
        r._resolvedTemple = temple;
        centersSet.add(center);
        templesSet.add(temple);

        if (!centerAggMap.has(center)) {
          centerAggMap.set(center, { totalDevotees: 0, totalTaken: 0, totalExpected: 0 });
        }
        centerAggMap.get(center)!.totalDevotees++;

        if (!templeAggMap.has(temple)) {
          templeAggMap.set(temple, { totalDevotees: 0, totalTaken: 0, totalExpected: 0 });
        }
        templeAggMap.get(temple)!.totalDevotees++;
      });

      sortedPricing.forEach((day: any) => {
        let dateKey = day.full_date;
        if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
          dateKey = parseMealDayToIso(day, camp.start_date) || String(day.date);
        }
        const rawDate = String(day.date);
        const dateLabel = (day.label || rawDate).replace(/\s*-\s*/g, ' ');
        datesSet.add(dateKey);

        (['Breakfast', 'Lunch', 'Dinner', 'Milk'] as const).forEach((mealName) => {
          let scheduledCount = 0;
          let takenCount = 0;

          campRegs.forEach((r: any) => {
            const matrix = regMatrices.get(r.id) || [];
            const col = matrix.find((c: any) =>
              c.full_date === dateKey ||
              c.date === rawDate ||
              (c.full_date && dateKey.includes('-') && c.full_date === dateKey)
            );
            if (!col) return;

            const isOnlyMilk = String(r.dinner_type || '').toLowerCase().includes('milk');
            let isEligible = false;
            if (mealName === 'Breakfast') isEligible = col.breakfast;
            else if (mealName === 'Lunch') isEligible = col.lunch;
            else if (mealName === 'Dinner') isEligible = col.dinner && !isOnlyMilk;
            else if (mealName === 'Milk') isEligible = col.dinner && isOnlyMilk;

            if (isEligible) {
              scheduledCount++;
              const mealKey = `${dateKey}_${mealName}`;
              const altKey = `${rawDate}_${mealName}`;
              const servedTime = r.meals_served?.[mealKey] || r.meals_served?.[altKey];
              if (servedTime) {
                takenCount++;
              }

              allAttendeeLogs.push({
                campId: camp.id,
                campTitle: camp.title,
                regId: r.id,
                token: r.serial_no,
                name: r.participant_name,
                phone: r.whatsapp || r.poc_contact || '',
                track: r.camp_track || 'General Track',
                center: r._resolvedCenter,
                temple: r._resolvedTemple,
                date: dateKey,
                dateLabel,
                meal: mealName,
                status: servedTime ? 'TAKEN' : 'NOT_TAKEN',
                servedAt: servedTime || null,
              });
            }
          });

          const extraKey = `${camp.id}_${dateKey}_${mealName}`;
          const altExtraKey = `${camp.id}_${rawDate}_${mealName}`;
          const extraRec = extrasMap.get(extraKey) || extrasMap.get(altExtraKey);
          const extraCount = Number(extraRec?.extra_count) || 0;
          const extraServedCount = Number(extraRec?.extra_served_count) || 0;

          campScheduled += scheduledCount;
          campTaken += takenCount;
          campExtras += extraCount;
          campExtraServed += extraServedCount;

          globalKitchenTally.push({
            campId: camp.id,
            campTitle: camp.title,
            date: dateKey,
            rawDate,
            dateLabel,
            meal: mealName,
            scheduledCount,
            takenCount,
            notTakenCount: Math.max(0, scheduledCount - takenCount),
            extraCount,
            extraServedCount,
            totalHonored: takenCount + extraServedCount,
            totalKitchenTarget: scheduledCount + extraCount,
            totalServedSoFar: takenCount + extraServedCount,
            notes: extraRec?.notes || '',
          });
        });
      });

      // Build devotee-level matrix for this camp
      campRegs.forEach((r: any) => {
        const mealsServedMap = r.meals_served || {};
        let devEligible = 0;
        let devTaken = 0;

        const dateMatrix = sortedPricing.map((day: any) => {
          let dateKey = day.full_date;
          if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
            dateKey = parseMealDayToIso(day, camp.start_date) || String(day.date);
          }
          const rawDate = String(day.date);
          const dateLabel = (day.label || rawDate).replace(/\s*-\s*/g, ' ');

          const matrix = regMatrices.get(r.id) || [];
          const col = matrix.find((c: any) =>
            c.full_date === dateKey ||
            c.date === rawDate ||
            (c.full_date && dateKey.includes('-') && c.full_date === dateKey)
          );

          const isOnlyMilk = String(r.dinner_type || '').toLowerCase().includes('milk');
          const bfEligible = !!col?.breakfast;
          const lnEligible = !!col?.lunch;
          const dnEligible = !!col?.dinner && !isOnlyMilk;
          const mlEligible = !!col?.dinner && isOnlyMilk;

          const bfPunch = mealsServedMap[`${dateKey}_Breakfast`] || mealsServedMap[`${rawDate}_Breakfast`] || null;
          const lnPunch = mealsServedMap[`${dateKey}_Lunch`] || mealsServedMap[`${rawDate}_Lunch`] || null;
          const dnPunch = mealsServedMap[`${dateKey}_Dinner`] || mealsServedMap[`${rawDate}_Dinner`] || null;
          const mlPunch = mealsServedMap[`${dateKey}_Milk`] || mealsServedMap[`${rawDate}_Milk`] || null;

          if (bfEligible) {
            devEligible++;
            if (bfPunch) devTaken++;
          }
          if (lnEligible) {
            devEligible++;
            if (lnPunch) devTaken++;
          }
          if (dnEligible) {
            devEligible++;
            if (dnPunch) devTaken++;
          }
          if (mlEligible) {
            devEligible++;
            if (mlPunch) devTaken++;
          }

          return {
            date: dateKey,
            rawDate,
            dateLabel,
            breakfast: { eligible: bfEligible, punched: !!bfPunch, punchedAt: bfPunch },
            lunch: { eligible: lnEligible, punched: !!lnPunch, punchedAt: lnPunch },
            dinner: { eligible: dnEligible, punched: !!dnPunch, punchedAt: dnPunch },
            milk: { eligible: mlEligible, punched: !!mlPunch, punchedAt: mlPunch }
          };
        });

        const centerAgg = centerAggMap.get(r._resolvedCenter);
        if (centerAgg) {
          centerAgg.totalExpected += devEligible;
          centerAgg.totalTaken += devTaken;
        }
        const templeAgg = templeAggMap.get(r._resolvedTemple);
        if (templeAgg) {
          templeAgg.totalExpected += devEligible;
          templeAgg.totalTaken += devTaken;
        }

        allDevotees.push({
          campId: camp.id,
          campTitle: camp.title,
          regId: r.id,
          token: r.serial_no,
          name: r.participant_name,
          phone: r.whatsapp || r.poc_contact || '',
          track: r.camp_track || 'General Track',
          center: r._resolvedCenter,
          temple: r._resolvedTemple,
          pocName: r.poc_name,
          pocContact: r.poc_contact,
          eligibleCount: devEligible,
          takenCount: devTaken,
          dateMatrix,
        });
      });

      totalGlobalScheduled += campScheduled;
      totalGlobalTaken += campTaken;
      totalGlobalExtras += campExtras;
      totalGlobalExtraServed += campExtraServed;

      campSummaries.push({
        id: camp.id,
        title: camp.title,
        status: camp.status,
        attendeesCount: campRegs.length,
        scheduledMeals: campScheduled,
        takenMeals: campTaken,
        extraMeals: campExtras,
        extraServedMeals: campExtraServed,
        totalHonoredMeals: campTaken + campExtraServed,
        clearancePercent: campScheduled > 0 ? Math.round((campTaken / campScheduled) * 100) : 0,
      });
    });

    const centerSummary = Array.from(centerAggMap.entries()).map(([center, val]) => ({
      center,
      ...val,
      clearancePercent: val.totalExpected > 0 ? Math.round((val.totalTaken / val.totalExpected) * 100) : 0,
    })).sort((a, b) => b.totalDevotees - a.totalDevotees);

    const templeSummary = Array.from(templeAggMap.entries()).map(([temple, val]) => ({
      temple,
      ...val,
      clearancePercent: val.totalExpected > 0 ? Math.round((val.totalTaken / val.totalExpected) * 100) : 0,
    })).sort((a, b) => b.totalDevotees - a.totalDevotees);

    return {
      success: true,
      stats: {
        totalGlobalScheduled,
        totalGlobalTaken,
        totalGlobalPending: Math.max(0, totalGlobalScheduled - totalGlobalTaken),
        totalGlobalExtras,
        totalGlobalExtraServed,
        totalGlobalPlatesHonored: totalGlobalTaken + totalGlobalExtraServed,
        overallClearancePercent: totalGlobalScheduled > 0 ? Math.round((totalGlobalTaken / totalGlobalScheduled) * 100) : 0,
      },
      campSummaries,
      globalKitchenTally,
      allAttendeeLogs,
      allDevotees,
      centerSummary,
      templeSummary,
      filterOptions: {
        camps: campsList,
        tracks: Array.from(tracksSet).sort(),
        centers: Array.from(centersSet).sort(),
        temples: Array.from(templesSet).sort(),
        dates: Array.from(datesSet).sort(),
      },
    };
  } catch (error: any) {
    console.error('getGlobalPrasadamAuditAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Fetch existing users/devotees belonging to the caller's center/temple for fast 1-click camp registration.
 * Scoped strictly to managerial roles (roles 8-17 or allowed roles).
 */
export async function getCenterDevoteesForCampRegistrationAction(campId?: string, clientUserId?: string) {
  try {
    const user = await getAuthUserFromCookies();
    const userId = user?.id;
    if (!userId) {
      return { success: false, error: 'Authentication required' };
    }

    const uRes = await query(
      `SELECT id, name, email, phone, role, current_center, center, other_center, current_temple, parent_temple, other_temple, hierarchy, birth_date, ashram
       FROM users WHERE id = $1`,
      [userId]
    );
    if (uRes.rows.length === 0) {
      return { success: false, error: 'User record not found' };
    }

    const caller = uRes.rows[0];
    const role = caller.role;
    const roles = (Array.isArray(role) ? role : [role])
      .map((r: any) => Number(r))
      .filter((r: number) => !isNaN(r));

    // Check camp custom managerial roles if campId is passed
    // Only these roles are permitted:
    // 8 (Super admin), 9 (VP), 10 (President), 11 (MD), 12 (Director), 13 (Central VOICE Manager),
    // 14 (Project Advisor), 15 (Project Manager), 16 (Acting Manager), 17 (OC)
    let allowedManagerialRoles = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
    if (campId) {
      const cRes = await query('SELECT payment_config FROM camps WHERE id = $1', [campId]);
      if (cRes.rows.length > 0 && Array.isArray(cRes.rows[0].payment_config?.allowed_managerial_roles)) {
        allowedManagerialRoles = cRes.rows[0].payment_config.allowed_managerial_roles;
      }
    }

    const isSuperAdmin = roles.includes(8) || (Array.isArray(role) && role.includes('super_admin' as any));
    const isManager = isSuperAdmin || roles.some((r) => allowedManagerialRoles.includes(r));

    if (!isManager) {
      return { success: false, error: 'Access restricted to center managers and administrators' };
    }

    // Strictly fetch allocated centers and temples from database allocation tables
    const managerLoc = await getManagerAssignedLocations(caller.id, roles);
    const uniqueCenterNames = managerLoc.assignedCenterNames || [];
    const uniqueTempleNames = managerLoc.assignedTempleNames || [];
    const directCenterNames = managerLoc.directlyAssignedCenterNames || [];

    // Non-super-admins MUST have assigned centers or temples. If not assigned, return empty list.
    if (!isSuperAdmin && uniqueCenterNames.length === 0 && uniqueTempleNames.length === 0) {
      return {
        success: true,
        centerName: '',
        templeName: '',
        devotees: [],
      };
    }

    let sql = `
      SELECT id, name, email, phone, birth_date, ashram, current_center, center, other_center, current_temple, parent_temple, hierarchy, verification_status, rounds, role, royal_member
      FROM users
      WHERE (COALESCE(name, '') <> '' OR COALESCE(phone, '') <> '' OR COALESCE(email, '') <> '')
    `;
    const params: any[] = [];

    if (!isSuperAdmin) {
      const conditions: string[] = [];

      // If manager has directly assigned centers (e.g. Roles 14-17 like Project Manager),
      // they must ONLY see users belonging to those specific centers!
      if (directCenterNames.length > 0) {
        const lowerCenters = directCenterNames.map(c => c.toLowerCase());
        params.push(lowerCenters);
        const pIdx = params.length;
        conditions.push(`LOWER(current_center) = ANY($${pIdx}) OR LOWER(center) = ANY($${pIdx}) OR LOWER(hierarchy->>'currentCenter') = ANY($${pIdx}) OR LOWER(hierarchy->>'center') = ANY($${pIdx}) OR LOWER(hierarchy->'currentCenter'->>'name') = ANY($${pIdx})`);
      } else {
        // Otherwise, for temple leadership without specific center allocations:
        if (uniqueCenterNames.length > 0) {
          const lowerCenters = uniqueCenterNames.map(c => c.toLowerCase());
          params.push(lowerCenters);
          const pIdx = params.length;
          conditions.push(`LOWER(current_center) = ANY($${pIdx}) OR LOWER(center) = ANY($${pIdx}) OR LOWER(hierarchy->>'currentCenter') = ANY($${pIdx}) OR LOWER(hierarchy->>'center') = ANY($${pIdx}) OR LOWER(hierarchy->'currentCenter'->>'name') = ANY($${pIdx})`);
        }
        if (uniqueTempleNames.length > 0) {
          const lowerTemples = uniqueTempleNames.map(t => t.toLowerCase());
          params.push(lowerTemples);
          const pIdx = params.length;
          conditions.push(`LOWER(current_temple) = ANY($${pIdx}) OR LOWER(parent_temple) = ANY($${pIdx}) OR LOWER(hierarchy->>'currentTemple') = ANY($${pIdx}) OR LOWER(hierarchy->>'parentTemple') = ANY($${pIdx})`);
        }
      }

      if (conditions.length > 0) {
        sql += ` AND (${conditions.join(' OR ')})`;
      } else {
        sql += ` AND 1 = 0`;
      }
    }

    sql += ` ORDER BY name ASC`;

    const res = await query(sql, params);

    // Fetch existing registrations for this camp to identify which tracks each devotee already holds
    const tracksByEmail = new Map<string, string[]>();
    const tracksByPhone = new Map<string, string[]>();
    if (campId) {
      try {
        const regRes = await query(
          `SELECT email, whatsapp, camp_track 
           FROM camp_registrations 
           WHERE camp_id = $1 
             AND is_cancelled IS NOT TRUE 
             AND payment_status != 'failed'`,
          [campId]
        );
        for (const r of regRes.rows) {
          const track = (r.camp_track || '').trim();
          if (!track) continue;
          if (r.email) {
            const em = r.email.trim().toLowerCase();
            const list = tracksByEmail.get(em) || [];
            if (!list.includes(track)) list.push(track);
            tracksByEmail.set(em, list);
          }
          if (r.whatsapp) {
            const ph = String(r.whatsapp).replace(/[^0-9]/g, '').slice(-10);
            if (ph) {
              const list = tracksByPhone.get(ph) || [];
              if (!list.includes(track)) list.push(track);
              tracksByPhone.set(ph, list);
            }
          }
        }
      } catch (regErr) {
        console.warn('Could not query existing camp registrations for track check:', regErr);
      }
    }

    const devotees = res.rows
      .filter((row) => {
        const rArr = Array.isArray(row.role) ? row.role : [row.role];
        return !rArr.some((r: any) => Number(r) === 8 || String(r).toLowerCase() === 'super_admin');
      })
      .map((row) => {
        let calculatedAge = '';
        if (row.birth_date) {
          const bDate = new Date(row.birth_date);
          if (!isNaN(bDate.getTime())) {
            const ageDiff = Date.now() - bDate.getTime();
            const ageDate = new Date(ageDiff);
            calculatedAge = String(Math.abs(ageDate.getUTCFullYear() - 1970));
          }
        }

        let mappedGender = 'Male - Bachelor';
        const hGender = String(row.hierarchy?.gender || '').toLowerCase();
        const isFemale = hGender.startsWith('f') || hGender === 'female';
        const isMarried = (row.ashram && row.ashram.toLowerCase().includes('grihastha')) || hGender.includes('married');
        if (isFemale) {
          mappedGender = isMarried ? 'Female - Married' : 'Female - Unmarried';
        } else {
          mappedGender = isMarried ? 'Male - Married' : 'Male - Bachelor';
        }

        const counselor = row.hierarchy?.brahmachariCounselor || row.hierarchy?.grihasthaCounselor || row.hierarchy?.counselor || '';
        const center = row.current_center || row.center || row.other_center || row.hierarchy?.currentCenter || row.hierarchy?.center || '';
        const temple = row.current_temple || row.parent_temple || row.hierarchy?.currentTemple || row.hierarchy?.parentTemple || '';
        const isPending = row.verification_status === 'pending';

        const devEmail = (row.email || '').trim().toLowerCase();
        const devPhone = String(row.phone || '').replace(/[^0-9]/g, '').slice(-10);
        const registeredTracks = Array.from(new Set([
          ...(tracksByEmail.get(devEmail) || []),
          ...(devPhone ? tracksByPhone.get(devPhone) || [] : [])
        ]));

        const isRoyal = Boolean(
          row.royal_member === 'yes' ||
          row.royal_member === true ||
          row.hierarchy?.royalMember === 'yes' ||
          row.hierarchy?.royalMember === true ||
          row.hierarchy?.royal_member === 'yes' ||
          row.hierarchy?.royal_member === true
        );

        return {
          id: row.id,
          name: isPending ? `${row.name || ''} (Pending Approval)` : (row.name || ''),
          email: row.email || '',
          phone: row.phone || '',
          gender: mappedGender,
          age: calculatedAge,
          counselor,
          center,
          temple,
          rounds: row.rounds !== undefined && row.rounds !== null ? row.rounds : (row.hierarchy?.rounds || ''),
          role: row.role,
          royalMember: isRoyal,
          isPending,
          registeredTracks,
        };
      });

    const displayCenterName = directCenterNames.length > 0
      ? directCenterNames.join(', ')
      : (uniqueCenterNames.join(', ') || uniqueTempleNames.join(', '));

    return {
      success: true,
      centerName: displayCenterName,
      templeName: uniqueTempleNames.join(', '),
      devotees,
    };
  } catch (error: any) {
    console.error('getCenterDevoteesForCampRegistrationAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin Emergency: Update any detail of an attendee's camp registration.
 * Allows editing participant info, arrival/departure prasadam dates, meal types,
 * accommodation, fees, payment status, counselor, center, and registration date.
 * Strictly restricted to Super Admin.
 */
export async function superAdminUpdateCampRegistrationAction(
  registrationId: string,
  data: {
    participant_name?: string;
    whatsapp?: string;
    email?: string;
    gender?: string;
    age?: number | string | null;
    married_since_year?: number | string | null;
    voice_name?: string;
    parent_temple?: string;
    counselor_name?: string;
    poc_name?: string;
    poc_contact?: string;
    camp_track?: string;
    participant_type?: string;
    first_meal_date?: string;
    first_meal_type?: string;
    last_meal_date?: string;
    last_meal_type?: string;
    dinner_type?: string;
    accommodation?: string;
    total_cost?: number;
    meal_cost?: number;
    acc_cost?: number;
    late_fee?: number;
    discount_amount?: number;
    coupon_code?: string;
    payment_method?: string;
    payment_status?: string;
    transaction_ref?: string;
    payment_id?: string;
    checked_in?: boolean;
    checked_in_at?: string | null;
    created_at?: string;
  }
) {
  try {
    const { user, isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      throw new Error('Forbidden: Only Super Admin can edit camp registrations in emergency mode.');
    }

    if (!registrationId) {
      throw new Error('Registration ID is required.');
    }

    // Fetch existing record first
    const existingRes = await query('SELECT * FROM camp_registrations WHERE id = $1', [registrationId]);
    if (existingRes.rows.length === 0) {
      throw new Error('Registration record not found.');
    }
    const current = existingRes.rows[0];

    const updatedFields: string[] = [];
    const params: any[] = [];
    let pIdx = 1;

    const addField = (col: string, val: any) => {
      if (val !== undefined) {
        updatedFields.push(`${col} = $${pIdx++}`);
        params.push(val);
      }
    };

    if (data.participant_name !== undefined) addField('participant_name', data.participant_name.trim());
    if (data.whatsapp !== undefined) addField('whatsapp', data.whatsapp.trim());
    if (data.email !== undefined) addField('email', data.email.trim());
    if (data.gender !== undefined) addField('gender', data.gender.trim());
    if (data.age !== undefined) addField('age', data.age ? Number(data.age) : null);
    if (data.married_since_year !== undefined) addField('married_since_year', data.married_since_year ? Number(data.married_since_year) : null);
    if (data.voice_name !== undefined) addField('voice_name', data.voice_name.trim());
    if (data.parent_temple !== undefined) addField('parent_temple', data.parent_temple.trim());
    if (data.counselor_name !== undefined) addField('counselor_name', data.counselor_name.trim());
    if (data.poc_name !== undefined) addField('poc_name', data.poc_name.trim());
    if (data.poc_contact !== undefined) addField('poc_contact', data.poc_contact.trim());
    if (data.camp_track !== undefined) addField('camp_track', data.camp_track.trim());
    if (data.participant_type !== undefined) addField('participant_type', data.participant_type.trim());
    if (data.first_meal_date !== undefined) addField('first_meal_date', data.first_meal_date.trim());
    if (data.first_meal_type !== undefined) addField('first_meal_type', data.first_meal_type.trim());
    if (data.last_meal_date !== undefined) addField('last_meal_date', data.last_meal_date.trim());
    if (data.last_meal_type !== undefined) addField('last_meal_type', data.last_meal_type.trim());
    if (data.dinner_type !== undefined) addField('dinner_type', data.dinner_type.trim());
    if (data.accommodation !== undefined) addField('accommodation', data.accommodation.trim());
    if (data.total_cost !== undefined) addField('total_cost', Number(data.total_cost) || 0);
    if (data.meal_cost !== undefined) addField('meal_cost', Number(data.meal_cost) || 0);
    if (data.acc_cost !== undefined) addField('acc_cost', Number(data.acc_cost) || 0);
    if (data.late_fee !== undefined) addField('late_fee', Number(data.late_fee) || 0);
    if (data.discount_amount !== undefined) addField('discount_amount', Number(data.discount_amount) || 0);
    if (data.coupon_code !== undefined) addField('coupon_code', data.coupon_code ? data.coupon_code.trim() : null);
    if (data.payment_method !== undefined) addField('payment_method', data.payment_method.trim());
    if (data.payment_status !== undefined) addField('payment_status', data.payment_status.trim());
    if (data.transaction_ref !== undefined) addField('transaction_ref', data.transaction_ref ? data.transaction_ref.trim() : null);
    if (data.payment_id !== undefined) addField('payment_id', data.payment_id ? data.payment_id.trim() : null);
    if (data.checked_in !== undefined) addField('checked_in', Boolean(data.checked_in));
    if (data.checked_in_at !== undefined) addField('checked_in_at', data.checked_in_at ? new Date(data.checked_in_at) : null);
    if (data.created_at !== undefined && data.created_at) addField('created_at', new Date(data.created_at));

    updatedFields.push(`updated_at = NOW()`);

    params.push(registrationId);
    const sql = `
      UPDATE camp_registrations
      SET ${updatedFields.join(', ')}
      WHERE id = $${pIdx}
      RETURNING *
    `;

    const res = await query(sql, params);
    const updated = res.rows[0];

    // Revalidate relevant paths
    revalidatePath(`/dashboard/admin/camps/${current.camp_id}/registrations`);
    revalidatePath('/dashboard/camp');
    revalidatePath('/camps/verify-pass');

    return { success: true, registration: updated as CampRegistration };
  } catch (error: any) {
    console.error('superAdminUpdateCampRegistrationAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Secure Server-side Promo Code Validator:
 * Validates a single submitted coupon code without leaking the entire list of
 * admin promo codes, VIP vouchers, or 100% discount codes to the client browser.
 */
export async function validateCampCouponAction(campId: string, couponCode: string) {
  try {
    if (!campId || !couponCode || !couponCode.trim()) {
      return { success: false, error: 'Please enter a valid coupon code.' };
    }

    const cleanCode = couponCode.trim().toUpperCase();
    const campRes = await query('SELECT special_waivers FROM camps WHERE id = $1', [campId]);
    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp event not found.' };
    }

    const coupons: any[] = campRes.rows[0].special_waivers?.coupons || [];
    const matched = coupons.find(c => String(c.code).trim().toUpperCase() === cleanCode);

    if (!matched) {
      return { success: false, error: `Promo code "${cleanCode}" is invalid or expired.` };
    }

    if (matched.max_uses && (Number(matched.used_count) || 0) >= matched.max_uses) {
      return { success: false, error: `Promo code "${cleanCode}" has reached its maximum usage limit.` };
    }

    return {
      success: true,
      coupon: {
        code: matched.code,
        discount_type: matched.discount_type,
        discount_value: Number(matched.discount_value),
        label: matched.label || `${matched.discount_value}${matched.discount_type === 'PERCENT' ? '%' : '₹'} Off`
      }
    };
  } catch (error: any) {
    console.error('validateCampCouponAction error:', error);
    return { success: false, error: error.message || 'Failed to validate promo code.' };
  }
}









/**
 * Check Accommodation Capacity & Batch Limits for a Camp
 * Counts only active non-Brahmachari CV Floor bookings.
 */
export async function getCampAccommodationCapacityStatusAction(campIdOrSlug: string, includeAdminCounts: boolean = false) {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(campIdOrSlug.trim());
    const campSql = isUuid
      ?'SELECT id, title, slug, start_date, end_date, meal_pricing, accommodation_pricing FROM camps WHERE id = $1'
      : 'SELECT id, title, slug, start_date, end_date, meal_pricing, accommodation_pricing FROM camps WHERE slug = $1';

    const campRes = await query(campSql, [campIdOrSlug.trim()]);
    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp retreat not found.' };
    }

    const camp = campRes.rows[0];
    const accPricing = camp.accommodation_pricing || {};
    const globalCap = Number(accPricing.cv_floor_capacity) || 0;
    const batches: any[] = Array.isArray(accPricing.batch_capacities) ? accPricing.batch_capacities : [];
    const recommendedHotels: any[] = Array.isArray(accPricing.recommended_hotels) ? accPricing.recommended_hotels : [];

    // Fetch active non-Brahmachari, non-waiting-list registrations with CV Floor accommodation
    const regSql = `
      SELECT id, first_meal_date, last_meal_date, participant_type, camp_track
      FROM camp_registrations
      WHERE camp_id = $1
        AND COALESCE(is_cancelled, false) = false
        AND COALESCE(is_waiting_list, false) = false
        AND payment_status NOT IN ('rejected', 'failed')
        AND (LOWER(accommodation) = 'yes' OR LOWER(accommodation) LIKE '%cv%')
        AND (participant_type IS NULL OR LOWER(participant_type) NOT LIKE '%brahmachari%');
    `;
    const regRes = await query(regSql, [camp.id]);
    const cvBookings = regRes.rows;
    const totalCvCount = cvBookings.length;

    const campDates = buildCampDates(camp);
    const normalizeDateStr = (s: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');

    const evaluatedBatches = batches.map((b) => {
      const bCap = Number(b.capacity) || 0;
      const bStartIdx = matchCampDateToIndex(campDates, b.start_date);
      const bEndIdx = matchCampDateToIndex(campDates, b.end_date);

      let matchCount = 0;

          if (bStartIdx >= 0 && bEndIdx >= 0 && campDates.length > 0) {
            // Peak Single-Night CV Floor occupancy within [bStartIdx..bEndIdx]
            for (let dayIdx = bStartIdx; dayIdx <= bEndIdx; dayIdx++) {
              let onDay = 0;
              for (const reg of cvBookings) {
                const rStart = matchCampDateToIndex(campDates, reg.first_meal_date);
                const rEnd = matchCampDateToIndex(campDates, reg.last_meal_date);
                const vStart = rStart >= 0 ? rStart : 0;
                const vEnd = rEnd >= 0 ? rEnd : campDates.length - 1;
                if (dayIdx >= vStart && dayIdx <= vEnd) {
                  onDay++;
                }
              }
              if (onDay > matchCount) {
                matchCount = onDay;
              }
            }
          } else {
            const bStartNorm = normalizeDateStr(b.start_date);
            const bEndNorm = normalizeDateStr(b.end_date);
            for (const reg of cvBookings) {
              const rStart = normalizeDateStr(reg.first_meal_date);
              const rEnd = normalizeDateStr(reg.last_meal_date);
              if (
                (bStartNorm && (rStart.includes(bStartNorm) || bStartNorm.includes(rStart))) ||
                (bEndNorm && (rEnd.includes(bEndNorm) || bEndNorm.includes(rEnd))) ||
                (!bStartNorm && !bEndNorm)
              ) {
                matchCount++;
              }
            }
          }

          const isFull = bCap > 0 && matchCount >= bCap;

          return {
            id: b.id || `${b.start_date}_${b.end_date}`,
            name: b.name || 'Camp Batch',
            start_date: b.start_date,
            end_date: b.end_date,
            capacity: bCap,
            bookedCount: includeAdminCounts ? matchCount : undefined,
            remaining: includeAdminCounts ? Math.max(0, bCap - matchCount) : undefined,
            isFull: isFull,
          };
        });

    const isGlobalFull = globalCap > 0 && totalCvCount >= globalCap;

    return {
      success: true,
      campId: camp.id,
      campTitle: camp.title,
      globalCapacity: {
        capacity: globalCap,
        bookedCount: includeAdminCounts ? totalCvCount : undefined,
        remaining: includeAdminCounts && globalCap > 0 ? Math.max(0, globalCap - totalCvCount) : undefined,
        isFull: isGlobalFull,
      },
      batches: evaluatedBatches,
      recommendedHotels: recommendedHotels,
    };
  } catch (error: any) {
    console.error('getCampAccommodationCapacityStatusAction error:', error);
    return { success: false, error: error.message || 'Failed to check accommodation capacity.' };
  }
}

/**
 * Approve a Devotee from the Accommodation Waiting List
 * Updates registration status to confirmed and dispatches their pass email.
 */
export async function approveCampWaitingListRegistrationAction(registrationId: string) {
  try {
    const { isSuperAdmin, isHigherAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin && !isHigherAdmin) {
      throw new Error('Forbidden: Admin credentials required to approve waiting list registrations.');
    }

    await ensureAccommodationCorrectionSchema();
    const authUser = await getAuthUserFromCookies();
    const adminEmail = authUser?.email || 'Admin';

    const updateSql = `
      UPDATE camp_registrations
      SET is_waiting_list = false,
          accommodation_status = 'approved',
          correction_requested = CASE WHEN correction_type = 'accommodation' THEN false ELSE correction_requested END,
          correction_type = CASE WHEN correction_type = 'accommodation' THEN NULL ELSE correction_type END,
          correction_reason = CASE WHEN correction_type = 'accommodation' THEN NULL ELSE correction_reason END,
          waiting_list_approved_at = NOW(),
          waiting_list_approved_by = $2,
          payment_status = CASE WHEN payment_status = 'waiting_list' THEN 'completed' ELSE payment_status END,
          updated_at = NOW()
      WHERE id = $1
      RETURNING *;
    `;
    const updateRes = await query(updateSql, [registrationId, adminEmail]);
    if (updateRes.rows.length === 0) {
      return { success: false, error: 'Registration record not found.' };
    }

    const reg = updateRes.rows[0];

    // Dispatch pass only if payment is also completed (and no pending upgrade balance)
    await dispatchCampPassesForVerifiedRegistrations([reg]);

    revalidatePath('/dashboard/admin/camps');
    revalidatePath(`/dashboard/admin/camps/${reg.camp_id}/registrations`);
    return { success: true, registration: reg };
  } catch (error: any) {
    console.error('approveCampWaitingListRegistrationAction error:', error);
    return { success: false, error: error.message || 'Failed to approve waiting list registration.' };
  }
}

/**
 * Super Admin: Search devotees across system to auto-fill details when transferring a pass
 */
export async function superAdminSearchDevoteesAction(searchTerm?: string) {
  try {
    const { isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      return { success: false, error: 'Forbidden: Super Admin access required.' };
    }

    const clean = (searchTerm || '').trim();
    let sql: string;
    let params: any[] = [];

    if (clean) {
      sql = `
        SELECT 
          id, 
          name, 
          email, 
          phone, 
          ashram,
          birth_date,
          current_center, 
          center, 
          other_center, 
          current_temple, 
          parent_temple, 
          COALESCE(counselor, brahmachari_counselor, grihastha_counselor, other_counselor) AS counselor_name,
          hierarchy
        FROM users
        WHERE (
          name ILIKE $1 
          OR phone ILIKE $1 
          OR email ILIKE $1
          OR current_center ILIKE $1
          OR center ILIKE $1
          OR other_center ILIKE $1
          OR current_temple ILIKE $1
          OR parent_temple ILIKE $1
          OR counselor ILIKE $1
          OR other_counselor ILIKE $1
        )
        ORDER BY name ASC
        LIMIT 500
      `;
      params = [`%${clean}%`];
    } else {
      sql = `
        SELECT 
          id, 
          name, 
          email, 
          phone, 
          ashram,
          birth_date,
          current_center, 
          center, 
          other_center, 
          current_temple, 
          parent_temple, 
          COALESCE(counselor, brahmachari_counselor, grihastha_counselor, other_counselor) AS counselor_name,
          hierarchy
        FROM users
        ORDER BY name ASC
        LIMIT 2000
      `;
    }

    const res = await query(sql, params);
    const devotees = res.rows.map((u: any) => {
      let derivedGender = 'Male';
      const hGender = u.hierarchy?.gender || '';
      const ashram = (u.ashram || '').toLowerCase();
      if (hGender) {
        derivedGender = hGender;
      } else if (ashram.includes('mataji') || ashram.includes('female')) {
        derivedGender = 'Female';
      } else if (ashram.includes('brahmachari')) {
        derivedGender = 'Male';
      }

      let derivedAge = '';
      if (u.birth_date) {
        const b = new Date(u.birth_date);
        if (!isNaN(b.getTime())) {
          const ageDiff = new Date().getFullYear() - b.getFullYear();
          if (ageDiff > 0 && ageDiff < 120) {
            derivedAge = String(ageDiff);
          }
        }
      } else if (u.hierarchy?.age) {
        derivedAge = String(u.hierarchy.age);
      }

      return {
        id: u.id,
        name: u.name || '',
        email: u.email || '',
        phone: u.phone || '',
        gender: derivedGender,
        age: derivedAge,
        current_center: u.current_center || u.center || u.other_center || '',
        center: u.center || '',
        other_center: u.other_center || '',
        current_temple: u.current_temple || u.parent_temple || '',
        parent_temple: u.parent_temple || '',
        counselor_name: u.counselor_name || '',
      };
    });

    return { success: true, devotees };
  } catch (error: any) {
    console.error('superAdminSearchDevoteesAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin: Get list of all available camps to support transferring a pass across camps
 */
export async function superAdminGetAvailableCampsAction() {
  try {
    const { isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      return { success: false, error: 'Forbidden: Super Admin access required.' };
    }

    const res = await query(
      `SELECT id, title, slug, status, start_date, end_date, tracks, participant_types, meal_pricing, payment_config, venue, is_archived
       FROM camps
       ORDER BY start_date DESC, created_at DESC`
    );

    return { success: true, camps: res.rows as Camp[] };
  } catch (error: any) {
    console.error('superAdminGetAvailableCampsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Super Admin: Transfer a Camp Pass from one devotee to another, with option to modify the camp.
 * - Carries over full payment, meals, and accommodations to the new recipient.
 * - Supports transferring to the same camp or switching to a different camp.
 * - Provisions/links devotee account and dispatches digital pass confirmation email.
 * - Strictly restricted to Super Admin.
 */
export async function superAdminTransferCampPassAction(params: {
  registrationId: string;
  targetCampId?: string;
  newParticipant: {
    participant_name: string;
    whatsapp: string;
    email: string;
    gender?: string;
    age?: number | string | null;
    married_since_year?: number | string | null;
    voice_name?: string;
    parent_temple?: string;
    counselor_name?: string;
    poc_name?: string;
    poc_contact?: string;
    camp_track?: string;
    participant_type?: string;
    first_meal_date?: string;
    first_meal_type?: string;
    last_meal_date?: string;
    last_meal_type?: string;
    dinner_type?: string;
    accommodation?: string;
  };
  overrideFinancials?: {
    total_cost?: number;
    meal_cost?: number;
    acc_cost?: number;
    discount_amount?: number;
  };
  transferReason?: string;
  sendNewPassEmail?: boolean;
  notifyOriginalDevotee?: boolean;
}) {
  try {
    const { user, isSuperAdmin } = await verifyAdminAuth();
    if (!isSuperAdmin) {
      return { success: false, error: 'Forbidden: Only Super Admin can transfer camp passes.' };
    }

    const { registrationId, targetCampId, newParticipant, overrideFinancials, transferReason } = params;

    if (!registrationId) {
      return { success: false, error: 'Registration ID is required.' };
    }
    if (!newParticipant?.participant_name?.trim()) {
      return { success: false, error: 'New participant devotee name is required.' };
    }
    if (!newParticipant?.whatsapp?.trim()) {
      return { success: false, error: 'New participant WhatsApp/Phone number is required.' };
    }
    if (!newParticipant?.email?.trim()) {
      return { success: false, error: 'New participant email address is required.' };
    }

    // 1. Fetch current registration record and its current camp
    const regRes = await query(
      `SELECT r.*, c.title AS camp_title, c.slug AS camp_slug, c.venue AS camp_venue, c.start_date AS camp_start_date, c.end_date AS camp_end_date, c.email_instructions AS camp_email_instructions, c.email_links AS camp_email_links
       FROM camp_registrations r
       JOIN camps c ON c.id = r.camp_id
       WHERE r.id = $1`,
      [registrationId]
    );

    if (regRes.rows.length === 0) {
      return { success: false, error: 'Registration record not found.' };
    }

    const current = regRes.rows[0];
    const oldDevotee = {
      name: current.participant_name,
      email: current.email,
      phone: current.whatsapp,
      campTitle: current.camp_title,
      campId: current.camp_id
    };

    // 2. Resolve target camp (same camp or modified camp)
    let finalCampId = current.camp_id;
    let targetCamp = {
      id: current.camp_id,
      title: current.camp_title,
      slug: current.camp_slug,
      venue: current.camp_venue,
      start_date: current.camp_start_date,
      end_date: current.camp_end_date,
      email_instructions: current.camp_email_instructions,
      email_links: current.camp_email_links,
    };

    if (targetCampId && targetCampId !== current.camp_id) {
      const campCheck = await query('SELECT id, title, slug, venue, start_date, end_date, email_instructions, email_links FROM camps WHERE id = $1', [targetCampId]);
      if (campCheck.rows.length === 0) {
        return { success: false, error: 'Target camp not found.' };
      }
      finalCampId = targetCampId;
      targetCamp = campCheck.rows[0];
    }

    // 3. Ensure audit columns exist in camp_registrations
    await query(`
      ALTER TABLE camp_registrations ADD COLUMN IF NOT EXISTS transferred_from_name TEXT;
      ALTER TABLE camp_registrations ADD COLUMN IF NOT EXISTS transferred_from_contact TEXT;
      ALTER TABLE camp_registrations ADD COLUMN IF NOT EXISTS transferred_from_camp_id UUID;
      ALTER TABLE camp_registrations ADD COLUMN IF NOT EXISTS transferred_at TIMESTAMP WITH TIME ZONE;
      ALTER TABLE camp_registrations ADD COLUMN IF NOT EXISTS transferred_by TEXT;
      ALTER TABLE camp_registrations ADD COLUMN IF NOT EXISTS transfer_reason TEXT;
    `);

    // 4. Determine final values
    const cleanName = newParticipant.participant_name.trim();
    const cleanWhatsapp = newParticipant.whatsapp.trim();
    const cleanEmail = newParticipant.email.trim().toLowerCase();
    const cleanGender = newParticipant.gender || current.gender || 'Male';
    const cleanAge = newParticipant.age ? Number(newParticipant.age) : current.age || null;
    const cleanMarriedYear = newParticipant.married_since_year ? Number(newParticipant.married_since_year) : current.married_since_year || null;
    const cleanVoiceName = newParticipant.voice_name !== undefined ? newParticipant.voice_name.trim() : current.voice_name || '';
    const cleanParentTemple = newParticipant.parent_temple !== undefined ? newParticipant.parent_temple.trim() : current.parent_temple || '';
    const cleanCounselor = newParticipant.counselor_name !== undefined ? newParticipant.counselor_name.trim() : current.counselor_name || '';
    const cleanPocName = newParticipant.poc_name !== undefined ? newParticipant.poc_name.trim() : (current.poc_name || cleanName);
    const cleanPocContact = newParticipant.poc_contact !== undefined ? newParticipant.poc_contact.trim() : (current.poc_contact || cleanWhatsapp);
    const cleanTrack = newParticipant.camp_track !== undefined ? newParticipant.camp_track.trim() : current.camp_track;
    const cleanParticipantType = newParticipant.participant_type !== undefined ? newParticipant.participant_type.trim() : current.participant_type;
    const cleanFirstMealDate = newParticipant.first_meal_date || current.first_meal_date;
    const cleanFirstMealType = newParticipant.first_meal_type || current.first_meal_type;
    const cleanLastMealDate = newParticipant.last_meal_date || current.last_meal_date;
    const cleanLastMealType = newParticipant.last_meal_type || current.last_meal_type;
    const cleanDinnerType = newParticipant.dinner_type || current.dinner_type || 'Dinner Meal';
    const cleanAccommodation = newParticipant.accommodation || current.accommodation || 'No';

    // Financials: Carry over full payment by default, or apply override
    const finalTotalCost = overrideFinancials?.total_cost !== undefined ? Number(overrideFinancials.total_cost) : Number(current.total_cost);
    const finalMealCost = overrideFinancials?.meal_cost !== undefined ? Number(overrideFinancials.meal_cost) : Number(current.meal_cost);
    const finalAccCost = overrideFinancials?.acc_cost !== undefined ? Number(overrideFinancials.acc_cost) : Number(current.acc_cost);
    const finalDiscount = overrideFinancials?.discount_amount !== undefined ? Number(overrideFinancials.discount_amount) : Number(current.discount_amount || 0);

    const adminIdentifier = (user as any)?.email || user?.id || 'Super Admin';
    const cleanTransferReason = (transferReason || 'Pass transferred to another devotee by Super Admin').trim();

    // 5. Update registration record
    const updateSql = `
      UPDATE camp_registrations
      SET
        camp_id = $1::uuid,
        participant_name = $2,
        whatsapp = $3,
        email = $4,
        gender = $5,
        age = $6::integer,
        married_since_year = $7::integer,
        voice_name = $8,
        current_center = $9,
        parent_temple = $10,
        current_temple = $11,
        counselor_name = $12,
        poc_name = $13,
        poc_contact = $14,
        camp_track = $15,
        participant_type = $16,
        first_meal_date = $17,
        first_meal_type = $18,
        last_meal_date = $19,
        last_meal_type = $20,
        dinner_type = $21,
        accommodation = $22,
        total_cost = $23::numeric,
        meal_cost = $24::numeric,
        acc_cost = $25::numeric,
        discount_amount = $26::numeric,
        transferred_from_name = $27,
        transferred_from_contact = $28,
        transferred_from_camp_id = $29::uuid,
        transferred_at = NOW(),
        transferred_by = $30,
        transfer_reason = $31,
        checked_in = false,
        checked_in_at = null,
        updated_at = NOW()
      WHERE id = $32::uuid
      RETURNING *
    `;

    const updateParams = [
      finalCampId,
      cleanName,
      cleanWhatsapp,
      cleanEmail,
      cleanGender,
      cleanAge,
      cleanMarriedYear,
      cleanVoiceName,
      cleanVoiceName,
      cleanParentTemple,
      cleanParentTemple,
      cleanCounselor,
      cleanPocName,
      cleanPocContact,
      cleanTrack,
      cleanParticipantType,
      cleanFirstMealDate,
      cleanFirstMealType,
      cleanLastMealDate,
      cleanLastMealType,
      cleanDinnerType,
      cleanAccommodation,
      finalTotalCost,
      finalMealCost,
      finalAccCost,
      finalDiscount,
      oldDevotee.name,
      oldDevotee.phone,
      oldDevotee.campId,
      adminIdentifier,
      cleanTransferReason,
      registrationId
    ];

    const updateRes = await query(updateSql, updateParams);
    const updatedRecord = updateRes.rows[0];

    // 6. Devotee account creation/linking for new participant
    let isNewAccount = false;
    let tempPlainPassword = '';
    const cleanPhoneDigits = cleanWhatsapp.replace(/\D/g, '').slice(-10);

    try {
      const devoteeCheck = await query(
        `SELECT id, name, email, phone FROM users 
         WHERE (LOWER(email) = $1 AND email <> '') 
            OR (phone LIKE $2 AND phone <> '')
         LIMIT 1`,
        [cleanEmail, `%${cleanPhoneDigits}`]
      );

      if (devoteeCheck.rows.length === 0) {
        isNewAccount = true;
        const newUserId = crypto.randomUUID();
        tempPlainPassword = `Devotee@${Math.floor(1000 + Math.random() * 9000)}`;
        const passwordHash = await bcrypt.hash(tempPlainPassword, 10);

        await query(
          `INSERT INTO users (
            id, email, name, phone, parent_temple, current_center, password_hash,
            role, verification_status, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, 'approved', NOW(), NOW()
          )`,
          [
            newUserId,
            cleanEmail,
            cleanName,
            cleanWhatsapp,
            cleanParentTemple,
            cleanVoiceName,
            passwordHash,
            [2]
          ]
        );
      }
    } catch (accErr) {
      console.warn('[Pass Transfer] Account verification/creation notice:', accErr);
    }

    // 7. Send official pass confirmation email to new devotee
    if (params.sendNewPassEmail !== false && cleanEmail) {
      try {
        await sendCampDevoteeWelcomeAccountEmail({
          userEmail: cleanEmail,
          userName: cleanName,
          tempPassword: isNewAccount ? tempPlainPassword : undefined,
          isExistingAccount: !isNewAccount,
          campTitle: targetCamp.title,
          trackName: cleanTrack || 'Standard Track',
          centerName: cleanVoiceName,
          templeName: cleanParentTemple,
          emailInstructions: targetCamp.email_instructions || undefined,
          emailLinks: targetCamp.email_links || undefined,
          registrationId: updatedRecord.id,
          userPhone: cleanWhatsapp,
          campStartDate: targetCamp.start_date,
          campEndDate: targetCamp.end_date,
          venue: targetCamp.venue,
          mealInfo: {
            firstMealDate: cleanFirstMealDate,
            firstMealType: cleanFirstMealType,
            lastMealDate: cleanLastMealDate,
            lastMealType: cleanLastMealType,
            dinnerType: cleanDinnerType,
            accommodation: cleanAccommodation,
          }
        });
      } catch (emailErr) {
        console.warn('[Pass Transfer] Email notice error for new devotee:', emailErr);
      }
    }

    // 8. Courtesy notification to original devotee if requested
    if (params.notifyOriginalDevotee !== false && oldDevotee.email && oldDevotee.email.toLowerCase() !== cleanEmail) {
      try {
        await dispatchEmail({
          to: oldDevotee.email,
          subject: `Camp Pass Transferred — ${oldDevotee.campTitle}`,
          html: `
            <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
              <div style="background: linear-gradient(135deg, #7c3aed, #4f46e5); padding: 24px; text-align: center; color: #ffffff;">
                <h2 style="margin: 0; font-size: 20px;">Hare Krishna, ${oldDevotee.name}</h2>
                <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.9;">VOICE Gurukul Camp Registration Pass Transfer</p>
              </div>
              <div style="padding: 24px;">
                <p style="font-size: 14px;">This is to confirm that your pass for <strong>${oldDevotee.campTitle}</strong> has been transferred to <strong>${cleanName}</strong> by Gurukul administration.</p>
                <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin: 16px 0; font-size: 13px;">
                  <div><strong>Transferred To:</strong> ${cleanName}</div>
                  <div><strong>Original Booking ID:</strong> ${current.group_id || current.id}</div>
                  <div><strong>Pass Status:</strong> Transferred &amp; Re-issued</div>
                  ${cleanTransferReason ? `<div><strong>Transfer Reason:</strong> ${cleanTransferReason}</div>` : ''}
                </div>
                <p style="font-size: 12px; color: #64748b;">All payment entitlements, meal allocations, and camp pass access have been reassigned to the new participant. Your original pass is now inactive.</p>
                <p style="font-size: 12px; color: #64748b;">If you have any questions or require assistance, please contact your camp administration team.</p>
              </div>
              <div style="background-color: #f1f5f9; padding: 14px; text-align: center; font-size: 11px; color: #94a3b8;">
                VOICE Gurukul Camps Administration &bull; Automated System Notice
              </div>
            </div>
          `
        });
      } catch (oldNoticeErr) {
        console.warn('[Pass Transfer] Email notice error for old devotee:', oldNoticeErr);
      }
    }

    // 9. Revalidate cache paths
    revalidatePath(`/dashboard/admin/camps/${oldDevotee.campId}/registrations`);
    if (finalCampId !== oldDevotee.campId) {
      revalidatePath(`/dashboard/admin/camps/${finalCampId}/registrations`);
    }
    revalidatePath('/dashboard/admin/camps');
    revalidatePath('/dashboard/camp');
    revalidatePath('/camps/verify-pass');

    return {
      success: true,
      message: `Pass successfully transferred to ${cleanName} for ${targetCamp.title}!`,
      registration: updatedRecord as CampRegistration,
      targetCamp
    };
  } catch (error: any) {
    console.error('superAdminTransferCampPassAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Helper to verify caller is Super Admin or has 'spot_registration' / 'both' staff allocation for a camp.
 */
async function verifySpotRegistrationStaffAccess(campId: string) {
  const user = await getAuthUserFromCookies();
  if (!user) {
    throw new Error('Unauthorized: Please log in.');
  }

  const uRes = await query('SELECT id, name, email, role FROM users WHERE id = $1', [user.id]);
  if (uRes.rows.length === 0) {
    throw new Error('User account not found.');
  }
  const dbUser = uRes.rows[0];
  const roles = (Array.isArray(dbUser.role) ? dbUser.role : [dbUser.role])
    .map((r: any) => Number(r))
    .filter((r: number) => !isNaN(r));
  const isSuperAdmin = roles.includes(8) || (Array.isArray(dbUser.role) && dbUser.role.includes('super_admin' as any));

  if (!isSuperAdmin) {
    const allocRes = await query(
      `SELECT permission_type FROM camp_admin_allocations
       WHERE user_id = $1 AND camp_id = $2 AND permission_type IN ('spot_registration', 'both')
       LIMIT 1`,
      [user.id, campId]
    );
    if (allocRes.rows.length === 0) {
      throw new Error('Forbidden: You do not have Spot Registration access for this camp.');
    }
  }

  return { user: dbUser, isSuperAdmin };
}

/**
 * Fetch spot registration invites and camp details for authorized staff.
 */
export async function getCampSpotRegistrationsAction(campId: string) {
  try {
    await verifySpotRegistrationStaffAccess(campId);

    const campRes = await query(
      `SELECT id, title, slug, status, start_date, end_date, venue, registration_deadline, late_fee, late_fee_start_date
       FROM camps WHERE id = $1`,
      [campId]
    );
    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp not found.' };
    }

    const invitesRes = await query(
      `SELECT sr.*,
              u.name AS user_name,
              u.phone AS user_phone,
              COALESCE(u.current_center, u.center) AS user_center,
              inv.name AS invited_by_name
       FROM camp_spot_registrations sr
       LEFT JOIN users u ON u.id = sr.user_id
       LEFT JOIN users inv ON inv.id = sr.invited_by
       WHERE sr.camp_id = $1
       ORDER BY sr.created_at DESC`,
      [campId]
    );

    return {
      success: true,
      camp: campRes.rows[0],
      invites: invitesRes.rows,
    };
  } catch (error: any) {
    console.error('getCampSpotRegistrationsAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Create a spot registration invite for an existing user by email and send them an email notification.
 */
export async function createCampSpotRegistrationInviteAction(params: {
  campId: string;
  email: string;
  notes?: string;
}) {
  try {
    const { campId, email, notes } = params;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return { success: false, error: 'Please enter a valid email address.' };
    }

    const { user: staffUser } = await verifySpotRegistrationStaffAccess(campId);

    // 1. Verify camp is eligible (active or closed, and live dates have not ended)
    const campRes = await query(
      `SELECT id, title, slug, status, start_date, end_date, venue, late_fee, late_fee_start_date
       FROM camps WHERE id = $1`,
      [campId]
    );
    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp not found.' };
    }
    const camp = campRes.rows[0];
    const eligibility = isCampEligibleForSpotRegistration(camp);
    if (!eligibility.eligible) {
      return { success: false, error: eligibility.reason || 'Spot registration is closed for this camp.' };
    }

    // 2. Check if user account exists on the platform
    const userRes = await query(
      `SELECT id, name, email, phone, COALESCE(current_center, center) AS user_center
       FROM users
       WHERE LOWER(TRIM(email)) = $1
       LIMIT 1`,
      [cleanEmail]
    );
    if (userRes.rows.length === 0) {
      return {
        success: false,
        error: 'This email ID user does not exist. Please try with a correct mail ID.',
      };
    }
    const targetUser = userRes.rows[0];

    // 3. Check if a pending invite already exists
    const existingPending = await query(
      `SELECT id FROM camp_spot_registrations WHERE camp_id = $1 AND user_id = $2 AND status = 'pending' LIMIT 1`,
      [campId, targetUser.id]
    );
    if (existingPending.rows.length > 0) {
      return {
        success: false,
        error: `A pending spot registration invite already exists for ${targetUser.email}.`,
      };
    }

    // 4. Insert invite
    const insertRes = await query(
      `INSERT INTO camp_spot_registrations (camp_id, user_id, email, invited_by, notes, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       RETURNING *`,
      [campId, targetUser.id, targetUser.email.trim().toLowerCase(), staffUser.id, notes?.trim() || null]
    );
    const invite = insertRes.rows[0];

    // 5. Send email notification to the user
    let emailSent = false;
    try {
      const isLateActive = Boolean(
        Number(camp.late_fee) > 0 &&
        camp.late_fee_start_date &&
        new Date() >= new Date(camp.late_fee_start_date)
      );
      emailSent = await sendCampSpotRegistrationInviteEmail({
        userEmail: targetUser.email,
        participantName: targetUser.name || 'Devotee',
        campTitle: camp.title,
        campStartDate: camp.start_date,
        campEndDate: camp.end_date,
        campVenue: camp.venue,
        lateFee: isLateActive ? Number(camp.late_fee) : 0,
      });
    } catch (mailErr) {
      console.warn('Spot registration email send failed:', mailErr);
    }

    revalidatePath('/dashboard/camp');
    return {
      success: true,
      invite: {
        ...invite,
        user_name: targetUser.name,
        user_phone: targetUser.phone,
        user_center: targetUser.user_center,
        invited_by_name: staffUser.name,
      },
      emailSent,
      message: emailSent
        ? `Spot registration enabled for ${targetUser.name || targetUser.email} and email sent.`
        : `Spot registration enabled for ${targetUser.name || targetUser.email} (email dispatch skipped/unavailable).`,
    };
  } catch (error: any) {
    console.error('createCampSpotRegistrationInviteAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Revoke a pending spot registration invite.
 */
export async function revokeCampSpotRegistrationInviteAction(inviteId: string) {
  try {
    const findRes = await query(`SELECT id, camp_id, status FROM camp_spot_registrations WHERE id = $1`, [inviteId]);
    if (findRes.rows.length === 0) {
      return { success: false, error: 'Spot registration invite not found.' };
    }
    const existing = findRes.rows[0];
    if (existing.status !== 'pending') {
      return { success: false, error: `Cannot revoke an invite with status "${existing.status}".` };
    }

    const { user: staffUser } = await verifySpotRegistrationStaffAccess(existing.camp_id);

    await query(
      `UPDATE camp_spot_registrations
       SET status = 'revoked',
           revoked_at = NOW(),
           revoked_by = $2,
           updated_at = NOW()
       WHERE id = $1 AND status = 'pending'`,
      [inviteId, staffUser.id]
    );

    revalidatePath('/dashboard/camp');
    return { success: true, message: 'Spot registration invite revoked.' };
  } catch (error: any) {
    console.error('revokeCampSpotRegistrationInviteAction error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Admin: Request Accommodation Correction for waiting-list / outside-accommodation devotees.
 * Works regardless of whether payment_status is 'processing', 'completed', or 'waiting_list',
 * preserves original_paid_amount as credit, and emails the submitter with the review message.
 */
export async function requestCampAccommodationCorrectionAction(
  registrationIds: string[],
  reason: string
) {
  try {
    const { user, isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();
    const cleanIds = Array.from(new Set((registrationIds || []).filter(Boolean)));
    if (cleanIds.length === 0) {
      return { success: false, error: 'No registration IDs provided.' };
    }

    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      return { success: false, error: 'Please provide a review message / reason for the user.' };
    }

    await ensureAccommodationCorrectionSchema();

    const lookupRes = await query(
      `SELECT DISTINCT camp_id FROM camp_registrations WHERE id::text = ANY($1::text[])`,
      [cleanIds]
    );
    if (lookupRes.rows.length === 0) {
      return { success: false, error: 'No matching registrations found.' };
    }

    if (!isSuperAdmin && !isHigherAdmin) {
      for (const row of lookupRes.rows) {
        const hasPerm = campAllocations.some(
          (a) => String(a.camp_id) === String(row.camp_id) && ['payment_approvals', 'accommodation', 'both'].includes(a.permission_type)
        );
        if (!hasPerm) {
          return { success: false, error: 'Forbidden: Accommodation or Payment Approvals permission required.' };
        }
      }
    }

    const adminIdentifier = user.email || user.id;
    const updateRes = await query(
      `UPDATE camp_registrations
       SET
         correction_requested = true,
         correction_type = 'accommodation',
         accommodation_status = 'correction_requested',
         correction_reason = $1,
         correction_requested_at = NOW(),
         correction_requested_by = $2,
         original_paid_amount = COALESCE(original_paid_amount, total_cost),
         updated_at = NOW()
       WHERE id::text = ANY($3::text[])
         AND COALESCE(is_cancelled, false) = false
       RETURNING *`,
      [cleanReason, adminIdentifier, cleanIds]
    );

    if (updateRes.rows.length === 0) {
      return { success: false, error: 'No active registrations found to send for correction.' };
    }

    // Group by batch (group_id || id) to send one clear email per submitter/batch
    const batchMap = new Map<string, any[]>();
    for (const row of updateRes.rows) {
      const key = row.group_id || row.id;
      if (!batchMap.has(key)) batchMap.set(key, []);
      batchMap.get(key)!.push(row);
    }

    const campIds = Array.from(new Set(updateRes.rows.map((r: any) => r.camp_id)));
    const campRes = await query('SELECT id, title FROM camps WHERE id::text = ANY($1::text[])', [campIds.map(String)]);
    const campTitleMap = new Map<string, string>(campRes.rows.map((c: any) => [String(c.id), c.title || 'Camp Retreat']));

    for (const [, rows] of batchMap.entries()) {
      const firstReg = rows[0];
      const pocEmail = await resolveBatchSubmitterEmail(firstReg);
      if (pocEmail && pocEmail.includes('@')) {
        const alreadyPaid = rows.reduce((sum: number, r: any) => sum + getAlreadyPaidAmount(r), 0);
        sendCampAccommodationCorrectionEmail({
          pocEmail,
          pocName: firstReg.poc_name || firstReg.participant_name || 'Camp Coordinator',
          campTitle: campTitleMap.get(String(firstReg.camp_id)) || 'Camp Retreat',
          participantCount: rows.length,
          alreadyPaidAmount: alreadyPaid,
          paymentMethod: firstReg.payment_method || 'IDT',
          paymentStatus: firstReg.payment_status || 'processing',
          correctionReason: cleanReason,
        }).catch((err) => console.warn('[requestCampAccommodationCorrectionAction] Email error:', err));
      }
    }

    for (const cid of campIds) {
      revalidatePath(`/dashboard/admin/camps/${cid}/registrations`);
    }
    revalidatePath('/dashboard/admin/camps');
    return { success: true, count: updateRes.rows.length };
  } catch (error: any) {
    console.error('requestCampAccommodationCorrectionAction error:', error);
    return { success: false, error: error.message || 'Failed to request accommodation correction.' };
  }
}

/**
 * Accounts Desk / Super Admin: Verify and approve an IDT/ITT accommodation-upgrade balance payment.
 * Leaves original payment_status/transaction_ref intact and releases passes if original payment is also completed.
 */
export async function verifyAndApproveAccommodationUpgradeAction(
  batchId: string,
  data: { transactionId: string; receivedDate: string; remarks?: string }
) {
  try {
    const { user, isSuperAdmin, campAllocations } = await verifyAdminAuth();
    if (!data.transactionId?.trim()) {
      return { success: false, error: 'Transaction ID / UTR is required.' };
    }
    if (!data.receivedDate?.trim()) {
      return { success: false, error: 'Payment received date is required.' };
    }

    await ensureAccommodationCorrectionSchema();

    const checkRes = await query(
      `SELECT camp_id FROM camp_registrations WHERE (group_id = $1 OR id::text = $1) AND upgrade_payment_status = 'processing' LIMIT 1`,
      [batchId]
    );
    if (checkRes.rows.length === 0) {
      return { success: false, error: 'No pending accommodation balance payment found for this batch.' };
    }
    const campId = checkRes.rows[0].camp_id;

    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some(
        (a) => String(a.camp_id) === String(campId) && ['payment_approvals', 'both'].includes(a.permission_type)
      );
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Payment Approvals permission required.' };
      }
    }

    const adminIdentifier = user.email || user.id;
    const upgradeRemarks = data.remarks?.trim() || null;
    const res = await query(
      `UPDATE camp_registrations
       SET
         upgrade_payment_status = 'completed',
         upgrade_transaction_ref = $1,
         upgrade_transaction_date = $2,
         upgrade_verified_at = NOW(),
         upgrade_verified_by = $3,
         upgrade_verification_remarks = $4,
         updated_at = NOW()
       WHERE (group_id = $5 OR id::text = $5)
         AND COALESCE(is_cancelled, false) = false
         AND upgrade_payment_status = 'processing'
       RETURNING *`,
      [data.transactionId.trim(), data.receivedDate.trim(), adminIdentifier, upgradeRemarks, batchId]
    );

    if (res.rows.length === 0) {
      return { success: false, error: 'No matching balance records found to approve.' };
    }

    // Dispatch passes for any devotees whose primary payment is also completed
    await dispatchCampPassesForVerifiedRegistrations(res.rows);
    revalidatePath(`/dashboard/admin/camps/${campId}/registrations`);
    revalidatePath('/dashboard/admin/camps');
    return { success: true, count: res.rows.length };
  } catch (error: any) {
    console.error('verifyAndApproveAccommodationUpgradeAction error:', error);
    return { success: false, error: error.message || 'Failed to approve balance payment.' };
  }
}

/**
 * Registration Desk: Fetch camp details and confirmed/active participants for check-in & band handover
 */
export async function getCampRegistrationDeskDataAction(campId: string) {
  try {
    await ensureRegistrationDeskSchema();
    const { isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(
        (a) =>
          String(a.camp_id) === String(campId) &&
          ['registration_desk', 'attendance', 'both'].includes(a.permission_type)
      );
      if (!hasPerm) {
        return {
          success: false,
          error: 'Forbidden: Registration Desk permission is required for this camp.',
        };
      }
    }

    const campRes = await query(
      `SELECT id, title, slug, venue, start_date, end_date, status
       FROM camps
       WHERE id = $1`,
      [campId]
    );

    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp not found.' };
    }

    const regRes = await query(
      `SELECT
        r.id,
        r.camp_id,
        r.group_id,
        r.participant_name,
        r.whatsapp,
        r.email,
        r.voice_name,
        r.parent_temple,
        r.current_center,
        r.camp_track,
        r.participant_type,
        r.gender,
        r.age,
        r.first_meal_date,
        r.first_meal_type,
        r.last_meal_date,
        r.last_meal_type,
        r.accommodation,
        r.payment_status,
        r.is_waiting_list,
        r.waiting_list_approved_at,
        r.is_cancelled,
        COALESCE(r.checked_in, false) AS checked_in,
        r.checked_in_at,
        COALESCE(r.band_handed_over, false) AS band_handed_over,
        r.band_handed_over_at,
        r.band_handed_over_by,
        r.band_collected_by_type,
        r.band_collected_by_name,
        r.band_collected_by_phone,
        r.poc_name,
        r.poc_contact,
        r.created_at
      FROM camp_registrations r
      WHERE r.camp_id = $1
        AND COALESCE(r.is_cancelled, false) = false
      ORDER BY COALESCE(NULLIF(TRIM(r.voice_name), ''), 'Independent / Other') ASC, r.participant_name ASC`,
      [campId]
    );

    return {
      success: true,
      camp: campRes.rows[0],
      registrations: regRes.rows as CampRegistration[],
    };
  } catch (error: any) {
    console.error('getCampRegistrationDeskDataAction error:', error);
    return { success: false, error: error.message || 'Failed to load registration desk data.' };
  }
}

/**
 * Registration Desk: Bulk or single mark participants as arrived (checked_in) and/or band handed over
 */
export async function updateRegistrationDeskStatusAction(params: {
  campId: string;
  registrationIds: string[];
  checkedIn?: boolean;
  bandHandedOver?: boolean;
  bandCollectedByType?: 'self' | 'poc' | 'other';
  bandCollectedByName?: string;
  bandCollectedByPhone?: string;
}) {
  try {
    await ensureRegistrationDeskSchema();
    const { user, isSuperAdmin, isHigherAdmin, campAllocations } = await verifyAdminAuth();

    if (!isSuperAdmin && !isHigherAdmin) {
      const hasPerm = campAllocations.some(
        (a) =>
          String(a.camp_id) === String(params.campId) &&
          ['registration_desk', 'attendance', 'both'].includes(a.permission_type)
      );
      if (!hasPerm) {
        return {
          success: false,
          error: 'Forbidden: Registration Desk permission is required for this camp.',
        };
      }
    }

    const cleanIds = Array.from(new Set((params.registrationIds || []).map((id) => String(id).trim()).filter(Boolean)));
    if (cleanIds.length === 0) {
      return { success: false, error: 'Please select at least one participant.' };
    }

    if (params.checkedIn === undefined && params.bandHandedOver === undefined) {
      return { success: false, error: 'No status update specified.' };
    }

    const setClauses: string[] = ['updated_at = NOW()'];
    const queryParams: any[] = [params.campId, cleanIds];
    let idx = 3;

    if (params.checkedIn !== undefined) {
      setClauses.push(`checked_in = $${idx}`);
      queryParams.push(params.checkedIn);
      idx++;
      if (params.checkedIn) {
        setClauses.push(`checked_in_at = COALESCE(checked_in_at, NOW())`);
      } else {
        setClauses.push(`checked_in_at = NULL`);
      }
    }

    if (params.bandHandedOver !== undefined) {
      setClauses.push(`band_handed_over = $${idx}`);
      queryParams.push(params.bandHandedOver);
      idx++;
      if (params.bandHandedOver) {
        setClauses.push(`band_handed_over_at = COALESCE(band_handed_over_at, NOW())`);
        setClauses.push(`band_handed_over_by = $${idx}`);
        queryParams.push(user.id);
        idx++;

        const collectorType = params.bandCollectedByType || 'self';
        const collectorName = (params.bandCollectedByName || '').trim();
        const collectorPhone = (params.bandCollectedByPhone || '').trim();

        setClauses.push(`band_collected_by_type = $${idx}`);
        queryParams.push(collectorType);
        idx++;

        if (collectorType === 'self') {
          setClauses.push(`band_collected_by_name = COALESCE(NULLIF($${idx}, ''), participant_name)`);
          queryParams.push(collectorName);
          idx++;
          setClauses.push(`band_collected_by_phone = COALESCE(NULLIF($${idx}, ''), whatsapp)`);
          queryParams.push(collectorPhone);
          idx++;
        } else if (collectorType === 'poc') {
          setClauses.push(`band_collected_by_name = COALESCE(NULLIF($${idx}, ''), poc_name)`);
          queryParams.push(collectorName);
          idx++;
          setClauses.push(`band_collected_by_phone = COALESCE(NULLIF($${idx}, ''), poc_contact)`);
          queryParams.push(collectorPhone);
          idx++;
        } else {
          setClauses.push(`band_collected_by_name = NULLIF($${idx}, '')`);
          queryParams.push(collectorName);
          idx++;
          setClauses.push(`band_collected_by_phone = NULLIF($${idx}, '')`);
          queryParams.push(collectorPhone);
          idx++;
        }
      } else {
        setClauses.push(`band_handed_over_at = NULL`);
        setClauses.push(`band_handed_over_by = NULL`);
        setClauses.push(`band_collected_by_type = NULL`);
        setClauses.push(`band_collected_by_name = NULL`);
        setClauses.push(`band_collected_by_phone = NULL`);
      }
    }

    const sql = `
      UPDATE camp_registrations
      SET ${setClauses.join(', ')}
      WHERE camp_id = $1
        AND id = ANY($2::uuid[])
        AND COALESCE(is_cancelled, false) = false
      RETURNING id, checked_in, checked_in_at, band_handed_over, band_handed_over_at, band_handed_over_by, band_collected_by_type, band_collected_by_name, band_collected_by_phone
    `;

    const res = await query(sql, queryParams);

    revalidatePath(`/dashboard/camp/registration-desk/${params.campId}`);
    revalidatePath(`/dashboard/admin/camps/${params.campId}/registrations`);

    return {
      success: true,
      updatedCount: res.rows.length,
      updatedRows: res.rows,
    };
  } catch (error: any) {
    console.error('updateRegistrationDeskStatusAction error:', error);
    return { success: false, error: error.message || 'Failed to update participant status.' };
  }
}
