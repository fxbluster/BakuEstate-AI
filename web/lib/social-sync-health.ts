import type { SupabaseClient } from "@supabase/supabase-js";

export interface PlatformSyncHealth {
  ok: boolean;
  errors: string[];
  last_attempt_at: string;
  last_success_at?: string | null;
  updated_count: number;
}

export interface SocialSyncHealth {
  instagram?: PlatformSyncHealth;
  tiktok?: PlatformSyncHealth;
}

export async function saveSocialSyncHealth(
  supabase: SupabaseClient,
  agencyId: string,
  platform: "instagram" | "tiktok",
  result: { errors: string[]; updatedCount: number },
  extraRulesPatch?: Record<string, unknown>
): Promise<void> {
  try {
    const { data: latest } = await supabase
      .from("agency_settings")
      .select("niche_rules_json")
      .eq("agency_id", agencyId)
      .maybeSingle();

    const currentRules =
      (latest?.niche_rules_json as Record<string, unknown> | null) || {};
    const prevHealth =
      (currentRules.social_sync_health as SocialSyncHealth | undefined) || {};
    const prevPlatform = prevHealth[platform];
    const nowIso = new Date().toISOString();
    const isOk = result.errors.length === 0;

    const nextPlatform: PlatformSyncHealth = {
      ok: isOk,
      errors: result.errors.slice(0, 5),
      last_attempt_at: nowIso,
      last_success_at: isOk ? nowIso : (prevPlatform?.last_success_at ?? null),
      updated_count: result.updatedCount,
    };

    const nextRules: Record<string, unknown> = {
      ...currentRules,
      ...(extraRulesPatch || {}),
      social_sync_health: {
        ...prevHealth,
        [platform]: nextPlatform,
      },
    };

    await supabase
      .from("agency_settings")
      .update({ niche_rules_json: nextRules })
      .eq("agency_id", agencyId);
  } catch {
    // Non-fatal: health persistence should never break sync endpoint response
  }
}
