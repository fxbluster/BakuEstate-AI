import type { ActiveChannelNiche } from "@/lib/types";

/**
 * Instagram requires at least 20 minutes lead time for scheduling Reels.
 * We enforce 25 minutes to leave a 5-minute buffer for opening & uploading.
 */
export const MIN_SCHEDULE_LEAD_MINUTES = 25;

/**
 * Minimum spacing between scheduled/published posts across our accounts.
 */
export const ACCOUNT_SPACING_MINUTES = 120;

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseHHMMToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const m = HHMM_REGEX.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const clamped = safe % (24 * 60);
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function ceilToNext5Minutes(totalMinutes: number): number {
  return Math.ceil(totalMinutes / 5) * 5;
}

export function getBakuClockParts(now: Date = new Date()): {
  dateBaku: string;
  hour: number;
  minute: number;
  totalMinutes: number;
  hhmm: string;
} {
  const baku = new Date(now.getTime() + 4 * 60 * 60 * 1000);
  const year = baku.getUTCFullYear();
  const month = String(baku.getUTCMonth() + 1).padStart(2, "0");
  const day = String(baku.getUTCDate()).padStart(2, "0");
  const hour = baku.getUTCHours();
  const minute = baku.getUTCMinutes();
  const totalMinutes = hour * 60 + minute;
  return {
    dateBaku: `${year}-${month}-${day}`,
    hour,
    minute,
    totalMinutes,
    hhmm: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

export function getMinAllowedScheduleMinutes(
  now: Date = new Date(),
  leadMinutes: number = MIN_SCHEDULE_LEAD_MINUTES
): number {
  const { totalMinutes } = getBakuClockParts(now);
  return ceilToNext5Minutes(totalMinutes + Math.max(0, leadMinutes));
}

export function isValidScheduledTimeHHMM(value: string | null | undefined): boolean {
  return parseHHMMToMinutes(value) !== null;
}

export interface SchedulePlanSlotInput {
  niche: ActiveChannelNiche;
  account_handle: string;
  default_time_baku: string;
  is_done: boolean;
  is_scheduled: boolean;
  scheduled_time?: string | null;
}

export interface ComputedSlotSchedule {
  niche: ActiveChannelNiche;
  status: "DONE" | "SCHEDULED" | "TO_SCHEDULE";
  recommended_time: string;
  scheduled_time: string | null;
  is_past_default: boolean;
  overflows_day: boolean;
}

/**
 * Computes concrete recommended schedule times for every slot today:
 * - Never earlier than (now + 25 min) rounded up to the next 5-minute mark.
 * - Keeps at least `spacingMinutes` (120 min) between published posts,
 *   already-scheduled posts, and the remaining recommended posts.
 * - Automatically recalculates remaining slots whenever a post is scheduled
 *   or published at a different time.
 */
export function computeDynamicSchedulePlan(params: {
  slots: SchedulePlanSlotInput[];
  lastPublishedTimeBaku?: string | null;
  now?: Date;
  leadMinutes?: number;
  spacingMinutes?: number;
}): Partial<Record<ActiveChannelNiche, ComputedSlotSchedule>> {
  const now = params.now ?? new Date();
  const leadMinutes = params.leadMinutes ?? MIN_SCHEDULE_LEAD_MINUTES;
  const spacingMinutes = params.spacingMinutes ?? ACCOUNT_SPACING_MINUTES;
  const minNow = getMinAllowedScheduleMinutes(now, leadMinutes);

  const occupied: number[] = [];
  const lastPubMin = parseHHMMToMinutes(params.lastPublishedTimeBaku);
  if (lastPubMin !== null) {
    occupied.push(lastPubMin);
  }

  for (const s of params.slots) {
    if (!s.is_done && s.is_scheduled) {
      const schedMin = parseHHMMToMinutes(s.scheduled_time);
      if (schedMin !== null) {
        occupied.push(schedMin);
      }
    }
  }

  const pickNextFreeMinute = (startCandidate: number): number => {
    let m = ceilToNext5Minutes(Math.max(startCandidate, minNow));
    // Guard against infinite loop
    for (let i = 0; i < 20; i++) {
      const conflict = occupied.find((occ) => Math.abs(m - occ) < spacingMinutes);
      if (conflict === undefined) break;
      m = ceilToNext5Minutes(Math.max(m + 5, conflict + spacingMinutes));
    }
    return m;
  };

  const result: Partial<Record<ActiveChannelNiche, ComputedSlotSchedule>> = {};

  for (const s of params.slots) {
    const defaultMin = parseHHMMToMinutes(s.default_time_baku);
    const isPastDefault = defaultMin !== null && defaultMin < minNow;

    if (s.is_done) {
      result[s.niche] = {
        niche: s.niche,
        status: "DONE",
        recommended_time: s.default_time_baku,
        scheduled_time: s.scheduled_time ?? null,
        is_past_default: isPastDefault,
        overflows_day: false,
      };
      continue;
    }

    if (s.is_scheduled) {
      const schedTime = isValidScheduledTimeHHMM(s.scheduled_time)
        ? String(s.scheduled_time).trim()
        : s.default_time_baku;
      result[s.niche] = {
        niche: s.niche,
        status: "SCHEDULED",
        recommended_time: schedTime,
        scheduled_time: schedTime,
        is_past_default: isPastDefault,
        overflows_day: false,
      };
      continue;
    }

    const baseCandidate = defaultMin !== null ? Math.max(defaultMin, minNow) : minNow;
    const chosenMin = pickNextFreeMinute(baseCandidate);
    occupied.push(chosenMin);

    const overflowsDay = chosenMin >= 24 * 60;
    result[s.niche] = {
      niche: s.niche,
      status: "TO_SCHEDULE",
      recommended_time: overflowsDay ? "23:55" : formatMinutesToHHMM(chosenMin),
      scheduled_time: null,
      is_past_default: isPastDefault,
      overflows_day: overflowsDay,
    };
  }

  return result;
}
