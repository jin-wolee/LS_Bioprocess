import { describe, expect, it, vi } from "vitest";
import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import { READY } from "./fixture.ts";
import { ComparisonView } from "./Comparison.tsx";
import { Detection, Report } from "./Results.tsx";
import { groupRows } from "./results_view.ts";
import type { ReportRow } from "./results_view.ts";
import { initial } from "./state.ts";
import type { State } from "./state.ts";
import { all, expand, having, textOf } from "./vnode_tree.ts";
import type { Tree, TreeNode } from "./vnode_tree.ts";

// The Results screen as elements (no DOM): which figures a detection block shows and in what order, and when the label-error sentence appears (lab_ui.md sections 3 and 10; spec section 8,
// rule 3: recall beside precision and the false-alarm rate). Function components that use no hook can be called, and their output walked; a child component stays an element with its props.

vi.mock("preact/hooks", async (original) => ({ ...(await original<typeof import("preact/hooks")>()), useContext: () => "en" }));

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}
type Block = ExperimentReport["architectures"][number];

const isVNode = (x: unknown): x is VNode => typeof x === "object" && x !== null && "type" in x && "props" in x;
const walk = (node: unknown, found: VNode[] = []): VNode[] => {
  if (Array.isArray(node)) node.forEach((n) => walk(n, found));
  else if (isVNode(node)) {
    found.push(node);
    walk(node.props.children, found);
    // props that hold elements of their own (the `name` of a figure) are not children: only the ones this test reads are followed
  }
  return found;
};
const named = (nodes: VNode[], name: string): VNode[] => nodes.filter((n) => typeof n.type === "function" && (n.type as { name?: string }).name === name);

const row = (metric: string): ReportRow => ({ metric, status: "reported", n_seeds: 20, n_defined: 20, median: 0.5, lo: 0.25, hi: 0.75, denominator: "all analysis requests", den: { min: 1, median: 2, max: 3 }, reason: null });
const DETECTION_ROWS = ["label_error", "feed_in_gap"].flatMap((t) => ["realised", "recall", "precision", "false_alarm"].map((f) => row(`detection.by_type.${t}.${f}`)));
const block = (id: string, role: "preset" | "ablation" = "preset", ablated: string | null = null): Block => ({ id, role, ablated_flag: ablated, n_seeds: 20, not_modelled: [], not_evaluable: [], rows: [row("holding_time.median_s"), row("exact_reconstruction"), ...DETECTION_ROWS] });
const BLOCKS = [block("a_manual"), block("b_lims_lite"), block("c_context"), block("c_context_minus_system_issued_id", "ablation", "system_issued_id"), block("c_context_minus_audit_trail", "ablation", "audit_trail")];

const viewOf = (blocks: Block[]): Tree => expand(ComparisonView({ report: { architectures: blocks, paired_differences: [] } as unknown as ExperimentReport, ids: blocks.map((b) => b.id), ready: READY, chosen: null, onChoose: () => undefined }));

describe("Detection: recall always beside precision and the false-alarm rate (spec section 8, rule 3)", () => {
  const group = groupRows(DETECTION_ROWS).detection[0];
  const figures = walk(Detection({ group: group as NonNullable<typeof group>, blocks: BLOCKS, name: "a_manual" }));

  it("Given an error type with all its rows Then its figures are recall, precision, the false-alarm rate and the realised opportunities, in the same block", () => {
    expect(named(figures, "Figure").map((f) => (f.props.row as ReportRow).metric)).toEqual([
      "detection.by_type.label_error.recall",
      "detection.by_type.label_error.precision",
      "detection.by_type.label_error.false_alarm",
      "detection.by_type.label_error.realised",
    ]);
  });

  it("Given the block Then it names its error type", () => {
    expect(figures.find((n) => n.props["data-error-type"])?.props["data-error-type"]).toBe("label_error");
  });
});

describe("Report: what the result block of Results holds (lab_ui.md section 29)", () => {
  const FOOTER = { kind: "simulation_result", scenario: "default", seeds: [1000], engine_version: "9.9.9", architectures: ["c_context", "a_manual"], inputs: [], check: "identical" };
  const REPORT = { meets_min_seeds: true, min_seeds: 20, interval: "x", architectures: BLOCKS, paired_differences: [], ranks: [] } as unknown as ExperimentReport;
  const state = { ...initial, check: { ...initial.check, state: "identical" }, results: { id: 7, footer: FOOTER, report: REPORT } } as unknown as State;
  const nodes = walk(Report({ state, ready: READY }));

  it("Given a result Then the line on the range, the comparison, the printed inputs and utilisation stand in this order, and no block per architecture", () => {
    const children = (named(nodes, "ResultBlock")[0]?.props.children as unknown[]).flat().filter(isVNode).map((n) => (n.type as { name?: string }).name);
    expect(children).toEqual(["Interval", "Comparison", "FooterInputs", "Utilisation"]);
    expect(nodes.some((n) => n.props["data-architecture"] !== undefined)).toBe(false);
  });

  it("Given the run's own order Then the comparison takes it from the footer and is a new one for each result, so a pick does not outlive its run", () => {
    const comparison = named(nodes, "Comparison")[0] as VNode & { key?: unknown };
    expect(comparison.props.ids).toEqual(["c_context", "a_manual"]);
    expect(comparison.props.report).toBe(REPORT);
    expect(comparison.key).toBe(7);
  });
});

describe("the hold-time rule's share of the result (lab_ui.md section 23, item 2, and section 29, item 3; spec section 8)", () => {
  const HOLD = ["rejected", "exact_reconstruction_limit_lifted", "availability_limit_lifted"].map((f) => row(`hold_limit.${f}`));
  const CANNOT = HOLD.map((r): ReportRow => ({ ...r, status: "not_evaluable", median: null, lo: null, hi: null, denominator: null, den: null, reason: "sampled_at is not stored (two_clocks off)" }));
  const shown = (rows: Record<string, ReportRow[]>) => viewOf(Object.entries(rows).map(([id, list]) => ({ ...(BLOCKS.find((b) => b.id === id) as Block), rows: list })));
  const group = (tree: Tree): TreeNode | undefined => having(tree, "data-hold-limit")[0];

  it("Given the three rows Then a group of the detail shows them after the record and before detection, with its lead, the hold limit as an input (A046) and the rejection at review (A213)", () => {
    const tree = shown({ c_context: [row("exact_reconstruction"), ...HOLD, ...DETECTION_ROWS] });
    const inside = [group(tree) as TreeNode];
    expect(having(inside, "data-metric").filter((n) => n.tag === "tr").map((n) => n.props["data-metric"])).toEqual(HOLD.map((r) => r.metric));
    const lead = all(inside, (n) => n.props["data-i18n"] === "results.hold_limit.lead")[0] as TreeNode;
    expect(having([lead], "data-ref").map((n) => n.props["data-ref"]).sort()).toEqual(["A046", "A213"]);
    expect(all(inside, (n) => n.props["data-note"] === "hold-limit-cannot")).toEqual([]);
    const order = all(tree, (n) => n.props["data-hold-limit"] !== undefined || n.props["data-error-type"] !== undefined).map((n) => (n.props["data-hold-limit"] !== undefined ? "hold" : "detection"));
    expect(order.slice(0, 2)).toEqual(["hold", "detection"]);
  });

  it("Given a record whose three rows read not evaluable beside one whose rows have numbers Then the group says the rule cannot run on the first alone", () => {
    const inside = [group(shown({ a_manual: CANNOT, c_context: HOLD })) as TreeNode];
    expect(having(inside, "data-note-record").map((n) => n.props["data-note-record"])).toEqual(["a_manual"]);
  });

  it("Given a report with no such rows Then there is no group", () => {
    expect(group(shown({ a_manual: [row("exact_reconstruction")] }))).toBeUndefined();
  });
});

describe("the label-error sentence follows the flags, not the id (lab_ui.md section 10)", () => {
  const records = (tree: Tree): unknown[] => having(tree, "data-note-record").filter((n) => having([n], "data-note").some((m) => m.props["data-note"] === "label-error")).map((n) => n.props["data-note-record"]);

  it.each([
    ["a_manual", false, "no flag on: without the idempotency check no conflict arises"],
    ["b_lims_lite", false, "system_issued_id is on"],
    ["c_context", false, "system_issued_id is on"],
    ["c_context_minus_system_issued_id", true, "system_issued_id off and ingest_idempotency on"],
    ["c_context_minus_audit_trail", false, "system_issued_id is on"],
  ])("Given %s alone Then the sentence is shown: %s (%s)", (id, shown) => {
    expect(records(viewOf(BLOCKS.filter((b) => b.id === id)))).toEqual(shown ? [id] : []);
  });

  it("Given every record at once Then the sentence stands once, names its record and fills its placeholders with labels, so no identifier is a bare text", () => {
    const tree = viewOf(BLOCKS);
    expect(records(tree)).toEqual(["c_context_minus_system_issued_id"]);
    const sentence = all(tree, (n) => n.props["data-note"] === "label-error")[0] as TreeNode;
    expect(sentence.props["data-i18n"]).toBe("results.note.label_error");
    expect(having([sentence], "data-label").map(textOf)).toEqual(["system_issued_id", "VR-008b", "VR-009", "duplicate_replay"]);
  });

  it("Given the comparison Then it reads no rank, score or order of its own", () => {
    const keys = having(viewOf(BLOCKS), "data-i18n").map((n) => String(n.props["data-i18n"]));
    expect(keys.length).toBeGreaterThan(20);
    expect(keys.filter((k) => /rank|score|order|best|winner/i.test(k))).toEqual([]);
  });
});

describe("the texts of the lab never order the architectures (spec section 8, anti-gaming rules 3 and 6; 00 section 2, item 8)", () => {
  const ENGLISH = /\b(rank(s|ed|ing)?|best|better|worse|worst|win(s|ner|ning)?|outperform(s|ed)?|superior|inferior|leaderboard)\b/i;
  const KOREAN = /순위|우수|최고|최상|열등|우열|승자/;

  it("Given every English text Then none ranks, scores up or declares a winner", () => {
    for (const [key, value] of Object.entries(en)) expect(value, key).not.toMatch(ENGLISH);
  });

  it("Given every Korean text Then none ranks or declares a winner", () => {
    for (const [key, value] of Object.entries(ko)) expect(value, key).not.toMatch(KOREAN);
  });

  it("Given the texts about a score Then they say there is none (a negation), never that there is one", () => {
    const about = Object.entries(en).filter(([, v]) => /\bscore\b/i.test(v));
    expect(about.map(([k]) => k).sort()).toEqual(["notes.scope.score", "results.lead", "reveal.score.none", "reveal.score.note"]); // the reveal of the challenge says there is no running score
    for (const [key, value] of about) expect(value, key).toMatch(/\b(no|not)\b/i);
  });
});
