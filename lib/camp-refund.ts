import { Camp, CampMealConfig, CampRefundConfig, CampRegistration } from '@/types';

export interface RegistrationRefundDetail {
  reg_id: string;
  participant_name: string;
  camp_track: string;
  original_total: number;
  actual_paid: number;
  discount_amount: number;
  base_cost: number;
  meal_cost: number;
  acc_cost: number;
  late_fee: number;
  base_refund: number;
  meal_refund: number;
  acc_refund: number;
  refund_amount: number;
  refund_percent: number;
  policy_mode: 'PRE_CAMP' | 'DURING_CAMP' | 'AFTER_CAMP';
  tier_label: string;
  eligible_start_date?: string | null;
  sub_camp_start_date?: string | null;
  sub_camp_end_date?: string | null;
  voice_name?: string | null;
  parent_temple?: string | null;
  notes?: string;
}

export interface CampRefundCalculationResult {
  totalOriginalAmount: number;
  totalBaseFeeRefund: number;
  totalMealRefund: number;
  totalAccRefund: number;
  totalLateFee: number;
  totalRefundAmount: number;
  baseRefundPercent: number;
  tierLabel: string;
  hasDuringCamp: boolean;
  hasAfterCamp: boolean;
  registrations: RegistrationRefundDetail[];
}

export function getIstDateStr(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function extractIsoDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(parsed);
  }
  return null;
}

export function resolveMealDayIso(
  day: CampMealConfig,
  dayIndex: number,
  campStartIso: string | null
): string | null {
  if (day.full_date && /^\d{4}-\d{2}-\d{2}$/.test(day.full_date.trim())) {
    return day.full_date.trim();
  }
  if (day.date && /^\d{4}-\d{2}-\d{2}$/.test(String(day.date).trim())) {
    return String(day.date).trim();
  }
  if (!campStartIso) return null;

  const dayNum = Number(String(day.date || '').trim());
  if (!isNaN(dayNum) && dayNum >= 1 && dayNum <= 31) {
    for (let offset = -2; offset <= 90; offset++) {
      const candidate = addDaysIso(campStartIso, offset);
      if (Number(candidate.slice(8, 10)) === dayNum) {
        return candidate;
      }
    }
  }
  return addDaysIso(campStartIso, dayIndex);
}

export function resolveDateKeyToIso(
  key: string | undefined | null,
  mealPricing: CampMealConfig[],
  campStartIso: string | null
): string | null {
  if (!key) return null;
  const trimmed = String(key).trim();
  if (!trimmed) return null;

  const idx = mealPricing.findIndex(
    (m) =>
      String(m.date).trim() === trimmed ||
      (m.label && m.label.trim() === trimmed) ||
      (m.full_date && m.full_date.trim() === trimmed)
  );
  if (idx !== -1) {
    return resolveMealDayIso(mealPricing[idx], idx, campStartIso);
  }
  return extractIsoDate(trimmed);
}

function normMealType(t: string): 'Breakfast' | 'Lunch' | 'Dinner' {
  const lower = (t || '').toLowerCase();
  if (lower.startsWith('b')) return 'Breakfast';
  if (lower.startsWith('l')) return 'Lunch';
  return 'Dinner';
}

export function computeDuringCampEligibleCosts(
  camp: Camp,
  reg: Pick<
    CampRegistration,
    'first_meal_date' | 'first_meal_type' | 'last_meal_date' | 'last_meal_type' | 'meal_cost' | 'acc_cost' | 'ac_cost'
  >,
  eligibleStartIso: string,
  eligibleEndIso: string,
  campStartIso: string | null
): { eligibleMealCost: number; eligibleStayCost: number; eligibleAcCost: number } {
  const mealPricing: CampMealConfig[] = camp.meal_pricing || [];
  const regMealCost = Number(reg.meal_cost || 0);
  const regStayCost = Number(reg.acc_cost || 0);
  const regAcCost = Number(reg.ac_cost || 0);

  if (mealPricing.length === 0) {
    return { eligibleMealCost: 0, eligibleStayCost: 0, eligibleAcCost: 0 };
  }

  interface FlatMeal {
    sn: number;
    date: string;
    dayIso: string | null;
    mealType: 'Breakfast' | 'Lunch' | 'Dinner';
    price: number;
    dayIndex: number;
  }

  const flatMeals: FlatMeal[] = [];
  let snCounter = 1;
  const dayIsos: (string | null)[] = mealPricing.map((day, idx) =>
    resolveMealDayIso(day, idx, campStartIso)
  );

  mealPricing.forEach((day, dayIndex) => {
    const dayIso = dayIsos[dayIndex];
    const dStr = String(day.date);
    flatMeals.push({ sn: snCounter++, date: dStr, dayIso, mealType: 'Breakfast', price: Number(day.breakfast) || 0, dayIndex });
    flatMeals.push({ sn: snCounter++, date: dStr, dayIso, mealType: 'Lunch', price: Number(day.lunch) || 0, dayIndex });
    flatMeals.push({ sn: snCounter++, date: dStr, dayIso, mealType: 'Dinner', price: Number(day.dinner) || 0, dayIndex });
  });

  const firstType = normMealType(reg.first_meal_type);
  const lastType = normMealType(reg.last_meal_type);
  const firstDateStr = String(reg.first_meal_date || '');
  const lastDateStr = String(reg.last_meal_date || '');

  const firstMeal = flatMeals.find((m) => m.date === firstDateStr && m.mealType === firstType);
  const lastMeal = flatMeals.find((m) => m.date === lastDateStr && m.mealType === lastType);

  if (!firstMeal || !lastMeal || firstMeal.sn > lastMeal.sn) {
    return { eligibleMealCost: 0, eligibleStayCost: 0, eligibleAcCost: 0 };
  }

  // Meals ratio
  let totalBookedMealPrice = 0;
  let eligibleMealPrice = 0;
  for (let i = firstMeal.sn; i <= lastMeal.sn; i++) {
    const meal = flatMeals.find((m) => m.sn === i);
    if (meal) {
      totalBookedMealPrice += meal.price;
      if (meal.dayIso && meal.dayIso >= eligibleStartIso && meal.dayIso <= eligibleEndIso) {
        eligibleMealPrice += meal.price;
      }
    }
  }
  const eligibleMealCost =
    totalBookedMealPrice > 0 ? regMealCost * (eligibleMealPrice / totalBookedMealPrice) : 0;

  // Accommodation & per-day facility charge ratio
  const daysOfStay = Math.max(1, Math.round((lastMeal.sn - firstMeal.sn + 1) / 3));
  const accConfig = camp.accommodation_pricing || { regular_daily: 120, peak_daily: 200, ac_charge: 0 };
  const peakStartIndex = accConfig.peak_start_date
    ? mealPricing.findIndex(
        (m) =>
          m.date === accConfig.peak_start_date ||
          m.label === accConfig.peak_start_date ||
          (m.full_date && m.full_date === accConfig.peak_start_date)
      )
    : -1;
  const peakEndIndex = accConfig.peak_end_date
    ? mealPricing.findIndex(
        (m) =>
          m.date === accConfig.peak_end_date ||
          m.label === accConfig.peak_end_date ||
          (m.full_date && m.full_date === accConfig.peak_end_date)
      )
    : -1;

  let totalBookedAccPrice = 0;
  let eligibleAccPrice = 0;
  let totalBookedDays = 0;
  let eligibleDays = 0;

  for (let d = firstMeal.dayIndex; d < firstMeal.dayIndex + daysOfStay && d < mealPricing.length; d++) {
    const dayConfig = mealPricing[d];
    const dayIso = dayIsos[d];
    const isPeakByRange = peakStartIndex !== -1 && d >= peakStartIndex && (peakEndIndex === -1 || d <= peakEndIndex);
    const isPeakByNumeric =
      !isNaN(Number(dayConfig.date)) &&
      !isNaN(Number(accConfig.peak_start_date)) &&
      Number(dayConfig.date) >= Number(accConfig.peak_start_date) &&
      Number(dayConfig.date) <= Number(accConfig.peak_end_date || '999');
    const isPeak = Boolean(dayConfig.isPeak || isPeakByRange || isPeakByNumeric);
    const dayPrice = isPeak ? accConfig.peak_daily || 200 : accConfig.regular_daily || 120;

    totalBookedAccPrice += dayPrice;
    totalBookedDays += 1;

    if (dayIso && dayIso >= eligibleStartIso && dayIso <= eligibleEndIso) {
      eligibleAccPrice += dayPrice;
      eligibleDays += 1;
    }
  }

  const eligibleStayCost =
    totalBookedAccPrice > 0 ? regStayCost * (eligibleAccPrice / totalBookedAccPrice) : 0;

  const isFixedAc = accConfig.ac_charge_billing_type === 'fixed';
  const eligibleAcCost =
    !isFixedAc && totalBookedDays > 0 ? regAcCost * (eligibleDays / totalBookedDays) : 0;

  return { eligibleMealCost, eligibleStayCost, eligibleAcCost };
}

/**
 * Resolves the pre-camp refund percentage and tier label for a given date.
 */
export function resolvePreCampRefundTier(
  refundConfig: CampRefundConfig,
  todayStr: string = getIstDateStr()
): { preCampPercent: number; preCampTierLabel: string } {
  const rules = refundConfig.refund_policy_rules || [];
  const sortedRules = [...rules].sort((a, b) => {
    if (!a.cutoff_date) return 1;
    if (!b.cutoff_date) return -1;
    return a.cutoff_date.localeCompare(b.cutoff_date);
  });

  let matchedTier = sortedRules.find((r) => r.cutoff_date && todayStr <= r.cutoff_date);
  if (!matchedTier && sortedRules.length > 0) {
    matchedTier = sortedRules.find((r) => !r.cutoff_date) || sortedRules[sortedRules.length - 1];
  }

  const preCampPercent = matchedTier ? Number(matchedTier.refund_percent) : 100;
  const preCampTierLabel = matchedTier
    ? matchedTier.label
    : `Standard Policy (${preCampPercent}% Refund)`;

  return { preCampPercent, preCampTierLabel };
}

/**
 * Resolves main camp and optional sub-camp start/end ISO dates.
 */
export function resolveSubCampDateRange(
  camp: Camp,
  campTrack?: string | null
): { campStartIso: string | null; campEndIso: string | null; subStartIso: string | null; subEndIso: string | null } {
  const mealPricing = camp.meal_pricing || [];
  const campStartIso =
    extractIsoDate(camp.start_date) ||
    (mealPricing.length > 0 ? resolveMealDayIso(mealPricing[0], 0, null) : null);
  const campEndIso =
    extractIsoDate(camp.end_date) ||
    (mealPricing.length > 0
      ? resolveMealDayIso(mealPricing[mealPricing.length - 1], mealPricing.length - 1, campStartIso)
      : null);

  const selectedTrack = (campTrack || '').trim().toLowerCase();
  const trackFeeCfg = selectedTrack
    ? camp.special_waivers?.track_fees?.find(
        (t) => (t.track || '').trim().toLowerCase() === selectedTrack
      )
    : undefined;

  const subStartIso =
    resolveDateKeyToIso(trackFeeCfg?.start_date, mealPricing, campStartIso) || campStartIso;
  const subEndIso =
    resolveDateKeyToIso(trackFeeCfg?.end_date, mealPricing, campStartIso) || campEndIso;

  return { campStartIso, campEndIso, subStartIso, subEndIso };
}

/**
 * Calculates cancellation refunds for one or more registrations, supporting:
 * 1) Pre-camp date-tier rules (`refund_policy_rules`)
 * 2) During-camp per-sub-camp rules (`enable_during_camp_rule`, 0% on lockout days + base fee, configurable % on remaining booked days)
 */
export function calculateCampRefundForRegistrations(
  camp: Camp,
  regs: CampRegistration[],
  todayStr: string = getIstDateStr()
): CampRefundCalculationResult {
  const refundConfig: CampRefundConfig = camp.refund_config || {
    enable_refunds: true,
    refund_policy_rules: [],
    refund_meals: true,
    refund_accommodation: true,
  };

  const { preCampPercent, preCampTierLabel } = resolvePreCampRefundTier(refundConfig, todayStr);

  const mealPricing = camp.meal_pricing || [];
  const campStartIso =
    extractIsoDate(camp.start_date) ||
    (mealPricing.length > 0 ? resolveMealDayIso(mealPricing[0], 0, null) : null);
  const campEndIso =
    extractIsoDate(camp.end_date) ||
    (mealPricing.length > 0
      ? resolveMealDayIso(mealPricing[mealPricing.length - 1], mealPricing.length - 1, campStartIso)
      : null);

  let totalOriginalAmount = 0;
  let totalBaseFeeRefund = 0;
  let totalMealRefund = 0;
  let totalAccRefund = 0;
  let totalLateFee = 0;
  let hasDuringCamp = false;
  let hasAfterCamp = false;

  const details: RegistrationRefundDetail[] = [];

  for (const reg of regs) {
    const originalTotal = Number(reg.total_cost || 0);
    const discount = Number(reg.discount_amount || 0);
    const isFree =
      ['COUPON', 'ROLE_WAIVER', 'FREE'].includes((reg.payment_method || '').toUpperCase()) ||
      discount >= originalTotal;
    const actualPaid = isFree ? 0 : Math.max(0, originalTotal - discount);
    totalOriginalAmount += actualPaid;

    const lateFee = Number(reg.late_fee || 0);
    totalLateFee += lateFee;

    const entryCost = Number(reg.entry_cost || 0);
    const netEntryCost = Math.max(0, entryCost - discount);
    const mealCost = Number(reg.meal_cost || 0);
    const accCost = Number(reg.acc_cost || 0) + Number(reg.ac_cost || 0);
    const baseCost = Math.max(0, netEntryCost - mealCost - accCost);

    // Resolve sub-camp start/end dates (falling back to main camp dates)
    const selectedTrack = (reg.camp_track || '').trim().toLowerCase();
    const trackFeeCfg = selectedTrack
      ? camp.special_waivers?.track_fees?.find(
          (t) => (t.track || '').trim().toLowerCase() === selectedTrack
        )
      : undefined;

    const subStartIso =
      resolveDateKeyToIso(trackFeeCfg?.start_date, mealPricing, campStartIso) || campStartIso;
    const subEndIso =
      resolveDateKeyToIso(trackFeeCfg?.end_date, mealPricing, campStartIso) || campEndIso;

    let policyMode: 'PRE_CAMP' | 'DURING_CAMP' | 'AFTER_CAMP' = 'PRE_CAMP';
    let appliedPercent = preCampPercent;
    let tierLabel = preCampTierLabel;
    let eligibleStartIso: string | null = null;

    let thisBaseRefund = 0;
    let thisMealRefund = 0;
    let thisAccRefund = 0;

    if (refundConfig.enable_during_camp_rule && subStartIso && subEndIso && todayStr >= subStartIso) {
      if (todayStr > subEndIso) {
        policyMode = 'AFTER_CAMP';
        hasAfterCamp = true;
        appliedPercent = 0;
        tierLabel = 'Camp Ended (0% Refund)';
      } else {
        policyMode = 'DURING_CAMP';
        hasDuringCamp = true;
        const lockoutDays = Math.max(0, Number(refundConfig.during_camp_lockout_days ?? 2));
        const duringPercent = Math.min(100, Math.max(0, Number(refundConfig.during_camp_refund_percent ?? 30)));
        appliedPercent = duringPercent;
        eligibleStartIso = addDaysIso(todayStr, lockoutDays);
        tierLabel = `During-Camp Rule (0% on first ${lockoutDays} day${lockoutDays === 1 ? '' : 's'}, ${duringPercent}% from ${eligibleStartIso})`;

        const { eligibleMealCost, eligibleStayCost, eligibleAcCost } = computeDuringCampEligibleCosts(
          camp,
          reg,
          eligibleStartIso,
          subEndIso,
          campStartIso
        );

        thisBaseRefund = 0;
        thisMealRefund =
          !isFree && refundConfig.refund_meals !== false
            ? Math.round(eligibleMealCost * (duringPercent / 100))
            : 0;
        thisAccRefund =
          !isFree && refundConfig.refund_accommodation !== false
            ? Math.round((eligibleStayCost + eligibleAcCost) * (duringPercent / 100))
            : 0;
      }
    } else {
      thisBaseRefund = isFree ? 0 : Math.round(baseCost * (preCampPercent / 100));
      thisMealRefund =
        !isFree && refundConfig.refund_meals !== false
          ? Math.round(mealCost * (preCampPercent / 100))
          : 0;
      thisAccRefund =
        !isFree && refundConfig.refund_accommodation !== false
          ? Math.round(accCost * (preCampPercent / 100))
          : 0;
    }

    const maxEligible = Math.max(0, actualPaid - lateFee);
    const regRefund = Math.min(maxEligible, thisBaseRefund + thisMealRefund + thisAccRefund);

    totalBaseFeeRefund += thisBaseRefund;
    totalMealRefund += thisMealRefund;
    totalAccRefund += thisAccRefund;

    const noteParts: string[] = [];
    if (isFree) {
      noteParts.push('Free pass / 100% waiver (₹0 refund)');
    } else {
      if (policyMode === 'DURING_CAMP') {
        noteParts.push(`During-camp cancellation (${tierLabel})`);
      } else if (policyMode === 'AFTER_CAMP') {
        noteParts.push('Camp already ended (₹0 refund)');
      }
      if (lateFee > 0) {
        noteParts.push(`Late fee ₹${lateFee} non-refundable`);
      }
    }

    details.push({
      reg_id: reg.id || '',
      participant_name: reg.participant_name,
      camp_track: reg.camp_track,
      original_total: originalTotal,
      actual_paid: actualPaid,
      discount_amount: discount,
      base_cost: baseCost,
      meal_cost: mealCost,
      acc_cost: accCost,
      late_fee: lateFee,
      base_refund: thisBaseRefund,
      meal_refund: thisMealRefund,
      acc_refund: thisAccRefund,
      refund_amount: regRefund,
      refund_percent: appliedPercent,
      policy_mode: policyMode,
      tier_label: tierLabel,
      eligible_start_date: eligibleStartIso,
      sub_camp_start_date: subStartIso,
      sub_camp_end_date: subEndIso,
      voice_name: reg.voice_name || null,
      parent_temple: reg.parent_temple || null,
      notes: noteParts.length > 0 ? noteParts.join(' • ') : undefined,
    });
  }

  const totalRefundAmount = Math.min(
    Math.max(0, totalOriginalAmount - totalLateFee),
    totalBaseFeeRefund + totalMealRefund + totalAccRefund
  );

  // Summary percent & label for top-level breakdown
  const distinctModes = new Set(details.map((d) => d.policy_mode));
  const summaryTierLabel =
    distinctModes.size > 1
      ? 'Mixed Policy (Pre-Camp & During-Camp per Sub-Camp)'
      : details[0]?.tier_label || preCampTierLabel;
  const summaryPercent =
    distinctModes.size === 1 && details[0] ? details[0].refund_percent : preCampPercent;

  return {
    totalOriginalAmount,
    totalBaseFeeRefund,
    totalMealRefund,
    totalAccRefund,
    totalLateFee,
    totalRefundAmount,
    baseRefundPercent: summaryPercent,
    tierLabel: summaryTierLabel,
    hasDuringCamp,
    hasAfterCamp,
    registrations: details,
  };
}
