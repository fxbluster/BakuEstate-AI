"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  ImagePlus,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { buildSmartCommentReply } from "@/lib/comment-reply";
import type { GrowthRoadmapPayload } from "@/lib/types";

const TT_ACK_STORAGE_KEY = "bakuestate_tt_comment_acks_v1";
const TT_OWN_STORAGE_KEY = "bakuestate_tt_own_replies_v1";

function readTtNumMap(storageKey: string): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeTtNumMap(storageKey: string, map: Record<string, number>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

function resolveBraveProfile(accountHandle: string | null | undefined): string {
  const h = String(accountHandle || "").toLowerCase();
  if (h.includes("serfeli")) return "Profile 3";
  if (h.includes("premium")) return "Profile 4";
  return "Default";
}

function buildBraveOpenHref(
  accountHandle: string | null | undefined,
  url: string
): string {
  const profileDir = resolveBraveProfile(accountHandle);
  return `bakuestate-open://open?profile=${encodeURIComponent(profileDir)}&url=${encodeURIComponent(url)}`;
}

interface IgCommentRow {
  id: string;
  publication_id: string;
  channel?: string;
  account_handle: string;
  post_url: string | null;
  author_handle: string;
  comment_text: string;
  is_intent_lead: boolean;
  suggested_reply: string;
  replied_at: string | null;
  listing_title: string | null;
  price_azn: number | null;
  district: string | null;
  area_sqm: number | null;
  created_at: string;
}

interface IgCommentGroup {
  groupKey: string;
  ids: string[];
  publication_id: string;
  channel?: string;
  account_handle: string;
  post_url: string | null;
  author_handle: string;
  texts: string[];
  pending_texts: string[];
  items: Array<{ text: string; is_replied: boolean }>;
  suggested_reply: string;
  is_replied: boolean;
  listing_title: string | null;
  latest_at: string;
}

function extractTikTokVideoIdFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = String(url).match(/\/video\/(\d+)/);
  return m ? m[1] : null;
}

function readTtAcks(): Record<string, number> {
  return readTtNumMap(TT_ACK_STORAGE_KEY);
}

function writeTtAcks(map: Record<string, number>) {
  writeTtNumMap(TT_ACK_STORAGE_KEY, map);
}

function groupIgComments(rows: IgCommentRow[]): IgCommentGroup[] {
  const map = new Map<string, IgCommentRow[]>();
  for (const r of rows) {
    const key = `${r.publication_id}:${r.author_handle.toLowerCase()}`;
    const list = map.get(key) ?? [];
    list.push(r);
    map.set(key, list);
  }

  const groups: IgCommentGroup[] = [];
  for (const [groupKey, list] of map.entries()) {
    const sorted = [...list].sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    );
    const first = sorted[0];
    const latest = sorted[sorted.length - 1];
    const items = sorted.map((x) => ({
      text: x.comment_text,
      is_replied: Boolean(x.replied_at),
    }));
    const pendingTexts = items.filter((i) => !i.is_replied).map((i) => i.text);
    const combinedText = sorted.map((x) => x.comment_text).join(" | ");
    const smart = buildSmartCommentReply({
      commentText: pendingTexts.join(" | ") || combinedText,
      listingTitle: first.listing_title,
      priceAzn: first.price_azn,
      district: first.district,
      areaSqm: first.area_sqm,
    });
    const allReplied = sorted.every((x) => Boolean(x.replied_at));
    groups.push({
      groupKey,
      ids: sorted.map((x) => x.id),
      publication_id: first.publication_id,
      channel: first.channel,
      account_handle: first.account_handle,
      post_url: first.post_url,
      author_handle: first.author_handle,
      texts: sorted.map((x) => x.comment_text),
      pending_texts: pendingTexts,
      items,
      suggested_reply: smart.suggestedReply,
      is_replied: allReplied,
      listing_title: first.listing_title,
      latest_at: latest.created_at,
    });
  }

  return groups.sort((a, b) => b.latest_at.localeCompare(a.latest_at));
}

export function CommentTasksPanel({
  roadmap,
}: {
  roadmap: GrowthRoadmapPayload | null;
}) {
  const [igRows, setIgRows] = useState<IgCommentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ttAcks, setTtAcks] = useState<Record<string, number>>({});
  const [ttOwnReplies, setTtOwnReplies] = useState<Record<string, number>>({});
  const [ttCopiedReplyIds, setTtCopiedReplyIds] = useState<Record<string, string[]>>({});
  const [ttDrafts, setTtDrafts] = useState<Record<string, string>>({});
  const [aiReplies, setAiReplies] = useState<Record<string, string>>({});
  const [threadHistories, setThreadHistories] = useState<
    Record<string, Array<{ role: "user" | "admin"; text: string }>>
  >({});
  const [aiBusyKey, setAiBusyKey] = useState<string | null>(null);
  const [aiErrors, setAiErrors] = useState<Record<string, string>>({});
  const [ssThreads, setSsThreads] = useState<
    Record<
      string,
      Array<{
        author: string;
        latest_comment: string;
        context_summary: string;
        needs_reply: boolean;
        is_follow_up: boolean;
        action_hint?: "reply" | "like_only" | "done";
        reply: string;
      }>
    >
  >({});
  const [ssBusyKey, setSsBusyKey] = useState<string | null>(null);
  const [showReplied, setShowReplied] = useState(false);
  const [inboxTab, setInboxTab] = useState<"pending" | "replied">("pending");

  useEffect(() => {
    const localAcks = readTtAcks();
    const localOwn = readTtNumMap(TT_OWN_STORAGE_KEY);
    const serverAcks = roadmap?.tt_comment_acks ?? {};
    const mergedAcks: Record<string, number> = { ...localAcks };
    const mergedOwn: Record<string, number> = { ...localOwn };
    const serverThreads: typeof ssThreads = {};
    for (const [k, v] of Object.entries(serverAcks)) {
      if (v && typeof v.acked_total === "number") {
        // Server Supabase is the single source of truth for ack counts
        mergedAcks[k] = v.acked_total;
      }
      if (v && typeof v.own_replies === "number") {
        mergedOwn[k] = v.own_replies;
      }
      if (v && Array.isArray(v.threads) && v.threads.length > 0) {
        serverThreads[k] = v.threads.map((th) => ({
          author: th.author,
          latest_comment: th.latest_comment,
          context_summary: th.context_summary ?? "",
          needs_reply: false,
          is_follow_up: false,
          action_hint: th.action_hint,
          reply: th.reply ?? "",
        }));
      }
    }
    setTtAcks(mergedAcks);
    writeTtAcks(mergedAcks);
    setTtOwnReplies(mergedOwn);
    writeTtNumMap(TT_OWN_STORAGE_KEY, mergedOwn);
    if (Object.keys(serverThreads).length > 0) {
      setSsThreads((prev) => ({ ...serverThreads, ...prev }));
    }
  }, [roadmap?.tt_comment_acks]);

  const loadIgComments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/social/comments?include_replied=1", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        comments?: IgCommentRow[];
      };
      if (res.ok && json.ok && Array.isArray(json.comments)) {
        setIgRows(json.comments);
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

  const igGroups = useMemo(() => groupIgComments(igRows), [igRows]);
  const igPending = useMemo(
    () => igGroups.filter((g) => !g.is_replied),
    [igGroups]
  );
  const igReplied = useMemo(
    () => igGroups.filter((g) => g.is_replied),
    [igGroups]
  );

  const ttAll = useMemo(() => {
    const raw = roadmap?.commented_recent_publications ?? [];
    return raw
      .filter((c) => String(c.channel || "").toUpperCase().includes("TIKTOK"))
      .map((c) => {
        const key = `${c.account_handle}:${c.channel}:${c.date_baku}:${c.time_baku}`;
        const acked = ttAcks[key] ?? 0;
        const ownCount = ttOwnReplies[key] ?? 0;
        const unread = Math.max(0, c.comments - acked);
        const viewerComments = Math.max(0, c.comments - ownCount);
        return { ...c, key, ownCount, viewerComments, unread, isReplied: unread === 0 };
      });
  }, [roadmap, ttAcks, ttOwnReplies]);

  const syncedTikTokVideoIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of igRows) {
      if (!String(row.channel || "").toUpperCase().includes("TIKTOK")) continue;
      const vid = extractTikTokVideoIdFromUrl(row.post_url);
      if (vid) ids.add(vid);
    }
    return ids;
  }, [igRows]);

  const ttPending = useMemo(
    () =>
      ttAll.filter((t) => {
        if (t.isReplied) return false;
        const vid = extractTikTokVideoIdFromUrl(t.post_url);
        if (vid && syncedTikTokVideoIds.has(vid)) return false;
        return true;
      }),
    [ttAll, syncedTikTokVideoIds]
  );
  const ttReplied = useMemo(
    () =>
      ttAll.filter(
        (t) => t.isReplied && !roadmap?.tt_comment_acks?.[t.key]?.hidden
      ),
    [ttAll, roadmap?.tt_comment_acks]
  );

  const handleCopy = async (id: string, text: string, trackTtKey?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      if (trackTtKey) {
        setTtCopiedReplyIds((prev) => {
          const list = prev[trackTtKey] ?? [];
          if (list.includes(id)) return prev;
          return { ...prev, [trackTtKey]: [...list, id] };
        });
      }
      window.setTimeout(
        () => setCopiedId((prev) => (prev === id ? null : prev)),
        1800
      );
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSetIgReplied = async (group: IgCommentGroup, replied: boolean) => {
    setBusyKey(group.groupKey);
    try {
      const res = await fetch("/api/social/comments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: group.ids, replied }),
      });
      if (res.ok) {
        const idSet = new Set(group.ids);
        const nowIso = replied ? new Date().toISOString() : null;
        setIgRows((prev) =>
          prev.map((row) =>
            idSet.has(row.id) ? { ...row, replied_at: nowIso } : row
          )
        );
      }
    } finally {
      setBusyKey(null);
    }
  };

  const persistTtAck = (
    key: string,
    ackedTotal: number,
    ownReplies: number,
    threads?: Array<{
      author: string;
      latest_comment: string;
      context_summary?: string;
      action_hint?: "reply" | "like_only" | "done";
      reply?: string;
    }>
  ) => {
    void fetch("/api/social/comments/tt-ack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key,
        acked_total: ackedTotal,
        own_replies: ownReplies,
        ...(threads ? { threads } : {}),
      }),
    }).catch(() => {});
  };

  const handleSetTtReplied = (key: string, currentTotal: number, reset = false) => {
    if (reset) {
      const next = { ...ttAcks, [key]: 0 };
      setTtAcks(next);
      writeTtAcks(next);
      setTtCopiedReplyIds((prev) => ({ ...prev, [key]: [] }));
      persistTtAck(key, 0, ttOwnReplies[key] ?? 0);
      return;
    }
    const pendingCopied = (ttCopiedReplyIds[key] ?? []).length;
    const nextAckTotal = Math.max(ttAcks[key] ?? 0, currentTotal);
    const nextAcks = { ...ttAcks, [key]: nextAckTotal };
    setTtAcks(nextAcks);
    writeTtAcks(nextAcks);

    const nextOwnCount = (ttOwnReplies[key] ?? 0) + pendingCopied;
    if (pendingCopied > 0) {
      const nextOwn = {
        ...ttOwnReplies,
        [key]: nextOwnCount,
      };
      setTtOwnReplies(nextOwn);
      writeTtNumMap(TT_OWN_STORAGE_KEY, nextOwn);
      setTtCopiedReplyIds((prev) => ({ ...prev, [key]: [] }));
    }
    persistTtAck(key, nextAckTotal, nextOwnCount, ssThreads[key]);
  };

  const handleReadScreenshot = async (params: {
    key: string;
    file: File;
    accountHandle: string;
    listingTitle?: string | null;
    district?: string | null;
    priceAzn?: number | null;
    areaSqm?: number | null;
    isInfoVideo?: boolean;
  }) => {
    setSsBusyKey(params.key);
    setAiErrors((prev) => ({ ...prev, [params.key]: "" }));
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Şəkil oxuna bilmədi."));
        reader.readAsDataURL(params.file);
      });
      const existingForKey = ssThreads[params.key] ?? [];
      const normKey = (a: string, c: string) =>
        `${a.toLowerCase().trim()}::${c.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
      const res = await fetch("/api/social/comments/reply-from-screenshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: params.file.type || "image/png",
          accountHandle: params.accountHandle,
          listingTitle: params.listingTitle ?? null,
          district: params.district ?? null,
          priceAzn: params.priceAzn ?? null,
          areaSqm: params.areaSqm ?? null,
          isInfoVideo: Boolean(params.isInfoVideo),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        total_visible_comments?: number | null;
        own_reply_count?: number;
        threads?: Array<{
          author: string;
          latest_comment: string;
          context_summary: string;
          needs_reply: boolean;
          is_follow_up: boolean;
          action_hint?: "reply" | "like_only" | "done";
          reply: string;
        }>;
        error?: string;
      };
      if (res.ok && json.ok && Array.isArray(json.threads)) {
        // Merge incoming screenshot threads into existing saved threads so nothing disappears
        const mergedMap = new Map(
          existingForKey.map((t) => [normKey(t.author, t.latest_comment), t])
        );
        for (const th of json.threads) {
          const nk = normKey(th.author, th.latest_comment);
          const prev = mergedMap.get(nk);
          if (prev) {
            mergedMap.set(nk, {
              ...prev,
              needs_reply: th.needs_reply,
              action_hint: th.action_hint ?? prev.action_hint,
              reply: th.reply || prev.reply,
              context_summary: th.context_summary || prev.context_summary,
              is_follow_up: th.is_follow_up || prev.is_follow_up,
            });
          } else {
            mergedMap.set(nk, th);
          }
        }
        const mergedThreads = Array.from(mergedMap.values());
        setSsThreads((prev) => ({ ...prev, [params.key]: mergedThreads }));
        const seenOwn = Number(json.own_reply_count ?? 0);
        const nextOwnCount = Math.max(ttOwnReplies[params.key] ?? 0, seenOwn);
        if (nextOwnCount > (ttOwnReplies[params.key] ?? 0)) {
          const nextOwn = { ...ttOwnReplies, [params.key]: nextOwnCount };
          setTtOwnReplies(nextOwn);
          writeTtNumMap(TT_OWN_STORAGE_KEY, nextOwn);
        }
        persistTtAck(
          params.key,
          ttAcks[params.key] ?? 0,
          nextOwnCount,
          mergedThreads
        );
      } else {
        setAiErrors((prev) => ({
          ...prev,
          [params.key]: json.error || "Ekran görüntüsü oxuna bilmədi.",
        }));
      }
    } catch (err) {
      setAiErrors((prev) => ({
        ...prev,
        [params.key]:
          err instanceof Error ? err.message : "Şəbəkə xətası baş verdi.",
      }));
    } finally {
      setSsBusyKey(null);
    }
  };

  const handleGenerateAiReply = async (params: {
    key: string;
    commentText: string;
    platform: "Instagram" | "TikTok";
    accountHandle: string;
    listingTitle?: string | null;
    district?: string | null;
    priceAzn?: number | null;
    areaSqm?: number | null;
    isInfoVideo?: boolean;
  }) => {
    const txt = params.commentText.trim();
    if (!txt) return;
    const priorHistory = threadHistories[params.key] ?? [];
    setAiBusyKey(params.key);
    setAiErrors((prev) => ({ ...prev, [params.key]: "" }));
    try {
      const res = await fetch("/api/social/comments/reply-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commentText: txt,
          platform: params.platform,
          accountHandle: params.accountHandle,
          listingTitle: params.listingTitle ?? null,
          district: params.district ?? null,
          priceAzn: params.priceAzn ?? null,
          areaSqm: params.areaSqm ?? null,
          isInfoVideo: Boolean(params.isInfoVideo),
          threadHistory: priorHistory,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        error?: string;
      };
      if (res.ok && json.ok && json.reply) {
        setAiReplies((prev) => ({ ...prev, [params.key]: json.reply! }));
        setThreadHistories((prev) => ({
          ...prev,
          [params.key]: [
            ...(prev[params.key] ?? []),
            { role: "user" as const, text: txt },
            { role: "admin" as const, text: json.reply! },
          ].slice(-6),
        }));
      } else {
        setAiErrors((prev) => ({
          ...prev,
          [params.key]: json.error || "AI cavabı hazırlana bilmədi.",
        }));
      }
    } catch {
      setAiErrors((prev) => ({
        ...prev,
        [params.key]: "Şəbəkə xətası baş verdi.",
      }));
    } finally {
      setAiBusyKey(null);
    }
  };

  const repliedEntries = useMemo(() => {
    const entries: Array<{ key: string; sortKey: string; kind: "ig" | "tt-author" | "tt-raw"; igGroup?: IgCommentGroup; ttItem?: (typeof ttReplied)[number]; aKey?: string; items?: (typeof ssThreads)[string]; groupIdx?: number }> = [];
    for (const g of igReplied) {
      entries.push({
        key: `rep-${g.groupKey}`,
        sortKey: g.latest_at || "",
        kind: "ig",
        igGroup: g,
      });
    }
    for (const t of ttAll) {
      if (roadmap?.tt_comment_acks?.[t.key]?.hidden) continue;
      const savedThreads = ssThreads[t.key] ?? [];
      if (savedThreads.length > 0) {
        const repliedThreads = savedThreads.filter((th) => !th.needs_reply);
        if (repliedThreads.length === 0) continue;
        const byAuthor = new Map<string, typeof repliedThreads>();
        for (const th of repliedThreads) {
          const aKey = String(th.author || "").trim().toLowerCase() || "unknown";
          const list = byAuthor.get(aKey) ?? [];
          list.push(th);
          byAuthor.set(aKey, list);
        }
        Array.from(byAuthor.entries()).forEach(([aKey, items], groupIdx) => {
          entries.push({
            key: `rep-${t.key}-author-${aKey}`,
            sortKey: `${t.date_baku}T${t.time_baku}:00`,
            kind: "tt-author",
            ttItem: t,
            aKey,
            items,
            groupIdx,
          });
        });
      } else if (t.isReplied) {
        entries.push({
          key: `rep-${t.key}`,
          sortKey: `${t.date_baku}T${t.time_baku}:00`,
          kind: "tt-raw",
          ttItem: t,
        });
      }
    }
    entries.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
    return entries;
  }, [igReplied, ttAll, ssThreads, roadmap?.tt_comment_acks]);

  const totalPending = igPending.length + ttPending.length;
  const totalReplied = repliedEntries.length;
  const visibleRepliedEntries = repliedEntries.slice(0, 10);
  const olderRepliedEntries = repliedEntries.slice(10);

  return (
    <section id="comment-tasks-panel" className="exec-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-[#F3D999]" />
          <h2 className="text-[15.5px] font-bold text-white">
            Şərh Qutusu
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/[0.10] bg-[#121519]/70 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setInboxTab("pending")}
              className={`rounded-md px-2.5 py-1 transition ${
                inboxTab === "pending"
                  ? "bg-[#E5B968]/20 text-[#F3D999]"
                  : "text-[#AEB6BE] hover:text-white"
              }`}
            >
              Gözləyən ({totalPending})
            </button>
            <button
              type="button"
              onClick={() => setInboxTab("replied")}
              className={`rounded-md px-2.5 py-1 transition ${
                inboxTab === "replied"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "text-[#AEB6BE] hover:text-white"
              }`}
            >
              Cavablanıb ({totalReplied})
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadIgComments()}
            disabled={loading}
            className="rounded-lg border border-white/10 p-1.5 text-[#AEB6BE] hover:text-white transition disabled:opacity-40"
            title="Yenilə"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {inboxTab === "pending" && (totalPending === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs text-[#AEB6BE]">
          <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0" />
          <span>Cavab gözləyən yeni Instagram və ya TikTok şərhi yoxdur.</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {igPending.map((g) => {
            const isTikTok = String(g.channel || "")
              .toUpperCase()
              .includes("TIKTOK");
            return (
            <div
              key={g.groupKey}
              className={`rounded-xl border bg-white/[0.045] p-3.5 space-y-2.5 transition hover:bg-white/[0.065] ${
                isTikTok ? "border-cyan-400/20" : "border-pink-400/20"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      isTikTok
                        ? "bg-cyan-500/20 border-cyan-400/35 text-cyan-200"
                        : "bg-pink-500/20 border-pink-400/35 text-pink-200"
                    }`}
                  >
                    {isTikTok ? "TikTok" : "Instagram"}
                  </span>
                  <span className="font-semibold text-amber-200">
                    @{g.author_handle.replace(/^@+/, "")}
                  </span>
                  <span className="text-[11px] text-[#8E969E]">
                    {g.account_handle}
                    {g.pending_texts.length > 1 ? ` · ${g.pending_texts.length} yeni şərh` : ""}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={aiBusyKey === g.groupKey}
                    onClick={() =>
                      void handleGenerateAiReply({
                        key: g.groupKey,
                        commentText: g.pending_texts.join(" | ") || g.texts.join(" | "),
                        platform: isTikTok ? "TikTok" : "Instagram",
                        accountHandle: g.account_handle,
                        listingTitle: g.listing_title,
                        isInfoVideo: String(g.listing_title || "")
                          .toLowerCase()
                          .includes("məlumat"),
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-violet-400/35 bg-violet-500/15 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 transition disabled:opacity-40"
                  >
                    <Sparkles className="h-3 w-3" />{" "}
                    {aiBusyKey === g.groupKey ? "Yazılır..." : "AI Cavab"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        g.groupKey,
                        aiReplies[g.groupKey] || g.suggested_reply
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-gold-400/40 bg-gold-500/15 px-2.5 py-1 text-[11px] font-semibold text-gold-200 hover:bg-gold-500/25 transition"
                  >
                    {copiedId === g.groupKey ? (
                      <>
                        <Check className="h-3 w-3" /> Kopyalandı
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Cavabı Kopyala
                      </>
                    )}
                  </button>
                  {g.post_url && (
                    <a
                      href={buildBraveOpenHref(g.account_handle, g.post_url)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12] transition"
                    >
                      Aç <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={busyKey === g.groupKey}
                    onClick={() => void handleSetIgReplied(g, true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 transition disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Edildi
                  </button>
                </div>
              </div>

              <div
                className={`space-y-1 pl-2 border-l-2 ${
                  isTikTok ? "border-cyan-400/30" : "border-pink-400/30"
                }`}
              >
                {g.items.map((item, idx) =>
                  item.is_replied ? (
                    <p
                      key={`${g.groupKey}-${idx}`}
                      className="text-[11px] text-slate-500"
                    >
                      <span className="text-emerald-400/70">✓ Cavablanıb:</span> “{item.text}”
                    </p>
                  ) : (
                    <p key={`${g.groupKey}-${idx}`} className="text-xs text-slate-100">
                      “{item.text}”
                    </p>
                  )
                )}
              </div>

              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100 leading-relaxed">
                {aiReplies[g.groupKey] || g.suggested_reply}
              </div>
              {aiErrors[g.groupKey] && (
                <p className="text-[11px] text-rose-300">{aiErrors[g.groupKey]}</p>
              )}
            </div>
            );
          })}

          {ttPending.map((t) => {
            const draft = ttDrafts[t.key] ?? "";
            const isInfoVideo =
              !(typeof t.price_azn === "number" && t.price_azn > 0) ||
              String(t.listing_title || "").toLowerCase().includes("məlumat");
            const fallbackReply = draft.trim()
              ? buildSmartCommentReply({
                  commentText: draft,
                  listingTitle: t.listing_title ?? null,
                  priceAzn: t.price_azn ?? null,
                  district: t.district ?? null,
                  areaSqm: t.area_sqm ?? null,
                }).suggestedReply
              : "";
            const activeReply = aiReplies[t.key] || fallbackReply;
            const listingLabel = [
              t.district,
              t.price_azn
                ? `${Math.round(t.price_azn).toLocaleString("en-US").replace(/,/g, " ")} AZN`
                : null,
              t.area_sqm ? `${t.area_sqm} m²` : null,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <div
                key={t.key}
                className="rounded-xl border border-sky-400/20 bg-white/[0.045] p-3.5 space-y-2.5 transition hover:bg-white/[0.065]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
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
                    {listingLabel && (
                      <span className="text-[11px] text-slate-400">
                        ({listingLabel})
                      </span>
                    )}
                    <span className="text-[11px] text-[#8E969E]">
                      {t.date_baku} {t.time_baku}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {t.post_url && (
                      <a
                        href={buildBraveOpenHref(t.account_handle, t.post_url)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 transition"
                      >
                        Videonu Aç <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSetTtReplied(t.key, t.comments)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 transition"
                    >
                      <CheckCircle2 className="h-3 w-3" /> Edildi
                      {(ttCopiedReplyIds[t.key]?.length ?? 0) > 0 && (
                        <span className="ml-0.5 font-mono text-[10px] text-emerald-300">
                          (+{ttCopiedReplyIds[t.key].length} öz)
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={draft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTtDrafts((prev) => ({ ...prev, [t.key]: val }));
                      if (aiReplies[t.key]) {
                        setAiReplies((prev) => ({ ...prev, [t.key]: "" }));
                      }
                    }}
                    onPaste={(e) => {
                      const items = e.clipboardData?.items;
                      if (!items) return;
                      for (let i = 0; i < items.length; i++) {
                        if (items[i].type.startsWith("image/")) {
                          const file = items[i].getAsFile();
                          if (file) {
                            e.preventDefault();
                            void handleReadScreenshot({
                              key: t.key,
                              file,
                              accountHandle: t.account_handle,
                              listingTitle: t.listing_title ?? null,
                              district: t.district ?? null,
                              priceAzn: t.price_azn ?? null,
                              areaSqm: t.area_sqm ?? null,
                              isInfoVideo,
                            });
                            break;
                          }
                        }
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && draft.trim()) {
                        e.preventDefault();
                        void handleGenerateAiReply({
                          key: t.key,
                          commentText: draft,
                          platform: "TikTok",
                          accountHandle: t.account_handle,
                          listingTitle: t.listing_title ?? null,
                          district: t.district ?? null,
                          priceAzn: t.price_azn ?? null,
                          areaSqm: t.area_sqm ?? null,
                          isInfoVideo,
                        });
                      }
                    }}
                    placeholder="Şərh yapışdır və ya ekran görüntüsünü Ctrl+V et..."
                    className="flex-1 min-w-[200px] rounded-lg border border-white/[0.12] bg-[#121519]/75 px-3 py-2 text-xs text-slate-100 placeholder:text-[#8E969E] focus:border-[#E5B968]/60 focus:outline-none"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/15 px-2.5 py-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 transition shrink-0">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{ssBusyKey === t.key ? "Oxunur..." : "SS Yüklə"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={ssBusyKey === t.key}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        void handleReadScreenshot({
                          key: t.key,
                          file,
                          accountHandle: t.account_handle,
                          listingTitle: t.listing_title ?? null,
                          district: t.district ?? null,
                          priceAzn: t.price_azn ?? null,
                          areaSqm: t.area_sqm ?? null,
                          isInfoVideo,
                        });
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!draft.trim() || aiBusyKey === t.key}
                    onClick={() =>
                      void handleGenerateAiReply({
                        key: t.key,
                        commentText: draft,
                        platform: "TikTok",
                        accountHandle: t.account_handle,
                        listingTitle: t.listing_title ?? null,
                        district: t.district ?? null,
                        priceAzn: t.price_azn ?? null,
                        areaSqm: t.area_sqm ?? null,
                        isInfoVideo,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-500/15 px-3 py-2 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 transition disabled:opacity-40 shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {aiBusyKey === t.key ? "Yazılır..." : "AI Cavab"}
                  </button>
                </div>

                {(ssThreads[t.key]?.length ?? 0) > 0 && (() => {
                  const allTh = ssThreads[t.key];
                  const pendingTh = allTh.filter((th) => th.needs_reply);
                  const repliedTh = allTh.filter((th) => !th.needs_reply);
                  const visibleTh = pendingTh.length > 0 ? pendingTh : [];
                  return (
                    <div className="space-y-2 rounded-lg border border-sky-400/25 bg-[#121519]/55 p-2.5">
                      {visibleTh.map((th, idx) => (
                        <div
                          key={`${t.key}-ss-pending-${idx}`}
                          className={`rounded-lg border px-3 py-2 text-xs space-y-1.5 ${
                            th.needs_reply
                              ? "border-emerald-500/30 bg-emerald-500/10"
                              : "border-amber-500/25 bg-amber-500/10"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-amber-200">
                                {th.author}
                              </span>
                              {th.is_follow_up && (
                                <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-violet-200">
                                  Davam
                                </span>
                              )}
                              {!th.needs_reply && th.action_hint === "like_only" && (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                  Like at, bitir 👍
                                </span>
                              )}
                            </div>
                            {th.needs_reply && th.reply && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopy(`${t.key}-ss-pending-${idx}`, th.reply, t.key)
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-gold-400/40 bg-gold-500/15 px-2 py-0.5 text-[10px] font-semibold text-gold-200 hover:bg-gold-500/25"
                              >
                                {copiedId === `${t.key}-ss-pending-${idx}` ? (
                                  <>
                                    <Check className="h-3 w-3" /> Kopyalandı
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" /> Kopyala
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-300">
                            “{th.latest_comment}”
                          </p>
                          {th.context_summary && (
                            <p className="text-[10px] text-slate-400">
                              {th.context_summary}
                            </p>
                          )}
                          {th.needs_reply && th.reply && (
                            <p className="text-xs text-emerald-100 leading-relaxed">
                              {th.reply}
                            </p>
                          )}
                        </div>
                      ))}
                      {repliedTh.length > 0 && (
                        <p className="text-[10px] text-slate-400 px-1">
                          Artıq cavablanmış {repliedTh.length} şərh aşağıdakı «Cavab verilmiş şərhlər» siyahısında saxlanılır.
                        </p>
                      )}
                    </div>
                  );
                })()}

                {aiErrors[t.key] && (
                  <p className="text-[11px] text-rose-300">{aiErrors[t.key]}</p>
                )}

                {(threadHistories[t.key]?.length ?? 0) >= 2 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-[#AEB6BE]">
                    <span>
                      Söhbət yadda saxlanılır ({Math.floor((threadHistories[t.key]?.length ?? 0) / 2)} cavab) — növbəti şərhi yapışdıranda davamını yazacaq
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setThreadHistories((prev) => ({ ...prev, [t.key]: [] }))
                      }
                      className="text-slate-300 underline hover:text-white"
                    >
                      Sıfırla
                    </button>
                  </div>
                )}

                {activeReply && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
                    <div className="flex-1 space-y-0.5">
                      {aiReplies[t.key] && (
                        <span className="inline-block text-[10px] font-semibold text-violet-300">
                          ✨ AI cavab
                        </span>
                      )}
                      <p className="text-xs text-emerald-100 leading-relaxed">
                        {activeReply}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy(t.key, activeReply, t.key)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5B968]/40 bg-[#E5B968]/15 px-2.5 py-1 text-[11px] font-semibold text-[#F3D999] hover:bg-[#E5B968]/25 transition shrink-0"
                    >
                      {copiedId === t.key ? (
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
                )}
              </div>
            );
          })}
        </div>
      ))}

      {inboxTab === "replied" && (totalReplied === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs text-[#9CA29C]">
          Hələ cavab verilmiş şərh yoxdur.
        </div>
      ) : (() => {
        const renderRepliedEntry = (entry: (typeof repliedEntries)[number]) => {
          if (entry.kind === "ig" && entry.igGroup) {
            const g = entry.igGroup;
            const isTikTok = String(g.channel || "")
              .toUpperCase()
              .includes("TIKTOK");
            return (
              <div
                key={entry.key}
                className="rounded-xl border border-white/[0.10] bg-white/[0.04] p-3 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        isTikTok
                          ? "bg-cyan-500/20 text-cyan-200"
                          : "bg-pink-500/20 text-pink-200"
                      }`}
                    >
                      {isTikTok ? "TikTok" : "Instagram"}
                    </span>
                    <span className="font-semibold text-[#F3D999]">
                      @{g.author_handle.replace(/^@+/, "")}
                    </span>
                    <span className="text-[11px] text-[#8E969E]">
                      {g.account_handle}
                    </span>
                    <span className="text-[10px] text-emerald-300">✓ Edildi</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {g.post_url && (
                      <a
                        href={buildBraveOpenHref(g.account_handle, g.post_url)}
                        className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-slate-300 hover:text-white"
                      >
                        Aç
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={busyKey === g.groupKey}
                      onClick={() => void handleSetIgReplied(g, false)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[10px] text-slate-300 hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" /> Geri al
                    </button>
                  </div>
                </div>
                <div className="space-y-1 pl-2.5 border-l-2 border-pink-400/30">
                  {g.texts.map((txt, idx) => (
                    <p key={`rep-txt-${g.groupKey}-${idx}`} className="text-xs text-slate-200">
                      “{txt}”
                    </p>
                  ))}
                </div>
                <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-100/90 leading-relaxed">
                  {aiReplies[g.groupKey] || g.suggested_reply}
                </p>
              </div>
            );
          }
          if (entry.kind === "tt-author" && entry.ttItem && entry.items && entry.aKey) {
            const t = entry.ttItem;
            const items = entry.items;
            const aKey = entry.aKey;
            const groupIdx = entry.groupIdx ?? 0;
            return (
              <div
                key={entry.key}
                className="rounded-xl border border-white/[0.10] bg-white/[0.04] p-3 text-xs space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                      TikTok
                    </span>
                    <span className="font-semibold text-amber-200">
                      {items[0].author}
                    </span>
                    <span className="text-[11px] text-[#8E969E]">
                      {t.account_handle} · {t.date_baku}
                    </span>
                    {items.length > 1 && (
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-slate-400">
                        {items.length} mesaj
                      </span>
                    )}
                    <span className="text-[10px] text-emerald-300">✓ Edildi</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {t.post_url && (
                      <a
                        href={buildBraveOpenHref(t.account_handle, t.post_url)}
                        className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-slate-300 hover:text-white"
                      >
                        Aç
                      </a>
                    )}
                    {groupIdx === 0 && (
                      <button
                        type="button"
                        onClick={() => handleSetTtReplied(t.key, 0, true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[10px] text-slate-300 hover:text-white"
                      >
                        <RotateCcw className="h-3 w-3" /> Geri al
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  {items.map((th, idx) => (
                    <div key={`rep-${t.key}-${aKey}-${idx}`} className="space-y-1.5">
                      <div className="flex flex-wrap items-start justify-between gap-2 pl-2.5 border-l-2 border-sky-400/35">
                        <div className="space-y-0.5">
                          <p className="text-xs text-slate-200">“{th.latest_comment}”</p>
                          {th.context_summary && (
                            <p className="text-[10px] text-slate-400">{th.context_summary}</p>
                          )}
                        </div>
                        {th.action_hint === "like_only" && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300 shrink-0">
                            Like at, bitir 👍
                          </span>
                        )}
                      </div>
                      {th.reply && (
                        <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-100/90 leading-relaxed">
                          {th.reply}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          }
          const t = entry.ttItem!;
          return (
            <div
              key={entry.key}
              className="rounded-xl border border-white/[0.10] bg-white/[0.04] p-3 text-xs space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                    TikTok
                  </span>
                  <span className="font-semibold text-slate-100">
                    {t.account_handle}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {t.viewerComments} izləyici şərhi
                    {t.ownCount > 0 ? ` (${t.ownCount} öz cavabın çıxılıb)` : ""} · {t.date_baku}
                  </span>
                  <span className="text-[10px] text-emerald-300">✓ Edildi</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {t.post_url && (
                    <a
                      href={buildBraveOpenHref(t.account_handle, t.post_url)}
                      className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-slate-300 hover:text-white"
                    >
                      Aç
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSetTtReplied(t.key, 0, true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[10px] text-slate-300 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" /> Geri al
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-[#8E969E]">
                Ayrı-ayrı şərhləri görmək üçün TikTok ekran görüntüsünü (Geri al → SS Yüklə) əlavə et.
              </p>
            </div>
          );
        };

        return (
          <div className="border-t border-white/[0.07] pt-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8E969E]">
                Cavab verilmiş şərhlər · Son {visibleRepliedEntries.length}
              </p>
              {olderRepliedEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowReplied((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-[#D2D7DC] hover:bg-white/[0.09] hover:text-white transition"
                >
                  <span>
                    {showReplied
                      ? `Köhnələri gizlət (${olderRepliedEntries.length})`
                      : `Daha köhnə şərhlər (${olderRepliedEntries.length})`}
                  </span>
                  {showReplied ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>
            {visibleRepliedEntries.map(renderRepliedEntry)}
            {showReplied && olderRepliedEntries.map(renderRepliedEntry)}
          </div>
        );
      })())}
    </section>
  );
}
