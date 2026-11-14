import { beforeAll, describe, expect, it } from "vitest";
import type { ObservableEvent } from "../../src/observe.ts";
import type { Investigation } from "../../src/record/investigate/investigate.ts";
import { BASE, byTime } from "../support/cell_stream.ts";
import { H, deviationOpened, equipmentUse, FX12E_MASTER, inoculationFrom, mediumAddition, routine, signal, unitStopped } from "../support/breakout_streams.ts";
import { nameOf, run } from "../support/investigate_setup.ts";

// S5 batch 2, external review row 11 (spec 11.8.2 rules S2, S9 and S11; 12.2 rule R10). The reviewer reported that a later signal's walk-back, which reads the dataset as
// recorded and not as the earlier signals left it, can version a result twice. It cannot: VR-022 skips a version that already has a successor. This guard pins that. The orchestrator
// kept the reading of the recorded dataset (it carries the author's ruling C22 and the typed FX12e table); that a later hold can name a result id an earlier retro-flag superseded is
// logged as a design question after v1.0 (docs/progress.md). Hand-typed, FX12e-like (engine/tests/support/breakout_streams.ts) with d1 2 h and d2 4 h: U01 signals at 10 h (decision
// 12 h), U02 at 20 h (decision 22 h); U01's confirming sample (12 h) reports not_detected at 13 h, so its holds are released at 13 + 4 = 17 h.

const confirmingOf = (unit: string, drawn: number, id: string): ObservableEvent[] => [
  { type: "confirm_sample_drawn", t: H(drawn), sample_id: id, unit_id: unit, batch_id: `B-${unit}`, operator_id: "OP-1", volume_ul: 2000, tests: [{ aliquot_id: `${id}-A1`, test: "bioburden", volume_ul: 2000 }] },
  { type: "confirm_result", t: H(drawn + 1), sample_id: id, aliquot_id: `${id}-A1`, test: "bioburden", outcome: "not_detected" },
];
const EVENTS = byTime([
  ...BASE,
  inoculationFrom("U01", "SL-1"), inoculationFrom("U02", "SL-2"),
  mediumAddition(1, "U01", "ML-1"), mediumAddition(1, "U02", "ML-2"), equipmentUse(5, "U01", "TL-1"), equipmentUse(9, "U02", "TL-1"),
  ...routine("U01", 1, 6), ...routine("U01", 2, 8), ...routine("U02", 1, 10), ...routine("U02", 2, 14),
  signal(10, "U01"), deviationOpened(10, "U01"), unitStopped(12, "U01"), signal(20, "U02"), unitStopped(22, "U02"),
  ...confirmingOf("U01", 12, "U01-CONF"), ...confirmingOf("U02", 22, "U02-SIG-CONF"),
]);

let out: Investigation;
beforeAll(() => {
  out = run(EVENTS, FX12E_MASTER, "C");
});

describe("S5 review 11: with several signals no result is superseded twice (the walk-back keeps reading the dataset as recorded)", () => {
  it("Given the first signal's holds on U01-S1 and U01-S2, released by a negative verdict at 17 h, before the second decision at 22 h Then no result is superseded by two versions", () => {
    const holds = (out.dataset.quality_hold ?? []).filter((h) => h.placed_at === H(12) && h.target_kind === "result");
    expect(holds.map((h) => [nameOf(out.dataset, h.target_kind, h.target_id), h.released_at]).sort()).toEqual([["result:U01-S1", H(17)], ["result:U01-S2", H(17)], ["result:U02-S1", H(17)]]);
    const superseding = out.dataset.result.filter((r) => r.supersedes !== null).map((r) => r.supersedes);
    expect(superseding.length).toBe(new Set(superseding).size);
    expect(out.dataset.result.filter((r) => r.hold_id != null && r.request_id.startsWith("U01-")).map((r) => `${r.request_id}/v${r.version}`).sort()).toEqual(["U01-S1/v2", "U01-S2/v2"]);
    expect(out.dataset.result.filter((r) => r.hold_id != null && r.request_id.startsWith("U02-")).map((r) => `${r.request_id}/v${r.version}`).sort()).toEqual(["U02-S1/v2", "U02-S2/v2"]);
  });
});
