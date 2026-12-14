# BakuEstate-AI Daxili Sosial Media AI Eksperti & Kokpit İdarəetməsi (v1)

*   **Author:** fxbluster
*   **Status:** Implemented (In Production)
*   **Date:** 2026-12-14

--------------------------------------------------------------------------------

## Overview

BakuEstate-AI artıq **Tapşırıq Kokpiti** (İcmal), **Yol Xəritəsi v4** (günlük 3 xronoloji Bakı pəncərəsi, Çərşənbə = Məlumat Günü, Bazar = Həftəlik Hesabat), **hər hesabda max 1 hazır video** qaydası və **gündəlik liveness/qiymət dəyişikliyi** axınını işlədir. Lakin platformanın daxili AI Mərkəzi (**AI Qərargahı** — `mudir` və `analitika` agentləri) bu yeni sistemdən xəbərsizdir, sosial media mühəndisliyi üzrə dərin bilik bazasına malik deyil və söhbət zamanı yol xəritəsi və ya kokpit üzərində heç bir əməliyyat (tik qoyma, hədəf yeniləmə, avtomatik rejimi açıb-bağlama, render başlatma) icra edə bilmir.

Bu dizayn **AI Qərargahını** həm Bakı əmlak bazarı üçün tam təlimatlandırılmış **Sosial Media Ekspertinə**, həm də **Tapşırıq Kokpiti + Yol Xəritəsi** üzərində təhlükəsiz əməliyyat apara bilən interaktiv idarəetmə köməkçisinə çevirir.

## The Problem

1. **Kontekst Korluğu (Outdated Context):** `formatGrowthContextForAdvisor` (`web/lib/growth-roadmap.ts`) yalnız köhnə ümumi xülasə göndərir. Agent bugünkü 3 slotu (`suggested_draft` elanlarını, `window_label`-ları, `daily_ticks` vəziyyətini), Çərşənbə = Məlumat Günü / Bazar = Həftəlik Hesabat rejimini, `auto_render_enabled` statusunu və satılmış/qiyməti düşmüş elanları (`REMOVED_ON_BINA` / `PRICE_CHANGED`) görmür.
2. **İcra Gücünün Olmaması (Read-Only Chat):** `web/app/api/ai/copilot/route.ts` içindəki `action_payload` yalnız `OPEN_STAGE_CARD`, `UPDATE_LEAD_STAGE`, `DISPATCH_WHATSAPP` və `SAVE_INSIGHT` dəstəkləyir. İstifadəçi AI-a *"bugünkü @baku.serfeli.evler-i paylaşdım kimi qeyd et"*, *"həftəlik hədəfi 14 elə"*, *"avtomatik rejimi söndür"* və ya *"çatışmayan videonu düzəlt"* dedikdə sistem heç nə dəyişə bilmir.
3. **Dayaz Sosial Media Təlimatı (Shallow Domain Playbook):** Citadel araşdırmasında müəyyən edildiyi kimi, zəif chunk-lanmış RAG və ya ümumi prompt-lar real ekspert davranışı yaratmır. `analitika` və `mudir` personalarında (`web/lib/agent-personas.ts`) Instagram Reels vs TikTok alqoritm fizikası (watch time, completion, save rate, share power), 3-nişli auditoriya təmizliyi, 14 günlük soyuq start qaydaları, A/B hook/müddət qərar ağacı və "Satıldı / Qiymət Düşdü" sosial sübut strategiyası tam şəkildə yerləşdirilməyib.
4. **Model və Düşünmə Zəifliyi:** Analitika və strateji qərarlar üçün güclü model + strukturlaşdırılmış qərar çərçivəsi tələb olunur ki, cavablar səthi məsləhət yox, ölçülə bilən rəqəmlərə əsaslanan konkret addımlar olsun.

## Goals

*   **Tam Canlı Sistem Məlumatlılığı:** `analitika` və `mudir` agentləri hər söhbətdə bugünkü Kokpit slotlarını (hazır video və ya boş hesab), `daily_ticks` statusunu, `auto_render_enabled` vəziyyətini, Çərşənbə/Bazar rejimini və satılmış/endirimli elan xəbərdarlıqlarını tam və dəqiq görsün.
*   **Dərin Bakı Əmlak Sosial Media Playbook-u:** `web/lib/social-media-playbook.ts` (və `agent-personas.ts`) içində ətraflı, konkret qaydalara əsaslanan sosial media mühəndisliyi təlimatı (IG Reels vs TikTok metrikləri, 3 nişin ayrı saxlanması, soyuq start qaydaları, retention/hook diaqnostikası, Satıldı/Endirim komment strategiyası).
*   **Təhlükəsiz İdarəetmə Əməliyyatları:** İstifadəçi chat-da istədikdə AI müvafiq `action_payload` yaratsın (`TOGGLE_SLOT_TICK`, `UPDATE_GROWTH_CONFIG`, `TOGGLE_AUTO_RENDER`, `TRIGGER_MISSING_RENDERS`, `QUEUE_DISCOUNT_RERENDER`) və UI-da 1 kliklə təsdiq edilərək icra olunsun.
*   **Dəqiq Hesabatlılıq:** Agent heç vaxt olmayan funksiyanı və ya səhv rəqəmi uydurmasın — yalnız canlı bazadan gələn fakta əsaslansın (`verifyAgentResponseTruthfulness` ilə uyğun).

## Non-Goals

*   **Model Fine-Tuning Etməmək:** Qayda və rəqəmlər tez dəyişdiyi üçün Gemini modelini fine-tune etmirik; bütün bilik versiyalı TypeScript playbook + canlı Supabase konteksti ilə verilir.
*   **Xarici Vektor DB / PDF Chunking Əlavə Etməmək:** 850 simvolluq parçalama əvəzinə, sosial media qaydalarını bütöv, strukturlaşdırılmış sistem təlimatı kimi veririk.
*   **Təsdiqsiz Avtomatik DB Yazılışı Etməmək:** AI söhbət əsnasında istifadəçinin təsdiqi olmadan hədəfləri və ya worker ayarlarını səssizcə dəyişməməlidir (hər yazma əməliyyatı 1-klik təsdiq düyməsi ilə işləyir).

## Technical Plan

```
İstifadəçi ("bugünkü @baku.serfeli.evler-i paylaşdım qeyd et" / "niyə TikTok azdır?")
   │
   ▼
POST /api/ai/copilot (action: "agent_chat", agent_id: "analitika" | "mudir")
   ├──► 1. Live Context Builder:
   │      • loadAgencyGrowthRoadmap() -> todaySlots (suggested_draft, window_label, daily_ticks)
   │      • agency_settings.auto_render_enabled
   │      • listing_events (REMOVED_ON_BINA, PRICE_CHANGED on published listings)
   │      • formatGrowthContextForAdvisor() -> tam strukturlaşdırılmış mətn
   ├──► 2. Knowledge Injection:
   │      • web/lib/social-media-playbook.ts -> Bakı Əmlak Sosial Media Mühəndisliyi Playbook-u
   └──► 3. Gemini 3.8 Flash (thinking enabled):
          • Cavab (Azərbaycanca, fakta əsaslanan)
          • action_payload (TOGGLE_SLOT_TICK | TOGGLE_AUTO_RENDER | TRIGGER_MISSING_RENDERS | UPDATE_GROWTH_CONFIG | ...)
   │
   ▼
AI Qərargahı UI (CopilotHubDrawer / Chat):
   • Cavabı göstərir + 1-klik təsdiq düyməsi ("✓ Təsdiqlə və İcra Et")
   • Kliklənəndə: POST /api/pipeline/daily-auto və ya PUT /api/growth/roadmap -> Bazada saxlanır + router.refresh()
```

### 1. Sosial Media Mühəndisliyi Playbook-u (`web/lib/social-media-playbook.ts`)
- Bütöv, versiyalı TypeScript modulu olaraq `SOCIAL_MEDIA_ENGINEERING_PLAYBOOK` yaradılır və `buildAgentSystemInstruction` (`web/lib/agent-personas.ts`) daxilində `analitika` və `mudir` agentlərinə verilir.
- Məzmunu:
  - **Platforma Fizikası:** TikTok (ilk 2 san hook, 35%+ completion, share gücü, A/B sınaq meydançası) vs Instagram Reels (1.1–2.4% ER, Save/DM dəyəri, `100+` izləyicidə demoqrafiya açılışı, bio link tap konversiyası).
  - **3-Niş İzolyasiyası:** `@baku.serfeli.evler` (≤120k), `@bakuestate.official` (120k–250k), `@bakuestate.premium` (≥250k) — auditoriya qarışmaması, kirayə elanlarının kəsilməsi (`&leased=false`), 2+ saat pəncərə məsafəsi, TT→IG 60 dəq fərqi.
  - **Həftəlik Ritm & Resurs Qaydası:** Çərşənbə = Məlumat Günü (1 video, auto-render dayanır), Bazar = Həftəlik Hesabat & Format Qərarı, hər hesabda max 1 hazır video.
  - **Satıldı / Endirim Playbook-u:** `REMOVED_ON_BINA` zamanı videonu silməmək + pinlənmiş "Satılıb" kommenti; `PRICE_CHANGED` zamanı endirim videosu (`RERENDER`).

### 2. Canlı Kontekst Zənginləşdirilməsi (`web/lib/growth-roadmap.ts` + `web/app/api/ai/copilot/route.ts`)
- `formatGrowthContextForAdvisor(payload, extras?)` genişləndirilir:
  - Bugünkü Kokpit slotları (`account_handle`, `window_label`, `TT/IG saatları`, `suggested_draft #bina_id + qiymət`, `is_ticked`, `is_past_window`, `is_info_day`),
  - `auto_render_enabled`, `is_info_day_today`, `is_weekly_review_day`,
  - Aktiv `REMOVED_ON_BINA` və `PRICE_CHANGED` (published) xəbərdarlıqları.
- `copilot/route.ts` içində `agent_chat` sorğusu `agency_settings.auto_render_enabled` və son `listing_events`-i paralel oxuyub `formatGrowthContextForAdvisor`-a ötürür.

### 3. İdarəetmə Əməliyyatları (`action_payload`) & UI Təsdiq Düyməsi
- `AgentActionPayload` (`web/lib/ai-client.ts`) və `copilot/route.ts` JSON sxeminə 4 yeni təhlükəsiz əməliyyat əlavə olunur:
  1. `TOGGLE_SLOT_TICK`: `{ type: "TOGGLE_SLOT_TICK", date_baku, niche, account_handle, label }`
  2. `TOGGLE_AUTO_RENDER`: `{ type: "TOGGLE_AUTO_RENDER", enabled, label }`
  3. `TRIGGER_MISSING_RENDERS`: `{ type: "TRIGGER_MISSING_RENDERS", label }`
  4. `UPDATE_GROWTH_CONFIG`: `{ type: "UPDATE_GROWTH_CONFIG", weekly_video_target?, monthly_view_target?, monthly_lead_target?, daily_listing_cap_override?, label }`
- Chat UI-da (`CopilotHubDrawer` / `AgentActionCard`) bu əməliyyatlar 1 kliklik təsdiq düyməsi kimi göstərilir və müvafiq mövcud endpoint-ləri (`/api/pipeline/daily-auto`, `/api/growth/roadmap`) çağıraraq `router.refresh()` edir.

### 4. Model Gücləndirilməsi (`web/lib/agent-personas.ts`)
- `analitika` personasının `defaultModel`-i `gemini-3.8-flash` və `thinkingLevel: "low"` olaraq təsdiqlənir ki, sosial media diaqnostikası və plan dəyişiklikləri dayaz olmasın.

## Alternatives Considered

1. **Vektor DB / PDF Chunking RAG (850 simvolluq parçalar)**
   - *Rejected by author:* Citadel araşdırmasında sübut olunduğu kimi, sosial media və satış qaydalarını kiçik parçalara bölmək modelin bütöv konteksti itirməsinə, zəif modeldə səthi cavablara və əlavə DB/embedding xərclərinə səbəb olur. Bizim sosial media playbook-umuz ~3–4 KB strukturlaşdırılmış mətn olduğu üçün bütöv şəkildə `systemInstruction` içində verilməsi həm daha dəqiq, həm 0 əlavə gecikməlidir.
2. **Gemini Model Fine-Tuning**
   - *Rejected by author:* Fine-tuning faktiki qaydaları və dinamik rəqəmləri tez unudur, hallüsinasiya riskini artırır və hər yeni qayda dəyişikliyində (məsələn, Çərşənbə Məlumat Günü və ya yeni IG metrikası) modeli sıfırdan öyrətmək tələb olunur.
3. **Təsdiqsiz Avtomatik DB Yazılışı (AI-ın birbaşa söhbət əsnasında bazanı dəyişməsi)**
   - *Rejected by author:* İstifadəçi təsadüfən *"hədəfi 14 eləsək necə olar?"* kimi sual verdikdə AI-ın bazanı səssizcə dəyişməsi təhlükəlidir. `action_payload` + 1 kliklə təsdiq düyməsi həm sürətli, həm tam nəzarətli icra verir.

## Risks & Mitigations

*   **Prompt Şişməsi (Token Budget):** Playbook mətninin həddən artıq uzanması cavab sürətini və xərcini artıra bilər. *Mitigasiya:* Playbook sıx, qayda-əsaslı (bullet/formula formatında, ~3,000–4,000 simvol) saxlanılır və yalnız `analitika` / `mudir` agentlərinə əlavə olunur (`musteri_psixologiyasi`-nı ağırlaşdırmır).
*   **Yanlış `action_payload` Parametrləri:** LLM bəzən `date_baku` və ya `niche` dəyərini səhv formatda verə bilər. *Mitigasiya:* `copilot/route.ts` və `/api/pipeline/daily-auto` server tərəfdə `date_baku` (`YYYY-MM-DD`) və `niche` (`AFFORDABLE | GENERAL | LUXURY`) dəyərlərini sərt yoxlayır (fail-closed) və yalnız təsdiq klikindən sonra icra edir.

## Detailed Implementation

1. **`web/lib/social-media-playbook.ts` (New)**
   - **What:** `SOCIAL_MEDIA_ENGINEERING_PLAYBOOK` sabitini və `buildSocialMediaPlaybookContext()` helper-ini yaradır.
   - **Why:** TikTok vs Instagram Reels alqoritm fizikası (watch time, completion, save rate, share gücü), 3-niş auditoriya ayrımı, Çərşənbə Məlumat Günü / Bazar Həftəlik Hesabat ritmi, 14 günlük soyuq start qaydaları, A/B hook/müddət diaqnostikası və Satıldı/Qiymət Düşdü komment-render strategiyasını bütöv, parçalanmamış bilik bazası kimi saxlayır.

2. **`web/lib/agent-personas.ts` (Modified)**
   - **What:** `analitika` və `mudir` `systemPrompt` / `buildAgentSystemInstruction` içinə `SOCIAL_MEDIA_ENGINEERING_PLAYBOOK`-u əlavə edir; `analitika` personasının `defaultModel`-ini `gemini-3.8-flash`, `thinkingLevel`-ini `"low"` təsdiqləyir.
   - **Why:** Citadel araşdırmasına uyğun olaraq sosial media ekspertinin zəif/səthi model və dayaz kontekst problemini aradan qaldırır.

3. **`web/lib/growth-roadmap.ts` (Modified)**
   - **What:** `formatGrowthContextForAdvisor(payload, extras?)` funksiyasını yeniləyir: bugünkü 3 Kokpit slotu (`account_handle`, `window_label`, `TT/IG saatları`, `suggested_draft #bina_id`, `is_ticked`, `is_past_window`, `is_info_day`), `auto_render_enabled`, `is_info_day_today`, `is_weekly_review_day` və `REMOVED_ON_BINA` / `PRICE_CHANGED` xəbərdarlıqlarını kompakt strukturlaşdırılmış mətnə çevirir.
   - **Why:** AI Qərargahının söhbət əsnasında bugünkü Kokpit və Yol Xəritəsi vəziyyətini 100% dəqiq görməsini təmin edir.

4. **`web/lib/ai-client.ts` (Modified)**
   - **What:** `AgentActionPayload` union tipinə `TOGGLE_SLOT_TICK`, `TOGGLE_AUTO_RENDER`, `TRIGGER_MISSING_RENDERS` və `UPDATE_GROWTH_CONFIG` növlərini əlavə edir.
   - **Why:** Client UI və `/api/ai/copilot` arasında type-safe 1-klik təsdiq kartlarını təmin edir.

5. **`web/app/api/ai/copilot/route.ts` (Modified)**
   - **What:** `agent_chat` axınında `agency_settings.auto_render_enabled` və son `listing_events` (`REMOVED_ON_BINA`, `PRICE_CHANGED`) sətirlərini oxuyub `formatGrowthContextForAdvisor`-a ötürür; prompt JSON sxeminə və server-side sanitizasiyaya 4 yeni `action_payload` tipini (`TOGGLE_SLOT_TICK`, `TOGGLE_AUTO_RENDER`, `TRIGGER_MISSING_RENDERS`, `UPDATE_GROWTH_CONFIG`) əlavə edir.
   - **Why:** İstifadəçi söhbətdə kokpit və ya yol xəritəsi dəyişikliyi istədikdə AI-ın düzgün, təhlükəsiz əməliyyat kartı qaytarması üçün.

6. **`web/components/hub/CopilotHubDrawer.tsx` (Modified)**
   - **What:** Agent mesajlarında yeni 4 `action_payload` növü üçün 1-klik icra düyməsi əlavə edir (`POST /api/pipeline/daily-auto` və ya `PUT /api/growth/roadmap` çağırışı + `router.refresh()` + təsdiq mesajı).
   - **Why:** İstifadəçinin AI ilə danışaraq birbaşa chat içindən tik qoyması, hədəf dəyişməsi və ya avtomatik rejimi idarə etməsi üçün.

7. **`web/__tests__/growth-roadmap.test.tsx` & `web/__tests__/copilot-roadmap-actions.test.ts` (Modified / New)**
   - **What:** `formatGrowthContextForAdvisor`-un bugünkü Kokpit slotlarını, `daily_ticks`-i, `auto_render_enabled`-i və Çərşənbə/Bazar bayraqlarını çıxardığını, eləcə də `SOCIAL_MEDIA_ENGINEERING_PLAYBOOK`-un `analitika` təlimatına düşdüyünü test edir.
   - **Why:** Daxili AI-ın yol xəritəsi və sosial media biliklərini itirməməsini avtomatik testlə qorumaq üçün.

## Verification Plan

*   `npx tsc --noEmit` (`web/`): Sıfır TypeScript xətası.
*   `npx vitest run` (`web/`): Bütün yeni və mövcud testlərin (`growth-roadmap.test.tsx`, `copilot-roadmap-actions.test.ts`, `sync-instagram.test.ts`, `sync-tiktok.test.ts`) keçməsi.
*   `npm run build` (`web/`): Next.js production build-in xətasız tamamlanması.
*   Canlı yoxlama: Vercel production deploy-dan sonra AI Qərargahında `Analitika` agentinə bugünkü slotlar və hədəf dəyişikliyi sorğusu göndərilməsi.
