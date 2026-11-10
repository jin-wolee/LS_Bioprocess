import { describe, expect, it } from "vitest";
import { loadScenario } from "../../src/scenario.ts";
import { fx12pAllSilent, fx12pDoc, fx12pEarlyConsumption } from "../support/fx12p_scenario.ts";
import { lookup } from "../support/scenarios.ts";
import { makeAjv, ledgerIds, refsOf, rejected } from "../support/schemas.ts";

// S4 batch 1, SC12 pool variant (spec 12.4 FX12p, "Truth" and the loader cells; rule R13, decision D5): the scenario of FX12p has a unit (U01) that consumes the contaminated lot less than one lag before
// its scheduled harvest, so its signal would fall after its end. The loader refused such a scenario before R13 (engine/src/breakout/plan.ts: the stop is at or after the end). The scenario inputs are written in
// engine/tests/support/fx12p_scenario.ts with the timetable derived from them.

describe("SC12 pool variant (FX12p): the scenario file and its schema", () => {
  it("Given the scenario of FX12p Then it is schema-valid with the downstream block, and every ref in it is a ledger id", () => {
    const doc = fx12pDoc();
    expect(rejected(makeAjv(), "scenario", doc)).toBe(false);
    const ids = ledgerIds();
    expect(refsOf(doc).filter((r) => !ids.has(r))).toEqual([]);
    expect(Object.keys(doc.downstream as object)).toEqual(["cycle_plan", "pooling_plan", "pool_sample_delay"]);
  });

  it("Given the two variants of the loader cells Then both are schema-valid too: the refusal is the loader's, not the schema's", () => {
    const ajv = makeAjv();
    for (const doc of [fx12pEarlyConsumption(), fx12pAllSilent()]) expect(rejected(ajv, "scenario", doc)).toBe(false);
  });
});

describe("SC12 pool variant (FX12p): the loader cells", () => {
  it.fails("Given U01 consumes ML-X at 338 h, 6 h before its scheduled harvest at 344 h, so that its signal at 350 h is after its end When the scenario is loaded Then the loader accepts it [red: refused as before, the stop at 352 h is after the end at 344 h (rule R13, S4 batch 2)]", () => {
    expect(() => loadScenario(fx12pDoc(), lookup)).not.toThrow();
  });

  it("Given U01 consumes ML-X at 331.5 h, so that its signal at 343.5 h is before its end at 344 h and its stop at 345.5 h is after it When the scenario is loaded Then the loader refuses it, naming U01 and its end (green on arrival and it must stay so: this script cannot happen)", () => {
    expect(() => loadScenario(fx12pEarlyConsumption(), lookup)).toThrow(/U01.*runs only until 344 h/);
  });

  it.fails("Given every consumer of ML-X is silent (only U01 consumes it) When the scenario is loaded Then the loader refuses it for having no signalling unit, naming the lag A139 [red: refused today, but for the stop after the end, and the message names no lag (rule R13, S4 batch 2)]", () => {
    expect(() => loadScenario(fx12pAllSilent(), lookup)).toThrow(/A139/);
  });
});
