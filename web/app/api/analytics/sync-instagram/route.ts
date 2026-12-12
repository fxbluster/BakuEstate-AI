import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export const dynamic = "force-dynamic";

function extractIgShortcode(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/instagram\.com\/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

interface IgSyncCred {
  ig_user_id?: string;
  access_token?: string;
}

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const { agencyId } = auth.operator;
  const supabase = createAdminClient();

  const { data: settings } = await supabase
    .from("agency_settings")
    .select("niche_rules_json")
    .eq("agency_id", agencyId)
    .maybeSingle();

  const rules = (settings?.niche_rules_json || {}) as Record<string, unknown>;
  const igSync = (rules.ig_sync || {}) as Record<string, IgSyncCred>;

  const { data: pubs, error: pubsErr } = await supabase
    .from("publications")
    .select("id, post_url, channel, channel_niche, external_post_id")
    .eq("agency_id", agencyId)
    .eq("status", "PUBLISHED")
    .eq("channel", "INSTAGRAM_REELS");

  if (pubsErr) {
    return NextResponse.json(
      { ok: false, error: pubsErr.message },
      { status: 500 }
    );
  }

  let updatedCount = 0;
  const errors: string[] = [];

  // Cache media list per ig_user_id
  const mediaByNiche = new Map<
    string,
    Array<{
      id: string;
      permalink?: string;
      like_count?: number;
      comments_count?: number;
    }>
  >();

  for (const [niche, cred] of Object.entries(igSync)) {
    if (!cred?.ig_user_id || !cred?.access_token) continue;
    try {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(
          cred.ig_user_id
        )}/media?fields=id,permalink,like_count,comments_count&limit=25&access_token=${encodeURIComponent(
          cred.access_token
        )}`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json?.data)) {
        mediaByNiche.set(niche, json.data);
      } else {
        errors.push(`${niche}: ${json?.error?.message || res.status}`);
      }
    } catch (e) {
      errors.push(`${niche}: ${e instanceof Error ? e.message : "network error"}`);
    }
  }

  for (const pub of pubs || []) {
    const nicheKey = String(pub.channel_niche || "GENERAL").toUpperCase();
    const cred = igSync[nicheKey] || igSync.GENERAL;
    const mediaList =
      mediaByNiche.get(nicheKey) ||
      Array.from(mediaByNiche.values()).flat();
    if (!cred?.access_token || mediaList.length === 0) continue;

    const shortcode = extractIgShortcode(pub.post_url);
    const matched = mediaList.find(
      (m) =>
        (pub.external_post_id && m.id === pub.external_post_id) ||
        (shortcode && m.permalink?.includes(`/${shortcode}`))
    );
    if (!matched) continue;

    let viewsCount = 0;
    let likesCount = Number(matched.like_count || 0);
    let commentsCount = Number(matched.comments_count || 0);
    let sharesCount = 0;

    try {
      const insRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(
          matched.id
        )}/insights?metric=views,likes,comments,shares&access_token=${encodeURIComponent(
          cred.access_token
        )}`,
        { cache: "no-store" }
      );
      const insJson = await insRes.json().catch(() => ({}));
      if (insRes.ok && Array.isArray(insJson?.data)) {
        for (const m of insJson.data as Array<{
          name?: string;
          values?: Array<{ value?: number }>;
        }>) {
          const val = Number(m.values?.[0]?.value ?? 0);
          if (m.name === "views") viewsCount = val;
          if (m.name === "likes") likesCount = val;
          if (m.name === "comments") commentsCount = val;
          if (m.name === "shares") sharesCount = val;
        }
      }
    } catch {
      // Fall back to media like_count/comments_count if insights fails transiently
    }

    const { error: updErr } = await supabase
      .from("publications")
      .update({
        external_post_id: matched.id,
        views_count: viewsCount,
        likes_count: likesCount,
        comments_count: commentsCount,
        shares_count: sharesCount,
        telemetry_status: "ACTIVE",
        last_scraped_at: new Date().toISOString(),
      })
      .eq("id", pub.id)
      .eq("agency_id", agencyId);

    if (!updErr) {
      updatedCount += 1;
    }
  }

  return NextResponse.json({
    ok: true,
    updated_count: updatedCount,
    errors,
  });
}
