// git-runner.ts — the ONE git-invocation primitive for the `packages/quay` module graph.
//
// Why this module exists (routine `semantic-dedup-scan`, finding `git-wrapper-eight-contracts`, runId
// `semantic-dedup-scan-1796827307783`): FOUR Core modules each carried a private `git` wrapper around
// the same `spawnSync`/`execFileSync("git", ["-C", root, …])` invocation, with four different folds —
//   core/branch-model.ts     `{ok:true,out} | {ok:false,err}`, 20s timeout
//   fan-in/ff-merge.ts       `{status, stdout, stderr}`, never-ran folded to 1
//   goal-merge.ts            `{status, stdout, stderr}`, never-ran folded to 1, streams trimmed
//   init/delivery-surface.ts `{ok, out}` folding a failure's stdout+stderr into `out`
// The plugin layer had already consolidated onto exactly this shape (plugin/scripts/git-runner.ts
// `git`). Core CANNOT import that module — `plugin/scripts` is not part of the `packages/quay` module
// graph and the plugin is vendored separately — so the shared home has to be a leaf inside the Core
// graph. The two files are DECLARED MIRRORS: change one and the other must follow (a test pins the
// shared shape).
//
// ⛔ WHY IT SITS IN `kernel/` AND NOT IN `core/` (finding
// `git-spawn-helper-nine-files`, runId `semantic-dedup-scan-1797766620698`): the second consumer of
// this primitive is `domain/control-state.ts`, and `packages/quay/test/domain-layer.test.mjs` P2
// forbids a `domain/` file from importing `../core/…` (domain sits BELOW core; that edge would let a
// directory cycle close — `core/*` already imports `domain/gate-run-options.ts`). `kernel/` is the
// one sink every layer may import (SPEC §2 P1: 「共享原语落点 `packages/quay/src/kernel/`」), so the
// implementation lives here and `core/git-runner.ts` is a re-export shim on the old path (the four
// `core/`/`fan-in/`/`init/` carriers keep their import specifiers unchanged).
//
// ⛔ This module does NOT fold "could not ask" into a value (hard rule 3b). `status: -1` means the
// process never ran; a real git exit — including a legitimately non-zero one — is that number. Each
// caller keeps its own fold, because the conservative direction differs per caller (`already-merged`
// fails OPEN; a branch mutation fails CLOSED). Pushing either fold down here would make the library
// pick one caller's failure semantics for both.

import { spawnSync } from "node:child_process";

/** The outcome of one git invocation: exit status (`-1` when the process never ran) + raw streams. */
export interface Ran {
  status: number;
  stdout: string;
  stderr: string;
}

/** Per-invocation knobs — the CALLER's local policy (output budget, liveness), forwarded verbatim. */
export interface GitRunOptions {
  /** Bytes of captured output before the read is abandoned (`status` becomes -1). */
  maxBuffer?: number;
  /** Kill the invocation after this many ms. A killed process is `status: -1` — NOT-ASKED. */
  timeout?: number;
}

/** Run `git -C <cwd> <args...>` and capture the outcome without throwing.
 *
 *  ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): git
 *  C-quotes non-ASCII pathnames by default (`"tasks/\346..."`), and this is the ONE git exit for
 *  every consumer of this module. A path reading (`status --porcelain`, `diff --name-only`,
 *  `ls-tree --name-only`) must receive the raw UTF-8 path or a path predicate silently misses it —
 *  this repository's `goals/` and `tasks/` carry many non-ASCII names. */
export function git(cwd: string, args: string[], opts: GitRunOptions = {}): Ran {
  const r = spawnSync("git", ["-C", cwd, "-c", "core.quotepath=false", ...args], {
    encoding: "utf8",
    ...(opts.maxBuffer === undefined ? {} : { maxBuffer: opts.maxBuffer }),
    ...(opts.timeout === undefined ? {} : { timeout: opts.timeout }),
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
