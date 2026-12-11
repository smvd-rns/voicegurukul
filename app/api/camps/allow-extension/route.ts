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
        { success: false, error: 'Only Super Admin can allow camp date extensions.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { registrationId, allow = true } = body || {};
    if (!registrationId) {
      return NextResponse.json(
        { success: false, error: 'registrationId is required' },
        { status: 400 }
      );
    }

    await ensureCampExtensionSchema();

    const regRes = await query(
      `SELECT r.*, c.title AS camp_title, c.slug AS camp_slug
       FROM camp_registrations r
       JOIN camps c ON c.id = r.camp_id
       WHERE r.id = $1
       LIMIT 1`,
      [registrationId]
    );

    if (regRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Registration not found' }, { status: 404 });
    }

    const reg = regRes.rows[0];
    if (reg.is_cancelled) {
      return NextResponse.json(
        { success: false, error: 'Cannot enable date extension for a cancelled pass.' },
        { status: 400 }
      );
    }

    const statusLower = String(reg.payment_status || '').toLowerCase();
    if (statusLower !== 'completed' && statusLower !== 'paid') {
      return NextResponse.json(
        { success: false, error: 'Date extension can only be enabled for confirmed/paid registrations.' },
        { status: 400 }
      );
    }

    const shouldAllow = Boolean(allow);
    const updateRes = await query(
      `UPDATE camp_registrations
       SET extension_allowed = $1,
           extension_allowed_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
           extension_allowed_by = CASE WHEN $1 THEN $2 ELSE NULL END,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [shouldAllow, authUser.id, registrationId]
    );

    let emailSent = false;
    let emailError: string | undefined;
    if (shouldAllow) {
      const targetEmail = (reg.email || reg.submitted_by_email || '').trim();
      if (targetEmail) {
        try {
          const origin = req.nextUrl?.origin || process.env.NEXT_PUBLIC_APP_URL || 'https://voicegurukul.com';
          const emailRes = await sendCampExtensionAllowedEmail({
            userEmail: targetEmail,
            participantName: reg.participant_name || reg.poc_name || 'Devotee',
            campTitle: reg.camp_title || 'Camp',
            currentFirstMealDate: reg.first_meal_date,
            currentFirstMealType: reg.first_meal_type,
            currentLastMealDate: reg.last_meal_date,
            currentLastMealType: reg.last_meal_type,
            campDashboardUrl: `${origin}/dashboard/camp`,
          });
          emailSent = Boolean(emailRes);
        } catch (err: any) {
          emailError = err?.message || 'Failed to send email';
          console.warn('[allow-extension] email send failed:', err);
        }
      }
    }

    return NextResponse.json({
      success: true,
      registration: updateRes.rows[0],
      emailSent,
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
