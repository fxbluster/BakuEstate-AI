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
  likes_count?: number | null;
  comments_count?: number | null;
  shares_count?: number | null;
  hook_type?: string | null;
  duration_bucket?: string | null;
}

export function computePostingStreak(
  publishedDatesBaku: Iterable<string>,
  bakuToday: string
): number {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRe.test(bakuToday)) return 0;

  const validDates = new Set<string>();
  for (const d of publishedDatesBaku) {
    if (dateRe.test(d) && d <= bakuToday) {
      validDates.add(d);
    }
  }
  if (validDates.size === 0) return 0;

  const yesterday = addDaysToBakuDate(bakuToday, -1);
  let cursor = validDates.has(bakuToday)
    ? bakuToday
    : validDates.has(yesterday)
      ? yesterday
      : null;
  if (!cursor) return 0;

  let streak = 0;
  while (cursor && validDates.has(cursor) && streak < 3650) {
    streak += 1;
    cursor = addDaysToBakuDate(cursor, -1);
  }
  return streak;
}

export function computeEngagementHealth(
  publications: RoadmapPublicationInput[]
): NonNullable<GrowthRoadmapPayload["engagement_health"]> {
  let igViews = 0;
  let igInteractions = 0;
  let ttViews = 0;
  let ttInteractions = 0;
  let totalViews = 0;
  let totalShares = 0;

  for (const p of publications) {
    if (p.status !== "PUBLISHED") continue;
    const views = Math.max(0, Number(p.views_count || 0));
    const likes = Math.max(0, Number(p.likes_count || 0));
    const comments = Math.max(0, Number(p.comments_count || 0));
    const shares = Math.max(0, Number(p.shares_count || 0));
    const interactions = likes + comments + shares;

    totalViews += views;
    totalShares += shares;
    if (p.channel === "TIKTOK") {
      ttViews += views;
      ttInteractions += interactions;
    } else {
      igViews += views;
      igInteractions += interactions;
    }
  }

  return {
    ig_er_pct: igViews > 0 ? Number(((igInteractions / igViews) * 100).toFixed(2)) : 0,
    tiktok_er_pct: ttViews > 0 ? Number(((ttInteractions / ttViews) * 100).toFixed(2)) : 0,
    share_rate_pct: totalViews > 0 ? Number(((totalShares / totalViews) * 100).toFixed(2)) : 0,
  };
}

function summarizeAbDimension(
  publications: RoadmapPublicationInput[],
  pickKey: (p: RoadmapPublicationInput) => string | null | undefined
): {
  winner: string | null;
  breakdown: Array<{ key: string; count: number; avg_views: number; er_pct: number }>;
} {
  const groups = new Map<
    string,
    { count: number; views: number; interactions: number; weightedScore: number }
  >();

  for (const p of publications) {
    if (p.status !== "PUBLISHED") continue;
    const rawKey = (pickKey(p) || "").trim();
    if (!rawKey) continue;
    const views = Math.max(0, Number(p.views_count || 0));
    const likes = Math.max(0, Number(p.likes_count || 0));
    const comments = Math.max(0, Number(p.comments_count || 0));
    const shares = Math.max(0, Number(p.shares_count || 0));
    const interactions = likes + comments + shares;
    const weighted = views + shares * 30 + comments * 15 + likes * 5;

    const prev = groups.get(rawKey) || { count: 0, views: 0, interactions: 0, weightedScore: 0 };
    groups.set(rawKey, {
      count: prev.count + 1,
      views: prev.views + views,
      interactions: prev.interactions + interactions,
      weightedScore: prev.weightedScore + weighted,
    });
  }

  const breakdown = Array.from(groups.entries())
    .map(([key, g]) => ({
      key,
      count: g.count,
      avg_views: g.count > 0 ? Math.round(g.views / g.count) : 0,
      er_pct: g.views > 0 ? Number(((g.interactions / g.views) * 100).toFixed(2)) : 0,
      _avgWeighted: g.count > 0 ? g.weightedScore / g.count : 0,
    }))
    .sort((a, b) => b._avgWeighted - a._avgWeighted || b.avg_views - a.avg_views);

  const winner = breakdown.length >= 2 || (breakdown.length === 1 && breakdown[0].count >= 2)
    ? breakdown[0].key
    : null;

  return {
    winner,
    breakdown: breakdown.map(({ key, count, avg_views, er_pct }) => ({
      key,
      count,
      avg_views,
      er_pct,
    })),
  };
}

export function computeAbSummary(
  publications: RoadmapPublicationInput[]
): NonNullable<GrowthRoadmapPayload["ab_summary"]> {
  const hooks = summarizeAbDimension(publications, (p) => p.hook_type);
  const durations = summarizeAbDimension(publications, (p) => p.duration_bucket);
  return {
    winning_hook: hooks.winner,
    winning_duration: durations.winner,
    hook_breakdown: hooks.breakdown,
    duration_breakdown: durations.breakdown,
  };
}

export function computeSocialDiagnostics(params: {
  publishedRows: RoadmapPublicationInput[];
  leads30d: number;
  videosThisWeek: number;
  weeklyTarget: number;
  daysSinceStart: number;
}): NonNullable<GrowthRoadmapPayload["diagnostics"]> {
  const { publishedRows, leads30d, videosThisWeek, weeklyTarget, daysSinceStart } = params;
  const diagnostics: NonNullable<GrowthRoadmapPayload["diagnostics"]> = [];

  let totalViews = 0;
  let igCount = 0;
  let igViews = 0;
  let ttCount = 0;
  let ttViews = 0;

  for (const p of publishedRows) {
    const v = Math.max(0, Number(p.views_count || 0));
    totalViews += v;
    if (p.channel === "TIKTOK") {
      ttCount += 1;
      ttViews += v;
    } else {
      igCount += 1;
      igViews += v;
    }
  }

  const avgViews = publishedRows.length > 0 ? totalViews / publishedRows.length : 0;

  if (publishedRows.length < 5) {
    diagnostics.push({
      id: "cold-start",
      severity: "info",
      title: "Soyuq Start Mərhələsi (< 5 paylaşım)",
      evidence: `${publishedRows.length} paylaşım mövcuddur; alqoritm hələ auditoriyanı öyrənir.`,
      action:
        "İlk 5-10 videoda 25-35s formatı və PRICE_FIRST vs LOCATION_FIRST hook-larını Bakı pik saatlarında (19:00-21:00) test edin.",
    });
  }

  if (publishedRows.length >= 3 && avgViews < 250) {
    diagnostics.push({
      id: "low-hook-views",
      severity: "action",
      title: "İlk 2 Saniyə Zəifdir (Aşağı Baxış)",
      evidence: `Orta baxış ${Math.round(avgViews)} (hədəf ≥ 250).`,
      action:
        "İlk 2 saniyədə qiymət + ərazi şokunu ('220,000 AZN — Elmlərdə...') vizual kadrla birləşdirin və videonu 25-35s-ə sıxın.",
    });
  }

  if (totalViews >= 1500 && leads30d === 0) {
    diagnostics.push({
      id: "viral-no-leads",
      severity: "action",
      title: "Baxış Var, Amma 0 Müştəri (CTA Boşluğu)",
      evidence: `${totalViews} ümumi baxışa qarşı 0 qeydə alınmış müraciət.`,
      action:
        "Video sonuna və caption-a konkret WhatsApp/DM çağırışı ('Qiymət və plan üçün DM-ə + yazın') əlavə edin.",
    });
  }

  if (igCount >= 1 && ttCount >= 1) {
    const igAvg = igViews / igCount;
    const ttAvg = ttViews / ttCount;
    const minAvg = Math.max(1, Math.min(igAvg, ttAvg));
    const maxAvg = Math.max(igAvg, ttAvg);
    if (maxAvg >= 2 * minAvg) {
      const igLeads = igAvg > ttAvg;
      diagnostics.push({
        id: "platform-gap",
        severity: "warn",
        title: igLeads
          ? "Instagram TikTok-dan 2x+ Güclüdür"
          : "TikTok Instagram-dan 2x+ Güclüdür",
        evidence: `IG ort: ${Math.round(igAvg)} vs TikTok ort: ${Math.round(ttAvg)} baxış.`,
        action: igLeads
          ? "IG Reels formatını əsas saxlayın, TikTok üçün ilk 1.5 saniyəni daha dinamik montaj edin."
          : "TikTok-da daha aqressiv A/B sınağı aparın, IG üçün isə saxlanma (Save) dəyəri olan məlumatları önə çıxarın.",
      });
    }
  }

  if (daysSinceStart >= 3 && videosThisWeek < weeklyTarget) {
    diagnostics.push({
      id: "behind-weekly-target",
      severity: "warn",
      title: "Həftəlik Paylaşım Tempi Geri Qalır",
      evidence: `Bu həftə ${videosThisWeek}/${weeklyTarget} paylaşım edilib.`,
      action:
        "Hazır qaralamalardan bugünkü növbəti Bakı pik saatına (19:00-21:00) ən azı 1 paylaşım çıxarın.",
    });
  }

  if (diagnostics.length === 0) {
    diagnostics.push({
      id: "healthy-cadence",
      severity: "info",
      title: "Stabil İnkişaf Ritmi",
      evidence: `Orta baxış ${Math.round(avgViews)}, həftəlik paylaşım ${videosThisWeek}/${weeklyTarget}.`,
      action: "Qalib hook və pik saat strategiyasını qoruyaraq gündəlik limiti doldurun.",
    });
  }

  return diagnostics;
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
  const weekListingsSet = new Set<string>();
  const monthListingsSet = new Set<string>();
  const allTimeListingsSet = new Set<string>();
  const publishedDatesSet = new Set<string>();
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

    const videoKey = p.listing_id || `${ch}|${p.published_at || ""}`;
    allTimeListingsSet.add(videoKey);
    publishedDatesSet.add(pBaku.date_baku);

    if (pBaku.date_baku === bakuNow.date_baku) {
      if (p.listing_id) todayListingsSet.add(p.listing_id);
      completedPlatformsTodayByNiche[niche].add(ch);
    }
    if (pBaku.date_baku >= bakuNow.week_start_baku) {
      weekListingsSet.add(videoKey);
      postsThisWeekByNiche[niche] += 1;
    }
    if (pBaku.date_baku >= cutoff30d) {
      monthListingsSet.add(videoKey);
      views30d += views;
    }

    const cad = cadenceMap.get(`${niche}|${ch}`)!;
    if (pBaku.date_baku >= bakuNow.week_start_baku) cad.weekCount += 1;
    cad.totalCount += 1;
    cad.totalViews += views;
    const hv = cad.hourViews.get(pBaku.hour_baku) || { sum: 0, cnt: 0 };
    cad.hourViews.set(pBaku.hour_baku, { sum: hv.sum + views, cnt: hv.cnt + 1 });
  }

  const videosThisWeek = weekListingsSet.size;
  const videos30d = monthListingsSet.size;
  const totalUniqueVideos = allTimeListingsSet.size;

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
  const engagementHealth = computeEngagementHealth(publishedRows);
  const abSummary = computeAbSummary(publishedRows);
  const diagnostics = computeSocialDiagnostics({
    publishedRows,
    leads30d: params.leads30d,
    videosThisWeek,
    weeklyTarget: config.weekly_video_target,
    daysSinceStart,
  });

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
      total_published_all_time: totalUniqueVideos,
      streak_days: computePostingStreak(publishedDatesSet, bakuNow.date_baku),
    },
    ready_drafts_by_niche: params.readyDraftsByNiche,
    hourly_scores: hourlyScores,
    channel_cadence: channelCadence,
    today_next_slot: todayNextSlot,
    rolling_7d_slots: rolling7dSlots,
    engagement_health: engagementHealth,
    ab_summary: abSummary,
    diagnostics,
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

  const eh = payload.engagement_health
    ? `IG_ER=${payload.engagement_health.ig_er_pct}% TT_ER=${payload.engagement_health.tiktok_er_pct}% ShareRate=${payload.engagement_health.share_rate_pct}%.`
    : "";
  const ab = payload.ab_summary
    ? `WinningHook=${payload.ab_summary.winning_hook || "none"} WinningDuration=${payload.ab_summary.winning_duration || "none"}.`
    : "";
  const diag = payload.diagnostics?.length
    ? `Diagnostics=[${payload.diagnostics
        .slice(0, 2)
        .map((d) => `${d.title} -> ${d.action}`)
        .join(" | ")}].`
    : "";

  return [
    `GROWTH_ROADMAP (Baku ${payload.baku_today} ${String(payload.baku_hour).padStart(2, "0")}:00):`,
    `Phase=${payload.phase} (Day ${payload.days_since_start}), DailyCap=${payload.daily_listing_cap}, RemainingToday=${payload.remaining_today_listings}.`,
    `30d=${payload.milestones.videos_30d} posts / ${payload.milestones.views_30d} views (target ${payload.milestones.monthly_view_target}) / ${payload.milestones.leads_30d} leads.`,
    `TopBayesianBakuHours=${top3Hours}. NextSlot=${nextCue}.`,
    eh,
    ab,
    diag,
  ]
    .filter(Boolean)
    .join(" ");
}
