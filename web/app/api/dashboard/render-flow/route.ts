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

export type LiveFlowAccountStage =
  | "IDLE"
  | "SEARCHING"
  | "FOUND"
  | "SCRIPT_TTS"
  | "RENDERING"
  | "UPLOADING"
  | "READY";

export interface LiveFlowAccountItem {
  niche: "AFFORDABLE" | "GENERAL" | "LUXURY";
  handle: string;
  label: string;
  stage: LiveFlowAccountStage;
  job_status: "RUNNING" | "QUEUED" | null;
  bina_id: string | null;
  title: string | null;
  price_azn: number | null;
  note: string | null;
}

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
  accounts?: LiveFlowAccountItem[];
  worker_online?: boolean;
  worker_last_seen_at?: string | null;
  updated_at?: string;
}

const NICHE_TO_HANDLE: Record<string, string> = {
  AFFORDABLE: "@baku.serfeli.evler",
  GENERAL: "@bakuestate.official",
  LUXURY: "@bakuestate.premium",
};

const NICHE_TO_LABEL: Record<string, string> = {
  AFFORDABLE: "Sərfəli",
  GENERAL: "Rəsmi",
  LUXURY: "Premium",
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

  const onlineWorker =
    workerWithFlow ??
    (workersRes.data ?? []).find((w) => w.is_online) ??
    (workersRes.data ?? [])[0] ??
    null;
  const workerOnline = Boolean(onlineWorker?.is_online);
  const workerLastSeenAt = onlineWorker?.last_seen_at
    ? String(onlineWorker.last_seen_at)
    : null;

  // Build truthful per-account state directly from pipeline_jobs + readyNiches + matching worker live_flow
  const runningScrape = activeJobs.find((j) => j.job_type === "SCRAPE_NEW");
  const accounts: LiveFlowAccountItem[] = ALL_NICHES.map((niche) => {
    const handle = NICHE_TO_HANDLE[niche];
    const label = NICHE_TO_LABEL[niche];

    if (readyNiches.has(niche)) {
      return {
        niche,
        handle,
        label,
        stage: "READY",
        job_status: null,
        bina_id: null,
        title: null,
        price_azn: null,
        note: "Video hazırdır",
      };
    }

    const nicheJobs = activeJobs.filter(
      (j) =>
        j.job_type === "RENDER_INITIAL" &&
        String(j.listings?.canonical_niche || "GENERAL").toUpperCase() === niche
    );
    const activeJob =
      nicheJobs.find((j) => j.status === "RUNNING") ?? nicheJobs[0] ?? null;

    if (activeJob) {
      const l = activeJob.listings ?? null;
      const binaId = l?.bina_id ?? null;
      const isRunning = activeJob.status === "RUNNING";
      let st: LiveFlowAccountStage = isRunning ? "RENDERING" : "FOUND";
      let note: string | null = isRunning ? "Render edilir" : "Elan tapıldı · növbədə";

      if (isRunning) {
        const matchingWorker =
          (workersRes.data ?? []).find(
            (w) => w.is_online && w.current_job_id === activeJob.id
          ) ?? workerWithFlow;
        const wMeta = matchingWorker?.metadata_json as
          | { live_flow?: LiveFlowPayload; current_phase?: string }
          | null;
        const wf = wMeta?.live_flow;
        const matchesThisJob =
          wf &&
          ((binaId && wf.listing?.bina_id === binaId) ||
            wf.active_niche === niche);
        const phaseStr = String(wMeta?.current_phase || "").toLowerCase();

        if (matchesThisJob && wf?.stage) {
          st = wf.stage;
        } else if (phaseStr.includes("yüklən") || phaseStr.includes("upload")) {
          st = "UPLOADING";
        } else if (phaseStr.includes("ssenari") || phaseStr.includes("tts")) {
          st = "SCRIPT_TTS";
        } else if (phaseStr.includes("montaj") || phaseStr.includes("render")) {
          st = "RENDERING";
        }

        note =
          st === "UPLOADING"
            ? "R2 / bazaya yüklənir"
            : st === "SCRIPT_TTS"
              ? "Ssenari və səs yığılır"
              : st === "RENDERING"
                ? "Video montaj olunur"
                : "Hazırlanır";
      }

      return {
        niche,
        handle,
        label,
        stage: st,
        job_status: isRunning ? "RUNNING" : "QUEUED",
        bina_id: binaId,
        title: l?.title ?? null,
        price_azn: l?.price_azn_normalized != null ? Number(l.price_azn_normalized) : null,
        note,
      };
    }

    if (runningScrape) {
      const scrapingActive = runningScrape.status === "RUNNING";
      return {
        niche,
        handle,
        label,
        stage: "SEARCHING",
        job_status: scrapingActive ? "RUNNING" : "QUEUED",
        bina_id: null,
        title: null,
        price_azn: null,
        note: scrapingActive ? "bina.az-da axtarılır" : "Axtarış növbədədir",
      };
    }

    return {
      niche,
      handle,
      label,
      stage: "IDLE",
      job_status: null,
      bina_id: null,
      title: null,
      price_azn: null,
      note: null,
    };
  });

  const hasActiveAccount = accounts.some(
    (a) => a.stage !== "IDLE" && a.stage !== "READY"
  );

  let flow: LiveFlowPayload | null = null;
  if (hasActiveAccount || rawLiveFlow || activeJobs.length > 0) {
    const primary =
      accounts.find((a) => a.job_status === "RUNNING" && a.stage !== "READY") ??
      accounts.find((a) => a.stage !== "IDLE" && a.stage !== "READY") ??
      accounts[0];

    const fallbackStage: LiveFlowStage =
      primary.stage === "IDLE" ? "READY" : primary.stage;

    flow = {
      stage: rawLiveFlow?.stage && !activeJobs.length ? rawLiveFlow.stage : fallbackStage,
      active_niche: primary.niche,
      active_handle: primary.handle,
      listing: primary.bina_id
        ? {
            bina_id: primary.bina_id,
            title: primary.title,
            price_azn: primary.price_azn,
            rooms: null,
            area_sqm: null,
          }
        : rawLiveFlow?.listing ?? null,
      queue_order: missingNiches.length > 0 ? [...missingNiches] : [...ALL_NICHES],
      completed_niches: ALL_NICHES.filter((n) => readyNiches.has(n)),
      accounts,
      worker_online: workerOnline,
      worker_last_seen_at: workerLastSeenAt,
      updated_at: new Date().toISOString(),
    };
  }

  return NextResponse.json({
    ok: true,
    active: activeJobs.length > 0 || Boolean(rawLiveFlow),
    activeJobCount: activeJobs.length,
    flow,
    readiness: {
      readyCount: readyNiches.size,
      totalAccounts: ALL_NICHES.length,
      missingHandles: missingNiches.map((n) => NICHE_TO_HANDLE[n]),
    },
  });
}
