import { describe, expect, it } from "vitest";
import { handPlan, indexOf } from "./fixture.ts";
import { sceneAt } from "./scene_at.ts";
import { pathAt } from "./trail_path.ts";
import type { Stretch } from "./trail_path.ts";

// The path of a followed sample (docs/design/plant_ui.md section 14.2) on the hand plan of fixture.ts. The metres are those of layout.test.ts and scene_at.test.ts, by hand: U01 stands at (13, 11.2) on a plinth
// whose south edge is z = 13.2, its access point is (13, 14.7); the carrier goes west to (3.5, 14.7) 9.5 m, south to (3.5, 18.9) 4.2 m, east to (14, 18.9) 10.5 m and north to the slot (14, 17.7) 1.2 m, 25.4 m in
// all; the port of AN-1 is (12.8, 17.3) and of AN-2 (15.2, 17.3); the bench ends at x = 17.6 and the line 0.1 m before that. The line leaves the vessel on the side the tube goes, half a pitch (1 m) to the west: x = 12.

const plan = handPlan();
const at = (id: string, t: number): Stretch[] => pathAt(plan, indexOf(plan, id), t);
/** A stretch seen from above: its corners on the floor, without the steps up and down. */
const flat = (s: Stretch | undefined): number[][] =>
  (s?.points ?? []).map((p) => [Number(p.x.toFixed(4)), Number(p.z.toFixed(4))]).filter((p, i, all) => i === 0 || p[0] !== all[i - 1]?.[0] || p[1] !== all[i - 1]?.[1]);
/** The corners of a stretch that are not on a straight line between two others. */
const corners = (s: Stretch | undefined): number[][] =>
  flat(s).filter((p, i, all) => {
    const [a, b] = [all[i - 1], all[i + 1]];
    if (!a || !b) return true;
    return Math.abs(((p[0] as number) - (a[0] as number)) * ((b[1] as number) - (p[1] as number)) - ((p[1] as number) - (a[1] as number)) * ((b[0] as number) - (p[0] as number))) > 1e-6;
  });
const ways = (list: Stretch[]): [string, number[][]][] => list.filter((s) => s.kind === "way").map((s) => [s.pen, corners(s)]);
const waits = (list: Stretch[]): string[] => list.filter((s) => s.kind === "wait").map((s) => s.pen);

const LEAD = [[13, 11.2], [12, 11.2], [12, 14.7]];
const RIDE = [[12, 14.7], [3.5, 14.7], [3.5, 18.9], [14, 18.9], [14, 17.7]];
const ID = "U01-D00-1"; // drawn at 2000 s, at the lane at 2700 s, in AN-1 and running from 2700 to 2970 s, off the floor at 3090 s

describe("the path of a sample that does not wait", () => {
  it("Given a second before the draw Then there is no path", () => {
    expect(at(ID, 1999)).toEqual([]);
  });
  it("Given the draw Then the line leaves the vessel through the gap beside it and reaches the operator on the aisle, in the first pen", () => {
    expect(ways(at(ID, 2000))).toEqual([["pen1", LEAD], ["pen1", [[13, 14.7], [12, 14.7]]]]);
  });
  it("Given the tube half way to the lane Then the line ends where the tube is, 12.7 m along", () => {
    expect(ways(at(ID, 2380))).toEqual([["pen1", LEAD], ["pen1", [[12, 14.7], [3.5, 14.7], [3.5, 17.9]]]]);
  });
  it("Given the arrival, which is the start of its run Then the whole way to the slot is in the first pen, nothing is in the second yet, and no wait is marked", () => {
    expect(ways(at(ID, 2700))).toEqual([["pen1", LEAD], ["pen1", RIDE]]);
    expect(waits(at(ID, 2700))).toEqual([]);
  });
  it("Given half a minute into the run Then the way into the analyzer is in the second pen, because the run has started", () => {
    expect(ways(at(ID, 2730)).slice(2)).toEqual([["pen2", [[14, 17.7], [13.4, 17.5]]]]);
  });
  it("Given the end of the run and any instant of it after the glide Then the line ends at the door of the analyzer", () => {
    for (const t of [2760, 2900, 2970]) expect(ways(at(ID, t)).slice(2), String(t)).toEqual([["pen2", [[14, 17.7], [12.8, 17.3]]]]);
  });
  it("Given the tube off to the rack at the end of the bench, and long after Then the line follows the front of the bench to its end and stays", () => {
    const whole = [["pen2", [[14, 17.7], [12.8, 17.3]]], ["pen2", [[12.8, 17.3], [17.5, 17.3]]]];
    expect(ways(at(ID, 3090)).slice(2)).toEqual(whole);
    expect(ways(at(ID, 39000)).slice(2)).toEqual(whole);
  });
});

describe("the path of a sample that waits, is set up, or runs again", () => {
  it("Given a sample that arrives at 2900 s and enters at 3240 s Then the wait is marked from its arrival on, in the first pen, and stays", () => {
    expect(waits(at("U01-D00-2", 2899))).toEqual([]);
    expect(waits(at("U01-D00-2", 2901))).toEqual(["pen1"]);
    expect(waits(at("U01-D00-2", 9000))).toEqual(["pen1"]);
  });
  it("Given a wait Then its outline is closed and goes about the slot the tube stands in, at the height of the tray", () => {
    const wait = at("U01-D00-2", 3000).find((s) => s.kind === "wait") as Stretch;
    expect(wait.points[0]).toEqual(wait.points[wait.points.length - 1]);
    const tube = sceneAt(plan, 3000).tubes.find((x) => x.sample === indexOf(plan, "U01-D00-2")) as { x: number; z: number };
    const xs = wait.points.map((p) => p.x);
    const zs = wait.points.map((p) => p.z);
    expect(Math.min(...xs)).toBeLessThan(tube.x);
    expect(Math.max(...xs)).toBeGreaterThan(tube.x);
    expect(Math.min(...zs)).toBeLessThan(tube.z);
    expect(Math.max(...zs)).toBeGreaterThan(tube.z);
    expect(new Set(wait.points.map((p) => p.y)).size).toBe(1);
    expect(wait.points[0]?.y).toBeGreaterThan(0.68); // the top of the tray
  });
  it("Given a sample that is set up for two minutes Then the way into the analyzer is still in the first pen, and only what follows its run is in the second", () => {
    const list = ways(at("U02-D00-3", 13000)); // enters at 11700 s, runs from 11820 s, ends at 12090 s
    expect(list.map(([pen]) => pen)).toEqual(["pen1", "pen1", "pen1", "pen2"]);
    expect(list[2]?.[1]).toEqual([[14, 17.7], [15.2, 17.3]]);
  });
  it("Given a sample whose first run failed Then everything after the start of that run is in the second pen: the way back to the lane, the second wait and the way into the other analyzer", () => {
    const list = at("U01-D00-3", 4600); // AN-1 from 3700 to 3970 s, waits, AN-2 from 4240 to 4510 s
    expect(waits(list)).toEqual(["pen2"]);
    expect(ways(list).slice(2, 5)).toEqual([["pen2", [[14, 17.7], [12.8, 17.3]]], ["pen2", [[12.8, 17.3], [14, 17.7]]], ["pen2", [[14, 17.7], [15.2, 17.3]]]]);
  });
  it("Given a sample whose second run starts the second the first ends Then the line goes from one analyzer to the other and no wait is marked", () => {
    const list = at("U02-D00-4", 15100);
    expect(waits(list)).toEqual([]);
    expect(ways(list).slice(3)).toEqual([["pen2", [[12.8, 17.3], [15.2, 17.3]]]]);
  });
  it("Given a draw the volume cap skipped Then there is no path at any instant", () => {
    expect(at("U02-D00-2", 5000)).toEqual([]);
    expect(at("U02-D00-2", 39000)).toEqual([]);
  });
});

describe("the path past the hold-time limit (section 15.3)", () => {
  const over = (id: string, t: number, limit_s: number): Stretch[] => pathAt(plan, indexOf(plan, id), t, limit_s);
  it("Given a sample that is on its way when the limit passes Then the line is in the first pen up to where the tube was at that second and in the third colour from there to its run, which is in the second pen", () => {
    // drawn at 2000 s and on the carrier from 2060 to 2700 s: 380 s after the draw it is half way, 12.7 m along
    expect(ways(over(ID, 2380, 380))).toEqual([["pen1", LEAD], ["pen1", [[12, 14.7], [3.5, 14.7], [3.5, 17.9]]]]);
    expect(ways(over(ID, 2700, 380))).toEqual([["pen1", LEAD], ["pen1", [[12, 14.7], [3.5, 14.7], [3.5, 17.9]]], ["warn", [[3.5, 17.9], [3.5, 18.9], [14, 18.9], [14, 17.7]]]]);
    expect(ways(over(ID, 2970, 380)).slice(3)).toEqual([["pen2", [[14, 17.7], [12.8, 17.3]]]]);
  });
  it("Given a sample that goes into the analyzer when the limit passes, before its run Then the rest of that way is in the third colour", () => {
    // U02-D00-3: drawn at 11000 s, goes in from 11700 to 11760 s, runs from 11820 s
    expect(ways(over("U02-D00-3", 13000, 730)).slice(2, 4)).toEqual([["pen1", [[14, 17.7], [14.6, 17.5]]], ["warn", [[14.6, 17.5], [15.2, 17.3]]]]);
  });
  it("Given a sample that waits when the limit passes Then the dashes about its wait turn at that second, and stay", () => {
    // U01-D00-2: drawn at 2200 s, waits from 2900 to 3240 s; the limit of 900 s passes at 3100 s
    expect([3100, 3101, 9000].map((t) => waits(over("U01-D00-2", t, 900)))).toEqual([["pen1"], ["warn"], ["warn"]]);
  });
  it("Given a hold as long as the limit, or shorter Then the path is the one of a sample with no limit", () => {
    for (const limit of [700, 701]) for (const t of [2380, 2700, 9000]) expect(over(ID, t, limit)).toEqual(at(ID, t));
  });
  it("Given a wait after the first run Then it is no part of the hold and stays in the second pen", () => {
    expect(waits(over("U01-D00-3", 4600, 60))).toEqual(["pen2"]);
  });
});

describe("the path and the tube", () => {
  it("Given any instant of any sample Then the line ends where sceneAt puts the tube while it rides and while it enters, and every piece of it is level or upright", () => {
    for (const [i, s] of plan.samples.entries()) {
      for (let t = s.drawn_s ?? 0; t < 16000; t += 7) {
        const list = pathAt(plan, i, t);
        for (const piece of list) for (const [k, b] of piece.points.entries()) {
          const a = piece.points[k - 1];
          if (a) expect(a.y === b.y || (a.x === b.x && a.z === b.z), `${s.id} at ${t}`).toBe(true);
        }
        const tube = sceneAt(plan, t).tubes.find((x) => x.sample === i);
        if (tube?.phase !== "transport" && tube?.phase !== "enter") continue;
        const last = list.filter((x) => x.kind === "way").at(-1) as Stretch;
        const ends = [last.points[0], last.points[last.points.length - 1]] as { x: number; z: number }[];
        expect(Math.min(...ends.map((p) => Math.hypot(p.x - tube.x, p.z - tube.z))), `${s.id} at ${t} (${tube.phase})`).toBeLessThan(1e-6);
      }
    }
  });
  it("Given instants in any order Then each has the path it has in order (no state is kept)", () => {
    const list = [2730, 9000, 2000, 3090, 2380];
    const shuffled = list.map((t) => at(ID, t));
    expect([...list].sort((a, b) => a - b).map((t) => at(ID, t))).toEqual([...list.keys()].sort((a, b) => (list[a] as number) - (list[b] as number)).map((k) => shuffled[k]));
  });
});
