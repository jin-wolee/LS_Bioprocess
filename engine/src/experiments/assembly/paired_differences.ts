import { quantile } from "../../evaluate/stats.ts";
import type { ExperimentReport, PairedRow, Row } from "../../generated/experiment_report.schema";

// Two records of a report compared seed by seed (spec section 8, "Paired differences between two records"): the same seed gives every record the same truth run, so the comparison is the difference of each
// seed and its median, and not the difference of the two medians. This module pairs and summarises; the report step reads the shares from the cells. Reported, never gated.

type PairedDifference = ExperimentReport["paired_differences"][number];
type Excluded = PairedRow["excluded"][number];

/** Why a record has no value of a metric at one seed: the status the row of the metric would have for that seed alone. */
export type NoValue = Exclude<Row["status"], "reported">;

/** One record over its seeds: the hash of the truth run of each and its shares by metric path (0 to 1), or why a share has no value. */
export interface PairRecord {
  id: string;
  seeds: ReadonlyMap<number, { truth_log_hash: string; shares: ReadonlyMap<string, number | NoValue> }>;
}

/** The order of the reasons (spec section 8): the first that holds for a seed is the one given, and the report lists them in it. */
const NO_VALUE: readonly NoValue[] = ["not_modelled", "not_applicable", "not_evaluable", "none_occurred"];
const REASONS: readonly Excluded["reason"][] = ["seed_missing", "truth_log_differs", ...NO_VALUE];

const REASON_TEXT: Record<Excluded["reason"], string> = {
  seed_missing: "the seed is missing in a record",
  truth_log_differs: "the two records of the seed come from different truth runs",
  not_modelled: "no ledger rate for this type in a production run",
  not_applicable: "the metric does not exist for a record",
  not_evaluable: "a record cannot evaluate the metric",
  none_occurred: "the denominator is zero in a record",
};

/** Two records to compare, and the same two in the order of the run. */
interface Pair {
  comparison: PairRecord;
  baseline: PairRecord;
  in_order: readonly [PairRecord, PairRecord];
}

/** The difference of one seed in percentage points, or why the seed gives no pair and the records that lies with. */
const differenceAt = (metric: string, seed: number, { comparison, baseline, in_order }: Pair): number | { reason: Excluded["reason"]; records: PairRecord[] } => {
  const missing = in_order.filter((r) => !r.seeds.has(seed));
  if (missing.length > 0) return { reason: "seed_missing", records: missing };
  if (comparison.seeds.get(seed)?.truth_log_hash !== baseline.seeds.get(seed)?.truth_log_hash) return { reason: "truth_log_differs", records: [...in_order] };
  // a metric only the other record has does not exist for this one
  const share = (r: PairRecord) => r.seeds.get(seed)?.shares.get(metric) ?? "not_applicable";
  const reason = NO_VALUE.find((s) => in_order.some((r) => share(r) === s));
  if (reason) return { reason, records: in_order.filter((r) => share(r) === reason) };
  return 100 * ((share(comparison) as number) - (share(baseline) as number));
};

const rowOf = (metric: string, pair: Pair, seeds: readonly number[]): PairedRow => {
  const differences: number[] = [];
  const left: { seed: number; reason: Excluded["reason"]; records: PairRecord[] }[] = [];
  for (const seed of seeds) {
    const d = differenceAt(metric, seed, pair);
    if (typeof d === "number") differences.push(d);
    else left.push({ seed, ...d });
  }
  const [first, second] = pair.in_order;
  // every reason and set of records in the order of the report, so the items need no sorting
  const excluded = REASONS.flatMap((reason) => [[first], [first, second], [second]].flatMap((records): Excluded[] => {
    const of = left.filter((l) => l.reason === reason && l.records.length === records.length && l.records[0] === records[0]).map((l) => l.seed);
    return of.length > 0 ? [{ reason, records: records.map((r) => r.id), seeds: of.sort((a, b) => a - b) }] : [];
  }));
  const valid = differences.length > 0;
  return {
    metric, status: valid ? "reported" : "no_valid_pair", n_pairs: differences.length,
    median: quantile(differences, 0.5), lo: quantile(differences, 0.05), hi: quantile(differences, 0.95), excluded,
    reason: valid ? null : `no valid pair: ${[...new Set(excluded.map((e) => REASON_TEXT[e.reason]))].join("; ")}`,
  };
};

const pairOf = (pair: Pair, seeds: readonly number[]): PairedDifference => {
  const { comparison, baseline } = pair;
  const metrics = new Set([comparison, baseline].flatMap((r) => [...r.seeds.values()].flatMap((s) => [...s.shares.keys()])));
  return { comparison: comparison.id, baseline: baseline.id, unit: "percentage points", n_seeds: seeds.length, rows: [...metrics].map((m) => rowOf(m, pair, seeds)) };
};

/**
 * The pairs of a run, in its order: an ablation (`<preset>_minus_<flag>`) is the baseline of its preset when the preset is in the run; of the other records the first is the baseline of each later one.
 */
export const pairedDifferences = (records: readonly PairRecord[], ablations_of: string, seeds: readonly number[]): PairedDifference[] => {
  const preset = records.find((r) => r.id === ablations_of);
  const isAblation = (r: PairRecord) => r.id.startsWith(`${ablations_of}_minus_`);
  const first = records.find((r) => !(preset && isAblation(r)));
  return records.flatMap((r) => {
    if (preset && isAblation(r)) return [pairOf({ comparison: preset, baseline: r, in_order: records.indexOf(preset) < records.indexOf(r) ? [preset, r] : [r, preset] }, seeds)];
    return first && r !== first ? [pairOf({ comparison: r, baseline: first, in_order: [first, r] }, seeds)] : [];
  });
};
