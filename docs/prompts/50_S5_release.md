# 50 — S5 executor brief: model card, case write-up, release preparation

Read `docs/prompts/00_master_build.md` first (row "S5 release"). S5 builds on S4 (branch `s5/release` from `s4/pool-genealogy`; S4 closed in `docs/progress.md`, "S4 close"). Where this brief and a design file disagree, the design wins; report the disagreement.

## Working principles (mandatory)

Each batch the orchestrator sends starts with the header of `docs/prompts/PRINCIPLES.md` section 7. Stage S5: Tidy First + DRY + SRP + TDD (tests that pin public sentences follow them). Always KISS, AHA, SRP, Small Batches. Rails: PRINCIPLES.md section 6.
You never commit; report structure-only paths and behaviour paths as two lists.
HITL gates touched: release (the version tag, merging into `main`, any push or deployment) is the author's; executors only prepare. Public pages change only as a batch states.

## Goal

A reader who meets the project for the first time can tell what the simulator is and is not (model card), see one sample lose its process context and how each data architecture records it (case write-up on SC3, "Feed in the gap"), and trust that every number traces to a ledger id. The author can explain it in ninety seconds and run it unaided before signing off v1.0.

Decisions already made by the author (2026-11-14, choice lists): the case write-up is SC3; one external third-opinion round (codex and agy, `docs/prompts/91_external_review.md`) runs in S5, after the model card and the case write-up exist; S5 is a branch on S4, merged into `main` once at release by the author.

## Allowed paths

`docs/` (not `docs/adr/`, not `docs/private/` unless a batch names it), `README.md`, `README.ko.md` (only the lines a batch names), `site/infographic/src/` only if a batch names it, `tests/` (tests that pin public text), `scripts/qa/`, `package.json` and `pyproject.toml` only for the version a batch names.
Never touch: engine and lab source, `reference/`, `tests/golden/`, `docs/research/*.yaml` (a ledger change goes to the orchestrator), `docs/adr/`.

## Rules for public text

- A number on a public page is a simulation result printed with its scenario, seeds and engine version, or an input with its ledger id; inputs resting on sources below `main-reread` carry "(provisional)" and may not be the subject of a public claim (spec section 3, invariant 3 of `.claude/CLAUDE.md`, `scripts/check_docs.py`).
- No ranking, no "C wins", no prediction of a real plant, no compliance claim (spec section 10). State what the record keeps and loses; the reader judges.
- Every AI contribution is named as the READMEs already do (ADR-0022 for `reference/`).
- English first, Korean beside it with the same content (ADR-0006).

## Report

Files with line counts, the public-text diffs in full, how each number on a public page traces to its id or result block, and the gate: `uv run pytest -q && uv run --frozen python scripts/check_docs.py --all && bash scripts/check_all.sh --manual`, plus `uv run python scripts/qa/qa_infographic.py` when the explainer changes.
