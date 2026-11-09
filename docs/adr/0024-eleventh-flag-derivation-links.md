# ADR-0024: Eleventh flag: derivation links (amends ADR-0005)
- **Status:** Accepted
- **Date:** 2026-11-09
## Context

S4 builds the downstream genealogy of SC10 (spec section 7; ADR-0023): a batch is harvested, the harvest is split over several Protein A cycles and re-pooled, and eluates of different batches can be merged into one pool (A052; data_model section 12). Only such a merge makes the lineage many-to-many. The questions it raises are lineage questions: which batches a pool result comes from (the origin query of data_model section 12), and, after a contamination, which harvests, pools and results downstream of an affected batch the investigation must reach (walk-back direction 2, data_model section 15.4).

The record can answer them only if it stores the derivation relations `harvested_from`, `split_into` and `pooled_into` as edges between keyed items, and the pool sample with the pool as its key. Question 8 of data_model section 14 left them open until S4. ADR-0017 (`material_lot_links`) and ADR-0020 (`equipment_links`) covered lots and equipment; neither covers derivation. ADR-0005 says that a further flag needs its own proposed ADR.

## Options

1. **Widen the ninth flag, `material_lot_links`, to derivation links.**
   - Pro: the flag count stays at ten; a pool can be read as a material lot of the downstream process.
   - Con: one flag then carries two mechanisms, so the ablation cannot say whether lot links or derivation links moved a metric; it changes the meaning of an accepted flag.
2. **An eleventh flag, `derivation_links`.**
   - Pro: every difference still traces to one mechanism; C with this flag off joins the one-flag-off ablation, so SC10 shows the effect of derivation links apart from that of lot and equipment links.
   - Con: one more flag in every architecture key, preset table, ablation list and lab control (the places of spec section 11.8.6).
3. **No flag: every architecture stores derivation edges.**
   - Pro: nothing to enumerate; a downstream batch record always names what was pooled.
   - Con: SC10 then compares nothing, since every architecture reconstructs every pool exactly; the free-text record of a manual architecture, which a query cannot join, has no place in the model.

## Decision

Proposed: option 2.

| Flag | On | Off | C minus this flag (expected outcome of a forced-error fixture) |
|---|---|---|---|
| `derivation_links` | a harvest, a Protein A cycle and a pool are keyed items, the recorder writes the `harvested_from`, `split_into` and `pooled_into` edges, and the sample drawn from a pool stores the pool id as a key | no edge; at most a free-text note of the pooled harvests in the batch record, which a query cannot join; the pool sample carries the pool name as a label | the origin query of a pool result returns no batch, and walk-back direction 2 stops at the affected batch: its harvest, the pools it reached and their results are invisible |

- Presets: A off; B off (the author's choice: a LIMS-lite system logs the pool sample, while the pooling itself stays on the batch record, as lot consumption does under ADR-0017); C on, so C has all eleven flags.
- The flag is read only where downstream items exist, that is with the downstream extension of S4. With none, nothing reads it and no recorded value changes; outputs that list the flags of an architecture gain one entry, as for ADR-0017 and ADR-0020.
- S4 adds a forced-error fixture typed by hand before any run: pool P1 merges cycles of batches B1 and B2, and pool P2 merges a cycle of B2 with one of B3. With the flag on, the origins of a P1 result are B1 and B2, and direction 2 from B1 reaches P1 and its results but not B2 or P2. With it off, the origin query returns no batch and direction 2 reaches nothing past B1.
- The number of cycles per harvest and the pooling plan have no source; they are scenario inputs, not numbers of the engine (A052 says only that one harvest runs over several cycles and that the eluates are pooled).

## Consequences

- Positive: SC10 results stay attributable to single mechanisms; the ablation separates derivation links from lot and equipment links; walk-back direction 2 gets the record it needs.
- Negative: eleven flags make one more ablation and one more control in the lab; every place that enumerates the flags must be kept in step (spec section 11.8.6 lists them).
- Open: none beyond those of ADR-0017.

## Evidence

- Decisions it builds on: ADR-0005 (flags and presets; a further flag needs its own ADR), ADR-0013 (the walk-back through pools waits for S4), ADR-0017 and ADR-0020 (the same shape), ADR-0023 (S4 scope).
- Design: `docs/design/data_model.md` sections 12, 14 (question 8) and 15.4; `docs/design/simulation_spec.md` section 7 (SC10) and section 11.8.6 (the places that list flags); A052, A053, A054 (provisional).
- No `S###` applies: the choice is a design decision about the record.

## Author statement (verbatim, if any)

> "둘 다 수락, B 끔 (Recommended)" (chat, 2026-11-09, asked to decide ADR-0023 and ADR-0024 with the presets A off, B off, C on)

## Decider's note
Decided by the author in chat on 2026-11-09: "둘 다 수락, B 끔 (Recommended)" (presets A off, B off, C on).
