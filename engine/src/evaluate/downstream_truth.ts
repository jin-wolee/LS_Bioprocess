import type { Event } from "../generated/event.schema";

// `T` downstream (spec section 12.2 rule R11): the harvests, cycles, pools, pool samples and pool results that hold material of an affected unit whose onset is before its harvest, and the search
// universe of direction 3 over every downstream item of the run. NOT BUILT: this is the stub that the red tests of S4 batch 1 import (FX12p). S4 batch 5 builds it beside `breakoutTruth`
// (evaluate/breakout_truth.ts), which it extends with the downstream kinds. Items are named `<kind>:<id>`, a result `result:<request>/<analyte>`, sorted.

export interface DownstreamTruth {
  touched: readonly string[];
  universe: readonly string[];
}

export const downstreamTruth: (truth: { events: readonly Event[] }) => DownstreamTruth = () => {
  throw new Error("not built: S4 batch 5");
};
