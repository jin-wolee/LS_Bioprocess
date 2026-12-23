import { describe, expect, it, vi } from "vitest";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import type { ScenePlan } from "../protocol.ts";
import type { Playback } from "./playback.ts";
import { TimeBar } from "./TimeBar.tsx";

// The scrubber of the time bar says what it is (docs/design/plant_ui.md section 4.2, "As built in S5 R3"): a visible name that is also its accessible name, the current clock reading beside it, a day label
// under the start, the end and every seventh day (the start names the unit, the others are the numbers of the days), and one sentence (in the tooltip and as the slider's description) that the run is computed in advance to its horizon and that playback stops at the end.
// The tree is walked as elements (no DOM): the language is fixed by replacing the context hook, the clock by replacing `usePlayback`, and function components (T, Label, ClockReading) are called to see
// what they draw. 721,579 s is day 8 08:26 (8 days = 691,200 s, then 30,379 s = 8 h 26 min 19 s); the scrubber keeps whole minutes, so it reads 721,560 s.
const page = vi.hoisted(() => ({ lang: "en" as "en" | "ko" }));
vi.mock("preact/hooks", async (importOriginal) => ({ ...(await importOriginal<typeof import("preact/hooks")>()), useContext: () => page.lang }));
vi.mock("./usePlayback.ts", () => ({ usePlayback: (_playback: unknown, select: (clock: { t: number; speed: number; playing: boolean }) => unknown) => select({ t: 721579, speed: 120, playing: false }) }));

interface Host {
  type: string;
  props: Record<string, unknown>;
  text: string;
}
const isVNode = (x: unknown): x is { type: unknown; props: Record<string, unknown> } => typeof x === "object" && x !== null && "type" in x && "props" in x;
/** Every host element of the tree in order, with its text; a function component is called. */
const hosts = (node: unknown, found: Host[] = []): string => {
  if (Array.isArray(node)) return node.map((n) => hosts(n, found)).join("");
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!isVNode(node)) return "";
  if (typeof node.type === "function") return hosts((node.type as (props: Record<string, unknown>) => unknown)(node.props), found);
  const at = found.length;
  found.push({ type: String(node.type), props: node.props, text: "" });
  const text = hosts(node.props.children, found);
  (found[at] as Host).text = text;
  return text;
};
const barOf = (lang: "en" | "ko", days = 21): Host[] => {
  page.lang = lang;
  const found: Host[] = [];
  hosts(TimeBar({ plan: { horizon_s: days * 86400 } as ScenePlan, playback: {} as Playback }), found);
  page.lang = "en";
  return found;
};
const withClass = (hs: Host[], cls: string): Host[] => hs.filter((h) => String(h.props.class ?? "").split(" ").includes(cls));
const slider = (hs: Host[]): Host => hs.find((h) => h.type === "input" && h.props.type === "range") as Host;

describe("the scrubber says what it is", () => {
  it("Given the English bar Then a visible label named Run time is the accessible name of the slider (no second aria-label)", () => {
    const hs = barOf("en");
    const input = slider(hs);
    const label = hs.find((h) => h.type === "label" && h.props.for === input.props.id);
    expect(input.props.id).toBeTruthy();
    expect(label?.text).toBe("Run time");
    expect(en["plant.time.scrub"]).toBe("Run time");
    expect(input.props["aria-label"]).toBeUndefined();
    expect(input.props["aria-labelledby"]).toBeUndefined();
  });

  it("Given the Korean bar Then the label is the Korean name", () => {
    const hs = barOf("ko");
    expect(hs.find((h) => h.type === "label" && h.props.for === slider(hs).props.id)?.text).toBe(ko["plant.time.scrub"]);
    expect(ko["plant.time.scrub"]).toBe("실행 시점");
  });

  it("Given the clock at day 8 08:26 Then the reading stands beside the slider and is its spoken value", () => {
    const hs = barOf("en");
    expect(withClass(hs, "plant-scrub-reading").map((h) => h.text)).toEqual(["day 8 08:26"]);
    expect(slider(hs).props["aria-valuetext"]).toBe("day 8 08:26");
    const ko_ = barOf("ko");
    expect(withClass(ko_, "plant-scrub-reading").map((h) => h.text)).toEqual(["8일째 08:26"]);
    expect(slider(ko_).props["aria-valuetext"]).toBe("8일째 08:26");
  });

  it("Given a run of 21 days Then the labels read day 0, 7, 14 and 21 (the first names the unit), each under its own tick, in both languages", () => {
    const labels = withClass(barOf("en"), "plant-tick-label");
    expect(labels.map((h) => h.text)).toEqual(["day 0", "7", "14", "21"]);
    const lefts = labels.map((h) => parseFloat((h.props.style as { left: string }).left)); // a third and two thirds of the run, as percentages
    [0, 100 / 3, 200 / 3, 100].forEach((want, i) => expect(lefts[i]).toBeCloseTo(want, 6));
    expect(labels.map((h) => h.props["data-edge"])).toEqual(["start", "mid", "mid", "end"]);
    expect(withClass(barOf("ko"), "plant-tick-label").map((h) => h.text)).toEqual(["0일", "7", "14", "21"]);
  });

  it("Given a run of 29 days Then the labels follow its horizon and are not those of the 21 days", () => {
    expect(withClass(barOf("en", 29), "plant-tick-label").map((h) => h.text)).toEqual(["day 0", "7", "14", "21", "29"]);
  });

  it("Given the bar Then a tick stands at every day boundary inside the run, as before (20 for 21 days), and the labels are no tick", () => {
    expect(withClass(barOf("en"), "plant-tick").length).toBe(20);
  });

  it("Given the bar Then one sentence says the run is computed in advance to its end and that playback stops there, as the tooltip and as the description of the slider", () => {
    const hs = barOf("en");
    const note = en["plant.time.note"];
    expect(note).toMatch(/in advance/);
    expect(note).toMatch(/stops/);
    expect(hs.find((h) => h.props.title === note)).toBeDefined();
    const described = hs.find((h) => h.props.id === slider(hs).props["aria-describedby"]);
    expect(described?.text).toBe(note);
    expect(barOf("ko").find((h) => h.props.title === ko["plant.time.note"])).toBeDefined();
  });

  it("Given the bar Then the keys are not in it: they are a section of the rail (section 13.2; rail.test.ts)", () => {
    expect(barOf("en").some((h) => h.text.includes(en["plant.time.keys"]))).toBe(false);
  });
});
