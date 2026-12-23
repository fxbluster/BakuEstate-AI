export interface DraftListingCandidate {
  id: string;
  bina_id: string | null;
  title: string | null;
  location: string | null;
  district_normalized: string | null;
  price: number | null;
  price_azn_normalized: number | null;
  area: number | null;
  rooms: number | null;
  canonical_niche: string | null;
  latest_render_id: string | null;
  custom_caption?: string | null;
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/ə/g, "e")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ğ/g, "g")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/\s+/g, " ")
    .trim();
}

function formatPriceVariants(rawPrice: number | null | undefined): string[] {
  const num = Number(rawPrice ?? 0);
  if (!Number.isFinite(num) || num <= 0) return [];
  const rounded = Math.round(num);
  const plain = String(rounded);
  const spaced = plain.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const comma = plain.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const dotted = plain.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return Array.from(new Set([plain, spaced, comma, dotted]));
}

const INFO_STOP_WORDS = new Set([
  "melumat",
  "yoxsa",
  "hansi",
  "daha",
  "ucun",
  "olan",
  "nece",
  "kimi",
  "bizi",
  "izle",
  "salam",
]);

function extractInfoTopicTokens(title: string): string[] {
  const cleaned = normalizeText(title).replace(/^melumat\s*:\s*/i, "");
  const parts = cleaned.split(/[^a-z0-9]+/g).filter(Boolean);
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of parts) {
    if (part.length < 4 || INFO_STOP_WORDS.has(part) || seen.has(part)) continue;
    seen.add(part);
    tokens.push(part);
  }
  return tokens;
}

function tokenMatchesCaption(normCaption: string, captionWords: Set<string>, token: string): boolean {
  if (captionWords.has(token)) return true;
  if (token.length >= 6) {
    const stem = token.slice(0, 5);
    for (const word of captionWords) {
      if (word.startsWith(stem)) return true;
    }
  }
  return token.length >= 5 && normCaption.includes(token);
}

export function scoreCaptionMatch(
  caption: string | null | undefined,
  listing: DraftListingCandidate
): number {
  const norm = normalizeText(caption || "");
  if (!norm) return 0;

  let score = 0;

  if (listing.bina_id) {
    const binaNorm = normalizeText(String(listing.bina_id));
    if (binaNorm && norm.includes(binaNorm)) {
      score += 3;
    }
  }

  const isInfoVideo = Boolean(
    listing.bina_id && String(listing.bina_id).trim().toUpperCase().startsWith("INFO-")
  );
  if (isInfoVideo || listing.custom_caption) {
    const rawCustom = String(listing.custom_caption || "").trim();
    const customNorm = normalizeText(rawCustom);
    if (customNorm) {
      const customLines = rawCustom
        .split(/\r?\n/)
        .map((l) => normalizeText(l.replace(/#\S+/g, "")))
        .filter((l) => l.length >= 16);
      const customBodyNoTags = customNorm.replace(/#\S+/g, "").replace(/\s+/g, " ").trim();
      const postNoTags = norm.replace(/#\S+/g, "").replace(/\s+/g, " ").trim();

      if (
        (customBodyNoTags.length >= 20 && postNoTags.includes(customBodyNoTags)) ||
        customLines.some((line) => postNoTags.includes(line))
      ) {
        score += 5;
      } else {
        const refWords = Array.from(
          new Set(
            customNorm
              .split(/[^a-z0-9]+/g)
              .filter((w) => w.length >= 4 && !INFO_STOP_WORDS.has(w))
          )
        );
        if (refWords.length > 0) {
          const captionWords = new Set(norm.split(/[^a-z0-9]+/g).filter(Boolean));
          let hits = 0;
          for (const w of refWords) {
            if (tokenMatchesCaption(norm, captionWords, w)) hits += 1;
          }
          if (hits >= 3 || (hits >= 2 && hits / refWords.length >= 0.35)) {
            score += Math.min(5, hits + 1);
          }
        }
      }
    }

    if (isInfoVideo && listing.title && score < 3) {
      const topicTokens = extractInfoTopicTokens(listing.title);
      if (topicTokens.length > 0) {
        const captionWords = new Set(norm.split(/[^a-z0-9]+/g).filter(Boolean));
        let hits = 0;
        for (const tok of topicTokens) {
          if (tokenMatchesCaption(norm, captionWords, tok)) {
            hits += 1;
          }
        }
        if (hits >= 2) {
          score += Math.min(5, hits + 1);
        }
      }
    }
  }

  const priceVariants = formatPriceVariants(
    listing.price_azn_normalized ?? listing.price
  );
  if (priceVariants.some((p) => norm.includes(p))) {
    score += 2;
  }

  const loc = normalizeText(
    listing.location || listing.district_normalized || ""
  ).replace(/\bq\.?$/i, "").trim();
  if (loc.length >= 3 && norm.includes(loc)) {
    score += 2;
  }

  if (listing.area && Number(listing.area) > 0) {
    const areaInt = String(Math.round(Number(listing.area)));
    if (
      norm.includes(`${areaInt} m²`) ||
      norm.includes(`${areaInt} m2`) ||
      norm.includes(`${areaInt} kv`)
    ) {
      score += 1;
    }
  }

  if (listing.rooms && Number(listing.rooms) > 0) {
    if (norm.includes(`${listing.rooms} otaq`)) {
      score += 1;
    }
  }

  return score;
}

export function findBestDraftMatch(
  caption: string | null | undefined,
  niche: string,
  candidates: DraftListingCandidate[]
): DraftListingCandidate | null {
  const sameNiche = candidates.filter(
    (c) => String(c.canonical_niche || "GENERAL").toUpperCase() === niche.toUpperCase()
  );
  const pool = sameNiche.length > 0 ? sameNiche : candidates;

  let best: DraftListingCandidate | null = null;
  let bestScore = 0;

  for (const cand of pool) {
    const sc = scoreCaptionMatch(caption, cand);
    if (sc > bestScore) {
      bestScore = sc;
      best = cand;
    }
  }

  // Require at least 3 points (e.g. price+location, or price+area, or bina_id) to avoid false matches
  return bestScore >= 3 ? best : null;
}
