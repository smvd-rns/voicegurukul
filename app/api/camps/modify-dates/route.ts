import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import pool, { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import { canUserModifyRegistration, computeCampDateChangeCost, ensureCampExtensionSchema, isExtensionAllowanceActive } from '@/lib/camps/extension';
import { getManagerAssignedLocations } from '@/app/dashboard/admin/camps/actions';
import { buildMealMatrix } from '@/lib/camp-cost';
import { sendCampDateReductionConfirmationEmail } from '@/lib/utils/email';

export const dynamic = 'force-dynamic';

const VALID_MEAL_TYPES = new Set(['Breakfast', 'Lunch', 'Dinner']);

function parseHistory(raw: any): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function POST(req: NextRequest) {
  try {
    const authUser = (await getAuthUserFromRequest(req)) || (await getAuthUserFromCookies());
    if (!authUser?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const uRes = await query('SELECT id, name, email, phone, role FROM users WHERE id = $1 LIMIT 1', [authUser.id]);
    if (uRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'User profile not found' }, { status: 401 });
    }
    const dbUser = uRes.rows[0];
    const userEmail = (dbUser.email || authUser.email || '').trim().toLowerCase();
    const userPhone = String(dbUser.phone || '').replace(/\D/g, '').slice(-10);
    const rawRole = dbUser.role;
    const roles = (Array.isArray(rawRole) ? rawRole : [rawRole]).map(Number).filter((r: number) => !isNaN(r));
    const isSuperAdmin = Array.isArray(rawRole)
      ? rawRole.some((r: any) => Number(r) === 8 || String(r).toLowerCase() === 'super_admin')
      : Number(rawRole) === 8 || String(rawRole).toLowerCase() === 'super_admin';
    const managerLoc = await getManagerAssignedLocations(authUser.id, roles);

    const body = await req.json();
    const {
      registrationId,
      firstMealDate,
      firstMealType,
      lastMealDate,
      lastMealType,
      items,
      payoutType = 'UPI',
      upiId,
      accountName,
      accountNumber,
      bankName,
      ifscCode,
      reason,
    } = body || {};

    const requestedItems: Array<{
      registrationId: string;
      firstMealDate: string;
      firstMealType: string;
      lastMealDate: string;
      lastMealType: string;
    }> = Array.isArray(items) && items.length > 0
      ? items.map((it: any) => ({
          registrationId: String(it.registrationId || ''),
          firstMealDate: String(it.firstMealDate || ''),
          firstMealType: String(it.firstMealType || ''),
          lastMealDate: String(it.lastMealDate || ''),
          lastMealType: String(it.lastMealType || ''),
        }))
      : registrationId
        ? [
            {
              registrationId: String(registrationId),
              firstMealDate: String(firstMealDate || ''),
              firstMealType: String(firstMealType || ''),
              lastMealDate: String(lastMealDate || ''),
              lastMealType: String(lastMealType || ''),
            },
          ]
        : [];

    if (
      requestedItems.length === 0 ||
      requestedItems.some(
        (it) =>
          !it.registrationId ||
          !it.firstMealDate ||
          !it.firstMealType ||
          !it.lastMealDate ||
          !it.lastMealType ||
          !VALID_MEAL_TYPES.has(it.firstMealType) ||
          !VALID_MEAL_TYPES.has(it.lastMealType)
      )
    ) {
      return NextResponse.json(
        { success: false, error: 'Missing or invalid registrationId or meal date/type fields.' },
        { status: 400 }
      );
    }

    await ensureCampExtensionSchema();

    const targetIds = Array.from(new Set(requestedItems.map((it) => it.registrationId)));
    if (targetIds.length !== requestedItems.length) {
      return NextResponse.json(
        { success: false, error: 'Duplicate registration IDs are not allowed in a single modification request.' },
        { status: 400 }
      );
    }
    const client = await pool.connect();
    let camp: any = null;
    let refundRequest: any = null;
    let updatedRegistrations: any[] = [];
    let totalOldPaid = 0;
    let totalNewPrice = 0;
    let totalRefundAmount = 0;
    let summaryPrevDates = '';
    let summaryNewDates = '';

    try {
      await client.query('BEGIN');

      const regRes = await client.query(
        `SELECT * FROM camp_registrations WHERE id = ANY($1::uuid[]) FOR UPDATE`,
        [targetIds]
      );

      if (regRes.rows.length !== targetIds.length) {
        await client.query('ROLLBACK');
        return NextResponse.json({ success: false, error: 'One or more registrations were not found.' }, { status: 404 });
      }

      const campIds = new Set(regRes.rows.map((r: any) => String(r.camp_id)));
      if (campIds.size !== 1) {
        await client.query('ROLLBACK');
        return NextResponse.json(
          { success: false, error: 'All passes in a batch modification must belong to the same camp.' },
          { status: 400 }
        );
      }

      const campRes = await client.query('SELECT * FROM camps WHERE id = $1 LIMIT 1', [regRes.rows[0].camp_id]);
      if (campRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return NextResponse.json({ success: false, error: 'Camp not found.' }, { status: 404 });
      }
      camp = campRes.rows[0];

      const regMap = new Map<string, any>(regRes.rows.map((r: any) => [String(r.id), r]));
      const calculatedItems: Array<{
        reg: any;
        item: (typeof requestedItems)[number];
        breakdown: ReturnType<typeof computeCampDateChangeCost>;
        prevLabel: string;
        newLabel: string;
      }> = [];

      for (const item of requestedItems) {
        const reg = regMap.get(item.registrationId);

        const isAuthorized = canUserModifyRegistration({
          reg,
          userId: authUser.id,
          userEmail,
          userPhone,
          isSuperAdmin,
          managerLoc,
        });

        if (!isAuthorized) {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { success: false, error: `You are not authorized to modify registration for ${reg.participant_name}.` },
            { status: 403 }
          );
        }

        if (!isSuperAdmin) {
          if (!isExtensionAllowanceActive(reg)) {
            if (reg.extension_allowed) {
              await client.query(
                `UPDATE camp_registrations
                 SET extension_allowed = FALSE, extension_allowed_at = NULL, extension_allowed_by = NULL
                 WHERE id = $1`,
                [reg.id]
              );
              await client.query('COMMIT');
            } else {
              await client.query('ROLLBACK');
            }
            return NextResponse.json(
              {
                success: false,
                error: reg.extension_allowed
                  ? `The 24-hour date modification window for ${reg.participant_name} has expired. Please request Super Admin approval again.`
                  : `Date modification is not enabled for ${reg.participant_name}. Please request Super Admin approval.`,
              },
              { status: 403 }
            );
          }
          if (reg.date_modification_mode === 'extend') {
            await client.query('ROLLBACK');
            return NextResponse.json(
              { success: false, error: `Only date extension is enabled for ${reg.participant_name}. Ask Super Admin to enable full date modification.` },
              { status: 403 }
            );
          }
        }

        if (reg.is_cancelled) {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { success: false, error: `Cannot modify a cancelled registration (${reg.participant_name}).` },
            { status: 400 }
          );
        }

        if (reg.is_waiting_list && !reg.waiting_list_approved_at) {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { success: false, error: `Waiting-list pass (${reg.participant_name}) cannot be modified until approved.` },
            { status: 400 }
          );
        }

        if (String(reg.upgrade_payment_status || '').toLowerCase() === 'processing') {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { success: false, error: `Accommodation upgrade payment is currently pending for ${reg.participant_name}. Please wait for verification before modifying dates.` },
            { status: 400 }
          );
        }

        const statusLower = String(reg.payment_status || '').toLowerCase();
        const methodUpper = String(reg.payment_method || '').toUpperCase();
        const isConfirmed = ['completed', 'paid', 'free', 'role_waiver'].includes(statusLower) || methodUpper === 'FREE';
        if (!isConfirmed) {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { success: false, error: `Only confirmed registrations can be modified (${reg.participant_name} is ${reg.payment_status}).` },
            { status: 400 }
          );
        }

        // Prevent removing dates/meals that have already been scanned/served (unless Super Admin overrides)
        if (!isSuperAdmin && reg.meals_served && typeof reg.meals_served === 'object') {
          const newMatrix = buildMealMatrix(
            camp.meal_pricing || [],
            item.firstMealDate,
            item.firstMealType,
            item.lastMealDate,
            item.lastMealType,
            camp.start_date,
            camp.end_date
          );
          const servedEntries = Object.entries(reg.meals_served as Record<string, any>).filter(([, v]) => Boolean(v));
          for (const [servedKey] of servedEntries) {
            const lastUnderscore = servedKey.lastIndexOf('_');
            if (lastUnderscore === -1) continue;
            const datePart = servedKey.slice(0, lastUnderscore).toLowerCase();
            const mealPart = servedKey.slice(lastUnderscore + 1).toLowerCase();
            const matchedCol = newMatrix.find(
              (col) =>
                (col.full_date && col.full_date.toLowerCase() === datePart) ||
                (col.date && col.date.toLowerCase() === datePart) ||
                (col.label && col.label.toLowerCase() === datePart)
            );
            const stillEligible = matchedCol
              ? mealPart === 'breakfast'
                ? matchedCol.breakfast
                : mealPart === 'lunch'
                  ? matchedCol.lunch
                  : matchedCol.dinner
              : false;
            if (!stillEligible) {
              await client.query('ROLLBACK');
              return NextResponse.json(
                {
                  success: false,
                  error: `Cannot remove dates/meals already served to ${reg.participant_name} (${servedKey.replace('_', ' ')}).`,
                },
                { status: 400 }
              );
            }
          }
        }

        const breakdown = computeCampDateChangeCost(camp, reg, {
          firstMealDate: item.firstMealDate,
          firstMealType: item.firstMealType,
          lastMealDate: item.lastMealDate,
          lastMealType: item.lastMealType,
        });

        if (breakdown.newCost.mealCount <= 0) {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { success: false, error: `Invalid meal date/type selection for ${reg.participant_name}. Last meal must be on or after first meal.` },
            { status: 400 }
          );
        }

        if (breakdown.deltaBase > 0) {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { success: false, error: 'Selected dates increase the camp fee. Please complete Razorpay payment to extend dates.' },
            { status: 400 }
          );
        }

        const prevLabel = `${reg.first_meal_date} (${reg.first_meal_type}) → ${reg.last_meal_date} (${reg.last_meal_type})`;
        const newLabel = `${item.firstMealDate} (${item.firstMealType}) → ${item.lastMealDate} (${item.lastMealType})`;

        totalOldPaid += breakdown.actualPaid;
        totalNewPrice += breakdown.isFreeOrWaiver ? 0 : Math.max(0, breakdown.newTotalCost - breakdown.discountAmount);
        totalRefundAmount += breakdown.refundAmount;

        calculatedItems.push({ reg, item, breakdown, prevLabel, newLabel });
      }

      const cleanUserReason = String(reason || '').trim();
      const cleanPayoutType: 'UPI' | 'BANK' = String(payoutType).toUpperCase() === 'BANK' ? 'BANK' : 'UPI';

      if (totalRefundAmount > 0) {
        if (cleanPayoutType === 'UPI') {
          if (!upiId || !String(upiId).trim()) {
            await client.query('ROLLBACK');
            return NextResponse.json(
              { success: false, error: 'Please enter a valid UPI ID for receiving the price-difference refund.' },
              { status: 400 }
            );
          }
        } else {
          if (!accountNumber || !String(accountNumber).trim() || !ifscCode || !String(ifscCode).trim() || !accountName || !String(accountName).trim()) {
            await client.query('ROLLBACK');
            return NextResponse.json(
              { success: false, error: 'Please enter complete Bank Account Name, Number, and IFSC code for the refund.' },
              { status: 400 }
            );
          }
        }
        if (!cleanUserReason) {
          await client.query('ROLLBACK');
          return NextResponse.json(
            { success: false, error: 'Please provide a reason for reducing camp dates so Accounts can verify the refund.' },
            { status: 400 }
          );
        }
      }

      summaryPrevDates = calculatedItems[0].prevLabel;
      summaryNewDates = calculatedItems[0].newLabel;

      const primaryReg = calculatedItems[0].reg;
      const groupIds = new Set(calculatedItems.map((c) => c.reg.group_id).filter(Boolean));
      const sharedGroupId = groupIds.size === 1 ? Array.from(groupIds)[0] : null;

      if (totalRefundAmount > 0) {
        const totalBaseReductionRefund = calculatedItems.reduce((s, c) => s + c.breakdown.refundAmount, 0);
        const totalBaseFeeRefund = calculatedItems.reduce((s, c) => s + c.breakdown.baseRefund, 0);
        const totalMealRefund = calculatedItems.reduce((s, c) => s + c.breakdown.mealRefund, 0);
        const totalAccRefund = calculatedItems.reduce((s, c) => s + c.breakdown.accRefund, 0);
        const totalPolicyDeduction = calculatedItems.reduce((s, c) => s + c.breakdown.policyDeductionAmount, 0);
        const totalLateFee = calculatedItems.reduce((s, c) => s + c.breakdown.originalLateFee, 0);

        const distinctTiers = new Set(calculatedItems.map((c) => c.breakdown.refundTierLabel));
        const summaryTierLabel =
          distinctTiers.size > 1
            ? 'Mixed Policy (Per Sub-Camp)'
            : calculatedItems[0].breakdown.refundTierLabel;
        const summaryRefundPercent =
          distinctTiers.size === 1 ? calculatedItems[0].breakdown.refundPercent : 100;

        const cancelledRegistrationsSummary = calculatedItems.map(({ reg, breakdown, prevLabel, newLabel }) => {
          const oldPaidItem = breakdown.actualPaid;
          const newNetItem = breakdown.isFreeOrWaiver ? 0 : Math.max(0, breakdown.newTotalCost - breakdown.discountAmount);
          return {
            reg_id: reg.id,
            participant_name: reg.participant_name,
            camp_track: reg.camp_track,
            original_total: breakdown.originalTotalCost,
            actual_paid: oldPaidItem,
            new_total: newNetItem,
            discount_amount: breakdown.discountAmount,
            base_cost: Math.max(0, breakdown.originalEntryCost - Number(reg.meal_cost || 0) - Number(reg.acc_cost || 0) - Number(reg.ac_cost || 0)),
            meal_cost: Number(reg.meal_cost || 0),
            acc_cost: Number(reg.acc_cost || 0) + Number(reg.ac_cost || 0),
            late_fee: breakdown.originalLateFee,
            base_refund: breakdown.baseRefund,
            meal_refund: breakdown.mealRefund,
            acc_refund: breakdown.accRefund,
            refund_amount: breakdown.refundAmount,
            refund_percent: breakdown.refundPercent,
            policy_mode: breakdown.refundPolicyMode,
            tier_label: breakdown.refundTierLabel,
            policy_deduction: breakdown.policyDeductionAmount,
            previous_dates: prevLabel,
            new_dates: newLabel,
            voice_name: reg.voice_name || null,
            parent_temple: reg.parent_temple || null,
            notes: `Date Reduction: ${prevLabel} → ${newLabel} | Paid ₹${oldPaidItem} → New ₹${newNetItem} | ${breakdown.refundPercent}% (${breakdown.refundTierLabel}) | Refund: ₹${breakdown.refundAmount}`,
          };
        });

        const auditReason =
          `Date Reduction (${calculatedItems.length} pass${calculatedItems.length > 1 ? 'es' : ''}): ` +
          `${summaryPrevDates} → ${summaryNewDates} | ` +
          `Paid: ₹${totalOldPaid.toLocaleString('en-IN')} → New Price: ₹${totalNewPrice.toLocaleString('en-IN')} | ` +
          `Policy: ${summaryTierLabel} | ` +
          `Refund: ₹${totalRefundAmount.toLocaleString('en-IN')}` +
          (cleanUserReason ? ` | Reason: ${cleanUserReason}` : '');

        const modifiedByRole = isSuperAdmin ? 'Super Admin' : 'Devotee / POC';
        const breakdownPayload = {
          modification_type: 'DATE_REDUCTION',
          old_total_cost: totalOldPaid,
          new_total_cost: totalNewPrice,
          refund_difference: totalRefundAmount,
          base_fee_refund: totalBaseFeeRefund,
          meal_refund: totalMealRefund,
          acc_refund: totalAccRefund,
          late_fee: totalLateFee,
          tier_label: summaryTierLabel,
          base_refund_percent: summaryRefundPercent,
          policy_deduction_amount: totalPolicyDeduction,
          non_refundable_fee: totalLateFee,
          cancelled_by_user_id: authUser.id,
          cancelled_by_name: dbUser.name || primaryReg.poc_name || primaryReg.participant_name || null,
          cancelled_by_email: userEmail || primaryReg.email || null,
          cancelled_by_role: modifiedByRole,
          previous_dates: summaryPrevDates,
          new_dates: summaryNewDates,
          user_reason: cleanUserReason,
          refund_difference_check: totalBaseReductionRefund,
        };

        const insertRefundSql = `
          INSERT INTO camp_refund_requests (
            camp_id, registration_id, group_id,
            poc_name, poc_contact, email,
            cancellation_type, cancelled_registrations,
            original_total_amount, refund_amount, breakdown,
            payout_type, upi_id, account_name, account_number, bank_name, ifsc_code,
            reason, status, admin_notes
          ) VALUES (
            $1, $2, $3,
            $4, $5, $6,
            'PARTIAL_DAYS', $7,
            $8, $9, $10,
            $11, $12, $13, $14, $15, $16,
            $17, 'pending', $18
          ) RETURNING *
        `;

        const refundInsertRes = await client.query(insertRefundSql, [
          camp.id,
          primaryReg.id,
          sharedGroupId,
          primaryReg.poc_name || primaryReg.participant_name,
          primaryReg.poc_contact || primaryReg.whatsapp,
          primaryReg.email || userEmail,
          JSON.stringify(cancelledRegistrationsSummary),
          totalOldPaid,
          totalRefundAmount,
          JSON.stringify(breakdownPayload),
          cleanPayoutType,
          cleanPayoutType === 'UPI' ? String(upiId).trim() : null,
          cleanPayoutType === 'BANK' ? String(accountName).trim() : null,
          cleanPayoutType === 'BANK' ? String(accountNumber).trim() : null,
          cleanPayoutType === 'BANK' ? String(bankName || '').trim() || null : null,
          cleanPayoutType === 'BANK' ? String(ifscCode).trim().toUpperCase() : null,
          auditReason,
          `Partial refund for Super Admin approved date reduction (${calculatedItems.length} pass${calculatedItems.length > 1 ? 'es' : ''}). Pass(es) remain ACTIVE for revised dates.`,
        ]);
        refundRequest = refundInsertRes.rows[0];
      }

      // Update every registration with the revised dates & prices while keeping passes ACTIVE
      for (const { reg, item, breakdown } of calculatedItems) {
        const historyEntry = {
          change_type: breakdown.refundAmount > 0 ? 'reduction' : 'shift',
          changed_at: new Date().toISOString(),
          changed_by_user_id: authUser.id,
          refund_request_id: refundRequest?.id || null,
          reason: cleanUserReason || 'Date modification approved by Super Admin',
          previous: {
            first_meal_date: reg.first_meal_date,
            first_meal_type: reg.first_meal_type,
            last_meal_date: reg.last_meal_date,
            last_meal_type: reg.last_meal_type,
            meal_cost: Number(reg.meal_cost || 0),
            acc_cost: Number(reg.acc_cost || 0),
            ac_cost: Number(reg.ac_cost || 0),
            entry_cost: Number(reg.entry_cost || 0),
            total_cost: Number(reg.total_cost || 0),
          },
          updated: {
            first_meal_date: item.firstMealDate,
            first_meal_type: item.firstMealType,
            last_meal_date: item.lastMealDate,
            last_meal_type: item.lastMealType,
            meal_cost: breakdown.newCost.mealCost,
            acc_cost: breakdown.newCost.accCost,
            ac_cost: breakdown.newCost.acCost,
            entry_cost: breakdown.newCost.entryCost,
            total_cost: breakdown.newTotalCost,
          },
          refund_amount: breakdown.refundAmount,
          reduction_base_amount: breakdown.reductionBaseAmount,
        };

        const updatedHistory = [...parseHistory(reg.extension_history), historyEntry];

        const updRes = await client.query(
          `UPDATE camp_registrations
           SET first_meal_date = $1,
               first_meal_type = $2,
               last_meal_date = $3,
               last_meal_type = $4,
               meal_cost = $5,
               acc_cost = $6,
               ac_cost = $7,
               entry_cost = $8,
               total_cost = $9,
               extension_allowed = FALSE,
               extension_history = $10::jsonb,
               updated_at = NOW()
           WHERE id = $11
           RETURNING *`,
          [
            item.firstMealDate,
            item.firstMealType,
            item.lastMealDate,
            item.lastMealType,
            breakdown.newCost.mealCost,
            breakdown.newCost.accCost,
            breakdown.newCost.acCost,
            breakdown.newCost.entryCost,
            breakdown.newTotalCost,
            JSON.stringify(updatedHistory),
            reg.id,
          ]
        );
        if (updRes.rows[0]) {
          updatedRegistrations.push(updRes.rows[0]);
        }
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    // Best-effort confirmation email to user/POC
    try {
      const targetEmail = (updatedRegistrations[0]?.submitted_by_email || updatedRegistrations[0]?.email || userEmail || '').trim();
      if (targetEmail && camp) {
        const forwardedHost = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
        const forwardedProto = req.headers.get('x-forwarded-proto') || 'https';
        const requestOrigin =
          forwardedHost && !forwardedHost.includes('localhost') && !forwardedHost.includes('127.0.0.1')
            ? `${forwardedProto}://${forwardedHost}`
            : '';
        const origin = (
          process.env.NEXT_PUBLIC_APP_URL ||
          process.env.NEXT_PUBLIC_SITE_URL ||
          requestOrigin ||
          'https://voicegurukul.com'
        ).replace(/\/$/, '');
        await sendCampDateReductionConfirmationEmail({
          userEmail: targetEmail,
          participantName: updatedRegistrations[0]?.poc_name || updatedRegistrations[0]?.participant_name || 'Devotee',
          campTitle: camp.title || 'Camp',
          participantCount: updatedRegistrations.length,
          previousSummary: summaryPrevDates,
          newSummary: summaryNewDates,
          oldTotal: totalOldPaid,
          newTotal: totalNewPrice,
          refundAmount: totalRefundAmount,
          campDashboardUrl: `${origin}/dashboard/camp`,
        });
      }
    } catch (mailErr) {
      console.warn('[modify-dates] confirmation email warning:', mailErr);
    }

    if (camp?.id) {
      revalidatePath(`/dashboard/admin/camps/${camp.id}/registrations`);
    }
    revalidatePath('/dashboard/camp');
    revalidatePath('/camps/verify-pass');

    return NextResponse.json({
      success: true,
      count: updatedRegistrations.length,
      registrations: updatedRegistrations,
      refundRequest,
      totalOldPaid,
      totalNewPrice,
      totalRefundAmount,
    });
  } catch (error: any) {
    console.error('[modify-dates] error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to modify camp dates' },
      { status: 500 }
    );
  }
}
