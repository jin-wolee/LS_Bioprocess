import type { BreakoutMetrics } from "../../../evaluate/breakout_metrics.ts";
import type { BreakoutReport } from "../../../generated/breakout_report.schema";
import type { signalsOf } from "../../../record/investigate/investigate.ts";
import type { Investigation, Reach } from "../../../record/investigate/investigate.ts";

// The result of the `breakout` request as plain data (lab/breakout.ts; docs/design/lab_ui.md sections 3, 4 and 12) and the builders that make it from an investigation: the rows of the report,
// what the plant showed, the walk-back lists and the holds. What leaves is what the report prints of a case as a simulation result; the truth log, the answer key and the hidden script stay behind.

export type ReportCase = BreakoutReport["cases"][number];
type Row = ReportCase["architectures"][number]["rows"][number];

export interface RowView {
  /** The path of the metric in the report: `containment.batch.contained`, `identification.direction_3.recall`, `retro_flag_completeness`, ... */
  metric: string;
  status: Row["status"];
  /** The value of this seed (a share, or seconds for a time); null when undefined or not reachable. */
  value: number | null;
  /** The count behind a share and its denominator; null for a time and for a row that is not reachable (the walk-back could not look). */
  num: number | null;
  den: number | null;
  /** The denominator in words (an engine string); null for a row that has none. */
  denominator: string | null;
  /** Why the row is not a plain value (an engine string): not reachable from this record, a zero denominator, what a time is over; null otherwise. */
  reason: string | null;
}

export interface WalkItemView {
  kind: string;
  id: string;
  path: string;
}

export interface InvestigationEventView {
  type: "hold_placed" | "hold_quarantined" | "hold_released" | "hold_rejected" | "result_reflagged" | "deviation_closed";
  t: number;
  hold_id?: string;
  /** The item a hold is on. */
  target_kind?: string;
  target_id?: string;
  /** The result a retro-flag created a version of. */
  result_id?: string;
  deviation_id?: string;
}

export type ObservedView =
  | { type: "signal_observed"; t: number; unit_id: string; signal: string; limit: string }
  | { type: "deviation_opened"; t: number; deviation_id: string; unit_id: string }
  | { type: "unit_stopped"; t: number; unit_id: string }
  | { type: "confirm_sample_drawn"; t: number; sample_id: string; unit_id: string; tests: string[] }
  | { type: "confirm_result"; t: number; sample_id: string; test: string; outcome: "detected" | "not_detected" };

export interface BreakoutArchitectureView {
  architecture: string;
  /** What direction 3 can read (rule S8). The flag `derivation_links` of `Reach` is not shown until the lab batch of S4 (spec 12.6, batch 6). */
  reach: Omit<Reach, "derivation">;
  /** The walk-back of the first signal, the one the identification metrics score (rule S10). */
  walk: {
    estimated_onset: number;
    decision_at: number;
    direction_1: WalkItemView[];
    /** Null when the record cannot read direction 3 (neither link flag): not reachable from this record, which is not an empty set. An empty list is a walk-back that looked and returned nothing. */
    direction_3: WalkItemView[] | null;
  };
  /** What the investigation did, in time order: the holds, their end, the retro-flags and the close of the deviation. */
  events: InvestigationEventView[];
  rows: RowView[];
  /** VR-022 when the architecture lacks a flag it needs (rule S11): a released result under a hold stays released. */
  not_evaluable: { rule: string; reason: string }[];
}

export interface BreakoutResult {
  kind: "simulation_result";
  case: string;
  scenario: string;
  seed: number;
  engine_version: string;
  architectures: string[];
  truth_log_hash: string;
  /** The scripted event as the report prints it: type, origin, horizon (A189) and the instant the origin became contaminated (A157). */
  event: ReportCase["event"];
  /** Every input the ledger gives no number for, with its id and where it comes from (A176, the inputs of the event type, the assumed lag, ...). */
  inputs: ReportCase["inputs"];
  topology: ReportCase["topology"];
  /** What the plant showed, the same for every architecture (observable events), in time order. */
  observed: ObservedView[];
  needs: { lots: string; equipment: string };
  /** The sentence of the author's ruling on C29 for the mycoplasma type (spec 11.8.12 C40); null for the other types. */
  c29: string | null;
  per_architecture: BreakoutArchitectureView[];
}

type Share = { num: number; den: number };
const isShare = (v: unknown): v is Share => typeof v === "object" && v !== null && "num" in v && "den" in v && "value" in v;
const sharesOf = (node: unknown, path = ""): [string, Share][] =>
  isShare(node) ? [[path, node]] : node && typeof node === "object" && !Array.isArray(node) ? Object.entries(node).flatMap(([k, v]) => sharesOf(v, path === "" ? k : `${path}.${k}`)) : [];

/**
 * The metrics the lab shows today: the twenty of S3. The report gained the rows of the harvest and the pool and of direction 2 in S4 batch 5 (rules R10 and R11); the lab batch (spec 12.6, batch 6)
 * shows them, and until then the view keeps the rows it showed, so that the answer of a case without a downstream block is the answer it was.
 */
const SHOWN = /^(containment\.(batch|material_lot|equipment|result)\.|identification\.direction_[13]\.|released_before_containment$|retro_flag_completeness$)/;

/** The rows of one architecture: the report's status, denominator and reason, with the count behind each share taken from the cell of the seed. */
const rowsOf = (rows: readonly Row[], cell: BreakoutMetrics): RowView[] => {
  const shares = new Map(sharesOf({ containment: cell.containment, identification: cell.identification, released_before_containment: cell.released_before_containment, retro_flag_completeness: cell.retro_flag_completeness }));
  return rows.filter((r) => SHOWN.test(r.metric)).map((r) => {
    const share = r.status === "not_reachable" ? undefined : shares.get(r.metric);
    return { metric: r.metric, status: r.status, value: r.median, num: share?.num ?? null, den: share?.den ?? null, denominator: r.denominator, reason: r.reason };
  });
};

export const observedOf = (events: readonly { type: string }[]): ObservedView[] =>
  (events as Parameters<typeof signalsOf>[0]).flatMap((e): ObservedView[] => {
    switch (e.type) {
      case "signal_observed": return [{ type: e.type, t: e.t, unit_id: e.unit_id, signal: e.signal, limit: e.limit }];
      case "deviation_opened": return [{ type: e.type, t: e.t, deviation_id: e.deviation_id, unit_id: e.unit_id }];
      case "confirm_sample_drawn": return [{ type: e.type, t: e.t, sample_id: e.sample_id, unit_id: e.unit_id, tests: e.tests.map((x) => x.test) }];
      case "confirm_result": return [{ type: e.type, t: e.t, sample_id: e.sample_id, test: e.test, outcome: e.outcome }];
      case "process_event": return e.kind === "unit_stopped" ? [{ type: "unit_stopped", t: e.t, unit_id: e.unit_id }] : [];
      default: return [];
    }
  });

/** What the investigation of one record did, in time order, with the item each hold is on (the Break-out screen's `events`, and the plant's `holds`). */
export const eventsOf = (inv: Investigation): InvestigationEventView[] => {
  const holds = new Map((inv.dataset.quality_hold ?? []).map((h) => [h.hold_id, h]));
  return inv.events.map((e): InvestigationEventView => {
    if (e.type === "result_reflagged") return { type: e.type, t: e.t, result_id: e.result_id, hold_id: e.hold_id };
    if (e.type === "deviation_closed") return { type: e.type, t: e.t, deviation_id: e.deviation_id };
    const h = holds.get(e.hold_id);
    return { type: e.type, t: e.t, hold_id: e.hold_id, ...(h && { target_kind: h.target_kind, target_id: h.target_id }) };
  });
};

export const viewOf = (inv: Investigation, cell: BreakoutMetrics, rows: readonly Row[]): BreakoutArchitectureView => {
  const walk = inv.walks[0];
  if (walk === undefined) throw new Error("break-out: the investigation made no walk-back (no signal)");
  const items = (direction: 1 | 3): WalkItemView[] => walk.items.filter((i) => i.direction === direction).map(({ kind, id, path }) => ({ kind, id, path }));
  return {
    architecture: cell.architecture,
    reach: { direction3: walk.reachable.direction3, lots: walk.reachable.lots, equipment: walk.reachable.equipment },
    walk: { estimated_onset: walk.estimated_onset, decision_at: walk.decision_at, direction_1: items(1), direction_3: walk.reachable.direction3 ? items(3) : null },
    events: eventsOf(inv),
    rows: rowsOf(rows, cell),
    not_evaluable: inv.not_evaluable.map((x) => ({ ...x })),
  };
};
