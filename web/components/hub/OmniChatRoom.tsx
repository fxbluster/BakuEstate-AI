"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Send,
  Loader2,
  AlertCircle,
  ArrowRight,
} from "lucide-react";
import type { AgentPersonaId } from "@/lib/agent-personas";
import type { AgentChatMessage } from "@/lib/ai-client";
import { invokeCopilot } from "@/lib/ai-client";
import { useCopilot } from "@/lib/copilot-context";
import { ChatStream } from "./ChatStream";
import { SpecialistRoomPills } from "./SpecialistRoomPills";

type LocalChatMessage = AgentChatMessage & {
  delivery_status?: "SENDING" | "SENT" | "FAILED";
};

interface OmniChatRoomProps {
  onSwitchPersona: (persona: AgentPersonaId) => void;
}

const SPECIALIST_PREVIEWS: {
  id: AgentPersonaId;
  name: string;
  role: string;
  icon: string;
  badgeColor: string;
}[] = [
  {
    id: "analitika" as AgentPersonaId,
    name: "Analitika",
    role: "Bazar & Sosial Telemetriya",
    icon: "📊",
    badgeColor: "border-purple-500/30 text-purple-300 bg-purple-500/10",
  },
  {
    id: "musteri_psixologiyasi" as AgentPersonaId,
    name: "Müştəri Psixologiyası",
    role: "Danışıq & Etiraz Qalxanı",
    icon: "🛡️",
    badgeColor: "border-emerald-500/30 text-emerald-300 bg-emerald-500/10",
  },
];

export function OmniChatRoom({ onSwitchPersona }: OmniChatRoomProps) {
  const {
    activePersona,
    selectedLeadId,
    selectedListingId,
    initialPrompt,
    setInitialPrompt,
    autoSendPrompt,
    freshThread,
    setAutoSendPrompt,
    setFreshThread,
  } = useCopilot();

  // Local storage keys
  const storageMsgKey = "bakuestate_hub_mudir_messages";
  const storageConvKey = "bakuestate_hub_mudir_conv_id";

  // Start clean on page load/refresh; keep messages in-memory during active session
  const [messages, setMessages] = useState<LocalChatMessage[]>([]);

  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedTurn, setFailedTurn] = useState<{ id: string; text: string } | null>(null);

  // Synchronize only confirmed (non-failed, non-sending) messages to localStorage
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const confirmed = messages.filter(
          (m) => m.delivery_status !== "FAILED" && m.delivery_status !== "SENDING"
        );
        if (confirmed.length > 0) {
          localStorage.setItem(storageMsgKey, JSON.stringify(confirmed));
        }
      } catch {
        // ignore
      }
    }
  }, [messages, storageMsgKey]);

  // Synchronize conversationId to localStorage
  useEffect(() => {
    if (typeof window !== "undefined" && conversationId) {
      try {
        localStorage.setItem(storageConvKey, conversationId);
      } catch {
        // ignore
      }
    }
  }, [conversationId, storageConvKey]);

  // Send message to Müdir
  const handleSendMessage = useCallback(async (textToSend?: string, retryId?: string, startFresh?: boolean) => {
    const text = (textToSend || inputText).trim();
    if (!text || isLoading) return;

    if (!retryId) {
      setInputText("");
    }
    setErrorMessage(null);
    setFailedTurn(null);

    const msgId = retryId || `user-${Date.now()}`;
    const userMsg: LocalChatMessage = {
      id: msgId,
      sender_type: "USER",
      sender_name: "Operator",
      content: text,
      created_at: new Date().toISOString(),
      delivery_status: "SENDING",
    };

    setMessages((prev) =>
      startFresh
        ? [userMsg]
        : [...prev.filter((m) => m.id !== msgId), userMsg]
    );
    if (startFresh) {
      setConversationId(undefined);
    }
    setIsLoading(true);

    try {
      const res = await invokeCopilot<{
        conversation_id?: string;
        message?: AgentChatMessage;
        agent_id?: AgentPersonaId;
      }>({
        action: "agent_chat",
        agent_id: "mudir",
        conversation_id: startFresh ? undefined : conversationId,
        message: text,
        context: {
          lead_id: selectedLeadId || undefined,
          listing_id: selectedListingId || undefined,
        },
      });

      if (!res.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId ? { ...m, delivery_status: "FAILED" } : m
          )
        );
        setFailedTurn({ id: msgId, text });
        const errMsg =
          (res.code as string) === "UPSTREAM_UNAVAILABLE"
            ? res.error || "AI xidməti müvəqqəti əlçatan deyil (503)."
            : res.error || "Müdir cavabı hazırlayarkən xəta baş verdi.";
        setErrorMessage(errMsg);
        return;
      }

      if (res.data?.conversation_id) {
        setConversationId(res.data.conversation_id);
      }

      setMessages((prev) => {
        const updated = prev.map((m) =>
          m.id === msgId ? { ...m, delivery_status: "SENT" as const } : m
        );
        if (res.data?.message) {
          updated.push({ ...res.data.message, delivery_status: "SENT" });
        }
        return updated;
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, delivery_status: "FAILED" } : m
        )
      );
      setFailedTurn({ id: msgId, text });
      setErrorMessage(msg || "Şəbəkə xətası baş verdi.");
    } finally {
      setIsLoading(false);
    }
  }, [
    inputText,
    isLoading,
    conversationId,
    selectedLeadId,
    selectedListingId,
  ]);

  // Handle initial prompt from context
  useEffect(() => {
    if (activePersona === "mudir" && initialPrompt) {
      const prompt = initialPrompt;
      const shouldAutoSend = autoSendPrompt;
      const shouldFresh = freshThread;
      setInitialPrompt(null);
      setAutoSendPrompt(false);
      setFreshThread(false);

      if (shouldFresh && typeof window !== "undefined") {
        try {
          localStorage.removeItem(storageMsgKey);
          localStorage.removeItem(storageConvKey);
        } catch {
          // ignore
        }
      }

      if (shouldAutoSend) {
        void handleSendMessage(prompt, undefined, shouldFresh);
      } else {
        if (shouldFresh) {
          setMessages([]);
          setConversationId(undefined);
        }
        setInputText(prompt);
      }
    }
  }, [
    activePersona,
    initialPrompt,
    autoSendPrompt,
    freshThread,
    setInitialPrompt,
    setAutoSendPrompt,
    setFreshThread,
    handleSendMessage,
    storageMsgKey,
    storageConvKey,
  ]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <div className="flex h-full flex-col bg-obsidian-950">
      {/* Executive Command Radar & Council Status HUD */}
      <div className="border-b border-slate-800/80 bg-gradient-to-r from-obsidian-950 via-obsidian-900 to-obsidian-950 p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className="flex h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-[11px] font-bold tracking-wider uppercase text-gold-400">
              İcraçı Şura Mərkəzi (Executive Council)
            </span>
          </div>
          <span className="rounded bg-gold-500/10 border border-gold-500/20 px-2 py-0.5 text-[9px] font-mono text-gold-300">
            Müdir Dispetçeri
          </span>
        </div>

        {/* 2 Specialist Standby Pills */}
        <div className="grid grid-cols-2 gap-2">
          {SPECIALIST_PREVIEWS.map((spec) => (
            <button
              key={spec.id}
              type="button"
              onClick={() => onSwitchPersona(spec.id)}
              className={`flex items-center justify-between gap-1 rounded-lg border p-1.5 text-left transition hover:brightness-125 cursor-pointer ${spec.badgeColor}`}
              title={`${spec.name} otağına keç`}
            >
              <div className="truncate">
                <div className="flex items-center gap-1">
                  <span className="text-xs">{spec.icon}</span>
                  <span className="text-[11px] font-bold text-slate-100">{spec.name}</span>
                </div>
                <div className="text-[9px] text-slate-400 truncate">{spec.role}</div>
              </div>
              <ArrowRight className="h-3 w-3 shrink-0 opacity-60" />
            </button>
          ))}
        </div>
      </div>

      {/* Omni Chat Message Feed */}
      <ChatStream
        messages={messages}
        isLoading={isLoading}
        currentAgentId="mudir"
        onSelectAgent={onSwitchPersona}
      />

      {/* Error Banner with FAILED state + retry */}
      {errorMessage && (
        <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 p-2 text-xs text-rose-300">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            {failedTurn && (
              <span className="rounded bg-rose-500/20 border border-rose-500/40 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-200">
                FAILED
              </span>
            )}
            <span className="flex-1 truncate">{errorMessage}</span>
          </div>
          {failedTurn && (
            <button
              type="button"
              onClick={() => handleSendMessage(failedTurn.text, failedTurn.id)}
              disabled={isLoading}
              className="shrink-0 rounded-md border border-rose-400/50 bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30 transition"
            >
              Yenidən Göndər
            </button>
          )}
        </div>
      )}

      {/* Contextual Quick-Action Pills */}
      <div className="border-t border-slate-800/60 bg-obsidian-900/40 px-3 pt-2">
        <SpecialistRoomPills
          persona="mudir"
          disabled={isLoading}
          onSelectPill={(pillText) => handleSendMessage(pillText)}
        />
      </div>

      {/* Input Box Footer */}
      <div className="p-3 bg-obsidian-900/80 border-t border-slate-800/80">
        <div className="relative flex items-center rounded-xl border border-gold-500/30 bg-obsidian-950 focus-within:border-gold-400/70 shadow-inner">
          <textarea
            rows={1}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Müdirə tapşırıq verin və ya vəziyyət sorğulayın... (Enter)"
            className="flex-1 resize-none bg-transparent py-2.5 pl-3 pr-10 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Mesaj göndər"
            disabled={!inputText.trim() || isLoading}
            onClick={() => handleSendMessage()}
            className="absolute right-2 flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-r from-gold-500 to-amber-500 hover:from-gold-400 hover:to-amber-400 text-obsidian-950 shadow-sm transition disabled:opacity-40"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5 font-bold" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
