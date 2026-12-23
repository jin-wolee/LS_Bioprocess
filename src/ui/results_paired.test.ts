import { describe, expect, it, vi } from "vitest";
import type { ExperimentReport, PairedRow } from "../../engine/src/generated/experiment_report.schema";
import { pairedDifferences } from "../../engine/src/experiments/assembly/paired_differences.ts";
import type { NoValue, PairRecord } from "../../engine/src/experiments/assembly/paired_differences.ts";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import type { Key } from "../i18n/index.ts";
import { PairedView } from "./PairedView.tsx";
import { all, expand, having, textOf as text } from "./vnode_tree.ts";
import type { TreeNode as Node } from "./vnode_tree.ts";

// The paired differences on Results (lab_ui.md section 29, item 6; spec section 8, "Paired differences between two records"). The entries are typed by hand; the numbers are percentage points already.

vi.mock("preact/hooks", async (original) => ({ ...(await original<typeof import("preact/hooks")>()), useContext: () => "en" }));

type Entry = ExperimentReport["paired_differences"][number];
const paired = (metric: string, over: Partial<PairedRow> = {}): PairedRow => ({ metric, status: "reported", n_pairs: 20, median: 12.3456, lo: -7, hi: 40, excluded: [], reason: null, ...over });
const NONE: Partial<PairedRow> = { status: "no_valid_pair", n_pairs: 0, median: null, lo: null, hi: null, reason: "no valid pair: a record cannot evaluate the metric" };
const ENTRIES: Entry[] = [
  {
    comparison: "c_context", baseline: "a_manual", unit: "percentage points", n_seeds: 20,
    rows: [
      paired("alignment_error.joined", { n_pairs: 18, excluded: [{ reason: "none_occurred", records: ["a_manual"], seeds: [1009, 1103] }] }),
      paired("alignment_error.context_mismatch", { median: -20, lo: -25, hi: 0 }),
      paired("availability.available"),
      paired("hold_limit.availability_limit_lifted", { ...NONE, excluded: [{ reason: "not_evaluable", records: ["a_manual"], seeds: [1009] }] }),
      paired("holding_time.started", { median: 0, lo: 0, hi: 0 }),
      paired("detection.by_type.label_error.recall"),
    ],
  },
  { comparison: "c_context", baseline: "c_context_minus_two_clocks", unit: "percentage points", n_seeds: 20, rows: [paired("availability.available")] },
];
const tree = expand(PairedView({ entries: ENTRIES }));
const pairs = having(tree, "data-comparison");
const cells = (i: number): Node[] => having([pairs[i] as Node], "data-metric");

describe("PairedView", () => {
  it("Given two entries Then one group each, headed by the comparison record minus the baseline record, read from the fields", () => {
    expect(pairs.map((p) => [p.props["data-comparison"], p.props["data-baseline"]])).toEqual([["c_context", "a_manual"], ["c_context", "c_context_minus_two_clocks"]]);
    const head = all([pairs[0] as Node], (n) => n.props["data-i18n"] === "results.paired.pair")[0] as Node;
    expect(text(head)).toBe("c_context minus a_manual");
  });

  it("Given an entry Then the four key rows in order, and none of the truth quantities or the detection rows", () => {
    expect(cells(0).map((c) => c.props["data-metric"])).toEqual(["alignment_error.joined", "alignment_error.context_mismatch", "availability.available", "hold_limit.availability_limit_lifted"]);
  });

  it("Given a row Then the median and the range are percentage points as the report gives them, signed, with the pairs out of the seeds", () => {
    const joined = cells(0)[0] as Node;
    expect(text(joined)).toContain("+12.3 percentage points");
    expect(text(joined)).toContain("range -7 to +40");
    expect(text(joined)).toContain("pairs of seeds: 18 of 20");
    expect(text(joined)).not.toContain("1234");
    const mismatch = cells(0)[1] as Node;
    expect(text(mismatch)).toContain("-20 percentage points");
    expect(text(mismatch)).toContain("range -25 to 0");
  });

  it("Given seeds left out Then they are listed by reason with their records and seeds, the reason as a dictionary text of the code", () => {
    const items = having([cells(0)[0] as Node], "data-reason");
    expect(items.map((i) => i.props["data-reason"])).toEqual(["none_occurred"]);
    expect(text(items[0] as Node)).toBe("the denominator is zero in a record (records a_manual): seeds 1009, 1103");
    expect(having([cells(0)[1] as Node], "data-reason")).toEqual([]);
  });

  it("Given a row with no valid pair Then it says so with its reasons and carries no number, and the engine's English sentence is not printed", () => {
    const lifted = cells(0)[3] as Node;
    expect(lifted.props["data-status"]).toBe("no_valid_pair");
    expect(all([lifted], (n) => n.props["data-i18n"] === "results.paired.status.no_valid_pair")).toHaveLength(1);
    expect(text(lifted)).toContain("a record cannot evaluate the metric (records a_manual): seeds 1009");
    expect(text(lifted)).not.toContain("percentage points");
    expect(text(lifted)).not.toContain("no valid pair:");
  });

  it("Given an entry without a key row Then the cell says it is not in the report and has no number", () => {
    const second = cells(1);
    expect(second.map((c) => c.props["data-status"])).toEqual(["missing", "missing", "reported", "missing"]);
    expect(all([second[0] as Node], (n) => n.props["data-i18n"] === "results.cmp.missing")).toHaveLength(1);
    expect(text(second[0] as Node)).not.toMatch(/\d/);
  });

  it("Given a run of one record Then there is no group and the view says there is no pair", () => {
    const none = expand(PairedView({ entries: [] }));
    expect(having(none, "data-comparison")).toEqual([]);
    expect(all(none, (n) => n.props["data-i18n"] === "results.paired.none")).toHaveLength(1);
  });
});

describe("the words of the reasons", () => {
  const REASONS = ["seed_missing", "truth_log_differs", "not_modelled", "not_applicable", "not_evaluable", "none_occurred"] as const;

  /** A pair of records of one seed that gives the reason asked for, so the engine's own sentence can be read. */
  const engineSentence = (reason: (typeof REASONS)[number]): string => {
    const record = (id: string, hash: string, share: number | NoValue, seeds: number[] = [1]): PairRecord => ({ id, seeds: new Map(seeds.map((s) => [s, { truth_log_hash: hash, shares: new Map([["m", share]]) }])) });
    const other = reason === "seed_missing" ? record("p_minus_x", "h", 1, []) : record("p_minus_x", reason === "truth_log_differs" ? "g" : "h", reason === "truth_log_differs" ? 1 : reason);
    return pairedDifferences([record("p", "h", 1), other], "p", [1])[0]?.rows[0]?.reason ?? "";
  };

  it.each(REASONS)("Given the code %s Then the English text is the engine's own words and the Korean text is written", (reason) => {
    const key = `results.paired.reason.${reason}` as Key;
    expect(engineSentence(reason)).toBe(`no valid pair: ${en[key]}`);
    expect(ko[key]).toBeTruthy();
    expect(ko[key]).not.toBe(en[key]);
  });
});
