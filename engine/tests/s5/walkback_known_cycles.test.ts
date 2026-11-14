import { describe, expect, it } from "vitest";
import { walkBack } from "../../src/record/investigate/walkback.ts";
import type { LineageEdgeRow, RecordedDataset } from "../../src/record/types.ts";
import { H } from "../support/breakout_streams.ts";
import { emptyDataset } from "../support/eval_fixture.ts";

// S5 batch 2, review finding 2 (spec 12.2 rules R10 and R11, data_model 17.3): the split edge names every planned cycle of a harvest at the first start, but a cycle row is written only at its elution. A cycle is a
// walk-back item (and so earns identification credit) only when its row is known at the decision time; the planned ids of the split edge are not returned. Hand-typed after FX10a (engine/tests/support/fx10_records.ts):
// H-B1 336 h, split at 337 h into C-B1-1 (337 to 339 h) and C-B1-2 (339 to 341 h); P1 takes both and forms at 342 h. The signalling batch is B1 itself (direction 2), so the closure from B1 is the downstream list.

const edge = (n: number, relation: LineageEdgeRow["relation"], from_kind: LineageEdgeRow["from_kind"], from_id: string, to_kind: LineageEdgeRow["to_kind"], to_id: string, hours: number): LineageEdgeRow =>
  ({ edge_id: `E${n}`, from_kind, from_id, to_kind, to_id, relation, occurred_at: H(hours), available_at: H(hours) });
const ds: RecordedDataset = {
  ...emptyDataset({ derivation_links: true, available_at: true }),
  batch: [{ batch_id: "B1", unit_id: "U01", inoculated_at: 0, harvested_at: null }],
  lineage_edge: [
    edge(1, "harvested_from", "batch", "B1", "harvest", "H-B1", 336),
    edge(2, "split_into", "harvest", "H-B1", "chromatography_cycle", "C-B1-1", 337), edge(3, "split_into", "harvest", "H-B1", "chromatography_cycle", "C-B1-2", 337),
    edge(4, "pooled_into", "chromatography_cycle", "C-B1-1", "pool", "P1", 342), edge(5, "pooled_into", "chromatography_cycle", "C-B1-2", "pool", "P1", 342),
  ],
  // the rows are written at the elution, which carries the start
  chromatography_cycle: [
    { cycle_id: "C-B1-1", harvest_id: "H-B1", started_at: H(337), eluted_at: H(339) },
    { cycle_id: "C-B1-2", harvest_id: "H-B1", started_at: H(339), eluted_at: H(341) },
  ],
};
const downstreamAt = (hours: number): string[] =>
  walkBack(ds, { unit_id: "U01", batch_id: "B1", at: H(hours - 2) }, H(hours), H(12)).items.filter((i) => i.direction === 2).map((i) => `${i.kind}:${i.id}`).sort();

describe("S5 review 2: a cycle is a walk-back item only once its row is known", () => {
  it("Given the decision at 337 h, when the split edge names both cycles and neither has eluted Then the walk-back returns the harvest and no cycle (C-B1-2 would start only at 339 h)", () => {
    expect(downstreamAt(337)).toEqual(["harvest:H-B1"]);
  });

  it("Given the decision at 339.5 h, after C-B1-1 eluted at 339 h and before C-B1-2 does at 341 h Then it returns C-B1-1 and not C-B1-2", () => {
    expect(downstreamAt(339.5)).toEqual(["chromatography_cycle:C-B1-1", "harvest:H-B1"]);
  });

  it("Given the decision at 342 h, when both cycles have eluted and the pool is formed Then it returns both cycles and the pool", () => {
    expect(downstreamAt(342)).toEqual(["chromatography_cycle:C-B1-1", "chromatography_cycle:C-B1-2", "harvest:H-B1", "pool:P1"]);
  });
});
