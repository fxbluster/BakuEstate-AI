"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Bot, RefreshCw, TrendingUp, Video } from "lucide-react";
import { useOptionalCopilot } from "@/lib/copilot-context";

export interface BriefCardData {
  headline: string;
  detail: string;
  tone: "normal" | "attention" | "urgent";
}

export interface TripleBriefData {
  tasks: BriefCardData;
  videos: BriefCardData;
  accounts: BriefCardData;
}

interface AiBriefCardsProps {
  scope: "daily" | "weekly";
  sectionTitle: string;
  requestPayload: Record<string, unknown>;
  snapshotKey: string;
  fallback: TripleBriefData;
}

export function AiBriefCards({
  scope,
  sectionTitle,
  requestPayload,
  snapshotKey,
  fallback,
}: AiBriefCardsProps) {
  const copilot = useOptionalCopilot();
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;
  const payloadRef = useRef(requestPayload);
  payloadRef.current = requestPayload;

  const [state, setState] = useState<{
    loading: boolean;
    data: TripleBriefData | null;
  }>({
    loading: true,
    data: null,
  });

  const fetchBrief = useCallback(
    async (force = false) => {
      const cacheKey = `bakuestate_ai_brief_${scope}_v3`;
      if (!force && typeof window !== "undefined") {
        try {
          const raw = window.sessionStorage.getItem(cacheKey);
          if (raw) {
            const cached = JSON.parse(raw) as {
              key?: string;
              data?: TripleBriefData;
            };
            if (cached.key === snapshotKey && cached.data?.tasks && cached.data?.videos && cached.data?.accounts) {
              setState({ loading: false, data: cached.data });
              return;
            }
          }
        } catch {
          // ignore cache parse errors
        }
      }

      setState((prev) => ({ ...prev, loading: true }));

      const nowBaku = new Date(Date.now() + 4 * 60 * 60 * 1000);
      const bakuTimeStr = `${String(nowBaku.getUTCHours()).padStart(2, "0")}:${String(
        nowBaku.getUTCMinutes()
      ).padStart(2, "0")}`;

      try {
        const res = await fetch("/api/ai/daily-brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope,
            bakuTimeStr,
            ...payloadRef.current,
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          data?: TripleBriefData;
        };
        if (!res.ok || !json.ok || !json.data) {
          throw new Error("AI brief unavailable");
        }
        setState({ loading: false, data: json.data });
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem(
              cacheKey,
              JSON.stringify({ key: snapshotKey, data: json.data })
            );
          } catch {
            // ignore quota errors
          }
        }
      } catch {
        setState({ loading: false, data: fallbackRef.current });
      }
    },
    [scope, snapshotKey]
  );

  const lastSnapshotRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastSnapshotRef.current === snapshotKey) return;
    lastSnapshotRef.current = snapshotKey;
    void fetchBrief(false);
  }, [snapshotKey, fetchBrief]);

  const activeData = useMemo(
    () => state.data ?? fallback,
    [state.data, fallback]
  );

  const lastSentRef = useRef<string>("");
  const handleOpenCard = useCallback(
    (cardKey: "tasks" | "videos" | "accounts") => {
      const card = activeData[cardKey];
      const sig = `${scope}|${cardKey}|${card.headline}|${card.detail}`;
      if (lastSentRef.current === sig) {
        copilot?.openAgentHub("analitika");
        return;
      }
      lastSentRef.current = sig;
      const scopeLabel = scope === "weekly" ? "həftəlik" : "bugünkü";
      const topicLabel =
        cardKey === "videos"
          ? `${scopeLabel} videoların gedişatını`
          : cardKey === "accounts"
            ? `${scopeLabel} hesabların vəziyyətini`
            : `${scopeLabel} tapşırıqları`;
      copilot?.openAgentHub("analitika", {
        initialPrompt: `Bu qeydin əsasında ${topicLabel} müzakirə edək: "${card.headline} ${card.detail}". Nə tövsiyə edirsən?`,
        autoSend: true,
        freshThread: false,
      });
    },
    [activeData, scope, copilot]
  );

  const cards = useMemo(
    () => [
      {
        key: "tasks" as const,
        title: scope === "weekly" ? "Həftəlik Xülasə & Tövsiyə" : "Xülasə & Tövsiyə",
        cta: "Qərargahda Danış",
        icon: Bot,
        data: activeData.tasks,
        accent:
          activeData.tasks.tone === "urgent"
            ? "border-rose-500/40 from-obsidian-900 via-obsidian-900 to-rose-500/10"
            : activeData.tasks.tone === "attention"
              ? "border-amber-500/40 from-obsidian-900 via-obsidian-900 to-amber-500/10"
              : "border-sky-500/35 from-obsidian-900 via-obsidian-900 to-sky-500/10",
        badgeText:
          activeData.tasks.tone === "urgent"
            ? "Təcili"
            : activeData.tasks.tone === "attention"
              ? "Diqqət"
              : null,
      },
      {
        key: "videos" as const,
        title:
          scope === "weekly"
            ? "Həftəlik Videoların Gedişatı"
            : "Videoların Bugünkü Gedişatı",
        cta: "Videoları Müzakirə Et",
        icon: Video,
        data: activeData.videos,
        accent:
          activeData.videos.tone === "urgent"
            ? "border-rose-500/40 from-obsidian-900 via-obsidian-900 to-rose-500/10"
            : activeData.videos.tone === "attention"
              ? "border-amber-500/40 from-obsidian-900 via-obsidian-900 to-amber-500/10"
              : "border-emerald-500/35 from-obsidian-900 via-obsidian-900 to-emerald-500/10",
        badgeText:
          activeData.videos.tone === "urgent"
            ? "Zəif"
            : activeData.videos.tone === "attention"
              ? "İzlə"
              : null,
      },
      {
        key: "accounts" as const,
        title:
          scope === "weekly"
            ? "Həftəlik Hesabların Vəziyyəti"
            : "Hesabların Bugünkü Nəticəsi",
        cta: "Strategiyaya Bax",
        icon: TrendingUp,
        data: activeData.accounts,
        accent:
          activeData.accounts.tone === "urgent"
            ? "border-rose-500/40 from-obsidian-900 via-obsidian-900 to-rose-500/10"
            : activeData.accounts.tone === "attention"
              ? "border-amber-500/40 from-obsidian-900 via-obsidian-900 to-amber-500/10"
              : "border-gold-500/35 from-obsidian-900 via-obsidian-900 to-gold-500/10",
        badgeText: null,
      },
    ],
    [scope, activeData]
  );

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-sky-300" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            {sectionTitle}
          </h2>
          {state.loading && (
            <span className="text-[11px] text-sky-300 animate-pulse">
              AI analiz edir...
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void fetchBrief(true)}
          disabled={state.loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white transition disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${state.loading ? "animate-spin" : ""}`}
          />
          <span>Yenilə</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {cards.map((card) => {
          const IconComp = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => handleOpenCard(card.key)}
              className={`flex flex-col justify-between text-left exec-card bg-gradient-to-br p-5 transition hover:brightness-110 cursor-pointer ${card.accent}`}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconComp className="h-4 w-4 text-gold-300" />
                    <span className="text-sm font-bold text-slate-100">
                      {card.title}
                    </span>
                  </div>
                  {card.badgeText && (
                    <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                      {card.badgeText}
                    </span>
                  )}
                </div>

                {state.loading && !state.data ? (
                  <p className="text-sm text-slate-400">Analiz hazırlanır...</p>
                ) : (
                  <>
                    <p className="text-sm font-medium leading-snug text-slate-100">
                      {card.data.headline}
                    </p>
                    <p className="text-[13px] leading-relaxed text-slate-300">
                      {card.data.detail}
                    </p>
                  </>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-slate-800/70 flex items-center justify-end">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold-300">
                  <span>{card.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
