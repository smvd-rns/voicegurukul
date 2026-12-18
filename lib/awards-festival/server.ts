import { query } from '@/lib/db';
import { getAuthUserFromRequest } from '@/lib/supabase/admin';
import { getUserCurrentCenter, getUserParentCenter, isCenterMatch } from '@/lib/center-utils';
import { ensureAwardsFestivalSchema } from './schema';

export interface QuotaRule {
  min_inmates: number;
  max_inmates: number | null;
  max_awards: number;
}

export interface CenterSummary {
  id: string;
  name: string;
  temple_name?: string | null;
  state?: string | null;
  city?: string | null;
}

export interface DevoteeCandidate {
  id: string;
  name: string;
  initiated_name: string | null;
  email: string;
  phone: string | null;
  profile_image: string | null;
  ashram: string | null;
  initiation_status: string | null;
  current_center: string;
  parent_center: string;
  nominee_type: 'current' | 'alumni';
}

export function normalizeRoleList(role: any): string[] {
  const arr = Array.isArray(role) ? role : role != null ? [role] : [];
  return arr.map((r) => String(r).trim()).filter(Boolean);
}

export function isSuperAdminRole(role: any): boolean {
  const list = normalizeRoleList(role);
  return list.some((r) => r === '8' || r === 'super_admin');
}

export function isProjectManagerRole(role: any): boolean {
  const list = normalizeRoleList(role);
  return list.some((r) =>
    ['14', '15', '16', 'project_advisor', 'project_manager', 'acting_manager'].includes(r)
  );
}

export function resolveQuotaLimit(inmateCount: number, quotaRules: QuotaRule[] | null | undefined): number {
  const rules = Array.isArray(quotaRules) && quotaRules.length > 0
    ? [...quotaRules].sort((a, b) => Number(a.min_inmates) - Number(b.min_inmates))
    : [
        { min_inmates: 0, max_inmates: 19, max_awards: 5 },
        { min_inmates: 20, max_inmates: null, max_awards: 6 },
      ];

  for (const rule of rules) {
    const min = Number(rule.min_inmates ?? 0);
    const max = rule.max_inmates === null || rule.max_inmates === undefined || rule.max_inmates === ('' as any)
      ? null
      : Number(rule.max_inmates);
    if (inmateCount >= min && (max === null || inmateCount <= max)) {
      return Math.max(0, Number(rule.max_awards ?? 0));
    }
  }

  // Fallback to last rule if count exceeds highest bounded rule
  const last = rules[rules.length - 1];
  return Math.max(0, Number(last?.max_awards ?? 0));
}

export async function getAwardsAuthContext(request: Request) {
  await ensureAwardsFestivalSchema();
  const authUser = await getAuthUserFromRequest(request);
  if (!authUser) return null;

  const userRes = await query(
    `SELECT id, name, email, role, current_center, center, hierarchy FROM users WHERE id = $1`,
    [authUser.id]
  );
  if (userRes.rows.length === 0) return null;

  const dbUser = userRes.rows[0];
  const isSuperAdmin = isSuperAdminRole(dbUser.role);
  const isProjectManager = isProjectManagerRole(dbUser.role);

  let managedCenters: CenterSummary[] = [];
  if (isProjectManager) {
    const centersRes = await query(
      `SELECT id, name, temple_name, state, city
       FROM centers
       WHERE project_manager_id = $1 OR project_advisor_id = $1 OR acting_manager_id = $1
       ORDER BY name ASC`,
      [authUser.id]
    );
    managedCenters = centersRes.rows;
  }

  const viewerRes = await query(
    `SELECT festival_id FROM award_festival_viewers WHERE user_id = $1`,
    [authUser.id]
  );
  const hasGlobalViewerAccess = viewerRes.rows.some((r: any) => r.festival_id === null);
  const scopedViewerFestivalIds = viewerRes.rows
    .filter((r: any) => r.festival_id !== null)
    .map((r: any) => String(r.festival_id));

  return {
    user: dbUser,
    isSuperAdmin,
    isProjectManager,
    managedCenters,
    hasGlobalViewerAccess,
    scopedViewerFestivalIds,
    hasAnyViewerAccess: isSuperAdmin || viewerRes.rows.length > 0,
  };
}

export function isCenterEligibleForFestival(centerName: string, eligibleCenters: any): boolean {
  if (!centerName || !Array.isArray(eligibleCenters) || eligibleCenters.length === 0) return false;
  const target = String(centerName).trim().toLowerCase();
  if (!target) return false;
  return eligibleCenters.some((ec: any) => String(ec || '').trim().toLowerCase() === target);
}

/**
 * Counts ONLY current approved inmates in centerName (no alumni),
 * while returning both current inmates and alumni as selectable nominees.
 */
export async function getCenterInmateAndNomineePool(centerName: string): Promise<{
  inmateCount: number;
  nominees: DevoteeCandidate[];
}> {
  const usersRes = await query(`
    SELECT
      id, name, email, phone, profile_image, ashram,
      initiation_status, initiated_name,
      current_center, center, parent_center, hierarchy
    FROM users
    WHERE verification_status = 'approved'
    ORDER BY name ASC
  `);

  let inmateCount = 0;
  const nominees: DevoteeCandidate[] = [];

  for (const u of usersRes.rows) {
    const curCenter = getUserCurrentCenter(u);
    const parCenter = getUserParentCenter(u);

    const isCurrent = isCenterMatch(curCenter, centerName);
    const isAlumni = !isCurrent && isCenterMatch(parCenter, centerName);

    if (isCurrent) {
      inmateCount += 1;
    }

    if (isCurrent || isAlumni) {
      nominees.push({
        id: String(u.id),
        name: u.name || u.email || 'Devotee',
        initiated_name: u.initiated_name || null,
        email: u.email,
        phone: u.phone || null,
        profile_image: u.profile_image || null,
        ashram: u.ashram || u.hierarchy?.ashram || null,
        initiation_status: u.initiation_status || u.hierarchy?.initiationStatus || null,
        current_center: curCenter || '',
        parent_center: parCenter || '',
        nominee_type: isCurrent ? 'current' : 'alumni',
      });
    }
  }

  return { inmateCount, nominees };
}
