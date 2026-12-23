import type { ActiveChannelNiche, InfoVideoTopicSpec } from "./types";

export const DEFAULT_INFO_SOURCE_NOTE =
  "Məlumat ümumi maarifləndirmə xarakterlidir; rəsmi qaydaları e-emlak.gov.az / ASAN Xidmətdən dəqiqləşdirin.";

export interface InfoTopicCatalogItem {
  topic_slug: string;
  niche: ActiveChannelNiche;
  title: string;
  hook_idea: string;
  source_note: string;
}

export const INFO_TOPIC_CATALOG: InfoTopicCatalogItem[] = [
  // AFFORDABLE (12 topics)
  {
    topic_slug: "kupcasiz-3-tele",
    niche: "AFFORDABLE",
    title: "Məlumat: Kupçasız ev alarkən 3 təhlükəli tələ",
    hook_idea: "Ev alarkən qiymətdən əvvəl bu 3 sənəd tələsinə diqqət edin.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "beh-muqavilesi-sehvleri",
    niche: "AFFORDABLE",
    title: "Məlumat: Beh verərkən edilən 3 böyük səhv",
    hook_idea: "Behi əlbəəl verməzdən əvvəl bu 3 qaydanı yadda saxlayın.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "ipoteka-ilkin-odenis",
    niche: "AFFORDABLE",
    title: "Məlumat: İpoteka üçün ilkin ödəniş necə hesablanır?",
    hook_idea: "Büdcəniz çatır, yoxsa gizli bank xərcləri çıxacaq?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "kiraye-yoxsa-ipoteka",
    niche: "AFFORDABLE",
    title: "Məlumat: Kirayə qalmaq, yoxsa ipoteka ilə almaq?",
    hook_idea: "Eyni aylıq ödənişlə 5 ildən sonra nə qazanırsınız?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "mtk-muqavile-yoxlama",
    niche: "AFFORDABLE",
    title: "Məlumat: MTK-dan ev alanda nəyi yoxlamaq lazımdır?",
    hook_idea: "Təmirə başlamazdan əvvəl bu 3 sənədi mütləq soruşun.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "temirsiz-ev-xerci",
    niche: "AFFORDABLE",
    title: "Məlumat: Təmirsiz evin real təmir xərci nə qədərdir?",
    hook_idea: "Ucuz görünən pod mayak mənzil əslində neçəyə başa gəlir?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "masazir-vs-xirdalan",
    niche: "AFFORDABLE",
    title: "Məlumat: Masazır yoxsa Xırdalan — büdcə üçün hansı rahatdır?",
    hook_idea: "Yol, infrastruktur və qiymət fərqini qısa müqayisə etdik.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "kommunal-borc-riski",
    niche: "AFFORDABLE",
    title: "Məlumat: Ev alanda köhnə kommunal borclar necə yoxlanır?",
    hook_idea: "Açarları təhvil almadan əvvəl bu 4 qəbzi tələb edin.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "orta-mertebe-yoxsa-son",
    niche: "AFFORDABLE",
    title: "Məlumat: Birinci və son mərtəbə almağın 3 gizli riski",
    hook_idea: "Qiymət fərqinə dəyir, yoxsa sonra satmaq çətinləşir?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "notariat-xerci-kim-odeyir",
    niche: "AFFORDABLE",
    title: "Məlumat: Alqı-satqıda notariat xərcini kim ödəyir?",
    hook_idea: "Alıcı və satıcı arasında tez-tez yaranan mübahisənin sadə qaydası.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "balaca-menzil-planlama",
    niche: "AFFORDABLE",
    title: "Məlumat: 1 otaqlını 2 otaqlıya çevirəndə nəyə baxmaq lazımdır?",
    hook_idea: "Pəncərə və ventilyasiya səhvi evi dəyərdən salır.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "kupca-reyestr-yoxlama",
    niche: "AFFORDABLE",
    title: "Məlumat: Çıxarışı dövlət reyestrində necə yoxlamaq olar?",
    hook_idea: "Girow və həbs olub-olmadığını öyrənməyin 2 rəsmi yolu.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },

  // GENERAL (12 topics)
  {
    topic_slug: "baki-vs-xirdalan-ferq",
    niche: "GENERAL",
    title: "Məlumat: Bakı yoxsa Xırdalan? Hansı daha sərfəlidir?",
    hook_idea: "Eyni büdcə ilə şəhərdə 1 otaq, yoxsa Xırdalanda 3 otaq?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "metro-etrafi-deyeri",
    niche: "GENERAL",
    title: "Məlumat: Metroya 5 dəqiqə yaxınlıq qiyməti nə qədər artırır?",
    hook_idea: "Məsafənin satış sürətinə və kirayə gəlirinə real təsiri.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "ikiqat-satisdan-qorunma",
    niche: "GENERAL",
    title: "Məlumat: Eyni evin iki nəfərə satılması riskindən necə qorunmalı?",
    hook_idea: "Alqı-satqıdan əvvəl yalnız bu sənəd təhlükəsizlik verir.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "kiraye-gelir-hesablama",
    niche: "GENERAL",
    title: "Məlumat: Mənzilin illik kirayə gəliri necə hesablanır?",
    hook_idea: "Vergi və boşqalma aylarını çıxanda real faiz neçə qalır?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "qaz-su-isiq-texniki",
    niche: "GENERAL",
    title: "Məlumat: Baxış zamanı gözdən qaçan 4 texniki detal",
    hook_idea: "Təmirin altında gizlənən problemləri 2 dəqiqədə tapın.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "etibarname-ile-satis",
    niche: "GENERAL",
    title: "Məlumat: Etibarnamə ilə ev almaq təhlükəlidirmi?",
    hook_idea: "Müqavilə bağlamadan əvvəl yoxlanılmalı 3 vacib bənd.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "bazar-qiymeti-muqayise",
    niche: "GENERAL",
    title: "Məlumat: Evin bazar qiymətindən baha olub-olmadığını necə bilməli?",
    hook_idea: "Eyni binadakı real qiyməti 3 addımda müqayisə edin.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "forma-1-nedir",
    niche: "GENERAL",
    title: "Məlumat: Forma-1 arayışı nədir və niyə vacibdir?",
    hook_idea: "Evdə qeydiyyatda olan şəxsləri əvvəlcədən yoxlayın.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "heyat-evi-torpaq-senedi",
    niche: "GENERAL",
    title: "Məlumat: Həyət evi alarkən torpaq sənədində nəyə baxılmalıdır?",
    hook_idea: "Evin sənədi var, bəs torpağın təyinatı nədir?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "parkinq-ve-heyet",
    niche: "GENERAL",
    title: "Məlumat: Parkinq çatışmazlığı mənzilin satışını necə ləngidir?",
    hook_idea: "Alıcıların ilk verdiyi 3 sualdan biri məhz budur.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "satisdan-evvel-hazirliq",
    niche: "GENERAL",
    title: "Məlumat: Evi tez satmaq üçün 3 sadə vizual qayda",
    hook_idea: "İşıq və səliqə təmir xərci qoymadan baxış sayını artırır.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "aile-ucun-rayon-secimi",
    niche: "GENERAL",
    title: "Məlumat: Uşaqlı ailə üçün rayon seçəndə 4 əsas meyar",
    hook_idea: "Yalnız kvadratmetrə yox, məktəb və yola da baxın.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },

  // LUXURY (12 topics)
  {
    topic_slug: "yeni-vs-kohne-5-il",
    niche: "LUXURY",
    title: "Məlumat: Yeni yoxsa köhnə tikili? 5 illik fərq",
    hook_idea: "İlk günkü qiymət yox, 5 il sonrakı bazar dəyəri həlledicidir.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "premium-likvidlik-meyari",
    niche: "LUXURY",
    title: "Məlumat: Premium mənzildə likvidliyi nə qoruyur?",
    hook_idea: "Baha almaq asandır, dəyər itirmədən satmaq üçün 3 şərt.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "seher-merkezi-investisiya",
    niche: "LUXURY",
    title: "Məlumat: Ağ Şəhər yoxsa mərkəz — investisiya müqayisəsi",
    hook_idea: "İcarə tələbi və uzunmüddətli dəyər artımına baxaq.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "penthouse-ustunluk-risk",
    niche: "LUXURY",
    title: "Məlumat: Terraslı və penthouse mənzillərdə 3 gizli xərc",
    hook_idea: "İzolyasiya və aylıq xidmət haqqı hesablamaya daxil edilirmi?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "dizayner-temir-deyeri",
    niche: "LUXURY",
    title: "Məlumat: Bahalı təmir satış qiymətinə tam qayıdırmı?",
    hook_idea: "Alıcı nəyə pul ödəyir, nəyə isə əlavə qiymət vermir?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "villa-tikinti-keyfiyyeti",
    niche: "LUXURY",
    title: "Məlumat: Villa alarkən tikinti keyfiyyətini yoxlamağın 3 yolu",
    hook_idea: "Fasadın gözəlliyi yox, bünövrə və drenaj vacibdir.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "kommersiya-yoxsa-menzil",
    niche: "LUXURY",
    title: "Məlumat: Eyni büdcə ilə kommersiya obyekti, yoxsa lüks mənzil?",
    hook_idea: "Risk, boşqalma və gəlir balansı necə dəyişir?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "xarici-vetendas-alis",
    niche: "LUXURY",
    title: "Məlumat: Xarici vətəndaş Azərbaycanda mənzil ala bilərmi?",
    hook_idea: "Mənzil və torpaq sahəsi arasındakı hüquqi fərqi bilin.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "qapali-kompleks-xidmet-haqqi",
    niche: "LUXURY",
    title: "Məlumat: Qapalı yaşayış kompleksində gizli aylıq xərclər",
    hook_idea: "Təhlükəsizlik, hovuz və qaraj haqqı büdcəyə necə təsir edir?",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "deniz-menzeresi-qiymet",
    niche: "LUXURY",
    title: "Məlumat: Dəniz mənzərəsi qiyməti real nə qədər qaldırır?",
    hook_idea: "Gələcək tikintilər mənzərəni bağlaya bilər — əvvəl yoxlayın.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "yuksek-budce-sened-yoxlama",
    niche: "LUXURY",
    title: "Məlumat: Yüksək büdcəli alqı-satqıda 4 hüquqi addım",
    hook_idea: "Böyük məbləğ köçürmədən əvvəl reyestr və yüklülük yoxlaması.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
  {
    topic_slug: "smart-home-ve-enerji",
    niche: "LUXURY",
    title: "Məlumat: Ağıllı ev sistemi satış dəyərinə təsir edirmi?",
    hook_idea: "Alıcının həqiqətən qiymətləndirdiyi 3 funksional həll.",
    source_note: DEFAULT_INFO_SOURCE_NOTE,
  },
];

function normalizeTopicKey(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/ə/g, "e")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ğ/g, "g")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface RecentInfoTopicUsage {
  topic_slug?: string | null;
  title?: string | null;
  created_at?: string | null;
}

export function selectFreshInfoTopics(params: {
  targetDateBaku: string;
  niches: ActiveChannelNiche[];
  recentUsage: RecentInfoTopicUsage[];
}): InfoVideoTopicSpec[] {
  const { targetDateBaku, niches, recentUsage } = params;
  const compactDate = targetDateBaku.replace(/-/g, "");

  // Track most recent timestamp per slug & normalized title.
  const lastUsedBySlug = new Map<string, number>();
  const lastUsedByTitle = new Map<string, number>();
  for (const row of recentUsage) {
    const ts = row.created_at ? new Date(row.created_at).getTime() : 1;
    const slug = String(row.topic_slug || "").trim().toLowerCase();
    if (slug) {
      lastUsedBySlug.set(slug, Math.max(lastUsedBySlug.get(slug) ?? 0, ts));
    }
    const normTitle = normalizeTopicKey(row.title || "");
    if (normTitle) {
      lastUsedByTitle.set(
        normTitle,
        Math.max(lastUsedByTitle.get(normTitle) ?? 0, ts)
      );
    }
  }

  const slotIndexByNiche: Record<ActiveChannelNiche, number> = {
    AFFORDABLE: 1,
    GENERAL: 2,
    LUXURY: 3,
  };

  return niches.map((niche, idx) => {
    const pool = INFO_TOPIC_CATALOG.filter((item) => item.niche === niche);
    const getLastUsed = (item: InfoTopicCatalogItem): number => {
      const bySlug = lastUsedBySlug.get(item.topic_slug) ?? 0;
      const byTitle = lastUsedByTitle.get(normalizeTopicKey(item.title)) ?? 0;
      return Math.max(bySlug, byTitle);
    };

    const unused = pool.find((item) => getLastUsed(item) === 0);
    const chosen =
      unused ??
      [...pool].sort((a, b) => getLastUsed(a) - getLastUsed(b))[0];

    const slotNum = slotIndexByNiche[niche] ?? idx + 1;
    return {
      niche: chosen.niche,
      bina_id: `INFO-${compactDate}-${slotNum}`,
      topic_slug: chosen.topic_slug,
      title: chosen.title,
      hook_idea: chosen.hook_idea,
      source_note: chosen.source_note,
    };
  });
}
