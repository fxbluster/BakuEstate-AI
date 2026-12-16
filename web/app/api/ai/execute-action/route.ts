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
    | "UPDATE_GROWTH_CONFIG"
    | "SCRAPE_NEW"
    | "RETRY_FAILED_JOB"
    | "UPDATE_FOLLOWUP_TASK"
    | "UPDATE_LISTING_DETAILS"
    | "UPDATE_BUYER_LEAD";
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
    if (
      p.channels &&
      typeof p.channels === "object" &&
      !Array.isArray(p.channels)
    ) {
      const existingChannels = ((nextRules.channels as Record<string, unknown>) || {}) as Record<
        string,
        Record<string, unknown>
      >;
      const mergedChannels: Record<string, Record<string, unknown>> = { ...existingChannels };
      for (const nicheKey of ["LUXURY", "GENERAL", "AFFORDABLE"]) {
        const entry = (p.channels as Record<string, unknown>)[nicheKey];
        if (entry && typeof entry === "object" && !Array.isArray(entry)) {
          const rec = entry as Record<string, unknown>;
          mergedChannels[nicheKey] = {
            ...(existingChannels[nicheKey] || {}),
            ...(typeof rec.handle === "string" && rec.handle.trim() ? { handle: rec.handle.trim().slice(0, 80) } : {}),
            ...(typeof rec.url === "string" && /^https?:\/\//i.test(rec.url.trim()) ? { url: rec.url.trim().slice(0, 300) } : {}),
            ...(typeof rec.tiktok_url === "string" && /^https?:\/\//i.test(rec.tiktok_url.trim()) ? { tiktok_url: rec.tiktok_url.trim().slice(0, 300) } : {}),
          };
        }
      }
      nextRules.channels = mergedChannels;
      patch.niche_rules_json = nextRules;
    }
    if (
      typeof p.monthly_ai_budget_usd === "number" &&
      Number.isFinite(p.monthly_ai_budget_usd) &&
      p.monthly_ai_budget_usd >= 1
    ) {
      patch.monthly_ai_budget_usd = Number(p.monthly_ai_budget_usd.toFixed(2));
    }
    if (
      typeof p.ai_rate_limit_rpm === "number" &&
      Number.isFinite(p.ai_rate_limit_rpm) &&
      p.ai_rate_limit_rpm >= 1
    ) {
      patch.ai_rate_limit_rpm = Math.round(p.ai_rate_limit_rpm);
    }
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
      ...(Array.isArray(p.niche_priority_order) ? { niche_priority_order: p.niche_priority_order } : {}),
      ...(p.info_day_weekday !== undefined
        ? { info_day_weekday: p.info_day_weekday === null ? null : Math.round(Number(p.info_day_weekday)) }
        : {}),
    };
    const { error } = await supabase
      .from("agency_settings")
      .update({ niche_rules_json: { ...rules, growth_plan: nextPlan } })
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message);
    return "Yol xəritəsi hədəfləri yeniləndi";
  }

  if (step.op === "SCRAPE_NEW") {
    const limit =
      typeof p.limit === "number" && Number.isFinite(p.limit) && p.limit >= 1
        ? Math.min(30, Math.round(p.limit))
        : 10;
    const specificId =
      typeof p.bina_id === "string" && p.bina_id.trim()
        ? p.bina_id.replace(/[^0-9]/g, "").trim()
        : undefined;
    const { error } = await supabase.from("pipeline_jobs").insert({
      agency_id: agencyId,
      created_by: operatorId,
      assigned_agent_id: operatorId,
      idempotency_key: `ai-scrape-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      job_type: "SCRAPE_NEW",
      trigger_source: "AI_COPILOT",
      status: "QUEUED",
      params_json: {
        limit,
        ...(specificId ? { specific_id: specificId } : {}),
        enqueue_render_jobs: Boolean(p.enqueue_render_jobs ?? false),
      },
    });
    if (error) throw new Error(error.message || "Yeni elan çəkmə işi növbəyə qoyulmadı.");
    return specificId
      ? `#${specificId} elanını bina.az-dan çəkmək növbəyə qoyuldu`
      : `bina.az-dan ${limit} yeni elan çəkmək növbəyə qoyuldu`;
  }

  if (step.op === "RETRY_FAILED_JOB") {
    const targetJobId = typeof p.job_id === "string" ? p.job_id.trim() : "";
    let query = supabase
      .from("pipeline_jobs")
      .select("id, job_type")
      .eq("agency_id", agencyId)
      .eq("status", "FAILED");
    if (targetJobId) {
      query = query.eq("id", targetJobId);
    } else {
      query = query.order("created_at", { ascending: false }).limit(1);
    }
    const { data: found } = await query.maybeSingle();
    if (!found?.id) {
      throw new Error("Yenidən başladılacaq xətalı iş tapılmadı.");
    }
    const { error } = await supabase
      .from("pipeline_jobs")
      .update({
        status: "QUEUED",
        attempts: 0,
        error_message: null,
        locked_by: null,
        lease_expires_at: null,
        finished_at: null,
      })
      .eq("id", found.id)
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message);
    return `Xətalı iş (${found.job_type}) yenidən növbəyə qoyuldu`;
  }

  if (step.op === "UPDATE_FOLLOWUP_TASK") {
    const taskId = typeof p.task_id === "string" ? p.task_id.trim() : "";
    const titleQuery = typeof p.title_query === "string" ? p.title_query.trim() : "";
    let targetId = taskId;
    if (!targetId) {
      let q = supabase
        .from("follow_up_tasks")
        .select("id, title")
        .eq("agency_id", agencyId)
        .eq("status", "OPEN");
      if (titleQuery) {
        q = q.ilike("title", `%${titleQuery}%`);
      }
      const { data: foundTask } = await q.order("due_at", { ascending: true }).limit(1).maybeSingle();
      if (!foundTask?.id) {
        throw new Error("Açıq tapşırıq tapılmadı.");
      }
      targetId = foundTask.id;
    }

    const actionStatus =
      typeof p.status === "string" && ["COMPLETED", "CANCELLED", "OPEN"].includes(p.status.toUpperCase())
        ? p.status.toUpperCase()
        : "COMPLETED";
    const patch: Record<string, unknown> = { status: actionStatus };
    if (actionStatus === "COMPLETED") {
      patch.completed_at = new Date().toISOString();
    }
    if (typeof p.outcome_note === "string" && p.outcome_note.trim()) {
      patch.outcome_note = p.outcome_note.trim().slice(0, 500);
    }
    if (typeof p.due_at === "string" && Number.isFinite(Date.parse(p.due_at))) {
      patch.due_at = new Date(p.due_at).toISOString();
      patch.status = "OPEN";
    }
    const { error } = await supabase
      .from("follow_up_tasks")
      .update(patch)
      .eq("id", targetId)
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message);
    return actionStatus === "COMPLETED"
      ? "Tapşırıq tamamlandı kimi bağlandı"
      : "Tapşırıq yeniləndi";
  }

  if (step.op === "UPDATE_LISTING_DETAILS") {
    const binaId = String(p.bina_id || "")
      .replace(/[^0-9]/g, "")
      .trim();
    if (!binaId) throw new Error("bina_id tələb olunur.");

    const patch: Record<string, unknown> = {};
    if (typeof p.title === "string" && p.title.trim()) {
      patch.title = p.title.trim().slice(0, 200);
    }
    if (typeof p.price_azn === "number" && Number.isFinite(p.price_azn) && p.price_azn > 0) {
      patch.price = Math.round(p.price_azn);
      patch.price_azn_normalized = Math.round(p.price_azn);
      patch.currency = "AZN";
    }
    if (typeof p.rooms === "number" && Number.isFinite(p.rooms) && p.rooms > 0) {
      patch.rooms = Math.round(p.rooms);
    }
    if (typeof p.area === "number" && Number.isFinite(p.area) && p.area > 0) {
      patch.area = Number(p.area);
    }
    if (typeof p.floor === "number" && Number.isFinite(p.floor) && p.floor >= 0) {
      patch.floor = Math.round(p.floor);
    }
    if (typeof p.floors === "number" && Number.isFinite(p.floors) && p.floors > 0) {
      patch.floors = Math.round(p.floors);
    }
    if (typeof p.location === "string" && p.location.trim()) {
      patch.location = p.location.trim().slice(0, 200);
    }
    if (typeof p.address === "string" && p.address.trim()) {
      patch.address = p.address.trim().slice(0, 250);
    }
    if (typeof p.has_bill_of_sale === "boolean") {
      patch.has_bill_of_sale = p.has_bill_of_sale;
    }
    if (typeof p.description === "string" && p.description.trim()) {
      patch.description = p.description.trim().slice(0, 4000);
    }
    if (typeof p.owner_phone_raw === "string" && p.owner_phone_raw.trim()) {
      patch.owner_phone_raw = p.owner_phone_raw.trim().slice(0, 40);
      patch.owner_phone_normalized = normalizePhoneInput(p.owner_phone_raw.trim()) || p.owner_phone_raw.trim();
    }
    if (typeof p.owner_outreach_status === "string" && p.owner_outreach_status.trim()) {
      patch.owner_outreach_status = p.owner_outreach_status.trim().toUpperCase();
    }
    if (typeof p.commission_type === "string" && p.commission_type.trim()) {
      patch.commission_type = p.commission_type.trim().toUpperCase();
    }
    if (typeof p.commission_value === "number" && Number.isFinite(p.commission_value) && p.commission_value >= 0) {
      patch.commission_value = Number(p.commission_value);
    }
    if (typeof p.owner_min_price_azn === "number" && Number.isFinite(p.owner_min_price_azn) && p.owner_min_price_azn > 0) {
      patch.owner_min_price_azn = Math.round(p.owner_min_price_azn);
    }
    if (typeof p.owner_notes === "string") {
      patch.owner_notes = p.owner_notes.trim().slice(0, 1000);
    }
    if (
      typeof p.canonical_niche === "string" &&
      ["AFFORDABLE", "GENERAL", "LUXURY"].includes(p.canonical_niche.toUpperCase().trim())
    ) {
      patch.canonical_niche = p.canonical_niche.toUpperCase().trim();
    }
    if (Object.keys(patch).length === 0) {
      throw new Error("Elan üçün yenilənəcək sahə göstərilməyib.");
    }
    patch.updated_at = new Date().toISOString();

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
    return `#${binaId} elan məlumatları yeniləndi`;
  }

  if (step.op === "UPDATE_BUYER_LEAD") {
    const leadId = typeof p.lead_id === "string" ? p.lead_id.trim() : "";
    const clientNameQuery = typeof p.client_name_query === "string" ? p.client_name_query.trim() : "";
    let targetId = leadId;
    if (!targetId) {
      let q = supabase
        .from("buyer_leads")
        .select("id")
        .eq("agency_id", agencyId);
      if (clientNameQuery) {
        q = q.ilike("client_name", `%${clientNameQuery}%`);
      }
      const { data: foundLead } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!foundLead?.id) {
        throw new Error("Müştəri tapılmadı.");
      }
      targetId = foundLead.id;
    }

    const patch: Record<string, unknown> = {};
    if (typeof p.client_name === "string" && p.client_name.trim()) {
      patch.client_name = p.client_name.trim().slice(0, 120);
    }
    if (typeof p.phone === "string" && p.phone.trim()) {
      patch.phone_normalized = normalizePhoneInput(p.phone.trim()) || p.phone.trim();
    }
    if (typeof p.budget_max_azn === "number" && Number.isFinite(p.budget_max_azn) && p.budget_max_azn > 0) {
      patch.budget_max_azn = Math.round(p.budget_max_azn);
    }
    if (Array.isArray(p.preferred_districts)) {
      patch.preferred_districts = p.preferred_districts.filter((d): d is string => typeof d === "string" && d.trim().length > 0);
    }
    if (typeof p.min_rooms === "number" && Number.isFinite(p.min_rooms) && p.min_rooms > 0) {
      patch.min_rooms = Math.round(p.min_rooms);
    }
    if (typeof p.requires_kupca === "boolean") {
      patch.requires_kupca = p.requires_kupca;
    }
    if (typeof p.expected_commission_azn === "number" && Number.isFinite(p.expected_commission_azn) && p.expected_commission_azn >= 0) {
      patch.expected_commission_azn = Math.round(p.expected_commission_azn);
    }
    if (typeof p.actual_commission_azn === "number" && Number.isFinite(p.actual_commission_azn) && p.actual_commission_azn >= 0) {
      patch.actual_commission_azn = Math.round(p.actual_commission_azn);
    }
    if (typeof p.lost_reason === "string" && p.lost_reason.trim()) {
      patch.lost_reason = p.lost_reason.trim().slice(0, 300);
    }
    if (typeof p.notes === "string") {
      patch.notes = p.notes.trim().slice(0, 1000);
    }
    if (typeof p.stage === "string" && p.stage.trim()) {
      patch.stage = p.stage.trim().toUpperCase();
    }
    if (Object.keys(patch).length === 0) {
      throw new Error("Müştəri üçün yenilənəcək sahə göstərilməyib.");
    }
    patch.updated_at = new Date().toISOString();

    const { error } = await supabase
      .from("buyer_leads")
      .update(patch)
      .eq("id", targetId)
      .eq("agency_id", agencyId);
    if (error) throw new Error(error.message || "Müştəri yenilənmədi.");
    return "Müştəri məlumatları yeniləndi";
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
