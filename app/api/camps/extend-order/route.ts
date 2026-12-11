import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import { computeCampExtensionCost, ensureCampExtensionSchema } from '@/lib/camps/extension';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const authUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!authUser?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const uRes = await query('SELECT id, name, email, phone FROM users WHERE id = $1 LIMIT 1', [authUser.id]);
    if (uRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'User profile not found' }, { status: 401 });
    }
    const dbUser = uRes.rows[0];
    const userEmail = (dbUser.email || authUser.email || '').trim().toLowerCase();
    const userPhone = String(dbUser.phone || '').replace(/\D/g, '').slice(-10);

    const body = await req.json();
    const {
      registrationId,
      firstMealDate,
      firstMealType,
      lastMealDate,
      lastMealType,
    } = body || {};

    if (!registrationId || !firstMealDate || !firstMealType || !lastMealDate || !lastMealType) {
      return NextResponse.json(
        { success: false, error: 'Missing required registrationId or meal date/type fields.' },
        { status: 400 }
      );
    }

    await ensureCampExtensionSchema();

    const regRes = await query(
      `SELECT * FROM camp_registrations WHERE id = $1 LIMIT 1`,
      [registrationId]
    );
    if (regRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Registration not found.' }, { status: 404 });
    }
    const reg = regRes.rows[0];

    // Ownership check: strictly only the owner of this registration can extend it
    const regEmail = (reg.email || '').trim().toLowerCase();
    const regSubEmail = (reg.submitted_by_email || '').trim().toLowerCase();
    const regWhatsapp = String(reg.whatsapp || '').replace(/\D/g, '').slice(-10);
    const regPocContact = String(reg.poc_contact || '').replace(/\D/g, '').slice(-10);

    const isOwner =
      (reg.submitted_by_user_id && reg.submitted_by_user_id === authUser.id) ||
      (userEmail && (regEmail === userEmail || regSubEmail === userEmail)) ||
      (userPhone && (regWhatsapp === userPhone || regPocContact === userPhone));

    if (!isOwner) {
      return NextResponse.json(
        { success: false, error: 'You are not authorized to extend this registration.' },
        { status: 403 }
      );
    }

    if (!reg.extension_allowed) {
      return NextResponse.json(
        { success: false, error: 'Date extension is not enabled for this pass. Please request Super Admin approval.' },
        { status: 403 }
      );
    }

    if (reg.is_cancelled) {
      return NextResponse.json(
        { success: false, error: 'Cannot extend a cancelled registration.' },
        { status: 400 }
      );
    }

    const campRes = await query('SELECT * FROM camps WHERE id = $1 LIMIT 1', [reg.camp_id]);
    if (campRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Camp not found.' }, { status: 404 });
    }
    const camp = campRes.rows[0];

    const breakdown = computeCampExtensionCost(camp, reg, {
      firstMealDate: String(firstMealDate),
      firstMealType: String(firstMealType),
      lastMealDate: String(lastMealDate),
      lastMealType: String(lastMealType),
    });

    if (breakdown.newCost.mealCount <= 0) {
      return NextResponse.json(
        { success: false, error: 'Invalid meal date/type selection. Last meal must be on or after first meal.' },
        { status: 400 }
      );
    }

    if (breakdown.extraBaseAmount <= 0 || breakdown.totalPayable <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Selected dates do not add any extra charges beyond your already paid pass.',
          breakdown,
        },
        { status: 400 }
      );
    }

    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return NextResponse.json(
        { success: false, error: 'Razorpay credentials are not configured on the server.' },
        { status: 500 }
      );
    }

    const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const amountPaise = Math.round(breakdown.totalPayable * 100);
    const receipt = `ext_${String(reg.id).slice(0, 8)}_${Date.now().toString().slice(-6)}`;

    const rzpOrder = await rzp.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        order_type: 'extension',
        camp_id: String(camp.id),
        registration_id: String(reg.id),
        participant_name: String(reg.participant_name || ''),
      },
    });

    const payerName = reg.participant_name || reg.poc_name || dbUser.name || 'Devotee';
    const payerEmail = reg.email || userEmail || '';
    const payerContact = reg.whatsapp || reg.poc_contact || dbUser.phone || '';

    const extensionMetadata = {
      registrationId: reg.id,
      firstMealDate: String(firstMealDate),
      firstMealType: String(firstMealType),
      lastMealDate: String(lastMealDate),
      lastMealType: String(lastMealType),
      newMealCost: breakdown.newCost.mealCost,
      newAccCost: breakdown.newCost.accCost,
      newAcCost: breakdown.newCost.acCost,
      newEntryCost: breakdown.newCost.entryCost,
      newTotalCost: breakdown.newTotalCost,
      extraBaseAmount: breakdown.extraBaseAmount,
      surchargePercent: breakdown.surchargePercent,
      surchargeAmount: breakdown.surchargeAmount,
      totalPayable: breakdown.totalPayable,
      daysOfStay: breakdown.newCost.daysOfStay,
      mealCount: breakdown.newCost.mealCount,
    };

    await query(
      `INSERT INTO camp_payment_orders (
        camp_id, order_id, payer_name, payer_email, payer_contact,
        amount, currency, status, booking_status,
        order_type, extension_registration_id, extension_metadata,
        created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, 'INR', 'created', 'pending', 'extension', $7, $8::jsonb, NOW(), NOW())`,
      [
        camp.id,
        rzpOrder.id,
        payerName,
        payerEmail,
        payerContact,
        breakdown.totalPayable,
        reg.id,
        JSON.stringify(extensionMetadata),
      ]
    );

    return NextResponse.json({
      success: true,
      orderId: rzpOrder.id,
      keyId,
      amount: breakdown.totalPayable,
      amountPaise,
      currency: 'INR',
      campTitle: camp.title,
      payerName,
      payerEmail,
      payerContact,
      breakdown,
    });
  } catch (error: any) {
    console.error('[extend-order] error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to create extension order' },
      { status: 500 }
    );
  }
}
