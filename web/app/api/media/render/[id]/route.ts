import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { resolvePlayableRenderUrl } from "@/lib/r2-media";

export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOperator(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { operator } = auth;

  const { id } = await context.params;
  const renderId = decodeURIComponent(id || "").trim();
  if (!UUID_REGEX.test(renderId)) {
    return NextResponse.json(
      { error: "Etibarsız render versiyası ID-si." },
      { status: 400 }
    );
  }

  const supabaseAdmin = createAdminClient();
  const { data: render, error: renderErr } = await supabaseAdmin
    .from("render_versions")
    .select(
      "id, listing_id, storage_provider, storage_object_path, video_cdn_url, ab_metadata, storage_pruned_at"
    )
    .eq("id", renderId)
    .maybeSingle();

  if (renderErr || !render) {
    return NextResponse.json(
      { error: "Video render versiyası tapılmadı." },
      { status: 404 }
    );
  }

  const { data: listing, error: listingErr } = await supabaseAdmin
    .from("listings")
    .select("id, agency_id")
    .eq("id", render.listing_id)
    .maybeSingle();

  if (
    listingErr ||
    !listing ||
    (listing.agency_id && listing.agency_id !== operator.agencyId)
  ) {
    return NextResponse.json(
      { error: "Video render versiyası tapılmadı." },
      { status: 404 }
    );
  }

  if (render.storage_pruned_at) {
    return NextResponse.json(
      { error: "Video faylı saxlancdan təmizlənib." },
      { status: 410 }
    );
  }

  const reqUrl = new URL(request.url);
  const kind = reqUrl.searchParams.get("kind");
  const abMeta =
    render.ab_metadata && typeof render.ab_metadata === "object"
      ? (render.ab_metadata as Record<string, unknown>)
      : null;

  const targetRender =
    kind === "cover" && abMeta
      ? {
          storage_provider: render.storage_provider ?? "r2",
          storage_object_path:
            typeof abMeta.cover_object_path === "string"
              ? abMeta.cover_object_path
              : null,
          video_cdn_url:
            typeof abMeta.cover_cdn_url === "string"
              ? abMeta.cover_cdn_url
              : null,
        }
      : render;

  const playableUrl = await resolvePlayableRenderUrl(targetRender, {
    expiresInSeconds: 3600,
  });

  if (!playableUrl) {
    return NextResponse.json(
      { error: "Video linki hazır deyil." },
      { status: 404 }
    );
  }

  const isDownload = reqUrl.searchParams.get("download") === "1";
  if (isDownload) {
    const upstream = await fetch(playableUrl, { cache: "no-store" });
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { error: "Fayl yüklənə bilmədi." },
        { status: 502 }
      );
    }
    const ext = kind === "cover" ? "png" : "mp4";
    const filename =
      kind === "cover"
        ? `bakuestate_cover_${renderId.slice(0, 8)}.${ext}`
        : `bakuestate_video_${renderId.slice(0, 8)}.${ext}`;
    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type":
          upstream.headers.get("content-type") ||
          (kind === "cover" ? "image/png" : "video/mp4"),
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  return NextResponse.redirect(playableUrl, {
    status: 307,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
