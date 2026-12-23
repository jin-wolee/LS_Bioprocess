# Independent sample for the file reader

Synthetic, hand-written event tables: a reproducible substitute for a public sample, since no real or downloaded data can be redistributed here. No engine code and no other fixture produced them, the column names are not those of any dialect of the engine, and they say nothing about a real plant.

`expected.json` gives the expected outcome and reason of every data row, pass by pass, typed from the design documents. `engine/tests/raw/independent_sample.test.ts` compares the reader with it. The files are short because no raw fixture may exceed a short table.
