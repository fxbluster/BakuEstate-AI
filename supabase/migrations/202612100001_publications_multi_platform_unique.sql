-- Allow both INSTAGRAM_REELS and TIKTOK publications for the same (listing_id, target_account_handle)

ALTER TABLE public.publications
  DROP CONSTRAINT IF EXISTS publications_listing_id_target_account_handle_key;

DROP INDEX IF EXISTS public.publications_listing_id_target_account_handle_key;

ALTER TABLE public.publications
  ADD CONSTRAINT publications_listing_account_channel_key
  UNIQUE (listing_id, target_account_handle, channel);

CREATE OR REPLACE FUNCTION public.confirm_publication_atomic(
    p_listing_id uuid,
    p_channel text,
    p_post_url text DEFAULT NULL::text,
    p_render_version_id uuid DEFAULT NULL::uuid,
    p_published_at timestamp with time zone DEFAULT now(),
    p_notes text DEFAULT NULL::text,
    p_target_account_handle text DEFAULT '@bakuestate.official'::text,
    p_channel_niche text DEFAULT 'GENERAL'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_uid UUID := auth.uid();
    v_agency_id UUID := public.current_agency_id();
    v_listing RECORD;
    v_pub public.publications%ROWTYPE;
    v_handle TEXT := COALESCE(NULLIF(BTRIM(p_target_account_handle), ''), '@bakuestate.official');
    v_niche TEXT := UPPER(COALESCE(NULLIF(BTRIM(p_channel_niche), ''), 'GENERAL'));
BEGIN
    IF v_uid IS NULL OR v_agency_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'status_code', 403, 'error', 'FORBIDDEN');
    END IF;

    SELECT id, agency_id, editorial_status INTO v_listing
    FROM public.listings
    WHERE id = p_listing_id AND agency_id = v_agency_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'status_code', 404, 'error', 'LISTING_NOT_FOUND');
    END IF;

    INSERT INTO public.publications (
        agency_id,
        assigned_agent_id,
        created_by,
        listing_id,
        render_version_id,
        channel,
        post_url,
        status,
        published_at,
        notes,
        target_account_handle,
        channel_niche
    )
    VALUES (
        v_agency_id,
        v_uid,
        v_uid,
        p_listing_id,
        p_render_version_id,
        UPPER(BTRIM(p_channel)),
        NULLIF(BTRIM(p_post_url), ''),
        'PUBLISHED',
        COALESCE(p_published_at, NOW()),
        NULLIF(BTRIM(p_notes), ''),
        v_handle,
        v_niche
    )
    ON CONFLICT (listing_id, target_account_handle, channel) DO UPDATE SET
        render_version_id = COALESCE(EXCLUDED.render_version_id, public.publications.render_version_id),
        post_url = COALESCE(EXCLUDED.post_url, public.publications.post_url),
        status = 'PUBLISHED',
        published_at = EXCLUDED.published_at,
        notes = COALESCE(EXCLUDED.notes, public.publications.notes),
        channel_niche = EXCLUDED.channel_niche
    RETURNING * INTO v_pub;

    IF v_listing.editorial_status NOT IN ('PUBLISHED', 'ARCHIVED') THEN
        UPDATE public.listings
        SET editorial_status = 'PUBLISHED'
        WHERE id = p_listing_id;

        INSERT INTO public.listing_events (
            agency_id,
            listing_id,
            actor_user_id,
            event_type,
            old_value_json,
            new_value_json,
            actor
        )
        VALUES (
            v_agency_id,
            p_listing_id,
            v_uid,
            'STATUS_CHANGED',
            jsonb_build_object('editorial_status', v_listing.editorial_status),
            jsonb_build_object('editorial_status', 'PUBLISHED', 'post_url', v_pub.post_url, 'channel', v_pub.channel),
            'web_user'
        );
    END IF;

    RETURN jsonb_build_object('ok', true, 'publication', to_jsonb(v_pub));
END;
$function$;
