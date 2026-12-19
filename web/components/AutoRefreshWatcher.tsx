"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export function AutoRefreshWatcher() {
  const router = useRouter();
  const lastFinishedRef = useRef<string | null | undefined>(undefined);
  const activeCountRef = useRef<number>(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function checkPulse() {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        scheduleNext(30_000);
        return;
      }

      try {
        const res = await fetch("/api/pipeline/jobs-pulse", { cache: "no-store" });
        if (res.ok) {
          const json = (await res.json()) as {
            ok?: boolean;
            latest_finished_at?: string | null;
            active_count?: number;
          };
          if (json.ok) {
            const nextFinished = json.latest_finished_at ?? null;
            activeCountRef.current = Number(json.active_count ?? 0);

            if (lastFinishedRef.current === undefined) {
              lastFinishedRef.current = nextFinished;
            } else if (nextFinished && nextFinished !== lastFinishedRef.current) {
              lastFinishedRef.current = nextFinished;
              router.refresh();
            }
          }
        }
      } catch {
        // ignore transient network errors
      }

      scheduleNext(activeCountRef.current > 0 ? 12_000 : 30_000);
    }

    function scheduleNext(ms: number) {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void checkPulse();
      }, ms);
    }

    function handleVisibility() {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void checkPulse();
      }
    }

    void checkPulse();
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
    };
  }, [router]);

  return null;
}
