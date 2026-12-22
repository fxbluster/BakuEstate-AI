# Smart Listing Selection & Account-Scoped Evolution

*   **Author:** fxbluster
*   **Status:** Ready for Implementation (Round 2 verified — 0 Blockers, 0 Majors after final pin)
*   **Date:** 2026-12-22

--------------------------------------------------------------------------------

## Overview

BakuEstate-AI publishes one short-form real estate video per day on each of its 3 accounts (`@baku.serfeli.evler`, `@bakuestate.official`, `@bakuestate.premium`). Today, `bina.az` listings are routed only by price and district aliases without extracting or persisting property category (`apartment`, `house_villa`, `land`, `commercial`, `garage`), deal type (`sale`, `rent`, `unknown`), renovation condition, or photo count.

This design adds an **account-agnostic ingestion layer** paired with **declarative per-account filter profiles**, a **cost-capped Vision photo-quality scorer**, and a **sample-gated 70/30 Champion/Explorer selector** built directly on top of the existing `adaptive_optimizer.py` engine.

## The Problem

1. **Wrong property types leak into residential accounts:** Commercial listings (`obyekt`, e.g., `#6723453`, 37 m²) and land plots (`#6628696`) pass into `@baku.serfeli.evler` and `@bakuestate.premium` because `bina_scraper.py` never extracts category/deal-type fields and hardcodes `"Mənzil"` in both `_parse_next_data` and `_parse_html_fallback` (L470).
2. **Broker-filter bypasses and fail-open behavior:** `seller_filter.py` is skipped in the `specific_id` ingestion path (`run_pipeline.py:755–783`, which also downloads Full-HD photos before checking owner status), and falls back to `base_is_owner` if the Gemini key is missing, the API errors, or confidence is below `0.65`. Audit fields (`agency_name`, `has_agency_logo`, `contact_type_name`) are discarded on DB save.
3. **No photo-count or visual-quality gate:** Low-photo listings (1–3 images) or poor interior presentation are treated equally to well-photographed, move-in-ready homes.
4. **No feedback loop from matured video performance:** Past 48h matured results do not influence future listing selection, while naive real-time weighting would overfit noise at 1 video/account/day.

## Goals

*   Extract and persist `property_type`, `deal_type`, `renovation_tier`, `photo_count`, and broker audit fields (`agency_name`, `has_agency_logo`, `contact_type_name`) in `bina_scraper.py` and Supabase `listings`.
*   Exclude `commercial` (`obyekt`) and `rent` (`kirayə`) listings from the current 3 accounts using declarative per-account filter profiles (`allowed_property_types`, `allowed_deal_types`) inside `agency_settings.niche_rules_json`, and **exempt** `commercial`, `rent`, and `unverified_hold` rows from `prune_unrendered_new_listing()` so future accounts require only config changes.
*   Close the `specific_id` and fail-open gaps in `seller_filter.py` (enforced before Full-HD downloads on both cloud and SQLite paths) so unverified or suspected broker listings never enter the render queue.
*   Enforce a free Stage-1 pre-filter (`verified_owner` or legacy `NULL + is_owner=true`, `deal_type == sale`, allowed `property_type`, `photo_count >= 5`, freshness/dedupe) followed by a Stage-2 capped Vision scorer (top **9–12 candidates/day × 3 photos**, `<= 36 low-res images/day`, persisted via DB daily count and cached by `bina_id`).
*   Reuse `adaptive_optimizer.py`'s **70% / 30% Champion/Explorer** model and **48h maturation gate** on collapsed coarse buckets (`<= 8` per account), keeping learned weighting gated OFF until **>= 30 matured videos/account** and **>= 6 matured videos/bucket**.
*   Preserve `OUTREACH_PRIORITY` (`COMMISSION_AGREED > AVAILABILITY_CONFIRMED`) ahead of bucket ranking, and provide a deterministic fallback cascade that never relaxes hard owner/account invariants.

## Non-Goals

*   Launching dedicated commercial (`obyekt`) or rental (`kirayə`) accounts in this phase.
*   Running full-gallery Vision AI scoring across all 50+ scraped listings per day.
*   Building a separate ML/bandit service outside `adaptive_optimizer.py`.
*   Fine-grained per-district (20+ districts) learned weights during the cold-start phase.

## Critical User Journeys (CUJs)

### CUJ 1: Commercial / Rental Exclusion Without Blocking Future Accounts

*   **Given**: The scraper fetches a new owner listing for a 37 m² commercial unit (`obyekt`) or a rental apartment (`kirayə`).
*   **When**: `SCRAPE_NEW` runs for the agency with the current 3 residential accounts.
*   **Then**: The listing is ingested, tagged with `property_type = "commercial"` or `deal_type = "rent"`, **exempted from pruning**, and strictly excluded from selection and rendering for `@baku.serfeli.evler`, `@bakuestate.official`, and `@bakuestate.premium`.

### CUJ 2: Cost-Capped Quality Filtering (Stage 1 + Stage 2)

*   **Given**: 40 new owner sale listings are scraped; 15 have `< 5` photos.
*   **When**: Daily candidate selection runs across one or multiple `SCRAPE_NEW` cycles.
*   **Then**: The 15 low-photo listings are dropped at zero API cost. At most 12 unscored candidates **per Baku calendar day** (checked via DB `COUNT(*)` on `visual_scored_at`) are scored via Vision using 3 photos each (`<= 36` images total), and results are cached by `bina_id`.

### CUJ 3: Cold-Start Safety & 70/30 Champion/Explorer Selection

*   **Given**: An account has `< 30` matured videos (cold start), or later has `>= 30` matured videos with `>= 6` in a winning coarse bucket (e.g., central renovated apartments).
*   **When**: `SCRAPE_NEW` (`AUTO_SCHEDULER` or manual `force_max_renders`) picks today's listing for that account.
*   **Then**: During cold start, it selects the highest static quality score (preserving `OUTREACH_PRIORITY` and hard exclusions). After the sample gate passes, a deterministic 10-pick cycle selects **7 Champion / 3 Explorer** slots. If the preferred bucket has zero supply today, the fallback cascade fills the slot cleanly without relaxing owner/category/deal-type invariants.

## Technical Plan (Architecture)

### High-Level Data Flow

```text
bina.az Listing Pages (build_listings_url parameterizes leased=false|true)
        |
        v
[bina_scraper.py]  (account-agnostic extraction)
  - Extracts: property_type, deal_type (sale|rent|unknown), renovation_tier,
              photo_count, agency_name, has_agency_logo, contact_type_name
  - Removes hardcoded "Mənzil" in BOTH _parse_next_data and _parse_html_fallback (L470)
        |
        v
[seller_filter.py] (fail-closed owner verification)
  - Runs on BOTH SCRAPE_NEW and specific_id paths (BEFORE download_full_hd_photos)
  - Sets seller_verification_status: verified_owner | rejected_broker | unverified_hold | manual_override
  - Forces is_owner = false whenever status != verified_owner (prevents legacy query leaks)
  - scrape_and_process_page() persists unverified_hold rows instead of dropping via `continue`
        |
        v
[Supabase: public.listings]  (upsert_listing reuses resolve_canonical_listing_niche)
  - Exempts commercial, rent, and unverified_hold rows from prune_unrendered_new_listing()
        |
        v
[Stage 1: Zero-Cost Declarative Pre-Filter] (per account in agency_settings.niche_rules_json)
  - Owner gate: seller_verification_status == 'verified_owner'
                OR (seller_verification_status IS NULL AND is_owner == true)
                OR seller_verification_status == 'manual_override'
  - deal_type in account.allowed_deal_types       (current 3: ["sale"])
  - property_type in account.allowed_property_types (current 3: ["apartment", "house_villa", "land"])
  - photo_count >= account.min_photo_count        (default 5; land: configurable default 3)
  - Not already published / queued / archived
        |
        v
[Stage 2: Capped Vision Quality Scorer] (<= 12/day DB-counted, <= 3 photos/listing)
  - Checks DB COUNT(*) WHERE visual_scored_at >= Baku midnight; skips if >= 12
  - Picks cover + 2 evenly-spaced photo URLs fetched via BinaScraper._http_get (no full-gallery download)
  - Encodes via existing encode_image_to_base64_jpeg(max_dimension=512)
  - Returns: visual_quality_score (1..10), renovation_tier, is_real_interior_ok (skipped for land), reason_az
  - Max 1 attempt per listing (visual_score_attempts); on error/timeout/bad JSON -> log warn, return None, no retry loop
        |
        v
[Stage 3: Coarse-Bucket 70/30 Selector] (reuses src/worker/adaptive_optimizer.py)
  - Primary sort: OUTREACH_PRIORITY (COMMISSION_AGREED > AVAILABILITY_CONFIRMED > STANDARD)
  - Non-land with is_real_interior_ok == false are excluded from selection
  - Collapsed coarse bucket (<= 8 buckets/account):
      land -> "land|<zone>" (ignores renovation_tier)
      apartment / house_villa -> "<property_type>|<renovation_tier>|<zone>"
  - Cold start (< 30 matured/account OR bucket n < 6): static quality score (0..100)
  - Post-gate: deterministic 10-pick cycle (7 Champion, 3 Explorer) using
    _compute_30d_medians() + compute_creative_lift() + Bayesian smoothing (PRIOR_WEIGHT=4, HALF_LIFE_DAYS=35)
  - Tiered Fallback Cascade (NEVER relaxes owner gate, allowed_deal_types, or allowed_property_types):
      (1) Preferred bucket -> (2) Drop zone constraint ->
      (3) Relax min_photo_count -> (4) Relax 72h freshness to existing unposted backlog
        |
        v
[RENDER_INITIAL Job Enqueued] -> Existing Video & Creative Engine
```

### 1. Account-Agnostic Ingestion & Structured Classification

*   **`property_type` enum:** `apartment`, `house_villa`, `land`, `commercial`, `garage`, `other`.
    *   In `_parse_next_data`, inspect `bina.az` keys `category`, `categoryId`, `categoryName`, `estateType`, and title/description with Azerbaijani keyword fallback (`obyekt`, `kommersiya`, `ofis`, `mağaza` → `commercial`; `torpaq`, `sot` → `land`; `həyət evi`, `villa`, `bağ evi` → `house_villa`; `qaraj` → `garage`; `mənzil`, `otaqlı` → `apartment`).
*   **`deal_type` enum:** `sale`, `rent`, `unknown`.
    *   Parameterize `leased: Optional[bool] = False` in `build_listings_url()` (default `False` until rental accounts launch). In `_parse_next_data`, read `leased` / `rent` booleans with keyword fallback (`kirayə`, `icarə`, `aylıq`, `günlük` → `rent`; `satılır`, `kupça`, `çıxarış` → `sale`; otherwise `unknown`).
*   **`renovation_tier` enum:** `renovated`, `average`, `unrenovated`, `unknown`.
    *   Parsed from listing attributes/keywords (`təmirli`, `əla təmirli`, `super təmir` → `renovated`; `təmirsiz`, `podmayak` → `unrenovated`), then refined by Stage-2 Vision when scored. For `property_type == "land"`, `renovation_tier` is stored as `"unknown"` and excluded from bucket keys.
*   **`zone` derivation:** `derive_zone(listing)` reuses `ELITE_CENTRAL_DISTRICTS` (`central`), `SUBURBAN_DISTRICTS` (`suburban`), and everything else (`mid`) in `src/worker/account_router.py`.
*   **Relationship to legacy `archetype`:** Existing `archetype` (`budget | luxury | villa | commercial`) remains populated for video styling backward compatibility; `property_type` is the canonical selection field.
*   **Pruning exemption:** `local_worker.py:1029–1037` must skip `prune_unrendered_new_listing(lid)` whenever `property_type in ("commercial", "garage")`, `deal_type == "rent"`, or `seller_verification_status == "unverified_hold"`.

### 2. Declarative Per-Account Filter Profiles

Stored in `agency_settings.niche_rules_json.account_filters`:

```json
{
  "account_filters": {
    "AFFORDABLE": {
      "allowed_deal_types": ["sale"],
      "allowed_property_types": ["apartment", "house_villa", "land"],
      "min_photo_count": 5,
      "min_photo_count_land": 3
    },
    "GENERAL": {
      "allowed_deal_types": ["sale"],
      "allowed_property_types": ["apartment", "house_villa", "land"],
      "min_photo_count": 5,
      "min_photo_count_land": 3
    },
    "LUXURY": {
      "allowed_deal_types": ["sale"],
      "allowed_property_types": ["apartment", "house_villa", "land"],
      "min_photo_count": 5,
      "min_photo_count_land": 3
    }
  }
}
```

### 3. Broker-Filter Hardening (`seller_filter.py`, `bina_scraper.py`, `run_pipeline.py`)

*   In `run_pipeline.py:755–783` (`specific_id` path), invoke `classify_seller_is_owner` **before** `download_full_hd_photos` (L763–771) and enforce the result on both cloud (`ingest_scraped_listing`) and SQLite (`save_listing`, L782) paths.
*   If explicit operator flag `force_allow_non_owner=true` is passed, record `seller_verification_status = "manual_override"`.
*   **Precedence invariant:** Force `is_owner = false` whenever `seller_verification_status != "verified_owner"` so legacy queries filtering `is_owner = true` cannot leak `unverified_hold` or `rejected_broker` rows.
*   Stage-1 gate accepts: `seller_verification_status == "verified_owner"`, `"manual_override"`, or legacy `(seller_verification_status IS NULL AND is_owner == true)`.
*   In `scrape_and_process_page()` (`bina_scraper.py:741–753`), persist `unverified_hold` rows instead of silently skipping via `continue`.
*   Persist `agency_name`, `has_agency_logo`, and `contact_type_name` on `public.listings` for auditing.

### 4. Stage-2 Capped Vision Quality Scorer

*   **Cross-run daily cap:** Before scoring, query `SELECT COUNT(*) FROM listings WHERE agency_id = $1 AND visual_scored_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Baku') AT TIME ZONE 'Asia/Baku')`. Score at most `max(0, 12 - already_scored_today)` listings per Baku day (cap 3–4 per niche).
*   **Image sampling without extra downloads:** Pick **3 URLs** (`photo_urls[0]` cover + 2 evenly-spaced indices from the remainder), fetch via `BinaScraper._http_get` (or reuse local paths if already downloaded), and encode with existing `encode_image_to_base64_jpeg(max_dimension=512)` (optionally passing through `deduplicate_similar_photos`).
*   **Prompt & response schema:** Returns strict JSON: `{"visual_quality_score": 1-10, "renovation_tier": "...", "is_real_interior_ok": true|false, "reason_az": "..."}`. For `property_type == "land"`, skip the interior check and persist `is_real_interior_ok = NULL`.
*   **No retry loop:** Stage-2 candidate query explicitly filters `AND visual_scored_at IS NULL AND visual_score_attempts = 0`. On timeout, API error, or malformed JSON: log a warning, increment `visual_score_attempts`, store `visual_score_error`, leave `visual_scored_at = NULL`, and fall back to static scoring.
*   **Disqualification:** On non-land listings, `is_real_interior_ok == false` excludes the candidate from Stage-3 selection.

### 5. Static Quality Score Formula (0–100, Deterministic)

Used during Stage-1 pre-sort, cold start (`< 30` matured/account), and within-bucket ranking:

*   `visual_component` (0–50): `(visual_quality_score / 10.0) * 50.0` (if `NULL`, default `visual_quality_score = 5.0` → `25.0`).
*   `metadata_component` (0–25): +5 each for `has_bill_of_sale`, `area > 0`, `rooms > 0` (or `land`), `district_normalized` non-empty, `len(description) >= 40`.
*   `photo_component` (0–15): `(min(photo_count, 10) / 10.0) * 15.0`.
*   `freshness_component` (0–10): `10.0` if age `<= 24h`, `6.0` if `<= 72h`, `2.0` otherwise.
*   **Tie-breaker:** newest `created_at` DESC, then `bina_id` DESC.
*   **Primary override:** `sort_candidates_commission_first()` (`OUTREACH_PRIORITY`: `COMMISSION_AGREED > AVAILABILITY_CONFIRMED > STANDARD`) runs **before** score/bucket sorting so broker-agreed deals are never regressed.

### 6. Reusing `adaptive_optimizer.py` for 70/30 Selection

*   Extract `_compute_30d_medians(matured_pubs)` from `update_creative_playbook()` (`adaptive_optimizer.py:253–290`) and reuse it with `compute_creative_lift(row, medians)` (`L181–221`, 48h maturation, `MIN_VIEWS_FOR_RATE = 50`).
*   **Pinned constants:**
    *   `MIN_MATURED_PER_ACCOUNT = 30`
    *   `MIN_MATURED_PER_BUCKET = 6`
    *   `SELECTION_PRIOR_WEIGHT = 4`
    *   `SELECTION_PRIOR_MEAN = 1.0` (multiplicative median baseline, matching `compute_creative_lift()` where `1.0` = account+channel 30d median)
    *   `SELECTION_HALF_LIFE_DAYS = 35`
    *   **Exact Bayesian decay & smoothing formula:**
        *   `age_days = max(0.0, (now - published_at).total_seconds() / 86400.0)`
        *   `w_i = 0.5 ** (age_days / SELECTION_HALF_LIFE_DAYS)`
        *   `smoothed_lift = (sum(w_i * lift_i) + SELECTION_PRIOR_WEIGHT * SELECTION_PRIOR_MEAN) / (sum(w_i) + SELECTION_PRIOR_WEIGHT)`
    *   **Deterministic 70/30 cycle:** Maintain `cycle_index` (0..9) per niche; positions `{0,1,2,4,5,6,8}` select **Champion** (highest `smoothed_lift` bucket), positions `{3,7,9}` select **Explorer** (lowest-sample allowed bucket).
*   **Stratification note:** Score lift relative to the 30d niche+channel median (already normalized in `compute_creative_lift()`) so property-type lift stays comparable across hook/duration variants.
*   **Atomic persistence (`selection_evolution` in `agency_settings.niche_rules_json`):** Patch via `jsonb_set` (or merge helper) to avoid clobbering `adaptive_evolution`:

```json
{
  "selection_evolution": {
    "enabled": true,
    "AFFORDABLE": {
      "cycle_index": 0,
      "matured_count": 0,
      "winning_bucket": null,
      "bucket_stats": {}
    }
  }
}
```

*   **Applies to ALL `SCRAPE_NEW` enqueue paths (`local_worker.py:842–1025`):** Both `AUTO_SCHEDULER` (L842–869), manual `force_max_renders` (L897–950), and the secondary niche-filtered scrape (L947–990) route through Stage 1–3. Preserve the existing `LUXURY <= 500_000` price ceiling (`L934–935, L982–983`).

### 7. Database Schema Additions (`public.listings`)

New nullable, backward-compatible columns with `CHECK` constraints:
*   `property_type TEXT CHECK (property_type IS NULL OR property_type IN ('apartment','house_villa','land','commercial','garage','other'))`
*   `deal_type TEXT CHECK (deal_type IS NULL OR deal_type IN ('sale','rent','unknown'))`
*   `renovation_tier TEXT CHECK (renovation_tier IS NULL OR renovation_tier IN ('renovated','average','unrenovated','unknown'))`
*   `photo_count INTEGER CHECK (photo_count IS NULL OR photo_count >= 0)`
*   `agency_name TEXT`
*   `has_agency_logo BOOLEAN`
*   `contact_type_name TEXT`
*   `seller_verification_status TEXT CHECK (seller_verification_status IS NULL OR seller_verification_status IN ('verified_owner','rejected_broker','unverified_hold','manual_override'))`
*   `visual_quality_score NUMERIC(3,1) CHECK (visual_quality_score IS NULL OR (visual_quality_score >= 1 AND visual_quality_score <= 10))`
*   `is_real_interior_ok BOOLEAN`
*   `visual_score_attempts INTEGER NOT NULL DEFAULT 0`
*   `visual_score_error TEXT`
*   `visual_scored_at TIMESTAMPTZ`
*   `selection_bucket TEXT`

Indexes:
*   Partial index on `(agency_id, deal_type, property_type, seller_verification_status)` for Stage-1 candidate queries.
*   Index on `(agency_id, visual_scored_at)` for the Baku-day Vision cap count.

## Alternatives Considered

### Alternative A: Hardcode Commercial & Rental Deletion Inside `bina_scraper.py`

*   **Pros:** Simple one-line drop rule; saves slightly on Supabase row storage.
*   **Cons:** Destroys ingestion flexibility; launching dedicated commercial (`obyekt`) or rental (`kirayə`) accounts later would require rewriting scraper parsing and backfilling historical supply.
*   **Reason for Rejection:** Rejected by author: future commercial and rental accounts are planned, so exclusions must live in declarative per-account filter profiles (`account_filters`) and be exempted from `prune_unrendered_new_listing()`.

### Alternative B: Full-Gallery Vision AI Scoring on Every Scraped Listing

*   **Pros:** Scores every candidate immediately without relying on Stage-1 photo count or completeness heuristics.
*   **Cons:** Sends ~600 images/day (50 listings × 12 photos) through Vision AI, creating unnecessary latency and token cost for listings already disqualified by free rules.
*   **Reason for Rejection:** Rejected during Goldfish cost review: Stage-1 free filtering + DB-counted cap of 12 finalists/day × 3 images (`<= 36 images/day`) cached by `bina_id` achieves the quality gate at ~6% of the cost.

### Alternative C: Immediate Aggressive Bandit Exploitation (`district × renovation × property_type`)

*   **Pros:** Reacts immediately to early views after the first few videos.
*   **Cons:** At 1 video/account/day (~7/week) with 48h maturation, crossing 20+ districts with renovation and property type creates 50–200+ sparse cells. A single viral video or hook change confounds the property signal and starves untested categories.
*   **Reason for Rejection:** Rejected by Goldfish stats/YAGNI review: replaced with collapsed coarse buckets (`<= 8/account`), Bayesian smoothing (`PRIOR_WEIGHT=4`, `HALF_LIFE_DAYS=35`), cold-start gate (`>= 30/account`, `>= 6/bucket`), and deterministic 70/30 cycle.

### Alternative D: Build a Separate ML/Bandit Service Outside `adaptive_optimizer.py`

*   **Pros:** Clean isolation from video hook/duration optimization.
*   **Cons:** Duplicates 48h maturation logic, 30d-median normalization, Supabase settings persistence, and cooldown handling across two engines.
*   **Reason for Rejection:** Rejected to minimize maintenance debt: `src/worker/adaptive_optimizer.py` already implements `compute_creative_lift()` and sample-gated 70/30 selection.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Token & Quota Budget:** Stage-2 Vision calls are strictly DB-capped at `<= 12 listings/Baku day × 3 photos = 36 low-detail (512px) images/day`, max 1 attempt per listing, cached per `bina_id`.
*   **Fail-Closed Owner Safety:** Any missing API key, timeout, or low-confidence (`< 0.65`) broker classification places the listing in `unverified_hold` and forces `is_owner = false`, blocking auto-render without explicit `manual_override`.
*   **Backward Compatibility & Rollout:** All new columns on `public.listings` are nullable (except `visual_score_attempts DEFAULT 0`). Legacy rows with `seller_verification_status IS NULL` fall back safely to `is_owner = true`. No breaking changes to existing `render_versions` or `publications`.
*   **Rollback:** Setting `selection_evolution.enabled = false` in `agency_settings.niche_rules_json` reverts selection instantly to deterministic static quality ranking while keeping hard `account_filters` active.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `supabase/migrations/20261222_listing_selection_evolution.sql` (Create)

*   **Type / Scope:** Database migration (Supabase Postgres).
*   **Proposed Changes:** Add nullable columns (with `CHECK` constraints) to `public.listings`: `property_type`, `deal_type`, `renovation_tier`, `photo_count`, `agency_name`, `has_agency_logo`, `contact_type_name`, `seller_verification_status`, `visual_quality_score`, `is_real_interior_ok`, `visual_score_attempts` (`NOT NULL DEFAULT 0`), `visual_score_error`, `visual_scored_at`, and `selection_bucket`. Add partial index `(agency_id, deal_type, property_type, seller_verification_status)` and index `(agency_id, visual_scored_at)`.

#### 2. `src/scraper/bina_scraper.py` (Modify)

*   **Type / Scope:** Python ingestion & parsing.
*   **Proposed Changes:**
    *   Parameterize `leased: Optional[bool] = False` in `build_listings_url()` (L221).
    *   In `_parse_next_data` (L393–L418) and `specific_id` detail parser, extract `property_type`, `deal_type` (`sale | rent | unknown` via `leased`/`rent` keys + Azerbaijani keyword fallback), `renovation_tier`, `photo_count`, `agency_name`, `has_agency_logo`, and `contact_type_name`.
    *   Remove hardcoded `"Mənzil"` title formatting in both `_parse_next_data` (L385, L388) and `_parse_html_fallback` (L470).
    *   In `scrape_and_process_page()` (L741–L753), persist `unverified_hold` listings with `seller_verification_status` and `is_owner = false` instead of skipping with `continue`.

#### 3. `src/ai/seller_filter.py` (Modify)

*   **Type / Scope:** Python owner-verification gate.
*   **Proposed Changes:**
    *   Return structured verification status (`verified_owner`, `rejected_broker`, or `unverified_hold`) alongside reason/confidence.
    *   Change silent fail-open on missing API key, API exception, or confidence `< 0.65` to `unverified_hold`.
    *   Keep `DEFAULT_SELLER_FILTER_MODEL` configurable via env override (matching `gemini-3.8-flash` default).

#### 4. `src/cloud/supabase_repo.py` (Modify)

*   **Type / Scope:** Python database repository.
*   **Proposed Changes:**
    *   Persist all new listing columns in `build_listing_upsert_payload()`, enforcing `is_owner = False` whenever `seller_verification_status != "verified_owner"`.
    *   In `upsert_listing()` (L571–L582), reuse `resolve_canonical_listing_niche()` from `account_router.py` instead of price-only rules.
    *   Add `count_visual_scored_today(agency_id, baku_day_start_iso)` and `update_listing_visual_score(listing_id, score, renovation_tier, is_real_interior_ok, selection_bucket, error=None)`.

#### 5. `src/worker/account_router.py` (Modify)

*   **Type / Scope:** Python routing & declarative account filters.
*   **Proposed Changes:**
    *   Add `derive_zone(listing)` returning `"central"`, `"mid"`, or `"suburban"`.
    *   Add `get_account_filter_profile(niche, niche_rules)` with defaults excluding `commercial`/`rent` and enforcing `min_photo_count = 5` (`min_photo_count_land = 3`).
    *   Add `passes_account_filter(listing, profile)` checking owner gate (`verified_owner` | `manual_override` | legacy `NULL + is_owner=true`), `deal_type`, `property_type`, `is_real_interior_ok != false` (non-land), and `photo_count`.

#### 6. `src/ai/vision_analyzer.py` (Modify)

*   **Type / Scope:** Python Vision AI quality scorer.
*   **Proposed Changes:**
    *   Add `score_candidate_photos(image_sources, listing, max_images=3, fetch_fn=None)` reusing `encode_image_to_base64_jpeg(max_dimension=512)` (and optional `fetch_fn` using `BinaScraper._http_get` for remote URLs).
    *   Skip interior check for `property_type == "land"`. On error/timeout/bad JSON, log warning and return `None` with zero retry loop.

#### 7. `src/worker/adaptive_optimizer.py` (Modify)

*   **Type / Scope:** Python sample-gated 70/30 selector.
*   **Proposed Changes:**
    *   Extract shared `_compute_30d_medians(matured_pubs)` from `update_creative_playbook()` (L253–290) and reuse it with `compute_creative_lift()`.
    *   Add `build_selection_bucket(property_type, renovation_tier, zone)` collapsing `land` to `"land|<zone>"`.
    *   Add `compute_static_quality_score(listing, now)` using the pinned 0–100 formula and tie-breakers.
    *   Add `select_best_candidate_for_niche(candidates, matured_pubs, niche, state, profile)` preserving `OUTREACH_PRIORITY`, enforcing `MIN_MATURED_PER_ACCOUNT = 30`, `MIN_MATURED_PER_BUCKET = 6`, `PRIOR_WEIGHT = 4`, `HALF_LIFE_DAYS = 35`, deterministic 7/3 cycle, and invariant-safe 4-step fallback cascade.

#### 8. `src/worker/local_worker.py` & `run_pipeline.py` (Modify)

*   **Type / Scope:** Python worker orchestration & ingestion entry points.
*   **Proposed Changes:**
    *   In `run_pipeline.py:755–783` (`specific_id` path), run `classify_seller_is_owner` **before** `download_full_hd_photos` and enforce on both cloud (`ingest_scraped_listing`) and SQLite (`save_listing`, L782) paths (`manual_override` when `force_allow_non_owner=true`).
    *   In `local_worker.py:842–1025` (`AUTO_SCHEDULER`, manual `force_max_renders`, and secondary niche scrape at L947–990), apply Stage 1–3 selection while preserving `sort_candidates_commission_first()` and `LUXURY <= 500_000`.
    *   In `local_worker.py:1029–1037`, exempt `commercial`, `garage`, `rent`, and `unverified_hold` rows from `prune_unrendered_new_listing()`.
    *   Patch `agency_settings.niche_rules_json.selection_evolution` atomically without overwriting `adaptive_evolution`.

#### 9. `tests/test_listing_selection_evolution.py` (Create)

*   **Type / Scope:** Pytest unit & integration tests.
*   **Proposed Changes:** Cover:
    *   `property_type` / `deal_type` extraction (apartment, commercial, land, house, rental, unknown).
    *   `passes_account_filter` blocking `commercial`, `rent`, `unverified_hold`, `is_real_interior_ok=false` (non-land), and low photo counts while allowing `land` without interior check.
    *   `seller_filter.py` fail-closed `unverified_hold` + `is_owner=false` invariant + `specific_id` pre-download enforcement.
    *   Pruning exemption for `commercial`, `rent`, and `unverified_hold`.
    *   Stage-2 DB daily cap (`<= 12/day`), `visual_score_attempts` no-retry guard, and cache hit skipping API call.
    *   Static 0–100 score formula, `OUTREACH_PRIORITY` precedence, cold-start gate (`< 30`), post-gate deterministic 7/3 cycle, and invariant-safe fallback cascade.

### Verification Plan

*   **Syntax / Static Check:** `python -m py_compile` on all modified Python files.
*   **Unit Tests:** `pytest tests/test_listing_selection_evolution.py tests/test_adaptive_optimizer.py tests/test_creative_spec.py -v` (all green).
*   **Migration Verification:** Apply migration on Supabase `qcnghfjlvwiriyzqiuea` and verify new columns, `CHECK` constraints, and indexes.
*   **Dry-Run Check:** Run one `SCRAPE_NEW` cycle and verify:
    1. Commercial (`obyekt`) and rental (`kirayə`) rows are tagged accurately, not pruned, and skipped by residential accounts.
    2. Stage-2 Vision scores at most 12 candidates per Baku day (`<= 36` images) and caches `visual_quality_score` / `visual_scored_at` / `is_real_interior_ok`.
    3. `selection_evolution` state is persisted cleanly alongside `adaptive_evolution` in `agency_settings.niche_rules_json`.

--------------------------------------------------------------------------------

*Drafted with EGM*
