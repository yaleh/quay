#!/usr/bin/env node
// full-suite-runner.ts — run the FULL suite as OUTER background async, writing
// .quay/full-suite-state.json with the canonical suite-state shape.
//
// Task: gap-full-suite-belongs-to-outer-background-above-3-min
//   AC1 — result writes `.quay/full-suite-state.json` (well-known location):
//         {state: running|green|red, runner: outer|inner, startedAt, finishedAt,
//          durationMs, laneCount}
//   NOTE (gap-batch-merge-gate-reads-stale-green, 2026-08-08): `finishedAt` is written as EPOCH
//         SECONDS (integer), NOT ISO 8601 — the batch-merge freshness gate's Contract measure is
//         `python3 -c "... int(time.time()-d.get('finishedAt', 0))"`, which needs epoch. `startedAt`
//         stays ISO 8601 (human-readable run-start marker; the freshness gate parses BOTH forms).
//   AC2 — the runner marks state=red the MOMENT a failure line is detected on the
//         suite's stream — NOT after the full run finishes — shrinking the
//         "went red → discovered red" window.
//   AC5 — every run records durationMs (finishedAt - startedAt) = the measurement
//         hook for the threshold rule (suite_duration >= 3 min => outer centralized
//         background; < 3 min => delegate to inner per-task and eliminate "batch").
//   AC6(i) — outer background run while inner keeps dispatching/merging: this script
//         spawns the suite, writes state, and exits; it does not block the outer
//         tick and does not block the inner layer.
//   AC4 — state=red IS the stop-dispatch signal the inner layer reads
//         (fast-mode-loop-tick.md step 3): red => inner stops new dispatch AND holds
//         completed-agent fan-in until the outer re-greens.
//
// Task: gap-full-suite-runner-concurrency-default-and-gate (2026-08-05, ABORT #5)
//   AC1 — the default laneCount is NPROC-DERIVED (max(1, floor(nproc / AMPLIFICATION)),
//         AMPLIFICATION = 1.0 since the AC5 cost-side experiment ran
//         (gap-dod-two-green-runs-and-over90-budget-are-mathematically-incompatible, 2026-08-08:
//         zero cancelled at concurrency 4 AND 8 on the same selected set; nproc is the wall-clock
//         sweet spot) — the SAME derivation as test.sh's AC5, NOT the hardcoded 8. On this box
//         nproc=4 ⇒ 4.
//   AC2 — the --test-concurrency splice is a REPLACE, not an append: any existing
//         --test-concurrency=* (both `=` and space spellings) is stripped from the command
//         before the effective value is spliced, so the spawned process shows EXACTLY ONE
//         --test-concurrency=<effective>. ABORT #5 was `--test-concurrency=8 =8` (two 8s) —
//         the outer's explicit 8 and test.sh's own default 8 coexisted, and last-flag-wins
//         silently reverted to 8 with no criterion catching it.
//   AC3 — the shared resource gate (plugin/scripts/resource-gate.sh --for full-suite) is
//         consulted BEFORE the suite starts; on WAIT the runner does NOT start and leaves the
//         state file untouched (still running/green).
//   AC5 (reason axis) — red states carry a `reason` field: "failed" (a real failure was
//         detected — the stop-dispatch signal) or "aborted" (the run produced NO correctness
//         conclusion — spawn error / early gate-WAIT exit; MUST NOT stop dispatch) or
//         "infra-error" (the DIRECT test.sh child was signal-killed — an environment problem;
//         gap-infra-error-false-positive-from-test-internal-kill: only the child's EXIT STATUS
//         classifies this, never a `Killed`/`__ENVFAIL__` marker a test's internal kill prints).
//
// Task: gap-lanes-nproc-concurrent-suites-accounting (2026-08-13)
//   AC1/AC2/AC3 — every verification-round record carries the round's CONCURRENCY VARIABLES so a
//         cross-round comparison can attribute "this round is slower" to machine concurrency rather
//         than to the change being measured: `nproc` (host parallelism, os.availableParallelism() —
//         read-host, never a literal, hard-rule-4 推论二 family), `concurrentSuiteSlots` (the
//         configured QUAY_MAX_CONCURRENT_SUITES, the 2-slot knob ②), `concurrentSuitesRunning` (the
//         ACTUAL number of suites running at the same time as this round = 1 + the slots OTHER suites
//         held at round start, capped at the slot count). After the 2-slot lock, concurrent-suite
//         count is a NEW variable; not recording it makes cross-round comparison impossible.
//
// It also tees the suite's stdout+stderr to a log file (default .quay/full-suite.log)
// so the outer's verification gate can grep the 判绿 markers (cancelled 0 /
// FULL-SUITE-EXIT=0 / tests N = reference).
//
// Usage (from the workspace root; the outer starts this with a background subagent /
// run_in_background:true so the tick is not blocked):
//   node --no-warnings --experimental-strip-types plugin/scripts/full-suite-runner.ts \
//     [--command "<test command>"]   # default: bash scripts/test.sh (canonical full suite)
//     [--root <path>]                # the TESTED CHECKOUT (spawn cwd + git HEAD anchor; default repo root)
//                                    # gap-verification-round-in-one-shot-worktree: when --root IS the main
//                                    #   repo (root === REPO_ROOT — the outer verification round and the
//                                    #   suite-state-trigger retrigger), the runner AUTO-PROVISIONS a one-shot
//                                    #   worktree (provision-verify-worktree.sh — its first production caller),
//                                    #   runs the suite in it with the state/log in <main>/.quay (config C
//                                    #   NODE_COMPILE_CACHE reuse), and tears it down after. Pass
//                                    #   --one-shot-worktree to force the same for a non-main root; a root
//                                    #   that is ALREADY a worktree (a caller passing --root <wt>) is never
//                                    #   re-provisioned.
//     [--state-dir <path>]           # the .quay STATE/LOG directory (gate write location);
//                                    #   default: <root>/.quay (backward compatible single-location)
//                                    #   gap-suite-state-split-across-worktree-and-gate: when --root is
//                                    #   a WORKTREE, pass --state-dir <main-repo>/.quay so the gate
//                                    #   (inner stop conditions + suite-state-trigger, which read ONLY
//                                    #   the main repo's relative .quay/full-suite-state.json) sees the
//                                    #   SAME result — full-suite-state.json, full-suite.log and
//                                    #   verification-round.jsonl all land in <state-dir>.
//     [scope]                        # gap-worktree-scoped-runs-consume-resources-but-produce-no-signal:
//                                    #   every state carries `scope: main|worktree` (which checkout
//                                    #   produced it), and the resource gate is asked with
//                                    #   --main-repo-priority ONLY when --root is the MAIN repo — so the
//                                    #   main-repo full suite (the signal subagents wait for) is not
//                                    #   PERMANENTLY blocked by worktree scoped load (deferrable). A
//                                    #   worktree's own full-suite run gets NO priority (it is itself
//                                    #   deferrable).
//     [--state-file <path>]          # default: <state-dir>/full-suite-state.json
//     [--log-file <path>]            # default: <state-dir>/full-suite.log
//     [--lane-count <n>]             # default: max(1, floor(nproc/1.0)) = nproc (AC1, cost-side-verified)
//     [--shards <n>]                 # OPT-IN shard mode (gap-suite-parallel-shard-binding): default 1
//                                    #   (the single scheduler). ≥2 ⇒ the scheduler runs n shard children
//                                    #   in parallel and fan-ins their certificates (same base/candidate/
//                                    #   config; selections partition the full set exactly). Whether it
//                                    #   may become the default is decided by the A/B in
//                                    #   docs/analysis/suite-parallel-ab.json, not by this flag.
//     [--serial-concurrency <n>]     # serial-phase internal concurrency, passed to test.sh as
//                                    #   QUAY_SERIAL_CONCURRENCY (default: host parallelism —
//                                    #   os.availableParallelism(), gap-ac44-concurrent-phases-
//                                    #   read-host-parallelism; explicit flag always wins)
//     [--lowconc-concurrency <n>]    # lowconc-phase internal concurrency, passed as
//                                    #   QUAY_LOWCONC_CONCURRENCY (default: host-derived
//                                    #   max(1, floor(nproc/(S×P))), = serial —
//                                    #   gap-lowconc-concurrency-restore-host-derived; explicit flag
//                                    #   always wins)
//     [--runner <outer|inner>]       # gap-runner-field-hardcoded-outer-not-measurement: the layer
//                                    #   identity this round records (outer/inner). Default: derived
//                                    #   from the SAME source the state path uses (scope —
//                                    #   isGitWorktree(root)): a worktree-scoped run ⇒ "inner", a
//                                    #   main-scoped run ⇒ "outer". Explicit flag always wins
//                                    #   (aligned with pre-verified-round-record.ts --runner).
//     [--sync]                       # wait for the suite to finish before exiting
//
// Suite child provider-HOME isolation (gap-suite-child-provider-home-isolation):
//   The suite child's provider config roots are isolated per run: HOME, CODEX_HOME, CLAUDE_CONFIG_DIR
//   and XDG_CONFIG_HOME/DATA_HOME/CACHE_HOME/STATE_HOME point into `<tmp>/quay-run-<id>/home`.
//   A MINIMAL credential/config subset is seeded READ-ONLY from the operator home
//   (`~/.codex/auth.json`, `~/.claude/.credentials.json`, `~/.claude/settings.json`, `~/.claude.json`;
//   mode 0600) so provider auth still works; `sessions/`, `projects/`, `history` and caches are NEVER
//   copied, and nothing a provider writes escapes the per-run namespace (reclaimed with it).
//   QUAY_SUITE_HOME_MODE=isolated (DEFAULT) — the behavior above; a creation/seeding failure is
//   FAIL-CLOSED (state=red reason=aborted + a named reason; it never silently uses the real HOME).
//   QUAY_SUITE_HOME_MODE=inherit  — explicit ESCAPE HATCH: children inherit the operator's
//   HOME/CODEX_HOME/CLAUDE_CONFIG_DIR (pre-isolation behavior; for diagnosis / the rare test that
//   genuinely needs the real home). It is logged every round so the bypass is visible.
//   Any other value is an ERROR (exit path: state=red reason=aborted) — a typo is not a mode.
//
//   WORKSPACE-SCOPED POLICY (gap-suite-home-policy-worktree-scope): `inherit` for one workspace
//   instead of the whole host. The carrier is `$XDG_CONFIG_HOME/quay/suite-home-mode`
//   (default `$HOME/.config/quay/suite-home-mode`), one rule per line:
//       <isolated|inherit> <workspace-root>      # scoped rule
//       isolated                                 # == the default (an unscoped `inherit` is REJECTED)
//   Specificity: exact worktree > source workspace (the primary checkout a linked worktree was cut
//   from, derived only when git's common-dir/top-level chain validates) > global default. Paths are
//   canonicalized best-effort with realpath, falling back to normalized `path.resolve` equality.
//   A non-Git root, bare repository, failed `rev-parse`, missing/invalid common dir, or a root that
//   is not git's reported top level matches ONLY the supplied root. `QUAY_SUITE_HOME_SCOPE` narrows
//   an env override the same way; outside it the override does not apply. Every round prints one
//   `suite-home-policy {json}` line naming the selected scope, the effective mode and the reason.
//
// Concurrency knob FORK (gap-full-suite-runner-red-pattern-matches-bare-x-vitest-false-red AC3):
// the --lane-count splice only applies to node:test/test.sh projects (--test-concurrency=N).
// For a vitest project pass --command "npx vitest run --maxWorkers=<n>" — vitest's real
// file-level parallel flag is --maxWorkers (archguard ran the full suite with --maxWorkers=8,
// 4902 passed); the runner leaves non-test.sh commands untouched.
//
// Exit: 0 if the suite is green, 1 if red OR the resource gate said WAIT (not started).
// The durable signal the inner reads is the state file, not the exit code.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import readline from "node:readline";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
// parseArg now lives in gate-script-base.ts as `flagValue` (it was one of the byte-identical
// copies of the indexOf+next-arg idiom in plugin/scripts; .quay/routine-findings.jsonl finding
// `arg-parsing-helper-family`, routine `semantic-dedup-scan`).
import { flagValue, toEpochSeconds } from "./gate-script-base.ts";
import { nearestRankIndex } from "./dist-stats.ts";

import { runOnce, isRunnerInFlight, type SuiteState as TriggerSuiteState } from "./suite-state-trigger.ts";
// gap-precommit-guard-blocks-commits-not-working-tree-edits — the assertion-surface resolution is the
// PRE-COMMIT GUARD's (the SAME judged-object registry the guard reads; AC51 doc-class files already
// excluded). The runner snapshots that surface to DETECT a mid-round edit to a file the running round
// reads — reuse the single source, never a hand-rolled copy (CLAUDE.md 硬规则 1).
import { resolveAssertionSurface } from "./precommit-guard.ts";
import {
  resolveKernelSibling,
  resolveKernelPluginRoot,
  sharedHostCeilingBytes,
  // gap-suite-memory-policy-provenance-0-5-comment-drift — the ceiling's ADDENDS come from the same
  // module as the ceiling itself (⛔ not a second formula here, 硬规则 5b): the evidence must say which
  // term bound the value instead of leaving it to be reverse-engineered from the byte count.
  sharedHostCeilingProvenance,
  SHARED_HOST_MIN_CEILING_BYTES,
  listSharedHostScopes,
  procStartTimeMs,
  type SharedHostCeilingProvenance,
} from "./driver-runtime.ts";
import { getLoad1 } from "./checker-cost.ts";
import { scanFamily, kindForFile } from "./known-load-sensitive.ts";
// gap-leak-residue-per-run-namespace-isolation — the runner-level unified cleanup REUSES the
// owner-liveness criterion (dirHasLiveOwner) already implemented in the run-namespace sweep helpers
// (the 2026-08-08 two-layer-blind invariant: cleanup is PATH-OWNERSHIP + OWNER-LIVENESS based,
// never a name-based batch kill). `sweepRunNamespaces` = pre-suite orphan sweeper over ALL
// /tmp/quay-run-* dirs; `sweepRunNamespace(id)` = post-suite clean of THIS run's own subtree.
// These are RUNTIME fs-only sweepers — they live in plugin/scripts/run-namespace-sweep.mjs
// (a PRODUCTION module, shipped in the npm-pack bundle), NOT the test helper: package.sh excludes
// plugin/test/ from the bundle, so importing from there breaks build-plugin-dist (round 123/124).
import { sweepRunNamespaces, sweepRunNamespace, killRegisteredServers } from "./run-namespace-sweep.mjs";
// gap-test-harness-tmp-dir-leak — the bounded-age temp-root reaper (the SAME instrument
// scripts/test.sh's exit path calls through its .sh wrapper, so there is one implementation of
// "residue vs in-use" and one telemetry line shape). The runner owns the run's temp root on the
// full-suite path: it creates it, exports TMPDIR/TMP/TEMP into the child's env, and reaps it at
// teardown — the child (scripts/test.sh via plugin/scripts/suite-temp-root.sh) ADOPTS a root that
// is already set rather than creating a second one, so runner-side bookkeeping (the quay-run-<id>
// namespace, the server registry) and the tests agree on where <tmp> is.
import { reapTempRoots, tempRootTelemetryLine, parseDurationMs, DEFAULT_EXCLUDES } from "./temp-root-reaper.ts";
// gap-single-file-test-duration-trend-unwatched AC1/AC2 (fan-in 9edf2cb9, hand-merged into the
// develop→integration convergence 2026-08-09): land the suite's per-file __PERFILE__ duration
// history + compare against the last round (the trend dimension — per-file durations WATCHED round
// over round; see integration's version of this file for the original placement).
import { landMeasureHistory, compareLastTwoRounds, parsePerFileLines, normalizePerFileKey } from "./measure-trend-check.ts";
import type { PerFileRecord } from "./measure-trend-check.ts";
// gap-suite-concurrency-ff-gate-and-slot-ssot — the CANONICAL suite-slot implementation (single
// definition point for "the suite lock slots": suiteLockSlotCount = 旋钮② QUAY_MAX_CONCURRENT_SUITES,
// suiteLockSlotPaths = base.0..S-1, suiteLockBase = env override → git-common-dir). yieldedSuiteSlotCount /
// countHeldSuiteLocks read it so concurrentSuitesRunning follows S (S=3 ⇒ .0/.1/.2 probed, never a
// fixed two-slot destructure). countHeldSuiteLocks (and its probeLockHeld primitive) now live in that
// module rather than here: this file's private copies were byte-identical to pre-verified-round-record's
// (routine `semantic-dedup-scan` finding `probe-lock-held`) ⇒ two homes, free to drift.
import { suiteLockSlotPaths, suiteLockBase, countHeldSuiteLocks } from "./suite-lock-slots.ts";
import { readSuiteParams, suiteParamsToEnv } from "./suite-params.ts";

// ── gap-ac128-hub-split-harness-concerns — harness-critical families extracted to focused files ──
// The red/failure parsing, concurrency/lane, tested-tree state, and state-write families were each
// extracted (verbatim) into a focused HUB file so the two monoliths no longer carry their definitions.
// Imported here for the runner's internal use (run() etc.) and re-exported so the runner's public API
// surface — and every importer (full-suite-runner.test.mjs etc.) — is byte-for-byte unchanged. Each new
// file is a HUB (suite-bucket-hub-list.ts HUB_FILES), so a change to any of them still forces the full
// suite (harness-critical must be fully verified). `writeState` is imported but NOT re-exported (it
// stays module-private to this boundary, same as before the split).
import { gateScanCause, isFailureLine, buildStaticCheckFailures, specTestAtFile, specFailureTestName } from "./runner-red-parse.ts";
import { concurrentSuiteSlots, hostParallelism, spliceConcurrency, defaultLowconcConcurrency, testProcessesInUse } from "./runner-concurrency.ts";
import { hostShareForDefault, applyHostShare, divideByHostShare, declaredMainCeiling } from "./host-share.ts";
import { readVerifiedCommit, readTreeState, contentHash, snapshotAssertionSurface } from "./runner-tree-state.ts";
import type { AssertionSurfaceSnapshot } from "./runner-tree-state.ts";
import { writeState, appendVerificationRound } from "./runner-state-write.ts";
import { repoRoot } from "./repo-root.ts";

export { gateScanCause, isFailureLine, buildStaticCheckFailures } from "./runner-red-parse.ts";
export { concurrentSuiteSlots, hostParallelism, spliceConcurrency, stripConcurrencyFlags } from "./runner-concurrency.ts";
export { readVerifiedCommit, readTreeState, contentHash, snapshotAssertionSurface } from "./runner-tree-state.ts";
export type { TreeState, AssertionSurfaceSnapshot } from "./runner-tree-state.ts";
export { readStateRunId, writeStateGuarded, appendVerificationRound } from "./runner-state-write.ts";

// ── gap-arch-import-cycles-zero — the suite state/record TYPE family moved to a leaf module ──────
// These are TYPES ONLY (no runtime value), so the edge to full-suite-runner-types.ts is a TYPE edge:
// it cannot form a value cycle, and the new module imports nothing back. Declarations moved verbatim;
// the `export type` re-export keeps this module's public API byte-for-byte unchanged.
import type {
  SuiteStateValue,
  SuiteStateReason,
  SuiteRoundReason,
  SuiteFailure,
  StaticCheckViolation,
  SuiteStateStaticCheck,
  SuiteState,
  FailClosedChecker,
  NotEvaluatedChecker,
  TestsNotRun,
  SuiteRoundRecord,
  SuiteMemoryEvidence,
  SuiteMemoryMaxPolicy,
  SuiteMemoryStatSample,
  SuiteMemoryTelemetry,
  SuiteConcurrencyReading,
  SuiteProcessTreeAccounting,
} from "./full-suite-runner-types.ts";
export type {
  SuiteStateValue,
  SuiteStateReason,
  SuiteRoundReason,
  SuiteFailure,
  StaticCheckViolation,
  SuiteStateStaticCheck,
  SuiteState,
  FailClosedChecker,
  NotEvaluatedChecker,
  TestsNotRun,
  SuiteRoundRecord,
  SuiteMemoryEvidence,
  SuiteMemoryMaxPolicy,
  SuiteMemoryStatSample,
  SuiteMemoryTelemetry,
  SuiteConcurrencyReading,
  SuiteProcessTreeAccounting,
} from "./full-suite-runner-types.ts";

const REPO_ROOT = repoRoot();

// gap-perfile-cpu-cost-collection — route (a) 子进程自报 preload seam. The preload module
// (plugin/scripts/per-file-cpu-report.mjs), loaded into every node process of a measured suite via
// `NODE_OPTIONS=--require=<this>`, reports each isolated test-file child's OWN process.cpuUsage() into
// a per-run dir; measure-suite-reporter.mjs reads it back to append `cpu_ms=<n>` to the `__PERFILE__`
// line. Append (never overwrite) a pre-existing NODE_OPTIONS so a caller-set value survives (NODE_OPTIONS
// is space-separated flags; the last --require wins in node, but we only ADD ours, never drop theirs).
export const PER_FILE_CPU_PRELOAD = path.join(resolveKernelPluginRoot(), "scripts", "per-file-cpu-report.mjs");

/** Append the per-file-CPU preload `--require` to an existing NODE_OPTIONS value (or build it fresh). */
export function withPerFileCpuPreload(existingNodeOptions: string | undefined): string {
  const requireFlag = `--require=${PER_FILE_CPU_PRELOAD}`;
  const prior = existingNodeOptions && existingNodeOptions.trim() ? existingNodeOptions.trim() : "";
  return prior ? `${prior} ${requireFlag}` : requireFlag;
}

// AC5 reason axis (gap-suite-state-has-no-reason-axis-failed-aborted-infra AC1/AC3) — ABORT markers
// that flip state to red + reason=aborted: the suite emitted NO correctness conclusion. The concrete
// shape today is test.sh's INTERNAL resource-gate fail-closed: when the gate says WAIT, test.sh
// prints `resource gate says WAIT — not running the full suite ...` and exits 1 in ~6s WITHOUT
// running a single test. A real failure line (FAILURE_PATTERNS) still wins over an abort marker
// (a failure conclusion is never downgraded); an abort marker is only applied when no failure line
// has been seen. A generic non-zero exit with NEITHER marker stays failed (fail-closed catch-all).
// NOTE — stream-content kill markers (`__ENVFAIL__` / `Killed` / `SIGKILL`) are deliberately NOT in
// this list: a test can kill an INTERNAL subprocess (e.g. resource-gate.test.mjs kills a child to
// test the resource gate) and print `__ENVFAIL__ killed by SIGKILL` while STILL passing — a stream
// marker is not evidence the RUNNER's direct test.sh child was torn down (gap-infra-error-false-
// positive-from-test-internal-kill). Only the direct child's EXIT STATUS (childKilledBySignal,
// below) classifies a signal-kill ⇒ reason=infra-error.
const ABORT_PATTERNS: RegExp[] = [
  /resource gate says WAIT/, // test.sh internal gate fail-closed — the suite never ran tests
  /not running the full suite/, // same gate-WAIT message (both halves of the canonical line)
  /another full suite holds/, // single-flight lock-WAIT (gap-runner-no-kill-on-red-and-no-max-runtime-hang-leak AC4): a PRIOR run's flock blocked this test.sh → 0 test output → NO correctness conclusion → aborted, not failed
  /single-flight lock; waited/, // same lock-WAIT message (both halves of the canonical line)
];

// ── suite child liveness guards (gap-runner-no-kill-on-red-and-no-max-runtime-hang-leak AC2/AC3) ────
// The runner previously waited for test.sh's `close` forever: a hung node --test subprocess (round-164)
// leaked the runner + test.sh 20+ min, holding the single-flight flock (which then lock-blocked the
// next round → misjudged failed instead of aborted). Three bounded guards:
//   - SUITE_MAX_RUNTIME_MS: hard ceiling on the suite child's wall-clock (the real suite is ~15-21 min;
//     45 min is 2-3x — a legitimately-slow suite must never false-trigger). On fire → kill tree + reason=timeout.
//   - SUITE_SILENCE_MS: no stdout/stderr line for this long ⇒ the suite is hung, not working. On fire →
//     kill tree + reason=hung.
//   - RED_GRACE_MS: once redDetected, let the suite collect the failing-tests summary for this long,
//     then kill the tree if it still hasn't exited (a red suite whose test.sh hangs must not leak the flock).
// Env seams keep the runner tests hermetic (QUAY_TEST_SUITE_MAX_RUNTIME_MS / _SILENCE_MS / _RED_GRACE_MS).
export const SUITE_MAX_RUNTIME_MS = Number(process.env.QUAY_TEST_SUITE_MAX_RUNTIME_MS ?? 45 * 60_000);
export const SUITE_SILENCE_MS = Number(process.env.QUAY_TEST_SUITE_SILENCE_MS ?? 15 * 60_000);
export const RED_GRACE_MS = Number(process.env.QUAY_TEST_RED_GRACE_MS ?? 30_000);
// 人 2026-08-12 裁定①（早杀默认关闭）：kill-on-red 让红后 30s 在飞的所有文件记成 `passed=false` 并进
// failures[] —— 失败集被「杀死时刻的在飞集合」污染（外部 SIGTERM/cgroup OOM 同效），造成「每轮浮出
// 不同名单」的假象。缺省跑完完整套件、让所有文件自然结束，才能拿到未被截断的失败集合；早杀仅作
// hung-child 兜底，显式 `QUAY_TEST_KILL_ON_RED=1` 才启用。
export const KILL_ON_RED = process.env.QUAY_TEST_KILL_ON_RED === "1";
// manager 2026-08-10 15:2x — failures[] was structurally capped at 1 (push inside the !redDetected
// guard); now EVERY failure line pushes. Cap the list so a pathological round cannot grow it unbounded.
export const MAX_RECORDED_FAILURES = 200;

// ── static-check red detection (gap-full-suite-state-red-no-failure-detail-static-check-invisible) ──
// When run_static_checks fails (task-contract-check ratchet growth / test-framework-policy /
// test-isolation violations / a ceiling breach), test.sh aborts under `set -e` BEFORE the node --test
// phase, so the suite stream shows the checker's violation output and a non-zero exit — but NONE of
// the FAILURE_PATTERNS (no `not ok`, no `# fail`, no FULL-SUITE-EXIT marker). The runner previously
// classified this as the fail-closed catch-all reason="failed" with failures=[] empty — the 20:48Z
// readability gap (state=red + reason=failed + failures=[] looks like an interrupted run, the real
// cause only in the log). The patterns below separate "the red came from a STATIC CHECK" from
// "the red came from a TEST FAILURE".
//
// FAILURE markers (a PASSING run never emits these — they are the exit-1 signals):
const STATIC_CHECK_FAILURE_PATTERNS: RegExp[] = [
  /new since baseline:\s*[1-9]\d*/, // task-contract ratchet GROWTH (K>0) — the 20:48Z 真因
  /(?:over|exceed(?:s|ed)?) the ratchet ceiling/, // any shrink-only ratchet ceiling breach (test-framework-policy / test-isolation say "over"; task-contract says "exceed")
  /ceiling was RAISED/, // shrink-only ceiling raised (task-framework-policy / test-isolation / task-contract)
  /CEILING BREACH/, // dod-suite-line grandfather-list ceiling breach
  /\bFAIL:\s*\d+\s+(?:ratchet\s+)?violation/, // test-framework-policy (`FAIL: N violation(s):`) / test-isolation (`FAIL: N ratchet violation(s):`)
  /^STATIC_CHECK_FAILED:/, // checker-cost-lib fail-closed (gap-static-check-red-failures-capture-only-task-contract-shape): a run_static_checks checker exited non-zero — the real cause line round-84's failures[] could not see (it only knew the task-contract VIOLATION shapes)
];
// DETAIL lines (appear on passing runs too — baselined violations are listed; only failure-relevant
// when a FAILURE marker above is present):
const STATIC_CHECK_VIOLATION_RE = /^VIOLATION:\s*(\S+)\s*[—\-]\s*([^:]+):\s*(.*)$/;
const STATIC_CHECK_SUMMARY_RE = /^violations:\s*(\d+)\s+unique across\s*(\d+)\s+task/;
const STATIC_CHECK_RATCHET_RE = /^ratchet ceiling:\s*(\d+);\s*new since baseline:\s*(\d+)/;
// checker-cost-lib fail-closed line (gap-static-check-red-failures-capture-only-task-contract-shape):
//   STATIC_CHECK_FAILED: <name> exit=<rc>  (one line per failing checker, on stderr)
const STATIC_CHECK_FAILED_RE = /^STATIC_CHECK_FAILED:\s*(\S+)\s+exit=(\d+)/;
// checker-cost-lib not-evaluated line (gap-not-evaluated-checkers-never-persisted):
//   STATIC_CHECK_NOT_EVALUATED: <name>  (one line per inert checker, on stderr, exit 3 → return 0)
// No exit code — it is a THIRD state (NOT a red, NOT a pass), so it must never match
// isStaticCheckFailureLine / STATIC_CHECK_FAILED_RE (which would turn an inert guard into a red).
const STATIC_CHECK_NOT_EVALUATED_RE = /^STATIC_CHECK_NOT_EVALUATED:\s*(\S+)/;

/** Does a stream line carry a STATIC-CHECK FAILURE signal (a passing run never emits it)? */
export function isStaticCheckFailureLine(line: string): boolean {
  return STATIC_CHECK_FAILURE_PATTERNS.some((re) => re.test(line));
}

/**
 * Parse ONE static-check detail line (best-effort; returns null when the line is not a static-check
 * detail). The three shapes are task-contract-check's `VIOLATION:` / summary / ratchet lines; each
 * carries a different subset of the machine-readable fields the state needs.
 */
export function extractStaticCheckDetail(line: string): {
  violation?: StaticCheckViolation;
  violations?: number;
  taskCount?: number;
  ceiling?: number;
  newSinceBaseline?: number;
} | null {
  const violationM = STATIC_CHECK_VIOLATION_RE.exec(line);
  if (violationM) {
    return {
      violation: {
        file: violationM[1],
        code: violationM[2].trim(),
        what: violationM[3].trim(),
        line,
      },
    };
  }
  const summaryM = STATIC_CHECK_SUMMARY_RE.exec(line);
  if (summaryM) return { violations: Number(summaryM[1]), taskCount: Number(summaryM[2]) };
  const ratchetM = STATIC_CHECK_RATCHET_RE.exec(line);
  if (ratchetM) return { ceiling: Number(ratchetM[1]), newSinceBaseline: Number(ratchetM[2]) };
  return null;
}

/**
 * Parse ONE checker-cost-lib fail-closed line into a FailClosedChecker (best-effort; null when the
 * line is not a `STATIC_CHECK_FAILED:` shape or carries an unparseable exit code).
 */
export function extractFailClosedChecker(line: string): FailClosedChecker | null {
  const m = STATIC_CHECK_FAILED_RE.exec(line);
  if (!m) return null;
  const exitCode = Number(m[2]);
  if (!Number.isInteger(exitCode) || exitCode < 0) return null;
  return { name: m[1], exitCode, line };
}

/**
 * Parse ONE checker-cost-lib not-evaluated line into a NotEvaluatedChecker (best-effort; null when the
 * line is not a `STATIC_CHECK_NOT_EVALUATED:` shape). ⛔ A NOT-EVALUATED line must NEVER match the
 * fail-closed parse (`STATIC_CHECK_FAILED_RE` requires `exit=<rc>`, which this line lacks) and must
 * NEVER be flagged by `isStaticCheckFailureLine` (it is not a failure — the suite continues GREEN).
 */
export function extractNotEvaluatedChecker(line: string): NotEvaluatedChecker | null {
  const m = STATIC_CHECK_NOT_EVALUATED_RE.exec(line);
  if (!m) return null;
  return { name: m[1], line };
}

// gap-static-gate-tests-not-run-machine-line — the THREE-STATE "no test result" machine line
// (runner-static-gate.ts emit_tests_not_run, written when the static gate aborted scripts/test.sh
// under `set -e` BEFORE the node --test phase):
//   TESTS_NOT_RUN: <gate> — <one-line cause>
// THE ONE AND ONLY PARSE POINT for it (硬规则 5b). It is deliberately NOT a failure pattern: no
// test failed (none ran), so it must never be read as reason=failed nor as a pass — the verdict
// carries `testsRan:false` + the named reason instead (硬规则 3b: absent evidence must not share
// the shape of a qualified green).
const TESTS_NOT_RUN_RE = /^TESTS_NOT_RUN:\s*([A-Za-z0-9_.-]+)\s+—\s+\S/;

/** Parse the `TESTS_NOT_RUN: <gate> — <cause>` third-state line (null when not that shape). */
export function extractTestsNotRun(line: string): TestsNotRun | null {
  const m = TESTS_NOT_RUN_RE.exec(line);
  if (!m) return null;
  return { gate: m[1], line };
}

// gap-streaming-red-cascade-amplifies-failures-array AC1 — the KNOWN suite-state-asserting TEST FILES:
// tests that read the shared `.quay/full-suite-state.json` and assert `state=running with finishedAt
// null while the suite runs` (full-suite-runner.test.mjs AC1 / laydown-set-check.test.mjs AC1). When
// the runner EARLY-REDS (AC2 — the shared state flips to red the moment a load-sensitive test fails),
// these tests — running LATER in the same suite — read the red state and fail: a CASCADE failure, NOT
// an independent code failure (round 130: ×3 full-suite-runner + ×1 laydown-set-check — the
// checker-cost flake's early-red amplified the round's failures[] 3×). This is the assertion-surface
// manifest: it must be extended whenever a NEW test file starts reading the shared suite-state and
// asserting on its in-flight shape.
const STATE_ASSERTING_TEST_FILES = new Set([
  // gap-suite-split-15-over-30s-test-files (2026-09-17): the monolith was split into `<stem>-sNN`
  // shards; the in-flight-state assertion (AC1 — `state ∈ {running, red}` with finishedAt null while
  // the round runs) now lives in `full-suite-runner-s02.test.mjs`. The set is a manifest of the test
  // FILES that read the shared state, so the entry must name the shard that actually holds the test —
  // naming the removed monolith would silently retire the cascade classification for this family.
  "plugin/test/full-suite-runner-s02.test.mjs",
  "plugin/test/laydown-set-check.test.mjs",
]);

/** True when a failure's file is a KNOWN suite-state-asserting test file (a cascade candidate). */
export function isStateAssertingTestFile(file: string | undefined): boolean {
  return typeof file === "string" && STATE_ASSERTING_TEST_FILES.has(file);
}

/**
 * gap-streaming-red-cascade-amplifies-failures-array AC1/AC2 — SEGMENT a round's failure entries so
 * `failures[]` (the triage / stop-dispatch / red-rate input) never carries the two populations that
 * distort it:
 *   - CASCADE entries (`derived: "cascade"`) — failures of KNOWN suite-state-asserting test files
 *     that fail reading the early-red shared state, NOT because the code under test broke. They get
 *     their own `derived` array (round 130: ×3 full-suite-runner + ×1 laydown-set-check).
 *   - UNATTRIBUTED entries (no `file`) — the round-130 "×3 (no file)" population that `--partition`
 *     could only throw into not-in-family. They get their own `unattributed` array (AC2/AC6 — listed,
 *     never silently dropped).
 * `failures[]` main set = real, file-attributable, non-cascade failures only. The round-130 three
 * counts (verification-round fail / outer early-read / state terminal) finally agree on this set.
 */
export function segmentFailures(failures: SuiteFailure[]): {
  failures: SuiteFailure[];
  derived: SuiteFailure[];
  unattributed: SuiteFailure[];
} {
  const main: SuiteFailure[] = [];
  const derived: SuiteFailure[] = [];
  const unattributed: SuiteFailure[] = [];
  for (const f of failures ?? []) {
    if (isStateAssertingTestFile(f.file)) derived.push({ ...f, derived: "cascade" });
    else if (!f.file) unattributed.push(f);
    else main.push(f);
  }
  return { failures: main, derived, unattributed };
}

/**
 * gap-streaming-red-cascade-amplifies-failures-array AC1/AC2 — the segmented failure fields for a
 * state/round write. `failures` is OMITTED when the main set is empty (the gap-suite-red-verdict-
 * carries-empty-failures-payload invariant: a red verdict never writes `failures: []` — the derived /
 * unattributed fields carry the payload instead); `derived` / `unattributed` are present only when
 * non-empty.
 */
export function segmentedFailureFields(failures: SuiteFailure[]): {
  failures?: SuiteFailure[];
  derived?: SuiteFailure[];
  unattributed?: SuiteFailure[];
} {
  const seg = segmentFailures(failures);
  return {
    ...(seg.failures.length ? { failures: seg.failures } : {}),
    ...(seg.derived.length ? { derived: seg.derived } : {}),
    ...(seg.unattributed.length ? { unattributed: seg.unattributed } : {}),
  };
}

// gap-batch-merge-gate-reads-stale-green: `finishedAt` is normalized to EPOCH SECONDS for the
// batch-merge freshness gate's Contract measure (`suite_freshness = int(time.time() - finishedAt)`).
// toEpochSeconds — imported from gate-script-base.ts (was a byte-identical private copy here and in
// mirror-full-suite-state.ts; semantic-dedup-scan finding `to-epoch-seconds-copied`).

// ── AC6: append-only suite-duration sequence (gap-no-criterion-records-its-own-cost) ──────────────────
// `.quay/full-suite-state.json` is a SINGLE-STATE file overwritten every round — the previous
// round's durationMs is destroyed. The fix (same shape as the checker-cost ledger): append one line
// {round, startedAt, durationMs, laneCount, pass, fail, load} to `.quay/verification-round.jsonl`
// per run, NEVER overwriting the single-state file. After dozens of rounds the queryable sequence
// survives, so "what did the suite cost last hour" is answerable without hand-digging panes/commits.
//
// load = /proc/loadavg 1min field — the attribution-correction dimension (a same-n round that cost
// more is distinguishable as machine-busy rather than n-growth). Best-effort: a ledger write must
// never fail the run (mirrors checker-cost.sh's fail-open).

// `/proc/loadavg` 1min reader — ⛔ NOT declared here any more: the body was byte-identical to
// `packages/quay/src/gate/acceptance-runner.ts`'s `gateLoadAvg` (and, modulo a redundant `String(…)`
// wrapper, to `packages/quay/src/gate/engine.ts`'s `load1`) — routine `semantic-dedup-scan` finding
// `loadavg-readers`, task gap-routine-semantic-dedup-scan-loadavg-readers. The ONE implementation now
// lives in the kernel leaf (the only placement both layers reach: `packages/**` → `plugin/**` is the
// forbidden reverse edge), and it is re-exported under the ORIGINAL name so this module's public
// surface — and both live importers (`worker-driver.ts`, `worker-fan-in.ts`; the archived
// plugin/test/checker-cost.test.mjs lives under archive/ now) — is unchanged. 硬规则 5b: 转出，不复制第二份.
//
// ⛔ It must be `import … as readLoadAvg` + `export { readLoadAvg }`, NOT
// `export { readLoadAvg1 as readLoadAvg } from …`: a bare re-export binds ONLY the export table and
// leaves NO local name, so the two module-scope calls below (`run()`'s round-end `load` capture and
// the per-file cost row) were `ReferenceError: readLoadAvg is not defined` — the runner could not
// start at all, while every import-based assertion stayed green. The `import … as` form binds a real
// local of the SAME function object, so the export table, the local calls, and the kernel-identity
// assertion all resolve to one implementation.
import { readLoadAvg1 as readLoadAvg, readRunQueue } from "../../packages/quay/src/kernel/load-avg.ts";
export { readLoadAvg };

// gap-resource-gate-reads-lagging-loadavg-not-instantaneous-rd — the round record's run-queue fields.
// Read at the SAME point as `load` (round end / crash time), from the SAME single-implementation
// reader the load sampler uses (kernel `readRunQueue`), so the ledger row and the curve point carry
// one 口径. Returns a spread-ready object with NO keys when /proc/stat is unreadable — the
// absent-field contract (缺键 ≠ 0, 硬规则 3b): a fabricated `procs_running: 0` would read "nothing was
// runnable" at exactly the moment the instrument failed. ⛔ No verdict consumes these fields.
const runQueueFields = (): Partial<Pick<SuiteRoundRecord, "procs_running" | "procs_blocked" | "runq">> => {
  const rq = readRunQueue();
  if (!rq) return {};
  return { procs_running: rq.procs_running, procs_blocked: rq.procs_blocked, runq: rq.runq };
};

// ── gap-suite-hub-file-responsibility-strip — accounting family extracted to suite-accounting.ts ──
// The cgroup/systemd accounting family (per-phase cpu/psi differential reads + the systemd `Consumed`
// load fields) is PURE TELEMETRY — changing it never flips pass/fail — so it moved to suite-accounting.ts
// (a NON-hub file; an accounting-only change now takes the bucket path instead of the full suite).
// Imported here for the runner's internal use (PhaseDifferentialAccounting in run(); PhaseDiffRecord in
// SuiteRoundRecord; readScopeConsumedLoad + ScopeConsumedLoadRead at the round-end load capture) and
// re-exported so the runner's public API surface — and every importer (e.g. full-suite-runner.test.mjs)
// — is byte-for-byte unchanged.
import { PhaseDifferentialAccounting, readScopeConsumedLoad, effectiveParallelism, parseSystemdBytesToMb, resolveCgroupV2Dir, projectRoundMemPeak } from "./suite-accounting.ts";
import type { PhaseDiffRecord, RoundMemPeakProjection, ScopeConsumedLoadRead } from "./suite-accounting.ts";
// The suite's host-derived memory envelope reuses THE shared page-aligned `floor(totalmem × fraction)`
// pure function (⛔ not a second copy — 硬规则 5b). `packages/quay/src/systemd-scope.ts` is a
// node-builtin-only leaf (the same shared module `driver-runtime.ts` imports for the anchor/serve
// envelopes), so this `plugin/` → `packages/` edge adds no cycle.
// gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable — the scope properties and the
// availability probe are NOT spelled here any more: since
// `gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls` BOTH the real argv and
// the probe are built by ONE function (`boundedScopeArgv`, Core `systemd-scope.ts`, which this module
// no longer calls directly — the host adapter does). 「探测绿」therefore implies 「the real call
// accepts these properties」 STRUCTURALLY, not by two hand-kept lists (a host whose systemd rejects
// OOMPolicy=continue ⇒ probe unavailable ⇒ the suite runs un-enveloped AND the OOM test reports an
// explicit not-evaluated skip, never a silent pass).
import {
  defaultScopeMemoryMax,
  laneScaledScopeMemoryMax,
  pageAlignScopeBytes,
  SCOPE_ENVELOPE_HOST_FRACTION,
} from "../../packages/quay/src/systemd-scope.ts";
// gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls — the HOST ADAPTER: the
// ONE seam through which this runner measures a scope, launches a bounded child, and reads the OOM /
// memory counters. Linux cgroup v2 + systemd-run (`createLinuxCgroupV2Adapter`) is ONE implementation
// behind it; a host without cgroup v2 gets `createUnsupportedHostAdapter` and every reading comes back
// `{ value: null, reason }` — an `unknown` reading, ⛔ never a fabricated 0 (硬规则 3b/6).
import {
  scopeHandleFromDir,
  resolveHostResourceAdapter,
  spawnBounded,
  unavailable,
} from "./host-resource-adapter.ts";
import type {
  AdapterReading,
  HostResourceAdapter,
  MemoryEventReading,
  MemoryReading,
  MemoryStatBreakdown,
  ResourceLimits,
  ResourceScopeHandle,
} from "./host-resource-adapter.ts";
// The cgroup-aware "effective total memory" reading is NOT re-implemented here: the ONE cgroup
// hierarchy traversal (ancestor walk + quay-own-scope exclusion) and the ONE derivation live in
// `effective-capacity-probe.ts` (the shared probe). ⛔ 硬规则 5b — 不重复发明第二份探测实现.
import { collectReadings, computeEffectiveCapacity } from "./effective-capacity-probe.ts";

export {
  resolveCgroupV2Dir,
  parseCpuStatUsageUsec,
  parsePressureSomeTotal,
  readPhaseCounters,
  PhaseDifferentialAccounting,
  parseSystemdTimespanToSeconds,
  parseSystemdBytesToMb,
  parseSystemdConsumedLine,
  parseConsumedFromJournalOutput,
  readScopeConsumedLoad,
  effectiveParallelism,
} from "./suite-accounting.ts";
export type {
  PhaseCounters,
  PhaseCountersRead,
  PhaseDiffRecord,
  ParsedConsumedLine,
  ScopeConsumedLoadRead,
} from "./suite-accounting.ts";

// effectiveParallelism moved to suite-accounting.ts (.quay/routine-findings.jsonl finding
// `preverified-effective-parallelism`, routine `semantic-dedup-scan`): its body was byte-identical
// here and in pre-verified-round-record.ts ⇒ two homes for one cpu/wall expression. Imported above
// for internal use at the round-end capture and re-exported so this module's public API surface is
// byte-for-byte unchanged (gap-routine-semantic-dedup-scan-preverified-effective-parallelism).

// ── failure-location capture (gap-red-window-dispatch-stop-should-be-shared-gate-conditional) ──────
// The SUITE-RED event must carry WHERE the red landed (state.failures) so the inner dispatch rule can
// distinguish a SHARED-GATE failure (run_static_checks — every scoped run pays it ⇒ stop dispatch)
// from a SPECIFIC-TEST failure unrelated to a candidate's touch-set (⇒ dispatch continues). The
// failure LINE is what flipped red (AC2 already knew which test failed); the best-effort FILE context
// comes from the failure's detail block (node:test TAP `location:`/stack frames, vitest `❯ <file>`).

const FILE_PATH_TOKEN_RE = /[^\s'`",()]+\.(?:(?:test|spec)\.)?(?:mjs|ts|js|tsx|jsx|cjs|mts|sh)\b/g;

/** Normalize a path token from a failure line into a repo-relative file (best-effort). */
export function normalizeFailureFile(raw: string, root: string): string | undefined {
  let p = String(raw).trim().replace(/^file:\/\//, "");
  // strip a trailing `:line:col` suffix (TAP location / stack frames)
  p = p.replace(/:\d+(?::\d+)?$/, "");
  // strip surrounding punctuation the regex may have dragged in
  p = p.replace(/['"`,()\]]+$/, "");
  if (!p) return undefined;
  if (path.isAbsolute(p)) {
    const rel = path.relative(root, p);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) return rel;
    return undefined; // outside the repo — won't match repo-relative touches, treat as unknown
  }
  return p;
}

/** First file-path token in a stream line, normalized repo-relative (best-effort). */
export function extractFailureFile(line: string, root: string): string | undefined {
  for (const m of line.matchAll(FILE_PATH_TOKEN_RE)) {
    const f = normalizeFailureFile(m[0], root);
    if (f) return f;
  }
  return undefined;
}

/** Does a stream line match an AC5 reason-axis ABORT marker (no correctness conclusion)? */
export function isAbortLine(line: string): boolean {
  return ABORT_PATTERNS.some((re) => re.test(line));
}

// ── AC1/AC2: nproc-derived default laneCount + REPLACE splice ───────────────────────────────────────

/**
 * AC1 — the DEFAULT laneCount is nproc-derived, using the SAME formula as test.sh's AC5
 * derivation: max(1, floor((nproc − in_use) × oversub / S)). nproc = host parallelism
 * (os.availableParallelism() — read-host, never a literal, hard-rule-4 推论二 family); in_use =
 * testProcessesInUse() (the cross-layer throttle-able node --test process count — the
 * gap-process-budget-in-use-structurally-zero-never-throttles fix: the pre-fix in_use was
 * structurally 0 ⇒ the "subtract in-use" term never subtracted, so a busy host still derived the
 * idle-host lane count); S = the concurrent-suite slot count (旋钮② QUAY_MAX_CONCURRENT_SUITES,
 * default 1 — the SAME definition-point read as concurrentSuiteSlots()); oversub = 旋钮③
 * QUAY_MAX_OVERSUBSCRIPTION (default 1, current value not a recommendation).
 *
 * gap-suite-budget-oversubscribe (human 14:4xZ 修正方向 — (b) 认领制/(c) 锁发配额 均被否，纯计算零新增
 * 运行时状态): the previous AC74 formula (nproc ÷ AMPLIFICATION on the runner, nproc − in_use on the
 * direct path) had NO structural bound tying the sum of all running suites' lanes to the host: two
 * concurrent suites derived nproc each (16+8=24 > 16, load 29.23 on 2026-08-14 14:39Z). The S divisor
 * is the structural bound — S suites each derive ≤ nproc×oversub/S ⇒ Σ lane ≤ nproc×oversub, no
 * claim-ledger / no lock-carried quota. The in_use subtraction reintroduced here is a ONE-DIRECTIONAL
 * DOWNWARD adjustment WITHIN that bound: it only ever reduces the lane count (a busy host takes fewer
 * lanes), so it cannot reintroduce the cross-suite oversubscription — the worst case (in_use=0) is the
 * pure formula. A single suite on an idle host gets nproc/S; express "single suite uses the whole
 * host" via the oversub knob instead (⛔ never dynamic run-count amplification).
 * RESOURCE_GATE_NPROC / QUAY_MAX_CONCURRENT_SUITES / QUAY_MAX_OVERSUBSCRIPTION / RESOURCE_GATE_TEST_NODE_PROCS
 * are the deterministic test seams (RESOURCE_GATE_NPROC the same seam test.sh reads; the S/oversub
 * knobs are read via their production env so tests drive them directly; RESOURCE_GATE_TEST_NODE_PROCS
 * pins in_use for the budget-aware half).
 *
 * HOST-BUDGET CONSUMERS (gap-ci-self-hosted-runner-shares-fleet-host, 2026-11-06): this derivation
 * is the FLEET side of the host budget — the declaration of who else draws from the same box lives
 * in `docs/operations/host-budget.md`. The one consumer this function cannot bound is the GitHub
 * Actions self-hosted runner (`gh-runner-quay.service`): it runs from its own checkout inside a
 * container with its OWN PID namespace (the unit passes no `--pid=host`), so its `testProcessesInUse()`
 * reads ~0 and its lanes derive from raw `nproc`, while THIS side (host PID namespace) does see its
 * workers. The asymmetry is closed on the CI side, by literals, in `.github/workflows/ci.yml`
 * (`--test-concurrency=16` + `QUAY_SERIAL_CONCURRENCY`/`QUAY_LOWCONC_CONCURRENCY`) — not here.
 * ⛔ Do not "fix" that by subtracting container processes here: in_use is a one-directional downward
 * adjustment read AFTER a run has started, and a budget that only reacts to a neighbour's existing
 * load still lets both sides surge to the host's full width.
 */
export function defaultLaneCount(): number {
  // A DECLARED host ceiling binds every workspace (AC5) — see host-share.ts declaredMainCeiling().
  const ceiling = declaredMainCeiling();
  if (ceiling !== undefined) return ceiling;
  const ncpuRaw = process.env.RESOURCE_GATE_NPROC ?? String(
    typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length,
  );
  const ncpu = Number(ncpuRaw);
  const slots = concurrentSuiteSlots();
  // gap-suite-lane-budget-structural-guarantee-broken-buckets-no-lock (漏口②): the divisor is S + the
  // count of slots whose holder yielded the SLOT via the hold-cap watchdog but is STILL running — those
  // grandfathered lanes are budgeted, so a joining (S+1)-th suite takes fewer lanes instead of the
  // pre-fix「只让槽不让 lane」double oversubscription (each suite × nproc×oversub/S with no bound on the
  // slot-less one). A lone suite (no yielded slot) keeps the pure S formula unchanged (AC2 no-regression).
  const yielded = yieldedSuiteSlotCount();
  const inUse = testProcessesInUse();
  const oversubRaw = Number(process.env.QUAY_MAX_OVERSUBSCRIPTION ?? "1");
  const oversub = Number.isFinite(oversubRaw) && oversubRaw > 0 ? oversubRaw : 1;
  const share = hostShareForDefault();
  return applyHostShare(((Number.isFinite(ncpu) && ncpu >= 1 ? ncpu : 1) - inUse) * oversub, slots + yielded, share);
}

/**
 * gap-suite-lane-budget-structural-guarantee-broken-buckets-no-lock (漏口②) — the number of full-suite
 * lock slots whose HOLDER released the slot via the hold-cap watchdog (`FULL_SUITE_LOCK_HOLD_MAX_S`,
 * scripts/test.sh → suite-slot-lib.sh `spawn_suite_lock_hold_watchdog`) but is STILL running. The
 * watchdog writes `<slot>.yielded` (content = the holder pid) on fire; defaultLaneCount() adds this
 * count to the divisor so a joining suite takes fewer lanes. Pid-liveness self-cleanup: a dead-pid
 * marker (the holder crashed or finished without a normal release) is NOT counted — a stale marker can
 * never permanently shrink the budget. Resolves the SAME lock base as concurrentSuiteSlots() (env
 * override → git-common-dir → .git), so the slot paths and the S they derive from cannot drift.
 * Best-effort — any read failure degrades to 0 (fail-open; lane accounting never blocks or fails a run).
 */
export function yieldedSuiteSlotCount(): number {
  try {
    const base = suiteLockBase(process.cwd());
    let yielded = 0;
    for (const slot of suiteLockSlotPaths(base)) {
      const marker = `${slot}.yielded`;
      if (!fs.existsSync(marker)) continue;
      const pid = Number(fs.readFileSync(marker, "utf8").trim());
      if (!Number.isFinite(pid) || pid < 1) continue;
      try {
        process.kill(pid, 0); // liveness probe: a live holder's pid does not throw (ESRCH = dead)
        yielded += 1;
      } catch {
        // dead pid → stale marker, ignore (self-cleanup, no leak)
      }
    }
    return yielded;
  } catch {
    return 0;
  }
}

// ── gap-lanes-nproc-concurrent-suites-accounting: nproc + concurrent-suite accounting ────────────────

/**
 * gap-lanes-nproc-concurrent-suites-accounting AC1 — the number of single-flight lock slots CURRENTLY
 * held by OTHER suites at probe time (0..S, S = concurrentSuiteSlots()). Best-effort: any resolution /
 * probe error degrades to 0 (fail-open — accounting never blocks or fails a run; a lone round records
 * concurrentSuitesRunning=1 regardless). The probe is a READ (see suite-lock-slots.probeLockHeld) — it
 * never contends with the suite's own lock acquisition, which happens AFTER this probe in the spawned
 * test.sh. Re-exported (not re-declared) so its importers keep one binding — the implementation lives
 * in the canonical slot module alongside suiteLockSlotPaths/suiteLockBase.
 */
export { countHeldSuiteLocks };

/**
 * gap-verification-round-observability-holes AC3 — the ACTUAL number of full-suite runner processes
 * ALIVE right now (an INDEPENDENT read — counting running processes by cmdline, NOT the lock-slot
 * probe that `concurrentSuitesRunning` used to be derived from). The lock-slot probe WAS the broken
 * mechanism: one pid holding two slots (pid 606544 double-held full-suite.lock.0+.1) made the slot
 * count read ≤S forever, so the field was `{None:140, 1:34, 2:18}` and NEVER >2 even when 4 suites
 * genuinely overlapped — the proxy recorded the broken mechanism instead of the observed quantity
 * (CLAUDE.md 硬规则 4b: 代理量偏离实际). Counting the runner processes themselves is the DIRECT
 * quantity. Includes THIS runner (its own cmdline matches), so a lone round reads 1; NOT capped at
 * the slot count (可记录 >2). Best-effort: any read failure fails open to 1 (this runner) —
 * accounting never blocks or fails a run.
 */
export function countRunnerProcesses(): number {
  const seam = process.env.QUAY_TEST_RUNNER_PROCS;
  if (seam !== undefined) {
    const n = Number(seam);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
  }
  try {
    // `pgrep -f` matches the FULL cmdline. The escaped-dot pattern `full-suite-runner\.ts` matches the
    // runner's own argv (node … plugin/scripts/full-suite-runner.ts) but NOT its test file
    // (full-suite-runner.test.mjs — `.ts` vs `.test.mjs`), so a hermetic test process is never
    // self-counted. `-c` prints the count and exits 0 (≥1 match) — this runner is ALWAYS a match.
    const out = execFileSync("pgrep", ["-c", "-f", "full-suite-runner\\.ts"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const n = Number(String(out).trim());
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
  } catch {
    // pgrep exits non-zero only on ZERO matches — impossible here (this runner matches), so a
    // non-zero exit is a real read failure (pgrep missing / unreadable /proc). Fail open to 1.
    return 1;
  }
}

/**
 * gap-load-sensitive-serial-phase-unbounded-growth-measure-first AC2/AC3 (measure-first) —
 * the load-sensitive phase concurrency defaults. The serial phase (KNOWN-LOAD-SENSITIVE A/B-class +
 * real-install family) and the lowconc phase (hermetic-but-load-sensitive
 * family) default to the HOST parallelism (os.availableParallelism()), not a machine-spec-dependent
 * literal 6 — on nproc=16 the old 6/6 left 10 cores idle across 59.5% of wall-clock
 * (gap-ac44-concurrent-phases-read-host-parallelism). The measured experiment evidence for WHY these
 * phases benefit from concurrency > 1 still stands: serial cc=1 WALL_MS=455613 vs cc=2 WALL_MS=289579,
 * both 0-cancelled (2026-08-10, c2 快 36%; real-install e2e 双文件 c2 实测 0-cancelled). Both remain
 * overridable via --serial-concurrency / --lowconc-concurrency, which the runner passes to test.sh as
 * QUAY_SERIAL_CONCURRENCY / QUAY_LOWCONC_CONCURRENCY so a FUTURE controlled experiment can re-measure
 * before any further bump.
 * gap-ac74-serial-lowconc-literal-direct-path (human 06:4xZ AC68 /slots 回退) — the serial/lowconc
 * PHASE budgets divide by the concurrent-suite slot count (hostParallelism ÷ QUAY_MAX_CONCURRENT_SUITES;
 * 1 suite ⇒ 16, 2 suites ⇒ each 8 on a 16-core host) — the SAME expression test.sh's
 * serial_lowconc_host_default reads so the direct path matches (判据4). This is the AC44 rule; the
 * MAIN lane budget (defaultLaneCount) ALSO divides by S (max(1, floor(nproc × oversub / S)) —
 * gap-suite-budget-oversubscribe, human 14:4xZ 修正方向), so the sum over S suites cannot exceed
 * nproc × oversub.
 */
/**
 * gap-lane-formula-ignores-phase-overlap-concurrency — the number of load-sensitive phases that run
 * CONCURRENTLY in the overlap window. LEGACY (gap-suite-scheduler-legacy-phase-splitting-cleanup):
 * QUAY_PHASE_OVERLAP's overlap-vs-sequential scheduling role is RETIRED — the unified scheduler always
 * runs serial∥lowconc∥main CONCURRENTLY and never reads it for scheduling; only the P=2/1 DIVISOR
 * survives (it feeds the phase budgets on BOTH paths). Under the unified scheduler serial+lowconc always
 * run in parallel ⇒ P=2 is the effective value; QUAY_PHASE_OVERLAP=0 (P=1) corresponds to the
 * QUAY_SUITE_SCHEDULER=0 legacy sequential fallback.
 * QUAY_PHASE_OVERLAP=1 (the default, matching test.sh's
 * `PHASE_OVERLAP="${QUAY_PHASE_OVERLAP:-1}"`) runs serial + lowconc in PARALLEL ⇒ 2 concurrent
 * phases, each at its own concurrency — the overlap window's Σ lane = SERIAL + LOWCONC, so the
 * per-phase budget must divide the host by S × P (P = the concurrent-phase count) to keep
 * Σ lane ≤ nproc × oversub structurally. QUAY_PHASE_OVERLAP=0 runs them sequentially ⇒ P = 1 (the
 * pre-overlap budget, unchanged — AC3 negative control). Reads the SAME knob default as test.sh so
 * the direct path and runner path cannot drift (判据4).
 */
export function concurrentPhaseCount(): number {
  return process.env.QUAY_PHASE_OVERLAP === "0" ? 1 : 2;
}

/**
 * gap-load-sensitive-serial-phase-unbounded-growth-measure-first AC2/AC3 (measure-first) —
 * the load-sensitive phase concurrency defaults. The serial phase (KNOWN-LOAD-SENSITIVE A/B-class +
 * real-install family) and the lowconc phase (hermetic-but-load-sensitive
 * family) default to the HOST parallelism (os.availableParallelism()), not a machine-spec-dependent
 * literal 6 — on nproc=16 the old 6/6 left 10 cores idle across 59.5% of wall-clock
 * (gap-ac44-concurrent-phases-read-host-parallelism). The measured experiment evidence for WHY these
 * phases benefit from concurrency > 1 still stands: serial cc=1 WALL_MS=455613 vs cc=2 WALL_MS=289579,
 * both 0-cancelled (2026-08-10, c2 快 36%; real-install e2e 双文件 c2 实测 0-cancelled). Both remain
 * overridable via --serial-concurrency / --lowconc-concurrency, which the runner passes to test.sh as
 * QUAY_SERIAL_CONCURRENCY / QUAY_LOWCONC_CONCURRENCY so a FUTURE controlled experiment can re-measure
 * before any further bump.
 * gap-ac74-serial-lowconc-literal-direct-path (human 06:4xZ AC68 /slots 回退) — the serial/lowconc
 * PHASE budgets divide by the concurrent-suite slot count (hostParallelism ÷ QUAY_MAX_CONCURRENT_SUITES;
 * 1 suite ⇒ 16, 2 suites ⇒ each 8 on a 16-core host) — the SAME expression test.sh's
 * serial_lowconc_host_default reads so the direct path matches (判据4). This is the AC44 rule; the
 * MAIN lane budget (defaultLaneCount) ALSO divides by S (max(1, floor(nproc × oversub / S)) —
 * gap-suite-budget-oversubscribe, human 14:4xZ 修正方向), so the sum over S suites cannot exceed
 * nproc × oversub.
 * gap-lane-formula-ignores-phase-overlap-concurrency — the phase budgets now ALSO divide by the
 * concurrent-phase count P (S × P = slots × concurrentPhaseCount()): with overlap ON the overlap
 * window runs serial+lowconc in parallel (Σ lane = SERIAL + LOWCONC), so each phase gets
 * hostParallelism ÷ (S × 2) — the same S×P denominator test.sh's serial_lowconc_host_default reads.
 */
// gap-suite-knobs-config-file-priority: this is now a RUNTIME function (was two import-time `export
// const DEFAULT_SERIAL_CONCURRENCY / DEFAULT_LOWCONC_CONCURRENCY`). The config-file default is promoted
// into process.env at the top of run() — AFTER this module's import-time — so an import-time const would
// bake in the pre-config S / P and ignore suite.max_concurrent_suites / suite.phase_overlap. Reading S
// (concurrentSuiteSlots) and P (concurrentPhaseCount) at call time makes the host-derived fallback
// honor the config-promoted env (config < env < CLI, hard rule 4 推论二: read-host, never a literal).
// gap-lowconc-concurrency-restore-host-derived: SERIAL and LOWCONC now share this host-derived default —
// defaultLowconcConcurrency() (imported from runner-concurrency.ts) returns the SAME max(1, floor(nproc/(S×P))).
export function defaultPhaseConcurrency(): number {
  const share = hostShareForDefault();
  return divideByHostShare(hostParallelism(), concurrentSuiteSlots() * concurrentPhaseCount(), share);
}

/** Read a positive-integer env var the way the runner's own knob reads do: an EMPTY string counts as
 *  unset (the bash :- convention suite-lock-slots.ts's envValOrUndefined mirrors). Returns undefined
 *  when unset/empty/invalid — the caller falls through to the host-derived default. */
function positiveIntFromEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}

/** The positive-number twin of `positiveIntFromEnv` — for a knob whose unit is not a count (the
 *  heavy threshold is MiB and a fractional value is meaningful). Same empty-string-is-unset rule. */
function positiveNumberFromEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Parse a positive-integer arg (e.g. --serial-concurrency 2); NaN/<1 → null (caller errors). */
function parsePositiveIntArg(argv: string[], name: string): number | null {
  const raw = flagValue(argv, name);
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return null;
  return n;
}

/**
 * Whether a command is concurrency-relevant — the default full suite (`bash scripts/test.sh`),
 * or any command that references a test.sh / already carries a --test-concurrency flag. Arbitrary
 * commands (a fake suite in tests, the --fail-fast-check control) are NOT spliced — the runner
 * cannot control their concurrency, and appending a node flag would corrupt them.
 */
export function isConcurrencyRelevantCommand(cmd: string): boolean {
  return /\btest\.sh\b/.test(cmd) || cmd.includes("--test-concurrency");
}

// ── AC3: resource-gate consultation before starting ──────────────────────────────────────────────────

/**
 * gap-concurrent-write-mutable-tree-false-positive-red — read the tested checkout's CURRENT HEAD and
 * compare with the round's START head (verifiedCommit): whether the tree has been MUTATED since the
 * round started (concurrent writers committed to the shared tree while the suite ran on it). Used BOTH
 * at EARLY-red time (provisional — the tree may keep moving; memoized per run) and at the TERMINAL
 * verdict (definitive — the full-window comparison, start HEAD vs terminal HEAD, AC1). Git roots only;
 * a non-git hermetic root yields `treeMutatedMidRound: false` (never fabricates a commit).
 */
export function readTreeMutation(
  root: string,
  startHead: string | undefined,
): { terminalCommit: string | undefined; treeMutatedMidRound: boolean } {
  const terminalCommit = readVerifiedCommit(root);
  const treeMutatedMidRound =
    startHead !== undefined && terminalCommit !== undefined && startHead !== terminalCommit;
  return { terminalCommit, treeMutatedMidRound };
}

// ── assertion-surface mid-round EDIT detection (gap-precommit-guard-blocks-commits-not-working-tree-edits) ──
// Round-84 shape (manager 2026-08-12): an UNCOMMITTED working-tree EDIT to an assertion-surface file
// enters the running round's view at SAVE time (the suite reads the tested checkout's working tree),
// NOT commit time — the pre-commit guard fires at the commit and cannot stop it. The one-shot worktree
// (5652604f) ISOLATES the main checkout: the main full-suite round runs in a FROZEN detached worktree
// at the start HEAD, so a main-checkout edit PHYSICALLY cannot reach the tested tree (the round-84
// pollution is prevented by construction — the negative control proves it). This block supplies the
// DETECTION half (AC1): snapshot the TESTED tree's assertion-surface files (the ones the round actually
// reads) at round start, compare at round end — a file changed mid-round is flagged. Semantics mirror
// `treeMutatedMidRound` (gap-concurrent-write-mutable-tree-false-positive-red AC1/AC2): an ANNOTATION,
// never a green/red criterion — a red in such a round is a false-positive candidate, a green is a
// weaker green. The assertion-surface RESOLUTION is reused from precommit-guard.ts (the SAME
// judged-object registry the guard reads; AC51 doc-class files already excluded).

/**
 * Compare the CURRENT content of the snapshot's assertion-surface files against the round-start
 * snapshot. Returns the repo-relative files whose content changed MID-ROUND (the running round read
 * them at two different states — a mixed-state verdict candidate). A file deleted mid-round (readable
 * at start, unreadable at end) IS a change; a file unreadable at BOTH times is NOT a change.
 */
export function detectAssertionSurfaceEdits(root: string, snapshot: AssertionSurfaceSnapshot): string[] {
  const changed: string[] = [];
  for (const f of snapshot.files) {
    let cur: string;
    try {
      cur = contentHash(fs.readFileSync(path.join(root, f), "utf8"));
    } catch {
      cur = "<unreadable>";
    }
    if (cur !== snapshot.hashes[f]) changed.push(f);
  }
  return changed;
}

/**
 * gap-worktree-scoped-runs-consume-resources-but-produce-no-signal AC1/AC2 — whether a checkout is a
 * LINKED git worktree (git-dir != git-common-dir). The main repo is NOT a worktree; a temp non-git
 * dir (a hermetic test root) is NOT a worktree. Used to (a) tag the suite state with `scope` so
 * waiters can tell a worktree-origin suite from the main-repo suite (AC1), and (b) pass
 * --main-repo-priority to the resource gate only when the tested checkout is the main repo (AC2).
 */
export function isGitWorktree(root: string): boolean {
  try {
    const gitDir = execFileSync("git", ["rev-parse", "--git-dir"], { cwd: root, encoding: "utf8" }).trim();
    const commonDir = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
    const abs = (p: string): string => (path.isAbsolute(p) ? p : path.resolve(root, p));
    return abs(gitDir) !== abs(commonDir);
  } catch {
    return false;
  }
}

// ── gap-verification-round-in-one-shot-worktree — one-shot verify worktree provisioning ─────────────
// The full suite on the MAIN checkout runs in a freshly-provisioned worktree (the tested tree is
// PHYSICALLY a different checkout than the mutable main repo), then tears it down. This makes the
// three structural defects IMPOSSIBLE (the task Proposal): 守卫覆盖缺口 / verifiedCommit 假证书 /
// 自造脏 — the main checkout is never the tested tree. The provisioning reuses the EXISTING
// provision-verify-worktree.sh — its FIRST production caller (built + tested, 0 non-test callers).

/** Default parent dir for one-shot verify worktrees (config convention: <main>/../<project>-worktrees).
 *  Redirect via QUAY_VERIFY_WORKTREES_ROOT for hermetic tests. */
export function verifyWorktreesRoot(mainRoot: string): string {
  return process.env.QUAY_VERIFY_WORKTREES_ROOT ?? path.resolve(mainRoot, "..", `${path.basename(mainRoot)}-worktrees`);
}

/**
 * Fork + provision a one-shot verify worktree off `mainRoot`'s current HEAD. Returns the worktree
 * path — a DETACHED checkout (no branch ref is created, so `git worktree remove` leaves no dangling
 * branch; the tested tree IS `mainRoot`'s HEAD, frozen). The suite runs inside it;
 * teardownOneShotWorktree() removes it after the round (normal + crash + signal paths).
 */
export function provisionOneShotWorktree(mainRoot: string): string {
  const wtRoot = verifyWorktreesRoot(mainRoot);
  fs.mkdirSync(wtRoot, { recursive: true });
  const slug = `verify-round-${Date.now()}-${randomUUID().slice(0, 6)}`;
  const wtPath = path.join(wtRoot, slug);
  execFileSync("git", ["worktree", "add", "--detach", wtPath, "HEAD"], {
    cwd: mainRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  // Provision the gitignored runtime files the fresh worktree lacks: config.yml + vendor dist
  // (worktree-include.sh) + node_modules symlink + Core CLI dist build (provision-verify-worktree.sh).
  const provisionScript = path.join(resolveKernelPluginRoot(), "scripts", "provision-verify-worktree.sh");
  execFileSync("bash", [provisionScript, "--worktree", wtPath, "--root", mainRoot], {
    cwd: mainRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return wtPath;
}

/** Tear down a one-shot verify worktree COMPLETELY (stop sessions + git worktree remove + rm -rf,
 *  via provision-verify-worktree.sh --teardown). Best-effort — a teardown failure must never fail
 *  the suite verdict (the leak is reclaimable by worktree-branch-hygiene-check.sh). */
export function teardownOneShotWorktree(mainRoot: string, wtPath: string): void {
  try {
    const provisionScript = path.join(resolveKernelPluginRoot(), "scripts", "provision-verify-worktree.sh");
    execFileSync("bash", [provisionScript, "--worktree", wtPath, "--root", mainRoot, "--teardown"], {
      cwd: mainRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    process.stderr.write(`full-suite-runner: one-shot worktree torn down: ${wtPath}\n`);
  } catch (e) {
    process.stderr.write(`full-suite-runner: one-shot worktree teardown failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`);
  }
}

/**
 * AC3 — consult the shared resource gate BEFORE starting the full suite. WAIT (non-zero exit) ⇒
 * the runner must NOT start; the state file is left untouched (still running/green), and the runner
 * exits non-zero so the caller re-ticks. The gate is the REAL plugin/scripts/resource-gate.sh (its
 * RESOURCE_GATE_TEST_* env seams flow through for deterministic tests). QUAY_TEST_SKIP_RESOURCE_GATE=1
 * is the test escape hatch (same env test.sh honors).
 *
 * AC2 (gap-worktree-scoped-runs-consume-resources-but-produce-no-signal): when the TESTED CHECKOUT is
 * the MAIN repo, pass --main-repo-priority so the gate lets the main-repo full suite proceed even over
 * worktree scoped load (deferrable — its completion updates nothing anyone waits on). When --root is a
 * linked worktree, NO priority flag: a worktree full-suite caller is itself deferrable and must yield
 * to the machine.
 */
export function checkResourceGate(root: string): { ok: boolean; output: string; report: Record<string, unknown> | null } {
  const gate = path.join(resolveKernelPluginRoot(), "scripts", "resource-gate.sh");
  const gateArgs = ["--for", "full-suite", "--json"];
  if (!isGitWorktree(root)) gateArgs.push("--main-repo-priority");
  const readReport = (output: string): Record<string, unknown> | null => {
    try {
      const parsed: unknown = JSON.parse(output);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };
  try {
    const output = execFileSync("bash", [gate, ...gateArgs], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const report = readReport(output);
    return { ok: report?.verdict === "GO", output, report };
  } catch (e) {
    const err = e as { stdout?: string | Buffer; stderr?: string | Buffer; status?: number };
    const output = `${String(err.stdout ?? "")}${String(err.stderr ?? "")}`;
    const report = readReport(output);
    return { ok: false, output, report };
  }
}

// ── gap-systemd-run-limits-for-suite-and-heavy-ops ──────────────────────────────────────────────────
// The suite + heavy ops run WITHOUT cgroup limits today: a PID explosion (tmux leak, 217 procs) or a
// memory blowout (ugrep 8.8GB regex catastrophe) can take down the WHOLE MACHINE, not just the suite.
// The resource gate (plugin/scripts/resource-gate.sh) is the design-correct, behavior-correct guard —
// and it was bypassed (ABORT #5: 0 calls in this runner; 8-way concurrency in WAIT state, load 31.7).
// "A limit that only works when someone remembers to call it is no limit at all." cgroup limits
// (systemd-run --user --scope) CANNOT be forgotten to call: they are enforced by the kernel for the
// lifetime of the scope, and they bound ONE process group — other projects on the machine are
// untouched (SPEC-isolation-and-resource-governance-2026-08-05.md §2/§4). The runner wraps the
// spawned suite in such a scope (MemoryMax/CPUQuota/TasksMax) when systemd-run is available, and
// records the cgroup attributes as durable evidence (suite-cgroup-evidence.txt) — the AC1 observable.

export type SystemdRunLimits = ResourceLimits;
// ── gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls ─────────────────
// The limit TYPE, the argv construction and every cgroup read now live behind ONE host adapter
// (`plugin/scripts/host-resource-adapter.ts`). `SystemdRunLimits` stays as the name the runner and its
// tests have always used, bound to the adapter's host-neutral `ResourceLimits` (one declaration —
// 硬规则 5b). The human rulings that shape the DEFAULTS below are unchanged by that move:
//   · MemoryMax ""  = no memory limit  (declared per project, bounded by the host guardrail below)
//   · CPUQuota  ""  = NO CPU limit (人 2026-08-11 裁定「取消 CPU 配额」; 400% 只是当时 4 核机上等价无限制
//    的 measure-first 临时形态, 搬到多核机变成真限制 ⇒ 持久修法 = 不再传 -p CPUQuota=)
//   · TasksMax  ""  = NO task limit (人 2026-08-12 裁定③取消 TasksMax=200; 写死的 200 与 CPUQuota 同族)
//   · memorySwapMax ""/absent = NO swap ceiling (the pre-change default, byte-for-byte); `"0"` makes a
//     MemoryMax a REAL ceiling (with unlimited swap a cgroup can swap past its memory.max instead of
//     OOM-killing) — which is what the OOM negative-control test needs and production does NOT set
//     (gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable).

// ── gap-suite-memorymax-literal-16g-cap-pinned-every-round-while-lanes-scale-with-nproc ─────────
// THE DEFECT: the suite cgroup's ceiling was a WRITTEN-DOWN `"16G"` constant in THIS FILE. A memory
// ceiling is a host- AND project-shaped policy value; buried in kernel code it can only be changed by
// editing the runner, which is exactly backwards. 人 2026-09-24 ruled 16G for the then-128-core host
// (raised from the 6G of the old 4-core box), and that ruling was recorded in a constant.
//
// THE FIX: the ceiling is DECLARED — `.quay/config.yml` `suite: memory_max: <size>` (project-declared;
// see suite-params.ts) with `QUAY_SUITE_MEMORY_MAX` as the env override (config < env), and the value
// `"16G"` survives only as the declared DEFAULT (`SUITE_MEMORY_MAX_DEFAULT`), keeping the baseline the
// human ruled — ⛔ no production behaviour change. The host-relative fraction remains the UPPER bound
// (a declared value can never exceed the host's own capacity — 硬规则 4 推论二).
//
// ⚠️ WHAT THE OBVIOUS "just raise it to the host fraction" WOULD HAVE GOTTEN WRONG (measured 2026-10-14,
// and the reason this file records a MEASUREMENT instead of a bigger number):
//   ① `peak == memoryMax` does NOT mean "the cap is too small". Rounds 10-11 (14/42) and 10-12 (12/53)
//      reached their 16 GiB ceiling with `oom_kill = 0`: a cgroup's `memory.peak` includes reclaimable
//      page cache, so filling the cap is the NORMAL state.
//   ② The OOM kills are RECENT, not chronic: days 10-10 / 10-11 / 10-12 logged 0/8, 0/42, 0/53 rounds
//      with `oom_kill > 0`, then 10-13 3/25 and 10-14 5/8 — a regression (a heavy file), not a cap that
//      was always too small.
//   ③ The concurrency that actually holds is 64, NOT the requested lane count: `--test-concurrency=128`
//      is what the runner passes, but the unified scheduler's reliability cap keeps total concurrency
//      at the LOWEST active group budget, and serial/lowconc budget = floor(128/(S×P)) = 64. Max
//      per-file interval overlap measured on rounds 2650-2659 = 64 (every round). So the estimator's
//      input must be the MEASURED concurrency, not `laneCount` — with 64 the estimate is ~12.3 GiB,
//      i.e. BELOW the declared 16G, which is why the measurement is recorded as EVIDENCE and is not
//      used to move the ceiling (`suiteMemoryDiagnostics`).
// The estimators (`laneScaledScopeMemoryMax` in Core's systemd-scope.ts) stay the ONE pure
// implementation, tested across host shapes; they inform, they do not decide.

/** quay 自己的 cgroup 包络 scope 前缀与「祖先链最紧 memory.max」的遍历，**正本在
 *  `plugin/scripts/effective-capacity-probe.ts`**（`QUAY_OWN_SCOPE_PREFIXES` /
 *  `effectiveAncestorMemoryLimit`）—— 本文件⛔不再自带第二份实现（硬规则 5b）。 */

/** cgroup-aware「有效总内存」(bytes) — 通过共享探测模块 `effective-capacity-probe.ts` 的
 *  `computeEffectiveCapacity` 求得（probe 落地后本条已按承诺替换掉旧的**临时内联实现**）。
 *
 *  ⛔ 走 `memoryLayers:"ancestors"` 而不是 probe 默认的 "self"：外部容器/VM/slice 的上限设在
 *  **祖先层**上，只读本进程自己的 cgroup 目录会漏掉它；同时祖先遍历按 `QUAY_OWN_SCOPE_PREFIXES`
 *  跳过 quay 自己的 `quay-anchor-*`/`quay-serve-*`/`run-*` scope —— 那是我们自己设的护栏，
 *  喂进"推导新护栏"会形成反馈环（每嵌套一层就再乘一次宿主比例 `SCOPE_ENVELOPE_HOST_FRACTION`）。
 *  **这条排除语义必须保留**：
 *  本机（128核）进程实际就跑在 `quay-anchor-*.scope`（实测 memory.max=66295676928B）里，
 *  吞掉它会让派生值掉到 16G 上限以下、argv 不再逐字节不变。
 *
 *  ⛔ `ignoreEnvSeams:true`：生产宿主容量读数**不得**被 `EFFECTIVE_CAPACITY_TEST_*` 测试缝
 *  重定向（与原来 `selfCgroupV2Path` 对 `QUAY_TEST_CGROUP_DIR` 的同一条纪律）。
 *
 *  Fail-open: no cgroup v2 / no external limit readable ⇒ `os.totalmem()`（probe 的
 *  `free-fallback`），⛔ never refuse to run. `effective_mem_mb` 是 MB 精度（probe 的输出契约），
 *  换回 bytes 后与旧实现的差 < 1MB —— 大宿主上两者都越过 16G 上限 ⇒ argv 逐字节不变。 */
export function readEffectiveTotalMemBytes(): number {
  const readings = collectReadings(process.env, { memoryLayers: "ancestors", ignoreEnvSeams: true });
  return computeEffectiveCapacity(readings).effective_mem_mb * 1024 * 1024;
}

/** How many recent round records the per-file memory percentile is pooled from. */
export const SUITE_PERFILE_MEMORY_ROUNDS = 5;
/** The percentile of the pooled per-file peaks that stands in for "what ONE lane needs". A high
 *  percentile of a heavy-tailed distribution (p50 ≈ 70 MB, p99 ≈ 700 MB, max ≈ 1.8 GB measured
 *  2026-10-14) — the SUM over lanes is dominated by the body of the distribution, so p95 × lanes is
 *  already conservative for the sum, and `SCOPE_ENVELOPE_LANE_HEADROOM` covers the residual. */
export const SUITE_PERFILE_MEMORY_PERCENTILE = 0.95;
/** Bound on the tail read of the round record: the file is ~185 MB / 2660 rounds, so a whole-file
 *  parse on every round start is not affordable. 5 rounds ≈ 350 KB; 4 MiB is a ≥10× margin and the
 *  read stays O(1) in the history size. */
export const SUITE_PERFILE_MEMORY_TAIL_BYTES = 4 * 1024 * 1024;

/** The last `rounds` state-of-the-art rows of a JSONL carrier, newest first — read from the TAIL only
 *  (bounded), so a 185 MB history costs the same as a 1 KB one. A malformed trailing line is skipped
 *  (the runner's own append can be observed mid-write); a partial FIRST line of the tail window is
 *  dropped because it is byte-truncated, not a malformed record (缺值 ≠ 坏值). */
function readRoundRowsFromTail(file: string, rounds: number, maxTailBytes: number): unknown[] {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return [];
  }
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - maxTailBytes);
    const len = size - start;
    if (len <= 0) return [];
    const buf = Buffer.allocUnsafe(len);
    let got = 0;
    while (got < len) {
      const n = fs.readSync(fd, buf, got, len - got, start + got);
      if (n <= 0) break;
      got += n;
    }
    let text = buf.subarray(0, got).toString("utf8");
    if (start > 0) {
      const nl = text.indexOf("\n");
      text = nl === -1 ? "" : text.slice(nl + 1);
    }
    const rows: unknown[] = [];
    const lines = text.split("\n");
    for (let i = lines.length - 1; i >= 0 && rows.length < rounds; i--) {
      const line = lines[i].trim();
      if (line === "") continue;
      try {
        rows.push(JSON.parse(line));
      } catch {
        /* a torn/partial line — skip it (never a fabricated row) */
      }
    }
    return rows;
  } catch {
    return [];
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      /* best-effort */
    }
  }
}

/** The high percentile of `perFile[].memPeakKb` pooled over `rows` (pure) — BYTES, or `null` when no
 *  row carries a per-file memory reading (缺值 ≠ 0 ⇒ never a fabricated 0-byte measurement). Rows
 *  whose `perFile` is absent/empty (a legacy round, a crash-trap row, an OOM-truncated round) simply
 *  contribute nothing; they do NOT reset the estimate to zero. */
export function perFileMemoryHighWaterBytes(rows: unknown[], percentile = SUITE_PERFILE_MEMORY_PERCENTILE): number | null {
  const samples: number[] = [];
  for (const row of rows) {
    const perFile = (row as { perFile?: unknown })?.perFile;
    if (!Array.isArray(perFile)) continue;
    for (const f of perFile) {
      const kb = (f as { memPeakKb?: unknown })?.memPeakKb;
      if (typeof kb === "number" && Number.isFinite(kb) && kb > 0) samples.push(kb);
    }
  }
  if (samples.length === 0) return null;
  samples.sort((a, b) => a - b);
  // The ONE nearest-rank index (plugin/scripts/dist-stats.ts, routine finding
  // `percentile-two-index-conventions`) — ⛔ not a local copy of the arithmetic.
  return samples[nearestRankIndex(samples.length, percentile)] * 1024;
}

/** The measured per-file memory high-water this host last recorded — read from the round record the
 *  runner itself writes (`<stateDir>/verification-round.jsonl`), i.e. the SAME `memPeakKb` the
 *  per-file cost collection already produces (⛔ no new instrument). `null` on a workspace with no
 *  history yet → the caller degrades to the host-relative guardrail and says so. */
export function readPerFileMemoryHighWaterBytes(
  stateDir: string,
  opts?: { rounds?: number; percentile?: number; maxTailBytes?: number },
): number | null {
  const rounds = opts?.rounds ?? SUITE_PERFILE_MEMORY_ROUNDS;
  const rows = readRoundRowsFromTail(
    path.join(stateDir, "verification-round.jsonl"),
    rounds,
    opts?.maxTailBytes ?? SUITE_PERFILE_MEMORY_TAIL_BYTES,
  );
  return perFileMemoryHighWaterBytes(rows, opts?.percentile ?? SUITE_PERFILE_MEMORY_PERCENTILE);
}

/**
 * PER-FILE measured high-water, keyed by the SAME repo-relative path the round record stores
 * (pure) — `max(memPeakKb)` over the pooled rows, in BYTES. This is the per-FILE reading the
 * memory-aware scheduler needs; `perFileMemoryHighWaterBytes` above answers the different question
 * "what does ONE LANE need on average" (a p95 over the whole population) and cannot say which file
 * is the heavy one.
 *
 * ⛔ The MAX, not a percentile: a bucket's bound must hold for the heaviest thing in it, and a file
 * with one heavy round and four light ones IS heavy (the bound is about the peak, hard rule 4b — a
 * percentile here would be a proxy that silently drops exactly the file the bucket exists for).
 * A file with no `memPeakKb` in any row of the window contributes nothing (缺值 ≠ 0); callers see it
 * as "not measured" and MUST NOT schedule it as light on that basis alone.
 */
export function perFileHighWaterByName(rows: unknown[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) {
    const perFile = (row as { perFile?: unknown })?.perFile;
    if (!Array.isArray(perFile)) continue;
    for (const f of perFile) {
      const file = (f as { file?: unknown })?.file;
      const kb = (f as { memPeakKb?: unknown })?.memPeakKb;
      if (typeof file !== "string" || file === "") continue;
      if (typeof kb !== "number" || !Number.isFinite(kb) || kb <= 0) continue;
      const bytes = kb * 1024;
      const prev = out.get(file);
      if (prev === undefined || bytes > prev) out.set(file, bytes);
    }
  }
  return out;
}

/** Read the per-file high-water window from the runner's own round record (the thinnest possible
 *  wrapper over the pure function above + the bounded tail read). */
export function readPerFileHighWaterByName(
  stateDir: string,
  opts?: { rounds?: number; maxTailBytes?: number },
): Map<string, number> {
  const rows = readRoundRowsFromTail(
    path.join(stateDir, "verification-round.jsonl"),
    opts?.rounds ?? SUITE_PERFILE_MEMORY_ROUNDS,
    opts?.maxTailBytes ?? SUITE_PERFILE_MEMORY_TAIL_BYTES,
  );
  return perFileHighWaterByName(rows);
}

/**
 * The HEAVY bucket's membership, pure: the SELECTED files whose measured high-water is strictly
 * above `thresholdBytes`. Membership only — the scheduling that bounds them lives in test.sh.
 *
 * ⛔ A file with NO measured high-water is NOT heavy by default and is NOT dropped either: it stays
 * in the normal bucket, which is the status quo. "Never measured" cannot be read as "below
 * threshold" (hard rule 6) — but it also must not be promoted into a bucket whose bound was
 * justified by measurements it does not have, so the only honest reading of 未查 is "leave it where
 * it already is".
 *
 * Path keys are normalized by trimming a leading `./` on BOTH sides, so the round record's
 * repo-relative spelling and a `test.sh --list-files` entry cannot disagree on the same file.
 */
export function heavyFileSet(
  files: readonly string[],
  highWaterBytes: ReadonlyMap<string, number>,
  thresholdBytes: number,
): string[] {
  const norm = (p: string): string => (p.startsWith("./") ? p.slice(2) : p);
  const byNormalized = new Map<string, number>();
  for (const [file, bytes] of highWaterBytes) {
    const key = norm(file);
    const prev = byNormalized.get(key);
    if (prev === undefined || bytes > prev) byNormalized.set(key, bytes);
  }
  const heavy: string[] = [];
  for (const file of files) {
    const bytes = byNormalized.get(norm(file));
    if (bytes !== undefined && bytes > thresholdBytes) heavy.push(file);
  }
  return heavy;
}

/** The concurrency that ACTUALLY held, measured from the round record (pure): the maximum number of
 *  per-file intervals that overlap at one instant. This is the直接量 for "how many files ran at
 *  once" — ⛔ NOT `laneCount`, and ⛔ NOT `defaultLaneCount()`: the runner REQUESTS `--test-concurrency
 *  =<laneCount>` but the unified scheduler's reliability cap holds the total at the lowest ACTIVE
 *  group's budget (`suite-scheduler.ts`), and serial/lowconc budget = `floor(nproc/(S×P))` = 64 here,
 *  so a requested 128 has been measured at 64 in every round 2650-2659. Rows with fewer than two
 *  timestamped entries contribute nothing (缺值 ≠ 0); `null` when no row is measurable. */
export function actualConcurrencyFromRows(rows: unknown[]): number | null {
  const events: Array<[number, number]> = [];
  for (const row of rows) {
    const perFile = (row as { perFile?: unknown })?.perFile;
    if (!Array.isArray(perFile)) continue;
    for (const f of perFile) {
      const s = (f as { startedAtMs?: unknown })?.startedAtMs;
      const e = (f as { endedAtMs?: unknown })?.endedAtMs;
      if (typeof s === "number" && typeof e === "number" && Number.isFinite(s) && Number.isFinite(e) && e >= s) {
        events.push([s, 1], [e, -1]);
      }
    }
  }
  if (events.length < 2) return null;
  // End-events before start-events at the SAME timestamp (a file ending at t and another starting at t
  // are not concurrent); the tuple's second element sorts -1 first.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0;
  let max = 0;
  for (const [, d] of events) {
    cur += d;
    if (cur > max) max = cur;
  }
  return max > 0 ? max : null;
}

/** The measured concurrency and per-file memory high-water this workspace last recorded — read from
 *  the round record the runner itself writes (`<stateDir>/verification-round.jsonl`), i.e. the SAME
 *  `perFile[]` the per-file cost collection already produces (⛔ no new instrument). Both are `null`
 *  on a workspace with no usable history (a fresh state dir), which the evidence records verbatim. */
export function readSuiteMemoryMeasurements(
  stateDir: string,
  opts?: { rounds?: number; percentile?: number; maxTailBytes?: number },
): { actualConcurrency: number | null; perFileHighWaterBytes: number | null } {
  const rows = readRoundRowsFromTail(
    path.join(stateDir, "verification-round.jsonl"),
    opts?.rounds ?? SUITE_PERFILE_MEMORY_ROUNDS,
    opts?.maxTailBytes ?? SUITE_PERFILE_MEMORY_TAIL_BYTES,
  );
  return {
    actualConcurrency: actualConcurrencyFromRows(rows),
    perFileHighWaterBytes: perFileMemoryHighWaterBytes(rows, opts?.percentile ?? SUITE_PERFILE_MEMORY_PERCENTILE),
  };
}

/** The declared ceiling + where it came from (three-valued: `"env"` / `"default"`, ⛔ never a bare
 *  string a reader must guess the provenance of). */
export interface DeclaredSuiteMemoryMax {
  value: string;
  source: "env" | "default";
}

/** The DECLARED suite MemoryMax: `QUAY_SUITE_MEMORY_MAX` (populated from `.quay/config.yml`
 *  `suite: memory_max:` by the config-promotion step, so config < env holds) or the DEFAULT
 *  `SUITE_MEMORY_MAX_DEFAULT`. An unparseable env value is IGNORED (falls back to the default) rather
 *  than forwarded: systemd-run would refuse the whole scope on a malformed size, and a bad env var
 *  must never be able to take the suite down (`parseSystemdBytesToBytes` is the ONE size parser). */
export function declaredSuiteMemoryMax(env = process.env.QUAY_SUITE_MEMORY_MAX): DeclaredSuiteMemoryMax {
  const raw = typeof env === "string" ? env.trim() : "";
  if (raw !== "" && parseSystemdBytesToBytes(raw) !== null) return { value: raw, source: "env" };
  return { value: SUITE_MEMORY_MAX_DEFAULT, source: "default" };
}

/** The DECLARED ceiling in BYTES — the module-load template's MemoryMax.
 *
 *  ── 为什么它必须是一个纯函数（gap-suite-memorymax-default-nondeterministic-across-cgroup-scope）──
 *  `DEFAULT_SYSTEMD_RUN_LIMITS` 是**模块加载时**求值的模板。它原先取 `defaultSuiteMemoryMax()`，
 *  而后者会把 `listSharedHostScopes().count`（宿主上活着的同类 scope 数）喂进 shared-host 分摊 ⇒
 *  同一个宿主上的两个进程（测试进程 vs 跑在 `systemd-run --scope` 里的 probe 进程）看到不同的计数，
 *  于是同一个"常量"在两个进程里取到不同的值，`full-suite-runner-cgroup.test.mjs` 的
 *  `reading.memoryMax === defaultSuiteMemoryMax()` 断言跨进程确定性地失败。
 *  **一个随同宿主上别的进程有无而变的量不是常量。** 声明值（env / `SUITE_MEMORY_MAX_DEFAULT`）是
 *  唯一属于本进程输入面的量，模板只读它。
 *
 *  ⛔ host guard（含 shared-host 分摊）**不是被取消**，只是换了适用面：它属于**每一轮**的真实解析
 *  ——`resolveSuiteMemoryMax(stateDir)`（runner 的生产路径，把结果经 `ctx.memoryMaxDefault`
 *  交给 `parseSystemdRunLimits`）。模板只是 fallback，⛔ 不承担"本轮上限"的职责。 */
export function declaredSuiteMemoryMaxBytes(env = process.env.QUAY_SUITE_MEMORY_MAX): string {
  const bytes = parseSystemdBytesToBytes(declaredSuiteMemoryMax(env).value);
  // `declaredSuiteMemoryMax` only returns a value it could parse (or the parseable default), so this
  // branch is unreachable; it exists so an edited default can never yield `"null"` to systemd-run.
  return bytes === null ? SUITE_MEMORY_MAX_DEFAULT : String(bytes);
}

/** The Applied ceiling for one run: the DECLARED value, bounded above by the host-relative fraction
 *  (硬规则 4 推论二 — a declared ceiling may never exceed the host's own capacity). Distinct from the
 *  lane-scaled ESTIMATE, which is recorded as evidence and does not move the ceiling (see the block
 *  comment at the top of this section). */
export interface SuiteMemoryMaxDecision {
  memoryMax: string;
  /** `"declared"` = the declared value applied; `"host-guard"` = the host-relative guard lowered it. */
  bound: "declared" | "host-guard";
  /** Non-null iff `bound === "host-guard"`: a NAMED reason (硬规则 3b). */
  reason: string | null;
  declared: DeclaredSuiteMemoryMax;
  hostGuardBytes: number;
  hostFraction: number;
}

/** The rule a suite host guardrail came from — an INDEPENDENT value (硬规则 3b): 「运维显式声明的上界」与
 *  「缺省值被共享宿主多 scope 分摊收紧」是两件不同的事，⛔ 不得共用一个取值（否则「声明被尊重」与
 *  「声明被静默吞掉」在证据里同形）。 */
export type SuiteHostGuardRule = "project-blind" | "shared-host-split";

/** The suite's host-relative guardrail + WHICH rule produced it + a NAMED rationale. */
export interface SuiteHostGuard {
  /** The guardrail in bytes (page-aligned by the producing helper). */
  hostGuardBytes: number;
  rule: SuiteHostGuardRule;
  /** A named rationale for the choice (硬规则 3b: ⛔ a bare byte count a reader must reverse-engineer
   *  the provenance of is not evidence). */
  reason: string;
  /** The live same-kind scope count the split used; `null` = **not evaluated** (缺值 ≠ 0). */
  siblingScopeCount: number | null;
  /** The ADDENDS behind `hostGuardBytes` (gap-suite-memory-policy-provenance-0-5-comment-drift):
   *  effective total / project-blind value / split / floor / candidate / chosen / **which term bound
   *  it**. On an 8 GiB effective host with 25 siblings the split-bounded and project-blind ceilings are
   *  byte-identical (4 GiB), so `hostGuardBytes` ALONE cannot say which bound produced it — this can.
   *  ⛔ `chosenBytes: null` = the formula was not evaluated; it is never a fabricated 0/one-page. */
  provenance: SharedHostCeilingProvenance;
}

/** Pick the suite's host-relative guardrail BY THE PROVENANCE OF THE DECLARED CEILING (人 2026-10-15 裁定).
 *
 *  ── 被修的缺陷 ─────────────────────────────────────────────────────────────────────────────────
 *  `sharedHostCeilingBytes` 的**共享宿主公平分摊**（`min(F × host, max(host/(N+1), 26.0 GiB))`，
 *  F = `SCOPE_ENVELOPE_HOST_FRACTION`）与
 *  声明值是**两条独立的规则**，而原代码把分摊值无条件当作声明的上界。本机（247.0 GiB 有效总量、17 个
 *  同类 scope）分摊值恰是 **26.00 GiB**，于是运维在 `.quay/config.yml` `suite: memory_max:` 或
 *  `QUAY_SUITE_MEMORY_MAX` 里写下的任何大于 26 GiB 的值都被**静默压回 26 GiB**（`bound: host-guard`）
 *  ——人写下的一行声明，被一条防「每个 scope 各自按 F 叠加」的规则吞掉了。
 *
 *  ── 分摊规则本来要防什么（⛔ 它没有被取消，只是换了适用面）───────────────────────────────────────
 *  分摊要防的是「**项目盲的默认值**在每个项目上各自按 F 套用 ⇒ N 个 scope 之和 = N × F × host」。
 *  那个病只在**没人做过决定**时发作：`SUITE_MEMORY_MAX_DEFAULT` 是随仓库走的常量，每个 checkout 都一样。
 *  一旦有人显式声明，值就不再是「项目盲」的了 ⇒ 分摊规则的适用前提消失。
 *  ⇒ 显式声明（`declared.source === "env"`：config `suite: memory_max:` 或 `QUAY_SUITE_MEMORY_MAX`）时，
 *  上界退回**项目盲值** `defaultScopeMemoryMax(total, SCOPE_ENVELOPE_HOST_FRACTION)` = F × 有效总量
 *  （本机 132 591 357 952 B ≈ 123.5 GiB）；只有**缺省值**（`source === "default"`）才继续走多 scope 分摊。
 *
 *  ⛔ 三样东西一个字都不改（人 2026-10-15 裁定）：`sharedHostCeilingBytes` 本身、共享比例 F（值只在
 *  `SCOPE_ENVELOPE_HOST_FRACTION` 上，⛔ 本注释不复制它）、缺省
 *  `16G`。声明值超过 F × 有效总量的，**仍**被压住（`bound: "host-guard"`，带具名原因）——只是压它的
 *  上界从「分摊值」换成了「项目盲值」，而这条上界仍然是**宿主相对**的、仍随宿主大小缩放（硬规则 4 推论二：
 *  ⛔ 不是写死的字面值）。
 *
 *  ⛔ 为什么是一个函数而不是两个调用点各写一次三元表达式（硬规则 5b）：两处（module-load 模板 +
 *  per-run 解析）必须有同一条规则，复制一次就多一处可以单独漂移；且纯函数可注入 ⇒ 本机读数（247 GiB /
 *  N=17）能在测试里**确定性**驱动，不必依赖跑测试的宿主。 */
export function suiteHostGuard(opts: {
  effectiveTotalMemBytes: number;
  declared: DeclaredSuiteMemoryMax;
  siblingScopeCount: number | null;
  hostFraction?: number;
}): SuiteHostGuard {
  const hostFraction = opts.hostFraction ?? SCOPE_ENVELOPE_HOST_FRACTION;
  const projectBlindBytes = Number(defaultScopeMemoryMax(opts.effectiveTotalMemBytes, hostFraction));
  if (opts.declared.source !== "default") {
    return {
      hostGuardBytes: projectBlindBytes,
      rule: "project-blind",
      reason:
        `the ceiling was DECLARED (${JSON.stringify(opts.declared.value)} via ${opts.declared.source}) — the ` +
        `shared-host multi-scope split may not lower an operator's explicit declaration; the guardrail is the ` +
        `project-blind ${hostFraction} × the effective host total`,
      siblingScopeCount: opts.siblingScopeCount,
      // ⛔ `splitBytes: null` here means **not applied by rule**, ⛔ NOT "a reading failed": the
      // declared path never consults the split, so there is no split to report. `bindingTerm:
      // "project-blind"` + `rule: "project-blind"` together say exactly that; a reader must not read
      // the null as 0 siblings (硬规则 3b/6).
      provenance: {
        effectiveTotalMemBytes: opts.effectiveTotalMemBytes,
        projectBlindBytes,
        siblingScopeCount: opts.siblingScopeCount,
        splitBytes: null,
        floorBytes: SHARED_HOST_MIN_CEILING_BYTES,
        candidateBytes: null,
        chosenBytes: projectBlindBytes,
        bindingTerm: "project-blind",
        reason:
          "the guardrail is the project-blind value BY RULE (the ceiling was declared) — the shared-host " +
          "split was not applied, so splitBytes/candidateBytes are null by design (⛔ not a failed reading)",
      },
    };
  }
  const provenance = sharedHostCeilingProvenance(opts.effectiveTotalMemBytes, opts.siblingScopeCount, hostFraction);
  return {
    hostGuardBytes: sharedHostCeilingBytes(opts.effectiveTotalMemBytes, opts.siblingScopeCount, hostFraction),
    rule: "shared-host-split",
    reason:
      `the ceiling is the DEFAULT (${JSON.stringify(opts.declared.value)}) — a project-blind default would be ` +
      `applied by every same-kind scope at once, so the shared-host split bounds it ` +
      `(${opts.siblingScopeCount === null ? "sibling count NOT evaluated" : `${opts.siblingScopeCount} sibling scope(s)`})`,
    siblingScopeCount: opts.siblingScopeCount,
    provenance,
  };
}

export function suiteMemoryMax(opts: {
  effectiveTotalMemBytes: number;
  declared: DeclaredSuiteMemoryMax;
  /** The caller's own host-relative guard (already page-aligned), e.g. the shared-host tightening.
   *  ⛔ Absent ⇒ `floor(effective × SCOPE_ENVELOPE_HOST_FRACTION)` from the shared pure function. */
  hostGuardBytes?: number;
  /** The guardrail SELECTED by provenance (`suiteHostGuard`). ⛔ `hostGuardBytes` wins when both are
   *  supplied (an explicit byte count is the sharper statement); when only this is supplied its bytes
   *  are the guardrail AND its rule is named in the `host-guard` reason, so the evidence says WHICH
   *  rule bound the declared value instead of leaving it to be reverse-engineered from the number. */
  hostGuard?: SuiteHostGuard;
  hostFraction?: number;
}): SuiteMemoryMaxDecision {
  const hostFraction = opts.hostFraction ?? SCOPE_ENVELOPE_HOST_FRACTION;
  const hostGuardBytes =
    opts.hostGuardBytes ??
    opts.hostGuard?.hostGuardBytes ??
    pageAlignScopeBytes(Math.floor(Math.max(0, opts.effectiveTotalMemBytes) * hostFraction));
  // ⛔ Byte-identical for every caller that passes a bare `hostGuardBytes` (all pre-existing test/call
  // sites): the provenance clause appears ONLY when a caller selected the guardrail via `suiteHostGuard`.
  const guardNote = opts.hostGuard === undefined ? "" : ` — guard rule: ${opts.hostGuard.rule} (${opts.hostGuard.reason})`;
  const declaredBytes = parseSystemdBytesToBytes(opts.declared.value);
  const base = { declared: opts.declared, hostGuardBytes, hostFraction };
  if (declaredBytes === null || declaredBytes <= 0) {
    return {
      memoryMax: String(hostGuardBytes),
      bound: "host-guard",
      reason: `the declared ceiling ${JSON.stringify(opts.declared.value)} is not a parseable size — the host-relative guardrail alone applies${guardNote}`,
      ...base,
    };
  }
  if (declaredBytes > hostGuardBytes) {
    return {
      memoryMax: String(hostGuardBytes),
      bound: "host-guard",
      reason:
        `the declared ceiling (${opts.declared.value} = ${declaredBytes} B) exceeds the host-relative guardrail ` +
        `(${hostGuardBytes} B = ${hostFraction} × the effective host total) — the host guard is the binding runaway bound${guardNote}`,
      ...base,
    };
  }
  return { memoryMax: String(declaredBytes), bound: "declared", reason: null, ...base };
}

/** The DECLARED default ceiling (人 2026-09-24 裁定 16G; raised from the 6G of the old 4-core host).
 *  It is a DEFAULT, not a mechanism: a project declares its own in `.quay/config.yml` `suite:
 *  memory_max:` and an operator overrides it via `QUAY_SUITE_MEMORY_MAX` — the value stops being a
 *  constant only this file can change, which was the defect. */
export const SUITE_MEMORY_MAX_DEFAULT = "16G";

/** The suite's default MemoryMax with THIS host's readings (no state dir, so no measurement) — the
 *  state-dir-free variant of `resolveSuiteMemoryMax`. The guardrail is SELECTED by the declared
 *  ceiling's provenance (`suiteHostGuard`) — ⛔ not unconditionally the shared-host split, which used
 *  to swallow an operator's explicit declaration (see `suiteHostGuard`'s block comment).
 *
 *  ⚠️ `DEFAULT_SYSTEMD_RUN_LIMITS` does ⛔ NOT call this function any more: a module-load constant may
 *  only read the declaration (see `declaredSuiteMemoryMaxBytes`). This function is the "what would the
 *  per-run default resolution say, without a state dir" reading — used by tests/evidence.
 *
 *  ⛔ `siblingScopeCount: null` here is DELIBERATE, not "not evaluated by omission"
 *  (gap-suite-memorymax-default-nondeterministic-across-cgroup-scope): this function resolves the
 *  DEFAULT from the host's CAPACITY only (the project-blind `SCOPE_ENVELOPE_HOST_FRACTION × effective`
 *  bound), ⛔ not from the
 *  live same-kind scope count. The count is process-local host state — two processes on the same host
 *  (a test process and a `systemd-run --scope` probe) see different counts, so consuming it here makes
 *  the "default" differ between them. The shared-host split is applied per RUN by
 *  `resolveSuiteMemoryMax(stateDir)`, which is the path the runner actually uses. */
export function defaultSuiteMemoryMax(): string {
  const effectiveTotalMemBytes = readEffectiveTotalMemBytes();
  const declared = declaredSuiteMemoryMax();
  return suiteMemoryMax({
    effectiveTotalMemBytes,
    declared,
    hostGuard: suiteHostGuard({ effectiveTotalMemBytes, declared, siblingScopeCount: null }),
  }).memoryMax;
}

/** The suite's default cgroup scope limits — the PROJECT-BLIND template. cpuQuota/tasksMax 默认空 =
 *  不设 CPU/任务上限（人裁定）; MemoryMax 取**声明的默认值**（`declaredSuiteMemoryMaxBytes`）。
 *
 *  ⚠️ This constant is the module-load TEMPLATE. Its MemoryMax is a PURE function of the ambient
 *  declaration (`QUAY_SUITE_MEMORY_MAX` / the declared default) — ⛔ it reads NO cgroup state and NO
 *  live same-kind scope count (gap-suite-memorymax-default-nondeterministic-across-cgroup-scope:
 *  `listSharedHostScopes().count` made this "constant" differ between processes on the same host).
 *  The host guardrail — including the shared-host split — and the per-round measurements are applied
 *  by `resolveSuiteMemoryMax(stateDir)` and handed in via the `parseSystemdRunLimits` `ctx` parameter;
 *  that is the path every real round uses. Callers that construct a REAL scope must pass resolved
 *  limits (the runner does); the template alone is not a host bound.
 *
 *  人 2026-09-24 的裁定链（4G→6G→16G）现在是**声明的默认值**（`SUITE_MEMORY_MAX_DEFAULT`），不再藏在本文件
 *  的一个常量里：6G 是 4 核旧机上定的，迁到 128 核宿主后 main lane 并发 64/128，suite 无上限时实测峰值
 *  8–10.5G，6G 下每轮顶格数千次 memory.max 事件、回收抖动让时序断言轮换飘红。16G 把症状压了下去。 */
export const DEFAULT_SYSTEMD_RUN_LIMITS: SystemdRunLimits = {
  memoryMax: declaredSuiteMemoryMaxBytes(),
  cpuQuota: "",
  tasksMax: "",
  memorySwapMax: "",
};

/**
 * Parse a `MemoryMax=4G CPUQuota=400% TasksMax=200` override string (the QUAY_TEST_SYSTEMD_RUN_LIMITS
 * test seam) into a limits object. Unknown / malformed keys fall back to the defaults (fail-safe —
 * a bad seam value must never produce an unparseable scope property).
 *
 * `ctx` supplies the DEFAULT MemoryMax for THIS run — the DECLARED ceiling (config/env/default) bounded
 * by the host guard, resolved by `resolveSuiteMemoryMax`. ⛔ Absent ⇒ byte-for-byte the pre-existing
 * behaviour (the module-load `DEFAULT_SYSTEMD_RUN_LIMITS`), which is why every existing caller that
 * passes only the seam string is untouched. An explicit `MemoryMax=` in the seam still
 * wins over the derived default (that is the seam's whole purpose).
 */
export function parseSystemdRunLimits(raw?: string, ctx?: { memoryMaxDefault?: string }): SystemdRunLimits {
  const limits =
    ctx?.memoryMaxDefault === undefined
      ? { ...DEFAULT_SYSTEMD_RUN_LIMITS }
      : { ...DEFAULT_SYSTEMD_RUN_LIMITS, memoryMax: ctx.memoryMaxDefault };
  if (!raw) return limits;
  for (const part of raw.trim().split(/\s+/)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const [key, value] = [part.slice(0, eq), part.slice(eq + 1)];
    if (key === "MemoryMax") limits.memoryMax = value;
    else if (key === "CPUQuota") limits.cpuQuota = value;
    else if (key === "TasksMax") limits.tasksMax = value;
    else if (key === "MemorySwapMax") limits.memorySwapMax = value;
  }
  return limits;
}

/** The suite's memory POLICY for one round: the declared ceiling (bounded by the host guard) plus the
 *  measured concurrency / per-file high-water and the estimate they imply. Kept as its own function so
 *  the caller can (a) hand the ceiling to `parseSystemdRunLimits`, (b) carry the whole policy — and
 *  the MEASUREMENTS, not a bare number — into the round's evidence, and (c) see, per run, whether the
 *  declared ceiling covers the measured shape of the suite. */
export function resolveSuiteMemoryMax(stateDir: string): SuiteMemoryMaxPolicy {
  const effective = readEffectiveTotalMemBytes();
  const declared = declaredSuiteMemoryMax();
  // The guardrail is SELECTED by the declared ceiling's provenance (`suiteHostGuard`): an explicitly
  // declared ceiling (config/env) is bounded by the PROJECT-BLIND fraction, not by the shared-host
  // multi-scope split — the split is for the project-blind DEFAULT (人 2026-10-15 裁定).
  const guard = suiteHostGuard({ effectiveTotalMemBytes: effective, declared, siblingScopeCount: listSharedHostScopes().count });
  const decision = suiteMemoryMax({ effectiveTotalMemBytes: effective, declared, hostGuard: guard });
  const measured = readSuiteMemoryMeasurements(stateDir);
  const estimate = laneScaledScopeMemoryMax({
    effectiveTotalMemBytes: effective,
    // The MEASURED concurrency, ⛔ not `defaultLaneCount()`: `NaN` when unmeasured ⇒ the estimator
    // reports "no member count" and the evidence keeps `null` (缺值 ≠ 0).
    laneCount: measured.actualConcurrency ?? Number.NaN,
    perFileHighWaterBytes: measured.perFileHighWaterBytes,
    hostGuardBytes: decision.hostGuardBytes,
  });
  return {
    memoryMax: decision.memoryMax,
    bound: decision.bound,
    reason: decision.reason,
    declared: declared.value,
    declaredSource: declared.source,
    hostGuardBytes: decision.hostGuardBytes,
    // gap-suite-memory-policy-provenance-0-5-comment-drift — the guardrail's ADDENDS ride into the
    // evidence next to the byte count. ⛔ Without them, `hostGuardBytes: 4294967296` on an 8 GiB host
    // is indistinguishable between 「the ancestor cap bound it」 and 「25 siblings split it down to it」
    // (they are byte-identical there), and a reader has to reverse-engineer a provenance that was
    // never recorded (硬规则 3b).
    hostGuardRule: guard.rule,
    guardProvenance: guard.provenance,
    headroom: estimate.headroom,
    actualConcurrency: measured.actualConcurrency,
    perFileHighWaterBytes: measured.perFileHighWaterBytes,
    laneScaledEstimateBytes: estimate.laneScaledBytes,
    laneScaledExceedsHostGuard: estimate.laneScaledBytes === null ? null : estimate.laneScaledBytes >= decision.hostGuardBytes,
  };
}

let _systemdRunAvailable: boolean | null = null;
let _hostAdapter: HostResourceAdapter | null = null;

/** The host adapter for THIS process, memoized (the selection reads the filesystem once). The runner
 *  never constructs a cgroup path or a supervisor argv itself any more — every one of those goes
 *  through this object (硬规则 5b: one mechanism, one place). */
export function hostResourceAdapter(): HostResourceAdapter {
  if (_hostAdapter === null) _hostAdapter = resolveHostResourceAdapter();
  return _hostAdapter;
}

/** Test seam only: drop the memoized adapter so a test that changes the selection env between cases
 *  observes the change. ⛔ Not called on any production path. */
export function resetHostResourceAdapterMemo(): void {
  _hostAdapter = null;
  _systemdRunAvailable = null;
}

/**
 * Whether this host can BOUND the suite in a scope (memoized). Delegates to the host adapter, whose
 * `available()` answers BOTH halves of the question: whether the mechanism exists at all (a cgroup v2
 * hierarchy) and whether it works on this host (a REAL no-op transient scope carrying exactly the
 * properties the real invocation passes — the binary being on PATH is not the criterion; there must be
 * a live user manager / D-Bus accepting `--scope` + those properties; 硬规则 3b: 探测绿不得与「真调用
 * 能成」同形). Seams: QUAY_TEST_SYSTEMD_RUN_AVAILABLE=0|1 forces the answer for hermetic tests.
 */
export function systemdRunAvailable(): boolean {
  if (_systemdRunAvailable !== null) return _systemdRunAvailable;
  const forced = process.env.QUAY_TEST_SYSTEMD_RUN_AVAILABLE;
  if (forced === "0") return (_systemdRunAvailable = false);
  if (forced === "1") return (_systemdRunAvailable = true);
  return (_systemdRunAvailable = hostResourceAdapter().available().value?.canBound === true);
}

/** The available adapter's NAMED reason for not being able to bound this host, or null when it can.
 *  Carried into the round's warning line + the memory evidence so 「not bounded」 always says WHY
 *  (硬规则 3b) instead of being inferred from a missing field. */
export function hostResourceUnavailableReason(): string | null {
  const reading = hostResourceAdapter().available();
  return reading.value === null ? (reading.reason ?? "unavailable (no reason recorded)") : null;
}

/**
 * Build the argv that wraps `command` in a bounded scope. Thin, exported delegate to the host
 * adapter's `launchArgv` — the runner ⛔ does not spell a `systemd-run` argv of its own (硬规则 5b);
 * the adapter builds it through Core's ONE `boundedScopeArgv`, the same builder the serve/anchor
 * envelope uses, so the property list and the `-p` ordering cannot drift between the two.
 *
 * On a host with no bounding mechanism the adapter returns the PLAIN `bash -c <command>` argv — the
 * exact same command string the pre-existing un-limited path spawned (the `--test-concurrency` splice
 * etc. are untouched), so no caller has to branch on it.
 */
export function buildSystemdRunArgv(command: string, limits: SystemdRunLimits = DEFAULT_SYSTEMD_RUN_LIMITS): string[] {
  return hostResourceAdapter().launchArgv(command, limits);
}

/** The trailing `run-*.scope` of a pid's cgroup path, or null when it is not inside one. Exported so
 *  the caller-scope exclusion below and any reader share ONE extraction (硬规则 5b). */
export function scopeUnitOfPid(pid: number): string | null {
  try {
    const m = fs.readFileSync(`/proc/${pid}/cgroup`, "utf8").match(/\/(run-[^/\n]+\.scope)\s*$/m);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/**
 * Find the transient scope unit a spawned `systemd-run --scope` registered. The unit name is
 * `run-p<pid>-<invocation>.scope` where <pid> is the spawned systemd-run process's pid (verified on
 * this host). Polls `systemctl --user list-units` (the scope appears a moment after spawn); returns
 * the unit name or null after `timeoutMs`.
 *
 * ⛔ The CALLER's own scope is not the suite's scope, even though it matches the same `run-*` shape.
 * `systemd-run --scope` moves the spawned process into the new scope only once the transient unit is
 * REGISTERED — until then /proc/<pid>/cgroup still names the cgroup it was forked in, which is the
 * caller's. In the REAL suite the caller's cgroup IS the suite's own auto-named `run-uNNN.scope`, so a
 * naive "first `run-*.scope` wins" match returns the caller's: measured 2026-10-15, the AC1 evidence
 * file then described a scope nobody set a ceiling on (`MemoryMax=infinity`, kernel `memory.max=max`)
 * instead of the suite's applied 27917287424. Reading `run-*.scope` from the caller and refusing it is
 * what makes the poll WAIT for the child's own unit, which is the answer the caller asked for.
 */
export async function findSuiteScopeUnit(pid: number, timeoutMs = 8_000): Promise<string | null> {
  const start = Date.now();
  // The scope THIS process already lives in (null when it is not inside a `run-*.scope`): the child
  // only counts once it has left it.
  const callerUnit = scopeUnitOfPid(process.pid);
  // Preferred: the child's OWN cgroup names its scope directly. systemd transient-scope naming is
  // `run-<uuid>.scope` — the older `run-p<pid>-` form (the heuristic below) NEVER matches on this
  // systemd, so the AC1 evidence was silently never captured and the hermetic cgroup test polled
  // to timeout. /proc/<pid>/cgroup is authoritative regardless of systemd's naming scheme.
  const fromCgroup = (): string | null => {
    const unit = scopeUnitOfPid(pid);
    return unit && unit !== callerUnit ? unit : null;
  };
  const prefix = `run-p${pid}-`;
  while (Date.now() - start < timeoutMs) {
    const cgUnit = fromCgroup();
    if (cgUnit) return cgUnit;
    try {
      const out = execFileSync("systemctl", ["--user", "list-units", "--type=scope", "--no-legend"], {
        encoding: "utf8",
        timeout: 2_000,
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const line of out.split("\n")) {
        const unit = line.trim().split(/\s+/)[0] ?? "";
        if (unit.startsWith(prefix)) return unit;
      }
    } catch {
      // transient manager unreadiness — retry
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

/**
 * Record the AC1 cgroup evidence for a running suite scope: the scope unit name + the limit
 * properties systemd actually applied (`systemctl --user show <unit>` → MemoryMax/CPUQuotaPerSecUSec/
 * TasksMax/Effective*), written to `<stateDir>/suite-cgroup-evidence.txt`. Best-effort — evidence
 * capture must never fail the run.
 *
 * ⚠️ These properties are read for the unit `findSuiteScopeUnit` resolved — so when THAT resolves the
 * caller's own scope instead of the suite's, this file faithfully witnesses a ceiling nobody set
 * (`MemoryMax=infinity`). Measured 2026-10-15: that is exactly what it did inside a real suite round
 * until the caller-scope exclusion landed. The fix belongs there (one resolution), ⛔ not in a second
 * reading of the cgroup attribute here: `systemctl --user show` DOES report the applied `MemoryMax`
 * once the right unit is asked (same measurement: 27917287424 property == 27917287424 in
 * `/sys/fs/cgroup<ControlGroup>/memory.max`).
 */
export function recordSystemdRunEvidence(stateDir: string, scopeUnit: string, limits: SystemdRunLimits): void {
  try {
    const props = execFileSync("systemctl", ["--user", "show", scopeUnit], {
      encoding: "utf8",
      timeout: 5_000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const relevant = props
      .split("\n")
      .filter((l) =>
        /^(MemoryMax|EffectiveMemoryMax|CPUQuotaPerSecUSec|TasksMax|EffectiveTasksMax|ControlGroup)=/.test(l),
      )
      .join("\n");
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(
      path.join(stateDir, "suite-cgroup-evidence.txt"),
      [
        `scope_unit=${scopeUnit}`,
        `limits_applied=1 memoryMax=${limits.memoryMax} cpuQuota=${limits.cpuQuota} tasksMax=${limits.tasksMax}`,
        `recorded_at=${new Date().toISOString()}`,
        relevant,
        "",
      ].join("\n"),
      "utf8",
    );
  } catch {
    // best-effort — never let evidence capture fail the run
  }
}

// ── gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable: per-run OOM/memory evidence ────
// `audit`-time problem this closes: the suite scope's OOM semantics were unobservable. `OOMPolicy` was
// not set (default `stop` ⇒ ONE OOM-killed process TERMs the whole suite), and `suite-cgroup-evidence.txt`
// records only the APPLIED LIMITS (a single-slot file overwritten each round) — never a peak or an OOM
// count. So a fan-in red "terminated by an external signal" had NO attributable failing file and NO
// evidence saying why. This block samples the running scope cgroup (memory.peak / memory.events) and
// lands ONE file per runId, so (a) two rounds never overwrite each other and (b) the worker-driver can
// classify the red as `suite-oom` with the peak / limit / phase.
//
// 硬规则 4b: memory.peak / memory.events are the KERNEL's direct counters for THIS cgroup — a直接量,
// not a proxy. 硬规则 6 / 3b: a counter that could not be read is never written as a fabricated 0
// (`peakBytes: null`); `samples: 0` marks the whole evidence inert (the cgroup was never readable).

/** Parse a systemd size string (`"300M"`, `"16G"`, `"17179869184"`) to BYTES, or null when unparseable.
 *  Reuses the ONE size parser (`parseSystemdBytesToMb`, suite-accounting.ts) — ⛔ not a second unit table. */
export function parseSystemdBytesToBytes(raw: string): number | null {
  const mb = parseSystemdBytesToMb(raw);
  return mb === null ? null : Math.round(mb * 1024 * 1024);
}

/** Read the scope's `oom` / `oom_kill` event counters through the HOST ADAPTER. null when the adapter
 *  could not produce the reading (⛔ never a fabricated 0 — 硬规则 6; the caller treats null as
 *  「未读到」, not 「无 OOM」). Narrow on purpose: this is the legacy two-key shape its callers use —
 *  the adapter's fuller reading (incl. `max`) is available via `readMemoryEventsThroughAdapter`. */
export function readCgroupMemoryEvents(cgroupDir: string): { oom: number; oomKill: number } | null {
  const r = readMemoryEventsThroughAdapter(cgroupDir);
  return r.value === null ? null : { oom: r.value.oom, oomKill: r.value.oomKill };
}

/** The adapter's full `memory.events` reading for a scope DIRECTORY, with the three-valued shape
 *  (value + reason) preserved for callers that must distinguish 「no OOM」 from 「not read」. */
export function readMemoryEventsThroughAdapter(cgroupDir: string): AdapterReading<MemoryEventReading> {
  return hostResourceAdapter().readMemoryEvents(scopeHandleFromDir(cgroupDir));
}

/** The scope's memory reading (current/peak/limit/swap/stat-breakdown/PSI) for a scope DIRECTORY,
 *  through the adapter. */
export function readMemoryThroughAdapter(cgroupDir: string): AdapterReading<MemoryReading> {
  return hostResourceAdapter().readMemory(scopeHandleFromDir(cgroupDir));
}

/** Read the scope's memory high-water mark in bytes (`memory.peak`, falling back to `memory.current`
 *  on older kernels) through the HOST ADAPTER. null when the adapter could not produce the reading
 *  (⛔ never a fabricated 0 — 硬规则 6). */
export function readCgroupMemoryPeak(cgroupDir: string): number | null {
  return readMemoryThroughAdapter(cgroupDir).value?.peakBytes ?? null;
}

/**
 * gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC9 — the evidence
 * the sampler WRITES is a SUPERSET of the historical `SuiteMemoryEvidence`: the two counters become
 * three-valued (`"unknown"` when no sample ever read them — cgroup gone / no permission / no scope), so
 * an unreadable cgroup can never land as the integer `0` that means 「read it: no OOM」 (硬规则 3b/6).
 *
 * ⛔ Why a LOCAL widening rather than an edit to `full-suite-runner-types.ts`: that module is outside
 * this task's declared Touches. The READ side (`worker-driver.ts`'s `readSuiteMemoryEvidence`) already
 * treats a non-number `oomKill` as 「读不到」 and returns null (fall-through, unchanged) — so widening
 * the write-only shape is backward compatible without touching a second file.
 */
export type SuiteMemoryEvidenceWritten =
  Omit<
    SuiteMemoryEvidence,
    "peakBytes" | "oom" | "oomKill" | "localOomKill" | "oomKillDescendants" | "localEventsSource" | "localEventsReason"
  > & {
    peakBytes: number | "unknown";
    oom: number | "unknown";
    /** THIS cgroup's OWN kills (the verdict input). `"unknown"` when no sample ever read it. */
    oomKill: number | "unknown";
    /** The same reading under its explicit name (gap-suite-oom-events-local-vs-hierarchical). */
    localOomKill: number | "unknown";
    /** Descendant-cgroup kills — report-only, ⛔ never a verdict input. `"unknown"` when the host could
     *  not distinguish the two readings (⛔ never 0 — 0 would read as 「measured: no descendant OOM」). */
    oomKillDescendants: number | "unknown";
    /** WHERE the own-kill reading came from (`local` / labelled `hierarchical-fallback`), or null when
     *  no sample produced a reading at all. */
    localEventsSource: "local" | "hierarchical-fallback" | null;
    localEventsReason: string | null;
    /** 「这一维评估过没有」的独立取值（AC9）：`ok` = 至少一次采样读到了 memory.events + memory.peak；
     *  `unknown` = 一次都没读到。⛔ 不与「读到且为 0」共用输出。 */
    telemetry: "ok" | "unknown";
  };

/** Write the per-run OOM evidence to `<stateDir>/suite-memory-evidence-<runId>.json`. Best-effort —
 *  evidence capture must never fail the run (mirrors recordSystemdRunEvidence). The runId in the NAME is
 *  what makes two consecutive runs land in two files (⛔ a single-slot file would overwrite). */
export function writeSuiteMemoryEvidence(stateDir: string, evidence: SuiteMemoryEvidenceWritten): void {
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(
      path.join(stateDir, `suite-memory-evidence-${evidence.runId}.json`),
      `${JSON.stringify(evidence, null, 2)}\n`,
      "utf8",
    );
  } catch {
    /* best-effort */
  }
}

/** A live per-run cgroup memory/OOM sampler. `stop()` takes one final reading and lands the evidence. */
export interface SuiteMemorySampler {
  stop(): SuiteMemoryEvidenceWritten;
}

/**
 * Add fields to the ALREADY-WRITTEN per-run evidence file (`<stateDir>/suite-memory-evidence-<runId>.json`).
 *
 * WHY a second write exists at all: the sampling window CLOSES while the suite's cgroup still exists
 * (the transient scope is destroyed at suite exit ⇒ the final reading must be taken then), but two of
 * the dimensions are only computable AFTER that point — the per-file intervals (every `__PERFILE__`
 * line has arrived) and the phase windows (the accumulator's last boundary). The alternative — holding
 * the whole evidence until the round is finalized — would drop the peak/OOM readings, which is the one
 * thing this file exists for.
 *
 * ⛔ It is NOT a second writer: same module, same `writeSuiteMemoryEvidence`, same runId ⇒ the same
 * path, strictly widened. An unreadable/absent base file is a NO-OP (the concurrency reading alone is
 * not worth inventing the numbers the sampler owned).
 */
export function augmentSuiteMemoryEvidence(
  stateDir: string,
  runId: string,
  patch: { concurrency: SuiteConcurrencyReading },
): void {
  const file = path.join(stateDir, `suite-memory-evidence-${runId}.json`);
  let base: Record<string, unknown>;
  try {
    base = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return; // best-effort: no base ⇒ nothing to widen (never a half-invented evidence file)
  }
  if (!base || typeof base !== "object") return;
  writeSuiteMemoryEvidence(stateDir, { ...base, ...patch } as unknown as SuiteMemoryEvidenceWritten);
}

// ── gap-suite-memory-telemetry-…-unknown-not-zero: the PURE aggregation half ──────────────────────
// Everything below is a pure function of readings the adapter already produces — no new instrument,
// no second cgroup reader (硬规则 5b). They are exported so the round's evidence can be RE-DERIVED from
// the raw carriers by a reader (AC3's cross-check), instead of being trusted because it was written.

/** The parsed `memory.pressure` block: both the `some` and the `full` line. `null` for a line the
 *  kernel does not report. ⚠️ This is the BOTH-lines reading the diagnosis needs; `parsePressureSomeTotal`
 *  (suite-accounting.ts) stays the ONE parser for its narrower callers — ⛔ the two are not merged
 *  because merging would silently change what the phase accounting's existing contract returns. */
export interface PressureBlock {
  someAvg10: number | null;
  fullAvg10: number | null;
  someTotal: number | null;
  fullTotal: number | null;
}

export function parsePressureBlock(text: string | null): PressureBlock | null {
  if (text === null || text.trim() === "") return null;
  const out: PressureBlock = { someAvg10: null, fullAvg10: null, someTotal: null, fullTotal: null };
  let saw = false;
  for (const line of text.split("\n")) {
    const m = /^(some|full)\s+(.*)$/.exec(line.trim());
    if (!m) continue;
    saw = true;
    const avg10 = /\bavg10=([0-9.]+)/.exec(m[2]);
    const total = /\btotal=(\d+)/.exec(m[2]);
    const key = m[1] as "some" | "full";
    if (avg10) out[key === "some" ? "someAvg10" : "fullAvg10"] = Number(avg10[1]);
    if (total) out[key === "some" ? "someTotal" : "fullTotal"] = Number(total[1]);
  }
  return saw ? out : null;
}

/** Byte-wise MAX of two `memory.stat` snapshots, key by key: a key absent on one side is taken from
 *  the other (缺值 ≠ 0 — the max of 「unreadable」 and 「1234」 is 1234, ⛔ never 1234 vs a fabricated 0). */
export function maxMemoryStat(
  a: SuiteMemoryStatSample | null,
  b: SuiteMemoryStatSample | null,
): SuiteMemoryStatSample | null {
  if (a === null) return b;
  if (b === null) return a;
  const keys: Array<keyof SuiteMemoryStatSample> = [
    "anonBytes",
    "fileBytes",
    "shmemBytes",
    "fileMappedBytes",
    "sockBytes",
  ];
  const out = { ...a };
  for (const k of keys) {
    const x = a[k];
    const y = b[k];
    out[k] = x === null ? y : y === null ? x : Math.max(x, y);
  }
  return out;
}

/** The max number of `[startMs, endMs]` intervals overlapping at one instant, OPTIONALLY restricted
 *  to a window (intervals are CLIPPED to it). This is the pure kernel of 「how many files ran at
 *  once」 — ⛔ NOT `laneCount` and ⛔ NOT nproc. Zero-length intervals are dropped (a file that
 *  started and ended at the same ms was never observed running); `null` when nothing was measurable. */
export function maxIntervalOverlap(
  intervals: ReadonlyArray<readonly [number, number]>,
  window?: readonly [number, number],
): number | null {
  const events: Array<[number, number]> = [];
  for (const [rawS, rawE] of intervals) {
    if (!Number.isFinite(rawS) || !Number.isFinite(rawE)) continue;
    let s = rawS;
    let e = rawE;
    if (window) {
      s = Math.max(s, window[0]);
      e = Math.min(e, window[1]);
    }
    if (e <= s) continue;
    events.push([s, 1], [e, -1]);
  }
  if (events.length === 0) return null;
  // End before start at the SAME ms: a file ending at t and another starting at t are not concurrent.
  events.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let cur = 0;
  let max = 0;
  for (const [, delta] of events) {
    cur += delta;
    if (cur > max) max = cur;
  }
  return max;
}

/** The per-file intervals of a round, from its `perFile` records (`end_ms` + `duration_ms` are what the
 *  reporter emits; `startedAtMs`/`endedAtMs` are the round record's normalized form of the same two
 *  numbers). A record missing either bound contributes NOTHING (缺值 ≠ 0). */
export interface FileInterval {
  file: string;
  startMs: number;
  endMs: number;
}

export function fileIntervalsFromPerFile(perFile: unknown): FileInterval[] {
  const out: FileInterval[] = [];
  if (!Array.isArray(perFile)) return out;
  for (const rec of perFile) {
    const o = rec as { file?: unknown; startedAtMs?: unknown; endedAtMs?: unknown };
    const s = o?.startedAtMs;
    const e = o?.endedAtMs;
    if (typeof s !== "number" || typeof e !== "number" || !Number.isFinite(s) || !Number.isFinite(e)) continue;
    out.push({ file: typeof o.file === "string" ? o.file : "", startMs: s, endMs: e });
  }
  return out;
}

/** MEASURED concurrency per phase: the max per-file interval overlap INSIDE each phase's own window.
 *  This is the value the round records — and the value AC3 re-derives from the same carriers. */
export function perPhaseConcurrency(
  intervals: ReadonlyArray<FileInterval>,
  phases: ReadonlyArray<{ phase: string; start_ms: number; end_ms: number }>,
): Record<string, number> | null {
  if (intervals.length === 0 || phases.length === 0) return null;
  const pairs = intervals.map((i) => [i.startMs, i.endMs] as const);
  const out: Record<string, number> = {};
  let any = false;
  for (const p of phases) {
    const max = maxIntervalOverlap(pairs, [p.start_ms, p.end_ms]);
    if (max === null) continue;
    // A phase can appear twice in a repaired record sequence (replacePhase renames the in-flight one);
    // the reading for a name is the largest overlap observed under it.
    out[p.phase] = out[p.phase] === undefined ? max : Math.max(out[p.phase], max);
    any = true;
  }
  return any ? out : null;
}

/** One planned-file match predicate. A process's argv names the file it runs (`node <abs-path>`), so
 *  a cmdline matches when it CONTAINS one of the planned paths — resolved against the round's root,
 *  because the plan probe reports root-relative paths while the argv carries absolute ones.
 *
 *  `null` planned set ⇒ **`null`**, not a predicate that answers `false`: a round whose plan is unknown
 *  (an explicit `--command`, a failed probe) has NO opinion about which process was a planned test file,
 *  and a `false`-answering predicate would make every bucket 「0 planned / 0 descendants」 — the
 *  fabricated measurement 「no planned process ran」, which is exactly what 硬规则 3b forbids. */
export function plannedFileMatcher(
  plannedFiles: readonly string[] | null,
  root: string,
): ((cmdline: string | null) => boolean) | null {
  if (plannedFiles === null) return null;
  const needles = new Set<string>();
  for (const f of plannedFiles) {
    needles.add(f);
    needles.add(path.resolve(root, f));
  }
  const list = [...needles].filter((n) => n.length > 0);
  return (cmdline) => {
    if (cmdline === null) return false;
    for (const n of list) if (cmdline.includes(n)) return true;
    return false;
  };
}

/** The scope's process tree, split for the memory diagnosis. Every bucket is counted INDEPENDENTLY:
 *  a process whose RSS could not be read contributes to the COUNT but not to the summed bytes, and
 *  when NOTHING in a bucket had a readable RSS the sum is `null` — ⛔ never 0, which would be the
 *  fabricated measurement 「measured it: it used nothing」 (硬规则 3b/6). */
export interface ProcessTreeBucket {
  count: number;
  /** The summed RSS of the processes whose RSS WAS readable, or `null` when none was. */
  rssBytes: number | null;
  rssReadable: number;
  rssUnreadable: number;
}

export interface ProcessTreeSplit {
  /** ALWAYS measured (it needs no plan — just `cgroup.procs` plus each process's own `/proc` entry). */
  total: ProcessTreeBucket;
  /** The three PLAN-DEPENDENT buckets: `null` as a SET when the round's planned file set was unknown
   *  (then the split was never made — ⛔ NOT three empty buckets, which would read as the measurement
   *  「nothing planned ran」). */
  planned: ProcessTreeBucket | null;
  descendant: ProcessTreeBucket | null;
  other: ProcessTreeBucket | null;
}

export function splitProcessTree(
  processes: ReadonlyArray<{ pid: number; ppid: number | null; rssBytes: number | null; cmdline: string | null }>,
  isPlanned: ((cmdline: string | null) => boolean) | null,
): ProcessTreeSplit {
  const byPid = new Map<number, { ppid: number | null; rssBytes: number | null; cmdline: string | null }>();
  for (const p of processes) byPid.set(p.pid, p);
  // A process is a DESCENDANT when walking up its ppid chain (within the scope's own pid set) reaches
  // a planned test-file process. Walks are memoized + depth-bounded so a ppid cycle (a reparented or
  // torn read) cannot loop forever.
  const kindCache = new Map<number, "planned" | "descendant" | "other">();
  const kindOf = (pid: number): "planned" | "descendant" | "other" => {
    const cached = kindCache.get(pid);
    if (cached) return cached;
    const seen = new Set<number>();
    let cur: number | undefined = pid;
    let depth = 0;
    let verdict: "planned" | "descendant" | "other" = "other";
    while (cur !== undefined && depth < 64) {
      if (seen.has(cur)) break; // a cycle ⇒ not reachable from a planned process by a clean chain
      seen.add(cur);
      const proc = byPid.get(cur);
      if (!proc) break;
      if (isPlanned !== null && isPlanned(proc.cmdline) === true) {
        verdict = cur === pid ? "planned" : "descendant";
        break;
      }
      cur = proc.ppid === null ? undefined : proc.ppid;
      depth += 1;
    }
    kindCache.set(pid, verdict);
    return verdict;
  };
  const empty = (): ProcessTreeBucket => ({ count: 0, rssBytes: 0, rssReadable: 0, rssUnreadable: 0 });
  const acc: Record<"total" | "planned" | "descendant" | "other", ProcessTreeBucket> = {
    total: empty(),
    planned: empty(),
    descendant: empty(),
    other: empty(),
  };
  for (const p of processes) {
    const kind = kindOf(p.pid);
    for (const bucket of [acc.total, acc[kind]] as const) {
      bucket.count += 1;
      if (p.rssBytes === null) bucket.rssUnreadable += 1;
      else {
        bucket.rssBytes = (bucket.rssBytes ?? 0) + p.rssBytes;
        bucket.rssReadable += 1;
      }
    }
  }
  for (const bucket of Object.values(acc)) if (bucket.rssReadable === 0) bucket.rssBytes = null;
  // The plan was unknown ⇒ the three plan-dependent buckets are NOT a measurement: `null` as a SET.
  if (isPlanned === null) return { total: acc.total, planned: null, descendant: null, other: null };
  return { total: acc.total, planned: acc.planned, descendant: acc.descendant, other: acc.other };
}

/** Bucket-wise MAX of two process-tree splits, for the COUNT and for the summed RSS independently
 *  (they can come from different samples — many short-lived processes and a few large ones are both
 *  readings worth keeping). `null` means 「nothing had a readable RSS in that bucket」 and loses to any
 *  real reading, ⛔ never treated as 0; a `null` BUCKET (plan unknown) stays `null` on both sides. */
function maxTreeSplit(a: ProcessTreeSplit, b: ProcessTreeSplit): ProcessTreeSplit {
  const pair = (x: ProcessTreeBucket | null, y: ProcessTreeBucket | null): ProcessTreeBucket | null =>
    x === null || y === null ? null : maxBucket(x, y);
  return {
    total: maxBucket(a.total, b.total),
    planned: pair(a.planned, b.planned),
    descendant: pair(a.descendant, b.descendant),
    other: pair(a.other, b.other),
  };
}

function maxBucket(a: ProcessTreeBucket, b: ProcessTreeBucket): ProcessTreeBucket {
  const pick = (x: number | null, y: number | null): number | null =>
    x === null ? y : y === null ? x : Math.max(x, y);
  const rssBytes = pick(a.rssBytes, b.rssBytes);
  const from = a.rssBytes !== null && a.rssBytes === rssBytes ? a : b;
  return {
    count: Math.max(a.count, b.count),
    rssBytes,
    // The unreadable tally is taken from the sample that produced the winning RSS, so the three
    // numbers always describe ONE observation rather than a mix of two.
    rssReadable: from.rssReadable,
    rssUnreadable: from.rssUnreadable,
  };
}

/**
 * Start sampling the suite scope through the HOST ADAPTER every `intervalMs` (default 2s) and once
 * more on `stop()`. `scopeProvider` is resolved lazily each sample: at round start the transient scope
 * unit may not exist yet, so a one-shot resolve would make the whole evidence inert.
 * `phaseProvider` reads the CURRENT suite phase (the runner's PhaseDifferentialAccounting) so the OOM
 * can be reported against the phase it happened in (`oomPhase` = the phase at the first sample whose
 * `oom_kill` was positive; else the last phase seen). The timer is `unref`'d so a missed stop() can
 * never hold the event loop. Hermetic + host-independent: when `scopeProvider()` returns
 * `{value: null, reason}` the sampler still runs (phaseProvider advances) and lands `samples: 0` with
 * every counter `"unknown"` + the adapter's named reason — a genuinely inert reading, ⛔ never a
 * fabricated 0 (硬规则 3b/6).
 */
export function startSuiteMemorySampler(opts: {
  /** The host adapter to read through. Default: the process's resolved adapter. */
  adapter?: HostResourceAdapter;
  /** Resolve the scope of the RUNNING suite child (lazily, every sample). */
  scopeProvider: () => AdapterReading<ResourceScopeHandle>;
  stateDir: string;
  runId: string;
  memoryMaxBytes: number | null;
  /** The policy `memoryMaxBytes` came from, when this run's ceiling came from the declared value rather
   *  than a seam override (see `SuiteMemoryMaxPolicy`). Optional ⇒ older callers unchanged. */
  memoryMaxPolicy?: SuiteMemoryMaxPolicy;
  scopeUnit?: string | null;
  phaseProvider: () => string;
  intervalMs?: number;
  /** This round's PLANNED test-file set (the runner's own plan), used ONLY to tell a planned test-file
   *  process from the processes it spawned inside the scope. `null`/absent ⇒ that split is recorded as
   *  unavailable, ⛔ never as 「no planned process ran」. */
  plannedFiles?: readonly string[] | null;
  /** The round's root, for resolving the plan's relative paths against a process's absolute argv. */
  root?: string;
}): SuiteMemorySampler {
  const intervalMs = opts.intervalMs ?? 2000;
  const adapter = opts.adapter ?? hostResourceAdapter();
  let memory: MemoryReading | null = null;
  let peakBytes: number | null = null;
  let oom = 0;
  // ── gap-suite-oom-events-local-vs-hierarchical ───────────────────────────────────────────────────
  // `memory.events` is a HIERARCHICAL aggregate; `memory.events.local` is THIS cgroup's own events.
  // The verdict consumes ONLY the local kill count — a fixture's deliberate OOM nested under the
  // suite's cgroup must stay visible (`oomKillDescendants`) without ever reading as 「the suite was
  // OOM-killed」. Counters are monotonic, so the MAX over samples is this round's count.
  let oomKill = 0; // = localOomKill (kept under the old name for the existing consumers)
  let localOomKill = 0;
  let oomKillDescendants: number | null = null;
  let localEventsSource: "local" | "hierarchical-fallback" | null = null;
  let localEventsReason: string | null = null;
  let lastPhase = "";
  let oomPhase: string | null = null;
  let samples = 0;
  // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC9 — 硬规则 3b:
  // 「读不到 memory.events」不得与「读到且 oom_kill=0」同形。这两个布尔是【评估过没有】这一维的
  // 独立取值：它们为 false 时 oomKill/peakBytes 落 "unknown"（⛔ 不是 0 / null——0 会被读成「无 OOM」，
  // null 会被读成「没读到但这个桶不重要」）。
  let eventsRead = false;
  let peakRead = false;
  // gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls — the LAST reason the
  // ADAPTER gave for not producing a reading. The round's evidence must say WHY the counters are
  // `unknown`, not merely that they are (硬规则 3b): `unknown` + a named reason is actionable, a bare
  // `unknown` is not.
  let lastUnavailableReason: string | null = null;
  let processTreePids: number[] | null = null;

  // ── gap-suite-memory-telemetry-…-unknown-not-zero: the per-sample AGGREGATES ─────────────────────
  // Every field below is read INDEPENDENTLY and keeps its OWN three-valued state: a field whose source
  // was absent in every sample lands `null` AND is named in `telemetryUnavailable` with the reason and
  // the file — ⛔ never 0 (硬规则 3b/6: `0` is the measurement 「read it: nothing there」).
  const telemetryUnavailable: Record<string, string> = {};
  let statMax: SuiteMemoryStatSample | null = null;
  let statAtPeakCurrent: SuiteMemoryStatSample | null = null;
  let statAtFirstOomKill: SuiteMemoryStatSample | null = null;
  let currentMax: number | null = null;
  let swapCurrentMax: number | null = null;
  let swapPeakMax: number | null = null;
  let pressureFirst: PressureBlock | null = null;
  let pressureLast: PressureBlock | null = null;
  let someAvg10Max: number | null = null;
  let fullAvg10Max: number | null = null;
  let eventsFirst: MemoryEventReading | null = null;
  let eventsLast: MemoryEventReading | null = null;
  let oomKillAtFirst: number | null = null;
  let statAtFirstOomKillSeen = false;
  /** 「THIS sample set the running peak of `memory.current`」 — the flag the at-peak process-tree read
   *  uses, so `atPeakProcesses`/`atPeakRssBytes` describe the SAME sample as `statAtPeakCurrent` even
   *  when a later sample raises the peak again (a one-shot latch would pin them to an earlier, lower
   *  peak — the two readings would silently describe different instants). */
  let peakSampleThisTick = false;
  /** The `memory.stat` snapshot of the CURRENT sample (what `statAtFirstOomKill` needs: what was in the
   *  scope at the sample where the killing started — ⛔ NOT the running max, which would smear a later,
   *  larger sample backwards in time, and ⛔ NOT the previous sample's reading, which would report a
   *  stat the OOM sample never had). */
  let lastStatSnapshot: SuiteMemoryStatSample | null = null;
  // Process-tree accounting (Plan §4): the scope's own processes, split into planned test-file
  // processes vs the processes THEY spawned. `null` values stay `null` — a sample whose /proc reads
  // were torn contributes nothing rather than a fabricated 0.
  let treeMax: ProcessTreeSplit | null = null;
  let treeAtPeak: ProcessTreeSplit | null = null;
  let treeSamples = 0;
  const isPlanned = plannedFileMatcher(opts.plannedFiles ?? null, opts.root ?? process.cwd());
  if (isPlanned === null) {
    // The round never resolved a planned set (an explicit `--command`, a failed probe). NAMED here, so
    // the evidence says WHY the split is absent instead of presenting three empty buckets as a reading.
    telemetryUnavailable["processTree.plannedSplit"] =
      "this round's planned test-file set is unknown (an explicit --command, or the plan probe failed) — " +
      "the planned-vs-descendant split could not be made, ⛔ not 「no planned process ran」";
  }
  const statSampleOf = (stat: MemoryStatBreakdown | null): SuiteMemoryStatSample | null =>
    stat === null
      ? null
      : {
          anonBytes: stat.anonBytes,
          fileBytes: stat.fileBytes,
          shmemBytes: stat.shmemBytes,
          fileMappedBytes: stat.fileMappedBytes ?? null,
          sockBytes: stat.sockBytes ?? null,
        };

  // The instrument's OWN cost (AC4's ≤1% budget is about `samplerCostMs / suite wall`, and a promise
  // about one's own overhead is not a measurement — 硬规则 4). `hrtime` because a sample costs well
  // under a millisecond and a ms-resolution clock would read a structurally-guaranteed 0.
  let samplerCostNs = 0;

  const sampleOnce = (): void => {
    lastPhase = opts.phaseProvider() || lastPhase;
    // Re-armed every sample: a tick whose memory reading failed must NOT leave the previous tick's
    // 「this is the peak sample」 standing for the process-tree read below.
    peakSampleThisTick = false;
    const scope = opts.scopeProvider();
    if (scope.value === null) {
      lastUnavailableReason = scope.reason ?? "scope unavailable (no reason recorded)";
      return;
    }
    const handle = scope.value;
    const mem = adapter.readMemory(handle);
    if (mem.value !== null) {
      // The high-water mark is a MAX over samples: a later, lower reading must not lower it. `peakBytes`
      // already carries the kernel's own high-water mark, so the max is belt-and-braces across the
      // legacy `memory.current` fallback.
      if (mem.value.peakBytes !== null) {
        peakRead = true;
        peakBytes = peakBytes === null ? mem.value.peakBytes : Math.max(peakBytes, mem.value.peakBytes);
      }
      memory = memory === null || memory.peakBytes === null || mem.value.peakBytes === null
        ? mem.value
        : { ...mem.value, peakBytes: Math.max(memory.peakBytes, mem.value.peakBytes) };
      const snapshot = statSampleOf(mem.value.stat);
      lastStatSnapshot = snapshot;
      statMax = maxMemoryStat(statMax, snapshot);
      // Whether THIS sample is the peak one — recomputed on every sample (⛔ not latched once), so the
      // at-peak readings below always describe the CURRENT high-water sample.
      peakSampleThisTick =
        mem.value.currentBytes !== null && (currentMax === null || mem.value.currentBytes > currentMax);
      if (mem.value.currentBytes !== null) {
        const isNewPeak = currentMax === null || mem.value.currentBytes > currentMax;
        currentMax = isNewPeak ? mem.value.currentBytes : currentMax;
        // The snapshot AT the peak sample — the reading that says whether the peak was anonymous
        // memory or reclaimable page cache (a single last-sample stat cannot answer it).
        if (isNewPeak) statAtPeakCurrent = snapshot;
      }
      if (mem.value.swapCurrentBytes !== null) {
        swapCurrentMax =
          swapCurrentMax === null ? mem.value.swapCurrentBytes : Math.max(swapCurrentMax, mem.value.swapCurrentBytes);
      }
      if (mem.value.swapPeakBytes !== null && mem.value.swapPeakBytes !== undefined) {
        swapPeakMax = swapPeakMax === null ? mem.value.swapPeakBytes : Math.max(swapPeakMax, mem.value.swapPeakBytes);
      }
      const psi = parsePressureBlock(mem.value.pressure);
      if (psi !== null) {
        if (pressureFirst === null) pressureFirst = psi;
        pressureLast = psi;
        if (psi.someAvg10 !== null) {
          someAvg10Max = someAvg10Max === null ? psi.someAvg10 : Math.max(someAvg10Max, psi.someAvg10);
        }
        if (psi.fullAvg10 !== null) {
          fullAvg10Max = fullAvg10Max === null ? psi.fullAvg10 : Math.max(fullAvg10Max, psi.fullAvg10);
        }
      }
      // The adapter's own per-field reasons (硬规则 3b) — recorded as-is, so the evidence names the
      // FILE that was missing rather than a generic 「unavailable」.
      for (const [field, reason] of Object.entries(mem.value.unavailableFields ?? {})) {
        telemetryUnavailable[`memory.${field}`] = reason;
      }
    } else {
      lastUnavailableReason = mem.reason ?? "memory reading unavailable (no reason recorded)";
      for (const field of ["stat", "pressure", "currentBytes", "swapCurrentBytes", "swapPeakBytes"]) {
        if (telemetryUnavailable[`memory.${field}`] === undefined) {
          telemetryUnavailable[`memory.${field}`] = mem.reason ?? "memory reading unavailable (no reason recorded)";
        }
      }
    }
    const ev = adapter.readMemoryEvents(handle);
    if (ev.value !== null) {
      eventsRead = true;
      // The phase at the moment oom_kill FIRST became positive is where the OOM happened. Only latch
      // it on the 0→>0 transition so a later sample in another phase cannot overwrite it. `oomKill`
      // is the LOCAL counter (the adapter's verdict-facing value), ⛔ not the hierarchical aggregate.
      if (ev.value.oomKill > 0 && oomKill === 0) oomPhase = lastPhase;
      oom = Math.max(oom, ev.value.oom);
      oomKill = Math.max(oomKill, ev.value.oomKill);
      // The explicit local name (same value as `oomKill`) and the descendant share (report-only) are
      // tracked independently so the evidence can carry both fields — ⛔ never one merged number.
      localOomKill = Math.max(localOomKill, ev.value.localOomKill);
      if (ev.value.oomKillDescendants !== null) {
        oomKillDescendants = Math.max(oomKillDescendants ?? 0, ev.value.oomKillDescendants);
      }
      if (ev.value.localEvents) {
        localEventsSource = ev.value.localEvents.source;
        localEventsReason = ev.value.localEvents.reason;
      }
      if (eventsFirst === null) {
        eventsFirst = ev.value;
        oomKillAtFirst = ev.value.oomKill;
      }
      eventsLast = ev.value;
      if (
        !statAtFirstOomKillSeen &&
        oomKillAtFirst !== null &&
        ev.value.oomKill > oomKillAtFirst
      ) {
        statAtFirstOomKillSeen = true;
        // The stat of THIS sample. `null` when this sample had no readable stat — ⛔ NOT the previous
        // sample's, which would report a snapshot the OOM sample never had.
        statAtFirstOomKill = mem.value !== null ? lastStatSnapshot : null;
      }
      for (const [field, reason] of Object.entries(ev.value.unavailableFields ?? {})) {
        telemetryUnavailable[`events.${field}`] = reason;
      }
    } else {
      lastUnavailableReason = ev.reason ?? "memory-event reading unavailable (no reason recorded)";
      for (const field of ["high", "max", "oom", "oomKill"]) {
        if (telemetryUnavailable[`events.${field}`] === undefined) {
          telemetryUnavailable[`events.${field}`] = ev.reason ?? "memory-event reading unavailable (no reason recorded)";
        }
      }
    }
    const tree = adapter.readProcessTree(handle);
    if (tree.value !== null) {
      processTreePids = tree.value.pids;
      if (tree.value.processes !== undefined) {
        const split = splitProcessTree(tree.value.processes, isPlanned);
        treeMax = treeMax === null ? split : maxTreeSplit(treeMax, split);
        // AT THE PEAK sample: the process count / RSS at the moment the scope held the most memory.
        // `peakSampleThisTick` (⛔ not a one-shot latch) keeps this on the SAME sample as
        // `statAtPeakCurrent`, so 「the peak was anon」 and 「there were N processes using M bytes at the
        // peak」 describe one instant rather than two.
        if (peakSampleThisTick) treeAtPeak = split;
        treeSamples += 1;
      } else if (telemetryUnavailable["processTree.processes"] === undefined) {
        telemetryUnavailable["processTree.processes"] =
          `the ${adapter.kind} adapter lists the scope's pids but does not describe them (no per-process RSS/argv)`;
      }
      for (const [field, reason] of Object.entries(tree.value.unavailableFields ?? {})) {
        telemetryUnavailable[`processTree.${field}`] = reason;
      }
    } else if (telemetryUnavailable["processTree"] === undefined) {
      telemetryUnavailable.processTree = tree.reason ?? "the scope's process tree is not readable";
    }
    samples += 1;
  };

  /** One timed sample — the ONLY entry point (the timer, the first sample and stop() all go through
   *  it), so `samplerCostMs` accounts for every read the instrument performs. */
  const sample = (): void => {
    const t0 = process.hrtime.bigint();
    try {
      sampleOnce();
    } finally {
      samplerCostNs += Number(process.hrtime.bigint() - t0);
    }
  };

  sample();
  const timer = setInterval(sample, intervalMs);
  if (typeof timer.unref === "function") timer.unref();

  return {
    stop(): SuiteMemoryEvidence {
      clearInterval(timer);
      // The scope is destroyed the moment the suite child closes ⇒ this is the last readable sample.
      sample();
      const evidence: SuiteMemoryEvidenceWritten = {
        runId: opts.runId,
        peakBytes: peakRead ? peakBytes : "unknown",
        memoryMaxBytes: opts.memoryMaxBytes,
        ...(opts.memoryMaxPolicy ? { memoryMaxPolicy: opts.memoryMaxPolicy } : {}),
        oom: eventsRead ? oom : "unknown",
        oomKill: eventsRead ? oomKill : "unknown",
        // gap-suite-oom-events-local-vs-hierarchical — the two readings stay in TWO fields (⛔ never one
        // merged number): the local count is what a verdict may consume, the descendant count is report-
        // only. `"unknown"` means no sample ever produced that reading (⛔ not 0 — 3b/6).
        localOomKill: eventsRead ? localOomKill : "unknown",
        oomKillDescendants:
          eventsRead && oomKillDescendants !== null ? oomKillDescendants : "unknown",
        localEventsSource: eventsRead ? localEventsSource : null,
        localEventsReason: eventsRead ? localEventsReason : null,
        telemetry: eventsRead && peakRead ? "ok" : "unknown",
        phase: oomPhase ?? lastPhase,
        scopeUnit: opts.scopeUnit ?? null,
        samples,
        capturedAt: new Date().toISOString(),
        // gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls — WHICH mechanism
        // produced (or could not produce) the readings, and WHY. Without these a reader cannot tell
        // 「the host has no accounting」 from 「accounting existed and reported zeros」.
        adapter: {
          kind: adapter.kind,
          available: adapter.available().value !== null,
          // The reason is reported only when NOTHING was produced. A round that DID read (arm: a real
          // scope) routinely fails its FINAL sample — the transient scope is destroyed the moment the
          // suite child exits — and reporting that expected teardown failure here would read as 「this
          // round was blind」 while `samples > 0` says otherwise (硬规则 3b: 一个读数不得同时表示两件事).
          reason: memory === null && !eventsRead ? lastUnavailableReason : null,
        },
        ...(memory ? { memory } : {}),
        ...(processTreePids ? { processTreePids } : {}),
        // gap-suite-memory-telemetry-…-unknown-not-zero — the AGGREGATES over the round's samples, with
        // a per-field 「read ✓」/「could not read, and here is WHY」 split (硬规则 3b). Every field is
        // `null` exactly when `unavailable` names it: a reader must never have to guess whether a
        // missing number means 「nothing there」 (0) or 「never read」.
        memoryTelemetry: {
          statMax: statMax ?? null,
          statAtPeakCurrent: statAtPeakCurrent ?? null,
          statAtFirstOomKill: statAtFirstOomKill ?? null,
          currentMaxBytes: currentMax,
          swapCurrentMaxBytes: swapCurrentMax,
          swapPeakBytes: swapPeakMax,
          psi:
            pressureFirst === null && pressureLast === null
              ? null
              : {
                  someAvg10Max,
                  fullAvg10Max,
                  // The DELTA over the round (last − first): the counters are cumulative since the scope
                  // was created, so their absolute values say nothing about THIS round's window. A
                  // counter that only ever read once has no delta — `null`, ⛔ not 0.
                  someTotalDelta:
                    pressureFirst?.someTotal !== null &&
                    pressureFirst?.someTotal !== undefined &&
                    pressureLast?.someTotal !== null &&
                    pressureLast?.someTotal !== undefined
                      ? Math.max(0, pressureLast.someTotal - pressureFirst.someTotal)
                      : null,
                  fullTotalDelta:
                    pressureFirst?.fullTotal !== null &&
                    pressureFirst?.fullTotal !== undefined &&
                    pressureLast?.fullTotal !== null &&
                    pressureLast?.fullTotal !== undefined
                      ? Math.max(0, pressureLast.fullTotal - pressureFirst.fullTotal)
                      : null,
                },
          eventsDelta: eventsLast === null
            ? null
            : {
                high: deltaOrNull(eventsFirst?.high ?? null, eventsLast.high),
                max: deltaOrNull(eventsFirst?.max ?? null, eventsLast.max),
                oom: deltaOrNull(eventsFirst?.oom ?? null, eventsLast.oom),
                oomKill: deltaOrNull(eventsFirst?.oomKill ?? null, eventsLast.oomKill),
              },
          samples,
          samplerCostMs: samplerCostNs / 1e6,
          unavailable: telemetryUnavailable,
        },
        processTreeAccounting: {
          maxProcesses: treeMax?.total.count ?? null,
          maxRssBytes: treeMax?.total.rssBytes ?? null,
          atPeakProcesses: treeAtPeak?.total.count ?? null,
          atPeakRssBytes: treeAtPeak?.total.rssBytes ?? null,
          plannedMax: treeMax?.planned?.count ?? null,
          plannedRssAtMaxBytes: treeMax?.planned?.rssBytes ?? null,
          descendantMax: treeMax?.descendant?.count ?? null,
          descendantRssAtMaxBytes: treeMax?.descendant?.rssBytes ?? null,
          otherMax: treeMax?.other?.count ?? null,
          samples: treeSamples,
          unavailable: processTreeAccountingReason(treeMax, treeSamples, telemetryUnavailable),
        },
      };
      writeSuiteMemoryEvidence(opts.stateDir, evidence);
      return evidence;
    },
  };
}

/** A cumulative-counter delta (last − first), or `null` when either end could not be read — ⛔ a
 *  one-sided reading is NOT a delta of 0 (硬规则 3b). Clamped at 0: a counter that went DOWN means the
 *  scope was recreated between samples, which is not negative activity. */
export function deltaOrNull(first: number | null, last: number | null): number | null {
  if (first === null || last === null) return null;
  return Math.max(0, last - first);
}

/** The named reason the process-tree accounting is inert, or `null` when it produced something. The
 *  three distinct causes get three distinct strings — 「no scope」 / 「the plan is unknown」 / 「the host
 *  lists pids but cannot describe them」 are different facts and must not share one wording. */
export function processTreeAccountingReason(
  treeMax: ProcessTreeSplit | null,
  treeSamples: number,
  unavailable: Record<string, string>,
): string | null {
  if (treeMax !== null && treeSamples > 0) {
    // Partially readable is still readable — but a per-sample torn read, and an unmeasurable
    // planned-vs-descendant split, are each worth naming (they are what makes a field `null`).
    const parts = [
      unavailable["processTree.processes"],
      treeMax.planned === null ? unavailable["processTree.plannedSplit"] : undefined,
    ].filter((r): r is string => typeof r === "string" && r.length > 0);
    return parts.length > 0 ? parts.join("; ") : null;
  }
  return (
    unavailable["processTree"] ??
    unavailable["processTree.processes"] ??
    "the scope's process tree was never readable at a sample (no scope resolved, or cgroup.procs unreadable)"
  );
}

// ── 计划清单完整性（gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files）
//
// 病（2026-10-14 实测，轮 2660）：全量套件被 OOM 杀掉主阶段的一大半——579 个计划文件里 514 个从未
// 产出任何 TAP / __PERFILE__ 行——而 verdict **仍然写 green**（pass:466 fail:0），fan-in 照常落地
// （`suite-end exit 0` → ac-gate → flip-done → ff）。判词只数 TAP 输出，被杀得没来得及产出 TAP 的文件
// 不是失败、只是**消失**。OOM 证据（`suite-memory-evidence-*.json`，oomKill=4）写在旁路文件里，
// **从未被 verdict 消费**。⇒ 「跑不成」与「跑过且全绿」同形（硬规则 3b）。
//
// 修法：runner 在执行前把**计划集**落到盘上（`<stateDir>/suite-planned-manifest-<runId>.json`），执行后
// 要求**每一个计划文件**都有 per-file 终态记录；缺任何一个 ⇒ `not-evaluated: incomplete`（列出缺的），
// ⛔ 永不 green。OOM（`oom_kill` 上升）与「读不到 telemetry」也各走自己的取值，⛔ 不与 green 同形。
//
// 判据是【结构量】：`planned` 与 `terminal` 两个集合都来自各自的生产者（`test.sh --list-files` /
// `suite-bucket-select.ts --paths-only` 是 test.sh 自己调的那两个同一个生产者；`__PERFILE__` 行来自
// measure-suite-reporter），⛔ 不是启发式阈值（「文件数 < 中位数一半」这类判据在套件规模随时间变化的
// 历史上噪声过大，这正是本任务要一个 expected-set 判据的理由）。

/**
 * 计划清单的落盘载体路径（`<stateDir>/suite-planned-manifest-<runId>.log`）。
 *
 * ⚠️ `.log` 后缀是**有意的、且是本仓唯一可用的选择**：`.quay/` 的运行时产物是**逐个**进 `.gitignore`
 * 的（每个载体一行），而 `.gitignore` 不在本任务的 Touches 内 ⇒ 一个 `.json` 名会在 tested worktree 里
 * 落成**未忽略的未跟踪文件**（实测 `git status` 里 `?? .quay/suite-planned-manifest-*.json`）。`*.log` 是
 * 仓库既有的**全局**忽略规则，而「`.log` 后缀装 JSON 行」在本仓已是既有形态（`fan-in-<task>-<runId>.log`
 * 就是 JSON 行日志，`appendFanInTrace` 写的就是它）⇒ 载体名沿用同一族，⛔ 不新造一类需要改 .gitignore 的
 * 产物。
 */
export function plannedManifestPath(stateDir: string, runId: string): string {
  return path.join(stateDir, `suite-planned-manifest-${runId}.log`);
}

/** 一个计划文件的登记项。`file` 是 **tested-root 相对路径**（与终态集同一个口径——见 relTestPath）。 */
export interface PlannedFileEntry {
  file: string;
}

export interface SuitePlannedManifest {
  runId: string;
  capturedAt: string;
  /** 计划集从哪来：`explicit`（--planned-files / --planned-files-file / QUAY_TEST_PLANNED_FILES）或
   *  探针的具名出处。⛔ 是可区分取值——「没计划」与「有计划且为空」不得同形。 */
  source: string;
  /** 计划集探测的**受测根**（口径对齐用；终态路径按它转相对路径）。 */
  root: string;
  count: number;
  files: PlannedFileEntry[];
  /** 计划**不可得**时的成因（非 null ⇒ `files` 为空且本轮的完整性维度 = 未评估）。 */
  error: string | null;
}

/** 落盘计划清单（best-effort：观测面写失败不得改变被观测行为，同 writeSuiteMemoryEvidence）。 */
export function writePlannedManifest(stateDir: string, manifest: SuitePlannedManifest): void {
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(plannedManifestPath(stateDir, manifest.runId), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  } catch {
    /* best-effort */
  }
}

/** 读回某轮的落盘计划清单（无文件 / 读不懂 ⇒ null，缺值 ≠ 空计划）。 */
export function readPlannedManifest(stateDir: string, runId: string): SuitePlannedManifest | null {
  try {
    const raw = JSON.parse(fs.readFileSync(plannedManifestPath(stateDir, runId), "utf8"));
    if (!raw || typeof raw !== "object" || !Array.isArray((raw as SuitePlannedManifest).files)) return null;
    return raw as SuitePlannedManifest;
  } catch {
    return null;
  }
}

/**
 * 把一条文件路径归一到 **tested-root 相对**口径——计划侧与终态侧必须用**同一个**归一（否则完整性
 * 判据会在两套口径之间产生假缺失）。
 *   ① 先走共享的 `normalizePerFileKey`（剥掉 `<worktree 命名空间>/<名字>/` 前缀，见 measure-trend-check）；
 *   ② 仍是绝对路径且落在 root 之下 ⇒ `path.relative(root, …)`（主检出跑 / 探针在主检出上取计划时的形态）。
 */
export function relTestPath(raw: string, root: string): string {
  if (!raw) return raw;
  const stripped = normalizePerFileKey(raw, null);
  if (!path.isAbsolute(stripped)) return stripped;
  const rel = path.relative(root, stripped);
  if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return rel;
  const relRaw = path.relative(root, raw);
  if (relRaw && !relRaw.startsWith("..") && !path.isAbsolute(relRaw)) return relRaw;
  return stripped;
}

/**
 * 解析探针输出为计划集，并**逐条校验它真的是一份文件清单**——这是本机制唯一的防伪步骤，也是它
 * 安全的失败方向：任何一条不像路径（含空白）或**在盘上不存在**的行 ⇒ 抛错 ⇒ 调用方落成「计划不可得」
 * ⇒ 完整性维度取 `not-evaluated`（= 修法前的行为），⛔ 绝不落成一个假的「缺文件」而误判红。
 *
 * 为什么需要它：探针跑的是**命令**，不是「保证按约定输出的东西」。实测反例：一个把参数忽略掉的
 * test.sh 会把 `--list-files` 当成普通运行、把 `__BUCKETS__ …`/`# pass 4` 原样打出来——不校验就会把
 * 这些当「计划文件」，于是 5 个计划 / 0 个终态 ⇒ 假 incomplete（本轮修法绝不能引入这种红）。
 */
function parsePlanListOrThrow(stdout: string, root: string, source: string): string[] {
  const out: string[] = [];
  for (const line of String(stdout ?? "").split("\n")) {
    const t = line.trim();
    if (!t) continue;
    if (/\s/.test(t)) {
      throw new Error(`plan probe (${source}) emitted a line that is not a path: ${JSON.stringify(t.slice(0, 120))}`);
    }
    const rel = relTestPath(t, root);
    const abs = path.isAbsolute(rel) ? rel : path.join(root, rel);
    if (!fs.existsSync(abs)) {
      throw new Error(`plan probe (${source}) named a file that does not exist under the tested root: ${rel}`);
    }
    out.push(rel);
  }
  return out;
}

/** 显式计划集：`--planned-files <csv|nl>` / `--planned-files-file <path>` / `QUAY_TEST_PLANNED_FILES`。 */
function explicitPlannedFiles(
  argv: string[],
  env: NodeJS.ProcessEnv,
  root: string,
): { files: string[]; source: string } | null {
  const fromFile = flagValue(argv, "--planned-files-file");
  if (fromFile) {
    try {
      const text = fs.readFileSync(fromFile, "utf8");
      let files: string[] = [];
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) files = parsed.map((x) => String(x));
      } catch {
        /* not JSON — fall through to the line/comma form */
      }
      if (files.length === 0) files = text.split(/[\n,]/);
      return { files: files.map((f) => f.trim()).filter(Boolean).map((f) => relTestPath(f, root)), source: `explicit:file(${path.basename(fromFile)})` };
    } catch (e) {
      // 显式指定了却读不出来 ⇒ 这不是「没计划」，是一个**说不出话的**计划：返回空集 + 具名 source，
      // 由调用方落成 error（硬规则 3b——读不懂不得伪装成空计划）。
      return { files: [], source: `explicit:file-unreadable(${(e as Error)?.message ?? "?"})` };
    }
  }
  const fromFlag = flagValue(argv, "--planned-files");
  const fromEnv = env.QUAY_TEST_PLANNED_FILES;
  const raw = fromFlag ?? fromEnv;
  if (raw === undefined) return null;
  const source = fromFlag !== undefined ? "explicit:flag" : "explicit:env";
  return {
    files: String(raw).split(/[\n,]/).map((f) => f.trim()).filter(Boolean).map((f) => relTestPath(f, root)),
    source,
  };
}

/**
 * 探针：向**同一个生产者**要本轮的**计划集**（⛔ 不在 runner 里重算选桶/选组逻辑——那正是硬规则 5b 的
 * 两套口径形态）。
 *   - `--buckets <task>` ⇒ test.sh 自己调的两个 `suite-bucket-select.ts` 子命令（`--summary` 判 full，
 *     `--paths-only` 取子集）；full=1 或读不懂 ⇒ 回落到 `test.sh --list-files`（与 test.sh 的
 *     `run_selected "$(effective_groups)"` 同一条全量路径）。
 *   - 其余 ⇒ `bash <root>/scripts/test.sh --list-files`。
 */
export function probePlannedFiles(root: string, argv: string[]): { files: string[]; source: string } {
  const testSh = path.join(root, "scripts", "test.sh");
  if (!fs.existsSync(testSh)) {
    // ⛔ 说不出话的探针必须是**错误**，不是空计划：空计划是一个**断言**（「本轮没有任何计划文件」），
    // 而这里的真相是「这个根根本没有 test.sh，我读不到计划」（硬规则 3b：读不懂 ≠ 空）。
    throw new Error(`plan probe: no scripts/test.sh under ${root} — the scheduled set is unreadable`);
  }
  const listAll = (): { files: string[]; source: string } => {
    const files = parsePlanListOrThrow(
      execFileSyncBounded("bash", [testSh, "--list-files"], root),
      root,
      "test.sh --list-files",
    );
    return { files, source: "probe:test.sh --list-files" };
  };
  const bucketsTask = flagValue(argv, "--buckets");
  if (bucketsTask) {
    // ⛔ kernel sibling 必须走 resolveKernelSibling（GOAL-012 A 域 / kernel-sibling-resolution-check 的
    // P2 target-root 规则：`path.join(<root>, "plugin", "scripts", …)` 是 naive 锚点）。语义上也更对：
    // 这个 runner 进程就是从**受测检出**加载的（fan-in spawn `<worktree>/plugin/scripts/full-suite-runner.ts`），
    // 所以「kernel 自己的 scripts 目录」**就是**受测树的那个。
    const sel = resolveKernelSibling("suite-bucket-select.ts");
    if (sel === null) {
      throw new Error("plan probe: --buckets requested but suite-bucket-select.ts is unresolvable — the bucket plan is unreadable");
    }
    const selectorArgs = [...(sel.stripTypes ? ["--experimental-strip-types"] : []), sel.path];
    const nodeBin = process.execPath;
    const summary = execFileSyncBounded(
      nodeBin,
      ["--no-warnings", ...selectorArgs, "--root", root, "--task", bucketsTask, "--summary"],
      root,
    );
    const full = /full=1\b/.test(summary);
    if (full) return listAll();
    const subset = parsePlanListOrThrow(
      execFileSyncBounded(
        nodeBin,
        ["--no-warnings", ...selectorArgs, "--root", root, "--task", bucketsTask, "--paths-only"],
        root,
      ),
      root,
      `suite-bucket-select --paths-only (${bucketsTask})`,
    );
    // test.sh 自己的同一处兜底（`if [ -z "${bucket_sel_out}" ] ⇒ run_selected "$(effective_groups)"`）：
    // 选桶给出 0 个文件时**真正跑的是全量**，⛔ 计划侧不得说「计划是空的」（那样会把全量的终态全判成
    // unexpected，并把「读不懂」伪装成一个空计划）。同一条判据只写一处（硬规则 5b）。
    if (subset.length === 0) return listAll();
    return { files: subset, source: `probe:bucket(${bucketsTask})` };
  }
  return listAll();
}

/** 有界的同步 spawn（⛔ 无界同步调用会拖住 runner；探针失败必须**可区分**地退回 `error`）。 */
function execFileSyncBounded(bin: string, args: string[], cwd: string, timeoutMs = 120_000): string {
  try {
    return String(execFileSync(bin, args, { cwd, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }));
  } catch (e) {
    // stdout 可能已经有半份输出（超时被杀时）——⛔ 不返回半份（半个计划集会伪造成「缺文件」）；
    // 抛给调用方落成 error（硬规则 3b：读不懂 ≠ 空计划）。
    throw new Error(`plan probe failed (${bin} ${args.join(" ")}): ${(e as Error)?.message ?? "?"}`);
  }
}

/**
 * 解析本轮的**计划集**。三态（硬规则 3b）：
 *   - `{files, source, error:null}`   ⇒ 有计划（可能是空集——空集也是一个被读到的计划）
 *   - `{files:null, source, error}`   ⇒ **计划不可得** ⇒ 完整性维度 = 未评估（⛔ 不得读成「没有缺失」）
 */
export function resolvePlannedFiles(opts: {
  argv: string[];
  env: NodeJS.ProcessEnv;
  root: string;
  /** 显式 `--command`：调用方在用【任意命令】当套件（第三方 / 夹具）⇒ 探针的 `test.sh` 计划与它无关，
   *  ⛔ 不得拿它去判完整性（那是拿 A 的清单去校验 B 的执行）。此时计划只来自显式来源。 */
  explicitCommand?: string | null;
}): { files: string[] | null; source: string; error: string | null } {
  const explicit = explicitPlannedFiles(opts.argv, opts.env, opts.root);
  if (explicit !== null) {
    if (explicit.source.startsWith("explicit:file-unreadable")) {
      return { files: null, source: explicit.source, error: explicit.source };
    }
    return { files: explicit.files, source: explicit.source, error: null };
  }
  if (opts.explicitCommand) {
    // 计划**不可得**（这一维未评估），⛔ 不是「完整」——一个任意命令的计划集没有任何生产者。
    return { files: null, source: "explicit-command(no-plan)", error: null };
  }
  try {
    const probed = probePlannedFiles(opts.root, opts.argv);
    if (probed.files.length === 0) {
      // 探针跑通了却一个文件都没给出 ⇒ 它说不出计划（硬规则 3b：⛔ 不得把「读不懂」落成空计划）。
      return { files: null, source: probed.source, error: `plan probe returned an empty file list (${probed.source})` };
    }
    return { files: probed.files, source: probed.source, error: null };
  } catch (e) {
    return { files: null, source: "probe-failed", error: (e as Error)?.message ?? String(e) };
  }
}

/**
 * 终态集：从裸 `__PERFILE__` 行里取路径（⛔ 不走 parsePerFileLines——它按 `duration>0` 过滤，而被 OOM/
 * 信号杀死的文件可能**根本没产出**行，我们这里要的是**有没有行**这件事本身）。
 */
export function terminalFileSet(perFileLines: Iterable<string>, root: string): Set<string> {
  const out = new Set<string>();
  for (const line of perFileLines) {
    const m = /^__PERFILE__ duration_ms=([0-9.]+) (\S+) passed=(true|false)/.exec(String(line).trim());
    if (m) out.add(relTestPath(m[2], root));
  }
  return out;
}

/**
 * 「**跑过且通过**」集：与 {@link terminalFileSet} 同一份行格式（⛔ 不各写一份正则 = 漂移），只收
 * `passed=true` 的文件。
 *
 * gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC13 — 这是判「一个
 * 恢复轮里出现的失败，是否算【更低并发下新冒出来的回归】」的**分母**。判据只在有读数的文件上成立：
 * 原轮**根本没产出终态行**的文件不在集合里（它们是「缺值」，硬规则 6 —— ⛔ 不得当作「通过」，否则一个
 * 被 OOM 杀掉、降档后才第一次跑起来的文件会被误判成「新回归」，把每一次真实恢复都挡死）。
 */
export function passedFileSet(perFileLines: Iterable<string>, root: string): Set<string> {
  const out = new Set<string>();
  for (const line of perFileLines) {
    const m = /^__PERFILE__ duration_ms=([0-9.]+) (\S+) passed=(true|false)/.exec(String(line).trim());
    if (m && m[3] === "true") out.add(relTestPath(m[2], root));
  }
  return out;
}

/** 完整性读数（纯函数）。`evaluated:false` ⇒ 计划不可得 ⇒ 这一维**未评估**（⛔ 不是「完整」）。 */
export interface PlannedCompleteness {
  evaluated: boolean;
  plannedCount: number | null;
  terminalCount: number;
  /** 有计划的文件里，没有任何终态记录的那些（排序后，便于比对与落盘）。 */
  missing: string[];
  /** 计划之外、却产出了终态记录的文件（观测项：说明计划探针与执行口径有偏差）。 */
  unexpected: string[];
}

export function computePlannedCompleteness(
  planned: string[] | null,
  terminal: Iterable<string>,
): PlannedCompleteness {
  const term = new Set(terminal);
  if (planned === null) {
    return { evaluated: false, plannedCount: null, terminalCount: term.size, missing: [], unexpected: [] };
  }
  const plan = new Set(planned);
  const missing = [...plan].filter((f) => !term.has(f)).sort();
  const unexpected = [...term].filter((f) => !plan.has(f)).sort();
  return { evaluated: true, plannedCount: plan.size, terminalCount: term.size, missing, unexpected };
}

/** 计划清单 + OOM 的**日志标记行**（runner 写、fan-in 读，前缀同源——同 SUITE-NOT-RUN 的既有做法）。
 *  ⛔ 措辞不得含 `not ok`/`AssertionError` 等失败信号词：它是溯源标记，不是一条测试失败。 */
export const SUITE_LOG_INCOMPLETE_PREFIX = "[full-suite-runner] SUITE-INCOMPLETE";
/** 恒定的完整性读数行前缀（绿轮也写）：`planned=<N|unknown> terminal=<T> missing=<k> …`。与
 *  SUITE-INCOMPLETE 同族，⛔ 都不是失败信号行（见 worker-fan-in.ts 的噪声过滤）。 */
export const SUITE_LOG_PLAN_PREFIX = "[full-suite-runner] SUITE-PLAN";

export interface SuiteIncompleteMarker {
  reason: "incomplete" | "oom-killed";
  planned: number | null;
  terminal: number;
  missing: number;
  oomKill: number | "unknown";
  files: string[];
}

/** 组装标记行（有界：文件清单最多 40 条，与 recordSuiteNotRun 的 300 字同一条纪律）。 */
export function formatSuiteIncompleteMarker(m: SuiteIncompleteMarker): string {
  const files = m.files.slice(0, 40).join(",");
  return (
    `${SUITE_LOG_INCOMPLETE_PREFIX} reason=${m.reason} planned=${m.planned ?? "unknown"} terminal=${m.terminal}` +
    ` missing=${m.missing} oomKill=${m.oomKill} files=${files}${m.files.length > 40 ? `,...(+${m.files.length - 40})` : ""}`
  );
}

// ── suite log 溯源标记（gap-fan-in-suite-refusal-reports-as-suite-red AC1/AC3）──────────────────────
// 病：fan-in 的 suite log（`--log-file`）此前【只】capture 子进程 stdout，而生产 runner 的一切诊断
// 都走 stderr（suite-driver.ts 只 tee stdout）⇒ 一条「未跑就返回」的拒绝分支留下 0 字节日志。0 字节
// 与「跑了且真红但输出恰好为空」在【体积】上同形，且下游 reason 回退成裸 `suite red`（硬规则 3b：
// 读不懂/没跑 ⇒ 与「跑了且失败」同形；硬规则 4b：日志体积是代理量）。
// 两个标记把「本轮到底跑没跑」变成日志里的结构化事实（⛔ 不靠推断、不靠 stderr 的措辞）：
//   SUITE-RUN-START  在 log 流建立后【立刻】写入 ⇒ 本轮确实进了 suite 执行段（:2556 之后）。
//   SUITE-NOT-RUN    每条「未跑就返回」的分支写一行（含 branch 名与原因）⇒ 本轮【明知】没跑。
// ⇒ 0 字节从此有确定含义：「runner 连这两个写入点都没到」（进程没起来 / 启动即死），⛔ 不再是「拒绝」
//   的代理量（AC3：结构量替代代理量）。两个标记的唯一真相源在此；worker-driver.ts 的归因 import 同一
//   批常量（⛔ 不各写一份前缀 = 漂移，硬规则 5b）。
export const SUITE_LOG_NOT_RUN_PREFIX = "[full-suite-runner] SUITE-NOT-RUN";
export const SUITE_LOG_RUN_START_PREFIX = "[full-suite-runner] SUITE-RUN-START";

/** 向 suite log 追加一行溯源标记（append，⛔ 不截断调用方已写的内容）。best-effort：日志是证据面，
 *  ⛔ 不是判据面——写失败不得改变退出码（观测不得改变被观测行为）。 */
export function appendSuiteLogMarker(logFile: string, line: string): void {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, `${line}\n`, "utf8");
  } catch {
    /* best-effort */
  }
}

/** AC1：runner 在 suite 启动前返回时，向 suite log 写一行【可读、含分支名与原因】的标记。
 *  `branch` 是稳定的机器可读名（worker-driver 的归因据此指名「未运行（拒绝）+ 哪条分支」，AC2）。
 *  ⛔ 措辞不得含 FAIL/AssertionError/exit=<n> 等失败信号词：它是溯源标记，不是一条测试失败。 */
export function recordSuiteNotRun(logFile: string, branch: string, detail: string): void {
  // 一行、可读、有界：detail 可能是一整块多行诊断（资源闸的完整输出 ~30 行）——压平 + 截断，⛔ 不让
  // 一个「标记行」变成 4KB 的单行（可读性正是这条标记存在的理由）。
  const flat = String(detail ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  appendSuiteLogMarker(
    logFile,
    `${SUITE_LOG_NOT_RUN_PREFIX} branch=${branch} ts=${new Date().toISOString()} reason=${JSON.stringify(flat)} — no test was executed by this round`,
  );
}

// ── suite-end leaked-process sweep ───────────────────────────────────────────────────────────────────
// gap-test-spawned-resident-drivers-outlive-their-suite-no-process-group-reaping.
// Measured 2026-10-14: a TEST-spawned resident driver (a fixture `promotion-driver.ts --interval 25`)
// kept a whole suite alive for 18 hours — its `node --test` parent and the runner never exited because
// a live descendant held the stdio pipes, and the driver itself was invisible to the worktree-cwd
// reaper (its task had landed `done` and the worktree was gone). The suite's own result could not
// reflect the hang, because the fan-in had already moved on.
//
// The backstop below is the runner-side half of the fix (the test-side half is
// `plugin/test/helpers/spawn-kernel-process.mjs`): after the DIRECT suite child exits, enumerate every
// survivor still in the suite's OWN process group, kill the group, and record what was there. A round
// that leaked is NOT green — it is `not-evaluated: leaked-processes (n)`.
//
// WHY THE PROCESS GROUP (and deliberately NOT the cgroup): the suite child is spawned `detached`, so
// it leads a group that can only contain ITS descendants — killing `-pgid` can never reach a
// production process (the task's "do not touch production drivers" constraint). A cgroup fallback was
// rejected: without a real `systemd-run --scope`, resolving "the suite's cgroup" returns the RUNNER'S
// OWN cgroup (the user session's), whose sweep would signal unrelated processes on the host.
export interface LeakedProcess {
  pid: number;
  ppid: number;
  pgid: number;
  /** ISO start time from `/proc/<pid>/stat`; null when unreadable — never a fabricated value. */
  startedAt: string | null;
  cmdline: string;
  cwd: string | null;
}

/** Linger after the direct child's `exit` before sweeping, so a normally-closing child's pipes drain
 *  and `close` still wins the race in the (overwhelmingly common) no-leak case — zero added latency. */
export const LEAK_SWEEP_LINGER_MS = Number(process.env.QUAY_TEST_LEAK_SWEEP_LINGER_MS ?? 250);
/** Bound on the post-sweep wait for `close`: a leaked pipe holder can no longer hang the round. */
export const LEAK_SWEEP_CLOSE_BOUND_MS = Number(process.env.QUAY_TEST_LEAK_SWEEP_CLOSE_BOUND_MS ?? 5000);
/** Bounded TERM→KILL grace for the leaked group (the Plan's "killed by group, bounded wait, KILL"). */
export const LEAK_SWEEP_TERM_GRACE_MS = 1000;

const leakSweepDelay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Read ONE `/proc/<pid>` record. Field indices are into the post-`comm` remainder: field 3 (state) is
 *  index 0, so ppid (field 4) is index 1 and pgrp (field 5) is index 2. */
function readProcRecord(pid: number): LeakedProcess | null {
  let stat: string;
  try {
    stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch {
    return null; // raced to gone
  }
  const close = stat.lastIndexOf(")");
  if (close < 0) return null;
  const rest = stat.slice(close + 2).split(" ");
  const ppid = Number(rest[1]);
  const pgid = Number(rest[2]);
  if (!Number.isInteger(ppid) || !Number.isInteger(pgid)) return null;
  let cmdline = "";
  try {
    cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
  } catch { /* unreadable ⇒ empty, not fabricated */ }
  let cwd: string | null = null;
  try {
    cwd = fs.readlinkSync(`/proc/${pid}/cwd`);
  } catch {
    cwd = null; // e.g. a deleted cwd — exactly the leak's own signature
  }
  return { pid, ppid, pgid, startedAt: readProcessStartIso(pid), cmdline, cwd };
}

/** Process start time as ISO, from `/proc/<pid>/stat` (the ONE derivation lives in driver-runtime.ts —
 *  ⛔ no second implementation, and no `ps` subprocess on this hot path). An unreadable reading is
 *  null (缺值 = 未查), never a 0. */
function readProcessStartIso(pid: number): string | null {
  const ms = procStartTimeMs(pid);
  return ms === null ? null : new Date(ms).toISOString();
}

/** Every live process in the group `pgid`, excluding the runner itself and `exclude`. */
export function listProcessGroupMembers(pgid: number, exclude: ReadonlySet<number> = new Set()): LeakedProcess[] {
  const out: LeakedProcess[] = [];
  if (!Number.isInteger(pgid) || pgid <= 1) return out;
  let entries: string[];
  try {
    entries = fs.readdirSync("/proc");
  } catch {
    return out;
  }
  for (const name of entries) {
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    if (pid === process.pid || exclude.has(pid)) continue;
    const rec = readProcRecord(pid);
    if (rec && rec.pgid === pgid) out.push(rec);
  }
  return out;
}

export interface LeakSweepResult {
  leaked: LeakedProcess[];
  /** True iff the group was emptied within the bounds. false is the falsifiable "it survived" reading. */
  reaped: boolean;
}

/**
 * Enumerate the suite's own process group, TERM it, wait a bounded grace, KILL it, and report what was
 * there. Called ONLY with the suite child's pgid (a group we created) — this never signals anything
 * outside the round's own descendants.
 */
export async function reapLeakedSuiteProcesses(
  pgid: number,
  opts: { termGraceMs?: number } = {},
): Promise<LeakSweepResult> {
  const leaked = listProcessGroupMembers(pgid);
  if (leaked.length === 0) return { leaked: [], reaped: true };
  const termGraceMs = opts.termGraceMs ?? LEAK_SWEEP_TERM_GRACE_MS;
  try { process.kill(-pgid, "SIGTERM"); } catch { /* raced to gone */ }
  const deadline = Date.now() + termGraceMs;
  while (Date.now() < deadline && listProcessGroupMembers(pgid).length > 0) await leakSweepDelay(25);
  if (listProcessGroupMembers(pgid).length > 0) {
    try { process.kill(-pgid, "SIGKILL"); } catch { /* raced to gone */ }
    const killDeadline = Date.now() + 2000;
    while (Date.now() < killDeadline && listProcessGroupMembers(pgid).length > 0) await leakSweepDelay(25);
  }
  return { leaked, reaped: listProcessGroupMembers(pgid).length === 0 };
}

// ── suite child provider-HOME isolation (task gap-suite-child-provider-home-isolation) ─────────────
//
// THE DEFECT THIS CLOSES (measured 2026-12-13): `suiteEnv` was `{ ...process.env, ... }` with no
// HOME override, so every provider CLI a target repo's tests spawn resolved its CONFIG ROOT from the
// OPERATOR's real home (`~/.codex`, `~/.claude`) while its cwd/tmp lived under the run's temp root.
// Reading the live Cloudpit index: 709 `/var/tmp/quay-suite-tmp-*` projects and 234 `gate-project`
// sessions — i.e. suite runs wrote provider transcripts into the operator's home, and every cleanup
// was undone by the next round. A test-fixture temp dir is not an isolation boundary for a config
// root resolved from `$HOME`.
//
// THE MECHANISM: each round gets `<run namespace>/home/`, and `suiteEnv` points HOME, CODEX_HOME,
// CLAUDE_CONFIG_DIR and the XDG base dirs INTO it. Credentials/config are SEEDED read-only from the
// operator home (copy, mode 0600, sources never mutated) so a provider that genuinely needs auth
// still works, while everything it WRITES (sessions/projects/config caches) lands in the per-run
// namespace and is reclaimed with it.
//
// QUAY_SUITE_HOME_MODE:
//   isolated (default) — suite children see the per-run isolated home; creation/seeding failure is
//                        FAIL-CLOSED (state=red reason=aborted, named reason) — never a silent
//                        fallback to the ambient HOME (硬规则 3b: "isolation failed" must not be
//                        indistinguishable from "isolation is on").
//   inherit            — explicit ESCAPE HATCH: keep the pre-fix behavior (children inherit the
//                        operator's HOME/CODEX_HOME/CLAUDE_CONFIG_DIR). For diagnosis, or for the
//                        rare test that genuinely needs the real home. Logged every round so the
//                        bypass is visible in the round's own output.
export type SuiteHomeMode = "isolated" | "inherit";

/** Parse `QUAY_SUITE_HOME_MODE`. Unknown values are ERRORS (not "default") — a typo must not
 *  silently mean either arm. */
export function resolveSuiteHomeMode(raw: string | undefined = process.env.QUAY_SUITE_HOME_MODE): SuiteHomeMode {
  const value = (raw ?? "").trim();
  if (value === "" || value === "isolated") return "isolated";
  if (value === "inherit") return "inherit";
  throw new Error(
    `QUAY_SUITE_HOME_MODE=${JSON.stringify(raw)} is not a known mode (expected "isolated" (default) or "inherit")`,
  );
}

// ── suite provider-HOME POLICY: explicit workspace scopes (gap-suite-home-policy-worktree-scope) ──
//
// WHY THE MODE ALONE IS NOT ENOUGH. `gap-suite-child-provider-home-isolation` shipped ONE global
// switch, so a suite that genuinely needs the operator's real home (browser caches, fleet fixtures,
// provider auth) forced `inherit` for EVERY workspace on the host. The practical carrier became a
// per-host file `$XDG_CONFIG_HOME/quay/suite-home-mode` (default `$HOME/.config/quay/suite-home-mode`)
// with `<mode> [<workspace-root>]` lines, plus a hotfix patched into the 0.36.0 INSTALLED dist. That
// hotfix is not shippable (an upgrade overwrites it) and it answered three questions wrong:
//   (a) an UNSCOPED `inherit` line applied globally — one typo disabled isolation host-wide;
//   (b) matching was raw `path.resolve()` string equality, so a symlink alias never matched;
//   (c) it compared the supplied --root only, so a rule naming the PRIMARY checkout missed every
//       LINKED task worktree — precisely the tree the fan-in suite runs in.
//
// THE POLICY IMPLEMENTED HERE (single source: the fan-in consumer imports it, ⛔ no second copy).
// Specificity, highest first:
//   4. explicit environment override — `QUAY_SUITE_HOME_MODE` (optionally narrowed by
//      `QUAY_SUITE_HOME_SCOPE`; outside that scope the override does NOT apply).
//   3. exact worktree scope  — a scoped rule naming the supplied root, when git has PROVEN that root
//                              is a linked worktree.
//   2. exact workspace scope — a scoped rule naming the supplied root, or (for a validated linked
//                              worktree) naming its SOURCE workspace = the primary checkout derived
//                              from git's common dir.
//   0. global default — `isolated`. An unscoped `isolated` line says the same thing.
// An `inherit` WITHOUT a scope is REJECTED and recorded, never applied.
// Canonicalization is best-effort realpath; when realpath cannot answer, matching falls back to
// normalized `path.resolve` equality. ⛔ Never a prefix/parent match.
// Fail-closed widening: a non-Git root, a bare repository, a failed `rev-parse`, a missing/invalid
// common dir, or `show-toplevel != supplied root` match ONLY the supplied root — a parent workspace
// is never inferred from an unvalidated path.

/** Where the effective mode came from. ENUMERATED (硬规则 3): "no rule matched", "the carrier could
 *  not be read", and "a rule matched" must not share a value. */
export type SuiteHomePolicyReason =
  | "explicit-env"
  | "explicit-env-scope"
  | "worktree-scope"
  | "workspace-scope"
  | "source-workspace-scope"
  | "default";

/** A rule line that was parsed but NOT applied (or not parsed at all) — never silently dropped. */
export interface SuiteHomePolicyRejection {
  line: string;
  reason: string;
}

export interface SuiteHomePolicy {
  mode: SuiteHomeMode;
  reason: SuiteHomePolicyReason;
  /** Canonical supplied root (best-effort realpath, else normalized absolute). */
  root: string;
  /** Canonical primary checkout when `root` is a VALIDATED linked worktree; null otherwise. */
  sourceWorkspace: string | null;
  /** The DECLARED scope that decided this policy, verbatim; null for the env-global/default arms. */
  scope: string | null;
  /** The policy carrier that was read (or attempted) — `absent` and `unreadable` stay distinct. */
  config: { path: string; state: "read" | "absent" | "unreadable" };
  /** Rule lines that did NOT decide the policy, each with why. */
  rejected: SuiteHomePolicyRejection[];
}

/** A git read seam. Production always uses the real `git` binary; tests may inject an unreadable one
 *  to exercise a corrupted-installation fallback that cannot be built on disk. */
export type SuiteHomeGitReader = (root: string, args: string[]) => { ok: boolean; stdout: string };

/** How `root` relates to a git workspace — every "cannot tell" stays a NAMED value. */
export type SuiteHomeWorkspaceProbe =
  | "validated-linked-worktree"
  | "not-a-linked-worktree"
  | "not-git"
  | "bare-repository"
  | "rev-parse-failed"
  | "common-dir-missing"
  | "toplevel-mismatch";

export interface SuiteHomeWorkspaceIdentity {
  root: string;
  sourceWorkspace: string | null;
  linked: boolean;
  probe: SuiteHomeWorkspaceProbe;
}

const GIT_READ_TIMEOUT_MS = 10_000;

/** The production git reader. A non-zero exit is `ok:false` (⛔ never an exception the caller must
 *  remember to catch); stderr is discarded so a corrupted repo cannot pollute the round log. */
function readGitDefault(root: string, args: string[]): { ok: boolean; stdout: string } {
  const r = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    timeout: GIT_READ_TIMEOUT_MS,
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (r.error || r.status !== 0) return { ok: false, stdout: "" };
  return { ok: true, stdout: (r.stdout ?? "").trim() };
}

/** Best-effort canonical spelling of a path: realpath when the filesystem can answer, else the
 *  normalized absolute path. ⛔ Never throws — an unresolvable spelling is still comparable. */
export function canonicalSuiteHomePath(p: string): string {
  const abs = path.resolve(p);
  try {
    const real = fs.realpathSync.native ? fs.realpathSync.native(abs) : fs.realpathSync(abs);
    return real.length > 1 && real.endsWith(path.sep) ? real.slice(0, -1) : real;
  } catch {
    return abs.length > 1 && abs.endsWith(path.sep) ? abs.slice(0, -1) : abs;
  }
}

/**
 * Resolve what workspace `root` belongs to. The SOURCE workspace (the primary checkout a linked
 * worktree was cut from) is returned ONLY when every link of the chain validates:
 * `--is-inside-work-tree=true`, `--is-bare-repository=false`, `--show-toplevel` canonicalizes to
 * `root`, `--git-common-dir` resolves to an existing directory whose parent is itself a readable
 * work tree at the same path. Any broken link ⇒ `sourceWorkspace:null` (match only `root`).
 */
export function resolveSuiteHomeWorkspace(
  root: string,
  readGit: SuiteHomeGitReader = readGitDefault,
): SuiteHomeWorkspaceIdentity {
  const canonicalRoot = canonicalSuiteHomePath(root);
  const base = { root: canonicalRoot, sourceWorkspace: null, linked: false };

  const inside = readGit(root, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok || inside.stdout !== "true") {
    // A BARE repository answers `--is-inside-work-tree` with `false` (exit 0) — keep it distinct
    // from "not git at all" (硬规则 3b).
    const bare = readGit(root, ["rev-parse", "--is-bare-repository"]);
    if (bare.ok && bare.stdout === "true") return { ...base, probe: "bare-repository" };
    // A root that CARRIES its own `.git` entry but has no readable repository is a CORRUPT repo,
    // not a non-Git directory — the two must not collapse into one reading.
    if (!inside.ok && fs.existsSync(path.join(root, ".git"))) return { ...base, probe: "rev-parse-failed" };
    return { ...base, probe: "not-git" };
  }

  const top = readGit(root, ["rev-parse", "--show-toplevel"]);
  if (!top.ok || top.stdout === "") return { ...base, probe: "rev-parse-failed" };
  // AC4: a root that is a SUBDIRECTORY of a repo must not be widened to the repo top level.
  if (canonicalSuiteHomePath(top.stdout) !== canonicalRoot) return { ...base, probe: "toplevel-mismatch" };

  const bare = readGit(root, ["rev-parse", "--is-bare-repository"]);
  if (!bare.ok) return { ...base, probe: "rev-parse-failed" };
  if (bare.stdout === "true") return { ...base, probe: "bare-repository" };

  const common = readGit(root, ["rev-parse", "--git-common-dir"]);
  if (!common.ok || common.stdout === "") return { ...base, probe: "rev-parse-failed" };
  const commonAbs = path.isAbsolute(common.stdout) ? common.stdout : path.resolve(root, common.stdout);
  let commonDir: string;
  try {
    commonDir = fs.realpathSync.native ? fs.realpathSync.native(commonAbs) : fs.realpathSync(commonAbs);
    if (!fs.statSync(commonDir).isDirectory()) return { ...base, probe: "common-dir-missing" };
  } catch {
    return { ...base, probe: "common-dir-missing" };
  }

  const candidate = path.dirname(commonDir);
  if (candidate === commonDir || candidate === path.parse(commonDir).root) {
    return { ...base, probe: "common-dir-missing" };
  }
  const canonicalCandidate = canonicalSuiteHomePath(candidate);
  // The candidate must ITSELF be a readable work tree at that exact path — else the common dir's
  // parent is a lucky directory name, not a workspace.
  const candidateTop = readGit(candidate, ["rev-parse", "--show-toplevel"]);
  if (!candidateTop.ok || canonicalSuiteHomePath(candidateTop.stdout) !== canonicalCandidate) {
    return { ...base, probe: "common-dir-missing" };
  }
  // The primary checkout is not a "source" of itself.
  if (canonicalCandidate === canonicalRoot) return { ...base, probe: "not-a-linked-worktree" };

  return { root: canonicalRoot, sourceWorkspace: canonicalCandidate, linked: true, probe: "validated-linked-worktree" };
}

const SCOPE_WORKTREE = 3;
const SCOPE_WORKSPACE = 2;

/** How specifically a DECLARED scope names this root; null = it does not name it at all. */
function scopeSpecificity(scope: string, id: SuiteHomeWorkspaceIdentity): number | null {
  const canonical = canonicalSuiteHomePath(scope);
  // Exact worktree: git PROVED the supplied root is a linked worktree and the rule names it.
  if (id.linked && canonical === id.root) return SCOPE_WORKTREE;
  // Exact workspace: the supplied root itself. Matching itself never widens scope, so this arm is
  // available even on a non-Git root (AC4).
  if (canonical === id.root) return SCOPE_WORKSPACE;
  // Source workspace: only reachable when the git chain above validated (`linked`).
  if (id.sourceWorkspace !== null && canonical === id.sourceWorkspace) return SCOPE_WORKSPACE;
  return null;
}

interface SuiteHomePolicyRule {
  mode: SuiteHomeMode;
  scope: string | null;
  line: string;
}

/** The operator's policy carrier path: `$XDG_CONFIG_HOME/quay/suite-home-mode`, defaulting to
 *  `$HOME/.config/quay/suite-home-mode` (the 0.36.0 hotfix's path — the carrier is compatible). */
export function defaultSuiteHomePolicyFile(env: NodeJS.ProcessEnv = process.env): string {
  const xdg = (env.XDG_CONFIG_HOME ?? "").trim();
  const base = xdg !== "" ? xdg : path.join(env.HOME ?? "", ".config");
  return path.join(base, "quay", "suite-home-mode");
}

function readSuiteHomePolicyFile(
  file: string,
  rejected: SuiteHomePolicyRejection[],
): { config: SuiteHomePolicy["config"]; rules: SuiteHomePolicyRule[] } {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    // No carrier is a normal state (isolation is the default); an UNREADABLE carrier is not the
    // same state and is recorded, but it still falls back to the safe default.
    if (code === "ENOENT") return { config: { path: file, state: "absent" }, rules: [] };
    rejected.push({ line: file, reason: `policy carrier unreadable (${code ?? "error"}) — falling back to the isolated default` });
    return { config: { path: file, state: "unreadable" }, rules: [] };
  }
  const rules: SuiteHomePolicyRule[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const [modeRaw, ...scopeParts] = line.split(/\s+/);
    if (modeRaw !== "isolated" && modeRaw !== "inherit") {
      rejected.push({ line, reason: `unknown mode ${JSON.stringify(modeRaw)} (expected "isolated" or "inherit")` });
      continue;
    }
    const scope = scopeParts.join(" ").trim();
    if (scope === "") {
      // A global `inherit` is the typo this policy exists to stop: without a workspace it would
      // disable provider-HOME isolation for every suite on the host.
      if (modeRaw === "inherit") {
        rejected.push({
          line,
          reason: "unscoped inherit is not a global switch — a workspace scope is REQUIRED (isolation stays the default)",
        });
        continue;
      }
      rules.push({ mode: "isolated", scope: null, line });
      continue;
    }
    rules.push({ mode: modeRaw, scope, line });
  }
  return { config: { path: file, state: "read" }, rules };
}

export interface SuiteHomePolicyOptions {
  /** The workspace whose suite is about to run (the runner's --root; the fan-in's task worktree). */
  root: string;
  env?: NodeJS.ProcessEnv;
  /** Policy carrier override (defaults to `defaultSuiteHomePolicyFile(env)`). */
  configFile?: string;
  /** Git read seam (tests only; production uses the real `git`). */
  readGit?: SuiteHomeGitReader;
}

/**
 * THE single resolver for the suite provider-HOME mode. Both produced consumers call THIS function:
 * `full-suite-runner.ts`'s run() and `worker-fan-in.ts`'s rerun arms (which the worker-driver bundle
 * inlines). A second hand-maintained copy would be a second answer.
 */
export function resolveSuiteHomePolicy(opts: SuiteHomePolicyOptions): SuiteHomePolicy {
  const env = opts.env ?? process.env;
  const id = resolveSuiteHomeWorkspace(opts.root, opts.readGit ?? readGitDefault);
  const configPath = opts.configFile ?? defaultSuiteHomePolicyFile(env);
  const rejected: SuiteHomePolicyRejection[] = [];
  const file = readSuiteHomePolicyFile(configPath, rejected);
  const withMode = (mode: SuiteHomeMode, reason: SuiteHomePolicyReason, scope: string | null): SuiteHomePolicy => ({
    mode,
    reason,
    root: id.root,
    sourceWorkspace: id.sourceWorkspace,
    scope,
    config: file.config,
    rejected,
  });

  // 4 — explicit environment override. `QUAY_SUITE_HOME_MODE` alone is the documented global escape
  // hatch (pre-existing behavior kept verbatim: the prior task's AC2 pins it); with
  // `QUAY_SUITE_HOME_SCOPE` it must NOT broaden beyond the workspace it names.
  const rawMode = (env.QUAY_SUITE_HOME_MODE ?? "").trim();
  if (rawMode !== "") {
    const mode = resolveSuiteHomeMode(rawMode);
    const envScope = (env.QUAY_SUITE_HOME_SCOPE ?? "").trim();
    if (envScope === "") return withMode(mode, "explicit-env", null);
    if (scopeSpecificity(envScope, id) !== null) return withMode(mode, "explicit-env-scope", envScope);
    rejected.push({
      line: `QUAY_SUITE_HOME_MODE=${rawMode} QUAY_SUITE_HOME_SCOPE=${envScope}`,
      reason: `env scope does not name this root (${id.root}) — the override does not apply outside the declared workspace`,
    });
  }

  // 3/2 — declared rules. Highest specificity wins; an EQUAL specificity is resolved by the LAST
  // declaration (a later line overrides an earlier one for the same workspace).
  let best: { rule: SuiteHomePolicyRule; specificity: number } | null = null;
  for (const rule of file.rules) {
    if (rule.scope === null) continue; // global isolated == the default, resolved below
    const specificity = scopeSpecificity(rule.scope, id);
    if (specificity === null) continue;
    if (best === null || specificity >= best.specificity) best = { rule, specificity };
  }
  if (best !== null) {
    const canonicalScope = canonicalSuiteHomePath(best.rule.scope);
    const reason: SuiteHomePolicyReason =
      best.specificity === SCOPE_WORKTREE
        ? "worktree-scope"
        : canonicalScope === id.root
          ? "workspace-scope"
          : "source-workspace-scope";
    return withMode(best.rule.mode, reason, best.rule.scope);
  }

  // 0 — the global default. A carrier that could not be read lands here too, with `config.state`
  // saying so (⛔ "cannot evaluate" must not read as "a rule said isolated").
  return withMode("isolated", "default", null);
}

/** ONE line of structured output naming the selected scope and effective mode — the reading the DoD
 *  and the round log quote. JSON on one line so it can be grepped without a TUI. */
export function formatSuiteHomePolicyLine(policy: SuiteHomePolicy): string {
  return `suite-home-policy ${JSON.stringify({
    mode: policy.mode,
    reason: policy.reason,
    scope: policy.scope,
    root: policy.root,
    sourceWorkspace: policy.sourceWorkspace,
    config: policy.config,
    rejected: policy.rejected,
  })}`;
}

/**
 * The credential/config files seeded from the operator home into the isolated one. Deliberately a
 * MINIMAL allowlist: auth/config only. ⛔ `sessions/`, `projects/`, `history`, and caches are NOT
 * copied — copying the transcript history back in would defeat the isolation this exists for.
 * Relative to `$HOME`; absent sources are skipped (a provider that is not installed needs none).
 */
export const SUITE_HOME_SEED_FILES: readonly string[] = [
  ".codex/auth.json",
  ".claude/.credentials.json",
  ".claude/settings.json",
  ".claude.json",
];

/** Directories created inside the isolated home so every provider/XDG root named in the child env
 *  exists before the suite starts (a provider that only reads a path should not have to create it). */
const SUITE_HOME_DIRS: readonly string[] = [".config", ".local/share", ".local/state", ".cache", ".codex", ".claude"];

export interface SuiteHomeProvision {
  /** Absolute path of the isolated home. */
  home: string;
  /** Seeded files (relative to home), copied from the operator home. */
  copied: string[];
  /** Allowlisted files the operator home did not carry. */
  absent: string[];
}

/**
 * Create `homeDir` and seed the allowlisted credential/config subset from `sourceHome`.
 * Sources are opened READ-ONLY (copyFileSync) and never mutated; copies are chmod 0600 and their
 * parent dirs 0700. Throws on any filesystem failure — the caller turns that into a fail-closed
 * abort, ⛔ never into "run with the ambient HOME".
 */
export function provisionSuiteHome(homeDir: string, sourceHome: string | null): SuiteHomeProvision {
  fs.mkdirSync(homeDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(homeDir, 0o700);
  for (const rel of SUITE_HOME_DIRS) {
    const dir = path.join(homeDir, rel);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const copied: string[] = [];
  const absent: string[] = [];
  for (const rel of SUITE_HOME_SEED_FILES) {
    const src = sourceHome ? path.join(sourceHome, rel) : null;
    let stat: fs.Stats | null = null;
    if (src) {
      try {
        stat = fs.statSync(src);
      } catch {
        stat = null;
      }
    }
    if (!src || !stat || !stat.isFile()) {
      absent.push(rel);
      continue;
    }
    const dst = path.join(homeDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true, mode: 0o700 });
    fs.copyFileSync(src, dst);
    fs.chmodSync(dst, 0o600);
    copied.push(rel);
  }
  return { home: homeDir, copied, absent };
}

/** The child-env values that route provider config roots into the isolated home. ONE producer —
 *  the preload/test side must never re-derive these (a second derivation is a second answer). */
export function suiteHomeEnv(homeDir: string): Record<string, string> {
  return {
    HOME: homeDir,
    CODEX_HOME: path.join(homeDir, ".codex"),
    CLAUDE_CONFIG_DIR: path.join(homeDir, ".claude"),
    XDG_CONFIG_HOME: path.join(homeDir, ".config"),
    XDG_DATA_HOME: path.join(homeDir, ".local", "share"),
    XDG_CACHE_HOME: path.join(homeDir, ".cache"),
    XDG_STATE_HOME: path.join(homeDir, ".local", "state"),
  };
}

// ── run ─────────────────────────────────────────────────────────────────────────────────────────────

export async function run(argv: string[]): Promise<number> {
  // gap-verification-round-in-one-shot-worktree — the full suite on the MAIN checkout runs inside a
  // ONE-SHOT WORKTREE: provision a fresh detached worktree off the main HEAD, run the suite in it
  // with the tested checkout = the worktree and the state/log target = <main>/.quay (config C
  // NODE_COMPILE_CACHE reuse), then tear it down. This makes three structural defects IMPOSSIBLE
  // (the task Proposal): (a) 守卫覆盖缺口 — main-checkout edits are PHYSICALLY outside the tested
  // tree; (b) verifiedCommit 假证书 — the tested tree IS the commit and is FROZEN (no concurrent
  // writer can mutate it mid-round ⇒ treeMutatedMidRound stays false by construction); (c) 自造脏 —
  // package-lock/install rewrites hit the ephemeral worktree copy, never the main checkout.
  // Trigger: automatic when the tested checkout IS the main repo (root === REPO_ROOT — the outer
  // verification round and suite-state-trigger's retrigger spawn both resolve to it), or explicit
  // via --one-shot-worktree. A caller that already targets a worktree (a per-task worker passing
  // --root <wt>) or a hermetic temp root is never re-provisioned (guarded by !isGitWorktree + the
  // root === REPO_ROOT condition).
  let root = path.resolve(flagValue(argv, "--root") ?? REPO_ROOT);
  const mainRoot = root; // the main repo: fork source + state/log write target when one-shot
  // gap-suite-state-split-across-worktree-and-gate: the STATE/LOG write location is decoupled from
  // --root (the TESTED CHECKOUT). --state-dir is the .quay state directory the gate reads; when a
  // worktree full-suite run passes `--root <worktree> --state-dir <main-repo>/.quay`, the runner
  // writes full-suite-state.json + full-suite.log + verification-round.jsonl into the MAIN repo, so
  // the inner stop conditions + suite-state-trigger (which read only the main repo's relative
  // .quay/full-suite-state.json) see the SAME result the runner produced. Default <root>/.quay is
  // the historical single-location behavior (fully backward compatible).
  // gap-verification-round-in-one-shot-worktree AC1 — when the round runs in a one-shot worktree,
  // the state/log default is <main>/.quay (the GATE location — the worktree is torn down at the end,
  // so writing state into it would throw the signal away). An explicit --state-dir is honored verbatim.
  // AC1/AC3 — RESOLVED HERE (ahead of every pre-suite return): each "returned without running the
  // suite" branch below must leave a line in THIS suite log. Resolving it after those branches left
  // exactly the branches that matter unable to write. Depends only on mainRoot + argv (⛔ not on the
  // later one-shot `root` reassignment), so hoisting it is a pure move.
  const stateDir = path.resolve(flagValue(argv, "--state-dir") ?? path.join(mainRoot, ".quay"));
  const stateFile = path.resolve(flagValue(argv, "--state-file") ?? path.join(stateDir, "full-suite-state.json"));
  const logFile = path.resolve(flagValue(argv, "--log-file") ?? path.join(stateDir, "full-suite.log"));
  // AC3 — true once the suite log stream is open (== the runner entered the execution section). The
  // signal-abort / crash handlers below write a SUITE-NOT-RUN line ONLY while this is still false:
  // "no test was executed" must stay literally true, and after the stream opens a suite may have
  // already run part of its tests.
  let suiteLogOpened = false;
  // gap-suite-knobs-config-file-priority: config < env < CLI. Read the suite: section (the LOWEST-
  // priority default) and promote each present value into process.env ONLY where env is unset/empty
  // (env wins over config; empty-string counts as unset — the bash :- convention). CLI flags stay
  // above env (the existing --lane-count / --serial-concurrency / --lowconc-concurrency parsing is
  // untouched). A malformed suite: section throws FAIL-CLOSED here — the suite must not silently
  // degrade to env-only defaults (DIR-050 discipline, AC5). Must run BEFORE defaultLaneCount() and
  // the phase-concurrency defaults below so they read the config-promoted env.
  const suiteParams = readSuiteParams(root);
  for (const [envKey, value] of Object.entries(suiteParamsToEnv(suiteParams))) {
    const cur = process.env[envKey];
    if (cur === undefined || cur === "") process.env[envKey] = value;
  }

  const oneShot = argv.includes("--one-shot-worktree") || path.resolve(root) === REPO_ROOT;
  let oneShotWorktreePath: string | null = null;
  const explicitCommand = flagValue(argv, "--command");
  const laneCountArg = flagValue(argv, "--lane-count");
  // AC1 — effective laneCount = explicit --lane-count if given, else the nproc-derived default.
  const laneCount = laneCountArg !== undefined ? Number(laneCountArg) : defaultLaneCount();
  if (!Number.isFinite(laneCount) || laneCount < 1) {
    process.stderr.write(`full-suite-runner: invalid --lane-count '${laneCountArg}' (must be a positive integer)\n`);
    recordSuiteNotRun(logFile, "invalid-args", `invalid --lane-count '${laneCountArg}' (must be a positive integer)`);
    return 1;
  }
  // gap-suite-parallel-shard-binding — OPT-IN shard mode. 1/unset ⇒ the single scheduler, which is
  // the DEFAULT: the adjudicating A/B (docs/analysis/suite-parallel-ab.json) may only move the default
  // on a measured wall-P95 improvement ≥20% with the four guardrails and PSI unchanged. ≥2 ⇒
  // test.sh's suite-scheduler splits the selected set into that many shards, runs one child per shard
  // in parallel, and accepts the round only if the shard certificates bind the same base/candidate/
  // config and their selections partition the full set exactly (the fan-in is inside the scheduler).
  const shardsArg = flagValue(argv, "--shards");
  const shardCount = shardsArg === undefined ? 1 : Number(shardsArg);
  if (shardsArg !== undefined && (!Number.isInteger(shardCount) || shardCount < 1)) {
    process.stderr.write(`full-suite-runner: invalid --shards '${shardsArg}' (must be a positive integer; 1 = single scheduler)\n`);
    recordSuiteNotRun(logFile, "invalid-args", `invalid --shards '${shardsArg}' (must be a positive integer; 1 = single scheduler)`);
    return 1;
  }
  if (shardCount >= 2) {
    process.stderr.write(`full-suite-runner: shard mode ON — ${shardCount} shards (certificates under <root>/.quay/suite-shard-certs/)\n`);
  }

  // gap-load-sensitive-serial-phase-unbounded-growth-measure-first AC2/AC3 (measure-first): the
  // load-sensitive phase concurrency overrides. An explicit --serial-concurrency / --lowconc-
  // concurrency is passed to test.sh as QUAY_SERIAL_CONCURRENCY / QUAY_LOWCONC_CONCURRENCY so the
  // controlled experiment can run the serial phase at a higher concurrency and measure wall-clock +
  // cancelled BEFORE the default is bumped. The SERIAL default is host-read (defaultPhaseConcurrency()
  // = os.availableParallelism() ÷ (slots × concurrentPhaseCount()), gap-ac44-concurrent-phases-read-
  // host-parallelism + gap-lane-formula-ignores-phase-overlap-concurrency); the LOWCONC default is the
  // SAME host-derived value (defaultLowconcConcurrency — gap-lowconc-concurrency-restore-host-derived:
  // = serial, NOT a fixed 3). An explicit flag always wins over env/config and the default (AC2).
  const serialConcurrencyArg = parsePositiveIntArg(argv, "--serial-concurrency");
  const lowconcConcurrencyArg = parsePositiveIntArg(argv, "--lowconc-concurrency");
  if (serialConcurrencyArg === null && flagValue(argv, "--serial-concurrency") !== undefined) {
    process.stderr.write(`full-suite-runner: invalid --serial-concurrency (must be a positive integer)\n`);
    recordSuiteNotRun(logFile, "invalid-args", "invalid --serial-concurrency (must be a positive integer)");
    return 1;
  }
  if (lowconcConcurrencyArg === null && flagValue(argv, "--lowconc-concurrency") !== undefined) {
    process.stderr.write(`full-suite-runner: invalid --lowconc-concurrency (must be a positive integer)\n`);
    recordSuiteNotRun(logFile, "invalid-args", "invalid --lowconc-concurrency (must be a positive integer)");
    return 1;
  }
  // gap-suite-knobs-config-file-priority: config < env < CLI. The config value (if any) was promoted
  // into process.env above; read env here so env-wins-over-config holds, then fall back to the default
  // (serial and lowconc are both host-derived, runtime-read so they honor a config-promoted S / P).
  const serialConcurrency = serialConcurrencyArg ?? positiveIntFromEnv("QUAY_SERIAL_CONCURRENCY") ?? defaultPhaseConcurrency();
  const lowconcConcurrency = lowconcConcurrencyArg ?? positiveIntFromEnv("QUAY_LOWCONC_CONCURRENCY") ?? defaultLowconcConcurrency();
  // The phase-concurrency env the child test.sh reads. Always set explicitly so the runner is the
  // single source of truth for both phase knobs (test.sh defaults match these values by construction).
  const phaseConcurrencyEnv = {
    QUAY_SERIAL_CONCURRENCY: String(serialConcurrency),
    QUAY_LOWCONC_CONCURRENCY: String(lowconcConcurrency),
  };

  // gap-ac124-suite-bucket-production-carrier-benefit — bucket-level selection. `--buckets <task-id>`
  // runs the task's bucket subset (P-only ⇒ P, M-only ⇒ M, hub ⇒ full) via test.sh's own --buckets
  // flag, instead of the canonical full suite. The runner's ONLY job here is to hand the bucket task
  // to test.sh (which is the selection authority) and to carry the __BUCKETS__ marker into the round
  // record. An explicit --command wins over --buckets (the caller took over the command entirely).
  const bucketTaskId = flagValue(argv, "--buckets");
  const baseCommand =
    explicitCommand ??
    (bucketTaskId !== undefined ? `bash scripts/test.sh --buckets ${bucketTaskId}` : "bash scripts/test.sh");
  // AC2 — REPLACE splice: strip any existing --test-concurrency (both spellings) and splice the
  // effective laneCount as the ONLY concurrency flag. Arbitrary non-concurrency commands (a fake
  // suite, --fail-fast-check) are left untouched — their concurrency is their own business.
  const command =
    explicitCommand === undefined || isConcurrencyRelevantCommand(baseCommand)
      ? spliceConcurrency(baseCommand, laneCount)
      : baseCommand;

  // gap-runner-spawn-single-flight AC1 — SPAWN-LAYER single-flight: refuse to start when a runner is
  // already in flight (state=running + live pid). The resource gate below checks host capacity and
  // telemetry but does not know "another suite is already running". Two concurrent runners both pass
  // the capacity gate, both write state=running (last-write-wins clobber), and both spawn — the round
  // 129/131/132 retrigger storm. This check MUST be before the gate AND before any worktree
  // provisioning: refusing here costs nothing (no fork, no worktree). Lightweight controls
  // (--fail-fast-check/--static-check-check/--wait-check) skip it, matching the gate's skip.
  const skipInFlight =
    process.env.QUAY_TEST_SKIP_RESOURCE_GATE === "1" ||
    argv.includes("--fail-fast-check") ||
    argv.includes("--static-check-check") ||
    argv.includes("--wait-check");
  if (!skipInFlight) {
    let cur: TriggerSuiteState | null = null;
    try { cur = JSON.parse(fs.readFileSync(stateFile, "utf8")) as TriggerSuiteState; } catch { cur = null; }
    if (cur && isRunnerInFlight(cur)) {
      process.stderr.write(
        `full-suite-runner: another runner is already in flight (state=${cur.state}, pid=${cur.pid}) — refusing to start (single-flight; round 131/132 storm). Re-run after it finishes.\n`
      );
      // AC1 — the REFUSAL must be readable in the suite log itself, not only on a stderr that
      // suite-driver.ts discards. Without this the round's log is 0 bytes and downstream cannot tell
      // "did not run (refused)" from "ran and failed" (bare `suite red`).
      recordSuiteNotRun(
        logFile,
        "single-flight-refusal",
        `another runner is already in flight (state=${cur.state}, pid=${cur.pid}); re-run after it finishes`,
      );
      return 1;
    }
  }

  // AC3 — the host-capacity gate MUST be consulted BEFORE the suite starts (state=running is written
  // AFTER the gate, so a WAIT leaves the previous state — running/green — untouched). Its caller-cgroup
  // readings are telemetry only; the bounded suite scope is created after admission, so its future PSI
  // cannot be sampled here. The applied scope limits and scope unit are recorded with the suite round.
  // --fail-fast-check
  // / --wait-check are lightweight hermetic controls, not heavy ops — they skip the gate.
  const skipGate =
    process.env.QUAY_TEST_SKIP_RESOURCE_GATE === "1" ||
    argv.includes("--fail-fast-check") ||
    argv.includes("--static-check-check") ||
    argv.includes("--wait-check");
  let resourceGateReport: Record<string, unknown> | null = null;
  if (!skipGate) {
    const gate = checkResourceGate(root);
    resourceGateReport = gate.report;
    // The gate is invoked with `--json`, so its OWN stdout already IS the serialized report — persist
    // that text instead of re-serializing the parsed object. ⛔ Not cosmetic: a code-position
    // `JSON.stringify(` here would enrol this file in the stdout-pipe-exit ratchet
    // (plugin/test/stdout-pipe-exit-guard.test.mjs) for a payload that is written to a LOG FILE and
    // never to stdout — a false positive the ratchet cannot distinguish, and its baseline may never
    // be raised. Flatten to ONE bounded line (the report is one JSON object; a 4KB single line is
    // exactly what the sibling markers avoid).
    const gateReportLine =
      gate.output.split("\n").map((line) => line.trim()).filter(Boolean).join(" ") || "(no report)";
    const gateReason = String(gate.report?.reason ?? "resource gate report was unreadable");
    if (!gate.ok) {
      process.stderr.write(
        `full-suite-runner: resource gate says WAIT — NOT starting (state untouched; re-tick when the gate reports GO)\n${gate.output}\n`
      );
      appendSuiteLogMarker(logFile, `# RESOURCE-GATE-REPORT ${gateReportLine}`);
      recordSuiteNotRun(logFile, "resource-gate-wait", `resource gate says WAIT — ${gateReason}`);
      return 1;
    }
    process.stderr.write(`full-suite-runner: resource gate says GO — starting\n${gate.output}\n`);
  }

  const startedAt = new Date().toISOString();
  // gap-worktree-scoped-runs-consume-resources-but-produce-no-signal AC1: tag every state with the
  // producing checkout's scope so waiters can distinguish a worktree-origin suite (deferrable — its
  // completion updates nothing anyone waits on) from the main-repo suite (the signal being waited for).
  const scope = isGitWorktree(root) ? ("worktree" as const) : ("main" as const);
  // gap-runner-field-hardcoded-outer-not-measurement — `runner` 真实反映层身份（不再恒写 "outer"，
  // 硬规则 4：恒取假的量不是测量）。显式 --runner 旗标优先（对齐 pre-verified-round-record.ts）；
  // 否则从 scope 的同一来源派生（不新造判定逻辑）：worktree 内跑 ⇒ inner（fan-in/内层），
  // 主检出跑 ⇒ outer（外层/人要求的一次性轮）。两个载体（state + verification-round）共用 base.runner，
  // 从此不再各说各话。
  const runnerArg = flagValue(argv, "--runner");
  let runner: "outer" | "inner";
  if (runnerArg !== undefined) {
    if (runnerArg !== "outer" && runnerArg !== "inner") {
      process.stderr.write(
        `full-suite-runner: invalid --runner '${runnerArg}' (must be 'outer' or 'inner')\n`,
      );
      recordSuiteNotRun(logFile, "invalid-args", `invalid --runner '${runnerArg}' (must be 'outer' or 'inner')`);
      return 1;
    }
    runner = runnerArg;
  } else {
    runner = scope === "worktree" ? "inner" : "outer";
  }
  // gap-merge-green-snapshot-verified-commit-livelock AC2 — record the TESTED COMMIT ONCE at run
  // start (the integration tip the green is about to verify). The batch-merge helper merges THIS
  // commit rather than the moving integration HEAD, so the green's COVERAGE is satisfied by
  // construction (the merged point WAS tested). Non-git hermetic test roots omit the field.
  const verifiedCommit = readVerifiedCommit(root);
  // GENERATION GUARD — this run's unique id, carried by EVERY state write. The initial `running`
  // write establishes it (the newest runner owns the file from then on); every later write must
  // still own the generation or it is dropped (gap-full-suite-state-race-last-write-wins-no-
  // generation-guard AC1/AC4).
  // gap-mechanical-fan-in-per-suite-runid-unified — an explicit --run-id (from the mechanical fan-in
  // driver) is honored VERBATIM as the canonical run id, so it flows through full-suite-state /
  // generation guard / suite-load-<runId>.jsonl / the verification-round record as ONE key (the
  // record ↔ telemetry join the /tests page keys the load curve on). Default (no --run-id) =
  // randomUUID() — an independent run keeps self-naming.
  const runId = flagValue(argv, "--run-id") ?? randomUUID();
  // gap-leak-residue-per-run-namespace-isolation AC1 — the per-run NAMESPACE id delivered to the
  // child (and hence to every node --test probe via the sweep helpers' QUAY_RUN_ID):
  // a SHORT id (8 hex chars from the state-file UUID) so the tmux socket sun_path (~107 bytes —
  // the current probe socket path ≈52 chars, one short layer keeps it well under) never blows the
  // bound. Every producer inherits it from the child env, INCLUDING worktree runs (the same env
  // flow — a worktree full-suite run passes --root <worktree>, not a different spawn path).
  const shortRunId = runId.replace(/-/g, "").slice(0, 8);
  // gap-perfile-cpu-cost-collection — the per-run directory the preload seam writes each test file's
  // own process.cpuUsage() into (keyed by sha256(path.resolve(file))[:16]); measure-suite-reporter
  // reads it back at test:complete to append cpu_ms. Per-run so two concurrent suites never collide
  // on the same file key; removed post-suite (see the cleanup block).
  const perFileCpuDir = path.join(stateDir, `per-file-cpu-${shortRunId}`);

  // gap-leak-residue-per-run-namespace-isolation AC2/AC3 — RUNNER-LEVEL UNIFIED CLEANUP runs
  // BEFORE the suite starts (and hence before the suite-tail leak-scan — the 次序 constraint):
  // remove every stale /tmp/quay-run-* namespace whose owner is DEAD (PATH-OWNERSHIP +
  // OWNER-LIVENESS via sweepRunNamespaces→dirHasLiveOwner, NEVER a name-based batch kill —
  // invariant no_pkill_by_name_on_live = 1). This is the orphan-accumulation guard (the
  // 4375-leftover-dirs class): the leak-scan later scans ONLY this run's fresh subtree, so
  // prior-run residue is neither misattributed (AC4 cross-run invisible) nor accumulated. The
  // count is carried into the verification-round record (AC3 — the leak is an observable metric,
  // never a silently-cleared signal). Best-effort — a cleanup failure must never fail the run.
  // ── NESTED-RUNNER GUARD — the sweep above only makes sense on the AMBIENT <tmp> ────────────────
  // A runner spawned INSIDE another run's private suite temp root (any test that spawns the real
  // runner: full-suite-runner*.test.mjs, agy-stage1-adapter, …) inherits TMPDIR=<parent>/
  // quay-suite-<id>-XXXX, so `os.tmpdir()` here is NOT the ambient /tmp this sweep is written for —
  // it is the PARENT run's private root, whose `quay-run-<parentId>/` namespace the parent created
  // and still owns (its isolated provider home + the stable dist it seeded). Sweeping it deletes the
  // parent's LIVE namespace and every owner-dead sibling the parent is mid-way through creating.
  // Measured 2026-12-13: this reddened agy-stage1-adapter (the seeded stable dist vanished mid-test)
  // and full-suite-runner-provider-home-isolation AC5 (its sibling namespace) in 2 of 3 full suites,
  // while both pass in isolation — a cross-test deletion rule 5b read as "task-introduced-red".
  // The parent's teardown reclaims the whole root, so a nested run has nothing to sweep here.
  // `QUAY_SUITE_NESTED_RUNNER` is set below (once THIS runner's own root exists), so it is inherited
  // by every lane/test/child but never by the outermost runner.
  const nestedRunner = process.env.QUAY_SUITE_NESTED_RUNNER === "1";
  let preCleaned: { cleaned: number; dirs: string[] } = { cleaned: 0, dirs: [] };
  if (nestedRunner) {
    process.stderr.write(
      "full-suite-runner: nested runner — skipping the pre-suite /tmp/quay-run-* sweep (the enclosing run owns this temp root and reclaims it at teardown)\n",
    );
  } else {
    try {
      preCleaned = sweepRunNamespaces();
      if (preCleaned.cleaned > 0) {
        process.stderr.write(
          `full-suite-runner: pre-suite cleanup removed ${preCleaned.cleaned} stale /tmp/quay-run-* namespace(s) (owner-dead residue)\n`,
        );
      }
    } catch (e) {
      process.stderr.write(`full-suite-runner: pre-suite cleanup failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`);
    }
  }
  // TRUE-CATCH-ALL (teardown-ol-scd-cf-leak): kill still-alive registered
  // servers whose OWNING TEST PROCESS is dead (a prior run's crashed-process residue — the durable
  // registry survives the crash, the in-memory Set did not). sweepRunNamespaces above skips live-owner
  // dirs by design, so THIS registry-driven kill (PID-targeted SIGKILL of servers the tests
  // self-built — invariant no_pkill_by_name_on_live = 1) is the step that actually reclaims them.
  // deadProcOnly protects a concurrent scoped run's ACTIVE servers (proc alive); the full-suite lock
  // serializes full suites, so no concurrent full suite is at risk. Best-effort.
  try {
    const killedResidue = killRegisteredServers({ deadProcOnly: true });
    if (killedResidue.length > 0) {
      process.stderr.write(
        `full-suite-runner: pre-suite registry kill removed ${killedResidue.length} crashed-process server residue(s)\n`,
      );
    }
  } catch (e) {
    process.stderr.write(`full-suite-runner: pre-suite registry kill failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`);
  }
  // gap-worktree-remove-orphans-probes (option ② reaper): reap ALREADY-orphaned process residue —
  // claude-probe test fixtures whose cwd points at a DELETED worktree (a previous `git worktree
  // remove` ran before the test's own cleanup), and stale full-suite.lock holders (a detached suite
  // whose worktree was removed without stopping it). A cwd pointing at a DELETED directory is the
  // orphan signature — no owner — so this is NOT a name-based batch kill of live processes (the
  // no_pkill_by_name_on_live invariant holds: a live observer / legit running suite has a LIVE cwd).
  // The suite starts with a clean process slate (its own claude-process-count measurements aren't
  // polluted by residue). Best-effort — a reap failure must never fail the run.
  // Hermetic seam (QUAY_TEST_SKIP_PRE_SUITE_REAPER=1): skip the GLOBAL orphan-probe sweep under
  // hermetic tests (fake-suite runner tests, same pattern as QUAY_TEST_SKIP_RESOURCE_GATE /
  // QUAY_TEST_SKIP_SYSTEMD_RUN). The sweep is a system-wide side effect — it kills ANY claude-probe
  // with a deleted cwd — which races with a CONCURRENT test that relies on its own live orphan probe
  // (2026-08-17, fan-in scoped gate: full-suite-runner.test.mjs + worktree-process-reaper.test.mjs
  // run in parallel and the sweep killed the reaper test's probe mid-assertion → found:0 flake).
  // Fake-suite hermetic tests measure no claude-process-count, so the sweep is pure hazard there;
  // the production path (no env) is unchanged.
  if (process.env.QUAY_TEST_SKIP_PRE_SUITE_REAPER !== "1") {
    try {
      const reaper = resolveKernelSibling("worktree-process-reaper.ts");
      const reaperArgs = reaper
        ? (reaper.stripTypes ? ["--experimental-strip-types", reaper.path] : [reaper.path])
        : ["--experimental-strip-types", path.join(resolveKernelPluginRoot(), "scripts", "worktree-process-reaper.ts")];
      execFileSync("node", ["--no-warnings", ...reaperArgs, "--orphans", "--root", root, "--json"], { stdio: "ignore" });
      // Leaked `quay … serve` HOSTS (2026-09-17 global-OOM remediation): each holds 0.65–1.7 GB RSS
      // and the suite needs that memory back. Its OWN skip seam, ⛔ not the one above — the two
      // sweeps cover independent residue classes and a hermetic test may need either one suppressed
      // without the other. Unlike the probe sweep this one is cwd-SCOPED to `root` (see
      // classifyOrphanServes), so a concurrent test's servers are out of reach unless they live
      // under this same root, and it REFUSES outright when `.quay/server.json` cannot vouch for the
      // live host — so a run that cannot tell leaked from legitimate kills nothing.
      if (process.env.QUAY_TEST_SKIP_PRE_SUITE_SERVE_REAPER !== "1") {
        execFileSync("node", ["--no-warnings", ...reaperArgs, "--orphan-serves", "--root", root, "--json"], { stdio: "ignore" });
      }
    } catch (e) {
      process.stderr.write(`full-suite-runner: pre-suite orphan-probe reap failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`);
    }
  }
  // ── gap-test-harness-tmp-dir-leak — the run's OWN temp root, created HERE and reaped at teardown ──
  // Measured 2026-11-06: `find /tmp -maxdepth 1 -name 'quay-*' | wc -l` = 46218 (15,278 > 7 days).
  // Every test mkdtemp()'s under <tmp> and NOTHING owned the exit path, so a slice survived each run
  // — the 硬规则 3b shape (no reading reds because /tmp holds tens of thousands of dirs, so the leak
  // is indistinguishable from "everything is fine"). The fix is structural, not a cleanup pass: each
  // run gets a PRIVATE root (mkdtemp, empty at start), TMPDIR/TMP/TEMP point at it, and the exit path
  // removes it — so "this run's residue" is a well-defined set that no other run can be inside of.
  // ⛔ The root is created HERE (not by scripts/test.sh) on the full-suite path because runner-side
  // bookkeeping resolves through os.tmpdir() too — the `quay-run-<id>` namespace created just below,
  // and the server registry the post-suite kill reads. Child and runner must agree on where <tmp> is;
  // making the CHILD create it would leave the runner reading /tmp while the tests wrote elsewhere
  // (a silent divergence of exactly the class this task is about). scripts/test.sh therefore ADOPTS
  // an already-exported QUAY_SUITE_TMP_ROOT (plugin/scripts/suite-temp-root.sh) instead of making a
  // second one, and a DIRECT test.sh invocation (scoped gate / worktree fan-in) makes its own.
  // ⛔ THE PRE-SUITE SWEEPS ABOVE RUN FIRST, ON PURPOSE: sweepRunNamespaces / killRegisteredServers
  // must keep reading the AMBIENT /tmp — legacy `quay-run-*` residue lives there, and after the
  // override below they would scan this fresh (empty) root instead and silently report 0. A NESTED
  // run is the one case where `os.tmpdir()` is neither ambient nor this run's own: it is the
  // enclosing run's private root, so its namespace sweep is skipped (see the NESTED-RUNNER GUARD).
  const ambientTmpRoot = os.tmpdir();
  let suiteTmpRoot: string | null = null;
  if (process.env.QUAY_TEST_SKIP_SUITE_TMP_ROOT === "1") {
    process.stderr.write("full-suite-runner: QUAY_TEST_SKIP_SUITE_TMP_ROOT=1 — the suite keeps the ambient tmp root\n");
  } else {
    try {
      suiteTmpRoot = fs.mkdtempSync(path.join(ambientTmpRoot, `quay-suite-${shortRunId}-`));
      // Mark every descendant (lanes → tests → any runner THOSE spawn) as nested, so none of them
      // repeats the /tmp/quay-run-* sweep against this run's private root (NESTED-RUNNER GUARD).
      process.env.QUAY_SUITE_NESTED_RUNNER = "1";
      process.env.QUAY_SUITE_TMP_ROOT = suiteTmpRoot;
      process.env.TMPDIR = suiteTmpRoot;
      process.env.TMP = suiteTmpRoot;
      process.env.TEMP = suiteTmpRoot;
      // Cross-run caches stay OUTSIDE the per-run root (they exist precisely to survive a run): the
      // real-install shared build cache self-prunes at 48h and costs minutes to rebuild, so pointing
      // it inside a root deleted at exit would pay that rebuild on EVERY round.
      if (!process.env.QUAY_TEST_SHARED_BUILD_CACHE) {
        process.env.QUAY_TEST_SHARED_BUILD_CACHE = path.join(ambientTmpRoot, "quay-real-install-build-cache");
      }
      // EXIT backstop, registered the moment the root exists: every early `return` between here and
      // the teardown (resource-gate WAIT, provisioning failure, a thrown setup error) would otherwise
      // leave a root behind until the next round's backlog sweep. It no-ops once the teardown ran
      // (reclaimSuiteTmpRoot nulls suiteTmpRoot). A SIGKILL still leaks the root — that residue is
      // exactly what the bounded-age backlog sweep below exists for.
      process.once("exit", reclaimSuiteTmpRoot);
      // Best-effort reclaim of PRE-EXISTING residue (runs that were SIGKILLed, runs older than this
      // fix). Bounded age, live-cwd-safe, and it skips the `quay-run-*` family: those belong to
      // run-namespace-sweep.mjs, whose criterion is a LIVE OWNER (a running tmux server) rather than
      // age — deleting a live namespace dir would orphan the server by removing its socket.
      if (process.env.QUAY_TEST_SKIP_TEMP_ROOT_BACKLOG_SWEEP !== "1") {
        try {
          const rawMaxAge = process.env.QUAY_TEMP_ROOT_MAX_AGE ?? "24h";
          const maxAgeMs = parseDurationMs(rawMaxAge) ?? 24 * 3_600_000;
          const swept = reapTempRoots({
            root: ambientTmpRoot,
            prefix: "quay-",
            maxAgeMs,
            excludes: [...DEFAULT_EXCLUDES, path.basename(suiteTmpRoot)],
            excludePrefixes: ["quay-run-", "quay-suite-"],
          });
          if (swept.evaluated && swept.reaped.length > 0) {
            process.stderr.write(
              `full-suite-runner: pre-suite temp-root sweep removed ${swept.reaped.length} stale <tmp>/quay-* entr(ies) older than ${rawMaxAge}\n`,
            );
          } else if (!swept.evaluated) {
            process.stderr.write(`full-suite-runner: pre-suite temp-root sweep NOT-EVALUATED (${swept.reason}) — removed nothing\n`);
          }
        } catch (e) {
          process.stderr.write(`full-suite-runner: pre-suite temp-root sweep failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`);
        }
      }
    } catch (e) {
      suiteTmpRoot = null;
      process.stderr.write(
        `full-suite-runner: could not create the run temp root (continuing with the ambient tmp): ${e instanceof Error ? e.message : String(e)}\n`,
      );
    }
  }
  // Ensure this run's namespace exists so the suite-tail leak-scan's before-run snapshot has a
  // stable subtree to scan (empty at start; the probes create under it). `os.tmpdir()` is the SUITE
  // ROOT on the path above, which is exactly what the child's leak-scan resolves — one reading, one
  // place (see the block above for why the runner, not the child, owns it).
  let runNamespaceDir = path.join(os.tmpdir(), `quay-run-${shortRunId}`);
  try {
    fs.mkdirSync(runNamespaceDir, { recursive: true });
  } catch { /* best-effort */ }
  // ── gap-suite-child-provider-home-isolation: the suite's provider config root ─────────────────
  // The namespace above already owns everything this run writes under <tmp>; the provider HOMEs
  // (`~/.codex`, `~/.claude`, XDG_*) must live in the SAME owned subtree or the config root points
  // back at the operator's real home and the transcript write is unowned (the defect this closes).
  // Fail-CLOSED: a failure here aborts the round (state=red reason=aborted, named reason) rather
  // than silently falling back to the ambient HOME — "isolation could not be established" must never
  // be indistinguishable from "isolation is on".
  let suiteHomeDir: string | null = null;
  try {
    // gap-suite-home-policy-worktree-scope — the mode is resolved for THIS workspace's root, not
    // globally: an explicit scoped rule naming this worktree (or, for a validated linked worktree,
    // its source workspace) decides it; everything else falls back to `isolated`.
    const suiteHomePolicy = resolveSuiteHomePolicy({ root });
    process.stderr.write(`full-suite-runner: ${formatSuiteHomePolicyLine(suiteHomePolicy)}\n`);
    const suiteHomeMode = suiteHomePolicy.mode;
    if (suiteHomeMode === "inherit") {
      process.stderr.write(
        "full-suite-runner: QUAY_SUITE_HOME_MODE=inherit — suite children INHERIT the operator's " +
          "HOME/CODEX_HOME/CLAUDE_CONFIG_DIR (escape hatch; provider writes reach the real home)\n",
      );
    } else {
      suiteHomeDir = path.join(runNamespaceDir, "home");
      const seeded = provisionSuiteHome(suiteHomeDir, process.env.HOME ?? null);
      process.stderr.write(
        `full-suite-runner: suite provider HOME isolated at ${suiteHomeDir} ` +
          `(QUAY_SUITE_HOME_MODE=isolated; seeded ${seeded.copied.length} credential/config file(s)` +
          `${seeded.copied.length ? `: ${seeded.copied.join(", ")}` : ""}, ${seeded.absent.length} absent)\n`,
      );
    }
  } catch (e) {
    const at = new Date().toISOString();
    writeState(stateFile, {
      state: "red",
      reason: "aborted",
      runner,
      startedAt: at,
      laneCount,
      scope,
      runId,
      finishedAt: toEpochSeconds(at),
      durationMs: 0,
    });
    const detail = `suite provider HOME isolation FAILED (QUAY_SUITE_HOME_MODE): ${e instanceof Error ? e.message : String(e)}`;
    process.stderr.write(`full-suite-runner: ${detail} -> state=red reason=aborted\n`);
    recordSuiteNotRun(logFile, "suite-home-isolation-failed", detail);
    // Best-effort: do not leave this round's namespace behind on the abort path.
    try {
      fs.rmSync(runNamespaceDir, { recursive: true, force: true });
    } catch { /* best-effort — the pre-suite sweep reclaims owner-dead residue */ }
    return 1;
  }

  // ── gap-verification-round-in-one-shot-worktree: provision the one-shot verify worktree ──────────
  // The verification round must NOT run on the mutable main checkout (AC2). After the resource gate
  // passes (a gate-WAIT must not provision a worktree it never runs in), fork a fresh DETACHED
  // worktree at the main HEAD — the tested tree is physically the worktree, so main-checkout edits
  // and concurrent writers cannot touch it (守卫覆盖缺口 + verifiedCommit 假证书 both disappear), and
  // package-lock/install rewrites hit the ephemeral copy (自造脏 disappears). provisioning reuses
  // provision-verify-worktree.sh — its FIRST production caller (built + tested, 0 non-test callers).
  // The teardown (teardownOneShotWorktree → provision-verify-worktree.sh --teardown) runs on the
  // normal, catchable-crash, and signal paths; an uncatchable SIGKILL leaks the worktree for
  // worktree-branch-hygiene-check.sh to reclaim (the task's ④ 现成地基).
  if (oneShot && !isGitWorktree(root)) {
    process.stderr.write("full-suite-runner: provisioning one-shot verify worktree (config C NODE_COMPILE_CACHE)...\n");
    try {
      oneShotWorktreePath = provisionOneShotWorktree(root);
      root = oneShotWorktreePath;
    } catch (e) {
      // A provisioning failure is an ENVIRONMENT problem (NO correctness conclusion) — write
      // state=red reason=aborted and exit non-zero; NEVER fall back to running the suite on the main
      // checkout (that is exactly the shared-tree class this task removes).
      // gap-meta-abortdetected — this terminal write does NOT carry `notEvaluatedCheckers`: the suite
      // never reached the static-check phase, so the inert-guard dimension could not have been
      // measured. ⛔ Don't write `[]` here — a measured zero is a claim, and this round made none.
      // meta-driver's collectInertCheckers attributes the missing dimension to `cause:"suite-aborted"`.
      const at = new Date().toISOString();
      writeState(stateFile, {
        state: "red",
        reason: "aborted",
        runner,
        startedAt: at,
        laneCount,
        scope: "main",
        runId,
        finishedAt: toEpochSeconds(at),
        durationMs: 0,
      });
      process.stderr.write(
        `full-suite-runner: one-shot worktree provisioning FAILED -> state=red reason=aborted (environment problem)\n  ${e instanceof Error ? e.message : String(e)}\n`,
      );
      recordSuiteNotRun(logFile, "one-shot-provisioning-failed", e instanceof Error ? e.message : String(e));
      return 1;
    }
    process.stderr.write(`full-suite-runner: running suite in one-shot worktree ${oneShotWorktreePath}\n`);
  }
  // Teardown — closes the one-shot worktree (complete reclaim: sessions + git worktree remove +
  // rm -rf). No-op when no worktree was provisioned. Best-effort (never fails the verdict).
  const teardownOneShot = (): void => {
    if (oneShotWorktreePath) {
      teardownOneShotWorktree(mainRoot, oneShotWorktreePath);
      oneShotWorktreePath = null;
    }
  };

  // gap-precommit-guard-blocks-commits-not-working-tree-edits AC1 — ASSERTION-SURFACE SNAPSHOT at round
  // START, over the TESTED tree (the checkout the running round reads — AFTER one-shot provisioning, so
  // an isolated round snapshots the frozen worktree, and a non-isolated round snapshots the tree the
  // round actually reads). Compared at round end to DETECT a mid-round edit to a file the round read.
  // Best-effort: a resolution/read failure degrades to an empty snapshot (no detection possible, never
  // fails the round).
  const assertionSnapshot = snapshotAssertionSurface(root);

  // gap-verifiedcommit-dirty-tree-false-certificate AC1/AC2 — the TESTED tree's state at round START:
  // dirty flag (incl. untracked) + tested-content tree hash (tracked part). Computed AFTER one-shot
  // provisioning so an isolated round measures the FROZEN worktree (clean = HEAD tree ⇒ the round's
  // verifiedCommit is a TRUE certificate by construction) and a non-isolated round measures the tree
  // it actually reads (dirty ⇒ verifiedCommit is a FALSE CERTIFICATE — round-90/4a3fc0be shape).
  // Non-git hermetic roots omit both fields (like verifiedCommit). The dirty flag is an ANNOTATION
  // (AC1: 脏 ⇒ verifiedCommit 不声明「已验证」), never a green/red criterion on its own — the
  // certificate-voiding consequence is reserved for AC5's treeMutatedMidRound.
  const treeState = readTreeState(root);

  // gap-systemd-run-limits-for-suite-and-heavy-ops — wrap the spawned suite in a systemd-run --user
  // --scope cgroup scope. The limit is kernel-enforced for the scope's lifetime and bounds ONE
  // process group, so a PID/memory blowout inside the suite kills the SUITE's scope, never the
  // machine (SPEC-isolation-and-resource-governance-2026-08-05.md §2: "a limit that only works when
  // someone remembers to call it is no limit at all"). Env seams for hermetic tests:
  //   QUAY_TEST_SKIP_SYSTEMD_RUN=1               — force the un-limited path (hermetic default)
  //   QUAY_TEST_SYSTEMD_RUN_AVAILABLE=0|1        — force the availability probe
  //   QUAY_TEST_SYSTEMD_RUN_LIMITS="…"           — override the limit properties
  const skipSystemdRun =
    process.env.QUAY_TEST_SKIP_SYSTEMD_RUN === "1" ||
    argv.includes("--no-systemd-run") ||
    argv.includes("--fail-fast-check") ||
    argv.includes("--static-check-check") ||
    argv.includes("--wait-check");
  // gap-suite-memorymax-literal-16g-cap-pinned-every-round-while-lanes-scale-with-nproc — the DEFAULT
  // MemoryMax for THIS round is the DECLARED ceiling (`.quay/config.yml` suite: memory_max: / env
  // QUAY_SUITE_MEMORY_MAX / the declared default), bounded by the host-relative guardrail. Computed
  // once here and handed to the parser so the seam override still wins over it; the whole policy —
  // including the MEASUREMENTS — rides into the round evidence so nothing has to be inferred.
  const suiteMemoryPolicy = resolveSuiteMemoryMax(stateDir);
  const systemdLimits = parseSystemdRunLimits(process.env.QUAY_TEST_SYSTEMD_RUN_LIMITS, {
    memoryMaxDefault: suiteMemoryPolicy.memoryMax,
  });
  const sdAvailable = systemdRunAvailable();
  const useSystemdRun = !skipSystemdRun && sdAvailable;
  if (!skipSystemdRun && !sdAvailable) {
    // Fail-OPEN fallback with a visible warning: no user systemd session ⇒ no cgroup scope is
    // possible; the absence is logged so the "limits can't be forgotten" property is checkable.
    process.stderr.write(
      "full-suite-runner: WARNING systemd-run --user --scope unavailable — running WITHOUT cgroup " +
        "limits (MemoryMax/CPUQuota/TasksMax). The suite is not machine-isolated on this host.\n",
    );
  }
  const base = {
    // gap-runner-field-hardcoded-outer-not-measurement — runner 现在取真值（--runner 旗标或 scope
    // 派生），state 与 verification-round 共用此值。⚠️ 它仍是层身份标注，不代表执行形态；
    // 执行形态取证面是 launch tool_use 的 transcript 文件类别（见 suite-execution-form-counter.ts）。
    runner,
    startedAt,
    laneCount,
    scope,
    runId,
    ...(verifiedCommit ? { verifiedCommit } : {}),
    // gap-verifiedcommit-dirty-tree-false-certificate AC1/AC2 — the tested tree's round-start state
    // (dirty flag incl. untracked + tested-content tree hash). Carried on EVERY state write (running
    // included) so suite-state-trigger's SUITE-RUNNING event and any state reader can see at a glance
    // whether the round's verifiedCommit is a false certificate. Git roots only (same conditional as
    // verifiedCommit).
    ...(treeState ? { treeDirty: treeState.treeDirty, tree: treeState.tree } : {}),
    // gap-verification-round-in-one-shot-worktree — the round ran in a one-shot worktree (the tested
    // tree physically != the mutable main checkout). scope stays "main" (it IS the main verification
    // signal the inner waits for); this field names the ISOLATION the round actually used so a reader
    // can distinguish "main round, physically isolated worktree" from a deferrable worktree-scoped run.
    ...(oneShotWorktreePath ? { oneShotWorktree: true } : {}),
    // AC6 (gap-full-suite-state-red-no-failure-detail-static-check-invisible): every state write
    // carries the RUNNER's PID so suite-state-trigger's runOnce crash-watchdog can distinguish
    // "genuinely running" (PID alive) from "runner died mid-run" (PID dead — SIGKILL is uncatchable
    // in-process, so the terminal crashed state is written by the watchdog, not the dying process).
    pid: process.pid,
    ...(useSystemdRun
      ? { systemdRun: { applied: true as const, memoryMax: systemdLimits.memoryMax, cpuQuota: systemdLimits.cpuQuota, tasksMax: systemdLimits.tasksMax } }
      : {}),
  };

  // KNOWN-LOAD-SENSITIVE family manifest (gap-known-load-sensitive-rule-is-doc-only-no-mechanical-
  // triage AC3): scanned ONCE at run start against the repo root so red-time failures can carry the
  // in-family/kind partition into full-suite-state.json — the triage reads it, never re-derives it.
  const family = scanFamily(REPO_ROOT);
  /** Enrich a failure with its family partition (in_family + kind) — no-op when not a member. */
  const enrichFailure = (f: SuiteFailure): SuiteFailure => {
    if (!f.file) return f;
    const kind = kindForFile(family, f.file);
    if (kind === undefined) return f;
    return { ...f, in_family: true, kind };
  };

  // gap-suite-state-split-across-worktree-and-gate — SYNC BRIDGE: every state transition is written
  // to the gate location (--state-dir, the main repo) AND mirrored to the tested checkout's own
  // `<root>/.quay/full-suite-state.json`. The gate (inner + suite-state-trigger) reads the main repo;
  // the mirror keeps the worktree's own state byte-identical so the two never diverge (the Contract
  // band: cmp -s <worktree-state> <main-repo-state> = same). When --state-dir defaults to <root>/.quay
  // the two paths coincide and the mirror is a no-op (single write, backward compatible).
  const mirrorStateFile = path.resolve(root, ".quay", "full-suite-state.json");
  const writeSuiteState = (state: SuiteState, opts?: { establish?: boolean }): void => {
    // GENERATION GUARD: the initial `running` write is UNGUARDED (establishes the generation); every
    // later write is GUARDED (rejected once a newer run owns the file). Both the gate location and
    // the worktree mirror get the same guard so the two never diverge on staleness.
    const guard = opts?.establish ? undefined : { guard: true };
    writeState(stateFile, state, guard);
    if (mirrorStateFile !== stateFile) writeState(mirrorStateFile, state, guard);
  };

  // AC1 — write `running` the moment the runner starts (inner sees running => proceed).
  // establish: this running write is UNGUARDED — it (re)establishes the generation, so a newer
  // runner can always take over from a stale/legacy state.
  writeSuiteState({ state: "running", ...base, finishedAt: null, durationMs: null }, { establish: true });

  // ── gap-test-detail-load-timeseries — per-run system-load sampler (start/stop) ─────────────────────
  // The sampler records loadavg/cpu_stall/mem_avail every N seconds into <state-dir>/suite-load-
  // <runId>.jsonl while THIS round runs, then STOPS. Its stop is STATE-DRIVEN (it polls the state
  // file and exits when state leaves "running" or a newer run owns the generation), so it can never
  // outlive the suite on ANY terminal path — green/red/aborted/signal/crash all write a terminal
  // state. stopLoadSampler below is only the normal-path fast-stop (no up-to-N-second tail). The
  // lightweight hermetic controls (--fail-fast-check / --static-check-check / --wait-check) run no
  // real suite, so they spawn no sampler. Best-effort — a sampler failure must never fail the run.
  const isLightweightControl =
    argv.includes("--fail-fast-check") || argv.includes("--static-check-check") || argv.includes("--wait-check");
  let loadSampler: ReturnType<typeof spawn> | null = null;
  const startLoadSampler = (): void => {
    if (isLightweightControl) return;
    const intervalArg = Number(process.env.QUAY_SUITE_LOAD_SAMPLER_INTERVAL ?? "5");
    const interval = Number.isFinite(intervalArg) && intervalArg > 0 ? intervalArg : 5;
    const outFile = path.join(stateDir, `suite-load-${runId}.jsonl`);
    const sampler = resolveKernelSibling("suite-load-sampler.ts");
    const samplerArgs = sampler
      ? (sampler.stripTypes ? ["--experimental-strip-types", sampler.path] : [sampler.path])
      : ["--experimental-strip-types", path.join(resolveKernelPluginRoot(), "scripts", "suite-load-sampler.ts")];
    try {
      const child = spawn(
        process.execPath,
        [
          "--no-warnings",
          ...samplerArgs,
          "--state-file",
          stateFile,
          "--out-file",
          outFile,
          "--run-id",
          runId,
          "--interval",
          String(interval),
        ],
        { stdio: "ignore", detached: true },
      );
      child.unref();
      loadSampler = child;
    } catch (e) {
      process.stderr.write(`full-suite-runner: load sampler spawn failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`);
    }
  };
  const stopLoadSampler = (): void => {
    if (loadSampler && loadSampler.pid) {
      try {
        process.kill(loadSampler.pid, "SIGTERM");
      } catch {
        // already exited — the state-driven stop beat us here
      }
    }
    loadSampler = null;
  };
  startLoadSampler();

  // gap-phase-boundary-differential-accounting — the per-phase differential accumulator. Declared
  // HERE (before the crash trap below so the trap can write the phase records) and initialized right
  // after the child spawns. `lanes` per phase = the concurrency that phase actually ran at (serial
  // and lowconc have their OWN phase concurrency; the static/end/gap phases are serial ⇒ 1).
  let phaseAccount: PhaseDifferentialAccounting | null = null;
  const phaseLanes = (phase: string): number => {
    switch (phase) {
      case "serial":
        return serialConcurrency;
      case "lowconc":
        return lowconcConcurrency;
      case "main":
        return laneCount;
      default:
        return 1;
    }
  };

  // AC6 (gap-full-suite-state-red-no-failure-detail-static-check-invisible) — in-process crash
  // terminal state: an uncaught exception / unhandled rejection must NOT leave state=running on disk
  // forever (consumers would keep thinking the suite is in flight while the runner is dead). These
  // handlers write a terminal state=red reason=crashed BEFORE exiting. SIGKILL cannot be caught
  // in-process — that path is covered by suite-state-trigger's runOnce crash-watchdog (PID-liveness
  // check, next read). The handlers are removed right after the normal terminal verdict write so a
  // late error in post-verdict teardown can never overwrite the correct green/red with a spurious
  // crashed.
  // gap-not-evaluated-checkers-never-persisted — the INERT checkers (`STATIC_CHECK_NOT_EVALUATED:
  // <name>` lines). Accumulated on every line alongside failClosedCheckers, but written to the state
  // on EVERY terminal state (green AND red) — NOT gated on staticCheckDetected, because an inert
  // checker exits 0 and the suite passes GREEN (the very invisibility that task fixed). Sibling of
  // failClosedCheckers: red checkers are named, inert checkers must be too (hard rule 3: enumerate).
  // gap-meta-writesuitestate — declared HERE (ABOVE writeCrashTerminal), not beside the other
  // static-check accumulators further down: the crash handler must be TDZ-safe. It runs on ANY
  // uncaught exception, including one thrown during bootstrap BEFORE a later `const` would have been
  // initialised; reading that const in its TDZ would make the CRASH HANDLER itself throw and leave
  // state=running on disk forever — the exact never-terminal defect this handler exists to prevent.
  const notEvaluatedCheckers: NotEvaluatedChecker[] = [];

  // gap-phase-boundary-differential-accounting — the trap ALSO lands the phase accounting: a crash
  // mid-round must not lose the per-phase differential records accumulated so far (trap/finally
  // 写入 — abort/早退/红轮都有账). The crashed state carries the phases and a best-effort phase-only
  // verification-round row is appended (the normal appendVerificationRound never runs on this path).
  const writeCrashTerminal = (err: unknown) => {
    const at = new Date().toISOString();
    process.stderr.write(
      `full-suite-runner: uncaught ${err instanceof Error ? err.message : String(err)} -> state=red reason=crashed (runner died mid-run)\n`,
    );
    // AC1/AC3 — a crash BEFORE the suite log stream opens leaves a 0-byte log exactly like a refusal.
    // Guarded on `!suiteLogOpened`: after the stream opens a suite may have already executed tests, so
    // "no test was executed by this round" would be a false claim.
    if (!suiteLogOpened) recordSuiteNotRun(logFile, "crash", `uncaught ${err instanceof Error ? err.message : String(err)}`);
    const crashedPhases = phaseAccount ? phaseAccount.records : [];
    try {
      // gap-meta-writesuitestate — a crashed runner died mid-run: no correctness conclusion. What it
      // ACCUMULATED before dying is still a real reading, so carry it (evaluated:true, names listed);
      // when nothing was observed the field stays ABSENT (⛔ never `[]` — that would claim a measured
      // zero) and meta-driver attributes the missing dimension to `cause:"suite-aborted"` (same family
      // as aborted), never to the writer-regression token `dimension-missing`.
      writeSuiteState({
        state: "red",
        reason: "crashed",
        ...base,
        finishedAt: toEpochSeconds(at),
        durationMs: Date.parse(at) - Date.parse(startedAt),
        ...(crashedPhases.length > 0 ? { phases: crashedPhases } : {}),
        ...(notEvaluatedCheckers.length > 0 ? { notEvaluatedCheckers } : {}),
      });
    } catch {
      // best-effort — never mask the original crash with a write failure
    }
    // The crash path bypasses appendVerificationRound (the normal round-record write) — append a
    // best-effort phase-carrying round row so an abort/crash round still has accounting in the
    // verification-round.jsonl sequence (fixes the inherited cpu_time_s-missing bias on red rounds).
    if (phaseAccount) {
      try {
        appendVerificationRound(stateDir, {
          round: 0, // computed from prior line count inside appendVerificationRound
          // gap-verification-round-record-runid — the crash-trap row carries the SAME canonical runId
          // so a crashed round is also self-describing (load-key connectable) like the normal path.
          runId,
          startedAt,
          durationMs: Date.parse(at) - Date.parse(startedAt),
          laneCount,
          pass: 0,
          fail: 0,
          cancelled: 0,
          tests: 0,
          load: readLoadAvg(),
          // gap-resource-gate-reads-lagging-loadavg-not-instantaneous-rd — a crashed round carries the
          // same run-queue components as a normal round (5b: the principle applies at BOTH round-record
          // writers, not only the one that produced the observation). Absent when /proc/stat is unreadable.
          ...runQueueFields(),
          state: "red",
          reason: "crashed",
          runner: base.runner,
          scope,
          phases: phaseAccount.records,
          ...(phaseAccount.read_error ? { phase_counter_error: phaseAccount.read_error } : {}),
        });
      } catch {
        // best-effort — never mask the original crash with a ledger write failure
      }
    }
    // gap-verification-round-in-one-shot-worktree — close the one-shot worktree on a catchable crash
    // (an uncatchable SIGKILL leaks it for worktree-branch-hygiene-check.sh to reclaim).
    teardownOneShot();
    process.exit(1);
  };
  process.once("uncaughtException", writeCrashTerminal);
  process.once("unhandledRejection", writeCrashTerminal);
  // Test seam (hermetic, never set in production): throw an uncaught exception shortly after the
  // `running` write so the AC6 in-process crash-terminal path is exercised deterministically (the
  // handler above must write state=red reason=crashed before the process dies). The value is the
  // delay in ms (default 30); a longer delay lets a phase-boundary test crash AFTER the stream
  // markers have been processed, so the crash trap's `phases` write is exercised non-vacuously.
  if (process.env.QUAY_TEST_CRASH_AFTER_RUNNING !== undefined) {
    const delayMs = Number(process.env.QUAY_TEST_CRASH_AFTER_RUNNING);
    const crashDelay = Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 30;
    setTimeout(() => {
      throw new Error("QUAY_TEST_CRASH_AFTER_RUNNING");
    }, crashDelay);
  }

  // gap-resource-gate-no-single-flight-lock-two-suite-overlap → gap-single-flight-lock-2-slot-concurrent-
  // suites: the SINGLE-FLIGHT mutual exclusion is enforced inside scripts/test.sh's full-suite default
  // path (`full_suite_lock_acquire` on a 2-slot flock over <git-common-dir>/full-suite.lock.0/.1, held
  // for the whole run) — up to QUAY_MAX_CONCURRENT_SUITES concurrent full suites run, a further one
  // WAITs/queues instead of over-running. The runner does NOT take its own lock: it spawns test.sh,
  // which serializes the actual node --test workers. This runner's gate check (above) prevents "starting
  // into a busy machine"; the spawned test.sh's 2-slot flock prevents "a third suite joining".
  // gap-systemd-run-limits-for-suite-and-heavy-ops — spawn the suite inside the cgroup scope when
  // available (otherwise the exact same bash -c <command> as before). systemd-run --scope runs the
  // command synchronously in the foreground and propagates its exit code, so the close-event /
  // signal / exit-code handling below is byte-for-behavior identical.
  // gap-lanes-nproc-concurrent-suites-accounting AC1 — capture the round's concurrency variables AT
  // ROUND START (the same point the state writes its verifiedCommit/tree snapshot), AFTER one-shot
  // worktree provisioning. nproc = host parallelism (read-host, never a literal);
  // concurrentSuiteSlots = the configured QUAY_MAX_CONCURRENT_SUITES; concurrentSuitesRunning = the
  // ACTUAL number of full-suite runner processes alive right now (gap-verification-round-observability-
  // holes AC3 — an INDEPENDENT read, countRunnerProcesses(), NOT the lock-slot probe: the slot probe
  // WAS the broken mechanism (one pid double-holding two slots ⇒ the count read ≤S forever and never
  // saw the real 4-suite overlap). NOT capped at the slot count — 可记录 >2.
  const roundNproc = hostParallelism();
  const roundConcurrentSuiteSlots = concurrentSuiteSlots();
  const roundConcurrentSuitesRunning = countRunnerProcesses();

  // gap-verification-round-load-fields-from-systemd — THIS round's cgroup scope unit, captured at
  // round START into the round's OWN record (trap 1 — NOT read back from the shared single-slot
  // suite-cgroup-evidence.txt at teardown; that file is overwritten every round, so re-reading it is
  // the shadow-copy-drift shape). Set by the fire-and-forget below on the real full-suite path, or by
  // the QUAY_TEST_SCOPE_UNIT hermetic seam when a test injects one.
  let roundScopeUnit: string | null = null;
  // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC4/AC7 —
  // **执行前**把本轮的**计划集**落到盘上（`<stateDir>/suite-planned-manifest-<runId>.json`）。之后
  // verdict 要求每一个计划文件都有终态记录；缺任何一个 ⇒ `not-evaluated: incomplete`，⛔ 永不 green。
  // 计划集向**同一个生产者**要（`test.sh --list-files` / `suite-bucket-select.ts`，见 probePlannedFiles）；
  // 显式来源（`--planned-files` / `--planned-files-file` / `QUAY_TEST_PLANNED_FILES`）优先，供夹具与
  // 第三方命令使用。**计划不可得**（探针失败 / 非 test.sh 命令）⇒ 完整性维度记 `not-evaluated`，
  // ⛔ 不得读成「没有缺失」（硬规则 3b：缺值 ≠ 为假）。
  const plannedResolution = resolvePlannedFiles({ argv, env: process.env, root, explicitCommand });
  const plannedFiles = plannedResolution.files;
  writePlannedManifest(stateDir, {
    runId,
    capturedAt: new Date().toISOString(),
    source: plannedResolution.source,
    root,
    count: plannedFiles?.length ?? 0,
    files: (plannedFiles ?? []).map((file) => ({ file })),
    // ⛔ 计划不可得时 `count:0`/`files:[]` 会与「计划被读到且为空」同形（硬规则 3b）——`error` 是那个
    // 把两者分开的取值：非 null ⇒ 这一维**没评成**（读者不得把它读成「没有缺失」）。
    error: plannedResolution.error ?? (plannedFiles === null ? `plan unavailable (${plannedResolution.source})` : null),
  });
  // ── memory-aware scheduling: the DECLARED heavy bucket (gap-suite-heavy-files-and-phase-…) ─────
  // Files whose MEASURED per-file high-water exceeds the project-declared `suite.heavy_threshold_mb`
  // are handed to test.sh as their own bounded bucket, so they never co-run beyond the declared
  // `suite.heavy_max_concurrent`. ⛔ BOTH knobs are DECLARED (config → env, host-overridable); with
  // neither present the mechanism is OFF and nothing is bucketed — there is deliberately no default
  // threshold literal here (a machine-spec-dependent literal, hard rule 4 推论二).
  //
  // ⛔ The measurement window is the runner's OWN round record — the same `memPeakKb` the per-file
  // cost collection already produces, so the bucket is driven by what this suite ACTUALLY used, not
  // by a hand-kept list that rots as files change (a list is also a value that cannot take a false
  // value — hard rule 4). A workspace with no history yet buckets nothing and says so below.
  const heavyThresholdMb = positiveNumberFromEnv("QUAY_SUITE_HEAVY_THRESHOLD_MB");
  const heavyMaxConcurrent = positiveIntFromEnv("QUAY_SUITE_HEAVY_MAX_CONCURRENT");
  let heavyFiles: string[] = [];
  if (heavyThresholdMb !== undefined && heavyMaxConcurrent !== undefined && plannedFiles && plannedFiles.length > 0) {
    const highWater = readPerFileHighWaterByName(stateDir);
    heavyFiles = heavyFileSet(plannedFiles, highWater, heavyThresholdMb * 1024 * 1024);
    process.stderr.write(
      `full-suite-runner: heavy bucket — declared threshold ${heavyThresholdMb} MiB, bound ${heavyMaxConcurrent}; ` +
        `${heavyFiles.length}/${plannedFiles.length} planned file(s) exceed it (measured over ${SUITE_PERFILE_MEMORY_ROUNDS} rounds)` +
        (highWater.size === 0 ? " — ⚠️ NO per-file measurements in the window, so nothing is bucketed\n" : `: ${heavyFiles.slice(0, 5).join(", ")}${heavyFiles.length > 5 ? ", …" : ""}\n`),
    );
  }
  let child: import("node:child_process").ChildProcess;
  // gap-verification-round-in-one-shot-worktree config C — the one-shot worktree REUSES the main
  // repo's warm NODE_COMPILE_CACHE (test.sh honors a user-supplied NODE_COMPILE_CACHE verbatim —
  // scripts/test.sh:183). Without this the fresh worktree starts with an EMPTY cache every round
  // (~30-40% of compile cost — the task's measured compile-cache scaling). Only set on the one-shot
  // path: a main-checkout run already defaults to <repo_root>/.quay/node-compile-cache itself.
  const suiteEnv = {
    ...process.env,
    ...phaseConcurrencyEnv,
    ...(oneShotWorktreePath
      ? { NODE_COMPILE_CACHE: path.join(mainRoot, ".quay", "node-compile-cache") }
      : {}),
    // gap-leak-residue-per-run-namespace-isolation: per-run namespace — the suite's probe tmp root
    // becomes /tmp/quay-run-<runId>/ (delivered via env so WORKTREE runs also get it; attribution
    // across runs stays separated). Folded into suiteEnv so the one-shot-worktree env decoupling and
    // the per-run delivery compose rather than conflict.
    QUAY_RUN_ID: shortRunId,
    // gap-suite-child-provider-home-isolation — route the suite's PROVIDER config roots into this
    // run's owned namespace (HOME + CODEX_HOME + CLAUDE_CONFIG_DIR + XDG_*). Placed AFTER
    // `...process.env` on purpose: an inherited operator HOME is exactly what is being overridden.
    // Empty in `QUAY_SUITE_HOME_MODE=inherit` (the explicit escape hatch above).
    ...(suiteHomeDir ? suiteHomeEnv(suiteHomeDir) : {}),
    // gap-gitignored-carriers-absent-in-verify-worktree — the MAIN CHECKOUT path, fed to the suite so
    // test.sh can point the .quay/-carrier-dependent discipline checkers (fan-in-workflow-check,
    // fan-in-ff-protocol-check, direct-to-develop-bypass-check) at the MAIN repo's gitignored runtime
    // carriers (fan-in-merge-lock-events.jsonl etc.). In a one-shot verify worktree the carriers are
    // structurally ABSENT from the worktree (gitignored ⇒ not copied by git worktree add), so the
    // checkers were constant-green NOT-EVALUATED every round while their input did not exist. mainRoot
    // is the fork source (root before one-shot provisioning reassigns root to the worktree), so on a
    // main-checkout run QUAY_MAIN_CHECKOUT == repo_root and the checkers behave exactly as before
    // (no main regression, AC2); on a one-shot round it is the real main checkout and the worktree
    // round's checkers read the SAME data as a main run ⇒ verdicts are identical (AC3).
    QUAY_MAIN_CHECKOUT: mainRoot,
    // gap-perfile-cpu-cost-collection — per-file CPU collection (route a 子进程自报). The preload seam
    // (NODE_OPTIONS=--require) loads into every node process of the suite; each isolated test-file child
    // reports its own process.cpuUsage() into perFileCpuDir at exit, and measure-suite-reporter reads it
    // back to append cpu_ms. NODE_OPTIONS is APPENDED (never overwritten) so a caller-set value survives.
    // gap-perfile-memory-cost-collection-missing — the SAME dir/seam also collects the child's peak RSS
    // (`<key>.mem`), appended as mem_peak_kb. One dir, two dimensions — no second env var to wire.
    QUAY_PERFILE_CPU_DIR: perFileCpuDir,
    NODE_OPTIONS: withPerFileCpuPreload(process.env.NODE_OPTIONS),
    // gap-suite-heavy-files-and-phase-… — the DECLARED heavy bucket, computed above from the
    // runner's own measurements and handed to test.sh as data (⛔ not re-derived there: test.sh has
    // no round history, so a second derivation would be a second, silently-diverging answer). An
    // empty list ⇒ the phase is skipped entirely.
    ...(heavyFiles.length > 0
      ? {
          QUAY_SUITE_HEAVY_FILES: heavyFiles.join("\n"),
          QUAY_SUITE_HEAVY_MAX_CONCURRENT: String(heavyMaxConcurrent),
        }
      : {}),
    // gap-suite-parallel-shard-binding — the OPT-IN shard count (env, not a flag: test.sh invokes
    // suite-scheduler with its own argv and cannot carry this flag without editing test.sh). Absent
    // ⇒ the single scheduler (the default, unchanged).
    ...(shardCount >= 2 ? { QUAY_SUITE_SHARDS: String(shardCount) } : {}),
  };
  if (useSystemdRun) {
    // The bounded child is started BY THE ADAPTER (Plan §1's second method): the runner hands it the
    // command, the declared limits and the spawn context, and gets back the child + a lazy scope
    // resolver. ⛔ This file no longer spells a `systemd-run` argv OR a spawn option set of its own.
    const launched = spawnBounded(hostResourceAdapter(), {
      command,
      limits: systemdLimits,
      cwd: root,
      env: suiteEnv,
      // The flags/seams that force the un-limited path ARE the caller's veto; the adapter applies its
      // own availability veto independently (both must permit — see `spawnBounded`).
      allowBounding: !skipSystemdRun,
      // detached: the suite child becomes a process-group leader so killChildTree() can terminate
      // the WHOLE tree (test.sh + its node --test children) — a hung subprocess can't leak the flock.
      detached: true,
    });
    child = launched.child;
    process.stderr.write(
      `full-suite-runner: wrapping suite in systemd-run scope (MemoryMax=${systemdLimits.memoryMax} CPUQuota=${systemdLimits.cpuQuota} TasksMax=${systemdLimits.tasksMax})` +
        // The policy, on the SAME line as the value it produced: a reader sees the DECLARED value, where
        // it came from, the guard it was clamped to, and the MEASUREMENTS (not the requested lane count).
        ` [memoryMax_bound=${suiteMemoryPolicy.bound} declared=${suiteMemoryPolicy.declared}` +
        ` declared_source=${suiteMemoryPolicy.declaredSource} host_guard_bytes=${suiteMemoryPolicy.hostGuardBytes}` +
        ` measured_concurrency=${suiteMemoryPolicy.actualConcurrency}` +
        ` per_file_high_water_bytes=${suiteMemoryPolicy.perFileHighWaterBytes}` +
        ` lane_scaled_estimate_bytes=${suiteMemoryPolicy.laneScaledEstimateBytes}` +
        (suiteMemoryPolicy.reason ? ` reason=${JSON.stringify(suiteMemoryPolicy.reason)}` : "") +
        `]\n`,
    );
    // AC1 evidence — fire-and-forget: find the scope unit, capture it into THIS round's record, and
    // dump its applied cgroup properties to <state-dir>/suite-cgroup-evidence.txt (best-effort; never
    // fails the run). `roundScopeUnit` is set as a side effect so the round-record write at the end
    // reads THIS round's unit from memory, never the shared file (trap 1).
    const evidenceStateDir = stateDir;
    const evidenceLimits = systemdLimits;
    void (async () => {
      const unit = await findSuiteScopeUnit(child.pid);
      roundScopeUnit = unit;
      if (unit) recordSystemdRunEvidence(evidenceStateDir, unit, evidenceLimits);
    })();
  } else {
    child = spawn("bash", ["-c", command], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
      env: suiteEnv,
      // detached: same as the systemd-run spawn — process-group leader for killChildTree().
      detached: true,
    });
  }
  // Hermetic seam — QUAY_TEST_SCOPE_UNIT injects the round's scope unit WITHOUT a real systemd scope
  // (deterministic round-record tests for trap 1/2/3). Only applied when the real capture above has
  // NOT set one (a real systemd run never has this env set, and a seam test never enters the
  // useSystemdRun branch — the two are mutually exclusive).
  if (!roundScopeUnit) roundScopeUnit = process.env.QUAY_TEST_SCOPE_UNIT ?? null;

  // ── lifecycle capture, mounted IMMEDIATELY after the spawn ────────────────────────────────────────
  // gap-test-spawned-resident-drivers-outlive-their-suite-no-process-group-reaping. The runner does
  // hundreds of lines of SYNCHRONOUS work between the spawn and the verdict path (git reads, samplers,
  // assertion-surface snapshots). A fast suite can exit inside that window, and Node does NOT replay
  // `exit`/`close` to a listener attached afterwards (the same race `waitExit` in
  // plugin/test/helpers/full-suite-runner-harness.mjs documents) — a missed event means the round
  // never resolves and the runner hangs. Mounting both listeners here closes the window; the cached
  // exit properties are the belt-and-braces half for a child that somehow already died.
  const childExited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    const done = () => resolve({ code: child.exitCode, signal: child.signalCode });
    child.once("exit", done);
    if (child.exitCode !== null || child.signalCode !== null) done();
  });
  const childClosed = new Promise<void>((resolve) => {
    child.once("close", () => resolve());
  });

  // gap-phase-boundary-differential-accounting — initialize the per-phase differential accumulator
  // with the SUITE CHILD's pid (the counter source: the child's cgroup accumulates the phase CPU).
  // `static` is the first phase (baseline → first phase-start marker). This is the ONE accumulator
  // for the whole run — its records ride the verification-round row at the end AND the crash trap.
  phaseAccount = new PhaseDifferentialAccounting(child.pid, phaseLanes);
  phaseAccount.init("static");

  // gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable — sample the suite scope
  // (memory.peak / memory.events) while it runs, so a round's peak + OOM counts survive the transient
  // scope's destruction (the unit vanishes at suite exit ⇒ `Result=oom-kill` and `memory.events` are
  // then unreadable). `scopeProvider` resolves lazily through the host adapter (the scope unit may not
  // exist yet at round start).
  let memorySampler: SuiteMemorySampler | null = null;
  // The evidence the sampler landed at stop(), kept so the concurrency dimension can be merged into the
  // SAME per-run file once the round's per-file intervals + phase windows are complete.
  let memoryEvidenceForAugment: SuiteMemoryEvidenceWritten | null = null;
  // gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls — the sampler runs on
  // EVERY round, including the ones with NO attributable scope (an un-enveloped run, or a host whose
  // adapter cannot measure). ⛔ Not gated on `useSystemdRun` any more: gating meant a blind round
  // produced NO evidence FILE at all, and 「no file」 is indistinguishable from 「the runner died before
  // teardown」 (硬规则 3b). A blind round now lands the file with every reading `unknown` + the
  // adapter's NAMED reason, which is exactly what the AC2 chain has to show.
  const runAdapter = hostResourceAdapter();
  // Why this round has no scope of its own — a NAMED reason, never an empty gap.
  const noScopeReason = !skipSystemdRun
    ? (hostResourceUnavailableReason() ?? "the host adapter reported no scope mechanism, without a reason")
    : "the suite was run UN-ENVELOPED (--no-systemd-run / a hermetic seam), so its processes share this runner's own cgroup — no scope is attributable to the suite";
  // gap-suite-memory-telemetry-…-unknown-not-zero AC4 — the OVERHEAD measurement seam: with
  // `QUAY_TEST_SUITE_MEMORY_SAMPLER=off` the sampler is not started at all, so the SAME fixture suite
  // can be timed with and without it and the delta is a real A/B rather than an assertion about one's
  // own cost. ⛔ Not a policy knob: production sets nothing and samples on every round (an unmeasured
  // round is exactly the defect this task closes), and a round run through it lands NO evidence file —
  // which is why no other test may set it.
  const samplerDisabled = process.env.QUAY_TEST_SUITE_MEMORY_SAMPLER === "off";
  memorySampler = samplerDisabled
    ? null
    : startSuiteMemorySampler({
    // The scope is resolved through the SAME host adapter that built the argv — ⛔ not a second,
    // independently-resolved cgroup path (硬规则 5b).
    adapter: runAdapter,
    scopeProvider: useSystemdRun
      ? () => runAdapter.scopeOf(child.pid as number)
      : () => unavailable<ResourceScopeHandle>(noScopeReason),
    stateDir,
    runId,
    memoryMaxBytes: useSystemdRun ? parseSystemdBytesToBytes(systemdLimits.memoryMax) : null,
    // The policy is carried ONLY when the applied ceiling IS the policy's value — an explicit seam
    // override would otherwise be documented with a deployment it did not use (the evidence would
    // claim a provenance that is false).
    memoryMaxPolicy:
      useSystemdRun && systemdLimits.memoryMax === suiteMemoryPolicy.memoryMax ? suiteMemoryPolicy : undefined,
    scopeUnit: null,
    phaseProvider: () => phaseAccount?.phase ?? "",
    // gap-suite-memory-telemetry-…-unknown-not-zero — the round's OWN plan (resolved before the spawn,
    // above) and its root: the process-tree split needs to know WHICH argv is a planned test file, and
    // the plan is the only thing that can say so (a heuristic like 「argv mentions .test.」 would count
    // a helper the runner never planned). `plannedFiles === null` ⇒ the split records itself as
    // unavailable rather than reporting 「no planned process ran」 (硬规则 3b).
    plannedFiles,
    root,
  });

  // AC5 (reason axis) — a signal-kill ⇒ red + reason=aborted (NO correctness conclusion), so the
  // inner's stop-dispatch does NOT fire on an abort. A previously-detected real failure (redDetected)
  // is never downgraded — the failure conclusion stands. abortDetected is the reason-axis marker for
  // an early-EXIT red (gap-suite-state-has-no-reason-axis-failed-aborted-infra): the suite emitted
  // an abort marker (e.g. test.sh's internal resource-gate WAIT) and never reached a correctness
  // conclusion — red + reason=aborted, NOT failed.
  let redDetected = false;
  let abortDetected = false;
  // ── suite-child liveness guards (gap-runner-no-kill-on-red-and-no-max-runtime-hang-leak AC2/AC3) ──
  // timedOut / hung are set by the max-runtime / silence timers below; both force a process-tree kill
  // so a hung suite can never leak the runner + flock. The terminal verdict maps them to reason=timeout
  // / reason=hung (a NO-correctness-conclusion outcome, same class as aborted).
  let timedOut = false;
  let hung = false;
  let lastOutputAt = Date.now();
  let redGraceTimer: NodeJS.Timeout | null = null;
  let redGraceArmed = false;
  const killChildTree = (sig: NodeJS.Signals) => {
    try {
      // Negative pid = the whole process group (detached spawn makes the child a group leader).
      process.kill(-(child.pid), sig);
    } catch { /* group already gone — nothing to kill */ }
    try {
      child.kill(sig);
    } catch { /* child already gone */ }
  };
  const killChildTreeEscalating = () => {
    killChildTree("SIGTERM");
    // Give the tree a bounded chance to exit, then force-kill.
    setTimeout(() => killChildTree("SIGKILL"), 10_000);
  };
  // Max-runtime guard: the suite's wall-clock ceiling. On fire, if the child hasn't exited, kill + mark.
  const maxRuntimeTimer = setTimeout(() => {
    if (runDone) return;
    timedOut = true;
    process.stderr.write(`full-suite-runner: suite exceeded ${Math.round(SUITE_MAX_RUNTIME_MS / 1000)}s max runtime — killing child tree, state=red reason=timeout\n`);
    killChildTreeEscalating();
  }, SUITE_MAX_RUNTIME_MS);
  // Silence guard: no suite output for SUITE_SILENCE_MS ⇒ hung (not working). Reset lastOutputAt in onLine.
  const silenceTimer = setInterval(() => {
    if (runDone) return;
    if (Date.now() - lastOutputAt > SUITE_SILENCE_MS) {
      hung = true;
      process.stderr.write(`full-suite-runner: no suite output for ${Math.round(SUITE_SILENCE_MS / 1000)}s — hung, killing child tree, state=red reason=hung\n`);
      killChildTreeEscalating();
    }
    // Adaptive interval: production (15 min silence) checks every 30s; a test with a tiny seam
    // (e.g. 800ms) needs sub-second checking — never slower than 1s, never faster than 1/2 the threshold.
  }, Math.max(1_000, Math.min(30_000, Math.floor(SUITE_SILENCE_MS / 2))));
  // gap-full-suite-state-red-no-failure-detail-static-check-invisible AC2/AC4 — static-check red
  // accumulation: set when a STATIC_CHECK_FAILURE_PATTERN line appears (a run_static_checks checker
  // failed); the machine-readable counts + violation details are captured from the stream as they
  // come (VIOLATION/summary/ratchet lines). `staticCheckDetected` + `testsSeen === 0` at exit ⇒ the
  // red came from the PRE-TEST static-check phase (test.sh aborts under set -e before running tests),
  // NOT a test failure.
  let staticCheckDetected = false;
  const staticCheckDetails: StaticCheckViolation[] = [];
  // gap-static-check-red-failures-capture-only-task-contract-shape — the FAIL-CLOSED checkers
  // (`STATIC_CHECK_FAILED: <name> exit=<rc>` lines) — the round-84 真因 a task-contract-shape-only
  // capture could not see. Accumulated on every line alongside staticCheckDetails; failures[] +
  // staticCheck.failedCheckers carry them on a static-check red (AC1/AC2).
  const failClosedCheckers: FailClosedChecker[] = [];
  // gap-static-gate-tests-not-run-machine-line — the THREE-STATE "no test result" marker
  // (`TESTS_NOT_RUN: <gate> — <cause>`, written by runner-static-gate.ts emit_tests_not_run). Kept
  // SEPARATE from staticCheckDetected on purpose: the marker must stand on its own (a stream carrying
  // ONLY this line and no test failure still concludes "not a pass"), and it must never enter the
  // failure axis — nothing failed, the test phase never existed.
  let testsNotRun: TestsNotRun | null = null;
  // notEvaluatedCheckers is declared ABOVE writeCrashTerminal (gap-meta-writesuitestate) — the crash
  // handler must be TDZ-safe even when an uncaught exception fires during bootstrap.
  let staticCheckViolations: number | null = null;
  let staticCheckTaskCount: number | null = null;
  let staticCheckCeiling: number | null = null;
  let staticCheckNewSinceBaseline: number | null = null;
  let runDone = false;
  // AC3b (gap-quality-criteria-are-point-in-time-no-trend-criteria): the ISO time the FIRST real
  // failure line flipped state to red — carried into the verification-round record so the early-RED
  // detection-latency trend (redAt − startedAt) is queryable without hand-digging logs. Null when
  // the run never went red on a real failure.
  let redAtIso: string | null = null;
  // failure-location capture: the FIRST failure line + its detail-block file context
  // (gap-red-window-dispatch-stop-should-be-shared-gate-conditional).
  const redFailures: SuiteFailure[] = [];
  let pendingFailure: SuiteFailure | null = null;
  let detailRemaining = 0;
  // gap-ac8-production-surface-billed-per-task AC3 — spec-reporter STRUCTURED attribution. The reporter
  // emits `test at <file>:<line>:<col>` immediately BEFORE its `✖ <name> (<ms>)`; the failure line
  // itself carries no path. The old code only scanned FORWARD for a path token, so with the dual
  // reporter (spec→stdout, measure-suite-reporter→stderr) an interleaved sibling file's `__PERFILE__`
  // line won the attribution (round 68: goal-store.test.mjs's AC8 red was recorded under
  // plugin/test/dispatch-gap-profile.test.mjs). `pendingSpecTestAt` is the (one-shot) identity the
  // reporter itself stated; a stale one is bounded by SPEC_TEST_AT_WINDOW lines.
  let pendingSpecTestAt: { file: string; seq: number } | null = null;
  let streamSeq = 0;
  const SPEC_TEST_AT_WINDOW = 6;
  // gap-concurrent-write-mutable-tree-false-positive-red — PROVISIONAL tree-mutation annotation at
  // EARLY-red time (memoized): the FIRST red write fires the SUITE-RED event, so it must carry the
  // concurrent-write FP-candidate annotation for the event to show it (the terminal write later
  // carries the definitive full-window comparison). Computed ONCE (a `git rev-parse` per failure
  // line would be wasteful — up to MAX_RECORDED_FAILURES writes); HEAD only advances within a round,
  // so the memo never goes stale. A non-git hermetic root yields {} (no annotation, byte-stable).
  let redMutation: { terminalCommit?: string; treeMutatedMidRound?: boolean } | null = null;
  const readRedMutation = (): { terminalCommit?: string; treeMutatedMidRound?: boolean } => {
    if (redMutation === null) {
      const m = readTreeMutation(root, verifiedCommit);
      redMutation = verifiedCommit !== undefined && m.terminalCommit !== undefined ? m : {};
    }
    return redMutation;
  };
  // AC1 (gap-quality-criteria-are-point-in-time-no-trend-criteria) — per-run metric recording.
  // Parsed from the suite's TAP summary (`# tests N`, `# cancelled N`) so the verification-round
  // record carries tests/cancelled/perTestMs — the input of the trend criterion (trend-check.ts).
  let testsSeen = 0;
  let cancelledSeen = 0;
  // testPhaseStarted — TRUE once the suite demonstrably left the pre-test static-check phase.
  // This is the phase gate the `testsSeen === 0` guard was always meant to be. It is set on
  // (a) test.sh's own "selected N files (groups=…)" test-phase-start marker, or (b) a TAP/ℹ
  // test-count summary (`testsSeen > 0`). Why a DEDICATED flag: testsSeen never incremented for
  // this repo's suite because the reporter emits `ℹ tests N` (info glyph) while the parser only
  // accepted `# tests N` — so the old `testsSeen === 0` guard was inert and STATIC_CHECK_FAILURE_
  // PATTERNS fired on TEST-FIXTURE output anywhere in the run (round-6 2026-08-09 false-red:
  // candidate-contracts.test.mjs's ANTI-DRIFT fixtures, static checks clean, 279 files passed).
  let testPhaseStarted = false;
  const onSignal = (sig: string) => {
    if (runDone || redDetected) return;
    const at = new Date().toISOString();
    // AC1/AC3 — a signal arriving BEFORE the suite log stream opens leaves a 0-byte log exactly like a
    // refusal. Guarded on `!suiteLogOpened` (after it opens, tests may have already run).
    if (!suiteLogOpened) recordSuiteNotRun(logFile, "signal-abort", `${sig} received before the suite started`);
    // gap-meta-writesuitestate — a signal abort produces no correctness conclusion, but whatever inert
    // guards were OBSERVED before the signal is a real reading: carry it (evaluated:true with names).
    // Nothing observed ⇒ field absent (⛔ never `[]` — that would claim a measured zero); meta-driver
    // then attributes it to `cause:"suite-aborted"`, ⛔ never to the writer-regression token.
    writeSuiteState({
      state: "red",
      reason: "aborted",
      ...base,
      finishedAt: toEpochSeconds(at),
      durationMs: Date.parse(at) - Date.parse(startedAt),
      ...(notEvaluatedCheckers.length > 0 ? { notEvaluatedCheckers } : {}),
    });
    process.stderr.write(
      `full-suite-runner: ${sig} received -> state=red reason=aborted (no correctness conclusion)\n`
    );
    // gap-verification-round-in-one-shot-worktree — close the one-shot worktree before exiting so a
    // signal-aborted round does not strand it.
    teardownOneShot();
    process.exit(1);
  };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);

  // Tee the suite output to the log (the outer's verification gate greps it for the
  // 判绿 markers), and flip red the instant a failure line appears (AC2).
  // manager 2026-08-10 15:1x (44% of reds zero-detail + log overwritten each round): archive the
  // PREVIOUS round's log before truncating, so a red's log survives for post-hoc diagnosis (the
  // failures[] list may be empty on the fail-closed path, but the archived log is still queryable).
  if (fs.existsSync(logFile)) {
    const archiveSuffix = new Date().toISOString().replace(/[:.]/g, "-");
    const archivePath = logFile.replace(/full-suite\.log$/, `full-suite-${archiveSuffix}.log`);
    try {
      fs.renameSync(logFile, archivePath);
      process.stderr.write(`full-suite-runner: archived previous round log -> ${archivePath}\n`);
    } catch (e) {
      process.stderr.write(`full-suite-runner: log archive failed (continuing): ${(e as Error).message}\n`);
    }
  }
  const logStream = fs.createWriteStream(logFile, { flags: "w" });
  // AC3 — the run-start marker: from here on this round's log is non-empty BY CONSTRUCTION, so
  // "0 bytes" stops being a proxy for "refused" and becomes the narrower, decidable claim "the runner
  // never reached the execution section" (process never started / died before its first write).
  // Written into the stream (⛔ not appended before the truncation above) so it survives the "w" open.
  suiteLogOpened = true;
  logStream.write(
    `${SUITE_LOG_RUN_START_PREFIX} ts=${new Date().toISOString()} runId=${runId} scope=${scope} pid=${process.pid} log=${logFile}\n`,
  );

  // AC6 (gap-no-criterion-records-its-own-cost-checker-cost-jsonl) — per-run pass/fail/cancelled
  // tallies from the TAP summary lines (`# pass N` / `# fail N` / `# cancelled N`), carried into the
  // append-only verification-round record so the suite's duration sequence is queryable by pass/fail.
  // gap-verification-round-counter-overwrites-not-sums — these are ACCUMULATORS, not last-write-wins
  // scalars: test.sh's FULL-SUITE default path runs node --test as THREE separate phases (serial →
  // lowconc → main, scripts/test.sh:1107/1127/1142), each emitting its OWN spec/TAP summary block
  // (`ℹ pass N` / `ℹ fail N` / `ℹ cancelled N`). The pre-fix `tapPass = Number(m[1])` overwrote on
  // every block, so `tests` recorded only the LAST phase's counts (~145), never the suite total
  // (~3000) — and a kill-on-red truncation that cut the stream before the final summary left
  // tests=0 while failures[] had real content (round-12, 861s, 16 failures). ACCUMULATING across
  // blocks yields the phase-sum (verified against the real reporter: each node --test process emits
  // exactly one summary block).
  let tapPass = 0;
  let tapFail = 0;
  let tapCancelled = 0;
  // gap-suite-round-pass-fail-cancel-parser-breaks-under-force-color-ansi — host FORCE_COLOR=3
  // (also COLORTERM=truecolor) forces node:test's spec reporter to emit ANSI color EVEN when its
  // stdout is redirected to a file ⇒ the summary line arrives as `\x1b[34mℹ pass N\x1b[39m` (ESC at
  // line start) and the `^[#ℹ]` summary regexes below never match (pass/fail/cancelled/tests all
  // record 0 — the #684/#685 regression). Strip ANSI CSI before matching (the same ANSI_CSI_RE
  // pane-state-classify.ts uses) so colorized AND plain summary lines both parse. The stripped
  // `summaryLine` feeds EVERY `^[#ℹ]` summary regex in onLine — the pass/fail/cancelled tallies
  // below AND the testsSeen/cancelledSeen parses further down AND runner-red-parse.ts's
  // `^[#ℹ]\s*(fail|cancelled)\s+[1-9]` red-detection patterns (isFailureLine/gateScanCause below —
  // the same family, extracted to runner-red-parse.ts by gap-ac128-hub-split-harness-concerns, 5b).
  const ANSI_CSI_RE = /\x1B\[[0-9;]*[A-Za-z]/g;
  // gap-verification-round-reason-self-contradiction — set when a GATE/SCAN failure line (a subset of
  // FAILURE_PATTERNS: __PERFILE__ passed=false / tmux-leak-scan: FAIL) flipped red. Distinct from
  // staticCheckDetected (which names the static-check gate); both feed the round-record reason axis
  // (fail=0 + a gate/scan cause ⇒ reason='gate-failed' + `gate`). null when no gate/scan line fired.
  let redGateCause: string | null = null;
  // gap-suite-red-verdict-carries-empty-failures-payload AC1 — the last stream line seen, kept for
  // the fail-closed catch-all synthesis (a generic non-zero exit with no structured failure line has
  // NO failure to extract from — the last output line is the best-effort file-context source so the
  // synthesized entry still carries a failure location for the red-window dispatch rule).
  let lastStreamLine = "";

  // gap-verification-round-missing-phase-ms-breaks-cost-attribution AC2 — accumulate the
  // `__OVERHEAD__ <phase>_ms=N` phase timings (test.sh's fixed-overhead instrumentation, emitted
  // on the FULL-SUITE default path) as the lines stream through. Keyed by the raw __OVERHEAD__
  // label (`serial_phase`, `lowconc_phase`, `main_phase`, `run_static_checks`); only labels that
  // were actually emitted are present (a truncated kill-on-red round has no main_phase line).
  const phaseMs: Record<string, number> = {};

  // gap-ceiling-floor-ms-not-landed-in-verification-round AC1/AC2/AC3 — accumulate the
  // measure-suite-reporter's `__CEILING__ <path> duration_ms=<dur> floor_ms=<floor> 封顶者/该拆`
  // lines (stream-accumulation family: the __OVERHEAD__ phaseMs above, NOT a post-hoc log re-read).
  // floorMsSeen keeps the DISTINCT group floors across capped groups (each group/phase shares one
  // floor on every __CEILING__ line — serial→lowconc→main run order ⇒ first-seen order = phase
  // order); ceilingFiles keeps every capped path in stream order. Both stay empty until a
  // __CEILING__ line actually fires — a scoped/legacy run with no reporter emits neither, and the
  // record must not fabricate them (AC3).
  const floorMsSeen: number[] = [];
  const ceilingFiles: string[] = [];
  // gap-test-detail-perfile-duration-failed AC1 — accumulate the reporter's raw
  // `__PERFILE__ duration_ms=<dur> <path> passed=<bool>` lines (stream-accumulation family, same as
  // ceilingFiles) so the round record can carry the perFile array. Raw lines are buffered and parsed
  // at finalize by parsePerFileLines (the measure-history parser) — NO regex re-implemented here
  // (drift-free: the two carriers share one parser + one normalizePerFileKey).
  const perFileLines: string[] = [];

  // gap-ac124-suite-bucket-production-carrier-benefit — the __BUCKETS__ marker test.sh emits on a
  // bucket-selected run (buckets=<P|M|P+M|full> files=<n> full=<0|1>). Only a bucket-mode run emits it
  // (the default full suite does not), so a round without the marker omits the bucket fields — the
  // same absent-field contract as the *_phase_ms fields (a reader must tolerate their absence).
  let bucketLabel: string | null = null;
  let bucketFiles: number | null = null;

  // gap-phase-boundary-differential-accounting — REAL-TIME phase-boundary detection (the runner
  // reads the monotonic cumulative counters at each boundary and records the phase that JUST
  // completed — one record per phase). The boundaries are detected from the stream markers test.sh
  // emits AT phase edges (no test.sh change needed — the reporter already emits them):
  //   - `selected N files (groups=serial)` / `overlap: running …` ⇒ static→serial boundary
  //   - `selected N files (groups=lowconc)`                       ⇒ (gap→)lowconc boundary
  //   - measure-suite-reporter `__GROUP__ …` (ONE per node --test run, AT ITS END) ⇒ that phase's
  //     node --test finished: serial→gap_serial_to_lowconc, lowconc→main, main→end
  //   - `__OVERHEAD__` burst (right after main) ⇒ main→end FALLBACK (a no-__GROUP__ reporter variant)
  //   - PHASE_OVERLAP (gap-verification-round-phases-overlap-merged; LEGACY FALLBACK
  //     QUAY_SUITE_SCHEDULER=0 only): serial+lowconc run in PARALLEL, so their __GROUP__ lines
  //     interleave and cannot be attributed to one or the other.
  //     test.sh emits `__OVERHEAD__ overlap_<phase>_done=1` right after EACH `wait`; the combined
  //     window closes (→main) only when BOTH have fired, and `overlap_<phase>_ms=N` sub-times ride
  //     the window record as overlap_sub_ms. Sequence: static → serial(window) → main → end.
  // The record sequence is static → serial → gap_serial_to_lowconc → lowconc → main → end. A child
  // that never emits any marker stays "static" and finalize() records the WHOLE round as one static
  // phase ⇒ every spawned round gets ≥1 phase record (AC4 coverage 100%, incl. red/abort rounds).
  let phaseNodeActive = false; // a phase's node --test is the current stream producer (its __GROUP__ closes it)
  let overlapPhaseActive = false; // the QUAY_PHASE_OVERLAP combined serial+lowconc window is active
  // gap-suite-scheduler-legacy-phase-splitting-cleanup: overlapPhaseActive / phaseOverlapRan
  // below are LEGACY-FALLBACK observability — they read `overlap: running` /
  // `overlap_<phase>_done=1` markers that ONLY the QUAY_SUITE_SCHEDULER=0 phased path emits; under
  // the unified scheduler these stay false/null (the fields stay absent).
  // gap-phase-overlap-field-always-false-negative — LATCHED (never reset): the suite ACTUALLY ran
  // the overlap scheduling. Unlike overlapPhaseActive (a transient window state that resets to false
  // when the window closes), this latches true the moment test.sh emits `overlap: running` and stays
  // true through finalize() so the round record's phase_overlap field reflects what REALLY ran — not
  // the runner's own process.env.QUAY_PHASE_OVERLAP, which the production chain (fan-in-execute.js)
  // never sets (the env knob defaults to 1 only INSIDE test.sh, invisible to this parent process).
  let phaseOverlapRan = false;
  let mainClosed = false; // the main→end boundary already fired
  // gap-verification-round-phases-overlap-merged — on the overlap path test.sh emits
  // `__OVERHEAD__ overlap_<phase>_done=1` right after EACH parallel phase's `wait`. The window
  // closes only when BOTH have fired (then main starts); per-process sub-times (`overlap_<phase>_ms`)
  // ride the window record as overlap_sub_ms so serial/lowconc stay distinguishable.
  let overlapSerialDone = false;
  let overlapLowconcDone = false;
  const phaseMarkerSerialStart = /^selected \d+ files?\s+\(groups=serial\)/;
  const phaseMarkerLowconcStart = /^selected \d+ files?\s+\(groups=lowconc\)/;
  const phaseMarkerOverlap = /^overlap:\s+running/;
  const phaseGroupEnd = /^__GROUP__\s+/;
  const phaseOverheadBurst = /^__OVERHEAD__\s+/;
  const phaseOverlapSubMs = /^__OVERHEAD__\s+overlap_(?:serial|lowconc)_ms=\d+/;
  const phaseOverlapSerialDone = /^__OVERHEAD__\s+overlap_serial_done=1/;
  const phaseOverlapLowconcDone = /^__OVERHEAD__\s+overlap_lowconc_done=1/;
  const phaseOverlapDone = /^__OVERHEAD__\s+overlap_(?:serial|lowconc)_done=1/;
  // gap-mechanical-fan-in-loses-per-phase-accounting — the UNIFIED SCHEDULER path (the default since
  // gap-suite-dynamic-waterline-scheduler) runs serial/lowconc/main CONCURRENTLY via the group-budget
  // waterline, so it emits NO `selected N files (groups=serial|lowconc)` serial-phase markers — the
  // legacy boundaries above never fire and the whole concurrent test window collapses into ONE lanes=1
  // "static" phase (the record then claims a ~47s serial run while the real suite ran minutes at
  // laneCount — the record and the run diverged, and the main-phase PSI went dark). Its real markers are
  // test.sh's `scheduler: unified group-budget scheduler …` (the test window START) and the scheduler's
  // own `__OVERHEAD__ <group>_phase_ms` group-close burst (the test window END). The scheduler's
  // serial/lowconc/main groups OVERLAP, so there is no honest per-group differential — the whole
  // concurrent window is ONE "main" phase at laneCount (its psi is the window's psi), with the
  // per-group walls still carried by the *_phase_ms fields (unchanged). `scheduler_ms` is the scheduler's
  // own always-emitted total-wall marker — the main→end fallback when main never closes (e.g. a bucket
  // with no main-group files).
  let schedulerActive = false; // the unified scheduler path is the current stream producer
  const schedulerStartRe = /^scheduler:\s+unified group-budget scheduler/;
  const schedulerMainDoneRe = /^__OVERHEAD__\s+main_phase_ms=/;
  const schedulerEndRe = /^__OVERHEAD__\s+scheduler_ms=/;
  // gap-suite-main-overlaps-load-sensitive-tail-experiment — test.sh's tail-overlap watcher announces
  // its fire on the stream. Distinct from the __OVERHEAD__ family (which the phase boundary machine
  // treats as the end-of-round burst) so a mid-window fire can never prematurely close the overlap
  // window. lanes = the early-start concurrency (the knob value); load = /proc/loadavg 1-min at fire
  // time (the observed total load during the overlap), absent when unreadable.
  const mainTailOverlapRe = /^main-tail-overlap:\s+lanes=(\d+)(?:\s+load=(\S+))?/;

  // gap-verification-round-observability-holes AC1 — `lock_wait_ms` = the flock-wait the suite paid
  // before it acquired one of the S single-flight slots. The runner does NOT take the lock itself (it
  // spawns test.sh, which serializes the node --test workers); the two timestamps are test.sh's own
  // stream markers — `== single-flight lock …` (the acquire START, emitted BEFORE the `flock -n` try)
  // and `scripts/test.sh: acquired full-suite single-flight slot …` (the acquire END). The diff is the
  // flock wait: ~0 when a slot was free (the non-blocking try is µs), and the bounded `flock -w 1` wait
  // when all S slots were held. This is the value the pre-fix gap (r253 wall=1825s phases=952s
  // gap=873s=48% — a suite that WAITED on the lock looked like a slow suite) could not attribute.
  // Absent on scoped runs (no lock taken) and on lock-timeout aborts (no `acquired` marker — the round
  // is `reason=aborted`, and `waited <N>s` rides the abort line instead).
  let lockWaitStartMs: number | null = null;
  let lockWaitMs: number | null = null;
  const lockAcquireStartRe = /^== single-flight lock\b/;
  const lockAcquiredRe = /^scripts\/test\.sh: acquired full-suite single-flight slot\b/;

  const onLine = (line: string) => {
    logStream.write(line + "\n");
    streamSeq += 1;
    // Keep the last non-empty stream line for the fail-closed catch-all synthesis (AC1).
    if (line.trim()) lastStreamLine = line;
    // gap-ac8-production-surface-billed-per-task AC3 — remember the identity the reporter stated for
    // the NEXT `✖ <name> (<ms>)` line (`test at <file>:<line>:<col>`, emitted on stdout immediately
    // before it). Out-of-repo / unreadable paths leave it unset (⛔ no fabricated attribution).
    {
      const testAt = specTestAtFile(line);
      if (testAt !== null) {
        const rel = normalizeFailureFile(testAt, root);
        if (rel) pendingSpecTestAt = { file: rel, seq: streamSeq };
      }
    }
    // gap-verification-round-observability-holes AC1 — time the flock wait from test.sh's own
    // lock-acquire markers. First marker wins; the acquired marker closes it. Independent of the
    // phase/verdict machinery below (pure addition — it cannot flip the verdict).
    if (lockWaitStartMs === null && lockAcquireStartRe.test(line)) {
      lockWaitStartMs = Date.now();
    } else if (lockWaitStartMs !== null && lockWaitMs === null && lockAcquiredRe.test(line)) {
      lockWaitMs = Math.max(0, Date.now() - lockWaitStartMs);
    }
    // gap-phase-boundary-differential-accounting — the phase-boundary state machine (reads the
    // cumulative counters at each boundary and records the completed phase). Pure addition: it
    // cannot flip the verdict, and a boundary-detection failure only affects the `phases` field.
    if (phaseAccount) {
      if (schedulerStartRe.test(line)) {
        // gap-mechanical-fan-in-loses-per-phase-accounting — the unified scheduler's test window
        // START. static→main (the concurrent window is ONE "main" phase at laneCount; its psi is the
        // window's psi). Latching schedulerActive makes every subsequent line skip the legacy
        // serial-phase machine below — its `selected N files (groups=…)` / `__GROUP__` boundaries do
        // not exist on the scheduler path and would otherwise close main→end at the FIRST group close
        // (serial closes first, so main would be recorded as a ~0s stub).
        phaseAccount.boundary("main");
        schedulerActive = true;
        phaseNodeActive = false;
        overlapPhaseActive = false;
      } else if (schedulerActive) {
        // Scheduler path owns the stream: the only boundaries left are main→end at the main group's
        // close (`__OVERHEAD__ main_phase_ms=`) or — when main never ran — the scheduler's own total
        // wall marker (`__OVERHEAD__ scheduler_ms=`). Everything else (__PERFILE__ / __GROUP__ /
        // __OVERHEAD__ <serial|lowconc>_phase_ms) is concurrent-window noise, not a phase boundary.
        if (!mainClosed && (schedulerMainDoneRe.test(line) || schedulerEndRe.test(line))) {
          phaseAccount.boundary("end");
          mainClosed = true;
        }
      } else if (phaseMarkerSerialStart.test(line)) {
        // static→serial (sequential path). Closes whatever phase was open (static, or a gap if the
        // previous phase's __GROUP__ already fired) and opens serial.
        phaseAccount.boundary("serial");
        phaseNodeActive = true;
        overlapPhaseActive = false;
      } else if (phaseMarkerOverlap.test(line)) {
        // static→ the combined serial+lowconc window (QUAY_PHASE_OVERLAP). The window's per-process
        // __GROUP__ lines are NOT boundaries (the other process is still running); it closes when
        // BOTH of test.sh's `overlap_<phase>_done=1` markers have fired (gap-verification-round-
        // phases-overlap-merged), falling back to the __OVERHEAD__ burst on a marker-less truncation.
        // test.sh itself reports lowconc_phase_ms=0 on overlap (subsumed).
        phaseAccount.boundary("serial");
        phaseNodeActive = false;
        overlapPhaseActive = true;
        phaseOverlapRan = true;
      } else if (phaseMarkerLowconcStart.test(line)) {
        // (serial or gap_serial_to_lowconc)→lowconc.
        phaseAccount.boundary("lowconc");
        phaseNodeActive = true;
      } else if (phaseOverlapSubMs.test(line)) {
        // gap-verification-round-phases-overlap-merged — the overlap sub-time markers
        // (`__OVERHEAD__ overlap_serial_ms=N` / `overlap_lowconc_ms=N`, emitted by test.sh right
        // after each parallel phase's `wait`) arrive WHILE the window is still open. They are NOT
        // the end-of-round __OVERHEAD__ burst — consume them here so the burst branch below cannot
        // fire mid-window. They are accumulated into phaseMs by the overheadM parse and attached to
        // the window record when both done-markers fire.
      } else if (phaseOverlapDone.test(line)) {
        // gap-verification-round-phases-overlap-merged — test.sh's explicit per-phase completion
        // markers on the overlap path. serial+lowconc run in PARALLEL, so the stream's __GROUP__
        // lines cannot be attributed to one or the other (they interleave); test.sh therefore emits
        // `__OVERHEAD__ overlap_<phase>_done=1` right after EACH `wait`. The combined window closes
        // only when BOTH have fired — only then does main start (the window's own __GROUP__ lines
        // remain ignored: overlapPhaseActive is still true when they arrive).
        if (overlapPhaseActive) {
          if (phaseOverlapSerialDone.test(line)) overlapSerialDone = true;
          if (phaseOverlapLowconcDone.test(line)) overlapLowconcDone = true;
          if (overlapSerialDone && overlapLowconcDone) {
            // Both parallel phases finished — close the overlap window (recorded as "serial", the
            // test.sh serial_phase_ms semantics: lowconc subsumed into the window) and open main.
            // The per-process sub-times ride overlap_sub_ms on the window record so the serial and
            // lowconc contributions stay recoverable (AC1/AC2 — 不得再合成一桶; AC3 — the partition
            // still sums to ≈ durationMs because the window is ONE wall segment).
            phaseAccount.boundary("main");
            const windowRec = phaseAccount.records[phaseAccount.records.length - 1];
            if (windowRec && windowRec.phase === "serial") {
              // The overheadM parse strips the trailing `_ms` (the greedy label backtracks to let
              // `_ms=` match), so `overlap_serial_ms=N` lands in phaseMs as `overlap_serial`.
              const sMs = phaseMs.overlap_serial;
              const lMs = phaseMs.overlap_lowconc;
              if (typeof sMs === "number" || typeof lMs === "number") {
                windowRec.overlap_sub_ms = {
                  ...(typeof sMs === "number" ? { serial_ms: sMs } : {}),
                  ...(typeof lMs === "number" ? { lowconc_ms: lMs } : {}),
                };
              }
            }
            overlapPhaseActive = false;
            overlapSerialDone = false;
            overlapLowconcDone = false;
          }
        }
      } else if (phaseGroupEnd.test(line)) {
        if (overlapPhaseActive) {
          // serial+lowconc run in parallel — each emits its own __GROUP__; do NOT close the combined
          // window on the first one (the other is still running). It closes at the __OVERHEAD__ burst.
        } else if (phaseNodeActive) {
          // A phase's node --test just finished: serial→gap, lowconc→main.
          if (phaseAccount.phase === "serial") {
            phaseAccount.boundary("gap_serial_to_lowconc");
          } else if (phaseAccount.phase === "lowconc") {
            phaseAccount.boundary("main");
          }
          phaseNodeActive = false;
        } else if (phaseAccount.phase === "main") {
          // main's own __GROUP__ (phaseNodeActive is false during main) ⇒ main→end.
          phaseAccount.boundary("end");
          mainClosed = true;
        } else if (phaseAccount.phase === "lowconc") {
          // A __GROUP__ fired for lowconc but phaseNodeActive was already false (e.g. the start
          // marker was missed) — close lowconc→main.
          phaseAccount.boundary("main");
        } else if (phaseAccount.phase === "gap_serial_to_lowconc") {
          // LOWCONC IS EMPTY (its start marker never fired): this __GROUP__ is MAIN's. The gap
          // record opened at serial's __GROUP__ actually spans the MAIN interval — repair it to
          // "main" (its wall/cpu ARE main's) and close main→end.
          phaseAccount.replacePhase("main");
          phaseAccount.boundary("end");
          mainClosed = true;
        }
      } else if (phaseOverheadBurst.test(line) && !mainClosed) {
        // The __OVERHEAD__ burst fires right after main completes. On the sequential path this is
        // the main→end FALLBACK (a reporter variant that emitted no __GROUP__); on the overlap path
        // it closes the combined serial+lowconc window.
        if (overlapPhaseActive) {
          phaseAccount.boundary("end");
          overlapPhaseActive = false;
          mainClosed = true;
        } else if (phaseNodeActive && phaseAccount.phase === "lowconc") {
          // The lowconc __GROUP__ was missed — the burst is both the lowconc→main and main→end
          // boundary (approximate; the burst carries the exact wall timings for the reader).
          phaseAccount.boundary("main");
          phaseAccount.boundary("end");
          phaseNodeActive = false;
          mainClosed = true;
        } else if (phaseAccount.phase === "main") {
          phaseAccount.boundary("end");
          mainClosed = true;
        } else if (phaseAccount.phase === "lowconc") {
          phaseAccount.boundary("main");
          phaseAccount.boundary("end");
          mainClosed = true;
        } else if (phaseAccount.phase === "gap_serial_to_lowconc") {
          // LOWCONC IS EMPTY (its start marker never fired) — the gap record spans the MAIN
          // interval; repair it to "main" and close main→end.
          phaseAccount.replacePhase("main");
          phaseAccount.boundary("end");
          mainClosed = true;
        }
      }
    }
    // NOTE (# vs ℹ): test.sh's dual-reporter config (scripts/test.sh:204-207) puts node:test's
    // built-in spec reporter on stdout, which emits the info-glyph forms `ℹ pass N` / `ℹ fail N` /
    // `ℹ cancelled N` — NOT the TAP `# pass N` forms — so the old `#`-only regexes never matched
    // and verification-round.jsonl recorded tests/pass/fail=0 for every round (green AND red). Same
    // family as the testsSeen `# tests` fix (42aad5fe); accept both prefixes.
    // gap-verification-round-counter-overwrites-not-sums — ACCUMULATE (+=) instead of overwrite (=):
    // one summary block per node --test phase, and the verification-round `tests` must be the SUM
    // across the phases that actually ran, never just the last phase's block (see the AC6 decl above).
    const summaryLine = line.replace(ANSI_CSI_RE, "");
    const passM = summaryLine.match(/^[#ℹ]\s*pass\s+(\d+)/);
    if (passM) tapPass += Number(passM[1]);
    const failM = summaryLine.match(/^[#ℹ]\s*fail\s+(\d+)/);
    if (failM) tapFail += Number(failM[1]);
    const cancelledM = summaryLine.match(/^[#ℹ]\s*cancelled\s+(\d+)/);
    if (cancelledM) tapCancelled += Number(cancelledM[1]);
    // gap-verification-round-missing-phase-ms-breaks-cost-attribution AC2 — the fixed-overhead
    // phase timings (`__OVERHEAD__ <phase>_ms=N`, test.sh:909-918). Same stream-accumulation family
    // as tapPass/tapFail above (NOT a post-hoc log re-read — the logStream buffer may not be
    // flushed at append time, and the stream already carries the identical lines the log gets).
    // Allow the optional ` partial=1` suffix (test.sh's _oh_emit_p SIGTERM/EXIT partial fallback
    // emits `__OVERHEAD__ <segment>_ms=N partial=1` — the old `_ms=(\d+)$` anchor missed it and the
    // line fell through to failures[] as a false red, round 137 __OVERHEAD__ build_dist_ms=479).
    const overheadM = line.match(/^__OVERHEAD__\s+([A-Za-z0-9_]+)_ms=(\d+)(?:\s+partial=1)?$/);
    if (overheadM) phaseMs[overheadM[1]] = Number(overheadM[2]);
    // gap-ceiling-floor-ms-not-landed-in-verification-round AC1/AC2 — parse the reporter's
    // `__CEILING__ <path> duration_ms=<dur> floor_ms=<floor> 封顶者/该拆` line (^ anchored — the
    // ^__PERFILE__ self-match family: a PASSING test whose NAME quotes the shape is ✔-prefixed and
    // must not match). Non-greedy path capture up to ` duration_ms=` keeps the path verbatim as the
    // reporter emitted it (full path, no normalization — AC2 no-drift contract); floor_ms is the
    // group floor, identical on every __CEILING__ line of that group.
    const ceilingM = line.match(/^__CEILING__\s+(.+?)\s+duration_ms=(\d+(?:\.\d+)?)\s+floor_ms=(\d+(?:\.\d+)?)/);
    if (ceilingM) {
      ceilingFiles.push(ceilingM[1]);
      const floor = Number(ceilingM[3]); // group 2 is duration_ms; group 3 is floor_ms
      if (!floorMsSeen.includes(floor)) floorMsSeen.push(floor);
    }
    // gap-test-detail-perfile-duration-failed AC1 — buffer the reporter's per-file line (a REAL
    // reporter line starts column-0 with `__PERFILE__ duration_ms=…`; a PASSING test whose NAME
    // quotes the shape is ✔-prefixed and must NOT be buffered — the same ^-anchored self-match family
    // the ceiling parse above and runner-red-parse's isFailureLine both guard). The precise parse
    // (regex + normalizePerFileKey + duration>0) is parsePerFileLines' job at finalize.
    if (line.startsWith("__PERFILE__ ")) perFileLines.push(line);
    // gap-ac124-suite-bucket-production-carrier-benefit — parse test.sh's __BUCKETS__ marker
    // (bucket-selected runs only). buckets is the canonical label (P|M|P+M|full); files is the
    // selected file count. First marker wins (test.sh emits exactly one).
    if (bucketLabel === null) {
      const bucketM = line.match(/^__BUCKETS__\s+buckets=(\S+)\s+files=(\d+)\s+full=([01])/);
      if (bucketM) {
        bucketLabel = bucketM[1];
        bucketFiles = Number(bucketM[2]);
      }
    }
    // gap-full-suite-state-red-no-failure-detail-static-check-invisible AC2/AC4 — accumulate
    // static-check detail lines on EVERY line (the `VIOLATION:` / summary / ratchet lines appear
    // even on passing runs; they only become failure-relevant when a STATIC_CHECK_FAILURE_PATTERN
    // line fires below). The machine-readable counts are captured here so the state write at red
    // time carries them without re-reading the log.
    const staticDetail = extractStaticCheckDetail(line);
    if (staticDetail) {
      if (staticDetail.violation) staticCheckDetails.push(staticDetail.violation);
      if (staticDetail.violations !== undefined) staticCheckViolations = staticDetail.violations;
      if (staticDetail.taskCount !== undefined) staticCheckTaskCount = staticDetail.taskCount;
      if (staticDetail.ceiling !== undefined) staticCheckCeiling = staticDetail.ceiling;
      if (staticDetail.newSinceBaseline !== undefined) staticCheckNewSinceBaseline = staticDetail.newSinceBaseline;
    }
    // gap-static-check-red-failures-capture-only-task-contract-shape — accumulate FAIL-CLOSED
    // checker lines (`STATIC_CHECK_FAILED: <name> exit=<rc>`, checker-cost-lib). A fail-closed
    // checker is the 真因 of a static-check red but emits NO VIOLATION detail line — the old
    // capture (task-contract shapes only) recorded ZERO entries for it. Accumulate on every line
    // (same as staticCheckDetails); only failure-relevant when the failure marker fires below.
    const failClosed = extractFailClosedChecker(line);
    if (failClosed) failClosedCheckers.push(failClosed);
    // gap-not-evaluated-checkers-never-persisted — accumulate INERT checkers on every line (same as
    // failClosed). NOT failure-relevant: an inert checker exits 0, so it never sets staticCheckDetected
    // and never aborts the suite — it is captured purely so the terminal state names it.
    const notEvaluated = extractNotEvaluatedChecker(line);
    if (notEvaluated) notEvaluatedCheckers.push(notEvaluated);
    // gap-static-gate-tests-not-run-machine-line — THE one read of the three-state marker. Captured
    // verbatim (gate + raw line) and consumed by the verdict: a round carrying it can never be green,
    // and the terminal state names `testsRan:false` so "no test result" is not read as a pass.
    const testsNotRunMarker = extractTestsNotRun(line);
    if (testsNotRunMarker) testsNotRun = testsNotRunMarker;
    // Enrich a pending failure with its file context (TAP detail block / stack frames follow the
    // `not ok` line; the file is NOT on the failure line itself). Best-effort, bounded lookahead.
    if (pendingFailure && detailRemaining > 0) {
      detailRemaining--;
      if (!pendingFailure.file) {
        const f = extractFailureFile(line, root);
        if (f) {
          // Enrich with the KNOWN-LOAD-SENSITIVE partition once the file context resolves, and
          // update the failure in redFailures in place so the state carries it (AC3).
          const enriched = enrichFailure({ ...pendingFailure, file: f });
          pendingFailure.file = f;
          const idx = redFailures.indexOf(pendingFailure);
          if (idx !== -1) redFailures[idx] = enriched;
          // file found — re-write state so the SUITE-RED event carries it (idempotent).
          writeSuiteState({ state: "red", reason: "failed", ...base, finishedAt: null, durationMs: null, ...segmentedFailureFields(redFailures), ...readRedMutation() });
        }
      }
      if (detailRemaining <= 0) pendingFailure = null;
    }
    // AC1 — TAP summary parsing: `# tests N` / `# cancelled N` (node:test emits these on the
    // stream regardless of pass/fail). Fires on every line; a later summary overwrites an earlier
    // one (TAP prints exactly one summary, but a failing worker may print its own before the root).
    const testsMatch = /^[#ℹ]\s*tests\s+(\d+)/.exec(summaryLine);
    if (testsMatch) testsSeen = Number(testsMatch[1]);
    // test.sh prints "selected N files (groups=…)" exactly when the node --test phase starts; a
    // test-count summary (testsSeen > 0) is the TAP-side proof. Either ⇒ past the static-check
    // phase ⇒ the static-check patterns below must not fire (test fixtures can legitimately print
    // "FAIL: N violation(s)" — candidate-contracts.test.mjs's ANTI-DRIFT hard-fail fixtures).
    if (/^selected \d+ files?\b/.test(line) || testsSeen > 0) testPhaseStarted = true;
    const cancelledMatch = /^[#ℹ]\s*cancelled\s+(\d+)/.exec(summaryLine);
    if (cancelledMatch) cancelledSeen = Number(cancelledMatch[1]);
    lastOutputAt = Date.now(); // silence guard: any suite output (even a failure line) proves liveness
    if (isFailureLine(summaryLine)) {
      // gap-verification-round-reason-self-contradiction — record the gate/scan identity (if this
      // line is a __PERFILE__ passed=false / tmux-leak-scan: FAIL subset pattern) so the round
      // record can name WHICH gate failed when fail=0. First-wins (a round that hits both keeps the
      // first cause — the round record names one gate).
      if (!redGateCause) redGateCause = gateScanCause(summaryLine);
      // manager 2026-08-10 15:2x (failures[] structurally capped at 1): redFailures.push used to sit
      // inside the !redDetected guard, so after the FIRST failure line flipped redDetected=true, every
      // subsequent failure line was skipped — a round's record named only 1 of its N failures (r240
      // TAP fail=7 but failures[] had 1). Red DETECTION still flips once (redDetected, redAtIso, the
      // grace timer, stop-dispatch semantics all unchanged); the push now runs for EVERY failure line,
      // capped to keep a pathological round from unbounded growth.
      if (!redDetected) {
        redDetected = true;
        // AC2 kill-on-red (人 2026-08-12 裁定①：默认 OFF — 早杀把「在飞于杀死时刻」的文件记成 passed=false，
        // 污染失败集；显式 QUAY_TEST_KILL_ON_RED=1 才启用 hung-child 兜底杀)。关闭时红仍即时翻 state=red
        // reason=failed + 记 failures，但套件继续跑到自然结束（未截断的失败集）。
        if (KILL_ON_RED && !redGraceArmed) {
          redGraceArmed = true;
          const rescheduleOrKill = () => {
            if (runDone) return;
            // manager 2026-08-10 15:1x (gap-phase-order-serial-lowconc-before-main × kill-on-red): the
            // red grace timer must only kill a HUNG child (no new output for RED_GRACE_MS), not one that
            // is still producing results. test.sh:956 runs phases EVEN IF a later phase fails ("report
            // all failures" — round-95 AC3); the runner's unconditional kill-on-red cancelled that when a
            // serial/lowconc file reds FIRST, so the main phase (281 files, 89% of the suite) never ran.
            // lastOutputAt is updated on EVERY line (the silence guard), so "still producing" = fresh.
            // If the subtree is still emitting output, reschedule the grace window instead of killing
            // (the run will finish main and land its real red at the terminal write). A truly hung child
            // (no output for RED_GRACE_MS) still escalates the kill — the round-164 flock-leak protection
            // is preserved.
            if (Date.now() - lastOutputAt < RED_GRACE_MS) {
              redGraceTimer = setTimeout(rescheduleOrKill, RED_GRACE_MS);
              return;
            }
            process.stderr.write(`full-suite-runner: red conclusion but suite child is silent for ${Math.round(RED_GRACE_MS / 1000)}s — killing child tree (kill-on-red, AC2)\n`);
            killChildTreeEscalating();
          };
          redGraceTimer = setTimeout(rescheduleOrKill, RED_GRACE_MS);
        }
        // AC3b — timestamp the red flip (the early-RED detection-latency observation point).
        redAtIso = new Date().toISOString();
      }
      // AC2 — mark RED immediately, while the run is still in progress. reason=failed (AC5: this
      // IS a real failure — the stop-dispatch signal). Record the failure LINE (the 判定信息 —
      // which test failed is already known) + open a short detail lookahead for the file context.
      // A file on the failure line itself (vitest `❯ <file>`) is captured now; TAP detail-block files
      // are captured by the lookahead.
      // ⛔ gap-ac8-production-surface-billed-per-task AC3: a spec-reporter per-test failure
      // (`✖ <name> (<ms>)`) gets its file ONLY from the structured `test at` line the reporter emitted
      // immediately before it. Forward lookahead is DISABLED for that shape: with the dual reporter it
      // can walk into an interleaved sibling file's lines and bill the red to the wrong file (round 68:
      // goal-store AC8 → plugin/test/dispatch-gap-profile.test.mjs). No `test at` ⇒ no file (unknown),
      // never a guess from the test NAME's own path tokens.
      const specName = specFailureTestName(summaryLine);
      let failureFile: string | undefined;
      if (specName !== null) {
        if (pendingSpecTestAt !== null && streamSeq - pendingSpecTestAt.seq <= SPEC_TEST_AT_WINDOW) {
          failureFile = pendingSpecTestAt.file;
        }
        pendingSpecTestAt = null; // one-shot: one `test at` prefaces exactly one `✖` line
      } else {
        failureFile = extractFailureFile(summaryLine, root);
      }
      const failure: SuiteFailure = enrichFailure({ line: summaryLine, ...(failureFile === undefined ? {} : { file: failureFile }) });
      if (redFailures.length < MAX_RECORDED_FAILURES) redFailures.push(failure);
      pendingFailure = failure;
      detailRemaining = specName === null ? 15 : 0;
      if (!redAtIso) redAtIso = new Date().toISOString();
      writeSuiteState({
        state: "red",
        reason: "failed",
        ...base,
        finishedAt: null,
        durationMs: null,
        ...segmentedFailureFields(redFailures),
        // gap-concurrent-write-mutable-tree-false-positive-red — provisional FP-candidate annotation
        // (memoized): if the tree was ALREADY mutated when the failure flipped red, the SUITE-RED
        // event carries concurrentWrite=true (the terminal write later has the definitive comparison).
        ...readRedMutation(),
      });
      process.stderr.write(
        `full-suite-runner: FAILURE detected on stream -> state=red reason=failed (run still in progress)\n  ${line}\n`
      );
    } else if (!redDetected && !staticCheckDetected && !testPhaseStarted && isStaticCheckFailureLine(line)) {
      // gap-full-suite-state-red-no-failure-detail-static-check-invisible AC2/AC3/AC4 — a STATIC-
      // CHECK failure (run_static_checks aborted the suite before the test phase): write red +
      // reason=static-check EARLY (same early-red property test failures get), with the machine-
      // readable counts + ceiling + violation details already accumulated. A real test failure line
      // is never downgraded (the isFailureLine branch above wins); `testsSeen === 0` guards that
      // this is genuinely the pre-test static-check phase, not test output shaped like a checker.
      staticCheckDetected = true;
      const staticFailures: SuiteFailure[] = buildStaticCheckFailures(staticCheckDetails, failClosedCheckers);
      writeSuiteState({
        state: "red",
        reason: "static-check",
        ...base,
        finishedAt: null,
        durationMs: null,
        // gap-static-gate-tests-not-run-machine-line — this early-red shape is reached ONLY before
        // the test phase (`!testPhaseStarted` guard above): tests have not run, and this write is the
        // first record a reader can see. Carry the third state here too, not just on the terminal write.
        testsRan: false,
        // gap-concurrent-write-mutable-tree-false-positive-red — provisional FP-candidate annotation
        // (memoized), same as the test-failure early-red write.
        ...readRedMutation(),
        staticCheck: {
          violations: staticCheckViolations,
          taskCount: staticCheckTaskCount,
          ceiling: staticCheckCeiling,
          newSinceBaseline: staticCheckNewSinceBaseline,
          details: staticCheckDetails,
          // gap-static-check-red-failures-capture-only-task-contract-shape AC2 — the fail-closed
          // checkers (round-84 真因) separated from the violation `details`.
          failedCheckers: failClosedCheckers,
        },
        failures: staticFailures,
      });
      process.stderr.write(
        `full-suite-runner: STATIC-CHECK violation detected on stream -> state=red reason=static-check (run still in progress)\n  ${line}\n`
      );
    } else if (!redDetected && !abortDetected && isAbortLine(line)) {
      // AC5 reason axis (gap-suite-state-has-no-reason-axis-failed-aborted-infra AC1/AC3): an ABORT
      // marker on the stream (e.g. test.sh's internal resource-gate WAIT fail-closed — the suite
      // exited in seconds WITHOUT running tests) means NO correctness conclusion: red + reason=aborted,
      // NOT failed. A real failure line is never downgraded (the `!redDetected` guard). A later real
      // failure line still upgrades to failed (the first branch checks redDetected, not abortDetected).
      abortDetected = true;
      writeSuiteState({ state: "red", reason: "aborted", ...base, finishedAt: null, durationMs: null });
      process.stderr.write(
        `full-suite-runner: ABORT marker detected on stream -> state=red reason=aborted (no correctness conclusion)\n  ${line}\n`
      );
    }
  };

  const outRl = readline.createInterface({ input: child.stdout });
  const errRl = readline.createInterface({ input: child.stderr });
  outRl.on("line", onLine);
  errRl.on("line", onLine);

  let spawnError: Error | null = null;
  child.on("error", (err) => {
    spawnError = err;
    redDetected = true;
    // AC5 (reason axis) — a spawn error means the suite never ran: NO correctness conclusion.
    writeSuiteState({
      state: "red",
      reason: "aborted",
      ...base,
      finishedAt: null,
      durationMs: null,
    });
    process.stderr.write(`full-suite-runner: spawn error -> state=red reason=aborted\n  ${String(err)}\n`);
  });

  // ── the round is gated on the DIRECT child's `exit`, not on an unbounded `close` ─────────────────
  // `close` ALSO requires EOF on our stdio pipes, so a leaked descendant that inherited them keeps
  // `close` pending FOREVER — the measured 18h round: the runner itself never got past this await.
  // So: wait for `exit` (which always fires when the direct child dies), linger briefly (a normally
  // closing child drains its pipes in milliseconds — zero added latency in the no-leak case), then
  // sweep the suite's own process group. A survivor can no longer hold the round hostage.
  const exit = await childExited;
  const exitCode = exit.code;
  const suitePgid = child.pid;
  let closedAfterExit = false;
  const closed = childClosed.then(() => { closedAfterExit = true; });
  await Promise.race([closed, leakSweepDelay(LEAK_SWEEP_LINGER_MS)]);
  const leakSweep: LeakSweepResult =
    suitePgid === undefined ? { leaked: [], reaped: true } : await reapLeakedSuiteProcesses(suitePgid);
  const leakedProcesses = leakSweep.leaked;
  if (!closedAfterExit) {
    // The sweep has emptied the group, so `close` should follow promptly; bound it anyway (a pipe
    // holder outside our group cannot be seen, but it must not be able to hang the round either).
    await Promise.race([closed, leakSweepDelay(LEAK_SWEEP_CLOSE_BOUND_MS)]);
    try { child.stdout?.destroy(); } catch { /* already closed */ }
    try { child.stderr?.destroy(); } catch { /* already closed */ }
  }
  // The CLEAN half of the reading is durable here (not as a second state key — the green key set is
  // pinned): round after round, the sweep self-reports that it ran and what it found.
  process.stderr.write(
    `full-suite-runner: leak sweep — ${leakedProcesses.length} survivor(s) in the suite's own process group ${suitePgid} (reaped=${leakSweep.reaped})\n`,
  );
  if (leakedProcesses.length > 0) {
    process.stderr.write(
      `full-suite-runner: LEAKED ${leakedProcesses.length} process(es) in the suite's own process group ${suitePgid} ` +
        `(reaped=${leakSweep.reaped}) -> the round is not-evaluated, NOT green:\n` +
        leakedProcesses
          .map((p) => `  pid=${p.pid} ppid=${p.ppid} startedAt=${p.startedAt ?? "unknown"} cwd=${p.cwd ?? "unknown"} cmd=${p.cmdline}\n`)
          .join(""),
    );
  }

  // gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable — take the FINAL cgroup reading
  // (peak / memory.events) before the transient scope unit is destroyed, and land the per-run evidence
  // file `<state-dir>/suite-memory-evidence-<runId>.json`. Best-effort: capture must never fail the run.
  // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC8 — the reading is
  // ALSO consumed by the verdict (it used to be written to a side file and never read): `oomKill > 0`
  // means the suite scope really OOM-killed processes during THIS round, so the round can never be green.
  let oomKillReading: number | "unknown" = "unknown";
  // gap-suite-oom-events-local-vs-hierarchical — the DESCENDANT share is report-only: it is never fed
  // to the verdict (⛔ not even as a second trigger), so a fixture's deliberate OOM nested under the
  // suite's cgroup can never make the round `oom-killed`.
  let oomKillDescendantsReading: number | "unknown" = "unknown";
  // AC9 — 「这一维**试过**读没有」是独立取值：没被 scope 包住的一轮（非 systemd 路径，历史上就不带
  // `scope_unit`/`cpu_time_s`）**没有** telemetry 这一维（缺键 ≠ unknown）；被包住却一次都没读到才是
  // `unknown`。⛔ 两者不得压平。
  let telemetryAttempted = false;
  if (memorySampler) {
    // gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls — the sampler now
    // exists on EVERY round (so a blind round still lands an evidence FILE), but telemetry is only
    // ATTEMPTED when this round had a scope of its own to attribute. `telemetryAttempted` keeps its
    // AC9 meaning (「被包住却一次都没读到」 vs 「压根没有 scope 这一维」) because the key-set contract on
    // the round/state records — a round with no scope carries NO telemetry key (缺键 ≠ unknown).
    telemetryAttempted = useSystemdRun;
    const ev = memorySampler.stop();
    // ⛔ ONLY the local counter reaches the verdict (`ev.oomKill` IS the local counter — the adapter
    // answers `memory.events.local`). The hierarchical aggregate is not consulted here at all.
    oomKillReading = ev.localOomKill;
    oomKillDescendantsReading = ev.oomKillDescendants;
    // gap-suite-memory-telemetry-…-unknown-not-zero — keep the landed evidence so the concurrency
    // dimension (computable only once the round's per-file intervals + phase windows are complete) can
    // be added to the SAME file at finalize. `null` ⇒ no file to widen.
    memoryEvidenceForAugment = ev;
    memorySampler = null;
  }

  runDone = true;
  // The direct suite child has exited and its group was swept — the liveness guards are no longer
  // needed; clear them all so a stale timer can't fire after a normal completion (AC2/AC3 — the guards
  // are only for a HUNG child).
  clearTimeout(maxRuntimeTimer);
  clearInterval(silenceTimer);
  if (redGraceTimer) clearTimeout(redGraceTimer);
  // Fan-in race fix (2026-08-05): do NOT remove the signal listeners here. The `if (runDone ||
  // redDetected) return` guard in onSignal already makes a late signal a no-op, so keeping the
  // listeners registered is safe AND closes the unhandled-signal window: previously a SIGTERM
  // landing between this removal and the final state write hit the DEFAULT handler, killing the
  // runner with state=running still on disk (AC5 intermittent failure).

  // Flush the log stream before writing the final verdict.
  await new Promise<void>((resolve) => logStream.end(resolve));

  // gap-concurrent-write-mutable-tree-false-positive-red — the DEFINITIVE start-vs-terminal HEAD
  // comparison (AC1): read the tested checkout's HEAD at TERMINAL time (the suite child has closed;
  // the verdict is about to be written) and compare with the START head (verifiedCommit). start HEAD
  // ≠ terminal HEAD ⇒ concurrent writers committed to the shared tree while the suite ran on it —
  // the round's tree was MUTATED MID-ROUND (round-53 class: 4 writers committed mid-round; the SAME
  // quay-init-loop-core test passed green the next clean window). Any red in such a round is a
  // CONCURRENT-WRITE FALSE-POSITIVE CANDIDATE (AC2), not a proven code failure on a pinned tree.
  // A non-git hermetic root omits both fields (the annotation never fabricates a commit).
  const { terminalCommit, treeMutatedMidRound } = readTreeMutation(root, verifiedCommit);
  // gap-precommit-guard-blocks-commits-not-working-tree-edits AC1 — the round-END assertion-surface
  // COMPARE: did an assertion-surface file in the TESTED tree change MID-ROUND (the running round read
  // it at two states ⇒ mixed-state verdict candidate)? The one-shot worktree isolation PREVENTS the
  // round-84 shape (a main-checkout edit physically cannot reach the frozen tested tree — the negative
  // control proves this flag stays clean under that shape); this annotation catches the residual case
  // (the suite / anything editing the TESTED tree's own assertion-surface files mid-round). Same
  // annotation semantics as treeMutatedMidRound: never a green/red criterion, red → FP-candidate,
  // green → weaker green. Empty when the snapshot is empty (non-git hermetic root / resolution failure)
  // or nothing changed.
  const assertionSurfaceEditedMidRound = detectAssertionSurfaceEdits(root, assertionSnapshot);

  const finishedAtIso = new Date().toISOString();
  const durationMs = Date.parse(finishedAtIso) - Date.parse(startedAt);
  // gap-batch-merge-gate-reads-stale-green: finishedAt is written as EPOCH SECONDS (the batch-merge
  // freshness gate's Contract measure `int(time.time() - finishedAt)`); durationMs stays computed
  // from the ISO forms (finishedAt - startedAt).
  const finishedAt = toEpochSeconds(finishedAtIso);

  // AC1/判绿 — green ONLY if no failure/abort marker was detected, no spawn error, and the suite
  // exited 0. Red carries the reason axis (AC5, gap-suite-state-has-no-reason-axis-failed-aborted-
  // infra AC1/AC3), extended by gap-infra-error-false-positive-from-test-internal-kill:
  //   - redDetected (a real failure line)      ⇒ reason=failed   (stop-dispatch signal).
  //   - childKilledBySignal (the DIRECT test.sh child was killed by a signal) ⇒ reason=infra-error
  //     (environment problem — the suite was torn down mid-run; NO correctness conclusion, does NOT
  //     stop dispatch). Kill detection is EXIT-STATUS-only: a stream `__ENVFAIL__`/`Killed` marker
  //     from a TEST's internal subprocess kill (e.g. resource-gate.test.mjs kills a child to test
  //     the resource gate and prints `__ENVFAIL__ killed by SIGKILL` while STILL passing) is NOT
  //     evidence the direct test.sh child was torn down, and must not flip the suite (AC1).
  //   - abortDetected (test.sh gate-WAIT / lock-WAIT early exit) or spawnError ⇒ reason=aborted
  //     (NO correctness conclusion — early-EXIT red is an abort, not a failure).
  //   - a generic non-zero exit with NEITHER marker ⇒ reason=failed (fail-closed catch-all: a
  //     failure we could not match a structured line for is still a failure conclusion).
  // AC5 reason-axis (gap-suite-cutoff-what-tears-test-process-at-session-topology, confirmed
  // 2026-08-07): a signal-kill of the DIRECT child is an ENVIRONMENT failure (reason=infra-error),
  // never a code failure — but the runner's child is `bash -c <test.sh>`, and when test.sh's own
  // node --test CHILD is SIGKILL'd (07:08→07:21 suite: `scripts/test.sh: line 576: 720326 Killed
  // node --test`), bash reports it as ITS OWN exit code 128+N (137 for SIGKILL, 143 for SIGTERM),
  // so exit.code !== null AND exit.signal === null while still being a signal-kill. Detect all
  // three shapes:
  //   1. direct signal-kill: node reports code=null + signal=<sig>;           (pre-existing path)
  //   2. the close event carried a signal (exit.signal captured at :539, never classified before);
  //   3. shell 128+N convention (128+1..128+64, the signal range) — the bash-exits-137 case.
  const childKilledBySignal =
    (exitCode === null && spawnError === null) ||
    exit.signal !== null ||
    (exitCode !== null && exitCode > 128 && exitCode <= 192);
  // gap-full-suite-state-red-no-failure-detail-static-check-invisible AC3 — reason precedence at the
  // terminal verdict (extended by gap-infra-error-false-positive-from-test-internal-kill):
  //   0. a FULLY GREEN test result (fail=0, cancelled=0, failures=[]) WINS over infra-error: the
  //      round is state=green (the tests all passed; an infra-error teardown signal after a complete
  //      green result is NOT a red that blocks the batch-merge — manager 2026-08-12, round-18 shape);
  //   1. a REAL test failure (redDetected) ⇒ reason="failed"   (existing behavior, AC5 — never
  //      downgraded by a static-check marker);
  //   2. a STATIC-CHECK failure with NO test run (!testPhaseStarted — test.sh aborted under set -e
  //      before the node --test phase) ⇒ reason="static-check" (AC2/AC3 — distinguishable);
  //   3. the DIRECT test.sh child killed by a signal (childKilledBySignal) with a NON-green test
  //      result (torn down mid-run — no full green TAP summary) ⇒ reason="infra-error" (environment
  //      problem — gap-infra-error-false-positive-from-test-internal-kill AC2);
  //   4. no correctness conclusion (abort marker / spawn error) ⇒ reason="aborted";
  //   5. everything else ⇒ fail-closed "failed" (the pre-existing catch-all).
  // gap-runner-failure-patterns-miss-info-glyph-and-perfile-failed candidate B — AGGREGATE
  // backstop: if no STRUCTURED failure line matched but the [ #ℹ] summary tallies (the SAME
  // tallies AC6 already records, from `ℹ fail N` / `ℹ cancelled N`) recorded fail>0 or
  // cancelled>0, the summary IS the verdict — red + reason=failed + a non-empty failures[].
  // This closes the third family path: a reporter form the FAILURE_PATTERNS didn't catch must
  // still flip red (the tallies and the red verdict become single-source, not two pattern sets).
  if (!redDetected && !staticCheckDetected && (tapFail > 0 || tapCancelled > 0)) {
    redDetected = true;
    redAtIso = redAtIso ?? new Date().toISOString();
    redFailures.push(
      enrichFailure({
        line: `ℹ fail ${tapFail}${tapCancelled > 0 ? `; ℹ cancelled ${tapCancelled}` : ""}`,
        file: undefined,
      }),
    );
  }
  // gap-infra-error-false-positive-from-test-internal-kill (manager analysis 2026-08-12): a round
  // whose TEST RESULT is fully green (fail=0, cancelled=0, failures=[]) — every test that ran passed
  // and none were cancelled — is evidence the TESTS ALL PASSED. An infra-error classification
  // (childKilledBySignal: the direct test.sh child was signal-killed) must then NOT be a red that
  // blocks the batch-merge freshness gate (round-18: pass=3977 fail=0 cancelled=0 failures=[] but
  // state=red reason=infra-error blocked a fully-green round). When the test result IS fully green,
  // the round is GREEN regardless of the teardown signal; infra-error stays a RED only when the run
  // was torn down BEFORE producing a full green result (fail>0 / cancelled>0 / failures non-empty —
  // AC2). `(tapPass > 0 || testsSeen > 0)` guards that tests actually RAN: a suite killed before any
  // TAP summary is NOT "fully green" — it never produced a test result — so a genuine mid-run
  // teardown with no green evidence stays infra-error.
  const testsFullyGreen =
    (tapPass > 0 || testsSeen > 0) && tapFail === 0 && tapCancelled === 0 && redFailures.length === 0;
  const testsGreen =
    !redDetected && !staticCheckDetected && testsNotRun === null && !abortDetected && spawnError === null &&
    (exitCode === 0 || (childKilledBySignal && testsFullyGreen));
  // gap-static-gate-tests-not-run-machine-line AC2 — did the node --test phase actually execute?
  // DIRECT reading (硬规则 4b): test.sh's own `selected N files` phase-start marker or a TAP test
  // tally. On a static-gate aborted run both are absent ⇒ false. Written on RED only (the pinned
  // green key set stays byte-identical); read alongside `reason` it separates "the gate went red,
  // no test ran" from "tests ran and failed" — two states that previously shared one shape.
  const testsRan = testPhaseStarted || testsSeen > 0;
  // gap-verifiedcommit-dirty-tree-false-certificate AC5 — a would-be-green verdict whose TESTED TREE
  // was MUTATED MID-ROUND (verifiedCommit !== terminalCommit — a concurrent writer committed to the
  // tested tree while the round ran) is a FALSE CERTIFICATE: the green measured a tree that was NOT
  // pinned to the certified commit (round-121 shape: state=green + treeMutatedMidRound=true let
  // SUITE-GREEN / SUITE-MERGE-PENDING fire for a tree that was never the certified commit's tree).
  // The annotation treeMutatedMidRound is now CONSEQUENTIAL — the state must NOT be written green.
  // Instead the round is VOIDED: state=red + reason=infra-error (an ENVIRONMENT problem — the tested
  // tree was not stable; NO correctness conclusion — this is not a test failure) + `void: true` so any
  // reader can distinguish a voided certificate from a real failure. The non-green terminal state
  // STRUCTURALLY prevents SUITE-GREEN / SUITE-MERGE-PENDING (suite-state-trigger fires them on a
  // green transition). Git roots only (treeMutatedMidRound is absent on non-git hermetic roots ⇒
  // never voided there); a REAL failure in the same round keeps its red (voiding only demotes the
  // would-be-green certificate, never the failed verdict).
  const treeMutated = treeMutatedMidRound === true;
  const voided = testsGreen && treeMutated;
  // gap-test-spawned-resident-drivers-outlive-their-suite-no-process-group-reaping — a round that
  // LEAKED processes produced no verdict anyone can trust: the surviving fixture driver was still
  // consuming CPU inside the round's own group while the result was being computed. Its tests may all
  // have passed, but the round is `not-evaluated: leaked-processes (n)` — NEVER green (硬规则 3b: a
  // reading we could not take must not be reported in the same shape as a qualified pass).
  const leakedProcessesFound = leakedProcesses.length > 0;
  // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC1/AC7 —
  // **完整性判据**（本轮修法的核心）。终态集从裸 `__PERFILE__` 行取（⛔ 不过 parsePerFileLines 的
  // `duration>0` 过滤——被杀得没产出行的文件，本身就是「一行都没有」这件事），计划集来自执行前落盘的
  // manifest。任一计划文件没有终态记录 ⇒ 这一轮**没有跑全**，硬规则 3b：它必须**不可能**与「跑过且全绿」
  // 同形。⛔ 判据只看集合差，⛔ 不看文件数阈值（历史套件规模在变，阈值会误判）。
  const terminalFiles = terminalFileSet(perFileLines, root);
  const completeness = computePlannedCompleteness(plannedFiles, terminalFiles);
  const incomplete = completeness.evaluated && completeness.missing.length > 0;
  // AC8/AC5 — OOM 从**本轮自己的 cgroup 证据**读（`oom_kill` 相对本轮起点上升即入账）。这里用的是
  // sampler 的**峰值读数**（cgroup 计数器单调，故读到的最大值就是本轮发生的次数）。`"unknown"` =
  // telemetry 读不到 ⇒ **不是一个 OOM 读数**，也不伪造成 0（AC9）。
  const oomKilled = typeof oomKillReading === "number" && oomKillReading > 0;
  const telemetryUnreadable = telemetryAttempted && oomKillReading === "unknown";
  // 本轮「无正确性结论」的成因（三态：null = 有资格绿；两个 token = 各自成因）。OOM 与 incomplete
  // 各有自己的 token：⛔ 不共用 `leaked-processes` 的措辞（读者必须能从取值区分成因）。
  const notEvaluated =
    incomplete
      ? `incomplete (${completeness.missing.length}/${completeness.plannedCount} missing)`
      : oomKilled
        ? `oom-killed (${oomKillReading})`
        : leakedProcessesFound
          ? `leaked-processes (${leakedProcesses.length})`
          : null;
  const green = testsGreen && !treeMutated && !leakedProcessesFound && notEvaluated === null;
  // No correctness conclusion (abort) iff: an abort marker was seen, OR the child was killed by a
  // signal (code null), OR it never spawned. A REAL failure conclusion (redDetected) — and now a
  // static-check conclusion (staticCheckDetected) — is never downgraded by an earlier abort marker:
  // both dominate (AC5: the failure conclusion stands). childKilledBySignal is NOT folded into this
  // "aborted" bucket — it gets its own reason=infra-error (the DIRECT child was torn down = an
  // environment problem), so a green suite with only a test-internal `__ENVFAIL__`/`Killed` stream
  // marker stays green (AC1, gap-infra-error-false-positive-from-test-internal-kill).
  const noCorrectnessConclusion =
    !redDetected && !staticCheckDetected && (abortDetected || childKilledBySignal || spawnError !== null);
  const reason: SuiteStateReason = voided
    ? "infra-error" // AC5 — a would-be-green certificate voided by a mid-round-mutated tested tree (environment problem, NO correctness conclusion)
    : redDetected
      ? "failed"
      : timedOut
      ? "timeout" // max-runtime fired (AC3) — NO correctness conclusion, killed the child tree
      : hung
        ? "hung" // silence guard fired (AC3) — the suite went silent, killed as hung
        // gap-static-gate-tests-not-run-machine-line AC3 — the TESTS_NOT_RUN marker names the SAME
        // conclusion as a static-check red: the static gate aborted before the test phase, so this
        // round has NO test result. ⛔ It must not fall to the "failed" catch-all (no test failed)
        // and must not be invertible into green ("no failure line" ≠ "passed").
        : (staticCheckDetected || testsNotRun !== null) && !testPhaseStarted
          ? "static-check"
          : childKilledBySignal
            ? "infra-error" // the DIRECT test.sh child was signal-killed ⇒ environment problem (AC2, gap-infra-error-false-positive-from-test-internal-kill)
            : noCorrectnessConclusion
              ? "aborted"
              // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC1/AC8 —
              // a round whose TESTS all passed but which did not run its whole plan (or whose scope really
              // OOM-killed processes) produced **no correctness conclusion**: the missing files are not
              // failures, they are UNKNOWN. Same bucket as the leaked-processes round (`aborted`), with its
              // own `notEvaluated` token so the cause stays distinguishable. ⛔ 位置在 `leakedProcessesFound`
              // 分支之前——incomplete/oom 的成因必须由【自己的 token】命名，而不是被泛化成 leaked/aborted。
              : notEvaluated !== null
              ? "aborted"
              // gap-test-spawned-resident-drivers-outlive-their-suite-no-process-group-reaping — a
              // leaked-process round gets the "no correctness conclusion" reason, NOT the fail-closed
              // "failed" catch-all: the round is not a code failure, so it must not drive the
              // stop-dispatch veto that `failed` does. Its own value rides `notEvaluated` below.
              : leakedProcessesFound
                ? "aborted"
                : "failed";
  // AC4 candidate B — on a static-check red, failures[] carries the violation details (task + type)
  // AND the fail-closed checkers (gap-static-check-red-failures-capture-only-task-contract-shape AC1:
  // the round-84 真因 — a checker that fail-closed has ZERO violation lines, so the old capture
  // recorded nothing about it). Each marked staticCheck:true so suite-state-trigger's classifyFailure
  // routes them to the shared gate. On a test-failure red, failures[] carries the real test failures
  // (unchanged, AC5).
  const staticCheckFailures: SuiteFailure[] = buildStaticCheckFailures(staticCheckDetails, failClosedCheckers);
  let finalFailures: SuiteFailure[] = redDetected ? redFailures : staticCheckDetected ? staticCheckFailures : redFailures;
  // gap-suite-red-verdict-carries-empty-failures-payload AC1 — a red verdict must NEVER carry an
  // EMPTY failures payload. The fail-closed catch-all (a generic non-zero exit with no structured
  // failure line, no TAP tally, no static-check marker — e.g. `exit 3` after some stray output) used
  // to write reason=failed + failures=[]: the SUITE-RED event carries state.failures so the inner
  // dispatch rule can distinguish a SHARED-GATE failure from a SPECIFIC-TEST failure; an empty array
  // gives it no input (fail-closed toward stopping, but the WHERE is lost). Synthesize ONE best-effort
  // entry from the last stream line (the closest thing to a failure location the catch-all saw) so the
  // payload is never empty on a red verdict. Consumers (classifyFailure) route it "unknown" ⇒
  // fail-closed toward stopping — the same dispatch outcome as the empty array, but now with a line
  // recorded for triage.
  if (!green && reason === "failed" && finalFailures.length === 0 && spawnError === null) {
    finalFailures = [
      enrichFailure({
        line: lastStreamLine ? lastStreamLine : `exit code ${exitCode} (no structured failure line)`,
        file: lastStreamLine ? extractFailureFile(lastStreamLine, root) : undefined,
      }),
    ];
  }
  // gap-streaming-red-cascade-amplifies-failures-array AC1/AC2 — the failure fields for the terminal
  // write. Segmented ONLY on a TEST-failure red (redDetected): cascade entries (state-asserting test
  // files) go to `derived`, no-file entries to `unattributed` — the round-130 cascade amplification
  // (3×) is out of failures[] main. A STATIC-CHECK red (staticCheckDetected && !redDetected) keeps
  // ALL its entries in failures[] UNCHANGED: the fail-closed checker entries (round-84 真因) carry NO
  // file but are routed by their `staticCheck: true` marker to the shared gate — segmenting them out
  // would silently drop the shared-gate dispatch input (gap-static-check-red-failures-capture-only-
  // task-contract-shape's failures[] Contract).
  const failureFields = voided
    ? {} // AC5 — a voided round has NO failures (its tests passed; the certificate is void, not failed)
    : staticCheckDetected && !redDetected
      ? { failures: finalFailures }
      : segmentedFailureFields(finalFailures);
  // gap-test-spawned-resident-drivers-outlive-their-suite-no-process-group-reaping — the sweep's
  // reading rides the terminal state ONLY when it has something to say, the same absent-unless-
  // applicable contract this shape already uses for `void` and `staticCheck` (a green state's key set
  // is pinned by full-suite-runner-s01.test.mjs and must stay byte-identical, hard rule 5b territory:
  // the clean half of the reading is durable in the run's stderr line written at the sweep, not as a
  // second key on every round). `notEvaluated` is its own value, so a leaked round can never be read
  // as a qualified green OR as a code failure.
  type SuiteStateWithLeakSweep = SuiteState & {
    leakedProcesses?: LeakedProcess[];
    notEvaluated?: string;
    // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files — 完整性 / OOM /
    // telemetry 这一族只在**有话要说**时落键（absent-unless-applicable，与 `void` / `staticCheck` /
    // `leakedProcesses` 同一条既有契约）：一轮**完整、telemetry 读到**的绿轮的 key set 必须逐字节不变
    // （它被 full-suite-runner-s01.test.mjs 钉死，硬规则 5b）。三态读数本身在 round record 与 suite log
    // 里恒在（那两个载体没有 key-set 契约）。
    plannedFiles?: number;
    terminalFiles?: number;
    missingFiles?: string[];
    plannedManifest?: string;
    oomKill?: number | "unknown";
    telemetry?: "ok" | "unknown";
  };
  const leakedFields = leakedProcessesFound ? { leakedProcesses } : {};
  const completenessFields: Record<string, unknown> = {};
  // AC1/AC8 — 本轮「无正确性结论」的成因 token（incomplete / oom-killed / leaked-processes）。
  if (notEvaluated !== null) completenessFields.notEvaluated = notEvaluated;
  // AC9 — telemetry 被包住却读不到：与「读到且 oom_kill=0」用**不同取值**（⛔ 不写 0）。
  if (telemetryUnreadable) {
    completenessFields.telemetry = "unknown";
    completenessFields.oomKill = "unknown";
  } else if (oomKilled) {
    // AC8 — OOM 只在真发生时落键（absent = 本轮没有 OOM 读数可说，而不是「读了是 0」）。
    completenessFields.oomKill = oomKillReading;
  }
  // AC1/AC7 — 不完整时把清单与缺失列出来（完整轮不加键——见上面 key-set 契约）。
  if (incomplete) {
    completenessFields.plannedFiles = completeness.plannedCount;
    completenessFields.terminalFiles = completeness.terminalCount;
    completenessFields.missingFiles = completeness.missing.slice(0, 50);
    completenessFields.plannedManifest = path.basename(plannedManifestPath(stateDir, runId));
  }
  const finalState: SuiteStateWithLeakSweep = green
    ? {
        state: "green",
        ...base,
        finishedAt,
        durationMs,
        ...leakedFields,
        ...completenessFields,
        // gap-not-evaluated-checkers-never-persisted — ALWAYS present on a terminal state (empty array
        // = "no inert checker this round", DISTINGUISHABLE from an absent field = "dimension never
        // recorded", hard rule 3b). On green this is the ONLY place an inert guard is visible (it exits
        // 0, never sets staticCheckDetected, never appears in failures[]/failedCheckers).
        notEvaluatedCheckers,
        // gap-concurrent-write-mutable-tree-false-positive-red — carry the tree-mutation annotation
        // on green too: the explicit field keeps the negative control visible (treeMutatedMidRound:
        // false on a clean window). Since gap-verifiedcommit-dirty-tree-false-certificate AC5 a green
        // with treeMutatedMidRound=true is IMPOSSIBLE (a mutated-tree round is voided instead), so
        // this carry is the explicit negative control only. Git roots only (verifiedCommit defined).
        ...(verifiedCommit && terminalCommit ? { terminalCommit, treeMutatedMidRound } : {}),
        // gap-precommit-guard-blocks-commits-not-working-tree-edits — carry the assertion-surface
        // mid-round-EDIT annotation on green too: a green whose tested tree had an assertion-surface
        // file edited mid-round is a WEAKER green (the round read mixed state). Absent when clean.
        ...(assertionSurfaceEditedMidRound.length > 0 ? { assertionSurfaceEditedMidRound } : {}),
      }
    : {
        state: "red",
        reason,
        // gap-static-gate-tests-not-run-machine-line AC2 — present on every red: did tests run?
        testsRan,
        // gap-verifiedcommit-dirty-tree-false-certificate AC5 — a VOIDED certificate marker: the
        // round's tests PASSED but its tested tree was MUTATED MID-ROUND, so the state is red
        // (infra-error) instead of green. `void: true` lets any reader distinguish "this round's
        // green was voided (false certificate)" from a real test failure without re-deriving it.
        ...(voided ? { void: true } : {}),
        ...base,
        finishedAt,
        durationMs,
        ...leakedFields,
        ...completenessFields,
        // gap-not-evaluated-checkers-never-persisted — same as the green branch: ALWAYS present on a
        // terminal state, so a red round ALSO names any inert checker that ran alongside the failure
        // (a red does not erase the not-evaluated signal).
        notEvaluatedCheckers,
        // carry the failure location(s) — the SUITE-RED event's failureLocation source. Segmented
        // (gap-streaming-red-cascade-amplifies-failures-array AC1/AC2): failures[] main set carries
        // only real file-attributable non-cascade failures; cascade + no-file entries ride the
        // `derived` / `unattributed` fields instead. A static-check red keeps ALL entries in
        // failures[] (the fail-closed checkers are routed by their staticCheck marker, not a file).
        ...(spawnError === null ? failureFields : {}),
        // gap-concurrent-write-mutable-tree-false-positive-red — carry the tree-mutation annotation
        // on red: start HEAD ≠ terminal HEAD ⇒ this red is a CONCURRENT-WRITE FALSE-POSITIVE
        // CANDIDATE (round-53 class) — a signal, NOT a blanket round-discard (the failures are still
        // recorded; the attribution is annotated). Git roots only.
        ...(verifiedCommit && terminalCommit ? { terminalCommit, treeMutatedMidRound } : {}),
        // gap-precommit-guard-blocks-commits-not-working-tree-edits — carry the assertion-surface
        // mid-round-EDIT annotation on red: a red whose tested tree had an assertion-surface file
        // edited mid-round is a FALSE-POSITIVE CANDIDATE (the round read mixed state) — a signal,
        // not a blanket discard (the failures are still recorded; the attribution is annotated).
        ...(assertionSurfaceEditedMidRound.length > 0 ? { assertionSurfaceEditedMidRound } : {}),
        ...(staticCheckDetected
          ? {
              staticCheck: {
                violations: staticCheckViolations,
                taskCount: staticCheckTaskCount,
                ceiling: staticCheckCeiling,
                newSinceBaseline: staticCheckNewSinceBaseline,
                details: staticCheckDetails,
                // gap-static-check-red-failures-capture-only-task-contract-shape AC2 — the fail-closed
                // checkers (which checker failed + exit code) separated from the violation `details`.
                failedCheckers: failClosedCheckers,
              },
            }
          : {}),
      };
  writeSuiteState(finalState);
  // gap-test-detail-load-timeseries — normal-path fast-stop for the load sampler: the verdict is
  // terminal on disk, so stop sampling now rather than waiting out the sampler's next poll.
  stopLoadSampler();
  // gap-suite-red-verdict-carries-empty-failures-payload AC3 — the suite log must ALWAYS end with a
  // `# fail N / # pass M` summary line. The observed defect (2026-08-06): full-suite.log ran 9251
  // lines / 792K with 410 fail-words but ZERO `# fail`/`# pass` summary lines, ending mid-assertion
  // (`diff: 'simple'`) — the summary node:test's TAP stream emits was lost when the run was killed /
  // truncated, so the log was not mechanically queryable for a fail count. The runner KNOWS the final
  // tally (tapPass/tapFail/tapCancelled + the verdict), so it appends its own TAP-form summary line(s)
  // to the log after the verdict. Appended directly (the logStream tee is already ended) as TAP
  // summary lines so existing `grep -cE '^# (tests|pass|fail|cancelled)'` consumers find them.
  try {
    const summaryFail = green ? 0 : tapFail > 0 ? tapFail : finalFailures.length;
    const summaryLines = [
      `# tests ${tapPass + tapFail + tapCancelled}`,
      `# pass ${tapPass}`,
      `# fail ${summaryFail}`,
      `# cancelled ${tapCancelled}`,
      `# suite ${green ? "green" : `red ${reason}`}`,
      "",
    ];
    fs.appendFileSync(logFile, summaryLines.join("\n"), "utf8");
  } catch {
    // best-effort — a log-summary append must never fail the run (same fail-open family as the ledger)
  }
  // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files —
  // ① SUITE-PLAN：把本轮的**完整性三态读数**印进 suite log（**恒定**，绿轮也印）。这是 AC4/AC5/AC7 要的
  //    `planned == terminal == N` 那个读数；⛔ 它不进 state 的 key set（绿轮 key set 被 s01 钉死）。
  // ② SUITE-INCOMPLETE：本轮**没有正确性结论**且成因是「没跑全」/「被 OOM 杀」时的机器可读标记行——
  //    fan-in 读它来拒绝落地（前缀与 worker-fan-in.ts 同源）。⛔ 措辞不含 `not ok`/`FAIL`/`exit=<n>`：
  //    它是溯源标记，不是一条测试失败（否则会被 isFailureSignalLine 当成红）。
  try {
    const completenessToken = incomplete
      ? "incomplete"
      : notEvaluated !== null
        ? "not-evaluated"
        : completeness.evaluated
          ? "complete"
          : "not-evaluated";
    fs.appendFileSync(
      logFile,
      `${SUITE_LOG_PLAN_PREFIX} planned=${completeness.plannedCount ?? "unknown"} terminal=${completeness.terminalCount}` +
        ` missing=${completeness.missing.length} source=${plannedResolution.source}` +
        ` plan_error=${JSON.stringify(plannedResolution.error)} completeness=${completenessToken}` +
        ` oomKill=${oomKillReading} telemetry=${telemetryAttempted ? (telemetryUnreadable ? "unknown" : "ok") : "absent"}` +
        // gap-suite-oom-events-local-vs-hierarchical — the descendant share is printed NEXT TO the
        // local count, never folded into it: the same round can report `localOomKill=0` while
        // `oomKillDescendants>=3` (a fixture's deliberate OOM nested under this cgroup). `oomKill=` above
        // is the LOCAL counter (the verdict input), so a fan-in that reads this line is unaffected.
        ` localOomKill=${oomKillReading} oomKillDescendants=${oomKillDescendantsReading}` +
        // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC10 — the
        // round's own concurrency, so the fan-in can step DOWN from THIS value (⛔ not from a guessed
        // default): a recovery re-run must be at a strictly lower concurrency than the round that failed,
        // and 「哪一档才是更低」只有原轮的读数能回答。
        ` laneCount=${laneCount}\n`,
      "utf8",
    );
    if (incomplete || oomKilled) {
      fs.appendFileSync(
        logFile,
        `${formatSuiteIncompleteMarker({
          reason: incomplete ? "incomplete" : "oom-killed",
          planned: completeness.plannedCount,
          terminal: completeness.terminalCount,
          missing: completeness.missing.length,
          oomKill: oomKillReading,
          files: completeness.missing,
        })}\n`,
        "utf8",
      );
    }
  } catch {
    // best-effort — 观测写不得改变被观测行为（同 recordSuiteNotRun）
  }
  if (notEvaluated !== null) {
    process.stderr.write(
      `full-suite-runner: NOT-EVALUATED ${notEvaluated} — the round is NOT green (notEvaluated carried on the state/round record; ` +
        `planned=${completeness.plannedCount ?? "unknown"} terminal=${completeness.terminalCount} oomKill=${oomKillReading})\n`,
    );
    if (completeness.missing.length > 0) {
      process.stderr.write(
        `full-suite-runner: missing terminal record(s) (${completeness.missing.length}):\n` +
          completeness.missing.slice(0, 40).map((f) => `  ${f}\n`).join(""),
      );
    }
  }
  // AC6 (gap-full-suite-state-red-no-failure-detail-static-check-invisible) — the verdict is on disk;
  // a late error in the post-verdict teardown (measure-history, ledger append, final stderr) must not
  // overwrite the correct green/red with a spurious crashed. Remove the crash handlers so any error
  // here reverts to the default crash behavior — the state is already terminal.
  process.removeListener("uncaughtException", writeCrashTerminal);
  process.removeListener("unhandledRejection", writeCrashTerminal);
  // gap-phase-boundary-differential-accounting — CLOSE the final phase at suite exit, BEFORE the
  // journal poll below (the poll adds a ≤5s tail that would otherwise inflate the final phase's
  // wall_ms). Runs on EVERY normal-exit path (green, red, abort, timeout, hung, static-check) so the
  // round record always carries the completed phase sequence. A child that never emitted a phase
  // marker still records its whole wall as one `static` phase — coverage is 100% for every spawned
  // round. The exit-spanning phase's cpu is backfilled from the Consumed total AFTER the poll.
  phaseAccount?.finalize();
  // gap-verification-round-load-fields-from-systemd — read THIS round's scope `Consumed` journal line
  // (bounded poll ≤5s / 200ms — the line appears ~2s AFTER the scope ends, trap 2; the runner lives
  // OUTSIDE the scope so it survives the child's exit and is eligible to poll). Best-effort: a read
  // failure yields explicit null + load_read_error (trap 3 — never 0), and never fails the verdict.
  // Runs only when roundScopeUnit was captured at round START (the real fire-and-forget or the
  // hermetic QUAY_TEST_SCOPE_UNIT seam); a non-systemd round omits the fields entirely (缺键 — same
  // contract as the *_phase_ms spreads).
  let scopeConsumedLoad: ScopeConsumedLoadRead | null = null;
  if (roundScopeUnit) {
    try {
      scopeConsumedLoad = await readScopeConsumedLoad(roundScopeUnit, startedAt);
    } catch (e) {
      scopeConsumedLoad = {
        cpu_time_s: null,
        mem_peak_mb: null,
        swap_peak_mb: null,
        load_read_error: `scope load read crashed: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }
  // gap-phase-boundary-differential-accounting — the exit-spanning phase's cpu.usec backfill: the
  // transient scope is destroyed (finalize's read → ENOENT), so the final phase's CPU is DERIVED
  // from the authoritative Consumed total MINUS the CPU already attributed to the completed phases.
  // Only fires when the Consumed total was readable (systemd accounting on); otherwise the final
  // phase stays null (fail-open — never a fabricated 0).
  phaseAccount?.backfillFinalCpu(scopeConsumedLoad?.cpu_time_s != null ? scopeConsumedLoad.cpu_time_s * 1_000_000 : null);
  // gap-leak-residue-per-run-namespace-isolation AC2/AC3 — POST-SUITE cleanup of THIS run's own
  // namespace (/tmp/quay-run-<shortRunId>/): remove owner-dead residue under it so the NEXT run's
  // pre-suite sweeper never sees it (accumulation guard). The suite-tail leak-scan ALREADY scanned
  // this subtree inside test.sh — a genuine live-owner leak still red'd there (the gate is intact);
  // owner-dead residue (a cancelled-test leftover dir, a reaped-but-not-removed dir) is cleaned
  // here and COUNTED into the round record (AC3 — the leak is an observable metric, not a silently
  // cleared signal). Best-effort — a cleanup failure must never change the verdict.
  let postCleaned: { cleaned: number; dirs: string[] } = { cleaned: 0, dirs: [] };
  try {
    postCleaned = sweepRunNamespace(shortRunId);
    if (postCleaned.cleaned > 0) {
      process.stderr.write(
        `full-suite-runner: post-suite cleanup removed ${postCleaned.cleaned} owner-dead residue dir(s) from /tmp/quay-run-${shortRunId}\n`,
      );
    }
  } catch (e) {
    process.stderr.write(`full-suite-runner: post-suite cleanup failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`);
  }
  // gap-perfile-cpu-cost-collection — remove this run's per-file-CPU report dir (the .cpu files were
  // written by the now-dead isolated children; the values were already read by the reporter). Best-
  // effort — a cleanup failure must never change the verdict, and the dir lives in gitignored .quay/.
  try {
    fs.rmSync(perFileCpuDir, { recursive: true, force: true });
  } catch {
    // best-effort (dir may not exist on a hermetic/no-preload round)
  }
  // TRUE-CATCH-ALL (teardown-ol-scd-cf-leak): kill THIS run's still-alive
  // registered servers (safety net after the suite-tail scan-kill — e.g. a process whose server
  // leaked after the scan, or a run where QUAY_RUN_ID never reached test.sh). Registry-driven
  // (PID-targeted SIGKILL of servers the tests self-built — invariant no_pkill_by_name_on_live = 1),
  // scoped to this runId so a concurrent scoped run's servers are never touched. Best-effort.
  try {
    const killedRun = killRegisteredServers({ runId: shortRunId });
    if (killedRun.length > 0) {
      process.stderr.write(
        `full-suite-runner: post-suite registry kill removed ${killedRun.length} still-alive registered server(s) from run ${shortRunId}\n`,
      );
    }
  } catch (e) {
    process.stderr.write(`full-suite-runner: post-suite registry kill failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`);
  }
  // gap-test-harness-tmp-dir-leak — reap THIS run's own temp root and print the telemetry line.
  // ORDER IS LOAD-BEARING: sweepRunNamespace (own-subtree residue) and the registry kill just above
  // both work INSIDE this root — the registry path resolves through os.tmpdir(), which is the run
  // root while the suite runs — so the root may only be removed after them. What is NOT removed: an
  // entry a live process has as its cwd. It stays, it is COUNTED into `leaked=`, and the final rmdir
  // fails, so the line reports a dirty run instead of the run silently pretending to be clean — the
  // 硬规则 3b distinction this task's AC4 is about (`leaked=0` vs `leaked=NOT-EVALUATED`).
  // A function DECLARATION (hoisted) so the exit-path backstop can be registered the moment the root
  // exists — earlier than this line, and before any early `return` between here and the teardown.
  function reclaimSuiteTmpRoot(): void {
    const root = suiteTmpRoot;
    if (!root) return;
    suiteTmpRoot = null; // idempotent: the exit-path backstop must not re-run the pass
    try {
      const report = reapTempRoots({ root, prefix: "", maxAgeMs: 0, excludes: [] });
      process.stderr.write(
        tempRootTelemetryLine({
          root,
          evaluated: report.evaluated,
          reason: report.reason,
          created: report.created,
          reaped: report.reaped.length,
          leaked: report.leaked.length,
        }) + "\n",
      );
      if (report.evaluated && report.leaked.length === 0) {
        try {
          fs.rmdirSync(root);
        } catch { /* a child re-created something after the scan: the backlog sweep gets it next round */ }
      }
    } catch (e) {
      process.stderr.write(
        `full-suite-runner: temp-root reap failed (continuing): ${e instanceof Error ? e.message : String(e)}\n`,
      );
    }
  }
  // Run the reap now (the exit hook registered at creation is the backstop — it no-ops after this,
  // because reclaimSuiteTmpRoot nulls suiteTmpRoot).
  reclaimSuiteTmpRoot();
  // The combined cleanup count + WHICH dirs (pre-suite stale namespaces + post-suite own residue),
  // for the round record. Capped so a pathological round cannot grow the record unboundedly.
  const allCleanedDirs = [...preCleaned.dirs, ...postCleaned.dirs];
  const tmuxCleaned = allCleanedDirs.length;
  const tmuxCleanedDirs = allCleanedDirs.slice(0, 50);

  // AC6 — append the run to the suite-duration SEQUENCE (never overwrite the single-state file).
  // The full-suite-state.json's durationMs is this run's point value; verification-round.jsonl keeps
  // the history so the sequence survives rounds (gap-no-criterion-records-its-own-cost AC6).
  // AC1 (gap-quality-criteria-are-point-in-time-no-trend-criteria) — extend the sequence record
  // with the suite's total test count and per-test cost so the AC2 trend axis (per_test_ms) is
  // comparable across rounds of different sizes. `tests` = pass+fail+cancelled; per_test_ms =
  // durationMs/tests (0 when no tests ran — a no-test run says nothing about per-test cost).
  const tapTests = tapPass + tapFail + tapCancelled;
  // gap-verification-round-reason-self-contradiction AC1/AC2 — the ROUND RECORD's reason is
  // recomputed at the COUNTER level (the suite-STATE's reason axis — finalState.reason, which drives
  // routeRed/stop-dispatch — is UNCHANGED; it has no fail counter). Precedence:
  //   green                                   ⇒ null (no reason)
  //   fail>0 OR cancelled>0 (a REAL test failure, incl. cancelled tests) ⇒ 'failed' (unchanged)
  //   fail=0 + staticCheckDetected            ⇒ 'gate-failed' + gate='static-check'
  //   fail=0 + redGateCause (perfile/tmux-leak) ⇒ 'gate-failed' + gate=<that gate>
  //   everything else (infra-error / aborted / timeout / hung / the fail-closed catch-all)
  //                                          ⇒ keep finalState.reason (unchanged — these never
  //                                             claim a test failure, so fail=0 is not contradictory)
  // A red round with fail=0 and reason='failed' is self-contradictory (all tests passed, reason says
  // failed) — a reader must dig into failures[] to interpret. fail=0 + gate-failed + a named gate
  // makes it mechanically distinguishable from a test-failure red.
  const roundReason: SuiteRoundReason | null = green
    ? null
    : tapFail > 0 || tapCancelled > 0
      ? "failed"
      : staticCheckDetected || redGateCause
        ? "gate-failed"
        : (finalState.reason ?? null);
  const roundGate: string | null =
    roundReason === "gate-failed" ? (staticCheckDetected ? "static-check" : redGateCause ?? "unknown") : null;
  // gap-test-detail-perfile-duration-failed AC1 — parse the buffered __PERFILE__ lines through
  // parsePerFileLines (the measure-history parser), so verification-round.perFile and
  // measure-history.jsonl share ONE 口径 (repo-root-relative keys, duration>0 filter). Omitted
  // (never a fabricated []) when the round emitted no __PERFILE__ lines — same absent-field
  // contract as floor_ms/ceiling below.
  const perFile = perFileLines.length > 0 ? parsePerFileLines(perFileLines.join("\n")) : [];
  // ── gap-suite-memory-telemetry-…-unknown-not-zero: the MEASURED concurrency ──────────────────────
  // Written HERE, not inside the sampler's stop(), because the two carriers it reads only become
  // complete at this point: the per-file intervals (every `__PERFILE__` line has arrived — the scope is
  // gone and the stream is closed) and the phase windows (`phaseAccount.finalize()` above closed the
  // last one). The sampler's own stop() therefore lands the file WITHOUT this block and this is the
  // ONE place that adds it — same module, same writer, same runId (⛔ not a second carrier).
  //
  // ⛔ `laneCount` is recorded NEXT TO the measurement, never AS it: the runner ASKS the child for
  // `--lane-count` lanes, but the unified scheduler's reliability cap holds the total at the lowest
  // ACTIVE group's budget (serial/lowconc = floor(nproc/(S×P))), so the requested number and the
  // concurrency that held are two different facts (measured 2026-10-14: requested 128, held 64, every
  // round). Recording only the request is what made the memory policy's input wrong.
  const roundIntervals = fileIntervalsFromPerFile(perFile);
  const roundPhaseRecords = (phaseAccount?.records ?? []).map((p) => ({
    phase: p.phase,
    start_ms: p.start_ms,
    end_ms: p.end_ms,
  }));
  const perPhase = perPhaseConcurrency(roundIntervals, roundPhaseRecords);
  const concurrencyReading: SuiteConcurrencyReading = {
    laneCount,
    laneCountNote:
      "the concurrency this round ASKED the child for (--lane-count / defaultLaneCount); the unified " +
      "scheduler's reliability cap holds the TOTAL at the lowest active group's budget, so the value that " +
      "actually held is `maxConcurrentPerPhase` / `maxConcurrentOverall`, measured from this round's per-file intervals",
    maxConcurrentPerPhase: perPhase,
    maxConcurrentOverall: maxIntervalOverlap(roundIntervals.map((i) => [i.startMs, i.endMs] as const)),
    intervals: roundIntervals.length,
    unavailable:
      roundIntervals.length === 0
        ? "this round produced no per-file interval records (no __PERFILE__ line carried end_ms + duration_ms) — the measured concurrency is unknown, ⛔ not 0"
        : roundPhaseRecords.length === 0
          ? "this round produced no phase windows (the phase accumulator recorded nothing) — only the whole-round overlap is readable"
          : null,
  };
  if (memoryEvidenceForAugment) {
    augmentSuiteMemoryEvidence(stateDir, runId, { concurrency: concurrencyReading });
  }
  // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files — the round's
  // completeness reading in FULL (three-valued; see the call site). ⛔ 计划不可得时 `plannedFiles` 是
  // 显式 **null**（不是缺键也不是 0）：缺键会与「计划是空的」同形（硬规则 3b）。
  const roundCompletenessFields: Record<string, unknown> = {
    plannedFiles: completeness.evaluated ? completeness.plannedCount : null,
    terminalFiles: completeness.terminalCount,
    completeness: incomplete ? "incomplete" : completeness.evaluated ? "complete" : "not-evaluated",
    ...(completeness.missing.length > 0 ? { missingFiles: completeness.missing.slice(0, 200) } : {}),
    ...(completeness.unexpected.length > 0 ? { unexpectedFiles: completeness.unexpected.slice(0, 50) } : {}),
    ...(notEvaluated !== null ? { notEvaluated } : {}),
    plannedManifestSource: plannedResolution.source,
    ...(plannedResolution.error !== null ? { plannedManifestError: plannedResolution.error.slice(0, 500) } : {}),
    ...(telemetryAttempted ? { oomKill: oomKillReading, telemetry: telemetryUnreadable ? "unknown" : "ok" } : {}),
  };
  // ── gap-suite-round-mem-peak-mb-projects-journal-not-cgroup ────────────────────────────────────
  // ONE measurement, ONE projection. The round's memory dimension has exactly one direct reading:
  // the suite scope cgroup's kernel `memory.peak` (sampled above, landed as `peakBytes` in
  // suite-memory-evidence-<runId>.json). The journal `Consumed … memory peak` line is a SECOND
  // derivation of the same quantity, and it was the one this record projected — measured
  // 2026-12-21: journal 40.7 MB vs the same round's cgroup peak 3,900 MB (96×), 81/81 rounds in a
  // 27–48 MB band. `projectRoundMemPeak` now takes the cgroup counter; when it is unreadable the
  // record carries `mem_peak_mb: null` + a NAMED reason and ⛔ never the journal's plausible-looking
  // number. `mem_peak_source` makes the provenance a VALUE (scope-peak / journal-consumed /
  // unavailable), so a reader — and the projection checker — can tell a post-fix row from a pre-fix
  // one instead of replaying old rows through today's contract.
  const roundMemPeak: RoundMemPeakProjection = projectRoundMemPeak({
    scopePeakBytes: memoryEvidenceForAugment ? memoryEvidenceForAugment.peakBytes : null,
    journalMemPeakMb: scopeConsumedLoad?.mem_peak_mb ?? null,
    scopePeakReason: memoryEvidenceForAugment
      ? typeof memoryEvidenceForAugment.peakBytes === "number"
        ? null
        : memoryEvidenceForAugment.memoryTelemetry?.unavailable?.["memory.peakBytes"] ??
          (memoryEvidenceForAugment.adapter?.reason ??
            `the sampler's ${memoryEvidenceForAugment.samples} sample(s) never read the scope cgroup's memory.peak`)
      : samplerDisabled
        ? "the suite-memory sampler is disabled on this round (QUAY_TEST_SUITE_MEMORY_SAMPLER=off) — no cgroup peak was measured"
        : "the suite-memory sampler landed no evidence for this round (it was never stopped, or the run aborted before its reading)",
  });
  // gap-phase-boundary-differential-accounting — the final phase was CLOSED at suite exit (before
  // the journal poll) and its cpu backfilled from the Consumed total right after the poll (see the
  // `finalize()` / `backfillFinalCpu()` calls above). `phaseAccount.records` below is the finished
  // phase sequence — real differentials for the completed phases, the exit-spanning phase derived
  // from the authoritative total when available (or null fail-open).
  appendVerificationRound(stateDir, {
    round: 0, // computed from prior line count inside appendVerificationRound
    // gap-verification-round-record-runid — the round's canonical runId (the SAME value the state
    // write carries and the SAME key the load sampler uses for suite-load-<runId>.jsonl). The round
    // record now self-describes (its OWN load key rides the ledger row).
    runId,
    startedAt,
    durationMs,
    laneCount,
    // gap-lanes-nproc-concurrent-suites-accounting AC1/AC2/AC3 — the round's concurrency variables
    // (captured at round start; always present on new rows so a cross-round comparison can attribute
    // wall-clock differences to the concurrency axis — 2-slot lock made concurrent-suite count a NEW
    // variable that must be recorded for the "1 套件轮 vs 2 套件轮" negative control to be queryable).
    nproc: roundNproc,
    concurrentSuiteSlots: roundConcurrentSuiteSlots,
    concurrentSuitesRunning: roundConcurrentSuitesRunning,
    // gap-verification-round-static-fail-no-record AC3 — taskId attribution. Present only on a
    // bucket-mode run (`--buckets <task-id>`), where the runner KNOWS which task's bucket subset it
    // verified; a main-checkout full suite / one-shot verify round has no task identity and omits the
    // field (the 31 historical static-check rows stay shape-identical — AC4 不回归).
    ...(bucketTaskId ? { taskId: bucketTaskId } : {}),
    // gap-verification-round-observability-holes AC1 — the flock wait (test.sh's lock-acquire markers).
    // Present only when the suite actually took the lock (the acquire START + acquired markers both
    // fired); absent on scoped runs / lock-timeout aborts — a reader must tolerate absence.
    ...(lockWaitMs !== null ? { lock_wait_ms: lockWaitMs } : {}),
    // gap-suite-lock-starvation-long-validation-hold AC2 — lock_hold_ms rides test.sh's
    // `__OVERHEAD__ lock_hold_ms=N` marker (the acquire→release wall), accumulated into phaseMs by the
    // generic overheadM parse. Absent on scoped/nested runs (no lock taken) — a reader must tolerate
    // absence, same contract as lock_wait_ms.
    ...(phaseMs.lock_hold !== undefined ? { lock_hold_ms: phaseMs.lock_hold } : {}),
    pass: tapPass,
    fail: tapFail,
    cancelled: tapCancelled,
    tests: tapTests,
    per_test_ms: tapTests > 0 ? Number((durationMs / tapTests).toFixed(3)) : 0,
    redAt: redAtIso,
    load: readLoadAvg(),
    // gap-resource-gate-reads-lagging-loadavg-not-instantaneous-rd — the instantaneous run-queue
    // components beside the lagging loadavg (⛔ telemetry only; no verdict reads them). Absent when
    // /proc/stat is unreadable.
    ...runQueueFields(),
    state: finalState.state,
    reason: roundReason,
    // gap-verifiedcommit-dirty-tree-false-certificate AC5 — the same `void: true` marker the state
    // carries: this round's tests PASSED but its tree was MUTATED MID-ROUND ⇒ a VOIDED certificate
    // (state=red, reason=infra-error). Lets the round sequence distinguish voided-green from failed.
    ...(voided ? { void: true } : {}),
    // gap-test-spawned-resident-drivers-outlive-their-suite-no-process-group-reaping — the sweep's
    // reading rides the round's ledger row too (the state file is overwritten each round; the ledger
    // is the queryable sequence). Present only when something leaked — a clean round's row keeps the
    // established absent-field contract.
    ...(leakedProcessesFound ? { leakedProcesses } : {}),
    // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC1/AC7/AC8/AC9 —
    // the completeness / OOM / telemetry reading is **always** on the ledger row (three-valued, 硬规则 3b):
    // `plannedFiles:null` = 计划不可得（这一维未评估），`completeness:"complete"|"incomplete"|"not-evaluated"`
    // 是同一件事的具名取值，`oomKill:"unknown"` = 读不到（⛔ 不是 0）。The ledger has no key-set contract
    // (only the suite STATE's green shape is pinned), so this is where the reading lives in full.
    ...roundCompletenessFields,
    ...(roundGate ? { gate: roundGate } : {}),
    ...(resourceGateReport ? { resourceGate: resourceGateReport } : {}),
    runner: base.runner,
    scope,
    // gap-verification-round-in-one-shot-worktree — carry the isolation the round actually used (the
    // same flag the suite-state base carries) so the verification-round sequence is queryable for
    // "was this round a one-shot-worktree round" without re-deriving it.
    ...(oneShotWorktreePath ? { oneShotWorktree: true } : {}),
    // gap-merge-green-snapshot-verified-commit-livelock AC2 — the verified commit this round tested
    // (same value the state carries). Absent on non-git hermetic roots.
    ...(verifiedCommit ? { commit: verifiedCommit } : {}),
    // gap-verifiedcommit-dirty-tree-false-certificate AC1/AC2 — the tested tree's round-start state
    // (dirty flag incl. untracked + tested-content tree hash) rides the round record so the historical
    // sequence is queryable for "was this round's verifiedCommit a FALSE CERTIFICATE (dirty tree)" /
    // "does a later commit reproduce the tested tree" WITHOUT re-deriving it — the same conditional
    // as the state write (git roots only; the record never fabricates a tree).
    ...(treeState ? { treeDirty: treeState.treeDirty, tree: treeState.tree } : {}),
    // gap-concurrent-write-mutable-tree-false-positive-red — the tree-mutation annotation (start
    // HEAD vs terminal HEAD) rides the round record so the historical round sequence is queryable
    // for "was this red a concurrent-write FALSE-POSITIVE candidate" (round-53 class) WITHOUT
    // re-deriving it — the same conditional as the state write (git roots only; the record never
    // fabricates a commit).
    ...(verifiedCommit && terminalCommit ? { treeMutatedMidRound, terminalCommit } : {}),
    // gap-precommit-guard-blocks-commits-not-working-tree-edits — the assertion-surface mid-round-EDIT
    // annotation rides the round record (the same conditional as the state write) so the historical
    // sequence is queryable for "was this round's verdict mixed-state" without re-deriving it.
    ...(assertionSurfaceEditedMidRound.length > 0 ? { assertionSurfaceEditedMidRound } : {}),
    // gap-suite-round-record-missing-failures-field AC2 — a RED round carries the SAME SuiteFailure
    // array the suite-state write carries (finalFailures — the redFailures/staticCheckFailures the
    // state already recorded), so verification-round.jsonl becomes a multi-round-queryable sequence
    // for "failed file → task Touches" attribution. Segmented (gap-streaming-red-cascade-amplifies-
    // failures-array AC1/AC2): the main `failures` set + the `derived`/`unattributed` populations —
    // byte-identical to the suite-state write. Green rounds omit them (绿轮可无) — all other
    // round-record fields stay byte-identical for non-red rounds.
    ...(finalState.state === "red" ? failureFields : {}),
    // gap-verification-round-missing-phase-ms-breaks-cost-attribution AC2/AC3 — carry the per-phase
    // cost readings (test.sh's `__OVERHEAD__ <phase>_ms` lines, already tee'd to the log). Only a
    // phase that RAN is present: a kill-on-red-truncated round is missing main_phase_ms (the kill
    // cut the main phase before its completion marker), so truncated-vs-complete is distinguishable
    // from the record alone — per_test_ms finally has phase context.
    ...(phaseMs.run_static_checks !== undefined ? { static_phase_ms: phaseMs.run_static_checks } : {}),
    ...(phaseMs.serial_phase !== undefined ? { serial_phase_ms: phaseMs.serial_phase } : {}),
    // gap-verification-round-observability-holes AC2 — `lowconc_phase_ms` 不再恒 0. Under PHASE_OVERLAP
    // test.sh subsumes lowconc into the serial window and emits `__OVERHEAD__ lowconc_phase_ms=0`, so the
    // record lost the "which parallel phase is the long pole" signal exactly when that optimization was
    // being measured. test.sh ALSO emits the per-process sub-times (`overlap_lowconc_ms`); on an overlap
    // round, lowconc_phase_ms carries THAT real lowconc duration instead of the 0. Falls back to the raw
    // 0 only when the sub-time marker was missed (a truncated round — honest, nothing recoverable).
    ...(phaseMs.lowconc_phase !== undefined
      ? {
          lowconc_phase_ms:
            phaseOverlapRan && typeof phaseMs.overlap_lowconc === "number"
              ? phaseMs.overlap_lowconc
              : phaseMs.lowconc_phase,
        }
      : {}),
    ...(phaseMs.main_phase !== undefined ? { main_phase_ms: phaseMs.main_phase } : {}),
    // gap-phase-overlap-two-phase-parallel-exploration AC1 — the round record carries whether the
    // suite ran the two-phase-overlap scheduling (serial+lowconc in PARALLEL). Absent on a sequential
    // round (the same absent-field contract as the *_phase_ms spreads): the before/after comparison
    // (task constraint 3: green-round serial_phase_ms + lowconc_phase_ms) can distinguish overlap
    // rounds from baseline rounds in verification-round.jsonl without relying on wall-clock timing.
    // gap-phase-overlap-field-always-false-negative — derived from the LATCHED stream state
    // (phaseOverlapRan), NOT process.env.QUAY_PHASE_OVERLAP: this runner is test.sh's PARENT, and the
    // production chain (fan-in-execute.js → runner) never sets that env (the default 1 lives only
    // inside test.sh, as a non-exported shell var), so the env read was a permanent false negative —
    // 241 records, phase_overlap:true only 3×, all manual exploration rounds. The `overlap: running`
    // stream marker is test.sh's ground-truth signal that the parallel branch ACTUALLY ran.
    ...(phaseOverlapRan ? { phase_overlap: true } : {}),
    // gap-ceiling-floor-ms-not-landed-in-verification-round AC1/AC3 — the reporter's per-group
    // floors (各相) + capped-file list. Both appear together (every __CEILING__ line carries a
    // floor_ms, so floorMsSeen non-empty ⟺ ceilingFiles non-empty), and BOTH are omitted on a
    // round with no __CEILING__ lines (AC3: no fabricated empty/null — the same absent-field
    // contract the *_phase_ms spreads above follow).
    ...(floorMsSeen.length > 0 ? { floor_ms: floorMsSeen } : {}),
    ...(ceilingFiles.length > 0 ? { ceiling: ceilingFiles } : {}),
    // gap-test-detail-perfile-duration-failed AC1 — the per-file {file,durationMs,passed} array.
    // Present only when parsePerFileLines yielded ≥1 record (a no-reporter/legacy run omits it).
    ...(perFile.length > 0 ? { perFile } : {}),
    // gap-verification-round-load-fields-from-systemd — THIS round's scope unit + the parsed
    // Consumed-load fields. Present only when roundScopeUnit was captured at round START (real
    // systemd-run or the QUAY_TEST_SCOPE_UNIT seam); a non-systemd round omits ALL FOUR (缺键 — a
    // reader must tolerate absence, same contract as the *_phase_ms fields). When scopeConsumedLoad
    // is set, the three fields are values or EXPLICIT null + load_read_error carries the reason
    // (trap 3 — never 0). `scope_unit` is the round-captured memory value, never a shared-file re-read
    // (trap 1).
    ...(roundScopeUnit ? { scope_unit: roundScopeUnit } : {}),
    ...(scopeConsumedLoad
      ? {
          cpu_time_s: scopeConsumedLoad.cpu_time_s,
          // gap-suite-round-mem-peak-mb-projects-journal-not-cgroup — mem_peak_mb now comes from the
          // ONE cgroup measurement (see `roundMemPeak` above), NOT from the journal line: the spread
          // carries {mem_peak_mb, mem_peak_source, mem_peak_reason} together so a value can never be
          // written without its provenance. The journal's own `mem_peak_mb` is deliberately dropped.
          ...roundMemPeak,
          swap_peak_mb: scopeConsumedLoad.swap_peak_mb,
          load_read_error: scopeConsumedLoad.load_read_error,
          // gap-verification-round-observability-holes AC4 — the round's effective parallelism
          // (cpu_time_s ÷ wall). Present only when cpu_time_s is a finite number (the quotient is
          // null — and the field absent — on a null cpu_time_s: a fabricated 0 would read "infinite
          // cores"). The single "did the suite optimization help" KPI, directly comparable per round.
          ...(effectiveParallelism(scopeConsumedLoad.cpu_time_s, durationMs) !== null
            ? { effective_parallelism: effectiveParallelism(scopeConsumedLoad.cpu_time_s, durationMs) }
            : {}),
        }
      : {}),
    // gap-leak-residue-per-run-namespace-isolation AC3 — the run's unified-cleanup count + WHICH
    // dirs (pre-suite stale namespaces + post-suite own-residue), so a leak is an OBSERVABLE
    // METRIC in the round record, never a silently-cleared signal. `tmux_cleaned` = number of
    // owner-dead residue dirs this run's cleanup passes removed; `tmux_cleaned_dirs` = the first
    // 50 cleaned paths (cap — a pathological round must not grow the record unboundedly). Both
    // omitted when nothing was cleaned (绿轮可无, same absent-field contract as *_phase_ms).
    ...(tmuxCleaned > 0 ? { tmux_cleaned: tmuxCleaned, tmux_cleaned_dirs: tmuxCleanedDirs } : {}),
    // gap-phase-boundary-differential-accounting AC1/AC2 — the per-phase differential records
    // (static→serial→gap_serial_to_lowconc→lowconc→main→end). Present on EVERY round the suite
    // child spawned (finalize above guarantees ≥1 record; the crash trap writes its own row). The
    // counter-read failure reason rides `phase_counter_error` (缺键, never a fabricated 0); the
    // EXPECTED exit-spanning finalize read failure (transient scope destroyed) rides the distinct
    // `phase_final_read_error` so it is not confused with "counters never readable".
    ...(phaseAccount ? { phases: phaseAccount.records } : {}),
    ...(phaseAccount?.read_error ? { phase_counter_error: phaseAccount.read_error } : {}),
    ...(phaseAccount?.finalReadError ? { phase_final_read_error: phaseAccount.finalReadError } : {}),
    // gap-mechanical-fan-in-loses-per-phase-accounting AC5 — a single-phase round must NOT be shaped
    // like a normal multi-phase round: the whole-run-collapsed-into-one-`static` degradation (the pre-
    // fix scheduler round claimed a ~47s serial run for a minutes-long 16-lane suite) is indistinguishable
    // from a genuine static-check abort unless the record names the reason. `single_phase` + a reason
    // field are present ONLY on a 1-phase round (a multi-phase round omits them — same absent-field
    // contract as *_phase_ms). reason is "static-check-abort" when the suite never left the pre-test
    // static-check phase, else "no-phase-boundary-markers" (the suite ran but no boundary was detected).
    ...(phaseAccount && phaseAccount.records.length === 1
      ? {
          single_phase: true,
          single_phase_reason: testPhaseStarted ? "no-phase-boundary-markers" : "static-check-abort",
        }
      : {}),
    // gap-ac124-suite-bucket-production-carrier-benefit — the bucket-execution fields. Present only on
    // a bucket-mode round (test.sh emitted __BUCKETS__); the default full suite omits them (a reader
    // must tolerate their absence). bucket_duration_ms is the round's own durationMs (the round IS the
    // bucket run — no separate clock), so the 40%-of-full comparison reads durationMs directly.
    ...(bucketLabel !== null ? { buckets: bucketLabel } : {}),
    ...(bucketFiles !== null ? { bucket_files: bucketFiles } : {}),
    ...(bucketLabel !== null ? { bucket_duration_ms: durationMs } : {}),
  });
  // NOTE: appendVerificationRound above is the ONE suite-duration append per run (the
  // checker-cost.test.mjs AC6 contract: two runs ⇒ exactly two verification-round.jsonl lines).
  // The now-removed appendSuiteDurationRecord call wrote a SECOND record to the SAME file every
  // run — 2 runs produced 4 lines and AC6's "pure append, one per run" assertion failed. The
  // appendVerificationRound record is the canonical shape (state/pass/fail/round); the other
  // function is retained as an exported helper only (no live callers).
  // gap-single-file-test-duration-trend-unwatched AC1/AC2 — land the per-file duration history
  // (the suite's __PERFILE__ lines are already in the log; this only PARSES them — AC3 reuses
  // measure-suite-reporter, no new measurer) and report single-file growth against the last
  // round. Best-effort (same fail-open family as appendVerificationRound): a history/compare
  // failure must never fail the suite verdict. The growth report is a WATCH signal (surfaced to
  // the loop), never a gate — the suite-cost model measured ±17–63 s run-to-run wall noise, so a
  // single observation is informational; the trend becomes a signal over multiple rounds.
  try {
    const historyFile = path.join(stateDir, "measure-history.jsonl");
    const landed = landMeasureHistory({
      historyFile,
      logFile,
      laneCount,
      runAt: finishedAtIso,
      repoRoot: root,
    });
    if (landed.landed) {
      process.stderr.write(
        `full-suite-runner: landed per-file duration history round ${landed.round} (${landed.files} files) -> ${historyFile}\n`
      );
    }
    const growth = compareLastTwoRounds(historyFile);
    for (const g of growth) {
      process.stderr.write(
        `full-suite-runner: measure-trend growth ${g.file} ${g.prevMs} -> ${g.currMs} ms (+${g.growthMs} ms, ${g.ratio.toFixed(2)}x, ${g.reason})\n`
      );
    }
  } catch {
    // best-effort — a measure-history failure never fails the suite verdict
  }
  // gap-suite-leaks-live-claude-sessions — process reclaim does NOT live in the runner: it was
  // removed (2026-08-12, manager 116a770c ruling) because its gate compared `root` against this
  // runner's own REPO_ROOT (self), not against the live-loop checkouts, so a worktree runner with
  // `--root <main-repo>` passed the gate and killed the very sessions driving the loop. Fixture
  // teardown process reclaim is now owned by the limited-path callers: provision-verify-worktree.sh
  // --teardown and integration-batch-merge.sh (both scoped to an explicit worktree path). Never
  // re-add an automatic reclaim here — the negative control must not run in the live suite path.
  process.stderr.write(
    `full-suite-runner: FINAL state=${finalState.state}${finalState.reason ? ` reason=${finalState.reason}` : ""} durationMs=${durationMs} exit=${exitCode}\n`
  );
  // gap-verification-round-in-one-shot-worktree — close the one-shot worktree now that the verdict is
  // on disk (the round record + log live in the MAIN repo's stateDir, so tearing the worktree down
  // loses nothing). The crash/signal handlers above also teardown; this is the normal-completion path.
  teardownOneShot();
  return green ? 0 : 1;
}

/**
 * AC6 (gap-no-criterion-records-its-own-cost-checker-cost-jsonl) — append ONE suite-duration row
 * to .quay/verification-round.jsonl on EVERY suite completion (pure append; NEVER overwrites the
 * single-state full-suite-state.json). This closes the "sequence stopped at 05:03" defect: the
 * outer's closure pass could be blocked by a red window and skip its write, but the runner is a
 * separate process that ALWAYS finishes, so the duration history can no longer die mid-sequence.
 * Row shape: {round, startedAt, durationMs, laneCount, pass, fail, load, at, tests?, cancelled?,
 * perTestMs?} — round = last-round+1 (same rule the outer closure pass uses), load = /proc/loadavg
 * 1-min at finish. tests/cancelled/perTestMs are AC1 (gap-quality-criteria-are-point-in-time-no-trend-
 * criteria): the per-run metrics that feed the trend criterion (trend-check.ts).
 */
export function appendSuiteDurationRecord(
  root: string,
  opts: {
    startedAt: string;
    durationMs: number;
    laneCount: number;
    green: boolean;
    tests?: number;
    cancelled?: number;
  },
): void {
  const file = path.resolve(root, ".quay", "verification-round.jsonl");
  let round = 1;
  try {
    if (fs.existsSync(file)) {
      const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const r = JSON.parse(lines[i]);
          if (typeof r?.round === "number") {
            round = r.round + 1;
            break;
          }
        } catch {
          // malformed line — keep scanning backwards for the last valid round
        }
      }
    }
  } catch {
    // fail-open: never break the suite verdict on a round-record write
  }
  // AC1 (gap-quality-criteria-are-point-in-time-no-trend-criteria): extend the round record with
  // tests/cancelled/perTestMs — the per-run metrics that make the TREND criterion (trend-check.ts)
  // possible. perTestMs = durationMs / tests (ms per test); omitted when tests is absent/0 so a
  // legacy-format row without counts stays parseable. Optional fields are included only when
  // present — existing readers that assert exact fields (checker-cost.test.mjs AC6) keep passing.
  const perTestMs =
    opts.tests !== undefined && opts.tests > 0 && opts.durationMs > 0
      ? Math.round((opts.durationMs / opts.tests) * 1000) / 1000
      : undefined;
  const rec: Record<string, unknown> = {
    round,
    startedAt: opts.startedAt,
    durationMs: opts.durationMs,
    laneCount: opts.laneCount,
    pass: opts.green ? 1 : 0,
    fail: opts.green ? 0 : 1,
    load: getLoad1(),
    at: new Date().toISOString(),
  };
  if (opts.tests !== undefined) rec.tests = opts.tests;
  if (opts.cancelled !== undefined) rec.cancelled = opts.cancelled;
  if (perTestMs !== undefined) rec.perTestMs = perTestMs;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(rec)}\n`, "utf8");
  } catch {
    // fail-open
  }
}

/**
 * --fail-fast-check（gap-red-window-has-no-automatic-executor Contract invoke）：
 * 构造一次失败 suite ⇒ 验证 RED 自动触发链端到端：
 *   runner 写 state=red → suite-state-trigger 的 runOnce 检测到转变 →
 *   记 SUITE-RED 事件 → stopSignal 在位（state=red + reason=failed 即信号，AC1(b)/AC5）。
 * 用临时根（hermetic），不触碰真实 `.quay/full-suite-state.json`。退出 0 = 链验证通过；
 * 退出非 0 = 链某环断裂（触发者坏了，外层据此知道机制失效，而不是红着无人处置）。
 */
async function failFastCheck(): Promise<number> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-ffc-"));
  try {
    const fakeCommand = 'echo "not ok 1 - fail-fast-check (RED auto-trigger control)"; exit 1';
    // --fail-fast-check is a lightweight hermetic control (NOT a heavy full-suite op) — it must skip
    // the resource gate (run() checks argv for the marker), so a loaded machine cannot make the
    // Contract self-check flake on a WAIT.
    const code = await run(["--root", tmp, "--command", fakeCommand, "--fail-fast-check"]);
    const { status, events, stopSignal } = runOnce(tmp);
    const redEv = events.find((e) => e.event === "SUITE-RED") ?? null;
    const state = redEv?.state;
    // gap-streaming-red-cascade-amplifies-failures-array AC1/AC2 — the failure location may ride
    // `state.failures` (real file-attributable entries) OR `state.unattributed` (a no-file real
    // failure — the `not ok 1 - fail-fast-check` control line carries no file). Both are the
    // SUITE-RED event's failureLocation for the dispatch decision; count both.
    const failures = state?.failures ?? redEv?.failureLocation ?? [];
    const unattributed = state?.unattributed ?? [];
    const payloadCount = failures.length + unattributed.length;
    console.log(
      `fail-fast-check: suite exit=${code} state=${status} reason=${redEv?.state?.reason ?? "?"} stopSignal=${stopSignal} ` +
        `failures=${failures.length} unattributed=${unattributed.length} suiteRedEvent=${redEv ? `recorded early=${redEv.early}` : "MISSING"} events=${events.length}`,
    );
    if (code !== 1) {
      console.error("fail-fast-check FAIL: expected the fake suite to exit 1 (red)");
      return 1;
    }
    if (status !== "red") {
      console.error(`fail-fast-check FAIL: expected state=red, got ${status}`);
      return 1;
    }
    if (!stopSignal) {
      console.error("fail-fast-check FAIL: expected stopSignal (state=red + reason=failed IS the stop-dispatch signal)");
      return 1;
    }
    if (!redEv) {
      console.error("fail-fast-check FAIL: expected a SUITE-RED event recorded by suite-state-trigger");
      return 1;
    }
    if (redEv.state?.reason !== "failed") {
      console.error(`fail-fast-check FAIL: expected reason=failed on the red state, got ${redEv.state?.reason}`);
      return 1;
    }
    if (payloadCount === 0) {
      console.error(
        "fail-fast-check FAIL: expected the SUITE-RED event to carry the failure location (state.failures / state.unattributed / failureLocation) — the red-window dispatch decision needs it",
      );
      return 1;
    }
    console.log("fail-fast-check OK: runner wrote state=red reason=failed → trigger recorded SUITE-RED → stopSignal in place + failureLocation carried");
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * --wait-check（gap-full-suite-runner-marks-test-sh-gate-wait-as-failed Contract measure）：
 * 构造一次 test.sh INTERNAL gate-WAIT 场景（WAIT 标记 + exit 1，一行测试都没跑）⇒ 验证 ABORT 链
 * 端到端：
 *   runner 写 state=red reason=aborted → suite-state-trigger 的 runOnce 检测到转变 →
 *   记 SUITE-RED 事件 → stopSignal 缺位（aborted ≠ 代码风险信号，不设 stop-dispatch）。
 * 用临时根（hermetic），不触碰真实 `.quay/full-suite-state.json`。退出 0 = ABORT 链验证通过；
 * 退出非 0 = 链某环断裂（gate-WAIT 假红再现——reason-axis 的残余缺口）。这是 --fail-fast-check
 * （FAILED 链）的 ABORT 侧孪生控制。
 */
async function waitCheck(): Promise<number> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-wc-"));
  try {
    // The concrete 17:46Z FALSE-RED shape: test.sh's INTERNAL resource-gate fail-closed prints the
    // WAIT marker to stderr and exits 1 in ~6s WITHOUT running a single test. The runner must classify
    // this as reason=aborted (NO correctness conclusion), never failed — a failed label would stop
    // dispatch on code risk with zero evidence.
    const fakeCommand =
      'echo "scripts/test.sh: resource gate says WAIT — not running the full suite (numbers above). Re-run when the gate reports GO." >&2; exit 1';
    // --wait-check is a lightweight hermetic control (NOT a heavy full-suite op) — it must skip the
    // resource gate (run() checks argv for the marker), so a loaded machine cannot make the Contract
    // self-check flake on a WAIT.
    const code = await run(["--root", tmp, "--command", fakeCommand, "--wait-check"]);
    const { status, events, stopSignal } = runOnce(tmp);
    const redEv = events.find((e) => e.event === "SUITE-RED") ?? null;
    console.log(
      `wait-check: suite exit=${code} state=${status} reason=${redEv?.state?.reason ?? "?"} stopSignal=${stopSignal} ` +
        `suiteRedEvent=${redEv ? `recorded early=${redEv.early}` : "MISSING"} events=${events.length}`,
    );
    if (code !== 1) {
      console.error("wait-check FAIL: expected the fake gate-WAIT suite to exit 1 (red)");
      return 1;
    }
    if (status !== "red") {
      console.error(`wait-check FAIL: expected state=red, got ${status}`);
      return 1;
    }
    if (!redEv) {
      console.error("wait-check FAIL: expected a SUITE-RED event recorded by suite-state-trigger (red still noticed, routed by reason)");
      return 1;
    }
    if (redEv.state?.reason !== "aborted") {
      console.error(
        `wait-check FAIL: expected reason=aborted on the red state (gate-WAIT = NO correctness conclusion), got ${redEv.state?.reason}`,
      );
      return 1;
    }
    if (stopSignal) {
      console.error("wait-check FAIL: expected NO stopSignal (aborted must NOT stop dispatch on code risk)");
      return 1;
    }
    console.log("wait-check OK: runner wrote state=red reason=aborted → trigger recorded SUITE-RED → stopSignal absent (no stop-dispatch)");
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * --static-check-check（gap-full-suite-state-red-no-failure-detail-static-check-invisible Contract
 * invoke）：构造一次 STATIC-CHECK 违规 suite ⇒ 验证 STATIC-CHECK 链端到端：
 *   runner 写 state=red reason=static-check + 机器可读字段（violations/ceiling/newSinceBaseline）
 *   + failures[] 填充违规明细（候选 B）→ suite-state-trigger 的 runOnce 检测到转变 →
 *   记 SUITE-RED 事件 → stopSignal 在位（static-check 红是共享闸门失败 ⇒ 停派发）。
 * 用临时根（hermetic），不触碰真实 `.quay/full-suite-state.json`。退出 0 = 链验证通过；
 * 退出非 0 = 链某环断裂（静态检查红仍不可读——本任务要消灭的缺口）。
 */
async function staticCheckCheck(): Promise<number> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-scc-"));
  try {
    // The 2026-08-08 20:48Z shape: task-contract-check ratchet violations — test.sh aborts (set -e)
    // BEFORE running tests, so the stream shows the VIOLATION/summary/ratchet lines and a non-zero
    // exit, NO TAP summary, NO FULL-SUITE-EXIT marker. The pre-fix runner labelled this reason=failed
    // with failures=[] empty — the readability gap this task closes.
    const fakeCommand =
      'echo "VIOLATION: tasks/gap-foo.md — V1: Contract block missing invariant line"\n' +
      'echo "VIOLATION: tasks/gap-bar.md — V2: band value out of range"\n' +
      'echo "violations: 11 unique across 9 task(s); info findings (non-ratchet, pre-opt-in baseline): 0 — see --json for details"\n' +
      'echo "ratchet ceiling: 6; new since baseline: 6 (tasks/gap-foo.md: V1, tasks/gap-bar.md: V2); resolved: 0"\n' +
      "exit 1";
    // --static-check-check is a lightweight hermetic control (NOT a heavy full-suite op) — it must
    // skip the resource gate (run() checks argv for the marker), like its fail-fast / wait siblings.
    const code = await run(["--root", tmp, "--command", fakeCommand, "--static-check-check"]);
    const { status, events, stopSignal } = runOnce(tmp);
    const redEv = events.find((e) => e.event === "SUITE-RED") ?? null;
    const s = redEv?.state ?? null;
    console.log(
      `static-check-check: suite exit=${code} state=${status} reason=${s?.reason ?? "?"} stopSignal=${stopSignal} ` +
        `violations=${s?.staticCheck?.violations ?? "?"} ceiling=${s?.staticCheck?.ceiling ?? "?"} ` +
        `newSinceBaseline=${s?.staticCheck?.newSinceBaseline ?? "?"} failures=${s?.failures?.length ?? 0} ` +
        `suiteRedEvent=${redEv ? `recorded early=${redEv.early}` : "MISSING"} events=${events.length}`,
    );
    if (code !== 1) {
      console.error("static-check-check FAIL: expected the fake static-check suite to exit 1 (red)");
      return 1;
    }
    if (status !== "red") {
      console.error(`static-check-check FAIL: expected state=red, got ${status}`);
      return 1;
    }
    if (s?.reason !== "static-check") {
      console.error(`static-check-check FAIL: expected reason=static-check (AC3 — distinguishable from test-failure failed), got ${s?.reason}`);
      return 1;
    }
    if (s?.staticCheck?.violations !== 11) {
      console.error(`static-check-check FAIL: expected staticCheck.violations=11 (AC2 machine-readable count), got ${s?.staticCheck?.violations}`);
      return 1;
    }
    if (s?.staticCheck?.ceiling !== 6) {
      console.error(`static-check-check FAIL: expected staticCheck.ceiling=6 (AC2), got ${s?.staticCheck?.ceiling}`);
      return 1;
    }
    if (s?.staticCheck?.newSinceBaseline !== 6) {
      console.error(`static-check-check FAIL: expected staticCheck.newSinceBaseline=6 (AC2), got ${s?.staticCheck?.newSinceBaseline}`);
      return 1;
    }
    if (!stopSignal) {
      console.error("static-check-check FAIL: expected stopSignal (static-check red IS a shared-gate failure ⇒ stop dispatch)");
      return 1;
    }
    if (!s?.failures || s.failures.length === 0) {
      console.error("static-check-check FAIL: expected failures[] to carry the static-check violation details (AC4 candidate B)");
      return 1;
    }
    if (!redEv) {
      console.error("static-check-check FAIL: expected a SUITE-RED event recorded by suite-state-trigger");
      return 1;
    }
    if (redEv.state?.reason !== "static-check") {
      console.error(`static-check-check FAIL: expected the SUITE-RED event state reason=static-check, got ${redEv.state?.reason}`);
      return 1;
    }
    console.log("static-check-check OK: runner wrote state=red reason=static-check + machine-readable counts → trigger recorded SUITE-RED → stopSignal in place + failures[] carry violation details");
    return 0;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ── CLI argument discipline (tasks/gap-suite-evidence-report) ──────────────────────────────────────
//
// THE DEFECT THIS CLOSES (measured 2026-12-06): the entry block below sliced argv and called
// `run(argv)` unconditionally, so `--help` was treated as ordinary input — the runner provisioned a
// worktree, wrote `running` into .quay/full-suite-state.json and started a round (aborted, but the
// state file was overwritten). A diagnostic/flag typo must never have side effects, and "the flag is
// unrecognised" must never be indistinguishable from "no flag was given" (硬规则 3b).
//
// THE CONTRACT:
//   · `--help` / `-h` anywhere ⇒ print usage, exit 0, and ⛔ do NOT call run(): no worktree, no state
//     write, no suite. Help is checked BEFORE value consumption so `--root --help` cannot swallow it.
//   · an unrecognised argument, or a value flag with no value, ⇒ usage on stderr + exit 2, again
//     without calling run().
//   · only the known surface proceeds. This list is the runner's own argv surface — it is deliberately
//     explicit so adding a flag is a conscious act (a silent "ignore unknown args" posture is exactly
//     what let `--help` start a suite).
const RUNNER_VALUE_FLAGS: readonly string[] = [
  "--root",
  "--state-dir",
  "--state-file",
  "--log-file",
  "--command",
  "--lane-count",
  "--shards",
  "--serial-concurrency",
  "--lowconc-concurrency",
  "--buckets",
  "--runner",
  "--run-id",
  "--planned-files",
  "--planned-files-file",
];
const RUNNER_BOOLEAN_FLAGS: readonly string[] = [
  "--one-shot-worktree",
  "--no-systemd-run",
  "--sync", // documented no-op: the runner always waits for the suite; kept for manual-full-suite.sh
  "--fail-fast-check",
  "--static-check-check",
  "--wait-check",
];

export type RunnerCliParse =
  | { kind: "help" }
  | { kind: "error"; message: string }
  | { kind: "run" };

/** Pure argv classifier for the CLI entry. See the contract comment above. */
export function parseRunnerCliArgs(argv: readonly string[]): RunnerCliParse {
  // Help wins over everything, and is found BEFORE any value flag consumes tokens.
  for (const a of argv) {
    if (a === "--help" || a === "-h") return { kind: "help" };
  }
  const valueFlags = new Set(RUNNER_VALUE_FLAGS);
  const booleanFlags = new Set(RUNNER_BOOLEAN_FLAGS);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (valueFlags.has(a)) {
      const v = argv[i + 1];
      if (v === undefined) return { kind: "error", message: `missing value for ${a}` };
      i++; // consume the value even if it looks like a flag (a --command may legitimately contain one)
      continue;
    }
    if (booleanFlags.has(a)) continue;
    return { kind: "error", message: `unknown argument '${a}'` };
  }
  return { kind: "run" };
}

export function runnerUsage(): string {
  return `full-suite-runner.ts — run one bounded full-suite round and write its state/round record.

Usage:
  node --experimental-strip-types plugin/scripts/full-suite-runner.ts [options]

Options:
  --root <dir>                  the tested checkout (default: this repo)
  --state-dir <dir>             .quay state/log dir (default: <root>/.quay)
  --state-file <path>           default: <state-dir>/full-suite-state.json
  --log-file <path>             default: <state-dir>/full-suite.log
  --command <cmd>               the suite command (default: bash scripts/test.sh)
  --buckets <task-id>           run the task's bucket subset via test.sh --buckets
  --lane-count <n>              test.sh concurrency (default: host-derived)
  --shards <n>                  OPT-IN shard mode (default 1 = single scheduler): the suite scheduler
                                splits the selected set into n shards, runs them in parallel, and
                                accepts the round only when the shard certificates bind one
                                base/candidate/config and partition the full selection exactly
                                (docs/analysis/suite-parallel-ab.json holds the A/B that adjudicates
                                whether this may become the default)
  --serial-concurrency <n>      serial-phase concurrency (QUAY_SERIAL_CONCURRENCY)
  --lowconc-concurrency <n>     lowconc-phase concurrency (QUAY_LOWCONC_CONCURRENCY)
  --runner <outer|inner>        layer identity recorded on the round
  --run-id <id>                 round id (default: a fresh uuid)
  --planned-files <csv>         explicit planned file set
  --planned-files-file <path>   planned file set from a file
  --one-shot-worktree           run in a fresh detached worktree
  --no-systemd-run              do not wrap the suite in a systemd scope
  --sync                        documented no-op (the runner always waits for the suite)
  --fail-fast-check             hermetic control: fake failing suite
  --static-check-check          hermetic control: fake static-check red
  --wait-check                  hermetic control: fake resource-gate WAIT
  --help, -h                    this help (NO side effects: no worktree, no state write, no suite)

Environment:
  QUAY_SUITE_HOME_MODE=isolated (default) — the suite's PROVIDER config roots (HOME, CODEX_HOME,
                                CLAUDE_CONFIG_DIR, XDG_*) point into the run's own
                                <tmp>/quay-run-<id>/home; a minimal credential/config subset is
                                seeded read-only from the operator home (mode 0600). Creation/seeding
                                failure is fail-closed (state=red reason=aborted), never a silent
                                fallback to the real home.
  QUAY_SUITE_HOME_MODE=inherit  — escape hatch: children inherit the operator's HOME/CODEX_HOME/
                                CLAUDE_CONFIG_DIR (pre-isolation behavior; logged every round).
                                Unknown values abort the round.
  QUAY_SUITE_HOME_SCOPE=<path>  — narrow the mode above to ONE workspace (worktree or its source
                                workspace); outside it the override does not apply.
  $XDG_CONFIG_HOME/quay/suite-home-mode (default $HOME/.config/quay/suite-home-mode)
                                — per-workspace rules: "<isolated|inherit> <workspace-root>".
                                An unscoped "inherit" line is rejected; unscoped "isolated" is the
                                default. Exact worktree beats source workspace beats the default.
                                Every round prints a "suite-home-policy {json}" line naming the
                                selected scope and effective mode.

Unknown arguments exit 2 and start nothing.
Exit: 0 green · 1 red or resource-gate WAIT · 2 bad usage.`;
}

const isDirect = process.argv[1] && path.basename(process.argv[1]).replace(/\.(?:js|ts|mjs)$/, "") === "full-suite-runner";
if (isDirect) {
  const argv = process.argv.slice(2);
  const cli = parseRunnerCliArgs(argv);
  if (cli.kind === "help") {
    process.stdout.write(`${runnerUsage()}\n`);
    process.exit(0);
  }
  if (cli.kind === "error") {
    process.stderr.write(`full-suite-runner: ${cli.message}\n${runnerUsage()}\n`);
    process.exit(2);
  }
  const exitCode = argv.includes("--fail-fast-check")
    ? await failFastCheck()
    : argv.includes("--static-check-check")
      ? await staticCheckCheck()
      : argv.includes("--wait-check")
        ? await waitCheck()
        : await run(argv);
  process.exit(exitCode);
}
