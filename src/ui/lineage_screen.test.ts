import { describe, expect, it, vi } from "vitest";
import type { LineageView } from "../protocol.ts";
import { READY } from "./fixture.ts";
import { Lineage } from "./Lineage.tsx";
import { defaultLineageForm } from "./lineage_form.ts";
import { initial } from "./state.ts";
import type { ReadyInfo, State } from "./state.ts";
import { all, expand, having, textOf } from "./vnode_tree.ts";
import type { Tree } from "./vnode_tree.ts";

// Two bugs of the sweep of 2026-12-24 on the Lineage screen (docs/design/lab_ui.md section 32.2). B8: "the first pool sample of the run" was offered in a build none of whose scenarios has a pool, and was refused
// whatever the reader chose. B13: the summary over the result named the records of the request (c_context) while the columns had the records of the answer (c_context_minus_two_clocks, after a flag was switched off).

vi.mock("preact/hooks", async (importOriginal) => ({ ...(await importOriginal<typeof import("preact/hooks")>()), useContext: () => "en" }));

const screen = (ready: ReadyInfo, state: State = initial): Tree => expand(Lineage({ ready, state, waiting: false, form: defaultLineageForm(ready), setForm: () => undefined, onShow: () => undefined }));
const pool = (tree: Tree) => all(tree, (n) => n.props.id === "lineage-pick-pool")[0];

describe("the pick of a pool sample", () => {
  it("Given a build that offers no scenario with a pool Then the choice is off and says why", () => {
    const tree = screen({ ...READY, pool: null });
    expect(pool(tree)?.props.disabled).toBe(true);
    expect(having(tree, "data-reason").map(textOf)).toEqual(["No scenario of this build has a pool, so there is no pool sample to follow."]);
  });

  it("Given a build that offers one Then the choice is on, with its note as before", () => {
    const tree = screen({ ...READY, pool: { scenario: "sc10_pool_genealogy", cases: [] } } as unknown as ReadyInfo);
    expect(pool(tree)?.props.disabled).toBe(false);
    expect(having(tree, "data-reason")).toEqual([]);
  });
});

describe("the summary over the result", () => {
  it("Given an answer whose columns are a record with a flag switched off Then the summary names the records of the columns", () => {
    const column = (architecture: string) => ({ architecture, flags_on: [], labelling: "handwritten", nodes: [], edges: [], answers: [], realised_errors: [] });
    const view = {
      sample: { sample_id: "U03-D10-2", unit_id: "U03", picked_by: "reader" }, truth: { unit_id: "U03", sampled_at: 900_000, context: null }, columns: [column("a_manual"), column("c_context_minus_two_clocks")],
    } as unknown as LineageView;
    const state: State = { ...initial, ready: READY, lineage: { running: null, asked: { scenario: "default", seed: 1, architectures: ["a_manual", "c_context"] }, answer: { view, sample_ids: [], key: "k" }, problem: null } };
    const facts = all(screen(READY, state), (n) => n.tag === "dl")[0];
    const at = facts?.kids.findIndex((n) => typeof n !== "string" && textOf(n) === "Architectures") ?? -1;
    expect(textOf(facts?.kids[at + 1] ?? "")).toBe("a_manual, c_context_minus_two_clocks");
  });
});
