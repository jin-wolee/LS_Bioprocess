import { describe, expect, it } from "vitest";
import { pairedDifferences } from "../../src/experiments/assembly/paired_differences.ts";
import type { PairRecord } from "../../src/experiments/assembly/paired_differences.ts";
import type { OpenLoopResult } from "../../src/experiments/assembly/open_loop.ts";
import { buildReport } from "../../src/experiments/assembly/report.ts";
import { runSeed } from "../../src/experiments/assembly/run_seed.ts";
import type { Metrics } from "../../src/generated/metrics.schema";
import { makeEvalAjv, validates } from "../support/eval_schemas.ts";
import { seedInput } from "../support/eval_fixture.ts";

// Spec section 8, "Paired differences between two records": two records of a report are compared seed by seed, because the same seed gives every record the same truth run. Every expected number is
// typed by hand from the shares given; part 1 pairs hand-made records, part 2 goes through the report on cells whose shares are set by hand.

const M = "exact_reconstruction";
type Value = PairRecord["seeds"] extends ReadonlyMap<number, { shares: ReadonlyMap<string, infer V> }> ? V : never;

/** A record with one metric: per seed its value (a share, or why there is none); the truth hash of a seed is `h<seed>` unless given. */
const record = (id: string, values: Record<number, Value>, hashes: Record<number, string> = {}): PairRecord => ({
  id,
  seeds: new Map(Object.entries(values).map(([seed, v]) => [Number(seed), { truth_log_hash: hashes[Number(seed)] ?? `h${seed}`, shares: new Map([[M, v]]) }])),
});
/** The one row of the one pair of a preset P and its ablation: the comparison is P, the baseline P with a flag off. */
const rowOf = (baseline: PairRecord, comparison: PairRecord, seeds = [1, 2, 3]) => {
  const [pair, ...more] = pairedDifferences([comparison, baseline], "P", seeds);
  expect([pair?.comparison, pair?.baseline, more.length, pair?.rows.length]).toEqual(["P", "P_minus_x", 0, 1]);
  return pair?.rows[0];
};
const BASE = { 1: 0.1, 2: 0.2, 3: 0.9 };
const COMP = { 1: 0.2, 2: 0.9, 3: 0.9 };

describe("Paired differences: the median of the differences, not the difference of the medians", () => {
  it("Given the baseline 10, 20, 90 % and the comparison 20, 90, 90 % Then the differences are +10, +70, 0 and the median is +10 percentage points (the medians differ by 70)", () => {
    const row = rowOf(record("P_minus_x", BASE), record("P", COMP));
    expect(row?.median).toBeCloseTo(10, 9);
    expect(row?.lo).toBeCloseTo(0, 9); // nearest rank over 0, 10, 70: the 5th percentile is the first value, the 95th the last, so the three numbers of the row are the three differences
    expect(row?.hi).toBeCloseTo(70, 9);
    expect(row).toMatchObject({ metric: M, status: "reported", n_pairs: 3, excluded: [], reason: null });
  });

  it("Given a comparison below its baseline (30 % against 50 %) Then the difference is -20 percentage points, not -40 % and not +20", () => {
    const row = rowOf(record("P_minus_x", { 1: 0.5 }), record("P", { 1: 0.3 }), [1]);
    expect(row?.median).toBeCloseTo(-20, 9);
    expect(row?.lo).toBeCloseTo(-20, 9);
    expect(row?.hi).toBeCloseTo(-20, 9);
  });
});

describe("Paired differences: a seed is left out with its reason", () => {
  it("Given seed 2 missing in the baseline Then two pairs are left (+10 and 0), and seed 2 is listed with the record that lacks it", () => {
    const row = rowOf(record("P_minus_x", { 1: 0.1, 3: 0.9 }), record("P", COMP));
    expect(row).toMatchObject({ status: "reported", n_pairs: 2, excluded: [{ reason: "seed_missing", records: ["P_minus_x"], seeds: [2] }] });
    expect(row?.median).toBeCloseTo(0, 9); // nearest rank over 0 and 10: the first
    expect(row?.hi).toBeCloseTo(10, 9);
  });

  it("Given seed 2 with another truth log hash in one record Then the seed is no pair, although both records have a value", () => {
    const row = rowOf(record("P_minus_x", BASE), record("P", COMP, { 2: "another truth run" }));
    expect(row).toMatchObject({ status: "reported", n_pairs: 2, excluded: [{ reason: "truth_log_differs", records: ["P", "P_minus_x"], seeds: [2] }] });
    expect(row?.hi).toBeCloseTo(10, 9); // the +70 of seed 2 is not in the spread
  });

  it.each(["not_modelled", "not_applicable", "not_evaluable", "none_occurred"] as const)("Given %s in one record at seed 2 Then the seed is left out with that reason and that record", (why) => {
    expect(rowOf(record("P_minus_x", { ...BASE, 2: why }), record("P", COMP))).toMatchObject({ n_pairs: 2, excluded: [{ reason: why, records: ["P_minus_x"], seeds: [2] }] });
    expect(rowOf(record("P_minus_x", BASE), record("P", { ...COMP, 2: why }))).toMatchObject({ n_pairs: 2, excluded: [{ reason: why, records: ["P"], seeds: [2] }] });
  });

  it("Given a different reason in each record Then the first of the spec's order is given, with its record (not evaluable before a zero denominator)", () => {
    const row = rowOf(record("P_minus_x", { ...BASE, 2: "not_evaluable" }), record("P", { ...COMP, 2: "none_occurred" }));
    expect(row?.excluded).toEqual([{ reason: "not_evaluable", records: ["P_minus_x"], seeds: [2] }]);
  });

  it("Given a metric the baseline cannot evaluate at any seed Then the row has no number (not 0), the status no_valid_pair and the reason in words", () => {
    const row = rowOf(record("P_minus_x", { 1: "not_evaluable", 2: "not_evaluable", 3: "not_evaluable" }), record("P", COMP));
    expect(row).toEqual({
      metric: M, status: "no_valid_pair", n_pairs: 0, median: null, lo: null, hi: null,
      excluded: [{ reason: "not_evaluable", records: ["P_minus_x"], seeds: [1, 2, 3] }],
      reason: "no valid pair: a record cannot evaluate the metric",
    });
  });
});

describe("Paired differences: the seeds left out are grouped by reason and records, in a fixed order", () => {
  // seed 8 is the one pair (20 % against 10 %); every other seed is left out, seeds 3 and 7 for the same reason in the same record
  const none = "none_occurred" as const;
  const ablation = record("P_minus_x", { 1: none, 2: none, 3: 0.1, 4: "not_evaluable", 5: 0.1, 6: 0.1, 7: 0.1, 8: 0.1 }, { 5: "another truth run" });
  const preset = record("P", { 1: 0.2, 2: none, 3: none, 4: 0.2, 5: 0.2, 7: none, 8: 0.2 });
  const rowIn = (run: PairRecord[]) => pairedDifferences(run, "P", [7, 8, 6, 5, 4, 3, 2, 1])[0]?.rows[0];

  it("Given the seeds in any order Then the items follow the reasons of the spec, then the records in the order of the run spec, and the seeds of an item ascend", () => {
    const row = rowIn([preset, ablation]);
    expect(row?.excluded).toEqual([
      { reason: "seed_missing", records: ["P"], seeds: [6] },
      { reason: "truth_log_differs", records: ["P", "P_minus_x"], seeds: [5] },
      { reason: "not_evaluable", records: ["P_minus_x"], seeds: [4] },
      { reason: "none_occurred", records: ["P"], seeds: [3, 7] },
      { reason: "none_occurred", records: ["P", "P_minus_x"], seeds: [2] },
      { reason: "none_occurred", records: ["P_minus_x"], seeds: [1] },
    ]);
    expect(row?.n_pairs).toBe(1);
    expect(row?.median).toBeCloseTo(10, 9);
  });

  it("Given the ablation before its preset in the run spec Then the records stand in that order, and the comparison is still the preset (+10)", () => {
    const row = rowIn([ablation, preset]);
    expect(row?.excluded.filter((e) => e.reason === "none_occurred" || e.reason === "truth_log_differs")).toEqual([
      { reason: "truth_log_differs", records: ["P_minus_x", "P"], seeds: [5] },
      { reason: "none_occurred", records: ["P_minus_x"], seeds: [1] },
      { reason: "none_occurred", records: ["P_minus_x", "P"], seeds: [2] },
      { reason: "none_occurred", records: ["P"], seeds: [3, 7] },
    ]);
    expect(row?.median).toBeCloseTo(10, 9);
  });

  it("Given no valid pair for two reasons Then the reason in words names both, in the same order", () => {
    const row = rowOf(record("P_minus_x", { 1: none, 2: "not_evaluable" }), record("P", { 1: 0.2, 2: 0.2 }), [1, 2]);
    expect(row?.reason).toBe("no valid pair: a record cannot evaluate the metric; the denominator is zero in a record");
  });
});

describe("Paired differences: which records are paired", () => {
  const pairs = (ids: string[], preset = "P") => pairedDifferences(ids.map((id) => record(id, BASE)), preset, [1, 2, 3]).map((p) => [p.comparison, p.baseline]);

  it("Given a preset and its ablation, in either order Then the preset is the comparison and the ablation the baseline", () => {
    expect(pairs(["P", "P_minus_x"])).toEqual([["P", "P_minus_x"]]);
    expect(pairs(["P_minus_x", "P"])).toEqual([["P", "P_minus_x"]]);
  });

  it("Given several presets Then each later one is compared with the first of the run spec", () => {
    expect(pairs(["A", "B", "P"])).toEqual([["B", "A"], ["P", "A"]]);
  });

  it("Given presets and two ablations Then both rules hold, each ablation against its preset", () => {
    expect(pairs(["A", "P", "P_minus_x", "P_minus_y"])).toEqual([["P", "A"], ["P", "P_minus_x"], ["P", "P_minus_y"]]);
  });

  it("Given an ablation without its preset Then it is one of the other architectures", () => {
    expect(pairs(["A", "P_minus_x"])).toEqual([["P_minus_x", "A"]]);
  });

  it("Given one architecture Then there is no pair", () => {
    expect(pairs(["P"])).toEqual([]);
  });
});

// ---- Through the report: C (the preset) and C with a flag off, three seeds, the shares of `cells` set by hand ----

const hand = runSeed({ ...seedInput(), with_hold_limit: true });
const share = (num: number, den: number) => ({ num, den, denominator: "all analysis requests", value: den === 0 ? null : num / den });
const HASH = "0".repeat(64);
const cell = (id: string, seed: number, percent: number, evaluable: boolean): Metrics => {
  const c = structuredClone(hand.cells.find((x) => x.architecture === "C") as Metrics);
  c.architecture = id;
  c.seed = seed;
  c.metrics.exact_reconstruction = share(percent, 100);
  // a type whose detector cannot run still has a ratio in the cell (0 of 3): the report reads "not evaluable", and so must the pair
  c.metrics.detection.by_type.lost_rerun = { evaluable, reason: evaluable ? null : "no audit trail", realised: 3, recall: share(evaluable ? 3 : 0, 3), precision: "not applicable", false_alarm: "not applicable", by_detector: {} };
  return c;
};
const result = (unevaluable: number[]): OpenLoopResult => ({
  scenario_id: "hand", engine_version: "0.1.0", seeds: [1, 2, 3], review: { timing: "next_shift_start", reject_also: [] },
  outcomes: [[1, 20, 10], [2, 90, 20], [3, 90, 90]].map(([seed, comparison, baseline]) => ({
    seed: seed as number, truth_log_hash: HASH, key_text: "{}",
    cells: [cell("C", seed as number, comparison as number, true), cell("C_minus_audit_trail", seed as number, baseline as number, !unevaluable.includes(seed as number))],
    hold_limit: { C: hand.hold_limit.C ?? null, C_minus_audit_trail: null },
  })),
});
const build = (unevaluable: number[] = []) => buildReport(result(unevaluable), { experiment_id: "hand", min_seeds: 20, ablations_of: "C" });

describe("Paired differences in the report (hand-set cells)", () => {
  const report = build([1, 2, 3]);
  const row = (metric: string, from = report) => from.paired_differences[0]?.rows.find((r) => r.metric === metric);

  it("Given 20, 90, 90 % under C and 10, 20, 90 % without the flag Then the report has one pair in percentage points with the median +10, while its own medians differ by 70", () => {
    expect(report.paired_differences.map((p) => [p.comparison, p.baseline, p.unit, p.n_seeds])).toEqual([["C", "C_minus_audit_trail", "percentage points", 3]]);
    expect(row(M)?.median).toBeCloseTo(10, 9);
    expect(report.architectures.map((a) => a.rows.find((r) => r.metric === M)?.median)).toEqual([0.9, 0.2]);
  });

  it("Given a recall the ablation cannot evaluate in any seed Then the pair has no number and says so, although the cell holds the ratio 0 of 3", () => {
    expect(row("detection.by_type.lost_rerun.recall")).toMatchObject({ status: "no_valid_pair", n_pairs: 0, median: null, lo: null, hi: null, reason: "no valid pair: a record cannot evaluate the metric" });
  });

  it("Given a recall the ablation cannot evaluate at seed 2 only Then two pairs are left and seed 2 is listed", () => {
    expect(row("detection.by_type.lost_rerun.recall", build([2]))).toMatchObject({ status: "reported", n_pairs: 2, median: 0, excluded: [{ reason: "not_evaluable", records: ["C_minus_audit_trail"], seeds: [2] }] });
  });

  it("Given a rate that no record has (the precision of an evidence check) Then its row says not applicable, with no number", () => {
    expect(row("detection.by_type.lost_rerun.precision")).toMatchObject({ status: "no_valid_pair", median: null, excluded: [{ reason: "not_applicable", records: ["C", "C_minus_audit_trail"], seeds: [1, 2, 3] }] });
  });

  it("Given a hold-time figure that only C has Then the three rows have no valid pair: not evaluable in the ablation", () => {
    for (const metric of ["hold_limit.rejected", "hold_limit.exact_reconstruction_limit_lifted", "hold_limit.availability_limit_lifted"]) {
      expect(row(metric), metric).toMatchObject({ status: "no_valid_pair", n_pairs: 0, median: null, excluded: [{ reason: "not_evaluable", records: ["C_minus_audit_trail"], seeds: [1, 2, 3] }] });
    }
  });

  it("Then only shares are paired: no row for a time in seconds or a count", () => {
    const metrics = report.paired_differences[0]?.rows.map((r) => r.metric) ?? [];
    expect(metrics).toContain("holding_time.started");
    expect(metrics.filter((m) => /_s$|\.realised$|\.by_detector\./.test(m))).toEqual([]);
  });

  it("Then on every row a seed left out is in one item only, and n_pairs and the seeds of the items add up to the seeds of the report", () => {
    for (const r of build([2]).paired_differences[0]?.rows ?? []) {
      const seeds = r.excluded.flatMap((e) => e.seeds);
      expect([r.metric, new Set(seeds).size, r.n_pairs + seeds.length]).toEqual([r.metric, seeds.length, 3]);
    }
  });

  it("Then the report validates against data/schemas/experiment_report.schema.json, and a row that gives a zero for no valid pair does not", () => {
    const ajv = makeEvalAjv();
    expect(validates(ajv, "experiment_report", report), JSON.stringify(ajv.errors)).toBe(true);
    const zero = structuredClone(report);
    Object.assign(zero.paired_differences[0]?.rows.find((r) => r.status === "no_valid_pair") as object, { median: 0 });
    expect(validates(ajv, "experiment_report", zero)).toBe(false);
  });
});
