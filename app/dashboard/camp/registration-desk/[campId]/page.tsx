'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  Utensils,
  X,
  RotateCcw,
} from 'lucide-react';
import {
  getCampRegistrationDeskDataAction,
  updateRegistrationDeskStatusAction,
} from '@/app/dashboard/admin/camps/actions';
import { CampRegistration } from '@/types';
import { toast } from 'react-hot-toast';

type StatusFilter = 'all' | 'pending' | 'completed';

interface VoiceGroup {
  key: string;
  label: string;
  total: number;
  cvTotal: number;
  done: number;
}

type StayStatus = 'cv_floor' | 'ashram' | 'outside';

function getStayStatus(reg: CampRegistration): StayStatus {
  const pType = (reg.participant_type || '').trim().toLowerCase();
  const acc = String(reg.accommodation || '').trim().toLowerCase();
  if (pType.includes('brahmachari')) return 'ashram';
  if (acc === 'yes' || acc.includes('cv')) return 'cv_floor';
  return 'outside';
}

function getVoiceLabel(reg: CampRegistration): string {
  const raw = (reg.voice_name || '').trim();
  return raw || 'Independent / Other';
}

function formatMealLabel(dateStr?: string, mealType?: string): string {
  const d = (dateStr || '').trim();
  const m = (mealType || '').trim();
  if (!d && !m) return '—';
  if (d && m) return `${d} • ${m}`;
  return d || m;
}

function isParticipantDone(reg: CampRegistration): boolean {
  return Boolean(reg.checked_in && reg.band_handed_over) || Boolean(reg.checked_in || reg.band_handed_over);
}

function getPaymentStatusBadge(reg: CampRegistration): { label: string; className: string } | null {
  if (reg.is_waiting_list && !reg.waiting_list_approved_at) {
    return {
      label: 'Waiting List',
      className: 'bg-orange-50 text-orange-800 border-orange-200',
    };
  }
  const status = String(reg.payment_status || '').toLowerCase();
  if (status === 'completed') return null;
  if (status === 'processing') {
    return {
      label: 'Payment Pending Approval',
      className: 'bg-amber-50 text-amber-800 border-amber-300',
    };
  }
  if (status === 'pending') {
    return {
      label: 'Payment Pending',
      className: 'bg-slate-100 text-slate-700 border-slate-300',
    };
  }
  if (status) {
    return {
      label: status.toUpperCase(),
      className: 'bg-rose-50 text-rose-800 border-rose-200',
    };
  }
  return null;
}

export default function RegistrationDeskPage() {
  const params = useParams();
  const campId = String(params?.campId || '');

  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [camp, setCamp] = useState<any>(null);
  const [registrations, setRegistrations] = useState<CampRegistration[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVoiceKey, setSelectedVoiceKey] = useState<string>('ALL');
  const [selectedCampTrack, setSelectedCampTrack] = useState<string>('ALL');
  const [selectedTemple, setSelectedTemple] = useState<string>('ALL');
  const [selectedCenter, setSelectedCenter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(new Set());
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [mobileVoiceDrawerOpen, setMobileVoiceDrawerOpen] = useState(false);
  const [mobileVoiceSearch, setMobileVoiceSearch] = useState('');
  const [pageSize, setPageSize] = useState<20 | 50 | 100>(20);
  const [currentPage, setCurrentPage] = useState(1);

  // Band Collector Modal state
  const [bandModalTarget, setBandModalTarget] = useState<{
    ids: string[];
    label: string;
    successText: string;
    clearSelectionAfter: boolean;
    selfName: string;
    selfPhone: string;
    pocName: string;
    pocPhone: string;
  } | null>(null);
  const [collectorType, setCollectorType] = useState<'self' | 'poc' | 'other'>('self');
  const [collectorName, setCollectorName] = useState('');
  const [collectorPhone, setCollectorPhone] = useState('');

  const loadData = useCallback(async () => {
    if (!campId) return;
    setLoading(true);
    setAccessError(null);
    try {
      const res = await getCampRegistrationDeskDataAction(campId);
      if (!res.success) {
        setAccessError(res.error || 'Unable to load Registration Desk.');
      } else {
        setCamp(res.camp);
        setRegistrations(res.registrations || []);
      }
    } catch (err: any) {
      setAccessError(err.message || 'Failed to load Registration Desk data.');
    } finally {
      setLoading(false);
    }
  }, [campId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const getRegTemple = (r: CampRegistration) => (r.parent_temple || '').trim();
  const getRegCenter = (r: CampRegistration) => ((r.current_center || r.voice_name || '').trim() || 'Independent / Other');
  const getRegCamp = (r: CampRegistration) => (r.camp_track || '').trim();

  const uniqueCamps = useMemo(
    () => Array.from(new Set(registrations.map(getRegCamp).filter(Boolean))).sort(),
    [registrations]
  );

  const batchStats = useMemo(() => {
    const map = new Map<string, { batch: string; total: number; cvTotal: number; done: number }>();
    for (const r of registrations) {
      const b = getRegCamp(r) || 'Default Camp';
      const cur = map.get(b) || { batch: b, total: 0, cvTotal: 0, done: 0 };
      cur.total += 1;
      if (getStayStatus(r) === 'cv_floor') {
        cur.cvTotal += 1;
        if (isParticipantDone(r)) cur.done += 1;
      }
      map.set(b, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.batch.localeCompare(b.batch));
  }, [registrations]);

  const uniqueTemples = useMemo(
    () => Array.from(new Set(registrations.map(getRegTemple).filter(Boolean))).sort(),
    [registrations]
  );

  const uniqueCenters = useMemo(() => {
    const base = selectedTemple === 'ALL'
      ? registrations
      : registrations.filter((r) => getRegTemple(r) === selectedTemple);
    return Array.from(new Set(base.map(getRegCenter))).sort();
  }, [registrations, selectedTemple]);

  const scopedRegistrations = useMemo(() => {
    return registrations.filter((r) => {
      if (selectedCampTrack !== 'ALL' && (getRegCamp(r) || 'Default Camp') !== selectedCampTrack) return false;
      if (selectedTemple !== 'ALL' && getRegTemple(r) !== selectedTemple) return false;
      if (selectedCenter !== 'ALL' && getRegCenter(r) !== selectedCenter) return false;
      return true;
    });
  }, [registrations, selectedCampTrack, selectedTemple, selectedCenter]);

  const overallCvStats = useMemo(() => {
    let cvTotal = 0;
    let done = 0;
    for (const r of registrations) {
      if (getStayStatus(r) === 'cv_floor') {
        cvTotal += 1;
        if (isParticipantDone(r)) done += 1;
      }
    }
    return { cvTotal, done };
  }, [registrations]);

  // Overall stats (scoped to selected camp / temple / center)
  const stats = useMemo(() => {
    const total = scopedRegistrations.length;
    const cvRegs = scopedRegistrations.filter((r) => getStayStatus(r) === 'cv_floor');
    const cvTotal = cvRegs.length;
    const done = cvRegs.filter((r) => isParticipantDone(r)).length;
    const voiceSet = new Set(scopedRegistrations.map((r) => getVoiceLabel(r).toLowerCase()));
    return {
      total,
      cvTotal,
      done,
      pending: cvTotal - done,
      voicesCount: voiceSet.size,
    };
  }, [scopedRegistrations]);

  // Group all VOICEs coming for the camp
  const voiceGroups = useMemo<VoiceGroup[]>(() => {
    const map = new Map<string, VoiceGroup>();
    for (const reg of scopedRegistrations) {
      const label = getVoiceLabel(reg);
      const key = label.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          label,
          total: 0,
          cvTotal: 0,
          done: 0,
        });
      }
      const grp = map.get(key)!;
      grp.total += 1;
      if (getStayStatus(reg) === 'cv_floor') {
        grp.cvTotal += 1;
        if (isParticipantDone(reg)) grp.done += 1;
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.label === 'Independent / Other') return 1;
      if (b.label === 'Independent / Other') return -1;
      return a.label.localeCompare(b.label);
    });
  }, [scopedRegistrations]);

  // Filter VOICE list by searchQuery (desktop) or mobileVoiceSearch (mobile drawer)
  const filteredVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return voiceGroups;
    return voiceGroups.filter((v) => v.label.toLowerCase().includes(q));
  }, [voiceGroups, searchQuery]);

  const mobileDrawerVoices = useMemo(() => {
    const q = mobileVoiceSearch.trim().toLowerCase();
    if (!q) return voiceGroups;
    return voiceGroups.filter((v) => v.label.toLowerCase().includes(q));
  }, [voiceGroups, mobileVoiceSearch]);

  // Filter participants
  const filteredRegistrations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRegistrations.filter((r) => {
      const voiceLabel = getVoiceLabel(r);
      const voiceKey = voiceLabel.toLowerCase();

      if (selectedVoiceKey !== 'ALL' && voiceKey !== selectedVoiceKey) {
        return false;
      }

      const eligible = getStayStatus(r) === 'cv_floor';
      const done = isParticipantDone(r);
      if (statusFilter === 'pending' && (!eligible || done)) return false;
      if (statusFilter === 'completed' && (!eligible || !done)) return false;

      if (q) {
        const matches =
          voiceLabel.toLowerCase().includes(q) ||
          (r.participant_name || '').toLowerCase().includes(q) ||
          (r.whatsapp || '').toLowerCase().includes(q) ||
          (r.email || '').toLowerCase().includes(q) ||
          (r.camp_track || '').toLowerCase().includes(q) ||
          (r.parent_temple || '').toLowerCase().includes(q) ||
          (r.current_center || '').toLowerCase().includes(q);
        if (!matches) return false;
      }

      return true;
    });
  }, [scopedRegistrations, selectedVoiceKey, statusFilter, searchQuery]);

  // Reset to page 1 when filters or pageSize change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedVoiceKey, selectedCampTrack, selectedTemple, selectedCenter, statusFilter, pageSize]);

  const totalFiltered = filteredRegistrations.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalFiltered);

  const paginatedRegistrations = useMemo(
    () => filteredRegistrations.slice(startIndex, endIndex),
    [filteredRegistrations, startIndex, endIndex]
  );

  const visibleIds = useMemo(
    () =>
      paginatedRegistrations
        .filter((r) => getStayStatus(r) === 'cv_floor')
        .map((r) => r.id)
        .filter(Boolean) as string[],
    [paginatedRegistrations]
  );

  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const openBandCollectorModal = (
    targetRegs: CampRegistration[],
    successText: string,
    clearSelectionAfter = false
  ) => {
    const ids = targetRegs.map((r) => r.id!).filter(Boolean);
    if (ids.length === 0) return;

    const isSingle = targetRegs.length === 1;
    const first = targetRegs[0];
    const uniquePocNames = Array.from(new Set(targetRegs.map((r) => (r.poc_name || '').trim()).filter(Boolean)));
    const uniquePocPhones = Array.from(new Set(targetRegs.map((r) => (r.poc_contact || '').trim()).filter(Boolean)));

    const selfName = isSingle ? (first.participant_name || '').trim() : '';
    const selfPhone = isSingle ? (first.whatsapp || '').trim() : '';
    const pocName = uniquePocNames.length === 1 ? uniquePocNames[0] : '';
    const pocPhone = uniquePocPhones.length === 1 ? uniquePocPhones[0] : '';

    setCollectorType('self');
    setCollectorName(selfName);
    setCollectorPhone(selfPhone);
    setBandModalTarget({
      ids,
      label: isSingle ? first.participant_name : `${ids.length} selected participant(s)`,
      successText,
      clearSelectionAfter,
      selfName,
      selfPhone,
      pocName,
      pocPhone,
    });
  };

  const handleCollectorTypeChange = (type: 'self' | 'poc' | 'other') => {
    setCollectorType(type);
    if (!bandModalTarget) return;
    if (type === 'self') {
      setCollectorName(bandModalTarget.selfName);
      setCollectorPhone(bandModalTarget.selfPhone);
    } else if (type === 'poc') {
      setCollectorName(bandModalTarget.pocName);
      setCollectorPhone(bandModalTarget.pocPhone);
    } else {
      setCollectorName('');
      setCollectorPhone('');
    }
  };

  const applyStatusUpdate = async (
    ids: string[],
    markDone: boolean,
    successText: string,
    clearSelectionAfter = false,
    collector?: { type: 'self' | 'poc' | 'other'; name?: string; phone?: string }
  ) => {
    if (ids.length === 0) return;

    if (ids.length > 1 || clearSelectionAfter) {
      setBulkUpdating(true);
    } else {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.add(id));
        return next;
      });
    }

    try {
      const res = await updateRegistrationDeskStatusAction({
        campId,
        registrationIds: ids,
        checkedIn: markDone,
        bandHandedOver: markDone,
        bandCollectedByType: markDone ? (collector?.type || 'self') : undefined,
        bandCollectedByName: markDone ? collector?.name : undefined,
        bandCollectedByPhone: markDone ? collector?.phone : undefined,
      });

      if (!res.success) {
        toast.error(res.error || 'Failed to update status.');
        return;
      }

      const updatedMap = new Map<string, any>();
      (res.updatedRows || []).forEach((row: any) => {
        updatedMap.set(row.id, row);
      });

      setRegistrations((prev) =>
        prev.map((reg) => {
          const updated = reg.id ? updatedMap.get(reg.id) : undefined;
          if (!updated) return reg;
          return {
            ...reg,
            checked_in: updated.checked_in,
            checked_in_at: updated.checked_in_at,
            band_handed_over: updated.band_handed_over,
            band_handed_over_at: updated.band_handed_over_at,
            band_handed_over_by: updated.band_handed_over_by,
            band_collected_by_type: updated.band_collected_by_type,
            band_collected_by_name: updated.band_collected_by_name,
            band_collected_by_phone: updated.band_collected_by_phone,
          };
        })
      );

      if (clearSelectionAfter) {
        setSelectedIds(new Set());
      }
      toast.success(successText);
    } catch (err: any) {
      toast.error(err.message || 'Error updating participant status.');
    } finally {
      setBulkUpdating(false);
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
  };

  const handleConfirmBandModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bandModalTarget) return;
    const cleanName = collectorName.trim();
    const cleanPhone = collectorPhone.trim();

    if (collectorType === 'other' && (!cleanName || !cleanPhone)) {
      toast.error('Please enter both Name and Mobile Number for the person collecting the band.');
      return;
    }

    const target = bandModalTarget;
    setBandModalTarget(null);
    await applyStatusUpdate(target.ids, true, target.successText, target.clearSelectionAfter, {
      type: collectorType,
      name: cleanName,
      phone: cleanPhone,
    });
  };

  const selectedVoiceLabel = useMemo(() => {
    if (selectedVoiceKey === 'ALL') return 'All VOICEs';
    return voiceGroups.find((v) => v.key === selectedVoiceKey)?.label || 'Selected VOICE';
  }, [selectedVoiceKey, voiceGroups]);

  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-slate-600">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mb-3" />
        <p className="text-sm font-semibold">Loading Registration Desk...</p>
      </div>
    );
  }

  if (accessError) {
    return (
      <div className="max-w-xl mx-auto my-12 p-6 bg-white rounded-2xl border border-red-200 shadow-sm text-center">
        <ShieldAlert className="w-12 h-12 text-red-500 mx-auto mb-3" />
        <h2 className="text-lg font-black text-slate-900">Access Restricted</h2>
        <p className="text-sm text-slate-600 mt-1">{accessError}</p>
        <Link
          href="/dashboard/camp?tab=staff_duties"
          className="inline-flex items-center gap-2 mt-5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Staff Duties
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24 sm:pb-20 w-full">
      {/* Compact Full-Width Top Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white border-b border-indigo-900/50">
        <div className="w-full px-3 sm:px-5 py-2.5 sm:py-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <Link
                href="/dashboard/camp?tab=staff_duties"
                className="inline-flex items-center gap-1 px-2 py-1.5 sm:px-2.5 sm:py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-slate-200 transition-colors shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Back</span>
              </Link>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-[9px] sm:text-[10px] font-black uppercase tracking-wider shrink-0">
                    <ClipboardCheck className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                    Reg Desk
                  </span>
                  <h1 className="text-sm sm:text-lg font-black tracking-tight text-white truncate">
                    {camp?.title || 'Camp Registration Desk'}
                  </h1>
                </div>
              </div>
              {camp?.start_date && camp?.end_date && (
                <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-slate-300 shrink-0">
                  <Calendar className="w-3 h-3 text-amber-400" />
                  {new Date(camp.start_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                  })}{' '}
                  -{' '}
                  {new Date(camp.end_date).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              )}
              {camp?.venue && (
                <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-slate-300 shrink-0">
                  <MapPin className="w-3 h-3 text-amber-400" />
                  {camp.venue}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={loadData}
              aria-label="Refresh list"
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 sm:px-3 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-bold text-white transition-all cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Full-Width Main Content */}
      <div className="w-full px-3 sm:px-5 pt-3 space-y-3">
        {/* Compact Top Bar: 3 Stats + Search + Filter Pills */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-2.5 sm:p-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-2.5 py-2 flex items-center justify-between">
              <div>
                <div className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase">
                  Total Registered{selectedCampTrack !== 'ALL' ? ` · ${selectedCampTrack}` : ''}
                </div>
                <div className="text-base sm:text-xl font-black text-slate-900 leading-tight">
                  {stats.total}
                  <span className="text-[11px] font-semibold text-slate-500 ml-1.5">
                    ({stats.cvTotal} CV Floor)
                  </span>
                </div>
              </div>
              <Users className="w-4 h-4 text-slate-400 hidden sm:block" />
            </div>

            <div className="rounded-lg bg-indigo-50/70 border border-indigo-200/80 px-2.5 py-2 flex items-center justify-between">
              <div>
                <div className="text-[10px] sm:text-[11px] font-bold text-indigo-700 uppercase">
                  VOICEs
                </div>
                <div className="text-base sm:text-xl font-black text-indigo-700 leading-tight">
                  {stats.voicesCount}
                </div>
              </div>
              <Building2 className="w-4 h-4 text-indigo-500 hidden sm:block" />
            </div>

            <div className="rounded-lg bg-emerald-50/70 border border-emerald-200/80 px-2.5 py-2 flex items-center justify-between">
              <div>
                <div className="text-[10px] sm:text-[11px] font-bold text-emerald-700 uppercase">
                  Arrived &amp; Band (CV Floor)
                </div>
                <div className="text-base sm:text-xl font-black text-emerald-700 leading-tight">
                  {stats.done}{' '}
                  <span className="text-[11px] font-semibold text-emerald-600/80">
                    / {stats.cvTotal}
                  </span>
                </div>
              </div>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 hidden sm:block" />
            </div>
          </div>

          {/* Search + Status Pills in One Compact Row on Desktop */}
          <div className="flex flex-col md:flex-row md:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search VOICE name, devotee name, mobile, or email..."
                className="w-full pl-8 pr-8 py-1.5 sm:py-2 text-xs rounded-lg border border-slate-300 bg-slate-50/60 focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 rounded text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {uniqueTemples.length > 0 && (
                <select
                  value={selectedTemple}
                  onChange={(e) => {
                    setSelectedTemple(e.target.value);
                    setSelectedCenter('ALL');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 max-w-[160px]"
                >
                  <option value="ALL">All Temples</option>
                  {uniqueTemples.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              )}
              <select
                value={selectedCenter}
                onChange={(e) => setSelectedCenter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 max-w-[160px]"
              >
                <option value="ALL">All Centers</option>
                {uniqueCenters.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              {uniqueCamps.length > 0 && (
                <select
                  value={selectedCampTrack}
                  onChange={(e) => {
                    setSelectedCampTrack(e.target.value);
                    setSelectedVoiceKey('ALL');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 max-w-[160px]"
                >
                  <option value="ALL">All Camps</option>
                  {uniqueCamps.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
              {(
                [
                  { id: 'all', label: `All (${stats.total})` },
                  { id: 'pending', label: `Pending (${stats.pending})` },
                  { id: 'completed', label: `Arrived & Band (${stats.done})` },
                ] as { id: StatusFilter; label: string }[]
              ).map((pill) => {
                const active = statusFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer border ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          {batchStats.length > 1 && (
            <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400 shrink-0">
                Camps:
              </span>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCampTrack('ALL');
                    setSelectedVoiceKey('ALL');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCampTrack === 'ALL'
                      ? 'bg-slate-800 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  All ({overallCvStats.done}/{overallCvStats.cvTotal})
                </button>
                {batchStats.map((b) => {
                  const active = selectedCampTrack === b.batch;
                  return (
                    <button
                      key={b.batch}
                      type="button"
                      onClick={() => {
                        setSelectedCampTrack(active ? 'ALL' : b.batch);
                        setSelectedVoiceKey('ALL');
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <span>{b.batch}</span>
                      <span className={`px-1.5 py-0.2 rounded text-[10px] font-extrabold ${
                        active
                          ? 'bg-indigo-800 text-indigo-50'
                          : b.done > 0
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-white text-slate-500'
                      }`}>
                        {b.done}/{b.cvTotal}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Mobile VOICE Selector Button (opens clean searchable drawer) */}
        <div className="lg:hidden flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileVoiceDrawerOpen(true)}
            className="flex-1 bg-white rounded-xl px-3 py-2.5 border border-slate-200 shadow-2xs flex items-center justify-between gap-2 active:scale-[0.99] transition-all"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shrink-0">
                <Building2 className="w-3.5 h-3.5" />
              </div>
              <div className="text-left min-w-0">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider leading-none">
                  Filter by VOICE ({voiceGroups.length})
                </div>
                <div className="text-xs font-black text-slate-900 truncate mt-0.5">
                  {selectedVoiceLabel}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-black">
                {filteredRegistrations.length}
              </span>
              <ChevronDown className="w-4 h-4 text-slate-400" />
            </div>
          </button>

          {selectedVoiceKey !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedVoiceKey('ALL')}
              className="px-2.5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 text-xs font-bold shrink-0"
              aria-label="Reset VOICE filter"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Mobile VOICE Picker Bottom Sheet / Modal */}
        {mobileVoiceDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs">
            <div className="bg-white rounded-t-2xl max-h-[82vh] flex flex-col shadow-2xl border-t border-slate-200 animate-fadeIn">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-sm font-black text-slate-900">
                    Select VOICE ({voiceGroups.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileVoiceDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 border-b border-slate-100">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={mobileVoiceSearch}
                    onChange={(e) => setMobileVoiceSearch(e.target.value)}
                    placeholder="Search VOICE name..."
                    className="w-full pl-8 pr-8 py-2 text-xs rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  {mobileVoiceSearch && (
                    <button
                      type="button"
                      onClick={() => setMobileVoiceSearch('')}
                      className="p-1 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedVoiceKey('ALL');
                    setMobileVoiceDrawerOpen(false);
                  }}
                  className={`w-full px-4 py-3 text-left flex items-center justify-between ${
                    selectedVoiceKey === 'ALL' ? 'bg-indigo-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div>
                    <p className="text-xs font-black text-slate-900">All VOICEs</p>
                    <p className="text-[11px] text-slate-500">
                      {stats.done} / {stats.cvTotal} CV bands
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-xs font-black bg-slate-100 text-slate-700" title="Total Registered">
                    {stats.total}
                  </span>
                </button>

                {mobileDrawerVoices.map((v) => {
                  const active = selectedVoiceKey === v.key;
                  const allDone = v.cvTotal > 0 && v.done === v.cvTotal;
                  return (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => {
                        setSelectedVoiceKey(v.key);
                        setMobileVoiceDrawerOpen(false);
                      }}
                      className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-2 ${
                        active ? 'bg-indigo-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                          <span className="truncate">{v.label}</span>
                          {allDone && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {v.done}/{v.cvTotal} CV bands
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-black shrink-0 ${
                          active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                        title="Total Registered from Center"
                      >
                        {v.total}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Desktop Split Layout: Compact Left VOICE Sidebar + Full Remaining Width Table */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          {/* Desktop Left Sidebar */}
          <aside className="hidden lg:block lg:col-span-3 xl:col-span-2 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden sticky top-3">
            <div className="px-3 py-2.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <Building2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <h2 className="text-[11px] font-black uppercase tracking-wider truncate">
                  VOICEs ({filteredVoices.length})
                </h2>
              </div>
              {selectedVoiceKey !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedVoiceKey('ALL')}
                  className="text-[10px] font-bold text-amber-300 hover:text-amber-200 cursor-pointer shrink-0"
                >
                  All
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 max-h-[74vh] overflow-y-auto">
              <button
                type="button"
                onClick={() => setSelectedVoiceKey('ALL')}
                className={`w-full px-3 py-2 text-left flex items-center justify-between transition-colors cursor-pointer ${
                  selectedVoiceKey === 'ALL'
                    ? 'bg-indigo-50 border-l-4 border-l-indigo-600'
                    : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-slate-900">All VOICEs</p>
                  <p className="text-[10px] text-slate-500">
                    {stats.done}/{stats.cvTotal} CV bands
                  </p>
                </div>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-700" title="Total Registered">
                  {stats.total}
                </span>
              </button>

              {filteredVoices.length === 0 ? (
                <div className="p-4 text-center text-[11px] text-slate-500">
                  No VOICE matched &ldquo;{searchQuery}&rdquo;
                </div>
              ) : (
                filteredVoices.map((v) => {
                  const active = selectedVoiceKey === v.key;
                  const allDone = v.cvTotal > 0 && v.done === v.cvTotal;
                  return (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => setSelectedVoiceKey(active ? 'ALL' : v.key)}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-indigo-50 border-l-4 border-l-indigo-600'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-bold text-slate-900 truncate flex items-center gap-1">
                          <span className="truncate">{v.label}</span>
                          {allDone && <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {v.done}/{v.cvTotal} CV bands
                        </p>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                          active
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                        title="Total Registered from Center"
                      >
                        {v.total}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Main Area: Participants List */}
          <div className="lg:col-span-9 xl:col-span-10 space-y-2.5">
            {/* Compact List Toolbar */}
            <div className="bg-white rounded-xl px-3.5 py-2 border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 hover:text-indigo-700 cursor-pointer select-none"
                >
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${
                      allVisibleSelected
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-white border-slate-300'
                    }`}
                  >
                    {allVisibleSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span>{allVisibleSelected ? 'Deselect All' : 'Select All'}</span>
                </button>
                <span className="text-slate-300">|</span>
                <div className="text-xs font-bold text-slate-700">
                  <span className="text-indigo-700">{selectedVoiceLabel}</span>{' '}
                  <span className="text-slate-400 font-semibold">
                    ({totalFiltered === 0 ? '0' : `${startIndex + 1}–${endIndex}`} of {totalFiltered})
                  </span>
                </div>
              </div>

              {selectedVoiceKey !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedVoiceKey('ALL')}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                >
                  Clear VOICE
                </button>
              )}
            </div>

            {filteredRegistrations.length === 0 ? (
              <div className="bg-white rounded-xl p-8 text-center border border-slate-200">
                <Users className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                <h3 className="text-sm font-bold text-slate-800">No Matching Participants</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Try clearing the search term or switching status filters.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile / Tablet Sleek Compact Card View */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:hidden gap-2">
                  {paginatedRegistrations.map((reg) => {
                    const id = reg.id!;
                    const isSelected = selectedIds.has(id);
                    const isUpdating = updatingIds.has(id);
                    const done = isParticipantDone(reg);
                    const stayStatus = getStayStatus(reg);
                    const isCvFloor = stayStatus === 'cv_floor';
                    const voiceLabel = getVoiceLabel(reg);
                    const paymentBadge = getPaymentStatusBadge(reg);

                    return (
                      <div
                        key={id}
                        className={`bg-white rounded-xl border-l-4 border p-2.5 space-y-1.5 transition-all ${
                          isSelected
                            ? 'border-indigo-500 border-l-indigo-600 ring-2 ring-indigo-500/15 bg-indigo-50/20'
                            : isCvFloor && done
                            ? 'border-emerald-200 border-l-emerald-500 bg-emerald-50/20'
                            : 'border-slate-200 border-l-slate-300 shadow-2xs'
                        }`}
                      >
                        {/* Top Row: Tick + Name + Quick Action Pill */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            {isCvFloor ? (
                              <button
                                type="button"
                                onClick={() => toggleSelectOne(id)}
                                aria-label={`Select ${reg.participant_name}`}
                                className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                                  isSelected
                                    ? 'bg-indigo-600 border-indigo-600 text-white'
                                    : 'bg-white border-slate-300'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                              </button>
                            ) : (
                              <span className="mt-0.5 w-4 h-4 shrink-0" />
                            )}

                            <div className="min-w-0">
                              <h3 className="text-[13px] font-black text-slate-900 truncate leading-tight">
                                {reg.participant_name}
                              </h3>
                              <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-800 border border-indigo-200/80 text-[9.5px] font-bold truncate max-w-[160px]">
                                  <Building2 className="w-2.5 h-2.5 shrink-0" />
                                  <span className="truncate">{voiceLabel}</span>
                                </span>
                                {reg.camp_track && (
                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 text-[9.5px] font-semibold">
                                    {reg.camp_track}
                                  </span>
                                )}
                                {paymentBadge && (
                                  <span className={`inline-flex items-center px-1.5 py-0.2 rounded border text-[9.5px] font-bold ${paymentBadge.className}`}>
                                    {paymentBadge.label}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {isCvFloor ? (
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => {
                                  if (done) {
                                    applyStatusUpdate([id], false, `Status reset for ${reg.participant_name}`);
                                  } else {
                                    openBandCollectorModal([reg], `${reg.participant_name} marked arrived & band given!`);
                                  }
                                }}
                                className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold border flex items-center gap-1 transition-all cursor-pointer ${
                                  done
                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                                    : 'bg-white text-slate-800 border-slate-300 hover:bg-emerald-50 hover:border-emerald-400'
                                }`}
                              >
                                {isUpdating ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="w-3 h-3" />
                                )}
                                <span>{done ? 'Done ✓' : 'Give Band'}</span>
                              </button>
                              {done && reg.band_collected_by_type && (
                                <span className="text-[10px] text-slate-500 font-medium text-right">
                                  By {reg.band_collected_by_type.toUpperCase()}
                                  {reg.band_collected_by_name ? `: ${reg.band_collected_by_name}` : ''}
                                  {reg.band_collected_by_phone ? ` (${reg.band_collected_by_phone})` : ''}
                                </span>
                              )}
                            </div>
                          ) : stayStatus === 'ashram' ? (
                            <span className="shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              Ashram Stay
                            </span>
                          ) : (
                            <span className="shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              Outside Stay
                            </span>
                          )}
                        </div>

                        {/* Contact & Stay Row */}
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10.5px] text-slate-600 pl-6">
                          <a
                            href={`tel:${reg.whatsapp}`}
                            className="inline-flex items-center gap-1 font-semibold text-slate-800"
                          >
                            <Phone className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                            {reg.whatsapp || '—'}
                          </a>
                          <span className="inline-flex items-center gap-1 truncate max-w-[190px]">
                            <Mail className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                            <span className="truncate">{reg.email || '—'}</span>
                          </span>
                          {reg.accommodation && (
                            <span className="text-[10px] text-slate-500 font-medium">
                              Stay: {reg.accommodation}
                            </span>
                          )}
                        </div>

                        {/* Prasadam Strip */}
                        <div className="ml-6 bg-amber-50/70 border border-amber-200/70 rounded-md px-2 py-1 text-[10px] text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Utensils className="w-2.5 h-2.5 text-amber-600" />
                            <strong className="text-emerald-700">1st:</strong>{' '}
                            {formatMealLabel(reg.first_meal_date, reg.first_meal_type)}
                          </span>
                          <span>
                            <strong className="text-rose-700">Last:</strong>{' '}
                            {formatMealLabel(reg.last_meal_date, reg.last_meal_type)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Compact Table View */}
                <div className="hidden lg:block bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] font-black text-slate-500 uppercase tracking-wider">
                          <th className="py-2.5 pl-3.5 pr-2 w-9">
                            <button
                              type="button"
                              onClick={toggleSelectAllVisible}
                              aria-label="Select all visible"
                              className={`w-4 h-4 rounded border flex items-center justify-center transition-all cursor-pointer ${
                                allVisibleSelected
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white border-slate-300'
                              }`}
                            >
                              {allVisibleSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </button>
                          </th>
                          <th className="py-2.5 px-2.5">Devotee &amp; VOICE</th>
                          <th className="py-2.5 px-2.5">Contact</th>
                          <th className="py-2.5 px-2.5">Camp Attending</th>
                          <th className="py-2.5 px-2.5">Prasadam (1st &amp; Last Meal)</th>
                          <th className="py-2.5 px-3 text-right">Status &amp; Band</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {paginatedRegistrations.map((reg) => {
                          const id = reg.id!;
                          const isSelected = selectedIds.has(id);
                          const isUpdating = updatingIds.has(id);
                          const done = isParticipantDone(reg);
                          const stayStatus = getStayStatus(reg);
                          const isCvFloor = stayStatus === 'cv_floor';
                          const voiceLabel = getVoiceLabel(reg);
                          const paymentBadge = getPaymentStatusBadge(reg);

                          return (
                            <tr
                              key={id}
                              className={`transition-colors ${
                                isSelected
                                  ? 'bg-indigo-50/70'
                                  : isCvFloor && done
                                  ? 'bg-emerald-50/30 hover:bg-emerald-50/50'
                                  : 'hover:bg-slate-50/80'
                              }`}
                            >
                              <td className="py-2 pl-3.5 pr-2 align-middle">
                                {isCvFloor ? (
                                  <button
                                    type="button"
                                    onClick={() => toggleSelectOne(id)}
                                    aria-label={`Select ${reg.participant_name}`}
                                    className={`w-4 h-4 rounded border flex items-center justify-center transition-all cursor-pointer ${
                                      isSelected
                                        ? 'bg-indigo-600 border-indigo-600 text-white'
                                        : 'bg-white border-slate-300 hover:border-indigo-400'
                                    }`}
                                  >
                                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                  </button>
                                ) : null}
                              </td>

                              <td className="py-2 px-2.5 align-middle">
                                <div className="font-bold text-slate-900 text-[13px] leading-tight">
                                  {reg.participant_name}
                                </div>
                                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200/80 text-[10px] font-bold">
                                    <Building2 className="w-2.5 h-2.5" />
                                    {voiceLabel}
                                  </span>
                                  {paymentBadge && (
                                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-bold ${paymentBadge.className}`}>
                                      {paymentBadge.label}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="py-2 px-2.5 align-middle">
                                <div className="font-semibold text-slate-800 flex items-center gap-1 text-[11.5px]">
                                  <Phone className="w-3 h-3 text-emerald-600 shrink-0" />
                                  <a href={`tel:${reg.whatsapp}`} className="hover:underline">
                                    {reg.whatsapp || '—'}
                                  </a>
                                </div>
                                <div className="text-slate-500 flex items-center gap-1 text-[11px] max-w-[230px] truncate">
                                  <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{reg.email || '—'}</span>
                                </div>
                              </td>

                              <td className="py-2 px-2.5 align-middle">
                                <div className="font-bold text-slate-800 text-[11.5px]">
                                  {reg.camp_track || camp?.title || 'Camp Participant'}
                                </div>
                                {reg.accommodation && (
                                  <div className="text-[10.5px] text-slate-500">
                                    Stay: {reg.accommodation}
                                  </div>
                                )}
                              </td>

                              <td className="py-2 px-2.5 align-middle">
                                <div className="text-[11px] text-slate-700 leading-snug">
                                  <span className="font-bold text-emerald-700">1st:</span>{' '}
                                  {formatMealLabel(reg.first_meal_date, reg.first_meal_type)}
                                </div>
                                <div className="text-[11px] text-slate-700 leading-snug">
                                  <span className="font-bold text-rose-700">Last:</span>{' '}
                                  {formatMealLabel(reg.last_meal_date, reg.last_meal_type)}
                                </div>
                              </td>

                              <td className="py-2 px-3 align-middle text-right">
                                {isCvFloor ? (
                                  <div className="inline-flex flex-col items-end gap-1">
                                    <button
                                      type="button"
                                      disabled={isUpdating}
                                      onClick={() => {
                                        if (done) {
                                          applyStatusUpdate([id], false, `Status reset for ${reg.participant_name}`);
                                        } else {
                                          openBandCollectorModal([reg], `${reg.participant_name} marked arrived & band given!`);
                                        }
                                      }}
                                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                                        done
                                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                                          : 'bg-white text-slate-800 border-slate-300 hover:bg-emerald-50 hover:border-emerald-400'
                                      }`}
                                    >
                                      {isUpdating ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                      )}
                                      <span>{done ? 'Arrived & Band ✓' : 'Mark & Give Band'}</span>
                                    </button>
                                    {done && reg.band_collected_by_type && (
                                      <span className="text-[10.5px] text-slate-500 font-medium whitespace-nowrap">
                                        Collected by{' '}
                                        <span className="font-bold text-slate-700 uppercase">
                                          {reg.band_collected_by_type}
                                        </span>
                                        {reg.band_collected_by_name ? ` • ${reg.band_collected_by_name}` : ''}
                                        {reg.band_collected_by_phone ? ` (${reg.band_collected_by_phone})` : ''}
                                      </span>
                                    )}
                                  </div>
                                ) : stayStatus === 'ashram' ? (
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                    Ashram Accommodation
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                                    Outside Accommodation
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Bottom Pagination Bar with Rows Per Page (20 / 50 / 100) */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-2xs px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5">
                    <div className="text-[11px] font-semibold text-slate-600">
                      Showing <span className="font-black text-slate-900">{startIndex + 1}–{endIndex}</span> of{' '}
                      <span className="font-black text-slate-900">{totalFiltered}</span>
                    </div>

                    <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] font-bold text-slate-500 pl-1.5 pr-0.5">
                        Show:
                      </span>
                      {([20, 50, 100] as const).map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setPageSize(size)}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-black transition-all cursor-pointer ${
                            pageSize === size
                              ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/80'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  </div>

                  {totalPages > 1 && (
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Prev</span>
                      </button>

                      <span className="sm:hidden px-2.5 py-1 text-xs font-black text-slate-700">
                        Page {safePage} / {totalPages}
                      </span>

                      <div className="hidden sm:flex items-center gap-1">
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                          .reduce<(number | 'dots')[]>((acc, p, idx, arr) => {
                            if (idx > 0 && p - (arr[idx - 1] as number) > 1) {
                              acc.push('dots');
                            }
                            acc.push(p);
                            return acc;
                          }, [])
                          .map((item, idx) =>
                            item === 'dots' ? (
                              <span key={`dots-${idx}`} className="px-1.5 text-xs text-slate-400 font-bold">
                                ...
                              </span>
                            ) : (
                              <button
                                key={item}
                                type="button"
                                onClick={() => setCurrentPage(item)}
                                className={`min-w-[30px] h-[30px] px-2 rounded-lg text-xs font-black transition-all cursor-pointer border ${
                                  safePage === item
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {item}
                              </button>
                            )
                          )}
                      </div>

                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Floating Bulk Selection Action Bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-3 left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-xl z-40">
          <div className="bg-slate-900/95 backdrop-blur-md text-white rounded-2xl shadow-2xl border border-slate-700 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-center justify-between sm:justify-start gap-3">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-indigo-500 text-white text-xs font-black flex items-center justify-center">
                  {selectedIds.size}
                </span>
                <span className="text-xs sm:text-sm font-bold">Selected</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={bulkUpdating}
                onClick={() => {
                  const selectedRegs = registrations.filter((r) => r.id && selectedIds.has(r.id));
                  openBandCollectorModal(
                    selectedRegs,
                    `Marked ${selectedIds.size} participant(s) arrived & band handed over!`,
                    true
                  );
                }}
                className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-md cursor-pointer disabled:opacity-60"
              >
                {bulkUpdating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Mark Arrived &amp; Give Bands</span>
              </button>

              <button
                type="button"
                disabled={bulkUpdating}
                onClick={() =>
                  applyStatusUpdate(
                    Array.from(selectedIds),
                    false,
                    `Reset status for ${selectedIds.size} participant(s).`,
                    true
                  )
                }
                className="px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                title="Reset arrival & band status"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Band Collector Details Modal */}
      {bandModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
          <form
            onSubmit={handleConfirmBandModal}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-black uppercase tracking-wider border border-emerald-200">
                  <ClipboardCheck className="w-3 h-3" />
                  Band Handover Record
                </span>
                <h3 className="text-base font-black text-slate-900 truncate">
                  Who collected the band?
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  For: <span className="font-bold text-slate-700">{bandModalTarget.label}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBandModalTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Collector Type Selector */}
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1.5">
                Collected By *
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['self', 'poc', 'other'] as const).map((type) => {
                  const active = collectorType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => handleCollectorTypeChange(type)}
                      className={`py-2 px-3 rounded-xl text-xs font-extrabold border transition-all cursor-pointer uppercase ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {type}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Collector Name & Mobile */}
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Collector Name {collectorType === 'other' ? '*' : '(Optional for bulk)'}
                </label>
                <input
                  type="text"
                  value={collectorName}
                  onChange={(e) => setCollectorName(e.target.value)}
                  placeholder={
                    collectorType === 'self'
                      ? 'Auto-filled from participant name'
                      : collectorType === 'poc'
                      ? 'Auto-filled from POC name'
                      : 'Enter person name collecting band'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required={collectorType === 'other'}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Collector Mobile Number {collectorType === 'other' ? '*' : '(Optional for bulk)'}
                </label>
                <input
                  type="tel"
                  value={collectorPhone}
                  onChange={(e) => setCollectorPhone(e.target.value)}
                  placeholder={
                    collectorType === 'self'
                      ? 'Auto-filled from participant WhatsApp'
                      : collectorType === 'poc'
                      ? 'Auto-filled from POC contact'
                      : 'Enter 10-digit mobile number'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required={collectorType === 'other'}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBandModalTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Confirm &amp; Give Band</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
