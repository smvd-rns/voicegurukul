'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Utensils,
  X,
} from 'lucide-react';
import {
  getJourneyPrasadamConfigAction,
  getUserJourneyPrasadamOrdersAction,
} from '@/app/dashboard/admin/camps/journey-prasadam-actions';
import {
  formatSlotTimeRange,
  JourneyPrasadamConfig,
  JourneyPrasadamOrder,
} from '@/lib/camps/journey-prasadam-types';

interface CampJourneyPrasadamModalProps {
  isOpen: boolean;
  onClose: () => void;
  campId: string;
  campTitle: string;
  userData: {
    id?: string;
    name?: string;
    email?: string;
    phone?: string;
    center?: string;
    current_center?: string;
    hierarchy?: any;
  } | null;
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve(false);
    if ((window as any).Razorpay) return resolve(true);
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function CampJourneyPrasadamModal({
  isOpen,
  onClose,
  campId,
  campTitle,
  userData,
}: CampJourneyPrasadamModalProps) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [config, setConfig] = useState<JourneyPrasadamConfig | null>(null);
  const [myOrders, setMyOrders] = useState<JourneyPrasadamOrder[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successOrder, setSuccessOrder] = useState<JourneyPrasadamOrder | null>(null);

  const [pocName, setPocName] = useState('');
  const [centerName, setCenterName] = useState('');
  const [phone, setPhone] = useState('');
  const [slotId, setSlotId] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen || !campId) return;

    const resolvedCenter =
      userData?.current_center ||
      userData?.center ||
      userData?.hierarchy?.currentCenter ||
      userData?.hierarchy?.center ||
      '';
    setPocName(userData?.name || '');
    setCenterName(typeof resolvedCenter === 'string' ? resolvedCenter : resolvedCenter?.name || '');
    setPhone(userData?.phone || '');
    setErrorMsg(null);
    setSuccessOrder(null);
    setQuantities({});
    setCustomValues({});

    const load = async () => {
      setLoading(true);
      try {
        const [cfgRes, ordRes] = await Promise.all([
          getJourneyPrasadamConfigAction(campId),
          getUserJourneyPrasadamOrdersAction(campId),
        ]);
        if (cfgRes.success && cfgRes.config) {
          setConfig(cfgRes.config);
          const activeSlots = (cfgRes.config.slots || []).filter((s) => s.isActive !== false);
          if (activeSlots.length > 0) {
            setSlotId(activeSlots[0].id);
          }
        } else {
          setErrorMsg(cfgRes.error || 'Could not load Journey Prasadam options.');
        }
        if (ordRes.success && ordRes.orders) {
          setMyOrders(ordRes.orders);
        }
      } catch (err: any) {
        setErrorMsg(err.message || 'Failed to load Journey Prasadam details.');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [isOpen, campId, userData]);

  const activeSlots = useMemo(
    () => (config?.slots || []).filter((s) => s.isActive !== false),
    [config]
  );

  const activeItems = useMemo(
    () => (config?.items || []).filter((i) => i.isActive !== false),
    [config]
  );

  const totals = useMemo(() => {
    let baseAmount = 0;
    let totalMealCount = 0;
    activeItems.forEach((it) => {
      const qty = Math.max(0, Math.floor(Number(quantities[it.id]) || 0));
      if (qty > 0) {
        baseAmount += Number(it.price) * qty;
        totalMealCount += qty;
      }
    });
    const surchargePercent = Number(config?.surchargePercent || 0);
    const surchargeAmount =
      surchargePercent > 0 && baseAmount > 0 ? Math.round((baseAmount * surchargePercent) / 100) : 0;
    const totalPayable = Math.round(baseAmount + surchargeAmount);
    return { baseAmount, totalMealCount, surchargePercent, surchargeAmount, totalPayable };
  }, [activeItems, quantities, config]);

  const handlePayWithRazorpay = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!pocName.trim() || !phone.trim()) {
      setErrorMsg('POC Name and Phone Number are required.');
      return;
    }
    if (!slotId) {
      setErrorMsg('Please select a collection slot date & time.');
      return;
    }
    if (totals.totalMealCount <= 0 || totals.baseAmount <= 0) {
      setErrorMsg('Please add at least 1 meal item count.');
      return;
    }

    for (const cf of config?.customFields || []) {
      if (cf.required && !String(customValues[cf.id] || '').trim()) {
        setErrorMsg(`Please fill required field: ${cf.label}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const itemsPayload = activeItems
        .map((it) => ({ itemId: it.id, quantity: Math.max(0, Math.floor(Number(quantities[it.id]) || 0)) }))
        .filter((it) => it.quantity > 0);

      const orderRes = await fetch('/api/camps/journey-prasadam/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campId,
          pocName: pocName.trim(),
          centerName: centerName.trim(),
          phone: phone.trim(),
          slotId,
          items: itemsPayload,
          customFieldValues: customValues,
        }),
      });
      const orderJson = await orderRes.json();
      if (!orderJson.success) {
        setErrorMsg(orderJson.error || 'Could not initiate Razorpay order.');
        setSubmitting(false);
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !(window as any).Razorpay) {
        setErrorMsg('Failed to load Razorpay payment gateway. Please try again.');
        setSubmitting(false);
        return;
      }

      const rzp = new (window as any).Razorpay({
        key: orderJson.keyId,
        amount: orderJson.amount,
        currency: orderJson.currency || 'INR',
        name: 'VOICE Gurukul',
        description: `Journey Prasadam • ${campTitle}`,
        order_id: orderJson.orderId,
        prefill: {
          name: pocName.trim(),
          email: userData?.email || '',
          contact: phone.trim(),
        },
        theme: { color: '#d97706' },
        modal: {
          ondismiss: () => {
            setSubmitting(false);
          },
        },
        handler: async (response: any) => {
          try {
            const verifyRes = await fetch('/api/camps/journey-prasadam/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                campId,
                pocName: pocName.trim(),
                centerName: centerName.trim(),
                phone: phone.trim(),
                email: userData?.email || '',
                slotId,
                items: itemsPayload,
                customFieldValues: customValues,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            const verifyJson = await verifyRes.json();
            if (verifyJson.success && verifyJson.order) {
              setSuccessOrder(verifyJson.order);
              setMyOrders((prev) => [verifyJson.order, ...prev]);
              setQuantities({});
            } else {
              setErrorMsg(verifyJson.error || 'Payment verification failed.');
            }
          } catch (vErr: any) {
            setErrorMsg(vErr.message || 'Error verifying payment.');
          } finally {
            setSubmitting(false);
          }
        },
      });
      rzp.open();
    } catch (err: any) {
      setErrorMsg(err.message || 'Something went wrong.');
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl border border-amber-200 shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-gradient-to-r from-amber-600 to-orange-600 text-white px-5 py-4 flex items-center justify-between rounded-t-3xl">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <Utensils className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-base leading-tight">Journey Prasadam Booking</h3>
              <p className="text-[11px] text-amber-100 font-semibold">{campTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-amber-600 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-600">Loading Journey Prasadam menu &amp; slots...</p>
            </div>
          ) : !config?.isEnabled ? (
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs font-bold text-slate-600">
              Journey Prasadam booking is not currently enabled for this camp.
            </div>
          ) : (
            <>
              {(config.collectionLocation || config.instructions) && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    {config.collectionLocation && (
                      <div className="font-black text-amber-950">
                        Collection Counter: {config.collectionLocation}
                      </div>
                    )}
                    {config.instructions && (
                      <div className="text-amber-900 font-medium whitespace-pre-line leading-relaxed">
                        {config.instructions}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold">
                  {errorMsg}
                </div>
              )}

              {successOrder && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-900 font-black text-sm">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    Journey Prasadam Booked Successfully!
                  </div>
                  <p className="text-xs text-emerald-800 font-semibold">
                    Payment ID: <span className="font-mono">{successOrder.razorpay_payment_id}</span> &bull; Slot:{' '}
                    {successOrder.slot_date} ({successOrder.slot_time}) &bull; Meals: {successOrder.total_meal_count}
                  </p>
                </div>
              )}

              <form onSubmit={handlePayWithRazorpay} className="space-y-4">
                {/* POC, Centre, Phone */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">POC Name *</label>
                    <input
                      type="text"
                      required
                      value={pocName}
                      onChange={(e) => setPocName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Centre Name</label>
                    <input
                      type="text"
                      value={centerName}
                      onChange={(e) => setCenterName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Phone Number *</label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900"
                    />
                  </div>
                </div>

                {/* Slot Time */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    Collection Date &amp; Slot Time *
                  </label>
                  {activeSlots.length === 0 ? (
                    <p className="text-xs text-rose-600 font-bold">No collection slots configured yet.</p>
                  ) : (
                    <select
                      required
                      value={slotId}
                      onChange={(e) => setSlotId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-white"
                    >
                      <option value="">-- Select Collection Slot --</option>
                      {activeSlots.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.date} &bull; {formatSlotTimeRange(s)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Meal Count / Items */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-slate-700">
                      Meal Items &amp; Count *
                    </label>
                    <span className="text-[11px] font-black text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                      Total Meals: {totals.totalMealCount}
                    </span>
                  </div>

                  {activeItems.length === 0 ? (
                    <p className="text-xs text-rose-600 font-bold">No prasadam items configured yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                      {activeItems.map((it) => {
                        const qty = quantities[it.id] || 0;
                        return (
                          <div key={it.id} className="p-3 flex items-center justify-between gap-3 bg-white">
                            <div>
                              <div className="text-xs font-black text-slate-900">
                                {it.name} <span className="text-emerald-700 ml-1">₹{it.price}</span>
                              </div>
                              {it.description && (
                                <div className="text-[11px] text-slate-500">{it.description}</div>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setQuantities((p) => ({ ...p, [it.id]: Math.max(0, (p[it.id] || 0) - 1) }))
                                }
                                className="w-7 h-7 rounded-lg border border-slate-300 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                value={qty}
                                onChange={(e) =>
                                  setQuantities((p) => ({
                                    ...p,
                                    [it.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                  }))
                                }
                                className="w-14 text-center py-1 rounded-lg border border-slate-300 text-xs font-black"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setQuantities((p) => ({ ...p, [it.id]: (p[it.id] || 0) + 1 }))
                                }
                                className="w-7 h-7 rounded-lg border border-slate-300 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Custom Fields */}
                {(config.customFields || []).length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {config.customFields.map((cf) => (
                      <div key={cf.id}>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {cf.label} {cf.required ? '*' : ''}
                        </label>
                        {cf.type === 'select' ? (
                          <select
                            required={cf.required}
                            value={customValues[cf.id] || ''}
                            onChange={(e) => setCustomValues((p) => ({ ...p, [cf.id]: e.target.value }))}
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                          >
                            <option value="">-- Select --</option>
                            {(cf.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={cf.type === 'number' ? 'number' : 'text'}
                            required={cf.required}
                            value={customValues[cf.id] || ''}
                            onChange={(e) => setCustomValues((p) => ({ ...p, [cf.id]: e.target.value }))}
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* 6: Total Payment Breakdown (Razorpay Only) */}
                <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-2">
                  <div className="flex justify-between text-xs text-slate-300">
                    <span>Prasadam Subtotal ({totals.totalMealCount} meals)</span>
                    <span className="font-bold">₹{totals.baseAmount.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-300">
                    <span>Online Processing Fee ({totals.surchargePercent}%)</span>
                    <span className="font-bold">₹{totals.surchargeAmount.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="border-t border-slate-700 pt-2 flex justify-between items-center">
                    <span className="text-sm font-black">Total Payment (Razorpay Only)</span>
                    <span className="text-lg font-black text-amber-400">
                      ₹{totals.totalPayable.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || totals.totalMealCount <= 0 || !slotId}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white font-black text-sm shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                  Pay ₹{totals.totalPayable.toLocaleString('en-IN')} via Razorpay
                </button>
              </form>

              {/* My Previous Bookings */}
              {myOrders.length > 0 && (
                <div className="pt-3 border-t border-slate-200 space-y-2">
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide">
                    Your Journey Prasadam Bookings ({myOrders.length})
                  </h4>
                  <div className="space-y-2">
                    {myOrders.map((ord) => (
                      <div
                        key={ord.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-black text-slate-900">
                            {ord.slot_date} &bull; {ord.slot_time} ({ord.total_meal_count} meals)
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {ord.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} &bull; Paid ₹{ord.total_paid}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-black self-start sm:self-center ${
                            ord.is_collected
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : 'bg-amber-100 text-amber-900 border border-amber-300'
                          }`}
                        >
                          {ord.is_collected ? 'Collected ✓' : 'Pending Collection'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
