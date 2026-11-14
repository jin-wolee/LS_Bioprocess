import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input } from "../../src/analysis.ts";
import { readJson } from "../support/paths.ts";

// S4 batch 7b1, review finding AE-1: the window check of the policy `method_grouping` covers the whole occupancy of a run, its setup and then its service (rule R5 step 4; the F2b rule for the other policies).
// The fixture FX15d (tests/fixtures/hand/FX15d_setup_in_window_check.json, typed by hand before any run; engine/tests/fixtures.test.ts and traces.test.ts run it with the others, and the SimPy parity test reads its
// trace) has one instrument with T loaded, a changeover of 900 s and a window 33400-33900 s; S1 (method S, 300 s) queues at 32400 s. The setup and the service together, 32400-33600, meet the window; the service
// alone, 32400-32700, does not. A check of the service alone starts S1 at 32400 and runs it 33300-33600 inside the window: that mutant of `dispatchGrouped` passed every test before this fixture existed.

interface Fixture {
  cases: { case: string; inputs: L3Input; expected: { runs: unknown[]; busy_s: Record<string, number> } }[];
}
const fx = readJson<Fixture>("tests", "fixtures", "hand", "FX15d_setup_in_window_check.json").cases[0] as Fixture["cases"][number];
const out = runL3(structuredClone(fx.inputs));

describe("FX15d: the window check of method_grouping covers the setup (rule R5 step 4)", () => {
  it("Given T loaded, a changeover of 900 s, a window 33400-33900 and S1 (method S, 300 s) queued at 32400 When the queue runs Then S1 waits for the window: setup 33900-34800, run 34800-35100", () => {
    expect(out.runs).toEqual(fx.expected.runs);
    expect(out.runs.map((r) => [r.setup_s, r.start_s, r.end_s])).toEqual([[900, 34800, 35100]]);
  });

  it("Given that run Then the visit starts at the end of the window (33900), not at 32400, and the machine is busy 1200 s: the setup 900 s and the service 300 s", () => {
    const at = (type: string) => out.events.filter((e) => e.type === type).map((e) => e.t);
    expect([at("visit_started"), at("run_started"), at("visit_finished")]).toEqual([[33900], [34800], [35100]]);
    expect(35100 - 33900).toBe(fx.expected.busy_s["AN-1"]);
  });
});
