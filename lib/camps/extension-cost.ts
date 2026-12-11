import { calculateDynamicCampCost, CalculatedCostResult } from '@/lib/camp-cost';
import { Camp } from '@/types';

export interface ExtensionCostBreakdown {
  newCost: CalculatedCostResult;
  originalEntryCost: number;
  originalTotalCost: number;
  originalLateFee: number;
  extraBaseAmount: number;
  surchargePercent: number;
  surchargeAmount: number;
  totalPayable: number;
  newTotalCost: number;
}

/**
 * Computes the extra amount a registered devotee needs to pay when extending their camp dates.
 * Late fee is ALWAYS waived (isLate = false) because the devotee already registered.
 */
export function computeCampExtensionCost(
  camp: Camp,
  reg: {
    accommodation?: string;
    participant_type?: string;
    camp_track?: string;
    entry_cost?: number | string | null;
    total_cost?: number | string | null;
    late_fee?: number | string | null;
  },
  newDates: {
    firstMealDate: string;
    firstMealType: string;
    lastMealDate: string;
    lastMealType: string;
  }
): ExtensionCostBreakdown {
  // Always pass isLate = false: already-registered devotees never pay a late fee on extension
  const newCost = calculateDynamicCampCost(
    camp,
    {
      firstMealDate: newDates.firstMealDate,
      firstMealType: newDates.firstMealType,
      lastMealDate: newDates.lastMealDate,
      lastMealType: newDates.lastMealType,
      accommodation: reg.accommodation || 'No',
      participantType: reg.participant_type || 'Camp Participant',
      campTrack: reg.camp_track || '',
    },
    false
  );

  const originalTotalCost = Number(reg.total_cost || 0);
  const originalLateFee = Number(reg.late_fee || 0);
  const rawEntryCost = reg.entry_cost !== null && reg.entry_cost !== undefined
    ? Number(reg.entry_cost)
    : Math.max(0, originalTotalCost - originalLateFee);
  const originalEntryCost = Math.max(0, rawEntryCost);

  const extraBaseAmount = Math.max(0, Math.round(newCost.entryCost - originalEntryCost));
  const surchargePercent = Number(camp.payment_config?.surcharge_percent || 0);
  const surchargeAmount =
    extraBaseAmount > 0 && surchargePercent > 0
      ? Math.round((extraBaseAmount * surchargePercent) / 100)
      : 0;
  const totalPayable = extraBaseAmount + surchargeAmount;
  const newTotalCost = originalTotalCost + extraBaseAmount;

  return {
    newCost,
    originalEntryCost,
    originalTotalCost,
    originalLateFee,
    extraBaseAmount,
    surchargePercent,
    surchargeAmount,
    totalPayable,
    newTotalCost,
  };
}
