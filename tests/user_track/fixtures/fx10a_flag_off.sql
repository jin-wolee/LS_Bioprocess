-- FX10a with derivation_links off (architectures A, B and C minus the flag): applied after fx10a_world.sql and instead of fx10a_derivation.sql
-- (docs/design/simulation_spec.md section 12.4 and rule R7; data_model.md section 17.2). Written by AI under ADR-0022, clean-room from the specification.
-- No harvest, cycle or pool row and none of the four derivation edges exist. The batch row gains a free-text list of the pooled harvests that a query cannot join:
-- for each pool that took a cycle of the batch's harvest, in the order the pools formed, "<pool>: <the harvests it merges, sorted>", the parts joined by "; "
-- (spec R7, as built; P1 merges H-B1 and H-B2, P2 merges H-B2 and H-B3).
UPDATE batch SET downstream_note = 'P1: H-B1, H-B2' WHERE batch_id = 'B1';
UPDATE batch SET downstream_note = 'P1: H-B1, H-B2; P2: H-B2, H-B3' WHERE batch_id = 'B2';
UPDATE batch SET downstream_note = 'P2: H-B2, H-B3' WHERE batch_id = 'B3';
