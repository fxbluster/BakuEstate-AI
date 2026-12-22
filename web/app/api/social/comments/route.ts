import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { buildSmartCommentReply } from "@/lib/comment-reply";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireOperator(request, ["ADMIN", "SMM", "BROKER"]);
  if (!auth.ok) return auth.response;

  const agencyId = auth.operator.agencyId;
  const supabase = createAdminClient();

  const { data: rows, error } = await supabase
    .from("social_comments")
    .select(
      "id, publication_id, platform_comment_id, author_handle, comment_text, like_count, is_intent_lead, intent_category, suggested_reply, created_at, publications(id, channel, target_account_handle, post_url, listing_id, listings(title, price_azn_normalized, district_normalized, area_sqm))"
    )
    .eq("agency_id", agencyId)
    .order("created_at", { ascending: false })
    .limit(40);

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  const comments = (rows || []).map((r: Record<string, unknown>) => {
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
      areaSqm: (listing?.area_sqm as number | null) ?? null,
    });

    return {
      id: String(r.id),
      publication_id: String(r.publication_id),
      platform_comment_id: String(r.platform_comment_id || ""),
      channel: String(pub?.channel || "INSTAGRAM_REELS"),
      account_handle: String(pub?.target_account_handle || ""),
      post_url: (pub?.post_url as string | null) ?? null,
      author_handle: String(r.author_handle || ""),
      comment_text: String(r.comment_text || ""),
      like_count: Number(r.like_count || 0),
      is_intent_lead: Boolean(r.is_intent_lead || smart.isIntentLead),
      intent_category: String(r.intent_category || smart.intentCategory),
      suggested_reply: String(r.suggested_reply || smart.suggestedReply),
      listing_title: (listing?.title as string | null) ?? null,
      price_azn: (listing?.price_azn_normalized as number | null) ?? null,
      district: (listing?.district_normalized as string | null) ?? null,
      area_sqm: (listing?.area_sqm as number | null) ?? null,
      created_at: String(r.created_at || ""),
    };
  });

  return NextResponse.json({ ok: true, comments });
}
