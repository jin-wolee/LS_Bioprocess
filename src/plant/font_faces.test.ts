import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The font files of the lab and of the plant (docs/design/lab_ui.md section 31.3, docs/design/plant_ui.md sections 13.3 and 14.11): the explainer's, by the rules of its page, so that a reader without Archivo or IBM
// Plex Mono sees the lab in them, and the faces that follow when a file has not come or the text is Korean are the explainer's as well. Archivo and the regular mono weight come with the first load, the semibold one
// with the scene, and no file comes with both. Read from the sources; the checks `lab_look` and `plant_layout` read the page.

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
const faces = (css: string): Record<string, string>[] =>
  [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => Object.fromEntries((m[1] as string).split(";").map((l) => l.split(/:(.*)/s).map((x) => x.trim())).filter((p) => p[0]).map(([k, v]) => [k, v] as [string, string])));
const fileOf = (face: Record<string, string>): string => /([\w-]+\.woff2)/.exec(face.src ?? "")?.[1] ?? "";
const stackOf = (css: string, name: string): string => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim() ?? "";
const LAB = faces(read("../ui/fonts.css"));
const PLANT = faces(read("./gl/fonts.css"));
const EXPLAINER = faces(read("../../site/infographic/index.html"));

describe("the font files of the lab and of the plant", () => {
  it("Given the first load Then it has Archivo and the regular weight of IBM Plex Mono, the latin files, and the sheet of the scene the semibold weight and no file of the first load", () => {
    expect(LAB.map(fileOf).sort()).toEqual(["archivo-latin.woff2", "ibm-plex-mono-400-latin.woff2"]);
    expect(PLANT.map(fileOf)).toEqual(["ibm-plex-mono-600-latin.woff2"]);
  });
  it("Given each of them Then its rule is the explainer's for the same file: the family, the weights, the widths, the characters and the swap", () => {
    for (const face of [...LAB, ...PLANT]) {
      const theirs = EXPLAINER.find((f) => fileOf(f) === fileOf(face));
      expect({ ...face, src: "" }, fileOf(face)).toEqual({ ...theirs, src: "" });
    }
  });
  it("Given the text and the mono stack Then the faces that follow are the explainer's in its order, the Korean ones among them", () => {
    const explainer = read("../../site/infographic/src/style.css");
    for (const name of ["font-text", "font-mono"]) expect(stackOf(read("../ui/tokens.css"), name), name).toBe(stackOf(explainer, name));
    expect(stackOf(explainer, "font-text")).toMatch(/^"Archivo".*"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif$/);
  });
  it("Given the rest of the page Then every route has one text face: the body takes it from the token, and no sheet of the plant defines a stack of its own", () => {
    expect(read("../ui/style.css")).toMatch(/\nbody \{[^}]*font-family: var\(--font-text\)/);
    for (const path of ["./plant_tokens.css", "./plant.css", "./entry.css"]) expect(read(path), path).not.toMatch(/--font-(text|mono):/);
  });
});
