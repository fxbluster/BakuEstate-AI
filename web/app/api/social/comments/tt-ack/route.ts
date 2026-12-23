import { NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { createAdminClient } from "@/lib/supabase/admin";

interface SavedTtThread {
  author: string;
  latest_comment: string;
  context_summary?: string;
  action_hint?: "reply" | "like_only" | "done";
  reply?: string;
}

export async function POST(request: Request) {
  const auth = await requireOperator(request, ["ADMIN", "SMM", "BROKER"]);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => ({}))) as {
    key?: string;
    acked_total?: number;
    own_replies?: number;
    threads?: SavedTtThread[];
  };
  const key = String(body.key || "").trim();
  if (!key) {
    return NextResponse.json(
      { ok: false, error: "key tələb olunur." },
      { status: 400 }
    );
  }
  const ackedTotal = Math.max(0, Math.round(Number(body.acked_total ?? 0) || 0));
  const ownReplies = Math.max(0, Math.round(Number(body.own_replies ?? 0) || 0));
  const incomingThreads = Array.isArray(body.threads)
    ? body.threads
        .filter((t) => t && typeof t.author === "string" && typeof t.latest_comment === "string")
        .slice(0, 30)
        .map((t) => ({
          author: t.author.trim(),
          latest_comment: t.latest_comment.trim(),
          context_summary: typeof t.context_summary === "string" ? t.context_summary.trim() : "",
          action_hint: t.action_hint,
          reply: typeof t.reply === "string" ? t.reply.trim() : "",
        }))
    : undefined;

  const supabase = createAdminClient();
  const { data: row, error: fetchErr } = await supabase
    .from("agency_settings")
    .select("niche_rules_json")
    .eq("agency_id", auth.operator.agencyId)
    .maybeSingle();

  if (fetchErr) {
    return NextResponse.json(
      { ok: false, error: fetchErr.message },
      { status: 500 }
    );
  }

  const rules =
    row?.niche_rules_json && typeof row.niche_rules_json === "object"
      ? (row.niche_rules_json as Record<string, unknown>)
      : {};
  const existingAcks =
    rules.tt_comment_acks && typeof rules.tt_comment_acks === "object" && !Array.isArray(rules.tt_comment_acks)
      ? {
          ...(rules.tt_comment_acks as Record<
            string,
            { acked_total: number; own_replies: number; threads?: SavedTtThread[] }
          >),
        }
      : {};

  const prevEntry = existingAcks[key];
  existingAcks[key] = {
    acked_total: ackedTotal,
    own_replies: ownReplies,
    ...(incomingThreads !== undefined
      ? { threads: incomingThreads }
      : prevEntry?.threads
        ? { threads: prevEntry.threads }
        : {}),
  };

  const { error: updErr } = await supabase
    .from("agency_settings")
    .update({
      niche_rules_json: {
        ...rules,
        tt_comment_acks: existingAcks,
      },
    })
    .eq("agency_id", auth.operator.agencyId);

  if (updErr) {
    return NextResponse.json(
      { ok: false, error: updErr.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, key, ack: existingAcks[key] });
}
