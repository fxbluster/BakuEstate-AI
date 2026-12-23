export interface SmartCommentReplyInput {
  commentText: string;
  listingTitle?: string | null;
  priceAzn?: number | null;
  district?: string | null;
  areaSqm?: number | null;
  isLand?: boolean;
  whatsappPhone?: string;
}

export interface SmartCommentReplyResult {
  intentCategory:
    | "PRICE_QUERY"
    | "AREA_QUERY"
    | "LOCATION_QUERY"
    | "DOCUMENT_QUERY"
    | "PRICE_OBJECTION"
    | "GENERAL_INQUIRY";
  suggestedReply: string;
  isIntentLead: boolean;
}

const DEFAULT_WHATSAPP = "+994 99 101 41 59";

function formatPriceAzn(price?: number | null): string | null {
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    return null;
  }
  return `${Math.round(price).toLocaleString("en-US").replace(/,/g, " ")} AZN`;
}

function detectIsLand(title?: string | null, explicit?: boolean): boolean {
  if (typeof explicit === "boolean") return explicit;
  const t = String(title || "").toLocaleLowerCase("az");
  return (
    t.includes("torpaq") ||
    t.includes("sot") ||
    t.includes("sahə") ||
    t.includes("sahe")
  );
}

/**
 * Generates an instant, copy-paste-ready Azerbaijani reply for Instagram/TikTok comments.
 * Zero AI token cost, deterministic, and tailored to the listing's price/area/district.
 */
export function buildSmartCommentReply(
  input: SmartCommentReplyInput
): SmartCommentReplyResult {
  const raw = String(input.commentText || "").trim();
  const text = raw.toLocaleLowerCase("az");
  const phone = input.whatsappPhone || DEFAULT_WHATSAPP;
  const priceStr = formatPriceAzn(input.priceAzn);
  const district = input.district ? String(input.district).trim() : null;
  const isLand = detectIsLand(input.listingTitle, input.isLand);
  const areaStr =
    typeof input.areaSqm === "number" && input.areaSqm > 0
      ? isLand
        ? `${input.areaSqm} sot`
        : `${input.areaSqm} m²`
      : null;

  const isSarcasmOrObjection =
    /ne ucuz|nə ucuz|baha|çox baha|cox baha|o qiym[əe]t[əe]|h[əe]y[əe]t evi almaq olar|cemii?\s+\d/.test(
      text
    );
  const isAreaQuery =
    /sot|kv\b|kvadrat|m2|m²|ne[cç][əe]\s*otaq|sah[əe]/.test(text);
  const isPriceQuery =
    /qiym[əe]t|ne[cç][əe]y[əe]|ne[cç][əe]di|nece|neçə|price|цена|сколько|yazın|yazin/.test(
      text
    );
  const isLocationQuery =
    /harda|hara|ünvan|unvan|lokasiya|adres|metro|где|yeri/.test(text);
  const isDocumentQuery =
    /kup[cç]a|[cç][ıi]xar[ıi][şs]|ipoteka|kredit|s[əe]n[əe]d/.test(text);

  if (isSarcasmOrObjection) {
    const locNote = district ? `${district} ərazisində ` : "";
    const sqmNote =
      typeof input.priceAzn === "number" &&
      typeof input.areaSqm === "number" &&
      input.areaSqm > 0 &&
      !isLand
        ? ` (təxminən ${Math.round(input.priceAzn / input.areaSqm).toLocaleString("en-US").replace(/,/g, " ")} AZN/m²)`
        : "";
    return {
      intentCategory: "PRICE_OBJECTION",
      isIntentLead: false,
      suggestedReply: `Salam! Tamamilə haqlısınız, hər kəsin büdcəsi və seçimi fərqlidir. Bu elan ${locNote}bazar qiymətinə uyğundur${sqmNote}. Büdcənizə uyğun digər sərfəli variantlarımız da var — WhatsApp-a yazın: ${phone}`,
    };
  }

  if (isAreaQuery || isPriceQuery) {
    const parts: string[] = [];
    if (areaStr) parts.push(`sahə: ${areaStr}`);
    if (priceStr) parts.push(`qiymət: ${priceStr}`);
    if (district) parts.push(`ərazi: ${district}`);
    const details = parts.length > 0 ? ` (${parts.join(", ")})` : "";
    return {
      intentCategory: isAreaQuery ? "AREA_QUERY" : "PRICE_QUERY",
      isIntentLead: true,
      suggestedReply: `Salam! Ətraflı məlumat${details}. Baxış təyin etmək və digər şəkillər üçün WhatsApp-a yazın: ${phone} 🔑`,
    };
  }

  if (isLocationQuery) {
    const loc = district || "Bakıda qeyd olunan ərazidə";
    const priceSuffix = priceStr ? ` Qiymət: ${priceStr}.` : "";
    return {
      intentCategory: "LOCATION_QUERY",
      isIntentLead: true,
      suggestedReply: `Salam! Əmlak ${loc} yerləşir.${priceSuffix} Dəqiq ünvan və baxış üçün WhatsApp-a yazın: ${phone} 📍`,
    };
  }

  const isHowToCheckRegistry =
    /(yoxla|reyestr|e-emlak|emlak\.gov|ASAN|asan xidm|baxmaq olar)/i.test(raw) &&
    /kup[cç]a|[cç][ıi]xar[ıi][şs]|s[əe]n[əe]d|m[üu]lk/.test(text);

  if (isHowToCheckRegistry) {
    return {
      intentCategory: "DOCUMENT_QUERY",
      isIntentLead: false,
      suggestedReply:
        "Salam! Çıxarışın reyestr nömrəsi və ya qeydiyyat məlumatı ilə e-emlak.gov.az elektron xidmətindən, ya da birbaşa ASAN Xidmətdə Əmlak Məsələləri Dövlət Xidmətindən yoxlatmaq olar. Əsas məqam — yüklülük (girov/həbs) olmamasıdır.",
    };
  }

  if (isDocumentQuery) {
    return {
      intentCategory: "DOCUMENT_QUERY",
      isIntentLead: true,
      suggestedReply: `Salam! Sənədləşmə və kupça/ipoteka şərtlərini dəqiq bildirmək üçün WhatsApp-a yazın: ${phone} 📄`,
    };
  }

  const fallbackDetails = [district, priceStr].filter(Boolean).join(", ");
  return {
    intentCategory: "GENERAL_INQUIRY",
    isIntentLead: false,
    suggestedReply: `Salam! ${fallbackDetails ? `${fallbackDetails} — ` : ""}ətraflı məlumat və baxış üçün WhatsApp-a yazın: ${phone} 🔑`,
  };
}
