import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { Comparison } from "./Comparison.tsx";
import { ErrorBlock } from "./ErrorBlock.tsx";
import { ErrorTypeName, Figure } from "./Figure.tsx";
import { FooterInputs, ResultBlock } from "./ResultBlock.tsx";
import { Ref } from "./Ref.tsx";
import { PoolRefused, PoolSection } from "./PoolReport.tsx";
import { SharedHplcCard } from "./SharedHplc.tsx";
import { RunStatus } from "./RunStatus.tsx";
import { Utilisation } from "./Utilisation.tsx";
import { oneFlagLink, showsCardRun } from "./one_flag.ts";
import { axisMax } from "./results_view.ts";
import type { DetectionGroup } from "./results_view.ts";
import { HOME_ID, cardRunView, displayedCheck } from "./state.ts";
import type { ReadyInfo, State } from "./state.ts";
import { T } from "./T.tsx";

// Results (lab_ui.md sections 3 and 29): the metrics of spec section 8 as the median over the seeds with the percentile range, a metric per row and a record per column (Comparison.tsx), then the inputs,
// utilisation and the pool sections. No composite score, no rank column and no text that orders the architectures; the report's own `ranks` are data the engine keeps and this screen never reads.
// The run shown is Setup's, or on `#/results?from=card` the run the card on Home holds (section 30); this screen asks for neither.

type Block = ExperimentReport["architectures"][number];

const DETECTION_FIELDS = ["recall", "precision", "false_alarm", "realised"] as const;

/** The group of one error type for one record: the card on Home (OneFlag.tsx) shows it; Results has the same rows in its table. */
export function Detection({ group, blocks, name }: { group: DetectionGroup; blocks: Block[]; name: string }) {
  return (
    <div class="detect-type" data-error-type={group.type}>
      <h4>
        <ErrorTypeName type={group.type} />
      </h4>
      <div class="figures">
        {DETECTION_FIELDS.map((field) => {
          const row = group[field];
          return row ? <Figure key={field} name={<T k={`detect.${field}`} />} row={row} max={axisMax(blocks, row.metric)} label={`${name}, ${group.type}, ${field}`} /> : null;
        })}
      </div>
    </div>
  );
}

/** What lo and hi of every range are, in the language of the page (P8a: the engine's own text is English data and is not printed). */
export function Interval() {
  return (
    <p class="interval">
      <T k="results.interval.label" />: <T k="results.interval.text" />
    </p>
  );
}

export function Report({ state, ready }: { state: State; ready: ReadyInfo }) {
  const result = state.results;
  if (!result?.report) return null;
  const { report, footer } = result;
  const minimum = ready.evaluation.find((e) => e.name === "min_seeds");
  return (
    <ResultBlock footer={footer} check={displayedCheck(footer.check, state.check.state)} report>
      {!report.meets_min_seeds && (
        <T
          as="p"
          k="results.meets.warn"
          class="notice"
          data-note="min-seeds"
          parts={{ min: <Ref ids={[minimum?.ref ?? "A103"]}>{minimum ? `${minimum.value} ${minimum.unit}` : report.min_seeds}</Ref> }}
        />
      )}
      <Interval />
      <Comparison key={result.id} report={report} ids={footer.architectures} ready={ready} />
      <FooterInputs footer={footer} plant={state.plant} />
      <Utilisation report={report} view={result.utilisation} ready={ready} />
      {result.pool_genealogy && <PoolSection pool={result.pool_genealogy} />}
    </ResultBlock>
  );
}

export function Results({ state, ready, query, onCancel, onCancelCard, onSharedHplc }: { state: State; ready: ReadyInfo; query: string; onCancel: () => void; onCancelCard: () => void; onSharedHplc: () => void }) {
  const card = showsCardRun(query);
  const run = card ? cardRunView(state) : state;
  const problem = run.problem && run.problem.id !== HOME_ID && run.problem.code !== "worker" ? run.problem : null;
  // S4 batch 6b (lab_ui.md section 27, item 8): the SC15 card comes under the report of a run of the scenario its cases run on, in a build that offers it; it asks with the seeds of Setup's run
  const shared = !card && ready.pool !== null && state.results?.report !== undefined && state.results.footer.scenario === ready.pool.scenario;
  const restore = card ? oneFlagLink(ready) : null;
  return (
    <>
      <section aria-labelledby="results-heading">
        <T as="h1" k="results.heading" id="results-heading" />
        <T as="p" k="results.lead" />
        {card && run.results && <T as="p" k="results.card.note" class="notice" data-note="card-run" />}
        <PoolRefused ready={ready} />
      </section>
      {run.running !== null && <RunStatus progress={run.progress} onCancel={card ? onCancelCard : onCancel} />}
      {problem && <ErrorBlock problem={problem} />}
      {run.results ? (
        <>
          <Report state={run} ready={ready} />
          {shared && <SharedHplcCard ready={ready} sharedHplc={state.sharedHplc} check={displayedCheck(run.results.footer.check, state.check.state)} interval={<Interval />} onRun={onSharedHplc} />}
        </>
      ) : (
        run.running === null &&
        !problem &&
        (card ? (
          // the card's result is in memory only: a reload, or the address opened by itself, finds none (section 30, item 5)
          <div class="empty">
            <T as="p" k="results.card.gone" data-note="card-gone" />
            {restore && (
              <p>
                <a id="card-restore" href={restore}>
                  <T k="results.card.restore" />
                </a>
              </p>
            )}
          </div>
        ) : (
          <p class="empty">
            <T k="results.empty" /> <a href="#/setup" id="to-setup"><T k="results.empty.link" /></a>
          </p>
        ))
      )}
    </>
  );
}
