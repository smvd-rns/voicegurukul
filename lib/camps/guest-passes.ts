import { parseMealDayToIso } from '@/lib/camp-cost';

export interface CampGuestPass {
  id: string;
  camp_id: string | null;
  camp_title?: string | null;
  guest_name: string;
  valid_from: string; // YYYY-MM-DD
  valid_to: string;   // YYYY-MM-DD
  allowed_meals: string[];
  notes: string | null;
  is_active: boolean;
  meals_served: Record<string, string | { served_at: string; camp_id?: string | null }>;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Normalizes a scanner meal date string (e.g. "2026-12-24" or "24 - Dec") into YYYY-MM-DD.
 */
export function normalizeToIsoDate(
  dateInput: string,
  campStartDate?: string | Date | null,
  campEndDate?: string | Date | null
): string | null {
  const clean = (dateInput || '').trim();
  if (!clean) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return clean;
  }
  const parsed = parseMealDayToIso(
    { date: clean, label: clean, breakfast: 0, lunch: 0, dinner: 0 },
    campStartDate ? String(campStartDate) : undefined
  );
  if (parsed && /^\d{4}-\d{2}-\d{2}$/.test(parsed)) {
    return parsed;
  }
  return null;
}

/**
 * Formats YYYY-MM-DD into a readable Indian date label like "24 Dec 2026".
 */
export function formatGuestDateLabel(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
