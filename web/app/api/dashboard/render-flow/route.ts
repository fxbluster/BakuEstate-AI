import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { isLocalDemoMode } from "@/lib/local-demo-data";

export const dynamic = "force-dynamic";

export type LiveFlowStage =
  | "SEARCHING"
  | "FOUND"
  | "SCRIPT_TTS"
  | "RENDERING"
  | "UPLOADING"
  | "READY";

export interface LiveFlowPayload {
  stage: LiveFlowStage;
  active_niche: "AFFORDABLE" | "GENERAL" | "LUXURY";
  active_handle: string;
  listing: {
    bina_id: string | null;
    title: string | null;
    price_azn: number | null;
    rooms: number | null;
    area_sqm: number | null;
  } | null;
  queue_order: string[];
  completed_niches: string[];
  updated_at?: string;
}

const NICHE_TO_HANDLE: Record<string, string> = {
  AFFORDABLE: "@baku.serfeli.evler",
  GENERAL: "@bakuestate.official",
  LUXURY: "@bakuestate.premium",
};

const ALL_NICHES = ["AFFORDABLE", "GENERAL", "LUXURY"] as const;

export async function GET(request: Request) {
  if (isLocalDemoMode()) {
    return NextResponse.json({
      ok: true,
      flow: {
        stage: "READY",
        active_niche: "GENERAL",
        active_handle: "@bakuestate.official",
        listing: {
          bina_id: "BN-4821",
          title: "Ağ Şəhər, Fəvvarələr küç.",
          price_azn: 640000,
          rooms: 4,
          area_sqm: 185,
        },
        worker_online: true,
        active_job_id: null,
      },
    });
  }
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }

  const agencyId = auth.operator.agencyId;
  const supabase = createAdminClient();

  const [workersRes, jobsRes, readyListingsRes, publishedRes] = await Promise.all([
    supabase
      .from("worker_status")
      .select("worker_id, is_online, current_job_id, current_job_type, metadata_json, last_seen_at")
      .eq("agency_id", agencyId)
      .order("last_seen_at", { ascending: false })
      .limit(3),
    supabase
      .from("pipeline_jobs")
      .select(
        "id, job_type, status, listing_id, created_at, started_at, listings(id, bina_id, title, price_azn_normalized, canonical_niche, rooms)"
      )
      .eq("agency_id", agencyId)
      .in("job_type", ["SCRAPE_NEW", "RENDER_INITIAL"])
      .in("status", ["QUEUED", "RUNNING"])
      .order("created_at", { ascending: true })
      .limit(10),
    supabase
      .from("listings")
      .select("id, bina_id, canonical_niche, editorial_status, pipeline_status, render_versions!inner(status)")
      .eq("agency_id", agencyId)
      .eq("render_versions.status", "COMPLETED"),
    supabase
      .from("publications")
      .select("listing_id")
      .eq("agency_id", agencyId)
      .eq("status", "PUBLISHED"),
  ]);

  const publishedIds = new Set(
    (publishedRes.data ?? [])
      .map((r: { listing_id?: string | null }) => r.listing_id)
      .filter((v): v is string => Boolean(v))
  );

  const readyNiches = new Set<string>();
  for (const row of (readyListingsRes.data ?? []) as Array<{
    id: string;
    bina_id?: string | null;
    canonical_niche?: string | null;
    editorial_status?: string | null;
    pipeline_status?: string | null;
  }>) {
    if (String(row.bina_id || "").toUpperCase().startsWith("INFO-")) {
      continue;
    }
    const ed = String(row.editorial_status || "").toUpperCase();
    const pStat = String(row.pipeline_status || "").toUpperCase();
    if (
      ed === "PUBLISHED" ||
      ed === "ARCHIVED" ||
      ed === "REJECTED" ||
      pStat === "DISPATCHED" ||
      publishedIds.has(row.id)
    ) {
      continue;
    }
    const niche = String(row.canonical_niche || "GENERAL").toUpperCase();
    if (ALL_NICHES.includes(niche as (typeof ALL_NICHES)[number])) {
      readyNiches.add(niche);
    }
  }

  const missingNiches = ALL_NICHES.filter((n) => !readyNiches.has(n));
  const activeJobs = (jobsRes.data ?? []) as Array<{
    id: string;
    job_type: string;
    status: string;
    listings?: {
      bina_id?: string | null;
      title?: string | null;
      price_azn_normalized?: number | null;
      canonical_niche?: string | null;
      rooms?: number | null;
    } | null;
  }>;

  const workerWithFlow = (workersRes.data ?? []).find((w) => {
    const meta = w.metadata_json as Record<string, unknown> | null;
    const isProcessing =
      Boolean(w.current_job_id) ||
      String(meta?.state || "").toUpperCase() === "PROCESSING";
    return (
      w.is_online &&
      isProcessing &&
      meta &&
      typeof meta.live_flow === "object" &&
      meta.live_flow !== null
    );
  });

  const rawLiveFlow = (
    workerWithFlow?.metadata_json as { live_flow?: LiveFlowPayload } | null
  )?.live_flow;

  let flow: LiveFlowPayload | null = rawLiveFlow ?? null;
  if (!flow && activeJobs.length > 0) {
    const runningRender =
      activeJobs.find((j) => j.job_type === "RENDER_INITIAL" && j.status === "RUNNING") ??
      activeJobs.find((j) => j.job_type === "RENDER_INITIAL");
    const runningScrape = activeJobs.find((j) => j.job_type === "SCRAPE_NEW");

    if (runningRender?.listings) {
      const l = runningRender.listings;
      const niche = (String(l.canonical_niche || "GENERAL").toUpperCase() as LiveFlowPayload["active_niche"]);
      const matchingWorker =
        (workersRes.data ?? []).find((w) => w.is_online && w.current_job_id === runningRender.id) ??
        (workersRes.data ?? []).find((w) => {
          const meta = w.metadata_json as Record<string, unknown> | null;
          return w.is_online && String(meta?.state || "").toUpperCase() === "PROCESSING";
        });
      const activeWorkerPhase = String(
        matchingWorker?.metadata_json?.current_phase || ""
      ).toLowerCase();
      let stage: LiveFlowStage = runningRender.status === "RUNNING" ? "RENDERING" : "FOUND";
      if (activeWorkerPhase.includes("yüklən") || activeWorkerPhase.includes("upload")) {
        stage = "UPLOADING";
      } else if (activeWorkerPhase.includes("montaj") || activeWorkerPhase.includes("render")) {
        stage = "RENDERING";
      } else if (activeWorkerPhase.includes("ssenari") || activeWorkerPhase.includes("tts")) {
        stage = "SCRIPT_TTS";
      }
      flow = {
        stage,
        active_niche: ALL_NICHES.includes(niche) ? niche : "GENERAL",
        active_handle: NICHE_TO_HANDLE[niche] ?? "@bakuestate.official",
        listing: {
          bina_id: l.bina_id ?? null,
          title: l.title ?? null,
          price_azn: l.price_azn_normalized != null ? Number(l.price_azn_normalized) : null,
          rooms: l.rooms ?? null,
          area_sqm: null,
        },
        queue_order: [...ALL_NICHES],
        completed_niches: ALL_NICHES.filter((n) => readyNiches.has(n)),
      };
    } else if (runningScrape) {
      const firstMissing = (missingNiches[0] ?? "AFFORDABLE") as LiveFlowPayload["active_niche"];
      flow = {
        stage: "SEARCHING",
        active_niche: firstMissing,
        active_handle: NICHE_TO_HANDLE[firstMissing] ?? "@baku.serfeli.evler",
        listing: null,
        queue_order: missingNiches.length > 0 ? [...missingNiches] : [...ALL_NICHES],
        completed_niches: ALL_NICHES.filter((n) => readyNiches.has(n)),
      };
    }
  }

  return NextResponse.json({
    ok: true,
    active: activeJobs.length > 0 || Boolean(flow),
    activeJobCount: activeJobs.length,
    flow,
    readiness: {
      readyCount: readyNiches.size,
      totalAccounts: ALL_NICHES.length,
      missingHandles: missingNiches.map((n) => NICHE_TO_HANDLE[n]),
    },
  });
}
