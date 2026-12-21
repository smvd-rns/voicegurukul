import { query } from '@/lib/db';

let _journeyPrasadamSchemaEnsured = false;

export interface JourneyPrasadamSlot {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  label?: string;
  isActive: boolean;
}

export interface JourneyPrasadamItem {
  id: string;
  name: string;
  price: number;
  description?: string;
  isActive: boolean;
}

export interface JourneyPrasadamCustomField {
  id: string;
  label: string;
  type: 'text' | 'number' | 'select';
  required: boolean;
  options?: string[];
}

export interface JourneyPrasadamConfig {
  campId: string;
  isEnabled: boolean;
  collectionLocation: string;
  instructions: string;
  slots: JourneyPrasadamSlot[];
  items: JourneyPrasadamItem[];
  customFields: JourneyPrasadamCustomField[];
  surchargePercent: number;
}

export interface JourneyPrasadamOrderItem {
  itemId: string;
  name: string;
  price: number;
  quantity: number;
  subtotal: number;
}

export interface JourneyPrasadamOrder {
  id: string;
  camp_id: string;
  user_id?: string | null;
  poc_name: string;
  center_name: string;
  phone: string;
  email: string;
  slot_id: string;
  slot_date: string;
  slot_time: string;
  collection_location: string;
  items: JourneyPrasadamOrderItem[];
  total_meal_count: number;
  custom_field_values: Record<string, any>;
  base_amount: number;
  surcharge_percent: number;
  surcharge_amount: number;
  total_paid: number;
  payment_method: string;
  payment_status: string;
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  is_collected: boolean;
  collected_at?: string | null;
  collected_by?: string | null;
  collected_by_name?: string | null;
  created_at: string;
  updated_at?: string;
}

/**
 * Ensures Journey Prasadam tables and camp_admin_allocations constraint exist.
 * Safe to call repeatedly.
 */
export async function ensureJourneyPrasadamSchema() {
  if (_journeyPrasadamSchemaEnsured) return;
  try {
    await query(`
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
    `);

    await query(`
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
    `);

    await query(`
      ALTER TABLE public.camp_journey_prasadam_orders
      ADD COLUMN IF NOT EXISTS temple_name TEXT DEFAULT '';
    `);

    await query(`
      CREATE INDEX IF NOT EXISTS idx_journey_prasadam_orders_camp
      ON public.camp_journey_prasadam_orders (camp_id, created_at DESC);
    `);

    await query(`
      CREATE INDEX IF NOT EXISTS idx_journey_prasadam_orders_user
      ON public.camp_journey_prasadam_orders (user_id, created_at DESC);
    `);

    await query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_journey_prasadam_order_id
      ON public.camp_journey_prasadam_orders (razorpay_order_id)
      WHERE razorpay_order_id IS NOT NULL;
    `);

    await query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_journey_prasadam_payment_id
      ON public.camp_journey_prasadam_orders (razorpay_payment_id)
      WHERE razorpay_payment_id IS NOT NULL;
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

    _journeyPrasadamSchemaEnsured = true;
  } catch (e) {
    console.warn('[ensureJourneyPrasadamSchema] warning:', e);
  }
}

export function formatTime12Hour(timeStr: string): string {
  const clean = String(timeStr || '').trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return clean;
  let hours = Number(match[1]);
  const minutes = match[2];
  if (isNaN(hours) || hours < 0 || hours > 23) return clean;
  const period = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${period}`;
}

export function formatSlotTimeRange(slot: Pick<JourneyPrasadamSlot, 'startTime' | 'endTime' | 'label'>): string {
  const start = formatTime12Hour(slot.startTime);
  const end = slot.endTime ? formatTime12Hour(slot.endTime) : '';
  const base = end ? `${start} - ${end}` : start;
  return slot.label ? `${base} (${slot.label})` : base;
}
