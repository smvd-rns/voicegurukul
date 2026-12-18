import { query } from '@/lib/db';

let _awardsFestivalSchemaEnsured = false;

/**
 * Ensures Awards Festival tables and indexes exist in PostgreSQL.
 * Safe to call repeatedly across API routes.
 */
export async function ensureAwardsFestivalSchema() {
  if (_awardsFestivalSchemaEnsured) return;

  await query(`
    CREATE TABLE IF NOT EXISTS public.award_festivals (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      description TEXT,
      start_date DATE,
      end_date DATE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      cover_photo_url TEXT,
      cover_photo_drive_id TEXT,
      drive_folder_id TEXT,
      photos_drive_folder_id TEXT,
      eligible_centers JSONB NOT NULL DEFAULT '[]'::jsonb,
      quota_rules JSONB NOT NULL DEFAULT '[{"min_inmates":0,"max_inmates":19,"max_awards":5},{"min_inmates":20,"max_inmates":null,"max_awards":6}]'::jsonb,
      require_glorification_video BOOLEAN NOT NULL DEFAULT FALSE,
      require_glorification_text BOOLEAN NOT NULL DEFAULT FALSE,
      enable_all_devotee_glories BOOLEAN NOT NULL DEFAULT TRUE,
      video_upload_rules TEXT,
      allow_multiple_awards_per_user BOOLEAN NOT NULL DEFAULT FALSE,
      allow_multiple_users_per_award BOOLEAN NOT NULL DEFAULT FALSE,
      created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS public.festival_awards (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      festival_id UUID NOT NULL REFERENCES public.award_festivals(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      short_description TEXT,
      qualification_criteria TEXT,
      amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      photo_url TEXT,
      photo_drive_id TEXT,
      image_aspect TEXT NOT NULL DEFAULT '16:9',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS public.festival_award_nominations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      festival_id UUID NOT NULL REFERENCES public.award_festivals(id) ON DELETE CASCADE,
      award_id UUID NOT NULL REFERENCES public.festival_awards(id) ON DELETE CASCADE,
      center_name TEXT NOT NULL,
      nominee_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      nominee_type TEXT NOT NULL DEFAULT 'current',
      selected_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
      inmate_count_snapshot INTEGER NOT NULL DEFAULT 0,
      allowed_quota_snapshot INTEGER NOT NULL DEFAULT 0,
      video_url TEXT,
      video_drive_file_id TEXT,
      video_file_name TEXT,
      video_uploaded_at TIMESTAMPTZ,
      glorification_text TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS public.festival_devotee_glories (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      festival_id UUID NOT NULL REFERENCES public.award_festivals(id) ON DELETE CASCADE,
      center_name TEXT NOT NULL,
      devotee_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      glory_text TEXT NOT NULL,
      updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (festival_id, center_name, devotee_user_id)
    )
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS public.award_festival_viewers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      festival_id UUID REFERENCES public.award_festivals(id) ON DELETE CASCADE,
      granted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await query(`ALTER TABLE public.festival_awards ADD COLUMN IF NOT EXISTS image_aspect TEXT NOT NULL DEFAULT '16:9'`);
  await query(`ALTER TABLE public.award_festivals ADD COLUMN IF NOT EXISTS require_glorification_text BOOLEAN NOT NULL DEFAULT FALSE`);
  await query(`ALTER TABLE public.award_festivals ADD COLUMN IF NOT EXISTS enable_all_devotee_glories BOOLEAN NOT NULL DEFAULT TRUE`);
  await query(`ALTER TABLE public.festival_award_nominations ADD COLUMN IF NOT EXISTS glorification_text TEXT`);
  await query(`CREATE INDEX IF NOT EXISTS idx_festival_glories_festival_center ON public.festival_devotee_glories(festival_id, center_name)`);

  await query(`CREATE INDEX IF NOT EXISTS idx_festival_awards_festival_id ON public.festival_awards(festival_id)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_festival_nominations_festival_center ON public.festival_award_nominations(festival_id, center_name)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_festival_nominations_nominee ON public.festival_award_nominations(nominee_user_id)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_award_festival_viewers_user ON public.award_festival_viewers(user_id)`);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_award_festival_viewers_unique_scoped ON public.award_festival_viewers(user_id, festival_id) WHERE festival_id IS NOT NULL`);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_award_festival_viewers_unique_global ON public.award_festival_viewers(user_id) WHERE festival_id IS NULL`);

  _awardsFestivalSchemaEnsured = true;
}
