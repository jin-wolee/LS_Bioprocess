// The SC10 metric: lineage-query exact reconstruction of pool samples (spec section 12.2 rule R8). NOT BUILT: this is the stub that the red tests of S4 batch 1 import (FX10b). S4 batch 4 builds it
// and reads the dataset through the origin query of record/investigate/derivation.ts. Evaluator side: it reads the truth origin of each pool sample, which the recorded side never sees.

/**
 * The part of a recorded dataset the metric reads: the shape of `DerivationRecord` in record/investigate/derivation.ts, written out here because Guard 6 of engine/tests/evaluate/gaming_guards.test.ts
 * lets this folder import a short list of recorder modules, and that one is not on it. S4 batch 4 replaces this by the import and adds the module to the list, on purpose.
 */
export interface PoolRecord {
  architecture: { flags: { derivation_links: boolean; available_at: boolean } };
  batch: readonly { batch_id: string }[];
  lineage_edge: readonly { edge_id: string; from_kind: string; from_id: string; to_kind: string; to_id: string; relation: string; occurred_at: number; available_at: number | null }[];
  result: readonly { result_id: string; request_id: string; analyte: string; measured_at: number; available_at: number | null }[];
}

/** What the truth log says of one pool sample: the batches whose material is in it, and the results it measured (analyte and instant). */
export interface PoolSampleTruth {
  sample_id: string;
  origin: readonly string[];
  results: readonly { analyte: string; measured_at: number }[];
}

export interface PoolOriginMetric {
  /** Samples whose origin set equals the truth set and whose record holds a result for every analyte the truth measured. */
  exact: number;
  /** All pool samples drawn (the denominator). */
  total: number;
  /** Exclusive counts of the samples that are not exact (rule R8): no origin, extra origin, partial, result missing. */
  shares: { no_origin: number; extra_origin: number; partial: number; result_missing: number };
  /** Pool results measured after the horizon end (rule R6). */
  after_horizon: number;
}

export const poolOriginMetric: (ds: PoolRecord, truth: { samples: readonly PoolSampleTruth[]; horizon_s: number }) => PoolOriginMetric = () => {
  throw new Error("not built: S4 batch 4");
};
