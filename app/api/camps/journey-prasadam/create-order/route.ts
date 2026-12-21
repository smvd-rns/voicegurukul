import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import {
  ensureJourneyPrasadamSchema,
  formatSlotTimeRange,
  JourneyPrasadamCustomField,
  JourneyPrasadamItem,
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
      slotId,
      items,
      customFieldValues,
    } = body || {};

    if (!campId || !pocName?.trim() || !phone?.trim() || !slotId) {
      return NextResponse.json(
        { success: false, error: 'Camp, POC Name, Phone Number, and Slot Time are required.' },
        { status: 400 }
      );
    }

    const [campRes, cfgRes] = await Promise.all([
      query('SELECT id, title, slug, payment_config FROM camps WHERE id = $1', [campId]),
      query('SELECT * FROM public.camp_journey_prasadam_configs WHERE camp_id = $1', [campId]),
    ]);

    if (campRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Camp not found' }, { status: 404 });
    }

    const camp = campRes.rows[0];
    const cfg = cfgRes.rows[0];
    if (!cfg || !cfg.is_enabled) {
      return NextResponse.json(
        { success: false, error: 'Journey Prasadam booking is not currently enabled for this camp.' },
        { status: 400 }
      );
    }

    const slots: JourneyPrasadamSlot[] = Array.isArray(cfg.slots) ? cfg.slots : [];
    const selectedSlot = slots.find((s) => s.id === slotId && s.isActive !== false);
    if (!selectedSlot) {
      return NextResponse.json({ success: false, error: 'Selected collection slot is unavailable.' }, { status: 400 });
    }

    const configItems: JourneyPrasadamItem[] = Array.isArray(cfg.items) ? cfg.items : [];
    const itemMap = new Map(configItems.filter((i) => i.isActive !== false).map((i) => [i.id, i]));

    const requestedItems: Array<{ itemId: string; quantity: number }> = Array.isArray(items) ? items : [];
    const resolvedItems: Array<{ itemId: string; name: string; price: number; quantity: number; subtotal: number }> = [];
    let baseAmount = 0;
    let totalMealCount = 0;

    for (const reqItem of requestedItems) {
      const rawQty = Number(reqItem.quantity);
      const qty = Number.isFinite(rawQty) ? Math.min(10000, Math.max(0, Math.floor(rawQty))) : 0;
      if (qty <= 0) continue;
      const cfgItem = itemMap.get(reqItem.itemId);
      if (!cfgItem) {
        return NextResponse.json({ success: false, error: 'One or more selected meal items are invalid.' }, { status: 400 });
      }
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

    if (totalMealCount <= 0 || baseAmount <= 0) {
      return NextResponse.json({ success: false, error: 'Please select at least 1 meal item.' }, { status: 400 });
    }

    const customFields: JourneyPrasadamCustomField[] = Array.isArray(cfg.custom_fields) ? cfg.custom_fields : [];
    const cfValues = customFieldValues && typeof customFieldValues === 'object' ? customFieldValues : {};
    for (const cf of customFields) {
      if (cf.required) {
        const val = cfValues[cf.id];
        if (val === undefined || val === null || String(val).trim() === '') {
          return NextResponse.json(
            { success: false, error: `Please fill required field: ${cf.label}` },
            { status: 400 }
          );
        }
      }
    }

    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return NextResponse.json({ success: false, error: 'Razorpay credentials are not configured.' }, { status: 500 });
    }

    const surchargePercent = Number(camp.payment_config?.surcharge_percent ?? 0);
    const surchargeAmount =
      surchargePercent > 0 && baseAmount > 0 ? Math.round((baseAmount * surchargePercent) / 100) : 0;
    const totalPayable = Math.round(baseAmount + surchargeAmount);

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

    const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'voicegurukul.com';
    const proto = req.headers.get('x-forwarded-proto') || 'https';
    const resolvedWebsite = `${proto}://${host}/camps/${camp.slug || ''}`;

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const shortCamp = String(campId).replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
    const order = await razorpay.orders.create({
      amount: Math.round(totalPayable * 100),
      currency: 'INR',
      receipt: `jp_${shortCamp}_${Date.now().toString().slice(-6)}`,
      notes: {
        payment_for: `Journey Prasadam - ${String(camp.title || '').trim()}`.substring(0, 100),
        website: String(resolvedWebsite).substring(0, 120),
        payer_name: String(pocName).trim().substring(0, 100),
        payer_email: String(authUser.email || '').trim().substring(0, 100),
        payer_contact: String(phone).trim().substring(0, 50),
        camp_id: String(campId),
      },
    });

    // Save pending order record before opening Razorpay so deducted payments can always be recovered

    await query(
      `INSERT INTO public.camp_journey_prasadam_orders (
        camp_id, user_id, poc_name, center_name, temple_name, phone, email,
        slot_id, slot_date, slot_time, collection_location,
        items, total_meal_count, custom_field_values,
        base_amount, surcharge_percent, surcharge_amount, total_paid,
        payment_method, payment_status, razorpay_order_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12::jsonb, $13, $14::jsonb,
        $15, $16, $17, $18,
        'RAZORPAY', 'pending', $19
      )`,
      [
        campId,
        authUser.id,
        String(pocName).trim(),
        String(centerName || '').trim(),
        String(resolvedTemple || '').trim(),
        String(phone).trim(),
        String(authUser.email || '').trim(),
        String(slotId),
        selectedSlot.date,
        formatSlotTimeRange(selectedSlot),
        String(cfg.collection_location || '').trim(),
        JSON.stringify(resolvedItems),
        totalMealCount,
        JSON.stringify(cfValues),
        baseAmount,
        surchargePercent,
        surchargeAmount,
        totalPayable,
        order.id,
      ]
    );

    return NextResponse.json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
      baseAmount,
      surchargePercent,
      surchargeAmount,
      totalPayable,
      totalMealCount,
    });
  } catch (err: any) {
    console.error('[POST /api/camps/journey-prasadam/create-order] error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Failed to create order' }, { status: 500 });
  }
}
