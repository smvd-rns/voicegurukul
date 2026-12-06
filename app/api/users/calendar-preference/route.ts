import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import { VAISHNAVA_LOCATIONS } from '@/lib/utils/vaisnava-panchanga';

export const dynamic = 'force-dynamic';

let _colEnsured = false;
async function ensureCalendarPrefColumn() {
  if (_colEnsured) return;
  try {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS vaisnava_location_id TEXT`);
    _colEnsured = true;
  } catch {
    // ignore
  }
}

export async function GET(req: NextRequest) {
  try {
    const user = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    await ensureCalendarPrefColumn();
    const res = await query('SELECT vaisnava_location_id FROM users WHERE id = $1 LIMIT 1', [user.id]);
    const locationId = res.rows[0]?.vaisnava_location_id || null;
    return NextResponse.json({ success: true, locationId });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Failed to load preference' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const { locationId } = await req.json();
    const valid = VAISHNAVA_LOCATIONS.some((l) => l.id === locationId);
    if (!valid) {
      return NextResponse.json({ success: false, error: 'Invalid locationId' }, { status: 400 });
    }
    await ensureCalendarPrefColumn();
    await query('UPDATE users SET vaisnava_location_id = $1 WHERE id = $2', [locationId, user.id]);
    return NextResponse.json({ success: true, locationId });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Failed to save preference' }, { status: 500 });
  }
}
