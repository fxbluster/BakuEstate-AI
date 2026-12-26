"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Building2,
  Clapperboard,
  Cpu,
  LayoutDashboard,
  LogOut,
  Settings,
  Users,
  Zap,
} from "lucide-react";
import { WorkerStatusBadge, WorkerStatusProvider } from "./WorkerStatusBadge";
import type { WorkerStatusRow } from "@/lib/types";
import { CockpitCardHUD } from "./CockpitCardHUD";
import { AutoRefreshWatcher } from "./AutoRefreshWatcher";
import { CopilotProvider, useCopilot } from "@/lib/copilot-context";
import { createClient } from "@/lib/supabase/client";
import { AgentHubDrawer } from "./hub/AgentHubDrawer";
import { FloatingCardStage } from "./hub/stage/FloatingCardStage";

export interface AppShellMember {
  user_id?: string;
  agency_id?: string;
  role: "ADMIN" | "BROKER" | "SMM" | string;
  display_name: string;
  is_active?: boolean;
}

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}> = [
  { href: "/", label: "İcmal", shortLabel: "İcmal", icon: LayoutDashboard },
  {
    href: "/listings",
    label: "Elanlar Reyestri",
    shortLabel: "Elanlar",
    icon: Building2,
  },
  {
    href: "/info-videos",
    label: "Məlumat Videoları",
    shortLabel: "Məlumat",
    icon: Clapperboard,
  },
  {
    href: "/analytics",
    label: "Analitika",
    shortLabel: "Analitika",
    icon: BarChart3,
  },
  {
    href: "/leads",
    label: "Müştəri CRM",
    shortLabel: "Müştərilər",
    icon: Users,
  },
  {
    href: "/jobs",
    label: "İş Növbəsi & Worker",
    shortLabel: "Növbə",
    icon: Cpu,
  },
  {
    href: "/settings",
    label: "Ayarlar",
    shortLabel: "Ayarlar",
    icon: Settings,
    adminOnly: true,
  },
];

function CopilotHeaderButton() {
  const { openAgentHub } = useCopilot();

  return (
    <button
      type="button"
      onClick={() => openAgentHub("mudir")}
      className="inline-flex items-center gap-1.5 rounded-full bg-[#E5B968] px-3.5 py-1.5 text-[12px] font-bold text-[#13171A] transition-[filter,transform] duration-150 ease-out hover:brightness-110 active:scale-[0.96] whitespace-nowrap cursor-pointer"
    >
      <Zap className="h-3.5 w-3.5 fill-[#13171A] text-[#13171A]" />
      <span>AI Qərargahı</span>
    </button>
  );
}

function CopilotFloatingTrigger() {
  const { openAgentHub } = useCopilot();

  return (
    <button
      type="button"
      onClick={() => openAgentHub("mudir")}
      className="md:hidden fixed bottom-20 right-4 z-50 flex items-center gap-2 rounded-full border border-[#E5B968]/50 bg-[#E5B968] px-4 py-2.5 text-xs font-extrabold text-[#13171A] shadow-lg hover:brightness-110 active:scale-[0.96] transition-[filter,transform] duration-150 ease-out cursor-pointer"
      aria-label="AI Qərargahını Aç"
    >
      <Zap className="h-4 w-4 fill-[#13171A] text-[#13171A]" />
      <span className="tracking-wide">AI Qərargahı</span>
    </button>
  );
}

function AppShellContent({
  children,
  pathname,
  member,
}: {
  children: React.ReactNode;
  pathname: string;
  member: AppShellMember | null;
}) {
  const router = useRouter();
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || member?.role === "ADMIN"
  );

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    if (href === "/jobs" && pathname.startsWith("/worker")) return true;
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  async function handleSignOut() {
    if (typeof window !== "undefined") {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (key && key.startsWith("bakuestate_")) {
            keysToRemove.push(key);
          }
        }
        for (const k of keysToRemove) {
          localStorage.removeItem(k);
        }
        localStorage.removeItem("last_cockpit_generated_at");
      } catch {
        // ignore storage errors
      }
    }

    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // ignore signOut network error and proceed to login
    }

    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Full-Width 3-Zone Architectural Command Bar (BakuEstate Studio) */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0C1014]/85 backdrop-blur-xl">
        <div className="flex h-14 w-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          {/* Left: Brand Identity */}
          <Link href="/" className="group flex items-center gap-2.5 shrink-0">
            <img
              src="/brand/bakuestate-appicon-named.png"
              alt="BakuEstate Logo"
              className="h-7 w-7 rounded-lg object-cover outline outline-1 -outline-offset-1 outline-white/15 shrink-0 transition-transform duration-200 ease-out group-hover:scale-[1.05]"
            />
            <div className="flex items-baseline gap-1.5">
              <span className="text-[14.5px] font-bold tracking-tight text-white">
                BakuEstate-AI
              </span>
              <span className="hidden xl:inline font-mono text-[10px] font-medium text-[#E5B968]/80">
                STUDIO
              </span>
            </div>
          </Link>

          {/* Center: Floating Segmented Pill Navigation Dock */}
          <nav
            className="hidden md:flex items-center gap-0.5 rounded-full border border-white/[0.10] bg-[#14181D]/80 p-1 min-w-0 overflow-x-auto no-scrollbar"
            aria-label="Əsas naviqasiya"
          >
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-all duration-150 ease-out whitespace-nowrap shrink-0 ${
                    active
                      ? "bg-white/[0.12] text-white shadow-[0_1px_0_0_rgba(255,255,255,0.12)_inset]"
                      : "text-[#9CA29C] hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 transition-colors duration-150 ${
                      active ? "text-[#F3D999]" : "text-[#8E969E]"
                    }`}
                  />
                  <span>{item.shortLabel}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right: Telemetry + AI Hub CTA + Clean Operator Profile */}
          <div className="flex items-center gap-2.5 shrink-0">
            <WorkerStatusBadge compact />

            <div className="hidden md:block">
              <CopilotHeaderButton />
            </div>

            <div className="hidden lg:flex items-center gap-2 pl-2 border-l border-white/[0.10]">
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E5B968]/30 bg-[#E5B968]/15 font-mono text-[11px] font-bold text-[#F3D999]"
                aria-hidden="true"
              >
                {(member?.display_name || "O").trim().charAt(0).toUpperCase()}
              </span>
              <div className="leading-tight">
                <div className="text-[12px] font-semibold text-[#F3F5F7] max-w-[110px] truncate">
                  {member?.display_name || "Operator"}
                </div>
                <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#E5B968]">
                  {member?.role || "BROKER"}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="ml-0.5 flex h-7 w-7 items-center justify-center rounded-full text-[#8E969E] hover:bg-rose-500/15 hover:text-rose-300 active:scale-[0.95] transition cursor-pointer"
                title="Çıxış"
                aria-label="Çıxış"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 pb-20 md:pb-8">
        <AutoRefreshWatcher />
        <div key={pathname} className="w-full px-4 py-5 sm:px-6 lg:px-8 space-y-5 studio-enter">
          {pathname === "/" && <CockpitCardHUD agencyId={member?.agency_id} />}
          {children}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-white/10 bg-[#1B1F24]/90 px-1 py-1.5 backdrop-blur-xl md:hidden">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-medium transition ${
                active ? "text-[#F3D999]" : "text-[#8E969E]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="w-full truncate text-center">{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>

      {/* Persistent Floating Copilot Trigger Button */}
      <CopilotFloatingTrigger />

      {/* Autonomous Floating Card Stage */}
      <FloatingCardStage />

      {/* Slide-over Agent Hub Drawer */}
      <AgentHubDrawer />
    </div>
  );
}

export function AppShell({
  children,
  member,
  initialMember,
  initialWorkers,
}: {
  children: React.ReactNode;
  member?: AppShellMember | null;
  initialMember?: AppShellMember | null;
  initialWorkers?: WorkerStatusRow[];
}) {
  const pathname = usePathname();
  const activeMember = member ?? initialMember ?? null;

  if (pathname === "/login" || pathname === "/design-preview") {
    return <>{children}</>;
  }

  return (
    <CopilotProvider>
      <WorkerStatusProvider agencyId={activeMember?.agency_id} initialWorkers={initialWorkers}>
        <AppShellContent pathname={pathname} member={activeMember}>
          {children}
        </AppShellContent>
      </WorkerStatusProvider>
    </CopilotProvider>
  );
}
