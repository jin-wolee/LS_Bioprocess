import { describe, expect, it } from "vitest";
import { truthFrom } from "../../src/evaluate/truth.ts";
import { runSeed } from "../../src/experiments/assembly/run_seed.ts";
import type { ObservableEvent } from "../../src/observe.ts";
import { WORLD, WORLD_EVENTS, seedInput, truthEvents } from "../support/eval_fixture.ts";

// S4 batch 3b: "the section 8 request metrics read routine requests only" (spec 12.2 rule R15, data_model 17.4). The hand world of the evaluator tests (eval_fixture.ts: three drawn samples and one
// refused draw) gets a harvest item, a cycle, a pool and a pool sample P1-S1 with a titer result added to both its truth log and its observable stream. The metrics of every architecture must be
// those of the world without them, with one stated exception: `utilisation` counts the analyzer's busy time from the truth log, and the pool visit really is HPLC work (SC15 reads it).
// Expected: equal. The metrics walk `truth.requests`, which come from `sample_drawn` events only, so the pool request is not one; this test guards that the pool rows in the record change no figure.

const AN = { analyzer: "AN-1" };
const POOL: ObservableEvent[] = [
  { type: "harvest_item_created", t: 12000, harvest_id: "H-B-U1", batch_id: "B-U1", unit_id: "U1" },
  { type: "harvest_split", t: 12000, harvest_id: "H-B-U1", cycle_ids: ["C-B-U1-1"] },
  { type: "cycle_eluted", t: 13000, cycle_id: "C-B-U1-1", harvest_id: "H-B-U1", started_at: 12000 },
  { type: "pool_formed", t: 14000, pool_id: "P1", cycle_ids: ["C-B-U1-1"] },
  { type: "pool_sample_drawn", t: 15000, sample_id: "P1-S1", pool_id: "P1", operator_id: "OP-1", aliquot_id: "P1-S1-A1" },
  { type: "request_queued", t: 15000, request_id: "P1-S1", attempt: 1, visit: 1, group: "HPLC", seq: 9001 },
  { type: "visit_started", t: 15100, request_id: "P1-S1", attempt: 1, visit: 1, ...AN, setup_s: 0 },
  { type: "run_started", t: 15100, request_id: "P1-S1", attempt: 1, visit: 1, ...AN },
  { type: "result_measured", t: 15400, request_id: "P1-S1", attempt: 1, visit: 1, ...AN, analyte: "titer", value: 20 },
  { type: "qc_result", t: 15400, request_id: "P1-S1", attempt: 1, visit: 1, ...AN, outcome: "qc_passed" },
  { type: "visit_finished", t: 15400, request_id: "P1-S1", attempt: 1, visit: 1, ...AN },
];

const withPool = runSeed(seedInput({
  events: [...WORLD_EVENTS, ...POOL],
  truth: truthFrom(truthEvents([...WORLD_EVENTS, ...POOL]), {
    visits: { S1: 1, S2: 1, S3: 1 }, deadlines: { S1: 1800, S2: 7000, S3: 36000 }, operators: [{ operator_id: "OP-1", qualified: true }, { operator_id: "OP-2", qualified: false }], analyzers: ["AN-1"],
  }),
}));
const without = runSeed(seedInput());

describe("S4 batch 3b: the section 8 request metrics with a pool sample in the record", () => {
  it("Given the hand world with a pool sample added When each architecture is evaluated Then the pool results are in the record", () => {
    expect(Object.values(withPool.datasets).map((ds) => ds.result.filter((r) => r.request_id === "P1-S1").map((r) => r.analyte))).toEqual([["titer"], ["titer"]]);
    expect(Object.values(without.datasets).map((ds) => ds.result.some((r) => r.request_id === "P1-S1"))).toEqual([false, false]);
  });

  it("Given the same world Then the request count is still four (the pool request is not a request of the metrics) and every metric but utilisation is the one without the pool sample", () => {
    expect(withPool.cells.map((c) => c.n_requests)).toEqual([4, 4]);
    expect(WORLD.requests).toHaveLength(4);
    const strip = (cells: typeof without.cells) => cells.map((c) => ({ ...c, metrics: { ...c.metrics, utilisation: null } }));
    expect(strip(withPool.cells)).toEqual(strip(without.cells));
  });

  it("Given the pool visit on AN-1 Then utilisation does count it: the busy time of the shared analyzer is a truth quantity", () => {
    const busy = (cells: typeof without.cells) => JSON.stringify(cells.map((c) => c.metrics.utilisation));
    expect(busy(withPool.cells)).not.toEqual(busy(without.cells));
  });
});
