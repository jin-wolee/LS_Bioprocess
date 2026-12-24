import { describe, expect, it, vi } from "vitest";
import type { PlantAction, PlantSpec, Response, ResultFooter } from "../protocol.ts";
import { FooterInputs } from "../ui/ResultBlock.tsx";
import { expand, having, textOf } from "../ui/vnode_tree.ts";
import { ActionList } from "./ActionList.tsx";
import { ActionForm } from "./ActionForm.tsx";
import { handPlan } from "./fixture.ts";
import { initialPlant, reducePlant } from "./plant_state.ts";
import type { PlantState } from "./plant_state.ts";
import type { Playback } from "./playback.ts";
import { DEFAULT_PLANT } from "./spec.ts";
import { finishesAt, openedAt, windowHere } from "./window_moved.ts";

// An analyzer taken down while it is measuring finishes its run first (docs/design/plant_ui.md section 5.3): what the page says of it. In the hand plan AN-1 runs U01-D00-3 from 3700 s to 3970 s; AN-2 has
// U02-D00-3 in its setup from 11,700 s and in its run from 11,820 s to 12,090 s, and a maintenance window from 2000 s. Results over many seeds writes the window at the instant entered (lab_ui.md section 22, item 9).

vi.mock("preact/hooks", async (importOriginal) => ({ ...(await importOriginal<typeof import("preact/hooks")>()), useContext: () => "en", useRef: (first: unknown) => ({ current: first }), useEffect: () => undefined }));

type Down = Extract<PlantAction, { kind: "analyzer_down" }>;
const down = (analyzer: string, at: number, from = at): Down => ({ kind: "analyzer_down", at, analyzer, from, length_min: 20 });
const plan = handPlan();

describe("before the action is sent: when the analyzer will have finished", () => {
  it.each([
    ["in a run", down("AN-1", 3720), 3970], ["in the setup of a run", down("AN-2", 11_750), 12_090], ["in a run that is over before the window starts", down("AN-1", 3720, 3970), null],
    ["at the second a run starts", down("AN-1", 3700), null], ["with the other analyzer in a run", down("AN-2", 3720), null], ["with nothing in progress", down("AN-1", 6000), null],
  ] as const)("Given the action %s", (_name, action, expected) => {
    expect(finishesAt(plan, action)).toBe(expected);
  });
});

describe("after the answer: when the window opened", () => {
  it("Given a window later than the instant entered Then its opening; given one at that instant, or none, nothing", () => {
    expect(openedAt(plan, down("AN-2", 1900))).toBe(2000);
    expect(openedAt(plan, down("AN-2", 2000))).toBeNull();
    expect(openedAt(plan, down("AN-1", 1900))).toBeNull();
  });
});

const texts = (drawn: unknown, attribute: string): string[] => having(expand(drawn), attribute).map(textOf);
const playback = { get: () => ({ t: 0, playing: false }) } as unknown as Playback;
const spec = (actions: PlantAction[]): PlantSpec => ({ ...DEFAULT_PLANT, actions });

describe("where the action is confirmed and in the reader's list", () => {
  const form = (analyzer: string, at: number) =>
    ActionForm({
      kind: "analyzer_down", plan, flags: [], halls: [], fields: { analyzer, day: "0", time: `01:0${Math.floor(at / 60) % 10}`, length: "20" }, at, now: at, bay: null, busy: false, refusal: null,
      set: () => undefined, onSubmit: () => undefined, onClose: () => undefined, word: (k) => k,
    });

  it("Given the form on an analyzer that is measuring Then it says that the run is finished first and when the analyzer goes down; on one that is not, nothing", () => {
    // 01:02 is 3720 s; the run ends at 3970 s, 01:06
    expect(texts(form("AN-1", 3720), "data-act-finishes")).toEqual(["AN-1 finishes the run in progress and goes down at day 0 01:06."]);
    expect(texts(form("AN-2", 3720), "data-act-finishes")).toEqual([]);
  });

  it("Given the list Then the action whose window opened later says so; while the run is recomputed, the plan is the one before it and nothing is said", () => {
    const list = (busy: boolean) => ActionList({ plan, spec: spec([down("AN-2", 1900), down("AN-1", 6000)]), playback, busy, onAct: () => undefined });
    expect(texts(list(false), "data-act-finishes")).toEqual(["AN-2 finishes the run in progress and goes down at day 0 00:33."]);
    expect(texts(list(true), "data-act-finishes")).toEqual([]);
  });
});

describe("Results beside the actions it was handed", () => {
  const actions = [down("AN-2", 1900), down("AN-1", 6000)];
  const ready: Response = { type: "plant_ready", id: 1, epoch: 1, plan, resume_at: 0, hashes: { truth: "t", cells: {} }, checks: { prefix_equal: null, truth_equal: null }, key: "k" };
  const on = (s: PlantSpec): PlantState => [{ type: "plant_started" as const, id: 1, epoch: 1, spec: s }, ready].reduce(reducePlant, initialPlant);
  const footer = (scenario: string): ResultFooter => ({ kind: "simulation_result", scenario, seeds: [1, 2], engine_version: "9.9.9", architectures: ["a_manual"], inputs: [], check: "identical", actions });
  const said = (plant: PlantState, scenario = "default"): string[] =>
    having(expand(FooterInputs({ footer: footer(scenario), plant })), "data-window-note").map((n) => `${String(n.props["data-window-note"])}: ${textOf(n)}`);

  it("Given the plant moved a window Then Results says that it applied the action at the instant entered and that its truth at that seed is not the plant's; of the other window it says nothing", () => {
    expect(said(on(spec(actions)))).toEqual([
      "moved: In the plant AN-2 finished the run in progress first and went down at day 0 00:33. This result applies the action at the instant entered, day 0 00:31, and not after that run, so its truth differs from the plant's at seed 1.",
    ]);
  });

  it("Given a plant that does not hold the action, or another scenario, or no plant (a reload, a copied link) Then what the plant did is not known, and Results says what would differ", () => {
    const unknown = "unknown: This result applies the action at the instant entered. The plant lets an analyzer finish a run in progress first, so at a seed where it was measuring then, the truth here differs from the plant's.";
    expect(said(initialPlant)).toEqual([unknown, unknown]);
    expect(said(on(spec([])))).toEqual([unknown, unknown]);
    expect(said(on(spec(actions)), "sc03_feed_in_gap")).toEqual([unknown, unknown]);
  });

  it("Given an action of another kind Then there is nothing to say of a window", () => {
    expect(windowHere(on(spec(actions)), "default", { kind: "add_feed", at: 1900, unit_id: "U01" })).toBeNull();
  });
});
