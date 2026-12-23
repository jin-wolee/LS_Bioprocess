import { describe, expect, it } from "vitest";
import type { ScenePlan } from "../protocol.ts";
import { LIMITS } from "./controls.ts";
import { layoutOf } from "./layout.ts";
import type { Layout } from "./layout.ts";
import { FOV, HEAD, LENS, cameraOf, distanceFor, overviewOf } from "./overview.ts";

// The opening camera (docs/design/plant_ui.md section 13.5): the whole floor is inside the picture and in the middle of it, for the size of the cell the scene has. The projection below is written here and not
// taken from the scene: a camera at `position` looking at `target`, a vertical field of view of FOV degrees.

const spec = (bays: number[], analyzers = 2, architectures = ["a_manual", "b_lims_lite", "c_context"]): ScenePlan["layout"] => ({
  bays: bays.map((size) => ({ size, profile: "bench_manual" })), analyzers: Array.from({ length: analyzers }, () => ({ profile: "allinone_atline", group: "AIO" })), architectures,
});
interface Seen { x: number; y: number; depth: number }
const projector = (l: Layout, aspect: number): ((x: number, y: number, z: number) => Seen) => {
  const o = overviewOf(l, aspect);
  const c = cameraOf(o.view, o.at);
  const f = [c.target.x - c.position.x, c.target.y - c.position.y, c.target.z - c.position.z] as const;
  const len = Math.hypot(...f);
  const [fx, fy, fz] = f.map((v) => v / len) as [number, number, number];
  const right = [-fz, 0, fx].map((v) => v / Math.hypot(fx, fz)) as [number, number, number];
  const up = [right[1] * fz - right[2] * fy, right[2] * fx - right[0] * fz, right[0] * fy - right[1] * fx] as const;
  const dot = (a: readonly number[], b: readonly number[]): number => (a[0] as number) * (b[0] as number) + (a[1] as number) * (b[1] as number) + (a[2] as number) * (b[2] as number);
  const tan = Math.tan(((FOV / 2) * Math.PI) / 180);
  return (x, y, z) => {
    const d = [x - c.position.x, y - c.position.y, z - c.position.z] as const;
    const depth = dot(d, [fx, fy, fz]);
    return { x: dot(d, right) / (depth * tan * aspect), y: dot(d, up) / (depth * tan), depth };
  };
};
/** Every corner of the bays, the bench and the halls, and every crossing of the aisles, where the tubes and the staff go. */
const seenOf = (bays: number[], aspect: number): Seen[] => {
  const l = layoutOf(spec(bays));
  const at = projector(l, aspect);
  return [...l.obstacles.flatMap((o) => [o.x, o.x + o.w].flatMap((x) => [o.z, o.z + o.d].flatMap((z) => [0, o.h].map((y) => at(x, y, z))))), ...l.walk.nodes.map((n) => at(n.x, 0, n.z))];
};

describe("the distance at which a point is inside the picture", () => {
  it("Given a point 3 m to the side of the target, a half width of the picture of 1 for each metre away and no margin Then 3 m; 2 m nearer to the camera than the target, 5 m", () => {
    expect(distanceFor({ side: 3, up: 0, near: 0 }, 1, 1, 1)).toBeCloseTo(3, 9);
    expect(distanceFor({ side: -3, up: 0, near: 2 }, 1, 1, 1)).toBeCloseTo(5, 9);
  });
  it("Given a point 2 m up and half a metre of height for each metre away Then 4 m, and with a margin of 0.8 of the picture 5 m", () => {
    expect(distanceFor({ side: 0, up: 2, near: 0 }, 1, 0.5, 1)).toBeCloseTo(4, 9);
    expect(distanceFor({ side: 0, up: 2, near: 0 }, 1, 0.5, 0.8)).toBeCloseTo(5, 9);
  });
});

describe("the lens", () => {
  it("Given a view of 14 m Then the camera stands farther back by the lens, so that what stands at the target is as large as it was through the 50 degrees the distances were chosen for", () => {
    const c = cameraOf({ yaw: 0, pitch: 0.5, dist: 14 }, { x: 0, z: 0 });
    const away = Math.hypot(c.position.x - c.target.x, c.position.y - c.target.y, c.position.z - c.target.z);
    expect(away * Math.tan((FOV * Math.PI) / 360)).toBeCloseTo(14 * Math.tan((50 * Math.PI) / 360), 9);
    expect(c.target.y).toBe(HEAD);
    expect(LENS).toBeGreaterThan(1);
  });
});

describe("the opening camera", () => {
  const cases: [string, number[], number][] = [["the default floor in a wide cell", [12, 12], 1.45], ["the default floor on a phone", [12, 12], 0.7], ["a small plant", [6], 1.45], ["a large plant", [12, 12, 12, 12, 12, 12, 12, 12, 4], 1.45]];
  it.each(cases)("Given %s Then everything on it, and every aisle, is inside the picture, and the picture is not larger than it must be", (_, bays, aspect) => {
    const seen = seenOf(bays, aspect);
    for (const p of seen) {
      expect(p.depth).toBeGreaterThan(0);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
    expect(Math.max(...seen.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))))).toBeGreaterThan(0.85);
  });

  it.each(cases)("Given %s Then it stands in the middle of the picture: the room over it and the room under it differ by less than a tenth of the height", (_, bays, aspect) => {
    const ys = seenOf(bays, aspect).map((p) => p.y);
    expect(Math.abs(1 - Math.max(...ys) - (Math.min(...ys) + 1))).toBeLessThan(0.2); // the picture is 2 high
  });

  it("Given a wide cell Then the camera looks north from the middle of the floor; given a cell higher than wide Then it looks east along the floor, whose long side then runs up the picture, and everything is much larger than it would be from the south; from above the vessels and not from overhead in both", () => {
    const l = layoutOf(spec([12, 12]));
    const wide = overviewOf(l, 1.45);
    expect(wide.at.x).toBeCloseTo(20.5, 9); // the default floor is 41 m wide
    expect(wide.view.yaw).toBe(0);
    expect(wide.view.pitch).toBeGreaterThan(0.6);
    expect(wide.view.dist).toBeGreaterThan(LIMITS.dist[0]);
    const narrow = overviewOf(l, 0.7);
    expect(narrow.view.yaw).toBeCloseTo(-Math.PI / 2, 9);
    expect(narrow.view.pitch).toBeGreaterThan(0.6);
    expect(narrow.view.pitch).toBeLessThan(1.1);
    // from the south the two outer aisles are 34 m apart across a picture that is 2 x 0.7 x tan(17 degrees) = 0.428 m wide for each metre away: at least 79 m
    expect(narrow.view.dist * LENS).toBeLessThan(0.75 * 79);
  });
});
