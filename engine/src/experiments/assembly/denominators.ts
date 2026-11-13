import { denominatorsOf } from "../../evaluate/aggregate.ts";
import type { Cell } from "../../evaluate/aggregate.ts";
import { quantile } from "../../evaluate/stats.ts";

// The denominators of a report of S4 (SC10 and SC15, spec section 8: no share and no ratio without its denominator): the wording of each and its count across the seeds, as the reports print them.

export interface DenominatorRow {
  metric: string;
  denominator: string;
  min: number;
  median: number;
  max: number;
}

/** One entry per share or ratio of the cells. A report whose cells hold none is refused: it would print figures with no denominator at all, and its schema asks for at least one. */
export const denominatorRows = (cells: readonly Cell[]): [DenominatorRow, ...DenominatorRow[]] => {
  const [first, ...rest] = [...denominatorsOf(cells)].map(([metric, d]): DenominatorRow => ({ metric, denominator: d.text, min: Math.min(...d.counts), median: quantile(d.counts, 0.5) as number, max: Math.max(...d.counts) }));
  if (first === undefined) throw new Error("report: the cells hold no share or ratio, so there is no denominator to print (spec section 8)");
  return [first, ...rest];
};
