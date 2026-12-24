import type { Key } from "../i18n/index.ts";

// The colours of the scene (docs/design/plant_ui.md section 13.4). A chromatic colour is a state and has one meaning in the scene, in the rail and in the legend; it repeats what a shape already says
// (ADR-0011). The five are the tokens of the page (plant_tokens.css), which are the explainer's; a test holds the two together. Everything else is neutral, with a set for each theme. This is the one place
// where the scene takes a colour from: the drawing code names a colour and never writes one, so the scene cannot show a colour that the legend does not explain. Pure: no three.js.

export type Theme = "light" | "dark";

/** The draw, the measurement, passed or available, needs a look, stopped or failed. */
export const STATE_COLOURS = ["pen1", "pen2", "ok", "warn", "dev"] as const;
export type StateColour = (typeof STATE_COLOURS)[number];

const LIGHT = {
  pen1: "#0a5aa8", pen2: "#b03a10", ok: "#16703d", warn: "#7e4f00", dev: "#b0231a",
  /** The floor, which runs to the edge of the canvas (section 14.8). */
  floor: "#f1f4f3", aisle: "#dfe5e3", plinth: "#e3e9e7", bench: "#e7ecea",
  /** The bodies of the analyzers, their doors, the frames and boards of the halls, posts and trays. */
  cabinet: "#f8faf9", door: "#c9d2cf", frame: "#b4c0bd", shelf: "#dbe2e0", steel: "#c2ccc9",
  /** The head plate of a vessel: dark, so that a vessel stands out from the floor and the plinth whether it runs or not (section 14.8). */
  cap: "#5f716d",
  glass: "#93a5a1", culture: "#51625e",
  staff: "#8d9b98", reader: "#101c1b",
  paper: "#fbfcfc", sheet: "#b7c3c0",
  ink: "#101c1b", ink2: "#3b4d4b",
} as const;
export type SceneColour = keyof typeof LIGHT;

export const COLOURS: Record<Theme, Record<SceneColour, string>> = {
  light: LIGHT,
  dark: {
    pen1: "#6db4ff", pen2: "#ff9467", ok: "#5dd08a", warn: "#e8b948", dev: "#ff8d84",
    floor: "#1a2426", aisle: "#2a373a", plinth: "#263235", bench: "#2d3a3d",
    cabinet: "#46565a", door: "#28363a", frame: "#3a494c", shelf: "#2b383b", steel: "#4a5a5d",
    cap: "#93a6a4",
    glass: "#6f8184", culture: "#b4c4c1",
    staff: "#8a9a97", reader: "#e3ecea",
    paper: "#1f2b2e", sheet: "#5b6c70",
    ink: "#e3ecea", ink2: "#b3c3c1",
  },
};

/** What an object of the scene or of a card shows a state with. */
export type LegendShape = "line" | "double" | "crossed" | "arrow" | "disc" | "ring" | "ball" | "diamond" | "octahedron" | "spike" | "plate" | "bar" | "square" | "split" | "sign" | "pennant" | "tape" | "cone";
export interface LegendLine {
  colour: StateColour;
  /** The kind of object that wears the shape, and the shape. */
  shapes: readonly { on: "path" | "tube" | "vessel" | "analyzer" | "card" | "item" | "stamp"; shape: LegendShape }[];
  /** The meaning in a word or two, and in a sentence. */
  name: Key;
  key: Key;
}

export const LEGEND: readonly LegendLine[] = [
  { colour: "pen1", name: "plant.legend.pen1.name", key: "plant.legend.pen1", shapes: [{ on: "path", shape: "line" }, { on: "tube", shape: "arrow" }, { on: "tube", shape: "disc" }, { on: "card", shape: "square" }] },
  { colour: "pen2", name: "plant.legend.pen2.name", key: "plant.legend.pen2", shapes: [{ on: "path", shape: "double" }, { on: "tube", shape: "ring" }, { on: "analyzer", shape: "bar" }, { on: "card", shape: "split" }] },
  { colour: "ok", name: "plant.legend.ok.name", key: "plant.legend.ok", shapes: [{ on: "analyzer", shape: "ball" }, { on: "stamp", shape: "disc" }, { on: "card", shape: "bar" }] },
  { colour: "warn", name: "plant.legend.warn.name", key: "plant.legend.warn", shapes: [{ on: "path", shape: "crossed" }, { on: "vessel", shape: "octahedron" }, { on: "vessel", shape: "ball" }, { on: "analyzer", shape: "sign" }, { on: "card", shape: "pennant" }, { on: "item", shape: "tape" }] },
  { colour: "dev", name: "plant.legend.dev.name", key: "plant.legend.dev", shapes: [{ on: "vessel", shape: "spike" }, { on: "vessel", shape: "plate" }, { on: "analyzer", shape: "diamond" }, { on: "stamp", shape: "diamond" }, { on: "vessel", shape: "cone" }] },
];
