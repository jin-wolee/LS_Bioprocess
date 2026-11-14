# Model card: Sample Lineage Lab

This card says what the simulator is, what it is not, what it rests on and how a result has to be read. It states no simulation result. A number in it is an input with its ledger id (`S###` in `docs/research/sources.yaml`, `A###` in `docs/research/assumptions.yaml`), and an input that rests on a source below `main-reread` carries "(provisional)". Synthetic data only.

## What it is

Sample Lineage Lab compares data architectures on one synthetic run. Bench-scale bioreactors in a synthetic plant send in-process samples to a few shared at-line analyzers; the default scenario has 24 reactors in two bays of 12 and 2 analyzers (A001, A022). The engine draws one truth run for a scenario and a seed, and every architecture records only the observable events of that run, so the one thing that changes between records is how data is captured and stored (ADR-0004). An architecture is a set of eleven flags, and A (manual or Excel), B (LIMS-lite) and C (context-preserving) are presets of them (ADR-0005, ADR-0017, ADR-0020, ADR-0024). An evaluator reads the truth and each record and scores what the record can still reconstruct afterwards: which reactor a sample came from, which moment it describes, which instrument state measured it.

The scenario is generic and synthetic, built from public sources and labelled assumptions (ADR-0001).

## What it is not

- Not a prediction of a real plant or laboratory. Results are model-internal effects under the stated inputs, and nothing here describes a real site (ADR-0001).
- Not a compliance claim. The simulator describes record keeping and never claims conformance with Part 11, Annex 11, ASM, SiLA or OPC UA (spec section 10).
- Not a measure of real spreadsheets or laboratory systems. B is built from what simple systems already do, and the comparison shows what a record keeps, not how good a product is (spec section 6).
- Not built on real data or real vendor file formats. The raw device layer writes synthetic formats modeled on public documentation (ADR-0014).
- Not a ranking. It gives no composite score and no ranking column, and no comparison between architectures is built to come out in a set order. Where a figure is fixed by what a record stores, the known limitations name it a structural demonstration and not a finding (spec sections 8 and 10).

## Intended use and users

It is meant for reading and discussion: to show, on a synthetic case, how an analysis result loses its process context and what each architecture keeps (ADR-0001 calls the project a public portfolio project). The readers it has in mind are someone who reads the portfolio, a process-development scientist or data engineer who wants to see why a stored time or a key matters, and anyone who runs the lab and checks a claim against its inputs.

It is not meant for choosing or rating a product, sizing a laboratory, taking a compliance position, estimating how often a real error happens, or training a model on its output as if it were real data.

## What is modelled and what is not

| Part | What it holds |
|---|---|
| Truth run | One run per scenario and seed, shared by every record: the truth log and the observable events (spec section 3). |
| Process, sampling, analysis | Staggered inoculation, simple culture kinetics, feeds and online sensors; draws, labels, transport and hold effects; analyzers as a discrete-event queue with QC and maintenance windows, reruns, dilution and changeover (spec section 2). |
| Records | A, B, C and C with one flag off, an error injector, validation rules and a review step; analyst queries and a closed pH loop (SC8). A raw device layer of synthetic files and adapters is optional. |
| Evaluator | The metrics of spec section 8, read against the truth and an error answer key that only the evaluator reads. |
| Downstream chain of S4 | One harvest per batch, split over Protein A cycles and merged into pools, a pool sample measured on a shared HPLC, and the walk-back through pools (SC10, SC15; ADR-0023, ADR-0024). The chain ends at the pool. |
| Break-out cases | Contamination of a lot or an item and the walk-back to the other batches; the public build refuses them (see "Inputs and their standing"). |

Deliberately not modelled:

- More than one batch per unit within the horizon. Each unit runs one batch and stays empty after its harvest; reactor turnaround is a candidate after v1.0 (spec section 10, the author's ruling of 2026-11-13).
- Perfusion and harvest windows, the cell-line and operating-mode profiles, and the scenarios SC9, SC11, SC13 and SC14. They are designed and not built, and they follow v1.0 (ADR-0023); the public texts call them designed, not built.
- Everything downstream of the Protein A pool: further purification steps, downstream lots, and assays such as host-cell protein, DNA and endotoxin (spec sections 10 and 12.1).
- Assay behaviour beyond the truth. A confirming test reports the truth, so no case measures a sensitivity, and the HPLC profile of the pool sample carries no precision value, so no noise is drawn (spec section 10, spec section 12.2).
- A real instrument or vendor file, a PAT or soft-sensor model, CFD or mechanistic mixing, and any event other than contamination (spec section 10, ADR-0013).
- A correct barcode stuck on the wrong tube. The label error modelled is an id typed or written by hand, which `system_issued_id` prevents (spec section 5).
- A server, accounts or a database service (spec section 10). The lab runs in the browser.

## Inputs and their standing

Inputs live in two ledgers. `docs/research/sources.yaml` holds the sources (`S###`), each with a verification level: snippet (seen as an excerpt), agent-read (opened and read by an AI executor) or main-reread (read again by the orchestrator). `docs/research/assumptions.yaml` holds every simulator parameter (`A###`) with a default, a range, a unit and a grade: sourced, proxy, derived or assumed. Code reads values from the scenario and profile files, each with its id, and hard-codes no domain constant. Where public sources are silent the value is a labelled assumption of grade A, for example the shift pattern, the transport time and the queue habits (A016, A017, A018, A034).

On a public page, a value with no mark rests on main-reread sources or is an unsourced assumption. A value that rests on a weaker source carries "(provisional)" and is never the subject of a claim. `scripts/check_docs.py` checks the label in the public files, this card and the case write-up among them.

Two groups of inputs rest on sources that have not been re-read, so the public build refuses them:

- The Break-out screen and the Break-out cases (contamination and the walk-back). A local build shows the screen, marked not for publication.
- The pool chain of S4. A028 (provisional), A029 (provisional), A229 (provisional), A231 (provisional) and A235 (provisional) follow to S026 (provisional), S133 (provisional) and S134 (provisional), so the public build refuses SC10, the analyzer profile `hplc_titer_sec` and the SC15 configuration while that holds (`docs/design/lab_ui.md` section 27, `tests/test_pool_public.py`). The cycle plan, the pooling plan and the pool sample delay have no source and are scenario inputs, assumed (A232, A233, A234).

## Evidence

What exists, and where to run it. Test counts change with every batch and are left out; `docs/progress.md` gives them with the date of each batch.

- Golden event logs. Three logs of the default scenario at fixed neutral seeds are in `tests/golden/` with their checksums. A script or a test never regenerates a golden, and a change needs the author's approval, recorded in `docs/progress.md`.
- Invariants. Property-style loops over many seeds check that no analyzer is double occupied, samples are conserved, time is monotone, released results are immutable and truth is never visible to a recorder (spec section 9). The last one is tested by changing hidden-only fields and checking that the recorder output is byte-identical.
- An M/M/c check. The queue code runs in a mode with Poisson arrivals and exponential service and is compared with Erlang C values worked out by hand before the run (spec section 9). It explains the queueing of the scenarios and does not validate them.
- Hand fixtures. Expected values are worked out by arithmetic written beside each case and are never taken from the code under test (`tests/fixtures/hand/`).
- Forced-error fixtures. Each flag has one: a hand-built sample with one forced error, recorded under C, under C with the flag off, and under A and B, with the expected outcome (prevented, detected or invisible) typed by hand before any run. These are the gates; a stochastic comparison between architectures is reported and never gated (spec section 6).
- A second implementation. A SimPy core loop and an SQL schema with four queries are in `reference/`, written by Claude Code clean-room from the specification under ADR-0022, without reading the engine's source. `tests/user_track/` (`uv run pytest -m user_track -q`) compares integer event times exactly on the hand traces and the golden traces, and runs the schema and the queries against the SQL fixtures and their expected answers. It is a second implementation that does not copy the engine's code; it is not independent of the model family that wrote the specification.
- Reviews. The S4 review of 2026-11-14 used four read-only reviewers, among them the `sim-adversary` agent, which tries to break the separation of truth and record and the determinism of the engine, and a fact-checker that compares numeric claims with the ledgers. The verdict was rework, and the rework is logged in `docs/progress.md`. Earlier audits and their dispositions are in `docs/reviews/`.
- Mutation spot checks. In a scratch copy a fix is reverted or an invariant is broken, and a named test must fail; each batch reports them in `docs/progress.md` (`docs/prompts/90_review_rubric.md`). They are spot checks, not a mutation-testing score.
- The gate. `uv run pytest -q`, `uv run --frozen python scripts/check_docs.py --all` and `bash scripts/check_all.sh --manual` pass before a commit.

## Known limitations

- The scenario is synthetic. Where public sources are silent the inputs are labelled assumptions, so the scenario cannot claim to match any real site (ADR-0001).
- A and B reach zero exact reconstruction by construction, because they do not store the draw time or the link from a run to the instrument state. That follows from the definition of the metric and from what the record keeps; it is not an experimental finding (spec section 6).
- The pool comparison (SC10) is a structural demonstration of kept derivation links. A, B and C with `derivation_links` off store no harvest, cycle or pool and no edge between them, so they cannot reconstruct the origin of a pool sample by what they store; with the flag on, the origin follows from the edges. It sits beside the limitation above and is no more an experimental finding than that one (spec section 12.2, ADR-0024).
- Preset B is built from what simple laboratory systems already do, and a real system can keep context by other means and by procedure. Preset A is not a measure of real spreadsheets.
- The hold-time rule (VR-010) applies a proxy limit, taken from blood-gas handling (A046 (provisional)), to every analyte, as an assumption, and the review step rejects the results it flags (A213 (provisional)). The lab reports the share of the result that this one assumption makes, beside the metrics (spec section 8). The review step is modelled with favourable assumptions: no queue of reviews and a short wait (spec section 5).
- The spread across seeds is the variation of operations and measurement that the inputs allow. The constants of the cell line do not change with the seed, so the spread is not the uncertainty of the model. The minimum number of seeds (A103) is a threshold of the design, not a proof of statistical sufficiency.
- In the Break-out cases a hold is a state of the record and stops no culture, so the containment figures are the effect of tracking on the record, and the confirming tests are judged by coverage and not by a sensitivity (spec section 11.6).
- The detection matrix of spec section 5 is a design hypothesis that forced-error fixtures check one case at a time; a stochastic result holds only for the scenario, the seeds and the inputs named in its result block.
- The second implementation is not independent of the model family that wrote the specification (ADR-0022). The reviews of the model recorded in the repository were done by AI agents, mostly Claude models and, at the S0a milestone, a model of another family (`docs/reviews/2026-10-29_s0a_review.md`); no review by a laboratory practitioner is recorded.

## How to read a result

- No composite score and no ranking column. Every table prints the seed count and the spread across seeds, and a run with fewer seeds than the minimum (A103) is not called a comparison.
- A result states its denominator. The default is all analysis requests, including missing, rejected, skipped and delayed ones, so no metric improves by dropping a hard request (spec section 8).
- A figure that cannot be computed is not a number. It reads "not modelled", "not evaluable", "none occurred" or "not applicable", and never zero.
- The exact reconstruction of A and B is zero by construction at every seed. Read it as a statement of what those records store, not as a finding. The origin of a pool sample in SC10 is read the same way: it is reconstructed where the derivation links are kept and not where they are not.
- Stochastic comparisons are reported and never gated. No test requires an ordering of the architectures across seeds; the gates are structural fixtures with hand-typed outcomes.
- Utilisation is stated for the staffed window (A098) and per 24 h (A074), and says whether setup counts.
- Every output appears in a Simulation result block with its scenario, seeds, engine version and the ids of its inputs. The pages ship no result: the lab computes its results in the browser, from the scenario and the seeds the reader chooses.
- The truth is shown only on request, labelled as the simulation's own view, and never for a challenge that has not been revealed.

## Who built what

The author chose the question the lab asks, fixed the working rules in `docs/prompts/PRINCIPLES.md` and made each decision recorded as an ADR in `docs/adr/`. AI coding tools (Claude Code) wrote most of the code, the specifications, the tests, the fixtures and the documents, this card and the case write-up among them, working from written briefs in `docs/prompts/`. The tools write each ADR as Proposed; the author's chat answer is recorded verbatim, applied with `scripts/adr_accept.py` and committed by the author (ADR-0002). The author decides at set gates: accepting an ADR, anything published, the author's own track and release (`docs/prompts/PRINCIPLES.md`, section 1). Pushing and publishing are the author's alone.

The database schema, the four SQL queries and the SimPy core loop in `reference/` were written by AI (Claude Code) under ADR-0022, clean-room from the specification: the writer read the design documents, the schemas, the fixtures and the acceptance tests, and did not read the engine's source. The author did not write them.

Some commits were written by AI but carry no AI trailer: the fixes after the 2026-11-05 audit, committed on 2026-11-07. They are already public, so the history is not rewritten.

The documents are English first with Korean beside them, and the Korean text adds no number, claim or source that the English text lacks (ADR-0006).
