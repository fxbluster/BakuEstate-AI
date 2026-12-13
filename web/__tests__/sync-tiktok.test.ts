import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockUpdateEq2, mockUpdateEq1, mockUpdate, mockRequireOperator, mockSettingsState } =
  vi.hoisted(() => {
    const mockUpdateEq2 = vi.fn().mockResolvedValue({ error: null });
    const mockUpdateEq1 = vi.fn(() => ({ eq: mockUpdateEq2 }));
    const mockUpdate = vi.fn((_payload: Record<string, unknown>) => ({ eq: mockUpdateEq1 }));
    const mockRequireOperator = vi.fn().mockResolvedValue({
      ok: true,
      operator: { agencyId: "agency-1", userId: "user-1", role: "ADMIN" },
    });
    const mockSettingsState: { rules: Record<string, unknown> } = {
      rules: {},
    };
    return {
      mockUpdateEq2,
      mockUpdateEq1,
      mockUpdate,
      mockRequireOperator,
      mockSettingsState,
    };
  });

vi.mock("@/lib/auth/resolve-operator", () => ({
  requireOperator: mockRequireOperator,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "agency_settings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { niche_rules_json: mockSettingsState.rules },
                error: null,
              }),
            }),
          }),
          update: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
        };
      }
      if (table === "publications") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: vi.fn().mockResolvedValue({
                  data: [
                    {
                      id: "pub-tt-1",
                      post_url: "https://www.tiktok.com/@bakuestate.official/video/7077642457847991554",
                      channel: "TIKTOK",
                      channel_niche: "GENERAL",
                      external_post_id: null,
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
          update: mockUpdate,
        };
      }
      return {};
    },
  }),
}));

import { POST } from "@/app/api/analytics/sync-tiktok/route";

describe("POST /api/analytics/sync-tiktok (Display v2 + Business API v1.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateEq2.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("pulls favorites, reach, and average_time_watched via TikTok Business API v1.3", async () => {
    mockSettingsState.rules = {
      tiktok_business_sync: {
        GENERAL: { business_id: "biz-open-1", access_token: "biz-tok-1" },
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          code: 0,
          data: {
            videos: [
              {
                item_id: "7077642457847991554",
                video_views: 1850,
                likes: 42,
                comments: 5,
                shares: 11,
                favorites: 19,
                reach: 1600,
                average_time_watched: 16.45,
              },
            ],
          },
        }),
      })
    );

    const res = await POST(new Request("http://localhost/api/analytics/sync-tiktok", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.updated_count).toBe(1);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.views_count).toBe(1850);
    expect(payload.saves_count).toBe(19);
    expect(payload.reach_count).toBe(1600);
    expect(payload.avg_watch_sec).toBe(16.45);
  });

  it("falls back to basic Business API fields when video.insights is not approved without setting avg_watch_sec to 0", async () => {
    mockSettingsState.rules = {
      tiktok_business_sync: {
        GENERAL: { business_id: "biz-open-1", access_token: "biz-tok-1" },
      },
    };

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 403,
          json: async () => ({ code: 40002, message: "missing video.insights scope" }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            code: 0,
            data: {
              videos: [
                {
                  item_id: "7077642457847991554",
                  video_views: 420,
                  likes: 9,
                  comments: 1,
                  shares: 2,
                  favorites: 3,
                  reach: 390,
                },
              ],
            },
          }),
        })
    );

    const res = await POST(new Request("http://localhost/api/analytics/sync-tiktok", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.updated_count).toBe(1);
    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.views_count).toBe(420);
    expect(payload.saves_count).toBe(3);
    expect(payload.reach_count).toBe(390);
    expect(payload.avg_watch_sec).toBeUndefined();
  });

  it("continues working with Display API v2 when Business API is not configured", async () => {
    mockSettingsState.rules = {
      tiktok_sync: {
        GENERAL: { open_id: "open-1", access_token: "disp-tok-1" },
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            videos: [
              {
                id: "7077642457847991554",
                view_count: 367,
                like_count: 8,
                comment_count: 0,
                share_count: 0,
              },
            ],
          },
        }),
      })
    );

    const res = await POST(new Request("http://localhost/api/analytics/sync-tiktok", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.updated_count).toBe(1);
    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.views_count).toBe(367);
    expect(payload.saves_count).toBeUndefined();
    expect(payload.avg_watch_sec).toBeUndefined();
  });

  it("pulls TikTok follower_count, likes_count, and video_count when user.info.stats is authorized", async () => {
    mockSettingsState.rules = {
      tiktok_sync: {
        GENERAL: { open_id: "open-1", access_token: "disp-tok-1" },
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/v2/user/info/")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: {
                user: {
                  display_name: "bakuestate.official",
                  follower_count: 58,
                  following_count: 4,
                  likes_count: 310,
                  video_count: 6,
                },
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { videos: [] } }),
        };
      })
    );

    const res = await POST(new Request("http://localhost/api/analytics/sync-tiktok", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.account_insights?.GENERAL?.follower_count).toBe(58);
    expect(json.account_insights?.GENERAL?.likes_count).toBe(310);
    expect(json.account_insights?.GENERAL?.video_count).toBe(6);
  });
});
