import type { ComponentChildren } from "preact";
import type { Key } from "../i18n/index.ts";
import { FlagLegend } from "./Flags.tsx";
import { ErrorTypeName, MetricName } from "./Figure.tsx";
import { DetailCell, MetricTable } from "./ResultsCells.tsx";
import { holdParts } from "./hold_parts.tsx";
import { groupsOf, rowOf } from "./results_compare.ts";
import type { Column } from "./results_compare.ts";
import { axisMax, showsLabelErrorNote } from "./results_view.ts";
import type { ReadyInfo } from "./state.ts";
import { Label, T } from "./T.tsx";

// The two closed folds under the comparison of Results (lab_ui.md section 29, item 3): every metric of the report with the same columns, each figure with its seeds, denominator, status, reason and range
// bar; and the flags of each record. A fold is a `<details>`, so the keyboard reaches its summary and opens it.

/** A note about one record, headed by its id. */
function RecordNote({ id, children }: { id: string; children: ComponentChildren }) {
  return (
    <div class="cmp-note" data-note-record={id}>
      <p class="cmp-record">
        <Label>{id}</Label>
      </p>
      {children}
    </div>
  );
}

export function ResultsDetail({ columns, out, ready }: { columns: readonly Column[]; out: ReadonlySet<string>; ready: ReadyInfo }) {
  const groups = groupsOf(columns);
  const blocks = columns.flatMap((c) => (c.block ? [c.block] : []));
  const flagsOf = (id: string) => ready.presets.find((p) => p.id === id)?.flags ?? {};
  const table = (labelledBy: string, metrics: readonly string[], name = (metric: string): ComponentChildren => <MetricName path={metric} />) => (
    <MetricTable labelledBy={labelledBy} columns={columns} out={out} metrics={metrics} name={name} cell={(id, row) => <DetailCell id={id} row={row} flags={flagsOf(id)} max={axisMax(blocks, row.metric)} />} />
  );
  const holdRows = (column: Column) => groups.hold_limit.flatMap((metric) => rowOf(column, metric) ?? []);
  const cannot = columns.filter((c) => holdRows(c).length > 0 && holdRows(c).every((r) => r.status === "not_evaluable"));
  return (
    <details class="cmp-fold" data-results-detail>
      <T as="summary" k="results.detail.summary" />
      <T as="h3" k="results.group.timing" id="detail-timing" />
      {table("detail-timing", groups.timing)}
      <T as="h3" k="results.group.record" id="detail-record" />
      {table("detail-record", groups.record)}
      {groups.hold_limit.length > 0 && (
        <section class="hold-limit" data-hold-limit aria-labelledby="detail-hold">
          <T as="h3" k="results.group.hold_limit" id="detail-hold" />
          <T as="p" k="results.hold_limit.lead" parts={holdParts(ready.evaluation)} />
          {cannot.map(({ id }) => (
            <RecordNote key={id} id={id}>
              <T as="p" k="results.hold_limit.cannot" class="notice" data-note="hold-limit-cannot" />
            </RecordNote>
          ))}
          {table("detail-hold", groups.hold_limit)}
        </section>
      )}
      <T as="h3" k="results.group.detection" />
      <T as="p" k="results.detection.lead" />
      {columns.filter(({ id }) => showsLabelErrorNote(flagsOf(id))).map(({ id }) => (
        <RecordNote key={id} id={id}>
          <T
            as="p"
            k="results.note.label_error"
            class="notice"
            data-note="label-error"
            parts={{ flag: <code><Label>system_issued_id</Label></code>, dup: <Label>VR-008b</Label>, double: <Label>VR-009</Label>, type: <code><Label>duplicate_replay</Label></code> }}
          />
        </RecordNote>
      ))}
      {groups.detection.map(({ type, metrics }) => (
        <section key={type} class="detect-type" data-error-type={type}>
          <h4 id={`detail-${type}`}>
            <ErrorTypeName type={type} />
          </h4>
          {table(`detail-${type}`, metrics, (metric) => <T k={`detect.${metric.split(".").pop()}` as Key} />)}
        </section>
      ))}
    </details>
  );
}

export function ResultsFlags({ columns, ready }: { columns: readonly Column[]; ready: ReadyInfo }) {
  return (
    <details class="cmp-fold" data-results-flags>
      <T as="summary" k="results.detail.flags" />
      {columns.map(({ id }) => (
        <section key={id} aria-labelledby={`flags-${id}`}>
          <h3 id={`flags-${id}`}>
            <Label>{id}</Label>
          </h3>
          <FlagLegend ready={ready} architecture={id} />
        </section>
      ))}
    </details>
  );
}
