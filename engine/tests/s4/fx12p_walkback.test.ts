import { beforeAll, describe, expect, it } from "vitest";
import { downstreamTruth } from "../../src/evaluate/downstream_truth.ts";
import { ablate } from "../../src/record/architecture.ts";
import { investigate, signalsOf } from "../../src/record/investigate/investigate.ts";
import type { Investigation } from "../../src/record/investigate/investigate.ts";
import type { RecordedDataset } from "../../src/record/types.ts";
import { H } from "../support/breakout_streams.ts";
import { FX12P } from "../support/fx12p_scenario.ts";
import { FX12P_MASTER, FX12P_OBSERVABLE, FX12P_TRUTH_EVENTS } from "../support/fx12p_streams.ts";
import { ALL, CFG, config, names, recAs, run } from "../support/investigate_setup.ts";
import type { Name } from "../support/investigate_setup.ts";

// S4 batch 1, SC12 pool variant (spec 12.4 FX12p; rules R9 to R11; decision D5): the walk-back of architecture C reaches the pool that took material from an affected sibling. The FX12p streams are typed by
// hand in engine/tests/support/fx12p_streams.ts from the timetable derived in fx12p_scenario.ts; every expected set below is typed from the FX12p text, never read off the code.
//   The first signal is U03's at 351 h, d1 = 2 h, so D = 353 h; the assumed lag is 12 h (A139). Direction 3 from B-U03: its lots SL-3 and ML-X, the sibling batch B-U01 (it used ML-X at 338 h, and has
//   no result at or after that), and the closure from B-U01: H-B-U01, C-B-U01-1, P1, P1-S1 and its two results. Not B-U02 (it shares only ML-1 with the sibling, and the walk goes one step), H-B-U02 or
//   C-B-U02-1. Holds at D on the downstream items that have a target kind and are in hand: P1 and each of the two pool results (the harvest and the cycle are consumed before D; a cycle and a pool sample
//   have no target kind). The two pool results, released at 347.25 h + 3840 s (before D), get a version 2 (the retro-flag).
// History: S4 batch 1 typed these cells against a walk-back that followed lot and equipment edges only, so the cells that need the closure and the downstream holds (C and C minus equipment_links), the typed
// reach (`derivation` did not exist), the three cells of `T` and the cell "C minus derivation_links" were `it.fails` or `it.todo`; the cells that expect nothing (A, B, and C without material_lot_links)
// held on arrival and said so. S4 batch 5 built the closure, the holds on a harvest and a pool, `Reach.derivation`, `T` downstream and direction 2, and flipped every one of them to `it`; the expected values
// are those of batch 1, unchanged. The cell "C minus derivation_links" (the eleventh flag exists since batch 3a) is a real test.

const D = H(FX12P.decision);
const TRUTH_DOWNSTREAM = ["harvest:H-B-U01", "chromatography_cycle:C-B-U01-1", "pool:P1", "sample:P1-S1", "result:P1-S1/titer", "result:P1-S1/sec_hmw"];
const LOTS_AND_SIBLING = ["material_lot:ML-X", "material_lot:SL-3", "batch:B-U01"];

/** `kind:id` as the tables name an item; a result is `result:<request>/<analyte>` (a pool sample has two results). */
const label = (ds: RecordedDataset, kind: string, id: string): string => {
  if (kind !== "result") return `${kind}:${id}`;
  const r = ds.result.find((x) => x.result_id === id);
  return `result:${r?.request_id}/${r?.analyte}`;
};
const DOWNSTREAM_KIND = /^(harvest|chromatography_cycle|pool|sample):|^result:P1-S1\//;

interface Cell {
  reach: { direction3: boolean; lots: boolean; equipment: boolean; derivation: boolean };
  dir3: string[];
  holds: string[];
  flagged: string[];
}
const FLAGGED = ["P1-S1/sec_hmw/v2", "P1-S1/titer/v2"];
const WITH_POOL: Omit<Cell, "reach"> = { dir3: names(...LOTS_AND_SIBLING, ...TRUTH_DOWNSTREAM), holds: names("pool:P1", "result:P1-S1/titer", "result:P1-S1/sec_hmw"), flagged: FLAGGED };
const NOTHING: Omit<Cell, "reach"> = { dir3: [], holds: [], flagged: [] };
const CELL: Record<Name, Cell> = {
  A: { reach: { direction3: false, lots: false, equipment: false, derivation: false }, ...NOTHING },
  // B: equipment_links on and no equipment exists: direction 3 is reachable and returns nothing; derivation_links is off (D2)
  B: { reach: { direction3: true, lots: false, equipment: true, derivation: false }, ...NOTHING },
  C: { reach: { direction3: true, lots: true, equipment: true, derivation: true }, ...WITH_POOL },
  // no lot edge, so no sibling and nothing downstream
  "C-L": { reach: { direction3: true, lots: false, equipment: true, derivation: true }, ...NOTHING },
  // FX12p has no equipment, so C minus equipment_links equals C
  "C-E": { reach: { direction3: true, lots: true, equipment: false, derivation: true }, ...WITH_POOL },
};
/** The cells that need the closure and the downstream holds: red until batch 5. The others expect nothing and already hold. */
const needsPool = (n: Name): boolean => n === "C" || n === "C-E";

describe.each(ALL)("SC12 pool variant (FX12p), walk-back and holds under %s", (n) => {
  const cell = CELL[n];
  let inv: Investigation;
  let ds: RecordedDataset;
  beforeAll(() => {
    inv = run(FX12P_OBSERVABLE, FX12P_MASTER, n);
    ds = inv.dataset;
  });
  const walk = () => inv.walks[0];

  it("Given the signal of U03 at 351 h When the walk-back runs Then the decision is at D = 353 h and the estimated onset is 339 h, the onset of U03 (green on arrival)", () => {
    expect(inv.walks).toHaveLength(1);
    expect([walk()?.decision_at, walk()?.estimated_onset]).toEqual([D, H(339)]);
  });

  it("Given the flags of the architecture Then the reach of direction 3 is the typed one and says whether the derivation edges can be read", () => {
    expect(walk()?.reachable).toEqual(cell.reach);
  });

  it(`Given the lot edges and the derivation edges the architecture stores Then direction 3 returns ${needsPool(n) ? "the lots, the sibling batch B-U01 and its closure down to the two pool results, and not B-U02, H-B-U02 or C-B-U02-1" : "nothing (green on arrival)"}`, () => {
    const items = (walk()?.items ?? []).filter((i) => i.direction === 3);
    expect(items.map((i) => label(ds, i.kind, i.id)).sort()).toEqual(cell.dir3);
    expect((walk()?.items ?? []).some((i) => (i.direction as number) === 2)).toBe(false);
  });

  it(`Given the walk-back at D Then the downstream holds are ${needsPool(n) ? "one on P1 and one on each pool result, none on a harvest, a cycle or the pool sample" : "none (green on arrival)"}`, () => {
    const placed = (ds.quality_hold ?? []).filter((h) => h.placed_at === D).map((h) => label(ds, h.target_kind, h.target_id)).filter((x) => DOWNSTREAM_KIND.test(x));
    expect(placed.sort()).toEqual(cell.holds);
  });

  it(`Given the pool results released before D Then ${needsPool(n) ? "both get a version 2 with the same value, flagged at D with the reference of their hold" : "none is flagged (green on arrival)"}`, () => {
    const flagged = ds.result.filter((r) => r.hold_id != null && r.request_id === "P1-S1");
    expect(flagged.map((r) => `${r.request_id}/${r.analyte}/v${r.version}`).sort()).toEqual(cell.flagged);
    for (const v of flagged) {
      const before = ds.result.find((r) => r.result_id === v.supersedes);
      expect([v.value, v.ingested_at, v.hold_id]).toEqual([before?.value, D, (ds.quality_hold ?? []).find((h) => h.target_id === before?.result_id)?.hold_id]);
    }
  });

  if (needsPool(n)) {
    it("Given the first signal at 351 h and D at 353 h Then the hold on P1 is placed d1 = 7200 s after the signal: the time to containment of P1", () => {
      const onPool = (ds.quality_hold ?? []).find((h) => label(ds, h.target_kind, h.target_id) === "pool:P1");
      expect(onPool, "the hold on pool:P1").toBeDefined();
      expect((onPool?.placed_at as number) - H(FX12P.signal_u03)).toBe(CFG.decision_delay_s);
    });
  }
});

describe("SC12 pool variant (FX12p), T: the downstream items an affected unit touched", () => {
  // The harvest of U01 (onset 338 h before its harvest at 344 h), the cycle that holds its eluate, the pool P1 that holds that cycle, the pool sample and its two results: six items. U02 is clean: its harvest and
  // cycle are in the search universe, not in T, so the false-alarm denominator is 2. P1 is in T because it holds the eluate of U01 although it also holds that of U02.
  it("Given the truth log of FX12p When T is read Then it holds H-B-U01, C-B-U01-1, P1, P1-S1 and its two results, and the universe of direction 3 adds H-B-U02 and C-B-U02-1", () => {
    const t = downstreamTruth({ events: FX12P_TRUTH_EVENTS });
    expect([...t.touched].sort()).toEqual(names(...TRUTH_DOWNSTREAM));
    expect([...t.universe].sort()).toEqual(names(...TRUTH_DOWNSTREAM, "harvest:H-B-U02", "chromatography_cycle:C-B-U02-1"));
  });

  it("Given the walk-back of C and T When recall, precision and the false-alarm rate are counted Then the downstream recall is 6 of 6, the precision 6 of 6 and the false-alarm rate 0 of 2", () => {
    const inv = run(FX12P_OBSERVABLE, FX12P_MASTER, "C");
    const found = (inv.walks[0]?.items ?? []).map((i) => label(inv.dataset, i.kind, i.id)).filter((x) => DOWNSTREAM_KIND.test(x));
    const t = downstreamTruth({ events: FX12P_TRUTH_EVENTS });
    const touched = new Set(t.touched);
    const outside = t.universe.filter((x) => !touched.has(x));
    expect([found.filter((x) => touched.has(x)).length, touched.size]).toEqual([6, 6]);
    expect([found.filter((x) => touched.has(x)).length, found.length]).toEqual([6, 6]);
    expect([found.filter((x) => outside.includes(x)).length, outside.length]).toEqual([0, 2]);
  });

  it("Given the walk-back of A, B and C minus material_lot_links When the downstream recall is counted Then it is 0 of 6 (A: direction 3 not reachable; B: reachable, nothing returned; C minus material_lot_links: no lot edge, so no sibling)", () => {
    const touched = new Set(downstreamTruth({ events: FX12P_TRUTH_EVENTS }).touched);
    expect(touched.size).toBe(6);
    for (const n of ["A", "B", "C-L"] as const) {
      const inv = run(FX12P_OBSERVABLE, FX12P_MASTER, n);
      const found = (inv.walks[0]?.items ?? []).map((i) => label(inv.dataset, i.kind, i.id)).filter((x) => touched.has(x));
      expect([n, found.length]).toEqual([n, 0]);
    }
  });

  // The cell "C minus derivation_links" (the lots, the sibling batch and nothing downstream: downstream recall 0 of 6): the flag exists since S4 batch 3a, and the closure reads nothing without it.
  it("Given architecture C minus derivation_links When the walk-back runs Then direction 3 returns the lots SL-3 and ML-X and the sibling B-U01 and nothing downstream, and the downstream recall is 0 of 6", () => {
    const inv = investigate(recAs(FX12P_OBSERVABLE, FX12P_MASTER, ablate(config("C"), "derivation_links")), signalsOf(FX12P_OBSERVABLE), CFG);
    const found = (inv.walks[0]?.items ?? []).filter((i) => i.direction === 3).map((i) => label(inv.dataset, i.kind, i.id));
    expect(found.sort()).toEqual(names(...LOTS_AND_SIBLING));
    expect(inv.walks[0]?.reachable).toEqual({ direction3: true, lots: true, equipment: true, derivation: false });
    const touched = new Set(downstreamTruth({ events: FX12P_TRUTH_EVENTS }).touched);
    expect([found.filter((x) => touched.has(x)).length, touched.size]).toEqual([0, 6]);
    expect((inv.dataset.quality_hold ?? []).filter((h) => DOWNSTREAM_KIND.test(label(inv.dataset, h.target_kind, h.target_id)))).toEqual([]);
  });
});
