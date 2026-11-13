import { describe, expect, it } from "vitest";
import { record } from "../../src/record/recorder.ts";
import { signalsOf } from "../../src/record/investigate/investigate.ts";
import { usesAt, walkBack } from "../../src/record/investigate/walkback.ts";
import type { LineageEdgeRow, RecordedDataset } from "../../src/record/types.ts";
import { H } from "../support/breakout_streams.ts";
import { VALID_QUALIFICATIONS } from "../support/cell_stream.ts";
import { CONFIGS } from "../support/cells.ts";
import { FX12P_MASTER, FX12P_OBSERVABLE } from "../support/fx12p_streams.ts";
import { emptyDataset } from "../support/eval_fixture.ts";

// S4 batch 3b, spec 12.7 C47 (rules R9 and R10): the walk-back reader names two relation sets, the lot and equipment relations (consumed_in, seeded_from, used_in; the one-hop step of direction 3) and
// the derivation relations (harvested_from, split_into, pooled_into, drawn_as), and never reads an edge of one as the other. Today `usesAt` takes every edge that is not `used_in` for a lot edge and
// resolves its end to a batch with the id of a process event; it works only because no derivation edge ends at an id that is a process event. A pool may be named by the scenario, and a pool named
// `PE1` is the id of the first process event the recorder writes: the derivation edge `pooled_into` then resolves to that event's batch and is read as a lot use. The cell below builds exactly that
// by hand; the expected value is typed from C47, not read off `usesAt`.

const D = H(400);
const LOT_ONLY_FLAGS = { material_lot_links: true, equipment_links: true, derivation_links: true, available_at: true };
const dataset = (edges: LineageEdgeRow[]): RecordedDataset => ({
  ...emptyDataset(LOT_ONLY_FLAGS),
  batch: [{ batch_id: "B-A", unit_id: "UA", inoculated_at: 0, harvested_at: null }],
  process_event: [{ event_id: "PE1", batch_id: "B-A", unit_id: "UA", kind: "medium_addition", occurred_at: H(10), amount: null, source: "scripted", ingested_at: H(10), lot_id: "ML-1", equipment_id: null }],
  lineage_edge: edges,
});
const edge = (relation: LineageEdgeRow["relation"], from_kind: LineageEdgeRow["from_kind"], from_id: string, to_kind: LineageEdgeRow["to_kind"], to_id: string, n: number): LineageEdgeRow =>
  ({ edge_id: `E${n}`, from_kind, from_id, to_kind, to_id, relation, occurred_at: H(10 + n), available_at: H(10 + n) });

// four derivation edges, each ending at the id PE1 of the process event (the id is chosen by the scenario for a pool; for the other three kinds it is the contrived collision of the same cell)
const DERIVATION: [LineageEdgeRow["relation"], LineageEdgeRow["from_kind"], string, LineageEdgeRow["to_kind"]][] = [
  ["harvested_from", "batch", "B-A", "harvest"], ["split_into", "harvest", "H-B-A", "chromatography_cycle"], ["pooled_into", "chromatography_cycle", "C-B-A-1", "pool"], ["drawn_as", "pool", "P1", "sample"],
];

describe("S4 batch 3b C47: the one-hop step reads lot and equipment edges, not derivation edges", () => {
  it.each(DERIVATION)("Given a %s edge that ends at the id of a process event When the uses at D are read Then it is not a use of a lot or an item", (relation, from_kind, from_id, to_kind) => {
    const ds = dataset([edge("consumed_in", "material_lot", "ML-1", "process_event", "PE1", 1), edge(relation, from_kind, from_id, to_kind, "PE1", 2)]);
    expect(usesAt(ds, D).map((u) => `${u.relation}:${u.kind}:${u.id}:${u.batch}`)).toEqual(["consumed_in:material_lot:ML-1:B-A"]);
  });

  it.each([
    ["consumed_in", "material_lot", "ML-1", "process_event", "PE1"], ["seeded_from", "material_lot", "SL-1", "batch", "B-A"], ["used_in", "equipment", "TL-1", "process_event", "PE1"],
  ] as const)("Given a %s edge When the uses at D are read Then it is a use, as before (the lot and equipment set)", (relation, from_kind, from_id, to_kind, to_id) => {
    const ds = dataset([edge(relation, from_kind, from_id, to_kind, to_id, 1)]);
    expect(usesAt(ds, D).map((u) => `${u.relation}:${u.kind}:${u.id}:${u.batch}`)).toEqual([`${relation}:${from_kind}:${from_id}:B-A`]);
  });
});

describe("S4 batch 3b C47, read again in batch 5: the recorded derivation edges of FX12p add only the downstream items of the sibling to the walk-back", () => {
  const C = (CONFIGS.find((c) => c.name === "C") as (typeof CONFIGS)[number]).config;
  const ds = record({ events: FX12P_OBSERVABLE, sensors: [], qualifications: VALID_QUALIFICATIONS, breakout: FX12P_MASTER }, C);
  const lotsOnly: RecordedDataset = { ...ds, lineage_edge: (ds.lineage_edge ?? []).filter((e) => ["seeded_from", "consumed_in", "used_in"].includes(e.relation)) };
  const signal = signalsOf(FX12P_OBSERVABLE)[0] as NonNullable<ReturnType<typeof signalsOf>[0]>;
  const downstream = (i: { kind: string; id: string }): boolean =>
    ["harvest", "chromatography_cycle", "pool", "sample"].includes(i.kind) || (i.kind === "result" && ds.result.find((r) => r.result_id === i.id)?.request_id === "P1-S1");

  it("Given the dataset of C with its seven derivation edges and the same dataset without them When the walk-back runs at D = 353 h Then the two walks differ by the six downstream items of FX12p, all of direction 3, and by nothing else", () => {
    expect((ds.lineage_edge ?? []).length - (lotsOnly.lineage_edge ?? []).length).toBe(7);
    const withEdges = walkBack(ds, signal, H(353), H(12));
    const without = walkBack(lotsOnly, signal, H(353), H(12));
    expect(withEdges.items.filter((i) => !downstream(i))).toEqual(without.items);
    expect(without.items.some(downstream)).toBe(false);
    expect(withEdges.items.filter(downstream).map((i) => `${i.direction}:${i.kind}`).sort()).toEqual(["3:chromatography_cycle", "3:harvest", "3:pool", "3:result", "3:result", "3:sample"]);
    expect({ ...withEdges, items: [] }).toEqual({ ...without, items: [] });
  });
});
