import { describe, expect, it, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LiveStatsPulseWidget } from "@/components/LiveStatsPulseWidget";
import type { GrowthRoadmapPayload } from "@/lib/types";

const BASE_ROADMAP = {
  baku_now_iso: "2026-12-22T00:36:00+04:00",
  baku_today: "2026-12-22",
  baku_hour: 0,
  days_since_start: 10,
  phase: "WARMUP_14D",
  daily_listing_cap: 3,
  published_today_listings: 1,
  remaining_today_listings: 2,
  config: {} as GrowthRoadmapPayload["config"],
  milestones: {
    videos_this_week: 1,
    weekly_video_target: 21,
    videos_30d: 1,
    views_30d: 120,
    monthly_view_target: 10000,
    leads_30d: 0,
    monthly_lead_target: 5,
    total_published_all_time: 1,
  },
  ready_drafts_by_niche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
  hourly_scores: [],
  channel_cadence: [],
  today_next_slot: null,
  rolling_7d_slots: [],
  today_publications_stats: [
    {
      account_handle: "@bakuestate.official",
      niche: "GENERAL",
      channel: "INSTAGRAM_REELS",
      views: 120,
      likes: 9,
      comments: 1,
      shares: 0,
      saves: 2,
      avg_watch_sec: 11,
      time_baku: "18:30",
    },
  ],
  ig_account_insights: {
    AFFORDABLE: { followers_count: 10, follows_7d: 2, profile_links_taps_7d: 0, demographics_unlocked: false, top_cities: [], top_ages: [], gender_split: [], synced_at: "" },
    GENERAL: { followers_count: 25, follows_7d: 3, profile_links_taps_7d: 0, demographics_unlocked: false, top_cities: [], top_ages: [], gender_split: [], synced_at: "" },
    LUXURY: { followers_count: 15, follows_7d: 1, profile_links_taps_7d: 0, demographics_unlocked: false, top_cities: [], top_ages: [], gender_split: [], synced_at: "" },
  },
  tiktok_account_insights: {
    AFFORDABLE: { follower_count: 40, following_count: 0, likes_count: 100, video_count: 3, synced_at: "" },
    GENERAL: { follower_count: 50, following_count: 0, likes_count: 120, video_count: 4, synced_at: "" },
    LUXURY: { follower_count: 30, following_count: 0, likes_count: 80, video_count: 2, synced_at: "" },
  },
} as GrowthRoadmapPayload;

describe("LiveStatsPulseWidget", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("shows today video stats, follower counts, and delta notifications against baseline", () => {
    window.localStorage.setItem(
      "bakuestate_live_stats_baseline_v1",
      JSON.stringify({
        savedAt: "2026-12-21T20:00:00Z",
        followers: { "GENERAL:IG": 23, "GENERAL:TT": 50 },
        videoViews: { "@bakuestate.official:INSTAGRAM_REELS:18:30": 100 },
        videoLikes: { "@bakuestate.official:INSTAGRAM_REELS:18:30": 7 },
      })
    );

    render(<LiveStatsPulseWidget initialRoadmap={BASE_ROADMAP} />);

    expect(screen.getByText(/Bugünkü Canlı Statistika/i)).toBeTruthy();
    expect(screen.getByText(/\+20 baxış/i)).toBeTruthy();
    expect(screen.getByText(/\+2 layk/i)).toBeTruthy();
    expect(screen.getByText(/\+2 takipçi/i)).toBeTruthy();

    fireEvent.click(screen.getByTitle(/Bildirişləri oxundu/i));
    expect(screen.queryByText(/yeni dəyişiklik/i)).toBeNull();
  });
});
