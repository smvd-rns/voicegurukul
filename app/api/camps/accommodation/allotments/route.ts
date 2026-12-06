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
    const registrationId = searchParams.get('registrationId');

    // Public/Pass mode: fetch single devotee's allotment for their Camp Pass
    if (registrationId) {
      const res = await query(
        `SELECT a.id, a.registration_id, a.unit_id, a.bed_label, a.center_name, a.allotted_at,
                u.unit_name, u.unit_type, u.floor, u.amenities,
                v.name AS venue_name, v.venue_type, v.location_address, v.map_url,
                v.contact_name, v.contact_phone
         FROM camp_accommodation_allotments a
         JOIN camp_accommodation_units u ON u.id = a.unit_id
         JOIN camp_accommodation_venues v ON v.id = u.venue_id
         WHERE a.registration_id = $1
         LIMIT 1`,
        [registrationId]
      );
      return NextResponse.json({ success: true, allotment: res.rows[0] || null });
    }

    if (!campId) {
      return NextResponse.json({ success: false, error: 'campId or registrationId is required' }, { status: 400 });
    }

    const auth = await requireManager(req, campId);
    if (auth.error) return auth.error;

    const res = await query(
      `SELECT a.id, a.registration_id, a.unit_id, a.bed_label, a.center_name, a.allotted_at,
              u.unit_name, u.unit_type, u.floor, u.amenities,
              v.id AS venue_id, v.name AS venue_name, v.venue_type, v.location_address, v.map_url,
              v.contact_name, v.contact_phone
       FROM camp_accommodation_allotments a
       JOIN camp_accommodation_units u ON u.id = a.unit_id
       JOIN camp_accommodation_venues v ON v.id = u.venue_id
       WHERE a.camp_id = $1`,
      [campId]
    );

    return NextResponse.json({ success: true, allotments: res.rows });
  } catch (err: any) {
    console.error('Error fetching allotments:', err);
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

    if (action === 'allot_single' || action === 'allot_bulk') {
      const regIds: string[] = action === 'allot_single'
        ? (body.registrationId ? [body.registrationId] : [])
        : (Array.isArray(body.registrationIds) ? body.registrationIds : []);
      const { unitId, allowOverfill, bedLabel } = body;

      if (!unitId || regIds.length === 0) {
        return NextResponse.json({ success: false, error: 'unitId and registrationId(s) are required' }, { status: 400 });
      }

      const unitRes = await query(
        `SELECT u.id, u.capacity,
                COUNT(a.id)::int AS occupied_count
         FROM camp_accommodation_units u
         LEFT JOIN camp_accommodation_allotments a ON a.unit_id = u.id
         WHERE u.id = $1 AND u.camp_id = $2
         GROUP BY u.id`,
        [unitId, campId]
      );

      if (unitRes.rows.length === 0) {
        return NextResponse.json({ success: false, error: 'Unit not found for this camp' }, { status: 404 });
      }

      const unit = unitRes.rows[0];
      const remaining = Math.max(0, Number(unit.capacity) - Number(unit.occupied_count));
      const toAssign = allowOverfill ? regIds : regIds.slice(0, remaining);

      if (toAssign.length === 0 && !allowOverfill) {
        return NextResponse.json({
          success: false,
          error: 'This room/dormitory is already full. Choose another unit or enable Allow Overfill.',
        }, { status: 409 });
      }

      // Snapshot centers from camp_registrations
      const regsRes = await query(
        `SELECT id, COALESCE(NULLIF(TRIM(current_center), ''), NULLIF(TRIM(voice_name), ''), 'Central VOICE') AS center_name
         FROM camp_registrations
         WHERE camp_id = $1 AND id = ANY($2::uuid[])`,
        [campId, toAssign]
      );

      for (const r of regsRes.rows) {
        await query(
          `INSERT INTO camp_accommodation_allotments (camp_id, registration_id, unit_id, center_name, bed_label, allotted_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (registration_id)
           DO UPDATE SET unit_id = EXCLUDED.unit_id,
                         center_name = EXCLUDED.center_name,
                         bed_label = EXCLUDED.bed_label,
                         allotted_by = EXCLUDED.allotted_by,
                         allotted_at = NOW()`,
          [campId, r.id, unitId, r.center_name, bedLabel || null, auth.userId]
        );
      }

      return NextResponse.json({
        success: true,
        allottedCount: regsRes.rows.length,
        skippedCount: regIds.length - regsRes.rows.length,
      });
    }

    // Auto-split across multiple units/rooms sequentially up to each unit's remaining capacity
    if (action === 'auto_allot_units') {
      const regIds: string[] = Array.isArray(body.registrationIds) ? body.registrationIds : [];
      const unitIds: string[] = Array.isArray(body.unitIds) ? body.unitIds : [];
      if (regIds.length === 0 || unitIds.length === 0) {
        return NextResponse.json({ success: false, error: 'registrationIds and unitIds are required' }, { status: 400 });
      }

      const unitsRes = await query(
        `SELECT u.id, u.capacity,
                COUNT(a.id)::int AS occupied_count
         FROM camp_accommodation_units u
         LEFT JOIN camp_accommodation_allotments a ON a.unit_id = u.id
         WHERE u.camp_id = $1 AND u.id = ANY($2::uuid[])
         GROUP BY u.id
         ORDER BY u.unit_name ASC`,
        [campId, unitIds]
      );

      const regsRes = await query(
        `SELECT id, COALESCE(NULLIF(TRIM(current_center), ''), NULLIF(TRIM(voice_name), ''), 'Central VOICE') AS center_name
         FROM camp_registrations
         WHERE camp_id = $1 AND id = ANY($2::uuid[])`,
        [campId, regIds]
      );

      const regMap = new Map<string, string>(regsRes.rows.map((r: any) => [r.id, r.center_name]));
      let regCursor = 0;
      let allottedCount = 0;

      for (const u of unitsRes.rows) {
        let free = Math.max(0, Number(u.capacity) - Number(u.occupied_count));
        while (free > 0 && regCursor < regIds.length) {
          const rid = regIds[regCursor++];
          const centerName = regMap.get(rid) || 'Central VOICE';
          await query(
            `INSERT INTO camp_accommodation_allotments (camp_id, registration_id, unit_id, center_name, allotted_by)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (registration_id)
             DO UPDATE SET unit_id = EXCLUDED.unit_id,
                           center_name = EXCLUDED.center_name,
                           allotted_by = EXCLUDED.allotted_by,
                           allotted_at = NOW()`,
            [campId, rid, u.id, centerName, auth.userId]
          );
          free--;
          allottedCount++;
        }
        if (regCursor >= regIds.length) break;
      }

      return NextResponse.json({
        success: true,
        allottedCount,
        skippedCount: regIds.length - allottedCount,
      });
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    console.error('Error in accommodation allotments POST:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const campId = searchParams.get('campId');
    const registrationId = searchParams.get('registrationId');
    const centerName = searchParams.get('centerName');
    const unitId = searchParams.get('unitId');

    if (!campId || (!registrationId && !centerName)) {
      return NextResponse.json({ success: false, error: 'campId and (registrationId or centerName) are required' }, { status: 400 });
    }

    const auth = await requireManager(req, campId);
    if (auth.error) return auth.error;

    if (registrationId) {
      await query(
        'DELETE FROM camp_accommodation_allotments WHERE camp_id = $1 AND registration_id = $2',
        [campId, registrationId]
      );
    } else if (centerName && unitId) {
      await query(
        'DELETE FROM camp_accommodation_allotments WHERE camp_id = $1 AND center_name = $2 AND unit_id = $3',
        [campId, centerName, unitId]
      );
    } else if (centerName) {
      await query(
        'DELETE FROM camp_accommodation_allotments WHERE camp_id = $1 AND center_name = $2',
        [campId, centerName]
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('Error removing allotment:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}
