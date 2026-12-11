-- Migration: Add Spot Registration role, invites table, and tracking on camp_registrations

-- 1. Update camp_admin_allocations permission_type CHECK constraint to include all current roles + spot_registration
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
CHECK (permission_type IN ('attendance', 'refunds', 'both', 'scan_pass', 'prasadam', 'payment_approvals', 'spot_registration'));

-- 2. Create camp_spot_registrations table
CREATE TABLE IF NOT EXISTS public.camp_spot_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    camp_id UUID NOT NULL REFERENCES public.camps(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    invited_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'used', 'revoked')),
    registration_id UUID REFERENCES public.camp_registrations(id) ON DELETE SET NULL,
    notes TEXT,
    used_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revoked_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_camp_spot_reg_camp_user ON public.camp_spot_registrations(camp_id, user_id, status);
CREATE INDEX IF NOT EXISTS idx_camp_spot_reg_camp_email ON public.camp_spot_registrations(camp_id, lower(email), status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_pending_spot_reg
ON public.camp_spot_registrations (camp_id, user_id)
WHERE status = 'pending';

CREATE OR REPLACE FUNCTION update_camp_spot_registrations_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE 'plpgsql';

DROP TRIGGER IF EXISTS trg_camp_spot_registrations_timestamp ON public.camp_spot_registrations;

CREATE TRIGGER trg_camp_spot_registrations_timestamp
BEFORE UPDATE ON public.camp_spot_registrations
FOR EACH ROW
EXECUTE FUNCTION update_camp_spot_registrations_updated_at();

-- 3. Add spot registration tracking columns to camp_registrations
ALTER TABLE public.camp_registrations
ADD COLUMN IF NOT EXISTS is_spot_registration BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS spot_invited_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
ADD COLUMN IF NOT EXISTS spot_registration_id UUID REFERENCES public.camp_spot_registrations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_camp_reg_is_spot ON public.camp_registrations(camp_id, is_spot_registration) WHERE is_spot_registration = TRUE;
