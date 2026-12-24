import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input, L3Run, L3Window } from "../../src/analysis.ts";
import type { Event } from "../../src/generated/event.schema";
import type { Action } from "../../src/experiments/assembly/lab/actions.ts";
import { compare, keptOf, opensAt, truthOf } from "../../src/experiments/assembly/lab/plant.ts";
import type { PlantTruth } from "../../src/experiments/assembly/lab/plant.ts";
import { observe } from "../../src/observe.ts";
import { labData } from "../support/lab_data.ts";
import { mini } from "../support/mini.ts";
import { readJson } from "../support/paths.ts";

// Bug B1 (docs/design/plant_ui.md section 5.3, "An analyzer taken down while it is measuring"): the action at an instant when the analyzer is measuring was answered with prefix_equal false. First the rule on
// a queue small enough to work out by hand (fixtures/analyzer_down_in_run.json); then the truth run of the bundled scenarios with and without the action, with nothing of the records built. The
// instants of the default scenario are seven whole minutes from the one the default plant opens at (day 4 09:16:18, whose `at` is the next whole minute) to 381,600 s, for both analyzers.

type Row = [request: string, analyzer: string, setup_s: number, start_s: number, end_s: number];
type Down = Extract<Action, { kind: "analyzer_down" }>;
interface Case { derivation: string; action: { at: number; from: number; length_min: number }; window: [number, number]; runs: Row[] }
interface Hand {
  analyzers: string[]; service_s: number; arrivals: Record<string, number>; without_action: { runs: Row[] }; cases: (Case & { name: string })[];
  setup_case: Case & { initial_method: string; method: string; setup_s: number; arrivals: Record<string, number> };
  two_analyzers_case: Case & { analyzers: string[] };
}
const hand = readJson<Hand>("engine", "tests", "plant", "fixtures", "analyzer_down_in_run.json");

const queue = (analyzers: string[], arrivals: Record<string, number>, method?: { loaded: string; needed: string; setup_s: number }): L3Input =>
  mini({
    analyzers: analyzers.map((id) => ({ id, group: "G", initial_method: method?.loaded ?? null })),
    setup: method ? [{ from_method: method.loaded, to_method: method.needed, seconds: method.setup_s }] : [],
    requests: Object.entries(arrivals).map(([request_id, arrive_s], i) => ({ request_id, seq: i + 1, arrive_s, visits: [{ group: "G", service_s: hand.service_s, ...(method && { method_id: method.needed }) }] })),
  });
const rows = (runs: readonly L3Run[]): Row[] => runs.map((r): Row => [r.request_id, r.analyzer, r.setup_s, r.start_s, r.end_s]).sort((a, b) => (a[0] < b[0] ? -1 : 1));

/** What the plant does with one window, on the hand queue: the runs without it, the instant it opens at, the runs with it. */
const acted = (input: L3Input, c: Case) => {
  const past = runL3(input);
  const action: Down = { kind: "analyzer_down", analyzer: "AN-1", ...c.action };
  const start_s = opensAt(past.runs, action);
  const window: L3Window = { analyzer: "AN-1", start_s, end_s: start_s + c.action.length_min * 60, kind: "maintenance" };
  return { past, window, out: runL3({ ...input, windows: [window] }) };
};
const holds = (input: L3Input, c: Case): void => {
  const { past, window, out } = acted(input, c);
  expect([window.start_s, window.end_s]).toEqual(c.window);
  expect(rows(out.runs)).toEqual(c.runs);
  expect(out.events.filter((e) => e.type === "maintenance_started" || e.type === "maintenance_ended").map((e) => e.t)).toEqual(c.window);
  expect(before(out.events, c.action.at)).toEqual(before(past.events, c.action.at));
  for (const r of out.runs) expect(r.analyzer === "AN-1" && r.start_s - r.setup_s < window.end_s && window.start_s < r.end_s, `${r.request_id} meets the window`).toBe(false);
};

describe("the hand queue: a run in progress finishes, then the window opens with its full length", () => {
  it("Given no action Then the runs are the ones worked out by hand", () => {
    expect(rows(runL3(queue(hand.analyzers, hand.arrivals)).runs)).toEqual(hand.without_action.runs);
  });

  it.each(hand.cases.map((c) => [c.name, c] as const))("Given the action %s Then the window, its events and every run are the ones worked out by hand, and nothing before the action changed", (_name, c) => {
    holds(queue(hand.analyzers, hand.arrivals), c);
  });

  it("Given a visit in its setup when the action comes Then the visit has begun: setup and run finish first", () => {
    const c = hand.setup_case;
    holds(queue(hand.analyzers, c.arrivals, { loaded: c.initial_method, needed: c.method, setup_s: c.setup_s }), c);
  });

  it("Given a run on the other analyzer Then it does not hold the window", () => {
    holds(queue(hand.two_analyzers_case.analyzers, hand.arrivals), hand.two_analyzers_case);
  });
});

const data = labData();
const RUN = { schema_version: "1" as const, settings: {}, architectures: ["a_manual"], seeds: [1] };

const truth = (actions: Action[], scenario = "default", seed = 1): PlantTruth => {
  const made = truthOf(data, { run: { ...RUN, scenario }, seed, actions });
  if (!made.ok) throw new Error(made.message);
  return made.truth;
};
const down = (analyzer: string, at: number, length_min = 60, from = at): Down => ({ kind: "analyzer_down", at, analyzer, from, length_min });
const windowsOf = (t: PlantTruth): L3Window[] => t.run.l3Input.windows.filter((w) => w.kind === "maintenance");

// `seq` of a request_queued is the queue's own ordinal and moves by two for one more window (plant_ui.md section 5.5, "Found in P6a")
function before(events: readonly Event[], at: number): Event[] {
  return events.filter((e) => e.t < at).map((e) => (e.type === "request_queued" ? { ...e, seq: 0 } : e));
}
const inProgress = (runs: readonly L3Run[], analyzer: string, at: number): L3Run | undefined => runs.find((r) => r.analyzer === analyzer && r.start_s - r.setup_s < at && at < r.end_s);

const INSTANTS = [379_020, 379_500, 379_920, 380_340, 380_760, 381_180, 381_600];
const CASES = INSTANTS.flatMap((at) => ["AN-1", "AN-2"].map((analyzer) => [at, analyzer] as const));

describe("an analyzer taken down at the action's own instant, in the default scenario", () => {
  const base = truth([]);

  it("Given the fourteen instants Then most of them find a run in progress on the analyzer, or this file says nothing", () => {
    expect(CASES.filter(([at, analyzer]) => inProgress(base.run.runs, analyzer, at)).length).toBeGreaterThan(7);
  });

  it.each(CASES)("Given the action at %i s on %s Then the truth log and the observable events before it are those of the run without it, and the answer says prefix_equal", (at, analyzer) => {
    const now = truth([down(analyzer, at)]);
    expect(before(now.run.events, at)).toEqual(before(base.run.events, at));
    expect(observe(before(now.run.events, at))).toEqual(observe(before(base.run.events, at)));
    expect(compare(keptOf(base), now.spec.actions, now.run.events).checks).toEqual({ prefix_equal: true, truth_equal: null });
  });

  it.each(CASES)("Given the action at %i s on %s Then the window opens at the end of the run in progress, or at once, lasts an hour, and no run meets it; the run in progress is the one it was", (at, analyzer) => {
    const now = truth([down(analyzer, at)]);
    const busy = inProgress(base.run.runs, analyzer, at);
    const start_s = busy?.end_s ?? at;
    expect(windowsOf(now)).toEqual([{ analyzer, start_s, end_s: start_s + 3600, kind: "maintenance" }]);
    expect(now.run.runs.filter((r) => r.analyzer === analyzer && r.start_s - r.setup_s < start_s + 3600 && start_s < r.end_s)).toEqual([]);
    if (busy) expect(now.run.runs).toContainEqual(busy);
    expect(now.spec.actions).toEqual([down(analyzer, at)]); // the reader's list keeps the instant the reader gave
  });

  it("Given a window hours ahead Then it is the one asked for: there is no run to wait for", () => {
    expect(windowsOf(truth([down("AN-1", 379_500, 60, 379_500 + 5 * 3600)]))).toEqual([{ analyzer: "AN-1", start_s: 397_500, end_s: 401_100, kind: "maintenance" }]);
  });
});

describe("several actions, and other scenarios", () => {
  const asked = (previous: PlantTruth, next: PlantTruth) => compare(keptOf(previous), next.spec.actions, next.run.events).checks.prefix_equal;

  it("Given AN-1 down, then a feed, then AN-2 down, each while its analyzer measures Then each step leaves the past of its instant alone, and so does undoing the first", () => {
    const list: Action[] = [down("AN-1", 379_500, 20), { kind: "add_feed", at: 380_340, unit_id: "U05" }, down("AN-2", 380_760, 20)];
    const steps = [0, 1, 2, 3].map((n) => truth(list.slice(0, n)));
    for (const n of [1, 2, 3]) expect(asked(steps[n - 1] as PlantTruth, steps[n] as PlantTruth), `step ${n}`).toBe(true);
    expect(asked(steps[3] as PlantTruth, truth(list.slice(1))), "undo of the first").toBe(true);
    expect(asked(steps[3] as PlantTruth, truth(list.slice(0, 2))), "undo of the last").toBe(true);
  });

  it("Given both analyzers down at one instant, both measuring Then each waits for its own run (379,750 s and 379,618 s) and the past stands", () => {
    const base = truth([]);
    const both = truth([down("AN-2", 379_500), down("AN-1", 379_500)]);
    expect(windowsOf(both).map((w) => [w.analyzer, w.start_s])).toEqual([["AN-1", inProgress(base.run.runs, "AN-1", 379_500)?.end_s], ["AN-2", inProgress(base.run.runs, "AN-2", 379_500)?.end_s]]);
    expect(asked(base, both)).toBe(true);
  });

  it.each([60, 480, 1440, 100_000])("Given sc03_feed_in_gap at 900,900 s, AN-1 measuring, and a window of %i min Then prefix_equal is true", (length_min) => {
    const base = truth([], "sc03_feed_in_gap");
    expect(inProgress(base.run.runs, "AN-1", 900_900)).toBeDefined();
    expect(asked(base, truth([down("AN-1", 900_900, length_min)], "sc03_feed_in_gap"))).toBe(true);
  });

  it("Given SC10 and AN-2 in an hour of changeover, taken down 50 min later Then the window waits for the visit that had begun: the longest run counts its setup", () => {
    const base = truth([], "sc10_pool_genealogy");
    const [at, from] = [1_327_620, 1_330_620];
    const busy = inProgress(base.run.runs, "AN-2", at) as L3Run;
    expect([busy.setup_s, at < busy.start_s, from < busy.end_s]).toEqual([3600, true, true]);
    const now = truth([down("AN-2", at, 60, from)], "sc10_pool_genealogy");
    expect(windowsOf(now).map((w) => w.start_s)).toEqual([busy.end_s]);
    expect(asked(base, now)).toBe(true);
  });
});
