import { evaluationSettings } from "../../src/evaluate/config.ts";
import type { PoolGenealogyInput } from "../../src/experiments/assembly/pool_genealogy.ts";
import { loadProfile } from "../../src/profiles.ts";
import { ABLATIONS, parseArchitecture } from "../../src/record/architecture.ts";
import { loadScenario } from "../../src/scenario.ts";
import { readJson } from "./paths.ts";
import { lookup } from "./scenarios.ts";

// Test-side file access for the SC10 runner (engine/src reads no file): the scenario, the staff profile and the architectures (A, B, C and the eleven ablations of C) in, the plain-data input out.

export const SC10_SCENARIO = "sc10_pool_genealogy";

const preset = (name: string) => parseArchitecture(readJson("data", "scenarios", "architectures", `${name}.json`));

export const loadSc10 = (seeds: readonly number[]): PoolGenealogyInput => {
  const evaluation = evaluationSettings(readJson("data", "scenarios", "evaluation", "default.json"));
  const doc = readJson("data", "scenarios", `${SC10_SCENARIO}.json`);
  return {
    scenario: loadScenario(doc, lookup),
    seeds,
    staff: loadProfile(lookup("staff", (doc as { profiles: { staff: string } }).profiles.staff), "staff").params,
    evaluation,
    architectures: [preset("a_manual"), preset("b_lims_lite"), preset("c_context"), ...ABLATIONS(preset("c_context")).map((x) => x.config)],
  };
};
