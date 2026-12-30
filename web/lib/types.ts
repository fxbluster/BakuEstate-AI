export type Currency = "AZN" | "USD" | "EUR";
export type Archetype = "budget" | "luxury" | "villa" | "commercial";
export type DuplicateResolution =
  | "NONE"
  | "PENDING_REVIEW"
  | "CONFIRMED_DUPLICATE"
  | "FALSE_POSITIVE";
export type SourceAvailability =
  | "ACTIVE"
  | "REMOVED_ON_BINA"
  | "CONFIRMED_SOLD";
export type PipelineStatus =
  | "NEW"
  | "QUEUED"
  | "RENDERING"
  | "DRAFT_READY"
  | "DISPATCHED"
  | "FAILED"
  | "SKIPPED_DUPLICATE";
export type EditorialStatus =
  | "PENDING_REVIEW"
  | "APPROVED"
  | "PUBLISHED"
  | "NEEDS_RERENDER"
  | "REJECTED"
  | "ARCHIVED";
export type OwnerOutreachStatus =
  | "NOT_CONTACTED"
  | "CONTACTED"
  | "AVAILABILITY_CONFIRMED"
  | "COMMISSION_AGREED"
  | "UNRESPONSIVE"
  | "REFUSED_AGENT"
  | "OWNER_SOLD";
export type CommissionType = "PERCENT" | "FIXED_AZN" | "NONE";

export type ListingEventType =
  | "SCRAPED_NEW"
  | "PRICE_CHANGED"
  | "KUPCA_CHANGED"
  | "PHOTOS_CHANGED"
  | "REMOVED_ON_BINA"
  | "DUPLICATE_FLAGGED"
  | "STATUS_CHANGED"
  | "OWNER_UPDATED";

export type EventActor =
  | "scraper"
  | "liveness_poller"
  | "web_user"
  | "telegram_user"
  | "local_worker"
  | "migration";

export type RenderTriggerReason =
  | "AUTO_INITIAL"
  | "AUTO_PRICE_DROP"
  | "MANUAL_RERENDER"
  | "SCRIPT_ANGLE"
  | "VOICE_SWITCH";

export type RenderStatus =
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "SUPERSEDED";

export type PublicationChannel =
  | "INSTAGRAM_REELS"
  | "TIKTOK"
  | "YOUTUBE_SHORTS"
  | "TELEGRAM"
  | "WHATSAPP_STATUS";

export type PublicationStatus =
  | "DRAFT"
  | "DRAFT_READY"
  | "READY_TO_PUBLISH"
  | "PUBLISHED"
  | "ARCHIVED"
  | "REMOVED";

export type PreflightStatus =
  | "UNCHECKED"
  | "PENDING"
  | "CHECKING"
  | "PASSED"
  | "PRICE_CHANGED"
  | "PRICE_MISMATCH"
  | "REMOVED_ON_BINA"
  | "FAILED"
  | "ERROR";

export type ActiveChannelNiche = "LUXURY" | "AFFORDABLE" | "GENERAL";
export type ChannelNiche = ActiveChannelNiche | "TIKTOK";

export type AgencyRole = "ADMIN" | "BROKER" | "SMM";

export interface AgencyMember {
  user_id: string;
  agency_id: string;
  role: AgencyRole;
  display_name: string;
  whatsapp_phone: string | null;
  telegram_chat_id: string | null;
  commission_split_pct: number;
  is_active: boolean;
  created_at: string;
  email?: string | null;
}

export interface SocialChannelProfile {
  handle?: string;
  url?: string;
  tiktok_url?: string;
}

export interface VisualPackState {
  active_pack_id: string;
  previous_pack_id: string | null;
  last_known_good_pack_id: string | null;
  promoted_at: string | null;
  consecutive_clean_renders: number;
  consecutive_fallbacks: number;
  quarantined_packs: Record<string, string>;
}

export interface VeoQaSummary {
  status: "PASS" | "FALLBACK" | "QA_UNAVAILABLE";
  candidates: Array<{
    slot: number;
    candidate_index: number;
    selected: boolean;
    status: string;
    stage_a: {
      duration_sec: number;
      yavg: number;
      frame_diff: number;
      passed: boolean;
    };
    sub_scores: Record<string, number> | null;
    overall_score: number | null;
    severe_artifacts: string[];
    reason: string;
  }>;
}

export interface WeeklyEditorProposal {
  id: string;
  target_pack_id: string;
  change_type: "overlay_pack" | "editorial_beat";
  summary_az: string;
  hypothesis: string;
  evidence_urls: string[];
}

export interface AgencySettings {
  agency_id: string;
  public_phone: string;
  telegram_chat_id: string | null;
  niche_rules_json: {
    luxury_min_azn: number;
    affordable_max_azn: number;
    viral_drop_pct: number;
    channels?: Partial<Record<ChannelNiche, SocialChannelProfile>>;
    visual_pack_state?: VisualPackState;
    [key: string]: unknown;
  };
  social_api_mode: "OFFICIAL" | "TELEGRAM_FALLBACK";
  watermark_preset_json: Record<string, unknown>;
  monthly_ai_budget_usd: number;
  ai_rate_limit_rpm: number;
  auto_render_enabled?: boolean;
  updated_at: string;
}

export interface AgentMessage {
  id: string;
  conversation_id: string;
  agency_id: string;
  operator_id: string;
  sender_type: "USER" | "AGENT" | "SYSTEM";
  sender_name: string;
  content: string;
  action_payload: Record<string, unknown>;
  seq_num: number;
  created_at: string;
}

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  hasNextPage: boolean;
}

export type CockpitPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export type CockpitStatus = "PENDING" | "EXECUTED" | "DISMISSED" | "SNOOZED";

export interface CockpitCard {
  id: string;
  agency_id?: string;
  lead_id: string | null;
  listing_id: string | null;
  channel: string;
  priority: CockpitPriority | string;
  headline: string;
  draft_text: string | null;
  reason: string | null;
  sentinel_warning: string | null;
  status: CockpitStatus | string;
  created_at: string;
  target_uri: string | null;
  strategic_rationale?: string | null;
  assigned_agent_id?: string | null;
  created_by?: string | null;
  expires_at?: string | null;
  owner_id?: string | null;
}

export type LeadTimelineActor =
  | "OPERATOR"
  | "BUYER"
  | "SELLER"
  | "AI_SENTINEL"
  | "AI_SCRIBE"
  | "AI_STRATEGIST"
  | "AI_JANITOR";

export type LeadTimelineEventType =
  | "INQUIRY"
  | "OBJECTION"
  | "CALL_LOG"
  | "OFFER"
  | "COMMISSION_AGREED"
  | "SHOWING_SCHEDULED"
  | "DEAL_CLOSED"
  | "DEAL_LOST";

export interface LeadTimelineEvent {
  id: string;
  lead_id: string | null;
  listing_id: string | null;
  actor: LeadTimelineActor | string;
  event_type: LeadTimelineEventType | string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export type TelemetryStatus = "PENDING" | "ACTIVE" | "FROZEN" | "ERROR";

export type HookType =
  | "PRICE_FIRST"
  | "LOCATION_FIRST"
  | "LUXURY_LIFESTYLE"
  | "STORY_HOOK";

export type DurationBucket = "SHORT_25_30" | "LONG_40_50";

export type LeadSourceChannel =
  | "IG_DM"
  | "WHATSAPP"
  | "TIKTOK_DM"
  | "CALL"
  | "TELEGRAM"
  | "REFERRAL";

export type LeadStage =
  | "NEW_INQUIRY"
  | "QUALIFIED"
  | "VIEWING_SCHEDULED"
  | "VIEWED"
  | "NEGOTIATING"
  | "DEPOSIT"
  | "WON_CLOSED"
  | "LOST"
  | "COLD";

export type LeadListingRelation =
  | "INQUIRED"
  | "PITCHED"
  | "VIEWED"
  | "REJECTED"
  | "OFFERED";

export type FollowUpEntityType =
  | "BUYER_LEAD"
  | "OWNER_OUTREACH"
  | "DUPLICATE_REVIEW";

export type TaskPriority = "LOW" | "NORMAL" | "HIGH";
export type TaskStatus = "OPEN" | "SNOOZED" | "DONE" | "CANCELLED";

export type JobType =
  | "SCRAPE_NEW"
  | "RENDER_INITIAL"
  | "RENDER_PRICE_DROP"
  | "RERENDER"
  | "LIVENESS_CHECK"
  | "SYNC_SOCIAL_METRICS"
  | "PREFLIGHT_CHECK"
  | "TELEGRAM_DISPATCH";

export type JobTriggerSource =
  | "AUTO_SCHEDULER"
  | "WEB_UI"
  | "TELEGRAM_WEBHOOK";

export type JobStatus =
  | "QUEUED"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED";

export interface Listing {
  id: string;
  bina_id: string;
  url: string;
  duplicate_of_listing_id: string | null;
  duplicate_confidence: number | null;
  duplicate_resolution: DuplicateResolution;
  photo_urls_hash: string | null;
  content_revision: number;
  last_rendered_revision: number | null;
  title: string | null;
  price: number | null;
  currency: Currency;
  price_azn_normalized: number;
  location: string | null;
  district_normalized: string | null;
  address: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors: number | null;
  has_bill_of_sale: boolean;
  is_owner: boolean;
  contact_name: string | null;
  owner_phone_raw: string | null;
  owner_phone_normalized: string | null;
  photo_urls: string[];
  description: string | null;
  archetype: Archetype;
  source_availability: SourceAvailability;
  first_seen_at: string;
  last_seen_at: string;
  last_checked_at: string | null;
  pipeline_status: PipelineStatus;
  editorial_status: EditorialStatus;
  owner_outreach_status: OwnerOutreachStatus;
  commission_type: CommissionType | null;
  commission_value: number | null;
  owner_min_price_azn: number | null;
  owner_last_contacted_at: string | null;
  owner_next_checkin_at: string | null;
  owner_notes: string | null;
  last_auto_rendered_at: string | null;
  source_type?: "BINA_AZ" | "OFF_MARKET";
  canonical_niche?: ChannelNiche;
  created_at: string;
  updated_at: string;
}

export interface ListingEvent {
  id: string;
  listing_id: string;
  event_type: ListingEventType;
  old_value_json: Record<string, unknown> | null;
  new_value_json: Record<string, unknown> | null;
  price_delta_pct: number | null;
  triggered_job_id: string | null;
  actor: EventActor;
  created_at: string;
  listings?: Pick<Listing, "id" | "bina_id" | "title" | "price_azn_normalized" | "location"> | null;
}

export interface RenderVersion {
  id: string;
  listing_id: string;
  version_num: number;
  content_revision: number;
  trigger_reason: RenderTriggerReason;
  script_angle: string | null;
  voice_engine: string | null;
  voice_id: string | null;
  model_id: string | null;
  script_text: string | null;
  local_video_path: string | null;
  storage_object_path: string | null;
  storage_provider?: string | null;
  video_cdn_url: string | null;
  duration_seconds: number | null;
  status: RenderStatus;
  hook_type: HookType | null;
  duration_bucket: DurationBucket | null;
  rendered_price?: number | null;
  rendered_currency?: string | null;
  /**
   * Structured render/A-B metadata. May include:
   * - `contact_sheet_url`: public URL of the 5-frame QA contact sheet JPEG
   * - `contact_sheet_object_path`: storage object path for the contact sheet
   * - `visual_pack_id`: active visual pack rendered (e.g. "overlay_v2")
   * - `ai_video_usage`: ElevenLabs/Veo credit usage payload
   * - `veo_qa`: sibling `VeoQaSummary` object
   */
  ab_metadata?: {
    contact_sheet_url?: string | null;
    contact_sheet_object_path?: string | null;
    visual_pack_id?: string | null;
    ai_video_usage?: Record<string, unknown> | null;
    veo_qa?: VeoQaSummary | null;
    [key: string]: unknown;
  } | null;
  telegram_message_id: string | null;
  storage_pruned_at: string | null;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface Publication {
  id: string;
  listing_id: string;
  render_version_id: string | null;
  channel: PublicationChannel;
  post_url: string | null;
  caption_used: string | null;
  status: PublicationStatus;
  published_at: string | null;
  verified_at?: string | null;
  preflight_status?: PreflightStatus;
  last_preflight_error?: string | null;
  telegram_dispatched_at?: string | null;
  telegram_message_id?: string | number | null;
  target_account_handle?: string;
  channel_niche?: ChannelNiche;
  notes: string | null;
  views_count: number;
  likes_count: number;
  comments_count: number;
  shares_count: number;
  saves_count?: number;
  avg_watch_sec?: number | null;
  reach_count?: number;
  external_post_id: string | null;
  telemetry_status: TelemetryStatus;
  last_scraped_at: string | null;
  next_poll_at: string | null;
  poll_count?: number;
  scrape_error_count?: number;
  last_scrape_error?: string | null;
  created_at: string;
}

export type PreflightCheckResult =
  | "PASSED"
  | "PRICE_CHANGED"
  | "REMOVED_ON_BINA"
  | "SCRAPE_ERROR"
  | "ERROR";

export interface PreflightCheck {
  id: string;
  listing_id: string;
  bina_id: number | string;
  check_type?: string;
  result: PreflightCheckResult;
  portal_price?: number | null;
  video_price?: number | null;
  price_delta_pct?: number | null;
  response_time_ms?: number | null;
  checked_at: string;
}

export interface SocialComment {
  id: string;
  publication_id: string;
  platform_comment_id: string;
  author_handle: string;
  comment_text: string;
  like_count: number;
  is_intent_lead: boolean;
  intent_category: string | null;
  intent_confidence: number | null;
  suggested_reply: string | null;
  buyer_lead_id: string | null;
  created_at: string;
  publications?: (Pick<Publication, "id" | "listing_id" | "post_url" | "channel"> & {
    listings?: Pick<Listing, "id" | "bina_id" | "title" | "price_azn_normalized" | "location"> | null;
  }) | null;
  buyer_leads?: Pick<BuyerLead, "id" | "client_name" | "phone_normalized" | "stage"> | null;
}

export interface TelemetrySnapshot {
  id: string;
  publication_id: string;
  snapshot_phase: string;
  views_count: number;
  likes_count: number;
  comments_count: number;
  ner_score: number | null;
  captured_at: string;
}

export interface BuyerLead {
  id: string;
  client_name: string;
  phone_normalized: string | null;
  social_handle: string | null;
  source_channel: LeadSourceChannel;
  stage: LeadStage;
  budget_max_azn: number | null;
  preferred_districts: string[];
  expected_commission_azn: number | null;
  actual_commission_azn: number | null;
  lost_reason: string | null;
  notes: string | null;
  next_followup_at: string | null;
  attributed_publication_id: string | null;
  attributed_channel_niche: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadListingJoin {
  lead_id: string;
  listing_id: string;
  relation: LeadListingRelation;
  notes: string | null;
  updated_at: string;
  listings?: Pick<
    Listing,
    | "id"
    | "bina_id"
    | "title"
    | "location"
    | "price_azn_normalized"
    | "source_availability"
    | "owner_outreach_status"
    | "editorial_status"
    | "rooms"
    | "area"
  > | null;
}

export interface BuyerLeadWithListings extends BuyerLead {
  lead_listings: LeadListingJoin[];
}

export interface FollowUpTask {
  id: string;
  entity_type: FollowUpEntityType;
  lead_id: string | null;
  listing_id: string | null;
  title: string;
  due_at: string;
  priority: TaskPriority;
  status: TaskStatus;
  reminder_sent_at: string | null;
  snooze_count: number;
  completed_at: string | null;
  outcome_note: string | null;
  created_at: string;
  updated_at: string;
  listings?: Pick<Listing, "id" | "bina_id" | "title" | "price_azn_normalized"> | null;
  buyer_leads?: Pick<BuyerLead, "id" | "client_name" | "phone_normalized" | "stage"> | null;
}

export interface PipelineJob {
  id: string;
  agency_id?: string;
  idempotency_key: string;
  job_type: JobType;
  listing_id: string | null;
  trigger_source: JobTriggerSource;
  params_json: Record<string, unknown>;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  locked_by: string | null;
  lease_expires_at: string | null;
  expires_at: string | null;
  cancel_requested_at?: string | null;
  error_message: string | null;
  assigned_agent_id?: string | null;
  created_by?: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  listings?: Pick<Listing, "id" | "bina_id" | "title"> | null;
}

export interface WorkerLogEntry {
  ts: string;
  level: string;
  msg: string;
}

export interface WorkerTelemetryMetadata {
  state?: "STARTING" | "IDLE" | "PROCESSING" | "RESTARTING" | "STOPPED" | string;
  pid?: number;
  started_at?: string;
  jobs_processed_session?: number;
  current_phase?: string | null;
  current_bina_id?: string | null;
  next_schedule_baku?: string | null;
  recent_logs?: WorkerLogEntry[];
  last_job_id?: string | null;
  last_job_type?: string | null;
  last_job_status?: string | null;
  last_job_error?: string | null;
  last_job_finished_at?: string | null;
  last_crash_at?: string | null;
  last_crash_exit_code?: number | null;
}

export interface WorkerStatusRow {
  worker_id: string;
  last_seen_at: string;
  current_job_id: string | null;
  current_job_type: JobType | null;
  current_job_status: JobStatus | null;
  metadata_json: WorkerTelemetryMetadata | null;
  is_online: boolean;
  seconds_since_heartbeat: number | null;
  current_job_started_at?: string | null;
  current_job_params?: Record<string, unknown> | null;
  current_listing_bina_id?: string | null;
  current_listing_title?: string | null;
}

export type GrowthPhase =
  | "WARMUP_14D"
  | "CONSISTENCY_30D"
  | "SCALE_60D"
  | "FUNNEL_90D";

export type SlotKind = "INFO" | "LISTING";
export type SlotKey = `${ActiveChannelNiche}:${SlotKind}`;
export type InfoCadenceDays = 2 | 3 | 7;

export type InfoVideoJobStatus =
  | "PENDING"
  | "CLAIMED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED";

export interface InfoVideoTopicSpec {
  niche: ActiveChannelNiche;
  bina_id: string;
  topic_slug: string;
  title: string;
  hook_idea: string;
  source_note: string;
}

export type InfoPlatformVariant = "SHARED" | "INSTAGRAM_REELS" | "TIKTOK";

export type InfoFormatBlueprint =
  | "myth_bust"
  | "price_breakdown"
  | "mistake_list"
  | "comparison"
  | "story_case";

export type InfoHookArchetype =
  | "WARNING_LOSS"
  | "NUMBER_SHOCK"
  | "QUESTION_SPLIT"
  | "MYTH_FLIP";

export type InfoPacingBucket =
  | "FAST_18_25"
  | "STANDARD_26_34"
  | "DEEP_35_45";

export type InfoCtaStyle =
  | "SAVE_SEND"
  | "COMMENT_CHOICE"
  | "CHECKLIST_DM"
  | "SOFT_DISPATCH";

export type InfoVideoJobStage =
  | "QUEUED"
  | "REF_EXTRACT"
  | "TTS"
  | "RENDER"
  | "QA"
  | "UPLOAD"
  | "COMPLETED"
  | "FAILED";

export interface InfoCreativeBrief {
  renderer_version: string;
  skill_name: string;
  style_label: string;
  format_blueprint: InfoFormatBlueprint;
  hook_archetype: InfoHookArchetype;
  pacing_bucket: InfoPacingBucket;
  cta_style: InfoCtaStyle;
  scene_count_target: number;
  motion_profile: string;
  caption_style: string;
  tts_speed: number;
  script_angle?: string | null;
  cta_prompt?: string | null;
  director_reason?: string | null;
  arm_role?: "CHAMPION" | "CHALLENGER" | "EXPLORE" | "BASELINE_FALLBACK";
}

export interface InfoExpectedVariantSpec {
  bina_id: string;
  niche?: ActiveChannelNiche;
  platform_variant: InfoPlatformVariant;
  renderer_version?: string;
  skill_name?: string;
  genome_id?: string | null;
  genome_spec_hash?: string | null;
  arm_role?: "CHAMPION" | "CHALLENGER" | "EXPLORE" | "BASELINE_FALLBACK";
  creative_brief?: InfoCreativeBrief | null;
}

export interface VideoGenomeRow {
  id: string;
  agency_id: string;
  genome_spec_hash: string;
  schema_version: number;
  parent_genome_id: string | null;
  platform_variant: InfoPlatformVariant;
  renderer_version: string;
  reference_ids: Array<{ sha256: string; label?: string; dna_version?: string }>;
  format_blueprint: InfoFormatBlueprint | string;
  hook_archetype: InfoHookArchetype | string;
  pacing_bucket: InfoPacingBucket | string;
  cta_style: InfoCtaStyle | string;
  palette_json: Record<string, unknown>;
  typography_id: string;
  motion_profile: string;
  caption_style: string;
  voice_id: string;
  tts_speed: number;
  sfx_pack_id: string;
  mutation_diff: Array<Record<string, unknown>>;
  mutated_dimension: string | null;
  created_at: string;
}

export interface CreativePlaybookVersion {
  version_id: string;
  created_at: string;
  source: string;
  rules: Array<Record<string, unknown>>;
  platform_overrides?: Partial<
    Record<InfoPlatformVariant, Record<string, unknown>>
  >;
  note?: string | null;
}

export interface InfoQuarantineEntry {
  reason?: string;
  fail_rate?: number;
  quarantined_until?: string;
}

export interface InfoQuarantineMap {
  mutation_ops?: Record<string, InfoQuarantineEntry>;
  references?: Record<string, InfoQuarantineEntry>;
}

export interface InfoVideoJobStatusPayload {
  ok: boolean;
  job: InfoVideoJobRow | null;
  stage?: InfoVideoJobStage | string | null;
  stage_updated_at?: string | null;
  error_code?: string | null;
  expected_variants_json?: InfoExpectedVariantSpec[];
}

export interface InfoVideoJobRow {
  id: string;
  agency_id: string;
  idempotency_key: string;
  target_date_baku: string;
  status: InfoVideoJobStatus;
  contract_version?: string;
  stage?: InfoVideoJobStage | string;
  stage_updated_at?: string | null;
  expected_variants_json?: InfoExpectedVariantSpec[];
  variant_stages_json?: Record<
    string,
    { stage: string; updated_at?: string; note?: string }
  >;
  error_code?: string | null;
  requested_niches: ActiveChannelNiche[];
  topics_json: InfoVideoTopicSpec[];
  worker_id: string | null;
  attempts: number;
  max_attempts: number;
  locked_at: string | null;
  heartbeat_at: string | null;
  conversation_id: string | null;
  result_json: Record<string, unknown> | null;
  error_text: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface GrowthPlanConfig {
  started_at: string;
  daily_listing_cap_override: number | null;
  weekly_video_target: number;
  monthly_view_target: number;
  monthly_lead_target: number;
  telegram_reminders_enabled: boolean;
  last_social_digest_date?: string | null;
  skip_info_day_dates?: string[];
  force_info_day_dates?: string[];
  niche_priority_order?: ActiveChannelNiche[];
  info_day_weekday?: number | null;
  info_cadence_days?: InfoCadenceDays | null;
}

export interface BayesianHourScore {
  hour_baku: number;
  prior_score: number;
  real_mean: number;
  sample_count: number;
  avg_views: number;
  bayesian_score: number;
}

export type BakuDayType = "WEEKDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY";

export interface DailyContentTip {
  id: string;
  title: string;
  category: string;
  hook_idea: string;
  target_account: string;
}

export interface ReadyDraftPreview {
  listing_id: string;
  bina_id: string;
  title: string;
  price_azn: number | null;
  district: string | null;
  thumbnail_url: string | null;
  source_note?: string | null;
}

export interface RecommendedSlot {
  date_baku: string;
  day_type?: BakuDayType;
  window_label?: string;
  is_past_window?: boolean;
  time_baku: string;
  hour_baku: number;
  platform_times?: {
    INSTAGRAM_REELS?: string;
    TIKTOK?: string;
  };
  niche: ActiveChannelNiche;
  slot_kind?: SlotKind;
  slot_key?: SlotKey;
  account_handle: string;
  platforms_remaining: ("INSTAGRAM_REELS" | "TIKTOK")[];
  platforms_completed: ("INSTAGRAM_REELS" | "TIKTOK")[];
  ready_drafts_count: number;
  needs_draft: boolean;
  suggested_draft?: ReadyDraftPreview | null;
  is_info_day?: boolean;
  info_topic?: string;
  is_today: boolean;
  reason: string;
}

export interface ChannelCadenceItem {
  niche: ActiveChannelNiche;
  slot_kind?: SlotKind;
  slot_key?: SlotKey;
  account_handle: string;
  channel: "INSTAGRAM_REELS" | "TIKTOK";
  posts_this_week: number;
  posts_total: number;
  total_views: number;
  avg_views: number;
  best_baku_hour: number;
}

export interface GrowthRoadmapPayload {
  baku_now_iso: string;
  baku_today: string;
  baku_hour: number;
  day_type?: BakuDayType;
  days_since_start: number;
  phase: GrowthPhase;
  daily_listing_cap: number;
  published_today_listings: number;
  remaining_today_listings: number;
  config: GrowthPlanConfig;
  milestones: {
    videos_this_week: number;
    weekly_video_target: number;
    videos_30d: number;
    views_30d: number;
    monthly_view_target: number;
    leads_30d: number;
    monthly_lead_target: number;
    total_published_all_time: number;
    streak_days?: number;
  };
  ready_drafts_by_niche: Record<ActiveChannelNiche, number>;
  hourly_scores: BayesianHourScore[];
  channel_cadence: ChannelCadenceItem[];
  today_next_slot: RecommendedSlot | null;
  last_published_today?: {
    account_handle: string;
    niche: ActiveChannelNiche;
    published_at: string;
    time_baku: string;
    minutes_ago: number;
  } | null;
  today_publications_stats?: Array<{
    account_handle: string;
    niche: ActiveChannelNiche;
    channel: string;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    avg_watch_sec: number | null;
    time_baku: string;
    post_url?: string | null;
  }>;
  commented_recent_publications?: Array<{
    account_handle: string;
    niche: ActiveChannelNiche;
    channel: string;
    comments: number;
    time_baku: string;
    date_baku: string;
    post_url?: string | null;
    listing_title?: string | null;
    price_azn?: number | null;
    district?: string | null;
    area_sqm?: number | null;
  }>;
  older_top_has_delta?: boolean;
  top_older_publications?: Array<{
    account_handle: string;
    niche: ActiveChannelNiche;
    channel: string;
    views: number;
    likes: number;
    comments: number;
    views_delta?: number | null;
    likes_delta?: number | null;
    comments_delta?: number | null;
    date_baku: string;
    time_baku: string;
    post_url?: string | null;
  }>;
  previous_publications_avg?: {
    count: number;
    avg_views: number;
    avg_likes: number;
    avg_saves: number;
    avg_watch_sec: number;
  } | null;
  rolling_7d_slots: RecommendedSlot[];
  content_tip?: DailyContentTip;
  engagement_health?: {
    ig_er_pct: number;
    tiktok_er_pct: number;
    share_rate_pct: number;
    save_rate_pct?: number;
    total_saves?: number;
    avg_watch_sec?: number | null;
  };
  ab_summary?: {
    winning_hook: string | null;
    winning_duration: string | null;
    hook_breakdown: Array<{ key: string; count: number; avg_views: number; er_pct: number }>;
    duration_breakdown: Array<{ key: string; count: number; avg_views: number; er_pct: number }>;
  };
  diagnostics?: Array<{
    id: string;
    code?: string;
    severity: "info" | "warn" | "action";
    title: string;
    evidence: string;
    action: string;
  }>;
  ig_account_insights?: Record<string, IgAccountInsightsSummary>;
  tiktok_account_insights?: Record<string, TikTokAccountInsightsSummary>;
  social_sync_health?: {
    instagram?: {
      ok: boolean;
      errors: string[];
      last_attempt_at: string;
      last_success_at?: string | null;
      updated_count: number;
    };
    tiktok?: {
      ok: boolean;
      errors: string[];
      last_attempt_at: string;
      last_success_at?: string | null;
      updated_count: number;
    };
  };
  daily_ticks?: (ActiveChannelNiche | SlotKey | string)[];
  scheduled_ticks?: (ActiveChannelNiche | SlotKey | string)[];
  scheduled_times?: Partial<Record<ActiveChannelNiche | SlotKey | string, string>>;
  is_info_day_today?: boolean;
  is_weekly_review_day?: boolean;
  tt_comment_acks?: Record<
    string,
    {
      acked_total: number;
      own_replies: number;
      hidden?: boolean;
      threads?: Array<{
        author: string;
        latest_comment: string;
        context_summary?: string;
        action_hint?: "reply" | "like_only" | "done";
        reply?: string;
      }>;
    }
  >;
}

export interface TikTokAccountInsightsSummary {
  display_name?: string | null;
  follower_count: number;
  following_count: number;
  likes_count: number;
  video_count: number;
  synced_at: string;
}

export interface IgAccountInsightsSummary {
  username?: string | null;
  followers_count: number;
  follows_7d: number;
  profile_links_taps_7d: number;
  demographics_unlocked: boolean;
  top_cities: Array<{ label: string; value: number }>;
  top_ages: Array<{ label: string; value: number }>;
  gender_split: Array<{ label: string; value: number }>;
  synced_at: string;
}
