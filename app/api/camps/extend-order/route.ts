import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { query } from '@/lib/db';
import { getAuthUserFromCookies, getAuthUserFromRequest } from '@/lib/supabase/admin';
import { canUserModifyRegistration, computeCampExtensionCost, ensureCampExtensionSchema, isExtensionAllowanceActive } from '@/lib/camps/extension';
import { getManagerAssignedLocations } from '@/app/dashboard/admin/camps/actions';

export const dynamic = 'force-dynamic';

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

    const VALID_MEAL_TYPES = new Set(['Breakfast', 'Lunch', 'Dinner']);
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
        { success: false, error: 'Duplicate registration IDs are not allowed in a single extension order.' },
        { status: 400 }
      );
    }
    const regRes = await query(
      `SELECT * FROM camp_registrations WHERE id = ANY($1::uuid[])`,
      [targetIds]
    );
    if (regRes.rows.length !== targetIds.length) {
      return NextResponse.json({ success: false, error: 'One or more registrations were not found.' }, { status: 404 });
    }
    const regMap = new Map<string, any>(regRes.rows.map((r: any) => [String(r.id), r]));
    const primaryReg = regRes.rows[0];
    const campIds = new Set(regRes.rows.map((r: any) => String(r.camp_id)));
    if (campIds.size !== 1) {
      return NextResponse.json(
        { success: false, error: 'All selected passes in a batch must belong to the same camp.' },
        { status: 400 }
      );
    }

    for (const reg of regRes.rows) {
      // Ownership check: owner/submitter/POC, assigned center/temple manager (OC), or Super Admin
      const isAuthorized = canUserModifyRegistration({
        reg,
        userId: authUser.id,
        userEmail,
        userPhone,
        isSuperAdmin,
        managerLoc,
      });

      if (!isAuthorized) {
        return NextResponse.json(
          { success: false, error: `You are not authorized to modify registration for ${reg.participant_name}.` },
          { status: 403 }
        );
      }

      if (!isSuperAdmin && !isExtensionAllowanceActive(reg)) {
        if (reg.extension_allowed) {
          await query(
            `UPDATE camp_registrations
             SET extension_allowed = FALSE, extension_allowed_at = NULL, extension_allowed_by = NULL
             WHERE id = $1`,
            [reg.id]
          );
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

      if (reg.is_cancelled) {
        return NextResponse.json(
          { success: false, error: `Cannot modify a cancelled registration (${reg.participant_name}).` },
          { status: 400 }
        );
      }
    }

    const campRes = await query('SELECT * FROM camps WHERE id = $1 LIMIT 1', [primaryReg.camp_id]);
    if (campRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'Camp not found.' }, { status: 404 });
    }
    const camp = campRes.rows[0];

    const surchargePercent = Number(camp.payment_config?.surcharge_percent || 0);
    let totalExtraBase = 0;
    const itemBreakdowns: any[] = [];

    for (const item of requestedItems) {
      const reg = regMap.get(item.registrationId);
      const b = computeCampExtensionCost(camp, reg, {
        firstMealDate: item.firstMealDate,
        firstMealType: item.firstMealType,
        lastMealDate: item.lastMealDate,
        lastMealType: item.lastMealType,
      });

      if (b.newCost.mealCount <= 0) {
        return NextResponse.json(
          { success: false, error: `Invalid meal date/type selection for ${reg.participant_name}. Last meal must be on or after first meal.` },
          { status: 400 }
        );
      }

      const rawDelta = Math.round(b.newCost.entryCost - b.originalEntryCost);
      if (rawDelta < 0) {
        return NextResponse.json(
          { success: false, error: 'Date reduction detected. Please submit via the Date Reduction / Refund option instead of Razorpay extension checkout.' },
          { status: 400 }
        );
      }

      totalExtraBase += b.extraBaseAmount;
      itemBreakdowns.push({
        registrationId: reg.id,
        firstMealDate: item.firstMealDate,
        firstMealType: item.firstMealType,
        lastMealDate: item.lastMealDate,
        lastMealType: item.lastMealType,
        newMealCost: b.newCost.mealCost,
        newAccCost: b.newCost.accCost,
        newAcCost: b.newCost.acCost,
        newEntryCost: b.newCost.entryCost,
        newTotalCost: b.newTotalCost,
        extraBaseAmount: b.extraBaseAmount,
        surchargePercent,
        surchargeAmount: b.surchargeAmount,
        totalPayable: b.totalPayable,
        daysOfStay: b.newCost.daysOfStay,
        mealCount: b.newCost.mealCount,
        breakdown: b,
      });
    }

    const totalSurcharge =
      totalExtraBase > 0 && surchargePercent > 0
        ? Math.round((totalExtraBase * surchargePercent) / 100)
        : 0;
    const totalPayable = totalExtraBase + totalSurcharge;

    if (totalExtraBase <= 0 || totalPayable <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Selected dates do not add any extra charges beyond your already paid pass(es).',
          breakdown: itemBreakdowns[0]?.breakdown,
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
    const amountPaise = Math.round(totalPayable * 100);
    const receipt = `ext_${String(primaryReg.id).slice(0, 8)}_${Date.now().toString().slice(-6)}`;

    const rzpOrder = await rzp.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        order_type: 'extension',
        camp_id: String(camp.id),
        registration_id: String(primaryReg.id),
        participant_count: String(itemBreakdowns.length),
        participant_name: String(primaryReg.participant_name || ''),
      },
    });

    const payerName = primaryReg.poc_name || primaryReg.participant_name || dbUser.name || 'Devotee';
    const payerEmail = primaryReg.email || userEmail || '';
    const payerContact = primaryReg.poc_contact || primaryReg.whatsapp || dbUser.phone || '';

    const firstItemMeta = itemBreakdowns[0];
    const extensionMetadata = {
      registrationId: primaryReg.id,
      firstMealDate: firstItemMeta.firstMealDate,
      firstMealType: firstItemMeta.firstMealType,
      lastMealDate: firstItemMeta.lastMealDate,
      lastMealType: firstItemMeta.lastMealType,
      newMealCost: firstItemMeta.newMealCost,
      newAccCost: firstItemMeta.newAccCost,
      newAcCost: firstItemMeta.newAcCost,
      newEntryCost: firstItemMeta.newEntryCost,
      newTotalCost: firstItemMeta.newTotalCost,
      extraBaseAmount: totalExtraBase,
      surchargePercent,
      surchargeAmount: totalSurcharge,
      totalPayable,
      daysOfStay: firstItemMeta.daysOfStay,
      mealCount: firstItemMeta.mealCount,
      items: itemBreakdowns.map(({ breakdown: _b, ...rest }) => rest),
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
        totalPayable,
        primaryReg.id,
        JSON.stringify(extensionMetadata),
      ]
    );

    return NextResponse.json({
      success: true,
      orderId: rzpOrder.id,
      keyId,
      amount: totalPayable,
      amountPaise,
      currency: 'INR',
      campTitle: camp.title,
      payerName,
      payerEmail,
      payerContact,
      breakdown: firstItemMeta.breakdown,
      batchSummary: {
        count: itemBreakdowns.length,
        totalExtraBase,
        totalSurcharge,
        totalPayable,
      },
    });
  } catch (error: any) {
    console.error('[extend-order] error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to create extension order' },
      { status: 500 }
    );
  }
}
