import { describe, expect, it } from "vitest";
import { poolOriginTruth } from "../../src/evaluate/pool_truth.ts";
import type { Event } from "../../src/generated/event.schema";
import { H } from "../support/breakout_streams.ts";
import { FX10_TRUTH } from "../support/fx10_records.ts";
import { FX10_STREAM } from "../support/fx10_streams.ts";

// S4 batch 4, the truth side of the SC10 metric (spec 12.2 rule R8): the truth origin set of each pool sample and the results it measured, read from the truth log and never from the recorded world. The
// expected values are FX10_TRUTH, typed by hand in S4 batch 1 from the FX10a text; the log is the FX10a stream (engine/tests/support/fx10_streams.ts), whose events carry the fields these readers use.
// A pool sample's batches are the batches of the harvests of the cycles of its pool: pool_sample_drawn names the pool, pool_formed its cycles, harvest_split the cycles of a harvest, harvest_item_created
// the batch of the harvest.

// the truth log carries the hidden truth map of each pool sample ({titer 20, sec_hmw 1.3}, A230 and A231); the observable stream of the recorder tests does not (S5 batch 2, review finding 5)
const LOG = FX10_STREAM.map((e) => (e.type === "pool_sample_drawn" ? { ...e, true_state: { titer: 20, sec_hmw: 1.3 } } : e)) as unknown as Event[];

describe("SC10 pool genealogy, the truth of the pool samples (FX10a)", () => {
  it("Given the FX10a truth log When the truth of the pool samples is read Then P1-S1 has the origin {B1, B2} and P2-S1 {B2, B3}, with the results and the instants typed in FX10b", () => {
    expect(poolOriginTruth(LOG, FX10_TRUTH.horizon_s)).toEqual(FX10_TRUTH);
  });

  it("Given the same log When the routine sample U1-S1 is looked for Then it is not a pool sample and has no entry: the unit is the pool sample", () => {
    expect(poolOriginTruth(LOG, FX10_TRUTH.horizon_s).samples.map((s) => s.sample_id)).toEqual(["P1-S1", "P2-S1"]);
  });

  it("Given a log with no downstream event When the truth is read Then there is no pool sample (rule R12: nothing below exists without a downstream block)", () => {
    const routine = LOG.filter((e) => !["harvest_item_created", "harvest_split", "cycle_eluted", "pool_formed", "pool_sample_drawn"].includes(e.type) && !("request_id" in e && e.request_id.startsWith("P")));
    expect(poolOriginTruth(routine, FX10_TRUTH.horizon_s)).toEqual({ samples: [], horizon_s: FX10_TRUTH.horizon_s });
  });

  it("Given the horizon is passed in Then it is returned as given: the metric counts the pool results after it (rule R6)", () => {
    expect(poolOriginTruth(LOG, H(343.5) + 100).horizon_s).toBe(H(343.5) + 100);
  });
});
