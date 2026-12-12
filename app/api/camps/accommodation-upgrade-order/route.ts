import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import {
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
    const { batchId, attendees } = body || {};
    if (!batchId) {
      return NextResponse.json({ success: false, error: 'batchId is required' }, { status: 400 });
    }

    const loaded = await loadAndAuthorizeAccommodationBatch(batchId, authUser);
    if (!loaded.ok) {
      return NextResponse.json({ success: false, error: loaded.error }, { status: loaded.status });
    }

    const plan = await computeAccommodationUpgradePlan(loaded.camp, loaded.rows, attendees || []);
    if (!plan.ok) {
      return NextResponse.json({ success: false, error: plan.error }, { status: 400 });
    }

    if (plan.totalRemaining <= 0) {
      return NextResponse.json(
        { success: false, error: 'No remaining balance to pay. You can submit the accommodation update directly.' },
        { status: 400 }
      );
    }

    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return NextResponse.json({ success: false, error: 'Razorpay credentials are not configured.' }, { status: 500 });
    }

    const surchargePercent = Number(
      loaded.camp?.payment_config?.surcharge_percent ??
      loaded.camp?.online_payment_surcharge_percent ??
      0
    );
    const surchargeAmount = surchargePercent > 0 && plan.totalRemaining > 0
      ? Math.round((plan.totalRemaining * surchargePercent) / 100)
      : 0;
    const totalPayable = Math.round(plan.totalRemaining + surchargeAmount);

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const amountPaise = Math.round(totalPayable * 100);
    const shortBatch = String(batchId).replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);

    const order = await razorpay.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: `accupg_${shortBatch}_${Date.now().toString().slice(-6)}`,
      notes: {
        type: 'camp_accommodation_upgrade',
        batchId: String(batchId),
        campId: String(loaded.camp.id),
        remainingAmount: String(plan.totalRemaining),
        surchargePercent: String(surchargePercent),
        surchargeAmount: String(surchargeAmount),
        totalPayable: String(totalPayable),
      },
    });

    return NextResponse.json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
      remainingAmount: plan.totalRemaining,
      surchargePercent,
      surchargeAmount,
      totalPayable,
    });
  } catch (err: any) {
    console.error('[POST /api/camps/accommodation-upgrade-order] error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Failed to create order' }, { status: 500 });
  }
}
