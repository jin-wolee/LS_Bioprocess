import { loadProfile } from "./profiles.ts";
import type { Profile, ProfileKind, ProfileLookup } from "./profiles.ts";

// Mixed fleets (ADR-0015, spec section 4.5): a profile per bay and a profile per analyzer. Routing rule B: an analyte has one profile, and a sample visits each distinct
// listed analyzer profile once, in the order of first appearance in the list, stage by stage. The plan is built here at load; the L3 core and the trace schema do not change
// (a visit names one group, an instrument carries one group). Nothing here branches on a profile id. The stages of a profile are read by the caller's `routeOf` (measure.ts),
// so this module stays out of the truth modules' import zone. S4 (spec 12.2 rule R5): an instrument is one per group of a profile's stages, so two stages that name one group are one
// instrument with two methods; which request visits which stage is the stage field `applies_to`, read where the visits are built (run.ts).

export interface Instrument {
  /** AN-1, AN-2, ... group by group and, inside a group, in the list order of the analyzers that have the group (spec 4.5.2). */
  id: string;
  /** The index in the plan of the first stage of the group this instrument serves: its group, and (rule R5) the method it starts with. */
  stage: number;
  /** The analyzer profile whose analyzer this instrument belongs to. */
  profile: string;
}

export interface Fleet<S> {
  /** The analyzer profile id of each analyzer, analyzer 1 first. */
  analyzers: string[];
  /** The stages a sample visits, in order (the route of the one profile when the fleet has one). */
  plan: S[];
  instruments: Instrument[];
}

/** The bays are the reactors in bays of `bay_size`; the last bay may be smaller (spec 4.5.1). */
export const bayCount = (reactors: number, baySize: number): number => Math.ceil(reactors / baySize);

const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** The parsed profile a list entry names; an id the lookup does not know is named by field and position. */
const named = (scenario: string, field: string, i: number, kind: ProfileKind, id: string, lookup: ProfileLookup): Profile => {
  let raw: unknown;
  try {
    raw = lookup(kind, id);
  } catch {
    raw = undefined;
  }
  if (raw === undefined || raw === null) throw new Error(`scenario ${scenario}: ${field}[${i}] names the ${kind} profile "${id}", which is not in the profile set`);
  return loadProfile(raw, kind);
};

/** The bioreactor profile of each bay (spec 4.5.2, 4.5.3). */
export const loadBays = (scenario: string, listed: readonly string[], shape: { reactors: number; baySize: number }, lookup: ProfileLookup): Profile[] => {
  const bays = bayCount(shape.reactors, shape.baySize);
  if (listed.length !== bays) {
    throw new Error(`scenario ${scenario}: bay_profiles names ${plural(listed.length, "bioreactor profile")} but the scenario has ${plural(bays, "bay")} (reactor_count ${shape.reactors} in bays of ${shape.baySize}); name one bioreactor profile per bay, bay 1 first (spec section 4.5)`);
  }
  return listed.map((id, i) => {
    const profile = named(scenario, "bay_profiles", i, "bioreactor", id, lookup);
    if (!profile.containers?.default) throw new Error(`profile ${profile.profile_id}: containers needs a default entry`);
    return profile;
  });
};

/** What the check of the two lists reads of an analyzer profile: its id and the stages of its route (the group of a stage and the analytes it measures). The profile catalogue of the page has this shape too. */
export interface FleetEntry {
  id: string;
  stages: { group: string; analytes: string[] }[];
}

/** One analyzer by its place in the list: the profile it lists and the position of its first appearance, analyzer 1 first. */
export interface FleetSeat {
  profile: string;
  analyzer: number;
}

/** A refusal of the two lists, as data (`fleetProblems`); `loadFleet` words the first one as a message. */
export type FleetProblem =
  | { kind: "shared_group"; group: string; first: FleetSeat; second: FleetSeat }
  | { kind: "shared_analyte"; analyte: string; first: FleetSeat; second: FleetSeat }
  | { kind: "unmeasured"; analyte: string; menu: string };

const entryOf = (profile: Profile): FleetEntry => ({
  id: profile.profile_id,
  stages: (profile.route ?? []).map((stage) => ({ group: stage.group, analytes: stage.analytes.map((a) => a.id) })),
});

const analytesOf = (entry: FleetEntry): string[] => [...new Set(entry.stages.flatMap((stage) => stage.analytes))];

/**
 * The problems of an analyzer list, in the order the loader meets them: a group name that belongs to two profiles, an analyte that two profiles measure (rule B), then the analytes of the menu
 * (the route of `profiles.analyzer`) that no profile measures. `analyzers` is the profile of each analyzer, analyzer 1 first; a profile listed twice is one pool and never clashes with itself.
 * Pure: it reads the entries and nothing else, so the loader below and the Setup page of the lab give the same verdict.
 */
export const fleetProblems = (analyzers: readonly FleetEntry[], menu: FleetEntry): FleetProblem[] => {
  const distinct = new Map<string, { entry: FleetEntry; analyzer: number }>();
  analyzers.forEach((entry, i) => {
    if (!distinct.has(entry.id)) distinct.set(entry.id, { entry, analyzer: i + 1 });
  });
  const problems: FleetProblem[] = [];
  const groupOf = new Map<string, FleetSeat>();
  for (const { entry, analyzer } of distinct.values()) {
    for (const stage of entry.stages) {
      const held = groupOf.get(stage.group);
      if (held !== undefined && held.profile !== entry.id) problems.push({ kind: "shared_group", group: stage.group, first: held, second: { profile: entry.id, analyzer } });
      groupOf.set(stage.group, { profile: entry.id, analyzer });
    }
  }
  const owner = new Map<string, FleetSeat>();
  for (const { entry, analyzer } of distinct.values()) {
    for (const a of analytesOf(entry)) {
      const held = owner.get(a);
      if (held === undefined) owner.set(a, { profile: entry.id, analyzer });
      else if (held.profile !== entry.id) problems.push({ kind: "shared_analyte", analyte: a, first: held, second: { profile: entry.id, analyzer } });
    }
  }
  for (const a of analytesOf(menu)) if (!owner.has(a)) problems.push({ kind: "unmeasured", analyte: a, menu: menu.id });
  return problems;
};

const messageOf = (problem: FleetProblem): string => {
  switch (problem.kind) {
    case "shared_group":
      return `analyzer profiles ${problem.first.profile} and ${problem.second.profile} both name the group ${problem.group}; a group is the pool of one stage of one profile, so the names must differ`;
    case "shared_analyte":
      return `the analyte ${problem.analyte} is measured by both ${problem.first.profile} (analyzer ${problem.first.analyzer}) and ${problem.second.profile} (analyzer ${problem.second.analyzer}); in this build an analyte has one profile (spec section 4.5, routing rule B)`;
    case "unmeasured":
      return `the analyte ${problem.analyte} is requested (it is in the route of profiles.analyzer, ${problem.menu}) but no analyzer profile in analyzer_profiles measures it; list an analyzer with a profile that does, or change profiles.analyzer (spec section 4.5)`;
  }
};

/** What this module reads of a stage of the plan: its group, and its method and analytes to name it in a message. */
interface PlanStage {
  group: string;
  method_id?: string;
  analytes: { id: string }[];
}

const fleetOf = <S extends PlanStage>(analyzers: string[], distinct: readonly Profile[], routeOf: (profile: Profile) => S[]): Fleet<S> => {
  const plan: S[] = [];
  const firsts = new Map<string, number[]>(); // per profile, the plan index of the first stage of each of its groups, in order
  for (const profile of distinct) {
    const stages = routeOf(profile);
    const seen = new Set<string>();
    const first: number[] = [];
    stages.forEach((st, k) => {
      if (!seen.has(st.group)) first.push(plan.length + k);
      seen.add(st.group);
    });
    firsts.set(profile.profile_id, first);
    plan.push(...stages);
  }
  const depth = Math.max(...[...firsts.values()].map((f) => f.length));
  const instruments: Instrument[] = [];
  for (let g = 0; g < depth; g++) {
    for (const profile of analyzers) {
      const stage = (firsts.get(profile) as number[])[g];
      if (stage !== undefined) instruments.push({ id: `AN-${instruments.length + 1}`, stage, profile });
    }
  }
  return { analyzers, plan, instruments };
};

/** The name of a stage in a message: its method, or its analytes when it names none. */
const stageName = (st: PlanStage): string => st.method_id ?? st.analytes.map((a) => a.id).join("+");

/** Rule R14: the raw layer maps one instrument to one stage, so it is refused for a group that holds two stages of one instrument (`plan` is `Fleet.plan`). */
export const refuseRawSharedGroup = (scenario: string, plan: readonly PlanStage[]): void => {
  const held = new Map<string, PlanStage>();
  for (const st of plan) {
    const other = held.get(st.group);
    if (other !== undefined) {
      throw new Error(`scenario ${scenario}: raw_layer cannot be combined with the group ${st.group}, which holds the stages ${stageName(other)} and ${stageName(st)} of one instrument; the raw layer maps one instrument to one stage (spec section 12.2, rule R14)`);
    }
    held.set(st.group, st);
  }
};

/** What the staffing check reads of a stage of the plan: its seconds of service and the changeover its group's profile states (A030). */
interface TimedStage extends PlanStage {
  service_s: number;
  setup_s?: number;
}

/** The staffed windows of the roster in seconds (A201): from `start_s` to the end of a weekday and to the end of a weekend day. */
interface StaffedRoster {
  start_s: number;
  endWeekday_s: number;
  endWeekend_s: number;
}

/**
 * Spec 2.3: a run is checked against the windows over its whole occupancy, setup plus service, so a visit longer than every staffed window of the roster could never start inside staffing; it would start
 * after the last window the run generates, outside the roster (S5 review finding 3). The longest visit of a group is its longest service plus the changeover of its profile (A030) when the group holds two
 * methods, since a visit of either can follow the other. The loader refuses the first group whose longest visit is longer than both windows, naming its first instrument, the visit and the window.
 */
export const refuseUnstaffableVisit = (scenario: string, fleet: Fleet<TimedStage>, roster: StaffedRoster): void => {
  const weekday_s = roster.endWeekday_s - roster.start_s;
  const weekend_s = roster.endWeekend_s - roster.start_s;
  for (const group of new Set(fleet.plan.map((st) => st.group))) {
    const stages = fleet.plan.filter((st) => st.group === group);
    const changes = new Set(stages.flatMap((st) => (st.method_id === undefined ? [] : [st.method_id]))).size > 1;
    const length = (st: TimedStage): number => st.service_s + (changes ? (st.setup_s ?? 0) : 0);
    const longest = stages.reduce((a, b) => (length(b) > length(a) ? b : a));
    if (length(longest) <= Math.max(weekday_s, weekend_s)) continue;
    const analyzer = fleet.instruments.find((i) => (fleet.plan[i.stage] as TimedStage).group === group)?.id ?? group;
    const setup = length(longest) - longest.service_s;
    throw new Error(
      `scenario ${scenario}: the longest visit on analyzer ${analyzer} (group ${group}) is ${stageName(longest)}, ${length(longest)} s (${setup} s of changeover and ${longest.service_s} s of service), and no staffed window of the roster is that long: ` +
        `a weekday's is ${weekday_s} s and a weekend day's ${weekend_s} s (A201), so the visit could never start inside staffing (spec section 2.3)`,
    );
  }
};

/**
 * The fleet of a scenario. `listed` is `analyzer_profiles`; absent, every analyzer takes the scenario's analyzer profile (`menu`) and the fleet is what it always was.
 * With a list: the length is `analyzer_count`; a group name belongs to one profile; every analyte of the menu (the route of `profiles.analyzer`) is measured by some
 * listed analyzer; no analyte is measured by two listed profiles (rule B), which also keeps the noise keys of one sample apart (the key names the analyte).
 */
export const loadFleet = <S extends PlanStage>(scenario: string, listed: readonly string[] | undefined, menu: Profile, count: number, lookup: ProfileLookup, routeOf: (profile: Profile) => S[]): Fleet<S> => {
  if (listed === undefined) return fleetOf(Array.from({ length: count }, () => menu.profile_id), [menu], routeOf);
  if (listed.length !== count) {
    throw new Error(`scenario ${scenario}: analyzer_profiles names ${plural(listed.length, "analyzer profile")} but analyzer_count is ${count}; name one analyzer profile per analyzer, analyzer 1 first (spec section 4.5)`);
  }
  const loaded = new Map<string, Profile>();
  const parsed = listed.map((id, i) => {
    const profile = named(scenario, "analyzer_profiles", i, "analyzer", id, lookup);
    if (!loaded.has(profile.profile_id)) loaded.set(profile.profile_id, profile);
    return profile;
  });
  const [problem] = fleetProblems(parsed.map(entryOf), entryOf(menu));
  if (problem !== undefined) throw new Error(`scenario ${scenario}: ${messageOf(problem)}`);
  return fleetOf(parsed.map((p) => p.profile_id), [...loaded.values()], routeOf);
};
