import { describe, expect, it } from "vitest";
import { DAY } from "./clock.ts";
import { labelledDays } from "./time_marks.ts";

// The day labels under the scrubber (docs/design/plant_ui.md section 4.2, "As built in S5 R3"): the start, the end, and a multiple of seven days between them that is at least five days short of the end, so two
// labels are never closer than five days of the run. The labels are numbers (the first also names the unit): about 14 px wide, against the 28 px that five days of a run of 42 days are in the narrowest box of the
// scrubber (240 px of range). Every expected list is typed by hand from the rule.

const days = (n: number): number => n * DAY;
const marks = (n: number): number[] => labelledDays(days(n)).map((m) => m.day);

describe("the days that carry a label", () => {
  it.each([
    [14, [0, 7, 14]], // the end is a multiple of seven
    [19, [0, 7, 14, 19]], // 14 is five days short of the end: kept
    [21, [0, 7, 14, 21]], // the default run
    [29, [0, 7, 14, 21, 29]], // 28 is one day short of the end: dropped, the end is labelled instead
    [33, [0, 7, 14, 21, 28, 33]], // 28 is five days short: kept
    [38, [0, 7, 14, 21, 28, 38]], // 35 is three days short: dropped
    [42, [0, 7, 14, 21, 28, 35, 42]],
  ])("Given a run of %i days Then the labels are %j", (n, expected) => {
    expect(marks(n)).toEqual(expected);
  });

  it("Given a run shorter than a week Then only its start and its end are labelled", () => {
    expect(marks(5)).toEqual([0, 5]);
  });

  it("Given a run of 21 days Then each label stands at the second of its day and the end at the horizon, and the first and the last say so", () => {
    expect(labelledDays(days(21))).toEqual([
      { day: 0, at_s: 0, edge: "start" },
      { day: 7, at_s: days(7), edge: "mid" },
      { day: 14, at_s: days(14), edge: "mid" },
      { day: 21, at_s: days(21), edge: "end" },
    ]);
  });

  it("Given a run that is no whole number of days Then the end stands at the horizon and is named by the day it falls in (the reading of the clock at that instant)", () => {
    expect(labelledDays(days(10) + 43200)).toEqual([
      { day: 0, at_s: 0, edge: "start" },
      { day: 10, at_s: days(10) + 43200, edge: "end" },
    ]);
  });
});
