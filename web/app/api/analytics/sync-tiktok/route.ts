import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export const dynamic = "force-dynamic";

interface TikTokCred {
  open_id?: string;
  display_name?: string;
  access_token?: string;
  refresh_token?: string;
  expires_at?: string;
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
  const tiktokApp = (rules.tiktok_app || {}) as {
    client_key?: string;
    client_secret?: string;
  };
  const tiktokSync = { ...((rules.tiktok_sync || {}) as Record<string, TikTokCred>) };

  let rulesDirty = false;
  const videosByNiche = new Map<string, TikTokVideoItem[]>();
  const errors: string[] = [];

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

  if (rulesDirty) {
    await supabase
      .from("agency_settings")
      .update({ niche_rules_json: { ...rules, tiktok_sync: tiktokSync } })
      .eq("agency_id", agencyId);
  }

  const { data: pubs, error: pubsErr } = await supabase
    .from("publications")
    .select("id, post_url, channel_niche, external_post_id")
    .eq("agency_id", agencyId)
    .eq("status", "PUBLISHED")
    .eq("channel", "TIKTOK");

  if (pubsErr) {
    return NextResponse.json(
      { ok: false, error: pubsErr.message },
      { status: 500 }
    );
  }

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

    const { error: updErr } = await supabase
      .from("publications")
      .update({
        external_post_id: matched.id,
        views_count: Number(matched.view_count || 0),
        likes_count: Number(matched.like_count || 0),
        comments_count: Number(matched.comment_count || 0),
        shares_count: Number(matched.share_count || 0),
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
    connected_accounts: Object.keys(tiktokSync).length,
    errors,
  });
}
