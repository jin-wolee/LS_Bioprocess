import { describe, expect, it } from "vitest";
import { poolOriginMetric } from "../../src/evaluate/pool_origin.ts";
import { H } from "../support/breakout_streams.ts";
import { FX10_OFF, FX10_ON, FX10_TRUTH } from "../support/fx10_records.ts";

// S4 batch 4, the parts of rule R8 that FX10b does not type (spec 12.2): the share "result missing", the exclusivity of the shares (the order no origin, extra origin, partial, result missing), the
// truth set as an argument (it comes from the truth log, never from the record) and the count of pool results measured after the horizon end. Expected values are hand arithmetic on the dataset of FX10a.
// FX10a: P1-S1 has the truth origin {B1, B2} and P2-S1 {B2, B3}; the results are R1 (titer) and R2 (sec_hmw) of P1-S1, R3 and R4 of P2-S1.

const NONE = { no_origin: 0, extra_origin: 0, partial: 0, result_missing: 0 };
const without = (ds: typeof FX10_ON, ...ids: string[]): typeof FX10_ON => ({ ...ds, result: ds.result.filter((r) => !ids.includes(r.result_id)) });

describe("SC10 pool genealogy, rule R8: the shares of the samples that are not exact", () => {
  it("Given C with the sec_hmw result of P1-S1 absent from the record When the metric is read Then the origin is right and a result is missing: 1 of 2 exact and result_missing 1", () => {
    expect(poolOriginMetric(without(FX10_ON, "R2"), FX10_TRUTH)).toMatchObject({ exact: 1, total: 2, shares: { ...NONE, result_missing: 1 } });
  });

  it("Given C with both results of P1-S1 absent When the metric is read Then the sample still counts once, in result_missing (a sample is in one share only)", () => {
    expect(poolOriginMetric(without(FX10_ON, "R1", "R2"), FX10_TRUTH)).toMatchObject({ exact: 1, total: 2, shares: { ...NONE, result_missing: 1 } });
  });

  it("Given a record with no derivation edge and a result missing When the metric is read Then both samples are in no origin and result_missing stays 0: the empty set comes first", () => {
    expect(poolOriginMetric(without(FX10_OFF, "R2"), FX10_TRUTH)).toMatchObject({ exact: 0, total: 2, shares: { ...NONE, no_origin: 2 } });
  });

  it("Given the edge from C-B2-1 to P1 dropped and one from C-B3-1 added When the metric is read Then P1-S1 has the origin {B1, B3}: B3 is extra and B2 is missing, and the sample is in extra_origin only, not in partial", () => {
    const ds = { ...FX10_ON, lineage_edge: [...FX10_ON.lineage_edge.filter((e) => !(e.from_id === "C-B2-1" && e.to_id === "P1")), { edge_id: "E-X", from_kind: "chromatography_cycle", from_id: "C-B3-1", to_kind: "pool", to_id: "P1", relation: "pooled_into", occurred_at: H(342), available_at: H(342) } as const] };
    expect(poolOriginMetric(ds, FX10_TRUTH)).toMatchObject({ exact: 1, total: 2, shares: { ...NONE, extra_origin: 1 } });
  });

  it("Given every variant above Then the exact samples and the four shares add up to the denominator: the shares are exclusive and the denominator is all pool samples drawn", () => {
    for (const ds of [without(FX10_ON, "R2"), without(FX10_ON, "R1", "R2"), without(FX10_OFF, "R2"), FX10_ON, FX10_OFF]) {
      const m = poolOriginMetric(ds, FX10_TRUTH);
      expect(m.exact + Object.values(m.shares).reduce((a, b) => a + b, 0)).toBe(m.total);
      expect(m.total).toBe(2);
      expect(m.denominator).toBe("all pool samples drawn");
    }
  });
});

describe("SC10 pool genealogy, rule R8: the truth is an argument", () => {
  it("Given a truth that says P1-S1 holds material of B1 only, and a record that reaches {B1, B2} When the metric is read Then B2 is an extra origin: the truth set decides, the record is not asked", () => {
    const truth = { ...FX10_TRUTH, samples: [{ ...FX10_TRUTH.samples[0], origin: ["B1"] }, FX10_TRUTH.samples[1]] };
    expect(poolOriginMetric(FX10_ON, truth)).toMatchObject({ exact: 1, total: 2, shares: { ...NONE, extra_origin: 1 } });
  });
});

describe("SC10 pool genealogy, rule R6 and R8: pool results measured after the horizon end", () => {
  // P2-S1 is drawn at 343.5 h; its titer result is measured 60 s after, its sec_hmw result 240 s after. A result at the horizon itself is inside it (as C6 accepts a result there).
  it("Given the horizon 100 s after the draw of P2-S1 When the metric is read Then one pool result, the sec_hmw result of P2-S1, was measured after it", () => {
    expect(poolOriginMetric(FX10_ON, { ...FX10_TRUTH, horizon_s: H(343.5) + 100 }).after_horizon).toBe(1);
  });

  it("Given the horizon at the instant of the last result When the metric is read Then none is after it, and the horizon 59 s after the draw of P2-S1 puts both its results after it", () => {
    expect(poolOriginMetric(FX10_ON, { ...FX10_TRUTH, horizon_s: H(343.5) + 240 }).after_horizon).toBe(0);
    expect(poolOriginMetric(FX10_ON, { ...FX10_TRUTH, horizon_s: H(343.5) + 59 }).after_horizon).toBe(2);
  });
});
