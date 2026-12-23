import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { saveSocialSyncHealth } from "@/lib/social-sync-health";
import {
  loadUnpublishedDraftCandidates,
  tryAutoPublishMatchedVideo,
} from "@/lib/auto-match-publication-server";
import { buildSmartCommentReply } from "@/lib/comment-reply";

import type { IgAccountInsightsSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

function parseBreakdownResults(json: unknown, limit = 5): Array<{ label: string; value: number }> {
  try {
    const data = (json as { data?: Array<{ total_value?: { breakdowns?: Array<{ results?: Array<{ dimension_values?: string[]; value?: number }> }> } }> })?.data;
    const results = data?.[0]?.total_value?.breakdowns?.[0]?.results;
    if (!Array.isArray(results)) return [];
    return results
      .map((r) => ({
        label: Array.isArray(r.dimension_values) ? r.dimension_values.join(" ") : "Digər",
        value: Number(r.value || 0),
      }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, limit);
  } catch {
    return [];
  }
}

async function fetchIgAccountInsights(
  igUserId: string,
  accessToken: string
): Promise<IgAccountInsightsSummary | null> {
  try {
    const profileRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(
        igUserId
      )}?fields=followers_count,username&access_token=${encodeURIComponent(accessToken)}`,
      { cache: "no-store" }
    );
    if (!profileRes.ok) return null;
    const profileJson = (await profileRes.json().catch(() => ({}))) as {
      followers_count?: number;
      username?: string;
    };
    const followersCount = Number(profileJson.followers_count || 0);
    const nowSec = Math.floor(Date.now() / 1000);
    const weekAgoSec = nowSec - 7 * 86400;

    let follows7d = 0;
    let profileLinksTaps7d = 0;

    try {
      const actRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(
          igUserId
        )}/insights?metric=follows_and_unfollows,profile_links_taps&period=day&metric_type=total_value&since=${weekAgoSec}&until=${nowSec}&access_token=${encodeURIComponent(
          accessToken
        )}`,
        { cache: "no-store" }
      );
      if (actRes.ok) {
        const actJson = (await actRes.json().catch(() => ({}))) as {
          data?: Array<{ name?: string; total_value?: { value?: number } }>;
        };
        for (const item of actJson.data || []) {
          if (item.name === "follows_and_unfollows") {
            follows7d = Number(item.total_value?.value || 0);
          } else if (item.name === "profile_links_taps") {
            profileLinksTaps7d = Number(item.total_value?.value || 0);
          }
        }
      }
    } catch {
      // Optional account activity metric
    }

    const demographicsUnlocked = followersCount >= 100;
    let topCities: Array<{ label: string; value: number }> = [];
    let topAges: Array<{ label: string; value: number }> = [];
    let genderSplit: Array<{ label: string; value: number }> = [];

    if (demographicsUnlocked) {
      const fetchDemo = async (breakdown: "city" | "age" | "gender") => {
        try {
          const r = await fetch(
            `https://graph.facebook.com/v21.0/${encodeURIComponent(
              igUserId
            )}/insights?metric=follower_demographics&period=lifetime&metric_type=total_value&timeframe=last_30_days&breakdown=${breakdown}&access_token=${encodeURIComponent(
              accessToken
            )}`,
            { cache: "no-store" }
          );
          if (!r.ok) return [];
          const j = await r.json().catch(() => ({}));
          return parseBreakdownResults(j, 5);
        } catch {
          return [];
        }
      };
      [topCities, topAges, genderSplit] = await Promise.all([
        fetchDemo("city"),
        fetchDemo("age"),
        fetchDemo("gender"),
      ]);
    }

    return {
      username: profileJson.username ?? null,
      followers_count: followersCount,
      follows_7d: follows7d,
      profile_links_taps_7d: profileLinksTaps7d,
      demographics_unlocked: demographicsUnlocked,
      top_cities: topCities,
      top_ages: topAges,
      gender_split: genderSplit,
      synced_at: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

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
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("Authorization") || "";
  const isCronAuthorized =
    Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;

  const supabase = createAdminClient();
  let agencyId = "";

  if (isCronAuthorized) {
    const reqUrl = new URL(request.url);
    agencyId = reqUrl.searchParams.get("agency_id")?.trim() || "";
    if (!agencyId) {
      const { data: firstAgency } = await supabase
        .from("agency_settings")
        .select("agency_id")
        .limit(1)
        .maybeSingle();
      agencyId = String(firstAgency?.agency_id || "").trim();
    }
    if (!agencyId) {
      return NextResponse.json(
        { ok: false, error: "Agency tapılmadı." },
        { status: 404 }
      );
    }
  } else {
    const auth = await requireOperator(request);
    if (!auth.ok) return auth.response;
    agencyId = auth.operator.agencyId;
  }

  const { data: settings } = await supabase
    .from("agency_settings")
    .select("niche_rules_json")
    .eq("agency_id", agencyId)
    .maybeSingle();

  const rules = (settings?.niche_rules_json || {}) as Record<string, unknown>;
  const igSync = (rules.ig_sync || {}) as Record<string, IgSyncCred>;

  const { data: pubs, error: pubsErr } = await supabase
    .from("publications")
    .select(
      "id, post_url, channel, channel_niche, external_post_id, target_account_handle, listings(title, price_azn_normalized, district_normalized, area)"
    )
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
  let commentsSyncedCount = 0;
  const errors: string[] = [];

  // Cache media list per ig_user_id
  const mediaByNiche = new Map<
    string,
    Array<{
      id: string;
      permalink?: string;
      caption?: string;
      timestamp?: string;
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
        )}/media?fields=id,permalink,caption,timestamp,like_count,comments_count&limit=25&access_token=${encodeURIComponent(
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

    // Fetch actual Instagram comment texts, exclude our own accounts, & count only external comments
    if (commentsCount > 0 && cred?.access_token) {
      try {
        const tokenParam = encodeURIComponent(cred.access_token);
        const mediaIdParam = encodeURIComponent(matched.id);
        const commRes = await fetch(
          `https://graph.facebook.com/v21.0/${mediaIdParam}/comments?fields=id,username,text,timestamp,like_count&limit=50&access_token=${tokenParam}`,
          { cache: "no-store" }
        );
        const commJson = await commRes.json().catch(() => ({}));
        if (commRes.ok && Array.isArray(commJson?.data)) {
          const ownHandle = String(
            (pub as { target_account_handle?: string | null }).target_account_handle || ""
          )
            .replace(/^@/, "")
            .toLowerCase();
          const ownHandles = new Set([
            "baku.serfeli.evler",
            "bakuestate.official",
            "bakuestate.premium",
            ...(ownHandle ? [ownHandle] : []),
          ]);
          const listingRaw = (pub as { listings?: unknown }).listings as
            | Record<string, unknown>
            | Array<Record<string, unknown>>
            | null
            | undefined;
          const listing = Array.isArray(listingRaw) ? listingRaw[0] : listingRaw;

          let externalCommentCount = 0;
          for (const c of commJson.data as Array<{
            id?: string;
            username?: string;
            text?: string;
            like_count?: number;
          }>) {
            const cid = String(c.id || "").trim();
            const cText = String(c.text || "").trim();
            const cUser = String(c.username || "").trim().replace(/^@/, "");
            if (!cid || !cText || !cUser) continue;
            if (ownHandles.has(cUser.toLowerCase())) continue;
            externalCommentCount += 1;

            const smart = buildSmartCommentReply({
              commentText: cText,
              listingTitle: (listing?.title as string | null) ?? null,
              priceAzn: (listing?.price_azn_normalized as number | null) ?? null,
              district: (listing?.district_normalized as string | null) ?? null,
              areaSqm: (listing?.area as number | null) ?? null,
            });

            const { error: rpcErr } = await supabase.rpc(
              "upsert_social_comment_returning_is_new",
              {
                p_agency_id: agencyId,
                p_publication_id: pub.id,
                p_platform_comment_id: cid,
                p_author_handle: cUser,
                p_comment_text: cText,
                p_like_count: Number(c.like_count ?? 0) || 0,
                p_is_intent_lead: smart.isIntentLead,
                p_intent_category: smart.intentCategory,
                p_intent_confidence: 0.85,
                p_suggested_reply: smart.suggestedReply,
                p_buyer_lead_id: null,
              }
            );
            if (!rpcErr) commentsSyncedCount += 1;
          }

          // Store only non-owner top-level comment count so our own replies don't trigger alerts
          if (externalCommentCount !== commentsCount) {
            await supabase
              .from("publications")
              .update({ comments_count: externalCommentCount })
              .eq("id", pub.id)
              .eq("agency_id", agencyId);
          }
        }
      } catch {
        // Non-fatal: keep metrics sync healthy even if comments endpoint is unavailable
      }
    }
  }

  // Auto-detect newly published (e.g. scheduled) IG Reels that match DRAFT_READY listings
  let autoPublishedCount = 0;
  try {
    const { candidates, knownExternalIds, knownUrls } =
      await loadUnpublishedDraftCandidates(supabase, agencyId, "INSTAGRAM_REELS");
    if (candidates.length > 0) {
      for (const [niche, mediaList] of mediaByNiche.entries()) {
        for (const m of mediaList) {
          if (!m.id || !m.timestamp) continue;
          const ok = await tryAutoPublishMatchedVideo({
            supabase,
            agencyId,
            channel: "INSTAGRAM_REELS",
            niche,
            externalPostId: m.id,
            postUrl: m.permalink || null,
            caption: m.caption,
            publishedAtIso: new Date(m.timestamp).toISOString(),
            viewsCount: 0,
            likesCount: Number(m.like_count || 0),
            commentsCount: Number(m.comments_count || 0),
            sharesCount: 0,
            candidates,
            knownExternalIds,
            knownUrls,
          });
          if (ok) autoPublishedCount += 1;
        }
      }
    }
  } catch {
    // Non-fatal
  }

  const accountInsights: Record<string, IgAccountInsightsSummary> = {
    ...((rules.ig_account_insights as Record<string, IgAccountInsightsSummary>) || {}),
  };
  let accountInsightsUpdated = false;
  for (const [niche, cred] of Object.entries(igSync)) {
    if (!cred?.ig_user_id || !cred?.access_token) continue;
    const summary = await fetchIgAccountInsights(cred.ig_user_id, cred.access_token);
    if (summary) {
      accountInsights[niche] = summary;
      accountInsightsUpdated = true;
    }
  }

  await saveSocialSyncHealth(
    supabase,
    agencyId,
    "instagram",
    { errors, updatedCount },
    accountInsightsUpdated ? { ig_account_insights: accountInsights } : undefined
  );

  return NextResponse.json({
    ok: true,
    updated_count: updatedCount,
    comments_synced: commentsSyncedCount,
    auto_published_count: autoPublishedCount,
    account_insights: accountInsightsUpdated ? accountInsights : undefined,
    errors,
  });
}
