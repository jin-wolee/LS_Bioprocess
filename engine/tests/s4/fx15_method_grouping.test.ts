import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input, L3Output } from "../../src/analysis.ts";
import { listFiles, readJson } from "../support/paths.ts";
import { isValid, makeAjv } from "../support/schemas.ts";

// SC15 shared HPLC (spec 12.4 FX15, FX15b, FX15c; rule R5): the changeover cost of one HPLC shared by two methods, under FIFO and under the policy `method_grouping`. The three fixtures are typed by hand in
// tests/fixtures/hand/ (the F5 format) from the spec text, before any run; engine/tests/fixtures.test.ts and traces.test.ts run them with the other hand fixtures (their pattern is ^FX?\d), and this file
// states the numbers of each case in words.
//
// History: S4 batch 1 typed the fixtures in tests/fixtures/hand_pending/ and committed the four policy cases as `it.fails`; S4 batch 2a built the policy (analysis_queue.ts, analysis.ts), moved the files, and
// flipped those four cases to `it`. Two kinds of case were green on arrival and stay so: the FIFO cases (the semantics existed and batch 0 left them as they were: they check the hand arithmetic of the
// fixture against the core), and FX15c, whose strict-head-of-line answer under `method_grouping` is also the FIFO answer, so it could only fail against a wrong implementation of the new policy.

interface RunRow {
  request_id: string;
  attempt: number;
  visit: number;
  analyzer: string;
  setup_s: number;
  start_s: number;
  end_s: number;
  outcome: string;
}
interface Case {
  case: string;
  derivation: string;
  inputs: L3Input;
  expected: { runs: RunRow[]; busy_s: Record<string, number>; productive_s: Record<string, number> };
}
interface Fixture {
  fixture: string;
  cases: Case[];
}

type Ev = Record<string, number | string>;
const evs = (out: L3Output, type: string): Ev[] => (out.events as unknown as Ev[]).filter((e) => e.type === type);
const key = (e: Ev): string => `${String(e.request_id)}#${String(e.attempt)}#${String(e.visit)}`;
const sortRuns = (runs: readonly RunRow[]): RunRow[] =>
  [...runs].sort((a, b) => a.start_s - b.start_s || (a.analyzer < b.analyzer ? -1 : a.analyzer > b.analyzer ? 1 : 0) || (a.request_id < b.request_id ? -1 : a.request_id > b.request_id ? 1 : 0) || a.attempt - b.attempt);

const FILES = ["FX15_changeover.json", "FX15b_two_instruments.json", "FX15c_strict_head.json"];
const fixtures = FILES.map((f) => readJson<Fixture>("tests", "fixtures", "hand", f));
const byCase = new Map(fixtures.flatMap((f) => f.cases).map((c) => [c.case, c] as const));
const caseOf = (name: string): Case => byCase.get(name) as Case;

const outputs = new Map<string, L3Output>();
const outputOf = (name: string): L3Output => {
  let out = outputs.get(name);
  if (!out) {
    out = runL3(structuredClone(caseOf(name).inputs));
    outputs.set(name, out);
  }
  return out;
};
/** Busy (visit start to visit end, setup included) and productive (run start to run end) seconds per analyzer, from the emitted events. */
const times = (out: L3Output): { busy: Record<string, number>; productive: Record<string, number> } => {
  const startOf = (type: string) => new Map(evs(out, type).map((e) => [key(e), Number(e.t)] as const));
  const visitStart = startOf("visit_started");
  const runStart = startOf("run_started");
  const busy: Record<string, number> = {};
  const productive: Record<string, number> = {};
  for (const f of evs(out, "visit_finished")) {
    const a = String(f.analyzer);
    busy[a] = (busy[a] ?? 0) + Number(f.t) - (visitStart.get(key(f)) as number);
    productive[a] = (productive[a] ?? 0) + Number(f.t) - (runStart.get(key(f)) as number);
  }
  return { busy, productive };
};

describe("SC15 shared HPLC: the fixtures FX15, FX15b and FX15c are in place", () => {
  it("Given the hand fixtures of spec 12.4 Then there are the five cases typed there, and the files hold no policy but fifo and method_grouping", () => {
    expect(fixtures.map((f) => f.fixture)).toEqual(["FX15", "FX15b", "FX15c"]);
    expect([...byCase.keys()]).toEqual(["FX15-fifo", "FX15-grouping", "FX15b-fifo", "FX15b-grouping", "FX15c"]);
    expect([...byCase.values()].map((c) => c.inputs.policy)).toEqual(["fifo", "method_grouping", "fifo", "method_grouping", "method_grouping"]);
  });

  it("Given the files in tests/fixtures/hand Then the discovery pattern of the TS parity test finds the three and FX15d (engine/tests/s4/fx15d_window_setup.test.ts), and tests/fixtures/hand_pending is gone", () => {
    expect(listFiles("tests", "fixtures", "hand").filter((f) => /^FX?\d.*\.json$/.test(f) && /FX15/.test(f))).toEqual([...FILES, "FX15d_setup_in_window_check.json"]);
    expect(listFiles("tests", "fixtures")).not.toContain("hand_pending");
  });

  it("Given each case input Then it validates against trace.schema.json, whose policy enum lists method_grouping since S4 batch 1", () => {
    const ajv = makeAjv();
    for (const c of byCase.values()) expect(isValid(ajv, "trace", c.inputs), `${c.case}: ${JSON.stringify(ajv.errors)}`).toBe(true);
  });
});

describe("SC15 changeover (FX15): titer P, SEC Q and titer R queue at 09:00 on one HPLC with titer loaded, A030 3600 s", () => {
  it("Given FIFO When the queue runs Then P 32400-32460, Q has a setup and runs 36060-36240, R has a setup and runs 39840-39900 (green on arrival: the hand arithmetic meets the existing core)", () => {
    expect(sortRuns(outputOf("FX15-fifo").runs)).toEqual(caseOf("FX15-fifo").expected.runs);
  });

  it("Given FIFO Then the HPLC is busy 7500 s of which 300 s is productive: two setups (green on arrival)", () => {
    const { busy, productive } = times(outputOf("FX15-fifo"));
    expect([busy, productive]).toEqual([caseOf("FX15-fifo").expected.busy_s, caseOf("FX15-fifo").expected.productive_s]);
  });

  it("Given method_grouping When the queue runs Then P 32400-32460, R 32460-32520 with no setup, and Q has one setup and runs 36120-36300", () => {
    expect(sortRuns(outputOf("FX15-grouping").runs)).toEqual(caseOf("FX15-grouping").expected.runs);
  });

  it("Given method_grouping Then the HPLC is busy 3900 s: one setup, 3600 s less than FIFO", () => {
    const { busy, productive } = times(outputOf("FX15-grouping"));
    expect([busy, productive]).toEqual([caseOf("FX15-grouping").expected.busy_s, caseOf("FX15-grouping").expected.productive_s]);
  });
});

describe("SC15 two instruments (FX15b): AN-1 holds method T, AN-2 holds method S, S1 is queued before T1", () => {
  it("Given FIFO When the queue runs Then S1 goes to AN-1 with a setup and T1 to AN-2 with a setup, both running 33300-33900 (green on arrival)", () => {
    expect(sortRuns(outputOf("FX15b-fifo").runs)).toEqual(caseOf("FX15b-fifo").expected.runs);
    const { busy, productive } = times(outputOf("FX15b-fifo"));
    expect([busy, productive]).toEqual([caseOf("FX15b-fifo").expected.busy_s, caseOf("FX15b-fifo").expected.productive_s]);
  });

  it("Given method_grouping When the queue runs Then AN-1 takes T1 and AN-2 takes S1, both without setup, 32400-33000 (machine-first dispatch)", () => {
    expect(sortRuns(outputOf("FX15b-grouping").runs)).toEqual(caseOf("FX15b-grouping").expected.runs);
  });

  it("Given method_grouping Then each instrument is busy 600 s, all of it productive, against 1500 s each under FIFO", () => {
    const { busy, productive } = times(outputOf("FX15b-grouping"));
    expect([busy, productive]).toEqual([caseOf("FX15b-grouping").expected.busy_s, caseOf("FX15b-grouping").expected.productive_s]);
  });
});

describe("SC15 strict head of line (FX15c): one instrument, window 09:15-09:25, A and B method T, C method S", () => {
  // Green on arrival, and it stays a guard: under FIFO, strict head of line also keeps C behind B, so the unbuilt policy gave this answer by accident. The real policy keeps it green;
  // a rule that lets C run at 09:10 (33000-33300, a backfill) fails it, and so does a machine that skips B and takes the next entry.
  it("Given method_grouping When B does not clear the window Then the machine stays idle: A 32400-33000, B 33900-34500, C 34500-34800, and C does not run at 09:10", () => {
    const runs = sortRuns(outputOf("FX15c").runs);
    expect(runs).toEqual(caseOf("FX15c").expected.runs);
    expect(runs.find((r) => r.request_id === "C")?.start_s).not.toBe(33000);
  });

  it("Given method_grouping Then the busy time is the productive time, 1500 s: no setup and the window is not busy time", () => {
    const { busy, productive } = times(outputOf("FX15c"));
    expect([busy, productive]).toEqual([caseOf("FX15c").expected.busy_s, caseOf("FX15c").expected.productive_s]);
  });
});
