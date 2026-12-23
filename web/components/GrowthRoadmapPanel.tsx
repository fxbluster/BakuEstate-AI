"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Save,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import type {
  ActiveChannelNiche,
  AgencyRole,
  BakuDayType,
  GrowthPhase,
  GrowthRoadmapPayload,
  RecommendedSlot,
} from "@/lib/types";
import { formatCompactNumber } from "@/lib/format";

const DAY_TYPE_LABELS: Record<BakuDayType, string> = {
  WEEKDAY: "Həftəiçi",
  FRIDAY: "Cümə",
  SATURDAY: "Şənbə",
  SUNDAY: "Bazar",
};

const PHASE_ORDER: GrowthPhase[] = [
  "WARMUP_14D",
  "CONSISTENCY_30D",
  "SCALE_60D",
  "FUNNEL_90D",
];

const PHASE_LABELS: Record<GrowthPhase, { step: number; title: string; desc: string }> = {
  WARMUP_14D: {
    step: 1,
    title: "Faza 1: 14 Günlük Qızışdırma",
    desc: "Yeni hesablarda spam filtrinə düşmədən Bakı pik saatlarında davamlılıq qurulur.",
  },
  CONSISTENCY_30D: {
    step: 2,
    title: "Faza 2: 30 Günlük Sabitlik",
    desc: "Bayesian saat xalları ilk real baxış statistikasına əsasən tənzimlənir.",
  },
  SCALE_60D: {
    step: 3,
    title: "Faza 3: 60 Günlük Miqyaslanma",
    desc: "Ən yüksək performans verən hesab və saat pəncərələrinə ağırlıq verilir.",
  },
  FUNNEL_90D: {
    step: 4,
    title: "Faza 4: 90 Günlük Lead Qıfı",
    desc: "Baxışdan WhatsApp/CRM alıcı müraciətinə (lead) çevrilmə optimallaşdırılır.",
  },
};

const NICHE_THEME: Record<
  ActiveChannelNiche,
  { badge: string; border: string; dot: string; label: string }
> = {
  AFFORDABLE: {
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    border: "border-emerald-500/30",
    dot: "bg-emerald-400",
    label: "Sərfəli",
  },
  GENERAL: {
    badge: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    border: "border-sky-500/30",
    dot: "bg-sky-400",
    label: "Əsas",
  },
  LUXURY: {
    badge: "bg-gold-500/15 text-gold-300 border-gold-500/30",
    border: "border-gold-500/30",
    dot: "bg-gold-400",
    label: "Premium",
  },
};

function addDaysYmd(ymd: string, delta: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
  return dt.toISOString().slice(0, 10);
}

function formatDayShort(ymd: string, bakuToday: string): string {
  if (ymd === bakuToday) return "Bu gün";
  if (ymd === addDaysYmd(bakuToday, 1)) return "Sabah";
  const parts = ymd.split("-");
  return parts.length === 3 ? `${parts[2]}.${parts[1]}` : ymd;
}

interface GoalRingProps {
  label: string;
  actualText: string;
  actual: number;
  target: number;
  strokeClass: string;
}

function GoalRing({ label, actualText, actual, target, strokeClass }: GoalRingProps) {
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const safeTarget = Math.max(1, target);
  const pct = Math.max(0, Math.min(100, (actual / safeTarget) * 100));
  const dashOffset = circumference * (1 - pct / 100);

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800/80 bg-obsidian-950/80 p-3">
      <div className="relative h-16 w-16 flex items-center justify-center">
        <svg className="h-16 w-16 -rotate-90" viewBox="0 0 68 68" aria-label={label}>
          <circle
            cx="34"
            cy="34"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            className="text-slate-800"
          />
          <circle
            data-ring-progress="true"
            cx="34"
            cy="34"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className={strokeClass}
          />
        </svg>
        <span className="absolute text-[11px] font-mono font-bold text-slate-100">
          {actualText}
        </span>
      </div>
      <span className="mt-1.5 text-[11px] font-medium text-slate-300 text-center">{label}</span>
    </div>
  );
}

export interface GrowthRoadmapPanelProps {
  roadmap: GrowthRoadmapPayload;
  memberRole?: AgencyRole | null;
  onRoadmapUpdated?: (next: GrowthRoadmapPayload) => void;
}

export function GrowthRoadmapPanel({
  roadmap,
  memberRole = "ADMIN",
  onRoadmapUpdated,
}: GrowthRoadmapPanelProps) {
  const canEdit = memberRole === "ADMIN" || memberRole === "SMM";
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [capOverride, setCapOverride] = useState<string>(
    roadmap.config.daily_listing_cap_override
      ? String(roadmap.config.daily_listing_cap_override)
      : ""
  );
  const [weeklyTarget, setWeeklyTarget] = useState<string>(
    String(roadmap.config.weekly_video_target)
  );
  const [viewTarget, setViewTarget] = useState<string>(
    String(roadmap.config.monthly_view_target)
  );
  const [leadTarget, setLeadTarget] = useState<string>(
    String(roadmap.config.monthly_lead_target)
  );
  const [remindersEnabled, setRemindersEnabled] = useState<boolean>(
    roadmap.config.telegram_reminders_enabled
  );
  const [infoCadenceDays, setInfoCadenceDays] = useState<string>(
    roadmap.config.info_cadence_days === null
      ? "off"
      : String(roadmap.config.info_cadence_days ?? 3)
  );
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    setSelectedDate(null);
  }, [roadmap.baku_today]);

  const phaseMeta = PHASE_LABELS[roadmap.phase];
  const streakDays = roadmap.milestones.streak_days ?? 0;
  const topHours = [...roadmap.hourly_scores]
    .sort((a, b) => b.bayesian_score - a.bayesian_score)
    .slice(0, 6);

  // Group rolling_7d_slots by date_baku into 7 deterministic day buckets
  const slotsByDate = new Map<string, RecommendedSlot[]>();
  for (const slot of roadmap.rolling_7d_slots) {
    const arr = slotsByDate.get(slot.date_baku) || [];
    arr.push(slot);
    slotsByDate.set(slot.date_baku, arr);
  }
  const dayBuckets = Array.from({ length: 7 }, (_, i) => {
    const dateBaku = addDaysYmd(roadmap.baku_today, i);
    const daySlots = slotsByDate.get(dateBaku) || [];
    const isToday = dateBaku === roadmap.baku_today;
    const isCompletedToday = isToday && roadmap.remaining_today_listings === 0;
    return {
      date_baku: dateBaku,
      label: formatDayShort(dateBaku, roadmap.baku_today),
      isToday,
      isCompletedToday,
      slots: daySlots,
      primarySlot: daySlots[0] || null,
    };
  });

  const selectedBucket = selectedDate
    ? dayBuckets.find((b) => b.date_baku === selectedDate) || null
    : null;

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || saving) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch("/api/growth/roadmap", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          daily_listing_cap_override: capOverride.trim()
            ? Number(capOverride)
            : null,
          weekly_video_target: Number(weeklyTarget) || 7,
          monthly_view_target: Number(viewTarget) || 10000,
          monthly_lead_target: Number(leadTarget) || 5,
          telegram_reminders_enabled: remindersEnabled,
          info_cadence_days:
            infoCadenceDays === "off" ? null : Number(infoCadenceDays) || 3,
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok && json?.data) {
        const nextPayload = json.data as GrowthRoadmapPayload;
        setSelectedDate(nextPayload.baku_today);
        onRoadmapUpdated?.(nextPayload);
        setSaveMessage("Yol xəritəsi ayarları yadda saxlanıldı.");
      } else {
        setSaveMessage(json?.error || "Yadda saxlanılarkən xəta baş verdi.");
      }
    } catch {
      setSaveMessage("Şəbəkə xətası baş verdi.");
    } finally {
      setSaving(false);
    }
  }

  const nextSlot = roadmap.today_next_slot;
  const todaySlots = dayBuckets[0]?.slots || [];
  const topInsights = (roadmap.diagnostics || []).slice(0, 2);

  return (
    <div className="space-y-5">
      {/* Qat 1: v4 Clean Hybrid — Sol (7/12) "Bugünkü 3 Video" + Sağ (5/12) Hədəflər & Məsləhət */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Sol (7/12): Bugünkü 3 Video Xronoloji Cədvəli */}
        <div className="lg:col-span-7 rounded-2xl border border-gold-500/30 bg-gradient-to-br from-obsidian-900 via-obsidian-900 to-gold-500/10 p-5 flex flex-col justify-between gap-4 shadow-lg">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-500/40 bg-gold-500/15 px-3 py-1 text-xs font-semibold text-gold-200">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {todaySlots.length > 0 ? "Bugünkü 3 Video" : "Bugünkü Missiya Tamamlandı"}
                  </span>
                </span>
                {roadmap.day_type && (
                  <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200">
                    {DAY_TYPE_LABELS[roadmap.day_type]}
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-200">
                <Flame className="h-3.5 w-3.5 text-amber-400" />
                <span>
                  {streakDays > 0
                    ? `${streakDays} gün seriya`
                    : "Seriya: 0 gün • Bu gün başla"}
                </span>
              </span>
            </div>

            {todaySlots.length > 0 ? (
              <div className="space-y-2.5">
                {todaySlots.map((slot, idx) => {
                  const theme = NICHE_THEME[slot.niche];
                  const isCurrent =
                    nextSlot?.niche === slot.niche && nextSlot?.date_baku === slot.date_baku;
                  const ttTime = slot.platform_times?.TIKTOK || slot.time_baku;
                  const igTime = slot.platform_times?.INSTAGRAM_REELS || slot.time_baku;
                  const draft = slot.suggested_draft;

                  return (
                    <div
                      key={`${slot.date_baku}-${slot.niche}-${idx}`}
                      className={`rounded-xl border p-3.5 transition ${
                        isCurrent
                          ? "border-gold-400/60 bg-obsidian-950/90 shadow-md shadow-gold-500/5"
                          : slot.is_past_window
                            ? "border-slate-800/70 bg-obsidian-950/50 opacity-80"
                            : "border-slate-800 bg-obsidian-950/75"
                      }`}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-mono font-semibold ${theme.badge}`}
                            >
                              {slot.account_handle}
                            </span>
                            <span className="text-xs font-semibold text-slate-200">
                              {slot.window_label || `${slot.time_baku} Bakı`}
                            </span>
                            {slot.platforms_remaining.length === 0 ? (
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                Paylaşıldı ✓
                              </span>
                            ) : slot.platforms_completed.length > 0 ? (
                              <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                                1/2 Paylaşılıb
                              </span>
                            ) : isCurrent ? (
                              <span className="rounded-full bg-gold-500/20 px-2 py-0.5 text-[10px] font-bold text-gold-300">
                                Növbəti
                              </span>
                            ) : slot.is_past_window ? (
                              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                                Pəncərə keçib
                              </span>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-300">
                            <span className="rounded bg-obsidian-900 px-2 py-0.5 border border-slate-800">
                              TikTok {ttTime}
                            </span>
                            <span className="rounded bg-obsidian-900 px-2 py-0.5 border border-slate-800">
                              IG Reels {igTime}
                            </span>
                            {draft ? (
                              <span className="text-emerald-300 truncate max-w-[260px]">
                                #{draft.bina_id} • {draft.title}
                                {draft.price_azn ? ` (${draft.price_azn.toLocaleString()} AZN)` : ""}
                              </span>
                            ) : (
                              <span className="text-amber-300">Hazır video yoxdur</span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0">
                          {draft ? (
                            <Link
                              href={`/listings/${draft.bina_id}`}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30 transition"
                            >
                              <span>Videoya Bax</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          ) : (
                            <Link
                              href={`/listings?niche=${slot.niche}`}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-gold-500 px-3 py-2 text-xs font-bold text-obsidian-950 hover:bg-gold-400 transition"
                            >
                              <span>Elan Seç</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1.5 py-4">
                <div className="flex items-center gap-2 text-lg font-bold text-emerald-300">
                  <CheckCircle2 className="h-5 w-5" />
                  <span>Bu günün {roadmap.daily_listing_cap} videosu tamamlandı!</span>
                </div>
                <p className="text-xs text-slate-300">
                  Günlük limit ({roadmap.daily_listing_cap} elan) doldurulub. Sabahkı pik saata qədər yeni elan videolarını hazırlaya bilərsən.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
            <span className="text-xs text-slate-400">
              Gün {roadmap.days_since_start} • Günlük limit: {roadmap.published_today_listings}/{roadmap.daily_listing_cap} elan
            </span>
            <Link
              href="/listings"
              className="inline-flex items-center gap-1 text-xs font-semibold text-gold-300 hover:text-gold-200 transition"
            >
              <span>Bütün Elanlar</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Sağ (5/12): 3 SVG Hədəf Üzüyü + Faza 1–4 + Maks 2 Məsləhət + Günün Məlumat Videosu */}
        <div className="lg:col-span-5 exec-card p-5 bg-obsidian-900/90 border-slate-800/80 flex flex-col justify-between gap-4">
          <div className="grid grid-cols-3 gap-2.5">
            <GoalRing
              label="Həftəlik Video"
              actualText={`${roadmap.milestones.videos_this_week}/${roadmap.milestones.weekly_video_target}`}
              actual={roadmap.milestones.videos_this_week}
              target={roadmap.milestones.weekly_video_target}
              strokeClass="text-emerald-400"
            />
            <GoalRing
              label="30G Baxış"
              actualText={`${formatCompactNumber(roadmap.milestones.views_30d)}/${formatCompactNumber(roadmap.milestones.monthly_view_target)}`}
              actual={roadmap.milestones.views_30d}
              target={roadmap.milestones.monthly_view_target}
              strokeClass="text-sky-400"
            />
            <GoalRing
              label="30G Müştəri"
              actualText={`${roadmap.milestones.leads_30d}/${roadmap.milestones.monthly_lead_target}`}
              actual={roadmap.milestones.leads_30d}
              target={roadmap.milestones.monthly_lead_target}
              strokeClass="text-gold-400"
            />
          </div>

          <div className="space-y-2 rounded-xl border border-slate-800/80 bg-obsidian-950/70 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-100">{phaseMeta.title}</span>
              <span className="font-mono text-[11px] text-gold-300">
                {phaseMeta.step}/4
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {PHASE_ORDER.map((ph) => {
                const active = PHASE_LABELS[ph].step <= phaseMeta.step;
                return (
                  <div
                    key={ph}
                    className={`h-1.5 rounded-full ${
                      active ? "bg-gold-400" : "bg-slate-800"
                    }`}
                  />
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">{phaseMeta.desc}</p>
          </div>

          {roadmap.is_weekly_review_day !== false ? (
            topInsights.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-gold-300">
                  Həftəlik Hesabat &amp; Format Qərarı (Bazar)
                </div>
                {topInsights.map((d) => {
                  const cardCls =
                    d.severity === "action"
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-100"
                      : d.severity === "warn"
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-100"
                        : "border-sky-500/40 bg-sky-500/10 text-sky-100";
                  return (
                    <div key={d.id} className={`rounded-xl border px-3 py-2 space-y-0.5 ${cardCls}`}>
                      <div className="text-xs font-bold">{d.title}</div>
                      <p className="text-[11px] opacity-90 leading-snug">→ {d.action}</p>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="rounded-xl border border-slate-800/80 bg-obsidian-950/70 px-3 py-2.5 text-[11px] text-slate-300">
              <span className="font-semibold text-gold-300">Həftəlik Hesabat:</span>{" "}
              Bütün statistikalar həftə boyu toplanır — format və hook qərarı həftədə 1 dəfə <strong>Bazar günü</strong> çıxarılır.
            </div>
          )}

          {roadmap.is_info_day_today && roadmap.content_tip && (
            <div className="rounded-xl border border-gold-500/30 bg-gold-500/5 p-3 space-y-1 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-gold-200">
                  Günün Məlumat Videosu: {roadmap.content_tip.title}
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {roadmap.content_tip.target_account}
                </span>
              </div>
              <p className="text-[11px] text-slate-300">{roadmap.content_tip.hook_idea}</p>
            </div>
          )}
        </div>
      </div>

      {/* Qat 2: 6 Kanal İzləyici & Demoqrafiya Paneli */}
      <div className="exec-card p-5 space-y-4 bg-obsidian-900/90 border-slate-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-100">6 Kanal İzləyici &amp; Performans</h3>
          </div>
          {roadmap.ab_summary &&
            (roadmap.ab_summary.winning_hook || roadmap.ab_summary.winning_duration) && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                {roadmap.ab_summary.winning_hook && (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-300">
                    Qalib Hook: {roadmap.ab_summary.winning_hook}
                  </span>
                )}
                {roadmap.ab_summary.winning_duration && (
                  <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-sky-300">
                    Qalib Müddət: {roadmap.ab_summary.winning_duration}
                  </span>
                )}
              </div>
            )}
        </div>

        {/* Vahid 6 Kanal İzləyici & Demoqrafiya Paneli */}
        {(() => {
          const igMap = roadmap.ig_account_insights || {};
          const ttMap = roadmap.tiktok_account_insights || {};
          const niches = Array.from(
            new Set<string>([...Object.keys(igMap), ...Object.keys(ttMap)])
          );
          const hasAny = niches.length > 0;
          return (
            <div className="rounded-xl border border-slate-800/80 bg-obsidian-950/70 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-200">
                  6 Kanal İzləyici &amp; Demoqrafiya Paneli
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  IG Yaş/Cins/Şəhər 100+ izləyicidə açılır
                </span>
              </div>

              {!hasAny ? (
                <p className="text-slate-400">
                  Yuxarıdakı <strong>IG Yenilə</strong> və <strong>TikTok Yenilə</strong> düymələrinə basdıqda bütün 6 kanalın izləyici sayı, bio link klikləri və (100 izləyicidən sonra) yaş, cinsiyyət, Bakı/şəhər bölgüsü burada görünəcək.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                  {niches.map((niche) => {
                    const ig = igMap[niche];
                    const tt = ttMap[niche];
                    const title =
                      (ig?.username ? `@${ig.username}` : null) ||
                      tt?.display_name ||
                      niche;
                    return (
                      <div
                        key={niche}
                        className="rounded-lg border border-slate-800 bg-obsidian-900/70 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between font-mono">
                          <span className="font-semibold text-slate-100 truncate">
                            {title}
                          </span>
                          <span className="text-[10px] text-slate-400">{niche}</span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px] font-mono">
                          <div className="rounded bg-obsidian-950/80 px-2 py-1 border border-slate-800/70">
                            <div className="text-slate-400 text-[10px]">Instagram</div>
                            <div className="font-bold text-gold-300">
                              {ig ? `${ig.followers_count} izləyici` : "—"}
                            </div>
                            {ig && (
                              <div className="text-[10px] text-slate-400">
                                Link klik: {ig.profile_links_taps_7d}
                              </div>
                            )}
                          </div>

                          <div className="rounded bg-obsidian-950/80 px-2 py-1 border border-slate-800/70">
                            <div className="text-slate-400 text-[10px]">TikTok</div>
                            <div className="font-bold text-cyan-300">
                              {tt ? `${tt.follower_count} izləyici` : "—"}
                            </div>
                            {tt && (
                              <div className="text-[10px] text-slate-400">
                                Like: {tt.likes_count} • Vid: {tt.video_count}
                              </div>
                            )}
                          </div>
                        </div>

                        {ig &&
                          (ig.demographics_unlocked ? (
                            <div className="space-y-0.5 pt-1 text-[11px] text-slate-300">
                              {ig.top_cities.length > 0 && (
                                <div>
                                  Şəhər:{" "}
                                  {ig.top_cities
                                    .slice(0, 2)
                                    .map((c) => `${c.label} (${c.value})`)
                                    .join(", ")}
                                </div>
                              )}
                              {ig.top_ages.length > 0 && (
                                <div>
                                  Yaş:{" "}
                                  {ig.top_ages
                                    .slice(0, 2)
                                    .map((a) => `${a.label} (${a.value})`)
                                    .join(", ")}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="pt-0.5 text-[11px] text-amber-300/90">
                              Yaş/Cins/Şəhər 100 izləyicidən sonra açılır ({ig.followers_count}/100)
                            </div>
                          ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Qat 3: 7 Günlük Plan (date_baku üzrə qruplaşdırılmış interaktiv timeline) */}
      <div className="exec-card p-5 space-y-4 bg-obsidian-900/90 border-slate-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-gold-400" />
            <h3 className="text-sm font-bold text-slate-100">7 Günlük Plan</h3>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Bakı UTC+4 • Günə klikləyib detalına bax
          </span>
        </div>

        <div className="flex gap-2.5 overflow-x-auto snap-x pb-2 md:grid md:grid-cols-7 md:overflow-visible md:pb-0">
          {dayBuckets.map((bucket) => {
            const isSelected = selectedDate === bucket.date_baku;
            const theme = bucket.primarySlot
              ? NICHE_THEME[bucket.primarySlot.niche]
              : null;

            return (
              <button
                key={bucket.date_baku}
                type="button"
                onClick={() =>
                  setSelectedDate((prev) =>
                    prev === bucket.date_baku ? null : bucket.date_baku
                  )
                }
                className={`min-w-[120px] md:min-w-0 snap-start text-left rounded-xl border p-3 transition flex flex-col justify-between gap-2 ${
                  isSelected
                    ? "border-gold-400 bg-gold-500/10"
                    : "border-slate-800 bg-obsidian-950/75 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-slate-100">
                    {bucket.label}
                  </span>
                  <div className="flex items-center gap-1">
                    {bucket.slots.length > 0
                      ? bucket.slots.map((s, idx) => (
                          <span
                            key={`${s.niche}-${idx}`}
                            className={`h-2 w-2 rounded-full ${NICHE_THEME[s.niche].dot}`}
                          />
                        ))
                      : theme && <span className={`h-2 w-2 rounded-full ${theme.dot}`} />}
                  </div>
                </div>

                {bucket.isCompletedToday ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    Tamamlanıb
                  </span>
                ) : bucket.slots.length > 0 ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-xs font-semibold text-gold-300">
                        {bucket.slots[0].time_baku}
                      </span>
                      {bucket.slots.some((s) => s.is_info_day) ? (
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">
                          Məlumat
                        </span>
                      ) : bucket.slots[0].day_type === "SUNDAY" ? (
                        <span className="rounded bg-gold-500/20 px-1.5 py-0.5 text-[9px] font-bold text-gold-300">
                          Hesabat
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {(() => {
                        const infoCount = bucket.slots.filter((s) => s.is_info_day).length;
                        const listingCount = bucket.slots.length - infoCount;
                        if (infoCount > 0 && listingCount > 0) {
                          return `${infoCount} məlumat + ${listingCount} elan (${bucket.slots.length * 2} post)`;
                        }
                        return infoCount > 0
                          ? `${infoCount} məlumat (${infoCount * 2} post)`
                          : `${listingCount} video (${listingCount * 2} post)`;
                      })()}
                    </div>
                  </div>
                ) : (
                  <span className="text-[10px] text-slate-500">Slot yoxdur</span>
                )}
              </button>
            );
          })}
        </div>

        {selectedBucket && (
          <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">
                {selectedBucket.label} ({selectedBucket.date_baku})
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                {selectedBucket.slots.length} planlaşdırılmış slot
              </span>
            </div>

            {selectedBucket.isCompletedToday ? (
              <p className="text-xs text-emerald-300">
                Bu gün üçün bütün paylaşımlar tamamlanıb.
              </p>
            ) : selectedBucket.slots.length === 0 ? (
              <p className="text-xs text-slate-400">
                Bu gün üçün planlaşdırılmış slot yoxdur.
              </p>
            ) : (
              <div className="space-y-1.5">
                {selectedBucket.slots.map((slot, idx) => {
                  const t = NICHE_THEME[slot.niche];
                  const ttTime = slot.platform_times?.TIKTOK || slot.time_baku;
                  const igTime = slot.platform_times?.INSTAGRAM_REELS || slot.time_baku;
                  return (
                    <div
                      key={`${slot.date_baku}-${slot.niche}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-obsidian-900/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-300">
                          {idx + 1}.
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-mono ${t.badge}`}
                        >
                          {slot.account_handle}
                        </span>
                        <span className="font-mono text-[11px] text-gold-300">
                          TikTok: {ttTime} • IG Reels: {igTime}
                        </span>
                      </div>
                      {slot.is_info_day ? (
                        <span className="text-[11px] font-semibold text-sky-300">
                          Məlumat Günü • {slot.info_topic}
                        </span>
                      ) : slot.suggested_draft ? (
                        <Link
                          href={`/listings/${slot.suggested_draft.bina_id}`}
                          className="text-[11px] font-semibold text-emerald-300 hover:underline"
                        >
                          #{slot.suggested_draft.bina_id} Videoya Bax →
                        </Link>
                      ) : (
                        <Link
                          href={`/listings?niche=${slot.niche}`}
                          className="text-[11px] font-semibold text-gold-300 hover:underline"
                        >
                          Elan Seç →
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Qat 4: Açılıb-Bağlanan "Texniki Detallar & Ayarlar" */}
      <div className="exec-card bg-obsidian-900/90 border-slate-800/80 overflow-hidden">
        <button
          type="button"
          onClick={() => setIsDetailsOpen((prev) => !prev)}
          className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-obsidian-950/50 transition"
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-slate-300" />
            <span className="text-sm font-bold text-slate-100">
              Texniki Detallar &amp; Ayarlar
            </span>
          </div>
          {isDetailsOpen ? (
            <ChevronUp className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {isDetailsOpen && (
          <div className="border-t border-slate-800/80 p-5 space-y-6">
            {roadmap.engagement_health && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">IG Reels Maraq (Hədəf 1.1–2.4%)</span>
                    <span className="font-mono font-bold text-slate-100">
                      {roadmap.engagement_health.ig_er_pct}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-pink-400"
                      style={{
                        width: `${Math.min(100, (roadmap.engagement_health.ig_er_pct / 4) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">TikTok Maraq (Hədəf 2.5–4.5%)</span>
                    <span className="font-mono font-bold text-slate-100">
                      {roadmap.engagement_health.tiktok_er_pct}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400"
                      style={{
                        width: `${Math.min(100, (roadmap.engagement_health.tiktok_er_pct / 5) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Paylaşma Gücü</span>
                    <span className="font-mono font-bold text-gold-300">
                      {roadmap.engagement_health.share_rate_pct}%
                    </span>
                  </div>
                  {typeof roadmap.engagement_health.avg_watch_sec === "number" &&
                    roadmap.engagement_health.avg_watch_sec > 0 && (
                      <div className="text-[11px] font-mono text-slate-300">
                        Orta İzləmə: {roadmap.engagement_health.avg_watch_sec}s
                      </div>
                    )}
                </div>
              </div>
            )}
            {/* 6-Channel Cadence Matrix & Top Bayesian Baku Hours */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  6 Kanal Balansı (3 Hesab × 2 Platforma)
                </h4>
                <div className="space-y-2">
                  {roadmap.channel_cadence.map((c) => (
                    <div
                      key={`${c.niche}-${c.channel}`}
                      className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-obsidian-950/70 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-semibold text-slate-100">
                          {c.account_handle}
                        </span>{" "}
                        <span className="rounded bg-obsidian-900 px-1.5 py-0.5 text-[10px] text-slate-300 border border-slate-800">
                          {c.channel === "INSTAGRAM_REELS" ? "IG Reels" : "TikTok"}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px] text-slate-300">
                        <span>Bu həftə: {c.posts_this_week}</span>
                        <span>Ort: {formatCompactNumber(c.avg_views)}</span>
                        <span className="text-gold-300">
                          {String(c.best_baku_hour).padStart(2, "0")}:00
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 text-gold-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Ən Güclü Bakı Saatları (Bayesian [0–100])
                    </h4>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    {roadmap.milestones.total_published_all_time >= 10
                      ? "Real + Prior"
                      : "Cold-start prior"}
                  </span>
                </div>
                <div className="space-y-2">
                  {topHours.map((h) => (
                    <div key={h.hour_baku} className="space-y-1">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-slate-200">
                          {String(h.hour_baku).padStart(2, "0")}:00
                        </span>
                        <span className="text-slate-400">
                          Prior: {h.prior_score} • Post: {h.sample_count} •{" "}
                          <strong className="text-gold-300">{h.bayesian_score}</strong>
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-sky-500 to-gold-400"
                          style={{ width: `${Math.min(100, h.bayesian_score)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* A/B Breakdown Lists */}
            {roadmap.ab_summary &&
              (roadmap.ab_summary.hook_breakdown.length > 0 ||
                roadmap.ab_summary.duration_breakdown.length > 0) && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {roadmap.ab_summary.hook_breakdown.length > 0 && (
                    <div className="rounded-xl border border-slate-800/80 bg-obsidian-950/70 p-3 space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Hook Performansı
                      </div>
                      <div className="space-y-1.5">
                        {roadmap.ab_summary.hook_breakdown.map((h) => (
                          <div
                            key={h.key}
                            className="flex items-center justify-between text-xs font-mono"
                          >
                            <span className="text-slate-200">
                              {h.key} ({h.count})
                            </span>
                            <span className="text-slate-300">
                              {formatCompactNumber(h.avg_views)} baxış • ER {h.er_pct}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {roadmap.ab_summary.duration_breakdown.length > 0 && (
                    <div className="rounded-xl border border-slate-800/80 bg-obsidian-950/70 p-3 space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Xronometraj Performansı
                      </div>
                      <div className="space-y-1.5">
                        {roadmap.ab_summary.duration_breakdown.map((d) => (
                          <div
                            key={d.key}
                            className="flex items-center justify-between text-xs font-mono"
                          >
                            <span className="text-slate-200">
                              {d.key} ({d.count})
                            </span>
                            <span className="text-slate-300">
                              {formatCompactNumber(d.avg_views)} baxış • ER {d.er_pct}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

            {/* Config Editor (ADMIN / SMM) */}
            {canEdit && (
              <form
                onSubmit={handleSaveConfig}
                className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    Hədəf və Xatırlatma Ayarları
                  </h4>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={remindersEnabled}
                      onChange={(e) => setRemindersEnabled(e.target.checked)}
                      className="rounded border-slate-700 bg-obsidian-950"
                    />
                    <Bell className="h-3.5 w-3.5 text-gold-400" />
                    <span>09:30 Bakı Telegram Xülasəsi</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <label className="space-y-1 text-xs">
                    <span className="text-slate-400">Günlük video limiti</span>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={capOverride}
                      onChange={(e) => setCapOverride(e.target.value)}
                      placeholder={`Avto (${roadmap.daily_listing_cap})`}
                      className="w-full rounded-xl border border-slate-800 bg-obsidian-900 px-3 py-2 text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-slate-400">Məlumat tezliyi</span>
                    <select
                      value={infoCadenceDays}
                      onChange={(e) => setInfoCadenceDays(e.target.value)}
                      className="w-full rounded-xl border border-slate-800 bg-obsidian-900 px-3 py-2 text-slate-100"
                    >
                      <option value="2">2 gündən bir</option>
                      <option value="3">3 gündən bir</option>
                      <option value="7">7 gündən bir</option>
                      <option value="off">Bağlı</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-slate-400">Həftəlik video hədəfi</span>
                    <input
                      type="number"
                      min={1}
                      value={weeklyTarget}
                      onChange={(e) => setWeeklyTarget(e.target.value)}
                      className="w-full rounded-xl border border-slate-800 bg-obsidian-900 px-3 py-2 text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-slate-400">30 günlük baxış hədəfi</span>
                    <input
                      type="number"
                      min={100}
                      value={viewTarget}
                      onChange={(e) => setViewTarget(e.target.value)}
                      className="w-full rounded-xl border border-slate-800 bg-obsidian-900 px-3 py-2 text-slate-100"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-slate-400">30 günlük lead hədəfi</span>
                    <input
                      type="number"
                      min={1}
                      value={leadTarget}
                      onChange={(e) => setLeadTarget(e.target.value)}
                      className="w-full rounded-xl border border-slate-800 bg-obsidian-900 px-3 py-2 text-slate-100"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-emerald-300">{saveMessage || ""}</span>
                  <button
                    type="submit"
                    disabled={saving}
                    className="exec-btn-primary text-xs inline-flex items-center gap-1.5"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{saving ? "Yadda saxlanılır..." : "Hədəfləri Yadda Saxla"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
