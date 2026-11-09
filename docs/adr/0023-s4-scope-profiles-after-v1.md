# ADR-0023: S4 scope: cell-line and operating-mode profiles move after v1.0 (amends ADR-0013's schedule)
- **Status:** Accepted
- **Date:** 2026-11-09
## Context

The S4 row of the build plan (`docs/prompts/00_master_build.md`, row "S4 DSP") lists genealogy, HPLC contention, the cell-line and operating-mode profiles and SC13 and SC14, with one gate: a many-to-many lineage query test. ADR-0013 schedules the cell-line and operating-mode profiles in S4, and the spec puts SC9 (perfusion campaign), SC10 (pool genealogy) and SC11 (GMP preset) in S4 (section 7) and SC13 and SC14 there too (section 11.5). None of it is built: no harvest window, no pool, no derivation edge and no port count exist in the engine or the lab.

The items are not the same size. SC10 and HPLC contention extend mechanisms that already exist: lineage edges and the recursive origin query (data_model sections 12 and 13), and the sequence-dependent setup between two methods on one instrument (spec section 4.4; the `hplc` profile already carries `setup_s`, A030). The profiles add three profile families, a per-reactor parameter draw, perfusion streams, harvest windows, a port count and new scenario-level metrics (spec sections 11.2, 11.3 and 11.6). Every figure of the profiles rests on sources below `main-reread`, so none of it may appear on a public page until those sources are re-read (spec section 11, header). The break-out events of S3, one extension of the same size, ran from 2026-10-30 to 2026-11-04.

The author asked to finish the S4 gate first and reach S5 and v1.0 before the profiles.

## Options

1. **Keep ADR-0013's schedule: everything above in S4.**
   - Pro: the design is followed as written; v1.0 shows clone and mode variation.
   - Con: S4 is likely larger than S3; v1.0 waits on work whose figures may not reach a public page anyway.
2. **S4 is the plan's gate: SC10, walk-back direction 2 and HPLC contention. The profiles, SC9, SC11, SC13 and SC14 move to a session after v1.0.**
   - Pro: the smallest step that passes the S4 gate and reaches v1.0; S4 reuses existing mechanisms.
   - Con: v1.0 has one clone and one mode, so the question of SC13 ("cell line or instrument?") stays open in v1.0, and the context unit never changes (SC9, SC14).
3. **S5 first, v1.0 at the present scope, all of S4 after it.**
   - Pro: the earliest v1.0.
   - Con: v1.0 leaves out the plan's own S4 gate, and walk-back direction 2 (data_model section 15.4) stays unbuilt.

## Decision

Proposed: option 2 (the author's choice in chat).

| Item | Was | Now |
|---|---|---|
| SC10 pool genealogy, walk-back direction 2 | S4 | S4 |
| HPLC contention (titer and SEC purity on one HPLC) | S4 | S4 |
| Cell-line profiles, SC13 | S4 (ADR-0013) | after v1.0 |
| Operating-mode profiles, SC14, `port_change`, draws beyond the port limit | S4 (ADR-0013) | after v1.0 |
| SC9 perfusion campaign and harvest windows | S4 | after v1.0 |
| SC11 GMP preset | S4 | after v1.0 |
| Lot withdrawal (A187 (provisional)), the N-1 seed train walk | S4 | after v1.0 |

- Nothing else of ADR-0013 changes: one generic mechanism for profiles, off by default, the open loop of break-out events.
- In S4 a batch has one harvest. The relation from a batch to a harvest window (`harvested_from`, data_model section 15) waits for perfusion.
- After this ADR is accepted, the session columns of spec sections 7, 11.1 and 11.5, the "S4 DSP" row of `docs/prompts/00_master_build.md` and the "Planned extensions" texts follow it.

## Consequences

- Positive: S4 has one gate and reuses existing mechanisms; v1.0 can carry downstream lineage.
- Negative: v1.0 shows no clone or mode variation; the public texts must keep calling the profiles designed, not built; the model card of S5 lists them as not built.
- The profiles keep their design in spec section 11 and data_model section 15, unchanged.

## Evidence

- `docs/prompts/00_master_build.md` (rows S4 and S5); spec sections 4.4, 7, 11 and 11.5; data_model sections 12, 13, 14 (question 8) and 15.4.
- ADR-0013 (the schedule this amends), ADR-0012 (profiles), ADR-0005 (flags).
- No `S###` applies: the choice is about the order of work.

## Author statement (verbatim, if any)

> "계획표 S4 먼저 (Recommended)" (chat, 2026-11-09, the chosen label of a choice list; the option read: SC10 many-to-many pool lineage, walk-back direction 2 and HPLC contention first, then S5 and v1.0; SC9, SC11, SC13 and SC14 after v1.0)

## Decider's note
Decided by the author in chat on 2026-11-09: "둘 다 수락, B 끔 (Recommended)" (asked together with ADR-0024; this record accepted as proposed).
