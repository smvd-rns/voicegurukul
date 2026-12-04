/**
 * Server-side CV Floor accommodation capacity check.
 * Counts confirmed + pending (IDT/ITT 'processing') non-Brahmachari CV Floor stays
 * so capacity limits cannot be exceeded by concurrent or bulk bookings.
 */

export async function verifyCampAccommodationCapacity(
  dbQuery: (sql: string, params: any[]) => Promise<any>,
  camp: any,
  entries: any[]
): Promise<{ ok: boolean; error?: string }> {
  const accPricing = camp?.accommodation_pricing || {};
  const globalCap = Number(accPricing.cv_floor_capacity) || 0;
  const batches: any[] = Array.isArray(accPricing.batch_capacities) ? accPricing.batch_capacities : [];

  if (globalCap <= 0 && batches.length === 0) {
    return { ok: true };
  }

  // Only non-Brahmachari, non-waiting-list entries requesting CV Floor stay ('Yes' or 'CV') consume CV Floor capacity
  const incomingCvEntries = (entries || []).filter((entry: any) => {
    const isWaiting = Boolean(entry.is_waiting_list || entry.isWaitingList);
    if (isWaiting) return false;
    const acc = String(entry.accommodation || 'No').trim().toLowerCase();
    const wantsCv = acc === 'yes' || acc.includes('cv');
    if (!wantsCv) return false;
    const pType = String(entry.participant_type || entry.participantType || '').trim().toLowerCase();
    if (pType.includes('brahmachari')) return false;
    return true;
  });

  if (incomingCvEntries.length === 0) {
    return { ok: true };
  }

  const regRes = await dbQuery(
    `SELECT id, first_meal_date, last_meal_date
     FROM camp_registrations
     WHERE camp_id = $1
       AND is_cancelled IS NOT TRUE
       AND payment_status NOT IN ('rejected', 'failed')
       AND (LOWER(accommodation) = 'yes' OR LOWER(accommodation) LIKE '%cv%')
       AND (participant_type IS NULL OR LOWER(participant_type) NOT LIKE '%brahmachari%')`,
    [camp.id]
  );

  const existingBookings = regRes.rows || [];

  // 1. Global CV Floor Capacity check
  if (globalCap > 0) {
    const remaining = Math.max(0, globalCap - existingBookings.length);
    if (incomingCvEntries.length > remaining) {
      const excessCount = incomingCvEntries.length - remaining;
      return {
        ok: false,
        error:
          remaining === 0
            ?'All CV Floor accommodation spots are currently booked (0 spots remaining, including pending approvals). Please edit your attendees to select Outside Hotel (Waiting List) or No Stay, then proceed to payment.'
          : `Only ${remaining} CV Floor accommodation spot(s) are available, but ${incomingCvEntries.length} devotee(s) in your booking selected room stay. Please keep at most ${remaining} devotee(s) with CV Floor stay and switch the remaining ${excessCount} devotee(s) to Outside Hotel (Waiting List) or No Stay, then proceed to payment.`,
      };
    }
  }

  // 2. Batch-specific capacity checks
  if (batches.length > 0) {
    const normalizeDateStr = (s: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');

    for (const b of batches) {
      const bCap = Number(b.capacity) || 0;
      if (bCap <= 0) continue;

      const bStartNorm = normalizeDateStr(b.start_date);
      const bEndNorm = normalizeDateStr(b.end_date);

      const matchesBatch = (startDate: string, endDate: string) => {
        const rStart = normalizeDateStr(startDate);
        const rEnd = normalizeDateStr(endDate);
        return (
          (bStartNorm && (rStart.includes(bStartNorm) || bStartNorm.includes(rStart))) ||
          (bEndNorm && (rEnd.includes(bEndNorm) || bEndNorm.includes(rEnd))) ||
          (!bStartNorm && !bEndNorm)
        );
      };

      const existingInBatch = existingBookings.filter((reg: any) =>
        matchesBatch(reg.first_meal_date, reg.last_meal_date)
      ).length;

      const incomingInBatch = incomingCvEntries.filter((entry: any) =>
        matchesBatch(
          entry.first_meal_date || entry.firstMealDate || '',
          entry.last_meal_date || entry.lastMealDate || ''
        )
      ).length;

      if (incomingInBatch > 0) {
        const batchRemaining = Math.max(0, bCap - existingInBatch);
        if (incomingInBatch > batchRemaining) {
          const batchLabel = b.name || `${b.start_date} - ${b.end_date}`;
          const excessInBatch = incomingInBatch - batchRemaining;
          return {
            ok: false,
            error:
              batchRemaining === 0
                ? `All CV Floor accommodation spots for "${batchLabel}" are currently booked (0 spots remaining, including pending approvals). Please edit your attendees to select Outside Hotel (Waiting List) or No Stay, then proceed to payment.`
                : `Only ${batchRemaining} CV Floor accommodation spot(s) are available for "${batchLabel}", but ${incomingInBatch} devotee(s) in your booking selected room stay. Please keep at most ${batchRemaining} devotee(s) with CV Floor stay and switch the remaining ${excessInBatch} devotee(s) to Outside Hotel (Waiting List) or No Stay, then proceed to payment.`,
          };
      }
    }
  }
}

return { ok: true };
}
