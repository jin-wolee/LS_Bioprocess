import { describe, expect, it } from "vitest";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import { defaultForm } from "./form.ts";
import { READY } from "./fixture.ts";
import { Setup } from "./Setup.tsx";
import { initial } from "./state.ts";

// Audit F-17: the description of the scenario on Setup is the scenario file's English sentence (data, shown verbatim), so a Korean reader read English there. The page now says the name of the scenario in
// its own words first, by the scenario's id (`scenario.title.<id>`), and keeps the file's words after it. A scenario without an entry shows the file's words only.

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}
const isVNode = (x: unknown): x is VNode => typeof x === "object" && x !== null && "type" in x && "props" in x;
const walk = (node: unknown, found: VNode[] = []): VNode[] => {
  if (Array.isArray(node)) node.forEach((n) => walk(n, found));
  else if (isVNode(node)) {
    found.push(node);
    walk(node.props.children, found);
  }
  return found;
};
const render = (scenario: string): VNode[] => {
  const ready = { ...READY, scenarios: READY.scenarios.map((s) => ({ ...s, id: scenario })) };
  return walk(Setup({ ready, form: { ...defaultForm(READY, "default"), scenario }, setForm: () => undefined, state: initial, link: "", linkEngine: null, leftOut: [], onRun: () => undefined, onCancel: () => undefined }));
};

describe("Setup: the name of the scenario in the page's own words", () => {
  it("Given the default scenario Then its title comes before the file's description, by the id of the scenario", () => {
    const nodes = render("default");
    const title = nodes.findIndex((n) => n.props.k === "scenario.title.default");
    const file = nodes.findIndex((n) => n.props.k === "setup.scenario.description");
    expect(title).toBeGreaterThan(-1);
    expect(title).toBeLessThan(file);
  });

  it("Given a scenario the dictionary has no title for Then only the file's description is shown", () => {
    const nodes = render("synthetic_unknown_scenario");
    expect(nodes.some((n) => typeof n.props.k === "string" && n.props.k.startsWith("scenario.title."))).toBe(false);
    expect(nodes.some((n) => n.props.k === "setup.scenario.description")).toBe(true);
  });

  it("Given the Korean title of the default scenario Then it says the file's first words in Korean, typed by hand", () => {
    expect(ko["scenario.title.default" as keyof typeof ko]).toBe("평범한 화요일이자 다른 시나리오의 기준");
    expect(en["scenario.title.default" as keyof typeof en]).toBe("Ordinary Tuesday and the base of the other scenarios");
  });
});
