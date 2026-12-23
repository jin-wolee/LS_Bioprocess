import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { ComparisonView } from "./Comparison.tsx";
import { READY } from "./fixture.ts";
import type { Pick2 } from "./results_compare.ts";
import type { ReportRow } from "./results_view.ts";
import { all, expand, having, textOf } from "./vnode_tree.ts";
import type { TreeNode } from "./vnode_tree.ts";

// The comparison by metric on Results as a reader meets it (lab_ui.md section 29, items 1 to 5): a metric is a row and the records of the run are the columns. The report is typed by hand and its
// blocks stand in another order than the run; expected values come from the design. The language is fixed by replacing the context hook, so both languages are read without a DOM.

const page = vi.hoisted(() => ({ lang: "en" as "en" | "ko" }));
vi.mock("preact/hooks", async (original) => ({ ...(await original<typeof import("preact/hooks")>()), useContext: () => page.lang }));
beforeEach(() => {
  page.lang = "en";
});

type Block = ExperimentReport["architectures"][number];

const A = "a_manual";
const B = "b_lims_lite";
const C = "c_context";
const MINUS = "c_context_minus_system_issued_id";
const IDS = [A, B, C, MINUS];

const row = (metric: string, median: number, lo = median, hi = median): ReportRow => ({ metric, status: "reported", n_seeds: 20, n_defined: 19, median, lo, hi, denominator: "all analysis requests", den: { min: 390, median: 400, max: 402 }, reason: null });
const none = (metric: string, reason: string): ReportRow => ({ ...row(metric, 0), status: "not_evaluable", n_defined: 0, median: null, lo: null, hi: null, denominator: null, den: null, reason });
const REASON = "sampled_at is not stored";
const detection = (type: string): ReportRow[] => ["realised", "false_alarm", "precision", "recall"].map((f) => row(`detection.by_type.${type}.${f}`, 0.5));
const LIFTED = "hold_limit.availability_limit_lifted";

const rowsOf = (id: string): ReportRow[] => [
  row("holding_time.median_s", 1200, 1100, 1300),
  row("availability.available", 0.8, 0.7, 0.9),
  ...(id === B ? [] : [row("alignment_error.context_mismatch", 0.25, 0.2, 0.3)]),
  row("alignment_error.joined", id === A ? 0.61 : 0.98, 0.6, 0.99),
  row("exact_reconstruction", 0),
  row("utilisation.per_24h.with_setup", 0.4),
  ...["hold_limit.rejected", "hold_limit.exact_reconstruction_limit_lifted", LIFTED].map((m) => (id === A || id === B ? none(m, REASON) : row(m, 0.05))),
  ...detection("label_error"),
  ...detection("feed_in_gap"),
];
const block = (id: string, rows = rowsOf(id)): Block => ({ id, role: id === MINUS ? "ablation" : "preset", ablated_flag: id === MINUS ? "system_issued_id" : null, n_seeds: 20, not_modelled: [], not_evaluable: [], rows });
const reportOf = (...blocks: Block[]): ExperimentReport => ({ architectures: blocks, paired_differences: [] }) as unknown as ExperimentReport;
const REPORT = reportOf(block(C), block(MINUS), block(A), block(B));

const view = (over: { report?: ExperimentReport; ids?: readonly string[]; chosen?: Pick2 | null; onChoose?: (pick: Pick2) => void } = {}) =>
  expand(ComparisonView({ report: REPORT, ids: IDS, ready: READY, chosen: null, onChoose: () => undefined, ...over }));
const tables = (tree: ReturnType<typeof view>): TreeNode[] => all(tree, (n) => n.tag === "table");
const top = (tree: ReturnType<typeof view>): TreeNode => tables(tree)[0] as TreeNode;
const detail = (tree: ReturnType<typeof view>): TreeNode => having(tree, "data-results-detail")[0] as TreeNode;
const rowOf = (within: TreeNode, metric: string): TreeNode => all([within], (n) => n.tag === "tr" && n.props["data-metric"] === metric)[0] as TreeNode;
const cells = (tr: TreeNode): TreeNode[] => having([tr], "data-record-id");
const cell = (within: TreeNode, metric: string, id: string): TreeNode => cells(rowOf(within, metric)).find((c) => c.props["data-record-id"] === id) as TreeNode;
const metricsOf = (within: TreeNode): unknown[] => all([within], (n) => n.tag === "tr" && n.props["data-metric"] !== undefined).map((n) => n.props["data-metric"]);
const keyed = (tree: TreeNode[], key: string): TreeNode[] => all(tree, (n) => n.props["data-i18n"] === key);

const KEY = ["alignment_error.joined", "alignment_error.context_mismatch", "availability.available", LIFTED];

describe("the table at the top", () => {
  it("Given a report whose blocks stand in another order Then the rows are the four metrics and the columns the records in the order of the run", () => {
    const table = top(view());
    expect(metricsOf(table)).toEqual(KEY);
    for (const metric of KEY) expect(cells(rowOf(table, metric)).map((c) => c.props["data-record-id"]), metric).toEqual(IDS);
    const heads = all([table], (n) => n.tag === "th" && n.props["data-column-id"] !== undefined);
    expect(heads.map((h) => h.props["data-column-id"])).toEqual(IDS);
    expect(textOf(heads[3] as TreeNode)).toContain("C with one flag off");
    expect(textOf(heads[3] as TreeNode)).toContain("system_issued_id");
  });

  it("Given a row with a number Then its cell reads the median and the range and neither the seeds nor the denominator", () => {
    const joined = cell(top(view()), "alignment_error.joined", A);
    expect(textOf(joined)).toBe("a_manualmedian 0.61, range 0.6–0.99");
    expect(keyed([top(view())], "results.fig.seeds")).toEqual([]);
    expect(keyed([top(view())], "results.fig.denominator")).toEqual([]);
  });

  it("Given a row with no number Then its cell reads the status in words and holds no digit", () => {
    const lifted = cell(top(view()), LIFTED, A);
    expect(textOf(lifted)).toBe("a_manualnot evaluable");
  });

  it("Given a record with no such row Then its cell says the row is not in the report and holds no digit", () => {
    const mismatch = cell(top(view()), "alignment_error.context_mismatch", B);
    expect(textOf(mismatch)).toBe("b_lims_liteno row in the report");
    expect(having([mismatch], "data-status").map((n) => n.props["data-status"])).toEqual(["missing"]);
  });

  it("Given a record of the run with no block at all Then its column is there and every cell says the row is not in the report", () => {
    const table = top(view({ report: reportOf(block(C)), ids: [A, C] }));
    for (const metric of KEY) expect(textOf(cell(table, metric, A)), metric).toBe("a_manualno row in the report");
    expect(textOf(cell(table, "alignment_error.joined", C))).toContain("0.98");
  });

  it("Given the table Then two notes stand with it: the two alignment rows are read together, and the last row lifts the limit", () => {
    const tree = view() as TreeNode[];
    expect(keyed(tree, "results.cmp.join_note")).toHaveLength(1);
    expect(keyed(tree, "results.cmp.lifted_note")).toHaveLength(1);
  });

  it("Given a table drawn as a grid on a narrow screen Then its rows, heads and cells keep their roles", () => {
    for (const table of tables(view())) {
      expect(table.props.role).toBe("table");
      expect(new Set(all([table], (n) => n.tag === "tr").map((n) => n.props.role))).toEqual(new Set(["row"]));
      expect(new Set(all([table], (n) => n.tag === "td").map((n) => n.props.role))).toEqual(new Set(["cell"]));
      expect(new Set(all([table], (n) => n.tag === "th").map((n) => `${String(n.props.scope)} ${String(n.props.role)}`))).toEqual(new Set(["col columnheader", "row rowheader"]));
    }
  });
});

describe("the detail: a closed fold with every metric in the same columns", () => {
  it("Given Results Then the fold is a closed details whose summary comes first", () => {
    const fold = detail(view());
    expect(fold.tag).toBe("details");
    expect(fold.props.open).toBeUndefined();
    expect((fold.kids[0] as TreeNode).tag).toBe("summary");
  });

  it("Given the report Then every metric but utilisation is a row of the detail, by group: timing, the record, the hold-time rule, detection", () => {
    expect(metricsOf(detail(view()))).toEqual([
      "holding_time.median_s",
      "availability.available", "alignment_error.context_mismatch", "alignment_error.joined", "exact_reconstruction", // as the first record of the run lists them
      "hold_limit.rejected", "hold_limit.exact_reconstruction_limit_lifted", LIFTED,
      ...["label_error", "feed_in_gap"].flatMap((t) => ["recall", "precision", "false_alarm", "realised"].map((f) => `detection.by_type.${t}.${f}`)),
    ]);
    const heads = all([detail(view())], (n) => n.tag === "h3").map((n) => n.props["data-i18n"]);
    expect(heads).toEqual(["results.group.timing", "results.group.record", "results.group.hold_limit", "results.group.detection"]);
  });

  it("Given a figure of the detail Then its seeds, its denominator and its range bar stand with it", () => {
    const joined = cell(detail(view()), "alignment_error.joined", A);
    expect(textOf(joined)).toContain("median 0.61, range 0.6–0.99");
    expect(textOf(joined)).toContain("seeds with a value: 19 of 20");
    expect(textOf(joined)).toContain("median count per seed 400");
    expect(having([joined], "data-bar").map((n) => n.props["data-bar"])).toEqual(["range"]);
  });

  it("Given a row with no number Then the detail gives its status with the reason of the report", () => {
    const lifted = cell(detail(view()), LIFTED, B);
    expect(textOf(lifted)).toContain(`not evaluable reason: ${REASON}`);
    expect(having([lifted], "data-bar").map((n) => n.props["data-bar"])).toEqual(["none"]);
  });

  it("Given the detection rows of an error type Then recall, precision, the false-alarm rate and the realised opportunities are rows of one table, named in words", () => {
    const type = having([detail(view())], "data-error-type")[0] as TreeNode;
    expect(type.props["data-error-type"]).toBe("label_error");
    expect(tables([type])).toHaveLength(1);
    expect(all([type], (n) => n.tag === "th" && n.props.scope === "row").map(textOf)).toEqual(["Recall", "Precision", "False-alarm rate", "Realised opportunities"]);
  });

  it("Given a report with no hold-time rows Then the detail has no such group", () => {
    const report = reportOf(block(A, [row("exact_reconstruction", 0.5)]));
    expect(having(view({ report, ids: [A] }), "data-hold-limit")).toEqual([]);
  });
});

describe("a zero by construction in the detail", () => {
  it("Given exact reconstruction reads zero in A, B and C Then A and B carry the note beside the figure and C, which keeps the fields, does not", () => {
    const fold = detail(view());
    const notes = IDS.map((id) => having([cell(fold, "exact_reconstruction", id)], "data-zero-by-construction").map((n) => n.props["data-zero-by-construction"]));
    expect(notes).toEqual([["two_clocks instrument_state_snapshot"], ["two_clocks instrument_state_snapshot"], [], []]);
    const said = textOf(cell(fold, "exact_reconstruction", A));
    expect(said).toContain("median 0, range 0–0");
    expect(said).toContain("Zero by construction, not an observed zero.");
    expect(said).toContain("the draw time (flag two_clocks is off)");
    expect(said).toContain("the link from a run to the instrument state (flag instrument_state_snapshot is off)");
  });

  it("Given the page in Korean Then the note stands beside the same figures", () => {
    page.lang = "ko";
    const said = textOf(cell(detail(view()), "exact_reconstruction", A));
    expect(said).toContain("구성상 영이며, 관측된 영이 아닙니다.");
    expect(said).toContain("채취 시각 (플래그 two_clocks 꺼짐)");
  });
});

describe("the notes about one record name it", () => {
  const noted = (tree: ReturnType<typeof view>, note: string): unknown[] => having(tree, "data-note-record").filter((n) => all([n], (m) => m.props["data-note"] === note).length > 0).map((n) => n.props["data-note-record"]);

  it("Given two records whose hold-time rows cannot be evaluated Then the note that the rule cannot run stands for each of them", () => {
    expect(noted(view(), "hold-limit-cannot")).toEqual([A, B]);
    expect(having(view(), "data-note-record").map(textOf)[0]).toContain(A);
  });

  it("Given C without system_issued_id Then the label-error sentence stands for it alone", () => {
    expect(noted(view(), "label-error")).toEqual([MINUS]);
  });
});

describe("the flags of each record", () => {
  it("Given the records of the run Then a second closed fold lists the flags of each, in the order of the run", () => {
    const fold = having(view(), "data-results-flags")[0] as TreeNode;
    expect([fold.tag, fold.props.open]).toEqual(["details", undefined]);
    expect(having([fold], "data-flag-list").map((n) => [n.props["data-flag-list"], n.props["data-architecture"]])).toEqual(IDS.map((id) => ["results-legend", id]));
  });
});

describe("the two records of a narrow screen", () => {
  const selects = (tree: ReturnType<typeof view>): TreeNode[] => all(tree, (n) => n.tag === "select");
  const shown = (tree: ReturnType<typeof view>): unknown[] => cells(rowOf(top(tree), KEY[0] as string)).filter((c) => !String(c.props.class ?? "").includes("cmp-out")).map((c) => c.props["data-record-id"]);

  it("Given no pick Then the first two of the run are the ones a narrow screen shows, in the head and in every row of every table", () => {
    const tree = view();
    expect(shown(tree)).toEqual([A, B]);
    for (const table of tables(tree)) {
      const out = all([table], (n) => String(n.props.class ?? "").includes("cmp-out")).map((n) => n.props["data-record-id"] ?? n.props["data-column-id"]);
      expect(new Set(out)).toEqual(new Set([C, MINUS]));
      expect(out).toHaveLength(2 * all([table], (n) => n.tag === "tr").length);
    }
  });

  it("Given a pick Then those two are shown in the order of the run, whichever list named them, and in both languages", () => {
    for (const lang of ["en", "ko"] as const) {
      page.lang = lang;
      const tree = view({ chosen: [C, A] });
      expect(shown(tree), lang).toEqual([A, C]);
      expect(selects(tree).map((s) => s.props.value), lang).toEqual([C, A]);
    }
  });

  it("Given two lists Then each has a label and offers the records in the order of the run", () => {
    const lists = selects(view());
    expect(lists.map((s) => all([s], (n) => n.tag === "option").map((o) => o.props.value))).toEqual([IDS, IDS]);
    const labels = all(view(), (n) => n.tag === "label");
    expect(labels.map((l) => l.props.for)).toEqual(lists.map((s) => s.props.id));
    expect(labels.map(textOf)).toEqual(["First record shown", "Second record shown"]);
  });

  it("When a list is set to a record Then the pick is that record and the other one, and to the record of the other list Then the two swap", () => {
    const picks: Pick2[] = [];
    const lists = selects(view({ onChoose: (p) => picks.push(p) }));
    const change = (at: number, value: string): void => (lists[at]?.props.onChange as (e: unknown) => void)({ currentTarget: { value } });
    change(1, C);
    change(0, B);
    expect(picks).toEqual([[A, C], [B, A]]);
  });

  it("Given a run of two records or of one Then there is nothing to pick and no column is left out", () => {
    for (const ids of [[A, C], [A]]) {
      const tree = view({ ids });
      expect(selects(tree), ids.join()).toEqual([]);
      expect(all(tree, (n) => String(n.props.class ?? "").includes("cmp-out")), ids.join()).toEqual([]);
    }
  });
});

describe("the paired differences in the comparison", () => {
  it("Given the entries of the report Then the view stands between the table and the detail", () => {
    const tree = view();
    const marks = all(tree, (n) => n.props["data-paired"] !== undefined || n.props["data-results-detail"] !== undefined || n.props["data-results-flags"] !== undefined || n === top(tree));
    expect(marks.map((n) => (n.tag === "table" ? "table" : n.props["data-paired"] !== undefined ? "paired" : n.props["data-results-detail"] !== undefined ? "detail" : "flags"))).toEqual(["table", "paired", "detail", "flags"]);
  });
});
