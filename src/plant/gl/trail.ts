import { BoxGeometry, Group, InstancedMesh, Mesh, OctahedronGeometry, RingGeometry } from "three";
import type { BufferGeometry, Material, Scene as ThreeScene } from "three";
import { BENCH_TOP, PLINTH, analyzerShape, vesselShape } from "../dims.ts";
import type { Layout } from "../layout.ts";
import type { SceneState } from "../scene_at.ts";
import type { SceneColour, Theme } from "../scene_colours.ts";
import type { TrailData } from "../scene_types.ts";
import { trailOf } from "../trail.ts";
import type { Trail } from "../trail.ts";
import { pathAt } from "../trail_path.ts";
import type { Spot } from "../trail_path.ts";
import type { ScenePlan } from "../../protocol.ts";
import { clockOf } from "../view.ts";
import type { Labels } from "./labels.ts";
import { buildAnalyzerMotion } from "./motion_analyzers.ts";
import { buildTubeMotion } from "./motion_tubes.ts";
import { buildVesselMotion } from "./motion_vessels.ts";
import { fill, label } from "./overlay.ts";
import { createPaint } from "./paint.ts";
import { makePool } from "./pool.ts";
import { addAnalyzers, addVessels, adderTo } from "./shapes.ts";

// The path of a followed sample in the scene (docs/design/plant_ui.md section 14.2): the line of `pathAt`, one line in the first pen and a double one in the second, dashes about a wait; the ring about its vessel, the
// frame about its analyzer; and a diamond on a stem beside the vessel for each event between its draw and its measurement. The scene has stepped back while this stands (the paint is faded, plant_scene.ts), so the
// vessel, the analyzer and the tube of the sample are drawn a second time in their own colours, over the pale ones: the same shapes at the same places, after everything else. What it did past the hold-time limit and
// before its run (section 15.3) is one line in the colour of what needs a look, with strokes across it; the dashes of such a wait have a stroke each.

const STEEP = 0.7; // of the width of a line: how thick it is
const LINE = { least: 0.1, pixels: 3 }; // metres and pixels: the width of the single line, whichever is more
const DOUBLE = { least: 0.22, pixels: 6.5 }; // and of the double one, from edge to edge
const STRAND = 0.34; // of the double line: each of its two
const DASH = { least: 0.16, pixels: 5, gap: 0.7 }; // the dash of a wait, and the gap as a share of it
const STROKE = { long: 3.2, dash: 2.4, every: 4 }; // of the width of a line: how long a stroke across it is, or across a dash, and how far apart two are
const RING = { inner: 0.14, outer: 0.3 }; // metres from the glass
const FRAME = { off: 0.1, thick: 0.07 };
const STEM = { aside: 0.66, thick: 0.045, over: 0.8 }; // metres: beside the axis of the vessel, and over its top
const DIAMOND = { size: 0.2, step: 0.42 };
const CAPACITY = 400;

export interface TrailScene {
  /** The sample to follow with the words of the marks, or null for none. */
  set(data: TrailData | null): void;
  setTheme(theme: Theme): void;
  /** Draws the path for the state of the floor: `scale` is the size of the tubes, `pixel` the metres a pixel shows where the camera looks. */
  update(state: SceneState, scale: number, pixel: number): void;
}

type Put = (x: number, y: number, z: number, sx: number, sy: number, sz: number, turn: number) => void;

/** The boxes that make a way: one for each level or upright piece, or two side by side for the double line. */
const pieces = (points: readonly Spot[], width: number, strands: readonly number[], put: Put): number => {
  let metres = 0;
  for (const [k, b] of points.entries()) {
    const a = points[k - 1];
    if (!a) continue;
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const long = Math.hypot(dx, dz);
    if (long === 0) {
      // upright: its strands stand as those of the level piece it goes on from
      const [from, to] = [points[k - 2], points[k + 1]];
      const [ux, uz] = from && (from.x !== a.x || from.z !== a.z) ? [a.x - from.x, a.z - from.z] : to ? [to.x - b.x, to.z - b.z] : [1, 0];
      const unit = Math.hypot(ux, uz) || 1;
      for (const off of strands) put(a.x - (uz / unit) * off, (a.y + b.y) / 2, a.z + (ux / unit) * off, width, Math.abs(b.y - a.y) + width * STEEP, width, -Math.atan2(uz, ux));
      continue;
    }
    metres += long;
    // a piece goes on by half its width past each end, so that the corners close
    const reach = Math.max(...strands.map(Math.abs)) + width / 2;
    for (const off of strands) put((a.x + b.x) / 2 - (dz / long) * off, a.y, (a.z + b.z) / 2 + (dx / long) * off, long + 2 * reach, width * STEEP, width, -Math.atan2(dz, dx));
  }
  return metres;
};

/** The strokes across a line, evenly on each of its level pieces. */
const strokes = (points: readonly Spot[], width: number, put: Put): void => {
  for (const [k, b] of points.entries()) {
    const a = points[k - 1];
    const long = a ? Math.hypot(b.x - a.x, b.z - a.z) : 0;
    if (!a || long === 0) continue;
    const count = Math.max(1, Math.round(long / (width * STROKE.every)));
    for (let n = 0; n < count; n++) {
      const f = (n + 0.5) / count;
      put(a.x + (b.x - a.x) * f, a.y, a.z + (b.z - a.z) * f, width, width * STEEP, width * STROKE.long, -Math.atan2(b.z - a.z, b.x - a.x));
    }
  }
};

/** The outline of a wait in dashes of one length, a whole number of them; `crossed`: with a stroke across each. */
const dashes = (points: readonly Spot[], dash: number, width: number, crossed: boolean, put: Put): void => {
  const legs = points.slice(1).map((b, k) => ({ a: points[k] as Spot, b, long: Math.hypot(b.x - (points[k] as Spot).x, b.z - (points[k] as Spot).z) }));
  const total = legs.reduce((sum, leg) => sum + leg.long, 0);
  const count = Math.max(6, Math.round(total / (dash * (1 + DASH.gap))));
  const at = (d: number): Spot => {
    let left = d % total;
    for (const { a, b, long } of legs) {
      if (left <= long && long > 0) return { x: a.x + ((b.x - a.x) * left) / long, y: a.y, z: a.z + ((b.z - a.z) * left) / long };
      left -= long;
    }
    return points[0] as Spot;
  };
  const pitch = total / count;
  for (let k = 0; k < count; k++) {
    const [a, b] = [at(k * pitch), at(k * pitch + pitch / (1 + DASH.gap))];
    const [x, z, turn] = [(a.x + b.x) / 2, (a.z + b.z) / 2, -Math.atan2(b.z - a.z, b.x - a.x)];
    put(x, a.y, z, Math.hypot(b.x - a.x, b.z - a.z), width * STEEP, width, turn);
    if (crossed) put(x, a.y, z, width, width * STEEP, width * STROKE.dash, turn);
  }
};

export const buildTrail = (host: HTMLElement, layout: Layout, plan: ScenePlan, scene: ThreeScene, labels: Labels, first: Theme): TrailScene => {
  const paint = createPaint(first);
  let made: { group: Group; draw: (state: SceneState, scale: number, pixel: number) => void; disposables: (BufferGeometry | Material)[] } | null = null;

  const clear = (): void => {
    if (!made) return;
    scene.remove(made.group);
    made.group.traverse((o) => {
      if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).dispose();
    });
    for (const d of made.disposables) if (!("isMaterial" in d)) d.dispose(); // the materials stay, as in the scene (stage.ts)
    made = null;
    labels.trail(null);
    delete host.dataset.plantTrailPath;
  };

  const build = (data: TrailData, trail: Trail): NonNullable<typeof made> => {
    const group = new Group();
    group.renderOrder = 1; // after the pale things of the same shape at the same place
    const disposables: (BufferGeometry | Material)[] = [];
    const keep = <D extends BufferGeometry | Material>(d: D): D => {
      disposables.push(d);
      return d;
    };
    const box = keep(new BoxGeometry(1, 1, 1));
    const vessel = layout.vessels[trail.unit] as Layout["vessels"][number];
    const { radius, height } = vesselShape((layout.bays[vessel.bay] as { profile: string }).profile);
    const visits = (plan.samples[trail.sample] as ScenePlan["samples"][number]).visits;
    const runStart = trail.first?.run_started_s ?? Number.POSITIVE_INFINITY;

    // the vessel, each analyzer it visits and the tube, again in their own colours
    const add = adderTo(group, disposables);
    addVessels(layout, [vessel], paint, (g, m, n) => add(g, m, n, false), disposables);
    const vesselMotion = buildVesselMotion({ ...layout, vessels: [vessel] }, group, paint, disposables);
    const analyzers = [...new Set(visits.map((v) => v.analyzer))].map((index) => {
      const own = new Group();
      own.renderOrder = 1;
      const analyzer = layout.analyzers[index] as Layout["analyzers"][number];
      addAnalyzers([analyzer], paint, (g, m, n) => adderTo(own, disposables)(g, m, n, false), box);
      const draw = buildAnalyzerMotion({ ...layout, analyzers: [analyzer] }, own, paint, disposables);
      return { index, analyzer, own, draw, from_s: Math.min(...visits.filter((v) => v.analyzer === index).map((v) => v.started_s)) };
    });
    for (const a of analyzers) group.add(a.own);
    const tubeMotion = buildTubeMotion(1, group, paint, disposables);

    // the marks of the way
    const lines = makePool(box, keep(paint.each()), CAPACITY, { colored: true });
    const stems = makePool(box, keep(paint.flat("ink")), 1);
    const diamonds = makePool(keep(new OctahedronGeometry(DIAMOND.size)), keep(paint.flat("ink")), Math.max(1, trail.between.length));
    const ring = new Mesh(keep(new RingGeometry(radius + RING.inner, radius + RING.outer, 48).rotateX(-Math.PI / 2)), keep(paint.flat("pen1")));
    ring.position.set(vessel.x, PLINTH + 0.04, vessel.z);
    group.add(lines.mesh, stems.mesh, diamonds.mesh, ring);
    scene.add(group);

    let written = "";
    const draw = (state: SceneState, scale: number, pixel: number): void => {
      const { t } = state;
      const path = pathAt(plan, trail.sample, t, data.limit_s);
      const drawn = path.length > 0;
      group.visible = drawn;
      vesselMotion({ ...state, vessels: [state.vessels[trail.unit] as SceneState["vessels"][number]] });
      tubeMotion({ ...state, tubes: state.tubes.filter((x) => x.sample === trail.sample) }, scale);

      const metres = { pen1: 0, pen2: 0, warn: 0 };
      lines.begin();
      const put = (pen: SceneColour): Put => (x, y, z, sx, sy, sz, turn) => lines.put(x, y, z, sx, sy, sz, turn, paint.hex(pen));
      const single = Math.max(LINE.least, LINE.pixels * pixel);
      const double = Math.max(DOUBLE.least, DOUBLE.pixels * pixel);
      const dash = Math.max(DASH.least, DASH.pixels * pixel);
      for (const s of path) {
        if (s.kind === "wait") dashes(s.points, dash, single, s.pen === "warn", put(s.pen));
        else if (s.pen !== "pen2") metres[s.pen] += pieces(s.points, single, [0], put(s.pen));
        else metres.pen2 += pieces(s.points, double * STRAND, [-(double * (1 - STRAND)) / 2, (double * (1 - STRAND)) / 2], put("pen2"));
        if (s.kind === "way" && s.pen === "warn") strokes(s.points, single, put("warn"));
      }
      // the analyzers it has entered
      const pen = t >= runStart ? "pen2" : "pen1";
      for (const a of analyzers) {
        a.own.visible = drawn && t >= a.from_s;
        if (!a.own.visible) continue;
        a.draw({ ...state, analyzers: [state.analyzers[a.index] as SceneState["analyzers"][number]] });
        const [w, , d] = analyzerShape(a.analyzer.profile);
        const [hw, hd] = [w / 2 + FRAME.off, d / 2 + FRAME.off];
        for (const side of [-1, 1]) {
          put(pen)(a.analyzer.x, BENCH_TOP + FRAME.thick / 2, a.analyzer.z + side * hd, 2 * hw + FRAME.thick, FRAME.thick, FRAME.thick, 0);
          put(pen)(a.analyzer.x + side * hw, BENCH_TOP + FRAME.thick / 2, a.analyzer.z, FRAME.thick, FRAME.thick, 2 * hd + FRAME.thick, 0);
        }
      }
      lines.end();

      // the events between the draw and the measurement, on the side of the vessel the line does not leave by
      const events = trail.between.filter((e) => e.t <= t);
      const exit = path[0]?.points.find((p) => p.x !== vessel.x)?.x ?? vessel.x + 1;
      const x = vessel.x + (exit < vessel.x ? 1 : -1) * Math.max(STEM.aside, radius + 0.24);
      const top = PLINTH + height + STEM.over + DIAMOND.step * Math.max(0, events.length - 1);
      stems.begin();
      diamonds.begin();
      if (events.length > 0) stems.put(x, (PLINTH + top) / 2, vessel.z, STEM.thick * scale, top - PLINTH, STEM.thick * scale);
      for (const k of events.keys()) diamonds.put(x, top - k * DIAMOND.step, vessel.z, scale * 0.8, scale * 0.8, scale * 0.35);
      stems.end();
      diamonds.end();

      const inside = analyzers.filter((a) => a.own.visible);
      const now = inside.length === 0 ? null : inside.reduce((a, b) => (b.from_s > a.from_s ? b : a));
      const told = JSON.stringify({
        pen1: Number(metres.pen1.toFixed(1)), pen2: Number(metres.pen2.toFixed(1)), waits: path.filter((s) => s.kind === "wait").length,
        // past the hold-time limit: the metres of the line, and the waits
        over: Number(metres.warn.toFixed(1)), over_waits: path.filter((s) => s.kind === "wait" && s.pen === "warn").length,
        vessel: drawn ? (plan.units[trail.unit] as { id: string }).id : null, analyzer: now ? (plan.analyzers[now.index] as { id: string }).id : null, events: events.map((e) => [e.kind, e.t]),
      });
      host.dataset.plantTrailPath = told;
      const marks = `${drawn} ${now?.index} ${events.length} ${top}`;
      if (marks === written) return;
      written = marks;
      labels.trail({
        vessel: drawn ? trail.unit : null, analyzer: now?.index ?? null,
        note: events.length === 0 ? null : {
          at: { x, y: top + 0.3, z: vessel.z },
          lines: events.map((e) => {
            const c = clockOf(e.t);
            const clock = document.createElement("span");
            clock.append(...fill(data.words.clock, { day: label(String(c.day)), time: label(c.time) }));
            return fill(data.words.event, { event: document.createTextNode(data.words[e.kind]), clock });
          }),
        },
      });
    };
    return { group, draw, disposables };
  };

  return {
    set(data) {
      clear();
      if (data !== null) made = build(data, trailOf(plan, data.sample));
    },
    setTheme: (theme) => paint.set(theme),
    update(state, scale, pixel) {
      made?.draw(state, scale, pixel);
    },
  };
};
