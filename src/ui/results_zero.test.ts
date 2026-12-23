import { beforeAll, describe, expect, it } from "vitest";
import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { runLab } from "../../engine/src/experiments/assembly/lab/run.ts";
import { presetInfos } from "../../engine/src/experiments/assembly/lab/catalogue.ts";
import { labData } from "../../engine/tests/support/lab_data.ts";
import { SMALL } from "../../engine/tests/support/scenarios.ts";
import { Figure } from "./Figure.tsx";
import { DetailCell, ZeroNote } from "./ResultsCells.tsx";
import { NEEDED_FLAGS, missingFlags } from "./results_zero.ts";
import type { ReportRow } from "./results_view.ts";

// A zero that follows from what a record keeps is not an observed zero (lab_ui.md section 29, item 4; spec section 6, "What the comparison shows"). The expected flags of each line are typed by hand
// from the design; the last block holds that table to what the engine's metrics do.

const FLAG_NAMES = ["system_issued_id", "two_clocks", "available_at", "instrument_state_snapshot", "append_only_versions", "write_time_keys", "ingest_idempotency", "audit_trail"];
const off = (...names: string[]): Record<string, boolean> => Object.fromEntries(FLAG_NAMES.map((f) => [f, !names.includes(f)]));
const A = off(...FLAG_NAMES);
const B = off("two_clocks", "available_at", "instrument_state_snapshot", "append_only_versions", "write_time_keys");
const C = off();

const row = (metric: string, over: Partial<ReportRow> = {}): ReportRow => ({ metric, status: "reported", n_seeds: 20, n_defined: 20, median: 0, lo: 0, hi: 0, denominator: "all analysis requests", den: { min: 1, median: 2, max: 3 }, reason: null, ...over });

describe("missingFlags: the stored fields a zero lacks", () => {
  it.each([
    ["exact_reconstruction", "A", A, ["two_clocks", "instrument_state_snapshot"]],
    ["exact_reconstruction", "B", B, ["two_clocks", "instrument_state_snapshot"]],
    ["exact_reconstruction", "C without two_clocks", off("two_clocks"), ["two_clocks"]],
    ["exact_reconstruction", "C without instrument_state_snapshot", off("instrument_state_snapshot"), ["instrument_state_snapshot"]],
    ["exact_reconstruction", "C", C, []],
    ["hold_limit.exact_reconstruction_limit_lifted", "C without instrument_state_snapshot", off("instrument_state_snapshot"), ["instrument_state_snapshot"]],
    ["rerun_traceability", "B", B, ["append_only_versions"]],
    ["rerun_traceability", "C without append_only_versions", off("append_only_versions"), ["append_only_versions"]],
    ["attributable", "A", A, ["audit_trail"]],
    ["attributable", "C without audit_trail", off("audit_trail"), ["audit_trail"]],
    ["attributable", "B", B, []],
    ["availability.available", "A", A, []],
    ["alignment_error.context_mismatch", "A", A, []],
    ["misattribution.no_result", "A", A, []], // refused and unmeasured requests raise it too, so its zero is observed
    ["availability.leaked", "C without append_only_versions", off("append_only_versions"), []],
  ])("Given %s of %s reading zero Then the flags named are %j", (metric, _record, flags, expected) => {
    expect(missingFlags(row(metric as string), flags as Record<string, boolean>)).toEqual(expected);
  });

  it("Given a figure that is not zero at its median or at an end of its range Then there is no note, whatever the flags", () => {
    expect(missingFlags(row("exact_reconstruction", { hi: 0.1 }), A)).toEqual([]);
    expect(missingFlags(row("exact_reconstruction", { median: 0.1, hi: 0.2 }), A)).toEqual([]);
  });

  it("Given a row with no number Then there is no note: its status and reason say why", () => {
    for (const status of ["not_evaluable", "none_occurred", "not_modelled", "not_applicable"] as const) {
      expect(missingFlags(row("rerun_traceability", { status, median: null, lo: null, hi: null }), A), status).toEqual([]);
    }
  });

  it("Given a record whose flags do not say a flag is off Then it is not named", () => {
    expect(missingFlags(row("attributable"), {})).toEqual([]);
  });
});

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}
const isVNode = (x: unknown): x is VNode => typeof x === "object" && x !== null && "type" in x && "props" in x;
const walk = (node: unknown, found: VNode[] = []): VNode[] => {
  if (Array.isArray(node)) node.forEach((n) => walk(n, found));
  else if (isVNode(node)) {
    found.push(node);
    walk(node.props.children, found);
  }
  return found;
};

describe("the note stands beside the figure", () => {
  const cell = (flags: Record<string, boolean>, r: ReportRow = row("exact_reconstruction")) => {
    const figure = walk(DetailCell({ id: "x", row: r, flags, max: 1 })).find((n) => n.type === Figure) as VNode;
    return figure.props.note as VNode | undefined;
  };

  it("Given a zero by construction Then the figure carries a note that names the flags", () => {
    const note = cell(A) as VNode;
    expect(note.type).toBe(ZeroNote);
    expect(note.props.flags).toEqual(["two_clocks", "instrument_state_snapshot"]);
  });

  it("Given the note Then it says the zero is not observed and lists each missing field with its flag", () => {
    const nodes = walk(ZeroNote({ flags: ["two_clocks", "instrument_state_snapshot"] }));
    expect(nodes.find((n) => n.props["data-zero-by-construction"] !== undefined)?.props["data-zero-by-construction"]).toBe("two_clocks instrument_state_snapshot");
    expect(nodes.map((n) => n.props.k).filter(Boolean)).toEqual(["results.zero.note", "results.zero.field.two_clocks", "results.zero.off", "results.zero.field.instrument_state_snapshot", "results.zero.off"]);
  });

  it("Given an observed zero Then there is no note", () => {
    expect(walk(ZeroNote({ flags: [] }))).toEqual([]);
    expect(walk(cell(C)).flatMap((n) => (n.type === ZeroNote ? walk(ZeroNote(n.props as { flags: string[] })) : []))).toEqual([]);
  });
});

describe("the table against the engine: the default scenario at the small size, two seeds, A, B, C and every ablation of C", () => {
  const data = labData();
  const presets = presetInfos(data);
  let report: ExperimentReport;
  const flagsOf = (id: string): Record<string, boolean> => presets.find((p) => p.id === id)?.flags ?? {};
  const rowsOf = (id: string): ReportRow[] => report.architectures.find((a) => a.id === id)?.rows ?? [];
  const zero = (r: ReportRow): boolean => r.median === 0 && r.lo === 0 && r.hi === 0;

  beforeAll(async () => {
    const out = await runLab(data, { schema_version: "1", scenario: "default", settings: SMALL, architectures: presets.map((p) => p.id), seeds: [1009, 1103] });
    if (!out.ok) throw new Error("the run did not finish");
    report = out.report;
  }, 120_000);

  it("Given a record with a flag of a line off Then that metric reads no number or zero", () => {
    let checked = 0;
    for (const p of presets) {
      for (const [metric, needed] of Object.entries(NEEDED_FLAGS)) {
        if (needed.every((f) => flagsOf(p.id)[f] !== false)) continue;
        const r = rowsOf(p.id).find((x) => x.metric === metric) as ReportRow;
        expect(r.status !== "reported" || zero(r), `${p.id} ${metric}`).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("Given C, which keeps every field, Then each metric of the table reads above zero, so the zeros above are not the run's size", () => {
    for (const metric of Object.keys(NEEDED_FLAGS)) {
      const r = rowsOf("c_context").find((x) => x.metric === metric) as ReportRow;
      expect([r.status, (r.median as number) > 0], metric).toEqual(["reported", true]);
    }
    expect(Object.keys(NEEDED_FLAGS)).toHaveLength(4);
  });

  // section 29, item 4: other causes raise these two shares, so a zero of theirs is observed and carries no note
  const OBSERVED = ["misattribution.no_result", "availability.leaked"];

  it("Given a record whose metric reads zero where C reads above zero Then a flag of the table's line is off in it, the two observed shares apart (A, B and every ablation)", () => {
    for (const p of presets.filter((x) => x.id !== "c_context")) {
      for (const r of rowsOf(p.id).filter((x) => !x.metric.startsWith("detection.") && !OBSERVED.includes(x.metric))) {
        const full = rowsOf("c_context").find((x) => x.metric === r.metric);
        if (r.status !== "reported" || !zero(r) || full?.status !== "reported" || (full.hi as number) === 0) continue;
        expect(missingFlags(r, flagsOf(p.id)).length, `${p.id} ${r.metric}`).toBeGreaterThan(0);
      }
    }
  });
});
