import { describe, expect, it } from "vitest";
import { clockOffsetsOf } from "../../src/downstream/items.ts";
import { evaluationSettings } from "../../src/evaluate/config.ts";
import { rosterOf, seedInputFromRun } from "../../src/experiments/assembly/from_run.ts";
import type { PoolSample } from "../../src/downstream/items.ts";
import type { Event } from "../../src/generated/event.schema";
import type { StreamKey } from "../../src/rng.ts";
import { canonicalKey } from "../../src/rng.ts";
import { runScenario } from "../../src/run.ts";
import type { ScenarioRun } from "../../src/run.ts";
import { loadProfile } from "../../src/profiles.ts";
import { loadScenario } from "../../src/scenario.ts";
import { H, set } from "../breakout/support.ts";
import { FX12P, POOL_TRUTH_SETTINGS, fx12pDoc } from "../support/fx12p_scenario.ts";
import { readJson } from "../support/paths.ts";
import { SMALL, lookup, patched, rawScenario } from "../support/scenarios.ts";
import { makeAjv, rejected } from "../support/schemas.ts";
import type { Json } from "../support/schemas.ts";

// S4 batch 2, the downstream truth run (spec 12.2 rules R1 to R4, R6, R12, R14; data_model 17.3). Expected values are typed by hand from the rules and the FX12p timetable
// (engine/tests/support/fx12p_scenario.ts); none is read from a run. The two refusals after the run use the default scenario in its small form (six reactors inoculated from 08:00 on day 0 in
// steps of 15 min, so U01 at 8 h; harvest_viability_pct 1 %, so the harvest is the scheduled one; horizon 8 d = 192 h).

const runOf = (doc: Json, onKey?: (k: StreamKey) => void): ScenarioRun => runScenario(loadScenario(doc, lookup), onKey ? { onKey } : {});
const of = <T extends Event["type"]>(run: ScenarioRun, type: T): Extract<Event, { type: T }>[] => run.events.filter((e): e is Extract<Event, { type: T }> => e.type === type);
const DOWNSTREAM_TYPES = ["harvest_item_created", "harvest_split", "cycle_eluted", "pool_formed", "pool_sample_drawn"] as const;
const without = (): Json => set(fx12pDoc(), "downstream", undefined);

describe("R4: the pool sample of FX12p", () => {
  it("Given the pool truth settings at 25 g/L and 2 % When P1-S1 is drawn and measured Then its true state and both results carry those values: the map is the scenario's (A230, A231)", () => {
    const doc = set(set(fx12pDoc(), "settings.pool_titer_g_per_l.value", 25), "settings.pool_sec_hmw_pct.value", 2);
    const run = runOf(doc);
    expect(of(run, "pool_sample_drawn").map((e) => e.true_state)).toEqual([{ titer: 25, sec_hmw: 2 }]);
    expect(of(run, "result_measured").filter((e) => e.request_id === "P1-S1").map((e) => [e.analyte, e.value, e.true_value])).toEqual([["titer", 25, 25], ["sec_hmw", 2, 2]]);
  });

  it("Given P1-S1 When its events are read Then it has one aliquot P1-S1-A1, no plan, no label, no transport and no volume: its request is queued at its draw", () => {
    const run = runOf(fx12pDoc());
    expect(of(run, "pool_sample_drawn").map((e) => [e.sample_id, e.pool_id, e.aliquot_id, e.t])).toEqual([["P1-S1", "P1", "P1-S1-A1", H(FX12P.pool_sample)]]);
    const own = run.events.filter((e) => "sample_id" in e && e.sample_id === "P1-S1").map((e) => e.type);
    expect(own).toEqual(["pool_sample_drawn"]);
    expect(of(run, "request_queued").filter((e) => e.request_id === "P1-S1" && e.visit === 1).map((e) => e.t)).toEqual([H(FX12P.pool_sample)]);
  });

  it("Given the FX12p run with and without its downstream block When the stream keys are listed Then the only new keys are those of P1-S1, its operator drawn with the purpose pool_draw: no existing draw moves", () => {
    const keysWith: StreamKey[] = [];
    const keysWithout: StreamKey[] = [];
    const withRun = runOf(fx12pDoc(), (k) => keysWith.push(k));
    const withoutRun = runOf(without(), (k) => keysWithout.push(k));
    expect(keysWith.filter((k) => k[4] === "pool_draw")).toEqual([[1, "P1-S1", "-", 0, "pool_draw"]]);
    const set_ = (keys: StreamKey[]) => [...new Set(keys.map(canonicalKey))].sort();
    expect(set_(keysWith.filter((k) => k[1] !== "P1-S1"))).toEqual(set_(keysWithout));
    expect(of(withRun, "sample_drawn")).toEqual(of(withoutRun, "sample_drawn"));
  });
});

describe("Data model 17.3: the events of the downstream items", () => {
  it("Given the FX12p run Then every event of its truth log is valid against event.schema.json", () => {
    const ajv = makeAjv();
    const bad = runOf(fx12pDoc()).events.filter((e) => rejected(ajv, "event", e)).map((e) => e.type);
    expect(bad).toEqual([]);
  });

  it("Given the FX12p run When it is observed Then pool_sample_drawn keeps every field but its hidden true_state, and the other four types are observed whole", () => {
    const run = runOf(fx12pDoc());
    const seen = run.observable.filter((e) => e.type === "pool_sample_drawn");
    expect(seen.map((e) => Object.keys(e).sort())).toEqual([["aliquot_id", "operator_id", "pool_id", "sample_id", "t", "type"]]);
    for (const type of ["harvest_item_created", "harvest_split", "cycle_eluted", "pool_formed"] as const) expect(run.observable.filter((e) => e.type === type)).toEqual(of(run, type));
  });

  it("Given the FX12p scenario without its downstream block (rule R12) Then the run has none of the five types, no pool samples and no pool request", () => {
    const run = runOf(without());
    expect(run.events.filter((e) => (DOWNSTREAM_TYPES as readonly string[]).includes(e.type))).toEqual([]);
    expect(run.pools).toBeUndefined();
    expect(run.l3Input.requests.filter((r) => r.request_id === "P1-S1")).toEqual([]);
  });
});

describe("R6 and R14: checkDownstream, after the process run", () => {
  const small = (settings: Record<string, number>, delay = 30): Json => {
    const doc = patched(rawScenario("default"), {
      settings: { ...SMALL, analyzer_count: 2, harvest_viability_pct: 1, ...settings },
      fields: {
        analyzer_profiles: ["allinone_atline", "hplc_titer_sec"],
        downstream: {
          cycle_plan: [{ unit_id: "U01", cycles: [{ start: { value: 0, unit: "min", ref: "A232" }, end: { value: 120, unit: "min", ref: "A232" } }] }],
          pooling_plan: [{ pool_id: "P1", cycles: ["C-B-U01-1"], formed_after: { value: 30, unit: "min", ref: "A233" } }],
          pool_sample_delay: { value: delay, unit: "min", ref: "A234" },
        },
      },
    });
    Object.assign(doc.settings as Json, POOL_TRUTH_SETTINGS());
    return doc;
  };
  const refusal = (doc: Json): string => {
    try {
      runOf(doc);
    } catch (e) {
      return (e as Error).message;
    }
    return "accepted";
  };

  it("Given U01 harvested at 152 h (8 h plus 6 d) and its pool sample drawn at 155 h (one cycle of 2 h, the pool 30 min later, the sample 30 min after that), inside the horizon of 192 h Then the run is accepted (the check passes)", () => {
    expect(refusal(small({}))).toBe("accepted");
    expect(of(runOf(small({})), "pool_sample_drawn").map((e) => [e.sample_id, e.t])).toEqual([["P1-S1", H(155)]]);
  });

  it("Given a production of 9 d, longer than the horizon of 8 d When the run ends Then it is refused: the cycle plan names U01, which the run does not harvest (the horizon came first)", () => {
    expect(refusal(small({ production_days: 9 }))).toMatch(/cycle_plan names U01, which the run does not harvest: it ends at 192 h, the end of the horizon \(A232, spec 12\.2 rule R14\)/);
  });

  it("Given a pool sample delay of 3000 min When the run ends Then it is refused: P1-S1 is drawn at 204.5 h (152 + 2 + 0.5 + 50), after the end of the horizon at 192 h", () => {
    expect(refusal(small({}, 3000))).toMatch(/P1-S1 is drawn at 204\.5 h, after the end of the horizon at 192 h \(horizon_days 8, A189\)/);
  });
});

describe("R14: clock offsets with a downstream block (the assembly)", () => {
  const POOL: PoolSample = { sample_id: "P1-S1", pool_id: "P1", drawn_s: 0, operator_id: "OP-01", aliquot_id: "P1-S1-A1", true_state: { titer: 20, sec_hmw: 1.3 } };

  it("Given a run with pool samples and clock offsets (A049) Then they are refused: the pool results would enter the opportunities of the error injector", () => {
    expect(() => clockOffsetsOf("fx12p", [POOL], { "AN-1": 60 })).toThrow("scenario fx12p: clock_offsets (A049) cannot be set on a scenario with a downstream block: the pool results would enter the opportunities of the error injector, which reads result_measured events (spec 12.2, rule R14)");
  });

  it("Given a run without pool samples Then the offsets pass as they are", () => {
    expect(clockOffsetsOf("default", undefined, { "AN-1": 60 })).toEqual({ "AN-1": 60 });
  });

  it("Given the FX12p run When the input of runSeed is assembled with clock offsets Then it is refused, and without them it is assembled", () => {
    const cfg = loadScenario(fx12pDoc(), lookup);
    const run = runScenario(cfg);
    const settings = {
      scenario_id: "fx12p", staff: loadProfile(lookup("staff", "experienced"), "staff").params, evaluation: evaluationSettings(readJson("data", "scenarios", "evaluation", "default.json")),
      architectures: [], days: FX12P.horizon_days, review: { roster: rosterOf(cfg.sampling), timing: "next_shift_start" as const, reject_also: [] },
    };
    expect(() => seedInputFromRun(run, { ...settings, clock_offsets: { "AN-1": 60 } })).toThrow(/clock_offsets \(A049\) cannot be set on a scenario with a downstream block/);
    expect(() => seedInputFromRun(run, settings)).not.toThrow();
  });
});
