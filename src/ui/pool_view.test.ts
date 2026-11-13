import { describe, expect, it } from "vitest";
import { axisFor, reportRow } from "./pool_view.ts";

// S4 batch 6b (lab_ui.md section 27, item 8): a row of the SC10 or SC15 report, as the row of the report of experiment 1 that one figure draws. A figure must print its denominator (spec section 8: no share without
// one), so the row carries the wording and the count the report gives it. Typed by hand from the report's own shape.

const EXACT = { metric: "exact", n_seeds: 20, n_defined: 20, median: 1, lo: 1, hi: 1 };
const DENOMINATORS = [
  { metric: "exact", denominator: "all pool samples drawn", min: 3, median: 3, max: 3 },
  { metric: "shares.no_origin", denominator: "all pool samples drawn", min: 3, median: 3, max: 3 },
];

describe("reportRow", () => {
  it("Given a share of the report and its denominator Then the row is reported, with the wording and the count of the denominator beside the median and the spread", () => {
    expect(reportRow(EXACT, DENOMINATORS)).toEqual({
      metric: "exact", status: "reported", n_seeds: 20, n_defined: 20, median: 1, lo: 1, hi: 1,
      denominator: "all pool samples drawn", den: { min: 3, median: 3, max: 3 }, reason: null,
    });
  });

  it("Given a count with no denominator (the pool results after the horizon end) Then the row has none: a count is not a share", () => {
    const row = reportRow({ metric: "after_horizon", n_seeds: 20, n_defined: 20, median: 0, lo: 0, hi: 0 }, DENOMINATORS);
    expect([row.denominator, row.den, row.status]).toEqual([null, null, "reported"]);
  });

  it("Given a figure that no seed defines (a share over a zero denominator, the hold time of no visit) Then the row says none occurred and holds no number", () => {
    const row = reportRow({ metric: "shares.no_origin", n_seeds: 20, n_defined: 0, median: null, lo: null, hi: null }, DENOMINATORS);
    expect([row.status, row.median, row.lo, row.hi]).toEqual(["none_occurred", null, null, null]);
  });
});

describe("axisFor", () => {
  const rows = (...r: Parameters<typeof reportRow>[0][]) => r.map((x) => reportRow(x, DENOMINATORS));

  it("Given a share (a row with a denominator) in any block Then the axis is zero to one for every block", () => {
    expect(axisFor([{ rows: rows(EXACT) }, { rows: rows({ ...EXACT, median: 0, lo: 0, hi: 0 }) }], "exact")).toBe(1);
  });

  it("Given a count or a time (no denominator) Then the axis is zero to the largest upper end of the spread over the blocks shown, so that the bars of the blocks are comparable", () => {
    const hold = (hi: number) => ({ metric: "hold_time.sec_purity.median_s", n_seeds: 3, n_defined: 3, median: hi / 2, lo: 1, hi });
    expect(axisFor([{ rows: rows(hold(4000)) }, { rows: rows(hold(5040)) }], "hold_time.sec_purity.median_s")).toBe(5040);
  });
});
