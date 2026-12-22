import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input } from "../../src/analysis.ts";
import { parseKey } from "../../src/evaluate/answer_key.ts";
import { misattribution } from "../../src/evaluate/attribution.ts";
import { availability } from "../../src/evaluate/availability.ts";
import { evaluate } from "../../src/evaluate/evaluate.ts";
import { lookupAll } from "../../src/evaluate/query.ts";
import { alignmentError, exactReconstruction } from "../../src/evaluate/reconstruction.ts";
import { factsOf, truthFrom } from "../../src/evaluate/truth.ts";
import { labSeed } from "../../src/experiments/assembly/lab/seed_setup.ts";
import type { RunSpec } from "../../src/experiments/assembly/lab/spec.ts";
import { keyFile } from "../../src/experiments/assembly/key_file.ts";
import { runSeed } from "../../src/experiments/assembly/run_seed.ts";
import type { Event } from "../../src/generated/event.schema";
import { observeEvents } from "../../src/observe.ts";
import { FLAG_NAMES, parseArchitecture } from "../../src/record/architecture.ts";
import { representativeRow } from "../../src/record/asof.ts";
import { record } from "../../src/record/recorder.ts";
import type { RecordedDataset, ResultRow } from "../../src/record/types.ts";
import { createRng } from "../../src/rng.ts";
import { emptyDataset } from "../support/eval_fixture.ts";
import { labData } from "../support/lab_data.ts";
import { arch } from "../support/record_fixture.ts";
import { SMALL } from "../support/scenarios.ts";

// Audit A1, finding F1 (2026-11-02): exact reconstruction and availability read one result row per request, so a request with a missing visit still counted. The author's
// decision: a request counts as exactly reconstructed, and as available, only when every required item of every visit is there, each with its own visit's instrument state
// (spec section 8, "Request-level metrics"); the metric names stay. Expected values are derived by hand in the comments, never read back from the evaluator.

const data = labData();
const architectures = data.architectures.map(parseArchitecture);

describe("F1: a request is reconstructed and available only with every item of every visit", () => {
  // The split profile on both analyzers: every drawn sample visits the cell counter (visit 1: vcd, viability) and then the metabolite analyzer (visit 2: glucose, lactate,
  // glutamine). Removing every result row of a visit-2 run (run id `<request>/<attempt>/2`) leaves no drawn request with all its items, and a refused draw has no result at all,
  // so by the decision no request of the run is exactly reconstructed and none is available before its decision time: 0 of n for both, whatever n is.
  const spec: RunSpec = { schema_version: "1", scenario: "default", settings: SMALL, analyzer_profiles: ["split_cellcounter_metabolite", "split_cellcounter_metabolite"], architectures: ["c_context"], seeds: [1] };
  const seed = labSeed(data, spec, 1, architectures.filter((a) => a.id === "c_context"));
  const out = runSeed(seed.input);
  const full = out.datasets.c_context;

  it("Given C of the split profile with every visit-2 result removed When it is evaluated Then 0 requests are exactly reconstructed and 0 are available", () => {
    if (!full) throw new Error("no c_context dataset");
    const cut = { ...full, result: full.result.filter((r) => !r.run_id.endsWith("/2")) };
    expect(cut.result.length).toBeLessThan(full.result.length);
    const m = evaluate({ truth: seed.input.truth, dataset: cut, not_evaluable: [], key_text: out.key_text, architecture: "c_context", config: seed.input.config });
    expect(m.metrics.exact_reconstruction).toMatchObject({ num: 0, den: m.n_requests });
    expect(m.metrics.availability.available).toMatchObject({ num: 0, den: m.n_requests });
  });
});

// A hand world of one sample S1 on U1 (batch B1, inoculated at 0, no process event), drawn at 0 by OP-1 and received at 0: visit 1 on AN-1 (group and item `first`), 10 s, then
// visit 2 on AN-2 (group and item `second`), 10 s; no noise, so every reported value is 0. AN-1 is calibrated at 0 with LOT-1 and AN-2 with LOT-7. Its decision time is 1000 s.
// Architecture C (every flag) stores sampled_at, the keys, the instrument links and available_at.
const C = { ...arch(...FLAG_NAMES), id: "C" };
const KEY = parseKey(keyFile({ engine_version: "0.1.0", scenario_id: "hand", seed: 1 }, { C: { materialised: [], not_modelled: [] } }), "C");

const handWorld = (forced: L3Input["forced_outcomes"] = []) => {
  const l3: L3Input = {
    schema_version: "1", engine_version: "0.1.0", seed: 1, policy: "fifo",
    analyzers: [{ id: "AN-1", group: "first", initial_method: null }, { id: "AN-2", group: "second", initial_method: null }],
    setup: [], windows: [],
    requests: [{ request_id: "S1", seq: 1, arrive_s: 0, visits: [{ group: "first", service_s: 10 }, { group: "second", service_s: 10 }] }],
    forced_outcomes: forced,
  };
  const events: Event[] = [
    { type: "calibration_recorded", t: 0, analyzer: "AN-1", lot_id: "LOT-1", drift_before_pct: 0 },
    { type: "calibration_recorded", t: 0, analyzer: "AN-2", lot_id: "LOT-7", drift_before_pct: 0 },
    { type: "inoculation", t: 0, unit_id: "U1", batch_id: "B1", density_e6_per_ml: 1 },
    { type: "sample_drawn", t: 0, sample_id: "S1", unit_id: "U1", batch_id: "B1", operator_id: "OP-1", volume_ul: 200, true_state: {} } as unknown as Event,
    { type: "sample_received", t: 0, sample_id: "S1" },
    ...runL3(l3).events.filter((e) => e.type !== "log_header"),
  ];
  const truth = truthFrom(events, { visits: { S1: 2 }, deadlines: { S1: 1000 }, operators: [], analyzers: ["AN-1", "AN-2"] });
  return { truth, dataset: record({ events: observeEvents(events), sensors: [] }, C) };
};
const metricsOf = (truth: ReturnType<typeof handWorld>["truth"], ds: RecordedDataset) => {
  const facts = factsOf(truth);
  return { exact: exactReconstruction(truth, facts, lookupAll(truth, ds, KEY)), available: availability(truth, facts, ds, KEY) };
};

describe("F1, typed by hand: one request of two visits", () => {
  // Both visits pass at attempt 1; C holds `first` from run S1/1/1 linked to AN-1's LOT-1 and `second` from run S1/1/2 linked to AN-2's LOT-7, both available at their run ends
  // (10 s and 20 s), and the truth released S1 at 20 s, before its decision time (1000 s). Every item of every visit is there with its own visit's lot: 1 of 1 for both.
  it("Given C with both visits complete When it is evaluated Then the request is exactly reconstructed and available: 1 of 1 and 1 of 1", () => {
    const { truth, dataset } = handWorld();
    expect(dataset.result.map((r) => [r.analyte, r.run_id])).toEqual([["first", "S1/1/1"], ["second", "S1/1/2"]]);
    const m = metricsOf(truth, dataset);
    expect(m.exact).toMatchObject({ num: 1, den: 1 });
    expect(m.available.available).toMatchObject({ num: 1, den: 1 });
    expect(m.available.leaked).toMatchObject({ num: 0, den: 1 });
  });

  // Without the row of visit 2 the request lacks its item `second`: 0 of 1 for both, and nothing leaks (the read does not show every item).
  it("Given C without the result of visit 2 When it is evaluated Then 0 of 1 for both", () => {
    const { truth, dataset } = handWorld();
    const m = metricsOf(truth, { ...dataset, result: dataset.result.filter((r) => r.analyte !== "second") });
    expect([m.exact.num, m.available.available.num, m.available.leaked.num]).toEqual([0, 0, 0]);
  });

  // The row of `second` linked to AN-1's state (LOT-1), while its run on AN-2 had LOT-7 in truth: not its own visit's instrument state, so the request is not exactly reconstructed;
  // it is still available (the lot is not part of availability): 0 of 1 and 1 of 1.
  it("Given C with the run of visit 2 linked to the state of AN-1 When it is evaluated Then exact reconstruction is 0 of 1 and availability stays 1 of 1", () => {
    const { truth, dataset } = handWorld();
    const wrong = dataset.run.map((r) => (r.run_id === "S1/1/2" ? { ...r, instrument_state_id: dataset.run.find((x) => x.run_id === "S1/1/1")?.instrument_state_id ?? null } : r));
    const m = metricsOf(truth, { ...dataset, run: wrong });
    expect([m.exact.num, m.available.available.num]).toEqual([0, 1]);
  });
});

describe("F3 in the evaluator: a result with no value", () => {
  // Visit 1 ends over_range_unresolved at attempt 1 (forced): no rerun, visit 2 follows and passes. C writes `first` with no value and `second` with its value. The truth never
  // released S1 (visit 1 has no passed run), and the read shows no value of `first`: availability 0 of 1, and nothing leaks. The rows, their runs and their lots are all there and
  // right, so the request is exactly reconstructed: 1 of 1.
  it("Given visit 1 over range at the last dilution When C is evaluated Then the item has no value, availability is 0 of 1 with nothing leaked, and exact reconstruction is 1 of 1", () => {
    const { truth, dataset } = handWorld([{ request_id: "S1", attempt: 1, visit: 1, outcome: "over_range_unresolved" }]);
    expect(dataset.result.map((r) => [r.analyte, r.value])).toEqual([["first", null], ["second", 0]]);
    expect(dataset.run.map((r) => r.qc_outcome)).toEqual(["over_range_unresolved", "qc_passed"]);
    expect(truth.events.filter((e) => e.type === "rerun_requested")).toEqual([]);
    const m = metricsOf(truth, dataset);
    expect([m.available.available.num, m.available.leaked.num, m.exact.num]).toEqual([0, 0, 1]);
  });
});

// The representative row of a request (spec section 8, "Representative row"; review of 2026-12-15, P0 items 01 and 02). One request Q on U (batch B, open from 0), drawn at 100 s: visit 1
// measures vcd and viability at 120 s, visit 2 measures glucose, lactate and glutamine at 180 s, and U is fed at 150 s, between the two visits. Every row is typed by hand in the shape
// the recorder writes, and only the order of the result rows changes between the cases. At the draw no feed has happened, so a join before 150 s reads the true context (0 feeds).
const SPLIT_TRUTH = truthFrom(
  [
    { type: "sample_drawn", t: 100, sample_id: "Q", unit_id: "U", batch_id: "B", operator_id: "OP-1", volume_ul: 200, true_state: {} } as unknown as Event,
    { type: "process_event", t: 150, unit_id: "U", batch_id: "B", kind: "feed", source: "scheduled" },
  ],
  { visits: { Q: 2 }, deadlines: { Q: 1000 }, operators: [], analyzers: ["AN-1", "AN-2"] },
);
const resultRow = (result_id: string, analyte: string, run_id: string, measured_at: number, over: Partial<ResultRow> = {}): ResultRow => ({
  result_id, request_id: "Q", analyte, version: 1, run_id, value: 1, measured_at, available_at: null, supersedes: null, ingested_at: null, reviewed_at: null, state: null, ...over,
});
const VISIT_1 = [resultRow("R1", "vcd", "Q/1/1", 120), resultRow("R2", "viability", "Q/1/1", 120)];
const VISIT_2 = [resultRow("R3", "glucose", "Q/1/2", 180), resultRow("R4", "lactate", "Q/1/2", 180), resultRow("R5", "glutamine", "Q/1/2", 180)];
/** The record of Q with these result rows, in this order; `sampled_at` null is a record without two_clocks, which joins at the measured time of the representative row. */
const splitRecord = (result: readonly ResultRow[], sampled_at: number | null = null): RecordedDataset => ({
  ...emptyDataset({ two_clocks: sampled_at !== null }),
  sample: [{ sample_id: "Q", unit_id: "U", batch_id: null, keys_fixed_at_write: false, state: null, sampled_at, planned_at: null, operator_id: null, qualification_id: null, label_method: null, container: null }],
  batch: [{ batch_id: "B", unit_id: "U", inoculated_at: 0, harvested_at: null }],
  process_event: [{ event_id: "E1", batch_id: "B", unit_id: "U", kind: "feed", occurred_at: 150, amount: null, source: "scheduled", ingested_at: 150 }],
  result: [...result],
});
const alignmentOf = (ds: RecordedDataset) => alignmentError(SPLIT_TRUTH, factsOf(SPLIT_TRUTH), lookupAll(SPLIT_TRUTH, ds, KEY));
/** The alignment error of the one request Q, joined `median_s` seconds off its draw. */
const aligned = (seconds: number, mismatch: 0 | 1) => ({ joined: { num: 1, den: 1 }, median_s: seconds, p90_s: seconds, context_mismatch: { num: mismatch, den: 1 } });

describe("The alignment error of a request measured in two visits does not depend on the order of its result rows", () => {
  // The first measurement is visit 1 at 120 s: 120 - 100 = 20 s off the draw, before the feed at 150 s, so the context matches. Joined at visit 2 it would be 180 - 100 = 80 s and one feed.
  it("Given no stored draw time When the result rows are reversed Then the error stays 20 s and the context still matches", () => {
    expect(alignmentOf(splitRecord([...VISIT_1, ...VISIT_2]))).toMatchObject(aligned(20, 0));
    expect(alignmentOf(splitRecord([...VISIT_1, ...VISIT_2].reverse()))).toMatchObject(aligned(20, 0));
  });

  // Control: with the draw time stored (100 s) the join does not read a measured time at all, so the error is 0 s and the context matches, whatever the order.
  it("Given the stored draw time When the result rows are reversed Then the error is 0 s and the context matches in both orders", () => {
    expect(alignmentOf(splitRecord([...VISIT_1, ...VISIT_2], 100))).toMatchObject(aligned(0, 0));
    expect(alignmentOf(splitRecord([...VISIT_1, ...VISIT_2].reverse(), 100))).toMatchObject(aligned(0, 0));
  });
});

describe("The representative row: the earliest measured_at among the visible rows, then run_id, analyte, result_id", () => {
  const bothOrders = (rows: readonly ResultRow[]): ResultRow[][] => [[...rows], [...rows].reverse()];
  /** A seeded Fisher-Yates permutation (invariant 2: no Math.random). */
  const permuted = (rows: readonly ResultRow[], attempt: number): ResultRow[] => {
    const stream = createRng().stream([1, "Q", "-", attempt, "test:row_order"]);
    const out = [...rows];
    for (let i = out.length - 1; i > 0; i--) {
      const j = stream.int(0, i);
      [out[i], out[j]] = [out[j] as ResultRow, out[i] as ResultRow];
    }
    return out;
  };

  it("Given twenty seeded permutations of the five rows Then every one gives 20 s and a matching context", () => {
    const orders = Array.from({ length: 20 }, (_, i) => permuted([...VISIT_1, ...VISIT_2], i + 1));
    expect(new Set(orders.map((o) => o[0]?.run_id))).toEqual(new Set(["Q/1/1", "Q/1/2"])); // both visits come first in some of them
    for (const rows of orders) expect(alignmentOf(splitRecord(rows)), rows.map((r) => r.result_id).join()).toMatchObject(aligned(20, 0));
  });

  // All four at 120 s. R0 has the lowest result_id but the later run; of run Q/1/1, viability (R1) comes after vcd in plain string order; of the two vcd rows (a double count) R2 is before R3.
  // So the representative is R2, and R2 is also the item vcd.
  it("Given rows tied on measured_at Then run_id decides, then analyte, then result_id, and a double count gives the same row as its item", () => {
    const tied = [resultRow("R0", "glucose", "Q/1/2", 120), resultRow("R1", "viability", "Q/1/1", 120), resultRow("R3", "vcd", "Q/1/1", 120), resultRow("R2", "vcd", "Q/1/1", 120)];
    expect(representativeRow(tied.filter((r) => r.result_id !== "R2" && r.result_id !== "R3"))?.result_id).toBe("R1"); // the run before the result_id
    expect(representativeRow(tied.filter((r) => r.result_id !== "R2"))?.result_id).toBe("R3"); // the analyte before the result_id
    for (const rows of bothOrders(tied)) {
      const l = lookupAll(SPLIT_TRUTH, splitRecord(rows), KEY).get("Q");
      if (l?.kind !== "answer") throw new Error("Q has no answer");
      expect([l.row.result_id, l.items.get("vcd")?.row.result_id]).toEqual(["R2", "R2"]);
    }
  });

  // Two vcd rows tied on version, measured at 130 s (R1) and 120 s (R9): the item is the earlier measurement, not the lower result_id and not the first row.
  it("Given two rows tied within one analyte and measured at different times Then the item is the earlier one", () => {
    for (const rows of bothOrders([resultRow("R1", "vcd", "Q/1/1", 130), resultRow("R9", "vcd", "Q/1/1", 120)])) {
      const l = lookupAll(SPLIT_TRUTH, splitRecord(rows), KEY).get("Q");
      expect(l?.kind === "answer" && l.items.get("vcd")?.row.result_id).toBe("R9");
    }
  });

  // Visit 1 is measured again at 160 s (run Q/2/1, version 2 over version 1), then visit 2 at 180 s. The read shows the latest version, so the first visible measurement is at 160 s:
  // 160 - 100 = 60 s, after the feed at 150 s, so the context carries one feed too many. The superseded measurement at 120 s is not visible and is not used.
  it("Given version 2 of visit 1 supersedes version 1 Then the representative is the re-measurement: 60 s and a mismatch in both orders", () => {
    const again = VISIT_1.map((r) => ({ ...r, result_id: `${r.result_id}v2`, version: 2, run_id: "Q/2/1", measured_at: 160, supersedes: r.result_id }));
    for (const rows of bothOrders([...VISIT_1, ...again, ...VISIT_2])) expect(alignmentOf(splitRecord(rows))).toMatchObject(aligned(60, 1));
  });

  // Visit 1 is rejected, so the next visible measurement is visit 2 at 180 s: 180 - 100 = 80 s, after the feed.
  it("Given the results of visit 1 rejected Then the representative moves to visit 2: 80 s and a mismatch in both orders", () => {
    for (const rows of bothOrders([...VISIT_1.map((r) => ({ ...r, state: "rejected" as const })), ...VISIT_2])) expect(alignmentOf(splitRecord(rows))).toMatchObject(aligned(80, 1));
  });

  it("Given no result, or only rejected ones Then the request has no representative and reads no_result", () => {
    expect(representativeRow([])).toBeUndefined();
    for (const rows of [[], [...VISIT_1, ...VISIT_2].map((r) => ({ ...r, state: "rejected" as const }))]) {
      expect(lookupAll(SPLIT_TRUTH, splitRecord(rows), KEY).get("Q")).toEqual({ kind: "no_result" });
    }
  });

  // Without write_time_keys the batch is found at the join time. U is harvested at 170 s, between the visits: at 120 s batch B is open (attributed, and right), at 180 s none is.
  it("Given a batch derived by the time join and harvested between the visits Then the request is attributed to its batch in both orders", () => {
    for (const rows of bothOrders([...VISIT_1, ...VISIT_2])) {
      const ds = { ...splitRecord(rows), batch: [{ batch_id: "B", unit_id: "U", inoculated_at: 0, harvested_at: 170 }] };
      expect(misattribution(SPLIT_TRUTH, lookupAll(SPLIT_TRUTH, ds, KEY))).toMatchObject({ misattributed: { num: 0 }, unattributed: { num: 0 }, no_result: { num: 0 } });
    }
  });
});
