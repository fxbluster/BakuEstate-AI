import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { operator } = auth;

  let body: {
    action?: "toggle" | "trigger_now" | "toggle_tick";
    enabled?: boolean;
    date_baku?: string;
    niche?: string;
  };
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

  if (body.action === "toggle_tick") {
    const dateBaku = String(body.date_baku || "").trim();
    const niche = String(body.niche || "").trim().toUpperCase();
    if (!dateBaku || !["AFFORDABLE", "GENERAL", "LUXURY"].includes(niche)) {
      return NextResponse.json(
        { success: false, error: "date_baku və niche düzgün deyil." },
        { status: 400 }
      );
    }

    const { data: settingsRow, error: fetchErr } = await supabase
      .from("agency_settings")
      .select("niche_rules_json")
      .eq("agency_id", operator.agencyId)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json(
        { success: false, error: fetchErr.message },
        { status: 500 }
      );
    }

    const rules =
      settingsRow?.niche_rules_json && typeof settingsRow.niche_rules_json === "object"
        ? (settingsRow.niche_rules_json as Record<string, unknown>)
        : {};
    const dailyTicksMap =
      rules.daily_ticks && typeof rules.daily_ticks === "object"
        ? { ...(rules.daily_ticks as Record<string, string[]>) }
        : {};
    const current = Array.isArray(dailyTicksMap[dateBaku]) ? [...dailyTicksMap[dateBaku]] : [];
    const nextTicks = current.includes(niche)
      ? current.filter((n) => n !== niche)
      : [...current, niche];
    dailyTicksMap[dateBaku] = nextTicks;

    const { error: updErr } = await supabase
      .from("agency_settings")
      .update({
        niche_rules_json: {
          ...rules,
          daily_ticks: dailyTicksMap,
        },
      })
      .eq("agency_id", operator.agencyId);

    if (updErr) {
      return NextResponse.json(
        { success: false, error: updErr.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      daily_ticks: nextTicks,
    });
  }

  return NextResponse.json(
    { success: false, error: "Dəstəklənməyən əməliyyat." },
    { status: 400 }
  );
}
