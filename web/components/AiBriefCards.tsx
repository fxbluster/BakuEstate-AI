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
          const raw = window.localStorage.getItem(cacheKey);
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
            window.localStorage.setItem(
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
            ? "border-rose-400/35 bg-rose-500/[0.07]"
            : activeData.tasks.tone === "attention"
              ? "border-[#E5B968]/35 bg-[#E5B968]/[0.07]"
              : "",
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
            ? "border-rose-400/35 bg-rose-500/[0.07]"
            : activeData.videos.tone === "attention"
              ? "border-[#E5B968]/35 bg-[#E5B968]/[0.07]"
              : "",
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
            ? "border-rose-400/35 bg-rose-500/[0.07]"
            : activeData.accounts.tone === "attention"
              ? "border-[#E5B968]/35 bg-[#E5B968]/[0.07]"
              : "",
        badgeText: null,
      },
    ],
    [scope, activeData]
  );

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[#F3D999]" />
          <h2 className="text-[15.5px] font-bold text-white">
            {sectionTitle}
          </h2>
          {state.loading && (
            <span className="text-[11.5px] text-[#AEB6BE]">
              Analiz edilir...
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void fetchBrief(true)}
          disabled={state.loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-[#D2D7DC] hover:border-white/25 hover:bg-white/[0.09] hover:text-white active:scale-[0.97] transition-[border-color,background-color,color,transform] duration-150 ease-out disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${state.loading ? "animate-spin" : ""}`}
          />
          <span>Yenilə</span>
        </button>
      </div>

      <div className="exec-card overflow-hidden grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
        {cards.map((card, idx) => {
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => handleOpenCard(card.key)}
              className={`group flex flex-col justify-between text-left p-5 transition-colors hover:bg-white/[0.04] cursor-pointer ${card.accent}`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold tracking-wider text-[#E5B968]">
                    0{idx + 1} · {card.title}
                  </span>
                  {card.badgeText && (
                    <span className="shrink-0 rounded-full border border-[#E5B968]/30 bg-[#E5B968]/15 px-2 py-0.5 text-[10px] font-semibold text-[#F3D999]">
                      {card.badgeText}
                    </span>
                  )}
                </div>

                {state.loading && !state.data ? (
                  <p className="text-[13px] text-[#9CA29C]">Analiz hazırlanır...</p>
                ) : (
                  <>
                    <p className="text-[14px] font-semibold leading-snug text-[#F3F5F7]">
                      {card.data.headline}
                    </p>
                    <p className="text-[12.5px] leading-relaxed text-[#AEB6BE]">
                      {card.data.detail}
                    </p>
                  </>
                )}
              </div>

              <div className="mt-4 pt-2.5 flex items-center justify-end">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F3D999] group-hover:text-white transition-colors duration-150">
                  <span>{card.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
