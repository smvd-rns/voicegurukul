import { query } from '@/lib/db';
export { computeCampExtensionCost } from '@/lib/camps/extension-cost';
export type { ExtensionCostBreakdown } from '@/lib/camps/extension-cost';

export async function ensureCampExtensionSchema() {
  try {
    await query(`
      ALTER TABLE camp_registrations
        ADD COLUMN IF NOT EXISTS extension_allowed BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS extension_allowed_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS extension_allowed_by TEXT,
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

/**
 * Atomically applies a verified Razorpay extension payment to the existing camp_registrations row.
 * Safe to call multiple times (idempotent on order_id).
 */
export async function applyCampExtensionToRegistration(params: {
  orderId: string;
  paymentId: string;
}): Promise<{
  success: boolean;
  alreadyApplied?: boolean;
  registration?: any;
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

  if (order.booking_status === 'confirmed') {
    const existingReg = await query(
      `SELECT * FROM camp_registrations WHERE id = $1 LIMIT 1`,
      [order.extension_registration_id]
    );
    return {
      success: true,
      alreadyApplied: true,
      registration: existingReg.rows[0] || null,
    };
  }

  const meta =
    typeof order.extension_metadata === 'string'
      ? JSON.parse(order.extension_metadata)
      : order.extension_metadata || {};

  const regRes = await query(
    `SELECT * FROM camp_registrations WHERE id = $1 LIMIT 1`,
    [order.extension_registration_id]
  );
  if (regRes.rows.length === 0) {
    return { success: false, error: 'Target camp registration not found' };
  }
  const reg = regRes.rows[0];

  const historyEntry = {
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
      first_meal_date: meta.firstMealDate,
      first_meal_type: meta.firstMealType,
      last_meal_date: meta.lastMealDate,
      last_meal_type: meta.lastMealType,
      meal_cost: Number(meta.newMealCost ?? reg.meal_cost ?? 0),
      acc_cost: Number(meta.newAccCost ?? reg.acc_cost ?? 0),
      ac_cost: Number(meta.newAcCost ?? reg.ac_cost ?? 0),
      entry_cost: Number(meta.newEntryCost ?? reg.entry_cost ?? 0),
      total_cost: Number(meta.newTotalCost ?? reg.total_cost ?? 0),
    },
    extra_base_paid: Number(meta.extraBaseAmount || 0),
    surcharge_paid: Number(meta.surchargeAmount || 0),
    total_paid_now: Number(meta.totalPayable || order.amount || 0),
  };

  const existingHistory = Array.isArray(reg.extension_history)
    ? reg.extension_history
    : typeof reg.extension_history === 'string'
      ? JSON.parse(reg.extension_history || '[]')
      : [];

  const updatedHistory = [...existingHistory, historyEntry];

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
      meta.firstMealDate,
      meta.firstMealType,
      meta.lastMealDate,
      meta.lastMealType,
      Number(meta.newMealCost ?? reg.meal_cost ?? 0),
      Number(meta.newAccCost ?? reg.acc_cost ?? 0),
      Number(meta.newAcCost ?? reg.ac_cost ?? 0),
      Number(meta.newEntryCost ?? reg.entry_cost ?? 0),
      Number(meta.newTotalCost ?? reg.total_cost ?? 0),
      JSON.stringify(updatedHistory),
      reg.id,
    ]
  );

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
    registration: updateRegRes.rows[0],
  };
}
