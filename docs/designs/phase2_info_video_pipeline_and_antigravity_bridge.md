# Automated Phase-2 Info Video Pipeline & Local Antigravity Bridge

* **Author:** fxbluster
* **Status:** Approved — Ready for Implementation
* **Date:** 2026-12-23

--------------------------------------------------------------------------------

## Overview

BakuEstate-AI currently schedules editorial **Info videos** (`INFO-YYYYMMDD-{1,2,3}`) once per week (Wednesdays) via a single whole-day flag (`info_day_weekday = 3`). Creating, covering, watermarking, captioning, and uploading those videos happens manually through local sessions.

This design moves Info video production to **every 3 days (`info_cadence_days = 3`)** aligned with Phase 2 of `web/lib/growth-roadmap.ts` (`daily_listing_cap = 6`: 1 Info video + 1 normal `bina.az` listing video per account across `@baku.serfeli.evler`, `@bakuestate.official`, and `@bakuestate.premium`). It connects a single web dashboard trigger to a local Antigravity bridge (via a durable Supabase pull queue) that invokes the `reel-studio-v8` skill to generate all three videos, their `1080×1920` covers, unified `assets/logo.png` watermarks, written-only legal disclaimers, and hook-first non-ad captions, uploading them directly to Supabase Storage as `DRAFT_READY`.

## The Problem

1. **Limited Info video cadence & growth testing:** First production run (`INFO-20261223-1`) showed strong TikTok interaction (`181` views, `8` likes, `2` comments vs `0` comments across prior 7 listing videos) while Instagram Reels received minimal seed reach (`4` views, `2` reach, `10.66s` avg watch vs `543` avg views on listing Reels). Running only once per week slows data collection and account growth testing.
2. **Phase 2 roadmap blockers:** Dual-slot daily scheduling (`dailyCap >= 6`, 1 Info + 1 Listing per account) cannot work today because ticks, schedules, draft previews, and completion tracking are keyed only by `ActiveChannelNiche`; `growth-roadmap-server.ts` coerces unknown keys to `"GENERAL"`; `daily-auto/route.ts` rejects non-niche keys with HTTP `400`; `scheduling.ts` applies global 2-hour cross-account spacing; `DAY_WINDOWS` wraps after 3 slots (`slotIndex % 3`); and `SharePackModal.tsx` hides media whenever `target.isInfoDay` is `true`.
3. **Manual production gaps in `reel-studio-v8`:** The skill outputs raw MP4s only. Covers (`1080×1920` PNG), `assets/logo.png` watermarking (`132×132`, `W-w-44:56`), written legal disclaimers, hook-first captions, and Supabase uploads had to be executed manually on `2026-12-23`.
4. **No cloud-to-local trigger path:** The web dashboard runs on Vercel while `reel-studio-v8` runs on the operator's Windows PC inside Antigravity.

## Goals

* Support configurable **Info video cadence** (`info_cadence_days: 2 | 3 | 7 | null`, default `3`) gated cleanly on `dailyCap >= 6` with zero schedule collisions and separate `INFO` vs `LISTING` tracking per account.
* Provide a **one-click dashboard trigger** backed by an authenticated, multi-agency-safe, idempotent **Supabase pull queue (`info_video_jobs`)** with atomic `FOR UPDATE SKIP LOCKED` claiming via Postgres RPC, picked up when Antigravity is open on the operator's local PC.
* Extend `reel-studio-v8` to automate **`1080×1920` PNG cover generation**, **`assets/logo.png` watermarking** (clearing the top bar safe zone), **written-only legal disclaimer footer** (never voiced in TTS), **hook-first non-ad `caption_az` output**, **ElevenLabs quota pre-check + shared WAV cache**, and **idempotent per-slot Supabase Storage + DB insertion (`DRAFT_READY`)**.
* Prevent **duplicate Info topics** across accounts and rolling 30-day windows via a catalog of `>= 12` topics per niche (`>= 36` total), keyed by stable `topic_slug` with deterministic LRU fallback.
* Segment **Instagram vs TikTok analytics** by `content_kind` (`INFO` vs `LISTING`) and enforce a **minimum-sample gate (`n >= 6` Info Reels at `>= 72h` across `>= 2` accounts, with `>= 3` Listing Reels baseline per account)** before emitting `TIKTOK_ONLY_INFO`.

## Non-Goals

* Opening inbound public tunnels (ngrok, Cloudflare Tunnel) to Antigravity's local port.
* Running an always-on Windows background daemon when Antigravity is closed (on-demand only while Antigravity is open).
* Autonomous auto-publishing to Instagram or TikTok (pipeline stops at `DRAFT_READY`).
* Voicing legal disclaimers in ElevenLabs TTS (written-only footer + card note).
* Dual-writing Info media to Cloudflare R2 (canonical bucket stays Supabase Storage `baku-estate-media`).
* Changing Phase 1 (`dailyCap <= 3`) behavior.

## Critical User Journeys (CUJs)

### CUJ 1: On-demand batch generation on an Info day
* **Given**: Local PC, Antigravity IDE, and `scripts/info_video_bridge.py` are running; dashboard shows an Info day with 3 missing `INFO-YYYYMMDD-{1,2,3}` drafts.
* **When**: Operator clicks `"Məlumat Videolarını Hazırla"` in `Tapşırıq Kokpiti`.
* **Then**: `POST /api/info-videos/trigger` creates a `PENDING` row in `info_video_jobs`; the bridge claims it via `claim_next_info_video_job`, opens a fresh Antigravity conversation in `BakuEstate-AI` invoking `reel-studio-v8`, generates 3 MP4s + 3 `1080×1920` PNG covers + watermarks + written legal disclaimer + captions, passes automated `ffprobe`/dimension/size checks (`<= 40 MB`), uploads to Supabase Storage, upserts `listings` (`DRAFT_READY`) + `render_versions` (`COMPLETED`), and marks the job `COMPLETED`.

### CUJ 2: Dual-slot Phase 2 publishing on one account
* **Given**: Phase 2 dual-slot mode is active (`dailyCap >= 6`) on an Info day for `@baku.serfeli.evler`.
* **When**: Operator opens `Tapşırıq Kokpiti`, opens `SharePackModal` for `AFFORDABLE:INFO` (verifying video, cover, `caption_az`, and `source_note` all render), and marks that slot scheduled/published.
* **Then**: `AFFORDABLE:LISTING` remains open with its own independent time window (`>= 2h` apart from `AFFORDABLE:INFO`), separate tick state, and its own `bina.az` `suggested_draft`.

### CUJ 3: Safe platform evaluation after `n >= 6` Info videos
* **Given**: At least 6 Info Reels are published across `>= 2` accounts and tracked for `>= 72h`, with `>= 3` Listing Reels per account as baseline.
* **When**: `computeSocialDiagnostics` runs on `/analytics`.
* **Then**: Diagnostics compare median IG Info views against both median TikTok Info views and each account's median Listing Reels views, emitting `{ id: "tiktok-only-info", code: "TIKTOK_ONLY_INFO" }` only when both thresholds hold (`< 20%` of TT Info and `< 25%` of same-account Listing Reels) and denominators are `> 0`.

### CUJ 4: Offline PC, idempotent re-click, and `FAILED` retry
* **Given**: Local PC or bridge is offline, OR a previous batch failed at video 3 after videos 1 and 2 uploaded.
* **When**: Operator clicks `"Məlumat Videolarını Hazırla"` again (while `PENDING`/`RUNNING` or after `FAILED`).
* **Then**: While `PENDING`/`RUNNING`, `POST /api/info-videos/trigger` returns HTTP `200` with the existing job (no duplicate row) and UI shows `"Növbədədir — AntiGravity gözlənilir"`. After `FAILED`, re-trigger resets status to `PENDING` (incrementing retry state) and `publish_info_bundle.py` skips already-uploaded `COMPLETED` slots and reuses cached WAVs for retryable slots.

## Technical Plan (Architecture)

### 1. End-to-End Architecture

```mermaid
flowchart LR
  subgraph Cloud["Cloud (Vercel + Supabase)"]
    UI["Web Dashboard (Vercel)\nTapşırıq Kokpiti / SharePackModal"] -->|"POST /api/info-videos/trigger"| API["Vercel API Route\n(requireOperator + idempotency)"]
    API -->|"INSERT PENDING"| DB[("Supabase Postgres\ninfo_video_jobs + RPC")]
    LIST[("listings + render_versions\nOFF_MARKET / DRAFT_READY")] -->|"display + SharePackModal"| UI
    ST[("Supabase Storage\nbaku-estate-media/{videos,covers}/info/")] -->|"media URLs"| UI
  end

  subgraph Local["Local PC (Antigravity Open — Outbound Only)"]
    POLLER["scripts/info_video_bridge.py\n(outbound HTTPS poll)"] -->|"RPC claim_next_info_video_job"| DB
    POLLER -->|"POST conversation API"| AGY["Antigravity Session\n(reel-studio-v8 skill)"]
    AGY -->|"1. quota check + WAV cache\n2. MP4 + 1080x1920 PNG cover\n3. watermark + written disclaimer\n4. ffprobe + size QA"| OUT["C:\\Users\\HP\\BakuEstate-AI\\data\\output\\info_cache\\bina_id\\"]
    OUT -->|"upload <= 40MB"| ST
    OUT -->|"upsert INFO-YYYYMMDD-{1,2,3}"| LIST
    POLLER -->|"fenced heartbeat / COMPLETED / FAILED"| DB
  end
```

### 2. Supabase Pull Queue (`public.info_video_jobs`)

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key |
| `agency_id` | `uuid` | No | — | FK → `agencies.id` |
| `idempotency_key` | `text` | No | — | Format `info_batch_YYYY-MM-DD`; `UNIQUE (agency_id, idempotency_key)` |
| `target_date_baku` | `date` | No | — | Baku calendar date (`YYYY-MM-DD`) |
| `status` | `text` | No | `'PENDING'` | CHECK in `('PENDING','CLAIMED','RUNNING','COMPLETED','FAILED')` |
| `requested_niches` | `text[]` | No | `ARRAY['AFFORDABLE','GENERAL','LUXURY']` | Target account niches |
| `topics_json` | `jsonb` | No | `'[]'::jsonb` | Array of `{ niche, bina_id, topic_slug, title, hook_idea, source_note }` |
| `worker_id` | `text` | Yes | `null` | Fencing token for heartbeat/complete/fail updates |
| `attempts` | `int` | No | `0` | Incremented on each claim |
| `max_attempts` | `int` | No | `3` | Prevents infinite stale-lock retry loops |
| `locked_at` | `timestamptz` | Yes | `null` | Set on claim |
| `heartbeat_at` | `timestamptz` | Yes | `null` | Refreshed every 60s while active |
| `conversation_id` | `text` | Yes | `null` | Antigravity conversation ID for triage |
| `result_json` | `jsonb` | Yes | `null` | Uploaded `bina_id`s, cover URLs, QA sheet path, TTS chars used |
| `error_text` | `text` | Yes | `null` | Last failure reason |
| `created_by` | `uuid` | Yes | `null` | Operator user ID |
| `created_at` | `timestamptz` | No | `now()` | Insert timestamp |
| `updated_at` | `timestamptz` | No | `now()` | Maintained by `BEFORE UPDATE` trigger |

**Atomic Claim RPC & Fencing:**

* Postgres `SECURITY DEFINER` function `public.claim_next_info_video_job(p_worker_id text)` with `SET search_path = public` first transitions any stale row (`status IN ('CLAIMED','RUNNING') AND COALESCE(heartbeat_at, locked_at) < now() - interval '30 minutes' AND attempts >= max_attempts`) to `status = 'FAILED'`, `error_text = 'max_attempts_exceeded'`. It then selects 1 row with `FOR UPDATE SKIP LOCKED` where `attempts < max_attempts` AND (`status = 'PENDING'` OR (`status IN ('CLAIMED','RUNNING') AND COALESCE(heartbeat_at, locked_at) < now() - interval '30 minutes'`)), updates `status = 'CLAIMED'`, `worker_id = p_worker_id`, `locked_at = now()`, `heartbeat_at = now()`, `attempts = attempts + 1`, and returns the row.
* Lock down RPC execution strictly to the backend service role:
  `REVOKE ALL ON FUNCTION public.claim_next_info_video_job(text) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.claim_next_info_video_job(text) TO service_role;`
* All heartbeat, `COMPLETED`, and `FAILED` updates are fenced with `WHERE id = $1 AND worker_id = $2` so a stalled worker waking after 30 minutes cannot overwrite a newer claim.
* Trigger route uses the Supabase service-role client after `requireOperator` verification; RLS allows authenticated operators to `SELECT` rows matching their `agency_id`.
* Index: `CREATE INDEX info_video_jobs_claim_idx ON public.info_video_jobs (status, COALESCE(heartbeat_at, locked_at));`

### 3. Web API Contracts (`Vercel`)

* **`POST /api/info-videos/trigger`** (auth: `requireOperator` → resolves `agencyId = auth.operator.agencyId`):
  * Request JSON: `{ target_date_baku?: "YYYY-MM-DD", requested_niches?: ActiveChannelNiche[] }` (defaults to today in `Asia/Baku` and all 3 niches).
  * Validation: Invalid date format → HTTP `400 { ok: false, error: "..." }`.
  * Selects fresh topics via `selectFreshInfoTopics` using `topic_slug` from the last 30 days of `listings` (`bina_id LIKE 'INFO-%'`) + `render_versions.ab_metadata->>'topic_slug'`.
  * Assigns deterministic `bina_id`s: `INFO-YYYYMMDD-1` (`AFFORDABLE`), `INFO-YYYYMMDD-2` (`GENERAL`), `INFO-YYYYMMDD-3` (`LUXURY`).
  * Responses:
    * New row inserted → HTTP `201 { ok: true, created: true, job: InfoVideoJobRow }`.
    * Existing `PENDING | CLAIMED | RUNNING | COMPLETED` row → HTTP `200 { ok: true, created: false, job: InfoVideoJobRow }`.
    * Existing `FAILED` row → resets `status = 'PENDING'`, `error_text = null`, `attempts = 0`, `worker_id = null`, returns HTTP `200 { ok: true, requeued: true, job: InfoVideoJobRow }`.

* **`GET /api/info-videos/status?date=YYYY-MM-DD`** (auth: `requireOperator`):
  * Invalid date → HTTP `400`.
  * Returns HTTP `200 { ok: true, job: InfoVideoJobRow | null }` (never `404` when no batch was triggered yet).

### 4. Local Antigravity Bridge (`scripts/info_video_bridge.py`)

* **Runtime:** On-demand Python script run while Antigravity IDE is open.
* **Environment variables:**
  * `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (for outbound RPC & job updates)
  * `ANTIGRAVITY_API_URL` (local loopback URL, e.g., `http://127.0.0.1:<port>` — never exposed externally)
  * `ANTIGRAVITY_API_TOKEN` (optional bearer header if local endpoint requires auth)
* **Conversation spawn contract:** `POST ${ANTIGRAVITY_API_URL}/conversations` (configured via `ANTIGRAVITY_CONVERSATION_PATH` env var if Antigravity CLI version differs) sending `{ workspace: "C:\\Users\\HP\\BakuEstate-AI", prompt: <structured task referencing topics_json> }`, returning `{ conversation_id }`. Only structured JSON fields (`niche`, `bina_id`, `topic_slug`, `title`, `hook_idea`, `source_note`) are interpolated — never raw client text.
* **Terminal-state ownership & timeout:**
  * Upon receiving `conversation_id` from the Antigravity spawn call, the bridge transitions the row from `CLAIMED` → `RUNNING` (`WHERE id = $1 AND worker_id = $2`).
  * Bridge updates `heartbeat_at` every 60 seconds and polls strictly for `[t.bina_id for t in job.topics_json]` scoped by `agency_id = job.agency_id` (verifying `listings.pipeline_status = 'DRAFT_READY'` and `render_versions.status = 'COMPLETED'`), or the marker file `C:\Users\HP\BakuEstate-AI\data\output\info_cache\<bina_id>\<bina_id>.done.json` written by `publish_info_bundle.py`.
  * Hard execution TTL: **20 minutes**. If exceeded, bridge marks the job `FAILED` (`error_text: "execution_timeout_20m"`) while fenced by `worker_id`.
  * Idle polling: starts at **15 seconds**, backs off to **60 seconds** after 5 consecutive empty polls (resetting to 15s immediately on claim).

### 5. `reel-studio-v8` Pipeline Extension

Canonical paths (Windows-safe; avoids `ffmpeg.exe` failures inside `Documents\Repos-Hub\Reels-Studio\`):
* Watermark logo: `C:\Users\HP\BakuEstate-AI\assets\logo.png`
* Shared TTS/build cache (independent of `conversation_id`): `C:\Users\HP\BakuEstate-AI\data\output\info_cache\<bina_id>\`
* Helper scripts: `C:\Users\HP\.agents\skills\reel-studio-v8\scripts\render_cover.py` and `C:\Users\HP\.agents\skills\reel-studio-v8\scripts\publish_info_bundle.py`

Five deterministic post-render stages:
1. **ElevenLabs quota pre-check & WAV cache:** Query `GET https://api.elevenlabs.io/v1/user/subscription` before starting a batch. Fail fast before calling TTS if remaining characters `< 1,600` (for 3 videos; or `< 600` per single retry slot). Skip already-uploaded `COMPLETED` slots on retry, and reuse `full_single.wav` + SFX from `data/output/info_cache/<bina_id>/` on visual rerenders (`0` extra credits).
2. **Written-only legal disclaimer footer:** Render a crisp, minimal footer on the final scene/outro: `"Məlumat ümumi maarifləndirmə xarakterlidir; rəsmi qaydaları e-emlak.gov.az / ASAN Xidmətdən dəqiqləşdirin."` Never sent to ElevenLabs TTS.
3. **Automated `1080×1920` editorial cover poster (`render_cover.py`):** Playwright captures a static cover HTML template sharing the video's SVG `<defs>` palette and `Inter`, `Playfair Display`, `Oswald`, and `JetBrains Mono` fonts into `<bina_id>.png`.
4. **Watermark & `<bina_id>.meta.json` export (`publish_info_bundle.py`):** FFmpeg overlays `C:\Users\HP\BakuEstate-AI\assets\logo.png` (`132×132`, `W-w-44:56`, `x=904..1036, y=56..188`). Because `SKILL.md` places the top bar at `top: 148px`, keep the top bar right margin `>= 196px` (or shift the top bar down to `top: 204px`) to prevent vertical overlap. Emit `<bina_id>.meta.json`:
   ```json
   {
     "bina_id": "INFO-YYYYMMDD-1",
     "niche": "AFFORDABLE",
     "topic_slug": "kupcasiz-3-tele",
     "title": "Məlumat: ...",
     "caption_az": "Hook/CTA first line...\n\nExplanation...\n\n#hashtags",
     "hashtags": ["#bakıevlər", "#bakuestate"],
     "source_note": "Məlumat ümumi xarakterlidir; rəsmi qaydaları e-emlak.gov.az / ASAN Xidmətdən dəqiqləşdirin.",
     "qa_sheet_path": "...",
     "tts_chars_used": 420
   }
   ```
5. **Automated technical pre-flight & Supabase upsert:** `publish_info_bundle.py` accepts `--agency-id <uuid>` (passed explicitly by the bridge) and verifies MP4 (`h264`/`aac`, `1080×1920`, duration `> 0`, audio stream present, size `<= 40 MB`) and PNG (`1080×1920`). Upload both to agency-scoped Supabase Storage `baku-estate-media/{videos,covers}/info/<agency_id>/<bina_id>.{mp4,png}` (`upsert: true`). Upsert `listings` (`on_conflict: "agency_id,bina_id"`) with `source_type='OFF_MARKET'`, `pipeline_status='DRAFT_READY'`, `editorial_status='APPROVED'`, `price=0`, `price_azn_normalized=0`, `currency='AZN'`, `location='Bakı'`, `url="https://bakuestate-ai.vercel.app/listings/" + bina_id`, `canonical_niche=niche`. Upsert `render_versions` (`on_conflict: "listing_id,version_num"`, `version_num=1`, `content_revision=1`) with `agency_id`, `status='COMPLETED'`, `trigger_reason='SCRIPT_ANGLE'`, `storage_provider='supabase'`, `video_cdn_url`, `ab_metadata` (`caption_az`, `hashtags`, `cover_cdn_url`, `is_info_video: true`, `topic_slug`, `source_note`, `target_account_handle`, `channel_niche`). On success, write `C:\Users\HP\BakuEstate-AI\data\output\info_cache\<bina_id>\<bina_id>.done.json`.

### 6. Phase 2 Dual-Slot Refactor (`growth-roadmap.ts`, `growth-roadmap-server.ts`, `scheduling.ts`, `daily-auto/route.ts`)

* **Canonical slot identity:** `type SlotKind = "INFO" | "LISTING"` and ``type SlotKey = `${ActiveChannelNiche}:${SlotKind}` ``.
* **Phase 2 gating, non-Info day rule & deterministic cadence anchor:** Gate dual-slot mode strictly on `dailyCap >= 6` (decoupled from `daysSinceStart` so `daily_listing_cap_override` behaves consistently). Add `info_cadence_days: 2 | 3 | 7 | null` (default `3`, `null` disables Info days in Phase 2). Compute Info days deterministically from `config.started_at` using integer UTC day indices (`utcDay(d) = Math.floor(Date.UTC(y, m - 1, day) / 86_400_000)`):
  `daysDiff >= 0 && daysDiff % info_cadence_days === 0 && !skipInfoDayDates.has(dateBaku)`
  (never anchored to `last_published`, avoiding schedule drift).
  * **On Info days (`dailyCap >= 6`):** Emit **6 slots** explicitly in order `ACTIVE_CHANNEL_NICHES × ["INFO", "LISTING"]` (bypassing greedy `simWeekCounts` sorting).
  * **On non-Info days (`dailyCap >= 6`):** Emit **3 `LISTING` slots** (1 per account, evening windows 4–6) so `SlotKey` remains collision-free without needing ordinal suffixes.
* **Legacy tick shim:** In `growth-roadmap-server.ts`, replace `normalizeActiveNiche` coercion on `daily_ticks`, `scheduled_ticks`, and `scheduled_times` with `normalizeSlotKey(raw)`. When reading legacy niche-only keys (e.g., `"AFFORDABLE"`): map to `"AFFORDABLE:LISTING"` when `dailyCap >= 6`, and keep as `"AFFORDABLE"` when `dailyCap <= 3`.
* **API persistence:** Update `web/app/api/pipeline/daily-auto/route.ts` to accept optional `slot_key` (validated against `${ActiveChannelNiche}:${INFO|LISTING}`) alongside legacy `niche` and persist under `slot_key`.
* **Separate draft & completion maps:** Replace `readyDraftsByNiche`, `readyDraftItemsByNiche`, and `completedPlatformsTodayByNiche` with `slot_key`-keyed maps (`readyDraftsBySlot`, `readyDraftItemsBySlot`, `completedPlatformsTodayBySlot`) in both `growth-roadmap-server.ts` and `growth-roadmap.ts`. Remove `shouldReplaceWithInfo` overwrite and unconditional `isInfoDay` zeroing of `ready_drafts_count`.
* **Existing Phase 2 bugs to fix in `growth-roadmap.ts`:**
  1. Remove `dailyCap <= 3` guards on reconstructing already-published today slots (actual **L1148**) and `effectiveSlotsForDay` (**L1196–1198**).
  2. Filter `todayNextSlot` with `!tickSet.has(s.slot_key)` instead of `s.niche` (actual **L1282–1293**, refs **L1287**, **L1291**).
  3. Compute `is_info_day_today` from `info_cadence_days` when `dailyCap >= 6` (actual **L1462–1465**).
  4. Replace hardcoded `InfoDayToday=YES(Wed)`, `ticks.has(s.niche)` / `scheduledTicks.has(s.niche)` (**L1498, L1504, L1505**), and `twoHourRuleLine` global cooldown wording inside `formatGrowthContextForAdvisor` (actual **L1524–1531**).
* **Spacing decision & 6-window `DAY_WINDOWS` table:** In Phase 2 (`dailyCap >= 6`), `ACCOUNT_SPACING_MINUTES = 120` in `web/lib/scheduling.ts` applies **per account** (not globally across different accounts), allowing 3 accounts to run in parallel morning/midday windows while guaranteeing `>= 2h` between each account's own `INFO` and `LISTING` posts within `09:00–22:00` Baku time:

| Day Type | Slot 1 (`INFO` — AFF) | Slot 2 (`INFO` — GEN) | Slot 3 (`INFO` — LUX) | Slot 4 (`LISTING` — AFF) | Slot 5 (`LISTING` — GEN) | Slot 6 (`LISTING` — LUX) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `WEEKDAY` | `12:00` (IG `13:00`) | `12:45` (IG `13:45`) | `13:30` (IG `14:30`) | `18:30` (IG `19:30`) | `19:15` (IG `20:15`) | `20:00` (IG `21:00`) |
| `FRIDAY` | `11:30` (IG `12:30`) | `12:15` (IG `13:15`) | `13:00` (IG `14:00`) | `18:00` (IG `19:00`) | `18:45` (IG `19:45`) | `19:30` (IG `20:30`) |
| `SATURDAY` | `11:00` (IG `12:00`) | `11:45` (IG `12:45`) | `12:30` (IG `13:30`) | `17:30` (IG `18:30`) | `18:15` (IG `19:15`) | `19:00` (IG `20:00`) |
| `SUNDAY` | `11:30` (IG `12:30`) | `12:15` (IG `13:15`) | `13:00` (IG `14:00`) | `18:00` (IG `19:00`) | `18:45` (IG `19:45`) | `19:30` (IG `20:30`) |

Every account maintains a `>= 5.5h` gap between its `INFO` and `LISTING` slots on the same day.

### 7. Segmented Platform Gate (`computeSocialDiagnostics`)

* Add `bina_id?: string | null` to `RoadmapPublicationInput` (`web/lib/growth-roadmap.ts`) and include `bina_id` in the `listings(...)` join inside `web/lib/growth-roadmap-server.ts`.
* Add `now?: Date` parameter to `computeSocialDiagnostics` for deterministic 72-hour filtering.
* Implement `median(nums: number[])` handling even-length arrays (`(a + b) / 2`).
* Segment published metrics by `content_kind = bina_id?.startsWith("INFO-") ? "INFO" : "LISTING"` and `channel = "INSTAGRAM_REELS" | "TIKTOK"`.
* Emit `{ id: "tiktok-only-info", code: "TIKTOK_ONLY_INFO", severity: "warn", title, evidence, action }` **only** when all hold:
  1. `infoIgPostsAt72h.length >= 6` across `>= 2` accounts.
  2. Qualifying accounts each have `>= 3` Listing Reels as baseline (`listingIgMedian > 0`).
  3. Evaluated using **pooled** medians across all qualifying accounts: `ttInfoMedian > 0` AND `igInfoMedian < 0.2 * ttInfoMedian` AND `igInfoMedian < 0.25 * listingIgMedian`.

## Alternatives Considered

### Alternative A: Direct Cloud-to-Local HTTPS Tunnel (ngrok / Cloudflare Tunnel)
* **Pros**: Near-instant trigger latency from Vercel to local Antigravity port.
* **Cons**: Exposes a local code-execution environment publicly, fails when PC is off/asleep, breaks on restarts.
* **Reason for Rejection**: Rejected by author: security blast radius and poor offline resilience; outbound-only Supabase pull queue (`info_video_jobs`) stays safe and queues gracefully.

### Alternative B: Always-On Windows Background Service / Scheduled Task
* **Pros**: Picks up queued jobs without manually opening Antigravity.
* **Cons**: Extra process maintenance and unintended unattended renders.
* **Reason for Rejection**: Rejected by author: run on-demand only while Antigravity IDE is open.

### Alternative C: Zero Automated Checks Before `DRAFT_READY`
* **Pros**: Simplest post-render script.
* **Cons**: Corrupt MP4s, silent TTS WAVs, wrong cover dimensions, or missing watermarks silently enter the dashboard.
* **Reason for Rejection**: Rejected by author: automated `ffprobe`/dimension/size checks + written-only legal disclaimer add zero manual wait while protecting quality and legal exposure.

### Alternative D: Immediately Disabling Instagram for Info Videos After `INFO-20261223-1`
* **Pros**: Stops Instagram Info uploads immediately.
* **Cons**: `n = 1` cannot distinguish cold-start throttling from a real format penalty.
* **Reason for Rejection**: Rejected by author: evaluate after `n >= 6` Info Reels at 72h across `>= 2` accounts.

### Alternative E: Voicing the Legal Disclaimer in ElevenLabs TTS
* **Pros**: Listeners hear the disclaimer without reading.
* **Cons**: Hurts short-form retention and burns extra TTS characters.
* **Reason for Rejection**: Rejected by author: display as a written footer on the final frame plus a one-line `source_note` on the `DRAFT_READY` card.

### Alternative F: Dual-Writing Info Media to Cloudflare R2 Now
* **Pros**: Matches R2 worker storage for listing videos.
* **Cons**: Local `.env` lacks `R2_*` credentials (stored on Railway), adding cross-service coupling and dual-write drift.
* **Reason for Rejection**: Rejected by author: keep Supabase Storage `baku-estate-media/{videos,covers}/info/` (`storage_provider='supabase'`) as the single canonical contract.

## Rollout Strategy

1. Apply `supabase/migrations/20261224_add_info_video_jobs.sql` (additive table + RPC; zero impact on existing tables).
2. Deploy `web/` refactor with `info_cadence_days = 3` default and legacy `slot_key` read shim (Phase 1 `dailyCap <= 3` behavior unchanged).
3. Install `render_cover.py`, `publish_info_bundle.py`, and updated `SKILL.md` locally; run `--dry-run` on 1 video before running a 3-video batch.
4. Run 2 controlled batches (`n >= 6` Info posts across 3 accounts, 72h window) and review `TIKTOK_ONLY_INFO` diagnostic before changing IG distribution or cadence.
5. **Kill switch / Rollback:** Set `info_cadence_days = null` in `agency_settings.niche_rules_json.growth_plan` to disable Phase 2 Info days immediately, or set `info_cadence_days = 7` to revert to weekly cadence without dropping `info_video_jobs` or historical `INFO-*` rows.

## Observability

* `info_video_jobs` tracks `status`, `attempts`, `heartbeat_at`, `conversation_id`, `result_json` (including `tts_chars_used` and uploaded URLs), and `error_text`.
* Web dashboard trigger widget displays real-time job state (`PENDING`, `RUNNING`, `COMPLETED`, `FAILED`) with direct error message on failure.
* `computeSocialDiagnostics` surfaces `TIKTOK_ONLY_INFO` on `/analytics` once `n >= 6` at `>= 72h`.

## Non-Functional Requirements

* **Security & Auth**: Trigger and status routes require `requireOperator`. Bridge interpolates only structured JSON fields into Antigravity prompts.
* **Cost & Quota**: ~`1,050–1,500` ElevenLabs chars per 3-video batch (~`3,150–4,500` chars/week at `info_cadence_days = 3`). Shared `info_cache/<bina_id>/` prevents re-billing on visual retries.
* **Storage**: `<= 40 MB` MP4 cap (~`0.6–1.0 GB/month` at 30 Info videos/month on Supabase Storage).

## Open Questions

* **Antigravity local API endpoint path/auth:** Verify the exact loopback port/header exposed by the installed Antigravity desktop version (match Terra/Alfred's bridge config) before writing `scripts/info_video_bridge.py`.

## Related Docs

* [`SITEMAP.md`](SITEMAP.md)
* [`adaptive_growth_roadmap_and_schedule.md`](adaptive_growth_roadmap_and_schedule.md)
* [`roadmap_v4_clean_hybrid.md`](roadmap_v4_clean_hybrid.md)
* [`internal_ai_social_expert_and_cockpit_control.md`](internal_ai_social_expert_and_cockpit_control.md)

--------------------------------------------------------------------------------

## Detailed Implementation Plan

| # | Path | Action | Scope / Rationale |
| :- | :--- | :--- | :--- |
| 1 | `supabase/migrations/20261224_add_info_video_jobs.sql` | Create | `public.info_video_jobs` table, `UNIQUE (agency_id, idempotency_key)`, `attempts`/`max_attempts`, `updated_at` trigger, RLS policies, `claim_next_info_video_job` RPC (`FOR UPDATE SKIP LOCKED`, null-safe stale lock) |
| 2 | `web/lib/types.ts` | Modify | Add `SlotKind`, `SlotKey`, `InfoCadenceDays`, `info_cadence_days`, `slot_kind`/`slot_key`, `source_note`, `InfoVideoJobStatus`, `InfoVideoJobRow`, optional `code` on diagnostic item (`severity: "info" \| "warn" \| "action"`), widen `daily_ticks`/`scheduled_ticks`/`scheduled_times`, add `RenderVersion.storage_provider`, `Listing.source_type`, and `Listing.canonical_niche` |
| 3 | `web/lib/info-topics.ts` | Create | `>= 12` structured topics per niche (`>= 36` total) with `topic_slug`, `title`, `hook_idea`, `source_note`; export `selectFreshInfoTopics` (30-day `topic_slug` dedup + LRU fallback) |
| 4 | `web/lib/scheduling.ts` | Modify | Update `SchedulePlanSlotInput` / `ComputedSlotSchedule` to key by `slot_key`; apply `ACCOUNT_SPACING_MINUTES = 120` per account in Phase 2 (`dailyCap >= 6`) |
| 5 | `web/lib/growth-roadmap.ts` | Modify | Add `bina_id?: string \| null` to `RoadmapPublicationInput`; add `info_cadence_days` (`daysDiff >= 0`, anchored to `started_at`); Info days emit 6 slots (`ACTIVE_CHANNEL_NICHES × ["INFO", "LISTING"]`), non-Info days emit 3 `LISTING` slots; add 6-window `DAY_WINDOWS` table; switch draft/completion maps to `slot_key`; fix L1148/L1196–1198/L1282–1293/L1462–1465/L1498–1505/L1524–1531; add `median()` + `now?: Date` and pooled `TIKTOK_ONLY_INFO` (`severity: "warn"`) diagnostic |
| 6 | `web/lib/growth-roadmap-server.ts` | Modify | Replace `normalizeActiveNiche` coercion on tick/schedule keys with `normalizeSlotKey` + legacy shim; split `readyDraftsBySlot` / `readyDraftItemsBySlot` (remove `shouldReplaceWithInfo` overwrite); include `bina_id` in `publications` `listings(...)` join |
| 7 | `web/app/api/pipeline/daily-auto/route.ts` | Modify | Accept optional `slot_key` alongside legacy `niche`, validate `${ActiveChannelNiche}:${INFO\|LISTING}`, persist under `slot_key` |
| 8 | `web/app/api/info-videos/trigger/route.ts` | Create | `POST` route (`requireOperator`), date validation (`400`), topic selection, idempotent upsert (`201` created / `200` existing or requeued `FAILED`) |
| 9 | `web/app/api/info-videos/status/route.ts` | Create | `GET` route (`requireOperator`), returns `200 { ok: true, job: InfoVideoJobRow \| null }` |
| 10 | `web/components/DashboardClient.tsx` | Modify | Render dual slots keyed by `slot_key`, index `schedulePlan[s.slot_key]`, add `"Məlumat Videolarını Hazırla"` trigger button + status pill, display `source_note` on `INFO-*` cards |
| 11 | `web/components/SharePackModal.tsx` | Modify | Gate media/fetch suppression on `!target.binaId` instead of `target.isInfoDay`; preserve existing `ab_metadata?.caption_az` read and add `source_note` display |
| 12 | `scripts/info_video_bridge.py` | Create | On-demand outbound poller (15s→60s backoff), calls `claim_next_info_video_job`, spawns Antigravity conversation via `ANTIGRAVITY_API_URL`, 60s fenced heartbeat, 20-min hard TTL |
| 13 | `C:\Users\HP\.agents\skills\reel-studio-v8\SKILL.md` | Modify | Add ElevenLabs quota pre-check (`>= 1,600` chars), shared WAV cache (`data/output/info_cache/<bina_id>/`), written-only legal disclaimer footer, top-bar margin clearance for watermark (`top: 204px` or right margin `>= 196px`), and post-render hook invocation |
| 14 | `C:\Users\HP\.agents\skills\reel-studio-v8\scripts\render_cover.py` | Create | Playwright static `1080×1920` PNG cover capture sharing SVG `<defs>` and `Inter`, `Playfair Display`, `Oswald`, `JetBrains Mono` fonts |
| 15 | `C:\Users\HP\.agents\skills\reel-studio-v8\scripts\publish_info_bundle.py` | Create | FFmpeg watermark (`C:\Users\HP\BakuEstate-AI\assets\logo.png`, `132×132`, `W-w-44:56`), `<bina_id>.meta.json` writer, `ffprobe`/dimension/`<= 40 MB` checks, per-slot skip on retry, Supabase Storage upload + `listings`/`render_versions` upsert |
| 16 | `web/__tests__/growth-roadmap.test.ts` | Create | Unit tests: Phase 2 dual-slot (`dailyCap = 6`, 6 non-overlapping windows, `>= 2h` per-account gap), Phase 1 regression (`dailyCap <= 3`), legacy niche-key shim, `normalizeGrowthPlanConfig` invalid `info_cadence_days`, `computeSocialDiagnostics` boundary tests (`n = 5`, `n = 6` single account, one threshold only, zero denominator, both thresholds met) |
| 17 | `web/__tests__/info-topics.test.ts` | Create | Unit tests: `>= 12` topics/niche, 30-day `topic_slug` deduplication, LRU exhaustion fallback |
| 18 | `tests/test_info_video_bridge.py` | Create | Unit tests for atomic claim handling, fencing token checks, stale-lock recovery (`COALESCE(heartbeat_at, locked_at)`), 20-min timeout, and backoff progression |

## Verification Plan

* **Compilation / Type Check** (`CUJ 1–3`): `npx tsc --noEmit` in `C:\Users\HP\BakuEstate-AI\web` (`0` errors).
* **Unit Tests** (`CUJ 2–4`): `npx vitest run __tests__/growth-roadmap.test.ts __tests__/info-topics.test.ts __tests__/auto-match-publication.test.ts` (`100%` passing).
* **Python Tests** (`CUJ 1, 4`): `python -m pytest tests/test_info_video_bridge.py` (`100%` passing).
* **Migration Check** (`CUJ 1, 4`): Apply `20261224_add_info_video_jobs.sql` on Supabase `qcnghfjlvwiriyzqiuea`; verify `UNIQUE (agency_id, idempotency_key)`, `claim_next_info_video_job` RPC with `FOR UPDATE SKIP LOCKED`, and RLS policies.
* **End-to-End Dry Run** (`CUJ 1, 4`): Call `POST /api/info-videos/trigger`, confirm `201` (`PENDING`), re-call confirming `200` (`created: false`), run `publish_info_bundle.py --dry-run` verifying `ffprobe` (`h264`, `aac`, `1080×1920`, `<= 40 MB`) and PNG (`1080×1920`).
* **Production Check** (`CUJ 2`): Deploy to Vercel prod, verify HTTP `200`, inspect `Tapşırıq Kokpiti` dual slots, `SharePackModal` video/cover/`source_note` rendering, and trigger status pill.

--------------------------------------------------------------------------------

*Drafted with EGM*
