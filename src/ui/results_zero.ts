import type { ReportRow } from "./results_view.ts";

// A zero by construction (lab_ui.md section 29, item 4; spec section 6, "What the comparison shows"): some shares are zero at every seed because the record does not store a field the metric needs.
// The page reads this from the record's flags and the report's row; it computes nothing. results_zero.test.ts holds the table to what the engine's metrics do.

const TIME_AND_STATE = ["two_clocks", "instrument_state_snapshot"] as const;

/** For each metric, the flags whose stored field it needs. */
export const NEEDED_FLAGS: Readonly<Record<string, readonly string[]>> = {
  exact_reconstruction: TIME_AND_STATE,
  "hold_limit.exact_reconstruction_limit_lifted": TIME_AND_STATE,
  rerun_traceability: ["append_only_versions"],
  attributable: ["audit_trail"],
};

/** The needed flags that are off for a row that reads zero at its median and at both ends of its range; none for any other row. A flag the record's data does not hold is not claimed off. */
export const missingFlags = (row: ReportRow, flags: Readonly<Record<string, boolean>>): string[] =>
  row.status === "reported" && row.median === 0 && row.lo === 0 && row.hi === 0 ? (NEEDED_FLAGS[row.metric] ?? []).filter((f) => flags[f] === false) : [];
