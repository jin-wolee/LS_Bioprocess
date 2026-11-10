import type { EdgeRelation } from "../types.ts";

// The two relation sets of the lineage edges (spec 12.2 rule R9; 12.7 C47). The lot and equipment relations (`consumed_in`, `seeded_from`, `used_in`) are the one-hop step of direction 3: an edge from
// a lot or an equipment item to the batch, or to the process event of a batch, that used it. The derivation relations (`harvested_from`, `split_into`, `pooled_into`, `drawn_as`) run from a batch down to
// a pool sample and are read by the forward closure of S4 batch 5. A reader names the set it reads and never takes an edge of one for the other: before S4 the reader took every edge that is not
// `used_in` for a lot edge, which held only because no derivation edge ended at the id of a process event or at a batch. The type makes a relation added later choose its set.
export const RELATION_SET = {
  consumed_in: "lot_equipment", seeded_from: "lot_equipment", used_in: "lot_equipment",
  harvested_from: "derivation", split_into: "derivation", pooled_into: "derivation", drawn_as: "derivation",
} as const satisfies Record<EdgeRelation, "lot_equipment" | "derivation">;
