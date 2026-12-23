# Prompts — map and operating manual

These prompts are the build contract for AI sessions in this repo. They are public. They say how work is staged, gated and judged, who owns what and what is off limits. They do not hold design: the simulation, the data model and the domain numbers live in `docs/design/*`, `docs/research/assumptions.yaml` and `docs/research/sources.yaml`.

## Working principles

Principles: see `docs/prompts/PRINCIPLES.md` (definitions, stage table, rails, brief header). Nothing is defined twice.
Stage combination for this file: PDD + DRY + KISS. These prompts are versioned assets: change them like code, log it in `docs/progress.md`. Every brief starts with the header from PRINCIPLES.md section 7.

## Source of truth

Highest first: ADRs → `docs/design/*` → `data/schemas/*` → `docs/prompts/*`. Prompts carry process, gates, ownership and pointers; they never restate design content. If a prompt and a design file disagree, the design wins: the executor records the conflict under "Open questions" in `docs/progress.md` and the orchestrator fixes the prompt. If a design file and an `Accepted` ADR disagree, the ADR wins.

## Checks on the documents

The tests of the READMEs, the model card and the case write-up have two strengths. Accuracy blocks the gate: result figures, source and ADR ids, links, commands and paths, the synthetic-data and authorship statements, the limits of the public build, the agreement of the English and Korean files, and the pinned claims. Style is advisory, marked `@advisory` (`tests/helpers.py`): dashes, bold, capitals in headings, stock words, the order of sections and paragraphs, the shape of a page. An advisory check reports a warning and passes. `uv run --frozen pytest -q -m advisory` runs the style checks alone and prints what they find.

## Map

| File | Used when | By | Produces |
|---|---|---|---|
| `PRINCIPLES.md` | read with `00` in every session; its header opens every brief | orchestrator, every executor, reviewer | nothing (definitions, stage table, rails, brief header) |
| `00_master_build.md` | loaded first in every session | orchestrator, every executor | nothing (invariants, terms, gates, budgets, ownership) |
| `10_S1a_contracts_analyzer.md` | session S1a | executor | reproducibility contract, schemas, hand fixtures F1-F7, scaffold, TS L3 analyzer core, M/M/c check, trace export, acceptance tests for the SQL and SimPy files |
| `11_S1b_process_sampling.md` | session S1b, after the S1a gate and once its ledger inputs exist | executor | L1 process, L2 sampling and logistics, profiles, default scenario, SC2 and SC5, invariants I10-I12, golden event logs |
| `20_S2_capture_metrics.md` | session S2, after the S1b gate | executor | flags and presets, error injector, evaluator, experiments 1 and 2, device output adapters (synthetic raw files modeled on public documentation → canonical records), data dictionary, single-sample trace, FAIR export, SQL acceptance tests |
| `30_S3_lab_ui.md` | session S3, after the S2 close and once ADR-0016 to ADR-0018 are accepted; the orchestrator sends it in batches | executor | the lab design note, the lab page (Preact, engine in a Web Worker), presets and results, lineage view, challenge, break-out events with SC12 and the ninth flag, Pages workflow |
| `40_S4_pool_genealogy.md` | session S4, after ADR-0023 and ADR-0024 are decided; the orchestrator sends it in batches (spec section 12.6) | executor | pool genealogy and the eleventh flag, walk-back through pools, HPLC contention with `method_grouping`; SC10, `sc12_pool`, SC15 |
| `50_S5_release.md` | session S5, after the S4 close; the orchestrator sends it in batches | executor | model card, the SC3 case write-up, release preparation; the external review of `91_*` runs after them |
| `60_user_track.md` | whenever the DDL, the three SQL queries and the SimPy loop are written, replaced or reviewed | executor (ADR-0022), author (own version), reviewer | the DDL, three SQL queries and SimPy loop, written by AI clean-room from the specification; reviews in `docs/user_track/reviews/` |
| `90_review_rubric.md` | after every executor delivery | orchestrator | PASS or an ordered REWORK list |
| `91_external_review.md` | at a milestone, when asked | orchestrator | private raw reviews, public disposition table in `docs/reviews/` |

`30_*` (Lab UI), `40_*` (DSP genealogy, HPLC contention) and `50_*` (release) are written at the start of their sessions, not before; a prompt written early goes stale. Gaps in numbering are intentional.

## Roles and model routing

| Role | Model and effort | Does | Never does |
|---|---|---|---|
| Orchestrator | strongest available (Opus-class or above), judges itself | reads `docs/progress.md`, writes the brief, spawns executors, verifies on disk, applies `90_review_rubric.md`, orders rework, commits locally after PASS | bulk-write deliverables, accept a self-report as evidence |
| Executor | Sonnet, effort `xhigh`; Opus 5.5, effort `xhigh`, in the cases below | builds exactly the brief; TDD; reports with evidence | commit, push, edit author-owned files, add scope |
| `fact-checker` | Sonnet, `xhigh` | compares a claim with the source text, fan-out per claim | decide; the orchestrator judges |
| `sim-adversary` | Opus, `high` | tries to break model validity and the metrics | write code |
| External reviewers | codex and agy via `91_external_review.md` | independent findings on identical input | edit anything |
| Author (human) | - | owns ADR decider notes and `Accepted`, commits of those, `git push`, visibility change | - |

Set `model` and `effort` explicitly on every agent call; an unset model inherits the orchestrator's. Every brief starts with the header from `PRINCIPLES.md` section 7.

**When an executor runs on Opus 5.5.** Three cases, decided by the author on 2026-10-30; everything else stays on Sonnet:
1. A fix that restores an invariant across several modules (example: the S2f fixes, which touch raw, ingest, inject, record, evaluate and the lint zones at once).
2. Work that still fails the gate after the one rework round; the remaining work goes to an Opus executor instead of a second Sonnet round.
3. A stalled executor: no file change and no report for an hour while no process of its runs. The orchestrator stops it, asks for a handover, and an Opus executor finishes from the working tree.

The brief, the scope and the rule against commits stay the same; the progress entry names the model.

**When to call `sim-adversary`.** Twice: at the end of S1b (the complete S1 engine) and at the end of S2, after the rubric (`90`, sections A-K) leaves no blocker or major and before the verdict is PASS. Give it the engine or deliverable paths and the contract, not the orchestrator's verdict. Its findings join the same single rework round. It is not called mid-session, and not in later sessions unless their brief says so.

## Handing a prompt to an executor

1. Read the last entry of `docs/progress.md` and the `Proposed` ADRs. Confirm the previous gate passed. Record `git rev-parse HEAD` as the base commit.
2. Build the brief from this template and send it to a fresh executor (an agent call with `model: sonnet`, `effort: xhigh`, or `model: opus` in the cases above, or a new session started at the repo root):

```
You are the executor for <session>. Work in the repo root. Never run git commit or push.
Read first: .claude/CLAUDE.md, docs/progress.md (last entry), docs/prompts/PRINCIPLES.md,
docs/prompts/00_master_build.md, docs/prompts/<NN>_<name>.md, and .guardrails.local.txt (never write its tokens).
<header: Stage, Principles, HITL gates touched, Done — the four lines from docs/prompts/PRINCIPLES.md section 7>
Scope: <paths you may create or edit>. Everything else is out of scope.
Report (at most 300 words): files with line counts; commands run with output tails;
structure-only paths and behaviour paths as two lists; deviations from the brief; Parked ideas; Blocked items.
Send the report once, with SendMessage; your final reply is one line ("Report sent."), because the idle notice repeats it.
Tool budget: about <N> calls.
```

3. Parallel executors only on disjoint path sets declared in their briefs; two executors never edit `package.json`, `pyproject.toml`, `eslint.config.js` or `scripts/check_all.sh` at the same time.
4. When the report arrives, verify on disk (`90_review_rubric.md`, Procedure). One rework round at most. After PASS, commit and report to the author; no extra verification rounds.
5. Each session ends with a `docs/progress.md` entry written by the executor: date, what changed, evidence, Parked, Open questions. The orchestrator checks that it exists.
6. The Stop hook defers its gate while a batch runs: the orchestrator writes `.claude/.batch-running` (batch name and start time) when it sends a batch and removes it after its own `bash scripts/check_all.sh --manual` run. A marker left behind shows as a deferral line on every turn.

## Report format (executors)

```
Result: <one sentence: gate passed or not>
Files: <path (lines)>, ...
Evidence: <command -> last lines>, ...
Structure-only paths: <list or none>
Behaviour paths: <list>
Deviations: <none or list with reason>
Parked: <ideas not built>
Blocked: <none or list>
```

## Who commits and publishes

Executors leave changes uncommitted. The orchestrator commits locally after PASS, one `git add <paths>` per kind (structure-only first, then behaviour; Tidy First). Commits that carry an AI trailer are AI-assisted; ADR `Accepted` flips and decider notes are the author's own commits without it. Push, remote creation, visibility change and Pages are the author's, run by the author with `!`; the hooks and git hooks refuse everything else.

## Acceptance tests of the second implementation in the Pages run

`tests/user_track/` (marker `user_track`) must pass, with no case skipped, before the Pages workflow uploads anything (item 14 of the 2026-12-15 review). The default `uv run pytest -q` still leaves them out. They hold `reference/` to the fixtures and to the engine's traces; both implementations follow one specification, so a pass says nothing about how realistic the model is.

| File | Cases on 2026-12-23 | Needs | Before a deploy |
|---|---|---|---|
| `test_schema_sql.py` | 28 passed | DuckDB | blocking |
| `test_queries.py` | 14 passed | DuckDB; Node for the two checks on the engine's tables | blocking |
| `test_pool_genealogy.py` | 33 passed | DuckDB | blocking |
| `test_sim_core_parity.py` | 47 passed | SimPy, jsonschema, `uv` | blocking |

No case is left non-blocking: none failed or was skipped, the expected values are fixed files or typed in the tests, no case draws a random number and the job installs everything they need. If a case stops being reliable (its result differs between runs, or it needs something the runner cannot have), list it here with the reason and the condition for looking again before it leaves the blocking step.

## Tool verdicts

What this project uses and does not use around the build, so that nobody adds a layer by habit. A verdict changes only through a Proposed ADR.

| Tool or practice | Verdict | Condition or reason |
|---|---|---|
| `CLAUDE.md` map and the `docs/` tree | Use | the repo map and the session-start rule replace any extra memory layer |
| Invariant tests, type checks, lint | Use | determinism, truth/recorded separation and import boundaries are machine-checked, not reviewed by eye |
| Lineage graph, PROV and OpenLineage vocabulary only | Use | vocabulary for the lineage view and edge relations (`docs/design/data_model.md` §11); no lineage service or runtime dependency |
| `playwright-headless` and the repo QA scripts | Use | headless page checks, always closed (rail 5) |
| `frontend-design` and `dataviz` skills | Use | S3 UI and charts, after the exploration is locked |
| Plan mode | Use | before any brief that touches more than one module |
| `/code-review` | Use | on a finished increment, after the rubric |
| `ralph-loop` | Maybe | only with a machine-checkable stop condition (a command whose exit code ends the loop) and an iteration cap, both written in the brief |
| spec-kit or superpowers | Maybe | one of them, never both, and only if it replaces rather than adds to `docs/prompts/` and `docs/design/` |
| Context7 | Maybe | library documentation lookups when pinning versions |
| Sequential-thinking MCPs, chain-of-thought skills | Skip | the work is already staged by briefs, tests and the rubric |
| RAG and GraphRAG | Skip | the corpus is a few dozen files; grep and the docs map suffice |
| LangGraph-style agent graphs | Skip | an orchestrator with executors and file hand-offs is enough |
| `shrimp-task-manager` | Skip | `docs/progress.md` and the briefs carry the plan |
| Memory MCP | Skip | durable facts belong in tracked docs, where review applies |
| `hookify` | Skip | hooks are reviewed code in `scripts/hooks/` and `.claude/settings.json` |
