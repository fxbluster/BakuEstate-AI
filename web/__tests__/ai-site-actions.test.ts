import { describe, expect, it, vi, beforeEach } from "vitest";

const mockRequireOperator = vi.fn();
const mockFrom = vi.fn();

vi.mock("@/lib/auth/resolve-operator", () => ({
  requireOperator: (...args: unknown[]) => mockRequireOperator(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
  }),
}));

import { POST } from "@/app/api/ai/execute-action/route";

function createQueryBuilder(result: { data?: unknown; error?: { message: string } | null }) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const builder: Record<string, unknown> = {};
  const chainMethods = [
    "select",
    "update",
    "insert",
    "eq",
    "in",
    "lt",
    "ilike",
    "order",
    "limit",
  ];
  for (const m of chainMethods) {
    builder[m] = vi.fn((...args: unknown[]) => {
      calls.push({ method: m, args });
      return builder;
    });
  }
  builder.maybeSingle = vi.fn(async () => result);
  builder.then = (resolve: (v: unknown) => void) => resolve(result);
  (builder as { __calls: typeof calls }).__calls = calls;
  return builder as Record<string, ReturnType<typeof vi.fn>> & { __calls: typeof calls };
}

function makeReq(body: unknown) {
  return new Request("http://localhost/api/ai/execute-action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/ai/execute-action — all 14 site operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOperator.mockResolvedValue({
      ok: true,
      operator: {
        agencyId: "agency-1",
        operatorId: "op-1",
        role: "ADMIN",
        email: "admin@bakuestate.az",
      },
    });
  });

  it("1. UPDATE_AGENCY_SETTINGS updates thresholds, channels, watermark, and AI budget", async () => {
    const selectB = createQueryBuilder({
      data: {
        public_phone: "+994501112233",
        telegram_chat_id: "123",
        niche_rules_json: { affordable_max_azn: 120000, luxury_min_azn: 250000, viral_drop_pct: 10 },
        watermark_preset_json: { text: "BakuEstate", position: "top-left" },
      },
      error: null,
    });
    const updateB = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(selectB).mockReturnValueOnce(updateB);

    const res = await POST(
      makeReq({
        op: "UPDATE_AGENCY_SETTINGS",
        params: {
          affordable_max_azn: 130000,
          luxury_min_azn: 260000,
          viral_drop_pct: 15,
          watermark_text: "BakuEstate VIP",
          monthly_ai_budget_usd: 75,
          channels: { GENERAL: { handle: "@bakuestate.official" } },
        },
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(updateB.update).toHaveBeenCalledWith(
      expect.objectContaining({
        monthly_ai_budget_usd: 75,
        watermark_preset_json: { text: "BakuEstate VIP", position: "top-left" },
      })
    );
  });

  it("2. UPDATE_LISTING_STATUS marks SOLD + REMOVED_OR_SOLD", async () => {
    const b = createQueryBuilder({ data: { id: "lst-1", bina_id: "6688946" }, error: null });
    mockFrom.mockReturnValueOnce(b);

    const res = await POST(
      makeReq({
        op: "UPDATE_LISTING_STATUS",
        params: { bina_id: "6688946", editorial_status: "SOLD" },
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(b.update).toHaveBeenCalledWith(
      expect.objectContaining({
        editorial_status: "SOLD",
        source_availability: "REMOVED_OR_SOLD",
      })
    );
  });

  it("3. UPDATE_LISTING_DETAILS updates price_azn, kupça, and canonical_niche", async () => {
    const b = createQueryBuilder({ data: { id: "lst-1", bina_id: "6688946" }, error: null });
    mockFrom.mockReturnValueOnce(b);

    const res = await POST(
      makeReq({
        op: "UPDATE_LISTING_DETAILS",
        params: { bina_id: "6688946", price_azn: 215000, has_bill_of_sale: true, canonical_niche: "LUXURY" },
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(b.update).toHaveBeenCalledWith(
      expect.objectContaining({
        price: 215000,
        price_azn_normalized: 215000,
        has_bill_of_sale: true,
        canonical_niche: "LUXURY",
      })
    );
  });

  it("4. UPDATE_PUBLICATION attaches post_url and marks PUBLISHED", async () => {
    const lstB = createQueryBuilder({ data: { id: "lst-1" }, error: null });
    const pubSelectB = createQueryBuilder({ data: { id: "pub-1" }, error: null });
    const pubUpdateB = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(lstB).mockReturnValueOnce(pubSelectB).mockReturnValueOnce(pubUpdateB);

    const res = await POST(
      makeReq({
        op: "UPDATE_PUBLICATION",
        params: {
          bina_id: "6688946",
          channel: "TIKTOK",
          post_url: "https://www.tiktok.com/@bakuestate.official/video/123",
        },
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(pubUpdateB.update).toHaveBeenCalledWith(
      expect.objectContaining({
        post_url: "https://www.tiktok.com/@bakuestate.official/video/123",
        status: "PUBLISHED",
      })
    );
  });

  it("5. CREATE_BUYER_LEAD inserts normalized buyer lead", async () => {
    const b = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(b);

    const res = await POST(
      makeReq({
        op: "CREATE_BUYER_LEAD",
        params: {
          client_name: "Əli Məmmədov",
          phone: "0551234567",
          budget_max_azn: 150000,
          preferred_districts: ["Nərimanov"],
        },
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(b.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        client_name: "Əli Məmmədov",
        budget_max_azn: 150000,
        stage: "NEW_INQUIRY",
      })
    );
  });

  it("6. UPDATE_BUYER_LEAD finds by client_name_query and updates budget/stage", async () => {
    const findB = createQueryBuilder({ data: { id: "lead-1" }, error: null });
    const updB = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(findB).mockReturnValueOnce(updB);

    const res = await POST(
      makeReq({
        op: "UPDATE_BUYER_LEAD",
        params: { client_name_query: "Əli", budget_max_azn: 170000, stage: "QUALIFIED" },
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(updB.update).toHaveBeenCalledWith(
      expect.objectContaining({ budget_max_azn: 170000, stage: "QUALIFIED" })
    );
  });

  it("7. CREATE_FOLLOWUP_TASK & 8. UPDATE_FOLLOWUP_TASK create and complete tasks", async () => {
    const lstB = createQueryBuilder({ data: { id: "lst-1" }, error: null });
    const insB = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(lstB).mockReturnValueOnce(insB);

    const res1 = await POST(
      makeReq({
        op: "CREATE_FOLLOWUP_TASK",
        params: { title: "Əliyə zəng et", bina_id: "6688946", priority: "HIGH" },
      })
    );
    expect((await res1.json()).ok).toBe(true);
    expect(insB.insert).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Əliyə zəng et", listing_id: "lst-1", priority: "HIGH", status: "OPEN" })
    );

    const findTaskB = createQueryBuilder({ data: { id: "task-1", title: "Əliyə zəng et" }, error: null });
    const updTaskB = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(findTaskB).mockReturnValueOnce(updTaskB);

    const res2 = await POST(
      makeReq({
        op: "UPDATE_FOLLOWUP_TASK",
        params: { title_query: "Əliyə", status: "COMPLETED" },
      })
    );
    expect((await res2.json()).ok).toBe(true);
    expect(updTaskB.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "COMPLETED" })
    );
  });

  it("9. CLEANUP_STUCK_JOBS, 10. SCRAPE_NEW, and 11. RETRY_FAILED_JOB operate on pipeline_jobs", async () => {
    const cleanB = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(cleanB);
    expect((await (await POST(makeReq({ op: "CLEANUP_STUCK_JOBS", params: { mode: "fail_stuck" } }))).json()).ok).toBe(true);

    const scrapeB = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(scrapeB);
    expect((await (await POST(makeReq({ op: "SCRAPE_NEW", params: { limit: 15 } }))).json()).ok).toBe(true);
    expect(scrapeB.insert).toHaveBeenCalledWith(
      expect.objectContaining({ job_type: "SCRAPE_NEW", trigger_source: "AI_COPILOT", status: "QUEUED" })
    );

    const findJobB = createQueryBuilder({ data: { id: "job-1", job_type: "RENDER_INITIAL" }, error: null });
    const retryB = createQueryBuilder({ data: null, error: null });
    mockFrom.mockReturnValueOnce(findJobB).mockReturnValueOnce(retryB);
    expect((await (await POST(makeReq({ op: "RETRY_FAILED_JOB", params: {} }))).json()).ok).toBe(true);
    expect(retryB.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "QUEUED", attempts: 0, error_message: null })
    );
  });

  it("12. TOGGLE_INFO_DAY_SKIP, 13. TOGGLE_AUTO_RENDER, 14. UPDATE_GROWTH_CONFIG + multi-step batch work together", async () => {
    const sel1 = createQueryBuilder({ data: { niche_rules_json: { growth_plan: {} } }, error: null });
    const upd1 = createQueryBuilder({ data: null, error: null });
    const upd2 = createQueryBuilder({ data: null, error: null });
    const sel3 = createQueryBuilder({ data: { niche_rules_json: { growth_plan: {} } }, error: null });
    const upd3 = createQueryBuilder({ data: null, error: null });

    mockFrom
      .mockReturnValueOnce(sel1)
      .mockReturnValueOnce(upd1)
      .mockReturnValueOnce(upd2)
      .mockReturnValueOnce(sel3)
      .mockReturnValueOnce(upd3);

    const res = await POST(
      makeReq({
        steps: [
          { op: "TOGGLE_INFO_DAY_SKIP", params: { date_baku: "2026-12-16", skip: true } },
          { op: "TOGGLE_AUTO_RENDER", params: { enabled: true } },
          {
            op: "UPDATE_GROWTH_CONFIG",
            params: {
              weekly_video_target: 21,
              niche_priority_order: ["GENERAL", "AFFORDABLE", "LUXURY"],
              info_day_weekday: 6,
              telegram_reminders_enabled: false,
            },
          },
        ],
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.results).toHaveLength(3);
  });
});
