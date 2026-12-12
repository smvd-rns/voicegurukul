'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Edit2, Landmark, Loader2, Upload, X } from 'lucide-react';
import { toast } from 'react-hot-toast';

interface CorrectionAttendee {
  id: string;
  participantName: string;
  whatsapp: string;
  email: string;
  voiceName: string;
  parentTemple: string;
  accommodation?: string;
  firstMealDate?: string;
  lastMealDate?: string;
  daysOfStay?: number;
  mealCost?: number;
  oldAccCost?: number;
  acCost?: number;
  lateFee?: number;
  entryCost?: number;
  discountAmount?: number;
  alreadyPaid?: number;
  cvTotalCost?: number;
  cvAccCost?: number;
  cvDifference?: number;
}

interface CorrectionBatch {
  batchId: string;
  campId: string;
  campTitle: string;
  campSlug: string;
  paymentMethod: string;
  paymentStatus?: string;
  correctionType?: 'payment' | 'accommodation';
  correctionReason: string;
  correctionRequestedAt?: string;
  pocName: string;
  pocContact: string;
  transactionRef: string;
  transactionDate: string;
  paymentScreenshotUrl: string;
  deductionSource: string;
  passcode?: string;
  paymentConfig?: any;
  totalAmount: number;
  alreadyPaidTotal?: number;
  attendees: CorrectionAttendee[];
}

export default function CampCorrectionBanner() {
  const [batches, setBatches] = useState<CorrectionBatch[]>([]);
  const [editingBatch, setEditingBatch] = useState<CorrectionBatch | null>(null);
  const [pocName, setPocName] = useState('');
  const [pocContact, setPocContact] = useState('');
  const [transactionRef, setTransactionRef] = useState('');
  const [transactionDate, setTransactionDate] = useState('');
  const [paymentScreenshotUrl, setPaymentScreenshotUrl] = useState('');
  const [deductionSource, setDeductionSource] = useState('');
  const [attendees, setAttendees] = useState<CorrectionAttendee[]>([]);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Accommodation Upgrade Balance state
  const [accChoices, setAccChoices] = useState<Record<string, string>>({});
  const [balancePayMethod, setBalancePayMethod] = useState<'RAZORPAY' | 'IDT' | 'INTER_TEMPLE_TRANSFER'>('RAZORPAY');
  const [balanceTxnRef, setBalanceTxnRef] = useState('');
  const [balanceTxnDate, setBalanceTxnDate] = useState(new Date().toISOString().split('T')[0]);
  const [balanceScreenshotUrl, setBalanceScreenshotUrl] = useState('');
  const [balanceDeductionSource, setBalanceDeductionSource] = useState('');
  const [balanceIdtPasscode, setBalanceIdtPasscode] = useState('');
  const [copiedBankField, setCopiedBankField] = useState<string | null>(null);

  const copyToClipboard = (text: string, field: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedBankField(field);
    setTimeout(() => setCopiedBankField(null), 1800);
  };

  const getEnabledMethods = (b: CorrectionBatch | null) => {
    const cfg = b?.paymentConfig || {};
    const hasExplicitConfig =
      cfg.enable_razorpay !== undefined || cfg.enable_idt !== undefined || cfg.enable_itt !== undefined;
    if (!hasExplicitConfig) {
      return { razorpay: true, idt: true, itt: true };
    }
    return {
      razorpay: Boolean(cfg.enable_razorpay),
      idt: Boolean(cfg.enable_idt),
      itt: Boolean(cfg.enable_itt),
    };
  };

  const findMatchedCenterIdtCode = (b: CorrectionBatch) => {
    const list = (b.paymentConfig?.center_idt_codes || []) as Array<{ center_name?: string; code?: string }>;
    if (list.length === 0) return '';
    const centerCandidate = (b.attendees?.[0]?.voiceName || b.attendees?.[0]?.parentTemple || '').trim().toLowerCase();
    const matched =
      list.find(
        (c) =>
          c.code &&
          c.center_name &&
          (c.center_name.trim().toLowerCase() === centerCandidate ||
            centerCandidate.includes(c.center_name.trim().toLowerCase()) ||
            c.center_name.trim().toLowerCase().includes(centerCandidate))
      ) || (list.length === 1 ? list[0] : null);
    return matched?.code ? String(matched.code) : '';
  };

  const loadCorrections = async () => {
    try {
      const res = await fetch('/api/camps/resubmit-correction');
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && Array.isArray(json.batches)) {
        setBatches(json.batches);
      }
    } catch {
      // ignore silent fetch errors
    }
  };

  useEffect(() => {
    loadCorrections();
  }, []);

  const openEditModal = (b: CorrectionBatch) => {
    setEditingBatch(b);
    setPocName(b.pocName || '');
    setPocContact(b.pocContact || '');
    setTransactionRef(b.transactionRef || '');
    setTransactionDate(b.transactionDate || new Date().toISOString().split('T')[0]);
    setPaymentScreenshotUrl(b.paymentScreenshotUrl || '');
    setDeductionSource(b.deductionSource || '');
    setAttendees(b.attendees.map((a) => ({ ...a })));
    if (b.correctionType === 'accommodation') {
      const initialChoices: Record<string, string> = {};
      for (const a of b.attendees) {
        // Default to CV Floor ('Yes') so manager can review & pay difference in one click
        initialChoices[a.id] = 'Yes';
      }
      setAccChoices(initialChoices);
      const enabled = getEnabledMethods(b);
      const origMethod =
        b.paymentMethod === 'IDT'
          ? 'IDT'
          : b.paymentMethod === 'INTER_TEMPLE_TRANSFER' || b.paymentMethod === 'ITT'
            ? 'INTER_TEMPLE_TRANSFER'
            : 'RAZORPAY';
      if (origMethod === 'IDT' && enabled.idt) setBalancePayMethod('IDT');
      else if (origMethod === 'INTER_TEMPLE_TRANSFER' && enabled.itt) setBalancePayMethod('INTER_TEMPLE_TRANSFER');
      else if (enabled.razorpay) setBalancePayMethod('RAZORPAY');
      else if (enabled.idt) setBalancePayMethod('IDT');
      else if (enabled.itt) setBalancePayMethod('INTER_TEMPLE_TRANSFER');

      setBalanceTxnRef('');
      setBalanceTxnDate(new Date().toISOString().split('T')[0]);
      setBalanceScreenshotUrl('');
      setBalanceDeductionSource(b.deductionSource || '');
      setBalanceIdtPasscode(b.passcode || findMatchedCenterIdtCode(b) || '');
    }
  };

  const loadRazorpayScript = () =>
    new Promise<boolean>((resolve) => {
      if (typeof window !== 'undefined' && (window as any).Razorpay) return resolve(true);
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });

  const handleUploadBalanceScreenshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingBatch) return;
    setUploadingProof(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('campTitle', editingBatch.campTitle || 'Camp');
      fd.append('devoteeName', editingBatch.pocName || 'Coordinator');
      const res = await fetch('/api/camps/upload-payment-proof', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.success && json.url) {
        setBalanceScreenshotUrl(json.url);
        toast.success('Balance payment receipt uploaded!');
      } else {
        toast.error(json.error || 'Failed to upload receipt');
      }
    } catch (err: any) {
      toast.error(err.message || 'Upload error');
    } finally {
      setUploadingProof(false);
    }
  };

  const computeRemainingBalance = () => {
    if (!editingBatch) return 0;
    return editingBatch.attendees.reduce((sum, att) => {
      const choice = accChoices[att.id] || 'Yes';
      if (choice === 'Yes') {
        return sum + (att.cvDifference ?? 0);
      }
      return sum;
    }, 0);
  };

  const handleSubmitAccommodationCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBatch) return;
    const remaining = computeRemainingBalance();
    const attendeePayload = editingBatch.attendees.map((a) => ({
      id: a.id,
      accommodation: accChoices[a.id] || 'Yes',
    }));

    setSubmitting(true);
    try {
      if (remaining > 0 && balancePayMethod === 'RAZORPAY') {
        const loaded = await loadRazorpayScript();
        if (!loaded) {
          toast.error('Unable to load Razorpay checkout. Please check your connection.');
          setSubmitting(false);
          return;
        }
        const orderRes = await fetch('/api/camps/accommodation-upgrade-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ batchId: editingBatch.batchId, attendees: attendeePayload }),
        });
        const orderJson = await orderRes.json();
        if (!orderJson.success) {
          toast.error(orderJson.error || 'Failed to create balance payment order');
          setSubmitting(false);
          return;
        }
        const rzp = new (window as any).Razorpay({
          key: orderJson.keyId,
          amount: orderJson.amount,
          currency: orderJson.currency,
          name: editingBatch.campTitle,
          description: `Accommodation Balance (${editingBatch.attendees.length} Devotee(s))`,
          order_id: orderJson.orderId,
          handler: async (response: any) => {
            try {
              const verifyRes = await fetch('/api/camps/accommodation-upgrade-verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  batchId: editingBatch.batchId,
                  attendees: attendeePayload,
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                }),
              });
              const verifyJson = await verifyRes.json();
              if (verifyJson.success) {
                toast.success(verifyJson.message || 'Accommodation updated & balance paid!');
                setBatches((prev) => prev.filter((b) => b.batchId !== editingBatch.batchId));
                setEditingBatch(null);
              } else {
                toast.error(verifyJson.error || 'Payment verification failed');
              }
            } finally {
              setSubmitting(false);
            }
          },
          modal: {
            ondismiss: () => setSubmitting(false),
          },
          theme: { color: '#d97706' },
        });
        rzp.open();
        return;
      }

      const res = await fetch('/api/camps/resubmit-accommodation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: editingBatch.batchId,
          attendees: attendeePayload,
          paymentMethod: remaining > 0 ? balancePayMethod : 'NONE',
          transactionRef: balanceTxnRef,
          transactionDate: balanceTxnDate,
          paymentScreenshotUrl: balanceScreenshotUrl,
          deductionSource: balanceDeductionSource,
          idtPasscode: balanceIdtPasscode,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || 'Accommodation updated!');
        setBatches((prev) => prev.filter((b) => b.batchId !== editingBatch.batchId));
        setEditingBatch(null);
      } else {
        toast.error(json.error || 'Failed to update accommodation');
      }
    } catch (err: any) {
      toast.error(err.message || 'Error updating accommodation');
    } finally {
      if (balancePayMethod !== 'RAZORPAY' || remaining <= 0) {
        setSubmitting(false);
      }
    }
  };

  const handleUploadScreenshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingBatch) return;
    setUploadingProof(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('campTitle', editingBatch.campTitle || 'Camp');
      fd.append('devoteeName', pocName || 'Coordinator');
      const res = await fetch('/api/camps/upload-payment-proof', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.success && json.url) {
        setPaymentScreenshotUrl(json.url);
        toast.success('New payment receipt uploaded!');
      } else {
        toast.error(json.error || 'Failed to upload receipt');
      }
    } catch (err: any) {
      toast.error(err.message || 'Upload error');
    } finally {
      setUploadingProof(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBatch) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/camps/resubmit-correction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: editingBatch.batchId,
          pocName,
          pocContact,
          transactionRef,
          transactionDate,
          paymentScreenshotUrl,
          deductionSource,
          attendees,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || 'Updated and resubmitted for approval!');
        setBatches((prev) => prev.filter((b) => b.batchId !== editingBatch.batchId));
        setEditingBatch(null);
      } else {
        toast.error(json.error || 'Failed to resubmit');
      }
    } catch (err: any) {
      toast.error(err.message || 'Error resubmitting');
    } finally {
      setSubmitting(false);
    }
  };

  if (batches.length === 0) return null;

  return (
    <>
      <div className="mb-6 space-y-3">
        {batches.map((b) => (
          <div
            key={b.batchId}
            className="rounded-2xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50/70 to-amber-50 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-200/80 text-amber-950 font-black text-[11px] uppercase tracking-wider">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                  {b.correctionType === 'accommodation' ? 'Accommodation Correction Needed' : 'Correction Needed'}
                </span>
                <span className="text-xs font-bold text-slate-700">
                  {b.campTitle} • {b.attendees.length} Devotee{b.attendees.length !== 1 ? 's' : ''} • ₹{(b.alreadyPaidTotal ?? b.totalAmount).toLocaleString('en-IN')} {b.correctionType === 'accommodation' ? '(Credited)' : ''}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-amber-950">
                {b.correctionType === 'accommodation' ? 'Admin Note:' : 'Accounts Note:'} <span className="font-semibold text-amber-900">{b.correctionReason}</span>
              </p>
              <p className="text-[11px] text-slate-600">
                {b.correctionType === 'accommodation'
                  ? 'Your previous payment is safely credited. Switch accommodation (e.g., to CV Floor) for these devotees and pay only the remaining balance.'
                  : 'Your accommodation & prasadam spots remain reserved as Pending. Edit your details and resubmit — no need to start over.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openEditModal(b)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer shrink-0"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>{b.correctionType === 'accommodation' ? 'Update Accommodation & Pay Balance' : 'Edit & Resubmit'}</span>
            </button>
          </div>
        ))}
      </div>

      {editingBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 shadow-2xl border border-amber-200 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Edit2 className="w-4 h-4 text-amber-600" />
                  {editingBatch.correctionType === 'accommodation'
                    ? 'Update Accommodation & Pay Remaining Balance'
                    : 'Edit & Resubmit Transfer Details'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingBatch.campTitle} • {editingBatch.attendees.length} Devotee(s) • Already Credited: ₹{(editingBatch.alreadyPaidTotal ?? editingBatch.totalAmount).toLocaleString('en-IN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingBatch(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
              <strong className="block text-[11px] uppercase tracking-wider text-amber-800 mb-0.5">
                {editingBatch.correctionType === 'accommodation' ? 'Accommodation Review Note:' : 'Correction Requested By Accounts:'}
              </strong>
              {editingBatch.correctionReason}
            </div>

            {editingBatch.correctionType === 'accommodation' ? (
              <form onSubmit={handleSubmitAccommodationCorrection} className="space-y-4">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Already Paid / Submitted ({editingBatch.paymentMethod}):</strong>{' '}
                    ₹{(editingBatch.alreadyPaidTotal ?? editingBatch.totalAmount).toLocaleString('en-IN')}
                  </span>
                  <span className="font-black text-emerald-800">
                    Remaining Balance Due: ₹{computeRemainingBalance().toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {editingBatch.attendees.length > 1 && (
                    <div className="flex items-center justify-between px-1 pb-1">
                      <span className="text-[11px] font-bold text-slate-600">
                        Batch of {editingBatch.attendees.length} Devotees — select accommodation per devotee:
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next: Record<string, string> = {};
                            editingBatch.attendees.forEach((a) => { next[a.id] = 'Yes'; });
                            setAccChoices(next);
                          }}
                          className="text-[10.5px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 hover:bg-amber-200 cursor-pointer"
                        >
                          All CV Floor
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next: Record<string, string> = {};
                            editingBatch.attendees.forEach((a) => { next[a.id] = 'No'; });
                            setAccChoices(next);
                          }}
                          className="text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-800 hover:bg-slate-300 cursor-pointer"
                        >
                          All Day Scholar
                        </button>
                      </div>
                    </div>
                  )}
                  {editingBatch.attendees.map((att, idx) => (
                    <div key={att.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          {idx + 1}. {att.participantName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {att.voiceName || att.parentTemple}
                          {att.daysOfStay ? ` • ${att.daysOfStay} night(s)` : ''}
                          {' • '}Credited: ₹{(att.alreadyPaid ?? 0).toLocaleString('en-IN')}
                          {(accChoices[att.id] || 'Yes') === 'Yes' && (
                            <span className="text-amber-800 font-semibold">
                              {' '}• CV Stay: ₹{(att.cvAccCost ?? 0).toLocaleString('en-IN')}
                              {(att.oldAccCost ?? 0) > 0 ? ` (Prev Stay: ₹${att.oldAccCost?.toLocaleString('en-IN')})` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      <select
                        value={accChoices[att.id] || 'Yes'}
                        onChange={(e) => setAccChoices((prev) => ({ ...prev, [att.id]: e.target.value }))}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                      >
                        <option value="Yes">
                          CV Floor Accommodation (+₹{(att.cvDifference ?? 0).toLocaleString('en-IN')})
                        </option>
                        <option value="No">Day Scholar / No Stay (+₹0)</option>
                      </select>
                    </div>
                  ))}
                </div>

                {/* Transparent Batch Cost Breakdown */}
                {(() => {
                  const sumMeals = editingBatch.attendees.reduce((s, a) => s + (a.mealCost || 0), 0);
                  const sumOldAcc = editingBatch.attendees.reduce((s, a) => s + (a.oldAccCost || 0), 0);
                  const sumAc = editingBatch.attendees.reduce((s, a) => s + (a.acCost || 0), 0);
                  const sumLate = editingBatch.attendees.reduce((s, a) => s + (a.lateFee || 0), 0);
                  const sumEntry = editingBatch.attendees.reduce((s, a) => s + (a.entryCost || 0), 0);
                  const sumDiscount = editingBatch.attendees.reduce((s, a) => s + (a.discountAmount || 0), 0);
                  const sumNewCvAcc = editingBatch.attendees.reduce(
                    (s, a) => s + ((accChoices[a.id] || 'Yes') === 'Yes' ? (a.cvAccCost || 0) : 0),
                    0
                  );
                  const remaining = computeRemainingBalance();

                  return (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11.5px] space-y-1.5">
                      <div className="font-black text-slate-800 uppercase tracking-wider text-[10.5px]">
                        How Your Remaining Balance Is Calculated ({editingBatch.attendees.length} Devotee{editingBatch.attendees.length !== 1 ? 's' : ''})
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-slate-600">
                        {sumMeals > 0 && (
                          <>
                            <span>Meals / Prasadam (Already Paid):</span>
                            <span className="text-right font-semibold text-slate-800">₹{sumMeals.toLocaleString('en-IN')}</span>
                          </>
                        )}
                        {sumOldAcc > 0 && (
                          <>
                            <span>Previous Stay (Already Paid):</span>
                            <span className="text-right font-semibold text-slate-800">₹{sumOldAcc.toLocaleString('en-IN')}</span>
                          </>
                        )}
                        {sumLate > 0 && (
                          <>
                            <span>Late Fee (Already Paid):</span>
                            <span className="text-right font-semibold text-slate-800">₹{sumLate.toLocaleString('en-IN')}</span>
                          </>
                        )}
                        {sumEntry > 0 && (
                          <>
                            <span>Misc / Entry / Track Charges (Already Paid):</span>
                            <span className="text-right font-semibold text-slate-800">₹{sumEntry.toLocaleString('en-IN')}</span>
                          </>
                        )}
                        {sumAc > 0 && (
                          <>
                            <span>AC Charges (Already Paid):</span>
                            <span className="text-right font-semibold text-slate-800">₹{sumAc.toLocaleString('en-IN')}</span>
                          </>
                        )}
                        {sumDiscount > 0 && (
                          <>
                            <span>Discount Applied:</span>
                            <span className="text-right font-semibold text-emerald-700">-₹{sumDiscount.toLocaleString('en-IN')}</span>
                          </>
                        )}
                        <span className="font-bold text-emerald-800 pt-1 border-t border-slate-200">Total Already Credited:</span>
                        <span className="text-right font-black text-emerald-800 pt-1 border-t border-slate-200">
                          ₹{(editingBatch.alreadyPaidTotal ?? editingBatch.totalAmount).toLocaleString('en-IN')}
                        </span>
                        <span className="pt-1">New CV Floor Stay ({editingBatch.attendees.filter((a) => (accChoices[a.id] || 'Yes') === 'Yes').length} devotee(s)):</span>
                        <span className="text-right font-bold text-slate-900 pt-1">+₹{sumNewCvAcc.toLocaleString('en-IN')}</span>
                        {sumOldAcc > 0 && (
                          <>
                            <span>Less Previous Stay Credited:</span>
                            <span className="text-right font-semibold text-emerald-700">-₹{sumOldAcc.toLocaleString('en-IN')}</span>
                          </>
                        )}
                        <span className="font-black text-amber-900 pt-1 border-t border-slate-200">Remaining Balance Due:</span>
                        <span className="text-right font-black text-amber-900 pt-1 border-t border-slate-200">
                          ₹{remaining.toLocaleString('en-IN')}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-500 pt-0.5">
                        Late fees, meals, and miscellaneous/track charges already paid are preserved and never charged again.
                      </p>
                    </div>
                  );
                })()}

                {computeRemainingBalance() > 0 && (() => {
                  const enabled = getEnabledMethods(editingBatch);
                  const bank = editingBatch.paymentConfig?.itt_bank_details || {};
                  const methodOptions = [
                    enabled.razorpay ? { id: 'RAZORPAY' as const, label: 'Online (Razorpay)' } : null,
                    enabled.idt ? { id: 'IDT' as const, label: 'IDT (Dept. Transfer)' } : null,
                    enabled.itt ? { id: 'INTER_TEMPLE_TRANSFER' as const, label: 'Temple Transfer (ITT)' } : null,
                  ].filter(Boolean) as Array<{ id: 'RAZORPAY' | 'IDT' | 'INTER_TEMPLE_TRANSFER'; label: string }>;

                  return (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <label className="block text-xs font-black text-slate-800 uppercase tracking-wider">
                      Pay Remaining Balance: ₹{computeRemainingBalance().toLocaleString('en-IN')}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {methodOptions.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setBalancePayMethod(m.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                            balancePayMethod === m.id
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    {balancePayMethod === 'RAZORPAY' && (() => {
                      const surchargePct = Number(editingBatch.paymentConfig?.surcharge_percent ?? 0);
                      const baseRem = computeRemainingBalance();
                      const surchargeAmt = surchargePct > 0 && baseRem > 0 ? Math.round((baseRem * surchargePct) / 100) : 0;
                      const grandTotal = baseRem + surchargeAmt;
                      if (surchargeAmt <= 0) return null;
                      return (
                        <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Online Gateway Processing Fee ({surchargePct}%): <strong>+₹{surchargeAmt.toLocaleString('en-IN')}</strong>
                          </span>
                          <span className="font-black text-indigo-900">
                            Total Payable: ₹{grandTotal.toLocaleString('en-IN')}
                          </span>
                        </div>
                      );
                    })()}

                    {balancePayMethod === 'IDT' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Project Name (as per SERP) *</label>
                          <input
                            required
                            type="text"
                            value={balanceDeductionSource}
                            onChange={(e) => setBalanceDeductionSource(e.target.value)}
                            placeholder="e.g. NVCC VOICE / SERP Project"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold outline-none focus:border-amber-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">IDT Authorization Passcode *</label>
                          <input
                            required
                            type="text"
                            value={balanceIdtPasscode}
                            onChange={(e) => setBalanceIdtPasscode(e.target.value)}
                            placeholder="Center IDT authorization code"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold outline-none focus:border-amber-500"
                          />
                        </div>
                      </div>
                    )}

                    {balancePayMethod === 'INTER_TEMPLE_TRANSFER' && (
                      <div className="space-y-3">
                        <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                          <div className="flex items-center justify-between pb-1.5 border-b border-emerald-200/70">
                            <span className="text-[11px] font-black text-emerald-950 uppercase tracking-wider flex items-center gap-1.5">
                              <Landmark className="w-3.5 h-3.5 text-emerald-700" />
                              ISKCON to ISKCON Transfer Bank Details
                            </span>
                            <span className="text-xs font-black text-emerald-700">
                              ₹{computeRemainingBalance().toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className="text-[9.5px] uppercase font-bold text-slate-500 block">Beneficiary Name</span>
                              <span className="font-bold text-slate-900">{bank.account_name || 'Central VOICE Pune'}</span>
                            </div>
                            <div>
                              <span className="text-[9.5px] uppercase font-bold text-slate-500 block">Bank Name</span>
                              <span className="font-bold text-slate-900">{bank.bank_name || 'State Bank of India'}</span>
                            </div>
                            <div>
                              <span className="text-[9.5px] uppercase font-bold text-slate-500 block">Account Number</span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-slate-900">{bank.account_number || '---'}</span>
                                {bank.account_number && (
                                  <button type="button" onClick={() => copyToClipboard(bank.account_number, 'acc')} className="text-slate-400 hover:text-emerald-700 cursor-pointer">
                                    {copiedBankField === 'acc' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div>
                              <span className="text-[9.5px] uppercase font-bold text-slate-500 block">IFSC Code</span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-slate-900">{bank.ifsc_code || '---'}</span>
                                {bank.ifsc_code && (
                                  <button type="button" onClick={() => copyToClipboard(bank.ifsc_code, 'ifsc')} className="text-slate-400 hover:text-emerald-700 cursor-pointer">
                                    {copiedBankField === 'ifsc' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                  </button>
                                )}
                              </div>
                            </div>
                            {bank.branch_name && (
                              <div>
                                <span className="text-[9.5px] uppercase font-bold text-slate-500 block">Branch</span>
                                <span className="font-medium text-slate-800">{bank.branch_name}</span>
                              </div>
                            )}
                            {bank.upi_id && (
                              <div>
                                <span className="text-[9.5px] uppercase font-bold text-slate-500 block">UPI ID / VPA</span>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono font-bold text-emerald-800">{bank.upi_id}</span>
                                  <button type="button" onClick={() => copyToClipboard(bank.upi_id, 'upi')} className="text-slate-400 hover:text-emerald-700 cursor-pointer">
                                    {copiedBankField === 'upi' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          {bank.instructions && (
                            <div className="pt-1.5 border-t border-emerald-200/60 text-[10.5px] text-emerald-900 font-medium">
                              💡 {bank.instructions}
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Bank UTR / Transaction Ref *</label>
                            <input
                              required
                              type="text"
                              value={balanceTxnRef}
                              onChange={(e) => setBalanceTxnRef(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold outline-none focus:border-amber-500"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Transfer Date *</label>
                            <input
                              required
                              type="date"
                              value={balanceTxnDate}
                              onChange={(e) => setBalanceTxnDate(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold outline-none focus:border-amber-500"
                            />
                          </div>
                          <div className="sm:col-span-2 flex items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold text-xs cursor-pointer">
                              {uploadingProof ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                              <span>{uploadingProof ? 'Uploading...' : 'Upload Balance Receipt'}</span>
                              <input type="file" accept="image/*,.pdf" className="hidden" onChange={handleUploadBalanceScreenshot} />
                            </label>
                            {balanceScreenshotUrl && (
                              <a href={balanceScreenshotUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-emerald-700 underline">
                                View Uploaded Receipt
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })()}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingBatch(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || uploadingProof}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>
                      {submitting
                        ? 'Processing...'
                        : computeRemainingBalance() > 0 && balancePayMethod === 'RAZORPAY'
                          ? (() => {
                              const baseRem = computeRemainingBalance();
                              const pct = Number(editingBatch.paymentConfig?.surcharge_percent ?? 0);
                              const fee = pct > 0 ? Math.round((baseRem * pct) / 100) : 0;
                              return `Pay ₹${(baseRem + fee).toLocaleString('en-IN')} & Confirm`;
                            })()
                          : 'Confirm Accommodation & Submit'}
                    </span>
                  </button>
                </div>
              </form>
            ) : (
            <form onSubmit={handleSubmitCorrection} className="space-y-4">
              {/* Payment & POC Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">POC / Coordinator Name *</label>
                  <input
                    required
                    type="text"
                    value={pocName}
                    onChange={(e) => setPocName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">POC Mobile Number *</label>
                  <input
                    required
                    type="text"
                    value={pocContact}
                    onChange={(e) => setPocContact(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-amber-500"
                  />
                </div>

                {(editingBatch.paymentMethod === 'INTER_TEMPLE_TRANSFER' || editingBatch.paymentMethod === 'ITT') ? (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Bank UTR / Transaction Ref *</label>
                      <input
                        required
                        type="text"
                        value={transactionRef}
                        onChange={(e) => setTransactionRef(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Transfer Date *</label>
                      <input
                        required
                        type="date"
                        value={transactionDate}
                        onChange={(e) => setTransactionDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700">Payment Receipt Screenshot</label>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs cursor-pointer">
                          {uploadingProof ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                          <span>{uploadingProof ? 'Uploading...' : 'Upload New Receipt'}</span>
                          <input type="file" accept="image/*,.pdf" className="hidden" onChange={handleUploadScreenshot} />
                        </label>
                        {paymentScreenshotUrl && (
                          <a
                            href={paymentScreenshotUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-bold text-emerald-700 underline"
                          >
                            View Current Receipt
                          </a>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Project / Department Name (IDT)</label>
                      <input
                        type="text"
                        value={deductionSource}
                        onChange={(e) => setDeductionSource(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">IDT Reference / Note (Optional)</label>
                      <input
                        type="text"
                        value={transactionRef}
                        onChange={(e) => setTransactionRef(e.target.value)}
                        placeholder="e.g. SERP Voucher / Reference"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-semibold outline-none focus:border-amber-500"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Basic Attendee Details (Accommodation & Meal counts stay untouched) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 uppercase tracking-wider">
                    Attendees Basic Details ({attendees.length})
                  </label>
                  <span className="text-[10px] text-slate-500 font-semibold">
                    Stay &amp; meal counts remain preserved
                  </span>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {attendees.map((att, idx) => (
                    <div key={att.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        placeholder={`Devotee #${idx + 1} Name`}
                        value={att.participantName}
                        onChange={(e) => {
                          const next = [...attendees];
                          next[idx].participantName = e.target.value;
                          setAttendees(next);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold outline-none focus:border-amber-500"
                      />
                      <input
                        type="text"
                        placeholder="WhatsApp / Mobile"
                        value={att.whatsapp}
                        onChange={(e) => {
                          const next = [...attendees];
                          next[idx].whatsapp = e.target.value;
                          setAttendees(next);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono outline-none focus:border-amber-500"
                      />
                      <input
                        type="text"
                        placeholder="Center / VOICE"
                        value={att.voiceName}
                        onChange={(e) => {
                          const next = [...attendees];
                          next[idx].voiceName = e.target.value;
                          setAttendees(next);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs outline-none focus:border-amber-500"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingBatch(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting || uploadingProof}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{submitting ? 'Resubmitting...' : 'Save & Resubmit for Approval'}</span>
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
