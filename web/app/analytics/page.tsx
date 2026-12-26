import { createClient, getServerSessionMember } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getDemoAnalyticsProps, isLocalDemoMode } from "@/lib/local-demo-data";
import {
  AnalyticsClient,
  type AnalyticsSummary,
  type EnrichedComment,
  type EnrichedPublication,
  type NicheFilter,
} from "@/components/AnalyticsClient";
import { loadAgencyGrowthRoadmap } from "@/lib/growth-roadmap-server";
import type {
  AdaptiveEvolutionMap,
  CreativePlaybook,
  RecentCreativeRender,
} from "@/components/AdaptiveEvolutionPanel";
import type {
  BinaFilterCatalog,
  ListingSelectionStats,
  SelectionEvolutionMap,
  SelectionScoredListing,
} from "@/components/ListingSelectionPanel";
import type {
  ChannelNiche,
  GrowthRoadmapPayload,
  Listing,
  PaginatedResult,
  Publication,
  RenderVersion,
  SocialComment,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const DEFAULT_PAGE_SIZE = 24;

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams?: Promise<{
    page?: string;
    pageSize?: string;
    days?: string;
    niche?: string;
    tab?: string;
  }>;
}) {
  const params = searchParams ? await searchParams : {};
  const initialTab: "analytics" | "roadmap" | "evolution" =
    params.tab === "evolution"
      ? "evolution"
      : params.tab === "roadmap"
        ? "roadmap"
        : "analytics";
  if (isLocalDemoMode()) {
    return <AnalyticsClient {...getDemoAnalyticsProps(initialTab)} />;
  }
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(
      1,
      Number.parseInt(params.pageSize ?? String(DEFAULT_PAGE_SIZE), 10) ||
        DEFAULT_PAGE_SIZE
    )
  );
  const days = Math.min(
    365,
    Math.max(1, Number.parseInt(params.days ?? "30", 10) || 30)
  );
  const rawNiche = (params.niche ?? "ALL").toUpperCase();
  const initialNiche: NicheFilter = ["LUXURY", "AFFORDABLE", "GENERAL", "TIKTOK"].includes(
    rawNiche
  )
    ? (rawNiche as NicheFilter)
    : "ALL";

  if (!isSupabaseConfigured()) {
    return (
      <AnalyticsClient
        publications={[]}
        comments={[]}
        snapshots={[]}
        summary={null}
        pagination={{
          items: [],
          totalCount: 0,
          page: 1,
          pageSize,
          hasNextPage: false,
        }}
        initialDays={days}
        initialNiche={initialNiche}
      />
    );
  }

  const [supabase, member] = await Promise.all([
    createClient(),
    getServerSessionMember(),
  ]);

  let initialRoadmap: GrowthRoadmapPayload | null = null;
  if (member?.agency_id) {
    try {
      initialRoadmap = await loadAgencyGrowthRoadmap(supabase, member.agency_id);
    } catch {
      initialRoadmap = null;
    }
  }

  let pubsQuery = supabase
    .from("publications")
    .select("*", { count: "exact" })
    .eq("status", "PUBLISHED")
    .order("views_count", { ascending: false })
    .order("published_at", { ascending: false });

  if (member?.agency_id) {
    pubsQuery = pubsQuery.eq("agency_id", member.agency_id);
  }
  if (initialNiche !== "ALL") {
    pubsQuery = pubsQuery.eq("channel_niche", initialNiche);
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const bakuNow = new Date(Date.now() + 4 * 60 * 60 * 1000);
  const bakuDayStartIso = `${bakuNow.getUTCFullYear()}-${String(
    bakuNow.getUTCMonth() + 1
  ).padStart(2, "0")}-${String(bakuNow.getUTCDate()).padStart(2, "0")}T00:00:00+04:00`;

  const [
    summaryRes,
    pubsRes,
    settingsRes,
    recentRendersRes,
    visionTodayRes,
    holdCountRes,
    recentSelectionRes,
  ] = await Promise.all([
    supabase.rpc("get_analytics_summary", { p_days: days }),
    pubsQuery.limit(500),
    member?.agency_id
      ? supabase
          .from("agency_settings")
          .select("niche_rules_json")
          .eq("agency_id", member.agency_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    member?.agency_id
      ? supabase
          .from("render_versions")
          .select(
            "id, listing_id, version_num, status, duration_seconds, created_at, ab_metadata, listings!inner(bina_id, title, price_azn_normalized, location, photo_urls, agency_id)"
          )
          .eq("listings.agency_id", member.agency_id)
          .eq("status", "COMPLETED")
          .order("created_at", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [], error: null }),
    member?.agency_id
      ? supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .eq("agency_id", member.agency_id)
          .gte("visual_scored_at", bakuDayStartIso)
      : Promise.resolve({ count: 0 }),
    member?.agency_id
      ? supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .eq("agency_id", member.agency_id)
          .eq("seller_verification_status", "unverified_hold")
      : Promise.resolve({ count: 0 }),
    member?.agency_id
      ? supabase
          .from("listings")
          .select(
            "bina_id, title, canonical_niche, property_type, deal_type, renovation_tier, photo_count, seller_verification_status, visual_quality_score, is_real_interior_ok, selection_bucket, visual_scored_at"
          )
          .eq("agency_id", member.agency_id)
          .or("visual_scored_at.not.is.null,property_type.not.is.null")
          .order("last_seen_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
  ]);

  const nicheRulesObj = (
    settingsRes.data?.niche_rules_json as
      | {
          channels?: Partial<Record<ChannelNiche, { handle?: string; url?: string; tiktok_url?: string }>>;
          adaptive_evolution?: AdaptiveEvolutionMap;
          creative_playbook?: CreativePlaybook;
          selection_evolution?: SelectionEvolutionMap;
          bina_filter_catalog?: BinaFilterCatalog;
        }
      | null
      | undefined
  );
  const rawChannels = nicheRulesObj?.channels;
  const channelProfiles =
    rawChannels && typeof rawChannels === "object" ? rawChannels : {};
  const adaptiveEvolution =
    nicheRulesObj?.adaptive_evolution && typeof nicheRulesObj.adaptive_evolution === "object"
      ? nicheRulesObj.adaptive_evolution
      : null;
  const creativePlaybook =
    nicheRulesObj?.creative_playbook && typeof nicheRulesObj.creative_playbook === "object"
      ? nicheRulesObj.creative_playbook
      : null;
  const selectionEvolution =
    nicheRulesObj?.selection_evolution && typeof nicheRulesObj.selection_evolution === "object"
      ? nicheRulesObj.selection_evolution
      : null;
  const binaFilterCatalog =
    nicheRulesObj?.bina_filter_catalog && typeof nicheRulesObj.bina_filter_catalog === "object"
      ? nicheRulesObj.bina_filter_catalog
      : null;
  const listingSelectionStats: ListingSelectionStats = {
    visionScoredToday: visionTodayRes.count ?? 0,
    visionDailyCap: 12,
    unverifiedHoldCount: holdCountRes.count ?? 0,
    recentScoredListings: ((recentSelectionRes.data as SelectionScoredListing[] | null) ?? []),
  };

  const rawSummary = summaryRes.data as
    | (AnalyticsSummary & { ok?: boolean })
    | null;
  const summary =
    rawSummary && rawSummary.ok !== false ? rawSummary : null;

  const allPubs = (pubsRes.data as Publication[] | null) ?? [];
  const groupedPubs = new Map<string, { totalViews: number; latestAt: string; rows: Publication[] }>();
  for (const p of allPubs) {
    const key = p.listing_id || p.id;
    const views = Number(p.views_count || 0);
    const pubAt = p.published_at || "";
    const existing = groupedPubs.get(key);
    if (!existing) {
      groupedPubs.set(key, { totalViews: views, latestAt: pubAt, rows: [p] });
    } else {
      existing.totalViews += views;
      if (pubAt > existing.latestAt) existing.latestAt = pubAt;
      existing.rows.push(p);
    }
  }
  const sortedGroups = Array.from(groupedPubs.values()).sort((a, b) => {
    if (b.totalViews !== a.totalViews) return b.totalViews - a.totalViews;
    return b.latestAt.localeCompare(a.latestAt);
  });
  const totalCount = sortedGroups.length;
  const pageGroups = sortedGroups.slice(from, from + pageSize);
  const rawPubs = pageGroups.flatMap((g) => g.rows);

  const pagePubIds = rawPubs.map((p) => p.id);
  const pageListingIds = Array.from(
    new Set(rawPubs.map((p) => p.listing_id).filter(Boolean))
  );
  const pageRenderIds = Array.from(
    new Set(
      rawPubs
        .map((p) => p.render_version_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const listingsMap = new Map<string, Listing>();
  const rendersMap = new Map<string, RenderVersion>();
  let rawComments: SocialComment[] = [];

  if (pagePubIds.length > 0) {
    const [listingsRes, rendersRes, commentsRes] = await Promise.all([
      pageListingIds.length > 0
        ? supabase
            .from("listings")
            .select(
              "id, bina_id, title, price_azn_normalized, location, photo_urls"
            )
            .in("id", pageListingIds)
        : Promise.resolve({ data: [], error: null }),
      pageRenderIds.length > 0
        ? supabase
            .from("render_versions")
            .select(
              "id, listing_id, version_num, status, hook_type, duration_bucket, duration_seconds, video_cdn_url, created_at, ab_metadata"
            )
            .in("id", pageRenderIds)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from("social_comments")
        .select("*")
        .in("publication_id", pagePubIds)
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    for (const l of (listingsRes.data as Listing[] | null) ?? []) {
      listingsMap.set(l.id, l);
    }
    for (const r of (rendersRes.data as RenderVersion[] | null) ?? []) {
      rendersMap.set(r.id, r);
    }
    rawComments = (commentsRes.data as SocialComment[] | null) ?? [];
  }

  const pubsMap = new Map<string, Publication>();
  for (const p of rawPubs) {
    pubsMap.set(p.id, p);
  }

  const enrichedPublications: EnrichedPublication[] = rawPubs.map((p) => ({
    ...p,
    listing: listingsMap.get(p.listing_id) ?? null,
    render: p.render_version_id
      ? rendersMap.get(p.render_version_id) ?? null
      : null,
  }));

  const enrichedComments: EnrichedComment[] = rawComments.map((c) => {
    const pub = pubsMap.get(c.publication_id) ?? null;
    const listing = pub ? listingsMap.get(pub.listing_id) ?? null : null;
    return {
      ...c,
      publication: pub
        ? { id: pub.id, post_url: pub.post_url, channel: pub.channel }
        : null,
      listing: listing
        ? {
            id: listing.id,
            bina_id: listing.bina_id,
            title: listing.title,
            price_azn_normalized: listing.price_azn_normalized,
            location: listing.location,
          }
        : null,
      buyer_lead: null,
    };
  });

  const pagination: PaginatedResult<EnrichedPublication> = {
    items: enrichedPublications,
    totalCount,
    page,
    pageSize,
    hasNextPage: from + pageGroups.length < totalCount,
  };

  const recentRenders: RecentCreativeRender[] = (
    (recentRendersRes.data as Array<{
      id: string;
      version_num?: number | null;
      duration_seconds?: number | string | null;
      created_at?: string | null;
      ab_metadata?: Record<string, unknown> | null;
      listings?:
        | {
            bina_id?: string | null;
            title?: string | null;
            price_azn_normalized?: number | string | null;
            location?: string | null;
            photo_urls?: string[] | null;
          }
        | Array<{
            bina_id?: string | null;
            title?: string | null;
            price_azn_normalized?: number | string | null;
            location?: string | null;
            photo_urls?: string[] | null;
          }>
        | null;
    }> | null) ?? []
  ).map((r) => {
    const l = Array.isArray(r.listings) ? r.listings[0] : r.listings;
    const ab = (r.ab_metadata as Record<string, unknown> | null) ?? null;
    const fallbackPhoto = Array.isArray(l?.photo_urls) && l.photo_urls[0] ? String(l.photo_urls[0]) : null;
    return {
      id: r.id,
      version_num: r.version_num ?? 1,
      duration_seconds: r.duration_seconds != null ? Number(r.duration_seconds) : null,
      created_at: r.created_at ?? null,
      bina_id: l?.bina_id ?? null,
      title: l?.title ?? null,
      price_azn: l?.price_azn_normalized != null ? Number(l.price_azn_normalized) : null,
      location: l?.location ?? null,
      thumbnail_url: (typeof ab?.cover_cdn_url === "string" && ab.cover_cdn_url) || fallbackPhoto,
      ab_metadata: (r.ab_metadata as RecentCreativeRender["ab_metadata"]) ?? null,
    };
  });

  return (
    <AnalyticsClient
      publications={enrichedPublications}
      comments={enrichedComments}
      snapshots={[]}
      summary={summary}
      pagination={pagination}
      initialDays={days}
      initialNiche={initialNiche}
      channelProfiles={channelProfiles}
      initialTab={initialTab}
      initialRoadmap={initialRoadmap}
      adaptiveEvolution={adaptiveEvolution}
      creativePlaybook={creativePlaybook}
      recentRenders={recentRenders}
      selectionEvolution={selectionEvolution}
      binaFilterCatalog={binaFilterCatalog}
      listingSelectionStats={listingSelectionStats}
      memberRole={member?.role ?? null}
    />
  );
}
