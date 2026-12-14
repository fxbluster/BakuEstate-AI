import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }

  const supabaseAdmin = createAdminClient();
  const agencyId = auth.operator.agencyId;

  // Reuse an already queued/running liveness check if one exists
  const { data: existing } = await supabaseAdmin
    .from("pipeline_jobs")
    .select("id, status")
    .eq("agency_id", agencyId)
    .eq("job_type", "LIVENESS_CHECK")
    .in("status", ["QUEUED", "RUNNING"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    return NextResponse.json({
      ok: true,
      job_id: existing.id,
      status: existing.status,
      reused: true,
    });
  }

  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const idempotencyKey = `manual_liveness_${agencyId}_${Date.now()}`;

  const { data: inserted, error } = await supabaseAdmin
    .from("pipeline_jobs")
    .insert({
      agency_id: agencyId,
      created_by: auth.operator.operatorId,
      job_type: "LIVENESS_CHECK",
      status: "QUEUED",
      trigger_source: "WEB_UI",
      idempotency_key: idempotencyKey,
      expires_at: expiresAt,
      params_json: { limit: 30 },
    })
    .select("id, status")
    .single();

  if (error || !inserted?.id) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Yoxlama işi yaradıla bilmədi." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    job_id: inserted.id,
    status: inserted.status,
    reused: false,
  });
}

export async function GET(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("job_id")?.trim();
  if (!jobId) {
    return NextResponse.json(
      { ok: false, error: "job_id tələb olunur." },
      { status: 400 }
    );
  }

  const supabaseAdmin = createAdminClient();
  const { data, error } = await supabaseAdmin
    .from("pipeline_jobs")
    .select("id, status, error_message, finished_at")
    .eq("id", jobId)
    .eq("agency_id", auth.operator.agencyId)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      { ok: false, error: "İş tapılmadı." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    job_id: data.id,
    status: data.status,
    error_message: data.error_message,
    finished_at: data.finished_at,
  });
}
