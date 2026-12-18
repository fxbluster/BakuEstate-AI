import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const { mockFrom, mockPush, mockRefresh } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: mockFrom,
    channel: () => ({
      on: function () { return this; },
      subscribe: () => ({}),
    }),
    removeChannel: vi.fn(),
    auth: { signOut: vi.fn() },
  }),
}));

vi.mock("@/lib/supabase/env", () => ({
  isSupabaseConfigured: () => false,
}));

vi.mock("@/lib/copilot-context", () => ({
  useCopilot: () => ({ openAgentHub: vi.fn(), openCopilot: vi.fn() }),
  useOptionalCopilot: () => ({ openAgentHub: vi.fn(), openCopilot: vi.fn() }),
}));

vi.mock("@/components/AiBriefCards", () => ({
  AiBriefCards: () => <div data-testid="ai-brief-cards" />,
}));

describe("5 New Features Real Functional Verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("1. AnalyticsClient: Comment->CRM button creates buyer_lead, Copy Reply copies caption, and TikTok uses tiktok.com URL", async () => {
    const insertSelectSingle = vi.fn().mockResolvedValue({ data: { id: "lead-new-1" }, error: null });
    const upsertMock = vi.fn().mockResolvedValue({ error: null });
    const updateEqMock = vi.fn().mockResolvedValue({ error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "buyer_leads") {
        return {
          insert: () => ({
            select: () => ({ single: insertSelectSingle }),
          }),
        };
      }
      if (table === "lead_listings") {
        return { upsert: upsertMock };
      }
      if (table === "social_comments") {
        return {
          update: () => ({ eq: updateEqMock }),
        };
      }
      return {};
    });

    const { AnalyticsClient } = await import("@/components/AnalyticsClient");
    render(
      <AnalyticsClient
        publications={[]}
        comments={[
          {
            id: "c-tt-1",
            publication_id: "pub-1",
            author_handle: "@elvin_buyer",
            comment_text: "Qiyməti neçədir?",
            is_intent_lead: true,
            intent_category: "PRICE",
            suggested_reply: "Salam, qiyməti 120 000 AZN-dir.",
            buyer_lead_id: null,
            created_at: new Date().toISOString(),
            listing: { id: "list-1", bina_id: "6702772", title: "2 otaqlı" },
            publication: {
              id: "pub-1",
              channel: "TIKTOK",
              target_account_handle: "@baku.serfeli.evler",
              channel_niche: "AFFORDABLE",
              listing_id: "list-1",
            },
          } as never,
        ]}
        snapshots={[]}
      />
    );

    // TikTok link instead of ig.me
    const ttLink = screen.getByRole("link", { name: /TikTok Profili/i });
    expect(ttLink.getAttribute("href")).toBe("https://www.tiktok.com/@elvin_buyer");

    // Copy reply button
    fireEvent.click(screen.getByRole("button", { name: /Cavabı Kopyala/i }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        expect.stringContaining("#6702772")
      );
    });

    // 1-Click CRM-ə Əlavə Et
    fireEvent.click(screen.getByRole("button", { name: /CRM-ə Əlavə Et/i }));
    await waitFor(() => {
      expect(insertSelectSingle).toHaveBeenCalledTimes(1);
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({ lead_id: "lead-new-1", listing_id: "list-1" })
      );
      expect(updateEqMock).toHaveBeenCalledWith("id", "c-tt-1");
    });
  });

  it("2. DashboardClient: Price drop card renders 1-click WhatsApp link for budget-matching lead", async () => {
    const { DashboardClient } = await import("@/components/DashboardClient");
    render(
      <DashboardClient
        initialTasks={[]}
        initialPriceAlerts={[
          {
            id: "ev-1",
            listing_id: "list-1",
            event_type: "PRICE_CHANGED",
            old_value_json: { price_azn: 150000 },
            new_value_json: { price_azn: 130000 },
            price_delta_pct: -13.3,
            created_at: new Date().toISOString(),
            listings: { id: "list-1", bina_id: "6702772", title: "2 otaqlı mənzil", price_azn_normalized: 130000, location: "Yasamal" },
          } as never,
        ]}
        initialDuplicates={[]}
        initialWorkers={[]}
        initialOpenLeads={[
          {
            id: "lead-1",
            client_name: "Kamran",
            phone_normalized: "+994501234567",
            budget_max_azn: 135000,
            preferred_districts: ["Yasamal"],
            stage: "QUALIFIED",
          },
        ]}
        kpi={{ activeListings: 5, queuedJobs: 0, openLeads: 1 }}
      />
    );

    expect(screen.getByText(/1 uyğun müştəri var/i)).toBeTruthy();
    const waLink = screen.getByRole("link", { name: /Kamran/i });
    expect(waLink.getAttribute("href")).toContain("wa.me/994501234567");
  });

  it("3. ListingsClient: Owner outreach filter filters listings by owner_outreach_status", async () => {
    const { ListingsClient } = await import("@/components/ListingsClient");
    render(
      <ListingsClient
        initialListings={[
          {
            id: "l1",
            bina_id: "1111111",
            title: "Komissiyalı Ev",
            price_azn_normalized: 120000,
            currency: "AZN",
            price: 120000,
            source_availability: "ACTIVE",
            editorial_status: "PENDING_REVIEW",
            owner_outreach_status: "COMMISSION_AGREED",
            created_at: new Date().toISOString(),
          } as never,
          {
            id: "l2",
            bina_id: "2222222",
            title: "Əlaqə Saxlanılmamış Ev",
            price_azn_normalized: 140000,
            currency: "AZN",
            price: 140000,
            source_availability: "ACTIVE",
            editorial_status: "PENDING_REVIEW",
            owner_outreach_status: "NOT_CONTACTED",
            created_at: new Date().toISOString(),
          } as never,
        ]}
      />
    );

    expect(screen.getByText("Komissiyalı Ev")).toBeTruthy();
    expect(screen.getByText("Əlaqə Saxlanılmamış Ev")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Ətraflı filtrlər/i }));
    fireEvent.change(screen.getByLabelText("Mülkiyyətçi razılaşma filtri"), {
      target: { value: "COMMISSION_AGREED" },
    });

    expect(screen.getByText("Komissiyalı Ev")).toBeTruthy();
    expect(screen.queryByText("Əlaqə Saxlanılmamış Ev")).toBeNull();
  });

  it("4 & 5. LeadsClient: Renders Voice Debrief mic button and WA Təklif At link on matches", async () => {
    const matchData = [
      {
        id: "m-1",
        lead_id: "lead-1",
        listing_id: "l-match-1",
        match_score: 92,
        status: "NEW",
        listings: {
          id: "l-match-1",
          bina_id: "6702772",
          title: "2 otaqlı, 85 m²",
          price_azn_normalized: 120000,
          rooms: 2,
          area: 85,
          source_availability: "ACTIVE",
          owner_outreach_status: "COMMISSION_AGREED",
        },
      },
    ];
    mockFrom.mockImplementation(() => ({
      select: () => ({
        in: () => ({
          neq: () => ({
            order: () => ({
              limit: () => Promise.resolve({ data: matchData, error: null }),
            }),
          }),
        }),
      }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    }));

    const { LeadsClient } = await import("@/components/LeadsClient");
    render(
      <LeadsClient
        initialLeads={[
          {
            id: "lead-1",
            client_name: "Rəşad",
            phone_normalized: "+994557778899",
            stage: "QUALIFIED",
            source_channel: "WHATSAPP",
            lead_listings: [],
            lead_listing_matches: matchData,
            created_at: new Date().toISOString(),
          } as never,
        ]}
        listingOptions={[]}
      />
    );

    expect(screen.getByRole("button", { name: /Səsli Qeyd/i })).toBeTruthy();

    await waitFor(() => {
      const waPitch = screen.getByRole("link", { name: /WA Təklif At/i });
      expect(waPitch.getAttribute("href")).toContain("wa.me/994557778899");
    });
  });
});
