import { ACTIVE_CHANNEL_NICHES, CHANNEL_ACCOUNT_HANDLES } from "@/lib/niche-router";
import type {
  ActiveChannelNiche,
  BayesianHourScore,
  ChannelCadenceItem,
  GrowthPhase,
  GrowthPlanConfig,
  GrowthRoadmapPayload,
  RecommendedSlot,
} from "@/lib/types";

export const BAYESIAN_PRIOR_WEIGHT = 10;

export const BAKU_HOURLY_PRIORS: Record<number, number> = {
  0: 15,
  1: 15,
  2: 15,
  3: 15,
  4: 15,
  5: 15,
  6: 15,
  7: 15,
  8: 15,
  9: 35,
  10: 50,
  11: 50,
  12: 70,
  13: 70,
  14: 50,
  15: 50,
  16: 50,
  17: 50,
  18: 75,
  19: 90,
  20: 90,
  21: 90,
  22: 75,
  23: 35,
};

export const NICHE_COLD_START_MEDIANS: Record<ActiveChannelNiche, number> = {
  LUXURY: 800,
  GENERAL: 2200,
  AFFORDABLE: 4500,
};

const NICHE_TIE_ORDER: Record<ActiveChannelNiche, number> = {
  AFFORDABLE: 0,
  GENERAL: 1,
  LUXURY: 2,
};

export interface BakuDateParts {
  date_baku: string;
  hour_baku: number;
  minute_baku: number;
  iso_baku: string;
  week_start_baku: string;
}

export function getBakuDateParts(date: Date = new Date()): BakuDateParts {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Baku",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = Number(get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(get("minute"));
  const second = get("second");
  const dateBaku = `${year}-${month}-${day}`;
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");

  // Compute Monday of the current Baku week using UTC math on YYYY-MM-DD
  const utcDay = new Date(`${dateBaku}T00:00:00Z`);
  const dow = utcDay.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  utcDay.setUTCDate(utcDay.getUTCDate() + diffToMon);
  const weekStartBaku = utcDay.toISOString().slice(0, 10);

  return {
    date_baku: dateBaku,
    hour_baku: hour,
    minute_baku: minute,
    iso_baku: `${dateBaku}T${hh}:${mm}:${second}+04:00`,
    week_start_baku: weekStartBaku,
  };
}

export function addDaysToBakuDate(dateBaku: string, days: number): string {
  const d = new Date(`${dateBaku}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function normalizeActiveNiche(raw: string | null | undefined): ActiveChannelNiche {
  const upper = String(raw || "").trim().toUpperCase();
  if (upper === "LUXURY") return "LUXURY";
  if (upper === "AFFORDABLE") return "AFFORDABLE";
  return "GENERAL";
}

export function deriveGrowthPhase(daysSinceStart: number): GrowthPhase {
  if (daysSinceStart <= 14) return "WARMUP_14D";
  if (daysSinceStart <= 30) return "CONSISTENCY_30D";
  if (daysSinceStart <= 60) return "SCALE_60D";
  return "FUNNEL_90D";
}

export function resolveDailyListingCap(
  daysSinceStart: number,
  overrideCap: number | null | undefined
): number {
  if (typeof overrideCap === "number" && Number.isFinite(overrideCap) && overrideCap >= 1) {
    return Math.min(6, Math.round(overrideCap));
  }
  if (daysSinceStart <= 7) return 1;
  if (daysSinceStart <= 14) return 2;
  return 3;
}

export function normalizeGrowthPlanConfig(
  raw: Record<string, unknown> | null | undefined,
  earliestPublishedAt?: string | null,
  now: Date = new Date()
): GrowthPlanConfig {
  const startedAt =
    typeof raw?.started_at === "string" && raw.started_at.trim()
      ? raw.started_at
      : earliestPublishedAt || now.toISOString();

  const startMs = Date.parse(startedAt);
  const daysSinceStart = Number.isFinite(startMs)
    ? Math.max(1, Math.floor((now.getTime() - startMs) / 86_400_000) + 1)
    : 1;

  const capOverride =
    typeof raw?.daily_listing_cap_override === "number" &&
    Number.isFinite(raw.daily_listing_cap_override) &&
    raw.daily_listing_cap_override >= 1
      ? Math.min(6, Math.round(raw.daily_listing_cap_override))
      : null;

  const autoCap = resolveDailyListingCap(daysSinceStart, capOverride);

  return {
    started_at: startedAt,
    daily_listing_cap_override: capOverride,
    weekly_video_target:
      typeof raw?.weekly_video_target === "number" && raw.weekly_video_target >= 1
        ? Math.round(raw.weekly_video_target)
        : autoCap * 7,
    monthly_view_target:
      typeof raw?.monthly_view_target === "number" && raw.monthly_view_target >= 100
        ? Math.round(raw.monthly_view_target)
        : 10000,
    monthly_lead_target:
      typeof raw?.monthly_lead_target === "number" && raw.monthly_lead_target >= 1
        ? Math.round(raw.monthly_lead_target)
        : 5,
    telegram_reminders_enabled:
      typeof raw?.telegram_reminders_enabled === "boolean"
        ? raw.telegram_reminders_enabled
        : true,
    last_social_digest_date:
      typeof raw?.last_social_digest_date === "string"
        ? raw.last_social_digest_date
        : null,
  };
}

export interface HourlyPerfRow {
  baku_hour: number;
  target_niche: string;
  channel: string;
  post_count: number;
  avg_views: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeBayesianHourScores(
  rows: HourlyPerfRow[],
  priorWeight: number = BAYESIAN_PRIOR_WEIGHT
): BayesianHourScore[] {
  const byHour = new Map<
    number,
    { count: number; weightedNormSum: number; weightedViewsSum: number }
  >();

  for (const r of rows) {
    const h = Number(r.baku_hour);
    const cnt = Number(r.post_count || 0);
    if (!Number.isInteger(h) || h < 0 || h > 23 || cnt <= 0) continue;

    const niche = normalizeActiveNiche(r.target_niche);
    const median = NICHE_COLD_START_MEDIANS[niche] || 2200;
    const avgViews = Math.max(0, Number(r.avg_views || 0));
    const normScore = clamp((avgViews / median) * 50, 0, 100);

    const prev = byHour.get(h) || { count: 0, weightedNormSum: 0, weightedViewsSum: 0 };
    byHour.set(h, {
      count: prev.count + cnt,
      weightedNormSum: prev.weightedNormSum + normScore * cnt,
      weightedViewsSum: prev.weightedViewsSum + avgViews * cnt,
    });
  }

  const result: BayesianHourScore[] = [];
  for (let h = 0; h < 24; h++) {
    const prior = BAKU_HOURLY_PRIORS[h] ?? 35;
    const agg = byHour.get(h);
    const nReal = agg?.count ?? 0;
    const realMean = nReal > 0 ? agg!.weightedNormSum / nReal : 0;
    const avgViews = nReal > 0 ? agg!.weightedViewsSum / nReal : 0;
    const bayesian = (prior * priorWeight + realMean * nReal) / (priorWeight + nReal);

    result.push({
      hour_baku: h,
      prior_score: prior,
      real_mean: Number(realMean.toFixed(1)),
      sample_count: nReal,
      avg_views: Math.round(avgViews),
      bayesian_score: Number(bayesian.toFixed(1)),
    });
  }

  return result;
}

export interface RoadmapPublicationInput {
  listing_id?: string | null;
  channel?: string | null;
  channel_niche?: string | null;
  target_account_handle?: string | null;
  published_at?: string | null;
  status?: string | null;
  views_count?: number | null;
}

export function buildHourlyPerfFromPublications(
  publications: RoadmapPublicationInput[]
): HourlyPerfRow[] {
  const buckets = new Map<
    string,
    { hour: number; niche: ActiveChannelNiche; channel: string; count: number; viewsSum: number }
  >();

  for (const p of publications) {
    if (p.status !== "PUBLISHED" || !p.published_at) continue;
    const dt = new Date(p.published_at);
    if (Number.isNaN(dt.getTime())) continue;
    const { hour_baku } = getBakuDateParts(dt);
    const niche = normalizeActiveNiche(p.channel_niche);
    const channel = p.channel === "TIKTOK" ? "TIKTOK" : "INSTAGRAM_REELS";
    const key = `${hour_baku}|${niche}|${channel}`;
    const prev = buckets.get(key) || {
      hour: hour_baku,
      niche,
      channel,
      count: 0,
      viewsSum: 0,
    };
    buckets.set(key, {
      ...prev,
      count: prev.count + 1,
      viewsSum: prev.viewsSum + Math.max(0, Number(p.views_count || 0)),
    });
  }

  return Array.from(buckets.values()).map((b) => ({
    baku_hour: b.hour,
    target_niche: b.niche,
    channel: b.channel,
    post_count: b.count,
    avg_views: b.count > 0 ? b.viewsSum / b.count : 0,
  }));
}

export function buildGrowthRoadmapPayload(params: {
  now?: Date;
  growthPlanRaw?: Record<string, unknown> | null;
  publications: RoadmapPublicationInput[];
  hourlyRows?: HourlyPerfRow[];
  readyDraftsByNiche: Record<ActiveChannelNiche, number>;
  leads30d: number;
  channelHandles?: Partial<Record<ActiveChannelNiche, string>>;
}): GrowthRoadmapPayload {
  const now = params.now ?? new Date();
  const bakuNow = getBakuDateParts(now);

  const publishedRows = params.publications.filter(
    (p) => p.status === "PUBLISHED" && Boolean(p.published_at)
  );
  const earliestPub = publishedRows
    .map((p) => p.published_at!)
    .sort((a, b) => a.localeCompare(b))[0] || null;

  const config = normalizeGrowthPlanConfig(params.growthPlanRaw, earliestPub, now);
  const startMs = Date.parse(config.started_at);
  const daysSinceStart = Number.isFinite(startMs)
    ? Math.max(1, Math.floor((now.getTime() - startMs) / 86_400_000) + 1)
    : 1;

  const phase = deriveGrowthPhase(daysSinceStart);
  const dailyCap = resolveDailyListingCap(daysSinceStart, config.daily_listing_cap_override);

  const hourlyRows = params.hourlyRows ?? buildHourlyPerfFromPublications(publishedRows);
  const hourlyScores = computeBayesianHourScores(hourlyRows);

  const todayListingsSet = new Set<string>();
  const completedPlatformsTodayByNiche: Record<ActiveChannelNiche, Set<"INSTAGRAM_REELS" | "TIKTOK">> = {
    AFFORDABLE: new Set(),
    GENERAL: new Set(),
    LUXURY: new Set(),
  };
  const postsThisWeekByNiche: Record<ActiveChannelNiche, number> = {
    AFFORDABLE: 0,
    GENERAL: 0,
    LUXURY: 0,
  };

  let videosThisWeek = 0;
  let videos30d = 0;
  let views30d = 0;
  const cutoff30d = addDaysToBakuDate(bakuNow.date_baku, -30);

  const cadenceMap = new Map<
    string,
    {
      niche: ActiveChannelNiche;
      channel: "INSTAGRAM_REELS" | "TIKTOK";
      weekCount: number;
      totalCount: number;
      totalViews: number;
      hourViews: Map<number, { sum: number; cnt: number }>;
    }
  >();

  for (const niche of ACTIVE_CHANNEL_NICHES) {
    for (const ch of ["INSTAGRAM_REELS", "TIKTOK"] as const) {
      cadenceMap.set(`${niche}|${ch}`, {
        niche,
        channel: ch,
        weekCount: 0,
        totalCount: 0,
        totalViews: 0,
        hourViews: new Map(),
      });
    }
  }

  for (const p of publishedRows) {
    const dt = new Date(p.published_at!);
    if (Number.isNaN(dt.getTime())) continue;
    const pBaku = getBakuDateParts(dt);
    const niche = normalizeActiveNiche(p.channel_niche);
    const ch: "INSTAGRAM_REELS" | "TIKTOK" = p.channel === "TIKTOK" ? "TIKTOK" : "INSTAGRAM_REELS";
    const views = Math.max(0, Number(p.views_count || 0));

    if (pBaku.date_baku === bakuNow.date_baku) {
      if (p.listing_id) todayListingsSet.add(p.listing_id);
      completedPlatformsTodayByNiche[niche].add(ch);
    }
    if (pBaku.date_baku >= bakuNow.week_start_baku) {
      videosThisWeek += 1;
      postsThisWeekByNiche[niche] += 1;
    }
    if (pBaku.date_baku >= cutoff30d) {
      videos30d += 1;
      views30d += views;
    }

    const cad = cadenceMap.get(`${niche}|${ch}`)!;
    if (pBaku.date_baku >= bakuNow.week_start_baku) cad.weekCount += 1;
    cad.totalCount += 1;
    cad.totalViews += views;
    const hv = cad.hourViews.get(pBaku.hour_baku) || { sum: 0, cnt: 0 };
    cad.hourViews.set(pBaku.hour_baku, { sum: hv.sum + views, cnt: hv.cnt + 1 });
  }

  const topGlobalHours = [...hourlyScores]
    .sort((a, b) => b.bayesian_score - a.bayesian_score || b.hour_baku - a.hour_baku)
    .map((h) => h.hour_baku);

  const handles: Record<ActiveChannelNiche, string> = {
    AFFORDABLE: params.channelHandles?.AFFORDABLE || CHANNEL_ACCOUNT_HANDLES.AFFORDABLE,
    GENERAL: params.channelHandles?.GENERAL || CHANNEL_ACCOUNT_HANDLES.GENERAL,
    LUXURY: params.channelHandles?.LUXURY || CHANNEL_ACCOUNT_HANDLES.LUXURY,
  };

  const channelCadence: ChannelCadenceItem[] = Array.from(cadenceMap.values()).map((c) => {
    let bestHour = topGlobalHours[0] ?? 19;
    let bestScore = -1;
    for (const [hr, hv] of c.hourViews.entries()) {
      const avg = hv.cnt > 0 ? hv.sum / hv.cnt : 0;
      if (c.totalCount >= 5 && avg > bestScore) {
        bestScore = avg;
        bestHour = hr;
      }
    }
    return {
      niche: c.niche,
      account_handle: handles[c.niche],
      channel: c.channel,
      posts_this_week: c.weekCount,
      posts_total: c.totalCount,
      total_views: c.totalViews,
      avg_views: c.totalCount > 0 ? Math.round(c.totalViews / c.totalCount) : 0,
      best_baku_hour: bestHour,
    };
  });

  const publishedTodayListings = todayListingsSet.size;
  const remainingTodayListings = Math.max(0, dailyCap - publishedTodayListings);

  // Rolling 7-day deterministic slot planner
  const simWeekCounts: Record<ActiveChannelNiche, number> = { ...postsThisWeekByNiche };
  const rolling7dSlots: RecommendedSlot[] = [];

  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const dateBaku = addDaysToBakuDate(bakuNow.date_baku, dayOffset);
    const isToday = dayOffset === 0;
    const slotsForDay = isToday ? remainingTodayListings : dailyCap;

    if (isToday && slotsForDay === 0) {
      continue;
    }

    const candidateHours = isToday
      ? topGlobalHours.filter((h) => h >= bakuNow.hour_baku)
      : topGlobalHours;
    const hoursPool = candidateHours.length > 0 ? candidateHours : topGlobalHours;

    for (let s = 0; s < slotsForDay; s++) {
      const chosenNiche = [...ACTIVE_CHANNEL_NICHES].sort((a, b) => {
        const aHasDraft = (params.readyDraftsByNiche[a] || 0) > 0 ? 0 : 1;
        const bHasDraft = (params.readyDraftsByNiche[b] || 0) > 0 ? 0 : 1;
        if (aHasDraft !== bHasDraft) return aHasDraft - bHasDraft;
        if (simWeekCounts[a] !== simWeekCounts[b]) return simWeekCounts[a] - simWeekCounts[b];
        return NICHE_TIE_ORDER[a] - NICHE_TIE_ORDER[b];
      })[0];

      simWeekCounts[chosenNiche] += 2; // 2 platforms per listing
      const hour = hoursPool[s % hoursPool.length] ?? 19;
      const draftsCount = params.readyDraftsByNiche[chosenNiche] || 0;
      const completedToday = isToday
        ? Array.from(completedPlatformsTodayByNiche[chosenNiche])
        : [];
      const remainingPlatforms = (["INSTAGRAM_REELS", "TIKTOK"] as const).filter(
        (ch) => !completedToday.includes(ch)
      );

      rolling7dSlots.push({
        date_baku: dateBaku,
        time_baku: `${String(hour).padStart(2, "0")}:00`,
        hour_baku: hour,
        niche: chosenNiche,
        account_handle: handles[chosenNiche],
        platforms_remaining: remainingPlatforms,
        platforms_completed: completedToday,
        ready_drafts_count: draftsCount,
        needs_draft: draftsCount === 0,
        is_today: isToday,
        reason:
          publishedRows.length < 10
            ? `Bakı pik saatı (${String(hour).padStart(2, "0")}:00) • Həftəlik balans`
            : `Bayesian lider saat (${String(hour).padStart(2, "0")}:00) • Real performans`,
      });
    }
  }

  const todayNextSlot = rolling7dSlots.find((s) => s.is_today) || null;

  return {
    baku_now_iso: bakuNow.iso_baku,
    baku_today: bakuNow.date_baku,
    baku_hour: bakuNow.hour_baku,
    days_since_start: daysSinceStart,
    phase,
    daily_listing_cap: dailyCap,
    published_today_listings: publishedTodayListings,
    remaining_today_listings: remainingTodayListings,
    config,
    milestones: {
      videos_this_week: videosThisWeek,
      weekly_video_target: config.weekly_video_target,
      videos_30d: videos30d,
      views_30d: views30d,
      monthly_view_target: config.monthly_view_target,
      leads_30d: params.leads30d,
      monthly_lead_target: config.monthly_lead_target,
      total_published_all_time: publishedRows.length,
    },
    ready_drafts_by_niche: params.readyDraftsByNiche,
    hourly_scores: hourlyScores,
    channel_cadence: channelCadence,
    today_next_slot: todayNextSlot,
    rolling_7d_slots: rolling7dSlots,
  };
}

export function formatGrowthContextForAdvisor(payload: GrowthRoadmapPayload): string {
  const top3Hours = [...payload.hourly_scores]
    .sort((a, b) => b.bayesian_score - a.bayesian_score)
    .slice(0, 3)
    .map((h) => `${String(h.hour_baku).padStart(2, "0")}:00(${h.bayesian_score})`)
    .join(", ");

  const nextCue = payload.today_next_slot
    ? `${payload.today_next_slot.time_baku} ${payload.today_next_slot.account_handle} (${payload.today_next_slot.platforms_remaining.join("+")})`
    : "Bu gün üçün limit tamamlanıb";

  return [
    `GROWTH_ROADMAP (Baku ${payload.baku_today} ${String(payload.baku_hour).padStart(2, "0")}:00):`,
    `Phase=${payload.phase} (Day ${payload.days_since_start}), DailyCap=${payload.daily_listing_cap}, RemainingToday=${payload.remaining_today_listings}.`,
    `30d=${payload.milestones.videos_30d} posts / ${payload.milestones.views_30d} views (target ${payload.milestones.monthly_view_target}) / ${payload.milestones.leads_30d} leads.`,
    `TopBayesianBakuHours=${top3Hours}. NextSlot=${nextCue}.`,
  ].join(" ");
}
