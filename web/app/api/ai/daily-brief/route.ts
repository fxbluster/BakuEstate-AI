import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { createAdminClient } from "@/lib/supabase/admin";
import { isLocalDemoMode } from "@/lib/local-demo-data";

const MODEL = "gemini-3.8-flash";

interface DailyBriefSlotInput {
  account_handle: string;
  time_baku: string;
  recommended_schedule_time?: string | null;
  scheduled_time?: string | null;
  overflows_day?: boolean;
  ready: boolean;
  ticked: boolean;
  scheduled?: boolean;
  listing_summary?: string | null;
}

export interface DailyBriefRequestBody {
  scope?: "daily" | "weekly" | "liveness" | "render_report";
  bakuTimeStr?: string;
  minScheduleLeadMinutes?: number;
  daysSinceStart?: number;
  isInfoDayToday?: boolean;
  infoTopic?: { title: string; hook_idea: string } | null;
  isWeeklyReviewDayToday?: boolean;
  autoRenderEnabled?: boolean;
  workerOnline?: boolean;
  livenessCheckedToday?: boolean;
  lastLivenessAtBaku?: string | null;
  publishedListingsCount?: number;
  renderReport?: {
    readyCount: number;
    totalAccounts: number;
    missingHandles: string[];
    readyHandles: string[];
    isInfoDayToday?: boolean;
    infoTopicTitle?: string | null;
    activeJobsCount?: number;
    lastError?: string | null;
    justCompleted?: boolean;
  } | null;
  lastPublishedToday?: {
    account_handle: string;
    niche: string;
    published_at: string;
    time_baku: string;
    minutes_ago: number;
  } | null;
  todaySlots?: DailyBriefSlotInput[];
  todayVideos?: Array<{
    account_handle: string;
    niche: string;
    channel: string;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    avg_watch_sec: number | null;
    time_baku: string;
  }>;
  previousVideosAvg?: {
    count: number;
    avg_views: number;
    avg_likes: number;
    avg_saves: number;
    avg_watch_sec: number;
  } | null;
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
    socialSyncHealth?: unknown;
  };
  weeklySummary?: {
    thisWeekCount?: number;
    thisWeekViews?: number;
    thisWeekLikes?: number;
    thisWeekComments?: number;
    thisWeekShares?: number;
    prevWeekCount?: number;
    prevWeekViews?: number;
    prevWeekLikes?: number;
    recentComments?: Array<{
      author?: string | null;
      text?: string | null;
      is_lead?: boolean;
      channel?: string | null;
    }>;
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
  liveness?: BriefCardPayload;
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
      const parsed = JSON.parse(text) as Partial<TripleDailyBriefResponse> & {
        liveness?: Partial<BriefCardPayload>;
      };
      if (parsed.liveness && !parsed.tasks) {
        const livenessCard = normalizeCard(
          parsed.liveness,
          "Paylaşılan elanların yoxlanışı hazırdır.",
          "Detalları Qərargahda müzakirə edə bilərik."
        );
        return {
          tasks: livenessCard,
          videos: livenessCard,
          accounts: livenessCard,
          liveness: livenessCard,
        };
      }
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
            "Paylaşımlardan sonra baxışlar burada analiz ediləcək."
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

function formatAdaptiveEvolutionForPrompt(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return "Hələ aktiv ssenari/video təcrübəsi qeydə alınmayıb.";
  }
  const nicheLabels: Record<string, string> = {
    AFFORDABLE: "Sərfəli hesab",
    GENERAL: "Rəsmi hesab",
    LUXURY: "Premium hesab",
  };
  const hookLabels: Record<string, string> = {
    PRICE_FIRST: "qiymət vurğusu ilə giriş",
    LOCATION_FIRST: "məkan və ərazi vurğusu ilə giriş",
    STORY_HOOK: "maraq oyadan hekayə girişi",
    LUXURY_LIFESTYLE: "prestij və yaşam tərzi girişi",
  };
  const durLabels: Record<string, string> = {
    SHORT_25_30: "qısa (25-30 saniyə)",
    LONG_40_50: "ətraflı (40-50 saniyə)",
  };
  const lines: string[] = [];
  for (const [niche, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== "object" || Array.isArray(val)) continue;
    const st = val as Record<string, unknown>;
    const label = nicheLabels[niche.toUpperCase()] ?? niche;
    const hook = hookLabels[String(st.hook_type ?? "")] ?? "standart giriş";
    const dur = durLabels[String(st.duration_bucket ?? "")] ?? "standart uzunluq";
    const rationale = typeof st.last_rationale === "string" ? st.last_rationale : "";
    const history = Array.isArray(st.history) ? st.history : [];
    const lastOutcome =
      history.length > 0 && typeof history[history.length - 1] === "object"
        ? String((history[history.length - 1] as Record<string, unknown>).outcome ?? "")
        : "";
    const outcomeText =
      lastOutcome === "PROMOTED" || lastOutcome === "IMPROVED"
        ? "son sınaqda yeni qalib seçilib"
        : lastOutcome === "KEPT_CHAMPION" || lastOutcome === "DROPPED"
          ? "son sınaqda əvvəlki qalib qorunub"
          : "48 saatlıq yetişmə və 5+3 sınaq dövründədir";
    lines.push(`${label}: hazırda ${hook}, ${dur} formatı (${outcomeText}). ${rationale}`.trim());
  }
  return lines.length > 0 ? lines.join(" | ") : "Hələ aktiv ssenari/video təcrübəsi qeydə alınmayıb.";
}

export async function POST(request: Request) {
  if (isLocalDemoMode()) {
    const demoSection = {
      headline: "3 hesabdan 2-si axşam yayımına hazırdır.",
      detail:
        "@bakuestate.official (18:30) və @bakuestate.premium (20:30) hazırdır. @baku.serfeli.evler montaj növbəsindədir.",
      tone: "normal" as const,
    };
    return NextResponse.json({
      ok: true,
      data: {
        tasks: {
          headline: "Açıq gecikmiş tapşırıq yoxdur.",
          detail: "2 aktiv müştəri follow-up axınında izlənilir.",
          tone: "normal",
        },
        videos: {
          headline: "2/3 hesab axşam yayımına hazırdır.",
          detail: "@bakuestate.official və @bakuestate.premium hazırdır; @baku.serfeli.evler növbədədir.",
          tone: "normal",
        },
        accounts: {
          headline: "3 sosial hesab sinxron işləyir.",
          detail: "Son 7 gündə baxışlar +18.4% artıb.",
          tone: "normal",
        },
        daily: demoSection,
        weekly: {
          headline: "Son 7 gündə baxışlar +18.4% artıb.",
          detail:
            "Teras və dəniz mənzərəli açılışlar ən yüksək saxlama faizini (+34%) verir.",
          tone: "normal",
        },
        liveness: {
          headline: "3 hesabdan 2-si tam hazırdır (2/3).",
          detail:
            "@bakuestate.official və @bakuestate.premium axşam yayımına hazırdır. @baku.serfeli.evler montaj növbəsindədir.",
          tone: "normal",
        },
      },
    });
  }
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

  const scope =
    body.scope === "weekly"
      ? "weekly"
      : body.scope === "liveness"
        ? "liveness"
        : body.scope === "render_report"
          ? "render_report"
          : "daily";
  const nowBaku = new Date(Date.now() + 4 * 60 * 60 * 1000);
  const bakuWeekdays = [
    "Bazar",
    "Bazar ertəsi",
    "Çərşənbə axşamı",
    "Çərşənbə",
    "Cümə axşamı",
    "Cümə",
    "Şənbə",
  ];
  const bakuWeekdayName = bakuWeekdays[nowBaku.getUTCDay()] ?? "Bugün";
  const serverBakuTime = `${String(nowBaku.getUTCHours()).padStart(2, "0")}:${String(
    nowBaku.getUTCMinutes()
  ).padStart(2, "0")}`;
  const bakuTimeStr = body.bakuTimeStr || serverBakuTime;

  let adaptiveEvolution: unknown = null;
  if (scope === "daily" || scope === "weekly") {
    try {
      const supabaseAdmin = createAdminClient();
      const { data: settingsData } = await supabaseAdmin
        .from("agency_settings")
        .select("niche_rules_json")
        .eq("agency_id", auth.operator.agencyId)
        .maybeSingle();
      const rules = (settingsData?.niche_rules_json as Record<string, unknown> | null) ?? null;
      adaptiveEvolution = rules?.adaptive_evolution ?? null;
    } catch {
      adaptiveEvolution = null;
    }
  }

  const groupedTodayVideos = (() => {
    const byAccount = new Map<
      string,
      {
        account_handle: string;
        niche: string;
        time_baku: string;
        total_views: number;
        tiktok_views: number;
        ig_views: number;
        total_likes: number;
        total_comments: number;
        total_shares: number;
        total_saves: number;
        avg_watch_sec: number | null;
      }
    >();
    for (const v of body.todayVideos ?? []) {
      const key = `${v.account_handle}__${v.niche}`;
      const existing = byAccount.get(key) ?? {
        account_handle: v.account_handle,
        niche: v.niche,
        time_baku: v.time_baku,
        total_views: 0,
        tiktok_views: 0,
        ig_views: 0,
        total_likes: 0,
        total_comments: 0,
        total_shares: 0,
        total_saves: 0,
        avg_watch_sec: null,
      };
      const views = Number(v.views || 0);
      existing.total_views += views;
      if (String(v.channel || "").toUpperCase().includes("TIKTOK")) {
        existing.tiktok_views += views;
      } else {
        existing.ig_views += views;
      }
      existing.total_likes += Number(v.likes || 0);
      existing.total_comments += Number(v.comments || 0);
      existing.total_shares += Number(v.shares || 0);
      existing.total_saves += Number(v.saves || 0);
      if (v.avg_watch_sec != null && Number(v.avg_watch_sec) > 0) {
        existing.avg_watch_sec =
          existing.avg_watch_sec == null
            ? Number(v.avg_watch_sec)
            : Number(((existing.avg_watch_sec + Number(v.avg_watch_sec)) / 2).toFixed(2));
      }
      if (v.time_baku && (!existing.time_baku || v.time_baku < existing.time_baku)) {
        existing.time_baku = v.time_baku;
      }
      byAccount.set(key, existing);
    }
    return Array.from(byAccount.values());
  })();

  const prompt =
    scope === "render_report"
      ? `Sən BakuEstate-in daxili AI menecerisən. Elvinlə (layihə sahibi) səmimi, təbii və aydın Azərbaycan dilində danışırsan. İndi **Çatışmayan Videolar & Hazırlıq** qutusu üçün qısa rapor yazırsan.

QAYDALAR:
- Şablon və texniki sözlər ("SCRAPE_NEW", "RENDER_INITIAL", "pipeline", "draft", "niche") İŞLƏTMƏ.
- Əgər bütün hesablar hazırdırsa (\`missingHandles\` boşdursa): de ki, bütün hesablar üçün hazır video tamdır (3/3) və əlavə işə ehtiyac yoxdur.
- Əgər \`activeJobsCount > 0\` və \`missingHandles\` boş deyilsə: de ki, hazırda worker işləyir / video növbədə **hazırlanır** (hazır olanlar və hazırlanan hesablar qeyd olunsun).
- Əgər **Məlumat Günü: Bəli** isə və \`missingHandles\` boş deyilsə: de ki, bu gün ${bakuWeekdayName} — **Məlumat / Böyümə Videosu Günüdür**, ona görə avtomatik elan videosu yoxdur (${body.renderReport?.readyCount ?? 0}/${body.renderReport?.totalAccounts ?? 3}); hazırlanacaq məlumat videosu hələ bu hesablarda paylaşılmayıb (${JSON.stringify(body.renderReport?.missingHandles ?? [])}), və bugünkü mövzunu qısaca xatırlat.
- Əgər adi elan günündə hansısa hesab əksikdirsə (\`missingHandles\` boş deyilsə): konkret hansı hesabın (məsələn @baku.serfeli.evler) əksik olduğunu yaz, əgər \`lastError\` varsa səbəbini sadə dildə de, və yuxarıdakı "Çatışmayanı Düzəlt" düyməsi ilə və ya Kokpitdən "Elan Seç"lə düzəldə biləcəyimizi qeyd et.

CARİ HAZIRLIQ FAKTLARI:
- Bakı vaxtı: ${bakuWeekdayName}, ${bakuTimeStr}
- Məlumat Günü: ${body.renderReport?.isInfoDayToday ? "Bəli" : "Xeyr"}${body.renderReport?.infoTopicTitle ? ` (Mövzu: ${body.renderReport.infoTopicTitle})` : ""}
- Növbədə / icrada olan iş sayı: ${body.renderReport?.activeJobsCount ?? 0}
- Hazır video sayı: ${body.renderReport?.readyCount ?? 0} / ${body.renderReport?.totalAccounts ?? 3}
- Hazır olan hesablar: ${JSON.stringify(body.renderReport?.readyHandles ?? [])}
- Videosu əksik qalan hesablar: ${JSON.stringify(body.renderReport?.missingHandles ?? [])}
- Son xəta (varsa): ${body.renderReport?.lastError || "Yoxdur"}
- İndicə yoxlama/render bitibmi: ${body.renderReport?.justCompleted ? "Bəli" : "Xeyr"}

CAVAB FORMATI (yalnız JSON):
{
  "liveness": {
    "headline": "1 qısa, aydın cümlə: videolar tamdır (3/3) yoxsa hansı hesab əksikdir.",
    "detail": "1-2 aydın cümlə: nəticə və ya problem varsa necə həll edək.",
    "tone": "normal | attention | urgent"
  }
}`
      : scope === "liveness"
      ? `Sən BakuEstate-in daxili AI menecerisən. Elvinlə (layihə sahibi) səmimi, təbii və ağıllı Azərbaycan dilində danışırsan. İndi **Paylaşılmış Elanlarda Dəyişikliklər** kartı üçün real yoxlama rəyini yazırsan.

RAZILAŞDIĞIMIZ STRATEGİYA (bunu yadda saxla və şablon kimi yox, vəziyyətə uyğun təbii yaz):
- Əgər paylaşılan elan **satılıbsa / bina.az-dan silinibsə**: videonu TikTok və Instagram-dan **QƏTİYYƏN SİLMƏK OLMAZ** (baxış/alqoritm itməsin). Əksinə, ilk kommentə *"Bu mənzil artıq satılıb, oxşar elanlar üçün DM/WhatsApp yazın"* yazıb pinləmək lazımdır ki, gələn müştərilər lidə çevrilsin.
- Əgər paylaşılan elanın **qiyməti düşübsə**:
  - **5%-dən kiçik düşüşdürsə** (məs. -1.1%): yeni endirim videosu yaratmağa ehtiyac yoxdur; mövcud TikTok/Instagram videolarının şərh başına *"Qiymət ... AZN-dən ... AZN-ə endirilib"* mətnini kopyalayıb pinləmək kifayətdir.
  - **5% və ya daha böyük düşüşdürsə**: həmin elan üçün yeni **endirim videosu** hazırlayıb paylaşmaq lazımdır.
- Əgər **bu gün hələ yoxlama edilməyibsə** (\`livenessCheckedToday: false\`): Elvinə sadə şəkildə xatırlat ki, bu gün paylaşılan elanlar hələ yoxlanılmayıb — yuxarıdakı düyməyə basıb yoxlasın.
- Əgər **bu gün yoxlanılıbsa və satılmış / qiyməti düşmüş elan yoxdursa**: sadəcə de ki, yoxlandı, bütün paylaşılan elanlar aktivdir və qiymətlər yerindədir — narahatlığa səbəb yoxdur.

CARİ YOXLAMA FAKTLARI:
- Bakı vaxtı: ${bakuTimeStr}
- Bu gün yoxlanılıbmı: ${body.livenessCheckedToday ? "Bəli" : "Xeyr"}
- Son yoxlama vaxtı: ${body.lastLivenessAtBaku || "Məlum deyil"}
- Paylaşılmış unikal elan sayı: ${body.publishedListingsCount ?? body.kpi?.activeListings ?? 0}
- Satılmış / silinmiş paylaşılan elanlar: ${JSON.stringify(body.removedAlerts ?? [])}
- Qiyməti düşmüş paylaşılan elanlar: ${JSON.stringify(body.priceDropAlerts ?? [])}

CAVAB FORMATI (yalnız JSON):
{
  "liveness": {
    "headline": "1 qısa, aydın cümlə: bu gün yoxlanılıbmı və nəticə nədir.",
    "detail": "1-2 aydın cümlə: lazım deyilsə sadəcə okey olduğunu de; nəsə varsa strategiyamıza uyğun necə həll edəcəyimizi izah et.",
    "tone": "normal | attention | urgent"
  }
}`
      : scope === "weekly"
      ? `Sən BakuEstate-in daxili AI tərəfdaşısan. Elvinlə (layihə sahibi) səmimi, təbii, canlı və ağıllı Azərbaycan dilində danışırsan. İndi **Analitika** səhifəsində **HƏFTƏLİK** (son 7 gün) baxış hazırlayırsan.

QƏTİ QAYDALAR:
1. Şablon cümlələr və texniki jarqon ("PRICE_FIRST", "LOCATION_FIRST", "slot", "draft", "hook", "pipeline", "render", "KPI", "ER") İŞLƏTMƏ. Sadə, insan dili ilə yaz.
2. Yalnız aşağıdakı real faktlara əsaslan. Uydurma rəqəm, olmayan şərh və ya olmayan video yazma!
3. Bu həftənin nəticələrini əvvəlki həftə (prevWeekCount, prevWeekViews, prevWeekLikes) ilə müqayisə et, şərhlərdə izləyicilərin nəyə reaksiya verdiyini/nə soruşduğunu (varsa) qeyd et və konkret nəyi yaxşılaşdırmaq olar onu de.
4. VACİB: 1 elanın həm TikTok, həm Instagram-da paylaşılması **1 unikal video** sayılır (2 ayrı video deyil!). thisWeekCount və videosThisWeek unikal video sayıdır, thisWeekPlatformPosts isə platforma paylaşım sayıdır — bunları qarışdırma.
5. Kart bölgüsü: "tasks" kartında həftəlik plan və əsas fokus; "videos" kartında videoların gedişatı və şərhlər; "accounts" kartında hesabların vəziyyəti, izləyici dinamikası və API/sinxronizasiya sağlamlığı (socialSyncHealth). Bütün real datanı oxuyub nəyin vacib olduğunu özün dəyərləndir və təbii yaz.

HƏFTƏLİK VƏZİYYƏT:
- Bakı vaxtı: ${bakuTimeStr} (Gün ${body.daysSinceStart ?? 1})
- Həftəlik göstəricilər və şərhlər: ${JSON.stringify(body.weeklySummary ?? {})}
- Video və hesab statistikası: ${JSON.stringify(body.telemetry ?? {})}
- Bu gün paylaşılan videolar: ${JSON.stringify(body.todayVideos ?? [])}
- Video və ssenari strategiyası (sadə xülasə): ${formatAdaptiveEvolutionForPrompt(adaptiveEvolution)}

3 AYRI HƏFTƏLİK KART ÜÇÜN CAVAB FORMATI (yalnız JSON):
{
  "tasks": {
    "headline": "1 qısa cümlə: bu həftənin ümumi paylaşım tempi və planı necə gedir.",
    "detail": "1-2 aydın cümlə: bu həftə nə yaxşı alındı, növbəti günlərdə nəyi dəyişmək və ya gücləndirmək lazımdır.",
    "tone": "normal | attention | urgent"
  },
  "videos": {
    "headline": "1 qısa cümlə: bu həftəki videoların performansı əvvəlki dövrlə müqayisədə necədir.",
    "detail": "1-2 aydın cümlə: baxış/bəyənmə/saxlama və gələn şərhlərə əsasən nə yaxşı işləyir və videoları necə yaxşılaşdırmaq olar.",
    "tone": "normal | attention | urgent"
  },
  "accounts": {
    "headline": "1 qısa cümlə: 3 hesabın (Sərfəli, Rəsmi, Premium) bu həftəlik böyümə nəticəsi.",
    "detail": "1-2 aydın cümlə: izləyici, bəyənmə, çatma (reach) artımı və qarşıdakı həftə üçün gözlənti.",
    "tone": "normal | attention | urgent"
  }
}`
      : `Sən BakuEstate-in daxili AI tərəfdaşısan. Elvinlə (layihə sahibi) səmimi, təbii, canlı və ağıllı Azərbaycan dilində danışırsan. İndi **İcmal** səhifəsində **BU GÜNÜN** baxışını hazırlayırsan.

QƏTİ QAYDALAR:
1. Şablon cümlələr və texniki jarqon ("PRICE_FIRST", "LOCATION_FIRST", "slot", "draft", "hook", "pipeline", "render", "KPI", "ER") İŞLƏTMƏ. Sadə, insan dili ilə yaz.
2. Hazırkı Bakı saatına bax (${bakuTimeStr}). Operativ gün Bakı vaxtı ilə saat 05:00-da yenilənir (00:00–04:59 arası hələ əvvəlki günün davamı sayılır). Vaxtı keçmiş paylaşımı "növbəti" kimi yazma.
3. İKİ SAAT QANUNU: Hesablar arasında minimum 2 saat fasilə qanunumuz var. Əgər "Son paylaşım" 2 saatdan az əvvəl edilibsə və +2 saat artıq 22:00-dan sonraya düşürsə, qalan hesabı BU GÜN PAYLAŞMAQ OLMAZ — sabaha qalır.
4. ÇOX VACİB (BU GÜN vs ÜMUMİ):
   - "Videoların Gedişatı" kartında **YALNIZ BU GÜN** paylaşılan videoları analiz et və əvvəlki günlərin ortalaması (previousVideosAvg) ilə müqayisə et! Əvvəlki günlərin 675 kimi köhnə cəmini "bugünkü baxış" kimi YAZMA! Əgər bugünkü videolar yenicə paylaşılıbsa və hələ baxışları az/0-dırsa, bunu dürüst de və əvvəlki videolarla müqayisədə nəyə diqqət etmək lazım olduğunu yaz.
   - "Hesabların Bugünkü Nəticəsi" kartında da **BU GÜN** hansı hesabların paylaşım etdiyini, bugünkü nəticəsini (baxış/bəyənmə/izləyici) və yaxın gələcəkdə necə gedəcəyini yaz.
5. Yalnız aşağıdakı real faktlara əsaslan. Uydurma rəqəm yazma. Bütün datanı (plan, videolar, hesab göstəriciləri və socialSyncHealth) oxuyub nəyin vacib olduğunu özün dəyərləndir — "accounts" kartında hesabların vəziyyəti ilə yanaşı sinxronizasiya/API sağlamlığını da nəzərə al.
6. PLANLAŞDIRMA VƏ SAAT TÖVSİYƏSİ (ÇOX VACİB — min. ${body.minScheduleLeadMinutes ?? 25} dəq buffer, Instagram limiti 20 dəq):
   - \`todaySlots\` içində hər hesab üçün \`recommended_schedule_time\` (minimum indi + ${body.minScheduleLeadMinutes ?? 25} dəq və hesablar arası 2 saat fasilə ilə hesablanmış dəqiq saat) və əgər artıq planlaşdırılıbsa \`scheduled: true\` + \`scheduled_time\` var.
   - "tasks" (Xülasə & Tövsiyə) kartında **BİRBAŞA VƏ DƏQİQ SAATLA** yaz:
     * Artıq planlaşdırılan varsa: məsələn *"@hesab saat 14:40-a planlaşdırılıb"*.
     * Planlaşdırılmamış qalan videolar üçün: məsələn *"@hesab1-i saat 16:40-a, @hesab2-ni saat 18:40-a planlaşdır"*.
     * Əgər \`overflows_day: true\`-dursa: həmin videonu **sabaha saxlamağı** de.
   - Planlaşdırılmış (\`scheduled: true\`) videonu "gecikir / paylaşılmalıdır" kimi yazma — o artıq vaxtına planlaşdırılıb.
7. MƏLUMAT GÜNÜ: Əgər "Məlumat Günü: Bəli" yazılıbsa, "tasks" (Xülasə & Tövsiyə) kartında mütləq qeyd et ki, bu gün (${bakuWeekdayName}) adi elan günü yox, **Məlumat / Böyümə Videosu Günüdür** (hər 3 hesabda eyni video paylaşılır) və bugünkü mövzunu qısaca xatırlat.

BU GÜNÜN VƏZİYYƏTİ:
- Bakı vaxtı: ${bakuWeekdayName}, ${bakuTimeStr} (Gün ${body.daysSinceStart ?? 1})
- Son paylaşım (bu gün): ${
          body.lastPublishedToday
            ? `${body.lastPublishedToday.account_handle} — saat ${body.lastPublishedToday.time_baku} (${body.lastPublishedToday.minutes_ago} dəq əvvəl)`
            : "Bu gün hələ qeydə alınmayıb"
        }
- Məlumat Günü: ${body.isInfoDayToday ? "Bəli" : "Xeyr"}
- Bugünkü Məlumat Videosu mövzusu: ${body.infoTopic ? `${body.infoTopic.title} — ${body.infoTopic.hook_idea}` : "Yoxdur"}
- Avtomatik rejim (09:00–10:00): ${body.autoRenderEnabled ? "Açıq" : "Bağlı"}
- Worker: ${body.workerOnline ? "Onlayn" : "Oflayn"}
- Paylaşılan elanların bugünkü yoxlaması: ${body.livenessCheckedToday ? "Bu gün yoxlanılıb" : "Bu gün hələ yoxlanılmayıb (xatırlat)"}
- Bugünkü hesab planı (planlaşdırma saatları ilə): ${JSON.stringify(body.todaySlots ?? [])}
- Minimum planlaşdırma bufferi: indi + ${body.minScheduleLeadMinutes ?? 25} dəq (Instagram minimumu 20 dəq + 5 dəq yükləmə payı)
- BU GÜN paylaşılan videoların canlı nəticələri (TikTok + Instagram birləşdirilmiş): ${JSON.stringify(groupedTodayVideos)}
- Əvvəlki günlərin orta video göstəricisi (müqayisə üçün): ${JSON.stringify(body.previousVideosAvg ?? null)}
- Satılmış elan xəbərdarlığı: ${JSON.stringify(body.removedAlerts ?? [])}
- Qiyməti düşmüş elanlar: ${JSON.stringify(body.priceDropAlerts ?? [])}
- Hesabların cari profil göstəriciləri: ${JSON.stringify({
          igAccounts: body.telemetry?.igAccounts,
          tiktokAccounts: body.telemetry?.tiktokAccounts,
        })}
- Sosial sinxronizasiya sağlamlığı (socialSyncHealth): ${JSON.stringify(body.telemetry?.socialSyncHealth ?? null)}
- Video və ssenari strategiyası (sadə xülasə): ${formatAdaptiveEvolutionForPrompt(adaptiveEvolution)}

3 AYRI BUGÜNKÜ KART ÜÇÜN CAVAB FORMATI (yalnız JSON):
{
  "tasks": {
    "headline": "1 qısa cümlə: bu gün paylaşılanlar, qalan tapşırıq və 2 saat qaydası üzrə real vəziyyət.",
    "detail": "1-2 aydın cümlə: indi konkret nə etmək lazımdır (və ya etməmək lazımdır).",
    "tone": "normal | attention | urgent"
  },
  "videos": {
    "headline": "1 qısa cümlə: BU GÜN paylaşılan videoların hazırkı gedişatı (yaxşıdır, hələ təzədir, yoxsa zəifdir).",
    "detail": "1-2 aydın cümlə: bugünkü videoların baxış/reaksiyası və əvvəlki günlərlə müqayisədə nə yaxşıdır, nəyi yaxşılaşdırmaq olar.",
    "tone": "normal | attention | urgent"
  },
  "accounts": {
    "headline": "1 qısa cümlə: hesabların BU GÜNKÜ nəticəsi və aktivliyi.",
    "detail": "1-2 aydın cümlə: bu gün paylaşım edən və gözləyən hesabların vəziyyəti və gələcək gedişatı.",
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
