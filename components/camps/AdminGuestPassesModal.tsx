'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X, Plus, Ticket, Calendar, Utensils, QrCode, Search,
  Trash2, Edit, CheckCircle2, XCircle, Download, Printer,
  Loader2, RefreshCw, Sparkles, Copy, Check
} from 'lucide-react';
import { Camp } from '@/types';
import { CampGuestPass, formatGuestDateLabel } from '@/lib/camps/guest-passes';
import {
  getGuestPassesAction,
  createGuestPassAction,
  updateGuestPassAction,
  deleteGuestPassAction,
} from '@/app/dashboard/admin/camps/guest-pass-actions';

interface AdminGuestPassesModalProps {
  isOpen: boolean;
  onClose: () => void;
  camps: Camp[];
}

const ALL_MEAL_SLOTS = ['Breakfast', 'Lunch', 'Dinner', 'Milk'] as const;

function getTodayIsoIST(): string {
  const now = new Date();
  const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const y = ist.getFullYear();
  const m = String(ist.getMonth() + 1).padStart(2, '0');
  const d = String(ist.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function AdminGuestPassesModal({ isOpen, onClose, camps }: AdminGuestPassesModalProps) {
  const [passes, setPasses] = useState<CampGuestPass[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Form state (create or edit)
  const [editingPassId, setEditingPassId] = useState<string | null>(null);
  const [selectedCampId, setSelectedCampId] = useState<string>('');
  const [guestName, setGuestName] = useState('');
  const [validFrom, setValidFrom] = useState(getTodayIsoIST);
  const [validTo, setValidTo] = useState(getTodayIsoIST);
  const [allowedMeals, setAllowedMeals] = useState<string[]>([...ALL_MEAL_SLOTS]);
  const [notes, setNotes] = useState('');

  // Selected pass for QR preview / print
  const [previewPass, setPreviewPass] = useState<CampGuestPass | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadingPass, setDownloadingPass] = useState(false);
  const [deleteConfirmPass, setDeleteConfirmPass] = useState<CampGuestPass | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadPasses = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getGuestPassesAction();
      if (res.success && res.guestPasses) {
        setPasses(res.guestPasses);
      } else {
        setError(res.error || 'Failed to load guest passes.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load guest passes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadPasses();
    }
  }, [isOpen]);

  const resetForm = () => {
    const today = getTodayIsoIST();
    setEditingPassId(null);
    setSelectedCampId('');
    setGuestName('');
    setValidFrom(today);
    setValidTo(today);
    setAllowedMeals([...ALL_MEAL_SLOTS]);
    setNotes('');
  };

  const handleToggleMeal = (meal: string) => {
    setAllowedMeals((prev) =>
      prev.includes(meal) ? prev.filter((m) => m !== meal) : [...prev, meal]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim()) {
      setError('Please enter guest name.');
      return;
    }
    if (!validFrom || !validTo || validFrom > validTo) {
      setError('Valid To date must be on or after Valid From date.');
      return;
    }
    if (allowedMeals.length === 0) {
      setError('Select at least one meal slot.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (editingPassId) {
        const res = await updateGuestPassAction(editingPassId, {
          camp_id: selectedCampId || null,
          guest_name: guestName.trim(),
          valid_from: validFrom,
          valid_to: validTo,
          allowed_meals: allowedMeals,
          notes: notes.trim() || null,
        });
        if (res.success && res.guestPass) {
          setPasses((prev) => prev.map((p) => (p.id === editingPassId ? res.guestPass! : p)));
          if (previewPass?.id === editingPassId) setPreviewPass(res.guestPass);
          resetForm();
        } else {
          setError(res.error || 'Failed to update guest pass.');
        }
      } else {
        const res = await createGuestPassAction({
          camp_id: selectedCampId || null,
          guest_name: guestName.trim(),
          valid_from: validFrom,
          valid_to: validTo,
          allowed_meals: allowedMeals,
          notes: notes.trim() || undefined,
        });
        if (res.success && res.guestPass) {
          setPasses((prev) => [res.guestPass!, ...prev]);
          setPreviewPass(res.guestPass);
          resetForm();
        } else {
          setError(res.error || 'Failed to create guest pass.');
        }
      }
    } catch (err: any) {
      setError(err.message || 'Error saving guest pass.');
    } finally {
      setSaving(false);
    }
  };

  const handleEditClick = (gp: CampGuestPass) => {
    setEditingPassId(gp.id);
    setSelectedCampId(gp.camp_id || '');
    setGuestName(gp.guest_name);
    setValidFrom(gp.valid_from);
    setValidTo(gp.valid_to);
    setAllowedMeals(Array.isArray(gp.allowed_meals) && gp.allowed_meals.length > 0 ? gp.allowed_meals : [...ALL_MEAL_SLOTS]);
    setNotes(gp.notes || '');
    setError(null);
  };

  const handleToggleActive = async (gp: CampGuestPass) => {
    const res = await updateGuestPassAction(gp.id, { is_active: !gp.is_active });
    if (res.success && res.guestPass) {
      setPasses((prev) => prev.map((p) => (p.id === gp.id ? res.guestPass! : p)));
      if (previewPass?.id === gp.id) setPreviewPass(res.guestPass);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmPass) return;
    setDeleting(true);
    try {
      const res = await deleteGuestPassAction(deleteConfirmPass.id);
      if (res.success) {
        setPasses((prev) => prev.filter((p) => p.id !== deleteConfirmPass.id));
        if (previewPass?.id === deleteConfirmPass.id) setPreviewPass(null);
        if (editingPassId === deleteConfirmPass.id) resetForm();
        setDeleteConfirmPass(null);
      } else {
        setError(res.error || 'Failed to delete guest pass.');
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyVerifyLink = (id: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://voicegurukul.com';
    const url = `${origin}/camps/verify-pass?id=${encodeURIComponent(id)}`;
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDownloadQr = (gp: CampGuestPass) => {
    const link = document.createElement('a');
    link.href = `/api/camps/qr?data=${encodeURIComponent(gp.id)}`;
    link.download = `guest-qr-${gp.guest_name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadPassCard = async (gp: CampGuestPass) => {
    setDownloadingPass(true);
    try {
      const scale = 2;
      const width = 760;
      const height = 430;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.scale(scale, scale);

      // Background
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(0, 0, width, height);

      // Outer rounded card
      const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
      };

      drawRoundedRect(16, 16, width - 32, height - 32, 22);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f59e0b';
      ctx.stroke();

      // Top header bar
      ctx.save();
      drawRoundedRect(16, 16, width - 32, 74, 22);
      ctx.clip();
      const grad = ctx.createLinearGradient(16, 16, width - 16, 90);
      grad.addColorStop(0, '#f59e0b');
      grad.addColorStop(1, '#ea580c');
      ctx.fillStyle = grad;
      ctx.fillRect(16, 16, width - 32, 74);
      ctx.restore();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('VOICE GURUKUL • OFFICIAL PRASADAM PASS', 40, 44);
      ctx.font = '800 22px system-ui, -apple-system, sans-serif';
      ctx.fillText('GUEST PRASADAM PASS', 40, 72);

      // Load QR image
      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = `/api/camps/qr?data=${encodeURIComponent(gp.id)}`;
      });

      // QR container on right
      drawRoundedRect(500, 114, 214, 214, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#e2e8f0';
      ctx.stroke();
      ctx.drawImage(qrImg, 513, 127, 188, 188);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`ID: ${gp.id.slice(0, 8).toUpperCase()}`, 607, 352);
      ctx.textAlign = 'left';

      // Left details
      ctx.fillStyle = '#b45309';
      ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
      ctx.fillText('GUEST NAME', 42, 134);

      ctx.fillStyle = '#0f172a';
      ctx.font = '800 26px system-ui, -apple-system, sans-serif';
      ctx.fillText(gp.guest_name.slice(0, 28), 42, 164);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
      ctx.fillText('VALID DATES', 42, 202);
      ctx.fillStyle = '#1e293b';
      ctx.font = '700 16px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${formatGuestDateLabel(gp.valid_from)}  —  ${formatGuestDateLabel(gp.valid_to)}`, 42, 224);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
      ctx.fillText('VALID FOR CAMP', 42, 260);
      ctx.fillStyle = '#b45309';
      ctx.font = '700 16px system-ui, -apple-system, sans-serif';
      ctx.fillText((gp.camp_title || 'All Active Camps').slice(0, 38), 42, 282);

      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
      ctx.fillText('ALLOWED PRASADAM SLOTS', 42, 318);
      ctx.fillStyle = '#1e293b';
      ctx.font = '600 14px system-ui, -apple-system, sans-serif';
      ctx.fillText((gp.allowed_meals || []).join(' • '), 42, 340);

      if (gp.notes) {
        ctx.fillStyle = '#475569';
        ctx.font = 'italic 13px system-ui, -apple-system, sans-serif';
        ctx.fillText(`Note: ${gp.notes.slice(0, 52)}`, 42, 376);
      }

      const dataUrl = canvas.toDataURL('image/png', 1.0);
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `guest-pass-${gp.guest_name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Failed to generate guest pass image:', err);
      handleDownloadQr(gp);
    } finally {
      setDownloadingPass(false);
    }
  };

  const todayIso = getTodayIsoIST();
  const filteredPasses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return passes;
    return passes.filter(
      (p) =>
        p.guest_name.toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
    );
  }, [passes, searchQuery]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl sm:rounded-3xl max-w-5xl w-full max-h-[94vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2 rounded-2xl bg-amber-500/10 text-amber-600 shrink-0">
              <Ticket className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-slate-900 truncate">
                SuperAdmin Guest Passes (All Camps)
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                Create camp-independent guest QR passes by name &amp; date range. Works at any camp&apos;s Prasadam scanner.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Create / Edit Form + QR Preview */}
          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={handleSubmit}
              className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  <span>{editingPassId ? 'Edit Guest Pass' : 'Create New Guest Pass'}</span>
                </h4>
                {editingPassId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              {error && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Guest Name *
                </label>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="e.g. HG Radheshyam Prabhu / Guest Name"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Camp Location (Recommended if parallel camps run)
                </label>
                <select
                  value={selectedCampId}
                  onChange={(e) => setSelectedCampId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="">All Camps (Any Location)</option>
                  {camps
                    .filter((c) => c.status !== 'archived')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} {c.venue ? `(${c.venue})` : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Valid From *
                  </label>
                  <input
                    type="date"
                    value={validFrom}
                    onChange={(e) => setValidFrom(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Valid To *
                  </label>
                  <input
                    type="date"
                    value={validTo}
                    onChange={(e) => setValidTo(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1.5">
                  Allowed Prasadam Slots
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {ALL_MEAL_SLOTS.map((meal) => {
                    const checked = allowedMeals.includes(meal);
                    return (
                      <button
                        key={meal}
                        type="button"
                        onClick={() => handleToggleMeal(meal)}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          checked
                            ? 'bg-amber-50 border-amber-400 text-amber-900'
                            : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-100'
                        }`}
                      >
                        {meal}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Visiting speaker / VIP guest"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 disabled:opacity-60 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>{editingPassId ? 'Save Changes' : 'Generate Guest QR Pass'}</span>
              </button>
            </form>

            {/* QR Pass Preview Card */}
            {previewPass && (
              <div className="p-4 rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-amber-50/80 via-white to-orange-50/60 space-y-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black uppercase tracking-wider">
                      <Ticket className="w-3 h-3" />
                      Guest Prasadam Pass
                    </span>
                    <h5 className="text-base font-black text-slate-900 mt-1">
                      {previewPass.guest_name}
                    </h5>
                    <p className="text-[11px] font-semibold text-slate-600 flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3 h-3 text-amber-600" />
                      {formatGuestDateLabel(previewPass.valid_from)} — {formatGuestDateLabel(previewPass.valid_to)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewPass(null)}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-4 bg-white p-3 rounded-xl border border-amber-200/80">
                  <img
                    src={`/api/camps/qr?data=${encodeURIComponent(previewPass.id)}`}
                    alt={`QR for ${previewPass.guest_name}`}
                    className="w-28 h-28 rounded-lg border border-slate-200 shrink-0"
                  />
                  <div className="space-y-1.5 text-[11px] min-w-0">
                    <div className="font-bold text-slate-700">
                      Valid for:{' '}
                      <span className="text-amber-700">
                        {previewPass.camp_title || 'All Active Camps'}
                      </span>
                    </div>
                    <div className="text-slate-600">
                      Meals: <span className="font-semibold text-slate-800">{(previewPass.allowed_meals || []).join(', ')}</span>
                    </div>
                    {previewPass.notes && (
                      <div className="text-slate-500 italic truncate">{previewPass.notes}</div>
                    )}
                    <div className="text-[10px] font-mono text-slate-400 truncate">
                      ID: {previewPass.id.slice(0, 8).toUpperCase()}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadPassCard(previewPass)}
                    disabled={downloadingPass}
                    className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    {downloadingPass ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>Download Pass</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadQr(previewPass)}
                    className="py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5 text-amber-400" />
                    <span>QR Only</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyVerifyLink(previewPass.id)}
                    className="py-2 px-3 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === previewPass.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="py-2 px-3 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Existing Guest Passes List */}
          <div className="lg:col-span-7 flex flex-col space-y-3 min-h-0">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search guest passes by name or notes..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <button
                type="button"
                onClick={loadPasses}
                className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                title="Refresh Guest Passes"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 max-h-[58vh]">
              {loading && passes.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-amber-600" />
                  <p>Loading guest passes...</p>
                </div>
              ) : filteredPasses.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl">
                  No guest passes found. Create one on the left to generate a QR pass.
                </div>
              ) : (
                filteredPasses.map((gp) => {
                  const isExpired = gp.valid_to < todayIso;
                  const punchedCount = gp.meals_served ? Object.keys(gp.meals_served).length : 0;
                  return (
                    <div
                      key={gp.id}
                      className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        !gp.is_active
                          ? 'bg-slate-50 border-slate-200 opacity-70'
                          : isExpired
                          ? 'bg-amber-50/30 border-amber-200/80'
                          : 'bg-white border-slate-200 hover:border-amber-300 shadow-2xs'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-slate-900 truncate">
                            {gp.guest_name}
                          </span>
                          {!gp.is_active ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                              Inactive
                            </span>
                          ) : isExpired ? (
                            <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                              Expired
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                              Active
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                            {gp.camp_title || 'All Camps'}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                            {punchedCount} meal{punchedCount === 1 ? '' : 's'} scanned
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Calendar className="w-3 h-3 text-amber-600" />
                            {formatGuestDateLabel(gp.valid_from)} → {formatGuestDateLabel(gp.valid_to)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Utensils className="w-3 h-3 text-slate-400" />
                            {(gp.allowed_meals || []).join(', ')}
                          </span>
                        </div>

                        {gp.notes && (
                          <p className="text-[11px] text-slate-500 italic truncate">{gp.notes}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDownloadPassCard(gp)}
                          disabled={downloadingPass}
                          className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-2xs"
                          title="Download Guest Pass Card (PNG)"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Pass</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewPass(gp)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          title="View / Preview QR Pass"
                        >
                          <QrCode className="w-3.5 h-3.5 text-amber-400" />
                          <span>QR</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEditClick(gp)}
                          className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                          title="Edit Guest Pass"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(gp)}
                          className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                          title={gp.is_active ? 'Deactivate Pass' : 'Activate Pass'}
                        >
                          {gp.is_active ? (
                            <XCircle className="w-3.5 h-3.5 text-amber-600" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmPass(gp)}
                          className="p-1.5 rounded-xl border border-slate-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                          title="Delete Guest Pass"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Styled Delete Confirmation Dialog */}
      {deleteConfirmPass && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-2xl bg-rose-50 text-rose-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h4 className="text-sm font-black text-slate-900">Delete Guest Pass?</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Are you sure you want to delete the pass for{' '}
                  <span className="font-bold text-slate-900">&ldquo;{deleteConfirmPass.guest_name}&rdquo;</span>?
                  Its QR code will immediately stop working.
                </p>
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600 flex items-center justify-between gap-2">
              <span className="font-semibold truncate">
                {formatGuestDateLabel(deleteConfirmPass.valid_from)} → {formatGuestDateLabel(deleteConfirmPass.valid_to)}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold shrink-0">
                {deleteConfirmPass.camp_title || 'All Camps'}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteConfirmPass(null)}
                disabled={deleting}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-60"
              >
                {deleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Delete Pass</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
