-- Schedule daily cloud liveness & price-change check at 10:00 Baku (06:00 UTC)
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron')
       AND EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
        CREATE EXTENSION IF NOT EXISTS pg_cron;
        CREATE EXTENSION IF NOT EXISTS pg_net;

        FOR v_job_id IN
            SELECT jobid FROM cron.job
            WHERE jobname = 'baku_estate_listing_liveness'
        LOOP
            PERFORM cron.unschedule(v_job_id);
        END LOOP;

        PERFORM cron.schedule(
            'baku_estate_listing_liveness',
            '0 6 * * *',
            $cron$SELECT public.invoke_edge_function_cron('listing-liveness-check');$cron$
        );
    END IF;
END;
$$;
