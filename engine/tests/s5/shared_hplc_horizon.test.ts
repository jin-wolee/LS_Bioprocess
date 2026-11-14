import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input } from "../../src/analysis.ts";
import type { StaffedRoster } from "../../src/evaluate/config.ts";
import { sharedHplcMetrics } from "../../src/evaluate/shared_hplc.ts";
import { sharedHplcOf } from "../../src/experiments/assembly/shared_hplc.ts";
import type { Event } from "../../src/generated/event.schema";
import { runScenario } from "../../src/run.ts";
import { loadScenario } from "../../src/scenario.ts";
import { readJson } from "../support/paths.ts";
import { lookup, patched, rawScenario } from "../support/scenarios.ts";

// S5 batch 2, review finding 6 (spec 12.5, SC15; section 8): the utilisation and the changeovers per staffed day have a denominator that counts the horizon only (staffed seconds, 24 h days, staffed days), but
// the queue is not cut at the horizon, so a visit that ends after it used to put its whole busy time and its whole setup into the numerator. The busy interval and the setup interval of a visit are clipped to
// the horizon, and a changeover counts when its setup begins before it. Hand-typed on FX15 under FIFO (tests/fixtures/hand/FX15_changeover.json): one HPLC, P (titer) drawn at 09:00 = 32400 s, Q (SEC) and R (titer),
// titer 60 s, SEC 180 s, A030 3600 s: P visit 32400 to 32460 (no setup); Q visit 32460 to 36240 (setup 32460 to 36060, run 36060 to 36240); R visit 36240 to 39900 (setup 36240 to 39840, run 39840 to 39900).
// The roster is a Monday staffed 08:00 to 18:00 (28800 to 64800 s).

const ROSTER: StaffedRoster = { start_s: 28800, end_weekday_s: 64800, end_weekend_s: 50400 };
const inputs = readJson<{ cases: { case: string; inputs: L3Input }[] }>("tests", "fixtures", "hand", "FX15_changeover.json").cases.find((c) => c.case === "FX15-fifo")?.inputs as L3Input;
/** Horizons that are whole fractions of a day in binary, so that the days of the metric multiply back exactly: 37800 s = 7/16 d and 35100 s = 13/32 d. */
const metricsAt = (horizon_s: number) => {
  const requests = inputs.requests.map((r) => ({ ...r, sampled_s: 32400 }));
  const out = runL3({ ...structuredClone(inputs), requests: structuredClone(requests) });
  return sharedHplcMetrics({ events: out.events as Event[], requests, analyzers: inputs.analyzers, profiles: { "AN-1": "hplc_titer_sec" }, days: horizon_s / 86400, roster: ROSTER });
};

describe("S5 review 6: SC15 busy time and changeovers are clipped to the horizon (FX15, FIFO, by hand)", () => {
  it("Given the horizon at 37800 s, inside the setup of R (36240 to 39840 s) When the metrics are read Then R counts 1560 s of busy time and of setup, and the changeover of R counts", () => {
    // busy: P 60 + Q 3780 + R (36240 to 37800) 1560 = 5400; setup: Q 3600 + R 1560 = 5160; productive: P 60 + Q 180 + R 0 (its run starts at 39840) = 240; changeovers: Q and R, 2, over 1 staffed day
    const m = metricsAt(37800);
    expect(m.setup_share).toMatchObject({ num: 5160, den: 5400 });
    expect(m.changeovers).toMatchObject({ num: 2, den: 1 });
    // staffed seconds: 37800 - 28800 = 9000 (the horizon cuts the day); 24 h days: 37800 s
    expect(m.utilisation.per_staffed_window).toMatchObject({ with_setup: { num: 5400, den: 9000 }, without_setup: { num: 240, den: 9000 } });
    expect(m.utilisation.per_24h).toMatchObject({ with_setup: { num: 5400, den: 37800 }, without_setup: { num: 240, den: 37800 } });
  });

  it("Given the horizon at 35100 s, inside the setup of Q (32460 to 36060 s) and before the visit of R When the metrics are read Then Q counts 2640 s, R none, and R's changeover is not counted", () => {
    // busy: P 60 + Q (32460 to 35100) 2640 = 2700; setup: Q 2640; productive: P 60 + Q 0 (its run starts at 36060) = 60; changeovers: Q only, 1
    const m = metricsAt(35100);
    expect(m.setup_share).toMatchObject({ num: 2640, den: 2700 });
    expect(m.changeovers).toMatchObject({ num: 1, den: 1 });
    expect(m.utilisation.per_staffed_window).toMatchObject({ with_setup: { num: 2700, den: 6300 }, without_setup: { num: 60, den: 6300 } });
    expect(m.utilisation.per_24h).toMatchObject({ with_setup: { num: 2700, den: 35100 }, without_setup: { num: 60, den: 35100 } });
  });

  it("Given a horizon after every visit (one day) When the metrics are read Then nothing is clipped: 7500 s busy, 7200 s of setup, 2 changeovers (the earlier values)", () => {
    const m = metricsAt(86400);
    expect(m.setup_share).toMatchObject({ num: 7200, den: 7500 });
    expect(m.changeovers).toMatchObject({ num: 2, den: 1 });
  });
});

describe("S5 review 6: SC10 with the horizon at 15.4 d, where the pool runs end after it", () => {
  // The three pool samples are drawn between 368.75 h and 369.25 h (day 15, 08:45 to 09:15); the horizon 15.4 d = 369.6 h is 21 min after the last draw, so the runs behind the changeovers end after it.
  const H = Math.round(15.4 * 86400);
  const scenario = loadScenario(patched(rawScenario("sc10_pool_genealogy"), { settings: { horizon_days: 15.4 } }), lookup);
  const run = runScenario({ ...scenario, seed: 1 });
  const hplc = new Set(run.l3Input.analyzers.filter((a) => a.group === "HPLC").map((a) => a.id));
  const own = run.events.filter((e) => (e.type === "visit_started" || e.type === "run_started" || e.type === "visit_finished") && hplc.has(e.analyzer));

  /** Busy and setup seconds and the changeovers of the HPLC visits, recomputed from the log with every interval cut at the horizon. */
  const recomputed = () => {
    const loaded = new Map<string, number>();
    const running = new Map<string, number>();
    const cut = (from: number, to: number): number => Math.max(0, Math.min(to, H) - Math.min(from, H));
    let busy = 0;
    let setup = 0;
    let changeovers = 0;
    for (const e of own) {
      const key = `${"request_id" in e ? e.request_id : ""}/${"attempt" in e ? e.attempt : ""}/${"visit" in e ? e.visit : ""}`;
      if (e.type === "visit_started") loaded.set(key, e.t);
      else if (e.type === "run_started") running.set(key, e.t);
      else if (e.type === "visit_finished") {
        const from = loaded.get(key) as number;
        const began = running.get(key) as number;
        busy += cut(from, e.t);
        setup += cut(from, began);
        if (began > from && from < H) changeovers += 1;
      }
    }
    return { busy, setup, changeovers };
  };

  it("Given the run When its HPLC visits are read Then at least one visit finishes after the horizon (the review's case)", () => {
    expect(own.filter((e) => e.type === "visit_finished" && e.t > H).length).toBeGreaterThan(0);
  });

  it("Given the metrics When they are read Then the busy time, the setup and the changeovers are those of the intervals cut at the horizon", () => {
    const m = sharedHplcOf(run, scenario);
    const expected = recomputed();
    expect([m.setup_share.num, m.setup_share.den]).toEqual([expected.setup, expected.busy]);
    expect(m.changeovers.num).toBe(expected.changeovers);
    expect(m.utilisation.per_staffed_window.with_setup.num).toBe(expected.busy);
  });
});
