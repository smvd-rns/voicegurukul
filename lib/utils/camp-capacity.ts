/**
 * Server-side CV Floor accommodation capacity check.
 * Counts confirmed + pending (IDT/ITT 'processing') non-Brahmachari CV Floor stays
 * so capacity limits cannot be exceeded by concurrent or bulk bookings.
 */

export interface CampDateSlot {
  date: string;
  full_date?: string;
  label: string;
  index: number;
}

export function buildCampDates(camp: any): CampDateSlot[] {
  const campDates: CampDateSlot[] = [];
  if (Array.isArray(camp?.meal_pricing) && camp.meal_pricing.length > 0) {
    camp.meal_pricing.forEach((m: any, idx: number) => {
      campDates.push({
        date: String(m.date || ''),
        full_date: m.full_date,
        label: m.label || `${m.date || ''}`,
        index: idx,
      });
    });
  } else if (camp?.start_date && camp?.end_date) {
    const cur = new Date(camp.start_date);
    const stop = new Date(camp.end_date);
    let idx = 0;
    while (cur <= stop) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      campDates.push({
        date: String(cur.getDate()),
        full_date: `${y}-${m}-${d}`,
        label: cur.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
        index: idx++,
      });
      cur.setDate(cur.getDate() + 1);
    }
  }
  return campDates;
}

export function matchCampDateToIndex(campDates: CampDateSlot[], target?: string | null): number {
  if (!target || campDates.length === 0) return -1;
  const t = String(target).trim().toLowerCase();
  if (!t) return -1;
  for (let i = 0; i < campDates.length; i++) {
    const cd = campDates[i];
    const dStr = String(cd.date).trim().toLowerCase();
    const lStr = String(cd.label).trim().toLowerCase();
    const fStr = String(cd.full_date || '').trim().toLowerCase();
    if (dStr === t || lStr === t || fStr === t) return i;
    const cleanT = t.replace(/[\s\-_]/g, '');
    if (dStr.replace(/[\s\-_]/g, '') === cleanT || lStr.replace(/[\s\-_]/g, '') === cleanT) return i;
    const tNum = t.match(/^\d+/)?.[0];
    if (tNum) {
      if (fStr.endsWith(`-${tNum.padStart(2, '0')}`)) return i;
      const dNum = dStr.match(/^\d+/)?.[0];
      const lNum = lStr.match(/^\d+/)?.[0];
      if (dNum === tNum || lNum === tNum) {
        const tMonth = t.replace(/^\d+[\s\-_]*/, '').slice(0, 3);
        if (tMonth) {
          if ((dStr + ' ' + lStr).toLowerCase().includes(tMonth)) return i;
        } else {
          return i;
        }
      }
    }
  }
  return -1;
}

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

  // 2. Batch-specific Peak-Night capacity checks
  if (batches.length > 0) {
    // Build chronological campDates from meal_pricing or start_date..end_date
    const campDates: { date: string; full_date?: string; label: string; index: number }[] = [];
    if (Array.isArray(camp?.meal_pricing) && camp.meal_pricing.length > 0) {
      camp.meal_pricing.forEach((m: any, idx: number) => {
        campDates.push({
          date: String(m.date || ''),
          full_date: m.full_date,
          label: m.label || `${m.date || ''}`,
          index: idx,
        });
      });
    } else if (camp?.start_date && camp?.end_date) {
      const cur = new Date(camp.start_date);
      const stop = new Date(camp.end_date);
      let idx = 0;
      while (cur <= stop) {
        const y = cur.getFullYear();
        const m = String(cur.getMonth() + 1).padStart(2, '0');
        const d = String(cur.getDate()).padStart(2, '0');
        campDates.push({
          date: String(cur.getDate()),
          full_date: `${y}-${m}-${d}`,
          label: cur.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
          index: idx++,
        });
        cur.setDate(cur.getDate() + 1);
      }
    }

    const matchDateToIndex = (target?: string | null): number => {
      if (!target || campDates.length === 0) return -1;
      const t = String(target).trim().toLowerCase();
      if (!t) return -1;
      for (let i = 0; i < campDates.length; i++) {
        const cd = campDates[i];
        const dStr = String(cd.date).trim().toLowerCase();
        const lStr = String(cd.label).trim().toLowerCase();
        const fStr = String(cd.full_date || '').trim().toLowerCase();
        if (dStr === t || lStr === t || fStr === t) return i;
        const cleanT = t.replace(/[\s\-_]/g, '');
        if (dStr.replace(/[\s\-_]/g, '') === cleanT || lStr.replace(/[\s\-_]/g, '') === cleanT) return i;
        const tNum = t.match(/^\d+/)?.[0];
        if (tNum) {
          if (fStr.endsWith(`-${tNum.padStart(2, '0')}`)) return i;
          const dNum = dStr.match(/^\d+/)?.[0];
          const lNum = lStr.match(/^\d+/)?.[0];
          if (dNum === tNum || lNum === tNum) {
            const tMonth = t.replace(/^\d+[\s\-_]*/, '').slice(0, 3);
            if (tMonth) {
              if ((dStr + ' ' + lStr).toLowerCase().includes(tMonth)) return i;
            } else {
              return i;
            }
          }
        }
      }
      return -1;
    };

    const normalizeDateStr = (s: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');

    for (const b of batches) {
      const bCap = Number(b.capacity) || 0;
      if (bCap <= 0) continue;

      const bStartIdx = matchDateToIndex(b.start_date);
      const bEndIdx = matchDateToIndex(b.end_date);

      if (bStartIdx >= 0 && bEndIdx >= 0 && campDates.length > 0) {
        // Check every night in [bStartIdx..bEndIdx] so booking stops if ANY night reaches peak capacity
        let minRemaining = Infinity;
        let maxIncomingOnTightestDay = 0;

        for (let dayIdx = bStartIdx; dayIdx <= bEndIdx; dayIdx++) {
          const existingOnDay = existingBookings.filter((reg: any) => {
            const rStart = matchDateToIndex(reg.first_meal_date);
            const rEnd = matchDateToIndex(reg.last_meal_date);
            const vStart = rStart >= 0 ? rStart : 0;
            const vEnd = rEnd >= 0 ? rEnd : campDates.length - 1;
            return dayIdx >= vStart && dayIdx <= vEnd;
          }).length;

          const incomingOnDay = incomingCvEntries.filter((entry: any) => {
            const eStart = matchDateToIndex(entry.first_meal_date || entry.firstMealDate || '');
            const eEnd = matchDateToIndex(entry.last_meal_date || entry.lastMealDate || '');
            const vStart = eStart >= 0 ? eStart : 0;
            const vEnd = eEnd >= 0 ? eEnd : campDates.length - 1;
            return dayIdx >= vStart && dayIdx <= vEnd;
          }).length;

          if (incomingOnDay > 0 && existingOnDay + incomingOnDay > bCap) {
            const rem = Math.max(0, bCap - existingOnDay);
            if (rem < minRemaining) {
              minRemaining = rem;
              maxIncomingOnTightestDay = incomingOnDay;
            }
          }
        }

        if (minRemaining !== Infinity) {
          const batchLabel = b.name || `${b.start_date} - ${b.end_date}`;
          const excessInBatch = maxIncomingOnTightestDay - minRemaining;
          return {
            ok: false,
            error:
              minRemaining === 0
                ? `All CV Floor accommodation spots for "${batchLabel}" are currently booked (0 spots remaining, including pending approvals). Please edit your attendees to select Outside Hotel (Waiting List) or No Stay, then proceed to payment.`
                : `Only ${minRemaining} CV Floor accommodation spot(s) are available for "${batchLabel}", but ${maxIncomingOnTightestDay} devotee(s) in your booking selected room stay. Please keep at most ${minRemaining} devotee(s) with CV Floor stay and switch the remaining ${excessInBatch} devotee(s) to Outside Hotel (Waiting List) or No Stay, then proceed to payment.`,
          };
        }
      } else {
        // Fallback string match if campDates couldn't be resolved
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
  }

return { ok: true };
}
