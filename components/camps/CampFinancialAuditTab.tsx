'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  DollarSign, Search, Filter, RefreshCw, AlertTriangle,
  CheckCircle, ShieldCheck, Clock, CreditCard, Landmark,
  ExternalLink, Eye, ArrowRight, Banknote, Tag, Undo2,
  X, Check, Copy, Utensils, Home, UserCheck, ShieldAlert, Users
} from 'lucide-react';
import { Camp, CampAuditTransaction } from '@/types';
import {
  getAllCampTransactionsAction,
  reconcileAndCreateCampBookingAction,
  markCampPaymentReconciledAction
} from '@/app/dashboard/admin/camps/actions';
import { calculateDynamicCampCost } from '@/lib/camp-cost';
import CampTablePagination, { paginateItems } from '@/components/camps/CampTablePagination';

interface CampFinancialAuditTabProps {
  camp: Camp;
  userAccess: {
    isSuperAdmin?: boolean;
    canPaymentApprovals?: boolean;
  };
}

export default function CampFinancialAuditTab({ camp, userAccess }: CampFinancialAuditTabProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<CampAuditTransaction[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'missing_booking' | 'confirmed' | 'failed' | 'abandoned'>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);

  // Inspection & Reconcile Modals State
  const [selectedTxn, setSelectedTxn] = useState<CampAuditTransaction | null>(null);
  const [reconcileModalOpen, setReconcileModalOpen] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);
  const [reconcileSuccess, setReconcileSuccess] = useState<string | null>(null);
  const [isSubmittingReconcile, setIsSubmittingReconcile] = useState(false);

  // Settle Externally Modal State
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [settleNotes, setSettleNotes] = useState('');
  const [isSubmittingSettle, setIsSubmittingSettle] = useState(false);

  const [copiedTxnId, setCopiedTxnId] = useState<string | null>(null);
  const [highlightedOrderId, setHighlightedOrderId] = useState<string | null>(null);

  const scrollToAuditOrder = (targetOrderId?: string) => {
    if (!targetOrderId) return;
    const performScroll = () => {
      const el = document.getElementById(`audit-txn-${targetOrderId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedOrderId(targetOrderId);
        setTimeout(() => {
          setHighlightedOrderId((curr) => (curr === targetOrderId ? null : curr));
        }, 2200);
      }
    };
    if (!document.getElementById(`audit-txn-${targetOrderId}`)) {
      setStatusFilter('all');
      setMethodFilter('all');
      setSearchTerm('');
      setTimeout(performScroll, 80);
    } else {
      performScroll();
    }
  };

  const [reconcileForm, setReconcileForm] = useState({
    campId: camp.id,
    participantName: '',
    whatsapp: '',
    email: '',
    campTrack: '',
    gender: 'Male - Bachelor',
    participantType: 'Camp Participant',
    firstMealDate: '',
    firstMealType: 'Breakfast',
    lastMealDate: '',
    lastMealType: 'Dinner',
    accommodation: 'No',
    currentCenter: 'Central VOICE',
    currentTemple: 'ISKCON NVCC • PUNE',
    notes: '',
  });

  const loadAuditData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAllCampTransactionsAction(camp.id);
      if (!res.success) {
        setError(res.error || 'Failed to load camp financial audit data');
      } else {
        setTransactions(res.transactions || []);
      }
    } catch (err: any) {
      setError(err.message || 'Error fetching audit records');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (camp?.id) {
      loadAuditData();
    }
  }, [camp?.id]);

  // Compute camp meal date options
  const campDateOptions = useMemo(() => {
    if (Array.isArray(camp.meal_pricing) && camp.meal_pricing.length > 0) {
      return camp.meal_pricing.map((m, idx) => ({
        value: String(m.date || m.full_date || `Day ${idx + 1}`),
        label: `${m.label || m.date}${m.full_date ? ` (${m.full_date})` : ''}`,
        fullDate: String(m.full_date || m.date || '')
      }));
    }
    if (camp.start_date) {
      const list: { value: string; label: string; fullDate: string }[] = [];
      const start = new Date(camp.start_date);
      const end = camp.end_date ? new Date(camp.end_date) : start;
      const curr = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      const stop = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      let dayNum = 1;
      while (curr <= stop && dayNum <= 31) {
        const y = curr.getFullYear();
        const m = String(curr.getMonth() + 1).padStart(2, '0');
        const d = String(curr.getDate()).padStart(2, '0');
        const iso = `${y}-${m}-${d}`;
        const formatted = curr.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', weekday: 'short' });
        list.push({
          value: iso,
          label: `${formatted} (Day ${dayNum})`,
          fullDate: iso
        });
        curr.setDate(curr.getDate() + 1);
        dayNum++;
      }
      return list;
    }
    return [];
  }, [camp]);

  // Ensure devotee early arrival / late departure dates are included
  const reconcileCampDateOptions = useMemo(() => {
    const dates = [...campDateOptions];
    if (reconcileForm.firstMealDate && !dates.some((d: any) => String(d.value) === String(reconcileForm.firstMealDate))) {
      dates.unshift({
        value: reconcileForm.firstMealDate,
        label: `${reconcileForm.firstMealDate} (Devotee Selected Arrival)`,
        fullDate: reconcileForm.firstMealDate
      });
    }
    if (reconcileForm.lastMealDate && !dates.some((d: any) => String(d.value) === String(reconcileForm.lastMealDate))) {
      dates.push({
        value: reconcileForm.lastMealDate,
        label: `${reconcileForm.lastMealDate} (Devotee Selected Departure)`,
        fullDate: reconcileForm.lastMealDate
      });
    }
    return dates;
  }, [campDateOptions, reconcileForm.firstMealDate, reconcileForm.lastMealDate]);

  // Live dynamic cost calculation
  const calculatedReconcileCost = useMemo(() => {
    if (!reconcileModalOpen) return null;
    try {
      const txnDate = selectedTxn?.created_at ? new Date(selectedTxn.created_at) : new Date();
      const isLateForTxn = Boolean(
        Number(camp?.late_fee) > 0 &&
        camp?.late_fee_start_date &&
        txnDate >= new Date(camp.late_fee_start_date)
      );
      return calculateDynamicCampCost(camp, {
        firstMealDate: reconcileForm.firstMealDate,
        firstMealType: reconcileForm.firstMealType,
        lastMealDate: reconcileForm.lastMealDate,
        lastMealType: reconcileForm.lastMealType,
        accommodation: reconcileForm.accommodation,
        participantType: reconcileForm.participantType || 'Camp Participant',
        campTrack: reconcileForm.campTrack
      }, isLateForTxn);
    } catch (err) {
      console.warn('Reconcile cost calculation warning:', err);
      return null;
    }
  }, [
    reconcileModalOpen,
    camp,
    selectedTxn?.created_at,
    reconcileForm.firstMealDate,
    reconcileForm.firstMealType,
    reconcileForm.lastMealDate,
    reconcileForm.lastMealType,
    reconcileForm.accommodation,
    reconcileForm.participantType,
    reconcileForm.campTrack
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, methodFilter, pageSize]);

  // Filtered transactions list
  const filteredTransactions = useMemo(() => {
    return transactions.filter(t => {
      if (statusFilter !== 'all') {
        const bStatus = t.booking_status || 'confirmed';
        if (bStatus !== statusFilter) return false;
      }
      if (methodFilter !== 'all') {
        if ((t.payment_method || '').toUpperCase() !== methodFilter.toUpperCase()) return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchName = (t.poc_name || '').toLowerCase().includes(q);
        const matchContact = (t.poc_contact || '').toLowerCase().includes(q);
        const matchEmail = (t.email || '').toLowerCase().includes(q);
        const matchTxn = (t.txn_id || '').toLowerCase().includes(q);
        const matchPayId = (t.payment_id || '').toLowerCase().includes(q);
        const matchOrderId = (t.order_id || '').toLowerCase().includes(q);
        const matchParticipants = (t.participants || []).some((p: any) =>
          (p.participant_name || '').toLowerCase().includes(q) ||
          (p.whatsapp || '').toLowerCase().includes(q)
        );
        return matchName || matchContact || matchEmail || matchTxn || matchPayId || matchOrderId || matchParticipants;
      }
      return true;
    });
  }, [transactions, statusFilter, methodFilter, searchTerm]);

  // Summary Metrics
  const metrics = useMemo(() => {
    let totalGross = 0;
    let netCashReceived = 0;
    let rzpInflow = 0;
    let rzpGrossPaid = 0;
    let rzpSurchargeTotal = 0;
    let transfersInflow = 0;
    let missingBookingsCount = 0;
    let missingBookingsAmount = 0;
    let confirmedCount = 0;
    let pendingTransfersAmount = 0;
    let pendingTransfersCount = 0;

    for (const t of transactions) {
      if ((t as any).is_extension_log) continue;
      const amt = Number(t.total_amount || 0);
      const isMissing = t.booking_status === 'missing_booking';
      const isConfirmed = t.booking_status === 'confirmed';

      if (isMissing) {
        missingBookingsCount++;
        missingBookingsAmount += amt;
      }
      if (isConfirmed) {
        confirmedCount++;
        totalGross += Number(t.gross_amount || amt);
        const isPendingVerify = t.payment_status === 'processing';

        if (!isPendingVerify) {
          netCashReceived += amt;
          if (t.payment_method === 'RAZORPAY') {
            rzpInflow += amt;
            const gross = Number(t.gross_paid_amount || (amt + (t.gateway_surcharge || 0)));
            const surcharge = Number(t.gateway_surcharge || Math.max(0, gross - amt));
            rzpGrossPaid += gross;
            rzpSurchargeTotal += surcharge;
          } else if (t.payment_method === 'INTER_TEMPLE_TRANSFER' || t.payment_method === 'IDT') {
            transfersInflow += amt;
          }
        } else {
          pendingTransfersAmount += amt;
          pendingTransfersCount++;
        }
      }
    }

    return {
      totalGross,
      netCashReceived,
      rzpInflow,
      rzpGrossPaid,
      rzpSurchargeTotal,
      transfersInflow,
      pendingTransfersAmount,
      pendingTransfersCount,
      missingBookingsCount,
      missingBookingsAmount,
      confirmedCount
    };
  }, [transactions]);

  // Open Reconcile Modal
  const openReconcileModal = (txn: CampAuditTransaction) => {
    setSelectedTxn(txn);
    const firstEntry = (txn as any).entries_payload?.[0] || txn.participants?.[0] || null;
    const tracks = (camp?.tracks && Array.isArray(camp.tracks) && camp.tracks.length > 0)
      ? camp.tracks.map((t: any) => typeof t === 'string' ? t : t.name)
      : ['GS Camp - 1st Timer', 'Senior Boys', 'Graduates', 'General Track'];

    const chosenTrack = firstEntry?.camp_track || firstEntry?.campTrack || tracks[0] || 'GS Camp - 1st Timer';

    const trackFeeObj = camp.special_waivers?.track_fees?.find(
      (tf: any) => (tf.track || '').trim().toLowerCase() === (chosenTrack || '').trim().toLowerCase()
    );

    let defaultFirstDate = campDateOptions[0]?.value || '';
    let defaultLastDate = campDateOptions[campDateOptions.length - 1]?.value || defaultFirstDate;
    let defaultFirstType = 'Breakfast';
    let defaultLastType = 'Dinner';

    if (trackFeeObj) {
      if (trackFeeObj.start_date) defaultFirstDate = trackFeeObj.start_date;
      if (trackFeeObj.end_date) defaultLastDate = trackFeeObj.end_date;
      if (trackFeeObj.start_meal_type) defaultFirstType = trackFeeObj.start_meal_type;
      if (trackFeeObj.end_meal_type) defaultLastType = trackFeeObj.end_meal_type;
    }

    // Preserve devotee's custom dates if present
    const initialFirstDate = firstEntry?.first_meal_date || firstEntry?.firstMealDate || defaultFirstDate;
    const initialLastDate = firstEntry?.last_meal_date || firstEntry?.lastMealDate || defaultLastDate;
    const initialFirstType = firstEntry?.first_meal_type || firstEntry?.firstMealType || defaultFirstType;
    const initialLastType = firstEntry?.last_meal_type || firstEntry?.lastMealType || defaultLastType;

    setReconcileForm({
      campId: camp.id,
      participantName: firstEntry?.participant_name || firstEntry?.participantName || txn.poc_name || 'Devotee',
      whatsapp: firstEntry?.whatsapp || firstEntry?.phone || txn.poc_contact || '',
      email: firstEntry?.email || txn.email || '',
      campTrack: chosenTrack,
      gender: firstEntry?.gender || 'Male - Bachelor',
      participantType: firstEntry?.participant_type || firstEntry?.participantType || 'Camp Participant',
      firstMealDate: initialFirstDate,
      firstMealType: initialFirstType,
      lastMealDate: initialLastDate,
      lastMealType: initialLastType,
      accommodation: firstEntry?.accommodation || 'No',
      currentCenter: firstEntry?.current_center || firstEntry?.currentCenter || firstEntry?.voice_name || 'Central VOICE',
      currentTemple: firstEntry?.current_temple || firstEntry?.currentTemple || firstEntry?.parent_temple || 'ISKCON NVCC • PUNE',
      notes: `Reconciled from gateway payment ${txn.payment_id || txn.txn_id}`,
    });

    setReconcileError(null);
    setReconcileSuccess(null);
    setReconcileModalOpen(true);
  };

  const submitReconcileForm = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedTxn) return;

    if (!reconcileForm.participantName.trim()) {
      setReconcileError('Participant name is required');
      return;
    }
    if (!reconcileForm.firstMealDate || !reconcileForm.lastMealDate) {
      setReconcileError('Both first meal date and last meal date are required');
      return;
    }

    setIsSubmittingReconcile(true);
    setReconcileError(null);
    setReconcileSuccess(null);

    try {
      const rawEntries = (selectedTxn as any)?.entries_payload || (selectedTxn as any)?.participants;
      const originalEntries = Array.isArray(rawEntries) ? rawEntries : [];

      const updatedFirstEntry = {
        ...(originalEntries[0] || {}),
        participant_name: reconcileForm.participantName,
        whatsapp: reconcileForm.whatsapp,
        email: reconcileForm.email,
        camp_track: reconcileForm.campTrack,
        gender: reconcileForm.gender,
        participant_type: reconcileForm.participantType,
        first_meal_date: reconcileForm.firstMealDate,
        first_meal_type: reconcileForm.firstMealType,
        last_meal_date: reconcileForm.lastMealDate,
        last_meal_type: reconcileForm.lastMealType,
        accommodation: reconcileForm.accommodation,
        current_center: reconcileForm.currentCenter,
        current_temple: reconcileForm.currentTemple,
        total_cost: calculatedReconcileCost?.totalCost || originalEntries[0]?.totalCost || originalEntries[0]?.total_cost || Number(selectedTxn.total_amount),
        meal_cost: calculatedReconcileCost?.mealCost || originalEntries[0]?.mealCost || originalEntries[0]?.meal_cost || 0,
        acc_cost: calculatedReconcileCost?.accCost || originalEntries[0]?.accCost || originalEntries[0]?.acc_cost || 0,
        ac_cost: calculatedReconcileCost?.acCost || originalEntries[0]?.acCost || originalEntries[0]?.ac_cost || 0,
        entry_cost: calculatedReconcileCost?.baseCost || calculatedReconcileCost?.entryCost || originalEntries[0]?.entryCost || originalEntries[0]?.entry_cost || 0,
      };

      const entriesToSubmit = originalEntries.length > 1
        ? [updatedFirstEntry, ...originalEntries.slice(1)]
        : [updatedFirstEntry];

      const res = await reconcileAndCreateCampBookingAction({
        campId: camp.id,
        paymentId: selectedTxn.payment_id || selectedTxn.txn_id,
        orderId: selectedTxn.order_id,
        payerName: reconcileForm.participantName,
        payerContact: reconcileForm.whatsapp,
        email: reconcileForm.email,
        amount: Number(selectedTxn.total_amount),
        entries: entriesToSubmit,
        notes: reconcileForm.notes,
      });

      if (!res.success) {
        setReconcileError(res.error || 'Failed to reconcile booking');
      } else {
        setReconcileSuccess(res.message || 'Camp booking confirmed and devotee account registered!');
        await loadAuditData();
        setTimeout(() => {
          setReconcileModalOpen(false);
        }, 1500);
      }
    } catch (err: any) {
      setReconcileError(err.message || 'Unexpected error during reconciliation');
    } finally {
      setIsSubmittingReconcile(false);
    }
  };

  const handleSettleSubmit = async () => {
    if (!selectedTxn) return;
    setIsSubmittingSettle(true);
    try {
      const res = await markCampPaymentReconciledAction({
        paymentId: selectedTxn.payment_id || selectedTxn.txn_id,
        orderId: selectedTxn.order_id,
        notes: settleNotes.trim() || undefined,
        campId: camp.id
      });
      if (res.success) {
        setSettleModalOpen(false);
        setSettleNotes('');
        await loadAuditData();
      } else {
        alert(res.error || 'Failed to update record');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to update record');
    } finally {
      setIsSubmittingSettle(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTxnId(id);
    setTimeout(() => setCopiedTxnId(null), 2000);
  };

  return (
    <div className="space-y-4">
      {/* Top Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 sm:p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <DollarSign className="w-4 h-4 sm:w-5 sm:h-5 text-amber-600 shrink-0" />
            <h2 className="text-sm sm:text-lg font-black text-slate-900 truncate">
              Financial Audit &amp; Reconciliation
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
              {camp.title}
            </span>
          </div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 line-clamp-1 sm:line-clamp-none">
            Verified ledger comparing bank/gateway receipts against Gurukul camp registrations for complete accountability.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAuditData}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-all self-stretch sm:self-auto shrink-0 cursor-pointer shadow-2xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-amber-600' : ''}`} />
          <span>Refresh Audit</span>
        </button>
      </div>

      {/* Action Needed Banner: High Visibility Alert for Missing Bookings */}
      {metrics.missingBookingsCount > 0 && (
        <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-300 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-100 border border-rose-300 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-rose-600 animate-pulse" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-black text-rose-950 flex items-center gap-2">
                <span>Action Needed: {metrics.missingBookingsCount} Gateway Payment(s) Received Without Registration!</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white animate-pulse">
                  ₹{metrics.missingBookingsAmount.toLocaleString('en-IN')} Total
                </span>
              </div>
              <p className="text-xs text-rose-800 mt-0.5">
                Devotees paid successfully on Razorpay, but Gurukul registration was not created (e.g. browser closed prematurely). Please review and confirm bookings below.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setStatusFilter('missing_booking')}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors shrink-0 cursor-pointer"
          >
            Filter Missing Bookings ({metrics.missingBookingsCount})
          </button>
        </div>
      )}

      {/* Summary Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        <div className="p-2.5 sm:p-3 bg-white rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
          <div>
            <span className="text-[9.5px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Net Cash Received</span>
            <div className="text-base sm:text-lg font-black text-slate-900 mt-0.5">
              ₹{metrics.netCashReceived.toLocaleString('en-IN')}
            </div>
          </div>
          <span className="text-[9.5px] sm:text-[10px] text-slate-400 block mt-1">
            {metrics.confirmedCount} Confirmed
          </span>
        </div>

        <div className="p-2.5 sm:p-3 bg-white rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
          <div>
            <span className="text-[9.5px] sm:text-[10px] font-bold text-emerald-700 uppercase tracking-wider flex items-center justify-between">
              <span className="flex items-center gap-1 min-w-0">
                <CreditCard className="w-3 h-3 text-emerald-600 shrink-0" />
                <span className="truncate">Razorpay</span>
              </span>
              <span className="text-[8px] sm:text-[8.5px] font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1 py-0.2 rounded shrink-0">
                Gateway
              </span>
            </span>
            <div className="text-base sm:text-lg font-black text-emerald-700 mt-0.5">
              ₹{metrics.rzpInflow.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="text-[9px] sm:text-[10px] text-slate-500 font-semibold mt-1 truncate">
            <span>Paid: <strong className="text-indigo-950 font-bold">₹{metrics.rzpGrossPaid.toLocaleString('en-IN')}</strong></span>
            {metrics.rzpSurchargeTotal > 0 && (
              <span className="text-emerald-700 font-bold ml-1">(+₹{metrics.rzpSurchargeTotal.toLocaleString('en-IN')})</span>
            )}
          </div>
        </div>

        <div className="p-2.5 sm:p-3 bg-white rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
          <div>
            <span className="text-[9.5px] sm:text-[10px] font-bold text-teal-700 uppercase tracking-wider block flex items-center gap-1">
              <Landmark className="w-3 h-3 text-teal-600 shrink-0" />
              <span className="truncate">Transfers</span>
            </span>
            <div className="text-base sm:text-lg font-black text-teal-700 mt-0.5">
              ₹{metrics.transfersInflow.toLocaleString('en-IN')}
            </div>
          </div>
          <span className="text-[9.5px] sm:text-[10px] text-slate-400 block mt-1 truncate" title={metrics.pendingTransfersAmount > 0 ? `Approved (₹${metrics.pendingTransfersAmount.toLocaleString('en-IN')} pending)` : 'Offline Transfers'}>
            {metrics.pendingTransfersAmount > 0
              ? `Approved (+₹${metrics.pendingTransfersAmount.toLocaleString('en-IN')} pend)`
              : 'Offline Transfers'}
          </span>
        </div>

        <div className={`p-2.5 sm:p-3 rounded-xl border shadow-2xs flex flex-col justify-between ${metrics.missingBookingsCount > 0 ? 'bg-rose-50 border-rose-300' : 'bg-white border-slate-200'}`}>
          <div>
            <span className={`text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wider block truncate ${metrics.missingBookingsCount > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
              Missing Bookings
            </span>
            <div className={`text-base sm:text-lg font-black mt-0.5 ${metrics.missingBookingsCount > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
              {metrics.missingBookingsCount}
            </div>
          </div>
          <span className="text-[9.5px] sm:text-[10px] text-slate-400 block mt-1 truncate">
            {metrics.missingBookingsCount > 0 ? `₹${metrics.missingBookingsAmount.toLocaleString('en-IN')} unconfirmed` : 'All reconciled'}
          </span>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-center gap-2 p-2.5 sm:p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by devotee name, phone, email, payment ID, or order ID..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center">
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="w-full sm:w-auto px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <option value="all">All Statuses ({transactions.length})</option>
            <option value="missing_booking">⚠️ Missing Booking ({metrics.missingBookingsCount})</option>
            <option value="confirmed">Confirmed ({metrics.confirmedCount})</option>
            <option value="failed">Failed Attempts</option>
            <option value="abandoned">Abandoned Orders</option>
          </select>

          <select
            value={methodFilter}
            onChange={e => setMethodFilter(e.target.value)}
            className="w-full sm:w-auto px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <option value="all">All Methods</option>
            <option value="RAZORPAY">Razorpay</option>
            <option value="INTER_TEMPLE_TRANSFER">ITT Transfer</option>
            <option value="IDT">IDT Transfer</option>
            <option value="FREE">Fee Waiver</option>
          </select>
        </div>
      </div>

      {/* Transactions List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex flex-col items-center justify-center gap-2">
            <RefreshCw className="w-6 h-6 animate-spin text-amber-600" />
            <span className="text-xs font-bold">Loading camp transactions...</span>
          </div>
        ) : error ? (
          <div className="p-8 text-center text-rose-600 space-y-2">
            <AlertTriangle className="w-8 h-8 mx-auto" />
            <div className="text-sm font-bold">{error}</div>
            <button
              onClick={loadAuditData}
              className="px-4 py-1.5 bg-rose-600 text-white text-xs font-bold rounded-xl"
            >
              Retry
            </button>
          </div>
        ) : filteredTransactions.length === 0 ? (
          <div className="p-12 text-center text-slate-400 space-y-2">
            <DollarSign className="w-10 h-10 mx-auto text-slate-300" />
            <div className="text-sm font-bold text-slate-600">No transactions match your search filter</div>
            <p className="text-xs text-slate-400">Try adjusting your search terms or filter selection.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {paginateItems(filteredTransactions, currentPage, pageSize).map((txn, idx) => {
              const isMissingBooking = txn.booking_status === 'missing_booking';
              const isConfirmed = txn.booking_status === 'confirmed';
              const isFailed = txn.booking_status === 'failed';

              return (
                <div
                  key={txn.txn_id || idx}
                  id={txn.order_id ? `audit-txn-${txn.order_id}` : undefined}
                  className={`transition-all duration-300 ${
                    highlightedOrderId && txn.order_id === highlightedOrderId
                      ? 'bg-amber-50/90 ring-2 ring-inset ring-indigo-500'
                      : isMissingBooking
                        ? 'bg-rose-50/50 hover:bg-rose-50'
                        : (txn as any).is_extension_log
                          ? 'bg-indigo-50/40 hover:bg-indigo-50/70 border-l-4 border-l-indigo-500'
                          : (txn as any).is_accommodation_upgrade_log
                            ? 'bg-teal-50/40 hover:bg-teal-50/70 border-l-4 border-l-teal-500'
                            : txn.record_type === 'journey_prasadam'
                              ? 'bg-amber-50/40 hover:bg-amber-50/70 border-l-4 border-l-amber-500'
                              : 'hover:bg-slate-50'
                  }`}
                >
                  {/* MOBILE VIEW CARD (<sm) */}
                  <div className="block sm:hidden p-2.5 space-y-1.5">
                    {/* Row 1: Devotee Name, Status & Camp Fee */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold text-xs text-slate-900 truncate">
                          {txn.poc_name || 'Devotee'}
                        </span>
                        {txn.participant_count > 1 && (
                          <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {txn.participant_count} Devotees
                          </span>
                        )}

                        {/* Status Badges */}
                        {isMissingBooking && (
                          <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-600 text-white flex items-center gap-0.5 shadow-2xs animate-pulse">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            <span>ACTION NEEDED</span>
                          </span>
                        )}
                        {isConfirmed && (
                          <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-0.5">
                            <CheckCircle className="w-2.5 h-2.5 text-emerald-600" />
                            <span>CONFIRMED</span>
                          </span>
                        )}
                        {txn.record_type === 'journey_prasadam' && (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-500 text-white border border-amber-600 shadow-2xs">
                            JOURNEY PRASADAM • {txn.journey_prasadam_details?.total_meal_count || txn.participant_count} MEALS
                          </span>
                        )}
                        {(txn as any).is_extension_log && (
                          <button
                            type="button"
                            onClick={() => scrollToAuditOrder((txn as any).parent_order_id)}
                            title="Jump to original pass transaction"
                            className="px-2 py-0.5 rounded-full text-[9px] font-black bg-indigo-600 hover:bg-indigo-700 text-white border border-indigo-700 shadow-2xs cursor-pointer transition-transform hover:scale-105"
                          >
                            PASS EXTENSION ↗
                          </button>
                        )}
                        {(txn as any).is_accommodation_upgrade_log && (
                          <button
                            type="button"
                            onClick={() => scrollToAuditOrder((txn as any).parent_order_id)}
                            title="Jump to original pass transaction"
                            className="px-2 py-0.5 rounded-full text-[9px] font-black bg-teal-600 hover:bg-teal-700 text-white border border-teal-700 shadow-2xs cursor-pointer transition-transform hover:scale-105"
                          >
                            ACCOMMODATION UPGRADE ↗
                          </button>
                        )}
                        {Array.isArray((txn as any).accommodation_upgrades) && (txn as any).accommodation_upgrades.length > 0 && (
                          <button
                            type="button"
                            onClick={() => scrollToAuditOrder((txn as any).accommodation_upgrades[0]?.order_id || (txn as any).accommodation_upgrades[0]?.payment_id)}
                            title="Jump to linked accommodation upgrade payment"
                            className="px-2 py-0.5 rounded-full text-[10px] font-black bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <span>
                              +Stay Upgrade (₹{(txn as any).accommodation_upgrades.reduce((s: number, u: any) => s + Number(u.upgrade_amount || 0), 0).toLocaleString('en-IN')}) ↗
                            </span>
                          </button>
                        )}
                        {isFailed && (
                          <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            FAILED
                          </span>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-black text-slate-900">
                          ₹{Number(txn.total_amount || 0).toLocaleString('en-IN')}
                          <span className="text-[9px] font-medium text-slate-500 ml-1">Fee</span>
                        </div>
                      </div>
                    </div>

                    {/* Row 2: Contact, Date & Paid / Surcharge */}
                    <div className="flex items-center justify-between text-[10.5px] text-slate-500 gap-2">
                      <div className="flex items-center gap-2 truncate text-slate-600 font-medium">
                        {txn.poc_contact && <span>📞 {txn.poc_contact}</span>}
                        <span>📅 {new Date(txn.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                      </div>

                      {txn.payment_method === 'RAZORPAY' && Boolean((txn.gross_paid_amount || 0) > Number(txn.total_amount || 0) || txn.gateway_surcharge) ? (
                        <div className="text-[9.5px] text-indigo-700 font-bold shrink-0">
                          Paid: ₹{(txn.gross_paid_amount || (Number(txn.total_amount) + (txn.gateway_surcharge || 0))).toLocaleString('en-IN')}
                          <span className="text-slate-400 font-normal ml-0.5">(+₹{txn.gateway_surcharge ?? Math.max(0, (txn.gross_paid_amount || 0) - Number(txn.total_amount))})</span>
                        </div>
                      ) : (
                        <span className="text-[9px] text-slate-400 shrink-0">
                          {isMissingBooking ? 'Gateway Received' : 'Reconciled'}
                        </span>
                      )}
                    </div>

                    {/* Row 3: Payment ID / Order ID & Copy Bar */}
                    <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[10px] text-slate-500 bg-slate-50/80 px-2 py-1 rounded-lg border border-slate-100">
                      <div className="flex items-center gap-1.5 min-w-0 font-mono">
                        <span className="px-1 py-0.2 bg-white border border-slate-200 rounded text-slate-700 font-sans font-extrabold text-[8.5px] uppercase shrink-0">
                          {txn.payment_method === 'RAZORPAY' ? 'RZP' : txn.payment_method}
                        </span>
                        {txn.payment_id ? (
                          <span className="truncate text-slate-700 font-medium text-[9.5px]" title={txn.payment_id}>
                            {txn.payment_id}
                          </span>
                        ) : txn.order_id ? (
                          <span className="truncate text-slate-700 font-medium text-[9.5px]" title={txn.order_id}>
                            {txn.order_id}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic font-sans text-[9px]">Direct Entry</span>
                        )}
                      </div>

                      {(txn.payment_id || txn.order_id || txn.txn_id) && (
                        <button
                          type="button"
                          onClick={() => handleCopy(txn.payment_id || txn.order_id || txn.txn_id, txn.txn_id)}
                          className="text-[9.5px] font-bold text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 px-2 py-0.5 rounded cursor-pointer flex items-center gap-1 shrink-0 transition-colors"
                        >
                          {copiedTxnId === txn.txn_id ? <Check className="w-2.5 h-2.5 text-emerald-600" /> : <Copy className="w-2.5 h-2.5" />}
                          <span>{copiedTxnId === txn.txn_id ? 'Copied' : 'Copy'}</span>
                        </button>
                      )}
                    </div>

                    {/* Row 4 (Action Buttons for Missing Bookings) */}
                    {isMissingBooking && (
                      <div className="pt-1 flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={() => openReconcileModal(txn)}
                          className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>Approve &amp; Confirm Booking</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTxn(txn);
                            setSettleModalOpen(true);
                          }}
                          className="w-full py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                        >
                          Settle Externally
                        </button>
                      </div>
                    )}
                  </div>

                  {/* DESKTOP VIEW ROW (>=sm) */}
                  <div className="hidden sm:flex sm:items-center justify-between gap-3 p-3.5 sm:p-4">
                    {/* Left: Devotee & Transaction Details */}
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-slate-900">
                          {txn.poc_name || 'Devotee'}
                        </span>
                        {txn.participant_count > 1 && (
                          <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {txn.participant_count} Devotees
                          </span>
                        )}

                        {/* Status Badges */}
                        {isMissingBooking && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white flex items-center gap-1 shadow-2xs animate-pulse">
                            <AlertTriangle className="w-3 h-3" />
                            <span>MISSING BOOKING (ACTION NEEDED)</span>
                          </span>
                        )}
                        {isConfirmed && (
                          txn.payment_status === 'processing' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-amber-600" />
                              <span>PENDING VERIFY</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                              <CheckCircle className="w-3 h-3 text-emerald-600" />
                              <span>CONFIRMED</span>
                            </span>
                          )
                        )}
                        {txn.record_type === 'journey_prasadam' && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white border border-amber-600 shadow-2xs">
                            JOURNEY PRASADAM &bull; {txn.journey_prasadam_details?.total_meal_count || txn.participant_count} MEALS
                            {txn.journey_prasadam_details?.slot_date ? ` (${txn.journey_prasadam_details.slot_date})` : ''}
                          </span>
                        )}
                        {(txn as any).is_extension_log && (
                          <button
                            type="button"
                            onClick={() => scrollToAuditOrder((txn as any).parent_order_id)}
                            title="Jump to original pass transaction"
                            className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-600 hover:bg-indigo-700 text-white border border-indigo-700 shadow-2xs cursor-pointer transition-transform hover:scale-105"
                          >
                            PASS EXTENSION ↗
                          </button>
                        )}
                        {(txn as any).is_accommodation_upgrade_log && (
                          <button
                            type="button"
                            onClick={() => scrollToAuditOrder((txn as any).parent_order_id)}
                            title="Jump to original pass transaction"
                            className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-teal-600 hover:bg-teal-700 text-white border border-teal-700 shadow-2xs cursor-pointer transition-transform hover:scale-105"
                          >
                            ACCOMMODATION UPGRADE ↗
                          </button>
                        )}
                        {Array.isArray((txn as any).extensions) && (txn as any).extensions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => scrollToAuditOrder((txn as any).extensions[(txn as any).extensions.length - 1]?.order_id)}
                            title="Jump to extension payment transaction"
                            className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-400 flex items-center gap-1 cursor-pointer transition-transform hover:scale-105"
                          >
                            <span>DATE EXTENDED (+₹{(txn as any).extensions.reduce((s: number, e: any) => s + Number(e.extra_base_amount || 0), 0).toLocaleString('en-IN')}) ↗</span>
                          </button>
                        )}
                        {Array.isArray((txn as any).accommodation_upgrades) && (txn as any).accommodation_upgrades.length > 0 && (
                          <button
                            type="button"
                            onClick={() => scrollToAuditOrder((txn as any).accommodation_upgrades[0]?.order_id || (txn as any).accommodation_upgrades[0]?.payment_id)}
                            title="Jump to linked accommodation upgrade payment"
                            className="px-2 py-0.5 rounded-full text-[10px] font-black bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <span>
                              +Stay Upgrade (₹{(txn as any).accommodation_upgrades.reduce((s: number, u: any) => s + Number(u.upgrade_amount || 0), 0).toLocaleString('en-IN')}) ↗
                            </span>
                          </button>
                        )}
                        {isFailed && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                            FAILED ATTEMPT
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-500 flex items-center gap-3 flex-wrap">
                        {txn.poc_contact && <span>📞 {txn.poc_contact}</span>}
                        {txn.email && <span>✉️ {txn.email}</span>}
                        <span>📅 {new Date(txn.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                      </div>

                      <div className="text-[11px] text-slate-500 font-mono flex items-center gap-2 pt-0.5">
                        <span className="px-1.5 py-0.5 bg-slate-100 rounded text-slate-700 font-sans font-bold">
                          {txn.payment_method}
                        </span>
                        {txn.payment_id && (
                          <span>
                            Pay: <code className="text-slate-800">{txn.payment_id}</code>
                          </span>
                        )}
                        {txn.order_id && (
                          <span>
                            Order: <code className="text-slate-800">{txn.order_id}</code>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopy(txn.payment_id || txn.txn_id, txn.txn_id)}
                          className="text-[10px] text-amber-600 hover:text-amber-800 cursor-pointer flex items-center gap-0.5"
                        >
                          {copiedTxnId === txn.txn_id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedTxnId === txn.txn_id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      {Array.isArray((txn as any).extensions) && (txn as any).extensions.length > 0 && (
                        <div className="pt-0.5 space-y-0.5">
                          {(txn as any).extensions.map((ext: any, eIdx: number) => (
                            <div
                              key={ext.order_id || eIdx}
                              className="text-[11px] text-amber-900 flex flex-wrap items-center gap-x-2 gap-y-0.5"
                            >
                              <span className="font-bold">↪ Ext #{eIdx + 1}:</span>
                              <span className="font-semibold">
                                +₹{Number(ext.extra_base_amount || 0).toLocaleString('en-IN')}
                                {Number(ext.surcharge_amount || 0) > 0 ? ` (Paid ₹${Number(ext.amount || 0).toLocaleString('en-IN')})` : ''}
                              </span>
                              {ext.first_meal_date && ext.last_meal_date && (
                                <span className="text-slate-600">
                                  • {ext.first_meal_date} {ext.first_meal_type} → {ext.last_meal_date} {ext.last_meal_type}
                                </span>
                              )}
                              {ext.payment_id && (
                                <span className="font-mono text-slate-600">
                                  • Pay: <code className="text-slate-800">{ext.payment_id}</code>
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {(txn as any).is_extension_log && (
                        <div className="pt-0.5 text-[11px] text-indigo-900 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-bold">↪ Linked to Pass:</span>
                          {(txn as any).parent_order_id && (
                            <span className="font-mono text-slate-700">
                              Order: <code className="text-slate-900">{(txn as any).parent_order_id}</code>
                            </span>
                          )}
                          {(txn as any).extension_dates && (
                            <span className="text-slate-600">
                              • Stay: {(txn as any).extension_dates}
                            </span>
                          )}
                        </div>
                      )}
                      {(txn as any).is_accommodation_upgrade_log && (
                        <div className="pt-0.5 text-[11px] text-teal-900 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-bold">↪ Linked to Pass:</span>
                          {(txn as any).parent_order_id && (
                            <span className="font-mono text-slate-700">
                              Order/Ref: <code className="text-slate-900">{(txn as any).parent_order_id}</code>
                            </span>
                          )}
                          <span className="text-slate-600">
                            • Stay Upgrade Balance ({txn.payment_method})
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Right: Amount & Action Buttons */}
                    <div className="flex flex-col items-end justify-center gap-2 shrink-0">
                      <div className="text-right">
                        <div className="flex items-baseline justify-end gap-1">
                          <span className="text-base sm:text-lg font-black text-slate-900">
                            ₹{Number(txn.total_amount || 0).toLocaleString('en-IN')}
                          </span>
                          <span className="text-[10px] text-slate-500 font-bold">
                            {(txn as any).is_extension_log
                              ? 'Extension Fee'
                              : (txn as any).is_accommodation_upgrade_log
                                ? 'Stay Balance'
                                : 'Camp Fee'}
                          </span>
                        </div>
                        {txn.payment_method === 'RAZORPAY' && Boolean((txn.gross_paid_amount || 0) > Number(txn.total_amount || 0) || txn.gateway_surcharge) ? (
                          <div className="text-[10px] text-indigo-700 font-extrabold mt-0.5" title="Total amount charged at Razorpay gateway">
                            Paid: ₹{(txn.gross_paid_amount || (Number(txn.total_amount) + (txn.gateway_surcharge || 0))).toLocaleString('en-IN')} <span className="font-medium text-slate-500">(incl. ₹{txn.gateway_surcharge ?? Math.max(0, (txn.gross_paid_amount || 0) - Number(txn.total_amount))} fee)</span>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 block">
                            {isMissingBooking ? 'Razorpay Received' : 'Net Received'}
                          </span>
                        )}
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center gap-1.5">
                        {isMissingBooking && (
                          <>
                            <button
                              type="button"
                              onClick={() => openReconcileModal(txn)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle className="w-3.5 h-3.5" />
                              <span>Approve &amp; Confirm Booking</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTxn(txn);
                                setSettleModalOpen(true);
                              }}
                              className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                            >
                              Settle Externally
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!loading && !error && filteredTransactions.length > 0 && (
          <CampTablePagination
            currentPage={currentPage}
            totalItems={filteredTransactions.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            itemLabel="transactions"
          />
        )}
      </div>

      {/* RECONCILE MODAL DIALOG */}
      {reconcileModalOpen && selectedTxn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-amber-50 to-orange-50/30">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center font-bold shadow-xs">
                  <CheckCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-base leading-snug">
                    Confirm Missing Camp Registration
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Payment ID: <code className="font-mono text-slate-800 font-bold">{selectedTxn.payment_id || selectedTxn.txn_id}</code> &bull; ₹{Number(selectedTxn.total_amount).toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReconcileModalOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={submitReconcileForm} className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
              {reconcileError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold rounded-xl flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{reconcileError}</span>
                </div>
              )}

              {reconcileSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold rounded-xl flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{reconcileSuccess}</span>
                </div>
              )}

              {/* Devotee Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                    Participant Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={reconcileForm.participantName}
                    onChange={e => setReconcileForm(prev => ({ ...prev, participantName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                    WhatsApp / Phone Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={reconcileForm.whatsapp}
                    onChange={e => setReconcileForm(prev => ({ ...prev, whatsapp: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    value={reconcileForm.email}
                    onChange={e => setReconcileForm(prev => ({ ...prev, email: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                    Camp Track *
                  </label>
                  <select
                    value={reconcileForm.campTrack}
                    onChange={e => setReconcileForm(prev => ({ ...prev, campTrack: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {(() => {
                      const tracks = (camp?.tracks && Array.isArray(camp.tracks) && camp.tracks.length > 0)
                        ? camp.tracks.map((t: any) => typeof t === 'string' ? t : t.name)
                        : ['GS Camp - 1st Timer', 'Senior Boys', 'Graduates', 'General Track'];
                      return tracks.map((tr: string) => (
                        <option key={tr} value={tr}>{tr}</option>
                      ));
                    })()}
                  </select>
                </div>
              </div>

              {/* Dates & Meals Dropdowns */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Utensils className="w-3.5 h-3.5 text-amber-600" />
                    <span>Camp Dates &amp; Prasadam Schedule</span>
                  </span>
                  <span className="text-[10px] text-slate-500 font-semibold lowercase">
                    {reconcileCampDateOptions.length} valid camp days
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      First Meal Date *
                    </label>
                    <select
                      required
                      value={reconcileForm.firstMealDate}
                      onChange={e => setReconcileForm(prev => ({ ...prev, firstMealDate: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-medium text-slate-800"
                    >
                      {reconcileCampDateOptions.map((opt: any) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      First Meal Type
                    </label>
                    <select
                      value={reconcileForm.firstMealType}
                      onChange={e => setReconcileForm(prev => ({ ...prev, firstMealType: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-medium text-slate-800"
                    >
                      <option value="Breakfast">Breakfast</option>
                      <option value="Lunch">Lunch</option>
                      <option value="Dinner">Dinner</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      Last Meal Date *
                    </label>
                    <select
                      required
                      value={reconcileForm.lastMealDate}
                      onChange={e => setReconcileForm(prev => ({ ...prev, lastMealDate: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-medium text-slate-800"
                    >
                      {reconcileCampDateOptions.map((opt: any) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      Last Meal Type
                    </label>
                    <select
                      value={reconcileForm.lastMealType}
                      onChange={e => setReconcileForm(prev => ({ ...prev, lastMealType: e.target.value }))}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-medium text-slate-800"
                    >
                      <option value="Breakfast">Breakfast</option>
                      <option value="Lunch">Lunch</option>
                      <option value="Dinner">Dinner</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Multi-Devotee Batch Preview (when payment covers multiple devotees) */}
              {(() => {
                const rawEntries = (selectedTxn as any)?.entries_payload || (selectedTxn as any)?.participants;
                const batchEntries = Array.isArray(rawEntries) ? rawEntries : [];
                if (batchEntries.length <= 1) return null;

                return (
                  <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-indigo-600" />
                        <span>All {batchEntries.length} Devotees in This Payment</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                        {batchEntries.length} Passes Will Be Created
                      </span>
                    </div>
                    <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                      {batchEntries.map((entry: any, idx: number) => {
                        const name = idx === 0 ? reconcileForm.participantName : (entry.participant_name || entry.participantName || `Devotee #${idx + 1}`);
                        const phone = idx === 0 ? reconcileForm.whatsapp : (entry.whatsapp || entry.phone || '—');
                        const track = idx === 0 ? reconcileForm.campTrack : (entry.camp_track || entry.campTrack || '—');
                        const cost = idx === 0
                          ? (calculatedReconcileCost?.totalCost ?? Number(entry.total_cost || entry.totalCost || 0))
                          : Number(entry.total_cost || entry.totalCost || 0);
                        return (
                          <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2 bg-white rounded-xl border border-indigo-100 text-xs">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">
                                {idx + 1}. {name}
                                {idx === 0 && <span className="ml-1.5 text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">Primary / Editable Below</span>}
                              </div>
                              <div className="text-[10.5px] text-slate-500 truncate">
                                {phone} &bull; {track} &bull; Stay: {idx === 0 ? reconcileForm.accommodation : (entry.accommodation || 'No')}
                              </div>
                            </div>
                            <span className="font-black text-indigo-700 shrink-0">₹{cost.toLocaleString('en-IN')}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Dynamic Live Cost Calculation vs Payment Received */}
              {(() => {
                const surchargePercent = Number(
                  camp?.payment_config?.surcharge_percent ??
                  (camp as any)?.online_payment_surcharge_percent ??
                  0
                );
                const rawEntries = (selectedTxn as any)?.entries_payload || (selectedTxn as any)?.participants;
                const batchEntries = Array.isArray(rawEntries) ? rawEntries : [];
                const firstEntryCost = calculatedReconcileCost?.totalCost || 0;
                const remainingEntriesCost = batchEntries.slice(1).reduce((sum: number, e: any) => {
                  return sum + Number(e.total_cost || e.totalCost || 0);
                }, 0);
                const campFee = firstEntryCost + remainingEntriesCost;
                const gatewayFee = surchargePercent > 0 && campFee > 0
                  ? Math.round((campFee * surchargePercent) / 100)
                  : 0;
                const grandTotalWithGateway = campFee + gatewayFee;
                const paidGross = Number(selectedTxn.gross_paid_amount || selectedTxn.total_amount);
                const paidNet = Number(selectedTxn.net_camp_fee || selectedTxn.total_amount);
                const paidAmount = paidGross;

                const isExactMatchWithGateway = grandTotalWithGateway === paidGross || grandTotalWithGateway === paidNet;
                const isExactMatchDirect = campFee === paidNet || campFee === paidGross;
                const isMatch = isExactMatchWithGateway || isExactMatchDirect;
                const effectiveDiff = isMatch ? 0 : Math.min(Math.abs(grandTotalWithGateway - paidGross), Math.abs(campFee - paidNet));

                return (
                  <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 via-orange-500/5 to-slate-50 border border-amber-200/90 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                        <DollarSign className="w-3.5 h-3.5 text-amber-600" />
                        <span>Fee Calculation vs Paid Amount</span>
                      </span>
                      {calculatedReconcileCost && (
                        <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold inline-flex items-center gap-1 ${
                          isMatch ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-amber-100 text-amber-800 border border-amber-300'
                        }`}>
                          {isMatch ? (
                            <>
                              <CheckCircle className="w-3 h-3 text-emerald-600" />
                              <span>Exact Match: ₹{paidAmount.toLocaleString('en-IN')} {isExactMatchWithGateway && surchargePercent > 0 ? `(Inc. ${surchargePercent}% Gateway)` : ''}</span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="w-3 h-3 text-amber-600" />
                              <span>Difference: ₹{effectiveDiff.toLocaleString('en-IN')}</span>
                            </>
                          )}
                        </span>
                      )}
                    </div>

                    {/* Side-by-side comparison cards */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Gateway Paid Amount</div>
                        <div className="text-xl font-black text-slate-900 mt-0.5">
                          ₹{paidAmount.toLocaleString('en-IN')}
                        </div>
                        <div className="text-[10.5px] text-emerald-600 font-bold mt-0.5 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" />
                          <span>Razorpay Captured</span>
                        </div>
                      </div>

                      <div className={`p-3 bg-white rounded-xl border shadow-2xs ${isMatch ? 'border-emerald-300/80' : 'border-amber-300/80'}`}>
                        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          {surchargePercent > 0 ? `Calculated Total (Inc. ${surchargePercent}% Gateway)` : 'Calculated Camp Fee'}
                        </div>
                        <div className="text-xl font-black text-amber-800 mt-0.5">
                          ₹{calculatedReconcileCost ? (surchargePercent > 0 ? grandTotalWithGateway.toLocaleString('en-IN') : campFee.toLocaleString('en-IN')) : '—'}
                        </div>
                        <div className="text-[10.5px] text-slate-500 font-medium mt-0.5">
                          Camp ₹{campFee.toLocaleString('en-IN')} {gatewayFee > 0 ? `+ ₹${gatewayFee} Gateway (${surchargePercent}%)` : ''} &bull; {reconcileForm.accommodation === 'Yes' ? 'With Stay' : 'No Stay'}
                        </div>
                      </div>
                    </div>

                    {/* Breakdown details */}
                    {calculatedReconcileCost && (
                      <div className="p-2.5 bg-white/90 rounded-xl border border-amber-200/60 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
                        <span className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-md font-semibold">
                          Base/Track: <strong>₹{calculatedReconcileCost.baseCost || calculatedReconcileCost.entryCost || 0}</strong>
                        </span>
                        <span className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-md font-semibold">
                          Meals ({calculatedReconcileCost.mealCount}): <strong>₹{calculatedReconcileCost.mealCost}</strong>
                        </span>
                        {calculatedReconcileCost.lateFee > 0 && (
                          <span className="px-2 py-0.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-md font-semibold">
                            Late Fee: <strong>₹{calculatedReconcileCost.lateFee}</strong>
                          </span>
                        )}
                        <span className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-md font-semibold">
                          Stay ({calculatedReconcileCost.daysOfStay}d): <strong>₹{calculatedReconcileCost.accCost}</strong>
                        </span>
                        {calculatedReconcileCost.acCost > 0 && (
                          <span className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-md font-semibold">
                            Facility/AC: <strong>₹{calculatedReconcileCost.acCost}</strong>
                          </span>
                        )}
                        <span className="px-2 py-0.5 bg-amber-50 border border-amber-200 rounded-md font-bold text-amber-900">
                          Camp Fee: ₹{campFee}
                        </span>
                        {gatewayFee > 0 && (
                          <span className="px-2 py-0.5 bg-blue-50 border border-blue-200 rounded-md font-bold text-blue-900">
                            + Gateway Fee ({surchargePercent}%): ₹{gatewayFee}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Match confirmation */}
                    {calculatedReconcileCost && isMatch ? (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-[11px] leading-relaxed flex items-center gap-2">
                        <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>
                          <strong>Perfect Match!</strong> Devotee paid <strong>₹{paidAmount.toLocaleString('en-IN')}</strong>, matching Camp Registration Fee (₹{campFee}) {gatewayFee > 0 ? `+ ${surchargePercent}% online gateway fee (₹${gatewayFee})` : ''}.
                        </span>
                      </div>
                    ) : (
                      calculatedReconcileCost && (
                        <div className="p-2.5 rounded-xl bg-amber-100/70 border border-amber-300 text-amber-900 text-[11px] leading-relaxed">
                          💡 <strong>Correction Tip:</strong> Devotee paid <strong>₹{paidAmount.toLocaleString('en-IN')}</strong>, but current selection calculates to <strong>₹{grandTotalWithGateway.toLocaleString('en-IN')}</strong>. Try toggling <em>Accommodation</em> or adjusting <em>Dates</em> above to align.
                        </div>
                      )
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                    Accommodation / Room Stay
                  </label>
                  <select
                    value={reconcileForm.accommodation}
                    onChange={e => setReconcileForm(prev => ({ ...prev, accommodation: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium text-slate-800"
                  >
                    <option value="No">No Stay (Day Scholar)</option>
                    <option value="Yes">Yes (With Room Stay)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                    Gender
                  </label>
                  <select
                    value={reconcileForm.gender}
                    onChange={e => setReconcileForm(prev => ({ ...prev, gender: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium text-slate-800"
                  >
                    <option value="Male - Bachelor">Male - Bachelor</option>
                    <option value="Male - Married">Male - Married</option>
                    <option value="Female - Married">Female - Married</option>
                    <option value="Female - Unmarried">Female - Unmarried</option>
                  </select>
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setReconcileModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingReconcile}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingReconcile ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Confirming &amp; Dispatching Email...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-3.5 h-3.5" />
                      <span>Confirm Booking &amp; Send Pass Email</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SETTLE EXTERNALLY MODAL */}
      {settleModalOpen && selectedTxn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl space-y-4 border border-slate-200">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-slate-900 text-base">Mark Payment Settled Externally</h3>
              <button
                type="button"
                onClick={() => setSettleModalOpen(false)}
                className="w-7 h-7 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Mark this orphaned gateway transaction as resolved (e.g. refunded via Razorpay Dashboard or settled offline).
            </p>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Notes / Reason *</label>
              <textarea
                rows={3}
                value={settleNotes}
                onChange={e => setSettleNotes(e.target.value)}
                placeholder="e.g. Refunded to devotee via Razorpay dashboard reference #12345"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-800"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSettleModalOpen(false)}
                className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSettleSubmit}
                disabled={isSubmittingSettle}
                className="px-4 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-50"
              >
                {isSubmittingSettle ? 'Saving...' : 'Save & Resolve'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

