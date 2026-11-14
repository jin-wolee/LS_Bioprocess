import { describe, expect, it } from "vitest";
import { loadScenario } from "../../src/scenario.ts";
import { docOf, fx12a, h, set } from "../breakout/support.ts";
import { fx12pDoc } from "../support/fx12p_scenario.ts";
import { lookup } from "../support/scenarios.ts";
import type { Json } from "../support/schemas.ts";

// S4 batch 7b1, review findings SA-F4 and AE-2 (spec 12.2 rule R13): the boundary of a silent unit. A unit whose limit tick (the first sensor tick at or after onset plus lag) falls exactly at its end was silent under
// `limit_s < end`: the overlay brought the alarm value into the observable historian at the last tick, with no `signal_observed`. The boundary is now `limit_s <= end`: the unit signals, and with the response delay
// d1 its stop falls after its end, so the refusal that has always applied to a signal before the end (the signal would be observed and the unit harvested before its stop) applies to equality too. Expected
// values are typed by hand: FX12a (lag 12 h, d1 2 h, cadence 60 s) with ML-2 consumed at 0 h and a production of 0.5 d, so that the limit tick 0 + 12 h is the end 12 h; FX12p with U01 consuming ML-X at 332 h.

const refusal = (doc: Json): string => {
  try {
    loadScenario(doc, lookup);
  } catch (e) {
    return (e as Error).message;
  }
  return "accepted";
};

describe("R13 boundary: a limit tick equal to the end of the unit", () => {
  it("Given FX12a with U01 consuming ML-2 at 0 h and ending at 12 h (limit tick 12 h) When loaded Then it is refused: U01 signals at 12 h and its stop at 14 h is after its end (not 'no signalling unit')", () => {
    const doc = docOf(set(fx12a(), "topology.consumption.6.at", h(0)), { production_days: 0.5 });
    expect(refusal(doc)).toMatch(/breakout stops U01 at 14 h \(its first signal at 12 h plus 2 h\), but U01 runs only until 12 h/);
  });

  it("Given FX12p with U01 consuming ML-X at 332 h (contaminated from 332 h): limit tick 344 h, its end When loaded Then it is refused at the stop of U01 (signal 344 h, stop 346 h), where it was accepted with a silent U01", () => {
    let doc = set(fx12pDoc(), "breakout.origin.contaminated_at", h(332, "A157"));
    doc = set(doc, "breakout.topology.consumption.7.at", h(332));
    expect(refusal(doc)).toMatch(/breakout stops U01 at 346 h \(its first signal at 344 h plus 2 h\), but U01 runs only until 344 h/);
  });

  it("Given the limit tick half an hour after the end (ML-X consumed at 332.5 h) When loaded Then U01 is still silent (rule R13) and the scenario is accepted", () => {
    const doc = set(set(fx12pDoc(), "breakout.origin.contaminated_at", h(332, "A157")), "breakout.topology.consumption.7.at", h(332.5));
    expect(refusal(doc)).toBe("accepted");
  });
});
