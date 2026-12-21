-- Journey Prasadam Tables & Staff Role Constraint

CREATE TABLE IF NOT EXISTS public.camp_journey_prasadam_configs (
  camp_id UUID PRIMARY KEY REFERENCES public.camps(id) ON DELETE CASCADE,
  is_enabled BOOLEAN DEFAULT FALSE,
  collection_location TEXT DEFAULT '',
  instructions TEXT DEFAULT '',
  slots JSONB DEFAULT '[]'::jsonb,
  items JSONB DEFAULT '[]'::jsonb,
  custom_fields JSONB DEFAULT '[]'::jsonb,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.camp_journey_prasadam_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  camp_id UUID NOT NULL REFERENCES public.camps(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  poc_name TEXT NOT NULL,
  center_name TEXT DEFAULT '',
  temple_name TEXT DEFAULT '',
  phone TEXT NOT NULL,
  email TEXT DEFAULT '',
  slot_id TEXT NOT NULL,
  slot_date TEXT NOT NULL,
  slot_time TEXT NOT NULL,
  collection_location TEXT DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_meal_count INT NOT NULL DEFAULT 0,
  custom_field_values JSONB DEFAULT '{}'::jsonb,
  base_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  surcharge_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  surcharge_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'RAZORPAY',
  payment_status TEXT NOT NULL DEFAULT 'completed',
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  razorpay_signature TEXT,
  is_collected BOOLEAN DEFAULT FALSE,
  collected_at TIMESTAMPTZ,
  collected_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  collected_by_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_journey_prasadam_orders_camp
ON public.camp_journey_prasadam_orders (camp_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_journey_prasadam_orders_user
ON public.camp_journey_prasadam_orders (user_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_journey_prasadam_order_id
ON public.camp_journey_prasadam_orders (razorpay_order_id)
WHERE razorpay_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_journey_prasadam_payment_id
ON public.camp_journey_prasadam_orders (razorpay_payment_id)
WHERE razorpay_payment_id IS NOT NULL;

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
  'registration_desk',
  'journey_prasadam'
));
