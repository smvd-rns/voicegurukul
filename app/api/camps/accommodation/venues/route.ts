import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import { isCampManagerialUser } from '@/lib/utils/roles';

async function requireManager(req: NextRequest, campId?: string) {
  const sessionUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
  if (!sessionUser?.id) {
    return { error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }) };
  }
  const userRes = await query('SELECT role FROM users WHERE id = $1', [sessionUser.id]);
  const campRes = campId ? await query('SELECT payment_config FROM camps WHERE id = $1', [campId]) : { rows: [] };
  const allowedRoles = campRes.rows[0]?.payment_config?.allowed_managerial_roles;
  if (userRes.rows.length === 0 || !isCampManagerialUser(userRes.rows[0]?.role, allowedRoles)) {
    return { error: NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 }) };
  }
  return { userId: sessionUser.id };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const campId = searchParams.get('campId');
    if (!campId) {
      return NextResponse.json({ success: false, error: 'campId is required' }, { status: 400 });
    }

    const auth = await requireManager(req, campId);
    if (auth.error) return auth.error;

    const [venuesRes, unitsRes] = await Promise.all([
      query(
        `SELECT * FROM camp_accommodation_venues WHERE camp_id = $1 ORDER BY created_at ASC`,
        [campId]
      ),
      query(
        `SELECT u.*,
                COUNT(a.id)::int AS occupied_count
         FROM camp_accommodation_units u
         LEFT JOIN camp_accommodation_allotments a ON a.unit_id = u.id
         WHERE u.camp_id = $1
         GROUP BY u.id
         ORDER BY u.unit_name ASC`,
        [campId]
      ),
    ]);

    return NextResponse.json({
      success: true,
      venues: venuesRes.rows,
      units: unitsRes.rows,
    });
  } catch (err: any) {
    console.error('Error fetching accommodation venues:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, campId } = body;
    if (!campId) {
      return NextResponse.json({ success: false, error: 'campId is required' }, { status: 400 });
    }

    const auth = await requireManager(req, campId);
    if (auth.error) return auth.error;

    if (action === 'create_venue') {
      const { name, venueType, locationAddress, mapUrl, contactName, contactPhone, genderPolicy, notes } = body;
      if (!name?.trim()) {
        return NextResponse.json({ success: false, error: 'Venue name is required' }, { status: 400 });
      }
      const res = await query(
        `INSERT INTO camp_accommodation_venues
           (camp_id, name, venue_type, location_address, map_url, contact_name, contact_phone, gender_policy, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          campId,
          name.trim(),
          venueType || 'hostel',
          locationAddress?.trim() || null,
          mapUrl?.trim() || null,
          contactName?.trim() || null,
          contactPhone?.trim() || null,
          genderPolicy || 'mixed',
          notes?.trim() || null,
        ]
      );
      return NextResponse.json({ success: true, venue: res.rows[0] });
    }

    if (action === 'create_unit') {
      const { venueId, unitName, unitType, floor, capacity, genderPolicy, amenities } = body;
      if (!venueId || !unitName?.trim()) {
        return NextResponse.json({ success: false, error: 'venueId and unitName are required' }, { status: 400 });
      }
      const res = await query(
        `INSERT INTO camp_accommodation_units
           (camp_id, venue_id, unit_name, unit_type, floor, capacity, gender_policy, amenities)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *, 0::int AS occupied_count`,
        [
          campId,
          venueId,
          unitName.trim(),
          unitType || 'room',
          floor?.trim() || null,
          Math.max(1, Number(capacity) || 1),
          genderPolicy || 'mixed',
          amenities?.trim() || null,
        ]
      );
      return NextResponse.json({ success: true, unit: res.rows[0] });
    }

    if (action === 'bulk_create_units') {
      const { venueId, prefix, startNumber, endNumber, unitType, floor, capacity, genderPolicy, amenities } = body;
      const start = Number(startNumber);
      const end = Number(endNumber);
      if (!venueId || isNaN(start) || isNaN(end) || end < start || end - start > 200) {
        return NextResponse.json({ success: false, error: 'Valid venueId and range (max 200 units) required' }, { status: 400 });
      }
      const cap = Math.max(1, Number(capacity) || 1);
      const cleanPrefix = (prefix ?? 'Room ').toString();
      const created: any[] = [];
      for (let n = start; n <= end; n++) {
        const res = await query(
          `INSERT INTO camp_accommodation_units
             (camp_id, venue_id, unit_name, unit_type, floor, capacity, gender_policy, amenities)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING *, 0::int AS occupied_count`,
          [
            campId,
            venueId,
            `${cleanPrefix}${n}`,
            unitType || 'room',
            floor?.trim() || null,
            cap,
            genderPolicy || 'mixed',
            amenities?.trim() || null,
          ]
        );
        created.push(res.rows[0]);
      }
      return NextResponse.json({ success: true, units: created, count: created.length });
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    console.error('Error in accommodation venues POST:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const campId = searchParams.get('campId');
    const venueId = searchParams.get('venueId');
    const unitId = searchParams.get('unitId');

    if (!campId) {
      return NextResponse.json({ success: false, error: 'campId is required' }, { status: 400 });
    }
    const auth = await requireManager(req, campId);
    if (auth.error) return auth.error;

    if (unitId) {
      await query('DELETE FROM camp_accommodation_units WHERE id = $1 AND camp_id = $2', [unitId, campId]);
      return NextResponse.json({ success: true });
    }
    if (venueId) {
      await query('DELETE FROM camp_accommodation_venues WHERE id = $1 AND camp_id = $2', [venueId, campId]);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'venueId or unitId is required' }, { status: 400 });
  } catch (err: any) {
    console.error('Error deleting accommodation venue/unit:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, campId } = body;
    if (!campId) {
      return NextResponse.json({ success: false, error: 'campId is required' }, { status: 400 });
    }

    const auth = await requireManager(req, campId);
    if (auth.error) return auth.error;

    if (action === 'update_venue') {
      const { venueId, name, venueType, locationAddress, mapUrl, contactName, contactPhone, genderPolicy, notes } = body;
      if (!venueId || !name?.trim()) {
        return NextResponse.json({ success: false, error: 'venueId and name are required' }, { status: 400 });
      }
      const res = await query(
        `UPDATE camp_accommodation_venues
         SET name = $1,
             venue_type = $2,
             location_address = $3,
             map_url = $4,
             contact_name = $5,
             contact_phone = $6,
             gender_policy = $7,
             notes = $8
         WHERE id = $9 AND camp_id = $10
         RETURNING *`,
        [
          name.trim(),
          venueType || 'hostel',
          locationAddress?.trim() || null,
          mapUrl?.trim() || null,
          contactName?.trim() || null,
          contactPhone?.trim() || null,
          genderPolicy || 'mixed',
          notes?.trim() || null,
          venueId,
          campId,
        ]
      );
      return NextResponse.json({ success: true, venue: res.rows[0] });
    }

    if (action === 'update_unit') {
      const { unitId, unitName, unitType, floor, capacity, genderPolicy, amenities } = body;
      if (!unitId || !unitName?.trim()) {
        return NextResponse.json({ success: false, error: 'unitId and unitName are required' }, { status: 400 });
      }
      const res = await query(
        `UPDATE camp_accommodation_units
         SET unit_name = $1,
             unit_type = $2,
             floor = $3,
             capacity = $4,
             gender_policy = $5,
             amenities = $6
         WHERE id = $7 AND camp_id = $8
         RETURNING *`,
        [
          unitName.trim(),
          unitType || 'room',
          floor?.trim() || null,
          Math.max(1, Number(capacity) || 1),
          genderPolicy || 'mixed',
          amenities?.trim() || null,
          unitId,
          campId,
        ]
      );
      return NextResponse.json({ success: true, unit: res.rows[0] });
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    console.error('Error updating accommodation venue/unit:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}
