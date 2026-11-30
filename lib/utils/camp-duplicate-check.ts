/**
 * Helper utilities for detecting duplicate camp registrations.
 * Accurately differentiates between:
 * 1) Truly duplicate devotees (same attendee trying to register for the same camp track twice).
 * 2) Different devotees who happen to share a POC contact (e.g., center manager's email or phone in bulk registration).
 */

export function normalizeNameTokens(name: string): string[] {
  return (name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export function cleanPhone10(phone: string | number | null | undefined): string {
  if (!phone) return '';
  return String(phone).replace(/[^0-9]/g, '').slice(-10);
}

export function cleanEmail(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase();
}

/**
 * Determines whether two attendee identities refer to the same physical person.
 */
export function isSameDevotee(
  name1: string,
  email1: string,
  phone1: string,
  name2: string,
  email2: string,
  phone2: string
): boolean {
  const norm1 = (name1 || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
  const norm2 = (name2 || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();

  if (!norm1 || !norm2) return false;

  const p1 = cleanPhone10(phone1);
  const p2 = cleanPhone10(phone2);
  const samePhone = p1.length >= 10 && p2.length >= 10 && p1 === p2;

  const e1 = cleanEmail(email1);
  const e2 = cleanEmail(email2);
  const sameEmail = Boolean(e1 && e2 && e1 === e2);

  // 1. Exact string match on full normalized name
  if (norm1 === norm2) {
    return true;
  }

  const tokens1 = normalizeNameTokens(name1);
  const tokens2 = normalizeNameTokens(name2);

  if (tokens1.length === 0 || tokens2.length === 0) return false;

  // Find intersection of name words
  const commonTokens = tokens1.filter((t) => tokens2.includes(t));
  const hasSubstantialNameOverlap = commonTokens.length > 0;

  // 2. Names have overlapping tokens AND (same phone or same email) -> same person
  // e.g. "Pavan Avhad" vs "Pavan Vilasrao Avhad" with same phone/email
  if (hasSubstantialNameOverlap && (samePhone || sameEmail)) {
    return true;
  }

  // 3. If one full name completely contains the other (e.g. "Pavan" vs "Pavan Avhad")
  if ((norm1.includes(norm2) || norm2.includes(norm1)) && (samePhone || sameEmail)) {
    return true;
  }

  // 4. If names share 2 or more substantial tokens (e.g. First and Last name match), even if contact differs
  if (commonTokens.length >= 2) {
    return true;
  }

  // Otherwise, if names have zero significant tokens in common (e.g. "Tukaram Chavan" vs "Pavan Avhad"),
  // they are different devotees sharing a POC contact point (manager/center).
  return false;
}

/**
 * Checks for internal duplicate entries within a single submitted batch.
 */
export function checkBatchInternalDuplicates(entries: any[]): { hasDuplicate: boolean; errorMessage?: string } {
  if (!Array.isArray(entries) || entries.length <= 1) {
    return { hasDuplicate: false };
  }

  for (let i = 0; i < entries.length; i++) {
    const entryA = entries[i];
    const nameA = entryA.participant_name || entryA.participantName || entryA.poc_name || 'Participant';
    const trackA = (entryA.camp_track || entryA.campTrack || '').trim().toLowerCase();
    const emailA = entryA.email || '';
    const phoneA = entryA.whatsapp || entryA.phone || '';

    if (!trackA) continue;

    for (let j = i + 1; j < entries.length; j++) {
      const entryB = entries[j];
      const nameB = entryB.participant_name || entryB.participantName || entryB.poc_name || 'Participant';
      const trackB = (entryB.camp_track || entryB.campTrack || '').trim().toLowerCase();
      const emailB = entryB.email || '';
      const phoneB = entryB.whatsapp || entryB.phone || '';

      if (trackA === trackB && isSameDevotee(nameA, emailA, phoneA, nameB, emailB, phoneB)) {
        return {
          hasDuplicate: true,
          errorMessage: `Duplicate entry in batch: "${nameA}" is listed more than once for the "${entryA.camp_track || entryA.campTrack}" track.`,
        };
      }
    }
  }

  return { hasDuplicate: false };
}

/**
 * Queries database to check if a devotee is already registered for this camp track.
 */
export async function findExistingCampTrackRegistration(
  dbQuery: (sql: string, params: any[]) => Promise<any>,
  campId: string,
  campTrack: string,
  participantName: string,
  email: string,
  phone: string
): Promise<any | null> {
  const cleanTrack = (campTrack || '').trim().toLowerCase();
  if (!campId || !cleanTrack || !participantName) return null;

  const p10 = cleanPhone10(phone);
  const em = cleanEmail(email);
  const normName = participantName.trim().toLowerCase();

  const conds: string[] = ['camp_id = $1', 'LOWER(camp_track) = $2', 'is_cancelled IS NOT TRUE', "payment_status != 'failed'"];
  const params: any[] = [campId, cleanTrack];

  const orConds: string[] = [];

  // Match condition 1: Exact or trimmed normalized name match
  params.push(normName);
  orConds.push(`LOWER(TRIM(participant_name)) = $${params.length}`);

  // Match condition 2: Email match if provided
  if (em) {
    params.push(em);
    orConds.push(`LOWER(email) = $${params.length}`);
  }

  // Match condition 3: Phone match if provided
  if (p10.length >= 10) {
    params.push(p10);
    orConds.push(`RIGHT(whatsapp, 10) = $${params.length}`);
  }

  const sql = `
    SELECT id, participant_name, email, whatsapp, camp_track, payment_status, is_cancelled
    FROM camp_registrations
    WHERE ${conds.join(' AND ')}
      AND (${orConds.join(' OR ')})
    LIMIT 20
  `;

  const res = await dbQuery(sql, params);
  if (!res || !res.rows || res.rows.length === 0) {
    return null;
  }

  // Iterate candidate rows and check with intelligent devotee matcher
  for (const row of res.rows) {
    if (isSameDevotee(participantName, em, p10, row.participant_name, row.email, row.whatsapp)) {
      return row;
    }
  }

  return null;
}
