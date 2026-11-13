import { describe, expect, expectTypeOf, it } from "vitest";
import type { PoolGenealogyReport as GeneratedPool } from "../../src/generated/pool_genealogy_report.schema";
import type { SharedHplcReport as GeneratedHplc } from "../../src/generated/shared_hplc_report.schema";
import type { PoolOffer as EnginePoolOffer } from "../../src/experiments/assembly/lab/pool_report.ts";
import type { PoolGenealogyReport, PoolOffer, Response, SharedHplcReport } from "../../../src/protocol.ts";

// S4 batch 6b (docs/design/lab_ui.md section 27, item 8): the page imports no engine module beyond two generated types, so src/protocol_pool.ts declares the shapes of the SC10 and SC15 reports. Nothing here runs at
// run time: the checks are types, which `npm run typecheck` verifies. A field added to a schema, and so to its generated type, without the same field in the protocol fails to compile.

describe("the report shapes of src/protocol_pool.ts are the generated types of the schemas", () => {
  it("Given the two reports and the offer Then each shape of the protocol equals the engine's", () => {
    expectTypeOf<PoolGenealogyReport>().toEqualTypeOf<GeneratedPool>();
    expectTypeOf<SharedHplcReport>().toEqualTypeOf<GeneratedHplc>();
    expectTypeOf<PoolOffer>().toEqualTypeOf<EnginePoolOffer>();
    expect(true).toBe(true);
  });

  it("Given the messages Then result carries the SC10 report and shared_hplc_result the SC15 report of the protocol", () => {
    expectTypeOf<NonNullable<Extract<Response, { type: "result" }>["pool_genealogy"]>["report"]>().toEqualTypeOf<PoolGenealogyReport>();
    expectTypeOf<Extract<Response, { type: "shared_hplc_result" }>["report"]>().toEqualTypeOf<SharedHplcReport>();
    expect(true).toBe(true);
  });
});
