import { calculateDynamicCampCost, CalculatedCostResult } from '@/lib/camp-cost';
import {
  addDaysIso,
  computeDuringCampEligibleCosts,
  getIstDateStr,
  resolvePreCampRefundTier,
  resolveSubCampDateRange,
} from '@/lib/camp-refund';
import { Camp, CampRefundConfig } from '@/types';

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
  refundPercent: number;
  refundTierLabel: string;
  refundPolicyMode: 'PRE_CAMP' | 'DURING_CAMP' | 'AFTER_CAMP' | 'DISABLED';
  refundsEnabled: boolean;
  baseRefund: number;
  mealRefund: number;
  accRefund: number;
  policyDeductionAmount: number;
  isFreeOrWaiver: boolean;
}

/**
 * Computes the cost difference (extension payment OR date-reduction refund) when modifying camp dates.
 * Late fee is ALWAYS waived (isLate = false) because the devotee already registered.
 * When reducing dates, applies the camp's cancellation/refund policy (`camp.refund_config`).
 */
export function computeCampDateChangeCost(
  camp: Camp,
  reg: {
    accommodation?: string;
    participant_type?: string;
    camp_track?: string;
    first_meal_date?: string;
    first_meal_type?: string;
    last_meal_date?: string;
    last_meal_type?: string;
    meal_cost?: number | string | null;
    acc_cost?: number | string | null;
    ac_cost?: number | string | null;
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
  },
  todayStr: string = getIstDateStr()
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

  // Apply camp cancellation/refund policy when reducing dates
  const refundConfig: CampRefundConfig = camp.refund_config || {
    enable_refunds: true,
    refund_policy_rules: [],
    refund_meals: true,
    refund_accommodation: true,
  };
  const refundsEnabled = refundConfig.enable_refunds !== false;

  let refundPercent = 100;
  let refundTierLabel = 'Standard Policy (100% Refund)';
  let refundPolicyMode: 'PRE_CAMP' | 'DURING_CAMP' | 'AFTER_CAMP' | 'DISABLED' = 'PRE_CAMP';
  let baseRefund = 0;
  let mealRefund = 0;
  let accRefund = 0;
  let refundAmount = 0;

  if (reductionBaseAmount > 0) {
    if (!refundsEnabled) {
      refundPercent = 0;
      refundPolicyMode = 'DISABLED';
      refundTierLabel = 'Refunds Disabled for This Camp (0% Refund)';
    } else if (isFreeOrWaiver) {
      refundPercent = 0;
      refundTierLabel = 'Free Pass / 100% Waiver (₹0 Refund)';
    } else {
      const { campStartIso, subStartIso, subEndIso } = resolveSubCampDateRange(camp, reg.camp_track);
      const origMealCost = Number(reg.meal_cost || 0);
      const origAccCost = Number(reg.acc_cost || 0) + Number(reg.ac_cost || 0);

      if (refundConfig.enable_during_camp_rule && subStartIso && subEndIso && todayStr >= subStartIso) {
        if (todayStr > subEndIso) {
          refundPolicyMode = 'AFTER_CAMP';
          refundPercent = 0;
          refundTierLabel = 'Camp Ended (0% Refund)';
        } else {
          refundPolicyMode = 'DURING_CAMP';
          const lockoutDays = Math.max(0, Number(refundConfig.during_camp_lockout_days ?? 2));
          const duringPercent = Math.min(100, Math.max(0, Number(refundConfig.during_camp_refund_percent ?? 30)));
          refundPercent = duringPercent;
          const eligibleStartIso = addDaysIso(todayStr, lockoutDays);
          refundTierLabel = `During-Camp Rule (0% on first ${lockoutDays} day${lockoutDays === 1 ? '' : 's'}, ${duringPercent}% from ${eligibleStartIso})`;

          const hasOriginalDates = Boolean(reg.first_meal_date && reg.last_meal_date);
          let droppedEligibleMeal = 0;
          let droppedEligibleAcc = 0;

          if (hasOriginalDates) {
            const oldEligible = computeDuringCampEligibleCosts(
              camp,
              {
                first_meal_date: reg.first_meal_date || newDates.firstMealDate,
                first_meal_type: reg.first_meal_type || newDates.firstMealType,
                last_meal_date: reg.last_meal_date || newDates.lastMealDate,
                last_meal_type: reg.last_meal_type || newDates.lastMealType,
                meal_cost: origMealCost,
                acc_cost: Number(reg.acc_cost || 0),
                ac_cost: Number(reg.ac_cost || 0),
              },
              eligibleStartIso,
              subEndIso,
              campStartIso
            );
            const newEligible = computeDuringCampEligibleCosts(
              camp,
              {
                first_meal_date: newDates.firstMealDate,
                first_meal_type: newDates.firstMealType,
                last_meal_date: newDates.lastMealDate,
                last_meal_type: newDates.lastMealType,
                meal_cost: newCost.mealCost,
                acc_cost: newCost.accCost,
                ac_cost: newCost.acCost,
              },
              eligibleStartIso,
              subEndIso,
              campStartIso
            );
            droppedEligibleMeal = Math.max(0, oldEligible.eligibleMealCost - newEligible.eligibleMealCost);
            droppedEligibleAcc = Math.max(
              0,
              (oldEligible.eligibleStayCost + oldEligible.eligibleAcCost) -
                (newEligible.eligibleStayCost + newEligible.eligibleAcCost)
            );
          } else {
            droppedEligibleMeal = Math.max(0, origMealCost - newCost.mealCost);
            droppedEligibleAcc = Math.max(0, origAccCost - (newCost.accCost + newCost.acCost));
          }

          baseRefund = 0;
          mealRefund =
            refundConfig.refund_meals !== false
              ? Math.round(droppedEligibleMeal * (duringPercent / 100))
              : 0;
          accRefund =
            refundConfig.refund_accommodation !== false
              ? Math.round(droppedEligibleAcc * (duringPercent / 100))
              : 0;
          refundAmount = Math.min(maxRefundable, reductionBaseAmount, mealRefund + accRefund);
        }
      } else {
        const { preCampPercent, preCampTierLabel } = resolvePreCampRefundTier(refundConfig, todayStr);
        refundPolicyMode = 'PRE_CAMP';
        refundPercent = preCampPercent;
        refundTierLabel = preCampTierLabel;

        let droppedMeal = Math.max(0, origMealCost - newCost.mealCost);
        let droppedAcc = Math.max(0, origAccCost - (newCost.accCost + newCost.acCost));
        let droppedBase = Math.max(0, reductionBaseAmount - droppedMeal - droppedAcc);

        // If meal+acc diff slightly exceeds total reductionBaseAmount (e.g. rounding/shift), normalize proportionally
        if (droppedMeal + droppedAcc > reductionBaseAmount && droppedMeal + droppedAcc > 0) {
          const scale = reductionBaseAmount / (droppedMeal + droppedAcc);
          droppedMeal = Math.round(droppedMeal * scale);
          droppedAcc = Math.max(0, reductionBaseAmount - droppedMeal);
          droppedBase = 0;
        }

        baseRefund = Math.round(droppedBase * (preCampPercent / 100));
        mealRefund =
          refundConfig.refund_meals !== false
            ? Math.round(droppedMeal * (preCampPercent / 100))
            : 0;
        accRefund =
          refundConfig.refund_accommodation !== false
            ? Math.round(droppedAcc * (preCampPercent / 100))
            : 0;
        refundAmount = Math.min(maxRefundable, reductionBaseAmount, baseRefund + mealRefund + accRefund);
      }
    }
  }

  const uncappedReductionRefund = Math.min(maxRefundable, reductionBaseAmount);
  const policyDeductionAmount =
    reductionBaseAmount > 0 ? Math.max(0, uncappedReductionRefund - refundAmount) : 0;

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
    refundPercent,
    refundTierLabel,
    refundPolicyMode,
    refundsEnabled,
    baseRefund,
    mealRefund,
    accRefund,
    policyDeductionAmount,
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
