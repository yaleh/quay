// quay-state-paths.ts — the ONE home of the `.quay/` state-carrier path derivations.
//
// WHY this leaf exists (tasks/gap-routine-semantic-dedup-scan-quay-state-path-literals, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1796348300198`, dupKind `identity-replication`,
// verdict `real-duplication`, suggestedAction `extract`): two sibling carriers — the suite state file
// and the verification-round ledger — were re-derived privately, byte-identically, under four
// different names in three kernel files:
//
//     function defaultStateFile(root) { return path.join(root, ".quay", "full-suite-state.json"); }   // red-window-triage.ts:156
//     function statePath(root)        { return path.join(root, ".quay", "full-suite-state.json"); }   // suite-state-trigger.ts:513
//     export function carrierPath(root) { return path.join(root, ".quay", "verification-round.jsonl"); } // perfile-failure-rate.ts:179
//     function roundsPath(root)       { return path.join(root, ".quay", "verification-round.jsonl"); } // suite-state-trigger.ts:522
//
// Three homes for ONE rule means a carrier rename (or a `.quay` → other directory move) can land in
// one copy only, silently, in the others — and every reader of the other two then reads a DIFFERENT
// file while reporting success. That is the identity-replication failure mode the routine filed.
//
// ⛔ WHY A LEAF AND NOT A CONSTANT INSIDE AN EXISTING MODULE: the three former carriers are
// independent CLI entry points (`red-window-triage.ts` / `suite-state-trigger.ts` /
// `perfile-failure-rate.ts`); making any one of them import another's CLI module would couple two
// `main()`s. This leaf has NO imports beyond `node:path` and NO side effects, so it can be imported
// from every one of them (and from tests) without dragging in a CLI.
//
// ⛔ THIS DOES NOT COVER `packages/quay/src/**`. Core and the plugin tree are independent shipping
// surfaces that cannot import across their boundary (same constraint as `plugin/scripts/fs-path.ts`);
// the four remaining Core spellings (`packages/quay/src/observation.ts`, `.../fan-in/ff-merge.ts`)
// are a separate surface and are deliberately outside this ratchet's scan.
//
// The ratchet that closes this class is `plugin/test/quay-state-paths.test.mjs`: it asserts that
// plugin/scripts carries ZERO private re-derivations of these two carriers, in BOTH directions
// (the verbatim former bodies must read as copies; adopted/renamed/unrelated spellings must not).

import path from "node:path";

/** The workspace state directory. Spelling it once means a future relocation is one edit. */
export const QUAY_DIR = ".quay";

/** Suite state file, relative to the workspace root (`<root>/.quay/full-suite-state.json`). */
export const FULL_SUITE_STATE_REL = path.join(QUAY_DIR, "full-suite-state.json");

/** Verification-round ledger, relative to the workspace root (`<root>/.quay/verification-round.jsonl`). */
export const VERIFICATION_ROUND_REL = path.join(QUAY_DIR, "verification-round.jsonl");

/** Absolute suite state file under `root`. */
export function fullSuiteStatePath(root: string): string {
  return path.join(root, FULL_SUITE_STATE_REL);
}

/** Absolute verification-round ledger under `root`. */
export function verificationRoundPath(root: string): string {
  return path.join(root, VERIFICATION_ROUND_REL);
}
