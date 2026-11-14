import { describe, expect, it } from "vitest";
import { en } from "../../../src/i18n/en.ts";
import { ko } from "../../../src/i18n/ko.ts";
import type { Key } from "../../../src/i18n/en.ts";
import { labData } from "../support/lab_data.ts";

// Audit F-17: every scenario of the Setup picker has a title in both languages, found by its id. The English title is the first words of the scenario file's own description (after its "SCn " prefix), so the
// dictionary cannot name a scenario otherwise than the file does. Expected Korean texts are typed by hand.

const scenarios = Object.entries(labData().scenarios) as [string, { description: string }][];
const KOREAN: Record<string, string> = {
  default: "평범한 화요일이자 다른 시나리오의 기준",
  sc02_shift_burst: "교대 시작 시 몰리는 채취, 시차 배치 방식",
  sc03_feed_in_gap: "채취와 측정 사이에 낀 피드",
  sc05_one_analyzer_down: "분석기 한 대가 멈춤",
  sc10_pool_genealogy: "풀 계보",
};

describe("F-17: the scenarios of the picker have titles", () => {
  it("Given the scenarios the Worker holds Then they are the five typed here", () => {
    expect(scenarios.map(([id]) => id).sort()).toEqual(Object.keys(KOREAN).sort());
  });

  it.each(scenarios)("%s: the English title is the lead of the file's description and the Korean one is typed by hand", (id, doc) => {
    const key = `scenario.title.${id}` as Key;
    expect(doc.description.replace(/^SC\d+ /, "").startsWith(en[key])).toBe(true);
    expect(ko[key]).toBe(KOREAN[id]);
  });
});
