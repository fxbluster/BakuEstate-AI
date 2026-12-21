"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Eye,
  Heart,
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
}

export interface StatDeltaNotice {
  id: string;
  label: string;
  delta: number;
  kind: "views" | "likes" | "followers";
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
  for (const v of roadmap.today_publications_stats ?? []) {
    const key = `${v.account_handle}:${v.channel}:${v.time_baku}`;
    videoViews[key] = (videoViews[key] ?? 0) + Number(v.views || 0);
    videoLikes[key] = (videoLikes[key] ?? 0) + Number(v.likes || 0);
  }

  return {
    savedAt: new Date().toISOString(),
    followers,
    videoViews,
    videoLikes,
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
  handleByNiche: Record<string, string>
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
      });
    }
  }

  return { notices, followerDeltas, viewDeltas, likeDeltas };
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
  const initializedRef = useRef(false);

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
      const computed = computeDeltas(prev, curr, handleByNiche);
      setNotices(computed.notices);
      setFollowerDeltas(computed.followerDeltas);
      setViewDeltas(computed.viewDeltas);
      setLikeDeltas(computed.likeDeltas);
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
    if (!roadmap) return;
    writeBaseline(extractSnapshot(roadmap));
    setNotices([]);
    setFollowerDeltas({});
    setViewDeltas({});
    setLikeDeltas({});
  }, [roadmap]);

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
    followerDeltas,
    viewDeltas,
    likeDeltas,
    handleByNiche,
    todayStats,
    totals,
    handleRefresh,
    handleAcknowledgeNotices,
  };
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
    <div className="exec-card border-slate-800/90 bg-obsidian-900/90 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Users className="h-3.5 w-3.5 shrink-0 text-gold-300" />
          <h3 className="text-xs font-bold text-slate-100 truncate">Takipçilər</h3>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={handleRefresh}
          title="Yenilə (sıfır AI xərci)"
          className="rounded-md border border-slate-700/80 bg-obsidian-950 p-1 text-slate-300 hover:border-gold-400/50 hover:text-gold-200 transition disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {folNotices.length > 0 && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2 space-y-1 text-[10px]">
          <div className="flex items-center justify-between gap-1 text-emerald-300 font-bold">
            <span className="inline-flex items-center gap-1">
              <Bell className="h-2.5 w-2.5 animate-pulse" />
              {folNotices.length} yenilik
            </span>
            <button
              type="button"
              onClick={handleAcknowledgeNotices}
              className="text-slate-400 hover:text-slate-100"
              title="Bildirişləri bağla"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          {folNotices.slice(0, 3).map((n) => (
            <div key={n.id} className="font-mono text-emerald-200 truncate">
              {n.label}: {n.delta > 0 ? `+${n.delta}` : n.delta}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {ACCOUNT_META.map((meta) => {
          const ig = roadmap.ig_account_insights?.[meta.niche];
          const tt = roadmap.tiktok_account_insights?.[meta.niche];
          const igDelta = followerDeltas[`${meta.niche}:IG`];
          const ttDelta = followerDeltas[`${meta.niche}:TT`];
          const igWeek = ig?.follows_7d ?? 0;

          return (
            <div
              key={meta.niche}
              className={`rounded-xl border p-2.5 space-y-1.5 transition ${
                igDelta || ttDelta
                  ? "border-emerald-500/45 bg-emerald-500/10"
                  : "border-slate-800/80 bg-obsidian-950/75"
              }`}
            >
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-slate-100 leading-tight">
                  {meta.label}
                </div>
                <div className="font-mono text-[10px] text-slate-500 truncate">
                  {handleByNiche[meta.niche] ?? meta.defaultHandle}
                </div>
              </div>

              <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                <span className="text-[10px] text-pink-300 font-semibold">IG</span>
                <div className="flex items-center gap-1">
                  <span className="font-bold text-slate-100">
                    {typeof ig?.followers_count === "number"
                      ? ig.followers_count.toLocaleString("en-US")
                      : "—"}
                  </span>
                  {igDelta ? (
                    <DeltaPill delta={igDelta} />
                  ) : igWeek > 0 ? (
                    <span className="text-[9px] text-emerald-300">+{igWeek}h</span>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                <span className="text-[10px] text-sky-300 font-semibold">TT</span>
                <div className="flex items-center gap-1">
                  <span className="font-bold text-slate-100">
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

      <Link
        href="/analytics"
        className="block text-center text-[10px] font-semibold text-gold-300 hover:text-gold-200 pt-0.5"
      >
        Analitikada bax →
      </Link>
    </div>
  );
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
  if (!roadmap) return null;
  const vidNotices = notices.filter((n) => n.kind === "views" || n.kind === "likes");

  return (
    <div className="exec-card border-slate-800/90 bg-obsidian-900/90 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Eye className="h-3.5 w-3.5 shrink-0 text-gold-300" />
          <h3 className="text-xs font-bold text-slate-100 truncate">
            Bugünkü Videolar
          </h3>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={handleRefresh}
          title="Yenilə (sıfır AI xərci)"
          className="rounded-md border border-slate-700/80 bg-obsidian-950 p-1 text-slate-300 hover:border-gold-400/50 hover:text-gold-200 transition disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
        <div className="rounded-lg border border-slate-800/80 bg-obsidian-950/80 px-2 py-1.5 text-center">
          <div className="text-[9px] uppercase text-slate-500">Baxış</div>
          <div className="font-bold text-gold-200">
            {totals.views.toLocaleString("en-US")}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-obsidian-950/80 px-2 py-1.5 text-center">
          <div className="text-[9px] uppercase text-slate-500">Layk</div>
          <div className="font-bold text-rose-300">
            {totals.likes.toLocaleString("en-US")}
          </div>
        </div>
      </div>

      {vidNotices.length > 0 && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2 space-y-1 text-[10px]">
          <div className="flex items-center justify-between gap-1 text-emerald-300 font-bold">
            <span className="inline-flex items-center gap-1">
              <Bell className="h-2.5 w-2.5 animate-pulse" />
              {vidNotices.length} yenilik
            </span>
            <button
              type="button"
              onClick={handleAcknowledgeNotices}
              className="text-slate-400 hover:text-slate-100"
              title="Bildirişləri bağla"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          {vidNotices.slice(0, 4).map((n) => (
            <div key={n.id} className="font-mono text-emerald-200 truncate">
              {n.label}: {n.delta > 0 ? `+${n.delta}` : n.delta}{" "}
              {n.kind === "views" ? "baxış" : "layk"}
            </div>
          ))}
        </div>
      )}

      {todayStats.length === 0 ? (
        <div className="rounded-xl border border-slate-800/80 bg-obsidian-950/75 p-2.5 text-[11px] text-slate-400 leading-relaxed">
          Bu gün hələ video paylaşılmayıb. Video çıxanda baxış və layklar burada
          canlı görünəcək.
        </div>
      ) : (
        <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-0.5">
          {todayStats.map((v) => {
            const vwDelta = viewDeltas[v.key];
            const lkDelta = likeDeltas[v.key];
            return (
              <div
                key={v.key}
                className={`rounded-xl border p-2.5 space-y-1.5 text-[11px] transition ${
                  vwDelta || lkDelta
                    ? "border-emerald-500/45 bg-emerald-500/10"
                    : "border-slate-800/80 bg-obsidian-950/75"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                      v.platform === "TT"
                        ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                        : "bg-pink-500/20 text-pink-300 border border-pink-500/30"
                    }`}
                  >
                    {v.platform}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {v.timeBaku}
                  </span>
                </div>
                <div className="font-mono text-[10px] font-semibold text-slate-200 truncate">
                  {v.handle}
                </div>
                <div className="flex items-center justify-between gap-2 font-mono">
                  <span className="inline-flex items-center gap-1 text-slate-100">
                    <Eye className="h-3 w-3 text-gold-300" />
                    <span className="font-bold">
                      {v.views.toLocaleString("en-US")}
                    </span>
                    <DeltaPill delta={vwDelta} />
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-100">
                    <Heart className="h-3 w-3 text-rose-400" />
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

      {lastUpdatedLabel && (
        <div className="text-center font-mono text-[10px] text-slate-500">
          Yeniləndi: {lastUpdatedLabel}
        </div>
      )}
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
