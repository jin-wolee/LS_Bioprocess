import { beforeAll, describe, expect, it } from "vitest";
import { investigateBreakoutSeed } from "../../src/experiments/assembly/breakout.ts";
import type { BreakoutCase, BreakoutSeedRun } from "../../src/experiments/assembly/breakout.ts";
import { loadScenario } from "../../src/scenario.ts";
import { q, set } from "../breakout/support.ts";
import { readJson } from "../support/paths.ts";
import { lookup } from "../support/scenarios.ts";
import type { Json } from "../support/schemas.ts";
import { loadSc12 } from "../support/sc12.ts";

// S5 batch 2, review finding 8 (spec 11.6, 12.2 rule R11, 12.7 C51): a harvest is in hand "until its last cycle starts", and a hold placed after that start is not containment. The recorded side reads the start of a
// cycle only from its row, written at the elution, so it can place a hold on a harvest whose last cycle has begun and not ended; the evaluator counts it only when it falls before the TRUE last-cycle start.
// Hand-typed after FX12p (engine/tests/support/fx12p_scenario.ts): U01 is harvested at 344 h, U03 signals at 351 h, the decision D is 353 h. Cycle of U01 moved to an offset of 8 h (start 352 h, end 354 h):
// at the signal the harvest is in hand (the last cycle starts at 352 h, after 351 h), the hold at D = 353 h falls after that start, so the harvest is NOT contained (0 of 1). With the offset at 10 h (start 354 h,
// end 356 h) the hold at 353 h is before the start: contained 1 of 1, after d1 = 7200 s; with the offset at 9 h (start 353 h) the hold falls at the start itself and is late (in hand "until its last cycle starts").

const CONFIG = readJson("data", "scenarios", "experiments", "sc12.json");
const SEED = 9013;

/** The case `pool` of SC12 with the cycle of U01 at the given offsets from its harvest, in minutes. */
const withCycle = (start_min: number, end_min: number, base: BreakoutCase): BreakoutCase => {
  const doc = readJson<Json>("data", "scenarios", "sc12_pool.json");
  const plan = (doc.downstream as { cycle_plan: Json[] }).cycle_plan;
  const moved = set(doc, "downstream.cycle_plan", plan.map((p) => (p.unit_id === "U01" ? { ...p, cycles: [{ start: q(start_min, "min", "A232"), end: q(end_min, "min", "A232") }] } : p)));
  return { ...base, scenario: loadScenario(moved, lookup) };
};

let base: BreakoutCase;
let input: ReturnType<typeof loadSc12>["input"];
const cellOf = (run: BreakoutSeedRun, id: string) => run.outcome.cells[run.outcome.cells.map((c) => c.architecture).indexOf(id)];
const harvestOf = async (start_min: number, end_min: number) => {
  const run = await investigateBreakoutSeed(withCycle(start_min, end_min, base), SEED, { staff: input.staff, evaluation: input.evaluation, architectures: input.architectures }, { timing: "next_shift_start", reject_also: [] });
  const c = cellOf(run, "c_context")?.containment.harvest;
  return { run, num: c?.contained.num, den: c?.contained.den, held: (run.investigations[run.outcome.cells.map((x) => x.architecture).indexOf("c_context")]?.dataset.quality_hold ?? []).filter((h) => h.target_kind === "harvest").map((h) => [h.target_id, h.placed_at]) };
};

beforeAll(() => {
  const loaded = loadSc12(CONFIG, ["pool"]);
  input = loaded.input;
  base = loaded.input.cases[0] as BreakoutCase;
});

describe("S5 review 8: a hold on a harvest contains it only before its true last-cycle start", () => {
  it("Given the last cycle of U01 starts at 352 h, after the signal (351 h) and before the decision (353 h) When C holds the harvest at 353 h Then the hold is placed and the harvest is not contained: 0 of 1", async () => {
    const r = await harvestOf(480, 600);
    expect(r.held).toEqual([["H-B-U01", 353 * 3600]]);
    expect([r.num, r.den]).toEqual([0, 1]);
  }, 120_000);

  it("Given the last cycle of U01 starts at 353 h, the very instant of the hold When C holds the harvest at 353 h Then it is not contained: a harvest is in hand until its last cycle starts, so a hold at that instant is late", async () => {
    const r = await harvestOf(540, 660);
    expect(r.held).toEqual([["H-B-U01", 353 * 3600]]);
    expect([r.num, r.den]).toEqual([0, 1]);
  }, 120_000);

  it("Given the last cycle of U01 starts at 354 h, after the decision When C holds the harvest at 353 h Then the harvest is contained: 1 of 1, after d1 (7200 s)", async () => {
    const r = await harvestOf(600, 720);
    expect(r.held).toEqual([["H-B-U01", 353 * 3600]]);
    expect([r.num, r.den]).toEqual([1, 1]);
    expect(cellOf(r.run, "c_context")?.containment.harvest.median_s).toBe(7200);
  }, 120_000);
});
