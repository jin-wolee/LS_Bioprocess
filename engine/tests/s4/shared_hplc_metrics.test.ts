import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input } from "../../src/analysis.ts";
import type { StaffedRoster } from "../../src/evaluate/config.ts";
import { sharedHplcMetrics } from "../../src/evaluate/shared_hplc.ts";
import { staffedDays } from "../../src/evaluate/utilisation.ts";
import type { Event } from "../../src/generated/event.schema";
import { readJson } from "../support/paths.ts";

// SC15 shared HPLC, the metrics of spec 12.5 checked by hand on FX15 (spec 12.4; tests/fixtures/hand/FX15_changeover.json) before any run of the scenario. FX15: one HPLC with titer loaded, a titer request P, a SEC
// request Q and a titer request R, all drawn and queued at 09:00 (32400 s); titer 60 s, SEC 180 s, A030 3600 s in both directions. The runs are the ones the fixture types: FIFO P 32400-32460, Q (setup from 32460)
// 36060-36240, R (setup from 36240) 39840-39900; method_grouping P 32400-32460, R 32460-32520, Q (setup from 32520) 36120-36300. Every expected value below is arithmetic on those instants and on a roster of
// one day, a Monday staffed 08:00 to 18:00 (a staffed window of 36000 s), typed here and not read off the metric. The L3 core is run only to produce the log the metric reads.
//
//   hold_time = run start - draw (09:00, 32400 s) of the first attempt of the visit, by method.     changeovers = runs with a setup above 0, over the staffed days.
//   setup share = setup seconds over busy seconds (visit start to visit end, setup included).        utilisation = busy seconds over analyzer-seconds, with and without the setup.

interface Fixture { cases: { case: string; inputs: L3Input }[] }
const caseOf = (file: string, name: string): L3Input => readJson<Fixture>("tests", "fixtures", "hand", file).cases.find((c) => c.case === name)?.inputs as L3Input;
const ROSTER: StaffedRoster = { start_s: 28800, end_weekday_s: 64800, end_weekend_s: 50400 };
const DAY_S = 86400;
const STAFFED_S = 36000;

/** The fixture's L3 input with the draw instant of each request (32400 s, the arrival), and its log. */
const run = (name: string) => {
  const inputs = caseOf("FX15_changeover.json", name);
  const requests = inputs.requests.map((r) => ({ ...r, sampled_s: 32400 }));
  const out = runL3({ ...structuredClone(inputs), requests: structuredClone(requests) });
  return sharedHplcMetrics({ events: out.events as Event[], requests, analyzers: inputs.analyzers, profiles: { "AN-1": "hplc_titer_sec" }, days: 1, roster: ROSTER });
};

describe("SC15 Shared HPLC, the metrics by hand on FX15 under FIFO", () => {
  const m = run("FX15-fifo");

  it("Given P (titer), Q (SEC) and R (titer) drawn at 09:00 When hold_time is read by method Then titer is [0 s, 7440 s] (P starts at 32400, R at 39840) and SEC is 3660 s (Q starts at 36060)", () => {
    expect(m.hold_time.protein_a_titer).toMatchObject({ started: { num: 2, den: 2 }, median_s: 0, p90_s: 7440 });
    expect(m.hold_time.sec_purity).toMatchObject({ started: { num: 1, den: 1 }, median_s: 3660, p90_s: 3660 });
  });

  it("Given the two setups of 3600 s (before Q and before R) When the changeovers are read Then there are 2 over 1 staffed day", () => {
    expect(m.changeovers).toMatchObject({ num: 2, den: 1, value: 2 });
  });

  it("Given 7200 s of setup in 7500 s busy (60 + 3780 + 3660) When the setup share is read Then it is 7200 over 7500", () => {
    expect(m.setup_share).toMatchObject({ num: 7200, den: 7500 });
  });

  it("Given 7500 s busy and 300 s productive (60 + 180 + 60) on one HPLC When utilisation is read Then it is 7500 and 300 over the staffed window of 36000 s, and over 86400 s per 24 h", () => {
    expect(m.utilisation.profile).toBe("hplc_titer_sec");
    expect(m.utilisation.per_staffed_window).toMatchObject({ with_setup: { num: 7500, den: STAFFED_S }, without_setup: { num: 300, den: STAFFED_S } });
    expect(m.utilisation.per_24h).toMatchObject({ with_setup: { num: 7500, den: DAY_S }, without_setup: { num: 300, den: DAY_S } });
  });
});

describe("SC15 Shared HPLC, the metrics by hand on FX15 under method_grouping", () => {
  const m = run("FX15-grouping");

  it("Given the same three requests When hold_time is read by method Then titer is [0 s, 60 s] (P at 32400, R at 32460) and SEC is 3720 s (Q starts at 36120 after its setup from 32520)", () => {
    expect(m.hold_time.protein_a_titer).toMatchObject({ started: { num: 2, den: 2 }, median_s: 0, p90_s: 60 });
    expect(m.hold_time.sec_purity).toMatchObject({ started: { num: 1, den: 1 }, median_s: 3720, p90_s: 3720 });
  });

  it("Given one setup (before Q) When the changeovers are read Then there is 1 over 1 staffed day", () => {
    expect(m.changeovers).toMatchObject({ num: 1, den: 1, value: 1 });
  });

  it("Given 3600 s of setup in 3900 s busy (60 + 60 + 3780) When the setup share is read Then it is 3600 over 3900, and utilisation is 3900 and 300 over the staffed window", () => {
    expect(m.setup_share).toMatchObject({ num: 3600, den: 3900 });
    expect(m.utilisation.per_staffed_window).toMatchObject({ with_setup: { num: 3900, den: STAFFED_S }, without_setup: { num: 300, den: STAFFED_S } });
  });
});

describe("SC15 Shared HPLC, the denominators", () => {
  const hplc = [{ id: "AN-1", group: "HPLC" }];
  const visit = (method_id: string) => ({ group: "HPLC", service_s: 60, method_id });
  const at = (t: number, e: Record<string, unknown>) => ({ t, ...e }) as unknown as Event;
  const ids = { request_id: "A", attempt: 1, visit: 1, analyzer: "AN-1" };

  it("Given two titer visits asked and one started When hold_time is read Then the started share is 1 of 2 and the median is over the started visit only", () => {
    const requests = [{ request_id: "A", sampled_s: 100, visits: [visit("t"), visit("s")] }, { request_id: "B", sampled_s: 100, visits: [visit("t")] }];
    const events = [at(0, { type: "log_header" }), at(160, { type: "visit_started", ...ids, setup_s: 0 }), at(160, { type: "run_started", ...ids }), at(220, { type: "visit_finished", ...ids })];
    const m = sharedHplcMetrics({ events, requests, analyzers: hplc, profiles: { "AN-1": "p" }, days: 1, roster: ROSTER });
    expect(m.hold_time.t).toMatchObject({ started: { num: 1, den: 2, value: 0.5 }, median_s: 60, p90_s: 60 });
    expect(m.hold_time.s).toMatchObject({ started: { num: 0, den: 1, value: 0 }, median_s: null, p90_s: null });
  });

  it("Given a rerun (attempt 2) of a visit Then hold_time reads the first attempt only: the run of attempt 2 is not a visit asked for", () => {
    const requests = [{ request_id: "A", sampled_s: 100, visits: [visit("t"), visit("s")] }];
    const events = [
      at(160, { type: "run_started", ...ids }), at(400, { type: "run_started", ...ids, attempt: 2 }),
      at(400, { type: "run_started", ...ids, visit: 2 }), // visit 2 of attempt 1
    ];
    const m = sharedHplcMetrics({ events, requests, analyzers: hplc, profiles: { "AN-1": "p" }, days: 1, roster: ROSTER });
    expect(m.hold_time.t).toMatchObject({ started: { num: 1, den: 1 }, median_s: 60 });
    expect(m.hold_time.s).toMatchObject({ started: { num: 1, den: 1 }, median_s: 300 });
  });

  it("Given a horizon of 2.5 days, 7 days and a roster with no weekend window When the staffed days are counted Then they are 3 (a day cut by the horizon end counts as one), 7 and 5", () => {
    expect(staffedDays(ROSTER, 2.5)).toBe(3);
    expect(staffedDays(ROSTER, 7)).toBe(7);
    expect(staffedDays({ ...ROSTER, end_weekend_s: ROSTER.start_s }, 7)).toBe(5);
    expect(staffedDays(ROSTER, 21)).toBe(21);
  });

  it("Given a fleet where no group holds two methods Then the metrics are refused with the reason: there is no shared HPLC to measure", () => {
    const one = [{ request_id: "A", sampled_s: 0, visits: [visit("t")] }];
    expect(() => sharedHplcMetrics({ events: [], requests: one, analyzers: hplc, profiles: { "AN-1": "p" }, days: 1, roster: ROSTER })).toThrow(/no group.*two methods/);
  });
});
