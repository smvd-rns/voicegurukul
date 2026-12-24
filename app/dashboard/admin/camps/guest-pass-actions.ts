'use server';

import { revalidatePath } from 'next/cache';
import { query } from '@/lib/db';
import { getAuthUserFromCookies } from '@/lib/supabase/admin';
import { CampGuestPass } from '@/lib/camps/guest-passes';
import { ensureGuestPassesSchema } from '@/lib/camps/guest-passes-db';

async function verifySuperAdminAuth() {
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
  if (!isSuperAdmin) {
    throw new Error('Forbidden: Super Admin privileges required');
  }

  return user;
}

const VALID_MEAL_SLOTS = ['Breakfast', 'Lunch', 'Dinner', 'Milk'];

function sanitizeAllowedMeals(meals?: string[]): string[] {
  if (!Array.isArray(meals) || meals.length === 0) {
    return VALID_MEAL_SLOTS;
  }
  const filtered = meals.filter((m) => VALID_MEAL_SLOTS.includes(m));
  return filtered.length > 0 ? filtered : VALID_MEAL_SLOTS;
}

export async function getGuestPassesAction(): Promise<{
  success: boolean;
  guestPasses?: CampGuestPass[];
  error?: string;
}> {
  try {
    await verifySuperAdminAuth();
    await ensureGuestPassesSchema();

    const res = await query(`
      SELECT
        gp.id,
        gp.camp_id,
        c.title AS camp_title,
        gp.guest_name,
        gp.valid_from::text AS valid_from,
        gp.valid_to::text AS valid_to,
        gp.allowed_meals,
        gp.notes,
        gp.is_active,
        gp.meals_served,
        gp.created_by,
        gp.created_at::text AS created_at,
        gp.updated_at::text AS updated_at
      FROM camp_guest_passes gp
      LEFT JOIN camps c ON c.id = gp.camp_id
      ORDER BY gp.created_at DESC
    `);

    return { success: true, guestPasses: res.rows as CampGuestPass[] };
  } catch (error: any) {
    console.error('getGuestPassesAction error:', error);
    return { success: false, error: error.message };
  }
}

export async function createGuestPassAction(data: {
  camp_id?: string | null;
  guest_name: string;
  valid_from: string;
  valid_to: string;
  allowed_meals?: string[];
  notes?: string;
}): Promise<{
  success: boolean;
  guestPass?: CampGuestPass;
  error?: string;
}> {
  try {
    const user = await verifySuperAdminAuth();
    await ensureGuestPassesSchema();

    const campId = data.camp_id && data.camp_id.trim() ? data.camp_id.trim() : null;
    const guestName = (data.guest_name || '').trim();
    const validFrom = (data.valid_from || '').trim();
    const validTo = (data.valid_to || '').trim();

    if (!guestName) {
      return { success: false, error: 'Guest name is required.' };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(validTo)) {
      return { success: false, error: 'Valid From and Valid To dates are required.' };
    }
    if (validFrom > validTo) {
      return { success: false, error: 'Valid From date cannot be after Valid To date.' };
    }

    const allowedMeals = sanitizeAllowedMeals(data.allowed_meals);
    const notes = (data.notes || '').trim() || null;

    const res = await query(
      `
      WITH inserted AS (
        INSERT INTO camp_guest_passes (
          camp_id,
          guest_name,
          valid_from,
          valid_to,
          allowed_meals,
          notes,
          created_by
        )
        VALUES ($1::uuid, $2, $3::date, $4::date, $5::jsonb, $6, $7)
        RETURNING *
      )
      SELECT
        i.id,
        i.camp_id,
        c.title AS camp_title,
        i.guest_name,
        i.valid_from::text AS valid_from,
        i.valid_to::text AS valid_to,
        i.allowed_meals,
        i.notes,
        i.is_active,
        i.meals_served,
        i.created_by,
        i.created_at::text AS created_at,
        i.updated_at::text AS updated_at
      FROM inserted i
      LEFT JOIN camps c ON c.id = i.camp_id
      `,
      [campId, guestName, validFrom, validTo, JSON.stringify(allowedMeals), notes, user.id]
    );

    revalidatePath('/dashboard/admin/camps');
    return { success: true, guestPass: res.rows[0] as CampGuestPass };
  } catch (error: any) {
    console.error('createGuestPassAction error:', error);
    return { success: false, error: error.message };
  }
}

export async function updateGuestPassAction(
  id: string,
  data: {
    camp_id?: string | null;
    guest_name?: string;
    valid_from?: string;
    valid_to?: string;
    allowed_meals?: string[];
    notes?: string | null;
    is_active?: boolean;
  }
): Promise<{
  success: boolean;
  guestPass?: CampGuestPass;
  error?: string;
}> {
  try {
    await verifySuperAdminAuth();
    await ensureGuestPassesSchema();

    const existingRes = await query(
      `SELECT id, camp_id, guest_name, valid_from::text AS valid_from, valid_to::text AS valid_to, allowed_meals, notes, is_active FROM camp_guest_passes WHERE id = $1`,
      [id]
    );
    if (existingRes.rows.length === 0) {
      return { success: false, error: 'Guest pass not found.' };
    }
    const existing = existingRes.rows[0];

    const campId = data.camp_id !== undefined ? (data.camp_id && data.camp_id.trim() ? data.camp_id.trim() : null) : existing.camp_id;
    const guestName = data.guest_name !== undefined ? data.guest_name.trim() : existing.guest_name;
    const validFrom = data.valid_from !== undefined ? data.valid_from.trim() : existing.valid_from;
    const validTo = data.valid_to !== undefined ? data.valid_to.trim() : existing.valid_to;
    const allowedMeals = data.allowed_meals !== undefined ? sanitizeAllowedMeals(data.allowed_meals) : existing.allowed_meals;
    const notes = data.notes !== undefined ? (data.notes ? data.notes.trim() : null) : existing.notes;
    const isActive = data.is_active !== undefined ? Boolean(data.is_active) : existing.is_active;

    if (!guestName) {
      return { success: false, error: 'Guest name cannot be empty.' };
    }
    if (validFrom > validTo) {
      return { success: false, error: 'Valid From date cannot be after Valid To date.' };
    }

    const res = await query(
      `
      WITH updated AS (
        UPDATE camp_guest_passes
        SET camp_id = $2::uuid,
            guest_name = $3,
            valid_from = $4::date,
            valid_to = $5::date,
            allowed_meals = $6::jsonb,
            notes = $7,
            is_active = $8,
            updated_at = NOW()
        WHERE id = $1
        RETURNING *
      )
      SELECT
        u.id,
        u.camp_id,
        c.title AS camp_title,
        u.guest_name,
        u.valid_from::text AS valid_from,
        u.valid_to::text AS valid_to,
        u.allowed_meals,
        u.notes,
        u.is_active,
        u.meals_served,
        u.created_by,
        u.created_at::text AS created_at,
        u.updated_at::text AS updated_at
      FROM updated u
      LEFT JOIN camps c ON c.id = u.camp_id
      `,
      [id, campId, guestName, validFrom, validTo, JSON.stringify(allowedMeals), notes, isActive]
    );

    revalidatePath('/dashboard/admin/camps');
    return { success: true, guestPass: res.rows[0] as CampGuestPass };
  } catch (error: any) {
    console.error('updateGuestPassAction error:', error);
    return { success: false, error: error.message };
  }
}

export async function deleteGuestPassAction(id: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    await verifySuperAdminAuth();
    await ensureGuestPassesSchema();

    await query(`DELETE FROM camp_guest_passes WHERE id = $1`, [id]);
    revalidatePath('/dashboard/admin/camps');
    return { success: true };
  } catch (error: any) {
    console.error('deleteGuestPassAction error:', error);
    return { success: false, error: error.message };
  }
}
