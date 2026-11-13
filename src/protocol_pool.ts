// The two reports of S4 as the page reads them (docs/design/lab_ui.md section 27, item 8). The page imports no engine module beyond the generated types of the metrics and the experiment report (eslint.config.js),
// so the shapes of the SC10 and SC15 reports are declared here, as the shapes of the plant and the views are, and engine/tests/lab/pool_report_types.test.ts holds each to the generated type of its JSON schema
// (data/schemas/pool_genealogy_report.schema.json and shared_hplc_report.schema.json): a field added to a schema without the same field here fails to compile.

export interface PoolReportRow {
  metric: string;
  n_seeds: number;
  n_defined: number;
  median: number | null;
  lo: number | null;
  hi: number | null;
}

export interface ReportDenominator {
  metric: string;
  denominator: string;
  min: number;
  median: number;
  max: number;
}

export interface PoolGenealogyReport {
  schema_version: "1";
  experiment_id: string;
  scenario_id: string;
  engine_version: string;
  seeds: number[];
  n_seeds: number;
  min_seeds: number;
  meets_min_seeds: boolean;
  interval: string;
  inputs: string[];
  notes: string[];
  architectures: {
    id: string;
    role: "preset" | "ablation";
    ablated_flag: string | null;
    table: {
      scenario_id: string;
      architecture: string;
      seeds: number[];
      n_seeds: number;
      min_seeds: number;
      meets_min_seeds: boolean;
      interval: string;
      rows: PoolReportRow[];
    };
    denominators: [ReportDenominator, ...ReportDenominator[]];
  }[];
}

export interface HplcCaseInput {
  name: string;
  value: string | number;
  unit: string | null;
  ref: string | null;
}

export interface SharedHplcReport {
  schema_version: "1";
  experiment_id: string;
  engine_version: string;
  seeds: number[];
  n_seeds: number;
  min_seeds: number;
  meets_min_seeds: boolean;
  interval: string;
  notes: string[];
  cases: {
    case_id: string;
    scenario_id: string;
    inputs: [HplcCaseInput, ...HplcCaseInput[]];
    rows: PoolReportRow[];
    denominators: [ReportDenominator, ...ReportDenominator[]];
  }[];
}
