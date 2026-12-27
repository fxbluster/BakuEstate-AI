import { NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { getOperationalBakuDateParts } from "@/lib/growth-roadmap";
import { createAdminClient } from "@/lib/supabase/admin";
import { isLocalDemoMode } from "@/lib/local-demo-data";
import type { InfoVideoJobRow } from "@/lib/types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  if (isLocalDemoMode()) {
    return NextResponse.json({
      ok: true,
      job: null,
      stage: null,
      stage_updated_at: null,
      error_code: null,
    });
  }
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const dateParam = searchParams.get("date");
  const targetDateBaku = dateParam
    ? dateParam.trim()
    : getOperationalBakuDateParts(new Date()).date_baku;

  if (!DATE_RE.test(targetDateBaku)) {
    return NextResponse.json(
      { ok: false, error: "date parametri YYYY-MM-DD formatında olmalıdır." },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("info_video_jobs")
    .select("*")
    .eq("agency_id", auth.operator.agencyId)
    .eq("idempotency_key", `info_batch_${targetDateBaku}`)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }

  const job = (data as InfoVideoJobRow | null) ?? null;

  const binaIds = Array.from(
    new Set(
      [
        ...(Array.isArray(job?.topics_json) ? job.topics_json.map((t) => String(t?.bina_id || "")) : []),
        ...(Array.isArray(job?.expected_variants_json)
          ? job.expected_variants_json.map((v) => String(v?.bina_id || ""))
          : []),
      ].filter(Boolean)
    )
  );

  const completedBinaIds: string[] = [];
  const inProgressBinaIds: string[] = [];
  if (binaIds.length > 0) {
    const { data: lsRows } = await supabase
      .from("listings")
      .select("bina_id, pipeline_status, render_versions(status)")
      .eq("agency_id", auth.operator.agencyId)
      .in("bina_id", binaIds);

    for (const row of lsRows ?? []) {
      const bid = String(row.bina_id || "");
      if (!bid) continue;
      const rvs = Array.isArray(row.render_versions)
        ? row.render_versions
        : row.render_versions
          ? [row.render_versions]
          : [];
      const hasCompleted = rvs.some((rv: { status?: string | null }) => rv?.status === "COMPLETED");
      if (hasCompleted || row.pipeline_status === "DRAFT_READY" || row.pipeline_status === "DISPATCHED") {
        completedBinaIds.push(bid);
      } else {
        inProgressBinaIds.push(bid);
      }
    }
  }

  return NextResponse.json({
    ok: true,
    job,
    stage: job?.stage ?? null,
    stage_updated_at: job?.stage_updated_at ?? null,
    error_code: job?.error_code ?? null,
    expected_variants_json: Array.isArray(job?.expected_variants_json)
      ? job.expected_variants_json
      : [],
    variant_stages_json:
      job?.variant_stages_json && typeof job.variant_stages_json === "object"
        ? job.variant_stages_json
        : {},
    completed_bina_ids: completedBinaIds,
    in_progress_bina_ids: inProgressBinaIds,
  });
}
