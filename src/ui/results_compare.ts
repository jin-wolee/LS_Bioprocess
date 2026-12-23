import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { fmt, groupRows } from "./results_view.ts";
import type { ReportRow } from "./results_view.ts";

// The pure parts of the comparison by metric of Results (lab_ui.md section 29): the metric is the row and the records of the run are the columns. Nothing here orders the records or computes a figure.

export type Block = ExperimentReport["architectures"][number];

/** A record of the run, in the order of the run spec; `block` is null when the report holds no block for it. */
export interface Column {
  id: string;
  block: Block | null;
}

/** The metrics of the detail, the union over the records in the order first met. */
export interface Groups {
  timing: string[];
  record: string[];
  hold_limit: string[];
  detection: { type: string; metrics: string[] }[];
}

/** The two records a narrow screen shows. */
export type Pick2 = readonly [string, string];

/** The rows that stand at the top (section 29, item 2). Exact reconstruction and the detection metrics are in the detail. */
export const KEY_METRICS: readonly string[] = ["alignment_error.joined", "alignment_error.context_mismatch", "availability.available", "hold_limit.availability_limit_lifted"];

export const columnsOf = (report: ExperimentReport, ids: readonly string[]): Column[] => ids.map((id) => ({ id, block: report.architectures.find((b) => b.id === id) ?? null }));

/** The row of a metric of a column, or null: a cell with no row is not filled from anywhere else and is never a zero. */
export const rowOf = (column: Column, metric: string): ReportRow | null => column.block?.rows.find((r) => r.metric === metric) ?? null;

const DETECTION_FIELDS = ["recall", "precision", "false_alarm", "realised"] as const;

export const groupsOf = (columns: readonly Column[]): Groups => {
  const grouped = columns.map((c) => groupRows(c.block?.rows ?? []));
  const union = (names: (g: ReturnType<typeof groupRows>) => readonly string[]): string[] => [...new Set(grouped.flatMap(names))];
  const types = union((g) => g.detection.map((d) => d.type));
  return {
    timing: union((g) => g.timing.map((r) => r.metric)),
    record: union((g) => g.record.map((r) => r.metric)),
    hold_limit: union((g) => g.hold_limit.map((r) => r.metric)),
    detection: types.map((type) => ({
      type,
      // recall beside precision and the false-alarm rate (spec section 8, rule 3), whatever order the report lists them in
      metrics: DETECTION_FIELDS.flatMap((field) => (grouped.some((g) => g.detection.some((d) => d.type === type && d[field])) ? [`detection.by_type.${type}.${field}`] : [])),
    })),
  };
};

/** The pick in force: the reader's where it names two records of the run, else the first two of the run (one record twice in a run of one). */
export const chosenPair = (ids: readonly string[], chosen: Pick2 | null): Pick2 =>
  chosen && chosen[0] !== chosen[1] && ids.includes(chosen[0]) && ids.includes(chosen[1]) ? chosen : [ids[0] ?? "", ids[1] ?? ids[0] ?? ""];

/** A list of the pick set to a record; where it is the record of the other list the two swap, so they never show one record twice. */
export const pickRecord = (pair: Pick2, at: 0 | 1, id: string): Pick2 => {
  const other = at === 0 ? pair[1] : pair[0];
  const moved = id === other ? pair[at] : other;
  return at === 0 ? [id, moved] : [moved, id];
};

/** A difference in percentage points as the report gives it, with the sign written where it is above zero. */
export const signed = (value: number): string => (value > 0 ? `+${fmt(value)}` : fmt(value));
