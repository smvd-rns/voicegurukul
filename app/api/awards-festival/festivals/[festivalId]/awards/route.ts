import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getAwardsAuthContext } from '@/lib/awards-festival/server';

export async function POST(
  request: Request,
  { params }: { params: { festivalId: string } }
) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!ctx.isSuperAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { festivalId } = params;
    const body = await request.json();
    const {
      name,
      short_description,
      qualification_criteria,
      amount = 0,
      photo_url,
      photo_drive_id,
      image_aspect = '16:9',
      sort_order = 0,
      is_active = true,
    } = body;

    if (!name || !String(name).trim()) {
      return NextResponse.json({ error: 'Award name is required' }, { status: 400 });
    }

    const safeAspect = image_aspect === '9:16' ? '9:16' : '16:9';

    const res = await query(
      `INSERT INTO festival_awards (
        festival_id, name, short_description, qualification_criteria,
        amount, photo_url, photo_drive_id, image_aspect, sort_order, is_active
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
      [
        festivalId,
        String(name).trim(),
        short_description || null,
        qualification_criteria || null,
        Number(amount) || 0,
        photo_url || null,
        photo_drive_id || null,
        safeAspect,
        Number(sort_order) || 0,
        Boolean(is_active),
      ]
    );

    return NextResponse.json({ success: true, award: res.rows[0] }, { status: 201 });
  } catch (error: any) {
    console.error('Create Festival Award Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to create award' }, { status: 500 });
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
    const { awardId } = body;
    if (!awardId) {
      return NextResponse.json({ error: 'awardId is required' }, { status: 400 });
    }

    const existingRes = await query(
      `SELECT * FROM festival_awards WHERE id = $1 AND festival_id = $2`,
      [awardId, festivalId]
    );
    if (existingRes.rows.length === 0) {
      return NextResponse.json({ error: 'Award not found' }, { status: 404 });
    }
    const existing = existingRes.rows[0];

    const res = await query(
      `UPDATE festival_awards SET
        name = $1,
        short_description = $2,
        qualification_criteria = $3,
        amount = $4,
        photo_url = $5,
        photo_drive_id = $6,
        image_aspect = $7,
        sort_order = $8,
        is_active = $9,
        updated_at = NOW()
      WHERE id = $10 AND festival_id = $11
      RETURNING *`,
      [
        body.name !== undefined ? String(body.name).trim() : existing.name,
        body.short_description !== undefined ? body.short_description : existing.short_description,
        body.qualification_criteria !== undefined
          ? body.qualification_criteria
          : existing.qualification_criteria,
        body.amount !== undefined ? Number(body.amount) || 0 : existing.amount,
        body.photo_url !== undefined ? body.photo_url : existing.photo_url,
        body.photo_drive_id !== undefined ? body.photo_drive_id : existing.photo_drive_id,
        body.image_aspect !== undefined
          ? body.image_aspect === '9:16'
            ? '9:16'
            : '16:9'
          : existing.image_aspect || '16:9',
        body.sort_order !== undefined ? Number(body.sort_order) || 0 : existing.sort_order,
        body.is_active !== undefined ? Boolean(body.is_active) : existing.is_active,
        awardId,
        festivalId,
      ]
    );

    return NextResponse.json({ success: true, award: res.rows[0] });
  } catch (error: any) {
    console.error('Update Festival Award Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update award' }, { status: 500 });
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
    const url = new URL(request.url);
    const awardId = url.searchParams.get('awardId');
    if (!awardId) {
      return NextResponse.json({ error: 'awardId query parameter is required' }, { status: 400 });
    }

    await query(`DELETE FROM festival_awards WHERE id = $1 AND festival_id = $2`, [
      awardId,
      festivalId,
    ]);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Delete Festival Award Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete award' }, { status: 500 });
  }
}
