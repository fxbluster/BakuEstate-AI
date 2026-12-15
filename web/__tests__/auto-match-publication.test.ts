import { describe, expect, it } from "vitest";
import {
  findBestDraftMatch,
  scoreCaptionMatch,
  type DraftListingCandidate,
} from "@/lib/auto-match-publication";

const DRAFTS: DraftListingCandidate[] = [
  {
    id: "l-1",
    bina_id: "6702409",
    title: "6 otaqlı mənzil, 120 m²",
    location: "Binəqədi r.",
    district_normalized: "Binəqədi",
    price: 178000,
    price_azn_normalized: 178000,
    area: 120,
    rooms: 6,
    canonical_niche: "GENERAL",
    latest_render_id: "rv-1",
  },
  {
    id: "l-2",
    bina_id: "6618661",
    title: "366 m²",
    location: "20 Yanvar m.",
    district_normalized: "Yasamal",
    price: 1100000,
    price_azn_normalized: 1100000,
    area: 366,
    rooms: null,
    canonical_niche: "LUXURY",
    latest_render_id: "rv-2",
  },
];

describe("auto-match-publication", () => {
  it("matches a scheduled post caption to the right DRAFT_READY listing", () => {
    const caption = `📍 Binəqədi r. | 6 otaqlı mənzil, 120 m²\n\n💰 Qiymət: 178 000 AZN\n📐 Sahə: 120 m²`;
    const match = findBestDraftMatch(caption, "GENERAL", DRAFTS);
    expect(match?.id).toBe("l-1");
  });

  it("matches luxury listing by price + location even with minor caption edits", () => {
    const caption = "20 Yanvar m. premium obyekt 1 100 000 AZN • 366 m2";
    const match = findBestDraftMatch(caption, "LUXURY", DRAFTS);
    expect(match?.id).toBe("l-2");
  });

  it("returns null when caption has insufficient matching signals", () => {
    expect(scoreCaptionMatch("Yeni mənzil satışda", DRAFTS[0])).toBeLessThan(3);
    expect(findBestDraftMatch("Yeni mənzil satışda", "GENERAL", DRAFTS)).toBeNull();
  });
});
