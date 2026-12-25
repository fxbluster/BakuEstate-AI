import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { saveSocialSyncHealth } from "@/lib/social-sync-health";
import {
  shouldTriggerApifyComments,
  syncTikTokCommentsForPublications,
  type TikTokCommentSyncTarget,
} from "@/lib/tiktok-apify-comments";
import {
  loadUnpublishedDraftCandidates,
  tryAutoPublishMatchedVideo,
} from "@/lib/auto-match-publication-server";

import type { TikTokAccountInsightsSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

interface TikTokCred {
  open_id?: string;
  display_name?: string;
  access_token?: string;
  refresh_token?: string;
  expires_at?: string;
  business_id?: string;
  business_access_token?: string;
}

interface TikTokBusinessCred {
  business_id?: string;
  access_token?: string;
}

interface TikTokVideoItem {
  id: string;
  create_time?: number;
  title?: string;
  share_url?: string;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
  saves_count?: number | null;
  reach_count?: number | null;
  avg_watch_sec?: number | null;
}

const BUSINESS_INSIGHT_FIELDS = [
  "item_id",
  "create_time",
  "share_url",
  "video_views",
  "likes",
  "comments",
  "shares",
  "favorites",
  "reach",
  "average_time_watched",
  "full_video_watched_rate",
];

const BUSINESS_BASIC_FIELDS = [
  "item_id",
  "create_time",
  "share_url",
  "video_views",
  "likes",
  "comments",
  "shares",
  "favorites",
  "reach",
];

function mapBusinessVideoRow(v: Record<string, unknown>): TikTokVideoItem | null {
  const id = typeof v.item_id === "string" ? v.item_id : "";
  if (!id) return null;
  const avgWatch =
    typeof v.average_time_watched === "number" && Number.isFinite(v.average_time_watched)
      ? Number(v.average_time_watched.toFixed(2))
      : null;
  return {
    id,
    create_time: typeof v.create_time === "number" ? v.create_time : undefined,
    share_url: typeof v.share_url === "string" ? v.share_url : undefined,
    view_count: typeof v.video_views === "number" ? v.video_views : 0,
    like_count: typeof v.likes === "number" ? v.likes : 0,
    comment_count: typeof v.comments === "number" ? v.comments : 0,
    share_count: typeof v.shares === "number" ? v.shares : 0,
    saves_count: typeof v.favorites === "number" ? v.favorites : null,
    reach_count: typeof v.reach === "number" ? v.reach : null,
    avg_watch_sec: avgWatch,
  };
}

async function fetchTikTokBusinessVideos(
  businessId: string,
  accessToken: string
): Promise<{ videos: TikTokVideoItem[]; error?: string }> {
  for (const fields of [BUSINESS_INSIGHT_FIELDS, BUSINESS_BASIC_FIELDS]) {
    const qs = new URLSearchParams({
      business_id: businessId,
      fields: JSON.stringify(fields),
      max_count: "20",
    });
    const res = await fetch(
      `https://business-api.tiktok.com/open_api/v1.3/business/video/list/?${qs.toString()}`,
      {
        method: "GET",
        headers: { "Access-Token": accessToken },
        cache: "no-store",
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      code?: number;
      message?: string;
      data?: { videos?: Array<Record<string, unknown>> };
    };
    if (res.ok && json?.code === 0 && Array.isArray(json?.data?.videos)) {
      const mapped = json.data.videos
        .map(mapBusinessVideoRow)
        .filter((x): x is TikTokVideoItem => x !== null);
      return { videos: mapped };
    }
    if (fields === BUSINESS_BASIC_FIELDS) {
      return { videos: [], error: json?.message || String(res.status) };
    }
  }
  return { videos: [] };
}

function extractTikTokVideoId(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/video\/(\d+)/i);
  return m ? m[1] : null;
}

async function resolveShortTikTokUrl(url: string): Promise<string | null> {
  if (!/vt\.tiktok\.com|vm\.tiktok\.com/i.test(url)) return null;
  try {
    const res = await fetch(url, { method: "HEAD", redirect: "follow" });
    return extractTikTokVideoId(res.url);
  } catch {
    return null;
  }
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
  const tiktokApp = (rules.tiktok_app || {}) as {
    client_key?: string;
    client_secret?: string;
  };
  const tiktokSync = { ...((rules.tiktok_sync || {}) as Record<string, TikTokCred>) };
  const tiktokBusinessSync = (rules.tiktok_business_sync || {}) as Record<
    string,
    TikTokBusinessCred
  >;

  const tiktokAccountInsights: Record<string, TikTokAccountInsightsSummary> = {
    ...((rules.tiktok_account_insights as Record<string, TikTokAccountInsightsSummary>) || {}),
  };
  let tiktokInsightsDirty = false;

  let rulesDirty = false;
  const videosByNiche = new Map<string, TikTokVideoItem[]>();
  const errors: string[] = [];

  for (const [niche, bCred] of Object.entries(tiktokBusinessSync)) {
    if (!bCred?.access_token || !bCred?.business_id) continue;
    try {
      const bRes = await fetchTikTokBusinessVideos(bCred.business_id, bCred.access_token);
      if (bRes.videos.length > 0) {
        videosByNiche.set(niche, bRes.videos);
      } else if (bRes.error) {
        errors.push(`${niche} (Business API): ${bRes.error}`);
      }
    } catch (e) {
      errors.push(
        `${niche} (Business API): ${e instanceof Error ? e.message : "network error"}`
      );
    }
  }

  for (const [niche, cred] of Object.entries(tiktokSync)) {
    if (!cred?.access_token) continue;
    let activeToken = cred.access_token;

    // Auto-refresh expired or soon-to-expire token
    const expMs = cred.expires_at ? Date.parse(cred.expires_at) : 0;
    if (
      cred.refresh_token &&
      tiktokApp.client_key &&
      tiktokApp.client_secret &&
      (!expMs || expMs - Date.now() < 5 * 60 * 1000)
    ) {
      try {
        const refBody = new URLSearchParams({
          client_key: tiktokApp.client_key,
          client_secret: tiktokApp.client_secret,
          grant_type: "refresh_token",
          refresh_token: cred.refresh_token,
        });
        const refRes = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: refBody.toString(),
          cache: "no-store",
        });
        const refJson = (await refRes.json().catch(() => ({}))) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
        };
        if (refRes.ok && refJson.access_token) {
          activeToken = refJson.access_token;
          tiktokSync[niche] = {
            ...cred,
            access_token: refJson.access_token,
            refresh_token: refJson.refresh_token || cred.refresh_token,
            expires_at: new Date(
              Date.now() + Math.max(60, Number(refJson.expires_in || 86400)) * 1000
            ).toISOString(),
          };
          rulesDirty = true;
        }
      } catch {
        // Continue with existing token
      }
    }

    try {
      const userRes = await fetch(
        "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,follower_count,following_count,likes_count,video_count",
        {
          method: "GET",
          headers: { Authorization: `Bearer ${activeToken}` },
          cache: "no-store",
        }
      );
      if (userRes.ok) {
        const uJson = (await userRes.json().catch(() => ({}))) as {
          data?: {
            user?: {
              display_name?: string;
              follower_count?: number;
              following_count?: number;
              likes_count?: number;
              video_count?: number;
            };
          };
        };
        const u = uJson?.data?.user;
        if (u && typeof u.follower_count === "number") {
          tiktokAccountInsights[niche] = {
            display_name: u.display_name || cred.display_name || null,
            follower_count: u.follower_count,
            following_count: Number(u.following_count || 0),
            likes_count: Number(u.likes_count || 0),
            video_count: Number(u.video_count || 0),
            synced_at: new Date().toISOString(),
          };
          tiktokInsightsDirty = true;
        }
      }
    } catch {
      // user.info.stats may not be authorized yet; continue
    }

    if (cred.business_access_token && (cred.business_id || cred.open_id)) {
      try {
        const bRes = await fetchTikTokBusinessVideos(
          cred.business_id || cred.open_id!,
          cred.business_access_token
        );
        if (bRes.videos.length > 0) {
          videosByNiche.set(niche, bRes.videos);
          continue;
        }
      } catch {
        // Fall back to Display API v2
      }
    }

    try {
      const listRes = await fetch(
        "https://open.tiktokapis.com/v2/video/list/?fields=id,create_time,title,share_url,like_count,comment_count,share_count,view_count",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${activeToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ max_count: 20 }),
          cache: "no-store",
        }
      );
      const listJson = (await listRes.json().catch(() => ({}))) as {
        data?: { videos?: TikTokVideoItem[] };
        error?: { code?: string; message?: string };
      };
      if (listRes.ok && Array.isArray(listJson?.data?.videos)) {
        videosByNiche.set(niche, listJson.data.videos);
      } else {
        errors.push(`${niche}: ${listJson?.error?.message || listRes.status}`);
      }
    } catch (e) {
      errors.push(`${niche}: ${e instanceof Error ? e.message : "network error"}`);
    }
  }

  if (rulesDirty || tiktokInsightsDirty) {
    await supabase
      .from("agency_settings")
      .update({
        niche_rules_json: {
          ...rules,
          ...(rulesDirty ? { tiktok_sync: tiktokSync } : {}),
          ...(tiktokInsightsDirty ? { tiktok_account_insights: tiktokAccountInsights } : {}),
        },
      })
      .eq("agency_id", agencyId);
  }

  const { data: pubs, error: pubsErr } = await supabase
    .from("publications")
    .select("id, post_url, channel_niche, external_post_id, comments_count")
    .eq("agency_id", agencyId)
    .eq("status", "PUBLISHED")
    .eq("channel", "TIKTOK");

  if (pubsErr) {
    return NextResponse.json(
      { ok: false, error: pubsErr.message },
      { status: 500 }
    );
  }

  const forceComments =
    new URL(request.url).searchParams.get("force_comments") === "1";
  const apifyTargets: TikTokCommentSyncTarget[] = [];

  let updatedCount = 0;
  for (const pub of pubs || []) {
    const nicheKey = String(pub.channel_niche || "GENERAL").toUpperCase();
    const videos =
      videosByNiche.get(nicheKey) || Array.from(videosByNiche.values()).flat();
    if (videos.length === 0) continue;

    let vidId = extractTikTokVideoId(pub.post_url);
    if (!vidId && pub.post_url) {
      vidId = await resolveShortTikTokUrl(pub.post_url);
    }

    const matched = videos.find(
      (v) =>
        (pub.external_post_id && v.id === pub.external_post_id) ||
        (vidId && v.id === vidId)
    );
    if (!matched) continue;

    const prevCommentsCount = Number(pub.comments_count || 0);
    const nextCommentsCount = Number(matched.comment_count || 0);

    const updatePayload: Record<string, unknown> = {
      external_post_id: matched.id,
      views_count: Number(matched.view_count || 0),
      likes_count: Number(matched.like_count || 0),
      comments_count: nextCommentsCount,
      shares_count: Number(matched.share_count || 0),
      telemetry_status: "ACTIVE",
      last_scraped_at: new Date().toISOString(),
    };
    if (matched.saves_count !== null && matched.saves_count !== undefined) {
      updatePayload.saves_count = matched.saves_count;
    }
    if (matched.reach_count !== null && matched.reach_count !== undefined) {
      updatePayload.reach_count = matched.reach_count;
    }
    if (matched.avg_watch_sec !== null && matched.avg_watch_sec !== undefined) {
      updatePayload.avg_watch_sec = matched.avg_watch_sec;
    }

    const { error: updErr } = await supabase
      .from("publications")
      .update(updatePayload)
      .eq("id", pub.id)
      .eq("agency_id", agencyId);

    if (!updErr) {
      updatedCount += 1;
      const targetUrl = String(matched.share_url || pub.post_url || "").trim();
      if (
        targetUrl &&
        shouldTriggerApifyComments(
          prevCommentsCount,
          nextCommentsCount,
          forceComments
        )
      ) {
        apifyTargets.push({
          publicationId: pub.id,
          videoUrl: targetUrl,
          expectedCount: nextCommentsCount,
        });
      }
    }
  }

  // Trigger Apify ONLY for videos whose comment_count increased (or force_comments=1)
  let apifyTriggeredCount = 0;
  let tiktokCommentsSynced = 0;
  if (apifyTargets.length > 0 && process.env.APIFY_API_TOKEN) {
    try {
      const apifyRes = await syncTikTokCommentsForPublications({
        supabase: supabase as unknown as Parameters<
          typeof syncTikTokCommentsForPublications
        >[0]["supabase"],
        agencyId,
        targets: apifyTargets,
      });
      apifyTriggeredCount = apifyRes.triggeredCount;
      tiktokCommentsSynced = apifyRes.syncedCount;
      if (apifyRes.errors.length > 0) {
        errors.push(...apifyRes.errors);
      }
    } catch (e) {
      errors.push(`apify: ${e instanceof Error ? e.message : "sync error"}`);
    }
  }

  // Auto-detect newly published (e.g. scheduled) TikTok videos that match DRAFT_READY listings
  let autoPublishedCount = 0;
  try {
    const { candidates, knownExternalIds, knownUrls } =
      await loadUnpublishedDraftCandidates(supabase, agencyId, "TIKTOK");
    if (candidates.length > 0) {
      for (const [niche, videos] of videosByNiche.entries()) {
        for (const v of videos) {
          if (!v.id || !v.create_time) continue;
          const ok = await tryAutoPublishMatchedVideo({
            supabase,
            agencyId,
            channel: "TIKTOK",
            niche,
            externalPostId: v.id,
            postUrl: v.share_url || null,
            caption: v.title,
            publishedAtIso: new Date(Number(v.create_time) * 1000).toISOString(),
            viewsCount: Number(v.view_count || 0),
            likesCount: Number(v.like_count || 0),
            commentsCount: Number(v.comment_count || 0),
            sharesCount: Number(v.share_count || 0),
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

  await saveSocialSyncHealth(supabase, agencyId, "tiktok", {
    errors,
    updatedCount,
  });

  return NextResponse.json({
    ok: true,
    updated_count: updatedCount,
    auto_published_count: autoPublishedCount,
    apify_triggered_count: apifyTriggeredCount,
    tiktok_comments_synced: tiktokCommentsSynced,
    connected_accounts: Object.keys(tiktokSync).length,
    account_insights: tiktokInsightsDirty ? tiktokAccountInsights : undefined,
    errors,
  });
}
