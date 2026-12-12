# Adaptive Social Publishing Schedule, Growth Roadmap & AI Advisor Learning System

*   **Author:** fxbluster
*   **Status:** Implemented (UI superseded by roadmap_ui_sintez_v3.md)
*   **Date:** 2026-12-12

--------------------------------------------------------------------------------

## Overview

BakuEstate-AI already generates niche-routed real estate reels for three brand accounts (`@bakuestate.official` / `GENERAL`, `@baku.serfeli.evler` / `AFFORDABLE`, `@bakuestate.premium` / `LUXURY`), supports dual-platform manual publishing (`INSTAGRAM_REELS` and `TIKTOK`) via `confirm_publication_atomic`, tracks performance in `AnalyticsClient`, runs a Baku-timezone (`Asia/Baku`, UTC+4) Telegram dispatcher (`followup-dispatcher`), and exposes a Tri-Persona AI Hub (`mudir`, `analitika`, `musteri_psixologiyasi`).

This feature adds the time, cadence, and adaptation layer that turns rendered drafts into a structured growth plan across all 6 channels (3 brand accounts × 2 platforms). It guides a 0-follower operator through a 14-day warm-up, tracks 30/60/90-day milestones, adapts recommended Baku posting hours and channel priorities using Bayesian-smoothed performance data, and surfaces actionable daily cues inside `ListingsClient`, a dedicated Roadmap tab inside `AnalyticsClient`, and `09:30` Baku Telegram digests.

## The Problem

1. **No daily posting decision aid:** Rendered videos sit in `ListingsClient` (`DRAFTS`), leaving the operator to guess *when* in Baku time to post, *which* account to prioritize, and *how* to space posts so brand-new IG/TikTok accounts do not trigger spam throttling.
2. **Incomplete legacy `TIKTOK` niche cleanup:** While `resolveCanonicalListingNiche()` in `niche-router.ts` and `NICHE_TABS` in `AnalyticsClient.tsx` already exclude `TIKTOK` (`@baku_emlak_ai`), fallback maps and counters in `CHANNEL_ACCOUNT_HANDLES`, `ChannelNiche`, `ListingsServerNicheCounts`, and `app/analytics/page.tsx` still retain it.
3. **Cold-start noise vs. adaptation:** With 0–5 published videos, raw averages overfit to random outliers (e.g., one post at 02:00 getting 300 views). Conversely, static rules never learn which Baku hours, segments, or hooks actually perform once real data arrives.
4. **Metric collection gaps:** If `SYNC_SOCIAL_METRICS` cannot scrape fresh IG/TikTok accounts reliably, the adaptive loop starves without a fast manual metric entry fallback.

## Goals

*   **Unified 3×2 Channel Model:** Introduce `ActiveChannelNiche` (`GENERAL`, `AFFORDABLE`, `LUXURY`) × 2 platforms (`INSTAGRAM_REELS`, `TIKTOK`) = 6 tracked channels, while preserving `ChannelNiche` for historical read compatibility.
*   **Stateless Cold-Start Warm-Up & 30/60/90-Day Roadmap:** Compute daily remaining quota, 14-day warm-up cadence (`1` listing/day Days 1–7, `2` Days 8–14, `3` Day 15+), and 30/60/90-day milestones statelessly from `publications` + ready `DRAFTS` + `growth_plan` anchored to Baku peak priors (`18:30–21:30` primary, `12:00–14:00` secondary).
*   **Normalized Bayesian Adaptive Scoring (`$0` background LLM cost):** Compute hourly/niche/platform scores deterministically in SQL/TypeScript on a shared `[0, 100]` scale using `(Prior_Score(h) * 10 + Real_Mean(h) * N_real) / (10 + N_real)` so priors dominate early (`~91%` at `N_real = 1`) and real channel data takes over smoothly after `10+` posts.
*   **AI Advisor Integration:** Feed compact deterministic Baku-hour and 6-channel summaries into `analitika` / `mudir` (`copilot/route.ts` `telosLine` + `AgentSystemInstructionOptions.growthRoadmapContext`) using existing `save_insight`.
*   **Manual Metric Fallback & Low-Friction Delivery:** Provide a role-gated inline metric edit popover (`views`, `likes`, `comments`, `shares`) in `AnalyticsClient`, a compact "Next Slot" cue in `ListingsClient`, a `"Yol Xəritəsi"` tab in `AnalyticsClient`, and a `09:30` Baku Telegram digest via `followup-dispatcher`.

## Non-Goals

*   Automated posting or Meta/TikTok OAuth publishing bots.
*   Periodic background Gemini/LLM cron jobs for schedule generation.
*   Heavy drag-and-drop calendar or Gantt editors.
*   Materialized `social_schedule_slots` tables, `T-30 min` per-slot cron pings, or mixing publishing slots into the buyer/owner `follow_up_tasks` queue on `/`.
*   Adding a 7th top-level mobile bottom-nav tab in `AppShell.tsx`.

## Critical User Journeys (CUJs)

### CUJ 1: Cold-Start Daily Publishing Cue & Automatic Refresh
*   **Given:** The operator has rendered drafts ready in `ListingsClient` and is in Week 1 of the 14-day warm-up (`< 10` posts).
*   **When:** They open `/listings` in Baku time (`UTC+4`).
*   **Then:** `DailySlotCue` shows today's highest-priority remaining slot (e.g., `19:00 Bakı — @baku.serfeli.evler (IG Reels + TikTok)` with matching draft count; if that niche has `0` drafts, it falls back to the highest-priority niche with ready drafts or prompts to queue a render). When they post IG Reels and/or TikTok via the **Paylaşıldı** modal (`confirm_publication_atomic`), `ListingsClient` increments `refreshKey` on `DailySlotCue`, immediately reflecting remaining platform/quota status from `publications`.

### CUJ 2: Missed-Day Catch-Up & `09:30` Baku Telegram Digest
*   **Given:** The operator missed 2 days of posting and has `telegram_reminders_enabled = true`.
*   **When:** `followup-dispatcher` runs its `09:30` Baku morning digest (independently of whether `follow_up_tasks` is empty or `/analytics` was opened).
*   **Then:** Today's plan is computed statelessly from `publications` vs. `daily_listing_cap` (never piling up overdue slots), and the `09:30` digest summarizes today's recommended niche, Baku window, and ready draft count once per Baku date (`last_social_digest_date`).

### CUJ 3: Manual Metric Entry & Adaptive Shift
*   **Given:** `SYNC_SOCIAL_METRICS` has not updated a recent post, and the operator (`ADMIN`, `SMM`, or `BROKER`) has `10+` total posts across channels.
*   **When:** They enter `views_count`, `likes_count`, `comments_count`, `shares_count` via the inline metric edit popover on `AnalyticsClient`.
*   **Then:** `POST /api/analytics/manual-metrics` updates `publications` (setting `telemetry_status = 'MANUAL'`), Bayesian `[0, 100]` hourly/channel weights recompute, future slot recommendations shift toward higher-performing Baku hours/segments, and `analitika` AI Advisor reflects the updated evidence on demand.

## Technical Plan (Architecture)

### 1. Data Model & Storage Boundaries

*   **Roadmap Config (`agency_settings.niche_rules_json.growth_plan`):** Minimal agency-level configuration stored inside existing `agency_settings.niche_rules_json`:
    *   `started_at`: ISO timestamp (Day 1 origin; defaults to `MIN(publications.published_at)` for the agency, or `NOW()` on first roadmap initialization).
    *   `daily_listing_cap_override`: nullable integer (`null` = automatic warm-up ramp: `1` for Days 1–7, `2` for Days 8–14, `3` for Day 15+).
    *   `weekly_video_target`: integer (defaults to `daily_listing_cap * 7`).
    *   `monthly_view_target`: integer (default `10000`), `monthly_lead_target`: integer (default `5`).
    *   `telegram_reminders_enabled`: boolean (default `true`).
    *   `last_social_digest_date`: `'YYYY-MM-DD'` in `Asia/Baku` (deduplicates `09:30` morning social digest).
*   **Derived Phase (No Manual Enum Drift):** Phase (`WARMUP_14D`, `CONSISTENCY_30D`, `SCALE_60D`, `FUNNEL_90D`) is derived deterministically from `days_since_start` (`<= 14`, `<= 30`, `<= 60`, `> 60`).
*   **Stateless Schedule Computation (No `social_schedule_slots` Table):** Today's remaining quota (`GREATEST(0, daily_listing_cap - distinct_listings_published_today_baku)`), per-platform completion (`INSTAGRAM_REELS` vs `TIKTOK`), and rolling 7-day recommendations are computed deterministically from `publications` + ready `DRAFTS` + `growth_plan` in `web/lib/growth-roadmap.ts`.
*   **Legacy `TIKTOK` Niche Cleanup:** Introduce `ActiveChannelNiche = "LUXURY" | "AFFORDABLE" | "GENERAL"` in `web/lib/types.ts` while retaining `ChannelNiche` for historical read compatibility across `AnalyticsClient`, `ListingsClient`, and `app/analytics/page.tsx`.

### 2. Deterministic Bayesian Adaptive Engine (`$0` LLM Cost)

*   **Baku Hour Bucketing (`get_baku_hourly_performance`):** PostgreSQL RPC `get_baku_hourly_performance(p_agency_id uuid)` groups `publications` where `agency_id = p_agency_id AND status = 'PUBLISHED' AND published_at IS NOT NULL` by `EXTRACT(HOUR FROM published_at AT TIME ZONE 'Asia/Baku')::int`, `channel_niche`, and `channel`, returning `(baku_hour int, target_niche text, channel text, post_count bigint, avg_views numeric)`.
*   **Normalized `[0, 100]` Bayesian Shrinkage Formula:**
    *   `Score(h) = (Prior_Score(h) * 10 + Real_Mean(h) * N_real) / (10 + N_real)`
    *   `Real_Mean(h) = clamp((avg_views(h) / niche_median_views) * 50, 0, 100)` (using `AnalyticsClient` cold-start niche medians: `LUXURY: 800`, `GENERAL: 2200`, `AFFORDABLE: 4500`).
    *   **24-Hour Baku Prior Table (`Prior_Score(h)` on `[0, 100]`):**
        *   Hours `19, 20, 21`: `90` (primary evening peak, covering `18:30–21:30`).
        *   Hours `18, 22`: `75` (shoulder evening).
        *   Hours `12, 13`: `70` (midday lunch window).
        *   Hours `10, 11, 14, 15, 16, 17`: `50` (daytime baseline).
        *   Hours `9, 23`: `35` (early morning / late night).
        *   Hours `0–8`: `15` (overnight low).
*   **Deterministic Niche & Time Selection:** For each remaining slot today and across the 7-day rolling preview, select the `ActiveChannelNiche` with ready `DRAFTS` that has the fewest posts in the current Baku week (tie-breaking `AFFORDABLE -> GENERAL -> LUXURY`; if no niche has ready `DRAFTS`, still emit the quota slot flagged `needs_draft = true`). Pair with the highest-scoring unposted Baku hour `>= current_baku_hour` (or next day's top hour).

### 3. APIs, UI Surfaces & AI Advisor Integration

*   **API Routes:**
    *   `GET /api/growth/roadmap` & `PUT /api/growth/roadmap`: Enforces `requireOperator`; `GET` fetches `growth_plan`, `publications`, `get_baku_hourly_performance`, ready `DRAFTS` counts, and `buyer_leads` count, returning `GrowthRoadmapPayload`. `PUT` (`ADMIN`/`SMM` only) updates `daily_listing_cap_override`, `weekly_video_target`, `monthly_view_target`, `monthly_lead_target`, and `telegram_reminders_enabled`.
    *   `POST /api/analytics/manual-metrics`: Enforces `requireOperator` (`ADMIN`, `SMM`, `BROKER`) and `agency_id` scoping; validates non-negative integers (`views_count`, `likes_count`, `comments_count`, `shares_count`) and updates `publications` directly with `telemetry_status = 'MANUAL'` (no synthetic `telemetry_snapshots` insert).
*   **UI Surfaces (No 7th Mobile Tab):**
    *   `DailySlotCue` mounted in `ListingsClient` (with `refreshKey` incremented after `confirm_publication_atomic`), linking to `/analytics?tab=roadmap`.
    *   `AnalyticsClient` receives `initialTab`, `initialRoadmap`, and `memberRole` from `app/analytics/page.tsx` (`searchParams.tab`), renders a `"Yol Xəritəsi"` tab (`GrowthRoadmapPanel`), and provides a role-gated inline metric edit popover on leaderboard rows calling `/api/analytics/manual-metrics`.
*   **AI Advisor (`copilot/route.ts` & `agent-personas.ts`):** Add optional `growthRoadmapContext?: string` to `AgentSystemInstructionOptions`, populated from the deterministic `growth-roadmap.ts` summary inside `copilot/route.ts` `agent_chat` (`telosLine`), reusing existing `save_insight`.
*   **Telegram Morning Digest (`supabase/functions/followup-dispatcher/index.ts`):** Select `niche_rules_json` in the `agency_settings` query, decouple the `09:30` Baku social digest from `normalTasks.length > 0`, and send today's stateless slot summary once per Baku day using `growth_plan.last_social_digest_date` when `telegram_reminders_enabled !== false`.

```text
+-------------------+     confirm_publication_atomic     +--------------------------+
|  ListingsClient   | ---------------------------------> |   public.publications    |
| (DailySlotCue +   |     (refreshKey increments)        | (Baku AT TIME ZONE +4)   |
|  refreshKey)      |                                    +------------+-------------+
+-------------------+                                                 |
         ^                                                            |
         | /api/growth/roadmap (Stateless 7d + Bayesian SQL/TS)       v
+--------+----------+     manual metrics (publications)  +------------+-------------+
|  AnalyticsClient  | ---------------------------------> | get_baku_hourly_perf RPC |
| ("Yol Xəritəsi")  |                                    |  & Bayesian [0,100]      |
+--------+----------+                                    +------------+-------------+
         |                                                            |
         +------------------> on-demand context ----------------------+
                                                                      v
+-------------------+     09:30 Baku digest              +--------------------------+
| followup-dispatch | <--------------------------------- |  growth_plan config &    |
|  (Baku Telegram)  |   (last_social_digest_date)        |  analitika AI Advisor    |
+-------------------+                                    +--------------------------+
```

## Alternatives Considered

### Alternative A: Pure LLM Re-Planner on Cron
*   **Pros:** Minimal SQL/math logic; Gemini can inspect raw `publications` rows and output a weekly plan directly in natural language.
*   **Cons:** Burns `monthly_ai_budget_usd` on background cron runs, produces non-deterministic schedules, and flips posting hours erratically when total sample size is `< 10` posts.
*   **Reason for Rejection:** Rejected by author: background LLM calls waste token budget and overfit to small-sample noise during cold-start.

### Alternative B: Store Publishing Slots Inside `follow_up_tasks`
*   **Pros:** Reuses the existing `follow_up_tasks` table without extra computation.
*   **Cons:** Pollutes the broker/buyer CRM follow-up queue on `/` (`DashboardClient`) with 6-channel social posting slots and mixes lead-recovery SLAs with social cadence.
*   **Reason for Rejection:** Rejected by author: keeping CRM tasks separate from social growth computation preserves `/` queue clarity.

### Alternative C: Materialized `social_schedule_slots` Table + `T-30 min` Cron Pings
*   **Pros:** Persists explicit future slot rows in Postgres.
*   **Cons:** Introduces dual-source-of-truth drift with `publications`, cron ordering dependency (`09:30` digest running before `/analytics` generates slots), partial IG/TikTok completion bugs, and concurrent `GET` race conditions.
*   **Reason for Rejection:** Rejected by author after Goldfish review: stateless computation from `publications` + `growth_plan` eliminates sync races and state-machine bugs.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Security & Privacy:** `/api/growth/roadmap` and `/api/analytics/manual-metrics` enforce operator auth (`requireOperator`) and strict `agency_id` scoping. Manual metric updates are restricted to `ADMIN`, `SMM`, and `BROKER` roles; `growth_plan` updates (`PUT`) are restricted to `ADMIN` and `SMM`.
*   **Performance & Cost:** Hourly Bayesian aggregation and 7-day slot generation run in SQL/TypeScript with zero background LLM calls. `analitika` AI Advisor only runs on explicit user request (`agent_chat`) within `monthly_ai_budget_usd`.
*   **Timezone & Rollout Safety:** All date/hour grouping explicitly converts UTC timestamps using `AT TIME ZONE 'Asia/Baku'`. Legacy `TIKTOK` niche rows in `publications` remain readable in historical analytics via `ChannelNiche` while new routing uses `ActiveChannelNiche`.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `supabase/migrations/202612120001_baku_hourly_performance_rpc.sql` (Create)
*   **Type / Scope:** PostgreSQL Migration (RPC)
*   **Proposed Changes:**
    *   Add `public.get_baku_hourly_performance(p_agency_id uuid)` (`SECURITY DEFINER`, `SET search_path = public`) returning `TABLE(baku_hour int, target_niche text, channel text, post_count bigint, avg_views numeric)` grouped by `EXTRACT(HOUR FROM published_at AT TIME ZONE 'Asia/Baku')::int`, `channel_niche`, and `channel` for `status = 'PUBLISHED' AND published_at IS NOT NULL`.

#### 2. `web/lib/types.ts` (Modify)
*   **Type / Scope:** TypeScript Domain Types
*   **Proposed Changes:** Add `ActiveChannelNiche` (`"LUXURY" | "AFFORDABLE" | "GENERAL"`), `GrowthPlanConfig`, `GrowthPhase`, `RecommendedSlot`, `BayesianHourScore`, and `GrowthRoadmapPayload` interfaces while keeping `ChannelNiche` for historical read compatibility.

#### 3. `web/lib/niche-router.ts` (Modify)
*   **Type / Scope:** Niche & Channel Routing Helper
*   **Proposed Changes:** Align `CHANNEL_ACCOUNT_HANDLES` / docstrings with `ActiveChannelNiche` (`GENERAL`, `AFFORDABLE`, `LUXURY`) while keeping fallback compatibility for legacy `TIKTOK` historical rows.

#### 4. `web/lib/growth-roadmap.ts` (Create)
*   **Type / Scope:** Deterministic Bayesian & Stateless Schedule Engine
*   **Proposed Changes:** Implement pure TypeScript functions for:
    *   Normalized `[0, 100]` 24-hour Baku priors and Bayesian shrinkage scoring (`(Prior(h) * 10 + Real_Mean(h) * N_real) / (10 + N_real)`).
    *   Automatic phase derivation (`WARMUP_14D`, `CONSISTENCY_30D`, `SCALE_60D`, `FUNNEL_90D`) from `started_at` and 30/60/90-day milestone progress (`videos`, `views`, `leads`).
    *   Stateless daily remaining quota, per-platform completion (`INSTAGRAM_REELS` vs `TIKTOK`), deterministic niche priority (`AFFORDABLE -> GENERAL -> LUXURY`, preferring niches with ready `DRAFTS`), and rolling 7-day slot generation.

#### 5. `web/app/api/growth/roadmap/route.ts` (Create)
*   **Type / Scope:** Next.js API Route (`GET`, `PUT`)
*   **Proposed Changes:** Enforce `requireOperator`; on `GET`, fetch `agency_settings.niche_rules_json.growth_plan`, `publications`, `get_baku_hourly_performance`, ready `DRAFTS` counts, and `buyer_leads` counts, returning `GrowthRoadmapPayload`. On `PUT` (`ADMIN`/`SMM` only), validate and update `agency_settings.niche_rules_json.growth_plan`.

#### 6. `web/app/api/analytics/manual-metrics/route.ts` (Create)
*   **Type / Scope:** Next.js API Route (`POST`)
*   **Proposed Changes:** Enforce `requireOperator` (`ADMIN`, `SMM`, `BROKER`) and `agency_id` scoping; validate non-negative integer `views_count`, `likes_count`, `comments_count`, `shares_count` and update `publications` directly with `telemetry_status = 'MANUAL'`.

#### 7. `web/components/GrowthRoadmapPanel.tsx` & `web/components/DailySlotCue.tsx` (Create)
*   **Type / Scope:** React Client Components
*   **Proposed Changes:**
    *   `DailySlotCue`: Compact banner accepting `refreshKey?: number`, displaying today's highest-priority remaining Baku slot, target account, and ready draft count, linking to `/analytics?tab=roadmap`.
    *   `GrowthRoadmapPanel`: Full Roadmap view (warm-up/milestone bars, 6-channel cadence matrix, normalized `[0, 100]` Bayesian Baku-hour heatmap, 7-day rolling slot list, and `09:30` Telegram digest toggle).

#### 8. `web/components/ListingsClient.tsx`, `web/components/AnalyticsClient.tsx` & `web/app/analytics/page.tsx` (Modify)
*   **Type / Scope:** Existing Next.js Pages & Client Components
*   **Proposed Changes:**
    *   `ListingsClient`: Mount `DailySlotCue` with `refreshKey` incremented after `confirm_publication_atomic`; clean up `ListingsServerNicheCounts` legacy `TIKTOK` references.
    *   `app/analytics/page.tsx`: Parse `searchParams.tab`, load `GrowthRoadmapPayload` + `memberRole`, clean up legacy `TIKTOK` counter initialization, and pass `initialTab`, `initialRoadmap`, and `memberRole` to `AnalyticsClient`.
    *   `AnalyticsClient`: Add `"Yol Xəritəsi"` tab rendering `GrowthRoadmapPanel` and add role-gated inline manual-metric edit popover on leaderboard rows calling `/api/analytics/manual-metrics`.

#### 9. `web/lib/agent-personas.ts` & `web/app/api/ai/copilot/route.ts` (Modify)
*   **Type / Scope:** AI Advisor Context Integration
*   **Proposed Changes:** Add optional `growthRoadmapContext?: string` to `AgentSystemInstructionOptions` and populate it in `copilot/route.ts` `agent_chat` (`telosLine`) using `growth-roadmap.ts`, reusing existing `save_insight`.

#### 10. `supabase/functions/followup-dispatcher/index.ts` (Modify)
*   **Type / Scope:** Supabase Edge Function (Baku UTC+4 Morning Digest)
*   **Proposed Changes:** Select `niche_rules_json` in the `agency_settings` query, decouple the `09:30` Baku social schedule summary from `normalTasks.length > 0`, and deduplicate once per Baku day via `growth_plan.last_social_digest_date`.

#### 11. `web/__tests__/growth-roadmap.test.tsx` (Create)
*   **Type / Scope:** Vitest Unit & Component Tests
*   **Proposed Changes:** Test normalized `[0, 100]` Bayesian shrinkage (`N=0`, `N=1`, `N=10+`), Baku `UTC+4` hour bucketing, stateless missed-day catch-up & partial-platform status, `/api/analytics/manual-metrics` role/agency guards, `DailySlotCue`, and `GrowthRoadmapPanel`.

### Verification Plan

*   **Compilation/Build:** `Set-Location "c:\Users\HP\BakuEstate-AI\web"; npx tsc --noEmit`
*   **Unit & Component Tests:** `npx vitest run __tests__/growth-roadmap.test.tsx __tests__/v2-p0-ui-components.test.tsx __tests__/v2-post-cutover-bugfixes.test.tsx`
*   **Database Verification:** Apply migration to Supabase (`qcnghfjlvwiriyzqiuea`) and verify `get_baku_hourly_performance` via `execute_sql`.
*   **Live Browser Check:** Verify `DailySlotCue` in `/listings`, `"Yol Xəritəsi"` tab + inline metric popover in `/analytics`, and production deploy health on `https://bakuestate-ai.vercel.app`.

--------------------------------------------------------------------------------

*Drafted with EGM*
