import { describe, expect, it } from "vitest";
import { addressFor } from "./address.ts";
import { askFromQuery, plantFromQuery, plantQuery, sameSpec } from "./link.ts";
import type { Known } from "./link.ts";
import { openingOf } from "./opening.ts";
import { DEFAULT_PLANT } from "./spec.ts";
import { TOUR_SPEC } from "./tour.ts";

// The key `follow` of the plant link (docs/design/plant_ui.md section 14.6): the sample the plant opens following, read like the other keys and written into the address by the rule of the actions. Expected strings
// are typed by hand.

const KNOWN: Known = { scenarios: ["default", "sc03_feed_in_gap"], architectures: ["a_manual", "b_lims_lite", "c_context"], breakout: { cases: ["sc12_medium_lot"], seed: 9013, architectures: ["a_manual"] } };
const SC3 = "scenario=sc03_feed_in_gap&arch=a_manual,b_lims_lite,c_context&seed=1";

describe("the key follow of a plant link", () => {
  it("Given a run, an instant and a sample Then the link has the sample after the instant", () => {
    expect(plantQuery(TOUR_SPEC, { engine: "9.9.9", t: 901277, follow: "U03-D10-2" })).toBe(`${SC3}&t=901277&follow=U03-D10-2&schema=1&engine=9.9.9`);
    expect(plantQuery(TOUR_SPEC, { engine: "9.9.9", follow: null })).toBe(`${SC3}&schema=1&engine=9.9.9`);
  });
  it("Given that link Then it gives the run, the instant and the sample back, with nothing to say", () => {
    const link = plantFromQuery(plantQuery(TOUR_SPEC, { engine: "9.9.9", t: 901277, follow: "U03-D10-2" }), KNOWN);
    expect([link.spec, link.t, link.follow, link.notes]).toEqual([TOUR_SPEC, 901277, "U03-D10-2", []]);
  });
  it("Given a link without the key Then no sample is followed", () => {
    expect(plantFromQuery(SC3, KNOWN).follow).toBeNull();
  });
  it.each(["", "U03 D10", "<b>", "x".repeat(65)])("Given the value %j, which is no sample id Then none is followed and the note names the key", (value) => {
    const link = plantFromQuery(`${SC3}&follow=${encodeURIComponent(value)}`, KNOWN);
    expect(link.follow).toBeNull();
    expect(link.notes).toEqual([{ field: "follow", given: value.slice(0, 64) }]);
  });
  it("Given a break-out case Then the key is read as in any link; given a case the build does not offer Then nothing of the link is", () => {
    expect(askFromQuery("case=sc12_medium_lot&follow=U01-D03-1", KNOWN).follow).toBe("U01-D03-1");
    expect(askFromQuery("case=nonesuch&follow=U01-D03-1", KNOWN).follow).toBeNull();
  });
  it("Given two links that differ in the sample alone Then they are the same run: nothing is asked of the Worker again", () => {
    expect(sameSpec(plantFromQuery(`${SC3}&follow=U03-D10-2`, KNOWN).spec, plantFromQuery(SC3, KNOWN).spec)).toBe(true);
  });
});

describe("the address while a sample is followed", () => {
  const plain = "#/plant";
  const held = `#/plant?${SC3}&follow=U03-D10-2&schema=1&engine=9.9.9`;
  it("Given the mode is entered Then the address holds the run and the sample, and no instant", () => {
    expect(addressFor(TOUR_SPEC, "9.9.9", plain, "U03-D10-2")).toBe(held);
  });
  it("Given an address that already says it, an instant and all Then it is left as it is", () => {
    expect(addressFor(TOUR_SPEC, "9.9.9", held, "U03-D10-2")).toBeNull();
    expect(addressFor(TOUR_SPEC, "9.9.9", `#/plant?${SC3}&t=901277&follow=U03-D10-2`, "U03-D10-2")).toBeNull();
  });
  it("Given another sample, or the mode left Then the address says so", () => {
    expect(addressFor(TOUR_SPEC, "9.9.9", held, "U04-D10-2")).toBe(held.replace("U03", "U04"));
    expect(addressFor(TOUR_SPEC, "9.9.9", held, null)).toBe(`#/plant?${SC3}&schema=1&engine=9.9.9`);
  });
  it("Given a reader who has done nothing Then the address is not touched, as before", () => {
    expect(addressFor(DEFAULT_PLANT, "9.9.9", plain, null)).toBeNull();
    expect(addressFor(DEFAULT_PLANT, "9.9.9", "#/plant?scenario=default&t=305626", null)).toBeNull();
  });
  it("Given an action and a followed sample Then the address holds both", () => {
    const acted = { ...TOUR_SPEC, actions: [{ kind: "add_feed" as const, at: 291600, unit_id: "U03" }] };
    const next = addressFor(acted, "9.9.9", held, "U03-D10-2") as string;
    expect(next).toContain("actions=");
    expect(next).toContain("&follow=U03-D10-2&");
  });
});

describe("where the clock opens for a link that follows a sample", () => {
  const base = { resume: null, epoch: 1, linkT: null, viewT: null, horizon: 1_000_000 };
  it("Given no instant in the link Then at the instant its way is whole", () => {
    expect(openingOf({ ...base, followT: 901277 })).toEqual({ t: 901277, fault: null, play: null });
  });
  it("Given an instant in the link, or the one the reader left at Then that one", () => {
    expect(openingOf({ ...base, linkT: 900000, followT: 901277 }).t).toBe(900000);
    expect(openingOf({ ...base, viewT: 900500, followT: 901277 }).t).toBe(900500);
  });
});
