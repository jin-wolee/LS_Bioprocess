import { describe, expect, it } from "vitest";
import { recordViewOf } from "../../src/experiments/assembly/lab/record_view.ts";
import { architecturesNamed, labSeed } from "../../src/experiments/assembly/lab/seed_setup.ts";
import type { RunSpec } from "../../src/experiments/assembly/lab/spec.ts";
import type { RecordedDataset } from "../../src/record/types.ts";
import { runSeed } from "../../src/experiments/assembly/run_seed.ts";
import { labData } from "../support/lab_data.ts";

// S4 batch 6 (docs/design/lab_ui.md section 27, item 3): a sample with no unit in the record tables. A pool sample has no unit and no batch in every architecture (data_model 17.1, spec 12.2 rule R4), and
// the table of the page shows the null as it shows every null cell; the guard that threw on it (S4 batch 2b) is gone. The sample is the pool sample P1-S1 of SC10, drawn on the morning of day 15.

const data = labData();
const spec: RunSpec = { schema_version: "1", scenario: "sc10_pool_genealogy", settings: {}, architectures: ["a_manual", "c_context"], seeds: [1] };
const DAY15_0845 = 15 * 86400 + 8 * 3600 + 45 * 60;
const DAY15_0915 = 15 * 86400 + 9 * 3600 + 15 * 60;

describe("recordViewOf with a pool sample", () => {
  const { input } = labSeed(data, spec, 1, architecturesNamed(data, spec.architectures));
  const out = runSeed(input);

  it("Given C Then the pool sample is a row with no unit, no batch and no plan, drawn on the morning of day 15, and the routine samples keep their unit", () => {
    const view = recordViewOf(out.datasets.c_context as RecordedDataset, []);
    const pool = view.samples.find((s) => s.sample_id === "P1-S1");
    expect(pool).toMatchObject({ sample_id: "P1-S1", unit_id: null, batch_id: null, planned_at: null });
    expect(pool?.sampled_at).toBeGreaterThanOrEqual(DAY15_0845);
    expect(pool?.sampled_at).toBeLessThanOrEqual(DAY15_0915);
    expect(view.samples.filter((s) => s.sample_id.startsWith("P"))).toHaveLength(3); // P1-S1, P2-S1, P3-S1
    expect(view.samples.find((s) => s.sample_id.startsWith("U"))?.unit_id).toMatch(/^U\d\d$/);
  });

  it("Given C Then the two results of the pool sample are in the results table, the titer and the SEC share", () => {
    const view = recordViewOf(out.datasets.c_context as RecordedDataset, []);
    expect(view.results.filter((r) => r.request_id === "P1-S1").map((r) => r.analyte).sort()).toEqual(["sec_hmw", "titer"]);
  });

  it("Given A (no second clock) Then the pool sample row has no instant either, and the view does not throw", () => {
    const view = recordViewOf(out.datasets.a_manual as RecordedDataset, []);
    expect(view.samples.find((s) => s.sample_id === "P1-S1")).toMatchObject({ unit_id: null, batch_id: null, sampled_at: null });
  });
});
