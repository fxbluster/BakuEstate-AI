import { ACTIVE_CHANNEL_NICHES, CHANNEL_ACCOUNT_HANDLES } from "@/lib/niche-router";
import type {
  ActiveChannelNiche,
  BakuDayType,
  BayesianHourScore,
  ChannelCadenceItem,
  DailyContentTip,
  GrowthPhase,
  GrowthPlanConfig,
  GrowthRoadmapPayload,
  ReadyDraftPreview,
  RecommendedSlot,
  SlotKey,
  SlotKind,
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

export const BAKU_SCHEDULE_PRIORS: Record<
  BakuDayType,
  Record<"INSTAGRAM_REELS" | "TIKTOK", Record<number, number>>
> = {
  WEEKDAY: {
    TIKTOK: {
      0: 15, 1: 12, 2: 10, 3: 15, 4: 10, 5: 10, 6: 12, 7: 20,
      8: 42, 9: 50, 10: 45, 11: 50, 12: 72, 13: 76, 14: 52, 15: 48,
      16: 50, 17: 58, 18: 78, 19: 88, 20: 92, 21: 89, 22: 76, 23: 38,
    },
    INSTAGRAM_REELS: {
      0: 12, 1: 10, 2: 10, 3: 15, 4: 10, 5: 10, 6: 12, 7: 18,
      8: 35, 9: 45, 10: 48, 11: 52, 12: 68, 13: 72, 14: 50, 15: 45,
      16: 48, 17: 55, 18: 74, 19: 86, 20: 90, 21: 94, 22: 82, 23: 40,
    },
  },
  FRIDAY: {
    TIKTOK: {
      0: 18, 1: 14, 2: 10, 3: 15, 4: 10, 5: 10, 6: 12, 7: 18,
      8: 38, 9: 48, 10: 50, 11: 55, 12: 68, 13: 72, 14: 60, 15: 55,
      16: 58, 17: 66, 18: 82, 19: 90, 20: 93, 21: 88, 22: 80, 23: 52,
    },
    INSTAGRAM_REELS: {
      0: 15, 1: 12, 2: 10, 3: 15, 4: 10, 5: 10, 6: 12, 7: 16,
      8: 32, 9: 42, 10: 48, 11: 54, 12: 66, 13: 70, 14: 56, 15: 50,
      16: 54, 17: 62, 18: 78, 19: 88, 20: 91, 21: 94, 22: 85, 23: 65,
    },
  },
  SATURDAY: {
    TIKTOK: {
      0: 20, 1: 15, 2: 12, 3: 15, 4: 10, 5: 10, 6: 12, 7: 18,
      8: 30, 9: 52, 10: 72, 11: 82, 12: 84, 13: 78, 14: 68, 15: 60,
      16: 58, 17: 64, 18: 76, 19: 84, 20: 90, 21: 87, 22: 78, 23: 50,
    },
    INSTAGRAM_REELS: {
      0: 18, 1: 14, 2: 10, 3: 15, 4: 10, 5: 10, 6: 12, 7: 16,
      8: 25, 9: 42, 10: 58, 11: 70, 12: 80, 13: 85, 14: 78, 15: 66,
      16: 60, 17: 64, 18: 76, 19: 86, 20: 91, 21: 93, 22: 82, 23: 55,
    },
  },
  SUNDAY: {
    TIKTOK: {
      0: 18, 1: 12, 2: 10, 3: 15, 4: 10, 5: 10, 6: 12, 7: 18,
      8: 36, 9: 78, 10: 92, 11: 86, 12: 68, 13: 62, 14: 58, 15: 55,
      16: 58, 17: 64, 18: 74, 19: 84, 20: 90, 21: 86, 22: 74, 23: 36,
    },
    INSTAGRAM_REELS: {
      0: 15, 1: 12, 2: 10, 3: 15, 4: 10, 5: 10, 6: 12, 7: 15,
      8: 25, 9: 42, 10: 56, 11: 64, 12: 84, 13: 90, 14: 85, 15: 68,
      16: 60, 17: 64, 18: 76, 19: 88, 20: 92, 21: 94, 22: 80, 23: 38,
    },
  },
};

const INFO_DAY_TOPICS_BY_NICHE: Record<ActiveChannelNiche, string> = {
  AFFORDABLE: "Kupçasız ev alarkən 3 təhlükəli tələ",
  GENERAL: "Bakı yoxsa Xırdalan? Hansı daha sərfəlidir?",
  LUXURY: "Yeni yoxsa köhnə tikili? 5 illik fərq",
};

function getBakuWeekdayUtc(dateBaku: string): number {
  const dt = new Date(`${dateBaku}T12:00:00Z`);
  return Number.isNaN(dt.getTime()) ? -1 : dt.getUTCDay();
}

export const PLATFORM_VIEW_MULTIPLIER: Record<"INSTAGRAM_REELS" | "TIKTOK", number> = {
  INSTAGRAM_REELS: 1.0,
  TIKTOK: 1.5,
};

export const DAILY_CONTENT_TIPS: DailyContentTip[] = [
  {
    id: "rayon-m2-arbitrage",
    title: "Eyni Pula Bakıda 1 Otaq, Yoxsa Xırdalanda 3 Otaq?",
    category: "Şərh & Mübahisə",
    hook_idea:
      "Hook (0–3s): '115 min manata Bakıda 1 otaq, yoxsa Xırdalanda 3 otaq?'. Kadr: 2 real ev şəkli yan-yana + qiymət/m². Sonluq: 'Sən hansını seçərdin? Şərhdə yaz.'",
    target_account: "3 Hesab • TikTok + IG",
  },
  {
    id: "kupca-ipoteka-guide",
    title: "Kupçasız Ev Alanda Alıcıların Düşdüyü 3 Tələ",
    category: "Save & Paylaşım",
    hook_idea:
      "Hook (0–3s): 'Müqavilə ilə ev alırsansa bu 3 şeyi yoxlamadan beh vermə!'. Kadr: 3 qısa yazı kartı (MTK borcu, ikili satış, kupça vaxtı). Sonluq: 'Lazım olacaq, yadda saxla (Save).'",
    target_account: "3 Hesab • TikTok + IG",
  },
  {
    id: "kredit-vs-ipoteka",
    title: "100 Min AZN-lə Bakıda Haradan Ev Tapmaq Olar?",
    category: "Kütləvi Maraq",
    hook_idea:
      "Hook (0–3s): 'Əlində 100 min AZN var — Bakının bu 3 yerində hələ də normal ev tapılır'. Kadr: 3 ərazi (Əhmədli, Masazır, Xırdalan) + real orta qiymət. Sonluq: 'Hansı ərazini çəkək?'.",
    target_account: "3 Hesab • TikTok + IG",
  },
  {
    id: "yeni-vs-kohne-tikili",
    title: "Yeni Tikili vs Köhnə Tikili: Hansını Almaq Daha Sərfəlidir?",
    category: "Şərh & Mübahisə",
    hook_idea:
      "Hook (0–3s): 'Eyni qiymətə təzə bina, yoxsa köhnə Leninqrad?'. Kadr: komendant pulu, lift, qaz/kupça, kirayə gəliri müqayisəsi. Sonluq: 'Səncə hansı daha yaxşıdır?'.",
    target_account: "3 Hesab • TikTok + IG",
  },
  {
    id: "notariat-beh-rules",
    title: "Ev Alanda Notariatda Beh Verərkən 3 Qızıl Qayda",
    category: "Save & Etibar",
    hook_idea:
      "Hook (0–3s): 'Evə beh verirsənsə bu 3 sənədi görmədən pul çıxarma!'. Kadr: çıxarış, Forma-1 (qeydiyyatda olanlar), bank yüklülüyü. Sonluq: 'Ev almaq istəyən dostuna göndər.'",
    target_account: "3 Hesab • TikTok + IG",
  },
  {
    id: "baku-metro-budget-map",
    title: "Metro Ətrafında Evlərin Real Başlanğıc Qiymətləri",
    category: "Save & Kəşfət",
    hook_idea:
      "Hook (0–3s): 'Bakıda metronun yanında ev almaq üçün minimum neçə min lazımdır?'. Kadr: 4 metro (20 Yanvar, Əhmədli, Nərimanov, Elmlər) + real 2 otaqlı başlanğıc qiymətləri.",
    target_account: "3 Hesab • TikTok + IG",
  },
  {
    id: "rent-vs-buy-baku",
    title: "Kirayə Qalmaq, Yoxsa İpoteka ilə Ev Almaq? (Real Hesab)",
    category: "Şərh & Paylaşım",
    hook_idea:
      "Hook (0–3s): 'Ayda 600 manat kirayə verirsənsə, bu hesabı mütləq gör'. Kadr: 5 ildə kirayəyə gedən pul vs ilkin ödənişli ipoteka müqayisəsi. Sonluq: 'Səncə indiki faizlərlə dəyərmi?'.",
    target_account: "3 Hesab • TikTok + IG",
  },
];

export function getBakuDayType(dateBaku: string): BakuDayType {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateBaku);
  if (!m) return "WEEKDAY";
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  if (dow === 0) return "SUNDAY";
  if (dow === 5) return "FRIDAY";
  if (dow === 6) return "SATURDAY";
  return "WEEKDAY";
}

export function getDailyContentTip(dateBaku: string): DailyContentTip {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateBaku);
  if (!m) return DAILY_CONTENT_TIPS[0];
  const dayEpoch = Math.floor(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000
  );
  // Rotate by week + day so consecutive Wednesdays never repeat the same topic
  const weekEpoch = Math.floor(dayEpoch / 7);
  const idx =
    ((weekEpoch + (dayEpoch % 7)) % DAILY_CONTENT_TIPS.length + DAILY_CONTENT_TIPS.length) %
    DAILY_CONTENT_TIPS.length;
  return DAILY_CONTENT_TIPS[idx];
}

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
  day_type: BakuDayType;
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
    day_type: getBakuDayType(dateBaku),
  };
}

export function getOperationalBakuDateParts(date: Date = new Date()): BakuDateParts {
  // Operational day rolls over at 05:00 Baku time (00:00–04:59 belongs to the previous day)
  const raw = getBakuDateParts(date);
  if (raw.hour_baku >= 5) return raw;
  const shifted = getBakuDateParts(new Date(date.getTime() - 5 * 60 * 60 * 1000));
  return {
    ...shifted,
    hour_baku: raw.hour_baku + 24,
    iso_baku: raw.iso_baku,
  };
}

export function addDaysToBakuDate(dateBaku: string, days: number): string {
  const d = new Date(`${dateBaku}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function makeSlotKey(niche: ActiveChannelNiche, kind: SlotKind): SlotKey {
  return `${niche}:${kind}`;
}

export function normalizeSlotKey(raw: string | null | undefined): SlotKey | null {
  const s = String(raw || "").trim().toUpperCase();
  const m = /^(AFFORDABLE|GENERAL|LUXURY):(INFO|LISTING)$/.exec(s);
  if (!m) return null;
  return `${m[1]}:${m[2]}` as SlotKey;
}

export function parseSlotKeyFromStorage(
  raw: string,
  dualSlotActive: boolean
): ActiveChannelNiche | SlotKey {
  const sk = normalizeSlotKey(raw);
  if (sk) return sk;
  const niche = normalizeActiveNiche(raw);
  return dualSlotActive ? makeSlotKey(niche, "LISTING") : niche;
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
  // 3 separate accounts (@baku.serfeli.evler, @bakuestate.official, @bakuestate.premium):
  // Phase 1 (Days 1-14): 1 video/account/day = 3 listings/day (6 posts/day across 6 channels)
  // Phase 2+ (Days 15+): 2 videos/account/day = 6 listings/day (12 posts/day)
  if (daysSinceStart <= 14) return 3;
  return 6;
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
    skip_info_day_dates: Array.isArray(raw?.skip_info_day_dates)
      ? Array.from(
          new Set(
            raw.skip_info_day_dates.filter(
              (d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)
            )
          )
        ).slice(-14)
      : [],
    force_info_day_dates: Array.isArray(raw?.force_info_day_dates)
      ? Array.from(
          new Set(
            raw.force_info_day_dates.filter(
              (d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)
            )
          )
        ).slice(-14)
      : [],
    niche_priority_order: Array.isArray(raw?.niche_priority_order)
      ? (() => {
          const valid = raw.niche_priority_order.filter(
            (n): n is ActiveChannelNiche =>
              n === "AFFORDABLE" || n === "GENERAL" || n === "LUXURY"
          );
          const dedup = Array.from(new Set(valid));
          for (const fallback of ACTIVE_CHANNEL_NICHES) {
            if (!dedup.includes(fallback)) dedup.push(fallback);
          }
          return dedup.slice(0, 3);
        })()
      : [...ACTIVE_CHANNEL_NICHES],
    info_day_weekday:
      raw?.info_day_weekday === null
        ? null
        : typeof raw?.info_day_weekday === "number" &&
            Number.isFinite(raw.info_day_weekday) &&
            raw.info_day_weekday >= 0 &&
            raw.info_day_weekday <= 6
          ? Math.round(raw.info_day_weekday)
          : 3,
    info_cadence_days:
      raw?.info_cadence_days === null
        ? null
        : raw?.info_cadence_days === 2 ||
            raw?.info_cadence_days === 3 ||
            raw?.info_cadence_days === 7
          ? raw.info_cadence_days
          : 3,
  };
}

export interface HourlyPerfRow {
  baku_hour: number;
  day_type?: BakuDayType | string;
  target_niche: string;
  channel: string;
  post_count: number;
  avg_views: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function resolveSchedulePrior(
  hour: number,
  options?: { dayType?: BakuDayType; channel?: "INSTAGRAM_REELS" | "TIKTOK" }
): number {
  if (options?.dayType && options?.channel) {
    return BAKU_SCHEDULE_PRIORS[options.dayType][options.channel][hour] ?? 35;
  }
  if (options?.dayType) {
    const ig = BAKU_SCHEDULE_PRIORS[options.dayType].INSTAGRAM_REELS[hour] ?? 35;
    const tt = BAKU_SCHEDULE_PRIORS[options.dayType].TIKTOK[hour] ?? 35;
    return Math.round((ig + tt) / 2);
  }
  if (options?.channel) {
    return BAKU_SCHEDULE_PRIORS.WEEKDAY[options.channel][hour] ?? 35;
  }
  return BAKU_HOURLY_PRIORS[hour] ?? 35;
}

export function computeBayesianHourScores(
  rows: HourlyPerfRow[],
  priorWeight: number = BAYESIAN_PRIOR_WEIGHT,
  options?: {
    dayType?: BakuDayType;
    channel?: "INSTAGRAM_REELS" | "TIKTOK";
  }
): BayesianHourScore[] {
  const byHour = new Map<
    number,
    { count: number; weightedNormSum: number; weightedViewsSum: number }
  >();

  for (const r of rows) {
    if (options?.dayType && r.day_type && String(r.day_type).toUpperCase() !== options.dayType) {
      continue;
    }
    const rowChannel = r.channel === "TIKTOK" ? "TIKTOK" : "INSTAGRAM_REELS";
    if (options?.channel && r.channel && rowChannel !== options.channel) {
      continue;
    }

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
    const prior = resolveSchedulePrior(h, options);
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
  publication_id?: string | null;
  listing_id?: string | null;
  bina_id?: string | null;
  channel?: string | null;
  channel_niche?: string | null;
  target_account_handle?: string | null;
  published_at?: string | null;
  status?: string | null;
  views_count?: number | null;
  likes_count?: number | null;
  comments_count?: number | null;
  shares_count?: number | null;
  saves_count?: number | null;
  avg_watch_sec?: number | null;
  reach_count?: number | null;
  post_url?: string | null;
  listing_title?: string | null;
  price_azn?: number | null;
  district?: string | null;
  area_sqm?: number | null;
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
  let totalSaves = 0;
  let watchSum = 0;
  let watchCount = 0;

  for (const p of publications) {
    if (p.status !== "PUBLISHED") continue;
    const views = Math.max(0, Number(p.views_count || 0));
    const likes = Math.max(0, Number(p.likes_count || 0));
    const comments = Math.max(0, Number(p.comments_count || 0));
    const shares = Math.max(0, Number(p.shares_count || 0));
    const saves = Math.max(0, Number(p.saves_count || 0));
    const interactions = likes + comments + shares;

    totalViews += views;
    totalShares += shares;
    totalSaves += saves;
    if (typeof p.avg_watch_sec === "number" && Number.isFinite(p.avg_watch_sec) && p.avg_watch_sec > 0) {
      watchSum += p.avg_watch_sec;
      watchCount += 1;
    }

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
    save_rate_pct: igViews > 0 ? Number(((totalSaves / igViews) * 100).toFixed(2)) : 0,
    total_saves: totalSaves,
    avg_watch_sec: watchCount > 0 ? Number((watchSum / watchCount).toFixed(1)) : null,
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
    { count: number; views: number; interactions: number; normalizedScoreSum: number }
  >();

  for (const p of publications) {
    if (p.status !== "PUBLISHED") continue;
    const rawKey = (pickKey(p) || "").trim();
    if (!rawKey) continue;
    const views = Math.max(0, Number(p.views_count || 0));
    const likes = Math.max(0, Number(p.likes_count || 0));
    const comments = Math.max(0, Number(p.comments_count || 0));
    const shares = Math.max(0, Number(p.shares_count || 0));
    const saves = Math.max(0, Number(p.saves_count || 0));
    const interactions = likes + comments + shares;

    const niche = normalizeActiveNiche(p.channel_niche);
    const ch: "INSTAGRAM_REELS" | "TIKTOK" = p.channel === "TIKTOK" ? "TIKTOK" : "INSTAGRAM_REELS";
    const expectedBaseline =
      (NICHE_COLD_START_MEDIANS[niche] || 2200) * (PLATFORM_VIEW_MULTIPLIER[ch] || 1.0);
    const weighted = views + saves * 40 + shares * 30 + comments * 15 + likes * 5;
    const normalizedScore = (weighted / expectedBaseline) * 100;

    const prev = groups.get(rawKey) || {
      count: 0,
      views: 0,
      interactions: 0,
      normalizedScoreSum: 0,
    };
    groups.set(rawKey, {
      count: prev.count + 1,
      views: prev.views + views,
      interactions: prev.interactions + interactions,
      normalizedScoreSum: prev.normalizedScoreSum + normalizedScore,
    });
  }

  const breakdown = Array.from(groups.entries())
    .map(([key, g]) => ({
      key,
      count: g.count,
      avg_views: g.count > 0 ? Math.round(g.views / g.count) : 0,
      er_pct: g.views > 0 ? Number(((g.interactions / g.views) * 100).toFixed(2)) : 0,
      _avgNorm: g.count > 0 ? g.normalizedScoreSum / g.count : 0,
    }))
    .sort((a, b) => b._avgNorm - a._avgNorm || b.avg_views - a.avg_views);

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

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeSocialDiagnostics(params: {
  publishedRows: RoadmapPublicationInput[];
  leads30d: number;
  videosThisWeek: number;
  weeklyTarget: number;
  daysSinceStart: number;
  avgWatchSec?: number | null;
  totalSaves?: number;
  igViews?: number;
  profileLinkTaps7d?: number;
  hasIgAccountInsights?: boolean;
  now?: Date;
}): NonNullable<GrowthRoadmapPayload["diagnostics"]> {
  const {
    publishedRows,
    leads30d,
    videosThisWeek,
    weeklyTarget,
    daysSinceStart,
    avgWatchSec,
    totalSaves = 0,
    igViews: igViewsParam = 0,
    profileLinkTaps7d = 0,
    hasIgAccountInsights = false,
  } = params;
  const diagnostics: NonNullable<GrowthRoadmapPayload["diagnostics"]> = [];

  let totalViews = 0;
  let totalNormRatio = 0;
  let igCount = 0;
  let igViews = 0;
  let igNormSum = 0;
  let ttCount = 0;
  let ttViews = 0;
  let ttNormSum = 0;

  for (const p of publishedRows) {
    const v = Math.max(0, Number(p.views_count || 0));
    const niche = normalizeActiveNiche(p.channel_niche);
    const ch: "INSTAGRAM_REELS" | "TIKTOK" = p.channel === "TIKTOK" ? "TIKTOK" : "INSTAGRAM_REELS";
    const baseline =
      (NICHE_COLD_START_MEDIANS[niche] || 2200) * (PLATFORM_VIEW_MULTIPLIER[ch] || 1.0);
    const normRatio = v / baseline;

    totalViews += v;
    totalNormRatio += normRatio;
    if (ch === "TIKTOK") {
      ttCount += 1;
      ttViews += v;
      ttNormSum += normRatio;
    } else {
      igCount += 1;
      igViews += v;
      igNormSum += normRatio;
    }
  }

  const avgViews = publishedRows.length > 0 ? totalViews / publishedRows.length : 0;
  const avgNormRatio = publishedRows.length > 0 ? totalNormRatio / publishedRows.length : 0;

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

  if (publishedRows.length >= 3 && avgNormRatio < 0.15) {
    diagnostics.push({
      id: "low-hook-views",
      severity: "action",
      title: "İlk 2 Saniyə Zəifdir (Aşağı Baxış)",
      evidence: `Orta baxış ${Math.round(avgViews)} (niş medianının ${Math.round(avgNormRatio * 100)}%-i, hədəf ≥ 15%).`,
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
    const igNormAvg = igNormSum / igCount;
    const ttNormAvg = ttNormSum / ttCount;
    const igAvg = igViews / igCount;
    const ttAvg = ttViews / ttCount;
    const minNorm = Math.max(0.01, Math.min(igNormAvg, ttNormAvg));
    const maxNorm = Math.max(igNormAvg, ttNormAvg);
    if (maxNorm >= 2 * minNorm) {
      const igLeads = igNormAvg > ttNormAvg;
      diagnostics.push({
        id: "platform-gap",
        severity: "warn",
        title: igLeads
          ? "Instagram Niş Medianına Görə 2x+ Güclüdür"
          : "TikTok Niş Medianına Görə 2x+ Güclüdür",
        evidence: `IG ort: ${Math.round(igAvg)} (${Math.round(igNormAvg * 100)}% median) vs TikTok ort: ${Math.round(ttAvg)} (${Math.round(ttNormAvg * 100)}% median).`,
        action: igLeads
          ? "IG Reels formatını əsas saxlayın, TikTok üçün ilk 1.5 saniyəni daha dinamik montaj edin."
          : "TikTok-da daha aqressiv A/B sınağı aparın, IG üçün isə saxlanma (Save) dəyəri olan məlumatları önə çıxarın.",
      });
    }
  }

  if (typeof avgWatchSec === "number" && avgWatchSec > 0 && avgWatchSec < 8) {
    diagnostics.push({
      id: "low-watch-time",
      severity: "action",
      title: `Orta İzləmə Aşağıdır (${avgWatchSec}s)`,
      evidence: `Instagram Reels orta izləmə müddəti ${avgWatchSec} saniyədir (hədəf ≥ 8–12s).`,
      action:
        "İlk 3 saniyədə izləyici qaçır — girişdəki salamlaşmanı kəsib qiymət + ərazi şokunu 0:00-a çəkin.",
    });
  }

  if (igViewsParam >= 200 && totalSaves === 0) {
    diagnostics.push({
      id: "low-saves",
      severity: "warn",
      title: "Saxlama (Save) Yoxdur",
      evidence: `${igViewsParam} IG baxışına qarşı 0 saxlama qeydə alınıb.`,
      action:
        "İzləyirlər, amma yadda saxlamırlar — videoya rayon m² müqayisəsi və Kupça/İpoteka detalı əlavə edin.",
    });
  }

  if (hasIgAccountInsights && totalViews >= 300 && profileLinkTaps7d === 0) {
    diagnostics.push({
      id: "zero-link-taps",
      severity: "warn",
      title: "Bio Link Klikləri 0-dır",
      evidence: `${totalViews} cəmi baxışa qarşı son 7 gündə 0 profil link kliki.`,
      action:
        "Son kadrda konkret WhatsApp / bio link çağırışını gücləndirin.",
    });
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

  // Segmented Info vs Listing Reels gate (requires n >= 6 Info Reels at >= 72h across >= 2 accounts)
  const evalNowMs = (params.now ?? new Date()).getTime();
  const minAgeMs = 72 * 3_600_000;
  const listingIgViewsByNiche: Record<ActiveChannelNiche, number[]> = {
    AFFORDABLE: [],
    GENERAL: [],
    LUXURY: [],
  };
  const infoIgViews72h: Array<{ niche: ActiveChannelNiche; views: number }> = [];
  const infoTtViews72h: number[] = [];

  for (const p of publishedRows) {
    const isInfo = String(p.bina_id || "").startsWith("INFO-");
    const niche = normalizeActiveNiche(p.channel_niche);
    const ch = p.channel === "TIKTOK" ? "TIKTOK" : "INSTAGRAM_REELS";
    const views = Math.max(0, Number(p.views_count || 0));
    if (!isInfo && ch === "INSTAGRAM_REELS") {
      listingIgViewsByNiche[niche].push(views);
    } else if (isInfo && p.published_at) {
      const pubMs = Date.parse(p.published_at);
      if (Number.isFinite(pubMs) && evalNowMs - pubMs >= minAgeMs) {
        if (ch === "INSTAGRAM_REELS") infoIgViews72h.push({ niche, views });
        else infoTtViews72h.push(views);
      }
    }
  }

  const infoIgAccounts = new Set(infoIgViews72h.map((x) => x.niche));
  const qualifyingListingViews = Array.from(infoIgAccounts)
    .filter((n) => listingIgViewsByNiche[n].length >= 3)
    .flatMap((n) => listingIgViewsByNiche[n]);
  const allAccountsQualified =
    infoIgAccounts.size >= 2 &&
    Array.from(infoIgAccounts).every((n) => listingIgViewsByNiche[n].length >= 3);

  if (infoIgViews72h.length >= 6 && allAccountsQualified && infoTtViews72h.length > 0) {
    const igInfoMedian = computeMedian(infoIgViews72h.map((x) => x.views));
    const ttInfoMedian = computeMedian(infoTtViews72h);
    const listingIgMedian = computeMedian(qualifyingListingViews);
    if (
      ttInfoMedian > 0 &&
      listingIgMedian > 0 &&
      igInfoMedian < 0.2 * ttInfoMedian &&
      igInfoMedian < 0.25 * listingIgMedian
    ) {
      diagnostics.push({
        id: "tiktok-only-info",
        code: "TIKTOK_ONLY_INFO",
        severity: "warn",
        title: "Məlumat Videolarını Instagram-da Yalnız Test Kimi Saxlayın",
        evidence: `72 saatlıq ${infoIgViews72h.length} Məlumat Reels-in median baxışı (${Math.round(igInfoMedian)}) TikTok medianından (${Math.round(ttInfoMedian)}) və adi elan Reels medianından (${Math.round(listingIgMedian)}) çox aşağıdır.`,
        action:
          "Məlumat videolarını yalnız TikTok-da davam etdirin, Instagram-ı isə adi elan Reels-lərində saxlayın.",
      });
    }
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
    {
      hour: number;
      dayType: BakuDayType;
      niche: ActiveChannelNiche;
      channel: string;
      count: number;
      viewsSum: number;
    }
  >();

  for (const p of publications) {
    if (p.status !== "PUBLISHED" || !p.published_at) continue;
    const dt = new Date(p.published_at);
    if (Number.isNaN(dt.getTime())) continue;
    const { hour_baku, day_type } = getBakuDateParts(dt);
    const niche = normalizeActiveNiche(p.channel_niche);
    const channel = p.channel === "TIKTOK" ? "TIKTOK" : "INSTAGRAM_REELS";
    const key = `${hour_baku}|${day_type}|${niche}|${channel}`;
    const prev = buckets.get(key) || {
      hour: hour_baku,
      dayType: day_type,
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
    day_type: b.dayType,
    target_niche: b.niche,
    channel: b.channel,
    post_count: b.count,
    avg_views: b.count > 0 ? b.viewsSum / b.count : 0,
  }));
}

function formatMinutesAsHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

interface DayWindowDef {
  label: string;
  ttMin: number;
  igMin: number;
  endHour: number;
}

const DAY_WINDOWS: Record<BakuDayType, [DayWindowDef, DayWindowDef, DayWindowDef]> = {
  SUNDAY: [
    { label: "Səhər • 10:30–12:00", ttMin: 10 * 60 + 30, igMin: 11 * 60 + 30, endHour: 12 },
    { label: "Günorta • 13:30–15:00", ttMin: 13 * 60 + 30, igMin: 14 * 60 + 30, endHour: 15 },
    { label: "Axşam • 20:00–21:30", ttMin: 20 * 60, igMin: 21 * 60, endHour: 22 },
  ],
  SATURDAY: [
    { label: "Səhər • 11:00–12:30", ttMin: 11 * 60, igMin: 12 * 60, endHour: 13 },
    { label: "Günorta • 14:00–15:30", ttMin: 14 * 60, igMin: 15 * 60, endHour: 16 },
    { label: "Axşam • 20:00–21:30", ttMin: 20 * 60, igMin: 21 * 60, endHour: 22 },
  ],
  FRIDAY: [
    { label: "Günorta • 13:00–14:30", ttMin: 13 * 60, igMin: 14 * 60, endHour: 15 },
    { label: "İşdən sonra • 18:30–20:00", ttMin: 18 * 60 + 30, igMin: 19 * 60 + 30, endHour: 20 },
    { label: "Axşam pik • 20:30–22:00", ttMin: 20 * 60 + 30, igMin: 21 * 60 + 30, endHour: 22 },
  ],
  WEEKDAY: [
    { label: "Nahar • 12:45–14:15", ttMin: 12 * 60 + 45, igMin: 13 * 60 + 45, endHour: 14 },
    { label: "İşdən sonra • 18:30–20:00", ttMin: 18 * 60 + 30, igMin: 19 * 60 + 30, endHour: 20 },
    { label: "Axşam pik • 20:30–22:00", ttMin: 20 * 60 + 30, igMin: 21 * 60 + 30, endHour: 22 },
  ],
};

const DAY_WINDOWS_DUAL: Record<BakuDayType, DayWindowDef[]> = {
  WEEKDAY: [
    { label: "Nahar INFO • 12:00–13:30", ttMin: 12 * 60, igMin: 13 * 60, endHour: 14 },
    { label: "Nahar INFO • 12:45–14:15", ttMin: 12 * 60 + 45, igMin: 13 * 60 + 45, endHour: 14 },
    { label: "Günorta INFO • 13:30–15:00", ttMin: 13 * 60 + 30, igMin: 14 * 60 + 30, endHour: 15 },
    { label: "Axşam ELAN • 18:30–20:00", ttMin: 18 * 60 + 30, igMin: 19 * 60 + 30, endHour: 20 },
    { label: "Axşam ELAN • 19:15–20:45", ttMin: 19 * 60 + 15, igMin: 20 * 60 + 15, endHour: 21 },
    { label: "Axşam ELAN • 20:00–21:30", ttMin: 20 * 60, igMin: 21 * 60, endHour: 22 },
  ],
  FRIDAY: [
    { label: "Günorta INFO • 11:30–13:00", ttMin: 11 * 60 + 30, igMin: 12 * 60 + 30, endHour: 13 },
    { label: "Günorta INFO • 12:15–13:45", ttMin: 12 * 60 + 15, igMin: 13 * 60 + 15, endHour: 14 },
    { label: "Günorta INFO • 13:00–14:30", ttMin: 13 * 60, igMin: 14 * 60, endHour: 15 },
    { label: "Axşam ELAN • 18:00–19:30", ttMin: 18 * 60, igMin: 19 * 60, endHour: 20 },
    { label: "Axşam ELAN • 18:45–20:15", ttMin: 18 * 60 + 45, igMin: 19 * 60 + 45, endHour: 20 },
    { label: "Axşam ELAN • 19:30–21:00", ttMin: 19 * 60 + 30, igMin: 20 * 60 + 30, endHour: 21 },
  ],
  SATURDAY: [
    { label: "Səhər INFO • 11:00–12:30", ttMin: 11 * 60, igMin: 12 * 60, endHour: 13 },
    { label: "Səhər INFO • 11:45–13:15", ttMin: 11 * 60 + 45, igMin: 12 * 60 + 45, endHour: 13 },
    { label: "Günorta INFO • 12:30–14:00", ttMin: 12 * 60 + 30, igMin: 13 * 60 + 30, endHour: 14 },
    { label: "Axşam ELAN • 17:30–19:00", ttMin: 17 * 60 + 30, igMin: 18 * 60 + 30, endHour: 19 },
    { label: "Axşam ELAN • 18:15–19:45", ttMin: 18 * 60 + 15, igMin: 19 * 60 + 15, endHour: 20 },
    { label: "Axşam ELAN • 19:00–20:30", ttMin: 19 * 60, igMin: 20 * 60, endHour: 21 },
  ],
  SUNDAY: [
    { label: "Səhər INFO • 11:30–13:00", ttMin: 11 * 60 + 30, igMin: 12 * 60 + 30, endHour: 13 },
    { label: "Səhər INFO • 12:15–13:45", ttMin: 12 * 60 + 15, igMin: 13 * 60 + 15, endHour: 14 },
    { label: "Günorta INFO • 13:00–14:30", ttMin: 13 * 60, igMin: 14 * 60, endHour: 15 },
    { label: "Axşam ELAN • 18:00–19:30", ttMin: 18 * 60, igMin: 19 * 60, endHour: 20 },
    { label: "Axşam ELAN • 18:45–20:15", ttMin: 18 * 60 + 45, igMin: 19 * 60 + 45, endHour: 20 },
    { label: "Axşam ELAN • 19:30–21:00", ttMin: 19 * 60 + 30, igMin: 20 * 60 + 30, endHour: 21 },
  ],
};

function utcDayIndexFromDateStr(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!m) return null;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

export function isPhase2InfoDay(params: {
  dateBaku: string;
  startedAtIso: string;
  infoCadenceDays: number | null | undefined;
  skipInfoDayDates: Set<string>;
}): boolean {
  const { dateBaku, startedAtIso, infoCadenceDays, skipInfoDayDates } = params;
  if (!infoCadenceDays || infoCadenceDays <= 0) return false;
  if (skipInfoDayDates.has(dateBaku)) return false;
  const targetDay = utcDayIndexFromDateStr(dateBaku);
  const startDay = utcDayIndexFromDateStr(startedAtIso);
  if (targetDay === null || startDay === null) return false;
  const diff = targetDay - startDay;
  return diff >= 0 && diff % infoCadenceDays === 0;
}

const NICHE_WINDOW_INDEX: Record<ActiveChannelNiche, 0 | 1 | 2> = {
  AFFORDABLE: 0,
  GENERAL: 1,
  LUXURY: 2,
};

function pickStaggeredPlatformTimes(params: {
  dayType: BakuDayType;
  niche: ActiveChannelNiche;
  slotIndex: number;
  isToday: boolean;
  bakuNowHour: number;
  remainingPlatforms: ("INSTAGRAM_REELS" | "TIKTOK")[];
}): {
  igTime: string;
  ttTime: string;
  primaryTime: string;
  primaryHour: number;
  windowLabel: string;
  isPastWindow: boolean;
} {
  const { dayType, niche, slotIndex, isToday, bakuNowHour, remainingPlatforms } = params;
  const windows = DAY_WINDOWS[dayType] || DAY_WINDOWS.WEEKDAY;
  const winIdx = slotIndex < 3 ? NICHE_WINDOW_INDEX[niche] : ((slotIndex % 3) as 0 | 1 | 2);
  const win = windows[winIdx];

  const ttBaseMin = win.ttMin;
  const igBaseMin = win.igMin;
  const igTime = formatMinutesAsHHMM(igBaseMin);
  const ttTime = formatMinutesAsHHMM(ttBaseMin);

  let primaryMin: number;
  if (remainingPlatforms.length === 1) {
    primaryMin = remainingPlatforms[0] === "TIKTOK" ? ttBaseMin : igBaseMin;
  } else {
    primaryMin = Math.min(ttBaseMin, igBaseMin);
  }

  return {
    igTime,
    ttTime,
    primaryTime: formatMinutesAsHHMM(primaryMin),
    primaryHour: Math.floor(primaryMin / 60),
    windowLabel: win.label,
    isPastWindow: isToday && bakuNowHour > win.endHour,
  };
}

export function buildGrowthRoadmapPayload(params: {
  now?: Date;
  growthPlanRaw?: Record<string, unknown> | null;
  publications: RoadmapPublicationInput[];
  hourlyRows?: HourlyPerfRow[];
  readyDraftsByNiche: Record<ActiveChannelNiche, number>;
  readyDraftItemsByNiche?: Partial<Record<ActiveChannelNiche, ReadyDraftPreview | null>>;
  readyInfoDraftsByNiche?: Record<ActiveChannelNiche, number>;
  readyInfoDraftItemsByNiche?: Partial<Record<ActiveChannelNiche, ReadyDraftPreview | null>>;
  leads30d: number;
  channelHandles?: Partial<Record<ActiveChannelNiche, string>>;
  igAccountInsights?: GrowthRoadmapPayload["ig_account_insights"];
  tiktokAccountInsights?: GrowthRoadmapPayload["tiktok_account_insights"];
  dailyTicks?: (ActiveChannelNiche | SlotKey | string)[];
  scheduledTicks?: (ActiveChannelNiche | SlotKey | string)[];
  scheduledTimes?: Partial<Record<ActiveChannelNiche | SlotKey | string, string>>;
  dailyBaseByPubId?: Record<string, { views: number; likes: number; comments: number }>;
}): GrowthRoadmapPayload {
  const now = params.now ?? new Date();
  const bakuNow = getOperationalBakuDateParts(now);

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
  const hourlyScores = computeBayesianHourScores(hourlyRows, BAYESIAN_PRIOR_WEIGHT, {
    dayType: bakuNow.day_type,
  });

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
  const completedPlatformsTodayBySlot = new Map<SlotKey, Set<"INSTAGRAM_REELS" | "TIKTOK">>();
  const getCompletedBySlot = (sk: SlotKey): Set<"INSTAGRAM_REELS" | "TIKTOK"> => {
    let set = completedPlatformsTodayBySlot.get(sk);
    if (!set) {
      set = new Set();
      completedPlatformsTodayBySlot.set(sk, set);
    }
    return set;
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
      const kind: SlotKind = String(p.bina_id || "").startsWith("INFO-") ? "INFO" : "LISTING";
      getCompletedBySlot(makeSlotKey(niche, kind)).add(ch);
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
  const tickSet = new Set(params.dailyTicks ?? []);

  // Rolling 7-day deterministic slot planner
  const simWeekCounts: Record<ActiveChannelNiche, number> = { ...postsThisWeekByNiche };
  const skipInfoDayDates = new Set(config.skip_info_day_dates ?? []);
  const forceInfoDayDates = new Set(config.force_info_day_dates ?? []);
  const infoDayWeekday = config.info_day_weekday === undefined ? 3 : config.info_day_weekday;
  const nicheTieOrder: Record<ActiveChannelNiche, number> = { ...NICHE_TIE_ORDER };
  if (Array.isArray(config.niche_priority_order)) {
    config.niche_priority_order.forEach((n, idx) => {
      nicheTieOrder[n] = idx;
    });
  }
  const rolling7dSlots: RecommendedSlot[] = [];

  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const dateBaku = addDaysToBakuDate(bakuNow.date_baku, dayOffset);
    const dayType = getBakuDayType(dateBaku);
    const isInfoDay =
      !skipInfoDayDates.has(dateBaku) &&
      (forceInfoDayDates.has(dateBaku) ||
        (dailyCap >= 6
          ? isPhase2InfoDay({
              dateBaku,
              startedAtIso: config.started_at,
              infoCadenceDays: config.info_cadence_days,
              skipInfoDayDates,
            })
          : infoDayWeekday !== null &&
            getBakuWeekdayUtc(dateBaku) === infoDayWeekday));
    const isToday = dayOffset === 0;
    const slotsForDay = isToday ? remainingTodayListings : dailyCap;

    const daySlots: RecommendedSlot[] = [];
    if (dailyCap >= 6) {
      const singleWindows = DAY_WINDOWS[dayType] || DAY_WINDOWS.WEEKDAY;
      const dualWindows = DAY_WINDOWS_DUAL[dayType] || DAY_WINDOWS_DUAL.WEEKDAY;
      const planKinds: SlotKind[] = isInfoDay ? ["INFO", "LISTING"] : ["LISTING"];
      for (let kIdx = 0; kIdx < planKinds.length; kIdx++) {
        const kind = planKinds[kIdx];
        ACTIVE_CHANNEL_NICHES.forEach((n, nIdx) => {
          const slotKey = makeSlotKey(n, kind);
          const win = isInfoDay
            ? dualWindows[kind === "INFO" ? nIdx : 3 + nIdx]
            : singleWindows[NICHE_WINDOW_INDEX[n]];
          const completedToday = isToday ? Array.from(getCompletedBySlot(slotKey)) : [];
          const remainingPlatforms = (["INSTAGRAM_REELS", "TIKTOK"] as const).filter(
            (ch) => !completedToday.includes(ch)
          );
          const primaryMin =
            remainingPlatforms.length === 1 && remainingPlatforms[0] === "INSTAGRAM_REELS"
              ? win.igMin
              : win.ttMin;
          const isInfoSlot = kind === "INFO";
          const draftsCount = isInfoSlot
            ? params.readyInfoDraftsByNiche?.[n] || 0
            : params.readyDraftsByNiche[n] || 0;
          const draftItem = isInfoSlot
            ? (params.readyInfoDraftItemsByNiche?.[n] ?? null)
            : (params.readyDraftItemsByNiche?.[n] ?? null);
          daySlots.push({
            date_baku: dateBaku,
            day_type: dayType,
            window_label: win.label,
            is_past_window: isToday && bakuNow.hour_baku >= win.endHour,
            time_baku: formatMinutesAsHHMM(primaryMin),
            hour_baku: Math.floor(primaryMin / 60),
            platform_times: {
              TIKTOK: formatMinutesAsHHMM(win.ttMin),
              INSTAGRAM_REELS: formatMinutesAsHHMM(win.igMin),
            },
            niche: n,
            slot_kind: kind,
            slot_key: slotKey,
            account_handle: handles[n],
            platforms_remaining: remainingPlatforms,
            platforms_completed: completedToday,
            ready_drafts_count: draftsCount,
            needs_draft: remainingPlatforms.length > 0 && draftsCount === 0,
            suggested_draft: draftItem,
            is_info_day: isInfoSlot,
            info_topic: isInfoSlot ? (draftItem?.title || INFO_DAY_TOPICS_BY_NICHE[n]) : undefined,
            is_today: isToday,
            reason: isInfoSlot
              ? `${win.label} • Məlumat Videosu`
              : `${win.label} • TT ${formatMinutesAsHHMM(win.ttMin)} / IG ${formatMinutesAsHHMM(win.igMin)}`,
          });
        });
      }
      daySlots.sort((a, b) => a.time_baku.localeCompare(b.time_baku));
      rolling7dSlots.push(...daySlots);
      continue;
    }

    const usedNichesForDay = new Set<ActiveChannelNiche>();
    if (isToday && dailyCap <= 3) {
      for (const n of ACTIVE_CHANNEL_NICHES) {
        if (completedPlatformsTodayByNiche[n].size >= 1) {
          usedNichesForDay.add(n);
          const completedToday = Array.from(completedPlatformsTodayByNiche[n]);
          const remainingForNiche = (["INSTAGRAM_REELS", "TIKTOK"] as const).filter(
            (ch) => !completedToday.includes(ch)
          );
          const staggered = pickStaggeredPlatformTimes({
            dayType,
            niche: n,
            slotIndex: NICHE_TIE_ORDER[n],
            isToday: true,
            bakuNowHour: bakuNow.hour_baku,
            remainingPlatforms: remainingForNiche,
          });
          daySlots.push({
            date_baku: dateBaku,
            day_type: dayType,
            window_label: staggered.windowLabel,
            is_past_window: staggered.isPastWindow,
            time_baku: staggered.primaryTime,
            hour_baku: staggered.primaryHour,
            platform_times: {
              INSTAGRAM_REELS: staggered.igTime,
              TIKTOK: staggered.ttTime,
            },
            niche: n,
            account_handle: handles[n],
            platforms_remaining: remainingForNiche,
            platforms_completed: completedToday,
            ready_drafts_count: isInfoDay ? 0 : params.readyDraftsByNiche[n] || 0,
            needs_draft:
              !isInfoDay &&
              remainingForNiche.length > 0 &&
              (params.readyDraftsByNiche[n] || 0) === 0,
            suggested_draft: isInfoDay
              ? String(params.readyDraftItemsByNiche?.[n]?.bina_id || "").startsWith("INFO-")
                ? (params.readyDraftItemsByNiche?.[n] ?? null)
                : null
              : (params.readyDraftItemsByNiche?.[n] ?? null),
            is_info_day: isInfoDay,
            info_topic: isInfoDay ? INFO_DAY_TOPICS_BY_NICHE[n] : undefined,
            is_today: true,
            reason:
              remainingForNiche.length === 0
                ? `${staggered.windowLabel} • ${isInfoDay ? "Məlumat Videosu Günü (Paylaşıldı)" : "Paylaşıldı"}`
                : `${staggered.windowLabel} • 1/2 paylaşılıb (${remainingForNiche.join("+")} qalır)`,
          });
        }
      }
    }

    const effectiveSlotsForDay =
      isToday && dailyCap <= 3
        ? Math.max(0, dailyCap - daySlots.length)
        : slotsForDay;

    for (let s = 0; s < effectiveSlotsForDay; s++) {
      const candidatePool =
        dailyCap <= 3
          ? ACTIVE_CHANNEL_NICHES.filter((n) => !usedNichesForDay.has(n))
          : [...ACTIVE_CHANNEL_NICHES];
      const pool = candidatePool.length > 0 ? candidatePool : [...ACTIVE_CHANNEL_NICHES];

      const chosenNiche: ActiveChannelNiche = pool.sort((a, b) => {
        if (!isInfoDay) {
          const aHasDraft = (params.readyDraftsByNiche[a] || 0) > 0 ? 0 : 1;
          const bHasDraft = (params.readyDraftsByNiche[b] || 0) > 0 ? 0 : 1;
          if (aHasDraft !== bHasDraft) return aHasDraft - bHasDraft;
          if (simWeekCounts[a] !== simWeekCounts[b]) return simWeekCounts[a] - simWeekCounts[b];
        }
        return nicheTieOrder[a] - nicheTieOrder[b];
      })[0];

      usedNichesForDay.add(chosenNiche);
      simWeekCounts[chosenNiche] += 2; // 2 platforms per listing
      const draftsCount = params.readyDraftsByNiche[chosenNiche] || 0;
      const completedToday = isToday
        ? Array.from(completedPlatformsTodayByNiche[chosenNiche])
        : [];
      const remainingPlatforms = (["INSTAGRAM_REELS", "TIKTOK"] as const).filter(
        (ch) => !completedToday.includes(ch)
      );

      const staggered = pickStaggeredPlatformTimes({
        dayType,
        niche: chosenNiche,
        slotIndex: s,
        isToday,
        bakuNowHour: bakuNow.hour_baku,
        remainingPlatforms,
      });

      const candidateDraft = params.readyDraftItemsByNiche?.[chosenNiche] ?? null;
      const suggestedDraft = isInfoDay
        ? String(candidateDraft?.bina_id || "").startsWith("INFO-")
          ? candidateDraft
          : null
        : candidateDraft;

      daySlots.push({
        date_baku: dateBaku,
        day_type: dayType,
        window_label: staggered.windowLabel,
        is_past_window: staggered.isPastWindow,
        time_baku: staggered.primaryTime,
        hour_baku: staggered.primaryHour,
        platform_times: {
          INSTAGRAM_REELS: staggered.igTime,
          TIKTOK: staggered.ttTime,
        },
        niche: chosenNiche,
        account_handle: handles[chosenNiche],
        platforms_remaining: remainingPlatforms,
        platforms_completed: completedToday,
        ready_drafts_count: isInfoDay ? 0 : draftsCount,
        needs_draft: isInfoDay ? false : draftsCount === 0,
        suggested_draft: suggestedDraft,
        is_info_day: isInfoDay,
        info_topic: isInfoDay ? INFO_DAY_TOPICS_BY_NICHE[chosenNiche] : undefined,
        is_today: isToday,
        reason: isInfoDay
          ? `${staggered.windowLabel} • Məlumat Videosu Günü`
          : publishedRows.length < 10
            ? `${staggered.windowLabel} • TT ${staggered.ttTime} / IG ${staggered.igTime}`
            : `${staggered.windowLabel} • Bayesian + Bakı pik (TT ${staggered.ttTime} / IG ${staggered.igTime})`,
      });
    }

    daySlots.sort((a, b) => a.time_baku.localeCompare(b.time_baku));
    rolling7dSlots.push(...daySlots);
  }

  const todayNextSlot =
    rolling7dSlots.find(
      (s) =>
        s.is_today &&
        s.platforms_remaining.length > 0 &&
        !tickSet.has(s.slot_key || s.niche) &&
        !tickSet.has(s.niche) &&
        !s.is_past_window
    ) ||
    rolling7dSlots.find(
      (s) =>
        s.is_today &&
        s.platforms_remaining.length > 0 &&
        !tickSet.has(s.slot_key || s.niche) &&
        !tickSet.has(s.niche)
    ) ||
    null;
  const engagementHealth = computeEngagementHealth(publishedRows);
  const abSummary = computeAbSummary(publishedRows);
  const igAccountEntries = Object.values(params.igAccountInsights || {});
  const profileLinkTaps7d = igAccountEntries.reduce(
    (sum, item) => sum + Number(item?.profile_links_taps_7d || 0),
    0
  );
  const igTotalViews = publishedRows
    .filter((p) => p.channel !== "TIKTOK")
    .reduce((sum, p) => sum + Math.max(0, Number(p.views_count || 0)), 0);

  const diagnostics = computeSocialDiagnostics({
    publishedRows,
    leads30d: params.leads30d,
    videosThisWeek,
    weeklyTarget: config.weekly_video_target,
    daysSinceStart,
    avgWatchSec: engagementHealth.avg_watch_sec,
    totalSaves: engagementHealth.total_saves,
    igViews: igTotalViews,
    profileLinkTaps7d,
    hasIgAccountInsights: igAccountEntries.length > 0,
  });
  const contentTip = getDailyContentTip(bakuNow.date_baku);

  let lastPublishedToday: GrowthRoadmapPayload["last_published_today"] = null;
  let latestTodayMs = -1;
  const todayPublicationsStats: NonNullable<GrowthRoadmapPayload["today_publications_stats"]> = [];
  const commentedRecentPublications: NonNullable<
    GrowthRoadmapPayload["commented_recent_publications"]
  > = [];
  const olderPublications: NonNullable<
    GrowthRoadmapPayload["top_older_publications"]
  > = [];
  const cutoff30dBaku = addDaysToBakuDate(bakuNow.date_baku, -30);
  let prevCount = 0;
  let prevViews = 0;
  let prevLikes = 0;
  let prevSaves = 0;
  let prevWatchSum = 0;
  let prevWatchCount = 0;

  for (const row of publishedRows) {
    if (!row.published_at) continue;
    const d = new Date(row.published_at);
    if (Number.isNaN(d.getTime())) continue;
    const parts = getBakuDateParts(d);
    const niche = normalizeActiveNiche(String(row.channel_niche || "GENERAL"));
    const views = Math.max(0, Number(row.views_count || 0));
    const likes = Math.max(0, Number(row.likes_count || 0));
    const comments = Math.max(0, Number(row.comments_count || 0));
    const shares = Math.max(0, Number(row.shares_count || 0));
    const saves = Math.max(0, Number(row.saves_count || 0));
    const watch = row.avg_watch_sec != null && Number(row.avg_watch_sec) > 0 ? Number(row.avg_watch_sec) : null;
    const ms = d.getTime();
    const bakuD = new Date(ms + 4 * 60 * 60 * 1000);
    const timeBaku = `${String(bakuD.getUTCHours()).padStart(2, "0")}:${String(
      bakuD.getUTCMinutes()
    ).padStart(2, "0")}`;
    const handle = row.target_account_handle || handles[niche];
    const postUrl =
      typeof row.post_url === "string" && row.post_url.trim().length > 0
        ? row.post_url.trim()
        : null;

    if (comments > 0 && parts.date_baku >= cutoff30dBaku) {
      commentedRecentPublications.push({
        account_handle: handle,
        niche,
        channel: String(row.channel || "INSTAGRAM_REELS"),
        comments,
        time_baku: timeBaku,
        date_baku: parts.date_baku,
        post_url: postUrl,
        listing_title: row.listing_title ?? null,
        price_azn: row.price_azn ?? null,
        district: row.district ?? null,
        area_sqm: row.area_sqm ?? null,
      });
    }

    if (parts.date_baku === bakuNow.date_baku) {
      todayPublicationsStats.push({
        account_handle: handle,
        niche,
        channel: String(row.channel || "INSTAGRAM_REELS"),
        views,
        likes,
        comments,
        shares,
        saves,
        avg_watch_sec: watch,
        time_baku: timeBaku,
        post_url: postUrl,
      });
      if (ms > latestTodayMs) {
        latestTodayMs = ms;
        lastPublishedToday = {
          account_handle: handle,
          niche,
          published_at: d.toISOString(),
          time_baku: timeBaku,
          minutes_ago: Math.max(0, Math.round((now.getTime() - ms) / 60000)),
        };
      }
    } else {
      prevCount += 1;
      prevViews += views;
      prevLikes += likes;
      prevSaves += saves;
      if (watch !== null) {
        prevWatchSum += watch;
        prevWatchCount += 1;
      }
      if (views > 0 || likes > 0 || comments > 0) {
        const pubId = row.publication_id ? String(row.publication_id) : "";
        const base = pubId && params.dailyBaseByPubId ? params.dailyBaseByPubId[pubId] : undefined;
        olderPublications.push({
          account_handle: handle,
          niche,
          channel: String(row.channel || "INSTAGRAM_REELS"),
          views,
          likes,
          comments,
          views_delta: base ? Math.max(0, views - base.views) : null,
          likes_delta: base ? Math.max(0, likes - base.likes) : null,
          comments_delta: base ? Math.max(0, comments - base.comments) : null,
          date_baku: parts.date_baku,
          time_baku: timeBaku,
          post_url: postUrl,
        });
      }
    }
  }

  const previousPublicationsAvg =
    prevCount > 0
      ? {
          count: prevCount,
          avg_views: Math.round(prevViews / prevCount),
          avg_likes: Math.round((prevLikes / prevCount) * 10) / 10,
          avg_saves: Math.round((prevSaves / prevCount) * 10) / 10,
          avg_watch_sec:
            prevWatchCount > 0 ? Math.round((prevWatchSum / prevWatchCount) * 10) / 10 : 0,
        }
      : null;

  return {
    baku_now_iso: bakuNow.iso_baku,
    baku_today: bakuNow.date_baku,
    baku_hour: bakuNow.hour_baku,
    day_type: bakuNow.day_type,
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
    last_published_today: lastPublishedToday,
    today_publications_stats: todayPublicationsStats,
    commented_recent_publications: commentedRecentPublications.sort((a, b) =>
      `${b.date_baku} ${b.time_baku}`.localeCompare(`${a.date_baku} ${a.time_baku}`)
    ),
    older_top_has_delta: olderPublications.some(
      (p) => typeof p.views_delta === "number" && (p.views_delta > 0 || (p.likes_delta ?? 0) > 0 || (p.comments_delta ?? 0) > 0)
    ),
    top_older_publications: [...olderPublications]
      .sort((a, b) => {
        const aHas = typeof a.views_delta === "number";
        const bHas = typeof b.views_delta === "number";
        const aGain = aHas ? (a.comments_delta ?? 0) * 50 + (a.likes_delta ?? 0) * 10 + (a.views_delta ?? 0) : 0;
        const bGain = bHas ? (b.comments_delta ?? 0) * 50 + (b.likes_delta ?? 0) * 10 + (b.views_delta ?? 0) : 0;
        if (bGain !== aGain) return bGain - aGain;
        return (
          b.comments * 50 + b.likes * 10 + b.views -
          (a.comments * 50 + a.likes * 10 + a.views)
        );
      })
      .slice(0, 3),
    previous_publications_avg: previousPublicationsAvg,
    rolling_7d_slots: rolling7dSlots,
    content_tip: contentTip,
    engagement_health: engagementHealth,
    ab_summary: abSummary,
    diagnostics,
    ...(params.igAccountInsights ? { ig_account_insights: params.igAccountInsights } : {}),
    ...(params.tiktokAccountInsights ? { tiktok_account_insights: params.tiktokAccountInsights } : {}),
    daily_ticks: params.dailyTicks ?? [],
    scheduled_ticks: params.scheduledTicks ?? [],
    scheduled_times: params.scheduledTimes ?? {},
    is_info_day_today:
      !skipInfoDayDates.has(bakuNow.date_baku) &&
      (forceInfoDayDates.has(bakuNow.date_baku) ||
        (dailyCap >= 6
          ? isPhase2InfoDay({
              dateBaku: bakuNow.date_baku,
              startedAtIso: config.started_at,
              infoCadenceDays: config.info_cadence_days,
              skipInfoDayDates,
            })
          : infoDayWeekday !== null &&
            getBakuWeekdayUtc(bakuNow.date_baku) === infoDayWeekday)),
    is_weekly_review_day: getBakuWeekdayUtc(bakuNow.date_baku) === 0,
  };
}

export interface GrowthAdvisorExtras {
  autoRenderEnabled?: boolean;
  removedAlerts?: Array<{ bina_id?: string | null; title?: string | null }>;
  priceDropAlerts?: Array<{
    bina_id?: string | null;
    old_price?: number;
    new_price?: number;
    delta_pct?: number | null;
  }>;
}

export function formatGrowthContextForAdvisor(
  payload: GrowthRoadmapPayload,
  extras?: GrowthAdvisorExtras
): string {
  const top3Hours = [...payload.hourly_scores]
    .sort((a, b) => b.bayesian_score - a.bayesian_score)
    .slice(0, 3)
    .map((h) => `${String(h.hour_baku).padStart(2, "0")}:00(${h.bayesian_score})`)
    .join(", ");

  const nextCue = payload.today_next_slot
    ? `${payload.today_next_slot.time_baku} ${payload.today_next_slot.account_handle} (TT=${payload.today_next_slot.platform_times?.TIKTOK || payload.today_next_slot.time_baku}, IG=${payload.today_next_slot.platform_times?.INSTAGRAM_REELS || payload.today_next_slot.time_baku}; ${payload.today_next_slot.platforms_remaining.join("+")})`
    : "Bu gün üçün limit tamamlanıb";

  const ticks = new Set(payload.daily_ticks || []);
  const scheduledTicks = new Set(payload.scheduled_ticks || []);
  const todaySlots = payload.rolling_7d_slots.filter((s) => s.is_today);
  const isSlotTicked = (set: Set<string>, s: RecommendedSlot) =>
    set.has(s.slot_key || s.niche) || (payload.daily_listing_cap <= 3 && set.has(s.niche));
  const doneCount = todaySlots.filter(
    (s) => isSlotTicked(ticks, s) || s.platforms_remaining.length === 0
  ).length;
  const kokpitSummary =
    todaySlots.length > 0
      ? `CompletedToday=${doneCount}/${todaySlots.length}; ScheduledToday=[${(payload.scheduled_ticks || []).join(",")}]; TodayKokpit=[${todaySlots
          .map((s) => {
            const done = isSlotTicked(ticks, s) || s.platforms_remaining.length === 0;
            const sched = !done && isSlotTicked(scheduledTicks, s);
            const draftStr = s.is_info_day
              ? `INFO_DAY("${s.info_topic || "Məlumat"}")`
              : s.suggested_draft
                ? `draft=#${s.suggested_draft.bina_id}(${s.suggested_draft.price_azn ?? "?"}AZN)`
                : "no_draft";
            const status = done
              ? "PAYLASILDI_DONE"
              : sched
                ? "PLANLASDIRILIB_SCHEDULED"
                : s.is_past_window
                  ? "PAST_WINDOW"
                  : "UPCOMING";
            return `${s.account_handle}@${s.window_label || s.time_baku}[${status};${draftStr}]`;
          })
          .join(" | ")}].`
      : "TodayKokpit=[ALL_DONE].";

  const infoLabel =
    payload.daily_listing_cap >= 6
      ? payload.is_info_day_today
        ? `YES(every ${payload.config.info_cadence_days ?? 3}d)`
        : "NO"
      : payload.is_info_day_today
        ? "YES(Wed)"
        : "NO";
  const rhythmFlags = `AutoRender09_10=${extras?.autoRenderEnabled === true ? "ON" : extras?.autoRenderEnabled === false ? "OFF" : "UNKNOWN"}, InfoDayToday=${infoLabel}, WeeklyReviewDay=${payload.is_weekly_review_day ? "YES(Sun)" : "NO"}, DailyTicks=[${(payload.daily_ticks || []).join(",")}].`;

  let twoHourRuleLine = "";
  if (payload.last_published_today) {
    const last = payload.last_published_today;
    const remainMin = Math.max(0, 120 - last.minutes_ago);
    const nextAllowedMs = new Date(last.published_at).getTime() + 120 * 60 * 1000 + 4 * 60 * 60 * 1000;
    const nextD = new Date(nextAllowedMs);
    const nextBaku = `${String(nextD.getUTCHours()).padStart(2, "0")}:${String(
      nextD.getUTCMinutes()
    ).padStart(2, "0")}`;
    const spacingScope =
      payload.daily_listing_cap >= 6
        ? "Eyni hesabda minimum 2 saat fasilə (Phase 2)"
        : "Hesablar arası minimum 2 saat fasilə";
    twoHourRuleLine =
      remainMin > 0
        ? `LastPublishedToday=${last.account_handle} at ${last.time_baku} Bakı (${last.minutes_ago}m ago). TWO_HOUR_RULE_ACTIVE: ${spacingScope} qanununa görə ${nextBaku} Bakı vaxtınadək (${remainMin} dəq) növbəti paylaşım etmək OLMAZ (əgər ${nextBaku} artıq gecə 22:00-dan sonraya düşürsə, qalan hesabı BU GÜN PAYLAŞMAQ OLMAZ — sabaha saxla).`
        : `LastPublishedToday=${last.account_handle} at ${last.time_baku} Bakı (${last.minutes_ago}m ago, 2h cooldown cleared).`;
  }

  const livenessAlerts: string[] = [];
  if (extras?.removedAlerts?.length) {
    livenessAlerts.push(
      `SoldRemoved=[${extras.removedAlerts.map((r) => `#${r.bina_id || "?"}`).join(",")}]`
    );
  }
  if (extras?.priceDropAlerts?.length) {
    livenessAlerts.push(
      `PriceDrops=[${extras.priceDropAlerts
        .map((p) => `#${p.bina_id || "?"}(${p.old_price ?? "?"}->${p.new_price ?? "?"})`)
        .join(",")}]`
    );
  }

  const eh = payload.engagement_health
    ? `IG_ER=${payload.engagement_health.ig_er_pct}% TT_ER=${payload.engagement_health.tiktok_er_pct}% ShareRate=${payload.engagement_health.share_rate_pct}%${payload.engagement_health.total_saves ? ` Saves=${payload.engagement_health.total_saves}` : ""}${payload.engagement_health.avg_watch_sec ? ` AvgWatch=${payload.engagement_health.avg_watch_sec}s` : ""}.`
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
  const tip = payload.content_tip
    ? `DailyContentTip="${payload.content_tip.title}" (${payload.content_tip.target_account}).`
    : "";
  const igAcct = payload.ig_account_insights
    ? `IGAccounts=[${Object.entries(payload.ig_account_insights)
        .map(
          ([n, v]) =>
            `${n}:${v.followers_count}fol/+${v.follows_7d}w/taps=${v.profile_links_taps_7d}${
              v.demographics_unlocked && v.top_cities[0] ? `/city=${v.top_cities[0].label}` : ""
            }`
        )
        .join(", ")}].`
    : "";
  const ttAcct = payload.tiktok_account_insights
    ? `TikTokAccounts=[${Object.entries(payload.tiktok_account_insights)
        .map(([n, v]) => `${n}:${v.follower_count}fol/likes=${v.likes_count}/vids=${v.video_count}`)
        .join(", ")}].`
    : "";

  return [
    `GROWTH_ROADMAP (Baku ${payload.baku_today} ${String(payload.baku_hour).padStart(2, "0")}:00 ${payload.day_type || ""}):`,
    `Phase=${payload.phase} (Day ${payload.days_since_start}), DailyCap=${payload.daily_listing_cap}, RemainingToday=${payload.remaining_today_listings}.`,
    `30d=${payload.milestones.videos_30d} posts / ${payload.milestones.views_30d} views (target ${payload.milestones.monthly_view_target}) / ${payload.milestones.leads_30d} leads.`,
    `TopBayesianBakuHours=${top3Hours}. NextSlot=${nextCue}.`,
    kokpitSummary,
    rhythmFlags,
    twoHourRuleLine,
    livenessAlerts.join(" "),
    eh,
    ab,
    diag,
    tip,
    igAcct,
    ttAcct,
  ]
    .filter(Boolean)
    .join(" ");
}
