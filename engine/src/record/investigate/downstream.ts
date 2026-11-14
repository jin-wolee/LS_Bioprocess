import { resultsAsOf } from "../asof.ts";
import type { ChromatographyCycleRow, RecordedDataset } from "../types.ts";
import { derivationClosure, derivationEdges } from "./derivation.ts";
import type { DerivationRecord } from "./derivation.ts";
import type { ItemKind, WalkItem } from "./types.ts";

// The downstream side of the walk-back and of the holds (spec 12.2 rule R10, 12.7 C51; data_model 15.4 step 2 and 17.1). Recorded side only: everything is read from the recorded tables as of the decision
// time D, through the derivation edges of `derivation.ts`, and nothing here knows the truth world.

/** The part of a recorded dataset the in-hand rule of a harvest reads: the derivation edges and the cycle rows (written at the elution, data_model 17.3). */
type HarvestRecord = Pick<DerivationRecord, "architecture" | "lineage_edge"> & { chromatography_cycle?: readonly Pick<ChromatographyCycleRow, "cycle_id" | "eluted_at">[] };

/** The cycles whose row the record holds at D: the row is written at the elution (data_model 17.3), so a cycle that has started and not eluted has none. */
const elutedAt = (ds: HarvestRecord, D: number): Set<string> => new Set((ds.chromatography_cycle ?? []).filter((c) => c.eluted_at <= D).map((c) => c.cycle_id));

/** The downstream of a batch as of D, labelled with a direction: the forward closure over the four derivation relations, a result only as its latest version known at D (the closure counts every row of a pool sample as a version, rule R9). Empty without the flag `derivation_links`. */
export const downstreamOf = (ds: RecordedDataset, batch_id: string, D: number, direction: 2 | 3, path: string): WalkItem[] => {
  const closure = derivationClosure(ds, batch_id, D);
  if (closure.length === 0) return [];
  const latest = new Set(resultsAsOf(ds, D).map((r) => r.result_id));
  const eluted = elutedAt(ds, D);
  // a cycle is a walk-back item only once its row is known (S5 review 2): the split edge names every planned cycle at the first start, but the row is written at the elution (data_model 17.3)
  return closure.filter((n) => (n.kind !== "result" || latest.has(n.id)) && (n.kind !== "chromatography_cycle" || eluted.has(n.id))).map((n): WalkItem => ({ direction, kind: n.kind, id: n.id, batch: null, path }));
};

/** The kinds that have a target kind for a hold (data_model 17.1): a cycle and a pool sample have none, and the results of a pool sample are held one by one (C25). */
export const HOLD_KINDS = ["batch", "material_lot", "equipment", "result", "harvest", "pool"] as const satisfies readonly ItemKind[];
export type HoldKind = (typeof HOLD_KINDS)[number];

/**
 * Whether a harvest is in hand at D, as the record can tell (spec 12.7 C51: until its last cycle starts). The record knows the cycles of a harvest from the `split_into` edges it holds at D, and that a
 * cycle has started only from its row, written at the elution; so a harvest counts as in hand while it has no cycle known (not yet split) or a cycle with no row at D. A cycle that has started and not eluted
 * is therefore read as not started: a hold is placed on a harvest that the truth may already have consumed, and the evaluator counts it as containment only when it falls before the true start of the last cycle (S5 review 8).
 */
export const harvestInHand = (ds: HarvestRecord, harvest_id: string, D: number): boolean => {
  const cycles = derivationEdges(ds, D).filter((e) => e.relation === "split_into" && e.from_id === harvest_id).map((e) => e.to_id);
  const eluted = elutedAt(ds, D);
  return cycles.length === 0 || cycles.some((c) => !eluted.has(c));
};

/**
 * Whether a hold lands on a walk-back item (rule R10): the item has a target kind, and a harvest is still in hand at D. A pool is held from its forming, which is when its edges exist; a pool result is held
 * whether or not it was released (a released one gets the retro-flag, rule S11).
 */
export const holdable = (ds: RecordedDataset, item: WalkItem, D: number): item is WalkItem & { kind: HoldKind } =>
  (HOLD_KINDS as readonly string[]).includes(item.kind) && (item.kind !== "harvest" || harvestInHand(ds, item.id, D));
