import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { anchorEpoch } from "../../src/calendar.ts";
import type { AdapterEntry } from "../../src/ingest/adapters/entry.ts";
import type { ParseOutput } from "../../src/ingest/canonical.ts";
import type { ControllerEntry } from "../../src/ingest/controller_entry.ts";
import { parseControllerFile } from "../../src/ingest/controller_parse.ts";
import { parseFile } from "../../src/ingest/parse.ts";
import { newStore } from "../../src/ingest/store.ts";
import { ROOT } from "../support/paths.ts";

// The three rulings of 2026-12-23 (data_model section 7): versions follow the row instant and not the arrival, the duplicate key compares moments, and an unknown-column
// finding names its column. The lines are typed here; the entries are those of the independent sample (analyzer zone +9 h).

const entryOf = <T>(name: string): T => JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "raw", "independent_sample", name), "utf8")) as T;
const ANALYZER = entryOf<AdapterEntry>("analyzer_entry.json");
const HEADER = "Specimen,Read At,Drawn At,Glc";

/** One store, and one file per call: RF1, RF2, ... with its data rows at line 3 and on. */
const reader = (entry: AdapterEntry = ANALYZER, flags: { append_only_versions?: boolean; ingest_idempotency?: boolean } = {}) => {
  const store = newStore();
  let n = 0;
  return (rows: string[], header = HEADER): ParseOutput => parseFile(`${[entry.banner, header, ...rows].join("\n")}\n`, {
    entry, file_name: "rows.csv", raw_file_id: `RF${++n}`, received_at: 172800, anchor_epoch_s: anchorEpoch("2030-01-07"),
    flags: { ingest_idempotency: true, append_only_versions: true, ...flags }, store,
  });
};

/** Each version as it stands after the last file, by glucose value: [value, version, the value of the row it supersedes]. */
const chainOf = (outputs: ParseOutput[]): [number, number, number | null][] => {
  const moved = new Map(outputs.flatMap((o) => o.renumbered).map((m) => [m.canonical_id, m]));
  const rows = outputs.flatMap((o) => o.records).map((r) => {
    const id = `${r.envelope.raw_ref.raw_file_id}:${r.envelope.raw_ref.line_no}:${r.payload.analyte}`;
    return { id, value: r.payload.value as number, version: moved.get(id)?.version ?? r.payload.version, supersedes: moved.has(id) ? (moved.get(id)?.supersedes ?? null) : r.payload.supersedes };
  });
  const valueOf = (id: string | null): number | null => rows.find((r) => r.id === id)?.value ?? null;
  return rows.map((r): [number, number, number | null] => [r.value, r.version, valueOf(r.supersedes)]).sort((a, b) => a[1] - b[1]);
};

const ORIGINAL = "SYN-1,2030-01-07 18:10:00,,4.0";
/** A correction of the 18:10 sample made at the hour h; its value is h / 10, so a row is told by its value. */
const correction = (h: number): string => `SYN-1,2030-01-07 ${h}:00:00,2030-01-07 18:10:00,${h / 10}`;

describe("versions follow the row instant, not the arrival", () => {
  it("Given an older correction that arrives after a newer one Then it takes the place below it, and the newer one moves up and supersedes it", () => {
    const read = reader();
    const first = read([ORIGINAL]);
    const newer = read([correction(21)]);
    const older = read([correction(20)]);
    expect(newer.records.map((r) => [r.payload.version, r.payload.supersedes])).toEqual([[2, "RF1:3:glucose"]]);
    expect(older.records.map((r) => [r.payload.version, r.payload.supersedes, r.state])).toEqual([[2, "RF1:3:glucose", "loaded"]]);
    expect(older.renumbered).toEqual([{ canonical_id: "RF2:3:glucose", version: 3, supersedes: "RF3:3:glucose" }]);
    expect(newer.records.map((r) => r.payload.version), "a returned record is not changed").toEqual([2]);
    expect([...first.renumbered, ...newer.renumbered]).toEqual([]);
  });

  it.each([[19, 20, 21], [19, 21, 20], [20, 19, 21], [20, 21, 19], [21, 19, 20], [21, 20, 19]])(
    "Given the corrections arrive as %i, %i, %i Then the chain is the same, and the next correction supersedes the latest instant", (a, b, c) => {
      const read = reader();
      const outputs = [ORIGINAL, correction(a), correction(b), correction(c), correction(22)].map((row) => read([row]));
      expect(chainOf(outputs)).toEqual([[4.0, 1, null], [1.9, 2, 4.0], [2.0, 3, 1.9], [2.1, 4, 2.0], [2.2, 5, 2.1]]);
    });

  it("Given a reanalysis stamped before the first analysis of its sample (a wrong row time) Then the first analysis stays version 1", () => {
    const read = reader();
    const outputs = [ORIGINAL, correction(17)].map((row) => read([row]));
    expect(chainOf(outputs)).toEqual([[4.0, 1, null], [1.7, 2, 4.0]]);
  });

  it.each([["R-1", "R-2"], ["R-2", "R-1"]])("Given two results of one injection with one stamp, %s first Then the natural key orders them", (first, second) => {
    const injections: AdapterEntry = {
      ...ANALYZER,
      columns: [...ANALYZER.columns, { role: "injection_id", label: "Injection", kind: "text", required: true }, { role: "result_id", label: "Result", kind: "text", required: true }] as AdapterEntry["columns"],
    };
    const read = reader(injections);
    const values: Record<string, number> = { "R-1": 4.2, "R-2": 4.1 };
    const outputs = [first, second].map((id) => read([`SYN-1,2030-01-07 18:10:00,,${values[id]},I-1,${id}`], `${HEADER},Injection,Result`));
    expect(chainOf(outputs), "the values run against the ids").toEqual([[4.2, 1, null], [4.1, 2, 4.2]]);
  });

  it.each([[2.0, 1.9], [1.9, 2.0]])("Given the duplicate guard off and two reanalyses with one row stamp, %f first Then the content orders them", (first, second) => {
    const read = reader(ANALYZER, { ingest_idempotency: false });
    const outputs = [ORIGINAL, ...[first, second].map((value) => `SYN-1,2030-01-07 20:00:00,2030-01-07 18:10:00,${value}`)].map((row) => read([row]));
    expect(chainOf(outputs)).toEqual([[4.0, 1, null], [1.9, 2, 4.0], [2.0, 3, 1.9]]);
  });

  it("Given append_only_versions off Then a late older correction keeps version 1, supersedes nothing and moves nothing", () => {
    const read = reader(ANALYZER, { append_only_versions: false });
    const outputs = [ORIGINAL, correction(21), correction(20)].map((row) => read([row]));
    expect(outputs.flatMap((o) => o.records).map((r) => [r.payload.version, r.payload.supersedes])).toEqual([[1, null], [1, null], [1, null]]);
    expect(outputs.flatMap((o) => o.renumbered)).toEqual([]);
  });
});

describe("the duplicate key compares the moment a stamp says", () => {
  it.each([["without seconds", "2030-01-07 18:10"], ["without leading zeros", "2030-1-7 18:10:00"]])("Given a row again with its stamp written %s Then it is a no-op (VR-008)", (_how, stamp) => {
    const read = reader();
    read([ORIGINAL]);
    const again = read([`SYN-1,${stamp},,4.0`]);
    expect(again.raw_records.map((r) => [r.state, r.rule_id])).toEqual([["no_op", "VR-008"]]);
    expect(again.records).toEqual([]);
  });

  it("Given one moment written another way with another value Then it is quarantined (VR-008b) and the original stays", () => {
    const read = reader();
    read([ORIGINAL]);
    const again = read(["SYN-1,2030-01-07 18:10,,4.9"]);
    expect(again.raw_records.map((r) => [r.state, r.rule_id])).toEqual([["quarantined", "VR-008b"]]);
    expect(again.conflicts.map((c) => [c.value, c.source_event_id]), "the ids keep the stamp as sent").toEqual([[4.9, "BENCH-X|2030-01-07 18:10|SYN-1|glucose"]]);
  });

  it("Given a stamp one second later Then it is another row and loads", () => {
    const read = reader();
    read([ORIGINAL]);
    expect(read(["SYN-1,2030-01-07 18:10:01,2030-01-07 18:10:01,4.0"]).raw_records.map((r) => r.state)).toEqual(["loaded"]);
  });

  it("Given stamps with no reading (date order unknown) Then they are compared as text: the same text is a no-op, another spelling is not", () => {
    const read = reader({ ...ANALYZER, date_order: "unknown", date_separator: "/" });
    read(["SYN-1,07/01/2030 18:10:00,,4.0"]);
    expect(read(["SYN-1,07/01/2030 18:10:00,,4.0"]).raw_records.map((r) => r.state)).toEqual(["no_op"]);
    expect(read(["SYN-1,7/1/2030 18:10,,4.0"]).raw_records.map((r) => [r.state, r.rule_id])).toEqual([["quarantined", "VR-024"]]);
  });

  it.each<[string, string, string, string[]]>([
    ["an instant with another offset", "controller_iso_entry.json", "2030-01-07T09:00:00+00:00", ["2030-01-07T09:00:00Z", "2030-01-07T18:00:00+09:00"]],
    ["a local stamp spelled another way", "controller_local_entry.json", "2030-01-08 08:30:00", ["2030-01-08 8:30", "2030-1-8 08:30:00"]],
  ])("Given a tag row again as %s Then it is a no-op", (_how, name, stamp, spellings) => {
    const entry = entryOf<ControllerEntry>(name);
    const store = newStore();
    const read = (text: string, n: number) => parseControllerFile(`${entry.banner}\nTime,Vessel,Point,Reading,Status\n${text},U01,pH.PV,7.00,good\n`, {
      entry, file_name: `${entry.logs[0]?.file_prefix}_again.csv`, raw_file_id: `CF${n}`, received_at: 172800, anchor_epoch_s: anchorEpoch("2030-01-07"), flags: { ingest_idempotency: true }, store,
    });
    expect(read(stamp, 1).raw_records.map((r) => r.state)).toEqual(["loaded"]);
    expect(spellings.map((s, i) => read(s, i + 2).raw_records.map((r) => [r.state, r.rule_id]))).toEqual(spellings.map(() => [["no_op", "VR-008"]]));
  });
});

describe("an unknown column is named", () => {
  it("Given two columns the entry does not know Then each finding names one, and the row is judged as before", () => {
    const out = reader()(["SYN-1,2030-01-07 18:10:00,,4.0,0.8,x"], `${HEADER},lac,Remark`);
    expect(out.findings.map((f) => [f.rule, f.target, f.column])).toEqual([["VR-023", "file:RF1", "lac"], ["VR-023", "file:RF1", "Remark"]]);
    expect(out.raw_records.map((r) => r.state)).toEqual(["loaded"]);
    expect(out.records.map((r) => r.payload.analyte)).toEqual(["glucose"]);
  });
});
