import { describe, expect, it } from "vitest";
import { en } from "./en.ts";
import { ko } from "./ko.ts";

// A text names only what is on the page beside it (bugs B14 and B15 of the sweep of 2026-12-24): without WebGL there is no scene, no camera, no floor with controls under it, no card to open and no bar of actions, so
// the texts of that page do not send the reader to them; and the address of a challenge holds no seed, so the challenge does not say that it does. The words looked for are typed by hand in both languages.

const WITHOUT_WEBGL = ["plant.lead.text", "plant.objects.lead.text", "plant.nowebgl.heading", "plant.nowebgl.notice", "plant.time.text.note"] as const;

describe("the plant without WebGL", () => {
  it.each(WITHOUT_WEBGL)("%s names no control that only the scene has", (key) => {
    expect(en[key]).not.toMatch(/under the floor|camera|opened to read|takes your actions|panel|\bplay\b/i);
    expect(ko[key]).not.toMatch(/바닥 아래|카메라|카드를 열|조작을 내리|패널|재생/);
  });

  it("Given its lead Then it names the scenario and says what the reader can do there: move the clock and read the plant at it", () => {
    for (const d of [en, ko]) expect(d["plant.lead.text"]).toContain("{scenario}");
    expect(en["plant.lead.text"]).toMatch(/slider/);
    expect(ko["plant.lead.text"]).toMatch(/슬라이더/);
  });
});

describe("the challenge", () => {
  it("Given the note on the honour system Then it does not say that the seed is in the link: the address of a challenge has none", () => {
    expect(en["challenge.honour"]).not.toMatch(/link/i);
    expect(ko["challenge.honour"]).not.toMatch(/링크/);
    expect(en["challenge.honour"]).toMatch(/the seed is on the page/);
    expect(ko["challenge.honour"]).toMatch(/시드가 화면에 보이므로/);
  });
});
