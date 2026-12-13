import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export const dynamic = "force-dynamic";

const VALID_NICHES = new Set(["GENERAL", "AFFORDABLE", "LUXURY"]);

export async function GET(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const rawNiche = (url.searchParams.get("niche") || "GENERAL").toUpperCase();
  const niche = VALID_NICHES.has(rawNiche) ? rawNiche : "GENERAL";

  const supabase = createAdminClient();
  const { data: settings } = await supabase
    .from("agency_settings")
    .select("niche_rules_json")
    .eq("agency_id", auth.operator.agencyId)
    .maybeSingle();

  const rules = (settings?.niche_rules_json || {}) as Record<string, unknown>;
  const tiktokApp = (rules.tiktok_app || {}) as {
    client_key?: string;
    redirect_uri?: string;
  };

  if (!tiktokApp.client_key) {
    return NextResponse.json(
      { ok: false, error: "TikTok client_key tapılmadı." },
      { status: 400 }
    );
  }

  const redirectUri =
    tiktokApp.redirect_uri ||
    `${url.origin}/api/auth/tiktok/callback`;
  const nonce = crypto.randomBytes(16).toString("hex");
  const statePayload = JSON.stringify({
    agencyId: auth.operator.agencyId,
    niche,
    nonce,
  });
  const stateB64 = Buffer.from(statePayload, "utf8").toString("base64url");

  const authUrl = new URL("https://www.tiktok.com/v2/auth/authorize/");
  authUrl.searchParams.set("client_key", tiktokApp.client_key);
  authUrl.searchParams.set("scope", "user.info.basic,user.info.stats,video.list");
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("state", stateB64);

  const res = NextResponse.redirect(authUrl.toString());
  res.cookies.set("tiktok_oauth_state", stateB64, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
  return res;
}
