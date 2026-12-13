// =============================================================================
// BakuEstate-AI: 24/7 Cloud Social Metrics Sync (Supabase Edge Function)
// File: supabase/functions/social-sync/index.ts
//
// Scheduled every 30 minutes via pg_cron (`baku_estate_social_sync`):
//   - Runs 24/7 in Supabase cloud without requiring a local PC worker
//   - Syncs Instagram Reels v21.0 media insights (views, reach, saved, shares,
//     avg_watch_sec) + IG account insights (followers, follows_7d, link taps, 100+ demographics)
//   - Syncs TikTok Display API v2 (with token auto-refresh) & Business API v1.3
// =============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const GRAPH_API_BASE = "https://graph.facebook.com/v21.0";
const TIKTOK_API_BASE = "https://open.tiktokapis.com/v2";
const TIKTOK_BUSINESS_BASE = "https://business-api.tiktok.com/open_api/v1.3";

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function extractIgShortcode(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/instagram\.com\/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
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

function parseBreakdownResults(json: unknown, limit = 5): Array<{ label: string; value: number }> {
  try {
    const data = (
      json as {
        data?: Array<{
          total_value?: {
            breakdowns?: Array<{ results?: Array<{ dimension_values?: string[]; value?: number }> }>;
          };
        }>;
      }
    )?.data;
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

async function fetchIgAccountInsights(igUserId: string, accessToken: string) {
  try {
    const profileRes = await fetch(
      `${GRAPH_API_BASE}/${encodeURIComponent(
        igUserId
      )}?fields=followers_count,username&access_token=${encodeURIComponent(accessToken)}`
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
        `${GRAPH_API_BASE}/${encodeURIComponent(
          igUserId
        )}/insights?metric=follows_and_unfollows,profile_links_taps&period=day&metric_type=total_value&since=${weekAgoSec}&until=${nowSec}&access_token=${encodeURIComponent(
          accessToken
        )}`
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
            `${GRAPH_API_BASE}/${encodeURIComponent(
              igUserId
            )}/insights?metric=follower_demographics&period=lifetime&metric_type=total_value&timeframe=last_30_days&breakdown=${breakdown}&access_token=${encodeURIComponent(
              accessToken
            )}`
          );
          if (!r.ok) return [];
          return parseBreakdownResults(await r.json().catch(() => ({})), 5);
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

Deno.serve(async (req: Request) => {
  const expectedCronSecret = (Deno.env.get("CRON_SECRET") ?? "").trim();
  if (!expectedCronSecret) {
    return new Response(JSON.stringify({ error: "Server misconfiguration: CRON_SECRET not set" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
  const provided = (req.headers.get("x-cron-secret") ?? "").trim();
  if (!provided || !timingSafeEqual(expectedCronSecret, provided)) {
    return new Response(JSON.stringify({ error: "Forbidden: invalid cron secret" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").trim();
  const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Missing Supabase env vars" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: settingsRows, error: settingsErr } = await supabase
    .from("agency_settings")
    .select("agency_id, niche_rules_json");

  if (settingsErr) {
    return new Response(JSON.stringify({ ok: false, error: settingsErr.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  let totalIgUpdated = 0;
  let totalTtUpdated = 0;

  for (const row of settingsRows ?? []) {
    const agencyId = String(row.agency_id ?? "").trim();
    if (!agencyId) continue;

    let rules = ((row.niche_rules_json as Record<string, unknown>) || {}) as Record<string, unknown>;
    const igSync = (rules.ig_sync || {}) as Record<
      string,
      { ig_user_id?: string; access_token?: string }
    >;
    const tiktokApp = (rules.tiktok_app || {}) as {
      client_key?: string;
      client_secret?: string;
    };
    const tiktokSync = {
      ...((rules.tiktok_sync || {}) as Record<
        string,
        {
          open_id?: string;
          access_token?: string;
          refresh_token?: string;
          expires_at?: string;
          business_id?: string;
          business_access_token?: string;
        }
      >),
    };
    const tiktokBusinessSync = (rules.tiktok_business_sync || {}) as Record<
      string,
      { business_id?: string; access_token?: string }
    >;

    const { data: pubs } = await supabase
      .from("publications")
      .select("id, post_url, channel, channel_niche, external_post_id")
      .eq("agency_id", agencyId)
      .eq("status", "PUBLISHED");

    const nowIso = new Date().toISOString();

    // 1. Instagram Reels + Account Insights
    if (Object.keys(igSync).length > 0) {
      const mediaByNiche = new Map<
        string,
        Array<{ id: string; permalink?: string; like_count?: number; comments_count?: number }>
      >();

      for (const [niche, cred] of Object.entries(igSync)) {
        if (!cred?.ig_user_id || !cred?.access_token) continue;
        try {
          const mr = await fetch(
            `${GRAPH_API_BASE}/${encodeURIComponent(
              cred.ig_user_id
            )}/media?fields=id,permalink,like_count,comments_count&limit=25&access_token=${encodeURIComponent(
              cred.access_token
            )}`
          );
          const mj = (await mr.json().catch(() => ({}))) as {
            data?: Array<{ id: string; permalink?: string; like_count?: number; comments_count?: number }>;
          };
          if (mr.ok && Array.isArray(mj.data)) {
            mediaByNiche.set(niche, mj.data);
          }
        } catch {
          // continue
        }
      }

      for (const pub of pubs ?? []) {
        if (pub.channel !== "INSTAGRAM_REELS") continue;
        const nicheKey = String(pub.channel_niche || "GENERAL").toUpperCase();
        const cred = igSync[nicheKey] || igSync.GENERAL;
        const list = mediaByNiche.get(nicheKey) || Array.from(mediaByNiche.values()).flat();
        if (!cred?.access_token || list.length === 0) continue;

        const shortcode = extractIgShortcode(pub.post_url);
        const matched = list.find(
          (m) =>
            (pub.external_post_id && m.id === pub.external_post_id) ||
            (shortcode && m.permalink?.includes(`/${shortcode}`))
        );
        if (!matched) continue;

        let viewsCount: number | null = null;
        let sharesCount: number | null = null;
        let savesCount: number | null = null;
        let reachCount: number | null = null;
        let avgWatchSec: number | null = null;
        let likesCount = Number(matched.like_count || 0);
        let commentsCount = Number(matched.comments_count || 0);

        for (const metricList of [
          "ig_reels_avg_watch_time,saved,shares,reach,views,likes,comments",
          "views,likes,comments,shares",
        ]) {
          try {
            const insRes = await fetch(
              `${GRAPH_API_BASE}/${encodeURIComponent(
                matched.id
              )}/insights?metric=${metricList}&access_token=${encodeURIComponent(cred.access_token)}`
            );
            const insJson = (await insRes.json().catch(() => ({}))) as {
              data?: Array<{ name: string; values?: Array<{ value?: number }> }>;
            };
            if (insRes.ok && Array.isArray(insJson.data)) {
              for (const item of insJson.data) {
                const rawVal = item?.values?.[0]?.value;
                if (rawVal === undefined || rawVal === null) continue;
                const val = Number(rawVal);
                if (item.name === "views") viewsCount = val;
                else if (item.name === "shares") sharesCount = val;
                else if (item.name === "saved") savesCount = val;
                else if (item.name === "reach") reachCount = val;
                else if (item.name === "likes" && val > likesCount) likesCount = val;
                else if (item.name === "comments" && val > commentsCount) commentsCount = val;
                else if (item.name === "ig_reels_avg_watch_time" && val > 0) {
                  avgWatchSec = Number((val / 1000).toFixed(2));
                }
              }
              break;
            }
          } catch {
            // try fallback
          }
        }

        const updatePayload: Record<string, unknown> = {
          external_post_id: matched.id,
          likes_count: likesCount,
          comments_count: commentsCount,
          telemetry_status: "ACTIVE",
          last_scraped_at: nowIso,
        };
        if (viewsCount !== null) updatePayload.views_count = viewsCount;
        if (sharesCount !== null) updatePayload.shares_count = sharesCount;
        if (savesCount !== null) updatePayload.saves_count = savesCount;
        if (reachCount !== null) updatePayload.reach_count = reachCount;
        if (avgWatchSec !== null) updatePayload.avg_watch_sec = avgWatchSec;

        const { error: updErr } = await supabase
          .from("publications")
          .update(updatePayload)
          .eq("id", pub.id)
          .eq("agency_id", agencyId);
        if (!updErr) totalIgUpdated += 1;
      }

      const accountInsights = {
        ...((rules.ig_account_insights as Record<string, unknown>) || {}),
      };
      let insightsDirty = false;
      for (const [niche, cred] of Object.entries(igSync)) {
        if (!cred?.ig_user_id || !cred?.access_token) continue;
        const summary = await fetchIgAccountInsights(cred.ig_user_id, cred.access_token);
        if (summary) {
          accountInsights[niche] = summary;
          insightsDirty = true;
        }
      }
      if (insightsDirty) {
        rules = { ...rules, ig_account_insights: accountInsights };
        await supabase
          .from("agency_settings")
          .update({ niche_rules_json: rules })
          .eq("agency_id", agencyId);
      }
    }

    // 2. TikTok (Business API v1.3 or Display API v2)
    if (Object.keys(tiktokBusinessSync).length > 0 || Object.keys(tiktokSync).length > 0) {
      let rulesDirty = false;
      let tiktokInsightsDirty = false;
      const tiktokAccountInsights = {
        ...((rules.tiktok_account_insights as Record<string, unknown>) || {}),
      };
      const videosByNiche = new Map<
        string,
        Array<{
          id: string;
          view_count?: number;
          like_count?: number;
          comment_count?: number;
          share_count?: number;
          saves_count?: number | null;
          reach_count?: number | null;
          avg_watch_sec?: number | null;
        }>
      >();

      for (const [niche, bCred] of Object.entries(tiktokBusinessSync)) {
        if (!bCred?.access_token || !bCred?.business_id) continue;
        for (const fields of [
          ["item_id", "video_views", "likes", "comments", "shares", "favorites", "reach", "average_time_watched"],
          ["item_id", "video_views", "likes", "comments", "shares", "favorites", "reach"],
        ]) {
          try {
            const qs = new URLSearchParams({
              business_id: bCred.business_id,
              fields: JSON.stringify(fields),
              max_count: "20",
            });
            const br = await fetch(`${TIKTOK_BUSINESS_BASE}/business/video/list/?${qs.toString()}`, {
              headers: { "Access-Token": bCred.access_token },
            });
            const bj = (await br.json().catch(() => ({}))) as {
              code?: number;
              data?: { videos?: Array<Record<string, unknown>> };
            };
            if (br.ok && bj.code === 0 && Array.isArray(bj.data?.videos)) {
              videosByNiche.set(
                niche,
                bj.data.videos
                  .filter((v) => typeof v.item_id === "string")
                  .map((v) => ({
                    id: v.item_id as string,
                    view_count: Number(v.video_views || 0),
                    like_count: Number(v.likes || 0),
                    comment_count: Number(v.comments || 0),
                    share_count: Number(v.shares || 0),
                    saves_count: typeof v.favorites === "number" ? v.favorites : null,
                    reach_count: typeof v.reach === "number" ? v.reach : null,
                    avg_watch_sec:
                      typeof v.average_time_watched === "number"
                        ? Number(v.average_time_watched.toFixed(2))
                        : null,
                  }))
              );
              break;
            }
          } catch {
            // continue
          }
        }
      }

      for (const [niche, cred] of Object.entries(tiktokSync)) {
        if (videosByNiche.has(niche) || !cred?.access_token) continue;
        let activeToken = cred.access_token;
        const expMs = cred.expires_at ? Date.parse(cred.expires_at) : 0;
        if (
          cred.refresh_token &&
          tiktokApp.client_key &&
          tiktokApp.client_secret &&
          (!expMs || expMs - Date.now() < 5 * 60 * 1000)
        ) {
          try {
            const refRes = await fetch(`${TIKTOK_API_BASE}/oauth/token/`, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({
                client_key: tiktokApp.client_key,
                client_secret: tiktokApp.client_secret,
                grant_type: "refresh_token",
                refresh_token: cred.refresh_token,
              }).toString(),
            });
            const rj = (await refRes.json().catch(() => ({}))) as {
              access_token?: string;
              refresh_token?: string;
              expires_in?: number;
            };
            if (refRes.ok && rj.access_token) {
              activeToken = rj.access_token;
              tiktokSync[niche] = {
                ...cred,
                access_token: rj.access_token,
                refresh_token: rj.refresh_token || cred.refresh_token,
                expires_at: new Date(
                  Date.now() + Math.max(60, Number(rj.expires_in || 86400)) * 1000
                ).toISOString(),
              };
              rulesDirty = true;
            }
          } catch {
            // continue with existing token
          }
        }

        try {
          const ur = await fetch(
            `${TIKTOK_API_BASE}/user/info/?fields=open_id,display_name,follower_count,following_count,likes_count,video_count`,
            {
              method: "GET",
              headers: { Authorization: `Bearer ${activeToken}` },
            }
          );
          if (ur.ok) {
            const uj = (await ur.json().catch(() => ({}))) as {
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
            const u = uj.data?.user;
            if (u && typeof u.follower_count === "number") {
              tiktokAccountInsights[niche] = {
                display_name: u.display_name || null,
                follower_count: u.follower_count,
                following_count: Number(u.following_count || 0),
                likes_count: Number(u.likes_count || 0),
                video_count: Number(u.video_count || 0),
                synced_at: nowIso,
              };
              tiktokInsightsDirty = true;
            }
          }
        } catch {
          // continue
        }

        try {
          const vr = await fetch(
            `${TIKTOK_API_BASE}/video/list/?fields=id,create_time,title,share_url,like_count,comment_count,share_count,view_count`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${activeToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ max_count: 20 }),
            }
          );
          const vj = (await vr.json().catch(() => ({}))) as {
            data?: {
              videos?: Array<{
                id: string;
                view_count?: number;
                like_count?: number;
                comment_count?: number;
                share_count?: number;
              }>;
            };
          };
          if (vr.ok && Array.isArray(vj.data?.videos)) {
            videosByNiche.set(niche, vj.data.videos);
          }
        } catch {
          // continue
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

      const allTtVideos = Array.from(videosByNiche.values()).flat();
      for (const pub of pubs ?? []) {
        if (pub.channel !== "TIKTOK") continue;
        const nicheKey = String(pub.channel_niche || "GENERAL").toUpperCase();
        const pool = videosByNiche.get(nicheKey) || allTtVideos;
        if (pool.length === 0) continue;

        let vidId = extractTikTokVideoId(pub.post_url);
        if (!vidId && pub.post_url) vidId = await resolveShortTikTokUrl(pub.post_url);
        const matched = pool.find(
          (v) =>
            (pub.external_post_id && v.id === pub.external_post_id) ||
            (vidId && v.id === vidId)
        );
        if (!matched) continue;

        const ttPayload: Record<string, unknown> = {
          external_post_id: matched.id,
          views_count: Number(matched.view_count || 0),
          likes_count: Number(matched.like_count || 0),
          comments_count: Number(matched.comment_count || 0),
          shares_count: Number(matched.share_count || 0),
          telemetry_status: "ACTIVE",
          last_scraped_at: nowIso,
        };
        if (matched.saves_count !== null && matched.saves_count !== undefined) {
          ttPayload.saves_count = matched.saves_count;
        }
        if (matched.reach_count !== null && matched.reach_count !== undefined) {
          ttPayload.reach_count = matched.reach_count;
        }
        if (matched.avg_watch_sec !== null && matched.avg_watch_sec !== undefined) {
          ttPayload.avg_watch_sec = matched.avg_watch_sec;
        }

        const { error: updErr } = await supabase
          .from("publications")
          .update(ttPayload)
          .eq("id", pub.id)
          .eq("agency_id", agencyId);
        if (!updErr) totalTtUpdated += 1;
      }
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      ig_updated: totalIgUpdated,
      tiktok_updated: totalTtUpdated,
      synced_at: new Date().toISOString(),
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
});
