import { describe, expect, it } from "vitest";
import { DenominatorText, Figure } from "./Figure.tsx";
import type { ReportRow } from "./results_view.ts";
import { Label, T } from "./T.tsx";

// Audit F-17: the denominator under a figure is translated by the metric of its row (`denominator.<metric>`), never by its English sentence; a metric without an entry keeps the report's own words,
// in a lang="en" element, as before. Elements are walked without a DOM (Figure uses no hook).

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
const row = (metric: string, denominator: string): ReportRow => ({ metric, status: "reported", n_seeds: 20, n_defined: 20, median: 0.5, lo: 0.25, hi: 0.75, denominator, den: null, reason: null });
/** The elements of a figure; the denominator is a component of its own, so its output is walked too. */
const nodesOf = (r: ReportRow): VNode[] => {
  const nodes = walk(Figure({ name: "name", row: r, max: 1, label: "label" }));
  return nodes.flatMap((n) => (n.type === DenominatorText ? [n, ...walk(DenominatorText(n.props as { path: string; words: string }))] : [n]));
};

describe("Figure: the denominator", () => {
  it("Given a figure Then its denominator is asked for by the metric of its row, with the report's words as the fallback", () => {
    const asked = nodesOf(row("holding_time.sla_exceedance", "the engine's own words")).find((n) => n.type === DenominatorText);
    expect(asked?.props).toEqual({ path: "holding_time.sla_exceedance", words: "the engine's own words" });
  });

  it("Given a metric the dictionary has words for Then the denominator is its dictionary text, and the engine's words are not shown", () => {
    const nodes = nodesOf(row("holding_time.sla_exceedance", "the engine's own words"));
    expect(nodes.filter((n) => n.type === T && n.props.k === "denominator.holding_time.sla_exceedance")).toHaveLength(1);
    expect(nodes.some((n) => n.type === Label && n.props.engine === true)).toBe(false);
  });

  it("Given a metric the dictionary has no words for Then the denominator is the report's own words in an English element", () => {
    const nodes = nodesOf(row("utilisation.per_24h.with_setup", "the engine's own words"));
    const engine = nodes.filter((n) => n.type === Label && n.props.engine === true);
    expect(engine.map((n) => n.props.children)).toEqual(["the engine's own words"]);
    expect(nodes.some((n) => typeof n.props.k === "string" && n.props.k.startsWith("denominator."))).toBe(false);
  });

  it("Given a row with no denominator Then none is asked for", () => {
    expect(nodesOf({ ...row("holding_time.started", ""), denominator: null }).some((n) => n.type === DenominatorText)).toBe(false);
  });
});
