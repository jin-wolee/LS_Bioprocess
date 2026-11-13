import type { ComponentChildren } from "preact";
import type { CheckState, ResultFooter } from "../protocol.ts";
import { POOL_PUBLIC } from "../pool_offer.ts";
import { ErrorBlock } from "./ErrorBlock.tsx";
import { Figure, MetricName } from "./Figure.tsx";
import { PoolInputs } from "./LineageView.tsx";
import { Ref } from "./Ref.tsx";
import { ResultBlock } from "./ResultBlock.tsx";
import { axisFor, hplcGroups, reportRow } from "./pool_view.ts";
import type { HplcCase } from "./pool_view.ts";
import type { ReportRow } from "./results_view.ts";
import type { SharedHplcState } from "./shared_hplc_state.ts";
import type { ReadyInfo } from "./state.ts";
import { Label, T } from "./T.tsx";
import { WindowName } from "./Utilisation.tsx";

// The SC15 card of Results (docs/design/lab_ui.md section 27, item 8): the shared HPLC under each queue policy and each changeover time, asked for on the reader's button with the seeds of the run on screen (six truth runs per
// seed: the card never runs on load). Truth quantities, the same under every record, so the cases are listed in the order of the report and never ordered, and nothing combines them into a score.

type Answer = NonNullable<SharedHplcState["answer"]>;
type Block = { case: HplcCase; rows: ReportRow[] };

const HOLD = /^hold_time\.([^.]+)\.(started|median_s|p90_s)$/;
const WINDOW = /^utilisation\.per_(staffed_window|24h)\.(with|without)_setup$/;

/** The name of a figure of SC15: the hold time by method and part, the two ratios, or the window and the setup of a utilisation. */
function FigureName({ metric, ready }: { metric: string; ready: ReadyInfo }) {
  const hold = HOLD.exec(metric);
  if (hold) {
    return (
      <>
        <MetricName prefix="hplc.metric.hold_time" path={hold[2] as string} />, <Label>{hold[1]}</Label>
      </>
    );
  }
  const window = WINDOW.exec(metric);
  if (window) return <WindowName window={window[1] === "24h" ? "24h" : "staffed"} setup={window[2] === "without" ? "without" : "with"} staffed={ready.evaluation.find((e) => e.name === "staffed_window_h")} />;
  return <MetricName prefix="hplc.metric" path={metric} />;
}

/** One case: its inputs (the queue policy, the changeover time with its id) and its figures in three groups. */
export function CaseBlock({ block, blocks, ready }: { block: Block; blocks: Block[]; ready: ReadyInfo }) {
  const { case: c } = block;
  const groups = hplcGroups(block.rows);
  const figures = (rows: ReportRow[]) => (
    <div class="figures">
      {rows.map((row) => (
        <Figure key={row.metric} name={<FigureName metric={row.metric} ready={ready} />} row={row} max={axisFor(blocks, row.metric)} label={`${c.case_id}, ${row.metric}`} />
      ))}
    </div>
  );
  return (
    <section class="hplc-case" data-shared-hplc-case={c.case_id} aria-labelledby={`hplc-case-${c.case_id}`}>
      <h3 id={`hplc-case-${c.case_id}`}>
        <T k="hplc.case.heading" /> <Label>{c.case_id}</Label>
      </h3>
      <ul class="inputs">
        {c.inputs.map((input) => (
          <li key={input.name}>
            {input.ref === null ? (
              <>
                <T k="hplc.input.policy" /> <Label>{String(input.value)}</Label>
              </>
            ) : (
              <>
                <code class="input-name">
                  <Label>{input.name}</Label>
                </code>
                <Ref ids={[input.ref]}>
                  {input.value} {input.unit}
                </Ref>
              </>
            )}
          </li>
        ))}
      </ul>
      <T as="h4" k="hplc.group.hold" />
      {figures(groups.hold)}
      <T as="h4" k="hplc.group.work" />
      {figures(groups.work)}
      <T as="h4" k="hplc.group.util" />
      {figures(groups.util)}
    </section>
  );
}

/** The answer: its own result block (the scenario, the seeds, the engine, no architecture), the shared inputs and one block per case. */
export function SharedHplcAnswer({ answer, ready, check, interval }: { answer: Answer; ready: ReadyInfo; check: CheckState; interval: ComponentChildren }) {
  const { report } = answer;
  const footer: ResultFooter = { kind: "simulation_result", scenario: report.cases[0]?.scenario_id ?? "", seeds: report.seeds, engine_version: report.engine_version, architectures: [], inputs: [], check };
  const minimum = ready.evaluation.find((e) => e.name === "min_seeds");
  const blocks: Block[] = report.cases.map((c) => ({ case: c, rows: c.rows.map((row) => reportRow(row, c.denominators)) }));
  return (
    <ResultBlock footer={footer} check={check}>
      {!report.meets_min_seeds && (
        <T as="p" k="results.meets.warn" class="notice" data-note="min-seeds" parts={{ min: <Ref ids={[minimum?.ref ?? "A103"]}>{minimum ? `${minimum.value} ${minimum.unit}` : report.min_seeds}</Ref> }} />
      )}
      {interval}
      <PoolInputs inputs={answer.inputs} heading="hplc.inputs.heading" lead="hplc.inputs.lead" id="hplc-inputs-heading" />
      {blocks.map((block) => (
        <CaseBlock key={block.case.case_id} block={block} blocks={blocks} ready={ready} />
      ))}
    </ResultBlock>
  );
}

export function SharedHplcCard({ ready, sharedHplc, check, interval, onRun }: { ready: ReadyInfo; sharedHplc: SharedHplcState; check: CheckState; interval: ComponentChildren; onRun: () => void }) {
  const running = sharedHplc.running !== null;
  return (
    <section class="shared-hplc" data-shared-hplc aria-labelledby="hplc-heading">
      <T as="h2" k="hplc.heading" id="hplc-heading" />
      <T as="p" k="hplc.lead" />
      {!POOL_PUBLIC && <T as="p" k="pool.local.notice" class="notice" data-note="not-for-publication" />}
      <T as="p" k="hplc.seeds.note" />
      <button id="shared-hplc-run" type="button" class="primary" disabled={running} onClick={onRun}>
        <T k="hplc.run" />
      </button>
      <div id="shared-hplc-status" role="status">
        {running && <T as="p" k="hplc.running" />}
      </div>
      {sharedHplc.problem && <ErrorBlock problem={sharedHplc.problem} />}
      {sharedHplc.answer ? <SharedHplcAnswer answer={sharedHplc.answer} ready={ready} check={check} interval={interval} /> : !running && !sharedHplc.problem && <T as="p" k="hplc.empty" class="empty" />}
    </section>
  );
}
