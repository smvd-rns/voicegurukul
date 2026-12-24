-- Migration: Add band collector tracking columns to camp_registrations
ALTER TABLE public.camp_registrations
  ADD COLUMN IF NOT EXISTS band_collected_by_type VARCHAR(20),
  ADD COLUMN IF NOT EXISTS band_collected_by_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS band_collected_by_phone VARCHAR(30);
