import type { Event } from "../generated/event.schema";
import type { Metrics, Ratio } from "../generated/metrics.schema";
import type { StaffedRoster } from "./config.ts";
import { ratio } from "./ratio.ts";
import { quantile } from "./stats.ts";
import { secondsWithin, staffedDays, utilisation } from "./utilisation.ts";

// The SC15 metrics of one run (spec 12.5, additive to section 8): what one HPLC costs when titer and SEC purity share it. All four are truth quantities read from the truth log, so they are the same in every
// architecture. The HPLC is the group that holds two or more methods among the visits the truth run asks for (rule R5: one instrument per group, a setup between the methods). Plain data in, so a hand-typed
// log (FX15) and a real run enter the same way.

export interface SharedHplcInput {
  /** The truth log. */
  events: readonly Event[];
  /** The requests the truth run asks for (the L3 input): the draw instant of each and the group and method of each visit, in route order. */
  requests: readonly { request_id: string; sampled_s?: number; visits: readonly { group: string; method_id?: string }[] }[];
  /** The instruments with their group. */
  analyzers: readonly { id: string; group: string }[];
  /** The analyzer profile of each instrument, by instrument id (spec 4.5.6). */
  profiles: Readonly<Record<string, string>>;
  /** The horizon in days (it may end inside a day) and the roster that staffs it. */
  days: number;
  roster: StaffedRoster;
}

type Pair = NonNullable<Metrics["metrics"]["utilisation"]["by_profile"]>[number];

export interface MethodHoldTime {
  /** First-attempt visits of the method that started over those the truth run asks for. */
  started: Ratio;
  /** Over the started visits only, with the started share beside them. */
  median_s: number | null;
  p90_s: number | null;
}

export interface SharedHplcMetrics {
  /** The group of the shared HPLC. */
  group: string;
  /** `hold_time` of the HPLC visit by method: run start minus the draw of its sample (data_model section 5), so the SEC visit of a pool sample contains its titer visit, the wait and the setup. */
  hold_time: Record<string, MethodHoldTime>;
  /** Runs of the HPLC with a setup above 0 that begins inside the horizon, over the staffed days of the horizon. */
  changeovers: Ratio;
  /** Setup seconds over busy seconds of the HPLC (setup included), pooled over its instruments; both cut at the end of the horizon. */
  setup_share: Ratio;
  /** Utilisation of the HPLC's profile, in both windows and with and without setup (spec 4.5.6); the busy intervals are cut at the end of the horizon. */
  utilisation: Pair;
}

const fail = (why: string): never => {
  throw new Error(`shared HPLC: ${why}`);
};

/** The one group that holds two or more methods among the visits asked for. */
const sharedGroup = (requests: SharedHplcInput["requests"]): string => {
  const methods = new Map<string, Set<string>>();
  for (const v of requests.flatMap((r) => r.visits)) if (v.method_id !== undefined) methods.set(v.group, (methods.get(v.group) ?? new Set()).add(v.method_id));
  const shared = [...methods].filter(([, m]) => m.size >= 2).map(([g]) => g);
  if (shared.length === 0) return fail("no group of the fleet holds two methods, so there is no shared instrument to measure");
  return shared.length === 1 ? (shared[0] as string) : fail(`the groups ${shared.join(", ")} each hold two methods; the metrics take one shared instrument`);
};

export const sharedHplcMetrics = (input: SharedHplcInput): SharedHplcMetrics => {
  const group = sharedGroup(input.requests);
  const hplc = new Set(input.analyzers.filter((a) => a.group === group).map((a) => a.id));
  const profiles = new Set([...hplc].map((id) => input.profiles[id]));
  if (profiles.size !== 1 || profiles.has(undefined)) fail(`the instruments of ${group} must all appear in the profile map, with one and the same analyzer profile`);

  // the first attempt of each visit: the instant its run started
  const started = new Map<string, number>();
  for (const e of input.events) if (e.type === "run_started" && e.attempt === 1) started.set(`${e.request_id}/${e.visit}`, e.t);
  const holds = new Map<string, { asked: number; holds: number[] }>();
  for (const r of input.requests) {
    r.visits.forEach((v, i) => {
      if (v.group !== group) return;
      const method = v.method_id ?? "unspecified";
      const entry = holds.get(method) ?? { asked: 0, holds: [] };
      const run = started.get(`${r.request_id}/${i + 1}`);
      if (run !== undefined) entry.holds.push(run - (r.sampled_s ?? fail(`request ${r.request_id} has no draw instant (sampled_s)`)));
      holds.set(method, { asked: entry.asked + 1, holds: entry.holds });
    });
  }

  // busy and setup seconds of the completed visits of the HPLC instruments, each interval cut at the end of the horizon because the denominators count the horizon only (S5 review finding 6); a changeover
  // is a visit with a setup above 0 whose setup begins before the horizon ends
  const horizon = Math.round(input.days * 86400);
  const loaded = new Map<string, number>();
  const running = new Map<string, number>();
  let busy = 0;
  let setup = 0;
  let changeovers = 0;
  for (const e of input.events) {
    if (e.type !== "visit_started" && e.type !== "run_started" && e.type !== "visit_finished") continue;
    if (!hplc.has(e.analyzer)) continue;
    const key = `${e.request_id}/${e.attempt}/${e.visit}`;
    if (e.type === "visit_started") loaded.set(key, e.t);
    else if (e.type === "run_started") running.set(key, e.t);
    else {
      const from = loaded.get(key) ?? e.t;
      busy += secondsWithin(input.days, from, e.t);
      const s = (running.get(key) ?? e.t) - from;
      setup += secondsWithin(input.days, from, from + s);
      if (s > 0 && from < horizon) changeovers += 1;
    }
  }

  const by_profile = utilisation(input.events, { analyzers: input.analyzers.length, days: input.days, roster: input.roster, profiles: input.profiles, clipped: true }).by_profile ?? [];
  return {
    group,
    hold_time: Object.fromEntries([...holds].sort(([a], [b]) => (a < b ? -1 : 1)).map(([method, h]) => [method, {
      started: ratio(h.holds.length, h.asked, `first-attempt visits of ${method} on the ${group} that the truth run asks for`),
      median_s: quantile(h.holds, 0.5), p90_s: quantile(h.holds, 0.9),
    }])),
    changeovers: ratio(changeovers, staffedDays(input.roster, input.days), `staffed days of the horizon: the days on which the roster has a staffed window (a day cut by the horizon end counts as one)`),
    setup_share: ratio(setup, busy, `busy seconds of the ${group} instruments, setup included (completed visits)`),
    utilisation: by_profile.find((p) => p.profile === [...profiles][0]) ?? fail("no utilisation entry for the profile of the shared instruments"),
  };
};
