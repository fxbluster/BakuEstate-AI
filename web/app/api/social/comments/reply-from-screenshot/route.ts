import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { requireOperator } from "@/lib/auth/resolve-operator";

const MODEL = "gemini-3.8-flash";
const DEFAULT_WHATSAPP = "+994 99 101 41 59";

export interface ScreenshotCommentThread {
  author: string;
  latest_comment: string;
  context_summary: string;
  needs_reply: boolean;
  is_follow_up: boolean;
  action_hint?: "reply" | "like_only" | "done";
  reply: string;
}

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => ({}))) as {
    imageBase64?: string;
    mimeType?: string;
    accountHandle?: string;
    listingTitle?: string | null;
    district?: string | null;
    priceAzn?: number | null;
    areaSqm?: number | null;
    isInfoVideo?: boolean;
    knownComments?: Array<{ author: string; latest_comment: string }>;
  };

  const rawBase64 = String(body.imageBase64 || "").trim();
  const base64Data = rawBase64.includes(",")
    ? rawBase64.split(",").pop()?.trim() || ""
    : rawBase64;
  if (!base64Data) {
    return NextResponse.json(
      { ok: false, error: "Şəkil məlumatı boşdur." },
      { status: 400 }
    );
  }
  const mimeType =
    typeof body.mimeType === "string" && body.mimeType.startsWith("image/")
      ? body.mimeType
      : "image/png";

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
    `Səhifə: ${body.accountHandle || "@bakuestate.official"}`,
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

  const knownLines = Array.isArray(body.knownComments) && body.knownComments.length > 0
    ? body.knownComments
        .slice(0, 30)
        .map((c) => `- ${c.author}: "${c.latest_comment}"`)
        .join("\n")
    : "";

  const prompt = `Sən Bakı daşınmaz əmlak səhifəsinin (${body.accountHandle || "@bakuestate.official"}) sosial media adminisən.
Bu TikTok şərh (Yorumlar) ekran görüntüsünü (screenshot) diqqətlə oxu və hər bir ayrı söhbət zəncirini (thread) çıxar.

BİZİM (ADMINİN) HESAB ADLARIMIZ — BUNLARIN YAZDIĞI ŞƏRHLƏR BİZİM ÖZ CAVABLARIMIZDIR:
- "İçerik üreticisi" / "Creator" / "Author" nişanı olan istənilən hesab
- "Baku Estate", "Baku Estate VIP", "Bakı Sərfəli evlər"
- "@bakuestate.official", "@bakuestate.premium", "@baku.serfeli.evler"

KONTEKST:
${contextLines.join("\n")}
${knownLines ? `\nARTIQ SİSTEMDƏ CAVABLANMIŞ ŞƏRHLƏR (BUNLARA YENİDƏN CAVAB YAZMA!):\n${knownLines}\n` : ""}
QAYDALAR:
1. Hər bir müxtəlif istifadəçinin söhbət zəncirini ayrıca obyekt kimi qaytar.
2. Əgər zəncirdəki SON mesaj bizim öz cavabımızdırsa → needs_reply: false, action_hint: "done", reply: "".
3. ÇOX VACİB: Əgər bir şərhin altında cavablar BAĞLIDIRSA (məs: "1 yanıt görüntüleyin", "2 yanıt görüntüleyin", "5 yanıt görüntüleyin", "View X replies") VƏ ya o şərh yuxarıdakı "ARTIQ SİSTEMDƏ CAVABLANMIŞ ŞƏRHLƏR" siyahısında varsa → YENİDƏN CAVAB YAZMA! needs_reply: false, action_hint: "done", reply: "", context_summary: "Artıq cavablanıb".
4. Əgər zəncirdəki SON mesaj izləyicinin QISA / BAĞLI təsdiq cavabıdırsa (məs: "Bəli", "Hə", "Bəli əlverişlidir", "Düzdür", "Təşəkkürlər", "Çox sağ ol", "👍", təkcə emoji) → SUAL VERMƏ, söhbəti zorlama! needs_reply: false, action_hint: "like_only", reply: "", context_summary: "Bağlı cavab — sual vermədən like atıb bitirmək kifayətdir".
5. Əgər zəncirdəki SON mesaj izləyicinin açıq fikri, seçimi və ya sualıdırsa VƏ altında heç bir "yanıt görüntüleyin" yoxdursa → needs_reply: true, action_hint: "reply".
6. Təkrar cavabdırsa (is_follow_up: true): yenidən "Salam!" yazma, birbaşa əvvəlki yazışmaya bağlanıb qısa (1–2 cümlə) səmimi Azərbaycan dilində yaz. Artıq 2+ raund gedibsə yeni sual vermədən təbii bağla.
7. Məlumat videosundadırsa reklam etmə və məcbur WhatsApp nömrəsi yazma — yalnız izləyici özü almaq/satmaq/əlaqə istəsə ${DEFAULT_WHATSAPP} qeyd et.
8. Satış elanıdırsa və qiymət/sahə/baxış soruşulursa verilmiş rəqəmləri yaz və baxış üçün WhatsApp (${DEFAULT_WHATSAPP}) qeyd et.

YALNIZ AŞAĞIDAKI JSON FORMATINDA CAVAB VER:
{
  "total_visible_comments": 6,
  "own_reply_count": 3,
  "threads": [
    {
      "author": "istifadəçi adı",
      "latest_comment": "onun son yazdığı şərh",
      "context_summary": "1 qısa cümləlik kontekst",
      "needs_reply": true,
      "is_follow_up": true,
      "action_hint": "reply",
      "reply": "kopyalayıb göndərməyə hazır təbii Azərbaycan dilində cavab"
    }
  ]
}
(Qeyd: "total_visible_comments" — şəkildə başlıqda görünən ümumi yorum sayıdır, məs: "6 yorum"; "own_reply_count" — şəkildə bizim öz hesablarımızın yazdığı cavabların sayıdır.)`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            { text: prompt },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "low" },
      } as unknown as Record<string, unknown>,
    });

    const text = String(response.text || "").trim();
    const cleaned = text.replace(/^```json\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as {
      total_visible_comments?: number;
      own_reply_count?: number;
      threads?: ScreenshotCommentThread[];
    };
    const threads = Array.isArray(parsed?.threads) ? parsed.threads : [];
    const totalVisible =
      typeof parsed?.total_visible_comments === "number" &&
      Number.isFinite(parsed.total_visible_comments)
        ? Math.max(0, Math.round(parsed.total_visible_comments))
        : null;
    const ownReplyCount =
      typeof parsed?.own_reply_count === "number" &&
      Number.isFinite(parsed.own_reply_count)
        ? Math.max(0, Math.round(parsed.own_reply_count))
        : 0;

    return NextResponse.json({
      ok: true,
      threads,
      total_visible_comments: totalVisible,
      own_reply_count: ownReplyCount,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Ekran görüntüsündən şərhlər oxuna bilmədi.",
      },
      { status: 502 }
    );
  }
}
