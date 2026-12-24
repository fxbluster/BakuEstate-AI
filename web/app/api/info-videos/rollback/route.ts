import { NextResponse } from "next/server";
import { requireOperator } from "@/lib/auth/resolve-operator";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CreativePlaybookVersion } from "@/lib/types";

const BASELINE_VERSION_ID = "FIXED_V8_BASELINE";

interface RollbackBody {
  target_version_id?: string;
}

export async function POST(request: Request) {
  const auth = await requireOperator(request, ["ADMIN", "SMM"]);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => ({}))) as RollbackBody;
  const targetVersionId =
    typeof body.target_version_id === "string"
      ? body.target_version_id.trim()
      : "";

  if (!targetVersionId) {
    return NextResponse.json(
      { ok: false, error: "target_version_id tələb olunur." },
      { status: 400 }
    );
  }

  const agencyId = auth.operator.agencyId;
  const supabase = createAdminClient();

  const { data: settings, error: settingsErr } = await supabase
    .from("agency_settings")
    .select("niche_rules_json")
    .eq("agency_id", agencyId)
    .maybeSingle();

  if (settingsErr) {
    return NextResponse.json(
      { ok: false, error: settingsErr.message },
      { status: 500 }
    );
  }

  const nicheRules =
    (settings?.niche_rules_json as Record<string, unknown> | null) ?? {};
  const versions = Array.isArray(nicheRules.creative_playbook_versions)
    ? (nicheRules.creative_playbook_versions as CreativePlaybookVersion[])
    : [];

  let matchedVersion: CreativePlaybookVersion | null = null;
  if (targetVersionId !== BASELINE_VERSION_ID) {
    matchedVersion =
      versions.find((v) => v?.version_id === targetVersionId) ?? null;
    if (!matchedVersion) {
      return NextResponse.json(
        {
          ok: false,
          error: `Playbook versiyası tapılmadı: ${targetVersionId}`,
        },
        { status: 404 }
      );
    }
  }

  const mirroredPlaybook =
    targetVersionId === BASELINE_VERSION_ID
      ? {
          version_id: BASELINE_VERSION_ID,
          version: 0,
          source: "ROLLBACK_BASELINE",
          last_refreshed_at: new Date().toISOString(),
          proven_rules: [],
          anti_patterns: [],
          replication_queue: [],
          platform_overrides: {},
          note: "Manual rollback to FIXED_V8_BASELINE",
        }
      : {
          version_id: matchedVersion!.version_id,
          created_at: matchedVersion!.created_at,
          source: matchedVersion!.source,
          last_refreshed_at: new Date().toISOString(),
          proven_rules: matchedVersion!.rules ?? [],
          platform_overrides: matchedVersion!.platform_overrides ?? {},
          note: matchedVersion!.note ?? null,
        };

  // Atomically patch active_version_id and mirrored creative_playbook.
  // RUNNING jobs stay untouched on their pinned genome_id.
  const { error: activeRpcErr } = await supabase.rpc("patch_niche_rules_key", {
    p_agency_id: agencyId,
    p_key: "active_version_id",
    p_value: targetVersionId,
  });

  if (activeRpcErr) {
    return NextResponse.json(
      { ok: false, error: activeRpcErr.message },
      { status: 500 }
    );
  }

  const { error: playbookRpcErr } = await supabase.rpc(
    "patch_niche_rules_key",
    {
      p_agency_id: agencyId,
      p_key: "creative_playbook",
      p_value: mirroredPlaybook,
    }
  );

  if (playbookRpcErr) {
    return NextResponse.json(
      { ok: false, error: playbookRpcErr.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    active_version_id: targetVersionId,
    creative_playbook: mirroredPlaybook,
  });
}
