"use client";

import React from "react";
import type { AgentPersonaId, SupportedPersonaId } from "@/lib/agent-personas";
import { AGENT_PERSONAS } from "@/lib/agent-personas";
import { Sparkles } from "lucide-react";

interface SpecialistRoomPillsProps {
  persona: AgentPersonaId;
  onSelectPill: (pillText: string) => void;
  disabled?: boolean;
}

const PERSONA_PILL_STYLES: Record<
  SupportedPersonaId,
  {
    border: string;
    bg: string;
    text: string;
    hover: string;
    iconColor: string;
  }
> = {
  mudir: {
    border: "border-[#E5B968]/30",
    bg: "bg-[#E5B968]/10",
    text: "text-[#F3D999]",
    hover: "hover:bg-[#E5B968]/20 hover:border-[#E5B968]/50",
    iconColor: "text-[#E5B968]",
  },
  analitika: {
    border: "border-purple-400/30",
    bg: "bg-purple-500/10",
    text: "text-purple-300",
    hover: "hover:bg-purple-500/20 hover:border-purple-400/50",
    iconColor: "text-purple-400",
  },
  musteri_psixologiyasi: {
    border: "border-emerald-400/30",
    bg: "bg-emerald-500/10",
    text: "text-emerald-300",
    hover: "hover:bg-emerald-500/20 hover:border-emerald-400/50",
    iconColor: "text-[#34D399]",
  },
  farabi: {
    border: "border-emerald-400/30",
    bg: "bg-emerald-500/10",
    text: "text-emerald-300",
    hover: "hover:bg-emerald-500/20 hover:border-emerald-400/50",
    iconColor: "text-[#34D399]",
  },
  usta: {
    border: "border-[#8CC4FF]/30",
    bg: "bg-[#8CC4FF]/10",
    text: "text-[#8CC4FF]",
    hover: "hover:bg-[#8CC4FF]/20 hover:border-[#8CC4FF]/50",
    iconColor: "text-[#8CC4FF]",
  },
  teymur: {
    border: "border-purple-400/30",
    bg: "bg-purple-500/10",
    text: "text-purple-300",
    hover: "hover:bg-purple-500/20 hover:border-purple-400/50",
    iconColor: "text-purple-400",
  },
};

export function SpecialistRoomPills({
  persona,
  onSelectPill,
  disabled = false,
}: SpecialistRoomPillsProps) {
  const config = AGENT_PERSONAS[persona];
  const pills = config?.quickPills || [];
  const styles = PERSONA_PILL_STYLES[persona] || PERSONA_PILL_STYLES.mudir;

  if (!pills.length) return null;

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto py-1 px-1 no-scrollbar text-xs">
      {pills.map((pill, idx) => (
        <button
          key={`${persona}-pill-${idx}`}
          type="button"
          disabled={disabled}
          onClick={() => onSelectPill(pill)}
          className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition cursor-pointer select-none disabled:opacity-40 disabled:cursor-not-allowed ${styles.border} ${styles.bg} ${styles.text} ${styles.hover}`}
        >
          <Sparkles className={`h-2.5 w-2.5 ${styles.iconColor}`} />
          <span>{pill}</span>
        </button>
      ))}
    </div>
  );
}
