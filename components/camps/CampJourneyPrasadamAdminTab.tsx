'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  MapPin,
  PackageCheck,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  Sliders,
  Trash2,
  Utensils,
} from 'lucide-react';
import {
  deleteJourneyPrasadamOrderAction,
  getJourneyPrasadamConfigAction,
  getJourneyPrasadamOrdersAction,
  saveJourneyPrasadamConfigAction,
  toggleJourneyPrasadamCollectedAction,
} from '@/app/dashboard/admin/camps/journey-prasadam-actions';
import {
  formatSlotTimeRange,
  JourneyPrasadamCustomField,
  JourneyPrasadamItem,
  JourneyPrasadamOrder,
  JourneyPrasadamSlot,
} from '@/lib/camps/journey-prasadam-types';
import CampTablePagination, { paginateItems } from '@/components/camps/CampTablePagination';

interface CampJourneyPrasadamAdminTabProps {
  campId: string;
  campTitle?: string;
  canManageSettings: boolean;
  isSuperAdmin?: boolean;
  onOrderDeleted?: (orderId: string) => void;
}

export default function CampJourneyPrasadamAdminTab({
  campId,
  campTitle,
  canManageSettings,
  isSuperAdmin = false,
  onOrderDeleted,
}: CampJourneyPrasadamAdminTabProps) {
  const [subTab, setSubTab] = useState<'orders' | 'settings'>('orders');
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [togglingOrderId, setTogglingOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Config state
  const [isEnabled, setIsEnabled] = useState(false);
  const [collectionLocation, setCollectionLocation] = useState('');
  const [instructions, setInstructions] = useState('');
  const [surchargePercent, setSurchargePercent] = useState(0);
  const [slots, setSlots] = useState<JourneyPrasadamSlot[]>([]);
  const [items, setItems] = useState<JourneyPrasadamItem[]>([]);
  const [customFields, setCustomFields] = useState<JourneyPrasadamCustomField[]>([]);

  // Orders state
  const [orders, setOrders] = useState<JourneyPrasadamOrder[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<'all' | 'pending' | 'collected'>('all');
  const [slotFilter, setSlotFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [templeFilter, setTempleFilter] = useState<string>('all');
  const [centerFilter, setCenterFilter] = useState<string>('all');

  // Inline add/edit forms for Settings
  const [slotDraft, setSlotDraft] = useState<JourneyPrasadamSlot>({
    id: '',
    date: '',
    startTime: '',
    endTime: '',
    label: '',
    isActive: true,
  });
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);

  const [itemDraft, setItemDraft] = useState<JourneyPrasadamItem>({
    id: '',
    name: '',
    price: 0,
    description: '',
    isActive: true,
  });
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  const [fieldDraft, setFieldDraft] = useState<{
    id: string;
    label: string;
    type: 'text' | 'number' | 'select';
    required: boolean;
    optionsText: string;
  }>({
    id: '',
    label: '',
    type: 'text',
    required: false,
    optionsText: '',
  });
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [cfgRes, ordRes] = await Promise.all([
        getJourneyPrasadamConfigAction(campId),
        getJourneyPrasadamOrdersAction(campId),
      ]);
      if (cfgRes.success && cfgRes.config) {
        setIsEnabled(cfgRes.config.isEnabled);
        setCollectionLocation(cfgRes.config.collectionLocation);
        setInstructions(cfgRes.config.instructions);
        setSurchargePercent(cfgRes.config.surchargePercent);
        setSlots(cfgRes.config.slots || []);
        setItems(cfgRes.config.items || []);
        setCustomFields(cfgRes.config.customFields || []);
      } else if (cfgRes.error) {
        setBannerMsg({ type: 'error', text: cfgRes.error });
      }
      if (ordRes.success && ordRes.orders) {
        setOrders(ordRes.orders);
      } else if (ordRes.error) {
        setBannerMsg((prev) => prev || { type: 'error', text: ordRes.error! });
      }
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err.message || 'Failed to load Journey Prasadam data' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (campId) loadAll();
  }, [campId]);

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setBannerMsg(null);
    try {
      // Auto-include any filled-in draft row if the user clicked Save without clicking + Add first
      let nextSlots = [...slots];
      if (slotDraft.date && slotDraft.startTime) {
        if (editingSlotId) {
          nextSlots = nextSlots.map((s) => (s.id === editingSlotId ? { ...slotDraft, id: editingSlotId } : s));
          setEditingSlotId(null);
        } else {
          nextSlots.push({ ...slotDraft, id: `slot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` });
        }
        setSlots(nextSlots);
        setSlotDraft({ id: '', date: '', startTime: '', endTime: '', label: '', isActive: true });
      }

      let nextItems = [...items];
      if (itemDraft.name.trim()) {
        if (editingItemId) {
          nextItems = nextItems.map((it) => (it.id === editingItemId ? { ...itemDraft, id: editingItemId } : it));
          setEditingItemId(null);
        } else {
          nextItems.push({ ...itemDraft, id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` });
        }
        setItems(nextItems);
        setItemDraft({ id: '', name: '', price: 0, description: '', isActive: true });
      }

      let nextFields = [...customFields];
      if (fieldDraft.label.trim()) {
        const parsedField: JourneyPrasadamCustomField = {
          id: editingFieldId || `fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          label: fieldDraft.label.trim(),
          type: fieldDraft.type,
          required: fieldDraft.required,
          options:
            fieldDraft.type === 'select'
              ? fieldDraft.optionsText.split(',').map((o) => o.trim()).filter(Boolean)
              : undefined,
        };
        if (editingFieldId) {
          nextFields = nextFields.map((f) => (f.id === editingFieldId ? parsedField : f));
          setEditingFieldId(null);
        } else {
          nextFields.push(parsedField);
        }
        setCustomFields(nextFields);
        setFieldDraft({ id: '', label: '', type: 'text', required: false, optionsText: '' });
      }

      const res = await saveJourneyPrasadamConfigAction(campId, {
        isEnabled,
        collectionLocation,
        instructions,
        slots: nextSlots,
        items: nextItems,
        customFields: nextFields,
      });
      if (res.success) {
        setBannerMsg({ type: 'success', text: 'Journey Prasadam settings saved successfully.' });
      } else {
        setBannerMsg({ type: 'error', text: res.error || 'Failed to save settings' });
      }
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err.message || 'Error saving settings' });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleCollected = async (order: JourneyPrasadamOrder) => {
    setTogglingOrderId(order.id);
    setBannerMsg(null);
    try {
      const nextVal = !order.is_collected;
      const res = await toggleJourneyPrasadamCollectedAction(order.id, nextVal);
      if (res.success) {
        setOrders((prev) =>
          prev.map((o) =>
            o.id === order.id
              ? {
                  ...o,
                  is_collected: nextVal,
                  collected_at: res.row?.collected_at || (nextVal ? new Date().toISOString() : null),
                  collected_by_name: res.row?.collected_by_name || null,
                }
              : o
          )
        );
      } else {
        setBannerMsg({ type: 'error', text: res.error || 'Failed to update collection status' });
      }
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err.message || 'Error updating collection status' });
    } finally {
      setTogglingOrderId(null);
    }
  };

  const handleDeleteOrder = async (order: JourneyPrasadamOrder) => {
    if (!isSuperAdmin) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Delete Journey Prasadam request for "${order.poc_name}" (₹${order.total_paid})?\nThis will also remove it from Transactions, Batches, and Financial Audit.`
      )
    ) {
      return;
    }
    setDeletingOrderId(order.id);
    setBannerMsg(null);
    try {
      const res = await deleteJourneyPrasadamOrderAction(order.id);
      if (res.success) {
        setOrders((prev) => prev.filter((o) => o.id !== order.id));
        onOrderDeleted?.(order.id);
        setBannerMsg({ type: 'success', text: 'Journey Prasadam request deleted from orders and payment records.' });
      } else {
        setBannerMsg({ type: 'error', text: res.error || 'Failed to delete order' });
      }
    } catch (err: any) {
      setBannerMsg({ type: 'error', text: err.message || 'Error deleting order' });
    } finally {
      setDeletingOrderId(null);
    }
  };

  // Slot CRUD
  const handleAddOrUpdateSlot = () => {
    if (!slotDraft.date || !slotDraft.startTime) return;
    if (editingSlotId) {
      setSlots((prev) => prev.map((s) => (s.id === editingSlotId ? { ...slotDraft, id: editingSlotId } : s)));
      setEditingSlotId(null);
    } else {
      setSlots((prev) => [
        ...prev,
        { ...slotDraft, id: `slot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` },
      ]);
    }
    setSlotDraft({ id: '', date: '', startTime: '', endTime: '', label: '', isActive: true });
  };

  // Item CRUD
  const handleAddOrUpdateItem = () => {
    if (!itemDraft.name.trim()) return;
    if (editingItemId) {
      setItems((prev) => prev.map((it) => (it.id === editingItemId ? { ...itemDraft, id: editingItemId } : it)));
      setEditingItemId(null);
    } else {
      setItems((prev) => [
        ...prev,
        { ...itemDraft, id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` },
      ]);
    }
    setItemDraft({ id: '', name: '', price: 0, description: '', isActive: true });
  };

  // Custom field CRUD
  const handleAddOrUpdateField = () => {
    if (!fieldDraft.label.trim()) return;
    const parsedField: JourneyPrasadamCustomField = {
      id: editingFieldId || `fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: fieldDraft.label.trim(),
      type: fieldDraft.type,
      required: fieldDraft.required,
      options:
        fieldDraft.type === 'select'
          ? fieldDraft.optionsText
              .split(',')
              .map((o) => o.trim())
              .filter(Boolean)
          : undefined,
    };
    if (editingFieldId) {
      setCustomFields((prev) => prev.map((f) => (f.id === editingFieldId ? parsedField : f)));
      setEditingFieldId(null);
    } else {
      setCustomFields((prev) => [...prev, parsedField]);
    }
    setFieldDraft({ id: '', label: '', type: 'text', required: false, optionsText: '' });
  };

  const uniqueSlotOptions = useMemo(() => {
    const map = new Map<string, string>();
    orders.forEach((o) => {
      const key = `${o.slot_date}__${o.slot_time}`;
      if (!map.has(key)) map.set(key, `${o.slot_date} • ${o.slot_time}`);
    });
    return Array.from(map.entries());
  }, [orders]);

  const uniqueTemples = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.temple_name && o.temple_name.trim()) set.add(o.temple_name.trim());
    });
    return Array.from(set).sort();
  }, [orders]);

  const uniqueCenters = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o) => {
      if (o.center_name && o.center_name.trim()) set.add(o.center_name.trim());
    });
    return Array.from(set).sort();
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      if (collectionFilter === 'collected' && !o.is_collected) return false;
      if (collectionFilter === 'pending' && o.is_collected) return false;
      if (slotFilter !== 'all' && `${o.slot_date}__${o.slot_time}` !== slotFilter) return false;
      if (templeFilter !== 'all' && (o.temple_name || '').trim() !== templeFilter) return false;
      if (centerFilter !== 'all' && (o.center_name || '').trim() !== centerFilter) return false;
      if (!term) return true;
      return (
        o.poc_name.toLowerCase().includes(term) ||
        (o.center_name || '').toLowerCase().includes(term) ||
        (o.temple_name || '').toLowerCase().includes(term) ||
        (o.phone || '').toLowerCase().includes(term) ||
        (o.razorpay_payment_id || '').toLowerCase().includes(term)
      );
    });
  }, [orders, searchTerm, collectionFilter, slotFilter, templeFilter, centerFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, collectionFilter, slotFilter, templeFilter, centerFilter, pageSize]);

  const stats = useMemo(() => {
    const totalOrders = filteredOrders.length;
    const totalMeals = filteredOrders.reduce((s, o) => s + Number(o.total_meal_count || 0), 0);
    const collectedCount = filteredOrders.filter((o) => o.is_collected).length;
    const collectedMeals = filteredOrders
      .filter((o) => o.is_collected)
      .reduce((s, o) => s + Number(o.total_meal_count || 0), 0);
    const totalBase = filteredOrders.reduce((s, o) => s + Number(o.base_amount || 0), 0);
    const totalFee = filteredOrders.reduce((s, o) => s + Number(o.surcharge_amount || 0), 0);
    const totalPaid = filteredOrders.reduce((s, o) => s + Number(o.total_paid || 0), 0);
    return { totalOrders, totalMeals, collectedCount, collectedMeals, totalBase, totalFee, totalPaid };
  }, [filteredOrders]);

  if (loading) {
    return (
      <div className="p-10 text-center bg-white rounded-2xl border border-slate-200">
        <Loader2 className="w-7 h-7 animate-spin text-amber-600 mx-auto mb-2" />
        <p className="text-xs font-bold text-slate-600">Loading Journey Prasadam...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-amber-200/80 shadow-xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
              Journey Prasadam
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                isEnabled
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : 'bg-slate-100 text-slate-600 border border-slate-300'
              }`}
            >
              {isEnabled ? 'Active for Booking' : 'Disabled'}
            </span>
          </div>
          <h2 className="text-base sm:text-lg font-black text-slate-900 mt-1">
            {campTitle || 'Camp'} &bull; Journey Prasadam Counter
          </h2>
          {collectionLocation && (
            <p className="text-xs text-slate-600 font-medium flex items-center gap-1 mt-0.5">
              <MapPin className="w-3.5 h-3.5 text-amber-600" />
              Collection Location: <strong className="text-slate-900">{collectionLocation}</strong>
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                subTab === 'orders' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PackageCheck className="w-3.5 h-3.5" />
              Orders ({orders.length})
            </button>
            {canManageSettings && (
              <button
                type="button"
                onClick={() => setSubTab('settings')}
                className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                  subTab === 'settings' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                Slots, Menu &amp; Fields
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div
          className={`p-3 rounded-xl text-xs font-bold border ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
              : 'bg-rose-50 text-rose-900 border-rose-300'
          }`}
        >
          {bannerMsg.text}
        </div>
      )}

      {/* SUBTAB 1: ORDERS & COLLECTION */}
      {subTab === 'orders' && (
        <div className="space-y-4">
          {/* Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
              <p className="text-[10px] font-bold uppercase text-slate-500">Total Bookings</p>
              <p className="text-xl font-black text-slate-900 mt-0.5">{stats.totalOrders}</p>
              <p className="text-[11px] text-slate-500 font-semibold">{stats.totalMeals} total meals</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-emerald-200 shadow-2xs">
              <p className="text-[10px] font-bold uppercase text-emerald-700">Collected</p>
              <p className="text-xl font-black text-emerald-900 mt-0.5">{stats.collectedCount}</p>
              <p className="text-[11px] text-emerald-700 font-semibold">{stats.collectedMeals} meals handed over</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-amber-200 shadow-2xs">
              <p className="text-[10px] font-bold uppercase text-amber-700">Pending Collection</p>
              <p className="text-xl font-black text-amber-900 mt-0.5">{stats.totalOrders - stats.collectedCount}</p>
              <p className="text-[11px] text-amber-700 font-semibold">
                {stats.totalMeals - stats.collectedMeals} meals remaining
              </p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-indigo-200 shadow-2xs">
              <p className="text-[10px] font-bold uppercase text-indigo-700">Razorpay Collected</p>
              <p className="text-xl font-black text-indigo-950 mt-0.5">₹{stats.totalPaid.toLocaleString('en-IN')}</p>
              <p className="text-[11px] text-indigo-700 font-semibold">
                Base: ₹{stats.totalBase.toLocaleString('en-IN')} &bull; Fee: ₹{stats.totalFee.toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          {/* Filters */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-col lg:flex-row gap-2.5 flex-wrap">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by POC name, temple, centre, phone, or Razorpay ID..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:border-amber-500 outline-none"
              />
            </div>
            <select
              value={templeFilter}
              onChange={(e) => setTempleFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 bg-white outline-none"
            >
              <option value="all">All Temples</option>
              {uniqueTemples.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={centerFilter}
              onChange={(e) => setCenterFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 bg-white outline-none"
            >
              <option value="all">All Centres</option>
              {uniqueCenters.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={slotFilter}
              onChange={(e) => setSlotFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 bg-white outline-none"
            >
              <option value="all">All Slots</option>
              {uniqueSlotOptions.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={collectionFilter}
              onChange={(e) => setCollectionFilter(e.target.value as any)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 bg-white outline-none"
            >
              <option value="all">All Status</option>
              <option value="pending">Pending Collection</option>
              <option value="collected">Collected Only</option>
            </select>
          </div>

          {/* Orders List */}
          {filteredOrders.length === 0 ? (
            <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center">
              <Utensils className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700">No Journey Prasadam bookings found</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure slots &amp; menu items in &ldquo;Slots, Menu &amp; Fields&rdquo; and enable booking.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {paginateItems(filteredOrders, currentPage, pageSize).map((order) => (
                <div
                  key={order.id}
                  className={`bg-white rounded-2xl border p-4 shadow-2xs transition-all ${
                    order.is_collected ? 'border-emerald-300 bg-emerald-50/20' : 'border-slate-200'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">
                          JOURNEY PRASADAM
                        </span>
                        <span className="font-black text-sm text-slate-900">{order.poc_name}</span>
                        {order.temple_name && (
                          <span className="text-xs font-bold text-purple-900 bg-purple-50 px-2 py-0.5 rounded-lg border border-purple-200">
                            {order.temple_name}
                          </span>
                        )}
                        {order.center_name && (
                          <span className="text-xs font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded-lg border border-teal-200">
                            {order.center_name}
                          </span>
                        )}
                        <span className="text-xs font-mono font-bold text-slate-600">{order.phone}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                        <span className="inline-flex items-center gap-1 font-bold text-indigo-900 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-200">
                          <Clock className="w-3.5 h-3.5" />
                          {order.slot_date} &bull; {order.slot_time}
                        </span>
                        {order.collection_location && (
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                            <MapPin className="w-3.5 h-3.5 text-amber-600" />
                            {order.collection_location}
                          </span>
                        )}
                        <span className="font-black text-slate-900">
                          Total Meals: {order.total_meal_count}
                        </span>
                      </div>

                      {/* Meal Items */}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {order.items.map((it, idx) => (
                          <span
                            key={`${order.id}-item-${idx}`}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800"
                          >
                            {it.quantity} &times; {it.name} (₹{it.subtotal})
                          </span>
                        ))}
                      </div>

                      {/* Custom Field Values */}
                      {order.custom_field_values && Object.keys(order.custom_field_values).length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-600">
                          {Object.entries(order.custom_field_values).map(([k, v]) => {
                            const cf = customFields.find((f) => f.id === k);
                            return (
                              <span key={k} className="bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                                <strong>{cf?.label || k}:</strong> {String(v)}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Right: Payment & Collection Action */}
                    <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-2 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
                      <div className="text-left lg:text-right">
                        <div className="text-base font-black text-slate-900">
                          ₹{order.total_paid.toLocaleString('en-IN')}
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500">
                          Base ₹{order.base_amount} + Fee ₹{order.surcharge_amount}
                        </div>
                        {order.razorpay_payment_id && (
                          <div className="text-[10px] font-mono text-indigo-700 font-bold">
                            {order.razorpay_payment_id}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={togglingOrderId === order.id}
                          onClick={() => handleToggleCollected(order)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all shadow-xs ${
                            order.is_collected
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-amber-500 hover:bg-amber-600 text-white'
                          } disabled:opacity-50`}
                        >
                          {togglingOrderId === order.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {order.is_collected ? 'Collected ✓ (Undo)' : 'Mark as Collected'}
                        </button>

                        {isSuperAdmin && (
                          <button
                            type="button"
                            disabled={deletingOrderId === order.id}
                            onClick={() => handleDeleteOrder(order)}
                            title="Delete Journey Prasadam Request (Super Admin Only)"
                            className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer transition-all disabled:opacity-50"
                          >
                            {deletingOrderId === order.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </div>
                      {order.is_collected && order.collected_at && (
                        <div className="text-[10px] text-emerald-800 font-semibold">
                          Given {new Date(order.collected_at).toLocaleString('en-IN')}
                          {order.collected_by_name ? ` by ${order.collected_by_name}` : ''}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              <CampTablePagination
                currentPage={currentPage}
                totalItems={filteredOrders.length}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="orders"
                className="rounded-2xl border border-slate-200"
              />
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: SETTINGS (SLOTS, ITEMS, LOCATION, CUSTOM FIELDS) */}
      {subTab === 'settings' && canManageSettings && (
        <div className="space-y-4">
          {/* General Settings */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                  className="w-4 h-4 text-amber-600 rounded border-slate-300"
                />
                <span className="text-sm font-black text-slate-900">
                  Enable Journey Prasadam Section for Devotees
                </span>
              </label>

              <span className="text-xs font-bold text-indigo-800 bg-indigo-50 px-3 py-1 rounded-xl border border-indigo-200">
                Razorpay Processing Fee (from Camp Edit): {surchargePercent}%
              </span>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Prasadam Collection Location *
                </label>
                <input
                  type="text"
                  value={collectionLocation}
                  onChange={(e) => setCollectionLocation(e.target.value)}
                  placeholder="e.g., Main Gate Prasadam Counter / Hall B"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:border-amber-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Description / Guides, Rules &amp; Process (Shown above POC Name)
                </label>
                <textarea
                  rows={3}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Add basic guides, rules, or collection process for Journey Prasadam (multi-line supported)..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:border-amber-500 outline-none resize-y"
                />
              </div>
            </div>
          </div>

          {/* Collection Slots Manager */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              Collection Slots (Date &amp; Counter Open Time)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input
                type="date"
                value={slotDraft.date}
                onChange={(e) => setSlotDraft((p) => ({ ...p, date: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
              <input
                type="time"
                value={slotDraft.startTime}
                onChange={(e) => setSlotDraft((p) => ({ ...p, startTime: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                placeholder="Open time"
              />
              <input
                type="time"
                value={slotDraft.endTime}
                onChange={(e) => setSlotDraft((p) => ({ ...p, endTime: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                placeholder="Close time"
              />
              <input
                type="text"
                value={slotDraft.label || ''}
                onChange={(e) => setSlotDraft((p) => ({ ...p, label: e.target.value }))}
                placeholder="Label (e.g. Morning Batch)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
              <button
                type="button"
                onClick={handleAddOrUpdateSlot}
                className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {editingSlotId ? 'Update Slot' : 'Add Slot'}
              </button>
            </div>

            {slots.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {slots.map((s) => (
                  <div key={s.id} className="p-2.5 flex items-center justify-between gap-2 text-xs bg-slate-50/50">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-slate-900">{s.date}</span>
                      <span className="font-semibold text-indigo-800">{formatSlotTimeRange(s)}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          s.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {s.isActive ? 'Open' : 'Closed'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSlotDraft(s);
                          setEditingSlotId(s.id);
                        }}
                        className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                        title="Edit Slot"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSlots((prev) => prev.filter((x) => x.id !== s.id))}
                        className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600 cursor-pointer"
                        title="Delete Slot"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Meal Items Manager */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Utensils className="w-4 h-4 text-amber-600" />
              Prasadam Items &amp; Prices
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                value={itemDraft.name}
                onChange={(e) => setItemDraft((p) => ({ ...p, name: e.target.value }))}
                placeholder="Item Name (e.g. Journey Pack)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
              <input
                type="number"
                min={0}
                value={itemDraft.price || ''}
                onChange={(e) => setItemDraft((p) => ({ ...p, price: Number(e.target.value) || 0 }))}
                placeholder="Price (₹)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
              <input
                type="text"
                value={itemDraft.description || ''}
                onChange={(e) => setItemDraft((p) => ({ ...p, description: e.target.value }))}
                placeholder="Description (e.g. Puri, Sabji, Sweet)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
              <button
                type="button"
                onClick={handleAddOrUpdateItem}
                className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {editingItemId ? 'Update Item' : 'Add Item'}
              </button>
            </div>

            {items.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {items.map((it) => (
                  <div key={it.id} className="p-2.5 flex items-center justify-between gap-2 text-xs bg-slate-50/50">
                    <div>
                      <span className="font-black text-slate-900">{it.name}</span>
                      <span className="ml-2 font-black text-emerald-700">₹{it.price}</span>
                      {it.description && <span className="ml-2 text-slate-500">({it.description})</span>}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setItemDraft(it);
                          setEditingItemId(it.id);
                        }}
                        className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                        title="Edit Item"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                        className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600 cursor-pointer"
                        title="Delete Item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Custom Fields Manager */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-amber-600" />
              Custom Fields (Shown to Devotees During Booking)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input
                type="text"
                value={fieldDraft.label}
                onChange={(e) => setFieldDraft((p) => ({ ...p, label: e.target.value }))}
                placeholder="Field Label (e.g. Train/Bus No.)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
              <select
                value={fieldDraft.type}
                onChange={(e) => setFieldDraft((p) => ({ ...p, type: e.target.value as any }))}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="select">Dropdown / Select</option>
              </select>
              <input
                type="text"
                disabled={fieldDraft.type !== 'select'}
                value={fieldDraft.optionsText}
                onChange={(e) => setFieldDraft((p) => ({ ...p, optionsText: e.target.value }))}
                placeholder={fieldDraft.type === 'select' ? 'Options (comma separated)' : 'Options (Dropdown only)'}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold disabled:bg-slate-100"
              />
              <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={fieldDraft.required}
                  onChange={(e) => setFieldDraft((p) => ({ ...p, required: e.target.checked }))}
                />
                Required
              </label>
              <button
                type="button"
                onClick={handleAddOrUpdateField}
                className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {editingFieldId ? 'Update Field' : 'Add Field'}
              </button>
            </div>

            {customFields.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {customFields.map((f) => (
                  <div key={f.id} className="p-2.5 flex items-center justify-between gap-2 text-xs bg-slate-50/50">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-slate-900">{f.label}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-bold text-[10px] uppercase">
                        {f.type}
                      </span>
                      {f.required && (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px]">
                          Required
                        </span>
                      )}
                      {f.type === 'select' && f.options && (
                        <span className="text-slate-500">[{f.options.join(', ')}]</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setFieldDraft({
                            id: f.id,
                            label: f.label,
                            type: f.type,
                            required: f.required,
                            optionsText: (f.options || []).join(', '),
                          });
                          setEditingFieldId(f.id);
                        }}
                        className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                        title="Edit Field"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomFields((prev) => prev.filter((x) => x.id !== f.id))}
                        className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600 cursor-pointer"
                        title="Delete Field"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingConfig}
              onClick={handleSaveConfig}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white font-black text-xs shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Journey Prasadam Settings
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
