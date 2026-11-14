import { beforeAll, describe, expect, it } from "vitest";
import { runPoolGenealogy } from "../../src/experiments/assembly/pool_genealogy.ts";
import { buildPoolGenealogyReport } from "../../src/experiments/assembly/pool_genealogy_report.ts";
import { answerSharedHplc, poolOffer } from "../../src/experiments/assembly/lab/pool_report.ts";
import { readyOf } from "../../src/experiments/assembly/lab/ready.ts";
import { runLab } from "../../src/experiments/assembly/lab/run.ts";
import type { LabRun } from "../../src/experiments/assembly/lab/run.ts";
import { labData } from "../support/lab_data.ts";
import { makeEvalAjv, validates } from "../support/eval_schemas.ts";
import { loadSc10 } from "../support/sc10.ts";
import { POOL_CASES, POOL_SCENARIO, poolData } from "./pool_data.ts";

// S4 batch 6b (docs/design/lab_ui.md section 27, item 8): the lab's run on SC10 carries the SC10 report, and the `shared_hplc` request answers the SC15 report. Expected values are typed by hand, never read from the code
// under test: SC10 (spec 12.5, engine/tests/sc10.test.ts) has three pool samples P1-S1, P2-S1 and P3-S1, each from two batches; with derivation_links on (C) the lineage query returns the truth origin of all three
// (3 of 3 exact); without it (A, B, and C minus the flag) no origin is reachable (0 of 3 exact, all three in no origin); the other shares and the after-horizon count are 0. SC15 (sc15.test.ts): 3 SEC visits are
// asked of every seed (one per pool sample) and the changeovers are over 19 staffed days (horizon 19 d, every day staffed, A201).

const SEEDS = [31, 32];
const ARCHS = ["a_manual", "b_lims_lite", "c_context", "c_context_minus_derivation_links"];
const ajv = makeEvalAjv();

let run: Extract<LabRun, { ok: true }>;

beforeAll(async () => {
  const out = await runLab(poolData(), { schema_version: "1", scenario: POOL_SCENARIO, settings: {}, architectures: ARCHS, seeds: SEEDS });
  if (!out.ok) throw new Error("the run was cancelled");
  run = out;
}, 120_000);

describe("the lab run on SC10: the pool-genealogy report", () => {
  it("Given a run of SC10 over A, B, C and C minus derivation_links Then the result carries a report that validates against its schema, for the same scenario, seeds and records in the same order", () => {
    const report = run.pool_genealogy?.report;
    expect(report).toBeDefined();
    expect(validates(ajv, "pool_genealogy_report", report), JSON.stringify(ajv.errors)).toBe(true);
    expect([report?.scenario_id, report?.seeds, report?.architectures.map((a) => a.id)]).toEqual([POOL_SCENARIO, SEEDS, ARCHS]);
  });

  it("Given the hand-typed cells of SC10 When the rows of C are read Then 3 of 3 pool samples are exact in every seed, every other share and the after-horizon count are 0, and the denominator is the 3 pool samples drawn", () => {
    const c = run.pool_genealogy?.report.architectures.find((a) => a.id === "c_context");
    const row = (metric: string) => c?.table.rows.find((r) => r.metric === metric);
    expect(row("exact")).toMatchObject({ n_seeds: 2, n_defined: 2, median: 1, lo: 1, hi: 1 });
    for (const m of ["shares.no_origin", "shares.extra_origin", "shares.partial", "shares.result_missing", "after_horizon"]) expect(row(m), m).toMatchObject({ median: 0, lo: 0, hi: 0 });
    expect(c?.denominators.find((d) => d.metric === "exact")).toEqual({ metric: "exact", denominator: "all pool samples drawn", min: 3, median: 3, max: 3 });
  });

  it("Given A, B and C minus derivation_links (no derivation edge) When the rows are read Then 0 of 3 are exact and all three samples are in the share no origin, in every seed", () => {
    for (const id of ["a_manual", "b_lims_lite", "c_context_minus_derivation_links"]) {
      const t = run.pool_genealogy?.report.architectures.find((a) => a.id === id)?.table;
      const row = (metric: string) => t?.rows.find((r) => r.metric === metric);
      expect(row("exact"), id).toMatchObject({ median: 0, lo: 0, hi: 0 });
      expect(row("shares.no_origin"), id).toMatchObject({ median: 1, lo: 1, hi: 1 });
      for (const m of ["shares.extra_origin", "shares.partial", "shares.result_missing"]) expect(row(m), `${id} ${m}`).toMatchObject({ median: 0 });
    }
  });

  it("Given the same seeds and records When the experiment's own runner builds the report Then the lab's report is the same document (one loop, no second run, no second reading of the record)", async () => {
    const input = loadSc10(SEEDS);
    const report = buildPoolGenealogyReport(await runPoolGenealogy({ ...input, architectures: input.architectures.filter((a) => ARCHS.includes(a.id)) }), { min_seeds: 20, ablations_of: "c_context" });
    expect(run.pool_genealogy?.report).toEqual(report);
  }, 120_000);

  it("Given the result Then it prints the inputs of the pool block with their ledger ids (A230, A231, the plan A232 and A233, the delay A234), as the lineage view of a pool sample does", () => {
    expect(run.pool_genealogy?.inputs).toEqual([
      { name: "pool_titer_g_per_l", value: 20, unit: "g/L", ref: "A230" },
      { name: "pool_sec_hmw_pct", value: 1.3, unit: "%", ref: "A231" },
      { name: "cycles_in_plan", value: 8, unit: "cycles", ref: "A232" },
      { name: "pools_in_plan", value: 3, unit: "pools", ref: "A233" },
      { name: "pool_sample_delay", value: 30, unit: "min", ref: "A234" },
    ]);
  });

  it("Given a scenario with no downstream block Then the run carries no pool-genealogy report", async () => {
    const out = await runLab(labData(), { schema_version: "1", scenario: "sc03_feed_in_gap", settings: {}, architectures: ["a_manual"], seeds: [1] });
    expect(out.ok && out.pool_genealogy).toBeUndefined();
  }, 60_000);
});

describe("the shared_hplc request (SC15)", () => {
  it("Given the bundle with the SC15 config and one seed Then the answer is the report of the six cases in the order of the config, valid against its schema, and short of the seed minimum", () => {
    const out = answerSharedHplc(poolData(), { seeds: [31] });
    if (!out.ok) throw new Error(out.message);
    expect(validates(ajv, "shared_hplc_report", out.report), JSON.stringify(ajv.errors)).toBe(true);
    expect(out.report.cases.map((c) => c.case_id)).toEqual([...POOL_CASES]);
    expect([out.report.seeds, out.report.n_seeds, out.report.meets_min_seeds]).toEqual([[31], 1, false]);
  });

  it("Given the answer from one seed Then the three pairs are in it, each stating a count out of the 1 seed run (the request carries the pairs of the report as the experiment does)", () => {
    const out = answerSharedHplc(poolData(), { seeds: [31] });
    if (!out.ok) throw new Error(out.message);
    expect(out.report.pairs.map((p) => [p.fifo_case_id, p.grouping_case_id, p.schedules_differ.of])).toEqual([["fifo_setup_30min", "method_grouping_setup_30min", 1], ["fifo_setup_60min", "method_grouping_setup_60min", 1], ["fifo_setup_120min", "method_grouping_setup_120min", 1]]);
  });

  it("Given a case Then its inputs are the queue policy and A030 in seconds (the three setups of the sweep), and the denominators are the 3 SEC visits and the 19 staffed days of the hand count", () => {
    const out = answerSharedHplc(poolData(), { seeds: [31] });
    if (!out.ok) throw new Error(out.message);
    expect(out.report.cases.map((c) => c.inputs)).toEqual([
      ...["fifo", "method_grouping"].flatMap((policy) => [1800, 3600, 7200].map((s) => [{ name: "queue_policy", value: policy, unit: null, ref: "A035" }, { name: "profile.hplc_titer_sec.setup_s", value: s, unit: "s", ref: "A030" }])),
    ]);
    for (const c of out.report.cases) {
      expect(c.denominators.find((d) => d.metric === "hold_time.sec_purity.started"), c.case_id).toMatchObject({ min: 3, median: 3, max: 3 });
      expect(c.denominators.find((d) => d.metric === "changeovers"), c.case_id).toMatchObject({ min: 19, median: 19, max: 19 });
    }
  });

  it("Given the answer Then it prints the parameters of the shared profile that the cases do not sweep, each with its ledger id (the titer run A028, the SEC run A229, the injection A029), and not the swept A030", () => {
    const out = answerSharedHplc(poolData(), { seeds: [31] });
    if (!out.ok) throw new Error(out.message);
    expect(out.inputs).toEqual([
      { name: "service_s", value: 60, unit: "s", ref: "A028" },
      { name: "sec_service_s", value: 180, unit: "s", ref: "A229" },
      { name: "sample_volume_ul", value: 20, unit: "uL", ref: "A029" },
    ]);
  });

  it("Given a bundle with no SC15 config (a build that refuses the reports) Then the request is refused as invalid_spec and says that the build does not offer the report", () => {
    expect(answerSharedHplc(labData(), { seeds: [31] })).toEqual({ ok: false, code: "invalid_spec", message: "this build does not offer the shared-HPLC report" });
  });

  it.each([[[]], ["31"], [[31, 31]], [[20260101]], [[-1]], [undefined]])("Given the seeds %j Then the request is refused as invalid_spec under the rules of every seed list", (seeds) => {
    const out = answerSharedHplc(poolData(), { seeds });
    expect(out).toMatchObject({ ok: false, code: "invalid_spec" });
  });
});

describe("ready.pool", () => {
  it("Given the bundle with the SC15 config Then the offer names the scenario the cases run on and the six cases in config order", () => {
    expect(readyOf(poolData()).pool).toEqual({ scenario: POOL_SCENARIO, cases: [...POOL_CASES] });
    expect(poolOffer(poolData())).toEqual({ scenario: POOL_SCENARIO, cases: [...POOL_CASES] });
  });

  it("Given a bundle that refuses the reports Then ready.pool is null", () => {
    expect(readyOf(labData()).pool).toBeNull();
  });
});
