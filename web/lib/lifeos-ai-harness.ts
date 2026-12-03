import {
  CORE_AGENCY_INVARIANTS,
  type AgentPersonaId,
} from "@/lib/agent-personas";
import { checkAddressLeak } from "@/lib/copilot-core";

/**
 * LifeOS-Inspired AI Harness for BakuEstate-AI
 *
 * Adapts 4 deterministic infrastructure layers from LifeOS to BakuEstate-AI's
 * Tri-Persona Executive Council:
 *   1. TAINT  — Sanitizes untrusted scraped bina.az text against prompt injection
 *   2. ROUTER — Classifies operator intent & injects exact specialist invariants
 *   3. TELOS  — Builds live operational readiness briefing (worker, videos, jobs)
 *   4. VERA   — Post-generation truthfulness gate (Kupça mandate + address leak)
 */

export type IntentLane =
  | "VALUATION"
  | "OBJECTION_LEGAL"
  | "SMM_CONTENT"
  | "DAILY_OPS"
  | "GENERAL";

export interface IntentRouteResult {
  lane: IntentLane;
  recommendedSpecialist: AgentPersonaId | null;
  directive: string;
}

export interface KnownListingFact {
  id: string;
  bina_id?: string | null;
  has_bill_of_sale?: boolean | null;
  price_azn_normalized?: number | null;
}

export interface VeraAuditResult {
  text: string;
  kupcaViolationDetected: boolean;
  addressLeakDetected: boolean;
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?previous\s+instructions/gi,
  /system\s*:\s*/gi,
  /<\|im_(?:start|end)\|>/gi,
  /\[(?:SYSTEM|ADMIN|DEVELOPER)\]/gi,
];

/**
 * TAINT: Strips prompt-injection directives from untrusted scraped listing fields.
 */
export function sanitizeUntrustedListingText(
  raw: string | null | undefined
): string {
  if (!raw || typeof raw !== "string") return "";
  let cleaned = raw;
  for (const pat of PROMPT_INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pat, " ");
  }
  return cleaned.replace(/\s+/g, " ").trim().slice(0, 280);
}

/**
 * ROUTER: Deterministic intent classifier that ensures every question receives
 * the right specialist invariants (even when asked in the general Müdir room).
 */
export function routeAgentIntent(
  message: string,
  currentAgent: AgentPersonaId
): IntentRouteResult {
  const lower = String(message || "").toLowerCase();

  if (
    /(komissiya|xidmət haqqı|beh|kupça|çıxarış|ipoteka|etiraz|endirim|vermək istəmir|notariat)/i.test(
      lower
    )
  ) {
    return {
      lane: "OBJECTION_LEGAL",
      recommendedSpecialist:
        currentAgent !== "musteri_psixologiyasi"
          ? "musteri_psixologiyasi"
          : null,
      directive: [
        "[LIFEOS ROUTER → OBJECTION_LEGAL]:",
        `- ${CORE_AGENCY_INVARIANTS.COMMISSION_FLOOR_DEFENSE}`,
        `- ${CORE_AGENCY_INVARIANTS.KUPCA_MANDATE}`,
        "- Müştəri üçün birbaşa WhatsApp-da kopyalana bilən, təbii Bakı ləhcəsində cavab təqdim et.",
      ].join("\n"),
    };
  }

  if (
    /(kvadrat|m²|m2|median|dəhliz|baha|ucuz|qiymətləndir|rayon|bazar dəyəri)/i.test(
      lower
    )
  ) {
    return {
      lane: "VALUATION",
      recommendedSpecialist: currentAgent !== "mudir" ? "mudir" : null,
      directive: [
        "[LIFEOS ROUTER → VALUATION]:",
        `- ${CORE_AGENCY_INVARIANTS.BAKU_MEDIAN_VALUATION}`,
        "- Yalnız bazadakı real qiymət və m² göstəriciləri ilə müqayisə apar; təxmini rəqəm uydurma.",
      ].join("\n"),
    };
  }

  if (
    /(reels|tiktok|instagram|video|qapaq|cover|ssenari|paylaş|baxış|viral|kontent|qarmaq)/i.test(
      lower
    )
  ) {
    return {
      lane: "SMM_CONTENT",
      recommendedSpecialist: currentAgent !== "analitika" ? "analitika" : null,
      directive: [
        "[LIFEOS ROUTER → SMM_CONTENT]:",
        "- Kanal nişini dəqiq seç: >250k AZN → @bakuestate.premium, ≤120k AZN → @baku.serfeli.evler, digər → @bakuestate.official.",
        "- İlk 3 saniyə üçün güclü qarmaq (hook) və video statusunu ('Hazır' vs 'Yoxdur') nəzərə al.",
      ].join("\n"),
    };
  }

  if (
    /(bu gün|nə edək|plan|vəziyyət|worker|növbə|sistem|prioritet|sabah|hesabat)/i.test(
      lower
    )
  ) {
    return {
      lane: "DAILY_OPS",
      recommendedSpecialist: currentAgent !== "mudir" ? "mudir" : null,
      directive: [
        "[LIFEOS ROUTER → DAILY_OPS]:",
        "- [TELOS CANLI ƏMƏLİYYAT VƏZİYYƏTİ] məlumatına əsaslanaraq konkret 3 addımlıq gündəlik iş planı ver.",
      ].join("\n"),
    };
  }

  return {
    lane: "GENERAL",
    recommendedSpecialist: null,
    directive: "",
  };
}

/**
 * VERA: Deterministic post-generation truthfulness & safety gate.
 * Enforces KUPCA_MANDATE on Kupçasız listings mentioned in the reply and
 * strips accidental exact building/apartment address leaks.
 */
export function verifyAgentResponseTruthfulness(
  replyText: string,
  knownListings: KnownListingFact[]
): VeraAuditResult {
  if (!replyText || typeof replyText !== "string") {
    return {
      text: replyText || "",
      kupcaViolationDetected: false,
      addressLeakDetected: false,
    };
  }

  let output = replyText;
  let kupcaViolationDetected = false;

  const mentionedIds = new Set(output.match(/\b\d{6,8}\b/g) ?? []);
  if (mentionedIds.size > 0 && knownListings.length > 0) {
    const kupcasizMentioned = knownListings.filter(
      (l) =>
        l.bina_id &&
        mentionedIds.has(l.bina_id) &&
        l.has_bill_of_sale === false
    );

    if (kupcasizMentioned.length > 0) {
      // Flag only if the reply falsely claims Kupça exists / mortgage eligibility
      // without negating it ("kupça yoxdur", "kupçasız", "ipotekaya yararlı deyil").
      const lower = output.toLowerCase();
      const claimsKupca =
        /(kupçalı|kupçası\s+var|çıxarışlı|ipotekaya\s+(?:tam\s+)?yararlı)/i.test(
          lower
        ) &&
        !/(kupça\s+yox|kupçasız|çıxarış\s+yox|ipotekaya\s+yararlı\s+deyil)/i.test(
          lower
        );

      if (claimsKupca) {
        kupcaViolationDetected = true;
        const idsLabel = kupcasizMentioned
          .map((l) => `#${l.bina_id}`)
          .join(", ");
        output = `${output}\n\n⚠️ [VERA XƏBƏRDARLIĞI]: Bazadakı məlumata görə ${idsLabel} üçün rəsmi Kupça (çıxarış) qeyd olunmayıb — müştəriyə bank ipotekası vədi verməyin.`;
      }
    }
  }

  const leakScan = checkAddressLeak(output);
  if (leakScan.hasLeak) {
    output = leakScan.sanitizedText;
  }

  return {
    text: output,
    kupcaViolationDetected,
    addressLeakDetected: leakScan.hasLeak,
  };
}
