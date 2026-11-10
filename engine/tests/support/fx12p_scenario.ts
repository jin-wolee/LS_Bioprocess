import { h, q, set } from "../breakout/support.ts";
import { patched, rawScenario } from "./scenarios.ts";
import type { Json } from "./schemas.ts";

// FX12p, the scenario inputs (spec 12.4, "Pool walk-back"): the five SC12 files have one cohort and no pool, so the fixture is the medium-lot scenario of SC12 with the settings and blocks below. Written
// in S4 batch 1, before any run; the timetable is derived from these inputs on the lines marked "=", every instant in hours from the scenario start (seconds are hours times 3600).
//
//   Four reactors in one bay, cohorts of two, one day apart (cohort_size 2, cohort_interval_d 1), inoculation at 08:00 and steps of 15 min (inoculation_start_min 480, inoculation_step_min 15):
//     U01 8 h, U02 8.25 h (day 0);  U03 32 h, U04 32.25 h (day 1, = 24 + 8).        Production 14 d = 336 h (A004).
//   Scheduled end (and harvest, because harvest_viability_pct 1 % is far below any viability of the run, so the rule A013 never fires):
//     U01 = 8 + 336 = 344 h (day 14, a Monday, 08:00);   U02 = 8.25 + 336 = 344.25 h;   U03 = 32 + 336 = 368 h;   U04 = 368.25 h.
//   The medium lot ML-X is contaminated from 337 h. U01 consumes it at 338 h and U03 at 339 h, so the onsets are 338 h and 339 h. The lag is 12 h (A139) on the 60 s sensor cadence:
//     signal U01 = 338 + 12 = 350 h, after its end at 344 h: U01 is silent (rule R13), 6 h < one lag before its end;   signal U03 = 339 + 12 = 351 h, before its end at 368 h.
//   d1 = 2 h (A176): the first signal is U03's, 351 h, so the deviation opens at 351 h and the first decision D = 351 + 2 = 353 h;  U03 stops at 353 h (< 368 h) and is confirmed (U03-CONF) at 353 h.
//     Rule S4 (no consumption at or after D): 338 h and 339 h are before 353 h.  The sterility result = 353 + 14 d (A143) = 353 + 336 = 689 h, inside the horizon 29 d = 696 h (A189 allows 42 d).
//   Downstream: one cycle for U01, starting at the harvest and 120 min long: 344 to 346 h;  one for U02: 344.25 to 346.25 h.  The pool P1 takes both and forms 30 min after the last end:
//     346.25 + 0.5 = 346.75 h;  the sample P1-S1 is drawn 30 min later (A234): 347.25 h.
//   The HPLC at 347.25 h = day 14 11:15 is inside the staffed window (08:00 to 18:00) and outside the QC window (08:00 to 08:30), idle (the routine samples of the morning are done) and has titer loaded.
//     titer visit: no setup, 60 s (A028): result at 347.25 h + 60 s.   SEC visit: queued at the end of the titer visit, setup 3600 s (A030), run 180 s (A229): result at 347.25 h + 60 + 3600 + 180 =
//     347.25 h + 3840 s = 348.3167 h = day 14 12:19, still before D (353 h). (Spec 12.4 writes "240 s after the draw" for the SEC result, which holds only with a changeover of 0 s; see the report.)

/** The timetable above, in hours. */
export const FX12P = {
  inoculated: { U01: 8, U02: 8.25, U03: 32, U04: 32.25 },
  harvest: { U01: 344, U02: 344.25 },
  onset: { U01: 338, U03: 339 },
  signal_u03: 351,
  decision: 353,
  cycle: { U01: [344, 346], U02: [344.25, 346.25] },
  pool_formed: 346.75,
  pool_sample: 347.25,
  titer_after_s: 60,
  sec_after_s: 60 + 3600 + 180,
  sterility_result: 689,
  horizon_days: 29,
} as const;

const seed = (lot_id: string): Json => ({ lot_id, kind: "seed", prepared_at: h(0) });
const medium = (lot_id: string): Json => ({ lot_id, kind: "medium", prepared_at: h(0) });

const breakout = (): Json => ({
  profile: "bacterial",
  origin: { kind: "medium_lot", lot_id: "ML-X", contaminated_at: h(337, "A157") },
  topology: {
    lots: [seed("SL-1"), seed("SL-2"), seed("SL-3"), seed("SL-4"), medium("ML-1"), medium("ML-2"), medium("ML-X")],
    consumption: [
      { unit_id: "U01", lot_id: "SL-1" }, { unit_id: "U02", lot_id: "SL-2" }, { unit_id: "U03", lot_id: "SL-3" }, { unit_id: "U04", lot_id: "SL-4" },
      { unit_id: "U01", lot_id: "ML-1", at: h(12) }, { unit_id: "U02", lot_id: "ML-1", at: h(12) }, { unit_id: "U04", lot_id: "ML-2", at: h(36) },
      { unit_id: "U01", lot_id: "ML-X", at: h(338) }, { unit_id: "U03", lot_id: "ML-X", at: h(339) },
    ],
  },
  response: { signal_to_response: h(2, "A176"), positive_to_hold: h(4, "A176") },
  confirm: ["U03"],
  inputs: { bioburden_sample_volume_ml: q(2, "mL", "A225") },
});

const downstream = (): Json => {
  const min = (value: number, ref: string): Json => q(value, "min", ref);
  const cycle = { start: min(0, "A232"), end: min(120, "A232") };
  return {
    cycle_plan: [{ unit_id: "U01", cycles: [cycle] }, { unit_id: "U02", cycles: [structuredClone(cycle)] }],
    pooling_plan: [{ pool_id: "P1", cycles: ["C-B-U01-1", "C-B-U02-1"], formed_after: min(30, "A233") }],
    pool_sample_delay: min(30, "A234"),
  };
};

/** The pool truth map of rule R4 as two scenario settings (S4 batch 2): A230 and A231 at their ledger values; the downstream block has no field for them. */
export const POOL_TRUTH_SETTINGS = (): Json => ({ pool_titer_g_per_l: q(20, "g/L", "A230"), pool_sec_hmw_pct: q(1.3, "%", "A231") });

/** The scenario of FX12p: the medium-lot scenario of SC12 with four reactors in two cohorts, the HPLC beside the all-in-one, the break-out block above and the downstream block. */
export const fx12pDoc = (): Json => {
  const doc = patched(rawScenario("sc12_medium_lot"), {
    // harvest_viability_pct of A013 at 1 %: the rule never fires, so the scheduled harvest is the harvest (the sc12 files set 80 %, where it harvests at day 12 10:00, before the scheduled day 14)
    settings: { reactor_count: 4, bay_size: 4, cohort_size: 2, cohort_interval_d: 1, analyzer_count: 2, horizon_days: FX12P.horizon_days, harvest_viability_pct: 1 },
    fields: { scenario_id: "fx12p", analyzer_profiles: ["allinone_atline", "hplc_titer_sec"], breakout: breakout(), downstream: downstream() },
  });
  Object.assign(doc.settings as Json, POOL_TRUTH_SETTINGS());
  return doc;
};

/** Variant 1 of the loader cells: U01 consumes ML-X at 331.5 h, and the lot is contaminated from then (else U01 is not affected at all): the signal is at 343.5 h, before its end at 344 h, and the stop at 345.5 h, after it. */
export const fx12pEarlyConsumption = (): Json => {
  let doc = fx12pDoc();
  doc = set(doc, "breakout.origin.contaminated_at", h(331.5, "A157"));
  const consumption = (doc.breakout as { topology: { consumption: Json[] } }).topology.consumption;
  const u01 = consumption.find((c) => c.unit_id === "U01" && c.lot_id === "ML-X") as Json;
  u01.at = h(331.5);
  return doc;
};

/** Variant 2 of the loader cells: only U01 consumes ML-X, so every consumer is silent and the event has no signalling unit. */
export const fx12pAllSilent = (): Json => {
  const doc = fx12pDoc();
  const topology = (doc.breakout as { topology: { consumption: Json[] } }).topology;
  topology.consumption = topology.consumption.filter((c) => !(c.unit_id === "U03" && c.lot_id === "ML-X"));
  return doc;
};
