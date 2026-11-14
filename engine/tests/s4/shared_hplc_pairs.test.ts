import { describe, expect, it } from "vitest";
import type { SharedHplcCaseResult } from "../../src/experiments/assembly/shared_hplc.ts";
import { pairsOf } from "../../src/experiments/assembly/shared_hplc_pairs.ts";
import type { ScenarioConfig } from "../../src/scenario.ts";

// S4 batch 7b1, review findings AE-9 and FK-8 (spec 12.5): the pairs of SC15, the cases that sweep the same inputs under FIFO and under method_grouping. For each pair: in how many of the seeds run the HPLC
// schedules differ, and the per-seed paired difference (method_grouping minus FIFO) of the 90th percentile of the hold time by method and of the changeovers per staffed day, as median and spread over the seeds
// where both are defined (the nearest-rank quantile of the report: 5th, 50th and 95th). Every expected value is typed by hand from the cells below; nothing is read off the code.
//
//   Five seeds. FIFO titer p90 100, 200, 300, 400, 500 s against 90, 200, 330, 380, none: differences -10, 0, 30, -20, none: sorted -20, -10, 0, 30: median (rank 2) -10, spread -20 to 30, 4 of 5 defined.
//   SEC p90 1000..1400 against 800, 1100, 1000, 1500, 1400: differences -200, 0, -200, 200, 0: sorted -200, -200, 0, 0, 200: median (rank 3) 0, spread -200 to 200, 5 of 5.
//   Changeovers per staffed day 0.5 each against 0.25, 0.25, 0.5, 0.25, 0.25: differences -0.25, -0.25, 0, -0.25, -0.25: median (rank 3 of sorted) -0.25, spread -0.25 to 0, 5 of 5.
//   Schedules a b c d e against a x c y e: they differ in 2 of 5 seeds.

const SEEDS = [11, 12, 13, 14, 15];
const A030 = (value: number) => ({ value, unit: "s", ref: "A030" });
const SETUP = "profile.hplc_titer_sec.setup_s";
const cell = (seed: number, titer: number | null, sec: number | null, changeovers: number, schedule: string) => ({
  seed,
  schedule,
  metrics: { hold_time: { protein_a_titer: { p90_s: titer }, sec_purity: { p90_s: sec } }, changeovers: { num: changeovers * 20, den: 20, value: changeovers } },
});
const result = (case_id: string, policy: string, setup: number, cells: ReturnType<typeof cell>[]): SharedHplcCaseResult =>
  ({ case: { config: { case_id, scenario: "s", policy, policy_ref: "A035", set: { [SETUP]: A030(setup) } }, scenario: { scenario_id: "s" } as ScenarioConfig }, cells } as unknown as SharedHplcCaseResult);

const FIFO = result("fifo_60", "fifo", 3600, [cell(11, 100, 1000, 0.5, "a"), cell(12, 200, 1100, 0.5, "b"), cell(13, 300, 1200, 0.5, "c"), cell(14, 400, 1300, 0.5, "d"), cell(15, 500, 1400, 0.5, "e")]);
const GROUPING = result("grouping_60", "method_grouping", 3600, [cell(11, 90, 800, 0.25, "a"), cell(12, 200, 1100, 0.25, "x"), cell(13, 330, 1000, 0.5, "c"), cell(14, 380, 1500, 0.25, "y"), cell(15, null, 1400, 0.25, "e")]);
const OTHER_FIFO = result("fifo_30", "fifo", 1800, FIFO.cells.map((c) => ({ ...c })) as never);
const OTHER_GROUPING = result("grouping_30", "method_grouping", 1800, GROUPING.cells.map((c) => ({ ...c })) as never);
const LONE = result("fifo_120", "fifo", 7200, FIFO.cells.map((c) => ({ ...c })) as never);

describe("SC15 pairs: FIFO against method_grouping at the same swept inputs", () => {
  const pairs = pairsOf({ engine_version: "x", seeds: SEEDS, cases: [FIFO, OTHER_FIFO, LONE, GROUPING, OTHER_GROUPING] });

  it("Given two FIFO and two method_grouping cases that sweep the same inputs, and one FIFO case with no partner When the pairs are made Then there are two pairs, in the order of the method_grouping cases, and the lone case is in none", () => {
    expect(pairs.map((p) => [p.fifo_case_id, p.grouping_case_id])).toEqual([["fifo_60", "grouping_60"], ["fifo_30", "grouping_30"]]);
  });

  it("Given the pair at 3600 s Then it names the shared swept input with its ledger id and states that the schedules differ in 2 of the 5 seeds run", () => {
    const pair = pairs[0] as NonNullable<(typeof pairs)[number]>;
    expect(pair.inputs).toEqual([{ name: SETUP, value: 3600, unit: "s", ref: "A030" }]);
    expect(pair.schedules_differ).toEqual({ count: 2, of: 5 });
  });

  it("Given the pair at 3600 s Then the paired differences are the typed ones: titer -10 (-20 to 30, 4 of 5 defined), SEC 0 (-200 to 200, 5 of 5), changeovers -0.25 (-0.25 to 0, 5 of 5)", () => {
    expect((pairs[0] as NonNullable<(typeof pairs)[number]>).rows).toEqual([
      { metric: "hold_time.protein_a_titer.p90_s", n_seeds: 5, n_defined: 4, median: -10, lo: -20, hi: 30 },
      { metric: "hold_time.sec_purity.p90_s", n_seeds: 5, n_defined: 5, median: 0, lo: -200, hi: 200 },
      { metric: "changeovers", n_seeds: 5, n_defined: 5, median: -0.25, lo: -0.25, hi: 0 },
    ]);
  });

  it("Given a result with no method_grouping case Then there is no pair: nothing is paired by position or by name", () => {
    expect(pairsOf({ engine_version: "x", seeds: SEEDS, cases: [FIFO, LONE] })).toEqual([]);
  });

  it("Given the same schedules in every seed Then the count is 0 of the seeds run: a stated zero, not an absent count", () => {
    const same = result("g", "method_grouping", 3600, FIFO.cells.map((c) => ({ ...c })) as never);
    expect(pairsOf({ engine_version: "x", seeds: SEEDS, cases: [FIFO, same] })[0]?.schedules_differ).toEqual({ count: 0, of: 5 });
  });
});
