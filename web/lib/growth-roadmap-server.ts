import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addDaysToBakuDate,
  buildGrowthRoadmapPayload,
  buildHourlyPerfFromPublications,
  getBakuDateParts,
  normalizeActiveNiche,
  type HourlyPerfRow,
  type RoadmapPublicationInput,
} from "@/lib/growth-roadmap";
import type { ActiveChannelNiche, GrowthRoadmapPayload } from "@/lib/types";

export async function loadAgencyGrowthRoadmap(
  supabase: SupabaseClient,
  agencyId: string,
  now: Date = new Date()
): Promise<GrowthRoadmapPayload> {
  const bakuNow = getBakuDateParts(now);
  const cutoff30dIso = `${addDaysToBakuDate(bakuNow.date_baku, -30)}T00:00:00+04:00`;

  const [settingsRes, pubsRes, draftsRes, leadsRes, rpcRes] = await Promise.all([
    supabase
      .from("agency_settings")
      .select("niche_rules_json")
      .eq("agency_id", agencyId)
      .maybeSingle(),
    supabase
      .from("publications")
      .select("listing_id, channel, channel_niche, target_account_handle, published_at, status, views_count")
      .eq("agency_id", agencyId)
      .eq("status", "PUBLISHED"),
    supabase
      .from("listings")
      .select("id, canonical_niche, editorial_status, render_versions!inner(render_status)")
      .eq("agency_id", agencyId)
      .eq("render_versions.render_status", "COMPLETED")
      .not("editorial_status", "in", '("PUBLISHED","ARCHIVED")'),
    supabase
      .from("buyer_leads")
      .select("id", { count: "exact", head: true })
      .eq("agency_id", agencyId)
      .gte("created_at", cutoff30dIso),
    supabase.rpc("get_baku_hourly_performance", { p_agency_id: agencyId }),
  ]);

  const nicheRules = (settingsRes.data?.niche_rules_json || {}) as Record<string, unknown>;
  const growthPlanRaw = (nicheRules.growth_plan || null) as Record<string, unknown> | null;
  const channelsRaw = (nicheRules.channels || {}) as Record<string, { handle?: string }>;

  const channelHandles: Partial<Record<ActiveChannelNiche, string>> = {
    AFFORDABLE: channelsRaw.AFFORDABLE?.handle,
    GENERAL: channelsRaw.GENERAL?.handle,
    LUXURY: channelsRaw.LUXURY?.handle,
  };

  const publications = (pubsRes.data || []) as RoadmapPublicationInput[];

  const readyDraftsByNiche: Record<ActiveChannelNiche, number> = {
    AFFORDABLE: 0,
    GENERAL: 0,
    LUXURY: 0,
  };
  const seenDraftIds = new Set<string>();
  for (const row of (draftsRes.data || []) as Array<{ id: string; canonical_niche?: string | null }>) {
    if (!row?.id || seenDraftIds.has(row.id)) continue;
    seenDraftIds.add(row.id);
    const niche = normalizeActiveNiche(row.canonical_niche);
    readyDraftsByNiche[niche] += 1;
  }

  let hourlyRows: HourlyPerfRow[];
  if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
    hourlyRows = rpcRes.data as HourlyPerfRow[];
  } else {
    hourlyRows = buildHourlyPerfFromPublications(publications);
  }

  return buildGrowthRoadmapPayload({
    now,
    growthPlanRaw,
    publications,
    hourlyRows,
    readyDraftsByNiche,
    leads30d: leadsRes.count || 0,
    channelHandles,
  });
}
