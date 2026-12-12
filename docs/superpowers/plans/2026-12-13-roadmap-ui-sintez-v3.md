# BakuEstate-AI Yol Xəritəsi UI/UX (v3 — Sintez) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign `GrowthRoadmapPanel.tsx` into a clean, 4-layer "Sintez" interface (Hero Next Mission + 3 SVG Goal Rings + Streak, Humanized Advice + Health Bars, Interactive 7-Day Timeline grouped by `date_baku`, and a default-collapsed "Texniki Detallar & Ayarlar" accordion) backed by a zero-migration pure-TS `streak_days` calculation.

**Architecture:** Extend `GrowthRoadmapPayload["milestones"]` with optional `streak_days?: number` computed in `web/lib/growth-roadmap.ts` from `publishedRows` via `Asia/Baku` (`UTC+4`) dates. Refactor `web/components/GrowthRoadmapPanel.tsx` using pure SVG (`r=28`, `strokeWidth=6`) and Tailwind CSS with zero external chart/animation dependencies, preserving `PUT /api/growth/roadmap` (`ADMIN || SMM`) and existing `loadAgencyGrowthRoadmap()` server data.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Vitest + Testing Library (`happy-dom`).

**Spec:** `docs/designs/roadmap_ui_sintez_v3.md`

## Global Constraints

- Zero external chart or animation libraries (no Recharts, Framer Motion); use pure SVG + Tailwind CSS only.
- Zero Supabase DB migrations; `streak_days` is computed statelessly from `publishedRows` via `Asia/Baku` (`baku_today`).
- Preserve `PUT /api/growth/roadmap` mutation endpoint and `canEdit = memberRole === "ADMIN" || memberRole === "SMM"` authorization.
- Support all 4 `GrowthPhase` stages (`WARMUP_14D`, `CONSISTENCY_30D`, `SCALE_60D`, `FUNNEL_90D` — `Faza 1–4`).
- Color-code timeline cards by `slot.niche` (`AFFORDABLE`, `GENERAL`, `LUXURY`), never by hardcoded account handle strings.
- Accordion toggle label standardized to `"Texniki Detallar & Ayarlar"` with `isDetailsOpen = false` default (`{isDetailsOpen && ...}`).
- Verification commands run from `web/`: `npx tsc --noEmit` and `npx vitest run __tests__/growth-roadmap.test.tsx`.

## Review Focus

1. **UTC-to-Baku midnight crossover in `computePostingStreak`**: A post at `2026-12-12T20:30:00Z` is `2026-12-13` (`00:30`) in `Asia/Baku` (`UTC+4`); `buildGrowthRoadmapPayload` must convert via `getBakuDateParts(dt).date_baku` before streak counting (tested in Task 1).
2. **Future or malformed date strings in `computePostingStreak`**: Non-`YYYY-MM-DD` strings or dates `> bakuToday` must be ignored rather than breaking or inflating the streak (tested in Task 1).
3. **SVG Goal Ring overflow (`actual > target`) and zero/negative target (`target <= 0`)**: `pct` must clamp to `[0, 100]` for `stroke-dashoffset` while center text still displays `actual/target`, and `Math.max(1, target)` prevents `NaN`/`Infinity` (tested in Task 2).
4. **Empty `rolling_7d_slots` or `remaining_today_listings === 0` in 7-day timeline**: Today's bucket (`baku_today`) must still render with `"Tamamlanıb"` when `remaining_today_listings === 0`, and `selectedDate` must sync to `next.baku_today` on `onRoadmapUpdated` (tested in Task 2).
5. **Role gating on `PUT /api/growth/roadmap` inside collapsed accordion**: `BROKER` must not see the config form even after expanding `"Texniki Detallar & Ayarlar"`, whereas `ADMIN` and `SMM` must see and submit it (tested in Task 2).

---

### Task 1: Add `streak_days` Type & `computePostingStreak` Engine

**Files:**
- Modify: `web/lib/types.ts:632-641`
- Modify: `web/lib/growth-roadmap.ts:520-616,740-758`
- Test: `web/__tests__/growth-roadmap.test.tsx`

**Interfaces:**
- Consumes: `addDaysToBakuDate(dateBaku: string, deltaDays: number): string`, `getBakuDateParts(dt: Date)` from `web/lib/growth-roadmap.ts`
- Produces:
  - `GrowthRoadmapPayload["milestones"]["streak_days?: number"]` in `web/lib/types.ts`
  - `export function computePostingStreak(publishedDatesBaku: Iterable<string>, bakuToday: string): number` in `web/lib/growth-roadmap.ts`

- [ ] **Step 1: Write the failing unit tests in `web/__tests__/growth-roadmap.test.tsx`**

```ts
import { computePostingStreak } from "@/lib/growth-roadmap";

it("computes Baku posting streak across edge cases", () => {
  expect(computePostingStreak([], "2026-12-13")).toBe(0);
  expect(computePostingStreak(["bad-date", "2026-12-14"], "2026-12-13")).toBe(0);
  // Active today + yesterday + duplicate same day -> 2
  expect(
    computePostingStreak(["2026-12-13", "2026-12-13", "2026-12-12", "2026-12-10"], "2026-12-13")
  ).toBe(2);
  // Today not posted yet, yesterday + day before active -> 2
  expect(computePostingStreak(["2026-12-12", "2026-12-11"], "2026-12-13")).toBe(2);
  // 2-day gap -> 0
  expect(computePostingStreak(["2026-12-11"], "2026-12-13")).toBe(0);

  // UTC midnight crossover: 2026-12-12T20:30:00Z is 2026-12-13 00:30 Baku
  const payload = buildGrowthRoadmapPayload({
    now: new Date("2026-12-13T10:00:00Z"),
    growthPlanRaw: { started_at: "2026-12-10T00:00:00Z" },
    publications: [
      { listing_id: "a", channel: "INSTAGRAM_REELS", published_at: "2026-12-12T20:30:00Z", status: "PUBLISHED", views_count: 100 },
      { listing_id: "b", channel: "TIKTOK", published_at: "2026-12-12T10:00:00Z", status: "PUBLISHED", views_count: 100 },
    ],
    readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 1, LUXURY: 1 },
    leads30d: 0,
  });
  expect(payload.milestones.streak_days).toBe(2);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx vitest run __tests__/growth-roadmap.test.tsx`
Expected: FAIL (`computePostingStreak` is not exported / `streak_days` is `undefined`).

- [ ] **Step 3: Add `streak_days?: number` to `web/lib/types.ts` and implement `computePostingStreak` in `web/lib/growth-roadmap.ts`**

1. In `web/lib/types.ts:632-641`, add `streak_days?: number;` inside `GrowthRoadmapPayload["milestones"]`.
2. In `web/lib/growth-roadmap.ts`, export `computePostingStreak(publishedDatesBaku: Iterable<string>, bakuToday: string): number`:
   - Validate `YYYY-MM-DD` via `/^\d{4}-\d{2}-\d{2}$/` and keep only dates `<= bakuToday` in a `Set<string>`.
   - Start cursor at `bakuToday` if in set, else `addDaysToBakuDate(bakuToday, -1)` if in set, else return `0`.
   - Walk backwards with `addDaysToBakuDate(cursor, -1)` while `validSet.has(cursor)` (capped at `3650` iterations as loop guard).
3. Inside `buildGrowthRoadmapPayload` (`web/lib/growth-roadmap.ts`), collect `pBaku.date_baku` into a `Set<string>` during the existing `publishedRows` loop and return `streak_days: computePostingStreak(publishedDatesSet, bakuNow.date_baku)` in `milestones`.

- [ ] **Step 4: Run `tsc` and Vitest to verify Task 1 passes**

Run: `cd web && npx tsc --noEmit && npx vitest run __tests__/growth-roadmap.test.tsx`
Expected: PASS (0 TS errors, all tests in `growth-roadmap.test.tsx` pass).

- [ ] **Step 5: Commit Task 1**

```bash
git add web/lib/types.ts web/lib/growth-roadmap.ts web/__tests__/growth-roadmap.test.tsx
git commit -m "feat(roadmap): add zero-migration computePostingStreak and streak_days milestone"
```

---

### Task 2: Refactor `GrowthRoadmapPanel.tsx` into 4-Layer Sintez UI & Update Component Tests

**Files:**
- Modify: `web/components/GrowthRoadmapPanel.tsx`
- Modify: `web/__tests__/growth-roadmap.test.tsx`

**Interfaces:**
- Consumes: `GrowthRoadmapPayload` (including `milestones.streak_days`) from `web/lib/types.ts`, `PUT /api/growth/roadmap` endpoint, `memberRole` (`"ADMIN" | "SMM" | "BROKER" | "VIEWER"`), `onRoadmapUpdated?: (next: GrowthRoadmapPayload) => void`.
- Produces: `GrowthRoadmapPanel` 4-layer UI:
  - Layer 1: Hero "Növbəti Missiya" (`today_next_slot` vs `null` + `/listings` links) + 3 SVG Goal Rings (`r = 28`, `strokeWidth = 6`, clamped `0..100%`) + Streak pill + `Faza 1–4` progress bar.
  - Layer 2: Color-coded `diagnostics` advice cards (with `/listings` link) + compact `engagement_health` bars + `Qalib Hook / Müddət` pills.
  - Layer 3: 7-day timeline grouped by `date_baku` (`baku_today` + next 6 days; `flex overflow-x-auto snap-x md:grid md:grid-cols-7`; niche colors via `slot.niche`; `selectedDate` defaults to `roadmap.baku_today`, toggles to `null` on re-click, resets on `onRoadmapUpdated` / `roadmap.baku_today` change).
  - Layer 4: Collapsible `"Texniki Detallar & Ayarlar"` accordion (`isDetailsOpen = false` default, conditional `{isDetailsOpen && ...}`) containing `6 Kanal Balansı`, `Ən Güclü Bakı Saatları`, `Hook / Xronometraj Performansı` breakdowns, and `ADMIN || SMM` `PUT /api/growth/roadmap` form.

- [ ] **Step 1: Update existing assertions & add Sintez UI tests in `web/__tests__/growth-roadmap.test.tsx`**

Update existing `GrowthRoadmapPanel` tests so `"6 Kanal Balansı"` is asserted after clicking the `"Texniki Detallar & Ayarlar"` toggle button, and add assertions for:
- Hero Mission card rendering (`today_next_slot` present vs `null` `"Bu günün planı tamamlandı!"` + `/listings` link) and `needs_draft` CTA.
- 3 SVG Goal Rings (`>100%` clamped `stroke-dashoffset >= 0` while displaying `10/7`, and `0` target guarded safely).
- 7-day timeline grouping by `date_baku` (including `"Tamamlanıb"` when `remaining_today_listings === 0`) and clicking a day card to inspect/toggle slot details.
- `"Texniki Detallar & Ayarlar"` toggle revealing `6 Kanal Balansı` and `PUT /api/growth/roadmap` form for `ADMIN`/`SMM`, and hiding the form for `BROKER`.

- [ ] **Step 2: Run test to verify it fails against the current `GrowthRoadmapPanel.tsx`**

Run: `cd web && npx vitest run __tests__/growth-roadmap.test.tsx`
Expected: FAIL on missing `"Texniki Detallar & Ayarlar"` toggle and Sintez elements.

- [ ] **Step 3: Implement the 4-layer Sintez UI in `web/components/GrowthRoadmapPanel.tsx`**

- Extract a small local `GoalRing` helper inside `GrowthRoadmapPanel.tsx` (`r = 28`, `circumference = 2 * Math.PI * 28`, `pct = Math.max(0, Math.min(100, (actual / Math.max(1, target)) * 100))`, `strokeDashoffset = circumference * (1 - pct / 100)`).
- Build `dayBuckets` for `baku_today`..`+6` days by grouping `roadmap.rolling_7d_slots` by `date_baku`, mapping niche colors from `slot.niche` (`AFFORDABLE` emerald, `GENERAL` sky, `LUXURY` gold).
- Keep `isDetailsOpen` initially `false` with button text `"Texniki Detallar & Ayarlar"`, rendering Layer 4 conditionally (`{isDetailsOpen && (...)}`).
- Preserve all `PUT /api/growth/roadmap` save logic and `canEdit = memberRole === "ADMIN" || memberRole === "SMM"`.

- [ ] **Step 4: Run `tsc` and full relevant Vitest suite**

Run: `cd web && npx tsc --noEmit && npx vitest run __tests__/growth-roadmap.test.tsx __tests__/v2-p0-ui-components.test.tsx __tests__/v2-post-cutover-bugfixes.test.tsx`
Expected: PASS (0 TS errors, all tests pass).

- [ ] **Step 5: Commit Task 2**

```bash
git add web/components/GrowthRoadmapPanel.tsx web/__tests__/growth-roadmap.test.tsx
git commit -m "feat(roadmap): redesign GrowthRoadmapPanel into 4-layer Sintez UI"
```
