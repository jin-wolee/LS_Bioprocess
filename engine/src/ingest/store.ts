// The ingest store: what an adapter remembers between files (data_model section 7, rules active when ingest_idempotency is on). It is the only state of the parser, and it
// is passed in, so ingesting a set of files twice or in another order is a property of the function and the store (docs/prompts/20 Step 6).

export interface KnownRow {
  content: string;
  canonical_id: string;
}

export interface Version {
  canonical_id: string;
  /** What tells a reanalysis from a repeat of the same row: the injection and result id of a data system, else the row stamp and sample id. */
  tag: string;
  /** The instant the row stamp says, in UTC seconds, and the content of the row: what orders the versions (versions.ts). */
  at: number;
  content: string;
}

export interface IngestStore {
  /** idempotency_key, and the same key with the stamp read as a moment, to the first content seen. */
  keys: Map<string, KnownRow>;
  /** `<source>|<sample>|<analyte>|<measured_at>` to the versions of that measurement, version 1 first. */
  versions: Map<string, Version[]>;
  counter: number;
  /** Controller logs (S2e2, VR-025): the latest accepted `to_state` of each alarm or phase instance, by the instance key. A held row does not advance it. */
  states: Map<string, string>;
}

export const newStore = (): IngestStore => ({ keys: new Map(), versions: new Map(), counter: 0, states: new Map() });
