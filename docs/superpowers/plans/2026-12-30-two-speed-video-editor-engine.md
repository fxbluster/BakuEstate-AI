# Two-Speed Listing Video Editor & Visual Evolution Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade BakuEstate-AI's listing video pipeline to a Two-Speed Hybrid: deterministic daily assembly using versioned Playwright HTML→RGBA PNG Visual Packs (`overlay_v2`) + 2s editorial beats + Best-of-N Veo Vision QA, paired with hardened background evolution (`adaptive_optimizer.py`) and a read-only Weekly AI Video Editor CLI (`scripts/weekly_video_editor.py`).

**Architecture:** Keep `src/media/ffmpeg_compositor.py` as the final H.264/AAC muxer (returning `Path` with side-channel metadata attributes). Layer `src/media/visual_pack_renderer.py` (Playwright 30 FPS RGBA PNG sequences + LRU cache + 5-frame contact sheets) and `src/ai/vision_analyzer.py` (new Veo strip QA & weekly critique helpers) beneath `run_pipeline.py` and `src/worker/local_worker.py`, using `rpc/patch_niche_rules_key` for atomic `visual_pack_state` and optimizer updates.

**Tech Stack:** Python 3.13, FFmpeg (`get_ffmpeg_executable()` / `imageio-ffmpeg`, no `ffprobe`), Playwright (Chromium), Pillow, Gemini REST (`gemini-3.8-flash`), Supabase REST/RPC, Cloudflare R2, TypeScript 5 (`web/lib/types.ts`), pytest.

**Spec:** [`docs/designs/two_speed_video_editor_engine.md`](../../designs/two_speed_video_editor_engine.md)

## Global Constraints

- Do NOT rewrite listing rendering into Remotion or replace FFmpeg as the final muxer/encoder.
- Do NOT rely on `ffprobe` for Stage A video checks (`imageio-ffmpeg` on Windows often omits `ffprobe`); parse `ffmpeg -i` stderr via `get_ffmpeg_executable()`.
- `pack_id` must match `^[a-z0-9][a-z0-9_-]{1,31}$` and resolve strictly inside `templates/packs/`.
- Playwright overlays must abort all external network requests via `page.route()`, enforce CSP `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'`, and inject scraped `bina.az` props strictly via `textContent` (no `innerHTML` or raw interpolation).
- All bundled fonts must render Azerbaijani glyphs: `ə, Ə, ğ, Ğ, ş, Ş, ç, Ç, ı, İ, ö, Ö, ü, Ü`.
- Every `niche_rules_json` state update (`visual_pack_state`, `adaptive_evolution`, `creative_playbook`) must use atomic `rpc/patch_niche_rules_key` (keeping `upsert_agency_settings` only as RPC-unavailable fallback).
- Intermediate overlay format is **30 FPS RGBA PNG sequences** cached under `data/output/pack_cache/` with **7-day TTL** and **5 GB LRU eviction cap**.
- Veo budget cap: `DEFAULT_DAILY_ACCOUNT_BUDGET = 16000` (env: `ELEVENLABS_AI_DAILY_BUDGET`), `DEFAULT_MIN_ACCOUNT_SPEND = 8000`, `CREDIT_COST_VIDEO_4S = 4000`, `veo_total_budget_secs = 240s`.
- Every `weekly_video_editor.py` artifact writes to `data/output/weekly_editor/YYYY-MM-DD.{md,json}` (outside git history).
- No destructive git commands (`git push`, branch deletes) without explicit user confirmation.

## Review Focus

1. **Path traversal / XSS in scraped props:** `pack_id = "../etc"` or `title = "<script>alert(1)</script>"` must raise `ValueError` or render strictly as literal escaped text with zero external requests.
2. **Non-blocking Veo timeout & credit accounting:** A hanging Veo poll must exit within `veo_total_budget_secs = 240s` (`executor.shutdown(wait=False, cancel_futures=True)`), and QA-rejected completed clips must still increment `spent += CREDIT_COST_VIDEO_4S`.
3. **Contact sheet survives `temp_dir` cleanup & `RERENDER` preserves `ab_metadata`:** `.contact.jpg` is written outside `temp_dir` (`output_video_path.with_suffix(".contact.jpg")`), and `contact_sheet_url`, `visual_pack_id`, `ai_video_usage`, `veo_qa` persist on both `_handle_render_initial` and `_handle_rerender`.
4. **TikTok `NULL` metric bias in global A/B pool:** Rows with `saves_count=None` and `avg_watch_sec=None` must still score fairly through `compute_creative_lift()` within `(content_type, channel_niche, channel)`.
5. **Double-promotion / quarantine loop safety:** Two consecutive fallbacks auto-quarantine `active_pack_id` for 14d and revert to `last_known_good_pack_id` without overwriting it; `last_known_good_pack_id` only advances after `consecutive_clean_renders >= 5`.

---

### Task 1: Visual Component Pack (`overlay_v2`) & Playwright Renderer

**Files:**
- Create: `templates/packs/overlay_v2/manifest.json`
- Create: `templates/packs/overlay_v2/intro_card.html`
- Create: `templates/packs/overlay_v2/top_header.html`
- Create: `templates/packs/overlay_v2/cta_footer.html`
- Create: `templates/packs/overlay_v2/beats/price_m2_beat.html`
- Create: `templates/packs/overlay_v2/beats/metro_pin_beat.html`
- Create: `templates/packs/overlay_v2/beats/kupca_seal_beat.html`
- Create: `src/media/visual_pack_renderer.py`
- Test: `tests/test_visual_pack_renderer.py`

**Interfaces:**
- Consumes: `get_ffmpeg_executable()` from `src/media/ffmpeg_compositor.py` (for contact-sheet frame extraction)
- Produces:
  - `validate_pack_id(pack_id: str) -> Path`
  - `load_pack_manifest(pack_id: str) -> dict`
  - `validate_and_clamp_props(manifest: dict, props: dict) -> dict`
  - `evict_pack_cache(cache_root: Path, *, max_bytes: int = 5 * 1024**3, ttl_days: int = 7) -> int`
  - `check_dom_overflow(page, safe_zone: dict) -> tuple[bool, str]`
  - `render_pack_overlays(pack_id: str, props: dict, output_dir: Path, *, beats: list[dict] | None = None, strict: bool = False) -> dict`
  - `generate_contact_sheet(mp4_path: Path, out_jpg: Path, duration_sec: float, *, insert_start_sec: float | None = None) -> Path`

- [ ] **Step 1: Write failing unit tests in `tests/test_visual_pack_renderer.py`**
  - `test_validate_pack_id_rejects_traversal`: asserts `../etc`, `overlay v2`, `UPPER`, and empty string raise `ValueError`; `overlay_v2` resolves inside `templates/packs/`.
  - `test_validate_and_clamp_props_enforces_limits_and_escapes`: verifies `title <= 64`, `district <= 32`, `price <= 24`, `specs <= 48`, `hook_text <= 60`, `cta_line <= 48`, and preserves `<script>` as plain text (never executed).
  - `test_manifest_schema_has_required_safe_zones_and_az_glyphs`: checks `1080×1920`, `fps=30`, all 4 `safe_zones`, and font presence.
  - `test_evict_pack_cache_removes_expired_and_oversized`: creates temp cache dirs with old mtime (>7d) and total size > `max_bytes`, asserts LRU eviction frees space.
  - `test_generate_contact_sheet_timestamps_without_insert`: mocks FFmpeg subprocess calls and verifies 5 timestamps (`0.5`, `2.0`, `0.5 * dur`, `0.75 * dur` when `insert_start_sec=None`, `max(0.5, dur - 1.2)`).

- [ ] **Step 2: Run tests to verify failure**
  - Run: `pytest tests/test_visual_pack_renderer.py -v`
  - Expected: FAIL (`ModuleNotFoundError: No module named 'src.media.visual_pack_renderer'`).

- [ ] **Step 3: Create `templates/packs/overlay_v2/` manifest + HTML/CSS/SVG templates**
  - Copy/bundle AZ-safe `.ttf` font locally under `templates/packs/overlay_v2/fonts/` (no external CDN URLs).
  - Implement CSP meta tag (`default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'`) and `window.__applyProps(props)` using strictly `element.textContent`.
  - Match safe zones from spec: `intro_card` (`80,240,920,260`), `top_header` (`36,54,840,84`), `cta_footer` (`80,1520,920,140`), `editorial_beat` (`80,360,920,260`).

- [ ] **Step 4: Implement `src/media/visual_pack_renderer.py`**
  - Validate `pack_id` regex + resolved path containment.
  - Use Playwright Chromium with `page.route()` aborting any request outside the local pack dir, `timeout=30000` per overlay, single browser instance reused per `render_pack_overlays()` call.
  - Render 30 FPS RGBA PNG sequences (`intro_card`: 66 frames / `2.2s`; each editorial beat: 60 frames / `2.0s`; `top_header` & `cta_footer`: single PNG) cached by `sha256(pack_id + canonical_props_json)` under `data/output/pack_cache/`, calling `evict_pack_cache()` afterward.
  - Implement `generate_contact_sheet()` extracting 5 JPEG frames and stitching horizontally with Pillow into `out_jpg`.

- [ ] **Step 5: Run tests & syntax check**
  - Run: `python -m py_compile src/media/visual_pack_renderer.py && pytest tests/test_visual_pack_renderer.py -v`
  - Expected: PASS (`Exit code: 0`).

- [ ] **Step 6: Commit**
  - `git add templates/packs/overlay_v2 src/media/visual_pack_renderer.py tests/test_visual_pack_renderer.py`
  - `git commit -m "feat(video): add overlay_v2 visual pack and sandboxed Playwright PNG-seq renderer"`

---

### Task 2: Multimodal Vision Helpers & Best-of-N Veo QA Gate

**Files:**
- Modify: `src/ai/vision_analyzer.py`
- Modify: `src/media/elevenlabs_video.py`
- Create: `tests/test_veo_vision_qa.py`
- Modify: `tests/test_elevenlabs_video.py`

**Interfaces:**
- Consumes: `get_ffmpeg_executable()` from `src/media/ffmpeg_compositor.py`, `GEMINI_API_BASE_URL` / `DEFAULT_VISION_MODEL` from `src/ai/vision_analyzer.py`
- Produces:
  - `evaluate_veo_clip_strip(strip_path: Path, prompt: str, *, api_key: str | None = None, timeout: float = 25.0) -> dict`
  - `critique_weekly_contact_sheets(top_items: list[dict], bottom_items: list[dict], *, api_key: str | None = None, timeout: float = 45.0) -> dict`
  - `run_stage_a_ffmpeg_check(clip_path: Path) -> dict` (returns `{"duration_sec": float, "yavg": float, "frame_diff": float, "passed": bool}`)
  - `extract_four_frame_strip(clip_path: Path, out_jpg: Path) -> Path`
  - Updated `generate_ai_intro_clips(...)` (no `max_clips` arg; populates `usage_out["veo_qa"]`)

- [ ] **Step 1: Write failing tests in `tests/test_veo_vision_qa.py` and update `tests/test_elevenlabs_video.py`**
  - `test_stage_a_rejects_short_black_and_frozen_clips`: mocks `ffmpeg -i` stderr duration (`2.1s` fail, `4.0s` pass), `signalstats` `YAVG` (`8.0` fail, `95.0` pass), and grayscale frame-diff (`0.2` fail, `14.5` pass).
  - `test_evaluate_veo_clip_strip_scoring_and_outage`: verifies `overall_score = round(min(sub) * 0.4 + mean(sub) * 0.6, 1)`, rejects `< 7.0` or non-empty `severe_artifacts`, retries malformed JSON once, returns `QA_UNAVAILABLE` on HTTP/timeout outage.
  - `test_best_of_n_picks_highest_passing_and_counts_rejected_credits`: confirms `N=2` on slide 0, rejected candidate still adds `4000` to `credits_spent`, and `spent` never exceeds `16000`.
  - `test_best_of_n_ken_burns_fallback_when_all_fail`: asserts slot is omitted from returned `clips` dict and `veo_qa["status"] == "FALLBACK"`.
  - `test_deadline_shutdown_does_not_block`: asserts `veo_total_budget_secs` stops waiting cleanly via `shutdown(wait=False, cancel_futures=True)`.
  - Update `tests/test_elevenlabs_video.py` expectations for `DEFAULT_DAILY_ACCOUNT_BUDGET == 16000`, `N=2` slide 0 + `N=1` slide 1, and `usage["veo_qa"]`.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `pytest tests/test_veo_vision_qa.py tests/test_elevenlabs_video.py -v`
  - Expected: FAIL (missing helpers / old budget assertions).

- [ ] **Step 3: Add `evaluate_veo_clip_strip()` and `critique_weekly_contact_sheets()` to `src/ai/vision_analyzer.py`**
  - Reuse existing Gemini REST client, base64 encoding, and `DEFAULT_VISION_MODEL` (`gemini-3.8-flash`).
  - `evaluate_veo_clip_strip`: return `{"status": "PASS"|"FAIL"|"QA_UNAVAILABLE", "sub_scores": {...}, "overall_score": float|None, "severe_artifacts": list[str], "reason": str}`, 1 retry on malformed JSON, `QA_UNAVAILABLE` on network/HTTP/timeout error.
  - `critique_weekly_contact_sheets`: return `{"proposals": [...]}` (max 2 items matching `WeeklyEditorProposal`).

- [ ] **Step 4: Upgrade `src/media/elevenlabs_video.py`**
  - Raise `DEFAULT_DAILY_ACCOUNT_BUDGET = 16000` (env: `ELEVENLABS_AI_DAILY_BUDGET`), keep `DEFAULT_MIN_ACCOUNT_SPEND = 8000`, remove ignored `max_clips` parameter.
  - Implement `run_stage_a_ffmpeg_check()` using `ffmpeg -i` stderr regex `Duration:\s*(\d+):(\d+):(\d+\.\d+)`, `signalstats` `YAVG > 12`, and two raw grayscale frames at `0.5s` and `3.5s` (`mean(|f2 - f1|) >= 1.0`).
  - Run slide 0 `N=2` concurrently via `ThreadPoolExecutor(max_workers=2)` with `veo_total_budget_secs = 240s`, per-candidate clamped timeouts `<= 90s`, and explicit `executor.shutdown(wait=False, cancel_futures=True)`.
  - Run slide 1 `N=1` (max 1 retry if `spent + 4000 <= budget` and time remains).
  - Always increment `spent += CREDIT_COST_VIDEO_4S` on every completed/downloaded clip regardless of QA outcome.
  - On `QA_UNAVAILABLE`, accept candidate only if Stage A passed; persist full `usage_out["veo_qa"]`.

- [ ] **Step 5: Run tests & syntax check**
  - Run: `python -m py_compile src/ai/vision_analyzer.py src/media/elevenlabs_video.py && pytest tests/test_veo_vision_qa.py tests/test_elevenlabs_video.py -v`
  - Expected: PASS (`Exit code: 0`).

- [ ] **Step 6: Commit**
  - `git add src/ai/vision_analyzer.py src/media/elevenlabs_video.py tests/test_veo_vision_qa.py tests/test_elevenlabs_video.py`
  - `git commit -m "feat(veo): add Best-of-N selection with FFmpeg Stage A and Gemini Vision QA"`

---

### Task 3: Compositor Integration (`ffmpeg_compositor.py`)

**Files:**
- Modify: `src/media/ffmpeg_compositor.py`
- Modify: `tests/test_visual_pack_renderer.py` (add beat scheduling & fallback chain tests)

**Interfaces:**
- Consumes: `render_pack_overlays`, `generate_contact_sheet` (Task 1), updated `generate_ai_intro_clips` (Task 2)
- Produces:
  - `select_editorial_beats(listing: dict, w_start: float, w_end: float) -> list[dict]`
  - `build_cinematic_video(..., active_pack_id: str | None = None, fallback_pack_id: str | None = None) -> Path`
  - Side-channel attrs on `VideoCompositor`: `self.last_contact_sheet_path`, `self.last_visual_pack_id`, `self.last_veo_qa`, `self.last_pack_fallback_events`, `self.last_pack_used_fallback`

- [ ] **Step 1: Write failing tests for beat scheduling & 3-step fallback in `tests/test_visual_pack_renderer.py`**
  - `test_select_editorial_beats_window_rules`: `< 2.2s` → 0 beats; `3.0s` → 1 beat at `w_start + 0.2`; `6.0s` → 2 beats at `w_start + 0.2` and `min(w_end - 2.0, w_start + 2.6)`.
  - `test_select_editorial_beats_prop_formatting`: checks `AZN/m²`, `"KUPÇALI"`, and metro regex (`"Nərimanov m."` → `"Nərimanov"`).
  - `test_compositor_three_step_fallback`: mocks `render_pack_overlays` failing on `active_pack_id` then succeeding on `fallback_pack_id`, asserting `last_pack_used_fallback is True` and `last_pack_fallback_events[0]["to_pack"] == fallback_pack_id`.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `pytest tests/test_visual_pack_renderer.py -k "beats or fallback" -v`
  - Expected: FAIL (`select_editorial_beats` not defined).

- [ ] **Step 3: Implement integration in `src/media/ffmpeg_compositor.py`**
  - Remove `max_clips=1` at the `generate_ai_intro_clips()` call site (`line 573`) and capture `self.last_veo_qa = usage_out.get("veo_qa")`.
  - Add `active_pack_id: Optional[str] = None, fallback_pack_id: Optional[str] = None` to `build_cinematic_video()`, keeping return type `Path`.
  - Implement `select_editorial_beats()` replacing `creative_plan.visual_inserts` when a visual pack succeeds.
  - Execute 3-step fallback chain (`active_pack_id` → `fallback_pack_id` → `glass_badge.py`) logging every hop and recording `self.last_pack_fallback_events` + `self.last_pack_used_fallback`.
  - Generate 5-frame contact sheet **outside `temp_dir`** at `output_video_path.with_suffix(".contact.jpg")` and store `self.last_contact_sheet_path` and `self.last_visual_pack_id`.

- [ ] **Step 4: Run tests & syntax check**
  - Run: `python -m py_compile src/media/ffmpeg_compositor.py && pytest tests/test_visual_pack_renderer.py -v`
  - Expected: PASS (`Exit code: 0`).

- [ ] **Step 5: Commit**
  - `git add src/media/ffmpeg_compositor.py tests/test_visual_pack_renderer.py`
  - `git commit -m "feat(compositor): integrate visual packs, editorial beats, contact sheet, and 3-step fallback"`

---

### Task 4: Hardened Background Evolution (`adaptive_optimizer.py`)

**Files:**
- Modify: `src/worker/adaptive_optimizer.py`
- Modify: `tests/test_adaptive_optimizer.py`

**Interfaces:**
- Produces:
  - Updated `compute_adaptive_selection()` using `state["GLOBAL"]` + `compute_creative_lift()`
  - Updated `update_creative_playbook()` with `sample_count >= 5`, `>= 2` distinct `channel_niche`, median lift for both `proven_rules` & `anti_patterns`, `14d` TTL & `opener:<opener_type>` confirmation gate for `replication_queue`

- [ ] **Step 1: Write/update failing tests in `tests/test_adaptive_optimizer.py`**
  - `test_global_pool_seeds_from_general_and_skips_none_lifts`: verifies `state["GLOBAL"]` seeding, `None` lift skipping, TikTok `NULL`-safe scoring via `compute_creative_lift()`, and `delta_pct` calculation from medians.
  - `test_playbook_blocks_sub_threshold_proven_and_anti_patterns`: asserts `n=4` across 2 niches and `n=6` in 1 niche promote 0 rules; `n=5` across 2 niches with median lift `>= 1.2` promotes to `proven_rules` (and `<= 0.75` to `anti_patterns`).
  - `test_replication_queue_14d_ttl_and_two_confirming_explore_videos`: verifies 1 `EXPLORE` video with lift `>= 1.5` does NOT enqueue; 2 distinct `render_version_id`s sharing `opener_type` DO enqueue with `expires_at == created_at + 14d` and dedup key `opener:<opener_type>`.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `pytest tests/test_adaptive_optimizer.py -v`
  - Expected: FAIL on new assertions.

- [ ] **Step 3: Update `src/worker/adaptive_optimizer.py`**
  - Pool active listing A/B test under `state["GLOBAL"]` (legacy per-niche fallback read), seeding missing `GLOBAL` from `prev_state.get("GENERAL") or {}` (default `PRICE_FIRST` / `SHORT_25_30`, `render_count=0`, union of unexpired legacy `cooldowns`).
  - Use `compute_creative_lift()` within `(content_type, channel_niche, channel)`, skipping `None` lifts, computing `champ_score = median(champ_lifts)`, `chall_score = median(chall_lifts)`, `delta_pct = round(((chall_score - champ_score) / champ_score) * 100.0, 1)`.
  - Enforce `len(lifts) >= 5` and `len(niches) >= 2` with `median(lifts)` on both `proven_rules` (`>= 1.2`) and `anti_patterns` (`<= 0.75`), keeping the `>= 15` matured refresh gate.
  - Set `replication_queue` TTL to `timedelta(days=14)`, keep `max 3` per target niche and `rep_queue[-30:]`, group `EXPLORE` rows (`lift >= 1.5`) by `opener_type` (`>= 2` distinct `render_version_id`, dedup `opener:<opener_type>`).

- [ ] **Step 4: Run tests & syntax check**
  - Run: `python -m py_compile src/worker/adaptive_optimizer.py && pytest tests/test_adaptive_optimizer.py -v`
  - Expected: PASS (`Exit code: 0`).

- [ ] **Step 5: Commit**
  - `git add src/worker/adaptive_optimizer.py tests/test_adaptive_optimizer.py`
  - `git commit -m "fix(evolution): pool A/B globally via creative lift, enforce n>=5 median floor, raise queue TTL to 14d"`

---

### Task 5: Pipeline & Worker Wiring (`run_pipeline.py`, `local_worker.py`)

**Files:**
- Modify: `run_pipeline.py`
- Modify: `src/worker/local_worker.py`
- Test: `tests/test_visual_pack_renderer.py` (state transition helper unit tests)

**Interfaces:**
- Consumes: `build_cinematic_video(..., active_pack_id, fallback_pack_id)` and side-channel attrs from Task 3
- Produces:
  - `resolve_visual_pack_ids(state: dict | None, now: datetime) -> tuple[str | None, str | None]`
  - `apply_visual_pack_render_outcome(state: dict, *, active_pack_id: str, used_fallback: bool, now: datetime) -> dict`
  - Updated `process_listing_video_and_dispatch(..., active_pack_id: str | None = None, fallback_pack_id: str | None = None)` returning `contact_sheet_url`, `contact_sheet_object_path`, `visual_pack_id`, `ai_video_usage`, `veo_qa`, `pack_fallback_events`, `pack_used_fallback`

- [ ] **Step 1: Write failing tests for `VisualPackState` transitions**
  - `test_clean_renders_advance_last_known_good_at_5`: 4 clean renders leave `last_known_good_pack_id` unchanged; 5th advances it to `active_pack_id` and resets `consecutive_fallbacks = 0`.
  - `test_two_consecutive_fallbacks_quarantine_and_revert`: 1st fallback resets `consecutive_clean_renders = 0` and sets `consecutive_fallbacks = 1`; 2nd adds `active_pack_id` to `quarantined_packs` (`now + 14d` ISO), reverts `active_pack_id = last_known_good_pack_id`, resets `consecutive_fallbacks = 0`.
  - `test_resolve_visual_pack_ids_skips_quarantined`: skips unexpired entries in `quarantined_packs`.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `pytest tests/test_visual_pack_renderer.py -k "pack_state or resolve_visual" -v`
  - Expected: FAIL (helpers not defined).

- [ ] **Step 3: Update `run_pipeline.py`**
  - Add `active_pack_id: Optional[str] = None, fallback_pack_id: Optional[str] = None` to `process_listing_video_and_dispatch()` and forward to `self.compositor.build_cinematic_video()`.
  - Upload `self.compositor.last_contact_sheet_path` via existing R2-first dual-path upload (`contact_sheets/{agency_uuid}/{listing_uuid}/v{resolved_version_num}.jpg`, `content_type="image/jpeg"`, Supabase Storage fallback) and remove local `.contact.jpg` afterward.
  - Write `contact_sheet_url`, `contact_sheet_object_path`, `visual_pack_id`, `ai_video_usage`, and sibling `veo_qa` directly into `_ab_meta` (covers `RERENDER`), and return them plus `pack_fallback_events` / `pack_used_fallback` in `res`.

- [ ] **Step 4: Update `src/worker/local_worker.py`**
  - Implement `resolve_visual_pack_ids()` and `apply_visual_pack_render_outcome()`.
  - Pass `active_pack_id` and `fallback_pack_id` in **all 3 handlers**: `_handle_render_initial`, `_handle_render_price_drop`, and `_handle_rerender`.
  - Copy `contact_sheet_url`, `contact_sheet_object_path`, `visual_pack_id`, `ai_video_usage`, and `veo_qa` from `res` into `ab_metadata` inside `_tag_render_ab_and_create_draft_publication()`.
  - Emit `RENDER_PACK_FALLBACK` in `listing_events` on fallback and persist `visual_pack_state` atomically via `rpc/patch_niche_rules_key`.
  - Migrate `_resolve_adaptive_params()` writes of `adaptive_evolution` and `creative_playbook` from full-object `upsert_agency_settings(...)` to `rpc/patch_niche_rules_key` (fallback only if RPC unavailable).

- [ ] **Step 5: Run tests & syntax check**
  - Run: `python -m py_compile run_pipeline.py src/worker/local_worker.py && pytest tests/test_visual_pack_renderer.py -v`
  - Expected: PASS (`Exit code: 0`).

- [ ] **Step 6: Commit**
  - `git add run_pipeline.py src/worker/local_worker.py tests/test_visual_pack_renderer.py`
  - `git commit -m "feat(worker): thread visual packs, contact sheets, veo_qa, and atomic niche_rules updates"`

---

### Task 6: Weekly AI Video Editor CLI, Canary Fixtures & TypeScript Types

**Files:**
- Create: `scripts/weekly_video_editor.py`
- Create: `tests/fixtures/canary_listings/long_az_title.json`
- Create: `tests/fixtures/canary_listings/land_no_rooms.json`
- Create: `tests/fixtures/canary_listings/bright_interior.json`
- Modify: `web/lib/types.ts`

**Interfaces:**
- Consumes: `render_pack_overlays`, `check_dom_overflow` (Task 1), `critique_weekly_contact_sheets` (Task 2), `compute_creative_lift` (Task 4)
- Produces:
  - CLI sub-commands (all accept `--agency-id <uuid>`, default `os.getenv("DEFAULT_AGENCY_ID")`): default weekly review, `--canary <pack_id>`, `--promote <pack_id>`, `--rollback`, `--mark-good`
  - TypeScript interfaces: `VisualPackState`, `VeoQaSummary`, `WeeklyEditorProposal`, `AgencySettings["niche_rules_json"]["visual_pack_state"]`

- [ ] **Step 1: Create the 3 canary fixtures under `tests/fixtures/canary_listings/`**
  - Each JSON contains: `bina_id`, `title`, `location`, `price`, `currency`, `rooms`, `area`, `has_bill_of_sale`, `hook_text` (testing long AZ diacritics, land with `rooms=null`, bright interior contrast).

- [ ] **Step 2: Implement `scripts/weekly_video_editor.py`**
  - Default mode: fetch past 7d matured `LISTING` publications, rank top 5 vs. bottom 5 via `compute_creative_lift()`, call `critique_weekly_contact_sheets()`, write `data/output/weekly_editor/YYYY-MM-DD.{md,json}` (max 2 proposals).
  - `--canary <pack_id>`: validate `pack_id`, render all 3 fixtures using a static local background image (skipping TTS/Veo) side-by-side against `active_pack_id` into `data/output/weekly_editor/canary_<pack_id>.jpg`, verify DOM overflow + AZ glyphs, exit non-zero on any failure.
  - `--promote <pack_id>`, `--rollback`, `--mark-good`: atomically update `visual_pack_state` via `rpc/patch_niche_rules_key` (with `upsert_agency_settings` fallback).

- [ ] **Step 3: Update `web/lib/types.ts`**
  - Add `VisualPackState`, `VeoQaSummary`, and `WeeklyEditorProposal` matching exact spec fields.
  - Wire `visual_pack_state?: VisualPackState;` onto `AgencySettings["niche_rules_json"]` and document `contact_sheet_url`, `contact_sheet_object_path`, `visual_pack_id`, `ai_video_usage`, `veo_qa` on `RenderVersion["ab_metadata"]`.

- [ ] **Step 4: Run full verification suite**
  - Run:
    - `python -m py_compile src/media/visual_pack_renderer.py src/media/ffmpeg_compositor.py src/media/elevenlabs_video.py src/ai/vision_analyzer.py src/worker/adaptive_optimizer.py src/worker/local_worker.py run_pipeline.py scripts/weekly_video_editor.py`
    - `pytest tests/test_visual_pack_renderer.py tests/test_veo_vision_qa.py tests/test_elevenlabs_video.py tests/test_adaptive_optimizer.py -v`
    - `python scripts/weekly_video_editor.py --canary overlay_v2`
    - `npx tsc --noEmit` (inside `web/`)
  - Expected: All exit `0` with zero errors.

- [ ] **Step 5: Commit**
  - `git add scripts/weekly_video_editor.py tests/fixtures/canary_listings web/lib/types.ts`
  - `git commit -m "feat(editor): add weekly_video_editor CLI, canary fixtures, and shared TS types"`
