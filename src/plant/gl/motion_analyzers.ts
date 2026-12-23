import { BoxGeometry, OctahedronGeometry, SphereGeometry } from "three";
import type { BufferGeometry, Group, Material } from "three";
import type { Layout } from "../layout.ts";
import type { SceneState } from "../scene_at.ts";
import type { Paint } from "./paint.ts";
import { makePool } from "./pool.ts";
import { BENCH_TOP, analyzerShape } from "./shapes.ts";

// The analyzers that follow the clock (docs/design/plant_ui.md sections 3.2, 4.3 and 13.4): the lamp, lit while a sample is set up (ink) and while it is measured (the second pen); the run bar that fills from the
// run's start to its end; the sign across the front in a window (the bigger the sign the more it closes: quality control, maintenance, and the whole front when it is closed for the night, which is no fault and so
// neutral); the outcome of the visit that finished last (a ball for a quality control that passed, a diamond for anything else); the result slip on the bench and the calibration card on top. Shape carries the
// meaning and colour repeats it.

const SHARE = { closed: 0.95, maintenance: 0.62, qc: 0.36 } as const; // of the height of the front

export const buildAnalyzerMotion = (layout: Layout, group: Group, paint: Paint, disposables: (BufferGeometry | Material)[]): ((state: SceneState) => void) => {
  const n = layout.analyzers.length;
  const keep = <D extends BufferGeometry | Material>(d: D): D => {
    disposables.push(d);
    return d;
  };
  const box = keep(new BoxGeometry(1, 1, 1));
  const lamps = makePool(keep(new SphereGeometry(0.08, 14, 10)), keep(paint.each()), n, { colored: true });
  const bars = makePool(box, keep(paint.flat("pen2")), n);
  const signs = makePool(box, keep(paint.each()), n, { colored: true });
  const passed = makePool(keep(new SphereGeometry(0.1, 14, 10)), keep(paint.flat("ok")), n);
  const other = makePool(keep(new OctahedronGeometry(0.13)), keep(paint.flat("dev")), n);
  const slips = makePool(box, keep(paint.matte("paper")), n);
  const cards = makePool(box, keep(paint.flat("ink")), n);
  const pools = [lamps, bars, signs, passed, other, slips, cards];
  for (const p of pools) group.add(p.mesh);

  return (state) => {
    for (const p of pools) p.begin();
    for (const [i, a] of layout.analyzers.entries()) {
      const s = state.analyzers[i];
      if (!s) continue;
      const [w, h, d] = analyzerShape(a.profile);
      const front = a.z + d / 2;
      if (s.lamp === "run" || s.lamp === "setup") lamps.put(a.x + w * 0.4, BENCH_TOP + h * 0.86, front + 0.03, 1, 1, 1, 0, paint.hex(s.lamp === "run" ? "pen2" : "ink"));
      if (s.progress !== null) {
        const width = w * 0.8 * Math.max(0.02, s.progress);
        bars.put(a.x - w * 0.4 + width / 2, BENCH_TOP + h * 0.09, front + 0.03, width, 0.08, 0.02);
      }
      if (s.sign) signs.put(a.x, BENCH_TOP + (h * SHARE[s.sign]) / 2, front + 0.07, w * 0.92, h * SHARE[s.sign], 0.03, 0, paint.hex(s.sign === "closed" ? "sheet" : "warn"));
      if (s.verdict === "qc_passed") passed.put(a.x - w * 0.36, BENCH_TOP + h + 0.12, a.z);
      else if (s.verdict !== null) other.put(a.x - w * 0.36, BENCH_TOP + h + 0.15, a.z);
      if (s.slip) slips.put(a.x + 0.4, BENCH_TOP + 0.012, layout.bench.z + layout.bench.d - 0.2, 0.2, 0.012, 0.26);
      if (s.calibration) cards.put(a.x, BENCH_TOP + h + 0.12, a.z, 0.26, 0.2, 0.03);
    }
    for (const p of pools) p.end();
  };
};
