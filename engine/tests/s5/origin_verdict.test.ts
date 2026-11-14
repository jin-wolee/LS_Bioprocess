import { describe, expect, it } from "vitest";
import { originVerdict } from "../../src/record/investigate/verdicts.ts";
import type { Confirming } from "../../src/record/investigate/verdicts.ts";

// S5 batch 2, review finding 10: the verdict a hold on a downstream item waits for when it follows the confirming samples of its origin batches (spec 11.8.2 rule S9, C22; 12.2 rule R10). Hand-typed values.
// A hold is released only if every sample of every origin batch is negative (at the latest verdict) and rejected if any is positive (at the earliest positive); it stays under test (null) while a sample is
// pending and none is positive; and the rule does not apply (undefined: the hold follows the signalling unit's sample as before) when an origin batch has no sample drawn at or before the decision.

const sample = (sample_id: string, batch_id: string, drawn_at: number, verdict: Confirming["verdict"]): Confirming => ({ sample_id, unit_id: batch_id.slice(2), batch_id, drawn_at, verdict, complete_at: verdict === null ? null : verdict.at });
const D = 1000;

describe("S5 review 10: originVerdict", () => {
  it("Given two origin batches whose samples are both negative Then the verdict is negative at the later one", () => {
    const c = [sample("A", "B-U01", 100, { kind: "negative", at: 300 }), sample("B", "B-U02", 200, { kind: "negative", at: 500 })];
    expect(originVerdict(c, ["B-U01", "B-U02"], D)).toEqual({ kind: "negative", at: 500 });
  });

  it("Given one negative and one positive sample Then the verdict is positive at the positive one, whatever the order", () => {
    const c = [sample("A", "B-U01", 100, { kind: "negative", at: 900 }), sample("B", "B-U02", 200, { kind: "positive", at: 400 }), sample("C", "B-U02", 250, { kind: "positive", at: 350 })];
    expect(originVerdict(c, ["B-U01", "B-U02"], D)).toEqual({ kind: "positive", at: 350 });
  });

  it("Given a positive sample and a pending one Then the positive decides at once", () => {
    const c = [sample("A", "B-U01", 100, null), sample("B", "B-U02", 200, { kind: "positive", at: 400 })];
    expect(originVerdict(c, ["B-U01", "B-U02"], D)).toEqual({ kind: "positive", at: 400 });
  });

  it("Given a negative sample and a pending one and no positive Then the hold stays under test: null", () => {
    const c = [sample("A", "B-U01", 100, { kind: "negative", at: 300 }), sample("B", "B-U02", 200, null)];
    expect(originVerdict(c, ["B-U01", "B-U02"], D)).toBeNull();
  });

  it("Given an origin batch with no sample drawn at or before the decision (none, or one drawn after) Then the rule does not apply: undefined", () => {
    const c = [sample("A", "B-U01", 100, { kind: "negative", at: 300 }), sample("B", "B-U02", D + 1, { kind: "positive", at: D + 5 })];
    expect(originVerdict(c, ["B-U01", "B-U02"], D)).toBeUndefined();
    expect(originVerdict(c, ["B-U03"], D)).toBeUndefined();
  });

  it("Given a sample drawn exactly at the decision Then it counts (at or before)", () => {
    expect(originVerdict([sample("A", "B-U01", D, { kind: "negative", at: D + 7 })], ["B-U01"], D)).toEqual({ kind: "negative", at: D + 7 });
  });

  it("Given an item with no origin batch Then the rule does not apply: undefined", () => {
    expect(originVerdict([sample("A", "B-U01", 100, { kind: "negative", at: 300 })], [], D)).toBeUndefined();
  });
});
