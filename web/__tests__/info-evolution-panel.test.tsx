import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  AdaptiveEvolutionPanel,
  type CreativePlaybook,
  type InfoMacroGenLiftRow,
} from "../components/AdaptiveEvolutionPanel";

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

describe("AdaptiveEvolutionPanel Info evolution features", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders separate INSTAGRAM_REELS and TIKTOK macro-gen lift rows and quarantine badge", () => {
    const liftRows: InfoMacroGenLiftRow[] = [
      {
        platform_variant: "INSTAGRAM_REELS",
        macro_gene: "hook_archetype",
        value: "WARNING_LOSS",
        avg_lift: 1.42,
        samples: 6,
        status: "PROMOTED",
      },
      {
        platform_variant: "TIKTOK",
        macro_gene: "hook_archetype",
        value: "NUMBER_SHOCK",
        avg_lift: 1.85,
        samples: 8,
        status: "CHAMPION",
      },
    ];

    const playbook: CreativePlaybook = {
      version: 3,
      active_version_id: "pb_20261224_01",
      matured_videos_at_refresh: 14,
      proven_rules: [],
      info_quarantine: {
        mutation_ops: {
          fast_cut_extreme: {
            reason: "QA_AUDIO_FAILED > 30%",
            fail_rate: 0.4,
            quarantined_until: "2027-01-07T00:00:00Z",
          },
        },
      },
    };

    render(
      <AdaptiveEvolutionPanel
        evolution={null}
        creativePlaybook={playbook}
        publications={[]}
        infoMacroGenLift={liftRows}
      />
    );

    expect(screen.getByText("INSTAGRAM_REELS")).toBeTruthy();
    expect(screen.getByText("TIKTOK")).toBeTruthy();
    expect(screen.getByText("WARNING_LOSS")).toBeTruthy();
    expect(screen.getByText("NUMBER_SHOCK")).toBeTruthy();
    expect(screen.getByText("1.42x")).toBeTruthy();
    expect(screen.getByText("1.85x")).toBeTruthy();
    expect(screen.getByText(/fast_cut_extreme/)).toBeTruthy();
    expect(screen.getByText(/40% fail/)).toBeTruthy();
    expect(screen.getByText(/pb_20261224_01/)).toBeTruthy();
  });

  it("posts FIXED_V8_BASELINE to /api/info-videos/rollback when clicking Rollback / Baseline", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        active_version_id: "FIXED_V8_BASELINE",
      }),
    });

    const onRollbackSuccess = vi.fn();

    render(
      <AdaptiveEvolutionPanel
        evolution={null}
        creativePlaybook={{
          version: 4,
          active_version_id: "pb_20261224_02",
        }}
        publications={[]}
        onRollbackSuccess={onRollbackSuccess}
      />
    );

    const btn = screen.getByRole("button", { name: /Rollback \/ Baseline/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/info-videos/rollback",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target_version_id: "FIXED_V8_BASELINE" }),
        })
      );
    });

    await waitFor(() => {
      expect(onRollbackSuccess).toHaveBeenCalledWith("FIXED_V8_BASELINE");
    });
    expect(
      screen.getByText(/Aktiv versiya FIXED_V8_BASELINE olaraq yeniləndi/)
    ).toBeTruthy();
  });
});
