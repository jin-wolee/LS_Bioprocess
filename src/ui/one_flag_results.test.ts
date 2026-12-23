import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ExperimentReport } from "../../engine/src/generated/experiment_report.schema";
import { readyOf } from "../../engine/src/experiments/assembly/lab/ready.ts";
import { labData } from "../../engine/tests/support/lab_data.ts";
import { en } from "../i18n/en.ts";
import { ko } from "../i18n/ko.ts";
import type { Request, Response, ResultFooter } from "../protocol.ts";
import { createWorker } from "../worker/worker.ts";
import { cardRuns } from "./card_runs.ts";
import { OneFlag } from "./OneFlag.tsx";
import { oneFlagLink } from "./one_flag.ts";
import { Report, Results } from "./Results.tsx";
import { parseHash } from "./route.ts";
import { initial, reduce } from "./state.ts";
import type { Action, ReadyInfo, ResultInfo, State } from "./state.ts";
import { all, expand, textOf } from "./vnode_tree.ts";

// The card's full results (docs/design/lab_ui.md section 30; the review of 2026-12-15): the card's link opens Results on the run the card holds, with no second run, and leaves Setup's last result
// as it is. The page's traffic with the Worker is what `cardRuns` and the Results callbacks send: every request is kept, and the real Worker and the real reducer answer it. That the App itself
// posts nothing on the way is read in a browser by the lab QA's `one_flag` (scripts/qa/qa_lab_oneflag.py). No DOM here; the language is fixed by replacing the context hook.

const page = vi.hoisted(() => ({ lang: "en" as "en" | "ko" }));
vi.mock("preact/hooks", async (importOriginal) => ({ ...(await importOriginal<typeof import("preact/hooks")>()), useContext: () => page.lang }));

const READY = readyOf(labData()) as unknown as ReadyInfo;
const CARD_HREF = "#/results?from=card";
const noop = (): void => undefined;

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}
const isVNode = (x: unknown): x is VNode => typeof x === "object" && x !== null && "type" in x && "props" in x;
/** The elements of a tree without calling any component: what a component is given is what the test reads. */
const walk = (node: unknown, found: VNode[] = []): VNode[] => {
  if (Array.isArray(node)) node.forEach((n) => walk(n, found));
  else if (isVNode(node)) {
    found.push(node);
    walk(node.props.children, found);
  }
  return found;
};
const named = (nodes: VNode[], name: string): VNode[] => nodes.filter((n) => typeof n.type === "function" && (n.type as { name?: string }).name === name);
const noted = (nodes: VNode[], note: string): VNode[] => nodes.filter((n) => n.props["data-note"] === note);

/** The page's half of the traffic with the real Worker behind it. Every request the page sends is kept; the Worker runs the first two seeds of a run (the page does not care which). */
const lab = () => {
  const sent: Request[] = [];
  const posted: Response[] = [];
  const waiting: (void | Promise<void>)[] = [];
  const worker = createWorker((m) => posted.push(structuredClone(m)), { data: labData(), now: () => performance.now(), fetchReference: async () => undefined });
  let state: State = { ...initial, ready: READY };
  let id = 2;
  const dispatch = (action: Action): void => {
    state = reduce(state, action);
  };
  const send = (request: Request): void => {
    sent.push(request);
    waiting.push(worker.onMessage(request.type === "run" ? { ...request, spec: { ...request.spec, seeds: request.spec.seeds.slice(0, 2) } } : request));
  };
  const answered = async (): Promise<void> => {
    await Promise.all(waiting.splice(0));
    for (const m of posted.splice(0)) dispatch(m);
  };
  return { sent, send, dispatch, answered, take: () => id++, state: () => state };
};
const runs = (sent: Request[]): Request[] => sent.filter((r) => r.type === "run");

/** Results as the App draws it for an address, with callbacks that say which was asked. */
const results = (state: State, query: string, asked: string[] = []) =>
  Results({ state, ready: READY, query, onCancel: () => asked.push("cancel setup"), onCancelCard: () => asked.push("cancel card"), onSharedHplc: () => asked.push("shared hplc") });
/** What the report block of an address is given: the footer, the report and the utilisation, or undefined when there is no report. */
const shown = (state: State, query: string) => {
  const report = named(walk(results(state, query)), "Report")[0];
  if (!report) return undefined;
  const nodes = walk(Report(report.props as { state: State; ready: ReadyInfo }));
  return { footer: named(nodes, "ResultBlock")[0]?.props.footer, report: named(nodes, "Comparison")[0]?.props.report, view: named(nodes, "Utilisation")[0]?.props.view };
};

const SETUP_FOOTER: ResultFooter = { kind: "simulation_result", scenario: "default", seeds: [1000], engine_version: "9.9.9", architectures: ["a_manual"], inputs: [], check: "identical" };
const SETUP_REPORT = { meets_min_seeds: true, min_seeds: 20, interval: "x", architectures: [] } as unknown as ExperimentReport;
/** A run of Setup that has ended, folded in as the page does it. */
const withSetupRun = (state: State, id = 90): State => [{ type: "run_started" as const, id }, { type: "result" as const, id, report: SETUP_REPORT, footer: SETUP_FOOTER }].reduce(reduce, state);

describe("the card's run and its full results (two seeds through the real Worker)", () => {
  let traffic: ReturnType<typeof lab>;
  let card: ResultInfo;

  beforeAll(async () => {
    traffic = lab();
    cardRuns({ send: traffic.send, state: traffic.state(), dispatch: traffic.dispatch, take: traffic.take }).runOneFlag();
    await traffic.answered();
    card = traffic.state().oneFlag.result as ResultInfo;
  }, 60_000);

  const linkOf = (id: string) => {
    page.lang = "en";
    return all(expand(OneFlag({ state: traffic.state(), onRun: noop, onCancel: noop })), (n) => n.props.id === id)[0];
  };

  it("Given the answer Then 'See all results for this run' points at Results on the card's run, and a second link, named for editing, at Setup with these settings", () => {
    const all_results = linkOf("one-flag-results");
    const edit = linkOf("one-flag-setup");
    expect([all_results?.tag, all_results?.props.href, all_results && textOf(all_results)]).toEqual(["a", CARD_HREF, en["oneflag.link"]]);
    expect([edit?.tag, edit?.props.href, edit && textOf(edit)]).toEqual(["a", oneFlagLink(READY), en["oneflag.edit"]]);
    expect([all_results?.props.onClick, edit?.props.onClick], "following a link is a change of the address and nothing else").toEqual([undefined, undefined]);
  });

  it("Given the reader follows the link Then Results holds the card's own footer, report and utilisation (the same objects) and the Worker has been sent no run after the card's", () => {
    const route = parseHash(String(linkOf("one-flag-results")?.props.href));
    expect(route).toEqual({ screen: "results", query: "from=card" });
    const drawn = shown(traffic.state(), route.query);
    expect(drawn?.footer).toBe(card.footer);
    expect(drawn?.report).toBe(card.report);
    expect(drawn?.view).toBe(card.utilisation);
    expect(card.footer.seeds).toHaveLength(2);
    expect(runs(traffic.sent), "the card's own run and no other").toHaveLength(1);
    expect(noted(walk(results(traffic.state(), route.query)), "card-run").map((n) => n.props.k)).toEqual(["results.card.note"]);
  });

  it("Given Setup has a result of its own Then opening the card's leaves it where it is, and #/results still shows Setup's", () => {
    const state = withSetupRun(traffic.state());
    const setup = state.results as ResultInfo;
    expect(state.oneFlag.result).toBe(card);
    expect(shown(state, "from=card")?.report).toBe(card.report);
    expect(state.results).toBe(setup);
    expect(shown(state, "")?.report).toBe(SETUP_REPORT);
    expect(shown(state, "")?.footer).toBe(SETUP_FOOTER);
    expect(noted(walk(results(state, "")), "card-run")).toEqual([]);
  });

  it("Given a run of Setup is on its way Then the card's results show no progress of it, and #/results does", () => {
    const state = reduce(reduce(traffic.state(), { type: "run_started", id: 91 }), { type: "progress", id: 91, done: 1, total: 2 });
    expect(named(walk(results(state, "from=card")), "RunStatus")).toEqual([]);
    expect(shown(state, "from=card")?.report).toBe(card.report);
    expect(named(walk(results(state, "")), "RunStatus")[0]?.props.progress).toEqual({ id: 91, done: 1, total: 2 });
  });

  it("Given a later run of the card is on its way Then its address shows that run's progress, and Cancel cancels the card's run and not Setup's", () => {
    const state = reduce(reduce(traffic.state(), { type: "one_flag_started", id: 92 }), { type: "progress", id: 92, done: 1, total: 2 });
    const asked: string[] = [];
    const status = named(walk(results(state, "from=card", asked)), "RunStatus")[0] as VNode;
    expect(status.props.progress).toEqual({ id: 92, done: 1, total: 2 });
    (status.props.onCancel as () => void)();
    expect(asked).toEqual(["cancel card"]);
    expect(noted(walk(results(state, "from=card")), "card-gone")).toEqual([]);
    expect(named(walk(results(state, "")), "RunStatus")).toEqual([]);
  });

  it("Given that later run was cancelled Then its address shows the card's problem and not the words of a reload", () => {
    const state = reduce(reduce(traffic.state(), { type: "one_flag_started", id: 93 }), { type: "error", id: 93, code: "cancelled", message: "the run was cancelled after 1 of 2 seeds" });
    const nodes = walk(results(state, "from=card"));
    expect(named(nodes, "ErrorBlock").map((n) => (n.props.problem as { code: string }).code)).toEqual(["cancelled"]);
    expect([noted(nodes, "card-gone"), noted(nodes, "card-run"), named(nodes, "Report")]).toEqual([[], [], []]);
  });
});

describe("after a reload the card's result is gone, and Results says so", () => {
  const fresh: State = { ...initial, ready: READY };

  it.each([
    ["en", en],
    ["ko", ko],
  ] as const)("Given the card's address on a fresh page (%s) Then it says the result is no longer held and that restoring the settings and running again brings it back, with the link that restores them", (lang, words) => {
    page.lang = lang;
    const asked: string[] = [];
    const tree = expand(results(fresh, "from=card", asked));
    const said = all(tree, (n) => n.props["data-note"] === "card-gone");
    expect(said.map(textOf)).toEqual([words["results.card.gone"]]);
    const link = all(tree, (n) => n.props.id === "card-restore")[0];
    expect([link?.tag, link?.props.href, link && textOf(link)]).toEqual(["a", oneFlagLink(READY), words["results.card.restore"]]);
    const all_text = tree.map(textOf).join(" ");
    expect(all_text).not.toContain(words["results.empty"]);
    expect(all(tree, (n) => n.props["data-result"] !== undefined)).toEqual([]);
    expect(asked, "nothing is asked for: no silent rerun").toEqual([]);
    page.lang = "en";
  });

  it("Given the Setup address of Results on a fresh page Then the words are as before", () => {
    page.lang = "en";
    const tree = expand(results(fresh, ""));
    expect(tree.map(textOf).join(" ")).toContain(en["results.empty"]);
    expect(all(tree, (n) => n.props["data-note"] === "card-gone" || n.props.id === "card-restore")).toEqual([]);
  });

  it("Given the texts Then they say the result is not held and that running again brings it back, in both languages, with no digit", () => {
    expect(en["results.card.gone"]).toMatch(/no longer held/);
    expect(en["results.card.gone"]).toMatch(/[Rr]estoring its settings and running again brings it back/);
    expect(ko["results.card.gone"]).toMatch(/더 이상 보관되어 있지 않습니다/);
    expect(ko["results.card.gone"]).toMatch(/다시 실행하면/);
    for (const key of ["oneflag.edit", "results.card.note", "results.card.gone", "results.card.restore"] as const) {
      expect(en[key], key).not.toMatch(/\d/);
      expect(ko[key], key).not.toMatch(/\d/);
    }
  });
});
