"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  CopyCheck,
  Cpu,
  ExternalLink,
  Film,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingDown,
  Video,
  Wrench,
  XCircle,
  Zap,
} from "lucide-react";
import { AiBriefCards } from "@/components/AiBriefCards";
import { LiveRenderPipeline, type LiveFlowData } from "@/components/LiveRenderPipeline";
import {
  FollowersRailCard,
  LiveStatsDeltaToast,
  LiveStatsPulseWidget,
  OlderVideosRailCard,
  TodayVideosRailCard,
  useLiveStatsPulse,
} from "@/components/LiveStatsPulseWidget";
import { CommentTasksPanel } from "@/components/CommentTasksPanel";
import { SharePackModal, type SharePackTarget } from "@/components/SharePackModal";
import { SocialSyncAlertBanner } from "@/components/SocialSyncAlertBanner";
import { useOptionalCopilot } from "@/lib/copilot-context";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  buildWhatsAppUrl,
  formatAzn,
  formatBakuDateTime,
  formatRelativeAz,
  getPlusHoursIso,
  getTomorrowMorningBakuIso,
  isOverdue,
  TASK_ENTITY_LABELS,
  TASK_PRIORITY_META,
} from "@/lib/format";
import type {
  ActiveChannelNiche,
  FollowUpTask,
  GrowthRoadmapPayload,
  InfoVideoJobRow,
  Listing,
  ListingEvent,
  WorkerStatusRow,
} from "@/lib/types";
import {
  computeDynamicSchedulePlan,
  MIN_SCHEDULE_LEAD_MINUTES,
} from "@/lib/scheduling";
import { StatusBadge } from "./StatusBadge";
import { WorkerStatusBadge } from "./WorkerStatusBadge";

export interface DuplicatePair {
  candidate: Listing;
  original: Pick<
    Listing,
    | "id"
    | "bina_id"
    | "title"
    | "price_azn_normalized"
    | "location"
    | "rooms"
    | "area"
    | "floor"
    | "owner_phone_raw"
  > | null;
}

export interface ShowcaseListingItem {
  id: string;
  bina_id: string;
  title: string | null;
  price_azn_normalized: number;
  location: string | null;
  rooms: number | null;
  area: number | null;
  floor: number | null;
  floors: number | null;
  has_bill_of_sale: boolean;
  drop_azn: number | null;
  thumbnail_url: string | null;
  status_label: string;
}

export interface SocialSeriesPoint {
  dateBaku: string;
  dayLabel: string;
  igViews: number;
  ttViews: number;
}

export interface NicheEfficiencyItem {
  niche: "AFFORDABLE" | "GENERAL" | "LUXURY";
  label: string;
  handle: string;
  videos: number;
  avgViews: number;
  avgLikes: number;
  avgSaves: number;
  avgWatchSec: number | null;
}

export interface PublishedSlotPreview {
  bina_id: string;
  title: string;
  price_azn: number | null;
  thumbnail_url: string | null;
  published_at: string;
}

interface DashboardClientProps {
  initialTasks: FollowUpTask[];
  initialPriceAlerts: ListingEvent[];
  initialRemovedAlerts?: ListingEvent[];
  initialHandledEventIds?: string[];
  publishedListingIds?: string[];
  publishedLinksByListing?: Record<
    string,
    Array<{ channel: string; account_handle: string | null; post_url: string | null }>
  >;
  initialNicheEfficiency?: NicheEfficiencyItem[];
  initialTodayPublishedByNiche?: Record<string, PublishedSlotPreview>;
  initialShowcaseListings?: ShowcaseListingItem[];
  initialSocialSeries?: SocialSeriesPoint[];
  initialRoadmap?: GrowthRoadmapPayload | null;
  initialAutoRenderEnabled?: boolean;
  initialLastLivenessAt?: string | null;
  initialDuplicates: DuplicatePair[];
  initialWorkers: WorkerStatusRow[];
  initialOpenLeads?: Array<{
    id: string;
    client_name: string | null;
    phone_normalized: string | null;
    budget_max_azn: number | null;
    preferred_districts: string[] | null;
    stage: string;
  }>;
  kpi: {
    activeListings: number;
    queuedJobs: number;
    openLeads: number;
  };
}

const SOLD_COMMENT_TEMPLATE =
  "❌ Bu mənzil artıq SATILIB. Oxşar əmlaklar üçün WhatsApp/DM yazın — sizə yeni siyahı göndərək.";

const EMPTY_REMOVED_ALERTS: NonNullable<DashboardClientProps["initialRemovedAlerts"]> = [];
const EMPTY_PUBLISHED_IDS: string[] = [];
const EMPTY_PUBLISHED_LINKS: NonNullable<DashboardClientProps["publishedLinksByListing"]> = {};
const EMPTY_SHOWCASE: ShowcaseListingItem[] = [];
const EMPTY_SOCIAL_SERIES: SocialSeriesPoint[] = [];
const EMPTY_NICHE_EFFICIENCY: NicheEfficiencyItem[] = [];
const EMPTY_PUBLISHED_BY_NICHE: Record<string, PublishedSlotPreview> = {};

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function DashboardClient({
  initialTasks,
  initialPriceAlerts,
  initialRemovedAlerts = EMPTY_REMOVED_ALERTS,
  initialHandledEventIds,
  publishedListingIds = EMPTY_PUBLISHED_IDS,
  publishedLinksByListing = EMPTY_PUBLISHED_LINKS,
  initialNicheEfficiency = EMPTY_NICHE_EFFICIENCY,
  initialTodayPublishedByNiche = EMPTY_PUBLISHED_BY_NICHE,
  initialShowcaseListings = EMPTY_SHOWCASE,
  initialSocialSeries = EMPTY_SOCIAL_SERIES,
  initialRoadmap = null,
  initialAutoRenderEnabled = false,
  initialLastLivenessAt = null,
  initialDuplicates,
  initialWorkers,
  initialOpenLeads = [],
  kpi,
}: DashboardClientProps) {
  const router = useRouter();
  const copilot = useOptionalCopilot();
  const [tasks, setTasks] = useState<FollowUpTask[]>(initialTasks);
  const [duplicates, setDuplicates] =
    useState<DuplicatePair[]>(initialDuplicates);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [queuedRenderIds, setQueuedRenderIds] = useState<Record<string, boolean>>({});
  const [dismissedEventIds, setDismissedEventIds] = useState<Record<string, boolean>>(() =>
    Object.fromEntries((initialHandledEventIds ?? []).map((id) => [id, true]))
  );
  const [copiedAlertId, setCopiedAlertId] = useState<string | null>(null);
  const [autoRenderEnabled, setAutoRenderEnabled] = useState<boolean>(
    initialAutoRenderEnabled
  );
  const [autoBusy, setAutoBusy] = useState<boolean>(false);
  const [now3Busy, setNow3Busy] = useState<boolean>(false);
  const [sharePackTarget, setSharePackTarget] = useState<SharePackTarget | null>(null);
  const [liveFlow, setLiveFlow] = useState<LiveFlowData | null>(null);
  const [liveFlowActive, setLiveFlowActive] = useState<boolean>(false);
  const prevFlowActiveRef = useRef<boolean>(false);
  const prevReadyCountRef = useRef<number | null>(null);
  const [dailyTicks, setDailyTicks] = useState<string[]>(
    (initialRoadmap?.daily_ticks ?? []) as string[]
  );
  const [scheduledTicks, setScheduledTicks] = useState<string[]>(
    (initialRoadmap?.scheduled_ticks ?? []) as string[]
  );
  const [scheduledTimes, setScheduledTimes] = useState<
    Partial<Record<string, string>>
  >((initialRoadmap?.scheduled_times ?? {}) as Partial<Record<string, string>>);
  const [schedulePickerNiche, setSchedulePickerNiche] = useState<string | null>(null);
  const [infoJob, setInfoJob] = useState<InfoVideoJobRow | null>(null);
  const [infoJobBusy, setInfoJobBusy] = useState<boolean>(false);
  const [scheduleTimeDraft, setScheduleTimeDraft] = useState<string>("");
  const [tickBusyNiche, setTickBusyNiche] = useState<string | null>(null);
  const [retryingNiche, setRetryingNiche] = useState<string | null>(null);
  const [retryReports, setRetryReports] = useState<
    Record<string, { status: "searching" | "found" | "empty" | "error"; message: string }>
  >({});

  const handleRetryMissingNiche = useCallback(
    async (niche: string) => {
      if (retryingNiche) return;
      setRetryingNiche(niche);
      setRetryReports((prev) => ({
        ...prev,
        [niche]: {
          status: "searching",
          message: "Dərin axtarış gedir (6 səhifə / 80 elan)...",
        },
      }));
      try {
        const res = await fetch("/api/pipeline/daily-auto", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "trigger_now",
            pages: 6,
            limit: 80,
            target_niche: niche,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          job_id?: string;
          error?: string;
          pages?: number;
          limit?: number;
        };
        if (!res.ok || !data.success || !data.job_id) {
          setRetryReports((prev) => ({
            ...prev,
            [niche]: {
              status: "error",
              message: data.error || "Axtarış başladılmadı.",
            },
          }));
          setRetryingNiche(null);
          return;
        }
        const jobId = data.job_id;
        const pages = data.pages ?? 6;
        const limit = data.limit ?? 80;
        let finished = false;
        for (let i = 0; i < 36; i++) {
          await new Promise((r) => setTimeout(r, 5000));
          const poll = await fetch(
            `/api/pipeline/daily-auto?job_id=${encodeURIComponent(jobId)}`,
            { cache: "no-store" }
          );
          const pData = (await poll.json().catch(() => ({}))) as {
            success?: boolean;
            all_done?: boolean;
            scrape_status?: string;
            scrape_error?: string | null;
            succeeded_renders_count?: number;
            failed_renders?: Array<{ bina_id?: string | null; error?: string | null }>;
          };
          if (!poll.ok || !pData.success) continue;
          if (pData.all_done) {
            finished = true;
            const okCount = pData.succeeded_renders_count ?? 0;
            if (pData.scrape_status === "FAILED") {
              setRetryReports((prev) => ({
                ...prev,
                [niche]: {
                  status: "error",
                  message: `Axtarış xətası: ${pData.scrape_error || "naməlum xəta"}`,
                },
              }));
            } else if (okCount > 0) {
              setRetryReports((prev) => ({
                ...prev,
                [niche]: {
                  status: "found",
                  message: `${okCount} yeni video hazırlandı — siyahı yenilənir.`,
                },
              }));
              router.refresh();
            } else {
              setRetryReports((prev) => ({
                ...prev,
                [niche]: {
                  status: "empty",
                  message: `${pages} səhifə / ${limit} elan yoxlanıldı — bu niş üzrə filtrlərə uyğun yeni elan çıxmadı.`,
                },
              }));
            }
            break;
          }
        }
        if (!finished) {
          setRetryReports((prev) => ({
            ...prev,
            [niche]: {
              status: "searching",
              message: "Axtarış hələ arxa fonda davam edir — bir az sonra yenilə.",
            },
          }));
        }
      } catch {
        setRetryReports((prev) => ({
          ...prev,
          [niche]: {
            status: "error",
            message: "Şəbəkə xətası — yenidən cəhd et.",
          },
        }));
      } finally {
        setRetryingNiche(null);
      }
    },
    [retryingNiche, router]
  );
  const [lastLivenessAt, setLastLivenessAt] = useState<string | null>(
    initialLastLivenessAt
  );
  const [livenessBusy, setLivenessBusy] = useState<boolean>(false);
  const [livenessAi, setLivenessAi] = useState<{
    loading: boolean;
    headline: string;
    detail: string;
    tone: "normal" | "attention" | "urgent";
  }>({
    loading: true,
    headline: "",
    detail: "",
    tone: "normal",
  });

  const [renderReportAi, setRenderReportAi] = useState<{
    loading: boolean;
    headline: string;
    detail: string;
    tone: "normal" | "attention" | "urgent";
  }>({
    loading: true,
    headline: "",
    detail: "",
    tone: "normal",
  });
  const [lastRenderError, setLastRenderError] = useState<string | null>(null);
  const [justCompletedRender, setJustCompletedRender] = useState<boolean>(false);

  const livenessMeta = useMemo(() => {
    // Operational day rolls over at 05:00 Baku time (+4h - 5h = -1h from UTC)
    const opBakuNow = new Date(Date.now() - 1 * 60 * 60 * 1000);
    const bakuToday = `${opBakuNow.getUTCFullYear()}-${String(
      opBakuNow.getUTCMonth() + 1
    ).padStart(2, "0")}-${String(opBakuNow.getUTCDate()).padStart(2, "0")}`;
    if (!lastLivenessAt) {
      return { checkedToday: false, timeBaku: null as string | null };
    }
    const d = new Date(lastLivenessAt);
    if (Number.isNaN(d.getTime())) {
      return { checkedToday: false, timeBaku: null as string | null };
    }
    const opBakuD = new Date(d.getTime() - 1 * 60 * 60 * 1000);
    const dateStr = `${opBakuD.getUTCFullYear()}-${String(
      opBakuD.getUTCMonth() + 1
    ).padStart(2, "0")}-${String(opBakuD.getUTCDate()).padStart(2, "0")}`;
    const bakuD = new Date(d.getTime() + 4 * 60 * 60 * 1000);
    const timeStr = `${String(bakuD.getUTCHours()).padStart(2, "0")}:${String(
      bakuD.getUTCMinutes()
    ).padStart(2, "0")}`;
    return {
      checkedToday: dateStr === bakuToday,
      timeBaku: timeStr,
    };
  }, [lastLivenessAt]);

  useEffect(() => {
    let active = true;
    fetch("/api/info-videos/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((json: {
        ok?: boolean;
        job?: InfoVideoJobRow | null;
        stage?: string | null;
        stage_updated_at?: string | null;
        error_code?: string | null;
      }) => {
        if (active && json.ok && json.job) {
          setInfoJob({
            ...json.job,
            stage: json.stage ?? json.job.stage,
            stage_updated_at: json.stage_updated_at ?? json.job.stage_updated_at,
            error_code: json.error_code ?? json.job.error_code,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleTriggerInfoVideos() {
    if (infoJobBusy) return;
    setInfoJobBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/info-videos/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_date_baku: initialRoadmap?.baku_today,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        job?: InfoVideoJobRow;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.job) {
        throw new Error(json.error || "Məlumat videoları növbəyə salına bilmədi.");
      }
      setInfoJob(json.job);
      setFeedback({
        type: "ok",
        text:
          json.job.status === "PENDING"
            ? "Növbəyə salındı — AntiGravity açıq olanda lokal körpü başlayacaq."
            : `İş statusu: ${json.job.status}`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Xəta baş verdi",
      });
    } finally {
      setInfoJobBusy(false);
    }
  }

  async function handleToggleSlotTick(dateBaku: string, niche: string, slotKey?: string) {
    const busyKey = slotKey || niche;
    if (tickBusyNiche) return;
    setTickBusyNiche(busyKey);
    setFeedback(null);
    try {
      const res = await fetch("/api/pipeline/daily-auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_tick",
          date_baku: dateBaku,
          niche: niche.split(":")[0],
          ...(slotKey ? { slot_key: slotKey } : {}),
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        daily_ticks?: string[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Qeyd yenilənə bilmədi.");
      }
      setDailyTicks(json.daily_ticks ?? []);
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Xəta baş verdi",
      });
    } finally {
      setTickBusyNiche(null);
    }
  }

  async function handleConfirmScheduledTime(
    dateBaku: string,
    niche: string,
    scheduledTime: string,
    slotKey?: string
  ) {
    const busyKey = slotKey || niche;
    if (tickBusyNiche) return;
    setTickBusyNiche(busyKey);
    setFeedback(null);
    try {
      const res = await fetch("/api/pipeline/daily-auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_scheduled_time",
          date_baku: dateBaku,
          niche: niche.split(":")[0],
          ...(slotKey ? { slot_key: slotKey } : {}),
          scheduled_time: scheduledTime,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        scheduled_ticks?: string[];
        scheduled_times?: Partial<Record<string, string>>;
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Planlaşdırma saatı saxlanılmadı.");
      }
      setScheduledTicks(json.scheduled_ticks ?? []);
      setScheduledTimes(json.scheduled_times ?? {});
      setSchedulePickerNiche(null);
      setFeedback({
        type: "ok",
        text: `Video saat ${scheduledTime}-ə planlaşdırıldı kimi qeyd olundu — digər hesabların saatları yeniləndi.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Xəta baş verdi",
      });
    } finally {
      setTickBusyNiche(null);
    }
  }

  async function handleToggleScheduledTick(
    dateBaku: string,
    niche: string,
    scheduledTime?: string | null,
    slotKey?: string
  ) {
    const busyKey = slotKey || niche;
    if (tickBusyNiche) return;
    setTickBusyNiche(busyKey);
    setFeedback(null);
    try {
      const res = await fetch("/api/pipeline/daily-auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_scheduled_tick",
          date_baku: dateBaku,
          niche: niche.split(":")[0],
          ...(slotKey ? { slot_key: slotKey } : {}),
          ...(scheduledTime ? { scheduled_time: scheduledTime } : {}),
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        scheduled_ticks?: string[];
        scheduled_times?: Partial<Record<string, string>>;
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Planlaşdırma qeydi yenilənə bilmədi.");
      }
      setScheduledTicks(json.scheduled_ticks ?? []);
      if (json.scheduled_times) {
        setScheduledTimes(json.scheduled_times);
      }
      setSchedulePickerNiche(null);
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Xəta baş verdi",
      });
    } finally {
      setTickBusyNiche(null);
    }
  }

  async function handleToggleAutoRender() {
    if (autoBusy) return;
    const next = !autoRenderEnabled;
    setAutoBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/pipeline/daily-auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", enabled: next }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        auto_render_enabled?: boolean;
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Ayar yenilənə bilmədi.");
      }
      setAutoRenderEnabled(Boolean(json.auto_render_enabled));
      setFeedback({
        type: "ok",
        text: next
          ? "Avtomatik rejim aktiv edildi: worker hər səhər 09:00–10:00 arası 3 yeni video düzəldəcək."
          : "Avtomatik rejim söndürüldü.",
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Ayar xətası",
      });
    } finally {
      setAutoBusy(false);
    }
  }

  async function handleTriggerNow3Videos() {
    if (now3Busy) return;
    setNow3Busy(true);
    setLiveFlowActive(true);
    setLiveFlow((prev) =>
      prev ?? {
        stage: "SEARCHING",
        active_niche: "AFFORDABLE",
        active_handle: "@baku.serfeli.evler",
        listing: null,
        queue_order: ["AFFORDABLE", "GENERAL", "LUXURY"],
        completed_niches: [],
      }
    );
    setLastRenderError(null);
    setJustCompletedRender(false);
    setFeedback(null);
    try {
      const res = await fetch("/api/pipeline/daily-auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "trigger_now" }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        job_id?: string | null;
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "İş növbəyə atıla bilmədi.");
      }

      let completedCleanly = !json.job_id;
      let failedMessage: string | null = null;
      if (json.job_id) {
        const deadline = Date.now() + 90_000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 2000));
          const pollRes = await fetch(
            `/api/pipeline/daily-auto?job_id=${encodeURIComponent(json.job_id)}`
          );
          const pollJson = (await pollRes.json()) as {
            success?: boolean;
            all_done?: boolean;
            scrape_status?: string;
            scrape_error?: string | null;
            failed_renders?: Array<{ bina_id?: string | null; error?: string | null }>;
          };
          if (pollJson.scrape_status === "FAILED") {
            failedMessage =
              pollJson.scrape_error || "Bina.az taraması xəta ilə bitdi.";
            setLastRenderError(failedMessage);
            break;
          }
          if (pollJson.all_done) {
            if (pollJson.failed_renders && pollJson.failed_renders.length > 0) {
              const firstFail = pollJson.failed_renders[0];
              failedMessage = `#${firstFail.bina_id || "?"} render xətası: ${firstFail.error || "Naməlum xəta"}`;
              setLastRenderError(failedMessage);
            } else {
              completedCleanly = true;
            }
            break;
          }
        }
      }

      if (completedCleanly) {
        setJustCompletedRender(true);
      }
      router.refresh();
      if (failedMessage) {
        setFeedback({ type: "err", text: failedMessage });
      } else if (completedCleanly) {
        setFeedback({
          type: "ok",
          text: "Çatışmayan videoların yoxlanışı və hazırlığı tamamlandı — aşağıda AI raporuna baxa bilərsən.",
        });
      } else {
        setFeedback({
          type: "ok",
          text: "Hazırlıq arxa planda davam edir — canlı gedişatı aşağıdakı paneldən izləyə bilərsən.",
        });
      }
    } catch (err) {
      setLastRenderError(
        err instanceof Error ? err.message : "Növbə xətası"
      );
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Növbə xətası",
      });
    } finally {
      setNow3Busy(false);
    }
  }

  async function handleDismissListingEvent(eventId: string) {
    if (!eventId || busyId === `dismiss-${eventId}`) return;
    setBusyId(`dismiss-${eventId}`);
    try {
      const res = await fetch("/api/pipeline/daily-auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "dismiss_listing_event", event_id: eventId }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Xəbərdarlıq bağlanmadı.");
      }
      setDismissedEventIds((prev) => ({ ...prev, [eventId]: true }));
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Xəta baş verdi",
      });
    } finally {
      setBusyId(null);
    }
  }

  const publishedSet = useMemo(
    () => new Set(publishedListingIds),
    [publishedListingIds]
  );

  const todaySlots = useMemo(
    () => (initialRoadmap?.rolling_7d_slots || []).filter((s) => s.is_today),
    [initialRoadmap]
  );

  const publishedRemovedAlerts = useMemo(
    () =>
      initialRemovedAlerts.filter(
        (ev) => ev.listing_id && publishedSet.has(ev.listing_id) && !dismissedEventIds[ev.id]
      ),
    [initialRemovedAlerts, publishedSet, dismissedEventIds]
  );

  const publishedPriceDrops = useMemo(
    () =>
      initialPriceAlerts.filter(
        (ev) =>
          ev.listing_id &&
          publishedSet.has(ev.listing_id) &&
          !dismissedEventIds[ev.id] &&
          ev.price_delta_pct !== null &&
          Number(ev.price_delta_pct) < 0
      ),
    [initialPriceAlerts, publishedSet, dismissedEventIds]
  );

  async function handleQueueDiscountVideo(listingId: string, binaId?: string) {
    if (!listingId || busyId) return;
    setBusyId(`render-${listingId}`);
    setFeedback(null);
    try {
      const res = await fetch("/api/pipeline/queue-render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listing_id: listingId,
          job_type: "RERENDER",
        }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Render növbəsinə əlavə edilə bilmədi.");
      }
      setQueuedRenderIds((prev) => ({ ...prev, [listingId]: true }));
      setFeedback({
        type: "ok",
        text: `#${binaId || listingId} üçün endirim videosu render növbəsinə göndərildi.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Render xətası",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopySoldComment(eventId: string) {
    try {
      await navigator.clipboard.writeText(SOLD_COMMENT_TEMPLATE);
      setCopiedAlertId(eventId);
      setFeedback({
        type: "ok",
        text: "Satılıb kommenti kopyalandı — videonu silmədən ilk kommentə pinləyə bilərsən.",
      });
      setTimeout(() => setCopiedAlertId((prev) => (prev === eventId ? null : prev)), 2500);
    } catch {
      setFeedback({ type: "err", text: "Kopyalama mümkün olmadı." });
    }
  }

  const workerOnline = useMemo(
    () => initialWorkers.some((w) => w.is_online),
    [initialWorkers]
  );

  const schedulePlan = useMemo(
    () =>
      computeDynamicSchedulePlan({
        slots: todaySlots.map((s) => {
          const sk = s.slot_key || s.niche;
          return {
            niche: s.niche,
            slot_key: s.slot_key,
            account_handle: s.account_handle,
            default_time_baku: s.time_baku,
            is_done: dailyTicks.includes(sk) || dailyTicks.includes(s.niche) || s.platforms_remaining.length === 0,
            is_scheduled: scheduledTicks.includes(sk) || scheduledTicks.includes(s.niche),
            scheduled_time: scheduledTimes[sk] ?? scheduledTimes[s.niche] ?? null,
          };
        }),
        lastPublishedTimeBaku: initialRoadmap?.last_published_today?.time_baku ?? null,
        leadMinutes: MIN_SCHEDULE_LEAD_MINUTES,
        perAccountSpacing: todaySlots.length >= 6,
      }),
    [
      todaySlots,
      dailyTicks,
      scheduledTicks,
      scheduledTimes,
      initialRoadmap?.last_published_today?.time_baku,
      initialRoadmap?.daily_listing_cap,
    ]
  );

  const fallbackBrief = useMemo(() => {
    const slotKeyOf = (s: { slot_key?: string; niche: string }) => s.slot_key || s.niche;
    const isSlotDone = (s: { slot_key?: string; niche: string; platforms_remaining: string[] }) => {
      const sk = slotKeyOf(s);
      return dailyTicks.includes(sk) || (!s.slot_key && dailyTicks.includes(s.niche)) || s.platforms_remaining.length === 0;
    };
    const missingHandles = todaySlots
      .filter((s) => !s.suggested_draft && !isSlotDone(s))
      .map((s) => `${s.account_handle}${s.slot_kind ? ` (${s.slot_kind})` : ""}`);
    const toScheduleLines = todaySlots
      .filter((s) => (schedulePlan[slotKeyOf(s)] ?? schedulePlan[s.niche])?.status === "TO_SCHEDULE")
      .map((s) => {
        const plan = (schedulePlan[slotKeyOf(s)] ?? schedulePlan[s.niche])!;
        const label = `${s.account_handle}${s.slot_kind ? ` (${s.slot_kind})` : ""}`;
        return plan.overflows_day
          ? `${label} → sabaha saxla`
          : `${label} → ${plan.recommended_time}`;
      });
    const scheduledLines = todaySlots
      .filter((s) => (schedulePlan[slotKeyOf(s)] ?? schedulePlan[s.niche])?.status === "SCHEDULED")
      .map((s) => {
        const plan = schedulePlan[slotKeyOf(s)] ?? schedulePlan[s.niche];
        return `${s.account_handle}${s.slot_kind ? ` (${s.slot_kind})` : ""} (${plan?.scheduled_time ?? s.time_baku})`;
      });

    const tone: "normal" | "attention" | "urgent" =
      publishedRemovedAlerts.length > 0 || publishedPriceDrops.length > 0
        ? "urgent"
        : missingHandles.length > 0 || toScheduleLines.length > 0
          ? "attention"
          : "normal";

    return {
      headline:
        toScheduleLines.length > 0
          ? `Planlaşdır: ${toScheduleLines.join(" • ")}`
          : scheduledLines.length > 0
            ? `Planlaşdırılıb: ${scheduledLines.join(", ")}`
            : missingHandles.length > 0
              ? `${missingHandles.join(", ")} üçün hazır video yoxdur.`
              : "Bugünkü paylaşımlar nəzarətdədir.",
      advice:
        publishedRemovedAlerts.length > 0
          ? `Satılmış elan var (#${publishedRemovedAlerts.map((e) => e.listings?.bina_id).join(", ")}) — videonu silmə, ilk rəyə «Satılıb» yaz.`
          : publishedPriceDrops.length > 0
            ? `Qiyməti düşən elan var (#${publishedPriceDrops.map((e) => e.listings?.bina_id).join(", ")}) — endirim videosu yarat.`
            : toScheduleLines.length > 0
              ? `Instagram limiti 20 dəq olduğu üçün minimum +${MIN_SCHEDULE_LEAD_MINUTES} dəq sonra planlaşdır (hesablar arası 2 saat fasilə qorunur).`
              : missingHandles.length > 0
                ? "Yuxarıdakı «Çatışmayanı Düzəlt» düyməsi ilə çatışmayan videonu hazırla."
                : "Qərargahda açıb detallı müzakirə edə bilərsən.",
      tone,
    };
  }, [
    todaySlots,
    dailyTicks,
    schedulePlan,
    publishedRemovedAlerts,
    publishedPriceDrops,
  ]);

  const livenessFingerprint = useMemo(
    () =>
      [
        livenessMeta.checkedToday ? "1" : "0",
        lastLivenessAt ?? "",
        publishedRemovedAlerts.length,
        publishedPriceDrops.length,
        publishedListingIds.length,
      ].join("|"),
    [
      livenessMeta.checkedToday,
      lastLivenessAt,
      publishedRemovedAlerts.length,
      publishedPriceDrops.length,
      publishedListingIds.length,
    ]
  );

  const fetchLivenessAi = useCallback(
    async (force = false) => {
      const cacheKey = "bakuestate_ai_liveness_v2";
      if (!force && typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem(cacheKey);
          if (raw) {
            const cached = JSON.parse(raw) as {
              key?: string;
              data?: {
                headline: string;
                detail: string;
                tone: "normal" | "attention" | "urgent";
              };
            };
            if (cached.key === livenessFingerprint && cached.data?.headline) {
              setLivenessAi({ loading: false, ...cached.data });
              return;
            }
          }
        } catch {
          // ignore
        }
      }

      setLivenessAi((prev) => ({ ...prev, loading: true }));
      try {
        const res = await fetch("/api/ai/daily-brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: "liveness",
            livenessCheckedToday: livenessMeta.checkedToday,
            lastLivenessAtBaku: livenessMeta.timeBaku,
            publishedListingsCount: publishedListingIds.length,
            kpi: { activeListings: kpi.activeListings },
            removedAlerts: publishedRemovedAlerts.map((e) => ({
              bina_id: e.listings?.bina_id ?? null,
              title: e.listings?.title ?? null,
            })),
            priceDropAlerts: publishedPriceDrops.map((e) => ({
              bina_id: e.listings?.bina_id ?? null,
              price_delta_pct: e.price_delta_pct ?? null,
            })),
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          data?: {
            liveness?: {
              headline: string;
              detail: string;
              tone: "normal" | "attention" | "urgent";
            };
          };
        };
        if (!res.ok || !json.ok || !json.data?.liveness) {
          throw new Error("Liveness AI unavailable");
        }
        setLivenessAi({ loading: false, ...json.data.liveness });
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(
              cacheKey,
              JSON.stringify({
                key: livenessFingerprint,
                data: json.data.liveness,
              })
            );
          } catch {
            // ignore
          }
        }
      } catch {
        const fallbackLiveness =
          publishedRemovedAlerts.length > 0 || publishedPriceDrops.length > 0
            ? {
                headline: "Paylaşılan elanlarda dəyişiklik aşkarlanıb.",
                detail:
                  publishedRemovedAlerts.length > 0
                    ? "Satılan elanın videosunu silmə — ilk kommenti pinləyib lid yığa bilərsən."
                    : "Qiyməti düşən elan üçün yeni endirim videosu hazırlaya bilərsən.",
                tone: "attention" as const,
              }
            : livenessMeta.checkedToday
              ? {
                  headline: "Bu gün yoxlama aparılıb — hər şey qaydasındadır.",
                  detail:
                    "Paylaşılan bütün elanlar aktivdir və qiymət dəyişikliyi yoxdur.",
                  tone: "normal" as const,
                }
              : {
                  headline: "Bugünkü elan yoxlaması hələ edilməyib.",
                  detail:
                    "Gündə 1 dəfə «Elanları Yoxla» düyməsinə bas ki, satılmış və ya qiyməti düşmüş elanları yoxlayaq.",
                  tone: "attention" as const,
                };
        setLivenessAi({ loading: false, ...fallbackLiveness });
      }
    },
    [
      livenessFingerprint,
      livenessMeta.checkedToday,
      livenessMeta.timeBaku,
      publishedListingIds.length,
      publishedRemovedAlerts,
      publishedPriceDrops,
    ]
  );

  const lastLivenessFpRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastLivenessFpRef.current === livenessFingerprint) return;
    lastLivenessFpRef.current = livenessFingerprint;
    void fetchLivenessAi(false);
  }, [livenessFingerprint, fetchLivenessAi]);

  const renderReadiness = useMemo(() => {
    const readyHandles = todaySlots
      .filter((s) => {
        const sk = s.slot_key || s.niche;
        return Boolean(s.suggested_draft) || dailyTicks.includes(sk) || (!s.slot_key && dailyTicks.includes(s.niche)) || s.platforms_remaining.length === 0;
      })
      .map((s) => `${s.account_handle}${s.slot_kind ? ` (${s.slot_kind})` : ""}`);
    const missingHandles = todaySlots
      .filter((s) => {
        const sk = s.slot_key || s.niche;
        return !s.suggested_draft && !dailyTicks.includes(sk) && !(!s.slot_key && dailyTicks.includes(s.niche)) && s.platforms_remaining.length > 0;
      })
      .map((s) => `${s.account_handle}${s.slot_kind ? ` (${s.slot_kind})` : ""}`);
    return {
      readyCount: readyHandles.length,
      totalAccounts: todaySlots.length || 3,
      readyHandles,
      missingHandles,
    };
  }, [todaySlots, dailyTicks]);

  const fetchRenderFlow = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/render-flow", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        active?: boolean;
        flow?: LiveFlowData | null;
        readiness?: { readyCount?: number };
      };
      if (!json.ok) return;
      const isActive = Boolean(json.active);
      setLiveFlowActive(isActive);
      if (json.flow) {
        setLiveFlow(json.flow);
      } else if (!isActive && !now3Busy) {
        setLiveFlow(null);
      }
      const nextReadyCount = json.readiness?.readyCount;
      const readyIncreased =
        typeof nextReadyCount === "number" &&
        prevReadyCountRef.current !== null &&
        nextReadyCount > prevReadyCountRef.current;
      if (typeof nextReadyCount === "number") {
        prevReadyCountRef.current = nextReadyCount;
      }
      const finishedBatch = prevFlowActiveRef.current && !isActive;
      prevFlowActiveRef.current = isActive;
      if (readyIncreased || finishedBatch) {
        router.refresh();
      }
    } catch {
      // ignore transient network polling errors
    }
  }, [now3Busy, router]);

  useEffect(() => {
    void fetchRenderFlow();
    if (!isSupabaseConfigured()) return;
    const supabase = createClient();
    const channel = supabase
      .channel("dashboard_live_render_flow")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pipeline_jobs" },
        () => {
          void fetchRenderFlow();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "worker_heartbeats" },
        () => {
          void fetchRenderFlow();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [fetchRenderFlow]);

  useEffect(() => {
    if (!liveFlowActive && !now3Busy && kpi.queuedJobs <= 0) return;
    const timer = setInterval(() => {
      void fetchRenderFlow();
    }, 3000);
    return () => clearInterval(timer);
  }, [liveFlowActive, now3Busy, kpi.queuedJobs, fetchRenderFlow]);

  const isInfoDayToday = initialRoadmap?.is_info_day_today ?? false;
  const infoTopicTitle = initialRoadmap?.content_tip?.title ?? null;

  const renderReportFingerprint = useMemo(
    () =>
      [
        renderReadiness.readyCount,
        renderReadiness.totalAccounts,
        renderReadiness.missingHandles.join(","),
        isInfoDayToday ? "info" : "listing",
        infoTopicTitle ?? "",
        kpi.queuedJobs,
        lastRenderError ?? "",
        justCompletedRender ? "1" : "0",
      ].join("|"),
    [renderReadiness, isInfoDayToday, infoTopicTitle, kpi.queuedJobs, lastRenderError, justCompletedRender]
  );

  const fetchRenderReportAi = useCallback(
    async (force = false) => {
      const cacheKey = "bakuestate_ai_render_report_v2";
      if (!force && typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem(cacheKey);
          if (raw) {
            const cached = JSON.parse(raw) as {
              key?: string;
              data?: {
                headline: string;
                detail: string;
                tone: "normal" | "attention" | "urgent";
              };
            };
            if (cached.key === renderReportFingerprint && cached.data?.headline) {
              setRenderReportAi({ loading: false, ...cached.data });
              return;
            }
          }
        } catch {
          // ignore
        }
      }

      setRenderReportAi((prev) => ({ ...prev, loading: true }));
      try {
        const res = await fetch("/api/ai/daily-brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: "render_report",
            renderReport: {
              readyCount: renderReadiness.readyCount,
              totalAccounts: renderReadiness.totalAccounts,
              missingHandles: renderReadiness.missingHandles,
              readyHandles: renderReadiness.readyHandles,
              isInfoDayToday,
              infoTopicTitle,
              activeJobsCount: kpi.queuedJobs,
              lastError: lastRenderError,
              justCompleted: justCompletedRender,
            },
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          data?: {
            liveness?: {
              headline: string;
              detail: string;
              tone: "normal" | "attention" | "urgent";
            };
          };
        };
        if (!res.ok || !json.ok || !json.data?.liveness) {
          throw new Error("Render report AI unavailable");
        }
        setRenderReportAi({ loading: false, ...json.data.liveness });
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(
              cacheKey,
              JSON.stringify({
                key: renderReportFingerprint,
                data: json.data.liveness,
              })
            );
          } catch {
            // ignore
          }
        }
      } catch {
        const allDone =
          renderReadiness.readyCount > 0 &&
          renderReadiness.missingHandles.length === 0 &&
          !lastRenderError;
        const noneReady =
          renderReadiness.readyCount === 0 &&
          renderReadiness.missingHandles.length === 0 &&
          !lastRenderError;
        setRenderReportAi({
          loading: false,
          headline: allDone
            ? `Bütün hesablar üçün videolar tamdır (${renderReadiness.readyCount}/${renderReadiness.totalAccounts}).`
            : noneReady
              ? `Bu gün üçün hazır video hələ yoxdur (0/${renderReadiness.totalAccounts}).`
              : `${renderReadiness.readyCount}/${renderReadiness.totalAccounts} hesab hazırdır — ${renderReadiness.missingHandles.join(", ")} əksikdir.`,
          detail: lastRenderError
            ? `Son yoxlamada problem çıxdı: ${lastRenderError}`
            : allDone
              ? "Əlavə video düzəltməyə ehtiyac yoxdur."
              : noneReady
                ? "Yol xəritəsi yükləndikdə və ya render tamamlandıqda hesablar burada göstəriləcək."
                : "Yuxarıdakı «Çatışmayanı Düzəlt» düyməsinə basıb çatışmayan hesabı tamamlaya bilərsən.",
          tone: lastRenderError ? "urgent" : allDone ? "normal" : "attention",
        });
      }
    },
    [renderReportFingerprint, renderReadiness, lastRenderError, justCompletedRender]
  );

  const lastRenderFpRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastRenderFpRef.current === renderReportFingerprint) return;
    lastRenderFpRef.current = renderReportFingerprint;
    void fetchRenderReportAi(justCompletedRender);
  }, [renderReportFingerprint, fetchRenderReportAi, justCompletedRender]);

  async function handleRunLivenessCheck() {
    if (livenessBusy) return;
    setLivenessBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/pipeline/liveness-now", {
        method: "POST",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        job_id?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.job_id) {
        throw new Error(json.error || "Yoxlama başladıla bilmədi.");
      }

      const deadline = Date.now() + 120_000;
      let finishedStatus = "QUEUED";
      let finishedAt: string | null = null;
      let errMsg: string | null = null;

      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1500));
        const pollRes = await fetch(
          `/api/pipeline/liveness-now?job_id=${encodeURIComponent(json.job_id)}`
        );
        const pollJson = (await pollRes.json()) as {
          ok?: boolean;
          status?: string;
          finished_at?: string | null;
          error_message?: string | null;
        };
        if (pollJson.status === "SUCCEEDED") {
          finishedStatus = "SUCCEEDED";
          finishedAt = pollJson.finished_at || new Date().toISOString();
          break;
        }
        if (pollJson.status === "FAILED" || pollJson.status === "CANCELLED") {
          finishedStatus = pollJson.status;
          errMsg = pollJson.error_message || "Yoxlama xəta ilə bitdi.";
          break;
        }
      }

      if (finishedStatus === "SUCCEEDED") {
        setLastLivenessAt(finishedAt || new Date().toISOString());
        setFeedback({
          type: "ok",
          text: "Paylaşılan elanlar canlı yoxlandı.",
        });
        router.refresh();
      } else if (finishedStatus === "FAILED" || finishedStatus === "CANCELLED") {
        throw new Error(errMsg || "Yoxlama uğursuz oldu.");
      } else {
        setFeedback({
          type: "ok",
          text: "Yoxlama növbəyə qoyuldu — kompüterdəki worker açıqdırsa bir neçə saniyəyə tamamlanacaq.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Yoxlama xətası",
      });
    } finally {
      setLivenessBusy(false);
    }
  }

  const snapshotFingerprint = useMemo(() => {
    const opBaku = new Date(Date.now() - 1 * 60 * 60 * 1000);
    const bakuDate = `${opBaku.getUTCFullYear()}-${opBaku.getUTCMonth()}-${opBaku.getUTCDate()}`;
    const slotsKey = todaySlots
      .map((s) => {
        const sk = s.slot_key || s.niche;
        const plan = schedulePlan[sk] ?? schedulePlan[s.niche];
        const done = dailyTicks.includes(sk) || (!s.slot_key && dailyTicks.includes(s.niche)) || s.platforms_remaining.length === 0;
        const sched = scheduledTicks.includes(sk) || (!s.slot_key && scheduledTicks.includes(s.niche));
        return `${sk}:${Boolean(s.suggested_draft)}:${done}:${sched}:${plan?.scheduled_time ?? ""}:${plan?.recommended_time ?? ""}`;
      })
      .join(",");
    return [
      bakuDate,
      slotsKey,
      initialRoadmap?.last_published_today?.published_at ?? "",
      publishedRemovedAlerts.length,
      publishedPriceDrops.length,
      autoRenderEnabled,
      workerOnline,
      livenessMeta.checkedToday,
      livenessMeta.timeBaku ?? "",
      JSON.stringify(initialRoadmap?.social_sync_health ?? null),
    ].join("|");
  }, [
    todaySlots,
    dailyTicks,
    scheduledTicks,
    schedulePlan,
    initialRoadmap?.last_published_today?.published_at,
    publishedRemovedAlerts.length,
    publishedPriceDrops.length,
    autoRenderEnabled,
    workerOnline,
    livenessMeta.checkedToday,
    livenessMeta.timeBaku,
    initialRoadmap?.social_sync_health,
  ]);

  const dailyBriefPayload = useMemo(
    () => ({
      daysSinceStart: initialRoadmap?.days_since_start ?? 1,
      minScheduleLeadMinutes: MIN_SCHEDULE_LEAD_MINUTES,
      isInfoDayToday: initialRoadmap?.is_info_day_today ?? false,
      infoTopic: initialRoadmap?.content_tip
        ? {
            title: initialRoadmap.content_tip.title,
            hook_idea: initialRoadmap.content_tip.hook_idea,
          }
        : null,
      isWeeklyReviewDayToday: initialRoadmap?.is_weekly_review_day ?? false,
      autoRenderEnabled,
      workerOnline,
      livenessCheckedToday: livenessMeta.checkedToday,
      lastLivenessAtBaku: livenessMeta.timeBaku,
      lastPublishedToday: initialRoadmap?.last_published_today ?? null,
      todayVideos: initialRoadmap?.today_publications_stats ?? [],
      previousVideosAvg: initialRoadmap?.previous_publications_avg ?? null,
      todaySlots: todaySlots.map((s) => {
        const sk = s.slot_key || s.niche;
        const plan = schedulePlan[sk] ?? schedulePlan[s.niche];
        const done = dailyTicks.includes(sk) || (!s.slot_key && dailyTicks.includes(s.niche)) || s.platforms_remaining.length === 0;
        const sched = scheduledTicks.includes(sk) || (!s.slot_key && scheduledTicks.includes(s.niche));
        return {
          account_handle: s.slot_kind ? `${s.account_handle} [${s.slot_kind}]` : s.account_handle,
          time_baku: s.time_baku,
          recommended_schedule_time: plan?.recommended_time ?? s.time_baku,
          scheduled_time: plan?.scheduled_time ?? null,
          overflows_day: plan?.overflows_day ?? false,
          ready: Boolean(s.suggested_draft),
          ticked: done,
          scheduled: sched,
          listing_summary: s.suggested_draft
            ? `#${s.suggested_draft.bina_id} (${s.suggested_draft.title || ""})`
            : null,
        };
      }),
      removedAlerts: publishedRemovedAlerts.map((e) => ({
        bina_id: e.listings?.bina_id ?? null,
        title: e.listings?.title ?? null,
      })),
      priceDropAlerts: publishedPriceDrops.map((e) => ({
        bina_id: e.listings?.bina_id ?? null,
        price_delta_pct: e.price_delta_pct ?? null,
      })),
      kpi: {
        activeListings: kpi.activeListings,
        queuedJobs: kpi.queuedJobs,
        openLeads: kpi.openLeads,
        openTasks: initialTasks.length,
      },
      telemetry: initialRoadmap
        ? {
            igAccounts: initialRoadmap.ig_account_insights,
            tiktokAccounts: initialRoadmap.tiktok_account_insights,
            socialSyncHealth: initialRoadmap.social_sync_health,
          }
        : undefined,
    }),
    [
      initialRoadmap,
      autoRenderEnabled,
      workerOnline,
      livenessMeta.checkedToday,
      livenessMeta.timeBaku,
      todaySlots,
      dailyTicks,
      scheduledTicks,
      schedulePlan,
      publishedRemovedAlerts,
      publishedPriceDrops,
      kpi,
      initialTasks.length,
    ]
  );

  const dailyFallback = useMemo(
    () => ({
      tasks: {
        headline: fallbackBrief.headline,
        detail: fallbackBrief.advice,
        tone: fallbackBrief.tone,
      },
      videos: {
        headline: "Bugünkü videoların statistikası toplanır.",
        detail:
          "Bu gün paylaşılan videoların baxış və reaksiyası yeniləndikcə burada görünəcək.",
        tone: "normal" as const,
      },
      accounts: {
        headline: "Hesabların bugünkü aktivliyi izlənilir.",
        detail:
          "Bu gün paylaşım edən və növbədə gözləyən hesabların vəziyyətini Qərargahda müzakirə edə bilərsən.",
        tone: "normal" as const,
      },
    }),
    [fallbackBrief]
  );

  const duplicateListingIds = useMemo(
    () => new Set(duplicates.map((d) => d.candidate.id)),
    [duplicates]
  );

  const visibleTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          !(
            t.entity_type === "DUPLICATE_REVIEW" &&
            t.listing_id &&
            duplicateListingIds.has(t.listing_id)
          )
      ),
    [tasks, duplicateListingIds]
  );

  const overdueTasks = visibleTasks.filter((t) => isOverdue(t.due_at));
  const upcomingTasks = visibleTasks.filter((t) => !isOverdue(t.due_at));

  async function handleTaskAction(
    task: FollowUpTask,
    action: "done" | "snooze_3h" | "tomorrow"
  ) {
    setBusyId(task.id);
    setFeedback(null);
    const supabase = createClient();

    try {
      if (action === "done") {
        const { data, error } = await supabase.rpc(
          "update_follow_up_task_atomic",
          {
            p_task_id: task.id,
            p_status: "DONE",
            p_due_at: null,
          }
        );

        if (error) throw error;
        if (data && typeof data === "object" && "ok" in data && data.ok === false) {
          throw new Error((data as { error?: string }).error || "Tapşırıq yenilənə bilmədi.");
        }
        setTasks((prev) => prev.filter((item) => item.id !== task.id));
        setFeedback({ type: "ok", text: "Tapşırıq tamamlandı kimi qeyd edildi." });
      } else {
        const nextDue =
          action === "snooze_3h"
            ? getPlusHoursIso(3)
            : getTomorrowMorningBakuIso();

        const { data, error } = await supabase.rpc(
          "update_follow_up_task_atomic",
          {
            p_task_id: task.id,
            p_status: "SNOOZED",
            p_due_at: nextDue,
          }
        );

        if (error) throw error;
        if (data && typeof data === "object" && "ok" in data && data.ok === false) {
          throw new Error((data as { error?: string }).error || "Tapşırıq təxirə salına bilmədi.");
        }

        setTasks((prev) =>
          prev
            .map((item) =>
              item.id === task.id
                ? {
                    ...item,
                    status: "SNOOZED" as const,
                    due_at: nextDue,
                    snooze_count: (item.snooze_count ?? 0) + 1,
                  }
                : item
            )
            .sort(
              (a, b) =>
                new Date(a.due_at).getTime() - new Date(b.due_at).getTime()
            )
        );
        setFeedback({
          type: "ok",
          text:
            action === "snooze_3h"
              ? "Xatırlatma +3 saat təxirə salındı."
              : "Xatırlatma sabah 10:00 (Bakı) üçün təyin edildi.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "err",
        text: `Əməliyyat xətası: ${err instanceof Error ? err.message : "Naməlum xəta"}`,
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDuplicateDecision(
    pair: DuplicatePair,
    decision: "confirm" | "separate"
  ) {
    setBusyId(pair.candidate.id);
    setFeedback(null);
    const supabase = createClient();

    try {
      const { data, error } = await supabase.rpc(
        "resolve_duplicate_listing_atomic",
        {
          p_listing_id: pair.candidate.id,
          p_decision: decision === "confirm" ? "CONFIRM" : "SEPARATE",
        }
      );
      if (error) throw error;
      if (data && typeof data === "object" && "ok" in data && data.ok === false) {
        throw new Error(
          (data as { error?: string }).error || "Təkrar qərar xətası"
        );
      }

      setDuplicates((prev) =>
        prev.filter((d) => d.candidate.id !== pair.candidate.id)
      );
      setTasks((prev) =>
        prev.filter(
          (t) =>
            !(
              t.listing_id === pair.candidate.id &&
              t.entity_type === "DUPLICATE_REVIEW"
            )
        )
      );
      setFeedback({
        type: "ok",
        text:
          decision === "confirm"
            ? `#${pair.candidate.bina_id} təkrar elan kimi təsdiqləndi və arxivləndi.`
            : `#${pair.candidate.bina_id} ayrı mənzil kimi saxlanıldı və video render növbəsinə əlavə edildi.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: `Təkrar qərar xətası: ${err instanceof Error ? err.message : "Naməlum xəta"}`,
      });
    } finally {
      setBusyId(null);
    }
  }

  const liveStatsPulse = useLiveStatsPulse(initialRoadmap);

  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);

  const chartModel = useMemo(() => {
    const series =
      initialSocialSeries.length > 0
        ? initialSocialSeries
        : ["B.e", "Ç.a", "Ç", "C.a", "C", "Ş", "B"].map((dayLabel, i) => ({
            dateBaku: `d-${i}`,
            dayLabel,
            igViews: 0,
            ttViews: 0,
          }));
    const totalIg = series.reduce((acc, p) => acc + p.igViews, 0);
    const totalTt = series.reduce((acc, p) => acc + p.ttViews, 0);
    const total = totalIg + totalTt;
    const maxVal = Math.max(
      1,
      ...series.map((p) => Math.max(p.igViews, p.ttViews))
    );
    const stepX = series.length > 1 ? 380 / (series.length - 1) : 0;
    const igPts = series.map((p, i) => ({
      x: 20 + i * stepX,
      y: total > 0 ? 114 - (p.igViews / maxVal) * 90 : 108,
    }));
    const ttPts = series.map((p, i) => ({
      x: 20 + i * stepX,
      y: total > 0 ? 114 - (p.ttViews / maxVal) * 90 : 112,
    }));
    const igLine = buildSmoothPath(igPts);
    const igArea = `${igLine} L ${igPts[igPts.length - 1]?.x ?? 400} 114 L ${igPts[0]?.x ?? 20} 114 Z`;
    const ttLine = buildSmoothPath(ttPts);
    const ttArea = `${ttLine} L ${ttPts[ttPts.length - 1]?.x ?? 400} 114 L ${ttPts[0]?.x ?? 20} 114 Z`;
    return { series, total, totalIg, totalTt, igPts, ttPts, igLine, igArea, ttLine, ttArea };
  }, [initialSocialSeries]);

  const readinessRatio = useMemo(
    () =>
      renderReadiness.totalAccounts > 0
        ? Math.min(1, Math.max(0, renderReadiness.readyCount / renderReadiness.totalAccounts))
        : 0,
    [renderReadiness.readyCount, renderReadiness.totalAccounts]
  );
  const ringCircumference = 2 * Math.PI * 16;
  const activeListingsFill = useMemo(
    () => Math.min(1, Math.max(0.18, kpi.activeListings / 40)),
    [kpi.activeListings]
  );
  const openTasksFill = useMemo(
    () => (visibleTasks.length === 0 ? 1 : Math.min(1, Math.max(0.2, visibleTasks.length / 10))),
    [visibleTasks.length]
  );

  const totalViewsCompact = useMemo(() => {
    if (chartModel.total >= 1000) {
      return `${(chartModel.total / 1000).toFixed(1)}K`;
    }
    return String(chartModel.total);
  }, [chartModel.total]);

  const activeChartPoint =
    hoveredChartIdx !== null && chartModel.series[hoveredChartIdx]
      ? chartModel.series[hoveredChartIdx]
      : null;

  const todayDateAz = useMemo(() => {
    const months = [
      "Yanvar",
      "Fevral",
      "Mart",
      "Aprel",
      "May",
      "İyun",
      "İyul",
      "Avqust",
      "Sentyabr",
      "Oktyabr",
      "Noyabr",
      "Dekabr",
    ];
    const nowBaku = new Date(Date.now() + 4 * 60 * 60 * 1000);
    return `${nowBaku.getUTCDate()} ${months[nowBaku.getUTCMonth()]}`;
  }, []);

  return (
    <div className="w-full space-y-5">
      {/* Compact Studio Sub-header */}
      <div className="studio-enter stagger-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-[#C8D0D8] backdrop-blur-md">
              <span className="relative flex h-1.5 w-1.5 shrink-0">
                <span className="status-dot-halo absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
              <span>{todayDateAz} · Gündəlik əməliyyat studiyası</span>
            </span>
          </div>
          <h1 className="mt-1.5 text-xl font-bold tracking-tight text-white sm:text-[26px]">
            İcmal &amp; Video Konveyeri
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/listings" className="exec-btn-secondary py-2 text-xs">
            <Building2 className="h-3.5 w-3.5 text-[#AEB6BE]" />
            <span>Bütün Elanlar</span>
          </Link>
          <Link
            href="/leads?new=1"
            className="exec-btn-primary py-2 text-xs whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Yeni Müştəri</span>
          </Link>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`studio-enter flex items-center justify-between rounded-xl border px-4 py-3 text-sm backdrop-blur-xl ${
            feedback.type === "ok"
              ? "border-emerald-400/35 bg-emerald-500/[0.12] text-emerald-200"
              : "border-rose-400/35 bg-rose-500/[0.12] text-rose-200"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs opacity-75 hover:opacity-100"
          >
            Bağla
          </button>
        </div>
      )}

      {/* Row 1: Compact Inline Studio Telemetry Ribbon */}
      <section className="exec-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 studio-enter stagger-2">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 tabular-nums">
          <Link href="/listings" className="group flex items-center gap-2.5 hover:opacity-90 transition">
            <span className="h-2 w-2 rounded-full bg-[#E5B968]" />
            <span className="text-[12px] text-[#AEB6BE]">Aktiv Elan</span>
            <span className="font-mono text-[15px] font-bold text-white group-hover:text-[#F3D999] transition-colors">
              {kpi.activeListings}
            </span>
            <span className="text-[11px] text-emerald-300/90">bina.az</span>
          </Link>

          <span className="hidden sm:block h-4 w-px bg-white/[0.10]" aria-hidden="true" />

          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 32 32" className="h-6 w-6 shrink-0 -rotate-90" aria-hidden="true">
              <circle cx="16" cy="16" r="12" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="3" />
              <circle
                cx="16"
                cy="16"
                r="12"
                fill="none"
                stroke={renderReadiness.missingHandles.length === 0 ? "#34D399" : "#E5B968"}
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 12}
                strokeDashoffset={2 * Math.PI * 12 * (1 - readinessRatio)}
              />
            </svg>
            <span className="text-[12px] text-[#AEB6BE]">Video Hazırlıq</span>
            <span className="font-mono text-[15px] font-bold text-white">
              {renderReadiness.readyCount}/{renderReadiness.totalAccounts}
            </span>
            <span className="text-[11px] text-[#9CA29C]">
              {renderReadiness.missingHandles.length === 0
                ? "tam hazırdır"
                : `${renderReadiness.missingHandles.length} slot əksik`}
            </span>
          </div>

          <span className="hidden sm:block h-4 w-px bg-white/[0.10]" aria-hidden="true" />

          <Link href="/jobs?tab=worker" className="flex items-center gap-2 hover:opacity-90 transition">
            <span
              className={`h-2 w-2 rounded-full ${
                workerOnline ? "bg-emerald-400" : "bg-rose-400"
              }`}
            />
            <span className="text-[12px] text-[#AEB6BE]">Bulud Worker</span>
            <span
              className={`font-mono text-[13px] font-bold ${
                workerOnline ? "text-emerald-300" : "text-rose-300"
              }`}
            >
              {workerOnline ? "Onlayn" : "Oflayn"}
            </span>
            {kpi.queuedJobs > 0 && (
              <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10.5px] text-[#F3D999]">
                {kpi.queuedJobs} növbə
              </span>
            )}
          </Link>
        </div>

        <div className="flex items-center gap-3 tabular-nums">
          <div className="flex items-center gap-2 text-[12px]">
            <span className="text-[#AEB6BE]">Açıq Tapşırıq:</span>
            <span
              className={`font-mono text-[14px] font-bold ${
                overdueTasks.length > 0 ? "text-rose-300" : "text-white"
              }`}
            >
              {visibleTasks.length}
            </span>
            {overdueTasks.length > 0 && (
              <span className="text-[11px] font-medium text-rose-300">
                ({overdueTasks.length} gecikmiş)
              </span>
            )}
          </div>
          <span className="text-[11px] text-[#8E969E]">· {kpi.openLeads} müştəri</span>
        </div>
      </section>

      {/* AI Gündəlik Baxış — Unified 3-Column Editorial Strip */}
      <div className="studio-enter stagger-2">
        <AiBriefCards
          scope="daily"
          sectionTitle="AI Gündəlik Baxış"
          requestPayload={dailyBriefPayload}
          snapshotKey={snapshotFingerprint}
          fallback={dailyFallback}
        />
      </div>

      {/* Row 2: Hero Broadcast Stage (8 cols) + AI Tövsiyə & Şərh Axını (4 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 min-w-0 flex flex-col">
          {/* Hero Stage: Bu Günün Yayım Konveyeri */}
          <section className="studio-hero-card studio-enter stagger-2 p-5 lg:p-6 flex flex-col gap-4 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5B968]/30 bg-[#E5B968]/[0.12]">
                    <Video className="h-4 w-4 text-[#F3D999]" />
                  </span>
                  <h2 className="text-[19px] font-bold tracking-tight text-white">
                    Bu Günün Yayım Konveyeri
                  </h2>
                  <span
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11.5px] font-semibold tabular-nums ${
                      renderReadiness.missingHandles.length === 0
                        ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                        : "border-amber-400/30 bg-amber-400/[0.12] text-amber-200"
                    }`}
                  >
                    {renderReadiness.readyCount} / {renderReadiness.totalAccounts} Hazır
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] text-[#AEB6BE]">
                  {todayDateAz} · {todaySlots.length || 3} sosial hesab üzrə planlaşdırılmış əmlak videoları ·{" "}
                  <Link
                    href="/analytics?tab=roadmap"
                    className="text-[#F3D999] hover:underline"
                  >
                    Yol Xəritəsi ↗
                  </Link>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={autoBusy}
                  onClick={handleToggleAutoRender}
                  className={`rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-[border-color,background-color,color,transform] duration-150 ease-out active:scale-[0.96] whitespace-nowrap ${
                    autoRenderEnabled
                      ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-200 hover:bg-emerald-400/25"
                      : "border-white/[0.12] bg-white/[0.05] text-[#C2C7C1] hover:text-white hover:bg-white/[0.09]"
                  }`}
                  title="Hər səhər 09:00–10:00 (Bakı) avtomatik 3 yeni video hazırla"
                >
                  {autoBusy
                    ? "Saxlanılır..."
                    : autoRenderEnabled
                      ? "Avtomatik (09–10): Açıq"
                      : "Avtomatik (09–10): Bağlı"}
                </button>

                <button
                  type="button"
                  disabled={
                    infoJobBusy ||
                    infoJob?.status === "PENDING" ||
                    infoJob?.status === "CLAIMED" ||
                    infoJob?.status === "RUNNING"
                  }
                  onClick={() => void handleTriggerInfoVideos()}
                  title={
                    initialRoadmap?.is_info_day_today
                      ? "Bu günün 3 məlumat videosunu hazırla"
                      : "Növbəti Məlumat günü üçün 3 videonu əvvəlcədən hazırla"
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-400/[0.12] px-3 py-1.5 text-[12px] font-semibold text-[#8CC4FF] hover:bg-sky-400/20 active:scale-[0.96] transition-[border-color,background-color,transform] duration-150 ease-out disabled:opacity-60 whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {infoJobBusy
                      ? "Göndərilir..."
                      : infoJob?.status === "PENDING"
                        ? `Gözlənilir${infoJob.stage ? ` (${infoJob.stage})` : ""}`
                        : infoJob?.status === "CLAIMED" || infoJob?.status === "RUNNING"
                          ? `Hazırlanır${infoJob.stage ? ` · ${infoJob.stage}` : "..."}`
                          : infoJob?.status === "COMPLETED"
                            ? "Məlumat: 3/3 ✓"
                            : infoJob?.status === "FAILED"
                              ? "Məlumat: Yenidən"
                              : "Məlumat Videosu"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={now3Busy}
                  onClick={handleTriggerNow3Videos}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 px-3 py-1.5 text-[12px] font-semibold text-[#F3D999] hover:bg-[#E5B968]/25 active:scale-[0.96] transition-[border-color,background-color,transform] duration-150 ease-out disabled:opacity-60 whitespace-nowrap"
                  title="Yalnız hazır videosu olmayan hesablar üçün (hər hesabda max 1 hazır video) render başladır"
                >
                  <Wrench className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {now3Busy
                      ? "Hazırlanır..."
                      : `Çatışmayanı Düzəlt${
                          renderReadiness.missingHandles.length > 0
                            ? ` (${renderReadiness.missingHandles.length})`
                            : ""
                        }`}
                  </span>
                </button>
              </div>
            </div>

            {(infoJob?.stage || infoJob?.error_code) && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-semibold ${
                    infoJob?.error_code
                      ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
                      : "border-sky-400/30 bg-sky-400/[0.12] text-[#8CC4FF]"
                  }`}
                  title={infoJob?.error_text ?? undefined}
                >
                  {infoJob?.stage && <span>Stage: {infoJob.stage}</span>}
                  {infoJob?.error_code && <span>{infoJob.error_code}</span>}
                </span>
              </div>
            )}

            {/* 3 Architectural Photo-Based Storyboard Cards */}
            {todaySlots.length === 0 ? (
              <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-4 py-4 text-xs text-emerald-200">
                {initialRoadmap
                  ? "Bu günün planlaşdırılmış video paylaşımları tamamlanıb."
                  : "Yol Xəritəsi məlumatı mövcud deyil."}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 flex-1 items-stretch">
                {todaySlots.map((slot, idx) => {
                  const slotKey = slot.slot_key || slot.niche;
                  const tt = slot.platform_times?.TIKTOK || slot.time_baku;
                  const ig = slot.platform_times?.INSTAGRAM_REELS || slot.time_baku;
                  const isTicked =
                    dailyTicks.includes(slotKey) ||
                    (!slot.slot_key && dailyTicks.includes(slot.niche)) ||
                    slot.platforms_remaining.length === 0;
                  const draft =
                    slot.suggested_draft ??
                    (isTicked ? (initialTodayPublishedByNiche[slot.niche] ?? null) : null);
                  const isScheduled =
                    !isTicked &&
                    (scheduledTicks.includes(slotKey) ||
                      (!slot.slot_key && scheduledTicks.includes(slot.niche)));
                  const plan = schedulePlan[slotKey] ?? schedulePlan[slot.niche];
                  const isPickerOpen = schedulePickerNiche === slotKey;
                  const isCurrent =
                    !isTicked &&
                    !isScheduled &&
                    (initialRoadmap?.today_next_slot?.slot_key ||
                      initialRoadmap?.today_next_slot?.niche) === slotKey &&
                    initialRoadmap?.today_next_slot?.date_baku === slot.date_baku;
                  const displayTime =
                    isScheduled && plan?.scheduled_time
                      ? plan.scheduled_time
                      : plan?.recommended_time && !plan.overflows_day
                        ? plan.recommended_time
                        : slot.time_baku;
                  const badgeLabel = isTicked
                    ? "Paylaşıldı"
                    : isScheduled
                      ? `Plan: ${plan?.scheduled_time ?? slot.time_baku}`
                      : draft
                        ? "Hazır"
                        : "Yoxlanılır";
                  const badgeTone = isTicked || draft
                    ? "border-emerald-400/35 bg-emerald-500/25 text-emerald-200"
                    : isScheduled
                      ? "border-sky-400/35 bg-sky-500/25 text-[#8CC4FF]"
                      : "border-amber-400/35 bg-amber-500/25 text-amber-200";
                  const titleText = slot.is_info_day
                    ? draft?.title || slot.info_topic || "Məlumat Günü Videosu"
                    : draft?.title ||
                      (isTicked ? "Paylaşım tamamlandı" : "Yeni elan gözlənilir");
                  const staggerClass = idx === 0 ? "stagger-2" : idx === 1 ? "stagger-3" : "stagger-4";

                  return (
                    <div
                      key={`${slot.date_baku}-${slot.niche}-${idx}`}
                      className={`studio-enter ${staggerClass} exec-card-interactive group flex flex-col overflow-hidden rounded-xl border ${
                        isTicked
                          ? "border-emerald-400/30 bg-emerald-400/[0.04]"
                          : isCurrent
                            ? "border-[#E5B968]/50 bg-white/[0.055] shadow-[0_0_28px_-14px_rgba(229,185,104,0.5)]"
                            : "border-white/[0.12] bg-white/[0.045]"
                      }`}
                    >
                      {/* Photo / Studio Frame */}
                      <div className="relative flex-1 min-h-40 w-full overflow-hidden bg-[#14171B] outline outline-1 -outline-offset-1 outline-white/10">
                        {draft?.thumbnail_url ? (
                          <img
                            src={draft.thumbnail_url}
                            alt={titleText}
                            className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
                          />
                        ) : (
                          <div
                            className={`flex h-full w-full flex-col items-center justify-center gap-2 text-[#8E969E] ${
                              isTicked
                                ? "bg-[radial-gradient(circle_at_50%_30%,rgba(52,211,153,0.16),transparent_68%),linear-gradient(180deg,#161E1B_0%,#111418_100%)]"
                                : "bg-[radial-gradient(circle_at_50%_30%,rgba(229,185,104,0.14),transparent_68%),linear-gradient(180deg,#181C21_0%,#111418_100%)]"
                            }`}
                          >
                            <div
                              className={`flex h-11 w-11 items-center justify-center rounded-xl border ${
                                isTicked
                                  ? "border-emerald-400/25 bg-emerald-400/[0.08]"
                                  : "border-white/[0.10] bg-white/[0.04]"
                              }`}
                            >
                              {isTicked ? (
                                <CheckCircle2 className="h-5 w-5 text-emerald-300" />
                              ) : slot.is_info_day ? (
                                <Sparkles className="h-5 w-5 text-[#E5B968]/80" />
                              ) : (
                                <Building2 className="h-5 w-5 text-[#9CA29C]" />
                              )}
                            </div>
                            <span
                              className={`max-w-[82%] truncate text-[11px] font-medium ${
                                isTicked ? "text-emerald-200/90" : "text-[#9CA29C]"
                              }`}
                            >
                              {isTicked
                                ? "Bu gün üçün yayım bitib"
                                : slot.is_info_day
                                  ? draft
                                    ? "Məlumat Videosu Hazırdır"
                                    : "Məlumat mövzusu hazırlanır"
                                  : "Video gözlənilir"}
                            </span>
                          </div>
                        )}
                        <div className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/60 to-transparent" />

                        <div className="absolute left-2.5 right-2.5 top-2.5 flex items-center justify-between gap-2">
                          <span className="rounded-md border border-white/10 bg-black/65 px-2 py-0.5 font-mono text-[11.5px] font-bold text-white tabular-nums backdrop-blur-md">
                            {displayTime}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold backdrop-blur-md ${badgeTone}`}
                          >
                            {isTicked || draft ? (
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                            ) : (
                              <Clock className="h-3 w-3 shrink-0" />
                            )}
                            <span>{badgeLabel}</span>
                          </span>
                        </div>
                      </div>

                      {/* Clean Editorial Caption & Controls */}
                      <div className="flex shrink-0 flex-col justify-between gap-2.5 px-3.5 py-3 text-[11.5px]">
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="truncate text-[13.5px] font-bold text-white leading-snug">
                              {titleText}
                            </span>
                            {!slot.is_info_day && draft?.price_azn ? (
                              <span className="shrink-0 font-mono text-[12px] font-bold text-[#F3D999] tabular-nums">
                                {draft.price_azn.toLocaleString("en-US").replace(/,/g, " ")} ₼
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[#AEB6BE]">
                            <span className="truncate font-mono text-[10.5px] text-[#9CA29C]">
                              {slot.account_handle} · TT {tt} / IG {ig}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[#8E969E]">
                              {draft?.bina_id
                                ? `#${draft.bina_id}`
                                : slot.is_info_day
                                  ? "Məlumat"
                                  : isTicked
                                    ? "Tamam"
                                    : "Boş"}
                            </span>
                          </div>
                        </div>

                        {!slot.is_info_day && !draft && retryReports[slot.niche] && (
                          <p
                            className={`text-[10.5px] leading-snug ${
                              retryReports[slot.niche].status === "found"
                                ? "text-emerald-300"
                                : retryReports[slot.niche].status === "error"
                                  ? "text-rose-300"
                                  : retryReports[slot.niche].status === "searching"
                                    ? "text-[#8CC4FF]"
                                    : "text-amber-200"
                            }`}
                          >
                            {retryReports[slot.niche].message}
                          </p>
                        )}

                        <div className="space-y-1.5 pt-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                          {slot.is_info_day ? (
                            !isTicked && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSharePackTarget({
                                    binaId: draft?.bina_id || "",
                                    niche: slot.niche,
                                    accountHandle: slot.account_handle,
                                    title:
                                      draft?.title ||
                                      slot.info_topic ||
                                      "Məlumat Günü Videosu",
                                    isInfoDay: !draft?.bina_id,
                                    infoTopic: slot.info_topic ?? null,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-400/[0.12] px-2 py-1 text-[10.5px] font-semibold text-[#8CC4FF] hover:bg-sky-400/20 active:scale-[0.96] transition-[background-color,transform] duration-150"
                              >
                                <span>TT + IG</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </button>
                            )
                          ) : draft ? (
                            <>
                              <Link
                                href={`/listings/${draft.bina_id}`}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-400/[0.12] px-2 py-1 text-[10.5px] font-semibold text-emerald-200 hover:bg-emerald-400/20 active:scale-[0.96] transition-[background-color,transform] duration-150"
                              >
                                <span>Video</span>
                                <ArrowRight className="h-2.5 w-2.5" />
                              </Link>
                              {!isTicked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSharePackTarget({
                                      binaId: draft.bina_id,
                                      niche: slot.niche,
                                      accountHandle: slot.account_handle,
                                      title: draft.title,
                                      priceAzn: draft.price_azn ?? null,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] bg-white/[0.06] px-2 py-1 text-[10.5px] font-medium text-[#D2D7DC] hover:border-[#E5B968]/40 hover:text-[#F3D999] active:scale-[0.96] transition-[border-color,color,transform] duration-150"
                                >
                                <span>TT + IG</span>
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </>
                          ) : isTicked ? null : (
                            <>
                              <button
                                type="button"
                                disabled={retryingNiche !== null}
                                onClick={() => void handleRetryMissingNiche(slot.niche)}
                                className="inline-flex items-center gap-1 rounded-md border border-amber-400/30 bg-amber-400/[0.12] px-2 py-1 text-[10.5px] font-semibold text-amber-200 hover:bg-amber-400/20 active:scale-[0.96] transition-[background-color,transform] duration-150 disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-2.5 w-2.5 ${
                                    retryingNiche === slot.niche ? "animate-spin" : ""
                                  }`}
                                />
                                <span>
                                  {retryingNiche === slot.niche ? "Yoxlanılır..." : "Yoxla"}
                                </span>
                              </button>
                              <Link
                                href={`/listings?niche=${slot.niche}`}
                                className="inline-flex items-center gap-1 rounded-md bg-[#E5B968] px-2 py-1 text-[10.5px] font-bold text-[#13171A] hover:brightness-110 active:scale-[0.96] transition-[filter,transform] duration-150"
                              >
                                <span>Elan Seç</span>
                              </Link>
                            </>
                          )}

                          {!isTicked && (
                            <button
                              type="button"
                              disabled={tickBusyNiche === slotKey}
                              onClick={() => {
                                if (isPickerOpen) {
                                  setSchedulePickerNiche(null);
                                } else {
                                  setSchedulePickerNiche(slotKey);
                                  setScheduleTimeDraft(
                                    plan?.scheduled_time ||
                                      plan?.recommended_time ||
                                      slot.time_baku
                                  );
                                }
                              }}
                              className={`ml-auto inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-semibold active:scale-[0.96] transition-[border-color,background-color,color,transform] duration-150 ${
                                isScheduled
                                  ? "border-sky-400/40 bg-sky-400/15 text-[#8CC4FF]"
                                  : "border-white/[0.12] bg-white/[0.05] text-[#AEB6BE] hover:text-white"
                              }`}
                            >
                              <Clock className="h-2.5 w-2.5" />
                              <span>{isScheduled ? "Dəyiş" : "Plan"}</span>
                            </button>
                          )}
                          </div>

                          <button
                            type="button"
                            disabled={tickBusyNiche === slotKey}
                            onClick={() =>
                              handleToggleSlotTick(slot.date_baku, slot.niche, slot.slot_key)
                            }
                            className={`flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold active:scale-[0.97] transition-[border-color,background-color,color,transform] duration-150 ${
                              isTicked
                                ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-200"
                                : "border-white/[0.12] bg-white/[0.045] text-[#D2D7DC] hover:border-emerald-400/35 hover:bg-emerald-400/[0.09] hover:text-emerald-200"
                            }`}
                          >
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            <span>{isTicked ? "Paylaşıldı ✓" : "Paylaşdım"}</span>
                          </button>
                        </div>

                        {isPickerOpen && !isTicked && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 p-2 text-[11px]">
                            <input
                              type="time"
                              value={scheduleTimeDraft}
                              onChange={(e) => setScheduleTimeDraft(e.target.value)}
                              className="rounded border border-sky-400/35 bg-[#121519]/80 px-1.5 py-0.5 font-mono text-[11px] text-white outline-none focus:border-[#E5B968]"
                            />
                            <button
                              type="button"
                              disabled={tickBusyNiche === slotKey || !scheduleTimeDraft}
                              onClick={() =>
                                handleConfirmScheduledTime(
                                  slot.date_baku,
                                  slot.niche,
                                  scheduleTimeDraft,
                                  slot.slot_key
                                )
                              }
                              className="rounded bg-[#E5B968] px-2 py-0.5 font-bold text-[#13171A]"
                            >
                              Təsdiq
                            </button>
                            {isScheduled && (
                              <button
                                type="button"
                                disabled={tickBusyNiche === slotKey}
                                onClick={() =>
                                  handleToggleScheduledTick(
                                    slot.date_baku,
                                    slot.niche,
                                    null,
                                    slot.slot_key
                                  )
                                }
                                className="rounded border border-rose-400/35 bg-rose-500/15 px-1.5 py-0.5 text-rose-200"
                              >
                                Sil
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {(liveFlowActive || now3Busy) && liveFlow && (
              <LiveRenderPipeline flow={liveFlow} />
            )}
          </section>
        </div>

        {/* RIGHT 4 COLS: Golden AI Gündəlik Tövsiyə + Şərh və Broker Axını */}
        <div className="flex flex-col gap-5 lg:col-span-4 min-w-0">
          {/* Golden Glass AI Gündəlik Tövsiyə (AI Video Hazırlıq Raporu) */}
          <section
            className={`studio-enter stagger-4 p-5 ${
              renderReportAi.tone === "urgent"
                ? "exec-card exec-card-interactive border-rose-400/35 bg-rose-500/[0.08]"
                : "exec-card-gold"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15">
                  <Zap className="h-3.5 w-3.5 text-[#F3D999] fill-[#F3D999]/30" />
                </span>
                <h2 className="text-[15.5px] font-bold text-white">
                  AI Gündəlik Tövsiyə
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5B968]/35 bg-[#E5B968]/20 px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wide text-[#F3D999]">
                <span className="studio-gold-rim h-1.5 w-1.5 rounded-full bg-[#F3D999]" />
                {now3Busy || liveFlowActive || renderReportAi.loading
                  ? "ANALİZ"
                  : "CANLI"}
              </span>
            </div>

            {renderReportAi.loading && !renderReportAi.headline ? (
              <p className="mt-2.5 text-[13px] text-[#D8DEE4]">
                {kpi.queuedJobs > 0 || liveFlowActive
                  ? "Worker hazırda videonu yığır (hazırlanır)..."
                  : "Hazırlıq vəziyyəti yoxlanılır..."}
              </p>
            ) : (
              <>
                <p className="mt-2.5 text-[13.5px] font-semibold leading-snug text-white">
                  {renderReportAi.headline}
                </p>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#E8ECE5]/90">
                  {renderReportAi.detail}
                </p>
              </>
            )}

            {(() => {
              const infoSlots = (initialRoadmap?.rolling_7d_slots ?? []).filter(
                (s) => s.is_info_day
              );
              if (infoSlots.length === 0) return null;
              const nextDate = infoSlots[0].date_baku;
              const sameDay = infoSlots.filter((s) => s.date_baku === nextDate);
              const readyCount = sameDay.filter(
                (s) =>
                  (s.ready_drafts_count ?? 0) > 0 ||
                  Boolean(s.suggested_draft?.bina_id)
              ).length;
              const totalCount = Math.min(3, sameDay.length);
              const bakuToday = initialRoadmap?.baku_today ?? "";
              const isToday = nextDate === bakuToday;
              let isTomorrow = false;
              if (bakuToday) {
                const t = new Date(`${bakuToday}T12:00:00Z`);
                t.setUTCDate(t.getUTCDate() + 1);
                isTomorrow = t.toISOString().slice(0, 10) === nextDate;
              }
              const whenLabel = isToday
                ? "Bu gün"
                : isTomorrow
                  ? "Sabah"
                  : nextDate.slice(5);
              return (
                <div className="mt-3">
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                      readyCount >= totalCount
                        ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                        : "border-sky-400/35 bg-sky-500/15 text-[#8CC4FF]"
                    }`}
                  >
                    {whenLabel} Məlumat günü ({nextDate.slice(5)}) • {readyCount}/
                    {totalCount} {readyCount >= totalCount ? "hazırdır ✓" : "hazır deyil"}
                  </span>
                </div>
              );
            })()}

            <button
              type="button"
              onClick={() =>
                copilot?.openAgentHub("analitika", {
                  initialPrompt: renderReportAi.headline
                    ? `Video hazırlığı raporunu müzakirə edək: "${renderReportAi.headline} ${renderReportAi.detail}". Nə edək?`
                    : "Çatışmayan videolarla bağlı vəziyyətə baxaq.",
                  autoSend: true,
                  freshThread: false,
                })
              }
              className="mt-3.5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#F3D999] hover:text-white transition"
            >
              <span>AI Qərargahında müzakirə et</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </section>

          {/* Compact Studio Hesab Səmərəliliyi */}
          <section className="exec-card exec-card-interactive studio-enter stagger-5 p-5 space-y-3 flex-1 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <BarChart3 className="h-4 w-4 text-[#8CC4FF] shrink-0" />
                  <h2 className="text-[15.5px] font-bold text-white truncate">
                    Hesab Səmərəliliyi
                  </h2>
                </div>
                <Link
                  href="/analytics"
                  className="font-mono text-[11.5px] text-[#F3D999] hover:text-white transition-colors shrink-0"
                >
                  Analitika ↗
                </Link>
              </div>

              {(() => {
                const items = initialNicheEfficiency;
                const totalVideos = items.reduce((sum, x) => sum + x.videos, 0);
                if (items.length === 0 || totalVideos === 0) {
                  return (
                    <div className="rounded-xl border border-white/10 bg-white/[0.045] px-3.5 py-3 text-xs text-[#9CA29C]">
                      Paylaşılmış videolar üzrə statistika hələ toplanmayıb.
                    </div>
                  );
                }
                const maxAvgViews = Math.max(1, ...items.map((x) => x.avgViews));
                const accentFor = (niche: NicheEfficiencyItem["niche"]) => {
                  if (niche === "AFFORDABLE") return { bar: "bg-emerald-400", dot: "bg-emerald-400", text: "text-emerald-300" };
                  if (niche === "GENERAL") return { bar: "bg-[#8CC4FF]", dot: "bg-[#8CC4FF]", text: "text-[#8CC4FF]" };
                  return { bar: "bg-[#E5B968]", dot: "bg-[#E5B968]", text: "text-[#F3D999]" };
                };
                return (
                  <>
                    <div className="flex items-center justify-between text-[11px] text-[#8E969E]">
                      <span>Ort. baxış · izləmə · save</span>
                      <span className="font-mono tabular-nums">{totalVideos} video</span>
                    </div>
                    <div className="space-y-2.5">
                      {items.map((item) => {
                        const pct = Math.max(8, Math.round((item.avgViews / maxAvgViews) * 100));
                        const accent = accentFor(item.niche);
                        return (
                          <div
                            key={item.niche}
                            className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[12px]">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${accent.dot}`} />
                                <span className="font-semibold text-white truncate">
                                  {item.label}
                                </span>
                                <span className="text-[10.5px] text-[#8E969E] truncate hidden sm:inline">
                                  {item.handle}
                                </span>
                              </div>
                              <span className={`font-mono text-[12px] font-semibold tabular-nums shrink-0 ${accent.text}`}>
                                {item.avgViews} baxış
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${accent.bar}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between text-[10.5px] font-mono text-[#9CA29C] tabular-nums">
                              <span>{item.videos} video</span>
                              <span>
                                {item.avgWatchSec !== null
                                  ? `${item.avgWatchSec.toFixed(1)} san izləmə`
                                  : "—"}
                              </span>
                              <span>{item.avgSaves.toFixed(1)} save</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>
          </section>
        </div>
      </div>

      {/* Row 3: 3-Column Balanced Full-Screen Bento (Elan Vitrini + Sosial Dinamika + Elan Axını) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch studio-enter stagger-5">
        {/* bina.az Elan Vitrini */}
        <section className="exec-card lg:col-span-4 p-5 flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-center justify-between pb-3.5">
              <div className="flex items-center gap-2">
                <h2 className="text-[15.5px] font-bold text-white">
                  bina.az Elan Vitrini
                </h2>
                <span className="rounded-md border border-white/[0.10] bg-white/[0.08] px-2 py-0.5 font-mono text-[11px] text-[#D2D7DC] tabular-nums">
                  {kpi.activeListings}
                </span>
              </div>
              <Link
                href="/listings"
                className="group/link inline-flex items-center gap-1 text-[12px] font-semibold text-[#F3D999] hover:text-white transition-colors duration-150"
              >
                <span>Hamısı</span>
                <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
              </Link>
            </div>

            {initialShowcaseListings.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-white/[0.045] px-4 py-6 text-center text-xs text-[#9CA29C]">
                Aktiv elan vitrini yüklənir və ya mövcud deyil.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {initialShowcaseListings.map((item) => (
                  <Link
                    key={item.id}
                    href={`/listings/${item.bina_id}`}
                    className="group/row flex items-center gap-3 py-2.5 px-1.5 rounded-lg transition hover:bg-white/[0.04]"
                  >
                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#14171B] outline outline-1 -outline-offset-1 outline-white/10">
                      {item.thumbnail_url ? (
                        <img
                          src={item.thumbnail_url}
                          alt={item.title || item.location || "Elan şəkli"}
                          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover/row:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#8E969E]">
                          <Building2 className="h-4 w-4" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="shrink-0 font-mono text-[10.5px] text-[#8E969E]">
                          #{item.bina_id}
                        </span>
                        <span className="truncate text-[13px] font-semibold text-white">
                          {item.title || item.location || "Elan"}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[#9CA29C]">
                        {[
                          item.rooms ? `${item.rooms} otaq` : null,
                          item.area ? `${item.area} m²` : null,
                          item.floor && item.floors
                            ? `${item.floor}/${item.floors}`
                            : item.location,
                          item.has_bill_of_sale ? "Kupçalı" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "bina.az elanı"}
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      <div className="font-mono text-[13px] font-bold text-[#F3D999]">
                        {formatAzn(item.price_azn_normalized)}
                      </div>
                      {item.drop_azn && item.drop_azn > 0 ? (
                        <div className="inline-flex items-center justify-end gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-300">
                          <TrendingDown className="h-3 w-3 shrink-0" />
                          <span>-{formatAzn(item.drop_azn)}</span>
                        </div>
                      ) : (
                        <div className="text-[11px] text-[#AEB6BE]">
                          {item.status_label}
                        </div>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Sosial Media Dinamikası (Real 7-day Animated SVG Chart) */}
        <section className="exec-card exec-card-interactive lg:col-span-4 flex flex-col justify-between p-5 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-bold text-white">
                Sosial Media Dinamikası
              </h2>
              <div className="mt-1 flex flex-wrap items-baseline gap-2 tabular-nums">
                <span className="font-mono text-[24px] font-bold leading-none text-white">
                  {activeChartPoint
                    ? `${((activeChartPoint.igViews + activeChartPoint.ttViews) / 1000).toFixed(1)}K`
                    : totalViewsCompact}
                </span>
                <span className="text-[12px] font-semibold text-emerald-300">
                  {activeChartPoint
                    ? `${activeChartPoint.dayLabel} · IG ${activeChartPoint.igViews.toLocaleString("en-US")} · TT ${activeChartPoint.ttViews.toLocaleString("en-US")}`
                    : "son 7 gün baxış"}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-3 text-[11px] font-medium text-[#AEB6BE]">
              <span className="inline-flex items-center gap-1.5 text-[#F3D999]">
                <span className="h-0.5 w-3 rounded-full bg-[#E5B968]" />
                IG
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="h-0.5 w-3 rounded-full bg-[#34D399]" />
                TT
              </span>
            </div>
          </div>

          <div className="w-full pt-3">
            {(() => {
              const chartPeak = Math.max(
                1,
                ...chartModel.series.map((s) => Math.max(s.igViews, s.ttViews))
              );
              const fmtTick = (n: number) =>
                n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : String(Math.round(n));
              return (
            <svg
              viewBox="0 0 420 148"
              className="h-[168px] w-full overflow-visible"
              role="img"
              aria-label="Son 7 günün sosial media baxış qrafiki"
              onMouseLeave={() => setHoveredChartIdx(null)}
            >
              <defs>
                <linearGradient id="studioGoldFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#E5B968" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#E5B968" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id="studioEmeraldFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#34D399" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#34D399" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              {[
                { y: 24, label: fmtTick(chartPeak) },
                { y: 64, label: fmtTick(chartPeak / 2) },
                { y: 104, label: "0" },
              ].map((tick) => (
                <g key={tick.y}>
                  <line
                    x1="14"
                    y1={tick.y}
                    x2="386"
                    y2={tick.y}
                    stroke="rgba(255,255,255,0.06)"
                    strokeDasharray="3 4"
                  />
                  <text
                    x="414"
                    y={tick.y + 3}
                    textAnchor="end"
                    className="fill-[#8E969E] font-mono text-[9px]"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}
              {hoveredChartIdx !== null && chartModel.igPts[hoveredChartIdx] && (
                <line
                  x1={chartModel.igPts[hoveredChartIdx].x}
                  y1="16"
                  x2={chartModel.igPts[hoveredChartIdx].x}
                  y2="114"
                  stroke="rgba(229,185,104,0.35)"
                  strokeDasharray="2 3"
                />
              )}
              <path d={chartModel.ttArea} fill="url(#studioEmeraldFill)" className="chart-area-reveal" />
              <path d={chartModel.igArea} fill="url(#studioGoldFill)" className="chart-area-reveal" />
              <path
                d={chartModel.igLine}
                pathLength={1}
                fill="none"
                stroke="#E5B968"
                strokeWidth="2.5"
                strokeLinecap="round"
                className="chart-line-draw"
              />
              <path
                d={chartModel.ttLine}
                pathLength={1}
                fill="none"
                stroke="#34D399"
                strokeWidth="2.1"
                strokeLinecap="round"
                className="chart-line-draw-delayed"
              />
              {chartModel.series.map((p, idx) => {
                const igPt = chartModel.igPts[idx];
                const ttPt = chartModel.ttPts[idx];
                const isActivePt = hoveredChartIdx === idx;
                return (
                  <g
                    key={p.dateBaku}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredChartIdx(idx)}
                  >
                    <rect
                      x={igPt.x - 24}
                      y="10"
                      width="48"
                      height="128"
                      fill="transparent"
                    />
                    <circle
                      cx={igPt.x}
                      cy={igPt.y}
                      r={isActivePt ? 4.8 : 2.6}
                      fill="#E5B968"
                      stroke="#191D22"
                      strokeWidth={isActivePt ? 2 : 1}
                      className="transition-[r] duration-150 ease-out"
                    />
                    <circle
                      cx={ttPt.x}
                      cy={ttPt.y}
                      r={isActivePt ? 4.2 : 2.2}
                      fill="#34D399"
                      stroke="#191D22"
                      strokeWidth={isActivePt ? 2 : 1}
                      className="transition-[r] duration-150 ease-out"
                    />
                    <text
                      x={igPt.x}
                      y="136"
                      textAnchor="middle"
                      className={`font-mono text-[10px] transition-colors duration-150 ${
                        isActivePt ? "fill-[#F3D999] font-bold" : "fill-[#9CA29C]"
                      }`}
                    >
                      {p.dayLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
              );
            })()}

            <div className="mt-1 flex items-center justify-between border-t border-white/[0.08] pt-2.5 text-[11px] font-mono tabular-nums text-[#AEB6BE]">
              <span>
                IG: <strong className="text-[#F3D999]">{chartModel.totalIg.toLocaleString("en-US")}</strong>
              </span>
              <span>
                TT: <strong className="text-emerald-300">{chartModel.totalTt.toLocaleString("en-US")}</strong>
              </span>
            </div>
          </div>
        </section>

        {/* Elan & Dəyişiklik Axını (Liveness Check + Alerts) */}
        <section className="exec-card lg:col-span-4 p-5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 text-[#F3D999] shrink-0" />
              <h2 className="text-[15.5px] font-bold text-white truncate">
                Elan &amp; Dəyişiklik Axını
              </h2>
            </div>
            <button
              type="button"
              disabled={livenessBusy}
              onClick={handleRunLivenessCheck}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-[border-color,background-color,color,transform] duration-150 ease-out active:scale-[0.96] disabled:opacity-60 ${
                livenessMeta.checkedToday
                  ? "border border-white/[0.12] bg-white/[0.06] text-[#D2D7DC] hover:bg-white/[0.10]"
                  : "bg-[#E5B968] text-[#13171A] hover:brightness-110"
              }`}
            >
              <RefreshCw
                className={`h-3 w-3 ${livenessBusy ? "animate-spin" : ""}`}
              />
              <span>
                {livenessBusy
                  ? "Yoxlanılır..."
                  : livenessMeta.checkedToday
                    ? "Yenidən Yoxla"
                    : "Elanları Yoxla"}
              </span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#9CA29C]">
            <span>Paylaşılan elanların canlı vəziyyəti</span>
            {livenessMeta.checkedToday ? (
              <span className="text-emerald-300 font-medium">
                ✓ Bu gün {livenessMeta.timeBaku ?? ""}
              </span>
            ) : (
              <span className="text-amber-200 font-medium">Yoxlanılmayıb</span>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              copilot?.openAgentHub("analitika", {
                initialPrompt: livenessAi.headline
                  ? `Paylaşılmış elanların yoxlamasını müzakirə edək: "${livenessAi.headline} ${livenessAi.detail}". Necə davam edək?`
                  : "Paylaşılan elanlarda satılan və ya qiyməti düşən varsa necə davam edək?",
                autoSend: true,
                freshThread: false,
              })
            }
            className={`w-full text-left rounded-r-xl border-l-2 py-2.5 pl-3 pr-2 transition hover:bg-white/[0.04] cursor-pointer space-y-1 ${
              livenessAi.tone === "urgent"
                ? "border-rose-400 bg-rose-500/[0.06]"
                : livenessAi.tone === "attention"
                  ? "border-[#E5B968] bg-[#E5B968]/[0.05]"
                  : "border-[#E5B968]/50 bg-white/[0.025]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Bot className="h-3.5 w-3.5 text-[#F3D999]" />
                <span>AI Menecer Rəyi</span>
              </span>
              {livenessAi.loading && (
                <span className="text-[#8CC4FF] animate-pulse">Analiz...</span>
              )}
            </div>
            {livenessAi.loading && !livenessAi.headline ? (
              <p className="text-xs text-[#9CA29C]">Vəziyyət yoxlanılır...</p>
            ) : (
              <>
                <p className="text-[12.5px] font-medium text-white">
                  {livenessAi.headline}
                </p>
                <p className="text-[11.5px] leading-snug text-[#D2D7DC]">
                  {livenessAi.detail}
                </p>
              </>
            )}
          </button>

          {(publishedRemovedAlerts.length > 0 || publishedPriceDrops.length > 0) && (
            <div className="space-y-2">
              {publishedRemovedAlerts.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-rose-400/30 bg-rose-500/[0.08] p-3 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-rose-200">
                      ❌ #{ev.listings?.bina_id} satılıb / silinib
                    </span>
                    <span className="text-[10px] text-rose-300">Silmə!</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopySoldComment(ev.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-400/35 bg-[#121519]/70 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20"
                    >
                      <Copy className="h-3 w-3" />
                      <span>
                        {copiedAlertId === ev.id
                          ? "Kopyalandı!"
                          : "Satılıb Kommentini Kopyala"}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `dismiss-${ev.id}`}
                      onClick={() => handleDismissListingEvent(ev.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1 text-[11px] font-semibold text-[#E8ECE5] hover:border-emerald-400/40 hover:text-emerald-200 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{busyId === `dismiss-${ev.id}` ? "..." : "Etdim ✓"}</span>
                    </button>
                  </div>
                </div>
              ))}

              {publishedPriceDrops.map((ev) => {
                const oldP = Number(
                  ev.old_value_json?.price_azn ??
                    ev.old_value_json?.price_azn_normalized ??
                    ev.old_value_json?.price ??
                    0
                );
                const newP = Number(
                  ev.new_value_json?.price_azn ??
                    ev.new_value_json?.price_azn_normalized ??
                    ev.new_value_json?.price ??
                    0
                );
                const absDelta = Math.abs(Number(ev.price_delta_pct || 0));
                const isSmallDrop = absDelta < 5;
                const pinCommentText =
                  oldP > 0 && newP > 0
                    ? `📌 Yeniləmə: Qiymət ${formatAzn(oldP)}-dən ${formatAzn(newP)}-ə endirilib. Baxış və ətraflı məlumat üçün DM yazın.`
                    : `📌 Yeniləmə: Elanın qiyməti endirilib (${newP > 0 ? formatAzn(newP) : "yeni qiymət"}). Ətraflı məlumat üçün DM yazın.`;
                const isQueued = Boolean(ev.listing_id && queuedRenderIds[ev.listing_id]);
                const isCopied = copiedId === `pin-${ev.id}`;
                const pubLinks = ev.listing_id
                  ? (publishedLinksByListing[ev.listing_id] ?? [])
                  : [];
                const accountHandle =
                  pubLinks.find((p) => p.account_handle)?.account_handle ?? null;
                const ttLink =
                  pubLinks.find((p) => p.channel === "TIKTOK")?.post_url ?? null;
                const igLink =
                  pubLinks.find((p) => p.channel === "INSTAGRAM_REELS")?.post_url ??
                  null;
                return (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-emerald-400/30 bg-emerald-500/[0.08] p-3 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-emerald-200">
                        🔥 #{ev.listings?.bina_id} ({Number(ev.price_delta_pct).toFixed(1)}%)
                        {accountHandle && (
                          <span className="ml-1.5 rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#D2D7DC]">
                            {accountHandle}
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-white">
                        {oldP > 0 ? formatAzn(oldP) : "—"} →{" "}
                        {newP > 0 ? formatAzn(newP) : "—"}
                      </span>
                    </div>
                    <p className="rounded-lg border border-white/10 bg-[#121519]/60 px-2.5 py-1.5 text-[11px] text-[#D2D7DC] select-all">
                      {pinCommentText}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof navigator !== "undefined" && navigator.clipboard) {
                            void navigator.clipboard.writeText(pinCommentText);
                            setCopiedId(`pin-${ev.id}`);
                            setTimeout(
                              () =>
                                setCopiedId((prev) =>
                                  prev === `pin-${ev.id}` ? null : prev
                                ),
                              2500
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 px-2.5 py-1 text-[11px] font-bold text-[#F3D999] hover:bg-[#E5B968]/25"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        <span>{isCopied ? "Kopyalandı ✓" : "Şərhi Kopyala"}</span>
                      </button>
                      {ttLink && (
                        <a
                          href={ttLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-400/[0.12] px-2 py-1 text-[11px] font-semibold text-[#8CC4FF]"
                        >
                          <span>TT</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                      {igLink && (
                        <a
                          href={igLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-pink-400/35 bg-pink-400/[0.12] px-2 py-1 text-[11px] font-semibold text-pink-200"
                        >
                          <span>IG</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                      {ev.listing_id && (
                        <button
                          type="button"
                          disabled={isQueued || busyId === `render-${ev.listing_id}`}
                          onClick={() =>
                            handleQueueDiscountVideo(
                              ev.listing_id!,
                              ev.listings?.bina_id
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold disabled:opacity-60 ${
                            isSmallDrop
                              ? "border border-emerald-400/35 bg-white/[0.05] text-emerald-300"
                              : "bg-emerald-400 text-[#13171A] hover:brightness-110"
                          }`}
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>
                            {isQueued
                              ? "Növbədə"
                              : busyId === `render-${ev.listing_id}`
                                ? "..."
                                : "Endirim videosu"}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === `dismiss-${ev.id}`}
                        onClick={() => handleDismissListingEvent(ev.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2 py-1 text-[11px] font-semibold text-[#E8ECE5] hover:border-emerald-400/40 hover:text-emerald-200 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        <span>{busyId === `dismiss-${ev.id}` ? "..." : "Etdim ✓"}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <SocialSyncAlertBanner health={initialRoadmap?.social_sync_health} />

      {/* Row 5: Unified 12-Column Broadcast Telemetry Console (İzləyicilər + Bugünkü Videolar + Köhnə Videolar) */}
      <section className="exec-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08] studio-enter stagger-8">
        <div className="lg:col-span-3 min-w-0">
          <FollowersRailCard pulse={liveStatsPulse} />
        </div>
        <div className="lg:col-span-5 min-w-0">
          <TodayVideosRailCard pulse={liveStatsPulse} />
        </div>
        <div className="lg:col-span-4 min-w-0">
          <OlderVideosRailCard pulse={liveStatsPulse} />
        </div>
      </section>

      {visibleTasks.length === 0 && duplicates.length === 0 ? (
        <div className="studio-enter stagger-8 grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-8 min-w-0">
            <CommentTasksPanel roadmap={liveStatsPulse.roadmap} />
          </div>
          <section className="lg:col-span-4 min-w-0 space-y-3">
            <div className="exec-card p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-[15px] font-bold text-white">
                  <TrendingDown className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>Son Qiymət Dəyişiklikləri</span>
                </h2>
                <span className="rounded-md border border-white/10 bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] text-[#AEB6BE] tabular-nums">
                  {initialPriceAlerts.length}
                </span>
              </div>
              {initialPriceAlerts.length === 0 ? (
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.035] px-4 py-3 text-xs text-[#AEB6BE]">
                  Son dövrdə qeydə alınmış qiymət dəyişikliyi yoxdur.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {initialPriceAlerts.map((ev) => {
                    const oldP = Number(
                      ev.old_value_json?.price_azn ??
                        ev.old_value_json?.price_azn_normalized ??
                        ev.old_value_json?.price ??
                        0
                    );
                    const newP = Number(
                      ev.new_value_json?.price_azn ??
                        ev.new_value_json?.price_azn_normalized ??
                        ev.new_value_json?.price ??
                        0
                    );
                    const delta = ev.price_delta_pct;
                    const isDrop = delta !== null && Number(delta) < 0;
                    const isDone = Boolean(dismissedEventIds[ev.id]);
                    return (
                      <div
                        key={ev.id}
                        className={`py-3 first:pt-1 last:pb-1 space-y-1.5 transition-opacity ${
                          isDone ? "opacity-60" : ""
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          {ev.listings ? (
                            <Link
                              href={`/listings/${ev.listings.bina_id}`}
                              className={`text-xs font-semibold text-[#F3D999] hover:underline ${
                                isDone ? "line-through" : ""
                              }`}
                            >
                              Elan #{ev.listings.bina_id}
                            </Link>
                          ) : (
                            <span className="text-xs text-[#AEB6BE]">Elan</span>
                          )}
                          {delta !== null && (
                            <span
                              className={`font-mono text-[11px] font-bold tabular-nums ${
                                isDrop ? "text-emerald-300" : "text-rose-300"
                              }`}
                            >
                              {Number(delta) > 0 ? "+" : ""}
                              {Number(delta).toFixed(1)}%
                            </span>
                          )}
                        </div>
                        {ev.listings?.title && (
                          <p className="text-xs text-[#E8ECE5] line-clamp-1">
                            {ev.listings.title}
                          </p>
                        )}
                        <div className="flex items-center gap-2 text-sm font-semibold tabular-nums">
                          <span className="text-[#8E969E] line-through text-xs">
                            {oldP > 0 ? formatAzn(oldP) : "—"}
                          </span>
                          <span className="text-[#8E969E]">→</span>
                          <span className="text-[#F3F5F7]">
                            {newP > 0 ? formatAzn(newP) : "—"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <>
          <CommentTasksPanel roadmap={liveStatsPulse.roadmap} />

          {/* Main 2-column Layout */}
          <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Columns: Follow-Up Queue & Duplicates (shown only when items exist) */}
        <section className="space-y-4 lg:col-span-2">
          {visibleTasks.length > 0 && (
          <>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-[#F3F5F7]">
              <CalendarClock className="h-5 w-5 text-[#E5B968]" />
              <span>Gecikmiş və Bugünkü Follow-Up-lar</span>
            </h2>
            <span className="text-xs text-[#AEB6BE]">Bakı vaxtı (UTC+4)</span>
          </div>

          <div className="space-y-3">
              {[...overdueTasks, ...upcomingTasks].map((task) => {
                const overdue = isOverdue(task.due_at);
                const priorityMeta = TASK_PRIORITY_META[task.priority];
                const isBusy = busyId === task.id;
                return (
                  <div
                    key={task.id}
                    className={`exec-card p-4 transition ${
                      overdue
                        ? "border-rose-400/40 bg-rose-500/[0.08]"
                        : "hover:border-white/25"
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge
                            label={priorityMeta.label}
                            tone={priorityMeta.tone}
                          />
                          <StatusBadge
                            label={TASK_ENTITY_LABELS[task.entity_type]}
                            tone="neutral"
                          />
                          {overdue && (
                            <StatusBadge label="Gecikmiş" tone="rose" />
                          )}
                          {task.snooze_count > 0 && (
                            <span className="text-[11px] text-[#8E969E]">
                              • {task.snooze_count}x təxirə salınıb
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-semibold text-[#F3F5F7]">
                          {task.title}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#AEB6BE]">
                          <span
                            className={
                              overdue ? "font-medium text-rose-300" : ""
                            }
                          >
                            Vaxt: {formatBakuDateTime(task.due_at)} (
                            {formatRelativeAz(task.due_at)})
                          </span>
                          {task.buyer_leads && (
                            <Link
                              href="/leads"
                              className="text-[#F3D999] hover:underline"
                            >
                              Müştəri: {task.buyer_leads.client_name}
                            </Link>
                          )}
                          {task.listings && (
                            <Link
                              href={`/listings/${task.listings.bina_id}`}
                              className="text-sky-300 hover:underline"
                            >
                              Elan #{task.listings.bina_id} (
                              {formatAzn(task.listings.price_azn_normalized)})
                            </Link>
                          )}
                        </div>
                      </div>

                      {/* 1-Click Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTaskAction(task, "done")}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Tamamlandı</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTaskAction(task, "snooze_3h")}
                          className="inline-flex items-center gap-1 rounded-xl border border-white/[0.12] bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-[#D2D7DC] transition hover:border-amber-400/40 hover:text-amber-200 disabled:opacity-50"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          <span>+3 saat</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTaskAction(task, "tomorrow")}
                          className="inline-flex items-center gap-1 rounded-xl border border-white/[0.12] bg-white/[0.05] px-2.5 py-1.5 text-xs font-medium text-[#D2D7DC] transition hover:border-[#E5B968]/40 hover:text-[#F3D999] disabled:opacity-50"
                        >
                          <span>Sabaha</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
          )}

          {/* Duplicate Review Cards */}
          {duplicates.length > 0 && (
          <div className="pt-4 space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-[#F3F5F7]">
              <CopyCheck className="h-5 w-5 text-amber-400" />
              <span>Şübhəli Təkrar Elan Təsdiqi ({duplicates.length})</span>
            </h2>

            <div className="space-y-3">
                {duplicates.map((pair) => {
                  const isBusy = busyId === pair.candidate.id;
                  const pct =
                    pair.candidate.duplicate_confidence !== null
                      ? Math.round(pair.candidate.duplicate_confidence * 100)
                      : null;

                  return (
                    <div
                      key={pair.candidate.id}
                      className="exec-card border-amber-500/35 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-amber-400" />
                          <span className="text-sm font-semibold text-amber-200">
                            Yeni Elan #{pair.candidate.bina_id}
                          </span>
                          {pct !== null && (
                            <StatusBadge
                              label={`${pct}% uyğunluq`}
                              tone="amber"
                            />
                          )}
                        </div>
                        <Link
                          href={`/listings/${pair.candidate.bina_id}`}
                          className="inline-flex items-center gap-1 text-xs text-[#F3D999] hover:underline"
                        >
                          <span>Detala bax</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 text-xs">
                        <div className="rounded-xl border border-white/10 bg-white/[0.045] p-3 space-y-1">
                          <p className="font-semibold text-[#D2D7DC]">
                            Namizəd (#{pair.candidate.bina_id})
                          </p>
                          <p className="text-white line-clamp-1">
                            {pair.candidate.title || "Başlıq yoxdur"}
                          </p>
                          <p className="text-[#F3D999] font-semibold">
                            {formatAzn(pair.candidate.price_azn_normalized)}
                          </p>
                          <p className="text-[#9CA29C]">
                            {pair.candidate.location || "—"} •{" "}
                            {pair.candidate.rooms ?? "?"} otaq •{" "}
                            {pair.candidate.area ?? "?"} m² • Mərtəbə{" "}
                            {pair.candidate.floor ?? "?"}
                          </p>
                          {pair.candidate.owner_phone_raw && (
                            <p className="font-mono text-[#9CA29C]">
                              Tel: {pair.candidate.owner_phone_raw}
                            </p>
                          )}
                        </div>

                        <div className="rounded-xl border border-white/10 bg-white/[0.045] p-3 space-y-1">
                          <p className="font-semibold text-[#D2D7DC]">
                            Mövcud Orijinal{" "}
                            {pair.original ? `(#${pair.original.bina_id})` : ""}
                          </p>
                          {pair.original ? (
                            <>
                              <Link
                                href={`/listings/${pair.original.bina_id}`}
                                className="text-sky-300 hover:underline line-clamp-1 block"
                              >
                                {pair.original.title || "Başlıq yoxdur"}
                              </Link>
                              <p className="text-[#F3D999] font-semibold">
                                {formatAzn(pair.original.price_azn_normalized)}
                              </p>
                              <p className="text-[#AEB6BE]">
                                {pair.original.location || "—"} •{" "}
                                {pair.original.rooms ?? "?"} otaq •{" "}
                                {pair.original.area ?? "?"} m² • Mərtəbə{" "}
                                {pair.original.floor ?? "?"}
                              </p>
                              {pair.original.owner_phone_raw && (
                                <p className="font-mono text-[#AEB6BE]">
                                  Tel: {pair.original.owner_phone_raw}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-[#8E969E]">
                              Orijinal elan məlumatı tapılmadı.
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleDuplicateDecision(pair, "confirm")
                          }
                          className="exec-btn-danger text-xs py-2"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Təkrardır — Arxivlə</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleDuplicateDecision(pair, "separate")
                          }
                          className="exec-btn-primary text-xs py-2"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Ayrı Mənzildir — Render Et</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
          </div>
          )}
        </section>

        {/* Right Column: Recent Price Drops */}
        <section className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[#F3F5F7]">
            <TrendingDown className="h-5 w-5 text-emerald-400" />
            <span>Son Qiymət Dəyişiklikləri</span>
          </h2>

          {initialPriceAlerts.length === 0 ? (
            <div className="exec-card p-5 text-xs text-[#AEB6BE]">
              Son dövrdə qeydə alınmış qiymət dəyişikliyi yoxdur.
            </div>
          ) : (
            <div className="space-y-3">
              {initialPriceAlerts.map((ev) => {
                const oldP = Number(
                  ev.old_value_json?.price_azn ??
                    ev.old_value_json?.price_azn_normalized ??
                    ev.old_value_json?.price ??
                    0
                );
                const newP = Number(
                  ev.new_value_json?.price_azn ??
                    ev.new_value_json?.price_azn_normalized ??
                    ev.new_value_json?.price ??
                    0
                );
                const delta = ev.price_delta_pct;
                const isDrop = delta !== null && Number(delta) < 0;
                const isDone = Boolean(dismissedEventIds[ev.id]);

                return (
                  <div
                    key={ev.id}
                    className={`exec-card p-4 space-y-2 transition-opacity ${
                      isDone ? "opacity-60" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {ev.listings ? (
                        <Link
                          href={`/listings/${ev.listings.bina_id}`}
                          className={`text-xs font-semibold text-[#F3D999] hover:underline ${
                            isDone ? "line-through" : ""
                          }`}
                        >
                          Elan #{ev.listings.bina_id}
                        </Link>
                      ) : (
                        <span className={`text-xs text-[#AEB6BE] ${isDone ? "line-through" : ""}`}>
                          Elan
                        </span>
                      )}
                      <div className="flex items-center gap-1.5">
                        {isDone && (
                          <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            ✓ Edildi
                          </span>
                        )}
                        {delta !== null && (
                          <StatusBadge
                            label={`${Number(delta) > 0 ? "+" : ""}${Number(delta).toFixed(1)}%`}
                            tone={isDrop ? "emerald" : "rose"}
                          />
                        )}
                      </div>
                    </div>

                    {ev.listings?.title && (
                      <p
                        className={`text-xs text-[#E8ECE5] line-clamp-1 ${
                          isDone ? "line-through text-[#AEB6BE]" : ""
                        }`}
                      >
                        {ev.listings.title}
                      </p>
                    )}

                    <div
                      className={`flex items-center gap-2 text-sm font-semibold ${
                        isDone ? "line-through" : ""
                      }`}
                    >
                      <span className="text-[#8E969E] line-through text-xs">
                        {oldP > 0 ? formatAzn(oldP) : "—"}
                      </span>
                      <span className="text-[#8E969E]">→</span>
                      <span className="text-slate-50">
                        {newP > 0 ? formatAzn(newP) : "—"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <p className="text-[11px] text-[#8E969E]">
                        {formatBakuDateTime(ev.created_at)}
                      </p>
                      {isDrop && ev.listing_id && (
                        <button
                          type="button"
                          disabled={
                            Boolean(queuedRenderIds[ev.listing_id]) ||
                            busyId === `render-${ev.listing_id}`
                          }
                          onClick={() =>
                            handleQueueDiscountVideo(ev.listing_id!, ev.listings?.bina_id)
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>
                            {queuedRenderIds[ev.listing_id]
                              ? "Növbədədir"
                              : "Endirim videosu yarat"}
                          </span>
                        </button>
                      )}
                    </div>

                    {isDrop && newP > 0 && (() => {
                      const matchingLeads = initialOpenLeads
                        .filter((l) => {
                          if (!l.phone_normalized) return false;
                          if (l.budget_max_azn != null && l.budget_max_azn > 0 && newP > l.budget_max_azn * 1.1) {
                            return false;
                          }
                          return true;
                        })
                        .slice(0, 3);
                      if (matchingLeads.length === 0) return null;
                      return (
                        <div className="border-t border-white/10 pt-2 space-y-1.5">
                          <p className="text-[11px] font-semibold text-sky-300">
                            {matchingLeads.length} uyğun müştəri var — 1 kliklə WhatsApp göndər:
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {matchingLeads.map((lead) => {
                              const msg = `Salam ${lead.client_name || ""}! #${ev.listings?.bina_id ?? ""} mənzilinin qiyməti ${oldP > 0 ? `${formatAzn(oldP)}-dən ` : ""}${formatAzn(newP)}-ə endirildi. Baxış üçün uyğundursa xəbər edin.`;
                              const waHref = buildWhatsAppUrl(lead.phone_normalized, msg);
                              if (!waHref) return null;
                              return (
                                <a
                                  key={lead.id}
                                  href={waHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20"
                                >
                                  <span>{lead.client_name || lead.phone_normalized}</span>
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
        </>
      )}

      <SharePackModal
        target={sharePackTarget}
        onClose={() => setSharePackTarget(null)}
      />

      {/* Interactive Entry Toast Notification */}
      <LiveStatsDeltaToast pulse={liveStatsPulse} />
    </div>
  );
}
