"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  MessageCircle,
  BookmarkCheck,
  TrendingUp,
  Copy,
  Check,
  Loader2,
  ArrowRight,
  SlidersHorizontal,
} from "lucide-react";
import type { ActionCardPayload } from "@/lib/ai-client";
import { invokeCopilot } from "@/lib/ai-client";
import { buildWhatsAppUrl } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

interface ActionCardViewProps {
  card: ActionCardPayload;
  onActionComplete?: (type: string) => void;
}

const STAGE_LABELS: Record<string, string> = {
  NEW_INQUIRY: "Yeni Sorğu",
  QUALIFIED: "Təsdiqlənmiş",
  VIEWING_SCHEDULED: "Baxış Təyin Edilib",
  VIEWED: "Baxış Keçirildi",
  NEGOTIATING: "Danışıqlar",
  DEPOSIT: "Beh / Depozit",
  WON_CLOSED: "Uğurla Bağlandı",
  LOST: "İtirildi",
  COLD: "Soyuq",
};

export function ActionCardView({ card, onActionComplete }: ActionCardViewProps) {
  const router = useRouter();
  const [status, setStatus] = useState<"PENDING" | "EXECUTING" | "EXECUTED" | "ERROR">("PENDING");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleExecuteRoadmapAction = async () => {
    setStatus("EXECUTING");
    setErrorMessage(null);
    try {
      let res: Response;
      if (card.type === "TOGGLE_SLOT_TICK") {
        res = await fetch("/api/pipeline/daily-auto", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "toggle_tick",
            date_baku: card.date_baku,
            niche: card.niche,
          }),
        });
      } else if (card.type === "TOGGLE_AUTO_RENDER") {
        res = await fetch("/api/pipeline/daily-auto", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "toggle",
            enabled: card.enabled,
          }),
        });
      } else if (card.type === "TRIGGER_MISSING_RENDERS") {
        res = await fetch("/api/pipeline/daily-auto", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "trigger_now" }),
        });
      } else if (card.type === "UPDATE_GROWTH_CONFIG") {
        res = await fetch("/api/growth/roadmap", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(card.weekly_video_target !== undefined
              ? { weekly_video_target: card.weekly_video_target }
              : {}),
            ...(card.monthly_view_target !== undefined
              ? { monthly_view_target: card.monthly_view_target }
              : {}),
            ...(card.monthly_lead_target !== undefined
              ? { monthly_lead_target: card.monthly_lead_target }
              : {}),
            ...(card.daily_listing_cap_override !== undefined
              ? { daily_listing_cap_override: card.daily_listing_cap_override }
              : {}),
            ...(typeof card.telegram_reminders_enabled === "boolean"
              ? { telegram_reminders_enabled: card.telegram_reminders_enabled }
              : {}),
          }),
        });
      } else if (card.type === "TOGGLE_INFO_DAY_SKIP") {
        res = await fetch("/api/growth/roadmap", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            skip_info_day_date: card.date_baku,
            skip_info_day: card.skip,
          }),
        });
      } else if (card.type === "RUN_LIVENESS_CHECK") {
        res = await fetch("/api/pipeline/liveness-now", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
      } else if (card.type === "SYNC_SOCIAL_METRICS") {
        if (card.platform === "INSTAGRAM") {
          res = await fetch("/api/analytics/sync-instagram", { method: "POST" });
        } else if (card.platform === "TIKTOK") {
          res = await fetch("/api/analytics/sync-tiktok", { method: "POST" });
        } else {
          const [igRes, ttRes] = await Promise.all([
            fetch("/api/analytics/sync-instagram", { method: "POST" }),
            fetch("/api/analytics/sync-tiktok", { method: "POST" }),
          ]);
          res = igRes.ok ? ttRes : igRes;
        }
      } else if (card.type === "QUEUE_LISTING_RENDER") {
        res = await fetch("/api/pipeline/queue-render", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            listing_id: card.listing_id,
            target_account: card.target_account || "@bakuestate.official",
            job_type: card.job_type || "RENDER_INITIAL",
            ...(card.custom_script_text ? { custom_script_text: card.custom_script_text } : {}),
            ...(card.voice_preset ? { voice_preset: card.voice_preset } : {}),
          }),
        });
      } else if (card.type === "DISPATCH_VIDEO_TELEGRAM") {
        res = await fetch("/api/telegram/dispatch-video", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            listing_id: card.listing_id,
            target_account: card.target_account || "@bakuestate.official",
            ...(card.render_version_id ? { render_version_id: card.render_version_id } : {}),
          }),
        });
      } else if (card.type === "SITE_ACTION") {
        res = await fetch("/api/ai/execute-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            card.steps && card.steps.length > 0
              ? { steps: card.steps }
              : { op: card.op, params: card.params || {} }
          ),
        });
      } else {
        return;
      }

      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || (json.success === false && !json.ok)) {
        throw new Error(json.error || "Əməliyyat icra edilə bilmədi.");
      }

      setStatus("EXECUTED");
      router.refresh();
      onActionComplete?.(card.type);
    } catch (err) {
      setStatus("ERROR");
      setErrorMessage(err instanceof Error ? err.message : "Xəta baş verdi.");
    }
  };

  // 1. UPDATE_LEAD_STAGE Handler
  const handleConfirmStageUpdate = async () => {
    if (card.type !== "UPDATE_LEAD_STAGE") return;
    setStatus("EXECUTING");
    setErrorMessage(null);

    try {
      const supabase = createClient();

      // 1. Update buyer_leads table
      const { error: updateError } = await supabase
        .from("buyer_leads")
        .update({
          stage: card.recommended_stage,
          updated_at: new Date().toISOString(),
        })
        .eq("id", card.lead_id);

      if (updateError) {
        throw new Error(updateError.message);
      }

      // 2. Append immutable record to lead_timeline_events
      const { error: timelineError } = await supabase
        .from("lead_timeline_events")
        .insert({
          lead_id: card.lead_id,
          actor: "AI_HUB",
          event_type: "STAGE_CHANGE",
          summary: `Mərhələ yeniləndi: ${STAGE_LABELS[card.current_stage] || card.current_stage} ➔ ${STAGE_LABELS[card.recommended_stage] || card.recommended_stage}`,
          metadata: {
            from_stage: card.current_stage,
            to_stage: card.recommended_stage,
            rationale: card.rationale,
            timestamp: new Date().toISOString(),
          },
        });

      if (timelineError) {
        console.warn("Timeline log warning:", timelineError.message);
      }

      setStatus("EXECUTED");
      onActionComplete?.(card.type);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg || "Mərhələ yenilənərkən xəta baş verdi.");
      setStatus("ERROR");
    }
  };

  // 2. DISPATCH_WHATSAPP Handler
  const handleOpenWhatsApp = () => {
    if (card.type !== "DISPATCH_WHATSAPP") return;
    const url = card.wa_link || buildWhatsAppUrl(card.phone_number, card.draft_text);
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
      setStatus("EXECUTED");
      onActionComplete?.(card.type);
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  // 3. SAVE_INSIGHT Handler (routed via /api/ai/copilot to avoid client RLS / schema drift)
  const handleSaveInsight = async () => {
    if (card.type !== "SAVE_INSIGHT") return;
    setStatus("EXECUTING");
    setErrorMessage(null);

    try {
      const res = await invokeCopilot({
        action: "save_insight",
        agent_id: card.agent_id,
        domain: card.domain,
        insight_text: card.insight_text,
        confidence_score: card.confidence_score,
      });

      if (!res.ok) {
        throw new Error(res.error || "Episodik yaddaşa yazılarkən xəta baş verdi.");
      }

      setStatus("EXECUTED");
      onActionComplete?.(card.type);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg || "Episodik yaddaşa yazılarkən xəta baş verdi.");
      setStatus("ERROR");
    }
  };

  // Render Based on Type
  if (card.type === "UPDATE_LEAD_STAGE") {
    const fromLabel = STAGE_LABELS[card.current_stage] || card.current_stage;
    const toLabel = STAGE_LABELS[card.recommended_stage] || card.recommended_stage;

    return (
      <div className="mt-2.5 rounded-xl border border-gold-500/30 bg-gradient-to-br from-gold-500/10 via-obsidian-950 to-obsidian-900 p-3 shadow-md">
        <div className="flex items-center justify-between gap-2 border-b border-gold-500/20 pb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-gold-300">
            <TrendingUp className="h-4 w-4 text-gold-400" />
            <span>Tövsiyə Edilən CRM Mərhələsi</span>
          </div>
          <span className="rounded bg-gold-500/20 px-1.5 py-0.5 text-[10px] font-mono text-gold-400">
            1-Klik İcra
          </span>
        </div>

        <div className="my-2.5 flex items-center justify-center gap-2 rounded-lg bg-obsidian-900/80 px-3 py-2 text-xs">
          <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300 line-through opacity-70">
            {fromLabel}
          </span>
          <ArrowRight className="h-3.5 w-3.5 text-gold-400" />
          <span className="rounded bg-emerald-950/80 border border-emerald-500/40 px-2 py-0.5 font-bold text-emerald-300">
            {toLabel}
          </span>
        </div>

        {card.rationale && (
          <p className="text-[11px] text-slate-400 italic mb-3 leading-relaxed">
            💡 {card.rationale}
          </p>
        )}

        {errorMessage && (
          <div className="mb-2 flex items-center gap-1.5 text-[11px] text-rose-400">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          {status === "EXECUTED" ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-950/60 border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>Mərhələ Yeniləndi</span>
            </div>
          ) : (
            <button
              type="button"
              disabled={status === "EXECUTING"}
              onClick={handleConfirmStageUpdate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-gold-500 to-amber-500 px-3 py-1.5 text-xs font-bold text-obsidian-950 shadow-sm transition hover:brightness-110 active:scale-95 disabled:opacity-50"
            >
              {status === "EXECUTING" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Yenilənir...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Mərhələni Təsdiq Et</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (card.type === "DISPATCH_WHATSAPP") {
    return (
      <div className="mt-2.5 rounded-xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-obsidian-950 to-obsidian-900 p-3 shadow-md">
        <div className="flex items-center justify-between gap-2 border-b border-emerald-500/20 pb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
            <MessageCircle className="h-4 w-4 text-emerald-400" />
            <span>WhatsApp Danışıq Skripti</span>
          </div>
          {card.listing_code && (
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-mono text-emerald-400">
              Kod: {card.listing_code}
            </span>
          )}
        </div>

        <div className="my-2.5 rounded-lg border border-slate-800 bg-obsidian-900/90 p-2.5">
          <p className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
            {card.draft_text}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleCopyText(card.draft_text)}
            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 transition"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-emerald-400">Kopyalandı</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Kopyala</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleOpenWhatsApp}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition active:scale-95"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>WhatsApp-da Göndər</span>
            <ExternalLink className="h-3 w-3 opacity-80" />
          </button>
        </div>
      </div>
    );
  }

  if (card.type === "SAVE_INSIGHT") {
    return (
      <div className="mt-2.5 rounded-xl border border-violet-500/30 bg-gradient-to-br from-violet-500/10 via-obsidian-950 to-obsidian-900 p-3 shadow-md">
        <div className="flex items-center justify-between gap-2 border-b border-violet-500/20 pb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-violet-300">
            <BookmarkCheck className="h-4 w-4 text-violet-400" />
            <span>Episodik Yaddaş Qeydi</span>
          </div>
          <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-mono text-violet-300">
            Domen: {card.domain} ({Math.round(card.confidence_score * 100)}%)
          </span>
        </div>

        <div className="my-2.5 rounded-lg border border-slate-800 bg-obsidian-900/90 p-2.5">
          <p className="text-xs text-slate-200 leading-relaxed italic">
            &ldquo;{card.insight_text}&rdquo;
          </p>
        </div>

        {errorMessage && (
          <div className="mb-2 flex items-center gap-1.5 text-[11px] text-rose-400">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          {status === "EXECUTED" ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-950/60 border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>Yaddaşa Əlavə Edildi</span>
            </div>
          ) : (
            <button
              type="button"
              disabled={status === "EXECUTING"}
              onClick={handleSaveInsight}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-purple-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:brightness-110 active:scale-95 disabled:opacity-50"
            >
              {status === "EXECUTING" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Yazılır...</span>
                </>
              ) : (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5" />
                  <span>Yaddaşa Saxla</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (
    card.type === "TOGGLE_SLOT_TICK" ||
    card.type === "TOGGLE_AUTO_RENDER" ||
    card.type === "TRIGGER_MISSING_RENDERS" ||
    card.type === "UPDATE_GROWTH_CONFIG" ||
    card.type === "TOGGLE_INFO_DAY_SKIP" ||
    card.type === "RUN_LIVENESS_CHECK" ||
    card.type === "SYNC_SOCIAL_METRICS" ||
    card.type === "QUEUE_LISTING_RENDER" ||
    card.type === "DISPATCH_VIDEO_TELEGRAM" ||
    card.type === "SITE_ACTION"
  ) {
    const title =
      card.label ||
      (card.type === "TOGGLE_SLOT_TICK"
        ? `${card.account_handle} — Paylaşdım kimi işarələ`
        : card.type === "TOGGLE_AUTO_RENDER"
          ? card.enabled
            ? "Avtomatik (09–10) rejimini aç"
            : "Avtomatik (09–10) rejimini söndür"
          : card.type === "TRIGGER_MISSING_RENDERS"
            ? "Çatışmayanı Düzəlt (1/hesab)"
            : card.type === "TOGGLE_INFO_DAY_SKIP"
              ? card.skip
                ? "Məlumat Gününü keç (normal elan günü)"
                : "Məlumat Gününü bərpa et"
              : card.type === "RUN_LIVENESS_CHECK"
                ? "Paylaşılan elanları indi yoxla"
                : card.type === "SYNC_SOCIAL_METRICS"
                  ? "Sosial media rəqəmlərini yenilə"
                  : card.type === "QUEUE_LISTING_RENDER"
                    ? `#${card.bina_id} üçün video hazırla`
                    : card.type === "DISPATCH_VIDEO_TELEGRAM"
                      ? `#${card.bina_id} videosunu Telegram-a göndər`
                      : card.type === "SITE_ACTION"
                        ? "Sayt əməliyyatını icra et"
                        : "Yol Xəritəsi hədəflərini yenilə");

    const detail =
      card.type === "TOGGLE_SLOT_TICK"
        ? `${card.date_baku} • ${card.account_handle}`
        : card.type === "TOGGLE_AUTO_RENDER"
          ? `auto_render_enabled = ${card.enabled ? "AÇIQ" : "BAĞLI"}`
          : card.type === "TRIGGER_MISSING_RENDERS"
            ? "Yalnız hazır videosu olmayan hesab üçün 1 video"
            : card.type === "TOGGLE_INFO_DAY_SKIP"
              ? `${card.date_baku} • ${card.skip ? "Normal elan rejimi aktiv ediləcək" : "Çərşənbə Məlumat Günü bərpa ediləcək"}`
              : card.type === "RUN_LIVENESS_CHECK"
                ? "bina.az üzərindən satış və qiymət düşməsini canlı yoxlayır"
                : card.type === "SYNC_SOCIAL_METRICS"
                  ? `Platforma: ${card.platform === "ALL" ? "Instagram + TikTok" : card.platform}`
                  : card.type === "QUEUE_LISTING_RENDER"
                    ? `Elan #${card.bina_id} • ${card.target_account || "@bakuestate.official"}`
                    : card.type === "DISPATCH_VIDEO_TELEGRAM"
                      ? `Elan #${card.bina_id} • ${card.target_account || "@bakuestate.official"}`
                      : card.type === "SITE_ACTION"
                      ? card.detail ||
                        (card.steps?.map((s) => s.op).join(" → ") || card.op || "Sistem yeniləməsi")
                      : [
                        card.weekly_video_target !== undefined
                          ? `Həftəlik: ${card.weekly_video_target}`
                          : null,
                        card.monthly_view_target !== undefined
                          ? `30G Baxış: ${card.monthly_view_target}`
                          : null,
                        card.monthly_lead_target !== undefined
                          ? `30G Müştəri: ${card.monthly_lead_target}`
                          : null,
                        typeof card.telegram_reminders_enabled === "boolean"
                          ? `Telegram: ${card.telegram_reminders_enabled ? "Açıq" : "Bağlı"}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" • ") || "Konfiqurasiya yeniləməsi";

    return (
      <div className="mt-2.5 rounded-xl border border-gold-500/35 bg-gradient-to-br from-gold-500/10 via-obsidian-950 to-obsidian-900 p-3 shadow-md">
        <div className="flex items-center justify-between gap-2 border-b border-gold-500/20 pb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-gold-300">
            <SlidersHorizontal className="h-4 w-4 text-gold-400" />
            <span>{title}</span>
          </div>
        </div>
        <p className="my-2 text-xs text-slate-300 font-mono">{detail}</p>
        {errorMessage && (
          <div className="mb-2 flex items-center gap-1.5 text-[11px] text-rose-400">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
        <div className="flex items-center justify-end">
          {status === "EXECUTED" ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-950/60 border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>İcra Edildi</span>
            </div>
          ) : (
            <button
              type="button"
              disabled={status === "EXECUTING"}
              onClick={handleExecuteRoadmapAction}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 px-3 py-1.5 text-xs font-bold text-obsidian-950 shadow-sm transition hover:bg-gold-400 disabled:opacity-50"
            >
              {status === "EXECUTING" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>İcra olunur...</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Təsdiqlə və İcra Et</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }

  return null;
}
