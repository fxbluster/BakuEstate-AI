import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export const dynamic = "force-dynamic";

function extractIgShortcode(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/instagram\.com\/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

function isMissingInsightsColumnError(
  err: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!err) return false;
  const msg = (err.message || "").toLowerCase();
  const code = (err.code || "").toUpperCase();
  if (
    msg.includes("saves_count") ||
    msg.includes("avg_watch_sec") ||
    msg.includes("reach_count")
  ) {
    return true;
  }
  if (code === "PGRST204" || code === "42703") {
    return msg.includes("column") || msg.includes("schema cache");
  }
  return false;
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

    let viewsCount: number | null = null;
    let likesCount = Number(matched.like_count || 0);
    let commentsCount = Number(matched.comments_count || 0);
    let sharesCount: number | null = null;
    let savesCount: number | null = null;
    let reachCount: number | null = null;
    let avgWatchSec: number | null = null;

    try {
      const tokenParam = encodeURIComponent(cred.access_token);
      const mediaIdParam = encodeURIComponent(matched.id);
      let insRes = await fetch(
        `https://graph.facebook.com/v21.0/${mediaIdParam}/insights?metric=ig_reels_avg_watch_time,saved,shares,reach,views,likes,comments&access_token=${tokenParam}`,
        { cache: "no-store" }
      );
      let insJson = await insRes.json().catch(() => ({}));

      // Gracefully fall back if extended Reels metrics fail (e.g. 48h latency or permissions)
      if (!insRes.ok || !Array.isArray(insJson?.data)) {
        insRes = await fetch(
          `https://graph.facebook.com/v21.0/${mediaIdParam}/insights?metric=views,likes,comments,shares&access_token=${tokenParam}`,
          { cache: "no-store" }
        );
        insJson = await insRes.json().catch(() => ({}));
      }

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
          if (m.name === "saved") savesCount = val;
          if (m.name === "reach") reachCount = val;
          if (m.name === "ig_reels_avg_watch_time" && val > 0) {
            avgWatchSec = Number((val / 1000).toFixed(2));
          }
        }
      }
    } catch {
      // Fall back to media like_count/comments_count if insights fails transiently
    }

    const updatePayload: Record<string, unknown> = {
      external_post_id: matched.id,
      likes_count: likesCount,
      comments_count: commentsCount,
      telemetry_status: "ACTIVE",
      last_scraped_at: new Date().toISOString(),
    };
    if (viewsCount !== null) updatePayload.views_count = viewsCount;
    if (sharesCount !== null) updatePayload.shares_count = sharesCount;
    if (savesCount !== null) updatePayload.saves_count = savesCount;
    if (reachCount !== null) updatePayload.reach_count = reachCount;
    if (avgWatchSec !== null) {
      updatePayload.avg_watch_sec = avgWatchSec;
    }

    let { error: updErr } = await supabase
      .from("publications")
      .update(updatePayload)
      .eq("id", pub.id)
      .eq("agency_id", agencyId);

    if (updErr && isMissingInsightsColumnError(updErr)) {
      const fallbackPayload: Record<string, unknown> = {
        likes_count: likesCount,
        comments_count: commentsCount,
        telemetry_status: "ACTIVE",
      };
      if (viewsCount !== null) fallbackPayload.views_count = viewsCount;
      if (sharesCount !== null) fallbackPayload.shares_count = sharesCount;

      const retryRes = await supabase
        .from("publications")
        .update(fallbackPayload)
        .eq("id", pub.id)
        .eq("agency_id", agencyId);
      updErr = retryRes.error;
    }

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
