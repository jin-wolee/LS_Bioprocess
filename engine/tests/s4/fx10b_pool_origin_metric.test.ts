import { describe, expect, it } from "vitest";
import { poolOriginMetric } from "../../src/evaluate/pool_origin.ts";
import { FX10_ADDED, FX10_DROPPED, FX10_OFF, FX10_ON, FX10_TRUTH } from "../support/fx10_records.ts";

// S4 batch 1, tests of SC10 (spec 12.4 FX10b; rule R8): the metric "lineage-query exact reconstruction of pool samples", on the dataset of FX10a. The unit is the pool sample; a sample is exact when its
// origin set equals the truth origin set and the record holds a result for every analyte the truth measured. Expected values are typed by hand from the FX10b text. The shares are counts of the samples
// that are not exact, exclusive, over the denominator `total` (the spec writes them as "2 of 2"). History: S4 batch 1 typed every test as `it.fails` against a stub that threw "not built: S4 batch 4"; batch 4 built `poolOriginMetric` and flipped them to `it`, every expected value as typed in batch 1.

const NONE = { no_origin: 0, extra_origin: 0, partial: 0, result_missing: 0 };

describe("SC10 pool genealogy, FX10b: the metric on two pool samples", () => {
  it("Given architecture C (derivation_links on) When the metric is read Then 2 of 2 pool samples are exact and no share is above 0", () => {
    expect(poolOriginMetric(FX10_ON, FX10_TRUTH)).toMatchObject({ exact: 2, total: 2, shares: NONE });
  });

  it("Given architectures A, B and C minus derivation_links (no derivation edge) When the metric is read Then 0 of 2 are exact and both samples are in the share no origin (2 of 2)", () => {
    expect(poolOriginMetric(FX10_OFF, FX10_TRUTH)).toMatchObject({ exact: 0, total: 2, shares: { ...NONE, no_origin: 2 } });
  });

  it("Given C with the edge from C-B2-1 to P1 dropped When the metric is read Then 1 of 2 is exact and P1-S1, whose origin is {B1}, is partial (non-empty, no extra batch, B2 missing)", () => {
    expect(poolOriginMetric(FX10_DROPPED, FX10_TRUTH)).toMatchObject({ exact: 1, total: 2, shares: { ...NONE, partial: 1 } });
  });

  it("Given C with an edge from C-B3-1 to P1 added When the metric is read Then 1 of 2 is exact and P1-S1, whose origin is {B1, B2, B3}, has an extra origin (B3 is not in its truth set)", () => {
    expect(poolOriginMetric(FX10_ADDED, FX10_TRUTH)).toMatchObject({ exact: 1, total: 2, shares: { ...NONE, extra_origin: 1 } });
  });

  it("Given the horizon at 29 d, long after the pool results of 343.5 h When the metric is read in any of the four runs Then 0 pool results were measured after the horizon end", () => {
    for (const ds of [FX10_ON, FX10_OFF, FX10_DROPPED, FX10_ADDED]) expect(poolOriginMetric(ds, FX10_TRUTH).after_horizon).toBe(0);
  });
});
