import { describe, expect, it } from "vitest";
import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { KEY_METRICS, chosenPair, columnsOf, groupsOf, pickRecord, rowOf, signed } from "./results_compare.ts";
import type { ReportRow } from "./results_view.ts";

// The pure parts of the comparison by metric (lab_ui.md section 29). Expected values are typed by hand from the design.

const row = (metric: string, median = 0.5): ReportRow => ({ metric, status: "reported", n_seeds: 20, n_defined: 20, median, lo: median, hi: median, denominator: null, den: null, reason: null });
const block = (id: string, metrics: string[]) => ({ id, role: "preset" as const, ablated_flag: null, n_seeds: 20, not_modelled: [], not_evaluable: [], rows: metrics.map((m) => row(m)) });
const report = (...blocks: ReturnType<typeof block>[]) => ({ architectures: blocks }) as unknown as ExperimentReport;

describe("the rows that stand at the top", () => {
  it("Given Results Then they are the joined share, the context mismatch, the availability and the lifted availability, in this order", () => {
    expect(KEY_METRICS).toEqual(["alignment_error.joined", "alignment_error.context_mismatch", "availability.available", "hold_limit.availability_limit_lifted"]);
  });
});

describe("columnsOf and rowOf: the records are the columns, in the order of the run", () => {
  const two = report(block("c_context", ["exact_reconstruction"]), block("a_manual", ["exact_reconstruction", "attributable"]));

  it("Given blocks in another order Then the columns follow the run's ids", () => {
    expect(columnsOf(two, ["a_manual", "c_context"]).map((c) => [c.id, c.block?.id])).toEqual([["a_manual", "a_manual"], ["c_context", "c_context"]]);
  });

  it("Given a run's id with no block Then its column is there with no block, and every row of it is missing", () => {
    const columns = columnsOf(two, ["a_manual", "b_lims_lite"]);
    expect(columns.map((c) => c.block?.id ?? null)).toEqual(["a_manual", null]);
    expect(rowOf(columns[1] as (typeof columns)[number], "exact_reconstruction")).toBeNull();
  });

  it("Given a record without a row Then the cell is null, never another record's row and never a zero", () => {
    const [a, c] = columnsOf(two, ["a_manual", "c_context"]);
    expect(rowOf(a as NonNullable<typeof a>, "attributable")?.metric).toBe("attributable");
    expect(rowOf(c as NonNullable<typeof c>, "attributable")).toBeNull();
  });
});

describe("groupsOf: every metric of every record, grouped, without utilisation", () => {
  const columns = columnsOf(
    report(
      block("a_manual", ["holding_time.median_s", "exact_reconstruction", "utilisation.per_24h.with_setup", "detection.by_type.label_error.precision", "detection.by_type.label_error.recall", "detection.by_type.label_error.by_detector.VR-009"]),
      block("c_context", ["holding_time.median_s", "attributable", "hold_limit.rejected", "detection.by_type.label_error.false_alarm", "detection.by_type.label_error.realised", "detection.by_type.feed_in_gap.recall"]),
    ),
    ["a_manual", "c_context"],
  );
  const groups = groupsOf(columns);

  it("Given two records Then each group holds the union of their metrics, in the order first met", () => {
    expect(groups.timing).toEqual(["holding_time.median_s"]);
    expect(groups.record).toEqual(["exact_reconstruction", "attributable"]);
    expect(groups.hold_limit).toEqual(["hold_limit.rejected"]);
  });

  it("Given detection rows Then each type's rows stand as recall, precision, false-alarm rate, realised, whatever the order of the report, and no per-detector count", () => {
    expect(groups.detection).toEqual([
      { type: "label_error", metrics: ["detection.by_type.label_error.recall", "detection.by_type.label_error.precision", "detection.by_type.label_error.false_alarm", "detection.by_type.label_error.realised"] },
      { type: "feed_in_gap", metrics: ["detection.by_type.feed_in_gap.recall"] },
    ]);
  });
});

describe("the two records of a narrow screen", () => {
  const ids = ["a_manual", "b_lims_lite", "c_context"];

  it("Given no pick Then the first two of the run; given one record Then that record twice", () => {
    expect(chosenPair(ids, null)).toEqual(["a_manual", "b_lims_lite"]);
    expect(chosenPair(["c_context"], null)).toEqual(["c_context", "c_context"]);
  });

  it("Given a pick of two records of the run Then it stands; given a record the run does not have or one record twice Then the first two", () => {
    expect(chosenPair(ids, ["c_context", "a_manual"])).toEqual(["c_context", "a_manual"]);
    expect(chosenPair(ids, ["c_context", "c_context_minus_two_clocks"])).toEqual(["a_manual", "b_lims_lite"]);
    expect(chosenPair(ids, ["a_manual", "a_manual"])).toEqual(["a_manual", "b_lims_lite"]);
  });

  it("Given a list takes the record of the other Then the two swap, and otherwise only that list changes", () => {
    expect(pickRecord(["a_manual", "b_lims_lite"], 0, "c_context")).toEqual(["c_context", "b_lims_lite"]);
    expect(pickRecord(["a_manual", "b_lims_lite"], 1, "c_context")).toEqual(["a_manual", "c_context"]);
    expect(pickRecord(["a_manual", "b_lims_lite"], 0, "b_lims_lite")).toEqual(["b_lims_lite", "a_manual"]);
    expect(pickRecord(["a_manual", "b_lims_lite"], 1, "a_manual")).toEqual(["b_lims_lite", "a_manual"]);
  });
});

describe("signed: a difference in percentage points as the report gives it", () => {
  it.each([[12.3456, "+12.3"], [-7, "-7"], [0, "0"], [100, "+100"], [-0.5, "-0.5"]])("Given %d Then %s (not multiplied)", (value, shown) => {
    expect(signed(value)).toBe(shown);
  });
});
