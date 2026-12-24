import { describe, expect, it } from "vitest";
import { handPlan, indexOf } from "./fixture.ts";
import { layoutOf } from "./layout.ts";
import { FOV, cameraOf, frameOf, overviewOf } from "./overview.ts";
import { trailPoints } from "./trail_path.ts";

// The camera on the way of a followed sample (docs/design/plant_ui.md section 14.1): the whole of the way, its vessel and its analyzer are inside the picture for the size of the cell, nearer than the opening view.
// The projection is written here, as in overview.test.ts: a camera at `position` looking at `target`.

const plan = handPlan();
const layout = layoutOf(plan.layout);
const points = trailPoints(plan, indexOf(plan, "U01-D00-1"));

const seen = (aspect: number): { x: number; y: number }[] => {
  const o = frameOf(points, aspect);
  const { position: p, target } = cameraOf(o.view, o.at);
  const f = [target.x - p.x, target.y - p.y, target.z - p.z];
  const len = Math.hypot(...f);
  const [fx, fy, fz] = f.map((v) => v / len) as [number, number, number];
  const flat = Math.hypot(fx, fz);
  const right = [-fz / flat, 0, fx / flat];
  const up = [(right[1] as number) * fz - (right[2] as number) * fy, (right[2] as number) * fx - (right[0] as number) * fz, (right[0] as number) * fy - (right[1] as number) * fx];
  const tan = Math.tan((FOV * Math.PI) / 360);
  return points.map((q) => {
    const d = [q.x - p.x, q.y - p.y, q.z - p.z];
    const dot = (a: readonly number[]): number => a.reduce((sum, v, i) => sum + v * (d[i] as number), 0);
    const depth = dot([fx, fy, fz]);
    return { x: dot(right) / (depth * tan * aspect), y: dot(up) / (depth * tan) };
  });
};

describe("the points the camera keeps in the picture", () => {
  it("Given the sample Then they reach from its vessel (13, 11.2) over the outer aisle (x = 3.5) and the entrance aisle (z = 18.9) to the end of the bench (17.5, 17.3), and over the top of the vessel for its label", () => {
    const way = points.filter((p) => p.z > 11);
    expect([Math.min(...way.map((p) => p.x)), Math.min(...way.map((p) => p.z)), Math.max(...way.map((p) => p.z))]).toEqual([3.5, 11.2, 18.9]);
    expect(Math.max(...way.map((p) => p.x))).toBeCloseTo(17.5, 9);
    expect(Math.max(...points.filter((p) => p.x === 13 && p.z === 11.2).map((p) => p.y))).toBeGreaterThan(1.5);
  });
  it("Given the record halls Then every corner of their walls is among them, with room for a name: the rail speaks of each", () => {
    for (const { footprint: f } of layout.halls) for (const x of [f.x, f.x + f.w]) expect(points.some((p) => p.x === x && p.y > f.h && p.z > f.z && p.z < f.z + f.d)).toBe(true);
  });
  it("Given a sample that was skipped Then there is none: the camera has nothing to go to", () => {
    expect(trailPoints(plan, indexOf(plan, "U02-D00-2"))).toEqual([]);
  });
});

describe("the camera on the way", () => {
  it.each([["a wide cell", 1.3], ["the cell of a phone with the section open", 1.4], ["a cell higher than it is wide", 0.65]])("Given %s Then all of it is inside the picture, and the camera is nearer than for the whole floor", (_, aspect) => {
    for (const p of seen(aspect)) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
    expect(frameOf(points, aspect).view.dist).toBeLessThan(overviewOf(layout, aspect).view.dist);
  });
});
