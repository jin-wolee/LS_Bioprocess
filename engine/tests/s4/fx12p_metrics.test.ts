import { beforeAll, describe, expect, it } from "vitest";
import { breakoutMetrics } from "../../src/evaluate/breakout_metrics.ts";
import type { BreakoutMetrics } from "../../src/evaluate/breakout_metrics.ts";
import { ablate } from "../../src/record/architecture.ts";
import { investigate, signalsOf } from "../../src/record/investigate/investigate.ts";
import { H } from "../support/breakout_streams.ts";
import { emptyKey, truthOf } from "../support/breakout_truth_setup.ts";
import type { Onset } from "../support/breakout_truth_setup.ts";
import { FX12P } from "../support/fx12p_scenario.ts";
import { FX12P_MASTER, FX12P_OBSERVABLE } from "../support/fx12p_streams.ts";
import { CFG, config, recAs } from "../support/investigate_setup.ts";

// S4 batch 5, rule R11 and spec 11.6: the extension metrics of FX12p, scored on the hand-built streams (the truth is the FX12p stream with its hidden onsets). Every expected figure is derived by hand from the
// FX12p text and the stream, never read off the code:
//   T, direction 3: the lot ML-X, the sibling batch B-U01 and the six downstream items = 8 (U01 has no routine result at or after its onset 338 h). Direction 1: the batch B-U03 = 1 (U03 has no routine
//   result at or after 339 h). Direction 2: none. The walk-back of C returns in direction 3 SL-3, ML-X, B-U01 and the six downstream items = 9, of which 8 are in T; in direction 1 the batch B-U03.
//   The search universe of direction 3: 7 lots + 3 batches other than B-U03 (B-U01, B-U02, B-U04) + 4 routine results of those batches + 8 downstream items = 22, of which 8 are in T: 14 not in T, one of
//   them returned (SL-3). Direction 1: B-U03 and its routine result U03-S1 = 2, one in T: 1 not in T. Direction 2: the 8 downstream items, 6 in T: 2 not in T (H-B-U02, C-B-U02-1), none returned.
//   In hand at the first signal (351 h): P1 (formed 346.75 h); not the harvest (its only cycle started at 344 h), not the pool results (released at 348.3 h), not B-U01 (harvested at 344 h);
//   B-U03 (stopped at 353 h) and ML-X are. The hold on P1 is placed at D = 353 h, d1 = 7200 s after the signal.

const ONSETS: Onset[] = [{ unit: "U01", hours: FX12P.onset.U01, kind: "medium_lot", origin: "ML-X" }, { unit: "U03", hours: FX12P.onset.U03, kind: "medium_lot", origin: "ML-X" }];
const share = (r: { num: number; den: number }): [number, number] => [r.num, r.den];

const cellOf = (flag?: Parameters<typeof ablate>[1]): BreakoutMetrics => {
  const arch = flag === undefined ? config("C") : ablate(config("C"), flag);
  const ds = recAs(FX12P_OBSERVABLE, FX12P_MASTER, arch);
  return breakoutMetrics({ truth: truthOf(FX12P_OBSERVABLE, FX12P_MASTER, ONSETS), investigation: investigate(ds, signalsOf(FX12P_OBSERVABLE), CFG), key_text: emptyKey("c"), architecture: "c" });
};

describe("S4 batch 5, FX12p metrics of architecture C", () => {
  let c: BreakoutMetrics;
  beforeAll(() => {
    c = cellOf();
  });

  it("Given C Then the reach says that the derivation edges can be read", () => {
    expect(c.reach).toEqual({ direction3: true, lots: true, equipment: true, derivation: true });
  });

  it("Given the hold on P1 at D When time to containment is read Then the pool is contained 1 of 1 after d1 = 7200 s, and the kinds with nothing in hand have a zero denominator", () => {
    expect(share(c.containment.pool.contained)).toEqual([1, 1]);
    expect([c.containment.pool.median_s, c.containment.pool.p90_s]).toEqual([CFG.decision_delay_s, CFG.decision_delay_s]);
    expect(CFG.decision_delay_s).toBe(H(2));
    // the harvest has been consumed and the pool results released before the first signal, so neither is in hand
    expect(share(c.containment.harvest.contained)).toEqual([0, 0]);
    expect(share(c.containment.result.contained)).toEqual([0, 0]);
    expect(c.containment.harvest.median_s).toBeNull();
    // the lot ML-X and the batch B-U03 are in hand and held at D (B-U01 was harvested at 344 h)
    expect(share(c.containment.material_lot.contained)).toEqual([1, 1]);
    expect(share(c.containment.batch.contained)).toEqual([1, 1]);
  });

  it("Given the walk-back of C When identification is scored Then direction 1 is 1 of 1 and 1 of 1 and 0 of 1, direction 2 has no items, and direction 3 finds the 8 of 8 items of T and one false item of 9 returned (SL-3), 1 of 14 in the universe", () => {
    const id = c.identification;
    expect([share(id.direction_1.recall), share(id.direction_1.precision), share(id.direction_1.false_alarm)]).toEqual([[1, 1], [1, 1], [0, 1]]);
    expect([share(id.direction_2.recall), share(id.direction_2.precision), share(id.direction_2.false_alarm)]).toEqual([[0, 0], [0, 0], [0, 2]]);
    expect(id.direction_2.recall.value).toBeNull();
    expect([share(id.direction_3.recall), share(id.direction_3.precision), share(id.direction_3.false_alarm)]).toEqual([[8, 8], [8, 9], [1, 14]]);
  });

  it("Given the two pool results released before D and held at D Then both stood released before containment, and both got a retro-flag version with the hold, the person and the reason (2 of 2 and 2 of 2)", () => {
    expect(share(c.released_before_containment)).toEqual([2, 2]);
    expect(share(c.retro_flag_completeness)).toEqual([2, 2]);
  });
});

describe("S4 batch 5, FX12p metrics of C minus derivation_links: the lots and the sibling, nothing downstream", () => {
  const cd = cellOf("derivation_links");

  it("Given the flag off Then the reach says the downstream cannot be read, and direction 3 finds only ML-X and B-U01 of the 8 items of T (2 of 8), with 2 of its 3 returned items in T", () => {
    expect(cd.reach).toEqual({ direction3: true, lots: true, equipment: true, derivation: false });
    expect([share(cd.identification.direction_3.recall), share(cd.identification.direction_3.precision), share(cd.identification.direction_3.false_alarm)]).toEqual([[2, 8], [2, 3], [1, 14]]);
  });

  it("Given no hold on the pool Then it is not contained (0 of 1), the two pool results were never held, so they count as released before containment, and none got a retro-flag (0 of 2)", () => {
    expect(share(cd.containment.pool.contained)).toEqual([0, 1]);
    expect(share(cd.released_before_containment)).toEqual([2, 2]);
    expect(share(cd.retro_flag_completeness)).toEqual([0, 2]);
  });
});
