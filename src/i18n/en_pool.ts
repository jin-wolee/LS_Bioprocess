// English texts of the pool-genealogy (SC10) and shared-HPLC (SC15) tables of Results (docs/design/lab_ui.md sections 3, 10 and 27, item 8). Part of the dictionary of en.ts, and, like en_breakout.ts, left out of a
// build that refuses the tables (src/pool_offer.ts): the refusal notice itself is in en_results.ts. A text never says which architecture or case is better, never states a result as a fact, and holds no digit and no
// ledger id: a count, a time or an input reaches a text through a {placeholder} filled with a marked element (a label, or an input with its id: invariant 3).
export const enPool = {
  "pool.local.notice": "Not for publication. This local build shows the pool-genealogy and shared-HPLC tables although their inputs rest on sources that have not all been re-read. The public build refuses them.",

  "pool.heading": "Pool genealogy: which batches is a pool sample from?",
  "pool.lead": "The run merges Protein A cycles of different batches into pools. For each record: the share of pool samples for which the lineage query returns exactly the batches of the truth log and the record holds a result for every analyte measured, and how the samples that are not exact fall into four exclusive cases. Each share is a count over its denominator and the range is the spread across seeds. Nothing combines them into a score and nothing here orders the records.",
  "pool.inputs.heading": "Inputs of the pool block",
  "pool.inputs.lead": "What the pool figures rest on: the pool truth map, the size of the plan and the delay of the draw. The plan has no source; it is a test design choice of the scenario file, not a finding.",
  "pool.metric.exact": "Reconstructed exactly, share of pool samples",
  "pool.metric.shares.no_origin": "Not exact: no origin returned, share of pool samples",
  "pool.metric.shares.extra_origin": "Not exact: an extra batch returned, share of pool samples",
  "pool.metric.shares.partial": "Not exact: a batch missing, share of pool samples",
  "pool.metric.shares.result_missing": "Not exact: a result missing, share of pool samples",
  "pool.metric.after_horizon": "Pool results measured after the horizon end, a count",

  "hplc.heading": "Shared HPLC: what one instrument costs when titer and SEC purity share it",
  "hplc.lead": "The same plant run under each queue policy and each changeover time between the two methods that the cases name. They are truth quantities of the run, the same under every record, so no record is made. The cases are listed, not ordered, and every figure is the median over the seeds with its spread.",
  "hplc.seeds.note": "The button asks for the seeds of the result above. Each seed runs the plant once for every case.",
  "hplc.run": "Run the shared-HPLC cases",
  "hplc.running": "Running the cases.",
  "hplc.empty": "No shared-HPLC result yet.",
  "hplc.inputs.heading": "Inputs shared by every case",
  "hplc.inputs.lead": "Parameters of the shared profile that the cases do not change, each with its ledger id. The queue policy and the changeover time are printed with each case.",
  "hplc.case.heading": "Case",
  "hplc.input.policy": "Queue policy",
  "hplc.group.hold": "Hold time of the first HPLC visit, by method",
  "hplc.group.work": "Changeovers and setup",
  "hplc.group.util": "Utilisation of the HPLC",
  "hplc.metric.hold_time.started": "Visits started, share of the visits asked for",
  "hplc.metric.hold_time.median_s": "Median hold time, in seconds",
  "hplc.metric.hold_time.p90_s": "Ninetieth percentile of the hold time, in seconds",
  "hplc.metric.changeovers": "Changeovers per staffed day",
  "hplc.metric.setup_share": "Setup share of the busy time",
} as const;
