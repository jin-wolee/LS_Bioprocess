// The queue policy of the L3 core (spec section 2.3): which waiting request is next in line. Plain data in, an index out: no machine, no clock, no event.
// The policy `method_grouping` (S4, spec section 12.2, rule R5) is here too, so the choice of the next request has one home.

/** The order a queue is served in. `method_grouping` ignores deadlines and is chosen per machine (`groupedIndex`), the other two by the head of the queue (`headIndex`). */
export type QueuePolicy = "fifo" | "edf" | "method_grouping";

/** The parts of a queued entry the policy looks at. */
export interface Queued {
  request: { deadline_s?: number };
  arrival: number;
  seq: number;
  /** The method of the visit; absent when the visit names none. */
  method?: string;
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

/** The index of the earliest entry (arrival, then seq) that satisfies `keep`, or -1. */
const earliestWhere = (queue: readonly Queued[], keep: (e: Queued) => boolean): number => {
  let at = -1;
  queue.forEach((e, i) => {
    if (keep(e) && (at < 0 || earlier("fifo", e, queue[at] as Queued))) at = i;
  });
  return at;
};

/**
 * Policy `method_grouping` (rule R5, steps 2 and 3): the entry a machine with `loaded` takes from a non-empty queue. The earliest entry of the loaded method; a visit with no method
 * matches whatever is loaded, and a machine with nothing loaded matches everything. Only when none matches, the earliest entry of any method (the machine then pays the setup).
 */
export const groupedIndex = (queue: readonly Queued[], loaded: string | null): number => {
  const same = earliestWhere(queue, (e) => loaded === null || e.method === undefined || e.method === loaded);
  return same >= 0 ? same : earliestWhere(queue, () => true);
};
