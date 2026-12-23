import type { Layout, Point } from "../layout.ts";
import { pickNearest, targetsAt } from "../pick.ts";
import type { Ray } from "../pick.ts";
import type { SceneState } from "../scene_at.ts";
import type { ScenePlan } from "../../protocol.ts";
import { keyOf } from "../view.ts";
import type { Picked } from "../view.ts";
import type { Labels } from "./labels.ts";
import { STAFF_HEAD } from "./motion_staff.ts";

// What the pointer of a mouse is on (docs/design/plant_ui.md section 13.5): the cursor says that it can be picked, a tube or a figure shows its id at the pointer, and a vessel wears its own (the scene asks
// `over`). Looked up once a frame while the pointer is over the scene, because the things move under a pointer that rests.

const TUBE_LABEL = 2.1; // metres: the id of a tube floats here

export interface Hover {
  /** Where the pointer is (pixels from the top left of the canvas), or null when it is away or a button is down. */
  move(at: { x: number; y: number } | null): void;
  readonly over: Picked | null;
  /** Once a frame, with the state of the floor that is drawn: whether what is under the pointer has changed. */
  update(state: SceneState): boolean;
}

export const buildHover = (canvas: HTMLCanvasElement, plan: ScenePlan, layout: Layout, labels: Labels, aim: (x: number, y: number) => Ray, pointOf: (p: Picked) => Point | null): Hover => {
  let mouse: { x: number; y: number } | null = null;
  let over: Picked | null = null;
  return {
    move(at) {
      mouse = at;
    },
    get over() {
      return over;
    },
    update(state) {
      if (mouse === null && over === null) return false;
      const found = mouse === null ? null : (pickNearest<Picked>(aim(mouse.x, mouse.y), targetsAt(plan, layout, state))?.what ?? null);
      const at = found?.kind === "sample" || found?.kind === "staff" ? pointOf(found) : null;
      if (at && found) labels.pointer(keyOf(plan, found).slice(found.kind.length + 1), { x: at.x, y: found.kind === "staff" ? STAFF_HEAD : TUBE_LABEL, z: at.z });
      else labels.pointer(null);
      if (found?.kind === over?.kind && found?.index === over?.index) return false;
      over = found;
      canvas.style.cursor = found ? "pointer" : "";
      return true;
    },
  };
};
