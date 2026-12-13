-- Growth Roadmap v2: 4-day-type Baku hourly performance RPC + IG Graph API v21.0 Insights columns

ALTER TABLE public.publications
  ADD COLUMN IF NOT EXISTS saves_count INT NOT NULL DEFAULT 0 CHECK (saves_count >= 0),
  ADD COLUMN IF NOT EXISTS avg_watch_sec NUMERIC(8,2) CHECK (avg_watch_sec >= 0),
  ADD COLUMN IF NOT EXISTS reach_count INT NOT NULL DEFAULT 0 CHECK (reach_count >= 0);

DROP FUNCTION IF EXISTS public.get_baku_hourly_performance(uuid);

CREATE OR REPLACE FUNCTION public.get_baku_hourly_performance(p_agency_id uuid)
RETURNS TABLE (
    baku_hour integer,
    day_type text,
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
        CASE EXTRACT(DOW FROM (p.published_at AT TIME ZONE 'Asia/Baku'))::integer
            WHEN 0 THEN 'SUNDAY'
            WHEN 5 THEN 'FRIDAY'
            WHEN 6 THEN 'SATURDAY'
            ELSE 'WEEKDAY'
        END::text AS day_type,
        COALESCE(NULLIF(BTRIM(p.channel_niche), ''), 'GENERAL')::text AS target_niche,
        COALESCE(NULLIF(BTRIM(p.channel), ''), 'INSTAGRAM_REELS')::text AS channel,
        COUNT(*)::bigint AS post_count,
        ROUND(AVG(COALESCE(p.views_count, 0))::numeric, 2) AS avg_views
    FROM public.publications p
    WHERE p.agency_id = p_agency_id
      AND p.status = 'PUBLISHED'
      AND p.published_at IS NOT NULL
    GROUP BY 1, 2, 3, 4
    ORDER BY 1 ASC, 2 ASC, 3 ASC, 4 ASC;
$$;

REVOKE ALL ON FUNCTION public.get_baku_hourly_performance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_baku_hourly_performance(uuid) TO authenticated, service_role;
