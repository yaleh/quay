// git-runner.ts — the `core/` path the four Core carriers import, now a RE-EXPORT SHIM.
//
// The implementation moved to `../kernel/git-runner.ts` (finding `git-spawn-helper-nine-files`, runId
// `semantic-dedup-scan-1797766620698`): `domain/control-state.ts` is the second consumer of the same
// primitive, and `packages/quay/test/domain-layer.test.mjs` P2 forbids a `domain/` file from importing
// `../core/…` (domain sits below core — `core/*` already imports `domain/gate-run-options.ts`, so that
// edge would let a directory cycle close). `kernel/` is the sink every layer may import, so the one
// implementation lives there.
//
// ⛔ This file stays so the existing carriers (`core/branch-model.ts` same-directory,
// `goal-merge.ts` / `fan-in/ff-merge.ts` / `init/delivery-surface.ts` via `…/core/…`) keep their
// import specifiers and their same-directory edge — moving those imports would add directory edges
// for zero behaviour change. It holds NO implementation: a second copy here is the duplicate this
// finding is about. Pinned by `plugin/test/git-runner.test.mjs` (no `spawnSync("git"` by position;
// must re-export the kernel module).

export { git, type Ran, type GitRunOptions } from "../kernel/git-runner.ts";
