import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockUpdateEq2, mockUpdateEq1, mockUpdate, mockRequireOperator } = vi.hoisted(() => {
  const mockUpdateEq2 = vi.fn().mockResolvedValue({ error: null });
  const mockUpdateEq1 = vi.fn(() => ({ eq: mockUpdateEq2 }));
  const mockUpdate = vi.fn(() => ({ eq: mockUpdateEq1 }));
  const mockRequireOperator = vi.fn().mockResolvedValue({
    ok: true,
    operator: { agencyId: "agency-1", userId: "user-1", role: "ADMIN" },
  });
  return { mockUpdateEq2, mockUpdateEq1, mockUpdate, mockRequireOperator };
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
                data: {
                  niche_rules_json: {
                    ig_sync: {
                      GENERAL: { ig_user_id: "ig-uid-1", access_token: "tok-123" },
                    },
                  },
                },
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
                      id: "pub-1",
                      post_url: "https://www.instagram.com/reel/ABC123/",
                      channel: "INSTAGRAM_REELS",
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

import { POST } from "@/app/api/analytics/sync-instagram/route";

describe("POST /api/analytics/sync-instagram (v21.0 Insights)", () => {
  beforeEach(() => {
    mockUpdate.mockClear();
    mockUpdateEq2.mockReset();
    mockUpdateEq2.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses ig_reels_avg_watch_time (ms -> s), saved, shares, reach, views", async () => {
    const fetchMock = vi
      .fn()
      // 1. /{ig_user_id}/media
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "media-999",
              permalink: "https://www.instagram.com/reel/ABC123/",
              like_count: 10,
              comments_count: 2,
            },
          ],
        }),
      })
      // 2. /{media_id}/insights v21.0 full metrics
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            { name: "views", values: [{ value: 3200 }] },
            { name: "likes", values: [{ value: 85 }] },
            { name: "comments", values: [{ value: 12 }] },
            { name: "shares", values: [{ value: 24 }] },
            { name: "saved", values: [{ value: 41 }] },
            { name: "reach", values: [{ value: 2800 }] },
            { name: "ig_reels_avg_watch_time", values: [{ value: 18540 }] },
          ],
        }),
      });

    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(new Request("http://localhost/api/analytics/sync-instagram", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.updated_count).toBe(1);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const payload = (mockUpdate.mock.calls as unknown[][])[0][0] as Record<string, unknown>;
    expect(payload.views_count).toBe(3200);
    expect(payload.likes_count).toBe(85);
    expect(payload.comments_count).toBe(12);
    expect(payload.shares_count).toBe(24);
    expect(payload.saves_count).toBe(41);
    expect(payload.reach_count).toBe(2800);
    expect(payload.avg_watch_sec).toBe(18.54);
  });

  it("falls back gracefully on 48h latency without clobbering saves_count or reach_count with 0", async () => {
    const fetchMock = vi
      .fn()
      // 1. /{ig_user_id}/media
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "media-999",
              permalink: "https://www.instagram.com/reel/ABC123/",
              like_count: 15,
              comments_count: 3,
            },
          ],
        }),
      })
      // 2. Extended metrics fail (48h latency)
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: "Not enough data" } }),
      })
      // 3. Fallback basic metrics succeed
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            { name: "views", values: [{ value: 900 }] },
            { name: "shares", values: [{ value: 7 }] },
          ],
        }),
      });

    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(new Request("http://localhost/api/analytics/sync-instagram", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.updated_count).toBe(1);
    const payload = (mockUpdate.mock.calls as unknown[][])[0][0] as Record<string, unknown>;
    expect(payload.views_count).toBe(900);
    expect(payload.shares_count).toBe(7);
    expect(payload.likes_count).toBe(15);
    expect(payload.comments_count).toBe(3);
    expect(payload.saves_count).toBeUndefined();
    expect(payload.reach_count).toBeUndefined();
    expect(payload.avg_watch_sec).toBeUndefined();
  });

  it("retries update without new insights columns when Supabase reports a missing column error", async () => {
    mockUpdateEq2
      .mockResolvedValueOnce({
        error: {
          code: "PGRST204",
          message: "Could not find the 'saves_count' column of 'publications' in the schema cache",
        },
      })
      .mockResolvedValueOnce({ error: null });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "media-999",
              permalink: "https://www.instagram.com/reel/ABC123/",
              like_count: 10,
              comments_count: 2,
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            { name: "views", values: [{ value: 1500 }] },
            { name: "likes", values: [{ value: 45 }] },
            { name: "comments", values: [{ value: 6 }] },
            { name: "shares", values: [{ value: 9 }] },
            { name: "saved", values: [{ value: 12 }] },
            { name: "reach", values: [{ value: 1200 }] },
            { name: "ig_reels_avg_watch_time", values: [{ value: 11000 }] },
          ],
        }),
      });

    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(new Request("http://localhost/api/analytics/sync-instagram", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.updated_count).toBe(1);
    expect(mockUpdate).toHaveBeenCalledTimes(2);

    const fallbackPayload = (mockUpdate.mock.calls as unknown[][])[1][0] as Record<string, unknown>;
    expect(fallbackPayload).toEqual({
      views_count: 1500,
      likes_count: 45,
      comments_count: 6,
      shares_count: 9,
      telemetry_status: "ACTIVE",
    });
  });

  it("does not retry update on non-column database errors", async () => {
    mockUpdateEq2.mockResolvedValueOnce({
      error: {
        code: "42501",
        message: "new row violates row-level security policy",
      },
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            {
              id: "media-999",
              permalink: "https://www.instagram.com/reel/ABC123/",
              like_count: 10,
              comments_count: 2,
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{ name: "views", values: [{ value: 500 }] }],
        }),
      });

    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(new Request("http://localhost/api/analytics/sync-instagram", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.updated_count).toBe(0);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("fetches account-level IG insights and unlocks demographics when followers_count >= 100", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/media?")) {
        return { ok: true, json: async () => ({ data: [] }) };
      }
      if (url.includes("fields=followers_count,username")) {
        return {
          ok: true,
          json: async () => ({ followers_count: 145, username: "bakuestate.official" }),
        };
      }
      if (url.includes("metric=follows_and_unfollows,profile_links_taps")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              { name: "follows_and_unfollows", total_value: { value: 18 } },
              { name: "profile_links_taps", total_value: { value: 7 } },
            ],
          }),
        };
      }
      if (url.includes("breakdown=city")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                total_value: {
                  breakdowns: [{ results: [{ dimension_values: ["Baku"], value: 110 }] }],
                },
              },
            ],
          }),
        };
      }
      if (url.includes("breakdown=age")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                total_value: {
                  breakdowns: [{ results: [{ dimension_values: ["25-34"], value: 64 }] }],
                },
              },
            ],
          }),
        };
      }
      if (url.includes("breakdown=gender")) {
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                total_value: {
                  breakdowns: [{ results: [{ dimension_values: ["M"], value: 80 }] }],
                },
              },
            ],
          }),
        };
      }
      return { ok: false, json: async () => ({}) };
    });

    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(new Request("http://localhost/api/analytics/sync-instagram", { method: "POST" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.account_insights?.GENERAL?.followers_count).toBe(145);
    expect(json.account_insights?.GENERAL?.follows_7d).toBe(18);
    expect(json.account_insights?.GENERAL?.profile_links_taps_7d).toBe(7);
    expect(json.account_insights?.GENERAL?.demographics_unlocked).toBe(true);
    expect(json.account_insights?.GENERAL?.top_cities[0]).toEqual({ label: "Baku", value: 110 });
  });
});
