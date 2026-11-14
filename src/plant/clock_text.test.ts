import { describe, expect, it } from "vitest";
import { clockText } from "./clock_text.ts";

// The clock reading as one string (docs/design/lab_ui.md section 25, item 1; plant_ui.md section 4.2): for a place that has no element to put the day and the time in, such as the text of an SVG or the
// spoken value of the scrubber. The expected readings are hand arithmetic: 721,579 s is 8 days (691,200 s) and 30,379 s, which is 8 h 26 min 19 s; 900,887 s is 10 days (864,000 s) and 36,887 s, which is 10 h 14 min 47 s.

describe("the clock reading as a string", () => {
  it("Given 721,579 s Then English says day 8 08:26", () => {
    expect(clockText("en", 721579)).toBe("day 8 08:26");
  });

  it("Given 721,579 s Then Korean says the same instant in its own order", () => {
    expect(clockText("ko", 721579)).toBe("8일째 08:26");
  });

  it("Given the start and a minute short of a day Then the day does not move early and the seconds are dropped", () => {
    expect(clockText("en", 0)).toBe("day 0 00:00");
    expect(clockText("en", 86399)).toBe("day 0 23:59");
    expect(clockText("en", 900887)).toBe("day 10 10:14");
  });
});
