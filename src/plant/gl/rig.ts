import { PerspectiveCamera } from "three";
import { DEFAULT_VIEW, easeOf, lifted, toward } from "../controls.ts";
import type { View } from "../controls.ts";
import type { FocusTarget } from "../focus.ts";
import type { Layout, Point } from "../layout.ts";
import { FOV, LENS, cameraOf, frameOf, overviewOf } from "../overview.ts";
import type { Mark } from "../overview.ts";

// The camera of the plant and what moves it (docs/design/plant_ui.md sections 3.4 and 13.5): the opening view of the whole floor, framed again when the scene changes its size; the reader's own moves, which it
// answers at once; the way to a place it is brought to, to a tube it follows and to the walker, which it glides (or cuts, under reduced motion). The scene (plant_scene.ts) tells it what happened and calls `step`
// once a frame; the arithmetic is controls.ts's and overview.ts's.

export interface Rig {
  readonly camera: PerspectiveCamera;
  /** The side the reader looks from: W walks away from the camera. */
  readonly yaw: number;
  /** The distance the camera shows now, as the distances of a view are (before the lens). */
  readonly dist: number;
  /** The place the camera was brought to, or null while it follows the walker. */
  readonly lookAt: Point | null;
  /** The reader moves the camera by hand: it answers at once; on its way somewhere it goes on, to where the reader has turned it. */
  byHand(move: (v: View) => View): void;
  /** The figure walks: the camera follows it again, and comes down from the opening view to do so. */
  toWalker(): void;
  bring(target: FocusTarget): void;
  /** Goes near a tube, to follow it: `at` is where it is now, or null when it is not on the floor. */
  approach(at: Point | null): void;
  /** Goes to where all of these points are in the picture and keeps them there when the scene changes its size (section 14.1). Null goes back to where it was before, unless the reader or a button has moved the
   *  camera since. */
  frame(marks: readonly Mark[] | null): void;
  /** Looks at another place without a change of distance: where the tube it follows has gone. */
  look(at: Point): void;
  /** The scene has a new size in pixels. */
  resize(width: number, height: number): void;
  step(dt: number, walker: Point): void;
}

export const buildRig = (layout: Layout, start: Point, reducedMotion: boolean): Rig => {
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 300);
  let overview = true; // the opening view, until the reader moves the camera, walks or is brought somewhere
  let view: View = DEFAULT_VIEW;
  let seen: View = view; // the view the camera shows: `view`, or a place on the way to it
  let gliding = false;
  let wide: number | null = null; // metres: how wide what the camera was brought to is, when the whole of it must stay in the picture whatever the size of the scene
  let lookAt: Point | null = null;
  let eye: Point = start; // what the camera looks at, smoothed
  // the points it frames, and where it stood before; null when it frames none or has been moved since
  let framed: { marks: readonly Mark[]; back: { overview: boolean; view: View; wide: number | null; lookAt: Point | null } } | null = null;

  /** The distance at which `metres` are inside the picture from side to side. */
  const distanceOf = (metres: number): number => metres / 2 / (Math.tan((FOV * Math.PI) / 360) * camera.aspect * 0.92 * LENS);
  const place = (): void => {
    const { position, target } = lifted(layout, cameraOf(seen, eye));
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(target.x, target.y, target.z);
    camera.updateMatrixWorld();
  };
  /** Leaves the opening view for `next`: from there the camera comes down facing north, as the things on the floor do; from anywhere else it keeps the side the reader looks from. */
  const go = (next: (from: View) => View): void => {
    view = next(overview ? DEFAULT_VIEW : view);
    overview = false;
    framed = null;
    gliding = true;
  };
  /** Takes the view of the opening or of the framed points for the size of the scene. */
  const fit = (): void => {
    const o = overview ? overviewOf(layout, camera.aspect) : frameOf(framed?.marks ?? [], camera.aspect);
    view = o.view;
    lookAt = o.at;
  };

  return {
    camera,
    get yaw() {
      return view.yaw;
    },
    get dist() {
      return seen.dist;
    },
    get lookAt() {
      return lookAt;
    },
    byHand(move) {
      overview = false;
      framed = null;
      wide = null;
      view = move(view);
      if (!gliding) seen = view;
    },
    toWalker() {
      if (overview) go((from) => from);
      framed = null;
      wide = null;
      lookAt = null;
    },
    frame(marks) {
      if (marks !== null && marks.length > 0) {
        framed = { marks, back: framed?.back ?? { overview, view, wide, lookAt } };
        overview = false;
        wide = null;
        fit();
        gliding = true;
        return;
      }
      if (framed === null) return;
      ({ overview, view, wide, lookAt } = framed.back);
      framed = null;
      if (overview) fit(); // the scene may have another size than when it left
      else if (wide !== null) view = { ...view, dist: distanceOf(wide) };
      gliding = true;
    },
    bring(target) {
      wide = target.width ?? null;
      const dist = wide === null ? Math.min(Math.max(target.radius * 5, 6), 18) : distanceOf(wide);
      go((from) => ({ yaw: from.yaw, dist, pitch: target.pitch ?? DEFAULT_VIEW.pitch }));
      lookAt = target.at;
    },
    approach(at) {
      wide = null;
      go((from) => ({ ...from, dist: Math.min(from.dist, 9) }));
      if (at) lookAt = at;
    },
    look(at) {
      lookAt = at;
    },
    resize(width, height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (overview || framed) {
        fit();
        if (!gliding) {
          seen = view;
          eye = lookAt ?? eye;
        }
      } else if (wide !== null) {
        view = { ...view, dist: distanceOf(wide) };
        if (!gliding) seen = view;
      }
      place();
    },
    step(dt, walker) {
      const goal = lookAt ?? walker;
      const ease = easeOf(reducedMotion, dt);
      eye = { x: eye.x + (goal.x - eye.x) * ease, z: eye.z + (goal.z - eye.z) * ease };
      if (gliding) {
        seen = toward(seen, view, ease);
        gliding = Math.abs(seen.dist - view.dist) > 0.01 || Math.abs(seen.pitch - view.pitch) > 0.001 || Math.abs(seen.yaw - view.yaw) > 0.001;
        if (!gliding) seen = view;
      }
      place();
    },
  };
};
