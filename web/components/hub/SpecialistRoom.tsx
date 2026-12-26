"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Send,
  Loader2,
  AlertCircle,
  Building2,
  User,
} from "lucide-react";
import type { AgentPersonaId } from "@/lib/agent-personas";
import { AGENT_PERSONAS } from "@/lib/agent-personas";
import type { AgentChatMessage } from "@/lib/ai-client";
import { invokeCopilot } from "@/lib/ai-client";
import { useCopilot } from "@/lib/copilot-context";
import { ChatStream } from "./ChatStream";
import { SpecialistRoomPills } from "./SpecialistRoomPills";

type LocalChatMessage = AgentChatMessage & {
  delivery_status?: "SENDING" | "SENT" | "FAILED";
};

interface SpecialistRoomProps {
  persona: AgentPersonaId;
  onSwitchPersona?: (newPersona: AgentPersonaId) => void;
}

export function SpecialistRoom({ persona, onSwitchPersona }: SpecialistRoomProps) {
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
  const storageMsgKey = `bakuestate_hub_${persona}_messages`;
  const storageConvKey = `bakuestate_hub_${persona}_conv_id`;

  // Start clean on page load/refresh; keep messages in-memory during active session
  const [messages, setMessages] = useState<LocalChatMessage[]>([]);

  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedTurn, setFailedTurn] = useState<{ id: string; text: string } | null>(null);

  const personaConfig = AGENT_PERSONAS[persona] || AGENT_PERSONAS.farabi;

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

  // Send message to API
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
        agent_id: persona,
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
            : res.error || "AI cavabı alınarkən xəta baş verdi.";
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
    persona,
    conversationId,
    selectedLeadId,
    selectedListingId,
  ]);

  // Handle initial prompt from context if passed from lead card or cockpit
  useEffect(() => {
    if (activePersona === persona && initialPrompt) {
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
    persona,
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
    <div className="flex h-full flex-col bg-transparent">
      {/* Context & Domain Header */}
      <div className="flex items-center justify-between border-b border-white/[0.10] bg-white/[0.03] px-4 py-2 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="flex items-center gap-1 text-[11px] font-semibold text-[#F2F4F0]">
            <span>{personaConfig.avatarIcon}</span>
            <span>{personaConfig.title}</span>
          </span>

          {selectedLeadId && (
            <span className="inline-flex items-center gap-1 rounded bg-[#E5B968]/15 border border-[#E5B968]/30 px-1.5 py-0.5 text-[10px] text-[#F3D999] font-mono">
              <User className="h-2.5 w-2.5" />
              <span>Lid #{selectedLeadId.slice(0, 6)}</span>
            </span>
          )}

          {selectedListingId && (
            <span className="inline-flex items-center gap-1 rounded bg-[#8CC4FF]/15 border border-[#8CC4FF]/30 px-1.5 py-0.5 text-[10px] text-[#8CC4FF] font-mono">
              <Building2 className="h-2.5 w-2.5" />
              <span>Mənzil #{selectedListingId.slice(0, 6)}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {personaConfig.memoryDomains.slice(0, 2).map((dom) => (
            <span
              key={dom}
              className="rounded border border-white/[0.10] bg-white/[0.05] px-1.5 py-0.5 text-[9px] font-mono text-[#AEB6BE]"
            >
              {dom}
            </span>
          ))}
        </div>
      </div>

      {/* Main Chat Messages Stream */}
      <ChatStream
        messages={messages}
        isLoading={isLoading}
        currentAgentId={persona}
        onSelectAgent={onSwitchPersona}
      />

      {/* Error Banner with FAILED state + retry */}
      {errorMessage && (
        <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 p-2 text-xs text-rose-200">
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
      <div className="border-t border-white/[0.10] bg-white/[0.025] px-3 pt-2">
        <SpecialistRoomPills
          persona={persona}
          disabled={isLoading}
          onSelectPill={(pillText) => handleSendMessage(pillText)}
        />
      </div>

      {/* Input Box Footer */}
      <div className="p-3 bg-white/[0.03] border-t border-white/[0.10]">
        <div className="relative flex items-center rounded-xl border border-white/[0.12] bg-[#121519]/75 focus-within:border-[#E5B968]/70 shadow-inner">
          <textarea
            rows={1}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`${personaConfig.title} üçün mesajınızı yazın... (Enter ilə göndər)`}
            className="flex-1 resize-none bg-transparent py-2.5 pl-3 pr-10 text-xs text-slate-100 placeholder:text-[#8E969E] focus:outline-none"
          />
          <button
            type="button"
            aria-label="Mesaj göndər"
            disabled={!inputText.trim() || isLoading}
            onClick={() => handleSendMessage()}
            className="absolute right-2 flex h-7 w-7 items-center justify-center rounded-lg bg-[#E5B968] hover:brightness-110 text-[#13171A] shadow-sm transition disabled:opacity-40"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
