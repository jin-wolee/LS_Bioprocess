import { describe, expect, it, vi } from "vitest";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import type { PlanCard, ReactorValue, RefValue, ScenePlan } from "../protocol.ts";
import { all, expand, having, textOf } from "../ui/vnode_tree.ts";
import type { Tree } from "../ui/vnode_tree.ts";
import { handPlan, indexOf } from "./fixture.ts";
import type { Playback } from "./playback.ts";
import type { Drill } from "./drill.ts";
import { TrailFactsList, TrailSection, TrailTable, TrailTimeline } from "./TrailSection.tsx";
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
const LIMIT = (minutes: number): RefValue[] => [{ name: "hold_limit_min", value: minutes, unit: "min", ref: "A046" }];
const facts = (t: number, lang: "en" | "ko" = "en", { evaluation = [], values = null }: { evaluation?: RefValue[]; values?: ReactorValue[] | null } = {}): Tree => {
  page.t = t;
  page.lang = lang;
  return expand(TrailFactsList({ plan, sample, t, evaluation, reactor: values }));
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
    const tree = expand(TrailTable({ plan, sample, playback: {} as Playback, evaluation: [], reactor: null, onLeave: () => undefined }));
    expect(all(tree, (n) => n.tag === "table").length).toBe(1);
    expect([field(tree, "sampled_at"), field(tree, "measured_at"), field(tree, "hold")]).toEqual(["day 0 00:50", "day 0 01:15", "11.7 min"]);
    expect(having(tree, "data-trail-record").map((n) => n.props["data-trail-record"])).toEqual(["a_manual", "b_lims_lite", "c_context"]);
    expect(having(tree, "data-trail-go").map((n) => n.props["data-trail-go"])).toEqual(["draw", "measurement"]);
    expect(having(tree, "data-trail-leave").length).toBe(1);
  });
});

describe("a hold over the limit (section 15.3)", () => {
  // the hold is 700 s, 11.7 min
  it("Given a limit of ten minutes Then the row of the hold says by how much it is over, and names the limit with its ledger entry", () => {
    const tree = facts(9000, "en", { evaluation: LIMIT(10) });
    expect(field(tree, "hold")).toMatch(/^11\.7 min, over the 10 min.*A046.* limit by 1\.7 min$/);
    expect(having(tree, "data-ref").map((n) => n.props["data-ref"])).toEqual(["A046"]);
    // its source is below main-reread, so the page says provisional, as the design file does (invariant 3)
    expect(having(tree, "data-status").map((n) => n.props["data-status"])).toEqual(["provisional"]);
    expect(field(tree, "hold")).toContain(en["grade.provisional"]);
    expect(having(tree, "data-over").length).toBe(1);
    expect(field(facts(9000, "ko", { evaluation: LIMIT(10) }), "hold")).toMatch(/11\.7분.*한도.*10 min.*A046.*1\.7분/);
  });
  it("Given a limit the hold does not pass, or the clock before the run Then the row is the one without a limit", () => {
    expect(field(facts(9000, "en", { evaluation: LIMIT(30) }), "hold")).toBe("11.7 min");
    expect(field(facts(3650, "en", { evaluation: LIMIT(10) }), "hold")).toBe(en["plant.panel.not_yet"]);
  });
  it("Given a hold two seconds over Then the row does not say that it is over by nothing", () => {
    expect(field(facts(9000, "en", { evaluation: LIMIT(698 / 60) }), "hold")).toMatch(/limit by 0\.03 min$/);
  });
  it("Given the timeline Then the hatch after the limit is a piece of its own with a stroke at the limit, from the second it passes on, and none of a sample within it", () => {
    const line = (t: number, minutes: number): Tree => expand(TrailTimeline({ plan, sample, t, evaluation: LIMIT(minutes) }));
    const over = (tree: Tree): number[] => having(tree, "data-trail-over").map((n) => Number(n.props.width));
    expect(over(line(9000, 30))).toEqual([]);
    expect(over(line(3599, 10))).toEqual([]);
    // 288 px with 8 px at each end for 1510 s: from 600 to 700 s after the draw are 100 / 1510 of 272 px
    expect(over(line(9000, 10))[0]).toBeCloseTo((100 / 1510) * 272, 6);
    expect(having(line(9000, 10), "data-trail-limit").length).toBe(1);
  });
});

describe("the way to what the reactor held, while the switch is off (section 15.2)", () => {
  const section = (t: number, truthOn: boolean, lang: "en" | "ko" = "en", of = sample): Tree => {
    page.t = t;
    page.lang = lang;
    return expand(TrailSection({ plan, sample: of, playback: {} as Playback, evaluation: [], reactor: null, truthOn, drill: { lineage: null } as unknown as Drill, byReader: false, covered: false, onLeave: () => undefined }));
  };
  const hint = (tree: Tree): string[] => having(tree, "data-reactor-hint").map(textOf);

  it("Given the switch off Then one line where the block would stand says which switch shows how much the reactor changed, by the name the rail gives it, and no value", () => {
    expect(hint(section(9000, false))).toEqual([`“${en["plant.rail.truth"]}” shows how much the reactor changed between the draw and the run, once it is switched on.`]);
    expect(hint(section(9000, false, "ko"))[0]).toContain(ko["plant.rail.truth"]);
    expect(hint(section(9000, false)).join()).not.toMatch(/\d/);
    expect(having(section(9000, false), "data-overlay")).toEqual([]);
  });
  it("Given the switch on, or a sample no analyzer ran Then there is no such line", () => {
    expect(hint(section(9000, true))).toEqual([]);
    expect(hint(section(9000, false, "en", indexOf(handPlan(), "U02-D00-2")))).toEqual([]);
  });
});

describe("what the reactor held (section 15.2)", () => {
  const values: ReactorValue[] = [{ analyte: "glucose", unit: "g/L", at_draw: 4.1234, at_run: 6.3 }, { analyte: "vcd", unit: "10*6/mL", at_draw: 12.51, at_run: 12.5 }, { analyte: "ph", unit: "[pH]", at_draw: 7, at_run: 7 }];
  const cells = (tree: Tree, analyte: string): string[] => all(tree, (n) => n.props["data-reactor-row"] === analyte).flatMap((row) => all([row], (n) => n.tag === "td").map(textOf));
  it("Given the switch off, or no answer yet Then there is no row, no label of the overlay and nothing that says one is missing", () => {
    expect(having(facts(9000), "data-reactor")).toEqual([]);
    expect(having(facts(9000), "data-overlay")).toEqual([]);
  });
  it("Given the answer Then a block under the events and before the records, marked as the simulation's own view, has a row for each analyte: the two values with their unit, and the difference with its sign", () => {
    const tree = facts(9000, "en", { values });
    const block = having(tree, "data-reactor")[0];
    expect(block?.props["data-overlay"]).toBeDefined();
    expect(textOf(block as Exclude<typeof block, undefined>)).toContain(en["plant.truth.label"]);
    expect(cells(tree, "glucose")).toEqual(["4.12 g/L", "6.3 g/L", "+2.18"]);
    expect(cells(tree, "vcd")).toEqual(["12.5 ×10⁶/mL", "12.5 ×10⁶/mL", "−0.01"]);
    expect(cells(tree, "ph")).toEqual(["7", "7", "0"]);
    // the value at the run is a stored step of the model, and the block says so
    expect(textOf(block as Exclude<typeof block, undefined>)).toMatch(/last step the model stored before the run started, less than a minute/);
    expect(textOf(having(facts(9000, "ko", { values }), "data-reactor")[0] as Exclude<Tree[number], string>)).toMatch(/저장한 마지막 단계/);
    expect(textOf(having(facts(3500, "en", { values }), "data-reactor")[0] as Exclude<Tree[number], string>)).not.toMatch(/last step/);
    const order = all(tree, (n) => n.props["data-trail-field"] === "between" || n.props["data-reactor"] !== undefined || n.props["data-trail-record"] === "a_manual").map((n) => (n.props["data-reactor"] !== undefined ? "reactor" : n.props["data-trail-field"] ?? "record"));
    expect(order).toEqual(["between", "reactor", "record"]);
    expect(having(tree, "data-trail-record").map(textOf).join(" ")).not.toContain("g/L");
  });
  it("Given the clock between the draw and the run Then the value at the draw is there and the other two are not yet; before the draw there is no block", () => {
    expect(cells(facts(3500, "en", { values }), "glucose")).toEqual(["4.12 g/L", en["plant.panel.not_yet"], ""]);
    expect(having(facts(100, "en", { values }), "data-reactor")).toEqual([]);
  });
  it("Given a sample no analyzer ran (no value) Then there is no block; given the text version Then it has the same rows", () => {
    expect(having(facts(9000, "en", { values: [] }), "data-reactor")).toEqual([]);
    page.t = 9000;
    page.lang = "ko";
    const table = expand(TrailTable({ plan, sample, playback: {} as Playback, evaluation: [], reactor: values, onLeave: () => undefined }));
    expect(cells(table, "glucose")).toEqual(["4.12 g/L", "6.3 g/L", "+2.18"]);
    expect(textOf(having(table, "data-reactor")[0] as Exclude<Tree[number], string>)).toContain(ko["plant.truth.label"]);
  });
  it("Given every figure of the block and of the limit Then it is a label or an input with its entry (invariant 3)", () => {
    const loose = (tree: Tree, marked: boolean): string[] => tree.flatMap((n) => (typeof n === "string" ? (!marked && /\d/.test(n) ? [n] : []) : loose(n.kids, marked || n.props["data-label"] !== undefined || n.props["data-ref"] !== undefined)));
    for (const lang of ["en", "ko"] as const) expect(loose(facts(9000, lang, { values, evaluation: LIMIT(10) }), false)).toEqual([]);
  });
});
