import { describe, it, expect, vi } from "vitest";
import {
  normalizeApifyTikTokComments,
  shouldTriggerApifyComments,
  syncTikTokCommentsForPublications,
} from "../lib/tiktok-apify-comments";

describe("tiktok-apify-comments", () => {
  it("triggers Apify only when comment_count increases (or force=true with count > 0)", () => {
    expect(shouldTriggerApifyComments(5, 5)).toBe(false);
    expect(shouldTriggerApifyComments(5, 4)).toBe(false);
    expect(shouldTriggerApifyComments(0, 0)).toBe(false);
    expect(shouldTriggerApifyComments(5, 6)).toBe(true);
    expect(shouldTriggerApifyComments(0, 1)).toBe(true);
    expect(shouldTriggerApifyComments(5, 5, true)).toBe(true);
    expect(shouldTriggerApifyComments(0, 0, true)).toBe(false);
  });

  it("normalizes Apify comment items, deduplicates, and filters out own handles", () => {
    const normalized = normalizeApifyTikTokComments({
      agencyId: "agency-1",
      publicationId: "pub-1",
      items: [
        {
          cid: "111",
          uniqueId: "bakuestate.official",
          text: "Bizim öz cavabımız",
          diggCount: 0,
        },
        {
          cid: "222",
          uniqueId: "@anar_baku",
          text: "Qiymət neçədir?",
          diggCount: 3,
          createTimeISO: "2026-12-25T10:00:00Z",
        },
        {
          cid: "222",
          uniqueId: "anar_baku",
          text: "Duplicate entry",
          diggCount: 3,
        },
        {
          cid: "333",
          authorMeta: { name: "elvin99" },
          text: "Kupça var?",
          diggCount: 1,
          createTime: 1798192800,
        },
      ],
    });

    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toMatchObject({
      agency_id: "agency-1",
      publication_id: "pub-1",
      platform_comment_id: "222",
      author_handle: "anar_baku",
      comment_text: "Qiymət neçədir?",
      like_count: 3,
      created_at: "2026-12-25T10:00:00.000Z",
    });
    expect(normalized[1].platform_comment_id).toBe("333");
    expect(normalized[1].author_handle).toBe("elvin99");
  });

  it("no-ops cleanly when APIFY_API_TOKEN is empty", async () => {
    const upsert = vi.fn();
    const res = await syncTikTokCommentsForPublications({
      supabase: { from: () => ({ upsert }) },
      agencyId: "agency-1",
      targets: [
        {
          publicationId: "pub-1",
          videoUrl: "https://www.tiktok.com/@bakuestate.official/video/123",
          expectedCount: 10,
        },
      ],
      apiToken: "",
    });

    expect(res).toEqual({ triggeredCount: 0, syncedCount: 0, errors: [] });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("calls Apify once per target and upserts with ignoreDuplicates: true", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        { cid: "c1", uniqueId: "buyer1", text: "Maraqlıdır", diggCount: 2 },
        { cid: "c2", uniqueId: "baku.serfeli.evler", text: "Öz cavab" },
      ],
    }) as unknown as typeof fetch;

    const res = await syncTikTokCommentsForPublications({
      supabase: { from: () => ({ upsert }) },
      agencyId: "agency-1",
      targets: [
        {
          publicationId: "pub-1",
          videoUrl: "https://www.tiktok.com/@baku.serfeli.evler/video/999",
          expectedCount: 12,
        },
      ],
      apiToken: "test-token",
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          platform_comment_id: "c1",
          author_handle: "buyer1",
          comment_text: "Maraqlıdır",
        }),
      ],
      { onConflict: "publication_id,platform_comment_id", ignoreDuplicates: true }
    );
    expect(res).toEqual({ triggeredCount: 1, syncedCount: 1, errors: [] });
  });
});
