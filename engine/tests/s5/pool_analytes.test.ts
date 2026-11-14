import { describe, expect, it } from "vitest";
import type { Event } from "../../src/generated/event.schema";
import { poolOriginMetric } from "../../src/evaluate/pool_origin.ts";
import { poolOriginTruth } from "../../src/evaluate/pool_truth.ts";
import type { Profile } from "../../src/profiles.ts";
import { loadScenario } from "../../src/scenario.ts";
import { FX10_ON, FX10_TRUTH } from "../support/fx10_records.ts";
import { FX10_STREAM } from "../support/fx10_streams.ts";
import { lookup, rawScenario } from "../support/scenarios.ts";

// S5 batch 2, review finding 5 (spec 12.2 rules R4, R8, R14): the analytes a pool sample must have a result for are those of the pool truth map (titer and sec_hmw: R4, A230, A231), not those a run happened
// to measure. A profile with no SEC stage measures titer only, so a pool sample used to count as exact with the SEC result missing. Now the metric asks for every analyte of the map, and the loader refuses a
// fleet whose pool route does not measure every one. Hand-typed after FX10a: P1-S1 has a titer and a sec_hmw result in the record (R1, R2); the truth map of a pool sample holds the two.

const sc10WithoutSec = (): ReturnType<typeof loadScenario> => {
  const base = lookup("analyzer", "hplc_titer_sec") as Profile;
  const route = (base.route ?? []).slice(0, 1); // the titer stage alone: no SEC stage, so sec_hmw is measured by nothing
  const without = { ...base, route };
  return loadScenario(rawScenario("sc10_pool_genealogy"), (kind, id) => (kind === "analyzer" && id === "hplc_titer_sec" ? without : lookup(kind, id)));
};

describe("S5 review 5: the loader refuses a pool route that does not measure every pool analyte", () => {
  it("Given hplc_titer_sec without its SEC stage under SC10 When it is loaded Then it is refused, naming sec_hmw, the pool route and the truth map", () => {
    expect(sc10WithoutSec).toThrow(/^scenario sc10_pool_genealogy: .*sec_hmw/);
    expect(sc10WithoutSec).toThrow(/pool/);
    expect(sc10WithoutSec).toThrow(/A231/);
  });

  it("Given SC10 as it is Then it loads: the titer stage and the SEC stage measure titer and sec_hmw", () => {
    expect(() => loadScenario(rawScenario("sc10_pool_genealogy"), lookup)).not.toThrow();
  });
});

describe("S5 review 5: a pool sample is exact only with a result for every analyte of the pool truth map", () => {
  // the truth log of FX10a, its pool samples carrying the hidden truth map {titer 20, sec_hmw 1.3} (A230, A231), as a real truth log does
  const LOG = FX10_STREAM.map((e) => (e.type === "pool_sample_drawn" ? { ...e, true_state: { titer: 20, sec_hmw: 1.3 } } : e)) as unknown as Event[];
  /** The truth log of a run whose pool route has no SEC stage: the sec_hmw measurement does not exist, though the sample's truth map has the value. */
  const titerOnly = LOG.filter((e) => !(e.type === "result_measured" && e.analyte === "sec_hmw"));

  it("Given the truth log When the truth of the pool samples is read Then each sample requires titer and sec_hmw, the keys of its truth map", () => {
    expect(poolOriginTruth(LOG, FX10_TRUTH.horizon_s).samples.map((s) => [s.sample_id, s.analytes])).toEqual([["P1-S1", ["sec_hmw", "titer"]], ["P2-S1", ["sec_hmw", "titer"]]]);
  });

  it("Given a run that measured titer only and a record that holds titer only When the metric is read Then no sample is exact: both are in result_missing, though the origin is right", () => {
    const truth = poolOriginTruth(titerOnly, FX10_TRUTH.horizon_s);
    const record = { ...FX10_ON, result: FX10_ON.result.filter((r) => r.analyte === "titer") };
    expect(poolOriginMetric(record, truth)).toMatchObject({ exact: 0, total: 2, shares: { no_origin: 0, extra_origin: 0, partial: 0, result_missing: 2 } });
  });

  it("Given the full run and the full record When the metric is read Then both samples are exact (no value of the earlier metric moves)", () => {
    expect(poolOriginMetric(FX10_ON, poolOriginTruth(LOG, FX10_TRUTH.horizon_s))).toMatchObject({ exact: 2, total: 2 });
  });
});
