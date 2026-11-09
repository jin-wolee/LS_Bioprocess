# 40 — S4 executor brief: pool genealogy, the eleventh flag, HPLC contention

Read `docs/prompts/00_master_build.md` first. The design is `docs/design/simulation_spec.md` section 12 and `docs/design/data_model.md` section 17, under ADR-0023 (S4 scope) and ADR-0024 (`derivation_links`), both accepted by the author in chat on 2026-11-09 (`docs/adr/review_2026-11-09.json`). Where this brief and the design disagree, the design wins; report the disagreement.

## Working principles (mandatory)

Each batch the orchestrator sends starts with the header of `docs/prompts/PRINCIPLES.md` section 7. Stage S4: Tidy First + DRY + SRP + TDD; batch 1 (schemas) adds SDD. Always KISS, AHA, SRP, Small Batches. Rails: PRINCIPLES.md section 6.
Red first from the hand fixtures of spec section 12.4 (expected values typed by hand, never taken from the code under test); report red with its reason, then green, then a mutation that reverts the fix and fails a test. Scenarios become Given-When-Then tests named after the scenario id. Goldens and existing parity fixtures are never regenerated.
You never commit; report structure-only paths and behaviour paths as two lists.
HITL gates touched: none by default; a new ADR is `Proposed` only; nothing is published.

## Goal

A pool that merges Protein A cycles of different batches, recorded under the eleventh flag, so that the record answers "which batches is this pool result from?" (SC10) and the walk-back of a contamination reaches the pools that took material from an affected sibling (`sc12_pool`); and one HPLC shared by titer and SEC purity, with its changeover cost under FIFO and `method_grouping` (SC15).

Decisions already made by the author (do not reopen them): S4 scope and the moves after v1.0 (ADR-0023); `derivation_links` with presets A off, B off, C on (ADR-0024); the policy `method_grouping` is built in S4 (D3); the SEC value is the HMW share A231 (provisional), analyte `sec_hmw` (D4).

## Allowed paths

`engine/src/`, `engine/tests/`, `src/`, `data/scenarios/`, `data/schemas/`, `tests/` (not `tests/golden/`), `reference/simpy/` and `reference/sql/` only in the batches that name them (ADR-0022: written clean-room from the specification, never from `engine/src/` or `src/`), `scripts/qa/`, `docs/design/` only for the "as built" clarifications a batch names.
Never touch: `docs/research/*.yaml` (a new number goes to the orchestrator as a ledger request), `docs/adr/`, `docs/private/`, `site/infographic/`, `tests/golden/`.
One exception, batch 3 only (the author's approval D6 of spec section 12.6, 2026-11-10): `README.md`, `README.ko.md` and `site/infographic/**` change their flag count and flag list only, and `tests/fixtures/trace/single_sample_trace.json`, its `CHECKSUMS.txt` and `docs/design/single_sample_trace.md` are regenerated for the flag list and checksum only. Any other change to them stops the batch.

## Step 0 (every batch)

- [ ] Read `.guardrails.local.txt` once (never write its tokens), `.claude/CLAUDE.md`, ADR-0005, ADR-0013, ADR-0017, ADR-0020, ADR-0022 to ADR-0024, spec sections 4.4, 5, 11.6, 11.8.6 and 12, data_model sections 12, 15 and 17, and the last two entries of `docs/progress.md`.
- [ ] Batch 1 only: before any test, list every contradiction, gap or unbuildable rule you find in spec section 12 and data_model section 17 (rule id, the text, why), and stop for the orchestrator's answer if one blocks the batch.

## Batches

The table of spec section 12.6 is the plan: 0 structure only; 1 schemas and red tests; 2 truth run and the shared HPLC with `method_grouping` (engine and SimPy core); 3 recorder and the eleventh flag through every place of spec section 11.8.6; 4 queries, the SC10 metric and the SQL descendants query with its user-track test; 5 investigation and `sc12_pool`; 6 lab; 7 review. The orchestrator sends one batch at a time with its own done-criteria.

## Report

Files with line counts (target 300 lines or fewer per source file), the red and green evidence (last lines of each command), the mutation and the test it failed, the two path lists, and the open questions. Done for every batch: `uv run pytest -q && uv run --frozen python scripts/check_docs.py --all && bash scripts/check_all.sh --manual`.
