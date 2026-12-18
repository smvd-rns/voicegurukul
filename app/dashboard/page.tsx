'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/providers/AuthProvider';
import { fetchSadhanaHistory } from '@/lib/api/sadhana-client';
import { getUserMessages } from '@/lib/supabase/messages';
import { SadhanaReport, Message } from '@/types';
import {
  BookOpen, TrendingUp, Calendar, Zap, ArrowRight, Heart,
  Sparkles, CheckCircle2, Flame, Tent, Clock, Info, X, ChevronRight,
  Share2, Award, Quote
} from 'lucide-react';
import { parseISO } from 'date-fns';
import Link from 'next/link';
import { getEventsForUser } from '@/lib/actions/events';
import { ManagedEvent } from '@/types';
import MembershipCard from './components/MembershipCard';
import VaisnavaCalendarSection from './components/VaisnavaCalendarSection';
import { getDailySloka, DailySloka } from '@/lib/data/daily-slokas';
import {
  getNextEkadashi,
  getTodaysVaishnavaEvent,
  getUpcomingVaishnavaEvents,
  VaishnavaEvent,
  NextEkadashiInfo
} from '@/lib/data/vaishnava-calendar';
import {
  VAISHNAVA_LOCATIONS,
  VaisnavaLocation,
  findNextEkadashiForLocation,
  getLocationToday,
} from '@/lib/utils/vaisnava-panchanga';
import toast from 'react-hot-toast';

export default function DashboardPage() {
  const { userData } = useAuth();
  const [recentReports, setRecentReports] = useState<SadhanaReport[]>([]);
  const [unreadMessages, setUnreadMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [greeting, setGreeting] = useState('Welcome');
  const [events, setEvents] = useState<ManagedEvent[]>([]);
  const [slokaOpen, setSlokaOpen] = useState(false);

  // Spiritual Data
  const [dailySloka, setDailySloka] = useState<DailySloka | null>(null);
  const [nextEkadashi, setNextEkadashi] = useState<NextEkadashiInfo | null>(null);
  const [todaysEvent, setTodaysEvent] = useState<VaishnavaEvent | null>(null);
  const [upcomingEvents, setUpcomingEvents] = useState<VaishnavaEvent[]>([]);
  const [selectedEventModal, setSelectedEventModal] = useState<VaishnavaEvent | null>(null);

  // Location & Timezone-aware Vaisnava Calendar state
  const [selectedLocation, setSelectedLocation] = useState<VaisnavaLocation>(() => VAISHNAVA_LOCATIONS[0]);

  useEffect(() => {
    let cancelled = false;
    async function loadSavedCalendarLocation() {
      try {
        // 1. Instant local cache
        const savedId = localStorage.getItem('vg_vaisnava_location_id');
        if (savedId) {
          const found = VAISHNAVA_LOCATIONS.find((l) => l.id === savedId);
          if (found && !cancelled) setSelectedLocation(found);
        } else {
          const browserOffsetMin = -new Date().getTimezoneOffset();
          const tzMatch = VAISHNAVA_LOCATIONS.find((l) => l.tzOffsetMinutes === browserOffsetMin);
          if (tzMatch && !cancelled) setSelectedLocation(tzMatch);
        }

        // 2. Authoritative user profile preference from PostgreSQL DB
        const res = await fetch('/api/users/calendar-preference');
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.locationId && !cancelled) {
            const dbLoc = VAISHNAVA_LOCATIONS.find((l) => l.id === json.locationId);
            if (dbLoc) {
              setSelectedLocation(dbLoc);
              localStorage.setItem('vg_vaisnava_location_id', dbLoc.id);
            }
          }
        }
      } catch {
        // ignore network/localStorage errors
      }
    }
    loadSavedCalendarLocation();
    return () => { cancelled = true; };
  }, []);

  const handleSelectLocation = (loc: VaisnavaLocation) => {
    setSelectedLocation(loc);
    try {
      localStorage.setItem('vg_vaisnava_location_id', loc.id);
    } catch {
      // ignore
    }
    fetch('/api/users/calendar-preference', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locationId: loc.id }),
    }).catch(() => {});
  };

  const todayPanchanga = getLocationToday(selectedLocation);
  const locationNextEkadashi = findNextEkadashiForLocation(selectedLocation);

  useEffect(() => {
    const now = new Date();
    const hour = now.getHours();
    if (hour < 12) setGreeting('Good Morning');
    else if (hour < 18) setGreeting('Good Afternoon');
    else setGreeting('Good Evening');

    setDailySloka(getDailySloka(now));
    setNextEkadashi(getNextEkadashi(now));
    setTodaysEvent(getTodaysVaishnavaEvent(now));
    setUpcomingEvents(getUpcomingVaishnavaEvents(4, now));
  }, []);

  useEffect(() => {
    const loadData = async () => {
      if (userData) {
        setLoading(true);
        const [reports, messages, fetchedEvents] = await Promise.all([
          fetchSadhanaHistory(30),
          getUserMessages(userData.id, 10),
          getEventsForUser({
            userId: userData.id,
            ashram: userData.hierarchy?.ashram,
            role: String(Array.isArray(userData.role) ? userData.role[0] : userData.role),
            temple: userData.hierarchy?.temple || userData.currentTemple,
            center: userData.hierarchy?.center || userData.currentCenter,
            voiceGroup: userData.bv_group,
            completedCamps: Object.entries(userData)
              .filter(([key, val]) => key.startsWith('camp') && val === true)
              .map(([key]) => key),
            allLocations: [
              userData.hierarchy?.center,
              userData.hierarchy?.currentCenter,
              userData.hierarchy?.parentCenter,
              userData.hierarchy?.temple,
              userData.hierarchy?.currentTemple,
              userData.hierarchy?.parentTemple,
              userData.currentCenter,
              userData.parentCenter,
              userData.currentTemple,
              userData.parentTemple
            ].filter(Boolean) as string[],
          })
        ]);

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const activeEvents = (fetchedEvents as any[]).filter((event: any) => {
          const dateToUse = event.eventDate || event.createdAt;
          if (!dateToUse) return false;
          const eventDate = new Date(dateToUse);
          return eventDate >= today;
        });

        setRecentReports(reports);
        setUnreadMessages((messages as any[]).filter((m: any) => !m.readBy?.includes(userData.id)));
        setEvents(activeEvents);
        setLoading(false);
      }
    };
    loadData();
  }, [userData]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-4 border-amber-500 border-t-transparent"></div>
      </div>
    );
  }

  const todayStr = new Date().toISOString().split('T')[0];
  const todayReport = recentReports.find(r => {
    const reportDate = typeof r.date === 'string' ? r.date.split('T')[0] : (r.date as Date).toISOString().split('T')[0];
    return reportDate === todayStr;
  });

  // Calculate Streak
  let streak = 0;
  if (recentReports.length > 0) {
    const sorted = [...recentReports].sort((a, b) => {
      const da = typeof a.date === 'string' ? a.date.split('T')[0] : (a.date as Date).toISOString().split('T')[0];
      const db = typeof b.date === 'string' ? b.date.split('T')[0] : (b.date as Date).toISOString().split('T')[0];
      return db.localeCompare(da);
    });
    let currentCheckDate = new Date();
    const firstDateStr = typeof sorted[0].date === 'string' ? sorted[0].date.split('T')[0] : (sorted[0].date as Date).toISOString().split('T')[0];
    if (firstDateStr !== todayStr) {
      currentCheckDate.setDate(currentCheckDate.getDate() - 1);
    }

    for (const report of sorted) {
      const reportDateStr = typeof report.date === 'string' ? report.date.split('T')[0] : (report.date as Date).toISOString().split('T')[0];
      const checkDateStr = currentCheckDate.toISOString().split('T')[0];

      if (reportDateStr === checkDateStr) {
        streak++;
        currentCheckDate.setDate(currentCheckDate.getDate() - 1);
      } else {
        break;
      }
    }
  }

  const handleCopySloka = () => {
    if (!dailySloka) return;
    const text = `📖 *${dailySloka.reference}*\n\n"${dailySloka.sanskrit}"\n\n_${dailySloka.translation}_\n\n✨ *Reflection:* ${dailySloka.reflection}\n\nShared via VOICE Gurukul`;
    navigator.clipboard.writeText(text);
    toast.success('Sloka copied to clipboard! Share with devotees.');
  };

  const firstName = userData?.name?.split(' ')[0] || 'Devotee';

  const quickTiles = [
    {
      href: '/dashboard/sadhana',
      label: 'Sadhana',
      value: todayReport ? 'Done' : 'Pending',
      icon: todayReport ? CheckCircle2 : BookOpen,
      tint: todayReport ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
      dot: !todayReport,
    },
    {
      href: '/dashboard/sadhana/progress',
      label: 'Streak',
      value: `${streak} ${streak === 1 ? 'day' : 'days'}`,
      icon: Flame,
      tint: 'bg-orange-100 text-orange-700',
      dot: false,
    },
    {
      href: '/dashboard/events',
      label: 'Gatherings',
      value: String(events.length),
      icon: Calendar,
      tint: 'bg-teal-100 text-teal-800',
      dot: events.filter((e) => !e.userResponse).length > 0,
    },
    {
      href: '/dashboard/camp',
      label: 'Camps',
      value: 'Register',
      icon: Tent,
      tint: 'bg-stone-100 text-stone-700',
      dot: false,
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-1 sm:px-4 py-2 space-y-4 sm:space-y-6">
      {/* 1. Single calendar hero (greeting + today + week + next Ekadashi) */}
      <VaisnavaCalendarSection
        selectedLocation={selectedLocation}
        onSelectLocation={handleSelectLocation}
        todayPanchanga={todayPanchanga}
        nextEkadashi={locationNextEkadashi}
        greeting={greeting}
        userName={firstName}
      />

      {/* 2. Quick actions: compact mobile tiles, horizontal cards on tablet/laptop */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3.5">
        {quickTiles.map((t) => {
          const Icon = t.icon;
          return (
            <Link
              key={t.label}
              href={t.href}
              className="relative flex flex-col md:flex-row items-center md:text-left text-center gap-1.5 md:gap-3 rounded-2xl bg-white border border-slate-200/80 shadow-2xs hover:shadow-md hover:border-teal-300 hover:-translate-y-0.5 transition px-1.5 py-3 md:px-4 md:py-3.5 min-w-0"
            >
              {t.dot && <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-500" />}
              <span className={`grid place-items-center w-10 h-10 rounded-xl shrink-0 ${t.tint}`}>
                <Icon className="w-5 h-5" />
              </span>
              <span className="min-w-0 w-full">
                <span className="block text-[11px] sm:text-sm font-extrabold text-slate-900 leading-tight truncate">
                  {t.label}
                </span>
                <span className="block text-[10px] sm:text-xs font-semibold text-slate-500 leading-tight truncate mt-0.5">
                  {t.value}
                </span>
              </span>
            </Link>
          );
        })}
      </div>

      {/* 3. Content grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5 items-start">
        <div className="lg:col-span-2 space-y-4 sm:space-y-5">
          {/* Sloka of the day */}
          {dailySloka && (
            <section className="rounded-3xl bg-white border border-teal-200/75 shadow-xs p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="grid place-items-center w-9 h-9 rounded-xl bg-teal-800 text-amber-200 shrink-0 shadow-2xs">
                    <BookOpen className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-teal-800">Sloka of the day</p>
                    <p className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">{dailySloka.reference}</p>
                  </div>
                </div>
                <button
                  onClick={handleCopySloka}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200/70 text-xs font-bold transition cursor-pointer"
                  title="Copy to share"
                  aria-label="Share sloka"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Share</span>
                </button>
              </div>

              {/* Clean verse plaque: non-italic so IAST diacritics render crisply */}
              <div className="mt-3.5 rounded-2xl bg-gradient-to-br from-[#F3F8F6] to-[#FCF8F1] border border-teal-100/90 px-2.5 sm:px-4 py-3 sm:py-3.5 text-center space-y-1.5">
                {dailySloka.sanskrit
                  .split(/\s*\|\|\s*|\s*\|\s*/)
                  .filter(Boolean)
                  .map((line, i, arr) => (
                    <p
                      key={i}
                      className="text-[12px] min-[400px]:text-[13px] sm:text-[15.5px] font-semibold text-teal-950 leading-snug sm:leading-relaxed text-balance"
                    >
                      {line}
                      {i < arr.length - 1 ? ' |' : ' ||'}
                    </p>
                  ))}
              </div>

              <p className="mt-3 text-[13px] sm:text-sm text-slate-700 leading-relaxed">
                {dailySloka.translation}
              </p>

              <div className="mt-3 pt-2.5 border-t border-slate-100">
                <button
                  onClick={() => setSlokaOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 hover:text-teal-950 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  <span>{slokaOpen ? 'Hide daily reflection' : 'Read daily reflection'}</span>
                  <ChevronRight className={`w-3.5 h-3.5 transition-transform ${slokaOpen ? 'rotate-90' : ''}`} />
                </button>
                {slokaOpen && (
                  <p className="mt-2 text-[13px] text-teal-950 bg-amber-50/70 border border-amber-200/70 rounded-xl px-3.5 py-2.5 leading-relaxed">
                    {dailySloka.reflection}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Recent sadhana */}
          <section className="rounded-3xl bg-white border border-slate-200/80 shadow-xs p-4 sm:p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-teal-700" /> Recent sadhana
              </h2>
              <Link
                href="/dashboard/sadhana/progress"
                className="text-xs font-bold text-teal-800 hover:text-teal-950 inline-flex items-center gap-1"
              >
                View all <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {recentReports.length > 0 ? (
              <ul className="space-y-2.5">
                {recentReports.slice(0, 4).map((report, idx) => {
                  const soul = report.soulPercent || 0;
                  const body = report.bodyPercent || 0;
                  const date = typeof report.date === 'string' ? parseISO(report.date) : report.date;
                  return (
                    <li key={idx} className="flex items-center gap-3 rounded-2xl bg-slate-50/90 border border-slate-100 px-3 py-2.5">
                      <div className="shrink-0 w-11 text-center leading-none">
                        <div className="text-base font-black text-slate-900">{date.getDate()}</div>
                        <div className="text-[10px] font-bold uppercase text-slate-500 mt-0.5">
                          {date.toLocaleString('default', { month: 'short' })}
                        </div>
                      </div>
                      <div className="flex-1 grid grid-cols-2 gap-3 min-w-0">
                        {[
                          { l: 'Soul', v: soul, bar: 'from-amber-400 to-amber-600' },
                          { l: 'Body', v: body, bar: 'from-teal-500 to-emerald-600' },
                        ].map((m) => (
                          <div key={m.l} className="min-w-0">
                            <div className="flex justify-between text-[10px] font-bold uppercase text-slate-500">
                              <span>{m.l}</span>
                              <span className="text-slate-800">{m.v.toFixed(0)}%</span>
                            </div>
                            <div className="mt-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div className={`h-full rounded-full bg-gradient-to-r ${m.bar}`} style={{ width: `${m.v}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="text-center py-6">
                <span className="mx-auto grid place-items-center w-12 h-12 rounded-2xl bg-amber-100 text-amber-700">
                  <BookOpen className="w-6 h-6" />
                </span>
                <p className="mt-2 text-sm font-extrabold text-slate-900">Start your sadhana journey</p>
                <p className="text-xs text-slate-500 mb-3">Record rounds, reading and hearing daily.</p>
                <Link
                  href="/dashboard/sadhana"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 text-white text-xs font-black shadow-xs"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Submit today&apos;s sadhana
                </Link>
              </div>
            )}
          </section>
        </div>

        {/* Right column: membership */}
        <div className="lg:sticky lg:top-4">
          <MembershipCard />
        </div>
      </div>
    </div>
  );
}
