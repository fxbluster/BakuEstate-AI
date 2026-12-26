import type { BadgeTone } from "@/lib/format";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "border-white/[0.12] bg-white/[0.06] text-[#C2C7C1]",
  gold: "border-[#E5B968]/35 bg-[#E5B968]/15 text-[#F3D999]",
  emerald: "border-emerald-400/30 bg-emerald-400/[0.12] text-emerald-300",
  sky: "border-sky-400/30 bg-sky-400/[0.12] text-[#8CC4FF]",
  amber: "border-amber-400/30 bg-amber-400/[0.12] text-amber-200",
  rose: "border-rose-400/30 bg-rose-400/[0.12] text-rose-200",
  violet: "border-violet-400/30 bg-violet-400/[0.12] text-violet-200",
};

interface StatusBadgeProps {
  label: string;
  tone?: BadgeTone;
  className?: string;
}

export function StatusBadge({
  label,
  tone = "neutral",
  className = "",
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {label}
    </span>
  );
}
