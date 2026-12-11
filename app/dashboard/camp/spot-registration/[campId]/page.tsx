'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Mail,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Calendar,
  MapPin,
  ShieldCheck,
  Trash2,
  RefreshCw,
  Clock,
  Ban,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  getCampSpotRegistrationsAction,
  createCampSpotRegistrationInviteAction,
  revokeCampSpotRegistrationInviteAction,
} from '@/app/dashboard/admin/camps/actions';
import { CampSpotRegistration } from '@/types';
import { toast } from 'react-hot-toast';

export default function SpotRegistrationStaffPage() {
  const params = useParams();
  const campId = String(params?.campId || '');

  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [camp, setCamp] = useState<any>(null);
  const [invites, setInvites] = useState<CampSpotRegistration[]>([]);

  const [emailInput, setEmailInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'used' | 'revoked'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadData = async () => {
    if (!campId) return;
    setLoading(true);
    setAccessError(null);
    try {
      const res = await getCampSpotRegistrationsAction(campId);
      if (!res.success) {
        setAccessError(res.error || 'Unable to load spot registration desk.');
      } else {
        setCamp(res.camp);
        setInvites(res.invites || []);
      }
    } catch (err: any) {
      setAccessError(err.message || 'Error loading spot registration data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [campId]);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail) {
      setFormError('Please enter a user email ID.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      const res = await createCampSpotRegistrationInviteAction({
        campId,
        email: cleanEmail,
        notes: notesInput.trim() || undefined,
      });

      if (!res.success) {
        setFormError(res.error || 'Failed to enable spot registration.');
        toast.error(res.error || 'Failed to enable spot registration.');
      } else {
        setFormSuccess(res.message || 'Spot registration enabled and email sent.');
        toast.success(res.message || 'Spot registration enabled!');
        setEmailInput('');
        setNotesInput('');
        if (res.invite) {
          setInvites((prev) => [res.invite as CampSpotRegistration, ...prev]);
        } else {
          await loadData();
        }
      }
    } catch (err: any) {
      setFormError(err.message || 'Unexpected error.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (invite: CampSpotRegistration) => {
    if (!confirm(`Revoke spot registration access for ${invite.user_name || invite.email}?`)) return;
    setRevokingId(invite.id);
    try {
      const res = await revokeCampSpotRegistrationInviteAction(invite.id);
      if (!res.success) {
        toast.error(res.error || 'Failed to revoke invite.');
      } else {
        toast.success('Spot registration invite revoked.');
        setInvites((prev) =>
          prev.map((item) =>
            item.id === invite.id
              ? { ...item, status: 'revoked', revoked_at: new Date().toISOString() }
              : item
          )
        );
      }
    } catch (err: any) {
      toast.error(err.message || 'Error revoking invite.');
    } finally {
      setRevokingId(null);
    }
  };

  const filteredInvites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invites.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (q) {
        const hay = `${inv.email} ${inv.user_name || ''} ${inv.user_phone || ''} ${inv.user_center || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [invites, statusFilter, searchQuery]);

  const counts = useMemo(() => ({
    all: invites.length,
    pending: invites.filter((i) => i.status === 'pending').length,
    used: invites.filter((i) => i.status === 'used').length,
    revoked: invites.filter((i) => i.status === 'revoked').length,
  }), [invites]);

  const isLateFeeActive = Boolean(
    camp &&
      Number(camp.late_fee) > 0 &&
      camp.late_fee_start_date &&
      new Date() >= new Date(camp.late_fee_start_date)
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-amber-600" />
          <p className="text-sm font-bold text-slate-700">Loading Spot Registration Desk...</p>
        </div>
      </div>
    );
  }

  if (accessError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-rose-200 p-6 shadow-sm text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Access Restricted</h1>
          <p className="text-sm text-slate-600">{accessError}</p>
          <Link
            href="/dashboard/camp"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Camp Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/dashboard/camp"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Staff Duty
          </Link>

          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 px-3 py-2 rounded-xl border border-slate-200 shadow-2xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {/* Camp Header Card */}
        <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-rose-950 text-white rounded-2xl p-5 sm:p-6 shadow-lg border border-slate-700/60">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[11px] font-bold uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5" />
                Spot Registration Desk
              </div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight">{camp?.title}</h1>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 pt-1">
                {camp?.start_date && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-amber-400" />
                    {new Date(camp.start_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    {' - '}
                    {new Date(camp.end_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                )}
                {camp?.venue && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-amber-400" />
                    {camp.venue}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col items-end gap-1.5">
              <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/20 text-xs font-bold uppercase">
                Status: {camp?.status}
              </span>
              {isLateFeeActive && (
                <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold">
                  Late Fee Active: +₹{Number(camp.late_fee).toLocaleString('en-IN')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Invite Form */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0 text-rose-600">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900">Allow User for Spot Registration</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter the user&apos;s registered platform email ID. They will receive an email and can register individually (no bulk registration, even for managers) with applicable late fees.
              </p>
            </div>
          </div>

          <form onSubmit={handleInviteSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                User Email ID *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="devotee@example.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500"
                />
              </div>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                Optional Note
              </label>
              <input
                type="text"
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
                placeholder="e.g., Walk-in desk approval"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500"
              />
            </div>

            <div className="sm:col-span-3 flex items-end">
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>{submitting ? 'Checking...' : 'Allow & Send Mail'}</span>
              </button>
            </div>
          </form>

          {formError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {formSuccess && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{formSuccess}</span>
            </div>
          )}
        </div>

        {/* Invites List */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'pending', 'used', 'revoked'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-all cursor-pointer ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st} ({counts[st]})
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, center..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-slate-400"
              />
            </div>
          </div>

          {filteredInvites.length === 0 ? (
            <div className="text-center py-10 text-slate-500 text-sm">
              No spot registration invites found.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">
                        {inv.user_name || inv.email}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          inv.status === 'pending'
                            ? 'bg-amber-100 text-amber-800'
                            : inv.status === 'used'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {inv.status === 'pending' && <Clock className="w-3 h-3" />}
                        {inv.status === 'used' && <CheckCircle2 className="w-3 h-3" />}
                        {inv.status === 'revoked' && <Ban className="w-3 h-3" />}
                        {inv.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span>{inv.email}</span>
                      {inv.user_phone && <span>• {inv.user_phone}</span>}
                      {inv.user_center && <span>• {inv.user_center}</span>}
                    </div>
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3">
                      {inv.invited_by_name && <span>Invited by: {inv.invited_by_name}</span>}
                      {inv.created_at && (
                        <span>
                          • {new Date(inv.created_at).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                      {inv.notes && <span>• Note: &ldquo;{inv.notes}&rdquo;</span>}
                    </div>
                  </div>

                  {inv.status === 'pending' && (
                    <button
                      type="button"
                      disabled={revokingId === inv.id}
                      onClick={() => handleRevoke(inv)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer disabled:opacity-50 self-start sm:self-center"
                    >
                      {revokingId === inv.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
