import type { SceneState } from "./scene_at.ts";

// Which vessels wear their id in the scene (docs/design/plant_ui.md section 13.5): the ones in a state worth reading at the instant (a draw in progress, a feed the reader
// scripted, a beacon, a deviation, a skipped draw, stopped; the daily feed of the rule reaches every running vessel in the same minutes, and its line says it) and the ones the reader points at (the pointer, the focus of a button of the objects list, the pick). A pure function of the state of the scene.

/** `unitOf` gives the vessel of each sample of the plan; `pointed` the vessels the reader points at. The indices come back in order, once each. */
export const taggedVessels = (state: SceneState, unitOf: readonly number[], pointed: readonly number[]): number[] => {
  const tagged = new Set(pointed);
  for (const [i, v] of state.vessels.entries()) if (v.feed?.scripted === true || v.beacon !== null || v.deviation || v.capTag || v.lamp === "stopped") tagged.add(i);
  for (const t of state.tubes) if (t.phase === "hand") tagged.add(unitOf[t.sample] as number);
  return [...tagged].sort((a, b) => a - b);
};
