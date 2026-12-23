import { BoxGeometry, ConeGeometry, CylinderGeometry, OctahedronGeometry, SphereGeometry, TorusGeometry } from "three";
import type { BufferGeometry, Group, Material } from "three";
import type { Layout } from "../layout.ts";
import type { SceneState } from "../scene_at.ts";
import type { Paint } from "./paint.ts";
import { PLINTH, vesselShape } from "./shapes.ts";
import { makePool } from "./pool.ts";

// The reactors that follow the clock (docs/design/plant_ui.md sections 3.2, 4.3 and 13.4): the culture that is there while a vessel runs and gone when it is idle or harvested, the collar after a temperature
// shift, the feed line and its operator ring, the alarm and signal beacons, and the tags (stopped, deviation, a draw skipped at the volume cap). Shape carries the meaning and colour repeats it: an alarm is a
// spike and a signal a ball, each tag has its own shape. What is no state worth a look is neutral.

const LEVEL = 0.74; // of the height of the vessel: the surface of the culture
const FEED_TOP = 2.8; // metres: where the feed line comes from

export const buildVesselMotion = (layout: Layout, group: Group, paint: Paint, disposables: (BufferGeometry | Material)[]): ((state: SceneState) => void) => {
  const n = layout.vessels.length;
  const keep = <D extends BufferGeometry | Material>(d: D): D => {
    disposables.push(d);
    return d;
  };
  const culture = makePool(keep(new CylinderGeometry(1, 1, 1, 24)), keep(paint.matte("culture")), n);
  const collars = makePool(keep(new CylinderGeometry(1, 1, 0.07, 24)), keep(paint.flat("ink2")), n);
  const alarms = makePool(keep(new ConeGeometry(0.16, 0.6, 12)), keep(paint.flat("dev")), n);
  const signals = makePool(keep(new SphereGeometry(0.18, 16, 12)), keep(paint.flat("warn")), n);
  const feeds = makePool(keep(new BoxGeometry(0.05, 1, 0.05)), keep(paint.flat("ink")), n);
  const rings = makePool(keep(new TorusGeometry(1, 0.05, 6, 32).rotateX(Math.PI / 2)), keep(paint.flat("ink")), n);
  const stopped = makePool(keep(new BoxGeometry(0.5, 0.32, 0.04)), keep(paint.flat("dev")), n);
  const deviations = makePool(keep(new OctahedronGeometry(0.17)), keep(paint.flat("warn")), n);
  const caps = makePool(keep(new CylinderGeometry(0.17, 0.17, 0.04, 18).rotateX(Math.PI / 2)), keep(paint.flat("warn")), n);
  const pools = [culture, collars, alarms, signals, feeds, rings, stopped, deviations, caps];
  for (const p of pools) group.add(p.mesh);

  const shapes = layout.vessels.map((v) => vesselShape((layout.bays[v.bay] as { profile: string }).profile));

  return (state) => {
    for (const p of pools) p.begin();
    for (const [i, v] of layout.vessels.entries()) {
      const s = state.vessels[i];
      const { radius, height } = shapes[i] as { radius: number; height: number };
      if (!s) continue;
      const top = PLINTH + height;
      if (s.lamp === "running" || s.lamp === "stopped") culture.put(v.x, PLINTH + (height * LEVEL) / 2 + 0.01, v.z, radius * 0.93, height * LEVEL, radius * 0.93);
      if (s.shifted) collars.put(v.x, PLINTH + height * 0.2, v.z, radius + 0.025, 1, radius + 0.025);
      if (s.beacon === "alarm") alarms.put(v.x, top + 0.55, v.z);
      else if (s.beacon === "signal") signals.put(v.x, top + 0.42, v.z);
      if (s.feed) {
        feeds.put(v.x, (top + FEED_TOP) / 2, v.z, 1, FEED_TOP - top, 1);
        if (s.feed.scripted) rings.put(v.x, PLINTH + 0.1, v.z, radius + 0.12, 1, radius + 0.12);
      }
      if (s.lamp === "stopped") stopped.put(v.x, PLINTH + height * 0.5, v.z + radius + 0.05);
      if (s.deviation) deviations.put(v.x + radius * 0.75, top + 0.2, v.z + radius * 0.6);
      if (s.capTag) caps.put(v.x, PLINTH + 0.3, v.z + radius + 0.1);
    }
    for (const p of pools) p.end();
  };
};
