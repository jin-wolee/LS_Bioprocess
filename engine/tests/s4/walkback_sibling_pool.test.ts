import { describe, expect, it } from "vitest";
import { walkBack } from "../../src/record/investigate/walkback.ts";
import type { LineageEdgeRow, RecordedDataset } from "../../src/record/types.ts";
import { H } from "../support/breakout_streams.ts";
import { emptyDataset } from "../support/eval_fixture.ts";

// S4 batch 7b1, review finding AE-4 (spec 12.2 rule R10): "an item that direction 2 or an earlier sibling reached is returned once". Two affected siblings, B-U02 and B-U03, share the seed lot SL-X with the signalling
// batch B-U01 and feed ONE pool: their cycles C-B-U02-1 and C-B-U03-1 are both members of P1, and the pool sample P1-S1 has one result. The closure from B-U02 and the closure from B-U03 both reach P1, P1-S1 and
// the result; each is listed once, under the sibling met first (the walk goes through the siblings in batch order). Hand-typed: three batches, one lot, seven derivation edges, one result; D = 400 h, the signal at 100 h.

const D = H(400);
const edge = (n: number, relation: LineageEdgeRow["relation"], from_kind: LineageEdgeRow["from_kind"], from_id: string, to_kind: LineageEdgeRow["to_kind"], to_id: string, hours: number): LineageEdgeRow =>
  ({ edge_id: `E${n}`, from_kind, from_id, to_kind, to_id, relation, occurred_at: H(hours), available_at: H(hours) });
const ds: RecordedDataset = {
  ...emptyDataset({ material_lot_links: true, derivation_links: true, available_at: true }),
  batch: ["B-U01", "B-U02", "B-U03"].map((batch_id, i) => ({ batch_id, unit_id: `U0${i + 1}`, inoculated_at: 0, harvested_at: null })),
  lineage_edge: [
    edge(1, "seeded_from", "material_lot", "SL-X", "batch", "B-U01", 1), edge(2, "seeded_from", "material_lot", "SL-X", "batch", "B-U02", 1), edge(3, "seeded_from", "material_lot", "SL-X", "batch", "B-U03", 1),
    edge(4, "harvested_from", "batch", "B-U02", "harvest", "H-B-U02", 90), edge(5, "harvested_from", "batch", "B-U03", "harvest", "H-B-U03", 90),
    edge(6, "split_into", "harvest", "H-B-U02", "chromatography_cycle", "C-B-U02-1", 91), edge(7, "split_into", "harvest", "H-B-U03", "chromatography_cycle", "C-B-U03-1", 91),
    edge(8, "pooled_into", "chromatography_cycle", "C-B-U02-1", "pool", "P1", 94), edge(9, "pooled_into", "chromatography_cycle", "C-B-U03-1", "pool", "P1", 94),
    edge(10, "drawn_as", "pool", "P1", "sample", "P1-S1", 95),
  ],
  // the cycle rows the recorder writes at the elution (data_model 17.3): a cycle is a walk-back item only once its row is known (S5 review finding 2)
  chromatography_cycle: [
    { cycle_id: "C-B-U02-1", harvest_id: "H-B-U02", started_at: H(91), eluted_at: H(93) },
    { cycle_id: "C-B-U03-1", harvest_id: "H-B-U03", started_at: H(91), eluted_at: H(93) },
  ],
  result: [{ result_id: "R1", request_id: "P1-S1", analyte: "titer", version: 1, run_id: "RUN1", value: 20, measured_at: H(95) + 60, available_at: H(95) + 60, supersedes: null } as unknown as RecordedDataset["result"][number]],
};

describe("R10: a pool that two affected siblings feed is listed once", () => {
  const walk = walkBack(ds, { unit_id: "U01", batch_id: "B-U01", at: H(100) }, D, H(12));
  const downstream = walk.items.filter((i) => ["harvest", "chromatography_cycle", "pool", "sample", "result"].includes(i.kind));

  it("Given the walk-back from B-U01 When both siblings reach P1 Then every downstream item is listed exactly once: two harvests, two cycles, one pool, one sample and one result", () => {
    expect(downstream.map((i) => `${i.kind}:${i.id}`).sort()).toEqual(["chromatography_cycle:C-B-U02-1", "chromatography_cycle:C-B-U03-1", "harvest:H-B-U02", "harvest:H-B-U03", "pool:P1", "result:R1", "sample:P1-S1"]);
  });

  it("Given the same walk Then the shared items (P1, P1-S1 and the result) are listed under B-U02, the sibling met first, and the later sibling lists only its own harvest and cycle", () => {
    const under = (batch: string) => downstream.filter((i) => i.path.startsWith(`downstream of ${batch},`)).map((i) => `${i.kind}:${i.id}`).sort();
    expect(under("B-U02")).toEqual(["chromatography_cycle:C-B-U02-1", "harvest:H-B-U02", "pool:P1", "result:R1", "sample:P1-S1"]);
    expect(under("B-U03")).toEqual(["chromatography_cycle:C-B-U03-1", "harvest:H-B-U03"]);
  });

  it("Given the walk Then the two siblings and the shared lot are returned once each, in direction 3", () => {
    expect(walk.items.filter((i) => i.kind === "batch" && i.direction === 3).map((i) => i.id)).toEqual(["B-U02", "B-U03"]);
    expect(walk.items.filter((i) => i.kind === "material_lot").map((i) => i.id)).toEqual(["SL-X"]);
  });
});
