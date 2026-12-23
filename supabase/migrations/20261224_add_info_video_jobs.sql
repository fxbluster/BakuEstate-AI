-- Phase 2 automated Info video pull queue (Supabase -> local Antigravity bridge)

CREATE TABLE IF NOT EXISTS public.info_video_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  target_date_baku date NOT NULL,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'CLAIMED', 'RUNNING', 'COMPLETED', 'FAILED')),
  requested_niches text[] NOT NULL DEFAULT ARRAY['AFFORDABLE', 'GENERAL', 'LUXURY']::text[],
  topics_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  worker_id text,
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  locked_at timestamptz,
  heartbeat_at timestamptz,
  conversation_id text,
  result_json jsonb,
  error_text text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT info_video_jobs_agency_idempotency_uniq UNIQUE (agency_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS info_video_jobs_claim_idx
  ON public.info_video_jobs (status, COALESCE(heartbeat_at, locked_at));

CREATE OR REPLACE FUNCTION public.set_info_video_jobs_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_info_video_jobs_updated_at ON public.info_video_jobs;
CREATE TRIGGER trg_info_video_jobs_updated_at
  BEFORE UPDATE ON public.info_video_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_info_video_jobs_updated_at();

ALTER TABLE public.info_video_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS info_video_jobs_select_agency ON public.info_video_jobs;
CREATE POLICY info_video_jobs_select_agency
  ON public.info_video_jobs
  FOR SELECT
  TO authenticated
  USING (
    agency_id IN (
      SELECT m.agency_id
      FROM public.agency_members m
      WHERE m.user_id = auth.uid()
        AND m.is_active = true
    )
  );

-- Atomic claim RPC with stale-lock zombie recovery and fencing token.
CREATE OR REPLACE FUNCTION public.claim_next_info_video_job(p_worker_id text)
RETURNS SETOF public.info_video_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job_id uuid;
BEGIN
  -- Fail any stale job that has already exhausted max_attempts.
  UPDATE public.info_video_jobs
  SET status = 'FAILED',
      error_text = 'max_attempts_exceeded',
      updated_at = now()
  WHERE status IN ('CLAIMED', 'RUNNING')
    AND COALESCE(heartbeat_at, locked_at) < now() - interval '30 minutes'
    AND attempts >= max_attempts;

  SELECT id
  INTO v_job_id
  FROM public.info_video_jobs
  WHERE attempts < max_attempts
    AND (
      status = 'PENDING'
      OR (
        status IN ('CLAIMED', 'RUNNING')
        AND COALESCE(heartbeat_at, locked_at) < now() - interval '30 minutes'
      )
    )
  ORDER BY created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_job_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.info_video_jobs
  SET status = 'CLAIMED',
      worker_id = p_worker_id,
      locked_at = now(),
      heartbeat_at = now(),
      attempts = attempts + 1,
      updated_at = now()
  WHERE id = v_job_id
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_next_info_video_job(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_info_video_job(text) TO service_role;
