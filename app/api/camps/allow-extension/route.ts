import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import { ensureCampExtensionSchema } from '@/lib/camps/extension';
import { sendCampExtensionAllowedEmail } from '@/lib/utils/email';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const authUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!authUser?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const userRes = await query('SELECT id, role FROM users WHERE id = $1 LIMIT 1', [authUser.id]);
    if (userRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const rawRole = userRes.rows[0].role;
    const isSuperAdmin = Array.isArray(rawRole)
      ? rawRole.some((r: any) => Number(r) === 8 || String(r).toLowerCase() === 'super_admin')
      : Number(rawRole) === 8 || String(rawRole).toLowerCase() === 'super_admin';

    if (!isSuperAdmin) {
      return NextResponse.json(
        { success: false, error: 'Only Super Admin can allow camp date modifications.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      registrationId,
      registrationIds,
      groupId,
      campId,
      allow = true,
      mode = 'modify',
    } = body || {};

    const cleanMode: 'extend' | 'modify' = mode === 'extend' ? 'extend' : 'modify';
    const shouldAllow = Boolean(allow);

    let targetIds: string[] = [];
    if (Array.isArray(registrationIds) && registrationIds.length > 0) {
      targetIds = Array.from(new Set(registrationIds.map((id: any) => String(id).trim()).filter(Boolean)));
    } else if (registrationId) {
      targetIds = [String(registrationId).trim()];
    }

    await ensureCampExtensionSchema();

    let regRes;
    if (targetIds.length > 0) {
      regRes = await query(
        `SELECT r.*, c.title AS camp_title, c.slug AS camp_slug
         FROM camp_registrations r
         JOIN camps c ON c.id = r.camp_id
         WHERE r.id = ANY($1::uuid[])`,
        [targetIds]
      );
    } else if (groupId) {
      regRes = await query(
        `SELECT r.*, c.title AS camp_title, c.slug AS camp_slug
         FROM camp_registrations r
         JOIN camps c ON c.id = r.camp_id
         WHERE r.group_id = $1 ${campId ? 'AND r.camp_id = $2' : ''}`,
        campId ? [String(groupId), String(campId)] : [String(groupId)]
      );
    } else {
      return NextResponse.json(
        { success: false, error: 'registrationId, registrationIds, or groupId is required' },
        { status: 400 }
      );
    }

    if (regRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'No matching registrations found' }, { status: 404 });
    }

    const eligibleRegs = regRes.rows.filter((reg: any) => {
      if (reg.is_cancelled) return false;
      const statusLower = String(reg.payment_status || '').toLowerCase();
      const methodUpper = String(reg.payment_method || '').toUpperCase();
      return ['completed', 'paid', 'free', 'role_waiver'].includes(statusLower) || methodUpper === 'FREE';
    });

    if (eligibleRegs.length === 0) {
      const firstReg = regRes.rows[0];
      if (firstReg.is_cancelled) {
        return NextResponse.json(
          { success: false, error: 'Cannot enable date modification for cancelled pass(es).' },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { success: false, error: 'Date modification can only be enabled for confirmed/paid registrations.' },
        { status: 400 }
      );
    }

    const eligibleIds = eligibleRegs.map((r: any) => r.id);

    const updateRes = await query(
      `UPDATE camp_registrations
       SET extension_allowed = $1,
           date_modification_mode = CASE WHEN $1 THEN $2 ELSE date_modification_mode END,
           extension_allowed_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
           extension_allowed_by = CASE WHEN $1 THEN $3 ELSE NULL END,
           updated_at = NOW()
       WHERE id = ANY($4::uuid[])
       RETURNING *`,
      [shouldAllow, cleanMode, authUser.id, eligibleIds]
    );

    let emailSentCount = 0;
    let emailError: string | undefined;
    if (shouldAllow) {
      // Group notifications by recipient email so batch actions send 1 clean summary email per recipient
      const byEmail = new Map<string, any[]>();
      for (const reg of eligibleRegs) {
        const targetEmail = (reg.submitted_by_email || reg.email || '').trim().toLowerCase();
        if (!targetEmail) continue;
        const list = byEmail.get(targetEmail) || [];
        list.push(reg);
        byEmail.set(targetEmail, list);
      }

      const forwardedHost = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
      const forwardedProto = req.headers.get('x-forwarded-proto') || 'https';
      const requestOrigin =
        forwardedHost && !forwardedHost.includes('localhost') && !forwardedHost.includes('127.0.0.1')
          ? `${forwardedProto}://${forwardedHost}`
          : '';
      const origin = (
        process.env.NEXT_PUBLIC_APP_URL ||
        process.env.NEXT_PUBLIC_SITE_URL ||
        requestOrigin ||
        'https://voicegurukul.com'
      ).replace(/\/$/, '');
      for (const [targetEmail, regsForEmail] of byEmail.entries()) {
        try {
          const primary = regsForEmail[0];
          const participantNames = regsForEmail.map((r: any) => r.participant_name || 'Devotee');
          const emailRes = await sendCampExtensionAllowedEmail({
            userEmail: targetEmail,
            participantName: regsForEmail.length > 1 ? (primary.poc_name || primary.participant_name || 'Devotee') : (primary.participant_name || primary.poc_name || 'Devotee'),
            participantNames,
            campTitle: primary.camp_title || 'Camp',
            currentFirstMealDate: primary.first_meal_date,
            currentFirstMealType: primary.first_meal_type,
            currentLastMealDate: primary.last_meal_date,
            currentLastMealType: primary.last_meal_type,
            campDashboardUrl: `${origin}/dashboard/camp`,
            mode: cleanMode,
          });
          if (emailRes) emailSentCount++;
        } catch (err: any) {
          emailError = err?.message || 'Failed to send email';
          console.warn('[allow-extension] email send failed:', err);
        }
      }
    }

    return NextResponse.json({
      success: true,
      count: updateRes.rows.length,
      skippedCount: regRes.rows.length - eligibleRegs.length,
      registration: updateRes.rows[0],
      registrations: updateRes.rows,
      emailSent: emailSentCount > 0,
      emailSentCount,
      emailError,
    });
  } catch (error: any) {
    console.error('[allow-extension] error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
