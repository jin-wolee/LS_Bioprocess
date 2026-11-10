import { describe, expect, it } from "vitest";
import { exportRows } from "../../src/export/rows.ts";
import { record } from "../../src/record/recorder.ts";
import { routineOf } from "../../src/record/rule_types.ts";
import type { RecordedDataset } from "../../src/record/types.ts";
import { requestOfTarget, validate } from "../../src/record/validate.ts";
import { VALID_QUALIFICATIONS } from "../support/cell_stream.ts";
import { CONFIGS } from "../support/cells.ts";
import { FX10_STREAM } from "../support/fx10_streams.ts";
import { SENSORS, STREAM } from "../support/record_fixture.ts";

// S4 batch 3b, the routine-only rule (spec 12.2 rule R15; data_model 17.4; C16 for confirming samples): VR-009, VR-010, VR-014 and VR-020 (the whole routine catalogue, through `routineOf`) read routine
// requests only; a pool request is outside them, so its state stays null ("released" in the sense of rule S11), the null unit of a pool sample reaches no rule (rules_keys.ts lines 24 and 68), and a
// dataset with a downstream block and no break-out block neither runs nor lists VR-021. The export writes routine rows only: a pool result is not exported in S4 (rows.ts), as a confirming result is not.
// The section 8 request metrics need no change of their own: they walk the truth requests, which come from `sample_drawn` events, so a pool sample is not one (engine/tests/s4/downstream_metrics.test.ts).
//
// The first half is hand-built (the recorded STREAM of the recorder tests plus the rows a pool sample would add), so that it does not depend on the recorder; the second half records FX10a.

const RULES = { hold_limit_s: 300, late_tolerance_s: 600, clock_tolerance_s: 900 };
const C = (CONFIGS.find((c) => c.name === "C") as (typeof CONFIGS)[number]).config;

/** The hand-built recorded dataset: C records the STREAM, then the rows of a pool sample P1-S1 (no unit, no batch; drawn 11000 s, run 11500 to 11800 s, hold time 500 s > 300 s) are appended. */
const withPoolSample = (): RecordedDataset => {
  const ds = record({ events: STREAM, sensors: SENSORS, qualifications: VALID_QUALIFICATIONS }, C);
  return {
    ...ds,
    sample: [...ds.sample, { sample_id: "P1-S1", unit_id: null, batch_id: null, keys_fixed_at_write: true, state: null, sampled_at: 11000, planned_at: null, operator_id: "OP-1", qualification_id: "Q1", label_method: null, container: null }],
    analysis_request: [...ds.analysis_request, { request_id: "P1-S1", control_id: null, purpose: "pool" }],
    run: [...ds.run, { run_id: "P1-S1/1/1", request_id: "P1-S1", attempt: 1, visit: 1, analyzer_name: "AN-1", instrument_id: "AN-1", instrument_state_id: "AN-1@7200", started_at: 11500, ended_at: 11800, qc_outcome: "qc_passed" }],
    result: [...ds.result, {
      result_id: "R-POOL", request_id: "P1-S1", analyte: "sec_hmw", version: 1, run_id: "P1-S1/1/1", value: 1.3, measured_at: 11800, available_at: 11800, supersedes: null, ingested_at: 11800, reviewed_at: null, state: null,
    }],
  };
};

describe("S4 batch 3b routine-only rule: a hand-built dataset with a pool sample", () => {
  it("Given a pool request Then the routine catalogue sees none of its sample, request, runs or results, and the routine rows stay", () => {
    const seen = routineOf(withPoolSample());
    expect([seen.sample, seen.analysis_request, seen.run, seen.result].map((rows) => rows.some((r) => JSON.stringify(r).includes("P1-S1")))).toEqual([false, false, false, false]);
    expect(seen.sample.map((s) => s.sample_id)).toEqual(["S1", "S2", "S3"]);
  });

  it("Given a pool sample with a stored draw time and no unit Then VR-020 does not fire on it (no open batch of a null unit is no finding), and VR-010 flags the routine long holds only", () => {
    const { dataset } = validate(withPoolSample(), RULES);
    const poolFindings = dataset.validation_finding.filter((f) => requestOfTarget(dataset, f.target) === "P1-S1");
    expect(poolFindings).toEqual([]);
    expect(dataset.validation_finding.some((f) => f.rule === "VR-010")).toBe(true); // the routine sample S1 (hold 400 s) is still flagged: the rule runs
    expect(dataset.result.find((r) => r.result_id === "R-POOL")?.state).toBeNull();
  });
});

describe.each(CONFIGS)("S4 batch 3b routine-only rule: FX10a recorded and validated ($name)", ({ config: arch }) => {
  const recorded = record({ events: FX10_STREAM, sensors: [], qualifications: VALID_QUALIFICATIONS }, arch);
  const { dataset, not_evaluable } = validate(recorded, { hold_limit_s: 30, late_tolerance_s: 600, clock_tolerance_s: 900 });

  it("Given the pool samples and the long holds of FX10a Then no finding is on a pool sample, request or result, and every pool result is in no state", () => {
    expect(dataset.result.filter((r) => r.request_id.startsWith("P"))).toHaveLength(4);
    expect(dataset.validation_finding.filter((f) => (requestOfTarget(dataset, f.target) ?? "").startsWith("P"))).toEqual([]);
    expect(dataset.result.filter((r) => r.request_id.startsWith("P")).map((r) => r.state)).toEqual([null, null, null, null]);
  });

  it("Given a hold limit of 30 s Then the routine sample U1-S1 (hold 200 s) is still held by VR-010 where the rule can run", () => {
    const flagged = dataset.validation_finding.filter((f) => f.rule === "VR-010").map((f) => requestOfTarget(dataset, f.target));
    expect(flagged).toEqual(arch.flags.two_clocks ? ["U1-S1"] : []);
  });

  it("Given a downstream block and no break-out block Then VR-021 is neither run nor listed as not evaluable", () => {
    expect(not_evaluable.map((n) => n.rule)).not.toContain("VR-021");
    expect(dataset.validation_finding.map((f) => f.rule)).not.toContain("VR-021");
  });
});

describe("S4 batch 3b export: pool rows are not exported in S4", () => {
  it("Given a recorded dataset with a pool result of the analyte sec_hmw Then the export gives the routine rows as before and does not throw for the missing canonical unit", () => {
    const ds = withPoolSample();
    const before = exportRows(record({ events: STREAM, sensors: SENSORS, qualifications: VALID_QUALIFICATIONS }, C), { context_as_of: 20000 });
    expect(exportRows(ds, { context_as_of: 20000 })).toEqual(before);
  });

  it("Given the recorded FX10a Then the export has the one routine result and no pool row", () => {
    const rows = exportRows(record({ events: FX10_STREAM, sensors: [], qualifications: VALID_QUALIFICATIONS }, C), { context_as_of: 400 * 3600 });
    expect(rows.map((r) => `${r.sample_id}/${r.analyte}`)).toEqual(["U1-S1/glucose"]);
  });
});
