'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bed, Building2, CheckCircle2, Download, Edit2, Hotel, Layers, Loader2,
  MapPin, Plus, RefreshCw, Search, Sparkles, Trash2, Users, X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { CampRegistration } from '@/types';
import { supabase } from '@/lib/supabase/config';

export interface VenueItem {
  id: string;
  camp_id: string;
  name: string;
  venue_type: 'cv_floor' | 'hotel' | 'hostel' | 'ashram' | 'dormitory_hall';
  location_address?: string;
  map_url?: string;
  contact_name?: string;
  contact_phone?: string;
  gender_policy: 'male' | 'female' | 'family' | 'mixed';
  notes?: string;
}

export interface UnitItem {
  id: string;
  camp_id: string;
  venue_id: string;
  unit_name: string;
  unit_type: 'room' | 'dormitory';
  floor?: string;
  capacity: number;
  gender_policy: 'male' | 'female' | 'family' | 'mixed';
  amenities?: string;
  occupied_count: number;
}

export interface AllotmentItem {
  id: string;
  registration_id: string;
  unit_id: string;
  venue_id?: string;
  venue_name: string;
  venue_type: string;
  location_address?: string;
  map_url?: string;
  contact_name?: string;
  contact_phone?: string;
  unit_name: string;
  unit_type: string;
  floor?: string;
  amenities?: string;
  bed_label?: string;
  center_name?: string;
}

interface Props {
  campId: string;
  registrations: CampRegistration[];
}

async function authHeaders(): Promise<HeadersInit> {
  const session = await supabase?.auth.getSession();
  const token = session?.data.session?.access_token;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export default function CampAccommodationAllotmentBoard({ campId, registrations }: Props) {
  const [subView, setSubView] = useState<'center' | 'allocated' | 'devotee' | 'venues'>('center');
  const [venues, setVenues] = useState<VenueItem[]>([]);
  const [units, setUnits] = useState<UnitItem[]>([]);
  const [allotments, setAllotments] = useState<AllotmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Venue form state
  const [showVenueForm, setShowVenueForm] = useState(false);
  const [editingVenueId, setEditingVenueId] = useState<string | null>(null);
  const [venueForm, setVenueForm] = useState({
    name: '',
    venueType: 'hostel' as VenueItem['venue_type'],
    locationAddress: '',
    mapUrl: '',
    contactName: '',
    contactPhone: '',
    genderPolicy: 'mixed' as VenueItem['gender_policy'],
    notes: '',
  });

  // Bulk/Single Unit form state
  const [unitModalVenueId, setUnitModalVenueId] = useState<string | null>(null);
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [unitForm, setUnitForm] = useState({
    mode: 'bulk' as 'single' | 'bulk',
    unitName: '',
    prefix: 'Room ',
    startNumber: 101,
    endNumber: 110,
    unitType: 'room' as 'room' | 'dormitory',
    floor: '',
    capacity: 3,
    genderPolicy: 'mixed' as UnitItem['gender_policy'],
    amenities: '',
  });

  // Center allotment state
  const [selectedCenter, setSelectedCenter] = useState<string>('');
  const [centerSearch, setCenterSearch] = useState<string>('');
  const [centerGenderFilter, setCenterGenderFilter] = useState<'all' | 'male' | 'female'>('all');
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [allotCount, setAllotCount] = useState<number>(0);
  const [allowOverfill, setAllowOverfill] = useState(false);

  // Batch / Camp filter (shared across Center-wise, Allocated, Devotee-wise, and top counts)
  const [selectedBatch, setSelectedBatch] = useState<string>('all');

  // Devotee allotment filters & multi-select
  const [devoteeSearch, setDevoteeSearch] = useState('');
  const [devoteeStatusFilter, setDevoteeStatusFilter] = useState<'all' | 'unallotted' | 'allotted'>('unallotted');
  const [devoteeTempleFilter, setDevoteeTempleFilter] = useState('all');
  const [devoteeCenterFilter, setDevoteeCenterFilter] = useState('all');
  const [selectedDevoteeIds, setSelectedDevoteeIds] = useState<string[]>([]);
  const [bulkUnitId, setBulkUnitId] = useState('');
  const [bulkAllowOverfill, setBulkAllowOverfill] = useState(false);

  // Styled confirmation modal state (replaces native browser confirm())
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await authHeaders();
      const [vRes, aRes] = await Promise.all([
        fetch(`/api/camps/accommodation/venues?campId=${campId}`, { headers, cache: 'no-store' }),
        fetch(`/api/camps/accommodation/allotments?campId=${campId}`, { headers, cache: 'no-store' }),
      ]);
      const vJson = await vRes.json();
      const aJson = await aRes.json();
      if (vJson.success) {
        setVenues(vJson.venues || []);
        setUnits(vJson.units || []);
      }
      if (aJson.success) {
        setAllotments(aJson.allotments || []);
      }
    } catch (err) {
      console.error('Error loading accommodation allotment data:', err);
      toast.error('Failed to load allotment data');
    } finally {
      setLoading(false);
    }
  }, [campId]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Active (non-cancelled) registrations that opted for camp accommodation (excludes outside hotel / day scholars)
  const activeRegs = useMemo(() => {
    return registrations.filter((r) => {
      if (!r.id) return false;
      const cancelled = r.is_cancelled || r.payment_status === 'cancelled' || r.payment_status === 'refunded';
      const completed = r.payment_status === 'completed' || r.payment_method === 'FREE' || r.payment_method === 'ROLE_WAIVER';
      const accStr = String(r.accommodation || '').trim().toLowerCase();
      const needsCampAcc = accStr === 'yes' || accStr.includes('cv');
      return !cancelled && completed && needsCampAcc;
    });
  }, [registrations]);

  const allotmentByRegId = useMemo(() => {
    const map = new Map<string, AllotmentItem>();
    for (const a of allotments) map.set(a.registration_id, a);
    return map;
  }, [allotments]);

  const getRegCenter = (r: CampRegistration) =>
    (r.current_center || r.voice_name || 'Central VOICE').trim() || 'Central VOICE';

  const getRegGender = (r: CampRegistration): 'male' | 'female' => {
    const g = (r.gender || '').toLowerCase();
    return g.includes('female') || g === 'f' ? 'female' : 'male';
  };

  const getRegTemple = (r: CampRegistration) =>
    (r.parent_temple || r.current_temple || '').trim();

  const getRegCamp = (r: CampRegistration) =>
    (r.camp_track || '').trim();

  const uniqueCamps = useMemo(
    () => Array.from(new Set(activeRegs.map(getRegCamp).filter(Boolean))).sort(),
    [activeRegs]
  );

  const batchStats = useMemo(() => {
    const map = new Map<string, { batch: string; total: number; allotted: number }>();
    for (const r of activeRegs) {
      const b = getRegCamp(r) || 'Default Batch';
      const cur = map.get(b) || { batch: b, total: 0, allotted: 0 };
      cur.total++;
      if (r.id && allotmentByRegId.has(r.id)) cur.allotted++;
      map.set(b, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.batch.localeCompare(b.batch));
  }, [activeRegs, allotmentByRegId]);

  const batchRegs = useMemo(
    () =>
      selectedBatch === 'all'
        ? activeRegs
        : activeRegs.filter((r) => (getRegCamp(r) || 'Default Batch') === selectedBatch),
    [activeRegs, selectedBatch]
  );

  const batchAllottedCount = useMemo(
    () => batchRegs.filter((r) => r.id && allotmentByRegId.has(r.id)).length,
    [batchRegs, allotmentByRegId]
  );

  // Group centers with counts + allocated room/dorm breakdown (scoped to selectedBatch)
  const centerSummaries = useMemo(() => {
    const map = new Map<string, {
      center: string;
      total: number;
      allotted: number;
      pending: number;
      pendingIds: string[];
      allocatedUnits: Record<string, { unitId: string; label: string; count: number }>;
    }>();
    const q = centerSearch.trim().toLowerCase();
    for (const r of batchRegs) {
      if (centerGenderFilter !== 'all' && getRegGender(r) !== centerGenderFilter) continue;
      const regId = r.id!;
      const c = getRegCenter(r);
      if (q && !c.toLowerCase().includes(q)) continue;
      const cur = map.get(c) || { center: c, total: 0, allotted: 0, pending: 0, pendingIds: [], allocatedUnits: {} };
      cur.total++;
      const a = allotmentByRegId.get(regId);
      if (a) {
        cur.allotted++;
        const key = a.unit_id;
        if (!cur.allocatedUnits[key]) {
          cur.allocatedUnits[key] = { unitId: key, label: `${a.venue_name} · ${a.unit_name}`, count: 0 };
        }
        cur.allocatedUnits[key].count++;
      } else {
        cur.pending++;
        cur.pendingIds.push(regId);
      }
      map.set(c, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.pending - a.pending || a.center.localeCompare(b.center));
  }, [batchRegs, centerGenderFilter, centerSearch, allotmentByRegId]);

  const allocatedCentersList = useMemo(
    () => centerSummaries.filter((c) => c.allotted > 0),
    [centerSummaries]
  );

  const selectedCenterSummary = useMemo(
    () => centerSummaries.find((c) => c.center === selectedCenter) || null,
    [centerSummaries, selectedCenter]
  );

  useEffect(() => {
    if (selectedCenterSummary) {
      setAllotCount(selectedCenterSummary.pending);
    } else {
      setAllotCount(0);
    }
  }, [selectedCenter, selectedCenterSummary?.pending]);

  const uniqueTemples = useMemo(
    () => Array.from(new Set(batchRegs.map(getRegTemple).filter(Boolean))).sort(),
    [batchRegs]
  );

  const uniqueCenters = useMemo(() => {
    const regs = devoteeTempleFilter === 'all'
      ? batchRegs
      : batchRegs.filter((r) => getRegTemple(r) === devoteeTempleFilter);
    return Array.from(new Set(regs.map(getRegCenter))).sort();
  }, [batchRegs, devoteeTempleFilter]);

  const filteredDevotees = useMemo(() => {
    const q = devoteeSearch.trim().toLowerCase();
    return batchRegs.filter((r) => {
      const has = r.id ? allotmentByRegId.has(r.id) : false;
      if (devoteeStatusFilter === 'unallotted' && has) return false;
      if (devoteeStatusFilter === 'allotted' && !has) return false;
      if (devoteeTempleFilter !== 'all' && getRegTemple(r) !== devoteeTempleFilter) return false;
      if (devoteeCenterFilter !== 'all' && getRegCenter(r) !== devoteeCenterFilter) return false;
      if (q) {
        const hay = `${r.participant_name} ${r.whatsapp} ${getRegCenter(r)} ${getRegTemple(r)} ${getRegCamp(r)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [batchRegs, allotmentByRegId, devoteeStatusFilter, devoteeTempleFilter, devoteeCenterFilter, devoteeSearch]);

  const venueById = useMemo(() => new Map(venues.map((v) => [v.id, v])), [venues]);

  const handleCreateVenue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const isEdit = Boolean(editingVenueId);
      const res = await fetch('/api/camps/accommodation/venues', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(
          isEdit
            ? { action: 'update_venue', campId, venueId: editingVenueId, ...venueForm }
            : { action: 'create_venue', campId, ...venueForm }
        ),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      toast.success(isEdit ? `Updated venue: ${venueForm.name}` : `Added venue: ${venueForm.name}`);
      setShowVenueForm(false);
      setEditingVenueId(null);
      setVenueForm({ name: '', venueType: 'hostel', locationAddress: '', mapUrl: '', contactName: '', contactPhone: '', genderPolicy: 'mixed', notes: '' });
      await fetchAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to add venue');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateUnits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unitModalVenueId && !editingUnitId) return;
    setSaving(true);
    try {
      const isEdit = Boolean(editingUnitId);
      const payload = isEdit
        ? { action: 'update_unit', campId, unitId: editingUnitId, ...unitForm }
        : unitForm.mode === 'bulk'
        ? { action: 'bulk_create_units', campId, venueId: unitModalVenueId, ...unitForm }
        : { action: 'create_unit', campId, venueId: unitModalVenueId, ...unitForm };
      const res = await fetch('/api/camps/accommodation/venues', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      toast.success(isEdit ? 'Room/Dorm updated' : unitForm.mode === 'bulk' ? `Created ${json.count} rooms/units` : 'Unit added');
      setUnitModalVenueId(null);
      setEditingUnitId(null);
      await fetchAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save rooms/units');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVenue = (venueId: string) => {
    setConfirmDialog({
      title: 'Delete Venue',
      message: 'Delete this venue and all of its rooms/dormitories and allotments?',
      confirmLabel: 'Delete Venue',
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/camps/accommodation/venues?campId=${campId}&venueId=${venueId}`, {
            method: 'DELETE',
            headers: await authHeaders(),
          });
          const json = await res.json();
          if (!json.success) throw new Error(json.error);
          toast.success('Venue removed');
          await fetchAll();
        } catch (err: any) {
          toast.error(err.message || 'Failed to delete venue');
        }
      },
    });
  };

  const handleDeleteUnit = async (unitId: string) => {
    try {
      const res = await fetch(`/api/camps/accommodation/venues?campId=${campId}&unitId=${unitId}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      toast.success('Unit removed');
      await fetchAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete unit');
    }
  };

  const handleAllotCenter = async () => {
    const summary = centerSummaries.find((c) => c.center === selectedCenter);
    if (!summary || summary.pendingIds.length === 0) {
      toast.error('No pending devotees in selected center');
      return;
    }
    if (selectedUnitIds.length === 0) {
      toast.error('Select at least one room or dormitory');
      return;
    }
    const countToTake = Math.max(1, Math.min(allotCount || summary.pendingIds.length, summary.pendingIds.length));
    const targetRegIds = summary.pendingIds.slice(0, countToTake);
    setSaving(true);
    try {
      const payload =
        selectedUnitIds.length === 1
          ? { action: 'allot_bulk', campId, registrationIds: targetRegIds, unitId: selectedUnitIds[0], allowOverfill }
          : { action: 'auto_allot_units', campId, registrationIds: targetRegIds, unitIds: selectedUnitIds };
      const res = await fetch('/api/camps/accommodation/allotments', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      toast.success(
        `Allotted ${json.allottedCount} devotees${json.skippedCount > 0 ? ` (${json.skippedCount} remaining — select more rooms)` : ''}`
      );
      setSelectedUnitIds([]);
      await fetchAll();
    } catch (err: any) {
      toast.error(err.message || 'Allotment failed');
    } finally {
      setSaving(false);
    }
  };

  const handleClearCenterUnit = (centerName: string, unitId?: string) => {
    setConfirmDialog({
      title: unitId ? 'Remove Room/Dorm Allotment' : 'Clear All Center Allotments',
      message: `Are you sure you want to clear ${unitId ? 'the allotment from this room/dorm' : 'all room/dorm allotments'} for ${centerName}?`,
      confirmLabel: unitId ? 'Remove Allotment' : 'Clear All',
      onConfirm: async () => {
        try {
          const qs = new URLSearchParams({ campId, centerName, ...(unitId ? { unitId } : {}) });
          const res = await fetch(`/api/camps/accommodation/allotments?${qs.toString()}`, {
            method: 'DELETE',
            headers: await authHeaders(),
          });
          const json = await res.json();
          if (!json.success) throw new Error(json.error);
          toast.success('Center allotment cleared');
          await fetchAll();
        } catch (err: any) {
          toast.error(err.message || 'Failed to clear center allotment');
        }
      },
    });
  };

  const handleSingleAllot = async (registrationId: string, unitId: string) => {
    try {
      if (!unitId) {
        await fetch(`/api/camps/accommodation/allotments?campId=${campId}&registrationId=${registrationId}`, {
          method: 'DELETE',
          headers: await authHeaders(),
        });
        toast.success('Allotment cleared');
      } else {
        const res = await fetch('/api/camps/accommodation/allotments', {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({ action: 'allot_single', campId, registrationId, unitId, allowOverfill: false }),
        });
        const json = await res.json();
        if (!json.success) throw new Error(json.error);
        toast.success('Room/Dormitory allotted');
      }
      await fetchAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update allotment');
    }
  };

  const visibleDevotees = useMemo(() => filteredDevotees.slice(0, 100), [filteredDevotees]);
  const visibleDevoteeIds = useMemo(
    () => visibleDevotees.map((r) => r.id).filter(Boolean) as string[],
    [visibleDevotees]
  );
  const allVisibleSelected =
    visibleDevoteeIds.length > 0 && visibleDevoteeIds.every((id) => selectedDevoteeIds.includes(id));

  const toggleDevoteeSelect = (id: string) => {
    setSelectedDevoteeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleDevoteeIds);
      setSelectedDevoteeIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedDevoteeIds((prev) => Array.from(new Set([...prev, ...visibleDevoteeIds])));
    }
  };

  const handleBulkDevoteeAllot = async () => {
    if (selectedDevoteeIds.length === 0) {
      toast.error('Select at least one devotee');
      return;
    }
    if (!bulkUnitId) {
      toast.error('Select a room or dormitory');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/camps/accommodation/allotments', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
          action: 'allot_bulk',
          campId,
          registrationIds: selectedDevoteeIds,
          unitId: bulkUnitId,
          allowOverfill: bulkAllowOverfill,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      toast.success(
        `Allotted ${json.allottedCount} devotee(s)${json.skippedCount > 0 ? ` (${json.skippedCount} skipped — room full)` : ''}`
      );
      setSelectedDevoteeIds([]);
      setBulkUnitId('');
      await fetchAll();
    } catch (err: any) {
      toast.error(err.message || 'Bulk allotment failed');
    } finally {
      setSaving(false);
    }
  };

  const handleExportRoomingList = () => {
    const rows = activeRegs.map((r) => {
      const a = r.id ? allotmentByRegId.get(r.id) : undefined;
      return {
        'Devotee Name': r.participant_name,
        Phone: r.whatsapp,
        Gender: r.gender,
        Center: getRegCenter(r),
        'Stay Preference': r.accommodation || '—',
        Venue: a?.venue_name || 'Unallotted',
        'Room / Dormitory': a?.unit_name || '—',
        Floor: a?.floor || '—',
        Address: a?.location_address || '—',
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rooming List');
    XLSX.writeFile(wb, `camp-rooming-list-${campId.slice(0, 8)}.xlsx`);
  };

  const totalCapacity = units.reduce((s, u) => s + Number(u.capacity || 0), 0);
  const totalAllotted = allotments.length;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'center', label: 'Center-wise Allotment', icon: Building2 },
              { id: 'allocated', label: `Allocated Centers (${allocatedCentersList.length})`, icon: CheckCircle2 },
              { id: 'devotee', label: 'Devotee-wise', icon: Users },
              { id: 'venues', label: `Venues & Rooms (${units.length})`, icon: Hotel },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubView(t.id as any)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                    subView === t.id
                      ? 'bg-teal-800 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-900 font-bold border border-teal-200 whitespace-nowrap">
              Allotted{selectedBatch !== 'all' ? ` · ${selectedBatch}` : ''}: {batchAllottedCount} / {batchRegs.length}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 font-bold border border-amber-200 whitespace-nowrap">
              Beds{selectedBatch !== 'all' ? ` · ${selectedBatch}` : ''}: {batchAllottedCount} / {totalCapacity}
            </span>
            <button
              type="button"
              onClick={handleExportRoomingList}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
            <button
              type="button"
              onClick={fetchAll}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {batchStats.length > 1 && (
          <div className="pt-2.5 border-t border-slate-100 flex items-center gap-2">
            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400 shrink-0">
              Batches:
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedBatch('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedBatch === 'all'
                    ? 'bg-slate-800 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All ({totalAllotted}/{activeRegs.length})
              </button>
              {batchStats.map((b) => {
                const active = selectedBatch === b.batch;
                return (
                  <button
                    key={b.batch}
                    type="button"
                    onClick={() => setSelectedBatch(active ? 'all' : b.batch)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span>{b.batch}</span>
                    <span className={`px-1.5 py-0.2 rounded text-[10px] font-extrabold ${
                      active
                        ? 'bg-teal-900/50 text-teal-50'
                        : b.allotted > 0
                          ? 'bg-teal-100 text-teal-800'
                          : 'bg-white text-slate-500'
                    }`}>
                      {b.allotted}/{b.total}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 flex items-center justify-center gap-2 text-sm font-semibold text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-teal-700" /> Loading venues & allotments...
        </div>
      ) : subView === 'venues' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900">Camp Accommodation Venues (CV Floor, Hotels, Hostels, Ashrams)</h3>
            <button
              type="button"
              onClick={() => {
                setEditingVenueId(null);
                setVenueForm({ name: '', venueType: 'hostel', locationAddress: '', mapUrl: '', contactName: '', contactPhone: '', genderPolicy: 'mixed', notes: '' });
                setShowVenueForm((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Venue / Hotel / Hostel
            </button>
          </div>

          {showVenueForm && (
            <form onSubmit={handleCreateVenue} className="bg-white rounded-2xl border border-teal-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 shadow-xs">
              <input
                required
                placeholder="Venue / Hostel / Hotel Name *"
                value={venueForm.name}
                onChange={(e) => setVenueForm({ ...venueForm, name: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium"
              />
              <select
                value={venueForm.venueType}
                onChange={(e) => setVenueForm({ ...venueForm, venueType: e.target.value as any })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium"
              >
                <option value="cv_floor">CV Floor</option>
                <option value="hostel">Hostel</option>
                <option value="hotel">Hotel</option>
                <option value="ashram">Ashram / Guest House</option>
                <option value="dormitory_hall">Dormitory Hall</option>
              </select>
              <select
                value={venueForm.genderPolicy}
                onChange={(e) => setVenueForm({ ...venueForm, genderPolicy: e.target.value as any })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium"
              >
                <option value="mixed">Mixed / All</option>
                <option value="male">Male Only (Prabhuji)</option>
                <option value="female">Female Only (Mataji)</option>
                <option value="family">Family / Married</option>
              </select>
              <input
                placeholder="Location / Full Address"
                value={venueForm.locationAddress}
                onChange={(e) => setVenueForm({ ...venueForm, locationAddress: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium sm:col-span-2"
              />
              <input
                placeholder="Google Maps Link (optional)"
                value={venueForm.mapUrl}
                onChange={(e) => setVenueForm({ ...venueForm, mapUrl: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium"
              />
              <input
                placeholder="Coordinator / Warden Name"
                value={venueForm.contactName}
                onChange={(e) => setVenueForm({ ...venueForm, contactName: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium"
              />
              <input
                placeholder="Contact Phone"
                value={venueForm.contactPhone}
                onChange={(e) => setVenueForm({ ...venueForm, contactPhone: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { setShowVenueForm(false); setEditingVenueId(null); }}
                  className="px-3 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-teal-800 text-white text-xs font-bold cursor-pointer">
                  {saving ? 'Saving...' : editingVenueId ? 'Update Venue' : 'Save Venue'}
                </button>
              </div>
            </form>
          )}

          {venues.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
              No venues added for this camp yet. Click <strong>Add Venue / Hotel / Hostel</strong> to start.
            </div>
          ) : (
            <div className="space-y-3">
              {venues.map((v) => {
                const vUnits = units.filter((u) => u.venue_id === v.id);
                const vCap = vUnits.reduce((s, u) => s + u.capacity, 0);
                const vOcc = vUnits.reduce((s, u) => s + u.occupied_count, 0);
                return (
                  <div key={v.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-black text-sm text-slate-900">{v.name}</span>
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                            {v.venue_type.replace('_', ' ')}
                          </span>
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            {v.gender_policy}
                          </span>
                        </div>
                        {v.location_address && (
                          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-amber-600" /> {v.location_address}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg">
                          {vOcc} / {vCap} Beds
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUnitId(null);
                            setUnitForm({ mode: 'bulk', unitName: '', prefix: 'Room ', startNumber: 101, endNumber: 110, unitType: 'room', floor: '', capacity: 3, genderPolicy: v.gender_policy, amenities: '' });
                            setUnitModalVenueId(v.id);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Rooms / Dorm
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingVenueId(v.id);
                            setVenueForm({
                              name: v.name,
                              venueType: v.venue_type,
                              locationAddress: v.location_address || '',
                              mapUrl: v.map_url || '',
                              contactName: v.contact_name || '',
                              contactPhone: v.contact_phone || '',
                              genderPolicy: v.gender_policy,
                              notes: v.notes || '',
                            });
                            setShowVenueForm(true);
                          }}
                          className="p-1.5 rounded-lg text-teal-700 hover:bg-teal-50 cursor-pointer"
                          title="Edit Venue"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteVenue(v.id)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete Venue"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {vUnits.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                        {vUnits.map((u) => {
                          const full = u.occupied_count >= u.capacity;
                          return (
                            <div
                              key={u.id}
                              className={`p-2.5 rounded-xl border text-xs relative group ${
                                full ? 'bg-rose-50/60 border-rose-200' : 'bg-slate-50 border-slate-200'
                              }`}
                            >
                              <div className="opacity-0 group-hover:opacity-100 absolute top-1.5 right-1.5 flex items-center gap-1 transition-opacity">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUnitId(u.id);
                                    setUnitModalVenueId(u.venue_id);
                                    setUnitForm({
                                      mode: 'single',
                                      unitName: u.unit_name,
                                      prefix: 'Room ',
                                      startNumber: 101,
                                      endNumber: 110,
                                      unitType: u.unit_type,
                                      floor: u.floor || '',
                                      capacity: u.capacity,
                                      genderPolicy: u.gender_policy,
                                      amenities: u.amenities || '',
                                    });
                                  }}
                                  className="text-slate-400 hover:text-teal-700 cursor-pointer"
                                  title="Edit Room / Dorm"
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUnit(u.id)}
                                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                  title="Remove"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <p className="font-extrabold text-slate-900 truncate pr-9">{u.unit_name}</p>
                              <p className="text-[10px] text-slate-500 capitalize">
                                {u.unit_type} {u.floor ? `· ${u.floor}` : ''}
                              </p>
                              <div className="mt-1.5 flex items-center justify-between text-[11px] font-bold">
                                <span className={full ? 'text-rose-700' : 'text-teal-800'}>
                                  {u.occupied_count}/{u.capacity}
                                </span>
                                <span className="text-[9px] uppercase text-slate-400">{u.gender_policy}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : subView === 'center' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Centers */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">1. Select Center / VOICE</h3>
              <select
                value={centerGenderFilter}
                onChange={(e) => setCenterGenderFilter(e.target.value as any)}
                className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-bold"
              >
                <option value="all">All Genders</option>
                <option value="male">Male (Prabhuji)</option>
                <option value="female">Female (Mataji)</option>
              </select>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                placeholder="Search VOICE / Center name..."
                value={centerSearch}
                onChange={(e) => setCenterSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-xl text-xs"
              />
            </div>
            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
              {centerSummaries.map((c) => {
                const unitEntries = Object.values(c.allocatedUnits);
                return (
                  <button
                    key={c.center}
                    type="button"
                    onClick={() => setSelectedCenter(c.center)}
                    className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 rounded-xl transition cursor-pointer ${
                      selectedCenter === c.center ? 'bg-teal-50 ring-1 ring-teal-500' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 truncate">{c.center}</p>
                      <p className="text-[11px] text-slate-500">
                        Total {c.total} · Allotted {c.allotted}
                      </p>
                      {unitEntries.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {unitEntries.map((u) => (
                            <span key={u.unitId} className="px-1.5 py-0.5 rounded bg-teal-100/80 text-teal-900 text-[9.5px] font-bold">
                              {u.label} ({u.count})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                      c.pending > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {c.pending > 0 ? `${c.pending} Pending` : 'Done'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Target Rooms/Dorms */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                2. Select Target Dormitory or Rooms (Auto-Split Supported)
              </h3>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowOverfill}
                  onChange={(e) => setAllowOverfill(e.target.checked)}
                />
                Allow Overfill (single unit)
              </label>
            </div>

            {units.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Add Venues & Rooms first in the <strong>Venues & Rooms</strong> tab.
              </div>
            ) : (
              <div className="max-h-[380px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
                {units.map((u) => {
                  const v = venueById.get(u.venue_id);
                  const free = Math.max(0, u.capacity - u.occupied_count);
                  const checked = selectedUnitIds.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition ${
                        checked ? 'bg-teal-50 border-teal-500' : 'bg-slate-50/70 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedUnitIds((prev) =>
                              prev.includes(u.id) ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                            )
                          }
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-slate-900 truncate">
                            {v?.name} · {u.unit_name}
                          </p>
                          <p className="text-[10.5px] text-slate-500 capitalize">
                            {u.unit_type} · {u.gender_policy}
                          </p>
                        </div>
                      </div>
                      <span className={`text-[11px] font-black shrink-0 ${free === 0 ? 'text-rose-600' : 'text-teal-800'}`}>
                        {free} free
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* Currently Allotted Summary for Selected Center (with Edit/Clear) */}
            {selectedCenterSummary && Object.keys(selectedCenterSummary.allocatedUnits).length > 0 && (
              <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-black uppercase tracking-wider text-teal-900">
                    Allocated for {selectedCenterSummary.center}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleClearCenterUnit(selectedCenterSummary.center)}
                    className="text-[10.5px] font-bold text-rose-700 hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.values(selectedCenterSummary.allocatedUnits).map((u) => (
                    <span
                      key={u.unitId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-teal-200 text-xs font-bold text-slate-800"
                    >
                      <span>{u.label}: <strong className="text-teal-800">{u.count}</strong></span>
                      <button
                        type="button"
                        onClick={() => handleClearCenterUnit(selectedCenterSummary.center, u.unitId)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Remove from this room/dorm"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span>
                  {selectedCenterSummary
                    ? `${selectedCenterSummary.center} (${selectedCenterSummary.pending} pending)`
                    : 'Pick a center on the left'}
                </span>
                {selectedCenterSummary && selectedCenterSummary.pending > 0 && (
                  <label className="inline-flex items-center gap-1.5 font-bold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg">
                    <span>Assign Count:</span>
                    <input
                      type="number"
                      min={1}
                      max={selectedCenterSummary.pending}
                      value={allotCount}
                      onChange={(e) => setAllotCount(Math.max(1, Math.min(Number(e.target.value) || 1, selectedCenterSummary.pending)))}
                      className="w-14 px-1.5 py-0.5 bg-white border border-slate-300 rounded text-xs font-black text-center"
                    />
                  </label>
                )}
              </div>
              <button
                type="button"
                disabled={saving || !selectedCenterSummary || selectedCenterSummary.pending === 0 || selectedUnitIds.length === 0}
                onClick={handleAllotCenter}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-800 hover:bg-teal-900 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {saving ? 'Allotting...' : selectedUnitIds.length > 1 ? `Allot ${allotCount} & Auto-Split` : `Allot ${allotCount || 0} Devs`}
              </button>
            </div>
          </div>
        </div>
      ) : subView === 'allocated' ? (
        /* Dedicated Allocated Centers List */
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
              Allocated Centers &amp; Rooms ({allocatedCentersList.length})
            </h3>
            <span className="text-xs text-slate-500">
              Total Allotted: <strong className="text-teal-800">{totalAllotted}</strong> devotees
            </span>
          </div>

          {allocatedCentersList.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No centers have been allotted yet. Go to <strong>Center-wise Allotment</strong> to assign rooms or dormitories.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {allocatedCentersList.map((c) => {
                const unitEntries = Object.values(c.allocatedUnits);
                return (
                  <div key={c.center} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-900">{c.center}</span>
                        <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-900 text-[10px] font-black">
                          {c.allotted} / {c.total} Allotted
                        </span>
                        {c.pending > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                            {c.pending} Pending
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {unitEntries.map((u) => (
                          <span
                            key={u.unitId}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
                          >
                            <span>{u.label}: <strong className="text-teal-800">{u.count}</strong></span>
                            <button
                              type="button"
                              onClick={() => handleClearCenterUnit(c.center, u.unitId)}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Remove from this room/dorm"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCenter(c.center);
                          setSubView('center');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-bold border border-teal-200 cursor-pointer"
                      >
                        Edit / Add More
                      </button>
                      <button
                        type="button"
                        onClick={() => handleClearCenterUnit(c.center)}
                        className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200 cursor-pointer"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Devotee-wise View */
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                placeholder="Search devotee name, phone, temple, center, camp..."
                value={devoteeSearch}
                onChange={(e) => setDevoteeSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-xs"
              />
            </div>
            <select
              value={devoteeStatusFilter}
              onChange={(e) => setDevoteeStatusFilter(e.target.value as any)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold"
            >
              <option value="unallotted">Unallotted Only</option>
              <option value="allotted">Allotted Only</option>
              <option value="all">All Devotees</option>
            </select>
            {uniqueTemples.length > 0 && (
              <select
                value={devoteeTempleFilter}
                onChange={(e) => {
                  setDevoteeTempleFilter(e.target.value);
                  setDevoteeCenterFilter('all');
                }}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold max-w-[180px]"
              >
                <option value="all">All Temples</option>
                {uniqueTemples.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            )}
            <select
              value={devoteeCenterFilter}
              onChange={(e) => setDevoteeCenterFilter(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold max-w-[180px]"
            >
              <option value="all">All Centers</option>
              {uniqueCenters.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            {uniqueCamps.length > 0 && (
              <select
                value={selectedBatch}
                onChange={(e) => setSelectedBatch(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold max-w-[180px]"
              >
                <option value="all">All Camps</option>
                {uniqueCamps.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <div className="flex items-center gap-3">
              {visibleDevoteeIds.length > 0 && (
                <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                  />
                  <span>Select all visible ({visibleDevoteeIds.length})</span>
                </label>
              )}
              <span>
                Showing <strong className="text-slate-700">{visibleDevotees.length}</strong> of{' '}
                <strong className="text-slate-700">{filteredDevotees.length}</strong> matching devotees
              </span>
            </div>
            {(devoteeSearch || devoteeTempleFilter !== 'all' || devoteeCenterFilter !== 'all' || selectedBatch !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setDevoteeSearch('');
                  setDevoteeTempleFilter('all');
                  setDevoteeCenterFilter('all');
                  setSelectedBatch('all');
                }}
                className="text-teal-700 font-bold hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>

          {selectedDevoteeIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-teal-50 border border-teal-200">
              <span className="text-xs font-extrabold text-teal-900">
                {selectedDevoteeIds.length} devotee{selectedDevoteeIds.length > 1 ? 's' : ''} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={bulkUnitId}
                  onChange={(e) => setBulkUnitId(e.target.value)}
                  className="px-3 py-1.5 border border-teal-300 rounded-xl text-xs font-bold bg-white sm:w-64"
                >
                  <option value="">-- Select Room / Dormitory --</option>
                  {units.map((u) => {
                    const v = venueById.get(u.venue_id);
                    const free = Math.max(0, u.capacity - u.occupied_count);
                    return (
                      <option key={u.id} value={u.id}>
                        {v?.name} · {u.unit_name} ({free} free)
                      </option>
                    );
                  })}
                </select>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={bulkAllowOverfill}
                    onChange={(e) => setBulkAllowOverfill(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-teal-600 cursor-pointer"
                  />
                  <span>Allow Overfill</span>
                </label>
                <button
                  type="button"
                  disabled={saving || !bulkUnitId}
                  onClick={handleBulkDevoteeAllot}
                  className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {saving ? 'Allotting...' : 'Allot Room'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDevoteeIds([])}
                  className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <div className="max-h-[480px] overflow-y-auto divide-y divide-slate-100">
            {visibleDevotees.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">No devotees match the selected filters.</p>
            ) : visibleDevotees.map((r) => {
              const cur = r.id ? allotmentByRegId.get(r.id) : undefined;
              const temple = getRegTemple(r);
              const campTrack = getRegCamp(r);
              const isSelected = Boolean(r.id && selectedDevoteeIds.includes(r.id));
              return (
                <div key={r.id} className={`py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${isSelected ? 'bg-teal-50/40 px-2 rounded-xl' : ''}`}>
                  <div className="flex items-start gap-2.5 min-w-0">
                    {r.id && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => r.id && toggleDevoteeSelect(r.id)}
                        className="mt-1 w-3.5 h-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 truncate">
                        {r.participant_name} <span className="font-normal text-slate-400">· {r.gender}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {temple ? `${temple} · ` : ''}{getRegCenter(r)}{campTrack ? ` · ${campTrack}` : ''} · {r.whatsapp} · Stay: {r.accommodation || '—'}
                      </p>
                    </div>
                  </div>
                  <select
                    value={cur?.unit_id || ''}
                    onChange={(e) => r.id && handleSingleAllot(r.id, e.target.value)}
                    className="px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-bold bg-slate-50 sm:w-64"
                  >
                    <option value="">-- Unallotted --</option>
                    {units.map((u) => {
                      const v = venueById.get(u.venue_id);
                      const free = Math.max(0, u.capacity - u.occupied_count);
                      return (
                        <option key={u.id} value={u.id}>
                          {v?.name} · {u.unit_name} ({free} free)
                        </option>
                      );
                    })}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add / Edit / Bulk-Create Units Modal */}
      {unitModalVenueId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form onSubmit={handleCreateUnits} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">
                {editingUnitId ? 'Edit Room / Dormitory' : 'Add Rooms / Dormitories'}
              </h3>
              <button
                type="button"
                onClick={() => { setUnitModalVenueId(null); setEditingUnitId(null); }}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {!editingUnitId && (
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                {(['bulk', 'single'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setUnitForm({ ...unitForm, mode: m })}
                    className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${unitForm.mode === m ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600'}`}
                  >
                    {m === 'bulk' ? 'Bulk Generate Rooms' : 'Single Room / Dorm'}
                  </button>
                ))}
              </div>
            )}

            {unitForm.mode === 'bulk' ? (
              <div className="grid grid-cols-3 gap-2">
                <input
                  placeholder="Prefix (Room )"
                  value={unitForm.prefix}
                  onChange={(e) => setUnitForm({ ...unitForm, prefix: e.target.value })}
                  className="px-2.5 py-2 border border-slate-200 rounded-xl text-xs"
                />
                <input
                  type="number"
                  placeholder="From"
                  value={unitForm.startNumber}
                  onChange={(e) => setUnitForm({ ...unitForm, startNumber: Number(e.target.value) })}
                  className="px-2.5 py-2 border border-slate-200 rounded-xl text-xs"
                />
                <input
                  type="number"
                  placeholder="To"
                  value={unitForm.endNumber}
                  onChange={(e) => setUnitForm({ ...unitForm, endNumber: Number(e.target.value) })}
                  className="px-2.5 py-2 border border-slate-200 rounded-xl text-xs"
                />
              </div>
            ) : (
              <input
                required
                placeholder="Name (e.g. Dormitory A, Room 204)"
                value={unitForm.unitName}
                onChange={(e) => setUnitForm({ ...unitForm, unitName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
              />
            )}

            <div className="grid grid-cols-2 gap-2">
              <select
                value={unitForm.unitType}
                onChange={(e) => setUnitForm({ ...unitForm, unitType: e.target.value as any })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
              >
                <option value="room">Room</option>
                <option value="dormitory">Dormitory</option>
              </select>
              <input
                type="number"
                min={1}
                placeholder="Capacity (Beds)"
                value={unitForm.capacity}
                onChange={(e) => setUnitForm({ ...unitForm, capacity: Number(e.target.value) })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
              />
              <input
                placeholder="Floor (e.g. 2nd Floor)"
                value={unitForm.floor}
                onChange={(e) => setUnitForm({ ...unitForm, floor: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
              />
              <select
                value={unitForm.genderPolicy}
                onChange={(e) => setUnitForm({ ...unitForm, genderPolicy: e.target.value as any })}
                className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
              >
                <option value="mixed">Mixed</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="family">Family</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => { setUnitModalVenueId(null); setEditingUnitId(null); }}
                className="px-3 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-teal-800 text-white text-xs font-bold cursor-pointer">
                {saving ? 'Saving...' : editingUnitId ? 'Update' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Styled Confirmation Modal */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => !saving && setConfirmDialog(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900">{confirmDialog.title}</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{confirmDialog.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  await confirmDialog.onConfirm();
                  setSaving(false);
                  setConfirmDialog(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                {saving ? 'Processing...' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
