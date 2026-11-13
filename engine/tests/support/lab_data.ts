import type { LabData } from "../../src/experiments/assembly/lab/setup.ts";
import { readJson } from "./paths.ts";
import { lookup } from "./scenarios.ts";

// The bundle the lab Worker holds (src/worker/data.ts), read from the files instead of imported: the scenarios of the Setup picker (S4 batch 6: the four of S3 and SC10), the profiles and dialects they can name, A, B and C,
// the evaluation settings, the seed list of experiment 1 and the lab's own raw-layer inputs.

export const LAB_SCENARIOS = ["default", "sc02_shift_burst", "sc03_feed_in_gap", "sc05_one_analyzer_down", "sc10_pool_genealogy"] as const;
export const LAB_PROFILES: readonly (readonly [kind: "bioreactor" | "analyzer" | "staff", id: string])[] = [
  ["bioreactor", "bench_manual"], ["bioreactor", "micro_mini_parallel"], ["bioreactor", "pilot"],
  ["analyzer", "allinone_atline"], ["analyzer", "hplc"], ["analyzer", "hplc_titer_sec"], ["analyzer", "split_cellcounter_metabolite"],
  ["staff", "experienced"], ["staff", "trainee"],
];
export const LAB_DIALECTS = ["allinone_csv", "counter_csv", "cds_table"] as const;

export const labData = (): LabData => ({
  scenarios: Object.fromEntries(LAB_SCENARIOS.map((id) => [id, readJson("data", "scenarios", `${id}.json`)])),
  lookup,
  profiles: LAB_PROFILES.map(([kind, id]) => lookup(kind, id)),
  dialects: Object.fromEntries(LAB_DIALECTS.map((id) => [id, readJson("data", "scenarios", "profiles", "dialect", `${id}.json`)])),
  architectures: ["a_manual", "b_lims_lite", "c_context"].map((name) => readJson("data", "scenarios", "architectures", `${name}.json`)),
  evaluation: readJson("data", "scenarios", "evaluation", "default.json"),
  experiment: readJson("data", "scenarios", "experiments", "experiment1.json"),
  rawLayer: readJson("src", "worker", "raw_layer.json"),
});
