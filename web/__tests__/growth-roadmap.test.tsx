import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  BAKU_HOURLY_PRIORS,
  BAKU_SCHEDULE_PRIORS,
  buildGrowthRoadmapPayload,
  buildHourlyPerfFromPublications,
  computeBayesianHourScores,
  computePostingStreak,
  formatGrowthContextForAdvisor,
  getBakuDateParts,
  getBakuDayType,
  resolveDailyListingCap,
} from "@/lib/growth-roadmap";
import { loadAgencyGrowthRoadmap } from "@/lib/growth-roadmap-server";
import { DailySlotCue } from "@/components/DailySlotCue";
import { GrowthRoadmapPanel } from "@/components/GrowthRoadmapPanel";

describe("growth-roadmap Bayesian & stateless engine", () => {
  it("converts UTC timestamps to Asia/Baku (+4) date and hour", () => {
    // 15:30 UTC -> 19:30 Baku
    const parts = getBakuDateParts(new Date("2026-12-12T15:30:00Z"));
    expect(parts.date_baku).toBe("2026-12-12");
    expect(parts.hour_baku).toBe(19);
  });

  it("keeps ~91% prior weight at N=1 even on extreme views, and shifts at N=20", () => {
    const oneOutlier = computeBayesianHourScores([
      {
        baku_hour: 3,
        target_niche: "GENERAL",
        channel: "TIKTOK",
        post_count: 1,
        avg_views: 50000, // clamped to 100
      },
    ]);
    const h3One = oneOutlier.find((h) => h.hour_baku === 3)!;
    // (15 * 10 + 100 * 1) / 11 = 22.7
    expect(h3One.prior_score).toBe(BAKU_HOURLY_PRIORS[3]);
    expect(h3One.bayesian_score).toBeCloseTo(22.7, 1);

    const twentyHigh = computeBayesianHourScores([
      {
        baku_hour: 14,
        target_niche: "GENERAL",
        channel: "TIKTOK",
        post_count: 20,
        avg_views: 4400, // 2x median -> 100
      },
    ]);
    const h14 = twentyHigh.find((h) => h.hour_baku === 14)!;
    // (50 * 10 + 100 * 20) / 30 = 83.3
    expect(h14.bayesian_score).toBeCloseTo(83.3, 1);
  });

  it("computes remaining quota and partial IG-only platform completion statelessly", () => {
    const now = new Date("2026-12-12T12:00:00Z"); // 16:00 Baku
    const payload = buildGrowthRoadmapPayload({
      now,
      growthPlanRaw: { started_at: "2026-12-12T00:00:00Z", daily_listing_cap_override: 2 },
      publications: [
        {
          listing_id: "listing-1",
          channel: "INSTAGRAM_REELS",
          channel_niche: "AFFORDABLE",
          published_at: "2026-12-12T10:00:00Z",
          status: "PUBLISHED",
          views_count: 120,
        },
      ],
      readyDraftsByNiche: { AFFORDABLE: 2, GENERAL: 1, LUXURY: 1 },
      leads30d: 1,
    });

    expect(payload.phase).toBe("WARMUP_14D");
    expect(payload.published_today_listings).toBe(1);
    expect(payload.remaining_today_listings).toBe(1);
    expect(payload.today_next_slot).not.toBeNull();
    expect(payload.rolling_7d_slots.length).toBeGreaterThan(0);
    expect(buildHourlyPerfFromPublications(payload.milestones ? [] : []).length).toBe(0);
  });

  it("renders DailySlotCue and GrowthRoadmapPanel with roadmap data", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, data: null }),
      })
    );

    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-12T12:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-10T00:00:00Z" },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });

    render(<DailySlotCue initialRoadmap={payload} />);
    expect(screen.getByText(/Yol Xəritəsi/i)).not.toBeNull();

    render(<GrowthRoadmapPanel roadmap={payload} memberRole="ADMIN" />);
    expect(screen.getByText(/Bugünkü 3 Video/i)).not.toBeNull();
    expect(screen.getByText(/7 Günlük Plan/i)).not.toBeNull();
    expect(screen.getByText(/6 Kanal İzləyici & Performans/i)).not.toBeNull();

    // Layer 4 is collapsed by default
    expect(screen.queryByText(/6 Kanal Balansı/i)).toBeNull();
    const detailsBtn = screen.getByRole("button", { name: /Texniki Detallar & Ayarlar/i });
    fireEvent.click(detailsBtn);
    expect(screen.getByText(/6 Kanal Balansı/i)).not.toBeNull();

    vi.unstubAllGlobals();
  });

  it("computes engagement_health, ab_summary winners, and diagnostics triggers", () => {
    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-12T12:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-01T00:00:00Z" },
      publications: [
        {
          listing_id: "l1",
          channel: "INSTAGRAM_REELS",
          channel_niche: "GENERAL",
          published_at: "2026-12-11T15:00:00Z",
          status: "PUBLISHED",
          views_count: 1000,
          likes_count: 20,
          comments_count: 5,
          shares_count: 10,
          hook_type: "PRICE_FIRST",
          duration_bucket: "25-35s",
        },
        {
          listing_id: "l2",
          channel: "TIKTOK",
          channel_niche: "GENERAL",
          published_at: "2026-12-11T16:00:00Z",
          status: "PUBLISHED",
          views_count: 4500,
          likes_count: 100,
          comments_count: 20,
          shares_count: 30,
          saves_count: 12,
          avg_watch_sec: 14.5,
          hook_type: "PRICE_FIRST",
          duration_bucket: "25-35s",
        },
        {
          listing_id: "l1",
          channel: "TIKTOK",
          channel_niche: "GENERAL",
          published_at: "2026-12-11T15:05:00Z",
          status: "PUBLISHED",
          views_count: 0,
          likes_count: 0,
          comments_count: 0,
          shares_count: 0,
        },
        {
          listing_id: "l3",
          channel: "INSTAGRAM_REELS",
          channel_niche: "AFFORDABLE",
          published_at: "2026-12-10T15:00:00Z",
          status: "PUBLISHED",
          views_count: 200,
          likes_count: 2,
          comments_count: 0,
          shares_count: 0,
          hook_type: "LOCATION_FIRST",
          duration_bucket: "40-50s",
        },
      ],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 0 },
      leads30d: 0,
    });

    expect(payload.milestones.videos_this_week).toBe(3); // l1 (IG+TT deduplicated), l2, l3
    expect(payload.engagement_health).toBeDefined();
    // IG: (20+5+10 + 2+0+0) / 1200 = 37 / 1200 = 3.08%
    expect(payload.engagement_health?.ig_er_pct).toBeCloseTo(3.08, 2);
    // TikTok: (100+20+30) / 4500 = 150 / 4500 = 3.33%
    expect(payload.engagement_health?.tiktok_er_pct).toBeCloseTo(3.33, 2);
    // Share rate: (10+30+0) / 5700 = 0.70%
    expect(payload.engagement_health?.share_rate_pct).toBeCloseTo(0.7, 2);
    expect(payload.engagement_health?.total_saves).toBe(12);
    expect(payload.engagement_health?.avg_watch_sec).toBe(14.5);

    expect(payload.ab_summary?.winning_hook).toBe("PRICE_FIRST");
    expect(payload.ab_summary?.winning_duration).toBe("25-35s");

    const diagIds = (payload.diagnostics || []).map((d) => d.id);
    expect(diagIds).toContain("cold-start");
    expect(diagIds).toContain("viral-no-leads");
    expect(diagIds).toContain("platform-gap");

    const advisorText = formatGrowthContextForAdvisor(payload);
    expect(advisorText).toContain("IG_ER=3.08%");
    expect(advisorText).toContain("WinningHook=PRICE_FIRST");

    render(<GrowthRoadmapPanel roadmap={payload} memberRole="ADMIN" />);
    expect(screen.getByText(/Qalib Hook: PRICE_FIRST/i)).not.toBeNull();
    expect(screen.getByText(/Qalib Müddət: 25-35s/i)).not.toBeNull();
    expect(payload.diagnostics?.some((d) => /Baxış Var, Amma 0 Müştəri/i.test(d.title))).toBe(true);
    expect(screen.getByText(/Bazar günü/i)).not.toBeNull();
  });

  it("computes Baku posting streak across edge cases", () => {
    expect(computePostingStreak([], "2026-12-13")).toBe(0);
    expect(computePostingStreak(["bad-date", "2026-12-14"], "2026-12-13")).toBe(0);
    expect(
      computePostingStreak(["2026-12-13", "2026-12-13", "2026-12-12", "2026-12-10"], "2026-12-13")
    ).toBe(2);
    expect(computePostingStreak(["2026-12-12", "2026-12-11"], "2026-12-13")).toBe(2);
    expect(computePostingStreak(["2026-12-11"], "2026-12-13")).toBe(0);

    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-13T10:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-10T00:00:00Z" },
      publications: [
        {
          listing_id: "a",
          channel: "INSTAGRAM_REELS",
          published_at: "2026-12-12T20:30:00Z",
          status: "PUBLISHED",
          views_count: 100,
        },
        {
          listing_id: "b",
          channel: "TIKTOK",
          published_at: "2026-12-12T10:00:00Z",
          status: "PUBLISHED",
          views_count: 100,
        },
      ],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });
    expect(payload.milestones.streak_days).toBe(2);
  });

  it("renders Sintez edge states: completed today, >100% ring clamp, and BROKER hiding config form", () => {
    const base = buildGrowthRoadmapPayload({
      now: new Date("2026-12-13T10:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-10T00:00:00Z", weekly_video_target: 0 },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 0, GENERAL: 0, LUXURY: 0 },
      leads30d: 0,
    });

    const completedPayload = {
      ...base,
      remaining_today_listings: 0,
      today_next_slot: null,
      rolling_7d_slots: base.rolling_7d_slots.filter((s) => !s.is_today),
      milestones: {
        ...base.milestones,
        videos_this_week: 10,
        weekly_video_target: 7,
        streak_days: 4,
      },
    };

    const { container } = render(
      <GrowthRoadmapPanel roadmap={completedPayload} memberRole="BROKER" />
    );
    expect(screen.getByText(/Bu günün 3 videosu tamamlandı/i)).not.toBeNull();
    expect(screen.getByText(/4 gün seriya/i)).not.toBeNull();
    expect(screen.getByText("10/7")).not.toBeNull();
    // SVG ring stroke-dashoffset clamped >= 0 even at 10/7 (>100%)
    const circles = container.querySelectorAll("circle[data-ring-progress]");
    expect(circles.length).toBe(3);
    circles.forEach((c) => {
      const offset = Number(c.getAttribute("stroke-dashoffset"));
      expect(offset).toBeGreaterThanOrEqual(0);
    });

    // Today's bucket in 7-day timeline shows Tamamlanıb when remaining_today_listings === 0
    expect(screen.getAllByText(/Tamamlanıb/i).length).toBeGreaterThan(0);

    // Expanding Texniki Detallar & Ayarlar as BROKER must NOT show config form
    fireEvent.click(screen.getByRole("button", { name: /Texniki Detallar & Ayarlar/i }));
    expect(screen.getByText(/6 Kanal Balansı/i)).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Hədəfləri Yadda Saxla/i })).toBeNull();
  });

  it("supports 4-day-type Baku priors, 3-listings/day Phase 1 cap, and >=45m IG/TikTok stagger", () => {
    expect(getBakuDayType("2026-12-13")).toBe("SUNDAY");
    expect(getBakuDayType("2026-12-12")).toBe("SATURDAY");
    expect(getBakuDayType("2026-12-11")).toBe("FRIDAY");
    expect(getBakuDayType("2026-12-10")).toBe("WEEKDAY");

    expect(resolveDailyListingCap(1, null)).toBe(3);
    expect(resolveDailyListingCap(14, null)).toBe(3);
    expect(resolveDailyListingCap(15, null)).toBe(6);
    expect(resolveDailyListingCap(5, 2)).toBe(2);

    const sundayTT = computeBayesianHourScores([], 10, {
      dayType: "SUNDAY",
      channel: "TIKTOK",
    });
    const sundayIG = computeBayesianHourScores([], 10, {
      dayType: "SUNDAY",
      channel: "INSTAGRAM_REELS",
    });
    expect(sundayTT.find((h) => h.hour_baku === 10)!.prior_score).toBe(
      BAKU_SCHEDULE_PRIORS.SUNDAY.TIKTOK[10]
    );
    expect(sundayTT.find((h) => h.hour_baku === 10)!.prior_score).toBeGreaterThan(
      sundayIG.find((h) => h.hour_baku === 10)!.prior_score
    );
    expect(sundayIG.find((h) => h.hour_baku === 13)!.prior_score).toBeGreaterThan(
      sundayTT.find((h) => h.hour_baku === 13)!.prior_score
    );

    // Sunday morning 08:00 Baku (04:00 UTC)
    const sundayPayload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-13T04:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-10T00:00:00Z" },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });

    expect(sundayPayload.day_type).toBe("SUNDAY");
    expect(sundayPayload.daily_listing_cap).toBe(3);
    expect(sundayPayload.content_tip).toBeDefined();
    expect(sundayPayload.rolling_7d_slots.length).toBe(21); // 7 days * 3 accounts (including Wednesday info day)

    for (const slot of sundayPayload.rolling_7d_slots) {
      const ig = slot.platform_times?.INSTAGRAM_REELS;
      const tt = slot.platform_times?.TIKTOK;
      expect(ig).toBeDefined();
      expect(tt).toBeDefined();
      const [igH, igM] = ig!.split(":").map(Number);
      const [ttH, ttM] = tt!.split(":").map(Number);
      const diffMin = Math.abs(igH * 60 + igM - (ttH * 60 + ttM));
      expect(diffMin).toBeGreaterThanOrEqual(45);
    }

    render(<GrowthRoadmapPanel roadmap={sundayPayload} memberRole="ADMIN" />);
    expect(screen.getByText("Bazar")).not.toBeNull();
    expect(screen.getByText(/Həftəlik Hesabat & Format Qərarı/i)).not.toBeNull();
    expect(screen.getAllByText(/TikTok \d{2}:\d{2}/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/IG Reels \d{2}:\d{2}/i).length).toBeGreaterThan(0);

    // Wednesday (2026-12-16) should be Məlumat Videosu Günü
    const wedPayload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-16T06:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-14T00:00:00+04:00" },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });
    expect(wedPayload.is_info_day_today).toBe(true);
    const wedTodaySlots = wedPayload.rolling_7d_slots.filter((s) => s.is_today);
    expect(wedTodaySlots.length).toBe(3);
    expect(wedTodaySlots.map((s) => s.niche).sort()).toEqual(["AFFORDABLE", "GENERAL", "LUXURY"]);
    expect(wedTodaySlots.every((s) => s.is_info_day)).toBe(true);

    const nextWedPayload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-23T06:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-14T00:00:00+04:00" },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });
    expect(nextWedPayload.content_tip?.id).not.toBe(wedPayload.content_tip?.id);

    const skippedWedPayload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-16T06:00:00Z"),
      growthPlanRaw: {
        started_at: "2026-12-14T00:00:00+04:00",
        skip_info_day_dates: ["2026-12-16"],
      },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });
    expect(skippedWedPayload.is_info_day_today).toBe(false);
    expect(skippedWedPayload.rolling_7d_slots.filter((s) => s.is_today).every((s) => !s.is_info_day)).toBe(true);
  });

  it("normalizes A/B winners and platform-gap diagnostics by niche median and platform", () => {
    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-13T10:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-01T00:00:00Z" },
      publications: [
        {
          listing_id: "lux-1",
          channel: "INSTAGRAM_REELS",
          channel_niche: "LUXURY",
          published_at: "2026-12-12T17:00:00Z",
          status: "PUBLISHED",
          views_count: 1600, // 2.0x LUXURY median (800)
          likes_count: 40,
          comments_count: 5,
          shares_count: 10,
          saves_count: 25,
          avg_watch_sec: 18.2,
          hook_type: "LUXURY_LIFESTYLE",
          duration_bucket: "SHORT_25_30",
        },
        {
          listing_id: "aff-1",
          channel: "TIKTOK",
          channel_niche: "AFFORDABLE",
          published_at: "2026-12-12T16:00:00Z",
          status: "PUBLISHED",
          views_count: 2250, // 0.33x AFFORDABLE TikTok baseline (4500 * 1.5 = 6750)
          likes_count: 30,
          comments_count: 2,
          shares_count: 2,
          hook_type: "PRICE_FIRST",
          duration_bucket: "LONG_40_50",
        },
      ],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 1,
    });

    // Niche-normalized A/B should pick LUXURY_LIFESTYLE (2.0x+) over PRICE_FIRST (0.33x)
    expect(payload.ab_summary?.winning_hook).toBe("LUXURY_LIFESTYLE");
    expect(payload.ab_summary?.winning_duration).toBe("SHORT_25_30");

    // LUXURY IG (2.0x) vs AFFORDABLE TikTok (0.33x) -> Instagram is 2x+ stronger relative to niche median!
    const platformGap = (payload.diagnostics || []).find((d) => d.id === "platform-gap");
    expect(platformGap).toBeDefined();
    expect(platformGap?.title).toContain("Instagram");

    render(<GrowthRoadmapPanel roadmap={payload} memberRole="ADMIN" />);
    fireEvent.click(screen.getByRole("button", { name: /Texniki Detallar & Ayarlar/i }));
    expect(screen.getByText(/Orta İzləmə: 18.2s/i)).not.toBeNull();
  });

  it("loadAgencyGrowthRoadmap falls back to legacy publications columns when new columns do not exist yet", async () => {
    const publicationSelects: string[] = [];

    const mockSupabase = {
      from: (table: string) => {
        if (table === "agency_settings") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { niche_rules_json: { growth_plan: { started_at: "2026-12-10T00:00:00Z" } } },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "publications") {
          return {
            select: (cols: string) => {
              publicationSelects.push(cols);
              return {
                eq: () => ({
                  eq: vi.fn().mockImplementation(async () => {
                    if (cols.includes("saves_count")) {
                      return {
                        data: null,
                        error: { code: "42703", message: "column publications.saves_count does not exist" },
                      };
                    }
                    return {
                      data: [
                        {
                          listing_id: "l-legacy-1",
                          channel: "INSTAGRAM_REELS",
                          channel_niche: "GENERAL",
                          target_account_handle: "@bakuestate",
                          published_at: "2026-12-12T10:00:00Z",
                          status: "PUBLISHED",
                          views_count: 850,
                          likes_count: 25,
                          comments_count: 4,
                          shares_count: 6,
                          render_versions: { hook_type: "PRICE_FIRST", duration_bucket: "25-35s" },
                        },
                      ],
                      error: null,
                    };
                  }),
                }),
              };
            },
          };
        }
        if (table === "listings") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  not: vi.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "buyer_leads") {
          return {
            select: () => ({
              eq: () => ({
                gte: vi.fn().mockResolvedValue({ count: 2, error: null }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
      rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
    };

    const payload = await loadAgencyGrowthRoadmap(
      mockSupabase as never,
      "agency-1",
      new Date("2026-12-13T10:00:00Z")
    );

    expect(publicationSelects.length).toBe(2);
    expect(publicationSelects[0]).toContain("saves_count");
    expect(publicationSelects[1]).not.toContain("saves_count");
    expect(publicationSelects[1]).not.toContain("avg_watch_sec");
    expect(publicationSelects[1]).not.toContain("reach_count");
    expect(payload.milestones.videos_this_week).toBe(1);
    expect(payload.milestones.leads_30d).toBe(2);
    // (25 + 4 + 6) / 850 = 4.12% proves legacy fallback row metrics were ingested
    expect(payload.engagement_health?.ig_er_pct).toBeCloseTo(4.12, 2);
  });

  it("renders IG account insights with 100-follower lock reminder and unlocked demographics", () => {
    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-13T10:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-10T00:00:00Z" },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });

    payload.ig_account_insights = {
      GENERAL: {
        username: "bakuestate.official",
        followers_count: 14,
        follows_7d: 5,
        profile_links_taps_7d: 2,
        demographics_unlocked: false,
        top_cities: [],
        top_ages: [],
        gender_split: [],
        synced_at: "2026-12-13T10:00:00Z",
      },
      AFFORDABLE: {
        username: "baku.serfeli.evler",
        followers_count: 140,
        follows_7d: 22,
        profile_links_taps_7d: 9,
        demographics_unlocked: true,
        top_cities: [{ label: "Baku", value: 115 }],
        top_ages: [{ label: "25-34", value: 70 }],
        gender_split: [{ label: "M", value: 85 }],
        synced_at: "2026-12-13T10:00:00Z",
      },
    };

    render(<GrowthRoadmapPanel roadmap={payload} memberRole="ADMIN" />);
    expect(screen.getByText(/100 izləyicidən sonra açılır \(14\/100\)/i)).not.toBeNull();
    expect(screen.getByText(/Baku \(115\)/i)).not.toBeNull();
    expect(screen.getByText(/25-34 \(70\)/i)).not.toBeNull();
  });

  it("renders TikTok account stats card when tiktok_account_insights is populated", () => {
    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-13T10:00:00Z"),
      growthPlanRaw: { started_at: "2026-12-10T00:00:00Z" },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
    });

    payload.tiktok_account_insights = {
      GENERAL: {
        display_name: "bakuestate.official",
        follower_count: 58,
        following_count: 4,
        likes_count: 310,
        video_count: 6,
        synced_at: "2026-12-13T10:00:00Z",
      },
    };

    render(<GrowthRoadmapPanel roadmap={payload} memberRole="ADMIN" />);
    expect(screen.getByText(/6 Kanal İzləyici & Demoqrafiya Paneli/i)).not.toBeNull();
    expect(screen.getByText(/58 izləyici/i)).not.toBeNull();
    expect(screen.getByText(/Like: 310/i)).not.toBeNull();
  });

  it("triggers low-watch-time, low-saves, and zero-link-taps diagnostics and includes account stats in advisor context", () => {
    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-13T12:00:00Z"), // 16:00 Baku
      growthPlanRaw: { started_at: "2026-12-10T00:00:00Z" },
      publications: [
        {
          listing_id: "l-watch",
          channel: "INSTAGRAM_REELS",
          channel_niche: "GENERAL",
          published_at: "2026-12-12T15:00:00Z",
          status: "PUBLISHED",
          views_count: 350,
          likes_count: 5,
          comments_count: 0,
          shares_count: 0,
          saves_count: 0,
          avg_watch_sec: 6.2,
          reach_count: 300,
        },
      ],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
      leads30d: 0,
      igAccountInsights: {
        GENERAL: {
          username: "bakuestate.official",
          followers_count: 15,
          follows_7d: 3,
          profile_links_taps_7d: 0,
          demographics_unlocked: false,
          top_cities: [],
          top_ages: [],
          gender_split: [],
          synced_at: "2026-12-13T11:00:00Z",
        },
      },
      tiktokAccountInsights: {
        GENERAL: {
          display_name: "Baku Estate",
          follower_count: 12,
          following_count: 2,
          likes_count: 40,
          video_count: 2,
          synced_at: "2026-12-13T11:00:00Z",
        },
      },
    });

    const diagIds = (payload.diagnostics || []).map((d) => d.id);
    expect(diagIds).toContain("low-watch-time");
    expect(diagIds).toContain("low-saves");
    expect(diagIds).toContain("zero-link-taps");

    const ctx = formatGrowthContextForAdvisor(payload);
    expect(ctx).toContain("IGAccounts=[GENERAL:15fol/+3w/taps=0]");
    expect(ctx).toContain("TikTokAccounts=[GENERAL:12fol/likes=40/vids=2]");
  });

  it("v4 Clean Hybrid: schedules 3 distinct accounts per day >=2h apart and renders suggested_draft + niche fallback links", () => {
    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-13T05:00:00Z"), // Sunday 09:00 Baku
      growthPlanRaw: { started_at: "2026-12-10T00:00:00Z", daily_listing_cap_override: 3 },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 0, LUXURY: 0 },
      readyDraftItemsByNiche: {
        AFFORDABLE: {
          listing_id: "uuid-1",
          bina_id: "4455667",
          title: "Yasamal 2 otaq təmirli",
          price_azn: 125000,
          district: "Yasamal",
          thumbnail_url: null,
        },
      },
      leads30d: 0,
    });

    const todaySlots = payload.rolling_7d_slots.filter((s) => s.is_today);
    expect(todaySlots).toHaveLength(3);
    expect(new Set(todaySlots.map((s) => s.niche)).size).toBe(3);

    const toMinutes = (hhmm: string) => {
      const [h, m] = hhmm.split(":").map(Number);
      return h * 60 + m;
    };
    expect(toMinutes(todaySlots[1].time_baku) - toMinutes(todaySlots[0].time_baku)).toBeGreaterThanOrEqual(120);
    expect(toMinutes(todaySlots[2].time_baku) - toMinutes(todaySlots[1].time_baku)).toBeGreaterThanOrEqual(120);

    render(<GrowthRoadmapPanel roadmap={payload} />);
    expect(screen.getByText("Bugünkü 3 Video")).toBeTruthy();

    const links = screen.getAllByRole("link");
    const hrefs = links.map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/listings/4455667");
    expect(hrefs).toContain("/listings?niche=GENERAL");
    expect(hrefs).toContain("/listings?niche=LUXURY");
  });
});
