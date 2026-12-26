"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, ArrowRight, Sparkles } from "lucide-react";
import type { GrowthRoadmapPayload } from "@/lib/types";

export interface DailySlotCueProps {
  refreshKey?: number;
  initialRoadmap?: GrowthRoadmapPayload | null;
}

export function DailySlotCue({
  refreshKey = 0,
  initialRoadmap = null,
}: DailySlotCueProps) {
  const [roadmap, setRoadmap] = useState<GrowthRoadmapPayload | null>(initialRoadmap);
  const [loading, setLoading] = useState<boolean>(!initialRoadmap);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/growth/roadmap", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (active && res.ok && json?.ok && json?.data) {
          setRoadmap(json.data as GrowthRoadmapPayload);
        }
      } catch {
        // Keep existing state on transient error
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [refreshKey]);

  if (loading && !roadmap) {
    return (
      <div className="exec-card px-4 py-3 text-xs text-[#9CA29C]">
        Gündəlik paylaşım planı yüklənir...
      </div>
    );
  }

  if (!roadmap) return null;

  const slot = roadmap.today_next_slot;

  return (
    <div className="rounded-2xl border border-[#E5B968]/30 bg-[#E5B968]/[0.08] backdrop-blur-xl shadow-[0_1px_0_0_rgba(255,255,255,0.14)_inset] px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start sm:items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5B968]/35 bg-[#E5B968]/15 text-[#F3D999]">
          {slot ? (
            <CalendarClock className="h-4 w-4" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
          )}
        </div>
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E5B968]/15 px-2 py-0.5 text-[10px] font-semibold text-[#F3D999] border border-[#E5B968]/30">
              <Sparkles className="h-2.5 w-2.5" />
              <span>Gün {roadmap.days_since_start} • {roadmap.phase}</span>
            </span>
            <span className="text-[11px] font-mono text-[#9CA29C]">
              Bu gün: {roadmap.published_today_listings}/{roadmap.daily_listing_cap} elan
            </span>
          </div>

          {slot ? (
            <p className="text-xs text-[#F2F4F0]">
              Növbəti tövsiyə:{" "}
              <span className="font-bold text-[#F3D999]">{slot.time_baku} Bakı</span>{" "}
              •{" "}
              <span className="font-mono font-semibold text-[#34D399]">
                {slot.account_handle}
              </span>{" "}
              ({slot.platforms_remaining.map((p) => (p === "INSTAGRAM_REELS" ? "IG Reels" : "TikTok")).join(" + ")})
              {" — "}
              {slot.needs_draft ? (
                <span className="text-amber-300">hazır video yoxdur (render növbəyə salın)</span>
              ) : (
                <span className="text-[#AEB6BE]">{slot.ready_drafts_count} hazır draft</span>
              )}
            </p>
          ) : (
            <p className="text-xs text-[#34D399]">
              Bu günün paylaşım limiti ({roadmap.daily_listing_cap} elan) tamamlanıb. Sabah üçün plan Yol Xəritəsində hazırdır.
            </p>
          )}
        </div>
      </div>

      <Link
        href="/analytics?tab=roadmap"
        className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg border border-[#E5B968]/35 bg-[#E5B968]/15 px-3 py-1.5 text-xs font-semibold text-[#F3D999] hover:bg-[#E5B968]/25 transition shrink-0"
      >
        <span>Yol Xəritəsi</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
