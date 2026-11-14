import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input, L3Request, L3Run, L3Window, Outcome } from "../../src/analysis.ts";

// S4 batch 2a, the policy `method_grouping` (spec 12.2 rule R5, steps 1 to 6), beyond the fixtures FX15, FX15b and FX15c (fx15_method_grouping.test.ts): the steps they do not reach. Every input is typed here
// and every expected run is derived on the line above it from the six steps of the rule, never read from a run. One group G, methods T and S, 09:00 = 32400 s, a changeover of 0 or 900 s as stated.
// Each case also names what FIFO would do, because a case that FIFO answers the same proves nothing about the policy.

const T0 = 32400;
const machine = (id: string, loaded: string | null) => ({ id, group: "G", initial_method: loaded });
const both = (seconds: number) => [{ from_method: "T", to_method: "S", seconds }, { from_method: "S", to_method: "T", seconds }];
const ask = (id: string, seq: number, arrive_s: number, method: string | undefined, service_s: number, deadline_s?: number): L3Request => ({
  request_id: id,
  seq,
  arrive_s,
  ...(deadline_s !== undefined && { deadline_s }),
  visits: [{ group: "G", service_s, ...(method !== undefined && { method_id: method }) }],
});
const input = (policy: L3Input["policy"], analyzers: L3Input["analyzers"], setup: L3Input["setup"], requests: L3Request[], windows: L3Window[] = [], forced_outcomes: L3Input["forced_outcomes"] = []): L3Input => ({
  schema_version: "1", engine_version: "0.1.0", seed: 1, policy, analyzers, setup, windows, requests, forced_outcomes,
});
/** [request, attempt, analyzer, setup_s, start_s, end_s, outcome], in start order. */
type Row = [string, number, string, number, number, number, Outcome];
const rowsOf = (runs: readonly L3Run[]): Row[] =>
  [...runs].sort((a, b) => a.start_s - b.start_s || (a.analyzer < b.analyzer ? -1 : 1) || (a.request_id < b.request_id ? -1 : 1) || a.attempt - b.attempt).map((r) => [r.request_id, r.attempt, r.analyzer, r.setup_s, r.start_s, r.end_s, r.outcome]);
const run = (i: L3Input): Row[] => rowsOf(runL3(structuredClone(i)).runs);
const asFifo = (i: L3Input): L3Input => ({ ...i, policy: "fifo" });

describe("method_grouping, step 3: an instrument with no method loaded takes the earliest entry; a visit with no method matches whatever is loaded", () => {
  it("Given an instrument with nothing loaded and T1 (seq 1), S1 (seq 2), T2 (seq 3) queued When it runs Then T1 first with no setup (earliest, nothing loaded), then T2 (T is loaded now), then S1 with the changeover", () => {
    // 32400: nothing loaded -> T1 (earliest), setup 0, 32400-33000, T is loaded. 33000: S1 and T2 wait; T2 is the earliest entry of the loaded method: 33000-33600, no setup.
    // 33600: only S1 is left: setup 900 from 33600, run 34500-35100.   FIFO: T1, S1 (setup 900: 33000-33900-34500), T2 (setup 900: 34500-35400-36000).
    const i = input("method_grouping", [machine("AN-1", null)], both(900), [ask("T1", 1, T0, "T", 600), ask("S1", 2, T0, "S", 600), ask("T2", 3, T0, "T", 600)]);
    expect(run(i)).toEqual([["T1", 1, "AN-1", 0, 32400, 33000, "qc_passed"], ["T2", 1, "AN-1", 0, 33000, 33600, "qc_passed"], ["S1", 1, "AN-1", 900, 34500, 35100, "qc_passed"]]);
    expect(run(asFifo(i)).map((r) => r[0])).toEqual(["T1", "S1", "T2"]);
  });

  it("Given T loaded and S1 (seq 1), N1 with no method (seq 2), T1 (seq 3) queued When it runs Then N1 and T1 match what is loaded and go first with no setup, S1 last with the changeover", () => {
    // 32400: matching entries are N1 (no method) and T1; the earliest by seq is N1: setup 0 (no method), 32400-33000, and T stays loaded. 33000: T1, 33000-33600.
    // 33600: S1, setup 900, run 34500-35100.   FIFO: S1 first (setup 900, 33300-33900), N1, then T1 (setup 900).
    const i = input("method_grouping", [machine("AN-1", "T")], both(900), [ask("S1", 1, T0, "S", 600), ask("N1", 2, T0, undefined, 600), ask("T1", 3, T0, "T", 600)]);
    expect(run(i)).toEqual([["N1", 1, "AN-1", 0, 32400, 33000, "qc_passed"], ["T1", 1, "AN-1", 0, 33000, 33600, "qc_passed"], ["S1", 1, "AN-1", 900, 34500, 35100, "qc_passed"]]);
    expect(run(asFifo(i)).map((r) => r[0])).toEqual(["S1", "N1", "T1"]);
  });
});

describe("method_grouping, step 3 (review finding AE-5): with nothing loaded the earliest entry wins, whatever its method", () => {
  it("Given an instrument with nothing loaded and T1 (method T, seq 1), N1 (no method, seq 2) queued When it runs Then T1 first, then N1 (green on arrival: FIFO gives the same; it guards `loaded === null` of the match)", () => {
    // 32400: nothing loaded, so every entry matches and the earliest by seq wins: T1, 32400-33000, T is loaded. 33000: N1 (no method matches what is loaded), setup 0, 33000-33600.
    // Without the clause `loaded === null`, only N1 matches an empty instrument (a visit with no method), and N1 would run first: N1, then T1.
    const i = input("method_grouping", [machine("AN-1", null)], both(900), [ask("T1", 1, T0, "T", 600), ask("N1", 2, T0, undefined, 600)]);
    expect(run(i)).toEqual([["T1", 1, "AN-1", 0, 32400, 33000, "qc_passed"], ["N1", 1, "AN-1", 0, 33000, 33600, "qc_passed"]]);
    expect(run(asFifo(i)).map((r) => r[0])).toEqual(["T1", "N1"]);
  });
});

describe("method_grouping, step 2: inside the loaded-method set the order is (arrival, seq) and deadlines are ignored", () => {
  it("Given P running and X, Y, Z of the loaded method queued with the deadlines of X and Z earlier than Y's When P ends Then Y, X, Z: arrival 32460 then seq 2 before seq 3, then arrival 32520 (green on arrival: the unbuilt policy was served as FIFO; the case guards a policy that reads deadlines)", () => {
    // P 32400-33000. At 33000 the queue holds X (arrival 32460, seq 3, deadline 37400), Y (32460, seq 2, deadline 122400) and Z (32520, seq 4, deadline 33400): all of method T, the loaded one.
    // By (arrival, seq): Y, X, Z -> 33000-33600, 33600-34200, 34200-34800.   Earliest-deadline-first would take Z (deadline 33400), then X, then Y.
    const requests = [ask("P", 1, T0, "T", 600, 100000), ask("X", 3, 32460, "T", 600, 37400), ask("Y", 2, 32460, "T", 600, 122400), ask("Z", 4, 32520, "T", 600, 33400)];
    const grouped = run(input("method_grouping", [machine("AN-1", "T")], both(900), requests));
    expect(grouped.map((r) => [r[0], r[4], r[5]])).toEqual([["P", 32400, 33000], ["Y", 33000, 33600], ["X", 33600, 34200], ["Z", 34200, 34800]]);
    expect(run(input("edf", [machine("AN-1", "T")], both(900), requests)).map((r) => r[0])).toEqual(["P", "Z", "X", "Y"]);
  });
});

describe("method_grouping, step 5: a rerun joins the queue at the instant of the failure and takes part like any entry", () => {
  it("Given A (T) failing QC at its first attempt with B (S) waiting When A ends Then the rerun, a T entry arriving at 33000, goes before B, which arrived earlier", () => {
    // A#1 runs 32400-33000 and fails (forced); its rerun A#2 arrives at 33000, attempt 2. Queue at 33000: B (S, arrival 32400) and A#2 (T, arrival 33000). T is loaded: A#2 matches, B does not.
    // A#2 33000-33600, setup 0. B: setup 900 from 33600, run 34500-35100.   FIFO: B first (arrival 32400): setup 900 from 33000, run 33900-34500; A#2 then pays 900 (35400-36000).
    const i = input("method_grouping", [machine("AN-1", "T")], both(900), [ask("A", 1, T0, "T", 600), ask("B", 2, T0, "S", 600)], [], [{ request_id: "A", attempt: 1, visit: 1, outcome: "qc_failed" }]);
    expect(run(i)).toEqual([["A", 1, "AN-1", 0, 32400, 33000, "qc_failed"], ["A", 2, "AN-1", 0, 33000, 33600, "qc_passed"], ["B", 1, "AN-1", 900, 34500, 35100, "qc_passed"]]);
    expect(run(asFifo(i)).filter((r) => r[0] === "B").map((r) => r[4])).toEqual([33900]);
  });
});

describe("method_grouping, steps 1 and 4: machine-first dispatch, and strict head of line per machine", () => {
  // AN-1 is unavailable from 32700 to 33600 (09:05 to 09:20). A run of T1 (600 s) from 32400 meets the window, a run of S1 (300 s, 32400-32700) does not: [start, end) is half-open.
  const windowOfAN1: L3Window[] = [{ analyzer: "AN-1", start_s: 32700, end_s: 33600 }];
  const requests = [ask("T1", 1, T0, "T", 600), ask("S1", 2, T0, "S", 300)];

  it("Given AN-1 (T loaded, blocked for T1 by a window) and AN-2 (S loaded) When T1 and S1 queue Then AN-1 stays idle and does not take S1, AN-2 takes S1, and T1 follows on AN-2", () => {
    // 32400: AN-1 is offered the queue first and takes T1 (the loaded method); T1 does not clear the window, so AN-1 stays idle and takes no other entry (S1 would clear it).
    // AN-2 is still offered: S1 (its loaded method), 32400-32700, setup 0. 32700: AN-1 is offered T1 again: it is inside the window, no. AN-2 (S loaded, no S entry left) takes T1, setup 0: 32700-33300.
    // FIFO: the head T1 goes to the lowest-index machine that clears: AN-2, 32400-33000; then S1 goes to AN-1, 32400-32700.
    const i = input("method_grouping", [machine("AN-1", "T"), machine("AN-2", "S")], both(0), requests, windowOfAN1);
    expect(run(i)).toEqual([["S1", 1, "AN-2", 0, 32400, 32700, "qc_passed"], ["T1", 1, "AN-2", 0, 32700, 33300, "qc_passed"]]);
    expect(run(asFifo(i))).toEqual([["S1", 1, "AN-1", 0, 32400, 32700, "qc_passed"], ["T1", 1, "AN-2", 0, 32400, 33000, "qc_passed"]]);
  });

  it("Given AN-1 blocked for T1 and AN-2 also T loaded When T1 and S1 queue Then AN-2 takes T1 and, in the repeated offer of the same instant, AN-1 takes S1 (green on arrival, FIFO gives the same schedule; the case guards a dispatch with no repeated offer)", () => {
    // Pass 1 at 32400: AN-1 takes T1 as its pick and is blocked; AN-2 takes T1 and starts it (32400-33000). The offer repeats because a machine started: pass 2, AN-1 is offered what is left,
    // S1 (no entry of T waits; it takes the earliest of any method), setup 0, 32400-32700: it clears the window. Without the repeat S1 would wait for the next event (33000).
    const i = input("method_grouping", [machine("AN-1", "T"), machine("AN-2", "T")], both(0), requests, windowOfAN1);
    expect(run(i)).toEqual([["S1", 1, "AN-1", 0, 32400, 32700, "qc_passed"], ["T1", 1, "AN-2", 0, 32400, 33000, "qc_passed"]]);
  });
});
