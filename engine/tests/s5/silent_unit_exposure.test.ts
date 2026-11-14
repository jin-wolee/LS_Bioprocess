import { describe, expect, it } from "vitest";
import { runScenario } from "../../src/run.ts";
import { loadScenario } from "../../src/scenario.ts";
import { h, set } from "../breakout/support.ts";
import { fx12pDoc } from "../support/fx12p_scenario.ts";
import { lookup, patched } from "../support/scenarios.ts";
import type { Json } from "../support/schemas.ts";

// S5 batch 2, review finding 1 (spec 11.8.2 rules S1 and S4; 12.2 rule R13): a silent unit that the harvest rule (A013) or its schedule ends before its scripted consumption of the contaminated lot must not
// get a contamination onset: the unit was never exposed, and the answer key would mark a batch the lot never reached. The loader cannot know the rule's harvest instant (only the run does), so the check is
// after the process run, beside `checkStops` and `checkDownstream`. Expected instants are typed by hand from the FX12p layout (engine/tests/support/fx12p_scenario.ts): U01 is inoculated at 8 h (day 0, 08:00), and
// the rule A013 at 80 % harvests at the first daily decision (10:00) with viability below 80 %, which the SC12 files put at day 12, 10:00 = 12 * 24 + 10 = 298 h (see the comment of `fx12pDoc`); U01 consumes
// ML-X at 338 h (40 h after its harvest).

/** The review's case: FX12p with the harvest rule at 80 %, cohorts three days apart (U03 and U04 inoculated on day 3) and U04's ML-2 moved to 84 h, after its inoculation at 80.25 h. */
const reviewCase = (): Json => {
  let doc = patched(fx12pDoc(), { settings: { harvest_viability_pct: 80, cohort_interval_d: 3 } });
  const consumption = (doc.breakout as { topology: { consumption: Json[] } }).topology.consumption;
  doc = set(doc, "breakout.topology.consumption", consumption.map((c) => (c.unit_id === "U04" && c.lot_id === "ML-2" ? { ...c, at: h(84) } : c)));
  return doc;
};
const message = (doc: Json): string => {
  try {
    runScenario(loadScenario(doc, lookup));
  } catch (e) {
    return (e as Error).message;
  }
  return "accepted";
};

describe("S5 review 1: a unit harvested before its scripted consumption of the origin", () => {
  it("Given the review's case (rule harvest of U01 at 298 h, its ML-X consumption at 338 h) When the scenario runs Then it is refused, naming the unit, the lot and both instants", () => {
    const m = message(reviewCase());
    expect(m).toMatch(/^scenario sc12_pool|^scenario fx12p/);
    expect(m).toMatch(/U01/);
    expect(m).toMatch(/ML-X/);
    expect(m).toMatch(/298 h/);
    expect(m).toMatch(/338 h/);
  });

  it("Given the same scenario with the harvest rule off (1 %) so that U01 is harvested at its scheduled 344 h, after its consumption at 338 h When it runs Then it is accepted", () => {
    expect(message(patched(reviewCase(), { settings: { harvest_viability_pct: 1 } }))).toBe("accepted");
  });
});
