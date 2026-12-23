import { Color, MeshBasicMaterial, MeshLambertMaterial } from "three";
import { COLOURS } from "../scene_colours.ts";
import type { SceneColour, Theme } from "../scene_colours.ts";

// The paint of the scene (docs/design/plant_ui.md sections 13.4 and 13.5): the drawing code asks for a colour by its name and gets a material, or a live colour, that follows the theme of the page. Two kinds of
// material: matte, lit by the key light and the fill (everything neutral), and flat, unlit (a state, and ink, so that they are the same by day and by night). `set` recolours all of it in place.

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
}

export const createPaint = (first: Theme): Paint => {
  let theme = first;
  const named: [Color, SceneColour][] = [];
  const follow = (colour: Color, name: SceneColour): Color => {
    named.push([colour.set(COLOURS[theme][name]), name]);
    return colour;
  };
  return {
    hex: (name) => COLOURS[theme][name],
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
      for (const [colour, name] of named) colour.set(COLOURS[theme][name]);
    },
  };
};
