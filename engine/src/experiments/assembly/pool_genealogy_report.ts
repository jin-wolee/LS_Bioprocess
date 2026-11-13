import { INTERVAL_TEXT, aggregate, denominatorsOf } from "../../evaluate/aggregate.ts";
import type { AggregateTable, Cell } from "../../evaluate/aggregate.ts";
import type { PoolOriginMetric } from "../../evaluate/pool_origin.ts";
import { ratio } from "../../evaluate/ratio.ts";
import { quantile } from "../../evaluate/stats.ts";
import type { PoolGenealogyResult } from "./pool_genealogy.ts";

// The report of SC10, pool genealogy (spec 8, 12.2 rule R8 and 12.5): per architecture the median and the spread across seeds of the exact share and of the four exclusive shares of the samples that are not
// exact, each with its denominator, and the count of pool results measured after the horizon end. It is the seed-aggregate table of experiment 1 (evaluate/aggregate.ts), fed with the cells of the metric.
// Reported, never gated: it orders no architectures (no ranks) and has no composite score (spec 8, anti-gaming rule 8).

export interface PoolGenealogyReportHead {
  /** The seed minimum of the report (A103). */
  min_seeds: number;
  /** The preset whose ablations carry the id `<preset>_minus_<flag>` (architecture.ts `ablate`). */
  ablations_of: string;
}

export interface PoolGenealogyArchitecture {
  id: string;
  role: "preset" | "ablation";
  ablated_flag: string | null;
  table: AggregateTable;
  /** The denominator of every share: its wording and its count across the seeds (spec 8: no metric without one). */
  denominators: { metric: string; denominator: string; min: number; median: number; max: number }[];
}

export interface PoolGenealogyReport {
  experiment_id: string;
  scenario_id: string;
  engine_version: string;
  seeds: number[];
  n_seeds: number;
  min_seeds: number;
  meets_min_seeds: boolean;
  interval: string;
  /** The inputs of the scenario that the result rests on, with their ledger ids (invariant 3). */
  inputs: string[];
  notes: string[];
  architectures: PoolGenealogyArchitecture[];
}

const INPUTS = ["Protein A cycles (A052)", "pool titer (A230)", "pool SEC HMW share (A231 (provisional))", "cycle plan (A232)", "pooling plan (A233)", "pool sample delay (A234)"];

const NOTES = [
  "Stochastic comparison over the seed list, never a gate. No test asserts an ordering across architectures from these rows (spec sections 6 and 8, anti-gaming rule 8). The report orders no architectures and carries no composite score.",
  "The unit is the pool sample, read as of now (all rows of the record). A sample is exact when the batches reached walking backward along harvested_from, split_into, pooled_into and drawn_as equal the batches of the truth log and the record holds a result for every analyte the truth log measured. A sample that is not exact is in exactly one share: no origin, extra origin, partial or result missing, in that order of precedence.",
  "The count of pool results measured after the horizon end is a count, not a share: the queue is not cut at the horizon (spec 12.2, rule R6).",
  "The cycle plan, the pooling plan and the pool sample delay have no source (A232, A233, A234): they are test design choices of the scenario, printed here as inputs, and not findings.",
  "A simulation result of the stated scenario and seeds on synthetic data; not a statement about any real plant.",
];

/** A metric of the cell as the seed aggregate reads it: ratios over the denominator "all pool samples drawn", and the count after the horizon. */
const cellOf = (scenario_id: string, architecture: string, seed: number, m: PoolOriginMetric): Cell => ({
  scenario_id, architecture, seed,
  metrics: {
    exact: ratio(m.exact, m.total, m.denominator),
    shares: Object.fromEntries(Object.entries(m.shares).map(([k, n]) => [k, ratio(n, m.total, m.denominator)])),
    after_horizon: m.after_horizon,
  },
});

export const buildPoolGenealogyReport = (result: PoolGenealogyResult, head: PoolGenealogyReportHead): PoolGenealogyReport => {
  const prefix = `${head.ablations_of}_minus_`;
  return {
    experiment_id: "sc10", scenario_id: result.scenario_id, engine_version: result.engine_version, seeds: [...result.seeds], n_seeds: result.seeds.length, min_seeds: head.min_seeds,
    meets_min_seeds: result.seeds.length >= head.min_seeds, interval: INTERVAL_TEXT, inputs: INPUTS, notes: NOTES,
    architectures: result.architectures.map((id, i): PoolGenealogyArchitecture => {
      const cells = result.outcomes.map((o) => cellOf(result.scenario_id, id, o.seed, o.cells[i] as PoolOriginMetric));
      const ablation = id.startsWith(prefix);
      return {
        id, role: ablation ? "ablation" : "preset", ablated_flag: ablation ? id.slice(prefix.length) : null, table: aggregate(cells, head.min_seeds),
        denominators: [...denominatorsOf(cells)].map(([metric, d]) => ({ metric, denominator: d.text, min: Math.min(...d.counts), median: quantile(d.counts, 0.5) as number, max: Math.max(...d.counts) })),
      };
    }),
  };
};
