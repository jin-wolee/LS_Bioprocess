import { describe, expect, it } from "vitest";
import { record } from "../../src/record/recorder.ts";
import type { LineageEdgeRow, RecordedDataset } from "../../src/record/types.ts";
import { H } from "../support/breakout_streams.ts";
import { VALID_QUALIFICATIONS } from "../support/cell_stream.ts";
import { CONFIGS } from "../support/cells.ts";
import { FX10_ON } from "../support/fx10_records.ts";
import { FX10_STREAM } from "../support/fx10_streams.ts";
import { FX12P_MASTER, FX12P_OBSERVABLE } from "../support/fx12p_streams.ts";
import { STREAM, SENSORS } from "../support/record_fixture.ts";

// S4 batch 3b, the recorder of the downstream items (spec 12.2 rules R7 and R15; data_model 17.1 to 17.3; ADR-0024). The stream is FX10a (engine/tests/support/fx10_streams.ts), typed by hand from the
// FX10a text, with a downstream block and no break-out block; the second half is FX12p (a break-out block and a downstream block). Every expected row below is typed by hand from data_model 17.1 and 17.3 and
// the instants of FX10a, never read off the recorder: `harvest` at `harvest_item_created`, `chromatography_cycle` at `cycle_eluted`, `pool` at `pool_formed`; the edges are the ones of
// fx10_records.ts (typed from the spec in batch 1) with the instants of the table in 17.3. With `derivation_links` off: no row, no edge, and the free text `batch.downstream_note`.

const config = (name: string) => (CONFIGS.find((c) => c.name === name) as (typeof CONFIGS)[number]).config;
const rec = (events: typeof FX10_STREAM, name: string, master?: typeof FX12P_MASTER): RecordedDataset =>
  record({ events, sensors: [], qualifications: VALID_QUALIFICATIONS, ...(master && { breakout: master }) }, config(name));

const HARVESTS = [
  { harvest_id: "H-B1", batch_id: "B1", harvested_at: H(336) }, { harvest_id: "H-B2", batch_id: "B2", harvested_at: H(337) }, { harvest_id: "H-B3", batch_id: "B3", harvested_at: H(338) },
];
const CYCLES = [
  { cycle_id: "C-B1-1", harvest_id: "H-B1", started_at: H(337), eluted_at: H(339) }, { cycle_id: "C-B1-2", harvest_id: "H-B1", started_at: H(339), eluted_at: H(341) },
  { cycle_id: "C-B2-1", harvest_id: "H-B2", started_at: H(338), eluted_at: H(340) }, { cycle_id: "C-B2-2", harvest_id: "H-B2", started_at: H(340), eluted_at: H(342) },
  { cycle_id: "C-B3-1", harvest_id: "H-B3", started_at: H(339), eluted_at: H(341) },
];
const POOLS = [{ pool_id: "P1", formed_at: H(342) }, { pool_id: "P2", formed_at: H(343) }];
// the free text of the batch record (derivation_links off): for each pool that took a cycle of the batch's harvest, the pool and the harvests it merges. The format is a decision of S4 batch 3b (spec 12.2 R7 gives none).
const NOTES: Record<string, string> = { B1: "P1: H-B1, H-B2", B2: "P1: H-B1, H-B2; P2: H-B2, H-B3", B3: "P2: H-B2, H-B3" };

/** The edges without their id, in a fixed order, so that the test does not depend on the order of events that share an instant. */
type Bare = Omit<LineageEdgeRow, "edge_id">;
const bare = (edges: readonly LineageEdgeRow[]): Bare[] =>
  edges.map((e): Bare => ({ from_kind: e.from_kind, from_id: e.from_id, to_kind: e.to_kind, to_id: e.to_id, relation: e.relation, occurred_at: e.occurred_at, available_at: e.available_at })).sort((a, b) => a.occurred_at - b.occurred_at || (a.relation + a.from_id + a.to_id < b.relation + b.from_id + b.to_id ? -1 : 1));
const EDGES: Bare[] = bare(FX10_ON.lineage_edge as unknown as LineageEdgeRow[]);
const noAvailableAt: Bare[] = EDGES.map((e) => ({ ...e, available_at: null }));
const byId = <T extends object>(rows: readonly T[] | undefined, key: keyof T): T[] => [...(rows ?? [])].sort((a, b) => (String(a[key]) < String(b[key]) ? -1 : 1));

describe("S4 batch 3b recorder: FX10a with derivation_links on (architecture C, available_at on)", () => {
  const ds = rec(FX10_STREAM, "C");

  it("Given the events of FX10a When C records them Then there are the three harvests, written at harvest_item_created", () => {
    expect(ds.harvest).toEqual(HARVESTS);
  });

  it("Given the cycle_eluted events When C records them Then the five cycles carry the start and the elution of FX10a", () => {
    expect(byId(ds.chromatography_cycle, "cycle_id")).toEqual(CYCLES);
  });

  it("Given the pool_formed events When C records them Then P1 is formed at 342 h and P2 at 343 h", () => {
    expect(ds.pool).toEqual(POOLS);
  });

  it("Given FX10a When C records it Then the 15 edges are harvested_from, split_into, pooled_into and drawn_as with the instants of data_model 17.3 and available_at equal to them", () => {
    expect(bare(ds.lineage_edge ?? [])).toEqual(EDGES);
    expect(EDGES).toHaveLength(15);
    expect(EDGES.every((e) => e.available_at === e.occurred_at)).toBe(true);
  });

  it("Given the edges Then their ids follow the stream, E1 to E15, and their instants never go back", () => {
    const edges = ds.lineage_edge ?? [];
    expect(edges.map((e) => e.edge_id)).toEqual(Array.from({ length: 15 }, (_, i) => `E${i + 1}`));
    expect(edges.every((e, i) => i === 0 || (edges[i - 1] as LineageEdgeRow).occurred_at <= e.occurred_at)).toBe(true);
  });

  it("Given derivation_links on Then the batch record carries no free-text note (the edges are the record), a null in the column", () => {
    expect(ds.batch.map((b) => [b.batch_id, b.downstream_note])).toEqual([["B1", null], ["B2", null], ["B3", null]]);
  });

  it("Given a downstream block and no break-out block Then the dataset has the derivation tables and edges and none of the break-out tables, and a result has no outcome column", () => {
    expect(["harvest", "chromatography_cycle", "pool", "lineage_edge"].every((t) => (ds as unknown as Record<string, unknown>)[t] !== undefined)).toBe(true);
    expect(["material_lot", "equipment", "deviation", "quality_hold"].filter((t) => (ds as unknown as Record<string, unknown>)[t] !== undefined)).toEqual([]);
    expect(ds.result.some((r) => "outcome" in r)).toBe(false);
  });
});

describe("S4 batch 3b recorder: available_at off stores no stamp on the edges", () => {
  it("Given C minus available_at When it records FX10a Then the same 15 edges and the same rows are there and every available_at is null", () => {
    const ds = rec(FX10_STREAM, "C-available_at");
    expect(bare(ds.lineage_edge ?? [])).toEqual(noAvailableAt);
    expect([ds.harvest, byId(ds.chromatography_cycle, "cycle_id"), ds.pool]).toEqual([HARVESTS, CYCLES, POOLS]);
  });
});

describe.each(["A", "B", "C-derivation_links"])("S4 batch 3b recorder: FX10a with derivation_links off (%s)", (name) => {
  const ds = rec(FX10_STREAM, name);

  it("Given the flag off Then the three tables exist and are empty, and there is no edge at all", () => {
    expect([ds.harvest, ds.chromatography_cycle, ds.pool, ds.lineage_edge]).toEqual([[], [], [], []]);
  });

  it("Given the flag off Then each batch record names the pooled harvests as free text, which a query cannot join", () => {
    expect(Object.fromEntries(ds.batch.map((b) => [b.batch_id, b.downstream_note]))).toEqual(NOTES);
  });

  it("Given the flag off Then the pool sample, its request and its results are still written (the pool name is its label, its id)", () => {
    expect(ds.sample.map((s) => s.sample_id)).toEqual(["U1-S1", "P1-S1", "P2-S1"]);
    expect(ds.analysis_request.map((r) => r.request_id)).toEqual(["U1-S1", "P1-S1", "P2-S1"]);
    expect(ds.result.filter((r) => r.request_id.startsWith("P")).map((r) => `${r.request_id}/${r.analyte}`)).toEqual(["P1-S1/titer", "P1-S1/sec_hmw", "P2-S1/titer", "P2-S1/sec_hmw"]);
  });
});

describe.each(CONFIGS)("S4 batch 3b recorder: the pool sample of FX10a in every architecture ($name)", ({ config: arch }) => {
  const f = arch.flags;
  const ds = record({ events: FX10_STREAM, sensors: [], qualifications: VALID_QUALIFICATIONS }, arch);
  const at = H(342.5);
  const row = (id: string) => ds.sample.find((s) => s.sample_id === id);

  it("Given the draw of P1-S1 Then its sample row has no unit and no batch, no plan, no label and no volume, and the clock and operator columns follow their flags", () => {
    expect(row("P1-S1")).toEqual({
      sample_id: "P1-S1", unit_id: null, batch_id: null, keys_fixed_at_write: f.write_time_keys, state: null, sampled_at: f.two_clocks ? at : null, planned_at: null,
      operator_id: f.audit_trail ? "OP-1" : null, qualification_id: f.audit_trail ? "Q1" : null, label_method: null, container: null,
    });
  });

  it("Given the draw of P1-S1 Then its sample row has no pool_id key, not even an undefined one: the pool is reached from the sample only through the drawn_as edge (data_model 17.1, ADR-0024), and the row has exactly these columns", () => {
    const sampleRow = row("P1-S1") as object;
    expect(Object.hasOwn(sampleRow, "pool_id")).toBe(false);
    expect(Object.keys(sampleRow).sort()).toEqual(["batch_id", "container", "keys_fixed_at_write", "label_method", "operator_id", "planned_at", "qualification_id", "sample_id", "sampled_at", "state", "unit_id"]);
  });

  it("Given the three requests Then the routine one has purpose routine and the pool requests purpose pool, in every architecture (the column exists with a downstream block)", () => {
    expect(ds.analysis_request.map((r) => [r.request_id, r.purpose])).toEqual([["U1-S1", "routine"], ["P1-S1", "pool"], ["P2-S1", "pool"]]);
  });

  it("Given the two visits of P1-S1 Then there are two runs, titer first, on AN-1 with the instrument state link only under instrument_state_snapshot", () => {
    const runs = ds.run.filter((r) => r.request_id === "P1-S1");
    expect(runs.map((r) => [r.run_id, r.visit, r.started_at, r.ended_at, r.qc_outcome, r.analyzer_name])).toEqual([
      ["P1-S1/1/1", 1, at, at + 60, "qc_passed", "AN-1"], ["P1-S1/1/2", 2, at + 60, at + 240, "qc_passed", "AN-1"],
    ]);
    expect(runs.map((r) => r.instrument_state_id)).toEqual(f.instrument_state_snapshot ? ["AN-1@0", "AN-1@0"] : [null, null]);
  });

  it("Given the measurements of P1-S1 Then there is a titer result at 60 s and a sec_hmw result at 240 s after the draw, available_at only with its flag, and none is in a state", () => {
    const results = ds.result.filter((r) => r.request_id === "P1-S1");
    expect(results.map((r) => [r.analyte, r.version, r.run_id, r.value, r.measured_at, r.available_at, r.state])).toEqual([
      ["titer", 1, "P1-S1/1/1", 20, at + 60, f.available_at ? at + 60 : null, null], ["sec_hmw", 1, "P1-S1/1/2", 1.3, at + 240, f.available_at ? at + 240 : null, null],
    ]);
  });
});

describe("S4 batch 3b recorder: a stream with no downstream event is recorded as before", () => {
  it("Given the hand stream of the recorder tests When C records it Then there is no derivation table, no purpose column and no downstream_note (absent, not null)", () => {
    const ds = record({ events: STREAM, sensors: SENSORS, qualifications: VALID_QUALIFICATIONS }, config("C"));
    const keys = (rows: readonly object[]) => new Set(rows.flatMap((r) => Object.keys(r)));
    expect(["harvest", "chromatography_cycle", "pool", "lineage_edge"].filter((t) => t in ds)).toEqual([]);
    expect(keys(ds.analysis_request).has("purpose")).toBe(false);
    expect(keys(ds.batch).has("downstream_note")).toBe(false);
  });
});

describe("S4 batch 3b recorder: FX12p, a break-out block and a downstream block together", () => {
  const edgesOf = (name: string) => rec(FX12P_OBSERVABLE, name, FX12P_MASTER).lineage_edge ?? [];
  const isLot = (e: LineageEdgeRow) => e.relation === "seeded_from" || e.relation === "consumed_in" || e.relation === "used_in";
  const DERIVATION: Bare[] = [
    { from_kind: "batch", from_id: "B-U01", to_kind: "harvest", to_id: "H-B-U01", relation: "harvested_from", occurred_at: H(344), available_at: H(344) },
    { from_kind: "harvest", from_id: "H-B-U01", to_kind: "chromatography_cycle", to_id: "C-B-U01-1", relation: "split_into", occurred_at: H(344), available_at: H(344) },
    { from_kind: "batch", from_id: "B-U02", to_kind: "harvest", to_id: "H-B-U02", relation: "harvested_from", occurred_at: H(344.25), available_at: H(344.25) },
    { from_kind: "harvest", from_id: "H-B-U02", to_kind: "chromatography_cycle", to_id: "C-B-U02-1", relation: "split_into", occurred_at: H(344.25), available_at: H(344.25) },
    { from_kind: "chromatography_cycle", from_id: "C-B-U01-1", to_kind: "pool", to_id: "P1", relation: "pooled_into", occurred_at: H(346.75), available_at: H(346.75) },
    { from_kind: "chromatography_cycle", from_id: "C-B-U02-1", to_kind: "pool", to_id: "P1", relation: "pooled_into", occurred_at: H(346.75), available_at: H(346.75) },
    { from_kind: "pool", from_id: "P1", to_kind: "sample", to_id: "P1-S1", relation: "drawn_as", occurred_at: H(347.25), available_at: H(347.25) },
  ];

  it("Given the lot edges and the derivation edges Then C writes the nine lot edges first and the seven derivation edges after them, ids E1 to E16 in stream order", () => {
    const edges = edgesOf("C");
    expect(edges.map((e) => e.edge_id)).toEqual(Array.from({ length: 16 }, (_, i) => `E${i + 1}`));
    expect(edges.filter(isLot)).toHaveLength(9);
    expect(bare(edges.filter((e) => !isLot(e)))).toEqual(bare(DERIVATION as unknown as LineageEdgeRow[]));
  });

  it("Given derivation_links off Then C minus the flag keeps the nine lot edges and no derivation edge, and the batch records name the pooled harvests of the two harvested units", () => {
    const ds = rec(FX12P_OBSERVABLE, "C-derivation_links", FX12P_MASTER);
    const edges = ds.lineage_edge ?? [];
    expect(edges.map((e) => e.relation).filter((r) => !["seeded_from", "consumed_in", "used_in"].includes(r))).toEqual([]);
    expect(edges).toHaveLength(9);
    expect(Object.fromEntries(ds.batch.map((b) => [b.batch_id, b.downstream_note]))).toEqual({
      "B-U01": "P1: H-B-U01, H-B-U02", "B-U02": "P1: H-B-U01, H-B-U02", "B-U03": null, "B-U04": null,
    });
  });

  it("Given the pool request Then it has purpose pool beside the routine and confirmatory requests, and its results carry the break-out outcome column as null, as a routine result does", () => {
    const ds = rec(FX12P_OBSERVABLE, "C", FX12P_MASTER);
    const purpose = Object.fromEntries(ds.analysis_request.map((r) => [r.request_id, r.purpose]));
    expect(purpose["P1-S1"]).toBe("pool");
    expect(purpose["U03-CONF"]).toBe("confirmatory");
    expect(purpose["U01-S1"]).toBe("routine");
    expect(ds.result.filter((r) => r.request_id === "P1-S1").map((r) => r.outcome)).toEqual([null, null]);
  });
});
