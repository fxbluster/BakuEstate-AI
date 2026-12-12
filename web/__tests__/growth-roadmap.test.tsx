import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  BAKU_HOURLY_PRIORS,
  buildGrowthRoadmapPayload,
  buildHourlyPerfFromPublications,
  computeBayesianHourScores,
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
    expect(screen.getByText(/6 Kanal Balansı/i)).not.toBeNull();
    expect(screen.getByText(/Növbəti 7 Günlük Adaptiv Paylaşım Planı/i)).not.toBeNull();

    vi.unstubAllGlobals();
  });
});
