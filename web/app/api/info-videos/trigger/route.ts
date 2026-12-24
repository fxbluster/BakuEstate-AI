import { NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { getOperationalBakuDateParts } from "@/lib/growth-roadmap";
import { selectFreshInfoTopics } from "@/lib/info-topics";
import { ACTIVE_CHANNEL_NICHES } from "@/lib/niche-router";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  ActiveChannelNiche,
  InfoExpectedVariantSpec,
  InfoVideoJobRow,
} from "@/lib/types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => ({}))) as {
    target_date_baku?: string;
    requested_niches?: string[];
  };

  const todayBaku = getOperationalBakuDateParts(new Date()).date_baku;
  const targetDateBaku = body.target_date_baku
    ? String(body.target_date_baku).trim()
    : todayBaku;

  if (!DATE_RE.test(targetDateBaku)) {
    return NextResponse.json(
      { ok: false, error: "target_date_baku formatı YYYY-MM-DD olmalıdır." },
      { status: 400 }
    );
  }

  const validNiches: ActiveChannelNiche[] = Array.isArray(body.requested_niches)
    ? Array.from(
        new Set(
          body.requested_niches
            .map((n) => String(n).trim().toUpperCase())
            .filter((n): n is ActiveChannelNiche =>
              (ACTIVE_CHANNEL_NICHES as readonly string[]).includes(n)
            )
        )
      )
    : [...ACTIVE_CHANNEL_NICHES];

  if (validNiches.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Ən azı bir düzgün hesab nişi seçilməlidir." },
      { status: 400 }
    );
  }

  const agencyId = auth.operator.agencyId;
  const idempotencyKey = `info_batch_${targetDateBaku}`;
  const supabase = createAdminClient();

  const { data: existing, error: existingErr } = await supabase
    .from("info_video_jobs")
    .select("*")
    .eq("agency_id", agencyId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (existingErr) {
    return NextResponse.json(
      { ok: false, error: existingErr.message },
      { status: 500 }
    );
  }

  if (existing) {
    const row = existing as InfoVideoJobRow;
    if (row.status === "FAILED") {
      const { data: requeued, error: requeueErr } = await supabase
        .from("info_video_jobs")
        .update({
          status: "PENDING",
          stage: "QUEUED",
          stage_updated_at: new Date().toISOString(),
          error_code: null,
          error_text: null,
          attempts: 0,
          worker_id: null,
          locked_at: null,
          heartbeat_at: null,
        })
        .eq("id", row.id)
        .eq("agency_id", agencyId)
        .eq("status", "FAILED")
        .select("*")
        .single();

      if (requeueErr) {
        return NextResponse.json(
          { ok: false, error: requeueErr.message },
          { status: 500 }
        );
      }

      return NextResponse.json({
        ok: true,
        requeued: true,
        job: requeued as InfoVideoJobRow,
      });
    }

    return NextResponse.json({
      ok: true,
      created: false,
      job: row,
    });
  }

  const cutoff30d = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data: recentListings } = await supabase
    .from("listings")
    .select("title, created_at, render_versions(ab_metadata)")
    .eq("agency_id", agencyId)
    .like("bina_id", "INFO-%")
    .gte("created_at", cutoff30d);

  const recentUsage = (recentListings || []).map((r) => {
    const rvRaw = r.render_versions as
      | { ab_metadata?: Record<string, unknown> | null }
      | Array<{ ab_metadata?: Record<string, unknown> | null }>
      | null
      | undefined;
    const rv = Array.isArray(rvRaw) ? rvRaw[0] : rvRaw;
    return {
      topic_slug:
        typeof rv?.ab_metadata?.topic_slug === "string"
          ? rv.ab_metadata.topic_slug
          : null,
      title: (r.title as string | null) ?? null,
      created_at: (r.created_at as string | null) ?? null,
    };
  });

  const topics = selectFreshInfoTopics({
    targetDateBaku,
    niches: validNiches,
    recentUsage,
  });

  const expectedVariants: InfoExpectedVariantSpec[] = topics.map((topic) => ({
    bina_id: topic.bina_id,
    platform_variant: "SHARED",
    genome_id: null,
    genome_spec_hash: null,
  }));

  const nowIso = new Date().toISOString();

  const { data: inserted, error: insertErr } = await supabase
    .from("info_video_jobs")
    .insert({
      agency_id: agencyId,
      idempotency_key: idempotencyKey,
      target_date_baku: targetDateBaku,
      status: "PENDING",
      contract_version: "2.0",
      stage: "QUEUED",
      stage_updated_at: nowIso,
      expected_variants_json: expectedVariants,
      requested_niches: validNiches,
      topics_json: topics,
      created_by: auth.operator.operatorId ?? null,
    })
    .select("*")
    .single();

  if (insertErr) {
    // Handle concurrent insert race cleanly by returning the existing row.
    const { data: raced } = await supabase
      .from("info_video_jobs")
      .select("*")
      .eq("agency_id", agencyId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (raced) {
      return NextResponse.json({
        ok: true,
        created: false,
        job: raced as InfoVideoJobRow,
      });
    }
    return NextResponse.json(
      { ok: false, error: insertErr.message },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      created: true,
      job: inserted as InfoVideoJobRow,
    },
    { status: 201 }
  );
}
