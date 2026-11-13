import type { EvaluationSettings } from "../../evaluate/config.ts";
import { poolOriginMetric } from "../../evaluate/pool_origin.ts";
import type { PoolOriginMetric } from "../../evaluate/pool_origin.ts";
import { poolOriginTruth } from "../../evaluate/pool_truth.ts";
import type { PoolOriginTruth } from "../../evaluate/pool_truth.ts";
import type { Params } from "../../profiles.ts";
import type { Architecture } from "../../record/architecture.ts";
import type { ReviewTiming } from "../../record/review.ts";
import { runScenario } from "../../run.ts";
import type { ScenarioConfig } from "../../scenario.ts";
import { ENGINE_VERSION, logHash } from "../../trace.ts";
import { rosterOf, seedInputFromRun } from "./from_run.ts";
import { runSeed } from "./run_seed.ts";

// Experiment SC10, pool genealogy (spec 12.5 and 12.2 rule R8): for each seed the truth is run once and shared by every architecture. Each architecture records the events, validates and reviews as in
// experiment 1, and then the metric asks the recorded dataset for the origin of each pool sample (the origin query of record/investigate/derivation.ts) and compares it with the truth origin set, which
// comes from the truth log (`poolOriginTruth`). The recorded side never sees the truth set. The truth log hash is the same before and after all architectures, as in experiment 1.

const DAY = 86400;

export interface PoolGenealogyInput {
  /** The parsed scenario, with a downstream block; its own `seed` is replaced by each seed of the list. */
  scenario: ScenarioConfig;
  seeds: readonly number[];
  /** The staff profile of the samplers (A047 sets the label-error rate). */
  staff: Params;
  evaluation: EvaluationSettings;
  /** A, B, C and the ablations of C, in report order. */
  architectures: readonly Architecture[];
  /** The review of held rows (A214, A215): default the next shift start. The metric does not read a held row's state, so this only keeps the record as in experiment 1. */
  review?: { timing?: ReviewTiming; reject_also?: readonly string[] };
}

export interface PoolGenealogySeed {
  seed: number;
  /** The hash of the truth log, taken before the first architecture; the same value was read again after the last one. */
  truth_log_hash: string;
  /** The truth side of the metric: the origin set and the results of each pool sample, and the horizon. */
  truth: PoolOriginTruth;
  /** One per architecture, in the order of `architectures`. */
  cells: PoolOriginMetric[];
}

export interface PoolGenealogyResult {
  scenario_id: string;
  engine_version: string;
  seeds: number[];
  /** The ids of the architectures, in the order of the cells. */
  architectures: string[];
  outcomes: PoolGenealogySeed[];
}

export const runPoolGenealogy = async (input: PoolGenealogyInput): Promise<PoolGenealogyResult> => {
  const id = input.scenario.scenario_id;
  if (!input.scenario.downstream) throw new Error(`pool genealogy: the scenario ${id} has no downstream block`);
  const outcomes: PoolGenealogySeed[] = [];
  for (const seed of input.seeds) {
    const run = runScenario({ ...input.scenario, seed });
    const truth_log_hash = await logHash(run.events);
    const out = runSeed(seedInputFromRun(run, {
      scenario_id: id, staff: input.staff, evaluation: input.evaluation, architectures: input.architectures, days: input.scenario.process.horizon_s / DAY,
      review: { roster: rosterOf(input.scenario.sampling), timing: input.review?.timing ?? "next_shift_start", reject_also: [...(input.review?.reject_also ?? [])] },
    }));
    const truth = poolOriginTruth(run.events, input.scenario.process.horizon_s);
    const cells = input.architectures.map((a) => poolOriginMetric(out.datasets[a.id] as NonNullable<(typeof out.datasets)[string]>, truth));
    const after = await logHash(run.events);
    if (after !== truth_log_hash) throw new Error(`pool genealogy: the truth log of seed ${seed} changed while the architectures were recorded (${truth_log_hash} before, ${after} after)`);
    outcomes.push({ seed, truth_log_hash, truth, cells });
  }
  return { scenario_id: id, engine_version: ENGINE_VERSION, seeds: [...input.seeds], architectures: input.architectures.map((a) => a.id), outcomes };
};
