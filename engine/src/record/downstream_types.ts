// The rows of the downstream extension (data_model 17.1; spec 12.2 rule R7): the tables the recorder adds when the stream carries the events of a `downstream` block. They are listed in
// `RecordedDataset` as optional members: absent, not empty, without a block. With the block and `derivation_links` off they exist and are empty. Nothing here is a truth field.

/** The clarified harvest of one batch that the cycle plan names; written at `harvest_item_created`. `harvest_id` is `H-<batch>`. */
export interface HarvestRow {
  harvest_id: string;
  batch_id: string;
  harvested_at: number;
}

/** One Protein A cycle of one harvest; written at `cycle_eluted`, which carries the start. `cycle_id` is `C-<batch>-<i>`. */
export interface ChromatographyCycleRow {
  cycle_id: string;
  harvest_id: string;
  started_at: number;
  eluted_at: number;
}

/** One merged eluate; written at `pool_formed`. Its member cycles are its `pooled_into` edges, not a column. */
export interface PoolRow {
  pool_id: string;
  formed_at: number;
}
