import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { AdaptiveEvolutionPanel } from "@/components/AdaptiveEvolutionPanel";

describe("AdaptiveEvolutionPanel Creative Playbook & Replication", () => {
  it("renders proven Playbook rules and cross-account replication queue items", () => {
    render(
      <AdaptiveEvolutionPanel
        evolution={null}
        creativePlaybook={{
          version: 2,
          matured_videos_at_refresh: 18,
          proven_rules: [
            {
              id: "rule_best_room",
              rule_text: "İlk kadrda qonaq otağı + interaktiv sual 1.7x baxış gətirir.",
              opener_type: "best_interior_question",
              pacing_profile: "fast",
              avg_lift: 1.7,
              accounts_validated: 2,
              sample_count: 5,
            },
          ],
          anti_patterns: [
            {
              rule_text: "Uzun 50s sakit girişdə baxış 0.6x düşür.",
              avg_lift: 0.6,
            },
          ],
          replication_queue: [
            {
              id: "rep-1",
              source_niche: "AFFORDABLE",
              target_niche: "GENERAL",
              status: "PENDING",
              blueprint_spec_summary: {
                concept_summary_az: "Qonaq otağı + qiymət sualı",
                source_lift: 1.85,
              },
            },
          ],
        }}
        recentRenders={[
          {
            id: "rv-1",
            version_num: 1,
            duration_seconds: 17,
            bina_id: "6712345",
            title: "Dəniz mənzərəli torpaq",
            ab_metadata: {
              target_account_handle: "@bakuestate.premium",
              explore_mode: "EXPLORE",
              creative_tags: {
                opener_type: "scenic_view",
                pacing_profile: "calm",
                has_visual_insert: true,
                has_interactive_cta: true,
                concept_summary_az: "Dəniz mənzərəsini önə çıxaran video.",
              },
              ai_video_usage: {
                credits_spent: 4000,
                budget_credits: 10000,
                clips_count: 1,
              },
            },
          },
        ]}
        publications={[]}
      />
    );

    expect(screen.getByText(/Kreativ Playbook/i)).toBeTruthy();
    expect(screen.getByText(/İlk kadrda qonaq otağı/i)).toBeTruthy();
    expect(screen.getAllByText(/1\.7x/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Çapraz Hesab Yoxlamaları/i)).toBeTruthy();
    expect(screen.getByText(/Qonaq otağı \+ qiymət sualı/i)).toBeTruthy();
    expect(screen.getByText(/Son Hazırlanan Videolar/i)).toBeTruthy();
    expect(screen.getByText(/Dəniz mənzərəsini önə çıxaran video\./i)).toBeTruthy();
    expect(screen.getByText(/Sakit temp/i)).toBeTruthy();
    expect(screen.getByText(/4,000 \/ 10,000 kredit/i)).toBeTruthy();
  });
});
