import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { requireOperator } from "@/lib/auth/resolve-operator";

const MODEL = "gemini-3.8-flash";

interface DailyBriefSlotInput {
  account_handle: string;
  time_baku: string;
  ready: boolean;
  ticked: boolean;
  listing_summary?: string | null;
}

interface DailyBriefRequestBody {
  bakuTimeStr?: string;
  daysSinceStart?: number;
  isInfoDayToday?: boolean;
  isWeeklyReviewDayToday?: boolean;
  autoRenderEnabled?: boolean;
  workerOnline?: boolean;
  lastPublishedToday?: {
    account_handle: string;
    niche: string;
    published_at: string;
    time_baku: string;
    minutes_ago: number;
  } | null;
  todaySlots?: DailyBriefSlotInput[];
  removedAlerts?: Array<{ bina_id?: string | null; title?: string | null }>;
  priceDropAlerts?: Array<{
    bina_id?: string | null;
    price_delta_pct?: number | null;
  }>;
  kpi?: {
    activeListings?: number;
    queuedJobs?: number;
    openLeads?: number;
    openTasks?: number;
    overdueTasks?: number;
  };
}

interface DailyBriefResponse {
  headline: string;
  advice: string;
  tone: "normal" | "attention" | "urgent";
}

function parseJsonResponse(raw: string): DailyBriefResponse | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DailyBriefResponse>;
    if (parsed.headline && parsed.advice) {
      return {
        headline: String(parsed.headline).trim(),
        advice: String(parsed.advice).trim(),
        tone:
          parsed.tone === "urgent" || parsed.tone === "attention"
            ? parsed.tone
            : "normal",
      };
    }
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]) as Partial<DailyBriefResponse>;
        if (parsed.headline && parsed.advice) {
          return {
            headline: String(parsed.headline).trim(),
            advice: String(parsed.advice).trim(),
            tone:
              parsed.tone === "urgent" || parsed.tone === "attention"
                ? parsed.tone
                : "normal",
          };
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }

  let body: DailyBriefRequestBody = {};
  try {
    body = (await request.json()) as DailyBriefRequestBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Yanlış sorğu formatı." },
      { status: 400 }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.startsWith("dummy") || apiKey === "test") {
    return NextResponse.json(
      { ok: false, error: "GEMINI_API_KEY konfiqurasiya edilməyib." },
      { status: 503 }
    );
  }

  const nowBaku = new Date(Date.now() + 4 * 60 * 60 * 1000);
  const serverBakuTime = `${String(nowBaku.getUTCHours()).padStart(2, "0")}:${String(
    nowBaku.getUTCMinutes()
  ).padStart(2, "0")}`;
  const bakuTimeStr = body.bakuTimeStr || serverBakuTime;

  const prompt = `Sən BakuEstate-in daxili AI tərəfdaşısan. Elvinlə (layihə sahibi) səmimi, təbii, canlı və ağıllı Azərbaycan dilində danışırsan — sanki yanında oturan təcrübəli sosial media və əmlak tərəfdaşısan.

QƏTİ QAYDALAR:
1. Şablon cümlələr, robotik siyahılar və texniki jarqon ("PRICE_FIRST", "LOCATION_FIRST", "slot", "draft", "hook", "pipeline", "render", "KPI") İŞLƏTMƏ. Normal insan kimi yaz.
2. Hazırkı Bakı saatına bax (${bakuTimeStr}). Əgər bir paylaşımın saatı artıq keçibsə və hələ "Paylaşdım" işarələnməyibsə, bunu qətiyyən "növbəti saat" kimi yazma — de ki, vaxtı keçib / gecikib, paylaşılıbsa işarələsin.
3. Boş tərif ("Hər şey əladır!", "Sistem hazırdır") yazma. Real vəziyyəti analiz elə: hansı hesablar artıq paylaşılıb (ticked: true), hansında video yoxdur, hansı paylaşım gözləyir, satılmış və ya qiyməti düşmüş elan varmı, avtopilot açıqdırmı, işçi kompüter onlayndırmı.
4. İKİ SAAT QANUNU (ÇOX VACİB): Hesablar arasında minimum 2 saat fasilə qanunumuz var. Əgər "Son paylaşım" (lastPublishedToday) 2 saatdan az əvvəl edilibsə (məsələn, @bakuestate.premium az əvvəl paylaşılıbsa), növbəti icazə verilən saat "son_paylaşım + 2 saat"dır. Əgər o saat artıq 22:00-dan sonraya düşürsə, qalan hesabı BU GÜN PAYLAŞMAQ OLMAZ — istifadəçiyə açıq de ki, son paylaşım yenicə edildiyi üçün 2 saat qanununa görə bu gün daha paylaşmırıq, qalan hesab sabaha qalır!
5. Yalnız aşağıdakı real faktlara əsaslan. Uydurma rəqəm və ya olmayan elan yazma.

CARİ VƏZİYYƏT:
- Bakı vaxtı: ${bakuTimeStr}
- Son paylaşım (bu gün): ${body.lastPublishedToday ? `${body.lastPublishedToday.account_handle} — saat ${body.lastPublishedToday.time_baku} (${body.lastPublishedToday.minutes_ago} dəq əvvəl)` : "Bu gün hələ qeydə alınmayıb"}
- Yol xəritəsi günü: Gün ${body.daysSinceStart ?? 1}
- Bu gün Çərşənbə (Məlumat Videosu günü): ${body.isInfoDayToday ? "Bəli" : "Xeyr"}
- Bu gün Bazar (Həftəlik Hesabat günü): ${body.isWeeklyReviewDayToday ? "Bəli" : "Xeyr"}
- Avtomatik rejim (09:00–10:00): ${body.autoRenderEnabled ? "Açıq" : "Bağlı"}
- Worker (video hazırlayan proqram): ${body.workerOnline ? "Onlayn" : "Oflayn"}
- Bugünkü hesablar:
${JSON.stringify(body.todaySlots ?? [], null, 2)}
- Satılmış / silinmiş paylaşılan elanlar: ${JSON.stringify(body.removedAlerts ?? [])}
- Qiyməti düşmüş paylaşılan elanlar: ${JSON.stringify(body.priceDropAlerts ?? [])}
- Ümumi göstəricilər: ${JSON.stringify(body.kpi ?? {})}

CAVAB FORMATI (yalnız JSON):
{
  "headline": "1 qısa, təbii cümlə — bu dəqiqəki əsl vəziyyət nədir.",
  "advice": "1-2 qısa, konkret cümlə — indi nə etmək lazımdır və ya nəyə fikir vermək yaxşıdır.",
  "tone": "normal | attention | urgent"
}`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ text: prompt }],
      config: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "low" },
      } as unknown as Record<string, unknown>,
    });

    const parsed = parseJsonResponse(response.text || "");
    if (!parsed) {
      return NextResponse.json(
        { ok: false, error: "AI cavabı oxuna bilmədi." },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, data: parsed });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "AI xətası baş verdi.",
      },
      { status: 500 }
    );
  }
}
