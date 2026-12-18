'use client';

import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  Globe,
  MapPin,
  Sparkles,
  Sun,
  Sunset,
  Moon,
  X,
  List,
  LayoutGrid,
  BookOpen,
  ArrowRight,
} from 'lucide-react';
import {
  VAISHNAVA_TIMEZONES,
  VAISHNAVA_LOCATIONS,
  VaisnavaLocation,
  PanchangaDay,
  computeMonthPanchanga,
} from '@/lib/utils/vaisnava-panchanga';

interface VaisnavaCalendarSectionProps {
  selectedLocation: VaisnavaLocation;
  onSelectLocation: (loc: VaisnavaLocation) => void;
  todayPanchanga: PanchangaDay;
  nextEkadashi: { day: PanchangaDay; daysAway: number; label: string } | null;
  greeting: string;
  userName: string;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Small colored dots summarising what is special about a day. */
function DayDots({ d, className = '' }: { d: PanchangaDay; className?: string }) {
  const hasFestival = d.festivals.length > 0;
  if (!d.isEkadashi && !d.paranaWindow && !hasFestival) return <span className="h-1.5" />;
  return (
    <span className={`flex items-center justify-center gap-0.5 h-1.5 ${className}`}>
      {d.isEkadashi && <i className="w-1.5 h-1.5 rounded-full bg-amber-400 ring-1 ring-white" />}
      {d.paranaWindow && <i className="w-1.5 h-1.5 rounded-full bg-emerald-400 ring-1 ring-white" />}
      {hasFestival && <i className="w-1.5 h-1.5 rounded-full bg-rose-600 ring-1 ring-white" />}
    </span>
  );
}

/** Collapsible story block – keeps the first view short, full text on demand. */
function StoryBlock({ title, text, tone }: { title: string; text: string; tone: 'amber' | 'rose' }) {
  const [open, setOpen] = useState(false);
  const toneCls =
    tone === 'amber'
      ? 'bg-amber-50/70 border-amber-200/70 text-amber-900'
      : 'bg-rose-50/70 border-rose-200/70 text-rose-900';
  return (
    <div className={`rounded-xl border p-3 ${toneCls}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider">
        <BookOpen className="w-3.5 h-3.5" />
        {title}
      </div>
      <p
        className={`mt-1.5 text-[13px] sm:text-sm leading-relaxed text-slate-700 ${
          open ? '' : 'line-clamp-3'
        }`}
      >
        {text}
      </p>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold underline-offset-2 hover:underline cursor-pointer"
      >
        {open ? 'Show less' : 'Read full story'}
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
    </div>
  );
}

export default function VaisnavaCalendarSection({
  selectedLocation,
  onSelectLocation,
  todayPanchanga,
  nextEkadashi,
  greeting,
  userName,
}: VaisnavaCalendarSectionProps) {
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [viewYear, setViewYear] = useState(todayPanchanga.year);
  const [viewMonth, setViewMonth] = useState(todayPanchanga.month); // 1..12
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('grid');
  const [filterOnlySpecial, setFilterOnlySpecial] = useState(false);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayPanchanga.dateStr);
  const [mobileTab, setMobileTab] = useState<'calendar' | 'details'>('calendar');

  const locationsInTz = useMemo(
    () => VAISHNAVA_LOCATIONS.filter((l) => l.tzOffsetMinutes === selectedLocation.tzOffsetMinutes),
    [selectedLocation.tzOffsetMinutes]
  );

  const monthDays = useMemo(
    () => computeMonthPanchanga(viewYear, viewMonth, selectedLocation),
    [viewYear, viewMonth, selectedLocation]
  );

  // Always derive selectedDay from the active selectedLocation so timezone/city changes
  // immediately recalculate sunrise, sunset, tithi end times, and Parana windows.
  const selectedDay = useMemo(() => {
    const inCurrentMonth = monthDays.find((d) => d.dateStr === selectedDateStr);
    if (inCurrentMonth) return inCurrentMonth;
    const [sy, sm] = selectedDateStr.split('-').map(Number);
    if (sy && sm) {
      const targetMonthDays = computeMonthPanchanga(sy, sm, selectedLocation);
      const found = targetMonthDays.find((d) => d.dateStr === selectedDateStr);
      if (found) return found;
    }
    return todayPanchanga;
  }, [monthDays, selectedDateStr, selectedLocation, todayPanchanga]);

  // Next 7 days (today + 6) for the hero week strip
  const weekDays = useMemo(() => {
    const nextM = todayPanchanga.month === 12 ? 1 : todayPanchanga.month + 1;
    const nextY = todayPanchanga.month === 12 ? todayPanchanga.year + 1 : todayPanchanga.year;
    const all = [
      ...computeMonthPanchanga(todayPanchanga.year, todayPanchanga.month, selectedLocation),
      ...computeMonthPanchanga(nextY, nextM, selectedLocation),
    ];
    const idx = all.findIndex((d) => d.dateStr === todayPanchanga.dateStr);
    return all.slice(idx >= 0 ? idx : 0, (idx >= 0 ? idx : 0) + 7);
  }, [todayPanchanga, selectedLocation]);

  const displayedListDays = useMemo(() => {
    if (!filterOnlySpecial) return monthDays;
    return monthDays.filter((d) => d.isEkadashi || d.paranaWindow || d.festivals.length > 0);
  }, [monthDays, filterOnlySpecial]);

  const handleTimezoneChange = (offsetMin: number) => {
    const firstLoc = VAISHNAVA_LOCATIONS.find((l) => l.tzOffsetMinutes === offsetMin);
    if (firstLoc) onSelectLocation(firstLoc);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear((y) => y - 1);
    } else setViewMonth((m) => m - 1);
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear((y) => y + 1);
    } else setViewMonth((m) => m + 1);
  };

  const handleJumpToday = () => {
    setViewYear(todayPanchanga.year);
    setViewMonth(todayPanchanga.month);
    setSelectedDateStr(todayPanchanga.dateStr);
  };

  const openModalOnDay = (day: PanchangaDay, tab: 'calendar' | 'details') => {
    setViewYear(day.year);
    setViewMonth(day.month);
    setSelectedDateStr(day.dateStr);
    setMobileTab(tab);
    setCalendarModalOpen(true);
  };

  const handleSelectDay = (day: PanchangaDay) => {
    setSelectedDateStr(day.dateStr);
    setMobileTab('details');
  };

  const firstWeekdayOffset = useMemo(
    () => new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay(),
    [viewYear, viewMonth]
  );

  const currentMasa = monthDays[Math.min(14, monthDays.length - 1)]?.masa || todayPanchanga.masa;
  const currentGaurabda = monthDays[0]?.gaurabda || todayPanchanga.gaurabda;

  const todayHighlight = todayPanchanga.isEkadashi
    ? todayPanchanga.ekadashiName
    : todayPanchanga.paranaWindow
    ? `Pāraṇa ${todayPanchanga.paranaWindow}`
    : todayPanchanga.festivals[0]?.name || `${todayPanchanga.nakshatra} Nakṣatra`;

  const todayDate = new Date(todayPanchanga.dateStr + 'T00:00:00Z');

  return (
    <>
      {/* HERO_START */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#EEF6F3] via-white to-[#FCF8F1] text-slate-900 border border-teal-200/75 shadow-sm">
        <div className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-teal-200/35 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-amber-200/30 blur-3xl" />

        <div className="relative grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-6 p-4 sm:p-6">
          {/* Left: greeting + today */}
          <div className="md:col-span-5 flex flex-col justify-between gap-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-800 bg-teal-100/80 border border-teal-200/80 px-2.5 py-0.5 rounded-full">
                  <Sparkles className="w-3 h-3 text-teal-700" />
                  Hare Krishna
                </span>
                <h1 className="text-xl sm:text-2xl font-black tracking-tight leading-tight mt-1.5 text-slate-900">
                  {greeting}, <span className="text-teal-800">{userName}</span>
                </h1>
              </div>
              <div className="shrink-0 rounded-2xl bg-white border border-teal-200/80 px-3 py-1.5 text-center leading-none shadow-2xs">
                <div className="text-xl font-black text-teal-900">{todayDate.getUTCDate()}</div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 mt-0.5">
                  {MONTH_NAMES[todayDate.getUTCMonth()].slice(0, 3)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200/90 text-slate-700 text-[11px] font-bold shadow-2xs">
                <Moon className="w-3 h-3 text-teal-700" />
                {todayPanchanga.tithiName} · {todayPanchanga.pakshaLabel}
              </span>
              <button
                type="button"
                onClick={() => openModalOnDay(todayPanchanga, 'calendar')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200/90 text-slate-700 text-[11px] font-bold hover:border-teal-300 hover:text-teal-900 transition shadow-2xs cursor-pointer"
              >
                <MapPin className="w-3 h-3 text-amber-600" />
                {selectedLocation.city}
              </button>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200/90 text-slate-700 text-[11px] font-bold shadow-2xs">
                <Sun className="w-3 h-3 text-amber-600" />
                {todayPanchanga.sunrise}
              </span>
            </div>

            <button
              type="button"
              onClick={() => openModalOnDay(todayPanchanga, 'details')}
              className="group flex items-center gap-3 text-left rounded-2xl bg-white border border-teal-200/70 hover:border-teal-400 shadow-2xs hover:shadow-sm transition px-3.5 py-2.5 cursor-pointer"
            >
              <span className="grid place-items-center w-9 h-9 rounded-xl bg-teal-800 text-amber-200 shrink-0">
                <Sparkles className="w-4 h-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-teal-700">Today</span>
                <span className="block text-sm font-extrabold text-slate-900 leading-snug line-clamp-2">{todayHighlight}</span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 shrink-0" />
            </button>
          </div>

          {/* Right: week strip + next ekadashi */}
          <div className="md:col-span-7 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold uppercase tracking-wider text-teal-900/80">This week</p>
              <button
                type="button"
                onClick={() => openModalOnDay(todayPanchanga, 'calendar')}
                className="inline-flex items-center gap-1 text-xs font-bold text-teal-800 bg-white hover:bg-teal-50 border border-teal-200 rounded-full px-3 py-1 transition shadow-2xs cursor-pointer"
              >
                Full calendar <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {weekDays.map((d) => {
                const isToday = d.dateStr === todayPanchanga.dateStr;
                return (
                  <button
                    key={d.dateStr}
                    type="button"
                    onClick={() => openModalOnDay(d, 'details')}
                    className={`flex flex-col items-center gap-1 rounded-2xl py-2.5 sm:py-3 transition cursor-pointer border ${
                      isToday
                        ? 'bg-teal-800 text-white border-teal-900 shadow-md'
                        : 'bg-white/90 text-slate-800 border-slate-200/80 hover:border-teal-300 hover:bg-white'
                    }`}
                  >
                    <span className={`text-[9px] sm:text-[10px] font-bold uppercase ${isToday ? 'text-teal-100' : 'text-slate-400'}`}>
                      {d.weekday.slice(0, 3)}
                    </span>
                    <span className="text-base sm:text-lg font-black leading-none">{d.day}</span>
                    <DayDots d={d} />
                  </button>
                );
              })}
            </div>

            {nextEkadashi && (
              <button
                type="button"
                onClick={() => openModalOnDay(nextEkadashi.day, 'details')}
                className="flex items-center justify-between gap-3 rounded-2xl bg-amber-50/90 border border-amber-200/90 hover:border-amber-300 px-3.5 py-2.5 text-left transition shadow-2xs cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 grid place-items-center w-9 h-9 rounded-xl bg-amber-100 text-amber-800 border border-amber-200/80">
                    <CalendarIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                      Next Ekādaśī · {nextEkadashi.label}
                    </p>
                    <p className="text-sm font-extrabold text-slate-900 truncate">{nextEkadashi.day.ekadashiName}</p>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-black text-amber-900 bg-white border border-amber-200 rounded-full px-3 py-1">
                  {new Date(nextEkadashi.day.dateStr + 'T00:00:00Z').toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    timeZone: 'UTC',
                  })}
                </span>
              </button>
            )}
          </div>
        </div>
      </section>
      {/* HERO_END */}

      {/* ───────────── Calendar Modal / Bottom Sheet ───────────── */}
      {calendarModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setCalendarModalOpen(false)}
        >
          <div
            className="w-full max-w-5xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden h-[90dvh] max-h-[90dvh] sm:h-[86vh] sm:max-h-[780px] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-teal-900 via-emerald-900 to-teal-950 px-3.5 py-3 sm:px-5 sm:py-4 text-white shrink-0">
              <div className="flex items-center justify-between gap-2 sm:gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/90 truncate">
                    Gaurābda {currentGaurabda} · {currentMasa}
                  </p>
                  <h2 className="text-base sm:text-lg font-black truncate">Vaiṣṇava Calendar</h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="hidden sm:flex items-center gap-1.5 bg-white/95 text-slate-800 rounded-xl px-2.5 py-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                    <select
                      aria-label="Select Timezone"
                      value={selectedLocation.tzOffsetMinutes}
                      onChange={(e) => handleTimezoneChange(Number(e.target.value))}
                      className="bg-transparent text-xs font-bold outline-none cursor-pointer max-w-[150px] truncate"
                    >
                      {VAISHNAVA_TIMEZONES.map((tz) => (
                        <option key={tz.offsetMinutes} value={tz.offsetMinutes}>{tz.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="hidden sm:flex items-center gap-1.5 bg-white/95 text-slate-800 rounded-xl px-2.5 py-1.5 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <select
                      aria-label="Select Location"
                      value={selectedLocation.id}
                      onChange={(e) => {
                        const found = VAISHNAVA_LOCATIONS.find((l) => l.id === e.target.value);
                        if (found) onSelectLocation(found);
                      }}
                      className="bg-transparent text-xs font-bold outline-none cursor-pointer max-w-[170px] truncate"
                    >
                      {locationsInTz.map((loc) => (
                        <option key={loc.id} value={loc.id}>{loc.city}, {loc.region}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCalendarModalOpen(false)}
                    className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0 transition-colors"
                    aria-label="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Mobile location & timezone row */}
              <div className="sm:hidden mt-2 grid grid-cols-2 gap-1.5">
                <div className="flex items-center gap-1 bg-white/95 text-slate-800 rounded-xl px-2 py-1.5 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <select
                    aria-label="Select Location"
                    value={selectedLocation.id}
                    onChange={(e) => {
                      const found = VAISHNAVA_LOCATIONS.find((l) => l.id === e.target.value);
                      if (found) onSelectLocation(found);
                    }}
                    className="bg-transparent text-[11px] font-bold outline-none cursor-pointer w-full min-w-0 truncate"
                  >
                    {locationsInTz.map((loc) => (
                      <option key={loc.id} value={loc.id}>{loc.city}, {loc.region}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1 bg-white/95 text-slate-800 rounded-xl px-2 py-1.5 min-w-0">
                  <Globe className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                  <select
                    aria-label="Select Timezone"
                    value={selectedLocation.tzOffsetMinutes}
                    onChange={(e) => handleTimezoneChange(Number(e.target.value))}
                    className="bg-transparent text-[11px] font-bold outline-none cursor-pointer w-full min-w-0 truncate"
                  >
                    {VAISHNAVA_TIMEZONES.map((tz) => (
                      <option key={tz.offsetMinutes} value={tz.offsetMinutes}>{tz.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Mobile segmented switch */}
            <div className="lg:hidden p-2 bg-slate-50 border-b border-slate-200 shrink-0">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70">
                {(['calendar', 'details'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setMobileTab(t)}
                    className={`py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                      mobileTab === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {t === 'calendar' ? 'Month' : `${selectedDay.day} ${MONTH_NAMES[selectedDay.month - 1].slice(0, 3)} · Details`}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-hidden">
              {/* Calendar pane */}
              <div
                className={`lg:col-span-5 flex-col min-h-0 overflow-hidden bg-white lg:border-r border-slate-200 ${
                  mobileTab === 'calendar' ? 'flex flex-1' : 'hidden lg:flex'
                }`}
              >
                <div className="px-3 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={handlePrevMonth} aria-label="Previous month"
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-sm font-black text-slate-900 min-w-[120px] text-center">
                      {MONTH_NAMES[viewMonth - 1]} {viewYear}
                    </span>
                    <button type="button" onClick={handleNextMonth} aria-label="Next month"
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer">
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={handleJumpToday}
                      className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold hover:bg-amber-200 cursor-pointer">
                      Today
                    </button>
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                      <button type="button" onClick={() => setViewMode('grid')} title="Grid"
                        className={`p-1.5 rounded-md cursor-pointer ${viewMode === 'grid' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>
                        <LayoutGrid className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => setViewMode('list')} title="List"
                        className={`p-1.5 rounded-md cursor-pointer ${viewMode === 'list' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>
                        <List className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {viewMode === 'grid' ? (
                  <div className="p-3 overflow-y-auto flex-1 min-h-0">
                    <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-slate-400 mb-1.5">
                      {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => <div key={i}>{w}</div>)}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {Array.from({ length: firstWeekdayOffset }).map((_, i) => <div key={`e-${i}`} />)}
                      {monthDays.map((d) => {
                        const isSelected = d.dateStr === selectedDay.dateStr;
                        const isToday = d.dateStr === todayPanchanga.dateStr;
                        return (
                          <button
                            key={d.dateStr}
                            type="button"
                            onClick={() => handleSelectDay(d)}
                            className={`aspect-square sm:aspect-auto sm:min-h-[56px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                              isSelected
                                ? 'bg-teal-800 text-white shadow-md'
                                : isToday
                                ? 'bg-amber-100 text-amber-950 ring-2 ring-amber-400'
                                : d.isEkadashi
                                ? 'bg-amber-50 text-slate-900 hover:bg-amber-100'
                                : 'bg-slate-50 text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            <span className="text-sm font-black leading-none">{d.day}</span>
                            <span className={`hidden sm:block text-[9px] font-semibold truncate max-w-full px-0.5 ${isSelected ? 'text-teal-100' : 'text-slate-500'}`}>
                              {d.tithiName}
                            </span>
                            <DayDots d={d} />
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-500">
                      <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-full bg-amber-400" />Ekādaśī</span>
                      <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-full bg-emerald-400" />Pāraṇa</span>
                      <span className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-full bg-rose-600" />Festival</span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="px-3 py-2 border-b border-slate-100 shrink-0">
                      <button
                        type="button"
                        onClick={() => setFilterOnlySpecial((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                          filterOnlySpecial ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        {filterOnlySpecial ? 'Showing: Ekādaśī & Festivals' : 'Only Ekādaśī & Festivals'}
                      </button>
                    </div>
                    <div className="overflow-y-auto flex-1 min-h-0 divide-y divide-slate-100">
                      {displayedListDays.map((d) => {
                        const isToday = d.dateStr === todayPanchanga.dateStr;
                        const isSelected = d.dateStr === selectedDay.dateStr;
                        return (
                          <button
                            key={d.dateStr}
                            type="button"
                            onClick={() => handleSelectDay(d)}
                            className={`w-full text-left px-3 py-2.5 flex items-center gap-3 transition cursor-pointer ${
                              isSelected ? 'bg-teal-50' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 text-sm font-black ${
                              d.isEkadashi ? 'bg-amber-400 text-slate-900' : isToday ? 'bg-teal-800 text-white' : 'bg-slate-100 text-slate-800'
                            }`}>
                              {d.day}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {d.tithiName} <span className="text-xs font-medium text-slate-400">· {d.paksha}</span>
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                {d.isEkadashi
                                  ? d.ekadashiName
                                  : d.paranaWindow
                                  ? `Pāraṇa ${d.paranaWindow}`
                                  : d.festivals[0]?.name || d.nakshatra}
                              </p>
                            </div>
                            <DayDots d={d} />
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Details pane */}
              <div
                className={`lg:col-span-7 bg-slate-50/60 p-4 sm:p-5 overflow-y-auto min-h-0 space-y-3 ${
                  mobileTab === 'details' ? 'flex-1' : 'hidden lg:block'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">
                      {selectedDay.day} {MONTH_NAMES[selectedDay.month - 1]}
                    </h3>
                    <p className="text-xs font-semibold text-slate-500">
                      {selectedDay.weekday} · {selectedDay.year} · Gaurābda {selectedDay.gaurabda}
                    </p>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-700">
                    <Moon className="w-3 h-3 text-indigo-600" /> {selectedDay.moonIllumination}%
                  </span>
                </div>

                {/* Quick facts – chips instead of paragraphs */}
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: 'Tithi', value: selectedDay.tithiName, sub: `ends ${selectedDay.tithiEndTime}`, icon: <CalendarIcon className="w-3.5 h-3.5" /> },
                    { label: 'Nakṣatra', value: selectedDay.nakshatra, sub: `ends ${selectedDay.nakshatraEndTime}`, icon: <Sparkles className="w-3.5 h-3.5" /> },
                    { label: 'Sunrise', value: selectedDay.sunrise, sub: selectedDay.masa, icon: <Sun className="w-3.5 h-3.5" /> },
                    { label: 'Sunset', value: selectedDay.sunset, sub: selectedDay.pakshaLabel, icon: <Sunset className="w-3.5 h-3.5" /> },
                  ].map((f) => (
                    <div key={f.label} className="rounded-xl bg-white border border-slate-200 p-2.5">
                      <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-700">
                        {f.icon}{f.label}
                      </div>
                      <p className="text-sm font-black text-slate-900 truncate mt-0.5">{f.value}</p>
                      <p className="text-[11px] text-slate-500 truncate">{f.sub}</p>
                    </div>
                  ))}
                </div>

                {selectedDay.isEkadashi && (
                  <div className="rounded-2xl bg-gradient-to-br from-amber-100 to-orange-50 border border-amber-300/70 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-black text-sm sm:text-base text-amber-950">{selectedDay.ekadashiName}</p>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500 text-white shrink-0">Fast</span>
                    </div>
                    <p className="text-xs sm:text-[13px] text-amber-900 leading-relaxed line-clamp-2">{selectedDay.ekadashiSignificance}</p>
                    {selectedDay.ekadashiKatha && (
                      <StoryBlock key={`ek-${selectedDay.dateStr}`} title="Ekādaśī Kathā" text={selectedDay.ekadashiKatha} tone="amber" />
                    )}
                  </div>
                )}

                {selectedDay.paranaWindow && (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 flex items-center gap-3">
                    <span className="grid place-items-center w-9 h-9 rounded-xl bg-emerald-500 text-white shrink-0">
                      <Clock className="w-4 h-4" />
                    </span>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Break fast (Pāraṇa)</p>
                      <p className="font-mono font-black text-sm text-emerald-900">{selectedDay.paranaWindow}</p>
                    </div>
                  </div>
                )}

                {selectedDay.festivals.map((f, i) => (
                  <div key={`${selectedDay.dateStr}-${i}`} className="rounded-2xl bg-white border border-rose-200/80 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-black text-sm sm:text-base text-slate-900">{f.name}</p>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 shrink-0">{f.category}</span>
                    </div>
                    <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed line-clamp-2">{f.significance}</p>
                    {f.katha && <StoryBlock title="Hari-Kathā" text={f.katha} tone="rose" />}
                    {f.fasting && <p className="text-[11px] font-bold text-rose-700">Fasting: {f.fasting}</p>}
                  </div>
                ))}

                <div className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">Sādhana for this tithi</p>
                  <p className="text-xs text-slate-500">Deity: <strong className="text-slate-800">{selectedDay.tithiDeity}</strong></p>
                  <p className="text-[13px] text-slate-700 leading-relaxed">{selectedDay.tithiSadhana}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}