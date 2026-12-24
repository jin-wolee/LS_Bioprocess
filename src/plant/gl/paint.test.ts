import { describe, expect, it } from "vitest";
import { COLOURS } from "../scene_colours.ts";
import { litShare } from "./motion.ts";
import { createPaint } from "./paint.ts";

// The paint while a sample is followed (docs/design/plant_ui.md section 14.2, "Everything else") and the colour of the ground (section 14.8). The mix is typed by hand from the table of scene_colours.ts.

describe("the scene steps back", () => {
  it("Given a fade of a half Then every colour is half way to the floor, the floor is itself, and a fade of none gives the colours back", () => {
    const paint = createPaint("light");
    const ink = paint.live("ink");
    paint.fade(0.5);
    // ink #101c1b and floor #f1f4f3: (16 + 241) / 2 = 128.5, (28 + 244) / 2 = 136, (27 + 243) / 2 = 135
    expect(["#808887", "#818887"]).toContain(paint.hex("ink"));
    expect(`#${ink.getHexString()}`).toBe(paint.hex("ink"));
    expect(paint.hex("floor")).toBe(COLOURS.light.floor);
    paint.fade(0);
    expect(paint.hex("ink")).toBe(COLOURS.light.ink);
    expect(`#${ink.getHexString()}`).toBe(COLOURS.light.ink);
  });
  it("Given a fade and then the other theme Then the fade stays, toward the floor of that theme", () => {
    const paint = createPaint("light");
    paint.fade(1);
    paint.set("dark");
    expect(paint.hex("pen1")).toBe(COLOURS.dark.floor);
  });
});

describe("the light on the floor", () => {
  // a matte face that looks up shows (fill + key x cosine) / pi of its colour; the key stands at (-0.5, 0.85, 0.42) of the span, so the cosine is 0.85 / 1.0720 = 0.7929
  it("Given the day Then (1.45 + 2.1 x 0.7929) / pi = 0.9915 of its colour; given the night Then (0.95 + 0.35 x 0.7929) / pi = 0.3907", () => {
    expect(litShare(1)).toBeCloseTo(0.9915, 3);
    expect(litShare(0)).toBeCloseTo(0.3907, 3);
  });
});
