# BakuEstate-AI Yol Xəritəsi UI/UX Yenidən Dizaynı (v3 — Sintez)

*   **Author:** fxbluster
*   **Status:** Implemented (In Production)
*   **Date:** 2026-12-13

--------------------------------------------------------------------------------

## Overview

`Yol Xəritəsi` paneli (`web/components/GrowthRoadmapPanel.tsx`) hazırda sosial media analitikasını ağır, rəsmi və cədvəl tipli kartlar şəklində göstərir. Bu dizayn sənədi həmin paneli **Sintez** yanaşması ilə yenidən qurmağı hədəfləyir: yuxarıda tək bir aydın **"Növbəti Addım"** hero kartı və həftəlik/aylıq hədəf üzükləri (rings), ortada sadə insan dilində məsləhətlər və üfüqi 7 günlük timeline, arxa planda isə istəyə bağlı açılan texniki detallar.

## The Problem

1. **Qərar yorğunluğu və rəsmi dil:** İstifadəçi səhifəni açanda dərhal nə etməli olduğunu görmür; əvəzində `Bayesian [0–100]`, `Cold-start prior ağırlıqlı`, `ER%`, `Share Rate` kimi akademik ifadələr və uzun mətn siyahıları ilə qarşılaşır.
2. **Vizual monotonluq:** 6 kanal balansı, 6 saat siyahısı, 3 diaqnostika kartı və 7 günlük plan hamısı eyni tünd kart üslubunda şaquli düzülüb — vizual iyerarxiya və oxunma rahatlığı zəifdir.
3. **Motivasiya əskikliyi:** Gündəlik davamlılıq (streak), qısa irəliləyiş hissi, vizual hədəf üzükləri və canlı, maraqlı mikro-kopi olmadığı üçün panel gündəlik iş alətindən çox quru hesabat kimi hiss olunur.

## Goals

*   **5 Saniyəlik Aydınlıq:** İstifadəçi səhifəni açan kimi ilk 5 saniyədə bu gün saat neçədə, hansı hesaba, nə paylaşmalı olduğunu tək hero kartdan görsün.
*   **İnsan Dili & Əyləncəli İnterfeys:** Akademik terminləri sadə Azərbaycan dilində qısa, canlı ifadələrlə əvəz etmək; hədəf üzükləri (rings), seriya (streak) göstəricisi və `Faza 1–4` irəliləyiş vizualizasiyası əlavə etmək.
*   **Səliqəli İyerarxiya (Progressive Disclosure):** Əsas ekranda yalnız vacib olanlar (Hero Missiya + Hədəf Üzükləri + Sadə Məsləhətlər + 7 Günlük Timeline) görünsün; Bayesian saatlar, 6 kanal matrisi, ətraflı A/B cədvəlləri və hədəf ayarları isə səliqəli açılıb-bağlanan **"Texniki Detallar & Ayarlar"** bölməsində qalsın.
*   **Sıfır Backend Riski:** Mövcud `GrowthRoadmapPayload` API (`PUT /api/growth/roadmap` və `loadAgencyGrowthRoadmap`) kontraktını pozmadan işləmək.

## Non-Goals

*   Backend Bayesian alqoritmini və ya Supabase DB sxemini sıfırdan dəyişdirmək (yalnız mövcud `publishedRows` tarixlərindən pure-TS `streak_days` hesablanır).
*   `Analitika` tabındakı `Top Video Reytinqi` və `Canlı Sosial Şərhlər` bölmələrini yenidən yazmaq (fokus yalnız `Yol Xəritəsi` panelidir).
*   Yeni xarici UI kitabxanaları (məsələn, Recharts, Framer Motion) əlavə etmək; mövcud Tailwind CSS + saf SVG + Lucide ikonları ilə qurmaq.

## Open Questions

*   Qeyd: Əvvəlki açıq suallar (pure-TS `streak_days` hesabı və mobil/masaüstü 7 günlük timeline responsive davranışı) aşağıdakı **Technical Plan** bölməsində qətiləşdirilmişdir. Hazırda açıq sual yoxdur.

## Critical User Journeys (CUJs)

### CUJ 1: Gündəlik Operator Səhər Baxışı
*   **Given**: İstifadəçi `/analytics` səhifəsində `Yol Xəritəsi` tabını açır.
*   **When**: Səhifə yüklənir.
*   **Then**: Üst hissədə bugünkü əsas missiya (məsələn, `"Bu gün 21:00 — @baku.serfeli.evler"`), platforma nişanları və `/listings` keçidi, yanında 3 rəngli hədəf üzüyü və aktiv seriya görünür; texniki rəqəmlər ekranı doldurmur.

### CUJ 2: AI Məsləhətini Başa Düşmək və Tətbiq Etmək
*   **Given**: Sistemdə `2` paylaşım var, TikTok IG-dən `2x+` güclüdür və `0` lead var.
*   **When**: İstifadəçi "Sistem Məsləhəti" kartlarına baxır.
*   **Then**: Mövcud `diagnostics` kartları rəng kodlu bloklar və sürətli `/listings` keçid linki ilə birlikdə görünür, əlavə olaraq `Qalib Hook` / `Qalib Müddət` nişanları göstərilir.

### CUJ 3: Texniki Detalları və Ayarları Yoxlamaq
*   **Given**: `ADMIN` və ya `SMM` rolundakı istifadəçi 6 kanalın balansını, Bayesian saat xallarını və ya hədəf rəqəmlərini dəyişmək istəyir.
*   **When**: **"Texniki Detallar & Ayarlar"** düyməsinə klikləyir.
*   **Then**: Səliqəli şəkildə 6 kanal matrisi, saat cədvəli, ətraflı A/B cədvəlləri və `PUT /api/growth/roadmap` hədəf tənzimləmə formu açılır.

## Technical Plan (Architecture)

Yenidən dizayn mövcud `GrowthRoadmapPayload` data kontraktını və stateless `growth-roadmap.ts` mühərrikini qoruyur, əsas dəyişikliyi təqdimat qatında (`GrowthRoadmapPanel.tsx`) və yüngül `streak_days` hesablamasında aparır.

```text
Supabase (publications, agency_settings, buyer_leads)
        │
        ▼  loadAgencyGrowthRoadmap() [server]
GrowthRoadmapPayload (+ milestones.streak_days)
        │
        ▼  initialRoadmap props / PUT /api/growth/roadmap (ADMIN || SMM)
GrowthRoadmapPanel.tsx (Sintez 4-Qatlı Layout)
  ├── 1. Hero "Növbəti Missiya" + 3 SVG Hədəf Üzüyü + Seriya + Faza 1–4
  ├── 2. Diaqnostika Məsləhət Kartları + IG/TikTok Sağlamlıq & A/B Nişanları
  ├── 3. 7 Günlük İnteraktiv Timeline (date_baku üzrə qruplaşdırılmış)
  └── 4. [Bağlı Default] "Texniki Detallar & Ayarlar" (6 Kanal, Saatlar, A/B Detal, Form)
```

### Əsas Texniki Qərarlar

1. **Sıfır-Miqrasiyalı Seriya (`streak_days`) Hesabı:**
    *   `web/lib/types.ts` daxilində `GrowthRoadmapPayload["milestones"]` obyektinə optional `streak_days?: number` əlavə edilir.
    *   `web/lib/growth-roadmap.ts` daxilində `computePostingStreak(publishedDatesBaku: Iterable<string>, bakuToday: string): number` pure funksiyası əlavə edilir.
    *   `buildGrowthRoadmapPayload` mövcud `publishedRows` dövrəsi daxilində bütün etibarlı `PUBLISHED` sətirlərdən `getBakuDateParts(dt).date_baku` tarixlərini toplayıb `computePostingStreak`-ə ötürür (30 günlə məhdudlaşdırılmır).
    *   `computePostingStreak` yalnız valid `YYYY-MM-DD` və `<= bakuToday` tarixlərini qəbul edir (gələcək və ya səhv tarixləri iqnor edir, eyni gündəki çoxlu paylaşımları təkrarsızlaşdırır). Əgər `bakuToday` mövcuddursa ondan, yoxdursa `addDaysToBakuDate(bakuToday, -1)`-dən geriyə ardıcıl günləri sayır; hər ikisi yoxdursa `0` qaytarır.

2. **Komponent Strukturunun Bölünməsi (4 Qat):**
    *   **Qat 1 (Hero Missiya & SVG Hədəf Üzükləri):**
        *   Sol tərəfdə `today_next_slot` əsasında tək iri missiya kartı: `today_next_slot` mövcuddursa saat (`time_baku`), hesab (`account_handle`), qalan/tamamlanmış platformalar (`platforms_remaining`, `platforms_completed`) və `/listings` keçidi (`needs_draft === true` olduqda `"Elanlardan video hazırla →"`, əks halda `"Hazır videonu aç →"`). `today_next_slot === null` olduqda `"Bu günün planı tamamlandı!"` təbrik kartı + `/listings` keçidi göstərilir.
        *   Sağ tərəfdə 3 saf SVG dairəvi proqres üzüyü (`r = 28`, `strokeWidth = 6`, `pct = clamp((actual / Math.max(1, target)) * 100, 0, 100)` — mərkəzdə `actual/target`, məsələn `1/7`, `486/10K`, `0/5`). Yanında `streak_days` nişanı (`0` olduqda `"Seriya: 0 gün • Bu gün başla"`, `> 0` olduqda `"🔥 X gün seriya"`) və bütün 4 fazanı (`WARMUP_14D`, `CONSISTENCY_30D`, `SCALE_60D`, `FUNNEL_90D` — `Faza 1–4`) əks etdirən kompakt Faza bar-ı.
    *   **Qat 2 (Sadə Məsləhətlər & Platforma Sağlamlığı):**
        *   `computeSocialDiagnostics` çıxışları `growth-roadmap.ts`-də olduğu kimi saxlanılır; UI-da rəng kodlu məsləhət kartları və hər kartın altında `/listings` sürətli keçid linki göstərilir.
        *   `engagement_health` (`IG Reels ER%`, `TikTok ER%`, `Paylaşım Nisbəti`) kompakt vizual bar-larla, `ab_summary` qalibləri (`Qalib Hook`, `Qalib Müddət`) isə üst nişanlarla göstərilir. Ətraflı `hook_breakdown` və `duration_breakdown` cədvəlləri Qat 4-ə keçirilir.
    *   **Qat 3 (7 Günlük İnteraktiv Timeline):**
        *   `rolling_7d_slots` `date_baku` üzrə 7 gün qrupuna (`baku_today` + növbəti 6 gün) yığılır; əgər `baku_today` üçün `remaining_today_listings === 0` isə həmin gün `"Tamamlanıb"` kartı kimi göstərilir. `rolling_7d_slots` tam boş olduqda belə 7 günlük boş/tamamlanmış zolaq qorunur.
        *   Responsive layout: mobildə (`< md`) `flex overflow-x-auto snap-x`, masaüstündə (`md+`) `md:grid md:grid-cols-7`.
        *   Rəng kodlaması `slot.niche` üzrə aparılır (`AFFORDABLE` → zümrüd, `GENERAL` → göy, `LUXURY` → qızılı), hardcoded handle sətirlərindən asılı olmur.
        *   `selectedDate` default olaraq `roadmap.baku_today` olur (eyni günə yenidən kliklədikdə `null`-a çevrilir). Seçilmiş günün altında həmin gündəki bütün slotlar (1-dən çox olsa belə) göstərilir. `onRoadmapUpdated` işə düşəndə `selectedDate` yeni `next.baku_today`-a sinxronlaşdırılır.
    *   **Qat 4 (Texniki Detallar & Ayarlar Accordion):**
        *   Toggle düyməsinin adı bütün sənəd və UI-da **"Texniki Detallar & Ayarlar"** olaraq standartlaşdırılır (`isDetailsOpen = false` default, şərti render `{isDetailsOpen && (...)}`).
        *   İçərisində: `6 Kanal Balansı`, `Ən Güclü Bakı Saatları` (Bayesian xallar), ətraflı `Hook / Xronometraj Performansı` cədvəlləri və `canEdit` (`memberRole === "ADMIN" || memberRole === "SMM"`) üçün `PUT /api/growth/roadmap` hədəf tənzimləmə formu yerləşir.

3. **CSS & Performans:**
    *   Xarici chart və ya animasiya kitabxanası əlavə edilmir; SVG `stroke-dasharray` / `stroke-dashoffset` üzükləri və Tailwind CSS transition-ları ilə sıfır bundle artımı təmin olunur.

## Alternatives Considered

### Alternative A: Tam Oyunlaşdırılmış "XP & Leaderboard" (Duolingo-First)
*   **Pros:** Maksimal vizual dinamika, XP xalları, gündəlik tapşırıq zəncirləri və səviyyə qrafikləri.
*   **Cons:** B2B əmlak CRM-i daxilində həddindən artıq oyuncaq təsiri bağışlayır, əsas məqsəd olan "saat neçədə hansı hesaba paylaşım edim" sualını arxa plana ata bilir və əlavə state/XP sxemi tələb edir.
*   **Reason for Rejection:** B2B operator fokusunu qorumaq və əlavə XP verilənlər bazası sxemi/state idarəetməsi yaratmamaq üçün rədd edildi; Sintez yanaşması peşəkarlıqla motivasiya elementlərini balanslaşdırır.

### Alternative B: Xarici Chart/Animasiya Kitabxanası (Recharts / Framer Motion) + DB Streak Cədvəli
*   **Pros:** Hazır animasiya komponentləri və tarixçənin verilənlər bazasında ayrıca cədvəldə saxlanması.
*   **Cons:** Next.js bundle ölçüsünü böyüdür, SSR/hydration testlərini (`happy-dom` / Vitest) ağırlaşdırır və sadə seriya göstəricisi üçün lazımsız Supabase miqrasiyası tələb edir.
*   **Reason for Rejection:** Mövcud Tailwind CSS + saf SVG üzükləri və `publications.published_at` üzərindən pure-TS `streak_days` hesabı sıfır asılılıq və sıfır miqrasiya ilə eyni nəticəni verir.

## Risks & Mitigations

*   **Ayarlar Formunun Gizli Qalması (Discoverability):** `PUT /api/growth/roadmap` formu default bağlı olan Qat 4 daxilindədir. *Mitiqasiya:* Header-də və ya Qat 1-də aydın **"Texniki Detallar & Ayarlar"** düyməsi və `ADMIN / SMM` üçün kiçik ayar ikonu saxlanılır.
*   **`Asia/Baku` (`UTC+4`) vs Brauzer Lokal Saat Fərqi (Hydration):** Server və klient fərqli saat qurşağında render edə bilər. *Mitiqasiya:* Bütün tarix və seriya hesablamaları serverdə `Asia/Baku` (`baku_today`) ilə hesablanıb `GrowthRoadmapPayload` içində gəlir; UI brauzerin `new Date()`-indən asılı olmur.
*   **`streak_days` Keçmiş Tarixçə Məhdudiyyəti:** Əgər gələcəkdə `publications` sorğusu tarix limiti ilə kəsilərsə seriya yarımçıq hesablana bilər. *Mitiqasiya:* `loadAgencyGrowthRoadmap` hazırda tarix filtri olmadan bütün `PUBLISHED` sətirləri çəkir və `computePostingStreak` bütün `publishedRows` üzərindən işləyir.
*   **Rol İcazəsi Sərhədi:** Yalnız `ADMIN` və `SMM` ayarları dəyişə bilməlidir. *Mitiqasiya:* UI-da `canEdit = memberRole === "ADMIN" || memberRole === "SMM"`, backend-də isə `PUT /api/growth/roadmap` RBAC yoxlaması qorunur.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Faza 1: Data Kontraktı & Pure-TS Seriya Mühərriki
*Checkpoint 1:* `cd web && npx tsc --noEmit` və `computePostingStreak` unit testləri keçməlidir.

#### 1. `web/lib/types.ts` (Modify)
*   **Type / Scope**: TypeScript Type Definitions
*   **Proposed Changes**: `GrowthRoadmapPayload["milestones"]` interfeysinə optional `streak_days?: number` sahəsini əlavə etmək.

#### 2. `web/lib/growth-roadmap.ts` (Modify)
*   **Type / Scope**: Pure TypeScript Roadmap Engine
*   **Proposed Changes**: `computePostingStreak(publishedDatesBaku: Iterable<string>, bakuToday: string): number` pure funksiyasını əlavə etmək (valid `YYYY-MM-DD`, `<= bakuToday`, duplikatları silmə, bugün yoxdursa dünəndən sayma). `buildGrowthRoadmapPayload` içində `publishedRows` üzərindən `pBaku.date_baku` toplayıb `milestones.streak_days` qaytarmaq.

### Faza 2: Sintez 4-Qatlı UI & Testlərin Yenilənməsi
*Checkpoint 2:* `npx tsc --noEmit` və bütün Vitest komponent testləri keçməlidir.

#### 3. `web/components/GrowthRoadmapPanel.tsx` (Modify)
*   **Type / Scope**: React Client Component (Sintez UI)
*   **Proposed Changes**:
    *   **Qat 1:** Hero "Növbəti Missiya" kartı (`today_next_slot` vs `null` təbrik + `/listings` linkləri) + 3 saf SVG üzük (`r=28`, `0..100%` clamp, `Math.max(1, target)`) + `streak_days` nişanı + `Faza 1–4` bar-ı.
    *   **Qat 2:** Rəng kodlu diaqnostika məsləhət kartları (`/listings` linki ilə), `IG vs TikTok` sağlamlıq bar-ları, `Qalib Hook / Müddət` nişanları.
    *   **Qat 3:** `date_baku` üzrə qruplaşdırılmış 7 günlük timeline (`flex overflow-x-auto snap-x md:grid md:grid-cols-7`), `slot.niche` rəngləri, `selectedDate` (`baku_today` default, kliklə toggle, `onRoadmapUpdated` zamanı reset).
    *   **Qat 4:** `isDetailsOpen = false` default olan **"Texniki Detallar & Ayarlar"** accordion-u (`6 Kanal Balansı`, `Ən Güclü Bakı Saatları`, `Hook / Xronometraj Performansı`, `ADMIN / SMM` üçün `PUT /api/growth/roadmap` formu).

#### 4. `web/__tests__/growth-roadmap.test.tsx` (Modify)
*   **Type / Scope**: Vitest Unit & Component Tests
*   **Proposed Changes**:
    *   **Mövcud testlərin yenilənməsi:** `6 Kanal Balansı` assertion-dan əvvəl `"Texniki Detallar & Ayarlar"` düyməsinə klik əlavə etmək; yenilənmiş Qat 2/3 başlıqlarına uyğunlaşdırmaq.
    *   **Yeni testlər:** `computePostingStreak` (boş input, səhv/gələcək tarixlər, eyni gündə çoxlu paylaşım, `UTC` gecəyarısı keçidi, dünən aktiv + bugün boş, 2 günlük fasilə `0`); `GrowthRoadmapPanel` (`today_next_slot === null`, `needs_draft` true/false, `BROKER` rolunda formun gizlənməsi, SVG `>100%` clamp, timeline gün seçimi).

### Verification Plan

*   **Compilation/Build:** `cd web && npx tsc --noEmit` (0 xəta).
*   **Unit Tests:** `cd web && npx vitest run __tests__/growth-roadmap.test.tsx` (bütün unit və komponent testləri keçməlidir).
*   **E2E/Visual Check:** Vercel production deploy sonrası `/analytics` (`Yol Xəritəsi` tabı) səhifəsində konsol xətası (`0`), şəbəkə xətası (`0`) və `375px` mobil / `1280px` masaüstü görünüşün brauzer yoxlaması.

--------------------------------------------------------------------------------

*Drafted with EGM*
