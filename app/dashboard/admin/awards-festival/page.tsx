'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Trophy,
  Plus,
  Edit,
  Trash2,
  ArrowLeft,
  Calendar,
  Building2,
  Video,
  Users,
  CheckCircle2,
  Upload,
  Loader2,
  Eye,
  X,
  IndianRupee,
  ShieldCheck,
  Search,
  Sparkles,
  Image as ImageIcon,
  Sliders,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { useAuth } from '@/components/providers/AuthProvider';
import { uploadFileToAwardsDrive } from '@/lib/awards-festival/client-upload';
import AwardsFestivalLiveMonitor from '@/components/awards-festival/AwardsFestivalLiveMonitor';
import DrivePhoto from '@/components/awards-festival/DrivePhoto';
import FormattedText from '@/components/awards-festival/FormattedText';
import ConfirmActionModal from '@/components/awards-festival/ConfirmActionModal';

interface QuotaRule {
  min_inmates: number;
  max_inmates: number | null;
  max_awards: number;
}

const DEFAULT_QUOTA_RULES: QuotaRule[] = [
  { min_inmates: 0, max_inmates: 19, max_awards: 5 },
  { min_inmates: 20, max_inmates: null, max_awards: 6 },
];

const AWARD_CARD_THEMES = [
  {
    border: 'bg-gradient-to-br from-amber-500/90 via-amber-300/65 to-orange-500/90 shadow-[0_8px_24px_-6px_rgba(245,158,11,0.35)]',
    mat: 'bg-gradient-to-br from-amber-200/75 via-amber-100/70 to-orange-200/75',
  },
  {
    border: 'bg-gradient-to-br from-emerald-500/90 via-teal-300/65 to-emerald-600/85 shadow-[0_8px_24px_-6px_rgba(16,185,129,0.32)]',
    mat: 'bg-gradient-to-br from-emerald-200/75 via-teal-100/70 to-emerald-200/75',
  },
  {
    border: 'bg-gradient-to-br from-indigo-500/90 via-sky-300/65 to-indigo-600/85 shadow-[0_8px_24px_-6px_rgba(99,102,241,0.32)]',
    mat: 'bg-gradient-to-br from-indigo-200/75 via-sky-100/70 to-indigo-200/75',
  },
  {
    border: 'bg-gradient-to-br from-rose-500/90 via-pink-300/65 to-rose-600/85 shadow-[0_8px_24px_-6px_rgba(244,63,94,0.32)]',
    mat: 'bg-gradient-to-br from-rose-200/75 via-pink-100/70 to-rose-200/75',
  },
  {
    border: 'bg-gradient-to-br from-purple-500/90 via-fuchsia-300/65 to-purple-600/85 shadow-[0_8px_24px_-6px_rgba(168,85,247,0.32)]',
    mat: 'bg-gradient-to-br from-purple-200/75 via-fuchsia-100/70 to-purple-200/75',
  },
  {
    border: 'bg-gradient-to-br from-teal-500/90 via-cyan-300/65 to-teal-600/85 shadow-[0_8px_24px_-6px_rgba(20,184,166,0.32)]',
    mat: 'bg-gradient-to-br from-teal-200/75 via-cyan-100/70 to-teal-200/75',
  },
];

export default function AdminAwardsFestivalPage() {
  const { userData, loading: authLoading } = useAuth();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [festivals, setFestivals] = useState<any[]>([]);
  const [festivalListTab, setFestivalListTab] = useState<'active' | 'archived'>('active');
  const [allCenters, setAllCenters] = useState<any[]>([]);
  const [selectedFestivalId, setSelectedFestivalId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [festivalDetail, setFestivalDetail] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'awards' | 'live' | 'viewers'>('awards');

  // Festival Create/Edit Modal
  const [showFestivalModal, setShowFestivalModal] = useState(false);
  const [editingFestivalId, setEditingFestivalId] = useState<string | null>(null);
  const [savingFestival, setSavingFestival] = useState(false);
  const [coverUploadPct, setCoverUploadPct] = useState<number | null>(null);
  const [centerSearch, setCenterSearch] = useState('');
  const [festForm, setFestForm] = useState({
    name: '',
    description: '',
    start_date: '',
    end_date: '',
    is_active: true,
    cover_photo_url: '',
    cover_photo_drive_id: '',
    eligible_centers: [] as string[],
    quota_rules: DEFAULT_QUOTA_RULES as QuotaRule[],
    require_glorification_video: false,
    require_glorification_text: false,
    enable_all_devotee_glories: true,
    video_upload_rules: '',
    allow_multiple_awards_per_user: false,
    allow_multiple_users_per_award: false,
  });

  // Award Create/Edit Modal
  const [showAwardModal, setShowAwardModal] = useState(false);
  const [editingAwardId, setEditingAwardId] = useState<string | null>(null);
  const [savingAward, setSavingAward] = useState(false);
  const [awardPhotoPct, setAwardPhotoPct] = useState<number | null>(null);
  const [awardForm, setAwardForm] = useState({
    name: '',
    short_description: '',
    qualification_criteria: '',
    amount: '',
    photo_url: '',
    photo_drive_id: '',
    image_aspect: '16:9' as '16:9' | '9:16',
    sort_order: 0,
    is_active: true,
  });

  // Viewer Access Management
  const [viewers, setViewers] = useState<any[]>([]);
  const [viewerSearchQuery, setViewerSearchQuery] = useState('');
  const [viewerSearchResults, setViewerSearchResults] = useState<any[]>([]);
  const [searchingViewers, setSearchingViewers] = useState(false);
  const [grantScope, setGrantScope] = useState<'all' | 'current'>('all');
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const isSuperAdmin = useMemo(() => {
    const roles = Array.isArray(userData?.role) ? userData.role : [userData?.role];
    return roles.some((r: any) => Number(r) === 8 || String(r) === 'super_admin');
  }, [userData]);

  useEffect(() => {
    if (!authLoading && userData && !isSuperAdmin) {
      router.push('/dashboard');
    }
  }, [authLoading, userData, isSuperAdmin, router]);

  const loadFestivals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/awards-festival/festivals');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load festivals');
      setFestivals(data.festivals || []);
      setAllCenters(data.centers || []);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadFestivalDetail = useCallback(async (fId: string) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/awards-festival/festivals/${fId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load festival details');
      setFestivalDetail(data);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const loadViewers = useCallback(async (q = '') => {
    if (q) setSearchingViewers(true);
    try {
      const res = await fetch(`/api/awards-festival/viewers?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load viewers');
      setViewers(data.viewers || []);
      setViewerSearchResults(data.users || []);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSearchingViewers(false);
    }
  }, []);

  useEffect(() => {
    if (isSuperAdmin) {
      loadFestivals();
      loadViewers('');
    }
  }, [isSuperAdmin, loadFestivals, loadViewers]);

  useEffect(() => {
    if (selectedFestivalId && isSuperAdmin) {
      loadFestivalDetail(selectedFestivalId);
    } else {
      setFestivalDetail(null);
    }
  }, [selectedFestivalId, isSuperAdmin, loadFestivalDetail]);

  const openCreateFestival = () => {
    setEditingFestivalId(null);
    setFestForm({
      name: '',
      description: '',
      start_date: '',
      end_date: '',
      is_active: true,
      cover_photo_url: '',
      cover_photo_drive_id: '',
      eligible_centers: [],
      quota_rules: [...DEFAULT_QUOTA_RULES],
      require_glorification_video: false,
      require_glorification_text: false,
      enable_all_devotee_glories: true,
      video_upload_rules: '',
      allow_multiple_awards_per_user: false,
      allow_multiple_users_per_award: false,
    });
    setShowFestivalModal(true);
  };

  const openEditFestival = (f: any) => {
    setEditingFestivalId(f.id);
    setFestForm({
      name: f.name || '',
      description: f.description || '',
      start_date: f.start_date ? String(f.start_date).split('T')[0] : '',
      end_date: f.end_date ? String(f.end_date).split('T')[0] : '',
      is_active: f.is_active !== false,
      cover_photo_url: f.cover_photo_url || '',
      cover_photo_drive_id: f.cover_photo_drive_id || '',
      eligible_centers: Array.isArray(f.eligible_centers) ? f.eligible_centers : [],
      quota_rules:
        Array.isArray(f.quota_rules) && f.quota_rules.length > 0
          ? f.quota_rules
          : [...DEFAULT_QUOTA_RULES],
      require_glorification_video: Boolean(f.require_glorification_video),
      require_glorification_text: Boolean(f.require_glorification_text),
      enable_all_devotee_glories: f.enable_all_devotee_glories !== false,
      video_upload_rules: f.video_upload_rules || '',
      allow_multiple_awards_per_user: Boolean(f.allow_multiple_awards_per_user),
      allow_multiple_users_per_award: Boolean(f.allow_multiple_users_per_award),
    });
    setShowFestivalModal(true);
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!festForm.name.trim()) {
      toast.error('Please enter the Festival Name first so its Drive folder can be created.');
      return;
    }
    try {
      setCoverUploadPct(1);
      const uploaded = await uploadFileToAwardsDrive({
        file,
        kind: 'photo',
        festivalId: editingFestivalId || undefined,
        festivalName: festForm.name.trim(),
        onProgress: setCoverUploadPct,
      });
      setFestForm((prev) => ({
        ...prev,
        cover_photo_url: uploaded.directImageUrl,
        cover_photo_drive_id: uploaded.fileId,
      }));
      toast.success('Festival cover photo uploaded to Drive Photos folder');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setCoverUploadPct(null);
    }
  };

  const handleSaveFestival = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!festForm.name.trim()) {
      toast.error('Festival name is required');
      return;
    }
    setSavingFestival(true);
    try {
      const url = editingFestivalId
        ? `/api/awards-festival/festivals/${editingFestivalId}`
        : '/api/awards-festival/festivals';
      const method = editingFestivalId ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(festForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save festival');

      toast.success(editingFestivalId ? 'Festival updated' : 'Festival created');
      setShowFestivalModal(false);
      await loadFestivals();
      if (data.festival?.id) {
        setSelectedFestivalId(data.festival.id);
        await loadFestivalDetail(data.festival.id);
      }
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingFestival(false);
    }
  };

  const handleToggleArchiveFestival = async (f: any, archive: boolean) => {
    const eventDate = String(f.end_date || f.start_date || '').split('T')[0];
    const todayStr = new Date().toLocaleDateString('en-CA');
    const isPast = Boolean(eventDate && eventDate < todayStr);

    if (!archive && isPast) {
      toast('Update the festival date to today or future to restore it to Active.');
      openEditFestival(f);
      return;
    }

    try {
      const res = await fetch(`/api/awards-festival/festivals/${f.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !archive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update festival');
      toast.success(archive ? 'Festival moved to Archive' : 'Festival restored to Active');
      await loadFestivals();
      if (selectedFestivalId === f.id) {
        await loadFestivalDetail(f.id);
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDeleteFestival = (fId: string) => {
    setConfirmAction({
      title: 'Delete Awards Festival?',
      description: 'This will permanently delete this festival along with all its awards and center nominations.',
      confirmLabel: 'Delete Festival',
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/awards-festival/festivals/${fId}`, { method: 'DELETE' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to delete festival');
          toast.success('Festival deleted');
          setSelectedFestivalId(null);
          await loadFestivals();
        } catch (err: any) {
          toast.error(err.message);
        }
      },
    });
  };

  const openCreateAward = () => {
    setEditingAwardId(null);
    setAwardForm({
      name: '',
      short_description: '',
      qualification_criteria: '',
      amount: '',
      photo_url: '',
      photo_drive_id: '',
      image_aspect: '16:9',
      sort_order: (festivalDetail?.awards?.length || 0) + 1,
      is_active: true,
    });
    setShowAwardModal(true);
  };

  const openEditAward = (a: any) => {
    setEditingAwardId(a.id);
    setAwardForm({
      name: a.name || '',
      short_description: a.short_description || '',
      qualification_criteria: a.qualification_criteria || '',
      amount: String(a.amount ?? ''),
      photo_url: a.photo_url || '',
      photo_drive_id: a.photo_drive_id || '',
      image_aspect: a.image_aspect === '9:16' ? '9:16' : '16:9',
      sort_order: Number(a.sort_order ?? 0),
      is_active: a.is_active !== false,
    });
    setShowAwardModal(true);
  };

  const handleAwardPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedFestivalId) return;
    try {
      setAwardPhotoPct(1);
      const uploaded = await uploadFileToAwardsDrive({
        file,
        kind: 'photo',
        festivalId: selectedFestivalId,
        festivalName: festivalDetail?.festival?.name,
        onProgress: setAwardPhotoPct,
      });
      setAwardForm((prev) => ({
        ...prev,
        photo_url: uploaded.directImageUrl,
        photo_drive_id: uploaded.fileId,
      }));
      toast.success('Award photo uploaded to festival Photos folder');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setAwardPhotoPct(null);
    }
  };

  const handleSaveAward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFestivalId || !awardForm.name.trim()) {
      toast.error('Award name is required');
      return;
    }
    setSavingAward(true);
    try {
      const res = await fetch(`/api/awards-festival/festivals/${selectedFestivalId}/awards`, {
        method: editingAwardId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingAwardId ? { awardId: editingAwardId } : {}),
          ...awardForm,
          amount: Number(awardForm.amount) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save award');
      toast.success(editingAwardId ? 'Award updated' : 'Award added');
      setShowAwardModal(false);
      await loadFestivalDetail(selectedFestivalId);
      await loadFestivals();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingAward(false);
    }
  };

  const handleDeleteAward = (awardId: string) => {
    if (!selectedFestivalId) return;
    setConfirmAction({
      title: 'Delete Award?',
      description: 'This award and any selections linked to it will be removed.',
      confirmLabel: 'Delete Award',
      onConfirm: async () => {
        try {
          const res = await fetch(
            `/api/awards-festival/festivals/${selectedFestivalId}/awards?awardId=${awardId}`,
            { method: 'DELETE' }
          );
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to delete award');
          toast.success('Award removed');
          await loadFestivalDetail(selectedFestivalId);
          await loadFestivals();
        } catch (err: any) {
          toast.error(err.message);
        }
      },
    });
  };

  const handleDeleteNomination = async (nominationId: string) => {
    if (!selectedFestivalId) return;
    setConfirmAction({
      title: 'Remove Selection?',
      description: 'Remove this devotee selection from the festival?',
      confirmLabel: 'Yes, Remove',
      onConfirm: async () => {
        try {
          const res = await fetch(
            `/api/awards-festival/festivals/${selectedFestivalId}/nominations?nominationId=${nominationId}`,
            { method: 'DELETE' }
          );
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to remove selection');
          toast.success('Selection removed');
          await loadFestivalDetail(selectedFestivalId);
        } catch (err: any) {
          toast.error(err.message);
        }
      },
    });
  };

  const handleGrantViewer = async (userId: string) => {
    try {
      const res = await fetch('/api/awards-festival/viewers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          festivalId: grantScope === 'current' ? selectedFestivalId : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to grant viewer access');
      toast.success('Viewer access granted');
      await loadViewers(viewerSearchQuery);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleRevokeViewer = async (viewerId: string) => {
    try {
      const res = await fetch(`/api/awards-festival/viewers?viewerId=${viewerId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to revoke access');
      toast.success('Viewer access revoked');
      await loadViewers(viewerSearchQuery);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const filteredCentersForModal = useMemo(() => {
    if (!centerSearch.trim()) return allCenters;
    const q = centerSearch.trim().toLowerCase();
    return allCenters.filter(
      (c) =>
        c.name?.toLowerCase().includes(q) ||
        c.city?.toLowerCase().includes(q) ||
        c.temple_name?.toLowerCase().includes(q)
    );
  }, [allCenters, centerSearch]);

  if (authLoading || loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
      </div>
    );
  }

  const activeFestival = festivalDetail?.festival;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          {selectedFestivalId ? (
            <button
              type="button"
              onClick={() => {
                setSelectedFestivalId(null);
                setFestivalDetail(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-600 hover:text-amber-500 mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to All Festivals
            </button>
          ) : (
            <Link
              href="/dashboard/admin"
              className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider opacity-65 hover:opacity-100 mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Admin
            </Link>
          )}
          <h1 className="text-2xl sm:text-3xl font-black flex items-center gap-3">
            <span className="p-2.5 rounded-2xl bg-amber-500/15 text-amber-500">
              <Trophy className="w-6 h-6" />
            </span>
            {selectedFestivalId && activeFestival ? activeFestival.name : 'Awards Festival Management'}
          </h1>
          <p className="text-sm opacity-70 mt-1">
            {selectedFestivalId
              ? 'Manage awards, monitor center selections & glorification videos, and configure viewer access.'
              : 'Select a festival card to manage its awards, live center status, and videos.'}
          </p>
        </div>

        {!selectedFestivalId && (
          <button
            type="button"
            onClick={openCreateFestival}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm shadow-lg transition"
          >
            <Plus className="w-4 h-4" /> New Awards Festival
          </button>
        )}
      </div>

      {/* Festival Cards Grid (shown only when no festival is opened) */}
      {!selectedFestivalId && (() => {
        const todayStr = new Date().toLocaleDateString('en-CA');
        const isPastFestival = (f: any) => {
          const eventDate = String(f.end_date || f.start_date || '').split('T')[0];
          return Boolean(eventDate && eventDate < todayStr);
        };
        const isArchivedFestival = (f: any) => !f.is_active || isPastFestival(f);
        const activeFestivals = festivals.filter((f) => !isArchivedFestival(f));
        const archivedFestivals = festivals.filter((f) => isArchivedFestival(f));
        const displayedFestivals =
          festivalListTab === 'active' ? activeFestivals : archivedFestivals;

        if (festivals.length === 0) {
          return (
            <div className="t-card rounded-2xl p-12 text-center border border-black/10 dark:border-white/10">
              <Trophy className="w-12 h-12 mx-auto mb-3 text-amber-500 opacity-70" />
              <h2 className="text-xl font-bold">No Awards Festivals Created Yet</h2>
              <p className="text-sm opacity-65 mt-1 max-w-md mx-auto">
                Create your first festival (such as Sadhu Bhushan Award), upload its cover photo, select eligible VOICE centers, and add dynamic awards.
              </p>
              <button
                type="button"
                onClick={openCreateFestival}
                className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm"
              >
                <Plus className="w-4 h-4" /> Create First Festival
              </button>
            </div>
          );
        }

        return (
          <div className="space-y-4">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setFestivalListTab('active')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-black transition ${
                  festivalListTab === 'active'
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Trophy className="w-3.5 h-3.5" />
                Active Festivals ({activeFestivals.length})
              </button>
              <button
                type="button"
                onClick={() => setFestivalListTab('archived')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-black transition ${
                  festivalListTab === 'archived'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Archive className="w-3.5 h-3.5" />
                Archived ({archivedFestivals.length})
              </button>
            </div>

            {displayedFestivals.length === 0 ? (
              <div className="t-card rounded-2xl p-10 text-center border border-black/10 dark:border-white/10">
                <Archive className="w-10 h-10 mx-auto mb-2.5 text-slate-400" />
                <h3 className="text-base font-bold">
                  {festivalListTab === 'active'
                    ? 'No Active Festivals'
                    : 'No Archived Festivals'}
                </h3>
                <p className="text-xs opacity-65 mt-1">
                  {festivalListTab === 'active'
                    ? 'Create a new festival or restore one from the Archived tab.'
                    : 'Once a festival date passes or you archive an event, it appears here where you can review or delete it.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {displayedFestivals.map((f) => {
                  const isPast = isPastFestival(f);
                  const isArchived = isArchivedFestival(f);
                  return (
                    <div
                      key={f.id}
                      onClick={() => {
                        setActiveTab('awards');
                        setSelectedFestivalId(f.id);
                      }}
                      className="t-card rounded-2xl border border-black/10 dark:border-white/10 hover:border-amber-500/60 hover:shadow-xl transition-all cursor-pointer overflow-hidden flex flex-col"
                    >
                      <div className={`relative bg-gradient-to-br from-amber-500/20 via-orange-500/10 to-slate-900 ${f.cover_photo_url ? '' : 'h-44'}`}>
                        {f.cover_photo_url ? (
                          <DrivePhoto
                            url={f.cover_photo_url}
                            driveId={f.cover_photo_drive_id}
                            alt={f.name}
                            size={1200}
                            className="w-full h-auto block"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Trophy className="w-10 h-10 text-amber-500/50" />
                          </div>
                        )}
                        <div className="absolute top-3 right-3 flex items-center gap-1.5">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                              !isArchived
                                ? 'bg-emerald-500 text-white'
                                : isPast
                                  ? 'bg-slate-800/90 text-amber-300'
                                  : 'bg-slate-700 text-white/85'
                            }`}
                          >
                            {!isArchived ? 'Active' : isPast ? 'Ended • Archived' : 'Archived'}
                          </span>
                        </div>
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <h3 className="font-black text-lg leading-tight">{f.name}</h3>
                          {(f.start_date || f.end_date) && (() => {
                            const s = f.start_date ? String(f.start_date).split('T')[0] : '';
                            const e = f.end_date ? String(f.end_date).split('T')[0] : '';
                            const label = s && e && s !== e ? `${s} — ${e}` : (s || e);
                            return (
                              <p className="text-xs opacity-65 mt-1 flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5" />
                                {label}
                              </p>
                            );
                          })()}
                          <div className="flex flex-wrap gap-2 mt-3 text-xs">
                            <span className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/5 font-semibold">
                              {Array.isArray(f.eligible_centers) ? f.eligible_centers.length : 0} Centers
                            </span>
                            <span className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/5 font-semibold">
                              {f.awards_count ?? 0} Awards
                            </span>
                            <span className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/5 font-semibold">
                              {f.nominations_count ?? 0} Selected
                            </span>
                          </div>
                        </div>
                        <div
                          className="flex items-center justify-between pt-2 border-t border-black/10 dark:border-white/10"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('awards');
                              setSelectedFestivalId(f.id);
                            }}
                            className="text-xs font-black text-amber-600 hover:text-amber-500"
                          >
                            Open Festival →
                          </button>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditFestival(f)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold hover:bg-black/10 dark:hover:bg-white/10"
                            >
                              <Edit className="w-3.5 h-3.5" /> Edit
                            </button>
                            {!isArchived ? (
                              <button
                                type="button"
                                onClick={() => handleToggleArchiveFestival(f, true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200/70"
                                title="Move to Archive"
                              >
                                <Archive className="w-3.5 h-3.5" /> Archive
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleArchiveFestival(f, false)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-emerald-600 hover:bg-emerald-500/10"
                                  title="Restore to Active"
                                >
                                  <ArchiveRestore className="w-3.5 h-3.5" /> Restore
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteFestival(f.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-500 hover:bg-rose-500/10"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Delete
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
          </div>
        );
      })()}

      {/* Selected Festival Details & Tabs */}
      {selectedFestivalId && (
        <div className="t-card rounded-2xl border border-black/10 dark:border-white/10 p-3 sm:p-6 space-y-4 sm:space-y-6">
          {detailLoading || !activeFestival ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-7 h-7 animate-spin text-amber-500" />
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 sm:pb-4 border-b border-black/10 dark:border-white/10">
                <div className="flex overflow-x-auto gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setActiveTab('awards')}
                    className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-sm font-bold whitespace-nowrap transition ${
                      activeTab === 'awards'
                        ? 'bg-amber-500 text-slate-950 shadow-xs'
                        : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    Awards ({festivalDetail.awards?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('live')}
                    className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-sm font-bold whitespace-nowrap transition flex items-center gap-1.5 ${
                      activeTab === 'live'
                        ? 'bg-amber-500 text-slate-950 shadow-xs'
                        : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Live Status
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('viewers')}
                    className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-sm font-bold whitespace-nowrap transition flex items-center gap-1.5 ${
                      activeTab === 'viewers'
                        ? 'bg-amber-500 text-slate-950 shadow-xs'
                        : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Viewers ({viewers.length})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(activeFestival.require_glorification_video || activeFestival.require_glorification_text) && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-700">
                      <Video className="w-3 h-3" /> Glorification Required
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditFestival(activeFestival)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold shadow-2xs"
                  >
                    <Edit className="w-3.5 h-3.5" /> Edit Settings
                  </button>
                </div>
              </div>

              {activeTab === 'awards' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-lg">Awards in {activeFestival.name}</h3>
                      <p className="text-xs opacity-65">
                        All award photos are saved automatically inside Drive: Awards Festival / {activeFestival.name} / Photos
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openCreateAward}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm"
                    >
                      <Plus className="w-4 h-4" /> Add Award
                    </button>
                  </div>

                  {festivalDetail.awards?.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-black/15 dark:border-white/15 p-10 text-center">
                      <Sparkles className="w-8 h-8 mx-auto mb-2 text-amber-500" />
                      <p className="font-bold">No awards added yet</p>
                      <p className="text-xs opacity-65 mt-1">
                        Add awards with their photo, qualification criteria, short description, and gift amount.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
                      {festivalDetail.awards.map((award: any, idx: number) => {
                        const theme = AWARD_CARD_THEMES[idx % AWARD_CARD_THEMES.length];
                        return (
                        <div
                          key={award.id}
                          className={`rounded-2xl p-[3px] flex ${theme.border}`}
                        >
                        <div className="rounded-[13px] bg-white overflow-hidden flex flex-col w-full">
                          <div className={`p-2 sm:p-2.5 ${theme.mat}`}>
                            <div
                              className={`relative flex items-center justify-center overflow-hidden rounded-lg sm:rounded-xl ring-1 ring-black/10 shadow-xs bg-slate-950/5 ${
                                award.photo_url
                                  ? award.image_aspect === '9:16'
                                    ? 'aspect-[9/16] w-full'
                                    : 'aspect-video w-full'
                                  : 'h-44'
                              }`}
                            >
                              {award.photo_url ? (
                                <DrivePhoto
                                  url={award.photo_url}
                                  driveId={award.photo_drive_id}
                                  alt={award.name}
                                  size={1200}
                                  className="w-full h-full object-contain block"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center opacity-40">
                                  <ImageIcon className="w-10 h-10" />
                                </div>
                              )}
                              <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-full bg-black/75 text-amber-300 font-black text-xs flex items-center gap-1">
                                <IndianRupee className="w-3 h-3" />
                                {Number(award.amount || 0).toLocaleString('en-IN')} Gift Budget
                              </span>
                            </div>
                          </div>
                          <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                            <div className="space-y-2">
                              <h4 className="font-black text-base">{award.name}</h4>
                              {award.qualification_criteria && (
                                <div className="text-xs bg-amber-500/10 border border-amber-500/20 rounded-lg p-2">
                                  <span className="font-bold text-amber-500 uppercase text-[10px] block">
                                    Qualification
                                  </span>
                                  <FormattedText
                                    text={award.qualification_criteria}
                                    className="opacity-85 mt-0.5"
                                  />
                                </div>
                              )}
                              {award.short_description && (
                                <FormattedText
                                  text={award.short_description}
                                  className="text-xs opacity-75"
                                />
                              )}
                            </div>
                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-black/10 dark:border-white/10">
                              <button
                                type="button"
                                onClick={() => openEditAward(award)}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-bold hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center gap-1"
                              >
                                <Edit className="w-3.5 h-3.5" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteAward(award.id)}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-500 hover:bg-rose-500/10 inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            </div>
                          </div>
                        </div>
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'live' && (
                <AwardsFestivalLiveMonitor
                  festival={activeFestival}
                  centerStatuses={festivalDetail.centerStatuses || []}
                  nominations={festivalDetail.nominations || []}
                  devoteeGlories={festivalDetail.devoteeGlories || []}
                  onDeleteNomination={handleDeleteNomination}
                />
              )}

              {activeTab === 'viewers' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* Grant Access Panel */}
                  <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4 shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                        <Users className="w-4 h-4 text-amber-500" />
                        Grant View Access
                      </h3>
                      <select
                        value={grantScope}
                        onChange={(e) => setGrantScope(e.target.value as any)}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-800 border border-slate-200"
                      >
                        <option value="all">All Festivals (Global)</option>
                        <option value="current">Only: {activeFestival.name}</option>
                      </select>
                    </div>

                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={viewerSearchQuery}
                          onChange={(e) => {
                            const val = e.target.value;
                            setViewerSearchQuery(val);
                            loadViewers(val);
                          }}
                          placeholder="Search devotee by name, email, or center..."
                          className="w-full pl-9 pr-3 py-2 rounded-xl text-sm bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => loadViewers(viewerSearchQuery)}
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center gap-1.5 shrink-0"
                      >
                        {searchingViewers ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Search className="w-4 h-4" />
                        )}
                        Search
                      </button>
                    </div>

                    <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                      {viewerSearchResults.length === 0 ? (
                        <p className="text-xs text-slate-500 py-8 text-center">
                          No approved devotees found matching your search.
                        </p>
                      ) : (
                        viewerSearchResults.map((u) => {
                          const alreadyGranted = viewers.some(
                            (v) =>
                              v.user_id === u.id &&
                              (grantScope === 'all' ? !v.festival_id : v.festival_id === activeFestival.id)
                          );
                          return (
                            <div
                              key={u.id}
                              className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 hover:bg-slate-100/80 transition"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                {u.profile_image ? (
                                  <DrivePhoto
                                    url={u.profile_image}
                                    alt={u.name}
                                    size={120}
                                    className="w-9 h-9 rounded-full object-cover border border-amber-200 shrink-0"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0">
                                    {(u.name || 'D')[0]}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="font-bold text-sm text-slate-900 truncate">
                                    {u.initiated_name || u.name}
                                  </p>
                                  <p className="text-xs text-slate-500 truncate">
                                    {u.email} • {u.current_center || u.center || 'No center'}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={alreadyGranted}
                                onClick={() => handleGrantViewer(u.id)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shrink-0 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition"
                              >
                                {alreadyGranted ? 'Granted' : '+ Grant Access'}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Active Viewers List */}
                  <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4 shadow-2xs">
                    <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
                      <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        Users with View Access ({viewers.length})
                      </h3>
                      <span className="text-[11px] font-semibold text-slate-400">Read-only</span>
                    </div>
                    <div className="space-y-2 max-h-[440px] overflow-y-auto pr-1">
                      {viewers.length === 0 ? (
                        <p className="text-xs text-slate-500 py-8 text-center">
                          No extra viewers granted yet. Superadmin always has full access.
                        </p>
                      ) : (
                        viewers.map((v) => (
                          <div
                            key={v.id}
                            className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {v.user_profile_image ? (
                                <DrivePhoto
                                  url={v.user_profile_image}
                                  alt={v.user_name}
                                  size={120}
                                  className="w-9 h-9 rounded-full object-cover border border-amber-200 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs shrink-0">
                                  {(v.user_name || 'V')[0]}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-bold text-sm text-slate-900 truncate">{v.user_name}</p>
                                <p className="text-xs text-slate-500 truncate">
                                  {v.user_email} {v.user_center ? `• ${v.user_center}` : ''}
                                </p>
                                <span className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                                  {v.festival_name ? `Only: ${v.festival_name}` : 'All Festivals'}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRevokeViewer(v.id)}
                              className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 shrink-0 transition"
                            >
                              Revoke
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Create / Edit Festival Modal */}
      {showFestivalModal && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveFestival}
            className="bg-white text-slate-900 rounded-3xl border border-slate-200 max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-amber-500 text-slate-950">
                  <Trophy className="w-5 h-5" />
                </div>
                <h2 className="text-lg sm:text-xl font-black tracking-tight">
                  {editingFestivalId ? 'Edit Awards Festival' : 'Create New Awards Festival'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowFestivalModal(false)}
                className="p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                  Festival Name *
                </label>
                <input
                  type="text"
                  required
                  value={festForm.name}
                  onChange={(e) => setFestForm({ ...festForm, name: e.target.value })}
                  placeholder="e.g., Sadhu Bhushan Award 2026"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1.5">Festival Date</label>
                <input
                  type="date"
                  value={festForm.start_date || festForm.end_date}
                  onChange={(e) =>
                    setFestForm({
                      ...festForm,
                      start_date: e.target.value,
                      end_date: e.target.value,
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={festForm.description}
                  onChange={(e) => setFestForm({ ...festForm, description: e.target.value })}
                  placeholder="Short festival overview..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                />
              </div>

              {/* Cover Photo */}
              <div className="md:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                  Festival Thumbnail / Cover Photo (Drive: Awards Festival / {festForm.name || '<Festival>'} / Photos)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-300 font-bold text-sm transition">
                    <Upload className="w-4 h-4" />
                    {coverUploadPct !== null ? `Uploading ${coverUploadPct}%...` : 'Upload Cover Photo'}
                    <input type="file" accept="image/*" className="hidden" onChange={handleCoverUpload} />
                  </label>
                  {festForm.cover_photo_url && (
                    <DrivePhoto
                      url={festForm.cover_photo_url}
                      driveId={festForm.cover_photo_drive_id}
                      alt="Cover"
                      size={400}
                      className="h-14 w-24 object-cover rounded-xl border border-slate-300 shadow-sm"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Dynamic Inmate Quota Rules */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                    <Sliders className="w-4 h-4 text-amber-600" />
                    Dynamic Inmate-Count Quota Rules
                  </h3>
                  <p className="text-xs text-slate-500">
                    Counts current approved VOICE inmates only (alumni excluded from count).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFestForm((prev) => ({
                      ...prev,
                      quota_rules: [
                        ...prev.quota_rules,
                        { min_inmates: 0, max_inmates: null, max_awards: 5 },
                      ],
                    }))
                  }
                  className="text-xs font-bold text-amber-700 hover:text-amber-800 hover:underline"
                >
                  + Add Tier
                </button>
              </div>
              <div className="space-y-2">
                {festForm.quota_rules.map((rule, idx) => (
                  <div key={idx} className="grid grid-cols-4 gap-2 items-center">
                    <div>
                      <span className="text-[11px] font-semibold text-slate-600 block mb-0.5">Min Inmates</span>
                      <input
                        type="number"
                        min={0}
                        value={rule.min_inmates}
                        onChange={(e) => {
                          const next = [...festForm.quota_rules];
                          next[idx] = { ...next[idx], min_inmates: Number(e.target.value) };
                          setFestForm({ ...festForm, quota_rules: next });
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg text-sm bg-white text-slate-900 border border-slate-300"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] font-semibold text-slate-600 block mb-0.5">Max (empty = ∞)</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="Unlimited"
                        value={rule.max_inmates ?? ''}
                        onChange={(e) => {
                          const next = [...festForm.quota_rules];
                          next[idx] = {
                            ...next[idx],
                            max_inmates: e.target.value === '' ? null : Number(e.target.value),
                          };
                          setFestForm({ ...festForm, quota_rules: next });
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg text-sm bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] font-semibold text-slate-600 block mb-0.5">Awards Allowed</span>
                      <input
                        type="number"
                        min={1}
                        value={rule.max_awards}
                        onChange={(e) => {
                          const next = [...festForm.quota_rules];
                          next[idx] = { ...next[idx], max_awards: Number(e.target.value) };
                          setFestForm({ ...festForm, quota_rules: next });
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg text-sm bg-white text-slate-900 border border-slate-300"
                      />
                    </div>
                    <div className="pt-4 text-right">
                      {festForm.quota_rules.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setFestForm({
                              ...festForm,
                              quota_rules: festForm.quota_rules.filter((_, i) => i !== idx),
                            })
                          }
                          className="text-xs text-rose-600 hover:underline font-bold"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Selection Combination & Video Rules */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-sm text-slate-900">Selection & Glorification Video Rules</h3>

              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={festForm.allow_multiple_awards_per_user}
                  onChange={(e) =>
                    setFestForm({ ...festForm, allow_multiple_awards_per_user: e.target.checked })
                  }
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Allow a single devotee to receive multiple awards in this festival</span>
              </label>

              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={festForm.allow_multiple_users_per_award}
                  onChange={(e) =>
                    setFestForm({ ...festForm, allow_multiple_users_per_award: e.target.checked })
                  }
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Allow assigning the same award to multiple devotees in a center</span>
              </label>

              <label className="flex items-center gap-2.5 text-sm cursor-pointer font-semibold text-amber-700">
                <input
                  type="checkbox"
                  checked={festForm.require_glorification_video}
                  onChange={(e) =>
                    setFestForm({ ...festForm, require_glorification_video: e.target.checked })
                  }
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Require short glorification video upload when selecting devotee</span>
              </label>

              <label className="flex items-center gap-2.5 text-sm cursor-pointer font-semibold text-indigo-700">
                <input
                  type="checkbox"
                  checked={festForm.require_glorification_text}
                  onChange={(e) =>
                    setFestForm({ ...festForm, require_glorification_text: e.target.checked })
                  }
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Require formatted glorification text when selecting devotee</span>
              </label>

              <label className="flex items-center gap-2.5 text-sm cursor-pointer font-semibold text-emerald-700">
                <input
                  type="checkbox"
                  checked={festForm.enable_all_devotee_glories}
                  onChange={(e) =>
                    setFestForm({ ...festForm, enable_all_devotee_glories: e.target.checked })
                  }
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Enable &quot;All Devotee Glories&quot; section (PM writes glories for every inmate)</span>
              </label>

              {(festForm.require_glorification_video || festForm.require_glorification_text) && (
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                    Custom Glorification Rules / Message for Preachers
                  </label>
                  <textarea
                    rows={3}
                    value={festForm.video_upload_rules}
                    onChange={(e) =>
                      setFestForm({ ...festForm, video_upload_rules: e.target.value })
                    }
                    placeholder="e.g., Video must be 30-60 seconds, landscape mode, mentioning devotee's seva..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              )}

              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={festForm.is_active}
                  onChange={(e) => setFestForm({ ...festForm, is_active: e.target.checked })}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Festival is Active (visible to selected centers)</span>
              </label>
            </div>

            {/* Eligible Centers Multi-Select */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-amber-600" />
                  Selected VOICE Centers ({festForm.eligible_centers.length} selected)
                </h3>
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setFestForm({
                        ...festForm,
                        eligible_centers: allCenters.map((c) => c.name),
                      })
                    }
                    className="font-bold text-amber-700 hover:underline"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setFestForm({ ...festForm, eligible_centers: [] })}
                    className="font-bold text-slate-500 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {festForm.eligible_centers.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-xl bg-white border border-amber-200">
                  {festForm.eligible_centers.map((cName) => (
                    <span
                      key={cName}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300"
                    >
                      {cName}
                      <button
                        type="button"
                        onClick={() =>
                          setFestForm((prev) => ({
                            ...prev,
                            eligible_centers: prev.eligible_centers.filter((x) => x !== cName),
                          }))
                        }
                        className="p-0.5 rounded-full hover:bg-amber-200 text-amber-800 transition"
                        title={`Remove ${cName}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <input
                type="text"
                value={centerSearch}
                onChange={(e) => setCenterSearch(e.target.value)}
                placeholder="Filter centers..."
                className="w-full px-3 py-2 rounded-xl text-sm bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto p-1">
                {filteredCentersForModal.map((c) => {
                  const checked = festForm.eligible_centers.includes(c.name);
                  return (
                    <label
                      key={c.id}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs cursor-pointer border transition ${
                        checked
                          ? 'bg-amber-100 border-amber-400 text-amber-950 font-bold'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setFestForm((prev) => ({
                            ...prev,
                            eligible_centers: checked
                              ? prev.eligible_centers.filter((x) => x !== c.name)
                              : [...prev.eligible_centers, c.name],
                          }));
                        }}
                      />
                      <span className="truncate">{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowFestivalModal(false)}
                className="px-4 py-2.5 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingFestival}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm inline-flex items-center gap-2 disabled:opacity-50 shadow-sm"
              >
                {savingFestival && <Loader2 className="w-4 h-4 animate-spin" />}
                {editingFestivalId ? 'Save Changes' : 'Create Festival'}
              </button>
            </div>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Award Modal */}
      {showAwardModal && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveAward}
            className="bg-white text-slate-900 rounded-3xl border border-slate-200 max-w-lg w-full overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500 text-slate-950">
                  <Sparkles className="w-4 h-4" />
                </div>
                <h2 className="text-lg font-black">
                  {editingAwardId ? 'Edit Award' : 'Add Award to Festival'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowAwardModal(false)}
                className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1">
                Award Name *
              </label>
              <input
                type="text"
                required
                value={awardForm.name}
                onChange={(e) => setAwardForm({ ...awardForm, name: e.target.value })}
                placeholder="e.g., Sadhu Bhushan Award"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1">
                  Gift Amount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={awardForm.amount}
                  onChange={(e) => setAwardForm({ ...awardForm, amount: e.target.value })}
                  placeholder="e.g., 1500"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1">
                  Display Order
                </label>
                <input
                  type="number"
                  value={awardForm.sort_order}
                  onChange={(e) =>
                    setAwardForm({ ...awardForm, sort_order: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1">
                Qualification (Who is capable of this award)
              </label>
              <textarea
                rows={2}
                value={awardForm.qualification_criteria}
                onChange={(e) =>
                  setAwardForm({ ...awardForm, qualification_criteria: e.target.value })
                }
                placeholder="e.g., Regular morning program attendance, 16 rounds, exemplary seva..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1">
                Short Description
              </label>
              <textarea
                rows={2}
                value={awardForm.short_description}
                onChange={(e) =>
                  setAwardForm({ ...awardForm, short_description: e.target.value })
                }
                placeholder="Brief details about this award..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1.5">
                Award Image Format
              </label>
              <div className="grid grid-cols-2 gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => setAwardForm({ ...awardForm, image_aspect: '16:9' })}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                    awardForm.image_aspect === '16:9'
                      ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  16:9 (Landscape)
                </button>
                <button
                  type="button"
                  onClick={() => setAwardForm({ ...awardForm, image_aspect: '9:16' })}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                    awardForm.image_aspect === '9:16'
                      ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  9:16 (Portrait)
                </button>
              </div>

              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block mb-1">
                Award Photo
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-300 font-bold text-xs">
                  <Upload className="w-4 h-4" />
                  {awardPhotoPct !== null ? `Uploading ${awardPhotoPct}%...` : 'Upload Award Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleAwardPhotoUpload}
                  />
                </label>
                {awardForm.photo_url && (
                  <div
                    className={`overflow-hidden rounded-xl border border-slate-300 bg-slate-100 ${
                      awardForm.image_aspect === '9:16' ? 'w-14 aspect-[9/16]' : 'w-28 aspect-video'
                    }`}
                  >
                    <DrivePhoto
                      url={awardForm.photo_url}
                      driveId={awardForm.photo_drive_id}
                      alt="Award"
                      size={600}
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowAwardModal(false)}
                className="px-4 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAward}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm inline-flex items-center gap-2 disabled:opacity-50"
              >
                {savingAward && <Loader2 className="w-4 h-4 animate-spin" />}
                {editingAwardId ? 'Save Award' : 'Add Award'}
              </button>
            </div>
            </div>
          </form>
        </div>
      )}
      <ConfirmActionModal
        isOpen={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        description={confirmAction?.description || ''}
        confirmLabel={confirmAction?.confirmLabel || 'Confirm'}
        onConfirm={async () => {
          if (confirmAction) await confirmAction.onConfirm();
        }}
        onClose={() => setConfirmAction(null)}
      />
    </div>
  );
}
