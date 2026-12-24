import { cameraAt } from "./controls.ts";
import type { Camera, View } from "./controls.ts";
import type { Layout, Point } from "./layout.ts";

// The lens and the opening camera of the plant (docs/design/plant_ui.md section 13.5): the point it looks at and the distance at which the whole floor (every bay, the bench, every hall and the aisles where the
// tubes and the staff go) is inside the picture and in the middle of it, for the size of the cell the scene has. A function of the layout and of the aspect, with no three.js, so Vitest checks it by projection.
// The numbers here are view constants, not domain numbers.

/** The vertical field of view of the camera in degrees: a long lens, so that the vessels at the edges of the picture stand upright. */
export const FOV = 34;
/** The height of the point the camera looks at, on a figure, in metres. */
export const HEAD = 1.3;
/** How much farther back the camera stands than the distance of a view says: the distances (controls.ts, focus.ts) were chosen for a field of view of 50 degrees, and through the longer lens a thing at the
 *  target is as large as it was. */
export const LENS = Math.tan((50 * Math.PI) / 360) / Math.tan((FOV * Math.PI) / 360);

/** The camera of a view, through the lens. */
export const cameraOf = (view: View, at: Point): Camera => cameraAt({ ...view, dist: view.dist * LENS }, at, HEAD);

const MARGIN = 0.95; // the share of the picture that the floor may fill
const LABEL = 0.8; // metres over the top of a thing, for its label
const STEP = 0.25; // metres between two places of the target that are tried
/** The tilt of the camera in radians: in a wide cell both rows of vessels and the front of the shelves are seen; in a narrow one it looks more from above, because the floor is wide and the picture high. */
const pitchFor = (aspect: number): number => Math.min(1.02, Math.max(0.76, 1.28 - aspect / 3));

/** The least distance from the target at which a point is inside `margin` of a picture whose half width and half height are `tanW` and `tanH` metres for each metre away: `side` and `up` are where the point is
 *  from the target across the picture, `near` how much nearer to the camera it is than the target. */
export const distanceFor = (p: { side: number; up: number; near: number }, tanW: number, tanH: number, margin: number): number => p.near + Math.max(Math.abs(p.side) / (tanW * margin), Math.abs(p.up) / (tanH * margin));

export interface Overview {
  at: Point;
  view: View;
}

/** A point that must be in the picture. */
export interface Mark extends Point {
  y: number;
}

/** The view that has all the points inside the picture, from one side: the camera looks north (yaw 0) or east (a quarter turn to the left). */
const frameFrom = (marks: readonly Mark[], aspect: number, yaw: number): Overview => {
  const tanH = Math.tan((FOV * Math.PI) / 360);
  const tanW = tanH * aspect;
  const pitch = pitchFor(aspect);
  const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)];
  const [sinY, cosY] = [Math.sin(yaw), Math.cos(yaw)];
  // each point as the camera sees the floor: `side` across the picture, `toward` along the floor to the camera
  const points = marks.map((p) => ({ side: p.x * cosY - p.z * sinY, y: p.y - HEAD, toward: p.x * sinY + p.z * cosY }));
  const middle = (Math.min(...points.map((p) => p.side)) + Math.max(...points.map((p) => p.side))) / 2;
  const nearest = Math.max(...points.map((p) => p.toward));
  // the target slides along the floor, away from the camera: the place from which the floor fills the least of the height, which is where it stands in the middle of the picture
  let best = { toward: 0, dist: Number.POSITIVE_INFINITY, reach: Number.POSITIVE_INFINITY };
  for (let toward = Math.min(...points.map((p) => p.toward)); toward <= nearest; toward += STEP) {
    const seen = points.map((p) => ({ side: p.side - middle, up: p.y * cos - (p.toward - toward) * sin, near: p.y * sin + (p.toward - toward) * cos }));
    const dist = Math.max(...seen.map((p) => distanceFor(p, tanW, tanH, MARGIN)));
    const reach = Math.max(...seen.map((p) => Math.abs(p.up) / ((dist - p.near) * tanH)));
    if (reach < best.reach - 1e-9 || (reach <= best.reach + 1e-9 && dist < best.dist)) best = { toward, dist, reach };
  }
  return { at: { x: middle * cosY + best.toward * sinY, z: -middle * sinY + best.toward * cosY }, view: { yaw, pitch, dist: best.dist / LENS } };
};

/** The view of some points, from the south; in a cell higher than it is wide, from the west if that brings them much nearer (their long side then runs up the picture). */
export const frameOf = (marks: readonly Mark[], aspect: number): Overview => {
  const south = frameFrom(marks, aspect, 0);
  if (aspect >= 1) return south;
  const west = frameFrom(marks, aspect, -Math.PI / 2);
  return west.view.dist < 0.85 * south.view.dist ? west : south;
};

/** The opening view: everything that stands on the floor, with room for its label, and every crossing of the aisles. */
export const overviewOf = (layout: Layout, aspect: number): Overview =>
  frameOf(
    [
      ...layout.obstacles.flatMap((o) => [o.x, o.x + o.w].flatMap((x) => [o.z, o.z + o.d].flatMap((z) => [0, o.h + LABEL].map((y) => ({ x, y, z }))))),
      ...layout.walk.nodes.map((n) => ({ x: n.x, y: 0, z: n.z })),
    ],
    aspect,
  );
