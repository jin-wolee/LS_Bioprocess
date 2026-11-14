import type { ComponentChildren } from "preact";
import type { CheckState, ResultFooter } from "../protocol.ts";
import type { HplcPair } from "../protocol_pool.ts";
import { POOL_PUBLIC } from "../pool_offer.ts";
import { ErrorBlock } from "./ErrorBlock.tsx";
import { Figure, MetricName } from "./Figure.tsx";
import { PoolInputs } from "./LineageView.tsx";
import { Ref } from "./Ref.tsx";
import { ResultBlock } from "./ResultBlock.tsx";
import { axisFor, hplcGroups, reportRow } from "./pool_view.ts";
import type { HplcCase } from "./pool_view.ts";
import { fmt } from "./results_view.ts";
import type { ReportRow } from "./results_view.ts";
import type { SharedHplcState } from "./shared_hplc_state.ts";
import type { ReadyInfo } from "./state.ts";
import { Label, T } from "./T.tsx";
import { WindowName } from "./Utilisation.tsx";

// The SC15 card of Results (docs/design/lab_ui.md section 27, item 8): the shared HPLC under each queue policy and each changeover time, asked for on the reader's button with the seeds of the run on screen (six truth runs per
// seed: the card never runs on load). Truth quantities, the same under every record, so the cases are listed in the order of the report and never ordered, and nothing combines them into a score. After the cases, the pairs
// (review findings AE-9 and FK-8): for each changeover time, in how many seeds the two policies' HPLC schedules differ and the per-seed difference of the hold time and the changeovers; a difference can be negative, so a
// pair row is text with its numbers and no range bar.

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
            {input.unit === null ? (
              <>
                <T k="hplc.input.policy" />{" "}
                <Ref ids={[input.ref]}>
                  <Label>{String(input.value)}</Label>
                </Ref>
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

/** One row of a pair: the paired difference of a metric as its median and its spread across the seeds, and the seeds that define it. No bar: the axis of a figure starts at zero and a difference can be negative. */
export function PairRow({ row, ready }: { row: HplcPair["rows"][number]; ready: ReadyInfo }) {
  return (
    <li data-metric={row.metric} data-status={row.median === null ? "none_occurred" : "reported"}>
      <FigureName metric={row.metric} ready={ready} />
      {": "}
      {row.median !== null && row.lo !== null && row.hi !== null ? (
        <>
          <T k="results.fig.median" />{" "}<strong><Label>{fmt(row.median)}</Label></strong>, <T k="results.fig.range" />{" "}<Label>{fmt(row.lo)}</Label>–<Label>{fmt(row.hi)}</Label>
        </>
      ) : (
        <T as="strong" k="status.none_occurred" class="status" />
      )}
      {" · "}
      <T k="results.fig.seeds" />: <T k="results.fig.seeds.of" parts={{ defined: <Label>{row.n_defined}</Label>, total: <Label>{row.n_seeds}</Label> }} />
    </li>
  );
}

/** One pair: the two cases that sweep the same inputs, the inputs they share with their ids, in how many of the seeds run their HPLC schedules differ (a count out of the seeds, never a share), and the paired differences. */
export function PairBlock({ pair, ready }: { pair: HplcPair; ready: ReadyInfo }) {
  const id = `hplc-pair-${pair.fifo_case_id}`;
  const cases = { fifo: <Label>{pair.fifo_case_id}</Label>, grouping: <Label>{pair.grouping_case_id}</Label> };
  return (
    <section class="hplc-pair" data-shared-hplc-pair={pair.grouping_case_id} aria-labelledby={id}>
      <T as="h4" k="hplc.pair.heading" id={id} parts={cases} />
      <ul class="inputs">
        {pair.inputs.map((input) => (
          <li key={input.name}>
            <code class="input-name">
              <Label>{input.name}</Label>
            </code>
            <Ref ids={[input.ref]}>
              {input.value} {input.unit}
            </Ref>
          </li>
        ))}
      </ul>
      <p data-pair-differ>
        <T k="hplc.pair.differ" parts={{ count: <Label>{pair.schedules_differ.count}</Label>, of: <Label>{pair.schedules_differ.of}</Label> }} />
      </p>
      <T as="p" k="hplc.pair.rows.lead" parts={{ grouping: cases.grouping, fifo: cases.fifo }} />
      <ul class="pair-rows">
        {pair.rows.map((row) => (
          <PairRow key={row.metric} row={row} ready={ready} />
        ))}
      </ul>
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
      {report.pairs.length > 0 && (
        <section class="hplc-pairs" data-shared-hplc-pairs aria-labelledby="hplc-pairs-heading">
          <T as="h3" k="hplc.pairs.heading" id="hplc-pairs-heading" />
          <T as="p" k="hplc.pairs.lead" />
          <T as="p" k="hplc.pairs.timetable" />
          {report.pairs.map((pair) => (
            <PairBlock key={pair.grouping_case_id} pair={pair} ready={ready} />
          ))}
        </section>
      )}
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
