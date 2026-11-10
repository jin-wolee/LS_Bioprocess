import type { ObservableEvent } from "../../src/observe.ts";
import { H } from "./breakout_streams.ts";
import { BASE, byTime } from "./cell_stream.ts";

// FX10a as the observable stream a recorder would see (spec 12.4; data_model 17.3), typed by hand from the FX10a text; the recorded rows it must give are in fx10_records.ts and in the expectations of
// engine/tests/s4/downstream_recorder.test.ts. Instants are the hours of the spec turned into seconds by `H`. No break-out block: a downstream block alone, which is what SC10 is.
//
//   Three batches B1, B2, B3 on units U1, U2, U3 (inoculated at 0, harvested at 336, 337 and 338 h). A routine sample U1-S1 is drawn on U1 at 100 h (planned 100 s before, received 100 s after), as a request
//   that is not a pool request. Harvest items H-B1 (336 h), H-B2 (337 h), H-B3 (338 h); each splits at the start of its first cycle (337, 338, 339 h): H-B1 into C-B1-1 (337 to 339 h) and C-B1-2 (339 to 341 h),
//   H-B2 into C-B2-1 (338 to 340 h) and C-B2-2 (340 to 342 h), H-B3 into C-B3-1 (339 to 341 h). P1 = {C-B1-1, C-B1-2, C-B2-1} forms at 342 h, P2 = {C-B2-2, C-B3-1} at 343 h; P1-S1 is drawn at 342.5 h and
//   P2-S1 at 343.5 h (OP-1, test-only value). Each pool sample has a titer result 60 s after its draw and a sec_hmw result 240 s after it, on AN-1 (visit 1 with no setup; visit 2 queued at the end of visit 1,
//   run 180 s). Test-only values: the operator, the titer 20 and the sec_hmw 1.3 of the results, the seq of the requests.

const BATCHES = [{ unit: "U1", batch: "B1", harvest_h: 336 }, { unit: "U2", batch: "B2", harvest_h: 337 }, { unit: "U3", batch: "B3", harvest_h: 338 }] as const;

const batchEvents = (): ObservableEvent[] =>
  BATCHES.flatMap(({ unit, batch, harvest_h }): ObservableEvent[] => [
    { type: "inoculation", t: 0, unit_id: unit, batch_id: batch, density_e6_per_ml: 1 },
    { type: "process_event", t: H(harvest_h), unit_id: unit, batch_id: batch, kind: "harvest", source: "scheduled" },
    { type: "harvest_item_created", t: H(harvest_h), harvest_id: `H-${batch}`, batch_id: batch, unit_id: unit },
  ]);

const routineSample = (): ObservableEvent[] => {
  const ids = { request_id: "U1-S1", attempt: 1, visit: 1, analyzer: "AN-1" };
  return [
    { type: "sample_planned", t: H(100) - 100, sample_id: "U1-S1", unit_id: "U1", batch_id: "B1" },
    { type: "sample_drawn", t: H(100), sample_id: "U1-S1", unit_id: "U1", batch_id: "B1", operator_id: "OP-1", volume_ul: 200 },
    { type: "label_bound", t: H(100), sample_id: "U1-S1", method: "handwritten" },
    { type: "sample_received", t: H(100) + 100, sample_id: "U1-S1" },
    { type: "request_queued", t: H(100) + 100, request_id: "U1-S1", attempt: 1, visit: 1, group: "g", seq: 1 },
    { type: "visit_started", t: H(100) + 200, ...ids, setup_s: 0 },
    { type: "run_started", t: H(100) + 200, ...ids },
    { type: "result_measured", t: H(100) + 500, ...ids, analyte: "glucose", value: 5.1 },
    { type: "qc_result", t: H(100) + 500, ...ids, outcome: "qc_passed" },
    { type: "visit_finished", t: H(100) + 500, ...ids },
  ];
};

const split = (batch: string, at_h: number, cycles: number): ObservableEvent => ({
  type: "harvest_split", t: H(at_h), harvest_id: `H-${batch}`, cycle_ids: Array.from({ length: cycles }, (_, i) => `C-${batch}-${i + 1}`) as [string, ...string[]],
});
const eluted = (batch: string, i: number, start_h: number, end_h: number): ObservableEvent => ({ type: "cycle_eluted", t: H(end_h), cycle_id: `C-${batch}-${i}`, harvest_id: `H-${batch}`, started_at: H(start_h) });

/** One pool, its sample and the two visits of the sample (titer, then SEC with no setup). */
const pool = (pool_id: string, formed_h: number, cycles: [string, ...string[]], drawn_h: number): ObservableEvent[] => {
  const sample_id = `${pool_id}-S1`;
  const drawn = H(drawn_h);
  const ids = (visit: number) => ({ request_id: sample_id, attempt: 1, visit, analyzer: "AN-1" });
  return [
    { type: "pool_formed", t: H(formed_h), pool_id, cycle_ids: cycles },
    { type: "pool_sample_drawn", t: drawn, sample_id, pool_id, operator_id: "OP-1", aliquot_id: `${sample_id}-A1` },
    { type: "request_queued", t: drawn, request_id: sample_id, attempt: 1, visit: 1, group: "HPLC", seq: 9001 },
    { type: "visit_started", t: drawn, ...ids(1), setup_s: 0 },
    { type: "run_started", t: drawn, ...ids(1) },
    { type: "result_measured", t: drawn + 60, ...ids(1), analyte: "titer", value: 20 },
    { type: "qc_result", t: drawn + 60, ...ids(1), outcome: "qc_passed" },
    { type: "visit_finished", t: drawn + 60, ...ids(1) },
    { type: "request_queued", t: drawn + 60, request_id: sample_id, attempt: 1, visit: 2, group: "HPLC", seq: 9001 },
    { type: "visit_started", t: drawn + 60, ...ids(2), setup_s: 0 },
    { type: "run_started", t: drawn + 60, ...ids(2) },
    { type: "result_measured", t: drawn + 240, ...ids(2), analyte: "sec_hmw", value: 1.3 },
    { type: "qc_result", t: drawn + 240, ...ids(2), outcome: "qc_passed" },
    { type: "visit_finished", t: drawn + 240, ...ids(2) },
  ];
};

/** The stream of FX10a, in time order. */
export const FX10_STREAM: ObservableEvent[] = byTime([
  ...BASE,
  ...batchEvents(), ...routineSample(),
  split("B1", 337, 2), split("B2", 338, 2), split("B3", 339, 1),
  eluted("B1", 1, 337, 339), eluted("B2", 1, 338, 340), eluted("B1", 2, 339, 341), eluted("B3", 1, 339, 341), eluted("B2", 2, 340, 342),
  ...pool("P1", 342, ["C-B1-1", "C-B1-2", "C-B2-1"], 342.5), ...pool("P2", 343, ["C-B2-2", "C-B3-1"], 343.5),
]);
