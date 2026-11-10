import { describe, expect, it } from "vitest";
import { fx12pDoc } from "../support/fx12p_scenario.ts";
import { readJson } from "../support/paths.ts";
import { isValid, makeAjv } from "../support/schemas.ts";
import type { Json } from "../support/schemas.ts";

// S4 batch 1 (SDD): the schema changes of spec 12.2 rules R2 to R5 and data_model 17.3, tested for what they accept and what they refuse. These tests are green on arrival: the schemas are the deliverable
// of the batch. What the engine does with the new inputs is the red tests beside them.

const ajv = makeAjv();
const clone = <T>(x: T): T => structuredClone(x);
const scenario = (): Json => readJson<Json>("tests", "fixtures", "schemas", "valid", "scenario.json");
const withDownstream = (edit: (d: Json) => void): Json => {
  const doc = clone(fx12pDoc());
  edit(doc.downstream as Json);
  return doc;
};

describe("scenario.schema.json: the downstream block (A232, A233, A234)", () => {
  it("Given the downstream block of FX12p Then the scenario is valid", () => {
    expect(isValid(ajv, "scenario", fx12pDoc())).toBe(true);
  });

  it("Given a scenario with no downstream block Then it is valid, as every earlier scenario is", () => {
    expect(isValid(ajv, "scenario", scenario())).toBe(true);
  });

  it.each(["cycle_plan", "pooling_plan", "pool_sample_delay"])("Given the block without %s Then it is refused: the three inputs have no default", (field) => {
    expect(isValid(ajv, "scenario", withDownstream((d) => delete d[field]))).toBe(false);
  });

  it("Given a field the block does not define Then it is refused", () => {
    expect(isValid(ajv, "scenario", withDownstream((d) => (d.surprise = 1)))).toBe(false);
  });

  it("Given a pool with no member cycle, or a cycle without its end, or an empty cycle list Then each is refused", () => {
    expect(isValid(ajv, "scenario", withDownstream((d) => (((d.pooling_plan as Json[])[0] as Json).cycles = [])))).toBe(false);
    expect(isValid(ajv, "scenario", withDownstream((d) => delete (((((d.cycle_plan as Json[])[0] as Json).cycles as Json[])[0]) as Json).end))).toBe(false);
    expect(isValid(ajv, "scenario", withDownstream((d) => (((d.cycle_plan as Json[])[0] as Json).cycles = [])))).toBe(false);
  });

  it("Given an offset that is a bare number instead of {value, unit, ref} Then it is refused", () => {
    expect(isValid(ajv, "scenario", withDownstream((d) => (d.pool_sample_delay = 30)))).toBe(false);
  });
});

describe("scenario.schema.json and trace.schema.json: the queue policy method_grouping (A035)", () => {
  it("Given queue_policy method_grouping Then the scenario is valid; a policy the spec does not name is refused", () => {
    expect(isValid(ajv, "scenario", { ...scenario(), queue_policy: "method_grouping" })).toBe(true);
    expect(isValid(ajv, "scenario", { ...scenario(), queue_policy: "priority" })).toBe(false);
  });

  it("Given policy method_grouping in a trace Then it is valid, and the three policies of the enum are fifo, edf and method_grouping", () => {
    const trace = readJson<Json>("tests", "fixtures", "schemas", "valid", "trace.json");
    expect(isValid(ajv, "trace", { ...trace, policy: "method_grouping" })).toBe(true);
    expect(isValid(ajv, "trace", { ...trace, policy: "priority" })).toBe(false);
    const policy = ((readJson<Json>("data", "schemas", "trace.schema.json").properties as Json).policy as Json).enum;
    expect(policy).toEqual(["fifo", "edf", "method_grouping"]);
  });
});

describe("profile.schema.json: the stage field applies_to (rule R5)", () => {
  const stage = (applies_to?: unknown): Json => {
    const doc = readJson<Json>("tests", "fixtures", "schemas", "valid", "profile.json");
    const route = (doc.route as Json[]) ?? [{ group: "G", analytes: [{ id: "x" }], service: "service_s", storage: "ice" }];
    const first = route[0] as Json;
    if (applies_to !== undefined) first.applies_to = applies_to;
    return { ...doc, route };
  };

  it.each([[["reactor"]], [["pool"]], [["reactor", "pool"]]])("Given applies_to %j Then the profile is valid", (value) => {
    expect(isValid(ajv, "profile", stage(value))).toBe(true);
  });

  it("Given a stage with no applies_to Then it is valid: every profile written before S4 reads as it did", () => {
    expect(isValid(ajv, "profile", stage())).toBe(true);
  });

  it.each([[[]], [["lab"]], [["pool", "pool"]], ["pool"], [[1]]])("Given applies_to %j Then the profile is refused", (value) => {
    expect(isValid(ajv, "profile", stage(value))).toBe(false);
  });

  it("Given the schema Then applies_to defaults to [\"reactor\"] and names no other kind of sample", () => {
    const spec = ((readJson<Json>("data", "schemas", "profile.schema.json").$defs as Json).stage as Json).properties as Json;
    expect(spec.applies_to).toMatchObject({ default: ["reactor"], items: { enum: ["reactor", "pool"] } });
  });
});

describe("event.schema.json: the five downstream events of data_model 17.3", () => {
  const T = 1_238_400;
  const EVENTS: Record<string, Json> = {
    harvest_item_created: { type: "harvest_item_created", t: T, harvest_id: "H-B1", batch_id: "B1", unit_id: "U01" },
    harvest_split: { type: "harvest_split", t: T, harvest_id: "H-B1", cycle_ids: ["C-B1-1", "C-B1-2"] },
    cycle_eluted: { type: "cycle_eluted", t: T, cycle_id: "C-B1-1", harvest_id: "H-B1", started_at: T - 7200 },
    pool_formed: { type: "pool_formed", t: T, pool_id: "P1", cycle_ids: ["C-B1-1", "C-B2-1"] },
    pool_sample_drawn: { type: "pool_sample_drawn", t: T, sample_id: "P1-S1", pool_id: "P1", operator_id: "OP-1", aliquot_id: "P1-S1-A1", true_state: { titer: 20, sec_hmw: 1.3 } },
  };

  it.each(Object.keys(EVENTS))("Given a %s event with its payload Then it is valid", (type) => {
    expect(isValid(ajv, "event", EVENTS[type])).toBe(true);
  });

  it.each(Object.keys(EVENTS))("Given a %s event with an extra field, or without one required field Then it is refused", (type) => {
    const doc = EVENTS[type] as Json;
    expect(isValid(ajv, "event", { ...doc, surprise: 1 })).toBe(false);
    for (const field of Object.keys(doc).filter((k) => k !== "type")) {
      const without = clone(doc);
      delete without[field];
      expect(isValid(ajv, "event", without), `${type} without ${field}`).toBe(false);
    }
  });

  it("Given an empty cycle list in harvest_split or pool_formed Then the event is refused", () => {
    expect(isValid(ajv, "event", { ...(EVENTS.harvest_split as Json), cycle_ids: [] })).toBe(false);
    expect(isValid(ajv, "event", { ...(EVENTS.pool_formed as Json), cycle_ids: [] })).toBe(false);
  });

  it("Given the pool truth map without sec_hmw, or with a field of its own Then pool_sample_drawn is refused", () => {
    expect(isValid(ajv, "event", { ...(EVENTS.pool_sample_drawn as Json), true_state: { titer: 20 } })).toBe(false);
    expect(isValid(ajv, "event", { ...(EVENTS.pool_sample_drawn as Json), true_state: { titer: 20, sec_hmw: 1.3, pH: 7 } })).toBe(false);
  });

  it("Given the schema Then true_state of pool_sample_drawn is annotated hidden, and no other field of the five events is", () => {
    const defs = readJson<Json>("data", "schemas", "event.schema.json").$defs as Record<string, Json>;
    const hidden = Object.keys(EVENTS).flatMap((t) => Object.entries((defs[t] as Json).properties as Record<string, Json>).filter(([, p]) => p["x-visibility"] === "hidden").map(([k]) => `${t}.${k}`));
    expect(hidden).toEqual(["pool_sample_drawn.true_state"]);
  });

  it("Given process_event Then its kind list is unchanged: the harvest keeps its fields and no kind is added (data_model 17.3)", () => {
    const defs = readJson<Json>("data", "schemas", "event.schema.json").$defs as Record<string, Json>;
    const kind = (((defs.process_event as Json).properties as Json).kind as Json).enum;
    expect(kind).toEqual(["feed", "temperature_shift", "alarm", "harvest", "medium_addition", "equipment_use", "unit_stopped"]);
  });
});
