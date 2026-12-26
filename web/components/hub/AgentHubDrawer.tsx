"use client";

import React, { useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  X,
  RotateCcw,
  Zap,
  CheckCircle2,
} from "lucide-react";
import { useCopilot } from "@/lib/copilot-context";
import { type AgentPersonaId, resolvePersonaId } from "@/lib/agent-personas";
import { OmniChatRoom } from "./OmniChatRoom";
import { SpecialistRoom } from "./SpecialistRoom";
import { resetAgentConversation } from "@/lib/ai-client";

const PERSONA_TABS: {
  id: AgentPersonaId;
  label: string;
  avatar: string;
  badge: string;
  model: string;
}[] = [
  {
    id: "mudir",
    label: "Müdir",
    avatar: "👔",
    badge: "Omni Qərargah",
    model: "gemini-3.8-flash",
  },
  {
    id: "analitika",
    label: "Analitika",
    avatar: "📊",
    badge: "Telemetriya & Bazar",
    model: "gemini-3.8-flash",
  },
  {
    id: "musteri_psixologiyasi",
    label: "Müştəri",
    avatar: "🛡️",
    badge: "Danışıq & Qalxan",
    model: "gemini-3.8-flash",
  },
];

export function AgentHubDrawer() {
  const { isOpen, closeCopilot, activePersona, setActivePersona } = useCopilot();
  const pathname = usePathname();
  const drawerRef = useRef<HTMLDivElement>(null);
  const prevPathnameRef = useRef(pathname);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [threadKeys, setThreadKeys] = useState<Record<string, number>>({
    mudir: 0,
    analitika: 0,
    musteri_psixologiyasi: 0,
  });

  const canonicalPersona = resolvePersonaId(activePersona);
  const currentTab = PERSONA_TABS.find((t) => t.id === canonicalPersona) || PERSONA_TABS[0];

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        closeCopilot();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, closeCopilot]);

  // Close when clicking outside the drawer (e.g. left sidebar or content)
  useEffect(() => {
    if (!isOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (drawerRef.current && drawerRef.current.contains(target)) return;
      if (target.closest('[aria-label="AI Qərargahını Aç"]')) return;
      closeCopilot();
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [isOpen, closeCopilot]);

  // Close on route navigation
  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (isOpen) {
        closeCopilot();
      }
    }
  }, [pathname, isOpen, closeCopilot]);

  // Reset thread handler
  const handleResetThread = async () => {
    try {
      await resetAgentConversation(canonicalPersona);
    } catch {
      // Ignore network errors on reset
    }

    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(`bakuestate_hub_${canonicalPersona}_messages`);
        localStorage.removeItem(`bakuestate_hub_${canonicalPersona}_conv_id`);
      } catch {
        // ignore
      }
    }

    // Force re-render of current persona room with fresh state
    setThreadKeys((prev) => ({
      ...prev,
      [canonicalPersona]: (prev[canonicalPersona] || 0) + 1,
    }));
    setResetConfirm(true);
    setTimeout(() => setResetConfirm(false), 2000);
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end pointer-events-none overflow-hidden transition-all duration-300 ${
        isOpen ? "visible opacity-100" : "invisible opacity-0"
      }`}
      role="dialog"
      aria-modal="false"
      aria-hidden={!isOpen}
    >
      {/* Slide-over Drawer Container on Right */}
      <div
        ref={drawerRef}
        className={`pointer-events-auto w-full sm:w-[540px] lg:w-[620px] h-full flex flex-col border-l border-white/[0.14] bg-[#0C1014]/95 backdrop-blur-2xl shadow-2xl transition-transform duration-300 ease-in-out ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Top Bar: Title, Model Badge, Thread Reset, Close */}
        <div className="flex items-center justify-between border-b border-white/[0.12] px-4 py-3 bg-[#191D22]/60">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#F3D999] to-[#E5B968] text-[#13171A] shadow-md">
              <Zap className="h-4 w-4 fill-[#13171A] text-[#13171A]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white">
                  AI İcraçı Qərargahı
                </h2>
                <span className="flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span>Aktiv</span>
                </span>
              </div>
              <p className="text-[10px] text-[#AEB6BE] flex items-center gap-1.5">
                <span>Model:</span>
                <span className="font-mono text-[#F3D999]">{currentTab.model}</span>
                <span>•</span>
                <span>{currentTab.badge}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {/* Reset Thread Action */}
            <button
              type="button"
              onClick={handleResetThread}
              className="flex items-center gap-1 rounded-lg border border-white/[0.14] bg-white/[0.06] hover:bg-white/[0.10] hover:border-white/25 px-2.5 py-1.5 text-xs text-[#E8ECE5] hover:text-white transition cursor-pointer"
              title="Söhbəti sıfırla və təmizlə"
            >
              {resetConfirm ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" />
                  <span className="text-[#34D399] text-[11px]">Sıfırlandı</span>
                </>
              ) : (
                <>
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="text-[11px] hidden sm:inline">Sıfırla</span>
                </>
              )}
            </button>

            {/* Close Drawer Button */}
            <button
              type="button"
              onClick={closeCopilot}
              className="rounded-lg p-1.5 text-[#AEB6BE] hover:bg-white/[0.08] hover:text-white transition cursor-pointer"
              aria-label="Qərargahı Bağla"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Persona Switcher Tabs (3 Tri-Persona Council) */}
        <div className="flex items-center border-b border-white/[0.10] bg-white/[0.025] px-3 overflow-x-auto no-scrollbar">
          {PERSONA_TABS.map((tab) => {
            const active = tab.id === canonicalPersona;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActivePersona(tab.id)}
                className={`flex items-center gap-2 border-b-2 py-2.5 px-3.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  active
                    ? "border-[#E5B968] text-[#F3D999] bg-[#E5B968]/10"
                    : "border-transparent text-[#AEB6BE] hover:text-white hover:bg-white/[0.05]"
                }`}
              >
                <span className="text-sm">{tab.avatar}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Room Content: Omni vs Specialist (Tri-Persona Council) */}
        <div className="flex-1 overflow-hidden relative">
          <div className={`h-full flex flex-col ${canonicalPersona === "mudir" ? "flex" : "hidden"}`}>
            <OmniChatRoom
              key={`mudir-${threadKeys.mudir || 0}`}
              onSwitchPersona={(p) => setActivePersona(p)}
            />
          </div>
          <div className={`h-full flex flex-col ${canonicalPersona === "analitika" ? "flex" : "hidden"}`}>
            <SpecialistRoom
              key={`analitika-${threadKeys.analitika || 0}`}
              persona="analitika"
              onSwitchPersona={(p) => setActivePersona(p)}
            />
          </div>
          <div className={`h-full flex flex-col ${canonicalPersona === "musteri_psixologiyasi" ? "flex" : "hidden"}`}>
            <SpecialistRoom
              key={`musteri_psixologiyasi-${threadKeys.musteri_psixologiyasi || 0}`}
              persona="musteri_psixologiyasi"
              onSwitchPersona={(p) => setActivePersona(p)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
