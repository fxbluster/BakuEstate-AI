import type { SupabaseClient } from "@supabase/supabase-js";
import {
  findBestDraftMatch,
  type DraftListingCandidate,
} from "./auto-match-publication";

const NICHE_HANDLES: Record<string, string> = {
  AFFORDABLE: "@baku.serfeli.evler",
  GENERAL: "@bakuestate.official",
  LUXURY: "@bakuestate.premium",
};

export async function loadUnpublishedDraftCandidates(
  supabase: SupabaseClient,
  agencyId: string,
  channel: "INSTAGRAM_REELS" | "TIKTOK"
): Promise<{
  candidates: DraftListingCandidate[];
  knownExternalIds: Set<string>;
  knownUrls: Set<string>;
}> {
  const [{ data: publishedRows }, { data: draftListings }, { data: latestRenders }] =
    await Promise.all([
      supabase
        .from("publications")
        .select("listing_id, external_post_id, post_url")
        .eq("agency_id", agencyId)
        .eq("channel", channel)
        .eq("status", "PUBLISHED"),
      supabase
        .from("listings")
        .select(
          "id, bina_id, title, location, district_normalized, price, price_azn_normalized, area, rooms, canonical_niche, pipeline_status"
        )
        .eq("agency_id", agencyId)
        .in("pipeline_status", ["DRAFT_READY", "DISPATCHED"]),
      supabase
        .from("render_versions")
        .select("id, listing_id, status, ab_metadata")
        .eq("agency_id", agencyId)
        .eq("status", "COMPLETED")
        .order("version_num", { ascending: false }),
    ]);

  const publishedListingIds = new Set(
    (publishedRows ?? []).map((r) => String(r.listing_id))
  );
  const knownExternalIds = new Set(
    (publishedRows ?? [])
      .map((r) => String(r.external_post_id || "").trim())
      .filter(Boolean)
  );
  const knownUrls = new Set(
    (publishedRows ?? [])
      .map((r) => String(r.post_url || "").trim())
      .filter(Boolean)
  );

  const renderByListing = new Map<
    string,
    { id: string; custom_caption: string | null }
  >();
  for (const rv of latestRenders ?? []) {
    const lid = String(rv.listing_id || "");
    if (lid && !renderByListing.has(lid)) {
      const meta =
        rv.ab_metadata && typeof rv.ab_metadata === "object"
          ? (rv.ab_metadata as Record<string, unknown>)
          : null;
      const customCaption =
        typeof meta?.caption_az === "string" && meta.caption_az.trim()
          ? meta.caption_az.trim()
          : null;
      renderByListing.set(lid, {
        id: String(rv.id),
        custom_caption: customCaption,
      });
    }
  }

  const candidates: DraftListingCandidate[] = [];
  for (const l of draftListings ?? []) {
    const binaIdStr = String(l.bina_id || "").trim().toUpperCase();
    if (binaIdStr.startsWith("INFO-")) continue;
    const lid = String(l.id);
    if (publishedListingIds.has(lid)) continue;
    const latestRender = renderByListing.get(lid) ?? null;
    if (!latestRender) continue;
    candidates.push({
      id: lid,
      bina_id: l.bina_id ? String(l.bina_id) : null,
      title: l.title ?? null,
      location: l.location ?? null,
      district_normalized: l.district_normalized ?? null,
      price: l.price !== null ? Number(l.price) : null,
      price_azn_normalized:
        l.price_azn_normalized !== null ? Number(l.price_azn_normalized) : null,
      area: l.area !== null ? Number(l.area) : null,
      rooms: l.rooms !== null ? Number(l.rooms) : null,
      canonical_niche: l.canonical_niche ?? "GENERAL",
      latest_render_id: latestRender.id,
      custom_caption: latestRender.custom_caption,
    });
  }

  return { candidates, knownExternalIds, knownUrls };
}

export async function tryAutoPublishMatchedVideo(params: {
  supabase: SupabaseClient;
  agencyId: string;
  channel: "INSTAGRAM_REELS" | "TIKTOK";
  niche: string;
  externalPostId: string;
  postUrl: string | null;
  caption: string | null | undefined;
  publishedAtIso: string;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  candidates: DraftListingCandidate[];
  knownExternalIds: Set<string>;
  knownUrls: Set<string>;
}): Promise<boolean> {
  const {
    supabase,
    agencyId,
    channel,
    niche,
    externalPostId,
    postUrl,
    caption,
    publishedAtIso,
    viewsCount,
    likesCount,
    commentsCount,
    sharesCount,
    candidates,
    knownExternalIds,
    knownUrls,
  } = params;

  if (knownExternalIds.has(externalPostId)) return false;
  if (postUrl && knownUrls.has(postUrl)) return false;

  // Only auto-match recent videos (within last 72h) to avoid matching old posts
  const pubMs = new Date(publishedAtIso).getTime();
  if (!Number.isFinite(pubMs) || Date.now() - pubMs > 72 * 3600 * 1000) {
    return false;
  }

  let matched = findBestDraftMatch(caption, niche, candidates);
  if (!matched && (!caption || !caption.trim()) && Date.now() - pubMs <= 24 * 3600 * 1000) {
    const nicheUpper = String(niche || "GENERAL").toUpperCase();
    const sameNiche = candidates.filter(
      (c) => String(c.canonical_niche || "GENERAL").toUpperCase() === nicheUpper
    );
    if (sameNiche.length === 1) {
      matched = sameNiche[0];
    }
  }
  if (!matched) return false;

  const idx = candidates.findIndex((c) => c.id === matched.id);
  if (idx >= 0) candidates.splice(idx, 1);
  knownExternalIds.add(externalPostId);
  if (postUrl) knownUrls.add(postUrl);

  const nowIso = new Date().toISOString();
  const nicheUpper = String(matched.canonical_niche || niche || "GENERAL").toUpperCase();
  const targetHandle = NICHE_HANDLES[nicheUpper] || "@bakuestate.official";

  const { data: existingDraft } = await supabase
    .from("publications")
    .select("id")
    .eq("agency_id", agencyId)
    .eq("listing_id", matched.id)
    .eq("channel", channel)
    .eq("status", "DRAFT_READY")
    .maybeSingle();

  const payload = {
    status: "PUBLISHED",
    published_at: publishedAtIso,
    post_url: postUrl,
    external_post_id: externalPostId,
    views_count: viewsCount,
    likes_count: likesCount,
    comments_count: commentsCount,
    shares_count: sharesCount,
    telemetry_status: "ACTIVE",
    last_scraped_at: nowIso,
    channel_niche: nicheUpper,
    target_account_handle: targetHandle,
  };

  if (existingDraft?.id) {
    const { error } = await supabase
      .from("publications")
      .update(payload)
      .eq("id", existingDraft.id)
      .eq("agency_id", agencyId);
    if (error) return false;
  } else {
    const { error } = await supabase.from("publications").insert({
      agency_id: agencyId,
      listing_id: matched.id,
      render_version_id: matched.latest_render_id,
      channel,
      ...payload,
    });
    if (error) return false;
  }

  await supabase
    .from("listings")
    .update({ pipeline_status: "DISPATCHED" })
    .eq("id", matched.id)
    .eq("agency_id", agencyId)
    .eq("pipeline_status", "DRAFT_READY");

  return true;
}
