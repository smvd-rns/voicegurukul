import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import { sendCampTransferPendingPocEmail } from '@/lib/utils/email';
import { ensureAccommodationCorrectionSchema, getAlreadyPaidAmount } from '@/lib/camps/accommodation-correction';
import { calculateDynamicCampCost } from '@/lib/camp-cost';

export const dynamic = 'force-dynamic';

async function ensureCorrectionCols() {
  try {
    await query(`
      ALTER TABLE camp_registrations
        ADD COLUMN IF NOT EXISTS correction_requested BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS correction_reason TEXT,
        ADD COLUMN IF NOT EXISTS correction_requested_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS correction_requested_by TEXT,
        ADD COLUMN IF NOT EXISTS submitted_by_user_id TEXT,
        ADD COLUMN IF NOT EXISTS submitted_by_email TEXT
    `);
  } catch (e) {
    console.warn('[resubmit-correction] schema check warning:', e);
  }
}

export async function GET(req: NextRequest) {
  try {
    const authUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!authUser?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    await ensureCorrectionCols();
    await ensureAccommodationCorrectionSchema();

    const uRes = await query('SELECT email, phone FROM users WHERE id = $1', [authUser.id]);
    const dbUser = uRes.rows[0] || {};
    const userEmail = (dbUser.email || authUser.email || '').trim().toLowerCase();
    const userPhone = (dbUser.phone || '').replace(/\D/g, '').slice(-10);

    if (!userEmail && !userPhone) {
      return NextResponse.json({ success: true, batches: [] });
    }

    const res = await query(
      `SELECT 
         r.id, r.camp_id, r.group_id, r.poc_name, r.poc_contact, r.email,
         r.participant_name, r.whatsapp, r.voice_name, r.parent_temple,
         r.participant_type, r.camp_track, r.accommodation,
         r.first_meal_date, r.first_meal_type, r.last_meal_date, r.last_meal_type,
         r.meal_cost, r.acc_cost, r.ac_cost, r.late_fee, r.entry_cost, r.discount_amount,
         r.payment_method, r.payment_status, r.total_cost, r.original_paid_amount,
         r.transaction_ref, r.transaction_date, r.payment_screenshot_url,
         r.deduction_source, r.passcode, r.correction_requested, r.correction_type, r.correction_reason,
         r.correction_requested_at, r.created_at,
         c.title AS camp_title, c.slug AS camp_slug,
         c.start_date AS camp_start_date, c.end_date AS camp_end_date,
         c.meal_pricing AS camp_meal_pricing, c.accommodation_pricing AS camp_accommodation_pricing,
         c.special_waivers AS camp_special_waivers, c.payment_config AS camp_payment_config
       FROM camp_registrations r
       JOIN camps c ON c.id = r.camp_id
       WHERE r.correction_requested = true
         AND (r.payment_status = 'processing' OR r.correction_type = 'accommodation')
         AND COALESCE(r.is_cancelled, false) = false
         AND (
           r.submitted_by_user_id = $3
           OR ($1 <> '' AND (LOWER(TRIM(COALESCE(r.submitted_by_email, ''))) = $1 OR LOWER(TRIM(r.email)) = $1))
           OR ($2 <> '' AND (
             RIGHT(REGEXP_REPLACE(COALESCE(r.poc_contact, ''), '[^0-9]', '', 'g'), 10) = $2
             OR RIGHT(REGEXP_REPLACE(COALESCE(r.whatsapp, ''), '[^0-9]', '', 'g'), 10) = $2
           ))
         )
       ORDER BY r.correction_requested_at DESC NULLS LAST, r.created_at DESC`,
      [userEmail, userPhone, authUser.id]
    );

    const batchMap = new Map<string, any>();
    for (const row of res.rows) {
      const key = row.group_id || row.id;
      if (!batchMap.has(key)) {
        batchMap.set(key, {
          batchId: key,
          campId: row.camp_id,
          campTitle: row.camp_title,
          campSlug: row.camp_slug,
          paymentMethod: row.payment_method,
          paymentStatus: row.payment_status,
          correctionType: row.correction_type || 'payment',
          correctionReason: row.correction_reason || 'Please review and update your transfer details.',
          correctionRequestedAt: row.correction_requested_at,
          pocName: row.poc_name || '',
          pocContact: row.poc_contact || '',
          transactionRef: row.transaction_ref || '',
          transactionDate: row.transaction_date || '',
          paymentScreenshotUrl: row.payment_screenshot_url || '',
          deductionSource: row.deduction_source || '',
          passcode: row.passcode || '',
          paymentConfig: row.camp_payment_config || {},
          totalAmount: 0,
          alreadyPaidTotal: 0,
          attendees: [],
        });
      }
      const b = batchMap.get(key)!;
      const paid = getAlreadyPaidAmount(row);
      b.totalAmount += Number(row.total_cost) || 0;
      b.alreadyPaidTotal += paid;

      // Compute exact CV Floor cost for this attendee so UI can show exact delta
      const campObj: any = {
        id: row.camp_id,
        start_date: row.camp_start_date,
        end_date: row.camp_end_date,
        meal_pricing: row.camp_meal_pricing || [],
        accommodation_pricing: row.camp_accommodation_pricing || {},
        special_waivers: row.camp_special_waivers || {},
      };
      const cvCalc = calculateDynamicCampCost(campObj, {
        firstMealDate: row.first_meal_date || '',
        firstMealType: row.first_meal_type || '',
        lastMealDate: row.last_meal_date || '',
        lastMealType: row.last_meal_type || '',
        accommodation: 'Yes',
        participantType: row.participant_type || 'Guest',
        campTrack: row.camp_track || '',
      }, false);

      const oldAccCost = Math.max(0, Number(row.acc_cost) || 0);
      const cvDifference = Math.max(0, cvCalc.accCost - oldAccCost);

      b.attendees.push({
        id: row.id,
        participantName: row.participant_name || '',
        whatsapp: row.whatsapp || '',
        email: row.email || '',
        voiceName: row.voice_name || '',
        parentTemple: row.parent_temple || '',
        accommodation: row.accommodation || 'OUTSIDE',
        firstMealDate: row.first_meal_date || '',
        lastMealDate: row.last_meal_date || '',
        daysOfStay: cvCalc.daysOfStay || 0,
        mealCost: Math.max(0, Number(row.meal_cost) || 0),
        oldAccCost,
        acCost: Math.max(0, Number(row.ac_cost) || 0),
        lateFee: Math.max(0, Number(row.late_fee) || 0),
        entryCost: Math.max(0, Number(row.entry_cost) || 0),
        discountAmount: Math.max(0, Number(row.discount_amount) || 0),
        alreadyPaid: paid,
        cvTotalCost: paid + cvDifference,
        cvAccCost: cvCalc.accCost,
        cvDifference,
      });
    }

    return NextResponse.json({ success: true, batches: Array.from(batchMap.values()) });
  } catch (err: any) {
    console.error('[GET /api/camps/resubmit-correction] error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const authUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!authUser?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized: Login required' }, { status: 401 });
    }

    await ensureCorrectionCols();
    await ensureAccommodationCorrectionSchema();

    const body = await req.json();
    const {
      batchId,
      pocName,
      pocContact,
      transactionRef,
      transactionDate,
      paymentScreenshotUrl,
      deductionSource,
      attendees,
    } = body;

    if (!batchId) {
      return NextResponse.json({ success: false, error: 'batchId is required' }, { status: 400 });
    }

    const uRes = await query('SELECT email, phone, role FROM users WHERE id = $1', [authUser.id]);
    const dbUser = uRes.rows[0] || {};
    const userEmail = (dbUser.email || authUser.email || '').trim().toLowerCase();
    const userPhone = (dbUser.phone || '').replace(/\D/g, '').slice(-10);

    // Fetch target rows in this batch
    const existingRes = await query(
      `SELECT r.*, c.title AS camp_title
       FROM camp_registrations r
       JOIN camps c ON c.id = r.camp_id
       WHERE (r.group_id = $1 OR r.id::text = $1)
         AND r.payment_status = 'processing'
         AND COALESCE(r.is_cancelled, false) = false`,
      [batchId]
    );

    if (existingRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Pending registration batch not found.' }, { status: 404 });
    }

    // Verify ownership by submitter ID, submitter email, email, or phone
    const isOwner = existingRes.rows.some((r: any) => {
      if (r.submitted_by_user_id && String(r.submitted_by_user_id) === String(authUser.id)) return true;
      const rSubEmail = (r.submitted_by_email || '').trim().toLowerCase();
      const rEmail = (r.email || '').trim().toLowerCase();
      const rPoc = (r.poc_contact || '').replace(/\D/g, '').slice(-10);
      const rWa = (r.whatsapp || '').replace(/\D/g, '').slice(-10);
      return (userEmail && (rSubEmail === userEmail || rEmail === userEmail)) || (userPhone && (rPoc === userPhone || rWa === userPhone));
    });

    if (!isOwner) {
      return NextResponse.json({ success: false, error: 'Forbidden: You can only edit your own submitted batch.' }, { status: 403 });
    }

    const firstRow = existingRes.rows[0];
    const pm = String(firstRow.payment_method || '').toUpperCase();
    const isItt = pm === 'INTER_TEMPLE_TRANSFER' || pm === 'ITT';

    const cleanRef = String(transactionRef || '').trim();
    const cleanDate = String(transactionDate || '').trim();
    const cleanScreenshot = String(paymentScreenshotUrl || '').trim();
    const cleanPocName = String(pocName || firstRow.poc_name || '').trim();
    const cleanPocContact = String(pocContact || firstRow.poc_contact || '').trim();
    const cleanDeduction = String(deductionSource || firstRow.deduction_source || '').trim();

    if (isItt) {
      if (!cleanRef || cleanRef.length < 4) {
        return NextResponse.json({ success: false, error: 'Valid Transaction Reference / UTR is required.' }, { status: 400 });
      }
      if (!cleanScreenshot || (!cleanScreenshot.startsWith('https://') && !cleanScreenshot.startsWith('/'))) {
        return NextResponse.json({ success: false, error: 'Valid payment screenshot URL is required.' }, { status: 400 });
      }
      const dupCheck = await query(
        `SELECT id FROM camp_registrations
         WHERE camp_id = $1
           AND LOWER(TRIM(transaction_ref)) = LOWER(TRIM($2))
           AND COALESCE(group_id, id::text) <> $3
           AND id::text <> $3
           AND COALESCE(is_cancelled, false) = false
           AND payment_status NOT IN ('rejected', 'failed')
         LIMIT 1`,
        [firstRow.camp_id, cleanRef, batchId]
      );
      if (dupCheck.rows.length > 0) {
        return NextResponse.json({
          success: false,
          error: `UTR "${cleanRef}" is already used by another active registration in this camp.`
        }, { status: 400 });
      }
    }

    // Update batch-level payment & POC details in place (never changing accommodation, meal dates, or counts!)
    await query(
      `UPDATE camp_registrations
       SET
         poc_name = COALESCE(NULLIF($1, ''), poc_name),
         poc_contact = COALESCE(NULLIF($2, ''), poc_contact),
         transaction_ref = COALESCE(NULLIF($3, ''), transaction_ref),
         transaction_date = COALESCE(NULLIF($4, ''), transaction_date),
         payment_screenshot_url = COALESCE(NULLIF($5, ''), payment_screenshot_url),
         deduction_source = COALESCE(NULLIF($6, ''), deduction_source),
         correction_requested = false,
         correction_reason = NULL,
         updated_at = NOW()
       WHERE (group_id = $7 OR id::text = $7)
         AND payment_status = 'processing'
         AND COALESCE(is_cancelled, false) = false`,
      [cleanPocName, cleanPocContact, cleanRef, cleanDate, cleanScreenshot, cleanDeduction, batchId]
    );

    // Update basic attendee details (name, phone, email, center, temple) if provided
    if (Array.isArray(attendees)) {
      const validIds = new Set(existingRes.rows.map((r: any) => String(r.id)));
      for (const att of attendees) {
        if (!att?.id || !validIds.has(String(att.id))) continue;
        await query(
          `UPDATE camp_registrations
           SET
             participant_name = COALESCE(NULLIF($1, ''), participant_name),
             whatsapp = COALESCE(NULLIF($2, ''), whatsapp),
             email = COALESCE(NULLIF($3, ''), email),
             voice_name = COALESCE(NULLIF($4, ''), voice_name),
             parent_temple = COALESCE(NULLIF($5, ''), parent_temple),
             updated_at = NOW()
           WHERE id = $6`,
          [
            String(att.participantName || '').trim(),
            String(att.whatsapp || '').trim(),
            String(att.email || '').trim().toLowerCase(),
            String(att.voiceName || '').trim(),
            String(att.parentTemple || '').trim(),
            att.id,
          ]
        );
      }
    }

    // Notify POC that resubmission is back under review
    const pocEmail = (firstRow.email || userEmail || '').trim().toLowerCase();
    if (pocEmail && pocEmail.includes('@')) {
      const totalAmount = existingRes.rows.reduce((s: number, r: any) => s + (Number(r.total_cost) || 0), 0);
      sendCampTransferPendingPocEmail({
        pocEmail,
        pocName: cleanPocName || 'Coordinator',
        campTitle: firstRow.camp_title || 'Camp Retreat',
        participantCount: existingRes.rows.length,
        totalAmount,
        paymentMethod: firstRow.payment_method || 'IDT',
        transactionRef: cleanRef || undefined,
      }).catch(e => console.warn('[resubmit-correction] confirmation email error:', e));
    }

    return NextResponse.json({
      success: true,
      message: 'Details updated and resubmitted for account verification. All accommodation and prasadam counts remain preserved.'
    });
  } catch (err: any) {
    console.error('[POST /api/camps/resubmit-correction] error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal error' }, { status: 500 });
  }
}
