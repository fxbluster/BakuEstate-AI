"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";
import type { GrowthRoadmapPayload } from "@/lib/types";

export function SocialSyncAlertBanner({
  health,
}: {
  health?: GrowthRoadmapPayload["social_sync_health"];
}) {
  if (!health) return null;

  const issues: Array<{ platform: string; errors: string[]; at: string }> = [];
  if (health.instagram && health.instagram.ok === false) {
    issues.push({
      platform: "Instagram",
      errors: health.instagram.errors || [],
      at: health.instagram.last_attempt_at,
    });
  }
  if (health.tiktok && health.tiktok.ok === false) {
    issues.push({
      platform: "TikTok",
      errors: health.tiktok.errors || [],
      at: health.tiktok.last_attempt_at,
    });
  }

  if (issues.length === 0) return null;

  return (
    <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5 min-w-0">
          <p className="text-xs font-bold text-rose-200">
            Sosial Hesab Sinxronizasiya Xətası ({issues.map((i) => i.platform).join(", ")})
          </p>
          <p className="text-[11px] text-rose-200/80 break-words">
            {issues
              .map(
                (i) =>
                  `${i.platform}: ${i.errors[0] || "API xətası"}`
              )
              .join(" • ")}{" "}
            — Tokeni və ya Meta icazəsini yeniləmək lazımdır.
          </p>
        </div>
      </div>
      <Link
        href="/settings"
        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 transition shrink-0"
      >
        <span>Ayarlara Keç</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
