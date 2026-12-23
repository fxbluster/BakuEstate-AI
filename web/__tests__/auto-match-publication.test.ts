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
  {
    id: "info-1",
    bina_id: "INFO-20261223-1",
    title: "Məlumat: Kupçasız ev alarkən 3 təhlükəli tələ",
    location: "Bakı",
    district_normalized: null,
    price: 0,
    price_azn_normalized: 0,
    area: null,
    rooms: null,
    canonical_niche: "AFFORDABLE",
    latest_render_id: "rv-info-1",
  },
  {
    id: "info-2",
    bina_id: "INFO-20261223-2",
    title: "Məlumat: Bakı yoxsa Xırdalan? Hansı daha sərfəlidir?",
    location: "Bakı",
    district_normalized: null,
    price: 0,
    price_azn_normalized: 0,
    area: null,
    rooms: null,
    canonical_niche: "GENERAL",
    latest_render_id: "rv-info-2",
  },
  {
    id: "info-3",
    bina_id: "INFO-20261223-3",
    title: "Məlumat: Yeni yoxsa köhnə tikili? 5 illik fərq",
    location: "Bakı",
    district_normalized: null,
    price: 0,
    price_azn_normalized: 0,
    area: null,
    rooms: null,
    canonical_niche: "LUXURY",
    latest_render_id: "rv-info-3",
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

  it("matches INFO-* video by case-insensitive bina_id", () => {
    const match = findBestDraftMatch("Video kodu: info-20261223-1", "AFFORDABLE", DRAFTS);
    expect(match?.id).toBe("info-1");
  });

  it("matches INFO-* videos by title topic words even without price/code", () => {
    expect(
      findBestDraftMatch(
        "Ev alacaq dostuna göndər.\n\nKupçasız ev alarkən 3 əsas tələyə diqqət edin.",
        "AFFORDABLE",
        DRAFTS
      )?.id
    ).toBe("info-1");
    expect(
      findBestDraftMatch(
        "Sizcə Bakıda 1 otaq, yoxsa Xırdalanda 3 otaq? Hansı daha sərfəli gəlir?",
        "GENERAL",
        DRAFTS
      )?.id
    ).toBe("info-2");
    expect(
      findBestDraftMatch(
        "5 il sonra hansı daha çox qazandırır? Yeni tikili yoxsa köhnə tikili?",
        "LUXURY",
        DRAFTS
      )?.id
    ).toBe("info-3");
  });

  it("returns null when caption has insufficient matching signals", () => {
    expect(scoreCaptionMatch("Yeni mənzil satışda", DRAFTS[0])).toBeLessThan(3);
    expect(findBestDraftMatch("Yeni mənzil satışda", "GENERAL", DRAFTS)).toBeNull();
  });
});
