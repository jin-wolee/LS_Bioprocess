import { afterEach, describe, expect, it, vi } from "vitest";
import { readJson } from "../support/paths.ts";
import { lookup } from "../support/scenarios.ts";
import { POOL_SCENARIO } from "./pool_data.ts";

// S4 batch 6b (docs/design/lab_ui.md section 27, item 8): the public build refuses SC10 as it refuses Break-out (the author's ruling of 2026-11-13). What src/worker/data.ts bundles is what the build offers: a build that is
// not local and whose rule `POOL_PUBLIC` (src/pool_offer.ts) is false holds none of the SC10 scenario, the profile `hplc_titer_sec` and the SC15 config; a local build, or one whose rule is true, holds all three as
// the files say. The end-to-end check `pool_public` measures the built Worker; this test loads the module the way the build folds it.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("../../../src/pool_offer.ts");
  vi.resetModules();
});

const bundle = async (opts: { local: boolean; poolPublic?: boolean }) => {
  vi.resetModules();
  if (opts.local) vi.stubEnv("VITE_LAB_LOCAL", "1");
  else vi.stubEnv("VITE_LAB_LOCAL", "");
  if (opts.poolPublic !== undefined) vi.doMock("../../../src/pool_offer.ts", () => ({ POOL_PUBLIC: opts.poolPublic }));
  return import("../../../src/worker/data.ts");
};

const NAMES = [POOL_SCENARIO, "hplc_titer_sec"];
const named = (docs: readonly unknown[]): string[] => docs.flatMap((d) => [(d as { scenario_id?: string }).scenario_id, (d as { profile_id?: string }).profile_id, (d as { experiment_id?: string }).experiment_id]).filter((x): x is string => typeof x === "string");

describe("the bundle of a build that refuses the pool reports (not local, the rule false)", () => {
  it("Given the public Worker data Then it holds none of the SC10 scenario, the profile hplc_titer_sec and the SC15 config, and no pool block", async () => {
    const { LAB_DATA, SHIPPED } = await bundle({ local: false });
    expect(Object.keys(LAB_DATA.scenarios)).toEqual(["default", "sc02_shift_burst", "sc03_feed_in_gap", "sc05_one_analyzer_down"]);
    expect(LAB_DATA).not.toHaveProperty("pool");
    expect(() => LAB_DATA.lookup("analyzer", "hplc_titer_sec")).toThrow(/no bundled analyzer profile hplc_titer_sec/);
    expect(named(LAB_DATA.profiles)).not.toContain("hplc_titer_sec");
    expect(named(SHIPPED).filter((n) => [...NAMES, "sc15"].includes(n))).toEqual([]);
  });

  it("Given the public Worker data Then the Setup catalogue of the other analyzer profiles is as before (the HPLC alone, the all-in-one and the split pair)", async () => {
    const { LAB_DATA } = await bundle({ local: false });
    expect(LAB_DATA.profiles.flatMap((p) => ((p as { kind?: string }).kind === "analyzer" ? [(p as { profile_id: string }).profile_id] : [])).sort()).toEqual(["allinone_atline", "hplc", "split_cellcounter_metabolite"]);
  });
});

describe("the bundle of a build that offers the pool reports", () => {
  const offers = async (opts: { local: boolean; poolPublic?: boolean }) => {
    const { LAB_DATA, SHIPPED } = await bundle(opts);
    expect((LAB_DATA.scenarios as Record<string, unknown>)[POOL_SCENARIO]).toEqual(readJson("data", "scenarios", `${POOL_SCENARIO}.json`));
    expect(LAB_DATA.lookup("analyzer", "hplc_titer_sec")).toEqual(lookup("analyzer", "hplc_titer_sec"));
    expect(LAB_DATA.pool).toEqual({ sharedHplc: readJson("data", "scenarios", "experiments", "sc15.json") });
    expect(named(SHIPPED)).toEqual(expect.arrayContaining([POOL_SCENARIO, "hplc_titer_sec", "sc15"]));
  };

  it("Given a local build (VITE_LAB_LOCAL=1) Then the data holds the scenario, the profile and the SC15 config as the files say", async () => {
    await offers({ local: true });
  });

  it("Given a build that is not local but whose rule POOL_PUBLIC is true (the sources re-read) Then the data holds them too: the bundle follows the rule", async () => {
    await offers({ local: false, poolPublic: true });
  });
});
