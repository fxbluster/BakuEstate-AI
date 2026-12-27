"use client";

import React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Search,
} from "lucide-react";
import { formatAzn } from "@/lib/format";

export type LiveFlowStage =
  | "SEARCHING"
  | "FOUND"
  | "SCRIPT_TTS"
  | "RENDERING"
  | "UPLOADING"
  | "READY";

export type LiveFlowAccountStage = "IDLE" | LiveFlowStage;

export interface LiveFlowAccountItem {
  niche: "AFFORDABLE" | "GENERAL" | "LUXURY";
  handle: string;
  label: string;
  stage: LiveFlowAccountStage;
  job_status: "RUNNING" | "QUEUED" | null;
  bina_id: string | null;
  title: string | null;
  price_azn: number | null;
  note: string | null;
}

export interface LiveFlowData {
  stage: LiveFlowStage;
  active_niche: "AFFORDABLE" | "GENERAL" | "LUXURY";
  active_handle: string;
  listing: {
    bina_id: string | null;
    title: string | null;
    price_azn: number | null;
    rooms: number | null;
    area_sqm: number | null;
  } | null;
  queue_order: string[];
  completed_niches: string[];
  accounts?: LiveFlowAccountItem[];
  worker_online?: boolean;
  worker_last_seen_at?: string | null;
  updated_at?: string;
}

const ACCOUNTS = [
  { niche: "AFFORDABLE", handle: "@baku.serfeli.evler", label: "Sərfəli" },
  { niche: "GENERAL", handle: "@bakuestate.official", label: "Rəsmi" },
  { niche: "LUXURY", handle: "@bakuestate.premium", label: "Premium" },
] as const;

const SEGMENTS = [
  { key: "SEARCH", label: "Axtarış" },
  { key: "TTS", label: "Səs" },
  { key: "RENDER", label: "Render" },
  { key: "UPLOAD", label: "Yükləmə" },
  { key: "READY", label: "Hazır" },
] as const;

function stageToIdx(st: LiveFlowAccountStage): number {
  switch (st) {
    case "SEARCHING":
    case "FOUND":
      return 0;
    case "SCRIPT_TTS":
      return 1;
    case "RENDERING":
      return 2;
    case "UPLOADING":
      return 3;
    case "READY":
      return 4;
    default:
      return -1;
  }
}

function stageBadgeLabel(st: LiveFlowAccountStage, jobStatus: "RUNNING" | "QUEUED" | null): string {
  switch (st) {
    case "READY":
      return "Hazır";
    case "UPLOADING":
      return "Yüklənir";
    case "RENDERING":
      return "Render";
    case "SCRIPT_TTS":
      return "Səs";
    case "FOUND":
      return jobStatus === "RUNNING" ? "Başlayır" : "Növbədə";
    case "SEARCHING":
      return jobStatus === "QUEUED" ? "Növbədə" : "Axtarılır";
    default:
      return "Gözləyir";
  }
}

export function LiveRenderPipeline({ flow }: { flow: LiveFlowData }) {
  const completedSet = new Set(flow.completed_niches ?? []);

  const accounts: LiveFlowAccountItem[] =
    Array.isArray(flow.accounts) && flow.accounts.length > 0
      ? flow.accounts
      : ACCOUNTS.map((acc) => {
          const isDone =
            completedSet.has(acc.niche) ||
            (flow.active_niche === acc.niche && flow.stage === "READY");
          const isActive = flow.active_niche === acc.niche && !isDone;
          return {
            niche: acc.niche,
            handle: acc.handle,
            label: acc.label,
            stage: isDone ? "READY" : isActive ? flow.stage : "IDLE",
            job_status: isActive ? "RUNNING" : null,
            bina_id: isActive ? flow.listing?.bina_id ?? null : null,
            title: isActive ? flow.listing?.title ?? null : null,
            price_azn: isActive ? flow.listing?.price_azn ?? null : null,
            note: null,
          };
        });

  const readyCount = accounts.filter((a) => a.stage === "READY").length;
  const lastSeenMs = flow.worker_last_seen_at
    ? Date.parse(flow.worker_last_seen_at)
    : NaN;
  const seenAgoSec = Number.isFinite(lastSeenMs)
    ? Math.max(0, Math.round((Date.now() - lastSeenMs) / 1000))
    : null;

  return (
    <div
      className="mt-3.5 border-t border-white/[0.09] pt-3.5 space-y-2.5"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex items-center gap-2 text-[#AEB6BE]">
          <span>Canlı hazırlıq statusu</span>
          {flow.worker_online && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse motion-reduce:animate-none" />
              <span>
                Canlı{seenAgoSec !== null ? ` · ${seenAgoSec}s əvvəl` : ""}
              </span>
            </span>
          )}
        </div>
        <span className="font-semibold text-[#F3D999] tabular-nums">
          {readyCount}/{accounts.length} hazır
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {accounts.map((acc) => {
          const isDone = acc.stage === "READY";
          const isRunning = acc.job_status === "RUNNING" && !isDone;
          const isQueued = acc.job_status === "QUEUED" && !isDone;
          const activeIdx = stageToIdx(acc.stage);

          return (
            <div
              key={acc.niche}
              className={`rounded-xl border p-3 space-y-2 transition-colors ${
                isDone
                  ? "border-emerald-400/30 bg-emerald-400/[0.06]"
                  : isRunning
                    ? "border-[#E5B968]/40 bg-black/30"
                    : isQueued
                      ? "border-sky-400/25 bg-sky-400/[0.04]"
                      : "border-white/[0.08] bg-black/20"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-semibold text-white">
                    {acc.label}
                  </div>
                  <div className="truncate font-mono text-[10px] text-[#8E969E]">
                    {acc.handle}
                  </div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    isDone
                      ? "border-emerald-400/35 bg-emerald-400/15 text-emerald-200"
                      : isRunning
                        ? "border-[#E5B968]/35 bg-[#E5B968]/15 text-[#F3D999]"
                        : isQueued
                          ? "border-sky-400/30 bg-sky-400/10 text-[#8CC4FF]"
                          : "border-white/[0.10] bg-white/[0.04] text-[#8E969E]"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  ) : isRunning ? (
                    <Loader2
                      className="h-3 w-3 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  ) : acc.stage === "SEARCHING" ? (
                    <Search className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Clock className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{stageBadgeLabel(acc.stage, acc.job_status)}</span>
                </span>
              </div>

              {/* 5-segment independent bar */}
              <div className="space-y-1">
                <div className="grid grid-cols-5 gap-1">
                  {SEGMENTS.map((seg, sIdx) => {
                    const segDone =
                      isDone || (activeIdx >= 0 && sIdx < activeIdx);
                    const segActive =
                      !isDone && activeIdx >= 0 && sIdx === activeIdx;
                    return (
                      <div
                        key={seg.key}
                        className={`h-1.5 rounded-full transition-all ${
                          segDone
                            ? "bg-emerald-400"
                            : segActive
                              ? isRunning
                                ? "bg-[#E5B968] animate-pulse motion-reduce:animate-none"
                                : "bg-[#8CC4FF]/80"
                              : "bg-white/[0.08]"
                        }`}
                      />
                    );
                  })}
                </div>
                <div className="grid grid-cols-5 gap-1 text-center font-mono text-[9.5px]">
                  {SEGMENTS.map((seg, sIdx) => {
                    const segDone =
                      isDone || (activeIdx >= 0 && sIdx < activeIdx);
                    const segActive =
                      !isDone && activeIdx >= 0 && sIdx === activeIdx;
                    return (
                      <span
                        key={seg.key}
                        className={
                          segDone
                            ? "text-emerald-300"
                            : segActive
                              ? isRunning
                                ? "font-semibold text-[#F3D999]"
                                : "font-semibold text-[#8CC4FF]"
                              : "text-[#7A828A]"
                        }
                      >
                        {seg.label}
                      </span>
                    );
                  })}
                </div>
              </div>

              {acc.bina_id ? (
                <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] pt-1.5 text-[10.5px]">
                  <div className="min-w-0 truncate text-[#C8D0D8]">
                    <span className="font-mono font-semibold text-[#E5B968]">
                      #{acc.bina_id}
                    </span>
                    {acc.price_azn != null && acc.price_azn > 0 ? (
                      <span className="ml-1.5 font-mono text-emerald-300 tabular-nums">
                        {formatAzn(acc.price_azn)}
                      </span>
                    ) : null}
                  </div>
                  <Link
                    href={`/listings/${acc.bina_id}`}
                    className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[#E5B968] hover:text-white transition-colors"
                  >
                    <span>Bax</span>
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </Link>
                </div>
              ) : acc.note ? (
                <p className="truncate text-[10.5px] text-[#9CA29C]">
                  {acc.note}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
