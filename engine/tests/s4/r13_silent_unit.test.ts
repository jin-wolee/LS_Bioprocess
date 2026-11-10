import { describe, expect, it } from "vitest";
import type { BreakoutConfig } from "../../src/breakout/config.ts";
import { planBreakout } from "../../src/breakout/plan.ts";
import type { BreakoutPlan } from "../../src/breakout/plan.ts";
import { withScript } from "../../src/breakout/script.ts";
import { applySignals } from "../../src/breakout/signal.ts";
import { loadScenario } from "../../src/scenario.ts";
import type { SensorSeries } from "../../src/sensors.ts";
import { H, docOf, fx12a } from "../breakout/support.ts";
import { HORIZON_31, fx12m } from "../breakout/support_m.ts";
import { fx12pDoc } from "../support/fx12p_scenario.ts";
import { lookup } from "../support/scenarios.ts";

// S4 batch 2, rule R13 (decision D5) and clarification C45: an affected unit whose first signal would fall at or after its end is silent. The expected values are typed by hand from the FX12p
// timetable (engine/tests/support/fx12p_scenario.ts shows the arithmetic: U01 consumes ML-X at 338 h, lag 12 h, so its limit tick is 350 h, after its end at 344 h; U03 at 339 h signals at 351 h and
// stops at 351 + 2 = 353 h) and from the FX12a layout (U01 inoculated at 0 h, ML-2 at 5 h, lag 12 h: its limit tick is 17 h; d1 2 h).

const fx12p = () => loadScenario(fx12pDoc(), lookup);
const refusal = (doc: unknown): string => {
  try {
    loadScenario(doc, lookup);
  } catch (e) {
    return (e as Error).message;
  }
  return "accepted";
};

describe("R13: the break-out plan of FX12p", () => {
  it("Given U01's limit tick at 350 h, after its end at 344 h When the plan is made Then U01 is silent (no signal, no stop) and U03 signals at 351 h and stops at 353 h", () => {
    const cfg = fx12p();
    const plan = planBreakout(cfg.breakout as BreakoutConfig, "fx12p", cfg.process);
    expect(plan.units.map((u) => [u.unit_id, u.onset_s, u.limit_s, u.signal_s, u.stop_s])).toEqual([["U01", H(338), H(350), undefined, undefined], ["U03", H(339), H(351), H(351), H(353)]]);
    expect([plan.deviation_s, plan.decision_s]).toEqual([H(351), H(353)]);
    expect(plan.confirm.map((c) => [c.sample_id, c.drawn_s])).toEqual([["U03-CONF", H(353)]]);
  });

  it("Given the plan When the process settings are scripted Then only the signalling unit U03 gets a stop, and both affected units get the pH ramp to their limit tick (the overlay of rule S1 stays)", () => {
    const cfg = fx12p();
    const scripted = withScript(cfg.process, planBreakout(cfg.breakout as BreakoutConfig, "fx12p", cfg.process));
    expect(scripted.scripted.filter((e) => e.type === "stop")).toEqual([{ type: "stop", unit_id: "U03", at_s: H(353) }]);
    // the pH change of the bacterial type is -0.3 over the ramp of 6 h (A141), ending at the limit tick
    expect(scripted.phRamps).toEqual({ U01: { start_s: H(344), end_s: H(350), change: -0.3 }, U03: { start_s: H(345), end_s: H(351), change: -0.3 } });
  });
});

describe("R13: the signal overlay of a silent unit", () => {
  it("Given a silent unit whose limit tick (17 h) is after its end (14 h) and a ramp of 6 h When the overlay is applied Then its DO moves from 11 h on and reaches -5 at 14 h (one sixth of -10 per hour)", () => {
    const series: SensorSeries = { unit_id: "U01", signal: "DO", t0_s: 0, cadence_s: 3600, n: 15, truth: new Float64Array(15), pv: new Float64Array(15) } as unknown as SensorSeries;
    const plan = { units: [{ unit_id: "U01", batch_id: "B-U01", onset_s: H(5), limit_s: H(17), effects: [] }] } as unknown as BreakoutPlan;
    const b = { profile: { signals: [{ signal: "DO", change: -10 }] }, ramp_s: H(6) } as unknown as BreakoutConfig;
    applySignals([series], plan, b);
    const sixth = -10 / 6;
    expect([...series.truth].slice(10)).toEqual([0, 0, sixth, 2 * sixth, 3 * sixth].map((x) => expect.closeTo(x, 12)));
    expect([...series.pv]).toEqual([...series.truth]);
  });
});

describe("R13: refusals", () => {
  it("Given FX12a with a production of 0.5 d, so that U01, the only consumer, has its limit tick (17 h) after its end (12 h) When loaded Then it is refused: the event has no signalling unit, naming the lag A139", () => {
    const message = refusal(docOf(fx12a(), { production_days: 0.5 }));
    expect(message).toMatch(/no signalling unit/);
    expect(message).toMatch(/U01.*17 h.*12 h/);
    expect(message).toMatch(/A139/);
    expect(message).toMatch(/R13/);
  });

  it("Given the mycoplasma layout with a production of 2 d, so that U01's limit tick (53 h: onset 5 h plus 48 h) is after its end (48 h) When loaded Then it is refused naming the lag A138", () => {
    const message = refusal(docOf(fx12m(), { ...HORIZON_31, production_days: 2 }));
    expect(message).toMatch(/no signalling unit/);
    expect(message).toMatch(/A138/);
  });
});
