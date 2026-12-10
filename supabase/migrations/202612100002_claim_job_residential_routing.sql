-- Route PREFLIGHT_CHECK jobs to active residential workers (worker_id LIKE 'res-%')
-- while keeping cloud worker fallback when no residential worker is online.

CREATE OR REPLACE FUNCTION public.claim_next_pipeline_job(
    p_worker_id text,
    p_lease_minutes integer DEFAULT 5
)
RETURNS SETOF pipeline_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_lease_mins INT := GREATEST(1, COALESCE(p_lease_minutes, 5));
    v_worker_id TEXT := BTRIM(COALESCE(p_worker_id, ''));
    v_is_residential BOOLEAN := v_worker_id LIKE 'res-%';
    v_claimed public.pipeline_jobs%ROWTYPE;
BEGIN
    IF v_worker_id = '' THEN
        RAISE EXCEPTION 'p_worker_id must not be empty';
    END IF;

    -- 0. Finalize any QUEUED jobs whose cancel_requested_at was set before claim
    UPDATE public.pipeline_jobs
    SET status = 'CANCELLED',
        finished_at = NOW(),
        locked_by = NULL,
        lease_expires_at = NULL
    WHERE status = 'QUEUED'
      AND cancel_requested_at IS NOT NULL;

    -- 1. Expire stale AUTO jobs past their TTL
    UPDATE public.pipeline_jobs
    SET status = 'EXPIRED',
        finished_at = NOW(),
        locked_by = NULL,
        lease_expires_at = NULL,
        error_message = COALESCE(error_message, 'AUTO job TTL expired before worker claim')
    WHERE status = 'QUEUED'
      AND trigger_source = 'AUTO_SCHEDULER'
      AND expires_at IS NOT NULL
      AND expires_at < NOW();

    -- 2a. Fail timed-out RUNNING jobs that exhausted max_attempts
    UPDATE public.pipeline_jobs
    SET status = 'FAILED',
        finished_at = NOW(),
        locked_by = NULL,
        lease_expires_at = NULL,
        error_message = COALESCE(error_message, 'Worker lease expired after max attempts')
    WHERE status = 'RUNNING'
      AND lease_expires_at IS NOT NULL
      AND lease_expires_at < NOW()
      AND attempts >= max_attempts;

    -- 2b. Requeue timed-out RUNNING jobs that still have retry attempts left
    UPDATE public.pipeline_jobs
    SET status = 'QUEUED',
        locked_by = NULL,
        lease_expires_at = NULL
    WHERE status = 'RUNNING'
      AND lease_expires_at IS NOT NULL
      AND lease_expires_at < NOW()
      AND attempts < max_attempts;

    -- 3. Atomically claim next uncancelled QUEUED job via FOR UPDATE SKIP LOCKED
    WITH next_job AS (
        SELECT id
        FROM public.pipeline_jobs
        WHERE status = 'QUEUED'
          AND cancel_requested_at IS NULL
          AND (
              trigger_source <> 'AUTO_SCHEDULER'
              OR expires_at IS NULL
              OR expires_at >= NOW()
          )
          AND (
              (v_is_residential AND job_type = 'PREFLIGHT_CHECK')
              OR (
                  NOT v_is_residential
                  AND (
                      job_type <> 'PREFLIGHT_CHECK'
                      OR NOT EXISTS (
                          SELECT 1
                          FROM public.worker_heartbeats wh
                          WHERE wh.worker_id LIKE 'res-%'
                            AND wh.last_seen_at >= NOW() - INTERVAL '45 seconds'
                      )
                  )
              )
          )
        ORDER BY
            CASE WHEN trigger_source IN ('WEB_UI', 'TELEGRAM_WEBHOOK') THEN 0 ELSE 1 END ASC,
            created_at ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
    )
    UPDATE public.pipeline_jobs j
    SET status = 'RUNNING',
        attempts = j.attempts + 1,
        locked_by = v_worker_id,
        started_at = COALESCE(j.started_at, NOW()),
        lease_expires_at = NOW() + make_interval(mins => v_lease_mins)
    FROM next_job
    WHERE j.id = next_job.id
    RETURNING j.* INTO v_claimed;

    PERFORM public.record_worker_heartbeat(v_worker_id, v_claimed.id, '{}'::jsonb);

    IF v_claimed.id IS NOT NULL THEN
        RETURN NEXT v_claimed;
    END IF;
    RETURN;
END;
$function$;
