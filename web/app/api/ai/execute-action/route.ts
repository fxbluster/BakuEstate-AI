import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { normalizePhoneInput } from "@/lib/format";

export const dynamic = "force-dynamic";

export interface SiteActionStep {
  op:
    | "UPDATE_AGENCY_SETTINGS"
    | "UPDATE_LISTING_STATUS"
    | "UPDATE_PUBLICATION"
    | "CREATE_BUYER_LEAD"
    | "CREATE_FOLLOWUP_TASK"
    | "CLEANUP_STUCK_JOBS"
    | "TOGGLE_INFO_DAY_SKIP"
    | "TOGGLE_AUTO_RENDER"
    | "UPDATE_GROWTH_CONFIG";
  params: Record<string, unknown>;
}

interface ExecuteSiteActionBody {
  steps?: SiteActionStep[];
  op?: SiteActionStep["op"];
  params?: Record<string, unknown>;
}

const ALLOWED_EDITORIAL = new Set(["ACTIVE", "SOLD", "ARCHIVED", "DRAFT", "PUBLISHED"]);

async function runSingleStep(
  supabase: ReturnType<typeof createAdminClient>,
  agencyId: string,
  operatorId: string,
  role: string,
  step: SiteActionStep
): Promise<string> {
  const p = step.params || {};

  if (step.op === "UPDATE_AGENCY_SETTINGS") {
    if (role !== "ADMIN") {
      throw new Error("Agentlik ayarlarını yalnız ADMIN dəyişə bilər.");
    }
    const { data: current } = await supabase
      .from("agency_settings")
      .select("public_phone, telegram_chat_id, niche_rules_json, watermark_preset_json")
      .eq("agency_id", agencyId)
      .maybeSingle();

    const rules = ((current?.niche_rules_json as Record<string, unknown>) || {}) as Record<
      string,
      unknown
    >;
    const watermark = ((current?.watermark_preset_json as Record<string, unknown>) ||
      {}) as Record<string, unknown>;

    const nextRules = { ...rules };
    if (typeof p.affordable_max_azn === "number" && Number.isFinite(p.affordable_max_azn) && p.affordable_max_azn >= 0) {
      nextRules.affordable_max_azn = Math.round(p.affordable_max_azn);
    }
    if (typeof p.luxury_min_azn === "number" && Number.isFinite(p.luxury_min_azn) && p.luxury_min_azn > 0) {
      nextRules.luxury_min_azn = Math.round(p.luxury_min_azn);
    }
    if (
      typeof nextRules.luxury_min_azn === "number" &&
      typeof nextRules.affordable_max_azn === "number" &&
      nextRules.luxury_min_azn <= nextRules.affordable_max_azn
    ) {
      throw new Error("Premium minimum qiyməti Sərfəli maksimumundan böyük olmalıdır.");
    }
    if (
      typeof p.viral_drop_pct === "number" &&
      Number.isFinite(p.viral_drop_pct) &&
      p.viral_drop_pct >= 0 &&
      p.viral_drop_pct <= 100
    ) {
      nextRules.viral_drop_pct = Math.round(p.viral_drop_pct);
    }

    const nextWatermark = { ...watermark };
    if (typeof p.watermark_text === "string" && p.watermark_text.trim()) {
      nextWatermark.text = p.watermark_text.trim().slice(0, 60);
    }
    if (
      typeof p.watermark_position === "string" &&
      ["top-left", "top-right", "bottom-left", "bottom-right"].includes(p.watermark_position)
    ) {
      nextWatermark.position = p.watermark_position;
    }

    const patch: Record<string, unknown> = {
      niche_rules_json: nextRules,
      watermark_preset_json: nextWatermark,
    };
    if (typeof p.public_phone === "string" && p.public_phone.trim()) {
      patch.public_phone = p.public_phone.trim().slice(0, 40);
    }
    if (p.telegram_chat_id !== undefined) {
      patch.telegram_chat_id =
        typeof p.telegram_chat_id === "string" ? p.telegram_chat_id.trim() || null : null;
    }

    const { error } = await supabase
      .from("agency_settings")
      .update(patch)
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message || "Ayarlar yenilənmədi.");
    return "Agentlik ayarları yeniləndi";
  }

  if (step.op === "UPDATE_LISTING_STATUS") {
    const binaId = String(p.bina_id || "")
      .replace(/[^0-9]/g, "")
      .trim();
    if (!binaId) throw new Error("bina_id tələb olunur.");
    const patch: Record<string, unknown> = {};
    if (typeof p.editorial_status === "string") {
      const upper = p.editorial_status.toUpperCase().trim();
      if (!ALLOWED_EDITORIAL.has(upper)) {
        throw new Error(`Yanlış status: ${upper}`);
      }
      patch.editorial_status = upper;
      if (upper === "SOLD") {
        patch.source_availability = "REMOVED_OR_SOLD";
      }
    }
    if (typeof p.owner_notes === "string") {
      patch.owner_notes = p.owner_notes.trim().slice(0, 1000);
    }
    if (Object.keys(patch).length === 0) {
      throw new Error("Yenilənəcək sahə göstərilməyib.");
    }
    const { data: updated, error } = await supabase
      .from("listings")
      .update(patch)
      .eq("agency_id", agencyId)
      .eq("bina_id", binaId)
      .select("id, bina_id")
      .maybeSingle();
    if (error || !updated) {
      throw new Error(error?.message || `#${binaId} elanı tapılmadı.`);
    }
    return `#${binaId} elanı yeniləndi`;
  }

  if (step.op === "UPDATE_PUBLICATION") {
    const binaId = String(p.bina_id || "")
      .replace(/[^0-9]/g, "")
      .trim();
    const channel = String(p.channel || "").toUpperCase().trim();
    if (!binaId || (channel !== "TIKTOK" && channel !== "INSTAGRAM_REELS")) {
      throw new Error("bina_id və channel (TIKTOK | INSTAGRAM_REELS) tələb olunur.");
    }
    const { data: listing } = await supabase
      .from("listings")
      .select("id")
      .eq("agency_id", agencyId)
      .eq("bina_id", binaId)
      .maybeSingle();
    if (!listing?.id) throw new Error(`#${binaId} elanı tapılmadı.`);

    const { data: pub } = await supabase
      .from("publications")
      .select("id")
      .eq("agency_id", agencyId)
      .eq("listing_id", listing.id)
      .eq("channel", channel)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!pub?.id) throw new Error(`#${binaId} üçün ${channel} paylaşımı tapılmadı.`);

    const patch: Record<string, unknown> = {};
    if (typeof p.post_url === "string" && /^https?:\/\//i.test(p.post_url.trim())) {
      patch.post_url = p.post_url.trim();
      patch.status = "PUBLISHED";
      patch.published_at = new Date().toISOString();
    }
    if (typeof p.status === "string" && ["DRAFT_READY", "PUBLISHED", "FAILED"].includes(p.status.toUpperCase())) {
      patch.status = p.status.toUpperCase();
    }
    for (const numKey of [
      "views_count",
      "likes_count",
      "comments_count",
      "shares_count",
      "saves_count",
      "reach_count",
    ] as const) {
      const val = p[numKey];
      if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
        patch[numKey] = Math.round(val);
      }
    }
    if (Object.keys(patch).length === 0) {
      throw new Error("Paylaşımda yenilənəcək məlumat yoxdur.");
    }
    patch.last_scraped_at = new Date().toISOString();

    const { error } = await supabase
      .from("publications")
      .update(patch)
      .eq("id", pub.id)
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message || "Paylaşım yenilənmədi.");
    return `#${binaId} (${channel}) yeniləndi`;
  }

  if (step.op === "CREATE_BUYER_LEAD") {
    const clientName = typeof p.client_name === "string" ? p.client_name.trim() : "";
    if (!clientName) throw new Error("Müştəri adı (client_name) tələb olunur.");
    const rawPhone = typeof p.phone === "string" ? p.phone.trim() : "";
    const phoneNormalized = rawPhone ? normalizePhoneInput(rawPhone) || rawPhone : null;
    const budget =
      typeof p.budget_max_azn === "number" && Number.isFinite(p.budget_max_azn) && p.budget_max_azn > 0
        ? Math.round(p.budget_max_azn)
        : null;
    const districts = Array.isArray(p.preferred_districts)
      ? p.preferred_districts.filter((d): d is string => typeof d === "string" && d.trim().length > 0)
      : [];
    const minRooms =
      typeof p.min_rooms === "number" && Number.isFinite(p.min_rooms) && p.min_rooms > 0
        ? Math.round(p.min_rooms)
        : null;

    const { error } = await supabase.from("buyer_leads").insert({
      agency_id: agencyId,
      created_by: operatorId,
      assigned_agent_id: operatorId,
      client_name: clientName.slice(0, 120),
      phone_normalized: phoneNormalized,
      source_channel: typeof p.source_channel === "string" ? p.source_channel : "WHATSAPP",
      stage: "NEW_INQUIRY",
      budget_max_azn: budget,
      preferred_districts: districts,
      min_rooms: minRooms,
      requires_kupca: Boolean(p.requires_kupca),
      notes: typeof p.notes === "string" ? p.notes.trim().slice(0, 1000) : null,
    });
    if (error) throw new Error(error.message || "Müştəri əlavə edilə bilmədi.");
    return `Müştəri "${clientName}" CRM-ə əlavə edildi`;
  }

  if (step.op === "CREATE_FOLLOWUP_TASK") {
    const title = typeof p.title === "string" ? p.title.trim() : "";
    if (!title) throw new Error("Tapşırıq başlığı tələb olunur.");
    const dueRaw = typeof p.due_at === "string" ? p.due_at : "";
    const parsedDue = dueRaw && Number.isFinite(Date.parse(dueRaw))
      ? new Date(dueRaw).toISOString()
      : new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const priority =
      typeof p.priority === "string" && ["LOW", "MEDIUM", "HIGH"].includes(p.priority.toUpperCase())
        ? p.priority.toUpperCase()
        : "MEDIUM";

    let listingId: string | null = null;
    if (typeof p.bina_id === "string" && p.bina_id.trim()) {
      const code = p.bina_id.replace(/[^0-9]/g, "");
      if (code) {
        const { data: l } = await supabase
          .from("listings")
          .select("id")
          .eq("agency_id", agencyId)
          .eq("bina_id", code)
          .maybeSingle();
        listingId = l?.id ?? null;
      }
    }

    const { error } = await supabase.from("follow_up_tasks").insert({
      agency_id: agencyId,
      created_by: operatorId,
      assigned_agent_id: operatorId,
      entity_type: listingId ? "LISTING" : "GENERAL",
      listing_id: listingId,
      title: title.slice(0, 200),
      due_at: parsedDue,
      priority,
      status: "OPEN",
    });
    if (error) throw new Error(error.message || "Tapşırıq yaradıla bilmədi.");
    return `Tapşırıq yaradıldı: "${title}"`;
  }

  if (step.op === "CLEANUP_STUCK_JOBS") {
    const mode = p.mode === "cancel_queued" ? "cancel_queued" : "fail_stuck";
    if (mode === "cancel_queued") {
      const { error } = await supabase
        .from("pipeline_jobs")
        .update({ status: "CANCELLED", finished_at: new Date().toISOString() })
        .eq("agency_id", agencyId)
        .eq("status", "QUEUED");
      if (error) throw new Error(error.message);
      return "Növbədəki işlər ləğv edildi";
    }
    const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { error } = await supabase
      .from("pipeline_jobs")
      .update({
        status: "FAILED",
        error_message: "AI Qərargahından ilişmiş iş təmizləndi",
        finished_at: new Date().toISOString(),
      })
      .eq("agency_id", agencyId)
      .eq("status", "RUNNING")
      .lt("started_at", cutoff);
    if (error) throw new Error(error.message);
    return "İlişmiş işlər təmizləndi";
  }

  if (step.op === "TOGGLE_INFO_DAY_SKIP") {
    if (role !== "ADMIN" && role !== "SMM") {
      throw new Error("Yalnız ADMIN və ya SMM Məlumat Gününü dəyişə bilər.");
    }
    const dateBaku = typeof p.date_baku === "string" ? p.date_baku.trim() : "";
    const skip = Boolean(p.skip);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateBaku)) {
      throw new Error("Etibarlı tarix (YYYY-MM-DD) tələb olunur.");
    }
    const { data: current } = await supabase
      .from("agency_settings")
      .select("niche_rules_json")
      .eq("agency_id", agencyId)
      .maybeSingle();
    const rules = ((current?.niche_rules_json as Record<string, unknown>) || {}) as Record<string, unknown>;
    const plan = ((rules.growth_plan as Record<string, unknown>) || {}) as Record<string, unknown>;
    const existing = Array.isArray(plan.skip_info_day_dates)
      ? plan.skip_info_day_dates.filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d))
      : [];
    const set = new Set(existing);
    if (skip) set.add(dateBaku);
    else set.delete(dateBaku);
    const nextRules = {
      ...rules,
      growth_plan: { ...plan, skip_info_day_dates: Array.from(set).slice(-14) },
    };
    const { error } = await supabase
      .from("agency_settings")
      .update({ niche_rules_json: nextRules })
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message);
    return skip ? `${dateBaku} Məlumat Günü keçildi` : `${dateBaku} Məlumat Günü bərpa edildi`;
  }

  if (step.op === "TOGGLE_AUTO_RENDER") {
    if (role !== "ADMIN" && role !== "SMM") {
      throw new Error("Yalnız ADMIN və ya SMM avtomatik rejimi dəyişə bilər.");
    }
    const enabled = Boolean(p.enabled);
    const { error } = await supabase
      .from("agency_settings")
      .update({ auto_render_enabled: enabled })
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message);
    return `Avtomatik rejim ${enabled ? "açıldı" : "bağlandı"}`;
  }

  if (step.op === "UPDATE_GROWTH_CONFIG") {
    if (role !== "ADMIN" && role !== "SMM") {
      throw new Error("Yalnız ADMIN və ya SMM yol xəritəsi hədəflərini dəyişə bilər.");
    }
    const { data: current } = await supabase
      .from("agency_settings")
      .select("niche_rules_json")
      .eq("agency_id", agencyId)
      .maybeSingle();
    const rules = ((current?.niche_rules_json as Record<string, unknown>) || {}) as Record<string, unknown>;
    const plan = ((rules.growth_plan as Record<string, unknown>) || {}) as Record<string, unknown>;
    const nextPlan = {
      ...plan,
      ...(typeof p.weekly_video_target === "number" ? { weekly_video_target: Math.round(p.weekly_video_target) } : {}),
      ...(typeof p.monthly_view_target === "number" ? { monthly_view_target: Math.round(p.monthly_view_target) } : {}),
      ...(typeof p.monthly_lead_target === "number" ? { monthly_lead_target: Math.round(p.monthly_lead_target) } : {}),
      ...(p.daily_listing_cap_override !== undefined
        ? { daily_listing_cap_override: p.daily_listing_cap_override === null ? null : Math.round(Number(p.daily_listing_cap_override)) }
        : {}),
      ...(typeof p.telegram_reminders_enabled === "boolean" ? { telegram_reminders_enabled: p.telegram_reminders_enabled } : {}),
    };
    const { error } = await supabase
      .from("agency_settings")
      .update({ niche_rules_json: { ...rules, growth_plan: nextPlan } })
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message);
    return "Yol xəritəsi hədəfləri yeniləndi";
  }

  throw new Error(`Dəstəklənməyən əməliyyat: ${String(step.op)}`);
}

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const { role, agencyId, operatorId } = auth.operator;
  if (role !== "ADMIN" && role !== "SMM" && role !== "BROKER") {
    return NextResponse.json(
      { ok: false, error: "Bu əməliyyat üçün icazəniz yoxdur." },
      { status: 403 }
    );
  }

  let body: ExecuteSiteActionBody = {};
  try {
    body = (await request.json()) as ExecuteSiteActionBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Yanlış JSON formatı." }, { status: 400 });
  }

  const steps: SiteActionStep[] = Array.isArray(body.steps) && body.steps.length > 0
    ? body.steps.slice(0, 6)
    : body.op
      ? [{ op: body.op, params: body.params || {} }]
      : [];

  if (steps.length === 0) {
    return NextResponse.json({ ok: false, error: "Əməliyyat tapılmadı." }, { status: 400 });
  }

  const supabase = createAdminClient();
  const summaries: string[] = [];
  try {
    for (const step of steps) {
      const msg = await runSingleStep(supabase, agencyId, operatorId, role, step);
      summaries.push(msg);
    }
    return NextResponse.json({
      ok: true,
      summary: summaries.join(" • "),
      results: summaries,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Əməliyyat xətası." },
      { status: 400 }
    );
  }
}
