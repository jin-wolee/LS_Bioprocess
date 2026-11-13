import type { PoolGenealogyResult } from "../protocol.ts";
import { POOL_PUBLIC } from "../pool_offer.ts";
import { FlagName } from "./Flags.tsx";
import { Figure, MetricName } from "./Figure.tsx";
import { PoolInputs } from "./LineageView.tsx";
import { axisFor, reportRow } from "./pool_view.ts";
import type { ReadyInfo } from "./state.ts";
import { Label, T } from "./T.tsx";

// The SC10 section of Results (docs/design/lab_ui.md section 27, item 8): per record the share of pool samples whose origin batches the lineage query returns exactly, the four exclusive shares of those that it does
// not, and the count of pool results measured after the horizon end, each as the median over the seeds with its spread, the seeds behind it and its denominator. It sits inside the result block of the run, so every
// figure is an output (invariant 3). Nothing here orders the records or combines the figures into a score (spec section 8, anti-gaming rules 3 and 8).

/** The notice of a build that does not offer the pool-genealogy and shared-HPLC tables (the public build while a source of their inputs is below main-reread): shown on Setup and on Results, and nowhere else. */
export function PoolRefused({ ready }: { ready: ReadyInfo }) {
  return ready.pool === null ? <T as="p" k="pool.refused.text" class="notice" data-note="pool-refused" /> : null;
}

export function PoolSection({ pool }: { pool: PoolGenealogyResult }) {
  const blocks = pool.report.architectures.map((architecture) => ({ architecture, rows: architecture.table.rows.map((row) => reportRow(row, architecture.denominators)) }));
  return (
    <section class="pool-report" data-pool-report aria-labelledby="pool-heading">
      <T as="h2" k="pool.heading" id="pool-heading" />
      <T as="p" k="pool.lead" />
      {!POOL_PUBLIC && <T as="p" k="pool.local.notice" class="notice" data-note="not-for-publication" />}
      <PoolInputs inputs={pool.inputs} heading="pool.inputs.heading" lead="pool.inputs.lead" id="pool-inputs-heading" />
      {blocks.map(({ architecture, rows }) => (
        <section key={architecture.id} class="pool-arch" data-pool-architecture={architecture.id} aria-labelledby={`pool-arch-${architecture.id}`}>
          <h3 id={`pool-arch-${architecture.id}`}>
            <Label>{architecture.id}</Label> <T k={architecture.role === "ablation" ? "results.arch.ablation" : "results.arch.preset"} class="chip" />
            {architecture.ablated_flag && (
              <>
                {" "}
                <FlagName flag={architecture.ablated_flag} />
              </>
            )}
          </h3>
          <div class="figures">
            {rows.map((row) => (
              <Figure key={row.metric} name={<MetricName prefix="pool.metric" path={row.metric} />} row={row} max={axisFor(blocks, row.metric)} label={`${architecture.id}, ${row.metric}`} />
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}
