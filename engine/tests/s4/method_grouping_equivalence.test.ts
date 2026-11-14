import { describe, expect, it } from "vitest";
import { canonicalJsonl } from "../../src/trace.ts";
import { runOf } from "../support/scenarios.ts";

// S4 batch 7b1, review finding AE-6 (spec 12.2 rule R5, step 2): on a group whose visits name one method, or none, every entry matches the loaded method, so `method_grouping` takes the earliest entry by
// (arrival, seq) as FIFO does, and no setup exists. The two policies therefore give byte-identical truth logs on every scenario before S4: the default scenario (the all-in-one, group AIO, no method) and
// sc05 (one analyzer down, the same profile). Nothing is read off a run to set the expectation: equality of the two canonical logs is the rule.

const SEEDS = [1, 2, 3];

describe.each(["default", "sc05_one_analyzer_down"])("method_grouping on %s (one method per group): the truth log is FIFO's, byte for byte", (name) => {
  it.each(SEEDS)("Given seed %i When the scenario runs under FIFO and under method_grouping Then the two canonical JSONL logs are identical", (seed) => {
    const fifo = runOf(name, { seed, queue_policy: "fifo" });
    const grouped = runOf(name, { seed, queue_policy: "method_grouping" });
    expect([fifo.l3Input.policy, grouped.l3Input.policy]).toEqual(["fifo", "method_grouping"]);
    expect(fifo.l3Input.setup).toEqual([]);
    expect(fifo.events.length).toBeGreaterThan(1000);
    expect(canonicalJsonl(grouped.events) === canonicalJsonl(fifo.events)).toBe(true);
  });
});
