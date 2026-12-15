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

export interface DateChangeCostBreakdown extends ExtensionCostBreakdown {
  direction: 'extend' | 'reduce' | 'same';
  discountAmount: number;
  actualPaid: number;
  maxRefundable: number;
  deltaBase: number;
  reductionBaseAmount: number;
  refundAmount: number;
  isFreeOrWaiver: boolean;
}

/**
 * Computes the cost difference (extension payment OR date-reduction refund) when modifying camp dates.
 * Late fee is ALWAYS waived (isLate = false) because the devotee already registered.
 */
export function computeCampDateChangeCost(
  camp: Camp,
  reg: {
    accommodation?: string;
    participant_type?: string;
    camp_track?: string;
    entry_cost?: number | string | null;
    total_cost?: number | string | null;
    late_fee?: number | string | null;
    discount_amount?: number | string | null;
    payment_method?: string | null;
  },
  newDates: {
    firstMealDate: string;
    firstMealType: string;
    lastMealDate: string;
    lastMealType: string;
  }
): DateChangeCostBreakdown {
  // Always pass isLate = false: already-registered devotees never pay a late fee on date change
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
  const discountAmount = Number(reg.discount_amount || 0);
  const methodUpper = String(reg.payment_method || '').toUpperCase();
  const isFreeOrWaiver =
    ['COUPON', 'ROLE_WAIVER', 'FREE'].includes(methodUpper) ||
    (originalTotalCost > 0 && discountAmount >= originalTotalCost);

  const actualPaid = isFreeOrWaiver ? 0 : Math.max(0, originalTotalCost - discountAmount);
  const maxRefundable = Math.max(0, actualPaid - originalLateFee);

  const rawEntryCost =
    reg.entry_cost !== null && reg.entry_cost !== undefined
      ? Number(reg.entry_cost)
      : Math.max(0, originalTotalCost - originalLateFee);
  const originalEntryCost = Math.max(0, rawEntryCost);

  const deltaBase = Math.round(newCost.entryCost - originalEntryCost);
  const direction: 'extend' | 'reduce' | 'same' =
    deltaBase > 0 ? 'extend' : deltaBase < 0 ? 'reduce' : 'same';

  const extraBaseAmount = deltaBase > 0 ? deltaBase : 0;
  const surchargePercent = Number(camp.payment_config?.surcharge_percent || 0);
  const surchargeAmount =
    extraBaseAmount > 0 && surchargePercent > 0
      ? Math.round((extraBaseAmount * surchargePercent) / 100)
      : 0;
  const totalPayable = extraBaseAmount + surchargeAmount;

  const reductionBaseAmount = deltaBase < 0 ? Math.abs(deltaBase) : 0;
  const refundAmount =
    reductionBaseAmount > 0 && !isFreeOrWaiver
      ? Math.min(maxRefundable, reductionBaseAmount)
      : 0;

  const newTotalCost =
    deltaBase > 0
      ? originalTotalCost + extraBaseAmount
      : deltaBase < 0
        ? Math.max(originalLateFee, originalTotalCost - reductionBaseAmount)
        : originalTotalCost;

  return {
    direction,
    newCost,
    originalEntryCost,
    originalTotalCost,
    originalLateFee,
    discountAmount,
    actualPaid,
    maxRefundable,
    deltaBase,
    extraBaseAmount,
    surchargePercent,
    surchargeAmount,
    totalPayable,
    reductionBaseAmount,
    refundAmount,
    newTotalCost,
    isFreeOrWaiver,
  };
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
    discount_amount?: number | string | null;
    payment_method?: string | null;
  },
  newDates: {
    firstMealDate: string;
    firstMealType: string;
    lastMealDate: string;
    lastMealType: string;
  }
): ExtensionCostBreakdown {
  const full = computeCampDateChangeCost(camp, reg, newDates);
  return {
    newCost: full.newCost,
    originalEntryCost: full.originalEntryCost,
    originalTotalCost: full.originalTotalCost,
    originalLateFee: full.originalLateFee,
    extraBaseAmount: full.extraBaseAmount,
    surchargePercent: full.surchargePercent,
    surchargeAmount: full.surchargeAmount,
    totalPayable: full.totalPayable,
    newTotalCost: full.newTotalCost,
  };
}
