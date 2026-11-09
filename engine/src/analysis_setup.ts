import { SEP } from "./rng.ts";

// The sequence-dependent setup of the L3 core (spec section 4.4): the seconds an instrument spends changing over from the method it has loaded to the method a visit needs.
// The table comes from the L3 input (`setup`, one entry per ordered pair of methods); this module reads it and holds no ledger value.

export interface SetupEntry {
  from_method: string;
  to_method: string;
  seconds: number;
}
/** Seconds by `from_method` + SEP + `to_method`. */
export type SetupTable = ReadonlyMap<string, number>;

export const setupTable = (entries: readonly SetupEntry[]): SetupTable => new Map(entries.map((s): [string, number] => [`${s.from_method}${SEP}${s.to_method}`, s.seconds]));

/** The setup before `visit` on `machine`: none for a visit with no method, an empty instrument or the method already loaded; a pair the table lacks is an input error. */
export const setupFor = (table: SetupTable, machine: { id: string; loaded: string | null }, visit: { method_id?: string }): number => {
  if (visit.method_id === undefined || machine.loaded === null || machine.loaded === visit.method_id) return 0;
  const s = table.get(`${machine.loaded}${SEP}${visit.method_id}`);
  if (s === undefined) throw new Error(`L3 input: no setup entry for ${machine.loaded} -> ${visit.method_id} on ${machine.id}`);
  return s;
};
