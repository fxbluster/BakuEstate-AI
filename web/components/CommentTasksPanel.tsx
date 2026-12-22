"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  MessageCircle,
  RefreshCw,
} from "lucide-react";
import { buildSmartCommentReply } from "@/lib/comment-reply";
import type { GrowthRoadmapPayload } from "@/lib/types";

const TT_ACK_STORAGE_KEY = "bakuestate_tt_comment_acks_v1";

interface IgPendingComment {
  id: string;
  account_handle: string;
  post_url: string | null;
  author_handle: string;
  comment_text: string;
  is_intent_lead: boolean;
  suggested_reply: string;
  created_at: string;
}

function readTtAcks(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(TT_ACK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeTtAcks(map: Record<string, number>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TT_ACK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function CommentTasksPanel({
  roadmap,
}: {
  roadmap: GrowthRoadmapPayload | null;
}) {
  const [igComments, setIgComments] = useState<IgPendingComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ttAcks, setTtAcks] = useState<Record<string, number>>({});
  const [showTtTool, setShowTtTool] = useState(false);
  const [ttDraft, setTtDraft] = useState("");
  const [ttPrice, setTtPrice] = useState("");
  const [ttDistrict, setTtDistrict] = useState("");

  useEffect(() => {
    setTtAcks(readTtAcks());
  }, []);

  const loadIgComments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/social/comments", { cache: "no-store" });
      const json = (await res.json()) as {
        ok?: boolean;
        comments?: IgPendingComment[];
      };
      if (res.ok && json.ok && Array.isArray(json.comments)) {
        setIgComments(json.comments);
      }
    } catch {
      // keep existing state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIgComments();
  }, [loadIgComments]);

  const ttPending = useMemo(() => {
    const raw = roadmap?.commented_recent_publications ?? [];
    return raw
      .filter((c) => String(c.channel || "").toUpperCase().includes("TIKTOK"))
      .map((c) => {
        const key = `${c.account_handle}:${c.channel}:${c.date_baku}:${c.time_baku}`;
        const acked = ttAcks[key] ?? 0;
        const unread = Math.max(0, c.comments - acked);
        return { ...c, key, unread };
      })
      .filter((c) => c.unread > 0);
  }, [roadmap, ttAcks]);

  const ttReply = useMemo(() => {
    if (!ttDraft.trim()) return "";
    const numericPrice = Number(ttPrice.replace(/[^\d]/g, ""));
    return buildSmartCommentReply({
      commentText: ttDraft,
      priceAzn: numericPrice > 0 ? numericPrice : null,
      district: ttDistrict.trim() || null,
    }).suggestedReply;
  }, [ttDraft, ttPrice, ttDistrict]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(
        () => setCopiedId((prev) => (prev === id ? null : prev)),
        1800
      );
    } catch {
      // ignore clipboard errors
    }
  };

  const handleMarkIgDone = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch("/api/social/comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, replied: true }),
      });
      if (res.ok) {
        setIgComments((prev) => prev.filter((c) => c.id !== id));
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkTtDone = (key: string, totalCount: number) => {
    const next = { ...ttAcks, [key]: totalCount };
    setTtAcks(next);
    writeTtAcks(next);
  };

  const totalPending = igComments.length + ttPending.length;

  return (
    <section id="comment-tasks-panel" className="exec-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4.5 w-4.5 text-amber-300" />
          <h2 className="text-sm font-semibold text-slate-100">
            Cavab Gözləyən Şərhlər
          </h2>
          {totalPending > 0 ? (
            <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-200">
              {totalPending}
            </span>
          ) : (
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
              Hamısı edilib ✓
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTtTool((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition"
          >
            <span>TikTok cavab generatoru</span>
            {showTtTool ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void loadIgComments()}
            disabled={loading}
            className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:text-white transition disabled:opacity-40"
            title="Yenilə"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {totalPending === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-obsidian-950/50 px-4 py-3 text-xs text-slate-400">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>Cavab gözləyən yeni Instagram və ya TikTok şərhi yoxdur.</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {igComments.map((c) => (
            <div
              key={c.id}
              className="rounded-xl border border-pink-400/20 bg-obsidian-950/65 p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="rounded-full bg-pink-500/20 border border-pink-400/35 px-2 py-0.5 text-[10px] font-bold text-pink-200">
                    Instagram
                  </span>
                  <span className="font-semibold text-amber-200">
                    @{c.author_handle}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {c.account_handle}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy(c.id, c.suggested_reply)}
                    className="inline-flex items-center gap-1 rounded-lg border border-gold-400/40 bg-gold-500/15 px-2.5 py-1 text-[11px] font-semibold text-gold-200 hover:bg-gold-500/25 transition"
                  >
                    {copiedId === c.id ? (
                      <>
                        <Check className="h-3 w-3" /> Kopyalandı
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Cavabı Kopyala
                      </>
                    )}
                  </button>
                  {c.post_url && (
                    <a
                      href={c.post_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12] transition"
                    >
                      Aç <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={busyId === c.id}
                    onClick={() => void handleMarkIgDone(c.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 transition disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Edildi
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-100">“{c.comment_text}”</p>
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100 leading-relaxed">
                {c.suggested_reply}
              </div>
            </div>
          ))}

          {ttPending.map((t) => (
            <div
              key={t.key}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-obsidian-950/65 px-3.5 py-2.5"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-sky-500/20 border border-sky-400/35 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                  TikTok
                </span>
                <span className="font-semibold text-slate-100">
                  {t.account_handle}
                </span>
                <span className="font-mono font-bold text-amber-300">
                  {t.unread} yeni şərh
                </span>
                <span className="text-[11px] text-slate-500">
                  {t.date_baku} {t.time_baku}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {t.post_url && (
                  <a
                    href={t.post_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 transition"
                  >
                    Videonu Aç <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => handleMarkTtDone(t.key, t.comments)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 transition"
                >
                  <CheckCircle2 className="h-3 w-3" /> Edildi
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showTtTool && (
        <div className="rounded-xl border border-white/[0.08] bg-obsidian-950/75 p-3.5 space-y-2.5">
          <div className="grid gap-2 sm:grid-cols-4">
            <textarea
              value={ttDraft}
              onChange={(e) => setTtDraft(e.target.value)}
              rows={2}
              placeholder="TikTok şərhini yapışdır (məs: 89 kv 445min?)"
              className="sm:col-span-2 w-full rounded-lg border border-white/10 bg-obsidian-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-gold-400/50 focus:outline-none"
            />
            <input
              value={ttPrice}
              onChange={(e) => setTtPrice(e.target.value)}
              placeholder="Qiymət AZN (opsional)"
              className="rounded-lg border border-white/10 bg-obsidian-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-gold-400/50 focus:outline-none"
            />
            <input
              value={ttDistrict}
              onChange={(e) => setTtDistrict(e.target.value)}
              placeholder="Ərazi (opsional)"
              className="rounded-lg border border-white/10 bg-obsidian-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-gold-400/50 focus:outline-none"
            />
          </div>
          {ttReply && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
              <p className="text-xs text-emerald-100 flex-1">{ttReply}</p>
              <button
                type="button"
                onClick={() => void handleCopy("tt-gen", ttReply)}
                className="inline-flex items-center gap-1 rounded-lg border border-gold-400/40 bg-gold-500/15 px-2.5 py-1 text-[11px] font-semibold text-gold-200 hover:bg-gold-500/25 transition shrink-0"
              >
                {copiedId === "tt-gen" ? (
                  <>
                    <Check className="h-3 w-3" /> Kopyalandı
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Kopyala
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
