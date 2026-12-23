import { describe, expect, it } from "vitest";
import type { SceneState, TubeState, VesselState } from "./scene_at.ts";
import { taggedVessels } from "./vessel_tags.ts";

// Which vessels wear their id (docs/design/plant_ui.md section 13.5): the ones in a state worth reading at the instant, and the ones the reader points at. A running, an idle and a harvested reactor, and one
// whose culture was only shifted in temperature, are not.

const plain: VesselState = { lamp: "running", shifted: false, feed: null, beacon: null, deviation: false, capTag: false };
const state = (vessels: Partial<VesselState>[], tubes: Pick<TubeState, "sample" | "phase">[] = []): SceneState =>
  ({ t: 0, lit: true, daylight: 1, vessels: vessels.map((v) => ({ ...plain, ...v })), analyzers: [], staff: [], tubes: tubes as TubeState[] }) as SceneState;
const UNIT_OF = [2, 0]; // sample 0 is of the third vessel, sample 1 of the first

describe("the vessels that wear their id", () => {
  it("Given running, idle, harvested and warmed vessels Then none does", () => {
    expect(taggedVessels(state([{}, { lamp: "idle" }, { lamp: "harvested" }, { shifted: true }]), UNIT_OF, [])).toEqual([]);
  });
  it("Given the daily feed of the rule, which reaches every running vessel in the same minutes Then none does; given a feed the reader scripted Then that vessel does", () => {
    expect(taggedVessels(state([{ feed: { scripted: false, progress: 0.1 } }, { feed: { scripted: true, progress: 0.1 } }]), UNIT_OF, [])).toEqual([1]);
  });
  it("Given a scripted feed, an alarm, a signal, a deviation, a skipped draw and a stopped vessel Then each does", () => {
    expect(taggedVessels(state([{ feed: { scripted: true, progress: 0.1 } }, { beacon: "alarm" }, {}, { beacon: "signal" }, { deviation: true }, { capTag: true }, { lamp: "stopped" }]), UNIT_OF, [])).toEqual([0, 1, 3, 4, 5, 6]);
  });
  it("Given a tube in the hand of an operator Then the vessel it was drawn from does; a tube on its way says nothing of its vessel", () => {
    expect(taggedVessels(state([{}, {}, {}], [{ sample: 0, phase: "hand" }, { sample: 1, phase: "transport" }]), UNIT_OF, [])).toEqual([2]);
  });
  it("Given the vessel the pointer is on and the one that is picked Then they do, once each", () => {
    expect(taggedVessels(state([{}, { deviation: true }, {}]), UNIT_OF, [1, 2, 1])).toEqual([1, 2]);
  });
});
