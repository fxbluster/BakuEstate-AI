"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  Server,
  Terminal,
} from "lucide-react";
import {
  formatBakuDateTime,
  formatBakuTime,
  formatDurationAz,
  formatRelativeAz,
  JOB_TYPE_LABELS,
} from "@/lib/format";
import type { PipelineJob, WorkerStatusRow } from "@/lib/types";

interface WorkerLivePanelProps {
  workers: WorkerStatusRow[];
  jobs: PipelineJob[];
  statusCounts?: Record<string, number>;
}

function getReplicaState(worker: WorkerStatusRow, jobs: PipelineJob[]) {
  const meta = worker.metadata_json ?? {};
  const metaState = String(meta.state || "").toUpperCase();
  const isStopped = metaState === "STOPPED";
  const isRestarting = metaState === "RESTARTING";
  const isOnline = Boolean(worker.is_online) && !isStopped;

  const activeJob =
    jobs.find(
      (j) =>
        j.status === "RUNNING" &&
        (j.locked_by === worker.worker_id || j.id === worker.current_job_id)
    ) ??
    (worker.current_job_id
      ? jobs.find((j) => j.id === worker.current_job_id) ?? null
      : null);

  const isBusy =
    isOnline &&
    (Boolean(activeJob) ||
      Boolean(worker.current_job_id) ||
      metaState === "PROCESSING");

  const activeBinaId =
    activeJob?.listings?.bina_id ||
    worker.current_listing_bina_id ||
    (typeof meta.current_bina_id === "string" ? meta.current_bina_id : null);

  const activeListingLinkId =
    activeBinaId || activeJob?.listing_id || null;

  const activeTitle =
    activeJob?.listings?.title || worker.current_listing_title || null;

  const activeStartedAt =
    activeJob?.started_at || worker.current_job_started_at || null;

  const activeJobType = activeJob?.job_type || worker.current_job_type || null;

  return {
    meta,
    metaState,
    isStopped,
    isRestarting,
    isOnline,
    isBusy,
    activeJob,
    activeBinaId,
    activeListingLinkId,
    activeTitle,
    activeStartedAt,
    activeJobType,
  };
}

export function WorkerLivePanel({
  workers,
  jobs,
  statusCounts,
}: WorkerLivePanelProps) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>(
    workers[0]?.worker_id ?? ""
  );

  useEffect(() => {
    setNowMs(Date.now());
    const tickTimer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tickTimer);
  }, []);

  const replicaViews = useMemo(
    () =>
      workers.map((worker) => ({
        worker,
        ...getReplicaState(worker, jobs),
      })),
    [workers, jobs]
  );

  const onlineCount = useMemo(
    () => replicaViews.filter((r) => r.isOnline).length,
    [replicaViews]
  );

  const restartingCount = useMemo(
    () => replicaViews.filter((r) => r.isRestarting).length,
    [replicaViews]
  );

  const displayedReplicas = useMemo(() => {
    if (onlineCount > 0 || restartingCount > 0) {
      return replicaViews.filter((r) => r.isOnline || r.isRestarting);
    }
    return replicaViews.slice(0, 1);
  }, [replicaViews, onlineCount, restartingCount]);

  useEffect(() => {
    if (
      displayedReplicas.length > 0 &&
      !displayedReplicas.some((r) => r.worker.worker_id === selectedWorkerId)
    ) {
      setSelectedWorkerId(displayedReplicas[0].worker.worker_id);
    }
  }, [displayedReplicas, selectedWorkerId]);

  const busyCount = useMemo(
    () => displayedReplicas.filter((r) => r.isBusy).length,
    [displayedReplicas]
  );

  const totalSessionProcessed = useMemo(
    () =>
      displayedReplicas.reduce(
        (sum, r) => sum + Number(r.meta.jobs_processed_session ?? 0),
        0
      ),
    [displayedReplicas]
  );

  const nextScheduleBaku = useMemo(() => {
    for (const r of displayedReplicas) {
      if (r.meta.next_schedule_baku) return r.meta.next_schedule_baku;
    }
    return "pg_cron • 12:30 / 19:30";
  }, [displayedReplicas]);

  const queuedCount = useMemo(
    () => statusCounts?.QUEUED ?? jobs.filter((j) => j.status === "QUEUED").length,
    [jobs, statusCounts]
  );

  const succeededRecentCount = useMemo(
    () =>
      statusCounts?.SUCCEEDED ??
      jobs.filter((j) => j.status === "SUCCEEDED").length,
    [jobs, statusCounts]
  );

  const failedRecentCount = useMemo(
    () => statusCounts?.FAILED ?? jobs.filter((j) => j.status === "FAILED").length,
    [jobs, statusCounts]
  );

  const selectedReplica = useMemo(
    () =>
      displayedReplicas.find((r) => r.worker.worker_id === selectedWorkerId) ??
      displayedReplicas[0] ??
      null,
    [displayedReplicas, selectedWorkerId]
  );

  const logs = useMemo(() => {
    const raw = Array.isArray(selectedReplica?.meta.recent_logs)
      ? selectedReplica.meta.recent_logs
      : [];
    return [...raw].reverse();
  }, [selectedReplica]);

  const simpleSummary = useMemo(() => {
    const renderJobs = jobs
      .filter(
        (j) => j.job_type === "RENDER_INITIAL" || j.job_type === "RERENDER"
      )
      .slice(0, 5);

    const activeBusy = displayedReplicas.find((r) => r.isBusy);
    let systemHeadline = "Bulud serveri hazırda dayandırılıb.";
    let systemTone: "emerald" | "violet" | "rose" = "rose";
    if (activeBusy) {
      const refTag = activeBusy.activeBinaId
        ? `#${activeBusy.activeBinaId}`
        : "elan";
      systemHeadline = `Hazırda ${refTag} üçün video hazırlanır.`;
      systemTone = "violet";
    } else if (onlineCount > 0) {
      systemHeadline =
        "Server aktivdir və işləyir. Yeni video tapşırığı gözləyir.";
      systemTone = "emerald";
    }

    const recentFailed = jobs.filter((j) => j.status === "FAILED").slice(0, 3);
    const issueNotes: string[] = [];
    for (const fj of recentFailed) {
      const tag = fj.listings?.bina_id ? `#${fj.listings.bina_id}` : "Elan";
      const err = (fj.error_message || "").trim();
      issueNotes.push(
        err ? `${tag}: ${err.slice(0, 120)}` : `${tag}: Tapşırıq uğursuz oldu.`
      );
    }

    const hasTransientConn = logs.some(
      (l) =>
        /RemoteDisconnected|ConnectionResetError|Connection aborted/i.test(
          l.msg || ""
        )
    );
    const hasQuotaWarn = logs.some(
      (l) => /429|quota|rate.?limit/i.test(l.msg || "")
    );
    if (hasTransientConn && issueNotes.length === 0) {
      issueNotes.push(
        "Keçici internet/bağlantı qırılması olub, sistem avtomatik özü bərpa edib."
      );
    }
    if (hasQuotaWarn) {
      issueNotes.push("API limit/kvota xəbərdarlığı qeydə alınıb.");
    }

    return {
      systemHeadline,
      systemTone,
      renderJobs,
      issueNotes,
    };
  }, [jobs, displayedReplicas, onlineCount, logs]);

  return (
    <div className="space-y-4">
      {/* Simple Plain-Language Summary Card */}
      <div className="exec-card p-5 space-y-4 border-[#E5B968]/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">
              Sadə Vəziyyət Xülasəsi
            </h2>
            <p className="text-xs text-[#AEB6BE]">
              Texniki detallarsız qısa hesabat — sistem işləyirmi, videolar hazırlanıbmı, problem varmı?
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              simpleSummary.systemTone === "emerald"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : simpleSummary.systemTone === "violet"
                  ? "border-violet-500/40 bg-violet-500/15 text-violet-300"
                  : "border-rose-500/40 bg-rose-500/15 text-rose-300"
            }`}
          >
            {simpleSummary.systemTone === "rose" ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            <span>{simpleSummary.systemHeadline}</span>
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-white/[0.10] bg-white/[0.045] p-3.5 space-y-2">
            <p className="text-xs font-semibold text-[#F2F4F0]">
              Son Video Renderləri
            </p>
            {simpleSummary.renderJobs.length === 0 ? (
              <p className="text-xs text-[#AEB6BE]">
                Son tapşırıqlar arasında yeni video renderi yoxdur.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {simpleSummary.renderJobs.map((rj) => {
                  const tag = rj.listings?.bina_id
                    ? `#${rj.listings.bina_id}`
                    : "Elan";
                  const when = formatBakuDateTime(
                    rj.finished_at || rj.started_at || rj.created_at
                  );
                  const stText =
                    rj.status === "SUCCEEDED"
                      ? "Hazırlandı"
                      : rj.status === "RUNNING"
                        ? "Hazırlanır..."
                        : rj.status === "QUEUED"
                          ? "Növbədədir"
                          : "Problem yarandı";
                  const stCls =
                    rj.status === "SUCCEEDED"
                      ? "text-emerald-300"
                      : rj.status === "FAILED"
                        ? "text-rose-300"
                        : "text-amber-300";
                  return (
                    <li
                      key={rj.id}
                      className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-1 last:border-b-0"
                    >
                      <span className="truncate">
                        {rj.listings?.bina_id ? (
                          <Link
                            href={`/listings/${rj.listings.bina_id}`}
                            className="font-semibold text-[#F3D999] hover:underline"
                          >
                            {tag}
                          </Link>
                        ) : (
                          <span className="font-semibold text-[#F2F4F0]">
                            {tag}
                          </span>
                        )}{" "}
                        <span className={stCls}>• {stText}</span>
                      </span>
                      <span className="text-[11px] text-[#9CA29C] shrink-0">
                        {when}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.10] bg-white/[0.045] p-3.5 space-y-2">
            <p className="text-xs font-semibold text-[#F2F4F0]">
              Problem Yaşanırmı?
            </p>
            {simpleSummary.issueNotes.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Hər şey qaydasındadır — son qeydlərdə kritik problem tapılmadı.
                </span>
              </div>
            ) : (
              <ul className="space-y-1.5 text-xs text-amber-200">
                {simpleSummary.issueNotes.map((note, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Fleet Summary Telemetry Card */}
      <div className="exec-card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-2xl border ${
                busyCount > 0
                  ? "border-violet-500/50 bg-violet-500/15 text-violet-300"
                  : onlineCount > 0
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-300"
              }`}
            >
              <Cloud className="h-5 w-5" />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-base font-bold text-white">
                  Railway Bulud Worker Flotu
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    onlineCount > 0
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                      : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      busyCount > 0
                        ? "bg-violet-400 animate-ping"
                        : onlineCount > 0
                          ? "bg-emerald-400 animate-pulse"
                          : "bg-rose-400"
                    }`}
                  />
                  <span>
                    {onlineCount} / {displayedReplicas.length} Replika Onlayn
                  </span>
                </span>
              </div>
              <p className="mt-1 text-xs text-[#AEB6BE]">
                Bulud Docker replikaları • Cloudflare R2 video saxlancı • Avtomatik paralel iş növbəsi
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-white/[0.045] px-3 py-1.5 text-xs text-[#AEB6BE]">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>Canlı Realtime Telemetriya</span>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] p-3.5 transition">
            <p className="text-[11px] uppercase tracking-wider text-[#9CA29C]">
              Aktiv Konteynerlər
            </p>
            <p className="mt-1.5 text-lg font-bold text-white">
              {onlineCount} onlayn • {busyCount} işləyir
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] p-3.5 transition">
            <p className="text-[11px] uppercase tracking-wider text-[#9CA29C]">
              Növbəti Avto-Yığım
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-lg font-bold text-[#F3D999]">
              <CalendarClock className="h-4 w-4 text-[#E5B968]" />
              <span>{nextScheduleBaku}</span>
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] p-3.5 transition">
            <p className="text-[11px] uppercase tracking-wider text-[#9CA29C]">
              Hazırda Növbədə
            </p>
            <p className="mt-1.5 text-lg font-bold text-white">
              {queuedCount} gözləyir • {totalSessionProcessed} bitib
            </p>
          </div>

          <div className="rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] p-3.5 transition">
            <p className="text-[11px] uppercase tracking-wider text-[#9CA29C]">
              Son Tapşırıqlar
            </p>
            <p className="mt-1.5 text-lg font-bold">
              <span className="text-[#34D399]">
                {succeededRecentCount} uğurlu
              </span>
              {failedRecentCount > 0 && (
                <span className="text-rose-400 text-sm ml-2">
                  • {failedRecentCount} xəta
                </span>
              )}
            </p>
          </div>
        </div>

        {/* All Offline Cloud Guidance Banner */}
        {onlineCount === 0 && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-amber-200">
                Railway bulud worker replikaları hazırda oflayndır
              </p>
              <p className="text-xs text-amber-100/80 leading-relaxed">
                Video montajı (FFmpeg &lt;= 18 MB + R2 yükləmə) və avtomatik
                yığım Railway Docker konteynerlərində icra olunur. Railway
                panelindən replika sağlamlığını və son deploy loglarını yoxlayın.
              </p>
            </div>
          </div>
        )}

        {/* Multi-Replica Container List */}
        {displayedReplicas.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.02] p-6 text-center text-xs text-[#AEB6BE]">
            Hələ heç bir Railway worker replikası siqnal (heartbeat) göndərməyib.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {displayedReplicas.map((rep) => {
              const isSelected =
                selectedReplica?.worker.worker_id === rep.worker.worker_id;
              const uptimeText =
                nowMs !== null && rep.isOnline && rep.meta.started_at
                  ? formatDurationAz(
                      rep.meta.started_at,
                      new Date(nowMs).toISOString()
                    )
                  : "—";

              return (
                <div
                  key={rep.worker.worker_id}
                  className={`rounded-xl border p-4 space-y-3 transition ${
                    isSelected
                      ? "border-[#E5B968]/50 bg-white/[0.08]"
                      : "border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] hover:border-white/[0.18]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Server className="h-4 w-4 text-[#E5B968] shrink-0" />
                      <span className="font-mono text-sm font-bold text-white truncate">
                        {rep.worker.worker_id}
                      </span>
                      {typeof rep.meta.pid === "number" && (
                        <span className="rounded-md border border-white/[0.12] bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#AEB6BE]">
                          PID {rep.meta.pid}
                        </span>
                      )}
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                        rep.isBusy
                          ? "border-violet-500/50 bg-violet-500/15 text-violet-200"
                          : rep.isOnline
                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                            : rep.isRestarting
                              ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                              : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          rep.isBusy
                            ? "bg-violet-400 animate-ping"
                            : rep.isOnline
                              ? "bg-emerald-400 animate-pulse"
                              : rep.isRestarting
                                ? "bg-amber-400 animate-pulse"
                                : "bg-rose-400"
                        }`}
                      />
                      <span>
                        {rep.isBusy
                          ? "İŞLƏYİR"
                          : rep.isOnline
                            ? "ONLAYN"
                            : rep.isRestarting
                              ? "BƏRPA OLUNUR"
                              : "OFLAYN"}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#AEB6BE]">
                    <span>
                      Son siqnal:{" "}
                      {rep.worker.last_seen_at
                        ? nowMs !== null
                          ? `${formatBakuDateTime(rep.worker.last_seen_at)} (${formatRelativeAz(rep.worker.last_seen_at)})`
                          : formatBakuDateTime(rep.worker.last_seen_at)
                        : "—"}
                    </span>
                    <span>• İşləmə: {uptimeText}</span>
                    <span>• Bitib: {rep.meta.jobs_processed_session ?? 0}</span>
                  </div>

                  {rep.isBusy ? (
                    <div className="rounded-lg border border-violet-500/35 bg-violet-500/10 p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-violet-200">
                          {rep.meta.current_phase || "Aktiv tapşırıq icra olunur"}
                        </span>
                        {nowMs !== null && rep.activeStartedAt && (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-violet-200 shrink-0">
                            <Clock className="h-3 w-3" />
                            {formatDurationAz(
                              rep.activeStartedAt,
                              new Date(nowMs).toISOString()
                            )}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#C7CDD4]">
                        {rep.activeJobType && (
                          <span>
                            {JOB_TYPE_LABELS[rep.activeJobType] ??
                              rep.activeJobType}
                          </span>
                        )}
                        {rep.activeListingLinkId && (
                          <Link
                            href={`/listings/${rep.activeListingLinkId}`}
                            className="inline-flex items-center gap-1 rounded bg-[#E5B968]/20 px-1.5 py-0.5 font-mono font-semibold text-[#F3D999] hover:underline"
                          >
                            <span>
                              {rep.activeBinaId
                                ? `#${rep.activeBinaId}`
                                : "OFF-MARKET"}
                            </span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        )}
                        {rep.activeTitle && (
                          <span className="text-[#AEB6BE] truncate">
                            {rep.activeTitle}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : rep.isOnline ? (
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 flex items-center gap-2 text-xs text-emerald-200">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>
                        {rep.meta.current_phase ||
                          "Hazır — növbəti bulud tapşırığı gözlənilir"}
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200/90">
                      Konteyner dayandırılıb və ya heartbeat vaxtı bitib.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Terminal Console Stream with Replica Tabs */}
      <div className="exec-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.10] px-4 py-3 bg-white/[0.04]">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[#E5B968]" />
            <h3 className="text-sm font-semibold text-white">
              Canlı Konsol Logları
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {displayedReplicas.map((rep) => {
              const active =
                selectedReplica?.worker.worker_id === rep.worker.worker_id;
              return (
                <button
                  key={rep.worker.worker_id}
                  type="button"
                  onClick={() => setSelectedWorkerId(rep.worker.worker_id)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                    active
                      ? "border-[#E5B968]/50 bg-[#E5B968]/15 text-[#F3D999]"
                      : "border-white/[0.10] bg-white/[0.045] text-[#AEB6BE] hover:bg-white/[0.08] hover:text-white"
                  }`}
                >
                  {rep.worker.worker_id}
                </button>
              );
            })}
            <span className="text-[11px] font-mono text-[#9CA29C] ml-1">
              Son {logs.length} sətir
            </span>
          </div>
        </div>

        <div className="bg-[#121519]/60 p-4 max-h-80 overflow-y-auto font-mono text-xs space-y-1.5">
          {logs.length === 0 ? (
            <p className="text-[#8E969E] py-4 text-center">
              Bu replika üçün hələ canlı konsol logu ötürülməyib. Railway
              konteyneri aktiv olduqda əməliyyat sətirləri burada canlı görünəcək.
            </p>
          ) : (
            logs.map((entry, idx) => {
              const lvl = (entry.level || "INFO").toUpperCase();
              const lvlCls =
                lvl === "ERROR" || lvl === "CRITICAL"
                  ? "text-rose-400"
                  : lvl === "WARNING"
                    ? "text-amber-300"
                    : "text-[#34D399]";

              return (
                <div
                  key={`${entry.ts}-${idx}`}
                  className="flex items-start gap-2.5 border-b border-white/[0.07] pb-1 last:border-b-0"
                >
                  <span className="text-[#8E969E] shrink-0">
                    {formatBakuTime(entry.ts)}
                  </span>
                  <span className={`font-semibold shrink-0 w-16 ${lvlCls}`}>
                    [{lvl}]
                  </span>
                  <span className="text-[#F2F4F0] break-words leading-relaxed">
                    {entry.msg}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function WorkerMonitorClient({
  initialWorkers,
  initialJobs,
  statusCounts,
}: {
  initialWorkers: WorkerStatusRow[];
  initialJobs: PipelineJob[];
  statusCounts?: Record<string, number>;
}) {
  return (
    <WorkerLivePanel
      workers={initialWorkers}
      jobs={initialJobs}
      statusCounts={statusCounts}
    />
  );
}
