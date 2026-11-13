import { beforeAll, describe, expect, it } from "vitest";
import { answerBreakout } from "../../src/experiments/assembly/lab/breakout.ts";
import type { BreakoutArchitectureView, BreakoutResult, WalkItemView } from "../../src/experiments/assembly/lab/breakout_view.ts";
import { breakoutData } from "./breakout_data.ts";

// S4 batch 6, the Break-out answer of the pool variant (docs/design/lab_ui.md section 27, items 1 and 4; spec 12.2 rules R10 and R11; fixture FX12p of spec 12.4). Expected values are typed by hand from
// FX12p: the walk-back of C at D reads the lots of B-U03 (SL-3 and ML-X), the sibling batch B-U01 and, by the closure from B-U01, H-B-U01, C-B-U01-1, P1, P1-S1 and its two results, and not B-U02, H-B-U02 or
// C-B-U02-1; there is no direction-2 item; the holds downstream are one on P1 and one on each of the two pool results, none on a harvest, a cycle or the pool sample; both pool results are re-flagged;
// the time to containment of P1 is d1, the signal-to-response delay of the scenario file (A176, 2 h).

const data = breakoutData();
const SEED = 9013;
const ARCHS = ["a_manual", "b_lims_lite", "c_context", "c_context_minus_derivation_links", "c_context_minus_material_lot_links"];
const D1_S = 2 * 3600; // signal_to_response of data/scenarios/sc12_pool.json: 2 h

let r: BreakoutResult;
beforeAll(async () => {
  const a = await answerBreakout(data, { case: "sc12_pool", architectures: ARCHS, seed: SEED });
  if (!a.ok) throw new Error(`refused: ${a.code} ${a.message}`);
  r = a.result;
}, 120_000);

const arch = (id: string): BreakoutArchitectureView => r.per_architecture.find((a) => a.architecture === id) ?? ((): never => { throw new Error(`no ${id}`); })();
const row = (id: string, metric: string) => arch(id).rows.find((x) => x.metric === metric) ?? ((): never => { throw new Error(`no row ${metric}`); })();
const kinds = (items: readonly WalkItemView[] | null): Record<string, number> => Object.fromEntries([...new Set((items ?? []).map((i) => i.kind))].sort().map((k) => [k, (items ?? []).filter((i) => i.kind === k).length]));
const ids = (items: readonly WalkItemView[] | null, kind: string): string[] => (items ?? []).filter((i) => i.kind === kind).map((i) => i.id).sort();

const ROW_PATHS = [
  ...["batch", "material_lot", "equipment", "result", "harvest", "pool"].flatMap((k) => [`containment.${k}.contained`, `containment.${k}.median_s`, `containment.${k}.p90_s`]),
  ...[1, 2, 3].flatMap((d) => ["recall", "precision", "false_alarm"].map((m) => `identification.direction_${d}.${m}`)),
  "released_before_containment",
  "retro_flag_completeness",
];

describe("SC12 pool variant, the walk-back reaches the pool through the sibling (FX12p)", () => {
  it("Given the case Then the result says the scenario has a downstream block and names the three flags the walk-back needs", () => {
    expect(r.case).toBe("sc12_pool");
    expect(r.downstream).toBe(true);
    expect(r.needs).toEqual({ lots: "material_lot_links", equipment: "equipment_links", derivation: "derivation_links" });
  });

  it("Given C When the walk-back runs Then direction 3 holds the lots of B-U03, the sibling B-U01 and its harvest, cycle, pool, pool sample and two pool results, and nothing of the clean unit", () => {
    const d3 = arch("c_context").walk.direction_3;
    expect(kinds(d3)).toEqual({ batch: 1, chromatography_cycle: 1, harvest: 1, material_lot: 2, pool: 1, result: 2, sample: 1 });
    expect(ids(d3, "material_lot")).toEqual(["ML-X", "SL-3"]);
    expect(ids(d3, "batch")).toEqual(["B-U01"]);
    expect(ids(d3, "harvest")).toEqual(["H-B-U01"]);
    expect(ids(d3, "chromatography_cycle")).toEqual(["C-B-U01-1"]);
    expect(ids(d3, "pool")).toEqual(["P1"]);
    expect(ids(d3, "sample")).toEqual(["P1-S1"]);
    expect((d3 ?? []).map((i) => i.id)).not.toEqual(expect.arrayContaining(["B-U02"]));
    expect((d3 ?? []).map((i) => i.id)).not.toContain("H-B-U02");
    expect((d3 ?? []).map((i) => i.id)).not.toContain("C-B-U02-1");
  });

  it("Given a downstream item Then its path says whose downstream it is (an engine string, shown as it is)", () => {
    const pool = (arch("c_context").walk.direction_3 ?? []).find((i) => i.kind === "pool");
    expect(pool?.path).toMatch(/downstream of B-U01/);
  });

  it("Given C When direction 2 runs Then the walk-back looked and found no item: in batch modes the signalling unit is never harvested (rule R10)", () => {
    expect(arch("c_context").walk.direction_2).toEqual([]);
  });

  it("Given a record without derivation_links (A, B, C without the flag) Then direction 2 is not reachable and is not an empty list", () => {
    for (const id of ["a_manual", "b_lims_lite", "c_context_minus_derivation_links"]) expect(arch(id).walk.direction_2, id).toBeNull();
    expect(arch("c_context_minus_material_lot_links").walk.direction_2).toEqual([]); // the flag is on: the closure ran, from the signalling batch
  });

  it("Given the reach of each record Then it carries the flag derivation_links beside the three it carried", () => {
    expect(arch("c_context").reach).toEqual({ direction3: true, lots: true, equipment: true, derivation: true });
    expect(arch("a_manual").reach).toEqual({ direction3: false, lots: false, equipment: false, derivation: false });
    expect(arch("b_lims_lite").reach).toEqual({ direction3: true, lots: false, equipment: true, derivation: false });
    expect(arch("c_context_minus_derivation_links").reach).toEqual({ direction3: true, lots: true, equipment: true, derivation: false });
    expect(arch("c_context_minus_material_lot_links").reach).toEqual({ direction3: true, lots: false, equipment: true, derivation: true });
  });

  it("Given C without derivation_links Then direction 3 holds the lots and the sibling batch and nothing downstream (downstream recall 0 of 6 in FX12p)", () => {
    expect(kinds(arch("c_context_minus_derivation_links").walk.direction_3)).toEqual({ batch: 1, material_lot: 2 });
  });

  it("Given C without material_lot_links Then there is no sibling and nothing downstream: the walk-back looked and returned nothing", () => {
    expect(arch("c_context_minus_material_lot_links").walk.direction_3).toEqual([]);
  });

  it("Given C Then the holds downstream are one on P1 and one on each pool result, and none on a harvest, a cycle or the pool sample", () => {
    const placed = arch("c_context").events.filter((e) => e.type === "hold_placed");
    const on = (kind: string) => placed.filter((e) => e.target_kind === kind).map((e) => e.target_id);
    expect(on("pool")).toEqual(["P1"]);
    expect(on("harvest")).toEqual([]);
    expect(on("chromatography_cycle")).toEqual([]);
    expect(on("sample")).toEqual([]);
    const poolResults = ids(arch("c_context").walk.direction_3, "result");
    expect(poolResults).toHaveLength(2);
    for (const id of poolResults) expect(on("result"), id).toContain(id);
  });

  it("Given C Then both pool results are re-flagged beside the results of the signalling batch (VR-022); C without the flag re-flags only those", () => {
    const flagged = (id: string) => arch(id).events.filter((e) => e.type === "result_reflagged").length;
    expect(flagged("c_context") - flagged("c_context_minus_derivation_links")).toBe(2);
  });

  it("Given C and C without the flag Then the pool is contained in the first and missed in the second, and the time to containment of the pool is d1", () => {
    expect(row("c_context", "containment.pool.contained")).toMatchObject({ status: "reported", num: 1, den: 1, value: 1 });
    expect(row("c_context", "containment.pool.median_s")).toMatchObject({ status: "reported", value: D1_S });
    expect(row("c_context_minus_derivation_links", "containment.pool.contained")).toMatchObject({ num: 0, den: 1, value: 0 });
  });

  it("Given every record Then recall and precision of direction 2 are undefined (nothing to find, nothing returned) with the report's reason, never 0 or 1", () => {
    for (const a of r.per_architecture) {
      for (const m of ["recall", "precision"]) {
        const x = row(a.architecture, `identification.direction_2.${m}`);
        expect(x.status, `${a.architecture} ${m}`).toBe("none_occurred");
        expect(x.value).toBeNull();
        expect(x.reason).toMatch(/^no items/);
      }
    }
  });

  it("Given every record Then the false-alarm rate of direction 2 is 0 of 2: the only downstream items of the run outside T are H-B-U02 and C-B-U02-1 (FX12p), and nothing was returned", () => {
    for (const a of r.per_architecture) expect(row(a.architecture, "identification.direction_2.false_alarm"), a.architecture).toMatchObject({ status: "reported", value: 0, num: 0, den: 2 });
  });

  it("Given an architecture Then it has all 29 rows of the report, in the order of the report: the 20 of S3, the harvest and pool containment and direction 2", () => {
    for (const a of r.per_architecture) expect(a.rows.map((x) => x.metric), a.architecture).toEqual(ROW_PATHS);
  });

  it("Given a record that cannot read direction 3 (A) Then its direction 3 rows are not reachable with no count, as before", () => {
    for (const m of ["recall", "precision", "false_alarm"]) expect(row("a_manual", `identification.direction_3.${m}`)).toMatchObject({ status: "not_reachable", value: null, num: null, den: null });
  });
});

describe("a case without a downstream block", () => {
  it("Given the medium-lot case Then the result says so, and C still returns an empty direction 2 while A returns none", async () => {
    const a = await answerBreakout(data, { case: "sc12_medium_lot", architectures: ["a_manual", "c_context"], seed: SEED });
    if (!a.ok) throw new Error(a.message);
    expect(a.result.downstream).toBe(false);
    expect(a.result.per_architecture.map((x) => x.walk.direction_2)).toEqual([null, []]);
    expect(a.result.per_architecture.every((x) => x.rows.length === 29)).toBe(true);
  }, 120_000);
});
