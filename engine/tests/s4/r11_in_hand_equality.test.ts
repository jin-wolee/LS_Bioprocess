import { describe, expect, it } from "vitest";
import { downstreamTruth } from "../../src/evaluate/downstream_truth.ts";
import type { Event } from "../../src/generated/event.schema";
import { H } from "../support/breakout_streams.ts";

// S4 batch 7b1, review finding AE-3 (spec 12.2 rule R11): the equality boundaries of what is in hand at the first signal. Each rule is stated with a closed or an open end, and each cell sits on the boundary and one
// second beside it, so that a `>=` for a `>` or a `<` for a `<=` turns one cell red. Expected values are typed from the rule text:
//   a harvest is in hand from its creation until its last cycle STARTS: a last cycle that starts exactly at the first signal has started, so it is not in hand; one second later it is;
//   a cycle is in hand from its ELUTION: a cycle eluting exactly at the signal is in hand; one second later it is not (it does not exist yet as an eluate);
//   a pool is in hand from its FORMING: a pool formed exactly at the signal is in hand (and its member cycles leave hand at that instant); one second later it is not formed.
// A synthetic log, not a run (as in downstream_truth_t.test.ts): U01 signals at 20 h; every sibling was affected at 12 h and is harvested at 18 h, so each is in T.

const AT = H(20);
const onset = (unit: string, hours: number): Event => ({ type: "contamination_onset", t: H(hours), unit_id: unit, batch_id: `B-${unit}`, contamination_type: "bacterial", origin_kind: "medium_lot", origin_id: "ML-X" });

/** One affected sibling: harvested at 18 h, its cycles as [start, end] seconds, and one pool of all of them formed at `formed`. */
const sibling = (unit: string, cycles: [number, number][], formed: number): Event[] => [
  onset(unit, 12),
  { type: "harvest_item_created", t: H(18), harvest_id: `H-B-${unit}`, batch_id: `B-${unit}`, unit_id: unit },
  { type: "harvest_split", t: Math.min(...cycles.map(([s]) => s)), harvest_id: `H-B-${unit}`, cycle_ids: cycles.map((_, i) => `C-B-${unit}-${i + 1}`) as [string, ...string[]] },
  ...cycles.map(([s, e], i): Event => ({ type: "cycle_eluted", t: e, cycle_id: `C-B-${unit}-${i + 1}`, harvest_id: `H-B-${unit}`, started_at: s })),
  { type: "pool_formed", t: formed, pool_id: `P-${unit}`, cycle_ids: cycles.map((_, i) => `C-B-${unit}-${i + 1}`) as [string, ...string[]] },
];

const events: Event[] = [
  onset("U01", 10),
  { type: "signal_observed", t: AT, unit_id: "U01", batch_id: "B-U01", signal: "DO", limit: "low" },
  // harvest: the last cycle starts at the signal (U02) and one second after it (U03)
  ...sibling("U02", [[H(18), H(19)], [AT, H(21)]], H(22)),
  ...sibling("U03", [[H(18), H(19)], [AT + 1, H(21)]], H(22)),
  // cycle: eluting at the signal (U04) and one second after it (U05)
  ...sibling("U04", [[H(19), AT]], H(22)),
  ...sibling("U05", [[H(19), AT + 1]], H(22)),
  // pool: formed at the signal (U06) and one second after it (U07)
  ...sibling("U06", [[H(19), H(19.5)]], AT),
  ...sibling("U07", [[H(19), H(19.5)]], AT + 1),
];
const truth = downstreamTruth({ events });
const inHand = (kind: string, id: string): boolean | undefined => truth.items.get(`${kind}:${id}`)?.in_hand;

describe("R11 equality: a harvest is in hand until its last cycle starts", () => {
  it("Given the last cycle of H-B-U02 starts exactly at the first signal Then the harvest is not in hand (the cycle has started)", () => {
    expect(inHand("harvest", "H-B-U02")).toBe(false);
  });
  it("Given the last cycle of H-B-U03 starts one second after the first signal Then the harvest is in hand", () => {
    expect(inHand("harvest", "H-B-U03")).toBe(true);
  });
});

describe("R11 equality: a cycle is in hand from its elution", () => {
  it("Given the cycle C-B-U04-1 elutes exactly at the first signal Then it is in hand (its pool forms later)", () => {
    expect(inHand("chromatography_cycle", "C-B-U04-1")).toBe(true);
  });
  it("Given the cycle C-B-U05-1 elutes one second after the first signal Then it is not in hand", () => {
    expect(inHand("chromatography_cycle", "C-B-U05-1")).toBe(false);
  });
});

describe("R11 equality: a pool is in hand from its forming", () => {
  it("Given the pool P-U06 is formed exactly at the first signal Then it is in hand, and its cycle has left hand at that instant", () => {
    expect([inHand("pool", "P-U06"), inHand("chromatography_cycle", "C-B-U06-1")]).toEqual([true, false]);
  });
  it("Given the pool P-U07 is formed one second after the first signal Then it is not in hand, and its cycle still is", () => {
    expect([inHand("pool", "P-U07"), inHand("chromatography_cycle", "C-B-U07-1")]).toEqual([false, true]);
  });
});
