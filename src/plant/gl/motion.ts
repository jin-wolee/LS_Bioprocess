import { Group } from "three";
import type { BufferGeometry, DirectionalLight, HemisphereLight, Material } from "three";
import type { HallView } from "../halls_at.ts";
import type { Layout } from "../layout.ts";
import type { SceneState } from "../scene_at.ts";
import type { ScenePlan } from "../../protocol.ts";
import type { Labels } from "./labels.ts";
import { buildAnalyzerMotion } from "./motion_analyzers.ts";
import { buildHallMotion } from "./motion_halls.ts";
import { buildStaffMotion } from "./motion_staff.ts";
import { buildTubeMotion } from "./motion_tubes.ts";
import { buildVesselMotion } from "./motion_vessels.ts";
import type { Paint } from "./paint.ts";
import { KEY_UP } from "./stage.ts";

// Everything on the floor that follows the clock (docs/design/plant_ui.md section 4.2), drawn from one call of `sceneAt` for each new clock reading: the reactors, the analyzers, the tubes, the
// staff and the floor light. Each part owns instanced meshes with a fixed capacity and rewrites the instances it shows; none of them reads the wall clock, so a paused scene at a fixed instant is
// drawn the same every time.

export interface Lights {
  fill: HemisphereLight;
  key: DirectionalLight;
  /** Gives the background the colour of the floor in a light that shows `share` of it. */
  ground(share: number): void;
}

export interface Motion {
  group: Group;
  /** `tubeScale`: how much bigger than life the tubes are drawn (the camera's distance, P8a). */
  update(state: SceneState, tubeScale?: number): void;
  /** The cards on the shelves (`hallsAt`), with the hall the lens reads; the other halls are dimmed. */
  halls(views: readonly HallView[], lens: string): void;
}

// the light inside the staffed window, and outside it (docs/design/plant_ui.md sections 4.2 and 13.5): a low even fill and one key light, so that a side in the shade is about half as bright as a lit top
const FILL = { lit: 1.45, dim: 0.95 };
const KEY = { lit: 2.1, dim: 0.35 };
const mix = (dim: number, lit: number, daylight: number): number => dim + (lit - dim) * daylight;
/** How much of its own colour a matte face that looks up shows in the light of the moment: the fill and the key, over pi, as the renderer adds them. The background has the colour this gives the floor, so that the
 *  floor has no edge (section 14.8). */
export const litShare = (daylight: number): number => (mix(FILL.dim, FILL.lit, daylight) + mix(KEY.dim, KEY.lit, daylight) * KEY_UP) / Math.PI;

export const buildMotion = (layout: Layout, plan: ScenePlan, lights: Lights, labels: Labels, paint: Paint, disposables: (BufferGeometry | Material)[]): Motion => {
  const group = new Group();
  const vessels = buildVesselMotion(layout, group, paint, disposables);
  const analyzers = buildAnalyzerMotion(layout, group, paint, disposables);
  const tubes = buildTubeMotion(plan.samples.filter((s) => !s.skipped).length, group, paint, disposables);
  const staff = buildStaffMotion(plan.staff.length, group, paint, disposables);
  // a hall holds at most one card for each planned sample
  const cards = buildHallMotion(layout, plan.samples.length * layout.halls.length, group, paint, disposables);
  return {
    group,
    halls: cards.draw,
    update(state, tubeScale = 1) {
      vessels(state);
      analyzers(state);
      tubes(state, tubeScale);
      labels.follow(staff(state));
      lights.fill.intensity = mix(FILL.dim, FILL.lit, state.daylight);
      lights.key.intensity = mix(KEY.dim, KEY.lit, state.daylight);
      lights.ground(litShare(state.daylight));
      cards.light(state.daylight);
    },
  };
};
