import { describe, expect, it } from "vitest";
import { downstreamTruth } from "../../src/evaluate/downstream_truth.ts";
import type { Event } from "../../src/generated/event.schema";
import { H } from "../support/breakout_streams.ts";
import { FX12P } from "../support/fx12p_scenario.ts";
import { FX12P_TRUTH_EVENTS } from "../support/fx12p_streams.ts";

// S4 batch 5, rule R11 (spec 12.2, 11.6): `T` downstream with its direction and what is in hand at the first signal. Expected values are typed from the rule text and the FX12p timetable, never read off the code.
//   In hand at the first signal: a harvest from its creation until its last cycle starts; a cycle from its elution until its pool forms; a pool from its forming; a pool result from the draw of its sample
//   while it is not released; a pool sample never. Direction: material of the signalling unit is 2, of any other affected unit 3; a pool that holds both is 2 (the reading of this batch: the spec says
//   each item belongs to one direction and names the signalling unit's first).

const info = (events: readonly Event[]) => {
  const t = downstreamTruth({ events });
  return Object.fromEntries([...t.items].map(([key, x]) => [key, `${x.direction}${x.in_hand ? " in hand" : ""}${x.released_at === null ? "" : ` released ${x.released_at}`}`]));
};

describe("S4 batch 5, rule R11: T downstream of FX12p, with direction and what is in hand at the first signal (351 h)", () => {
  // The signalling unit is U03 and it has no downstream item (it is stopped at 353 h, never harvested), so every item is direction 3. The harvest of U01 (344 h) is consumed when its only cycle starts,
  // at 344 h, before the signal: not in hand. The cycle (eluted 346 h) has been pooled at 346.75 h: not in hand. P1 is formed at 346.75 h and is in hand (it is the last item). The sample is never in hand.
  // The pool results are released at 347.25 h + 3840 s (the last passing QC), before the signal: not in hand.
  const RELEASED = H(FX12P.pool_sample) + FX12P.sec_after_s;
  it("Given the truth log of FX12p When T is read Then each item has the typed direction and in-hand state, and the pool results the instant they were released", () => {
    expect(info(FX12P_TRUTH_EVENTS)).toEqual({
      "harvest:H-B-U01": "3",
      "chromatography_cycle:C-B-U01-1": "3",
      "pool:P1": "3 in hand",
      "sample:P1-S1": "3",
      "result:P1-S1/titer": `3 released ${RELEASED}`,
      "result:P1-S1/sec_hmw": `3 released ${RELEASED}`,
    });
  });

  it("Given the truth log of FX12p Then the harvest and the cycle of the clean unit U02 are in the universe and not in T", () => {
    const t = downstreamTruth({ events: FX12P_TRUTH_EVENTS });
    expect(t.universe.filter((k) => !t.touched.includes(k))).toEqual(["chromatography_cycle:C-B-U02-1", "harvest:H-B-U02"]);
  });

  it("Given a log with no downstream event Then T and the universe are empty (rule R12: nothing is added to an earlier scenario)", () => {
    const t = downstreamTruth({ events: FX12P_TRUTH_EVENTS.filter((e) => !/^(harvest_item_created|harvest_split|cycle_eluted|pool_formed|pool_sample_drawn)$/.test(e.type)) });
    expect([t.touched, t.universe]).toEqual([[], []]);
  });
});

describe("S4 batch 5, rule R11 and spec 11.6: direction 2 for the signalling unit, in hand, and items formed after the first signal", () => {
  // A synthetic log, not a run: the model never harvests the signalling unit (R10), so this only exercises the direction rule. U01 signals at 20 h (onset 10 h), U02 is an affected sibling (onset 12 h), U03
  // is clean. All three are harvested at 18 h. U01: one cycle 19 to 21 h. U02: two cycles, 19 to 21 h and 22 to 24 h. U03: one cycle 19 to 21 h. Pool PA = {C-B-U01-1, C-B-U02-1} forms at 22 h, PB =
  // {C-B-U02-2, C-B-U03-1} at 25 h, PC = {} none. The pool samples are drawn 30 min after their pool forms and measured once (titer) 60 s later.
  const onset = (unit: string, hours: number): Event => ({ type: "contamination_onset", t: H(hours), unit_id: unit, batch_id: `B-${unit}`, contamination_type: "bacterial", origin_kind: "medium_lot", origin_id: "ML-X" });
  const harvest = (unit: string, cycles: [number, number][]): Event[] => [
    { type: "harvest_item_created", t: H(18), harvest_id: `H-B-${unit}`, batch_id: `B-${unit}`, unit_id: unit },
    { type: "harvest_split", t: H(cycles[0]?.[0] as number), harvest_id: `H-B-${unit}`, cycle_ids: cycles.map((_, i) => `C-B-${unit}-${i + 1}`) as [string, ...string[]] },
    ...cycles.map((c, i): Event => ({ type: "cycle_eluted", t: H(c[1]), cycle_id: `C-B-${unit}-${i + 1}`, harvest_id: `H-B-${unit}`, started_at: H(c[0]) })),
  ];
  const sample = (pool: string, formed: number): Event[] => {
    const id = `${pool}-S1`;
    const ids = { request_id: id, attempt: 1, visit: 1, analyzer: "AN-2" };
    const at = H(formed + 0.5);
    return [
      { type: "pool_sample_drawn", t: at, sample_id: id, pool_id: pool, operator_id: "OP-1", aliquot_id: `${id}-A1`, true_state: { titer: 20, sec_hmw: 1.3 } },
      { type: "request_queued", t: at, request_id: id, attempt: 1, visit: 1, group: "HPLC", seq: 1 },
      { type: "result_measured", t: at + 60, ...ids, analyte: "titer", value: 20, true_value: 20, noise: 0 },
      { type: "qc_result", t: at + 60, ...ids, outcome: "qc_passed" },
    ];
  };
  const events: Event[] = [
    onset("U01", 10), onset("U02", 12),
    { type: "signal_observed", t: H(20), unit_id: "U01", batch_id: "B-U01", signal: "DO", limit: "low" },
    ...harvest("U01", [[19, 21]]), ...harvest("U02", [[19, 21], [22, 24]]), ...harvest("U03", [[19, 21]]),
    { type: "pool_formed", t: H(22), pool_id: "PA", cycle_ids: ["C-B-U01-1", "C-B-U02-1"] },
    { type: "pool_formed", t: H(25), pool_id: "PB", cycle_ids: ["C-B-U02-2", "C-B-U03-1"] },
    ...sample("PA", 22), ...sample("PB", 25),
  ];

  it("Given the log When T is read Then the signalling unit's items and the pool that holds its eluate are direction 2, the sibling's direction 3, and the clean unit's are outside T", () => {
    const got = info(events);
    expect(got).toEqual({
      "harvest:H-B-U01": "2",
      "harvest:H-B-U02": "3 in hand", // created at 18 h, its last cycle starts at 22 h, after the signal at 20 h
      "chromatography_cycle:C-B-U01-1": "2",
      "chromatography_cycle:C-B-U02-1": "3",
      "chromatography_cycle:C-B-U02-2": "3",
      "pool:PA": "2", // formed at 22 h, after the signal at 20 h: in T and not in hand
      "pool:PB": "3",
      "sample:PA-S1": "2",
      "sample:PB-S1": "3",
      "result:PA-S1/titer": `2 released ${H(22.5) + 60}`,
      "result:PB-S1/titer": `3 released ${H(25.5) + 60}`,
    });
    const t = downstreamTruth({ events });
    expect(t.universe.filter((k) => !t.touched.includes(k))).toEqual(["chromatography_cycle:C-B-U03-1", "harvest:H-B-U03"]);
  });

  it("Given a harvest whose onset is not before it Then it is not in T: the onset has to come before the harvest (rule R11)", () => {
    const late = events.map((e) => (e.type === "contamination_onset" && e.unit_id === "U02" ? { ...e, t: H(18) } : e));
    expect(Object.keys(info(late))).not.toContain("harvest:H-B-U02");
  });
});
