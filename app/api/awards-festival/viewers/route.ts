import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getAwardsAuthContext } from '@/lib/awards-festival/server';

export async function GET(request: Request) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!ctx.isSuperAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const url = new URL(request.url);
    const search = (url.searchParams.get('q') || '').trim();

    const viewersRes = await query(`
      SELECT
        v.id,
        v.user_id,
        v.festival_id,
        v.created_at,
        u.name AS user_name,
        u.email AS user_email,
        u.profile_image AS user_profile_image,
        u.current_center AS user_center,
        f.name AS festival_name,
        gb.name AS granted_by_name
      FROM award_festival_viewers v
      JOIN users u ON u.id = v.user_id
      LEFT JOIN award_festivals f ON f.id = v.festival_id
      LEFT JOIN users gb ON gb.id = v.granted_by
      ORDER BY v.created_at DESC
    `);

    let usersList: any[] = [];
    if (search.length >= 1) {
      const usersRes = await query(
        `SELECT id, name, initiated_name, email, current_center, center, profile_image
         FROM users
         WHERE verification_status = 'approved'
           AND (
             name ILIKE $1 OR
             email ILIKE $1 OR
             COALESCE(initiated_name, '') ILIKE $1 OR
             COALESCE(current_center, '') ILIKE $1 OR
             COALESCE(center, '') ILIKE $1
           )
         ORDER BY name ASC
         LIMIT 40`,
        [`%${search}%`]
      );
      usersList = usersRes.rows;
    } else {
      const usersRes = await query(
        `SELECT id, name, initiated_name, email, current_center, center, profile_image
         FROM users
         WHERE verification_status = 'approved'
         ORDER BY name ASC
         LIMIT 40`
      );
      usersList = usersRes.rows;
    }

    return NextResponse.json({
      success: true,
      viewers: viewersRes.rows,
      users: usersList,
    });
  } catch (error: any) {
    console.error('Get Viewers Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load viewers' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!ctx.isSuperAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { userId, festivalId } = await request.json();
    if (!userId) {
      return NextResponse.json({ error: 'userId is required' }, { status: 400 });
    }

    const fid = festivalId || null;

    if (fid) {
      await query(
        `INSERT INTO award_festival_viewers (user_id, festival_id, granted_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, festival_id) WHERE festival_id IS NOT NULL DO NOTHING`,
        [userId, fid, ctx.user.id]
      );
    } else {
      await query(
        `INSERT INTO award_festival_viewers (user_id, festival_id, granted_by)
         VALUES ($1, NULL, $2)
         ON CONFLICT (user_id) WHERE festival_id IS NULL DO NOTHING`,
        [userId, ctx.user.id]
      );
    }

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error: any) {
    console.error('Grant Viewer Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to grant access' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!ctx.isSuperAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const url = new URL(request.url);
    const viewerId = url.searchParams.get('viewerId');
    if (!viewerId) {
      return NextResponse.json({ error: 'viewerId is required' }, { status: 400 });
    }

    await query(`DELETE FROM award_festival_viewers WHERE id = $1`, [viewerId]);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Revoke Viewer Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to revoke access' }, { status: 500 });
  }
}
