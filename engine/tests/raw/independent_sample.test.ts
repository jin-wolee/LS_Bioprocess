import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { anchorEpoch } from "../../src/calendar.ts";
import type { AdapterEntry } from "../../src/ingest/adapters/entry.ts";
import type { ParseOutput } from "../../src/ingest/canonical.ts";
import type { ControllerEntry } from "../../src/ingest/controller_entry.ts";
import { parseControllerFile } from "../../src/ingest/controller_parse.ts";
import type { ControllerParseOutput } from "../../src/ingest/controller_parse.ts";
import { parseFile } from "../../src/ingest/parse.ts";
import { newStore } from "../../src/ingest/store.ts";
import { ROOT } from "../support/paths.ts";

// The file reader (engine/src/ingest/) against tables that no code of the engine wrote: tests/fixtures/raw/independent_sample/, typed by hand, synthetic, with column names of
// their own. expected.json holds the outcome and reason of every data row, typed from docs/design/.
// Scope: file parsing and time handling only. No recorder, rule stage or metric runs here, and nothing is said about a real instrument or plant.

const DIR = join(ROOT, "tests", "fixtures", "raw", "independent_sample");
const text = (name: string): string => readFileSync(join(DIR, name), "utf8");
const json = <T>(name: string): T => JSON.parse(text(name)) as T;

type Want = { row: string; parse: number; line: number; outcome: string; basis: string[] } & Record<string, unknown>;
interface Pass {
  id: string;
  entry: string;
  entry_override?: Record<string, unknown>;
  flags?: { ingest_idempotency?: boolean; append_only_versions?: boolean };
  files: string[];
  unknown_columns?: number[];
  rows: Want[];
}
const sample = json<{ anchor: string; received_at: number; passes: Pass[] }>("expected.json");

type Output = ParseOutput | ControllerParseOutput;

/**
 * Where the reader and the expectation disagree and the design text supports the expectation (found on the first run, 2026-12-23; engine/src/ingest/ is not changed here).
 * Keyed by pass and row ("rows" is the one-raw_record-per-line test of the pass). Each stays it.fails until the reader changes.
 */
const SWALLOWED = "F1: a first data row with a blank sample id and a blank stamp is taken for the units row (parse.ts); it leaves no raw_record and its values become the unit texts";
const DISAGREES: Record<string, string> = {
  "first_row_blank/rows": SWALLOWED,
  "first_row_blank/a16": SWALLOWED,
  "first_row_blank/a17": SWALLOWED,
  "one_instant_two_formats/a32": "F2: a reanalysis is told by the stamp text, not the instant (row.ts), so 18:30 and 18:30:00 make a version 2 with no version 1",
};
const check = (key: string) => (key in DISAGREES ? it.fails : it);
const why = (key: string): string => (key in DISAGREES ? ` [reader disagrees, ${DISAGREES[key]}]` : "");

/** Parse the files of a pass in order into one store (raw_file_id RF1, RF2, ...). */
const read = (pass: Pass): Output[] => {
  const entry = { ...json<AdapterEntry | ControllerEntry>(pass.entry), ...pass.entry_override } as AdapterEntry | ControllerEntry;
  const store = newStore();
  return pass.files.map((file_name, i) => {
    const ctx = { file_name, raw_file_id: `RF${i + 1}`, received_at: sample.received_at, anchor_epoch_s: anchorEpoch(sample.anchor), store };
    const flags = { ingest_idempotency: true, append_only_versions: true, ...pass.flags };
    return entry.device_class === "analyzer" ? parseFile(text(file_name), { ...ctx, entry, flags }) : parseControllerFile(text(file_name), { ...ctx, entry, flags });
  });
};

/** The row id of a line of a file: one id per line, whichever pass states it. */
const rowId = (file: string, line: number): string | undefined => sample.passes.flatMap((p) => p.rows.filter((r) => p.files[r.parse] === file && r.line === line))[0]?.row;

/** The data lines of a file: every non-blank line under the label line and the header (line numbers from 1). */
const dataLines = (file: string): number[] => text(file).split("\n").flatMap((line, i) => (i >= 2 && line.trim() !== "" ? [i + 1] : []));

const same = <T>(values: T[]): T | T[] => (new Set(values).size === 1 ? (values[0] as T) : values);

/** What the reader did with one row, under the names expected.json uses. Only the keys the expectation states are compared, plus any reason or record it does not state. */
const observed = (pass: Pass, outputs: Output[], want: Want): Record<string, unknown> => {
  const out = outputs[want.parse] as Output;
  const raw = out.raw_records.find((r) => r.line_no === want.line);
  const rejectedFile = out.raw_file.state === "rejected";
  const errors = out.parse_errors.filter((e) => e.line_no === (rejectedFile ? null : want.line));
  const names: Record<string, string> = { loaded: "accepted", no_op: "duplicate" };
  const got: Record<string, unknown> = { outcome: rejectedFile ? "file_rejected" : raw === undefined ? "no_raw_record" : (names[raw.state] ?? raw.state) };

  const rule = rejectedFile ? errors[0]?.rule_id : raw?.rule_id;
  if (rule) got.rule = rule;
  if (errors.length > 1) got.parse_errors = errors.length;
  if (errors[0] && "code" in want) Object.assign(got, { code: errors[0].code, column: errors[0].column_role });

  const results = out.records.filter((r) => r.envelope.raw_ref.line_no === want.line);
  const tags = "historian" in out ? out.historian.filter((r) => r.envelope.raw_ref.line_no === want.line) : [];
  if ("values" in want && results.length > 0) {
    const older = results.map((r) => {
      if (r.payload.supersedes === null) return null;
      const [rf, line] = r.payload.supersedes.split(":") as [string, string];
      return rowId(pass.files[Number(rf.slice(2)) - 1] as string, Number(line)) ?? r.payload.supersedes;
    });
    Object.assign(got, {
      sample_id: same(results.map((r) => r.payload.sample_id)),
      values: Object.fromEntries(results.map((r) => [r.payload.analyte, r.payload.value])),
      measured_at: same(results.map((r) => r.payload.measured_at)),
      version: same(results.map((r) => r.payload.version)),
      supersedes: same(older),
    });
    if ("event_time" in want) got.event_time = same(results.map((r) => r.envelope.event_time));
  } else if ("tag" in want && tags.length === 1) {
    const p = (tags[0] as (typeof tags)[number]).payload;
    Object.assign(got, { tag: p.tag, ts: p.ts, value: p.value });
  } else if (results.length + tags.length > 0 && got.outcome !== "quarantined") got.unexpected_records = results.length + tags.length;
  return got;
};

/** Whether the reason of a row that was not simply accepted can be found from its line: the dead letter, the conflict list, or the finding on its source event or record. */
const traced = (out: Output, want: Want): boolean => {
  if (want.outcome === "file_rejected") return out.parse_errors.some((e) => e.line_no === null && e.reason !== "");
  const raw = out.raw_records.find((r) => r.line_no === want.line);
  if (raw === undefined) return false;
  if (raw.state === "rejected") return out.parse_errors.some((e) => e.line_no === want.line && e.reason !== "");
  const onEvent = out.findings.some((f) => f.rule === raw.rule_id && f.target === `source_event:${raw.source_event_id}`);
  if (onEvent) return true;
  if ("conflicts" in out && out.conflicts.some((c) => c.raw_ref.line_no === want.line)) return raw.rule_id === "VR-008b";
  return out.records.some((r) => r.envelope.raw_ref.line_no === want.line && r.findings.some((f) => f.rule === raw.rule_id));
};

describe("the independent sample is complete", () => {
  it("Given the CSV files of the sample Then every data row has an expected outcome in some pass and no file is left out", () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith(".csv")).sort();
    for (const file of files) {
      const lines = sample.passes.flatMap((p) => p.rows.filter((r) => p.files[r.parse] === file).map((r) => r.line));
      expect([...new Set(lines)].sort((a, b) => a - b), file).toEqual(dataLines(file));
    }
  });
});

describe.each(sample.passes)("independent sample, pass $id", (pass) => {
  const outputs = read(pass);

  check(`${pass.id}/rows`)(`Given the files When they are read Then every data row of a parsed file is one raw_record, and a rejected file counts every row and keeps none${why(`${pass.id}/rows`)}`, () => {
    pass.files.forEach((file, i) => {
      const out = outputs[i] as Output;
      if (out.raw_file.state === "rejected") expect([out.raw_records.length, out.raw_file.row_count], file).toEqual([0, dataLines(file).length]);
      else expect(out.raw_records.map((r) => r.line_no), file).toEqual(dataLines(file));
    });
  });

  if (pass.unknown_columns) {
    it("Given a column the entry does not name When the file is read Then it is an information finding on the file", () => {
      const counted = outputs.map((o) => o.findings.filter((f) => f.rule === "VR-023" && f.severity === "info" && f.target.startsWith("file:")).length);
      expect(counted).toEqual(pass.unknown_columns);
    });
  }

  for (const want of pass.rows) {
    const { row, parse, line } = want;
    const expected = Object.fromEntries(Object.entries(want).filter(([name]) => !["row", "parse", "line", "basis"].includes(name)));
    const key = `${pass.id}/${row}`;
    check(key)(`Given row ${row} (file ${parse + 1}, line ${line}) When it is read Then it is ${want.outcome}${why(key)}`, () => {
      expect(observed(pass, outputs, want)).toEqual(expected);
      if (want.outcome !== "accepted") expect(traced(outputs[parse] as Output, want), "the reason is found from the line").toBe(true);
    });
  }
});
