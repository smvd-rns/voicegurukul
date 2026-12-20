import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import { isCampManagerialUser } from '@/lib/utils/roles';

const ACCOMMODATION_ALLOCATION_PERMISSIONS = [
  'attendance',
  'registration_desk',
  'both',
  'payment_approvals',
] as const;

/**
 * Verifies that the caller can view/manage camp accommodation venues, rooms, and allotments.
 * Allows camp managerial roles as well as users granted attendance or registration access
 * via `camp_admin_allocations` for the target camp.
 */
export async function requireAccommodationAccess(req: NextRequest, campId?: string) {
  const sessionUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
  if (!sessionUser?.id) {
    return { error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }) };
  }

  const userRes = await query('SELECT role FROM users WHERE id = $1', [sessionUser.id]);
  if (userRes.rows.length === 0) {
    return { error: NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 }) };
  }

  const campRes = campId
    ? await query('SELECT payment_config FROM camps WHERE id = $1', [campId])
    : { rows: [] };
  const allowedRoles = campRes.rows[0]?.payment_config?.allowed_managerial_roles;

  if (isCampManagerialUser(userRes.rows[0]?.role, allowedRoles)) {
    return { userId: sessionUser.id };
  }

  if (campId) {
    const allocRes = await query(
      `SELECT 1
       FROM camp_admin_allocations
       WHERE user_id = $1
         AND camp_id = $2
         AND permission_type = ANY($3::text[])
       LIMIT 1`,
      [sessionUser.id, campId, ACCOMMODATION_ALLOCATION_PERMISSIONS]
    );
    if (allocRes.rows.length > 0) {
      return { userId: sessionUser.id };
    }
  }

  return { error: NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 }) };
}
