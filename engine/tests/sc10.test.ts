import { beforeAll, describe, expect, it } from "vitest";
import { INTERVAL_TEXT } from "../src/evaluate/aggregate.ts";
import { runPoolGenealogy } from "../src/experiments/assembly/pool_genealogy.ts";
import type { PoolGenealogyResult } from "../src/experiments/assembly/pool_genealogy.ts";
import { buildPoolGenealogyReport } from "../src/experiments/assembly/pool_genealogy_report.ts";
import { loadSc10, SC10_SCENARIO } from "./support/sc10.ts";

// SC10 Pool genealogy (spec 12.5 and 12.2 rule R8; data/scenarios/sc10_pool_genealogy.json): eight reactors in two cohorts two days apart, an all-in-one beside the HPLC `hplc_titer_sec`, a downstream block
// whose three pools merge cycles of two batches each, run through A, B, C and the eleven one-flag-off ablations of C. The metric is "lineage-query exact reconstruction of pool samples": a pool sample is exact
// when the origin set the record reaches equals the truth origin set and the record holds a result for every analyte the truth measured.
//
// The expected cells below are typed by hand from the plan of the scenario file before the first run (S4 batch 4). The plan: the first cohort U01 to U04 is harvested on day 14 (344 h, 344.25 h, 344.5 h,
// 344.75 h); each harvest is split over two cycles C-<batch>-1 and C-<batch>-2. P1 = {C-B-U01-1, C-B-U01-2, C-B-U02-1}, P2 = {C-B-U02-2, C-B-U03-1}, P3 = {C-B-U03-2, C-B-U04-1, C-B-U04-2}, so the truth
// origin of P1-S1 is {B-U01, B-U02}, of P2-S1 {B-U02, B-U03} and of P3-S1 {B-U03, B-U04}: three pool samples, two origin batches each, and B-U02 and B-U03 feed two pools (many-to-many). The pools are formed
// the next morning (368.25 h, 368.5 h, 368.75 h; the eluates are held overnight) and sampled 30 min later (368.75 h, 369 h, 369.25 h). Each pool sample is measured for `titer` and `sec_hmw`. The horizon is
// 19 d = 456 h, so no pool result comes after it.
// By the rules (not by the run): the edges of the four derivation relations exist only with `derivation_links`, so with it off (A, B, C minus the flag) no origin is reachable and every sample is in the share
// no origin. With it on, the pool sample, its request and its results are recorded in every architecture and the edges are complete, so every ablation of C other than `derivation_links` reaches the origin of C.
// The cell does not depend on the seed: it is a consequence of the plan and the flags, not a stochastic comparison. The seeds below are test-only values, not a seed list of an experiment.

const SEEDS = [31, 32, 33];
const NONE = { no_origin: 0, extra_origin: 0, partial: 0, result_missing: 0 };
/** C: 3 of 3 pool samples exact, no share above 0, no pool result after the horizon. */
const C_CELL = { exact: 3, total: 3, denominator: "all pool samples drawn", shares: NONE, after_horizon: 0 };
/** A, B and C minus derivation_links: 0 of 3 exact, all three in no origin. */
const NO_EDGE_CELL = { exact: 0, total: 3, denominator: "all pool samples drawn", shares: { ...NONE, no_origin: 3 }, after_horizon: 0 };
const TRUTH_ORIGIN: [string, string[]][] = [["P1-S1", ["B-U01", "B-U02"]], ["P2-S1", ["B-U02", "B-U03"]], ["P3-S1", ["B-U03", "B-U04"]]];
const IDS = [
  "a_manual", "b_lims_lite", "c_context", "c_context_minus_system_issued_id", "c_context_minus_two_clocks", "c_context_minus_available_at", "c_context_minus_instrument_state_snapshot",
  "c_context_minus_append_only_versions", "c_context_minus_write_time_keys", "c_context_minus_ingest_idempotency", "c_context_minus_audit_trail", "c_context_minus_material_lot_links",
  "c_context_minus_equipment_links", "c_context_minus_derivation_links",
];
const WITHOUT_EDGES = ["a_manual", "b_lims_lite", "c_context_minus_derivation_links"];

let result: PoolGenealogyResult;
const cellsOf = (id: string) => result.outcomes.map((o) => o.cells[result.architectures.indexOf(id)]);

beforeAll(async () => {
  result = await runPoolGenealogy(loadSc10(SEEDS));
}, 240_000);

describe("SC10 Pool genealogy: the scenario and its truth", () => {
  it("Given the scenario file When it is run Then it is the downstream block of the plan, on the fleet of an all-in-one and the shared HPLC, in the order of the 14 architectures", () => {
    expect(result.scenario_id).toBe(SC10_SCENARIO);
    expect(result.architectures).toEqual(IDS);
    expect(result.seeds).toEqual(SEEDS);
  });

  it("Given the truth log of each seed When the pool samples are read Then P1-S1 comes from {B-U01, B-U02}, P2-S1 from {B-U02, B-U03} and P3-S1 from {B-U03, B-U04}, and each was measured for titer and sec_hmw", () => {
    for (const o of result.outcomes) {
      expect(o.truth.samples.map((s) => [s.sample_id, s.origin])).toEqual(TRUTH_ORIGIN);
      for (const s of o.truth.samples) expect(s.results.map((r) => r.analyte).sort()).toEqual(["sec_hmw", "titer"]);
      expect(o.truth.horizon_s).toBe(19 * 86400);
    }
  });

  it("Given the truth log of each seed Then every pool result is measured after the draw of its sample (368.75 h, 369 h, 369.25 h) and before the horizon of 456 h", () => {
    const drawn = [368.75, 369, 369.25].map((h) => Math.round(h * 3600));
    for (const o of result.outcomes) {
      o.truth.samples.forEach((s, i) => s.results.forEach((r) => expect(r.measured_at).toBeGreaterThan(drawn[i] as number)));
      expect(Math.max(...o.truth.samples.flatMap((s) => s.results.map((r) => r.measured_at)))).toBeLessThanOrEqual(o.truth.horizon_s);
    }
  });
});

describe("SC10 Pool genealogy: the metric by architecture", () => {
  it("Given architecture C (derivation_links on) When the metric is read in every seed Then 3 of 3 pool samples are exact and every share is 0", () => {
    expect(cellsOf("c_context")).toEqual(SEEDS.map(() => C_CELL));
  });

  it("Given A, B and C minus derivation_links (no derivation edge) When the metric is read in every seed Then 0 of 3 are exact and all three samples are in the share no origin", () => {
    for (const id of WITHOUT_EDGES) expect(cellsOf(id), id).toEqual(SEEDS.map(() => NO_EDGE_CELL));
  });

  it("Given each other ablation of C (the edges are complete and the pool rows are written in every architecture) When the metric is read Then the cell is the one of C", () => {
    for (const id of IDS.filter((i) => i.startsWith("c_context_minus_") && !WITHOUT_EDGES.includes(i))) expect(cellsOf(id), id).toEqual(SEEDS.map(() => C_CELL));
  });

  it("Given one truth run per seed Then each seed has its own truth log hash (the runner read it before the first architecture and again after the last, and stops if they differ)", () => {
    expect(result.outcomes.every((o) => /^[0-9a-f]{64}$/.test(o.truth_log_hash))).toBe(true);
    expect(new Set(result.outcomes.map((o) => o.truth_log_hash)).size).toBe(SEEDS.length);
  });
});

describe("SC10 Pool genealogy: the report", () => {
  const report = () => buildPoolGenealogyReport(result, { min_seeds: 20, ablations_of: "c_context" });
  const row = (id: string, metric: string) => report().architectures.find((a) => a.id === id)?.table.rows.find((r) => r.metric === metric);

  it("Given the result When the report is built Then it has one table per architecture with the seed count, the spread named as a spread and the seed minimum of A103 it does or does not reach", () => {
    const r = report();
    expect(r.architectures.map((a) => [a.id, a.role, a.ablated_flag])).toEqual(IDS.map((id) => [id, id.includes("_minus_") ? "ablation" : "preset", id.includes("_minus_") ? id.slice("c_context_minus_".length) : null]));
    expect(r.n_seeds).toBe(3);
    expect(r.min_seeds).toBe(20);
    expect(r.meets_min_seeds).toBe(false);
    expect(r.interval).toBe(INTERVAL_TEXT);
    expect(r.architectures.every((a) => a.table.n_seeds === 3)).toBe(true);
  });

  it("Given the cells of C and of A When the exact share and the share no origin are read Then the rows give the hand-typed values with the denominator printed (3 pool samples in every seed)", () => {
    expect(row("c_context", "exact")).toMatchObject({ n_seeds: 3, n_defined: 3, median: 1, lo: 1, hi: 1 });
    expect(row("c_context", "shares.no_origin")).toMatchObject({ median: 0 });
    expect(row("a_manual", "exact")).toMatchObject({ n_seeds: 3, n_defined: 3, median: 0, lo: 0, hi: 0 });
    expect(row("a_manual", "shares.no_origin")).toMatchObject({ median: 1, lo: 1, hi: 1 });
    const den = report().architectures[0]?.denominators.find((d) => d.metric === "exact");
    expect(den).toEqual({ metric: "exact", denominator: "all pool samples drawn", min: 3, median: 3, max: 3 });
  });

  it("Given the report Then it carries no rank and no composite score, and says it states a simulation of synthetic data (spec 8, anti-gaming rules 3 and 8)", () => {
    const text = JSON.stringify(report());
    expect(text).not.toMatch(/"(rank|score|composite|best|winner)[a-z_]*"/);
    expect(report().notes.join(" ")).toMatch(/synthetic/);
  });
});
