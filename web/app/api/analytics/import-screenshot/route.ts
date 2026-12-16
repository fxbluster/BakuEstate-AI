import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import {
  scoreCaptionMatch,
  type DraftListingCandidate,
} from "@/lib/auto-match-publication";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODEL = "gemini-3.8-flash";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
]);

interface ExtractedMetrics {
  platform: "TIKTOK" | "INSTAGRAM_REELS" | null;
  title_or_caption: string | null;
  views_count: number | null;
  likes_count: number | null;
  comments_count: number | null;
  shares_count: number | null;
  saves_count: number | null;
  avg_watch_sec: number | null;
  reach_count: number | null;
}

function toFiniteNumberOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "GEMINI_API_KEY konfiqurasiya edilməyib." },
      { status: 500 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Şəkil yükləmə formatı yanlışdır." },
      { status: 400 }
    );
  }

  const file = formData.get("image");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { ok: false, error: "Zəhmət olmasa ekran görüntüsü (şəkil) seçin." },
      { status: 400 }
    );
  }

  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Şəkil ölçüsü 10 MB-dan böyük ola bilməz." },
      { status: 400 }
    );
  }

  const mimeType = (file.type || "image/png").toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return NextResponse.json(
      { ok: false, error: "Yalnız PNG, JPG və ya WEBP şəkillər dəstəklənir." },
      { status: 400 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const base64Data = Buffer.from(arrayBuffer).toString("base64");

  const prompt = `Sən TikTok Studio və ya Instagram Insights ekran görüntüsündən video analitika rəqəmlərini oxuyan köməkçisən.
Şəkildəki videonun başlığını/mətnini və bütün görünən statistikaları dəqiq çıxar.
Qaydalar:
- "Ortalama izlenme süresi" / "Average watch time" (məs. "5.37s") rəqəmini saniyə olaraq "avg_watch_sec" kimi yaz (məs. 5.37).
- TikTok Studio-da yuxarı sağda bayraq/bookmark ikonu altındakı rəqəm (və ya "Saves"/"Kaydedilenler") "saves_count"-dur.
- Görünməyən rəqəmləri uydurma — null yaz.
- Yalnız JSON qaytar:
{
  "platform": "TIKTOK" | "INSTAGRAM_REELS" | null,
  "title_or_caption": "şəkildə görünən video başlığı / mətni və ya null",
  "views_count": number | null,
  "likes_count": number | null,
  "comments_count": number | null,
  "shares_count": number | null,
  "saves_count": number | null,
  "avg_watch_sec": number | null,
  "reach_count": number | null
}`;

  let extracted: ExtractedMetrics;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [
        {
          inlineData: {
            mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType,
            data: base64Data,
          },
        },
        { text: prompt },
      ],
      config: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "low" },
      } as unknown as Record<string, unknown>,
    });

    const raw = (response.text || "").trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw) as Record<
      string,
      unknown
    >;

    const rawPlat = String(parsed.platform || "").toUpperCase();
    extracted = {
      platform:
        rawPlat === "TIKTOK"
          ? "TIKTOK"
          : rawPlat === "INSTAGRAM_REELS" || rawPlat === "INSTAGRAM"
            ? "INSTAGRAM_REELS"
            : null,
      title_or_caption:
        typeof parsed.title_or_caption === "string"
          ? parsed.title_or_caption.trim()
          : null,
      views_count: toFiniteNumberOrNull(parsed.views_count),
      likes_count: toFiniteNumberOrNull(parsed.likes_count),
      comments_count: toFiniteNumberOrNull(parsed.comments_count),
      shares_count: toFiniteNumberOrNull(parsed.shares_count),
      saves_count: toFiniteNumberOrNull(parsed.saves_count),
      avg_watch_sec: toFiniteNumberOrNull(parsed.avg_watch_sec),
      reach_count: toFiniteNumberOrNull(parsed.reach_count),
    };
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? `Şəkil oxunarkən xəta: ${err.message}`
            : "Şəkil AI tərəfindən oxuna bilmədi.",
      },
      { status: 502 }
    );
  }

  const supabase = createAdminClient();
  const { agencyId } = auth.operator;

  let query = supabase
    .from("publications")
    .select(
      "id, listing_id, channel, channel_niche, listings(id, bina_id, title, location, district_normalized, price, price_azn_normalized, area, rooms, canonical_niche)"
    )
    .eq("agency_id", agencyId)
    .eq("status", "PUBLISHED");

  if (extracted.platform) {
    query = query.eq("channel", extracted.platform);
  }

  const { data: pubRows, error: pubErr } = await query;
  if (pubErr) {
    return NextResponse.json(
      { ok: false, error: pubErr.message },
      { status: 500 }
    );
  }

  const rows = pubRows ?? [];
  if (rows.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Uyğun paylaşılmış video tapılmadı." },
      { status: 404 }
    );
  }

  let bestRow = rows.length === 1 ? rows[0] : null;
  let bestScore = 0;

  if (!bestRow && extracted.title_or_caption) {
    for (const r of rows) {
      const l = (Array.isArray(r.listings) ? r.listings[0] : r.listings) as
        | {
            id?: string;
            bina_id?: string | null;
            title?: string | null;
            location?: string | null;
            district_normalized?: string | null;
            price?: number | null;
            price_azn_normalized?: number | null;
            area?: number | null;
            rooms?: number | null;
            canonical_niche?: string | null;
          }
        | null;
      if (!l) continue;
      const cand: DraftListingCandidate = {
        id: String(l.id || r.listing_id),
        bina_id: l.bina_id ? String(l.bina_id) : null,
        title: l.title ?? null,
        location: l.location ?? null,
        district_normalized: l.district_normalized ?? null,
        price: l.price !== null && l.price !== undefined ? Number(l.price) : null,
        price_azn_normalized:
          l.price_azn_normalized !== null && l.price_azn_normalized !== undefined
            ? Number(l.price_azn_normalized)
            : null,
        area: l.area !== null && l.area !== undefined ? Number(l.area) : null,
        rooms: l.rooms !== null && l.rooms !== undefined ? Number(l.rooms) : null,
        canonical_niche: l.canonical_niche ?? r.channel_niche ?? "GENERAL",
        latest_render_id: null,
      };
      const sc = scoreCaptionMatch(extracted.title_or_caption, cand);
      if (sc > bestScore) {
        bestScore = sc;
        bestRow = r;
      }
    }
  }

  if (!bestRow || (rows.length > 1 && bestScore < 2)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Şəkildəki video bazadakı paylaşılan elanlarla dəqiq eşləşdirilə bilmədi.",
        extracted,
      },
      { status: 422 }
    );
  }

  const updatePayload: Record<string, unknown> = {
    telemetry_status: "ACTIVE",
    last_scraped_at: new Date().toISOString(),
  };
  if (extracted.views_count !== null)
    updatePayload.views_count = Math.round(extracted.views_count);
  if (extracted.likes_count !== null)
    updatePayload.likes_count = Math.round(extracted.likes_count);
  if (extracted.comments_count !== null)
    updatePayload.comments_count = Math.round(extracted.comments_count);
  if (extracted.shares_count !== null)
    updatePayload.shares_count = Math.round(extracted.shares_count);
  if (extracted.saves_count !== null)
    updatePayload.saves_count = Math.round(extracted.saves_count);
  if (extracted.reach_count !== null)
    updatePayload.reach_count = Math.round(extracted.reach_count);
  if (extracted.avg_watch_sec !== null)
    updatePayload.avg_watch_sec = Number(extracted.avg_watch_sec.toFixed(2));

  const { error: updErr } = await supabase
    .from("publications")
    .update(updatePayload)
    .eq("id", bestRow.id)
    .eq("agency_id", agencyId);

  if (updErr) {
    return NextResponse.json(
      { ok: false, error: updErr.message },
      { status: 500 }
    );
  }

  const matchedListing = (Array.isArray(bestRow.listings)
    ? bestRow.listings[0]
    : bestRow.listings) as { bina_id?: string | null } | null;

  return NextResponse.json({
    ok: true,
    bina_id: matchedListing?.bina_id ?? null,
    channel: bestRow.channel,
    extracted,
  });
}
