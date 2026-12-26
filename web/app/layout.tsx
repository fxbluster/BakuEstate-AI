import type { Metadata, Viewport } from "next";
import type React from "react";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { getServerSessionMember } from "@/lib/supabase/server";
import { DEMO_WORKERS, isLocalDemoMode } from "@/lib/local-demo-data";
import type { AgencyMember, WorkerStatusRow } from "@/lib/types";

export const metadata: Metadata = {
  title: "BakuEstate-AI — 24/7 Veb CRM",
  description:
    "BakuEstate-AI daşınmaz əmlak video istehsalı, elan reyestri, müştəri follow-up və iş növbəsi idarəetmə paneli.",
  manifest: "/site.webmanifest",
  other: {
    "darkreader-lock": "",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0C1014",
};

const AppShellWithMember = AppShell as React.ComponentType<{
  children: React.ReactNode;
  member?: AgencyMember | null;
  initialWorkers?: WorkerStatusRow[];
}>;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const member = await getServerSessionMember();
  const initialWorkers = isLocalDemoMode() ? DEMO_WORKERS : undefined;

  return (
    <html lang="az" className="dark" suppressHydrationWarning>
      <head>
        <meta name="darkreader-lock" />
      </head>
      <body className="font-sans" suppressHydrationWarning>
        <AppShellWithMember member={member} initialWorkers={initialWorkers}>
          {children}
        </AppShellWithMember>
      </body>
    </html>
  );
}
