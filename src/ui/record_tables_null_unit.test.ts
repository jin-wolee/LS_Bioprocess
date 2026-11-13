import { describe, expect, it } from "vitest";
import type { RecordView } from "../protocol.ts";
import { SampleTables } from "./RecordTables.tsx";

// S4 batch 6 (lab_ui.md section 27, item 3): a sample with no unit in the record tables. A pool sample has none (data_model 17.1); the table shows the null as the dash every null cell has, and the
// row is a row among the others. A function component that uses no hook can be called and its output walked.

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

const record: RecordView = {
  architecture: "c_context",
  flags_on: [],
  samples: [
    { sample_id: "U01-D01-1", unit_id: "U01", batch_id: "B-U01", sampled_at: 3600, planned_at: 3600, state: null },
    { sample_id: "P1-S1", unit_id: null, batch_id: null, sampled_at: 1327500, planned_at: null, state: null },
  ],
  results: [],
  findings: [],
  audit_events: [],
  ubiquitous: [],
};

describe("SampleTables with a pool sample", () => {
  const tables = walk(SampleTables({ record, actions: { disabled: false, onOpen: () => undefined, onGuess: () => undefined } }));
  const samples = tables.find((n) => n.props.name === "samples") as VNode;

  it("Given a row with a null unit Then the unit cell shows the dash of a null cell, and the routine row shows its unit", () => {
    const columns = samples.props.columns as { head: string; cell: (r: RecordView["samples"][number]) => unknown }[];
    const unit = columns.find((c) => c.head === "unit_id") as { cell: (r: RecordView["samples"][number]) => unknown };
    expect((samples.props.rows as RecordView["samples"]).map((r) => unit.cell(r))).toEqual(["U01", "–"]);
  });
});
