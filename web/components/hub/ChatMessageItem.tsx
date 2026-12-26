"use client";

import React, { useState } from "react";
import { User, ArrowRight, CornerDownRight, Sparkles, ExternalLink, ThumbsUp, ThumbsDown } from "lucide-react";
import { invokeCopilot, type AgentChatMessage } from "@/lib/ai-client";
import type { AgentPersonaId, SupportedPersonaId } from "@/lib/agent-personas";
import { AGENT_PERSONAS } from "@/lib/agent-personas";
import { ActionCardView } from "./ActionCardView";
import { useCopilot, type StageCardType } from "@/lib/copilot-context";

interface ChatMessageItemProps {
  message: AgentChatMessage;
  onActionComplete?: (type: string) => void;
  onSelectAgent?: (agentId: AgentPersonaId) => void;
}

const AGENT_THEMES: Record<
  SupportedPersonaId,
  {
    border: string;
    bg: string;
    avatarBg: string;
    badgeText: string;
    badgeBg: string;
    badgeBorder: string;
    icon: string;
  }
> = {
  mudir: {
    border: "border-[#E5B968]/30",
    bg: "bg-white/[0.045]",
    avatarBg: "bg-gradient-to-br from-[#F3D999] to-[#E5B968] text-[#13171A]",
    badgeText: "text-[#F3D999]",
    badgeBg: "bg-[#E5B968]/15",
    badgeBorder: "border-[#E5B968]/30",
    icon: "👔",
  },
  analitika: {
    border: "border-purple-400/30",
    bg: "bg-white/[0.045]",
    avatarBg: "bg-gradient-to-br from-purple-300 to-indigo-500 text-[#13171A]",
    badgeText: "text-purple-300",
    badgeBg: "bg-purple-500/15",
    badgeBorder: "border-purple-400/30",
    icon: "📊",
  },
  musteri_psixologiyasi: {
    border: "border-emerald-400/30",
    bg: "bg-white/[0.045]",
    avatarBg: "bg-gradient-to-br from-emerald-300 to-teal-500 text-[#13171A]",
    badgeText: "text-emerald-300",
    badgeBg: "bg-emerald-500/15",
    badgeBorder: "border-emerald-400/30",
    icon: "🛡️",
  },
  farabi: {
    border: "border-emerald-400/30",
    bg: "bg-white/[0.045]",
    avatarBg: "bg-gradient-to-br from-emerald-300 to-teal-500 text-[#13171A]",
    badgeText: "text-emerald-300",
    badgeBg: "bg-emerald-500/15",
    badgeBorder: "border-emerald-400/30",
    icon: "🛡️",
  },
  usta: {
    border: "border-[#8CC4FF]/30",
    bg: "bg-white/[0.045]",
    avatarBg: "bg-gradient-to-br from-[#8CC4FF] to-blue-500 text-[#13171A]",
    badgeText: "text-[#8CC4FF]",
    badgeBg: "bg-[#8CC4FF]/15",
    badgeBorder: "border-[#8CC4FF]/30",
    icon: "📐",
  },
  teymur: {
    border: "border-purple-400/30",
    bg: "bg-white/[0.045]",
    avatarBg: "bg-gradient-to-br from-purple-300 to-violet-500 text-[#13171A]",
    badgeText: "text-purple-300",
    badgeBg: "bg-purple-500/15",
    badgeBorder: "border-purple-400/30",
    icon: "📱",
  },
};

/**
 * Formats an inline text segment, parsing [label](url) links (including stage: protocol)
 * and **bold** formatting.
 */
function formatInlineWithLinks(
  text: string,
  onOpenStage?: (cardType: string, targetId: string, label: string) => void
): React.ReactNode {
  // Regex splitting by markdown link: [text](url)
  const linkRegex = /(\[[^\]]+\]\([^)]+\))/g;
  const parts = text.split(linkRegex);

  return parts.map((part, index) => {
    // Check if this part matches [text](url)
    const match = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (match) {
      const [, label, url] = match;

      // Check for stage: protocol
      if (url.startsWith("stage:")) {
        const rawPayload = url.replace(/^stage:/, "");
        const colonIdx = rawPayload.indexOf(":");
        let cardType = rawPayload;
        let targetId = "";
        if (colonIdx !== -1) {
          cardType = rawPayload.slice(0, colonIdx);
          targetId = rawPayload.slice(colonIdx + 1);
        }

        const isVideo = cardType.toUpperCase().includes("VIDEO");
        const isAnalytics = cardType.toUpperCase().includes("ANALYTICS");

        return (
          <button
            key={`stage-${index}`}
            type="button"
            onClick={() => onOpenStage?.(cardType, targetId, label)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-xs font-semibold shadow-sm transition my-0.5 cursor-pointer hover:scale-[1.02] active:scale-[0.98] ${
              isVideo
                ? "border-[#E5B968]/40 bg-[#E5B968]/15 text-[#F3D999] hover:bg-[#E5B968]/25 hover:border-[#E5B968]/60"
                : isAnalytics
                  ? "border-purple-500/40 bg-purple-500/15 text-purple-300 hover:bg-purple-500/25 hover:border-purple-400"
                  : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 hover:border-emerald-400"
            }`}
            title={`Səhnədə aç (${cardType}): ${targetId}`}
          >
            <Sparkles className="h-3 w-3 shrink-0 opacity-80" />
            <span>{label}</span>
          </button>
        );
      }

      // Normal external web link
      return (
        <a
          key={`link-${index}`}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#F3D999] hover:underline inline-flex items-center gap-0.5"
        >
          <span>{label}</span>
          <ExternalLink className="h-3 w-3 inline opacity-70" />
        </a>
      );
    }

    // Otherwise format bold segments
    return <span key={`text-${index}`}>{formatBold(part)}</span>;
  });
}

/**
 * Handles bolding **text** within text segments.
 */
function formatBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*.*?\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-bold text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

/**
 * Markdown renderer supporting paragraphs, bolding, bullet points, numbered lists,
 * and stage: protocol action pills.
 */
function MarkdownContent({
  content,
  onOpenStage,
}: {
  content: string;
  onOpenStage?: (cardType: string, targetId: string, label: string) => void;
}) {
  if (!content) return null;

  const lines = content.split("\n");
  const elements: React.ReactNode[] = [];

  lines.forEach((line, lineIdx) => {
    const trimmed = line.trim();

    // Empty line -> spacing
    if (!trimmed) {
      elements.push(<div key={`empty-${lineIdx}`} className="h-2" />);
      return;
    }

    // Bullet points
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      const rawText = trimmed.replace(/^[-*]\s+/, "");
      elements.push(
        <div key={`bullet-${lineIdx}`} className="flex items-start gap-2 my-0.5 pl-1">
          <span className="text-[#E5B968] font-bold select-none">•</span>
          <span className="flex-1">{formatInlineWithLinks(rawText, onOpenStage)}</span>
        </div>
      );
      return;
    }

    // Numbered lists
    const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
    if (numMatch) {
      elements.push(
        <div key={`num-${lineIdx}`} className="flex items-start gap-2 my-0.5 pl-1">
          <span className="font-mono text-[#E5B968] font-semibold select-none">
            {numMatch[1]}.
          </span>
          <span className="flex-1">{formatInlineWithLinks(numMatch[2], onOpenStage)}</span>
        </div>
      );
      return;
    }

    // Quotes / Callout
    if (trimmed.startsWith("> ")) {
      elements.push(
        <blockquote
          key={`quote-${lineIdx}`}
          className="my-1.5 border-l-2 border-[#E5B968]/60 bg-[#E5B968]/[0.06] px-2.5 py-1 text-xs italic text-[#D2D7DC] rounded-r"
        >
          {formatInlineWithLinks(trimmed.replace(/^>\s*/, ""), onOpenStage)}
        </blockquote>
      );
      return;
    }

    // Normal paragraph
    elements.push(
      <p key={`p-${lineIdx}`} className="my-0.5 leading-relaxed">
        {formatInlineWithLinks(trimmed, onOpenStage)}
      </p>
    );
  });

  return <div className="space-y-0.5 text-xs text-slate-200">{elements}</div>;
}

export function ChatMessageItem({
  message,
  onActionComplete,
  onSelectAgent,
}: ChatMessageItemProps) {
  const { openStageCard } = useCopilot();
  const [feedbackState, setFeedbackState] = useState<"up" | "down" | null>(null);

  const handleErrataFeedback = async (
    rating: "up" | "down",
    targetAgentId: AgentPersonaId,
    targetTitle: string
  ) => {
    if (feedbackState) return;
    setFeedbackState(rating);
    if (rating === "down") {
      try {
        await invokeCopilot({
          action: "save_insight",
          agent_id: targetAgentId,
          domain: "ERRATA_FEEDBACK",
          insight_text: `Operator cavabı qeyri-dəqiq kimi işarələdi (${targetTitle}): "${message.content.slice(0, 160)}"`,
          confidence_score: 0.75,
        });
      } catch {
        // non-blocking errata log
      }
    }
  };

  const handleOpenStage = (rawType: string, targetId: string, _label?: string) => {
    void _label;
    const cardTypeUpper = rawType.toUpperCase();
    const cardType: StageCardType = cardTypeUpper.includes("ANALYTICS")
      ? "ANALYTICS_TELEMETRY"
      : cardTypeUpper.includes("CRM") || cardTypeUpper.includes("NEGOTIATION")
        ? "CRM_NEGOTIATION"
        : "VIDEO_INSPECTION";

    openStageCard({
      cardType,
      targetEntityId: targetId,
      listingId:
        cardType === "VIDEO_INSPECTION" || cardType === "ANALYTICS_TELEMETRY"
          ? targetId
          : undefined,
      binaId:
        cardType === "VIDEO_INSPECTION" || cardType === "ANALYTICS_TELEMETRY"
          ? targetId
          : undefined,
      publicationId: cardType === "ANALYTICS_TELEMETRY" ? targetId : undefined,
      leadId: cardType === "CRM_NEGOTIATION" ? targetId : undefined,
    });
  };

  // Normalize user vs assistant
  const isUser =
    message.sender_type === "USER" ||
    (message as unknown as { role?: string }).role === "user";

  const timeFormatted = message.created_at
    ? new Date(message.created_at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  if (isUser) {
    return (
      <div className="flex justify-end gap-2.5 my-2.5 px-2">
        <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#E5B968]/15 border border-[#E5B968]/30 p-3 shadow-sm">
          <div className="flex items-center justify-between gap-3 mb-1 text-[10px] text-[#F3D999] font-semibold">
            <span>Siz (Operator)</span>
            {timeFormatted && <span className="opacity-70 font-mono">{timeFormatted}</span>}
          </div>
          <p className="text-xs text-white whitespace-pre-wrap leading-relaxed">
            {message.content}
          </p>
        </div>
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E5B968]/20 text-[#F3D999] border border-[#E5B968]/30 mt-0.5">
          <User className="h-4 w-4" />
        </div>
      </div>
    );
  }

  // Determine Agent Identity
  const rawMsg = message as { agent_id?: AgentPersonaId };
  const senderLower = message.sender_name?.toLowerCase() || "";
  const agentId: AgentPersonaId =
    rawMsg.agent_id ||
    (senderLower.includes("analitika") || senderLower.includes("teymur")
      ? ("analitika" as AgentPersonaId)
      : senderLower.includes("musteri") || senderLower.includes("psixolog") || senderLower.includes("farabi")
        ? ("musteri_psixologiyasi" as AgentPersonaId)
        : senderLower.includes("usta")
          ? ("mudir" as AgentPersonaId)
          : ("mudir" as AgentPersonaId));

  const theme = AGENT_THEMES[agentId] || AGENT_THEMES.mudir;
  const personaConfig = (AGENT_PERSONAS as Record<string, unknown>)[agentId] as
    | (typeof AGENT_PERSONAS)[keyof typeof AGENT_PERSONAS]
    | undefined;

  const agentTitle = personaConfig?.title || message.sender_name || "Müdir";
  const roleSubtitle = personaConfig?.roleSubtitle || "";

  // Check delegation
  const delegation = (message as unknown as { delegation?: { target_agent: AgentPersonaId; rationale: string } })
    .delegation;

  return (
    <div className="flex items-start gap-2.5 my-2.5 px-2">
      {/* Agent Avatar */}
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-md text-sm select-none ${theme.avatarBg}`}
        title={`${agentTitle} - ${roleSubtitle}`}
      >
        <span>{personaConfig?.avatarIcon || theme.icon}</span>
      </div>

      {/* Message Container */}
      <div className={`flex-1 max-w-[88%] rounded-2xl rounded-tl-sm border p-3.5 shadow-sm ${theme.border} ${theme.bg}`}>
        {/* Header: Title, Role, Timestamp */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.10] pb-1.5 mb-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-white">{agentTitle}</span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[9px] font-semibold tracking-wider uppercase ${theme.badgeBg} ${theme.badgeText} ${theme.badgeBorder}`}
            >
              {roleSubtitle || "Executive"}
            </span>
          </div>
          {timeFormatted && (
            <span className="text-[10px] text-[#9CA29C] font-mono">{timeFormatted}</span>
          )}
        </div>

        {/* Delegation Banner if present */}
        {delegation && (
          <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/10 p-2 text-xs">
            <div className="flex items-center gap-1.5 text-[#F3D999]">
              <CornerDownRight className="h-3.5 w-3.5 text-[#E5B968]" />
              <span>
                Yönləndirmə: <strong className="text-white">@{delegation.target_agent}</strong>
              </span>
            </div>
            {onSelectAgent && (
              <button
                type="button"
                onClick={() => onSelectAgent(delegation.target_agent)}
                className="inline-flex items-center gap-1 rounded bg-[#E5B968]/20 hover:bg-[#E5B968]/30 px-2 py-0.5 text-[10px] font-bold text-[#F3D999] transition"
              >
                <span>Otağa Keç</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {/* Message Body */}
        <MarkdownContent content={message.content} onOpenStage={handleOpenStage} />

        {/* Executable Action Card or OPEN_STAGE_CARD Pill */}
        {message.action_payload && (
          (message.action_payload as { type?: string }).type === "OPEN_STAGE_CARD" ? (
            (() => {
              const payload = message.action_payload as Record<string, unknown>;
              const rawType = String(payload.card_type || payload.cardType || "VIDEO_INSPECTION");
              const targetId = String(
                payload.target_entity_id ||
                payload.targetEntityId ||
                payload.listing_id ||
                payload.listingId ||
                payload.lead_id ||
                payload.leadId ||
                ""
              );
              const hasInlineStageLink =
                Boolean(targetId) &&
                message.content.includes("stage:") &&
                message.content.includes(targetId);
              if (hasInlineStageLink) {
                return null;
              }
              const title = String(payload.title || payload.label || "🎬 Səhnədə Aç");
              return (
                <div className="mt-3 pt-2.5 border-t border-white/[0.10]">
                  <button
                    type="button"
                    onClick={() => handleOpenStage(rawType, targetId, title)}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#E5B968]/35 bg-[#E5B968]/15 px-3.5 py-2 text-xs font-bold text-[#F3D999] shadow-md hover:border-[#E5B968]/60 hover:bg-[#E5B968]/25 transition cursor-pointer active:scale-95"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#E5B968]" />
                    <span>{title}</span>
                    <ArrowRight className="h-3.5 w-3.5 opacity-70" />
                  </button>
                </div>
              );
            })()
          ) : (
            <ActionCardView
              card={message.action_payload}
              onActionComplete={onActionComplete}
            />
          )
        )}
        {/* ERRATA Feedback Controls */}
        <div className="mt-2 pt-1.5 border-t border-white/[0.08] flex items-center justify-end gap-1.5">
          {feedbackState ? (
            <span className="text-[10px] font-mono text-[#9CA29C]">
              {feedbackState === "up"
                ? "✓ Faydalı kimi qeyd edildi"
                : "✓ ERRATA yaddaşına yazıldı"}
            </span>
          ) : (
            <>
              <button
                type="button"
                aria-label="Cavab faydalıdır"
                onClick={() => handleErrataFeedback("up", agentId, agentTitle)}
                className="rounded p-1 text-[#8E969E] hover:bg-emerald-500/10 hover:text-emerald-300 transition"
                title="Cavab dəqiq və faydalıdır"
              >
                <ThumbsUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label="Cavabı ERRATA kimi işarələ"
                onClick={() => handleErrataFeedback("down", agentId, agentTitle)}
                className="rounded p-1 text-[#8E969E] hover:bg-rose-500/10 hover:text-rose-300 transition"
                title="Səhv / qeyri-dəqiq cavab (ERRATA yaddaşına yaz)"
              >
                <ThumbsDown className="h-3 w-3" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
