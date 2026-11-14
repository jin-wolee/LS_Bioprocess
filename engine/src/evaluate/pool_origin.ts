import { originBatches } from "../record/investigate/derivation.ts";
import type { DerivationRecord } from "../record/investigate/derivation.ts";
import type { PoolOriginTruth } from "./pool_truth.ts";

// The SC10 metric: lineage-query exact reconstruction of pool samples (spec section 12.2 rule R8). The unit is the pool sample and the record is read as of now (all rows), as the request-level
// metrics of section 8 are. The record's origin set of a sample is asked of the origin query (record/investigate/derivation.ts); the truth origin set and the results the truth measured come from the truth
// log (`pool_truth.ts`) and are never read from the recorded side. Evaluator side: the recorded dataset is only what is asked.

export interface PoolOriginMetric {
  /** Samples whose origin set equals the truth set and whose record holds a result for every analyte of the pool truth map (titer and sec_hmw, rule R4), measured or not. */
  exact: number;
  /** All pool samples drawn (the denominator). */
  total: number;
  denominator: string;
  /** Exclusive counts of the samples that are not exact (rule R8), over `total`: no origin, extra origin, partial, result missing. */
  shares: { no_origin: number; extra_origin: number; partial: number; result_missing: number };
  /** Pool results measured after the horizon end (rule R6). */
  after_horizon: number;
}

export const POOL_SAMPLES_DENOMINATOR = "all pool samples drawn";

/** Which share a sample that is not exact belongs to. The order is the rule's: an empty set first, then an extra batch, then a missing one, and only then a missing result. */
const shareOf = (found: readonly string[], truth: readonly string[]): keyof PoolOriginMetric["shares"] => {
  if (found.length === 0) return "no_origin";
  if (found.some((b) => !truth.includes(b))) return "extra_origin";
  if (truth.some((b) => !found.includes(b))) return "partial";
  return "result_missing";
};

export const poolOriginMetric = (ds: DerivationRecord, truth: PoolOriginTruth): PoolOriginMetric => {
  const shares = { no_origin: 0, extra_origin: 0, partial: 0, result_missing: 0 };
  let exact = 0;
  for (const s of truth.samples) {
    const found = originBatches(ds, { kind: "sample", id: s.sample_id });
    const sameOrigin = found.length === s.origin.length && s.origin.every((b) => found.includes(b));
    const resultsHeld = s.analytes.every((analyte) => ds.result.some((r) => r.request_id === s.sample_id && r.analyte === analyte));
    if (sameOrigin && resultsHeld) exact += 1;
    else shares[shareOf(found, s.origin)] += 1;
  }
  return { exact, total: truth.samples.length, denominator: POOL_SAMPLES_DENOMINATOR, shares, after_horizon: truth.samples.flatMap((s) => s.results).filter((r) => r.measured_at > truth.horizon_s).length };
};
