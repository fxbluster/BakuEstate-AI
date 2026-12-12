import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  BAKU_HOURLY_PRIORS,
  buildGrowthRoadmapPayload,
  buildHourlyPerfFromPublications,
  computeBayesianHourScores,
  computePostingStreak,
  formatGrowthContextForAdvisor,
  getBakuDateParts,
} from "@/lib/growth-roadmap";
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
    expect(screen.getByText(/İndi Bunu Paylaş/i)).not.toBeNull();
    expect(screen.getByText(/7 Günlük Plan/i)).not.toBeNull();
    expect(screen.getByText(/Sistem Məsləhəti/i)).not.toBeNull();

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
          views_count: 3000,
          likes_count: 100,
          comments_count: 20,
          shares_count: 30,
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
    // TikTok: (100+20+30) / 3000 = 150 / 3000 = 5%
    expect(payload.engagement_health?.tiktok_er_pct).toBeCloseTo(5, 2);
    // Share rate: (10+30+0) / 4200 = 0.95%
    expect(payload.engagement_health?.share_rate_pct).toBeCloseTo(0.95, 2);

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
    expect(screen.getByText(/Baxış Var, Amma 0 Müştəri/i)).not.toBeNull();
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
    expect(screen.getByText(/Bu günün planı tamamlandı/i)).not.toBeNull();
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
});
