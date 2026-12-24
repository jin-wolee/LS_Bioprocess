import type { PlanCard, PlanVisit, ScenePlan } from "../protocol.ts";
import { LOOK } from "./scene_look.ts";
import { pickedOfKey } from "./view.ts";

// What the plant says of a followed sample (docs/design/plant_ui.md sections 14.2 and 14.3): the instants of its way, the events of its own vessel between its draw and its measurement, and what each record had
// done with it at an instant. Pure functions of the scene plan and of the clock, beside `sceneAt`. Which clock a record joined by is the slot of its card (the bit that colours the card on the shelf, card_look.ts);
// the page adds no judgement, and trail_truth.test.ts holds what it says to the Worker's own verdicts.

/** The events that move the process context a record joins (`contextAsOf` counts the feeds and reads the phase from the other two): the reason why the two joins can differ. */
const MOVES = ["feed", "temperature_shift", "harvest"] as const;
export type TrailEventKind = (typeof MOVES)[number];
export interface TrailEvent {
  t: number;
  kind: TrailEventKind;
}
const moves = (kind: string): kind is TrailEventKind => (MOVES as readonly string[]).includes(kind);

export interface Trail {
  sample: number;
  id: string;
  /** The index into the plan's `units`. */
  unit: number;
  /** The draw was skipped at the volume cap: there is no sample. */
  skipped: boolean;
  drawn_s: number | null;
  arrived_s: number | null;
  /** The first run (attempt one, its earliest visit): the hold time ends where it starts (data_model.md section 5). */
  first: PlanVisit | null;
  /** The earliest visit whose quality control passed: its result is the one a record offers (`representativeRow`; a failed or an over-range run is rejected). */
  passed: PlanVisit | null;
  /** The events of its vessel later than the draw and not later than the measurement, in the whole run: at the second of the draw both contexts have an event, at the second of the measurement the second has. */
  between: TrailEvent[];
  /** The instant its way is whole: the tube has left the floor. */
  whole_s: number | null;
}

/** The sample an id names, or null: no id, an id the run does not hold, or something that has no tube on the floor (a confirming sample). */
export const followedIndex = (plan: ScenePlan, id: string | null): number | null => {
  const found = id === null ? null : pickedOfKey(plan, `sample:${id}`);
  return found?.kind === "sample" ? found.index : null;
};

const earliest = (visits: readonly PlanVisit[], of: (v: PlanVisit) => number): PlanVisit | null => [...visits].sort((a, b) => of(a) - of(b))[0] ?? null;

export const trailOf = (plan: ScenePlan, sample: number): Trail => {
  const s = plan.samples[sample] as ScenePlan["samples"][number];
  const attempt = Math.min(...s.visits.map((v) => v.attempt));
  const first = earliest(s.visits.filter((v) => v.attempt === attempt), (v) => v.started_s);
  const passed = earliest(s.visits.filter((v) => v.qc === "qc_passed"), (v) => v.ended_s);
  const last = s.visits.length === 0 ? null : Math.max(...s.visits.map((v) => v.ended_s));
  const from = s.drawn_s;
  const to = passed?.ended_s ?? last ?? plan.horizon_s;
  const between = s.skipped || from === null ? [] : plan.marks.flatMap((m): TrailEvent[] => (m.unit === s.unit && moves(m.kind) && m.t > from && m.t <= to ? [{ t: m.t, kind: m.kind }] : [])).sort((a, b) => a.t - b.t);
  return { sample, id: s.id, unit: s.unit, skipped: s.skipped, drawn_s: from, arrived_s: s.arrived_s, first, passed, between, whole_s: last === null ? s.arrived_s : last + LOOK.leave_s };
};

/** Where the clock of a link that follows a sample and names no instant opens: when its way is whole, held to the run. Null when there is no such sample or it has no way. */
export const wholeAt = (plan: ScenePlan, id: string | null): number | null => {
  const sample = followedIndex(plan, id);
  const whole = sample === null ? null : trailOf(plan, sample).whole_s;
  return whole === null ? null : Math.min(whole, plan.horizon_s);
};

/**
 * What a record has done with the sample. `before` and `own`: joined by the draw time (with an event in between, and without one); `after` and `same`: joined by the measurement time (likewise); `no_offer`: it
 * offers no result, so nothing is joined; `no_result`: a row and no result yet; `no_row`: nothing of the sample; `pending`: the record itself has not arrived from the Worker.
 */
export const SAYS = ["before", "own", "after", "same", "no_offer", "no_result", "no_row", "pending"] as const;
export type Says = (typeof SAYS)[number];

const saysOf = (card: PlanCard | undefined, trail: Trail, t: number): Says => {
  if (card === undefined || card.shown_s > t) return "no_row";
  // the instant the record wrote the result that is read: the first stamp not earlier than the measurement (an earlier one is of a run that was rejected)
  const measured = trail.passed?.ended_s ?? null;
  const written = card.version_s.find((v) => measured !== null && v >= measured) ?? card.version_s[card.version_s.length - 1];
  if (written === undefined || written > t) return "no_result";
  const context = card.slots.find((s) => s.name === "context");
  if (!context?.stored) return "no_offer";
  const moved = trail.between.length > 0;
  return context.basis === "sampled_at" ? (moved ? "before" : "own") : moved ? "after" : "same";
};

export interface TrailFacts {
  /** `planned`: the clock is before the draw. `none`: the plan holds no draw of it. */
  state: "planned" | "drawn" | "skipped" | "none";
  /** When it was or will be drawn. */
  drawn_s: number | null;
  /** The end of the measurement: at `t`, not yet, or none (its runs are over and none of them passed). */
  measured: { state: "at"; t: number } | { state: "not_yet" } | { state: "none" };
  /** Seconds from the draw to the start of the first run, and how much of that it stood in the lane; null until they have passed. */
  hold_s: number | null;
  lane_s: number | null;
  /** The events in between that have happened. */
  between: TrailEvent[];
  /** The measurement is over, so there will be no other. */
  over: boolean;
  /** One for each hall of the layout, in its order. */
  records: { architecture: string; says: Says }[];
}

/** The facts of the section "This sample" at the instant `t`. */
export const factsAt = (plan: ScenePlan, sample: number, t: number): TrailFacts => {
  const trail = trailOf(plan, sample);
  const { drawn_s, arrived_s, first, passed } = trail;
  const state = trail.skipped ? "skipped" : drawn_s === null ? "none" : drawn_s > t ? "planned" : "drawn";
  const drawn = state === "drawn" && drawn_s !== null;
  const visits = (plan.samples[sample] as ScenePlan["samples"][number]).visits;
  const finished = visits.length > 0 && visits.every((v) => v.ended_s <= t);
  const measured = passed !== null && passed.ended_s <= t ? { state: "at" as const, t: passed.ended_s } : passed === null && finished ? { state: "none" as const } : { state: "not_yet" as const };
  return {
    state, drawn_s, measured,
    hold_s: drawn && first !== null && first.run_started_s <= t ? first.run_started_s - drawn_s : null,
    lane_s: drawn && first !== null && arrived_s !== null && first.started_s <= t ? first.started_s - arrived_s : null,
    between: trail.between.filter((e) => e.t <= t),
    over: measured.state !== "not_yet",
    records: plan.layout.architectures.map((architecture) => {
      const record = plan.records.find((r) => r.architecture === architecture);
      return { architecture, says: record === undefined ? "pending" : saysOf(record.cards.find((c) => c.sample === sample), trail, t) };
    }),
  };
};
