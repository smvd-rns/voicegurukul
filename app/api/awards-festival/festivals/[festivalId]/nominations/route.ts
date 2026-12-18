import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import {
  getAwardsAuthContext,
  getCenterInmateAndNomineePool,
  isCenterEligibleForFestival,
  resolveQuotaLimit,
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
        { error: 'Forbidden: Only Project Advisor / Project Manager / Acting Manager can select awards' },
        { status: 403 }
      );
    }

    const rl = await checkRateLimit(request, ctx.user.id, {
      action: 'awards_nominations_write',
      limit: 90,
      windowMs: 60_000,
      blockDurationMs: 60_000,
    });
    if (rl.blocked) {
      return NextResponse.json({ error: rl.message || 'Too many requests' }, { status: 429 });
    }

    const { festivalId } = params;
    const body = await request.json();
    const {
      centerName,
      awardId,
      nomineeUserId,
      videoUrl,
      videoDriveFileId,
      videoFileName,
      glorificationText,
      notes,
    } = body;

    if (!centerName || !awardId || !nomineeUserId) {
      return NextResponse.json(
        { error: 'centerName, awardId, and nomineeUserId are required' },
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
        return NextResponse.json({ error: 'This festival is no longer active' }, { status: 400 });
      }
      const managesCenter = ctx.managedCenters.some((mc) => isCenterMatch(mc.name, centerName));
      if (!managesCenter) {
        return NextResponse.json({ error: 'Forbidden: You do not manage this center' }, { status: 403 });
      }
    }

    if (!isCenterEligibleForFestival(centerName, festival.eligible_centers)) {
      return NextResponse.json(
        { error: 'This center is not selected for this Awards Festival' },
        { status: 403 }
      );
    }

    const awardRes = await query(
      `SELECT id FROM festival_awards WHERE id = $1 AND festival_id = $2 AND is_active = TRUE`,
      [awardId, festivalId]
    );
    if (awardRes.rows.length === 0) {
      return NextResponse.json({ error: 'Selected award not found or inactive' }, { status: 404 });
    }

    // Canonical center name from festival.eligible_centers if possible
    const canonicalCenterName =
      (Array.isArray(festival.eligible_centers)
        ? festival.eligible_centers.find((c: string) => isCenterMatch(c, centerName))
        : null) || centerName;

    // 1. Compute live current inmate count (NO alumni) and selectable pool (current + alumni)
    const { inmateCount, nominees } = await getCenterInmateAndNomineePool(canonicalCenterName);
    const nomineeMatch = nominees.find((n) => n.id === String(nomineeUserId));
    if (!nomineeMatch) {
      return NextResponse.json(
        { error: 'Selected devotee is not an approved current inmate or alumni of this center' },
        { status: 400 }
      );
    }

    const allowedQuota = resolveQuotaLimit(inmateCount, festival.quota_rules);

    // 2. Fetch existing nominations for this festival + center
    const existingRes = await query(
      `SELECT * FROM festival_award_nominations WHERE festival_id = $1`,
      [festivalId]
    );
    const centerNominations = existingRes.rows.filter((n: any) =>
      isCenterMatch(n.center_name, canonicalCenterName)
    );

    if (centerNominations.length >= allowedQuota) {
      return NextResponse.json(
        {
          error: `Center quota reached (${centerNominations.length}/${allowedQuota} awards allowed for ${inmateCount} current VOICE inmates).`,
        },
        { status: 400 }
      );
    }

    // Prevent identical (award + devotee) duplicate in the same center
    const exactDuplicate = centerNominations.some(
      (n: any) => String(n.award_id) === String(awardId) && String(n.nominee_user_id) === String(nomineeUserId)
    );
    if (exactDuplicate) {
      return NextResponse.json(
        { error: 'This devotee has already been assigned this award in your center.' },
        { status: 400 }
      );
    }

    // Enforce festival combination rules configured by Superadmin
    if (!festival.allow_multiple_awards_per_user) {
      const userAlreadyAwarded = centerNominations.some(
        (n: any) => String(n.nominee_user_id) === String(nomineeUserId)
      );
      if (userAlreadyAwarded) {
        return NextResponse.json(
          { error: 'This festival allows only one award per devotee.' },
          { status: 400 }
        );
      }
    }

    if (!festival.allow_multiple_users_per_award) {
      const awardAlreadyAssigned = centerNominations.some(
        (n: any) => String(n.award_id) === String(awardId)
      );
      if (awardAlreadyAssigned) {
        return NextResponse.json(
          { error: 'This award has already been assigned to a devotee in your center.' },
          { status: 400 }
        );
      }
    }

    if (!ctx.isSuperAdmin && (festival.require_glorification_video || festival.require_glorification_text)) {
      const hasVideo = Boolean(videoDriveFileId);
      const hasText = Boolean(String(glorificationText || '').trim());
      if (!hasVideo && !hasText) {
        return NextResponse.json(
          { error: 'Please provide either a glorification video or glorification text before submitting.' },
          { status: 400 }
        );
      }
    }

    const insertRes = await query(
      `INSERT INTO festival_award_nominations (
        festival_id, award_id, center_name, nominee_user_id, nominee_type,
        selected_by, inmate_count_snapshot, allowed_quota_snapshot,
        video_url, video_drive_file_id, video_file_name, video_uploaded_at, glorification_text, notes
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8,
        $9, $10, $11, $12, $13, $14
      ) RETURNING *`,
      [
        festivalId,
        awardId,
        canonicalCenterName,
        nomineeUserId,
        nomineeMatch.nominee_type,
        ctx.user.id,
        inmateCount,
        allowedQuota,
        videoUrl || null,
        videoDriveFileId || null,
        videoFileName || null,
        videoDriveFileId ? new Date().toISOString() : null,
        glorificationText ? String(glorificationText).trim() : null,
        notes || null,
      ]
    );

    return NextResponse.json({ success: true, nomination: insertRes.rows[0] }, { status: 201 });
  } catch (error: any) {
    console.error('Create Nomination Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to save selection' }, { status: 500 });
  }
}

export async function PATCH(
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
    const body = await request.json();
    const { nominationId, videoUrl, videoDriveFileId, videoFileName, glorificationText, notes } = body;

    if (!nominationId) {
      return NextResponse.json({ error: 'nominationId is required' }, { status: 400 });
    }

    const nomRes = await query(
      `SELECT * FROM festival_award_nominations WHERE id = $1 AND festival_id = $2`,
      [nominationId, festivalId]
    );
    if (nomRes.rows.length === 0) {
      return NextResponse.json({ error: 'Nomination not found' }, { status: 404 });
    }
    const existing = nomRes.rows[0];

    if (!ctx.isSuperAdmin) {
      const managesCenter = ctx.managedCenters.some((mc) =>
        isCenterMatch(mc.name, existing.center_name)
      );
      if (!managesCenter) {
        return NextResponse.json({ error: 'Forbidden: You do not manage this center' }, { status: 403 });
      }
    }

    const updatedRes = await query(
      `UPDATE festival_award_nominations SET
        video_url = $1,
        video_drive_file_id = $2,
        video_file_name = $3,
        video_uploaded_at = $4,
        glorification_text = $5,
        notes = $6,
        updated_at = NOW()
      WHERE id = $7 AND festival_id = $8
      RETURNING *`,
      [
        videoUrl !== undefined ? videoUrl : existing.video_url,
        videoDriveFileId !== undefined ? videoDriveFileId : existing.video_drive_file_id,
        videoFileName !== undefined ? videoFileName : existing.video_file_name,
        videoDriveFileId ? new Date().toISOString() : existing.video_uploaded_at,
        glorificationText !== undefined ? glorificationText : existing.glorification_text,
        notes !== undefined ? notes : existing.notes,
        nominationId,
        festivalId,
      ]
    );

    return NextResponse.json({ success: true, nomination: updatedRes.rows[0] });
  } catch (error: any) {
    console.error('Update Nomination Video Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update nomination' }, { status: 500 });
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
    const nominationId = url.searchParams.get('nominationId');
    if (!nominationId) {
      return NextResponse.json({ error: 'nominationId is required' }, { status: 400 });
    }

    const nomRes = await query(
      `SELECT * FROM festival_award_nominations WHERE id = $1 AND festival_id = $2`,
      [nominationId, festivalId]
    );
    if (nomRes.rows.length === 0) {
      return NextResponse.json({ error: 'Nomination not found' }, { status: 404 });
    }
    const existing = nomRes.rows[0];

    if (!ctx.isSuperAdmin) {
      const managesCenter = ctx.managedCenters.some((mc) =>
        isCenterMatch(mc.name, existing.center_name)
      );
      if (!managesCenter) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    await query(
      `DELETE FROM festival_award_nominations WHERE id = $1 AND festival_id = $2`,
      [nominationId, festivalId]
    );
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Delete Nomination Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to remove selection' }, { status: 500 });
  }
}
