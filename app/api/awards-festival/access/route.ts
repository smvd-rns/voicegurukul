import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getAwardsAuthContext, isCenterEligibleForFestival } from '@/lib/awards-festival/server';

export async function GET(request: Request) {
  try {
    const ctx = await getAwardsAuthContext(request);
    if (!ctx) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let hasEligibleFestival = false;
    if (ctx.isProjectManager && ctx.managedCenters.length > 0) {
      const fRes = await query(
        `SELECT id, eligible_centers FROM award_festivals WHERE is_active = TRUE`
      );
      hasEligibleFestival = fRes.rows.some((f: any) =>
        ctx.managedCenters.some((mc) => isCenterEligibleForFestival(mc.name, f.eligible_centers))
      );
    }

    return NextResponse.json({
      success: true,
      isSuperAdmin: ctx.isSuperAdmin,
      isProjectManager: ctx.isProjectManager,
      managedCenters: ctx.managedCenters,
      hasEligibleFestival,
      hasAnyViewerAccess: ctx.hasAnyViewerAccess,
      hasGlobalViewerAccess: ctx.hasGlobalViewerAccess,
      scopedViewerFestivalIds: ctx.scopedViewerFestivalIds,
    });
  } catch (error: any) {
    console.error('Awards Festival Access Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to check access' }, { status: 500 });
  }
}
