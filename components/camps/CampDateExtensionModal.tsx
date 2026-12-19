'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Calendar,
  Check,
  CreditCard,
  Loader2,
  Lock,
  Sparkles,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { formatParticipantMealDate } from '@/lib/camp-cost';
import { computeCampDateChangeCost, DateChangeCostBreakdown } from '@/lib/camps/extension-cost';
import { Camp } from '@/types';

interface CampDateExtensionModalProps {
  isOpen: boolean;
  onClose: () => void;
  registration: any | null;
  eligibleBatchRegistrations?: any[];
  initialSelectAll?: boolean;
  onExtensionSuccess: () => void;
}

const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner'] as const;

export default function CampDateExtensionModal({
  isOpen,
  onClose,
  registration,
  eligibleBatchRegistrations = [],
  initialSelectAll = false,
  onExtensionSuccess,
}: CampDateExtensionModalProps) {
  const [firstMealDate, setFirstMealDate] = useState('');
  const [firstMealType, setFirstMealType] = useState('Breakfast');
  const [lastMealDate, setLastMealDate] = useState('');
  const [lastMealType, setLastMealType] = useState('Dinner');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Refund payout fields (shown when reducing dates results in a refund)
  const [payoutType, setPayoutType] = useState<'UPI' | 'BANK'>('UPI');
  const [upiId, setUpiId] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [reason, setReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const batchCandidates = useMemo(() => {
    if (!registration) return [];
    const sameCamp = (eligibleBatchRegistrations || []).filter(
      (r) =>
        r &&
        r.id &&
        r.camp_id === registration.camp_id &&
        !r.is_cancelled &&
        Boolean(r.extension_allowed)
    );
    const hasPrimary = sameCamp.some((r) => r.id === registration.id);
    return hasPrimary ? sameCamp : [registration, ...sameCamp];
  }, [registration, eligibleBatchRegistrations]);

  useEffect(() => {
    if (isOpen && registration) {
      setFirstMealDate(String(registration.first_meal_date || ''));
      setFirstMealType(String(registration.first_meal_type || 'Breakfast'));
      setLastMealDate(String(registration.last_meal_date || ''));
      setLastMealType(String(registration.last_meal_type || 'Dinner'));
      setSelectedIds(
        initialSelectAll && batchCandidates.length > 1
          ? batchCandidates.map((r) => r.id)
          : registration.id
            ? [registration.id]
            : []
      );
      setPayoutType('UPI');
      setUpiId('');
      setAccountName('');
      setAccountNumber('');
      setBankName('');
      setIfscCode('');
      setReason('');
      setErrorMsg(null);
      setSubmitting(false);
    }
  }, [isOpen, registration, initialSelectAll, batchCandidates]);

  const mealPricing = useMemo(() => {
    return Array.isArray(registration?.camp_meal_pricing) ? registration.camp_meal_pricing : [];
  }, [registration]);

  const campObj = useMemo<Camp | null>(() => {
    if (!registration) return null;
    return {
      id: registration.camp_id,
      title: registration.camp_title || 'Camp',
      slug: registration.camp_slug || '',
      start_date: registration.camp_start_date,
      end_date: registration.camp_end_date,
      meal_pricing: mealPricing,
      accommodation_pricing: registration.camp_accommodation_pricing || {
        regular_daily: 120,
        peak_daily: 200,
        ac_charge: 0,
      },
      special_waivers: registration.camp_special_waivers || {},
      payment_config: registration.camp_payment_config || {},
      refund_config: registration.camp_refund_config,
    } as Camp;
  }, [registration, mealPricing]);

  const selectedRegs = useMemo(() => {
    const idSet = new Set(selectedIds);
    return batchCandidates.filter((r) => idSet.has(r.id));
  }, [batchCandidates, selectedIds]);

  const isExtendOnlyMode = useMemo(() => {
    return selectedRegs.some((r) => r.date_modification_mode === 'extend');
  }, [selectedRegs]);

  const perRegBreakdowns = useMemo(() => {
    if (!campObj || !firstMealDate || !lastMealDate || selectedRegs.length === 0) return [];
    return selectedRegs.map((reg) => ({
      reg,
      breakdown: computeCampDateChangeCost(campObj, reg, {
        firstMealDate,
        firstMealType,
        lastMealDate,
        lastMealType,
      }),
    }));
  }, [campObj, selectedRegs, firstMealDate, firstMealType, lastMealDate, lastMealType]);

  const aggregate = useMemo(() => {
    if (perRegBreakdowns.length === 0) return null;

    const invalidMeals = perRegBreakdowns.some((x) => x.breakdown.newCost.mealCount <= 0);
    const hasPositive = perRegBreakdowns.some((x) => x.breakdown.deltaBase > 0);
    const hasNegative = perRegBreakdowns.some((x) => x.breakdown.deltaBase < 0);
    const hasMixedDirections = hasPositive && hasNegative;

    const totalOldPaid = perRegBreakdowns.reduce((s, x) => s + x.breakdown.actualPaid, 0);
    const totalOldEntry = perRegBreakdowns.reduce((s, x) => s + x.breakdown.originalEntryCost, 0);
    const totalNewEntry = perRegBreakdowns.reduce((s, x) => s + x.breakdown.newCost.entryCost, 0);
    const totalNewPrice = perRegBreakdowns.reduce(
      (s, x) =>
        s +
        (x.breakdown.isFreeOrWaiver
          ? 0
          : Math.max(0, x.breakdown.newTotalCost - x.breakdown.discountAmount)),
      0
    );
    const totalExtraBase = perRegBreakdowns.reduce((s, x) => s + x.breakdown.extraBaseAmount, 0);
    const surchargePercent = perRegBreakdowns[0]?.breakdown.surchargePercent || 0;
    const totalSurcharge =
      totalExtraBase > 0 && surchargePercent > 0
        ? Math.round((totalExtraBase * surchargePercent) / 100)
        : 0;
    const totalPayable = totalExtraBase + totalSurcharge;
    const totalRefund = perRegBreakdowns.reduce((s, x) => s + x.breakdown.refundAmount, 0);
    const totalReductionBase = perRegBreakdowns.reduce((s, x) => s + x.breakdown.reductionBaseAmount, 0);
    const totalPolicyDeduction = perRegBreakdowns.reduce((s, x) => s + x.breakdown.policyDeductionAmount, 0);
    const distinctTiers = new Set(perRegBreakdowns.map((x) => x.breakdown.refundTierLabel));
    const refundTierLabel =
      distinctTiers.size > 1
        ? 'Mixed Policy (Per Sub-Camp)'
        : perRegBreakdowns[0]?.breakdown.refundTierLabel || '';
    const refundPercent =
      distinctTiers.size === 1 ? (perRegBreakdowns[0]?.breakdown.refundPercent ?? 100) : null;
    const totalDeltaBase = perRegBreakdowns.reduce((s, x) => s + x.breakdown.deltaBase, 0);

    const hasDateChange = perRegBreakdowns.some(
      ({ reg }) =>
        String(reg.first_meal_date || '') !== firstMealDate ||
        String(reg.first_meal_type || '') !== firstMealType ||
        String(reg.last_meal_date || '') !== lastMealDate ||
        String(reg.last_meal_type || '') !== lastMealType
    );

    const direction: 'extend' | 'reduce' | 'same' =
      totalDeltaBase > 0 ? 'extend' : totalDeltaBase < 0 ? 'reduce' : 'same';

    const sampleNewCost = perRegBreakdowns[0]?.breakdown.newCost;

    return {
      invalidMeals,
      hasMixedDirections,
      hasDateChange,
      direction,
      totalOldPaid,
      totalOldEntry,
      totalNewEntry,
      totalNewPrice,
      totalExtraBase,
      surchargePercent,
      totalSurcharge,
      totalPayable,
      totalRefund,
      totalReductionBase,
      totalPolicyDeduction,
      refundTierLabel,
      refundPercent,
      totalDeltaBase,
      sampleNewCost,
      count: perRegBreakdowns.length,
    };
  }, [perRegBreakdowns, firstMealDate, firstMealType, lastMealDate, lastMealType]);

  if (!isOpen || !registration) return null;

  const formatDateOption = (day: any) => {
    const formatted = formatParticipantMealDate(
      String(day.date),
      registration.camp_start_date,
      mealPricing
    );
    return formatted || day.label || String(day.date);
  };

  const toggleSelectReg = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async () => {
    if (!aggregate || selectedRegs.length === 0) {
      setErrorMsg('Please select at least one pass to modify.');
      return;
    }
    if (aggregate.invalidMeals) {
      setErrorMsg('Please select a valid date range where the last meal is on or after the first meal.');
      return;
    }
    if (!aggregate.hasDateChange) {
      setErrorMsg('Please select different dates or meal slots from the current registration.');
      return;
    }
    if (aggregate.hasMixedDirections) {
      setErrorMsg(
        'Some selected passes increase in price while others decrease. Please modify extending and reducing passes separately.'
      );
      return;
    }
    if (aggregate.direction === 'reduce' && isExtendOnlyMode) {
      setErrorMsg(
        'Date reduction is not enabled for one or more selected passes (extend-only permission). Ask Super Admin to enable full date modification.'
      );
      return;
    }

    // Validate refund inputs when reducing dates with positive refund difference
    if (aggregate.direction === 'reduce' && aggregate.totalRefund > 0) {
      if (payoutType === 'UPI' && !upiId.trim()) {
        setErrorMsg('Please enter a valid UPI ID to receive the price-difference refund.');
        return;
      }
      if (payoutType === 'BANK' && (!accountName.trim() || !accountNumber.trim() || !ifscCode.trim())) {
        setErrorMsg('Please fill in Account Holder Name, Account Number, and IFSC Code.');
        return;
      }
      if (!reason.trim()) {
        setErrorMsg('Please enter a short reason for reducing camp dates so Accounts can process your refund.');
        return;
      }
    }

    setErrorMsg(null);
    setSubmitting(true);

    const itemsPayload = selectedRegs.map((r) => ({
      registrationId: r.id,
      firstMealDate,
      firstMealType,
      lastMealDate,
      lastMealType,
    }));

    try {
      if (aggregate.direction === 'extend') {
        const orderRes = await fetch('/api/camps/extend-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            registrationId: selectedRegs[0].id,
            firstMealDate,
            firstMealType,
            lastMealDate,
            lastMealType,
            items: itemsPayload,
          }),
        });
        const orderData = await orderRes.json();
        if (!orderRes.ok || !orderData.success) {
          throw new Error(orderData.error || 'Failed to initiate extension payment.');
        }

        if (typeof window === 'undefined' || !(window as any).Razorpay) {
          throw new Error('Payment gateway is still loading. Please try again in a moment.');
        }

        const options = {
          key: orderData.keyId,
          amount: orderData.amountPaise,
          currency: orderData.currency || 'INR',
          name: 'VOICE Gurukul',
          description: `Date Extension (${selectedRegs.length} pass${selectedRegs.length > 1 ? 'es' : ''}) - ${orderData.campTitle || registration.camp_title || 'Camp'}`,
          order_id: orderData.orderId,
          callback_url: `${window.location.origin}/api/camps/razorpay-callback`,
          prefill: {
            name: orderData.payerName || registration.participant_name || '',
            email: orderData.payerEmail || registration.email || '',
            contact: orderData.payerContact || registration.whatsapp || '',
          },
          theme: { color: '#059669' },
          handler: async (response: any) => {
            try {
              const verifyRes = await fetch('/api/camps/extend-verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              });
              const verifyData = await verifyRes.json();
              if (!verifyRes.ok || !verifyData.success) {
                throw new Error(verifyData.error || 'Payment verification failed.');
              }
              toast.success(
                selectedRegs.length > 1
                  ? `Camp dates extended and all ${selectedRegs.length} passes updated!`
                  : 'Camp dates extended and your pass has been updated!',
                { duration: 5000 }
              );
              onExtensionSuccess();
              onClose();
            } catch (vErr: any) {
              setErrorMsg(vErr?.message || 'Payment succeeded, but pass update failed. Please refresh.');
              toast.error(vErr?.message || 'Verification failed');
            } finally {
              setSubmitting(false);
            }
          },
          modal: {
            ondismiss: () => {
              setSubmitting(false);
            },
          },
        };

        const rzp = new (window as any).Razorpay(options);
        rzp.on('payment.failed', (resp: any) => {
          setSubmitting(false);
          setErrorMsg(resp?.error?.description || 'Payment failed or was cancelled.');
        });
        rzp.open();
      } else {
        // Date Reduction OR Zero-Cost Date Shift
        const modRes = await fetch('/api/camps/modify-dates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: itemsPayload,
            payoutType,
            upiId: upiId.trim(),
            accountName: accountName.trim(),
            accountNumber: accountNumber.trim(),
            bankName: bankName.trim(),
            ifscCode: ifscCode.trim(),
            reason: reason.trim(),
          }),
        });
        const modData = await modRes.json();
        if (!modRes.ok || !modData.success) {
          throw new Error(modData.error || 'Failed to update camp dates.');
        }

        if (modData.totalRefundAmount > 0) {
          toast.success(
            `Dates updated for ${modData.count} pass${modData.count > 1 ? 'es' : ''}! Refund request of ₹${Number(modData.totalRefundAmount).toLocaleString('en-IN')} sent to Accounts.`,
            { duration: 6000 }
          );
        } else {
          toast.success(
            `Camp dates updated for ${modData.count} pass${modData.count > 1 ? 'es' : ''}!`,
            { duration: 4000 }
          );
        }
        onExtensionSuccess();
        onClose();
        setSubmitting(false);
      }
    } catch (err: any) {
      setSubmitting(false);
      setErrorMsg(err?.message || 'Could not update camp dates.');
    }
  };

  const isReduction = aggregate?.direction === 'reduce';
  const isExtension = aggregate?.direction === 'extend';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 text-white flex items-center justify-between ${
            isReduction
              ? 'bg-gradient-to-r from-amber-600 to-orange-600'
              : 'bg-gradient-to-r from-emerald-700 to-teal-700'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-white/85" />
            <div>
              <h3 className="font-black text-base leading-tight">
                {isExtendOnlyMode ? 'Extend Camp Dates' : 'Modify Camp Dates'}
              </h3>
              <p className="text-[11px] text-white/85 font-medium">{registration.camp_title}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Batch / Single Pass Selection */}
          {batchCandidates.length > 1 ? (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  <Users className="w-3.5 h-3.5 text-teal-600" />
                  <span>Select Passes to Modify ({selectedIds.length} / {batchCandidates.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === batchCandidates.length
                        ? [registration.id]
                        : batchCandidates.map((r) => r.id)
                    )
                  }
                  className="text-[11px] font-bold text-teal-700 hover:text-teal-900 underline cursor-pointer"
                >
                  {selectedIds.length === batchCandidates.length ? 'Only Primary Pass' : 'Select All Approved'}
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                {batchCandidates.map((cand) => {
                  const checked = selectedIds.includes(cand.id);
                  return (
                    <label
                      key={cand.id}
                      className={`flex items-center justify-between gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-emerald-50/80 border-emerald-300 text-slate-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectReg(cand.id)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <span className="font-bold block truncate">{cand.participant_name}</span>
                          <span className="text-[10px] text-slate-500 block">
                            {cand.first_meal_date} ({cand.first_meal_type}) → {cand.last_meal_date} ({cand.last_meal_type})
                          </span>
                        </div>
                      </div>
                      <span className="font-bold text-emerald-700 shrink-0">
                        ₹{Number(cand.total_cost || 0).toLocaleString('en-IN')}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <Lock className="w-3 h-3" />
                <span>Locked Registration Details</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px] font-semibold">Participant</span>
                  <span className="font-bold text-slate-800">{registration.participant_name}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] font-semibold">Accommodation</span>
                  <span className="font-bold text-slate-800">{registration.accommodation || 'No'}</span>
                </div>
                {registration.camp_track && (
                  <div>
                    <span className="text-slate-400 block text-[10px] font-semibold">Track / Sub-Camp</span>
                    <span className="font-bold text-slate-800">{registration.camp_track}</span>
                  </div>
                )}
                <div>
                  <span className="text-slate-400 block text-[10px] font-semibold">Already Paid</span>
                  <span className="font-bold text-emerald-700">
                    ₹{Number(registration.total_cost || 0).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Date & Meal Selectors */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">First Meal Date</label>
                <select
                  value={firstMealDate}
                  onChange={(e) => setFirstMealDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                >
                  {mealPricing.map((day: any) => (
                    <option key={`first-${day.date}`} value={String(day.date)}>
                      {formatDateOption(day)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">First Meal Type</label>
                <select
                  value={firstMealType}
                  onChange={(e) => setFirstMealType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                >
                  {MEAL_TYPES.map((t) => (
                    <option key={`ft-${t}`} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Last Meal Date</label>
                <select
                  value={lastMealDate}
                  onChange={(e) => setLastMealDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                >
                  {mealPricing.map((day: any) => (
                    <option key={`last-${day.date}`} value={String(day.date)}>
                      {formatDateOption(day)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Last Meal Type</label>
                <select
                  value={lastMealType}
                  onChange={(e) => setLastMealType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                >
                  {MEAL_TYPES.map((t) => (
                    <option key={`lt-${t}`} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Live Cost & Price Difference Breakdown */}
          {aggregate && !aggregate.invalidMeals && aggregate.sampleNewCost && (
            <div
              className={`rounded-xl border p-3.5 space-y-2 text-xs ${
                isReduction
                  ? 'bg-amber-50/80 border-amber-200'
                  : 'bg-emerald-50/70 border-emerald-200'
              }`}
            >
              <div className="flex items-center justify-between font-bold text-slate-900">
                <span className="flex items-center gap-1.5">
                  <Sparkles className={`w-3.5 h-3.5 ${isReduction ? 'text-amber-600' : 'text-emerald-600'}`} />
                  <span>
                    New Stay Summary ({aggregate.sampleNewCost.daysOfStay} day
                    {aggregate.sampleNewCost.daysOfStay > 1 ? 's' : ''}, {aggregate.sampleNewCost.mealCount} meals
                    {aggregate.count > 1 ? ` × ${aggregate.count} passes` : ''})
                  </span>
                </span>
              </div>

              <div className="space-y-1 text-slate-700 pt-1 border-t border-slate-200/80">
                <div className="flex justify-between">
                  <span>Already Paid ({aggregate.count} pass{aggregate.count > 1 ? 'es' : ''})</span>
                  <span className="font-bold text-slate-900">
                    ₹{aggregate.totalOldPaid.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Revised Camp Price (Late Fee Waived)</span>
                  <span className="font-bold text-slate-900">
                    ₹{aggregate.totalNewPrice.toLocaleString('en-IN')}
                  </span>
                </div>

                {isExtension && (
                  <>
                    <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-emerald-200/70">
                      <span>Extra Camp Fee</span>
                      <span>₹{aggregate.totalExtraBase.toLocaleString('en-IN')}</span>
                    </div>
                    {aggregate.totalSurcharge > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Gateway Processing Fee ({aggregate.surchargePercent}%)</span>
                        <span>₹{aggregate.totalSurcharge.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-black text-emerald-900 pt-1.5 border-t border-emerald-300">
                      <span>Total Payable Now</span>
                      <span>₹{aggregate.totalPayable.toLocaleString('en-IN')}</span>
                    </div>
                  </>
                )}

                {isReduction && (
                  <>
                    <div className="flex justify-between text-slate-700 pt-1 border-t border-amber-200/70">
                      <span>Price Reduction Difference</span>
                      <span className="font-bold text-slate-900">
                        ₹{aggregate.totalReductionBase.toLocaleString('en-IN')}
                      </span>
                    </div>
                    {aggregate.totalPolicyDeduction > 0 && (
                      <div className="flex justify-between text-rose-700">
                        <span>
                          Cancellation Policy Deduction
                          {aggregate.refundPercent !== null ? ` (${100 - aggregate.refundPercent}% / ${aggregate.refundTierLabel})` : ` (${aggregate.refundTierLabel})`}
                        </span>
                        <span className="font-bold">
                          -₹{aggregate.totalPolicyDeduction.toLocaleString('en-IN')}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-black text-amber-900 pt-1.5 border-t border-amber-300">
                      <span>
                        Refundable Amount ({aggregate.refundPercent !== null ? `${aggregate.refundPercent}%` : 'Policy Applied'})
                      </span>
                      <span>₹{aggregate.totalRefund.toLocaleString('en-IN')}</span>
                    </div>
                    {aggregate.totalRefund === 0 && aggregate.refundTierLabel && (
                      <p className="text-[10.5px] text-amber-800 font-medium">
                        Policy: {aggregate.refundTierLabel}. Dates will still update with ₹0 refund.
                      </p>
                    )}
                  </>
                )}

                {aggregate.direction === 'same' && aggregate.hasDateChange && (
                  <div className="flex justify-between text-xs font-bold text-teal-800 pt-1.5 border-t border-teal-200">
                    <span>Price Difference</span>
                    <span>₹0 (Direct Pass Update)</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Refund Payout & Reason Section (Only when reducing dates with refund > 0) */}
          {isReduction && aggregate && aggregate.totalRefund > 0 && !isExtendOnlyMode && (
            <div className="rounded-xl bg-white border border-amber-200 p-3.5 space-y-3 text-xs">
              <div>
                <span className="block text-[11px] font-black text-slate-900 uppercase tracking-wider">
                  Refund Destination &amp; Reason for Accounts
                </span>
                <p className="text-[10.5px] text-slate-500 mt-0.5">
                  Your pass(es) will remain active with the reduced dates, and a refund request of{' '}
                  <strong className="text-amber-800">₹{aggregate.totalRefund.toLocaleString('en-IN')}</strong> will be sent to Accounts.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Reason for Reducing Dates *
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Need to depart on 5th afternoon after lunch"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayoutType('UPI')}
                  className={`py-2 px-2.5 rounded-xl border-2 transition-all cursor-pointer text-left ${
                    payoutType === 'UPI'
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <span className="text-xs font-black block">⚡ UPI ID / VPA</span>
                  <span className="text-[9.5px] opacity-75">Instant transfer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPayoutType('BANK')}
                  className={`py-2 px-2.5 rounded-xl border-2 transition-all cursor-pointer text-left ${
                    payoutType === 'BANK'
                      ? 'bg-blue-50 border-blue-500 text-blue-950'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <span className="text-xs font-black block">🏛️ Bank Account</span>
                  <span className="text-[9.5px] opacity-75">NEFT / IMPS</span>
                </button>
              </div>

              {payoutType === 'UPI' ? (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">UPI ID / VPA *</label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="e.g. devotee@okhdfcbank"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-semibold text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 outline-none"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <label className="block text-[10.5px] font-bold text-slate-700 mb-1">Account Holder Name *</label>
                    <input
                      type="text"
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      placeholder="Full name on bank account"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-700 mb-1">Account Number *</label>
                    <input
                      type="text"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder="Account No."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-mono font-semibold text-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-700 mb-1">IFSC Code *</label>
                    <input
                      type="text"
                      value={ifscCode}
                      onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                      placeholder="e.g. HDFC0001234"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-mono font-semibold text-slate-900 uppercase outline-none"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10.5px] font-bold text-slate-700 mb-1">Bank Name (Optional)</label>
                    <input
                      type="text"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="e.g. HDFC Bank"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={
              submitting ||
              !aggregate ||
              aggregate.invalidMeals ||
              !aggregate.hasDateChange ||
              aggregate.hasMixedDirections ||
              (isReduction && isExtendOnlyMode)
            }
            onClick={handleSubmit}
            className={`px-4 py-2 rounded-xl text-white text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50 ${
              isReduction
                ? 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500'
                : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500'
            }`}
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Processing...</span>
              </>
            ) : isExtension ? (
              <>
                <CreditCard className="w-3.5 h-3.5" />
                <span>Pay ₹{aggregate!.totalPayable.toLocaleString('en-IN')} &amp; Update Pass{aggregate!.count > 1 ? 'es' : ''}</span>
              </>
            ) : isReduction ? (
              <>
                <Undo2 className="w-3.5 h-3.5" />
                <span>
                  {aggregate!.totalRefund > 0
                    ? `Update Pass${aggregate!.count > 1 ? 'es' : ''} & Request ₹${aggregate!.totalRefund.toLocaleString('en-IN')} Refund`
                    : `Update Pass${aggregate!.count > 1 ? 'es' : ''}`}
                </span>
              </>
            ) : aggregate?.hasDateChange ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Update Pass Dates</span>
              </>
            ) : (
              <>
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Select New Dates</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
