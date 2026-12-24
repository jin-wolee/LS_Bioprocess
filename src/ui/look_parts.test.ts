import { describe, expect, it, vi } from "vitest";
import type { SampleRecord } from "../protocol.ts";
import { showCurrent } from "./App.tsx";
import { RecordSvg } from "./RecordSvg.tsx";

// Two parts of the one look (docs/design/lab_ui.md sections 31.2 and 31.6) that hold a rule of their own: which clock a colour of the drawing of a record stands for, and the row of screens of the header, which
// scrolls to the screen on view. The expected values are typed here by hand.
vi.mock("preact/hooks", async (importOriginal) => ({ ...(await importOriginal<typeof import("preact/hooks")>()), useContext: () => "en" }));

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}
const isVNode = (x: unknown): x is VNode => typeof x === "object" && x !== null && "type" in x && "props" in x;
const walk = (node: unknown): VNode[] => (Array.isArray(node) ? node.flatMap(walk) : isVNode(node) ? [node, ...walk(node.props.children)] : []);
const classOf = (n: VNode): string => String(n.props.class ?? "");

/** A record with a draw time, a measurement time and a process context joined by `basis`. */
const record = (basis: "sampled_at" | "measured_at" | null): SampleRecord => ({
  architecture: "c_context",
  flags_on: [],
  labelling: "issued_at_draw",
  nodes: [
    { id: "sample:S1", table: "sample", key: "S1", fields: [{ name: "sample_id", value: "S1" }, { name: "sampled_at", value: 100 }] },
    { id: "ctx:S1", table: "process_context", key: "view", fields: [{ name: "join_basis", value: basis }, { name: "join_time", value: 200 }, { name: "feed_epoch", value: 3 }] },
    { id: "result:R1", table: "result", key: "R1", fields: [{ name: "measured_at", value: 300 }, { name: "value", value: 7 }] },
  ],
  edges: [
    { from: "sample:S1", to: "ctx:S1", relation: "process_context", ...(basis && { basis }) },
    { from: "sample:S1", to: "result:R1", relation: "measured_in" },
  ],
});
/** The pen of each value of the drawing, by the name of its field, and of the two edges, with the arrow each ends in. */
const pensOf = (basis: Parameters<typeof record>[0]) => {
  const nodes = walk(RecordSvg({ column: record(basis), sample: "S1" }));
  const pen = (n: VNode): string => /lg-(draw|measure)/.exec(classOf(n))?.[1] ?? "none";
  const values = nodes.filter((n) => n.props["data-field"] !== undefined).map((g) => [g.props["data-field"], walk(g.props.children).filter((n) => /lg-value/.test(classOf(n))).map(pen).join()]);
  const edges = nodes.filter((n) => n.props["data-relation"] !== undefined).map((n) => [n.props["data-relation"], pen(n), n.props["marker-end"]]);
  return { values: Object.fromEntries(values) as Record<string, string>, edges, arrows: nodes.filter((n) => n.type === "marker").map((n) => n.props.id) };
};

describe("the two pens in the drawing of a record", () => {
  it("Given a context joined by the draw time Then the draw time, the join and its line are in the first pen, the measurement time in the second and nothing else in either", () => {
    const { values, edges, arrows } = pensOf("sampled_at");
    expect(values).toEqual({ sample_id: "none", sampled_at: "draw", join_basis: "draw", join_time: "draw", feed_epoch: "none", measured_at: "measure", value: "none" });
    expect(edges).toEqual([["process_context", "draw", "url(#lg-arrow-draw)"], ["measured_in", "none", "url(#lg-arrow)"]]);
    expect(arrows).toEqual(["lg-arrow", "lg-arrow-draw", "lg-arrow-measure"]);
  });

  it("Given a context joined by the measurement time Then the join and its line are in the second pen, and the draw time stays in the first", () => {
    const { values, edges } = pensOf("measured_at");
    expect([values.sampled_at, values.join_basis, values.join_time]).toEqual(["draw", "measure", "measure"]);
    expect(edges[0]).toEqual(["process_context", "measure", "url(#lg-arrow-measure)"]);
  });

  it("Given a context whose basis is not stored Then its join has no pen", () => {
    const { values, edges } = pensOf(null);
    expect(values.join_time).toBe("none");
    expect(edges[0]).toEqual(["process_context", "none", "url(#lg-arrow)"]);
  });
});

/** A row of screens `width` wide at the left edge of the window, scrolled by `scrollLeft`, with the link of the screen on view from `at` to `at + 60` of its content. */
const nav = (width: number, scrollLeft: number, at: number | null) => {
  const row = { scrollLeft, getBoundingClientRect: () => ({ left: 0, right: width }), querySelector: () => (at === null ? null : { getBoundingClientRect: () => ({ left: at - row.scrollLeft, right: at + 60 - row.scrollLeft }) }) };
  return row;
};
const scrolled = (row: ReturnType<typeof nav>): number => {
  showCurrent(row as unknown as HTMLElement);
  return row.scrollLeft;
};

describe("the row of screens of the header", () => {
  it("Given a link past the right edge Then the row scrolls until its end shows, and no further", () => expect(scrolled(nav(280, 0, 400))).toBe(180));
  it("Given a link past the left edge Then the row scrolls back until its start shows", () => expect(scrolled(nav(280, 180, 60))).toBe(60));
  it("Given a link that shows, or none Then the row stays where the reader left it", () => {
    expect(scrolled(nav(280, 40, 100))).toBe(40);
    expect(scrolled(nav(280, 40, null))).toBe(40);
    expect(() => showCurrent(null)).not.toThrow();
  });
});
