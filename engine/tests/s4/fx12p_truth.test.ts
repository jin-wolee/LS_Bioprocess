import { describe, expect, it } from "vitest";
import type { Event } from "../../src/generated/event.schema";
import { runScenario } from "../../src/run.ts";
import type { ScenarioRun } from "../../src/run.ts";
import { loadScenario } from "../../src/scenario.ts";
import { H } from "../breakout/support.ts";
import { FX12P, fx12pDoc } from "../support/fx12p_scenario.ts";
import { lookup } from "../support/scenarios.ts";

// S4 batch 1, SC12 pool variant (spec 12.4 FX12p, "Truth"; rules R1 to R4, R13): the truth log of the FX12p scenario. The expected events and instants are typed by hand from the FX12p text and the timetable
// derived in engine/tests/support/fx12p_scenario.ts (which shows the arithmetic); none is read from a run. Every test was `it.fails` in batch 1 (the loader refused the scenario until rule R13 and the
// downstream truth run existed) and became `it` in S4 batch 2, unchanged. The run is made inside each test (and kept), so that a refusal is the failure of the test. S4 batch 2 checked the
// timetable's assumption on the truth run: the HPLC (AN-2) ends its last run before the draw, U03-D14-2's titer visit, at 347.2342 h with titer loaded, and nothing else waits at 347.25 h.

let memo: ScenarioRun | undefined;
const truthRun = (): ScenarioRun => (memo ??= runScenario(loadScenario(fx12pDoc(), lookup)));
const of = <T extends Event["type"]>(type: T): Extract<Event, { type: T }>[] => truthRun().events.filter((e): e is Extract<Event, { type: T }> => e.type === type);

describe("SC12 pool variant (FX12p), truth: the silent sibling U01, the signalling unit U03", () => {
  it("Given ML-X consumed by U01 at 338 h and U03 at 339 h When the script runs Then the onsets are U01 at 338 h and U03 at 339 h, hidden in the truth log, with the lot as origin", () => {
    expect(of("contamination_onset")).toEqual([
      { type: "contamination_onset", t: H(FX12P.onset.U01), unit_id: "U01", batch_id: "B-U01", contamination_type: "bacterial", origin_kind: "medium_lot", origin_id: "ML-X" },
      { type: "contamination_onset", t: H(FX12P.onset.U03), unit_id: "U03", batch_id: "B-U03", contamination_type: "bacterial", origin_kind: "medium_lot", origin_id: "ML-X" },
    ]);
  });

  it("Given U01's signal would fall at 350 h, after its end at 344 h When the script runs Then only U03 signals (351 h), the deviation opens for U03 at 351 h, and U01 has no signal, no stop and no U01-SIG-CONF", () => {
    expect(of("signal_observed")).toEqual([{ type: "signal_observed", t: H(FX12P.signal_u03), unit_id: "U03", batch_id: "B-U03", signal: "DO", limit: "low" }]);
    expect(of("deviation_opened").map((e) => [e.unit_id, e.t])).toEqual([["U03", H(FX12P.signal_u03)]]);
    expect(of("confirm_sample_drawn").map((e) => [e.sample_id, e.unit_id, e.t])).toEqual([["U03-CONF", "U03", H(FX12P.decision)]]);
  });

  it("Given d1 of 2 h When the first decision falls at 353 h Then U03 is stopped at 353 h and never harvested, and U01 and U02 are harvested on schedule at 344 h and 344.25 h", () => {
    const events = of("process_event");
    expect(events.filter((e) => e.kind === "unit_stopped").map((e) => [e.unit_id, e.t, e.source])).toEqual([["U03", H(FX12P.decision), "scripted"]]);
    // U04 (cohort 2) is harvested at 368.25 h on schedule; the claim is about U01 to U03
    expect(events.filter((e) => e.kind === "harvest" && e.unit_id !== "U04").map((e) => [e.unit_id, e.t, e.source])).toEqual([["U01", H(FX12P.harvest.U01), "scheduled"], ["U02", H(FX12P.harvest.U02), "scheduled"]]);
  });
});

describe("SC12 pool variant (FX12p), truth: harvest, cycles, pool and pool sample (rules R1 to R4)", () => {
  it("Given the cycle plan of U01 and U02 only When the harvests happen Then H-B-U01 and H-B-U02 are created at the harvest instants, and no harvest item exists for U04", () => {
    expect(of("harvest_item_created")).toEqual([
      { type: "harvest_item_created", t: H(FX12P.harvest.U01), harvest_id: "H-B-U01", batch_id: "B-U01", unit_id: "U01" },
      { type: "harvest_item_created", t: H(FX12P.harvest.U02), harvest_id: "H-B-U02", batch_id: "B-U02", unit_id: "U02" },
    ]);
  });

  it("Given one cycle per harvest of 120 min from the harvest instant When the cycles run Then each harvest splits at its first start and each cycle elutes 2 h later, carrying its start", () => {
    expect(of("harvest_split")).toEqual([
      { type: "harvest_split", t: H(344), harvest_id: "H-B-U01", cycle_ids: ["C-B-U01-1"] },
      { type: "harvest_split", t: H(344.25), harvest_id: "H-B-U02", cycle_ids: ["C-B-U02-1"] },
    ]);
    expect(of("cycle_eluted")).toEqual([
      { type: "cycle_eluted", t: H(346), cycle_id: "C-B-U01-1", harvest_id: "H-B-U01", started_at: H(344) },
      { type: "cycle_eluted", t: H(346.25), cycle_id: "C-B-U02-1", harvest_id: "H-B-U02", started_at: H(344.25) },
    ]);
  });

  it("Given P1 takes both cycles and forms 30 min after the last end (346.25 h) When the pool forms Then pool_formed is at 346.75 h with both cycles, and the sample P1-S1 is drawn 30 min later, at 347.25 h, with the pool truth {titer 20, sec_hmw 1.3}", () => {
    expect(of("pool_formed")).toEqual([{ type: "pool_formed", t: H(FX12P.pool_formed), pool_id: "P1", cycle_ids: ["C-B-U01-1", "C-B-U02-1"] }]);
    const drawn = of("pool_sample_drawn");
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toMatchObject({ type: "pool_sample_drawn", t: H(FX12P.pool_sample), sample_id: "P1-S1", pool_id: "P1", true_state: { titer: 20, sec_hmw: 1.3 } });
    expect(drawn[0]?.operator_id).toMatch(/^OP-0[1-4]$/);
  });
});

describe("SC12 pool variant (FX12p), truth: the pool sample on the shared HPLC (rule R5)", () => {
  it("Given the HPLC idle with titer loaded at 347.25 h When P1-S1 is measured Then its titer is 20 g/L at +60 s and its sec_hmw 1.3 % at +3840 s (60 s titer, 3600 s changeover A030, 180 s SEC), no noise, both before D at 353 h", () => {
    const results = of("result_measured").filter((e) => e.request_id === "P1-S1");
    expect(results.map((e) => [e.analyte, e.t, e.value, e.true_value])).toEqual([
      ["titer", H(FX12P.pool_sample) + FX12P.titer_after_s, 20, 20],
      ["sec_hmw", H(FX12P.pool_sample) + FX12P.sec_after_s, 1.3, 1.3],
    ]);
    expect(Math.max(...results.map((e) => e.t))).toBeLessThan(H(FX12P.decision));
  });

  it("Given the fleet all-in-one and hplc_titer_sec Then a pool sample makes two visits on the group HPLC (titer, then SEC with a setup of 3600 s) and a reactor sample makes two (AIO, then the HPLC titer)", () => {
    const visits = (id: string) => of("request_queued").filter((e) => e.request_id === id && e.attempt === 1).map((e) => [e.visit, e.group]);
    expect(visits("P1-S1")).toEqual([[1, "HPLC"], [2, "HPLC"]]);
    expect(of("visit_started").filter((e) => e.request_id === "P1-S1").map((e) => [e.visit, e.setup_s])).toEqual([[1, 0], [2, 3600]]);
    const routine = of("request_queued").find((e) => /^U02-D\d+-1$/.test(e.request_id))?.request_id as string;
    expect(visits(routine)).toEqual([[1, "AIO"], [2, "HPLC"]]);
  });
});
