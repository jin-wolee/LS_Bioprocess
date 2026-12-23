import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input } from "../../src/analysis.ts";
import { parseKey } from "../../src/evaluate/answer_key.ts";
import { misattribution } from "../../src/evaluate/attribution.ts";
import { availability } from "../../src/evaluate/availability.ts";
import { phantomEffect } from "../../src/evaluate/effects.ts";
import { evaluate } from "../../src/evaluate/evaluate.ts";
import { lookupAll } from "../../src/evaluate/query.ts";
import { alignmentError, exactReconstruction } from "../../src/evaluate/reconstruction.ts";
import { factsOf, truthFrom } from "../../src/evaluate/truth.ts";
import { labSeed } from "../../src/experiments/assembly/lab/seed_setup.ts";
import type { RunSpec } from "../../src/experiments/assembly/lab/spec.ts";
import { keyFile } from "../../src/experiments/assembly/key_file.ts";
import { buildReport } from "../../src/experiments/assembly/report.ts";
import { runSeed } from "../../src/experiments/assembly/run_seed.ts";
import type { Event } from "../../src/generated/event.schema";
import { observeEvents } from "../../src/observe.ts";
import { FLAG_NAMES, parseArchitecture } from "../../src/record/architecture.ts";
import { representativeRow, resultsAsOf } from "../../src/record/asof.ts";
import { record } from "../../src/record/recorder.ts";
import type { RecordedDataset, ResultRow } from "../../src/record/types.ts";
import { createRng } from "../../src/rng.ts";
import { CONFIG, emptyDataset } from "../support/eval_fixture.ts";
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

// Item 17 of the review of 2026-12-15: edge cases before a deploy. Expected values by hand, written before the run, from spec section 8 (the table of metrics, "Representative row", "Paired differences
// between two records"), data_model section 5 ("Bitemporal and as-of rule": the highest version, then the greatest available_at) and data_model section 7 ("Report rows": none_occurred where the
// denominator is zero; a share is never 0 or 1 for it).

const EVERY_FLAG = Object.fromEntries(FLAG_NAMES.map((f) => [f, true]));
const ARCHS = ["a_manual", "c_context"] as const;
const EDGE_KEYS = keyFile({ engine_version: "0.1.0", scenario_id: "hand", seed: 1 }, Object.fromEntries(ARCHS.map((a) => [a, { materialised: [], not_modelled: [] }])));

const cellOf = (truth: ReturnType<typeof truthFrom>, ds: RecordedDataset, id: string, seed = 1) => ({
  ...evaluate({ truth, dataset: ds, not_evaluable: [], key_text: EDGE_KEYS, architecture: id, config: CONFIG }),
  seed,
});
/** The report of one or more worlds, one world for each seed, with the records a_manual and c_context. */
const reportOf = (worlds: readonly { truth: ReturnType<typeof truthFrom>; ds: RecordedDataset }[]) =>
  buildReport(
    {
      scenario_id: "hand", engine_version: "0.1.0", seeds: worlds.map((_, i) => i + 1), review: { timing: "next_shift_start", reject_also: [] },
      outcomes: worlds.map((w, i) => ({ seed: i + 1, truth_log_hash: `h${i + 1}`, key_text: EDGE_KEYS, cells: ARCHS.map((id) => cellOf(w.truth, w.ds, id, i + 1)) })),
    },
    { experiment_id: "hand", min_seeds: 20, ablations_of: "c_context" },
  );

/** Every `{num, den, value}` of a document by its path. */
const sharesIn = (node: unknown, path = ""): [string, { num: number; den: number; value: number | null }][] => {
  if (node && typeof node === "object" && "den" in node && "num" in node && "value" in node) return [[path, node as { num: number; den: number; value: number | null }]];
  return node && typeof node === "object" ? Object.entries(node).flatMap(([k, v]) => sharesIn(v, path === "" ? k : `${path}.${k}`)) : [];
};
const hasNaN = (node: unknown): boolean => (typeof node === "number" ? Number.isNaN(node) : !!node && typeof node === "object" && Object.values(node).some(hasNaN));
/** A count is not a metric over requests (the realised opportunities of a type, the flags of a detector, the sizes of a contrast group), and utilisation is over staffed time. */
const overStaffedTimeOrACount = (metric: string) => metric.startsWith("utilisation.") || /\.realised$|\.by_detector\.|^phantom_effect\.n_[ab]$/.test(metric);
const WORDS = /[a-z]+ [a-z]+/;

// No request at all: no draw and no refused draw.
const NOBODY = { truth: truthFrom([], { visits: {}, deadlines: {}, operators: [], analyzers: ["AN-1"] }), ds: emptyDataset(EVERY_FLAG) };
// One request Q, drawn at 100 s and never run: no run, no result. The record holds its sample row with the draw time and the operator.
const UNRUN = {
  truth: truthFrom(
    [{ type: "sample_drawn", t: 100, sample_id: "Q", unit_id: "U", batch_id: "B", operator_id: "OP-1", volume_ul: 200, true_state: {} } as unknown as Event],
    { visits: { Q: 1 }, deadlines: { Q: 1000 }, operators: [{ operator_id: "OP-1", qualified: true }], analyzers: ["AN-1"] },
  ),
  ds: {
    ...emptyDataset(EVERY_FLAG),
    sample: [{ sample_id: "Q", unit_id: "U", batch_id: "B", keys_fixed_at_write: true, state: null, sampled_at: 100, planned_at: null, operator_id: "OP-1", qualification_id: null, label_method: null, container: null }],
  } satisfies RecordedDataset,
};
/** The medians and p90s of the three spans, each over the requests of its share. */
const SPANS = ["holding_time.median_s", "holding_time.p90_s", "turnaround.median_s", "turnaround.p90_s", "alignment_error.median_s", "alignment_error.p90_s"];

describe("A zero denominator reads as a status and a reason, never as 0 and never as NaN", () => {
  // No request: each share over requests is 0 of 0 with no value; a median over nobody has no value. One analyzer staffed for one Monday (10 h) with nothing to do is a real 0 of 36000 s.
  it("Given no request at all Then every share over requests has no value, every median is null and no number is NaN", () => {
    const m = cellOf(NOBODY.truth, NOBODY.ds, "c_context");
    const shares = sharesIn(m.metrics);
    const overRequests = shares.filter(([path]) => !path.startsWith("utilisation."));
    expect(overRequests.map(([path]) => path)).toEqual(expect.arrayContaining([
      "holding_time.started", "holding_time.sla_exceedance", "turnaround.released", "availability.available", "availability.leaked", "misattribution.no_result", "exact_reconstruction",
      "alignment_error.joined", "alignment_error.context_mismatch", "rerun_traceability", "attributable", "detection.by_type.label_error.recall", "detection.by_type.label_error.false_alarm",
    ]));
    for (const [path, s] of overRequests) expect([path, s.num, s.den, s.value]).toEqual([path, 0, 0, null]);
    expect(m.metrics.utilisation.per_staffed_window.with_setup).toMatchObject({ num: 0, den: 36000, value: 0 });
    expect([m.metrics.holding_time.median_s, m.metrics.turnaround.median_s, m.metrics.alignment_error.median_s, m.metrics.alignment_error.p90_s]).toEqual([null, null, null, null]);
    expect(hasNaN(m)).toBe(false);
  });

  it("Given no request in any seed When the report is built Then no row over requests carries a number, each says why in words, and no pair of seeds gives a difference", () => {
    const report = reportOf([NOBODY, NOBODY]);
    for (const block of report.architectures) {
      for (const row of block.rows.filter((r) => !overStaffedTimeOrACount(r.metric))) {
        expect([block.id, row.metric, row.status === "reported", row.median, row.lo, row.hi, row.n_defined]).toEqual([block.id, row.metric, false, null, null, null, 0]);
        expect(row.reason, row.metric).toMatch(WORDS);
      }
      const status = (metric: string) => block.rows.find((r) => r.metric === metric)?.status;
      expect(["exact_reconstruction", "availability.available", "rerun_traceability", "detection.by_type.label_error.precision"].map(status)).toEqual(Array(4).fill("none_occurred"));
    }
    const rows = report.paired_differences[0]?.rows ?? [];
    expect(rows.map((r) => r.metric)).toEqual(expect.arrayContaining(["exact_reconstruction", "availability.available", "alignment_error.joined"]));
    for (const row of rows.filter((r) => !r.metric.startsWith("utilisation."))) {
      expect([row.metric, row.status, row.median, row.lo, row.hi, row.n_pairs]).toEqual([row.metric, "no_valid_pair", null, null, null, 0]);
      expect(row.reason, row.metric).toMatch(WORDS);
    }
    expect(hasNaN(report)).toBe(false);
  });

  // One request, never run: it counts in every share over all requests (a real 0, or 1 for the exceedance and for no_result), and nobody is eligible for the medians, for rerun traceability, recall and
  // precision. It is clean for every type and unflagged, so the false-alarm rate is a real 0 of 1.
  it("Given one request never run Then a share over all requests is a number and a share over no eligible request has none, and every median is null", () => {
    const m = cellOf(UNRUN.truth, UNRUN.ds, "c_context").metrics;
    expect(m.holding_time).toMatchObject({ started: { num: 0, den: 1, value: 0 }, median_s: null, p90_s: null, sla_exceedance: { num: 1, den: 1, value: 1 } });
    expect(m.turnaround).toMatchObject({ released: { num: 0, den: 1 }, median_s: null, p90_s: null });
    expect([m.availability.available, m.exact_reconstruction, m.alignment_error.joined, m.alignment_error.context_mismatch, m.attributable].map((s) => [s.num, s.den])).toEqual(Array(5).fill([0, 1]));
    expect(m.misattribution.no_result).toMatchObject({ num: 1, den: 1 });
    expect(m.alignment_error.median_s).toBeNull();
    expect(m.rerun_traceability).toMatchObject({ num: 0, den: 0, value: null });
    const label = m.detection.by_type.label_error;
    expect([label.recall, label.precision, label.false_alarm].map((s) => typeof s === "object" && [s.num, s.den, s.value])).toEqual([[0, 0, null], [0, 0, null], [0, 1, 0]]);
    const block = reportOf([UNRUN]).architectures.find((a) => a.id === "c_context");
    for (const metric of ["rerun_traceability", "detection.by_type.label_error.recall"]) {
      const row = block?.rows.find((r) => r.metric === metric);
      expect([metric, row?.status, row?.median]).toEqual([metric, "none_occurred", null]);
      expect(row?.reason, metric).toMatch(WORDS);
    }
    expect(block?.rows.find((r) => r.metric === "detection.by_type.label_error.false_alarm")).toMatchObject({ status: "reported", median: 0 });
  });

  // A group contrast with no result in either group (spec section 8, "Phantom effect size", over the requests in the contrast): no value, and the report row says so.
  it("Given a contrast with no result in either group Then the phantom effect has no value", () => {
    const effect = phantomEffect(NOBODY.truth, NOBODY.ds, parseKey(EDGE_KEYS, "c_context"), { analyte: "vcd", group_a: "AN-1", group_b: "AN-2" });
    expect(effect).toMatchObject({ n_a: 0, n_b: 0, true_effect: null, recorded_effect: null, pooled_truth_sd: null, value: null });
  });

  // Spec section 8, "Paired differences between two records": a row for "each metric that is a share of a denominator". A median in seconds is no share, with a value or without one.
  it("Given medians with no value Then the paired differences hold no row for them", () => {
    const metrics = reportOf([UNRUN]).paired_differences[0]?.rows.map((r) => r.metric) ?? [];
    expect(metrics).toContain("exact_reconstruction");
    expect(metrics.filter((m) => SPANS.includes(m))).toEqual([]);
  });

  // data_model section 7, "Report rows": one row per number of the metrics document and architecture, and a median or p90 takes the denominator of the share printed beside it. So a median with no
  // value in any seed is still a row, with its status and the reason in words (as phantom_effect is, "never 0 and never a missing row").
  // The engine disagrees: aggregate.ts, `flatten` drops a null that is not inside a share, so the report has no row at all for the six medians and p90s. A reader of the report gets no status and no
  // reason. engine/src is not changed here.
  it.fails("Given a median over no eligible request in any seed Then the report has its row, with a status and a reason", () => {
    const rows = reportOf([UNRUN, UNRUN]).architectures.find((a) => a.id === "c_context")?.rows ?? [];
    expect(SPANS.map((metric) => rows.find((r) => r.metric === metric)?.status)).toEqual(Array(SPANS.length).fill("none_occurred"));
  });
});

// Several versions with one time stamp (all measured at 120 s and, except where named, available at 200 s). vcd has version 1 (run Q/1/1) and two rows of version 2 (the rerun Q/2/1, recorded twice);
// viability has version 1 (run Q/1/1). The read shows the highest version of each analyte: R2, R3 and R4. The representative: all at 120 s, so the lowest run_id, Q/1/1: R4. Of the two vcd rows, tied on
// measured_at, run_id and analyte, the lowest result_id: R2. Draw at 100 s and no stored draw time: joined at 120 s, 20 s off, before the feed at 150 s.
const permutations = <T,>(xs: readonly T[]): T[][] => (xs.length <= 1 ? [[...xs]] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest])));
const stamped = (result_id: string, analyte: string, run_id: string, version: number, available_at: number) => resultRow(result_id, analyte, run_id, 120, { version, available_at });
const SAME_STAMP = [
  stamped("R1", "vcd", "Q/1/1", 1, 200), { ...stamped("R3", "vcd", "Q/2/1", 2, 200), supersedes: "R1" }, { ...stamped("R2", "vcd", "Q/2/1", 2, 200), supersedes: "R1" },
  stamped("R4", "viability", "Q/1/1", 1, 200),
];
const stampedRecord = (rows: readonly ResultRow[]): RecordedDataset => ({ ...splitRecord(rows), architecture: emptyDataset({ available_at: true }).architecture });
const shownAt = (rows: readonly ResultRow[], asOf: number) => resultsAsOf(stampedRecord(rows), asOf).map((r) => r.result_id).sort();

describe("Several versions with one time stamp: the choice does not depend on the order of the rows", () => {
  it("Given versions and a double count at one stamp Then every one of the 24 orders reads R2, R3 and R4, takes R4 as representative and R2 as the item vcd", () => {
    const orders = permutations(SAME_STAMP);
    expect(orders).toHaveLength(24);
    for (const rows of orders) {
      const order = rows.map((r) => r.result_id).join();
      expect([shownAt(rows, 199), shownAt(rows, 200)], order).toEqual([[], ["R2", "R3", "R4"]]);
      expect(representativeRow(resultsAsOf(stampedRecord(rows), 200))?.result_id, order).toBe("R4");
      const l = lookupAll(SPLIT_TRUTH, stampedRecord(rows), KEY).get("Q");
      expect(l?.kind === "answer" && [l.row.result_id, l.items.get("vcd")?.row.result_id, l.items.get("viability")?.row.result_id], order).toEqual(["R4", "R2", "R4"]);
      expect(alignmentOf(stampedRecord(rows)), order).toMatchObject(aligned(20, 0));
    }
  });

  // Without viability the representative is the lower result_id of the two version 2 rows.
  it("Given only the three vcd rows Then every one of the 6 orders takes R2", () => {
    for (const rows of permutations(SAME_STAMP.slice(0, 3))) expect(representativeRow(resultsAsOf(stampedRecord(rows), 200))?.result_id, rows.map((r) => r.result_id).join()).toBe("R2");
  });

  // The version decides before available_at: version 2 (available at 250) is shown over version 1 even though version 1 became available later (300, a release at review); of two rows of version 2
  // the one available later (250, not 200) is the latest. So the read at 300 s shows A3 alone, in every order.
  it("Given one measured_at and different available_at Then the highest version and then the latest available_at are shown in every order", () => {
    const rows = [stamped("A1", "vcd", "Q/1/1", 1, 300), stamped("A2", "vcd", "Q/2/1", 2, 200), stamped("A3", "vcd", "Q/2/1", 2, 250)];
    for (const order of permutations(rows)) expect(shownAt(order, 300), order.map((r) => r.result_id).join()).toEqual(["A3"]);
  });

  // The whole metrics document of C on the hand world of F1 (one request, two visits): `first` as version 1 and as version 2 recorded twice, all with the stamps of version 1, and `second`. Version 2 is
  // shown, its two rows are a double count; the truth has one request, released at 20 s, before its deadline at 1000 s.
  it("Given the versions of one item with equal stamps in any order Then evaluate gives one and the same metrics document", () => {
    const { truth, dataset } = handWorld();
    const [first, second] = dataset.result as [ResultRow, ResultRow];
    const versions: ResultRow[] = [first, { ...first, result_id: `${first.result_id}-v2`, version: 2, supersedes: first.result_id }, { ...first, result_id: `${first.result_id}-v2b`, version: 2, supersedes: first.result_id }, second];
    const text = keyFile({ engine_version: "0.1.0", scenario_id: "hand", seed: 1 }, { C: { materialised: [], not_modelled: [] } });
    const documents = permutations(versions).map((result) => evaluate({ truth, dataset: { ...dataset, result }, not_evaluable: [], key_text: text, architecture: "C", config: CONFIG }));
    expect(documents).toHaveLength(24);
    for (const d of documents) expect(d).toEqual(documents[0]);
    expect(documents[0]?.metrics).toMatchObject({
      exact_reconstruction: { num: 1, den: 1 }, availability: { available: { num: 1, den: 1 }, leaked: { num: 0, den: 1 } }, alignment_error: { median_s: 0, context_mismatch: { num: 0, den: 1 } },
      misattribution: { misattributed: { num: 0, den: 1 }, unattributed: { num: 0, den: 1 }, no_result: { num: 0, den: 1 } },
    });
  });

  // The phantom effect reads the recorded value of each request of a contrast. Spec section 8 says the order of the rows enters neither the representative nor the analyst query; it does not name the row
  // the phantom effect reads for a double count. The engine takes the first one of the list (effects.ts, left as it was on 2026-12-22): the figure changes with the order. Hand values: four requests of
  // vcd, two on each analyzer with true values 1 and 3, so the true effect is 0 and the pooled truth SD is the square root of 2. Q1 is recorded twice at one stamp, as 1 and as 5: taking 1 the effect
  // is 0, taking 5 the mean of group a is 4 against 2, which is 2 / 1.414 = 1.414.
  const groups = [["Q1", "AN-1", 1], ["Q2", "AN-1", 3], ["Q3", "AN-2", 1], ["Q4", "AN-2", 3]] as const;
  const contrastTruth = truthFrom(
    groups.map(([request_id, analyzer, value], i) => ({ type: "result_measured", t: 100 + i, request_id, analyte: "vcd", attempt: 1, visit: 1, analyzer, value, true_value: value, noise: 0 }) as unknown as Event),
    { visits: {}, deadlines: {}, operators: [], analyzers: ["AN-1", "AN-2"] },
  );
  const contrastRows = [resultRow("R1", "vcd", "Q1/1/1", 120, { request_id: "Q1", value: 1 }), resultRow("R9", "vcd", "Q1/1/1", 120, { request_id: "Q1", value: 5 }),
    ...groups.slice(1).map(([id, , value]) => resultRow(`R-${id}`, "vcd", `${id}/1/1`, 120, { request_id: id, value }))];

  it.fails("Given two values of one request at one stamp Then the phantom effect is the same in every order", () => {
    const values = permutations(contrastRows).map(
      (result) => phantomEffect(contrastTruth, { ...emptyDataset(), result }, parseKey(EDGE_KEYS, "c_context"), { analyte: "vcd", group_a: "AN-1", group_b: "AN-2" })?.value,
    );
    expect(new Set(values).size).toBe(1);
  });
});
