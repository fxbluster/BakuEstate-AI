"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AiBriefCards } from "@/components/AiBriefCards";
import { SocialSyncAlertBanner } from "@/components/SocialSyncAlertBanner";
import { usePathname, useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  DollarSign,
  ExternalLink,
  Eye,
  Heart,
  HelpCircle,
  Info,
  Layers,
  Loader2,
  MessageCircle,
  MessageSquare,
  Pencil,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
  Zap,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { GrowthRoadmapPanel } from "./GrowthRoadmapPanel";
import {
  AdaptiveEvolutionPanel,
  type AdaptiveEvolutionMap,
  type CreativePlaybook,
  type RecentCreativeRender,
} from "./AdaptiveEvolutionPanel";
import {
  ListingSelectionPanel,
  type BinaFilterCatalog,
  type ListingSelectionStats,
  type SelectionEvolutionMap,
} from "./ListingSelectionPanel";
import {
  DURATION_BUCKET_LABELS,
  formatAzn,
  formatCompactNumber,
  formatRelativeAz,
  HOOK_TYPE_LABELS,
  INTENT_CATEGORY_META,
} from "@/lib/format";
import type {
  AgencyRole,
  BuyerLead,
  ChannelNiche,
  SocialChannelProfile,
  DurationBucket,
  GrowthRoadmapPayload,
  HookType,
  LeadTimelineEvent,
  Listing,
  PaginatedResult,
  Publication,
  RenderVersion,
  SocialComment,
  TelemetrySnapshot,
} from "@/lib/types";
import { StatusBadge } from "./StatusBadge";

export interface EnrichedPublication extends Publication {
  listing?: Pick<
    Listing,
    | "id"
    | "bina_id"
    | "title"
    | "price_azn_normalized"
    | "location"
    | "photo_urls"
  > | null;
  render?: Pick<
    RenderVersion,
    | "id"
    | "version_num"
    | "hook_type"
    | "duration_bucket"
    | "duration_seconds"
    | "status"
    | "video_cdn_url"
  > | null;
  leads_count?: number;
  ner_score?: number | null;
}

export interface EnrichedComment extends SocialComment {
  listing?: Pick<
    Listing,
    "id" | "bina_id" | "title" | "price_azn_normalized" | "location"
  > | null;
  publication?: Pick<Publication, "id" | "post_url" | "channel"> | null;
  buyer_lead?: Pick<
    BuyerLead,
    "id" | "client_name" | "phone_normalized" | "stage"
  > | null;
}

export interface AnalyticsNicheBucket {
  publications_count: number;
  views_count: number;
  likes_count: number;
  comments_count: number;
  shares_count: number;
  interactions_count: number;
  engagement_rate_pct: number;
  median_views: number;
  intent_comments_count: number;
  leads_count: number;
  showings_count: number;
  won_count: number;
  actual_commission_azn: number;
}

export interface AnalyticsAbBucket {
  count: number;
  total_views: number;
  avg_views: number;
  intent_leads: number;
  avg_leads: number;
}

export interface AnalyticsSummary {
  ok?: boolean;
  agency_id?: string;
  role_scope?: string;
  leads_restricted?: boolean;
  window_days: number;
  since_ts?: string;
  totals: {
    publications_count: number;
    views_count: number;
    likes_count: number;
    comments_count: number;
    shares_count: number;
    interactions_count: number;
    engagement_rate_pct: number;
    scraped_comments_count: number;
    intent_comments_count: number;
    snapshots_count: number;
    leads_count: number;
    showings_count: number;
    won_count: number;
    actual_commission_azn: number;
  };
  funnel: {
    views: number;
    interactions: number;
    intent_comments: number;
    leads_count: number;
    showings_count: number;
    won_count: number;
    actual_commission_azn: number;
    view_to_engagement_pct: number;
    engagement_to_lead_pct: number;
    lead_to_showing_pct: number;
    showing_to_won_pct: number;
  };
  by_niche?: Partial<Record<ChannelNiche, AnalyticsNicheBucket>>;
  by_hook_type?: Partial<Record<HookType, AnalyticsAbBucket>>;
  by_duration_bucket?: Partial<Record<DurationBucket, AnalyticsAbBucket>>;
  generated_at?: string;
}

export interface AnalyticsClientProps {
  publications: EnrichedPublication[];
  comments: EnrichedComment[];
  snapshots: TelemetrySnapshot[];
  leads?: BuyerLead[];
  timelineEvents?: LeadTimelineEvent[];
  summary?: AnalyticsSummary | null;
  pagination?: PaginatedResult<EnrichedPublication>;
  initialDays?: number;
  initialNiche?: NicheFilter;
  channelProfiles?: Partial<Record<ChannelNiche, SocialChannelProfile>>;
  initialTab?: "analytics" | "roadmap" | "evolution";
  initialRoadmap?: GrowthRoadmapPayload | null;
  adaptiveEvolution?: AdaptiveEvolutionMap | null;
  creativePlaybook?: CreativePlaybook | null;
  recentRenders?: RecentCreativeRender[];
  selectionEvolution?: SelectionEvolutionMap | null;
  binaFilterCatalog?: BinaFilterCatalog | null;
  listingSelectionStats?: ListingSelectionStats | null;
  memberRole?: AgencyRole | null;
}

export type PlatformFilter = "ALL" | "INSTAGRAM_REELS" | "TIKTOK";

export type NicheFilter = "ALL" | ChannelNiche;

interface NicheTabItem {
  id: NicheFilter;
  label: string;
  handle: string;
  badgeClass: string;
  activeClass: string;
}

const NICHE_TABS: NicheTabItem[] = [
  {
    id: "ALL",
    label: "Hamısı",
    handle: "Bütün Kanallar",
    badgeClass: "text-[#AEB6BE] border-white/[0.12] bg-white/[0.045]",
    activeClass: "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/45 shadow-sm",
  },
  {
    id: "LUXURY",
    label: "💎 @bakuestate.premium",
    handle: "@bakuestate.premium",
    badgeClass: "text-[#F3D999] border-[#E5B968]/30 bg-[#E5B968]/[0.08]",
    activeClass:
      "bg-[#E5B968]/22 text-[#F3D999] border-[#E5B968]/55 shadow-sm",
  },
  {
    id: "AFFORDABLE",
    label: "🏠 @baku.serfeli.evler",
    handle: "@baku.serfeli.evler",
    badgeClass: "text-emerald-300 border-emerald-400/30 bg-emerald-400/[0.08]",
    activeClass:
      "bg-emerald-400/20 text-[#34D399] border-emerald-400/50 shadow-sm",
  },
  {
    id: "GENERAL",
    label: "🏢 @bakuestate.official",
    handle: "@bakuestate.official",
    badgeClass: "text-[#8CC4FF] border-[#8CC4FF]/30 bg-[#8CC4FF]/[0.08]",
    activeClass:
      "bg-[#8CC4FF]/20 text-[#8CC4FF] border-[#8CC4FF]/50 shadow-sm",
  },
];

const WINDOW_DAY_OPTIONS = [7, 30, 90] as const;

export function AnalyticsClient({
  publications,
  comments,
  snapshots,
  leads = [],
  timelineEvents = [],
  summary = null,
  pagination,
  initialDays = 30,
  initialNiche = "ALL",
  channelProfiles = {},
  initialTab = "analytics",
  initialRoadmap = null,
  adaptiveEvolution = null,
  creativePlaybook = null,
  recentRenders = [],
  selectionEvolution = null,
  binaFilterCatalog = null,
  listingSelectionStats = null,
  memberRole = "ADMIN",
}: AnalyticsClientProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [activeView, setActiveView] = useState<"analytics" | "roadmap" | "evolution">(initialTab);
  const [roadmap, setRoadmap] = useState<GrowthRoadmapPayload | null>(initialRoadmap);
  const [metricOverrides, setMetricOverrides] = useState<
    Record<string, { views_count: number; likes_count: number; comments_count: number; shares_count: number }>
  >({});
  const [editingPub, setEditingPub] = useState<EnrichedPublication | null>(null);
  const [editViews, setEditViews] = useState("0");
  const [editLikes, setEditLikes] = useState("0");
  const [editComments, setEditComments] = useState("0");
  const [editShares, setEditShares] = useState("0");
  const [savingMetrics, setSavingMetrics] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [syncingIg, setSyncingIg] = useState(false);
  const [syncIgMsg, setSyncIgMsg] = useState<string | null>(null);
  const [syncingTt, setSyncingTt] = useState(false);
  const [syncTtMsg, setSyncTtMsg] = useState<string | null>(null);
  const [commentLeadOverrides, setCommentLeadOverrides] = useState<Record<string, string>>({});
  const [creatingCommentId, setCreatingCommentId] = useState<string | null>(null);
  const [copiedCommentId, setCopiedCommentId] = useState<string | null>(null);

  async function handleCopyCommentReply(comment: EnrichedComment) {
    const binaId = comment.listing?.bina_id;
    const baseReply =
      comment.suggested_reply?.trim() ||
      (binaId
        ? `Salam! #${binaId} elanı haqqında ətraflı məlumat üçün WhatsApp-a yazın: https://wa.me/994991014159?text=${encodeURIComponent(`Salam, #${binaId} elanı haqqında yazırdım`)}`
        : "Salam! Ətraflı məlumat üçün WhatsApp-a yazın: https://wa.me/994991014159");
    const textToCopy =
      binaId && !baseReply.includes(binaId)
        ? `${baseReply} (Kod: #${binaId})`
        : baseReply;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedCommentId(comment.id);
      setTimeout(() => setCopiedCommentId((prev) => (prev === comment.id ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleCreateLeadFromComment(comment: EnrichedComment) {
    if (creatingCommentId) return;
    setCreatingCommentId(comment.id);
    try {
      const supabase = createClient();
      const cleanHandle = comment.author_handle.replace(/^@/, "");
      const isTikTok = String(comment.publication?.channel || "").toUpperCase() === "TIKTOK";
      const { data: leadRow, error: leadErr } = await supabase
        .from("buyer_leads")
        .insert({
          client_name: `@${cleanHandle}`,
          social_handle: `@${cleanHandle}`,
          source_channel: isTikTok ? "TIKTOK_COMMENT" : "IG_COMMENT",
          stage: "NEW_INQUIRY",
          notes: `Şərhdən avtomatik əlavə edildi: "${comment.comment_text}"`,
          attributed_publication_id: comment.publication_id ?? null,
        })
        .select("id")
        .single();
      if (leadErr || !leadRow?.id) throw leadErr || new Error("Lead yaradıla bilmədi");

      if (comment.listing?.id) {
        await supabase.from("lead_listings").upsert({
          lead_id: leadRow.id,
          listing_id: comment.listing.id,
          relation: "INQUIRED",
        });
      }

      await supabase
        .from("social_comments")
        .update({ buyer_lead_id: leadRow.id, is_intent_lead: true })
        .eq("id", comment.id);

      setCommentLeadOverrides((prev) => ({ ...prev, [comment.id]: leadRow.id }));
      router.refresh();
    } catch {
      // ignore transient error
    } finally {
      setCreatingCommentId(null);
    }
  }
  const [importingSs, setImportingSs] = useState(false);
  const [ssMsg, setSsMsg] = useState<string | null>(null);
  const [expandedVideoKey, setExpandedVideoKey] = useState<string | null>(null);
  const ssInputRef = useRef<HTMLInputElement>(null);
  const canEditMetrics =
    memberRole === "ADMIN" || memberRole === "SMM" || memberRole === "BROKER";

  const [selectedNiche, setSelectedNiche] = useState<NicheFilter>(initialNiche);
  useEffect(() => {
    setSelectedNiche(initialNiche);
  }, [initialNiche]);
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>("ALL");
  const [windowDays, setWindowDays] = useState<number>(initialDays);
  const [commentFilter, setCommentFilter] = useState<
    "ALL" | "LEADS_ONLY" | "PRICE" | "MORTGAGE" | "LOCATION"
  >("ALL");
  const [showFormulaTooltip, setShowFormulaTooltip] = useState(false);

  const isServerPaginated = Boolean(pagination);
  const currentPage = pagination?.page ?? 1;
  const pageSize = pagination?.pageSize ?? 24;
  const totalCount =
    pagination?.totalCount ??
    summary?.totals.publications_count ??
    publications.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const hasNextPage = pagination?.hasNextPage ?? false;

  function navigateWithParams(
    updates: Record<string, string | null>,
    resetPage: boolean
  ) {
    const next = new URLSearchParams(
      typeof window !== "undefined" ? window.location.search : ""
    );
    for (const [k, v] of Object.entries(updates)) {
      if (!v || v === "ALL") {
        next.delete(k);
      } else {
        next.set(k, v);
      }
    }
    if (resetPage) {
      next.set("page", "1");
    }
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  const pubNicheMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of publications) {
      if (p.channel_niche) {
        map.set(p.id, p.channel_niche);
      } else if (p.target_account_handle) {
        if (p.target_account_handle.includes("premium"))
          map.set(p.id, "LUXURY");
        else if (p.target_account_handle.includes("serfeli"))
          map.set(p.id, "AFFORDABLE");
        else if (p.target_account_handle.includes("emlak_ai"))
          map.set(p.id, "TIKTOK");
        else map.set(p.id, "GENERAL");
      }
    }
    return map;
  }, [publications]);

  const nicheCounts = useMemo(() => {
    if (publications.length > 0 && (!summary?.by_niche || publications.length >= (summary?.totals.publications_count ?? 0))) {
      const seenAll = new Set<string>();
      const seenByNiche: Record<string, Set<string>> = {
        LUXURY: new Set(),
        AFFORDABLE: new Set(),
        GENERAL: new Set(),
        TIKTOK: new Set(),
      };
      for (const p of publications) {
        const key = platformFilter === "ALL" ? (p.listing_id || p.id) : p.id;
        seenAll.add(key);
        const niche = p.channel_niche || pubNicheMap.get(p.id);
        if (niche && seenByNiche[niche]) {
          seenByNiche[niche].add(key);
        }
      }
      return {
        ALL: seenAll.size,
        LUXURY: seenByNiche.LUXURY.size,
        AFFORDABLE: seenByNiche.AFFORDABLE.size,
        GENERAL: seenByNiche.GENERAL.size,
        TIKTOK: seenByNiche.TIKTOK.size,
      };
    }

    if (summary?.by_niche) {
      return {
        ALL: summary.totals.publications_count,
        LUXURY: summary.by_niche.LUXURY?.publications_count ?? 0,
        AFFORDABLE: summary.by_niche.AFFORDABLE?.publications_count ?? 0,
        GENERAL: summary.by_niche.GENERAL?.publications_count ?? 0,
        TIKTOK: summary.by_niche.TIKTOK?.publications_count ?? 0,
      };
    }

    return {
      ALL: 0,
      LUXURY: 0,
      AFFORDABLE: 0,
      GENERAL: 0,
      TIKTOK: 0,
    };
  }, [summary, publications, pubNicheMap, platformFilter]);

  const filteredPublications = useMemo(() => {
    return publications.filter((p) => {
      if (selectedNiche !== "ALL") {
        const niche = p.channel_niche || pubNicheMap.get(p.id);
        if (niche !== selectedNiche) return false;
      }
      if (platformFilter !== "ALL") {
        const ch = (p.channel || "INSTAGRAM_REELS").toUpperCase();
        if (platformFilter === "TIKTOK" && ch !== "TIKTOK") return false;
        if (platformFilter === "INSTAGRAM_REELS" && ch === "TIKTOK") return false;
      }
      return true;
    });
  }, [isServerPaginated, publications, selectedNiche, platformFilter, pubNicheMap]);

  const nicheComments = useMemo(() => {
    if (isServerPaginated || selectedNiche === "ALL") return comments;
    return comments.filter((c) => {
      const niche = pubNicheMap.get(c.publication_id);
      return niche === selectedNiche;
    });
  }, [isServerPaginated, comments, selectedNiche, pubNicheMap]);

  const filteredLeads = useMemo(() => {
    if (selectedNiche === "ALL") return leads;
    return leads.filter((l) => {
      if (l.attributed_channel_niche === selectedNiche) return true;
      if (
        l.attributed_publication_id &&
        pubNicheMap.get(l.attributed_publication_id) === selectedNiche
      ) {
        return true;
      }
      return false;
    });
  }, [leads, selectedNiche, pubNicheMap]);

  const perNicheMedians = useMemo(() => {
    const map = new Map<string, number>();
    const baselines: Record<string, number> = {
      LUXURY: 800,
      AFFORDABLE: 4500,
      GENERAL: 2200,
      TIKTOK: 12000,
      ALL: 2200,
    };
    for (const niche of ["LUXURY", "AFFORDABLE", "GENERAL", "TIKTOK"] as const) {
      const sqlMedian = summary?.by_niche?.[niche]?.median_views;
      if (typeof sqlMedian === "number" && sqlMedian > 0) {
        map.set(niche, sqlMedian);
        continue;
      }
      const pubs = publications.filter(
        (p) => (p.channel_niche || pubNicheMap.get(p.id)) === niche
      );
      const views = pubs
        .map((p) => p.views_count)
        .filter((v) => v > 0)
        .sort((a, b) => a - b);
      if (views.length < 5) {
        map.set(niche, baselines[niche]);
      } else {
        const mid = Math.floor(views.length / 2);
        map.set(
          niche,
          views.length % 2 !== 0
            ? views[mid]
            : Math.round((views[mid - 1] + views[mid]) / 2)
        );
      }
    }
    map.set("ALL", baselines.ALL);
    return map;
  }, [summary, publications, pubNicheMap]);

  const commentsByPub = useMemo(() => {
    const map = new Map<string, { total: number; leads: number }>();
    for (const c of comments) {
      const cur = map.get(c.publication_id) || { total: 0, leads: 0 };
      cur.total++;
      if (c.is_intent_lead || c.buyer_lead_id) {
        cur.leads++;
      }
      map.set(c.publication_id, cur);
    }
    return map;
  }, [comments]);

  const platformBreakdown = useMemo(() => {
    const ig = { count: 0, views: 0, leads: 0 };
    const tt = { count: 0, views: 0, leads: 0 };
    for (const p of publications) {
      if (!isServerPaginated && selectedNiche !== "ALL") {
        const niche = p.channel_niche || pubNicheMap.get(p.id);
        if (niche !== selectedNiche) continue;
      }
      const target = (p.channel || "").toUpperCase() === "TIKTOK" ? tt : ig;
      target.count++;
      target.views += p.views_count || 0;
      target.leads += commentsByPub.get(p.id)?.leads ?? 0;
    }
    return { ig, tt };
  }, [publications, isServerPaginated, selectedNiche, pubNicheMap, commentsByPub]);

  const rankedPublications = useMemo(() => {
    return filteredPublications.map((p) => {
      const stats = commentsByPub.get(p.id) || {
        total: p.comments_count,
        leads: 0,
      };
      const pubLeads = stats.leads;
      const cCount = Math.max(1, p.comments_count || stats.total);
      const nicheKey = p.channel_niche || pubNicheMap.get(p.id) || "GENERAL";
      const median =
        perNicheMedians.get(nicheKey) ?? perNicheMedians.get("GENERAL") ?? 2200;

      const viewRatio = (p.views_count || 0) / Math.max(1, median);
      const leadRatio = pubLeads / cCount;
      const ner = Number((viewRatio * 0.6 + leadRatio * 0.4).toFixed(2));

      return {
        ...p,
        leads_count: pubLeads,
        ner_score: ner,
      };
    });
  }, [filteredPublications, commentsByPub, perNicheMedians, pubNicheMap]);

  const activeSummaryBucket =
    platformFilter === "ALL" &&
    selectedNiche !== "ALL" &&
    summary?.by_niche?.[selectedNiche]
      ? summary.by_niche[selectedNiche]
      : null;
  const useSummaryForPlatform = Boolean(summary) && platformFilter === "ALL";

  const erMetricCards = useMemo(() => {
    const totalViews = activeSummaryBucket
      ? activeSummaryBucket.views_count
      : useSummaryForPlatform && summary
        ? summary.totals.views_count
        : rankedPublications.reduce((acc, p) => acc + (p.views_count || 0), 0);
    const totalLikes = activeSummaryBucket
      ? activeSummaryBucket.likes_count
      : useSummaryForPlatform && summary
        ? summary.totals.likes_count
        : rankedPublications.reduce((acc, p) => acc + (p.likes_count || 0), 0);
    const totalComments = activeSummaryBucket
      ? activeSummaryBucket.comments_count
      : useSummaryForPlatform && summary
        ? summary.totals.comments_count
        : rankedPublications.reduce(
            (acc, p) => acc + (p.comments_count || 0),
            0
          );
    const totalShares = activeSummaryBucket
      ? activeSummaryBucket.shares_count
      : useSummaryForPlatform && summary
        ? summary.totals.shares_count
        : rankedPublications.reduce((acc, p) => acc + (p.shares_count || 0), 0);
    const totalInteractions = activeSummaryBucket
      ? activeSummaryBucket.interactions_count
      : useSummaryForPlatform && summary
        ? summary.totals.interactions_count
        : totalLikes + totalComments + totalShares;
    const activePubsCount = activeSummaryBucket
      ? activeSummaryBucket.publications_count
      : useSummaryForPlatform && summary
        ? summary.totals.publications_count
        : rankedPublications.length;

    let erPercent = activeSummaryBucket
      ? activeSummaryBucket.engagement_rate_pct
      : useSummaryForPlatform && summary
        ? summary.totals.engagement_rate_pct
        : 0;

    if ((!useSummaryForPlatform || !summary) && totalViews > 0) {
      erPercent = Number(
        ((totalInteractions / Math.max(1, totalViews)) * 100).toFixed(2)
      );
    }

    let health: {
      label: string;
      description: string;
      badgeClass: string;
      textColor: string;
      dotColor: string;
    };

    if (totalViews < 50) {
      health = {
        label: "İlkin Telemetriya",
        description: "Baxış < 50 (soyuq başlanğıc mərhələsi)",
        badgeClass: "bg-white/[0.08] text-[#AEB6BE] border-white/[0.14]",
        textColor: "text-[#AEB6BE]",
        dotColor: "bg-[#8E969E]",
      };
    } else if (erPercent > 3.5) {
      health = {
        label: "Yüksək / Əla",
        description: "ER > 3.5% • Yüksək auditoriya reaksiyası",
        badgeClass: "bg-emerald-400/15 text-[#34D399] border-emerald-400/35",
        textColor: "text-[#34D399]",
        dotColor: "bg-[#34D399]",
      };
    } else if (erPercent >= 1.5) {
      health = {
        label: "Normal / Qənaətbəxş",
        description: "ER 1.5% - 3.5% • Sənaye standartına uyğun",
        badgeClass: "bg-[#E5B968]/15 text-[#F3D999] border-[#E5B968]/35",
        textColor: "text-[#F3D999]",
        dotColor: "bg-[#E5B968]",
      };
    } else {
      health = {
        label: "Zəif / Aşağı",
        description: "ER < 1.5% • Qarmaq optimizasiyası tövsiyə olunur",
        badgeClass: "bg-white/[0.06] text-[#9CA29C] border-white/[0.12]",
        textColor: "text-[#9CA29C]",
        dotColor: "bg-[#8E969E]",
      };
    }

    return {
      totalViews,
      totalLikes,
      totalComments,
      totalShares,
      totalInteractions,
      erPercent,
      health,
      activePubsCount,
    };
  }, [activeSummaryBucket, useSummaryForPlatform, summary, rankedPublications]);

  const funnelBreakdown = useMemo(() => {
    const views = erMetricCards.totalViews;
    const interactions = erMetricCards.totalInteractions;
    const intentCommentsCount = activeSummaryBucket
      ? activeSummaryBucket.intent_comments_count
      : summary
        ? summary.funnel.intent_comments
        : nicheComments.filter(
            (c) => c.is_intent_lead || c.buyer_lead_id !== null
          ).length;

    const leadsCount = activeSummaryBucket
      ? activeSummaryBucket.leads_count
      : summary
        ? summary.funnel.leads_count
        : filteredLeads.length;

    const showingsCount = activeSummaryBucket
      ? activeSummaryBucket.showings_count
      : summary
        ? summary.funnel.showings_count
        : (() => {
            const leadIdSet = new Set(filteredLeads.map((l) => l.id));
            const showingEventsCount = timelineEvents.filter(
              (e) =>
                e.event_type === "SHOWING_SCHEDULED" &&
                (!e.lead_id || leadIdSet.has(e.lead_id))
            ).length;
            const showingsFromLeads = filteredLeads.filter((l) =>
              [
                "VIEWING_SCHEDULED",
                "VIEWED",
                "NEGOTIATING",
                "DEPOSIT",
                "WON_CLOSED",
              ].includes(l.stage)
            ).length;
            return Math.max(showingsFromLeads, showingEventsCount);
          })();

    const closedCount = activeSummaryBucket
      ? activeSummaryBucket.won_count
      : summary
        ? summary.funnel.won_count
        : filteredLeads.filter((l) => l.stage === "WON_CLOSED").length;

    const totalCommissionAzn = activeSummaryBucket
      ? activeSummaryBucket.actual_commission_azn
      : summary
        ? summary.funnel.actual_commission_azn
        : filteredLeads.reduce(
            (acc, l) => acc + (l.actual_commission_azn || 0),
            0
          );

    const viewToEngRate =
      !activeSummaryBucket && useSummaryForPlatform && summary
        ? summary.funnel.view_to_engagement_pct
        : views > 0
          ? Number(((interactions / views) * 100).toFixed(1))
          : 0;
    const engToLeadRate =
      !activeSummaryBucket && useSummaryForPlatform && summary
        ? summary.funnel.engagement_to_lead_pct
        : interactions > 0
          ? Number(((leadsCount / interactions) * 100).toFixed(1))
          : 0;
    const leadToShowingRate =
      !activeSummaryBucket && summary
        ? summary.funnel.lead_to_showing_pct
        : leadsCount > 0
          ? Number(((showingsCount / leadsCount) * 100).toFixed(1))
          : 0;
    const showingToWonRate =
      !activeSummaryBucket && summary
        ? summary.funnel.showing_to_won_pct
        : showingsCount > 0
          ? Number(((closedCount / showingsCount) * 100).toFixed(1))
          : 0;

    return {
      stage1: {
        title: "1. Ümumi Baxış",
        subtitle: "Sosial mediada yayımlanan videolara toplam baxış sayı",
        value: views,
        badge: "Baxış Bazası",
        rateText: views > 0 ? "100%" : "0%",
      },
      stage2: {
        title: "2. Sosial Maraq və Şərhlər",
        subtitle: `${intentCommentsCount} alıcı niyyətli şərh daxil olmaqla`,
        value: interactions,
        badge: `${intentCommentsCount} Alıcı Niyyəti`,
        rateText: `${viewToEngRate}% baxışdan reaksiyaya`,
      },
      stage3: {
        title: "3. Qeydə Alınan Leadlər",
        subtitle: "WhatsApp bio linki və NLP ilə CRM-ə daxil olan alıcılar",
        value: leadsCount,
        badge: "kod:{id} İnteqrasiyası",
        rateText: `${engToLeadRate}% reaksiyadan lead-ə`,
      },
      stage4: {
        title: "4. Fiziki Baxış və Satış",
        subtitle: `${showingsCount} baxış təyin edilib • ${closedCount} uğurla satılıb`,
        value: closedCount,
        showingsCount,
        commissionAzn: totalCommissionAzn,
        badge: formatAzn(totalCommissionAzn),
        rateText: `${leadToShowingRate}% baxışa keçid • ${showingToWonRate}% satış`,
      },
    };
  }, [
    erMetricCards,
    activeSummaryBucket,
    summary,
    nicheComments,
    filteredLeads,
    timelineEvents,
  ]);

  const leaderboard = useMemo(() => {
    return rankedPublications
      .filter((p) => p.status === "PUBLISHED")
      .sort((a, b) => (b.views_count || 0) - (a.views_count || 0));
  }, [rankedPublications]);

  const groupedLeaderboard = useMemo(() => {
    if (platformFilter !== "ALL") {
      return leaderboard.map((item) => {
        const ov = metricOverrides[item.id];
        const raw = item as unknown as {
          reach_count?: number | null;
          avg_watch_sec?: number | null;
          saves_count?: number | null;
        };
        return {
          key: item.id,
          primary: item,
          totalViews: ov ? ov.views_count : item.views_count || 0,
          totalLikes: ov ? ov.likes_count : item.likes_count || 0,
          totalLeads: item.leads_count || 0,
          totalReach: Number(raw.reach_count || 0),
          totalSaves: Number(raw.saves_count || 0),
          avgWatchSec:
            typeof raw.avg_watch_sec === "number" && raw.avg_watch_sec > 0
              ? raw.avg_watch_sec
              : null,
          maxNer: item.ner_score,
          platforms: [item],
        };
      });
    }

    const groups = new Map<
      string,
      {
        key: string;
        primary: EnrichedPublication;
        totalViews: number;
        totalLikes: number;
        totalLeads: number;
        totalReach: number;
        totalSaves: number;
        avgWatchSec: number | null;
        watchWeightedSum: number;
        watchWeightViews: number;
        maxNer: number | null;
        platforms: EnrichedPublication[];
      }
    >();

    for (const item of leaderboard) {
      const key = item.listing_id || item.id;
      const ov = metricOverrides[item.id];
      const views = ov ? ov.views_count : item.views_count || 0;
      const likes = ov ? ov.likes_count : item.likes_count || 0;
      const raw = item as unknown as {
        reach_count?: number | null;
        avg_watch_sec?: number | null;
        saves_count?: number | null;
      };
      const reach = Number(raw.reach_count || 0);
      const saves = Number(raw.saves_count || 0);
      const watch =
        typeof raw.avg_watch_sec === "number" && raw.avg_watch_sec > 0
          ? raw.avg_watch_sec
          : null;
      const weight = watch !== null ? (views > 0 ? views : 1) : 0;
      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, {
          key,
          primary: item,
          totalViews: views,
          totalLikes: likes,
          totalLeads: item.leads_count || 0,
          totalReach: reach,
          totalSaves: saves,
          avgWatchSec: watch,
          watchWeightedSum: watch !== null ? watch * weight : 0,
          watchWeightViews: weight,
          maxNer: item.ner_score ?? null,
          platforms: [item],
        });
      } else {
        existing.totalViews += views;
        existing.totalLikes += likes;
        existing.totalLeads += item.leads_count || 0;
        existing.totalReach += reach;
        existing.totalSaves += saves;
        if (watch !== null) {
          existing.watchWeightedSum += watch * weight;
          existing.watchWeightViews += weight;
          existing.avgWatchSec = Number(
            (existing.watchWeightedSum / existing.watchWeightViews).toFixed(2),
          );
        }
        if (
          item.ner_score != null &&
          (existing.maxNer == null || item.ner_score > existing.maxNer)
        ) {
          existing.maxNer = item.ner_score;
        }
        existing.platforms.push(item);
      }
    }

    return Array.from(groups.values()).sort((a, b) => b.totalViews - a.totalViews);
  }, [leaderboard, platformFilter, metricOverrides]);

  const abHookMetrics = useMemo(() => {
    if (summary?.by_hook_type && selectedNiche === "ALL" && platformFilter === "ALL") {
      const pf = summary.by_hook_type.PRICE_FIRST;
      const lf = summary.by_hook_type.LOCATION_FIRST;
      return {
        priceFirst: {
          count: pf?.count ?? 0,
          avgViews: Math.round(pf?.avg_views ?? 0),
          avgLeads: Number((pf?.avg_leads ?? 0).toFixed(1)),
          avgNer: Number(
            (
              ((pf?.avg_views ?? 0) / 2200) * 0.6 +
              Math.min(1, pf?.avg_leads ?? 0) * 0.4
            ).toFixed(2)
          ),
        },
        locationFirst: {
          count: lf?.count ?? 0,
          avgViews: Math.round(lf?.avg_views ?? 0),
          avgLeads: Number((lf?.avg_leads ?? 0).toFixed(1)),
          avgNer: Number(
            (
              ((lf?.avg_views ?? 0) / 2200) * 0.6 +
              Math.min(1, lf?.avg_leads ?? 0) * 0.4
            ).toFixed(2)
          ),
        },
      };
    }

    const priceFirstPubs = rankedPublications.filter(
      (p) => p.render?.hook_type === "PRICE_FIRST"
    );
    const locationFirstPubs = rankedPublications.filter(
      (p) => p.render?.hook_type === "LOCATION_FIRST"
    );

    function calcMetrics(pubs: EnrichedPublication[]) {
      if (pubs.length === 0) {
        return { count: 0, avgViews: 0, avgLeads: 0, avgNer: 0 };
      }
      const sumViews = pubs.reduce((s, p) => s + (p.views_count || 0), 0);
      const sumLeads = pubs.reduce((s, p) => s + (p.leads_count || 0), 0);
      const sumNer = pubs.reduce((s, p) => s + (p.ner_score || 0), 0);
      return {
        count: pubs.length,
        avgViews: Math.round(sumViews / pubs.length),
        avgLeads: Number((sumLeads / pubs.length).toFixed(1)),
        avgNer: Number((sumNer / pubs.length).toFixed(2)),
      };
    }

    return {
      priceFirst: calcMetrics(priceFirstPubs),
      locationFirst: calcMetrics(locationFirstPubs),
    };
  }, [summary, rankedPublications, selectedNiche, platformFilter]);

  const abDurationMetrics = useMemo(() => {
    if (summary?.by_duration_bucket && selectedNiche === "ALL" && platformFilter === "ALL") {
      const sh = summary.by_duration_bucket.SHORT_25_30;
      const lg = summary.by_duration_bucket.LONG_40_50;
      return {
        short: {
          count: sh?.count ?? 0,
          avgViews: Math.round(sh?.avg_views ?? 0),
          avgLeads: Number((sh?.avg_leads ?? 0).toFixed(1)),
          avgNer: Number(
            (
              ((sh?.avg_views ?? 0) / 2200) * 0.6 +
              Math.min(1, sh?.avg_leads ?? 0) * 0.4
            ).toFixed(2)
          ),
        },
        long: {
          count: lg?.count ?? 0,
          avgViews: Math.round(lg?.avg_views ?? 0),
          avgLeads: Number((lg?.avg_leads ?? 0).toFixed(1)),
          avgNer: Number(
            (
              ((lg?.avg_views ?? 0) / 2200) * 0.6 +
              Math.min(1, lg?.avg_leads ?? 0) * 0.4
            ).toFixed(2)
          ),
        },
      };
    }

    const shortPubs = rankedPublications.filter(
      (p) => p.render?.duration_bucket === "SHORT_25_30"
    );
    const longPubs = rankedPublications.filter(
      (p) => p.render?.duration_bucket === "LONG_40_50"
    );

    function calcMetrics(pubs: EnrichedPublication[]) {
      if (pubs.length === 0) {
        return { count: 0, avgViews: 0, avgLeads: 0, avgNer: 0 };
      }
      const sumViews = pubs.reduce((s, p) => s + (p.views_count || 0), 0);
      const sumLeads = pubs.reduce((s, p) => s + (p.leads_count || 0), 0);
      const sumNer = pubs.reduce((s, p) => s + (p.ner_score || 0), 0);
      return {
        count: pubs.length,
        avgViews: Math.round(sumViews / pubs.length),
        avgLeads: Number((sumLeads / pubs.length).toFixed(1)),
        avgNer: Number((sumNer / pubs.length).toFixed(2)),
      };
    }

    return {
      short: calcMetrics(shortPubs),
      long: calcMetrics(longPubs),
    };
  }, [summary, rankedPublications, selectedNiche, platformFilter]);

  const filteredComments = useMemo(() => {
    return nicheComments.filter((c) => {
      if (commentFilter === "LEADS_ONLY") {
        return c.is_intent_lead || c.buyer_lead_id !== null;
      }
      if (commentFilter === "PRICE") return c.intent_category === "PRICE";
      if (commentFilter === "MORTGAGE") return c.intent_category === "MORTGAGE";
      if (commentFilter === "LOCATION") return c.intent_category === "LOCATION";
      return true;
    });
  }, [nicheComments, commentFilter]);

  const activeNicheTab =
    NICHE_TABS.find((t) => t.id === selectedNiche) || NICHE_TABS[0];
  const currentNicheMedian =
    perNicheMedians.get(selectedNiche) ?? perNicheMedians.get("GENERAL") ?? 2200;
  const snapshotsCount = summary?.totals.snapshots_count ?? snapshots.length;

  const weeklyAiData = useMemo(() => {
    const nowMs = Date.now();
    const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;
    const bakuNow = new Date(nowMs + BAKU_OFFSET_MS);
    const daysSinceMonday = (bakuNow.getUTCDay() + 6) % 7;
    const thisWeekStartMs =
      Date.UTC(
        bakuNow.getUTCFullYear(),
        bakuNow.getUTCMonth(),
        bakuNow.getUTCDate() - daysSinceMonday
      ) - BAKU_OFFSET_MS;
    const prevWeekStartMs = thisWeekStartMs - 7 * 24 * 60 * 60 * 1000;

    const thisWeekListingIds = new Set<string>();
    const prevWeekListingIds = new Set<string>();
    let thisWeekPlatformPosts = 0;
    let thisWeekViews = 0;
    let thisWeekLikes = 0;
    let thisWeekComments = 0;
    let thisWeekShares = 0;
    let prevWeekPlatformPosts = 0;
    let prevWeekViews = 0;
    let prevWeekLikes = 0;

    for (const p of publications) {
      if (p.status !== "PUBLISHED") continue;
      const ts = p.published_at ? new Date(p.published_at).getTime() : 0;
      const lid = p.listing_id || p.id;
      if (ts >= thisWeekStartMs) {
        thisWeekListingIds.add(lid);
        thisWeekPlatformPosts += 1;
        thisWeekViews += p.views_count || 0;
        thisWeekLikes += p.likes_count || 0;
        thisWeekComments += p.comments_count || 0;
        thisWeekShares += p.shares_count || 0;
      } else if (ts >= prevWeekStartMs) {
        prevWeekListingIds.add(lid);
        prevWeekPlatformPosts += 1;
        prevWeekViews += p.views_count || 0;
        prevWeekLikes += p.likes_count || 0;
      }
    }

    const thisWeekCount = thisWeekListingIds.size;
    const prevWeekCount = prevWeekListingIds.size;

    const recentComments = comments.slice(0, 8).map((c) => ({
      author: c.author_handle ?? null,
      text: (c.comment_text || "").slice(0, 140),
      is_lead: Boolean(c.is_intent_lead),
      channel: c.publication?.channel ?? null,
    }));

    const snapshotKey = [
      roadmap?.baku_today ?? "",
      thisWeekCount,
      thisWeekViews,
      thisWeekLikes,
      prevWeekCount,
      prevWeekViews,
      recentComments.length,
      JSON.stringify(roadmap?.social_sync_health ?? null),
    ].join("|");

    return {
      snapshotKey,
      payload: {
        daysSinceStart: roadmap?.days_since_start ?? 1,
        todayVideos: roadmap?.today_publications_stats ?? [],
        telemetry: roadmap
          ? {
              videosThisWeek: roadmap.milestones.videos_this_week,
              weeklyVideoTarget: roadmap.milestones.weekly_video_target,
              videos30d: roadmap.milestones.videos_30d,
              views30d: roadmap.milestones.views_30d,
              leads30d: roadmap.milestones.leads_30d,
              totalPublishedAllTime: roadmap.milestones.total_published_all_time,
              igErPct: roadmap.engagement_health?.ig_er_pct,
              tiktokErPct: roadmap.engagement_health?.tiktok_er_pct,
              avgWatchSec: roadmap.engagement_health?.avg_watch_sec,
              totalSaves: roadmap.engagement_health?.total_saves,
              igAccounts: roadmap.ig_account_insights,
              tiktokAccounts: roadmap.tiktok_account_insights,
              socialSyncHealth: roadmap.social_sync_health,
            }
          : undefined,
        weeklySummary: {
          thisWeekCount,
          thisWeekPlatformPosts,
          thisWeekViews,
          thisWeekLikes,
          thisWeekComments,
          thisWeekShares,
          prevWeekCount,
          prevWeekPlatformPosts,
          prevWeekViews,
          prevWeekLikes,
          recentComments,
        },
      },
      fallback: {
        tasks: {
          headline: `Bu həftə ${thisWeekCount} paylaşım edilib.`,
          detail: "Həftəlik planı və növbəti addımları Qərargahda müzakirə edə bilərsən.",
          tone: "normal" as const,
        },
        videos: {
          headline: `Son 7 gündə ${thisWeekViews.toLocaleString()} baxış toplanıb.`,
          detail: "Videoların gedişatı və şərhlər üzrə detallı analizi Qərargahda aça bilərsən.",
          tone: "normal" as const,
        },
        accounts: {
          headline: "3 hesabın həftəlik inkişafı izlənilir.",
          detail: "Səhifələrin böyümə sürətini və gələcək hədəfləri Qərargahda müzakirə et.",
          tone: "normal" as const,
        },
      },
    };
  }, [publications, comments, roadmap]);

  const studioAnalyticsModel = useMemo(() => {
    const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;
    const azDays = ["B", "B.e", "Ç.a", "Ç", "C.a", "C", "Ş"];
    const bucketCount = 7;
    const spanDays = Math.max(7, windowDays);
    const nowBaku = new Date(Date.now() + BAKU_OFFSET_MS);
    const endDayUtc = Date.UTC(
      nowBaku.getUTCFullYear(),
      nowBaku.getUTCMonth(),
      nowBaku.getUTCDate()
    );
    const startDayUtc = endDayUtc - (spanDays - 1) * 86_400_000;
    const bucketMs = (spanDays * 86_400_000) / bucketCount;

    const buckets = Array.from({ length: bucketCount }, (_, i) => {
      const bucketEndUtc = startDayUtc + (i + 1) * bucketMs - 1;
      const d = new Date(bucketEndUtc);
      const label =
        spanDays <= 7
          ? azDays[d.getUTCDay()] ?? `${d.getUTCDate()}`
          : `${String(d.getUTCDate()).padStart(2, "0")}.${String(
              d.getUTCMonth() + 1
            ).padStart(2, "0")}`;
      return { key: `b-${i}`, label, ig: 0, tt: 0, yt: 0 };
    });

    for (const p of rankedPublications) {
      const ov = metricOverrides[p.id];
      const views = Math.max(0, ov ? ov.views_count : Number(p.views_count || 0));
      if (!p.published_at || views === 0) continue;
      const t = Date.parse(p.published_at);
      if (!Number.isFinite(t)) continue;
      const tBaku = t + BAKU_OFFSET_MS;
      const idx = Math.floor((tBaku - startDayUtc) / bucketMs);
      if (idx < 0 || idx >= bucketCount) continue;
      const ch = String(p.channel || "").toUpperCase();
      if (ch.includes("TIKTOK")) buckets[idx].tt += views;
      else if (ch.includes("YOUTUBE")) buckets[idx].yt += views;
      else buckets[idx].ig += views;
    }

    const maxVal = Math.max(
      1,
      ...buckets.map((b) => Math.max(b.ig, b.tt, b.yt))
    );
    const stepX = bucketCount > 1 ? 508 / (bucketCount - 1) : 0;
    const makePts = (key: "ig" | "tt" | "yt") =>
      buckets.map((b, i) => ({
        x: 28 + i * stepX,
        y: 160 - (b[key] / maxVal) * 136,
      }));
    const smooth = (pts: Array<{ x: number; y: number }>) => {
      if (pts.length === 0) return "";
      let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const cx = ((p0.x + p1.x) / 2).toFixed(1);
        d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
      }
      return d;
    };
    const igPts = makePts("ig");
    const ttPts = makePts("tt");
    const ytPts = makePts("yt");
    const igLine = smooth(igPts);
    const igArea = `${igLine} L ${igPts[igPts.length - 1]?.x ?? 536} 160 L ${igPts[0]?.x ?? 28} 160 Z`;
    const ttLine = smooth(ttPts);
    const ytLine = smooth(ytPts);
    const hasYt = buckets.some((b) => b.yt > 0);

    const hookMax = Math.max(
      1,
      abHookMetrics.priceFirst.avgViews,
      abHookMetrics.locationFirst.avgViews,
      abDurationMetrics.short.avgViews,
      abDurationMetrics.long.avgViews
    );
    const hookRows = [
      {
        label: "Price-First (Qiymət Açılışı)",
        metric: `${formatCompactNumber(abHookMetrics.priceFirst.avgViews)} ort. · ${abHookMetrics.priceFirst.avgLeads} lead`,
        pct: Math.round((abHookMetrics.priceFirst.avgViews / hookMax) * 100),
      },
      {
        label: "Location-First (Məkan Açılışı)",
        metric: `${formatCompactNumber(abHookMetrics.locationFirst.avgViews)} ort. · ${abHookMetrics.locationFirst.avgLeads} lead`,
        pct: Math.round((abHookMetrics.locationFirst.avgViews / hookMax) * 100),
      },
      {
        label: "25–30 san (Qısa Format)",
        metric: `${formatCompactNumber(abDurationMetrics.short.avgViews)} ort. · ${abDurationMetrics.short.avgLeads} lead`,
        pct: Math.round((abDurationMetrics.short.avgViews / hookMax) * 100),
      },
      {
        label: "40–50 san (Ətraflı Format)",
        metric: `${formatCompactNumber(abDurationMetrics.long.avgViews)} ort. · ${abDurationMetrics.long.avgLeads} lead`,
        pct: Math.round((abDurationMetrics.long.avgViews / hookMax) * 100),
      },
    ];

    const accounts = (
      [
        { niche: "GENERAL" as const, fallbackHandle: "@bakuestate.official" },
        { niche: "LUXURY" as const, fallbackHandle: "@bakuestate.premium" },
        { niche: "AFFORDABLE" as const, fallbackHandle: "@baku.serfeli.evler" },
      ]
    ).map((a) => {
      const bucket = summary?.by_niche?.[a.niche];
      const localPubs = publications.filter(
        (p) => (p.channel_niche || pubNicheMap.get(p.id) || "GENERAL") === a.niche
      );
      const views = bucket
        ? bucket.views_count
        : localPubs.reduce((s, p) => s + Number(p.views_count || 0), 0);
      const leadsCount = bucket
        ? bucket.leads_count
        : localPubs.reduce(
            (s, p) => s + (commentsByPub.get(p.id)?.leads ?? 0),
            0
          );
      const postsCount = bucket ? bucket.publications_count : localPubs.length;
      return {
        niche: a.niche,
        handle: channelProfiles?.[a.niche]?.handle?.trim() || a.fallbackHandle,
        views,
        badge: leadsCount > 0 ? `${leadsCount} sorğu` : `${postsCount} video`,
      };
    });

    return {
      buckets,
      igLine,
      igArea,
      ttLine,
      ytLine,
      hasYt,
      hookRows,
      accounts,
    };
  }, [
    windowDays,
    rankedPublications,
    metricOverrides,
    abHookMetrics,
    abDurationMetrics,
    summary,
    publications,
    pubNicheMap,
    commentsByPub,
    channelProfiles,
  ]);

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="inline-flex items-center rounded-full border border-[#E5B968]/30 bg-[#E5B968]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#F3D999]">
            Sosial İntellekt &amp; 4-Pilləli Qıf
          </span>
          <h1 className="mt-1.5 text-xl font-bold tracking-tight text-white sm:text-[26px]">
            Sosial Media Analitikası
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA29C]">
          <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.12] bg-[#191D22]/60 backdrop-blur-xl p-1">
            <button
              type="button"
              onClick={() => setActiveView("analytics")}
              className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition border ${
                activeView === "analytics"
                  ? "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/40"
                  : "border-transparent text-[#AEB6BE] hover:text-white"
              }`}
            >
              Analitika
            </button>
            <button
              type="button"
              onClick={() => setActiveView("roadmap")}
              className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition border ${
                activeView === "roadmap"
                  ? "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/40"
                  : "border-transparent text-[#AEB6BE] hover:text-white"
              }`}
            >
              Yol Xəritəsi
            </button>
            <button
              type="button"
              onClick={() => setActiveView("evolution")}
              className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition border ${
                activeView === "evolution"
                  ? "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/40"
                  : "border-transparent text-[#AEB6BE] hover:text-white"
              }`}
            >
              AI Təkamül
            </button>
          </div>
          <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.12] bg-[#191D22]/60 backdrop-blur-xl p-1">
            {WINDOW_DAY_OPTIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setWindowDays(d);
                  if (isServerPaginated) {
                    navigateWithParams({ days: String(d) }, true);
                  }
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition border ${
                  windowDays === d
                    ? "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/40"
                    : "border-transparent text-[#AEB6BE] hover:text-white"
                }`}
              >
                {d} gün
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={syncingIg}
            onClick={async () => {
              setSyncingIg(true);
              setSyncIgMsg(null);
              try {
                const res = await fetch("/api/analytics/sync-instagram", {
                  method: "POST",
                });
                const json = await res.json().catch(() => null);
                if (res.ok && json?.ok) {
                  setSyncIgMsg(`IG yeniləndi (${json.updated_count} video)`);
                  router.refresh();
                } else {
                  setSyncIgMsg(json?.error || "IG sinxronizasiya xətası");
                }
              } catch {
                setSyncIgMsg("Şəbəkə xətası");
              } finally {
                setSyncingIg(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-400/[0.12] px-3 py-1.5 text-[11px] font-semibold text-[#34D399] hover:bg-emerald-400/20 transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${syncingIg ? "animate-spin" : ""}`} />
            <span>{syncingIg ? "IG Yenilənir..." : "IG Yenilə"}</span>
          </button>
          {syncIgMsg && (
            <span className="text-[11px] text-[#34D399]">{syncIgMsg}</span>
          )}
          <button
            type="button"
            disabled={syncingTt}
            onClick={async () => {
              setSyncingTt(true);
              setSyncTtMsg(null);
              try {
                const res = await fetch("/api/analytics/sync-tiktok", {
                  method: "POST",
                });
                const json = await res.json().catch(() => null);
                if (res.ok && json?.ok) {
                  setSyncTtMsg(`TikTok yeniləndi (${json.updated_count} video)`);
                  router.refresh();
                } else {
                  setSyncTtMsg(json?.error || "TikTok sinxronizasiya xətası");
                }
              } catch {
                setSyncTtMsg("Şəbəkə xətası");
              } finally {
                setSyncingTt(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#8CC4FF]/35 bg-[#8CC4FF]/[0.12] px-3 py-1.5 text-[11px] font-semibold text-[#8CC4FF] hover:bg-[#8CC4FF]/20 transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${syncingTt ? "animate-spin" : ""}`} />
            <span>{syncingTt ? "TikTok Yenilənir..." : "TikTok Yenilə"}</span>
          </button>
          {syncTtMsg && (
            <span className="text-[11px] text-[#8CC4FF]">{syncTtMsg}</span>
          )}
          <input
            ref={ssInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            className="hidden"
            onChange={async (e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length === 0) return;
              setImportingSs(true);
              setSsMsg(files.length > 1 ? `0/${files.length} oxunur...` : null);
              let okCount = 0;
              const tags: string[] = [];
              const errors: string[] = [];
              let singleSuccessMsg: string | null = null;
              try {
                for (let i = 0; i < files.length; i++) {
                  if (files.length > 1) {
                    setSsMsg(`${i + 1}/${files.length} oxunur...`);
                  }
                  const fd = new FormData();
                  fd.append("image", files[i]);
                  try {
                    const res = await fetch("/api/analytics/import-screenshot", {
                      method: "POST",
                      body: fd,
                    });
                    const json = (await res.json().catch(() => null)) as {
                      ok?: boolean;
                      error?: string;
                      bina_id?: string | null;
                      extracted?: {
                        views_count?: number | null;
                        avg_watch_sec?: number | null;
                        saves_count?: number | null;
                      };
                    } | null;
                    if (res.ok && json?.ok) {
                      okCount++;
                      const tag = json.bina_id ? `#${json.bina_id}` : "Video";
                      if (!tags.includes(tag)) tags.push(tag);
                      if (files.length === 1) {
                        const parts: string[] = [];
                        if (json.extracted?.views_count != null)
                          parts.push(`${json.extracted.views_count} baxış`);
                        if (json.extracted?.avg_watch_sec != null)
                          parts.push(`${json.extracted.avg_watch_sec}s`);
                        if (json.extracted?.saves_count != null)
                          parts.push(`${json.extracted.saves_count} save`);
                        singleSuccessMsg = `${tag} yeniləndi (${parts.join(", ") || "OK"})`;
                      }
                    } else {
                      errors.push(json?.error || "SS oxuna bilmədi");
                    }
                  } catch {
                    errors.push("Şəbəkə xətası");
                  }
                }
                if (okCount > 0) {
                  router.refresh();
                }
                if (files.length === 1) {
                  setSsMsg(singleSuccessMsg || errors[0] || "SS oxuna bilmədi");
                } else if (errors.length === 0) {
                  setSsMsg(`${okCount}/${files.length} SS yeniləndi (${tags.join(", ")})`);
                } else {
                  setSsMsg(`${okCount}/${files.length} SS yeniləndi • ${errors.length} xəta: ${errors[0]}`);
                }
              } finally {
                setImportingSs(false);
              }
            }}
          />
          <button
            type="button"
            disabled={importingSs}
            onClick={() => ssInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 px-3 py-1.5 text-[11px] font-semibold text-[#F3D999] hover:bg-[#E5B968]/25 transition disabled:opacity-50"
            title="TikTok Studio və ya Instagram ekran görüntüsündən baxış, save və orta baxış müddətini avtomatik oxuyur"
          >
            <Upload className={`h-3 w-3 ${importingSs ? "animate-pulse" : ""}`} />
            <span>{importingSs ? "SS Oxunur..." : "SS-dən Oxu (AI)"}</span>
          </button>
          {ssMsg && (
            <span className="text-[11px] text-[#F3D999]">{ssMsg}</span>
          )}
          <span className="flex h-2 w-2 rounded-full bg-[#34D399] animate-pulse" />
          <span>
            SQL Telemetriya • {snapshotsCount} Snapshot • Son {windowDays} gün
          </span>
        </div>
      </div>

      {/* Roadmap View */}
      {activeView === "roadmap" && roadmap ? (
        <GrowthRoadmapPanel
          roadmap={roadmap}
          memberRole={memberRole}
          onRoadmapUpdated={(next) => setRoadmap(next)}
        />
      ) : activeView === "roadmap" ? (
        <div className="exec-card p-6 text-xs text-[#9CA29C]">
          Yol xəritəsi məlumatları mövcud deyil.
        </div>
      ) : null}

      {/* AI Evolution View */}
      {activeView === "evolution" && (
        <div className="space-y-6">
          <ListingSelectionPanel
            selectionEvolution={selectionEvolution}
            binaFilterCatalog={binaFilterCatalog}
            stats={listingSelectionStats}
          />
          <AdaptiveEvolutionPanel
            evolution={adaptiveEvolution}
            creativePlaybook={creativePlaybook}
            recentRenders={recentRenders}
            publications={publications}
          />
        </div>
      )}

      {/* 1. Account Filter Tabs */}
      {activeView === "analytics" && (
        <>
      <SocialSyncAlertBanner health={roadmap?.social_sync_health} />
      <AiBriefCards
        scope="weekly"
        sectionTitle="AI Həftəlik Analiz"
        requestPayload={weeklyAiData.payload}
        snapshotKey={weeklyAiData.snapshotKey}
        fallback={weeklyAiData.fallback}
      />
      <div className="exec-card p-4">
        <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#E5B968]" />
            <span className="text-xs font-semibold text-white">
              Kanal &amp; Niş Filtri:
            </span>
          </div>
          <span className="text-[11px] font-mono text-[#9CA29C]">
            Aktiv Niş Medianı:{" "}
            <span className="font-bold text-[#F3D999]">
              {formatCompactNumber(currentNicheMedian)} baxış
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {NICHE_TABS.map((tab) => {
            const isSelected = selectedNiche === tab.id;
            const count = nicheCounts[tab.id] ?? 0;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSelectedNiche(tab.id);
                  if (isServerPaginated) {
                    navigateWithParams(
                      { niche: tab.id === "ALL" ? null : tab.id },
                      true
                    );
                  }
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-medium border transition-all ${
                  isSelected
                    ? tab.activeClass
                    : "border-white/[0.10] bg-white/[0.045] text-[#AEB6BE] hover:text-white hover:bg-white/[0.08] hover:border-white/20"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-mono font-semibold ${
                    isSelected
                      ? "bg-[#121519]/60 text-white"
                      : "bg-white/[0.08] text-[#9CA29C]"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}

          <div className="ml-auto inline-flex items-center gap-1 rounded-xl border border-white/[0.10] bg-[#121519]/55 p-1">
            {(
              [
                { id: "ALL", label: "Hamısı" },
                { id: "INSTAGRAM_REELS", label: "Instagram Reels" },
                { id: "TIKTOK", label: "TikTok" },
              ] as const
            ).map((plat) => (
              <button
                key={plat.id}
                type="button"
                onClick={() => setPlatformFilter(plat.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition border ${
                  platformFilter === plat.id
                    ? "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/40"
                    : "border-transparent text-[#AEB6BE] hover:text-white"
                }`}
              >
                {plat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Platforma Müqayisəsi & Bağlı Profil Linkləri */}
        <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5B968]/30 bg-[#E5B968]/[0.08] px-2.5 py-1 text-[#F3D999]">
              <span>📸 Instagram Reels:</span>
              <span className="font-mono font-semibold">{platformBreakdown.ig.count} paylaşım</span>
              <span className="text-[#8E969E]">·</span>
              <span className="font-mono">{formatCompactNumber(platformBreakdown.ig.views)} baxış</span>
              <span className="text-[#8E969E]">·</span>
              <span className="font-mono text-[#34D399]">{platformBreakdown.ig.leads} lead</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#8CC4FF]/30 bg-[#8CC4FF]/[0.08] px-2.5 py-1 text-[#8CC4FF]">
              <span>🎵 TikTok:</span>
              <span className="font-mono font-semibold">{platformBreakdown.tt.count} paylaşım</span>
              <span className="text-[#8E969E]">·</span>
              <span className="font-mono">{formatCompactNumber(platformBreakdown.tt.views)} baxış</span>
              <span className="text-[#8E969E]">·</span>
              <span className="font-mono text-[#34D399]">{platformBreakdown.tt.leads} lead</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["LUXURY", "AFFORDABLE", "GENERAL"] as const).map((niche) => {
              const prof = channelProfiles[niche];
              if (!prof?.url && !prof?.tiktok_url) return null;
              const shortTag =
                niche === "LUXURY" ? "Premium" : niche === "AFFORDABLE" ? "Sərfəli" : "Official";
              return (
                <span key={niche} className="inline-flex items-center gap-1 rounded-lg border border-white/[0.10] bg-white/[0.045] px-2 py-0.5 text-[10px] text-[#AEB6BE]">
                  <span className="font-semibold text-white">{shortTag}:</span>
                  {prof.url && (
                    <a href={prof.url} target="_blank" rel="noreferrer" className="text-[#F3D999] hover:underline">
                      IG
                    </a>
                  )}
                  {prof.url && prof.tiktok_url && <span className="text-[#8E969E]">/</span>}
                  {prof.tiktok_url && (
                    <a href={prof.tiktok_url} target="_blank" rel="noreferrer" className="text-[#8CC4FF] hover:underline">
                      TikTok
                    </a>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Compact Inline Studio Performance Bar */}
      <section className="exec-card px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 tabular-nums">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2.5">
            <span className="text-[12px] text-[#AEB6BE]">Baxış ({windowDays}g):</span>
            <span className="font-mono text-[16px] font-bold text-white">
              {formatCompactNumber(erMetricCards.totalViews)}
            </span>
            <span className="text-[11px] text-emerald-300">
              ({erMetricCards.activePubsCount} video)
            </span>
          </div>

          <span className="hidden sm:block h-4 w-px bg-white/[0.10]" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <span className="text-[12px] text-[#AEB6BE]">ER%:</span>
            <span className="font-mono text-[16px] font-bold text-white">
              {erMetricCards.erPercent}%
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border ${erMetricCards.health.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${erMetricCards.health.dotColor}`} />
              <span>{erMetricCards.health.label}</span>
            </span>
          </div>

          <span className="hidden sm:block h-4 w-px bg-white/[0.10]" aria-hidden="true" />

          <div className="flex items-center gap-2 text-[12px]">
            <span className="text-[#AEB6BE]">Reaksiyalar:</span>
            <span className="font-mono text-[15px] font-bold text-white">
              {formatCompactNumber(erMetricCards.totalInteractions)}
            </span>
            <span className="text-[11px] text-[#9CA29C]">
              ({formatCompactNumber(erMetricCards.totalLikes)} bəyənmə · {formatCompactNumber(erMetricCards.totalComments)} şərh)
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-[#E5B968]/30 bg-[#E5B968]/10 px-3 py-1">
          <DollarSign className="h-3.5 w-3.5 text-[#F3D999]" />
          <span className="text-[11.5px] font-medium text-[#F3D999]">Satış &amp; Komissiya:</span>
          <span className="font-mono text-[14px] font-bold text-[#F3D999]">
            {formatAzn(funnelBreakdown.stage4.commissionAzn)}
          </span>
          <span className="text-[11px] font-semibold text-emerald-300">
            ({funnelBreakdown.stage4.value})
          </span>
        </div>
      </section>

      {/* 2.5 Studio 7/5 Section: Multi-Platform View Curve + Winning Hooks + 3-Account Balance */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <section className="exec-card lg:col-span-7 flex flex-col justify-between p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <h2 className="text-[16px] font-bold text-white">
                Platformalar üzrə {windowDays} Günlük Baxış Dinamikası
              </h2>
              <p className="text-[12px] text-[#9CA29C]">
                Instagram, TikTok{studioAnalyticsModel.hasYt ? " və YouTube" : ""} paylaşımlarının real izlənmə trendi
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11.5px] text-[#C2C7C1]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#E5B968]" />
                Instagram
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#34D399]" />
                TikTok
              </span>
              {studioAnalyticsModel.hasYt && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#8CC4FF]" />
                  YouTube
                </span>
              )}
            </div>
          </div>

          <svg
            viewBox="0 0 560 190"
            className="h-[210px] w-full overflow-visible"
            role="img"
            aria-label="Platformalar üzrə baxış dinamikası qrafiki"
          >
            <defs>
              <linearGradient id="anaGoldFillReal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E5B968" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#E5B968" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {[30, 75, 120, 160].map((y) => (
              <line
                key={y}
                x1="20"
                y1={y}
                x2="540"
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray="3 4"
              />
            ))}
            <path d={studioAnalyticsModel.igArea} fill="url(#anaGoldFillReal)" />
            <path
              d={studioAnalyticsModel.igLine}
              fill="none"
              stroke="#E5B968"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <path
              d={studioAnalyticsModel.ttLine}
              fill="none"
              stroke="#34D399"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {studioAnalyticsModel.hasYt && (
              <path
                d={studioAnalyticsModel.ytLine}
                fill="none"
                stroke="#8CC4FF"
                strokeWidth="2"
                strokeLinecap="round"
              />
            )}
            {studioAnalyticsModel.buckets.map((b, idx) => (
              <text
                key={b.key}
                x={28 + idx * 84.6}
                y="180"
                textAnchor="middle"
                className="fill-[#9CA29C] font-mono text-[11px]"
              >
                {b.label}
              </text>
            ))}
          </svg>
        </section>

        <div className="lg:col-span-5 space-y-5">
          <section className="rounded-2xl border border-[#E5B968]/30 bg-[#E5B968]/[0.08] p-5 backdrop-blur-xl shadow-[0_1px_0_0_rgba(255,255,255,0.14)_inset]">
            <div className="flex items-center justify-between pb-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-[#F3D999]" />
                <h2 className="text-[15.5px] font-bold text-white">
                  Qazanan A/B Hook Formatları
                </h2>
              </div>
              <span className="font-mono text-[11px] text-[#F3D999]">Real Data</span>
            </div>
            <div className="space-y-2.5 pt-1">
              {studioAnalyticsModel.hookRows.map((h) => (
                <div key={h.label} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="font-medium text-white truncate">{h.label}</span>
                    <span className="font-mono text-[11px] text-emerald-300 shrink-0">
                      {h.metric}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[#E5B968] transition-all"
                      style={{ width: `${Math.max(h.pct > 0 ? 6 : 0, h.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="exec-card p-5">
            <h2 className="pb-3 text-[15.5px] font-bold text-white">
              3 Hesabın Həftəlik Balansı
            </h2>
            <div className="space-y-2.5">
              {studioAnalyticsModel.accounts.map((acc) => (
                <div
                  key={acc.niche}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#121519]/55 px-3.5 py-2.5 text-[12.5px] transition hover:border-[#E5B968]/25 hover:bg-[#161A20]/80"
                >
                  <span className="font-mono font-semibold text-white truncate">
                    {acc.handle}
                  </span>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                    <span className="font-mono text-[#F3D999]">
                      {formatCompactNumber(acc.views)}
                    </span>
                    <span className="rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                      {acc.badge}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* 3. Real 4-Tier Pipeline Funnel */}
      <div className="exec-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-[#E5B968]/15 p-1.5 text-[#F3D999] border border-[#E5B968]/30">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                4-Pilləli Sosial Qıf &amp; Real Atribusiya
              </h2>
              <p className="text-[11px] text-[#9CA29C]">
                Video Baxış → Sosial Reaksiyalar → WhatsApp / Bio Leadləri →
                Fiziki Baxış və Satış
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-[#F3D999] bg-[#121519]/60 px-2.5 py-1 rounded-lg border border-white/[0.10]">
            kod:&#123;bina_id&#125; İzləmə Sistemi
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative rounded-xl border border-[#8CC4FF]/25 bg-white/[0.045] hover:bg-white/[0.07] transition p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-[#8CC4FF]/15 px-2 py-0.5 text-[10px] font-bold text-[#8CC4FF] border border-[#8CC4FF]/30">
                Pillə 1
              </span>
              <span className="text-[11px] font-mono text-[#9CA29C]">
                {funnelBreakdown.stage1.rateText}
              </span>
            </div>
            <h3 className="text-xs font-semibold text-[#F2F4F0]">
              {funnelBreakdown.stage1.title}
            </h3>
            <p className="font-mono text-2xl font-extrabold text-[#8CC4FF]">
              {formatCompactNumber(funnelBreakdown.stage1.value)}
            </p>
            <p className="text-[11px] text-[#9CA29C] leading-tight">
              {funnelBreakdown.stage1.subtitle}
            </p>
          </div>

          <div className="relative rounded-xl border border-white/[0.12] bg-white/[0.045] hover:bg-white/[0.07] transition p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-white/[0.10] px-2 py-0.5 text-[10px] font-bold text-white border border-white/[0.16]">
                Pillə 2
              </span>
              <span className="text-[11px] font-mono text-[#34D399] font-semibold">
                {funnelBreakdown.stage2.rateText}
              </span>
            </div>
            <h3 className="text-xs font-semibold text-[#F2F4F0]">
              {funnelBreakdown.stage2.title}
            </h3>
            <p className="font-mono text-2xl font-extrabold text-white">
              {formatCompactNumber(funnelBreakdown.stage2.value)}
            </p>
            <p className="text-[11px] text-[#9CA29C] leading-tight">
              {funnelBreakdown.stage2.subtitle}
            </p>
            <div className="pt-2 border-t border-dashed border-white/[0.10] flex items-center gap-1 text-[10px] text-[#AEB6BE] font-mono">
              <MessageSquare className="h-3 w-3 text-[#8CC4FF]" />
              <span>{funnelBreakdown.stage2.badge}</span>
            </div>
          </div>

          <div className="relative rounded-xl border border-emerald-400/25 bg-white/[0.045] hover:bg-white/[0.07] transition p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-emerald-400/15 px-2 py-0.5 text-[10px] font-bold text-[#34D399] border border-emerald-400/30">
                Pillə 3
              </span>
              <span className="text-[11px] font-mono text-[#34D399] font-semibold">
                {funnelBreakdown.stage3.rateText}
              </span>
            </div>
            <h3 className="text-xs font-semibold text-[#F2F4F0]">
              {funnelBreakdown.stage3.title}
            </h3>
            <p className="font-mono text-2xl font-extrabold text-[#34D399]">
              {funnelBreakdown.stage3.value} Lead
            </p>
            <p className="text-[11px] text-[#9CA29C] leading-tight">
              {funnelBreakdown.stage3.subtitle}
            </p>
            <div className="pt-2 border-t border-dashed border-white/[0.10] flex items-center gap-1 text-[10px] text-[#34D399] font-mono">
              <Sparkles className="h-3 w-3" />
              <span>{funnelBreakdown.stage3.badge}</span>
            </div>
          </div>

          <div className="relative rounded-xl border border-[#E5B968]/35 bg-[#E5B968]/[0.08] p-4 space-y-2 shadow-[0_1px_0_0_rgba(255,255,255,0.12)_inset]">
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-[#E5B968]/20 px-2 py-0.5 text-[10px] font-bold text-[#F3D999] border border-[#E5B968]/35">
                Pillə 4
              </span>
              <span className="text-[11px] font-mono text-[#F3D999] font-semibold">
                {funnelBreakdown.stage4.rateText}
              </span>
            </div>
            <h3 className="text-xs font-semibold text-white">
              {funnelBreakdown.stage4.title}
            </h3>
            <p className="font-mono text-2xl font-extrabold text-[#F3D999]">
              {funnelBreakdown.stage4.badge}
            </p>
            <p className="text-[11px] text-[#E8ECE5]/80 leading-tight">
              {funnelBreakdown.stage4.subtitle}
            </p>
            <div className="pt-2 border-t border-dashed border-[#E5B968]/25 flex items-center justify-between text-[10px] font-mono text-[#F3D999]">
              <span>{funnelBreakdown.stage4.showingsCount} baxış</span>
              <span className="font-bold text-[#34D399] inline-flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3 text-[#34D399]" />
                <span>{funnelBreakdown.stage4.value} satış qapandı</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Top-Performing Video Leaderboard + Server Pagination */}
      <div className="exec-card p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-[#E5B968]/15 p-1.5 text-[#F3D999] border border-[#E5B968]/30">
              <Trophy className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Top Video Reytinqi ({activeNicheTab.label})
              </h2>
              <p className="text-[11px] text-[#9CA29C]">
                Ən çox baxış və müştəri sorğusu gətirən paylaşımlar
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-[#9CA29C]">
            {platformFilter === "ALL"
              ? `Cəmi ${groupedLeaderboard.length} video`
              : `Cəmi ${groupedLeaderboard.length} paylaşım`}
          </span>
        </div>

        {groupedLeaderboard.length === 0 ? (
          <div className="py-10 text-center text-[#8E969E] text-xs">
            Seçilmiş niş üzrə hələlik telemetriya toplanmış video paylaşımı
            yoxdur.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.08]">
            {groupedLeaderboard.map((group, index) => {
              const item = group.primary;
              const thumb = item.listing?.photo_urls?.[0];
              const rank = (currentPage - 1) * pageSize + index + 1;
              const medalColor =
                rank === 1
                  ? "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/45"
                  : rank === 2
                    ? "bg-white/[0.14] text-white border-white/30"
                    : rank === 3
                      ? "bg-[#E5B968]/[0.12] text-[#E5B968] border-[#E5B968]/30"
                      : "bg-white/[0.045] text-[#9CA29C] border-white/[0.10]";

              const itemNiche =
                item.channel_niche || pubNicheMap.get(item.id) || "GENERAL";
              const listingSlug =
                item.listing?.bina_id || item.listing?.id || item.listing_id;

              const isExpanded = expandedVideoKey === group.key;

              return (
                <div key={group.key} className="py-1">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      setExpandedVideoKey((prev) =>
                        prev === group.key ? null : group.key,
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setExpandedVideoKey((prev) =>
                          prev === group.key ? null : group.key,
                        );
                      }
                    }}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5 px-2.5 rounded-xl transition cursor-pointer ${
                      isExpanded
                        ? "bg-white/[0.08] ring-1 ring-[#E5B968]/35"
                        : "hover:bg-white/[0.05]"
                    }`}
                  >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${medalColor}`}
                    >
                      {rank}
                    </span>

                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/[0.12] bg-[#121519]/75">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt="Listing thumb"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#8E969E]">
                          <Video className="h-5 w-5" />
                        </div>
                      )}
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        {listingSlug && (
                          <Link
                            href={`/listings/${listingSlug}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-xs font-bold text-[#F3D999] hover:underline"
                          >
                            {item.listing?.bina_id
                              ? `#${item.listing.bina_id}`
                              : "OFF-MARKET"}
                          </Link>
                        )}
                        <span className="text-xs font-semibold text-white line-clamp-1">
                          {item.listing?.title ||
                            item.listing?.location ||
                            "Mənzil"}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9CA29C]">
                        {Number(item.listing?.price_azn_normalized) > 0 && (
                          <span className="font-mono font-semibold text-[#F3D999]">
                            {formatAzn(item.listing!.price_azn_normalized!)}
                          </span>
                        )}
                        {item.render?.hook_type && (
                          <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-[#F3D999] border border-white/[0.10]">
                            {HOOK_TYPE_LABELS[item.render.hook_type]}
                          </span>
                        )}
                        {item.render?.duration_bucket && (
                          <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-[#8CC4FF] border border-white/[0.10]">
                            {
                              DURATION_BUCKET_LABELS[
                                item.render.duration_bucket
                              ]
                            }
                          </span>
                        )}
                        <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-mono text-[#AEB6BE] border border-white/[0.10]">
                          {item.target_account_handle || itemNiche}
                        </span>
                        {group.platforms.map((p) => {
                          const ov = metricOverrides[p.id];
                          const pViews = ov ? ov.views_count : p.views_count || 0;
                          const isTt = (p.channel || "").toUpperCase() === "TIKTOK";
                          return (
                            <span
                              key={p.id}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold border ${
                                isTt
                                  ? "bg-[#8CC4FF]/[0.12] text-[#8CC4FF] border-[#8CC4FF]/30"
                                  : "bg-[#E5B968]/[0.12] text-[#F3D999] border-[#E5B968]/30"
                              }`}
                            >
                              <span>{isTt ? "TikTok" : "IG"}: {formatCompactNumber(pViews)}</span>
                              {p.post_url && (
                                <a
                                  href={p.post_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="underline hover:text-white ml-0.5"
                                >
                                  Aç
                                </a>
                              )}
                              {canEditMetrics && (
                                <button
                                  type="button"
                                  title={`${isTt ? "TikTok" : "IG"} statistikasını yenilə`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingPub(p);
                                    setEditViews(String(ov ? ov.views_count : p.views_count || 0));
                                    setEditLikes(String(ov ? ov.likes_count : p.likes_count || 0));
                                    setEditComments(String(ov ? ov.comments_count : p.comments_count || 0));
                                    setEditShares(String(ov ? ov.shares_count : p.shares_count || 0));
                                    setMetricsError(null);
                                  }}
                                  className="ml-0.5 opacity-75 hover:opacity-100"
                                >
                                  <Pencil className="h-2.5 w-2.5 inline" />
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 sm:gap-6 self-end sm:self-center">
                    <div className="text-right">
                      <p className="font-mono text-xs font-bold text-white flex items-center gap-1 justify-end">
                        <Eye className="h-3 w-3 text-[#8CC4FF]" />
                        <span>{formatCompactNumber(group.totalViews)}</span>
                      </p>
                      <p className="text-[10px] text-[#9CA29C]">
                        {group.totalReach > 0
                          ? `${formatCompactNumber(group.totalReach)} nəfər`
                          : "baxış"}
                      </p>
                    </div>

                    {(group.avgWatchSec !== null || group.totalSaves > 0) && (
                      <div className="text-right hidden sm:block">
                        <p className="font-mono text-xs font-bold text-[#34D399]">
                          {group.avgWatchSec !== null ? `${group.avgWatchSec}s` : `${group.totalSaves} save`}
                        </p>
                        <p className="text-[10px] text-[#9CA29C]">
                          {group.avgWatchSec !== null ? "orta baxış" : "saxlama"}
                        </p>
                      </div>
                    )}

                    <div className="text-right">
                      <p className="font-mono text-xs font-bold text-white flex items-center gap-1 justify-end">
                        <Heart className="h-3 w-3 text-rose-400" />
                        <span>{formatCompactNumber(group.totalLikes)}</span>
                      </p>
                      <p className="text-[10px] text-[#9CA29C]">like</p>
                    </div>

                    <div className="text-right">
                      <p className="font-mono text-xs font-bold text-[#F3D999] flex items-center gap-1 justify-end">
                        <Users className="h-3 w-3 text-[#E5B968]" />
                        <span>{group.totalLeads} lead</span>
                      </p>
                      <p className="text-[10px] text-[#9CA29C]">
                        NER:{" "}
                        <span className="font-mono font-bold text-[#F3D999]">
                          {group.maxNer ?? "—"}
                        </span>
                      </p>
                    </div>

                    {item.post_url && (
                      <a
                        href={item.post_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="exec-btn-secondary text-xs px-2.5 py-1.5 shrink-0"
                      >
                        <span>Aç</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <ChevronDown
                      className={`h-4 w-4 text-[#8E969E] shrink-0 transition-transform ${
                        isExpanded ? "rotate-180 text-[#F3D999]" : ""
                      }`}
                    />
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-1.5 mb-2 mx-2 rounded-xl border border-white/[0.10] bg-[#121519]/55 p-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {group.platforms.map((p) => {
                        const ov = metricOverrides[p.id];
                        const pViews = ov ? ov.views_count : p.views_count || 0;
                        const pLikes = ov ? ov.likes_count : p.likes_count || 0;
                        const pComments = ov ? ov.comments_count : p.comments_count || 0;
                        const pShares = ov ? ov.shares_count : p.shares_count || 0;
                        const raw = p as unknown as {
                          reach_count?: number | null;
                          avg_watch_sec?: number | null;
                          saves_count?: number | null;
                          last_scraped_at?: string | null;
                        };
                        const pReach = Number(raw.reach_count || 0);
                        const pSaves = Number(raw.saves_count || 0);
                        const pWatch =
                          typeof raw.avg_watch_sec === "number" && raw.avg_watch_sec > 0
                            ? raw.avg_watch_sec
                            : null;
                        const pEr =
                          pViews > 0
                            ? (((pLikes + pComments + pShares + pSaves) / pViews) * 100).toFixed(2)
                            : "0.00";
                        const isTt = (p.channel || "").toUpperCase() === "TIKTOK";

                        return (
                          <div
                            key={p.id}
                            className={`rounded-xl border p-3 space-y-2.5 ${
                              isTt
                                ? "border-[#8CC4FF]/25 bg-[#8CC4FF]/[0.06]"
                                : "border-[#E5B968]/25 bg-[#E5B968]/[0.06]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[11px] font-bold border ${
                                    isTt
                                      ? "bg-[#8CC4FF]/15 text-[#8CC4FF] border-[#8CC4FF]/35"
                                      : "bg-[#E5B968]/15 text-[#F3D999] border-[#E5B968]/35"
                                  }`}
                                >
                                  {isTt ? "TikTok" : "Instagram Reels"}
                                </span>
                                <span className="text-[11px] font-mono text-[#AEB6BE] truncate">
                                  {p.target_account_handle || itemNiche}
                                </span>
                                {p.published_at && (
                                  <span className="text-[10px] text-[#8E969E] shrink-0">
                                    • {formatRelativeAz(p.published_at)}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {p.post_url && (
                                  <a
                                    href={p.post_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.14] bg-white/[0.06] px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.10] hover:text-white hover:border-white/25"
                                  >
                                    <span>Videonu Aç</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                )}
                                {canEditMetrics && (
                                  <button
                                    type="button"
                                    title="Statistikanı redaktə et"
                                    onClick={() => {
                                      setEditingPub(p);
                                      setEditViews(String(pViews));
                                      setEditLikes(String(pLikes));
                                      setEditComments(String(pComments));
                                      setEditShares(String(pShares));
                                      setMetricsError(null);
                                    }}
                                    className="rounded-lg border border-white/[0.14] bg-white/[0.06] p-1 text-[#AEB6BE] hover:bg-white/[0.10] hover:text-white hover:border-white/25"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-4 gap-2 text-center">
                              <div className="rounded-lg bg-white/[0.045] border border-white/[0.08] py-1.5 px-1">
                                <p className="text-[10px] text-[#9CA29C]">Baxış</p>
                                <p className="font-mono text-xs font-bold text-white">
                                  {formatCompactNumber(pViews)}
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/[0.045] border border-white/[0.08] py-1.5 px-1">
                                <p className="text-[10px] text-[#9CA29C]">Reach</p>
                                <p className="font-mono text-xs font-bold text-white">
                                  {pReach > 0 ? formatCompactNumber(pReach) : "—"}
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/[0.045] border border-white/[0.08] py-1.5 px-1">
                                <p className="text-[10px] text-[#9CA29C]">Orta Baxış</p>
                                <p className="font-mono text-xs font-bold text-[#34D399]">
                                  {pWatch !== null ? `${pWatch}s` : "—"}
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/[0.045] border border-white/[0.08] py-1.5 px-1">
                                <p className="text-[10px] text-[#9CA29C]">ER%</p>
                                <p className="font-mono text-xs font-bold text-[#F3D999]">
                                  {pEr}%
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/[0.045] border border-white/[0.08] py-1.5 px-1">
                                <p className="text-[10px] text-[#9CA29C]">Bəyənmə</p>
                                <p className="font-mono text-xs font-bold text-rose-300">
                                  {formatCompactNumber(pLikes)}
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/[0.045] border border-white/[0.08] py-1.5 px-1">
                                <p className="text-[10px] text-[#9CA29C]">Şərh</p>
                                <p className="font-mono text-xs font-bold text-[#F2F4F0]">
                                  {formatCompactNumber(pComments)}
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/[0.045] border border-white/[0.08] py-1.5 px-1">
                                <p className="text-[10px] text-[#9CA29C]">Paylaşım</p>
                                <p className="font-mono text-xs font-bold text-[#F2F4F0]">
                                  {formatCompactNumber(pShares)}
                                </p>
                              </div>
                              <div className="rounded-lg bg-white/[0.045] border border-white/[0.08] py-1.5 px-1">
                                <p className="text-[10px] text-[#9CA29C]">Saxlama</p>
                                <p className="font-mono text-xs font-bold text-[#34D399]">
                                  {formatCompactNumber(pSaves)}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[10px] text-[#9CA29C] pt-0.5">
                              <span>
                                Son yenilənmə:{" "}
                                {raw.last_scraped_at
                                  ? formatRelativeAz(raw.last_scraped_at)
                                  : "Hələ yoxdur"}
                              </span>
                              <span>
                                NER: <strong className="font-mono text-[#F3D999]">{p.ner_score ?? "—"}</strong> • Lead:{" "}
                                <strong className="font-mono text-white">{p.leads_count || 0}</strong>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                </div>
              );
            })}
          </div>
        )}

        {isServerPaginated && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3 text-xs">
            <span className="text-[#9CA29C]">
              <strong className="text-white">
                {`Səhifə ${currentPage} / ${totalPages}`}
              </strong>{" "}
              • Cəmi {`${totalCount} video`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() =>
                  navigateWithParams(
                    { page: String(Math.max(1, currentPage - 1)) },
                    false
                  )
                }
                className="exec-btn-secondary py-1.5 px-3 text-xs disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Əvvəlki</span>
              </button>
              <button
                type="button"
                disabled={!hasNextPage && currentPage >= totalPages}
                onClick={() =>
                  navigateWithParams(
                    { page: String(Math.min(totalPages, currentPage + 1)) },
                    false
                  )
                }
                className="exec-btn-secondary py-1.5 px-3 text-xs disabled:opacity-40"
              >
                <span>Növbəti</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 6. Live Social Comments Stream */}
      <div className="exec-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-emerald-400/15 p-1.5 text-[#34D399] border border-emerald-400/30">
              <MessageCircle className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Canlı Sosial Şərhlər &amp; Alıcı Sorğuları (
                {activeNicheTab.label})
              </h2>
              <p className="text-[11px] text-[#9CA29C]">
                Cari səhifədəki paylaşımlar üzrə real vaxt şərhləri
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCommentFilter("ALL")}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition border ${
                commentFilter === "ALL"
                  ? "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/40"
                  : "border-transparent text-[#AEB6BE] hover:text-white"
              }`}
            >
              Hamısı ({nicheComments.length})
            </button>
            <button
              type="button"
              onClick={() => setCommentFilter("LEADS_ONLY")}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition border ${
                commentFilter === "LEADS_ONLY"
                  ? "bg-emerald-400/20 text-[#34D399] border-emerald-400/40"
                  : "border-transparent text-[#AEB6BE] hover:text-white"
              }`}
            >
              🎯 Alıcı Sorğuları (
              {
                nicheComments.filter(
                  (c) => c.is_intent_lead || c.buyer_lead_id !== null
                ).length
              }
              )
            </button>
            <button
              type="button"
              onClick={() => setCommentFilter("PRICE")}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition border ${
                commentFilter === "PRICE"
                  ? "bg-[#E5B968]/20 text-[#F3D999] border-[#E5B968]/40"
                  : "border-transparent text-[#AEB6BE] hover:text-white"
              }`}
            >
              Qiymət
            </button>
            <button
              type="button"
              onClick={() => setCommentFilter("MORTGAGE")}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition border ${
                commentFilter === "MORTGAGE"
                  ? "bg-[#8CC4FF]/20 text-[#8CC4FF] border-[#8CC4FF]/40"
                  : "border-transparent text-[#AEB6BE] hover:text-white"
              }`}
            >
              İpoteka
            </button>
          </div>
        </div>

        {filteredComments.length === 0 ? (
          <div className="py-12 text-center text-[#8E969E] text-xs">
            Seçilmiş filtrə və nişə uyğun şərh tapılmadı.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredComments.map((comment) => {
              const cleanHandle = comment.author_handle.replace(/^@/, "");
              const isTikTokComment = String(comment.publication?.channel || "").toUpperCase() === "TIKTOK";
              const dmUrl = isTikTokComment
                ? `https://www.tiktok.com/@${cleanHandle}`
                : `https://ig.me/m/${cleanHandle}`;
              const effectiveLeadId = commentLeadOverrides[comment.id] ?? comment.buyer_lead_id;
              const categoryMeta =
                comment.intent_category &&
                INTENT_CATEGORY_META[comment.intent_category]
                  ? INTENT_CATEGORY_META[comment.intent_category]
                  : {
                      label: comment.intent_category || "Ümumi",
                      tone: "neutral" as const,
                    };

              return (
                <div
                  key={comment.id}
                  className="rounded-xl border border-white/[0.10] bg-white/[0.045] hover:bg-white/[0.07] p-4 space-y-2.5 transition"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white text-xs">
                        @{cleanHandle}
                      </span>
                      <span className="text-[11px] text-[#8E969E]">
                        {formatRelativeAz(comment.created_at)}
                      </span>
                      <StatusBadge
                        label={categoryMeta.label}
                        tone={categoryMeta.tone}
                      />
                      {(comment.is_intent_lead || effectiveLeadId) && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-[#34D399]">
                          <Sparkles className="h-3 w-3" />
                          <span>CRM Alıcı</span>
                        </span>
                      )}
                    </div>

                    {comment.listing && (
                      <Link
                        href={`/listings/${comment.listing.bina_id || comment.listing.id}`}
                        className="text-[11px] font-mono text-[#F3D999] hover:underline"
                      >
                        {comment.listing.bina_id
                          ? `Elan #${comment.listing.bina_id}`
                          : "OFF-MARKET"}
                      </Link>
                    )}
                  </div>

                  <p className="text-xs text-[#F2F4F0] bg-[#121519]/55 p-2.5 rounded-lg border border-white/[0.08]">
                    &ldquo;{comment.comment_text}&rdquo;
                  </p>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                    {comment.suggested_reply ? (
                      <p className="text-[11px] text-[#AEB6BE] line-clamp-2 italic">
                        <span className="text-[#F3D999] font-medium">
                          Təklif olunan cavab:
                        </span>{" "}
                        {comment.suggested_reply}
                      </p>
                    ) : (
                      <span className="text-[11px] text-[#8E969E]">
                        {comment.listing?.bina_id
                          ? `Hazır WhatsApp cavabı (Kod: #${comment.listing.bina_id})`
                          : "Cavab göndərilməyib"}
                      </span>
                    )}

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyCommentReply(comment)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#8CC4FF]/35 bg-[#8CC4FF]/15 px-2.5 py-1 text-[11px] font-semibold text-[#8CC4FF] hover:bg-[#8CC4FF]/25 transition"
                      >
                        {copiedCommentId === comment.id ? (
                          <>
                            <Check className="h-3 w-3 text-[#34D399]" />
                            <span>Kopyalandı</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Cavabı Kopyala</span>
                          </>
                        )}
                      </button>

                      {effectiveLeadId ? (
                        <Link
                          href="/leads"
                          className="exec-btn-secondary text-[11px] py-1 px-2.5"
                        >
                          <Users className="h-3 w-3 text-[#E5B968]" />
                          <span>Müştəri Kartı</span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          disabled={creatingCommentId === comment.id}
                          onClick={() => handleCreateLeadFromComment(comment)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 px-2.5 py-1 text-[11px] font-semibold text-[#F3D999] hover:bg-[#E5B968]/25 transition disabled:opacity-60"
                        >
                          {creatingCommentId === comment.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <UserPlus className="h-3 w-3" />
                          )}
                          <span>CRM-ə Əlavə Et</span>
                        </button>
                      )}

                      <a
                        href={dmUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-400/15 px-3 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-400/25 transition"
                      >
                        <Send className="h-3 w-3" />
                        <span>{isTikTokComment ? "TikTok Profili" : "DM-də Cavab Ver"}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}

      {/* Manual Metric Edit Modal */}
      {editingPub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.16] bg-[#16191D]/[0.92] backdrop-blur-2xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.65)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                Statistikanı Əl ilə Yenilə
              </h3>
              <button
                type="button"
                onClick={() => setEditingPub(null)}
                className="rounded-lg border border-white/[0.14] bg-white/[0.06] p-1 text-[#AEB6BE] hover:bg-white/[0.10] hover:text-white transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#AEB6BE]">Baxış</span>
                <input
                  type="number"
                  min={0}
                  value={editViews}
                  onChange={(e) => setEditViews(e.target.value)}
                  className="exec-input py-2 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#AEB6BE]">Bəyənmə</span>
                <input
                  type="number"
                  min={0}
                  value={editLikes}
                  onChange={(e) => setEditLikes(e.target.value)}
                  className="exec-input py-2 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#AEB6BE]">Şərh</span>
                <input
                  type="number"
                  min={0}
                  value={editComments}
                  onChange={(e) => setEditComments(e.target.value)}
                  className="exec-input py-2 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#AEB6BE]">Paylaşım</span>
                <input
                  type="number"
                  min={0}
                  value={editShares}
                  onChange={(e) => setEditShares(e.target.value)}
                  className="exec-input py-2 text-xs"
                />
              </label>
            </div>
            {metricsError && (
              <p className="text-xs text-rose-300">{metricsError}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPub(null)}
                className="exec-btn-secondary text-xs"
              >
                Ləğv et
              </button>
              <button
                type="button"
                disabled={savingMetrics}
                onClick={async () => {
                  setSavingMetrics(true);
                  setMetricsError(null);
                  try {
                    const payload = {
                      publication_id: editingPub.id,
                      views_count: Math.max(0, Number(editViews) || 0),
                      likes_count: Math.max(0, Number(editLikes) || 0),
                      comments_count: Math.max(0, Number(editComments) || 0),
                      shares_count: Math.max(0, Number(editShares) || 0),
                    };
                    const res = await fetch("/api/analytics/manual-metrics", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(payload),
                    });
                    const json = await res.json().catch(() => null);
                    if (!res.ok || !json?.ok) {
                      setMetricsError(json?.error || "Yadda saxlanılmadı.");
                      return;
                    }
                    setMetricOverrides((prev) => ({
                      ...prev,
                      [editingPub.id]: {
                        views_count: payload.views_count,
                        likes_count: payload.likes_count,
                        comments_count: payload.comments_count,
                        shares_count: payload.shares_count,
                      },
                    }));
                    setEditingPub(null);
                    router.refresh();
                  } catch {
                    setMetricsError("Şəbəkə xətası.");
                  } finally {
                    setSavingMetrics(false);
                  }
                }}
                className="exec-btn-primary text-xs"
              >
                {savingMetrics ? "Saxlanılır..." : "Yadda Saxla"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
