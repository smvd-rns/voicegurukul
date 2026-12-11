'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, CreditCard, Loader2, Lock, Sparkles, X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { formatParticipantMealDate } from '@/lib/camp-cost';
import { computeCampExtensionCost } from '@/lib/camps/extension-cost';
import { Camp } from '@/types';

interface CampDateExtensionModalProps {
  isOpen: boolean;
  onClose: () => void;
  registration: any | null;
  onExtensionSuccess: () => void;
}

const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner'] as const;

export default function CampDateExtensionModal({
  isOpen,
  onClose,
  registration,
  onExtensionSuccess,
}: CampDateExtensionModalProps) {
  const [firstMealDate, setFirstMealDate] = useState('');
  const [firstMealType, setFirstMealType] = useState('Breakfast');
  const [lastMealDate, setLastMealDate] = useState('');
  const [lastMealType, setLastMealType] = useState('Dinner');
  const [paying, setPaying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && registration) {
      setFirstMealDate(String(registration.first_meal_date || ''));
      setFirstMealType(String(registration.first_meal_type || 'Breakfast'));
      setLastMealDate(String(registration.last_meal_date || ''));
      setLastMealType(String(registration.last_meal_type || 'Dinner'));
      setErrorMsg(null);
      setPaying(false);
    }
  }, [isOpen, registration]);

  const mealPricing = useMemo(() => {
    return Array.isArray(registration?.camp_meal_pricing) ? registration.camp_meal_pricing : [];
  }, [registration]);

  const campObj = useMemo<Camp | null>(() => {
    if (!registration) return null;
    return {
      id: registration.camp_id,
      title: registration.camp_title || 'Camp',
      slug: registration.camp_slug || '',
      meal_pricing: mealPricing,
      accommodation_pricing: registration.camp_accommodation_pricing || { regular_daily: 120, peak_daily: 200, ac_charge: 0 },
      special_waivers: registration.camp_special_waivers || {},
      payment_config: registration.camp_payment_config || {},
    } as Camp;
  }, [registration, mealPricing]);

  const breakdown = useMemo(() => {
    if (!campObj || !registration || !firstMealDate || !lastMealDate) return null;
    return computeCampExtensionCost(campObj, registration, {
      firstMealDate,
      firstMealType,
      lastMealDate,
      lastMealType,
    });
  }, [campObj, registration, firstMealDate, firstMealType, lastMealDate, lastMealType]);

  if (!isOpen || !registration) return null;

  const formatDateOption = (day: any) => {
    const formatted = formatParticipantMealDate(
      String(day.date),
      registration.camp_start_date,
      mealPricing
    );
    return formatted || day.label || String(day.date);
  };

  const handlePayAndExtend = async () => {
    if (!breakdown || breakdown.newCost.mealCount <= 0) {
      setErrorMsg('Please select a valid date range where the last meal is on or after the first meal.');
      return;
    }
    if (breakdown.extraBaseAmount <= 0 || breakdown.totalPayable <= 0) {
      setErrorMsg('Selected dates do not add any extra charges beyond your already paid pass.');
      return;
    }

    setErrorMsg(null);
    setPaying(true);

    try {
      const orderRes = await fetch('/api/camps/extend-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registrationId: registration.id,
          firstMealDate,
          firstMealType,
          lastMealDate,
          lastMealType,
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
        description: `Date Extension - ${orderData.campTitle || registration.camp_title || 'Camp'}`,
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
            toast.success('Camp dates extended and your pass has been updated!', { duration: 5000 });
            onExtensionSuccess();
            onClose();
          } catch (vErr: any) {
            setErrorMsg(vErr?.message || 'Payment succeeded, but pass update failed. Please refresh.');
            toast.error(vErr?.message || 'Verification failed');
          } finally {
            setPaying(false);
          }
        },
        modal: {
          ondismiss: () => {
            setPaying(false);
          },
        },
      };

      const rzp = new (window as any).Razorpay(options);
      rzp.on('payment.failed', (resp: any) => {
        setPaying(false);
        setErrorMsg(resp?.error?.description || 'Payment failed or was cancelled.');
      });
      rzp.open();
    } catch (err: any) {
      setPaying(false);
      setErrorMsg(err?.message || 'Could not start extension payment.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={() => !paying && onClose()}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-700 to-teal-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-emerald-200" />
            <div>
              <h3 className="font-black text-base leading-tight">Extend Camp Dates</h3>
              <p className="text-[11px] text-emerald-100 font-medium">{registration.camp_title}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={paying}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Locked Pass Info */}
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
                <span className="font-bold text-emerald-700">₹{Number(registration.total_cost || 0).toLocaleString('en-IN')}</span>
              </div>
            </div>
          </div>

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
                    <option key={`ft-${t}`} value={t}>{t}</option>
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
                    <option key={`lt-${t}`} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Live Cost Breakdown */}
          {breakdown && breakdown.newCost.mealCount > 0 && (
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between font-bold text-emerald-900">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  New Stay Summary ({breakdown.newCost.daysOfStay} day{breakdown.newCost.daysOfStay > 1 ? 's' : ''}, {breakdown.newCost.mealCount} meals)
                </span>
              </div>
              <div className="space-y-1 text-slate-700 pt-1 border-t border-emerald-200/70">
                <div className="flex justify-between">
                  <span>Prasadam ({breakdown.newCost.mealCount} meals)</span>
                  <span className="font-semibold">₹{breakdown.newCost.mealCost.toLocaleString('en-IN')}</span>
                </div>
                {breakdown.newCost.accCost > 0 && (
                  <div className="flex justify-between">
                    <span>Accommodation</span>
                    <span className="font-semibold">₹{breakdown.newCost.accCost.toLocaleString('en-IN')}</span>
                  </div>
                )}
                {breakdown.newCost.acCost > 0 && (
                  <div className="flex justify-between">
                    <span>Facility / Misc Charges</span>
                    <span className="font-semibold">₹{breakdown.newCost.acCost.toLocaleString('en-IN')}</span>
                  </div>
                )}
                {breakdown.newCost.baseCost > 0 && (
                  <div className="flex justify-between">
                    <span>{breakdown.newCost.baseCostLabel || 'Base / Material Fee'}</span>
                    <span className="font-semibold">₹{breakdown.newCost.baseCost.toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Late Fee</span>
                  <span>₹0 (Waived)</span>
                </div>
                <div className="flex justify-between text-slate-500 pt-1 border-t border-emerald-200/70">
                  <span>Less Already Paid (Base)</span>
                  <span>−₹{breakdown.originalEntryCost.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Extra Camp Fee</span>
                  <span>₹{breakdown.extraBaseAmount.toLocaleString('en-IN')}</span>
                </div>
                {breakdown.surchargeAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Gateway Processing Fee ({breakdown.surchargePercent}%)</span>
                    <span>₹{breakdown.surchargeAmount.toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-black text-emerald-900 pt-1.5 border-t border-emerald-300">
                  <span>Total Payable Now</span>
                  <span>₹{breakdown.totalPayable.toLocaleString('en-IN')}</span>
                </div>
              </div>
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
            disabled={paying}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={paying || !breakdown || breakdown.extraBaseAmount <= 0}
            onClick={handlePayAndExtend}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50"
          >
            {paying ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Processing...</span>
              </>
            ) : (
              <>
                <CreditCard className="w-3.5 h-3.5" />
                <span>
                  {breakdown && breakdown.totalPayable > 0
                    ? `Pay ₹${breakdown.totalPayable.toLocaleString('en-IN')} & Update Pass`
                    : 'Select Extended Dates'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
