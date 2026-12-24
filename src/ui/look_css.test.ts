import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// One look with the explainer and the plant (docs/design/lab_ui.md section 31), read from the style sheets: one source of tokens with the explainer's values, no colour, family or size written anywhere else, one
// rule for the mono face, no capitals, no shadow, no round corner over 3 px, and a header that belongs to no route. What a browser makes of it is the check `lab_look`.

const read = (path: string): string => {
  const url = new URL(path, import.meta.url);
  return existsSync(url) ? readFileSync(url, "utf8").replace(/\/\*[\s\S]*?\*\//g, "") : "";
};
const EXPLAINER = read("../../site/infographic/src/style.css");
const TOKENS = read("./tokens.css");
const SHEETS = ["./style.css", "./comparison.css", "../plant/entry.css"].map((name) => ({ name, text: read(name) }));
const css = SHEETS.map((s) => s.text).join("\n");

/** The custom properties of the first rule whose selector is `selector`. */
const tokensOf = (text: string, selector: string): Record<string, string> => {
  const at = text.indexOf(`${selector} {`);
  if (at < 0) return {};
  const body = text.slice(text.indexOf("{", at) + 1, text.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]));
};
const THEMES = { light: ":root", dark: ":root[data-theme=\"dark\"]" } as const;
const COLOURS = ["bg", "surface-2", "fg", "fg-2", "line", "line-2", "pen1", "pen2", "ok", "warn", "dev"];

/** Every declaration of a property in the sheets, with the sheet it stands in. */
const valuesOf = (property: string): string[] => SHEETS.flatMap(({ text }) => [...text.matchAll(new RegExp(`(?:^|[\\s;{])${property}:\\s*([^;}]+)`, "g"))].map((m) => (m[1] as string).trim()));

describe("the tokens of the lab", () => {
  it.each(["light", "dark"] as const)("Given the %s theme Then every colour of tokens.css has the value the explainer gives it", (theme) => {
    const here = tokensOf(TOKENS, THEMES[theme]);
    const there = tokensOf(EXPLAINER, THEMES[theme]);
    for (const c of COLOURS) expect(here[c], c).toBe(there[c]);
    expect(here.bg).toMatch(/^#/);
  });

  it("Given the system's dark scheme Then its tokens are those of the dark theme", () => {
    const system = TOKENS.slice(Math.max(0, TOKENS.indexOf("@media (prefers-color-scheme: dark)")));
    expect(tokensOf(system, ":root:not([data-theme=\"light\"])")).toEqual(tokensOf(TOKENS, THEMES.dark));
    expect(Object.keys(tokensOf(TOKENS, THEMES.dark)).length).toBeGreaterThan(10);
  });

  it("Given the two families Then their stacks are the explainer's, in its order", () => {
    const [here, there] = [tokensOf(TOKENS, ":root"), tokensOf(EXPLAINER, ":root")];
    for (const f of ["font-text", "font-mono"]) expect(here[f], f).toBe(there[f]);
    expect(here["font-text"]).toMatch(/^"Archivo"/);
  });

  it("Given the page Then it loads the tokens and the font files before its own sheet", () => {
    const main = read("../main.tsx");
    const at = ["tokens.css", "fonts.css", "style.css"].map((f) => main.indexOf(`./ui/${f}`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
});

describe("the style sheets of the lab's screens", () => {
  it("Given the old palette Then no sheet of src defines or uses one of its names", () => {
    const old = /--(accent|muted|surface|border|ok-fg|warn-fg|fail-fg|fail-bg|info-bg)\b(?!-)/g;
    const plant = ["plant_tokens", "plant", "plant_rail", "plant_act", "plant_tour", "plant_trail"].map((n) => read(`../plant/${n}.css`)).join("\n");
    expect([...`${TOKENS}\n${css}\n${plant}`.matchAll(old)].map((m) => m[0])).toEqual([]);
  });

  it("Given a colour Then it is a token: none is written as a hex number, a function or a name", () => {
    expect([...css.matchAll(/#[0-9a-fA-F]{3,8}\b(?=[^{}]*[;}])|\brgba?\(|\bhsla?\(|color-mix\(/g)].map((m) => m[0])).toEqual([]);
    for (const property of ["color", "background", "background-color", "fill", "stroke", "accent-color"])
      for (const v of valuesOf(property)) expect(v, property).toMatch(/^(var\(--[\w-]+\)|none|transparent|inherit|currentColor)$/);
  });

  it("Given a family Then it is one of the two tokens, and one rule carries the mono face", () => {
    for (const v of valuesOf("font-family")) expect(v).toMatch(/^var\(--font-(text|mono)\)$/);
    expect(valuesOf("font-family").filter((v) => v === "var(--font-mono)")).toHaveLength(1);
    expect(valuesOf("font").filter((v) => v !== "inherit")).toEqual([]);
  });

  it("Given a size of text Then it is a step of the one scale, or the size of a literal in a sentence or of the text in a drawing", () => {
    const scale = ["h1", "h2", "h3", "body", "small"].map((s) => `var(--t-${s})`);
    expect(valuesOf("font-size").filter((v) => ![...scale, "0.92em", "12px", "inherit"].includes(v))).toEqual([]);
    expect(valuesOf("font-size").length).toBeGreaterThan(8);
    const root = tokensOf(TOKENS, ":root");
    expect([root["t-h1"], root["t-h2"], root["t-h3"], root["t-body"], root["t-small"], root["t-label"]]).toEqual(["2rem", "1.375rem", "1.0625rem", "0.9375rem", "0.8125rem", "0.6875rem"]);
  });

  it("Given the look Then nothing is in capitals, spaced out, shadowed or rounded over 3 px", () => {
    expect(css).not.toMatch(/text-transform:\s*(uppercase|capitalize)|font-variant(-caps)?:\s*[^;]*small-caps/);
    expect(css).not.toMatch(/letter-spacing/);
    expect(css).not.toMatch(/box-shadow|text-shadow/);
    expect(valuesOf("border-radius").filter((v) => !["0", "2px", "3px"].includes(v))).toEqual([]);
  });

  it("Given a size set in a component Then there is none: no inline font size in src/ui", () => {
    for (const name of ["RangeBar", "Figure", "ResultBlock", "Comparison", "RowTable"]) expect(read(`./${name}.tsx`), name).not.toMatch(/fontSize/);
  });
});

describe("the header of every route", () => {
  const app = read("./App.tsx");
  it("Given the button Menu Then it is on every route, and says whether what it opens is open", () => {
    expect(app).toMatch(/<\/nav>\s*<button id="header-menu"[^>]*aria-expanded=\{menu\}[^>]*aria-controls="header-controls"/);
    expect(app).not.toMatch(/route\.screen === "plant" && \(\s*<button/);
  });

  it("Given the rules of the header Then they stand in the lab's sheet, one row that does not wrap, and no sheet of the plant has one of its own", () => {
    expect(/(?:^|\n)\.top \{([^}]*)\}/.exec(css)?.[1]).toMatch(/flex-wrap:\s*nowrap/);
    expect(css).toMatch(/#header-menu \{ display: none; \}/);
    expect(css).toMatch(/@media \(max-width: 1199px\) \{[\s\S]*?\.controls \{[^}]*top:\s*100%/);
    for (const name of ["plant_tokens", "plant"]) expect(read(`../plant/${name}.css`), name).not.toMatch(/\.(top|nav|logo|brand|controls)\b|#header-menu/);
  });
});
