import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import {
  getAwardsAuthContext,
  getCenterInmateAndNomineePool,
  isCenterEligibleForFestival,
} from '@/lib/awards-festival/server';
import { isCenterMatch } from '@/lib/center-utils';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(
  request: Request,
  { params }: { params: { festivalId: string } }
) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    if (!ctx.isSuperAdmin && !ctx.isProjectManager) {
      return NextResponse.json(
        { error: 'Forbidden: Only Project Managers can submit devotee glories' },
        { status: 403 }
      );
    }

    const rl = await checkRateLimit(request, ctx.user.id, {
      action: 'awards_glories_write',
      limit: 90,
      windowMs: 60_000,
      blockDurationMs: 60_000,
    });
    if (rl.blocked) {
      return NextResponse.json({ error: rl.message || 'Too many requests' }, { status: 429 });
    }

    const { festivalId } = params;
    const { centerName, devoteeUserId, gloryText } = await request.json();

    if (!centerName || !devoteeUserId || !String(gloryText || '').trim()) {
      return NextResponse.json(
        { error: 'centerName, devoteeUserId, and gloryText are required' },
        { status: 400 }
      );
    }

    const fRes = await query(`SELECT * FROM award_festivals WHERE id = $1`, [festivalId]);
    if (fRes.rows.length === 0) {
      return NextResponse.json({ error: 'Festival not found' }, { status: 404 });
    }
    const festival = fRes.rows[0];

    if (!ctx.isSuperAdmin) {
      if (!festival.is_active) {
        return NextResponse.json({ error: 'This festival is inactive' }, { status: 400 });
      }
      const managesCenter = ctx.managedCenters.some((mc) => isCenterMatch(mc.name, centerName));
      if (!managesCenter) {
        return NextResponse.json({ error: 'Forbidden: You do not manage this center' }, { status: 403 });
      }
    }

    if (!isCenterEligibleForFestival(centerName, festival.eligible_centers)) {
      return NextResponse.json({ error: 'Center is not eligible for this festival' }, { status: 403 });
    }

    const canonicalCenterName =
      (Array.isArray(festival.eligible_centers)
        ? festival.eligible_centers.find((c: string) => isCenterMatch(c, centerName))
        : null) || centerName;

    const { nominees } = await getCenterInmateAndNomineePool(canonicalCenterName);
    const devotee = nominees.find((n) => n.id === String(devoteeUserId));
    if (!devotee) {
      return NextResponse.json(
        { error: 'Devotee is not an approved member/alumni of this center' },
        { status: 400 }
      );
    }

    const res = await query(
      `INSERT INTO festival_devotee_glories (
        festival_id, center_name, devotee_user_id, glory_text, updated_by
      ) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (festival_id, center_name, devotee_user_id)
      DO UPDATE SET
        glory_text = EXCLUDED.glory_text,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW()
      RETURNING *`,
      [festivalId, canonicalCenterName, devoteeUserId, String(gloryText).trim(), ctx.user.id]
    );

    return NextResponse.json({ success: true, glory: res.rows[0] });
  } catch (error: any) {
    console.error('Save Devotee Glory Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to save glory' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: { festivalId: string } }
) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!ctx.isSuperAdmin && !ctx.isProjectManager) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { festivalId } = params;
    const url = new URL(request.url);
    const gloryId = url.searchParams.get('gloryId');
    if (!gloryId) {
      return NextResponse.json({ error: 'gloryId is required' }, { status: 400 });
    }

    const existingRes = await query(
      `SELECT * FROM festival_devotee_glories WHERE id = $1 AND festival_id = $2`,
      [gloryId, festivalId]
    );
    if (existingRes.rows.length === 0) {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }
    const existing = existingRes.rows[0];

    if (!ctx.isSuperAdmin) {
      const managesCenter = ctx.managedCenters.some((mc) =>
        isCenterMatch(mc.name, existing.center_name)
      );
      if (!managesCenter) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    await query(`DELETE FROM festival_devotee_glories WHERE id = $1 AND festival_id = $2`, [
      gloryId,
      festivalId,
    ]);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Delete Devotee Glory Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete glory' }, { status: 500 });
  }
}
