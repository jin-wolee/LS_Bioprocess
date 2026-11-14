import type { Event } from "../generated/event.schema";

// The truth side of the SC10 metric (spec 12.2 rule R8): for each pool sample, the batches whose material is in it and the results the truth log measured for it. Evaluator side: it reads the truth
// log (the harvest of each batch, the split into cycles, the pool and the sample drawn from it), which the recorded side never sees as truth; the recorded origin set is asked of the dataset by the
// origin query and compared with this one in `pool_origin.ts`.

/** What the truth log says of one pool sample: the batches whose material is in it (sorted), the analytes of its truth map (sorted), and the results it measured (analyte and instant), in log order. */
export interface PoolSampleTruth {
  sample_id: string;
  origin: readonly string[];
  /** The keys of the pool truth map (rule R4): the analytes the record must hold a result for, whether or not the truth run measured each (S5 review finding 5). */
  analytes: readonly string[];
  results: readonly { analyte: string; measured_at: number }[];
}

export interface PoolOriginTruth {
  samples: readonly PoolSampleTruth[];
  /** The end of the horizon, in seconds (rule R6). */
  horizon_s: number;
}

/**
 * The pool samples of a truth log, in the order they were drawn. A cycle belongs to the harvest that split into it, and a harvest to its batch; the origin of a pool sample is the batches of the cycles
 * of its pool. A log with no downstream event has none.
 */
export const poolOriginTruth = (events: readonly Event[], horizon_s: number): PoolOriginTruth => {
  const batchOf = new Map<string, string>();
  const harvestOf = new Map<string, string>();
  const cyclesOf = new Map<string, readonly string[]>();
  const drawn: { sample_id: string; pool_id: string; analytes: string[] }[] = [];
  const measured = new Map<string, { analyte: string; measured_at: number }[]>();
  for (const e of events) {
    if (e.type === "harvest_item_created") batchOf.set(e.harvest_id, e.batch_id);
    else if (e.type === "harvest_split") for (const c of e.cycle_ids) harvestOf.set(c, e.harvest_id);
    else if (e.type === "pool_formed") cyclesOf.set(e.pool_id, e.cycle_ids);
    else if (e.type === "pool_sample_drawn") drawn.push({ sample_id: e.sample_id, pool_id: e.pool_id, analytes: Object.keys(e.true_state).sort() });
    else if (e.type === "result_measured") measured.set(e.request_id, [...(measured.get(e.request_id) ?? []), { analyte: e.analyte, measured_at: e.t }]);
  }
  return {
    samples: drawn.map(({ sample_id, pool_id, analytes }): PoolSampleTruth => ({
      sample_id,
      analytes,
      origin: [...new Set((cyclesOf.get(pool_id) ?? []).map((c) => batchOf.get(harvestOf.get(c) as string) as string))].sort(),
      results: measured.get(sample_id) ?? [],
    })),
    horizon_s,
  };
};
