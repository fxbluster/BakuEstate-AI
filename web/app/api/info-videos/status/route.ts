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

  return NextResponse.json({
    ok: true,
    job,
    stage: job?.stage ?? null,
    stage_updated_at: job?.stage_updated_at ?? null,
    error_code: job?.error_code ?? null,
    expected_variants_json: Array.isArray(job?.expected_variants_json)
      ? job.expected_variants_json
      : [],
  });
}
