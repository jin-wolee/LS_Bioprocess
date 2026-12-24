import { describe, expect, it } from "vitest";
import { finishesAt, openedAt } from "../../../src/plant/window_moved.ts";
import type { ScenePlan } from "../../../src/protocol.ts";
import type { Action } from "../../src/experiments/assembly/lab/actions.ts";
import { planOf, truthOf } from "../../src/experiments/assembly/lab/plant.ts";
import { labData } from "../support/lab_data.ts";

// What the page says of an analyzer taken down during a run (docs/design/plant_ui.md section 5.3) against what the Worker does: over the instants of analyzer_down_now.test.ts, the instant the form names before the
// action is sent (read off the plan on screen) is the opening of the window in the plan that comes back, and the reader's list says it for those actions and for no other.

const data = labData();
const run = { schema_version: "1" as const, scenario: "default", settings: {}, architectures: ["a_manual"], seeds: [1] };
const plan = (actions: Action[]): ScenePlan => {
  const made = truthOf(data, { run, seed: 1, actions });
  if (!made.ok) throw new Error(made.message);
  return planOf(data, made.truth, []) as ScenePlan;
};
const INSTANTS = [379_020, 379_500, 379_920, 380_340, 380_760, 381_180, 381_600];
const CASES = INSTANTS.flatMap((at) => ["AN-1", "AN-2"].map((analyzer) => ({ kind: "analyzer_down" as const, at, analyzer, from: at, length_min: 60 })));

describe("the words and the Worker", () => {
  const before = plan([]);

  it("Given the fourteen instants Then the words are said for most of them and not for all, or this file says nothing", () => {
    const said = CASES.filter((a) => finishesAt(before, a) !== null).length;
    expect(said).toBeGreaterThan(7);
    expect(finishesAt(before, { ...CASES[0] as (typeof CASES)[number], from: 379_020 + 5 * 3600 })).toBeNull();
  });

  it.each(CASES)("Given $analyzer taken down at $at s Then the instant the form names is the one its window opens at", (action) => {
    const after = plan([action]);
    expect(openedAt(after, action)).toBe(finishesAt(before, action));
  });
});
