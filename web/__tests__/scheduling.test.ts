import { describe, expect, it } from "vitest";
import {
  computeDynamicSchedulePlan,
  getMinAllowedScheduleMinutes,
  MIN_SCHEDULE_LEAD_MINUTES,
} from "@/lib/scheduling";

function bakuDate(hh: number, mm: number): Date {
  // Baku is UTC+4
  const utcHour = (hh - 4 + 24) % 24;
  return new Date(Date.UTC(2026, 11, 22, utcHour, mm, 0));
}

describe("Dynamic scheduling engine (min +25m lead, 2h spacing)", () => {
  it("enforces at least 25-minute lead time rounded up to the next 5 minutes", () => {
    expect(MIN_SCHEDULE_LEAD_MINUTES).toBe(25);
    // 14:19 Baku + 25m = 14:44 -> ceil to 5m = 14:45
    expect(getMinAllowedScheduleMinutes(bakuDate(14, 19))).toBe(14 * 60 + 45);
    // 00:19 Baku + 25m = 00:44 -> ceil to 5m = 00:45
    expect(getMinAllowedScheduleMinutes(bakuDate(0, 19))).toBe(45);
  });

  it("recalculates remaining slots with 2-hour spacing when one video is scheduled", () => {
    const plan = computeDynamicSchedulePlan({
      now: bakuDate(13, 0),
      slots: [
        {
          niche: "AFFORDABLE",
          account_handle: "@baku.serfeli.evler",
          default_time_baku: "12:45",
          is_done: false,
          is_scheduled: true,
          scheduled_time: "15:00",
        },
        {
          niche: "GENERAL",
          account_handle: "@bakuestate.official",
          default_time_baku: "15:30",
          is_done: false,
          is_scheduled: false,
        },
        {
          niche: "LUXURY",
          account_handle: "@bakuestate.premium",
          default_time_baku: "18:30",
          is_done: false,
          is_scheduled: false,
        },
      ],
    });

    expect(plan.AFFORDABLE?.status).toBe("SCHEDULED");
    expect(plan.AFFORDABLE?.scheduled_time).toBe("15:00");
    // 15:30 conflicts with 15:00 (2h rule) -> pushed to 17:00
    expect(plan.GENERAL?.recommended_time).toBe("17:00");
    // 18:30 conflicts with 17:00 (2h rule) -> pushed to 19:00
    expect(plan.LUXURY?.recommended_time).toBe("19:00");
  });

  it("respects lastPublishedTimeBaku when recommending next schedule times", () => {
    const plan = computeDynamicSchedulePlan({
      now: bakuDate(14, 0),
      lastPublishedTimeBaku: "13:30",
      slots: [
        {
          niche: "GENERAL",
          account_handle: "@bakuestate.official",
          default_time_baku: "14:00",
          is_done: false,
          is_scheduled: false,
        },
      ],
    });

    expect(plan.GENERAL?.recommended_time).toBe("15:30");
  });

  it("pushes past-midnight slots to overflow_day=true", () => {
    const plan = computeDynamicSchedulePlan({
      now: bakuDate(22, 10),
      slots: [
        {
          niche: "AFFORDABLE",
          account_handle: "@baku.serfeli.evler",
          default_time_baku: "12:45",
          is_done: false,
          is_scheduled: false,
        },
        {
          niche: "GENERAL",
          account_handle: "@bakuestate.official",
          default_time_baku: "18:30",
          is_done: false,
          is_scheduled: false,
        },
      ],
    });

    expect(plan.AFFORDABLE?.recommended_time).toBe("22:35");
    expect(plan.AFFORDABLE?.overflows_day).toBe(false);
    expect(plan.GENERAL?.overflows_day).toBe(true);
  });
});
