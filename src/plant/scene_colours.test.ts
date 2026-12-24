import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import { COLOURS, LEGEND, STATE_COLOURS } from "./scene_colours.ts";
import type { StateColour, Theme } from "./scene_colours.ts";

// A colour is a state (docs/design/plant_ui.md section 13.4): the five chromatic colours of the scene are the tokens of the page in each theme, which are the explainer's; everything else is neutral; the legend
// has a line for each of the five and no other; and the drawing code writes no colour of its own, so the scene cannot show one that the legend does not explain.

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
/** The custom properties of the first rule whose selector is `selector`. */
const tokensOf = (css: string, selector: string): Record<string, string> => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]));
};
const PAGE = read("../ui/tokens.css");
const EXPLAINER = read("../../site/infographic/src/style.css");
const THEME: Record<Theme, string> = { light: ":root", dark: ":root[data-theme=\"dark\"]" };

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const chroma = (hex: string): number => Math.max(...channels(hex)) - Math.min(...channels(hex));

describe("the colours of the scene", () => {
  it("Given the states Then they are five: the draw, the measurement, passed, needs a look, stopped or failed", () => {
    expect([...STATE_COLOURS]).toEqual(["pen1", "pen2", "ok", "warn", "dev"]);
  });

  it.each(["light", "dark"] as const)("Given the %s theme Then each state has the value of the page's token, and the token the value of the explainer's", (theme) => {
    const page = tokensOf(PAGE, THEME[theme]);
    const explainer = tokensOf(EXPLAINER, THEME[theme]);
    for (const c of STATE_COLOURS) {
      expect(COLOURS[theme][c], c).toBe(page[c]);
      expect(page[c], c).toBe(explainer[c]);
    }
    expect(COLOURS[theme].ink).toBe(page.fg);
    expect([page.bg, page.fg, page["fg-2"], page.line]).toEqual([explainer.bg, explainer.fg, explainer["fg-2"], explainer.line]);
  });

  it("Given the system's dark scheme Then its tokens are those of the dark theme", () => {
    const system = PAGE.slice(PAGE.indexOf("@media (prefers-color-scheme: dark)"));
    expect(tokensOf(system, ":root:not([data-theme=\"light\"])")).toEqual(tokensOf(PAGE, THEME.dark));
  });

  it.each(["light", "dark"] as const)("Given the %s theme Then everything that is no state is neutral (its channels lie within 26 of 255), and every state is not", (theme) => {
    for (const [name, hex] of Object.entries(COLOURS[theme])) {
      if ((STATE_COLOURS as readonly string[]).includes(name)) expect(chroma(hex), name).toBeGreaterThan(60);
      else expect(chroma(hex), name).toBeLessThanOrEqual(26);
    }
  });
});

/** The contrast of two colours as WCAG 2 defines it (relative luminance of sRGB). */
const luminance = (hex: string): number => {
  const [r, g, b] = channels(hex).map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe("the vessels and what they stand on (section 14.8)", () => {
  it("Given black on white Then the contrast is 21, so the arithmetic of this test is that of WCAG", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 9);
  });
  it.each(["light", "dark"] as const)("Given the %s theme Then the head plate of a vessel stands at 3 to 1 or more against the floor and against the plinth", (theme) => {
    const { cap, floor, plinth } = COLOURS[theme];
    expect(contrast(cap, floor)).toBeGreaterThanOrEqual(3);
    expect(contrast(cap, plinth)).toBeGreaterThanOrEqual(3);
  });
});

describe("the legend", () => {
  it("Given the legend Then it has one line for each state colour, in their order, each with its shapes and its words in both languages", () => {
    expect(LEGEND.map((l) => l.colour)).toEqual([...STATE_COLOURS]);
    for (const l of LEGEND) {
      expect(l.shapes.length, l.colour).toBeGreaterThan(0);
      for (const k of [l.name, l.key]) expect(en[k] && ko[k], k).toBeTruthy();
    }
  });

  it("Given two colours Then no shape is told by its colour alone inside one kind of object", () => {
    const shapes = LEGEND.flatMap((l) => l.shapes.map((s) => `${s.on}:${s.shape}`));
    expect(new Set(shapes).size).toBe(shapes.length);
  });
});

describe("the drawing code", () => {
  const files = readdirSync(new URL("./gl/", import.meta.url)).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const code = files.map((f) => ({ f, text: read(`./gl/${f}`).replace(/\/\/.*$/gm, "") }));

  it("Given the files of the scene Then none writes a colour of its own (a hex number, a hex string, a vec3 constant of a shader)", () => {
    const own = code.flatMap(({ f, text }) => [...text.matchAll(/0x[0-9a-fA-F]{6}\b|["'`]#[0-9a-fA-F]{3,8}["'`]|const vec3 \w+ = vec3\(/g)].map((m) => `${f}: ${m[0]}`));
    expect(own).toEqual([]);
  });

  it("Given a sample past its hold-time limit (section 15.3) Then the line of what needs a look has the shape of its path, which is neither of the two pens'", () => {
    const paths = LEGEND.flatMap((l) => l.shapes.filter((s) => s.on === "path").map((s) => [l.colour, s.shape]));
    expect(paths).toEqual([["pen1", "line"], ["pen2", "double"], ["warn", "crossed"]]);
  });
  it("Given the state colours the scene asks for Then each is in the legend, and each line of the legend is asked for", () => {
    const asked = new Set<StateColour>(code.flatMap(({ text }) => STATE_COLOURS.filter((c) => new RegExp(`["']${c}["']`).test(text))));
    expect([...STATE_COLOURS].filter((c) => asked.has(c))).toEqual(LEGEND.map((l) => l.colour));
  });
});
