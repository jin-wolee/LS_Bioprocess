import { INTERVAL_TEXT, aggregate, denominatorsOf } from "../../evaluate/aggregate.ts";
import type { AggregateRow } from "../../evaluate/aggregate.ts";
import { quantile } from "../../evaluate/stats.ts";
import type { SharedHplcResult } from "./shared_hplc.ts";

// The report of SC15, the shared HPLC (spec 8 and 12.5): per case the median and the spread across seeds of hold_time of the HPLC visit by method, changeovers per staffed day, the setup share of the busy
// time and utilisation with and without setup, each ratio with its denominator, the seed count and the inputs of the case printed as inputs (the policy and A030). It is the seed-aggregate table of
// experiment 1 (evaluate/aggregate.ts), fed with the cells of the metrics. Reported, never gated: it orders no cases (no ranks) and has no composite score (spec 8, anti-gaming rule 8).

export interface SharedHplcReportHead {
  experiment_id: string;
  /** The seed minimum of the report (A103). */
  min_seeds: number;
}

export interface ReportInput {
  name: string;
  value: string | number;
  unit: string | null;
  ref: string | null;
}

export interface SharedHplcReportCase {
  case_id: string;
  scenario_id: string;
  inputs: ReportInput[];
  rows: AggregateRow[];
  /** The denominator of every ratio: its wording and its count across the seeds (spec 8: no metric without one). */
  denominators: { metric: string; denominator: string; min: number; median: number; max: number }[];
}

export interface SharedHplcReport {
  experiment_id: string;
  engine_version: string;
  seeds: number[];
  n_seeds: number;
  min_seeds: number;
  meets_min_seeds: boolean;
  interval: string;
  notes: string[];
  cases: SharedHplcReportCase[];
}

const NOTES = [
  "Stochastic comparison over the seed list, never a gate. No test asserts an ordering, a sign or a size (spec sections 6 and 8, anti-gaming rule 8). The report orders no cases and carries no composite score.",
  "hold_time of a visit is its run start minus the draw of its sample, first attempt only, so the SEC visit of a pool sample contains its titer visit, the wait and the setup. The median and p90 are over started visits, with the started share beside them; the denominator is every first-attempt visit of that method that the truth run asks for.",
  "The changeover time A030 has no source: it is swept over 30, 60 and 120 min and every value is a test design choice (assumed, grade A). The titer run and injection (A028 (provisional), A029 (provisional)), the SEC run (A229 (provisional)) and the queue policy method_grouping (A035) are inputs of the profile and the case, printed as inputs and not findings.",
  "These are truth quantities of one run, the same in every data architecture; no architecture is recorded in this experiment.",
  "A simulation result of the stated scenario and seeds on synthetic data; not a statement about any real plant.",
];

export const buildSharedHplcReport = (result: SharedHplcResult, head: SharedHplcReportHead): SharedHplcReport => ({
  experiment_id: head.experiment_id, engine_version: result.engine_version, seeds: [...result.seeds], n_seeds: result.seeds.length, min_seeds: head.min_seeds,
  meets_min_seeds: result.seeds.length >= head.min_seeds, interval: INTERVAL_TEXT, notes: NOTES,
  cases: result.cases.map((c): SharedHplcReportCase => {
    const scenario_id = c.case.scenario.scenario_id;
    const cells = c.cells.map((x) => ({ scenario_id, architecture: "none", seed: x.seed, metrics: x.metrics }));
    return {
      case_id: c.case.config.case_id, scenario_id,
      inputs: [{ name: "queue_policy", value: c.case.config.policy, unit: null, ref: null }, ...Object.entries(c.case.config.set).map(([name, p]): ReportInput => ({ name, value: p.value, unit: p.unit, ref: p.ref }))],
      rows: aggregate(cells, head.min_seeds).rows,
      denominators: [...denominatorsOf(cells)].map(([metric, d]) => ({ metric, denominator: d.text, min: Math.min(...d.counts), median: quantile(d.counts, 0.5) as number, max: Math.max(...d.counts) })),
    };
  }),
});
