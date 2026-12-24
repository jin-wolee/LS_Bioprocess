import { Color, MeshBasicMaterial, MeshLambertMaterial } from "three";
import { COLOURS } from "../scene_colours.ts";
import type { SceneColour, Theme } from "../scene_colours.ts";

// The paint of the scene (docs/design/plant_ui.md sections 13.4 and 13.5): the drawing code asks for a colour by its name and gets a material, or a live colour, that follows the theme of the page. Two kinds of
// material: matte, lit by the key light and the fill (everything neutral), and flat, unlit (a state, and ink, so that they are the same by day and by night). `set` recolours all of it in place, and `fade` lets
// it step back while one sample is followed (section 14.2).

export interface Paint {
  /** The colour of a name in the theme of the moment, for the instances of a pool, which are written again when the theme changes. */
  hex(name: SceneColour): string;
  /** A colour that follows the theme: the background, the uniform of a shader. */
  live(name: SceneColour): Color;
  matte(name: SceneColour, options?: { transparent?: boolean; opacity?: number }): MeshLambertMaterial;
  flat(name: SceneColour): MeshBasicMaterial;
  /** An unlit material whose instances bring their own colours. */
  each(): MeshBasicMaterial;
  set(theme: Theme): void;
  /** Mixes every colour toward the floor by a share: 0 is the colour as it is, 1 the floor itself. Nothing is hidden. */
  fade(share: number): void;
}

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mixed = (from: string, to: string, share: number): string => {
  const target = channels(to);
  const out = channels(from).map((c, i) => Math.round(c + ((target[i] as number) - c) * share));
  return `#${out.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
};

export const createPaint = (first: Theme): Paint => {
  let theme = first;
  let faded = 0;
  const hex = (name: SceneColour): string => (faded === 0 ? COLOURS[theme][name] : mixed(COLOURS[theme][name], COLOURS[theme].floor, faded));
  const named: [Color, SceneColour][] = [];
  const follow = (colour: Color, name: SceneColour): Color => {
    named.push([colour.set(hex(name)), name]);
    return colour;
  };
  const again = (): void => {
    for (const [colour, name] of named) colour.set(hex(name));
  };
  return {
    hex,
    live: (name) => follow(new Color(), name),
    matte(name, options = {}) {
      const material = new MeshLambertMaterial(options);
      follow(material.color, name);
      return material;
    },
    flat(name) {
      const material = new MeshBasicMaterial();
      follow(material.color, name);
      return material;
    },
    each: () => new MeshBasicMaterial(),
    set(next) {
      theme = next;
      again();
    },
    fade(share) {
      faded = share;
      again();
    },
  };
};
