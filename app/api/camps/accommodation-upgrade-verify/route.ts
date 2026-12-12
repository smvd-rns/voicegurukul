import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import Razorpay from 'razorpay';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import {
  applyAccommodationUpgrade,
  computeAccommodationUpgradePlan,
  loadAndAuthorizeAccommodationBatch,
} from '@/lib/camps/accommodation-upgrade';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const authUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!authUser?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const {
      batchId,
      attendees,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = body || {};

    if (!batchId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json({ success: false, error: 'Missing Razorpay payment verification fields.' }, { status: 400 });
    }

    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return NextResponse.json({ success: false, error: 'Razorpay credentials not configured.' }, { status: 500 });
    }

    // 1. Anti-replay: Ensure this Razorpay payment ID has never been used before
    const replayRes = await query(
      `SELECT id FROM camp_registrations WHERE payment_id = $1 OR upgrade_transaction_ref = $1 LIMIT 1`,
      [razorpay_payment_id]
    );
    if (replayRes.rows.length > 0) {
      return NextResponse.json({ success: false, error: 'This payment ID has already been applied.' }, { status: 409 });
    }

    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      return NextResponse.json({ success: false, error: 'Invalid payment signature.' }, { status: 400 });
    }

    const loaded = await loadAndAuthorizeAccommodationBatch(batchId, authUser);
    if (!loaded.ok) {
      return NextResponse.json({ success: false, error: loaded.error }, { status: loaded.status });
    }

    const plan = await computeAccommodationUpgradePlan(loaded.camp, loaded.rows, attendees || []);
    if (!plan.ok) {
      return NextResponse.json({ success: false, error: plan.error }, { status: 400 });
    }

    // 2. Verify actual captured/authorized amount on Razorpay matches server-computed totalPayable
    const surchargePercent = Number(
      loaded.camp?.payment_config?.surcharge_percent ??
      loaded.camp?.online_payment_surcharge_percent ??
      0
    );
    const surchargeAmount = surchargePercent > 0 && plan.totalRemaining > 0
      ? Math.round((plan.totalRemaining * surchargePercent) / 100)
      : 0;
    const expectedTotalPayable = Math.round(plan.totalRemaining + surchargeAmount);

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const payment = await razorpay.payments.fetch(razorpay_payment_id);
    if (payment.order_id && payment.order_id !== razorpay_order_id) {
      return NextResponse.json({ success: false, error: 'Order ID mismatch for this payment.' }, { status: 400 });
    }
    if (payment.status !== 'captured' && payment.status !== 'authorized') {
      return NextResponse.json({ success: false, error: 'Payment is not captured or authorized.' }, { status: 400 });
    }
    const paidInr = Number(payment.amount || 0) / 100;
    if (paidInr + 1 < expectedTotalPayable) {
      return NextResponse.json(
        { success: false, error: `Paid amount (₹${paidInr}) is less than required balance (₹${expectedTotalPayable}).` },
        { status: 400 }
      );
    }

    const updatedRows = await applyAccommodationUpgrade({
      camp: loaded.camp,
      items: plan.items,
      upgradePaymentMethod: 'RAZORPAY',
      upgradePaymentStatus: 'completed',
      upgradeTransactionRef: razorpay_payment_id,
      upgradeTransactionDate: new Date().toISOString().split('T')[0],
    });

    const primaryStillPending = updatedRows.some((r: any) => r.payment_status === 'processing');

    return NextResponse.json({
      success: true,
      remainingAmount: plan.totalRemaining,
      updatedCount: updatedRows.length,
      message: primaryStillPending
        ? 'Balance paid & accommodation updated to CV Floor! Passes will be emailed as soon as Accounts verifies your original IDT/ITT transfer.'
        : 'Balance paid & accommodation updated to CV Floor! Digital passes have been dispatched.',
    });
  } catch (err: any) {
    console.error('[POST /api/camps/accommodation-upgrade-verify] error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Verification failed' }, { status: 500 });
  }
}
