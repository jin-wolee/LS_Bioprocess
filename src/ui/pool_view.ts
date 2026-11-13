import type { PoolGenealogyReport, SharedHplcReport } from "../protocol_pool.ts";
import { axisMax } from "./results_view.ts";
import type { ReportRow } from "./results_view.ts";

// The pure parts of the SC10 and SC15 tables of Results (docs/design/lab_ui.md section 27, item 8): a row of either report as the row of the report of experiment 1, so that the one figure that draws every other
// row draws these too, and the axis the blocks share. Nothing here orders the blocks or combines figures into a score (spec section 8, anti-gaming rules 3 and 8).

export type PoolRow = PoolGenealogyReport["architectures"][number]["table"]["rows"][number];
export type PoolDenominator = PoolGenealogyReport["architectures"][number]["denominators"][number];
export type HplcCase = SharedHplcReport["cases"][number];

/**
 * A row of an S4 report as a figure takes it: reported when some seed defines it, otherwise "none occurred" with no number (never a zero), and with the denominator of the report beside it, its wording and the
 * count per seed (spec section 8: no share without one). A row the report gives no denominator (a count, or a time in seconds) has none.
 */
export const reportRow = (row: PoolRow, denominators: readonly PoolDenominator[]): ReportRow => {
  const d = denominators.find((x) => x.metric === row.metric);
  return {
    metric: row.metric,
    status: row.n_defined > 0 ? "reported" : "none_occurred",
    n_seeds: row.n_seeds,
    n_defined: row.n_defined,
    median: row.median,
    lo: row.lo,
    hi: row.hi,
    denominator: d?.denominator ?? null,
    den: d ? { min: d.min, median: d.median, max: d.max } : null,
    reason: null,
  };
};

/** The axis of a metric shared by every block shown (the architectures of SC10, the cases of SC15), as the Results screen gives every architecture one. */
export const axisFor = (blocks: readonly { rows: readonly ReportRow[] }[], metric: string): number => axisMax(blocks, metric);

/**
 * The rows of one case of SC15 in the groups the card shows: the hold time of the first HPLC visit by method, the changeovers and the setup share, and the utilisation in both windows with and without setup. The
 * instrument count of the utilisation is a fact of the fleet and not a figure, so it is left out. The order of the report is kept inside each group.
 */
export const hplcGroups = (rows: readonly ReportRow[]): { hold: ReportRow[]; work: ReportRow[]; util: ReportRow[] } => ({
  hold: rows.filter((r) => r.metric.startsWith("hold_time.")),
  work: rows.filter((r) => r.metric === "changeovers" || r.metric === "setup_share"),
  util: rows.filter((r) => /^utilisation\.per_(staffed_window|24h)\.(with|without)_setup$/.test(r.metric)),
});
