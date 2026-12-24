"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Clapperboard,
  Clock,
  Dna,
  ExternalLink,
  Layers,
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
import type { InfoQuarantineMap, InfoVideoJobRow } from "@/lib/types";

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
  QUEUED: "border-slate-700 bg-slate-800/70 text-slate-300",
  REF_EXTRACT: "border-sky-500/40 bg-sky-500/15 text-sky-200",
  TTS: "border-indigo-500/40 bg-indigo-500/15 text-indigo-200",
  RENDER: "border-gold-500/40 bg-gold-500/15 text-gold-200",
  QA: "border-violet-500/40 bg-violet-500/15 text-violet-200",
  UPLOAD: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
  COMPLETED: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
  FAILED: "border-rose-500/40 bg-rose-500/15 text-rose-200",
};

const QA_STYLES: Record<string, string> = {
  PASS: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
  WARN: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  FAIL: "border-rose-500/40 bg-rose-500/15 text-rose-200",
  FALLBACK: "border-sky-500/40 bg-sky-500/15 text-sky-200",
};

const PLATFORM_STYLES: Record<string, string> = {
  SHARED: "border-slate-700 bg-slate-800/70 text-slate-200",
  INSTAGRAM_REELS: "border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-200",
  TIKTOK: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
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
  return d.toLocaleDateString("az-AZ", {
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
  memberRole: string | null;
}) {
  const [jobs, setJobs] = useState<InfoVideoJobRow[]>(initialJobs);
  const [platformFilter, setPlatformFilter] = useState<string>("ALL");
  const [activeVersionId, setActiveVersionId] = useState<string>(
    initialActiveVersionId
  );
  const [triggerBusy, setTriggerBusy] = useState<string | null>(null);
  const [rollbackBusy, setRollbackBusy] = useState(false);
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
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-gold-400">
            <Clapperboard className="h-3.5 w-3.5" />
            <span>Self-Improving Info Video Engine · v2.0</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Məlumat Videoları
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            İstifadəçi tərəfindən idarə olunan Info Day videoları, pipeline mərhələləri, QA nəticələri və platforma variantları.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={triggerBusy !== null}
            onClick={() => void handleTrigger(todayBaku)}
            className="exec-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-60"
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {rollbackBusy ? "Qaytarılır..." : "Rollback / Baseline"}
            </button>
          )}

          <Link
            href="/analytics?tab=evolution"
            className="exec-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
          >
            <Sparkles className="h-3.5 w-3.5 text-gold-400" />
            Təkamül Paneli
          </Link>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Health Warning Banner */}
      {infoEngineHealth &&
        infoEngineHealth.status &&
        infoEngineHealth.status !== "OK" && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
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

      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="exec-card p-4">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <span>Aktiv Versiya</span>
            <Sparkles className="h-3.5 w-3.5 text-gold-400" />
          </div>
          <p className="mt-2 truncate text-lg font-bold text-gold-300">
            {activeVersionId}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {creativePlaybook?.matured_videos_at_refresh ?? 0} yetişmiş video əsasında
          </p>
        </div>

        <div className="exec-card p-4">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <span>Məlumat Videoları</span>
            <Layers className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-100">{videos.length}</p>
          <p className="mt-1 text-[11px] text-slate-400">
            {draftReadyCount} hazır / render tamamlanıb
          </p>
        </div>

        <div className="exec-card p-4">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <span>Son Job Mərhələsi</span>
            <Clock className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-100">
            {latestJob?.stage ?? latestJob?.status ?? "—"}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {latestJob
              ? `${latestJob.target_date_baku} · v${latestJob.contract_version ?? "1.0"}`
              : "Hələ batch yaradılmayıb"}
          </p>
        </div>

        <div className="exec-card p-4">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <span>Video Genləri & Karantin</span>
            <Dna className="h-3.5 w-3.5 text-fuchsia-400" />
          </div>
          <p className="mt-2 text-lg font-bold text-slate-100">{genomeCount}</p>
          <p className="mt-1 text-[11px] text-slate-400">
            {quarantineCount > 0 ? (
              <span className="text-rose-300">{quarantineCount} karantində</span>
            ) : (
              "Karantində element yoxdur"
            )}
          </p>
        </div>
      </div>

      {/* Jobs Queue */}
      <section className="exec-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Pipeline Job Növbəsi
            </h2>
            <p className="text-xs text-slate-400">
              Son Info Day batch-ləri və cari icra mərhələləri
            </p>
          </div>
          <span className="text-xs text-slate-500">{jobs.length} job</span>
        </div>

        {jobs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-obsidian-950/40 p-6 text-center text-xs text-slate-400">
            Hələ heç bir `info_video_jobs` qeydi yoxdur. Yuxarıdakı düymə ilə yeni v2.0 batch başlada bilərsiniz.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2 pr-3">Tarix</th>
                  <th className="py-2 pr-3">Kontrakt</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Mərhələ</th>
                  <th className="py-2 pr-3">Variantlar</th>
                  <th className="py-2 pr-3">Xəta Kodu</th>
                  <th className="py-2 pr-3">Yenilənmə</th>
                  <th className="py-2 text-right">Əməliyyat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {jobs.map((job) => {
                  const stageKey = String(job.stage ?? "QUEUED").toUpperCase();
                  const variantCount = Array.isArray(job.expected_variants_json)
                    ? job.expected_variants_json.length
                    : 0;
                  return (
                    <tr key={job.id} className="text-slate-300">
                      <td className="py-2.5 pr-3 font-mono text-slate-200">
                        {job.target_date_baku}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-400">
                        v{job.contract_version ?? "1.0"}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">{job.status}</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            STAGE_STYLES[stageKey] ?? STAGE_STYLES.QUEUED
                          }`}
                        >
                          {stageKey}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-400">
                        {variantCount > 0
                          ? variantCount
                          : Array.isArray(job.topics_json)
                            ? job.topics_json.length
                            : 0}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-rose-300">
                        {job.error_code ?? "—"}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-400">
                        {formatDateAz(job.stage_updated_at ?? job.updated_at)}
                      </td>
                      <td className="py-2.5 text-right">
                        {job.status === "FAILED" ? (
                          <button
                            type="button"
                            disabled={triggerBusy !== null}
                            onClick={() => void handleTrigger(job.target_date_baku)}
                            className="inline-flex items-center gap-1 rounded-lg border border-gold-500/40 bg-gold-500/15 px-2.5 py-1 text-[11px] font-semibold text-gold-200 hover:bg-gold-500/25 transition disabled:opacity-60"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Yenidən cəhd
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">—</span>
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
            <h2 className="text-sm font-semibold text-slate-100">
              Hazırlanmış Məlumat Videoları
            </h2>
            <p className="text-xs text-slate-400">
              Platforma variantı, QA statusu və macro-gen məlumatları ilə
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {["ALL", "SHARED", "INSTAGRAM_REELS", "TIKTOK"].map((pf) => (
              <button
                key={pf}
                type="button"
                onClick={() => setPlatformFilter(pf)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  platformFilter === pf
                    ? "border-gold-400/50 bg-gold-500/15 text-gold-200"
                    : "border-slate-800 bg-obsidian-950/60 text-slate-400 hover:text-slate-200"
                }`}
              >
                {PLATFORM_LABELS[pf] ?? pf}
              </button>
            ))}
          </div>
        </div>

        {filteredVideos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-obsidian-950/40 p-8 text-center text-xs text-slate-400">
            Bu filtr üzrə məlumat videosu tapılmadı.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredVideos.map((video) => (
              <article
                key={`${video.listing_id}-${video.render_id ?? "none"}`}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-obsidian-950/70"
              >
                <div className="relative flex h-44 items-center justify-center bg-obsidian-900">
                  {video.cover_url ? (
                    <img
                      src={video.cover_url}
                      alt={video.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Clapperboard className="h-10 w-10 text-slate-700" />
                  )}
                  <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
                        PLATFORM_STYLES[video.platform_variant] ??
                        PLATFORM_STYLES.SHARED
                      }`}
                    >
                      {PLATFORM_LABELS[video.platform_variant] ??
                        video.platform_variant}
                    </span>
                    {video.qa_status && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
                          QA_STYLES[video.qa_status] ?? QA_STYLES.FALLBACK
                        }`}
                      >
                        QA: {video.qa_status}
                      </span>
                    )}
                  </div>
                  {video.duration_seconds != null && (
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
                      {video.duration_seconds.toFixed(1)}s
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-mono text-gold-300">
                        {video.bina_id}
                      </span>
                      <span>{formatDateAz(video.created_at)}</span>
                    </div>
                    <h3 className="line-clamp-2 text-sm font-semibold text-slate-100">
                      {video.title}
                    </h3>
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      <span className="rounded-md border border-slate-800 bg-obsidian-900 px-2 py-0.5 text-slate-300">
                        {video.listing_status}
                      </span>
                      {video.target_account_handle && (
                        <span className="rounded-md border border-slate-800 bg-obsidian-900 px-2 py-0.5 text-slate-400">
                          {video.target_account_handle}
                        </span>
                      )}
                      {video.arm_role && (
                        <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-sky-200">
                          {video.arm_role}
                        </span>
                      )}
                    </div>

                    {video.genome && (
                      <div className="rounded-lg border border-slate-800/80 bg-obsidian-900/70 p-2 text-[10px] text-slate-300 space-y-1">
                        <div className="flex items-center gap-1 font-semibold text-fuchsia-300">
                          <Dna className="h-3 w-3" />
                          <span>Macro-Genlər</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <span className="rounded bg-obsidian-950 px-1.5 py-0.5 text-slate-300">
                            {video.genome.hook_archetype}
                          </span>
                          <span className="rounded bg-obsidian-950 px-1.5 py-0.5 text-slate-300">
                            {video.genome.pacing_bucket}
                          </span>
                          <span className="rounded bg-obsidian-950 px-1.5 py-0.5 text-slate-300">
                            {video.genome.format_blueprint}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 border-t border-slate-800/80 pt-3">
                    {video.video_cdn_url && (
                      <a
                        href={video.video_cdn_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-gold-500/35 bg-gold-500/10 px-3 py-1.5 text-xs font-semibold text-gold-200 hover:bg-gold-500/20 transition"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Videoya bax
                      </a>
                    )}
                    <Link
                      href={`/listings/${video.bina_id}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700/80 bg-obsidian-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 transition"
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

      {/* Quarantine & Platform Lift Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="exec-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Karantin (info_quarantine)
            </h2>
          </div>
          {quarantineCount === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-obsidian-950/40 p-4 text-xs text-slate-400">
              Hazırda karantində olan mutasiya və ya referans yoxdur.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {quarantinedMutations.map(([op, entry]) => (
                <span
                  key={`mut-${op}`}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200"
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
                  className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200"
                >
                  ref:{sha.slice(0, 8)}
                </span>
              ))}
            </div>
          )}
        </section>

        <section className="exec-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Platforma üzrə Macro-Gen Lift
            </h2>
            <span className="text-xs text-slate-500">
              {infoMacroGenLift.length} sətir
            </span>
          </div>
          {infoMacroGenLift.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-obsidian-950/40 p-4 text-xs text-slate-400">
              Hələ INSTAGRAM_REELS vs TIKTOK lift məlumatı toplanmayıb.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                    <th className="py-1.5 pr-2">Platforma</th>
                    <th className="py-1.5 pr-2">Gen</th>
                    <th className="py-1.5 pr-2">Dəyər</th>
                    <th className="py-1.5 text-right">Lift</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {infoMacroGenLift.slice(0, 8).map((row, idx) => (
                    <tr key={`${row.platform_variant}-${row.macro_gene}-${idx}`}>
                      <td className="py-1.5 pr-2 text-slate-300">
                        {PLATFORM_LABELS[row.platform_variant] ?? row.platform_variant}
                      </td>
                      <td className="py-1.5 pr-2 text-slate-400">
                        {row.macro_gene}
                      </td>
                      <td className="py-1.5 pr-2 font-mono text-slate-200">
                        {row.value}
                      </td>
                      <td className="py-1.5 text-right font-semibold text-emerald-300">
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
    </div>
  );
}
