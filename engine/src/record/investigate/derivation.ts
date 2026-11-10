// The origin query and the forward closure over the four derivation relations (spec section 12.2 rule R9; data_model 12 and 17.5; ADR-0024). NOT BUILT: this is the stub that the red tests of
// S4 batch 1 import (FX10a). S4 batch 4 builds both functions and widens `LineageEdgeRow` and `RecordedDataset` so that a recorded dataset is passed as it is; the shapes below are the minimum the
// two queries read, so a test can hand-build a dataset (tests/FX10a) and the real dataset fits them structurally.

/** The kinds of node on a derivation path. A result is read to its sample by key: `request_id` equals the sample id (data_model 15.6, 17.5). */
export type DerivationKind = "batch" | "harvest" | "chromatography_cycle" | "pool" | "sample" | "result";

export interface DerivationItem {
  kind: DerivationKind;
  id: string;
}

/** The four relations of data_model 17.1, oriented in the direction of derivation: batch to harvest, harvest to cycle, cycle to pool, pool to pool sample. */
export interface DerivationEdge {
  edge_id: string;
  from_kind: DerivationKind;
  from_id: string;
  to_kind: DerivationKind;
  to_id: string;
  relation: "harvested_from" | "split_into" | "pooled_into" | "drawn_as";
  occurred_at: number;
  /** Stored only with the flag `available_at`. */
  available_at: number | null;
}

/** The part of a recorded dataset the two queries read. With `derivation_links` off the dataset holds no derivation edge and the queries return nothing. */
export interface DerivationRecord {
  architecture: { flags: { derivation_links: boolean; available_at: boolean } };
  batch: readonly { batch_id: string }[];
  lineage_edge: readonly DerivationEdge[];
  result: readonly { result_id: string; request_id: string; analyte: string; measured_at: number; available_at: number | null }[];
}

/**
 * The origin set of an item: the `batch` rows reached walking backward along the four relations (rule R9), sorted. `asOf` reads the record as it was at that instant (an edge or a result is
 * known from its `available_at` with the flag `available_at`, else from its valid time); absent, all rows. An item that has no path back, or a record without the flag, gives an empty set.
 */
export const originBatches: (ds: DerivationRecord, item: DerivationItem, asOf?: number) => string[] = () => {
  throw new Error("not built: S4 batch 4");
};

/**
 * The forward closure of a batch (rule R9, data_model 15.4 step 2): along the same four relations to the harvest, cycles, pools and pool samples, then from a pool sample to every version of its
 * results by key. It never walks backward, so a pool that merges an affected batch with a clean one is reached and the clean batch is not implicated; it holds no batch. Sorted by kind and id.
 */
export const derivationClosure: (ds: DerivationRecord, batch_id: string, asOf?: number) => DerivationItem[] = () => {
  throw new Error("not built: S4 batch 4");
};
