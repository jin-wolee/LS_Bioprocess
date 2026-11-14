import { quantile } from "../../evaluate/stats.ts";
import type { SharedHplcMetrics } from "../../evaluate/shared_hplc.ts";
import type { SharedHplcReport } from "../../generated/shared_hplc_report.schema";
import type { SharedHplcCaseResult, SharedHplcResult } from "./shared_hplc.ts";

// The pairs of SC15 (spec 12.5; review findings AE-9 and FK-8): a FIFO case and a method_grouping case that sweep the same inputs are a pair, and the report says what changes between them seed by seed, not
// only what each case shows alone. Per pair: in how many of the seeds run the HPLC schedules differ (a count out of the seeds run), and the paired difference of each seed (method_grouping minus FIFO) of the
// 90th percentile of the hold time by method and of the changeovers per staffed day, as the median and the spread across the seeds where both cases define the value (the quantiles of every row of the report).
// The figures hold for the timetable of the scenario and the seeds run, and are reported, never gated.

type Pair = SharedHplcReport["pairs"][number];

/** The swept inputs of a case as one key: two cases are a pair when they sweep the same inputs to the same values. */
const sweepOf = (c: SharedHplcCaseResult): string => JSON.stringify(Object.entries(c.case.config.set).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** The paired differences of one metric over the seeds of two cases (cell i of each is seed i): the seeds where both are defined. */
const differences = (fifo: SharedHplcCaseResult, grouping: SharedHplcCaseResult, pick: (m: SharedHplcMetrics) => number | null): number[] =>
  fifo.cells.flatMap((f, i) => {
    const a = pick(f.metrics);
    const b = pick((grouping.cells[i] as SharedHplcCaseResult["cells"][number]).metrics);
    return a === null || b === null ? [] : [b - a];
  });

export const pairsOf = (result: SharedHplcResult): Pair[] =>
  result.cases.flatMap((grouping): Pair[] => {
    if (grouping.case.config.policy !== "method_grouping") return [];
    const fifo = result.cases.find((c) => c.case.config.policy === "fifo" && sweepOf(c) === sweepOf(grouping));
    if (fifo === undefined) return [];
    const methods = Object.keys((fifo.cells[0] as SharedHplcCaseResult["cells"][number] | undefined)?.metrics.hold_time ?? {});
    const picks: [string, (m: SharedHplcMetrics) => number | null][] = [
      ...methods.map((method): [string, (m: SharedHplcMetrics) => number | null] => [`hold_time.${method}.p90_s`, (m) => m.hold_time[method]?.p90_s ?? null]),
      ["changeovers", (m) => m.changeovers.value],
    ];
    return [{
      fifo_case_id: fifo.case.config.case_id,
      grouping_case_id: grouping.case.config.case_id,
      inputs: Object.entries(grouping.case.config.set).map(([name, p]) => ({ name, value: p.value, unit: p.unit, ref: p.ref })),
      schedules_differ: { count: fifo.cells.filter((f, i) => f.schedule !== (grouping.cells[i] as SharedHplcCaseResult["cells"][number]).schedule).length, of: result.seeds.length },
      rows: picks.map(([metric, pick]) => {
        const d = differences(fifo, grouping, pick);
        return { metric, n_seeds: result.seeds.length, n_defined: d.length, median: quantile(d, 0.5), lo: quantile(d, 0.05), hi: quantile(d, 0.95) };
      }),
    }];
  });
