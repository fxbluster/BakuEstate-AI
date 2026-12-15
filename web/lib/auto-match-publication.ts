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

export function scoreCaptionMatch(
  caption: string | null | undefined,
  listing: DraftListingCandidate
): number {
  const norm = normalizeText(caption || "");
  if (!norm) return 0;

  let score = 0;

  if (listing.bina_id && norm.includes(String(listing.bina_id).trim())) {
    score += 3;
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
