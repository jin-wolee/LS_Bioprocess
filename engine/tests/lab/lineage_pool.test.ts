import { beforeAll, describe, expect, it } from "vitest";
import type { LineageColumn, LineageEdge, LineageResult, LineageView } from "../../src/experiments/assembly/lab/lineage.ts";
import { runLineage } from "../../src/experiments/assembly/lab/lineage.ts";
import { originQuestion } from "../../src/experiments/assembly/lab/lineage_pool.ts";
import type { RunSpec } from "../../src/experiments/assembly/lab/spec.ts";
import { labData } from "../support/lab_data.ts";
import { FX10_ADDED, FX10_DROPPED, FX10_OFF, FX10_ON } from "../support/fx10_records.ts";

// S4 batch 6, the lineage of a pool sample (docs/design/lab_ui.md section 27, item 2; spec 12.2 rules R4, R7 to R9; the SC10 table of 12.5). Expected values are typed by hand from the design: the plan of
// data/scenarios/sc10_pool_genealogy.json gives the pools P1 = {C-B-U01-1, C-B-U01-2, C-B-U02-1}, P2 = {C-B-U02-2, C-B-U03-1} and P3 = {C-B-U03-2, C-B-U04-1, C-B-U04-2}, each harvest split in two cycles,
// so the truth origin sets are {B-U01, B-U02}, {B-U02, B-U03} and {B-U03, B-U04}; the pools are formed on the morning of day 15 and sampled 30 min later (08:45 to 09:15); the note of a batch is
// `<pool>: <harvests it merges, sorted>` per pool, parts joined by `; ` (spec 12.2 R7, as built in batch 3b).

const data = labData();
const ARCHS = ["a_manual", "b_lims_lite", "c_context", "c_context_minus_derivation_links"];
const spec = (architectures = ARCHS): RunSpec => ({ schema_version: "1", scenario: "sc10_pool_genealogy", settings: {}, architectures, seeds: [1] });
const ok = (r: LineageResult): { view: LineageView; sample_ids: string[] } => {
  if (!r.ok) throw new Error(`lineage refused: ${r.message}`);
  return r;
};
const DAY15_0845 = 15 * 86400 + 8 * 3600 + 45 * 60;
const DAY15_0915 = 15 * 86400 + 9 * 3600 + 15 * 60;

let first: { view: LineageView; sample_ids: string[] };
let second: { view: LineageView; sample_ids: string[] };
beforeAll(() => {
  first = ok(runLineage({ data, spec: spec(), seed: 1, pick: { rule: "pool" } }));
  second = ok(runLineage({ data, spec: spec(), seed: 1, pick: { sample_id: "P2-S1" } }));
}, 120_000);

const column = (v: LineageView, id: string): LineageColumn => v.columns.find((c) => c.architecture === id) ?? ((): never => { throw new Error(`no column ${id}`); })();
const tableCount = (c: LineageColumn): Record<string, number> => Object.fromEntries([...new Set(c.nodes.map((n) => n.table))].sort().map((t) => [t, c.nodes.filter((n) => n.table === t).length]));
const DERIVATION = ["harvested_from", "split_into", "pooled_into", "drawn_as"];
const derivationEdges = (c: LineageColumn): string[] => c.edges.filter((e) => DERIVATION.includes(e.relation) && e.to !== null).map((e) => `${e.from} ${e.relation} ${e.to}`).sort();
const answer = (c: LineageColumn, q: string) => c.answers.find((a) => a.question === q);

describe("the pick and the ids", () => {
  it("Given the pool pick When the view is made Then the sample is the lowest pool-sample id of the run, picked by the pool rule", () => {
    expect(first.view.sample).toEqual({ sample_id: "P1-S1", unit_id: null, picked_by: "pool_rule" });
  });

  it("Given the run Then the ids of its samples hold the three pool samples beside the routine ones", () => {
    expect(first.sample_ids).toEqual(expect.arrayContaining(["P1-S1", "P2-S1", "P3-S1"]));
    expect(first.sample_ids.length).toBeGreaterThan(3);
  });

  it("Given a reader who names P2-S1 Then the view is of that sample, picked by the reader", () => {
    expect(second.view.sample).toEqual({ sample_id: "P2-S1", unit_id: null, picked_by: "reader" });
  });

  it("Given a scenario with no pool sample Then the pool pick is refused and says why", () => {
    const r = runLineage({ data, spec: { ...spec(), scenario: "sc03_feed_in_gap" }, seed: 1, pick: { rule: "pool" } });
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.message).toMatch(/pool sample/);
  });
});

describe("the truth column of a pool sample", () => {
  it("Given P1-S1 Then it has no unit and no process context, the instant drawn on the morning of day 15 and the origin batches B-U01 and B-U02", () => {
    const t = first.view.truth;
    expect(t.unit_id).toBeNull();
    expect(t.context).toBeNull();
    expect(t.origin).toEqual(["B-U01", "B-U02"]);
    expect(t.sampled_at).toBeGreaterThanOrEqual(DAY15_0845);
    expect(t.sampled_at).toBeLessThanOrEqual(DAY15_0915);
  });

  it("Given P2-S1 Then B-U02 is an origin of it as well: the batch feeds two pools (many-to-many)", () => {
    expect(second.view.truth.origin).toEqual(["B-U02", "B-U03"]);
  });
});

describe("C (derivation_links on): the record column draws the provenance of the pool sample", () => {
  const c = () => column(first.view, "c_context");

  it("Given P1-S1 Then the nodes are two batches, two harvests, three cycles, the pool, the sample, its request, its two runs and its two results", () => {
    expect(tableCount(c())).toMatchObject({ batch: 2, harvest: 2, chromatography_cycle: 3, pool: 1, sample: 1, analysis_request: 1, run: 2, result: 2 });
    expect(c().nodes.filter((n) => n.table === "batch").map((n) => n.key).sort()).toEqual(["B-U01", "B-U02"]);
    expect(c().nodes.filter((n) => n.table === "chromatography_cycle").map((n) => n.key).sort()).toEqual(["C-B-U01-1", "C-B-U01-2", "C-B-U02-1"]);
  });

  it("Given P1-S1 Then the edges are the nine of the walk back from the sample, in the direction of derivation, and none of a cycle that is not in the pool", () => {
    expect(derivationEdges(c())).toEqual([
      "batch:B-U01 harvested_from harvest:H-B-U01",
      "batch:B-U02 harvested_from harvest:H-B-U02",
      "chromatography_cycle:C-B-U01-1 pooled_into pool:P1",
      "chromatography_cycle:C-B-U01-2 pooled_into pool:P1",
      "chromatography_cycle:C-B-U02-1 pooled_into pool:P1",
      "harvest:H-B-U01 split_into chromatography_cycle:C-B-U01-1",
      "harvest:H-B-U01 split_into chromatography_cycle:C-B-U01-2",
      "harvest:H-B-U02 split_into chromatography_cycle:C-B-U02-1",
      "pool:P1 drawn_as sample:P1-S1",
    ].sort());
  });

  it("Given P2-S1 Then the batch B-U02 is drawn again, with the other harvest of the pool: the same batch in two views", () => {
    const c2 = column(second.view, "c_context");
    expect(c2.nodes.filter((n) => n.table === "batch").map((n) => n.key).sort()).toEqual(["B-U02", "B-U03"]);
    expect(c2.nodes.filter((n) => n.table === "chromatography_cycle").map((n) => n.key).sort()).toEqual(["C-B-U02-2", "C-B-U03-1"]);
  });

  it("Given the pool sample Then its node lists the fields it has, not a unit, a batch, a plan or a container (null by design, rule R4)", () => {
    const sample = c().nodes.find((n) => n.table === "sample");
    expect(sample?.fields.map((f) => f.name)).toEqual(["sample_id", "sampled_at", "operator_id"]);
  });

  it("Given the two results Then the titer is the pool truth of the scenario file (20 g/L) and the SEC share is its 1.3 %, with no noise", () => {
    const values = Object.fromEntries(c().nodes.filter((n) => n.table === "result").map((n) => [n.fields.find((f) => f.name === "analyte")?.value, n.fields.find((f) => f.name === "value")?.value]));
    expect(values).toEqual({ titer: 20, sec_hmw: 1.3 });
  });

  it("Given the questions Then they are the origin and the instant, both correct, and the unit and the process context are not asked", () => {
    expect(c().answers.map((a) => a.question)).toEqual(["origin", "sampled_at"]);
    expect(answer(c(), "origin")).toEqual({ question: "origin", answer: ["B-U01", "B-U02"], verdict: "correct" });
    expect(answer(c(), "sampled_at")?.verdict).toBe("correct");
  });

  it("Given a pool sample Then there is no process-context node or stub, and the injector realised no error on it", () => {
    expect(c().nodes.some((n) => n.table === "process_context")).toBe(false);
    expect(c().edges.some((e) => e.relation === "process_context")).toBe(false);
    expect(c().realised_errors).toEqual([]);
  });
});

describe("A, B and C without derivation_links: what the record cannot show", () => {
  const gap: LineageEdge = { from: "sample:P1-S1", to: null, relation: "drawn_as" };

  it.each(["a_manual", "b_lims_lite", "c_context_minus_derivation_links"])("Given %s Then there is no harvest, cycle or pool row, no derivation edge, and the sample's link to its pool ends in a gap", (id) => {
    const col = column(first.view, id);
    expect(tableCount(col)).not.toHaveProperty("harvest");
    expect(tableCount(col)).not.toHaveProperty("chromatography_cycle");
    expect(tableCount(col)).not.toHaveProperty("pool");
    expect(derivationEdges(col)).toEqual([]);
    expect(col.edges).toContainEqual(gap);
  });

  it.each(["a_manual", "b_lims_lite", "c_context_minus_derivation_links"])("Given %s Then the batches whose note names P1 are drawn with the note as free text and no edge, and the others are not drawn", (id) => {
    const col = column(first.view, id);
    const batches = col.nodes.filter((n) => n.table === "batch");
    expect(batches.map((n) => n.key).sort()).toEqual(["B-U01", "B-U02"]);
    expect(batches.find((n) => n.key === "B-U01")?.fields.find((f) => f.name === "downstream_note")?.value).toBe("P1: H-B-U01, H-B-U02");
    expect(col.edges.filter((e) => e.from.startsWith("batch:") || e.to?.startsWith("batch:"))).toEqual([]);
  });

  it.each(["a_manual", "b_lims_lite", "c_context_minus_derivation_links"])("Given %s Then the origin question is unanswerable: a note is text, and a query cannot join it", (id) => {
    expect(answer(column(first.view, id), "origin")).toEqual({ question: "origin", answer: null, verdict: "unanswerable" });
  });

  it("Given A and B (no second clock) Then the instant is unanswerable as well; C without the flag still answers it", () => {
    expect(answer(column(first.view, "a_manual"), "sampled_at")?.verdict).toBe("unanswerable");
    expect(answer(column(first.view, "b_lims_lite"), "sampled_at")?.verdict).toBe("unanswerable");
    expect(answer(column(first.view, "c_context_minus_derivation_links"), "sampled_at")?.verdict).toBe("correct");
  });
});

describe("the origin question against the hand-built records of FX10a and FX10b (spec 12.4)", () => {
  const truth = ["B1", "B2"];
  it("Given the record with the flag on Then P1-S1 is answered {B1, B2} and is correct", () => {
    expect(originQuestion(FX10_ON, "P1-S1", truth)).toEqual({ answer: ["B1", "B2"], verdict: "correct" });
  });
  it("Given the record with the edge from C-B2-1 dropped Then the answer is {B1}: wrong (partial)", () => {
    expect(originQuestion(FX10_DROPPED, "P1-S1", truth)).toEqual({ answer: ["B1"], verdict: "wrong" });
  });
  it("Given the record with an edge from C-B3-1 added Then the answer is {B1, B2, B3}: wrong (extra origin)", () => {
    expect(originQuestion(FX10_ADDED, "P1-S1", truth)).toEqual({ answer: ["B1", "B2", "B3"], verdict: "wrong" });
  });
  it("Given the record with the flag off Then the set is empty and the question is unanswerable, not a wrong answer", () => {
    expect(originQuestion(FX10_OFF, "P1-S1", truth)).toEqual({ answer: null, verdict: "unanswerable" });
  });
});
