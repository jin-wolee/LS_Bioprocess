import { describe, expect, it } from "vitest";
import type { PoolGenealogyReport, SharedHplcReport } from "../protocol_pool.ts";
import { POOL_PUBLIC } from "../pool_offer.ts";
import type { RefValue } from "../protocol.ts";
import { READY } from "./fixture.ts";
import { PoolRefused, PoolSection } from "./PoolReport.tsx";
import { CaseBlock, PairBlock, PairRow, SharedHplcAnswer, SharedHplcCard } from "./SharedHplc.tsx";
import { initialSharedHplc } from "./shared_hplc_state.ts";
import type { ReportRow } from "./results_view.ts";

// S4 batch 6b (lab_ui.md section 27, item 8): the SC10 and SC15 tables of Results as elements (no DOM). A figure prints its denominator (spec section 8: no share without one); a count has none; the inputs are
// printed with their ids; nothing orders the architectures or the cases. Function components that use no hook can be called and their output walked; a child component stays an element with its props.

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}
const isVNode = (x: unknown): x is VNode => typeof x === "object" && x !== null && "type" in x && "props" in x;
const walk = (node: unknown, found: VNode[] = []): VNode[] => {
  if (Array.isArray(node)) node.forEach((n) => walk(n, found));
  else if (isVNode(node)) {
    found.push(node);
    walk(node.props.children, found);
  }
  return found;
};
const named = (nodes: VNode[], name: string): VNode[] => nodes.filter((n) => typeof n.type === "function" && (n.type as { name?: string }).name === name);
const metrics = (nodes: VNode[]): string[] => named(nodes, "Figure").map((f) => (f.props.row as ReportRow).metric);

const share = (metric: string, median: number) => ({ metric, n_seeds: 20, n_defined: 20, median, lo: median, hi: median });
const SC10_ROWS = [share("exact", 1), share("shares.no_origin", 0), share("shares.extra_origin", 0), share("shares.partial", 0), share("shares.result_missing", 0), share("after_horizon", 0)];
const DEN = ["exact", "shares.no_origin", "shares.extra_origin", "shares.partial", "shares.result_missing"].map((metric) => ({ metric, denominator: "all pool samples drawn", min: 3, median: 3, max: 3 }));
const architecture = (id: string, role: "preset" | "ablation", flag: string | null) => ({
  id, role, ablated_flag: flag, denominators: DEN as [(typeof DEN)[number], ...(typeof DEN)[number][]],
  table: { scenario_id: "sc10_pool_genealogy", architecture: id, seeds: [1], n_seeds: 20, min_seeds: 20, meets_min_seeds: true, interval: "x", rows: SC10_ROWS },
});
const SC10: PoolGenealogyReport = {
  schema_version: "1", experiment_id: "sc10", scenario_id: "sc10_pool_genealogy", engine_version: "9.9.9", seeds: [1], n_seeds: 20, min_seeds: 20, meets_min_seeds: true, interval: "x", inputs: [], notes: [],
  architectures: [architecture("c_context", "preset", null), architecture("c_context_minus_audit_trail", "ablation", "audit_trail")],
};
const INPUTS: RefValue[] = [{ name: "pool_titer_g_per_l", value: 20, unit: "g/L", ref: "A230" }, { name: "pool_sec_hmw_pct", value: 1.3, unit: "%", ref: "A231" }];

describe("the SC10 section of Results", () => {
  const nodes = walk(PoolSection({ pool: { report: SC10, inputs: INPUTS } }));

  it("Given a report of two records Then there is one block per record, in the order of the report, each naming its record", () => {
    expect(nodes.filter((n) => n.props["data-pool-architecture"] !== undefined).map((n) => n.props["data-pool-architecture"])).toEqual(["c_context", "c_context_minus_audit_trail"]);
  });

  it("Given a record Then its figures are the exact share, the four exclusive shares and the count after the horizon, in that order", () => {
    const first = walk(nodes.find((n) => n.props["data-pool-architecture"] === "c_context"));
    expect(metrics(first)).toEqual(["exact", "shares.no_origin", "shares.extra_origin", "shares.partial", "shares.result_missing", "after_horizon"]);
  });

  it("Given every share Then its figure carries the wording of its denominator and its count (spec section 8: no share without one), and the count after the horizon carries none", () => {
    for (const f of named(nodes, "Figure")) {
      const row = f.props.row as ReportRow;
      if (row.metric === "after_horizon") expect([row.denominator, row.den]).toEqual([null, null]);
      else expect([row.metric, row.denominator, row.den]).toEqual([row.metric, "all pool samples drawn", { min: 3, median: 3, max: 3 }]);
    }
  });

  it("Given the inputs of the pool block Then they are printed through the list of inputs, with the section's own heading and lead", () => {
    const list = named(nodes, "PoolInputs")[0];
    expect(list?.props.inputs).toEqual(INPUTS);
    expect([list?.props.heading, list?.props.lead]).toEqual(["pool.inputs.heading", "pool.inputs.lead"]);
  });

  it("Given a local build Then the section says it is not for publication; the notice is the dictionary's", () => {
    expect(POOL_PUBLIC).toBe(false);
    expect(nodes.some((n) => n.props["data-note"] === "not-for-publication" && n.props.k === "pool.local.notice")).toBe(true);
  });

  it("Given the section Then no key of it ranks or scores", () => {
    expect(JSON.stringify(nodes.map((n) => Object.keys(n.props)))).not.toMatch(/rank|score|winner|best/);
  });
});

const HPLC_METRICS = ["hold_time.protein_a_titer.started", "hold_time.protein_a_titer.median_s", "hold_time.protein_a_titer.p90_s", "hold_time.sec_purity.started", "hold_time.sec_purity.median_s", "hold_time.sec_purity.p90_s", "changeovers", "setup_share", "utilisation.instruments", "utilisation.per_staffed_window.with_setup", "utilisation.per_staffed_window.without_setup", "utilisation.per_24h.with_setup", "utilisation.per_24h.without_setup"];
const hplcCase = (case_id: string, policy: string, setup: number): SharedHplcReport["cases"][number] => ({
  case_id, scenario_id: "sc10_pool_genealogy",
  inputs: [{ name: "queue_policy", value: policy, unit: null, ref: "A035" }, { name: "profile.hplc_titer_sec.setup_s", value: setup, unit: "s", ref: "A030" }],
  rows: HPLC_METRICS.map((m) => share(m, 0.5)),
  denominators: [{ metric: "hold_time.sec_purity.started", denominator: "first-attempt visits of sec_purity on the HPLC that the truth run asks for", min: 3, median: 3, max: 3 }, { metric: "changeovers", denominator: "staffed days of the horizon", min: 19, median: 19, max: 19 }],
});
const PAIR: SharedHplcReport["pairs"][number] = {
  fifo_case_id: "fifo_setup_30min", grouping_case_id: "method_grouping_setup_30min",
  inputs: [{ name: "profile.hplc_titer_sec.setup_s", value: 1800, unit: "s", ref: "A030" }],
  schedules_differ: { count: 3, of: 20 },
  rows: [
    { metric: "hold_time.protein_a_titer.p90_s", n_seeds: 20, n_defined: 18, median: -12, lo: -90, hi: 40 },
    { metric: "hold_time.sec_purity.p90_s", n_seeds: 20, n_defined: 20, median: 0, lo: -600, hi: 300 },
    { metric: "changeovers", n_seeds: 20, n_defined: 20, median: -0.25, lo: -0.5, hi: 0 },
  ],
};
const SC15: SharedHplcReport = {
  schema_version: "1", experiment_id: "lab", engine_version: "9.9.9", seeds: [31, 32], n_seeds: 2, min_seeds: 20, meets_min_seeds: false, interval: "x", notes: [], pairs: [PAIR],
  cases: [hplcCase("fifo_setup_30min", "fifo", 1800), hplcCase("method_grouping_setup_30min", "method_grouping", 1800)],
};
const SHARED: RefValue[] = [{ name: "service_s", value: 60, unit: "s", ref: "A028" }, { name: "sec_service_s", value: 180, unit: "s", ref: "A229" }];
const READY_POOL = { ...READY, pool: { scenario: "sc10_pool_genealogy", cases: ["fifo_setup_30min", "method_grouping_setup_30min"] } };

describe("the SC15 card of Results", () => {
  const answered = walk(SharedHplcAnswer({ answer: { report: SC15, inputs: SHARED }, ready: READY_POOL, check: "identical", interval: null }));
  // a child component stays an element with its props: the cases are read through the function that draws one
  const cases = named(answered, "CaseBlock");
  const body = (id: string): VNode[] => walk(CaseBlock(cases.find((c) => (c.props.block as { case: { case_id: string } }).case.case_id === id)?.props as Parameters<typeof CaseBlock>[0]));

  it("Given an answer Then its result block names the scenario, the seeds, the engine and no architecture, as the footer of any result does", () => {
    const footer = named(answered, "ResultBlock")[0]?.props.footer as Record<string, unknown>;
    expect([footer.kind, footer.scenario, footer.seeds, footer.engine_version, footer.architectures]).toEqual(["simulation_result", "sc10_pool_genealogy", [31, 32], "9.9.9", []]);
  });

  it("Given the cases Then there is one block per case, in the order of the report, each beginning with its inputs: the queue policy as a label and the changeover time as an input with its id", () => {
    expect(cases.map((c) => (c.props.block as { case: { case_id: string } }).case.case_id)).toEqual(["fifo_setup_30min", "method_grouping_setup_30min"]);
    const mine = body("method_grouping_setup_30min");
    expect(mine.find((n) => n.props["data-shared-hplc-case"] !== undefined)?.props["data-shared-hplc-case"]).toBe("method_grouping_setup_30min");
    expect(named(mine, "Ref").map((r) => r.props.ids)).toEqual([["A035"], ["A030"]]);
    expect(mine.some((n) => n.props.k === "hplc.input.policy")).toBe(true);
  });

  it("Given a case Then the queue policy is printed as a label inside the chip of its ledger id A035 (FK-3), and the chip of A030 holds the changeover time with its unit", () => {
    const refs = named(body("method_grouping_setup_30min"), "Ref");
    expect(refs.map((r) => walk(r.props.children).filter((n) => n.props["data-label"] !== undefined || (typeof n.type === "function" && (n.type as { name?: string }).name === "Label")).map((n) => n.props.children))).toEqual([["method_grouping"], []]);
    expect(refs[1]?.props.children).toEqual([1800, " ", "s"]);
  });

  it("Given a case Then its figures are the hold time by method (started share, median, 90th percentile), the changeovers, the setup share and the four utilisations, and not the instrument count", () => {
    expect(metrics(body("fifo_setup_30min"))).toEqual(HPLC_METRICS.filter((m) => m !== "utilisation.instruments"));
  });

  it("Given a short run Then the minimum-seeds notice is shown with the minimum as an input; the inputs shared by every case are listed with their ids", () => {
    expect(answered.some((n) => n.props["data-note"] === "min-seeds")).toBe(true);
    expect(named(answered, "PoolInputs")[0]?.props.inputs).toEqual(SHARED);
  });

  it("Given the figures Then every ratio keeps its denominator and the hold time and the setup carry none of their own beyond the report's", () => {
    const rows = body("fifo_setup_30min").filter((n) => typeof n.type === "function" && (n.type as { name?: string }).name === "Figure").map((f) => f.props.row as ReportRow);
    expect(rows.find((r) => r.metric === "changeovers")?.den).toEqual({ min: 19, median: 19, max: 19 });
    expect(rows.find((r) => r.metric === "hold_time.sec_purity.started")?.denominator).toMatch(/sec_purity/);
  });
});

describe("the pairs of the SC15 card (review findings AE-9 and FK-8)", () => {
  const answered = walk(SharedHplcAnswer({ answer: { report: SC15, inputs: SHARED }, ready: READY_POOL, check: "identical", interval: null }));
  const pairs = named(answered, "PairBlock");
  const body = walk(PairBlock(pairs[0]?.props as Parameters<typeof PairBlock>[0]));
  const text = (nodes: VNode[], k: string): VNode | undefined => nodes.find((n) => n.props.k === k);
  const labels = (node: VNode | undefined): unknown[] => Object.values((node?.props.parts ?? {}) as Record<string, VNode>).map((p) => p.props.children);

  it("Given the report with one pair Then the answer has one pair block, after the cases, with the section heading and the note that the figures hold for this timetable only", () => {
    expect(pairs.map((p) => (p.props.pair as { fifo_case_id: string }).fifo_case_id)).toEqual(["fifo_setup_30min"]);
    expect(answered.some((n) => n.props.k === "hplc.pairs.heading")).toBe(true);
    expect(answered.some((n) => n.props.k === "hplc.pairs.timetable")).toBe(true);
    const order = answered.map((n) => (typeof n.type === "function" ? (n.type as { name?: string }).name : n.props.k));
    expect(order.lastIndexOf("CaseBlock")).toBeLessThan(order.indexOf("PairBlock"));
  });

  it("Given the pair Then it names both cases, prints the shared input with its id, and states that the schedules differ in 3 of the 20 seeds run, as labelled counts", () => {
    expect(labels(text(body, "hplc.pair.heading"))).toEqual(["fifo_setup_30min", "method_grouping_setup_30min"]);
    expect(named(body, "Ref").map((r) => r.props.ids)).toEqual([["A030"]]);
    expect(labels(text(body, "hplc.pair.differ"))).toEqual([3, 20]);
  });

  it("Given the pair Then its rows are the three differences in the order of the report, each with the median, the spread and the seeds that define it, and no range bar (a difference can be negative)", () => {
    const rows = named(body, "PairRow");
    expect(rows.map((r) => (r.props.row as { metric: string }).metric)).toEqual(["hold_time.protein_a_titer.p90_s", "hold_time.sec_purity.p90_s", "changeovers"]);
    const first = walk(PairRow(rows[0]?.props as Parameters<typeof PairRow>[0]));
    expect(first.find((n) => n.props["data-metric"] !== undefined)?.props["data-metric"]).toBe("hold_time.protein_a_titer.p90_s");
    expect(first.filter((n) => typeof n.type === "function" && (n.type as { name?: string }).name === "Label").map((n) => n.props.children)).toEqual(["-12", "-90", "40"]);
    const seeds = first.find((n) => n.props.k === "results.fig.seeds.of")?.props.parts as Record<string, VNode>;
    expect([seeds.defined?.props.children, seeds.total?.props.children]).toEqual([18, 20]);
    expect([...named(body, "RangeBar"), ...named(body, "Figure"), ...named(first, "RangeBar")]).toEqual([]);
  });

  it("Given a report with no pair Then there is no pairs section", () => {
    const none = walk(SharedHplcAnswer({ answer: { report: { ...SC15, pairs: [] }, inputs: SHARED }, ready: READY_POOL, check: "identical", interval: null }));
    expect(none.some((n) => n.props.k === "hplc.pairs.heading")).toBe(false);
    expect(named(none, "PairBlock")).toEqual([]);
  });
});

describe("the SC15 card before and while it runs", () => {
  const card = (sharedHplc: typeof initialSharedHplc, ready = READY_POOL) => walk(SharedHplcCard({ ready, sharedHplc, check: "identical", interval: null, onRun: () => undefined }));

  it("Given no request yet Then the card has the button and says there is no result yet", () => {
    const nodes = card(initialSharedHplc);
    expect(nodes.some((n) => n.props.id === "shared-hplc-run")).toBe(true);
    expect(nodes.some((n) => n.props.k === "hplc.empty")).toBe(true);
  });

  it("Given a request in flight Then the button is off and the card says it is running", () => {
    const nodes = card({ ...initialSharedHplc, running: 4, asked: { seeds: [1] } });
    expect(nodes.find((n) => n.props.id === "shared-hplc-run")?.props.disabled).toBe(true);
    expect(nodes.some((n) => n.props.k === "hplc.running")).toBe(true);
  });

  it("Given a problem Then the card shows it as any problem is shown", () => {
    const nodes = card({ ...initialSharedHplc, problem: { id: 4, code: "invalid_spec", message: "no" } });
    expect(named(nodes, "ErrorBlock")).toHaveLength(1);
  });
});

describe("the notice of a build that does not offer the tables", () => {
  it("Given a ready with no pool offer Then the notice is shown; given one with an offer Then nothing is", () => {
    expect(walk(PoolRefused({ ready: READY })).some((n) => n.props["data-note"] === "pool-refused" && n.props.k === "pool.refused.text")).toBe(true);
    expect(PoolRefused({ ready: READY_POOL })).toBeNull();
  });
});
