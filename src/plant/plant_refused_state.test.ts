import { describe, expect, it } from "vitest";
import type { PlantAction as Act, Response, ScenePlan } from "../protocol.ts";
import { initialPlant, needsRun, reducePlant, wantedSpec } from "./plant_state.ts";
import type { PlantAction, PlantState } from "./plant_state.ts";
import { DEFAULT_PLANT as SPEC } from "./spec.ts";

// Bugs B2 and B4 of the sweep of 2026-12-24 (docs/design/plant_ui.md sections 5.5 and 7): a request that did not stand leaves nothing behind in the page. The plan on screen is again the one the page reads
// (its epoch, its spec), and a run that failed is asked for again when the reader enters the plant again.

const hall = (architecture: string) => ({ architecture, flags_on: [], cards: [] });
const plan: ScenePlan = { schema_version: "1", seed: 1, horizon_s: 0, layout: { bays: [], analyzers: [], architectures: ["a", "c_context"] }, units: [], analyzers: [], staff: [], samples: [], marks: [], windows: [], calibrations: [], records: [hall("a")] };
const ready = (id: number, epoch: number, over: Partial<Extract<Response, { type: "plant_ready" }>> = {}): Response => ({
  type: "plant_ready", id, epoch, plan, resume_at: 0, hashes: { truth: "t", cells: { a: "c" } }, checks: { prefix_equal: null, truth_equal: null }, key: "k", ...over,
});
const run = (actions: PlantAction[], from: PlantState = initialPlant): PlantState => actions.reduce(reducePlant, from);
const FEED: Act = { kind: "add_feed", at: 291600, unit_id: "U03" };
const sample = { architecture: "c_context", flags_on: [], labelling: "x", nodes: [], edges: [] };
const truthHalls = { kind: "halls" as const, halls: [] };

const shown = run([{ type: "plant_started", id: 7, epoch: 1, spec: SPEC }, ready(7, 1)]);
const acted = run([{ type: "plant_acted", id: 8, epoch: 2, spec: { ...SPEC, actions: [FEED] }, play: false }], shown);
const refusedBy: [string, Response][] = [
  ["a refusal of the Worker", { type: "error", id: 8, epoch: 2, code: "refused", message: "m", reason: "past", index: 0 }],
  ["a check that is false", ready(8, 2, { checks: { prefix_equal: false, truth_equal: null } })],
];

describe.each(refusedBy)("an action that does not stand, by %s", (_name, answer) => {
  const after = run([answer], acted);

  it("Then a card of the plan on screen that is opened is read: its panel does not wait for ever", () => {
    const opened = run([{ type: "plant_record_started", id: 9, epoch: 1, architecture: "c_context", sample_id: "U07-D06-1" }, { type: "plant_record_view", id: 9, epoch: 1, sample }], after);
    expect(opened.record?.view).toEqual(sample);
    const refused = run([{ type: "plant_record_started", id: 9, epoch: 1, architecture: "c_context", sample_id: "U99" }, { type: "error", id: 9, epoch: 1, code: "refused", message: "no card" }], after);
    expect(refused.record?.problem?.message).toBe("no card");
  });

  it("Then the overlay of the plan on screen is answered", () => {
    const asked = run([{ type: "plant_truth_switched", on: true }, { type: "plant_truth_started", id: 10, epoch: 1, pick: { halls: true } }, { type: "plant_truth_view", id: 10, epoch: 1, view: truthHalls }], after);
    expect(asked.truth.halls?.view).toEqual(truthHalls);
  });

  it("Then a hall of the plan on screen that comes after it is merged", () => {
    expect(run([{ type: "plant_halls", id: 7, epoch: 1, records: [hall("c_context")], cells: { c_context: "d" } }], after).halls.map((h) => h.architecture)).toEqual(["c_context"]);
  });
});

describe("a run the route asked for that fails", () => {
  const LOCKED: Response = { type: "error", id: 7, epoch: 1, code: "locked", message: "this run is a challenge that has not been revealed" };
  const locked = run([LOCKED], run([{ type: "plant_started", id: 7, epoch: 1, spec: SPEC }]));

  it("Given no plan on screen Then the problem is kept and the plant has no spec, so an entry with no link asks for the default plant again", () => {
    expect(locked.problem?.code).toBe("locked");
    expect(locked.running).toBeNull();
    expect(locked.spec).toBeNull();
    expect(wantedSpec(locked, null)).toEqual(SPEC);
    expect(needsRun(locked, SPEC)).toBe(true);
  });

  it("Given a bad link (a seed the Worker refuses) Then the entry with no link that follows it does not take the seed over", () => {
    const bad = { ...SPEC, seed: 20260101 };
    const failed = run([{ type: "error", id: 7, epoch: 1, code: "invalid_spec", message: "date-shaped" }], run([{ type: "plant_started", id: 7, epoch: 1, spec: bad }]));
    expect(wantedSpec(failed, bad)).toEqual(bad);
    expect(wantedSpec(failed, null)).toEqual(SPEC);
  });

  it("Given a plan on screen Then the page is on that plan again: its spec, its epoch and its cards, with the problem of the link beside it", () => {
    const failed = run([{ type: "plant_started", id: 8, epoch: 2, spec: { ...SPEC, seed: 20260101 } }, { type: "error", id: 8, epoch: 2, code: "invalid_spec", message: "date-shaped" }], shown);
    expect(failed.ready).toBe(shown.ready);
    expect(failed.spec).toEqual(SPEC);
    expect(failed.problem?.code).toBe("invalid_spec");
    expect(needsRun(failed, SPEC)).toBe(false);
    const opened = run([{ type: "plant_record_started", id: 9, epoch: 1, architecture: "c_context", sample_id: "U07-D06-1" }, { type: "plant_record_view", id: 9, epoch: 1, sample }], failed);
    expect(opened.record?.view).toEqual(sample);
  });

  it("Given the plan on screen came after actions and a link then fails Then the reader's list is back", () => {
    const done = run([ready(8, 2, { checks: { prefix_equal: true, truth_equal: null } })], acted);
    const failed = run([{ type: "plant_started", id: 9, epoch: 3, spec: { ...SPEC, seed: 20260101 } }, { type: "error", id: 9, epoch: 3, code: "invalid_spec", message: "m" }], done);
    expect(failed.spec?.actions).toEqual([FEED]);
  });
});

describe("what the page asks for when the plant is entered", () => {
  it("Given a link Then the link's; without one the plant it has; and the default plant when it has none", () => {
    const other = { ...SPEC, seed: 3 };
    expect(wantedSpec(shown, other)).toEqual(other);
    expect(wantedSpec(acted, null).actions).toEqual([FEED]);
    expect(wantedSpec(initialPlant, null)).toEqual(SPEC);
  });
});
