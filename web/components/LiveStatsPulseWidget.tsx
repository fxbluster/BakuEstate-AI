"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Eye,
  Heart,
  MessageCircle,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import type { ActiveChannelNiche, GrowthRoadmapPayload } from "@/lib/types";

const BASELINE_STORAGE_KEY = "bakuestate_live_stats_baseline_v1";

interface BaselineSnapshot {
  savedAt: string;
  followers: Record<string, number>;
  videoViews: Record<string, number>;
  videoLikes: Record<string, number>;
  videoComments?: Record<string, number>;
}

export interface StatDeltaNotice {
  id: string;
  label: string;
  delta: number;
  kind: "views" | "likes" | "followers" | "comments";
  targetKey?: string;
  postUrl?: string | null;
}

const ACCOUNT_META: Array<{
  niche: ActiveChannelNiche;
  label: string;
  defaultHandle: string;
}> = [
  { niche: "AFFORDABLE", label: "Sərfəli", defaultHandle: "@baku.serfeli.evler" },
  { niche: "GENERAL", label: "Rəsmi", defaultHandle: "@bakuestate.official" },
  { niche: "LUXURY", label: "Premium", defaultHandle: "@bakuestate.premium" },
];

function extractSnapshot(roadmap: GrowthRoadmapPayload): BaselineSnapshot {
  const followers: Record<string, number> = {};
  for (const meta of ACCOUNT_META) {
    const ig = roadmap.ig_account_insights?.[meta.niche]?.followers_count;
    const tt = roadmap.tiktok_account_insights?.[meta.niche]?.follower_count;
    if (typeof ig === "number") followers[`${meta.niche}:IG`] = ig;
    if (typeof tt === "number") followers[`${meta.niche}:TT`] = tt;
  }

  const videoViews: Record<string, number> = {};
  const videoLikes: Record<string, number> = {};
  const videoComments: Record<string, number> = {};
  for (const v of roadmap.today_publications_stats ?? []) {
    const key = `${v.account_handle}:${v.channel}:${v.time_baku}`;
    videoViews[key] = (videoViews[key] ?? 0) + Number(v.views || 0);
    videoLikes[key] = (videoLikes[key] ?? 0) + Number(v.likes || 0);
  }
  for (const c of roadmap.commented_recent_publications ?? []) {
    const key = `${c.account_handle}:${c.channel}:${c.date_baku}:${c.time_baku}`;
    videoComments[key] = (videoComments[key] ?? 0) + Number(c.comments || 0);
  }

  return {
    savedAt: new Date().toISOString(),
    followers,
    videoViews,
    videoLikes,
    videoComments,
  };
}

function readBaseline(): BaselineSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BaselineSnapshot;
    if (
      parsed &&
      typeof parsed.followers === "object" &&
      typeof parsed.videoViews === "object" &&
      typeof parsed.videoLikes === "object"
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function writeBaseline(snap: BaselineSnapshot) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BASELINE_STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // ignore storage quota errors
  }
}

function computeDeltas(
  prev: BaselineSnapshot | null,
  curr: BaselineSnapshot,
  handleByNiche: Record<string, string>,
  commentUrls?: Record<string, string | null>
): {
  notices: StatDeltaNotice[];
  followerDeltas: Record<string, number>;
  viewDeltas: Record<string, number>;
  likeDeltas: Record<string, number>;
} {
  const notices: StatDeltaNotice[] = [];
  const followerDeltas: Record<string, number> = {};
  const viewDeltas: Record<string, number> = {};
  const likeDeltas: Record<string, number> = {};

  if (!prev) {
    return { notices, followerDeltas, viewDeltas, likeDeltas };
  }

  for (const [key, val] of Object.entries(curr.followers)) {
    const oldVal = prev.followers[key];
    if (typeof oldVal === "number" && val !== oldVal) {
      const diff = val - oldVal;
      followerDeltas[key] = diff;
      const [niche, platform] = key.split(":");
      const handle = handleByNiche[niche] ?? niche;
      notices.push({
        id: `fol:${key}:${val}`,
        label: `${handle} (${platform})`,
        delta: diff,
        kind: "followers",
        targetKey: `fol:${niche}`,
      });
    }
  }

  for (const [key, val] of Object.entries(curr.videoViews)) {
    const oldVal = prev.videoViews[key];
    if (typeof oldVal === "number" && val !== oldVal) {
      const diff = val - oldVal;
      viewDeltas[key] = diff;
      const [handle, channel] = key.split(":");
      const plat = String(channel || "").toUpperCase().includes("TIKTOK") ? "TT" : "IG";
      notices.push({
        id: `vw:${key}:${val}`,
        label: `${handle} (${plat})`,
        delta: diff,
        kind: "views",
        targetKey: `vid:${key}`,
      });
    }
  }

  for (const [key, val] of Object.entries(curr.videoLikes)) {
    const oldVal = prev.videoLikes[key];
    if (typeof oldVal === "number" && val !== oldVal) {
      const diff = val - oldVal;
      likeDeltas[key] = diff;
      const [handle, channel] = key.split(":");
      const plat = String(channel || "").toUpperCase().includes("TIKTOK") ? "TT" : "IG";
      notices.push({
        id: `lk:${key}:${val}`,
        label: `${handle} (${plat})`,
        delta: diff,
        kind: "likes",
        targetKey: `vid:${key}`,
      });
    }
  }

  const prevComments = prev.videoComments ?? {};
  for (const [key, val] of Object.entries(curr.videoComments ?? {})) {
    const oldVal = prevComments[key];
    // Only alert when this video was already tracked in baseline and increased
    if (typeof oldVal === "number" && val > oldVal) {
      const diff = val - oldVal;
      const [handle, channel, dateBaku, timeBaku] = key.split(":");
      const plat = String(channel || "").toUpperCase().includes("TIKTOK") ? "TT" : "IG";
      notices.push({
        id: `cm:${key}:${val}`,
        label: `${handle} (${plat})`,
        delta: diff,
        kind: "comments",
        targetKey: `vid:${handle}:${channel}:${timeBaku}`,
        postUrl: commentUrls?.[key] ?? (dateBaku ? null : null),
      });
    }
  }

  return { notices, followerDeltas, viewDeltas, likeDeltas };
}

function AnimatedNumber({
  value,
  delta,
}: {
  value: number;
  delta?: number;
}) {
  const [display, setDisplay] = useState<number>(value);

  useEffect(() => {
    if (!delta || delta === 0 || typeof window === "undefined") {
      setDisplay(value);
      return;
    }
    const start = Math.max(0, value - delta);
    const diff = value - start;
    if (diff === 0) {
      setDisplay(value);
      return;
    }
    const duration = 900;
    const t0 = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - t0) / duration);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(start + diff * eased));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    setDisplay(start);
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, delta]);

  return <>{display.toLocaleString("en-US")}</>;
}

function DeltaPill({ delta }: { delta?: number }) {
  if (!delta) return null;
  const positive = delta > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
        positive
          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
          : "bg-rose-500/20 text-rose-300 border border-rose-500/35"
      }`}
    >
      {positive ? (
        <TrendingUp className="h-2.5 w-2.5" />
      ) : (
        <TrendingDown className="h-2.5 w-2.5" />
      )}
      {positive ? `+${delta.toLocaleString("en-US")}` : delta.toLocaleString("en-US")}
    </span>
  );
}

export function useLiveStatsPulse(initialRoadmap: GrowthRoadmapPayload | null) {
  const [roadmap, setRoadmap] = useState<GrowthRoadmapPayload | null>(initialRoadmap);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string | null>(null);
  const [notices, setNotices] = useState<StatDeltaNotice[]>([]);
  const [followerDeltas, setFollowerDeltas] = useState<Record<string, number>>({});
  const [viewDeltas, setViewDeltas] = useState<Record<string, number>>({});
  const [likeDeltas, setLikeDeltas] = useState<Record<string, number>>({});
  const [olderSeenDeltas, setOlderSeenDeltas] = useState<
    Record<string, { views: number; likes: number; comments: number }>
  >({});
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const [toastDismissed, setToastDismissed] = useState(false);
  const initializedRef = useRef(false);
  const roadmapRef = useRef<GrowthRoadmapPayload | null>(initialRoadmap);
  roadmapRef.current = roadmap;
  const highlightTimerRef = useRef<number | null>(null);

  const focusNoticeTarget = useCallback((targetKey?: string) => {
    if (!targetKey) return;
    setHighlightedKey(targetKey);
    if (typeof window !== "undefined") {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedKey(null);
      }, 2400);
    }
  }, []);

  const handleByNiche = useMemo(() => {
    const map: Record<string, string> = {};
    for (const meta of ACCOUNT_META) {
      map[meta.niche] = meta.defaultHandle;
    }
    for (const c of roadmap?.channel_cadence ?? []) {
      if (c.niche && c.account_handle) map[c.niche] = c.account_handle;
    }
    return map;
  }, [roadmap]);

  const applyRoadmapSnapshot = useCallback(
    (next: GrowthRoadmapPayload) => {
      const curr = extractSnapshot(next);
      const prev = readBaseline();
      if (!prev) {
        writeBaseline(curr);
        setNotices([]);
        setFollowerDeltas({});
        setViewDeltas({});
        setLikeDeltas({});
        return;
      }
      const commentUrls: Record<string, string | null> = {};
      for (const c of next.commented_recent_publications ?? []) {
        const key = `${c.account_handle}:${c.channel}:${c.date_baku}:${c.time_baku}`;
        if (c.post_url) commentUrls[key] = c.post_url;
      }
      const computed = computeDeltas(prev, curr, handleByNiche, commentUrls);
      const ttAcks = next.tt_comment_acks ?? {};
      const filteredNotices = computed.notices.filter((n) => {
        if (n.kind !== "comments") return true;
        // Hide TT comment notices if already acked
        if (n.label.includes("(TT)")) {
          const match = (next.commented_recent_publications ?? []).find((c) => {
            const k = `${c.account_handle}:${c.channel}:${c.date_baku}:${c.time_baku}`;
            return n.id.startsWith(`cm:${k}:`);
          });
          if (match) {
            const k = `${match.account_handle}:${match.channel}:${match.date_baku}:${match.time_baku}`;
            const acked = ttAcks[k]?.acked_total ?? 0;
            return Number(match.comments || 0) > acked;
          }
        }
        return true;
      });
      setNotices(filteredNotices);
      setToastDismissed(false);
      setFollowerDeltas(computed.followerDeltas);
      setViewDeltas(computed.viewDeltas);
      setLikeDeltas(computed.likeDeltas);
      // Mark current snapshot as seen so refreshing the page clears already-viewed deltas.
      writeBaseline(curr);

      // Compute & immediately advance seen baseline for Older Videos deltas.
      if (typeof window !== "undefined") {
        const OLDER_SEEN_KEY = "bakuestate_older_seen_v1";
        let prevOlder: Record<string, { views: number; likes: number; comments: number }> = {};
        try {
          const rawOlder = window.localStorage.getItem(OLDER_SEEN_KEY);
          if (rawOlder) {
            const parsed = JSON.parse(rawOlder) as Record<
              string,
              { views: number; likes: number; comments: number }
            >;
            if (parsed && typeof parsed === "object") prevOlder = parsed;
          }
        } catch {
          prevOlder = {};
        }

        const nextOlderMap: Record<string, { views: number; likes: number; comments: number }> = {
          ...prevOlder,
        };
        const displayDeltas: Record<string, { views: number; likes: number; comments: number }> = {};

        for (const v of next.top_older_publications ?? []) {
          const ok = `${v.account_handle}:${v.channel}:${v.date_baku}:${v.time_baku}`;
          const curViews = Number(v.views || 0);
          const curLikes = Number(v.likes || 0);
          const curComments = Number(v.comments || 0);
          const prevEntry = prevOlder[ok];
          if (prevEntry) {
            displayDeltas[ok] = {
              views: Math.max(0, curViews - Number(prevEntry.views || 0)),
              likes: Math.max(0, curLikes - Number(prevEntry.likes || 0)),
              comments: Math.max(0, curComments - Number(prevEntry.comments || 0)),
            };
          } else {
            displayDeltas[ok] = {
              views: typeof v.views_delta === "number" && v.views_delta > 0 ? v.views_delta : 0,
              likes: typeof v.likes_delta === "number" && v.likes_delta > 0 ? v.likes_delta : 0,
              comments: typeof v.comments_delta === "number" && v.comments_delta > 0 ? v.comments_delta : 0,
            };
          }
          nextOlderMap[ok] = {
            views: curViews,
            likes: curLikes,
            comments: curComments,
          };
        }

        setOlderSeenDeltas(displayDeltas);
        try {
          window.localStorage.setItem(OLDER_SEEN_KEY, JSON.stringify(nextOlderMap));
        } catch {
          // ignore storage quota errors
        }
      }
    },
    [handleByNiche]
  );

  useEffect(() => {
    if (!roadmap || initializedRef.current) return;
    initializedRef.current = true;
    applyRoadmapSnapshot(roadmap);
  }, [roadmap, applyRoadmapSnapshot]);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await fetch("/api/growth/roadmap", { cache: "no-store" });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: GrowthRoadmapPayload;
      };
      if (res.ok && json.ok && json.data) {
        setRoadmap(json.data);
        applyRoadmapSnapshot(json.data);
        const baku = new Date(Date.now() + 4 * 60 * 60 * 1000);
        setLastUpdatedLabel(
          `${String(baku.getUTCHours()).padStart(2, "0")}:${String(
            baku.getUTCMinutes()
          ).padStart(2, "0")}`
        );
      }
    } catch {
      // keep existing state on transient error
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, applyRoadmapSnapshot]);

  const handleAcknowledgeNotices = useCallback(() => {
    setToastDismissed(true);
    setNotices([]);
    setFollowerDeltas({});
    setViewDeltas({});
    setLikeDeltas({});
    const current = roadmapRef.current;
    if (!current) return;
    writeBaseline(extractSnapshot(current));
  }, []);

  const todayStats = useMemo(() => {
    const raw = roadmap?.today_publications_stats ?? [];
    const grouped = new Map<
      string,
      {
        key: string;
        handle: string;
        platform: "IG" | "TT";
        timeBaku: string;
        views: number;
        likes: number;
        comments: number;
        postUrl: string | null;
      }
    >();
    for (const v of raw) {
      const key = `${v.account_handle}:${v.channel}:${v.time_baku}`;
      const prev = grouped.get(key);
      const isTt = String(v.channel || "").toUpperCase().includes("TIKTOK");
      grouped.set(key, {
        key,
        handle: v.account_handle,
        platform: isTt ? "TT" : "IG",
        timeBaku: v.time_baku,
        views: (prev?.views ?? 0) + Number(v.views || 0),
        likes: (prev?.likes ?? 0) + Number(v.likes || 0),
        comments: (prev?.comments ?? 0) + Number(v.comments || 0),
        postUrl: prev?.postUrl ?? v.post_url ?? null,
      });
    }
    return Array.from(grouped.values()).sort((a, b) =>
      b.timeBaku.localeCompare(a.timeBaku)
    );
  }, [roadmap]);

  const totals = useMemo(
    () =>
      todayStats.reduce(
        (acc, v) => ({
          views: acc.views + v.views,
          likes: acc.likes + v.likes,
        }),
        { views: 0, likes: 0 }
      ),
    [todayStats]
  );

  return {
    roadmap,
    refreshing,
    lastUpdatedLabel,
    notices,
    toastDismissed,
    followerDeltas,
    viewDeltas,
    likeDeltas,
    olderSeenDeltas,
    highlightedKey,
    handleByNiche,
    todayStats,
    totals,
    handleRefresh,
    handleAcknowledgeNotices,
    focusNoticeTarget,
  };
}

function scrollToCommentTasksPanel() {
  if (typeof document === "undefined") return;
  const el = document.getElementById("comment-tasks-panel");
  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

export function LiveStatsDeltaToast({
  pulse: _pulse,
}: {
  pulse: ReturnType<typeof useLiveStatsPulse>;
}) {
  void _pulse;
  return null;
}

function _DisabledLiveStatsDeltaToast({
  pulse,
}: {
  pulse: ReturnType<typeof useLiveStatsPulse>;
}) {
  const { notices, toastDismissed, handleAcknowledgeNotices, focusNoticeTarget } = pulse;
  if (toastDismissed || notices.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 right-4 md:bottom-5 md:right-5 z-40 w-[min(320px,calc(100vw-2rem))] rounded-2xl border border-emerald-400/35 bg-obsidian-950/92 backdrop-blur-xl p-3.5 shadow-[0_16px_48px_rgba(0,0,0,0.55)] space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-xs font-semibold text-slate-100">
            Son girişdən bəri {notices.length} yenilik
          </span>
        </div>
        <button
          type="button"
          onClick={handleAcknowledgeNotices}
          className="text-slate-400 hover:text-white transition"
          title="Bildirişləri oxundu et"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {notices.slice(0, 6).map((n) => {
          const isComment = n.kind === "comments";
          const unit =
            n.kind === "views"
              ? "baxış"
              : n.kind === "likes"
                ? "layk"
                : n.kind === "comments"
                  ? "şərh"
                  : "takipçi";
          const positive = n.delta > 0;
          const badgeClass = isComment
            ? "border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
            : positive
              ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
              : "border-rose-500/35 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25";
          if (isComment) {
            return (
              <button
                key={n.id}
                type="button"
                onClick={scrollToCommentTasksPanel}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition hover:scale-[1.03] active:scale-[0.98] ${badgeClass}`}
              >
                <MessageCircle className="h-3 w-3 shrink-0" />
                <span className="truncate max-w-[120px]">
                  {n.label.replace(/^@/, "")}
                </span>
                <span className="font-mono font-bold">
                  +{n.delta} {unit}
                </span>
              </button>
            );
          }
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => focusNoticeTarget(n.targetKey)}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition hover:scale-[1.03] active:scale-[0.98] ${badgeClass}`}
            >
              {isComment && <MessageCircle className="h-3 w-3 shrink-0" />}
              <span className="truncate max-w-[130px]">
                {n.label.replace(/^@/, "")}
              </span>
              <span className="font-mono font-bold">
                {positive ? `+${n.delta}` : n.delta} {unit}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={handleAcknowledgeNotices}
          className="rounded-lg bg-white/[0.07] px-2.5 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.12] transition"
        >
          Tamam, gördüm
        </button>
      </div>
    </div>
  );
}

export function FollowersRailCard({
  pulse,
}: {
  pulse: ReturnType<typeof useLiveStatsPulse>;
}) {
  const {
    roadmap,
    refreshing,
    followerDeltas,
    handleByNiche,
    notices,
    handleRefresh,
    handleAcknowledgeNotices,
  } = pulse;
  if (!roadmap) return null;
  const folNotices = notices.filter((n) => n.kind === "followers");

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-obsidian-900/60 backdrop-blur-md p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
          Takipçilər
        </span>
        <button
          type="button"
          disabled={refreshing}
          onClick={handleRefresh}
          title="Yenilə (sıfır AI xərci)"
          className="text-slate-500 hover:text-gold-300 transition disabled:opacity-40"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {folNotices.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[10px] font-medium text-emerald-300">
          <span className="inline-flex items-center gap-1.5 truncate">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            {folNotices.length} yeni dəyişiklik
          </span>
          <button
            type="button"
            onClick={handleAcknowledgeNotices}
            className="text-emerald-300/70 hover:text-white"
            title="Bildirişləri bağla"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      <div className="divide-y divide-white/[0.06]">
        {ACCOUNT_META.map((meta) => {
          const ig = roadmap.ig_account_insights?.[meta.niche];
          const tt = roadmap.tiktok_account_insights?.[meta.niche];
          const igDelta = followerDeltas[`${meta.niche}:IG`];
          const ttDelta = followerDeltas[`${meta.niche}:TT`];
          const igWeek = ig?.follows_7d ?? 0;

          return (
            <div
              key={meta.niche}
              className={`rounded-xl px-1.5 py-2.5 first:pt-1.5 last:pb-1.5 space-y-1.5 transition-all duration-300 ${
                pulse.highlightedKey === `fol:${meta.niche}`
                  ? "bg-emerald-500/15 ring-1 ring-emerald-400/50"
                  : ""
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[12px] font-semibold text-slate-100">
                  {meta.label}
                </span>
                <span className="truncate text-[10px] text-slate-500">
                  {(handleByNiche[meta.niche] ?? meta.defaultHandle).replace(/^@/, "")}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 tabular-nums text-[12px]">
                <div className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-pink-400/90" />
                  <span className="font-semibold text-slate-200">
                    {typeof ig?.followers_count === "number" ? (
                      <AnimatedNumber value={ig.followers_count} delta={igDelta} />
                    ) : (
                      "—"
                    )}
                  </span>
                  {igDelta ? (
                    <DeltaPill delta={igDelta} />
                  ) : igWeek > 0 ? (
                    <span className="text-[10px] text-emerald-400/90">+{igWeek}</span>
                  ) : null}
                </div>

                <div className="flex items-center justify-end gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400/90" />
                  <span className="font-semibold text-slate-200">
                    {typeof tt?.follower_count === "number" ? (
                      <AnimatedNumber value={tt.follower_count} delta={ttDelta} />
                    ) : (
                      "—"
                    )}
                  </span>
                  <DeltaPill delta={ttDelta} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between pt-1 text-[10px] text-slate-500">
        <span className="inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-pink-400/90" /> IG
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400/90" /> TT
          </span>
        </span>
        <Link href="/analytics" className="text-gold-300/90 hover:text-gold-200 font-medium">
          Analitika →
        </Link>
      </div>
    </div>
  );
}

function getBakuDateFromIso(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const shifted = new Date(d.getTime() - 5 * 3600 * 1000);
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Baku",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(shifted);
  } catch {
    return null;
  }
}

function usePendingCommentCounts(roadmap: GrowthRoadmapPayload | null) {
  const recentComments = useMemo(
    () => roadmap?.commented_recent_publications ?? [],
    [roadmap]
  );
  const [igRows, setIgRows] = useState<Array<{ published_at?: string | null; created_at?: string | null }>>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/social/comments", { cache: "no-store" })
      .then((r) => r.json())
      .then((json: { ok?: boolean; comments?: Array<{ published_at?: string | null; created_at?: string | null }> }) => {
        if (active && json.ok && Array.isArray(json.comments)) {
          setIgRows(json.comments);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [roadmap?.baku_now_iso]);

  const bakuToday = roadmap?.baku_today ?? "";
  const ttAcks = roadmap?.tt_comment_acks ?? {};

  let todayIg = 0;
  let olderIg = 0;
  for (const r of igRows) {
    const pubDate = getBakuDateFromIso(r.published_at || r.created_at);
    if (bakuToday && pubDate === bakuToday) todayIg += 1;
    else olderIg += 1;
  }

  let todayTt = 0;
  let olderTt = 0;
  for (const c of recentComments) {
    if (!String(c.channel || "").toUpperCase().includes("TIKTOK")) continue;
    const key = `${c.account_handle}:${c.channel}:${c.date_baku}:${c.time_baku}`;
    const acked = ttAcks[key]?.acked_total ?? 0;
    const pending = Math.max(0, Number(c.comments || 0) - acked);
    if (bakuToday && c.date_baku === bakuToday) todayTt += pending;
    else olderTt += pending;
  }

  return {
    todayPendingCount: todayIg + todayTt,
    olderPendingCount: olderIg + olderTt,
  };
}

export function TodayVideosRailCard({
  pulse,
}: {
  pulse: ReturnType<typeof useLiveStatsPulse>;
}) {
  const {
    roadmap,
    refreshing,
    lastUpdatedLabel,
    todayStats,
    totals,
    viewDeltas,
    likeDeltas,
    notices,
    handleRefresh,
    handleAcknowledgeNotices,
  } = pulse;
  const { todayPendingCount } = usePendingCommentCounts(roadmap);

  if (!roadmap) return null;
  const vidNotices = notices.filter((n) => n.kind === "views" || n.kind === "likes");

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-obsidian-900/60 backdrop-blur-md p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
          Bugünkü Videolar
        </span>
        <button
          type="button"
          disabled={refreshing}
          onClick={handleRefresh}
          title="Yenilə (sıfır AI xərci)"
          className="text-slate-500 hover:text-gold-300 transition disabled:opacity-40"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Clean hero totals */}
      <div className="flex items-end justify-between border-b border-white/[0.06] pb-3 tabular-nums">
        <div>
          <div className="text-xl font-bold leading-none text-slate-50">
            {totals.views.toLocaleString("en-US")}
          </div>
          <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-500">
            Baxış
          </div>
        </div>
        <div className="text-right">
          <div className="text-xl font-bold leading-none text-rose-300">
            {totals.likes.toLocaleString("en-US")}
          </div>
          <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-500">
            Layk
          </div>
        </div>
      </div>

      {vidNotices.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[10px] font-medium text-emerald-300">
          <span className="inline-flex items-center gap-1.5 truncate">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            {vidNotices.length} yeni artım
          </span>
          <button
            type="button"
            onClick={handleAcknowledgeNotices}
            className="text-emerald-300/70 hover:text-white"
            title="Bildirişləri bağla"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {todayStats.length === 0 ? (
        <p className="py-2 text-[11px] leading-relaxed text-slate-500">
          Bu gün hələ video paylaşılmayıb.
        </p>
      ) : (
        <div className="divide-y divide-white/[0.06] overflow-x-hidden">
          {todayStats.map((v) => {
            const vwDelta = viewDeltas[v.key];
            const lkDelta = likeDeltas[v.key];
            return (
              <div
                key={v.key}
                className={`rounded-xl px-1.5 py-2.5 first:pt-1 last:pb-1 space-y-1 transition-all duration-300 ${
                  pulse.highlightedKey === `vid:${v.key}`
                    ? "bg-emerald-500/15 ring-1 ring-emerald-400/50"
                    : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        v.platform === "TT" ? "bg-sky-400/90" : "bg-pink-400/90"
                      }`}
                    />
                    <span className="truncate text-[11px] font-medium text-slate-200">
                      {v.handle.replace(/^@/, "")}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {v.timeBaku}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 tabular-nums text-[12px]">
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    <Eye className="h-3 w-3 text-slate-500" />
                    <span className="font-semibold text-slate-100">
                      <AnimatedNumber value={v.views} delta={vwDelta} />
                    </span>
                    <DeltaPill delta={vwDelta} />
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    <Heart className="h-3 w-3 text-rose-400/80" />
                    <span className="font-semibold text-slate-100">
                      <AnimatedNumber value={v.likes} delta={lkDelta} />
                    </span>
                    <DeltaPill delta={lkDelta} />
                  </span>
                  {(() => {
                    const ch = v.platform === "TT" ? "TIKTOK" : "INSTAGRAM_REELS";
                    const ackKey = `${v.handle}:${ch}:${roadmap.baku_today}:${v.timeBaku}`;
                    const ackEntry = v.platform === "TT" ? roadmap.tt_comment_acks?.[ackKey] : undefined;
                    const own = v.platform === "TT" ? (ackEntry?.own_replies ?? 0) : 0;
                    const threadCount = v.platform === "TT" ? (ackEntry?.threads?.length ?? 0) : 0;
                    const displayComments =
                      v.platform === "TT"
                        ? Math.max(threadCount, Number(v.comments || 0) - own)
                        : Math.max(0, Number(v.comments || 0));
                    if (displayComments <= 0) return null;
                    const titleText =
                      own > 0
                        ? `${displayComments} izləyici şərhi (${own} öz cavabın çıxılıb)`
                        : "Şərhə bax və cavabla";
                    return v.postUrl ? (
                      <a
                        href={v.postUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={titleText}
                        className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 transition"
                      >
                        <MessageCircle className="h-3 w-3" />
                        <span className="font-semibold">{displayComments}</span>
                      </a>
                    ) : (
                      <span title={titleText} className="inline-flex items-center gap-1 text-amber-300">
                        <MessageCircle className="h-3 w-3" />
                        <span className="font-semibold">{displayComments}</span>
                      </span>
                    );
                  })()}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lastUpdatedLabel && (
        <div className="text-center font-mono text-[10px] text-slate-600">
          {lastUpdatedLabel}
        </div>
      )}

      <button
        type="button"
        onClick={scrollToCommentTasksPanel}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 transition"
      >
        <MessageCircle className="h-3.5 w-3.5" />
        <span>
          {todayPendingCount > 0
            ? `Bugünkü Şərhlər (${todayPendingCount})`
            : "Bugünkü Şərhlər"}
        </span>
      </button>
    </div>
  );
}

export function OlderVideosRailCard({
  pulse,
}: {
  pulse: ReturnType<typeof useLiveStatsPulse>;
}) {
  const { roadmap } = pulse;
  const { olderPendingCount } = usePendingCommentCounts(roadmap);

  if (!roadmap) return null;
  const items = (roadmap.top_older_publications ?? []).slice(0, 3);
  const hasDelta = Boolean(roadmap.older_top_has_delta);

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-obsidian-900/60 backdrop-blur-md p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
          Köhnə Videolar
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
            hasDelta
              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/25"
              : "bg-white/[0.05] text-slate-400 border border-white/[0.08]"
          }`}
          title={
            hasDelta
              ? "Bu gün ən çox yeni artım alan Top 3 köhnə video"
              : "Gündəlik baza bu gün yaradıldı — artım növbəti yeniləmədən hesablanacaq"
          }
        >
          {hasDelta ? "Top 3 · Bugün +" : "Top 3 · Cəmi"}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="py-1 text-[11px] leading-relaxed text-slate-500">
          Köhnə video statistikası hələ yoxdur.
        </p>
      ) : (
        <div className="divide-y divide-white/[0.06] overflow-x-hidden">
          {items.map((v, idx) => {
            const isTT = String(v.channel || "").toUpperCase().includes("TIKTOK");
            const ackKey = `${v.account_handle}:${v.channel}:${v.date_baku}:${v.time_baku}`;
            const ackEntry = isTT ? roadmap.tt_comment_acks?.[ackKey] : undefined;
            const ownReplies = isTT ? (ackEntry?.own_replies ?? 0) : 0;
            const threadCount = isTT ? (ackEntry?.threads?.length ?? 0) : 0;
            const pendingForVideo = isTT
              ? Math.max(0, Number(v.comments || 0) - (ackEntry?.acked_total ?? 0))
              : 0;
            const displayComments = isTT
              ? Math.max(threadCount, Number(v.comments || 0) - ownReplies)
              : Math.max(0, Number(v.comments || 0));
            const seenDelta = pulse.olderSeenDeltas[ackKey];
            const rawCmDelta = seenDelta
              ? seenDelta.comments
              : typeof v.comments_delta === "number" && v.comments_delta > 0
                ? v.comments_delta
                : 0;
            const vwDelta = seenDelta
              ? seenDelta.views
              : typeof v.views_delta === "number" && v.views_delta > 0
                ? v.views_delta
                : 0;
            const lkDelta = seenDelta
              ? seenDelta.likes
              : typeof v.likes_delta === "number" && v.likes_delta > 0
                ? v.likes_delta
                : 0;
            const cmDelta = isTT
              ? Math.min(rawCmDelta, pendingForVideo)
              : 0;
            return (
              <div
                key={`old-${v.account_handle}-${v.channel}-${v.date_baku}-${idx}`}
                className="py-2 first:pt-1 last:pb-1 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isTT ? "bg-sky-400/90" : "bg-pink-400/90"
                      }`}
                    />
                    <span className="truncate text-[11px] font-medium text-slate-200">
                      {v.account_handle.replace(/^@/, "")}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {v.date_baku.slice(5)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 tabular-nums text-[11px]">
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    <Eye className="h-3 w-3 text-slate-500" />
                    <span className="font-semibold text-slate-100">{v.views}</span>
                    {vwDelta > 0 && (
                      <span className="text-[10px] font-semibold text-emerald-300">+{vwDelta}</span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    <Heart className="h-3 w-3 text-rose-400/80" />
                    <span className="font-semibold text-slate-100">{v.likes}</span>
                    {lkDelta > 0 && (
                      <span className="text-[10px] font-semibold text-emerald-300">+{lkDelta}</span>
                    )}
                  </span>
                  {displayComments > 0 ? (
                    v.post_url ? (
                      <a
                        href={v.post_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          ownReplies > 0
                            ? `${displayComments} izləyici şərhi (${ownReplies} öz cavabın çıxılıb)`
                            : undefined
                        }
                        className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200"
                      >
                        <MessageCircle className="h-3 w-3" />
                        <span className="font-semibold">{displayComments}</span>
                        {cmDelta > 0 && (
                          <span className="text-[10px] text-emerald-300">+{cmDelta}</span>
                        )}
                      </a>
                    ) : (
                      <span
                        title={
                          ownReplies > 0
                            ? `${displayComments} izləyici şərhi (${ownReplies} öz cavabın çıxılıb)`
                            : undefined
                        }
                        className="inline-flex items-center gap-1 text-amber-300"
                      >
                        <MessageCircle className="h-3 w-3" />
                        <span className="font-semibold">{displayComments}</span>
                        {cmDelta > 0 && (
                          <span className="text-[10px] text-emerald-300">+{cmDelta}</span>
                        )}
                      </span>
                    )
                  ) : (
                    <span className="text-[10px] text-slate-600">—</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        onClick={scrollToCommentTasksPanel}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 transition"
      >
        <MessageCircle className="h-3.5 w-3.5" />
        <span>
          {olderPendingCount > 0
            ? `Köhnə Şərhlər (${olderPendingCount})`
            : "Köhnə Şərhlər"}
        </span>
      </button>
    </div>
  );
}

/**
 * Compact combined widget kept for narrow viewports (< 2xl) and unit tests.
 */
export function LiveStatsPulseWidget({
  initialRoadmap,
}: {
  initialRoadmap: GrowthRoadmapPayload | null;
}) {
  const pulse = useLiveStatsPulse(initialRoadmap);
  const {
    roadmap,
    refreshing,
    lastUpdatedLabel,
    notices,
    followerDeltas,
    viewDeltas,
    likeDeltas,
    handleByNiche,
    todayStats,
    totals,
    handleRefresh,
    handleAcknowledgeNotices,
  } = pulse;

  if (!roadmap) return null;

  return (
    <section className="exec-card border-slate-800/90 bg-gradient-to-br from-obsidian-900/95 via-obsidian-900 to-obsidian-950 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-gold-500/35 bg-gold-500/15 text-gold-300">
            <Eye className="h-3.5 w-3.5" />
          </div>
          <h2 className="text-sm font-bold text-slate-100">
            Bugünkü Canlı Statistika &amp; Takipçilər
          </h2>
          {notices.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300 animate-pulse">
              <Bell className="h-2.5 w-2.5" />
              {notices.length} yeni dəyişiklik
            </span>
          )}
          {lastUpdatedLabel && (
            <span className="text-[11px] font-mono text-slate-500">
              Yeniləndi: {lastUpdatedLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-obsidian-950 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-gold-400/50 hover:text-gold-200 transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
            <span>Yenilə</span>
          </button>
          <Link
            href="/analytics"
            className="text-[11px] font-semibold text-gold-300 hover:text-gold-200"
          >
            Tam analitika →
          </Link>
        </div>
      </div>

      {notices.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px]">
          <Bell className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
            {notices.slice(0, 6).map((n) => {
              const unit =
                n.kind === "views"
                  ? "baxış"
                  : n.kind === "likes"
                    ? "layk"
                    : "takipçi";
              const sign = n.delta > 0 ? `+${n.delta}` : `${n.delta}`;
              return (
                <span
                  key={n.id}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${
                    n.delta > 0
                      ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-200"
                      : "border-rose-500/40 bg-rose-500/20 text-rose-200"
                  }`}
                >
                  <span>{n.label}:</span>
                  <span className="font-mono font-bold">
                    {sign} {unit}
                  </span>
                </span>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleAcknowledgeNotices}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-obsidian-950/70 px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:text-slate-100"
            title="Bildirişləri oxundu kimi işarələ"
          >
            <X className="h-3 w-3" />
            <span>Bağla</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-semibold uppercase tracking-wide">
              Bugünkü Videolar (Baxış &amp; Layk)
            </span>
            <span className="font-mono text-slate-300">
              Cəmi: {totals.views.toLocaleString("en-US")} baxış •{" "}
              {totals.likes.toLocaleString("en-US")} layk
            </span>
          </div>

          {todayStats.length === 0 ? (
            <div className="rounded-xl border border-slate-800/80 bg-obsidian-950/70 px-3.5 py-4 text-xs text-slate-400">
              Bu gün hələ video paylaşılmayıb.
            </div>
          ) : (
            <div className="space-y-1.5">
              {todayStats.map((v) => {
                const vwDelta = viewDeltas[v.key];
                const lkDelta = likeDeltas[v.key];
                return (
                  <div
                    key={v.key}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                      vwDelta || lkDelta
                        ? "border-emerald-500/40 bg-emerald-500/5"
                        : "border-slate-800/80 bg-obsidian-950/75"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          v.platform === "TT"
                            ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                            : "bg-pink-500/20 text-pink-300 border border-pink-500/30"
                        }`}
                      >
                        {v.platform}
                      </span>
                      <span className="font-mono font-semibold text-slate-200 truncate">
                        {v.handle}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {v.timeBaku}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 font-mono">
                      <span className="inline-flex items-center gap-1 text-slate-200">
                        <Eye className="h-3.5 w-3.5 text-gold-300" />
                        <span className="font-bold">
                          {v.views.toLocaleString("en-US")}
                        </span>
                        <DeltaPill delta={vwDelta} />
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-200">
                        <Heart className="h-3.5 w-3.5 text-rose-400" />
                        <span className="font-bold">
                          {v.likes.toLocaleString("en-US")}
                        </span>
                        <DeltaPill delta={lkDelta} />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide">
              <Users className="h-3 w-3 text-gold-300" />
              Takipçi Sayı (IG / TT)
            </span>
          </div>

          <div className="space-y-1.5">
            {ACCOUNT_META.map((meta) => {
              const ig = roadmap.ig_account_insights?.[meta.niche];
              const tt = roadmap.tiktok_account_insights?.[meta.niche];
              const igDelta = followerDeltas[`${meta.niche}:IG`];
              const ttDelta = followerDeltas[`${meta.niche}:TT`];
              const igWeek = ig?.follows_7d ?? 0;

              return (
                <div
                  key={meta.niche}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                    igDelta || ttDelta
                      ? "border-emerald-500/40 bg-emerald-500/5"
                      : "border-slate-800/80 bg-obsidian-950/75"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-200 leading-tight">
                      {meta.label}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 truncate">
                      {handleByNiche[meta.niche] ?? meta.defaultHandle}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <div className="flex items-center gap-1 rounded-lg border border-pink-500/25 bg-pink-500/10 px-2 py-0.5 text-pink-200">
                      <span className="text-[10px] opacity-80">IG</span>
                      <span className="font-bold">
                        {typeof ig?.followers_count === "number"
                          ? ig.followers_count.toLocaleString("en-US")
                          : "—"}
                      </span>
                      {igDelta ? (
                        <DeltaPill delta={igDelta} />
                      ) : igWeek > 0 ? (
                        <span className="text-[10px] text-emerald-300">
                          +{igWeek}h
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-sky-200">
                      <span className="text-[10px] opacity-80">TT</span>
                      <span className="font-bold">
                        {typeof tt?.follower_count === "number"
                          ? tt.follower_count.toLocaleString("en-US")
                          : "—"}
                      </span>
                      <DeltaPill delta={ttDelta} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
