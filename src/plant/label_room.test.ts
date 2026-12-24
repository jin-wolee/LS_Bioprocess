import { describe, expect, it } from "vitest";
import { roomFor } from "./label_room.ts";

// Labels that would stand on one another (docs/design/plant_ui.md sections 13.5 and 14.8): the first in the order given stays where it is and one that touches it goes up, a line at a time, until it stands free, so a
// small scene keeps every name. The answer for a label is how many pixels it goes up, or null when it is not shown. A box is given by the middle of its foot, as a label is placed.

const box = (x: number, y: number, w = 60, h = 14) => ({ x, y, w, h });

describe("the room for labels", () => {
  it("Given three names 100 px apart that are 60 px wide Then none moves", () => {
    expect(roomFor([box(100, 150), box(200, 150), box(300, 150)])).toEqual([0, 0, 0]);
  });
  it("Given the second 50 px from the first and the third 100 px from it Then the second goes up by its own height and 2 px, and the third stays", () => {
    expect(roomFor([box(100, 150), box(150, 150), box(200, 150)])).toEqual([0, 16, 0]);
  });
  it("Given two names side by side with 2 px between them, which read as one word Then the second goes up; with 6 px between them it stays", () => {
    expect(roomFor([box(100, 150), box(162, 150)])).toEqual([0, 16]);
    expect(roomFor([box(100, 150), box(166, 150)])).toEqual([0, 0]);
  });
  it("Given two names one over the other, 14 px high, 20 px apart Then none moves; the second 10 px under the first Then it goes up over it: two steps", () => {
    expect(roomFor([box(100, 150), box(100, 170)])).toEqual([0, 0]);
    expect(roomFor([box(100, 150), box(100, 160)])).toEqual([0, 32]);
  });
  it("Given four names at one place Then each stands over the one before", () => {
    expect(roomFor([box(100, 150), box(100, 150), box(100, 150), box(100, 150)])).toEqual([0, 16, 32, 48]);
  });
  it("Given no room over a name inside the scene Then it is not shown: its top would be cut", () => {
    expect(roomFor([box(100, 20), box(100, 20)])).toEqual([0, null]);
  });
  it("Given a label that is not on the screen Then it takes no room and is not shown", () => {
    expect(roomFor([null, box(100, 150), box(110, 150)])).toEqual([null, 0, 16]);
  });
});
