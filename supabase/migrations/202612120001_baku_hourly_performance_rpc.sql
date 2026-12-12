-- Stateless Baku (Asia/Baku UTC+4) hourly performance aggregation RPC for Bayesian adaptive scheduling.
CREATE OR REPLACE FUNCTION public.get_baku_hourly_performance(p_agency_id uuid)
RETURNS TABLE (
    baku_hour integer,
    target_niche text,
    channel text,
    post_count bigint,
    avg_views numeric
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        EXTRACT(HOUR FROM (p.published_at AT TIME ZONE 'Asia/Baku'))::integer AS baku_hour,
        COALESCE(NULLIF(BTRIM(p.channel_niche), ''), 'GENERAL')::text AS target_niche,
        COALESCE(NULLIF(BTRIM(p.channel), ''), 'INSTAGRAM_REELS')::text AS channel,
        COUNT(*)::bigint AS post_count,
        ROUND(AVG(COALESCE(p.views_count, 0))::numeric, 2) AS avg_views
    FROM public.publications p
    WHERE p.agency_id = p_agency_id
      AND p.status = 'PUBLISHED'
      AND p.published_at IS NOT NULL
    GROUP BY 1, 2, 3
    ORDER BY 1 ASC, 2 ASC, 3 ASC;
$$;

REVOKE ALL ON FUNCTION public.get_baku_hourly_performance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_baku_hourly_performance(uuid) TO authenticated, service_role;
