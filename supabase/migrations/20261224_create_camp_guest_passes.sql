-- Migration: Create camp_guest_passes table for SuperAdmin guest passes
CREATE TABLE IF NOT EXISTS camp_guest_passes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  camp_id UUID NULL REFERENCES camps(id) ON DELETE SET NULL,
  guest_name VARCHAR(255) NOT NULL,
  valid_from DATE NOT NULL,
  valid_to DATE NOT NULL,
  allowed_meals JSONB NOT NULL DEFAULT '["Breakfast","Lunch","Dinner","Milk"]'::jsonb,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  meals_served JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE camp_guest_passes
  ADD COLUMN IF NOT EXISTS camp_id UUID NULL REFERENCES camps(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_camp_guest_passes_active_dates
  ON camp_guest_passes (is_active, valid_from, valid_to);

CREATE INDEX IF NOT EXISTS idx_camp_guest_passes_camp_id
  ON camp_guest_passes (camp_id);
