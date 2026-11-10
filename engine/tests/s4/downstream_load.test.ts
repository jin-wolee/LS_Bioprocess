import { describe, expect, it } from "vitest";
import { loadScenario } from "../../src/scenario.ts";
import { q, set } from "../breakout/support.ts";
import { fx12pDoc } from "../support/fx12p_scenario.ts";
import { lookup } from "../support/scenarios.ts";
import type { Json } from "../support/schemas.ts";

// S4 batch 2, rule R14 (spec 12.2), the refusals of a downstream block at load: the plan alone, with the break-out plan available. Each variant changes one input of the FX12p scenario
// (engine/tests/support/fx12p_scenario.ts: U01 and U02 each have one cycle, 0 to 120 min after the harvest; P1 takes both, formed 30 min after the last end; the sample 30 min later). Every
// refusal names the input at fault and its ledger id (A232 cycle plan, A233 pooling plan, A234 pool sample delay, A200 whole minutes, A230 and A231 the pool truth map).

const min = (value: number, ref: string): Json => q(value, "min", ref);
const cycle = (start: number, end: number): Json => ({ start: min(start, "A232"), end: min(end, "A232") });
const refusal = (doc: Json): string => {
  try {
    loadScenario(doc, lookup);
  } catch (e) {
    return (e as Error).message;
  }
  return "accepted";
};
const withPlan = (cycles: Json[], pools: Json[]): Json =>
  set(set(fx12pDoc(), "downstream.cycle_plan", [{ unit_id: "U01", cycles }, { unit_id: "U02", cycles: [cycle(0, 120)] }]), "downstream.pooling_plan", pools);
const pool = (pool_id: string, cycles: string[]): Json => ({ pool_id, cycles, formed_after: min(30, "A233") });

describe("R14: the downstream block of FX12p loads", () => {
  it("Given the scenario of FX12p Then the loader accepts it", () => {
    expect(refusal(fx12pDoc())).toBe("accepted");
  });

  it("Given two cycles of U01 that touch (0 to 120 and 120 to 240 min), both in P1 Then it is accepted: touching cycles do not overlap", () => {
    expect(refusal(withPlan([cycle(0, 120), cycle(120, 240)], [pool("P1", ["C-B-U01-1", "C-B-U01-2", "C-B-U02-1"])]))).toBe("accepted");
  });
});

describe("R14: the inputs without a default (A232, A233, A234)", () => {
  it.each([["cycle_plan", "A232"], ["pooling_plan", "A233"], ["pool_sample_delay", "A234"]])("Given a downstream block without %s Then it is refused naming it and %s", (input, ref) => {
    expect(refusal(set(fx12pDoc(), `downstream.${input}`, undefined))).toMatch(new RegExp(`downstream needs the input ${input} \\(${ref}`));
  });

  it.each([["pool_titer_g_per_l", "A230"], ["pool_sec_hmw_pct", "A231"]])("Given a downstream block and no setting %s Then it is refused naming the setting and %s (the pool truth map of rule R4)", (name, ref) => {
    expect(refusal(set(fx12pDoc(), `settings.${name}`, undefined))).toMatch(new RegExp(`downstream needs the setting ${name} \\(${ref}`));
  });
});

describe("R14: the cycle plan (A232)", () => {
  it("Given a harvest named for a unit that the run does not have (U09) Then it is refused", () => {
    expect(refusal(set(fx12pDoc(), "downstream.cycle_plan.0.unit_id", "U09"))).toMatch(/cycle_plan names U09, which is not a unit of the run \(A232\)/);
  });

  it("Given a harvest named for U03, which the break-out plan stops at 353 h Then it is refused: a stopped unit is never harvested", () => {
    const doc = set(fx12pDoc(), "downstream.cycle_plan.0.unit_id", "U03");
    expect(refusal(set(doc, "downstream.pooling_plan.0.cycles", ["C-B-U03-1", "C-B-U02-1"]))).toMatch(/cycle_plan names U03, which the break-out plan stops at 353 h.*A232/);
  });

  it("Given a harvest named twice Then it is refused: a batch has one harvest", () => {
    expect(refusal(set(fx12pDoc(), "downstream.cycle_plan.1.unit_id", "U01"))).toMatch(/cycle_plan names U01 twice.*A232/);
  });

  it("Given no cycle for the harvest of U01 Then it is refused", () => {
    expect(refusal(withPlan([], [pool("P1", ["C-B-U02-1"])]))).toMatch(/cycle_plan has no cycle for U01 \(A232\)/);
  });

  it.each([[120, 60], [60, 60]])("Given a cycle from %i to %i min Then it is refused: its end is not after its start", (start, end) => {
    expect(refusal(withPlan([cycle(start, end)], [pool("P1", ["C-B-U01-1", "C-B-U02-1"])]))).toMatch(new RegExp(`cycle_plan U01 cycle 1 ends at ${end} min, not after its start at ${start} min \\(A232\\)`));
  });

  it("Given two cycles of U01 that overlap (0 to 120 and 60 to 180 min) Then it is refused", () => {
    expect(refusal(withPlan([cycle(0, 120), cycle(60, 180)], [pool("P1", ["C-B-U01-1", "C-B-U01-2", "C-B-U02-1"])]))).toMatch(/cycle_plan U01 cycles 1 and 2 overlap \(A232\)/);
  });

  it("Given a cycle that starts before the harvest (an offset of -10 min) Then it is refused: an item comes after the one it is made from (data_model 17.4, K10)", () => {
    expect(refusal(withPlan([cycle(-10, 120)], [pool("P1", ["C-B-U01-1", "C-B-U02-1"])]))).toMatch(/cycle_plan U01 cycle 1 start -10 min must not be negative \(A232\)/);
  });
});

describe("R14: the pooling plan (A233)", () => {
  it("Given C-B-U02-1 in two pools Then it is refused", () => {
    expect(refusal(withPlan([cycle(0, 120)], [pool("P1", ["C-B-U01-1", "C-B-U02-1"]), pool("P2", ["C-B-U02-1"])]))).toMatch(/C-B-U02-1 is in the pools P1 and P2.*A233/);
  });

  it("Given C-B-U02-1 in no pool Then it is refused", () => {
    expect(refusal(withPlan([cycle(0, 120)], [pool("P1", ["C-B-U01-1"])]))).toMatch(/C-B-U02-1 is in no pool.*A233/);
  });

  it("Given a pool with no member Then it is refused", () => {
    expect(refusal(withPlan([cycle(0, 120)], [pool("P1", ["C-B-U01-1", "C-B-U02-1"]), pool("P2", [])]))).toMatch(/pooling_plan P2 has no member cycle \(A233\)/);
  });

  it("Given a pool that names a cycle the cycle plan does not have Then it is refused", () => {
    expect(refusal(withPlan([cycle(0, 120)], [pool("P1", ["C-B-U01-1", "C-B-U02-1", "C-B-U01-2"])]))).toMatch(/pooling_plan P1 names C-B-U01-2, which the cycle plan does not have \(A232, A233\)/);
  });

  it("Given a pool id twice Then it is refused", () => {
    expect(refusal(withPlan([cycle(0, 120)], [pool("P1", ["C-B-U01-1"]), pool("P1", ["C-B-U02-1"])]))).toMatch(/pooling_plan names the pool P1 twice \(A233\)/);
  });
});

describe("R14: whole minutes (A200)", () => {
  it.each([
    ["downstream.cycle_plan.0.cycles.0.end", min(120.5, "A232"), /cycle_plan U01 cycle 1 end 120.5 min is not a whole minute \(A200\)/],
    ["downstream.pooling_plan.0.formed_after", min(30.5, "A233"), /pooling_plan P1 formed_after 30.5 min is not a whole minute \(A200\)/],
    ["downstream.pool_sample_delay", min(30.5, "A234"), /pool_sample_delay 30.5 min is not a whole minute \(A200\)/],
  ])("Given %s off a whole minute Then it is refused", (path, value, pattern) => {
    expect(refusal(set(fx12pDoc(), path as string, value))).toMatch(pattern as RegExp);
  });

  it("Given an offset in hours Then it is refused: the engine expects min", () => {
    expect(refusal(set(fx12pDoc(), "downstream.pool_sample_delay", q(0.5, "h", "A234")))).toMatch(/pool_sample_delay has unit h, the engine expects min \(A234\)/);
  });
});

describe("R14: the fleet and the raw layer (spec 4.5.3)", () => {
  it("Given a downstream block and no listed analyzer profile with a stage that applies to pool (the all-in-one beside hplc) Then it is refused", () => {
    const doc = set(fx12pDoc(), "analyzer_profiles", ["allinone_atline", "hplc"]);
    expect(refusal(doc)).toMatch(/downstream block needs an analyzer profile with a stage that applies to pool.*R14/);
  });

  it("Given raw_layer and a downstream block Then it is refused: the raw layer maps an instrument to one stage and has no template for sec_hmw", () => {
    const doc = fx12pDoc();
    doc.raw_layer = true;
    doc.calendar_anchor = "2030-01-07";
    (doc.settings as Json).device_zone_h = q(0, "h", "A161");
    expect(refusal(doc)).toBe("scenario fx12p: raw_layer cannot be combined with a downstream block: the raw layer maps an instrument to one stage and has no template for sec_hmw (spec section 12.2, rule R14)");
  });
});
