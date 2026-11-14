# Case: a feed in the gap (SC3)

One sample is drawn just before a feed and measured after it. This page follows it: what the process was doing at the draw, what each of the records A, B and C kept of it, and what each can still tell afterwards. It ranks nothing, and the reader judges. Synthetic data only, and nothing here describes a real plant (ADR-0001).

## The question

Which timestamp should a join use? A result describes the culture as it was when the sample was drawn, but a record that keeps only the time of the measurement can join the result only to the culture as it was at the measurement (spec section 7, SC3).

The design illustrates this with example times: a sample is drawn at 08:40, a bolus feed happens at 09:00 and the analyzer measures the sample at 09:25 (A102, example times). The scenario `sc03_feed_in_gap` (`data/scenarios/sc03_feed_in_gap.json`) scripts that feed at 09:00 on days 3 and 4 for the first twelve reactors (A102, A001; day 0 is a Monday, A188), inside the feed window (A194). The routine decision of the day is a feed as well, at 10:00 (A050, A194). The scripted feed and the routine decision are two different events in one window, and a scenario says which of them it uses; SC3 keeps both.

## The sample

The Lineage screen of the lab and its guided tour pick the sample by a rule that was fixed before any recorded output was read and that reads the truth log only: the lowest sample id whose interval from the draw to the start of its first run holds a feed of its own reactor and batch (`docs/design/single_sample_trace.md`). Any feed counts. In `sc03_feed_in_gap`, at the seed of the result block below, the rule picks sample `U03-D10-2`, and the feed in its gap is the routine decision at 10:00, not the scripted feed at 09:00, which falls on other days. The sample is a real row of the run, not the illustration above.

## Simulation result

Scenario `sc03_feed_in_gap`, seed 1, horizon 21 d (A189), engine version `0.2.0`. Records: A (manual or Excel), B (LIMS-lite) and C (context-preserving), each with the flags of its preset. The figures are read from the single-sample fixture `tests/fixtures/trace/single_sample_trace.json`. The command `node --no-maglev-escape-analysis engine/tests/support/trace_table_cli.ts` prints them as the table of `docs/design/single_sample_trace.md`. The fixture was made once by `node --no-maglev-escape-analysis engine/tests/support/trace_cli.ts`, and `npx vitest run engine/tests/trace/single_sample_trace.test.ts` runs the three recorders again on the same truth and compares their rows with it. Inputs: the scenario file and the ledger ids it carries; this page leans on A102, A194, A050, A001 and A189. A stamp is the day of the scenario (day 0 is a Monday, A188) and the clock.

Sample `U03-D10-2`, reactor U03, batch B-U03. The feed epoch is the number of feeds a batch has had up to an instant (`docs/design/data_model.md` section 7).

| Instant | What happened (truth) | Feed epoch of the batch |
|---|---|---|
| day 10 09:57:21 | the sample is drawn (`sampled_at`) | 3 |
| day 10 10:00:00 | the bolus feed of the routine decision | 4 |
| day 10 10:14:47 | the run starts | 4 |
| day 10 10:19:17 | the result is measured (`measured_at`) | 4 |

Truth context at the draw: feed epoch 3, batch phase `after_shift`.

| | A manual | B LIMS-lite | C context-preserving |
|---|---|---|---|
| draw time stored (`sampled_at`) | not stored | not stored | day 10 09:57:21 |
| planned time stored (`planned_at`) | not stored | day 10 09:53:36 | day 10 09:53:36 |
| batch key on the sample row | not stored | not stored | B-U03 |
| time the context join used | day 10 10:19:17 (`measured_at`) | day 10 10:19:17 (`measured_at`) | day 10 09:57:21 (`sampled_at`) |
| feed epoch the record gives | 4 | 4 | 3 |
| errors the injector realised on this sample | feed in the gap, unattributable record | feed in the gap, planned time differs from the draw | none |

| Question of the Lineage screen | A | B | C |
|---|---|---|---|
| unit | correct | correct | correct |
| draw time | unanswerable | unanswerable | correct |
| process context | wrong | wrong | correct |

## What was true at the draw

A sample describes the culture at the moment it is drawn. This one was drawn from reactor `U03` shortly before the 10:00 decision put a bolus feed into it, so it describes the culture before the feed; the analyzer measured it after the feed. The feed epoch counts the feeds a batch has had up to an instant, and the table above gives it at the draw and after the feed. A correct join pairs the result with the state at the draw. A join on the measurement time pairs it with the state after a feed that the sample never saw.

## What each record kept

A turns no flag on. Its sample row keeps the unit and no batch key and no draw time, and the one time it stores is the measured time. Asked afterwards which moment the sample describes, A has nothing to answer with. Its join of the result to the process state uses the measured time, so it attaches the state after the feed.

B has system-issued ids, idempotent ingest, an audit trail and equipment links. It keeps the planned time of the sampling plan that issues the label. That is the time of the plan and not of the draw, so the question about the draw stays unanswerable, and its join uses the measured time as A's does. B is built from what simple laboratory systems already do (ADR-0005).

C turns on all eleven flags. `two_clocks` stores the draw time and the measured time separately, `write_time_keys` fixes the unit and batch keys when the row is written, and with the draw time stored the join uses it and gets the state before the feed. C is not free of every error: what its flags cannot remove is still reported.

Two ablations show which flag does which job. The Lineage screen offers C with one flag off.

- C without `two_clocks` stores one time, the measured time. It cannot reconstruct the draw, its context join can only use the measured time that A and B use, and the feed in the gap is no longer prevented (ADR-0005).
- C without `write_time_keys` still stores the draw time, so its join still uses it. What changes is the keys: the batch is attached later by a time join against the historian and the batch record, using the stored time, and not fixed when the row is written (spec section 5). The flag guards against another error, a unit or batch re-keyed or mis-joined after the write; the draw time and the feed are not its job.

## What the join does with it

Joining a result to the process state is a join on time: the state of the batch at an instant. A and B have only the time of the measurement, so they join at the measurement, after the feed. The time the join used lies after the draw, and that gap is the alignment error of the sample. The context it attaches differs from the truth, which is the context mismatch. Whatever is built on that pairing, such as a feature for a model or a comparison between batches, takes a value of the culture before the feed together with the state after it. C joins at the stored draw time, so its alignment error on this sample has no gap and its context equals the truth.

How large the effect is depends on what a feed changes and on how often a sample falls into such a gap, and one sample shows neither. The design states the same pairing and its consequence (spec section 6.1).

## What the case leaves out

- Only one sample and one seed. There is no rate here: how often a sample falls into a gap and how large the alignment error is across samples are results of the open-loop experiment (spec section 6.1) over many seeds, reported with their spread and never gated (spec section 8).
- No ordering of the records. The case shows what each record keeps and loses for one sample, and the reader judges.
- The feed epoch counts feeds. It does not say what a feed did to the culture.
- Not a statement about a real laboratory. The times and the scenario are synthetic (ADR-0001).

## See it in the lab

The Lineage screen of the lab opens on this sample: its form defaults to the scenario `sc03_feed_in_gap`, the seed of the result block and the pick rule, and the guided tour follows the same sample. The form chooses the records to show, the presets and one ablation of C. How to start the lab is under "Quick start" in the [README](../../README.md#quick-start). The picture is the lower part of the Lineage screen, with A on the left and C on the right.

![The Lineage screen for sample U03-D10-2: A stores no draw time and answers the process context wrongly, C stores it and answers correctly](../media/lineage_en.png)

## How this page was made

Claude Code wrote this page from `docs/design/single_sample_trace.md`, the scenario file, the single-sample fixture and the specification, under the S5 brief (`docs/prompts/50_S5_release.md`). Every figure is in the result block above, and none is computed by hand on this page. The author decides at the release gate (`docs/prompts/PRINCIPLES.md`, section 1). The Korean page `docs/case/sc03_feed_in_gap.ko.md` stands beside this one with the same content (ADR-0006).
