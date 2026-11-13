import { describe, expect, it } from "vitest";
import { readyOf } from "../../src/experiments/assembly/lab/ready.ts";
import { en } from "../../../src/i18n/en.ts";
import { ko } from "../../../src/i18n/ko.ts";
import { labData } from "../support/lab_data.ts";
import { decisionData } from "./decision_data.ts";

// docs/design/lab_ui.md section 4 and spec section 4.5.6: the full `ready` payload. Expected values are typed by hand from the preset table of spec section 5, the evaluation
// file, the experiment config and the profile files (bundle ids A065 to A073); the lab function is not their source.

const FLAGS = ["system_issued_id", "two_clocks", "available_at", "instrument_state_snapshot", "append_only_versions", "write_time_keys", "ingest_idempotency", "audit_trail", "material_lot_links", "equipment_links", "derivation_links"];
const data = labData();
const ready = readyOf(data);

describe("ready: what the Setup page is built from", () => {
  it("Given the bundle Then the scenarios are the four of S3 and the pool genealogy of S4, in this order", () => {
    expect(ready.scenarios.map((s) => s.id)).toEqual(["default", "sc02_shift_burst", "sc03_feed_in_gap", "sc05_one_analyzer_down", "sc10_pool_genealogy"]);
  });

  it("Given a scenario with a list of analyzer profiles of its own (SC10: the all-in-one beside the shared HPLC) Then ready carries the list, and the others carry none", () => {
    expect(ready.scenarios.find((s) => s.id === "sc10_pool_genealogy")?.analyzer_profiles).toEqual(["allinone_atline", "hplc_titer_sec"]);
    for (const s of ready.scenarios.filter((x) => x.id !== "sc10_pool_genealogy")) expect(s, s.id).not.toHaveProperty("analyzer_profiles");
  });

  it("Given the experiment config and the evaluation file Then min_seeds is the A103 value and the seed list is the whole list of experiment 1 (30 neutral integers)", () => {
    expect(ready.min_seeds).toBe(20);
    expect(ready.seed_list).toHaveLength(30);
    expect(ready.seed_list.slice(0, 5)).toEqual([1009, 1103, 1259, 1381, 1511]);
    expect(ready.seed_list.at(-1)).toBe(4789);
  });

  it("Given the evaluation file Then the four inputs of the metrics are listed with their ledger ids", () => {
    expect(ready.evaluation).toEqual([
      { name: "sla_hold_threshold_min", value: 30, unit: "min", ref: "A097" },
      { name: "staffed_window_h", value: 10, unit: "h", ref: "A098" },
      { name: "hold_limit_min", value: 30, unit: "min", ref: "A046" },
      { name: "min_seeds", value: 20, unit: "seeds", ref: "A103" },
    ]);
  });

  it("Given the presets and the ablations Then ready says which records each variant of the challenge can show (typed from the flag table: system_issued_id prevents the label error, write_time_keys the re-key, ingest_idempotency the replay)", () => {
    const shown = (r: typeof ready) => r.challenge_records.map((c) => `${c.id}:${c.sample ? "S" : "-"}${c.decision ? "D" : "-"}`);
    // the sample variant needs a drawn type the record does not prevent; the decision variant needs the label error not to be prevented, and the SC8 bundle
    expect(shown(readyOf(decisionData()))).toEqual([
      "a_manual:SD", "b_lims_lite:S-", "c_context:--",
      "c_context_minus_system_issued_id:SD", "c_context_minus_two_clocks:--", "c_context_minus_available_at:--", "c_context_minus_instrument_state_snapshot:--",
      "c_context_minus_append_only_versions:--", "c_context_minus_write_time_keys:S-", "c_context_minus_ingest_idempotency:S-", "c_context_minus_audit_trail:--",
      "c_context_minus_material_lot_links:--", "c_context_minus_equipment_links:--", "c_context_minus_derivation_links:--",
    ]);
    expect(shown(ready).map((x) => x.slice(-2))).toEqual(["S-", "S-", "--", "S-", "--", "--", "--", "--", "S-", "S-", "--", "--", "--", "--"]); // no SC8 bundle: no decision variant
  });

  it("Given a build without the SC8 bundle Then only the sample variant is offered (the page never assumes a variant exists)", () => {
    expect(ready.challenge_variants).toEqual(["sample"]);
  });

  it("Given the ready payload Then it is plain data: a JSON round trip changes nothing", () => {
    expect(JSON.parse(JSON.stringify(ready))).toEqual(ready);
  });
});

describe("ready: presets and the ablations of C", () => {
  it("Given A, B and C Then the list is the three presets and then C with each flag off, in flag order, the base taken from the data", () => {
    expect(ready.presets.map((p) => p.id)).toEqual(["a_manual", "b_lims_lite", "c_context", ...FLAGS.map((f) => `c_context_minus_${f}`)]);
    expect(ready.presets.map((p) => p.role)).toEqual(["preset", "preset", "preset", ...FLAGS.map(() => "ablation")]);
    expect(ready.presets.map((p) => p.ablated_flag)).toEqual([null, null, null, ...FLAGS]);
  });

  it("Given the preset table of spec section 5 Then A has no flag on, B has system_issued_id, ingest_idempotency, audit_trail and equipment_links on, C has all eleven", () => {
    const on = (id: string): string[] => Object.entries(ready.presets.find((p) => p.id === id)?.flags ?? {}).filter(([, v]) => v).map(([k]) => k);
    expect(on("a_manual")).toEqual([]);
    expect(on("b_lims_lite")).toEqual(["system_issued_id", "ingest_idempotency", "audit_trail", "equipment_links"]);
    expect(on("c_context")).toEqual(FLAGS);
  });

  it("Given the flags of ready Then both dictionaries of the lab hold the label, the on, the off and the effect of each (a flag without them shows its name and \"no description in this build\"; ADR-0024 added the eleventh)", () => {
    for (const f of ready.flags) {
      for (const part of ["label", "on", "off", "effect"]) {
        const key = `flag.${f}.${part}` as keyof typeof en;
        expect(en[key], key).toBeTruthy();
        expect(ko[key], key).toBeTruthy();
      }
    }
  });

  it("Given the labelling and the capture path of the table Then A is handwritten on manual_transcription, B pre-printed and C issued at draw, both on adapter_ingest", () => {
    expect(ready.presets.slice(0, 3).map((p) => [p.labelling, p.capture_path])).toEqual([
      ["handwritten", "manual_transcription"],
      ["preprinted_barcode", "adapter_ingest"],
      ["issued_at_draw", "adapter_ingest"],
    ]);
  });

  it("Given an ablation Then its flags are C's with exactly the named flag off, and labelling and capture path are C's", () => {
    const c = ready.presets.find((p) => p.id === "c_context");
    for (const flag of FLAGS) {
      const ablation = ready.presets.find((p) => p.id === `c_context_minus_${flag}`);
      expect(ablation?.flags).toEqual({ ...c?.flags, [flag]: false });
      expect(ablation).toMatchObject({ labelling: c?.labelling, capture_path: c?.capture_path });
    }
  });

  it("Given the same presets in another order Then the ablations are still those of the preset with all flags on", () => {
    const [a, b, c] = data.architectures as [unknown, unknown, unknown];
    const reordered = readyOf({ ...data, architectures: [c, a, b] });
    expect(reordered.presets.filter((p) => p.role === "ablation").every((p) => p.id.startsWith("c_context_minus_"))).toBe(true);
    expect(readyOf({ ...data, architectures: [a, b] }).presets.map((p) => p.id)).toEqual(["a_manual", "b_lims_lite"]);
  });
});

describe("ready: the profile catalogue (spec section 4.5.6)", () => {
  const find = (kind: string, id: string) => ready.profiles.find((p) => p.kind === kind && p.id === id);

  it("Given the bundled profiles Then the catalogue lists bioreactor, analyzer and staff profiles by id with the bundle their file names", () => {
    expect(ready.profiles.map((p) => `${p.kind}/${p.id}/${p.bundle}`)).toEqual([
      "bioreactor/bench_manual/A067",
      "bioreactor/micro_mini_parallel/A065",
      "bioreactor/pilot/A068",
      "analyzer/allinone_atline/A069",
      "analyzer/hplc/A071",
      "analyzer/hplc_titer_sec/A235",
      "analyzer/split_cellcounter_metabolite/A070",
      "staff/experienced/A072",
      "staff/trainee/A073",
    ]);
  });

  it("Given an analyzer profile Then it carries its stages with the analytes each measures (typed from the profile files)", () => {
    expect(find("analyzer", "allinone_atline")?.stages).toEqual([{ group: "AIO", analytes: ["vcd", "viability", "glucose", "lactate", "glutamine", "ph"] }]);
    expect(find("analyzer", "hplc")?.stages).toEqual([{ group: "HPLC", analytes: ["titer"] }]);
    expect(find("analyzer", "hplc_titer_sec")?.stages).toEqual([{ group: "HPLC", analytes: ["titer"] }, { group: "HPLC", analytes: ["sec_hmw"] }]); // spec 12.2 rule R5: one group, two methods
    expect(find("analyzer", "split_cellcounter_metabolite")?.stages).toEqual([
      { group: "CELL", analytes: ["vcd", "viability"] },
      { group: "CHEM", analytes: ["glucose", "lactate", "glutamine", "ph"] },
    ]);
  });

  it("Given a bioreactor or a staff profile Then it has no stages", () => {
    expect(find("bioreactor", "pilot")).not.toHaveProperty("stages");
    expect(find("staff", "trainee")).not.toHaveProperty("stages");
  });

  it("Given each scenario Then the profiles it names are in the catalogue", () => {
    for (const s of ready.scenarios) {
      for (const [kind, id] of Object.entries(s.profiles)) expect(find(kind, id), `${s.id}: ${kind}/${id}`).toBeDefined();
    }
  });
});
