import { beforeAll, describe, expect, it } from "vitest";
import { downstreamTruth } from "../../src/evaluate/downstream_truth.ts";
import { investigateBreakoutSeed, runBreakout } from "../../src/experiments/assembly/breakout.ts";
import type { BreakoutResult, BreakoutSeedRun } from "../../src/experiments/assembly/breakout.ts";
import { buildBreakoutReport } from "../../src/experiments/assembly/breakout_report.ts";
import type { BreakoutReport } from "../../src/generated/breakout_report.schema";
import { runScenario } from "../../src/run.ts";
import { H } from "../breakout/support.ts";
import { makeEvalAjv, validates } from "../support/eval_schemas.ts";
import { FX12P, fx12pDoc } from "../support/fx12p_scenario.ts";
import { readJson } from "../support/paths.ts";
import { loadSc12 } from "../support/sc12.ts";

// S4 batch 5, SC12 pool variant (spec 12.5; FX12p of 12.4): the scenario file data/scenarios/sc12_pool.json and the case `pool` of data/scenarios/experiments/sc12.json, run end to end (truth run, recording
// under the fourteen architectures, investigation, scoring, report). The expected sets are the FX12p text (the downstream items of T are six, the walk-back of C returns them, the holds are one on P1 and one
// on each pool result), typed in batch 1 and unchanged; structural relations only for the report (spec 8, anti-gaming rule 8): no value of a metric is asserted beyond the typed cells.

const CONFIG = readJson("data", "scenarios", "experiments", "sc12.json");
const SEED = 9013;
const SIX = ["harvest:H-B-U01", "chromatography_cycle:C-B-U01-1", "pool:P1", "sample:P1-S1", "result:P1-S1/sec_hmw", "result:P1-S1/titer"];
const DOWNSTREAM = /^(harvest|chromatography_cycle|pool|sample):|^result:P1-S1\//;

describe("S4 batch 5: the scenario file and the case", () => {
  it("Given data/scenarios/sc12_pool.json Then it is the FX12p scenario of the batch 1 support, under its own id and description (one definition of the timetable)", () => {
    const file = readJson<Record<string, unknown>>("data", "scenarios", "sc12_pool.json");
    const own = ["scenario_id", "description"];
    const without = (doc: Record<string, unknown>) => Object.fromEntries(Object.entries(doc).filter(([k]) => !own.includes(k)));
    expect([file.scenario_id, typeof file.description]).toEqual(["sc12_pool", "string"]);
    expect(without(file)).toEqual(without(fx12pDoc()));
  });

  it("Given the config Then the case `pool` is the last of fourteen and names the file", () => {
    const { config, input } = loadSc12(CONFIG, ["pool"]);
    expect(config.cases).toHaveLength(14);
    expect(input.cases.map((c) => [c.case_id, c.scenario.scenario_id])).toEqual([["pool", "sc12_pool"]]);
    expect(input.cases[0]?.scenario.downstream).toBeDefined();
  });
});

describe("S4 batch 5: the case `pool` end to end, seed 9013, the fourteen architectures", () => {
  let run: BreakoutSeedRun;
  let ids: string[];
  let truth: ReturnType<typeof downstreamTruth>;
  const keyOf = (r: BreakoutSeedRun, arch: string, kind: string, id: string): string => {
    const ds = r.investigations[ids.indexOf(arch)]?.dataset;
    if (kind !== "result") return `${kind}:${id}`;
    const x = ds?.result.find((y) => y.result_id === id);
    return `result:${x?.request_id}/${x?.analyte}`;
  };
  const walkOf = (arch: string) => run.investigations[ids.indexOf(arch)]?.walks[0];
  const downstreamOf = (arch: string, direction: number): string[] =>
    (walkOf(arch)?.items ?? []).filter((i) => i.direction === direction).map((i) => keyOf(run, arch, i.kind, i.id)).filter((k) => DOWNSTREAM.test(k)).sort();

  beforeAll(async () => {
    const { input } = loadSc12(CONFIG, ["pool"]);
    const c = input.cases[0];
    if (c === undefined) throw new Error("no pool case");
    run = await investigateBreakoutSeed(c, SEED, { staff: input.staff, evaluation: input.evaluation, architectures: input.architectures }, { timing: "next_shift_start", reject_also: [] });
    ids = run.outcome.cells.map((x) => x.architecture);
    truth = downstreamTruth({ events: runScenario({ ...c.scenario, seed: SEED }).events });
  }, 120_000);

  it("Given the truth log of the run Then T downstream is the six items of FX12p and the universe adds the harvest and the cycle of the clean unit", () => {
    expect([...truth.touched].sort()).toEqual([...SIX].sort());
    expect(truth.universe.filter((k) => !truth.touched.includes(k))).toEqual(["chromatography_cycle:C-B-U02-1", "harvest:H-B-U02"]);
  });

  it("Given C Then direction 3 returns the six downstream items (and not B-U02, H-B-U02 or C-B-U02-1), direction 2 returns nothing, and the reach reads the derivation edges", () => {
    expect(downstreamOf("c_context", 3)).toEqual([...SIX].sort());
    expect(downstreamOf("c_context", 2)).toEqual([]);
    const items = (walkOf("c_context")?.items ?? []).map((i) => `${i.kind}:${i.id}`);
    expect(items).not.toContain("batch:B-U02");
    expect(items.filter((x) => /B-U02/.test(x))).toEqual([]);
    expect(walkOf("c_context")?.reachable).toEqual({ direction3: true, lots: true, equipment: true, derivation: true });
  });

  it("Given C Then the holds at D are one on P1 and one on each pool result and none on a harvest, a cycle or the pool sample, and both pool results get a version 2 flagged at D", () => {
    const ds = run.investigations[ids.indexOf("c_context")]?.dataset;
    const D = H(FX12P.decision);
    const placed = (ds?.quality_hold ?? []).filter((h) => h.placed_at === D).map((h) => keyOf(run, "c_context", h.target_kind, h.target_id)).filter((k) => DOWNSTREAM.test(k));
    expect(placed.sort()).toEqual(["pool:P1", "result:P1-S1/sec_hmw", "result:P1-S1/titer"]);
    const flagged = (ds?.result ?? []).filter((r) => r.hold_id != null && r.request_id === "P1-S1");
    expect(flagged.map((r) => `${r.analyte}/v${r.version}`).sort()).toEqual(["sec_hmw/v2", "titer/v2"]);
    expect(flagged.every((r) => r.ingested_at === D)).toBe(true);
  });

  it("Given the cell of C Then the pool is contained 1 of 1 after d1 (7200 s), and the downstream recall, counted with the lot and the sibling, is 8 of 8 items of T in direction 3", () => {
    const c = run.outcome.cells[ids.indexOf("c_context")];
    expect([c?.containment.pool.contained.num, c?.containment.pool.contained.den, c?.containment.pool.median_s]).toEqual([1, 1, 7200]);
    expect([c?.identification.direction_3.recall.num, c?.identification.direction_3.recall.den]).toEqual([8, 8]);
  });

  it.each([
    ["a_manual", "direction 3 not reachable"], ["b_lims_lite", "reachable, nothing returned"], ["c_context_minus_material_lot_links", "no lot edge, so no sibling"], ["c_context_minus_derivation_links", "the lots and the sibling, nothing downstream"],
  ])("Given %s (%s) Then no downstream item is returned and no downstream hold is placed", (arch) => {
    expect([arch, downstreamOf(arch, 3)]).toEqual([arch, []]);
    const ds = run.investigations[ids.indexOf(arch)]?.dataset;
    expect((ds?.quality_hold ?? []).filter((h) => DOWNSTREAM.test(keyOf(run, arch, h.target_kind, h.target_id)))).toEqual([]);
  });

  it("Given C minus equipment_links Then it equals C downstream (FX12p has no equipment)", () => {
    expect(downstreamOf("c_context_minus_equipment_links", 3)).toEqual(downstreamOf("c_context", 3));
  });
});

describe("S4 batch 5: the report of the case `pool` and of an earlier case", () => {
  let report: BreakoutReport;
  let result: BreakoutResult;
  beforeAll(async () => {
    const { input, head } = loadSc12(CONFIG, ["medium_lot", "pool"]);
    result = await runBreakout({ ...input, seeds: [31, 32] });
    report = buildBreakoutReport(result, head);
  }, 180_000);
  const arch = (caseId: string, id: string) => report.cases.find((c) => c.case_id === caseId)?.architectures.find((a) => a.id === id);
  const row = (caseId: string, id: string, metric: string) => arch(caseId, id)?.rows.find((r) => r.metric === metric);

  it("Given the report When it is validated Then it fits the schema, and every architecture of every case has the rows of the harvest and the pool and the three rows of direction 2", () => {
    const ajv = makeEvalAjv();
    expect(validates(ajv, "breakout_report", report), JSON.stringify(ajv.errors)).toBe(true);
    for (const c of report.cases) {
      for (const a of c.architectures) {
        for (const m of ["containment.harvest.contained", "containment.pool.contained", "containment.pool.median_s", "identification.direction_2.recall", "identification.direction_2.precision", "identification.direction_2.false_alarm"]) {
          expect(a.rows.find((r) => r.metric === m), `${c.case_id} ${a.id} ${m}`).toBeDefined();
        }
      }
    }
  });

  it("Given direction 2 in a case with and in a case without a downstream block Then its recall and precision are undefined and say there are no items, and the reach shows the flag", () => {
    for (const caseId of ["medium_lot", "pool"]) {
      for (const m of ["recall", "precision"]) {
        expect(row(caseId, "c_context", `identification.direction_2.${m}`), `${caseId} ${m}`).toMatchObject({ status: "none_occurred", median: null });
        expect(row(caseId, "c_context", `identification.direction_2.${m}`)?.reason).toContain("no items");
      }
    }
    expect(["a_manual", "b_lims_lite", "c_context", "c_context_minus_derivation_links"].map((id) => arch("pool", id)?.reach.derivation)).toEqual([false, false, true, false]);
  });

  it("Given the pool case Then C reports the pool contained, and C minus derivation_links says that the downstream is not reachable from its record, as does B; a case without a downstream block does not say it", () => {
    expect(row("pool", "c_context", "containment.pool.contained")).toMatchObject({ status: "reported", median: 1 });
    for (const id of ["b_lims_lite", "c_context_minus_derivation_links"]) {
      expect(row("pool", id, "identification.direction_3.recall")?.reason, id).toContain("derivation_links is off");
      expect(row("pool", id, "containment.pool.contained")).toMatchObject({ median: 0 });
    }
    expect(row("medium_lot", "c_context_minus_derivation_links", "identification.direction_3.recall")?.reason ?? "").not.toContain("derivation_links");
    expect(row("pool", "a_manual", "identification.direction_3.recall")).toMatchObject({ status: "not_reachable" });
  });
});
