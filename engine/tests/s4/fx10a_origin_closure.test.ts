import { describe, expect, it } from "vitest";
import { derivationClosure, originBatches } from "../../src/record/investigate/derivation.ts";
import type { DerivationItem } from "../../src/record/investigate/derivation.ts";
import { FX10_AS_OF, FX10_OFF, FX10_ON, namesOf } from "../support/fx10_records.ts";

// S4 batch 1, tests of SC10 (spec 12.4 FX10a, the S4 gate; rules R7 and R9): the origin query and the forward closure over the derivation edges, on the TS side. The SQL side is batch 4.
// The expected sets are typed by hand from the FX10a text, never read off the functions: three batches B1, B2, B3, pools P1 = {C-B1-1, C-B1-2, C-B2-1} and P2 = {C-B2-2, C-B3-1}, pool samples P1-S1
// and P2-S1 with a `titer` and a `sec_hmw` result each (R1 and R2 of P1-S1, R3 and R4 of P2-S1). History: S4 batch 1 typed every test below as `it.fails` against stubs that threw "not built: S4 batch 4"; batch 4 built both functions and flipped them to `it`, every expected value as typed in batch 1.

const sorted = (...xs: string[]): string[] => [...xs].sort();
const item = (kind: DerivationItem["kind"], id: string): DerivationItem => ({ kind, id });

describe("SC10 pool genealogy, FX10a many-to-many: with derivation_links on (architecture C), read now", () => {
  it.each([
    ["the sample P1-S1", item("sample", "P1-S1")], ["its titer result", item("result", "R1")], ["its sec_hmw result", item("result", "R2")],
  ])("Given P1 merges cycles of B1 and B2 When the origin of %s is asked Then it is {B1, B2}", (_title, it_) => {
    expect(originBatches(FX10_ON, it_)).toEqual(["B1", "B2"]);
  });

  it.each([
    ["the sample P2-S1", item("sample", "P2-S1")], ["its titer result", item("result", "R3")], ["its sec_hmw result", item("result", "R4")],
  ])("Given P2 merges cycles of B2 and B3 When the origin of %s is asked Then it is {B2, B3}", (_title, it_) => {
    expect(originBatches(FX10_ON, it_)).toEqual(["B2", "B3"]);
  });

  it("Given the closure of B1 When it is asked Then it is H-B1, its two cycles, P1, P1-S1 and its two results, and holds neither P2, B2 nor B3", () => {
    const got = namesOf(FX10_ON, derivationClosure(FX10_ON, "B1"));
    expect(got).toEqual(sorted("harvest:H-B1", "chromatography_cycle:C-B1-1", "chromatography_cycle:C-B1-2", "pool:P1", "sample:P1-S1", "result:P1-S1/titer", "result:P1-S1/sec_hmw"));
    expect(got).not.toContain("pool:P2");
    expect(got.filter((n) => n.startsWith("batch:"))).toEqual([]);
  });

  it("Given the closure of B2, which feeds both pools When it is asked Then it is H-B2, its two cycles, P1, P2, both pool samples and their four results", () => {
    expect(namesOf(FX10_ON, derivationClosure(FX10_ON, "B2"))).toEqual(
      sorted("harvest:H-B2", "chromatography_cycle:C-B2-1", "chromatography_cycle:C-B2-2", "pool:P1", "pool:P2", "sample:P1-S1", "sample:P2-S1",
        "result:P1-S1/titer", "result:P1-S1/sec_hmw", "result:P2-S1/titer", "result:P2-S1/sec_hmw"),
    );
  });

  it("Given the closure of B3 When it is asked Then it is H-B3, C-B3-1, P2, P2-S1 and its two results: B1 and P1 are not implicated, the closure never walks backward", () => {
    expect(namesOf(FX10_ON, derivationClosure(FX10_ON, "B3"))).toEqual(
      sorted("harvest:H-B3", "chromatography_cycle:C-B3-1", "pool:P2", "sample:P2-S1", "result:P2-S1/titer", "result:P2-S1/sec_hmw"),
    );
  });

  it("Given any of the three closures Then none of them holds a batch (the origin batch is the argument, not a member)", () => {
    for (const b of ["B1", "B2", "B3"]) expect(derivationClosure(FX10_ON, b).some((i) => i.kind === "batch"), b).toBe(false);
  });
});

describe("SC10 pool genealogy, FX10a many-to-many: with derivation_links on and available_at on, read as of 342.5 h plus 120 s", () => {
  // 342.5 h is the draw of P1-S1. By then P1 is formed (342 h) and P1-S1 is drawn; its titer result is measured at +60 s, its sec_hmw result at +240 s (after the read), P2 is formed at 343 h and
  // P2-S1 is drawn at 343.5 h (both after it). C-B2-2 has a split_into edge from 338 h and no row yet (it elutes at 342 h), so readers go by the ids.
  it("Given the read at 342.5 h plus 120 s When the origin of P1-S1 is asked Then it is {B1, B2}", () => {
    expect(originBatches(FX10_ON, item("sample", "P1-S1"), FX10_AS_OF)).toEqual(["B1", "B2"]);
  });

  it("Given the same read When the origin of P2-S1 is asked Then it has none: the sample does not exist yet", () => {
    expect(originBatches(FX10_ON, item("sample", "P2-S1"), FX10_AS_OF)).toEqual([]);
  });

  it("Given the same read When the closure of B2 is asked Then it is H-B2, C-B2-1, C-B2-2, P1, P1-S1 and its titer result only: P2 and the sec_hmw result come later", () => {
    expect(namesOf(FX10_ON, derivationClosure(FX10_ON, "B2", FX10_AS_OF))).toEqual(
      sorted("harvest:H-B2", "chromatography_cycle:C-B2-1", "chromatography_cycle:C-B2-2", "pool:P1", "sample:P1-S1", "result:P1-S1/titer"),
    );
  });
});

describe("SC10 pool genealogy, FX10a many-to-many: with derivation_links off (architectures A and B, C minus the flag)", () => {
  // The record holds the pool samples and their results but no harvest, cycle, pool or edge (data_model 17.2), so there is nothing to walk. Red today because the stubs throw, not because of the data.
  it.each([
    ["P1-S1", item("sample", "P1-S1")], ["P2-S1", item("sample", "P2-S1")], ["the titer result of P1-S1", item("result", "R1")], ["the sec_hmw result of P2-S1", item("result", "R4")],
  ])("Given the flag is off When the origin of %s is asked Then it is empty", (_title, it_) => {
    expect(originBatches(FX10_OFF, it_)).toEqual([]);
  });

  it("Given the flag is off When the closure of B1, B2 or B3 is asked, now or as of 342.5 h plus 120 s Then every closure is empty past the batch", () => {
    for (const b of ["B1", "B2", "B3"]) {
      expect(derivationClosure(FX10_OFF, b), b).toEqual([]);
      expect(derivationClosure(FX10_OFF, b, FX10_AS_OF), `${b} as of`).toEqual([]);
    }
  });
});
