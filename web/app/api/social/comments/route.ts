import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { buildSmartCommentReply } from "@/lib/comment-reply";
import { isLocalDemoMode } from "@/lib/local-demo-data";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (isLocalDemoMode()) {
    return NextResponse.json({
      ok: true,
      comments: [
        {
          id: "demo-c-1",
          author_handle: "@kamran_m",
          comment_text: "Ağ Şəhər mənzilinin ilkin ödənişi və kvadratı nə qədərdir?",
          like_count: 4,
          is_intent_lead: true,
          intent_category: "PRICE_INQUIRY",
          suggested_reply: "Salam! 185 m², 4 otaqdır. Ətraflı şərtlər üçün DM yazdıq.",
          replied_at: null,
          created_at: new Date().toISOString(),
        },
        {
          id: "demo-c-2",
          author_handle: "@leyla.design",
          comment_text: "Port Baku penthausuna sabah 15:00-da baxış təşkil etmək olar?",
          like_count: 2,
          is_intent_lead: true,
          intent_category: "VIEWING_REQUEST",
          suggested_reply: "Əlbəttə, sabah 15:00 üçün qeydə aldıq.",
          replied_at: null,
          created_at: new Date().toISOString(),
        },
      ],
    });
  }
  const auth = await requireOperator(request, ["ADMIN", "SMM", "BROKER"]);
  if (!auth.ok) return auth.response;

  const agencyId = auth.operator.agencyId;
  const supabase = createAdminClient();
  const includeReplied =
    new URL(request.url).searchParams.get("include_replied") === "1";

  let query = supabase
    .from("social_comments")
    .select(
      "id, publication_id, platform_comment_id, author_handle, comment_text, like_count, is_intent_lead, intent_category, suggested_reply, replied_at, created_at, publications(id, channel, target_account_handle, post_url, published_at, listing_id, listings(title, price_azn_normalized, district_normalized, area))"
    )
    .eq("agency_id", agencyId)
    .order("created_at", { ascending: false })
    .limit(40);

  if (!includeReplied) {
    query = query.is("replied_at", null);
  }

  const { data: rows, error } = await query;

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  const ownHandles = new Set([
    "baku.serfeli.evler",
    "bakuestate.official",
    "bakuestate.premium",
    "baku.estate.vip",
  ]);

  const comments = (rows || [])
    .filter((r: Record<string, unknown>) => {
      const author = String(r.author_handle || "").replace(/^@/, "").toLowerCase();
      return !ownHandles.has(author);
    })
    .map((r: Record<string, unknown>) => {
    const pubRaw = r.publications as
      | Record<string, unknown>
      | Array<Record<string, unknown>>
      | null
      | undefined;
    const pub = Array.isArray(pubRaw) ? pubRaw[0] : pubRaw;
    const listingRaw = pub?.listings as
      | Record<string, unknown>
      | Array<Record<string, unknown>>
      | null
      | undefined;
    const listing = Array.isArray(listingRaw) ? listingRaw[0] : listingRaw;

    const smart = buildSmartCommentReply({
      commentText: String(r.comment_text || ""),
      listingTitle: (listing?.title as string | null) ?? null,
      priceAzn: (listing?.price_azn_normalized as number | null) ?? null,
      district: (listing?.district_normalized as string | null) ?? null,
      areaSqm: (listing?.area as number | null) ?? null,
    });

    return {
      id: String(r.id),
      publication_id: String(r.publication_id),
      platform_comment_id: String(r.platform_comment_id || ""),
      channel: String(pub?.channel || "INSTAGRAM_REELS"),
      account_handle: String(pub?.target_account_handle || ""),
      post_url: (pub?.post_url as string | null) ?? null,
      published_at: (pub?.published_at as string | null) ?? null,
      author_handle: String(r.author_handle || ""),
      comment_text: String(r.comment_text || ""),
      like_count: Number(r.like_count || 0),
      is_intent_lead: Boolean(r.is_intent_lead || smart.isIntentLead),
      intent_category: String(r.intent_category || smart.intentCategory),
      suggested_reply: String(r.suggested_reply || smart.suggestedReply),
      replied_at: (r.replied_at as string | null) ?? null,
      listing_title: (listing?.title as string | null) ?? null,
      price_azn: (listing?.price_azn_normalized as number | null) ?? null,
      district: (listing?.district_normalized as string | null) ?? null,
      area_sqm: (listing?.area as number | null) ?? null,
      created_at: String(r.created_at || ""),
    };
  });

  return NextResponse.json({ ok: true, comments });
}

export async function PATCH(request: Request) {
  const auth = await requireOperator(request, ["ADMIN", "SMM", "BROKER"]);
  if (!auth.ok) return auth.response;

  const agencyId = auth.operator.agencyId;
  const body = (await request.json().catch(() => ({}))) as {
    id?: string;
    ids?: string[];
    replied?: boolean;
  };
  const targetIds = Array.isArray(body.ids)
    ? body.ids.map((x) => String(x || "").trim()).filter(Boolean)
    : body.id
      ? [String(body.id).trim()].filter(Boolean)
      : [];
  if (targetIds.length === 0) {
    return NextResponse.json(
      { ok: false, error: "comment id or ids is required" },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();
  const nextRepliedAt = body.replied === false ? null : new Date().toISOString();

  const { error } = await supabase
    .from("social_comments")
    .update({ replied_at: nextRepliedAt })
    .in("id", targetIds)
    .eq("agency_id", agencyId);

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, ids: targetIds, replied_at: nextRepliedAt });
}
