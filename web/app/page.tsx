import { createClient, getServerSessionMember } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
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
      .select("listing_id, channel, target_account_handle, post_url")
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
    }> | null) ?? [];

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

  return (
    <DashboardClient
      initialTasks={(tasksRes.data as FollowUpTask[] | null) ?? []}
      initialPriceAlerts={(priceEventsRes.data as ListingEvent[] | null) ?? []}
      initialRemovedAlerts={(removedEventsRes.data as ListingEvent[] | null) ?? []}
      initialHandledEventIds={Array.from(handledEventIdSet)}
      publishedListingIds={publishedListingIds}
      publishedLinksByListing={publishedLinksByListing}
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
