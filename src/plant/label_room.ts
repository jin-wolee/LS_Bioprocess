// Where the labels of the scene stand that would stand on one another (docs/design/plant_ui.md sections 13.5 and 14.8): in the order given, each at its own place if it stands clear of every one placed before it, and otherwise
// higher, a line at a time, until it stands free. Pure: the boxes come from the scene (labels.ts).

/** A label on the screen in pixels: the middle of its foot and its size. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const APART = 2; // pixels between two labels, one over the other
const BESIDE = 6; // and side by side: with less, two names read as one word
const touch = (a: LabelBox, b: LabelBox): boolean => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + BESIDE && a.y > b.y - b.h && b.y > a.y - a.h;

/** How many pixels each label goes up from its place; null for one that is not on the screen (`null` in the list) or that finds no room below the top of the scene. */
export const roomFor = (boxes: readonly (LabelBox | null)[]): (number | null)[] => {
  const placed: LabelBox[] = [];
  return boxes.map((b) => {
    if (b === null) return null;
    for (let up = 0; up === 0 || b.y - up - b.h >= 0; up += b.h + APART) {
      const at = { ...b, y: b.y - up };
      if (placed.some((p) => touch(p, at))) continue;
      placed.push(at);
      return up;
    }
    return null;
  });
};
