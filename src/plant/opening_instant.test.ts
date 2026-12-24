import { beforeAll, describe, expect, it } from "vitest";
import { runPlant } from "../../engine/src/experiments/assembly/lab/plant.ts";
import { labData } from "../../engine/tests/support/lab_data.ts";
import type { ScenePlan } from "../protocol.ts";
import { handPlan } from "./fixture.ts";
import { openingInstant } from "./opening.ts";
import { createPlayback } from "./playback.ts";
import { DEFAULT_PLANT } from "./spec.ts";
import { TOUR_SPEC } from "./tour.ts";

// Where the plant opens when nothing names an instant (docs/design/plant_ui.md section 14.11): the second at which a sample begins to wait in the intake lane for three minutes or longer, on the first weekday
// morning on which that happens while every reactor is in culture; and the opening of the first shift, as before, in a run that has no such morning. By hand on the plan of fixture.ts: day 0 is a Monday, U01 is in culture from 1000 to 9000 s and U02
// from 2000 to 12000 s, U02-D00-1 waits from 2800 to 2970 s (170 s, too short to be seen), U01-D00-2 from 2900 to 3240 s (340 s), and the first shift opens at 0 s.

const DAY = 86_400;
type Unit = ScenePlan["units"][number];
const withUnits = (edit: (u: Unit) => Unit): ScenePlan => ({ ...handPlan(), units: handPlan().units.map(edit) });
/** The hand plan with U01-D00-2 waiting `seconds`. */
const waiting = (seconds: number): ScenePlan => {
  const p = handPlan();
  return { ...p, samples: p.samples.map((s) => (s.id === "U01-D00-2" ? { ...s, visits: s.visits.map((v) => ({ ...v, started_s: 2900 + seconds })) } : s)) };
};
/** The hand plan `by` seconds later: its cultures and its samples (the roster stays). */
const later = (by: number): ScenePlan => {
  const p = handPlan();
  const on = (t: number | null): number | null => (t === null ? null : t + by);
  return {
    ...p, horizon_s: p.horizon_s + by, units: p.units.map((u) => ({ ...u, start_s: on(u.start_s), end_s: on(u.end_s) })),
    samples: p.samples.map((s) => ({ ...s, drawn_s: on(s.drawn_s), arrived_s: on(s.arrived_s), visits: s.visits.map((v) => ({ ...v, queued_s: v.queued_s + by, started_s: v.started_s + by, run_started_s: v.run_started_s + by, ended_s: v.ended_s + by })) })),
  };
};

describe("the instant the plant opens at", () => {
  it("Given a Monday morning with both reactors in culture Then the second at which the first sample begins a wait of three minutes or longer: a shorter one before it does not count", () => {
    expect(openingInstant(handPlan())).toBe(2900);
  });
  it("Given a wait of 180 s Then it counts; given one of 179 s Then it does not, and with no other the plant opens at the first shift", () => {
    expect(openingInstant(waiting(180))).toBe(2900);
    expect(openingInstant(waiting(179))).toBe(0);
  });
  it("Given a reactor inoculated at that second Then it is in culture; a second later Then it is not; given one that is never inoculated Then it does not count", () => {
    expect(openingInstant(withUnits((u) => (u.id === "U02" ? { ...u, start_s: 2900 } : u)))).toBe(2900);
    expect(openingInstant(withUnits((u) => (u.id === "U02" ? { ...u, start_s: 2901 } : u)))).toBe(0);
    expect(openingInstant(withUnits((u) => (u.id === "U02" ? { ...u, start_s: null, end_s: null } : u)))).toBe(2900);
  });
  it("Given a reactor harvested before any sample waits Then no morning qualifies and it is the opening of the first shift", () => {
    expect(openingInstant(withUnits((u) => (u.id === "U01" ? { ...u, end_s: 2700 } : u)))).toBe(0);
  });
  it("Given the same run on a Friday Then that morning; on a Saturday, or in the afternoon Then the opening of the first shift", () => {
    expect(openingInstant(later(4 * DAY))).toBe(4 * DAY + 2900);
    expect(openingInstant(later(5 * DAY))).toBe(0);
    expect(openingInstant(later(12 * 3600))).toBe(0);
  });
  it("Given a run in which no sample waits Then the opening of the first shift", () => {
    const p = handPlan();
    expect(openingInstant({ ...p, samples: p.samples.map((s) => ({ ...s, visits: s.visits.map((v) => ({ ...v, started_s: v.queued_s })) })) })).toBe(0);
  });
});

describe("the clock of the page at that instant", () => {
  it("Given an instant to open at Then the clock is there, and a run that was played to its end begins again at its first shift", () => {
    const clock = createPlayback(handPlan(), false, 2900);
    expect(clock.get().t).toBe(2900);
    clock.seek(40_000);
    clock.toggle();
    expect(clock.get()).toMatchObject({ t: 0, playing: true });
  });
});

describe("the runs the reader meets", () => {
  let plans: ScenePlan[];
  beforeAll(async () => {
    plans = await Promise.all([DEFAULT_PLANT, TOUR_SPEC].map(async (spec) => {
      const out = await runPlant(labData(), spec);
      if (!out.ok) throw new Error(out.message);
      return out.answer.plan as ScenePlan;
    }));
  }, 120_000);
  it("Given the default run and the feed-in-gap run Then a weekday morning with all 24 reactors in culture: day 4 at 09:16:18, where U23-D04-1 waits for 226 s, and day 3 at 10:00:18, where U04-D03-2 waits for 193 s", () => {
    expect(plans.map(openingInstant)).toEqual([4 * DAY + 9 * 3600 + 16 * 60 + 18, 3 * DAY + 10 * 3600 + 18]);
    const waits = plans.map((p) => p.samples.filter((s) => s.arrived_s === openingInstant(p)).map((s) => [s.id, (s.visits[0]?.started_s ?? 0) - openingInstant(p)]));
    expect(waits).toEqual([[["U23-D04-1", 226]], [["U04-D03-2", 193]]]);
  });
});
