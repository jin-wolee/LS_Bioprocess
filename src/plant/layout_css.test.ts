import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The layout contract of the plant (docs/design/plant_ui.md section 13.2): the scene is one cell of a grid and nothing else stands in that cell, so no part of the interface can cover it; the rail, the bar and the
// column of the guided scene are cells of their own. What may be placed by `position: absolute` is only what is over the scene on purpose (the canvas, its labels, the loading line), the ticks of the scrubber,
// and two sheets that stand on an edge of the bar: a form and the other actions. The third sheet, the menu under the header, is the lab's since the header is one for every route (docs/design/lab_ui.md section
// 31.6), so its rules are read from the lab's style sheet. The check `plant_layout` measures the boxes in a browser.

const FILES = ["plant_tokens.css", "plant.css", "plant_rail.css", "plant_act.css", "plant_tour.css", "plant_trail.css"];
const sheet = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = FILES.map((name) => sheet(`./${name}`)).join("\n");

interface Rule { media: string; selector: string; body: string }
/** The rules of a style sheet with the media query each stands in ("" for none). */
const rulesOf = (text: string, media = ""): Rule[] => {
  const out: Rule[] = [];
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf("{", at);
    if (open < 0) break;
    const selector = text.slice(at, open).trim().replace(/\s+/g, " ");
    let depth = 1;
    let end = open + 1;
    for (; depth > 0 && end < text.length; end++) depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
    const body = text.slice(open + 1, end - 1);
    if (selector.startsWith("@media")) out.push(...rulesOf(body, selector));
    else if (!selector.startsWith("@")) out.push({ media, selector, body });
    at = end;
  }
  return out;
};
const rules = rulesOf(css);
const lab = rulesOf(sheet("../ui/style.css"));
const body = (selector: string, media = "", from: Rule[] = rules): string => from.filter((r) => r.selector === selector && r.media === media).map((r) => r.body).join(";");
const positioned = (kind: "absolute" | "fixed" | "sticky"): string[] => [...new Set(rules.filter((r) => new RegExp(`position:\\s*${kind}\\b`).test(r.body)).map((r) => r.selector))].sort();

describe("the layout of the plant", () => {
  it("Given the rules that place something by position Then they are the scene's own layers, the ticks of the scrubber and the two sheets on an edge of the bar", () => {
    expect(positioned("absolute")).toEqual([
      ".plant-act", ".plant-bar-more", ".plant-boot", ".plant-canvas", ".plant-label", ".plant-labels", ".plant-tick", ".plant-tick-label", ".plant-ticks",
    ]);
    expect(positioned("fixed")).toEqual([]);
    expect(positioned("sticky")).toEqual([]);
  });

  it("Given a sheet Then it hangs from an edge: a form and the other actions stand on the bar (bottom: 100%), the menu under the header (top: 100%)", () => {
    expect(body(".plant-act")).toMatch(/bottom:\s*100%/);
    expect(body(".plant-bar-more")).toMatch(/bottom:\s*100%/);
    expect(body(".controls", "@media (max-width: 1199px)", lab)).toMatch(/top:\s*100%/);
  });

  it("Given the grid Then the scene has the middle cell, the rail the right one, the guided scene the left one and the bar the row under them", () => {
    expect(body(".plant-wrap")).toMatch(/display:\s*grid/);
    expect(body(".plant-wrap")).toMatch(/grid-template-columns:\s*auto minmax\(0, 1fr\) auto/);
    expect(body(".plant-gl")).toMatch(/grid-area:\s*1 \/ 2/);
    expect(body(".plant-rail")).toMatch(/grid-area:\s*1 \/ 3/);
    expect(body(".plant-tour[data-tour=\"step\"]")).toMatch(/grid-area:\s*1 \/ 1/);
    expect(body(".plant-bottom")).toMatch(/grid-area:\s*2 \/ 1 \/ auto \/ -1/);
  });

  it("Given a window wider than a phone Then only the scene and the line that says it is loading are placed in the scene's cell", () => {
    const inCell = rules.filter((r) => !/max-width:\s*599px/.test(r.media) && /grid-area:\s*1 \/ 2\b/.test(r.body)).map((r) => r.selector);
    expect(inCell).toEqual([".plant-gl"]);
  });

  it("Given a phone Then the scene has the first row and what opens (the sections, a panel, the box of the tour) a row of its own under it, no taller than 22 rem, so that what it is about stays in view", () => {
    const phone = (selector: string): string => rules.filter((r) => /max-width:\s*599px/.test(r.media) && r.selector === selector).map((r) => r.body).join(";");
    expect(phone(".plant-gl")).toMatch(/grid-area:\s*1 \/ 1/);
    for (const opened of [".plant-sheet, .plant-side", ".plant-tour[data-tour=\"step\"]"]) {
      expect(phone(opened), opened).toMatch(/grid-area:\s*2 \/ 1/);
      expect(phone(opened), opened).toMatch(/height:\s*22rem|max-height:\s*22rem/);
    }
  });

  it("Given the header of every route Then it is one row: it does not wrap at any width", () => {
    expect(body(".top", "", lab)).toMatch(/flex-wrap:\s*nowrap/);
    expect([...rules, ...lab].filter((r) => /\.top\b/.test(r.selector) && /flex-wrap:\s*wrap\b/.test(r.body))).toEqual([]);
  });
});

describe("the type of the plant", () => {
  it("Given the mono face Then one rule names every selector that carries it", () => {
    expect(rules.filter((r) => /font(-family)?:[^;]*(var\(--font-mono\)|monospace)/.test(r.body) && !/--font-mono:/.test(r.body)).length).toBe(1);
  });

  it("Given the style sheets Then nothing is set in capitals or spaced out", () => {
    expect(css).not.toMatch(/text-transform:\s*uppercase/);
    expect(css).not.toMatch(/letter-spacing/);
  });

  it("Given the interface Then its sizes are the four tokens (a relative or a bare size would be a fifth)", () => {
    const sizes = rules.flatMap((r) => [...r.body.matchAll(/font-size:\s*([^;]+)/g)].map((m) => (m[1] as string).trim()));
    expect([...new Set(sizes)].sort()).toEqual(["var(--t-body)", "var(--t-clock)", "var(--t-label)", "var(--t-small)"]);
  });

  it("Given the interface Then no part of it is a card: no shadow and no round corner over 3 px but for a disc", () => {
    expect(css).not.toMatch(/box-shadow:(?!\s*none)/);
    const radii = rules.flatMap((r) => [...r.body.matchAll(/border-radius:\s*([^;]+)/g)].map((m) => (m[1] as string).trim()));
    expect(radii.filter((v) => !["2px", "3px", "50%", "0"].includes(v))).toEqual([]);
  });
});
