import { describe, expect, it } from "vitest";
import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import type { PoolGenealogyResult } from "../protocol.ts";
import { READY } from "./fixture.ts";
import { Report, Results } from "./Results.tsx";
import { initial } from "./state.ts";
import type { ReadyInfo, State } from "./state.ts";

// S4 batch 6b (lab_ui.md section 27, item 8): where the SC10 section and the SC15 card sit on the Results screen, and when the notice of a build that refuses them is shown. The SC10 section is part of the result block of
// the run that made it; the SC15 card comes under the report, only after a run of the scenario its cases run on.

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

const POOL: PoolGenealogyResult = { report: { schema_version: "1", experiment_id: "sc10", scenario_id: "sc10_pool_genealogy", engine_version: "9.9.9", seeds: [1], n_seeds: 1, min_seeds: 20, meets_min_seeds: false, interval: "x", inputs: [], notes: [], architectures: [] }, inputs: [] };
const READY_POOL: ReadyInfo = { ...READY, pool: { scenario: "sc10_pool_genealogy", cases: ["fifo_setup_30min"] } };
const stateOf = (scenario: string, pool?: PoolGenealogyResult): State => ({
  ...initial,
  check: { ...initial.check, state: "identical" },
  results: {
    id: 2,
    footer: { kind: "simulation_result", scenario, seeds: [1000], engine_version: "9.9.9", architectures: ["a_manual"], inputs: [], check: "identical" },
    report: { meets_min_seeds: true, min_seeds: 20, interval: "x", architectures: [] } as unknown as ExperimentReport,
    ...(pool && { pool_genealogy: pool }),
  },
});
const screen = (state: State, ready = READY_POOL) => walk(Results({ state, ready, query: "", onCancel: () => undefined, onCancelCard: () => undefined, onSharedHplc: () => undefined }));

describe("the SC10 section on Results", () => {
  it("Given a result that carries the SC10 report Then the section is inside the result block, after the utilisation", () => {
    const block = named(walk(Report({ state: stateOf("sc10_pool_genealogy", POOL), ready: READY_POOL })), "ResultBlock")[0];
    const children = (block?.props.children as VNode[]).filter(isVNode).map((n) => (typeof n.type === "function" ? (n.type as { name?: string }).name : n.type));
    expect(children.indexOf("PoolSection")).toBeGreaterThan(children.indexOf("Utilisation"));
  });

  it("Given a result with no SC10 report Then there is no section", () => {
    expect(named(walk(Report({ state: stateOf("default"), ready: READY_POOL })), "PoolSection")).toEqual([]);
  });
});

describe("the SC15 card on Results", () => {
  it("Given a run of the scenario the cases run on in a build that offers the tables Then the card is under the report", () => {
    expect(named(screen(stateOf("sc10_pool_genealogy", POOL)), "SharedHplcCard")).toHaveLength(1);
  });

  it("Given a run of another scenario Then there is no card, and given no result at all there is none either", () => {
    expect(named(screen(stateOf("default")), "SharedHplcCard")).toEqual([]);
    expect(named(screen(initial), "SharedHplcCard")).toEqual([]);
  });
});

describe("the notice of a build that does not offer the tables", () => {
  it("Given a ready with no pool offer Then Results carries the notice; given an offer it does not", () => {
    expect(named(screen(initial, READY), "PoolRefused")).toHaveLength(1);
    expect(named(screen(initial, READY_POOL), "PoolRefused")).toHaveLength(1); // the element is there; PoolRefused draws nothing for an offer (pool_vnodes.test.ts)
  });

  it("Given a ready with no pool offer and a result of SC10 Then there is no card", () => {
    expect(named(screen(stateOf("sc10_pool_genealogy", POOL), READY), "SharedHplcCard")).toEqual([]);
  });
});
