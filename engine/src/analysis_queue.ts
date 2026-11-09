// The queue policy of the L3 core (spec section 2.3): which waiting request is next in line. Plain data in, an index out: no machine, no clock, no event.
// S4 batch 2 adds the policy `method_grouping` (spec section 12.2, rule R5) here, so the choice of the next request has one home.

/** The order a queue is served in. */
export type QueuePolicy = "fifo" | "edf";

/** The parts of a queued entry the policy looks at. */
export interface Queued {
  request: { deadline_s?: number };
  arrival: number;
  seq: number;
}

/** `a` goes before `b`: under edf by deadline first (no deadline means never), then by arrival time, then by seq. */
const earlier = (policy: QueuePolicy, a: Queued, b: Queued): boolean => {
  if (policy === "edf") {
    const da = a.request.deadline_s ?? Infinity;
    const db = b.request.deadline_s ?? Infinity;
    if (da !== db) return da < db;
  }
  return a.arrival !== b.arrival ? a.arrival < b.arrival : a.seq < b.seq;
};

/** The index of the head of line of a non-empty queue. */
export const headIndex = (queue: readonly Queued[], policy: QueuePolicy): number => {
  let head = 0;
  queue.forEach((e, i) => {
    if (earlier(policy, e, queue[head] as Queued)) head = i;
  });
  return head;
};
