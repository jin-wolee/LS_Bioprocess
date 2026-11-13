import type { LineageEdgeRow, ResultRow } from "../types.ts";
import { RELATION_SET } from "./relations.ts";

// The origin query and the forward closure over the four derivation relations (spec section 12.2 rule R9; data_model 12 and 17.5; ADR-0024; S4 batch 4). Both read a recorded dataset as it is: the edges
// of `harvested_from`, `split_into`, `pooled_into` and `drawn_as` (the derivation set of `relations.ts`, never the lot and equipment set), and a pool sample to its request and results by key
// (`request_id` equals the sample id, data_model 15.6 and 17.5; the recorded tables store no `aliquot_of` or `measured_in` edge). The shapes below are the part of a dataset they read, so a test can
// hand-build one (FX10a) and a `RecordedDataset` fits them structurally.

/** The kinds of node on a derivation path. A result is read to its sample by key: `request_id` equals the sample id (data_model 15.6, 17.5). */
export type DerivationKind = "batch" | "harvest" | "chromatography_cycle" | "pool" | "sample" | "result";

export interface DerivationItem {
  kind: DerivationKind;
  id: string;
}

/** An edge row of the dataset; the four relations of data_model 17.1 run in the direction of derivation: batch to harvest, harvest to cycle, cycle to pool, pool to pool sample. */
export type DerivationEdge = LineageEdgeRow;

/** The part of a recorded dataset the two queries read. With `derivation_links` off the dataset holds no derivation edge and the queries return nothing. */
export interface DerivationRecord {
  architecture: { flags: { derivation_links: boolean; available_at: boolean } };
  batch: readonly { batch_id: string }[];
  /** Absent without a break-out block or a downstream block. */
  lineage_edge?: readonly DerivationEdge[];
  result: readonly Pick<ResultRow, "result_id" | "request_id" | "analyte" | "measured_at" | "available_at">[];
}

/**
 * Whether a row exists in the record at `asOf` (data_model section 5): with the flag `available_at` from its `available_at`, else from its valid time, the only clock left. No `asOf` reads all rows.
 */
const knownAt = (ds: Pick<DerivationRecord, "architecture">, valid: number, available: number | null, asOf: number | undefined): boolean =>
  asOf === undefined || (ds.architecture.flags.available_at ? available !== null && available <= asOf : valid <= asOf);

/** The derivation edges the record holds at `asOf`; none without the flag. An edge of the lot and equipment set is never one of them (rule R9, C47). */
export const derivationEdges = (ds: Pick<DerivationRecord, "architecture" | "lineage_edge">, asOf: number | undefined): DerivationEdge[] =>
  ds.architecture.flags.derivation_links
    ? (ds.lineage_edge ?? []).filter((e) => RELATION_SET[e.relation] === "derivation" && knownAt(ds, e.occurred_at, e.available_at, asOf))
    : [];

const keyOf = (kind: string, id: string): string => `${kind}:${id}`;

/** The nodes reached from `start` along `next`, the start excluded, each once. */
const reach = (start: DerivationItem, next: (n: DerivationItem) => DerivationItem[]): DerivationItem[] => {
  const seen = new Map<string, DerivationItem>([[keyOf(start.kind, start.id), start]]);
  for (const queue = [start]; queue.length > 0; ) {
    for (const n of next(queue.shift() as DerivationItem)) {
      if (seen.has(keyOf(n.kind, n.id))) continue;
      seen.set(keyOf(n.kind, n.id), n);
      queue.push(n);
    }
  }
  seen.delete(keyOf(start.kind, start.id));
  return [...seen.values()];
};

/**
 * The origin set of an item: the `batch` rows reached walking backward along the four relations (rule R9), sorted. A result is first read to its sample by key. `asOf` reads the record as it was at that
 * instant; absent, all rows. An item that has no path back, a result the record does not hold yet, or a record without the flag, gives an empty set.
 */
export const originBatches = (ds: DerivationRecord, item: DerivationItem, asOf?: number): string[] => {
  const edges = derivationEdges(ds, asOf);
  const parents = new Map<string, DerivationItem[]>();
  for (const e of edges) parents.set(keyOf(e.to_kind, e.to_id), [...(parents.get(keyOf(e.to_kind, e.to_id)) ?? []), { kind: e.from_kind as DerivationKind, id: e.from_id }]);
  let start: DerivationItem | undefined = item;
  if (item.kind === "result") {
    const r = ds.result.find((x) => x.result_id === item.id && knownAt(ds, x.measured_at, x.available_at, asOf));
    start = r && { kind: "sample", id: r.request_id };
  }
  if (start === undefined) return [];
  const rows = new Set(ds.batch.map((b) => b.batch_id));
  return reach(start, (n) => parents.get(keyOf(n.kind, n.id)) ?? [])
    .filter((n) => n.kind === "batch" && rows.has(n.id))
    .map((n) => n.id)
    .sort();
};

/**
 * The forward closure of a batch (rule R9, data_model 15.4 step 2): along the same four relations to the harvest, cycles, pools and pool samples, then from a pool sample to every version of its
 * results by key. It never walks backward, so a pool that merges an affected batch with a clean one is reached and the clean batch is not implicated; it holds no batch. Sorted by kind and id.
 */
export const derivationClosure = (ds: DerivationRecord, batch_id: string, asOf?: number): DerivationItem[] => {
  const children = new Map<string, DerivationItem[]>();
  for (const e of derivationEdges(ds, asOf)) children.set(keyOf(e.from_kind, e.from_id), [...(children.get(keyOf(e.from_kind, e.from_id)) ?? []), { kind: e.to_kind as DerivationKind, id: e.to_id }]);
  const results = (sample: string): DerivationItem[] =>
    ds.result.filter((r) => r.request_id === sample && knownAt(ds, r.measured_at, r.available_at, asOf)).map((r) => ({ kind: "result", id: r.result_id }));
  return reach({ kind: "batch", id: batch_id }, (n) => (n.kind === "sample" ? results(n.id) : (children.get(keyOf(n.kind, n.id)) ?? [])))
    .sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
};
