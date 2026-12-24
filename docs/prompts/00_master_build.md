# 00 — Master build prompt

Load this first in every session. It holds what must always hold, how work is gated and who owns what. It holds no design: the simulation, the data model and every domain number live in the files named in section 0.

## Working principles (mandatory)

Principles: see `docs/prompts/PRINCIPLES.md` (definitions, stage table, rails, brief header). The stage combination is set per session by its stage table. Always KISS, AHA, SRP, Small Batches. The rails cited below are PRINCIPLES.md section 6.

## 0. Source of truth

Highest first: `docs/adr/` (decisions) → `docs/design/*` (`simulation_spec.md`, `data_model.md`, `data_dictionary.yaml` once S2 creates it) → `data/schemas/*` (S1a) → `docs/prompts/*`. A prompt carries process, gates, ownership and pointers; it never restates design content. If a prompt disagrees with a design file, the design wins: do not follow the prompt, record the conflict under "Open questions" in `docs/progress.md` and tell the orchestrator, who fixes the prompt. If a design file disagrees with an `Accepted` ADR, the ADR wins.

Domain numbers live in `docs/research/assumptions.yaml` (`A###`) and `docs/research/sources.yaml` (`S###`); every value the design uses cites an `A###` id in the spec, so values come from `docs/research/assumptions.yaml` via the ids cited in the spec. A prompt holds only test-only numbers (fixture times, analytic targets) and says so where it does.

## 1. Mission and non-goals

Build a public, browser-runnable simulator: one synthetic truth run, recorded under several data architectures, showing what each one can reconstruct afterwards. Purpose, layers, profiles, flags, experiments, scenarios and metrics: `docs/design/simulation_spec.md` §1 to §9. Non-goals: spec §10 (no prediction of a real lab, no compliance claims, no real data, no single summary score), and never "making C win by construction": orderings must emerge from mechanisms.

The portfolio centre is not the screen. It is: the single-sample failure trace, the canonical DDL, three core SQL queries, the analyzer-CSV-to-canonical mapping and the source ledger.

## 2. Invariants (every session, every file)

1. **Truth vs recorded.** The engine emits a `truth_log` and an `observable_events` stream (spec §3). Recorders (L4) consume only `observable_events`. Hidden fields are annotated `"x-visibility": "hidden"` in `data/schemas/`. Test: perturb hidden-only fields; recorder output is byte-identical. Only the metrics evaluator reads the error answer key; L5 never reads truth, except the oracle arm of experiment 2.
2. **Determinism.** Same `(scenario, seed, engine_version)` gives a byte-identical event log. Integer seconds for all event times. Randomness only from a keyed integer PRNG with one canonical key tuple `(run_seed, physical_sample_id, analyte, attempt, purpose)`, mapped to a stream seed by splitmix64 over BigInt, synchronously (details in `10_S1a_contracts_analyzer.md`, Step 1). A rerun or an added sample must not change any other sample's draws. `Math.random`, `Date.now()` and `new Date()` are banned in `engine/src/**` (lint plus the grep in `scripts/check_all.sh`). Seeds are neutral values, never date-shaped.
3. **Source ids.** Every number shown publicly, and every parameter default in a profile or scenario, carries an `S###` or `A###` id that exists in the ledgers. Code reads values from profile/scenario JSON; no domain constant is hard-coded. Grade `A` values are labelled assumptions. A public value resting on a source below `main-reread` carries the provisional chip, an unmarked value uses `main-reread` sources or is an unsourced assumption (invariant 3 of `.claude/CLAUDE.md`), and an `A###` is followed to its `S###` sources. `check_docs.py` enforces ids.
4. **ADRs are Proposed only.** Use the `adr-new` skill. Never write a decider's note, never set `Accepted`.
5. **Author-owned files are review-only:** everything in `.claude/user_owned.txt`; the list is empty since ADR-0022, which has AI write the DDL, the three queries and the SimPy loop (`reference/`) clean-room from the specification, never from `engine/src/` or `src/`, with every text saying so. For a file that returns to the list, AI writes specs, fixtures, acceptance tests and reviews, never the implementation. Do not route around the edit guard with `bash`, `cp`, `sed` or heredocs.
6. **One contract.** `data/schemas/*.schema.json` is the single source for events, traces, scenarios and profiles. TS types are generated, Python validates with `jsonschema`. Every export and shareable URL carries `schema_version`, `engine_version`, `seed`.
7. **Generic engine.** No branch on a profile id, scenario id or architecture id inside the engine core. Exactly eleven feature flags (spec §5; the ninth, tenth and eleventh are ADR-0017, ADR-0020 and ADR-0024); a twelfth needs a Proposed ADR.
8. **No false precision.** Stochastic comparisons are reported across at least 20 seeds with intervals and are never gates; a gate is structural (a forced-error fixture with a hand-typed expected outcome). Never require a stochastic ordering ("C must win", "recall higher on every seed"). Warn on extrapolation outside a source's range; make no numeric claim for a stage that has no result yet.
9. **Golden files are never regenerated by a script or by a test.** Changing one needs the author's approval recorded in `docs/progress.md`.
10. **Synthetic only, headless only, no publishing** (rails 1, 4, 5).
11. **Names.** Canonical names come from `docs/design/data_model.md` (`unit`/`unit_id`, `batch_id`, `sample_id`, `aliquot_id`, `lineage_edge`, `method_id`, `unit_ucum`, `state`); event and state names from spec §2 and data_model §6. A new name needs a design change first.
12. **Raw device layer.** Rules R1 to R3 of `docs/adr/0014-equipment-output-adapters-from-public-docs.md`, checked at `20_S2_capture_metrics.md` Step 8; design in spec §2.4 and data_model §16.

## 3. Terms every brief uses (mirror of the design; the design wins)

- Time fields, `hold_time`, `turnaround` and the as-of rule are defined in `docs/design/data_model.md` §5 and nowhere else. Columns: `run.started_at` (written `run_started_at` in formulas), `run.ended_at` (the instant of `measured_at`), `historian_value.ts` (validity time) and `historian_value.ingested_at` (transaction time). Recorded clocks may be skewed in L4.
- The flags `two_clocks` and `write_time_keys` are independent (spec §5); every test states the expected outcome per flag.
- Utilisation is always stated per staffed window (scenario setting, default 10 h) and per 24 h, and says whether setup time counts.

## 4. Session gates (AI path and author path gated separately)

| Session | AI builds | Author builds | Blocking gate (AI path) | Non-blocking gate (author path) |
|---|---|---|---|---|
| S1a contracts + L3 core | reproducibility contract, schemas, hand fixtures, scaffold, TS L3 analyzer core, M/M/c mode, trace export, acceptance tests for the SimPy loop and the DDL | SimPy core loop, canonical DDL (written afterwards by AI, clean-room, ADR-0022) | L3 core judged by hand fixtures, invariants I1-I9 and the M/M/c check; lint, typecheck, tests green; live hook check | SimPy parity, DDL acceptance (`pytest -m user_track`) |
| S1b process + sampling | L1 process, L2 sampling and logistics, profiles, default scenario, SC2 and SC5, golden event logs | - | invariants I1-I12, scenario relations, budget; goldens created once; `sim-adversary` pass | - |
| S2 capture + metrics | flags and presets, error injector, evaluator, experiments 1 and 2, raw device layer (emitters and adapters, ADR-0014), data dictionary, single-sample trace, datapackage, SQL acceptance tests | three SQL queries (written afterwards by AI, clean-room, ADR-0022) | forced-error detection fixtures exact; evaluator and answer-key isolation tests; experiment invariants; raw-layer Gates 5 to 7 and the Step 8 checklist (`20_*`); `sim-adversary` pass | SQL results equal fixture answers |
| S3 lab UI | UI, presets, lineage view, challenge, E2E, Pages workflow, break-out events and SC12 (ADR-0013, spec §11; `30_*` written at session start) | approve the public flip (author changes visibility) | Playwright headless green; full-history banned-token scan 0; size budgets met | - |
| S4 DSP | pool genealogy and the eleventh flag, walk-back through pools, HPLC contention with the `method_grouping` policy; SC10, the SC12 pool variant and SC15 (ADR-0023, ADR-0024, spec §12; `40_*`) | - | many-to-many lineage query test (FX10a) | - |
| after v1.0 | cell-line and operating-mode profiles, SC9, SC11, SC13 and SC14 (ADR-0013 as amended by ADR-0023, spec §11) | - | set when the session starts | - |
| S5 release | model card, demo GIF, case write-up, external-review dispositions (`50_*`) | review a private 90-second explanation script; run and explain it unaided | author sign-off; only then a draft authorship statement | - |

Scenario-to-session assignment: spec §7 (SC12 to SC14: §11.5; S4 and the moves after v1.0: §12 and ADR-0023). Prompts `30_*`, `40_*`, `50_*` are written at the start of their session, not before.

**Budgets (measured, not estimated).** Default scenario, one seed: the engine run (scenario start to the complete in-memory truth log and observable events, excluding sensor-tick serialisation and log hashing) at most 1 s in a Web Worker (S1b checks a Node median of 5 runs as a proxy; S3 checks the Worker). Infographic at most 150 KB gzip; lab first load at most 370 KB gzip (`gzip -c <file> | wc -c`; 300 KB until the font files came into it, `docs/design/lab_ui.md` section 31.8). The plant (ADR-0021, accepted; `docs/design/plant_ui.md` sections 8 and 12): what it adds on entry at most 280 KB gzip (200 KB when the ADR was written) and outside the first load, the loader chunk at most 4 KB; frame interval median at most 50 ms and 95th percentile at most 80 ms in software WebGL in headless Chromium at 1280 by 720; the action round trip median at most 600 ms and at most 1 s for the default scenario. A breach is a major finding.

## 5. Verification ladder

Five rungs (spec §9): invariants, M/M/c-only check, hand-calculated fixtures, SimPy trace-driven parity, scenario sanity. Test details and tolerances live in `10_S1a_contracts_analyzer.md` (contract, fixtures, M/M/c) and `11_S1b_process_sampling.md` (scenarios, invariants I10-I12). Scenario sanity states relations (sign, ordering, structural zero), never magnitudes.

## 6. Ownership and commits

Layout (matches `CLAUDE.md`): engine in `engine/` with tests beside it (`engine/tests/`); UI in `src/` (S3); shared fixtures in `tests/fixtures/`, goldens in `tests/golden/`; acceptance tests for the SQL and SimPy files in `tests/user_track/`; root `package.json` drives `npm run check`.

AI-owned: `engine/`, `src/`, `tests/`, `data/schemas/`, `data/scenarios/`, `scripts/`, `docs/design/`, `docs/progress.md`, `docs/prompts/`, and since ADR-0022 `reference/` (clean-room from the specification). Ledgers (`docs/research/*.yaml`) are written by the research role; engine code only reads them. Author-owned: ADR decider notes, `Accepted` status, commits of Accepted ADRs, `git push`, visibility change.

**The orchestrator commits; executors never do.** Tidy First: the orchestrator lands structure-only changes and behaviour changes as separate commits, each made with `git add <paths>`, so an executor's report lists the two path sets apart.

## 7. Definition of done (every session)

- [ ] Every new behaviour has a test seen red, then green; pasted evidence in the report.
- [ ] `uv run pytest -q` and `uv run --frozen python scripts/check_docs.py --all` both pass. From S1a on, `npm run check` passes too.
- [ ] `bash scripts/check_all.sh --manual` passes (it runs the same gate as the Stop hook without needing a dirty marker).
- [ ] Python dependencies only through `uv`; Node packages with exact versions; every browser closed.
- [ ] Only files in the brief's allowed paths changed: `git status --short -uall` (shows untracked files; plain `git diff` does not).
- [ ] `docs/progress.md` has a new entry: date, what changed, evidence, Parked, Open questions.
- [ ] Report is at most 300 words: files with line counts, commands with output tails, deviations, blocked items.
