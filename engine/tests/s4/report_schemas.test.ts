import { beforeAll, describe, expect, it } from "vitest";
import { runPoolGenealogy } from "../../src/experiments/assembly/pool_genealogy.ts";
import { buildPoolGenealogyReport } from "../../src/experiments/assembly/pool_genealogy_report.ts";
import { runSharedHplc } from "../../src/experiments/assembly/shared_hplc.ts";
import { buildSharedHplcReport } from "../../src/experiments/assembly/shared_hplc_report.ts";
import type { PoolGenealogyReport } from "../../src/generated/pool_genealogy_report.schema";
import type { SharedHplcReport } from "../../src/generated/shared_hplc_report.schema";
import { makeEvalAjv, validates } from "../support/eval_schemas.ts";
import { readJson } from "../support/paths.ts";
import { loadSc10 } from "../support/sc10.ts";
import { loadSc15 } from "../support/sc15.ts";

// S4 batch 6b (docs/design/lab_ui.md section 27, item 8): the two reports of S4 have JSON schemas. The reports are built from the bundled scenarios (SC10 over A, B, C and the eleven ablations; SC15 over the six
// cases of data/scenarios/experiments/sc15.json) and must validate; each schema must also refuse what the reports must never carry (a rank, a score, a share with no denominator, another schema version).
// The seeds below are test-only values. Nothing here asserts a value of a metric: the cells are the business of engine/tests/sc10.test.ts and sc15.test.ts.

const ajv = makeEvalAjv();
const clone = <T>(x: T): T => structuredClone(x);

let sc10: PoolGenealogyReport;
let sc15: SharedHplcReport;

beforeAll(async () => {
  sc10 = buildPoolGenealogyReport(await runPoolGenealogy(loadSc10([31, 32])), { min_seeds: 20, ablations_of: "c_context" });
  const experiment = loadSc15(readJson("data", "scenarios", "experiments", "sc15.json"));
  sc15 = buildSharedHplcReport(runSharedHplc({ cases: experiment.input.cases, seeds: [31, 32] }), { experiment_id: "sc15", min_seeds: experiment.min_seeds });
}, 240_000);

describe("pool_genealogy_report.schema.json (SC10)", () => {
  it("Given the report built from the bundled scenario over two seeds Then it validates, says schema_version 1 and has one block per architecture (A, B, C and the eleven ablations)", () => {
    expect(validates(ajv, "pool_genealogy_report", sc10), JSON.stringify(ajv.errors)).toBe(true);
    expect(sc10.schema_version).toBe("1");
    expect(sc10.architectures).toHaveLength(14);
  });

  it.each([
    ["a rank beside the architectures", (r: PoolGenealogyReport) => Object.assign(r, { ranks: [] })],
    ["a score on an architecture", (r: PoolGenealogyReport) => Object.assign(r.architectures[0] as object, { score: 1 })],
    ["a key on a row of a table", (r: PoolGenealogyReport) => Object.assign((r.architectures[0] as PoolGenealogyReport["architectures"][number]).table.rows[0] as object, { best: true })],
    ["another schema version", (r: PoolGenealogyReport) => Object.assign(r, { schema_version: "2" })],
    ["an architecture with no denominators (a share with no denominator)", (r: PoolGenealogyReport) => Object.assign(r.architectures[0] as object, { denominators: [] })],
    ["a denominator with no wording", (r: PoolGenealogyReport) => Object.assign((r.architectures[0] as PoolGenealogyReport["architectures"][number]).denominators[0] as object, { denominator: "" })],
    ["a role the report does not have", (r: PoolGenealogyReport) => Object.assign(r.architectures[0] as object, { role: "winner" })],
    ["a negative seed count", (r: PoolGenealogyReport) => Object.assign(r, { n_seeds: -1 })],
  ])("Given the report with %s Then it is refused", (_name, edit) => {
    const doc = clone(sc10);
    edit(doc);
    expect(validates(ajv, "pool_genealogy_report", doc)).toBe(false);
  });
});

describe("shared_hplc_report.schema.json (SC15)", () => {
  it("Given the report built from the bundled config over two seeds Then each of the six cases carries A035 on its queue policy, and the three pairs name the cases of one setup and state a count out of the 2 seeds run", () => {
    expect(sc15.cases.map((c) => (c.inputs[0] as { name: string; ref: string }).ref)).toEqual(Array(6).fill("A035"));
    expect(sc15.pairs.map((p) => [p.fifo_case_id, p.grouping_case_id, p.schedules_differ.of])).toEqual([["fifo_setup_30min", "method_grouping_setup_30min", 2], ["fifo_setup_60min", "method_grouping_setup_60min", 2], ["fifo_setup_120min", "method_grouping_setup_120min", 2]]);
  });

  it("Given the report built from the bundled config over two seeds Then it validates, says schema_version 1 and has the six cases in the order of the config", () => {
    expect(validates(ajv, "shared_hplc_report", sc15), JSON.stringify(ajv.errors)).toBe(true);
    expect(sc15.schema_version).toBe("1");
    expect(sc15.cases.map((c) => c.case_id)).toEqual(readJson<{ cases: { case_id: string }[] }>("data", "scenarios", "experiments", "sc15.json").cases.map((c) => c.case_id));
  });

  it.each([
    ["a rank beside the cases", (r: SharedHplcReport) => Object.assign(r, { ranks: [] })],
    ["a composite score on a case", (r: SharedHplcReport) => Object.assign(r.cases[0] as object, { composite: 1 })],
    ["a key on a row", (r: SharedHplcReport) => Object.assign((r.cases[0] as SharedHplcReport["cases"][number]).rows[0] as object, { winner: true })],
    ["another schema version", (r: SharedHplcReport) => Object.assign(r, { schema_version: "2" })],
    ["a case with no denominators", (r: SharedHplcReport) => Object.assign(r.cases[0] as object, { denominators: [] })],
    ["an input with no name", (r: SharedHplcReport) => Object.assign(((r.cases[0] as SharedHplcReport["cases"][number]).inputs[0]) as object, { name: "" })],
    ["a case with no inputs (the policy and A030 are printed as inputs)", (r: SharedHplcReport) => Object.assign(r.cases[0] as object, { inputs: [] })],
    ["an input with no ledger id (the queue policy carries A035)", (r: SharedHplcReport) => Object.assign(((r.cases[0] as SharedHplcReport["cases"][number]).inputs[0]) as object, { ref: null })],
    ["a report with no pairs key", (r: SharedHplcReport) => Reflect.deleteProperty(r, "pairs")],
    ["a pair with a score", (r: SharedHplcReport) => Object.assign(r.pairs[0] as object, { score: 1 })],
    ["a pair with a share of the seeds in place of the count", (r: SharedHplcReport) => Object.assign((r.pairs[0] as SharedHplcReport["pairs"][number]).schedules_differ, { count: 0.5 })],
    ["a pair with no count of the seeds run", (r: SharedHplcReport) => Reflect.deleteProperty((r.pairs[0] as SharedHplcReport["pairs"][number]).schedules_differ, "of")],
  ])("Given the report with %s Then it is refused", (_name, edit) => {
    const doc = clone(sc15);
    edit(doc);
    expect(validates(ajv, "shared_hplc_report", doc)).toBe(false);
  });
});
