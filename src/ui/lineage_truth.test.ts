import { describe, expect, it } from "vitest";
import { ClockReading } from "../plant/ActionRefs.tsx";
import { LineageTruth } from "./LineageView.tsx";
import { Label } from "./T.tsx";

// The truth column of the lineage view, on the Lineage screen, in the challenge's reveal and in the record panel of the plant (P8a): the instant the sample was drawn is a clock reading, as the panels of the
// plant print every instant, and not the seconds of the run. A function component that uses no hook can be called and its output walked.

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

const view = { sample: { sample_id: "U12-D08-1", unit_id: "U12", picked_by: "reader" as const }, truth: { unit_id: "U12", sampled_at: 721579, context: { feed_epoch: 3, batch_phase: "after_shift" } } };

describe("the truth column", () => {
  const drawn = walk(LineageTruth({ view })).find((n) => n.props["data-truth"] === "sampled_at");

  it("Given the instant drawn (721,579 s of the run, day 8 at 08:26) Then it is printed as a clock reading and not as the seconds", () => {
    const readings = walk(drawn?.props.children).filter((n) => n.type === ClockReading);
    expect(readings.map((n) => n.props.t)).toEqual([721579]);
    expect(walk(drawn?.props.children).some((n) => n.props.children === 721579)).toBe(false);
  });

  it("Given the clock reading Then 721,579 s is day 8 at 08:26", () => {
    const parts = (ClockReading({ t: 721579 }) as unknown as VNode).props.parts as Record<string, VNode>;
    expect([parts.day?.props.children, parts.time?.props.children]).toEqual([8, "08:26"]);
  });
});

// S4 batch 6 (lab_ui.md section 27, item 2): the truth column of a pool sample has no unit and no process context, and names the batches whose material is in it.
describe("the truth column of a pool sample", () => {
  const pool = { sample: { sample_id: "P1-S1", unit_id: null, picked_by: "pool_rule" as const }, truth: { unit_id: null, sampled_at: 1327500, context: null, origin: ["B-U01", "B-U02"] } };
  const nodes = walk(LineageTruth({ view: pool }));
  const row = (name: string) => nodes.find((n) => n.props["data-truth"] === name);

  it("Given P1-S1 Then the unit is said to be none (a pool sample has no unit), not shown as a unit and not as a missing field", () => {
    expect(row("unit")).toBeDefined();
    expect(walk(row("unit")?.props.children).map((n) => n.props.k)).toContain("lineage.truth.unit.none");
  });

  it("Given P1-S1 Then there is no process-context row and one row for the origin batches, each a label", () => {
    expect(row("process_context")).toBeUndefined();
    const labels = walk(row("origin")?.props.children).filter((n) => n.props["data-label"] === true || n.type === Label);
    expect(labels.map((n) => n.props.children)).toEqual(["B-U01", "B-U02"]);
  });

  it("Given a routine sample Then there is no origin row and the process context is there, as before", () => {
    const routine = walk(LineageTruth({ view }));
    expect(routine.find((n) => n.props["data-truth"] === "origin")).toBeUndefined();
    expect(routine.find((n) => n.props["data-truth"] === "process_context")).toBeDefined();
  });
});
