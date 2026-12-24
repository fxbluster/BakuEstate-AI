import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  InfoVideosClient,
  type InfoVideoItem,
} from "../components/InfoVideosClient";
import type { InfoVideoJobRow } from "../lib/types";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("InfoVideosClient", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const sampleJob: InfoVideoJobRow = {
    id: "job-1",
    agency_id: "agency-1",
    idempotency_key: "info_batch_2026-12-24",
    target_date_baku: "2026-12-24",
    status: "FAILED",
    contract_version: "2.0",
    stage: "RENDER",
    stage_updated_at: "2026-12-24T12:00:00Z",
    expected_variants_json: [],
    error_code: "RENDER_TIMEOUT",
    requested_niches: ["GENERAL"],
    topics_json: [],
    worker_id: null,
    locked_at: null,
    heartbeat_at: null,
    conversation_id: null,
    result_json: null,
    error_text: null,
    created_by: null,
    created_at: "2026-12-24T10:00:00Z",
    updated_at: "2026-12-24T12:00:00Z",
    attempts: 1,
    max_attempts: 3,
  };

  const sampleVideos: InfoVideoItem[] = [
    {
      listing_id: "l-1",
      bina_id: "INFO-20261224-1",
      title: "Beh verərkən edilən 3 böyük səhv",
      listing_status: "DRAFT_READY",
      created_at: "2026-12-24T11:00:00Z",
      render_id: "r-1",
      version_num: 1,
      render_status: "COMPLETED",
      duration_seconds: 34.9,
      video_cdn_url: "https://example.com/v1.mp4",
      cover_url: null,
      target_account_handle: "@bakuestate.official",
      topic_slug: "beh-3-sehv",
      platform_variant: "INSTAGRAM_REELS",
      arm_role: "CHALLENGER",
      qa_status: "PASS",
      genome: {
        id: "g-1",
        format_blueprint: "MYTH_BUSTER",
        hook_archetype: "WARNING_LOSS",
        pacing_bucket: "FAST_1_5_2_0",
        cta_style: "SAVE_CHECKLIST",
        renderer_version: "v8.1",
        mutated_dimension: "hook_archetype",
      },
    },
    {
      listing_id: "l-2",
      bina_id: "INFO-20261224-2",
      title: "Kupçasız ev təhlükələri",
      listing_status: "DRAFT_READY",
      created_at: "2026-12-24T11:30:00Z",
      render_id: "r-2",
      version_num: 1,
      render_status: "COMPLETED",
      duration_seconds: 29.4,
      video_cdn_url: null,
      cover_url: null,
      target_account_handle: "@baku.serfeli.evler",
      topic_slug: "kupcasiz-ev",
      platform_variant: "TIKTOK",
      arm_role: "CHAMPION",
      qa_status: "WARN",
      genome: null,
    },
  ];

  it("renders KPI cards, jobs queue, INFO videos, and filters by platform variant", () => {
    render(
      <InfoVideosClient
        todayBaku="2026-12-24"
        jobs={[sampleJob]}
        videos={sampleVideos}
        genomeCount={1}
        activeVersionId="pb_20261224_01"
        creativePlaybook={{ matured_videos_at_refresh: 10 }}
        infoQuarantine={{
          mutation_ops: {
            extreme_zoom: { fail_rate: 0.5 },
          },
        }}
        infoMacroGenLift={[
          {
            platform_variant: "TIKTOK",
            macro_gene: "hook_archetype",
            value: "NUMBER_SHOCK",
            avg_lift: 1.65,
          },
        ]}
        infoEngineHealth={{ status: "DEGRADED", error_code: "OPTIMIZER_FALLBACK" }}
        memberRole="ADMIN"
      />
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Məlumat Videoları" })
    ).toBeTruthy();
    expect(screen.getByText("pb_20261224_01")).toBeTruthy();
    expect(screen.getByText("RENDER_TIMEOUT")).toBeTruthy();
    expect(screen.getByText("INFO-20261224-1")).toBeTruthy();
    expect(screen.getByText("INFO-20261224-2")).toBeTruthy();
    expect(screen.getByText("WARNING_LOSS")).toBeTruthy();
    expect(screen.getByText(/OPTIMIZER_FALLBACK/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "TikTok" }));
    expect(screen.queryByText("INFO-20261224-1")).toBeNull();
    expect(screen.getByText("INFO-20261224-2")).toBeTruthy();
  });

  it("triggers batch creation and baseline rollback", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          created: true,
          job: { ...sampleJob, id: "job-2", status: "PENDING", stage: "QUEUED" },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          active_version_id: "FIXED_V8_BASELINE",
        }),
      });

    render(
      <InfoVideosClient
        todayBaku="2026-12-24"
        jobs={[sampleJob]}
        videos={[]}
        genomeCount={0}
        activeVersionId="pb_v2"
        creativePlaybook={null}
        infoQuarantine={{}}
        infoMacroGenLift={[]}
        infoEngineHealth={null}
        memberRole="ADMIN"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Bu Gün Üçün Batch Hazırla/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/info-videos/trigger",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ target_date_baku: "2026-12-24" }),
        })
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Rollback \/ Baseline/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/info-videos/rollback",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ target_version_id: "FIXED_V8_BASELINE" }),
        })
      );
    });
  });
});
