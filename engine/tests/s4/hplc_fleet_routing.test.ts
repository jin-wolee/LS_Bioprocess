import { describe, expect, it } from "vitest";
import { runL3 } from "../../src/analysis.ts";
import type { L3Input } from "../../src/analysis.ts";
import type { Event } from "../../src/generated/event.schema";
import { routeConfig } from "../../src/measure.ts";
import { loadProfile } from "../../src/profiles.ts";
import type { Profile } from "../../src/profiles.ts";
import { runScenario, setupOf, visitsFor } from "../../src/run.ts";
import { rawConfigOf } from "../support/raw_run.ts";
import { SMALL, configOf, lookup, runOf } from "../support/scenarios.ts";

// S4 batch 2a, the shared HPLC in the engine (spec 12.2 rule R5): routing by the stage field `applies_to`, one instrument per group, the setup table, the measurement lookup by group and method, and the
// load-time refusals of rule R14 that belong to the fleet. Expected values are typed by hand from the profile files (allinone_atline: group AIO, 270 s; hplc_titer_sec: group HPLC, titer 60 s,
// SEC 180 s, changeover 3600 s) and from rule R5; none is read from the code under test.

const AIO = "allinone_atline";
const SPLIT = "split_cellcounter_metabolite";
const HTS = "hplc_titer_sec";
const TITER = "protein_a_titer";
const SEC = "sec_purity";
const fleet = (list: string[], menu: string = AIO) => configOf("default", { profiles: { analyzer: menu }, settings: { ...SMALL, analyzer_count: list.length }, fields: { analyzer_profiles: list } as never });
const alone = (count: number) => configOf("default", { profiles: { analyzer: HTS }, settings: { ...SMALL, analyzer_count: count } });
const pairs = [{ from_method: TITER, to_method: SEC, seconds: 3600 }, { from_method: SEC, to_method: TITER, seconds: 3600 }];

describe("Rule R5, instruments: one instrument per group of a profile's stages", () => {
  it("Given the all-in-one beside hplc_titer_sec Then two instruments: AN-1 (AIO) and AN-2, which serves the group HPLC from its first stage (titer); the plan has three stages", () => {
    const cfg = fleet([AIO, HTS]);
    expect(cfg.analysis.instruments).toEqual([{ id: "AN-1", stage: 0, profile: AIO }, { id: "AN-2", stage: 1, profile: HTS }]);
    expect(cfg.analysis.route.map((s) => [s.group, s.method_id])).toEqual([["AIO", undefined], ["HPLC", TITER], ["HPLC", SEC]]);
  });

  it("Given that fleet When the L3 input is built Then the HPLC starts with the method of the first stage of its group, and the all-in-one with none", () => {
    expect(runScenario(fleet([AIO, HTS])).l3Input.analyzers).toEqual([{ id: "AN-1", group: "AIO", initial_method: null }, { id: "AN-2", group: "HPLC", initial_method: TITER }]);
  });

  it("Given two analyzers of hplc_titer_sec Then two instruments, not four: AN-1 and AN-2, both the group HPLC with titer loaded", () => {
    const cfg = alone(2);
    expect(cfg.analysis.instruments).toEqual([{ id: "AN-1", stage: 0, profile: HTS }, { id: "AN-2", stage: 0, profile: HTS }]);
    expect(runScenario(cfg).l3Input.analyzers).toEqual([{ id: "AN-1", group: "HPLC", initial_method: TITER }, { id: "AN-2", group: "HPLC", initial_method: TITER }]);
  });

  it("Given [split, hplc_titer_sec, split] Then the numbering runs group by group: CELL, HPLC, CELL, then CHEM twice (the shared group counts once)", () => {
    const groups = runScenario(fleet([SPLIT, HTS, SPLIT], SPLIT)).l3Input.analyzers.map((a) => [a.id, a.group]);
    expect(groups).toEqual([["AN-1", "CELL"], ["AN-2", "HPLC"], ["AN-3", "CELL"], ["AN-4", "CHEM"], ["AN-5", "CHEM"]]);
  });
});

describe("Rule R5, setup table: for each group, setup_s of the profile for every ordered pair of different methods", () => {
  it("Given hplc_titer_sec (alone, or beside the all-in-one, or twice) Then titer to SEC and SEC to titer, 3600 s each (A030), once per group", () => {
    expect(runScenario(alone(1)).l3Input.setup).toEqual(pairs);
    expect(runScenario(alone(2)).l3Input.setup).toEqual(pairs);
    expect(runScenario(fleet([AIO, HTS])).l3Input.setup).toEqual(pairs);
  });

  it("Given a group with one method (hplc) or none (the default fleet) Then the table stays empty, as it always was", () => {
    expect(runScenario(fleet([AIO, "hplc"])).l3Input.setup).toEqual([]);
    expect(runScenario(configOf("default", { settings: SMALL })).l3Input.setup).toEqual([]);
  });
});

describe("Rule R5, routing: a request visits the stages whose applies_to names its kind, in plan order", () => {
  const route = () => fleet([AIO, HTS]).analysis.route;

  it("Given a reactor request Then the all-in-one and the titer stage, and the SEC stage is not visited", () => {
    expect(visitsFor(route(), "reactor")).toEqual([{ group: "AIO", service_s: 270 }, { group: "HPLC", service_s: 60, method_id: TITER }]);
  });

  it("Given a pool request Then the titer stage and then the SEC stage, with no transfer between them (4.5.4 has none between profiles)", () => {
    expect(visitsFor(route(), "pool")).toEqual([{ group: "HPLC", service_s: 60, method_id: TITER }, { group: "HPLC", service_s: 180, method_id: SEC }]);
  });

  it("Given a stage that names no applies_to Then it applies to the reactor only, so every profile written before S4 reads as it did", () => {
    expect(route().map((s) => s.applies_to)).toEqual([["reactor"], ["reactor", "pool"], ["pool"]]);
    expect(visitsFor(fleet([SPLIT], SPLIT).analysis.route, "reactor").map((v) => [v.group, v.transfer_s])).toEqual([["CELL", undefined], ["CHEM", 60]]);
    expect(visitsFor(fleet([SPLIT], SPLIT).analysis.route, "pool")).toEqual([]);
  });

  it("Given a hand L3 input of one pool request (draw 10:00) on an idle HPLC with titer loaded Then the titer run ends at 36060 and the SEC run starts after the changeover: 39660 to 39840", () => {
    // FX12p timetable (spec 12.4): titer 60 s from 36000, the SEC visit joins the same queue at 36060 (no transfer), setup 3600 s, SEC 180 s: the SEC result is 3840 s after the draw.
    const stages = route();
    const hand: L3Input = {
      schema_version: "1", engine_version: "0.1.0", seed: 1, policy: "fifo",
      analyzers: [{ id: "AN-1", group: "HPLC", initial_method: TITER }],
      setup: setupOf(stages),
      windows: [],
      requests: [{ request_id: "P1-S1", seq: 1, arrive_s: 36000, visits: visitsFor(stages, "pool") }],
      forced_outcomes: [],
    };
    expect(runL3(hand).runs.map((r) => [r.visit, r.setup_s, r.start_s, r.end_s])).toEqual([[1, 0, 36000, 36060], [2, 3600, 39660, 39840]]);
  });
});

describe("Rule R5, measurement: a run's stage is found by the group and method of its visit, not by the visit number", () => {
  it("Given hplc_titer_sec listed before the all-in-one Then a sample's first visit measures titer on the HPLC and its second visit the panel on the AIO (the second visit is the third stage of the plan)", () => {
    // Plan [titer, SEC, AIO]; the reactor visits are plan stages 0 and 2. Read by visit number, visit 2 would be the SEC stage and measure sec_hmw, which a culture state does not have.
    const events = runScenario(fleet([HTS, AIO])).events;
    const analytes = (visit: number) => [...new Set(events.filter((e): e is Extract<Event, { type: "result_measured" }> => e.type === "result_measured" && e.visit === visit).map((e) => e.analyte))];
    expect(analytes(1)).toEqual(["titer"]);
    expect(analytes(2).sort()).toEqual(["glucose", "glutamine", "lactate", "ph", "vcd", "viability"]);
  });

  it("Given the all-in-one beside hplc_titer_sec Then a sample whose two visits pass is closed: the count that closes it is the visits of its request (2), not the stages of the plan (3)", () => {
    const run = runOf("default", { profiles: { analyzer: AIO }, settings: { ...SMALL, analyzer_count: 2 }, fields: { analyzer_profiles: [AIO, HTS] } as never });
    const passed = new Map<string, number>();
    for (const r of run.runs) if (r.outcome === "qc_passed") passed.set(r.request_id, (passed.get(r.request_id) ?? 0) + 1);
    const done = [...passed].filter(([, n]) => n === 2).map(([id]) => id).sort();
    expect(done.length).toBeGreaterThan(10);
    expect(run.samples.filter((s) => s.state === "closed").map((s) => s.sample_id).sort()).toEqual(done);
  });
});

describe("Rule R5, analytes: a stage's analytes must be known to the source of each kind it applies to", () => {
  const sec = (patch: (stage: NonNullable<Profile["route"]>[number]) => void): Profile => {
    const p = structuredClone(lookup("analyzer", HTS) as Profile);
    patch((p.route ?? [])[1] as NonNullable<Profile["route"]>[number]);
    return loadProfile(p, "analyzer");
  };

  it("Given hplc_titer_sec Then sec_hmw is accepted for the stage that applies to pool only, and titer for the stage that applies to reactor and pool", () => {
    expect(routeConfig(loadProfile(lookup("analyzer", HTS), "analyzer")).map((s) => s.analytes.map((a) => a.id))).toEqual([["titer"], ["sec_hmw"]]);
  });

  it("Given a SEC stage that also applies to the reactor Then sec_hmw is refused: a culture state has no such value", () => {
    expect(() => routeConfig(sec((st) => { st.applies_to = ["reactor", "pool"]; }))).toThrow(/unknown analyte sec_hmw/);
  });

  it("Given a pool-only stage that names an analyte neither source knows Then it is refused at load, naming the analyte", () => {
    expect(() => routeConfig(sec((st) => { (st.analytes[0] as { id: string }).id = "hmw"; }))).toThrow(/unknown analyte hmw/);
  });
});

describe("Rule R14, refusals of the fleet", () => {
  it("Given hplc beside hplc_titer_sec Then the load is refused for one group in two profiles (the check of 4.5.3 reads profiles, not stages; green on arrival)", () => {
    expect(() => configOf("default", { profiles: { analyzer: "hplc" }, settings: { ...SMALL, analyzer_count: 2 }, fields: { analyzer_profiles: ["hplc", HTS] } as never })).toThrow(
      "scenario default: analyzer profiles hplc and hplc_titer_sec both name the group HPLC; a group is the pool of one stage of one profile, so the names must differ",
    );
  });

  it("Given raw_layer and a profile whose stages share a group Then the load is refused, naming the group and its two stages", () => {
    const shared = () => rawConfigOf("default", { settings: { ...SMALL, analyzer_count: 2 }, fields: { analyzer_profiles: [AIO, HTS] } as never });
    expect(shared).toThrow(
      "scenario default: raw_layer cannot be combined with the group HPLC, which holds the stages protein_a_titer and sec_purity of one instrument; the raw layer maps one instrument to one stage (spec section 12.2, rule R14)",
    );
  });

  it("Given raw_layer and a mixed fleet whose groups are all distinct Then the load is not refused (the refusal is for a shared group only; green on arrival)", () => {
    expect(() => rawConfigOf("default", { settings: { ...SMALL, analyzer_count: 2 }, fields: { analyzer_profiles: [AIO, "hplc"] } as never })).not.toThrow();
  });
});

describe("The policy method_grouping in the scenario loader (spec 12.2 rule R5, 'Where it enters')", () => {
  it("Given queue_policy method_grouping Then the config and the L3 input carry it", () => {
    const cfg = configOf("default", { queue_policy: "method_grouping", settings: SMALL });
    expect(cfg.policy).toBe("method_grouping");
    expect(runScenario(cfg).l3Input.policy).toBe("method_grouping");
  });

  it("Given a queue_policy outside the list Then the loader names the three values", () => {
    expect(() => configOf("default", { queue_policy: "lifo", settings: SMALL })).toThrow("scenario: queue_policy must be one of fifo, edf, method_grouping");
  });
});
