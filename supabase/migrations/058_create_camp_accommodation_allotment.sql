-- Migration 058: Camp-Scoped Dynamic Accommodation Allotment
-- Supports multiple venues (CV Floor, Hotels, Hostels, Ashrams),
-- rooms & dormitories inside each venue, and center/devotee-wise allotments.

CREATE TABLE IF NOT EXISTS public.camp_accommodation_venues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  camp_id UUID NOT NULL REFERENCES public.camps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  venue_type TEXT NOT NULL DEFAULT 'hostel' CHECK (venue_type IN ('cv_floor', 'hotel', 'hostel', 'ashram', 'dormitory_hall')),
  location_address TEXT,
  map_url TEXT,
  contact_name TEXT,
  contact_phone TEXT,
  gender_policy TEXT NOT NULL DEFAULT 'mixed' CHECK (gender_policy IN ('male', 'female', 'family', 'mixed')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_camp_acc_venues_camp ON public.camp_accommodation_venues(camp_id);

CREATE TABLE IF NOT EXISTS public.camp_accommodation_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  camp_id UUID NOT NULL REFERENCES public.camps(id) ON DELETE CASCADE,
  venue_id UUID NOT NULL REFERENCES public.camp_accommodation_venues(id) ON DELETE CASCADE,
  unit_name TEXT NOT NULL,
  unit_type TEXT NOT NULL DEFAULT 'room' CHECK (unit_type IN ('room', 'dormitory')),
  floor TEXT,
  capacity INTEGER NOT NULL DEFAULT 1 CHECK (capacity > 0),
  gender_policy TEXT NOT NULL DEFAULT 'mixed' CHECK (gender_policy IN ('male', 'female', 'family', 'mixed')),
  amenities TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_camp_acc_units_camp ON public.camp_accommodation_units(camp_id);
CREATE INDEX IF NOT EXISTS idx_camp_acc_units_venue ON public.camp_accommodation_units(venue_id);

CREATE TABLE IF NOT EXISTS public.camp_accommodation_allotments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  camp_id UUID NOT NULL REFERENCES public.camps(id) ON DELETE CASCADE,
  registration_id UUID NOT NULL REFERENCES public.camp_registrations(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES public.camp_accommodation_units(id) ON DELETE CASCADE,
  center_name TEXT,
  bed_label TEXT,
  allotted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  allotted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_camp_acc_allotment_reg UNIQUE (registration_id)
);

CREATE INDEX IF NOT EXISTS idx_camp_acc_allotments_camp ON public.camp_accommodation_allotments(camp_id);
CREATE INDEX IF NOT EXISTS idx_camp_acc_allotments_unit ON public.camp_accommodation_allotments(unit_id);
CREATE INDEX IF NOT EXISTS idx_camp_acc_allotments_center ON public.camp_accommodation_allotments(camp_id, center_name);
