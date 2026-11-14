import { describe, expect, it } from "vitest";
import { loadSharedHplcCase, parseSharedHplcConfig } from "../../src/experiments/assembly/shared_hplc_config.ts";
import { readJson } from "../support/paths.ts";
import { lookup, rawScenario } from "../support/scenarios.ts";
import type { Json } from "../support/schemas.ts";

// S4 batch 4, the config of SC15 (spec 12.5): the seed list and the cases, and the third kind of `set`, `profile.<profile_id>.<parameter>`, which replaces a parameter that exists already in a profile the
// scenario loads, in the unit of the parameter and with the ref it has (A030 for the changeover), so that no ledger value is added. Each refusal below is typed from that sentence.
// S4 batch 7b1 (review finding FK-3): the queue policy of a case is `{value, ref}` and carries the ledger id A035, as every input of the cases does.

const SETUP = "profile.hplc_titer_sec.setup_s";
const A030 = (value: number, extra: Json = {}): Json => ({ value, unit: "s", ref: "A030", ...extra });
const POLICY = (value: string, extra: Json = {}): Json => ({ value, ref: "A035", ...extra });
const CASE = (set: Json = { [SETUP]: A030(1800) }, extra: Json = {}): Json => ({ case_id: "c", scenario: "sc10_pool_genealogy", policy: POLICY("fifo"), set, ...extra });
const SEEDS = Array.from({ length: 20 }, (_, i) => 5000 + 7 * i);
const doc = (cases: Json[], extra: Json = {}): Json => ({ schema_version: "1", experiment_id: "x", seeds: SEEDS, cases, ...extra });
const parsed = (cases: Json[], extra: Json = {}) => parseSharedHplcConfig(doc(cases, extra), 20);

describe("SC15 Shared HPLC, the config: the seed list and the shape of a case", () => {
  it("Given a document of one case with a policy and the A030 sweep When it is read Then the case is kept as it is and the seeds are the 20 listed", () => {
    const c = parsed([CASE()]);
    expect(c.cases).toEqual([{ case_id: "c", scenario: "sc10_pool_genealogy", policy: "fifo", policy_ref: "A035", set: { [SETUP]: A030(1800) } }]);
    expect(c.seeds).toEqual(SEEDS);
  });

  it.each([
    ["an unknown key", () => parsed([CASE()], { extra: 1 }), /unknown key extra/],
    ["a case with an unknown key", () => parsed([CASE(undefined, { speed: 2 })]), /unknown key speed in a case/],
    ["fewer seeds than the A103 minimum", () => parsed([CASE()], { seeds: [1, 2, 3] }), /at least 20 seeds/],
    ["a date-shaped seed", () => parsed([CASE()], { seeds: [...SEEDS.slice(1), 20261110] }), /date-shaped/],
    ["a case with no policy", () => parsed([CASE(undefined, { policy: undefined })]), /c: policy must be \{value, ref\}: the queue policy and its ledger id/],
    ["a policy that is a bare string, as before the id was carried", () => parsed([CASE(undefined, { policy: "fifo" })]), /c: policy must be \{value, ref\}/],
    ["a policy with an empty name", () => parsed([CASE(undefined, { policy: POLICY("") })]), /c: policy value must be a non-empty string/],
    ["a policy whose ref is no ledger id", () => parsed([CASE(undefined, { policy: POLICY("fifo", { ref: "queue" }) })]), /c: policy ref queue is not a ledger id \(A### or S###\)/],
    ["a policy with no ref", () => parsed([CASE(undefined, { policy: { value: "fifo" } })]), /c: policy ref undefined is not a ledger id/],
    ["a policy with an unknown key", () => parsed([CASE(undefined, { policy: POLICY("fifo", { unit: "category" }) })]), /unknown key unit in a policy/],
    ["a case listed twice", () => parsed([CASE(), CASE()]), /case c is listed twice/],
    ["a set path that is not profile.<id>.<parameter>", () => parsed([CASE({ "inputs.x": A030(1) })]), /inputs\.x, which is not profile\.<profile_id>\.<parameter>/],
    ["a set value that is a bare number", () => parsed([CASE({ [SETUP]: 1800 })]), /not \{value, unit, ref\}/],
  ])("Given %s When the document is read Then it is refused", (_title, read, why) => {
    expect(read).toThrow(why);
  });
});

describe("SC15 Shared HPLC, the third kind of set: a parameter of a profile", () => {
  const load = (c: Json, scenario: Json = rawScenario("sc10_pool_genealogy")) => loadSharedHplcCase(parsed([c]).cases[0] as never, scenario, lookup);

  it("Given the A030 sweep at 7200 s and the policy method_grouping When the case is loaded Then the scenario has that policy and the stage of the HPLC has 7200 s of setup", () => {
    const sc = load(CASE({ [SETUP]: A030(7200) }, { policy: POLICY("method_grouping") }));
    expect(sc.policy).toBe("method_grouping");
    expect(sc.analysis.route.filter((s) => s.group === "HPLC").map((s) => s.setup_s)).toEqual([7200, 7200]);
  });

  it("Given a case that sets nothing When it is loaded Then the setup is the profile's own, 3600 s (A030 in data/scenarios/profiles/analyzer/hplc_titer_sec.json)", () => {
    expect(load(CASE({})).analysis.route.filter((s) => s.group === "HPLC").map((s) => s.setup_s)).toEqual([3600, 3600]);
  });

  it.each([
    ["a parameter the profile does not have", { "profile.hplc_titer_sec.setup_min": { value: 30, unit: "min", ref: "A030" } }, /has no parameter setup_min/],
    ["a unit other than the parameter's (30 min for a parameter in s)", { [SETUP]: { value: 30, unit: "min", ref: "A030" } }, /given in min, the parameter is in s/],
    ["another ref than the parameter's (a new value would need a ledger entry)", { [SETUP]: { value: 1800, unit: "s", ref: "A035" } }, /cites A035, the parameter keeps its ref A030/],
    ["a profile the scenario does not load", { "profile.hplc.setup_s": A030(1800) }, /loads no profile hplc/],
  ])("Given a set entry naming %s When the case is loaded Then it is refused with the reason", (_title, set, why) => {
    expect(() => load(CASE(set as Json))).toThrow(why);
  });

  it("Given a policy the engine does not know When the case is loaded Then the loader of the scenario refuses it", () => {
    expect(() => load(CASE(undefined, { policy: POLICY("random") }))).toThrow(/queue_policy/);
  });

  it("Given the file data/scenarios/experiments/sc15.json When it is read Then it parses with the A103 minimum and names only the SC10 scenario", () => {
    const c = parseSharedHplcConfig(readJson("data", "scenarios", "experiments", "sc15.json"), 20);
    expect(c.seeds.length).toBeGreaterThanOrEqual(20);
    expect(new Set(c.cases.map((x) => x.scenario))).toEqual(new Set(["sc10_pool_genealogy"]));
  });

  it("Given the file data/scenarios/experiments/sc15.json When it is read Then the queue policy of every case carries the ledger id A035 (FK-3), and the six cases keep their policies and ids", () => {
    const c = parseSharedHplcConfig(readJson("data", "scenarios", "experiments", "sc15.json"), 20);
    expect(c.cases.map((x) => [x.case_id, x.policy, x.policy_ref])).toEqual([
      ["fifo_setup_30min", "fifo", "A035"], ["fifo_setup_60min", "fifo", "A035"], ["fifo_setup_120min", "fifo", "A035"],
      ["method_grouping_setup_30min", "method_grouping", "A035"], ["method_grouping_setup_60min", "method_grouping", "A035"], ["method_grouping_setup_120min", "method_grouping", "A035"],
    ]);
  });
});
