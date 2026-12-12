import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import {
  applyAccommodationUpgrade,
  computeAccommodationUpgradePlan,
  loadAndAuthorizeAccommodationBatch,
} from '@/lib/camps/accommodation-upgrade';
import { sendCampTransferPendingPocEmail } from '@/lib/utils/email';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const authUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!authUser?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized: Login required' }, { status: 401 });
    }

    const body = await req.json();
    const {
      batchId,
      attendees, // [{ id, accommodation }]
      paymentMethod, // 'IDT' | 'INTER_TEMPLE_TRANSFER' | 'NONE'
      transactionRef,
      transactionDate,
      paymentScreenshotUrl,
      deductionSource,
      idtPasscode,
    } = body || {};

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

    if (plan.totalRemaining > 0) {
      const method = String(paymentMethod || '').toUpperCase();
      if (method !== 'IDT' && method !== 'INTER_TEMPLE_TRANSFER' && method !== 'ITT') {
        return NextResponse.json(
          { success: false, error: 'Please select IDT, Temple Transfer (ITT), or Razorpay to pay the remaining balance.' },
          { status: 400 }
        );
      }
      if (method === 'IDT') {
        if (!String(deductionSource || '').trim()) {
          return NextResponse.json(
            { success: false, error: 'Please provide the SERP Project / IDT deduction source.' },
            { status: 400 }
          );
        }
        const centerIdtCodes = (loaded.camp.payment_config?.center_idt_codes || []) as Array<{ center_name?: string; code?: string }>;
        const configuredCodes = centerIdtCodes.filter((c) => c?.code).map((c) => String(c.code).trim());
        if (configuredCodes.length > 0) {
          const cleanPass = String(idtPasscode || '').trim();
          const origPass = String(loaded.rows[0]?.passcode || '').trim();
          if (!cleanPass || (!configuredCodes.includes(cleanPass) && cleanPass !== origPass)) {
            return NextResponse.json(
              { success: false, error: 'Invalid IDT Authorization Passcode for this center.' },
              { status: 400 }
            );
          }
        }
      }
      if ((method === 'INTER_TEMPLE_TRANSFER' || method === 'ITT') && !String(transactionRef || '').trim() && !String(paymentScreenshotUrl || '').trim()) {
        return NextResponse.json(
          { success: false, error: 'Please provide the Transaction Ref / UTR or upload the payment receipt.' },
          { status: 400 }
        );
      }
    }

    const normalizedMethod =
      plan.totalRemaining <= 0
        ? 'NONE'
        : String(paymentMethod).toUpperCase() === 'ITT'
          ? 'INTER_TEMPLE_TRANSFER'
          : (String(paymentMethod).toUpperCase() as 'IDT' | 'INTER_TEMPLE_TRANSFER');

    const updatedRows = await applyAccommodationUpgrade({
      camp: loaded.camp,
      items: plan.items,
      upgradePaymentMethod: normalizedMethod,
      upgradePaymentStatus: plan.totalRemaining <= 0 ? 'none' : 'processing',
      upgradeTransactionRef: transactionRef || null,
      upgradeTransactionDate: transactionDate || new Date().toISOString().split('T')[0],
      upgradeScreenshotUrl: paymentScreenshotUrl || null,
      upgradeDeductionSource: deductionSource || null,
    });

    // Notify submitter if an offline balance transfer was submitted
    if (plan.totalRemaining > 0 && updatedRows.length > 0) {
      const firstReg = updatedRows[0];
      const notifyEmail = (firstReg.submitted_by_email || firstReg.email || authUser.email || '').trim().toLowerCase();
      if (notifyEmail && notifyEmail.includes('@')) {
        sendCampTransferPendingPocEmail({
          pocEmail: notifyEmail,
          pocName: firstReg.poc_name || firstReg.participant_name || 'Camp Coordinator',
          campTitle: `${loaded.camp.title} (Accommodation Balance)`,
          participantCount: updatedRows.length,
          totalAmount: plan.totalRemaining,
          paymentMethod: normalizedMethod,
          transactionRef: transactionRef || undefined,
        }).catch((err) => console.warn('[resubmit-accommodation] email error:', err));
      }
    }

    return NextResponse.json({
      success: true,
      remainingAmount: plan.totalRemaining,
      updatedCount: updatedRows.length,
      message:
        plan.totalRemaining <= 0
          ? 'Accommodation updated! No extra balance was due.'
          : 'Accommodation updated and remaining balance submitted for Accounts verification. Your previous payment remains safely credited.',
    });
  } catch (err: any) {
    console.error('[POST /api/camps/resubmit-accommodation] error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal error' }, { status: 500 });
  }
}
