import type { Profile, ProfileLookup } from "../../../profiles.ts";
import { loadProfile } from "../../../profiles.ts";
import { loadScenario } from "../../../scenario.ts";
import type { ScenarioConfig } from "../../../scenario.ts";
import type { CapturePath } from "../../../raw/types.ts";

// What the lab Worker holds: parsed JSON only. The engine reads no file (spec section 3), so src/worker/data.ts imports the files and hands them over as they are.

export interface LabData {
  /** The parsed scenario documents by scenario_id: the ones the lab offers. */
  scenarios: Readonly<Record<string, unknown>>;
  /** The parsed profiles the scenarios and the Setup lists can name. */
  lookup: ProfileLookup;
  /** The same profiles as a list, for the catalogue of `ready` (bioreactor, analyzer and staff profiles). */
  profiles: readonly unknown[];
  /** The parsed analyzer dialects by dialect_id: the raw layer needs them when a run names a capture path. */
  dialects: Readonly<Record<string, unknown>>;
  /** The parsed preset documents, A, B and C in this order. */
  architectures: readonly unknown[];
  /** The parsed evaluation settings. */
  evaluation: unknown;
  /** The parsed experiment 1 config: its seed list is the list the Setup page offers (A103). */
  experiment: unknown;
  /** The lab's own inputs for the raw layer (the calendar anchor and the instruments' zone, A161). */
  rawLayer: unknown;
  /** The decision variant of the challenge (lab_ui.md section 9): SC8, which the Setup picker does not offer, and the parsed experiment 2 config (its seed list). Absent: the variant is not offered. */
  decision?: { scenario: unknown; experiment: unknown };
  /** The Break-out screen (lab_ui.md section 3, S3g): the SC12 scenarios by scenario id, the event-type profiles they name and the parsed SC12 config (its seed list). Absent: the build does not offer the screen. */
  breakout?: { scenarios: Readonly<Record<string, unknown>>; profiles: readonly unknown[]; experiment: unknown };
  /**
   * The SC15 config (S4 batch 6b, lab_ui.md section 27, item 8): the parsed `experiments/sc15.json`, whose cases run on a scenario and a profile that `scenarios` and `lookup` bundle too. Absent: the build refuses
   * the pool-genealogy and shared-HPLC reports (the public build while a source of their inputs is below main-reread), and bundles none of those files.
   */
  pool?: { sharedHplc: unknown };
}

/** The parts of a RunSpec that change the scenario beyond its settings. */
export interface ScenarioExtras {
  bay_profiles?: readonly string[];
  analyzer_profiles?: readonly string[];
  capture_path?: CapturePath;
}

export interface ScenarioDoc {
  settings: Record<string, { value: number; unit: string; ref: string }>;
  profiles: Record<string, string>;
  [field: string]: unknown;
}

interface RawLayerDoc {
  calendar_anchor: string;
  device_zone_h: { value: number; unit: string; ref: string };
}

/** The parsed document of a bundled scenario; the caller has checked the id. */
export const scenarioDoc = (data: LabData, id: string): ScenarioDoc => data.scenarios[id] as ScenarioDoc;

export const rawLayerDoc = (data: LabData): RawLayerDoc => data.rawLayer as RawLayerDoc;

/**
 * The scenario with the `value` of named settings replaced (unit and ref stay), the profile lists set when given, the raw layer switched on when a capture path is named, and the
 * run seed set. A name the scenario lacks throws, as loading a bad scenario does; so do the engine's own checks of the lists (spec section 4.5.3), with the engine's message.
 */
export const scenarioConfig = (data: LabData, id: string, settings: Readonly<Record<string, number>>, seed: number, extras: ScenarioExtras = {}): ScenarioConfig =>
  ({ ...loadScenario(scenarioDocument(data, id, settings, extras), data.lookup), seed });

/** A capture path named: the raw layer on, with the calendar anchor and the instruments' zone of the lab's own inputs (A161). */
export const useCapturePath = (data: LabData, doc: ScenarioDoc, path: CapturePath): void => {
  const raw = rawLayerDoc(data);
  doc.raw_layer = true;
  doc.calendar_anchor = raw.calendar_anchor;
  doc.settings.device_zone_h = structuredClone(raw.device_zone_h);
  doc.capture_path = path;
};

/** The scenario document of `scenarioConfig` before it is loaded: a copy of the bundled one with the settings and the extras applied. */
export const scenarioDocument = (data: LabData, id: string, settings: Readonly<Record<string, number>>, extras: ScenarioExtras = {}): ScenarioDoc => {
  const doc = structuredClone(data.scenarios[id]) as ScenarioDoc;
  for (const [name, value] of Object.entries(settings)) {
    const setting = doc.settings[name];
    if (!setting) throw new Error(`scenario ${id}: no setting ${name}`);
    setting.value = value;
  }
  if (extras.bay_profiles) doc.bay_profiles = [...extras.bay_profiles];
  if (extras.analyzer_profiles) doc.analyzer_profiles = [...extras.analyzer_profiles];
  if (extras.capture_path) useCapturePath(data, doc, extras.capture_path);
  return doc;
};

/** The analyzer profiles of a run in the order of the plan (spec section 4.5.4): the distinct listed profiles, or the scenario's own when no list is given. */
export const analyzerPlan = (data: LabData, id: string, listed?: readonly string[]): Profile[] =>
  [...new Set(listed ?? [scenarioDoc(data, id).profiles.analyzer])].map((profile) => loadProfile(data.lookup("analyzer", profile as string), "analyzer"));
