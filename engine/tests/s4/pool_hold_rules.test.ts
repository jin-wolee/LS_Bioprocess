import { describe, expect, it } from "vitest";
import { HOLD_KINDS, harvestInHand, holdable } from "../../src/record/investigate/downstream.ts";
import type { WalkItem } from "../../src/record/investigate/types.ts";
import { H } from "../support/breakout_streams.ts";
import { FX10_ON } from "../support/fx10_records.ts";
import { FX12P_MASTER, FX12P_OBSERVABLE } from "../support/fx12p_streams.ts";
import { rec } from "../support/investigate_setup.ts";

// S4 batch 5, rule R10 and clarification C51 (spec 12.2, 12.7): which walk-back items a hold lands on, and when a harvest is still in hand. Expected values are typed from the rule text, never read off the code.
//   Items with a target kind (data_model 17.1): a batch, a lot, an equipment item, a result, a harvest and a pool. A chromatography cycle and a pool sample have none; the results of a pool sample are held
//   one by one. A harvest is in hand until its last cycle starts (C51). The record knows that a cycle has started only from its row, written at the elution (data_model 17.3), so the rule reads it as: in hand
//   while the harvest has no cycle known at D (not yet split) or a cycle with no row at D. A cycle that has started and not eluted is read as not started: a conservative reading, stated in the spec as built.

const item = (kind: WalkItem["kind"], id: string): WalkItem => ({ direction: 3, kind, id, batch: null, path: "test" });

describe("S4 batch 5, rule R10: the kinds a hold can land on", () => {
  it("Given the six kinds that have a target kind Then they are batch, lot, equipment item, result, harvest and pool (a cycle and a pool sample have none)", () => {
    expect([...HOLD_KINDS].sort()).toEqual(["batch", "equipment", "harvest", "material_lot", "pool", "result"]);
  });

  const ds = rec(FX12P_OBSERVABLE, FX12P_MASTER, "C");
  it.each([["batch", "B-U01", true], ["material_lot", "ML-X", true], ["equipment", "TL-1", true], ["result", "R1", true], ["pool", "P1", true], ["chromatography_cycle", "C-B-U01-1", false], ["sample", "P1-S1", false]] as const)(
    "Given a %s item When a hold is asked for at D = 353 h Then it is %s",
    (kind, id, held) => {
      expect(holdable(ds, item(kind, id), H(353))).toBe(held);
    },
  );
});

describe("S4 batch 5, clarification C51: a harvest is in hand until its last cycle starts, as the record can tell", () => {
  // FX10a, harvest H-B1: split at 337 h (the split_into edges carry that instant) into C-B1-1 (337 to 339 h) and C-B1-2 (339 to 341 h); the cycle rows are written at the elutions.
  const cycles = [
    { cycle_id: "C-B1-1", harvest_id: "H-B1", started_at: H(337), eluted_at: H(339) },
    { cycle_id: "C-B1-2", harvest_id: "H-B1", started_at: H(339), eluted_at: H(341) },
  ];
  const record = { ...FX10_ON, chromatography_cycle: cycles };

  it.each([
    [336.5, true, "the harvest exists and has not been split: no cycle is known"],
    [338, true, "split, both cycles known, neither has a row: nothing has started as far as the record can tell"],
    [340, true, "the first cycle has its row, the second has none: in hand (the second started at 339 h, and the record cannot tell)"],
    [341, false, "both cycles have a row: the last cycle has started"],
    [345, false, "long after"],
  ])("Given D = %s h Then the harvest H-B1 is in hand: %s (%s)", (hours, inHand) => {
    expect(harvestInHand(record, "H-B1", H(hours))).toBe(inHand);
  });

  it("Given a harvest with no cycle edge in the record, or whose cycles have no row, Then it is in hand: the rows of another harvest's cycles do not count", () => {
    expect(harvestInHand(record, "H-B2", H(345))).toBe(true); // H-B2 has its two split_into edges (C-B2-1, C-B2-2) and no row in this fragment
    expect(harvestInHand({ ...FX10_ON, chromatography_cycle: [] }, "H-NONE", H(345))).toBe(true);
  });

  it("Given the real record of FX12p Then the harvest H-B-U01 (one cycle, 344 to 346 h) is held at D = 345 h and not at D = 353 h: the cycle has started at 345 h but has not eluted", () => {
    const real = rec(FX12P_OBSERVABLE, FX12P_MASTER, "C");
    expect(holdable(real, item("harvest", "H-B-U01"), H(345))).toBe(true);
    expect(holdable(real, item("harvest", "H-B-U01"), H(353))).toBe(false);
  });
});
