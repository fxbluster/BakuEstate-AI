# BakuEstate-AI Yol Xəritəsi & Gündəlik İdarəetmə Sistemi (v4 — Təmiz Hibrid)

*   **Author:** fxbluster
*   **Status:** Implemented (In Production)
*   **Date:** 2026-12-13

--------------------------------------------------------------------------------

## Overview

Bu sənəd `Yol Xəritəsi` sisteminin (`web/lib/growth-roadmap.ts`, `web/lib/growth-roadmap-server.ts`, `web/components/GrowthRoadmapPanel.tsx`) sıfırdan təmizlənməsi və yenidən qurulması üçündür. Məqsəd operatora qarışıq qrafik və təkrarlanan qutular göstərmək əvəzinə, **hibrid tək-ekranlı idarəetmə** verməkdir: solda **"Bugünkü 3 Hesab Sırası"** (hər hesab üçün 1 konkret hazır video və 1-klik əməliyyat), sağda **"Canlı Öyrənən Statistika & Qısa Rəy"**, altda isə yığcam 7 günlük önizləmə və gizli texniki ayarlar.

## The Problem

1. **Eyni hesaba gündə 2 dəfə slot yazılması:** Hazırkı `buildGrowthRoadmapPayload` alqoritmi həftəlik paylaşım sayına görə balanslaşdırma edərkən 1 günün içində eyni hesaba (`@baku.serfeli.evler`) 2 dəfə slot yazır, `@bakuestate.official`-ı isə boş buraxır.
2. **Saatların üst-üstə düşməsi və sırasızlıq:** Eyni günün 3 slotu `20:00`, `20:15`, `19:00` kimi xronoloji olmayan və aralarında cəmi `15 dəqiqə` olan saatlara düşür.
3. **Əlçatmazlıq (Dead-end UX):** Sistem "saat 20:00-da `@baku.serfeli.evler`-də paylaş" deyir, amma həmin hesab üçün hazır olan konkret videonu (`#bina_id`, şəkil, ad, qiymət) göstərmir — operator `/listings`-ə keçib əl ilə axtarmağa məcbur qalır.
4. **Həddindən artıq qutu və təkrarçılıq:** Eyni məlumat həm Hero-da, həm 7 günlük kartlarda, həm də alt siyahıda təkrarlanır; 5 rəngli diaqnostika kartı isə ekranı xəta səhifəsi kimi ağırlaşdırır.
5. **Arxa plan statistikası ilə tövsiyə qopuğu:** Həftənin gün tipi (`WEEKDAY`, `FRIDAY`, `SATURDAY`, `SUNDAY`) + kanal + niş üzrə öyrənilən statistika konkret olaraq *hansı saatda, hansı hazır videonun* çıxarılacağına birbaşa bağlanmayıb.

## Goals

*   **1 Hesab = Gündə 1 Dəfə (Qəti Qayda):** Günlük 3 video limiti olduqda sistem **hər gün 3 ayrı hesabın hər birinə düz 1 slot** (`@baku.serfeli.evler`, `@bakuestate.official`, `@bakuestate.premium`) ayırmalıdır; eyni günə eyni hesabdan 2 slot düşməməlidir.
*   **3 Ayrı, Ardıcıl Bakı Pəncərəsi:** Hər günün 3 slotu xronoloji sıralanmalı və aralarında ən azı **2 saat fərq** olmalıdır (məs. Bazar: `10:30` Səhər, `13:30` Günorta, `20:00` Axşam; Həftəiçi: `12:45` Günorta, `18:30` Axşamüstü, `20:30` Axşam).
*   **Birbaşa Hazır Video & 1-Klik Keçid:** Hər bugünkü slotun yanında sistem bazadan (`listings` + `render_versions`) həmin nişə uyğun ən yaxşı hazır videonu (`bina_id`, başlıq, qiymət, əsas şəkil) göstərir və birbaşa `[Videoya Bax]` (`/listings/<bina_id>`) düyməsi verir; hazır video yoxdursa `[Elan Seç]` (`/listings?niche=...`) verir.
*   **Sakit, Təkrarsız Ekran:** Eyni məlumat iki yerdə göstərilmir; ekranda maksimum **2 qısa məsləhət** çıxır; texniki cədvəllər və hədəf formu default bağlı olan **"Texniki Detallar & Ayarlar"** bölməsində saxlanılır.
*   **Arxa Plan Öyrənməsi (24/7 Bulud):** Mövcud `social-sync` bulud cron-unun topladığı `avg_watch_sec`, `reach_count`, `saves_count`, `shares_count` və `follower_count` datası niş + gün tipi + platforma üzrə öyrənərək növbəti günlərin saat sırasını avtomatik tənzimləyir.

## Non-Goals

*   TikTok və ya Instagram-a avtomatik video paylaşan bot yazmaq (paylaşım operator tərəfindən native/manual edilir, statistikalar 24/7 avtomatik çəkilir).
*   Yeni verilənlər bazası cədvəlləri yaratmaq (mövcud `publications`, `listings`, `render_versions`, `agency_settings`, `buyer_leads` cədvəllərindən istifadə olunur).
*   `ListingsClient` və ya `ListingDetailClient` səhifələrini sıfırdan yenidən yazmaq (yalnız `/listings?niche=...` URL filtrinin oxunması əlavə edilir).

## Critical User Journeys (CUJs)

### CUJ 1: Operator Səhər Sistemi Açır və 3 İşini Görür
*   **Given**: Operator `/analytics?tab=roadmap` səhifəsini açır; bu gün Bazar günüdür və bazada `@baku.serfeli.evler` üçün 1 hazır video (`#6690123`) var, digər 2 hesabda isə hələ hazır video yoxdur.
*   **When**: Səhifə yüklənir.
*   **Then**: Sol tərəfdə xronoloji ardıcıl **"Bugünkü 3 Video"** görünür:
    1. `10:30` (TT `10:30` / IG `11:30`) — `@baku.serfeli.evler` — **`#6690123` hazırdır** (`[Videoya Bax →]`).
    2. `13:30` (TT `13:30` / IG `14:30`) — `@bakuestate.official` — *Hazır video yoxdur* (`[Elan Seç → /listings?niche=GENERAL]`).
    3. `20:00` (TT `20:00` / IG `21:00`) — `@bakuestate.premium` — *Hazır video yoxdur* (`[Elan Seç → /listings?niche=LUXURY]`).
    Heç bir hesab təkrarlanmır və saatlar üst-üstə düşmür.

### CUJ 2: Sağ Paneldə Qısa Statistika və Tək Bələdçi Rəyi
*   **Given**: IG-də `#6688946` videosunun orta izləməsi `6.8s`, TikTok-da 1 izləyici var.
*   **When**: Operator sağ tərəfə baxır.
*   **Then**: 3 hədəf üzüyü (`1/21`, `489/10K`, `0/5`), 6 kanalın izləyici cəmi və ən vacib **1–2 qısa məsləhət** görünür — 5 rəngli qutu ekranı doldurmur.

### CUJ 3: Həftəlik Önizləmə və `/listings?niche=...` Sürətli Filtr
*   **Given**: Operator `Elan Seç →` düyməsinə basır.
*   **When**: `/listings?niche=LUXURY` açılır.
*   **Then**: Siyahı avtomatik `LUXURY` (`@bakuestate.premium`) nişinə filtrlənmiş açılır ki, operator birbaşa doğru elandan video hazırlasın.

## Technical Plan (Architecture)

```text
Supabase (publications, listings + render_versions, agency_settings, buyer_leads)
        │
        ▼  loadAgencyGrowthRoadmap() [server]
  • readyDraftItemByNiche (hər niş üçün ən yeni COMPLETED video: bina_id, title, price, photo)
  • 4 Gün Tipi × 3 Ayrı Bakı Pəncərəsi (1 Hesab = Gündə 1 Slot, min 2 saat fərq)
        │
        ▼  GrowthRoadmapPayload
GrowthRoadmapPanel.tsx (Təmiz Hibrid Cockpit)
  ├── Sol (7/12): "Bugünkü 3 Video" (xronoloji 3 hesab × hazır video kartı / /listings?niche=...)
  ├── Sağ (5/12): 3 SVG Üzük + Seriya + Faza 1–4 + Max 2 Qısa Məsləhət + 6 Kanal İzləyici
  └── Alt: Yığcam 7 Günlük Önizləmə + [Bağlı Default] "Texniki Detallar & Ayarlar"
```

### Əsas Texniki Qərarlar

1. **1 Hesab = Gündə 1 Slot + 3 Ardıcıl Bakı Pəncərəsi (`web/lib/growth-roadmap.ts`):**
    *   `DAY_WINDOWS` cədvəli hər gün tipi üçün 3 ayrı, üst-üstə düşməyən pəncərə təyin edir (`window_label`: `"Səhər"` / `"Günorta"` / `"Axşamüstü"` / `"Axşam"`):
        *   `SUNDAY`: Pəncərə 1 (`10:30` TT / `11:30` IG), Pəncərə 2 (`13:30` TT / `14:30` IG), Pəncərə 3 (`20:00` TT / `21:00` IG).
        *   `SATURDAY`: Pəncərə 1 (`11:00` TT / `12:00` IG), Pəncərə 2 (`14:00` TT / `15:00` IG), Pəncərə 3 (`20:00` TT / `21:00` IG).
        *   `FRIDAY`: Pəncərə 1 (`13:00` TT / `14:00` IG), Pəncərə 2 (`18:30` TT / `19:30` IG), Pəncərə 3 (`20:30` TT / `21:30` IG).
        *   `WEEKDAY`: Pəncərə 1 (`12:45` TT / `13:45` IG), Pəncərə 2 (`18:30` TT / `19:30` IG), Pəncərə 3 (`20:30` TT / `21:30` IG).
    *   `sample_count >= 5` olduqda Bayesian xalı həmin pəncərənin öz saat dəhlizi daxilində (`±1 saat`) ən güclü saata incə tənzimləmə edir, amma pəncərələr arasındakı minimum `2 saat` məsafəni və TT/IG `60 dəq` fərqini qoruyur.
    *   **Hesab Paylanması (`dailyCap <= 3`):** Hər günün `usedNichesForDay` dəsti təkrara icazə vermir — 3 nişin hamısı (`AFFORDABLE` → Pəncərə 1, `GENERAL` → Pəncərə 2, `LUXURY` → Pəncərə 3) gündə düz 1 dəfə planlanır və `time_baku` artan xronoloji sıra ilə qaytarılır. (Yalnız `dailyCap > 3` olduqda ikinci dövrə başlayır.)
    *   `isToday`: Əgər `bakuNow.hour_baku` pəncərənin saatını artıq keçibsə, həmin slot `is_past_window: true` kimi işarələnir və `today_next_slot` ilk qarşıdakı aktiv slotu seçir (əgər hamısı keçibsə ən yaxın axşam slotunu aktiv saxlayır).

2. **Slotların Birbaşa Hazır Videoya Bağlanması (`web/lib/types.ts`, `web/lib/growth-roadmap-server.ts`):**
    *   `ReadyDraftPreview` interfeysi: `{ id: string; bina_id: string; title: string; price_azn: number | null; district: string | null; thumbnail_url: string | null }`.
    *   `RecommendedSlot` daxilində `suggested_draft?: ReadyDraftPreview | null` və `window_label?: string` əlavə edilir.
    *   `loadAgencyGrowthRoadmap()` `listings` sorğusundan `bina_id, title, price_azn_normalized, district, photo_urls` sütunlarını çəkərək hər niş üçün ən yeni hazır videonu (`readyDraftItemByNiche`) doldurur.

3. **`/listings?niche=...` URL Filtri (`web/app/listings/page.tsx`, `web/components/ListingsClient.tsx`):**
    *   `app/listings/page.tsx` `searchParams.niche` parametrini oxuyub `ListingsClient`-ə `initialNicheFilter` kimi ötürür ki, Roadmap-dan gələn `Elan Seç →` düyməsi birbaşa həmin hesabın elanlarını açsın.

4. **Tək-Ekranlı Hibrid UI (`web/components/GrowthRoadmapPanel.tsx`):**
    *   **Sol (7/12) — "Bugünkü 3 Video":** Xronoloji 3 kart (hər hesab 1 dəfə), TT/IG saatları, hazır video varsa thumbnail + `#bina_id` + qiymət + `[Videoya Bax →]`, yoxdursa `[Elan Seç →]` (`/listings?niche=<NICHE>`).
    *   **Sağ (5/12) — "Statistika & Məsləhət":** 3 SVG üzük + Seriya + `Faza 1–4` + maksimum **2** ən vacib məsləhət + `Günün Məlumat Videosu` + yığcam 6 kanal izləyici cədvəli.
    *   **Alt — "7 Günlük Önizləmə" & [Bağlı Default] "Texniki Detallar & Ayarlar":** `PUT /api/growth/roadmap` (`ADMIN || SMM`), 6 kanal balansı, Bayesian saatlar.

## Alternatives Considered

### Alternative A: Həftəlik Paylaşım Sayına Görə Sərbəst Niş Seçimi (Cari Davranış)
*   **Pros:** Həftədə 1–2 gün buraxılmış hesaba tez çatmaq üçün eyni gündə 2 dəfə yer ayırır.
*   **Cons:** Eyni gün içində 1 hesaba (`@baku.serfeli.evler`) 2 video yazır, digər hesabı (`@bakuestate.official`) isə o gün tamamilə boş buraxır; həm spam riski yaradır, həm də operatoru çaşdırır.
*   **Reason for Rejection:** Hər gün 3 hesabın hər birinə düz 1 slot (`dailyCap <= 3`) vermək həm alqoritmik təhlükəsizlik, həm də operatorun gündəlik aydınlığı üçün daha düzgündür.

### Alternative B: Verilənlər Bazasında Ayrı `social_schedule_slots` Cədvəli Saxlamaq
*   **Pros:** Hər günün konkret slotlarını bazada statik sətir kimi yadda saxlayır.
*   **Cons:** `publications` cədvəli ilə ikiqat həqiqət mənbəyi (dual-source-of-truth) və sinxronizasiya xətaları yaradır, əlavə DB miqrasiyası tələb edir.
*   **Reason for Rejection:** `DAY_WINDOWS` + `publications` + `listings` üzərindən stateless hesablama sıfır miqrasiya ilə həmişə canlı və dəqiq plan verir.

## Risks & Mitigations

*   **Gec Saatda (`>= 22:00` Bakı) Bütün Pəncərələrin Keçməsi:** Operator səhifəni gecə `22:30`-da açdıqda bugünkü bütün pəncərələr (`10:30`, `13:30`, `20:00`) keçmiş ola bilər. *Mitiqasiya:* `is_past_window` yalnızca vizual sakit işarə kimi göstərilir; `today_next_slot` yenə də ilk tamamlanmamış hesabı göstərir ki, operator istəsə gecə də paylaşa bilsin və ya sabahkı pəncərəyə hazırlıq görsün.
*   **Bütün 3 Nişdə Hazır Videonun Olmaması (`suggested_draft = null`):** Yeni başlayan günlərdə bəzi nişlərdə hazır video olmaya bilər. *Mitiqasiya:* Həmin sətir `/listings?niche=<NICHE>` filtrli `[Elan Seç →]` düyməsi verir; `ListingsClient` etibarsız `niche` parametrini təhlükəsiz şəkildə `ALL`-a qaytarır.
*   **Mövcud Testlərin Uyğunlaşdırılması:** `GrowthRoadmapPanel.tsx` mətnləri sadələşdirildikdə `web/__tests__/growth-roadmap.test.tsx` assertion-ları yenilənməlidir. *Mitiqasiya:* Planın icra mərhələsində bütün testlər yeni UI-a uyğunlaşdırılır.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Faza 1: Təmiz 3-Pəncərəli Planlaşdırma & Hazır Video Bağlantısı
*Checkpoint 1:* `cd web && npx tsc --noEmit && npx vitest run __tests__/growth-roadmap.test.tsx` keçməlidir.

#### 1. `web/lib/types.ts` (Modify)
*   **Type / Scope**: TypeScript Domain Types
*   **Proposed Changes**: `ReadyDraftPreview` interfeysini (`id`, `bina_id`, `title`, `price_azn`, `district`, `thumbnail_url`) əlavə etmək; `RecommendedSlot` tipinə `window_label?: string`, `is_past_window?: boolean`, `suggested_draft?: ReadyDraftPreview | null` əlavə etmək.

#### 2. `web/lib/growth-roadmap.ts` (Modify)
*   **Type / Scope**: Pure TypeScript Roadmap Engine
*   **Proposed Changes**:
    *   `DAY_WINDOWS` cədvəlini (`SUNDAY`, `SATURDAY`, `FRIDAY`, `WEEKDAY` × 3 pəncərə — min 2 saat aralı, TT/IG 60 dəq fərqli) əlavə etmək.
    *   `buildGrowthRoadmapPayload` içində `dailyCap <= 3` olduqda hər gün `usedNichesForDay` ilə `AFFORDABLE`, `GENERAL`, `LUXURY` nişlərinə düz 1 slot ayırmaq, `time_baku` artan xronoloji sıraya düzmək və optional `readyDraftItemsByNiche` parametrindən `suggested_draft` bağlamaq.

#### 3. `web/lib/growth-roadmap-server.ts` (Modify)
*   **Type / Scope**: Server Data Loader
*   **Proposed Changes**: `listings` sorğusuna `bina_id, title, price_azn_normalized, district, photo_urls` əlavə edib hər niş üçün ən yeni `COMPLETED` videonu (`readyDraftItemsByNiche`) `buildGrowthRoadmapPayload`-a ötürmək.

### Faza 2: Tək-Ekranlı Hibrid UI & `/listings?niche=...` Filtri
*Checkpoint 2:* `cd web && npx tsc --noEmit && npx vitest run && npm run build` xətasız keçməlidir.

#### 4. `web/app/listings/page.tsx` & `web/components/ListingsClient.tsx` (Modify)
*   **Type / Scope**: Listings Page & Filter State
*   **Proposed Changes**: `app/listings/page.tsx`-də `searchParams.niche` parametrini oxuyub `ListingsClient`-ə `initialNicheFilter` kimi ötürmək (`LUXURY` / `AFFORDABLE` / `GENERAL` validasiyası ilə).

#### 5. `web/components/GrowthRoadmapPanel.tsx` (Modify)
*   **Type / Scope**: React Client Component (Təmiz Hibrid Cockpit)
*   **Proposed Changes**:
    *   **Sol (7/12) — "Bugünkü 3 Video":** Xronoloji 3 hesab sırası (`1.`, `2.`, `3.`), hər sətirdə `window_label`, TT/IG saatları, hazır video varsa thumbnail + `#bina_id` + qiymət + `[Videoya Bax →]` (`/listings/<bina_id>`), yoxdursa `[Elan Seç →]` (`/listings?niche=<NICHE>`).
    *   **Sağ (5/12):** 3 SVG Hədəf Üzüyü + Seriya + `Faza 1–4` + maksimum **2** qısa məsləhət + `Günün Məlumat Videosu` + yığcam 6 kanal izləyici paneli.
    *   **Alt:** Yığcam 7 günlük önizləmə və default bağlı **"Texniki Detallar & Ayarlar"** (`PUT /api/growth/roadmap` — `ADMIN || SMM`).

#### 6. `web/__tests__/growth-roadmap.test.tsx` (Modify)
*   **Type / Scope**: Vitest Unit & Component Tests
*   **Proposed Changes**: 1 günə 3 ayrı hesabın (`AFFORDABLE`, `GENERAL`, `LUXURY`) təkrarsız və xronoloji düşməsini, min 2 saat fərqi, `suggested_draft` renderini və yeni hibrid UI-ı test etmək.

### Verification Plan

*   **Compilation & Typecheck:** `cd web && npx tsc --noEmit`
*   **Unit & Component Tests:** `cd web && npx vitest run __tests__/growth-roadmap.test.tsx __tests__/sync-instagram.test.ts __tests__/sync-tiktok.test.ts`
*   **Production Build:** `cd web && npm run build`
*   **Live Browser Verification:** Vercel production deploy sonrası `/analytics?tab=roadmap` səhifəsində 3 fərqli hesabın ardıcıl 3 pəncərədə (`Səhər`, `Günorta`, `Axşam`) və hazır video / `/listings?niche=...` keçidlərinin yoxlanması.

--------------------------------------------------------------------------------

*Drafted with EGM*
