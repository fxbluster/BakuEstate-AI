"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Film,
  Home,
  Loader2,
  Mic,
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
  updated_at?: string;
}

const ACCOUNTS = [
  { niche: "AFFORDABLE", handle: "@baku.serfeli.evler", label: "Sərfəli" },
  { niche: "GENERAL", handle: "@bakuestate.official", label: "Əsas" },
  { niche: "LUXURY", handle: "@bakuestate.premium", label: "Premium" },
] as const;

const STEPS: Array<{
  key: string;
  label: string;
  stages: LiveFlowStage[];
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: "search",
    label: "Elan axtarılır",
    stages: ["SEARCHING"],
    Icon: Search,
  },
  {
    key: "found",
    label: "Elan tapıldı",
    stages: ["FOUND"],
    Icon: Home,
  },
  {
    key: "script",
    label: "Ssenari və səs",
    stages: ["SCRIPT_TTS"],
    Icon: Mic,
  },
  {
    key: "render",
    label: "Montaj və render",
    stages: ["RENDERING", "UPLOADING"],
    Icon: Film,
  },
  {
    key: "ready",
    label: "Hazırdır",
    stages: ["READY"],
    Icon: CheckCircle2,
  },
];

function getStepIndex(stage: LiveFlowStage): number {
  const idx = STEPS.findIndex((s) => s.stages.includes(stage));
  return idx >= 0 ? idx : 0;
}

export function LiveRenderPipeline({ flow }: { flow: LiveFlowData }) {
  const activeStepIdx = getStepIndex(flow.stage);
  const completedSet = new Set(flow.completed_niches ?? []);

  return (
    <div
      className="mt-3.5 border-t border-white/[0.09] pt-3.5 space-y-3"
      aria-live="polite"
    >
      {/* Account progression rail */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {ACCOUNTS.map((acc, idx) => {
          const isDone =
            completedSet.has(acc.niche) ||
            (flow.active_niche === acc.niche && flow.stage === "READY");
          const isCurrent = flow.active_niche === acc.niche && !isDone;
          return (
            <React.Fragment key={acc.niche}>
              {idx > 0 && (
                <ArrowRight
                  className="h-3 w-3 shrink-0 text-white/30"
                  aria-hidden="true"
                />
              )}
              <div
                className={`inline-flex items-center gap-1.5 border-b pb-1 transition-colors duration-200 motion-reduce:transition-none ${
                  isDone
                    ? "border-emerald-500/60 text-emerald-300 font-medium"
                    : isCurrent
                      ? "border-[#E5B968] text-[#F3D999] font-semibold"
                      : "border-transparent text-[#8E969E]"
                }`}
              >
                {isDone ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                ) : isCurrent ? (
                  <Loader2
                    className="h-3.5 w-3.5 text-[#E5B968] animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-white/30" />
                )}
                <span>{acc.handle}</span>
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {/* 5-step arrow-connected flow */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {STEPS.map((step, idx) => {
          const isStepDone =
            idx < activeStepIdx ||
            (idx === activeStepIdx && flow.stage === "READY");
          const isStepActive =
            idx === activeStepIdx && flow.stage !== "READY";
          const Icon = step.Icon;

          return (
            <React.Fragment key={step.key}>
              {idx > 0 && (
                <ArrowRight
                  className={`h-3.5 w-3.5 shrink-0 transition-colors duration-200 motion-reduce:transition-none ${
                    idx <= activeStepIdx ? "text-gold-400/80" : "text-white/25"
                  }`}
                  aria-hidden="true"
                />
              )}
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors duration-200 motion-reduce:transition-none ${
                  isStepDone
                    ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
                    : isStepActive
                      ? "border-[#E5B968]/55 bg-[#E5B968]/[0.12] text-[#F3D999] font-semibold"
                      : "border-white/[0.09] bg-white/[0.03] text-[#8E969E]"
                }`}
              >
                {isStepActive ? (
                  <Loader2
                    className="h-3.5 w-3.5 text-[#E5B968] animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{step.label}</span>
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {/* Found listing details strip */}
      {flow.listing?.bina_id && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 text-slate-200">
            <span className="font-mono font-semibold text-[#E5B968]">
              #{flow.listing.bina_id}
            </span>
            {flow.listing.title && (
              <span className="truncate max-w-[340px] text-slate-200">
                {flow.listing.title}
              </span>
            )}
            {flow.listing.price_azn != null && flow.listing.price_azn > 0 && (
              <span className="font-semibold text-emerald-300">
                {formatAzn(flow.listing.price_azn)}
              </span>
            )}
          </div>
          <Link
            href={`/listings/${flow.listing.bina_id}`}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#E5B968] hover:bg-gold-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 transition-colors duration-150 motion-reduce:transition-none"
          >
            <span>Elana bax</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>
      )}
    </div>
  );
}
