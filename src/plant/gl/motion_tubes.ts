import { BoxGeometry, ConeGeometry, CylinderGeometry, TorusGeometry } from "three";
import type { BufferGeometry, Group, Material } from "three";
import type { SceneColour } from "../scene_colours.ts";
import type { SceneState, TubePhase } from "../scene_at.ts";
import { HELD } from "../dims.ts";
import type { Paint } from "./paint.ts";
import { makePool } from "./pool.ts";

// The tubes that follow the clock (docs/design/plant_ui.md sections 3.2, 4.3 and 13.4): one tube for each sample on the floor, a carrier under it while it rides, a label glyph by method (handwritten, barcode,
// issued at the draw: each its own shape), a cue above it by phase, a ring around the tube of a second attempt and a band on a diluted one. The tube has the pen of its clock: the first from its draw until its run
// starts (an arrowhead while it travels, a disc while it waits and is set up), the second while it is measured (a ring), and neither once it is done (a cube). Shape carries the meaning and colour repeats it.

const TUBE = { radius: 0.1, height: 0.42 };
const CUE_Y = TUBE.height + 0.17; // above the tube's base
const CARRIER = 0.42;

const DRAWN: SceneColour = "pen1";
const PEN: Record<TubePhase, SceneColour> = { hand: DRAWN, transport: DRAWN, wait: DRAWN, enter: DRAWN, setup: DRAWN, run: "pen2", leave: "steel" };

export const buildTubeMotion = (capacity: number, group: Group, paint: Paint, disposables: (BufferGeometry | Material)[]): ((state: SceneState, scale?: number) => void) => {
  const keep = <D extends BufferGeometry | Material>(d: D): D => {
    disposables.push(d);
    return d;
  };
  const paper = keep(paint.flat("paper"));
  const drawn = keep(paint.flat("pen1"));
  const bodies = makePool(keep(new CylinderGeometry(TUBE.radius, TUBE.radius, TUBE.height, 14)), keep(paint.each()), capacity, { cast: true, colored: true });
  const carriers = makePool(keep(new BoxGeometry(CARRIER, 0.06, CARRIER)), keep(paint.matte("steel")), capacity);
  const handwritten = makePool(keep(new BoxGeometry(0.035, 0.22, 0.01)), paper, capacity);
  const barcode = makePool(keep(new BoxGeometry(0.16, 0.1, 0.01)), paper, capacity);
  const issued = makePool(keep(new BoxGeometry(0.11, 0.11, 0.01)), paper, capacity);
  const travel = makePool(keep(new ConeGeometry(0.1, 0.26, 10).rotateX(-Math.PI / 2)), drawn, capacity);
  const waiting = makePool(keep(new CylinderGeometry(0.13, 0.13, 0.04, 18)), drawn, capacity);
  const measured = makePool(keep(new TorusGeometry(0.11, 0.035, 8, 20).rotateX(Math.PI / 2)), keep(paint.flat("pen2")), capacity);
  const done = makePool(keep(new BoxGeometry(0.15, 0.15, 0.15)), keep(paint.matte("steel")), capacity);
  const rerun = makePool(keep(new TorusGeometry(0.16, 0.03, 8, 20).rotateX(Math.PI / 2)), keep(paint.flat("warn")), capacity);
  const diluted = makePool(keep(new CylinderGeometry(TUBE.radius + 0.012, TUBE.radius + 0.012, 0.06, 14)), keep(paint.flat("ink")), capacity);
  const pools = [bodies, carriers, handwritten, barcode, issued, travel, waiting, measured, done, rerun, diluted];
  for (const p of pools) group.add(p.mesh);
  const cue = { hand: travel, transport: travel, wait: waiting, enter: waiting, setup: waiting, run: measured, leave: done } satisfies Record<TubePhase, ReturnType<typeof makePool>>;
  const glyph = { handwritten, preprinted_barcode: barcode, issued_at_draw: issued } as const;

  return (state, scale = 1) => {
    for (const p of pools) p.begin();
    for (const t of state.tubes) {
      // in the hand the tube is held out toward the vessel (north of the operator), not inside the figure
      const z = t.phase === "hand" ? t.z - HELD : t.z;
      // `scale` makes the tube and what it wears bigger than life (tubeScale), on the same foot
      bodies.put(t.x, t.y + (TUBE.height * scale) / 2, z, scale, scale, scale, 0, paint.hex(PEN[t.phase]));
      if (t.phase === "transport") carriers.put(t.x, t.y - 0.03, z, scale, 1, scale, -t.heading);
      const mark = t.label ? glyph[t.label as keyof typeof glyph] : undefined;
      mark?.put(t.x, t.y + TUBE.height * 0.5 * scale, z + (TUBE.radius + 0.005) * scale, scale, scale, scale);
      cue[t.phase].put(t.x, t.y + CUE_Y * scale, z, scale, scale, scale, t.phase === "transport" ? -t.heading : 0);
      if (t.rerun) rerun.put(t.x, t.y + TUBE.height * 0.72 * scale, z, scale, scale, scale);
      if (t.diluted) diluted.put(t.x, t.y + TUBE.height * 0.2 * scale, z, scale, scale, scale);
    }
    for (const p of pools) p.end();
  };
};
