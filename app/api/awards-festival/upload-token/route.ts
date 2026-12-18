import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import {
  getAwardsAuthContext,
  isCenterEligibleForFestival,
} from '@/lib/awards-festival/server';
import {
  ensureFestivalDriveFolders,
  sanitizeDriveName,
  setDriveFilePublicReader,
} from '@/lib/awards-festival/drive';
import { isCenterMatch } from '@/lib/center-utils';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(request: Request) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rl = await checkRateLimit(request, ctx.user.id, {
      action: 'awards_upload_token',
      limit: 60,
      windowMs: 60_000,
      blockDurationMs: 60_000,
    });
    if (rl.blocked) {
      return NextResponse.json({ error: rl.message || 'Too many requests' }, { status: 429 });
    }

    const body = await request.json();
    const {
      kind, // 'photo' | 'video'
      festivalId,
      festivalName,
      centerName,
      devoteeName,
      awardName,
      originalFileName,
    } = body;

    if (!kind || !['photo', 'video'].includes(kind)) {
      return NextResponse.json({ error: 'Invalid upload kind' }, { status: 400 });
    }

    let resolvedFestivalName = String(festivalName || '').trim();
    let existingFestivalFolderId: string | null = null;

    if (festivalId) {
      const fRes = await query(
        `SELECT id, name, drive_folder_id, eligible_centers, is_active FROM award_festivals WHERE id = $1`,
        [festivalId]
      );
      if (fRes.rows.length === 0) {
        return NextResponse.json({ error: 'Festival not found' }, { status: 404 });
      }
      const fest = fRes.rows[0];
      resolvedFestivalName = fest.name;
      existingFestivalFolderId = fest.drive_folder_id;

      if (kind === 'video' && !ctx.isSuperAdmin) {
        if (!ctx.isProjectManager || !centerName) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
        const managesCenter = ctx.managedCenters.some((mc) => isCenterMatch(mc.name, centerName));
        if (!managesCenter || !isCenterEligibleForFestival(centerName, fest.eligible_centers)) {
          return NextResponse.json({ error: 'Forbidden: Center not eligible or not managed by you' }, { status: 403 });
        }
        if (!fest.is_active) {
          return NextResponse.json({ error: 'This festival is currently inactive' }, { status: 400 });
        }
      }
    }

    if (kind === 'photo' && !ctx.isSuperAdmin) {
      return NextResponse.json({ error: 'Forbidden: Only Super Admin can upload festival or award photos' }, { status: 403 });
    }

    if (kind === 'video' && !ctx.isSuperAdmin && !festivalId) {
      return NextResponse.json({ error: 'festivalId is required for video uploads' }, { status: 400 });
    }

    if (!resolvedFestivalName) {
      return NextResponse.json({ error: 'Festival name is required' }, { status: 400 });
    }

    const { accessToken, rootFolderId, festivalFolderId, photosFolderId } = await ensureFestivalDriveFolders(
      resolvedFestivalName,
      existingFestivalFolderId
    );

    if (festivalId) {
      await query(
        `UPDATE award_festivals
         SET drive_folder_id = $1, photos_drive_folder_id = $2, updated_at = NOW()
         WHERE id = $3`,
        [festivalFolderId, photosFolderId, festivalId]
      );
    }

    const ext = (String(originalFileName || '').split('.').pop() || (kind === 'video' ? 'mp4' : 'jpg'))
      .replace(/[^a-zA-Z0-9]/g, '')
      .toLowerCase();

    let targetFileName = sanitizeDriveName(originalFileName || `upload.${ext}`);
    if (kind === 'video') {
      const cPart = sanitizeDriveName(centerName || 'Center');
      const dPart = sanitizeDriveName(devoteeName || 'Devotee');
      const aPart = sanitizeDriveName(awardName || 'Award');
      targetFileName = `${cPart} - ${dPart} - ${aPart}.${ext || 'mp4'}`;
    }

    return NextResponse.json({
      success: true,
      accessToken,
      folderId: kind === 'photo' ? photosFolderId : festivalFolderId,
      rootFolderId,
      festivalFolderId,
      photosFolderId,
      targetFileName,
    });
  } catch (error: any) {
    console.error('Awards Upload Token Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to prepare Drive upload' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rl = await checkRateLimit(request, ctx.user.id, {
      action: 'awards_upload_token',
      limit: 60,
      windowMs: 60_000,
      blockDurationMs: 60_000,
    });
    if (rl.blocked) {
      return NextResponse.json({ error: rl.message || 'Too many requests' }, { status: 429 });
    }

    if (!ctx.isSuperAdmin && !ctx.isProjectManager) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { fileId } = await request.json();
    if (!fileId) {
      return NextResponse.json({ error: 'fileId is required' }, { status: 400 });
    }

    let allowedFolderIds: string[] | undefined;
    if (!ctx.isSuperAdmin) {
      const fRes = await query(
        `SELECT drive_folder_id FROM award_festivals WHERE drive_folder_id IS NOT NULL`
      );
      allowedFolderIds = fRes.rows.map((r: any) => String(r.drive_folder_id));
    }

    const meta = await setDriveFilePublicReader(fileId, allowedFolderIds);
    return NextResponse.json({
      success: true,
      fileId: meta.id || fileId,
      fileName: meta.name,
      webViewLink: meta.webViewLink || `https://drive.google.com/file/d/${fileId}/view`,
      directImageUrl: `https://lh3.googleusercontent.com/d/${fileId}=s1600`,
    });
  } catch (error: any) {
    console.error('Finalize Drive File Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to finalize Drive permissions' }, { status: 500 });
  }
}
