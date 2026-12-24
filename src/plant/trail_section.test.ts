import { describe, expect, it, vi } from "vitest";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import type { PlanCard, ScenePlan } from "../protocol.ts";
import { all, expand, having, textOf } from "../ui/vnode_tree.ts";
import type { Tree } from "../ui/vnode_tree.ts";
import { handPlan, indexOf } from "./fixture.ts";
import type { Playback } from "./playback.ts";
import { TrailFactsList, TrailTable } from "./TrailSection.tsx";
import { SAYS } from "./trail.ts";

// The section "This sample" of the rail and the table of the text version (docs/design/plant_ui.md sections 14.3 and 14.5), read as the elements they draw (no DOM). The sample is U01-D00-3 of the hand plan: drawn at
// 3000 s (day 0 00:50), first run at 3700 s, a temperature shift at 3600 s (01:00), the measurement that passed at 4510 s (01:15).

const page = vi.hoisted(() => ({ lang: "en" as "en" | "ko", t: 0 }));
vi.mock("preact/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("preact/hooks")>()),
  useContext: () => page.lang, useMemo: (make: () => unknown) => make(), useRef: (first: unknown) => ({ current: first }), useEffect: () => undefined,
}));
vi.mock("./usePlayback.ts", () => ({ useSlowClock: () => ({ t: page.t, speed: 120, playing: false }), usePlayback: (_: unknown, select: (c: { t: number }) => unknown) => select({ t: page.t }) }));

const sample = indexOf(handPlan(), "U01-D00-3");
const card = (basis: "sampled_at" | "measured_at"): PlanCard => ({
  sample, shown_s: 3700, available_s: null, findings: [], version_s: [4510],
  slots: [{ name: "unit", stored: true }, { name: "sampled_at", stored: basis === "sampled_at" }, { name: "context", stored: true, basis }, { name: "value", stored: true }],
});
const plan: ScenePlan = {
  ...handPlan(), layout: { ...handPlan().layout, architectures: ["a_manual", "b_lims_lite", "c_context"] },
  records: [{ architecture: "a_manual", flags_on: [], cards: [card("measured_at")] }, { architecture: "b_lims_lite", flags_on: [], cards: [] }, { architecture: "c_context", flags_on: [], cards: [card("sampled_at")] }],
};
const facts = (t: number, lang: "en" | "ko" = "en"): Tree => {
  page.t = t;
  page.lang = lang;
  return expand(TrailFactsList({ plan, sample, t }));
};
const field = (tree: Tree, name: string): string => having(tree, "data-trail-field").filter((n) => n.props["data-trail-field"] === name).map(textOf).join("|");
const record = (tree: Tree, hall: string): string => having(tree, "data-trail-record").filter((n) => n.props["data-trail-record"] === hall).map(textOf).join("|");

describe("the rows of the section", () => {
  it("Given the clock after the measurement Then the two clocks, the hold in minutes, the time in the lane and the event in between are read off the plan", () => {
    const tree = facts(9000);
    expect([field(tree, "sampled_at"), field(tree, "measured_at"), field(tree, "hold"), field(tree, "between")]).toEqual(["day 0 00:50", "day 0 01:15", "11.7 min", "temperature shift, day 0 01:00"]);
    expect(field(tree, "lane")).toBe(en["plant.trail.lane.none"]);
  });
  it("Given the clock before the draw Then the rail says in words when it will be drawn, and no clock has a value", () => {
    const tree = facts(100);
    expect(field(tree, "sampled_at")).toBe("Not drawn yet. It will be drawn at day 0 00:50.");
    expect(field(tree, "measured_at")).toBe(en["plant.panel.not_yet"]);
  });
  it("Given each record Then one sentence says the time it joined by and the state it got; a record with no row says so and holds no zero", () => {
    const tree = facts(9000);
    expect(record(tree, "a_manual")).toBe("Joined by measured_at, the measurement time: the state after the temperature shift, which the sample never saw.");
    expect(record(tree, "c_context")).toBe("Joined by sampled_at, the draw time: the state before the temperature shift, the one the sample came from.");
    expect(record(tree, "b_lims_lite")).toBe(en["plant.trail.says.no_row"]);
    expect(record(tree, "b_lims_lite")).not.toMatch(/\d/);
  });
  it("Given a rail in Korean Then the same rows with the same readings", () => {
    const tree = facts(9000, "ko");
    expect(field(tree, "measured_at")).toBe("0일째 01:15");
    expect(record(tree, "a_manual")).toContain("measured_at");
    expect(record(tree, "a_manual")).toContain("온도");
  });
  it("Given every figure of the rows Then it is a label (invariant 3)", () => {
    const loose = (tree: Tree, marked: boolean): string[] => tree.flatMap((n) => (typeof n === "string" ? (!marked && /\d/.test(n) ? [n] : []) : loose(n.kids, marked || n.props["data-label"] !== undefined)));
    expect(loose(facts(9000), false)).toEqual([]);
    expect(loose(facts(100), false)).toEqual([]);
  });
  it("Given every state of a record Then it has its sentence in both languages", () => {
    for (const says of SAYS.filter((s) => s !== "pending")) for (const dictionary of [en, ko]) expect(dictionary[`plant.trail.says.${says}`].length, says).toBeGreaterThan(10);
  });
});

describe("the table of the text version", () => {
  it("Given a followed sample Then the table has the rows of the section, the two buttons of the clock and the one that leaves", () => {
    page.t = 9000;
    page.lang = "en";
    const tree = expand(TrailTable({ plan, sample, playback: {} as Playback, onLeave: () => undefined }));
    expect(all(tree, (n) => n.tag === "table").length).toBe(1);
    expect([field(tree, "sampled_at"), field(tree, "measured_at"), field(tree, "hold")]).toEqual(["day 0 00:50", "day 0 01:15", "11.7 min"]);
    expect(having(tree, "data-trail-record").map((n) => n.props["data-trail-record"])).toEqual(["a_manual", "b_lims_lite", "c_context"]);
    expect(having(tree, "data-trail-go").map((n) => n.props["data-trail-go"])).toEqual(["draw", "measurement"]);
    expect(having(tree, "data-trail-leave").length).toBe(1);
  });
});
