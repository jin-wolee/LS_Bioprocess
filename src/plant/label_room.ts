// Which of the labels that would stand on one another are shown (docs/design/plant_ui.md section 13.5): in the order given, each that touches none shown before it. Pure: the boxes come from the scene (labels.ts).

/** A label on the screen in pixels: the middle of its foot and its size. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const touch = (a: LabelBox, b: LabelBox): boolean => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && a.y > b.y - b.h && b.y > a.y - a.h;

/** `null` is a label that is not on the screen. */
export const roomFor = (boxes: readonly (LabelBox | null)[]): boolean[] => {
  const shown: LabelBox[] = [];
  return boxes.map((b) => {
    if (b === null || shown.some((s) => touch(s, b))) return false;
    shown.push(b);
    return true;
  });
};
