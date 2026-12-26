import { createClient, getServerSessionMember } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getDemoDashboardProps, isLocalDemoMode } from "@/lib/local-demo-data";
import { loadAgencyGrowthRoadmap } from "@/lib/growth-roadmap-server";
import {
  DashboardClient,
  type DuplicatePair,
} from "@/components/DashboardClient";
import type {
  FollowUpTask,
  GrowthRoadmapPayload,
  Listing,
  ListingEvent,
  WorkerStatusRow,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  if (isLocalDemoMode()) {
    return <DashboardClient {...getDemoDashboardProps()} />;
  }

  if (!isSupabaseConfigured()) {
    return (
      <DashboardClient
        initialTasks={[]}
        initialPriceAlerts={[]}
        initialDuplicates={[]}
        initialWorkers={[]}
        kpi={{ activeListings: 0, queuedJobs: 0, openLeads: 0 }}
      />
    );
  }

  const [supabase, member] = await Promise.all([
    createClient(),
    getServerSessionMember(),
  ]);

  // Compute end of today in Asia/Baku (+04:00) so overdue + today's tasks show cleanly
  const bakuOffsetMs = 4 * 60 * 60 * 1000;
  const nowBaku = new Date(Date.now() + bakuOffsetMs);
  const endOfTodayBakuUtc = Date.UTC(
    nowBaku.getUTCFullYear(),
    nowBaku.getUTCMonth(),
    nowBaku.getUTCDate(),
    23,
    59,
    59
  );
  const endOfTodayIso = new Date(endOfTodayBakuUtc - bakuOffsetMs).toISOString();
  const sevenDaysAgoUtc = Date.UTC(
    nowBaku.getUTCFullYear(),
    nowBaku.getUTCMonth(),
    nowBaku.getUTCDate() - 6,
    0,
    0,
    0
  );
  const sevenDaysAgoIso = new Date(sevenDaysAgoUtc - bakuOffsetMs).toISOString();

  let initialAutoRenderEnabled = false;
  let handledEventIdSet = new Set<string>();
  if (member?.agency_id) {
    const { data: settingsRow } = await supabase
      .from("agency_settings")
      .select("auto_render_enabled, niche_rules_json")
      .eq("agency_id", member.agency_id)
      .maybeSingle();
    initialAutoRenderEnabled = Boolean(settingsRow?.auto_render_enabled);
    const rulesObj = (settingsRow?.niche_rules_json as Record<string, unknown> | null) ?? null;
    if (Array.isArray(rulesObj?.handled_listing_event_ids)) {
      handledEventIdSet = new Set(
        rulesObj.handled_listing_event_ids.filter((id): id is string => typeof id === "string")
      );
    }
  }

  const [
    tasksRes,
    priceEventsRes,
    removedEventsRes,
    publishedPubsRes,
    dupListingsRes,
    workerRes,
    activeListingsCount,
    queuedJobsCount,
    openLeadsCount,
    openLeadsListRes,
    initialRoadmap,
    lastLivenessRes,
    showcaseListingsRes,
    recentPubs7dRes,
  ] = await Promise.all([
    supabase
      .from("follow_up_tasks")
      .select(
        "*, listings(id, bina_id, title, price_azn_normalized), buyer_leads(id, client_name, phone_normalized, stage)"
      )
      .in("status", ["OPEN", "SNOOZED"])
      .lte("due_at", endOfTodayIso)
      .order("due_at", { ascending: true })
      .limit(50),
    supabase
      .from("listing_events")
      .select(
        "*, listings(id, bina_id, title, price_azn_normalized, location)"
      )
      .eq("event_type", "PRICE_CHANGED")
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("listing_events")
      .select(
        "*, listings(id, bina_id, title, price_azn_normalized, location)"
      )
      .eq("event_type", "REMOVED_ON_BINA")
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("publications")
      .select(
        "listing_id, channel, target_account_handle, post_url, channel_niche, published_at, views_count, likes_count, saves_count, shares_count, avg_watch_sec, listings(bina_id, title, price_azn_normalized, photo_urls)"
      )
      .eq("status", "PUBLISHED"),
    supabase
      .from("listings")
      .select("*")
      .eq("duplicate_resolution", "PENDING_REVIEW")
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("worker_status")
      .select("*")
      .order("last_seen_at", { ascending: false })
      .limit(5),
    supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("source_availability", "ACTIVE"),
    supabase
      .from("pipeline_jobs")
      .select("id", { count: "exact", head: true })
      .in("status", ["QUEUED", "RUNNING"]),
    supabase
      .from("buyer_leads")
      .select("id", { count: "exact", head: true })
      .not("stage", "in", "(WON_CLOSED,LOST,COLD)"),
    supabase
      .from("buyer_leads")
      .select("id, client_name, phone_normalized, budget_max_azn, preferred_districts, stage")
      .not("stage", "in", "(WON_CLOSED,LOST,COLD)")
      .order("created_at", { ascending: false })
      .limit(40),
    member?.agency_id
      ? loadAgencyGrowthRoadmap(supabase, member.agency_id).catch(() => null)
      : Promise.resolve(null as GrowthRoadmapPayload | null),
    supabase
      .from("pipeline_jobs")
      .select("finished_at, created_at")
      .eq("job_type", "LIVENESS_CHECK")
      .eq("status", "SUCCEEDED")
      .order("finished_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("listings")
      .select(
        "id, bina_id, title, price_azn_normalized, location, rooms, area, floor, floors, has_bill_of_sale, pipeline_status, editorial_status, photo_urls"
      )
      .eq("source_availability", "ACTIVE")
      .not("bina_id", "like", "INFO-%")
      .order("last_seen_at", { ascending: false })
      .limit(6),
    supabase
      .from("publications")
      .select("published_at, channel, views_count")
      .eq("status", "PUBLISHED")
      .gte("published_at", sevenDaysAgoIso),
  ]);

  const dupCandidates = (dupListingsRes.data as Listing[] | null) ?? [];
  const origIds = Array.from(
    new Set(
      dupCandidates
        .map((l) => l.duplicate_of_listing_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const origMap = new Map<
    string,
    DuplicatePair["original"]
  >();

  if (origIds.length > 0) {
    const { data: originals } = await supabase
      .from("listings")
      .select(
        "id, bina_id, title, price_azn_normalized, location, rooms, area, floor, owner_phone_raw"
      )
      .in("id", origIds);

    for (const o of originals ?? []) {
      origMap.set(o.id as string, o as DuplicatePair["original"]);
    }
  }

  const duplicates: DuplicatePair[] = dupCandidates.map((candidate) => ({
    candidate,
    original: candidate.duplicate_of_listing_id
      ? origMap.get(candidate.duplicate_of_listing_id) ?? null
      : null,
  }));

  const pubRows =
    (publishedPubsRes.data as Array<{
      listing_id: string;
      channel?: string | null;
      target_account_handle?: string | null;
      post_url?: string | null;
      channel_niche?: string | null;
      published_at?: string | null;
      views_count?: number | null;
      likes_count?: number | null;
      saves_count?: number | null;
      shares_count?: number | null;
      avg_watch_sec?: number | null;
      listings?:
        | {
            bina_id?: string | null;
            title?: string | null;
            price_azn_normalized?: number | null;
            photo_urls?: unknown;
          }
        | Array<{
            bina_id?: string | null;
            title?: string | null;
            price_azn_normalized?: number | null;
            photo_urls?: unknown;
          }>
        | null;
    }> | null) ?? [];

  // Operational day in Asia/Baku rolls over at 05:00 local time.
  const opDayKey = (tsMs: number) =>
    new Date(tsMs + bakuOffsetMs - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const currentOpDay = opDayKey(Date.now());
  const initialTodayPublishedByNiche: Record<
    string,
    {
      bina_id: string;
      title: string;
      price_azn: number | null;
      thumbnail_url: string | null;
      published_at: string;
    }
  > = {};
  for (const r of pubRows) {
    if (!r.published_at || !r.channel_niche) continue;
    const tMs = Date.parse(r.published_at);
    if (!Number.isFinite(tMs) || opDayKey(tMs) !== currentOpDay) continue;
    const listingObj = Array.isArray(r.listings) ? r.listings[0] : r.listings;
    if (!listingObj?.bina_id) continue;
    const nicheKey = String(r.channel_niche).toUpperCase();
    const prev = initialTodayPublishedByNiche[nicheKey];
    if (prev && Date.parse(prev.published_at) >= tMs) continue;
    const photos = Array.isArray(listingObj.photo_urls) ? listingObj.photo_urls : [];
    initialTodayPublishedByNiche[nicheKey] = {
      bina_id: String(listingObj.bina_id),
      title: String(listingObj.title || `#${listingObj.bina_id}`),
      price_azn:
        listingObj.price_azn_normalized != null && Number(listingObj.price_azn_normalized) > 0
          ? Number(listingObj.price_azn_normalized)
          : null,
      thumbnail_url: typeof photos[0] === "string" ? photos[0] : null,
      published_at: r.published_at,
    };
  }

  const nicheOrder: Array<{
    niche: "AFFORDABLE" | "GENERAL" | "LUXURY";
    label: string;
    handle: string;
  }> = [
    { niche: "AFFORDABLE", label: "Sərfəli", handle: "@baku.serfeli.evler" },
    { niche: "GENERAL", label: "Rəsmi", handle: "@bakuestate.official" },
    { niche: "LUXURY", label: "Premium", handle: "@bakuestate.premium" },
  ];
  const nicheAgg = new Map<
    string,
    { videos: number; views: number; likes: number; saves: number; watchSum: number; watchCount: number }
  >();
  for (const r of pubRows) {
    const key = String(r.channel_niche || "").toUpperCase();
    if (!key) continue;
    const cur = nicheAgg.get(key) ?? {
      videos: 0,
      views: 0,
      likes: 0,
      saves: 0,
      watchSum: 0,
      watchCount: 0,
    };
    cur.videos += 1;
    cur.views += Math.max(0, Number(r.views_count || 0));
    cur.likes += Math.max(0, Number(r.likes_count || 0));
    cur.saves += Math.max(0, Number(r.saves_count || 0));
    const ws = Number(r.avg_watch_sec || 0);
    if (ws > 0) {
      cur.watchSum += ws;
      cur.watchCount += 1;
    }
    nicheAgg.set(key, cur);
  }
  const initialNicheEfficiency = nicheOrder
    .map((meta) => {
      const s = nicheAgg.get(meta.niche);
      const videos = s?.videos ?? 0;
      return {
        niche: meta.niche,
        label: meta.label,
        handle: meta.handle,
        videos,
        avgViews: videos > 0 ? Math.round((s?.views ?? 0) / videos) : 0,
        avgLikes: videos > 0 ? Math.round(((s?.likes ?? 0) / videos) * 10) / 10 : 0,
        avgSaves: videos > 0 ? Math.round(((s?.saves ?? 0) / videos) * 10) / 10 : 0,
        avgWatchSec:
          s && s.watchCount > 0
            ? Math.round((s.watchSum / s.watchCount) * 10) / 10
            : null,
      };
    })
    .sort((a, b) => b.avgViews - a.avgViews);

  const publishedListingIds = Array.from(
    new Set(pubRows.map((r) => r.listing_id).filter(Boolean))
  );

  const publishedLinksByListing: Record<
    string,
    Array<{ channel: string; account_handle: string | null; post_url: string | null }>
  > = {};
  for (const r of pubRows) {
    if (!r.listing_id) continue;
    if (!publishedLinksByListing[r.listing_id]) {
      publishedLinksByListing[r.listing_id] = [];
    }
    publishedLinksByListing[r.listing_id].push({
      channel: String(r.channel || ""),
      account_handle: r.target_account_handle ?? null,
      post_url: r.post_url ?? null,
    });
  }

  const priceAlertsList = (priceEventsRes.data as ListingEvent[] | null) ?? [];
  const dropByListingId = new Map<string, number>();
  for (const ev of priceAlertsList) {
    if (!ev.listing_id || ev.price_delta_pct === null) continue;
    const oldP = Number(
      ev.old_value_json?.price_azn ??
        ev.old_value_json?.price_azn_normalized ??
        ev.old_value_json?.price ??
        0
    );
    const newP = Number(
      ev.new_value_json?.price_azn ??
        ev.new_value_json?.price_azn_normalized ??
        ev.new_value_json?.price ??
        0
    );
    if (oldP > newP && newP > 0 && !dropByListingId.has(ev.listing_id)) {
      dropByListingId.set(ev.listing_id, oldP - newP);
    }
  }

  const rawShowcase = (showcaseListingsRes.data as Array<{
    id: string;
    bina_id: string;
    title: string | null;
    price_azn_normalized: number;
    location: string | null;
    rooms: number | null;
    area: number | null;
    floor: number | null;
    floors: number | null;
    has_bill_of_sale: boolean;
    pipeline_status: string;
    editorial_status: string;
    photo_urls?: unknown;
  }> | null) ?? [];

  const publishedSetLocal = new Set(publishedListingIds);
  const initialShowcaseListings = rawShowcase.slice(0, 3).map((item) => {
    const photos = Array.isArray(item.photo_urls) ? item.photo_urls : [];
    const firstPhoto = typeof photos[0] === "string" ? photos[0] : null;
    return {
      id: item.id,
      bina_id: item.bina_id,
      title: item.title,
      price_azn_normalized: Number(item.price_azn_normalized || 0),
      location: item.location,
      rooms: item.rooms,
      area: item.area,
      floor: item.floor,
      floors: item.floors,
      has_bill_of_sale: Boolean(item.has_bill_of_sale),
      drop_azn: dropByListingId.get(item.id) ?? null,
      thumbnail_url: firstPhoto,
      status_label: publishedSetLocal.has(item.id)
        ? "Paylaşılıb"
        : item.pipeline_status === "DRAFT_READY" || item.pipeline_status === "DISPATCHED"
          ? "Video hazır"
          : item.pipeline_status === "RENDERING" || item.pipeline_status === "QUEUED"
            ? "Hazırlanır"
            : "Aktiv",
    };
  });

  const azWeekdays = ["B", "B.e", "Ç.a", "Ç", "C.a", "C", "Ş"];
  const dailyMap = new Map<
    string,
    { dateBaku: string; dayLabel: string; igViews: number; ttViews: number }
  >();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(
      Date.UTC(
        nowBaku.getUTCFullYear(),
        nowBaku.getUTCMonth(),
        nowBaku.getUTCDate() - i
      )
    );
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, {
      dateBaku: key,
      dayLabel: azWeekdays[d.getUTCDay()] ?? key.slice(8),
      igViews: 0,
      ttViews: 0,
    });
  }
  for (const pub of (recentPubs7dRes.data as Array<{
    published_at: string | null;
    channel: string | null;
    views_count: number | null;
  }> | null) ?? []) {
    if (!pub.published_at) continue;
    const t = Date.parse(pub.published_at);
    if (!Number.isFinite(t)) continue;
    const dBaku = new Date(t + bakuOffsetMs).toISOString().slice(0, 10);
    const bucket = dailyMap.get(dBaku);
    if (!bucket) continue;
    const v = Math.max(0, Number(pub.views_count || 0));
    if (String(pub.channel || "").toUpperCase().includes("TIKTOK")) {
      bucket.ttViews += v;
    } else {
      bucket.igViews += v;
    }
  }
  const initialSocialSeries = Array.from(dailyMap.values());

  return (
    <DashboardClient
      initialTasks={(tasksRes.data as FollowUpTask[] | null) ?? []}
      initialPriceAlerts={priceAlertsList}
      initialRemovedAlerts={(removedEventsRes.data as ListingEvent[] | null) ?? []}
      initialHandledEventIds={Array.from(handledEventIdSet)}
      publishedListingIds={publishedListingIds}
      publishedLinksByListing={publishedLinksByListing}
      initialNicheEfficiency={initialNicheEfficiency}
      initialTodayPublishedByNiche={initialTodayPublishedByNiche}
      initialShowcaseListings={initialShowcaseListings}
      initialSocialSeries={initialSocialSeries}
      initialRoadmap={initialRoadmap}
      initialAutoRenderEnabled={initialAutoRenderEnabled}
      initialLastLivenessAt={
        (lastLivenessRes.data?.finished_at as string | null) ||
        (lastLivenessRes.data?.created_at as string | null) ||
        null
      }
      initialDuplicates={duplicates}
      initialWorkers={(workerRes.data as WorkerStatusRow[] | null) ?? []}
      initialOpenLeads={
        (openLeadsListRes.data as Array<{
          id: string;
          client_name: string | null;
          phone_normalized: string | null;
          budget_max_azn: number | null;
          preferred_districts: string[] | null;
          stage: string;
        }> | null) ?? []
      }
      kpi={{
        activeListings: activeListingsCount.count ?? 0,
        queuedJobs: queuedJobsCount.count ?? 0,
        openLeads: openLeadsCount.count ?? 0,
      }}
    />
  );
}
