import { query } from '@/lib/db';
export { computeCampExtensionCost, computeCampDateChangeCost } from '@/lib/camps/extension-cost';
export type { ExtensionCostBreakdown, DateChangeCostBreakdown } from '@/lib/camps/extension-cost';

export function canUserModifyRegistration(params: {
  reg: any;
  userId: string;
  userEmail: string;
  userPhone: string;
  isSuperAdmin: boolean;
  managerLoc?: {
    isManager: boolean;
    isSuperAdmin?: boolean;
    assignedTempleNames: string[];
    assignedCenterNames: string[];
  };
}): boolean {
  const { reg, userId, userEmail, userPhone, isSuperAdmin, managerLoc } = params;
  if (isSuperAdmin || managerLoc?.isSuperAdmin) return true;

  const regEmail = (reg.email || '').trim().toLowerCase();
  const regSubEmail = (reg.submitted_by_email || '').trim().toLowerCase();
  const regWhatsapp = String(reg.whatsapp || '').replace(/\D/g, '').slice(-10);
  const regPocContact = String(reg.poc_contact || '').replace(/\D/g, '').slice(-10);

  const isOwner =
    (reg.submitted_by_user_id && reg.submitted_by_user_id === userId) ||
    (userEmail && (regEmail === userEmail || regSubEmail === userEmail)) ||
    (userPhone && (regWhatsapp === userPhone || regPocContact === userPhone));

  if (isOwner) return true;

  if (managerLoc?.isManager) {
    const lowerTemples = managerLoc.assignedTempleNames.map((t) => t.trim().toLowerCase()).filter(Boolean);
    const lowerCenters = managerLoc.assignedCenterNames.map((c) => c.trim().toLowerCase()).filter(Boolean);
    const pt = (reg.parent_temple || '').trim().toLowerCase();
    const ct = (reg.current_temple || '').trim().toLowerCase();
    const vn = (reg.voice_name || '').trim().toLowerCase();
    const cc = (reg.current_center || '').trim().toLowerCase();

    const inAssignedTemple = lowerTemples.some((t) => pt === t || ct === t);
    const inAssignedCenter = lowerCenters.some((c) => vn === c || cc === c);
    if (inAssignedTemple || inAssignedCenter) return true;
  }

  return false;
}

export const EXTENSION_ALLOWANCE_TTL_HOURS = 24;

export function isExtensionAllowanceActive(reg: {
  extension_allowed?: boolean | null;
  extension_allowed_at?: string | Date | null;
}): boolean {
  if (!reg?.extension_allowed) return false;
  if (!reg.extension_allowed_at) return false;
  const allowedAtMs = new Date(reg.extension_allowed_at).getTime();
  if (!Number.isFinite(allowedAtMs)) return false;
  return Date.now() - allowedAtMs < EXTENSION_ALLOWANCE_TTL_HOURS * 60 * 60 * 1000;
}

export async function expireStaleExtensionAllowances(campId?: string) {
  try {
    if (campId) {
      await query(
        `UPDATE public.camp_registrations
         SET extension_allowed = FALSE,
             extension_allowed_at = NULL,
             extension_allowed_by = NULL
         WHERE camp_id = $1
           AND extension_allowed = TRUE
           AND (extension_allowed_at IS NULL OR extension_allowed_at < NOW() - INTERVAL '24 hours')`,
        [campId]
      );
    } else {
      await query(
        `UPDATE public.camp_registrations
         SET extension_allowed = FALSE,
             extension_allowed_at = NULL,
             extension_allowed_by = NULL
         WHERE extension_allowed = TRUE
           AND (extension_allowed_at IS NULL OR extension_allowed_at < NOW() - INTERVAL '24 hours')`
      );
    }
  } catch (e) {
    console.warn('[expireStaleExtensionAllowances] warning:', e);
  }
}

export async function ensureCampExtensionSchema() {
  try {
    await query(`
      ALTER TABLE camp_registrations
        ADD COLUMN IF NOT EXISTS extension_allowed BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS extension_allowed_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS extension_allowed_by TEXT,
        ADD COLUMN IF NOT EXISTS date_modification_mode TEXT DEFAULT 'modify',
        ADD COLUMN IF NOT EXISTS extension_history JSONB DEFAULT '[]'::jsonb
    `);
    await query(`
      ALTER TABLE camp_payment_orders
        ADD COLUMN IF NOT EXISTS order_type TEXT DEFAULT 'registration',
        ADD COLUMN IF NOT EXISTS extension_registration_id TEXT,
        ADD COLUMN IF NOT EXISTS extension_metadata JSONB
    `);
  } catch (e) {
    console.warn('[camp-extension] schema check warning:', e);
  }
}

function parseExtensionHistory(raw: any): any[] {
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

/**
 * Atomically applies a verified Razorpay extension payment to one or more camp_registrations rows.
 * Safe to call multiple times (idempotent on order_id).
 */
export async function applyCampExtensionToRegistration(params: {
  orderId: string;
  paymentId: string;
}): Promise<{
  success: boolean;
  alreadyApplied?: boolean;
  registration?: any;
  registrations?: any[];
  error?: string;
}> {
  const { orderId, paymentId } = params;
  await ensureCampExtensionSchema();

  const orderRes = await query(
    `SELECT * FROM camp_payment_orders WHERE order_id = $1 LIMIT 1`,
    [orderId]
  );
  if (orderRes.rows.length === 0) {
    return { success: false, error: `Extension order ${orderId} not found` };
  }

  const order = orderRes.rows[0];
  if (order.order_type !== 'extension' || !order.extension_registration_id) {
    return { success: false, error: 'Order is not a camp date extension order' };
  }

  const meta =
    typeof order.extension_metadata === 'string'
      ? JSON.parse(order.extension_metadata)
      : order.extension_metadata || {};

  const targetItems: any[] =
    Array.isArray(meta.items) && meta.items.length > 0
      ? meta.items
      : [
          {
            registrationId: order.extension_registration_id,
            firstMealDate: meta.firstMealDate,
            firstMealType: meta.firstMealType,
            lastMealDate: meta.lastMealDate,
            lastMealType: meta.lastMealType,
            newMealCost: meta.newMealCost,
            newAccCost: meta.newAccCost,
            newAcCost: meta.newAcCost,
            newEntryCost: meta.newEntryCost,
            newTotalCost: meta.newTotalCost,
            extraBaseAmount: meta.extraBaseAmount,
            surchargeAmount: meta.surchargeAmount,
            totalPayable: meta.totalPayable,
          },
        ];

  if (order.booking_status === 'confirmed') {
    const ids = targetItems.map((it) => it.registrationId).filter(Boolean);
    const existingReg = await query(
      `SELECT * FROM camp_registrations WHERE id = ANY($1::uuid[])`,
      [ids.length > 0 ? ids : [order.extension_registration_id]]
    );
    return {
      success: true,
      alreadyApplied: true,
      registration: existingReg.rows[0] || null,
      registrations: existingReg.rows,
    };
  }

  const updatedRows: any[] = [];
  for (const item of targetItems) {
    const targetRegId = item.registrationId || order.extension_registration_id;
    const regRes = await query(
      `SELECT * FROM camp_registrations WHERE id = $1 LIMIT 1`,
      [targetRegId]
    );
    if (regRes.rows.length === 0) {
      return { success: false, error: `Target camp registration ${targetRegId} not found` };
    }
    const reg = regRes.rows[0];

    const historyEntry = {
      change_type: 'extension',
      extended_at: new Date().toISOString(),
      order_id: orderId,
      payment_id: paymentId,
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
        meal_cost: Number(item.newMealCost ?? reg.meal_cost ?? 0),
        acc_cost: Number(item.newAccCost ?? reg.acc_cost ?? 0),
        ac_cost: Number(item.newAcCost ?? reg.ac_cost ?? 0),
        entry_cost: Number(item.newEntryCost ?? reg.entry_cost ?? 0),
        total_cost: Number(item.newTotalCost ?? reg.total_cost ?? 0),
      },
      extra_base_paid: Number(item.extraBaseAmount || 0),
      extra_base_amount: Number(item.extraBaseAmount || 0),
      surcharge_paid: Number(item.surchargeAmount || 0),
      total_paid_now: Number(item.totalPayable || order.amount || 0),
    };

    const updatedHistory = [...parseExtensionHistory(reg.extension_history), historyEntry];

    const updateRegRes = await query(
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
        Number(item.newMealCost ?? reg.meal_cost ?? 0),
        Number(item.newAccCost ?? reg.acc_cost ?? 0),
        Number(item.newAcCost ?? reg.ac_cost ?? 0),
        Number(item.newEntryCost ?? reg.entry_cost ?? 0),
        Number(item.newTotalCost ?? reg.total_cost ?? 0),
        JSON.stringify(updatedHistory),
        reg.id,
      ]
    );
    if (updateRegRes.rows[0]) {
      updatedRows.push(updateRegRes.rows[0]);
    }
  }

  await query(
    `UPDATE camp_payment_orders
     SET payment_id = $1,
         status = 'captured',
         booking_status = 'confirmed',
         updated_at = NOW()
     WHERE order_id = $2`,
    [paymentId, orderId]
  );

  return {
    success: true,
    registration: updatedRows[0],
    registrations: updatedRows,
  };
}
