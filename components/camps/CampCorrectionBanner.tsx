'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit2, Loader2, Upload, X } from 'lucide-react';
import { toast } from 'react-hot-toast';

interface CorrectionAttendee {
  id: string;
  participantName: string;
  whatsapp: string;
  email: string;
  voiceName: string;
  parentTemple: string;
}

interface CorrectionBatch {
  batchId: string;
  campId: string;
  campTitle: string;
  campSlug: string;
  paymentMethod: string;
  correctionReason: string;
  correctionRequestedAt?: string;
  pocName: string;
  pocContact: string;
  transactionRef: string;
  transactionDate: string;
  paymentScreenshotUrl: string;
  deductionSource: string;
  totalAmount: number;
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
                  Correction Needed
                </span>
                <span className="text-xs font-bold text-slate-700">
                  {b.campTitle} • {b.attendees.length} Devotee{b.attendees.length !== 1 ? 's' : ''} • ₹{b.totalAmount.toLocaleString('en-IN')}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-amber-950">
                Accounts Note: <span className="font-semibold text-amber-900">{b.correctionReason}</span>
              </p>
              <p className="text-[11px] text-slate-600">
                Your accommodation &amp; prasadam spots remain reserved as <strong>Pending</strong>. Edit your details and resubmit — no need to start over.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openEditModal(b)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer shrink-0"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>Edit &amp; Resubmit</span>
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
                  Edit &amp; Resubmit Transfer Details
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingBatch.campTitle} • {editingBatch.attendees.length} Devotee(s) • ₹{editingBatch.totalAmount.toLocaleString('en-IN')}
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
              <strong className="block text-[11px] uppercase tracking-wider text-amber-800 mb-0.5">Correction Requested By Accounts:</strong>
              {editingBatch.correctionReason}
            </div>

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
          </div>
        </div>
      )}
    </>
  );
}
