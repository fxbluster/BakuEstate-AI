import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addDaysToBakuDate,
  buildGrowthRoadmapPayload,
  buildHourlyPerfFromPublications,
  deriveGrowthPhase,
  getOperationalBakuDateParts,
  normalizeActiveNiche,
  normalizeGrowthPlanConfig,
  parseSlotKeyFromStorage,
  resolveDailyListingCap,
  type HourlyPerfRow,
  type RoadmapPublicationInput,
} from "@/lib/growth-roadmap";
import type {
  ActiveChannelNiche,
  GrowthRoadmapPayload,
  IgAccountInsightsSummary,
  ReadyDraftPreview,
  SlotKey,
  TikTokAccountInsightsSummary,
} from "@/lib/types";

export async function loadAgencyGrowthRoadmap(
  supabase: SupabaseClient,
  agencyId: string,
  now: Date = new Date()
): Promise<GrowthRoadmapPayload> {
  const bakuNow = getOperationalBakuDateParts(now);
  const cutoff30dIso = `${addDaysToBakuDate(bakuNow.date_baku, -30)}T00:00:00+04:00`;

  const [settingsRes, initialPubsRes, draftsRes, leadsRes, rpcRes] = await Promise.all([
    supabase
      .from("agency_settings")
      .select("niche_rules_json")
      .eq("agency_id", agencyId)
      .maybeSingle(),
    supabase
      .from("publications")
      .select(
        "id, listing_id, channel, channel_niche, target_account_handle, published_at, status, views_count, likes_count, comments_count, shares_count, saves_count, avg_watch_sec, reach_count, post_url, render_versions(hook_type, duration_bucket), listings(bina_id, title, price_azn_normalized, district_normalized, area)"
      )
      .eq("agency_id", agencyId)
      .eq("status", "PUBLISHED"),
    supabase
      .from("listings")
      .select(
        "id, bina_id, title, price_azn_normalized, district_normalized, photo_urls, canonical_niche, editorial_status, render_versions!inner(status)"
      )
      .eq("agency_id", agencyId)
      .eq("render_versions.status", "COMPLETED"),
    supabase
      .from("buyer_leads")
      .select("id", { count: "exact", head: true })
      .eq("agency_id", agencyId)
      .gte("created_at", cutoff30dIso),
    supabase.rpc("get_baku_hourly_performance", { p_agency_id: agencyId }),
  ]);

  let pubRows: Array<Record<string, unknown>> = (initialPubsRes.data || []) as Array<
    Record<string, unknown>
  >;
  if (initialPubsRes.error) {
    const fallbackPubsRes = await supabase
      .from("publications")
      .select(
        "listing_id, channel, channel_niche, target_account_handle, published_at, status, views_count, likes_count, comments_count, shares_count, render_versions(hook_type, duration_bucket)"
      )
      .eq("agency_id", agencyId)
      .eq("status", "PUBLISHED");
    if (!fallbackPubsRes.error) {
      pubRows = (fallbackPubsRes.data || []) as Array<Record<string, unknown>>;
    }
  }

  const nicheRules = (settingsRes.data?.niche_rules_json || {}) as Record<string, unknown>;
  const growthPlanRaw = (nicheRules.growth_plan || null) as Record<string, unknown> | null;
  const channelsRaw = (nicheRules.channels || {}) as Record<string, { handle?: string }>;

  const channelHandles: Partial<Record<ActiveChannelNiche, string>> = {
    AFFORDABLE: channelsRaw.AFFORDABLE?.handle,
    GENERAL: channelsRaw.GENERAL?.handle,
    LUXURY: channelsRaw.LUXURY?.handle,
  };

  const publications: RoadmapPublicationInput[] = pubRows.map((r) => {
    const rvRaw = r.render_versions as
      | { hook_type?: string | null; duration_bucket?: string | null }
      | Array<{ hook_type?: string | null; duration_bucket?: string | null }>
      | null
      | undefined;
    const rv = Array.isArray(rvRaw) ? rvRaw[0] : rvRaw;
    const listingRaw = r.listings as
      | {
          bina_id?: string | null;
          title?: string | null;
          price_azn_normalized?: number | null;
          district_normalized?: string | null;
          area?: number | null;
        }
      | Array<{
          bina_id?: string | null;
          title?: string | null;
          price_azn_normalized?: number | null;
          district_normalized?: string | null;
          area?: number | null;
        }>
      | null
      | undefined;
    const listing = Array.isArray(listingRaw) ? listingRaw[0] : listingRaw;
    return {
      publication_id: (r.id as string | null) ?? null,
      listing_id: (r.listing_id as string | null) ?? null,
      bina_id: listing?.bina_id ?? null,
      channel: (r.channel as string | null) ?? null,
      channel_niche: (r.channel_niche as string | null) ?? null,
      target_account_handle: (r.target_account_handle as string | null) ?? null,
      published_at: (r.published_at as string | null) ?? null,
      status: (r.status as string | null) ?? null,
      views_count: (r.views_count as number | null) ?? null,
      likes_count: (r.likes_count as number | null) ?? null,
      comments_count: (r.comments_count as number | null) ?? null,
      shares_count: (r.shares_count as number | null) ?? null,
      saves_count: (r.saves_count as number | null) ?? null,
      avg_watch_sec: (r.avg_watch_sec as number | null) ?? null,
      reach_count: (r.reach_count as number | null) ?? null,
      post_url: (r.post_url as string | null) ?? null,
      listing_title: listing?.title ?? null,
      price_azn: listing?.price_azn_normalized ?? null,
      district: listing?.district_normalized ?? null,
      area_sqm: listing?.area ?? null,
      hook_type: rv?.hook_type ?? null,
      duration_bucket: rv?.duration_bucket ?? null,
    };
  });

  const readyDraftsByNiche: Record<ActiveChannelNiche, number> = {
    AFFORDABLE: 0,
    GENERAL: 0,
    LUXURY: 0,
  };
  const readyDraftItemsByNiche: Partial<Record<ActiveChannelNiche, ReadyDraftPreview>> = {};
  const readyInfoDraftsByNiche: Record<ActiveChannelNiche, number> = {
    AFFORDABLE: 0,
    GENERAL: 0,
    LUXURY: 0,
  };
  const readyInfoDraftItemsByNiche: Partial<Record<ActiveChannelNiche, ReadyDraftPreview>> = {};
  const seenDraftIds = new Set<string>();
  const publishedListingIds = new Set(
    publications
      .filter((p) => p.status === "PUBLISHED" && Boolean(p.listing_id))
      .map((p) => String(p.listing_id))
  );
  for (const row of (draftsRes.data || []) as Array<{
    id: string;
    bina_id?: string | null;
    title?: string | null;
    price_azn_normalized?: number | string | null;
    district_normalized?: string | null;
    photo_urls?: unknown;
    canonical_niche?: string | null;
    editorial_status?: string | null;
  }>) {
    if (!row?.id || seenDraftIds.has(row.id)) continue;
    if (
      row.editorial_status === "PUBLISHED" ||
      row.editorial_status === "ARCHIVED" ||
      publishedListingIds.has(row.id)
    ) {
      continue;
    }
    seenDraftIds.add(row.id);
    const niche = normalizeActiveNiche(row.canonical_niche);
    const isInfoDraft = String(row.bina_id || "").startsWith("INFO-");
    const photos = Array.isArray(row.photo_urls) ? row.photo_urls : [];
    const firstPhoto = typeof photos[0] === "string" ? photos[0] : null;
    const parsedPrice =
      row.price_azn_normalized !== null && row.price_azn_normalized !== undefined
        ? Number(row.price_azn_normalized)
        : NaN;
    const preview: ReadyDraftPreview | null = row.bina_id
      ? {
          listing_id: row.id,
          bina_id: row.bina_id,
          title: row.title?.trim() || `Elan #${row.bina_id}`,
          price_azn: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null,
          district: row.district_normalized ?? null,
          thumbnail_url: firstPhoto,
        }
      : null;
    if (isInfoDraft) {
      readyInfoDraftsByNiche[niche] += 1;
      if (preview && !readyInfoDraftItemsByNiche[niche]) {
        readyInfoDraftItemsByNiche[niche] = preview;
      }
    } else {
      readyDraftsByNiche[niche] += 1;
      if (preview && !readyDraftItemsByNiche[niche]) {
        readyDraftItemsByNiche[niche] = preview;
      }
    }
  }

  let hourlyRows: HourlyPerfRow[];
  if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
    hourlyRows = rpcRes.data as HourlyPerfRow[];
  } else {
    hourlyRows = buildHourlyPerfFromPublications(publications);
  }

  const igAccountInsights = nicheRules.ig_account_insights as
    | Record<string, IgAccountInsightsSummary>
    | undefined;
  const tiktokAccountInsights = nicheRules.tiktok_account_insights as
    | Record<string, TikTokAccountInsightsSummary>
    | undefined;
  const bakuToday = getOperationalBakuDateParts(now).date_baku;
  const earliestPub =
    publications
      .filter((p) => p.status === "PUBLISHED" && p.published_at)
      .map((p) => p.published_at!)
      .sort((a, b) => a.localeCompare(b))[0] || null;
  const cfg = normalizeGrowthPlanConfig(growthPlanRaw, earliestPub, now);
  const startMs = Date.parse(cfg.started_at);
  const daysSinceStart = Number.isFinite(startMs)
    ? Math.max(1, Math.floor((now.getTime() - startMs) / 86_400_000) + 1)
    : 1;
  const dualSlotActive = resolveDailyListingCap(daysSinceStart, cfg.daily_listing_cap_override) >= 6;
  void deriveGrowthPhase(daysSinceStart);

  const rawDailyTicks = (
    nicheRules.daily_ticks as Record<string, unknown> | undefined
  )?.[bakuToday];
  const dailyTicks: (ActiveChannelNiche | SlotKey | string)[] = Array.isArray(rawDailyTicks)
    ? rawDailyTicks
        .map((n) => parseSlotKeyFromStorage(String(n), dualSlotActive))
        .filter((v, i, arr) => arr.indexOf(v) === i)
    : [];
  const rawScheduledTicks = (
    nicheRules.scheduled_ticks as Record<string, unknown> | undefined
  )?.[bakuToday];
  const scheduledTicks: (ActiveChannelNiche | SlotKey | string)[] = Array.isArray(rawScheduledTicks)
    ? rawScheduledTicks
        .map((n) => parseSlotKeyFromStorage(String(n), dualSlotActive))
        .filter((v, i, arr) => arr.indexOf(v) === i)
    : [];
  const rawScheduledTimes = (
    nicheRules.scheduled_times as Record<string, unknown> | undefined
  )?.[bakuToday];
  const scheduledTimes: Partial<Record<ActiveChannelNiche | SlotKey | string, string>> = {};
  if (rawScheduledTimes && typeof rawScheduledTimes === "object" && !Array.isArray(rawScheduledTimes)) {
    for (const [k, v] of Object.entries(rawScheduledTimes as Record<string, unknown>)) {
      if (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim())) {
        scheduledTimes[parseSlotKeyFromStorage(k, dualSlotActive)] = v.trim();
      }
    }
  }

  const dailyBasePhase = `DAILY_BASE_${bakuToday}`;
  const dailyBaseByPubId: Record<string, { views: number; likes: number; comments: number }> = {};
  try {
    const { data: baseRows } = await supabase
      .from("publication_telemetry_snapshots")
      .select("publication_id, views_count, likes_count, comments_count")
      .eq("agency_id", agencyId)
      .eq("snapshot_phase", dailyBasePhase);
    if (Array.isArray(baseRows) && baseRows.length > 0) {
      for (const br of baseRows as Array<{
        publication_id?: string | null;
        views_count?: number | null;
        likes_count?: number | null;
        comments_count?: number | null;
      }>) {
        if (!br.publication_id) continue;
        dailyBaseByPubId[String(br.publication_id)] = {
          views: Math.max(0, Number(br.views_count || 0)),
          likes: Math.max(0, Number(br.likes_count || 0)),
          comments: Math.max(0, Number(br.comments_count || 0)),
        };
      }
    } else {
      const seedRows = publications
        .filter((p) => p.status === "PUBLISHED" && p.publication_id)
        .map((p) => ({
          agency_id: agencyId,
          publication_id: String(p.publication_id),
          snapshot_phase: dailyBasePhase,
          views_count: Math.max(0, Number(p.views_count || 0)),
          likes_count: Math.max(0, Number(p.likes_count || 0)),
          comments_count: Math.max(0, Number(p.comments_count || 0)),
        }));
      if (seedRows.length > 0) {
        const { error: snapErr } = await supabase
          .from("publication_telemetry_snapshots")
          .insert(seedRows);
        if (!snapErr) {
          for (const sr of seedRows) {
            dailyBaseByPubId[sr.publication_id] = {
              views: sr.views_count,
              likes: sr.likes_count,
              comments: sr.comments_count,
            };
          }
        }
      }
    }
  } catch {
    // Non-fatal: snapshot table optional fallback
  }

  const roadmap = buildGrowthRoadmapPayload({
    now,
    growthPlanRaw,
    publications,
    hourlyRows,
    readyDraftsByNiche,
    readyDraftItemsByNiche,
    readyInfoDraftsByNiche,
    readyInfoDraftItemsByNiche,
    leads30d: leadsRes.count || 0,
    channelHandles,
    igAccountInsights:
      igAccountInsights && typeof igAccountInsights === "object" ? igAccountInsights : undefined,
    tiktokAccountInsights:
      tiktokAccountInsights && typeof tiktokAccountInsights === "object"
        ? tiktokAccountInsights
        : undefined,
    dailyTicks,
    scheduledTicks,
    scheduledTimes,
    dailyBaseByPubId,
  });

  const socialSyncHealth = nicheRules.social_sync_health;
  if (socialSyncHealth && typeof socialSyncHealth === "object") {
    roadmap.social_sync_health = socialSyncHealth as typeof roadmap.social_sync_health;
  }
  const ttCommentAcks = nicheRules.tt_comment_acks;
  if (ttCommentAcks && typeof ttCommentAcks === "object" && !Array.isArray(ttCommentAcks)) {
    roadmap.tt_comment_acks = ttCommentAcks as typeof roadmap.tt_comment_acks;
  }
  return roadmap;
}
