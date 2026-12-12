import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';

const ALLOWED_ATTEMPT_STATUSES = new Set(['failed', 'attempted']);

export async function POST(req: NextRequest) {
  try {
    const rateLimit = await checkRateLimit(req, null, {
      action: 'camp_record_payment_attempt',
      limit: 20,
      windowMs: 10 * 60 * 1000,
      blockDurationMs: 15 * 60 * 1000,
    });
    if (rateLimit.blocked) {
      return NextResponse.json({ error: rateLimit.message || 'Too many requests' }, { status: 429 });
    }
    const {
      orderId,
      paymentId,
      status, // 'failed' | 'attempted'
      errorCode,
      errorMessage,
    } = await req.json();

    if (!orderId && !paymentId) {
      return NextResponse.json({ error: 'Order ID or Payment ID is required' }, { status: 400 });
    }

    const safeStatus = ALLOWED_ATTEMPT_STATUSES.has(String(status || '').toLowerCase())
      ? String(status).toLowerCase()
      : 'failed';

    if (orderId) {
      await query(
        `UPDATE camp_payment_orders 
         SET 
           status = COALESCE($1, status),
           payment_id = COALESCE($2, payment_id),
           error_code = COALESCE($3, error_code),
           error_message = COALESCE($4, error_message),
           updated_at = NOW()
         WHERE order_id = $5
           AND COALESCE(LOWER(status), '') NOT IN ('paid', 'captured', 'completed')`,
        [safeStatus, paymentId || null, errorCode || null, errorMessage || null, orderId]
      );
    } else if (paymentId) {
      await query(
        `UPDATE camp_payment_orders 
         SET 
           status = COALESCE($1, status),
           error_code = COALESCE($2, error_code),
           error_message = COALESCE($3, error_message),
           updated_at = NOW()
         WHERE payment_id = $4
           AND COALESCE(LOWER(status), '') NOT IN ('paid', 'captured', 'completed')`,
        [safeStatus, errorCode || null, errorMessage || null, paymentId]
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('Error in record-payment-attempt:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

