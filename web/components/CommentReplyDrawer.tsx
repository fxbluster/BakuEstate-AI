"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, MessageCircle, RefreshCw, X } from "lucide-react";
import { buildSmartCommentReply } from "@/lib/comment-reply";

interface FetchedSocialComment {
  id: string;
  channel: string;
  account_handle: string;
  post_url: string | null;
  author_handle: string;
  comment_text: string;
  is_intent_lead: boolean;
  intent_category: string;
  suggested_reply: string;
  listing_title: string | null;
  price_azn: number | null;
  district: string | null;
  area_sqm: number | null;
  created_at: string;
}

export interface TikTokCommentTarget {
  account_handle: string;
  comments: number;
  date_baku: string;
  time_baku: string;
  post_url?: string | null;
}

export function CommentReplyDrawer({
  open,
  initialTab = "ig",
  tiktokTargets = [],
  onClose,
}: {
  open: boolean;
  initialTab?: "ig" | "tt";
  tiktokTargets?: TikTokCommentTarget[];
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"ig" | "tt">(initialTab);
  const [comments, setComments] = useState<FetchedSocialComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ttDraft, setTtDraft] = useState("");
  const [ttPrice, setTtPrice] = useState("");
  const [ttDistrict, setTtDistrict] = useState("");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  const loadComments = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/social/comments", { cache: "no-store" });
      const json = (await res.json()) as {
        ok?: boolean;
        comments?: FetchedSocialComment[];
      };
      if (res.ok && json.ok && Array.isArray(json.comments)) {
        setComments(json.comments);
      }
    } catch {
      // keep existing state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void loadComments();
    }
  }, [open]);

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
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-white/[0.16] bg-[#16191D]/[0.92] backdrop-blur-2xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.65)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.10] px-4 py-3">
          <div className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4 text-[#E5B968]" />
            <h3 className="text-sm font-bold text-white">
              Şərhlərə Sürətli Cavab
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {tab === "ig" && (
              <button
                type="button"
                onClick={loadComments}
                disabled={loading}
                className="rounded-lg border border-white/[0.14] bg-white/[0.06] p-1.5 text-[#AEB6BE] hover:bg-white/[0.10] hover:text-white transition"
                title="Yenilə"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/[0.14] bg-white/[0.06] p-1.5 text-[#AEB6BE] hover:bg-white/[0.10] hover:text-white transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex gap-2 border-b border-white/[0.10] px-4 py-2">
          <button
            type="button"
            onClick={() => setTab("ig")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition border ${
              tab === "ig"
                ? "bg-[#E5B968]/15 text-[#F3D999] border-[#E5B968]/35"
                : "border-transparent text-[#AEB6BE] hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            Instagram ({comments.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("tt")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition border ${
              tab === "tt"
                ? "bg-[#8CC4FF]/15 text-[#8CC4FF] border-[#8CC4FF]/35"
                : "border-transparent text-[#AEB6BE] hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            TikTok ({tiktokTargets.length})
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4 space-y-3">
          {tab === "ig" ? (
            loading && comments.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#9CA29C]">
                Şərhlər yüklənir...
              </p>
            ) : comments.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#9CA29C]">
                Hələ çəkilmiş Instagram şərhi yoxdur. <b>IG Yenilə</b> düyməsinə bas.
              </p>
            ) : (
              comments.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] transition p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#F3D999]">
                      @{c.author_handle}
                    </span>
                    <span className="text-[10px] font-mono text-[#8E969E]">
                      {c.account_handle}
                    </span>
                  </div>
                  <p className="text-xs text-[#F2F4F0] leading-relaxed">
                    “{c.comment_text}”
                  </p>
                  <div className="rounded-lg border border-emerald-400/25 bg-emerald-400/[0.08] p-2.5 text-xs text-emerald-200 leading-relaxed">
                    {c.suggested_reply}
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(c.id, c.suggested_reply)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#E5B968] px-2.5 py-1 text-[11px] font-semibold text-[#13171A] hover:brightness-110 transition"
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
                        className="inline-flex items-center gap-1 rounded-lg border border-white/[0.14] bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.10] hover:border-white/25 transition"
                      >
                        Instagram-da aç <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))
            )
          ) : (
            <div className="space-y-3">
              {tiktokTargets.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#AEB6BE]">
                    Son 7 gündə şərh gələn TikTok videoları:
                  </p>
                  {tiktokTargets.map((t, idx) => (
                    <div
                      key={`${t.account_handle}:${t.date_baku}:${t.time_baku}:${idx}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.08] transition px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-[#F2F4F0]">
                          {t.account_handle}
                        </span>
                        <span className="ml-2 text-[#F3D999] font-mono">
                          {t.comments} şərh
                        </span>
                        <span className="ml-2 text-[10px] font-mono text-[#8E969E]">
                          {t.date_baku} {t.time_baku}
                        </span>
                      </div>
                      {t.post_url && (
                        <a
                          href={t.post_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-[#8CC4FF]/15 border border-[#8CC4FF]/35 px-2 py-1 text-[11px] font-semibold text-[#8CC4FF] hover:bg-[#8CC4FF]/25 shrink-0 transition"
                        >
                          Aç <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-xl border border-white/[0.10] bg-white/[0.045] p-3 space-y-2.5">
                <p className="text-xs font-semibold text-[#F2F4F0]">
                  TikTok şərhini yapışdır → hazır cavab al:
                </p>
                <textarea
                  value={ttDraft}
                  onChange={(e) => setTtDraft(e.target.value)}
                  rows={2}
                  placeholder="Məs: Qiymeti neçəyədi? və ya 89 kv 445min?"
                  className="w-full rounded-lg border border-white/[0.12] bg-[#121519]/75 px-3 py-2 text-xs text-slate-100 placeholder:text-[#8E969E] focus:border-[#E5B968]/70 focus:outline-none focus:ring-2 focus:ring-[#E5B968]/20"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={ttPrice}
                    onChange={(e) => setTtPrice(e.target.value)}
                    placeholder="Qiymət AZN (opsional)"
                    className="rounded-lg border border-white/[0.12] bg-[#121519]/75 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-[#8E969E] focus:border-[#E5B968]/70 focus:outline-none focus:ring-2 focus:ring-[#E5B968]/20"
                  />
                  <input
                    value={ttDistrict}
                    onChange={(e) => setTtDistrict(e.target.value)}
                    placeholder="Ərazi (opsional)"
                    className="rounded-lg border border-white/[0.12] bg-[#121519]/75 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-[#8E969E] focus:border-[#E5B968]/70 focus:outline-none focus:ring-2 focus:ring-[#E5B968]/20"
                  />
                </div>
                {ttReply && (
                  <div className="space-y-2">
                    <div className="rounded-lg border border-emerald-400/25 bg-emerald-400/[0.08] p-2.5 text-xs text-emerald-200 leading-relaxed">
                      {ttReply}
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleCopy("tt-draft", ttReply)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#E5B968] px-2.5 py-1 text-[11px] font-semibold text-[#13171A] hover:brightness-110 transition"
                      >
                        {copiedId === "tt-draft" ? (
                          <>
                            <Check className="h-3 w-3" /> Kopyalandı
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Cavabı Kopyala
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
