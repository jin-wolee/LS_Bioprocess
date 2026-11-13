-- FX10a, the part that every variant shares (docs/design/simulation_spec.md section 12.4; data_model.md sections 12, 17.1 and 17.5). Explicit column lists only.
-- Written by AI under ADR-0022, clean-room from the specification, typed by hand; no engine source was read.
--
-- Scenario hour h is 2030-01-01 00:00:00 plus h hours (a test design choice, as the spec says). The instants of the spec, as clock times on 2030-01-15 (336 h = 14 days):
--   336 h 00:00   337 h 01:00   338 h 02:00   339 h 03:00   340 h 04:00   341 h 05:00   342 h 06:00   342.5 h 06:30   343 h 07:00   343.5 h 07:30
-- Three batches of 14 days (B1, B2, B3), two pool samples on one HPLC. Each pool sample has a titer result 60 s after its draw and a sec_hmw result 240 s after it,
-- with available_at equal to measured_at. A pool sample has no unit and no batch (data_model 17.1, 17.4); the pool sample row, its aliquot, its request, its
-- two runs and its two results exist in every architecture, so they are here and not in fx10a_derivation.sql.
--
-- The two relations that the recorded tables of the engine do not store as edges but that the SQL fixtures do (data_model 17.5, spec clarification C50):
--   aliquot_of  sample > aliquot, at the draw (the aliquot is made at the draw)         measured_in  aliquot > result, at the result's measured_at and available_at
-- Their instants are not in the spec: they are test design choices that follow the instants of the rows they join.
INSERT INTO unit (unit_id, unit_tag) VALUES ('U01', 'U01'), ('U02', 'U02'), ('U03', 'U03');
INSERT INTO batch (batch_id, unit_id, inoculated_at, harvested_at) VALUES
  ('B1', 'U01', TIMESTAMP '2030-01-01 00:00:00', TIMESTAMP '2030-01-15 00:00:00'),
  ('B2', 'U02', TIMESTAMP '2030-01-01 01:00:00', TIMESTAMP '2030-01-15 01:00:00'),
  ('B3', 'U03', TIMESTAMP '2030-01-01 02:00:00', TIMESTAMP '2030-01-15 02:00:00');

INSERT INTO instrument (instrument_id) VALUES ('HPLC-1');
INSERT INTO method (method_id, version) VALUES ('protein_a_titer', 1), ('sec_purity', 1);

INSERT INTO sample (sample_id, unit_id, batch_id, sampled_at, arrived_at, operator_id, volume_ul, state) VALUES
  ('P1-S1', NULL, NULL, TIMESTAMP '2030-01-15 06:30:00', TIMESTAMP '2030-01-15 06:30:00', NULL, NULL, 'closed'),
  ('P2-S1', NULL, NULL, TIMESTAMP '2030-01-15 07:30:00', TIMESTAMP '2030-01-15 07:30:00', NULL, NULL, 'closed');
INSERT INTO aliquot (aliquot_id, sample_id, volume_ul, state) VALUES
  ('AL-P1-S1', 'P1-S1', NULL, 'consumed'),
  ('AL-P2-S1', 'P2-S1', NULL, 'consumed');
INSERT INTO analysis_request (request_id, aliquot_id, method_id, state) VALUES
  ('P1-S1', 'AL-P1-S1', NULL, 'released'),
  ('P2-S1', 'AL-P2-S1', NULL, 'released');

-- Titer first (60 s), then the SEC run with no setup (180 s): the results are measured 60 s and 240 s after the draw.
INSERT INTO run (run_id, instrument_id, method_id, started_at, ended_at) VALUES
  ('RUN-P1-S1-1', 'HPLC-1', 'protein_a_titer', TIMESTAMP '2030-01-15 06:30:00', TIMESTAMP '2030-01-15 06:31:00'),
  ('RUN-P1-S1-2', 'HPLC-1', 'sec_purity',      TIMESTAMP '2030-01-15 06:31:00', TIMESTAMP '2030-01-15 06:34:00'),
  ('RUN-P2-S1-1', 'HPLC-1', 'protein_a_titer', TIMESTAMP '2030-01-15 07:30:00', TIMESTAMP '2030-01-15 07:31:00'),
  ('RUN-P2-S1-2', 'HPLC-1', 'sec_purity',      TIMESTAMP '2030-01-15 07:31:00', TIMESTAMP '2030-01-15 07:34:00');
-- A pool result goes through no validation rule, so its state is null (spec R15).
INSERT INTO result (result_id, request_id, analyte, version, run_id, value, unit_ucum, measured_at, ingested_at, available_at, state) VALUES
  ('R-P1-S1-titer',   'P1-S1', 'titer',   1, 'RUN-P1-S1-1', 20.0, 'g/L', TIMESTAMP '2030-01-15 06:31:00', TIMESTAMP '2030-01-15 06:31:00', TIMESTAMP '2030-01-15 06:31:00', NULL),
  ('R-P1-S1-sec_hmw', 'P1-S1', 'sec_hmw', 1, 'RUN-P1-S1-2', 1.3,  '%',   TIMESTAMP '2030-01-15 06:34:00', TIMESTAMP '2030-01-15 06:34:00', TIMESTAMP '2030-01-15 06:34:00', NULL),
  ('R-P2-S1-titer',   'P2-S1', 'titer',   1, 'RUN-P2-S1-1', 20.0, 'g/L', TIMESTAMP '2030-01-15 07:31:00', TIMESTAMP '2030-01-15 07:31:00', TIMESTAMP '2030-01-15 07:31:00', NULL),
  ('R-P2-S1-sec_hmw', 'P2-S1', 'sec_hmw', 1, 'RUN-P2-S1-2', 1.3,  '%',   TIMESTAMP '2030-01-15 07:34:00', TIMESTAMP '2030-01-15 07:34:00', TIMESTAMP '2030-01-15 07:34:00', NULL);

INSERT INTO lineage_edge (edge_id, from_item_id, to_item_id, from_kind, to_kind, relation, occurred_at, available_at) VALUES
  ('EA1', 'P1-S1',    'AL-P1-S1',        'sample',  'aliquot', 'aliquot_of', TIMESTAMP '2030-01-15 06:30:00', TIMESTAMP '2030-01-15 06:30:00'),
  ('EA2', 'P2-S1',    'AL-P2-S1',        'sample',  'aliquot', 'aliquot_of', TIMESTAMP '2030-01-15 07:30:00', TIMESTAMP '2030-01-15 07:30:00'),
  ('EM1', 'AL-P1-S1', 'R-P1-S1-titer',   'aliquot', 'result',  'measured_in', TIMESTAMP '2030-01-15 06:31:00', TIMESTAMP '2030-01-15 06:31:00'),
  ('EM2', 'AL-P1-S1', 'R-P1-S1-sec_hmw', 'aliquot', 'result',  'measured_in', TIMESTAMP '2030-01-15 06:34:00', TIMESTAMP '2030-01-15 06:34:00'),
  ('EM3', 'AL-P2-S1', 'R-P2-S1-titer',   'aliquot', 'result',  'measured_in', TIMESTAMP '2030-01-15 07:31:00', TIMESTAMP '2030-01-15 07:31:00'),
  ('EM4', 'AL-P2-S1', 'R-P2-S1-sec_hmw', 'aliquot', 'result',  'measured_in', TIMESTAMP '2030-01-15 07:34:00', TIMESTAMP '2030-01-15 07:34:00');
