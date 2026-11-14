import { describe, expect, it } from "vitest";
import { ALL_REQUESTS } from "../../src/evaluate/ratio.ts";
import { runLab } from "../../src/experiments/assembly/lab/run.ts";
import { en } from "../../../src/i18n/en.ts";
import { ko } from "../../../src/i18n/ko.ts";
import type { Key } from "../../../src/i18n/en.ts";
import { labData } from "../support/lab_data.ts";
import { SMALL } from "../support/scenarios.ts";

// Audit F-17 (2026-11-13): in Korean the denominator under each figure of Results was English, because the page showed the report's own words in a lang="en" element. The report carries no id for a
// denominator, but each row carries its metric, and the wording of the denominator of these metrics is fixed by the engine (evaluate/*.ts). So the dictionary translates by the metric, as `metric.<path>`
// does for the name: `denominator.<path>`, and the page falls back to the report's words for a metric without an entry. It never matches a sentence. This test pins the other half: the English entry is the
// engine's own string, so that a change of the engine's wording cannot leave a Korean text that says something else, and a metric the engine adds cannot go without a decision.
//
// Left to the report's own words, each for a reason: `utilisation.*` (the wording names the profile and has the length of a day as a digit), `hold_limit.*` (the wording quotes the id of the rule, VR-010, a digit
// the English dictionary may not hold outside a ledger id) and `detection.*` (a figure of its own table, per error type).

const LEFT_ENGLISH = /^(utilisation|detection|hold_limit)\./;
const COVERED = [
  "holding_time.started", "holding_time.median_s", "holding_time.p90_s", "holding_time.sla_exceedance",
  "turnaround.released", "turnaround.median_s", "turnaround.p90_s",
  "availability.available", "availability.leaked",
  "misattribution.misattributed", "misattribution.unattributed", "misattribution.no_result",
  "exact_reconstruction",
  "alignment_error.joined", "alignment_error.median_s", "alignment_error.p90_s", "alignment_error.context_mismatch",
  "rerun_traceability", "attributable",
] as const;
const key = (metric: string): Key => `denominator.${metric}` as Key;

const run = await runLab(labData(), { schema_version: "1", scenario: "default", settings: SMALL, architectures: ["a_manual", "c_context"], seeds: [1009, 1103] });
if (!run.ok) throw new Error("the run was cancelled");
const denominators = new Map<string, Set<string>>();
for (const a of run.report.architectures) {
  for (const r of a.rows) {
    const d = (r as { denominator?: string | null }).denominator;
    if (d) denominators.set(r.metric, (denominators.get(r.metric) ?? new Set()).add(d));
  }
}

describe("F-17: the denominators of Results have words in both languages", () => {
  it("Given a real report Then every metric with a denominator is covered here or left to the report's words on purpose (a new metric is a decision)", () => {
    const open = [...denominators.keys()].filter((m) => !LEFT_ENGLISH.test(m) && !(COVERED as readonly string[]).includes(m));
    expect(open).toEqual([]);
    for (const m of COVERED) expect(denominators.has(m), m).toBe(true);
  });

  it.each(COVERED)("%s: the English entry is the engine's own string", (metric) => {
    expect([...(denominators.get(metric) ?? [])]).toEqual([en[key(metric)]]);
  });

  it("Given the shared phrase Then the English entry is the engine's constant and the Korean one is typed by hand", () => {
    expect(en["denominator.all_requests" as Key]).toBe(ALL_REQUESTS);
    expect(ko["denominator.all_requests" as Key]).toBe("모든 분석 요청(채취한 시료와 부피 한도 때문에 거부된 채취)");
  });

  it("Given the two phrases of the audit Then the Korean says them in Korean", () => {
    expect(ko[key("holding_time.sla_exceedance")]).toBe("모든 분석 요청(채취한 시료와 부피 한도 때문에 거부된 채취); 시작되지 않은 요청은 기준 초과로 센다");
    expect(ko[key("holding_time.started")]).toBe(ko["denominator.all_requests" as Key]);
  });

  it.each(COVERED)("%s: the Korean entry is not the English one", (metric) => {
    expect(ko[key(metric)]).not.toBe(en[key(metric)]);
    expect(ko[key(metric)]).toMatch(/[가-힣]/);
  });
});
