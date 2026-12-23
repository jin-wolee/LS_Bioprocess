import { describe, expect, it } from "vitest";
import { roomFor } from "./label_room.ts";

// Labels that would stand on one another (docs/design/plant_ui.md section 13.5): the first in the order given stays and one that touches it gives way, so a small scene shows fewer names and none cut by another.
// A box is given by the middle of its foot, as a label is placed.

const box = (x: number, y: number, w = 60, h = 14) => ({ x, y, w, h });

describe("the labels there is room for", () => {
  it("Given three names 100 px apart that are 60 px wide Then all three", () => {
    expect(roomFor([box(100, 50), box(200, 50), box(300, 50)])).toEqual([true, true, true]);
  });
  it("Given the second 50 px from the first and the third 100 px from it Then the second gives way and the third stays", () => {
    expect(roomFor([box(100, 50), box(150, 50), box(200, 50)])).toEqual([true, false, true]);
  });
  it("Given two names one over the other, 14 px high, 20 px apart Then both; 10 px apart, the first", () => {
    expect(roomFor([box(100, 50), box(100, 70)])).toEqual([true, true]);
    expect(roomFor([box(100, 50), box(100, 60)])).toEqual([true, false]);
  });
  it("Given a label that is not on the screen Then it takes no room and is not shown", () => {
    expect(roomFor([null, box(100, 50), box(110, 50)])).toEqual([false, true, false]);
  });
});
