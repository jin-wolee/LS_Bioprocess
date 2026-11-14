import type { DerivationEdge, DerivationItem, DerivationRecord } from "../../src/record/investigate/derivation.ts";
import { H } from "./breakout_streams.ts";

// The hand-built recorded dataset of FX10a and FX10b (spec 12.4): three batches, five cycles, two pools, two pool samples. Plain data, not a recorder output: the recorder learns the downstream
// events in S4 batch 3. Every instant is the hour of the spec text turned into seconds by `H`; the edges carry the instants of data_model 17.3 (`harvested_from` at the harvest, `split_into` at the split
// for every cycle of the harvest at once, `pooled_into` at the forming of the pool, `drawn_as` at the draw), and with the flag `available_at` their `available_at` is that same instant.
//
//   H-B1 336 h, splits 337 h into C-B1-1 (337-339) and C-B1-2 (339-341).   H-B2 337 h, splits 338 h into C-B2-1 (338-340) and C-B2-2 (340-342).   H-B3 338 h, splits 339 h into C-B3-1 (339-341).
//   P1 = {C-B1-1, C-B1-2, C-B2-1}, formed 342 h = the last end (341 h) + 1 h.   P2 = {C-B2-2, C-B3-1}, formed 343 h = the last end (342 h) + 1 h.
//   P1-S1 drawn 342.5 h, P2-S1 343.5 h (A234 of 30 min). Each has a `titer` result 60 s after its draw and a `sec_hmw` result 240 s after it (R1 to R4), available_at = measured_at.

type Relation = DerivationEdge["relation"];
/** A hand-built dataset always lists its edges (the real one omits the table without a break-out or downstream block). */
type Fx10Record = DerivationRecord & { lineage_edge: readonly DerivationEdge[] };
let counter = 0;
const edge = (relation: Relation, from_kind: DerivationEdge["from_kind"], from_id: string, to_kind: DerivationEdge["to_kind"], to_id: string, hours: number): DerivationEdge =>
  ({ edge_id: `E${++counter}`, from_kind, from_id, to_kind, to_id, relation, occurred_at: H(hours), available_at: H(hours) });

const edges = (): DerivationEdge[] => {
  counter = 0;
  return [
    edge("harvested_from", "batch", "B1", "harvest", "H-B1", 336), edge("harvested_from", "batch", "B2", "harvest", "H-B2", 337), edge("harvested_from", "batch", "B3", "harvest", "H-B3", 338),
    edge("split_into", "harvest", "H-B1", "chromatography_cycle", "C-B1-1", 337), edge("split_into", "harvest", "H-B1", "chromatography_cycle", "C-B1-2", 337),
    edge("split_into", "harvest", "H-B2", "chromatography_cycle", "C-B2-1", 338), edge("split_into", "harvest", "H-B2", "chromatography_cycle", "C-B2-2", 338),
    edge("split_into", "harvest", "H-B3", "chromatography_cycle", "C-B3-1", 339),
    edge("pooled_into", "chromatography_cycle", "C-B1-1", "pool", "P1", 342), edge("pooled_into", "chromatography_cycle", "C-B1-2", "pool", "P1", 342), edge("pooled_into", "chromatography_cycle", "C-B2-1", "pool", "P1", 342),
    edge("pooled_into", "chromatography_cycle", "C-B2-2", "pool", "P2", 343), edge("pooled_into", "chromatography_cycle", "C-B3-1", "pool", "P2", 343),
    edge("drawn_as", "pool", "P1", "sample", "P1-S1", 342.5), edge("drawn_as", "pool", "P2", "sample", "P2-S1", 343.5),
  ];
};

const result = (result_id: string, request_id: string, analyte: string, drawnHours: number, afterDrawS: number) =>
  ({ result_id, request_id, analyte, measured_at: H(drawnHours) + afterDrawS, available_at: H(drawnHours) + afterDrawS });
const RESULTS = [result("R1", "P1-S1", "titer", 342.5, 60), result("R2", "P1-S1", "sec_hmw", 342.5, 240), result("R3", "P2-S1", "titer", 343.5, 60), result("R4", "P2-S1", "sec_hmw", 343.5, 240)];
const BATCHES = [{ batch_id: "B1" }, { batch_id: "B2" }, { batch_id: "B3" }];

/** Architecture C: `derivation_links` on, and `available_at` on (the as-of reads of FX10a). */
export const FX10_ON: Fx10Record = { architecture: { flags: { derivation_links: true, available_at: true } }, batch: BATCHES, lineage_edge: edges(), result: RESULTS };
/**
 * Architectures A and B and C minus `derivation_links`: the pool samples, their requests and results are written in every architecture (data_model 17.2), the harvests, cycles, pools and edges are not.
 * `available_at` stays on, so the only difference to FX10_ON is the flag.
 */
export const FX10_OFF: Fx10Record = { architecture: { flags: { derivation_links: false, available_at: true } }, batch: BATCHES, lineage_edge: [], result: RESULTS };
/** FX10b forced variant 1: the edge from C-B2-1 to P1 is dropped, so P1-S1 has the origin {B1}. */
export const FX10_DROPPED: Fx10Record = { ...FX10_ON, lineage_edge: FX10_ON.lineage_edge.filter((e) => !(e.from_id === "C-B2-1" && e.to_id === "P1")) };
/** FX10b forced variant 2: an edge from C-B3-1 to P1 is added at the forming of P1, so P1-S1 has the origin {B1, B2, B3}. */
export const FX10_ADDED: Fx10Record = { ...FX10_ON, lineage_edge: [...FX10_ON.lineage_edge, { edge_id: "E-X", from_kind: "chromatography_cycle", from_id: "C-B3-1", to_kind: "pool", to_id: "P1", relation: "pooled_into", occurred_at: H(342), available_at: H(342) }] };

/** The truth side of the two pool samples: the batches whose material is in each, and the results measured (the instants of FX10_ON). The horizon is a test design choice, 29 d. */
export const FX10_TRUTH = {
  samples: [
    { sample_id: "P1-S1", analytes: ["sec_hmw", "titer"], origin: ["B1", "B2"], results: [{ analyte: "titer", measured_at: H(342.5) + 60 }, { analyte: "sec_hmw", measured_at: H(342.5) + 240 }] },
    { sample_id: "P2-S1", analytes: ["sec_hmw", "titer"], origin: ["B2", "B3"], results: [{ analyte: "titer", measured_at: H(343.5) + 60 }, { analyte: "sec_hmw", measured_at: H(343.5) + 240 }] },
  ],
  horizon_s: 29 * 86400,
} as const;

/** The instant of FX10a's as-of read: 342.5 h (the draw of P1-S1) plus 120 s. */
export const FX10_AS_OF = H(342.5) + 120;

/** `kind:id` of an item, a result named `result:<request>/<analyte>` by the dataset (the way the walk-back tables of 11.8.4 name a result by its sample). */
export const nameOfItem = (ds: DerivationRecord, item: DerivationItem): string => {
  if (item.kind !== "result") return `${item.kind}:${item.id}`;
  const r = ds.result.find((x) => x.result_id === item.id);
  return `result:${r?.request_id ?? "?"}/${r?.analyte ?? "?"}`;
};
export const namesOf = (ds: DerivationRecord, items: readonly DerivationItem[]): string[] => items.map((i) => nameOfItem(ds, i)).sort();
