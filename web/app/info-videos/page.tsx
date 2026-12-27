import { createClient, getServerSessionMember } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getDemoInfoVideosProps, isLocalDemoMode } from "@/lib/local-demo-data";
import { getOperationalBakuDateParts } from "@/lib/growth-roadmap";
import {
  INFO_STYLE_REGISTRY,
  summarizeInfoPerformance,
} from "@/lib/info-style-director";
import {
  InfoVideosClient,
  type InfoEngineHealth,
  type InfoVideoItem,
} from "@/components/InfoVideosClient";
import type {
  CreativePlaybook,
  InfoMacroGenLiftRow,
} from "@/components/AdaptiveEvolutionPanel";
import type {
  InfoQuarantineMap,
  InfoVideoJobRow,
  VideoGenomeRow,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function InfoVideosPage() {
  const todayBaku = getOperationalBakuDateParts(new Date()).date_baku;

  if (isLocalDemoMode()) {
    return <InfoVideosClient {...getDemoInfoVideosProps()} />;
  }

  if (!isSupabaseConfigured()) {
    return (
      <InfoVideosClient
        todayBaku={todayBaku}
        jobs={[]}
        videos={[]}
        genomeCount={0}
        activeVersionId="FIXED_V8_BASELINE"
        creativePlaybook={null}
        infoQuarantine={{}}
        infoMacroGenLift={[]}
        infoEngineHealth={null}
        memberRole={null}
      />
    );
  }

  const [supabase, member] = await Promise.all([
    createClient(),
    getServerSessionMember(),
  ]);

  const agencyId = member?.agency_id ?? null;

  const [jobsRes, listingsRes, genomesRes, settingsRes, stylePerformance] =
    await Promise.all([
    agencyId
      ? supabase
          .from("info_video_jobs")
          .select("*")
          .eq("agency_id", agencyId)
          .order("target_date_baku", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [] }),
    agencyId
      ? supabase
          .from("listings")
          .select(
            "id, bina_id, title, pipeline_status, editorial_status, created_at, photo_urls, render_versions(id, version_num, status, duration_seconds, video_cdn_url, platform_variant, arm_role, qa_status, qa_report_json, genome_id, ab_metadata, created_at)"
          )
          .eq("agency_id", agencyId)
          .like("bina_id", "INFO-%")
          .order("created_at", { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [] }),
    agencyId
      ? supabase
          .from("video_genomes")
          .select(
            "id, platform_variant, format_blueprint, hook_archetype, pacing_bucket, cta_style, renderer_version, voice_id, tts_speed, mutated_dimension, created_at"
          )
          .eq("agency_id", agencyId)
          .order("created_at", { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [] }),
    agencyId
      ? supabase
          .from("agency_settings")
          .select("niche_rules_json")
          .eq("agency_id", agencyId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    agencyId
      ? summarizeInfoPerformance(supabase, agencyId).catch(() => null)
      : Promise.resolve(null),
  ]);

  const jobs = (jobsRes.data as InfoVideoJobRow[] | null) ?? [];
  const genomes = (genomesRes.data as VideoGenomeRow[] | null) ?? [];
  const genomeMap = new Map<string, VideoGenomeRow>();
  for (const g of genomes) {
    genomeMap.set(g.id, g);
  }

  type RawRender = {
    id: string;
    version_num?: number | null;
    status?: string | null;
    duration_seconds?: number | string | null;
    video_cdn_url?: string | null;
    platform_variant?: string | null;
    arm_role?: string | null;
    qa_status?: string | null;
    qa_report_json?: Record<string, unknown> | null;
    genome_id?: string | null;
    ab_metadata?: Record<string, unknown> | null;
    created_at?: string | null;
  };

  type RawListing = {
    id: string;
    bina_id: string;
    title?: string | null;
    pipeline_status?: string | null;
    editorial_status?: string | null;
    created_at?: string | null;
    photo_urls?: string[] | null;
    render_versions?: RawRender | RawRender[] | null;
  };

  const rawListings = (listingsRes.data as RawListing[] | null) ?? [];
  const videos: InfoVideoItem[] = rawListings.map((l) => {
    const rvs = Array.isArray(l.render_versions)
      ? l.render_versions
      : l.render_versions
        ? [l.render_versions]
        : [];
    const sorted = [...rvs].sort(
      (a, b) => Number(b.version_num ?? 0) - Number(a.version_num ?? 0)
    );
    const rv = sorted[0] ?? null;
    const ab = (rv?.ab_metadata ?? {}) as Record<string, unknown>;
    const genome = rv?.genome_id ? genomeMap.get(rv.genome_id) ?? null : null;
    const fallbackPhoto =
      Array.isArray(l.photo_urls) && l.photo_urls[0]
        ? String(l.photo_urls[0])
        : null;
    const coverUrl =
      typeof ab.cover_cdn_url === "string" && ab.cover_cdn_url
        ? ab.cover_cdn_url
        : fallbackPhoto;

    return {
      listing_id: l.id,
      bina_id: l.bina_id,
      title: l.title ?? l.bina_id,
      listing_status: l.pipeline_status ?? l.editorial_status ?? "UNKNOWN",
      created_at: rv?.created_at ?? l.created_at ?? null,
      render_id: rv?.id ?? null,
      version_num: rv?.version_num ?? null,
      render_status: rv?.status ?? null,
      duration_seconds:
        rv?.duration_seconds != null ? Number(rv.duration_seconds) : null,
      video_cdn_url: rv?.video_cdn_url ?? null,
      cover_url: coverUrl,
      target_account_handle:
        typeof ab.target_account_handle === "string"
          ? ab.target_account_handle
          : null,
      topic_slug: typeof ab.topic_slug === "string" ? ab.topic_slug : null,
      platform_variant: rv?.platform_variant ?? "SHARED",
      arm_role: rv?.arm_role ?? null,
      qa_status: rv?.qa_status ?? null,
      genome: genome
        ? {
            id: genome.id,
            format_blueprint: genome.format_blueprint,
            hook_archetype: genome.hook_archetype,
            pacing_bucket: genome.pacing_bucket,
            cta_style: genome.cta_style,
            renderer_version: genome.renderer_version,
            mutated_dimension: genome.mutated_dimension ?? null,
          }
        : null,
    };
  });

  const nicheRules = (settingsRes.data?.niche_rules_json ?? {}) as {
    active_version_id?: string;
    creative_playbook?: CreativePlaybook;
    info_quarantine?: InfoQuarantineMap;
    info_engine_health?: InfoEngineHealth | null;
  };

  const creativePlaybook =
    nicheRules.creative_playbook && typeof nicheRules.creative_playbook === "object"
      ? nicheRules.creative_playbook
      : null;

  const activeVersionId =
    nicheRules.active_version_id ||
    creativePlaybook?.active_version_id ||
    creativePlaybook?.version_id ||
    `v${creativePlaybook?.version ?? 1}`;

  const infoQuarantine: InfoQuarantineMap =
    nicheRules.info_quarantine ?? creativePlaybook?.info_quarantine ?? {};

  const infoMacroGenLift: InfoMacroGenLiftRow[] = Array.isArray(
    creativePlaybook?.macro_gen_lift
  )
    ? creativePlaybook!.macro_gen_lift!
    : [];

  return (
    <InfoVideosClient
      todayBaku={todayBaku}
      jobs={jobs}
      videos={videos}
      genomeCount={genomes.length}
      activeVersionId={activeVersionId}
      creativePlaybook={creativePlaybook}
      infoQuarantine={infoQuarantine}
      infoMacroGenLift={infoMacroGenLift}
      infoEngineHealth={nicheRules.info_engine_health ?? null}
      stylePerformance={stylePerformance}
      registeredStyles={INFO_STYLE_REGISTRY.map((s) => ({
        id: s.id,
        label: s.label,
        short_label: s.short_label,
        description: s.description,
        min_scenes: s.bounds.min_scenes,
        max_scenes: s.bounds.max_scenes,
      }))}
      memberRole={member?.role ?? null}
    />
  );
}
