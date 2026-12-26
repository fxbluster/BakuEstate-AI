"use client";

import { useEffect, useState, useCallback } from "react";
import {
  Sparkles,
  ShieldAlert,
  MessageCircle,
  Copy,
  Check,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  Clock,
  Radio,
  Zap,
  RefreshCw,
  Bot,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { CockpitCard } from "@/lib/types";
import { formatRelativeAz } from "@/lib/format";
import { invokeCopilot, StrategistCockpitResult } from "@/lib/ai-client";
import { useCopilot } from "@/lib/copilot-context";

interface RawTopCard {
  lead_id?: string | null;
  listing_id?: string | null;
  channel?: string | null;
  priority?: string | null;
  headline?: string | null;
  draft_text?: string | null;
  reason?: string | null;
  sentinel_warning?: string | null;
  status?: string | null;
  target_uri?: string | null;
  strategic_rationale?: string | null;
}

function normalizeCockpitCard(c: CockpitCard): CockpitCard {
  return {
    ...c,
    priority: String(c.priority ?? "NORMAL").toUpperCase(),
    status: String(c.status ?? "PENDING").toUpperCase(),
  };
}

export function CockpitCardHUD({
  hideWhenEmpty = true,
  agencyId,
}: {
  hideWhenEmpty?: boolean;
  agencyId?: string | null;
}) {
  const [cards, setCards] = useState<CockpitCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { openAgentHub } = useCopilot();

  // Fetch PENDING cards from DB (clean uppercase status/priority contract)
  const fetchCards = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("cockpit_cards")
        .select("*")
        .eq("status", "PENDING")
        .order("created_at", { ascending: false })
        .limit(20);

      if (error) {
        console.debug("Cockpit cards fetch notice:", error.message);
      } else if (Array.isArray(data)) {
        setCards((data as CockpitCard[]).map(normalizeCockpitCard));
      }
    } catch (err) {
      console.debug("Cockpit cards exception:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Explicit user-triggered AI elevation to /api/ai/copilot ('strategist_cockpit') — zero auto localStorage triggers
  const runStrategistElevation = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const res = await invokeCopilot<StrategistCockpitResult>({
        action: "strategist_cockpit",
        limit: 10,
      });

      if (res?.ok && res.data?.top_cards && Array.isArray(res.data.top_cards)) {
        const supabase = createClient();
        const cardsToInsert = res.data.top_cards.map((c: RawTopCard) => ({
          ...(agencyId ? { agency_id: agencyId } : {}),
          lead_id: c.lead_id || null,
          listing_id: c.listing_id || null,
          channel: c.channel || "CRM",
          priority: String(c.priority || "HIGH").toUpperCase(),
          headline: c.headline || "Günün Fürsət Kartı",
          draft_text: c.draft_text || null,
          reason: c.reason || c.strategic_rationale || "Strategist AI tərəfindən seçildi",
          sentinel_warning: c.sentinel_warning || null,
          status: "PENDING",
          target_uri: c.target_uri || null,
          strategic_rationale: c.strategic_rationale || c.reason || null,
        }));

        if (cardsToInsert.length > 0) {
          const { data: inserted, error: insertErr } = await supabase
            .from("cockpit_cards")
            .insert(cardsToInsert)
            .select();

          if (!insertErr && inserted) {
            const normalizedInserted = (inserted as CockpitCard[]).map(normalizeCockpitCard);
            setCards((prev) => {
              const newIds = new Set(normalizedInserted.map((item) => item.id));
              const existingFiltered = prev.filter((item) => !newIds.has(item.id));
              return [...normalizedInserted, ...existingFiltered];
            });
          }
        }
      }
    } catch (err) {
      console.warn("Strategist cockpit elevation notice:", err);
    } finally {
      setIsRefreshing(false);
    }
  }, [agencyId]);

  useEffect(() => {
    fetchCards();

    // Subscribe to Realtime updates on cockpit_cards with 500ms trailing debounce
    let debounceTimer: NodeJS.Timeout | null = null;
    try {
      const supabase = createClient();
      const changeFilter = agencyId
        ? { event: "*" as const, schema: "public", table: "cockpit_cards", filter: `agency_id=eq.${agencyId}` }
        : { event: "*" as const, schema: "public", table: "cockpit_cards" };
      const channel = supabase
        .channel("cockpit_cards_realtime_hud")
        .on("postgres_changes", changeFilter, () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            fetchCards();
          }, 500);
        })
        .subscribe();

      return () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        supabase.removeChannel(channel);
      };
    } catch (e) {
      console.debug("Realtime subscription fallback:", e);
    }
  }, [fetchCards, agencyId]);

  async function handleMarkStatus(
    cardId: string,
    nextStatus: "EXECUTED" | "DISMISSED" | "SNOOZED"
  ) {
    setProcessingId(cardId);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("cockpit_cards")
        .update({ status: nextStatus })
        .eq("id", cardId);

      if (error) {
        console.error("Cockpit update error:", error);
        return;
      }

      setCards((prev) => prev.filter((c) => c.id !== cardId));
    } catch (err) {
      console.error("Failed to update card status:", err);
    } finally {
      setProcessingId(null);
    }
  }

  async function copyToClipboard(text: string, cardId: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(cardId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  }

  // Priority badge helper (safe against any non-string value)
  function renderPriorityBadge(priority: unknown) {
    const p = String(priority ?? "NORMAL").toUpperCase();
    if (p === "URGENT" || p === "HIGH") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-200">
          <Flame className="h-3 w-3 text-rose-300 animate-pulse" />
          <span>{p}</span>
        </span>
      );
    }
    if (p === "LOW") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-[#C2C7C1]">
          <span>AŞAĞI</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#E5B968]/40 bg-[#E5B968]/15 px-2 py-0.5 text-[10px] font-bold text-[#F3D999]">
        <Zap className="h-3 w-3 text-[#E5B968]" />
        <span>VACİB</span>
      </span>
    );
  }

  if (hideWhenEmpty && cards.length === 0) {
    return null;
  }

  return (
    <div className="exec-card-gold mb-5 overflow-hidden transition-all">
      {/* Top HUD Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.10] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5B968]/40 bg-[#E5B968]/15 text-[#F3D999]">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold tracking-wider uppercase text-[#F3D999]">
                AI Cockpit HUD
              </span>
              <span className="flex items-center gap-1 text-[11px] text-emerald-300 font-medium">
                <Radio className="h-3 w-3" />
                <span>Canlı Nəzarət</span>
              </span>
            </div>
            <p className="text-[11px] text-[#AEB6BE]">
              Sentinel &amp; Strategist Avtonom Satış Dəstəsi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Manual Refresh Button */}
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => runStrategistElevation()}
            className="exec-btn-secondary py-1 px-2.5 text-xs disabled:opacity-50"
            title="AI Cockpit Kartlarını Yenidən Qiymətləndir"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-[#E5B968] ${isRefreshing ? "animate-spin" : ""}`}
            />
            <span className="hidden sm:inline">
              {isRefreshing ? "Yenilənir..." : "Yenilə"}
            </span>
          </button>

          {cards.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5B968]/40 bg-[#E5B968]/15 px-2.5 py-1 text-xs font-bold text-[#F3D999] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[#E5B968]" />
              <span>{cards.length} Gözləyən Tapşırıq</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/[0.12] px-2.5 py-1 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3 w-3 text-emerald-400" />
              <span>Bütün kartlar icra olunub</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="rounded-lg border border-white/[0.12] bg-white/[0.05] p-1.5 text-[#AEB6BE] hover:text-white hover:border-white/25 transition"
            title={isCollapsed ? "Genişləndir" : "Yığcamlaşdır"}
            aria-label="Toggle Cockpit HUD"
          >
            {isCollapsed ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronUp className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Main HUD Body */}
      {!isCollapsed && (
        <div className="p-4 sm:p-5">
          {loading && cards.length === 0 ? (
            <div className="flex items-center justify-center py-6 text-xs text-[#8E969E]">
              <span>Cockpit kartları yüklənir...</span>
            </div>
          ) : cards.length === 0 ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.045] px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-400/[0.12] text-emerald-300 border border-emerald-400/25">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-white">
                    Gözləyən təxirəsalınmaz Cockpit kartı yoxdur
                  </p>
                  <p className="text-[11px] text-[#AEB6BE]">
                    Sentinel ünvan sızması qalxanı və 50–100 ₼ komissiya müdafiəsi 24/7 rejimdə aktivdir.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openAgentHub("mudir")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 hover:bg-[#E5B968]/25 px-3 py-1.5 text-xs font-bold text-[#F3D999] transition"
                >
                  <Zap className="h-3.5 w-3.5 text-[#F3D999] fill-[#F3D999]" />
                  <span>⚡ AI Qərargahını Aç</span>
                </button>
                <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-1 font-mono text-[10px] text-[#AEB6BE]">
                  0 PENDING
                </span>
              </div>
            </div>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {cards.map((card) => {
                const isProcessing = processingId === card.id;
                const isCopied = copiedId === card.id;
                const waUrl =
                  card.target_uri &&
                  (card.target_uri.startsWith("http") ||
                    card.target_uri.startsWith("wa.me"))
                    ? card.target_uri
                    : card.draft_text
                      ? `https://wa.me/?text=${encodeURIComponent(card.draft_text)}`
                      : null;

                return (
                  <div
                    key={card.id}
                    className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.045] p-3.5 transition hover:border-[#E5B968]/35 hover:bg-white/[0.07]"
                  >
                    <div className="space-y-2.5">
                      {/* Priority, Channel & Time */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {renderPriorityBadge(card.priority)}
                          <span className="rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#D2D7DC]">
                            {card.channel || "CRM"}
                          </span>
                        </div>
                        <span className="flex items-center gap-1 text-[10px] text-[#9CA29C]">
                          <Clock className="h-2.5 w-2.5" />
                          <span>{formatRelativeAz(card.created_at)}</span>
                        </span>
                      </div>

                      {/* Headline */}
                      <h4 className="text-xs font-bold text-[#F3F5F7] line-clamp-2">
                        {card.headline}
                      </h4>

                      {/* Sentinel Warning Banner */}
                      {card.sentinel_warning && (
                        <div className="flex items-start gap-2 rounded-lg border border-rose-400/35 bg-rose-500/[0.10] p-2 text-[11px] text-rose-200">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" />
                          <div>
                            <span className="font-bold text-rose-300">
                              SENTINEL MÜDAFİƏSİ:{" "}
                            </span>
                            <span>{card.sentinel_warning}</span>
                          </div>
                        </div>
                      )}

                      {/* Rationale / Reason */}
                      {(card.reason || card.strategic_rationale) && (
                        <p className="text-[11px] text-[#AEB6BE] italic">
                          {card.reason || card.strategic_rationale}
                        </p>
                      )}

                      {/* Baku-Dialect WhatsApp Draft Text */}
                      {card.draft_text && (
                        <div className="rounded-lg border border-white/10 bg-[#0C1014]/60 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] font-semibold text-[#F3D999]">
                            <span>Scribe WhatsApp Qaralaması:</span>
                            <button
                              type="button"
                              onClick={() =>
                                copyToClipboard(card.draft_text!, card.id)
                              }
                              className="inline-flex items-center gap-1 rounded border border-[#E5B968]/30 bg-[#E5B968]/10 px-1.5 py-0.5 text-[#F3D999] hover:bg-[#E5B968]/20 transition"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-2.5 w-2.5 text-emerald-400" />
                                  <span>Kopyalandı!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-2.5 w-2.5" />
                                  <span>Kopyala</span>
                                </>
                              )}
                            </button>
                          </div>
                          <p className="text-xs text-[#E8ECE5] font-sans whitespace-pre-wrap leading-relaxed line-clamp-4">
                            {card.draft_text}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Action Buttons Row */}
                    <div className="mt-3.5 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 border border-emerald-500/40 px-2 py-1 text-[11px] font-semibold text-white shadow-sm transition"
                          >
                            <MessageCircle className="h-3 w-3" />
                            <span>WhatsApp</span>
                            <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const persona = card.listing_id && !card.lead_id ? "mudir" : "musteri_psixologiyasi";
                            openAgentHub(persona, {
                              leadId: card.lead_id || undefined,
                              listingId: card.listing_id || undefined,
                              initialPrompt: card.draft_text || card.headline || undefined,
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5B968]/30 bg-[#E5B968]/10 hover:bg-[#E5B968]/20 px-2 py-1 text-[11px] font-semibold text-[#F3D999] transition"
                          title="Bu kartı AI Qərargahında Aç"
                        >
                          <Bot className="h-3 w-3 text-[#E5B968]" />
                          <span>Copilot</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => handleMarkStatus(card.id, "EXECUTED")}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#E5B968] hover:brightness-110 px-2.5 py-1 text-[11px] font-bold text-[#13171A] shadow-sm transition disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>İcra Et</span>
                        </button>

                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => handleMarkStatus(card.id, "DISMISSED")}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] hover:bg-rose-500/15 hover:border-rose-400/40 hover:text-rose-200 px-2 py-1 text-[11px] font-medium text-[#AEB6BE] transition disabled:opacity-50"
                        >
                          <XCircle className="h-3 w-3" />
                          <span>Ləğv</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
