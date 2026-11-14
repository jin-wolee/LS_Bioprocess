import { describe, expect, it } from "vitest";
import { loadScenario } from "../../src/scenario.ts";
import { q, set } from "../breakout/support.ts";
import { fx12pDoc } from "../support/fx12p_scenario.ts";
import { lookup } from "../support/scenarios.ts";
import type { Json } from "../support/schemas.ts";

// S4 batch 7b1, review findings SA-F2 and SA-F3 (spec 12.2 rule R14): a downstream block the loader must refuse by name and never by a crash. The scenario is FX12p (engine/tests/support/fx12p_scenario.ts: U01 and
// U02 have one cycle each, C-B-U01-1 and C-B-U02-1; the pool P1 takes both). Expected messages are typed from the findings, not read off the code.
//   SA-F2: a pool id may not equal any id the run issues or can issue (a batch B-<unit>, a harvest H-<batch>, a cycle C-<batch>-<i>, a routine or confirming sample, the sample or aliquot of a pool, and from S5 batch 2 a result or run id), because the
//   closure of the SQL reads edges by id and no kind, and may not be empty or hold `:` or `;`, the separators of `batch.downstream_note` (data_model 17.2).
//   SA-F3: `downstream: null`, an empty plan, an unknown key and a pool id that is not text; the pool truth settings are bounded engine-side (A230 above 0, A231 from 0 to 100).

const failure = (doc: Json): Error | undefined => {
  try {
    loadScenario(doc, lookup);
  } catch (e) {
    return e as Error;
  }
  return undefined;
};
const refusal = (doc: Json): string => failure(doc)?.message ?? "accepted";
const withPools = (pools: Json[]): Json => set(fx12pDoc(), "downstream.pooling_plan", pools);
const pool = (pool_id: unknown, cycles: string[]): Json => ({ pool_id, cycles, formed_after: q(30, "min", "A233") });

describe("SA-F2: the id of a pool", () => {
  it.each([
    ["B-U01", "a batch id"],
    ["B-U07", "a batch id"],
    ["H-B-U01", "a harvest id"],
    ["C-B-U02-1", "a cycle id"],
    ["C-B-U05-12", "a cycle id"],
    ["U01-D03-1", "a routine sample id"],
    ["U12-D10-2", "a routine sample id"],
    ["U01-CONF", "a confirming sample id"],
    ["U03-SIG-CONF", "a confirming sample id"],
    // S5 batch 2, review finding 9: the SQL walk reads an id without its kind, so a pool id must differ from the result and run ids the recorder issues too: R<n> (results.ts), R<n>-<m>, CR<n> (the results of a
    // confirming sample, breakout.ts), RF<n> (the retro-flag versions, rules_holds.ts) and the run ids <request>/<attempt>/<visit> (recorder.ts, breakout.ts)
    ["R1", "a result id"],
    ["R12", "a result id"],
    ["R4-2", "a result id"],
    ["CR3", "a result id"],
    ["RF2", "a result id"],
    ["P1-S1/1/1", "a run id"],
    ["U01-D03-1/2/1", "a run id"],
  ])("Given the pool id %s Then it is refused: it is %s that the run issues or can issue", (id, what) => {
    expect(refusal(withPools([pool(id, ["C-B-U01-1", "C-B-U02-1"])]))).toBe(`scenario fx12p: downstream pooling_plan names the pool id ${id}, which is ${what} that the run issues or can issue; a pool id must differ from every such id (A233, data_model section 17.1)`);
  });

  it.each([["P1-S1", "the sample"], ["P1-S1-A1", "the aliquot"]])("Given a pool P2 named %s beside the pool P1 Then it is refused: it is %s that P1 draws", (id, what) => {
    expect(refusal(withPools([pool("P1", ["C-B-U01-1"]), pool(id, ["C-B-U02-1"])]))).toBe(`scenario fx12p: downstream pooling_plan names the pool id ${id}, which is ${what} of the pool P1; a pool id must differ from every id the run issues (A233, data_model section 17.1)`);
  });

  it.each([[""], ["P:1"], ["P;1"], ["a: b"]])("Given the pool id %j Then it is refused: empty, or with a colon or a semicolon, which batch.downstream_note uses as separators", (id) => {
    expect(refusal(withPools([pool(id, ["C-B-U01-1", "C-B-U02-1"])]))).toBe(`scenario fx12p: downstream pooling_plan has the pool id ${JSON.stringify(id)}, which must be text with at least one character and no ':' or ';', the separators of batch.downstream_note (A233, data_model section 17.2)`);
  });

  it("Given the ids of the catalogue (P1, P2, P3, Pool-A, B1) Then the loader accepts them: only the ids the run can issue are refused", () => {
    for (const id of ["P1", "P2", "P3", "Pool-A", "B1", "H1", "U01", "R", "R-1", "RF", "CR", "R1a", "P/1", "1/2/3x"]) expect(refusal(withPools([pool(id, ["C-B-U01-1", "C-B-U02-1"])])), id).toBe("accepted");
  });
});

describe("SA-F3: a hostile downstream block is refused by name, never by a TypeError", () => {
  it("Given `downstream: null` Then it is refused, naming the three inputs, and the error is no TypeError", () => {
    const error = failure(set(fx12pDoc(), "downstream", null));
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error?.message).toBe("scenario fx12p: downstream is null; it must be an object with cycle_plan (A232), pooling_plan (A233) and pool_sample_delay (A234), or the key must be left out");
  });

  it.each([["cycle_plan", "A232"], ["pooling_plan", "A233"]])("Given an empty %s Then it is refused naming it and %s", (input, ref) => {
    const error = failure(set(fx12pDoc(), `downstream.${input}`, []));
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error?.message).toBe(`scenario fx12p: downstream ${input} is empty; it needs at least one entry (${ref})`);
  });

  it("Given an empty cycle_plan and an empty pooling_plan Then it is refused at the cycle plan, the first input, and no TypeError", () => {
    const error = failure(set(set(fx12pDoc(), "downstream.cycle_plan", []), "downstream.pooling_plan", []));
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error?.message).toMatch(/downstream cycle_plan is empty/);
  });

  it("Given an unknown key in the block (a misspelt pool_sample_delay beside the real one) Then it is refused naming the key and the three that exist", () => {
    const error = failure(set(fx12pDoc(), "downstream.pool_sample_dely", q(30, "min", "A234")));
    expect(error?.message).toBe("scenario fx12p: downstream has the unknown key pool_sample_dely; the block has cycle_plan, pooling_plan and pool_sample_delay and nothing else (A232, A233, A234)");
  });

  it.each([[7], [null], [["P1"]], [{ id: "P1" }]])("Given the pool_id %j, which is not text Then it is refused naming the entry, and the error is no TypeError", (id) => {
    const error = failure(withPools([pool(id, ["C-B-U01-1", "C-B-U02-1"])]));
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error?.message).toBe("scenario fx12p: downstream pooling_plan entry 1 has a pool_id that is not text (A233)");
  });
});

describe("SA-F3: the pool truth settings are bounded engine-side", () => {
  it.each([[0], [-4.5]])("Given pool_titer_g_per_l = %s Then it is refused naming the setting, the value and A230: a titer is above 0", (value) => {
    expect(refusal(set(fx12pDoc(), "settings.pool_titer_g_per_l.value", value))).toBe(`scenario fx12p: downstream setting pool_titer_g_per_l is ${value} g/L, which must be above 0 (A230)`);
  });

  it.each([[-0.1], [100.5]])("Given pool_sec_hmw_pct = %s Then it is refused naming the setting, the value and A231: a share lies from 0 to 100 percent", (value) => {
    expect(refusal(set(fx12pDoc(), "settings.pool_sec_hmw_pct.value", value))).toBe(`scenario fx12p: downstream setting pool_sec_hmw_pct is ${value} %, which must lie from 0 to 100 (A231)`);
  });

  it.each([[0], [100], [1.3]])("Given pool_sec_hmw_pct = %s Then it is accepted: the bounds are inclusive", (value) => {
    expect(refusal(set(fx12pDoc(), "settings.pool_sec_hmw_pct.value", value))).toBe("accepted");
  });

  it("Given a small positive titer (0.001 g/L) Then it is accepted", () => {
    expect(refusal(set(fx12pDoc(), "settings.pool_titer_g_per_l.value", 0.001))).toBe("accepted");
  });
});
