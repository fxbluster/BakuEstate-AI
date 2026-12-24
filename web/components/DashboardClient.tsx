"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  CopyCheck,
  ExternalLink,
  RefreshCw,
  TrendingDown,
  Video,
  XCircle,
  Sparkles,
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

export function DashboardClient({
  initialTasks,
  initialPriceAlerts,
  initialRemovedAlerts = EMPTY_REMOVED_ALERTS,
  initialHandledEventIds,
  publishedListingIds = EMPTY_PUBLISHED_IDS,
  publishedLinksByListing = EMPTY_PUBLISHED_LINKS,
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
            setLastRenderError(
              pollJson.scrape_error || "Bina.az taraması xəta ilə bitdi."
            );
            break;
          }
          if (pollJson.all_done) {
            if (pollJson.failed_renders && pollJson.failed_renders.length > 0) {
              const firstFail = pollJson.failed_renders[0];
              setLastRenderError(
                `#${firstFail.bina_id || "?"} render xətası: ${firstFail.error || "Naməlum xəta"}`
              );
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
      setFeedback({
        type: "ok",
        text: "Çatışmayan videoların yoxlanışı və hazırlığı tamamlandı — aşağıda AI raporuna baxa bilərsən.",
      });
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
        perAccountSpacing: (initialRoadmap?.daily_listing_cap ?? 3) >= 6,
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
        const allDone = renderReadiness.missingHandles.length === 0 && !lastRenderError;
        setRenderReportAi({
          loading: false,
          headline: allDone
            ? `Bütün hesablar üçün videolar tamdır (${renderReadiness.readyCount}/${renderReadiness.totalAccounts}).`
            : `${renderReadiness.readyCount}/${renderReadiness.totalAccounts} hesab hazırdır — ${renderReadiness.missingHandles.join(", ")} əksikdir.`,
          detail: lastRenderError
            ? `Son yoxlamada problem çıxdı: ${lastRenderError}`
            : allDone
              ? "Əlavə video düzəltməyə ehtiyac yoxdur."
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

  return (
    <div className="2xl:grid 2xl:grid-cols-[216px_minmax(0,1fr)_224px] 2xl:gap-6 items-start">
      {/* Left Gutter: Followers */}
      <aside className="hidden 2xl:block">
        <FollowersRailCard pulse={liveStatsPulse} />
      </aside>

      {/* Center: Main Dashboard Content */}
      <div className="min-w-0 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-gold-400">
            Gündəlik Əməliyyat Mərkəzi
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">
            İcmal &amp; Bugünkü Follow-Up-lar
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/leads?new=1" className="exec-btn-primary">
            <Sparkles className="h-4 w-4" />
            <span>Yeni Müştəri</span>
          </Link>
          <Link href="/listings" className="exec-btn-secondary">
            <span>Bütün Elanlar</span>
          </Link>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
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

      {/* Worker Status + KPI Grid */}
      <WorkerStatusBadge
        initialWorkers={initialWorkers}
        controls={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={autoBusy}
              onClick={handleToggleAutoRender}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                autoRenderEnabled
                  ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                  : "border-slate-700 bg-obsidian-850 text-slate-300 hover:bg-obsidian-800"
              }`}
              title="Hər səhər 09:00–10:00 (Bakı) avtomatik 3 yeni video hazırla"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  autoRenderEnabled ? "bg-emerald-400" : "bg-slate-500"
                }`}
              />
              <span>
                {autoBusy
                  ? "Saxlanılır..."
                  : autoRenderEnabled
                    ? "Avtomatik (09–10): AÇIQ"
                    : "Avtomatik (09–10): BAĞLI"}
              </span>
            </button>

            <button
              type="button"
              disabled={infoJobBusy || infoJob?.status === "PENDING" || infoJob?.status === "CLAIMED" || infoJob?.status === "RUNNING"}
              onClick={() => void handleTriggerInfoVideos()}
              title={
                initialRoadmap?.is_info_day_today
                  ? "Bu günün 3 məlumat videosunu hazırla"
                  : "Növbəti Məlumat günü üçün 3 videonu əvvəlcədən hazırla"
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {infoJobBusy
                  ? "Göndərilir..."
                  : infoJob?.status === "PENDING"
                    ? `AntiGravity gözlənilir${infoJob.stage ? ` (${infoJob.stage})` : ""}`
                    : infoJob?.status === "CLAIMED" || infoJob?.status === "RUNNING"
                      ? `Hazırlanır${infoJob.stage ? ` · ${infoJob.stage}` : "..."}`
                      : infoJob?.status === "COMPLETED"
                        ? "Məlumat: 3/3 Hazır ✓"
                        : infoJob?.status === "FAILED"
                          ? `Məlumat: Xəta${infoJob.error_code ? ` (${infoJob.error_code})` : ""} — Yenidən`
                          : "Məlumat Videosu Hazırla"}
              </span>
            </button>
            {(infoJob?.stage || infoJob?.error_code) && (
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold ${
                  infoJob?.error_code
                    ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                    : "border-sky-500/30 bg-sky-500/10 text-sky-200"
                }`}
                title={infoJob?.error_text ?? undefined}
              >
                {infoJob?.stage && <span>Stage: {infoJob.stage}</span>}
                {infoJob?.error_code && <span>{infoJob.error_code}</span>}
              </span>
            )}

            <button
              type="button"
              disabled={now3Busy}
              onClick={handleTriggerNow3Videos}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 px-3 py-1.5 text-xs font-bold text-obsidian-950 hover:bg-gold-400 transition disabled:opacity-60"
              title="Yalnız hazır videosu olmayan hesablar üçün (hər hesabda max 1 hazır video) render başladır"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{now3Busy ? "Hazırlanır..." : "Çatışmayanı Düzəlt (1/hesab)"}</span>
            </button>
          </div>
        }
      />

      {/* AI Video Hazırlıq Raporu */}
      <div
        className={`w-full text-left exec-card p-4 transition-colors duration-200 motion-reduce:transition-none ${
          renderReportAi.tone === "urgent"
            ? "border-rose-500/40 bg-gradient-to-r from-obsidian-900 via-obsidian-900 to-rose-500/10"
            : renderReportAi.tone === "attention"
              ? "border-amber-500/40 bg-gradient-to-r from-obsidian-900 via-obsidian-900 to-amber-500/10"
              : "border-emerald-500/35 bg-gradient-to-r from-obsidian-900 via-obsidian-900 to-emerald-500/10"
        }`}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Bot className="h-4 w-4 text-gold-300" />
              <span className="text-xs font-bold text-slate-100">
                AI Video Hazırlıq Raporu
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  renderReadiness.missingHandles.length === 0
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-amber-500/20 text-amber-300"
                }`}
              >
                {renderReadiness.readyCount}/{renderReadiness.totalAccounts} Tam
              </span>
              {(now3Busy || liveFlowActive || renderReportAi.loading) && (
                <span className="text-[11px] text-sky-300 animate-pulse motion-reduce:animate-none">
                  {now3Busy || liveFlowActive
                    ? "Videolar yoxlanılır və hazırlanır..."
                    : "AI analiz edir..."}
                </span>
              )}
            </div>
            {renderReportAi.loading && !renderReportAi.headline ? (
              <p className="text-xs text-slate-400">
                {kpi.queuedJobs > 0 || liveFlowActive
                  ? "Worker hazırda videonu yığır (hazırlanır)..."
                  : "Hazırlıq vəziyyəti yoxlanılır..."}
              </p>
            ) : (
              <>
                <p className="text-sm font-medium text-slate-100">
                  {renderReportAi.headline}
                </p>
                <p className="text-[13px] text-slate-300">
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
                (s) => (s.ready_drafts_count ?? 0) > 0 || Boolean(s.suggested_draft?.bina_id)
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
                <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className={`rounded-full border px-2 py-0.5 font-semibold ${
                      readyCount >= totalCount
                        ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                        : "border-sky-400/35 bg-sky-500/15 text-sky-200"
                    }`}
                  >
                    {whenLabel} Məlumat günü ({nextDate.slice(5)}) • {readyCount}/{totalCount}{" "}
                    {readyCount >= totalCount ? "hazırdır ✓" : "hazır deyil"}
                  </span>
                </div>
              );
            })()}
          </div>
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
            className="inline-flex items-center gap-1.5 self-start sm:self-center shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gold-300 hover:bg-gold-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 transition-colors duration-150 motion-reduce:transition-none"
          >
            <span>Qərargahda Danış</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {(liveFlowActive || now3Busy) && liveFlow && (
          <LiveRenderPipeline flow={liveFlow} />
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="exec-card p-4">
          <p className="text-xs text-slate-400">Açıq / Gecikmiş Tapşırıq</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-50">
              {visibleTasks.length}
            </span>
            {overdueTasks.length > 0 && (
              <span className="text-xs font-medium text-rose-400">
                ({overdueTasks.length} gecikmiş)
              </span>
            )}
          </div>
        </div>
        <div className="exec-card p-4">
          <p className="text-xs text-slate-400">Şübhəli Təkrar Gözləyən</p>
          <p className="mt-2 text-2xl font-bold text-amber-300">
            {duplicates.length}
          </p>
        </div>
        <div className="exec-card p-4">
          <p className="text-xs text-slate-400">Aktiv Elanlar (bina.az)</p>
          <p className="mt-2 text-2xl font-bold text-emerald-300">
            {kpi.activeListings}
          </p>
        </div>
        <div className="exec-card p-4">
          <p className="text-xs text-slate-400">Açıq Müştəri / Növbə</p>
          <p className="mt-2 text-2xl font-bold text-gold-300">
            {kpi.openLeads}{" "}
            <span className="text-sm font-normal text-slate-400">
              / {kpi.queuedJobs} iş
            </span>
          </p>
        </div>
      </div>

      <SocialSyncAlertBanner health={initialRoadmap?.social_sync_health} />

      {/* AI Gündəlik Baxış — 3 Geniş Kart (Bu gün: Tapşırıqlar, Videolar, Hesablar) */}
      <AiBriefCards
        scope="daily"
        sectionTitle="AI Gündəlik Baxış"
        requestPayload={dailyBriefPayload}
        snapshotKey={snapshotFingerprint}
        fallback={dailyFallback}
      />

      {/* Bugünkü Tapşırıq Kokpiti */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 exec-card border-gold-500/30 bg-gradient-to-br from-obsidian-900 via-obsidian-900 to-gold-500/10 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Video className="h-4 w-4 text-gold-300" />
              <h2 className="text-sm font-bold text-slate-100">
                Tapşırıq Kokpiti — Bugünkü Paylaşımlar
              </h2>
              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                min. +{MIN_SCHEDULE_LEAD_MINUTES} dəq (IG limiti 20 dəq) • 2 saat fasilə
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/analytics?tab=roadmap"
                className="inline-flex items-center gap-1 text-xs font-semibold text-gold-300 hover:text-gold-200"
              >
                <span>Yol Xəritəsi</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {todaySlots.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
              {initialRoadmap
                ? "Bu günün planlaşdırılmış video paylaşımları tamamlanıb."
                : "Yol Xəritəsi məlumatı mövcud deyil."}
            </div>
          ) : (
            <div className="space-y-2">
              {todaySlots.map((slot, idx) => {
                const draft = slot.suggested_draft;
                const slotKey = slot.slot_key || slot.niche;
                const tt = slot.platform_times?.TIKTOK || slot.time_baku;
                const ig = slot.platform_times?.INSTAGRAM_REELS || slot.time_baku;
                const isTicked =
                  dailyTicks.includes(slotKey) ||
                  (!slot.slot_key && dailyTicks.includes(slot.niche)) ||
                  slot.platforms_remaining.length === 0;
                const isScheduled =
                  !isTicked &&
                  (scheduledTicks.includes(slotKey) ||
                    (!slot.slot_key && scheduledTicks.includes(slot.niche)));
                const plan = schedulePlan[slotKey] ?? schedulePlan[slot.niche];
                const isPickerOpen = schedulePickerNiche === slotKey;
                const isCurrent =
                  !isTicked &&
                  !isScheduled &&
                  (initialRoadmap?.today_next_slot?.slot_key || initialRoadmap?.today_next_slot?.niche) === slotKey &&
                  initialRoadmap?.today_next_slot?.date_baku === slot.date_baku;
                return (
                  <div
                    key={`${slot.date_baku}-${slot.niche}-${idx}`}
                    className={`flex flex-col gap-2.5 rounded-xl border px-3.5 py-2.5 transition ${
                      isTicked
                        ? "border-emerald-500/35 bg-emerald-500/5"
                        : isCurrent
                          ? "border-gold-400/60 bg-obsidian-950/90"
                          : "border-slate-800 bg-obsidian-950/80"
                    }`}
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-gold-300">
                          {slot.account_handle}
                        </span>
                        <span className="text-slate-200 font-medium">
                          {slot.window_label || `${slot.time_baku} Bakı`}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          TT {tt} / IG {ig}
                        </span>
                        {isTicked ? (
                          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                            Paylaşıldı ✓
                          </span>
                        ) : isScheduled ? (
                          <span className="rounded-full border border-sky-500/35 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                            Planlaşdırıldı: {plan?.scheduled_time ?? slot.time_baku} ⏰
                          </span>
                        ) : plan ? (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              plan.overflows_day
                                ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                                : "border-gold-500/40 bg-gold-500/15 text-gold-200"
                            }`}
                          >
                            {plan.overflows_day
                              ? "Sabaha saxla"
                              : `Bu saata planlaşdır: ${plan.recommended_time}`}
                          </span>
                        ) : null}
                        {!isTicked && !isScheduled && slot.platforms_completed.length > 0 && slot.platforms_remaining.length > 0 && (
                          <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                            1/2 Paylaşılıb ({slot.platforms_remaining[0] === "TIKTOK" ? "TT qalır" : "IG qalır"})
                          </span>
                        )}
                        {slot.is_info_day && (
                          <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                            Məlumat Günü
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {slot.is_info_day
                          ? `Mövzu: ${draft?.title || slot.info_topic || "Məlumat videosu"}`
                          : draft
                            ? `#${draft.bina_id} • ${draft.title}${draft.price_azn ? ` (${draft.price_azn.toLocaleString()} AZN)` : ""}`
                            : retryReports[slot.niche]?.message ||
                              "Filtrlərə uyğun yeni elan tapılmadı — dərin axtarış üçün «Yenidən yoxla» bas."}
                      </div>
                      {!slot.is_info_day && !draft && retryReports[slot.niche] && (
                        <div
                          className={`text-[10px] font-medium ${
                            retryReports[slot.niche].status === "found"
                              ? "text-emerald-300"
                              : retryReports[slot.niche].status === "error"
                                ? "text-rose-300"
                                : retryReports[slot.niche].status === "searching"
                                  ? "text-sky-300"
                                  : "text-amber-300"
                          }`}
                        >
                          {retryReports[slot.niche].status === "searching"
                            ? "⏳ Axtarış gedir..."
                            : retryReports[slot.niche].status === "found"
                              ? "✓ Hazırlandı"
                              : retryReports[slot.niche].status === "empty"
                                ? "Nəticə: uyğun elan çıxmadı"
                                : "Xəta baş verdi"}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                            title="Məlumat videosu mətnini hazırla və TikTok + Instagram aç"
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/25"
                          >
                            <span>TT + IG Aç</span>
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )
                      ) : draft ? (
                        <>
                          <Link
                            href={`/listings/${draft.bina_id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                          >
                            <span>Videoya Bax</span>
                            <ArrowRight className="h-3.5 w-3.5" />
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
                              title="Video, qapaq və mətni hazırla — sonra TikTok + Instagram aç"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-obsidian-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-gold-400/50 hover:text-gold-200"
                            >
                              <span>TT + IG Aç</span>
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={retryingNiche !== null}
                            onClick={() => void handleRetryMissingNiche(slot.niche)}
                            title="bina.az-da daha dərin səhifələri (6 səh / 80 elan) yoxla"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                retryingNiche === slot.niche ? "animate-spin" : ""
                              }`}
                            />
                            <span>
                              {retryingNiche === slot.niche ? "Yoxlanılır..." : "Yenidən yoxla"}
                            </span>
                          </button>
                          <Link
                            href={`/listings?niche=${slot.niche}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-gold-500 px-2.5 py-1.5 text-xs font-bold text-obsidian-950 hover:bg-gold-400"
                          >
                            <span>Elan Seç</span>
                            <ArrowRight className="h-3.5 w-3.5" />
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
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            isScheduled
                              ? "border-sky-500/50 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30"
                              : "border-slate-700 bg-obsidian-900 text-slate-300 hover:border-sky-500/40 hover:text-sky-200"
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5" />
                          <span>
                            {isScheduled
                              ? `${plan?.scheduled_time ?? ""} • Dəyiş`
                              : "Planlaşdırdım"}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={tickBusyNiche === slotKey}
                        onClick={() => handleToggleSlotTick(slot.date_baku, slot.niche, slot.slot_key)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                          isTicked
                            ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                            : "border-slate-700 bg-obsidian-900 text-slate-200 hover:border-emerald-500/40 hover:text-emerald-200"
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{isTicked ? "Paylaşıldı" : "Paylaşdım"}</span>
                      </button>
                    </div>
                    </div>

                    {isPickerOpen && !isTicked && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs">
                        <span className="text-sky-200 font-medium">
                          Planlaşdırılan saat (Bakı):
                        </span>
                        <input
                          type="time"
                          value={scheduleTimeDraft}
                          onChange={(e) => setScheduleTimeDraft(e.target.value)}
                          className="rounded-md border border-sky-500/40 bg-obsidian-950 px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-gold-400"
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
                          className="rounded-md bg-sky-500 px-2.5 py-1 font-bold text-obsidian-950 hover:bg-sky-400 disabled:opacity-50"
                        >
                          Təsdiqlə
                        </button>
                        {isScheduled && (
                          <button
                            type="button"
                            disabled={tickBusyNiche === slotKey}
                            onClick={() =>
                              handleToggleScheduledTick(slot.date_baku, slot.niche, null, slot.slot_key)
                            }
                            className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 font-semibold text-rose-200 hover:bg-rose-500/25"
                          >
                            Sil
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSchedulePickerNiche(null)}
                          className="ml-auto text-slate-400 hover:text-slate-200"
                        >
                          Bağla
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 exec-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-100">
                Paylaşılmış Elanlarda Dəyişikliklər
              </h2>
              {livenessMeta.checkedToday ? (
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  ✓ Bu gün yoxlanılıb{livenessMeta.timeBaku ? ` (${livenessMeta.timeBaku})` : ""}
                </span>
              ) : (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  Bu gün yoxlanılmayıb
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={livenessBusy}
              onClick={handleRunLivenessCheck}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:opacity-60 ${
                livenessMeta.checkedToday
                  ? "border border-slate-700 bg-obsidian-900 text-slate-200 hover:border-slate-500"
                  : "bg-gold-500 text-obsidian-950 hover:bg-gold-400"
              }`}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${livenessBusy ? "animate-spin" : ""}`}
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
            className={`w-full text-left rounded-xl border p-4 transition hover:brightness-110 cursor-pointer space-y-1.5 ${
              livenessAi.tone === "urgent"
                ? "border-rose-500/40 bg-rose-500/10"
                : livenessAi.tone === "attention"
                  ? "border-amber-500/40 bg-amber-500/10"
                  : "border-emerald-500/30 bg-obsidian-950/70"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Bot className="h-3.5 w-3.5 text-gold-300" />
                <span>AI Menecer Rəyi</span>
              </span>
              {livenessAi.loading && (
                <span className="text-[11px] text-sky-300 animate-pulse">
                  Analiz edilir...
                </span>
              )}
            </div>
            {livenessAi.loading && !livenessAi.headline ? (
              <p className="text-xs text-slate-400">Vəziyyət yoxlanılır...</p>
            ) : (
              <>
                <p className="text-sm font-medium text-slate-100">
                  {livenessAi.headline}
                </p>
                <p className="text-[13px] leading-relaxed text-slate-300">
                  {livenessAi.detail}
                </p>
              </>
            )}
            <div className="pt-1 flex justify-end">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gold-300">
                <span>Qərargahda Danış</span>
                <ArrowRight className="h-3 w-3" />
              </span>
            </div>
          </button>

          {(publishedRemovedAlerts.length > 0 || publishedPriceDrops.length > 0) && (
            <div className="space-y-2.5">
              {publishedRemovedAlerts.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-rose-200">
                      ❌ #{ev.listings?.bina_id} satılıb / silinib
                    </span>
                    <span className="text-[10px] text-rose-300">Videonu silmə!</span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Baxışları qorumaq üçün kommenti kopyalayıb videonun altına pinlə:
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopySoldComment(ev.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-obsidian-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-obsidian-900"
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
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-obsidian-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-50"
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
                const pubLinks = ev.listing_id ? (publishedLinksByListing[ev.listing_id] ?? []) : [];
                const accountHandle = pubLinks.find((p) => p.account_handle)?.account_handle ?? null;
                const ttLink = pubLinks.find((p) => p.channel === "TIKTOK")?.post_url ?? null;
                const igLink = pubLinks.find((p) => p.channel === "INSTAGRAM_REELS")?.post_url ?? null;
                return (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-emerald-200">
                        🔥 #{ev.listings?.bina_id} qiyməti düşdü ({Number(ev.price_delta_pct).toFixed(1)}%)
                        {accountHandle && (
                          <span className="ml-1.5 rounded bg-obsidian-950/80 px-1.5 py-0.5 text-[10px] font-mono text-slate-300 border border-slate-700">
                            {accountHandle}
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-slate-200">
                        {oldP > 0 ? formatAzn(oldP) : "—"} → {newP > 0 ? formatAzn(newP) : "—"}
                      </span>
                    </div>
                    <p className="rounded-lg border border-slate-800 bg-obsidian-950/70 px-2.5 py-1.5 text-[11px] text-slate-300 select-all">
                      {pinCommentText}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof navigator !== "undefined" && navigator.clipboard) {
                            void navigator.clipboard.writeText(pinCommentText);
                            setCopiedId(`pin-${ev.id}`);
                            setTimeout(() => setCopiedId((prev) => (prev === `pin-${ev.id}` ? null : prev)), 2500);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gold-500/40 bg-gold-500/15 px-3 py-1.5 text-[11px] font-bold text-gold-200 hover:bg-gold-500/25"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        <span>{isCopied ? "Şərh Kopyalandı ✓" : "Pinlənəcək Şərhi Kopyala"}</span>
                      </button>
                      {ttLink && (
                        <a
                          href={ttLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25"
                        >
                          <span>TikTok Aç</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {igLink && (
                        <a
                          href={igLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-pink-500/40 bg-pink-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-pink-200 hover:bg-pink-500/25"
                        >
                          <span>IG Aç</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {ev.listing_id && (
                        <button
                          type="button"
                          disabled={isQueued || busyId === `render-${ev.listing_id}`}
                          onClick={() =>
                            handleQueueDiscountVideo(ev.listing_id!, ev.listings?.bina_id)
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold disabled:opacity-60 ${
                            isSmallDrop
                              ? "border border-emerald-500/35 bg-obsidian-900/70 text-emerald-300 hover:bg-emerald-500/15"
                              : "bg-emerald-500 text-obsidian-950 hover:bg-emerald-400"
                          }`}
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>
                            {isQueued
                              ? "Növbəyə Göndərildi"
                              : busyId === `render-${ev.listing_id}`
                                ? "Göndərilir..."
                                : "Endirim videosu yarat"}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === `dismiss-${ev.id}`}
                        onClick={() => handleDismissListingEvent(ev.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-obsidian-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-50"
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
        </div>
      </section>

      <div className="2xl:hidden">
        <LiveStatsPulseWidget initialRoadmap={initialRoadmap} />
      </div>

      <CommentTasksPanel roadmap={liveStatsPulse.roadmap} />

      {/* Main 2-column Layout */}
      <div
        className={`grid gap-6 ${
          visibleTasks.length > 0 || duplicates.length > 0
            ? "lg:grid-cols-3"
            : "grid-cols-1"
        }`}
      >
        {/* Left 2 Columns: Follow-Up Queue & Duplicates (shown only when items exist) */}
        {(visibleTasks.length > 0 || duplicates.length > 0) && (
        <section className="space-y-4 lg:col-span-2">
          {visibleTasks.length > 0 && (
          <>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
              <CalendarClock className="h-5 w-5 text-gold-400" />
              <span>Gecikmiş və Bugünkü Follow-Up-lar</span>
            </h2>
            <span className="text-xs text-slate-400">Bakı vaxtı (UTC+4)</span>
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
                        ? "border-rose-500/40 bg-rose-950/15"
                        : "hover:border-slate-700"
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
                            <span className="text-[11px] text-slate-500">
                              • {task.snooze_count}x təxirə salınıb
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-semibold text-slate-100">
                          {task.title}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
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
                              className="text-gold-300 hover:underline"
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
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-obsidian-850 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-amber-500/40 hover:text-amber-200 disabled:opacity-50"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          <span>+3 saat</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTaskAction(task, "tomorrow")}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-obsidian-850 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-gold-500/40 hover:text-gold-300 disabled:opacity-50"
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
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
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
                          className="inline-flex items-center gap-1 text-xs text-gold-300 hover:underline"
                        >
                          <span>Detala bax</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 text-xs">
                        <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3 space-y-1">
                          <p className="font-semibold text-slate-300">
                            Namizəd (#{pair.candidate.bina_id})
                          </p>
                          <p className="text-slate-100 line-clamp-1">
                            {pair.candidate.title || "Başlıq yoxdur"}
                          </p>
                          <p className="text-gold-300 font-semibold">
                            {formatAzn(pair.candidate.price_azn_normalized)}
                          </p>
                          <p className="text-slate-400">
                            {pair.candidate.location || "—"} •{" "}
                            {pair.candidate.rooms ?? "?"} otaq •{" "}
                            {pair.candidate.area ?? "?"} m² • Mərtəbə{" "}
                            {pair.candidate.floor ?? "?"}
                          </p>
                          {pair.candidate.owner_phone_raw && (
                            <p className="font-mono text-slate-400">
                              Tel: {pair.candidate.owner_phone_raw}
                            </p>
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3 space-y-1">
                          <p className="font-semibold text-slate-300">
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
                              <p className="text-gold-300 font-semibold">
                                {formatAzn(pair.original.price_azn_normalized)}
                              </p>
                              <p className="text-slate-400">
                                {pair.original.location || "—"} •{" "}
                                {pair.original.rooms ?? "?"} otaq •{" "}
                                {pair.original.area ?? "?"} m² • Mərtəbə{" "}
                                {pair.original.floor ?? "?"}
                              </p>
                              {pair.original.owner_phone_raw && (
                                <p className="font-mono text-slate-400">
                                  Tel: {pair.original.owner_phone_raw}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-slate-500">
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
        )}

        {/* Right Column: Recent Price Drops */}
        <section className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <TrendingDown className="h-5 w-5 text-emerald-400" />
            <span>Son Qiymət Dəyişiklikləri</span>
          </h2>

          {initialPriceAlerts.length === 0 ? (
            <div className="exec-card p-5 text-xs text-slate-400">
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
                          className={`text-xs font-semibold text-gold-300 hover:underline ${
                            isDone ? "line-through" : ""
                          }`}
                        >
                          Elan #{ev.listings.bina_id}
                        </Link>
                      ) : (
                        <span className={`text-xs text-slate-400 ${isDone ? "line-through" : ""}`}>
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
                        className={`text-xs text-slate-200 line-clamp-1 ${
                          isDone ? "line-through text-slate-400" : ""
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
                      <span className="text-slate-500 line-through text-xs">
                        {oldP > 0 ? formatAzn(oldP) : "—"}
                      </span>
                      <span className="text-slate-500">→</span>
                      <span className="text-slate-50">
                        {newP > 0 ? formatAzn(newP) : "—"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <p className="text-[11px] text-slate-500">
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
                        <div className="border-t border-slate-800/70 pt-2 space-y-1.5">
                          <p className="text-[11px] font-semibold text-sky-300">
                            {matchingLeads.length} uyğun müştəri var — 1 kliklə WhatsApp at:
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

      <SharePackModal
        target={sharePackTarget}
        onClose={() => setSharePackTarget(null)}
      />
      </div>

      {/* Right Gutter: Today's & Older Videos (separate cards) */}
      <aside className="hidden 2xl:block space-y-4">
        <TodayVideosRailCard pulse={liveStatsPulse} />
        <OlderVideosRailCard pulse={liveStatsPulse} />
      </aside>

      {/* Interactive Entry Toast Notification */}
      <LiveStatsDeltaToast pulse={liveStatsPulse} />
    </div>
  );
}
