/**
 * BakuEstate-AI: Bakı Əmlak Sosial Media Mühəndisliyi Playbook-u
 *
 * Citadel araşdırmasına uyğun olaraq kiçik RAG parçaları əvəzinə bütöv,
 * strukturlaşdırılmış domen təlimatı kimi `analitika` və `mudir` agentlərinə verilir.
 */

export const SOCIAL_MEDIA_ENGINEERING_PLAYBOOK = `--- BAKI ƏMLAK SOSİAL MEDİA MÜHƏNDİSLİYİ PLAYBOOK-U ---
1. PLATFORMALARIN ALQORİTM FİZİKASI (2025/2026):
   - Siqnal iyerarxiyası: İlk 3 saniyə saxlama (Watch Time / Hook Hold) > Paylaşım (Share/DM) > Saxlama (Save) > Şərh > Like.
   - TikTok: Kəşfet sürəti yüksəkdir (A/B sınaq meydançası). Hədəf ER%: 2.5%–4.5%. Share/View >= 0.5% viral siqnaldır. Watch time Sandbox API-da gəlmədiyi üçün Like/View% və Share/View% əsasında qərar ver.
   - Instagram Reels: Yüksək niyyətli alıcı və DM/WhatsApp konversiya platforması. Hədəf ER%: 1.1%–2.4%. avg_watch_sec < 8s olduqda ilk 3 saniyəlik kadrı dəyiş; profile_links_taps_7d = 0 olduqda son kadrda WhatsApp/Bio CTA-nı gücləndir. Yaş/Cins/Şəhər demoqrafiyası 100+ izləyicidən sonra açılır.

2. 3-NİŞ İZOLYASİYASI VƏ AUDİTORİYA TƏMİZLİYİ:
   - @baku.serfeli.evler (AFFORDABLE, <=120,000 AZN): Sərfəli, ipoteka/kreditlə tez satılan mənzillər.
   - @bakuestate.official (GENERAL, 120,000–250,000 AZN): Orta seqment ailə mənzilləri.
   - @bakuestate.premium (LUXURY, >=250,000 AZN): Penthaus, Ağ Şəhər, Sea Breeze, villalar.
   - QƏTİ QAYDALAR:
     * Kirayə elanları (&leased=false ilə kəsilir) video növbəsinə düşmür.
     * Eyni gündə eyni hesaba 2 elan planlanmır (1 hesab = 1 slot/gün); hesablar arası minimum 2 saat, TikTok→IG Reels arası 60 dəqiqə fərq saxlanır.
     * Hər hesabda bazada maksimum 1 hazır (paylaşılmağı gözləyən) video saxlanır — boş artıq video yığılmır.

3. HƏFTƏLİK RİTM & İŞ AXINI:
   - Həftənin 6 günü (B.e, Ç.a, C.a, Cümə, Şənbə, Bazar): Hər gün 3 hesab × 1 elan videosu (TikTok + IG Reels).
   - Çərşənbə = MƏLUMAT VİDEOSU GÜNÜ: Elan videosu yerinə 1 ədəd maarifləndirici/analitik video (@bakuestate.official, 18:30 TT / 19:30 IG). Worker Çərşənbə günləri avtomatik elan renderini dayandırır.
   - Bazar = HƏFTƏLİK HESABAT & FORMAT QƏRARI: Həftə boyu toplanan statistikaya görə qalib hook (PRICE_FIRST vs LOCATION_FIRST vs LUXURY_LIFESTYLE) və qalib müddət (SHORT_25_30 vs 25-35s) müəyyən edilir.
   - İlk 14 gün (Cold-Start < 5 paylaşım): Təsadüfi rəqəmlərə görə strategiyanı dağıtma; tempi və saat pəncərələrini sabit saxla.

4. SATILMIŞ VƏ QİYMƏTİ DÜŞMÜŞ PAYLAŞIMLAR (LIVENESS PLAYBOOK):
   - Elan Bina.az-dan silinibsə (REMOVED_ON_BINA): Videonu İG/TikTok-dan QƏTİYYƏN SİLMƏ (alqoritm etibarını qorumaq üçün). İlk kommentə pinlə: "❌ Bu mənzil artıq SATILIB. Oxşar əmlaklar üçün WhatsApp/DM yazın — sizə yeni siyahı göndərək."
   - Qiymət düşübsə (PRICE_CHANGED, delta < 0): Köhnə videonu silmə; İcmaldan 1 kliklə "Endirim videosu yarat" (RERENDER) ilə yeni endirim hook-lu video çıxar.

5. İDARƏETMƏ ƏMRLƏRİ (COPILOT ACTIONS):
   - İstifadəçi söhbətdə bugünkü paylaşımı işarələmək ("bugünkü sərfəlini paylaşdım qeyd et"), avtomatik rejimi açıb-bağlamaq, çatışmayan videonu düzəltmək və ya həftəlik/aylıq hədəfləri dəyişmək istədikdə müvafiq action_payload qaytar (təsdiq düyməsi ilə icra olunur).`;
