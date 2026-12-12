"use client";

import React, { useState } from "react";
import {
  Calendar,
  Clock,
  Target,
  TrendingUp,
  Save,
  CheckCircle2,
  AlertTriangle,
  Bell,
} from "lucide-react";
import type { AgencyRole, GrowthPhase, GrowthRoadmapPayload } from "@/lib/types";
import { formatCompactNumber } from "@/lib/format";

const PHASE_LABELS: Record<GrowthPhase, { title: string; desc: string }> = {
  WARMUP_14D: {
    title: "Faza 1: 14 Günlük Qızışdırma",
    desc: "Yeni hesablarda spam filtrinə düşmədən Bakı pik saatlarında davamlılıq qurulur.",
  },
  CONSISTENCY_30D: {
    title: "Faza 2: 30 Günlük Sabitlik",
    desc: "Bayesian saat xalları ilk real baxış statistikasına əsasən tənzimlənir.",
  },
  SCALE_60D: {
    title: "Faza 3: 60 Günlük Miqyaslanma",
    desc: "Ən yüksək performans verən hesab və saat pəncərələrinə ağırlıq verilir.",
  },
  FUNNEL_90D: {
    title: "Faza 4: 90 Günlük Lead Qıfı",
    desc: "Baxışdan WhatsApp/CRM alıcı müraciətinə (lead) çevrilmə optimallaşdırılır.",
  },
};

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
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const phaseMeta = PHASE_LABELS[roadmap.phase];
  const topHours = [...roadmap.hourly_scores]
    .sort((a, b) => b.bayesian_score - a.bayesian_score)
    .slice(0, 6);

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
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok && json?.data) {
        onRoadmapUpdated?.(json.data as GrowthRoadmapPayload);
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

  const weekPct = Math.min(
    100,
    Math.round(
      (roadmap.milestones.videos_this_week /
        Math.max(1, roadmap.milestones.weekly_video_target)) *
        100
    )
  );
  const viewsPct = Math.min(
    100,
    Math.round(
      (roadmap.milestones.views_30d /
        Math.max(1, roadmap.milestones.monthly_view_target)) *
        100
    )
  );
  const leadsPct = Math.min(
    100,
    Math.round(
      (roadmap.milestones.leads_30d /
        Math.max(1, roadmap.milestones.monthly_lead_target)) *
        100
    )
  );

  return (
    <div className="space-y-6">
      {/* Phase & Milestones */}
      <div className="exec-card p-5 space-y-4 bg-obsidian-900/90 border-slate-800/80">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gold-500/15 px-2.5 py-0.5 text-xs font-semibold text-gold-300 border border-gold-500/30">
              <Target className="h-3.5 w-3.5" />
              <span>Gün {roadmap.days_since_start} • {phaseMeta.title}</span>
            </span>
            <p className="mt-1.5 text-xs text-slate-400">{phaseMeta.desc}</p>
          </div>
          <div className="text-xs font-mono text-slate-300 rounded-xl border border-slate-800 bg-obsidian-950 px-3 py-2">
            Günlük limit: <span className="font-bold text-gold-300">{roadmap.daily_listing_cap} elan</span> ({roadmap.daily_listing_cap * 2} paylaşım)
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3.5 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Həftəlik Paylaşım</span>
              <span className="font-mono font-bold text-slate-100">
                {roadmap.milestones.videos_this_week}/{roadmap.milestones.weekly_video_target}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-500" style={{ width: `${weekPct}%` }} />
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3.5 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">30 Günlük Baxış</span>
              <span className="font-mono font-bold text-slate-100">
                {formatCompactNumber(roadmap.milestones.views_30d)}/{formatCompactNumber(roadmap.milestones.monthly_view_target)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-sky-500" style={{ width: `${viewsPct}%` }} />
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3.5 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">30 Günlük Lead</span>
              <span className="font-mono font-bold text-slate-100">
                {roadmap.milestones.leads_30d}/{roadmap.milestones.monthly_lead_target}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-gold-500" style={{ width: `${leadsPct}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* Diaqnostika, Platforma Sağlamlığı & A/B Qalibləri */}
      {(roadmap.engagement_health || roadmap.ab_summary || (roadmap.diagnostics && roadmap.diagnostics.length > 0)) && (
        <div className="exec-card p-5 space-y-4 bg-obsidian-900/90 border-slate-800/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                Diaqnostika, Platforma Sağlamlığı &amp; A/B Qalibləri
              </h3>
              <p className="text-xs text-slate-400">
                2025/2026 alqoritm siqnalları (Paylaşım 3x &gt; Şərh 2x &gt; Bəyənmə 1x) əsasında adaptiv qərarlar
              </p>
            </div>
            {roadmap.ab_summary && (roadmap.ab_summary.winning_hook || roadmap.ab_summary.winning_duration) && (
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

          {roadmap.engagement_health && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3">
                <div className="text-[11px] text-slate-400">IG Reels ER% (Hədəf: 1.1–2.4%)</div>
                <div className="mt-1 text-lg font-mono font-bold text-slate-100">
                  {roadmap.engagement_health.ig_er_pct}%
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3">
                <div className="text-[11px] text-slate-400">TikTok ER% (Hədəf: 2.5–4.5%)</div>
                <div className="mt-1 text-lg font-mono font-bold text-slate-100">
                  {roadmap.engagement_health.tiktok_er_pct}%
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3">
                <div className="text-[11px] text-slate-400">Paylaşım Nisbəti (Share Rate)</div>
                <div className="mt-1 text-lg font-mono font-bold text-gold-300">
                  {roadmap.engagement_health.share_rate_pct}%
                </div>
              </div>
            </div>
          )}

          {roadmap.ab_summary && (roadmap.ab_summary.hook_breakdown.length > 0 || roadmap.ab_summary.duration_breakdown.length > 0) && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {roadmap.ab_summary.hook_breakdown.length > 0 && (
                <div className="rounded-xl border border-slate-800/80 bg-obsidian-950/70 p-3 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Hook Performansı
                  </div>
                  <div className="space-y-1.5">
                    {roadmap.ab_summary.hook_breakdown.map((h) => (
                      <div key={h.key} className="flex items-center justify-between text-xs font-mono">
                        <span className="text-slate-200">{h.key} ({h.count})</span>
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
                      <div key={d.key} className="flex items-center justify-between text-xs font-mono">
                        <span className="text-slate-200">{d.key} ({d.count})</span>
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

          {roadmap.diagnostics && roadmap.diagnostics.length > 0 && (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {roadmap.diagnostics.map((d) => {
                const badgeCls =
                  d.severity === "action"
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                    : d.severity === "warn"
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                      : "border-sky-500/40 bg-sky-500/10 text-sky-200";
                return (
                  <div key={d.id} className={`rounded-xl border p-3 space-y-1 text-xs ${badgeCls}`}>
                    <div className="font-bold">{d.title}</div>
                    <div className="opacity-85">{d.evidence}</div>
                    <div className="pt-1 font-medium text-slate-100">→ {d.action}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 6-Channel Cadence Matrix & Top Bayesian Baku Hours */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="exec-card p-5 space-y-3 bg-obsidian-900/90 border-slate-800/80">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-100">
              6 Kanal Balansı (3 Hesab × 2 Platforma)
            </h3>
          </div>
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

        <div className="exec-card p-5 space-y-3 bg-obsidian-900/90 border-slate-800/80">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-gold-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Ən Güclü Bakı Saatları (Bayesian [0–100])
              </h3>
            </div>
            <span className="text-[10px] text-slate-400">
              {roadmap.milestones.total_published_all_time < 10
                ? "Cold-start prior ağırlıqlı"
                : "Real data aktiv"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {topHours.map((h) => (
              <div
                key={h.hour_baku}
                className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-3 space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-bold text-gold-300">
                    {String(h.hour_baku).padStart(2, "0")}:00
                  </span>
                  <span className="text-xs font-bold text-emerald-300">
                    {h.bayesian_score}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Prior: {h.prior_score} • Post: {h.sample_count}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 7-Day Rolling Queue */}
      <div className="exec-card p-5 space-y-3 bg-obsidian-900/90 border-slate-800/80">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-bold text-slate-100">
            Növbəti 7 Günlük Adaptiv Paylaşım Planı (Bakı UTC+4)
          </h3>
        </div>
        {roadmap.rolling_7d_slots.length === 0 ? (
          <p className="text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            <span>Hazırda bütün planlanmış slotlar tamamlanıb.</span>
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {roadmap.rolling_7d_slots.slice(0, 9).map((s, idx) => (
              <div
                key={`${s.date_baku}-${s.time_baku}-${s.niche}-${idx}`}
                className={`rounded-xl border p-3 text-xs space-y-1 ${
                  s.is_today
                    ? "border-gold-500/50 bg-gold-500/10"
                    : "border-slate-800 bg-obsidian-950/70"
                }`}
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="font-bold text-slate-100">
                    {s.is_today ? "BU GÜN" : s.date_baku} • {s.time_baku}
                  </span>
                  {s.needs_draft && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
                      <AlertTriangle className="h-3 w-3" />
                      Draft yox
                    </span>
                  )}
                </div>
                <p className="font-mono text-emerald-300 font-semibold">
                  {s.account_handle}
                </p>
                <p className="text-[11px] text-slate-400">{s.reason}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Config Editor (ADMIN / SMM) */}
      {canEdit && (
        <form
          onSubmit={handleSaveConfig}
          className="exec-card p-5 space-y-4 bg-obsidian-900/90 border-slate-800/80"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-100">
              Hədəf və Xatırlatma Ayarları
            </h3>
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

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Günlük elan limiti (boş = avto)</span>
              <input
                type="number"
                min={1}
                max={6}
                value={capOverride}
                onChange={(e) => setCapOverride(e.target.value)}
                placeholder={`Avto (${roadmap.daily_listing_cap})`}
                className="w-full rounded-xl border border-slate-800 bg-obsidian-950 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Həftəlik video hədəfi</span>
              <input
                type="number"
                min={1}
                value={weeklyTarget}
                onChange={(e) => setWeeklyTarget(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-obsidian-950 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">30 günlük baxış hədəfi</span>
              <input
                type="number"
                min={100}
                value={viewTarget}
                onChange={(e) => setViewTarget(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-obsidian-950 px-3 py-2 text-slate-100"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">30 günlük lead hədəfi</span>
              <input
                type="number"
                min={1}
                value={leadTarget}
                onChange={(e) => setLeadTarget(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-obsidian-950 px-3 py-2 text-slate-100"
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
              <span>{saving ? "Yadda saxlanılır..." : "Ayarları Yadda Saxla"}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
