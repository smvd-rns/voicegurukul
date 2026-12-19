import { query } from '@/lib/db';

let _schemaEnsured = false;

export async function ensureAccommodationCorrectionSchema() {
  if (_schemaEnsured) return;
  try {
    await query(`
      ALTER TABLE camp_registrations
        ADD COLUMN IF NOT EXISTS correction_requested BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS correction_reason TEXT,
        ADD COLUMN IF NOT EXISTS correction_requested_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS correction_requested_by TEXT,
        ADD COLUMN IF NOT EXISTS correction_type TEXT,
        ADD COLUMN IF NOT EXISTS accommodation_status TEXT,
        ADD COLUMN IF NOT EXISTS original_paid_amount NUMERIC,
        ADD COLUMN IF NOT EXISTS upgrade_payment_status TEXT,
        ADD COLUMN IF NOT EXISTS upgrade_payment_method TEXT,
        ADD COLUMN IF NOT EXISTS upgrade_amount NUMERIC DEFAULT 0,
        ADD COLUMN IF NOT EXISTS upgrade_transaction_ref TEXT,
        ADD COLUMN IF NOT EXISTS upgrade_transaction_date TEXT,
        ADD COLUMN IF NOT EXISTS upgrade_payment_screenshot_url TEXT,
        ADD COLUMN IF NOT EXISTS upgrade_deduction_source TEXT,
        ADD COLUMN IF NOT EXISTS upgrade_verified_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS upgrade_verified_by TEXT,
        ADD COLUMN IF NOT EXISTS verification_remarks TEXT,
        ADD COLUMN IF NOT EXISTS upgrade_verification_remarks TEXT,
        ADD COLUMN IF NOT EXISTS submitted_by_user_id TEXT,
        ADD COLUMN IF NOT EXISTS submitted_by_email TEXT
    `);
    _schemaEnsured = true;
  } catch (e) {
    console.warn('[ensureAccommodationCorrectionSchema] warning:', e);
  }
}

/**
 * Returns the amount already paid/submitted for a registration so it is never lost
 * when switching accommodation (e.g. Outside -> CV Floor).
 */
export function getAlreadyPaidAmount(reg: any): number {
  if (reg.original_paid_amount !== null && reg.original_paid_amount !== undefined) {
    return Math.max(0, Number(reg.original_paid_amount) || 0);
  }
  return Math.max(0, Number(reg.total_cost) || 0);
}

/**
 * Checks whether a registration is eligible to have its camp pass released.
 * Both primary payment and any accommodation-upgrade balance must be completed,
 * and accommodation must not be on the waiting list or in correction.
 */
export function isPassReleaseEligible(reg: any): boolean {
  if (Boolean(reg.is_cancelled)) return false;
  if (Boolean(reg.is_waiting_list)) return false;
  if (Boolean(reg.correction_requested)) return false;
  const pStatus = String(reg.payment_status || '').toLowerCase();
  if (pStatus !== 'completed') return false;
  const upgStatus = String(reg.upgrade_payment_status || '').toLowerCase();
  if (upgStatus === 'processing' || upgStatus === 'pending' || upgStatus === 'rejected') {
    return false;
  }
  return true;
}
