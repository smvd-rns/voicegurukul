import { query } from '@/lib/db';
import { calculateDynamicCampCost } from '@/lib/camp-cost';
import { verifyCampAccommodationCapacity } from '@/lib/utils/camp-capacity';
import {
  ensureAccommodationCorrectionSchema,
  getAlreadyPaidAmount,
  isPassReleaseEligible,
} from '@/lib/camps/accommodation-correction';
import { sendCampDevoteeWelcomeAccountEmail } from '@/lib/utils/email';

export interface AttendeeAccommodationChoice {
  id: string;
  accommodation: string; // 'Yes' (CV Floor) | 'No' (Day Scholar) | 'OUTSIDE'
}

export async function loadAndAuthorizeAccommodationBatch(
  batchId: string,
  authUser: { id: string; email?: string | null }
) {
  await ensureAccommodationCorrectionSchema();

  const uRes = await query('SELECT email, phone, role FROM users WHERE id = $1 LIMIT 1', [authUser.id]);
  const dbUser = uRes.rows[0] || {};
  const userEmail = (dbUser.email || authUser.email || '').trim().toLowerCase();
  const userPhone = String(dbUser.phone || '').replace(/\D/g, '').slice(-10);

  const existingRes = await query(
    `SELECT r.*, c.title AS camp_title
     FROM camp_registrations r
     JOIN camps c ON c.id = r.camp_id
     WHERE (r.group_id = $1 OR r.id::text = $1)
       AND r.correction_requested = true
       AND r.correction_type = 'accommodation'
       AND COALESCE(r.is_cancelled, false) = false`,
    [batchId]
  );

  if (existingRes.rows.length === 0) {
    return { ok: false as const, status: 404, error: 'No active accommodation correction found for this batch.' };
  }

  const rows = existingRes.rows;
  const isOwner = rows.some((r: any) => {
    const rSubId = r.submitted_by_user_id;
    const rSubEmail = (r.submitted_by_email || '').trim().toLowerCase();
    const rEmail = (r.email || '').trim().toLowerCase();
    const rPocPhone = String(r.poc_contact || '').replace(/\D/g, '').slice(-10);
    const rWa = String(r.whatsapp || '').replace(/\D/g, '').slice(-10);
    return (
      (rSubId && rSubId === authUser.id) ||
      (userEmail && (rSubEmail === userEmail || rEmail === userEmail)) ||
      (userPhone && (rPocPhone === userPhone || rWa === userPhone)) ||
      ['super_admin', 'admin'].includes(String(dbUser.role || '').toLowerCase())
    );
  });

  if (!isOwner) {
    return { ok: false as const, status: 403, error: 'You are not authorized to update this registration batch.' };
  }

  const campRes = await query('SELECT * FROM camps WHERE id = $1 LIMIT 1', [rows[0].camp_id]);
  if (campRes.rows.length === 0) {
    return { ok: false as const, status: 404, error: 'Camp not found.' };
  }

  return { ok: true as const, rows, camp: campRes.rows[0] };
}

export async function computeAccommodationUpgradePlan(
  camp: any,
  rows: any[],
  choices: AttendeeAccommodationChoice[]
) {
  const choiceMap = new Map<string, string>();
  for (const c of choices || []) {
    if (c?.id) {
      choiceMap.set(String(c.id), c.accommodation || 'Yes');
    }
  }

  const items: Array<{
    row: any;
    newAccommodation: string;
    newAccCost: number;
    newTotalCost: number;
    alreadyPaid: number;
    difference: number;
  }> = [];

  const incomingCvEntries: any[] = [];
  let totalRemaining = 0;

  for (const row of rows) {
    const requestedAcc = choiceMap.get(String(row.id)) || 'Yes';
    const normalizedAcc =
      requestedAcc === 'Yes' || requestedAcc.toLowerCase().includes('cv')
        ? 'Yes'
        : requestedAcc === 'No'
          ? 'No'
          : row.accommodation || 'OUTSIDE';

    const calc = calculateDynamicCampCost(
      camp,
      {
        firstMealDate: row.first_meal_date || '',
        firstMealType: row.first_meal_type || '',
        lastMealDate: row.last_meal_date || '',
        lastMealType: row.last_meal_type || '',
        accommodation: normalizedAcc,
        participantType: row.participant_type || 'Guest',
        campTrack: row.camp_track || '',
      },
      false
    );

    const oldAccCost = Math.max(0, Number(row.acc_cost) || 0);
    const newAccCost = normalizedAcc === 'Yes' ? calc.accCost : 0;
    const alreadyPaid = getAlreadyPaidAmount(row);
    // Only charge the accommodation difference so late_fee, entry_cost/misc, meals, and discounts already paid are never double-charged or lost.
    const difference = Math.max(0, newAccCost - oldAccCost);
    const newTotalCost = alreadyPaid + difference;
    totalRemaining += difference;

    if (normalizedAcc === 'Yes' && String(row.accommodation || '').toLowerCase() !== 'yes') {
      incomingCvEntries.push({
        ...row,
        accommodation: 'Yes',
        firstMealDate: row.first_meal_date,
        lastMealDate: row.last_meal_date,
      });
    }

    items.push({
      row,
      newAccommodation: normalizedAcc,
      newAccCost,
      newTotalCost,
      alreadyPaid,
      difference,
    });
  }

  if (incomingCvEntries.length > 0) {
    const capCheck = await verifyCampAccommodationCapacity(query, camp, incomingCvEntries);
    if (!capCheck.ok) {
      return { ok: false as const, error: capCheck.error || 'CV Floor accommodation capacity exceeded.' };
    }
  }

  return { ok: true as const, items, totalRemaining };
}

export async function applyAccommodationUpgrade(params: {
  camp: any;
  items: Array<{
    row: any;
    newAccommodation: string;
    newAccCost: number;
    newTotalCost: number;
    alreadyPaid: number;
    difference: number;
  }>;
  upgradePaymentMethod: 'RAZORPAY' | 'IDT' | 'INTER_TEMPLE_TRANSFER' | 'NONE';
  upgradePaymentStatus: 'completed' | 'processing' | 'none';
  upgradeTransactionRef?: string | null;
  upgradeTransactionDate?: string | null;
  upgradeScreenshotUrl?: string | null;
  upgradeDeductionSource?: string | null;
}) {
  const {
    camp,
    items,
    upgradePaymentMethod,
    upgradePaymentStatus,
    upgradeTransactionRef = null,
    upgradeTransactionDate = null,
    upgradeScreenshotUrl = null,
    upgradeDeductionSource = null,
  } = params;

  const updatedRows: any[] = [];

  for (const item of items) {
    const { row, newAccommodation, newAccCost, newTotalCost, alreadyPaid, difference } = item;
    const isStillOutside = newAccommodation !== 'Yes' && newAccommodation !== 'No';

    const res = await query(
      `UPDATE camp_registrations
       SET
         accommodation = $1,
         acc_cost = $2,
         total_cost = $3,
         original_paid_amount = COALESCE(original_paid_amount, $4),
         is_waiting_list = $5,
         accommodation_status = $6,
         correction_requested = false,
         correction_type = NULL,
         correction_reason = NULL,
         upgrade_payment_status = CASE WHEN $7 > 0 THEN $8 ELSE NULL END,
         upgrade_payment_method = CASE WHEN $7 > 0 THEN $9 ELSE NULL END,
         upgrade_amount = $7,
         upgrade_transaction_ref = CASE WHEN $7 > 0 THEN $10 ELSE NULL END,
         upgrade_transaction_date = CASE WHEN $7 > 0 THEN $11 ELSE NULL END,
         upgrade_payment_screenshot_url = CASE WHEN $7 > 0 THEN $12 ELSE NULL END,
         upgrade_deduction_source = CASE WHEN $7 > 0 THEN $13 ELSE NULL END,
         upgrade_verified_at = CASE WHEN $7 > 0 AND $8 = 'completed' THEN NOW() ELSE upgrade_verified_at END,
         updated_at = NOW()
       WHERE id = $14
       RETURNING *`,
      [
        newAccommodation,
        newAccCost,
        newTotalCost,
        alreadyPaid,
        isStillOutside,
        isStillOutside ? 'pending_outside' : 'approved',
        difference,
        upgradePaymentStatus,
        upgradePaymentMethod,
        upgradeTransactionRef,
        upgradeTransactionDate,
        upgradeScreenshotUrl,
        upgradeDeductionSource,
        row.id,
      ]
    );
    if (res.rows[0]) {
      updatedRows.push(res.rows[0]);
    }
  }

  // Release passes only for devotees whose primary payment AND upgrade balance are completed
  for (const reg of updatedRows) {
    if (!isPassReleaseEligible(reg)) continue;
    const rawEmail = (reg.email || '').trim().toLowerCase();
    if (!rawEmail) continue;

    sendCampDevoteeWelcomeAccountEmail({
      userEmail: rawEmail,
      userName: reg.participant_name || 'Participant',
      campTitle: camp.title || 'Camp Retreat',
      trackName: reg.camp_track || 'Standard Track',
      centerName: reg.current_center || reg.voice_name || 'Central VOICE',
      templeName: reg.current_temple || reg.parent_temple || 'ISKCON NVCC • PUNE',
      isExistingAccount: true,
      emailInstructions: camp.email_instructions || undefined,
      emailLinks: camp.email_links || undefined,
      registrationId: reg.id,
      userPhone: reg.whatsapp || '',
      campStartDate: camp.start_date,
      campEndDate: camp.end_date,
      venue: camp.venue,
      mealInfo: {
        firstMealDate: reg.first_meal_date,
        firstMealType: reg.first_meal_type,
        lastMealDate: reg.last_meal_date,
        lastMealType: reg.last_meal_type,
        dinnerType: reg.dinner_type,
        accommodation: reg.accommodation,
      },
    }).catch((err) => console.warn('[applyAccommodationUpgrade] Pass email error:', err));
  }

  return updatedRows;
}
