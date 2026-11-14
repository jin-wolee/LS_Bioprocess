import { describe, expect, it } from "vitest";
import { answerBreakout } from "../../src/experiments/assembly/lab/breakout.ts";
import type { BreakoutAnswer } from "../../src/experiments/assembly/lab/breakout.ts";
import { canonicalJson, sha256Hex } from "../../src/trace.ts";
import { readJson } from "../support/paths.ts";
import { patched } from "../support/scenarios.ts";
import type { Json } from "../support/schemas.ts";
import { breakoutData } from "./breakout_data.ts";

// P5c (docs/design/plant_ui.md section 6, rule 9): the `actions` field of the `breakout` request. With none, or an empty list, the answer is byte for byte the answer of the code before P5c (the pin was taken
// from HEAD a32d9a7 with a script kept outside the repository: the SHA-256 of the canonical JSON of the whole answer). With actions, they are applied to the scenario document of the case, so the answer
// equals the answer for the case with the action written in by hand (a maintenance window of AN-1, typed from the mapping of plant_ui.md section 5.2), and the same checks as `plant_run` refuse a bad list.

const data = breakoutData();
const SEED = 9013;
const ARCHS = ["a_manual", "b_lims_lite", "c_context", "c_context_minus_material_lot_links"];
// S4 batch 6: the answer shows every row of the report and the downstream fields (docs/design/lab_ui.md section 27, item 4), so the pin of P5c no longer holds for the whole answer. It holds for the answer
// projected to the shape of S3 (`s3Shape`: the 20 rows of S3, no `reach.derivation`, `walk.direction_2`, `needs.derivation` or `downstream`), which is what shows that nothing else moved; `PIN` is the pin of the
// whole answer as S4 batch 6 made it.
const PIN_S3 = "83214a275371701827a9f8ba6e354f55e5a6afedf51a6c402da73a93b4106568"; // sc12_medium_lot, seed 9013, the four architectures above, as P5c took it from HEAD a32d9a7
const PIN = "5181862384e40de7d7b4f92867ad85b315258cf3a09941ab40f9eeeecc3016ac"; // the same request, the whole answer of S4 batch 6 (29 rows per architecture)
const S3_ROWS = /^(containment\.(batch|material_lot|equipment|result)\.|identification\.direction_[13]\.|released_before_containment$|retro_flag_completeness$)/;
// The reader takes AN-1 down on day 5 from 13:00 (478,800 s = 7,980 min) for 120 min, deciding at day 5 09:00 (464,400 s).
const DOWN = { kind: "analyzer_down", at: 464400, analyzer: "AN-1", from: 478800, length_min: 120 };
const HAND: Json = { maintenance: [{ analyzer: "AN-1", start: { value: 7980, unit: "min", ref: "A228" }, length: { value: 2, unit: "h", ref: "A096" } }] };

const digest = (a: unknown): Promise<string> => sha256Hex(canonicalJson(a));
/** The answer as the Break-out screen of S3 had it: the rows it showed, and none of the fields S4 batch 6 added. */
const s3Shape = (a: BreakoutAnswer): unknown => {
  if (!a.ok) return a;
  const out = structuredClone(a) as unknown as { result: { downstream?: boolean; needs: Record<string, string>; per_architecture: { reach: Record<string, boolean>; walk: Record<string, unknown>; rows: { metric: string }[] }[] } };
  delete out.result.downstream;
  delete out.result.needs.derivation;
  for (const p of out.result.per_architecture) {
    delete p.reach.derivation;
    delete p.walk.direction_2;
    p.rows = p.rows.filter((r) => S3_ROWS.test(r.metric));
  }
  return out;
};
const ask = (extra: Record<string, unknown> = {}, architectures: string[] = ARCHS, from = data): Promise<BreakoutAnswer> =>
  answerBreakout(from, { case: "sc12_medium_lot", architectures, seed: SEED, ...extra } as Parameters<typeof answerBreakout>[1]);

describe("no actions: the answer is the answer of the code before P5c, byte for byte", () => {
  it.each([["absent", {}], ["an empty list", { actions: [] }]])("Given %s Then the answer hashes to the pin, and projected to the shape of S3 to the pin of P5c", async (_n, extra) => {
    const answer = await ask(extra);
    expect(await digest(answer)).toBe(PIN);
    expect(await digest(s3Shape(answer))).toBe(PIN_S3);
  }, 120_000);
});

describe("with actions they are applied to the scenario of the case", () => {
  it("Given a maintenance window of AN-1 Then the answer is not the answer without it, and equals the answer for the case with the window written in by hand, deep", async () => {
    const withAction = await ask({ actions: [DOWN] });
    const handData = { ...data, breakout: { ...data.breakout!, scenarios: { ...data.breakout!.scenarios, sc12_medium_lot: patched(readJson<Json>("data", "scenarios", "sc12_medium_lot.json"), { fields: HAND }) } } };
    const byHand = await ask({}, ARCHS, handData);
    expect(withAction).toEqual(byHand);
    expect(await digest(withAction)).not.toBe(PIN);
  }, 180_000);

  it("Given a flag switched off on C Then the record of the answer is the derived architecture, named as the plant names it", async () => {
    const got = await ask({ actions: [{ kind: "set_flag", at: 464400, architecture: "c_context", flag: "audit_trail", on: false }] }, ["a_manual", "c_context"]);
    if (!got.ok) throw new Error(got.message);
    expect(got.result.architectures).toEqual(["a_manual", "c_context_minus_audit_trail"]);
    expect(got.result.per_architecture.map((a) => a.architecture)).toEqual(["a_manual", "c_context_minus_audit_trail"]);
  }, 180_000);
});

describe("the checks of the list, as plant_run makes them", () => {
  it.each([
    ["a list that is not a list", "down"],
    ["an entry that is not an object", [3]],
    ["an analyzer window with a length of zero", [{ ...DOWN, length_min: 0 }]],
  ])("Given %s Then it is invalid_spec", async (_n, actions) => {
    expect(await ask({ actions })).toMatchObject({ ok: false, code: "invalid_spec" });
  });

  it("Given a kind outside the table, a kind that acts on a record, a duplicate Then each is refused with its reason and the index of the entry", async () => {
    expect(await ask({ actions: [DOWN, { kind: "place_contamination", at: 464400, unit_id: "U01" }] })).toMatchObject({ ok: false, code: "refused", reason: "unknown_target", index: 1 });
    expect(await ask({ actions: [{ kind: "release", at: 464400 }] })).toMatchObject({ ok: false, code: "refused", reason: "closed_loop", index: 0 });
    expect(await ask({ actions: [DOWN, DOWN] })).toMatchObject({ ok: false, code: "refused", reason: "limit", index: 1 });
  });

  it("Given an action a rule of the run refuses Then it is refused with the reason and the index: an analyzer the case does not have, a window before the decision, a hall that is not named", async () => {
    expect(await ask({ actions: [{ ...DOWN, analyzer: "AN-9" }] })).toMatchObject({ ok: false, code: "refused", reason: "unknown_target", index: 0 });
    expect(await ask({ actions: [{ ...DOWN, from: 399960 }] })).toMatchObject({ ok: false, code: "refused", reason: "past", index: 0 });
    expect(await ask({ actions: [{ kind: "set_flag", at: 464400, architecture: "c_context", flag: "audit_trail", on: false }] }, ["a_manual"])).toMatchObject({ ok: false, code: "refused", reason: "unknown_target", index: 0 });
  });

  it("Given a capture path Then it is refused as unknown_target: the break-out records are made without the raw layer, and the action would be accepted and do nothing", async () => {
    const got = await ask({ actions: [{ kind: "set_capture_path", at: 464400, path: "adapter_ingest" }] });
    expect(got).toMatchObject({ ok: false, code: "refused", reason: "unknown_target", index: 0 });
    if (!got.ok) expect(got.message).toMatch(/raw layer/);
  });
});
