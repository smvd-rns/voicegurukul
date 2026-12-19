'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  Trophy,
  Calendar,
  Building2,
  Video,
  Upload,
  CheckCircle2,
  Clock,
  Users,
  IndianRupee,
  Loader2,
  Search,
  Play,
  ExternalLink,
  Trash2,
  Info,
  X,
  Eye,
  Sparkles,
  Image as ImageIcon,
  FileText,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { useAuth } from '@/components/providers/AuthProvider';
import { uploadFileToAwardsDrive } from '@/lib/awards-festival/client-upload';
import AwardsFestivalLiveMonitor from '@/components/awards-festival/AwardsFestivalLiveMonitor';
import DrivePhoto from '@/components/awards-festival/DrivePhoto';
import FormattedText from '@/components/awards-festival/FormattedText';
import ConfirmActionModal from '@/components/awards-festival/ConfirmActionModal';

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

export default function AwardsFestivalPage() {
  const { userData, loading: authLoading } = useAuth();

  const [loading, setLoading] = useState(true);
  const [festivals, setFestivals] = useState<any[]>([]);
  const [selectedFestivalId, setSelectedFestivalId] = useState<string | null>(null);
  const [selectedCenterName, setSelectedCenterName] = useState<string>('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'selected' | 'unselected'>('all');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  const [viewMode, setViewMode] = useState<'center' | 'live'>('center');
  const [pmTab, setPmTab] = useState<'catalog' | 'selected' | 'glories' | 'guidelines'>('catalog');

  // Nomination Modal & Award Detail Lightbox
  const [inspectingAward, setInspectingAward] = useState<any>(null);
  const [fullscreenPosterAward, setFullscreenPosterAward] = useState<any>(null);
  const [selectingAward, setSelectingAward] = useState<any>(null);
  const [pendingNominee, setPendingNominee] = useState<any>(null);
  const [pendingVideoData, setPendingVideoData] = useState<{
    fileId: string;
    webViewLink: string;
    fileName: string;
  } | null>(null);
  const [pendingVideoPct, setPendingVideoPct] = useState<number | null>(null);
  const [pendingGlorificationText, setPendingGlorificationText] = useState('');
  const [showTextPreview, setShowTextPreview] = useState(false);
  const [nomineeSearch, setNomineeSearch] = useState('');
  const [nomineeTypeFilter, setNomineeTypeFilter] = useState<'all' | 'current' | 'alumni'>('all');
  const [savingSelection, setSavingSelection] = useState(false);

  // Edit Nomination Glorification Text Modal
  const [editingTextNomination, setEditingTextNomination] = useState<any>(null);
  const [editTextDraft, setEditTextDraft] = useState('');
  const [savingEditText, setSavingEditText] = useState(false);

  // All-Devotees Glories Tab
  const [glorySearch, setGlorySearch] = useState('');
  const [gloryFilter, setGloryFilter] = useState<'all' | 'pending' | 'written'>('all');
  const [gloryTypeFilter, setGloryTypeFilter] = useState<'all' | 'current' | 'alumni'>('current');
  const [editingGloryDevotee, setEditingGloryDevotee] = useState<any>(null);
  const [gloryDraft, setGloryDraft] = useState('');
  const [gloryPreviewMode, setGloryPreviewMode] = useState(false);
  const [savingGlory, setSavingGlory] = useState(false);
  const [expandedGloryIds, setExpandedGloryIds] = useState<Record<string, boolean>>({});
  const [confirmRemoveNomination, setConfirmRemoveNomination] = useState<any>(null);

  // Video Upload Progress per nomination ID
  const [uploadingVideoForId, setUploadingVideoForId] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [previewVideoNomination, setPreviewVideoNomination] = useState<any>(null);

  const loadFestivals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/awards-festival/festivals');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load festivals');
      const list = data.festivals || [];
      setFestivals(list);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadFestivalDetail = useCallback(
    async (fId: string, centerName?: string) => {
      setDetailLoading(true);
      try {
        const qs = centerName ? `?centerName=${encodeURIComponent(centerName)}` : '';
        const res = await fetch(`/api/awards-festival/festivals/${fId}${qs}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load festival details');
        setDetail(data);
        if (data.pmWorkspace?.activeCenter) {
          setSelectedCenterName(data.pmWorkspace.activeCenter);
          setViewMode('center');
        } else {
          setViewMode('live');
        }
      } catch (err: any) {
        toast.error(err.message);
      } finally {
        setDetailLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!authLoading && userData) {
      loadFestivals();
    }
  }, [authLoading, userData, loadFestivals]);

  useEffect(() => {
    if (selectedFestivalId) {
      loadFestivalDetail(selectedFestivalId);
    }
  }, [selectedFestivalId, loadFestivalDetail]);

  const submitNomination = async (
    nominee: any,
    videoData?: { fileId: string; webViewLink: string; fileName: string } | null,
    glorificationText?: string
  ) => {
    if (!selectedFestivalId || !selectingAward || !detail?.pmWorkspace?.activeCenter) return;
    setSavingSelection(true);
    try {
      const res = await fetch(`/api/awards-festival/festivals/${selectedFestivalId}/nominations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          centerName: detail.pmWorkspace.activeCenter,
          awardId: selectingAward.id,
          nomineeUserId: nominee.id,
          videoUrl: videoData?.webViewLink || null,
          videoDriveFileId: videoData?.fileId || null,
          videoFileName: videoData?.fileName || null,
          glorificationText: glorificationText?.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to select devotee');
      toast.success(
        `${nominee.initiated_name || nominee.name} selected for ${selectingAward.name}`
      );
      setSelectingAward(null);
      setPendingNominee(null);
      setPendingVideoData(null);
      setPendingGlorificationText('');
      setShowTextPreview(false);
      setNomineeSearch('');
      await loadFestivalDetail(selectedFestivalId, detail.pmWorkspace.activeCenter);
      await loadFestivals();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingSelection(false);
    }
  };

  const handleSelectNominee = async (nominee: any) => {
    const needsVideo = Boolean(detail?.festival?.require_glorification_video);
    const needsText = Boolean(detail?.festival?.require_glorification_text);
    if (needsVideo || needsText) {
      setPendingNominee(nominee);
      setPendingVideoData(null);
      setPendingVideoPct(null);
      setPendingGlorificationText('');
      setShowTextPreview(false);
      return;
    }
    await submitNomination(nominee, null, '');
  };

  const handleUploadPendingVideo = async (file: File) => {
    if (!selectedFestivalId || !detail?.festival || !pendingNominee || !selectingAward || !detail?.pmWorkspace?.activeCenter) {
      return;
    }
    try {
      setPendingVideoPct(1);
      const uploaded = await uploadFileToAwardsDrive({
        file,
        kind: 'video',
        festivalId: selectedFestivalId,
        festivalName: detail.festival.name,
        centerName: detail.pmWorkspace.activeCenter,
        devoteeName: pendingNominee.initiated_name || pendingNominee.name,
        awardName: selectingAward.name,
        onProgress: setPendingVideoPct,
      });
      setPendingVideoData({
        fileId: uploaded.fileId,
        webViewLink: uploaded.webViewLink,
        fileName: uploaded.fileName,
      });
      toast.success('Video uploaded! Click Confirm & Submit below.');
    } catch (err: any) {
      toast.error(err.message || 'Video upload failed');
    } finally {
      setPendingVideoPct(null);
    }
  };

  const handleSaveEditNominationText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFestivalId || !editingTextNomination) return;
    setSavingEditText(true);
    try {
      const res = await fetch(`/api/awards-festival/festivals/${selectedFestivalId}/nominations`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nominationId: editingTextNomination.id,
          glorificationText: editTextDraft.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update text');
      toast.success('Glorification text updated');
      setEditingTextNomination(null);
      await loadFestivalDetail(selectedFestivalId, detail?.pmWorkspace?.activeCenter);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingEditText(false);
    }
  };

  const handleSaveGlory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFestivalId || !editingGloryDevotee || !detail?.pmWorkspace?.activeCenter) return;
    if (!gloryDraft.trim()) {
      toast.error('Please write some glories for this devotee');
      return;
    }
    setSavingGlory(true);
    try {
      const res = await fetch(`/api/awards-festival/festivals/${selectedFestivalId}/glories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          centerName: detail.pmWorkspace.activeCenter,
          devoteeUserId: editingGloryDevotee.id,
          gloryText: gloryDraft.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save glory');
      toast.success(`Saved glories for ${editingGloryDevotee.initiated_name || editingGloryDevotee.name}`);
      setEditingGloryDevotee(null);
      await loadFestivalDetail(selectedFestivalId, detail.pmWorkspace.activeCenter);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingGlory(false);
    }
  };

  const executeRemoveNomination = async (nominationId: string) => {
    if (!selectedFestivalId) return;
    try {
      const res = await fetch(
        `/api/awards-festival/festivals/${selectedFestivalId}/nominations?nominationId=${nominationId}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to remove selection');
      toast.success('Selection removed');
      await loadFestivalDetail(selectedFestivalId, detail?.pmWorkspace?.activeCenter);
      await loadFestivals();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleUploadVideo = async (nomination: any, file: File) => {
    if (!selectedFestivalId || !detail?.festival) return;
    try {
      setUploadingVideoForId(nomination.id);
      setUploadPct(1);

      const uploaded = await uploadFileToAwardsDrive({
        file,
        kind: 'video',
        festivalId: selectedFestivalId,
        festivalName: detail.festival.name,
        centerName: nomination.center_name,
        devoteeName: nomination.nominee_initiated_name || nomination.nominee_name,
        awardName: nomination.award_name,
        onProgress: setUploadPct,
      });

      const saveRes = await fetch(
        `/api/awards-festival/festivals/${selectedFestivalId}/nominations`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nominationId: nomination.id,
            videoUrl: uploaded.webViewLink,
            videoDriveFileId: uploaded.fileId,
            videoFileName: uploaded.fileName,
          }),
        }
      );
      const saveData = await saveRes.json();
      if (!saveRes.ok) throw new Error(saveData.error || 'Failed to save video details');

      toast.success('Glorification video uploaded to Drive!');
      await loadFestivalDetail(selectedFestivalId, detail?.pmWorkspace?.activeCenter);
      await loadFestivals();
    } catch (err: any) {
      toast.error(err.message || 'Video upload failed');
    } finally {
      setUploadingVideoForId(null);
      setUploadPct(0);
    }
  };

  const pmWorkspace = detail?.pmWorkspace;
  const activeFestival = detail?.festival;
  const awards = detail?.awards || [];
  const centerNominations = pmWorkspace?.nominations || [];
  const quotaReached =
    pmWorkspace && centerNominations.length >= Number(pmWorkspace.allowedQuota || 0);

  const filteredNominees = useMemo(() => {
    const pool = pmWorkspace?.nominees || [];
    return pool.filter((u: any) => {
      if (nomineeTypeFilter !== 'all' && u.nominee_type !== nomineeTypeFilter) return false;
      if (nomineeSearch.trim()) {
        const q = nomineeSearch.trim().toLowerCase();
        const match =
          u.name?.toLowerCase().includes(q) ||
          u.initiated_name?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.ashram?.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [pmWorkspace, nomineeTypeFilter, nomineeSearch]);

  if (authLoading || loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-4 sm:space-y-6 pb-24 lg:pb-8">
      <div>
        {selectedFestivalId && (
          <button
            type="button"
            onClick={() => {
              setSelectedFestivalId(null);
              setDetail(null);
            }}
            className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-amber-600 hover:text-amber-500 mb-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to All Festivals
          </button>
        )}
        <h1 className="text-xl sm:text-3xl font-black flex items-center gap-2.5 sm:gap-3">
          <span className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-500 shrink-0">
            <Trophy className="w-5 h-5 sm:w-6 sm:h-6" />
          </span>
          <span className="truncate">{selectedFestivalId && activeFestival ? activeFestival.name : 'Awards Festival'}</span>
        </h1>
        {!selectedFestivalId && (
          <p className="text-xs sm:text-sm opacity-70 mt-1">
            Select a festival card below to view awards, select devotees, or monitor live progress.
          </p>
        )}
      </div>

      {!selectedFestivalId ? (
        festivals.length === 0 ? (
        <div className="t-card rounded-2xl p-12 text-center border border-black/10 dark:border-white/10">
          <Trophy className="w-12 h-12 mx-auto mb-3 text-amber-500 opacity-60" />
          <h2 className="text-xl font-bold">No Awards Festivals Available</h2>
          <p className="text-sm opacity-65 mt-1">
            There are currently no active Awards Festivals assigned to your center or viewer account.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {festivals.map((f) => {
            const stat = f.centerStats?.[0];
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFestivalId(f.id)}
                className="text-left t-card rounded-2xl border border-black/10 dark:border-white/10 hover:border-amber-500/60 hover:shadow-xl overflow-hidden transition-all flex flex-col"
              >
                <div className={`relative w-full bg-gradient-to-br from-amber-500/20 to-slate-900 ${f.cover_photo_url ? '' : 'h-44'}`}>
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
                  {f.canViewLive && !f.canManageCenter && (
                    <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-sky-500 text-white text-[10px] font-black uppercase">
                      Viewer Access
                    </span>
                  )}
                </div>
                <div className="p-4 w-full space-y-2">
                  <h3 className="font-black text-lg leading-tight">{f.name}</h3>
                  {(f.start_date || f.end_date) && (() => {
                    const s = f.start_date ? String(f.start_date).split('T')[0] : '';
                    const e = f.end_date ? String(f.end_date).split('T')[0] : '';
                    const label = s && e && s !== e ? `${s} — ${e}` : (s || e);
                    return (
                      <p className="text-xs opacity-65 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {label}
                      </p>
                    );
                  })()}
                  {stat && (
                    <div className="pt-2 flex flex-wrap gap-2 text-xs">
                      <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-500 font-bold">
                        {stat.selectedCount} / {stat.allowedQuota} Awards Selected
                      </span>
                      {f.require_glorification_video && (
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-400 font-bold">
                          {stat.videosCount} / {stat.selectedCount} Videos
                        </span>
                      )}
                    </div>
                  )}
                  <p className="text-xs font-black text-amber-600 pt-2">
                    Open Festival →
                  </p>
                </div>
              </button>
            );
          })}
        </div>
        )
      ) : (
        <>
          {/* Selected Festival Workspace */}
          {detailLoading || !activeFestival ? (
            <div className="t-card rounded-2xl p-12 flex justify-center border border-black/10 dark:border-white/10">
              <Loader2 className="w-7 h-7 animate-spin text-amber-500" />
            </div>
          ) : (
            <div className="t-card rounded-2xl border border-black/10 dark:border-white/10 p-3 sm:p-6 space-y-4 sm:space-y-5">
              {/* Top Controls Bar: Clean 2x2 Mobile / Inline Desktop Tabs + High-Contrast Quota & Center Bar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-3 border-b border-black/10 dark:border-white/10">
                <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 w-full lg:w-auto">
                  {pmWorkspace && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('center');
                          setPmTab('catalog');
                        }}
                        className={`px-2 py-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1 whitespace-nowrap ${
                          viewMode === 'center' && pmTab === 'catalog'
                            ? 'bg-amber-500 text-slate-950 shadow-sm'
                            : 'text-slate-700 hover:text-slate-950'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>Awards ({awards.length})</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('center');
                          setPmTab('selected');
                        }}
                        className={`px-2 py-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1 whitespace-nowrap ${
                          viewMode === 'center' && pmTab === 'selected'
                            ? 'bg-amber-500 text-slate-950 shadow-sm'
                            : 'text-slate-700 hover:text-slate-950'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Selected ({centerNominations.length})</span>
                        {activeFestival.require_glorification_video &&
                          centerNominations.some((n: any) => !n.video_drive_file_id) && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-black">
                              {centerNominations.filter((n: any) => !n.video_drive_file_id).length}
                            </span>
                          )}
                      </button>

                      {activeFestival.enable_all_devotee_glories !== false && (
                        <button
                          type="button"
                          onClick={() => {
                            setViewMode('center');
                            setPmTab('glories');
                          }}
                          className={`px-2 py-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1 whitespace-nowrap ${
                            viewMode === 'center' && pmTab === 'glories'
                              ? 'bg-amber-500 text-slate-950 shadow-sm'
                              : 'text-slate-700 hover:text-slate-950'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5 shrink-0" />
                          <span>Glories ({pmWorkspace.glories?.length || 0})</span>
                        </button>
                      )}

                      {activeFestival.description && (
                        <button
                          type="button"
                          onClick={() => {
                            setViewMode('center');
                            setPmTab('guidelines');
                          }}
                          className={`px-2 py-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1 whitespace-nowrap ${
                            viewMode === 'center' && pmTab === 'guidelines'
                              ? 'bg-amber-500 text-slate-950 shadow-sm'
                              : 'text-slate-700 hover:text-slate-950'
                          }`}
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0" />
                          <span>Rules</span>
                        </button>
                      )}
                    </>
                  )}

                  {pmWorkspace && (detail.mode === 'pm_and_viewer' || detail.mode === 'superadmin') && (
                    <button
                      type="button"
                      onClick={() => setViewMode('live')}
                      className={`px-2 py-2 sm:px-4 rounded-lg text-[11px] sm:text-sm font-bold transition flex items-center justify-center gap-1 whitespace-nowrap ${
                        viewMode === 'live'
                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                          : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>Live</span>
                    </button>
                  )}
                </div>

                {pmWorkspace && viewMode === 'center' && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 shadow-2xs w-full lg:w-auto">
                    <div className="flex items-center justify-between sm:justify-start gap-2 text-xs font-bold text-slate-800">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 whitespace-nowrap">
                        <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        {pmWorkspace.inmateCount} Inmates
                      </span>
                      <span className="text-slate-300 hidden sm:inline">|</span>
                      <span className="px-2.5 py-0.5 rounded-md bg-slate-900 text-amber-400 font-black text-[11px] whitespace-nowrap">
                        {centerNominations.length} / {pmWorkspace.allowedQuota} Selected
                      </span>
                    </div>

                    {pmWorkspace?.managedEligibleCenters?.length > 1 && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg bg-slate-100 border border-slate-200 w-full sm:w-auto">
                        <Building2 className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <select
                          value={selectedCenterName}
                          onChange={(e) => {
                            setSelectedCenterName(e.target.value);
                            loadFestivalDetail(activeFestival.id, e.target.value);
                          }}
                          aria-label="Switch Center"
                          className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none cursor-pointer w-full"
                        >
                          {pmWorkspace.managedEligibleCenters.map((c: any) => (
                            <option key={c.id} value={c.name} className="text-slate-900 bg-white">
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {viewMode === 'live' && detail.centerStatuses ? (
                <AwardsFestivalLiveMonitor
                  festival={activeFestival}
                  centerStatuses={detail.centerStatuses || []}
                  nominations={detail.nominations || []}
                  devoteeGlories={detail.devoteeGlories || []}
                />
              ) : pmWorkspace ? (
                <div className="space-y-4">

                  {/* Custom Video Upload Instructions Banner (compact) */}
                  {activeFestival.require_glorification_video && pmTab === 'selected' && (
                    <div className="rounded-2xl p-4 bg-indigo-500/10 border border-indigo-500/25 flex items-start gap-3">
                      <Info className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-bold text-sm text-indigo-600 dark:text-indigo-300">
                          Short Glorification Video Guidelines
                        </p>
                        {activeFestival.video_upload_rules ? (
                          <FormattedText
                            text={activeFestival.video_upload_rules}
                            className="text-xs sm:text-sm text-slate-700"
                          />
                        ) : (
                          <p className="text-xs opacity-75">
                            Please upload a short glorification video for each selected devotee below.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {pmTab === 'guidelines' ? (
                    <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-6 space-y-4 shadow-2xs">
                      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="p-2 rounded-xl bg-amber-100 text-amber-700">
                            <FileText className="w-4 h-4" />
                          </span>
                          <div>
                            <h3 className="font-black text-base sm:text-lg text-slate-900">
                              Festival Details & Guidelines
                            </h3>
                            {(activeFestival.start_date || activeFestival.end_date) && (() => {
                              const s = activeFestival.start_date ? String(activeFestival.start_date).split('T')[0] : '';
                              const e = activeFestival.end_date ? String(activeFestival.end_date).split('T')[0] : '';
                              const label = s && e && s !== e ? `${s} — ${e}` : (s || e);
                              return <p className="text-xs text-slate-500">{label}</p>;
                            })()}
                          </div>
                        </div>
                      </div>

                      <FormattedText
                        text={activeFestival.description}
                        className="text-xs sm:text-sm text-slate-700"
                      />

                      <div className="pt-3 border-t border-slate-100 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setPmTab('catalog')}
                          className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm shadow-sm transition"
                        >
                          Browse & Select Awards →
                        </button>
                      </div>
                    </div>
                  ) : pmTab === 'selected' ? (
                  /* Selected Awardees & Video Uploads Section */
                  <div className="space-y-3 sm:space-y-4">
                    {centerNominations.length > 0 && (
                      <div className="grid grid-cols-3 gap-2 sm:gap-3">
                        <div className="rounded-xl bg-white border border-slate-200 p-2.5 sm:p-3 shadow-2xs">
                          <p className="text-[9px] sm:text-xs font-bold uppercase text-slate-500">Selected</p>
                          <p className="text-sm sm:text-xl font-black text-slate-900 mt-0.5">
                            {centerNominations.length} <span className="text-[11px] sm:text-xs font-semibold text-slate-400">/ {pmWorkspace.allowedQuota}</span>
                          </p>
                        </div>
                        <div className="rounded-xl bg-white border border-slate-200 p-2.5 sm:p-3 shadow-2xs">
                          <p className="text-[9px] sm:text-xs font-bold uppercase text-slate-500">Gift Value</p>
                          <p className="text-sm sm:text-xl font-black text-amber-600 mt-0.5">
                            ₹{centerNominations.reduce((s: number, n: any) => s + Number(n.award_amount || 0), 0).toLocaleString('en-IN')}
                          </p>
                        </div>
                        <div className="rounded-xl bg-white border border-slate-200 p-2.5 sm:p-3 shadow-2xs">
                          <p className="text-[9px] sm:text-xs font-bold uppercase text-slate-500">Videos</p>
                          <p className="text-sm sm:text-xl font-black text-emerald-600 mt-0.5">
                            {centerNominations.filter((n: any) => n.video_drive_file_id).length} <span className="text-[11px] sm:text-xs font-semibold text-slate-400">/ {centerNominations.length}</span>
                          </p>
                        </div>
                      </div>
                    )}

                    {centerNominations.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-black/15 dark:border-white/15 p-10 text-center space-y-3 bg-white/60">
                        <p className="text-sm text-slate-600">
                          No devotees selected yet. Open the Awards Catalog to select devotees.
                        </p>
                        <button
                          type="button"
                          onClick={() => setPmTab('catalog')}
                          className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs"
                        >
                          Browse Awards Catalog
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                        {centerNominations.map((nom: any) => {
                          const isUploading = uploadingVideoForId === nom.id;
                          return (
                            <div
                              key={nom.id}
                              className="rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-sm hover:shadow-md transition overflow-hidden flex flex-col justify-between"
                            >
                              <div className="p-3 sm:p-4 space-y-2.5">
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                                    {nom.nominee_profile_image ? (
                                      <DrivePhoto
                                        url={nom.nominee_profile_image}
                                        alt={nom.nominee_name}
                                        size={160}
                                        className="w-10 h-10 sm:w-11 sm:h-11 rounded-full object-cover border border-amber-200 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center font-black shrink-0 text-sm">
                                        {(nom.nominee_name || 'D')[0]}
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <p className="font-black text-sm sm:text-base text-slate-900 truncate">
                                        {nom.nominee_initiated_name || nom.nominee_name}
                                      </p>
                                      <span
                                        className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                          nom.nominee_type === 'alumni'
                                            ? 'bg-purple-100 text-purple-700'
                                            : 'bg-sky-100 text-sky-700'
                                        }`}
                                      >
                                        {nom.nominee_type}
                                      </span>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveNomination(nom)}
                                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 transition shrink-0"
                                    title="Remove selection"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>

                                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-50/90 border border-amber-200/80">
                                  <span className="inline-flex items-center gap-1.5 text-amber-900 text-xs font-bold truncate">
                                    <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                    <span className="truncate">{nom.award_name}</span>
                                  </span>
                                  <span className="shrink-0 text-xs font-black text-emerald-700">
                                    ₹{Number(nom.award_amount || 0).toLocaleString('en-IN')}
                                  </span>
                                </div>

                                {(nom.glorification_text || activeFestival.require_glorification_text) && (
                                  <div className="rounded-xl bg-indigo-50/60 border border-indigo-200/70 p-2.5 space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[10px] font-black uppercase text-indigo-700">
                                        Glorification Note
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingTextNomination(nom);
                                          setEditTextDraft(nom.glorification_text || '');
                                        }}
                                        className="text-[11px] font-bold text-indigo-600 hover:underline"
                                      >
                                        {nom.glorification_text ? 'Edit Text' : '+ Add Text'}
                                      </button>
                                    </div>
                                    {nom.glorification_text ? (
                                      <FormattedText
                                        text={nom.glorification_text}
                                        className="text-xs text-slate-700"
                                      />
                                    ) : (
                                      <p className="text-[11px] text-amber-600 font-semibold">
                                        Text pending
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>

                              {activeFestival.require_glorification_video && (
                                <div className="px-3 sm:px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                                  {nom.video_drive_file_id ? (
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setPreviewVideoNomination(nom)}
                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs transition"
                                      >
                                        <Play className="w-3 h-3" /> Watch
                                      </button>
                                      {nom.video_url && (
                                        <a
                                          href={nom.video_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition"
                                          title="Open in Google Drive"
                                        >
                                          <ExternalLink className="w-3.5 h-3.5" />
                                        </a>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600">
                                      <Clock className="w-3.5 h-3.5" /> Pending
                                    </span>
                                  )}

                                  <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold shadow-2xs transition shrink-0">
                                    {isUploading ? (
                                      <>
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        {uploadPct}%
                                      </>
                                    ) : (
                                      <>
                                        <Upload className="w-3 h-3" />
                                        {nom.video_drive_file_id ? 'Replace Video' : 'Upload Video'}
                                      </>
                                    )}
                                    <input
                                      type="file"
                                      accept="video/*"
                                      disabled={isUploading}
                                      className="hidden"
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) handleUploadVideo(nom, f);
                                      }}
                                    />
                                  </label>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  ) : pmTab === 'glories' ? (
                  /* All-Devotees Glories Tab */
                  (() => {
                    const gloriesMap = new Map<string, any>();
                    (pmWorkspace.glories || []).forEach((g: any) => {
                      gloriesMap.set(String(g.devotee_user_id), g);
                    });
                    const awardGloryByUserId = new Map<
                      string,
                      { awardName: string; hasVideo: boolean; hasText: boolean }
                    >();
                    (pmWorkspace.nominations || []).forEach((n: any) => {
                      const hasVideo = Boolean(n.video_drive_file_id);
                      const hasText = Boolean(n.glorification_text?.trim());
                      if ((hasVideo || hasText) && n.nominee_user_id) {
                        const uid = String(n.nominee_user_id);
                        const prev = awardGloryByUserId.get(uid);
                        awardGloryByUserId.set(uid, {
                          awardName: prev?.awardName || n.award_name || 'Award',
                          hasVideo: Boolean(prev?.hasVideo || hasVideo),
                          hasText: Boolean(prev?.hasText || hasText),
                        });
                      }
                    });
                    const hasAnyGlory = (uid: string) =>
                      gloriesMap.has(String(uid)) || awardGloryByUserId.has(String(uid));

                    const allDevotees = pmWorkspace.nominees || [];
                    const currentDevotees = allDevotees.filter((d: any) => d.nominee_type === 'current');
                    const alumniDevotees = allDevotees.filter((d: any) => d.nominee_type === 'alumni');
                    const currentWrittenCount = currentDevotees.filter((d: any) => hasAnyGlory(d.id)).length;
                    const alumniWrittenCount = alumniDevotees.filter((d: any) => hasAnyGlory(d.id)).length;

                    const filtered = allDevotees
                      .filter((d: any) => {
                        if (gloryTypeFilter !== 'all' && d.nominee_type !== gloryTypeFilter) return false;
                        const hasGlory = hasAnyGlory(d.id);
                        if (gloryFilter === 'written' && !hasGlory) return false;
                        if (gloryFilter === 'pending' && hasGlory) return false;
                        if (glorySearch.trim()) {
                          const q = glorySearch.trim().toLowerCase();
                          const match =
                            d.name?.toLowerCase().includes(q) ||
                            d.initiated_name?.toLowerCase().includes(q) ||
                            d.ashram?.toLowerCase().includes(q);
                          if (!match) return false;
                        }
                        return true;
                      })
                      .sort((a: any, b: any) => {
                        if (a.nominee_type === b.nominee_type) return 0;
                        return a.nominee_type === 'current' ? -1 : 1;
                      });

                    return (
                      <div className="space-y-2.5 sm:space-y-3">
                        <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 space-y-2.5 shadow-2xs">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-black text-xs sm:text-sm text-slate-900">
                              Devotee Glories ({currentWrittenCount}/{currentDevotees.length})
                            </h3>
                            <div className="flex items-center gap-1 shrink-0">
                              {(['all', 'pending', 'written'] as const).map((fKey) => (
                                <button
                                  key={fKey}
                                  type="button"
                                  onClick={() => setGloryFilter(fKey)}
                                  className={`px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-bold capitalize transition ${
                                    gloryFilter === fKey
                                      ? 'bg-slate-900 text-amber-400'
                                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                  }`}
                                >
                                  {fKey}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Current vs Alumni Switcher */}
                          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
                            <button
                              type="button"
                              onClick={() => setGloryTypeFilter('current')}
                              className={`py-1.5 px-1 rounded-lg text-[10px] sm:text-xs font-bold whitespace-nowrap transition ${
                                gloryTypeFilter === 'current'
                                  ? 'bg-white text-sky-700 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Current ({currentWrittenCount}/{currentDevotees.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setGloryTypeFilter('alumni')}
                              className={`py-1.5 px-1 rounded-lg text-[10px] sm:text-xs font-bold whitespace-nowrap transition ${
                                gloryTypeFilter === 'alumni'
                                  ? 'bg-white text-purple-700 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Alumni ({alumniWrittenCount}/{alumniDevotees.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setGloryTypeFilter('all')}
                              className={`py-1.5 px-1 rounded-lg text-[10px] sm:text-xs font-bold whitespace-nowrap transition ${
                                gloryTypeFilter === 'all'
                                  ? 'bg-white text-slate-900 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              All ({allDevotees.length})
                            </button>
                          </div>
                        </div>

                        <div className="relative">
                          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={glorySearch}
                            onChange={(e) => setGlorySearch(e.target.value)}
                            placeholder="Search devotee by name or ashram..."
                            className="w-full pl-9 pr-3 py-2 rounded-xl text-xs sm:text-sm bg-white text-slate-900 placeholder:text-slate-400 border border-slate-200"
                          />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
                          {filtered.map((d: any) => {
                            const existingGlory = gloriesMap.get(String(d.id));
                            const awardGlory = awardGloryByUserId.get(String(d.id));
                            return (
                              <div
                                key={d.id}
                                className="rounded-xl sm:rounded-2xl bg-white border border-slate-200 p-3 shadow-2xs space-y-2 flex flex-col justify-between"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    {d.profile_image ? (
                                      <DrivePhoto
                                        url={d.profile_image}
                                        alt={d.name}
                                        size={120}
                                        className="w-9 h-9 rounded-full object-cover border border-amber-200 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0">
                                        {(d.name || 'D')[0]}
                                      </div>
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <p className="font-bold text-xs sm:text-sm text-slate-900 leading-snug">
                                        {d.initiated_name || d.name}
                                      </p>
                                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                                            d.nominee_type === 'alumni'
                                              ? 'bg-purple-100 text-purple-700'
                                              : 'bg-sky-100 text-sky-700'
                                          }`}
                                        >
                                          {d.nominee_type}
                                        </span>
                                        {awardGlory && (
                                          <span
                                            title={`Glorified via ${awardGlory.awardName} (${
                                              awardGlory.hasVideo && awardGlory.hasText
                                                ? 'Video + Text'
                                                : awardGlory.hasVideo
                                                  ? 'Video'
                                                  : 'Text'
                                            })`}
                                            className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-700 shrink-0"
                                          >
                                            Award Glory ✓
                                          </span>
                                        )}
                                        {d.ashram && (
                                          <span className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                                            {d.ashram}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {existingGlory && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedGloryIds((prev) => ({
                                            ...prev,
                                            [d.id]: !prev[d.id],
                                          }))
                                        }
                                        className="px-2 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition"
                                      >
                                        {expandedGloryIds[d.id] ? 'Hide ▴' : 'View ▾'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingGloryDevotee(d);
                                        setGloryDraft(existingGlory?.glory_text || '');
                                        setGloryPreviewMode(false);
                                      }}
                                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition ${
                                        existingGlory
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                          : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                                      }`}
                                    >
                                      {existingGlory ? 'Edit' : '+ Write'}
                                    </button>
                                  </div>
                                </div>

                                {existingGlory && expandedGloryIds[d.id] && (
                                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                                    <FormattedText
                                      text={existingGlory.glory_text}
                                      className="text-xs text-slate-700"
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()
                  ) : (
                  /* Available Awards Catalog (Default Home View) */
                  (() => {
                    const selectedAwardIds = new Set(centerNominations.map((n: any) => n.award_id));
                    const selectedAwardsCount = awards.filter((a: any) => selectedAwardIds.has(a.id)).length;
                    const unselectedAwardsCount = awards.length - selectedAwardsCount;
                    const filteredAwards = awards.filter((award: any) => {
                      const isSel = selectedAwardIds.has(award.id);
                      if (catalogFilter === 'selected' && !isSel) return false;
                      if (catalogFilter === 'unselected' && isSel) return false;
                      if (catalogSearch.trim()) {
                        const q = catalogSearch.trim().toLowerCase();
                        const match =
                          award.name?.toLowerCase().includes(q) ||
                          award.short_description?.toLowerCase().includes(q) ||
                          award.qualification_criteria?.toLowerCase().includes(q);
                        if (!match) return false;
                      }
                      return true;
                    });

                    return (
                  <div className="space-y-3">
                    {awards.length > 0 && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white/80 border border-slate-200 rounded-2xl p-2 sm:p-2.5 shadow-2xs">
                        <div className="flex items-center gap-1 p-0.5 rounded-xl bg-slate-100 border border-slate-200 overflow-x-auto">
                          {(
                            [
                              { key: 'all', label: `All (${awards.length})` },
                              { key: 'selected', label: `Selected (${selectedAwardsCount})` },
                              { key: 'unselected', label: `Available (${unselectedAwardsCount})` },
                            ] as const
                          ).map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => setCatalogFilter(item.key)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap transition ${
                                catalogFilter === item.key
                                  ? 'bg-slate-900 text-amber-400 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                        <div className="relative sm:w-56">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={catalogSearch}
                            onChange={(e) => setCatalogSearch(e.target.value)}
                            placeholder="Search award..."
                            className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                          />
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
                      {filteredAwards.map((award: any, idx: number) => {
                        const assignedNominations = centerNominations.filter(
                          (n: any) => n.award_id === award.id
                        );
                        const assignedCount = assignedNominations.length;
                        const awardLocked =
                          !activeFestival.allow_multiple_users_per_award && assignedCount > 0;
                        const theme = AWARD_CARD_THEMES[idx % AWARD_CARD_THEMES.length];
                        const firstWinner = assignedNominations[0];
                        const firstWinnerName =
                          firstWinner?.nominee_initiated_name || firstWinner?.nominee_name || '';

                        return (
                          <button
                            key={award.id}
                            type="button"
                            onClick={() => setInspectingAward(award)}
                            className={`text-left rounded-xl sm:rounded-2xl p-[3px] transition duration-300 hover:-translate-y-0.5 hover:shadow-xl group ${theme.border}`}
                          >
                            <div className="rounded-[10px] sm:rounded-[13px] bg-white overflow-hidden flex flex-col h-full w-full">
                            <div className={`p-2 sm:p-2.5 ${theme.mat}`}>
                              <div
                                className={`relative w-full flex items-center justify-center overflow-hidden rounded-lg sm:rounded-xl ring-1 ring-black/10 shadow-xs bg-slate-950/5 ${
                                  award.photo_url
                                    ? award.image_aspect === '9:16'
                                      ? 'aspect-[9/16]'
                                      : 'aspect-video'
                                    : 'h-36 sm:h-44'
                                }`}
                              >
                                {award.photo_url ? (
                                  <DrivePhoto
                                    url={award.photo_url}
                                    driveId={award.photo_drive_id}
                                    alt={award.name}
                                    size={1200}
                                    className="w-full h-full object-contain block group-hover:scale-[1.02] transition-transform duration-300"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center opacity-40">
                                    <ImageIcon className="w-8 h-8 sm:w-10 sm:h-10" />
                                  </div>
                                )}
                                {assignedCount > 0 && (
                                  <span className="absolute top-2 right-2 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full bg-emerald-500 text-white font-bold text-[9px] sm:text-[10px] uppercase shadow">
                                    {assignedCount} Selected
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="px-2.5 pb-2.5 pt-1 sm:px-3.5 sm:pb-3.5 sm:pt-1.5 w-full flex flex-col gap-1 bg-white">
                              <h4 className="font-black text-xs sm:text-sm text-slate-900 leading-snug">
                                {award.name}
                              </h4>
                              {firstWinnerName && (
                                <p className="text-[10px] sm:text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-1.5 py-0.5 truncate">
                                  ✓ {firstWinnerName}
                                  {assignedCount > 1 ? ` +${assignedCount - 1}` : ''}
                                </p>
                              )}
                              <p className="text-[10px] sm:text-xs font-bold text-blue-600 group-hover:text-blue-700">
                                {awardLocked
                                  ? 'View details • Selected'
                                  : quotaReached
                                  ? 'View details'
                                  : 'Tap to view & select →'}
                              </p>
                            </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                    );
                  })()
                  )}
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      {/* Award Detail & Big Poster Modal */}
      {inspectingAward && (() => {
        const assignedNominations = centerNominations.filter(
          (n: any) => n.award_id === inspectingAward.id
        );
        const assignedCount = assignedNominations.length;
        const awardLocked =
          !activeFestival?.allow_multiple_users_per_award && assignedCount > 0;
        const disabled = quotaReached || awardLocked;

        return (
          <div
            className="fixed inset-0 z-[95] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
            onClick={() => setInspectingAward(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white text-slate-900 rounded-3xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="px-5 py-3.5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between shrink-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase text-amber-400">
                    Gift Budget: ₹{Number(inspectingAward.amount || 0).toLocaleString('en-IN')}
                  </p>
                  <h3 className="text-base sm:text-lg font-black truncate">{inspectingAward.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectingAward(null)}
                  className="p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                {/* Left: Clickable Poster */}
                <div className="space-y-2">
                  {inspectingAward.photo_url ? (
                    <button
                      type="button"
                      onClick={() => setFullscreenPosterAward(inspectingAward)}
                      className="w-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 block relative group"
                      title="Click to view full screen"
                    >
                      <DrivePhoto
                        url={inspectingAward.photo_url}
                        driveId={inspectingAward.photo_drive_id}
                        alt={inspectingAward.name}
                        size={1600}
                        className="w-full h-auto max-h-[65vh] object-contain mx-auto block"
                      />
                      <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/75 text-white text-[10px] font-bold">
                        Tap for Full Screen
                      </span>
                    </button>
                  ) : (
                    <div className="h-56 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400">
                      <ImageIcon className="w-12 h-12" />
                    </div>
                  )}
                </div>

                {/* Right: Qualification, Description, Selected & Action */}
                <div className="space-y-4">
                  {inspectingAward.qualification_criteria && (
                    <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4">
                      <span className="font-black text-amber-700 uppercase text-[11px] tracking-wider block mb-1">
                        Qualification
                      </span>
                      <FormattedText
                        text={inspectingAward.qualification_criteria}
                        className="text-sm text-slate-800"
                      />
                    </div>
                  )}

                  {inspectingAward.short_description && (
                    <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
                      <span className="font-black text-slate-600 uppercase text-[11px] tracking-wider block mb-1">
                        Description
                      </span>
                      <FormattedText
                        text={inspectingAward.short_description}
                        className="text-sm text-slate-700"
                      />
                    </div>
                  )}

                  {assignedNominations.length > 0 && (
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-2">
                      <span className="font-black text-emerald-700 uppercase text-[11px] tracking-wider block">
                        Selected for This Award ({assignedNominations.length})
                      </span>
                      {assignedNominations.map((n: any) => (
                        <div key={n.id} className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>{n.nominee_initiated_name || n.nominee_name}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      const target = inspectingAward;
                      setInspectingAward(null);
                      setSelectingAward(target);
                      setNomineeSearch('');
                      setNomineeTypeFilter('all');
                    }}
                    className="w-full py-3 px-4 rounded-xl font-black text-sm uppercase tracking-wider transition disabled:opacity-45 disabled:cursor-not-allowed bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm"
                  >
                    {awardLocked
                      ? 'Already Selected for Your Center'
                      : quotaReached
                      ? 'Center Quota Full'
                      : 'Select Devotee for This Award'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Fullscreen Poster Lightbox */}
      {fullscreenPosterAward && (
        <div
          className="fixed inset-0 z-[110] bg-black/90 backdrop-blur-sm flex items-center justify-center p-2 sm:p-6"
          onClick={() => setFullscreenPosterAward(null)}
        >
          <button
            type="button"
            onClick={() => setFullscreenPosterAward(null)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white"
          >
            <X className="w-6 h-6" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl max-h-[92vh] w-full flex items-center justify-center"
          >
            <DrivePhoto
              url={fullscreenPosterAward.photo_url}
              driveId={fullscreenPosterAward.photo_drive_id}
              alt={fullscreenPosterAward.name}
              size={1600}
              className="max-h-[90vh] max-w-full w-auto h-auto object-contain rounded-xl shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* Select Devotee (+ Inline Glorification) Modal */}
      {selectingAward && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white text-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 sm:px-6 sm:py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] sm:text-xs font-bold uppercase text-amber-400 truncate">
                  {selectingAward.name}
                </p>
                <h3 className="text-sm sm:text-lg font-black truncate">
                  {pendingNominee
                    ? `Glorification • ${pendingNominee.initiated_name || pendingNominee.name}`
                    : `Select Devotee • ${pmWorkspace?.activeCenter}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectingAward(null);
                  setPendingNominee(null);
                  setPendingVideoData(null);
                  setPendingGlorificationText('');
                }}
                className="p-1.5 sm:p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {pendingNominee ? (
              /* Step 2: Either Video OR Text Glorification (or both) */
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-white">
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                  Provide <strong>either</strong> a Glorification Video <strong>or</strong> Glorification Text (or both) to confirm this selection.
                </div>

                {activeFestival?.video_upload_rules && (
                  <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3 text-xs text-slate-700">
                    <span className="font-black text-indigo-800 uppercase text-[10px] block mb-1">
                      Glorification Rules
                    </span>
                    <FormattedText text={activeFestival.video_upload_rules} />
                  </div>
                )}

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-slate-700">
                      Option A: Short Glorification Video
                    </span>
                    {pendingVideoData && (
                      <span className="text-xs font-bold text-emerald-600 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-2xs transition">
                      {pendingVideoPct !== null ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Uploading {pendingVideoPct}%...
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4" />
                          {pendingVideoData ? 'Replace Video' : 'Upload Video to Drive'}
                        </>
                      )}
                      <input
                        type="file"
                        accept="video/*"
                        disabled={pendingVideoPct !== null}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadPendingVideo(f);
                        }}
                      />
                    </label>
                    {pendingVideoData && (
                      <span className="text-xs text-slate-600 truncate max-w-[240px]">
                        {pendingVideoData.fileName}
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase text-slate-700">
                      Option B: Glorification Text
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowTextPreview((v) => !v)}
                      className="text-xs font-bold text-blue-600 hover:underline"
                    >
                      {showTextPreview ? 'Edit Text' : 'Preview Formatting'}
                    </button>
                  </div>
                  {showTextPreview ? (
                    <div className="rounded-xl bg-white border border-slate-200 p-3 min-h-[120px] text-xs sm:text-sm text-slate-800">
                      {pendingGlorificationText.trim() ? (
                        <FormattedText text={pendingGlorificationText} />
                      ) : (
                        <span className="text-slate-400">Nothing entered yet...</span>
                      )}
                    </div>
                  ) : (
                    <textarea
                      rows={4}
                      value={pendingGlorificationText}
                      onChange={(e) => setPendingGlorificationText(e.target.value)}
                      placeholder="Write or paste glorification text for this devotee..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPendingNominee(null)}
                    className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100"
                  >
                    ← Change Devotee
                  </button>
                  <button
                    type="button"
                    disabled={
                      savingSelection ||
                      pendingVideoPct !== null ||
                      (!pendingVideoData && !pendingGlorificationText.trim())
                    }
                    onClick={() =>
                      submitNomination(pendingNominee, pendingVideoData, pendingGlorificationText)
                    }
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
                  >
                    {savingSelection && <Loader2 className="w-4 h-4 animate-spin" />}
                    Confirm &amp; Submit Selection
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="p-3 sm:p-4 border-b border-slate-200 bg-slate-50 space-y-2">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={nomineeSearch}
                      onChange={(e) => setNomineeSearch(e.target.value)}
                      placeholder="Search name, email, ashram..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl text-xs sm:text-sm bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70">
                    {[
                      { key: 'all', label: 'All' },
                      { key: 'current', label: 'Current' },
                      { key: 'alumni', label: 'Alumni' },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setNomineeTypeFilter(opt.key as any)}
                        className={`py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition ${
                          nomineeTypeFilter === opt.key
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2 bg-white">
                  {filteredNominees.length === 0 ? (
                    <p className="text-center text-xs sm:text-sm text-slate-500 py-8">
                      No approved devotees match your search.
                    </p>
                  ) : (
                    filteredNominees.map((u: any) => {
                      const alreadyAwardedThis = centerNominations.some(
                        (n: any) => n.nominee_user_id === u.id && n.award_id === selectingAward.id
                      );
                      const alreadyHasAnyAward = centerNominations.some(
                        (n: any) => n.nominee_user_id === u.id
                      );
                      const blockedBySingleAwardRule =
                        !activeFestival.allow_multiple_awards_per_user && alreadyHasAnyAward;
                      const disabled = savingSelection || alreadyAwardedThis || blockedBySingleAwardRule;

                      return (
                        <div
                          key={u.id}
                          className="flex items-center justify-between gap-2.5 p-2.5 sm:p-3 rounded-xl bg-slate-50 border border-slate-200 hover:bg-slate-100 transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {u.profile_image ? (
                              <DrivePhoto
                                url={u.profile_image}
                                alt={u.name}
                                size={160}
                                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover shrink-0 border border-slate-200"
                              />
                            ) : (
                              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs sm:text-sm shrink-0">
                                {(u.name || 'D')[0]}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                                  {u.initiated_name || u.name}
                                </p>
                                <span
                                  className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                    u.nominee_type === 'alumni'
                                      ? 'bg-purple-100 text-purple-700'
                                      : 'bg-sky-100 text-sky-700'
                                  }`}
                                >
                                  {u.nominee_type}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {[u.initiated_name ? u.name : null, u.ashram].filter(Boolean).join(' • ') || u.email}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => handleSelectNominee(u)}
                            className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg sm:rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] sm:text-xs shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            {alreadyAwardedThis
                              ? 'Selected'
                              : blockedBySingleAwardRule
                              ? 'Awarded'
                              : 'Select'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Write / Edit All-Devotee Glory Modal */}
      {editingGloryDevotee && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveGlory}
            className="bg-white text-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 max-w-xl w-full overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3.5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-amber-400">Devotee Glories</p>
                <h3 className="text-base font-black truncate">
                  {editingGloryDevotee.initiated_name || editingGloryDevotee.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingGloryDevotee(null)}
                className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  Supports **bold**, ### headings, - bullets, and 1. lists
                </span>
                <button
                  type="button"
                  onClick={() => setGloryPreviewMode((v) => !v)}
                  className="text-xs font-bold text-blue-600 hover:underline"
                >
                  {gloryPreviewMode ? 'Edit Text' : 'Preview Formatting'}
                </button>
              </div>
              {gloryPreviewMode ? (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 min-h-[140px] text-xs sm:text-sm">
                  {gloryDraft.trim() ? (
                    <FormattedText text={gloryDraft} />
                  ) : (
                    <span className="text-slate-400">Nothing entered yet...</span>
                  )}
                </div>
              ) : (
                <textarea
                  rows={6}
                  required
                  value={gloryDraft}
                  onChange={(e) => setGloryDraft(e.target.value)}
                  placeholder="Write positive qualities, seva appreciation, and glories for this devotee..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                />
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingGloryDevotee(null)}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingGlory}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {savingGlory && <Loader2 className="w-4 h-4 animate-spin" />}
                  Save Glory
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Edit Nomination Glorification Text Modal */}
      {editingTextNomination && (
        <div className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveEditNominationText}
            className="bg-white text-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 max-w-xl w-full overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3.5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase text-amber-400">
                  {editingTextNomination.award_name}
                </p>
                <h3 className="text-base font-black truncate">
                  {editingTextNomination.nominee_initiated_name || editingTextNomination.nominee_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingTextNomination(null)}
                className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-500">
                Supports **bold**, ### headings, - bullets, and 1. numbered lists.
              </p>
              <textarea
                rows={5}
                value={editTextDraft}
                onChange={(e) => setEditTextDraft(e.target.value)}
                placeholder="Write or paste formatted glorification text..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
              />
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingTextNomination(null)}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEditText}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {savingEditText && <Loader2 className="w-4 h-4 animate-spin" />}
                  Save Text
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <ConfirmActionModal
        isOpen={Boolean(confirmRemoveNomination)}
        title="Remove Award Selection?"
        description={
          confirmRemoveNomination
            ? `Remove ${confirmRemoveNomination.nominee_initiated_name || confirmRemoveNomination.nominee_name} from ${confirmRemoveNomination.award_name}?`
            : ''
        }
        confirmLabel="Yes, Remove"
        onConfirm={async () => {
          if (confirmRemoveNomination) {
            await executeRemoveNomination(confirmRemoveNomination.id);
          }
        }}
        onClose={() => setConfirmRemoveNomination(null)}
      />

      {/* Video Preview Modal */}
      {previewVideoNomination && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-950 text-white rounded-2xl max-w-4xl w-full overflow-hidden border border-white/15 shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-xs text-amber-400 font-bold uppercase">
                  {previewVideoNomination.center_name} • {previewVideoNomination.award_name}
                </p>
                <h3 className="font-bold text-lg">
                  {previewVideoNomination.nominee_initiated_name ||
                    previewVideoNomination.nominee_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideoNomination(null)}
                className="p-2 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                src={`https://drive.google.com/file/d/${previewVideoNomination.video_drive_file_id}/preview`}
                className="w-full h-full border-0"
                allow="autoplay"
                allowFullScreen
                title={previewVideoNomination.nominee_name}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
