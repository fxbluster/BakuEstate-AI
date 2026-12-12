import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseNonNegativeInt(val: unknown): number | null {
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
    return null;
  }
  return Math.round(val);
}

export async function POST(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) return auth.response;

  const { role, agencyId } = auth.operator;
  if (role !== "ADMIN" && role !== "SMM" && role !== "BROKER") {
    return NextResponse.json(
      { ok: false, error: "Metrikaları yeniləmək üçün icazəniz yoxdur." },
      { status: 403 }
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Yanlış JSON formatı." }, { status: 400 });
  }

  const publicationId =
    typeof body.publication_id === "string" ? body.publication_id.trim() : "";
  if (!UUID_REGEX.test(publicationId)) {
    return NextResponse.json(
      { ok: false, error: "Etibarlı publication_id tələb olunur." },
      { status: 400 }
    );
  }

  const viewsCount = parseNonNegativeInt(body.views_count);
  const likesCount = parseNonNegativeInt(body.likes_count);
  const commentsCount = parseNonNegativeInt(body.comments_count);
  const sharesCount = parseNonNegativeInt(body.shares_count);

  if (
    viewsCount === null ||
    likesCount === null ||
    commentsCount === null ||
    sharesCount === null
  ) {
    return NextResponse.json(
      { ok: false, error: "Bütün metrikalar mənfi olmayan tam ədəd olmalıdır." },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();
  const { data: updated, error } = await supabase
    .from("publications")
    .update({
      views_count: viewsCount,
      likes_count: likesCount,
      comments_count: commentsCount,
      shares_count: sharesCount,
      telemetry_status: "MANUAL",
      last_scraped_at: new Date().toISOString(),
    })
    .eq("id", publicationId)
    .eq("agency_id", agencyId)
    .select("id, views_count, likes_count, comments_count, shares_count, telemetry_status")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message || "Metrikalar yenilənmədi." },
      { status: 500 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { ok: false, error: "Paylaşım tapılmadı və ya icazə yoxdur." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, data: updated });
}
