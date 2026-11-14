import { beforeAll, describe, expect, it } from "vitest";
import { INTERVAL_TEXT } from "../src/evaluate/aggregate.ts";
import { runSharedHplc } from "../src/experiments/assembly/shared_hplc.ts";
import type { SharedHplcResult } from "../src/experiments/assembly/shared_hplc.ts";
import { buildSharedHplcReport } from "../src/experiments/assembly/shared_hplc_report.ts";
import { runScenario } from "../src/run.ts";
import { readJson } from "./support/paths.ts";
import { loadSc15 } from "./support/sc15.ts";
import type { SharedHplcExperiment } from "./support/sc15.ts";

// SC15 Shared HPLC (spec 12.5; data/scenarios/experiments/sc15.json): what one HPLC costs when titer and SEC purity share it, on the run of SC10, under FIFO and method_grouping with the changeover A030 swept over
// 30, 60 and 120 min. The metrics are truth quantities (hold_time of the HPLC visit by method, changeovers per staffed day, setup share of the busy time, utilisation with and without setup), checked by hand on
// FX15 in engine/tests/s4/shared_hplc_metrics.test.ts. Structural relations only (spec 8, anti-gaming rule 8): that the config crosses the two policies with the three setups, that the sweep and the policy reach
// the L3 core, that the plant upstream of the HPLC is the same in every case, that each metric states its denominator and the denominators are the ones counted by hand. No value, sign or ordering of a
// metric is asserted: SC15 is reported and never gated.
//
// By hand, from data/scenarios/sc10_pool_genealogy.json: three pool samples, each visits the titer stage and then SEC, so 3 SEC visits are asked; every drawn sample (routine, from the reactors) and every pool
// sample visits the titer stage once, so the titer visits asked are the routine samples drawn plus 3; the horizon is 19 d and every day of the roster has a staffed window (A201), so 19 staffed days.

const POLICIES = ["fifo", "method_grouping"];
const SETUPS_S = [1800, 3600, 7200];
const SETUP = "profile.hplc_titer_sec.setup_s";

let experiment: SharedHplcExperiment;
let result: SharedHplcResult;

beforeAll(() => {
  experiment = loadSc15(readJson("data", "scenarios", "experiments", "sc15.json"));
  result = runSharedHplc(experiment.input);
}, 240_000);

describe("SC15 Shared HPLC: the experiment config and what the sweep changes", () => {
  it("Given the config When it is read Then it crosses the policies FIFO and method_grouping with A030 at 1800, 3600 and 7200 s (30, 60 and 120 min), over at least 20 neutral seeds", () => {
    expect(experiment.config.cases.map((c) => [c.policy, c.set[SETUP]?.value, c.set[SETUP]?.unit, c.set[SETUP]?.ref])).toEqual(
      POLICIES.flatMap((p) => SETUPS_S.map((s) => [p, s, "s", "A030"])),
    );
    expect(experiment.config.seeds.length).toBeGreaterThanOrEqual(20);
    expect(result.seeds).toEqual(experiment.config.seeds);
  });

  it("Given each case When the truth run is built Then the policy and the setup seconds reached the L3 core: the input holds the case's policy and A030 in both directions between the two methods", () => {
    for (const c of experiment.input.cases) {
      const l3 = runScenario({ ...c.scenario, seed: 1 }).l3Input;
      expect(l3.policy, c.config.case_id).toBe(c.config.policy);
      expect(l3.setup, c.config.case_id).toEqual([
        { from_method: "protein_a_titer", to_method: "sec_purity", seconds: c.config.set[SETUP]?.value },
        { from_method: "sec_purity", to_method: "protein_a_titer", seconds: c.config.set[SETUP]?.value },
      ]);
    }
  });

  it("Given the report of the six cases When the pairs are read Then the three pairs (one per setup, FIFO against method_grouping) each state in how many of the 20 seeds run the HPLC schedules differ, and the 60 min count is the count of a recount from the runs (no minimum share is asserted: the count is a finding of this timetable)", () => {
    const pairs = buildSharedHplcReport(result, { experiment_id: "sc15", min_seeds: experiment.min_seeds }).pairs;
    expect(pairs.map((p) => [p.fifo_case_id, p.grouping_case_id])).toEqual(SETUPS_S.map((s) => [`fifo_setup_${s / 60}min`, `method_grouping_setup_${s / 60}min`]));
    for (const p of pairs) {
      expect(Number.isInteger(p.schedules_differ.count), p.fifo_case_id).toBe(true);
      expect(p.schedules_differ.count, p.fifo_case_id).toBeGreaterThanOrEqual(0);
      expect(p.schedules_differ.count, p.fifo_case_id).toBeLessThanOrEqual(p.schedules_differ.of);
      expect(p.schedules_differ.of, p.fifo_case_id).toBe(experiment.config.seeds.length);
    }
    // the recount: the runs started, in log order, of the whole run under each policy (the all-in-one beside the HPLC is the same under both: its group has one method)
    const starts = (caseId: string, seed: number) => {
      const c = experiment.input.cases.find((x) => x.config.case_id === caseId) as (typeof experiment.input.cases)[number];
      return JSON.stringify(runScenario({ ...c.scenario, seed }).events.filter((e) => e.type === "run_started").map((e) => [e.t, e.request_id, e.visit]));
    };
    const recount = experiment.config.seeds.filter((seed) => starts("fifo_setup_60min", seed) !== starts("method_grouping_setup_60min", seed)).length;
    expect((pairs[1] as (typeof pairs)[number]).schedules_differ.count).toBe(recount);
  });

  it("Given the six cases and one seed When the plant is compared Then the draws and the pool samples are the same in every case: the sweep and the policy change the HPLC only, not the reactors, the sampling or the pools", () => {
    const upstream = (i: number) => runScenario({ ...(experiment.input.cases[i] as (typeof experiment.input.cases)[number]).scenario, seed: 5 }).events.filter((e) => ["sample_drawn", "pool_formed", "pool_sample_drawn", "harvest_item_created"].includes(e.type));
    const first = upstream(0);
    expect(first.length).toBeGreaterThan(0);
    for (let i = 1; i < experiment.input.cases.length; i++) expect(upstream(i), `case ${i}`).toEqual(first);
  });
});

describe("SC15 Shared HPLC: the metrics state their denominators", () => {
  it("Given every seed of every case When the metrics are read Then 3 SEC visits are asked (one per pool sample) and the titer visits asked are the routine samples drawn plus 3", () => {
    // the draws are the same in every case (pinned by the plant test above), so they are counted once per seed, not once per case and seed
    const drawnBySeed = new Map<number, number>();
    const drawnAt = (scenario: (typeof result.cases)[number]["case"]["scenario"], seed: number): number => {
      const known = drawnBySeed.get(seed);
      if (known !== undefined) return known;
      const events = runScenario({ ...scenario, seed }).events;
      // review finding AE-8: a draw refused for the volume budget would be a visit never asked, and the denominators would leave it out; SC10 refuses none (asserted here and by the margin test below)
      expect(events.filter((e) => e.type === "draw_skipped_volume_budget").length, `seed ${seed}`).toBe(0);
      const n = events.filter((e) => e.type === "sample_drawn").length;
      drawnBySeed.set(seed, n);
      return n;
    };
    for (const c of result.cases) {
      for (const cell of c.cells) {
        const drawn = drawnAt(c.case.scenario, cell.seed);
        expect(cell.metrics.hold_time.sec_purity?.started.den, `${c.case.config.case_id} seed ${cell.seed}`).toBe(3);
        expect(cell.metrics.hold_time.protein_a_titer?.started.den, `${c.case.config.case_id} seed ${cell.seed}`).toBe(drawn + 3);
      }
    }
  }, 60_000);

  it("Given the sampling of SC10 Then the volume budget can never refuse a draw, for any seed: at most 2 draws per reactor per day over 19 days is 38 draws of the sample volume, far below the cap (spec 8: skips stay in every denominator; here none exist)", () => {
    // By hand: samples_per_reactor_per_day is 1 (A014) and a second sample is added on a fraction of the days (A015), so a reactor is drawn at most twice a day; the horizon is 19 d, so at most 38 draws.
    // The budget skips a draw only when the reactor's cumulative volume plus one more would pass the cap (A207): 38 x the sample volume must not pass it. No seed can change this inequality.
    const { volumeUl, capUl } = (experiment.input.cases[0] as (typeof experiment.input.cases)[number]).scenario.sampling;
    expect(38 * volumeUl).toBeLessThanOrEqual(capUl);
    for (const c of experiment.input.cases) expect([c.scenario.sampling.volumeUl, c.scenario.sampling.capUl, c.scenario.sampling.bays], c.config.case_id).toEqual([volumeUl, capUl, undefined]);
  });

  it("Given every seed of every case Then the changeovers are over 19 staffed days (the horizon is 19 d and every day has a window), the HPLC is the group HPLC, and the shares lie between 0 and 1", () => {
    for (const c of result.cases) {
      for (const { metrics: m } of c.cells) {
        expect(m.group).toBe("HPLC");
        expect(m.changeovers.den).toBe(19);
        expect(Number.isInteger(m.changeovers.num)).toBe(true);
        for (const share of [m.setup_share.value, m.utilisation.per_staffed_window.with_setup.value, m.utilisation.per_staffed_window.without_setup.value]) {
          expect(share === null || (share >= 0 && share <= 1)).toBe(true);
        }
        expect(Object.keys(m.hold_time)).toEqual(["protein_a_titer", "sec_purity"]);
      }
    }
  });

  it("Given the utilisation of the HPLC Then it is the profile hplc_titer_sec, one instrument, and the busy time with the setup is at least the busy time without it", () => {
    for (const c of result.cases) {
      for (const { metrics: m } of c.cells) {
        expect([m.utilisation.profile, m.utilisation.instruments]).toEqual(["hplc_titer_sec", 1]);
        expect(m.utilisation.per_staffed_window.with_setup.num).toBeGreaterThanOrEqual(m.utilisation.per_staffed_window.without_setup.num);
      }
    }
  });
});

describe("SC15 Shared HPLC: the report", () => {
  const report = () => buildSharedHplcReport(result, { experiment_id: "sc15", min_seeds: experiment.min_seeds });

  it("Given the result When the report is built Then it has one table per case in the order of the config, the seed count (20 or more) and the spread named as a spread", () => {
    const r = report();
    expect(r.cases.map((c) => c.case_id)).toEqual(experiment.config.cases.map((c) => c.case_id));
    expect(r.n_seeds).toBe(experiment.config.seeds.length);
    expect(r.meets_min_seeds).toBe(true);
    expect(r.interval).toBe(INTERVAL_TEXT);
  });

  it("Given a case Then its inputs are printed with their ids (the policy, and A030 in seconds with its ref) and each row has the seed count; the denominators are printed for the ratios", () => {
    const c = report().cases[4];
    expect(c?.inputs).toEqual([{ name: "queue_policy", value: "method_grouping", unit: null, ref: "A035" }, { name: SETUP, value: 3600, unit: "s", ref: "A030" }]);
    expect(c?.rows.every((r) => r.n_seeds === experiment.config.seeds.length)).toBe(true);
    const den = c?.denominators.find((d) => d.metric === "hold_time.sec_purity.started");
    expect(den).toMatchObject({ min: 3, median: 3, max: 3 });
    expect(c?.denominators.find((d) => d.metric === "changeovers")).toMatchObject({ min: 19, max: 19 });
    for (const d of c?.denominators ?? []) expect(d.denominator).not.toBe("");
  });

  it("Given each pair Then its rows are the paired differences of the 90th percentile of the hold time of both methods and of the changeovers, over the 20 seeds, with the shared A030 input and its id, and the notes say the figures hold for this timetable only", () => {
    const r = report();
    for (const p of r.pairs) {
      expect(p.rows.map((x) => x.metric), p.fifo_case_id).toEqual(["hold_time.protein_a_titer.p90_s", "hold_time.sec_purity.p90_s", "changeovers"]);
      expect(p.rows.every((x) => x.n_seeds === 20 && x.n_defined >= 0 && x.n_defined <= 20), p.fifo_case_id).toBe(true);
      expect(p.inputs.map((i) => [i.name, i.unit, i.ref]), p.fifo_case_id).toEqual([[SETUP, "s", "A030"]]);
    }
    expect(r.notes.join(" ")).toMatch(/hold for this timetable only/);
  });

  it("Given the report Then it carries no rank and no composite score, and says it states a simulation of synthetic data (spec 8, anti-gaming rules 3 and 8)", () => {
    expect(JSON.stringify(report())).not.toMatch(/"(rank|score|composite|best|winner)[a-z_]*"/);
    expect(report().notes.join(" ")).toMatch(/synthetic/);
  });
});
