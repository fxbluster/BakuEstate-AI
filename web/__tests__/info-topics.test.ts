import { describe, expect, it } from "vitest";
import {
  INFO_TOPIC_CATALOG,
  selectFreshInfoTopics,
} from "@/lib/info-topics";

describe("info-topics", () => {
  it("contains at least 12 topics per niche (36+ total)", () => {
    for (const niche of ["AFFORDABLE", "GENERAL", "LUXURY"] as const) {
      const count = INFO_TOPIC_CATALOG.filter((t) => t.niche === niche).length;
      expect(count).toBeGreaterThanOrEqual(12);
    }
  });

  it("skips topics used in the last 30 days by topic_slug", () => {
    const firstAff = INFO_TOPIC_CATALOG.find((t) => t.niche === "AFFORDABLE")!;
    const picked = selectFreshInfoTopics({
      targetDateBaku: "2026-12-26",
      niches: ["AFFORDABLE", "GENERAL", "LUXURY"],
      recentUsage: [
        { topic_slug: firstAff.topic_slug, created_at: "2026-12-23T10:00:00Z" },
      ],
    });
    expect(picked).toHaveLength(3);
    expect(picked[0].bina_id).toBe("INFO-20261226-1");
    expect(picked[0].topic_slug).not.toBe(firstAff.topic_slug);
    expect(picked[1].bina_id).toBe("INFO-20261226-2");
    expect(picked[2].bina_id).toBe("INFO-20261226-3");
  });

  it("falls back to least-recently-used topic when all niche topics are exhausted", () => {
    const affPool = INFO_TOPIC_CATALOG.filter((t) => t.niche === "AFFORDABLE");
    const oldest = affPool[2];
    const recentUsage = affPool.map((item, idx) => ({
      topic_slug: item.topic_slug,
      created_at:
        item.topic_slug === oldest.topic_slug
          ? "2026-12-01T00:00:00Z"
          : `2026-12-${String(10 + idx).padStart(2, "0")}T00:00:00Z`,
    }));

    const picked = selectFreshInfoTopics({
      targetDateBaku: "2026-12-29",
      niches: ["AFFORDABLE"],
      recentUsage,
    });
    expect(picked[0].topic_slug).toBe(oldest.topic_slug);
  });
});
