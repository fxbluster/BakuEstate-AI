"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";
import {
  Award,
  CheckCircle2,
  Clock,
  FlaskConical,
  Hourglass,
  PauseCircle,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import type {
  CreativePlaybookVersion,
  InfoPlatformVariant,
  InfoQuarantineMap,
} from "@/lib/types";
import type { EnrichedPublication } from "./AnalyticsClient";

export interface AdaptiveExperimentRecord {
  started_at?: string;
  ended_at?: string;
  dimension?: string;
  champion_value?: string;
  challenger_value?: string;
  champion_samples?: number;
  challenger_samples?: number;
  champion_score?: number;
  challenger_score?: number;
  delta_pct?: number;
  outcome?: string;
  rationale_az?: string;
}

export interface AdaptiveNicheState {
  champion?: {
    hook_type?: string;
    duration_bucket?: string;
  };
  hook_type?: string;
  duration_bucket?: string;
  active_test?: {
    started_at?: string;
    dimension?: string;
    challenger_value?: string;
  } | null;
  cooldowns?: Record<string, string>;
  render_count?: number;
  last_tier?: string;
  last_verdict?: string;
  last_rationale?: string;
  history?: AdaptiveExperimentRecord[];
  updated_at?: string;
}

export interface CreativePlaybookRule {
  id?: string;
  rule_text?: string;
  opener_type?: string;
  pacing_profile?: string;
  avg_lift?: number;
  accounts_validated?: number;
  sample_count?: number;
}

export interface CreativeReplicationItem {
  id?: string;
  source_niche?: string;
  target_niche?: string;
  status?: string;
  blueprint_spec_summary?: {
    concept_summary_az?: string;
    source_lift?: number;
  };
  expires_at?: string;
}

export interface InfoMacroGenLiftRow {
  platform_variant: InfoPlatformVariant | string;
  macro_gene: string;
  value: string;
  avg_lift?: number | null;
  samples?: number;
  status?: string;
}

export interface CreativePlaybook {
  version?: number;
  version_id?: string;
  active_version_id?: string;
  last_refreshed_at?: string;
  matured_videos_at_refresh?: number;
  proven_rules?: CreativePlaybookRule[];
  anti_patterns?: Array<{ rule_text?: string; avg_lift?: number }>;
  replication_queue?: CreativeReplicationItem[];
  info_quarantine?: InfoQuarantineMap;
  macro_gen_lift?: InfoMacroGenLiftRow[];
  platform_overrides?: Partial<
    Record<InfoPlatformVariant | string, Record<string, unknown>>
  >;
  versions?: CreativePlaybookVersion[];
}

export interface RecentCreativeRender {
  id: string;
  version_num?: number | null;
  duration_seconds?: number | null;
  created_at?: string | null;
  bina_id?: string | null;
  title?: string | null;
  price_azn?: number | null;
  location?: string | null;
  thumbnail_url?: string | null;
  ab_metadata?: {
    target_account_handle?: string;
    channel_niche?: string;
    explore_mode?: string;
    cover_cdn_url?: string;
    creative_tags?: {
      opener_type?: string;
      pacing_profile?: string;
      has_interactive_cta?: boolean;
      has_visual_insert?: boolean;
      concept_summary_az?: string;
    };
    ai_video_usage?: {
      credits_spent?: number;
      budget_credits?: number;
      clips_count?: number;
      clips?: Array<{ slide_index?: number; mode?: string; credits?: number }>;
    };
    visual_profile?: {
      creative_plan?: {
        transition_duration?: number;
        slides?: Array<{
          photo_index?: number;
          motion_profile?: string;
          transition_to_next?: string;
          spoken_text?: string;
        }>;
        badge_overrides?: {
          hero?: { enabled?: boolean; hook_text?: string; end_time?: number };
          top_pill?: { enabled?: boolean; text?: string };
          cta?: { enabled?: boolean; line1?: string; line2?: string };
        };
        subtitle_style?: {
          margin_v?: number;
          font_size?: number;
          primary_color?: string;
          accent_color?: string;
          extra_highlight_words?: string[];
        };
        visual_inserts?: Array<{
          type?: string;
          title?: string;
          body?: string;
          at_slide_index?: number;
        }>;
      };
    };
  } | null;
}

export type AdaptiveEvolutionMap = Record<string, AdaptiveNicheState>;

const NICHE_META: Array<{
  niche: "AFFORDABLE" | "GENERAL" | "LUXURY";
  handle: string;
  label: string;
  subtitle: string;
  defaultHook: string;
}> = [
  {
    niche: "AFFORDABLE",
    handle: "@baku.serfeli.evler",
    label: "Sərfəli Evlər",
    subtitle: "Büdcə dostu və sürətli satış elanları",
    defaultHook: "PRICE_FIRST",
  },
  {
    niche: "GENERAL",
    handle: "@bakuestate.official",
    label: "Rəsmi Hesab",
    subtitle: "Orta seqment və ailə mənzilləri",
    defaultHook: "PRICE_FIRST",
  },
  {
    niche: "LUXURY",
    handle: "@bakuestate.premium",
    label: "Premium Hesab",
    subtitle: "Lüks rezidensiyalar və villalar",
    defaultHook: "LUXURY_LIFESTYLE",
  },
];

const HOOK_LABELS: Record<string, string> = {
  PRICE_FIRST: "Qiymət vurğusu",
  LOCATION_FIRST: "Məkan və ərazi vurğusu",
  STORY_HOOK: "Maraq oyadan hekayə",
  LUXURY_LIFESTYLE: "Prestij və yaşam tərzi",
};

const DURATION_LABELS: Record<string, string> = {
  SHORT_25_30: "Qısa (25–30 san)",
  LONG_40_50: "Ətraflı (40–50 san)",
};

const DIMENSION_LABELS: Record<string, string> = {
  hook_type: "İlk 3 saniyə girişi",
  duration_bucket: "Video uzunluğu",
};

function labelForValue(val?: string | null): string {
  if (!val) return "—";
  return HOOK_LABELS[val] ?? DURATION_LABELS[val] ?? val;
}

function formatShortDate(iso?: string | null): string {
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

function OutcomeBadge({ outcome }: { outcome?: string }) {
  const norm = String(outcome ?? "").toUpperCase();
  if (norm === "PROMOTED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-400/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#34D399]">
        <TrendingUp className="h-3 w-3" /> Yeni Qalib
      </span>
    );
  }
  if (norm === "KEPT_CHAMPION") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#E5B968]/35 bg-[#E5B968]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#F3D999]">
        <Award className="h-3 w-3" /> Qalib Qorundu
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-[#AEB6BE]">
      <CheckCircle2 className="h-3 w-3" /> Neytral
    </span>
  );
}

export function AdaptiveEvolutionPanel({
  evolution,
  creativePlaybook = null,
  recentRenders = [],
  publications,
  activeVersionId = null,
  infoQuarantine = null,
  infoMacroGenLift = null,
  onRollbackSuccess,
}: {
  evolution: AdaptiveEvolutionMap | null;
  creativePlaybook?: CreativePlaybook | null;
  recentRenders?: RecentCreativeRender[];
  publications: EnrichedPublication[];
  activeVersionId?: string | null;
  infoQuarantine?: InfoQuarantineMap | null;
  infoMacroGenLift?: InfoMacroGenLiftRow[] | null;
  onRollbackSuccess?: (targetVersionId: string) => void;
}) {
  const nowMs = Date.now();
  const maturationMs = 48 * 60 * 60 * 1000;
  const [previewRender, setPreviewRender] = useState<RecentCreativeRender | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [rollbackStatus, setRollbackStatus] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [currentActiveVersionId, setCurrentActiveVersionId] = useState<string>(
    activeVersionId ??
      creativePlaybook?.active_version_id ??
      creativePlaybook?.version_id ??
      `v${creativePlaybook?.version ?? 1}`
  );

  const effectiveQuarantine: InfoQuarantineMap =
    infoQuarantine ?? creativePlaybook?.info_quarantine ?? {};
  const quarantinedMutations = Object.entries(
    effectiveQuarantine.mutation_ops ?? {}
  );
  const quarantinedRefs = Object.entries(effectiveQuarantine.references ?? {});

  const effectiveLiftRows: InfoMacroGenLiftRow[] = useMemo(() => {
    if (Array.isArray(infoMacroGenLift) && infoMacroGenLift.length > 0) {
      return infoMacroGenLift;
    }
    if (
      Array.isArray(creativePlaybook?.macro_gen_lift) &&
      creativePlaybook.macro_gen_lift.length > 0
    ) {
      return creativePlaybook.macro_gen_lift;
    }
    const overrides = creativePlaybook?.platform_overrides ?? {};
    const derived: InfoMacroGenLiftRow[] = [];
    for (const [platform, cfg] of Object.entries(overrides)) {
      if (!cfg || typeof cfg !== "object") continue;
      for (const [gene, val] of Object.entries(cfg)) {
        if (typeof val === "string" || typeof val === "number") {
          derived.push({
            platform_variant: platform,
            macro_gene: gene,
            value: String(val),
            avg_lift: null,
          });
        }
      }
    }
    return derived;
  }, [infoMacroGenLift, creativePlaybook?.macro_gen_lift, creativePlaybook?.platform_overrides]);

  async function handleRollbackToBaseline(
    targetVersionId = "FIXED_V8_BASELINE"
  ) {
    if (rollbackBusy) return;
    setRollbackBusy(true);
    setRollbackStatus(null);
    try {
      const res = await fetch("/api/info-videos/rollback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_version_id: targetVersionId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        active_version_id?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Rollback alınmadı.");
      }
      const nextVer = json.active_version_id ?? targetVersionId;
      setCurrentActiveVersionId(nextVer);
      setRollbackStatus({
        type: "ok",
        text: `Aktiv versiya ${nextVer} olaraq yeniləndi.`,
      });
      onRollbackSuccess?.(nextVer);
    } catch (err) {
      setRollbackStatus({
        type: "err",
        text: err instanceof Error ? err.message : "Rollback xətası",
      });
    } finally {
      setRollbackBusy(false);
    }
  }

  const nicheCards = useMemo(() => {
    return NICHE_META.map((meta) => {
      const st = (evolution?.[meta.niche] ?? {}) as AdaptiveNicheState;
      const champHook = st.champion?.hook_type ?? st.hook_type ?? meta.defaultHook;
      const champDur = st.champion?.duration_bucket ?? st.duration_bucket ?? "SHORT_25_30";
      const activeTest = st.active_test ?? null;

      const champSet = new Set<string>();
      const challSet = new Set<string>();
      const immatureSet = new Set<string>();

      if (activeTest?.started_at && activeTest.dimension && activeTest.challenger_value) {
        const startMs = new Date(activeTest.started_at).getTime();
        const dim = activeTest.dimension;
        const challVal = activeTest.challenger_value;
        const champVal = dim === "hook_type" ? champHook : champDur;

        for (const p of publications) {
          if (String(p.channel_niche ?? "GENERAL").toUpperCase() !== meta.niche) continue;
          if (!p.published_at) continue;
          const pubMs = new Date(p.published_at).getTime();
          if (Number.isNaN(pubMs) || pubMs < startMs) continue;

          const rv = p.render as (typeof p.render & { created_at?: string | null }) | null;
          if (rv?.created_at) {
            const rvMs = new Date(rv.created_at).getTime();
            if (!Number.isNaN(rvMs) && rvMs < startMs - 5 * 60 * 1000) continue;
          }

          const uniqueKey = String(p.render_version_id || p.listing_id || p.id);
          if (nowMs - pubMs < maturationMs) {
            immatureSet.add(uniqueKey);
            continue;
          }

          const armVal = dim === "hook_type" ? rv?.hook_type : rv?.duration_bucket;
          if (armVal === challVal) {
            challSet.add(uniqueKey);
          } else if (armVal === champVal) {
            champSet.add(uniqueKey);
          }
        }
      }
      const champMatured = champSet.size;
      const challMatured = challSet.size;
      const immatureWaiting = immatureSet.size;

      const activeCooldowns = Object.entries(st.cooldowns ?? {})
        .filter(([, untilIso]) => {
          const t = new Date(untilIso).getTime();
          return !Number.isNaN(t) && t > nowMs;
        })
        .map(([key, untilIso]) => {
          const [, val] = key.split(":");
          return { label: labelForValue(val), until: formatShortDate(untilIso) };
        });

      const history = Array.isArray(st.history) ? [...st.history].reverse() : [];

      return {
        meta,
        st,
        champHook,
        champDur,
        activeTest,
        champMatured,
        challMatured,
        immatureWaiting,
        activeCooldowns,
        history,
      };
    });
  }, [evolution, publications, nowMs, maturationMs]);

  const allHistory = useMemo(() => {
    const rows: Array<AdaptiveExperimentRecord & { handle: string; label: string }> = [];
    for (const card of nicheCards) {
      for (const h of card.history) {
        rows.push({
          ...h,
          handle: card.meta.handle,
          label: card.meta.label,
        });
      }
    }
    return rows.sort((a, b) => {
      const ta = new Date(a.ended_at ?? a.started_at ?? 0).getTime();
      const tb = new Date(b.ended_at ?? b.started_at ?? 0).getTime();
      return tb - ta;
    });
  }, [nicheCards]);

  return (
    <div className="space-y-6">
      {/* System Rules Banner */}
      <div className="rounded-2xl border border-[#E5B968]/30 bg-[#E5B968]/[0.08] backdrop-blur-xl shadow-[0_1px_0_0_rgba(255,255,255,0.14)_inset] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#E5B968]" />
              <h2 className="text-sm font-semibold text-white">
                Öz-Özünə Öyrənən Ssenari & Video Təkamülü
              </h2>
            </div>
            <p className="text-xs text-[#E8ECE5]/85">
              Sistem təsadüfi günlük dəyişiklik etmir — yalnız yetişmiş videoları ölçərək{" "}
              <span className="text-white font-medium">Qalib vs Rəqib</span> üsulu ilə ən yaxşı ssenarini seçir.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-white/[0.10] bg-[#121519]/55 px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8E969E]">Yetişmə</div>
              <div className="text-xs font-semibold text-[#F3D999]">Min. 48 saat</div>
            </div>
            <div className="rounded-xl border border-white/[0.10] bg-[#121519]/55 px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8E969E]">Pay bölgüsü</div>
              <div className="text-xs font-semibold text-[#F2F4F0]">70% Qalib / 30% Rəqib</div>
            </div>
            <div className="rounded-xl border border-white/[0.10] bg-[#121519]/55 px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8E969E]">Qərar qapısı</div>
              <div className="text-xs font-semibold text-[#34D399]">5 Qalib + 3 Rəqib</div>
            </div>
            <div className="rounded-xl border border-white/[0.10] bg-[#121519]/55 px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8E969E]">Qoruma</div>
              <div className="text-xs font-semibold text-[#F2F4F0]">Median + 14–21g fasilə</div>
            </div>
          </div>
        </div>
      </div>

      {/* 3 Niche Account Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {nicheCards.map((card) => {
          const champPct = Math.min(100, Math.round((card.champMatured / 5) * 100));
          const challPct = Math.min(100, Math.round((card.challMatured / 3) * 100));

          return (
            <div key={card.meta.niche} className="exec-card flex flex-col justify-between p-5 space-y-4">
              <div className="space-y-3">
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono font-semibold text-[#F3D999]">{card.meta.handle}</div>
                    <h3 className="text-base font-bold text-white">{card.meta.label}</h3>
                    <p className="text-[11px] text-[#9CA29C]">{card.meta.subtitle}</p>
                  </div>
                  <span className="rounded-full border border-white/[0.12] bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-mono font-semibold text-[#AEB6BE]">
                    {card.st.render_count ?? 0} render
                  </span>
                </div>

                {/* Current Champion */}
                <div className="rounded-xl border border-[#E5B968]/30 bg-[#E5B968]/[0.08] p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#F3D999]">
                    <Award className="h-3.5 w-3.5 text-[#E5B968]" /> Hazırkı Qalib Strategiya
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-white/[0.08] bg-[#121519]/55 px-2.5 py-1.5">
                      <div className="text-[10px] text-[#8E969E]">Giriş</div>
                      <div className="font-medium text-white truncate">
                        {labelForValue(card.champHook)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/[0.08] bg-[#121519]/55 px-2.5 py-1.5">
                      <div className="text-[10px] text-[#8E969E]">Uzunluq</div>
                      <div className="font-medium text-white truncate">
                        {labelForValue(card.champDur)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Active Challenger Test */}
                {card.activeTest?.challenger_value ? (
                  <div className="rounded-xl border border-white/[0.10] bg-white/[0.045] p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#8CC4FF]">
                        <FlaskConical className="h-3.5 w-3.5" /> Aktiv Sınaq
                      </span>
                      <span className="text-[10px] text-[#8E969E]">
                        {DIMENSION_LABELS[card.activeTest.dimension ?? ""] ?? card.activeTest.dimension}
                      </span>
                    </div>

                    <div className="text-xs text-[#F2F4F0]">
                      <span className="text-[#9CA29C]">Rəqib: </span>
                      <span className="font-semibold text-[#8CC4FF]">
                        {labelForValue(card.activeTest.challenger_value)}
                      </span>
                    </div>

                    {/* Progress Bars */}
                    <div className="space-y-2">
                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="text-[#9CA29C]">Qalib yetişmiş videolar</span>
                          <span className="font-mono font-semibold text-white">
                            {card.champMatured} / 5
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-[#E5B968] transition-all"
                            style={{ width: `${champPct}%` }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between text-[11px]">
                          <span className="text-[#9CA29C]">Rəqib yetişmiş videolar</span>
                          <span className="font-mono font-semibold text-[#8CC4FF]">
                            {card.challMatured} / 3
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-[#8CC4FF] transition-all"
                            style={{ width: `${challPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {card.immatureWaiting > 0 && (
                      <div className="flex items-center gap-1.5 text-[11px] text-[#F3D999]/90">
                        <Hourglass className="h-3 w-3 shrink-0" />
                        <span>
                          {card.immatureWaiting} yeni video hələ 48 saatını tamamlamayıb (gözlənilir)
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-white/[0.12] bg-white/[0.03] p-3 text-xs text-[#9CA29C]">
                    Növbəti video render ediləndə ilk Qalib vs Rəqib sınağı avtomatik başlayacaq.
                  </div>
                )}

                {/* Cooldowns */}
                {card.activeCooldowns.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {card.activeCooldowns.map((cd, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.05] px-2 py-0.5 text-[10px] text-[#AEB6BE]"
                      >
                        <PauseCircle className="h-3 w-3 text-[#8E969E]" />
                        {cd.label} ({cd.until}-dək fasilə)
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Footer Rationale */}
              <div className="border-t border-white/[0.08] pt-3 text-[11px] text-[#9CA29C] space-y-1">
                <div className="text-[#AEB6BE]">
                  {card.st.last_rationale || "Hələ ilk sınaq qeydə alınmayıb."}
                </div>
                {card.st.updated_at && (
                  <div className="flex items-center gap-1 text-[10px] text-[#8E969E]">
                    <Clock className="h-3 w-3" /> Yenilənmə: {formatShortDate(card.st.updated_at)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Creative Playbook & Cross-Account Replications */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="exec-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Kreativ Playbook</h3>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-white/[0.12] bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-[#AEB6BE]">
                Aktiv: {currentActiveVersionId} ·{" "}
                {creativePlaybook?.matured_videos_at_refresh ?? 0} yetişmiş video
              </span>
              <button
                type="button"
                disabled={rollbackBusy}
                onClick={() => void handleRollbackToBaseline("FIXED_V8_BASELINE")}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 px-2.5 py-1 text-[11px] font-semibold text-[#F3D999] hover:bg-[#E5B968]/25 transition disabled:opacity-60"
              >
                <RotateCcw className="h-3 w-3" />
                {rollbackBusy ? "Qaytarılır..." : "Rollback / Baseline"}
              </button>
            </div>
          </div>
          {rollbackStatus && (
            <div
              className={`rounded-lg border px-3 py-1.5 text-[11px] ${
                rollbackStatus.type === "ok"
                  ? "border-emerald-400/35 bg-emerald-400/10 text-emerald-200"
                  : "border-rose-400/35 bg-rose-500/10 text-rose-200"
              }`}
            >
              {rollbackStatus.text}
            </div>
          )}
          {(quarantinedMutations.length > 0 || quarantinedRefs.length > 0) && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-[#F3D999]">
                <ShieldAlert className="h-3 w-3" /> Karantin (info_quarantine)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quarantinedMutations.map(([op, entry]) => (
                  <span
                    key={`mut-${op}`}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-400/35 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-rose-200"
                    title={entry?.reason ?? undefined}
                  >
                    <ShieldAlert className="h-3 w-3" />
                    {op}
                    {typeof entry?.fail_rate === "number"
                      ? ` (${Math.round(entry.fail_rate * 100)}% fail)`
                      : ""}
                  </span>
                ))}
                {quarantinedRefs.map(([sha, entry]) => (
                  <span
                    key={`ref-${sha}`}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E5B968]/35 bg-[#E5B968]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#F3D999]"
                    title={entry?.reason ?? undefined}
                  >
                    <ShieldAlert className="h-3 w-3" />
                    ref:{sha.slice(0, 8)}
                  </span>
                ))}
              </div>
            </div>
          )}
          {(creativePlaybook?.proven_rules?.length ?? 0) > 0 ? (
            <div className="space-y-2">
              {creativePlaybook!.proven_rules!.map((rule, idx) => (
                <div
                  key={rule.id ?? idx}
                  className="flex items-start justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.07] px-3 py-2 text-xs"
                >
                  <div className="text-[#F2F4F0]">{rule.rule_text}</div>
                  <span className="shrink-0 rounded-full border border-emerald-400/35 bg-emerald-400/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#34D399]">
                    {typeof rule.avg_lift === "number" ? `${rule.avg_lift}x` : "—"}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.03] p-4 text-xs text-[#9CA29C]">
              İlk 15 yetişmiş video tamamlandıqda sübut olunmuş kreativ qaydalar burada görünəcək.
            </div>
          )}
          {(creativePlaybook?.anti_patterns?.length ?? 0) > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[10px] uppercase tracking-wider text-[#8E969E]">Uzaq durulanlar</div>
              {creativePlaybook!.anti_patterns!.map((ap, i) => (
                <div key={i} className="flex items-center justify-between rounded-lg border border-rose-400/20 bg-rose-500/[0.08] px-3 py-1.5 text-[11px] text-rose-200">
                  <span>{ap.rule_text}</span>
                  <span className="font-mono text-rose-300 font-semibold">{typeof ap.avg_lift === "number" ? `${ap.avg_lift}x` : ""}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="exec-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Çapraz Hesab Yoxlamaları</h3>
            <span className="text-[11px] font-mono text-[#9CA29C]">
              {(creativePlaybook?.replication_queue ?? []).filter((r) => r.status === "PENDING" || r.status === "IN_PROGRESS").length} aktiv
            </span>
          </div>
          {(creativePlaybook?.replication_queue?.length ?? 0) > 0 ? (
            <div className="space-y-2">
              {creativePlaybook!.replication_queue!.slice(0, 6).map((rep, idx) => (
                <div
                  key={rep.id ?? idx}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] transition px-3 py-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-medium text-white">
                      {rep.blueprint_spec_summary?.concept_summary_az || "Yeni kreativ konsept"}
                    </div>
                    <div className="text-[11px] text-[#9CA29C]">
                      {rep.source_niche} → {rep.target_niche}
                      {typeof rep.blueprint_spec_summary?.source_lift === "number"
                        ? ` (${rep.blueprint_spec_summary.source_lift}x)`
                        : ""}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-[#8CC4FF]/30 bg-[#8CC4FF]/[0.12] px-2 py-0.5 text-[10px] font-semibold text-[#8CC4FF]">
                    {rep.status ?? "PENDING"}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.03] p-4 text-xs text-[#9CA29C]">
              Bir hesabda 1.5x+ nəticə verən yeni ideya çıxanda digər 2 hesaba avtomatik yoxlama növbəsi burada yaranacaq.
            </div>
          )}
        </div>
      </div>

      {/* Platform-Aware Info Macro-Gen Lift Table */}
      <div className="exec-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Platforma üzrə Info Macro-Gen Lift (INSTAGRAM_REELS vs TIKTOK)
            </h3>
            <p className="text-xs text-[#9CA29C]">
              Hər platforma öz 30 günlük medianına görə ayrı-ayrı qiymətləndirilir
            </p>
          </div>
          <span className="text-xs font-mono text-[#8E969E]">
            {effectiveLiftRows.length} sətir
          </span>
        </div>

        {effectiveLiftRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.03] p-5 text-center text-xs text-[#9CA29C]">
            Hələ INSTAGRAM_REELS vs TIKTOK macro-gen lift məlumatı yoxdur.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-dashed border-white/[0.10] text-[11px] uppercase tracking-wider text-[#8E969E]">
                  <th className="py-2 pr-3">Platforma</th>
                  <th className="py-2 pr-3">Macro-Gen</th>
                  <th className="py-2 pr-3">Dəyər</th>
                  <th className="py-2 pr-3">Lift</th>
                  <th className="py-2 pr-3">Nümunə</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {effectiveLiftRows.map((row, idx) => (
                  <tr
                    key={`${row.platform_variant}-${row.macro_gene}-${row.value}-${idx}`}
                    className="text-[#AEB6BE] hover:bg-white/[0.04] transition"
                  >
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          row.platform_variant === "TIKTOK"
                            ? "border-[#8CC4FF]/35 bg-[#8CC4FF]/15 text-[#8CC4FF]"
                            : "border-[#E5B968]/35 bg-[#E5B968]/15 text-[#F3D999]"
                        }`}
                      >
                        {row.platform_variant}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-[#9CA29C]">
                      {row.macro_gene}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-white">
                      {row.value}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#34D399]">
                      {typeof row.avg_lift === "number"
                        ? `${row.avg_lift.toFixed(2)}x`
                        : "—"}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[#9CA29C]">
                      {typeof row.samples === "number" ? row.samples : "—"}
                    </td>
                    <td className="py-2.5 text-[11px] text-[#AEB6BE]">
                      {row.status ?? "ACTIVE"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Videos — What AI Changed */}
      <div className="exec-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Son Hazırlanan Videolar — AI Nəyi Dəyişib?
            </h3>
            <p className="text-xs text-[#9CA29C]">
              Hər yeni videoda AI-ın seçdiyi giriş, temp, ekran kartı və sual detalları
            </p>
          </div>
          <span className="text-xs font-mono text-[#8E969E]">{recentRenders.length} video</span>
        </div>

        {recentRenders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.03] p-5 text-center text-xs text-[#9CA29C]">
            Hələ yeni video qeydə alınmayıb.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {recentRenders.map((rv) => {
              const tags = rv.ab_metadata?.creative_tags;
              const cp = rv.ab_metadata?.visual_profile?.creative_plan;
              const heroHook = cp?.badge_overrides?.hero?.hook_text;
              const ctaLine = [cp?.badge_overrides?.cta?.line1, cp?.badge_overrides?.cta?.line2]
                .filter(Boolean)
                .join(" — ");
              const insertCard = cp?.visual_inserts?.[0];
              const subStyle = cp?.subtitle_style;
              const slides = cp?.slides ?? [];
              const mode = String(rv.ab_metadata?.explore_mode ?? "EXPLOIT").toUpperCase();
              const modeLabel =
                mode === "EXPLORE"
                  ? "Yeni Kəşf"
                  : mode === "REPLICATE"
                    ? "Çapraz Yoxlama"
                    : "Əsas Strategiya";
              const modeCls =
                mode === "EXPLORE"
                  ? "border-[#8CC4FF]/35 bg-[#8CC4FF]/15 text-[#8CC4FF]"
                  : mode === "REPLICATE"
                    ? "border-emerald-400/35 bg-emerald-400/15 text-[#34D399]"
                    : "border-white/[0.12] bg-white/[0.06] text-[#AEB6BE]";
              const pacingLabel =
                tags?.pacing_profile === "fast"
                  ? "Sürətli temp"
                  : tags?.pacing_profile === "calm"
                    ? "Sakit temp"
                    : "Balanslı temp";
              const hasCover = Boolean(rv.ab_metadata?.cover_cdn_url || rv.thumbnail_url);
              const thumb = hasCover
                ? `/api/media/render/${encodeURIComponent(rv.id)}?kind=cover`
                : null;
              const isThumbBroken = Boolean(brokenThumbs[rv.id]);
              const priceLabel =
                typeof rv.price_azn === "number" && rv.price_azn > 0
                  ? `${Math.round(rv.price_azn).toLocaleString("en-US")} ₼`
                  : null;
              const openerAz: Record<string, string> = {
                scenic_view: "Mənzərə girişi",
                land_opportunity: "Torpaq fürsəti",
                direct_offer: "Birbaşa təklif",
                best_interior_question: "İnteryer + sual",
                price_shock: "Qiymət vurğusu",
              };

              return (
                <div
                  key={rv.id}
                  className="rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] transition p-3.5 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => setPreviewRender(rv)}
                      title="Videonu izlə"
                      className="group relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-white/[0.14] bg-[#121519]/75 focus:outline-none focus:ring-2 focus:ring-[#E5B968]/50"
                    >
                      {thumb && !isThumbBroken ? (
                        <img
                          src={thumb}
                          alt={rv.title || "Video"}
                          onError={() =>
                            setBrokenThumbs((prev) => ({ ...prev, [rv.id]: true }))
                          }
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[#121519]/75 text-[#F3D999]">
                          <Play className="h-4 w-4 fill-[#E5B968]/20" />
                        </div>
                      )}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                        <Play className="h-4 w-4 text-white fill-white/80" />
                      </span>
                    </button>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] min-w-0">
                          <span className="font-mono font-semibold text-[#F3D999] truncate">
                            {rv.ab_metadata?.target_account_handle || "@bakuestate.official"}
                          </span>
                          {rv.bina_id && <span className="font-mono text-[#8E969E]">#{rv.bina_id}</span>}
                        </div>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${modeCls}`}>
                          {modeLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-white">
                        <span className="truncate">{rv.title || "Əmlak videosu"}</span>
                        {priceLabel && <span className="shrink-0 font-mono text-[#F3D999]">{priceLabel}</span>}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#9CA29C]">
                        <span className="truncate">
                          {rv.location || "Bakı"}
                          {typeof rv.duration_seconds === "number" ? ` · ${rv.duration_seconds.toFixed(0)} san` : ""}
                        </span>
                        {rv.bina_id && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewRender(rv)}
                              className="inline-flex items-center gap-1 font-medium text-[#8CC4FF] hover:underline"
                            >
                              <Play className="h-3 w-3" /> İzlə
                            </button>
                            <Link
                              href={`/listings/${rv.bina_id}`}
                              className="font-medium text-[#F3D999] hover:underline"
                            >
                              Elana bax →
                            </Link>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {tags ? (
                    <div className="space-y-2 border-t border-white/[0.08] pt-2.5">
                      <div className="text-xs text-[#F2F4F0]">
                        {tags.concept_summary_az || "Kreativ ssenari tətbiq olunub."}
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                        {heroHook && (
                          <div className="rounded-lg border border-white/[0.08] bg-[#121519]/55 px-2.5 py-1.5 text-[#AEB6BE]">
                            <span className="text-[#8E969E]">Giriş yazısı: </span>
                            <span className="font-medium text-[#F3D999]">{heroHook}</span>
                          </div>
                        )}
                        {insertCard && (insertCard.title || insertCard.body) && (
                          <div className="rounded-lg border border-white/[0.08] bg-[#121519]/55 px-2.5 py-1.5 text-[#AEB6BE]">
                            <span className="text-[#8E969E]">
                              {insertCard.type === "location_card" ? "Lokasiya kartı: " : "Qiymət kartı: "}
                            </span>
                            <span className="font-medium text-[#8CC4FF]">{insertCard.title}</span>
                            {insertCard.body ? ` — ${insertCard.body}` : ""}
                          </div>
                        )}
                        {ctaLine && (
                          <div className="rounded-lg border border-white/[0.08] bg-[#121519]/55 px-2.5 py-1.5 text-[#AEB6BE]">
                            <span className="text-[#8E969E]">Son çağırış: </span>
                            <span className="font-medium text-[#34D399]">{ctaLine}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        {tags.opener_type && (
                          <span className="rounded-md border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 text-[#AEB6BE]">
                            Giriş: {openerAz[tags.opener_type] ?? tags.opener_type}
                          </span>
                        )}
                        <span className="rounded-md border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 text-[#AEB6BE]">
                          {pacingLabel}
                        </span>
                        {subStyle?.font_size && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 text-[#AEB6BE]">
                            Yazı: {subStyle.font_size}px
                            {subStyle.accent_color && (
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full border border-white/30"
                                style={{ backgroundColor: subStyle.accent_color }}
                              />
                            )}
                          </span>
                        )}
                        {typeof cp?.transition_duration === "number" && (
                          <span className="rounded-md border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 text-[#AEB6BE]">
                            Keçid: {cp.transition_duration}s
                          </span>
                        )}
                        {typeof rv.ab_metadata?.ai_video_usage?.credits_spent === "number" && (
                          <span className="rounded-md border border-[#E5B968]/30 bg-[#E5B968]/[0.12] px-2 py-0.5 font-mono font-medium text-[#F3D999]">
                            AI klip:{" "}
                            {rv.ab_metadata.ai_video_usage.credits_spent.toLocaleString("en-US")} /{" "}
                            {(rv.ab_metadata.ai_video_usage.budget_credits ?? 10000).toLocaleString("en-US")} kredit
                            {typeof rv.ab_metadata.ai_video_usage.clips_count === "number"
                              ? ` (${rv.ab_metadata.ai_video_usage.clips_count} klip)`
                              : ""}
                          </span>
                        )}
                      </div>

                      {slides.length > 0 && (
                        <details className="rounded-lg border border-white/[0.10] bg-[#121519]/55 px-2.5 py-1.5 text-[11px] text-[#9CA29C]">
                          <summary className="cursor-pointer font-medium text-[#AEB6BE]">
                            Ssenari və kadr ardıcıllığı ({slides.length} kadr)
                          </summary>
                          <div className="mt-2 space-y-1.5 border-t border-white/[0.08] pt-2">
                            {slides.map((sl, si) => (
                              <div key={si} className="text-[11px] leading-snug">
                                <span className="font-semibold text-[#F3D999]">Kadr {si + 1}</span>
                                <span className="text-[#8E969E]">
                                  {" "}
                                  ({sl.motion_profile || "push_in"} → {sl.transition_to_next || "smoothleft"}):{" "}
                                </span>
                                <span className="text-[#F2F4F0]">{sl.spoken_text}</span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  ) : (
                    <div className="border-t border-white/[0.08] pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8E969E]">
                      <span>Standart şablonla hazırlanıb (kreativ plan yoxdur).</span>
                      {typeof rv.ab_metadata?.ai_video_usage?.credits_spent === "number" && (
                        <span className="rounded-md border border-[#E5B968]/30 bg-[#E5B968]/[0.12] px-2 py-0.5 font-mono text-[10px] font-medium text-[#F3D999]">
                          AI klip:{" "}
                          {rv.ab_metadata.ai_video_usage.credits_spent.toLocaleString("en-US")} /{" "}
                          {(rv.ab_metadata.ai_video_usage.budget_credits ?? 10000).toLocaleString("en-US")} kredit
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Experiment History */}
      <div className="exec-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Tamamlanmış Sınaqların Tarixçəsi</h3>
            <p className="text-xs text-[#9CA29C]">
              5+3 yetişmiş video tamamlandıqdan sonra verilən bütün qərarlar
            </p>
          </div>
          <span className="text-xs font-mono text-[#8E969E]">{allHistory.length} nəticə</span>
        </div>

        {allHistory.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.14] bg-white/[0.03] p-6 text-center text-xs text-[#9CA29C]">
            Hələ tamamlanmış 5+3 sınağı yoxdur. Yeni videolar paylaşılıb 48 saatını tamamladıqca nəticələr burada görünəcək.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-dashed border-white/[0.10] text-[11px] uppercase tracking-wider text-[#8E969E]">
                  <th className="py-2 pr-3">Hesab</th>
                  <th className="py-2 pr-3">Sınanan dəyişən</th>
                  <th className="py-2 pr-3">Qalib vs Rəqib</th>
                  <th className="py-2 pr-3">Say</th>
                  <th className="py-2 pr-3">Fərq</th>
                  <th className="py-2 pr-3">Nəticə</th>
                  <th className="py-2">Tarix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {allHistory.map((row, idx) => (
                  <tr key={idx} className="text-[#AEB6BE] hover:bg-white/[0.04] transition">
                    <td className="py-2.5 pr-3 font-mono font-medium text-[#F3D999]">{row.handle}</td>
                    <td className="py-2.5 pr-3">
                      {DIMENSION_LABELS[row.dimension ?? ""] ?? row.dimension}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="text-white">{labelForValue(row.champion_value)}</span>
                      <span className="mx-1.5 text-[#8E969E]">vs</span>
                      <span className="text-[#8CC4FF]">{labelForValue(row.challenger_value)}</span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[#9CA29C]">
                      {row.champion_samples ?? 0} vs {row.challenger_samples ?? 0}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-white">
                      {typeof row.delta_pct === "number"
                        ? `${row.delta_pct >= 0 ? "+" : ""}${row.delta_pct}%`
                        : "—"}
                    </td>
                    <td className="py-2.5 pr-3">
                      <OutcomeBadge outcome={row.outcome} />
                    </td>
                    <td className="py-2.5 font-mono text-[11px] text-[#8E969E]">
                      {formatShortDate(row.ended_at ?? row.started_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* In-Page Video Preview Modal */}
      {previewRender && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setPreviewRender(null)}
        >
          <div
            className="relative w-full max-w-sm overflow-hidden rounded-2xl border border-white/[0.16] bg-[#16191D]/[0.92] backdrop-blur-2xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.65)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.10] px-4 py-3">
              <div className="min-w-0">
                <div className="truncate font-mono text-xs font-semibold text-[#F3D999]">
                  {previewRender.ab_metadata?.target_account_handle || "@bakuestate.official"}
                  {previewRender.bina_id ? ` · #${previewRender.bina_id}` : ""}
                </div>
                <div className="truncate text-xs text-white">
                  {previewRender.title || "Video"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRender(null)}
                className="rounded-lg border border-white/[0.14] bg-white/[0.06] p-1 text-[#AEB6BE] hover:bg-white/[0.10] hover:text-white transition"
                aria-label="Bağla"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-black">
              <video
                src={`/api/media/render/${encodeURIComponent(previewRender.id)}`}
                controls
                autoPlay
                playsInline
                className="aspect-[9/16] max-h-[75vh] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
