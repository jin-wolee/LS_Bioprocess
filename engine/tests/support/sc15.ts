import { evaluationSettings } from "../../src/evaluate/config.ts";
import type { SharedHplcRunInput } from "../../src/experiments/assembly/shared_hplc.ts";
import { loadSharedHplcCase, parseSharedHplcConfig } from "../../src/experiments/assembly/shared_hplc_config.ts";
import type { SharedHplcExperimentConfig } from "../../src/experiments/assembly/shared_hplc_config.ts";
import { readJson } from "./paths.ts";
import { lookup } from "./scenarios.ts";

// Test-side file access for the SC15 runner (engine/src reads no file): the experiment config in, the plain-data input of the shared-HPLC experiment out.

export interface SharedHplcExperiment {
  config: SharedHplcExperimentConfig;
  input: SharedHplcRunInput;
  /** The seed minimum of the report (A103). */
  min_seeds: number;
}

export const loadSc15 = (configDoc: unknown): SharedHplcExperiment => {
  const evaluation = evaluationSettings(readJson("data", "scenarios", "evaluation", "default.json"));
  const config = parseSharedHplcConfig(configDoc, evaluation.min_seeds);
  return {
    config,
    min_seeds: evaluation.min_seeds,
    input: { seeds: config.seeds, cases: config.cases.map((c) => ({ config: c, scenario: loadSharedHplcCase(c, readJson("data", "scenarios", `${c.scenario}.json`), lookup) })) },
  };
};
