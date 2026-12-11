import { CampSpotRegistration } from '@/types';

/**
 * Checks whether a camp is still upcoming or live (not draft/archived/completed and end_date has not passed).
 * Spot registration can operate even if registration_deadline has passed or camp.status is 'closed',
 * as long as the camp's live dates have not ended.
 */
export function isCampEligibleForSpotRegistration(camp: {
  status?: string | null;
  end_date?: string | Date | null;
  title?: string | null;
}): { eligible: boolean; reason?: string } {
  const status = String(camp?.status || '').toLowerCase();
  if (!['active', 'closed'].includes(status)) {
    return {
      eligible: false,
      reason: `Spot registration is not available for "${camp?.title || 'this camp'}" (Status: ${status.toUpperCase() || 'UNKNOWN'}).`,
    };
  }

  if (camp.end_date) {
    const endRaw = camp.end_date instanceof Date ? camp.end_date.toISOString() : String(camp.end_date).trim();
    const datePart = endRaw.split('T')[0];
    const endOfDay = /^\d{4}-\d{2}-\d{2}$/.test(datePart)
      ? new Date(`${datePart}T23:59:59.999+05:30`)
      : new Date(endRaw);

    if (!isNaN(endOfDay.getTime()) && new Date() > endOfDay) {
      return {
        eligible: false,
        reason: `Spot registration is closed because the camp dates for "${camp?.title || 'this camp'}" have ended.`,
      };
    }
  }

  return { eligible: true };
}

export async function getPendingSpotRegistrationForUser(
  queryFn: (sql: string, params?: any[]) => Promise<{ rows: any[] }>,
  campId: string,
  userId: string
): Promise<CampSpotRegistration | null> {
  if (!campId || !userId) return null;
  const res = await queryFn(
    `SELECT * FROM camp_spot_registrations
     WHERE camp_id = $1 AND user_id = $2 AND status = 'pending'
     ORDER BY created_at DESC
     LIMIT 1`,
    [campId, userId]
  );
  return (res.rows[0] as CampSpotRegistration) || null;
}

export async function markSpotRegistrationUsed(
  queryFn: (sql: string, params?: any[]) => Promise<{ rows: any[] }>,
  spotId: string,
  registrationId: string
): Promise<void> {
  if (!spotId || !registrationId) return;
  await queryFn(
    `UPDATE camp_spot_registrations
     SET status = 'used',
         registration_id = $2,
         used_at = NOW(),
         updated_at = NOW()
     WHERE id = $1 AND status = 'pending'`,
    [spotId, registrationId]
  );
}
