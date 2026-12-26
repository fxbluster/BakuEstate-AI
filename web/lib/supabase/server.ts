import { cache } from "react";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseEnv, isSupabaseConfigured } from "./env";
import { DEMO_AGENCY_MEMBER, isLocalDemoMode } from "@/lib/local-demo-data";
import type { AgencyMember } from "@/lib/types";

type CookieToSet = {
  name: string;
  value: string;
  options: CookieOptions;
};

export async function createClient() {
  const cookieStore = await cookies();
  const { url, anonKey } = getSupabaseEnv();

  const client = createServerClient(
    url || "https://placeholder.supabase.co",
    anonKey || "placeholder-anon-key",
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // setAll called from a Server Component — middleware handles session refresh.
          }
        },
      },
    }
  );

  if (
    process.env.NODE_ENV === "development" &&
    process.env.VERCEL !== "1" &&
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    url
  ) {
    const hasAuthCookie = cookieStore
      .getAll()
      .some((c) => c.name.includes("-auth-token"));
    if (!hasAuthCookie) {
      return createServerClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll() {
            // no-op for local dev service fallback
          },
        },
      });
    }
    try {
      const {
        data: { user },
      } = await client.auth.getUser();
      if (!user) {
        return createServerClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
          cookies: {
            getAll() {
              return cookieStore.getAll();
            },
            setAll() {
              // no-op for local dev service fallback
            },
          },
        });
      }
    } catch {
      // fall through to standard client
    }
  }

  return client;
}

export const createServerSupabaseClient = createClient;

export const getServerSessionMember = cache(
  async (): Promise<AgencyMember | null> => {
    if (isLocalDemoMode()) {
      return DEMO_AGENCY_MEMBER;
    }
    if (!isSupabaseConfigured()) {
      return null;
    }

    try {
      const cookieStore = await cookies();
      const hasAuthCookie = cookieStore
        .getAll()
        .some((c) => c.name.includes("-auth-token"));
      const supabase = await createClient();

      if (
        !hasAuthCookie &&
        process.env.NODE_ENV === "development" &&
        process.env.VERCEL !== "1" &&
        process.env.SUPABASE_SERVICE_ROLE_KEY
      ) {
        const { data: devMember } = await supabase
          .from("agency_members")
          .select(
            "user_id, agency_id, role, display_name, whatsapp_phone, telegram_chat_id, commission_split_pct, is_active, created_at"
          )
          .eq("is_active", true)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();

        if (devMember) {
          return {
            ...(devMember as AgencyMember),
            email: "elvin.ismailovra@gmail.com",
          };
        }
      }

      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();

      if (error || !user?.id) {
        if (
          process.env.NODE_ENV === "development" &&
          process.env.VERCEL !== "1" &&
          process.env.SUPABASE_SERVICE_ROLE_KEY
        ) {
          const { data: devMember } = await supabase
            .from("agency_members")
            .select(
              "user_id, agency_id, role, display_name, whatsapp_phone, telegram_chat_id, commission_split_pct, is_active, created_at"
            )
            .eq("is_active", true)
            .order("created_at", { ascending: true })
            .limit(1)
            .maybeSingle();

          if (devMember) {
            return {
              ...(devMember as AgencyMember),
              email: "elvin.ismailovra@gmail.com",
            };
          }
        }
        return null;
      }

      const { data: member, error: memberError } = await supabase
        .from("agency_members")
        .select(
          "user_id, agency_id, role, display_name, whatsapp_phone, telegram_chat_id, commission_split_pct, is_active, created_at"
        )
        .eq("user_id", user.id)
        .eq("is_active", true)
        .maybeSingle();

      if (memberError || !member || member.is_active !== true) {
        return null;
      }

      return {
        ...(member as AgencyMember),
        email: user.email ?? null,
      };
    } catch {
      return null;
    }
  }
);
