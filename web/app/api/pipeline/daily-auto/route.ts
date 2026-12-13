import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { operator } = auth;

  let body: { action?: "toggle" | "trigger_now"; enabled?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Sorğu gövdəsi etibarlı JSON deyil." },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();

  if (body.action === "toggle") {
    const enabled = Boolean(body.enabled);
    const { error } = await supabase
      .from("agency_settings")
      .update({ auto_render_enabled: enabled })
      .eq("agency_id", operator.agencyId);

    if (error) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      auto_render_enabled: enabled,
    });
  }

  if (body.action === "trigger_now") {
    const expiresAt = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
    const { data, error } = await supabase
      .from("pipeline_jobs")
      .insert({
        agency_id: operator.agencyId,
        job_type: "SCRAPE_NEW",
        status: "QUEUED",
        trigger_source: "WEB_UI",
        idempotency_key: `manual_3videos:${operator.agencyId}:${Date.now()}`,
        expires_at: expiresAt,
        params_json: {
          pages: 2,
          limit: 30,
          enqueue_render_jobs: true,
          force_max_renders: 3,
          check_existing_for_changes: true,
        },
      })
      .select("id")
      .single();

    if (error) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      job_id: data?.id ?? null,
    });
  }

  return NextResponse.json(
    { success: false, error: "Dəstəklənməyən əməliyyat." },
    { status: 400 }
  );
}
