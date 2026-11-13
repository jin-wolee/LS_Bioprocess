import { sharedHplcMetrics } from "../../evaluate/shared_hplc.ts";
import type { SharedHplcMetrics } from "../../evaluate/shared_hplc.ts";
import { runScenario } from "../../run.ts";
import type { ScenarioRun } from "../../run.ts";
import type { ScenarioConfig } from "../../scenario.ts";
import { ENGINE_VERSION } from "../../trace.ts";
import { rosterOf } from "./from_run.ts";
import type { SharedHplcCaseConfig } from "./shared_hplc_config.ts";

// Experiment SC15, the shared HPLC (spec 12.5): for each case and seed the truth is run and the four metrics of the shared instrument are read from its log (evaluate/shared_hplc.ts). The metrics are truth
// quantities, the same in every architecture, so no architecture is recorded. The queue policy and A030 are inputs of the case, put into the scenario by `loadSharedHplcCase`; the plant upstream of the
// HPLC (reactors, sampling, harvests, pools) does not depend on them. Open loop only.

const DAY = 86400;

export interface SharedHplcCase {
  config: SharedHplcCaseConfig;
  /** The parsed scenario of the case, with its policy and swept profile parameters; its own `seed` is replaced by each seed of the list. */
  scenario: ScenarioConfig;
}

export interface SharedHplcRunInput {
  cases: readonly SharedHplcCase[];
  seeds: readonly number[];
}

export interface SharedHplcCell {
  seed: number;
  metrics: SharedHplcMetrics;
}

export interface SharedHplcCaseResult {
  case: SharedHplcCase;
  /** One per seed, in the order of the seed list. */
  cells: SharedHplcCell[];
}

export interface SharedHplcResult {
  engine_version: string;
  seeds: number[];
  cases: SharedHplcCaseResult[];
}

/** The metrics of one truth run: the experiment assembly may read the run (spec section 3, rule 2), so it hands the evaluator plain data. */
export const sharedHplcOf = (run: ScenarioRun, scenario: ScenarioConfig): SharedHplcMetrics =>
  sharedHplcMetrics({
    events: run.events, requests: run.l3Input.requests, analyzers: run.l3Input.analyzers, profiles: run.instrumentProfiles,
    days: scenario.process.horizon_s / DAY, roster: rosterOf(scenario.sampling),
  });

export const runSharedHplc = (input: SharedHplcRunInput): SharedHplcResult => ({
  engine_version: ENGINE_VERSION,
  seeds: [...input.seeds],
  cases: input.cases.map((c) => ({ case: c, cells: input.seeds.map((seed) => ({ seed, metrics: sharedHplcOf(runScenario({ ...c.scenario, seed }), c.scenario) })) })),
});
