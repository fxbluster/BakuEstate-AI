import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ActiveChannelNiche,
  InfoCreativeBrief,
  InfoCtaStyle,
  InfoExpectedVariantSpec,
  InfoFormatBlueprint,
  InfoHookArchetype,
  InfoPacingBucket,
  InfoVideoTopicSpec,
} from "./types";

const DIRECTOR_MODEL = "gemini-3.8-flash";

export interface InfoStyleBounds {
  min_scenes: number;
  max_scenes: number;
  default_scenes: number;
  allowed_motion_profiles: string[];
  allowed_caption_styles: string[];
  tts_speed_min: number;
  tts_speed_max: number;
  default_tts_speed: number;
}

export interface InfoStyleDefinition {
  id: string;
  skill_name: string;
  label: string;
  short_label: string;
  description: string;
  best_formats: InfoFormatBlueprint[];
  best_niches: ActiveChannelNiche[];
  default_typography_id: string;
  default_sfx_pack_id: string;
  bounds: InfoStyleBounds;
}

/**
 * Extensible Style Registry.
 * To add a 3rd/4th video style later, register one entry here —
 * the AI Director, trigger API, bridge prompt, and UI pick it up automatically.
 */
export const INFO_STYLE_REGISTRY: InfoStyleDefinition[] = [
  {
    id: "reel-studio-v8",
    skill_name: "reel-studio-v8",
    label: "2D Editorial Vektor",
    short_label: "Editorial v8",
    description:
      "Sürətli 2D editorial vektor, qrafik/plan, müqayisə, qiymət analizi və səhv siyahıları.",
    best_formats: ["comparison", "mistake_list", "price_breakdown", "myth_bust"],
    best_niches: ["AFFORDABLE", "GENERAL", "LUXURY"],
    default_typography_id: "v8_editorial",
    default_sfx_pack_id: "v8_sfx",
    bounds: {
      min_scenes: 10,
      max_scenes: 16,
      default_scenes: 12,
      allowed_motion_profiles: ["v8_cut_2s", "v8_cut_1_6s", "v8_kinetic_plus"],
      allowed_caption_styles: ["word_stroke_pop", "karaoke_gold_bar"],
      tts_speed_min: 0.95,
      tts_speed_max: 1.12,
      default_tts_speed: 1.02,
    },
  },
  {
    id: "diorama-doc-25d",
    skill_name: "diorama-doc-25d",
    label: "2.5D Ligne Claire Diorama",
    short_label: "Diorama 2.5D",
    description:
      "2.5D Ligne Claire / guaş illüstrasiyalı mini sənədli film, şəhər/rayon hekayəsi, əvvəl-sonra və ?? → ! sirr açılışı.",
    best_formats: ["story_case", "myth_bust", "comparison"],
    best_niches: ["GENERAL", "LUXURY", "AFFORDABLE"],
    default_typography_id: "diorama_doc_bold",
    default_sfx_pack_id: "diorama_sfx",
    bounds: {
      min_scenes: 8,
      max_scenes: 12,
      default_scenes: 10,
      allowed_motion_profiles: ["diorama_pan_zoom", "diorama_parallax_rich"],
      allowed_caption_styles: ["karaoke_full_sentence_gold"],
      tts_speed_min: 0.92,
      tts_speed_max: 1.05,
      default_tts_speed: 0.98,
    },
  },
];

export const INFO_STYLE_MAP = new Map<string, InfoStyleDefinition>(
  INFO_STYLE_REGISTRY.map((s) => [s.id, s])
);

const VALID_FORMATS: InfoFormatBlueprint[] = [
  "myth_bust",
  "price_breakdown",
  "mistake_list",
  "comparison",
  "story_case",
];
const VALID_HOOKS: InfoHookArchetype[] = [
  "WARNING_LOSS",
  "NUMBER_SHOCK",
  "QUESTION_SPLIT",
  "MYTH_FLIP",
];
const VALID_PACING: InfoPacingBucket[] = [
  "FAST_18_25",
  "STANDARD_26_34",
  "DEEP_35_45",
];
const VALID_CTAS: InfoCtaStyle[] = [
  "SAVE_SEND",
  "COMMENT_CHOICE",
  "CHECKLIST_DM",
  "SOFT_DISPATCH",
];

export interface InfoStylePlatformStat {
  renderer_version: string;
  style_label: string;
  platform: "TIKTOK" | "INSTAGRAM_REELS";
  videos: number;
  avg_views: number;
  avg_watch_sec: number | null;
  avg_saves: number;
  avg_comments: number;
  avg_shares: number;
  engagement_score: number;
}

export interface InfoGenePerformanceRow {
  dimension: "renderer_version" | "format_blueprint" | "hook_archetype" | "cta_style" | "pacing_bucket";
  value: string;
  videos: number;
  avg_views: number;
  avg_saves: number;
  avg_comments: number;
  avg_watch_sec: number | null;
  engagement_score: number;
}

export interface InfoPerformanceSummary {
  total_published_info_videos: number;
  by_style_platform: InfoStylePlatformStat[];
  by_gene: InfoGenePerformanceRow[];
}

function computeEngagementScore(m: {
  avg_views: number;
  avg_watch_sec: number | null;
  avg_saves: number;
  avg_comments: number;
  avg_shares: number;
}): number {
  return Math.round(
    m.avg_views +
      (m.avg_watch_sec ?? 0) * 40 +
      m.avg_saves * 80 +
      m.avg_comments * 100 +
      m.avg_shares * 120
  );
}

export async function summarizeInfoPerformance(
  supabase: SupabaseClient,
  agencyId: string
): Promise<InfoPerformanceSummary> {
  const { data: pubRows } = await supabase
    .from("publications")
    .select(
      "channel, views_count, likes_count, comments_count, shares_count, saves_count, avg_watch_sec, render_version_id, listings!inner(bina_id), render_versions(genome_id, ab_metadata)"
    )
    .eq("agency_id", agencyId)
    .eq("status", "PUBLISHED")
    .like("listings.bina_id", "INFO-%")
    .order("published_at", { ascending: false })
    .limit(120);

  const { data: genomeRows } = await supabase
    .from("video_genomes")
    .select(
      "id, renderer_version, format_blueprint, hook_archetype, pacing_bucket, cta_style"
    )
    .eq("agency_id", agencyId)
    .limit(200);

  const genomeById = new Map<
    string,
    {
      renderer_version: string;
      format_blueprint: string;
      hook_archetype: string;
      pacing_bucket: string;
      cta_style: string;
    }
  >();
  for (const g of genomeRows ?? []) {
    genomeById.set(String(g.id), {
      renderer_version: String(g.renderer_version || "reel-studio-v8"),
      format_blueprint: String(g.format_blueprint || "mistake_list"),
      hook_archetype: String(g.hook_archetype || "WARNING_LOSS"),
      pacing_bucket: String(g.pacing_bucket || "STANDARD_26_34"),
      cta_style: String(g.cta_style || "SAVE_SEND"),
    });
  }

  type Bucket = {
    videos: number;
    views: number;
    saves: number;
    comments: number;
    shares: number;
    watchSum: number;
    watchCount: number;
  };
  const emptyBucket = (): Bucket => ({
    videos: 0,
    views: 0,
    saves: 0,
    comments: 0,
    shares: 0,
    watchSum: 0,
    watchCount: 0,
  });

  const stylePlatformAgg = new Map<string, Bucket>();
  const geneAgg = new Map<string, Bucket>();

  const addTo = (map: Map<string, Bucket>, key: string, row: {
    views: number;
    saves: number;
    comments: number;
    shares: number;
    watch: number;
  }) => {
    const b = map.get(key) ?? emptyBucket();
    b.videos += 1;
    b.views += row.views;
    b.saves += row.saves;
    b.comments += row.comments;
    b.shares += row.shares;
    if (row.watch > 0) {
      b.watchSum += row.watch;
      b.watchCount += 1;
    }
    map.set(key, b);
  };

  let total = 0;
  for (const raw of pubRows ?? []) {
    total += 1;
    const chRaw = String(raw.channel || "").toUpperCase();
    const platform: "TIKTOK" | "INSTAGRAM_REELS" = chRaw.includes("TIKTOK")
      ? "TIKTOK"
      : "INSTAGRAM_REELS";
    const rvRaw = raw.render_versions as
      | { genome_id?: string | null; ab_metadata?: Record<string, unknown> | null }
      | Array<{ genome_id?: string | null; ab_metadata?: Record<string, unknown> | null }>
      | null
      | undefined;
    const rv = Array.isArray(rvRaw) ? rvRaw[0] : rvRaw;
    const genome = rv?.genome_id ? genomeById.get(String(rv.genome_id)) : undefined;
    const renderer =
      genome?.renderer_version ||
      (typeof rv?.ab_metadata?.renderer_version === "string"
        ? rv.ab_metadata.renderer_version
        : "reel-studio-v8");

    const metrics = {
      views: Math.max(0, Number(raw.views_count || 0)),
      saves: Math.max(0, Number(raw.saves_count || 0)),
      comments: Math.max(0, Number(raw.comments_count || 0)),
      shares: Math.max(0, Number(raw.shares_count || 0)),
      watch: Math.max(0, Number(raw.avg_watch_sec || 0)),
    };

    addTo(stylePlatformAgg, `${renderer}::${platform}`, metrics);
    addTo(geneAgg, `renderer_version::${renderer}`, metrics);
    if (genome) {
      addTo(geneAgg, `format_blueprint::${genome.format_blueprint}`, metrics);
      addTo(geneAgg, `hook_archetype::${genome.hook_archetype}`, metrics);
      addTo(geneAgg, `pacing_bucket::${genome.pacing_bucket}`, metrics);
      addTo(geneAgg, `cta_style::${genome.cta_style}`, metrics);
    }
  }

  const by_style_platform: InfoStylePlatformStat[] = [];
  for (const [k, b] of stylePlatformAgg.entries()) {
    const [renderer_version, platform] = k.split("::") as [
      string,
      "TIKTOK" | "INSTAGRAM_REELS",
    ];
    const avg_views = Math.round(b.views / b.videos);
    const avg_saves = Math.round((b.saves / b.videos) * 10) / 10;
    const avg_comments = Math.round((b.comments / b.videos) * 10) / 10;
    const avg_shares = Math.round((b.shares / b.videos) * 10) / 10;
    const avg_watch_sec =
      b.watchCount > 0 ? Math.round((b.watchSum / b.watchCount) * 10) / 10 : null;
    by_style_platform.push({
      renderer_version,
      style_label: INFO_STYLE_MAP.get(renderer_version)?.short_label || renderer_version,
      platform,
      videos: b.videos,
      avg_views,
      avg_watch_sec,
      avg_saves,
      avg_comments,
      avg_shares,
      engagement_score: computeEngagementScore({
        avg_views,
        avg_watch_sec,
        avg_saves,
        avg_comments,
        avg_shares,
      }),
    });
  }
  by_style_platform.sort((a, b) => b.engagement_score - a.engagement_score);

  const by_gene: InfoGenePerformanceRow[] = [];
  for (const [k, b] of geneAgg.entries()) {
    const [dimension, value] = k.split("::") as [
      InfoGenePerformanceRow["dimension"],
      string,
    ];
    const avg_views = Math.round(b.views / b.videos);
    const avg_saves = Math.round((b.saves / b.videos) * 10) / 10;
    const avg_comments = Math.round((b.comments / b.videos) * 10) / 10;
    const avg_shares = Math.round((b.shares / b.videos) * 10) / 10;
    const avg_watch_sec =
      b.watchCount > 0 ? Math.round((b.watchSum / b.watchCount) * 10) / 10 : null;
    by_gene.push({
      dimension,
      value,
      videos: b.videos,
      avg_views,
      avg_saves,
      avg_comments,
      avg_watch_sec,
      engagement_score: computeEngagementScore({
        avg_views,
        avg_watch_sec,
        avg_saves,
        avg_comments,
        avg_shares,
      }),
    });
  }
  by_gene.sort((a, b) => b.engagement_score - a.engagement_score);

  return {
    total_published_info_videos: total,
    by_style_platform,
    by_gene,
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function computeCanonicalGenomeHash(payload: Record<string, unknown>): string {
  const orderedKeys = Object.keys(payload).sort();
  const sortedObj: Record<string, unknown> = {};
  for (const k of orderedKeys) {
    sortedObj[k] = payload[k];
  }
  const canonical = JSON.stringify(sortedObj);
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function fallbackBriefForTopic(
  topic: InfoVideoTopicSpec,
  index: number
): InfoCreativeBrief {
  // Deterministic balanced multi-style fallback so both registered styles collect data.
  const useDiorama =
    index === 1 ||
    /baki|xirdalan|metro|rayon|seher|tarix|yeni-vs-kohne|masazir/i.test(
      topic.topic_slug
    );
  const style = INFO_STYLE_MAP.get(useDiorama ? "diorama-doc-25d" : "reel-studio-v8")!;
  const ctaCycle: InfoCtaStyle[] = ["SAVE_SEND", "COMMENT_CHOICE", "CHECKLIST_DM"];
  const hookCycle: InfoHookArchetype[] = [
    "WARNING_LOSS",
    "QUESTION_SPLIT",
    "NUMBER_SHOCK",
  ];
  const format: InfoFormatBlueprint = useDiorama
    ? "story_case"
    : topic.topic_slug.includes("vs")
      ? "comparison"
      : "mistake_list";

  return {
    renderer_version: style.id,
    skill_name: style.skill_name,
    style_label: style.label,
    format_blueprint: format,
    hook_archetype: hookCycle[index % hookCycle.length],
    pacing_bucket: useDiorama ? "DEEP_35_45" : "STANDARD_26_34",
    cta_style: ctaCycle[index % ctaCycle.length],
    scene_count_target: style.bounds.default_scenes,
    motion_profile: style.bounds.allowed_motion_profiles[0],
    caption_style: style.bounds.allowed_caption_styles[0],
    tts_speed: style.bounds.default_tts_speed,
    script_angle: topic.hook_idea,
    cta_prompt:
      ctaCycle[index % ctaCycle.length] === "COMMENT_CHOICE"
        ? "Sən hansını seçərdin? Şərhdə yaz!"
        : ctaCycle[index % ctaCycle.length] === "SAVE_SEND"
          ? "Ev alan dostuna göndər və yadda saxla!"
          : "Ətraflı yoxlama siyahısı üçün şərhdə '+' yaz!",
    director_reason: useDiorama
      ? "2.5D Diorama tərzi ilə vizual hekayə və şərhdə seçim (COMMENT_CHOICE) sınağı."
      : "2D Editorial v8 tərzi ilə sürətli məlumat və yadda saxlama (SAVE_SEND) fokuslu sınaq.",
    arm_role: index === 0 ? "CHAMPION" : index === 1 ? "CHALLENGER" : "EXPLORE",
  };
}

function sanitizeBrief(
  raw: Record<string, unknown> | null | undefined,
  fallback: InfoCreativeBrief
): InfoCreativeBrief {
  if (!raw || typeof raw !== "object") return fallback;
  const requestedStyleId = String(raw.renderer_version || fallback.renderer_version);
  const style = INFO_STYLE_MAP.get(requestedStyleId) ?? INFO_STYLE_MAP.get(fallback.renderer_version)!;

  const format_blueprint = VALID_FORMATS.includes(raw.format_blueprint as InfoFormatBlueprint)
    ? (raw.format_blueprint as InfoFormatBlueprint)
    : fallback.format_blueprint;
  const hook_archetype = VALID_HOOKS.includes(raw.hook_archetype as InfoHookArchetype)
    ? (raw.hook_archetype as InfoHookArchetype)
    : fallback.hook_archetype;
  const pacing_bucket = VALID_PACING.includes(raw.pacing_bucket as InfoPacingBucket)
    ? (raw.pacing_bucket as InfoPacingBucket)
    : fallback.pacing_bucket;
  const cta_style = VALID_CTAS.includes(raw.cta_style as InfoCtaStyle)
    ? (raw.cta_style as InfoCtaStyle)
    : fallback.cta_style;

  const rawScenes = Number(raw.scene_count_target);
  const scene_count_target = Number.isFinite(rawScenes)
    ? Math.round(clamp(rawScenes, style.bounds.min_scenes, style.bounds.max_scenes))
    : style.bounds.default_scenes;

  const rawMotion = String(raw.motion_profile || "");
  const motion_profile = style.bounds.allowed_motion_profiles.includes(rawMotion)
    ? rawMotion
    : style.bounds.allowed_motion_profiles[0];

  const rawCaption = String(raw.caption_style || "");
  const caption_style = style.bounds.allowed_caption_styles.includes(rawCaption)
    ? rawCaption
    : style.bounds.allowed_caption_styles[0];

  const rawSpeed = Number(raw.tts_speed);
  const tts_speed = Number.isFinite(rawSpeed)
    ? Math.round(clamp(rawSpeed, style.bounds.tts_speed_min, style.bounds.tts_speed_max) * 100) / 100
    : style.bounds.default_tts_speed;

  const rawArm = String(raw.arm_role || "").toUpperCase();
  const arm_role = (
    ["CHAMPION", "CHALLENGER", "EXPLORE", "BASELINE_FALLBACK"].includes(rawArm)
      ? rawArm
      : fallback.arm_role
  ) as InfoCreativeBrief["arm_role"];

  return {
    renderer_version: style.id,
    skill_name: style.skill_name,
    style_label: style.label,
    format_blueprint,
    hook_archetype,
    pacing_bucket,
    cta_style,
    scene_count_target,
    motion_profile,
    caption_style,
    tts_speed,
    script_angle:
      typeof raw.script_angle === "string" && raw.script_angle.trim()
        ? raw.script_angle.trim().slice(0, 220)
        : fallback.script_angle,
    cta_prompt:
      typeof raw.cta_prompt === "string" && raw.cta_prompt.trim()
        ? raw.cta_prompt.trim().slice(0, 140)
        : fallback.cta_prompt,
    director_reason:
      typeof raw.director_reason === "string" && raw.director_reason.trim()
        ? raw.director_reason.trim().slice(0, 220)
        : fallback.director_reason,
    arm_role,
  };
}

export async function decideInfoBatchPlan(params: {
  supabase: SupabaseClient;
  agencyId: string;
  targetDateBaku: string;
  topics: InfoVideoTopicSpec[];
}): Promise<{
  expectedVariants: InfoExpectedVariantSpec[];
  performance: InfoPerformanceSummary;
}> {
  const { supabase, agencyId, topics } = params;
  const performance = await summarizeInfoPerformance(supabase, agencyId);

  const fallbacks = topics.map((t, idx) => fallbackBriefForTopic(t, idx));
  let aiDecisions: Array<Record<string, unknown>> | null = null;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey && topics.length > 0) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const prompt = [
        "Sən BakuEstate-AI-ın Avtonom Məlumat Videosu Rejissorusan.",
        "QƏTİ QAYDA: Heç vaxt yeni stil uydurma! Yalnız aşağıdakı QEYDİYYATLI TƏRZLƏRDƏN (INFO_STYLE_REGISTRY) seç və yalnız onların icazə verilən kiçik parametrlərini (kadr sayı, animasiya profili, hook, format, CTA, səs sürəti, ssenari bucağı) tənzimlə.",
        "Məqsəd: Hər 3 hesab üçün mövzuya və keçmiş TikTok/Instagram performansına ən uyğun tərz + ssenari/CTA kombinasiyasını seçmək. Əgər hər iki tərz üzrə kifayət qədər data yoxdursa, ikisini də test et (məsələn, 2 editorial + 1 diorama və ya əksi).",
        `Qeydiyyatlı tərzlər: ${JSON.stringify(INFO_STYLE_REGISTRY)}`,
        `Keçmiş performans (tərz × platforma və genlər): ${JSON.stringify(performance)}`,
        `Bu günün mövzuları: ${JSON.stringify(topics)}`,
        `Yalnız JSON array qaytar (mövzularla eyni uzunluqda, ${topics.length} element). Hər elementdə bu sahələr olsun:`,
        `{ "bina_id": string, "renderer_version": "reel-studio-v8"|"diorama-doc-25d", "format_blueprint": "myth_bust"|"price_breakdown"|"mistake_list"|"comparison"|"story_case", "hook_archetype": "WARNING_LOSS"|"NUMBER_SHOCK"|"QUESTION_SPLIT"|"MYTH_FLIP", "pacing_bucket": "FAST_18_25"|"STANDARD_26_34"|"DEEP_35_45", "cta_style": "SAVE_SEND"|"COMMENT_CHOICE"|"CHECKLIST_DM"|"SOFT_DISPATCH", "scene_count_target": number, "motion_profile": string, "caption_style": string, "tts_speed": number, "script_angle": string (Azərbaycan dilində 1 cümlə), "cta_prompt": string (Azərbaycan dilində şərh/save/göndərmə çağırışı), "director_reason": string (Azərbaycan dilində niyə bu tərz və dəyişiklik seçildi, max 160 simvol), "arm_role": "CHAMPION"|"CHALLENGER"|"EXPLORE" }`,
      ].join("\n\n");

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12_000);
      try {
        const resp = await ai.models.generateContent({
          model: DIRECTOR_MODEL,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            temperature: 0.4,
          },
        });
        const text = resp.text?.trim() || "";
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          aiDecisions = parsed as Array<Record<string, unknown>>;
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // Deterministic multi-style fallback will be used seamlessly.
      aiDecisions = null;
    }
  }

  const expectedVariants: InfoExpectedVariantSpec[] = [];

  for (let i = 0; i < topics.length; i++) {
    const topic = topics[i];
    const matchedRaw =
      aiDecisions?.find((d) => String(d?.bina_id || "") === topic.bina_id) ??
      aiDecisions?.[i] ??
      null;
    const brief = sanitizeBrief(matchedRaw, fallbacks[i]);
    const style = INFO_STYLE_MAP.get(brief.renderer_version)!;

    const hashPayload: Record<string, unknown> = {
      schema_version: 1,
      platform_variant: "SHARED",
      renderer_version: brief.renderer_version,
      reference_ids: [],
      format_blueprint: brief.format_blueprint,
      hook_archetype: brief.hook_archetype,
      pacing_bucket: brief.pacing_bucket,
      cta_style: brief.cta_style,
      palette_json: { scene_count_target: brief.scene_count_target },
      typography_id: style.default_typography_id,
      motion_profile: brief.motion_profile,
      caption_style: brief.caption_style,
      voice_id: "JBFqnCBsd6RMkjVDRZzb",
      tts_speed: brief.tts_speed,
      sfx_pack_id: style.default_sfx_pack_id,
      mutation_diff: [
        {
          field: "renderer_version",
          value: brief.renderer_version,
          scene_count_target: brief.scene_count_target,
        },
      ],
      mutated_dimension: brief.arm_role === "CHAMPION" ? null : "renderer_version",
    };

    const genomeSpecHash = computeCanonicalGenomeHash(hashPayload);

    let genomeId: string | null = null;
    const { data: existingGenome } = await supabase
      .from("video_genomes")
      .select("id")
      .eq("agency_id", agencyId)
      .eq("genome_spec_hash", genomeSpecHash)
      .maybeSingle();

    if (existingGenome?.id) {
      genomeId = String(existingGenome.id);
    } else {
      const { data: insertedGenome } = await supabase
        .from("video_genomes")
        .insert({
          agency_id: agencyId,
          genome_spec_hash: genomeSpecHash,
          schema_version: 1,
          platform_variant: "SHARED",
          renderer_version: brief.renderer_version,
          reference_ids: [],
          format_blueprint: brief.format_blueprint,
          hook_archetype: brief.hook_archetype,
          pacing_bucket: brief.pacing_bucket,
          cta_style: brief.cta_style,
          palette_json: { scene_count_target: brief.scene_count_target },
          typography_id: style.default_typography_id,
          motion_profile: brief.motion_profile,
          caption_style: brief.caption_style,
          voice_id: "JBFqnCBsd6RMkjVDRZzb",
          tts_speed: brief.tts_speed,
          sfx_pack_id: style.default_sfx_pack_id,
          mutation_diff: hashPayload.mutation_diff,
          mutated_dimension: hashPayload.mutated_dimension,
        })
        .select("id")
        .maybeSingle();
      if (insertedGenome?.id) {
        genomeId = String(insertedGenome.id);
      }
    }

    expectedVariants.push({
      bina_id: topic.bina_id,
      niche: topic.niche,
      platform_variant: "SHARED",
      renderer_version: brief.renderer_version,
      skill_name: brief.skill_name,
      genome_id: genomeId,
      genome_spec_hash: genomeSpecHash,
      arm_role: brief.arm_role,
      creative_brief: brief,
    });
  }

  return { expectedVariants, performance };
}
