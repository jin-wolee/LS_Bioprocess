// Whether this build offers the pool-genealogy and shared-HPLC reports of S4 (docs/design/lab_ui.md section 27, item 8; the author's ruling of 2026-11-13, "break-out과 같은 규칙"): the public build refuses SC10, and
// with it the profile `hplc_titer_sec` and the SC15 config that run on it, exactly as it refuses the Break-out cases (src/breakout_offer.ts), because the inputs of SC10 follow to sources below `main-reread`
// (A229, A231 and A235 are provisional). A local build (`VITE_LAB_LOCAL=1`) offers all of it and marks the two sections "not for publication".
//
// The rule is a constant, not a function of the build: a bundler folds `import.meta.env.VITE_LAB_LOCAL === "1" || POOL_PUBLIC` and drops the files below it (src/worker/data.ts, src/i18n). Unlike
// BREAKOUT_PUBLIC it is not written by scripts/lab_ledger.py (that script is outside batch 6b); tests/test_pool_public.py computes the rule from the ledgers and fails when this constant differs from it.
// Flip it to true only when that test says so, that is, when the sources behind the inputs of SC10 and SC15 have been re-read.

export const POOL_PUBLIC = false;
