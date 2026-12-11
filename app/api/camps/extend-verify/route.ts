import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { applyCampExtensionToRegistration } from '@/lib/camps/extension';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = body || {};

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        { success: false, error: 'Missing Razorpay verification parameters.' },
        { status: 400 }
      );
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      return NextResponse.json(
        { success: false, error: 'Razorpay secret is not configured.' },
        { status: 500 }
      );
    }

    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      return NextResponse.json(
        { success: false, error: 'Invalid payment signature.' },
        { status: 400 }
      );
    }

    const res = await applyCampExtensionToRegistration({
      orderId: String(razorpay_order_id),
      paymentId: String(razorpay_payment_id),
    });

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || 'Failed to apply camp extension.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      alreadyApplied: Boolean(res.alreadyApplied),
      registration: res.registration,
    });
  } catch (error: any) {
    console.error('[extend-verify] error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
