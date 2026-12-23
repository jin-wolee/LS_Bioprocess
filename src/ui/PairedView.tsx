import type { ExperimentReport, PairedRow } from "../../engine/src/generated/experiment_report.schema";
import { MetricName } from "./Figure.tsx";
import { KEY_METRICS, signed } from "./results_compare.ts";
import { Label, T } from "./T.tsx";

// The paired differences on Results (lab_ui.md section 29, item 6; spec section 8, "Paired differences between two records"): for each pair of the run and each row at the top, the median and the
// range of the differences seed by seed, comparison minus baseline, in percentage points as the report gives them (nothing is multiplied or computed here), the pairs out of the seeds, and the
// seeds left out by reason. Recall differences are not shown here: recall is read only beside precision and the false-alarm rate. No text says which sign is wanted.

type Entry = ExperimentReport["paired_differences"][number];

/** A row's numbers, or the words of its status; then the seeds left out. The reason's words are chosen by its code, so the engine's English sentence is not printed. */
function PairedValue({ row, nSeeds }: { row: PairedRow; nSeeds: number }) {
  return (
    <>
      {row.status === "reported" && row.median !== null && row.lo !== null && row.hi !== null ? (
        <div class="figure-value">
          <T k="results.fig.median" />{" "}<strong><Label>{signed(row.median)}</Label></strong>{" "}<T k="results.paired.unit" />, <T k="results.fig.range" />{" "}
          <T k="results.paired.range" parts={{ lo: <Label>{signed(row.lo)}</Label>, hi: <Label>{signed(row.hi)}</Label> }} />
        </div>
      ) : (
        <div class="figure-value">
          <T as="strong" k="results.paired.status.no_valid_pair" />
        </div>
      )}
      <div class="figure-meta">
        <T k="results.paired.pairs" />: <T k="results.fig.seeds.of" parts={{ defined: <Label>{row.n_pairs}</Label>, total: <Label>{nSeeds}</Label> }} />
      </div>
      {row.excluded.length > 0 && (
        <div class="figure-meta">
          <T k="results.paired.excluded" />
          <ul>
            {row.excluded.map((out) => (
              <li key={`${out.reason} ${out.records.join(" ")}`} data-reason={out.reason}>
                <T k={`results.paired.reason.${out.reason}`} />{" "}(<T k="results.paired.records" /> <Label>{out.records.join(", ")}</Label>): <T k="results.paired.seeds" /> <Label>{out.seeds.join(", ")}</Label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function PairedEntry({ entry }: { entry: Entry }) {
  return (
    <div class="paired-pair" data-comparison={entry.comparison} data-baseline={entry.baseline}>
      <T as="h4" k="results.paired.pair" parts={{ comparison: <Label>{entry.comparison}</Label>, baseline: <Label>{entry.baseline}</Label> }} />
      <ul class="paired-rows">
        {KEY_METRICS.map((metric) => {
          const row = entry.rows.find((r) => r.metric === metric);
          return (
            <li key={metric} data-metric={metric} data-status={row ? row.status : "missing"}>
              <div class="cmp-metric">
                <MetricName path={metric} />
              </div>
              {row ? <PairedValue row={row} nSeeds={entry.n_seeds} /> : <T as="strong" k="results.cmp.missing" />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PairedView({ entries }: { entries: Entry[] }) {
  return (
    <section class="paired" data-paired aria-labelledby="paired-heading">
      <T as="h3" k="results.paired.heading" id="paired-heading" />
      {entries.length === 0 ? (
        <T as="p" k="results.paired.none" />
      ) : (
        <>
          <T as="p" k="results.paired.lead" />
          {entries.map((entry) => (
            <PairedEntry key={`${entry.comparison} ${entry.baseline}`} entry={entry} />
          ))}
        </>
      )}
    </section>
  );
}
