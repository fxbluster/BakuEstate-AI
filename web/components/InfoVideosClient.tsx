"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Clock,
  Dna,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type {
  CreativePlaybook,
  InfoMacroGenLiftRow,
} from "./AdaptiveEvolutionPanel";
import type { InfoPerformanceSummary } from "@/lib/info-style-director";
import type { InfoQuarantineMap, InfoVideoJobRow } from "@/lib/types";

export interface RegisteredInfoStyleCard {
  id: string;
  label: string;
  short_label: string;
  description: string;
  min_scenes: number;
  max_scenes: number;
}

export interface InfoVideoGenomeSummary {
  id: string;
  format_blueprint: string;
  hook_archetype: string;
  pacing_bucket: string;
  cta_style: string;
  renderer_version: string;
  mutated_dimension: string | null;
}

export interface InfoVideoItem {
  listing_id: string;
  bina_id: string;
  title: string;
  listing_status: string;
  created_at: string | null;
  render_id: string | null;
  version_num: number | null;
  render_status: string | null;
  duration_seconds: number | null;
  video_cdn_url: string | null;
  cover_url: string | null;
  target_account_handle: string | null;
  topic_slug: string | null;
  platform_variant: string;
  arm_role: string | null;
  qa_status: string | null;
  genome: InfoVideoGenomeSummary | null;
}

export interface InfoEngineHealth {
  status?: string;
  error_code?: string;
  message?: string;
  updated_at?: string;
}

const STAGE_STYLES: Record<string, string> = {
  QUEUED: "border-white/[0.12] bg-white/[0.06] text-[#C2C7C1]",
  REF_EXTRACT: "border-sky-400/35 bg-sky-400/[0.12] text-[#8CC4FF]",
  TTS: "border-indigo-400/35 bg-indigo-400/12 text-indigo-200",
  RENDER: "border-[#E5B968]/40 bg-[#E5B968]/15 text-[#F3D999]",
  QA: "border-violet-400/35 bg-violet-400/[0.12] text-violet-200",
  UPLOAD: "border-cyan-400/35 bg-cyan-400/12 text-cyan-200",
  COMPLETED: "border-emerald-400/35 bg-emerald-400/[0.12] text-emerald-300",
  FAILED: "border-rose-400/35 bg-rose-500/[0.12] text-rose-200",
};

const QA_STYLES: Record<string, string> = {
  PASS: "border-emerald-400/35 bg-emerald-400/15 text-emerald-200",
  WARN: "border-amber-400/35 bg-amber-400/15 text-amber-200",
  FAIL: "border-rose-400/35 bg-rose-500/15 text-rose-200",
  FALLBACK: "border-sky-400/35 bg-sky-400/15 text-[#8CC4FF]",
};

const PLATFORM_STYLES: Record<string, string> = {
  SHARED: "border-white/[0.14] bg-black/55 text-[#F2F4F0]",
  INSTAGRAM_REELS: "border-fuchsia-400/35 bg-fuchsia-500/20 text-fuchsia-200",
  TIKTOK: "border-cyan-400/35 bg-cyan-500/20 text-cyan-200",
};

const PLATFORM_LABELS: Record<string, string> = {
  ALL: "Hamısı",
  SHARED: "SHARED",
  INSTAGRAM_REELS: "Instagram Reels",
  TIKTOK: "TikTok",
};

function formatDateAz(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Baku",
  });
}

export function InfoVideosClient({
  todayBaku,
  jobs: initialJobs,
  videos,
  genomeCount,
  activeVersionId: initialActiveVersionId,
  creativePlaybook,
  infoQuarantine,
  infoMacroGenLift,
  infoEngineHealth,
  stylePerformance = null,
  registeredStyles = [],
  memberRole,
}: {
  todayBaku: string;
  jobs: InfoVideoJobRow[];
  videos: InfoVideoItem[];
  genomeCount: number;
  activeVersionId: string;
  creativePlaybook: CreativePlaybook | null;
  infoQuarantine: InfoQuarantineMap;
  infoMacroGenLift: InfoMacroGenLiftRow[];
  infoEngineHealth: InfoEngineHealth | null;
  stylePerformance?: InfoPerformanceSummary | null;
  registeredStyles?: RegisteredInfoStyleCard[];
  memberRole: string | null;
}) {
  const router = useRouter();
  const [jobs, setJobs] = useState<InfoVideoJobRow[]>(initialJobs);
  const [completedBinaIds, setCompletedBinaIds] = useState<string[]>([]);
  const [inProgressBinaIds, setInProgressBinaIds] = useState<string[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [platformFilter, setPlatformFilter] = useState<string>("ALL");
  const [activeVersionId, setActiveVersionId] = useState<string>(
    initialActiveVersionId
  );
  const [triggerBusy, setTriggerBusy] = useState<string | null>(null);
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [previewVideo, setPreviewVideo] = useState<InfoVideoItem | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const canRollback = memberRole === "ADMIN" || memberRole === "SMM";

  const quarantinedMutations = Object.entries(
    infoQuarantine.mutation_ops ?? {}
  );
  const quarantinedRefs = Object.entries(infoQuarantine.references ?? {});
  const quarantineCount = quarantinedMutations.length + quarantinedRefs.length;

  const latestJob = jobs[0] ?? null;
  const activeBatchJob =
    jobs.find((j) => j.status === "RUNNING" || j.status === "PENDING") ?? null;

  // Live poll /api/info-videos/status every 8s while a batch is queued or running.
  useEffect(() => {
    if (!activeBatchJob) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/info-videos/status?date=${encodeURIComponent(activeBatchJob.target_date_baku)}`,
          { cache: "no-store" }
        );
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          job?: InfoVideoJobRow | null;
          completed_bina_ids?: string[];
          in_progress_bina_ids?: string[];
        };
        if (cancelled || !json.ok) return;
        setNowMs(Date.now());
        if (Array.isArray(json.completed_bina_ids)) {
          setCompletedBinaIds(json.completed_bina_ids);
        }
        if (Array.isArray(json.in_progress_bina_ids)) {
          setInProgressBinaIds(json.in_progress_bina_ids);
        }
        if (json.job) {
          const updatedJob = json.job;
          setJobs((prev) =>
            prev.map((j) => (j.id === updatedJob.id ? updatedJob : j))
          );
          if (
            updatedJob.status === "COMPLETED" &&
            activeBatchJob.status !== "COMPLETED"
          ) {
            router.refresh();
          }
        }
      } catch {
        // Ignore transient network hiccups during polling.
      }
    };
    void poll();
    const id = window.setInterval(() => {
      void poll();
    }, 8_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [activeBatchJob?.id, activeBatchJob?.status, activeBatchJob?.target_date_baku, router]);

  const filteredVideos = useMemo(() => {
    if (platformFilter === "ALL") return videos;
    return videos.filter((v) => v.platform_variant === platformFilter);
  }, [videos, platformFilter]);

  const draftReadyCount = videos.filter(
    (v) => v.listing_status === "DRAFT_READY" || v.render_status === "COMPLETED"
  ).length;

  async function handleTrigger(targetDateBaku: string) {
    if (triggerBusy) return;
    setTriggerBusy(targetDateBaku);
    setFeedback(null);
    try {
      const res = await fetch("/api/info-videos/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_date_baku: targetDateBaku }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        job?: InfoVideoJobRow;
        created?: boolean;
        requeued?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.job) {
        throw new Error(json.error || "Batch növbəyə salınmadı.");
      }
      setJobs((prev) => {
        const rest = prev.filter((j) => j.id !== json.job!.id);
        return [json.job!, ...rest];
      });
      setFeedback({
        type: "ok",
        text: json.requeued
          ? `${targetDateBaku} job-u yenidən növbəyə salındı.`
          : json.created
            ? `${targetDateBaku} üçün yeni v2.0 batch növbəyə salındı.`
            : `${targetDateBaku} batch-i artıq mövcuddur (${json.job.status}).`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Xəta baş verdi.",
      });
    } finally {
      setTriggerBusy(null);
    }
  }

  async function handleRollbackBaseline() {
    if (rollbackBusy) return;
    setRollbackBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/info-videos/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_version_id: "FIXED_V8_BASELINE" }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        active_version_id?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Rollback alınmadı.");
      }
      const nextVer = json.active_version_id ?? "FIXED_V8_BASELINE";
      setActiveVersionId(nextVer);
      setFeedback({
        type: "ok",
        text: `Aktiv playbook versiyası ${nextVer} olaraq yeniləndi.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Rollback xətası.",
      });
    } finally {
      setRollbackBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5B968]/30 bg-[#E5B968]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#F3D999]">
            <Clapperboard className="h-3 w-3" />
            <span>Məlumat Videosu Mühərriki · v2.0</span>
          </span>
          <h1 className="mt-1.5 text-xl font-bold tracking-tight text-white sm:text-[26px]">
            Məlumat Videoları
          </h1>
          <p className="mt-1 text-sm text-[#AEB6BE]">
            İstifadəçi tərəfindən idarə olunan Info Day videoları, pipeline mərhələləri, QA nəticələri və platforma variantları.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={triggerBusy !== null}
            onClick={() => void handleTrigger(todayBaku)}
            className="exec-btn-primary text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${triggerBusy === todayBaku ? "animate-spin" : ""}`}
            />
            {triggerBusy === todayBaku ? "Növbəyə salınır..." : "Bu Gün Üçün Batch Hazırla"}
          </button>

          {canRollback && (
            <button
              type="button"
              disabled={rollbackBusy}
              onClick={() => void handleRollbackBaseline()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-400/[0.12] px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-400/20 transition disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {rollbackBusy ? "Qaytarılır..." : "Rollback / Baseline"}
            </button>
          )}

          <Link
            href="/analytics?tab=evolution"
            className="exec-btn-secondary text-xs font-semibold"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#E5B968]" />
            Təkamül Paneli
          </Link>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium backdrop-blur-md ${
            feedback.type === "ok"
              ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
              : "border-rose-400/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Health Warning Banner */}
      {infoEngineHealth &&
        infoEngineHealth.status &&
        infoEngineHealth.status !== "OK" && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-400/35 bg-amber-400/10 px-4 py-3 text-xs text-amber-200 backdrop-blur-md">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div>
              <p className="font-semibold">
                Optimizer xəbərdarlığı: {infoEngineHealth.error_code ?? infoEngineHealth.status}
              </p>
              {infoEngineHealth.message && (
                <p className="mt-0.5 text-amber-200/80">{infoEngineHealth.message}</p>
              )}
            </div>
          </div>
        )}

      {/* Single-Row Engine Telemetry Bar */}
      <section className="exec-card px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 tabular-nums">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-[#E5B968]" />
            <span className="text-[#AEB6BE]">Versiya:</span>
            <span className="font-mono font-bold text-[#F3D999]">{activeVersionId}</span>
            <span className="text-[11px] text-[#9CA29C]">
              ({creativePlaybook?.matured_videos_at_refresh ?? 0} yetişmiş)
            </span>
          </div>

          <span className="hidden sm:block h-4 w-px bg-white/[0.10]" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <span className="text-[#AEB6BE]">Videolar:</span>
            <span className="font-mono font-bold text-white">{videos.length}</span>
            <span className="text-[11px] text-[#8CC4FF]">({draftReadyCount} hazır)</span>
          </div>

          <span className="hidden sm:block h-4 w-px bg-white/[0.10]" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <span className="text-[#AEB6BE]">Son Job:</span>
            <span className="font-mono font-semibold text-emerald-300">
              {latestJob?.stage ?? latestJob?.status ?? "—"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[12px]">
          <Dna className="h-3.5 w-3.5 text-fuchsia-300" />
          <span className="text-[#AEB6BE]">Genlər:</span>
          <span className="font-mono font-bold text-white">{genomeCount}</span>
          {quarantineCount > 0 ? (
            <span className="rounded-full border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-300">
              {quarantineCount} karantin
            </span>
          ) : (
            <span className="text-[11px] text-emerald-300">· karantin təmizdir</span>
          )}
        </div>
      </section>

      {/* Registered Styles & TikTok vs Instagram Performance */}
      {registeredStyles.length > 0 && (
        <section className="exec-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                AI Rejissor · Aktiv Tərzlər &amp; Platforma Nəticəsi
              </h2>
              <p className="text-xs text-[#AEB6BE]">
                Tərzlər kilidli qalır — AI yalnız kadr sayı, animasiya, hook və CTA parametrlərini TikTok/Instagram nəticəsinə görə tənzimləyir.
              </p>
            </div>
            <span className="font-mono text-xs text-[#9CA29C]">
              {registeredStyles.length} tərz · {stylePerformance?.total_published_info_videos ?? 0} paylaşım
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {registeredStyles.map((st) => {
              const tt = stylePerformance?.by_style_platform.find(
                (r) => r.renderer_version === st.id && r.platform === "TIKTOK"
              );
              const ig = stylePerformance?.by_style_platform.find(
                (r) => r.renderer_version === st.id && r.platform === "INSTAGRAM_REELS"
              );
              return (
                <div
                  key={st.id}
                  className="rounded-xl border border-white/[0.09] bg-white/[0.03] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">
                          {st.label}
                        </span>
                        <span className="rounded-md border border-[#E5B968]/30 bg-[#E5B968]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#F3D999]">
                          {st.id}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] text-[#AEB6BE] leading-snug">
                        {st.description}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[10.5px] text-[#8E969E]">
                      {st.min_scenes}–{st.max_scenes} kadr
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums">
                    <div className="rounded-lg border border-cyan-400/20 bg-cyan-500/[0.06] px-2.5 py-2">
                      <div className="text-cyan-200 font-semibold">TikTok</div>
                      {tt ? (
                        <div className="mt-0.5 text-[#D2D7DC]">
                          {tt.avg_views} baxış · {tt.avg_watch_sec ?? "—"}s · {tt.avg_comments} şərh
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[#8E969E]">Hələ data yoxdur</div>
                      )}
                    </div>
                    <div className="rounded-lg border border-fuchsia-400/20 bg-fuchsia-500/[0.06] px-2.5 py-2">
                      <div className="text-fuchsia-200 font-semibold">Instagram</div>
                      {ig ? (
                        <div className="mt-0.5 text-[#D2D7DC]">
                          {ig.avg_views} baxış · {ig.avg_saves} save · {ig.avg_comments} şərh
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[#8E969E]">Hələ data yoxdur</div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {latestJob &&
            Array.isArray(latestJob.expected_variants_json) &&
            latestJob.expected_variants_json.some((v) => v.creative_brief) && (
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3.5 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F3D999]">
                  Son Batch AI Rejissor Qərarları ({latestJob.target_date_baku})
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                  {latestJob.expected_variants_json.map((v, idx) => {
                    const cb = v.creative_brief;
                    if (!cb) return null;
                    return (
                      <div
                        key={`${v.bina_id}-${idx}`}
                        className="rounded-lg border border-white/[0.08] bg-black/25 p-2.5 text-[11px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-semibold text-white">
                            {v.bina_id}
                          </span>
                          <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-[#8CC4FF]">
                            {cb.renderer_version}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-[#9CA29C]">
                          {cb.scene_count_target} kadr · {cb.hook_archetype} · {cb.cta_style}
                        </div>
                        {cb.director_reason && (
                          <p className="text-[11px] text-[#D2D7DC] leading-snug">
                            {cb.director_reason}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
        </section>
      )}

      {/* Jobs Queue */}
      <section className="exec-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Pipeline Job Növbəsi
            </h2>
            <p className="text-xs text-[#AEB6BE]">
              Son Info Day batch-ləri və cari icra mərhələləri
            </p>
          </div>
          <span className="font-mono text-xs text-[#9CA29C]">{jobs.length} job</span>
        </div>

        {/* Parallel Per-Video Progress Cards (no misleading linear sequence) */}
        {latestJob &&
          (latestJob.status === "PENDING" ||
            latestJob.status === "RUNNING" ||
            latestJob.status === "COMPLETED") && (() => {
            const batchDone = latestJob.status === "COMPLETED";
            const batchRunning = latestJob.status === "RUNNING" && !batchDone;
            const variants = Array.isArray(latestJob.expected_variants_json)
              ? latestJob.expected_variants_json
              : [];
            const doneSet = new Set(completedBinaIds);
            const progSet = new Set(inProgressBinaIds);
            const stageMap =
              latestJob.variant_stages_json &&
              typeof latestJob.variant_stages_json === "object"
                ? latestJob.variant_stages_json
                : {};
            const hbMs = latestJob.heartbeat_at ? Date.parse(latestJob.heartbeat_at) : NaN;
            const hbAgoSec = Number.isFinite(hbMs)
              ? Math.max(0, Math.round((nowMs - hbMs) / 1000))
              : null;

            const SEGMENTS = [
              { key: "TTS", label: "Səs" },
              { key: "RENDER", label: "Render" },
              { key: "QA", label: "QA" },
              { key: "UPLOAD", label: "Yükləmə" },
              { key: "COMPLETED", label: "Hazır" },
            ] as const;

            const stageToIdx = (st: string | null): number => {
              switch (st) {
                case "TTS":
                case "REF_EXTRACT":
                  return 0;
                case "RENDER":
                  return 1;
                case "QA":
                  return 2;
                case "UPLOAD":
                  return 3;
                case "COMPLETED":
                  return 4;
                default:
                  return -1;
              }
            };

            const stageLabel = (st: string | null, isFailed: boolean): string => {
              if (isFailed) return "Xəta";
              switch (st) {
                case "COMPLETED":
                  return "Hazır";
                case "UPLOAD":
                  return "Yüklənir";
                case "QA":
                  return "QA yoxlama";
                case "RENDER":
                  return "Render edilir";
                case "TTS":
                case "REF_EXTRACT":
                  return "Ssenari & səs";
                case "QUEUED":
                  return "Növbədə";
                default:
                  return batchRunning ? "Paralel işlənir" : "Növbədə";
              }
            };

            const doneCount = variants.filter((v) => {
              const bid = String(v.bina_id || "");
              const st = String(stageMap[bid]?.stage || "").toUpperCase();
              return batchDone || doneSet.has(bid) || st === "COMPLETED";
            }).length;

            return (
              <div className="space-y-3" aria-live="polite">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <div className="flex items-center gap-2 text-[#AEB6BE]">
                    <span>Paralel icra · {latestJob.target_date_baku}</span>
                    {batchRunning && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>
                          Canlı{hbAgoSec !== null ? ` · ${hbAgoSec}s əvvəl` : ""}
                        </span>
                      </span>
                    )}
                  </div>
                  <span className="text-[#F3D999] font-semibold">
                    {doneCount}/{variants.length || 3} video hazır
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {variants.map((v, idx) => {
                    const bid = String(v.bina_id || "");
                    const entry = stageMap[bid];
                    const rawStage = entry?.stage
                      ? String(entry.stage).toUpperCase()
                      : null;
                    const vFailed = rawStage === "FAILED";
                    const vDone =
                      batchDone || doneSet.has(bid) || rawStage === "COMPLETED";
                    const resolvedStage = vDone
                      ? "COMPLETED"
                      : rawStage && rawStage !== "QUEUED"
                        ? rawStage
                        : progSet.has(bid)
                          ? "RENDER"
                          : null;
                    const activeIdx = stageToIdx(resolvedStage);
                    const hasExactStage = activeIdx >= 0;
                    const styleName =
                      v.renderer_version ||
                      v.creative_brief?.renderer_version ||
                      "reel-studio-v8";

                    return (
                      <div
                        key={`${bid}-${idx}`}
                        className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                          vDone
                            ? "border-emerald-400/30 bg-emerald-400/[0.06]"
                            : vFailed
                              ? "border-rose-400/35 bg-rose-500/[0.08]"
                              : batchRunning
                                ? "border-[#E5B968]/30 bg-black/30"
                                : "border-white/[0.09] bg-black/20"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-[12px] font-semibold text-white truncate">
                              {bid}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-[#8CC4FF] truncate">
                              {styleName}
                            </div>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              vDone
                                ? "border-emerald-400/35 bg-emerald-400/15 text-emerald-200"
                                : vFailed
                                  ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
                                  : batchRunning
                                    ? "border-[#E5B968]/35 bg-[#E5B968]/15 text-[#F3D999]"
                                    : "border-white/[0.12] bg-white/[0.05] text-[#9CA29C]"
                            }`}
                          >
                            {vDone ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : vFailed ? (
                              <AlertTriangle className="h-3 w-3" />
                            ) : batchRunning ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Clock className="h-3 w-3" />
                            )}
                            <span>{stageLabel(resolvedStage, vFailed)}</span>
                          </span>
                        </div>

                        {/* 5-segment independent bar */}
                        <div className="space-y-1">
                          <div className="grid grid-cols-5 gap-1">
                            {SEGMENTS.map((seg, sIdx) => {
                              const segDone =
                                vDone || (hasExactStage && sIdx < activeIdx);
                              const segActive =
                                !vDone &&
                                !vFailed &&
                                hasExactStage &&
                                sIdx === activeIdx;
                              return (
                                <div
                                  key={seg.key}
                                  className={`h-1.5 rounded-full transition-all ${
                                    vFailed
                                      ? "bg-rose-400/40"
                                      : segDone
                                        ? "bg-emerald-400"
                                        : segActive
                                          ? "bg-[#E5B968] animate-pulse"
                                          : !hasExactStage && batchRunning
                                            ? "bg-white/[0.14] animate-pulse"
                                            : "bg-white/[0.08]"
                                  }`}
                                />
                              );
                            })}
                          </div>
                          <div className="grid grid-cols-5 gap-1 text-[9.5px] font-mono text-center">
                            {SEGMENTS.map((seg, sIdx) => {
                              const segDone =
                                vDone || (hasExactStage && sIdx < activeIdx);
                              const segActive =
                                !vDone &&
                                !vFailed &&
                                hasExactStage &&
                                sIdx === activeIdx;
                              return (
                                <span
                                  key={seg.key}
                                  className={
                                    segDone
                                      ? "text-emerald-300"
                                      : segActive
                                        ? "text-[#F3D999] font-semibold"
                                        : "text-[#7A828A]"
                                  }
                                >
                                  {seg.label}
                                </span>
                              );
                            })}
                          </div>
                        </div>

                        {entry?.note ? (
                          <p className="text-[10.5px] text-[#C8D0D8] leading-snug truncate">
                            {entry.note}
                          </p>
                        ) : !hasExactStage && batchRunning ? (
                          <p className="text-[10.5px] text-[#8E969E] leading-snug">
                            Cari mərhələ yeniləməsi gözlənilir...
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

        {jobs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.03] p-6 text-center text-xs text-[#AEB6BE]">
            Hələ heç bir `info_video_jobs` qeydi yoxdur. Yuxarıdakı düymə ilə yeni v2.0 batch başlada bilərsiniz.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.10] text-[11px] uppercase tracking-wider text-[#9CA29C]">
                  <th className="py-2 pr-3">Tarix</th>
                  <th className="py-2 pr-3">Status &amp; Mərhələ</th>
                  <th className="py-2 pr-3">Variantlar</th>
                  <th className="py-2 pr-3">Xəta Kodu</th>
                  <th className="py-2 pr-3">Yenilənmə</th>
                  <th className="py-2 text-right">Əməliyyat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.08]">
                {jobs.map((job) => {
                  const stageKey = String(job.stage ?? "QUEUED").toUpperCase();
                  const variantCount = Array.isArray(job.expected_variants_json)
                    ? job.expected_variants_json.length
                    : 0;
                  return (
                    <tr key={job.id} className="text-[#F2F4F0] transition hover:bg-white/[0.045]">
                      <td className="py-2.5 pr-3">
                        <span className="font-mono text-white">{job.target_date_baku}</span>
                        <span className="ml-1.5 font-mono text-[10.5px] text-[#8E969E]">
                          v{job.contract_version ?? "1.0"}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            STAGE_STYLES[stageKey] ?? STAGE_STYLES.QUEUED
                          }`}
                        >
                          <span>{stageKey}</span>
                          <span className="opacity-70">· {job.status}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[#AEB6BE]">
                        {variantCount > 0
                          ? variantCount
                          : Array.isArray(job.topics_json)
                            ? job.topics_json.length
                            : 0}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-rose-300">
                        {job.error_code ?? "—"}
                      </td>
                      <td className="py-2.5 pr-3 text-[#AEB6BE]">
                        {formatDateAz(job.stage_updated_at ?? job.updated_at)}
                      </td>
                      <td className="py-2.5 text-right">
                        {job.status === "FAILED" ? (
                          <button
                            type="button"
                            disabled={triggerBusy !== null}
                            onClick={() => void handleTrigger(job.target_date_baku)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 px-2.5 py-1 text-[11px] font-semibold text-[#F3D999] hover:bg-[#E5B968]/25 transition disabled:opacity-60"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Yenidən cəhd
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#8E969E]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Videos Grid */}
      <section className="exec-card p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Hazırlanmış Məlumat Videoları
            </h2>
            <p className="text-xs text-[#AEB6BE]">
              Platforma variantı, QA statusu və macro-gen məlumatları ilə
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.12] bg-[#121519]/60 p-1">
            {["ALL", "SHARED", "INSTAGRAM_REELS", "TIKTOK"].map((pf) => (
              <button
                key={pf}
                type="button"
                onClick={() => setPlatformFilter(pf)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  platformFilter === pf
                    ? "border border-[#E5B968]/45 bg-[#E5B968]/15 text-[#F3D999]"
                    : "border border-transparent text-[#AEB6BE] hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                {PLATFORM_LABELS[pf] ?? pf}
              </button>
            ))}
          </div>
        </div>

        {filteredVideos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.03] p-8 text-center text-xs text-[#AEB6BE]">
            Bu filtr üzrə məlumat videosu tapılmadı.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 studio-stagger">
            {filteredVideos.map((video) => (
              <article
                key={`${video.listing_id}-${video.render_id ?? "none"}`}
                className="exec-card group flex flex-col overflow-hidden"
              >
                <div className="relative flex h-44 items-center justify-center overflow-hidden bg-[#14171B]">
                  {video.cover_url ? (
                    <img
                      src={video.cover_url}
                      alt={video.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <Clapperboard className="h-10 w-10 text-white/25" />
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                  <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md ${
                        PLATFORM_STYLES[video.platform_variant] ??
                        PLATFORM_STYLES.SHARED
                      }`}
                    >
                      {PLATFORM_LABELS[video.platform_variant] ??
                        video.platform_variant}
                    </span>
                    {video.qa_status && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md ${
                          QA_STYLES[video.qa_status] ?? QA_STYLES.FALLBACK
                        }`}
                      >
                        QA: {video.qa_status}
                      </span>
                    )}
                  </div>
                  {video.duration_seconds != null && (
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-md">
                      {video.duration_seconds.toFixed(1)}s
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#AEB6BE]">
                      <span className="font-mono font-semibold text-[#F3D999]">
                        {video.bina_id}
                      </span>
                      <span>{formatDateAz(video.created_at)}</span>
                    </div>
                    <h3 className="line-clamp-2 text-sm font-semibold text-white">
                      {video.title}
                    </h3>
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      <span className="rounded-md border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 text-[#F2F4F0]">
                        {video.listing_status}
                      </span>
                      {video.target_account_handle && (
                        <span className="rounded-md border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 text-[#AEB6BE]">
                          {video.target_account_handle}
                        </span>
                      )}
                      {video.arm_role && (
                        <span className="rounded-md border border-sky-400/30 bg-sky-400/[0.12] px-2 py-0.5 text-[#8CC4FF]">
                          {video.arm_role}
                        </span>
                      )}
                    </div>

                    {video.genome && (
                      <p className="truncate font-mono text-[10.5px] text-[#9CA29C]">
                        <span className="text-fuchsia-300">Gen:</span>{" "}
                        {video.genome.hook_archetype} · {video.genome.pacing_bucket} ·{" "}
                        {video.genome.format_blueprint}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 border-t border-white/[0.10] pt-3">
                    {video.video_cdn_url && (
                      <button
                        type="button"
                        onClick={() => setPreviewVideo(video)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/[0.12] px-3 py-1.5 text-xs font-semibold text-[#F3D999] hover:bg-[#E5B968]/22 transition"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Videoya bax
                      </button>
                    )}
                    <Link
                      href={`/listings/${video.bina_id}`}
                      className="exec-btn-secondary flex-1 py-1.5 text-xs font-semibold"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Detallar
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Quarantine (shown only when items exist) & Platform Lift Summary */}
      <div className={`grid grid-cols-1 gap-4 ${quarantineCount > 0 ? "lg:grid-cols-2" : ""}`}>
        {quarantineCount > 0 && (
          <section className="exec-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-300" />
              <h2 className="text-sm font-semibold text-white">
                Karantin (info_quarantine)
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              {quarantinedMutations.map(([op, entry]) => (
                <span
                  key={`mut-${op}`}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-400/35 bg-rose-500/[0.12] px-2.5 py-1 text-[11px] font-semibold text-rose-200"
                >
                  {op}
                  {typeof entry?.fail_rate === "number"
                    ? ` (${Math.round(entry.fail_rate * 100)}% fail)`
                    : ""}
                </span>
              ))}
              {quarantinedRefs.map(([sha]) => (
                <span
                  key={`ref-${sha}`}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-400/[0.12] px-2.5 py-1 text-[11px] font-semibold text-amber-200"
                >
                  ref:{sha.slice(0, 8)}
                </span>
              ))}
            </div>
          </section>
        )}

        <section className="exec-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Platforma üzrə Macro-Gen Lift
            </h2>
            <span className="font-mono text-xs text-[#9CA29C]">
              {infoMacroGenLift.length} sətir
            </span>
          </div>
          {infoMacroGenLift.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.03] p-4 text-xs text-[#AEB6BE]">
              Hələ INSTAGRAM_REELS vs TIKTOK lift məlumatı toplanmayıb.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.10] text-[10px] uppercase tracking-wider text-[#9CA29C]">
                    <th className="py-1.5 pr-2">Platforma</th>
                    <th className="py-1.5 pr-2">Gen</th>
                    <th className="py-1.5 pr-2">Dəyər</th>
                    <th className="py-1.5 text-right">Lift</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.08]">
                  {infoMacroGenLift.slice(0, 8).map((row, idx) => (
                    <tr key={`${row.platform_variant}-${row.macro_gene}-${idx}`} className="transition hover:bg-white/[0.045]">
                      <td className="py-1.5 pr-2 text-[#F2F4F0]">
                        {PLATFORM_LABELS[row.platform_variant] ?? row.platform_variant}
                      </td>
                      <td className="py-1.5 pr-2 text-[#AEB6BE]">
                        {row.macro_gene}
                      </td>
                      <td className="py-1.5 pr-2 font-mono text-white">
                        {row.value}
                      </td>
                      <td className="py-1.5 text-right font-mono font-semibold text-emerald-300">
                        {typeof row.avg_lift === "number"
                          ? `${row.avg_lift.toFixed(2)}x`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      {previewVideo && previewVideo.video_cdn_url && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPreviewVideo(null)}
        >
          <div
            className="relative flex w-full max-w-[420px] flex-col gap-3 rounded-2xl border border-white/[0.14] bg-[#14171B] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {previewVideo.title}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#9CA29C]">
                  {previewVideo.bina_id}
                  {previewVideo.genome?.renderer_version
                    ? ` · ${previewVideo.genome.renderer_version}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideo(null)}
                className="rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-[#D2D7DC] hover:bg-white/[0.12]"
              >
                Bağla
              </button>
            </div>
            <div className="overflow-hidden rounded-xl border border-white/[0.10] bg-black aspect-[9/16] max-h-[72vh] mx-auto w-full">
              <video
                src={previewVideo.video_cdn_url}
                poster={previewVideo.cover_url ?? undefined}
                controls
                autoPlay
                playsInline
                className="h-full w-full object-contain"
              />
            </div>
            <div className="flex items-center gap-2">
              <Link
                href={`/listings/${previewVideo.bina_id}`}
                className="exec-btn-primary flex-1 justify-center py-2 text-xs font-semibold"
              >
                Video Studiyasında aç
              </Link>
              <a
                href={previewVideo.video_cdn_url}
                target="_blank"
                rel="noopener noreferrer"
                className="exec-btn-secondary py-2 px-3 text-xs font-semibold"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Yeni tab
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
