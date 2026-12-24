import { query } from '@/lib/db';

let _registrationDeskSchemaEnsured = false;

/**
 * Ensures camp_admin_allocations accepts 'registration_desk' and camp_registrations
 * has band handover tracking columns. Safe to call repeatedly.
 */
export async function ensureRegistrationDeskSchema() {
  if (_registrationDeskSchemaEnsured) return;
  try {
    await query(`
      ALTER TABLE public.camp_registrations
        ADD COLUMN IF NOT EXISTS checked_in BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS band_handed_over BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS band_handed_over_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS band_handed_over_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS band_collected_by_type VARCHAR(20),
        ADD COLUMN IF NOT EXISTS band_collected_by_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS band_collected_by_phone VARCHAR(30)
    `);

    await query(`
      DO $$
      DECLARE
          constraint_name TEXT;
      BEGIN
          SELECT conname INTO constraint_name
          FROM pg_constraint
          WHERE conrelid = 'public.camp_admin_allocations'::regclass
            AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%permission_type%';

          IF constraint_name IS NOT NULL THEN
              EXECUTE format('ALTER TABLE public.camp_admin_allocations DROP CONSTRAINT %I', constraint_name);
          END IF;
      END $$;
    `);

    await query(`
      ALTER TABLE public.camp_admin_allocations
      ADD CONSTRAINT camp_admin_allocations_permission_type_check
      CHECK (permission_type IN (
        'attendance',
        'refunds',
        'both',
        'scan_pass',
        'prasadam',
        'payment_approvals',
        'spot_registration',
        'registration_desk',
        'journey_prasadam'
      ))
    `);

    _registrationDeskSchemaEnsured = true;
  } catch (e) {
    console.warn('[ensureRegistrationDeskSchema] warning:', e);
  }
}
