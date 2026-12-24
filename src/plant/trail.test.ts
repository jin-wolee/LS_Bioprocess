import { describe, expect, it } from "vitest";
import type { PlanCard, PlanSlot, ScenePlan } from "../protocol.ts";
import { handPlan, indexOf } from "./fixture.ts";
import { factsAt, followedIndex, holdLimit, overFrom, reactorAt, trailOf } from "./trail.ts";

// What the rail says of a followed sample (docs/design/plant_ui.md section 14.3), on the hand plan of fixture.ts with cards typed here. The instants are the plan's; every expected value is typed from it.
// U01 is fed at 3000 s, shifted in temperature at 3600 s, alarmed at 4000 s and harvested at 9000 s. U01-D00-3 is drawn at 3000 s, runs in AN-1 from 3700 to 3970 s (failed) and in AN-2 from 4240 to 4510 s (passed).

const slots = (context: PlanSlot, sampled: boolean): PlanSlot[] => [{ name: "unit", stored: true }, { name: "sampled_at", stored: sampled }, context, { name: "value", stored: true }];
const BY_DRAW: PlanSlot = { name: "context", stored: true, basis: "sampled_at" };
const BY_MEASUREMENT: PlanSlot = { name: "context", stored: true, basis: "measured_at" };
const card = (sample: number, shown_s: number, written: number[], context: PlanSlot): PlanCard =>
  ({ sample, shown_s, available_s: null, slots: slots(context, context.basis === "sampled_at"), findings: [], version_s: written });
const HALLS = ["a_manual", "b_lims_lite", "c_context"];
const planWith = (cards: Record<string, PlanCard[]>, edit: (p: ScenePlan) => ScenePlan = (p) => p): ScenePlan => {
  const base = handPlan();
  return edit({ ...base, layout: { ...base.layout, architectures: HALLS }, records: Object.entries(cards).map(([architecture, list]) => ({ architecture, flags_on: [], cards: list })) });
};
const i = (id: string): number => indexOf(handPlan(), id);

describe("the instants of a followed sample", () => {
  it("Given a sample whose first run passed Then the draw, the first run and the measurement are its own, and its way is whole two minutes after its last visit", () => {
    const t = trailOf(handPlan(), i("U01-D00-1"));
    expect([t.id, t.unit, t.drawn_s, t.first?.run_started_s, t.passed?.ended_s, t.whole_s]).toEqual(["U01-D00-1", 0, 2000, 2700, 2970, 3090]);
  });
  it("Given a sample whose first run failed Then its hold ends with the first run and its measurement is the one that passed", () => {
    const t = trailOf(handPlan(), i("U01-D00-3"));
    expect([t.first?.run_started_s, t.passed?.ended_s, t.whole_s]).toEqual([3700, 4510, 4630]);
  });
  it("Given an id Then it is the sample of the plan; given one the plan does not hold, a reactor's or nothing Then there is none", () => {
    const plan = handPlan();
    expect(followedIndex(plan, "U02-D00-3")).toBe(6);
    for (const id of ["U09-D00-1", "U01", "", null]) expect(followedIndex(plan, id)).toBeNull();
  });
});

describe("the events in between, on the sample's own vessel", () => {
  it("Given a feed at the very second of the draw, a temperature shift, an alarm Then only the shift counts: the feed is in both contexts and an alarm moves none", () => {
    expect(trailOf(handPlan(), i("U01-D00-3")).between).toEqual([{ t: 3600, kind: "temperature_shift" }]);
  });
  it("Given an event at the very second of the measurement Then it counts, and one a second later does not", () => {
    const fed = (t: number): ScenePlan => planWith({}, (p) => ({ ...p, marks: [{ t, unit: 0, kind: "feed", source: "rule", item: null }] }));
    expect(trailOf(fed(2970), i("U01-D00-1")).between).toEqual([{ t: 2970, kind: "feed" }]);
    expect(trailOf(fed(2971), i("U01-D00-1")).between).toEqual([]);
    expect(trailOf(fed(2001), i("U01-D00-1")).between).toEqual([{ t: 2001, kind: "feed" }]);
  });
  it("Given a feed of another vessel in the interval Then it does not count", () => {
    const plan = planWith({}, (p) => ({ ...p, marks: [{ t: 2500, unit: 1, kind: "feed", source: "rule", item: null }] }));
    expect(trailOf(plan, i("U01-D00-1")).between).toEqual([]);
  });
  it("Given the clock before the event Then the rail does not name it yet; given the clock at it Then it does", () => {
    const plan = handPlan();
    expect(factsAt(plan, i("U01-D00-3"), 3599).between).toEqual([]);
    expect(factsAt(plan, i("U01-D00-3"), 3600).between).toEqual([{ t: 3600, kind: "temperature_shift" }]);
  });
});

describe("the two clocks and the hold at an instant", () => {
  it("Given the clock before the draw Then it is not drawn yet, the rail knows when it will be, and nothing else has a value", () => {
    expect(factsAt(handPlan(), i("U01-D00-3"), 2999)).toMatchObject({ state: "planned", drawn_s: 3000, measured: { state: "not_yet" }, hold_s: null, lane_s: null, between: [] });
  });
  it("Given a draw that is skipped Then the rail says so and there is no measurement", () => {
    expect(factsAt(handPlan(), i("U02-D00-2"), 9000)).toMatchObject({ state: "skipped", drawn_s: 5000, hold_s: null });
  });
  it("Given the clock between the draw and the run Then the draw is known and the hold is not", () => {
    expect(factsAt(handPlan(), i("U01-D00-3"), 3500)).toMatchObject({ state: "drawn", drawn_s: 3000, measured: { state: "not_yet" }, hold_s: null });
  });
  it("Given the first run Then the hold is the time from the draw to its start; given the measurement that passed Then the second clock reads its end", () => {
    expect(factsAt(handPlan(), i("U01-D00-3"), 3700)).toMatchObject({ hold_s: 700, lane_s: 0, measured: { state: "not_yet" } });
    expect(factsAt(handPlan(), i("U01-D00-3"), 4510)).toMatchObject({ hold_s: 700, measured: { state: "at", t: 4510 } });
    expect(factsAt(handPlan(), i("U01-D00-2"), 3300)).toMatchObject({ hold_s: 1040, lane_s: 340 });
  });
  it("Given a sample none of whose runs passed Then after the last of them the second clock says there is none", () => {
    const plan = planWith({}, (p) => ({ ...p, samples: p.samples.map((s) => (s.id === "U01-D00-1" ? { ...s, visits: s.visits.map((v) => ({ ...v, qc: "qc_failed" })) } : s)) }));
    expect(factsAt(plan, i("U01-D00-1"), 2969).measured).toEqual({ state: "not_yet" });
    expect(factsAt(plan, i("U01-D00-1"), 2970).measured).toEqual({ state: "none" });
  });
});

describe("a hold over the limit (section 15.3)", () => {
  const trail = (id: string) => trailOf(handPlan(), i(id));
  it("Given the settings of the evaluation Then the limit is theirs in seconds; given none of that name Then there is none", () => {
    expect(holdLimit([{ name: "another_setting", value: 5, unit: "min", ref: "A046" }, { name: "hold_limit_min", value: 30, unit: "min", ref: "A046" }])).toBe(1800);
    expect(holdLimit([])).toBeNull();
  });
  it("Given a hold of 700 s Then it is over a limit of 699 s from 699 s after the draw on, and not over one of 700 s, nor with no limit", () => {
    expect(overFrom(trail("U01-D00-1"), 699)).toBe(2699);
    expect(overFrom(trail("U01-D00-1"), 700)).toBeNull();
    expect(overFrom(trail("U01-D00-1"), null)).toBeNull();
  });
  it("Given a sample that no analyzer ran, or a draw that was skipped Then it has no hold to be over", () => {
    const plan = planWith({}, (p) => ({ ...p, samples: p.samples.map((s) => ({ ...s, visits: [] })) }));
    expect(overFrom(trailOf(plan, i("U01-D00-1")), 1)).toBeNull();
    expect(overFrom(trail("U02-D00-2"), 1)).toBeNull();
  });
  it("Given the clock Then the rail says by how much from the start of the run on, and says nothing before it", () => {
    expect(factsAt(handPlan(), i("U01-D00-1"), 2699, 600).over_s).toBeNull();
    expect(factsAt(handPlan(), i("U01-D00-1"), 2700, 600).over_s).toBe(100);
    expect(factsAt(handPlan(), i("U01-D00-1"), 2700, 700).over_s).toBeNull();
    expect(factsAt(handPlan(), i("U01-D00-1"), 2700).over_s).toBeNull();
  });
});

describe("the reactor at the two instants (section 15.2)", () => {
  const values = [{ analyte: "glucose", unit: "g/L", at_draw: 4, at_run: 6.5 }];
  it("Given the clock Then nothing before the draw, the value of the draw from it on, and the one of the run with the difference from the start of the first run on", () => {
    const at = (t: number) => reactorAt(handPlan(), i("U01-D00-1"), values, t);
    expect(at(1999)).toEqual([]);
    expect(at(2000)).toEqual([{ analyte: "glucose", unit: "g/L", draw: 4, run: null, change: null }]);
    expect(at(2699)).toEqual([{ analyte: "glucose", unit: "g/L", draw: 4, run: null, change: null }]);
    expect(at(2700)).toEqual([{ analyte: "glucose", unit: "g/L", draw: 4, run: 6.5, change: 2.5 }]);
  });
});

describe("the sentence of each record", () => {
  const three = i("U01-D00-3");
  const plan = planWith({ a_manual: [card(three, 3700, [4600], BY_MEASUREMENT)], c_context: [card(three, 3700, [3970, 4510], BY_DRAW)] });
  const says = (p: ScenePlan, sample: number, t: number): [string, string][] => factsAt(p, sample, t).records.map((r) => [r.architecture, r.says]);

  it("Given a hall whose record has not arrived Then its row says so, in the order of the layout", () => {
    expect(says(plan, three, 9000)).toEqual([["a_manual", "after"], ["b_lims_lite", "pending"], ["c_context", "before"]]);
  });
  it("Given the clock before the record holds a row Then no row; then a row and no result; then the join, from the instant the record wrote the result that passed", () => {
    expect(says(plan, three, 3699).map(([, s]) => s)).toEqual(["no_row", "pending", "no_row"]);
    expect(says(plan, three, 4000).map(([, s]) => s)).toEqual(["no_result", "pending", "no_result"]); // the failed run is written in c_context at 3970 s and joins nothing
    expect(says(plan, three, 4510).map(([, s]) => s)).toEqual(["no_result", "pending", "before"]);
    expect(says(plan, three, 4600).map(([, s]) => s)).toEqual(["after", "pending", "before"]);
  });
  it("Given nothing in between Then the join by the draw time gets the state the sample came from, and so does the join by the measurement time", () => {
    const one = i("U02-D00-1"); // drawn at 2100 s, measured at 3240 s; U02 is fed at 3500 s
    const quiet = planWith({ a_manual: [card(one, 2970, [3240], BY_MEASUREMENT)], b_lims_lite: [], c_context: [card(one, 2970, [3240], BY_DRAW)] });
    expect(says(quiet, one, 9000)).toEqual([["a_manual", "same"], ["b_lims_lite", "no_row"], ["c_context", "own"]]);
  });
  it("Given a card with a result and no context slot Then the record offers nothing to join", () => {
    const none = planWith({ a_manual: [card(three, 3700, [4510], { name: "context", stored: false })], b_lims_lite: [], c_context: [] });
    expect(says(none, three, 9000)[0]).toEqual(["a_manual", "no_offer"]);
  });
});
