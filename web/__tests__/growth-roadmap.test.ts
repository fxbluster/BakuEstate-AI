import { describe, expect, it } from "vitest";
import {
  buildGrowthRoadmapPayload,
  computeSocialDiagnostics,
  normalizeGrowthPlanConfig,
  parseSlotKeyFromStorage,
  type RoadmapPublicationInput,
} from "@/lib/growth-roadmap";

function makePub(
  overrides: Partial<RoadmapPublicationInput>
): RoadmapPublicationInput {
  return {
    listing_id: "l-1",
    bina_id: "6700001",
    channel: "INSTAGRAM_REELS",
    channel_niche: "AFFORDABLE",
    published_at: "2026-12-10T10:00:00Z",
    status: "PUBLISHED",
    views_count: 500,
    likes_count: 10,
    comments_count: 1,
    shares_count: 0,
    saves_count: 1,
    ...overrides,
  };
}

describe("growth-roadmap Phase 2 dual-slot & IG gate", () => {
  it("normalizes invalid info_cadence_days values to default 3 and preserves null", () => {
    expect(normalizeGrowthPlanConfig({ info_cadence_days: 2 }).info_cadence_days).toBe(2);
    expect(normalizeGrowthPlanConfig({ info_cadence_days: 7 }).info_cadence_days).toBe(7);
    expect(normalizeGrowthPlanConfig({ info_cadence_days: null }).info_cadence_days).toBeNull();
    expect(normalizeGrowthPlanConfig({ info_cadence_days: 5 }).info_cadence_days).toBe(3);
    expect(normalizeGrowthPlanConfig({ info_cadence_days: 0 }).info_cadence_days).toBe(3);
  });

  it("shims legacy niche-only tick keys correctly for Phase 1 vs Phase 2", () => {
    expect(parseSlotKeyFromStorage("AFFORDABLE", false)).toBe("AFFORDABLE");
    expect(parseSlotKeyFromStorage("AFFORDABLE", true)).toBe("AFFORDABLE:LISTING");
    expect(parseSlotKeyFromStorage("LUXURY:INFO", true)).toBe("LUXURY:INFO");
  });

  it("emits 6 non-overlapping slots on Phase 2 Info days and 3 LISTING slots on non-Info days", () => {
    const emptyDrafts = { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 };
    const infoDayPayload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-23T06:00:00Z"), // Day 16 (diff = 15, % 3 === 0)
      growthPlanRaw: {
        started_at: "2026-12-08T00:00:00Z",
        daily_listing_cap_override: 6,
        info_cadence_days: 3,
      },
      publications: [],
      readyDraftsByNiche: emptyDrafts,
      readyInfoDraftsByNiche: emptyDrafts,
      leads30d: 0,
    });
    const todayInfoSlots = infoDayPayload.rolling_7d_slots.filter((s) => s.is_today);
    expect(todayInfoSlots).toHaveLength(6);
    expect(todayInfoSlots.filter((s) => s.slot_kind === "INFO")).toHaveLength(3);
    expect(todayInfoSlots.filter((s) => s.slot_kind === "LISTING")).toHaveLength(3);
    // Ensure >= 2h per account between INFO and LISTING slots
    for (const niche of ["AFFORDABLE", "GENERAL", "LUXURY"] as const) {
      const pair = todayInfoSlots.filter((s) => s.niche === niche);
      expect(pair).toHaveLength(2);
      const mins = pair
        .map((p) => {
          const [hh, mm] = p.time_baku.split(":").map(Number);
          return hh * 60 + mm;
        })
        .sort((a, b) => a - b);
      expect(mins[1] - mins[0]).toBeGreaterThanOrEqual(120);
    }

    const nonInfoDayPayload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-24T06:00:00Z"), // diff = 16 (% 3 !== 0)
      growthPlanRaw: {
        started_at: "2026-12-08T00:00:00Z",
        daily_listing_cap_override: 6,
        info_cadence_days: 3,
      },
      publications: [],
      readyDraftsByNiche: emptyDrafts,
      readyInfoDraftsByNiche: emptyDrafts,
      leads30d: 0,
    });
    const todayListingOnly = nonInfoDayPayload.rolling_7d_slots.filter((s) => s.is_today);
    expect(todayListingOnly).toHaveLength(3);
    expect(todayListingOnly.every((s) => s.slot_kind === "LISTING")).toBe(true);
  });

  it("keeps Phase 1 (dailyCap <= 3) unchanged even when info_cadence_days is set", () => {
    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-23T06:00:00Z"),
      growthPlanRaw: {
        started_at: "2026-12-15T00:00:00Z",
        info_cadence_days: 3,
      },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });
    expect(payload.daily_listing_cap).toBe(3);
    expect(payload.rolling_7d_slots.filter((s) => s.is_today)).toHaveLength(3);
  });

  it("gates TIKTOK_ONLY_INFO diagnostic properly on sample size, baselines, and both thresholds", () => {
    const now = new Date("2026-12-30T12:00:00Z");
    const baseline = [
      makePub({ channel_niche: "AFFORDABLE", views_count: 500 }),
      makePub({ channel_niche: "AFFORDABLE", views_count: 520 }),
      makePub({ channel_niche: "AFFORDABLE", views_count: 480 }),
      makePub({ channel_niche: "GENERAL", views_count: 400 }),
      makePub({ channel_niche: "GENERAL", views_count: 420 }),
      makePub({ channel_niche: "GENERAL", views_count: 380 }),
    ];

    const infoSet = (count: number, igViews: number, ttViews: number, singleAccount = false) =>
      Array.from({ length: count }, (_, idx) => {
        const niche = singleAccount ? "AFFORDABLE" : idx % 2 === 0 ? "AFFORDABLE" : "GENERAL";
        return [
          makePub({
            bina_id: `INFO-20261220-${idx}`,
            channel: "INSTAGRAM_REELS",
            channel_niche: niche,
            views_count: igViews,
            published_at: "2026-12-20T10:00:00Z",
          }),
          makePub({
            bina_id: `INFO-20261220-${idx}`,
            channel: "TIKTOK",
            channel_niche: niche,
            views_count: ttViews,
            published_at: "2026-12-20T10:00:00Z",
          }),
        ];
      }).flat();

    // n = 5 -> no emit
    const res5 = computeSocialDiagnostics({
      publishedRows: [...baseline, ...infoSet(5, 10, 200)],
      leads30d: 1,
      videosThisWeek: 5,
      weeklyTarget: 5,
      daysSinceStart: 20,
      now,
    });
    expect(res5.some((d) => d.code === "TIKTOK_ONLY_INFO")).toBe(false);

    // n = 6, single account -> no emit
    const resSingle = computeSocialDiagnostics({
      publishedRows: [...baseline, ...infoSet(6, 10, 200, true)],
      leads30d: 1,
      videosThisWeek: 6,
      weeklyTarget: 5,
      daysSinceStart: 20,
      now,
    });
    expect(resSingle.some((d) => d.code === "TIKTOK_ONLY_INFO")).toBe(false);

    // n = 6, 2 accounts, meets only one threshold (IG=150 vs TT=1000 <20%, but IG=150 vs Listing=450 >=25%) -> no emit
    const resOneThresh = computeSocialDiagnostics({
      publishedRows: [...baseline, ...infoSet(6, 150, 1000)],
      leads30d: 1,
      videosThisWeek: 6,
      weeklyTarget: 5,
      daysSinceStart: 20,
      now,
    });
    expect(resOneThresh.some((d) => d.code === "TIKTOK_ONLY_INFO")).toBe(false);

    // n = 6, 2 accounts, zero TT denominator -> no emit
    const resZero = computeSocialDiagnostics({
      publishedRows: [...baseline, ...infoSet(6, 10, 0)],
      leads30d: 1,
      videosThisWeek: 6,
      weeklyTarget: 5,
      daysSinceStart: 20,
      now,
    });
    expect(resZero.some((d) => d.code === "TIKTOK_ONLY_INFO")).toBe(false);

    // n = 6, 2 accounts, meets both thresholds -> emit TIKTOK_ONLY_INFO with severity "warn"
    const resEmit = computeSocialDiagnostics({
      publishedRows: [...baseline, ...infoSet(6, 10, 200)],
      leads30d: 1,
      videosThisWeek: 6,
      weeklyTarget: 5,
      daysSinceStart: 20,
      now,
    });
    const diag = resEmit.find((d) => d.code === "TIKTOK_ONLY_INFO");
    expect(diag).toBeDefined();
    expect(diag?.severity).toBe("warn");
  });
});
