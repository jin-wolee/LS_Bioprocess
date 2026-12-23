// English texts of the card "What one stored timestamp changes" on Home (docs/design/lab_ui.md section 26; A3). Part of the dictionary of en.ts. No digit appears in a text (every number of the answer
// is a figure of a result block or a label), and no text says which record is better, orders the records or states a result: a text says what the case is, what a figure is and what a flag does.
// The words of Results are reused wherever they exist (the metric names, the detection names, the statuses, the hold-time rule's lead), so this file holds only what the card adds.
export const enOneFlag = {
  "oneflag.heading": "What one stored timestamp changes",
  "oneflag.lead": "Run a synthetic case in which a feed lands between the draw of a sample and its measurement, under record C and under record C that stores only the measurement time, and ask the same questions of both records.",
  "oneflag.q.mismatch": "How often is a result joined to the wrong process state?",
  "oneflag.q.mismatch.note": "Both shares are over all requests. The mismatch share counts the requests whose joined process state differs from the process state at the draw; a request that could not be joined is not counted as a mismatch, so read the two together. A record that stores only the measurement time joins on that time.",
  "oneflag.q.detection": "What can be checked from the record alone?",
  "oneflag.q.detection.note": "With both times stored this mis-join does not arise. Without the draw time the hold-time check cannot run. The hold-time rule checks how long a sample waited, not the join. Recall is always shown with precision and the false-alarm rate. A figure with no value shows its status and the reason.",
  "oneflag.q.cost": "How does applying the hold-time rule change availability within the deadline?",
  "oneflag.cost.note": "The hold-time rule needs both times. Record C is shown with the hold-time limit lifted and with the rule applied: a result that the rule rejects is not shown to the read, so its request is not available. Where the draw time is not stored the rule cannot be evaluated, and that record has its availability only as it is. From that figure to the lifted one is what storing the draw time changes; from the lifted one to the applied one is the rule alone.",
  "oneflag.link": "See all results for this run",
  "oneflag.edit": "Edit these settings in Setup",
} as const;
