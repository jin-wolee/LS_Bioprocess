import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fleetProblems } from "../../src/fleet.ts";
import type { FleetEntry } from "../../src/fleet.ts";
import { routeConfig } from "../../src/measure.ts";
import { loadProfile } from "../../src/profiles.ts";
import type { Profile } from "../../src/profiles.ts";
import { loadScenario } from "../../src/scenario.ts";
import { ROOT, listFiles } from "../support/paths.ts";
import { lookup, patched, rawScenario } from "../support/scenarios.ts";
import { makeAjv, rejected } from "../support/schemas.ts";

// S4 batch 1: the analyzer profile `hplc_titer_sec` (spec 12.2 rule R5; ledger bundle A235). Expected values are typed by hand from rule R5 and the ledger entries A028, A029, A030, A229 and A235:
// two stages in the group HPLC (one instrument, two methods), the titer stage for reactor and pool samples, the SEC stage for pool samples only, the changeover A030 of 60 min = 3600 s.
// The data checks are green on arrival (the file is the deliverable of this batch). What needs engine code that does not exist yet is `it.fails`: the measurement lookup by group and method, which
// knows only the analytes of a culture state, so it refuses `sec_hmw` (S4 batch 2).

const profile = (): Profile => lookup("analyzer", "hplc_titer_sec") as Profile;
const entry = (id: string): FleetEntry => {
  const p = lookup("analyzer", id) as Profile;
  return { id: p.profile_id, stages: (p.route ?? []).map((s) => ({ group: s.group, analytes: s.analytes.map((a) => a.id) })) };
};

describe("Profile hplc_titer_sec: the data of rule R5", () => {
  it("Given the file Then it is schema-valid, its ids are ledger ids, and its bundle is A235", () => {
    expect(rejected(makeAjv(), "profile", profile())).toBe(false);
    expect([profile().profile_id, profile().kind, profile().bundle]).toEqual(["hplc_titer_sec", "analyzer", "A235"]);
  });

  it("Given its route Then two stages name the group HPLC, one per method: protein_a_titer measuring titer and sec_purity measuring sec_hmw", () => {
    const route = profile().route ?? [];
    expect(route.map((s) => [s.group, s.method_id, s.analytes.map((a) => a.id)])).toEqual([["HPLC", "protein_a_titer", ["titer"]], ["HPLC", "sec_purity", ["sec_hmw"]]]);
  });

  it("Given applies_to Then the titer stage serves reactor and pool samples and the SEC stage pool samples only", () => {
    expect((profile().route ?? []).map((s) => s.applies_to)).toEqual([["reactor", "pool"], ["pool"]]);
  });

  it("Given its parameters Then the titer run is 60 s (A028), the SEC run 180 s (A229), the injection 20 uL (A029) and the changeover 3600 s (A030), each with its ledger id", () => {
    const p = profile();
    const route = p.route ?? [];
    expect(route.map((s) => p.params[s.service])).toEqual([{ value: 60, unit: "s", ref: "A028" }, { value: 180, unit: "s", ref: "A229" }]);
    expect(p.params.sample_volume_ul).toEqual({ value: 20, unit: "uL", ref: "A029" });
    expect(p.params.setup_s).toEqual({ value: 3600, unit: "s", ref: "A030" });
  });

  it("Given the profile files of the repository Then only hplc_titer_sec names applies_to: every earlier profile reads as before (rule R12)", () => {
    const named = ["bioreactor", "analyzer", "staff"].flatMap((kind) => listFiles("data", "scenarios", "profiles", kind).filter((f) => readFileSync(join(ROOT, "data", "scenarios", "profiles", kind, f), "utf8").includes("applies_to")).map((f) => `${kind}/${f}`));
    expect(named).toEqual(["analyzer/hplc_titer_sec.json"]);
  });

  it("Given hplc.json Then it is byte-identical to the file at the start of S4 batch 1 (clarification C46: F8 pins two visits and seven results for the all-in-one beside it)", () => {
    // sha-256 taken with `shasum -a 256` on the file at the start of S4 batch 1, before any edit
    expect(createHash("sha256").update(readFileSync(join(ROOT, "data", "scenarios", "profiles", "analyzer", "hplc.json"))).digest("hex")).toBe("08762691f27b7082b48ad086564bdc01f36a375d0eec45b075b8db509cd6c497");
  });
});

describe("Profile hplc_titer_sec: rule B and a shared group (spec 4.5.3, S4 note)", () => {
  const menu = entry("allinone_atline");

  it("Given the all-in-one beside hplc_titer_sec Then the check of the two lists finds no problem: one profile's two stages sharing a group are one instrument (green on arrival)", () => {
    expect(fleetProblems([entry("allinone_atline"), entry("hplc_titer_sec")], menu)).toEqual([]);
  });

  it("Given hplc beside hplc_titer_sec Then the lists are refused for one group and one analyte in two profiles (green on arrival: the check of 4.5.3 reads profiles, not stages)", () => {
    const found = fleetProblems([entry("hplc"), entry("hplc_titer_sec")], entry("hplc"));
    expect(found.map((p) => p.kind)).toEqual(["shared_group", "shared_analyte"]);
    expect(found).toMatchObject([{ group: "HPLC", first: { profile: "hplc" }, second: { profile: "hplc_titer_sec" } }, { analyte: "titer" }]);
  });
});

describe("Profile hplc_titer_sec: loading it", () => {
  it.fails("Given the profile When the route is read for the engine Then two stages in the group HPLC with services 60 s and 180 s [red: the measurement lookup knows only the analytes of a culture state and refuses sec_hmw (S4 batch 2, rule R5)]", () => {
    const stages = routeConfig(loadProfile(profile(), "analyzer"));
    expect(stages.map((s) => [s.group, s.method_id, s.service_s, s.analytes.map((a) => a.id)])).toEqual([["HPLC", "protein_a_titer", 60, ["titer"]], ["HPLC", "sec_purity", 180, ["sec_hmw"]]]);
  });

  it.fails("Given the fleet allinone_atline and hplc_titer_sec When the scenario is loaded Then it loads, with 2 analyzers [red: the same refusal of sec_hmw at load (S4 batch 2, rule R5)]", () => {
    const doc = patched(rawScenario("default"), { settings: { reactor_count: 6, bay_size: 6, analyzer_count: 2 }, fields: { analyzer_profiles: ["allinone_atline", "hplc_titer_sec"] } });
    expect(loadScenario(doc, lookup).analysis.analyzers).toEqual(["allinone_atline", "hplc_titer_sec"]);
  });
});
