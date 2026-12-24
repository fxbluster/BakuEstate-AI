-- Self-Improving, Reference-Driven Info Video Engine (Phase 1)
-- Additive & backward-compatible migration for:
--   1. public.video_genomes (immutable creative DNA)
--   2. public.render_versions (genome FK, platform_variant, QA & experiment state)
--   3. public.info_video_jobs (contract_version, stage, stage_updated_at, expected_variants_json, error_code)
--   4. public.claim_next_info_video_job(p_worker_id text) RPC (v2.0 return shape)
--   5. public.patch_niche_rules_key(p_agency_id uuid, p_key text, p_value jsonb) atomic RPC

-- -----------------------------------------------------------------------------
-- 1. public.video_genomes (immutable creative DNA only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.video_genomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  genome_spec_hash text NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  parent_genome_id uuid NULL REFERENCES public.video_genomes(id),
  platform_variant text NOT NULL
    CHECK (platform_variant IN ('SHARED', 'INSTAGRAM_REELS', 'TIKTOK')),
  renderer_version text NOT NULL,
  reference_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  format_blueprint text NOT NULL,
  hook_archetype text NOT NULL,
  pacing_bucket text NOT NULL,
  cta_style text NOT NULL,
  palette_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  typography_id text NOT NULL DEFAULT 'v8_editorial',
  motion_profile text NOT NULL DEFAULT 'v8_cut_2s',
  caption_style text NOT NULL DEFAULT 'word_stroke_pop',
  voice_id text NOT NULL,
  tts_speed numeric(3,2) NOT NULL DEFAULT 1.00,
  sfx_pack_id text NOT NULL DEFAULT 'v8_sfx',
  mutation_diff jsonb NOT NULL DEFAULT '[]'::jsonb,
  mutated_dimension text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_video_genomes_agency_hash UNIQUE (agency_id, genome_spec_hash)
);

CREATE INDEX IF NOT EXISTS idx_video_genomes_macro_lookup
  ON public.video_genomes (
    agency_id,
    platform_variant,
    format_blueprint,
    hook_archetype,
    pacing_bucket,
    cta_style
  );

ALTER TABLE public.video_genomes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS video_genomes_select_agency ON public.video_genomes;
CREATE POLICY video_genomes_select_agency
  ON public.video_genomes
  FOR SELECT
  TO authenticated
  USING (public.is_agency_member(agency_id));

DROP POLICY IF EXISTS video_genomes_insert_admin_smm ON public.video_genomes;
CREATE POLICY video_genomes_insert_admin_smm
  ON public.video_genomes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_agency_member(agency_id)
    AND public.current_agency_role() IN ('ADMIN', 'SMM')
  );

DROP POLICY IF EXISTS video_genomes_update_admin_smm ON public.video_genomes;
CREATE POLICY video_genomes_update_admin_smm
  ON public.video_genomes
  FOR UPDATE
  TO authenticated
  USING (
    public.is_agency_member(agency_id)
    AND public.current_agency_role() IN ('ADMIN', 'SMM')
  )
  WITH CHECK (
    public.is_agency_member(agency_id)
    AND public.current_agency_role() IN ('ADMIN', 'SMM')
  );

DROP POLICY IF EXISTS video_genomes_delete_admin_smm ON public.video_genomes;
CREATE POLICY video_genomes_delete_admin_smm
  ON public.video_genomes
  FOR DELETE
  TO authenticated
  USING (
    public.is_agency_member(agency_id)
    AND public.current_agency_role() IN ('ADMIN', 'SMM')
  );

-- -----------------------------------------------------------------------------
-- 2. public.render_versions (additive columns & variant-scoped unique key)
-- -----------------------------------------------------------------------------
ALTER TABLE public.render_versions
  ADD COLUMN IF NOT EXISTS genome_id uuid NULL REFERENCES public.video_genomes(id),
  ADD COLUMN IF NOT EXISTS platform_variant text NOT NULL DEFAULT 'SHARED'
    CHECK (platform_variant IN ('SHARED', 'INSTAGRAM_REELS', 'TIKTOK')),
  ADD COLUMN IF NOT EXISTS arm_role text NULL
    CHECK (arm_role IS NULL OR arm_role IN ('CHAMPION', 'CHALLENGER', 'EXPLORE', 'BASELINE_FALLBACK')),
  ADD COLUMN IF NOT EXISTS experiment_id text NULL,
  ADD COLUMN IF NOT EXISTS qa_status text NULL
    CHECK (qa_status IS NULL OR qa_status IN ('PASS', 'WARN', 'FAIL', 'FALLBACK')),
  ADD COLUMN IF NOT EXISTS qa_report_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.render_versions
  DROP CONSTRAINT IF EXISTS uq_render_versions_listing_version;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_render_versions_listing_variant_version'
      AND conrelid = 'public.render_versions'::regclass
  ) THEN
    ALTER TABLE public.render_versions
      ADD CONSTRAINT uq_render_versions_listing_variant_version
      UNIQUE (listing_id, platform_variant, version_num);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_render_versions_genome_id
  ON public.render_versions (genome_id)
  WHERE genome_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_render_versions_listing_variant_ver
  ON public.render_versions (listing_id, platform_variant, version_num DESC);

-- -----------------------------------------------------------------------------
-- 3. public.info_video_jobs (additive contract v2.0 columns)
-- -----------------------------------------------------------------------------
ALTER TABLE public.info_video_jobs
  ADD COLUMN IF NOT EXISTS contract_version text NOT NULL DEFAULT '1.0',
  ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'QUEUED'
    CHECK (stage IN ('QUEUED', 'REF_EXTRACT', 'TTS', 'RENDER', 'QA', 'UPLOAD', 'COMPLETED', 'FAILED')),
  ADD COLUMN IF NOT EXISTS stage_updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS expected_variants_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS error_code text NULL;

-- -----------------------------------------------------------------------------
-- 4. RPC: public.claim_next_info_video_job(p_worker_id text)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.claim_next_info_video_job(text);

CREATE FUNCTION public.claim_next_info_video_job(p_worker_id text)
RETURNS TABLE (
  id uuid,
  agency_id uuid,
  target_date_baku date,
  status text,
  contract_version text,
  topics_json jsonb,
  expected_variants_json jsonb,
  stage text,
  worker_id text,
  heartbeat_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job_id uuid;
BEGIN
  -- Fail any stale job that has already exhausted max_attempts.
  UPDATE public.info_video_jobs AS j
  SET status = 'FAILED',
      stage = 'FAILED',
      stage_updated_at = now(),
      error_text = 'max_attempts_exceeded',
      updated_at = now()
  WHERE j.status IN ('CLAIMED', 'RUNNING')
    AND COALESCE(j.heartbeat_at, j.locked_at) < now() - interval '30 minutes'
    AND j.attempts >= j.max_attempts;

  SELECT j.id
  INTO v_job_id
  FROM public.info_video_jobs AS j
  WHERE j.attempts < j.max_attempts
    AND (
      j.status = 'PENDING'
      OR (
        j.status IN ('CLAIMED', 'RUNNING')
        AND COALESCE(j.heartbeat_at, j.locked_at) < now() - interval '30 minutes'
      )
    )
  ORDER BY j.created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_job_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.info_video_jobs AS j
  SET status = 'CLAIMED',
      worker_id = p_worker_id,
      locked_at = now(),
      heartbeat_at = now(),
      stage_updated_at = now(),
      attempts = j.attempts + 1,
      updated_at = now()
  WHERE j.id = v_job_id
  RETURNING
    j.id,
    j.agency_id,
    j.target_date_baku,
    j.status,
    j.contract_version,
    j.topics_json,
    j.expected_variants_json,
    j.stage,
    j.worker_id,
    j.heartbeat_at;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_next_info_video_job(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_info_video_job(text) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. RPC: public.patch_niche_rules_key(p_agency_id uuid, p_key text, p_value jsonb)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.patch_niche_rules_key(
  p_agency_id uuid,
  p_key text,
  p_value jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current jsonb;
  v_updated jsonb;
BEGIN
  IF p_agency_id IS NULL THEN
    RAISE EXCEPTION 'p_agency_id must not be null';
  END IF;

  IF p_key IS NULL OR length(btrim(p_key)) = 0 THEN
    RAISE EXCEPTION 'p_key must not be null or empty';
  END IF;

  SELECT s.niche_rules_json
  INTO v_current
  FROM public.agency_settings AS s
  WHERE s.agency_id = p_agency_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'agency_settings not found for agency_id %', p_agency_id;
  END IF;

  v_updated := jsonb_set(
    COALESCE(v_current, '{}'::jsonb),
    ARRAY[p_key],
    COALESCE(p_value, 'null'::jsonb),
    true
  );

  UPDATE public.agency_settings AS s
  SET niche_rules_json = v_updated,
      updated_at = now()
  WHERE s.agency_id = p_agency_id;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.patch_niche_rules_key(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.patch_niche_rules_key(uuid, text, jsonb) TO service_role;
