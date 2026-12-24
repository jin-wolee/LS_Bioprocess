import { describe, expect, it, vi } from "vitest";
import type { Request, ScenePlan, TruthOverlay } from "../protocol.ts";
import { initial } from "../ui/state.ts";
import type { State } from "../ui/state.ts";
import { usePlant } from "../ui/usePlant.ts";
import { expand, having } from "../ui/vnode_tree.ts";
import { handPlan, indexOf } from "./fixture.ts";
import { initialPlant, reactorOf, reducePlant } from "./plant_state.ts";
import type { PlantAction, PlantState } from "./plant_state.ts";
import type { PlantAsk } from "./spec.ts";
import { TrailFactsList } from "./TrailSection.tsx";

// The reader's switch and what the reactor held (docs/design/plant_ui.md section 15.2): with the switch off the page sends no request `{ reactor_of }`, whoever asks for one, and shows no row, whatever it still holds;
// while a challenge is open on the run the Worker's refusal leaves no row either (the refusal itself is worker_truth.test.ts's and reactor_at.test.ts's). The hooks are replaced, so `usePlant` is called as a function.

vi.mock("preact/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("preact/hooks")>()),
  useContext: () => "en", useMemo: (make: () => unknown) => make(), useRef: (first: unknown) => ({ current: first }), useEffect: () => undefined,
}));

const ID = "U01-D00-1"; // of the hand plan: drawn at 2000 s, its run from 2700 s
const SPEC: PlantAsk = { run: { schema_version: "1", scenario: "default", settings: {}, architectures: ["a_manual"], seeds: [1] }, seed: 1, actions: [] };
const plan: ScenePlan = handPlan();
const view: TruthOverlay = { kind: "reactor", sample_id: ID, values: [{ analyte: "glucose", unit: "g/L", at_draw: 4, at_run: 6 }] };
const run = (actions: PlantAction[], from: PlantState = initialPlant): PlantState => actions.reduce(reducePlant, from);
const off = run([
  { type: "plant_started", id: 7, epoch: 1, spec: SPEC },
  { type: "plant_ready", id: 7, epoch: 1, plan, resume_at: 0, hashes: { truth: "t", cells: { a_manual: "c" } }, checks: { prefix_equal: null, truth_equal: null }, key: "k" },
]);
const on = run([{ type: "plant_truth_switched", on: true }], off);
const asked = run([{ type: "plant_truth_started", id: 30, epoch: 1, pick: { reactor_of: ID } }], on);
const answered = run([{ type: "plant_truth_view", id: 30, epoch: 1, view }], asked);

/** What the page sends when the route asks about the sample in a state of the plant. */
const sent = (plant: PlantState): Request[] => {
  const out: Request[] = [];
  const state: State = { ...initial, plant };
  usePlant({ send: (r) => out.push(r), state, dispatch: () => undefined, route: { screen: "plant", query: "" }, known: null, take: () => 40 }).askReactor(ID);
  return out;
};
const rows = (plant: PlantState): number => having(expand(TrailFactsList({ plan, sample: indexOf(plan, ID), t: 9000, evaluation: [], reactor: reactorOf(plant.truth, ID) })), "data-reactor-row").length;

describe("the request", () => {
  it("Given the switch off Then the page sends nothing, before the switch was ever pressed and after it was turned off again", () => {
    expect(sent(off)).toEqual([]);
    expect(sent(run([{ type: "plant_truth_switched", on: false }], answered))).toEqual([]);
  });
  it("Given the switch on Then it sends the one request, with the epoch of the plan on screen", () => {
    expect(sent(on)).toEqual([{ type: "plant_truth", id: 40, epoch: 1, pick: { reactor_of: ID } }]);
  });
  it("Given the switch on and no plan yet Then it sends nothing", () => {
    expect(sent(run([{ type: "plant_truth_switched", on: true }]))).toEqual([]);
  });
});

describe("the rows", () => {
  it("Given the answer and the switch on Then the row is there", () => {
    expect(rows(answered)).toBe(1);
  });
  it("Given the switch off Then no row is there, not even of an answer the page still held", () => {
    expect(rows(run([{ type: "plant_truth_switched", on: false }], answered))).toBe(0);
    expect(rows({ ...answered, truth: { ...answered.truth, on: false } })).toBe(0);
  });
  it("Given a challenge started on the run, or a refusal of the request Then no row is there", () => {
    const halls = run([{ type: "plant_truth_started", id: 29, epoch: 1, pick: { halls: true } }], answered);
    expect(rows(run([{ type: "plant_run_locked", key: "k" }], halls))).toBe(0);
    expect(rows(run([{ type: "error", id: 30, epoch: 1, code: "locked", message: "a challenge is open" }], asked))).toBe(0);
  });
  it("Given the answer of another sample Then it is not shown for this one", () => {
    expect(reactorOf(answered.truth, "U02-D00-1")).toBeNull();
    expect(reactorOf(answered.truth, null)).toBeNull();
  });
});
