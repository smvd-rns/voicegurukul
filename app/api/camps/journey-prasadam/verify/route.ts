import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import Razorpay from 'razorpay';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import {
  ensureJourneyPrasadamSchema,
  formatSlotTimeRange,
  JourneyPrasadamItem,
  JourneyPrasadamOrderItem,
  JourneyPrasadamSlot,
} from '@/lib/camps/journey-prasadam';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const authUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!authUser?.id) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    await ensureJourneyPrasadamSchema();

    const body = await req.json();
    const {
      campId,
      pocName,
      centerName,
      phone,
      email,
      slotId,
      items,
      customFieldValues,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = body || {};

    if (!campId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json({ success: false, error: 'Missing Razorpay verification fields.' }, { status: 400 });
    }

    const existingRes = await query(
      'SELECT * FROM public.camp_journey_prasadam_orders WHERE razorpay_payment_id = $1 LIMIT 1',
      [razorpay_payment_id]
    );
    if (existingRes.rows.length > 0) {
      if (String(existingRes.rows[0].user_id) !== String(authUser.id)) {
        return NextResponse.json({ success: false, error: 'Payment ID already claimed.' }, { status: 403 });
      }
      return NextResponse.json({
        success: true,
        alreadyRecorded: true,
        order: existingRes.rows[0],
      });
    }

    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return NextResponse.json({ success: false, error: 'Razorpay credentials are not configured.' }, { status: 500 });
    }

    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const sigBuf = Buffer.from(String(razorpay_signature), 'utf8');
    const expBuf = Buffer.from(expectedSignature, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return NextResponse.json({ success: false, error: 'Invalid payment signature.' }, { status: 400 });
    }

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    if (payment.order_id && payment.order_id !== razorpay_order_id) {
      return NextResponse.json({ success: false, error: 'Payment does not match order.' }, { status: 400 });
    }
    if (payment.status !== 'captured' && payment.status !== 'authorized') {
      return NextResponse.json({ success: false, error: `Payment is not completed (status: ${payment.status}).` }, { status: 400 });
    }
    const paidPaise = Number(payment.amount) || 0;

    const [campRes, cfgRes] = await Promise.all([
      query('SELECT id, payment_config FROM camps WHERE id = $1', [campId]),
      query('SELECT * FROM public.camp_journey_prasadam_configs WHERE camp_id = $1', [campId]),
    ]);

    if (campRes.rows.length === 0 || cfgRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Camp or Journey Prasadam config not found.' }, { status: 404 });
    }

    const camp = campRes.rows[0];
    const cfg = cfgRes.rows[0];
    const slots: JourneyPrasadamSlot[] = Array.isArray(cfg.slots) ? cfg.slots : [];
    const selectedSlot = slots.find((s) => s.id === slotId);
    const slotDate = selectedSlot?.date || '';
    const slotTime = selectedSlot ? formatSlotTimeRange(selectedSlot) : '';

    const configItems: JourneyPrasadamItem[] = Array.isArray(cfg.items) ? cfg.items : [];
    const itemMap = new Map(configItems.map((i) => [i.id, i]));
    const requestedItems: Array<{ itemId: string; quantity: number }> = Array.isArray(items) ? items : [];

    const resolvedItems: JourneyPrasadamOrderItem[] = [];
    let baseAmount = 0;
    let totalMealCount = 0;

    for (const reqItem of requestedItems) {
      const qty = Math.max(0, Math.floor(Number(reqItem.quantity) || 0));
      if (qty <= 0) continue;
      const cfgItem = itemMap.get(reqItem.itemId);
      if (!cfgItem) continue;
      const subtotal = Number(cfgItem.price) * qty;
      resolvedItems.push({
        itemId: cfgItem.id,
        name: cfgItem.name,
        price: Number(cfgItem.price),
        quantity: qty,
        subtotal,
      });
      baseAmount += subtotal;
      totalMealCount += qty;
    }

    const surchargePercent = Number(camp.payment_config?.surcharge_percent ?? 0);
    const surchargeAmount =
      surchargePercent > 0 && baseAmount > 0 ? Math.round((baseAmount * surchargePercent) / 100) : 0;
    const totalPaid = Math.round(baseAmount + surchargeAmount);

    let resolvedTemple = '';
    try {
      const uRes = await query(
        `SELECT current_temple, parent_temple, hierarchy FROM public.users WHERE id = $1`,
        [authUser.id]
      );
      if (uRes.rows[0]) {
        const u = uRes.rows[0];
        resolvedTemple =
          u.current_temple ||
          u.parent_temple ||
          u.hierarchy?.currentTemple ||
          u.hierarchy?.parentTemple ||
          '';
      }
    } catch { }

    // Update pending record created at create-order time if it exists; verify ownership & paid amount
    const existingPendingRes = await query(
      `SELECT id, total_paid, user_id, camp_id FROM public.camp_journey_prasadam_orders
       WHERE razorpay_order_id = $1 LIMIT 1`,
      [razorpay_order_id]
    );

    if (existingPendingRes.rows.length > 0) {
      const pendingRow = existingPendingRes.rows[0];
      if (String(pendingRow.user_id) !== String(authUser.id) || String(pendingRow.camp_id) !== String(campId)) {
        return NextResponse.json({ success: false, error: 'Order does not belong to this user or camp.' }, { status: 403 });
      }
      const expectedPaise = Math.round(Number(pendingRow.total_paid || 0) * 100);
      if (paidPaise + 100 < expectedPaise) {
        return NextResponse.json({ success: false, error: 'Paid amount is less than the order total.' }, { status: 400 });
      }
      const pendingRes = await query(
        `UPDATE public.camp_journey_prasadam_orders
         SET payment_status = 'completed',
             razorpay_payment_id = $2,
             razorpay_signature = $3,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [pendingRow.id, razorpay_payment_id, razorpay_signature]
      );
      return NextResponse.json({
        success: true,
        order: pendingRes.rows[0],
      });
    }

    // Fallback insert path: verify server-calculated amount matches paid Razorpay amount
    const fallbackExpectedPaise = Math.round(totalPaid * 100);
    if (totalMealCount <= 0 || paidPaise + 100 < fallbackExpectedPaise) {
      return NextResponse.json({ success: false, error: 'Paid amount does not match calculated meal total.' }, { status: 400 });
    }

    const insertRes = await query(
      `INSERT INTO public.camp_journey_prasadam_orders (
        camp_id, user_id, poc_name, center_name, temple_name, phone, email,
        slot_id, slot_date, slot_time, collection_location,
        items, total_meal_count, custom_field_values,
        base_amount, surcharge_percent, surcharge_amount, total_paid,
        payment_method, payment_status, razorpay_order_id, razorpay_payment_id, razorpay_signature
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12::jsonb, $13, $14::jsonb,
        $15, $16, $17, $18,
        'RAZORPAY', 'completed', $19, $20, $21
      ) RETURNING *`,
      [
        campId,
        authUser.id,
        String(pocName || '').trim() || 'Devotee',
        String(centerName || '').trim(),
        String(resolvedTemple || '').trim(),
        String(phone || '').trim(),
        String(email || authUser.email || '').trim(),
        String(slotId || ''),
        slotDate,
        slotTime,
        String(cfg.collection_location || '').trim(),
        JSON.stringify(resolvedItems),
        totalMealCount,
        JSON.stringify(customFieldValues && typeof customFieldValues === 'object' ? customFieldValues : {}),
        baseAmount,
        surchargePercent,
        surchargeAmount,
        totalPaid,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      ]
    );

    return NextResponse.json({
      success: true,
      order: insertRes.rows[0],
    });
  } catch (err: any) {
    console.error('[POST /api/camps/journey-prasadam/verify] error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Verification failed' }, { status: 500 });
  }
}
