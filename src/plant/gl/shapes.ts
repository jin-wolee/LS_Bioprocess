import { BoxGeometry, CylinderGeometry, Group, InstancedMesh } from "three";
import type { BufferGeometry, Material } from "three";
import { BENCH_TOP, BOARD, PLINTH, analyzerShape, boardPoint, vesselShape } from "../dims.ts";
import { SHELF } from "../hall_shelves.ts";
import type { Layout } from "../layout.ts";
import { LANE_TOP, laneLength, trayZ } from "../scene_look.ts";
import type { ItemKind, ObjectKind } from "../view.ts";
import type { Paint } from "./paint.ts";
import { placed } from "./place.ts";

// The things on the floor (docs/design/plant_ui.md sections 3.2 and 13.5), built from primitives and instanced: the bay plinths with their vessels, the bench with the analyzers and the intake lanes, and the record
// halls (one wall of shelves for each data architecture). All of it is neutral and matte: a colour is a state, and the states are drawn by motion.ts from `sceneAt`. The profile changes the look and never the
// position. This file builds what does not move (P3); the culture, the tubes and the staff that follow the clock are motion.ts's, and the cards on the shelves (P5a) motion_halls.ts's, from `hallsAt`; the
// boards are the ones hall_shelves.ts lays the cards on.

// the sizes are dims.ts's (the pick reads the same numbers); the files of the scene keep importing them from here
export { ANALYZERS, BENCH_TOP, PLINTH, VESSELS, analyzerShape, vesselShape } from "../dims.ts";

/** The head plate of a vessel and the drive of its stirrer on it, in metres: what tells a bioreactor from a glass. */
const PLATE = { over: 0.015, thick: 0.05 };
const DRIVE = { radius: 0.26, height: 0.18 }; // the radius as a share of the vessel's

export interface Built {
  group: Group;
  /** What was built, by kind: the number of instances of the main mesh of each. */
  objects: Record<Exclude<ObjectKind, "staff" | "flags" | ItemKind>, number>;
  /** The geometries and materials to free on dispose. */
  disposables: (BufferGeometry | Material)[];
}

/** Puts an instanced mesh in a group; what it is made of goes on the list of what to free. */
type Add = (geometry: BufferGeometry, material: Material, count: number, cast?: boolean) => InstancedMesh;
export const adderTo = (group: Group, disposables: (BufferGeometry | Material)[]): Add => (geometry, material, count, cast = true) => {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  group.add(mesh);
  disposables.push(material);
  return mesh;
};

/** Vessels, for each profile in use the glass, the head plate and the drive on it (the culture is motion_vessels.ts's), and how many there are. The scene builds all of them, and the followed sample's a second time (trail.ts). */
export const addVessels = (layout: Layout, vessels: Layout["vessels"], paint: Paint, add: Add, disposables: (BufferGeometry | Material)[]): number => {
  const steel = paint.matte("steel");
  const profileOf = (v: Layout["vessels"][number]): string => (layout.bays[v.bay] as { profile: string }).profile;
  for (const profile of new Set(vessels.map(profileOf))) {
    const { radius, height } = vesselShape(profile);
    const own = vessels.filter((v) => profileOf(v) === profile);
    const parts = [new CylinderGeometry(radius, radius, height, 28), new CylinderGeometry(radius + PLATE.over, radius + PLATE.over, PLATE.thick, 28), new CylinderGeometry(radius * DRIVE.radius, radius * DRIVE.radius, DRIVE.height, 18)] as const;
    disposables.push(...parts);
    const [glass, plate, drive] = [add(parts[0], paint.matte("glass", { transparent: true, opacity: 0.5 }), own.length), add(parts[1], paint.matte("cap"), own.length), add(parts[2], steel, own.length)];
    for (const [k, v] of own.entries()) {
      glass.setMatrixAt(k, placed(v.x, PLINTH + height / 2, v.z));
      plate.setMatrixAt(k, placed(v.x, PLINTH + height - PLATE.thick / 2 + 0.02, v.z));
      drive.setMatrixAt(k, placed(v.x, PLINTH + height + DRIVE.height / 2, v.z));
    }
  }
  return vessels.length;
};

/** The bodies of analyzers on the bench with their doors, and how many there are. */
export const addAnalyzers = (analyzers: Layout["analyzers"], paint: Paint, add: Add, box: BufferGeometry): number => {
  const bodies = add(box, paint.matte("cabinet"), analyzers.length);
  const doors = add(box, paint.matte("door"), analyzers.length, false);
  for (const [i, a] of analyzers.entries()) {
    const [w, h, d] = analyzerShape(a.profile);
    bodies.setMatrixAt(i, placed(a.x, BENCH_TOP + h / 2, a.z, w, h, d));
    doors.setMatrixAt(i, placed(a.x, BENCH_TOP + h * 0.47, a.z + d / 2 + 0.01, w * 0.8, h * 0.5, 0.02));
  }
  return bodies.count;
};

export const buildThings = (layout: Layout, paint: Paint): Built => {
  const group = new Group();
  const disposables: (BufferGeometry | Material)[] = [];
  const box = new BoxGeometry(1, 1, 1);
  disposables.push(box);
  const add = adderTo(group, disposables);
  const steel = paint.matte("steel");

  // the bays: one plinth each
  const plinths = add(box, paint.matte("plinth"), layout.bays.length, false);
  for (const [i, b] of layout.bays.entries()) plinths.setMatrixAt(i, placed(b.footprint.x + b.footprint.w / 2, PLINTH / 2, b.footprint.z + b.footprint.d / 2, b.footprint.w, PLINTH, b.footprint.d));

  // the sampling board of each bay (P6a): a plate on two posts; its rows are DOM labels (labels.ts), written from `boardsAt`
  const plates = add(box, paint.matte("bench"), layout.bays.length);
  const posts = add(box, steel, 2 * layout.bays.length);
  for (const [i, b] of layout.bays.entries()) {
    const at = boardPoint(b.footprint);
    plates.setMatrixAt(i, placed(at.x, PLINTH + BOARD.bottom + BOARD.h / 2, at.z, BOARD.w, BOARD.h, BOARD.thick));
    for (const [k, dx] of [-BOARD.w / 2 + 0.1, BOARD.w / 2 - 0.1].entries()) posts.setMatrixAt(2 * i + k, placed(at.x + dx, PLINTH + BOARD.bottom / 2, at.z, BOARD.post, BOARD.bottom, BOARD.post));
  }

  const vessels = addVessels(layout, layout.vessels, paint, add, disposables);

  // the bench and its analyzers
  const bench = layout.bench;
  const top = add(box, paint.matte("bench"), 1);
  top.setMatrixAt(0, placed(bench.x + bench.w / 2, BENCH_TOP / 2, bench.z + bench.d / 2, bench.w, BENCH_TOP, bench.d));
  const analyzers = addAnalyzers(layout.analyzers, paint, add, box);
  // the intake lane of each group: a low table in front of its analyzers, with the tray on it where the tubes stand in their slots
  const lanes = add(box, steel, layout.lanes.length);
  const legs = add(box, paint.matte("door"), layout.lanes.length, false);
  for (const [i, lane] of layout.lanes.entries()) {
    const length = laneLength(lane);
    lanes.setMatrixAt(i, placed(lane.x, LANE_TOP - 0.03, trayZ(layout), length, 0.06, 0.5));
    legs.setMatrixAt(i, placed(lane.x, (LANE_TOP - 0.06) / 2, trayZ(layout), length - 0.2, LANE_TOP - 0.06, 0.3));
  }

  // the record halls: a back, two sides and the boards of hall_shelves.ts each
  const frame = paint.matte("frame");
  const n = layout.halls.length;
  const backs = add(box, frame, n);
  const sides = add(box, frame, 2 * n);
  const boards = add(box, paint.matte("shelf"), SHELF.rows * n);
  for (const [i, h] of layout.halls.entries()) {
    const f = h.footprint;
    backs.setMatrixAt(i, placed(f.x + f.w / 2, f.h / 2, f.z + 0.05, f.w, f.h, 0.1));
    for (const [k, x] of [f.x + 0.04, f.x + f.w - 0.04].entries()) sides.setMatrixAt(2 * i + k, placed(x, f.h / 2, f.z + f.d / 2, 0.08, f.h, f.d));
    for (let k = 0; k < SHELF.rows; k++) boards.setMatrixAt(SHELF.rows * i + k, placed(f.x + f.w / 2, SHELF.board0 + k * SHELF.step, f.z + f.d / 2, f.w - 0.1, SHELF.thick, f.d - 0.05));
  }

  for (const mesh of group.children as InstancedMesh[]) mesh.instanceMatrix.needsUpdate = true;
  return { group, objects: { reactor: vessels, analyzer: analyzers, hall: backs.count, board: plates.count }, disposables };
};
