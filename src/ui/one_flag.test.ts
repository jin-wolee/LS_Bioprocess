import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { readyOf } from "../../engine/src/experiments/assembly/lab/ready.ts";
import { labData } from "../../engine/tests/support/lab_data.ts";
import { readJson } from "../../engine/tests/support/paths.ts";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import type { Response, ResultFooter } from "../protocol.ts";
import { LAB_DATA } from "../worker/data.ts";
import { createWorker } from "../worker/worker.ts";
import { fromQuery, runRequest } from "./form.ts";
import { OneFlagQuestion } from "./OneFlag.tsx";
import { ONE_FLAG, QUESTIONS, answerOf, oneFlagCancel, oneFlagLink, oneFlagRequest } from "./one_flag.ts";
import type { Answer, QuestionId } from "./one_flag.ts";
import type { ReportRow } from "./results_view.ts";
import { initial, reduce } from "./state.ts";
import type { ReadyInfo, State } from "./state.ts";

// A3 (docs/design/lab_ui.md section 26): the card on Home asks the Worker for exactly one run and reads three questions off its report. The run spec is typed here by hand from the brief (the
// seeds from the experiment's file, not from the code under test); the rows are read from the report as they are (identity, so no number is computed on the page); the order of the records is the
// run spec's whatever the values; the card's run has a state of its own, so no message about it reaches Results and none about Results reaches it. The real Worker and the real reducer run once.
// Section 28 (the review of 2026-12-15) is read on reports typed by hand: what a reader of each language meets in a column, without a DOM (the language is fixed by replacing the context hook).

const page = vi.hoisted(() => ({ lang: "en" as "en" | "ko" }));
vi.mock("preact/hooks", async (importOriginal) => ({ ...(await importOriginal<typeof import("preact/hooks")>()), useContext: () => page.lang }));

type Report = ExperimentReport;
const data = labData();
const READY = readyOf(data) as unknown as ReadyInfo;
const SEEDS = (readJson<{ seeds: number[] }>("data", "scenarios", "experiments", "experiment1.json").seeds).slice(0, 20);
const ORDER = ["c_context", "c_context_minus_two_clocks"];
const ID = 7;

describe("the run spec of the card", () => {
  it("Given the lab's own ready When the card asks Then the request is exactly: the scenario of the feed in the gap, C and C without two_clocks in that order, the first 20 seeds, nothing else", () => {
    expect(oneFlagRequest(READY, ID)).toStrictEqual({ type: "run", id: ID, spec: { schema_version: "1", scenario: "sc03_feed_in_gap", settings: {}, architectures: ORDER, seeds: SEEDS } });
    expect(SEEDS).toHaveLength(20);
    expect(ONE_FLAG).toStrictEqual({ scenario: "sc03_feed_in_gap", preset: "c_context", ablation: "c_context_minus_two_clocks" });
  });

  it("Given the data of the public build (the bundle the Worker ships, no local flag) Then the same request is possible: the scenario and both records are in its ready", () => {
    const publicReady = readyOf(LAB_DATA as never) as unknown as ReadyInfo;
    expect(oneFlagRequest(publicReady, ID)).toStrictEqual(oneFlagRequest(READY, ID));
  });

  it("Given a build that offers no such ablation or no such scenario Then the card has no request and no link, and does not guess one", () => {
    expect(oneFlagRequest({ ...READY, presets: READY.presets.filter((p) => p.id !== ORDER[1]) }, ID)).toBeNull();
    expect(oneFlagLink({ ...READY, presets: READY.presets.filter((p) => p.id !== ORDER[1]) })).toBeNull();
    expect(oneFlagRequest({ ...READY, scenarios: READY.scenarios.filter((s) => s.id !== "sc03_feed_in_gap") }, ID)).toBeNull();
  });

  it("Given the link of the card Then it opens Setup with the settings of this run filled, and that form makes the very request the card makes", () => {
    const link = oneFlagLink(READY) as string;
    expect(link.startsWith("#/setup?")).toBe(true);
    const query = new URLSearchParams(link.slice("#/setup?".length));
    expect(query.get("scenario")).toBe("sc03_feed_in_gap");
    expect(query.get("arch")).toBe(ORDER.join(","));
    expect(query.get("seeds")).toBe(SEEDS.join(","));
    expect(runRequest(fromQuery(link.slice("#/setup?".length), READY).form, READY, ID)).toStrictEqual(oneFlagRequest(READY, ID));
  });
});

describe("the three questions", () => {
  it("Given the table of questions Then it names the metrics of the brief, in this order, and no `exact_reconstruction`", () => {
    expect(QUESTIONS.map((q) => q.id)).toEqual(["mismatch", "detection", "cost"]);
    expect(QUESTIONS.flatMap((q) => ("metrics" in q ? q.metrics : []))).toEqual(["alignment_error.context_mismatch", "alignment_error.joined", "hold_limit.rejected", "hold_limit.availability_limit_lifted", "availability.available"]);
    expect(QUESTIONS.find((q) => q.id === "detection")).toMatchObject({ type: "feed_in_gap" });
    expect(JSON.stringify(QUESTIONS)).not.toContain("exact_reconstruction");
  });
});

describe("the answer, through the real Worker and the real reducer (20 seeds, once)", () => {
  let state: State;
  let report: Report;
  let posted: Response[];

  beforeAll(async () => {
    posted = [];
    const w = createWorker((m) => posted.push(structuredClone(m)), { data, now: () => performance.now(), fetchReference: async () => undefined });
    state = reduce({ ...initial, ready: READY }, { type: "one_flag_started", id: ID });
    await w.onMessage(oneFlagRequest(READY, ID));
    for (const m of posted) state = reduce(state, m);
    report = state.oneFlag.result?.report as Report;
  }, 180_000);

  it("Given the run Then the card holds the report and its footer, and nothing of Results or Home was touched", () => {
    expect(state.oneFlag.running).toBeNull();
    expect(state.oneFlag.progress).toBeNull();
    expect(state.oneFlag.problem).toBeNull();
    expect(state.oneFlag.result?.footer).toMatchObject({ kind: "simulation_result", scenario: "sc03_feed_in_gap", seeds: SEEDS, architectures: ORDER });
    expect(report.architectures.map((b) => [b.id, b.role, b.ablated_flag, b.n_seeds])).toEqual([["c_context", "preset", null, 20], ["c_context_minus_two_clocks", "ablation", "two_clocks", 20]]);
    expect(report.meets_min_seeds).toBe(true);
    expect(state.results).toBeNull();
    expect(state.home).toBeNull();
    expect(state.problem).toBeNull();
    expect(state.running).toBeNull();
    expect(posted.filter((m) => m.type === "progress")).toHaveLength(20);
  });

  it("Given the answer Then each question has the records in the order of the run spec and its rows are the report's own rows (identical objects: no number is computed on the page)", () => {
    const answers = answerOf(report, ORDER);
    expect(answers.map((a) => a.id)).toEqual(["mismatch", "detection", "cost"]);
    const rowOf = (id: string, metric: string) => report.architectures.find((b) => b.id === id)?.rows.find((r) => r.metric === metric);
    for (const a of answers) expect(a.columns.map((c) => c.block.id), a.id).toEqual(ORDER);
    for (const id of ORDER) {
      const at = (q: string) => answers.find((a) => a.id === q)?.columns.find((c) => c.block.id === id);
      expect(at("mismatch")?.rows[0]).toBe(rowOf(id, "alignment_error.context_mismatch"));
      expect(at("mismatch")?.rows[1]).toBe(rowOf(id, "alignment_error.joined"));
      expect(at("cost")?.rows[0]).toBe(rowOf(id, "hold_limit.rejected"));
      expect(at("cost")?.rows[1]).toBe(rowOf(id, "hold_limit.availability_limit_lifted"));
      expect(at("cost")?.rows[2]).toBe(rowOf(id, "availability.available"));
      const group = at("detection")?.group;
      expect(group?.type).toBe("feed_in_gap");
      for (const field of ["recall", "precision", "false_alarm", "realised"] as const) expect(group?.[field]).toBe(rowOf(id, `detection.by_type.feed_in_gap.${field}`));
      expect(at("detection")?.rows).toEqual([]);
    }
  });

  it("Given the record without the draw time Then the hold-time rule and the detection of the feed in the gap are `not_evaluable` with the engine's reason, never a zero (VR-010 needs both times)", () => {
    const ablation = answerOf(report, ORDER).map((a) => a.columns[1]);
    expect(ablation[0]?.rows[0]?.status).toBe("reported");
    expect(ablation[1]?.group?.recall?.status).toBe("not_evaluable");
    expect(ablation[1]?.group?.recall?.median).toBeNull();
    expect(ablation[1]?.group?.recall?.reason).toContain("two_clocks off");
    for (const row of ablation[2]?.rows.slice(0, 2) ?? []) expect([row?.status, row?.median], row?.metric).toEqual(["not_evaluable", null]);
    expect(ablation[2]?.rows[2]?.status).toBe("reported");
  });

  it("Given a report whose blocks come in the other order, or whose values are swapped either way Then the records still stand in the order of the run spec", () => {
    const variants: Report[] = [];
    const reversed = structuredClone(report);
    reversed.architectures.reverse();
    variants.push(reversed);
    for (const high of ORDER) {
      const v = structuredClone(report);
      for (const b of v.architectures) for (const r of b.rows) if (r.status === "reported") { const x = b.id === high ? 1 : 0; r.median = x; r.lo = x; r.hi = x; }
      variants.push(v);
    }
    for (const v of variants) for (const a of answerOf(v, ORDER)) expect(a.columns.map((c) => c.block.id), a.id).toEqual(ORDER);
    expect(answerOf(reversed, [...ORDER].reverse())[0]?.columns.map((c) => c.block.id), "the order given is the order kept").toEqual([...ORDER].reverse());
  });

  it("Given a report with no row of a metric Then the column says so with a null and invents no figure", () => {
    const thin = structuredClone(report);
    for (const b of thin.architectures) b.rows = b.rows.filter((r) => r.metric !== "hold_limit.rejected");
    expect(answerOf(thin, ORDER).find((a) => a.id === "cost")?.columns.map((c) => c.rows)).toEqual([[null, expect.anything(), expect.anything()], [null, expect.anything(), expect.anything()]]);
  });
});

// ---------- reports typed by hand (lab_ui.md section 28) ----------
const reported = (metric: string, value: number): ReportRow => ({ metric, status: "reported", n_seeds: 20, n_defined: 20, median: value, lo: value, hi: value, denominator: "all analysis requests", den: { min: 8, median: 8, max: 8 }, reason: null });
const absent = (metric: string, status: "none_occurred" | "not_evaluable", reason: string): ReportRow => ({ metric, status, n_seeds: 20, n_defined: 0, median: null, lo: null, hi: null, denominator: null, den: null, reason });
const handReport = (context: ReportRow[], without: ReportRow[]): Report =>
  ({ architectures: [{ id: ORDER[0], role: "preset", ablated_flag: null, rows: context }, { id: ORDER[1], role: "ablation", ablated_flag: "two_clocks", rows: without }] }) as unknown as Report;

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}
interface El {
  tag: string;
  props: Record<string, unknown>;
  children: (El | string)[];
}
/** The elements a tree draws: every function component is called (the only hook on the way is the language). */
const expand = (node: unknown): (El | string)[] => {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(expand);
  const v = node as VNode;
  if (typeof v.type === "function") return expand((v.type as (props: Record<string, unknown>) => unknown)(v.props));
  return [{ tag: String(v.type), props: v.props, children: expand(v.props.children) }];
};
const all = (node: El | string, is: (e: El) => boolean): El[] => (typeof node === "string" ? [] : [...(is(node) ? [node] : []), ...node.children.flatMap((c) => all(c, is))]);
const textOf = (node: El | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));
const draw = (report: Report, id: QuestionId, lang: "en" | "ko"): El => {
  page.lang = lang;
  const answer = answerOf(report, ORDER).find((a) => a.id === id) as Answer;
  return expand(OneFlagQuestion({ answer, blocks: report.architectures, ready: READY }))[0] as El;
};
const columnOf = (tree: El, record: string): El => all(tree, (e) => e.props["data-architecture"] === record)[0] as El;
/** The figures of one column: what each is, its status, what stands in bold (the median, or the word of the status) and the whole value line. */
const figuresOf = (column: El) =>
  all(column, (e) => e.props.class === "figure").map((f) => {
    const value = all(f, (e) => e.props.class === "figure-value")[0] as El;
    return { metric: String(f.props["data-metric"]), status: String(f.props["data-status"]), bold: textOf(all(value, (e) => e.tag === "strong")[0] as El), value: textOf(value) };
  });
const notesOf = (tree: El | string, note: string): El[] => all(tree, (e) => e.props["data-note"] === note);
const NOT_STORED = "VR-010: sampled_at is not stored (two_clocks off)";

describe("the third question keeps storing the draw time and applying the hold-time rule apart", () => {
  const rows = ["hold_limit.rejected", "hold_limit.availability_limit_lifted", "availability.available"];
  const report = handReport(
    [reported("hold_limit.rejected", 0.25), reported("hold_limit.availability_limit_lifted", 0.75), reported("availability.available", 0.5)],
    [absent("hold_limit.rejected", "not_evaluable", NOT_STORED), absent("hold_limit.availability_limit_lifted", "not_evaluable", NOT_STORED), reported("availability.available", 0.375)],
  );

  it("Given the table of questions Then the third reads the share rejected, availability with the limit lifted and availability with the rule applied, in this order", () => {
    expect(QUESTIONS.find((q) => q.id === "cost")).toMatchObject({ metrics: rows });
  });

  it("Given a report typed by hand Then the three availability figures stand under the right records: measurement time only, both times with the rule lifted, both times with the rule applied", () => {
    const tree = draw(report, "cost", "en");
    const figure = (record: string, metric: string) => figuresOf(columnOf(tree, record)).find((f) => f.metric === metric);
    for (const record of ORDER) expect(figuresOf(columnOf(tree, record)).map((f) => f.metric), record).toEqual(rows);
    expect(figure(ORDER[1] as string, "availability.available")).toMatchObject({ status: "reported", bold: "0.375" });
    expect(figure(ORDER[0] as string, "hold_limit.availability_limit_lifted")).toMatchObject({ status: "reported", bold: "0.75" });
    expect(figure(ORDER[0] as string, "availability.available")).toMatchObject({ status: "reported", bold: "0.5" });
  });

  it("Given the record that does not store the draw time Then its hold-time rows say not evaluable with the reason in both languages and hold no figure, never a zero", () => {
    for (const [lang, word] of [["en", "not evaluable"], ["ko", "평가 불가"]] as const) {
      const tree = draw(report, "cost", lang);
      const held = figuresOf(columnOf(tree, ORDER[1] as string)).slice(0, 2);
      expect(held.map((f) => [f.status, f.bold])).toEqual([["not_evaluable", word], ["not_evaluable", word]]);
      for (const f of held) {
        expect(f.value).toContain(NOT_STORED);
        expect(f.value.replace(NOT_STORED, "")).not.toMatch(/\d/);
      }
      expect(notesOf(columnOf(tree, ORDER[1] as string), "hold-limit-cannot")).toHaveLength(1);
      expect(notesOf(columnOf(tree, ORDER[0] as string), "hold-limit-cannot")).toHaveLength(0);
    }
  });

  it("Given the texts of the third question Then the title asks what applying the rule changes and the note says which record each availability figure is of, lifted or applied", () => {
    expect([en["oneflag.q.cost"], ko["oneflag.q.cost"]]).toEqual(["How does applying the hold-time rule change availability within the deadline?", "보관 시간 규칙을 적용하면 기한 내 가용성이 어떻게 달라집니까?"]);
    for (const said of [/record C\b/i, /limit lifted/, /rule applied/, /draw time is not stored/, /cannot be evaluated/]) expect(en["oneflag.cost.note"]).toMatch(said);
    for (const said of [/C 기록/, /한도를 해제/, /규칙을 적용/, /채취 시각을 저장하지 않는/, /평가할 수 없/]) expect(ko["oneflag.cost.note"]).toMatch(said);
  });
});

describe("the first question shows the joined share beside the mismatch", () => {
  const rows = ["alignment_error.context_mismatch", "alignment_error.joined"];
  const report = handReport(
    [reported("alignment_error.context_mismatch", 0), reported("alignment_error.joined", 0.875)],
    [reported("alignment_error.context_mismatch", 0.125), reported("alignment_error.joined", 1)],
  );

  it("Given the table of questions Then the first reads the mismatch share and the joined share", () => {
    expect(QUESTIONS.find((q) => q.id === "mismatch")).toMatchObject({ metrics: rows });
  });

  it("Given a joined share below one and a mismatch of zero Then both figures are shown, the zero as a zero, in both languages", () => {
    for (const lang of ["en", "ko"] as const) {
      const figures = figuresOf(columnOf(draw(report, "mismatch", lang), ORDER[0] as string));
      expect(figures.map((f) => [f.metric, f.status, f.bold])).toEqual([[rows[0], "reported", "0"], [rows[1], "reported", "0.875"]]);
    }
  });

  it("Given the note Then it says both shares are over all requests, that a request that could not be joined is not counted as a mismatch, and to read the two together", () => {
    for (const said of [/all requests/, /could not be joined is not counted as a mismatch/, /read the two together/]) expect(en["oneflag.q.mismatch.note"]).toMatch(said);
    for (const said of [/전체 요청/, /결합되지 못한 요청은 어긋남으로 세지 않/, /함께 읽/]) expect(ko["oneflag.q.mismatch.note"]).toMatch(said);
  });
});

describe("the second question says what the record alone can be checked for, with the detection group in a closed fold", () => {
  const FIELDS = ["recall", "precision", "false_alarm", "realised"].map((f) => `detection.by_type.feed_in_gap.${f}`);
  const NONE_OCCURRED = "the denominator is zero in every seed: undefined, not 0 and not 1";
  /** Both records with the group of the feed in the gap: the three rates as `rate` makes them, the realised opportunities a count. */
  const group = (rate: (metric: string) => ReportRow, realised: number) => {
    const rows = [...FIELDS.slice(0, 3).map(rate), reported(FIELDS[3] as string, realised)];
    return handReport(rows, rows);
  };
  const zero = group((m) => reported(m, 0), 5);
  const none = group((m) => absent(m, "none_occurred", NONE_OCCURRED), 0);
  const cannot = group((m) => absent(m, "not_evaluable", NOT_STORED), 5);
  /** The recall, the precision and the false-alarm rate of the first record as shown (three, or the loops below would check nothing). */
  const rates = (report: Report, lang: "en" | "ko") => {
    const shown = figuresOf(columnOf(draw(report, "detection", lang), ORDER[0] as string)).slice(0, 3);
    expect(shown.map((f) => f.metric)).toEqual(FIELDS.slice(0, 3));
    return shown;
  };
  const words = { en, ko };

  it("Given a rate that is an actual zero Then it is a figure that reads zero, not a status in words, in both languages", () => {
    for (const lang of ["en", "ko"] as const) {
      for (const f of rates(zero, lang)) {
        expect([f.status, f.bold], `${lang} ${f.metric}`).toEqual(["reported", "0"]);
        expect(f.value).toContain(words[lang]["results.fig.median"]);
      }
    }
  });

  it("Given no opportunity occurred Then each rate says so with the reason and shows no median, in both languages", () => {
    for (const lang of ["en", "ko"] as const) {
      for (const f of rates(none, lang)) {
        expect([f.status, f.bold], `${lang} ${f.metric}`).toEqual(["none_occurred", words[lang]["status.none_occurred"]]);
        expect(f.value).toContain(NONE_OCCURRED);
        expect(f.value).not.toContain(words[lang]["results.fig.median"]);
      }
      expect(figuresOf(columnOf(draw(none, "detection", lang), ORDER[0] as string))[3], "the count of none is a zero").toMatchObject({ status: "reported", bold: "0" });
    }
  });

  it("Given no check could run Then each rate says not evaluable with the reason and shows no figure, in both languages", () => {
    for (const lang of ["en", "ko"] as const) {
      for (const f of rates(cannot, lang)) {
        expect([f.status, f.bold], `${lang} ${f.metric}`).toEqual(["not_evaluable", words[lang]["status.not_evaluable"]]);
        expect(f.value).toContain(NOT_STORED);
        expect(f.value).not.toContain(words[lang]["results.fig.median"]);
      }
    }
  });

  it("Given the three reports Then a reader of either language can tell the three apart", () => {
    for (const lang of ["en", "ko"] as const) expect(new Set([zero, none, cannot].map((r) => rates(r, lang)[0]?.bold)).size, lang).toBe(3);
  });

  it("Given the answer Then the group of both records is whole inside one fold that is closed, opened by its summary, and the note stands outside it", () => {
    const tree = draw(zero, "detection", "en");
    const folds = all(tree, (e) => e.tag === "details");
    expect(folds).toHaveLength(1);
    const fold = folds[0] as El;
    expect(fold.props.open).toBeFalsy();
    const first = fold.children[0] as El;
    expect([first.tag, textOf(first)]).toEqual(["summary", en["results.group.detection"]]);
    for (const record of ORDER) expect(figuresOf(columnOf(fold, record)).map((f) => f.metric), record).toEqual(FIELDS);
    expect(figuresOf(tree)).toHaveLength(figuresOf(fold).length);
    const note = (node: El) => all(node, (e) => e.props["data-i18n"] === "oneflag.q.detection.note");
    expect([note(tree).length, note(fold).length]).toEqual([1, 0]);
    for (const other of ["mismatch", "cost"] as const) expect(all(draw(zero, other, "en"), (e) => e.tag === "details"), other).toHaveLength(0);
  });

  it("Given the texts Then the title asks what the record alone allows, and the note keeps preventing and checking apart", () => {
    expect([en["oneflag.q.detection"], ko["oneflag.q.detection"]]).toEqual(["What can be checked from the record alone?", "기록만으로 무엇을 검사할 수 있습니까?"]);
    for (const said of [/With both times stored this mis-join does not arise/, /Without the draw time the hold-time check cannot run/, /checks how long a sample waited, not the join/]) expect(en["oneflag.q.detection.note"]).toMatch(said);
    for (const said of [/두 시각을 모두 저장하면 이 잘못된 결합은 생기지 않습니다/, /채취 시각이 없으면 보관 시간 검사는 작동할 수 없습니다/, /결합을 검사하지는 않습니다/]) expect(ko["oneflag.q.detection.note"]).toMatch(said);
  });
});

describe("the state of the card is its own", () => {
  const request = oneFlagRequest(READY, ID);
  const footer: ResultFooter = { kind: "simulation_result", scenario: "sc03_feed_in_gap", seeds: [1], engine_version: "9.9.9", architectures: ORDER, inputs: [], check: "identical" };
  const started = reduce({ ...initial, ready: READY }, { type: "one_flag_started", id: ID });

  it("Given a run in flight Then the id is kept, and the card's progress is its own", () => {
    expect(request?.id).toBe(ID);
    expect(started.oneFlag).toMatchObject({ running: ID, progress: null, result: null, problem: null });
    const next = reduce(started, { type: "progress", id: ID, done: 3, total: 20 });
    expect(next.oneFlag.progress).toEqual({ id: ID, done: 3, total: 20 });
    expect(next.progress).toBeNull();
  });

  it("Given a result, a progress or an error for another id (Results' own run) Then it is Results' and the card is untouched", () => {
    const withResults = reduce(started, { type: "run_started", id: 9 });
    expect(withResults.oneFlag).toEqual(started.oneFlag);
    const progress = reduce(withResults, { type: "progress", id: 9, done: 1, total: 2 });
    expect(progress.progress).toEqual({ id: 9, done: 1, total: 2 });
    expect(progress.oneFlag).toEqual(started.oneFlag);
    const failed = reduce(progress, { type: "error", id: 9, code: "engine_error", message: "x" });
    expect(failed.problem?.code).toBe("engine_error");
    expect(failed.oneFlag).toEqual(started.oneFlag);
    expect(failed.running).toBeNull();
  });

  it("Given an error or a result of the card's id Then it is the card's and Results, Home and the shared problem are untouched", () => {
    const failed = reduce(started, { type: "error", id: ID, code: "cancelled", message: "the run was cancelled after 1 of 20 seeds" });
    expect(failed.oneFlag).toMatchObject({ running: null, progress: null, result: null, problem: { id: ID, code: "cancelled" } });
    expect(failed.problem).toBeNull();
    const answered = reduce({ ...started, results: { id: 3, footer } }, { type: "result", id: ID, report: {} as Report, footer });
    expect(answered.oneFlag.result?.id).toBe(ID);
    expect(answered.results?.id).toBe(3);
    expect(answered.home).toBeNull();
  });

  it("Given a run of Setup after the card's answer Then the answer stays; and a new card run clears it", () => {
    const answered = reduce(started, { type: "result", id: ID, report: {} as Report, footer });
    expect(reduce(answered, { type: "run_started", id: 12 }).oneFlag.result?.id).toBe(ID);
    expect(reduce(answered, { type: "one_flag_started", id: 13 }).oneFlag).toMatchObject({ running: 13, result: null, problem: null });
  });

  it("Given the Worker itself fails Then the card stops with the Worker's problem", () => {
    expect(reduce(started, { type: "worker_error", message: "boom" }).oneFlag).toMatchObject({ running: null, progress: null, problem: { id: null, code: "worker", message: "boom" } });
    expect(reduce(initial, { type: "worker_error", message: "boom" }).oneFlag.problem).toBeNull();
  });
});

describe("Cancel stops the card's run", () => {
  it("Given a run in flight Then Cancel is a cancel of the card's id, and with none in flight there is nothing to cancel", () => {
    const started = reduce({ ...initial, ready: READY }, { type: "one_flag_started", id: ID });
    expect(oneFlagCancel(started.oneFlag)).toStrictEqual({ type: "cancel", id: ID });
    expect(oneFlagCancel(initial.oneFlag)).toBeNull();
  });

  it("Given the run in the real Worker and a cancel asked at once Then it ends between two seeds in a cancelled problem and no result", async () => {
    const posted: Response[] = [];
    const w = createWorker((m) => posted.push(structuredClone(m)), { data, now: () => performance.now(), fetchReference: async () => undefined });
    let state = reduce({ ...initial, ready: READY }, { type: "one_flag_started", id: ID });
    const answered = w.onMessage(oneFlagRequest(READY, ID));
    await w.onMessage(oneFlagCancel(state.oneFlag));
    await answered;
    for (const m of posted) state = reduce(state, m);
    expect(state.oneFlag.running).toBeNull();
    expect(state.oneFlag.result).toBeNull();
    expect(state.oneFlag.problem?.code).toBe("cancelled");
    const done = /after (\d+) of 20 seeds/.exec(state.oneFlag.problem?.message ?? "");
    expect(done).not.toBeNull();
    expect(Number(done?.[1])).toBeLessThan(20);
    expect(state.problem).toBeNull();
  }, 60_000);
});
