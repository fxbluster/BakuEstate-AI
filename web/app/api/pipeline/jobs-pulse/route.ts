import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }

  const supabaseAdmin = createAdminClient();
  const agencyId = auth.operator.agencyId;

  const [latestFinishedRes, activeCountRes] = await Promise.all([
    supabaseAdmin
      .from("pipeline_jobs")
      .select("finished_at")
      .eq("agency_id", agencyId)
      .in("status", ["SUCCEEDED", "FAILED", "CANCELLED"])
      .not("finished_at", "is", null)
      .order("finished_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("pipeline_jobs")
      .select("id", { count: "exact", head: true })
      .eq("agency_id", agencyId)
      .in("status", ["QUEUED", "RUNNING"]),
  ]);

  return NextResponse.json({
    ok: true,
    latest_finished_at: latestFinishedRes.data?.finished_at ?? null,
    active_count: activeCountRes.count ?? 0,
  });
}
