"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseEnv } from "./env";

type BrowserClient = ReturnType<typeof createBrowserClient>;

let browserClient: BrowserClient | null = null;

function createLocalDemoBrowserClient(): BrowserClient {
  const emptyResult = { data: [], error: null, count: 0 };
  const singleResult = { data: null, error: null };
  const makeQuery = (): Record<string, unknown> => {
    const q: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => Promise.resolve(emptyResult).then(resolve),
      maybeSingle: () => Promise.resolve(singleResult),
      single: () => Promise.resolve(singleResult),
    };
    return new Proxy(q, {
      get(target, prop) {
        if (prop in target) return target[prop as string];
        return () => makeQuery();
      },
    });
  };
  const makeChannel = () => {
    const ch: Record<string, unknown> = {
      on: () => ch,
      subscribe: () => ({ unsubscribe: () => {} }),
    };
    return ch;
  };
  return new Proxy(
    {
      from: () => makeQuery(),
      rpc: () => Promise.resolve({ data: { ok: true, id: "demo-rpc-id" }, error: null }),
      channel: () => makeChannel(),
      removeChannel: () => Promise.resolve("ok"),
      auth: {
        getSession: () => Promise.resolve({ data: { session: null }, error: null }),
        getUser: () => Promise.resolve({ data: { user: null }, error: null }),
        signOut: () => Promise.resolve({ error: null }),
      },
    },
    {
      get(target, prop) {
        if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
        return () => makeQuery();
      },
    }
  ) as unknown as BrowserClient;
}

export function createClient(): BrowserClient {
  if (
    process.env.NODE_ENV === "development" &&
    process.env.NEXT_PUBLIC_LOCAL_DEMO === "1"
  ) {
    return createLocalDemoBrowserClient();
  }
  if (!browserClient) {
    const { url, anonKey } = getSupabaseEnv();
    browserClient = createBrowserClient(
      url || "https://placeholder.supabase.co",
      anonKey || "placeholder-anon-key"
    );
  }
  return browserClient;
}

export function resetBrowserClientForTest(): void {
  browserClient = null;
}
