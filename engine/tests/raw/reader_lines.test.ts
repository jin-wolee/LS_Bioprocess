import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { anchorEpoch } from "../../src/calendar.ts";
import type { AdapterEntry } from "../../src/ingest/adapters/entry.ts";
import { parseFile } from "../../src/ingest/parse.ts";
import { newStore } from "../../src/ingest/store.ts";
import { ROOT } from "../support/paths.ts";

// Two judgements of the analyzer reader on a single line: whether the line under the header is the units row, and whether a row is a reanalysis
// (data_model section 7, S2e1: "Units and bounds", "Idempotency and versions"). The lines are typed here; the entry is the one of the independent sample (zone +9 h).
// Instants are by hand: local 2030-01-07 18:30 is 66600 - 32400 = 34200 s of the scenario.

const ENTRY = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "raw", "independent_sample", "analyzer_entry.json"), "utf8")) as AdapterEntry;

const read = (rows: string[], belief: Partial<AdapterEntry> = {}) =>
  parseFile(`${[ENTRY.banner, "Specimen,Read At,Drawn At,Glc,Lac", ...rows].join("\n")}\n`, {
    entry: { ...ENTRY, ...belief }, file_name: "lines.csv", raw_file_id: "RF1", received_at: 172800, anchor_epoch_s: anchorEpoch("2030-01-07"),
    flags: { ingest_idempotency: true, append_only_versions: true }, store: newStore(),
  });

describe("the optional units row under the header", () => {
  const DATA = "SYN-1,2030-01-07 18:10:00,,4.2,";

  it("Given a line with no sample id, no stamp and unit texts Then it is the units row: no raw_record, and its text is on the result below", () => {
    const out = read([",,,g/L,g/L", DATA]);
    expect(out.raw_records.map((r) => [r.line_no, r.state])).toEqual([[4, "loaded"]]);
    expect(out.records.map((r) => r.payload.unit_original)).toEqual(["g/L"]);
  });

  it("Given such a line with a unit text the entry does not know Then it is still the units row, and the rows below are rejected for the unit", () => {
    const out = read([",,,mg/dL,", DATA]);
    expect(out.raw_records.map((r) => [r.line_no, r.state])).toEqual([[4, "rejected"]]);
    expect(out.parse_errors.map((e) => [e.line_no, e.code])).toEqual([[4, "unknown_unit"]]);
  });

  it.each([
    ["a number in a value cell", ",,,4.0,"],
    ["a text beside a number", ",,,g/L,0.8"],
    ["no filled cell at all", ",,,,"],
  ])("Given a first line with no sample id, no stamp and %s Then it is a data line, rejected with its reason, and the next row is judged on its own", (_what, line) => {
    const out = read([line, DATA]);
    expect(out.raw_records.map((r) => [r.line_no, r.state])).toEqual([[3, "rejected"], [4, "loaded"]]);
    expect(out.parse_errors.map((e) => [e.line_no, e.code, e.column_role])).toEqual([[3, "required_column_missing", "sample_id"]]);
    expect(out.records.map((r) => r.payload.unit_original)).toEqual([null]);
  });
});

describe("a reanalysis is told by two different moments, not by two texts", () => {
  it.each<[string, string, string, Partial<AdapterEntry>, number]>([
    ["seconds left out", "2030-01-07 18:30:00", "2030-01-07 18:30", {}, 34200],
    ["no leading zeros", "2030-01-07 09:30:00", "2030-1-7 9:30", {}, 1800],
    ["a 12 h clock", "2030-01-07 6:30:00 PM", "2030-01-07 06:30 PM", { clock_style: "12h" }, 34200],
    ["day first", "07/01/2030 18:30:00", "7/1/2030 18:30", { date_order: "day_first", date_separator: "/" }, 34200],
  ])("Given one moment written two ways (%s) Then the row is version 1 and loaded", (_form, stamp, sampleTime, belief, measured_at) => {
    const out = read([`SYN-1,${stamp},${sampleTime},4.2,`], belief);
    expect(out.raw_records.map((r) => [r.state, r.rule_id])).toEqual([["loaded", null]]);
    expect(out.records.map((r) => [r.payload.version, r.payload.measured_at])).toEqual([[1, measured_at]]);
  });

  it("Given a sample time one second before the row time and no version 1 Then it is a reanalysis without its original (VR-019)", () => {
    const out = read(["SYN-1,2030-01-07 18:30:01,2030-01-07 18:30,4.2,"]);
    expect(out.raw_records.map((r) => [r.state, r.rule_id])).toEqual([["quarantined", "VR-019"]]);
    expect(out.records.map((r) => r.payload.version)).toEqual([2]);
  });

  it("Given a later row time and the sample time of a loaded row Then it is version 2 and supersedes it", () => {
    const out = read(["SYN-1,2030-01-07 18:10:00,,4.2,", "SYN-1,2030-01-07 20:00:00,2030-01-07 18:10,4.6,"]);
    expect(out.records.map((r) => [r.payload.version, r.payload.supersedes, r.payload.measured_at])).toEqual([[1, null, 33000], [2, "RF1:3:glucose", 33000]]);
  });
});
