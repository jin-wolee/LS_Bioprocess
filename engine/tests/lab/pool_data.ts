import type { LabData } from "../../src/experiments/assembly/lab/setup.ts";
import { labData } from "../support/lab_data.ts";
import { readJson } from "../support/paths.ts";

// The bundle of the lab Worker as a build that offers the pool reports has it (src/worker/data.ts bundles the same when the build is local or POOL_PUBLIC is true): the scenario sc10_pool_genealogy and the
// profile hplc_titer_sec are among the scenarios and profiles of `labData()` already; the SC15 config is what a build that refuses the reports leaves out.

export const POOL_SCENARIO = "sc10_pool_genealogy";
export const POOL_CASES = ["fifo_setup_30min", "fifo_setup_60min", "fifo_setup_120min", "method_grouping_setup_30min", "method_grouping_setup_60min", "method_grouping_setup_120min"] as const;

export const poolData = (): LabData => ({ ...labData(), pool: { sharedHplc: readJson("data", "scenarios", "experiments", "sc15.json") } });
