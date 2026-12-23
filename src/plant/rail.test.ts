import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { en } from "../i18n/en.ts";
import type { ScenePlan } from "../protocol.ts";
import { all, expand, having, textOf } from "../ui/vnode_tree.ts";
import type { Tree } from "../ui/vnode_tree.ts";
import { handPlan } from "./fixture.ts";
import { Hud } from "./Hud.tsx";
import type { HudProps } from "./Hud.tsx";
import type { Playback } from "./playback.ts";
import { DEFAULT_PLANT } from "./spec.ts";

// The rail of the plant (docs/design/plant_ui.md section 13.2), read as the elements it draws (no DOM): the head that is always there, the sections with their first state, the offer of the tour as a line, the
// legend. The hooks that hold state are replaced by their first value, so this is the rail at the first paint.
const page = vi.hoisted(() => ({ playing: true }));
vi.mock("preact/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("preact/hooks")>()),
  useContext: () => "en", useState: (first: unknown) => [typeof first === "function" ? (first as () => unknown)() : first, () => undefined], useRef: (first: unknown) => ({ current: first }), useEffect: () => undefined,
}));
vi.mock("./usePlayback.ts", () => ({ usePlayback: (_: unknown, select: (clock: { t: number; speed: number; playing: boolean }) => unknown) => select({ t: 721579, speed: 120, playing: page.playing }) }));

const rail = (over: Partial<HudProps> = {}): Tree =>
  expand(Hud({
    plan: { ...handPlan(), layout: { ...handPlan().layout, architectures: ["a_manual", "c_context"] } } as ScenePlan, playback: {} as Playback, scenario: "default", check: "identical", lens: "a_manual", onLens: () => undefined,
    truth: { on: false, locked: false }, onTruth: () => undefined, spec: DEFAULT_PLANT, busy: false, onAct: () => undefined, open: true, onOpen: () => undefined, offer: false, onTour: () => undefined, onLater: () => undefined, children: null, ...over,
  }));
const sections = (tree: Tree): [string, boolean][] => all(tree, (n) => n.tag === "details").map((n) => [String(n.props["data-plant-hud"]), n.props.open === true]);

describe("the rail at the first paint", () => {
  it("Given the rail Then its head reads the clock and the run state and has the button that closes it", () => {
    const tree = rail();
    expect(having(tree, "data-plant-clock").map(textOf)).toEqual(["day 8 08:26"]);
    expect(having(tree, "data-plant-state").map(textOf)).toEqual(["playing ×120"]);
    const toggle = having(tree, "data-sheet-toggle");
    expect(toggle.length).toBe(1);
    expect(toggle[0]?.props["aria-expanded"]).toBe(true);
    expect(having(tree, "id").some((n) => n.props.id === toggle[0]?.props["aria-controls"])).toBe(true);
  });

  it("Given the sections Then they stand in this order, the lens open and every other closed", () => {
    expect(sections(rail())).toEqual([["lens", true], ["place", false], ["actions", false], ["truth", false], ["legend", false], ["keys", false], ["check", false]]);
  });

  it("Given an action in the list Then the section of the actions is open and its summary counts it", () => {
    const tree = rail({ spec: { ...DEFAULT_PLANT, actions: [{ kind: "add_feed", at: 291600, unit_id: "U03" }] } });
    expect(sections(tree).find(([name]) => name === "actions")).toEqual(["actions", true]);
    const summary = all(tree, (n) => n.tag === "details" && n.props["data-plant-hud"] === "actions").flatMap((n) => all(n.kids, (k) => k.tag === "summary"))[0];
    expect(summary && textOf(summary)).toContain("1");
  });

  it("Given the truth view shown Then the summary of its section says so; given the Worker refused it because a challenge is open Then the section is open, so the sentence that says why is not behind a fold, and nothing says it is shown", () => {
    const section = (tree: Tree) => all(tree, (n) => n.tag === "details" && n.props["data-plant-hud"] === "truth")[0];
    const aside = (tree: Tree) => all(section(tree)?.kids ?? [], (n) => n.props.class === "plant-section-aside").map(textOf);
    const shown = rail({ truth: { on: true, locked: false } });
    expect(aside(shown)).toEqual([en["plant.rail.truth.on"]]);
    const locked = rail({ truth: { on: true, locked: true } });
    expect(section(locked)?.props.open).toBe(true);
    expect(aside(locked)).toEqual([]);
    expect(having(locked, "data-truth-locked").length).toBe(1);
  });

  it("Given the key help Then both lines are in the closed section and nowhere else", () => {
    const keys = all(rail(), (n) => n.tag === "details" && n.props["data-plant-hud"] === "keys")[0];
    expect(keys && textOf(keys)).toContain(en["plant.hud.hint"]);
    expect(keys && textOf(keys)).toContain(en["plant.time.keys"]);
    expect(having(rail(), "data-i18n").filter((n) => n.props["data-i18n"] === "plant.hud.hint").length).toBe(1);
  });

  it("Given the state of the browser check Then the summary says it, so a check that failed is not behind a fold", () => {
    const check = all(rail({ check: "failed" }), (n) => n.tag === "details" && n.props["data-plant-hud"] === "check")[0];
    const summary = check && all(check.kids, (n) => n.tag === "summary")[0];
    expect(summary && having([summary], "data-check-state").map((n) => n.props["data-check-state"])).toEqual(["failed"]);
  });

  it("Given a first visit Then the offer of the tour is a line with two buttons and no heading of its own; given any other Then one button takes the tour", () => {
    const first = rail({ offer: true });
    const offer = having(first, "data-tour").filter((n) => n.props["data-tour"] === "offer");
    expect(offer.length).toBe(1);
    expect(all(offer, (n) => /^h\d$/.test(n.tag))).toEqual([]);
    expect(all(offer, (n) => n.tag === "button").length).toBe(2);
    expect(having(first, "data-tour-start")).toEqual([]);
    expect(having(rail(), "data-tour").length).toBe(0);
    expect(having(rail(), "data-tour-start").length).toBe(1);
  });

  it("Given the legend Then it has a line for each of the five colours, and its summary shows the five", () => {
    const legend = all(rail(), (n) => n.tag === "details" && n.props["data-plant-hud"] === "legend")[0];
    expect(legend).toBeDefined();
    const lines = having(legend ? legend.kids : [], "data-legend").map((n) => n.props["data-legend"]);
    expect(lines).toEqual(["pen1", "pen2", "ok", "warn", "dev"]);
    const summary = all(legend ? legend.kids : [], (n) => n.tag === "summary")[0];
    expect(having(summary ? [summary] : [], "data-swatch").map((n) => n.props["data-swatch"])).toEqual(["pen1", "pen2", "ok", "warn", "dev"]);
  });

  it("Given a closed rail Then the head stays and the sections are hidden", () => {
    const tree = rail({ open: false });
    expect(having(tree, "data-plant-clock").length).toBe(1);
    expect(having(tree, "data-sheet-toggle")[0]?.props["aria-expanded"]).toBe(false);
    expect(having(tree, "id").find((n) => n.props.id === "plant-sheet")?.props.hidden).toBe(true);
  });
});

describe("the header on the route of the plant", () => {
  const app = readFileSync(new URL("../ui/App.tsx", import.meta.url), "utf8");
  it("Given a narrow window Then a button of this route opens the explainer link, the language and the theme, and says whether they are open", () => {
    expect(app).toMatch(/route\.screen === "plant" && \(\s*<button[^>]*id="header-menu"[^>]*aria-expanded=\{menu\}[^>]*aria-controls="header-controls"/);
    expect(app).toMatch(/id="header-controls"/);
  });
});
