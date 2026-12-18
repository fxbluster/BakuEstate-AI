import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { searchParams } = new URL(request.url);
  const binaId = searchParams.get("bina_id")?.trim();
  if (!binaId) {
    return NextResponse.json(
      { ok: false, error: "bina_id tələb olunur." },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();
  const { data: listing, error: listingErr } = await supabase
    .from("listings")
    .select("*")
    .eq("agency_id", auth.operator.agencyId)
    .eq("bina_id", binaId)
    .maybeSingle();

  if (listingErr || !listing) {
    return NextResponse.json(
      { ok: false, error: "Elan tapılmadı." },
      { status: 404 }
    );
  }

  const { data: renders } = await supabase
    .from("render_versions")
    .select("*")
    .eq("listing_id", listing.id)
    .eq("status", "COMPLETED")
    .order("version_num", { ascending: false })
    .limit(1);

  return NextResponse.json({
    ok: true,
    listing,
    render: renders?.[0] ?? null,
  });
}
