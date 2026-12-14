import { describe, expect, it } from "vitest";
import { buildAgentSystemInstruction, getAgentPersona } from "@/lib/agent-personas";
import { buildGrowthRoadmapPayload, formatGrowthContextForAdvisor } from "@/lib/growth-roadmap";
import { SOCIAL_MEDIA_ENGINEERING_PLAYBOOK } from "@/lib/social-media-playbook";

describe("Internal AI Social Media Expert & Cockpit Context", () => {
  it("injects full SOCIAL_MEDIA_ENGINEERING_PLAYBOOK and roadmap actions into analitika & mudir", () => {
    const analitika = getAgentPersona("analitika");
    expect(analitika.defaultModel).toBe("gemini-3.8-flash");
    expect(analitika.thinkingLevel).toBe("low");
    expect(analitika.supportedActions).toContain("TOGGLE_SLOT_TICK");
    expect(analitika.supportedActions).toContain("TOGGLE_AUTO_RENDER");
    expect(analitika.supportedActions).toContain("TRIGGER_MISSING_RENDERS");
    expect(analitika.supportedActions).toContain("UPDATE_GROWTH_CONFIG");

    const prompt = buildAgentSystemInstruction("analitika");
    expect(prompt).toContain("BAKI ƏMLAK SOSİAL MEDİA MÜHƏNDİSLİYİ PLAYBOOK-U");
    expect(prompt).toContain(SOCIAL_MEDIA_ENGINEERING_PLAYBOOK);
    expect(prompt).toContain("Tapşırıq Kokpiti");
  });

  it("includes TodayKokpit, daily_ticks, auto_render_enabled, and liveness alerts in formatGrowthContextForAdvisor", () => {
    const payload = buildGrowthRoadmapPayload({
      now: new Date("2026-12-14T08:00:00Z"), // Monday 12:00 Baku
      growthPlanRaw: { started_at: "2026-12-14T00:00:00+04:00" },
      publications: [],
      readyDraftsByNiche: { AFFORDABLE: 1, GENERAL: 0, LUXURY: 1 },
      readyDraftItemsByNiche: {
        AFFORDABLE: {
          listing_id: "u1",
          bina_id: "6644080",
          title: "3 otaqlı mənzil",
          price_azn: 108000,
          district: null,
          thumbnail_url: null,
        },
      },
      leads30d: 0,
      dailyTicks: ["AFFORDABLE"],
    });

    const ctx = formatGrowthContextForAdvisor(payload, {
      autoRenderEnabled: true,
      removedAlerts: [{ bina_id: "6688946", title: "2 otaqlı" }],
      priceDropAlerts: [{ bina_id: "6644080", old_price: 120000, new_price: 108000, delta_pct: -10 }],
    });

    expect(ctx).toContain("TodayKokpit=[");
    expect(ctx).toContain("draft=#6644080(108000AZN)");
    expect(ctx).toContain("AutoRender09_10=ON");
    expect(ctx).toContain("DailyTicks=[AFFORDABLE]");
    expect(ctx).toContain("SoldRemoved=[#6688946]");
    expect(ctx).toContain("PriceDrops=[#6644080(120000->108000)]");
  });
});
