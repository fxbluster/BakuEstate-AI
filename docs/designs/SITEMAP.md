# BakuEstate-AI Architecture & Design Sitemap

| Document | Status | Scope |
| :--- | :--- | :--- |
| [`floating_window_cards_and_truthful_telemetry.md`](floating_window_cards_and_truthful_telemetry.md) | `Implemented (In Production)` | Autonomous floating window cards with pointer drag/resize, compact content-hugged video geometry, truthful pre-publish telemetry, badge collision fix, and preflight fallback |
| [`v2_isolated_multi_agent_architecture_and_cloud_scale.md`](v2_isolated_multi_agent_architecture_and_cloud_scale.md) | `Implemented (In Production)` | Dedicated Supabase isolation, Multi-Agent RBAC & strict RLS, P0 data/race fixes, Railway Docker workers + Cloudflare R2 + ISP proxy, server-side pagination, Pre-Render Studio, Smart Buyer Matching, and official Meta/TikTok APIs |
| [`adaptive_growth_roadmap_and_schedule.md`](adaptive_growth_roadmap_and_schedule.md) | `Implemented (UI -> v3)` | Unified 3×2 channel model, 14-day cold-start warm-up & 30/60/90-day growth roadmap, deterministic Bayesian Baku-hour scoring ($0 LLM cron cost), manual metric fallback, AI Advisor context, and Telegram reminders |
| [`roadmap_ui_sintez_v3.md`](roadmap_ui_sintez_v3.md) | `Implemented (In Production)` | Sintez 4-layer Roadmap UI/UX redesign: Hero Next Mission, SVG Goal Rings, streak_days, humanized advice cards, interactive 7-day horizontal timeline, and collapsible technical details |
| [`roadmap_v4_clean_hybrid.md`](roadmap_v4_clean_hybrid.md) | `Implemented (In Production)` | v4 Clean Hybrid Roadmap: strict 1-account=1-slot daily deduplication, 3 chronological Baku windows (≥2h apart), direct `suggested_draft` / `/listings?niche=` actions, and calm 7/5 hybrid layout |
| [`internal_ai_social_expert_and_cockpit_control.md`](internal_ai_social_expert_and_cockpit_control.md) | `Implemented (In Production)` | Internal AI (`AI Qərargahı`) Social Media Engineering Playbook, full Kokpit/Roadmap live context, `gemini-3.8-flash` upgrade, and 1-click write actions (`TOGGLE_SLOT_TICK`, `TOGGLE_AUTO_RENDER`, `TRIGGER_MISSING_RENDERS`, `UPDATE_GROWTH_CONFIG`) |

> **Archive Note:** Completed/superseded design documents, historical drift reports, and older root temporary drafts are archived in `docs/designs/archive/` (ignored by EGM via `.egmignore`).
