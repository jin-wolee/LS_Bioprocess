import type { PlanVisit, ScenePlan } from "../protocol.ts";
import { BENCH_TOP, PLINTH } from "./dims.ts";
import { METRES } from "./layout.ts";
import type { Layout, Point } from "./layout.ts";
import { entryRank, indexOf } from "./scene_index.ts";
import type { VisitRef } from "./scene_index.ts";
import { sceneAt } from "./scene_at.ts";
import { LANE_TOP, LOOK, laneLength, lerpPoint, portOf, slotPoint, trayZ } from "./scene_look.ts";
import { overFrom, trailOf } from "./trail.ts";
import { lengthOf } from "./walk.ts";

// The path of a followed sample (docs/design/plant_ui.md section 14.2): `pathAt(plan, sample, t)` is what the scene draws of it at the instant `t`, a pure function of the plan and of `t` like `sceneAt`, from whose
// walk graph, slots and ports it takes its way, so the line ends where the tube is. Every stretch of the way has the two instants the log gives it; the pen is the first until the first run starts and the second
// from there on; and a wait, which has a place and no length, is an outline about the slots the tube stood in. No three.js: Vitest runs it.

export interface Spot extends Point {
  y: number;
}
export interface Stretch {
  /** `pen1`: before the first run starts; `pen2`: from there on; `warn`: before it and past the hold-time limit (section 15.3). */
  pen: "pen1" | "pen2" | "warn";
  kind: "way" | "wait";
  points: Spot[];
}

const ABOVE = 0.03; // metres: the line lies this far over what it crosses
const TRAY_DEPTH = 0.25; // metres: half the depth of the tray of a lane (gl/shapes.ts)
const ROUND = 0.34; // metres: how far the outline of a wait stands from the slots
const VESSEL_LABEL = 3; // metres: how high the labels at the vessel and over an analyzer reach
const ANALYZER_LABEL = 3;
const HALL_LABEL = 0.8; // metres over the wall of a hall
const BENCH_END = 0.1; // metres: the line stops this short of the end of the bench
const EPS = 1e-9;

/** What the line crosses, by its height: the plinths, the trays with the strip up to the bench behind them, and the bench. */
const steps = (l: Layout): { x0: number; x1: number; z0: number; z1: number; h: number }[] => [
  ...l.bays.map((b) => ({ x0: b.footprint.x, x1: b.footprint.x + b.footprint.w, z0: b.footprint.z, z1: b.footprint.z + b.footprint.d, h: PLINTH })),
  ...l.lanes.map((lane) => ({ x0: lane.x - laneLength(lane) / 2, x1: lane.x + laneLength(lane) / 2, z0: l.bench.z + l.bench.d, z1: trayZ(l) + TRAY_DEPTH, h: LANE_TOP })),
  { x0: l.bench.x, x1: l.bench.x + l.bench.w, z0: l.bench.z, z1: l.bench.z + l.bench.d, h: BENCH_TOP },
];

/** A way on the floor laid over what it crosses: level pieces, and an upright one where the height changes. */
const laid = (l: Layout, way: readonly Point[]): Spot[] => {
  const over = steps(l);
  const heightAt = (p: Point): number => ABOVE + Math.max(0, ...over.filter((s) => p.x > s.x0 && p.x < s.x1 && p.z > s.z0 && p.z < s.z1).map((s) => s.h));
  const out: Spot[] = [];
  const put = (p: Spot): void => {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > EPS || Math.abs(last.y - p.y) > EPS || Math.abs(last.z - p.z) > EPS) out.push(p);
  };
  for (let k = 1; k < way.length; k++) {
    const a = way[k - 1] as Point;
    const b = way[k] as Point;
    // the shares of this piece at which it crosses an edge
    const cuts = over.flatMap((s) => [[s.x0, a.x, b.x], [s.x1, a.x, b.x], [s.z0, a.z, b.z], [s.z1, a.z, b.z]] as const).flatMap(([edge, from, to]) => (Math.abs(to - from) < EPS ? [] : [(edge - from) / (to - from)]));
    const at = [0, ...cuts.filter((f) => f > EPS && f < 1 - EPS).sort((x, y) => x - y), 1];
    for (let i = 1; i < at.length; i++) {
      const [f, g] = [at[i - 1] as number, at[i] as number];
      if (g - f < EPS) continue;
      const y = heightAt(lerpPoint(a, b, (f + g) / 2));
      for (const p of [lerpPoint(a, b, f), lerpPoint(a, b, g)]) {
        const last = out[out.length - 1];
        if (last && Math.abs(last.y - y) > EPS) put({ x: last.x, z: last.z, y });
        put({ ...p, y });
      }
    }
  }
  return out;
};

/** The part of a way between two distances along it. */
const part = (way: readonly Point[], from: number, to: number): Point[] => {
  const out: Point[] = [];
  let done = 0;
  for (let k = 1; k < way.length; k++) {
    const a = way[k - 1] as Point;
    const b = way[k] as Point;
    const leg = Math.hypot(b.x - a.x, b.z - a.z);
    const [f, g] = [Math.max(from, done), Math.min(to, done + leg)];
    if (g - f > EPS) out.push(...(out.length === 0 ? [lerpPoint(a, b, (f - done) / leg)] : []), lerpPoint(a, b, (g - done) / leg));
    done += leg;
  }
  return out;
};

/** A stretch of the way with the instants it begins and ends at; `skip` metres at its start are left to the lead (see `leadOf`). */
interface Leg {
  from_s: number;
  to_s: number;
  way: Point[];
  skip?: number;
}

/**
 * The way from the vessel to the aisle: through the gap beside the vessel, on the side the tube goes, because a line straight to the operator would lie under the vessel in front. The log gives none; the operator
 * stands on the aisle (view constants, section 14.2).
 */
const leadOf = (vessel: Point & { access: Point }, ride: readonly Point[]): Point[] => {
  const next = ride[1] ?? vessel.access;
  const x = vessel.x + (next.x < vessel.x ? -1 : 1) * (METRES.pitch / 2);
  return [{ x: vessel.x, z: vessel.z }, { x, z: vessel.z }, { x, z: vessel.access.z }];
};

/** An outline about the places between two points of a tray: a slot, or a row of them. */
const outline = (a: Point, b: Point, y: number): Spot[] => {
  const [west, east] = a.x <= b.x ? [a, b] : [b, a];
  const arc = (c: Point, start: number): Spot[] => Array.from({ length: 9 }, (_, k) => {
    const angle = start + (k * Math.PI) / 8;
    return { x: c.x + ROUND * Math.cos(angle), y, z: c.z + ROUND * Math.sin(angle) };
  });
  const round = [...arc(east, -Math.PI / 2), ...arc(west, Math.PI / 2)];
  return [...round, round[0] as Spot];
};

/** What the camera keeps in the picture while the sample is followed: every corner of its whole way, its vessel with room for its label and its events, the top of its analyzers, and the record halls the rail speaks of.
 *  Empty for a sample with no way. */
export const trailPoints = (plan: ScenePlan, sample: number): Spot[] => {
  const s = plan.samples[sample] as ScenePlan["samples"][number];
  const way = pathAt(plan, sample, Number.MAX_SAFE_INTEGER).flatMap((x) => x.points);
  const l = indexOf(plan).layout;
  const vessel = l.vessels[s.unit];
  if (way.length === 0 || !vessel) return [];
  const tops = s.visits.flatMap((v) => (l.analyzers[v.analyzer] ? [{ x: (l.analyzers[v.analyzer] as Point).x, y: ANALYZER_LABEL, z: (l.analyzers[v.analyzer] as Point).z }] : []));
  const halls = l.halls.flatMap(({ footprint: f }) => [f.x, f.x + f.w].map((x) => ({ x, y: f.h + HALL_LABEL, z: f.z + f.d / 2 })));
  return [...way, { x: vessel.x, y: VESSEL_LABEL, z: vessel.z }, ...tops, ...halls];
};

/** `limit_s` is the hold-time limit, null for none. */
export const pathAt = (plan: ScenePlan, sample: number, t: number, limit_s: number | null = null): Stretch[] => {
  const s = plan.samples[sample] as ScenePlan["samples"][number];
  if (s.skipped || s.drawn_s === null || s.arrived_s === null || t < s.drawn_s) return [];
  const ix = indexOf(plan);
  const l = ix.layout;
  const lane = ix.laneOfSample[sample] as number;
  const vessel = l.vessels[s.unit];
  const refs = ix.refs[sample] as VisitRef[];
  if (!vessel || !l.lanes[lane]) return [];
  const visits: PlanVisit[] = s.visits;
  const trail = trailOf(plan, sample);
  const run = trail.first?.run_started_s ?? Number.POSITIVE_INFINITY;
  const over = overFrom(trail, limit_s) ?? Number.POSITIVE_INFINITY;
  const slotOf = (k: number): Point => slotPoint(l, lane, refs[k] ? entryRank(ix, refs[k]) : 0);

  // the ride to the lane as the tube makes it, and the lead beside the vessel in front of it
  const ride = [...ix.route(vessel.access, l.lanes[lane] as Point), slotOf(0)];
  const lead = leadOf(vessel, ride);
  const beside = lead[2] as Point;
  const along = Math.abs(((ride[1] as Point).z) - vessel.access.z) < EPS && Math.abs((ride[1] as Point).x - vessel.access.x) >= METRES.pitch / 2;
  const legs: Leg[] = [{ from_s: Math.min(s.drawn_s + LOOK.hand_s, s.arrived_s), to_s: s.arrived_s, way: ride, skip: along ? METRES.pitch / 2 : 0 }];
  const waits: { from_s: number; to_s: number; from: Point }[] = [];
  const front = slotPoint(l, lane, 0);
  for (const [k, v] of visits.entries()) {
    const before = visits[k - 1];
    const since = before ? before.ended_s : s.arrived_s;
    let from = front;
    if (before) {
      // back from the analyzer it left, as far as it gets before the next one takes it (`tubeAt`)
      const back = Math.min(1, (v.started_s - before.ended_s) / LOOK.enter_s);
      const port = portOf(l, before.analyzer);
      from = lerpPoint(port, front, back);
      if (back > 0) legs.push({ from_s: before.ended_s, to_s: before.ended_s + back * LOOK.enter_s, way: [port, back < 1 ? from : slotOf(k)] });
    }
    if (v.started_s > since && (!before || v.started_s - before.ended_s > LOOK.enter_s)) waits.push({ from_s: since, to_s: v.started_s, from: slotOf(k) });
    legs.push({ from_s: v.started_s, to_s: v.started_s + Math.min(LOOK.enter_s, v.ended_s - v.started_s), way: [from, portOf(l, v.analyzer)] });
  }
  const last = visits[visits.length - 1];
  if (last) {
    // along the front of the bench to its end, where the rack is
    const port = portOf(l, last.analyzer);
    legs.push({ from_s: last.ended_s, to_s: last.ended_s + LOOK.leave_s, way: [port, { x: l.bench.x + l.bench.w - BENCH_END, z: port.z }] });
  }

  const out: Stretch[] = [{ pen: "pen1", kind: "way", points: laid(l, lead) }];
  const draw = (pen: Stretch["pen"], way: Point[]): void => {
    if (way.length > 1) out.push({ pen, kind: "way", points: laid(l, way) });
  };
  for (const [k, leg] of legs.entries()) {
    if (leg.from_s > t && k > 0) continue;
    const total = lengthOf(leg.way);
    const doneAt = (at: number): number => (leg.to_s <= leg.from_s ? total : Math.min(1, Math.max(0, (at - leg.from_s) / (leg.to_s - leg.from_s))) * total);
    const done = doneAt(t);
    if (k === 0) {
      // the first metre of the ride lies in front of the vessel; the line stands beside it, and reaches back to the tube until the tube has passed
      const skip = leg.skip ?? 0;
      if (skip === 0) draw("pen1", [vessel.access, beside]);
      if (done < skip) draw("pen1", part(leg.way, done, skip));
      else {
        const late = Math.max(skip, Math.min(done, doneAt(over)));
        draw("pen1", part(leg.way, skip, late));
        draw("warn", part(leg.way, late, done));
      }
      continue;
    }
    // how far it was when its run started, and when the limit passed: the first pen up to the earlier of the two
    const turn = Math.min(done, run <= leg.from_s ? 0 : doneAt(run));
    const late = Math.min(turn, over <= leg.from_s ? 0 : doneAt(over));
    draw("pen1", part(leg.way, 0, late));
    draw("warn", part(leg.way, late, turn));
    draw("pen2", part(leg.way, turn, done));
  }
  for (const w of waits) {
    if (w.from_s >= t) continue;
    // it stood from the slot it took to the one it has now, or, once it has gone in, to the front one
    const tube = t < w.to_s ? sceneAt(plan, t).tubes.find((x) => x.sample === sample && x.phase === "wait" && x.rank !== null) : undefined;
    // a wait has no length to share out: its dashes turn whole when the limit passes during it
    out.push({ pen: w.from_s >= run ? "pen2" : over < Math.min(t, w.to_s) ? "warn" : "pen1", kind: "wait", points: outline(w.from, tube ? slotPoint(l, lane, tube.rank as number) : front, LANE_TOP + ABOVE) });
  }
  return out;
};
