import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import {
  getAwardsAuthContext,
  getCenterInmateAndNomineePool,
  isCenterEligibleForFestival,
  resolveQuotaLimit,
} from '@/lib/awards-festival/server';
import { ensureFestivalDriveFolders } from '@/lib/awards-festival/drive';

export async function GET(request: Request) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const festivalsRes = await query(`
      SELECT
        f.*,
        TO_CHAR(f.start_date, 'YYYY-MM-DD') AS start_date,
        TO_CHAR(f.end_date, 'YYYY-MM-DD') AS end_date,
        (SELECT COUNT(*)::int FROM festival_awards a WHERE a.festival_id = f.id AND a.is_active = TRUE) AS awards_count,
        (SELECT COUNT(*)::int FROM festival_award_nominations n WHERE n.festival_id = f.id) AS nominations_count,
        (SELECT COUNT(*)::int FROM festival_award_nominations n WHERE n.festival_id = f.id AND n.video_drive_file_id IS NOT NULL) AS videos_count
      FROM award_festivals f
      ORDER BY f.created_at DESC
    `);

    const allCentersRes = await query(`SELECT id, name, temple_name, state, city FROM centers ORDER BY name ASC`);

    if (ctx.isSuperAdmin) {
      return NextResponse.json({
        success: true,
        festivals: festivalsRes.rows,
        centers: allCentersRes.rows,
        managedCenters: ctx.managedCenters,
      });
    }

    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const visibleFestivals: any[] = [];
    for (const f of festivalsRes.rows) {
      const eventDate = String(f.end_date || f.start_date || '').split('T')[0];
      const isOver = Boolean(eventDate && eventDate < todayStr);
      const pmMatchingCenters = ctx.isProjectManager
        ? ctx.managedCenters.filter((mc) => isCenterEligibleForFestival(mc.name, f.eligible_centers))
        : [];
      const hasPMRole = Boolean(f.is_active) && !isOver && pmMatchingCenters.length > 0;
      const hasViewerRole =
        ctx.hasGlobalViewerAccess || ctx.scopedViewerFestivalIds.includes(String(f.id));

      if (!hasPMRole && !hasViewerRole) continue;

      const centerStats: any[] = [];
      if (hasPMRole) {
        for (const mc of pmMatchingCenters) {
          const { inmateCount } = await getCenterInmateAndNomineePool(mc.name);
          const allowedQuota = resolveQuotaLimit(inmateCount, f.quota_rules);
          const nomCountRes = await query(
            `SELECT COUNT(*)::int AS selected_count,
                    COUNT(*) FILTER (WHERE video_drive_file_id IS NOT NULL)::int AS videos_count
             FROM festival_award_nominations
             WHERE festival_id = $1 AND LOWER(TRIM(center_name)) = LOWER(TRIM($2))`,
            [f.id, mc.name]
          );
          centerStats.push({
            centerId: mc.id,
            centerName: mc.name,
            inmateCount,
            allowedQuota,
            selectedCount: nomCountRes.rows[0]?.selected_count ?? 0,
            videosCount: nomCountRes.rows[0]?.videos_count ?? 0,
          });
        }
      }

      visibleFestivals.push({
        ...f,
        canManageCenter: hasPMRole,
        canViewLive: hasViewerRole,
        centerStats,
      });
    }

    return NextResponse.json({
      success: true,
      festivals: visibleFestivals,
      centers: [],
      managedCenters: ctx.managedCenters,
    });
  } catch (error: any) {
    console.error('Get Festivals Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load festivals' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!ctx.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden: Only Super Admin can create festivals' }, { status: 403 });
    }

    const body = await request.json();
    const {
      name,
      description,
      start_date,
      end_date,
      is_active = true,
      cover_photo_url,
      cover_photo_drive_id,
      drive_folder_id,
      photos_drive_folder_id,
      eligible_centers = [],
      quota_rules = [
        { min_inmates: 0, max_inmates: 19, max_awards: 5 },
        { min_inmates: 20, max_inmates: null, max_awards: 6 },
      ],
      require_glorification_video = false,
      require_glorification_text = false,
      enable_all_devotee_glories = true,
      video_upload_rules = '',
      allow_multiple_awards_per_user = false,
      allow_multiple_users_per_award = false,
    } = body;

    if (!name || !String(name).trim()) {
      return NextResponse.json({ error: 'Festival name is required' }, { status: 400 });
    }

    let finalDriveFolderId = drive_folder_id || null;
    let finalPhotosFolderId = photos_drive_folder_id || null;
    if (!finalDriveFolderId || !finalPhotosFolderId) {
      try {
        const folders = await ensureFestivalDriveFolders(String(name).trim(), finalDriveFolderId);
        finalDriveFolderId = folders.festivalFolderId;
        finalPhotosFolderId = folders.photosFolderId;
      } catch (driveErr: any) {
        console.warn('Could not pre-create Drive folders on festival create:', driveErr.message);
      }
    }

    const insertRes = await query(
      `INSERT INTO award_festivals (
        name, description, start_date, end_date, is_active,
        cover_photo_url, cover_photo_drive_id, drive_folder_id, photos_drive_folder_id,
        eligible_centers, quota_rules,
        require_glorification_video, require_glorification_text, enable_all_devotee_glories,
        video_upload_rules,
        allow_multiple_awards_per_user, allow_multiple_users_per_award,
        created_by
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10::jsonb, $11::jsonb,
        $12, $13, $14,
        $15,
        $16, $17,
        $18
      ) RETURNING *,
        TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
        TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date`,
      [
        String(name).trim(),
        description || null,
        start_date || null,
        end_date || null,
        Boolean(is_active),
        cover_photo_url || null,
        cover_photo_drive_id || null,
        finalDriveFolderId,
        finalPhotosFolderId,
        JSON.stringify(Array.isArray(eligible_centers) ? eligible_centers : []),
        JSON.stringify(Array.isArray(quota_rules) ? quota_rules : []),
        Boolean(require_glorification_video),
        Boolean(require_glorification_text),
        enable_all_devotee_glories !== false,
        video_upload_rules || null,
        Boolean(allow_multiple_awards_per_user),
        Boolean(allow_multiple_users_per_award),
        ctx.user.id,
      ]
    );

    return NextResponse.json({ success: true, festival: insertRes.rows[0] }, { status: 201 });
  } catch (error: any) {
    console.error('Create Festival Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to create festival' }, { status: 500 });
  }
}
