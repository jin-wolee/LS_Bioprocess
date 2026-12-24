import { describe, expect, it } from "vitest";
import type { Response, ScenePlan, TruthOverlay } from "../protocol.ts";
import { initialPlant, reducePlant } from "./plant_state.ts";
import type { PlantAction, PlantState } from "./plant_state.ts";
import type { PlantAsk } from "./spec.ts";

// The slot of the pick `{ reactor_of }` (docs/design/plant_ui.md section 15.2): what the reactor of the followed sample held. It follows the rules of the other slots of the overlay: nothing is held while the switch
// is off, only the answer of its own request is kept, an error about it is not the plant's, a challenge started on the run closes it, and a new plan drops it.

const SPEC: PlantAsk = { run: { schema_version: "1", scenario: "default", settings: {}, architectures: ["a_manual"], seeds: [1] }, seed: 1, actions: [] };
const plan: ScenePlan = { schema_version: "1", seed: 1, horizon_s: 0, layout: { bays: [], analyzers: [], architectures: ["a_manual"] }, units: [], analyzers: [], staff: [], samples: [], marks: [], windows: [], calibrations: [], records: [] };
const ready = (id: number, epoch: number): Extract<Response, { type: "plant_ready" }> => ({
  type: "plant_ready", id, epoch, plan, resume_at: 0, hashes: { truth: `t${epoch}`, cells: { a_manual: `c${epoch}` } }, checks: { prefix_equal: null, truth_equal: null }, key: "k",
});
const view: TruthOverlay = { kind: "reactor", sample_id: "U01-D01-1", values: [{ analyte: "glucose", unit: "g/L", at_draw: 4, at_run: 6 }] };
const run = (actions: PlantAction[], from: PlantState = initialPlant): PlantState => actions.reduce(reducePlant, from);
const on = run([{ type: "plant_started", id: 7, epoch: 1, spec: SPEC }, ready(7, 1), { type: "plant_truth_switched", on: true }]);
const asked = run([{ type: "plant_truth_started", id: 30, epoch: 1, pick: { reactor_of: "U01-D01-1" } }], on);
const answer = (id: number, epoch: number): PlantAction => ({ type: "plant_truth_view", id, epoch, view });
const answered = run([answer(30, 1)], asked);

describe("the slot of the reactor of the followed sample", () => {
  it("Given the request Then the slot holds its sample and no answer, and the slot of the record panel is not touched", () => {
    expect(on.truth.reactor).toBeUndefined();
    expect(asked.truth.reactor).toEqual({ id: 30, epoch: 1, sample_id: "U01-D01-1", view: null, problem: null });
    expect(asked.truth.sample).toBeNull();
  });
  it("Given the answer of that request Then it is kept; given another id or another epoch Then it is not", () => {
    expect(answered.truth.reactor?.view).toEqual(view);
    expect(run([answer(31, 1)], asked)).toEqual(asked);
    expect(run([answer(30, 0)], asked)).toEqual(asked);
  });
  it("Given the switch turned off Then the answer is dropped, and a late one is not kept", () => {
    const off = run([{ type: "plant_truth_switched", on: false }], answered);
    expect(off.truth.reactor?.view).toBeNull();
    expect(run([answer(30, 1)], off).truth.reactor?.view).toBeNull();
  });
  it("Given a refusal of the request Then it is the slot's problem and not the plant's", () => {
    const refused = run([{ type: "error", id: 30, epoch: 1, code: "locked", message: "a challenge is open" }], asked);
    expect(refused.truth.reactor?.problem?.code).toBe("locked");
    expect(refused.problem).toBeNull();
  });
  it("Given a challenge started on the run Then the values are gone and a late answer is not kept", () => {
    const halls = run([{ type: "plant_truth_started", id: 29, epoch: 1, pick: { halls: true } }], answered);
    const locked = run([{ type: "plant_run_locked", key: "k" }], halls);
    expect(locked.truth.reactor).toMatchObject({ view: null, problem: { code: "locked" }, closed: true });
    expect(run([answer(30, 1)], locked).truth.reactor?.view).toBeNull();
  });
  it("Given a new plan (an operator action) Then the values of the old one are gone and the switch stays on", () => {
    const next = run([{ type: "plant_acted", id: 8, epoch: 2, spec: SPEC, play: false }, ready(8, 2)], answered);
    expect(next.truth.on).toBe(true);
    expect(next.truth.reactor ?? null).toBeNull();
  });
});
