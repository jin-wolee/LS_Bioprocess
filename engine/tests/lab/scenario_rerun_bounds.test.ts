import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RERUN_PROBABILITY_CAP, loadScenario } from "../../src/scenario.ts";
import { lookup, patched, rawScenario } from "../support/scenarios.ts";
import { isValid, makeAjv } from "../support/schemas.ts";

const scenario = (value: number) => patched(rawScenario("default"), { settings: { rerun_probability: value } });

// S-02 and audit N-05: a rerun probability above the cap of A236 (0.5, an engineering bound on the input, not a rate) is refused by name, in the loader and in the schema; the cap itself is accepted.
const ABOVE = [-0.01, 0.5 + Number.EPSILON, 0.51, 1, 1.01];
const INSIDE = [0, 0.02, 0.5];

describe("S-02: scenario rerun bounds", () => {
  it.each(ABOVE)("the loader rejects %s, naming the setting and the cap", (value) => {
    expect(() => loadScenario(scenario(value), lookup)).toThrow(`scenario: rerun_probability must be from 0 to 0.5 (the cap A236); it is ${value}`);
  });
  it.each(INSIDE)("the loader accepts %s", (value) => {
    expect(loadScenario(scenario(value), lookup).analysis.rerunP).toBe(value);
  });
  it.each(ABOVE)("the schema rejects %s", (value) => {
    expect(isValid(makeAjv(), "scenario", scenario(value))).toBe(false);
  });
  it.each(INSIDE)("the schema accepts %s", (value) => {
    expect(isValid(makeAjv(), "scenario", scenario(value))).toBe(true);
  });
  it("the cap is the default of ledger entry A236 (the ledger is the one definition; the constant and the schema follow it)", () => {
    const ledger = readFileSync(new URL("../../../docs/research/assumptions.yaml", import.meta.url), "utf8");
    const entry = /- id: A236\n(?:(?!\n {2}- id: )[\s\S])*/.exec(ledger)?.[0] ?? "";
    expect(entry).toMatch(/name: rerun_probability_cap/);
    expect(Number(/default: ([0-9.]+)/.exec(entry)?.[1])).toBe(RERUN_PROBABILITY_CAP);
  });
});

describe("scenario settings retain the parameter contract", () => {
  const ajv = makeAjv();
  const base = { value: 0.25, unit: "fraction", ref: "A001" };
  const invalid = [
    { value: 0.25, unit: "fraction" },
    { value: 0.25, ref: "A001" },
    { unit: "fraction", ref: "A001" },
    { ...base, value: "0.25" },
    { ...base, unit: "" },
    { ...base, ref: "invalid" },
    { ...base, extra: true },
    0.25,
  ];
  for (const name of ["rerun_probability", "second_sample_fraction"]) {
    it.each(invalid)(`${name} rejects malformed parameter %j`, (parameter) => {
      const doc = scenario(0.25);
      (doc.settings as Record<string, unknown>)[name] = parameter;
      expect(isValid(ajv, "scenario", doc)).toBe(false);
    });
    it(`${name} accepts the complete parameter`, () => {
      const doc = scenario(0.25);
      (doc.settings as Record<string, unknown>)[name] = base;
      expect(isValid(ajv, "scenario", doc)).toBe(true);
    });
  }
});
