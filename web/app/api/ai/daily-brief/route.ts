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
  };
  telemetry?: {
    videosThisWeek?: number;
    weeklyVideoTarget?: number;
    videos30d?: number;
    views30d?: number;
    leads30d?: number;
    totalPublishedAllTime?: number;
    igErPct?: number;
    tiktokErPct?: number;
    avgWatchSec?: number;
    totalSaves?: number;
    igAccounts?: Record<
      string,
      { followers_count?: number; follows_7d?: number; reach_7d?: number }
    >;
    tiktokAccounts?: Record<
      string,
      { follower_count?: number; likes_count?: number; video_count?: number }
    >;
  };
}

export interface BriefCardPayload {
  headline: string;
  detail: string;
  tone: "normal" | "attention" | "urgent";
}

export interface TripleDailyBriefResponse {
  tasks: BriefCardPayload;
  videos: BriefCardPayload;
  accounts: BriefCardPayload;
}

function normalizeCard(
  raw: Partial<BriefCardPayload> | undefined,
  fallbackHeadline: string,
  fallbackDetail: string
): BriefCardPayload {
  return {
    headline: String(raw?.headline || fallbackHeadline).trim(),
    detail: String(raw?.detail || fallbackDetail).trim(),
    tone:
      raw?.tone === "urgent" || raw?.tone === "attention" ? raw.tone : "normal",
  };
}

function parseJsonResponse(raw: string): TripleDailyBriefResponse | null {
  const tryParse = (text: string): TripleDailyBriefResponse | null => {
    try {
      const parsed = JSON.parse(text) as Partial<TripleDailyBriefResponse>;
      if (parsed.tasks && parsed.videos && parsed.accounts) {
        return {
          tasks: normalizeCard(
            parsed.tasks,
            "Bugünkü tapşırıqlar nəzarətdədir.",
            "Detalları Qərargahda müzakirə edə bilərik."
          ),
          videos: normalizeCard(
            parsed.videos,
            "Videoların statistikası toplanır.",
            "İlk paylaşımlardan sonra baxışlar burada analiz ediləcək."
          ),
          accounts: normalizeCard(
            parsed.accounts,
            "Hesablar böyümə mərhələsindədir.",
            "Növbəti addımlar üçün Qərargahda danışa bilərik."
          ),
        };
      }
    } catch {
      return null;
    }
    return null;
  };

  const direct = tryParse(raw);
  if (direct) return direct;

  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    return tryParse(match[0]);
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

  const prompt = `Sən BakuEstate-in daxili AI tərəfdaşısan. Elvinlə (layihə sahibi) səmimi, təbii, canlı və ağıllı Azərbaycan dilində danışırsan.

QƏTİ QAYDALAR:
1. Şablon cümlələr və texniki jarqon ("PRICE_FIRST", "LOCATION_FIRST", "slot", "draft", "hook", "pipeline", "render", "KPI", "ER") İŞLƏTMƏ. Sadə, insan dili ilə yaz.
2. Hazırkı Bakı saatına bax (${bakuTimeStr}). Vaxtı keçmiş paylaşımı "növbəti" kimi yazma.
3. İKİ SAAT QANUNU: Hesablar arasında minimum 2 saat fasilə qanunumuz var. Əgər "Son paylaşım" 2 saatdan az əvvəl edilibsə və +2 saat artıq 22:00-dan sonraya düşürsə, qalan hesabı BU GÜN PAYLAŞMAQ OLMAZ — sabaha qalır.
4. Yalnız aşağıdakı real faktlara əsaslan. Uydurma rəqəm, olmayan video və ya olmayan baxış sayı yazma! Əgər baxış/statistika hələ azdırsa və ya sıfırdırsa, bunu dürüst və sadə şəkildə de.

CARİ VƏZİYYƏT:
- Bakı vaxtı: ${bakuTimeStr}
- Yol xəritəsi günü: Gün ${body.daysSinceStart ?? 1}
- Son paylaşım (bu gün): ${
    body.lastPublishedToday
      ? `${body.lastPublishedToday.account_handle} — saat ${body.lastPublishedToday.time_baku} (${body.lastPublishedToday.minutes_ago} dəq əvvəl)`
      : "Bu gün hələ qeydə alınmayıb"
  }
- Çərşənbə (Məlumat Günü): ${body.isInfoDayToday ? "Bəli" : "Xeyr"}
- Avtomatik rejim (09:00–10:00): ${body.autoRenderEnabled ? "Açıq" : "Bağlı"}
- Worker: ${body.workerOnline ? "Onlayn" : "Oflayn"}
- Bugünkü hesablar: ${JSON.stringify(body.todaySlots ?? [])}
- Satılmış elan xəbərdarlığı: ${JSON.stringify(body.removedAlerts ?? [])}
- Qiyməti düşmüş elanlar: ${JSON.stringify(body.priceDropAlerts ?? [])}
- Ümumi saylar: ${JSON.stringify(body.kpi ?? {})}
- Video və hesab statistikası: ${JSON.stringify(body.telemetry ?? {})}

3 AYRI KART ÜÇÜN CAVAB FORMATI (yalnız JSON):
{
  "tasks": {
    "headline": "1 qısa cümlə: bu gün paylaşılanlar, qalan tapşırıq və 2 saat qaydası üzrə real vəziyyət.",
    "detail": "1-2 aydın cümlə: indi konkret nə etmək lazımdır (və ya etməmək lazımdır).",
    "tone": "normal | attention | urgent"
  },
  "videos": {
    "headline": "1 qısa cümlə: bu gün/son günlər paylaşılan videoların ümumi gedişatı yaxşıdır yoxsa zəif.",
    "detail": "1-2 aydın cümlə: baxış, bəyənmə, saxlama və izləmə müddətinə görə real dəyərləndirmə və növbəti videolar üçün qısa rəy.",
    "tone": "normal | attention | urgent"
  },
  "accounts": {
    "headline": "1 qısa cümlə: 3 hesabın (Sərfəli, Rəsmi, Premium) ümumi böyümə vəziyyəti.",
    "detail": "1-2 aydın cümlə: izləyici, aktivlik və hesabların yaxın gələcəkdə necə gedəcəyi barədə konkret fikir.",
    "tone": "normal | attention | urgent"
  }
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
