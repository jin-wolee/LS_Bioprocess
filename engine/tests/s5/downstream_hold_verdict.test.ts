import { describe, expect, it } from "vitest";
import type { ObservableEvent } from "../../src/observe.ts";
import { BASE, byTime, calibration, harvest } from "../support/cell_stream.ts";
import { H, deviationOpened, equipmentUse, FX12E_MASTER, inoculationFrom, mediumAddition, signal, unitStopped } from "../support/breakout_streams.ts";
import { nameOf, run } from "../support/investigate_setup.ts";

// S5 batch 2, review finding 10 (spec 11.8.2 rule S9, C22; 12.2 rule R10): a hold on a downstream item (a harvest, a pool, a pool result) has no batch of its own, so it waited for the confirming sample of the
// signalling unit. When every origin batch of the item has a confirming sample drawn at or before the decision, the hold follows those samples instead: released only if all are negative, rejected if any is
// positive. Hand-typed two-signal variant (d1 2 h, d2 4 h, investigate_setup.ts): TL-1 is used by U02 at 3 h (clean, before the contamination), by U01 at 5 h and by U03 at 9 h. U01 signals at 17 h (decision 19 h),
// U03 at 21 h (decision 23 h). The confirm list is U01 and U02, drawn at 19 h; each confirming sample has one test, resulting an hour later: U01-CONF detected, U02-CONF not detected (the verdict of U02 is a
// release at 20 + 4 = 24 h). U02 is harvested at 20 h and its one cycle (20 to 21 h) forms the pool P1 at 22 h; P1-S1 is drawn at 22.25 h and measured, so the pool exists at the second decision (23 h) and
// not at the first (19 h): only the later signal of U03 reaches it, through U02, which shares TL-1 with U03. U03's own sample U03-SIG-CONF is drawn at 23 h and detected an hour later (a positive at 24 + 4 =
// 28 h). Old rule: the hold on P1 waits for U03-SIG-CONF and is rejected, though P1 holds nothing of U03 or U01. New rule: the origin of P1 is {B-U02}, which has U02-CONF (drawn at 19 h, negative):
// P1 is released at 24 h.

const confirmingOf = (unit: string, drawn: number, id: string, outcome: "detected" | "not_detected"): ObservableEvent[] => [
  { type: "confirm_sample_drawn", t: H(drawn), sample_id: id, unit_id: unit, batch_id: `B-${unit}`, operator_id: "OP-1", volume_ul: 2000, tests: [{ aliquot_id: `${id}-A1`, test: "bioburden", volume_ul: 2000 }] },
  { type: "confirm_result", t: H(drawn + 1), sample_id: id, aliquot_id: `${id}-A1`, test: "bioburden", outcome },
];

/** The pool P1 of the one cycle of U02, its sample and the two visits of the sample (titer, then SEC with no setup), as in the FX12p stream. */
const poolEvents = (): ObservableEvent[] => {
  const drawn = H(22.25);
  const ids = (visit: number) => ({ request_id: "P1-S1", attempt: 1, visit, analyzer: "AN-1" });
  return [
    { type: "harvest_item_created", t: H(20), harvest_id: "H-B-U02", batch_id: "B-U02", unit_id: "U02" },
    { type: "harvest_split", t: H(20), harvest_id: "H-B-U02", cycle_ids: ["C-B-U02-1"] },
    { type: "cycle_eluted", t: H(21), cycle_id: "C-B-U02-1", harvest_id: "H-B-U02", started_at: H(20) },
    { type: "pool_formed", t: H(22), pool_id: "P1", cycle_ids: ["C-B-U02-1"] },
    { type: "pool_sample_drawn", t: drawn, sample_id: "P1-S1", pool_id: "P1", operator_id: "OP-1", aliquot_id: "P1-S1-A1" },
    { type: "request_queued", t: drawn, request_id: "P1-S1", attempt: 1, visit: 1, group: "HPLC", seq: 9001 },
    { type: "visit_started", t: drawn, ...ids(1), setup_s: 0 },
    { type: "run_started", t: drawn, ...ids(1) },
    { type: "result_measured", t: drawn + 60, ...ids(1), analyte: "titer", value: 20 },
    { type: "qc_result", t: drawn + 60, ...ids(1), outcome: "qc_passed" },
    { type: "visit_finished", t: drawn + 60, ...ids(1) },
    { type: "request_queued", t: drawn + 60, request_id: "P1-S1", attempt: 1, visit: 2, group: "HPLC", seq: 9001 },
    { type: "visit_started", t: drawn + 60, ...ids(2), setup_s: 0 },
    { type: "run_started", t: drawn + 60, ...ids(2) },
    { type: "result_measured", t: drawn + 240, ...ids(2), analyte: "sec_hmw", value: 1.3 },
    { type: "qc_result", t: drawn + 240, ...ids(2), outcome: "qc_passed" },
    { type: "visit_finished", t: drawn + 240, ...ids(2) },
  ];
};

const stream = (confirmed: readonly string[]): ObservableEvent[] =>
  byTime([
    ...BASE, calibration("AN-2"),
    inoculationFrom("U01", "SL-1"), inoculationFrom("U02", "SL-2"), inoculationFrom("U03", "SL-3"),
    mediumAddition(1, "U01", "ML-1"), mediumAddition(1, "U02", "ML-2"), mediumAddition(1, "U03", "ML-3"),
    equipmentUse(3, "U02", "TL-1"), equipmentUse(5, "U01", "TL-1"), equipmentUse(9, "U03", "TL-1"),
    harvest("U02", H(20)), ...poolEvents(),
    signal(17, "U01"), deviationOpened(17, "U01"), unitStopped(19, "U01"), signal(21, "U03"), unitStopped(23, "U03"),
    ...confirmingOf("U01", 19, "U01-CONF", "detected"),
    ...(confirmed.includes("U02") ? confirmingOf("U02", 19, "U02-CONF", "not_detected") : []),
    ...confirmingOf("U03", 23, "U03-SIG-CONF", "detected"),
  ]);

const holdsOf = (events: ObservableEvent[]) => {
  const out = run(events, FX12E_MASTER, "C");
  return (kind: string, target: string) => (out.dataset.quality_hold ?? []).filter((h) => h.target_kind === kind && nameOf(out.dataset, h.target_kind, h.target_id) === `${kind}:${target}`).map((h) => [h.placed_at, h.outcome, h.released_at]);
};

describe("S5 review 10: a hold on a downstream item follows the confirming samples of its origin batches", () => {
  it("Given the later signal of U03 reaches the pool P1 of the confirmed-negative sibling U02 When the holds are decided Then P1 and its two results are released at 24 h, not rejected on U03's positive", () => {
    const held = holdsOf(stream(["U01", "U02"]));
    expect(held("pool", "P1")).toEqual([[H(23), "released", H(24)]]);
    expect(held("result", "P1-S1")).toEqual([[H(23), "released", H(24)], [H(23), "released", H(24)]]);
  });

  it("Given U02 is not in the confirm list, so the pool's origin batch has no confirming sample When the holds are decided Then P1 follows the signalling unit's sample as before and is rejected (C22)", () => {
    const held = holdsOf(stream(["U01"]));
    const [placed, outcome] = held("pool", "P1")[0] as [number, string, number];
    expect([placed, outcome]).toEqual([H(23), "rejected"]);
  });
});
