-- Migration: Add Registration Desk staff role and band handover tracking on camp_registrations

-- 1. Update camp_admin_allocations permission_type CHECK constraint to include registration_desk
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
  'registration_desk'
));

-- 2. Add band handover tracking columns to camp_registrations
ALTER TABLE public.camp_registrations
ADD COLUMN IF NOT EXISTS band_handed_over BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS band_handed_over_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN IF NOT EXISTS band_handed_over_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_camp_reg_band_handed_over
ON public.camp_registrations (camp_id, band_handed_over);
