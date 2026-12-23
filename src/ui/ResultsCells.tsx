import type { ComponentChildren } from "preact";
import { hasKey } from "../i18n/index.ts";
import { FlagName } from "./Flags.tsx";
import { Figure } from "./Figure.tsx";
import { rowOf } from "./results_compare.ts";
import type { Column } from "./results_compare.ts";
import { fmt } from "./results_view.ts";
import type { ReportRow } from "./results_view.ts";
import { missingFlags } from "./results_zero.ts";
import { Label, T } from "./T.tsx";

// The parts of a table of the comparison of Results (lab_ui.md section 29): a metric is a row, a record of the run is a column. A cell with no row says so in words and is never a zero.

/** The note beside a zero by construction: it is not an observed zero, and each missing field is named with its flag. Nothing for no flag. */
export function ZeroNote({ flags }: { flags: readonly string[] }) {
  if (flags.length === 0) return null;
  return (
    <div class="zero-note" data-zero-by-construction={flags.join(" ")}>
      <T as="p" k="results.zero.note" />
      <ul>
        {flags.map((flag) => {
          const field = `results.zero.field.${flag}`;
          return (
            <li key={flag}>
              {hasKey(field) && <T k={field} />} (<T k="results.zero.off" parts={{ flag: <code><Label>{flag}</Label></code> }} />)
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A record's figure with everything behind it (seeds, denominator, status and reason, range bar) and, where it is one, the note of a zero by construction. */
export function DetailCell({ id, row, flags, max }: { id: string; row: ReportRow; flags: Readonly<Record<string, boolean>>; max: number }) {
  const missing = missingFlags(row, flags);
  return <Figure name={<Label>{id}</Label>} row={row} max={max} label={`${id}, ${row.metric}`} {...(missing.length > 0 && { note: <ZeroNote flags={missing} /> })} />;
}

/** A record's figure at the top: the median and the range, or the status word. Its seeds, denominator and reason are in the detail. */
export function KeyCell({ id, row }: { id: string; row: ReportRow }) {
  return (
    <div class="key-value" data-status={row.status}>
      <div class="cmp-record">
        <Label>{id}</Label>
      </div>
      {row.status === "reported" && row.median !== null && row.lo !== null && row.hi !== null ? (
        <div class="figure-value">
          <T k="results.fig.median" />{" "}<strong><Label>{fmt(row.median)}</Label></strong>, <T k="results.fig.range" />{" "}<Label>{fmt(row.lo)}</Label>–<Label>{fmt(row.hi)}</Label>
        </div>
      ) : (
        <div class="figure-value">
          <T as="strong" k={`status.${row.status}`} class="status" />
        </div>
      )}
    </div>
  );
}

/** A record with no row for the metric: said in words. */
function MissingCell({ id }: { id: string }) {
  return (
    <div class="key-value" data-status="missing">
      <div class="cmp-record">
        <Label>{id}</Label>
      </div>
      <div class="figure-value">
        <T as="strong" k="results.cmp.missing" />
      </div>
    </div>
  );
}

/** The head of a column: the record's id, its role chip and, for C with one flag off, the flag. */
function RecordHead({ id, block }: Column) {
  return (
    <>
      <Label>{id}</Label> {block && <T k={block.role === "ablation" ? "results.arch.ablation" : "results.arch.preset"} class="chip" />}
      {block?.ablated_flag && (
        <span class="cmp-flag">
          <FlagName flag={block.ablated_flag} />
        </span>
      )}
    </>
  );
}

/**
 * A table with a row per metric and a column per record, in the order given. `out` names the records that a narrow screen leaves out (the reader picks the two it shows). A narrow screen draws the rows as
 * grids, which would take the meaning of a table from some assistive technology, so every part says its role.
 */
export function MetricTable({ labelledBy, columns, out, metrics, name, cell }: {
  labelledBy: string;
  columns: readonly Column[];
  out: ReadonlySet<string>;
  metrics: readonly string[];
  name: (metric: string) => ComponentChildren;
  cell: (id: string, row: ReportRow) => ComponentChildren;
}) {
  const shown = (id: string) => (out.has(id) ? { class: "cmp-out" } : {});
  return (
    <table class="cmp-table" role="table" aria-labelledby={labelledBy}>
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader">
            <T k="results.cmp.metric" />
          </th>
          {columns.map((column) => (
            <th key={column.id} scope="col" role="columnheader" data-column-id={column.id} {...shown(column.id)}>
              <RecordHead {...column} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {metrics.map((metric) => (
          <tr key={metric} role="row" data-metric={metric}>
            <th scope="row" role="rowheader">
              {name(metric)}
            </th>
            {columns.map((column) => {
              const row = rowOf(column, metric);
              return (
                <td key={column.id} role="cell" data-record-id={column.id} {...shown(column.id)}>
                  {row ? cell(column.id, row) : <MissingCell id={column.id} />}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
