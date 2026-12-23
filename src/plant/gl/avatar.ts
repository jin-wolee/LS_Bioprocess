import { BoxGeometry, CapsuleGeometry, Group, Mesh, RingGeometry, SphereGeometry } from "three";
import type { BufferGeometry, Material } from "three";
import { PLINTH } from "../dims.ts";
import type { Paint } from "./paint.ts";

// The reader's figure and the two rings on the floor that go with it (docs/design/plant_ui.md sections 3.2, 3.4 and 13.4): the mark where a click will walk to, and the ring about the object whose panel is open. All in ink: the reader is not a state of the run. Made once by the scene, which moves them.

/** The figure: a plain operator with a head and a clipboard. No likeness of any product's character. */
export const buildAvatar = (paint: Paint, disposables: (BufferGeometry | Material)[]): Group => {
  const figure = new Group();
  const coat = paint.matte("reader");
  const body = new CapsuleGeometry(0.21, 0.72, 4, 16);
  const head = new SphereGeometry(0.17, 16, 12);
  const torso = new Mesh(body, coat);
  torso.position.y = 0.58;
  torso.castShadow = true;
  const face = new Mesh(head, coat);
  face.position.y = 1.24;
  face.castShadow = true;
  // a pale clipboard held in front (the figure faces -z), so that the way it faces can be seen
  const board = new BoxGeometry(0.3, 0.26, 0.04);
  const paper = paint.matte("paper");
  disposables.push(coat, body, head, board, paper);
  const clip = new Mesh(board, paper);
  clip.position.set(0, 0.72, -0.25);
  figure.add(torso, face, clip);
  return figure;
};

/** The size of the ring on the floor about a picked object, in metres. */
export const RING = { reactor: 0.85, analyzer: 1.3, staff: 0.5, sample: 0.4, lot: 0.6, equipment: 0.9, confirm: 0.4 } as const;

/** How high the ring lies: 0.05 m above what the object stands on, which for a reactor is the plinth of its bay (a ring on the floor under it would show nothing, P8b). */
export const ringHeight = (kind: keyof typeof RING): number => (kind === "reactor" ? PLINTH : 0) + 0.05;

/** The rings, hidden until the scene places them: `marker` where a click walks to, `ring` about the object the panel shows (it follows the object while it moves). */
export const buildRings = (paint: Paint, disposables: (BufferGeometry | Material)[]): { marker: Mesh; ring: Mesh } => {
  const ink = paint.flat("ink");
  const flat = (inner: number, outer: number, y: number): Mesh => {
    const mesh = new Mesh(new RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2), ink);
    mesh.visible = false;
    mesh.position.y = y;
    disposables.push(mesh.geometry);
    return mesh;
  };
  disposables.push(ink);
  return { marker: flat(0.24, 0.32, 0.03), ring: flat(0.92, 1, 0) };
};
