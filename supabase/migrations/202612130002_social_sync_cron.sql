-- Schedule 24/7 cloud social metrics sync every 30 minutes via pg_cron -> Edge Function `social-sync`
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
            WHERE jobname = 'baku_estate_social_sync'
        LOOP
            PERFORM cron.unschedule(v_job_id);
        END LOOP;

        PERFORM cron.schedule(
            'baku_estate_social_sync',
            '*/30 * * * *',
            $cron$SELECT public.invoke_edge_function_cron('social-sync');$cron$
        );
    END IF;
END;
$$;
