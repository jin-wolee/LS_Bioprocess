import { beforeAll, describe, expect, it } from "vitest";
import type { ExperimentReport } from "../../src/generated/experiment_report.schema";
import type { Metrics } from "../../src/generated/metrics.schema";
import { runOpenLoop } from "../../src/experiments/assembly/open_loop.ts";
import type { OpenLoopResult } from "../../src/experiments/assembly/open_loop.ts";
import { runLab } from "../../src/experiments/assembly/lab/run.ts";
import { ablate, parseArchitecture } from "../../src/record/architecture.ts";
import { labData } from "../support/lab_data.ts";
import { openLoopInput } from "../support/open_loop_setup.ts";
import { readJson } from "../support/paths.ts";
import { configOf } from "../support/scenarios.ts";

// Spec section 8, "Paired differences between two records", through the lab's own run of SC3: C and C with two_clocks off, three seeds. The per-seed cells come from the experiment runner, the second
// route to the same numbers (run_lab.test.ts); the differences are computed here from those cells. Structure only: no sign, size or order of a result is asserted.

const [PRESET, ABLATION] = ["c_context", "c_context_minus_two_clocks"] as const;
const SEEDS = [1009, 1103, 1259];
// 12 reactors over 8 days: the scripted feeds of the scenario (the first twelve reactors, days 3 and 4) stay inside the run
const SETTINGS = { reactor_count: 12, horizon_days: 8, production_days: 6 };

/** Every share of a cell by path, read by this test itself: an object with num, den and value. */
const sharesOf = (node: unknown, path = ""): [string, number | null][] => {
  if (!node || typeof node !== "object" || Array.isArray(node)) return [];
  if ("num" in node && "den" in node && "value" in node) return [[path, node.value as number | null]];
  return Object.entries(node).flatMap(([k, v]) => sharesOf(v, path === "" ? k : `${path}.${k}`));
};

/** A share of a cell as the report may use it: none where the denominator is zero, the type has no rate or no detector of the type could run (the cell then holds a ratio that means nothing). */
const usable = (cell: Metrics, metric: string): number | null => {
  const type = /^detection\.by_type\.([a-z_]+)\./.exec(metric)?.[1];
  const { by_type, not_modelled } = cell.metrics.detection;
  if (type && (not_modelled.includes(type) || !(by_type as unknown as Record<string, { evaluable: boolean }>)[type]?.evaluable)) return null;
  return new Map(sharesOf(cell.metrics)).get(metric) ?? null;
};

describe("runLab: the paired differences of C against C with two_clocks off on SC3", () => {
  let report: ExperimentReport;
  let cells: OpenLoopResult;
  beforeAll(async () => {
    const out = await runLab(labData(), { schema_version: "1", scenario: "sc03_feed_in_gap", settings: SETTINGS, architectures: [PRESET, ABLATION], seeds: SEEDS });
    if (!out.ok) throw new Error("the run was cancelled");
    report = out.report;
    const c = parseArchitecture(readJson("data", "scenarios", "architectures", "c_context.json"));
    cells = await runOpenLoop(openLoopInput(SEEDS, { scenario: configOf("sc03_feed_in_gap", { settings: SETTINGS }), architectures: [c, ablate(c, "two_clocks")] }));
  }, 60_000);

  it("Then the report has the one pair, C as the comparison and the ablation as the baseline, over the three seeds", () => {
    expect(report.paired_differences.map((p) => [p.comparison, p.baseline, p.unit, p.n_seeds])).toEqual([[PRESET, ABLATION, "percentage points", 3]]);
  });

  it("Then each seed has one truth log hash for both records, the hash of the second route, and no seed is left out for its hash or for a missing record", () => {
    expect(report.truth_log_hashes).toEqual(cells.outcomes.map((o) => ({ seed: o.seed, truth_log_hash: o.truth_log_hash })));
    const reasons = new Set(report.paired_differences.flatMap((p) => p.rows.flatMap((r) => r.excluded.map((e) => e.reason))));
    expect(reasons.has("truth_log_differs")).toBe(false);
    expect(reasons.has("seed_missing")).toBe(false);
  });

  it("Then the row of every share is the median, the lowest, the highest and the number of the differences 100 x (C - ablation) taken here seed by seed from the two cells", () => {
    const cellOf = (o: OpenLoopResult["outcomes"][number], id: string) => o.cells.find((c) => c.architecture === id) as Metrics;
    const metrics = [...new Set(cells.outcomes.flatMap((o) => sharesOf(cellOf(o, PRESET).metrics).map(([m]) => m)))];
    expect(metrics.length).toBeGreaterThan(20);
    let reported = 0;
    for (const metric of metrics) {
      const differences = cells.outcomes.flatMap((o) => {
        const [c, b] = [usable(cellOf(o, PRESET), metric), usable(cellOf(o, ABLATION), metric)];
        return c === null || b === null ? [] : [100 * (c - b)];
      }).sort((x, y) => x - y);
      const n = differences.length;
      // nearest rank over at most three values: the 5th percentile is the first, the median the value at rank ceil(n / 2), the 95th percentile the last
      const [lo, median, hi] = n === 0 ? [null, null, null] : [differences[0], differences[Math.ceil(n / 2) - 1], differences[n - 1]];
      expect(report.paired_differences[0]?.rows.find((r) => r.metric === metric), metric).toMatchObject({ status: n === 0 ? "no_valid_pair" : "reported", n_pairs: n, lo, median, hi });
      if (n > 0) reported += 1;
    }
    expect(reported).toBeGreaterThan(15);
  });

  it("Then on every row a seed left out is in one item only, and n_pairs and the seeds of the items add up to the three seeds", () => {
    for (const r of report.paired_differences[0]?.rows ?? []) {
      const seeds = r.excluded.flatMap((e) => e.seeds);
      expect([r.metric, new Set(seeds).size, r.n_pairs + seeds.length]).toEqual([r.metric, seeds.length, 3]);
    }
  });

  it("Then the metric the flag is about has three pairs, and the hold-time figures, which the ablation cannot state, have none", () => {
    const row = (metric: string) => report.paired_differences[0]?.rows.find((r) => r.metric === metric);
    expect(row("alignment_error.context_mismatch")).toMatchObject({ status: "reported", n_pairs: 3 });
    expect(row("hold_limit.rejected")).toMatchObject({ status: "no_valid_pair", n_pairs: 0, median: null });
  });

  it("Then the shares of holding time, turnaround and utilisation, truth quantities, differ by 0 at every seed", () => {
    const truth = report.paired_differences[0]?.rows.filter((r) => /^(holding_time|turnaround|utilisation)\./.test(r.metric)) ?? [];
    expect(truth.length).toBeGreaterThan(5);
    for (const r of truth) expect([r.n_pairs, r.lo, r.median, r.hi], r.metric).toEqual([3, 0, 0, 0]);
  });
});
