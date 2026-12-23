import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { requireOperator } from "@/lib/auth/resolve-operator";

const MODEL = "gemini-3.8-flash";
const DEFAULT_WHATSAPP = "+994 99 101 41 59";

interface ReplyAiBody {
  commentText?: string;
  platform?: string;
  accountHandle?: string;
  listingTitle?: string | null;
  district?: string | null;
  priceAzn?: number | null;
  areaSqm?: number | null;
  isInfoVideo?: boolean;
  threadHistory?: Array<{ role?: "user" | "admin"; text?: string }>;
}

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => ({}))) as ReplyAiBody;
  const commentText = String(body.commentText || "").trim();
  if (!commentText) {
    return NextResponse.json(
      { ok: false, error: "Şərh mətni boşdur." },
      { status: 400 }
    );
  }

  const apiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    "";
  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "GEMINI_API_KEY tapılmadı." },
      { status: 500 }
    );
  }

  const isInfoVideo =
    Boolean(body.isInfoVideo) ||
    String(body.listingTitle || "").toLowerCase().includes("məlumat") ||
    !(typeof body.priceAzn === "number" && body.priceAzn > 0);

  const contextLines = [
    `Platforma: ${body.platform || "TikTok"}`,
    body.accountHandle ? `Səhifə: ${body.accountHandle}` : null,
    body.listingTitle ? `Video/elan mövzusu: ${body.listingTitle}` : null,
    body.district ? `Ərazi: ${body.district}` : null,
    typeof body.priceAzn === "number" && body.priceAzn > 0
      ? `Qiymət: ${Math.round(body.priceAzn).toLocaleString("en-US").replace(/,/g, " ")} AZN`
      : null,
    typeof body.areaSqm === "number" && body.areaSqm > 0
      ? `Sahə: ${body.areaSqm}`
      : null,
    `Video növü: ${isInfoVideo ? "Məlumat / maarifləndirici video" : "Satış elanı"}`,
  ].filter(Boolean);

  const rawHistory = Array.isArray(body.threadHistory) ? body.threadHistory : [];
  const cleanHistory = rawHistory
    .filter((m) => m && typeof m.text === "string" && m.text.trim())
    .slice(-6)
    .map((m) => `${m.role === "admin" ? "Admin (biz)" : "İzləyici"}: "${String(m.text).trim()}"`);
  const historyBlock =
    cleanHistory.length > 0
      ? `\nƏVVƏLKİ YAZIŞMA (davam edən dialoq):\n${cleanHistory.join("\n")}\n`
      : "";
  const isFollowUp = cleanHistory.length > 0;

  const prompt = `Sən Bakı daşınmaz əmlak səhifəsinin (${body.accountHandle || "@bakuestate.official"}) sosial media adminisən.
Aşağıdakı şərhə qısa, təbii, səmimi və FAYDALI Azərbaycan dilində cavab yaz (maksimum 1-2 cümlə, dırnaqsız, təkcə hazır cavab mətni).

KONTEKST:
${contextLines.join("\n")}${historyBlock}
İZLƏYİCİNİN ${isFollowUp ? "YENİ / TƏKRAR" : ""} ŞƏRHİ:
"${commentText}"

QAYDALAR:
${isFollowUp ? "- Bu izləyici ilə artıq söhbət gedir! Yenidən 'Salam!' yazma; birbaşa əvvəlki fikrə bağlan." : "- İlk cavabdırsa səmimi və qısa gir."}
- Əgər izləyicinin mesajı qısa və bağlı təsdiqdir (məs: "Bəli", "Hə", "Əlverişlidir", "Düzdür", "Təşəkkürlər", "👍", təkcə emoji) → HEÇ VAXT yeni sual VERMƏ! Söhbəti təbii şəkildə 3–6 sözlə bağla (məs: "Hə, çox rahat yerdir 👍").
- Əgər izləyici açıq/yeni fikir yazıbsa, qısa cavab ver və ən çoxu 1 təbii sualla davam et (söhbəti zorlama, maksimum 2 raund).
- Əgər şərh məlumat/sual xarakterlidirsə (məs: sənəd, çıxarış, reyestr, bazar, kredit, qayda), suala BİRBAŞA və konkret cavab ver.
- Məlumat videosundadırsa reklam etmə və məcbur WhatsApp nömrəsi yazma — yalnız izləyici özü almaq/satmaq/əlaqə istəsə WhatsApp yaz (${DEFAULT_WHATSAPP}).
- Satış elanıdırsa və qiymət/sahə/baxış soruşulursa, verilmiş rəqəmləri dəqiq yaz və baxış üçün WhatsApp (${DEFAULT_WHATSAPP}) qeyd et.
- "Sənədləşmə və kupça/ipoteka şərtlərini dəqiq bildirmək üçün WhatsApp-a yazın" kimi şablon cümlələr YAZMA.
- Dəqiq bilmədiyin hüquqi detalı uydurma; e-emlak.gov.az, ASAN Xidmət və ya Əmlak Məsələləri Dövlət Xidməti kimi rəsmi mənbəni sadə şəkildə qeyd et.`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ text: prompt }],
      config: {
        thinkingConfig: { thinkingLevel: "low" },
      } as unknown as Record<string, unknown>,
    });

    const reply = String(response.text || "")
      .replace(/^["“”]+|["“”]+$/g, "")
      .trim();

    if (!reply) {
      return NextResponse.json(
        { ok: false, error: "AI boş cavab qaytardı." },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, reply });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "AI xətası baş verdi.",
      },
      { status: 502 }
    );
  }
}
