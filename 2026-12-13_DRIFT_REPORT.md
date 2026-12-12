# Drift Report (`docs/designs/`) — 2026-12-13

## roadmap_ui_sintez_v3.md

*   **Document Status Drift:** `roadmap_ui_sintez_v3.md` and `docs/designs/SITEMAP.md` still list `Status: Proposed`, whereas the 4-layer Sintez UI (`web/components/GrowthRoadmapPanel.tsx`), `computePostingStreak` (`web/lib/growth-roadmap.ts`), `streak_days` (`web/lib/types.ts`), and tests (`web/__tests__/growth-roadmap.test.tsx`) are already implemented and deployed to production (`https://bakuestate-ai.vercel.app`).

## adaptive_growth_roadmap_and_schedule.md

*   **UI Superseded by v3 Sintez:** Line 180 specifies a flat `GrowthRoadmapPanel` layout (milestone bars, 6-channel matrix, Bayesian heatmap, rolling 7-day slot list, and settings form all visible together). In reality, `web/components/GrowthRoadmapPanel.tsx` now implements the 4-layer Sintez UI with Hero Mission, 3 SVG Goal Rings, humanized advice cards, `date_baku`-grouped 7-day timeline, and a default-collapsed `"Texniki Detallar & Ayarlar"` accordion.
*   **Undocumented Engine Extensions (`web/lib/growth-roadmap.ts`, `web/lib/types.ts`, `web/lib/growth-roadmap-server.ts`):** The codebase adds `engagement_health`, `ab_summary`, `diagnostics`, `streak_days` (`computePostingStreak`), and `listing_id`-deduplicated `videos_this_week`/`videos_30d` counts, plus `render_versions(hook_type, duration_bucket)` joins — none of which are referenced in `adaptive_growth_roadmap_and_schedule.md` (covered partially in `roadmap_ui_sintez_v3.md`, except `engagement_health`, `ab_summary`, and `diagnostics` computation).
*   **Missing Link Note:** Document references file paths in prose without clickable markdown links.

## floating_window_cards_and_truthful_telemetry.md

*   No drift detected in file existence for the 8 core/test files verified (`web/lib/errors.ts`, `web/lib/market-benchmarks.ts`, `web/components/hub/stage/useFloatingWindow.ts`, `web/components/hub/stage/FloatingCardWindow.tsx`, `web/components/hub/stage/FloatingCardStage.tsx`, `web/__tests__/lib/extractErrorMessage.test.ts`, `web/__tests__/stage/useFloatingWindow.test.ts`, `web/__tests__/stage/FloatingCardStage.test.tsx`).

## v2_isolated_multi_agent_architecture_and_cloud_scale.md

*   **Missing Test File:** Phase 2 Item 33 specifies `web/__tests__/v2-p1-pagination-studio-export.test.ts` (Create), which does not exist in `web/__tests__/`.
*   **Undocumented New Social Sync Routes & Worker Module:** Production codebase includes `web/app/api/auth/tiktok/start/route.ts`, `web/app/api/auth/tiktok/callback/route.ts`, `web/app/api/analytics/sync-instagram/route.ts`, `web/app/api/analytics/sync-tiktok/route.ts`, and `src/social/official_sync.py`, which are not documented in `v2_isolated_multi_agent_architecture_and_cloud_scale.md`.
*   **Document Status Drift:** Document and `SITEMAP.md` still mark status as `Accepted`, though Phase 1–3 components (`Dockerfile.worker`, `railway.toml`, `src/cloud/r2_storage.py`, `src/social/official_clients.py`, `web/app/api/social/oauth/[platform]/route.ts`, `web/app/api/social/webhooks/meta/route.ts`, `scripts/verify_v2_cutover.py`) are implemented.
