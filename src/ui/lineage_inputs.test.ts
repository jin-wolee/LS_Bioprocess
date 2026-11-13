import { describe, expect, it, vi } from "vitest";
import type { LineageView } from "../protocol.ts";
import { READY } from "./fixture.ts";
import { Lineage } from "./Lineage.tsx";
import { PoolInputs } from "./LineageView.tsx";
import { defaultLineageForm } from "./lineage_form.ts";
import { initial } from "./state.ts";
import type { State } from "./state.ts";

// S4 batch 6 (lab_ui.md section 27, item 2, last bullet): the result block of the Lineage screen prints the inputs the figures of a pool sample rest on, each through <Ref> with its ledger id and its
// provisional chip (invariant 3). The end-to-end check `lineage_pool` found that the block of a pool view printed none: the inputs came with the message and stopped in the state. The language is fixed by
// replacing the context hook, and the tree is walked as elements (no DOM).
vi.mock("preact/hooks", async (importOriginal) => ({ ...(await importOriginal<typeof import("preact/hooks")>()), useContext: () => "en" }));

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

const view = { sample: { sample_id: "P1-S1", unit_id: null, picked_by: "pool_rule" }, truth: { unit_id: null, sampled_at: 1327500, context: null, origin: ["B-U01", "B-U02"] }, columns: [] } as LineageView;
const INPUTS = [{ name: "pool_titer_g_per_l", value: 20, unit: "g/L", ref: "A230" }, { name: "pool_sec_hmw_pct", value: 1.3, unit: "%", ref: "A231" }];
const stateWith = (inputs: typeof INPUTS | undefined): State => ({
  ...initial, ready: READY,
  lineage: { running: null, asked: { scenario: "sc10_pool_genealogy", seed: 1, architectures: ["c_context"] }, answer: { view, sample_ids: ["P1-S1"], ...(inputs && { inputs }), key: "k" }, problem: null },
});
const screen = (state: State) => walk(Lineage({ ready: READY, state, waiting: false, form: defaultLineageForm(READY), setForm: () => undefined, onShow: () => undefined }));

describe("the result block of the Lineage screen", () => {
  it("Given the answer for a pool sample with inputs Then the block prints them, in a list with their ids", () => {
    const printed = named(screen(stateWith(INPUTS)), "PoolInputs");
    expect(printed).toHaveLength(1);
    expect(printed[0]?.props.inputs).toEqual(INPUTS);
  });

  it("Given the printed inputs Then each is an input with its ledger id (a Ref), the name and the value and unit as they are", () => {
    const list = walk(PoolInputs({ inputs: INPUTS }));
    const refs = list.filter((n) => typeof n.type === "function" && (n.type as { name?: string }).name === "Ref");
    expect(refs.map((r) => r.props.ids)).toEqual([["A230"], ["A231"]]);
    expect(list.filter((n) => n.type === "li")).toHaveLength(2);
  });

  it("Given the answer for a routine sample (no inputs) Then the block prints no list of inputs, as before", () => {
    expect(named(screen(stateWith(undefined)), "PoolInputs")).toHaveLength(0);
  });
});
