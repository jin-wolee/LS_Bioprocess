import { evaluationSettings } from "../../../evaluate/config.ts";
import type { PoolOriginMetric } from "../../../evaluate/pool_origin.ts";
import { poolOriginMetric } from "../../../evaluate/pool_origin.ts";
import { poolOriginTruth } from "../../../evaluate/pool_truth.ts";
import type { RecordedDataset } from "../../../record/types.ts";
import type { Architecture } from "../../../record/architecture.ts";
import type { Event } from "../../../generated/event.schema";
import { ENGINE_VERSION } from "../../../trace.ts";
import { runSharedHplc } from "../shared_hplc.ts";
import { loadSharedHplcCase, parseSharedHplcConfig } from "../shared_hplc_config.ts";
import { buildSharedHplcReport } from "../shared_hplc_report.ts";
import type { SharedHplcReport } from "../shared_hplc_report.ts";
import { buildPoolGenealogyReport } from "../pool_genealogy_report.ts";
import type { PoolGenealogyReport } from "../pool_genealogy_report.ts";
import type { PoolGenealogySeed } from "../pool_genealogy.ts";
import type { RefValue } from "./catalogue.ts";
import type { Refusal } from "./challenges.ts";
import { poolInputs } from "./lineage_pool.ts";
import { scenarioDoc } from "./setup.ts";
import type { LabData } from "./setup.ts";
import { ablationBaseId, checkRunSeeds } from "./spec.ts";

// The reports of S4 on the Results screen (docs/design/lab_ui.md section 27, item 8). SC10: a run of a scenario with a downstream block also reads the origin of each pool sample from every record it has already made,
// so the report costs no second run (`poolSeedOf` per seed, `poolReportOf` once). SC15: the `shared_hplc` request runs the cases of the SC15 config over the seeds it is given and records no architecture. A build that
// refuses the reports (the public build while a source of their inputs is below main-reread) has no `LabData.pool`, and the request is refused. Plain data only.

/** What `ready` says of the reports: the scenario the cases of SC15 run on (the page asks for SC15 after a run of it) and the ids of the cases in config order; null when the build refuses the reports. */
export interface PoolOffer {
  scenario: string;
  cases: string[];
}

export type SharedHplcAnswer = { ok: true; report: SharedHplcReport; inputs: RefValue[] } | Refusal;

const invalid = (message: string): Refusal => ({ ok: false, code: "invalid_spec", message });

const minSeeds = (data: LabData): number => evaluationSettings(data.evaluation).min_seeds;

/** The offer of this build: the scenario all cases run on must be one it bundles. */
export const poolOffer = (data: LabData): PoolOffer | null => {
  if (data.pool === undefined) return null;
  const config = parseSharedHplcConfig(data.pool.sharedHplc, minSeeds(data));
  const scenarios = [...new Set(config.cases.map((c) => c.scenario))];
  const [scenario] = scenarios;
  if (scenario === undefined || scenarios.length !== 1 || !Object.hasOwn(data.scenarios, scenario)) throw new Error(`the shared-HPLC config names the scenarios ${scenarios.join(", ")}: the lab offers one, and it must be bundled`);
  return { scenario, cases: config.cases.map((c) => c.case_id) };
};

/** The parameters of each profile the cases sweep that the cases do not sweep: the inputs of the profile that every case shares, each with its ledger id. */
const sharedInputs = (data: LabData, swept: readonly string[]): RefValue[] => {
  const byProfile = new Map<string, Set<string>>();
  for (const path of swept) {
    const [, profile, parameter] = path.split(".") as [string, string, string];
    byProfile.set(profile, (byProfile.get(profile) ?? new Set()).add(parameter));
  }
  return [...byProfile].flatMap(([id, parameters]) => {
    const doc = (data.profiles as { profile_id?: string; params?: Record<string, Omit<RefValue, "name">> }[]).find((p) => p.profile_id === id);
    return Object.entries(doc?.params ?? {}).filter(([name]) => !parameters.has(name)).map(([name, p]): RefValue => ({ name, value: p.value, unit: p.unit, ref: p.ref }));
  });
};

/** The `shared_hplc` request: the six cases of the SC15 config over the seeds of the request (the seeds of the run on screen). Truth quantities, so no record is made and no architecture is named. */
export const answerSharedHplc = (data: LabData, raw: { seeds: unknown }): SharedHplcAnswer => {
  if (data.pool === undefined) return invalid("this build does not offer the shared-HPLC report");
  const seeds = checkRunSeeds(raw.seeds);
  if (!seeds.ok) return invalid(seeds.message);
  const min_seeds = minSeeds(data);
  const config = parseSharedHplcConfig(data.pool.sharedHplc, min_seeds);
  const cases = config.cases.map((c) => ({ config: c, scenario: loadSharedHplcCase(c, data.scenarios[c.scenario], data.lookup) }));
  const report = buildSharedHplcReport(runSharedHplc({ cases, seeds: seeds.seeds }), { experiment_id: "lab", min_seeds });
  return { ok: true, report, inputs: sharedInputs(data, config.cases.flatMap((c) => Object.keys(c.set))) };
};

/** One seed of SC10 from what the lab's loop has at hand: the truth origin of each pool sample from the truth log and, for each architecture, what its record returns. */
export const poolSeedOf = (seed: number, truth_log_hash: string, events: readonly Event[], horizon_s: number, architectures: readonly Architecture[], datasets: Readonly<Record<string, RecordedDataset>>): PoolGenealogySeed => {
  const truth = poolOriginTruth(events, horizon_s);
  const cells: PoolOriginMetric[] = architectures.map((a) => poolOriginMetric(datasets[a.id] as RecordedDataset, truth));
  return { seed, truth_log_hash, truth, cells };
};

/** The SC10 report of a lab run and the inputs it rests on (the pool block of the scenario, as the lineage view of a pool sample prints them). */
export const poolReportOf = (data: LabData, scenario: string, scenario_id: string, seeds: readonly number[], architectures: readonly Architecture[], outcomes: PoolGenealogySeed[]): { report: PoolGenealogyReport; inputs: RefValue[] } => ({
  report: buildPoolGenealogyReport({ scenario_id, engine_version: ENGINE_VERSION, seeds: [...seeds], architectures: architectures.map((a) => a.id), outcomes }, { min_seeds: minSeeds(data), ablations_of: ablationBaseId(data) }),
  inputs: poolInputs(scenarioDoc(data, scenario)),
});
