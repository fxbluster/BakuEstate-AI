import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { loadAgencyGrowthRoadmap } from "@/lib/growth-roadmap-server";
import { DEMO_ROADMAP, isLocalDemoMode } from "@/lib/local-demo-data";
import { normalizeGrowthPlanConfig } from "@/lib/growth-roadmap";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (isLocalDemoMode()) {
    return NextResponse.json({ ok: true, data: DEMO_ROADMAP });
  }
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  try {
    const supabase = createAdminClient();
    const payload = await loadAgencyGrowthRoadmap(supabase, auth.operator.agencyId);
    return NextResponse.json({ ok: true, data: payload });
  } catch (err) {
    console.error("GET /api/growth/roadmap error:", err);
    return NextResponse.json(
      { ok: false, error: "Yol xəritəsi məlumatları yüklənə bilmədi." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  if (auth.operator.role !== "ADMIN" && auth.operator.role !== "SMM") {
    return NextResponse.json(
      { ok: false, error: "Yalnız ADMIN və ya SMM yol xəritəsi ayarlarını dəyişə bilər." },
      { status: 403 }
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Yanlış JSON formatı." }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: settings } = await supabase
    .from("agency_settings")
    .select("niche_rules_json")
    .eq("agency_id", auth.operator.agencyId)
    .maybeSingle();

  const existingRules = (settings?.niche_rules_json || {}) as Record<string, unknown>;
  const existingPlan = (existingRules.growth_plan || {}) as Record<string, unknown>;

  const existingSkipDates = Array.isArray(existingPlan.skip_info_day_dates)
    ? existingPlan.skip_info_day_dates.filter(
        (d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)
      )
    : [];

  let nextSkipDates = existingSkipDates;
  if (Array.isArray(body.skip_info_day_dates)) {
    nextSkipDates = body.skip_info_day_dates.filter(
      (d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)
    );
  } else if (
    typeof body.skip_info_day_date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(body.skip_info_day_date) &&
    typeof body.skip_info_day === "boolean"
  ) {
    const targetDate = body.skip_info_day_date;
    const set = new Set(existingSkipDates);
    if (body.skip_info_day) {
      set.add(targetDate);
    } else {
      set.delete(targetDate);
    }
    nextSkipDates = Array.from(set);
  }

  const mergedRaw: Record<string, unknown> = {
    ...existingPlan,
    ...(body.daily_listing_cap_override !== undefined
      ? {
          daily_listing_cap_override:
            body.daily_listing_cap_override === null
              ? null
              : Number(body.daily_listing_cap_override),
        }
      : {}),
    ...(body.weekly_video_target !== undefined
      ? { weekly_video_target: Number(body.weekly_video_target) }
      : {}),
    ...(body.monthly_view_target !== undefined
      ? { monthly_view_target: Number(body.monthly_view_target) }
      : {}),
    ...(body.monthly_lead_target !== undefined
      ? { monthly_lead_target: Number(body.monthly_lead_target) }
      : {}),
    ...(typeof body.telegram_reminders_enabled === "boolean"
      ? { telegram_reminders_enabled: body.telegram_reminders_enabled }
      : {}),
    ...(Array.isArray(body.niche_priority_order)
      ? { niche_priority_order: body.niche_priority_order }
      : {}),
    ...(body.info_day_weekday !== undefined
      ? {
          info_day_weekday:
            body.info_day_weekday === null ? null : Number(body.info_day_weekday),
        }
      : {}),
    ...(body.info_cadence_days !== undefined
      ? {
          info_cadence_days:
            body.info_cadence_days === null ? null : Number(body.info_cadence_days),
        }
      : {}),
    skip_info_day_dates: nextSkipDates,
  };

  const normalized = normalizeGrowthPlanConfig(mergedRaw);
  const nextRules = {
    ...existingRules,
    growth_plan: normalized,
  };

  const { error: updateErr } = await supabase
    .from("agency_settings")
    .update({ niche_rules_json: nextRules })
    .eq("agency_id", auth.operator.agencyId);

  if (updateErr) {
    return NextResponse.json(
      { ok: false, error: updateErr.message || "Ayarlar yadda saxlanılmadı." },
      { status: 500 }
    );
  }

  const payload = await loadAgencyGrowthRoadmap(supabase, auth.operator.agencyId);
  return NextResponse.json({ ok: true, data: payload });
}
