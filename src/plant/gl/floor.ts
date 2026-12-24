import { BoxGeometry, Group, InstancedMesh, Mesh, PlaneGeometry } from "three";
import type { Layout, Point } from "../layout.ts";
import type { Paint } from "./paint.ts";
import { placed } from "./place.ts";

// The floor of the plant, drawn in code (docs/design/plant_ui.md sections 2 and 13.5: procedural, no asset file): a plain slab with no edge in view and the
// aisles along the walk graph. Nothing else: no tiles, no walls, no windows, so nothing stands between the camera and the run, and nothing is drawn that says nothing.

/** Metres the slab runs on past the working floor on each side, which is room for the shadows. Beyond it the background has the same colour (stage.ts), so no edge shows (section 14.8). */
const BEYOND = 12;

export const buildRoom = (layout: Layout, paint: Paint): Group => {
  const room = new Group();
  const { width, depth } = layout;

  const floor = new Mesh(new PlaneGeometry(width + 2 * BEYOND, depth + 2 * BEYOND), paint.matte("floor"));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(width / 2, 0, depth / 2);
  floor.receiveShadow = true;
  room.add(floor);

  // the aisles, laid along the walk graph
  const edges = layout.walk.edges;
  const aisles = new InstancedMesh(new BoxGeometry(1, 0.02, 1), paint.matte("aisle"), edges.length);
  for (const [k, [i, j]] of edges.entries()) {
    const a = layout.walk.nodes[i] as Point;
    const b = layout.walk.nodes[j] as Point;
    const horizontal = a.z === b.z;
    const [sx, sz] = horizontal ? [Math.abs(a.x - b.x) + 0.1, 0.1] : [0.1, Math.abs(a.z - b.z) + 0.1];
    aisles.setMatrixAt(k, placed((a.x + b.x) / 2, 0.012, (a.z + b.z) / 2, sx, 1, sz));
  }
  aisles.instanceMatrix.needsUpdate = true;
  aisles.receiveShadow = true;
  room.add(aisles);
  return room;
};
