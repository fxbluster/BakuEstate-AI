"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { ArrowRight, Cpu } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { formatRelativeAz, JOB_TYPE_LABELS } from "@/lib/format";
import type { JobType, WorkerStatusRow } from "@/lib/types";

interface WorkerStatusContextValue {
  workers: WorkerStatusRow[];
  loaded: boolean;
  refresh: () => Promise<void>;
}

const WorkerStatusContext = createContext<WorkerStatusContextValue | null>(null);

export function useWorkerStatus(): WorkerStatusContextValue | null {
  return useContext(WorkerStatusContext);
}

interface RunningJobRow {
  id: string;
  job_type: JobType;
  locked_by: string | null;
}

function mergeRunningJobsIntoWorkers(
  rows: WorkerStatusRow[],
  runningJobs: RunningJobRow[]
): WorkerStatusRow[] {
  if (!runningJobs.length) return rows;
  const matchedIds = new Set<string>();
  const merged = rows.map((w) => {
    const online =
      Boolean(w.is_online) &&
      String(w.metadata_json?.state || "").toUpperCase() !== "STOPPED";
    if (!online) return w;
    const job =
      runningJobs.find((j) => j.locked_by && j.locked_by === w.worker_id) ??
      null;
    if (!job) return w;
    matchedIds.add(job.id);
    const meta = { ...(w.metadata_json ?? {}) };
    if (!meta.state || String(meta.state).toUpperCase() === "IDLE") {
      meta.state = "PROCESSING";
    }
    if (!meta.current_phase || meta.current_phase === "Tapşırıq gözlənilir") {
      meta.current_phase = JOB_TYPE_LABELS[job.job_type] ?? job.job_type;
    }
    return {
      ...w,
      current_job_id: w.current_job_id ?? job.id,
      current_job_type: w.current_job_type ?? job.job_type,
      metadata_json: meta,
    };
  });

  const unmatched = runningJobs.find((j) => !matchedIds.has(j.id));
  if (unmatched) {
    const firstOnlineIdx = merged.findIndex(
      (w) =>
        Boolean(w.is_online) &&
        String(w.metadata_json?.state || "").toUpperCase() !== "STOPPED"
    );
    if (firstOnlineIdx >= 0) {
      const w = merged[firstOnlineIdx];
      const meta = { ...(w.metadata_json ?? {}) };
      if (!meta.state || String(meta.state).toUpperCase() === "IDLE") {
        meta.state = "PROCESSING";
      }
      if (!meta.current_phase || meta.current_phase === "Tapşırıq gözlənilir") {
        meta.current_phase =
          JOB_TYPE_LABELS[unmatched.job_type] ?? unmatched.job_type;
      }
      merged[firstOnlineIdx] = {
        ...w,
        current_job_id: w.current_job_id ?? unmatched.id,
        current_job_type: w.current_job_type ?? unmatched.job_type,
        metadata_json: meta,
      };
    }
  }
  return merged;
}

export function WorkerStatusProvider({
  children,
  agencyId,
  initialWorkers,
}: {
  children: React.ReactNode;
  agencyId?: string | null;
  initialWorkers?: WorkerStatusRow[];
}) {
  const [workers, setWorkers] = useState<WorkerStatusRow[]>(initialWorkers ?? []);
  const [loaded, setLoaded] = useState(Boolean(initialWorkers));
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured()) return;
    try {
      const supabase = createClient();
      const [statusRes, jobsRes] = await Promise.all([
        supabase
          .from("worker_status")
          .select("*")
          .order("last_seen_at", { ascending: false })
          .limit(5),
        supabase
          .from("pipeline_jobs")
          .select("id, job_type, locked_by")
          .eq("status", "RUNNING")
          .order("started_at", { ascending: false })
          .limit(5),
      ]);
      const rawWorkers = (statusRes.data as WorkerStatusRow[] | null) ?? [];
      const runningJobs = (jobsRes.data as RunningJobRow[] | null) ?? [];
      if (statusRes.error || (rawWorkers.length === 0 && initialWorkers && initialWorkers.length > 0)) {
        return;
      }
      setWorkers(mergeRunningJobsIntoWorkers(rawWorkers, runningJobs));
    } catch {
      // ignore transient status errors
    } finally {
      setLoaded(true);
    }
  }, [initialWorkers]);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let active = true;
    let fallbackTimer: NodeJS.Timeout | null = null;

    if (!initialWorkers) {
      refresh();
    } else {
      refresh();
    }

    const supabase = createClient();
    const changeFilter = agencyId
      ? {
          event: "*" as const,
          schema: "public",
          table: "worker_heartbeats",
          filter: `agency_id=eq.${agencyId}`,
        }
      : {
          event: "*" as const,
          schema: "public",
          table: "worker_heartbeats",
        };

    const startFallbackPolling = () => {
      if (fallbackTimer) return;
      fallbackTimer = setInterval(() => {
        if (active) refresh();
      }, 30_000);
    };

    const stopFallbackPolling = () => {
      if (fallbackTimer) {
        clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
        .channel("shared_worker_status_realtime")
        .on("postgres_changes", changeFilter, () => {
          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = setTimeout(() => {
            if (active) refresh();
          }, 1500);
        })
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "pipeline_jobs" },
          () => {
            if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = setTimeout(() => {
              if (active) refresh();
            }, 800);
          }
        )
        .subscribe((status: string) => {
          if (status === "SUBSCRIBED") {
            stopFallbackPolling();
          } else if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            startFallbackPolling();
          }
        });
    } catch {
      startFallbackPolling();
    }

    const syncTimer = setInterval(() => {
      if (active) refresh();
    }, 10_000);

    const handleVisibility = () => {
      if (active && document.visibilityState === "visible") {
        refresh();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }

    return () => {
      active = false;
      stopFallbackPolling();
      clearInterval(syncTimer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [agencyId, initialWorkers, refresh]);

  return (
    <WorkerStatusContext.Provider value={{ workers, loaded, refresh }}>
      {children}
    </WorkerStatusContext.Provider>
  );
}

interface WorkerStatusBadgeProps {
  initialWorkers?: WorkerStatusRow[];
  compact?: boolean;
  showMonitorLink?: boolean;
  onOpenMonitor?: () => void;
  controls?: React.ReactNode;
}

export function WorkerStatusBadge({
  initialWorkers,
  compact = false,
  showMonitorLink = false,
  onOpenMonitor,
  controls,
}: WorkerStatusBadgeProps) {
  const sharedCtx = useWorkerStatus();
  const [localWorkers, setLocalWorkers] = useState<WorkerStatusRow[]>(
    initialWorkers ?? []
  );
  const [localLoaded, setLocalLoaded] = useState(Boolean(initialWorkers));

  useEffect(() => {
    if (initialWorkers) {
      setLocalWorkers(initialWorkers);
      setLocalLoaded(true);
    }
  }, [initialWorkers]);

  useEffect(() => {
    if (initialWorkers || sharedCtx || !isSupabaseConfigured()) return;
    let active = true;
    const supabase = createClient();

    async function fetchOnce() {
      try {
        const [statusRes, jobsRes] = await Promise.all([
          supabase
            .from("worker_status")
            .select("*")
            .order("last_seen_at", { ascending: false })
            .limit(5),
          supabase
            .from("pipeline_jobs")
            .select("id, job_type, locked_by")
            .eq("status", "RUNNING")
            .order("started_at", { ascending: false })
            .limit(5),
        ]);
        if (active) {
          const rawWorkers = (statusRes.data as WorkerStatusRow[] | null) ?? [];
          const runningJobs = (jobsRes.data as RunningJobRow[] | null) ?? [];
          setLocalWorkers(mergeRunningJobsIntoWorkers(rawWorkers, runningJobs));
          setLocalLoaded(true);
        }
      } catch {
        if (active) setLocalLoaded(true);
      }
    }

    fetchOnce();
    return () => {
      active = false;
    };
  }, [initialWorkers, sharedCtx]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const workers =
    sharedCtx?.loaded && sharedCtx.workers.length > 0
      ? sharedCtx.workers
      : initialWorkers && initialWorkers.length > 0
        ? initialWorkers
        : sharedCtx?.loaded
          ? sharedCtx.workers
          : localWorkers;
  const loaded = sharedCtx ? sharedCtx.loaded || localLoaded : localLoaded;

  const isWorkerOnline = (w: WorkerStatusRow) =>
    Boolean(w.is_online) &&
    String(w.metadata_json?.state || "").toUpperCase() !== "STOPPED";
  const isWorkerBusy = (w: WorkerStatusRow) =>
    isWorkerOnline(w) &&
    (Boolean(w.current_job_id) ||
      String(w.metadata_json?.state || "").toUpperCase() === "PROCESSING");

  const primary =
    workers.find(isWorkerBusy) ??
    workers.find(isWorkerOnline) ??
    workers[0] ??
    null;
  const metaState = String(primary?.metadata_json?.state || "").toUpperCase();
  const isStopped = metaState === "STOPPED";
  const isOnline = Boolean(primary?.is_online) && !isStopped;
  const isBusy =
    isOnline &&
    (Boolean(primary?.current_job_id) || metaState === "PROCESSING");

  if (compact) {
    return (
      <Link
        href="/jobs?tab=worker"
        className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold transition hover:brightness-110 whitespace-nowrap ${
          isBusy
            ? "border-violet-400/35 bg-violet-400/[0.12] text-violet-200"
            : isOnline
              ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
              : "border-white/[0.12] bg-white/[0.05] text-[#AEB6BE] hover:text-white"
        }`}
        title={
          primary
            ? `Bulud Worker (${primary.worker_id})${mounted ? ` • Son siqnal: ${formatRelativeAz(primary.last_seen_at)}` : ""} — Monitoru aç`
            : "Bulud Worker (Railway) monitorunu aç"
        }
      >
        <span className="relative flex h-1.5 w-1.5">
          <span
            className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
              isBusy
                ? "bg-violet-400"
                : isOnline
                  ? "bg-emerald-400"
                  : "bg-[#8E969E]"
            }`}
          />
        </span>
        <span>
          {!loaded
            ? "Yoxlanılır..."
            : isBusy
              ? "Worker İşləyir"
              : isOnline
                ? "Worker Onlayn"
                : "Worker Oflayn"}
        </span>
      </Link>
    );
  }

  const phaseText =
    typeof primary?.metadata_json?.current_phase === "string"
      ? primary.metadata_json.current_phase
      : null;

  return (
    <div className="exec-card exec-card-interactive flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
            isBusy
              ? "border-violet-400/35 bg-violet-400/[0.12] text-violet-200"
              : isOnline
                ? "border-emerald-400/30 bg-emerald-400/[0.12] text-emerald-300"
                : "border-white/[0.12] bg-white/[0.05] text-[#AEB6BE]"
          }`}
        >
          <Cpu className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-bold text-white">
              Bulud Worker (Railway)
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                isBusy
                  ? "border-violet-500/40 bg-violet-500/15 text-violet-300"
                  : isOnline
                    ? "border-emerald-400/35 bg-emerald-400/[0.12] text-emerald-300"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-300"
              }`}
            >
              <span className="relative flex h-1.5 w-1.5 shrink-0">
                {(isBusy || isOnline) && (
                  <span
                    className={`status-dot-halo absolute inline-flex h-full w-full rounded-full ${
                      isBusy ? "bg-violet-400" : "bg-emerald-400"
                    }`}
                  />
                )}
                <span
                  className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                    isBusy
                      ? "bg-violet-400"
                      : isOnline
                        ? "bg-emerald-400"
                        : "bg-rose-400"
                  }`}
                />
              </span>
              {isBusy ? "İşləyir" : isOnline ? "Onlayn" : "Oflayn"}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#AEB6BE] truncate">
            {primary
              ? `${primary.worker_id}${mounted ? ` • Son siqnal: ${formatRelativeAz(primary.last_seen_at)}` : ""}${isOnline && phaseText ? ` • ${phaseText}` : ""}`
              : "Hələ heç bir bulud worker siqnalı qeydə alınmayıb (Railway xidmətini yoxlayın)"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {controls}
        {primary?.current_job_type && isOnline && (
          <div className="hidden sm:block text-right">
            <p className="text-[11px] text-[#9CA29C]">
              Aktiv İş
            </p>
            <p className="text-xs font-medium text-[#F3D999]">
              {JOB_TYPE_LABELS[primary.current_job_type] ??
                primary.current_job_type}
            </p>
          </div>
        )}

        {onOpenMonitor ? (
          <button
            type="button"
            onClick={onOpenMonitor}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/10 px-3 py-1.5 text-xs font-semibold text-[#F3D999] hover:bg-[#E5B968]/20 active:scale-[0.97] transition-[border-color,background-color,transform] duration-150 ease-out"
          >
            <span>Worker Monitoru</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : showMonitorLink ? (
          <Link
            href="/jobs?tab=worker"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/10 px-3 py-1.5 text-xs font-semibold text-[#F3D999] hover:bg-[#E5B968]/20 active:scale-[0.97] transition-[border-color,background-color,transform] duration-150 ease-out"
          >
            <span>Worker Monitoru</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}
