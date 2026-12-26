import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { isLocalDemoMode } from "@/lib/local-demo-data";

export async function GET(request: Request) {
  if (isLocalDemoMode()) {
    return NextResponse.json({
      success: true,
      scrape_status: "SUCCEEDED",
      scrape_error: null,
      all_done: true,
      active_renders_count: 0,
      succeeded_renders_count: 3,
      failed_renders: [],
    });
  }
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("job_id")?.trim();
  if (!jobId) {
    return NextResponse.json(
      { success: false, error: "job_id tələb olunur." },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();
  const { data: scrapeJob, error } = await supabase
    .from("pipeline_jobs")
    .select("id, status, error_message, created_at, finished_at")
    .eq("id", jobId)
    .eq("agency_id", auth.operator.agencyId)
    .maybeSingle();

  if (error || !scrapeJob) {
    return NextResponse.json(
      { success: false, error: "İş tapılmadı." },
      { status: 404 }
    );
  }

  // Also check any RENDER_INITIAL jobs created after this scrape job started
  const { data: renderJobs } = await supabase
    .from("pipeline_jobs")
    .select("id, status, error_message, params_json, finished_at")
    .eq("agency_id", auth.operator.agencyId)
    .eq("job_type", "RENDER_INITIAL")
    .gte("created_at", scrapeJob.created_at)
    .order("created_at", { ascending: false })
    .limit(10);

  const activeRenders = (renderJobs ?? []).filter(
    (r) => r.status === "QUEUED" || r.status === "RUNNING"
  );
  const failedRenders = (renderJobs ?? []).filter((r) => r.status === "FAILED");
  const succeededRenders = (renderJobs ?? []).filter(
    (r) => r.status === "SUCCEEDED"
  );

  const scrapeDone =
    scrapeJob.status === "SUCCEEDED" ||
    scrapeJob.status === "FAILED" ||
    scrapeJob.status === "CANCELLED";

  return NextResponse.json({
    success: true,
    scrape_status: scrapeJob.status,
    scrape_error: scrapeJob.error_message,
    all_done: scrapeDone && activeRenders.length === 0,
    active_renders_count: activeRenders.length,
    succeeded_renders_count: succeededRenders.length,
    failed_renders: failedRenders.map((r) => ({
      bina_id: (r.params_json as Record<string, unknown> | null)?.bina_id ?? null,
      error: r.error_message ?? null,
    })),
  });
}

export async function POST(request: Request) {
  if (isLocalDemoMode()) {
    return NextResponse.json({ success: true, demo: true });
  }
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { operator } = auth;

  let body: {
    action?: "toggle" | "trigger_now" | "toggle_tick" | "toggle_scheduled_tick" | "set_scheduled_time" | "dismiss_listing_event";
    enabled?: boolean;
    date_baku?: string;
    niche?: string;
    slot_key?: string;
    scheduled_time?: string | null;
    event_id?: string;
    pages?: number;
    limit?: number;
    target_niche?: string;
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
    const pages = Math.min(8, Math.max(2, Math.round(Number(body.pages) || 2)));
    const limit = Math.min(100, Math.max(30, Math.round(Number(body.limit) || 30)));
    const targetNiche = typeof body.target_niche === "string" ? body.target_niche.trim().toUpperCase() : "";
    const validTarget = ["AFFORDABLE", "GENERAL", "LUXURY"].includes(targetNiche) ? targetNiche : null;
    const expiresAt = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
    const { data, error } = await supabase
      .from("pipeline_jobs")
      .insert({
        agency_id: operator.agencyId,
        job_type: "SCRAPE_NEW",
        status: "QUEUED",
        trigger_source: "WEB_UI",
        idempotency_key: `manual_3videos:${operator.agencyId}:${validTarget || "ALL"}:${Date.now()}`,
        expires_at: expiresAt,
        params_json: {
          pages,
          limit,
          enqueue_render_jobs: true,
          force_max_renders: 3,
          check_existing_for_changes: true,
          ...(validTarget ? { target_niche: validTarget } : {}),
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
      pages,
      limit,
      target_niche: validTarget,
    });
  }

  if (body.action === "toggle_tick" || body.action === "toggle_scheduled_tick" || body.action === "set_scheduled_time") {
    const isSetTime = body.action === "set_scheduled_time";
    const isScheduled = body.action === "toggle_scheduled_tick" || isSetTime;
    const fieldKey = isScheduled ? "scheduled_ticks" : "daily_ticks";
    const dateBaku = String(body.date_baku || "").trim();
    const rawSlotKey = typeof body.slot_key === "string" ? body.slot_key.trim().toUpperCase() : "";
    const rawNiche = String(body.niche || "").trim().toUpperCase();
    const isValidSlotKey = /^(AFFORDABLE|GENERAL|LUXURY):(INFO|LISTING)$/.test(rawSlotKey);
    const isValidNiche = ["AFFORDABLE", "GENERAL", "LUXURY"].includes(rawNiche);
    const niche = isValidSlotKey ? rawSlotKey : rawNiche;
    const rawTime = typeof body.scheduled_time === "string" ? body.scheduled_time.trim() : "";
    const hasValidTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime);
    if (!dateBaku || (!isValidSlotKey && !isValidNiche)) {
      return NextResponse.json(
        { success: false, error: "date_baku və niche/slot_key düzgün deyil." },
        { status: 400 }
      );
    }
    if (isSetTime && !hasValidTime) {
      return NextResponse.json(
        { success: false, error: "Saat formatı HH:MM olmalıdır (məs. 14:40)." },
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
    const ticksMap =
      rules[fieldKey] && typeof rules[fieldKey] === "object"
        ? { ...(rules[fieldKey] as Record<string, string[]>) }
        : {};
    const current = Array.isArray(ticksMap[dateBaku]) ? [...ticksMap[dateBaku]] : [];

    const scheduledTimesMap =
      rules.scheduled_times && typeof rules.scheduled_times === "object"
        ? { ...(rules.scheduled_times as Record<string, Record<string, string>>) }
        : {};
    const dayTimes = { ...(scheduledTimesMap[dateBaku] || {}) };

    let nextTicks: string[];
    if (isSetTime) {
      nextTicks = current.includes(niche) ? current : [...current, niche];
      dayTimes[niche] = rawTime;
    } else if (isScheduled) {
      if (current.includes(niche)) {
        nextTicks = current.filter((n) => n !== niche);
        delete dayTimes[niche];
      } else {
        nextTicks = [...current, niche];
        if (hasValidTime) {
          dayTimes[niche] = rawTime;
        }
      }
    } else {
      nextTicks = current.includes(niche)
        ? current.filter((n) => n !== niche)
        : [...current, niche];
    }

    ticksMap[dateBaku] = nextTicks;
    if (isScheduled) {
      scheduledTimesMap[dateBaku] = dayTimes;
    }

    const { error: updErr } = await supabase
      .from("agency_settings")
      .update({
        niche_rules_json: {
          ...rules,
          [fieldKey]: ticksMap,
          ...(isScheduled ? { scheduled_times: scheduledTimesMap } : {}),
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
      ...(isScheduled
        ? { scheduled_ticks: nextTicks, scheduled_times: dayTimes }
        : { daily_ticks: nextTicks }),
    });
  }

  if (body.action === "dismiss_listing_event") {
    const eventId = String(body.event_id || "").trim();
    if (!eventId) {
      return NextResponse.json(
        { success: false, error: "event_id tələb olunur." },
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
    const existingHandled = Array.isArray(rules.handled_listing_event_ids)
      ? rules.handled_listing_event_ids.filter((id): id is string => typeof id === "string")
      : [];
    const nextHandled = Array.from(new Set([...existingHandled, eventId])).slice(-100);

    const { error: updErr } = await supabase
      .from("agency_settings")
      .update({
        niche_rules_json: {
          ...rules,
          handled_listing_event_ids: nextHandled,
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
      handled_listing_event_ids: nextHandled,
    });
  }

  return NextResponse.json(
    { success: false, error: "Dəstəklənməyən əməliyyat." },
    { status: 400 }
  );
}
