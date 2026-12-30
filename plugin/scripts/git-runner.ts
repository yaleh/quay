// git-runner.ts — the shared git-invocation primitives for plugin/scripts.
//
// Why this module exists: a semantic-dedup-scan pass (.quay/routine-findings.jsonl, finding
// `ident-c4a3817c65503261`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1791142275270`) found the two release-* scripts carrying byte-identical
// copies of one git runner:
//   git(cwd, args) -> {status, stdout, stderr}   release-branch-janitor.ts / release-reading-sandbox.ts
// — the body identical down to the `?? -1` / `?? ''` fallbacks — plus a copy each of the Ran
// interface it returns, the trim-and-drop line splitter, the `rev-parse --verify --quiet` sha
// resolver, and the release-ref enumeration. All of those now exist here once.
//
// A LATER pass of the same routine (.quay/routine-findings.jsonl, finding `is-ancestor-pair` —
// symbol `isAncestor`, kind `same-symbol-multi-file`, runId `semantic-dedup-scan-1791442852793`)
// found the merge-base ancestry predicate carried twice with DIFFERENT plumbing:
//   cross-machine-verify.ts            inline `spawnSync("git", …).status === 0`
//   direct-to-develop-bypass-check.ts  a throwing `try { git(…) } catch { return false }`
// — both folding any git failure into `false`. That predicate now exists here once, as `ancestry`,
// and it returns THREE states so that fold stays a caller decision (see its doc comment).
//
// A THIRD pass (.quay/routine-findings.jsonl, finding `git-showfile-headexists` — symbols
// `gitShowFile` / `gitHeadExists`, kind `byte-identical-body`, runId
// `semantic-dedup-scan-1792847536579`) found the HEAD-existence probe and the `<ref>:<path>` show
// wrapper copied between test-framework-policy-check.ts and test-isolation-check.ts — the copy even
// carried a "mirrors test-framework-policy-check.ts" comment. They now live here as `headExists` /
// `showFile`.
//
// A FOURTH pass (.quay/routine-findings.jsonl, finding `git-wrapper-eight-contracts` — symbol `git`,
// kind `same-symbol-multi-file`, runId `semantic-dedup-scan-1796827307783`) found FOURTEEN module-level
// `git` wrappers outside the release-*/test-* callers this module already served. Every one of them
// re-implemented the SAME `spawnSync("git", …)` invocation with its own fold (`127` / `1` / `-1` /
// throw), its own `quotepath` choice, and its own error convention. Those wrappers now all reach the
// runner below; each keeps its OWN fold (that is the module's rule — see the closing paragraph), so
// what converged is the INVOCATION, not the callers' failure semantics:
//   plugin/scripts/  conflict-resolution-rules.ts · defect-latency-pair.ts · dev-stats-collect.ts ·
//                    direct-to-develop-bypass-check.ts · freshness-producer-coverage-check.ts ·
//                    gate-script-base.ts · goal-driver.ts · integration-batch-merge.ts ·
//                    phase-declare.ts · test-group-downgrade-check.ts
//   packages/quay/   core/branch-model.ts · fan-in/ff-merge.ts · goal-merge.ts · init/delivery-surface.ts
// The Core four CANNOT import this file (same reason `ancestry` has a Core twin — this module is
// vendored/run standalone and never imports the `packages/quay` graph), so they converge on the
// Core-graph leaf `packages/quay/src/kernel/git-runner.ts` (re-exported on the old path
// `packages/quay/src/core/git-runner.ts`), a documented mirror of this runner. The implementation
// sits in `kernel/` because `domain/control-state.ts` is a consumer too and may not import
// `../core/…` (finding `git-spawn-helper-nine-files`).
//
// ⛔ What this module deliberately does NOT do: fold "could not look" into a value. Every helper
// whose outcome can be NOT-DETERMINABLE returns `null` — never an empty string / empty array
// standing in for "none there" (hard rule 3b). Callers keep that null distinct from a real value.
// It also keeps the runner's non-throwing shape: a non-zero exit is a RESULT here, not an
// exception, because some callers read it as a value (tags absent, refs empty) and only the caller
// knows which.

import { spawnSync } from 'node:child_process';

/** The outcome of one git invocation: exit status (`-1` when the process never ran) + raw streams. */
export interface Ran {
  status: number;
  stdout: string;
  stderr: string;
}

/** Per-invocation knobs. Both are the CALLER's local policy (how much output this read can produce,
 *  how long this read may take), forwarded verbatim — neither changes what the runner means. */
export interface GitRunOptions {
  /** Bytes of captured output before the read is abandoned (`status` becomes -1). A caller that
   *  already read `git blame` / a multi-hundred-commit `log --name-only` over the whole tree raised
   *  this before converging; the number stays that caller's own. */
  maxBuffer?: number;
  /** Kill the invocation after this many ms. A killed process is `status: -1` — NOT-ASKED, never a
   *  value (hard rule 3b). */
  timeout?: number;
}

/** Run `git -C <cwd> <args...>` and capture the outcome without throwing — the caller decides what a
 *  non-zero status MEANS (a value, or an instrument failure).
 *
 *  ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): git
 *  C-quotes non-ASCII pathnames by default (`"tasks/\346..."`), and this is the ONE git exit for
 *  every consumer of this module — `ls-tree --name-only` / `diff --name-only` path readings
 *  (release-branch-janitor's publisher tree, release-model-check, release-reading-sandbox) must
 *  receive the raw UTF-8 path or the path predicate silently misses it.
 *
 *  ⚠️ `status: -1` means the process never ran (git absent, ENOBUFS, or the caller's `timeout`
 *  fired). It is NOT an exit code git produced — callers that need "could not ask" keep it distinct
 *  from a measured non-zero exit. */
export function git(cwd: string, args: string[], opts: GitRunOptions = {}): Ran {
  const r = spawnSync('git', ['-C', cwd, '-c', 'core.quotepath=false', ...args], {
    encoding: 'utf8',
    ...(opts.maxBuffer === undefined ? {} : { maxBuffer: opts.maxBuffer }),
    ...(opts.timeout === undefined ? {} : { timeout: opts.timeout }),
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/** Split captured output into non-empty, whitespace-trimmed lines — the "read a git listing as a
 *  set of names" split. ⛔ NOT the fail-closed `dev-stats-collect.ts` variant (which strips only a
 *  trailing CR and keeps blank lines): that one is a deliberate different semantics, not a copy. */
export function nonEmptyLines(s: string): string[] {
  return s
    .split('\n')
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
}

/** Resolve a full revision expression in `root` and return its sha. `null` = NOT DETERMINABLE
 *  (never an empty stand-in for a value — hard rule 3b). The caller passes the WHOLE expression
 *  (`refs/heads/<b>`, `<rev>^{commit}`, `FETCH_HEAD^{commit}`, …) so the peeling rule stays the
 *  caller's own, exactly as before the extraction. */
export function revParseSha(root: string, revision: string): string | null {
  const r = git(root, ['rev-parse', '--verify', '--quiet', revision]);
  if (r.status !== 0) return null;
  const sha = r.stdout.trim();
  return sha.length > 0 ? sha : null;
}

/** Does `git -C <root>` resolve a HEAD commit (a usable git worktree)? THREE states, matching
 *  `ancestry`'s rule: `true` = HEAD resolves, `false` = git ANSWERED "no" (not a repository, or an
 *  unborn branch), `null` = git could not be ASKED (the process never ran — the runner reports -1).
 *
 *  The two ratchet checkers (test-framework-policy-check.ts / test-isolation-check.ts) carried this
 *  body byte-identically, each folding every failure into `false` via a throwing `execFileSync`
 *  (semantic-dedup-scan finding `git-showfile-headexists`, runId
 *  `semantic-dedup-scan-1792847536579`). Both call sites treat "not a usable git worktree" as
 *  FAIL-CLOSED (exit 2 with a message telling the caller to pass --baseline-file), so there the
 *  `null ⇒ false` fold is the conservative direction for BOTH non-true states — it stays at the
 *  call sites, not in here. */
export function headExists(root: string): boolean | null {
  const r = git(root, ['rev-parse', '--verify', 'HEAD']);
  if (r.status === 0) return true;
  if (r.status === -1) return null;
  return false;
}

/** The largest committed blob {@link showFile} will read. ONE policy, deliberately NOT a per-caller
 *  knob: four HEAD-file baseline readers (`checker-mechanical-spine-check` / `import-graph-check` /
 *  `sh-census-check` / `shipped-set-rules`) each carried their own `git show HEAD:<rel>` with
 *  mutually inconsistent maxBuffer/stdio (semantic-dedup-scan finding `plugin-readheadbaseline-x4`,
 *  runId `semantic-dedup-scan-1797853071560`; the newest of them raised no buffer at all and let
 *  git's `fatal: path … does not exist in 'HEAD'` reach stderr of every scoped-gate log). The
 *  ceiling stays above the spawnSync default on purpose: an over-buffer read is `status: -1`, which
 *  folds into "no committed baseline yet" — i.e. a silently-raised bootstrap, not a visible failure. */
const SHOW_FILE_MAX_BUFFER = 16 * 1024 * 1024;

/** The committed text of `rel` at `ref` (`git show <ref>:<rel>`). `null` = the blob is not there
 *  OR the read could not be performed — the same fold as `revParseSha`, and the ratchet checkers
 *  treat it identically ("no committed baseline yet" ⇒ bootstrap), which is only reachable after
 *  `headExists` already returned true.
 *
 *  Both streams are PIPED (the runner's `spawnSync` captures them), never inherited: for the
 *  bootstrap state git prints a `fatal:` line that says exactly what this function is allowed to
 *  return as `null`, so printing it would put a scary, indistinguishable-from-error line in every
 *  gate log for an explicitly allowed state. Callers parse the returned text; each keeps its own
 *  schema validation — that is schema, not this seam. */
export function showFile(root: string, ref: string, rel: string): string | null {
  const r = git(root, ['show', `${ref}:${rel}`], { maxBuffer: SHOW_FILE_MAX_BUFFER });
  return r.status === 0 ? r.stdout : null;
}

/** Is `ancestor` an ancestor of (or equal to) `descendant`? — `git merge-base --is-ancestor`, whose
 *  exit code is the whole answer: 0 = yes, 1 = no, ≥2 = the invocation itself failed.
 *
 *  ⚠️ The Core layer has the SAME predicate, byte-for-byte in semantics, at
 *  `packages/quay/src/core/ancestry.ts` (semantic-dedup-scan finding `is-ancestor-three-semantics`, which
 *  also collapsed Core's three divergent copies onto it). The two are DELIBERATELY not merged: this
 *  module is vendored/run standalone under `plugin/scripts` and never imports the `packages/quay`
 *  module graph. ⛔ Do not "fix" that by re-copying one into the other — the disposition is a
 *  documented two-layer mirror (same as `kernel-plugin-sibling-resolution`).
 *
 *  THREE states, not two: `false` means git ANSWERED "no", `null` means git could not be ASKED
 *  (unknown object / not a repository / the process never ran, which the runner reports as -1). The
 *  split is this module's standing rule — folding "could not look" into a value prints an instrument
 *  failure in the same shape as a real answer (hard rule 3b). ⛔ The fold therefore lives at the call
 *  sites, and it is NOT always the same fold: direct-to-develop-bypass-check.ts reads `null ⇒ false`
 *  because "not a forward move" is the VISIBLE (conservative) direction there, while
 *  cross-machine-verify.ts reads `null ⇒ false` for a different reason. Pushing either fold down here
 *  would make the library pick one caller's failure semantics for both. */
export function ancestry(root: string, ancestor: string, descendant: string): boolean | null {
  const r = git(root, ['merge-base', '--is-ancestor', ancestor, descendant]);
  if (r.status === 0) return true;
  if (r.status === 1) return false;
  return null;
}

/**
 * The release-shaped branch namespace read by BOTH release-* scripts.
 *
 * `globs` is the DECLARED model's branch-name patterns (`.quay/config.yml` `release.globs`,
 * resolved by the caller through `release-model-check.ts`). It is REQUIRED: a default here would be
 * a second definition of the release model, and the whole point of this change is that the model
 * has ONE declaration point.
 * `null` = the enumeration could not be PERFORMED (hard rule 3b: "could not look" must not be
 * printed as "none"). Sorted so the two callers agree on order.
 */
export function enumerateReleaseRefs(
  root: string,
  globs: readonly string[]
): string[] | null {
  const r = git(root, [
    'for-each-ref',
    '--format=%(refname:short)',
    ...globs.map((g) => `refs/heads/${g}`),
  ]);
  if (r.status !== 0) return null;
  return nonEmptyLines(r.stdout).sort();
}

/** The integration line a fan-in lands ON — the branch-model DEFAULT the merge-history probes read
 *  when their caller names no ref. It lives HERE since finding `merge-record-probe-divergent`
 *  (.quay/routine-findings.jsonl, routine `semantic-dedup-scan`, runId
 *  `semantic-dedup-scan-1798631079045`): it was `slot-refill.ts`'s own export, and
 *  over90-task-gate.ts's executor probe — which asks the same "did this task's work land?" question —
 *  could not reach it without importing that whole CLI script, so it carried a second model of the
 *  question instead (the `--all` read). One literal, one probe, two readers.
 *  ⛔ Never write a second `'develop'` literal at a probe site (hard rule 5b: the same principle must
 *  not be applied at only one of its sites). A project whose integration line is named differently
 *  passes its own ref explicitly — that is what the parameter is for. */
export const INTEGRATION_REF_DEFAULT = 'develop';

/** The ceiling a merge-history read may take — ONE policy, shared by every caller of
 *  {@link hasMergeIntoIntegrationLine} (both former copies of this probe allowed 5s; a
 *  `log --merges --grep` over a long integration line is a single commit walk, not a tree scan). */
const MERGE_RECORD_TIMEOUT_MS = 5_000;

/** DID THIS TASK'S WORK LAND — is there a MERGE commit, reachable from `ref`, whose message names
 *  `taskId`? The ONE implementation of that question (semantic-dedup-scan finding
 *  `merge-record-probe-divergent`, runId `semantic-dedup-scan-1798631079045`,
 *  suggestedAction `merge`). It used to be carried twice, with DIFFERENT git incantations:
 *    slot-refill.ts        `log <integrationRef> --merges --grep <id>`       — reachability + bare id
 *    over90-task-gate.ts   `log --all            --merges --grep task/<id>` — existence + branch name
 *  so the two readers could answer differently about the SAME task. Every worker runs
 *  `git merge develop` on its task branch BEFORE fan-in, so `Merge branch 'develop' into task/<id>`
 *  exists on the task branch even when the fan-in never happens: to the `--all` reader that task had
 *  landed, to the integration-line reader it had not (the stranded-task class measured 2026-09-11 —
 *  gap-hasfaninmerge-all-refs-strands-exited-not-landed-tasks: 7 ready tasks with an id-matching
 *  merge, NONE reachable from develop). The mirror disagreement is the adhoc `merge: <id> — …`
 *  fan-in format, which only the bare-id grep sees.
 *
 *  WHY REACHABILITY, NOT EXISTENCE: a merge commit that merely EXISTS somewhere is not a landing;
 *  the question both readers mean is "is the merge an ANCESTOR of the integration line", and that
 *  evidence is durable (it survives `git branch -d` after fan-in).
 *  WHY THE BARE ID: it catches both the canonical `task/<id>` merge and the adhoc `merge: <id>` one.
 *
 *  THREE states, this module's rule: `true` = git answered that a naming merge is an ancestor of
 *  `ref`; `false` = git answered there is none; `null` = git could not be ASKED (no such ref — e.g. a
 *  project still on the single-branch model — a non-repository dir, or the process never ran). Both
 *  current callers fold `null ⇒ false`, and in each one's own context that is the CONSERVATIVE
 *  direction (slot-refill: "not landed ⇒ still dispatchable", which cannot strand work; over90: "no
 *  positive landed evidence ⇒ the 90m alarm still fires", which cannot silence a stuck task) — the
 *  folds stay at the call sites, per this module's standing rule. */
export function hasMergeIntoIntegrationLine(
  root: string,
  taskId: string,
  ref: string = INTEGRATION_REF_DEFAULT
): boolean | null {
  const r = git(root, ['log', ref, '--format=%H', '--merges', '--grep', taskId], {
    timeout: MERGE_RECORD_TIMEOUT_MS,
  });
  if (r.status !== 0) return null;
  return r.stdout.trim().length > 0;
}
