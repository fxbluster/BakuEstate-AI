import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export const runtime = "nodejs";

function getBakuDateStr(now = new Date()): string {
  const baku = new Date(now.getTime() + 4 * 60 * 60 * 1000);
  const y = baku.getUTCFullYear();
  const m = String(baku.getUTCMonth() + 1).padStart(2, "0");
  const d = String(baku.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function enqueueDailyLiveness() {
  const supabaseAdmin = createAdminClient();
  const bakuToday = getBakuDateStr();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();

  const { data: agencies, error: agencyErr } = await supabaseAdmin
    .from("agency_settings")
    .select("agency_id");

  if (agencyErr) {
    throw agencyErr;
  }

  const agencyIds = Array.from(
    new Set(
      (agencies ?? [])
        .map((a) => String(a.agency_id || "").trim())
        .filter(Boolean)
    )
  );

  let enqueued = 0;
  let skipped = 0;

  for (const agencyId of agencyIds) {
    const idempotencyKey = `cron_liveness_${bakuToday}_${agencyId}`;
    const { data: existing } = await supabaseAdmin
      .from("pipeline_jobs")
      .select("id")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (existing?.id) {
      skipped += 1;
      continue;
    }

    const { error: insertErr } = await supabaseAdmin.from("pipeline_jobs").insert({
      agency_id: agencyId,
      job_type: "LIVENESS_CHECK",
      status: "QUEUED",
      trigger_source: "AUTO_SCHEDULER",
      idempotency_key: idempotencyKey,
      expires_at: expiresAt,
      params_json: { limit: 30 },
    });

    if (!insertErr) {
      enqueued += 1;
    }
  }

  return { bakuToday, totalAgencies: agencyIds.length, enqueued, skipped };
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("Authorization") || "";
  const isCronAuthorized =
    Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;

  if (!isCronAuthorized) {
    const auth = await requireOperator(request);
    if (!auth.ok) {
      return auth.response;
    }
  }

  try {
    const result = await enqueueDailyLiveness();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Liveness cron xətası baş verdi.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
