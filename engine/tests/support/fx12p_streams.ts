import type { Event } from "../../src/generated/event.schema";
import { observeEvents } from "../../src/observe.ts";
import type { ObservableEvent } from "../../src/observe.ts";
import type { BreakoutInput } from "../../src/record/types.ts";
import { H, confirming, deviationOpened, mediumAddition, routine, signal, unitStopped } from "./breakout_streams.ts";
import { BASE, byTime, calibration, harvest } from "./cell_stream.ts";
import { FX12P } from "./fx12p_scenario.ts";

// The streams of FX12p (spec 12.4, "Pool walk-back") typed by hand for the recorder and the investigation, from the timetable of fx12p_scenario.ts (which shows the arithmetic). Plain data, like FX12a
// and FX12m: the events a recorder would see from the truth run of the scenario, and the truth events of the downstream items for the evaluator. Test-only values: the operator, the glucose value of a
// routine result, the aliquot id of the pool sample (the spec names none) and the seq of its requests.
//
//   U01 / B-U01: consumes ML-1 at 12 h and ML-X at 338 h, harvested at 344 h (silent: its signal tick would be at 350 h). U02 / B-U02: ML-1 at 12 h, harvested at 344.25 h. U03 / B-U03: SL-3 and
//   ML-X at 339 h, signal 351 h, stopped at 353 h. U04 / B-U04: SL-4 and ML-2, running. Routine samples are early ones only (U01: 9 h and 320 h, U02: 9.5 h, U03: 33 h, U04: 33.5 h), so that no
//   routine result of U01 or U03 is at or after the estimated onset 339 h (signal 351 h minus the assumed lag 12 h, A139).
//   Pool: H-B-U01 344 h and H-B-U02 344.25 h, each one cycle (C-B-U01-1 344 to 346 h, C-B-U02-1 344.25 to 346.25 h), P1 formed 346.75 h, P1-S1 drawn 347.25 h, titer measured at +60 s and sec_hmw at +3840 s
//   on the HPLC, which is AN-2 (the all-in-one is AN-1: instruments are numbered stage by stage).

const inoculation = (unit: string, hours: number, seedLot: string): ObservableEvent => ({ type: "inoculation", t: H(hours), unit_id: unit, batch_id: `B-${unit}`, density_e6_per_ml: 1, seed_lot_id: seedLot });

const POOL_T = H(FX12P.pool_sample);
const pool = (): Event[] => {
  const ids = (visit: number) => ({ request_id: "P1-S1", attempt: 1, visit, analyzer: "AN-2" });
  const titerAt = POOL_T + FX12P.titer_after_s;
  const secAt = POOL_T + FX12P.sec_after_s;
  return [
    { type: "harvest_item_created", t: H(344), harvest_id: "H-B-U01", batch_id: "B-U01", unit_id: "U01" },
    { type: "harvest_split", t: H(344), harvest_id: "H-B-U01", cycle_ids: ["C-B-U01-1"] },
    { type: "harvest_item_created", t: H(344.25), harvest_id: "H-B-U02", batch_id: "B-U02", unit_id: "U02" },
    { type: "harvest_split", t: H(344.25), harvest_id: "H-B-U02", cycle_ids: ["C-B-U02-1"] },
    { type: "cycle_eluted", t: H(346), cycle_id: "C-B-U01-1", harvest_id: "H-B-U01", started_at: H(344) },
    { type: "cycle_eluted", t: H(346.25), cycle_id: "C-B-U02-1", harvest_id: "H-B-U02", started_at: H(344.25) },
    { type: "pool_formed", t: H(FX12P.pool_formed), pool_id: "P1", cycle_ids: ["C-B-U01-1", "C-B-U02-1"] },
    { type: "pool_sample_drawn", t: POOL_T, sample_id: "P1-S1", pool_id: "P1", operator_id: "OP-1", aliquot_id: "P1-S1-A1", true_state: { titer: 20, sec_hmw: 1.3 } },
    // the titer visit: HPLC idle with titer loaded, no setup, 60 s
    { type: "request_queued", t: POOL_T, request_id: "P1-S1", attempt: 1, visit: 1, group: "HPLC", seq: 9001 },
    { type: "visit_started", t: POOL_T, ...ids(1), setup_s: 0 },
    { type: "run_started", t: POOL_T, ...ids(1) },
    { type: "result_measured", t: titerAt, ...ids(1), analyte: "titer", value: 20, true_value: 20, noise: 0 },
    { type: "qc_result", t: titerAt, ...ids(1), outcome: "qc_passed" },
    { type: "visit_finished", t: titerAt, ...ids(1) },
    // the SEC visit: queued at the end of the titer visit (no transfer), changeover 3600 s, run 180 s
    { type: "request_queued", t: titerAt, request_id: "P1-S1", attempt: 1, visit: 2, group: "HPLC", seq: 9001 },
    { type: "visit_started", t: titerAt, ...ids(2), setup_s: 3600 },
    { type: "run_started", t: titerAt + 3600, ...ids(2) },
    { type: "result_measured", t: secAt, ...ids(2), analyte: "sec_hmw", value: 1.3, true_value: 1.3, noise: 0 },
    { type: "qc_result", t: secAt, ...ids(2), outcome: "qc_passed" },
    { type: "visit_finished", t: secAt, ...ids(2) },
  ];
};

/** The truth events of the downstream items, for the evaluator (`downstreamTruth`): the onsets (hidden) and the S4 events with their hidden `true_state`. */
const truthOnly: Event[] = [
  { type: "contamination_onset", t: H(FX12P.onset.U01), unit_id: "U01", batch_id: "B-U01", contamination_type: "bacterial", origin_kind: "medium_lot", origin_id: "ML-X" },
  { type: "contamination_onset", t: H(FX12P.onset.U03), unit_id: "U03", batch_id: "B-U03", contamination_type: "bacterial", origin_kind: "medium_lot", origin_id: "ML-X" },
  { type: "signal_observed", t: H(FX12P.signal_u03), unit_id: "U03", batch_id: "B-U03", signal: "DO", limit: "low" },
  { type: "process_event", t: H(FX12P.harvest.U01), unit_id: "U01", batch_id: "B-U01", kind: "harvest", source: "scheduled" },
  { type: "process_event", t: H(FX12P.harvest.U02), unit_id: "U02", batch_id: "B-U02", kind: "harvest", source: "scheduled" },
  { type: "process_event", t: H(FX12P.decision), unit_id: "U03", batch_id: "B-U03", kind: "unit_stopped", source: "scripted" },
];
export const FX12P_TRUTH_EVENTS: Event[] = [...pool(), ...truthOnly].sort((a, b) => a.t - b.t);

/** What the recorder sees: the routine and break-out events of the units, and the observable projection of the downstream events (the hidden `true_state` removed by `observe`). */
export const FX12P_OBSERVABLE: ObservableEvent[] = byTime([
  ...BASE, calibration("AN-2"),
  inoculation("U01", FX12P.inoculated.U01, "SL-1"), inoculation("U02", FX12P.inoculated.U02, "SL-2"), inoculation("U03", FX12P.inoculated.U03, "SL-3"), inoculation("U04", FX12P.inoculated.U04, "SL-4"),
  mediumAddition(12, "U01", "ML-1"), mediumAddition(12, "U02", "ML-1"), mediumAddition(36, "U04", "ML-2"), mediumAddition(FX12P.onset.U01, "U01", "ML-X"), mediumAddition(FX12P.onset.U03, "U03", "ML-X"),
  ...routine("U01", 1, 9), ...routine("U01", 2, 320), ...routine("U02", 1, 9.5), ...routine("U03", 1, 33), ...routine("U04", 1, 33.5),
  harvest("U01", H(FX12P.harvest.U01)), harvest("U02", H(FX12P.harvest.U02)),
  signal(FX12P.signal_u03, "U03"), deviationOpened(FX12P.signal_u03, "U03"), unitStopped(FX12P.decision, "U03"),
  ...confirming("U03", FX12P.decision, "detected"),
  ...observeEvents(FX12P_TRUTH_EVENTS.filter((e) => e.type !== "contamination_onset" && e.type !== "signal_observed" && e.type !== "process_event")),
]);

/** Seven lots: four seed lots (one per unit), ML-1 (U01 and U02), ML-2 (U04) and the contaminated ML-X (U01 and U03). No equipment. */
export const FX12P_MASTER: BreakoutInput = {
  lots: [
    { lot_id: "SL-1", kind: "seed", prepared_at: 0 }, { lot_id: "SL-2", kind: "seed", prepared_at: 0 }, { lot_id: "SL-3", kind: "seed", prepared_at: 0 }, { lot_id: "SL-4", kind: "seed", prepared_at: 0 },
    { lot_id: "ML-1", kind: "medium", prepared_at: 0 }, { lot_id: "ML-2", kind: "medium", prepared_at: 0 }, { lot_id: "ML-X", kind: "medium", prepared_at: 0 },
  ],
  equipment: [],
};
