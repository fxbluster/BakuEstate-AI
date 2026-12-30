# Two-Speed Listing Video Editor & Visual Evolution Engine

* **Author:** fxbluster
* **Status:** Approved (Round 2 fixes applied)
* **Date:** 2026-12-30

---

## Overview

This design upgrades BakuEstate-AI's normal listing video pipeline into a **Two-Speed Hybrid** architecture:

1. **Daily Conveyor (Deterministic & Fast):** Keeps [src/media/ffmpeg_compositor.py](../../src/media/ffmpeg_compositor.py) as the final H.264/AAC muxer so daily video assembly stays predictable and operator workload remains ~30 minutes/day. Replaces the static PIL overlays ([src/media/glass_badge.py](../../src/media/glass_badge.py)) with versioned HTML/CSS/SVG micro-overlays (`overlay_v2`) rendered to RGBA PNG sequences via Playwright, plus 1–2 optional 2-second editorial data beats adapted from `reel-studio-v8` / `diorama-doc-25d`.
2. **Best-of-N Veo Vision QA:** Retains the founder's abundant ElevenLabs/Veo credits without shipping unvetted AI clips. Generates `N = 2` 4s I2V candidates on slide 0 (hero) and `N = 1` on slide 1 (budget cap raised cleanly to `16,000` credits), runs deterministic FFmpeg health checks (duration via `ffmpeg -i` stderr, mean luma, frame-diff) plus multimodal vision QA on a 4-frame strip reusing [src/ai/vision_analyzer.py](../../src/ai/vision_analyzer.py), selects the cleanest passing clip, and falls back to Ken Burns motion if candidates fail.
3. **Weekly AI Video Editor (Proposal Generator, Human Approved):** Once a week, compiles 5-frame contact sheets (`0.5s`, `2.0s`, mid, insert/`0.75×dur`, CTA) of top 5 vs. bottom 5 matured videos alongside retention/save/share metrics. Outputs a read-only CLI artifact under `data/output/weekly_editor/YYYY-MM-DD.{md,json}` with at most 1–2 discrete structural upgrade proposals (`overlay_vN+1` or one new 2s editorial beat) and side-by-side 3-listing canary previews for one weekly approve/reject decision.
4. **Honest Background Evolution:** Keeps [src/worker/adaptive_optimizer.py](../../src/worker/adaptive_optimizer.py), `creative_playbook`, and `replication_queue` running using existing `compute_creative_lift()` normalization (safe against TikTok `NULL` metrics), strict sample floors, and 14-day TTLs.

---

## Problem

Live data from `qcnghfjlvwiriyzqiuea` (2026-12-30) and the codebase audit reveal four concrete bottlenecks:

1. **Dated Static Visuals ([src/media/glass_badge.py](../../src/media/glass_badge.py), [src/media/ffmpeg_compositor.py](../../src/media/ffmpeg_compositor.py)):** `build_cinematic_video()` composites 5 static base PNGs (`bottom_scrim.png`, `hero_badge.png` at `y=240` where `height` bumps `220→260` when `hook_text` is non-empty, `top_info_pill.png` `840×84` at `(36,54)`, `cta_badge.png`, `logo_watermark.png` `128×128`) plus an optional 6th static `visual_insert_{ins_idx}.png` (`location_card` | `price_compare_card`). Only one `0.35s` fade-out animates the hero card.
2. **Watch-Time Gap (`6.3s` vs. `18.1s`):** Matured `INFO` videos (`n = 6`) average **763 views / 18.1s watch time**; matured `LISTING` videos (`n = 62`) average **330 views / 6.3s watch time**. Normal listings present facts like a static brochure instead of an editorial mini-story.
3. **Unvetted Veo AI Clips ([src/media/elevenlabs_video.py](../../src/media/elevenlabs_video.py)):** Current defaults (`CREDIT_COST_VIDEO_4S = 4000`, `DEFAULT_DAILY_ACCOUNT_BUDGET = 10000`, `DEFAULT_MIN_ACCOUNT_SPEND = 8000`) spend 8,000 credits on 2× 4s clips (the `max_clips=1` argument passed by `ffmpeg_compositor.py` is ignored inside `generate_ai_intro_clips()`). Validation stops at `is_file()` checks (`res0.is_file()`, `res_x.is_file()`, `res_fb.is_file()`).
4. **Noisy & Starved Evolution ([src/worker/adaptive_optimizer.py](../../src/worker/adaptive_optimizer.py)):**
   * `adaptive_evolution` has **0 completed A/B tests** because splitting `MIN_CHAMPION_SAMPLES = 5` / `MIN_CHALLENGER_SAMPLES = 3` per niche starves convergence.
   * `creative_playbook.proven_rules` uses `avg_lift` with no minimum sample floor (promoting a rule at `sample_count: 2`). Note: `accounts_validated` counts distinct `channel_niche` values (`len(ent["niches"])`), not social handles.
   * `replication_queue` tasks expire unused because their TTL is `timedelta(days=3)`.
   * The optimizer never inspects rendered frames, so it is blind to visual defects.

---

## Goals

* Replace static `glass_badge.py` overlays with versioned, schema-validated HTML/CSS/SVG micro-overlay packs (`overlay_v2+`) rendered to RGBA PNG sequences (30 FPS) and composited by `ffmpeg_compositor.py` without breaking Azerbaijani glyphs (`ə, Ə, ğ, Ğ, ş, Ş, ç, Ç, ı, İ, ö, Ö, ü, Ü`).
* Reuse the existing `visual_inserts` timing window (`hero_end_time + 0.2` to `cta_start_time - 0.2`) to render 1–2 optional 2-second editorial data beats (`price_m2_beat`, `metro_pin_beat`, `kupca_seal_beat`).
* Add automated Best-of-N Veo candidate selection (`N = 2` slide 0, `N = 1` slide 1 with optional retry) under a raised `DEFAULT_DAILY_ACCOUNT_BUDGET = 16000` cap, bounded by `ThreadPoolExecutor(max_workers=2)` + `90s` poll timeout (`240s` total Veo budget), FFmpeg stderr health checks, and multimodal Vision QA with Ken Burns fallback.
* Tighten background evolution gates: global cross-niche A/B pool (`state["GLOBAL"]`) ranked via existing `compute_creative_lift()` (safe against TikTok `NULL` metrics), `creative_playbook` minimum floor (`sample_count >= 5` across `>= 2` distinct `channel_niche` values using median lift for both `proven_rules` and `anti_patterns`), and `replication_queue` TTL raised from 3 days to 14 days (requiring `>= 2` confirming videos grouped by `opener_type`).
* Generate a read-only Weekly AI Video Editor bundle (`data/output/weekly_editor/YYYY-MM-DD.{md,json}`) with top 5 vs. bottom 5 contact sheets and max 1–2 versioned upgrade proposals verified against 3 fixed fixture listings side-by-side.
* Keep daily operator effort at ~30 minutes/day with zero runtime layout mutations during normal posting.

---

## Non-Goals

* Rewriting the entire listing video renderer into Remotion or replacing FFmpeg as the final muxer/encoder.
* Freeform per-listing LLM-authored layout/animation code in production.
* Auto-promoting AI-authored visual packs to production without explicit weekly human approve/reject.
* Reducing or removing the founder's ElevenLabs TTS or Veo credit allocation.
* Modifying existing Info Day multi-style routing (`INFO_STYLE_REGISTRY`: `reel-studio-v8`, `diorama-doc-25d`).
* Building a new web dashboard review UI in Phase 1 (deferred until after CLI review flow proves value).

---

## Resolved Decisions (Previously Open Questions)

* **Q1 (Intermediate Overlay Format — Resolved):** Standardize on **30 FPS RGBA PNG sequences** fed to FFmpeg (`-framerate 30 -i %04d.png`). Avoids VP9 `yuva420p` alpha edge defects and ProRes temp bloat on Windows. Cache under `data/output/pack_cache/` with 7-day TTL and 5 GB LRU eviction cap.
* **Q2 (Best-of-N Veo Counts & Credit Budget — Resolved):** Default to **`N = 2` candidates on slide 0 (hero, `8,000` credits)** and **`N = 1` candidate on slide 1 (`4,000` credits, max 1 retry = `4,000`)**. Raise `DEFAULT_DAILY_ACCOUNT_BUDGET` from `10000` to `16000` (env-overridable via `ELEVENLABS_AI_DAILY_BUDGET`) and keep `DEFAULT_MIN_ACCOUNT_SPEND = 8000` intact.
* **Q3 (Weekly Review Delivery Surface — Resolved):** Phase 1 outputs a **read-only CLI artifact** under `data/output/weekly_editor/YYYY-MM-DD.{md,json}` (outside git history) plus side-by-side canary preview JPEGs. Web UI integration is deferred to a follow-up phase.

---

## Critical User Journeys (CUJs)

### CUJ 1: Daily Automated Listing Render with `overlay_v2` & Veo Vision QA

* **Given:** A new `bina.az` listing passes pre-selection and enters `RENDER_INITIAL` with `visual_pack_state.active_pack_id = "overlay_v2"`.
* **When:** [src/worker/local_worker.py](../../src/worker/local_worker.py) reads `active_pack_id` and passes it into `process_listing_video_and_dispatch()` in [run_pipeline.py](../../run_pipeline.py), which calls `build_cinematic_video()` in [src/media/ffmpeg_compositor.py](../../src/media/ffmpeg_compositor.py).
* **Then:** `elevenlabs_video.py` generates Best-of-N Veo candidates concurrently (within `240s` budget), runs FFmpeg stderr checks + 4-frame Vision QA (`vision_analyzer.py`), picks the highest-scoring passing clip (or Ken Burns fallback), renders/caches `overlay_v2` RGBA PNG sequences + 1–2 optional 2s editorial beats, muxes the 1080×1920 MP4, writes the 5-frame contact sheet alongside the MP4, uploads both MP4 and contact sheet, and persists `contact_sheet_url`, `visual_pack_id`, `ai_video_usage`, and `veo_qa` inside `render_versions.ab_metadata` without overwriting keys in `local_worker.py`.

### CUJ 2: Weekly AI Video Editor Review Session

* **Given:** 7 days of published listings with matured metrics and uploaded contact sheets exist.
* **When:** The founder runs `python scripts/weekly_video_editor.py --agency-id <uuid>`.
* **Then:** The script writes `data/output/weekly_editor/YYYY-MM-DD.{md,json}` showing top 5 vs. bottom 5 videos (contact sheets + `avg_watch_sec`, saves, shares, comments, `veo_qa` pass rates) and 1–2 discrete structural proposals. Running `--canary <pack_id>` renders 3 fixture listings side-by-side against `active_pack_id` into `data/output/weekly_editor/canary_<pack_id>.jpg` and fails non-zero on any schema, font, or DOM overflow error. Running `--promote <pack_id>` or `--rollback` atomically updates `visual_pack_state` via `rpc/patch_niche_rules_key`.

### CUJ 3: Noise-Free Background Evolution

* **Given:** [src/worker/adaptive_optimizer.py](../../src/worker/adaptive_optimizer.py) runs periodically over `publications` and `render_versions`.
* **When:** Sample counts are below threshold (`sample_count < 5` or `< 2` distinct `channel_niche` values).
* **Then:** No rule is promoted into `creative_playbook.proven_rules` or `anti_patterns`, `replication_queue` does not spawn 3-day doomed tasks, and the single globally pooled A/B test (`state["GLOBAL"]`) ranks arms safely across both IG and TT using `compute_creative_lift()`.

---

## Technical Plan (Architecture)

The architecture separates **daily deterministic video assembly** from **weekly creative evolution** while keeping [src/media/ffmpeg_compositor.py](../../src/media/ffmpeg_compositor.py) as the single final H.264/AAC muxer.

```text
+-----------------------------------------------------------------------------+
|                        DAILY CONVEYOR (Deterministic)                       |
|                                                                             |
|  local_worker.py -> reads visual_pack_state.active_pack_id                  |
|                          |                                                  |
|                          v                                                  |
|  run_pipeline.py -> process_listing_video_and_dispatch(..., active_pack_id) |
|                          |                                                  |
|                          v                                                  |
|   [elevenlabs_video.py: Concurrent Best-of-N Veo (max 240s, budget 16k)]    |
|        |-- Stage A: ffmpeg -i stderr (dur, YAVG>12, frame-diff>=1.0)        |
|        |-- Stage B: vision_analyzer.py 4-frame strip (>=7/10, no artifact)  |
|        +-- Fail: Ken Burns fallback | Outage: QA_UNAVAILABLE + Stage A pass |
|                          |                                                  |
|                          v                                                  |
|   [visual_pack_renderer.py: active_pack_id -> 30fps RGBA PNG seq]           |
|        |-- Strict pack_id regex + CSP + textContent-only escaping           |
|        |-- Cached by sha256(pack_id + props) [7d TTL / 5 GB LRU]            |
|        +-- 1-2 optional 2s editorial beats (price/m2 | metro | kupca)       |
|                          |                                                  |
|                          v                                                  |
|   [ffmpeg_compositor.py: H.264/AAC mux -> returns Path]                     |
|        +-- Side-channel attrs: last_contact_sheet_path, last_visual_pack_id,|
|            last_ai_video_usage, last_veo_qa                                 |
|                          |                                                  |
|                          v                                                  |
|   Upload MP4 + contact sheet -> merge into render_versions.ab_metadata      |
+-----------------------------------------------------------------------------+
                                   |
                        (persisted in storage / DB)
                                   v
+-----------------------------------------------------------------------------+
|                  WEEKLY AI VIDEO EDITOR (Proposal-Only)                     |
|                                                                             |
|  [adaptive_optimizer.py]             [scripts/weekly_video_editor.py]       |
|   - state["GLOBAL"] A/B pool          - Top 5 vs Bottom 5 contact sheets    |
|   - compute_creative_lift()           - vision_analyzer.py critique         |
|   - Playbook: n>=5, >=2 niches,       - Max 1-2 candidate diffs             |
|     median lift (proven & anti)       - Writes data/output/weekly_editor/   |
|   - Replication queue: 14d TTL,       - --canary: 3 fixtures + DOM check    |
|     >=2 confirming videos             - --promote / --rollback via atomic   |
|                                         rpc/patch_niche_rules_key           |
+-----------------------------------------------------------------------------+
```

### 1. Swappable Visual Component Packs (`templates/packs/<pack_id>/`)

* **Strict `pack_id` & Path Containment:** Validate `pack_id` against `^[a-z0-9][a-z0-9_-]{1,31}$` and assert the resolved directory stays strictly inside `templates/packs/`.
* **`manifest.json` Schema (Required Fields):**
  * `pack_id` (string), `schema_version` (`1`), `canvas` (`{"width": 1080, "height": 1920, "fps": 30}`).
  * `safe_zones`: `{"intro_card": {"x": 80, "y": 240, "w": 920, "h": 260}, "top_header": {"x": 36, "y": 54, "w": 840, "h": 84}, "cta_footer": {"x": 80, "y": 1520, "w": 920, "h": 140}, "editorial_beat": {"x": 80, "y": 360, "w": 920, "h": 260}}`.
  * `fonts`: local `.ttf`/`.woff2` filenames bundled in `templates/packs/<pack_id>/fonts/` (verified for `ə, Ə, ğ, Ğ, ş, Ş, ç, Ç, ı, İ, ö, Ö, ü, Ü`).
  * `props`: explicit max lengths (`title <= 64`, `district <= 32`, `price <= 24`, `specs <= 48`, `hook_text <= 60`, `cta_line <= 48`), HTML-escaped and injected strictly via `textContent` (never raw string interpolation or `innerHTML`).
* **Playwright Sandbox:** Abort all network requests outside the local pack directory via `page.route()`, enforce CSP `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'`, and render deterministic **30 FPS RGBA PNG sequences** (e.g., `intro_card` = 66 frames / `2.2s`, `editorial_beat` = 60 frames / `2.0s`; `top_header` and `cta_footer` = single static PNG or animated entrance + hold).
* **Deterministic Editorial Beat Selection & Placement:** Replaces `creative_plan.visual_inserts` whenever `active_pack_id` renders successfully (preventing overlaps). Window is `[w_start = hero_end_time + 0.2, w_end = cta_start_time - 0.2]`:
  * If `w_end - w_start < 2.2s`: emit `0` beats.
  * If `2.2s <= w_end - w_start < 4.4s`: emit max `1` beat at `w_start + 0.2` (`2.0s`).
  * If `w_end - w_start >= 4.4s`: emit up to `2` beats at `w_start + 0.2` (`2.0s`) and `min(w_end - 2.0, w_start + 2.6)` (`2.0s`).
  * Priority & prop formatting:
    1. `price_m2_beat` when `price_azn_normalized > 0` and `area > 0` → `f"{int(round(price_azn_normalized / area)):,}".replace(",", " ") + " AZN/m²"`.
    2. `kupca_seal_beat` when `has_bill_of_sale is True` → static label `"KUPÇALI"`.
    3. `metro_pin_beat` when `location` or `district_normalized` matches `r'(?:m\.|metrosu?|metro)\s*([A-ZƏĞŞÇİÖÜa-zəğşçıöü0-9\s-]{2,24})'` → trimmed station name.
* **Cache Eviction:** Stored under `data/output/pack_cache/<sha256(pack_id + canonical_props_json)>/`, pruned by LRU at `5 GB` max disk usage and `7d` TTL (primarily serving re-renders and canary runs).
* **Active Pack State, Quarantine & 3-Step Fallback Chain:** Stored in `agency_settings.niche_rules_json.visual_pack_state`:
  * `{ active_pack_id, previous_pack_id, last_known_good_pack_id, promoted_at, consecutive_clean_renders, consecutive_fallbacks, quarantined_packs: { [pack_id]: expires_iso } }`.
  * **Fallback pack resolution:** `local_worker.py` resolves `fallback_pack_id` as `previous_pack_id` (if non-null and not quarantined) else `last_known_good_pack_id` (if non-null and not quarantined) else `None`, and passes both `active_pack_id` and `fallback_pack_id` into `run_pipeline.py` → `ffmpeg_compositor.py`.
  * **Fallback order (consistent everywhere):** `active_pack_id` → `fallback_pack_id` → `glass_badge.py`. Every hop logs an error and appends `{from_pack, to_pack, reason}` to `self.last_pack_fallback_events`.
  * **Exact state transitions (atomic via `rpc/patch_niche_rules_key`):**
    * On clean render (`last_pack_used_fallback == False`): set `consecutive_fallbacks = 0`, increment `consecutive_clean_renders += 1`; if `consecutive_clean_renders >= 5`, advance `last_known_good_pack_id = active_pack_id`.
    * On fallback (`last_pack_used_fallback == True`): emit `RENDER_PACK_FALLBACK` in `listing_events`, set `consecutive_clean_renders = 0`, increment `consecutive_fallbacks += 1`; if `consecutive_fallbacks >= 2`, add `active_pack_id` to `quarantined_packs` (`now + 14d` ISO), revert `active_pack_id = last_known_good_pack_id`, and reset `consecutive_fallbacks = 0`.

### 2. Best-of-N Veo Clip Selection & Vision QA (`src/media/elevenlabs_video.py`)

* **Budget & Concurrency (Fits Inside 600s Worker Cap):**
  * `CREDIT_COST_VIDEO_4S = 4000`, `DEFAULT_DAILY_ACCOUNT_BUDGET = 16000` (env: `ELEVENLABS_AI_DAILY_BUDGET`), `DEFAULT_MIN_ACCOUNT_SPEND = 8000`.
  * Remove/repurpose the ignored `max_clips` parameter in `generate_ai_intro_clips()`.
  * Slide 0 (hero): generate `N = 2` candidates concurrently via `ThreadPoolExecutor(max_workers=2)` (`8,000` credits).
  * Slide 1: generate `N = 1` candidate (`4,000` credits); allow max 1 retry (`4,000` credits) only if Stage A/B fails and `spent + 4000 <= budget`.
  * **Strict deadline & non-blocking exit:** Compute `remaining = max(0.0, veo_deadline - time.monotonic())` using `veo_total_budget_secs = 240s` and pass clamped timeouts (`<= 90s`) into submit/poll/download. Call `executor.shutdown(wait=False, cancel_futures=True)` when the deadline expires so `local_worker.py`'s `DEFAULT_RENDER_MAX_RUNTIME_SECONDS = 600.0` always reserves >= 360s for TTS, overlays, FFmpeg muxing, and upload.
  * **Credit accounting:** Increment `spent += CREDIT_COST_VIDEO_4S` for **every** Veo generation that completes/downloads (regardless of Stage A/B pass/fail) so retries strictly respect `ELEVENLABS_AI_DAILY_BUDGET = 16000`.
* **Stage A — Deterministic FFmpeg Checks (No `ffprobe` Dependency):**
  * Reuse `get_ffmpeg_executable()` from [src/media/ffmpeg_compositor.py](../../src/media/ffmpeg_compositor.py).
  * Parse duration from `ffmpeg -i <clip>` stderr regex `Duration:\s*(\d+):(\d+):(\d+\.\d+)` (matching `VideoCompositor._probe_audio_duration()`), requiring `3.5 <= d <= 4.5`. Do **not** rely on `ffprobe` (often absent in `imageio-ffmpeg` on Windows).
  * Mean luma: `ffmpeg -i <clip> -vf signalstats,metadata=print -f null -` parsing mean `lavfi.signalstats.YAVG > 12`.
  * Freeze check: extract two raw grayscale frames at `0.5s` and `3.5s` (`ffmpeg -ss <t> -i <clip> -frames:v 1 -f rawvideo -pix_fmt gray -`) requiring `mean(|f2 - f1|) >= 1.0`.
* **Stage B — Multimodal Vision QA (Reusing [src/ai/vision_analyzer.py](../../src/ai/vision_analyzer.py)):**
  * Extract a 4-frame horizontal JPEG strip (`0.2s`, `1.2s`, `2.5s`, `3.7s`).
  * Call new helper `evaluate_veo_clip_strip(strip_path, prompt, *, api_key=None, timeout=25.0)` using `DEFAULT_VISION_MODEL = os.getenv("GEMINI_VISION_MODEL", "gemini-3.8-flash")` (1 retry on malformed JSON).
  * Required JSON schema: `{"sub_scores": {"warping": 0-10, "hallucination": 0-10, "garbled_text": 0-10, "lighting": 0-10, "stability": 0-10}, "overall_score": 0-10, "severe_artifacts": ["..."], "reason": "..."}`.
  * Aggregation & pass rule: `overall_score = round(min(sub_scores) * 0.4 + mean(sub_scores) * 0.6, 1)`; pass iff `overall_score >= 7.0` and `severe_artifacts == []`.
  * **Outage Policy:** On persistent Vision QA API outage/timeout, accept candidate **only** if Stage A passed and explicitly record `veo_qa.status = "QA_UNAVAILABLE"` (never silent pass). If malformed JSON persists after 1 retry, treat candidate as failed.
* **Selection & Metadata:** Pick highest-scoring passing clip per slot; fall back to Ken Burns pan/zoom if all candidates fail. Store `veo_qa` as a **sibling key** alongside `ai_video_usage` in `render_versions.ab_metadata` with schema: `{"status": "PASS"|"FALLBACK"|"QA_UNAVAILABLE", "candidates": [{"slot": int, "candidate_index": int, "selected": bool, "status": "PASS"|"FAIL"|"QA_UNAVAILABLE", "stage_a": {"duration_sec": float, "yavg": float, "frame_diff": float, "passed": bool}, "sub_scores": dict|None, "overall_score": float|None, "severe_artifacts": list[str], "reason": str}]}`.

### 3. Hardened Background Evolution (`src/worker/adaptive_optimizer.py`)

* **Global Cross-Niche A/B Pool (`state["GLOBAL"]`):**
  * Keep legacy per-niche keys readable for migration, and write the single active pooled test under `state["GLOBAL"]` (1 active test across all 3 niches at a time).
  * Preserve `MIN_CHAMPION_SAMPLES = 5`, `MIN_CHALLENGER_SAMPLES = 3`, `PROMOTE_LIFT_PCT = 15.0`, `REJECT_DROP_PCT = -10.0`.
  * **Global Pool Seeding & Scoring:** Seed missing `state["GLOBAL"]` from `prev_state.get("GENERAL") or {}` (default `PRICE_FIRST` / `SHORT_25_30`, `render_count = 0`, union of unexpired legacy `cooldowns`). Skip rows where `compute_creative_lift()` returns `None`; compute `champ_score = median(champ_lifts)`, `chall_score = median(chall_lifts)`, `delta_pct = round(((chall_score - champ_score) / champ_score) * 100.0, 1)`.
  * **Metric Fairness (TikTok `NULL` Safety):** Reuse existing `compute_creative_lift()` (within-`(content_type, channel_niche, channel)` normalized lift, `MIN_VIEWS_FOR_RATE = 50`, `LIFT_FLOOR = 0.2`, `LIFT_CAP = 3.0`), which gracefully omits `NULL` optional fields (`avg_watch_sec`, `saves_count`) on TikTok Display API v2 rows instead of biasing toward Instagram or niche mix.
* **`creative_playbook` Floor (Both `proven_rules` and `anti_patterns`):**
  * Keep the `>= 15` matured video refresh cadence.
  * Require `sample_count >= 5` across `>= 2` distinct `channel_niche` values (`len(ent["niches"]) >= 2`), using **median lift** (`>= 1.2` for `proven_rules`, `<= 0.75` for `anti_patterns`) instead of mean lift.
* **`replication_queue` Lifecycle:**
  * Raise TTL from `timedelta(days=3)` to `timedelta(days=14)`.
  * Preserve existing caps (`max 3` pending/in-progress per target niche, `rep_queue[-30:]` history cap).
  * Group `EXPLORE` rows with `lift >= 1.5` by `opener_type`; enqueue only when distinct `render_version_id` count `>= 2` and `f"opener:{opener_type}"` not in `replicated_source_ids` (use highest-lift `rv_id` as `source_render_id` and its `niche` as `source_niche`).

### 4. Automated Contact Sheets & Weekly AI Video Editor (`scripts/weekly_video_editor.py`)

* **Post-Render Contact Sheet (`build_cinematic_video` Contract):**
  * Keep `build_cinematic_video(...) -> Path` returning `output_video_path` (backward compatible with `run_pipeline.py`).
  * Save contact sheet outside `temp_dir` at `output_video_path.with_suffix(".contact.jpg")` so `finally` cleanup does not delete it before upload.
  * Expose side-channel attributes mirroring `self.last_ai_video_usage`: `self.last_contact_sheet_path: Optional[Path]`, `self.last_visual_pack_id: Optional[str]`, `self.last_veo_qa: Optional[Dict[str, Any]]`, `self.last_pack_fallback_events: List[Dict[str, str]]`, `self.last_pack_used_fallback: bool`.
  * Timestamp resolution: `0.5s`, `2.0s`, `0.5 * duration`, `insert_start + 1.0s` (or `0.75 * duration` when no editorial beat exists), `max(0.5, duration - 1.2)`.
  * Upload contact sheet using [run_pipeline.py](../../run_pipeline.py)'s existing **R2-first dual-path** pattern (`contact_sheets/{agency_uuid}/{listing_uuid}/v{resolved_version_num}.jpg`, `content_type="image/jpeg"` via `self.supabase_repo.r2_storage`, Supabase Storage `baku-estate-media` fallback), persist `contact_sheet_object_path` alongside `contact_sheet_url`, and delete local `.contact.jpg` after successful upload.
* **Weekly Review Bundle (`scripts/weekly_video_editor.py --agency-id <uuid>`):**
  * Collects past 7 days of matured `LISTING` publications (top 5 vs. bottom 5 by `compute_creative_lift()`), contact sheet URLs, and `veo_qa` pass rates.
  * Calls `src/ai/vision_analyzer.py` to generate `data/output/weekly_editor/YYYY-MM-DD.{md,json}` with at most 1–2 discrete structural proposals.
* **Canary Check (`--canary <pack_id>`):**
  * Renders 3 fixed fixture listings under `tests/fixtures/canary_listings/` (`long_az_title.json`, `land_no_rooms.json`, `bright_interior.json`) side-by-side against `active_pack_id` into `data/output/weekly_editor/canary_<pack_id>.jpg`.
  * Checks Playwright DOM overflow (`scrollWidth > clientWidth || scrollHeight > clientHeight`), safe-zone bounding box containment, and required Azerbaijani glyph rendering; exits non-zero on any failure.
* **Atomic Promotion & Rollback (`--promote <pack_id>` / `--rollback` / `--mark-good`):**
  * Updates `agency_settings.niche_rules_json.visual_pack_state` atomically via `rpc/patch_niche_rules_key` (with `upsert_agency_settings` fallback), matching `local_worker.py`.

---

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation | Owner |
| :--- | :---: | :---: | :--- | :--- |
| Playwright/Chromium hang or OOM on Windows | High | Medium | Hard per-overlay timeout (`30s`), single browser reuse per render, `active → previous/last_known_good → glass_badge` fallback with `RENDER_PACK_FALLBACK` alert | Worker / Renderer |
| Veo Best-of-N polling exceeds `600s` worker cap | High | Medium | `ThreadPoolExecutor(max_workers=2)`, `90s` poll timeout, hard `240s` total Veo budget | `elevenlabs_video.py` |
| Untrusted `bina.az` prop XSS / local file read in Chromium | High | Low | Strict `pack_id` regex + resolved path check, `page.route()` abort outside pack dir, strict CSP, `textContent`-only escaping | `visual_pack_renderer.py` |
| `niche_rules_json` lost update race (`--promote` vs worker) | Medium | Medium | Reuse atomic `rpc/patch_niche_rules_key` for all state updates | `weekly_video_editor.py` / `local_worker.py` |
| `pack_cache` RGBA PNG sequences fill local disk | Medium | High | 7-day TTL + 5 GB LRU eviction run after each render | `visual_pack_renderer.py` |
| Double-promotion overwrites working `previous_pack_id` | Medium | Medium | Separate `last_known_good_pack_id` (advances only after `>= 5` clean renders or `--mark-good`) | `weekly_video_editor.py` |
| TikTok `NULL` metrics bias global A/B tests | High | High | Reuse `compute_creative_lift()` within `(content_type, channel_niche, channel)`, omitting `NULL` optional fields | `adaptive_optimizer.py` |
| Azerbaijani glyph clipping / missing font | Medium | Medium | Locally bundled fonts + mandatory DOM overflow & glyph fixture check in `--canary` | `visual_pack_renderer.py` |

---

## Alternatives Considered

### Alternative A: Keep Static PIL/PNG Overlays (`glass_badge.py`) + Hardened Text-Only Optimizer

* **Pros:** Minimal build effort; fast deterministic FFmpeg renders; zero Playwright dependency on listing jobs.
* **Cons:** Hits a hard visual ceiling. Static rounded rectangles with a single 0.35s fade-out cannot close the `6.3s` vs. `18.1s` watch-time gap or introduce modern 2-second editorial data beats.
* **Reason for Rejection:** Rejected by author: visual quality remains flat and dated, and evolution stays limited to `hook_type` / `duration_bucket` text tweaks.

### Alternative B: Full Remotion Rewrite for Normal Listing Videos

* **Pros:** Unified React component versioning and expressive timeline animations.
* **Cons:** Heavy Node/Chromium latency per listing, double-encoding overhead against FFmpeg, and unnecessary migration risk for audio ducking/SFX/path handling that `ffmpeg_compositor.py` already executes reliably.
* **Reason for Rejection:** Reuses `ffmpeg_compositor.py` as final muxer instead; only small dynamic overlays and 2s editorial beats are rendered via Playwright HTML→alpha.

### Alternative C: Freeform Per-Listing LLM-Authored Layout & Motion Code

* **Pros:** Highest theoretical creative variety per video.
* **Cons:** Non-deterministic failures in production (clipped text, broken Azerbaijani glyphs, Playwright timeouts), slow per-listing iteration, and unmeasurable A/B attribution because every video changes multiple variables simultaneously.
* **Reason for Rejection:** Separating daily deterministic assembly (`active_pack_id`) from weekly human-gated pack proposals achieves structural evolution without breaking daily publishing.

### Alternative D: Total Code Freeze & Cutting Veo 8,000-Credit Spend

* **Pros:** Zero upfront engineering time; eliminates Veo credit spend immediately.
* **Cons:** Leaves known defects unresolved (`glass_badge.py` static cards, `creative_playbook` `sample_count: 2` noise, expired 3-day `replication_queue` tasks, unvetted Veo clips). Fails to use abundant AI tokens and Veo credits available to the founder.
* **Reason for Rejection:** Rejected by author: abundant token/credit budget is available, and the goal is a stable, genuinely evolving background system with one calm weekly review rather than discarding automation.

---

## Non-Functional Requirements

* **Security & Schema Safety:** Strict `pack_id` regex + resolved path containment, zero external network fetches, strict CSP, HTML-escaped `textContent`-only prop binding, and validated `manifest.json` schemas.
* **Azerbaijani Typography Integrity:** Every Visual Pack must pass a fixture test rendering `ə, Ə, ğ, Ğ, ş, Ş, ç, Ç, ı, İ, ö, Ö, ü, Ü` with zero DOM overflow before promotion.
* **Performance & Caching:** Dynamic overlay intermediates are cached by `sha256(pack_id + canonical_props_json)` with 7-day TTL and 5 GB LRU cap.
* **Rollout & Rollback:** New packs deploy strictly behind `visual_pack_state.active_pack_id`. Reverting to `previous_pack_id` / `last_known_good_pack_id` uses atomic `rpc/patch_niche_rules_key` without disturbing in-flight renders.
* **No Silent Failures:** Canary mode exits non-zero; daily production fallback logs an explicit error and records a `RENDER_PACK_FALLBACK` event in `listing_events`.

---

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `templates/packs/overlay_v2/manifest.json` & HTML/CSS/SVG templates (Create)

* **Type / Scope:** Visual Component Pack (assets + JSON schema)
* **Proposed Changes:** Define `pack_id: "overlay_v2"`, `schema_version: 1`, `1080×1920` 30 FPS canvas, `safe_zones`, bundled Azerbaijani-safe fonts, strict prop max lengths, and modular templates: `intro_card.html` (2.2s animated hero hook), `top_header.html` (slim persistent header), `cta_footer.html`, and 2s beats (`beats/price_m2_beat.html`, `beats/metro_pin_beat.html`, `beats/kupca_seal_beat.html`).

#### 2. `src/media/visual_pack_renderer.py` (Create)

* **Type / Scope:** Python Renderer Service
* **Proposed Changes:**
  * Validate `pack_id` (`^[a-z0-9][a-z0-9_-]{1,31}$`), resolved path containment, `manifest.json`, and props schema.
  * Render 30 FPS RGBA PNG sequences via Playwright with `page.route()` aborting external requests, strict CSP, and `textContent`-only prop injection.
  * Manage `data/output/pack_cache/` with 7-day TTL and 5 GB LRU eviction.
  * Export `render_pack_overlays(pack_id, props, output_dir, *, strict=False)`, `check_dom_overflow(...)`, and `generate_contact_sheet(mp4_path, out_jpg, duration_sec, insert_start_sec=None)`.

#### 3. [src/media/ffmpeg_compositor.py](../../src/media/ffmpeg_compositor.py) (Modify)

* **Type / Scope:** Python FFmpeg Compositor
* **Proposed Changes:**
  * Add `active_pack_id: Optional[str] = None, fallback_pack_id: Optional[str] = None` to `build_cinematic_video()`, keeping return type strictly `Path`.
  * Remove `max_clips=1` at the `generate_ai_intro_clips()` call site (`line 573`).
  * Implement 3-step fallback chain (`active_pack_id` → `fallback_pack_id` → `glass_badge.py`) with explicit logging and `self.last_pack_fallback_events` / `self.last_pack_used_fallback`.
  * Replace `creative_plan.visual_inserts` when `active_pack_id` succeeds using the deterministic 2s beat window (`< 2.2s` → 0, `< 4.4s` → 1, `>= 4.4s` → 2).
  * Write contact sheet to `output_video_path.with_suffix(".contact.jpg")` (outside `temp_dir`) and expose `self.last_contact_sheet_path`, `self.last_visual_pack_id`, `self.last_veo_qa` (mirroring `self.last_ai_video_usage`).

#### 3b. [src/ai/vision_analyzer.py](../../src/ai/vision_analyzer.py) (Modify)

* **Type / Scope:** Python Multimodal Vision Helper
* **Proposed Changes:**
  * Add `evaluate_veo_clip_strip(strip_path: Path, prompt: str, *, api_key: Optional[str] = None, timeout: float = 25.0) -> Dict[str, Any]` (returns `{"status": "PASS"|"FAIL"|"QA_UNAVAILABLE", "sub_scores": {...}, "overall_score": float, "severe_artifacts": list[str], "reason": str}`, 1 retry on malformed JSON, `QA_UNAVAILABLE` on network/HTTP/timeout outage).
  * Add `critique_weekly_contact_sheets(top_items: List[Dict[str, Any]], bottom_items: List[Dict[str, Any]], *, api_key: Optional[str] = None, timeout: float = 45.0) -> Dict[str, Any]` (returns structured JSON matching `WeeklyEditorProposal[]`, max 2 items).

#### 4. [src/media/elevenlabs_video.py](../../src/media/elevenlabs_video.py) (Modify)

* **Type / Scope:** Python Veo Clip Generator & QA Gate
* **Proposed Changes:**
  * Raise `DEFAULT_DAILY_ACCOUNT_BUDGET = 16000` (env: `ELEVENLABS_AI_DAILY_BUDGET`), retain `DEFAULT_MIN_ACCOUNT_SPEND = 8000`, remove ignored `max_clips` parameter.
  * Generate slide 0 Best-of-N (`N = 2`) concurrently via `ThreadPoolExecutor(max_workers=2)` with `90s` poll timeout and `240s` total Veo budget; slide 1 `N = 1` (max 1 retry if budget/time allows).
  * Stage A FFmpeg checks using `get_ffmpeg_executable()` (`ffmpeg -i` stderr duration `3.5s–4.5s`, `signalstats` `YAVG > 12`, grayscale frame-diff `>= 1.0`).
  * Stage B multimodal Vision QA reusing [src/ai/vision_analyzer.py](../../src/ai/vision_analyzer.py) on a 4-frame strip (`0.2s`, `1.2s`, `2.5s`, `3.7s`); JSON schema + `overall_score >= 7.0` + empty `severe_artifacts`; 1 retry on malformed JSON; API outage accepts only if Stage A passes and sets `veo_qa.status = "QA_UNAVAILABLE"`.
  * Nest `veo_qa` as a sibling key alongside `ai_video_usage`.

#### 5. [src/worker/adaptive_optimizer.py](../../src/worker/adaptive_optimizer.py) (Modify)

* **Type / Scope:** Python Background Evolution Engine
* **Proposed Changes:**
  * Write single globally pooled A/B test under `state["GLOBAL"]` (seed from `prev_state.get("GENERAL")`, legacy read fallback), reusing `compute_creative_lift()` (within-`(content_type, channel_niche, channel)` lift omitting TikTok `NULL` fields) while keeping `MIN_CHAMPION_SAMPLES = 5`, `MIN_CHALLENGER_SAMPLES = 3`, `PROMOTE_LIFT_PCT = 15.0`, `REJECT_DROP_PCT = -10.0`.
  * Apply `sample_count >= 5` + `>= 2` distinct `channel_niche` values + median lift (`>= 1.2` / `<= 0.75`) to both `proven_rules` and `anti_patterns`, keeping `>= 15` matured video refresh gate.
  * Raise `replication_queue` TTL to `timedelta(days=14)`, keep `max 3` per target niche / `[-30:]` history cap, and group `EXPLORE` rows with lift `>= 1.5` by `opener_type` (`>= 2` distinct `render_version_id`, dedup `opener:<opener_type>`).

#### 6. [run_pipeline.py](../../run_pipeline.py) (Modify)

* **Type / Scope:** Python Video Pipeline Orchestrator
* **Proposed Changes:**
  * Add `active_pack_id: Optional[str] = None, fallback_pack_id: Optional[str] = None` to `process_listing_video_and_dispatch()` and forward into `self.compositor.build_cinematic_video()`.
  * Upload `self.compositor.last_contact_sheet_path` using the existing R2-first dual-path upload (`contact_sheets/{agency_uuid}/{listing_uuid}/v{resolved_version_num}.jpg`, `content_type="image/jpeg"`, Supabase Storage fallback), delete local `.contact.jpg` afterward.
  * Persist `contact_sheet_url`, `contact_sheet_object_path`, `visual_pack_id`, `ai_video_usage`, and sibling `veo_qa` directly into `_ab_meta` (covers `RERENDER` too) and return them along with `pack_fallback_events` / `pack_used_fallback` in the result dict.

#### 7. [src/worker/local_worker.py](../../src/worker/local_worker.py) (Modify)

* **Type / Scope:** Python Worker Orchestrator
* **Proposed Changes:**
  * Read `visual_pack_state`, resolve `active_pack_id` and `fallback_pack_id` (skipping quarantined packs), and pass both in **all 3 handlers**: `_handle_render_initial`, `_handle_render_price_drop`, and `_handle_rerender`.
  * Copy `contact_sheet_url`, `contact_sheet_object_path`, `visual_pack_id`, `ai_video_usage`, and `veo_qa` from pipeline `res` into `ab_metadata` inside `_tag_render_ab_and_create_draft_publication()` so keys are never wiped.
  * Update `visual_pack_state` (`consecutive_clean_renders`, `consecutive_fallbacks`, `last_known_good_pack_id`, `quarantined_packs`) and emit `RENDER_PACK_FALLBACK` in `listing_events` using atomic `rpc/patch_niche_rules_key`.
  * Migrate `_resolve_adaptive_params()` writes of `adaptive_evolution` and `creative_playbook` from full-object `upsert_agency_settings(...)` to `rpc/patch_niche_rules_key` (keeping `upsert_agency_settings` only as RPC-unavailable fallback).

#### 8. `scripts/weekly_video_editor.py` & `tests/fixtures/canary_listings/` (Create)

* **Type / Scope:** Python CLI + Fixture Data
* **Proposed Changes:**
  * All sub-commands accept `--agency-id <uuid>` (defaulting to `os.getenv("DEFAULT_AGENCY_ID")`).
  * Default review mode: collect top 5 vs. bottom 5 matured `LISTING` publications (by `compute_creative_lift()`), contact sheet URLs, and `veo_qa` summaries; call `critique_weekly_contact_sheets()`; write `data/output/weekly_editor/YYYY-MM-DD.{md,json}` with max 1–2 structural proposals.
  * `--canary <pack_id>`: render `long_az_title.json`, `land_no_rooms.json`, and `bright_interior.json` (fields: `bina_id`, `title`, `location`, `price`, `currency`, `rooms`, `area`, `has_bill_of_sale`, `hook_text`; static local background image, skipping TTS/Veo) side-by-side against `active_pack_id` into `data/output/weekly_editor/canary_<pack_id>.jpg`; verify DOM overflow + AZ glyphs; exit non-zero on failure.
  * `--promote <pack_id>`, `--rollback`, `--mark-good`: atomically update `visual_pack_state` via `rpc/patch_niche_rules_key` (with `upsert_agency_settings` fallback).

#### 9. [web/lib/types.ts](../../web/lib/types.ts) (Modify)

* **Type / Scope:** TypeScript Shared Types
* **Proposed Changes:**
  * Add `VisualPackState` (`active_pack_id: string`, `previous_pack_id: string | null`, `last_known_good_pack_id: string | null`, `promoted_at: string | null`, `consecutive_clean_renders: number`, `consecutive_fallbacks: number`, `quarantined_packs: Record<string, string>`).
  * Add `VeoQaSummary` (`status: "PASS" | "FALLBACK" | "QA_UNAVAILABLE"`, `candidates: Array<{ slot: number; candidate_index: number; selected: boolean; status: string; stage_a: { duration_sec: number; yavg: number; frame_diff: number; passed: boolean }; sub_scores: Record<string, number> | null; overall_score: number | null; severe_artifacts: string[]; reason: string }>`) and `WeeklyEditorProposal` (`id: string`, `target_pack_id: string`, `change_type: "overlay_pack" | "editorial_beat"`, `summary_az: string`, `hypothesis: string`, `evidence_urls: string[]`).
  * Wire `visual_pack_state?: VisualPackState;` onto `AgencySettings["niche_rules_json"]` and document `contact_sheet_url`, `contact_sheet_object_path`, `visual_pack_id`, `ai_video_usage`, `veo_qa` on `RenderVersion["ab_metadata"]`.

#### 10. Test Suite Updates (Create / Modify)

* `tests/test_visual_pack_renderer.py` (**Create**): test `pack_id` regex/path traversal, CSP/escaping, AZ glyph fixture, 5 GB/7d LRU cache eviction, and strict canary failure.
* `tests/test_veo_vision_qa.py` (**Create**): test `ffmpeg -i` stderr duration parsing, frozen/black clip rejection, Vision QA JSON parsing/retry, `QA_UNAVAILABLE` outage flag, Best-of-N selection, and Ken Burns fallback.
* [tests/test_elevenlabs_video.py](../../tests/test_elevenlabs_video.py) (**Modify**): update assertions for `DEFAULT_DAILY_ACCOUNT_BUDGET = 16000`, Best-of-N slide 0, and QA fallback replacing blind `fallback_min_spend=True`.
* [tests/test_adaptive_optimizer.py](../../tests/test_adaptive_optimizer.py) (**Modify**): test `state["GLOBAL"]` pooling, TikTok `NULL`-safe `compute_creative_lift()`, `sample_count >= 5` + `>= 2` niches median-lift floor on both `proven_rules` & `anti_patterns`, and `14d` TTL / `>= 2` confirming videos on `replication_queue`.

---

## Verification Plan

* **Python Syntax & Compilation:** `python -m py_compile` on all created/modified files under `src/`, `scripts/`, and `run_pipeline.py`.
* **Unit Tests:** `pytest tests/test_visual_pack_renderer.py tests/test_veo_vision_qa.py tests/test_elevenlabs_video.py tests/test_adaptive_optimizer.py` (`Exit code: 0`).
* **Canary Smoke Render:** `python scripts/weekly_video_editor.py --canary overlay_v2` against all 3 fixture listings verifying zero DOM overflow, valid Azerbaijani glyphs, RGBA alpha integrity, and side-by-side preview output.
* **Web Typecheck:** `npx tsc --noEmit` inside `web/` after updating [web/lib/types.ts](../../web/lib/types.ts).
* **Live Single-Listing Dry-Run:** Render 1 real `bina.az` listing locally with `overlay_v2` + Best-of-N Veo QA and inspect `.contact.jpg` visually before running `--promote overlay_v2`.

---

*Drafted with EGM*
