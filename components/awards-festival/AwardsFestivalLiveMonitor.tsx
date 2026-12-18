'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Video,
  Play,
  ExternalLink,
  Search,
  Building2,
  Award as AwardIcon,
  X,
  IndianRupee,
  FileText,
  Users,
  Layers,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import DrivePhoto from '@/components/awards-festival/DrivePhoto';
import FormattedText from '@/components/awards-festival/FormattedText';

export interface CenterStatusItem {
  centerName: string;
  inmateCount: number;
  allowedQuota: number;
  selectedCount: number;
  videosUploadedCount: number;
  videosPendingCount: number;
  gloriesCount?: number;
  status: 'not_started' | 'in_progress' | 'completed';
}

export interface NominationRecord {
  id: string;
  festival_id: string;
  award_id: string;
  center_name: string;
  nominee_user_id: string;
  nominee_type: 'current' | 'alumni';
  nominee_name: string;
  nominee_initiated_name?: string | null;
  nominee_email?: string;
  nominee_profile_image?: string | null;
  nominee_ashram?: string | null;
  award_name: string;
  award_amount: number | string;
  award_photo_url?: string | null;
  video_url?: string | null;
  video_drive_file_id?: string | null;
  video_file_name?: string | null;
  video_uploaded_at?: string | null;
  glorification_text?: string | null;
  selected_by_name?: string | null;
  created_at: string;
}

interface CombinedDevoteeRow {
  key: string;
  userId: string;
  centerName: string;
  name: string;
  initiatedName?: string | null;
  profileImage?: string | null;
  nomineeType?: 'current' | 'alumni';
  ashram?: string | null;
  nominations: NominationRecord[];
  glory?: any | null;
}

interface Props {
  festival: any;
  centerStatuses: CenterStatusItem[];
  nominations: NominationRecord[];
  devoteeGlories?: any[];
  onDeleteNomination?: (nominationId: string) => Promise<void>;
}

function PaginationBar({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="mt-2 px-3 sm:px-5 py-2.5 sm:py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-600">
      <div className="flex items-center gap-2">
        <select
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          aria-label="Rows per page"
          className="px-2 sm:px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
        >
          {[10, 30, 50].map((size) => (
            <option key={size} value={size}>
              {size} / page
            </option>
          ))}
        </select>
        <span className="text-slate-500 whitespace-nowrap">
          <span className="hidden sm:inline">Showing </span>
          <strong className="text-slate-800">{startIdx}–{endIdx}</strong> of{' '}
          <strong className="text-slate-800">{totalItems}</strong>
        </span>
      </div>

      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="inline-flex items-center gap-0.5 px-2 sm:px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label="Previous page"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Prev</span>
        </button>
        <span className="px-1.5 sm:px-2 font-bold text-slate-700 whitespace-nowrap">
          <span className="hidden sm:inline">Page </span>
          {safePage}/{totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="inline-flex items-center gap-0.5 px-2 sm:px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function AwardsFestivalLiveMonitor({
  festival,
  centerStatuses,
  nominations,
  devoteeGlories = [],
  onDeleteNomination,
}: Props) {
  const [activeSubTab, setActiveSubTab] = useState<'centers' | 'combined' | 'awardees' | 'videos' | 'glories'>('centers');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'in_progress' | 'not_started'>('all');
  const [centerFilter, setCenterFilter] = useState('all');
  const [videoFilter, setVideoFilter] = useState<'all' | 'uploaded' | 'pending'>('all');
  const [combinedTypeFilter, setCombinedTypeFilter] = useState<'all' | 'awarded' | 'glory_only'>('all');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [playingNomination, setPlayingNomination] = useState<NominationRecord | null>(null);
  const [expandedTextKeys, setExpandedTextKeys] = useState<Record<string, boolean>>({});
  const [readingModal, setReadingModal] = useState<{
    subtitle: string;
    title: string;
    content: string;
  } | null>(null);

  const toggleExpandText = (key: string) => {
    setExpandedTextKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const stripMarkdownSnippet = (raw: string) =>
    String(raw || '')
      .replace(/^#{1,3}\s+/gm, '')
      .replace(/[*_`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  useEffect(() => {
    setPage(1);
  }, [activeSubTab, searchQuery, statusFilter, centerFilter, videoFilter, combinedTypeFilter, pageSize]);

  const summary = useMemo(() => {
    const totalCenters = centerStatuses.length;
    const completedCenters = centerStatuses.filter((c) => c.status === 'completed').length;
    const totalSelected = nominations.length;
    const totalVideosUploaded = nominations.filter((n) => Boolean(n.video_drive_file_id)).length;
    const totalBudget = nominations.reduce((sum, n) => sum + Number(n.award_amount || 0), 0);

    return {
      totalCenters,
      completedCenters,
      totalSelected,
      totalVideosUploaded,
      totalBudget,
    };
  }, [centerStatuses, nominations]);

  const filteredCenterStatuses = useMemo(() => {
    return centerStatuses.filter((c) => {
      if (centerFilter !== 'all' && c.centerName !== centerFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (searchQuery.trim() && !c.centerName.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [centerStatuses, centerFilter, statusFilter, searchQuery]);

  const filteredNominations = useMemo(() => {
    return nominations.filter((n) => {
      if (centerFilter !== 'all' && n.center_name !== centerFilter) return false;
      if (videoFilter === 'uploaded' && !n.video_drive_file_id) return false;
      if (videoFilter === 'pending' && n.video_drive_file_id) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const match =
          n.nominee_name?.toLowerCase().includes(q) ||
          n.nominee_initiated_name?.toLowerCase().includes(q) ||
          n.award_name?.toLowerCase().includes(q) ||
          n.center_name?.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [nominations, centerFilter, videoFilter, searchQuery]);

  const uploadedVideos = useMemo(
    () => filteredNominations.filter((n) => Boolean(n.video_drive_file_id)),
    [filteredNominations]
  );

  const filteredGlories = useMemo(() => {
    return devoteeGlories.filter((g: any) => {
      if (centerFilter !== 'all' && g.center_name !== centerFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const match =
          g.devotee_name?.toLowerCase().includes(q) ||
          g.devotee_initiated_name?.toLowerCase().includes(q) ||
          g.center_name?.toLowerCase().includes(q) ||
          g.glory_text?.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [devoteeGlories, centerFilter, searchQuery]);

  const combinedRows = useMemo(() => {
    const map = new Map<string, CombinedDevoteeRow>();

    for (const n of nominations) {
      const key = `${n.center_name}::${n.nominee_user_id}`;
      const existing = map.get(key);
      if (existing) {
        existing.nominations.push(n);
      } else {
        map.set(key, {
          key,
          userId: String(n.nominee_user_id),
          centerName: n.center_name,
          name: n.nominee_name,
          initiatedName: n.nominee_initiated_name,
          profileImage: n.nominee_profile_image,
          nomineeType: n.nominee_type,
          ashram: n.nominee_ashram,
          nominations: [n],
          glory: null,
        });
      }
    }

    for (const g of devoteeGlories) {
      const key = `${g.center_name}::${g.devotee_user_id}`;
      const existing = map.get(key);
      if (existing) {
        existing.glory = g;
      } else {
        map.set(key, {
          key,
          userId: String(g.devotee_user_id),
          centerName: g.center_name,
          name: g.devotee_name,
          initiatedName: g.devotee_initiated_name,
          profileImage: g.devotee_profile_image,
          ashram: g.devotee_ashram,
          nominations: [],
          glory: g,
        });
      }
    }

    return Array.from(map.values())
      .filter((row) => {
        if (centerFilter !== 'all' && row.centerName !== centerFilter) return false;
        if (combinedTypeFilter === 'awarded' && row.nominations.length === 0) return false;
        if (combinedTypeFilter === 'glory_only' && (row.nominations.length > 0 || !row.glory)) {
          return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          const match =
            row.name?.toLowerCase().includes(q) ||
            row.initiatedName?.toLowerCase().includes(q) ||
            row.centerName?.toLowerCase().includes(q) ||
            row.nominations.some((n) => n.award_name?.toLowerCase().includes(q)) ||
            row.glory?.glory_text?.toLowerCase().includes(q);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (b.nominations.length !== a.nominations.length) {
          return b.nominations.length - a.nominations.length;
        }
        return (a.initiatedName || a.name || '').localeCompare(b.initiatedName || b.name || '');
      });
  }, [nominations, devoteeGlories, centerFilter, combinedTypeFilter, searchQuery]);

  const paginate = <T,>(items: T[]) => {
    const start = (page - 1) * pageSize;
    return items.slice(start, start + pageSize);
  };

  const pagedCenters = paginate(filteredCenterStatuses);
  const pagedCombined = paginate(combinedRows);
  const pagedNominations = paginate(filteredNominations);
  const pagedVideos = paginate(uploadedVideos);
  const pagedGlories = paginate(filteredGlories);

  const jumpToCenterTab = (centerName: string, tab: 'combined' | 'awardees' | 'glories') => {
    setCenterFilter(centerName);
    setActiveSubTab(tab);
  };

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
        <div className="rounded-xl sm:rounded-2xl bg-white border border-slate-200 p-2.5 sm:p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500">Centers Done</p>
            <Building2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500" />
          </div>
          <p className="text-lg sm:text-2xl font-black text-slate-900 mt-1">
            {summary.completedCenters}{' '}
            <span className="text-xs sm:text-sm font-semibold text-slate-400">/ {summary.totalCenters}</span>
          </p>
        </div>

        <div className="rounded-xl sm:rounded-2xl bg-white border border-slate-200 p-2.5 sm:p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500">Awardees</p>
            <AwardIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-500" />
          </div>
          <p className="text-lg sm:text-2xl font-black text-slate-900 mt-1">{summary.totalSelected}</p>
        </div>

        <div className="rounded-xl sm:rounded-2xl bg-white border border-slate-200 p-2.5 sm:p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500">Videos</p>
            <Video className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-500" />
          </div>
          <p className="text-lg sm:text-2xl font-black text-emerald-600 mt-1">{summary.totalVideosUploaded}</p>
        </div>

        <div className="rounded-xl sm:rounded-2xl bg-white border border-slate-200 p-2.5 sm:p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500">Glories Written</p>
            <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-500" />
          </div>
          <p className="text-lg sm:text-2xl font-black text-indigo-600 mt-1">{devoteeGlories.length}</p>
        </div>

        <div className="rounded-xl sm:rounded-2xl bg-white border border-slate-200 p-2.5 sm:p-4 shadow-2xs col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between">
            <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500">Gift Budget</p>
            <IndianRupee className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-600" />
          </div>
          <p className="text-lg sm:text-2xl font-black text-slate-900 mt-1">
            ₹{summary.totalBudget.toLocaleString('en-IN')}
          </p>
        </div>
      </div>

      {/* Segregated Sub-Tabs + Search/Filter Toolbar */}
      <div className="rounded-2xl bg-white border border-slate-200 p-2.5 sm:p-4 space-y-2.5 sm:space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex overflow-x-auto items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => setActiveSubTab('centers')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-sm font-bold transition whitespace-nowrap flex items-center justify-center gap-1 shrink-0 ${
                activeSubTab === 'centers'
                  ? 'bg-slate-900 text-amber-400 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              Centers ({centerStatuses.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('combined')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-sm font-bold transition whitespace-nowrap flex items-center justify-center gap-1 shrink-0 ${
                activeSubTab === 'combined'
                  ? 'bg-slate-900 text-amber-400 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              All-in-One ({combinedRows.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('awardees')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-sm font-bold transition whitespace-nowrap flex items-center justify-center gap-1 shrink-0 ${
                activeSubTab === 'awardees'
                  ? 'bg-slate-900 text-amber-400 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <AwardIcon className="w-3.5 h-3.5 shrink-0" />
              Awardees ({nominations.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('videos')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-sm font-bold transition whitespace-nowrap flex items-center justify-center gap-1 shrink-0 ${
                activeSubTab === 'videos'
                  ? 'bg-slate-900 text-amber-400 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Video className="w-3.5 h-3.5 shrink-0" />
              Videos ({nominations.filter((n) => n.video_drive_file_id).length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('glories')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-sm font-bold transition whitespace-nowrap flex items-center justify-center gap-1 shrink-0 ${
                activeSubTab === 'glories'
                  ? 'bg-slate-900 text-amber-400 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              Glories ({devoteeGlories.length})
            </button>
          </div>

          {centerFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setCenterFilter('all')}
              className="text-xs font-bold text-rose-600 hover:underline inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" /> Clear Center ({centerFilter})
            </button>
          )}
        </div>

        {/* Filter Row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-slate-100">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search center, devotee, award, or glory..."
              className="w-full pl-9 pr-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
            />
          </div>

          <div
            className={`grid gap-2 sm:flex sm:items-center ${
              activeSubTab === 'centers' ||
              activeSubTab === 'combined' ||
              (activeSubTab === 'awardees' && festival?.require_glorification_video)
                ? 'grid-cols-2'
                : 'grid-cols-1'
            }`}
          >
            <select
              value={centerFilter}
              onChange={(e) => setCenterFilter(e.target.value)}
              className="w-full sm:w-auto px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-50 text-slate-800 border border-slate-200"
            >
              <option value="all">All Centers ({centerStatuses.length})</option>
              {centerStatuses.map((c) => (
                <option key={c.centerName} value={c.centerName}>
                  {c.centerName}
                </option>
              ))}
            </select>

            {activeSubTab === 'centers' && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-50 text-slate-800 border border-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="completed">Completed</option>
                <option value="in_progress">In Progress</option>
                <option value="not_started">Not Started</option>
              </select>
            )}

            {activeSubTab === 'combined' && (
              <select
                value={combinedTypeFilter}
                onChange={(e) => setCombinedTypeFilter(e.target.value as any)}
                className="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-50 text-slate-800 border border-slate-200"
              >
                <option value="all">All (Awards + Glories)</option>
                <option value="awarded">Award Winners</option>
                <option value="glory_only">Glory Only</option>
              </select>
            )}

            {activeSubTab === 'awardees' && festival?.require_glorification_video && (
              <select
                value={videoFilter}
                onChange={(e) => setVideoFilter(e.target.value as any)}
                className="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-50 text-slate-800 border border-slate-200"
              >
                <option value="all">All Videos</option>
                <option value="uploaded">Uploaded</option>
                <option value="pending">Pending</option>
              </select>
            )}
          </div>
        </div>
      </div>

      {/* TAB 1: CENTERS */}
      {activeSubTab === 'centers' && (
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-black text-sm sm:text-base text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-amber-500" />
              Selected VOICE Centers ({filteredCenterStatuses.length})
            </h3>
            <span className="text-xs text-slate-500">
              Inmate count includes current approved devotees only
            </span>
          </div>
          {/* Mobile Compact Cards for Centers */}
          <div className="md:hidden p-2.5 pb-4 space-y-2.5 bg-slate-50/70">
            {pagedCenters.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
                No eligible centers match the current filter.
              </div>
            ) : (
              pagedCenters.map((c) => {
                return (
                  <div
                    key={c.centerName}
                    className="p-3 space-y-2 bg-white rounded-xl border border-slate-200 border-l-4 border-l-sky-500 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                          <Building2 className="w-3.5 h-3.5" />
                        </span>
                        <p className="font-black text-xs text-slate-900 leading-snug">
                          {c.centerName}
                        </p>
                      </div>
                      {c.status === 'completed' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 shrink-0">
                          <CheckCircle2 className="w-3 h-3" /> Done
                        </span>
                      ) : c.status === 'in_progress' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 shrink-0">
                          <Clock className="w-3 h-3" /> In Progress
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 shrink-0">
                          <AlertCircle className="w-3 h-3" /> Not Started
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-center rounded-xl bg-slate-50 p-2 border border-slate-100">
                      <div>
                        <p className="text-[9px] font-bold uppercase text-slate-400">Inmates</p>
                        <p className="text-xs font-black text-slate-800">{c.inmateCount}</p>
                      </div>
                      <div>
                        <p className="text-[9px] font-bold uppercase text-slate-400">Awards</p>
                        <p className="text-xs font-black text-slate-800">
                          {c.selectedCount}/{c.allowedQuota}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] font-bold uppercase text-slate-400">Videos</p>
                        <p className="text-xs font-black text-emerald-600">
                          {c.videosUploadedCount}
                          {c.videosPendingCount > 0 ? (
                            <span className="text-[9px] text-amber-600"> ({c.videosPendingCount})</span>
                          ) : null}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] font-bold uppercase text-slate-400">Glories</p>
                        <p className="text-xs font-black text-indigo-600">
                          {c.gloriesCount ?? 0}/{c.inmateCount}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-slate-800">
              <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">VOICE Center</th>
                  <th className="px-4 py-3">Inmates</th>
                  <th className="px-4 py-3">Awards Progress</th>
                  <th className="px-4 py-3">Videos</th>
                  <th className="px-4 py-3">Inmate Glories</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedCenters.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                      No eligible centers match the current filter.
                    </td>
                  </tr>
                ) : (
                  pagedCenters.map((c) => (
                    <tr key={c.centerName} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 font-bold text-slate-900">{c.centerName}</td>
                      <td className="px-4 py-3.5 font-semibold text-slate-600">{c.inmateCount}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-slate-900">{c.selectedCount}</span>
                          <span className="text-slate-400">/ {c.allowedQuota}</span>
                          <div className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden hidden sm:block">
                            <div
                              className="h-full bg-amber-500 rounded-full"
                              style={{
                                width: `${c.allowedQuota > 0 ? Math.min(100, (c.selectedCount / c.allowedQuota) * 100) : 0}%`,
                              }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="font-bold text-emerald-600">{c.videosUploadedCount}</span>
                        {c.videosPendingCount > 0 && (
                          <span className="ml-1.5 text-xs font-semibold text-amber-600">
                            ({c.videosPendingCount} pending)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-indigo-600">
                        {c.gloriesCount ?? 0} / {c.inmateCount}
                      </td>
                      <td className="px-4 py-3.5">
                        {c.status === 'completed' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                          </span>
                        ) : c.status === 'in_progress' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                            <Clock className="w-3.5 h-3.5" /> In Progress
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600">
                            <AlertCircle className="w-3.5 h-3.5" /> Not Started
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => jumpToCenterTab(c.centerName, 'combined')}
                            className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold"
                          >
                            All-in-One
                          </button>
                          <button
                            type="button"
                            onClick={() => jumpToCenterTab(c.centerName, 'awardees')}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                          >
                            Awardees
                          </button>
                          <button
                            type="button"
                            onClick={() => jumpToCenterTab(c.centerName, 'glories')}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold"
                          >
                            Glories
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            totalItems={filteredCenterStatuses.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

      {/* TAB 2: COMBINED ALL-IN-ONE (AWARDS + GLORIES) */}
      {activeSubTab === 'combined' && (
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-black text-sm sm:text-base text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-500" />
              Combined Awards &amp; Devotee Glories ({combinedRows.length})
            </h3>
            <span className="text-xs text-slate-500">
              View every devotee&apos;s awards, videos, and appreciation glories in one place
            </span>
          </div>
          {/* Mobile Compact Cards for All-in-One */}
          <div className="md:hidden p-2.5 pb-4 space-y-2.5 bg-slate-50/70">
            {pagedCombined.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
                No awards or glories match the current filter.
              </div>
            ) : (
              pagedCombined.map((row) => {
                const gloryExpandKey = `mob-comb-glory-${row.key}`;
                const isGloryOpen = Boolean(expandedTextKeys[gloryExpandKey]);
                return (
                  <div
                    key={row.key}
                    className="p-3 space-y-2 bg-white rounded-xl border border-slate-200 border-l-4 border-l-sky-500 shadow-2xs"
                  >
                    <div className="flex items-start gap-2.5">
                      {row.profileImage ? (
                        <DrivePhoto
                          url={row.profileImage}
                          alt={row.name}
                          size={120}
                          className="w-9 h-9 rounded-full object-cover border border-amber-200 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0">
                          {(row.name || 'D')[0]}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-xs text-slate-900 leading-snug">
                          {row.initiatedName || row.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-[11px] text-slate-500">{row.centerName}</span>
                          {row.nomineeType && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                row.nomineeType === 'alumni'
                                  ? 'bg-purple-100 text-purple-700'
                                  : 'bg-sky-100 text-sky-700'
                              }`}
                            >
                              {row.nomineeType}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {row.nominations.length > 0 && (
                      <div className="space-y-1.5 pl-1">
                        {row.nominations.map((n) => {
                          const nomExpandKey = `mob-comb-nom-${n.id}`;
                          const isNomOpen = Boolean(expandedTextKeys[nomExpandKey]);
                          return (
                            <div
                              key={n.id}
                              className="rounded-xl bg-amber-50/60 border border-amber-200/70 p-2 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-amber-900 leading-tight">
                                  {n.award_name}
                                </span>
                                <span className="text-[11px] font-black text-emerald-700 shrink-0">
                                  ₹{Number(n.award_amount || 0).toLocaleString('en-IN')}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {n.video_drive_file_id && (
                                  <button
                                    type="button"
                                    onClick={() => setPlayingNomination(n)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-100 text-emerald-700"
                                  >
                                    <Play className="w-3 h-3" /> Video
                                  </button>
                                )}
                                {n.glorification_text && (
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandText(nomExpandKey)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-indigo-100 text-indigo-700"
                                  >
                                    <FileText className="w-3 h-3" />
                                    {isNomOpen ? 'Hide Award Text ▴' : 'View Award Text ▾'}
                                  </button>
                                )}
                                {!n.video_drive_file_id && !n.glorification_text && (
                                  <span className="text-[10px] text-amber-600 font-semibold">Pending</span>
                                )}
                              </div>
                              {n.glorification_text && isNomOpen && (
                                <div className="rounded-lg bg-white border border-indigo-100 p-2">
                                  <FormattedText text={n.glorification_text} className="text-xs text-slate-700" />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {row.glory && (
                      <div className="rounded-xl bg-purple-50/60 border border-purple-200/70 p-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-purple-800">
                            Devotee Appreciation Glory
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleExpandText(gloryExpandKey)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-purple-100 text-purple-700"
                          >
                            {isGloryOpen ? 'Hide ▴' : 'View Glory ▾'}
                          </button>
                        </div>
                        {isGloryOpen && (
                          <div className="rounded-lg bg-white border border-purple-100 p-2">
                            <FormattedText text={row.glory.glory_text} className="text-xs text-slate-700" />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-slate-800">
              <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Devotee</th>
                  <th className="px-4 py-3">Center</th>
                  <th className="px-4 py-3">Awards Won</th>
                  <th className="px-4 py-3">Award Glorification</th>
                  <th className="px-4 py-3">Devotee Glory (Appreciation)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedCombined.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-slate-500">
                      No awards or glories match the current filter.
                    </td>
                  </tr>
                ) : (
                  pagedCombined.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50/80 align-top">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {row.profileImage ? (
                            <DrivePhoto
                              url={row.profileImage}
                              alt={row.name}
                              size={120}
                              className="w-9 h-9 rounded-full object-cover border border-amber-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0">
                              {(row.name || 'D')[0]}
                            </div>
                          )}
                          <div>
                            <p className="font-bold text-slate-900">
                              {row.initiatedName || row.name}
                            </p>
                            <div className="flex items-center gap-1.5 text-xs text-slate-500">
                              {row.initiatedName && <span>{row.name}</span>}
                              {row.nomineeType && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    row.nomineeType === 'alumni'
                                      ? 'bg-purple-100 text-purple-700'
                                      : 'bg-sky-100 text-sky-700'
                                  }`}
                                >
                                  {row.nomineeType}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-700">{row.centerName}</td>
                      <td className="px-4 py-3.5">
                        {row.nominations.length === 0 ? (
                          <span className="text-xs text-slate-400 italic">Appreciation only</span>
                        ) : (
                          <div className="space-y-1">
                            {row.nominations.map((n) => (
                              <div key={n.id} className="flex items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
                                  {n.award_name}
                                </span>
                                <span className="text-xs font-black text-emerald-700">
                                  ₹{Number(n.award_amount || 0).toLocaleString('en-IN')}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {row.nominations.length === 0 ? (
                          <span className="text-xs text-slate-400">—</span>
                        ) : (
                          <div className="space-y-1.5">
                            {row.nominations.map((n) => (
                              <div key={n.id} className="flex flex-wrap items-center gap-1.5">
                                {n.video_drive_file_id && (
                                  <button
                                    type="button"
                                    onClick={() => setPlayingNomination(n)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                                  >
                                    <Play className="w-3 h-3" /> Video
                                  </button>
                                )}
                                {n.glorification_text && (
                                  <div className="space-y-1 max-w-xs">
                                    <p className="text-xs text-slate-600 line-clamp-1">
                                      {stripMarkdownSnippet(n.glorification_text)}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReadingModal({
                                          subtitle: `${n.center_name} • ${n.award_name}`,
                                          title: n.nominee_initiated_name || n.nominee_name,
                                          content: n.glorification_text || '',
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-100 text-indigo-700 hover:bg-indigo-200"
                                    >
                                      <FileText className="w-3 h-3" /> Read Full
                                    </button>
                                  </div>
                                )}
                                {!n.video_drive_file_id && !n.glorification_text && (
                                  <span className="text-xs text-amber-600 font-semibold">Pending</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {row.glory ? (
                          <div className="space-y-1 max-w-xs">
                            <p className="text-xs text-slate-600 line-clamp-1">
                              {stripMarkdownSnippet(row.glory.glory_text)}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setReadingModal({
                                  subtitle: `${row.centerName} • Devotee Glory`,
                                  title: row.initiatedName || row.name,
                                  content: row.glory.glory_text,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-purple-100 text-purple-700 hover:bg-purple-200"
                            >
                              <FileText className="w-3 h-3" /> Read Full
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Not written</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            totalItems={combinedRows.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

      {/* TAB 3: AWARDEES */}
      {activeSubTab === 'awardees' && (
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-black text-sm sm:text-base text-slate-900 flex items-center gap-2">
              <AwardIcon className="w-4 h-4 text-amber-500" />
              Awardee Selections ({filteredNominations.length})
            </h3>
          </div>
          {/* Mobile Compact Cards for Awardees */}
          <div className="md:hidden p-2.5 pb-4 space-y-2.5 bg-slate-50/70">
            {pagedNominations.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
                No award selections match your filter.
              </div>
            ) : (
              pagedNominations.map((n) => {
                const expandKey = `mob-nom-${n.id}`;
                const isExpanded = Boolean(expandedTextKeys[expandKey]);
                return (
                  <div
                    key={n.id}
                    className="p-3 space-y-2 bg-white rounded-xl border border-slate-200 border-l-4 border-l-sky-500 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {n.nominee_profile_image ? (
                          <DrivePhoto
                            url={n.nominee_profile_image}
                            alt={n.nominee_name}
                            size={120}
                            className="w-9 h-9 rounded-full object-cover border border-amber-200 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0">
                            {(n.nominee_name || 'D')[0]}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-xs text-slate-900 leading-snug">
                            {n.nominee_initiated_name || n.nominee_name}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className="text-[11px] text-slate-500">{n.center_name}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                n.nominee_type === 'alumni'
                                  ? 'bg-purple-100 text-purple-700'
                                  : 'bg-sky-100 text-sky-700'
                              }`}
                            >
                              {n.nominee_type}
                            </span>
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-black text-emerald-700 shrink-0">
                        ₹{Number(n.award_amount || 0).toLocaleString('en-IN')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                        {n.award_name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {n.video_drive_file_id && (
                          <button
                            type="button"
                            onClick={() => setPlayingNomination(n)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-100 text-emerald-700"
                          >
                            <Play className="w-3 h-3" /> Video
                          </button>
                        )}
                        {n.glorification_text && (
                          <button
                            type="button"
                            onClick={() => toggleExpandText(expandKey)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-indigo-100 text-indigo-700"
                          >
                            <FileText className="w-3 h-3" />
                            {isExpanded ? 'Hide ▴' : 'Read Text ▾'}
                          </button>
                        )}
                        {onDeleteNomination && (
                          <button
                            type="button"
                            onClick={() => onDeleteNomination(n.id)}
                            className="px-2 py-1 rounded-lg text-[10px] text-rose-600 font-bold bg-rose-50"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {n.glorification_text && isExpanded && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                        <FormattedText text={n.glorification_text} className="text-xs text-slate-700" />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-slate-800">
              <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Devotee</th>
                  <th className="px-4 py-3">Center</th>
                  <th className="px-4 py-3">Award</th>
                  <th className="px-4 py-3">Budget</th>
                  <th className="px-4 py-3">Glorification</th>
                  {onDeleteNomination && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedNominations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                      No award selections match your filter.
                    </td>
                  </tr>
                ) : (
                  pagedNominations.map((n) => (
                    <tr key={n.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {n.nominee_profile_image ? (
                            <DrivePhoto
                              url={n.nominee_profile_image}
                              alt={n.nominee_name}
                              size={120}
                              className="w-9 h-9 rounded-full object-cover border border-amber-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0">
                              {(n.nominee_name || 'D')[0]}
                            </div>
                          )}
                          <div>
                            <p className="font-bold text-slate-900">
                              {n.nominee_initiated_name || n.nominee_name}
                            </p>
                            <div className="flex items-center gap-1.5 text-xs text-slate-500">
                              {n.nominee_initiated_name && <span>{n.nominee_name}</span>}
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  n.nominee_type === 'alumni'
                                    ? 'bg-purple-100 text-purple-700'
                                    : 'bg-sky-100 text-sky-700'
                                }`}
                              >
                                {n.nominee_type}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-700">{n.center_name}</td>
                      <td className="px-4 py-3.5 font-bold text-slate-900">{n.award_name}</td>
                      <td className="px-4 py-3.5 font-black text-emerald-700">
                        ₹{Number(n.award_amount || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {n.video_drive_file_id && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPlayingNomination(n)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition"
                              >
                                <Play className="w-3 h-3" /> Watch Video
                              </button>
                              {n.video_url && (
                                <a
                                  href={n.video_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                                  title="Open in Google Drive"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </>
                          )}
                          {n.glorification_text && (
                            <button
                              type="button"
                              onClick={() =>
                                setReadingModal({
                                  subtitle: `${n.center_name} • ${n.award_name}`,
                                  title: n.nominee_initiated_name || n.nominee_name,
                                  content: n.glorification_text || '',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-100 text-indigo-700 hover:bg-indigo-200 transition"
                            >
                              <FileText className="w-3 h-3" /> Read Text
                            </button>
                          )}
                          {!n.video_drive_file_id && !n.glorification_text && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                              <Clock className="w-3 h-3" /> Pending
                            </span>
                          )}
                        </div>
                      </td>
                      {onDeleteNomination && (
                        <td className="px-4 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteNomination(n.id)}
                            className="text-xs text-rose-600 hover:underline font-bold"
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            totalItems={filteredNominations.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

      {/* TAB 4: VIDEO GALLERY */}
      {activeSubTab === 'videos' && (
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          {pagedVideos.length === 0 ? (
            <div className="p-12 text-center">
              <Video className="w-10 h-10 mx-auto mb-3 text-slate-300" />
              <p className="font-bold text-lg text-slate-800">No glorification videos uploaded yet</p>
              <p className="text-sm text-slate-500 mt-1">
                Uploaded videos from selected centers will appear here for instant playback.
              </p>
            </div>
          ) : (
            <div className="p-2.5 sm:p-4 pb-4 bg-slate-50/70 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-4">
              {pagedVideos.map((n) => (
                <div
                  key={n.id}
                  className="rounded-xl sm:rounded-2xl bg-white border border-slate-200 border-l-4 border-l-sky-500 shadow-2xs overflow-hidden flex flex-col"
                >
                  <div className="relative aspect-video bg-slate-900">
                    <iframe
                      src={`https://drive.google.com/file/d/${n.video_drive_file_id}/preview`}
                      className="w-full h-full border-0"
                      allow="autoplay"
                      allowFullScreen
                      title={n.video_file_name || `${n.center_name} - ${n.nominee_name}`}
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-amber-600">
                          {n.award_name}
                        </span>
                        <span className="text-xs text-slate-500 font-medium">{n.center_name}</span>
                      </div>
                      <h4 className="font-black text-base text-slate-900 mt-1">
                        {n.nominee_initiated_name || n.nominee_name}
                      </h4>
                      {n.video_file_name && (
                        <p className="text-xs text-slate-500 truncate mt-0.5">{n.video_file_name}</p>
                      )}
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => setPlayingNomination(n)}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 hover:underline"
                      >
                        <Play className="w-3.5 h-3.5" /> Expand Player
                      </button>
                      {n.video_url && (
                        <a
                          href={n.video_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                        >
                          Drive <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <PaginationBar
            totalItems={uploadedVideos.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

      {/* TAB 5: DEVOTEE GLORIES */}
      {activeSubTab === 'glories' && (
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          {pagedGlories.length === 0 ? (
            <div className="p-12 text-center">
              <FileText className="w-10 h-10 mx-auto mb-3 text-slate-300" />
              <p className="font-bold text-lg text-slate-800">No devotee glories written yet</p>
              <p className="text-sm text-slate-500 mt-1">
                Project Managers can write appreciation glories for every devotee in their center.
              </p>
            </div>
          ) : (
            <div className="p-2.5 sm:p-4 pb-4 bg-slate-50/70 grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
              {pagedGlories.map((g: any) => {
                const gloryKey = `glory-card-${g.id}`;
                const isExpanded = Boolean(expandedTextKeys[gloryKey]);
                return (
                  <div
                    key={g.id}
                    className="bg-white text-slate-900 rounded-xl sm:rounded-2xl border border-slate-200 border-l-4 border-l-sky-500 shadow-2xs p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {g.devotee_profile_image ? (
                          <DrivePhoto
                            url={g.devotee_profile_image}
                            alt={g.devotee_name}
                            size={120}
                            className="w-9 h-9 rounded-full object-cover border border-amber-200 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0">
                            {(g.devotee_name || 'D')[0]}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-black text-xs sm:text-sm leading-snug">
                            {g.devotee_initiated_name || g.devotee_name}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className="text-[11px] text-slate-500">{g.center_name}</span>
                            {g.devotee_ashram && (
                              <span className="px-1.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 text-[9px] font-bold shrink-0">
                                {g.devotee_ashram}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleExpandText(gloryKey)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 shrink-0 transition"
                      >
                        {isExpanded ? 'Hide ▴' : 'View Glory ▾'}
                      </button>
                    </div>
                    {isExpanded && (
                      <div className="rounded-xl bg-white border border-slate-200 p-2.5 sm:p-3">
                        <FormattedText text={g.glory_text} className="text-xs sm:text-sm text-slate-700" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <PaginationBar
            totalItems={filteredGlories.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}

      {/* Read Glorification / Glory Text Modal */}
      {readingModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setReadingModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-slate-900 rounded-2xl max-w-xl w-full overflow-hidden border border-slate-200 shadow-2xl"
          >
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-xs text-amber-400 font-bold uppercase">{readingModal.subtitle}</p>
                <h3 className="font-bold text-base">{readingModal.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setReadingModal(null)}
                className="p-1.5 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 max-h-[70vh] overflow-y-auto">
              <FormattedText text={readingModal.content} className="text-sm text-slate-700" />
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Video Preview Modal */}
      {playingNomination && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-950 text-white rounded-2xl max-w-4xl w-full overflow-hidden border border-white/15 shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-xs text-amber-400 font-bold uppercase">
                  {playingNomination.center_name} • {playingNomination.award_name}
                </p>
                <h3 className="font-bold text-lg">
                  {playingNomination.nominee_initiated_name || playingNomination.nominee_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPlayingNomination(null)}
                className="p-2 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                src={`https://drive.google.com/file/d/${playingNomination.video_drive_file_id}/preview`}
                className="w-full h-full border-0"
                allow="autoplay"
                allowFullScreen
                title={playingNomination.nominee_name}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
