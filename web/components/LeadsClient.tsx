"use client";

import { useMemo, useRef, useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertOctagon,
  Bot,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Download,
  Link2,
  Loader2,
  MessageCircle,
  Mic,
  Phone,
  Plus,
  Save,
  Search,
  Sparkles,
  Square,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useCopilot } from "@/lib/copilot-context";
import { invokeCopilot, type VoiceDebriefResult } from "@/lib/ai-client";
import {
  buildWhatsAppUrl,
  formatAzn,
  formatBakuDateTime,
  LEAD_RELATION_LABELS,
  LEAD_SOURCE_LABELS,
  LEAD_STAGE_META,
  normalizePhoneInput,
  OWNER_OUTREACH_META,
  SOURCE_AVAILABILITY_META,
} from "@/lib/format";
import type {
  AgencyMember,
  AgencyRole,
  BuyerLeadWithListings,
  LeadListingJoin,
  LeadListingRelation,
  LeadSourceChannel,
  LeadStage,
  Listing,
  PaginatedResult,
} from "@/lib/types";
import { StatusBadge } from "./StatusBadge";

export interface ListingPickerOption {
  id: string;
  bina_id: string | null;
  title: string | null;
  location: string | null;
  price_azn_normalized: number;
  source_availability: string;
  owner_outreach_status: string;
  rooms: number | null;
  area: number | null;
}

export interface AgencyCrmKpis {
  ok?: boolean;
  agency_id?: string;
  role_scope?: string;
  broker_split_pct?: number;
  total_leads: number;
  active_leads?: number;
  won_leads?: number;
  lost_leads?: number;
  overdue_followups?: number;
  open_tasks?: number;
  stage_counts?: Partial<Record<LeadStage, number>>;
  expected_commission_total_azn: number;
  expected_broker_commission_azn: number;
  expected_agency_commission_azn: number;
  actual_commission_total_azn: number;
  actual_broker_commission_azn: number;
  actual_agency_commission_azn: number;
  by_broker?: Array<{
    user_id: string;
    display_name: string;
    commission_split_pct: number;
    lead_count: number;
    won_count: number;
    expected_total_azn: number;
    expected_broker_azn: number;
    expected_agency_azn: number;
    actual_total_azn: number;
    actual_broker_azn: number;
    actual_agency_azn: number;
  }>;
  generated_at?: string;
}

export interface LeadsFilterState {
  search?: string;
  stage?: string;
  agent?: string;
}

export interface LeadListingMatchItem {
  id: string;
  lead_id?: string;
  listing_id: string;
  match_score: number;
  status: "NEW" | "NOTIFIED" | "DISMISSED" | string;
  notified_at?: string | null;
  created_at?: string;
  listings?: Pick<
    Listing,
    | "id"
    | "bina_id"
    | "title"
    | "location"
    | "price_azn_normalized"
    | "rooms"
    | "area"
    | "has_bill_of_sale"
    | "source_availability"
  > | null;
}

type LeadWithAgent = BuyerLeadWithListings & {
  assigned_agent_id?: string | null;
  lead_listing_matches?: LeadListingMatchItem[];
};

interface LeadsClientProps {
  initialLeads: BuyerLeadWithListings[];
  listingOptions: ListingPickerOption[];
  pagination?: PaginatedResult<BuyerLeadWithListings>;
  kpis?: AgencyCrmKpis | null;
  agencyMembers?: AgencyMember[];
  memberRole?: AgencyRole;
  initialFilters?: LeadsFilterState;
  initialOpenNewModal?: boolean;
}

const STAGE_ORDER: LeadStage[] = [
  "NEW_INQUIRY",
  "QUALIFIED",
  "VIEWING_SCHEDULED",
  "VIEWED",
  "NEGOTIATING",
  "DEPOSIT",
  "WON_CLOSED",
  "LOST",
  "COLD",
];

function bakuLocalInputToIso(localValue: string): string | null {
  if (!localValue) return null;
  const parsed = new Date(`${localValue}:00+04:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function defaultFollowupLocalBaku(): string {
  const bakuMs = Date.now() + (4 + 24) * 60 * 60 * 1000;
  return `${new Date(bakuMs).toISOString().slice(0, 10)}T11:00`;
}

function defaultExportRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const from = fromDate.toISOString().slice(0, 10);
  return { from, to };
}

function isListingUnavailable(
  item: NonNullable<LeadListingJoin["listings"]>
): boolean {
  return (
    item.owner_outreach_status === "OWNER_SOLD" ||
    item.source_availability === "REMOVED_ON_BINA" ||
    item.source_availability === "CONFIRMED_SOLD"
  );
}

export function LeadsClient({
  initialLeads,
  listingOptions,
  pagination,
  kpis = null,
  agencyMembers = [],
  memberRole = "BROKER",
  initialFilters,
  initialOpenNewModal = false,
}: LeadsClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { openAgentHub } = useCopilot();

  const [leads, setLeads] = useState<LeadWithAgent[]>(
    initialLeads as LeadWithAgent[]
  );

  useEffect(() => {
    setLeads(initialLeads as LeadWithAgent[]);
  }, [initialLeads]);

  useEffect(() => {
    if (!initialLeads || initialLeads.length === 0) return;
    const missingMatchLeads = (initialLeads as LeadWithAgent[]).filter(
      (l) => !Array.isArray(l.lead_listing_matches)
    );
    if (missingMatchLeads.length === 0) return;

    let cancelled = false;
    async function loadMatchesForPage() {
      try {
        const supabase = createClient();
        const tableApi = supabase.from?.("lead_listing_matches");
        if (!tableApi || typeof tableApi.select !== "function") return;

        const leadIds = missingMatchLeads.map((l) => l.id).slice(0, 24);
        const query = tableApi
          .select(
            "id, lead_id, listing_id, match_score, status, notified_at, created_at, listings(id, bina_id, title, location, price_azn_normalized, rooms, area, has_bill_of_sale, source_availability)"
          )
          .in("lead_id", leadIds)
          .neq("status", "DISMISSED")
          .order("match_score", { ascending: false })
          .limit(120);

        const res = await query;
        if (cancelled || !res?.data || !Array.isArray(res.data)) return;

        const byLead = new Map<string, LeadListingMatchItem[]>();
        for (const row of res.data as LeadListingMatchItem[]) {
          const lid = row.lead_id;
          if (!lid) continue;
          const bucket = byLead.get(lid) ?? [];
          bucket.push(row);
          byLead.set(lid, bucket);
        }

        setLeads((prev) =>
          prev.map((lead) => {
            if (Array.isArray(lead.lead_listing_matches)) return lead;
            return {
              ...lead,
              lead_listing_matches: byLead.get(lead.id) ?? [],
            };
          })
        );
      } catch {
        // Non-fatal: SSR or tests may omit lead_listing_matches table
      }
    }

    loadMatchesForPage();
    return () => {
      cancelled = true;
    };
  }, [initialLeads]);

  useEffect(() => {
    if (typeof window !== "undefined" && leads && leads.length > 0) {
      try {
        localStorage.setItem(
          "bakuestate_cached_leads_v1",
          JSON.stringify(leads.slice(0, 20))
        );
      } catch {
        // Suppress localStorage quota or serialization issues
      }
    }
  }, [leads]);

  const [stageFilter, setStageFilter] = useState<LeadStage | "ALL">(
    (initialFilters?.stage as LeadStage | "ALL") || "ALL"
  );
  const [search, setSearch] = useState(initialFilters?.search ?? "");
  const [agentFilter, setAgentFilter] = useState(
    initialFilters?.agent ?? "ALL"
  );
  const [exportingCsv, setExportingCsv] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [recordingLeadId, setRecordingLeadId] = useState<string | null>(null);
  const [debriefBusyId, setDebriefBusyId] = useState<string | null>(null);
  const [debriefResultByLead, setDebriefResultByLead] = useState<
    Record<string, VoiceDebriefResult>
  >({});
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  async function startVoiceDebrief(leadId: string) {
    if (recordingLeadId || debriefBusyId) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setFeedback({ type: "err", text: "Bu brauzerdə mikrofon dəstəklənmir." });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setRecordingLeadId(null);
        setDebriefBusyId(leadId);
        try {
          const buf = await blob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = "";
          for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          const audioBase64 = btoa(binary);
          const rawMime = (blob.type || "").toLowerCase();
          const normalizedMime: "audio/webm" | "audio/ogg" | "audio/mp4" | "audio/aac" =
            rawMime.includes("ogg")
              ? "audio/ogg"
              : rawMime.includes("mp4")
                ? "audio/mp4"
                : rawMime.includes("aac")
                  ? "audio/aac"
                  : "audio/webm";
          const res = await invokeCopilot<VoiceDebriefResult>({
            action: "voice_debrief",
            lead_id: leadId,
            audio_base64: audioBase64,
            mime_type: normalizedMime,
          });
          if (!res.ok) {
            throw new Error(res.error || "Səs analizi uğursuz oldu.");
          }
          setDebriefResultByLead((prev) => ({ ...prev, [leadId]: res.data }));
        } catch (err) {
          setFeedback({
            type: "err",
            text: err instanceof Error ? err.message : "Səs analizi xətası.",
          });
        } finally {
          setDebriefBusyId(null);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingLeadId(leadId);
      setTimeout(() => {
        if (mediaRecorderRef.current?.state === "recording") {
          mediaRecorderRef.current.stop();
        }
      }, 15_000);
    } catch {
      setFeedback({ type: "err", text: "Mikrofona icazə verilmədi." });
    }
  }

  function stopVoiceDebrief() {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
  }

  async function applyVoiceDebrief(lead: BuyerLeadWithListings) {
    const res = debriefResultByLead[lead.id];
    if (!res) return;
    const supabase = createClient();
    const nextNotes = [
      lead.notes,
      `🎙️ ${res.transcript_az}${res.next_action ? ` | Növbəti: ${res.next_action}` : ""}`,
    ]
      .filter(Boolean)
      .join("\n");
    const { error } = await supabase
      .from("buyer_leads")
      .update({ notes: nextNotes })
      .eq("id", lead.id);
    if (error) {
      setFeedback({ type: "err", text: error.message });
      return;
    }
    setLeads((prev) =>
      prev.map((l) => (l.id === lead.id ? { ...l, notes: nextNotes } : l))
    );
    setDebriefResultByLead((prev) => {
      const next = { ...prev };
      delete next[lead.id];
      return next;
    });
    setFeedback({ type: "ok", text: "Səsli qeyd müştəri kartına əlavə olundu." });
  }

  // Quick-Add Modal State
  const [addOpen, setAddOpen] = useState(Boolean(initialOpenNewModal));

  useEffect(() => {
    if (initialOpenNewModal) {
      setAddOpen(true);
    }
  }, [initialOpenNewModal]);
  const [submitting, setSubmitting] = useState(false);
  const [clientName, setClientName] = useState("");
  const [phoneOrHandle, setPhoneOrHandle] = useState("");
  const [sourceChannel, setSourceChannel] =
    useState<LeadSourceChannel>("IG_DM");
  const [initialStage, setInitialStage] = useState<LeadStage>("NEW_INQUIRY");
  const [linkedListingId, setLinkedListingId] = useState("");
  const [nextFollowupLocal, setNextFollowupLocal] = useState(
    defaultFollowupLocalBaku()
  );
  const [budgetMax, setBudgetMax] = useState("");
  const [expectedComm, setExpectedComm] = useState("");
  const [notes, setNotes] = useState("");

  // Inline Commission / Outcome Editor Modal
  const [editingLead, setEditingLead] = useState<LeadWithAgent | null>(null);
  const [editStage, setEditStage] = useState<LeadStage>("NEW_INQUIRY");
  const [editExpected, setEditExpected] = useState("");
  const [editActual, setEditActual] = useState("");
  const [editLostReason, setEditLostReason] = useState("");
  const [editNotes, setEditNotes] = useState("");

  // Link Alternative Apartment Modal
  const [linkingLeadId, setLinkingLeadId] = useState<string | null>(null);
  const [altListingId, setAltListingId] = useState("");
  const [altRelation, setAltRelation] =
    useState<LeadListingRelation>("PITCHED");

  const isServerPaginated = Boolean(pagination);
  const currentPage = pagination?.page ?? 1;
  const pageSize = pagination?.pageSize ?? 24;
  const totalCount = pagination?.totalCount ?? kpis?.total_leads ?? leads.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const hasNextPage = pagination?.hasNextPage ?? false;

  const assignableBrokers = useMemo(
    () =>
      agencyMembers.filter(
        (m) => m.is_active && (m.role === "BROKER" || m.role === "ADMIN")
      ),
    [agencyMembers]
  );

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

  const stageCounts = useMemo(() => {
    if (kpis?.stage_counts) {
      const map: Record<string, number> = { ALL: kpis.total_leads };
      for (const s of STAGE_ORDER) {
        map[s] = Number(kpis.stage_counts[s] ?? 0);
      }
      return map;
    }
    const map: Record<string, number> = { ALL: leads.length };
    for (const s of STAGE_ORDER) map[s] = 0;
    for (const l of leads) {
      map[l.stage] = (map[l.stage] ?? 0) + 1;
    }
    return map;
  }, [kpis, leads]);

  const commissionTotals = useMemo(() => {
    if (kpis) {
      return {
        totalLeads: kpis.total_leads,
        expected: kpis.expected_commission_total_azn,
        actual: kpis.actual_commission_total_azn,
        actualBroker: kpis.actual_broker_commission_azn,
        actualAgency: kpis.actual_agency_commission_azn,
        expectedBroker: kpis.expected_broker_commission_azn,
        expectedAgency: kpis.expected_agency_commission_azn,
      };
    }

    let expected = 0;
    let actual = 0;
    for (const l of leads) {
      if (l.stage !== "LOST" && l.stage !== "COLD") {
        expected += Number(l.expected_commission_azn ?? 0);
      }
      if (l.stage === "WON_CLOSED") {
        actual += Number(l.actual_commission_azn ?? 0);
      }
    }
    return {
      totalLeads: leads.length,
      expected,
      actual,
      actualBroker: null as number | null,
      actualAgency: null as number | null,
      expectedBroker: null as number | null,
      expectedAgency: null as number | null,
    };
  }, [kpis, leads]);

  const filteredLeads = useMemo(() => {
    if (isServerPaginated) return leads;

    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (stageFilter !== "ALL" && lead.stage !== stageFilter) return false;
      if (agentFilter !== "ALL" && lead.assigned_agent_id !== agentFilter)
        return false;
      if (q) {
        const hay = [
          lead.client_name,
          lead.phone_normalized,
          lead.social_handle,
          lead.notes,
          ...lead.lead_listings.map(
            (ll) => `${ll.listings?.bina_id ?? ""} ${ll.listings?.title ?? ""}`
          ),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [isServerPaginated, leads, stageFilter, agentFilter, search]);

  async function handleExportCommissionsCsv() {
    setExportingCsv(true);
    setFeedback(null);
    try {
      const { from, to } = defaultExportRange();
      const headers: Record<string, string> = {};
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.access_token) {
          headers.Authorization = `Bearer ${session.access_token}`;
        }
      } catch {
        // cookie fallback
      }

      const res = await fetch(
        `/api/export/commissions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        {
          method: "GET",
          headers,
        }
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(
          errData?.error || `CSV ixrac xətası (HTTP ${res.status})`
        );
      }

      const blob = await res.blob();
      if (typeof window !== "undefined" && typeof URL.createObjectURL === "function") {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `bakuestate-commissions-${from}-${to}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }

      setFeedback({
        type: "ok",
        text: `Komissiya hesabatı (${from} – ${to}) CSV formatında yükləndi.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "CSV ixrac xətası",
      });
    } finally {
      setExportingCsv(false);
    }
  }

  async function handleAssignBroker(lead: LeadWithAgent, nextAgentId: string) {
    const supabase = createClient();
    const assignedValue = nextAgentId || null;
    const { error } = await supabase
      .from("buyer_leads")
      .update({ assigned_agent_id: assignedValue })
      .eq("id", lead.id);

    if (error) {
      setFeedback({
        type: "err",
        text: `Broker təhkimi xətası: ${error.message}`,
      });
      return;
    }

    setLeads((prev) =>
      prev.map((l) =>
        l.id === lead.id ? { ...l, assigned_agent_id: assignedValue } : l
      )
    );
    setFeedback({
      type: "ok",
      text: `${lead.client_name} üçün məsul broker yeniləndi.`,
    });
  }

  async function handleQuickAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!clientName.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    const supabase = createClient();

    try {
      const contactTrim = phoneOrHandle.trim();
      const isHandle =
        contactTrim.startsWith("@") || /[a-zA-Z]/.test(contactTrim);
      const phoneNormalized =
        contactTrim && !isHandle ? normalizePhoneInput(contactTrim) : null;
      const socialHandle = contactTrim && isHandle ? contactTrim : null;
      const followupIso = bakuLocalInputToIso(nextFollowupLocal);

      const { data: rpcResult, error: rpcErr } = await supabase.rpc(
        "create_buyer_lead_atomic",
        {
          p_client_name: clientName.trim(),
          p_phone_normalized: phoneNormalized,
          p_social_handle: socialHandle,
          p_source_channel: sourceChannel,
          p_stage: initialStage,
          p_budget_max_azn: budgetMax.trim() ? Number(budgetMax) : null,
          p_expected_commission_azn: expectedComm.trim()
            ? Number(expectedComm)
            : null,
          p_notes: notes.trim() || null,
          p_next_followup_at: followupIso,
          p_listing_id: linkedListingId || null,
          p_relation: "INQUIRED",
          p_task_title: followupIso
            ? `Müştəri follow-up: ${clientName.trim()} (${LEAD_STAGE_META[initialStage].label})`
            : null,
          p_task_priority:
            initialStage === "VIEWING_SCHEDULED" || initialStage === "DEPOSIT"
              ? "HIGH"
              : "NORMAL",
        }
      );

      if (rpcErr) throw rpcErr;

      if (
        rpcResult &&
        typeof rpcResult === "object" &&
        "ok" in rpcResult &&
        (rpcResult as { ok?: boolean }).ok === false
      ) {
        throw new Error(
          (rpcResult as { error?: string }).error || "Müştəri yaradıla bilmədi."
        );
      }

      const createdLead =
        rpcResult && typeof rpcResult === "object" && "lead" in rpcResult
          ? (rpcResult as { lead: BuyerLeadWithListings }).lead
          : (rpcResult as BuyerLeadWithListings | null);

      if (!createdLead || !createdLead.id) {
        throw new Error("Müştəri yaradılarkən cavab alınmadı.");
      }

      let linkedJoin: LeadListingJoin[] = [];
      if (linkedListingId) {
        const opt = listingOptions.find((o) => o.id === linkedListingId);
        if (opt) {
          linkedJoin = [
            {
              lead_id: createdLead.id,
              listing_id: opt.id,
              relation: "INQUIRED",
              notes: null,
              updated_at: new Date().toISOString(),
              listings: {
                id: opt.id,
                bina_id: opt.bina_id || "",
                title: opt.title,
                location: opt.location,
                price_azn_normalized: opt.price_azn_normalized,
                source_availability: opt.source_availability as NonNullable<
                  LeadListingJoin["listings"]
                >["source_availability"],
                owner_outreach_status: opt.owner_outreach_status as NonNullable<
                  LeadListingJoin["listings"]
                >["owner_outreach_status"],
                editorial_status: "PENDING_REVIEW",
                rooms: opt.rooms,
                area: opt.area,
              },
            },
          ];
        }
      }

      const fullLead: LeadWithAgent = {
        ...(createdLead as LeadWithAgent),
        lead_listings: linkedJoin,
      };
      setLeads((prev) => [fullLead, ...prev]);
      setAddOpen(false);
      setClientName("");
      setPhoneOrHandle("");
      setLinkedListingId("");
      setBudgetMax("");
      setExpectedComm("");
      setNotes("");
      setNextFollowupLocal(defaultFollowupLocalBaku());
      setFeedback({
        type: "ok",
        text: `${fullLead.client_name} CRM-ə əlavə edildi və follow-up xatırlatması yaradıldı.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: `Müştəri əlavə xətası: ${err instanceof Error ? err.message : "Naməlum xəta"}`,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickStageChange(
    lead: LeadWithAgent,
    nextStage: LeadStage
  ) {
    const supabase = createClient();
    const { error } = await supabase
      .from("buyer_leads")
      .update({ stage: nextStage })
      .eq("id", lead.id);
    if (error) {
      setFeedback({ type: "err", text: `Mərhələ xətası: ${error.message}` });
      return;
    }
    setLeads((prev) =>
      prev.map((l) => (l.id === lead.id ? { ...l, stage: nextStage } : l))
    );
  }

  function openEditModal(lead: LeadWithAgent) {
    setEditingLead(lead);
    setEditStage(lead.stage);
    setEditExpected(
      lead.expected_commission_azn !== null
        ? String(lead.expected_commission_azn)
        : ""
    );
    setEditActual(
      lead.actual_commission_azn !== null
        ? String(lead.actual_commission_azn)
        : ""
    );
    setEditLostReason(lead.lost_reason ?? "");
    setEditNotes(lead.notes ?? "");
  }

  async function handleSaveEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingLead) return;
    setSubmitting(true);
    const supabase = createClient();

    try {
      const patch = {
        stage: editStage,
        expected_commission_azn: editExpected.trim()
          ? Number(editExpected)
          : null,
        actual_commission_azn: editActual.trim() ? Number(editActual) : null,
        lost_reason: editLostReason.trim() || null,
        notes: editNotes.trim() || null,
      };

      const { error } = await supabase
        .from("buyer_leads")
        .update(patch)
        .eq("id", editingLead.id);
      if (error) throw error;

      setLeads((prev) =>
        prev.map((l) => (l.id === editingLead.id ? { ...l, ...patch } : l))
      );
      setEditingLead(null);
      setFeedback({
        type: "ok",
        text: "Müştəri nəticə və komissiya məlumatı yeniləndi.",
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: `Yeniləmə xətası: ${err instanceof Error ? err.message : "Naməlum xəta"}`,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLinkAlternative(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!linkingLeadId || !altListingId) return;
    setSubmitting(true);
    const supabase = createClient();

    try {
      const { error } = await supabase.from("lead_listings").upsert({
        lead_id: linkingLeadId,
        listing_id: altListingId,
        relation: altRelation,
      });
      if (error) throw error;

      const opt = listingOptions.find((o) => o.id === altListingId);
      if (opt) {
        const newLink: LeadListingJoin = {
          lead_id: linkingLeadId,
          listing_id: opt.id,
          relation: altRelation,
          notes: null,
          updated_at: new Date().toISOString(),
          listings: {
            id: opt.id,
            bina_id: opt.bina_id || "",
            title: opt.title,
            location: opt.location,
            price_azn_normalized: opt.price_azn_normalized,
            source_availability: opt.source_availability as NonNullable<
              LeadListingJoin["listings"]
            >["source_availability"],
            owner_outreach_status: opt.owner_outreach_status as NonNullable<
              LeadListingJoin["listings"]
            >["owner_outreach_status"],
            editorial_status: "PENDING_REVIEW",
            rooms: opt.rooms,
            area: opt.area,
          },
        };
        setLeads((prev) =>
          prev.map((l) => {
            if (l.id !== linkingLeadId) return l;
            const exists = l.lead_listings.some(
              (ll) => ll.listing_id === opt.id
            );
            return {
              ...l,
              lead_listings: exists
                ? l.lead_listings.map((ll) =>
                    ll.listing_id === opt.id ? newLink : ll
                  )
                : [newLink, ...l.lead_listings],
            };
          })
        );
      }

      setLinkingLeadId(null);
      setAltListingId("");
      setFeedback({
        type: "ok",
        text: "Alternativ mənzil müştəri profilinə bağlandı.",
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: `Əlaqələndirmə xətası: ${err instanceof Error ? err.message : "Naməlum xəta"}`,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePitchMatch(
    leadId: string,
    match: LeadListingMatchItem
  ) {
    const supabase = createClient();
    try {
      const { error } = await supabase.from("lead_listings").upsert({
        lead_id: leadId,
        listing_id: match.listing_id,
        relation: "PITCHED",
      });
      if (error) throw error;

      const opt = listingOptions.find((o) => o.id === match.listing_id);
      const listingInfo = match.listings ?? (opt
        ? {
            id: opt.id,
            bina_id: opt.bina_id || "",
            title: opt.title,
            location: opt.location,
            price_azn_normalized: opt.price_azn_normalized,
            source_availability: opt.source_availability as NonNullable<
              LeadListingJoin["listings"]
            >["source_availability"],
            owner_outreach_status: opt.owner_outreach_status as NonNullable<
              LeadListingJoin["listings"]
            >["owner_outreach_status"],
            editorial_status: "PENDING_REVIEW" as const,
            rooms: opt.rooms,
            area: opt.area,
          }
        : undefined);

      setLeads((prev) =>
        prev.map((l) => {
          if (l.id !== leadId) return l;
          const alreadyLinked = l.lead_listings.some(
            (ll) => ll.listing_id === match.listing_id
          );
          const nextLinked: LeadListingJoin[] = alreadyLinked
            ? l.lead_listings
            : [
                {
                  lead_id: leadId,
                  listing_id: match.listing_id,
                  relation: "PITCHED",
                  notes: null,
                  updated_at: new Date().toISOString(),
                  listings: listingInfo
                    ? {
                        id: listingInfo.id,
                        bina_id: listingInfo.bina_id || "",
                        title: listingInfo.title,
                        location: listingInfo.location,
                        price_azn_normalized: listingInfo.price_azn_normalized,
                        source_availability:
                          listingInfo.source_availability || "ACTIVE",
                        owner_outreach_status:
                          "owner_outreach_status" in listingInfo
                            ? listingInfo.owner_outreach_status
                            : "NOT_CONTACTED",
                        editorial_status:
                          "editorial_status" in listingInfo
                            ? listingInfo.editorial_status
                            : "APPROVED",
                        rooms: listingInfo.rooms,
                        area: listingInfo.area,
                      }
                    : null,
                },
                ...l.lead_listings,
              ];
          return { ...l, lead_listings: nextLinked };
        })
      );
      setFeedback({
        type: "ok",
        text: "Uyğun mənzil müştəriyə təklif olunan elanlara əlavə edildi.",
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: `Təklif bağlama xətası: ${err instanceof Error ? err.message : "Naməlum xəta"}`,
      });
    }
  }

  async function handleDismissMatch(leadId: string, matchId: string) {
    const supabase = createClient();
    try {
      const { error } = await supabase
        .from("lead_listing_matches")
        .update({ status: "DISMISSED" })
        .eq("id", matchId);
      if (error) throw error;

      setLeads((prev) =>
        prev.map((l) =>
          l.id !== leadId
            ? l
            : {
                ...l,
                lead_listing_matches: (l.lead_listing_matches ?? []).filter(
                  (m) => m.id !== matchId
                ),
              }
        )
      );
    } catch (err) {
      setFeedback({
        type: "err",
        text: `Uyğunluq gizlədilə bilmədi: ${err instanceof Error ? err.message : "Naməlum xəta"}`,
      });
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="inline-flex items-center rounded-full border border-[#E5B968]/30 bg-[#E5B968]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#F3D999]">
            Satış Qıfı &amp; Komissiya Uçotu
          </span>
          <h1 className="mt-1.5 text-xl font-bold tracking-tight text-white sm:text-[26px]">
            Müştəri CRM &amp; Təqib
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {memberRole !== "SMM" && (
            <button
              type="button"
              disabled={exportingCsv}
              onClick={handleExportCommissionsCsv}
              className="exec-btn-secondary text-xs"
            >
              <Download className="h-3.5 w-3.5 text-[#E5B968]" />
              <span>
                {exportingCsv ? "Yüklənir..." : "Komissiya CSV İxrac"}
              </span>
            </button>
          )}

          {memberRole !== "SMM" && (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="exec-btn-primary"
            >
              <UserPlus className="h-4 w-4" />
              <span>10-San Müştəri Əlavə Et</span>
            </button>
          )}
        </div>
      </div>

      {/* 2-Part Commission Realization & Lead Urgency Ledger */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-stretch">
        <div className="exec-card-gold lg:col-span-8 p-4 flex flex-col justify-between gap-3 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-[11px] font-medium text-[#AEB6BE]">Qazanılmış Komissiya</span>
              <p className="font-mono text-[24px] font-bold leading-tight text-[#34D399]">
                {formatAzn(commissionTotals.actual)}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[11px] font-medium text-[#F3D999]/90">Gözlənilən (Aktiv)</span>
              <p className="font-mono text-[24px] font-bold leading-tight text-[#F3D999]">
                {formatAzn(commissionTotals.expected)}
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full bg-[#34D399] transition-all duration-500"
                style={{
                  width: `${Math.round(
                    (commissionTotals.actual /
                      Math.max(1, commissionTotals.actual + commissionTotals.expected)) *
                      100
                  )}%`,
                }}
              />
              <div
                className="h-full bg-[#E5B968]/75 transition-all duration-500"
                style={{
                  width: `${Math.round(
                    (commissionTotals.expected /
                      Math.max(1, commissionTotals.actual + commissionTotals.expected)) *
                      100
                  )}%`,
                }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA29C]">
              <span>
                {commissionTotals.actualBroker !== null
                  ? `Bağlı — Broker: ${formatAzn(commissionTotals.actualBroker)} · Agentlik: ${formatAzn(commissionTotals.actualAgency)}`
                  : "Bağlanmış sövdələşmələr"}
              </span>
              <span>
                {commissionTotals.expectedBroker !== null
                  ? `Aktiv — Broker: ${formatAzn(commissionTotals.expectedBroker)} · Agentlik: ${formatAzn(commissionTotals.expectedAgency)}`
                  : "Aktiv portfel"}
              </span>
            </div>
          </div>
        </div>

        <div className="exec-card lg:col-span-4 p-4 flex items-center justify-between gap-4 tabular-nums">
          <div>
            <span className="text-[11px] text-[#AEB6BE]">Ümumi Müştəri</span>
            <p className="mt-1 font-mono text-[24px] font-bold leading-none text-white">
              {commissionTotals.totalLeads}
            </p>
            <p className="mt-1 text-[11px] text-[#9CA29C]">
              {kpis ? `${kpis.active_leads ?? 0} aktiv · ${kpis.won_leads ?? 0} bağlı` : "Aktiv CRM bazası"}
            </p>
          </div>
          <div className="h-10 w-px bg-white/[0.10]" aria-hidden="true" />
          <div className="text-right">
            <span className="text-[11px] text-[#AEB6BE]">Gecikmiş Təqib</span>
            <p
              className={`mt-1 font-mono text-[24px] font-bold leading-none ${
                (kpis?.overdue_followups ?? 0) > 0 ? "text-rose-300" : "text-[#F3D999]"
              }`}
            >
              {kpis ? kpis.overdue_followups ?? 0 : 0}
            </p>
            <p className="mt-1 text-[11px] text-[#9CA29C]">
              {kpis ? `${kpis.open_tasks ?? 0} açıq tapşırıq` : "Təqib növbəsi"}
            </p>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm backdrop-blur-xl ${
            feedback.type === "ok"
              ? "border-emerald-400/35 bg-emerald-400/[0.12] text-emerald-200"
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

      {/* Stage Funnel Filter Strip + Search + Broker Filter */}
      <div className="exec-card p-4 space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (isServerPaginated) {
              navigateWithParams({ search: search.trim() || null }, true);
            }
          }}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E969E]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Müştəri adı, telefon, @handle və ya bağlı bina_id axtar..."
              className="exec-input pl-10"
            />
          </div>

          {assignableBrokers.length > 0 && memberRole === "ADMIN" && (
            <select
              aria-label="Broker filtri"
              value={agentFilter}
              onChange={(e) => {
                const nextAgent = e.target.value;
                setAgentFilter(nextAgent);
                if (isServerPaginated) {
                  navigateWithParams({ agent: nextAgent }, true);
                }
              }}
              className="exec-select text-xs min-w-[180px]"
            >
              <option value="ALL">Bütün Brokerlər</option>
              {assignableBrokers.map((b) => (
                <option key={b.user_id} value={b.user_id}>
                  {b.display_name} ({b.commission_split_pct}%)
                </option>
              ))}
            </select>
          )}

          {isServerPaginated && (
            <button type="submit" className="exec-btn-secondary text-xs py-2">
              Axtar
            </button>
          )}
        </form>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setStageFilter("ALL");
              if (isServerPaginated) navigateWithParams({ stage: null }, true);
            }}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              stageFilter === "ALL"
                ? "border-[#E5B968]/50 bg-[#E5B968]/15 text-[#F3D999]"
                : "border-white/[0.10] bg-white/[0.045] text-[#AEB6BE] hover:bg-white/[0.08] hover:text-white"
            }`}
          >
            Hamısı ({stageCounts.ALL ?? 0})
          </button>
          {STAGE_ORDER.map((stage) => (
            <button
              key={stage}
              type="button"
              onClick={() => {
                setStageFilter(stage);
                if (isServerPaginated)
                  navigateWithParams({ stage }, true);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                stageFilter === stage
                  ? "border-[#E5B968]/50 bg-[#E5B968]/15 text-[#F3D999]"
                  : "border-white/[0.10] bg-white/[0.045] text-[#AEB6BE] hover:bg-white/[0.08] hover:text-white"
              }`}
            >
              {LEAD_STAGE_META[stage].label} ({stageCounts[stage] ?? 0})
            </button>
          ))}
        </div>
      </div>

      {/* Leads List */}
      {filteredLeads.length === 0 ? (
        <div className="exec-card flex flex-col items-center justify-center py-14 text-center px-6">
          <Users className="h-10 w-10 text-[#8E969E]" />
          <p className="mt-3 text-sm font-medium text-white">
            Bu filtr üzrə müştəri tapılmadı
          </p>
          <p className="mt-1 text-xs text-[#9CA29C]">
            Yuxarıdakı düymədən 10 saniyəyə yeni müştəri əlavə edə bilərsiniz.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 studio-stagger">
          {filteredLeads.map((lead) => {
            const stageMeta = LEAD_STAGE_META[lead.stage];
            const waUrl = buildWhatsAppUrl(
              lead.phone_normalized,
              `Salam ${lead.client_name}! BakuEstate-AI-dan əlaqə saxlayıram.`
            );
            const soldLinked = lead.lead_listings.filter(
              (ll) => ll.listings && isListingUnavailable(ll.listings)
            );
            const activeMatches = (lead.lead_listing_matches ?? [])
              .filter((m) => m.status !== "DISMISSED")
              .slice()
              .sort((a, b) => b.match_score - a.match_score)
              .slice(0, 3);
            const topMatch = activeMatches[0] ?? null;
            const searchTarget =
              (lead.preferred_districts && lead.preferred_districts.length > 0
                ? lead.preferred_districts.join(", ")
                : null) ||
              lead.lead_listings?.[0]?.listings?.location ||
              lead.lead_listings?.[0]?.listings?.title ||
              "Təyin edilməyib";

            return (
              <div
                key={lead.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-white/[0.14] bg-[#191D22]/60 p-5 backdrop-blur-xl shadow-[0_1px_0_0_rgba(255,255,255,0.16)_inset] transition hover:border-white/25"
              >
                {soldLinked.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-xl border border-rose-400/40 bg-rose-500/[0.12] px-3.5 py-2.5 text-xs text-rose-100">
                    <div className="flex items-start gap-2">
                      <AlertOctagon className="h-4 w-4 shrink-0 mt-0.5 text-rose-300" />
                      <div>
                        <p className="font-bold text-rose-100">
                          DİQQƏT: Bağlı elan satılıb və ya silinib!
                        </p>
                        <p className="mt-0.5 text-rose-200/90">
                          {soldLinked
                            .map((s) =>
                              s.listings?.bina_id
                                ? `#${s.listings.bina_id}`
                                : "OFF-MARKET"
                            )
                            .join(", ")}{" "}
                          aktual deyil.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkingLeadId(lead.id);
                        setAltRelation("PITCHED");
                      }}
                      className="self-start rounded-lg border border-rose-300/35 bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30 transition"
                    >
                      + Alternativ Təklif Bağla
                    </button>
                  </div>
                )}

                {/* Studio CRM Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Users className="h-4 w-4 text-[#F3D999] shrink-0" />
                      <h3 className="text-[15.5px] font-bold text-white truncate">
                        {lead.client_name}
                      </h3>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[12px] text-[#AEB6BE]">
                      <span>{lead.phone_normalized || "Nömrə yoxdur"}</span>
                      {lead.social_handle && (
                        <span className="text-[#8CC4FF]">{lead.social_handle}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {topMatch ? (
                      <span className="rounded-md bg-emerald-400/15 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-300">
                        Top: {topMatch.match_score}%
                      </span>
                    ) : (
                      <StatusBadge
                        label={stageMeta.label}
                        tone={stageMeta.tone}
                      />
                    )}
                    <span className="text-[10.5px] text-[#9CA29C]">
                      {LEAD_SOURCE_LABELS[lead.source_channel]}
                    </span>
                  </div>
                </div>

                {/* Flush 2-Col Search & Budget Summary */}
                <div className="grid grid-cols-2 gap-3 border-y border-white/[0.08] py-2.5 text-[12px]">
                  <div className="min-w-0">
                    <span className="text-[#8E969E]">Axtarış:</span>
                    <div className="mt-0.5 font-semibold text-white truncate">
                      {searchTarget}
                    </div>
                  </div>
                  <div className="min-w-0 text-right">
                    <span className="text-[#8E969E]">Maks. Büdcə:</span>
                    <div className="mt-0.5 font-mono font-bold text-[#F3D999]">
                      {lead.budget_max_azn !== null
                        ? formatAzn(lead.budget_max_azn)
                        : "—"}
                    </div>
                  </div>
                </div>

                {/* Follow-up & 1-Click WhatsApp Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11.5px] text-[#C2C7C1] min-w-0">
                    {lead.next_followup_at ? (
                      <span className="inline-flex items-center gap-1 text-[#F3D999]">
                        <Calendar className="h-3 w-3 text-[#E5B968]" />
                        {formatBakuDateTime(lead.next_followup_at)}
                      </span>
                    ) : (
                      <span className="text-[#8E969E]">Təqib vaxtı yoxdur</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/14 bg-white/[0.06] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-white/[0.12] transition"
                      >
                        <Phone className="h-3.5 w-3.5 text-emerald-300" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const linkedListingId =
                          lead.lead_listings?.[0]?.listings?.bina_id ||
                          lead.lead_listings?.[0]?.listing_id ||
                          undefined;
                        openAgentHub("musteri_psixologiyasi", {
                          leadId: lead.id,
                          listingId: linkedListingId,
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 hover:bg-[#E5B968]/25 px-2.5 py-1.5 text-[11.5px] font-semibold text-[#F3D999] transition"
                      title="Müştəri Psixologiyası ilə Danışıq və Komissiya Qalxanını Aç"
                    >
                      <Bot className="h-3.5 w-3.5 text-[#E5B968]" />
                      <span>Copilot</span>
                    </button>
                  </div>
                </div>

                {/* Compact Controls: Stage Select, Broker, Commission, Voice Debrief */}
                <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-3 text-xs">
                  {assignableBrokers.length > 0 && memberRole === "ADMIN" && (
                    <div className="inline-flex items-center gap-1">
                      <UserCheck className="h-3.5 w-3.5 text-[#E5B968]" />
                      <select
                        aria-label={`Məsul Broker — ${lead.client_name}`}
                        value={lead.assigned_agent_id ?? ""}
                        onChange={(e) =>
                          handleAssignBroker(lead, e.target.value)
                        }
                        className="exec-select py-1 text-[11.5px]"
                      >
                        <option value="">Təhkim edilməyib</option>
                        {assignableBrokers.map((b) => (
                          <option key={b.user_id} value={b.user_id}>
                            {b.display_name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <select
                    aria-label="Mərhələ"
                    value={lead.stage}
                    onChange={(e) =>
                      handleQuickStageChange(
                        lead,
                        e.target.value as LeadStage
                      )
                    }
                    className="exec-select py-1 text-[11.5px]"
                  >
                    {STAGE_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {LEAD_STAGE_META[s].label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => openEditModal(lead)}
                    className="exec-btn-secondary py-1 px-2.5 text-[11.5px]"
                  >
                    <DollarSign className="h-3 w-3 text-[#E5B968]" />
                    <span>Nəticə / Komissiya</span>
                  </button>

                  <button
                    type="button"
                    disabled={debriefBusyId === lead.id}
                    onClick={() =>
                      recordingLeadId === lead.id
                        ? stopVoiceDebrief()
                        : startVoiceDebrief(lead.id)
                    }
                    className={`ml-auto inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                      recordingLeadId === lead.id
                        ? "border-rose-400/50 bg-rose-500/20 text-rose-200 animate-pulse"
                        : "border-[#E5B968]/30 bg-[#E5B968]/[0.12] text-[#F3D999] hover:bg-[#E5B968]/20"
                    }`}
                  >
                    {debriefBusyId === lead.id ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Analiz...</span>
                      </>
                    ) : recordingLeadId === lead.id ? (
                      <>
                        <Square className="h-3 w-3" />
                        <span>Dayandır</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3 w-3" />
                        <span>Səsli Qeyd</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Commission & Notes Summary */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[#9CA29C]">
                  <span>
                    Gözlənilən:{" "}
                    <strong className="font-mono text-[#F3D999]">
                      {formatAzn(lead.expected_commission_azn)}
                    </strong>
                  </span>
                  <span>
                    Faktiki:{" "}
                    <strong className="font-mono text-[#34D399]">
                      {formatAzn(lead.actual_commission_azn)}
                    </strong>
                  </span>
                  {lead.lost_reason && (
                    <span className="text-rose-300">
                      Səbəb: {lead.lost_reason}
                    </span>
                  )}
                </div>

                {debriefResultByLead[lead.id] && (
                  <div className="rounded-xl border border-[#E5B968]/30 bg-[#E5B968]/[0.08] p-3 text-xs space-y-2">
                    <p className="text-white">
                      &ldquo;{debriefResultByLead[lead.id].transcript_az}&rdquo;
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#E8ECE5]">
                      <span>
                        Növbəti addım: {debriefResultByLead[lead.id].next_action}
                        {debriefResultByLead[lead.id].extracted_offer_azn
                          ? ` • Təklif: ${formatAzn(debriefResultByLead[lead.id].extracted_offer_azn)}`
                          : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => applyVoiceDebrief(lead)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#34D399] px-2.5 py-1 text-[11px] font-bold text-[#13171A] hover:brightness-110 transition"
                      >
                        <Check className="h-3 w-3" />
                        <span>Qeydə Yaz</span>
                      </button>
                    </div>
                  </div>
                )}

                {lead.notes && (
                  <p className="text-xs text-[#F2F4F0] bg-[#121519]/55 rounded-xl border border-white/[0.10] px-3 py-2">
                    {lead.notes}
                  </p>
                )}

                {/* Linked Listings */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-[#F2F4F0]">
                      <Building2 className="h-3.5 w-3.5 text-[#E5B968]" />
                      <span>
                        Bağlı Mənzillər ({lead.lead_listings.length})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkingLeadId(lead.id);
                        setAltRelation("PITCHED");
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#F3D999] hover:text-white transition"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>Elan Bağla</span>
                    </button>
                  </div>

                  {lead.lead_listings.length > 0 && (
                    <div className="divide-y divide-white/[0.06]">
                      {lead.lead_listings.map((ll) => {
                        const l = ll.listings;
                        if (!l) return null;
                        const dead = isListingUnavailable(l);
                        const slug = l.bina_id || l.id;
                        return (
                          <Link
                            key={`${ll.lead_id}-${ll.listing_id}`}
                            href={`/listings/${slug}`}
                            className={`flex items-center justify-between gap-2 py-2 px-1.5 rounded-lg text-xs transition ${
                              dead
                                ? "bg-rose-500/[0.10] hover:bg-rose-500/[0.16]"
                                : "hover:bg-white/[0.04]"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-white truncate">
                                {l.bina_id ? `#${l.bina_id}` : "OFF-MARKET"} •{" "}
                                {l.title || l.location || "Elan"}
                              </p>
                              <p className="text-[11px] text-[#9CA29C]">
                                <span className="font-mono text-[#F3D999]">{formatAzn(l.price_azn_normalized)}</span> •{" "}
                                {LEAD_RELATION_LABELS[ll.relation]}
                              </p>
                            </div>
                            <StatusBadge
                              label={
                                l.owner_outreach_status === "OWNER_SOLD"
                                  ? OWNER_OUTREACH_META.OWNER_SOLD.label
                                  : SOURCE_AVAILABILITY_META[
                                      l.source_availability
                                    ].label
                              }
                              tone={dead ? "rose" : "emerald"}
                            />
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Smart Property Recommendations (lead_listing_matches) */}
                {activeMatches.length > 0 && (
                  <div className="space-y-2 border-t border-white/[0.08] pt-3">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[#F3D999]">
                        <Sparkles className="h-3.5 w-3.5 text-[#E5B968]" />
                        <span>
                          Ağıllı Uyğunluq Tövsiyələri ({activeMatches.length})
                        </span>
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {activeMatches.map((match) => {
                        const opt = listingOptions.find(
                          (o) => o.id === match.listing_id
                        );
                        const ml = match.listings ?? opt ?? null;
                        const slug = ml?.bina_id || match.listing_id;
                        const alreadyLinked = lead.lead_listings.some(
                          (ll) => ll.listing_id === match.listing_id
                        );
                        return (
                          <div
                            key={match.id}
                            className="flex flex-col justify-between gap-2 rounded-xl border border-[#E5B968]/30 bg-[#E5B968]/[0.07] px-3 py-2.5 text-xs transition hover:bg-[#E5B968]/[0.11]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <Link
                                href={`/listings/${slug}`}
                                className="min-w-0 font-semibold text-white hover:text-[#F3D999] truncate"
                              >
                                {ml?.bina_id ? `#${ml.bina_id}` : "OFF-MARKET"} •{" "}
                                {ml?.title || ml?.location || "Elan"}
                              </Link>
                              <span className="shrink-0 inline-flex items-center rounded-full border border-emerald-400/35 bg-emerald-400/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#34D399]">
                                {match.match_score}% uyğun
                              </span>
                            </div>
                            {ml && (
                              <p className="text-[11px] text-[#AEB6BE]">
                                <span className="font-mono text-[#F3D999]">{formatAzn(ml.price_azn_normalized)}</span> •{" "}
                                {ml.rooms ?? "?"} otaq • {ml.area ?? "?"} m²
                              </p>
                            )}
                            <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-white/[0.08]">
                              {lead.phone_normalized && ml && (() => {
                                const msg = `Salam ${lead.client_name || ""}! Sizin tələbinizə uyğun ${ml.bina_id ? `#${ml.bina_id} ` : ""}mənzil var: ${ml.title || ml.location || ""} (${ml.rooms ?? "?"} otaq, ${ml.area ?? "?"} m², ${formatAzn(ml.price_azn_normalized)}). Baxış təşkil edək?`;
                                const waHref = buildWhatsAppUrl(lead.phone_normalized, msg);
                                if (!waHref) return null;
                                return (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => {
                                      if (!alreadyLinked) {
                                        void handlePitchMatch(lead.id, match);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-400/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-400/25 transition"
                                  >
                                    <MessageCircle className="h-3 w-3" />
                                    <span>WA Təklif At</span>
                                  </a>
                                );
                              })()}
                              {!alreadyLinked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handlePitchMatch(lead.id, match)
                                  }
                                  className="text-[11px] font-semibold text-[#F3D999] hover:text-white transition"
                                >
                                  + Təklif Et
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  handleDismissMatch(lead.id, match.id)
                                }
                                className="text-[11px] text-[#9CA29C] hover:text-rose-300 transition"
                              >
                                Gizlət
                              </button>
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

      {/* Server-Side Pagination Controls */}
      {isServerPaginated && (
        <div className="exec-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
          <span className="text-[#9CA29C]">
            <strong className="text-white">
              {`Səhifə ${currentPage} / ${totalPages}`}
            </strong>{" "}
            • Cəmi {`${totalCount} müştəri`}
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

      {/* 10-Second Quick-Add Lead Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
          <div className="rounded-2xl border border-white/[0.16] bg-[#0C1014]/95 backdrop-blur-2xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.75)] w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-white/[0.10] pb-3.5">
              <div>
                <span className="inline-flex items-center rounded-full border border-[#E5B968]/30 bg-[#E5B968]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#F3D999]">
                  10 Saniyəlik CRM Girişi
                </span>
                <h2 className="mt-1.5 text-lg font-bold text-white">
                  Sürətli Müştəri Əlavəsi
                </h2>
                <p className="text-xs text-[#9CA29C]">
                  Müştəri, bağlı elan və təqib xatırlatması bir addımda yaradılır.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="rounded-lg border border-white/[0.12] bg-white/[0.06] p-1 text-[#AEB6BE] hover:bg-white/[0.10] hover:text-white transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleQuickAdd} className="space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#AEB6BE]">
                    Müştəri Adı *
                  </label>
                  <input
                    type="text"
                    required
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Elvin Məmmədov"
                    className="exec-input text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#AEB6BE]">
                    Telefon və ya @Handle
                  </label>
                  <input
                    type="text"
                    value={phoneOrHandle}
                    onChange={(e) => setPhoneOrHandle(e.target.value)}
                    placeholder="+994501234567 və ya @elvin_baku"
                    className="exec-input text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#AEB6BE]">
                    Mənbə Kanalı
                  </label>
                  <select
                    value={sourceChannel}
                    onChange={(e) =>
                      setSourceChannel(e.target.value as LeadSourceChannel)
                    }
                    className="exec-select w-full text-xs"
                  >
                    {Object.entries(LEAD_SOURCE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#AEB6BE]">
                    İlkin Mərhələ
                  </label>
                  <select
                    value={initialStage}
                    onChange={(e) =>
                      setInitialStage(e.target.value as LeadStage)
                    }
                    className="exec-select w-full text-xs"
                  >
                    {STAGE_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {LEAD_STAGE_META[s].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#AEB6BE]">
                  Bağlı Elan (Mənzil)
                </label>
                <select
                  value={linkedListingId}
                  onChange={(e) => setLinkedListingId(e.target.value)}
                  className="exec-select w-full text-xs"
                >
                  <option value="">Elan seçin (opsional)</option>
                  {listingOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.bina_id ? `#${opt.bina_id}` : "OFF-MARKET"} —{" "}
                      {formatAzn(opt.price_azn_normalized)} •{" "}
                      {opt.location || opt.title || "Bakı"}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-1">
                  <label className="text-xs font-medium text-[#AEB6BE]">
                    Maks. Büdcə (AZN)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={budgetMax}
                    onChange={(e) => setBudgetMax(e.target.value)}
                    placeholder="180000"
                    className="exec-input text-xs"
                  />
                </div>
                <div className="space-y-1 sm:col-span-1">
                  <label className="text-xs font-medium text-[#AEB6BE]">
                    Gözl. Komissiya
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={expectedComm}
                    onChange={(e) => setExpectedComm(e.target.value)}
                    placeholder="2500"
                    className="exec-input text-xs"
                  />
                </div>
                <div className="space-y-1 sm:col-span-1">
                  <label className="text-xs font-medium text-[#AEB6BE]">
                    Follow-Up Tarixi
                  </label>
                  <input
                    type="datetime-local"
                    value={nextFollowupLocal}
                    onChange={(e) => setNextFollowupLocal(e.target.value)}
                    className="exec-input text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#AEB6BE]">
                  Qısa Qeyd
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Sabah 14:00 baxış istəyir, kupçalı olmalıdır..."
                  className="exec-input text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="exec-btn-secondary text-xs"
                >
                  Ləğv et
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="exec-btn-primary text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{submitting ? "Saxlanır..." : "Müştərini Yarat"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Commission & Outcome Edit Modal */}
      {editingLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="rounded-2xl border border-white/[0.16] bg-[#16191D]/[0.92] backdrop-blur-2xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.65)] w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                Nəticə &amp; Komissiya — {editingLead.client_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="rounded-lg border border-white/[0.12] bg-white/[0.06] p-1 text-[#AEB6BE] hover:bg-white/[0.10] hover:text-white transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs text-[#AEB6BE]">Mərhələ</label>
                <select
                  value={editStage}
                  onChange={(e) => setEditStage(e.target.value as LeadStage)}
                  className="exec-select w-full text-xs"
                >
                  {STAGE_ORDER.map((s) => (
                    <option key={s} value={s}>
                      {LEAD_STAGE_META[s].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[#AEB6BE]">
                    Gözlənilən (AZN)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editExpected}
                    onChange={(e) => setEditExpected(e.target.value)}
                    className="exec-input text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[#AEB6BE]">
                    Faktiki (AZN)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editActual}
                    onChange={(e) => setEditActual(e.target.value)}
                    className="exec-input text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[#AEB6BE]">
                  İtirilmə Səbəbi (əgər LOST)
                </label>
                <input
                  type="text"
                  value={editLostReason}
                  onChange={(e) => setEditLostReason(e.target.value)}
                  placeholder="Büdcə çatmadı / başqa ev aldı..."
                  className="exec-input text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[#AEB6BE]">Qeydlər</label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="exec-input text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingLead(null)}
                  className="exec-btn-secondary text-xs"
                >
                  Bağla
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="exec-btn-primary text-xs"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Yadda Saxla</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Alternative Listing Modal */}
      {linkingLeadId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="rounded-2xl border border-white/[0.16] bg-[#16191D]/[0.92] backdrop-blur-2xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.65)] w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                Mənzil Bağla / Alternativ Təklif
              </h3>
              <button
                type="button"
                onClick={() => setLinkingLeadId(null)}
                className="rounded-lg border border-white/[0.12] bg-white/[0.06] p-1 text-[#AEB6BE] hover:bg-white/[0.10] hover:text-white transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleLinkAlternative} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs text-[#AEB6BE]">Elan Seçin *</label>
                <select
                  required
                  value={altListingId}
                  onChange={(e) => setAltListingId(e.target.value)}
                  className="exec-select w-full text-xs"
                >
                  <option value="">Aktiv elan seçin...</option>
                  {listingOptions
                    .filter(
                      (o) =>
                        o.source_availability === "ACTIVE" &&
                        o.owner_outreach_status !== "OWNER_SOLD"
                    )
                    .map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.bina_id ? `#${opt.bina_id}` : "OFF-MARKET"} —{" "}
                        {formatAzn(opt.price_azn_normalized)} •{" "}
                        {opt.location || opt.title || "Bakı"}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[#AEB6BE]">Əlaqə Növü</label>
                <select
                  value={altRelation}
                  onChange={(e) =>
                    setAltRelation(e.target.value as LeadListingRelation)
                  }
                  className="exec-select w-full text-xs"
                >
                  {Object.entries(LEAD_RELATION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLinkingLeadId(null)}
                  className="exec-btn-secondary text-xs"
                >
                  Ləğv et
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="exec-btn-primary text-xs"
                >
                  Bağla
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
