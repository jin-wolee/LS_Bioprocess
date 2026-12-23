import { useState } from "preact/hooks";
import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { MetricName } from "./Figure.tsx";
import { PairedView } from "./PairedView.tsx";
import { KeyCell, MetricTable } from "./ResultsCells.tsx";
import { ResultsDetail, ResultsFlags } from "./ResultsDetail.tsx";
import { KEY_METRICS, chosenPair, columnsOf, pickRecord } from "./results_compare.ts";
import type { Pick2 } from "./results_compare.ts";
import type { ReadyInfo } from "./state.ts";
import { T } from "./T.tsx";
import "./comparison.css";

// The comparison by metric of Results (lab_ui.md section 29): four rows at the top with the records of the run as columns, in the order of the run; the paired differences; every metric in a closed fold; the
// flags in another. A narrow screen shows two records, which two lists pick. No number is computed here and no text orders the records.

/** The two lists of a narrow screen (comparison.css hides them on a wide one). */
function PairPick({ ids, pair, onChoose }: { ids: readonly string[]; pair: Pick2; onChoose: (pick: Pick2) => void }) {
  const list = (at: 0 | 1) => (
    <div>
      <T as="label" k={at === 0 ? "results.cmp.first" : "results.cmp.second"} for={`cmp-pick-${at}`} />
      <select id={`cmp-pick-${at}`} value={pair[at]} onChange={(event) => onChoose(pickRecord(pair, at, event.currentTarget.value))}>
        {ids.map((id) => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <div class="cmp-pick" data-record-pick>
      {list(0)}
      {list(1)}
    </div>
  );
}

/** The comparison for a pick held outside it (`Comparison`), so that it draws the same thing for the same pick in either language. */
export function ComparisonView({ report, ids, ready, chosen, onChoose }: { report: ExperimentReport; ids: readonly string[]; ready: ReadyInfo; chosen: Pick2 | null; onChoose: (pick: Pick2) => void }) {
  const columns = columnsOf(report, ids);
  const pair = chosenPair(ids, chosen);
  const out = new Set(ids.filter((id) => !pair.includes(id)));
  return (
    <section class="cmp" data-compare aria-labelledby="cmp-heading">
      <T as="h2" k="results.cmp.heading" id="cmp-heading" />
      <T as="p" k="results.cmp.lead" />
      {out.size > 0 && <PairPick ids={ids} pair={pair} onChoose={onChoose} />}
      <MetricTable labelledBy="cmp-heading" columns={columns} out={out} metrics={KEY_METRICS} name={(metric) => <MetricName path={metric} />} cell={(id, row) => <KeyCell id={id} row={row} />} />
      <T as="p" k="results.cmp.join_note" />
      <T as="p" k="results.cmp.lifted_note" />
      <PairedView entries={report.paired_differences} />
      <ResultsDetail columns={columns} out={out} ready={ready} />
      <ResultsFlags columns={columns} ready={ready} />
    </section>
  );
}

/** The comparison with the reader's pick, which stays through a change of language. The page gives it the id of the result as its key, so a new run starts with no pick. */
export function Comparison({ report, ids, ready }: { report: ExperimentReport; ids: readonly string[]; ready: ReadyInfo }) {
  const [chosen, setChosen] = useState<Pick2 | null>(null);
  return <ComparisonView report={report} ids={ids} ready={ready} chosen={chosen} onChoose={setChosen} />;
}
