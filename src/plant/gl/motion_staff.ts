import { BoxGeometry, CapsuleGeometry, Group, SphereGeometry } from "three";
import type { BufferGeometry, Material } from "three";
import type { SceneState } from "../scene_at.ts";
import type { Paint } from "./paint.ts";
import { makePool } from "./pool.ts";

// The staff on the floor (docs/design/plant_ui.md sections 3.2 and 13.4): a plain grey figure for each operator who is on duty at the clock instant, walking to the vessel of a draw, standing at it with the tube in
// the hand, and walking home. No likeness of any product's character. The id tag is a DOM label that follows the figure (labels.ts).

export const STAFF_HEAD = 1.78; // metres: where the id tag floats

export const buildStaffMotion = (count: number, group: Group, paint: Paint, disposables: (BufferGeometry | Material)[]): ((state: SceneState) => { x: number; z: number }[]) => {
  const coat = paint.matte("staff");
  const body = new CapsuleGeometry(0.21, 0.72, 4, 16);
  const head = new SphereGeometry(0.17, 16, 12);
  // a pale clipboard held in front, so that the way the figure faces can be seen
  const board = new BoxGeometry(0.3, 0.26, 0.04);
  const paper = paint.matte("paper");
  disposables.push(coat, body, head, board, paper);
  const bodies = makePool(body, coat, count, { cast: true });
  const heads = makePool(head, coat, count, { cast: true });
  const boards = makePool(board, paper, count);
  group.add(bodies.mesh, heads.mesh, boards.mesh);

  return (state) => {
    bodies.begin();
    heads.begin();
    boards.begin();
    const out: { x: number; z: number }[] = [];
    for (const s of state.staff) {
      if (!s.on_duty) {
        out.push({ x: Number.NaN, z: Number.NaN });
        continue;
      }
      bodies.put(s.x, 0.58, s.z, 1, 1, 1, -s.heading);
      heads.put(s.x, 1.24, s.z);
      boards.put(s.x + Math.sin(s.heading) * 0.25, 0.72, s.z - Math.cos(s.heading) * 0.25, 1, 1, 1, -s.heading);
      out.push({ x: s.x, z: s.z });
    }
    bodies.end();
    heads.end();
    boards.end();
    return out;
  };
};
