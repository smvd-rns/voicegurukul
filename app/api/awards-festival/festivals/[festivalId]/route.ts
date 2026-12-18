import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import {
  getAwardsAuthContext,
  getCenterInmateAndNomineePool,
  isCenterEligibleForFestival,
  resolveQuotaLimit,
} from '@/lib/awards-festival/server';
import { getUserCurrentCenter, isCenterMatch } from '@/lib/center-utils';

export async function GET(
  request: Request,
  { params }: { params: { festivalId: string } }
) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { festivalId } = params;
    const url = new URL(request.url);
    const requestedCenter = url.searchParams.get('centerName');

    const fRes = await query(
      `SELECT *,
        TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
        TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date
       FROM award_festivals WHERE id = $1`,
      [festivalId]
    );
    if (fRes.rows.length === 0) {
      return NextResponse.json({ error: 'Festival not found' }, { status: 404 });
    }
    const festival = fRes.rows[0];

    const isViewer =
      ctx.isSuperAdmin ||
      ctx.hasGlobalViewerAccess ||
      ctx.scopedViewerFestivalIds.includes(String(festivalId));

    const pmMatchingCenters = ctx.isProjectManager
      ? ctx.managedCenters.filter((mc) => isCenterEligibleForFestival(mc.name, festival.eligible_centers))
      : [];
    const isEligiblePM = Boolean(festival.is_active) && pmMatchingCenters.length > 0;

    if (!isViewer && !isEligiblePM) {
      return NextResponse.json({ error: 'Forbidden: You do not have access to this festival' }, { status: 403 });
    }

    const awardsRes = await query(
      `SELECT * FROM festival_awards
       WHERE festival_id = $1
       ORDER BY sort_order ASC, created_at ASC`,
      [festivalId]
    );

    // Superadmin or delegated Viewer gets full live status across all eligible centers + all videos
    if (isViewer) {
      const nominationsRes = await query(
        `SELECT
          n.*,
          a.name AS award_name,
          a.amount AS award_amount,
          a.photo_url AS award_photo_url,
          u.name AS nominee_name,
          u.initiated_name AS nominee_initiated_name,
          u.email AS nominee_email,
          u.phone AS nominee_phone,
          u.profile_image AS nominee_profile_image,
          u.ashram AS nominee_ashram,
          sb.name AS selected_by_name
         FROM festival_award_nominations n
         JOIN festival_awards a ON a.id = n.award_id
         JOIN users u ON u.id = n.nominee_user_id
         LEFT JOIN users sb ON sb.id = n.selected_by
         WHERE n.festival_id = $1
         ORDER BY n.center_name ASC, n.created_at DESC`,
        [festivalId]
      );

      const gloriesRes = await query(
        `SELECT
          g.*,
          u.name AS devotee_name,
          u.initiated_name AS devotee_initiated_name,
          u.profile_image AS devotee_profile_image,
          u.ashram AS devotee_ashram,
          ub.name AS updated_by_name
         FROM festival_devotee_glories g
         JOIN users u ON u.id = g.devotee_user_id
         LEFT JOIN users ub ON ub.id = g.updated_by
         WHERE g.festival_id = $1
         ORDER BY g.center_name ASC, u.name ASC`,
        [festivalId]
      );

      const eligibleCenters: string[] = Array.isArray(festival.eligible_centers)
        ? festival.eligible_centers
        : [];

      // Single query to compute live current-inmate count per eligible center
      const approvedUsersRes = await query(
        `SELECT id, current_center, center, hierarchy
         FROM users
         WHERE verification_status = 'approved'`
      );

      const centerStatuses = eligibleCenters.map((cName) => {
        let inmateCount = 0;
        for (const u of approvedUsersRes.rows) {
          if (isCenterMatch(getUserCurrentCenter(u), cName)) {
            inmateCount += 1;
          }
        }
        const allowedQuota = resolveQuotaLimit(inmateCount, festival.quota_rules);
        const centerNoms = nominationsRes.rows.filter((n: any) =>
          isCenterMatch(n.center_name, cName)
        );
        const selectedCount = centerNoms.length;
        const videosUploadedCount = centerNoms.filter((n: any) => Boolean(n.video_drive_file_id)).length;
        const glorifiedNomsCount = centerNoms.filter(
          (n: any) => Boolean(n.video_drive_file_id) || Boolean(n.glorification_text?.trim())
        ).length;
        const requiresGlorification = Boolean(
          festival.require_glorification_video || festival.require_glorification_text
        );
        const videosPendingCount = requiresGlorification
          ? Math.max(0, selectedCount - glorifiedNomsCount)
          : 0;
        const glorifiedUserIds = new Set<string>();
        gloriesRes.rows.forEach((g: any) => {
          if (isCenterMatch(g.center_name, cName) && g.devotee_user_id) {
            glorifiedUserIds.add(String(g.devotee_user_id));
          }
        });
        centerNoms.forEach((n: any) => {
          if (
            (Boolean(n.video_drive_file_id) || Boolean(n.glorification_text?.trim())) &&
            n.nominee_user_id
          ) {
            glorifiedUserIds.add(String(n.nominee_user_id));
          }
        });
        const gloriesCount = glorifiedUserIds.size;

        let status: 'not_started' | 'in_progress' | 'completed' = 'not_started';
        if (selectedCount > 0) {
          const selectionDone = selectedCount >= allowedQuota && allowedQuota > 0;
          const glorificationDone = !requiresGlorification || glorifiedNomsCount >= selectedCount;
          status = selectionDone && glorificationDone ? 'completed' : 'in_progress';
        }

        return {
          centerName: cName,
          inmateCount,
          allowedQuota,
          selectedCount,
          videosUploadedCount,
          videosPendingCount,
          gloriesCount,
          status,
        };
      });

      // If user is also an eligible PM, include their center pool if requested
      let pmWorkspace: any = null;
      if (isEligiblePM) {
        const activeCenter =
          (requestedCenter &&
            pmMatchingCenters.find((mc) => isCenterMatch(mc.name, requestedCenter))?.name) ||
          pmMatchingCenters[0].name;
        const pool = await getCenterInmateAndNomineePool(activeCenter);
        pmWorkspace = {
          activeCenter,
          managedEligibleCenters: pmMatchingCenters,
          inmateCount: pool.inmateCount,
          allowedQuota: resolveQuotaLimit(pool.inmateCount, festival.quota_rules),
          nominees: pool.nominees,
          nominations: nominationsRes.rows.filter((n: any) => isCenterMatch(n.center_name, activeCenter)),
          glories: gloriesRes.rows.filter((g: any) => isCenterMatch(g.center_name, activeCenter)),
        };
      }

      return NextResponse.json({
        success: true,
        festival,
        awards: awardsRes.rows,
        nominations: nominationsRes.rows,
        devoteeGlories: gloriesRes.rows,
        centerStatuses,
        pmWorkspace,
        mode: ctx.isSuperAdmin ? 'superadmin' : isEligiblePM ? 'pm_and_viewer' : 'viewer',
      });
    }

    // Eligible PM only
    const activeCenter =
      (requestedCenter &&
        pmMatchingCenters.find((mc) => isCenterMatch(mc.name, requestedCenter))?.name) ||
      pmMatchingCenters[0].name;

    const { inmateCount, nominees } = await getCenterInmateAndNomineePool(activeCenter);
    const allowedQuota = resolveQuotaLimit(inmateCount, festival.quota_rules);

    const centerNomsRes = await query(
      `SELECT
        n.*,
        a.name AS award_name,
        a.amount AS award_amount,
        a.photo_url AS award_photo_url,
        u.name AS nominee_name,
        u.initiated_name AS nominee_initiated_name,
        u.email AS nominee_email,
        u.phone AS nominee_phone,
        u.profile_image AS nominee_profile_image,
        u.ashram AS nominee_ashram
       FROM festival_award_nominations n
       JOIN festival_awards a ON a.id = n.award_id
       JOIN users u ON u.id = n.nominee_user_id
       WHERE n.festival_id = $1
       ORDER BY n.created_at DESC`,
      [festivalId]
    );

    const centerNominations = centerNomsRes.rows.filter((n: any) =>
      isCenterMatch(n.center_name, activeCenter)
    );

    const gloriesRes = await query(
      `SELECT g.*, u.name AS devotee_name, u.initiated_name AS devotee_initiated_name
       FROM festival_devotee_glories g
       JOIN users u ON u.id = g.devotee_user_id
       WHERE g.festival_id = $1`,
      [festivalId]
    );
    const centerGlories = gloriesRes.rows.filter((g: any) =>
      isCenterMatch(g.center_name, activeCenter)
    );

    return NextResponse.json({
      success: true,
      festival,
      awards: awardsRes.rows.filter((a: any) => a.is_active !== false),
      pmWorkspace: {
        activeCenter,
        managedEligibleCenters: pmMatchingCenters,
        inmateCount,
        allowedQuota,
        nominees,
        nominations: centerNominations,
        glories: centerGlories,
      },
      mode: 'pm',
    });
  } catch (error: any) {
    console.error('Get Festival Detail Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load festival details' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: { festivalId: string } }
) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!ctx.isSuperAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { festivalId } = params;
    const body = await request.json();

    const existingRes = await query(
      `SELECT *,
        TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
        TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date
       FROM award_festivals WHERE id = $1`,
      [festivalId]
    );
    if (existingRes.rows.length === 0) {
      return NextResponse.json({ error: 'Festival not found' }, { status: 404 });
    }
    const existing = existingRes.rows[0];

    const updatedRes = await query(
      `UPDATE award_festivals SET
        name = $1,
        description = $2,
        start_date = $3,
        end_date = $4,
        is_active = $5,
        cover_photo_url = $6,
        cover_photo_drive_id = $7,
        eligible_centers = $8::jsonb,
        quota_rules = $9::jsonb,
        require_glorification_video = $10,
        require_glorification_text = $11,
        enable_all_devotee_glories = $12,
        video_upload_rules = $13,
        allow_multiple_awards_per_user = $14,
        allow_multiple_users_per_award = $15,
        updated_at = NOW()
      WHERE id = $16
      RETURNING *,
        TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
        TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date`,
      [
        body.name !== undefined ? String(body.name).trim() : existing.name,
        body.description !== undefined ? body.description : existing.description,
        body.start_date !== undefined ? body.start_date || null : existing.start_date,
        body.end_date !== undefined ? body.end_date || null : existing.end_date,
        body.is_active !== undefined ? Boolean(body.is_active) : existing.is_active,
        body.cover_photo_url !== undefined ? body.cover_photo_url : existing.cover_photo_url,
        body.cover_photo_drive_id !== undefined ? body.cover_photo_drive_id : existing.cover_photo_drive_id,
        JSON.stringify(
          body.eligible_centers !== undefined ? body.eligible_centers : existing.eligible_centers
        ),
        JSON.stringify(body.quota_rules !== undefined ? body.quota_rules : existing.quota_rules),
        body.require_glorification_video !== undefined
          ? Boolean(body.require_glorification_video)
          : existing.require_glorification_video,
        body.require_glorification_text !== undefined
          ? Boolean(body.require_glorification_text)
          : Boolean(existing.require_glorification_text),
        body.enable_all_devotee_glories !== undefined
          ? Boolean(body.enable_all_devotee_glories)
          : existing.enable_all_devotee_glories !== false,
        body.video_upload_rules !== undefined ? body.video_upload_rules : existing.video_upload_rules,
        body.allow_multiple_awards_per_user !== undefined
          ? Boolean(body.allow_multiple_awards_per_user)
          : existing.allow_multiple_awards_per_user,
        body.allow_multiple_users_per_award !== undefined
          ? Boolean(body.allow_multiple_users_per_award)
          : existing.allow_multiple_users_per_award,
        festivalId,
      ]
    );

    return NextResponse.json({ success: true, festival: updatedRes.rows[0] });
  } catch (error: any) {
    console.error('Update Festival Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update festival' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: { festivalId: string } }
) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!ctx.isSuperAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { festivalId } = params;
    await query(`DELETE FROM award_festivals WHERE id = $1`, [festivalId]);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Delete Festival Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete festival' }, { status: 500 });
  }
}
