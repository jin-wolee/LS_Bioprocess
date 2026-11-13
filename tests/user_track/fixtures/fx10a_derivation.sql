-- FX10a with derivation_links on: the rows of the three S4 tables and the four derivation relations (docs/design/simulation_spec.md section 12.4 and rule R7;
-- data_model.md sections 17.1 to 17.3). Applied after fx10a_world.sql. Explicit column lists only. Written by AI under ADR-0022, clean-room from the specification.
--
-- Cycles (hours from the start; clock time on 2030-01-15 in brackets): H-B1 split at 337 h [01:00] into C-B1-1 (337 to 339 h [01:00 to 03:00]) and C-B1-2 (339 to 341 h [03:00 to 05:00]);
-- H-B2 at 338 h [02:00] into C-B2-1 (338 to 340 h [02:00 to 04:00]) and C-B2-2 (340 to 342 h [04:00 to 06:00]); H-B3 at 339 h [03:00] into C-B3-1 (339 to 341 h [03:00 to 05:00]).
-- P1 = {C-B1-1, C-B1-2, C-B2-1} is formed at 342 h [06:00] (the last end, 341 h, plus 1 h); P2 = {C-B2-2, C-B3-1} at 343 h [07:00] (342 h plus 1 h).
-- The edge instants are those of data_model 17.3, with available_at equal to occurred_at (the flag available_at is on):
--   harvested_from  the harvest instant                       split_into  the start of the harvest's first cycle, for every cycle of the harvest at once
--   pooled_into     the forming of the pool, for every member at once        drawn_as  the draw of the pool sample (342.5 h [06:30] and 343.5 h [07:30])
INSERT INTO harvest (harvest_id, batch_id, harvested_at) VALUES
  ('H-B1', 'B1', TIMESTAMP '2030-01-15 00:00:00'),
  ('H-B2', 'B2', TIMESTAMP '2030-01-15 01:00:00'),
  ('H-B3', 'B3', TIMESTAMP '2030-01-15 02:00:00');
INSERT INTO chromatography_cycle (cycle_id, harvest_id, started_at, eluted_at) VALUES
  ('C-B1-1', 'H-B1', TIMESTAMP '2030-01-15 01:00:00', TIMESTAMP '2030-01-15 03:00:00'),
  ('C-B1-2', 'H-B1', TIMESTAMP '2030-01-15 03:00:00', TIMESTAMP '2030-01-15 05:00:00'),
  ('C-B2-1', 'H-B2', TIMESTAMP '2030-01-15 02:00:00', TIMESTAMP '2030-01-15 04:00:00'),
  ('C-B2-2', 'H-B2', TIMESTAMP '2030-01-15 04:00:00', TIMESTAMP '2030-01-15 06:00:00'),
  ('C-B3-1', 'H-B3', TIMESTAMP '2030-01-15 03:00:00', TIMESTAMP '2030-01-15 05:00:00');
INSERT INTO pool (pool_id, formed_at) VALUES
  ('P1', TIMESTAMP '2030-01-15 06:00:00'),
  ('P2', TIMESTAMP '2030-01-15 07:00:00');

INSERT INTO lineage_edge (edge_id, from_item_id, to_item_id, from_kind, to_kind, relation, occurred_at, available_at) VALUES
  ('E01', 'B1',     'H-B1',   'batch',               'harvest',              'harvested_from', TIMESTAMP '2030-01-15 00:00:00', TIMESTAMP '2030-01-15 00:00:00'),
  ('E02', 'B2',     'H-B2',   'batch',               'harvest',              'harvested_from', TIMESTAMP '2030-01-15 01:00:00', TIMESTAMP '2030-01-15 01:00:00'),
  ('E03', 'B3',     'H-B3',   'batch',               'harvest',              'harvested_from', TIMESTAMP '2030-01-15 02:00:00', TIMESTAMP '2030-01-15 02:00:00'),
  ('E04', 'H-B1',   'C-B1-1', 'harvest',             'chromatography_cycle', 'split_into',     TIMESTAMP '2030-01-15 01:00:00', TIMESTAMP '2030-01-15 01:00:00'),
  ('E05', 'H-B1',   'C-B1-2', 'harvest',             'chromatography_cycle', 'split_into',     TIMESTAMP '2030-01-15 01:00:00', TIMESTAMP '2030-01-15 01:00:00'),
  ('E06', 'H-B2',   'C-B2-1', 'harvest',             'chromatography_cycle', 'split_into',     TIMESTAMP '2030-01-15 02:00:00', TIMESTAMP '2030-01-15 02:00:00'),
  ('E07', 'H-B2',   'C-B2-2', 'harvest',             'chromatography_cycle', 'split_into',     TIMESTAMP '2030-01-15 02:00:00', TIMESTAMP '2030-01-15 02:00:00'),
  ('E08', 'H-B3',   'C-B3-1', 'harvest',             'chromatography_cycle', 'split_into',     TIMESTAMP '2030-01-15 03:00:00', TIMESTAMP '2030-01-15 03:00:00'),
  ('E09', 'C-B1-1', 'P1',     'chromatography_cycle', 'pool',                'pooled_into',    TIMESTAMP '2030-01-15 06:00:00', TIMESTAMP '2030-01-15 06:00:00'),
  ('E10', 'C-B1-2', 'P1',     'chromatography_cycle', 'pool',                'pooled_into',    TIMESTAMP '2030-01-15 06:00:00', TIMESTAMP '2030-01-15 06:00:00'),
  ('E11', 'C-B2-1', 'P1',     'chromatography_cycle', 'pool',                'pooled_into',    TIMESTAMP '2030-01-15 06:00:00', TIMESTAMP '2030-01-15 06:00:00'),
  ('E12', 'C-B2-2', 'P2',     'chromatography_cycle', 'pool',                'pooled_into',    TIMESTAMP '2030-01-15 07:00:00', TIMESTAMP '2030-01-15 07:00:00'),
  ('E13', 'C-B3-1', 'P2',     'chromatography_cycle', 'pool',                'pooled_into',    TIMESTAMP '2030-01-15 07:00:00', TIMESTAMP '2030-01-15 07:00:00'),
  ('E14', 'P1',     'P1-S1',  'pool',                'sample',               'drawn_as',       TIMESTAMP '2030-01-15 06:30:00', TIMESTAMP '2030-01-15 06:30:00'),
  ('E15', 'P2',     'P2-S1',  'pool',                'sample',               'drawn_as',       TIMESTAMP '2030-01-15 07:30:00', TIMESTAMP '2030-01-15 07:30:00');
