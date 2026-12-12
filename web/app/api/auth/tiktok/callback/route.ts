import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errParam = url.searchParams.get("error");

  if (errParam) {
    return NextResponse.redirect(
      `${url.origin}/settings?tiktok_error=${encodeURIComponent(errParam)}`
    );
  }

  const cookieStore = await cookies();
  const savedState = cookieStore.get("tiktok_oauth_state")?.value;

  if (!code || !state || !savedState || state !== savedState) {
    return NextResponse.redirect(
      `${url.origin}/settings?tiktok_error=invalid_state`
    );
  }

  let parsedState: { agencyId: string; niche: string } | null = null;
  try {
    parsedState = JSON.parse(
      Buffer.from(state, "base64url").toString("utf8")
    ) as { agencyId: string; niche: string };
  } catch {
    return NextResponse.redirect(
      `${url.origin}/settings?tiktok_error=bad_state`
    );
  }

  const supabase = createAdminClient();
  const { data: settings } = await supabase
    .from("agency_settings")
    .select("niche_rules_json")
    .eq("agency_id", parsedState.agencyId)
    .maybeSingle();

  const rules = (settings?.niche_rules_json || {}) as Record<string, unknown>;
  const tiktokApp = (rules.tiktok_app || {}) as {
    client_key?: string;
    client_secret?: string;
    redirect_uri?: string;
  };

  if (!tiktokApp.client_key || !tiktokApp.client_secret) {
    return NextResponse.redirect(
      `${url.origin}/settings?tiktok_error=missing_app_credentials`
    );
  }

  const redirectUri =
    tiktokApp.redirect_uri || `${url.origin}/api/auth/tiktok/callback`;

  const tokenBody = new URLSearchParams({
    client_key: tiktokApp.client_key,
    client_secret: tiktokApp.client_secret,
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });

  const tokenRes = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: tokenBody.toString(),
    cache: "no-store",
  });

  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    open_id?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenJson.access_token) {
    const msg = tokenJson.error_description || tokenJson.error || "token_failed";
    return NextResponse.redirect(
      `${url.origin}/settings?tiktok_error=${encodeURIComponent(msg)}`
    );
  }

  let displayName = parsedState.niche;
  try {
    const userRes = await fetch(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        cache: "no-store",
      }
    );
    const userJson = (await userRes.json().catch(() => ({}))) as {
      data?: { user?: { display_name?: string } };
    };
    if (userJson?.data?.user?.display_name) {
      displayName = userJson.data.user.display_name;
    }
  } catch {
    // Optional display_name lookup
  }

  const existingSync = (rules.tiktok_sync || {}) as Record<string, unknown>;
  const nextRules = {
    ...rules,
    tiktok_sync: {
      ...existingSync,
      [parsedState.niche]: {
        open_id: tokenJson.open_id || "",
        display_name: displayName,
        access_token: tokenJson.access_token,
        refresh_token: tokenJson.refresh_token || "",
        expires_at: new Date(
          Date.now() + Math.max(60, Number(tokenJson.expires_in || 86400)) * 1000
        ).toISOString(),
        connected_at: new Date().toISOString(),
      },
    },
  };

  await supabase
    .from("agency_settings")
    .update({ niche_rules_json: nextRules })
    .eq("agency_id", parsedState.agencyId);

  const res = NextResponse.redirect(
    `${url.origin}/settings?tiktok_connected=${encodeURIComponent(
      parsedState.niche
    )}`
  );
  res.cookies.delete("tiktok_oauth_state");
  return res;
}
