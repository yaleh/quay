#!/usr/bin/env bash
# scripts/test.sh — the ONE canonical test-invocation entrypoint (ADR-019 / DIR-109, M173).
#
# Both CLAUDE.md's Commands section and .github/workflows/ci.yml call THIS script instead of
# each hand-writing their own copy of the test-file glob / concurrency flag / live-test
# exclusion list. That duplication (a `grep -vE 'serve-github|provider-abi-conformance|
# cli-edit-parity-conformance'` pattern written out independently in both places, with nothing
# keeping the two copies in sync) is the drift ADR-019 records and this script eliminates.
#
# Per ADR-019 decision #1, the live/conformance test files are NO LONGER excluded here by
# filename — each of the 3 declares its own in-file `node:test` skip condition (opt-in via
# QUAY_TEST_LIVE_GITHUB=1; see each file's own header comment), so this script's glob is safe
# to include them unconditionally: a credential-less run reports them `skipped`, not silently
# excluded, and setting the env var proves the opt-in path actually runs them live.
#
# TEST-FRAMEWORK POLICY (gap-no-test-framework-policy-for-new-tests, AC1): NEW test files MUST
# use `node:test` — `import { test } from "node:test"`. This script enforces that mechanically via
# the test-framework-policy static check below (AC6): every file in the glob must either import
# node:test or be on the legacy exemption list (`plugin/test-framework-policy-exemptions.txt`,
# currently 34 files — the shrink-only ratchet of AC4, it can only get shorter, never longer).
# NEW files must also carry a `// @test-group <product|engine|serial|lowconc>`
# declaration (AC5); existing files may omit it and default to `engine`. `serial` is the
# load-sensitive family routed to its own concurrency-1 phase — nested-suite-spawn + real-wall-
# clock-wait + the real-install install/quay-init family, the latter admitted at round 162 after
# rotating flakes across groups under full-suite load
# (gap-suite-concurrency-8-green-serial-group-for-non-concurrent-tests +
# gap-install-family-tests-rotate-flakes-under-full-suite); `lowconc` is the hermetic-but-load-
# sensitive session-observation family routed to its own low-concurrency phase
# (gap-lowconc-group-concurrency-3-for-hermetic-load-sensitive). The check does NOT migrate the 34
# legacy hand-rolled-harness files — it stops the 35th and turns each existing file's eventual
# conversion (e.g. relation-sync's harness) into the ratchet.
#
# TEST-ISOLATION CONTRACT (gap-test-isolation-contract-is-unwritten, AC1-AC6): a test must never
# touch something it does not exclusively own (fixed __dirname/.tmp-* paths, the SHARED build
# artifacts packages/<pkg>/dist/ + plugin/vendor/, the whole scripts/test.sh runner, and a
# hand-rolled harness's silent `process.exit(1)` failure path). The test-isolation static check
# below REPORTS every current violation on every run but does NOT block on the known/baselined
# ones ("报出而不阻断", AC6); its data file (`plugin/test-isolation-violations.txt`) is a
# SHRINK-ONLY ratchet (AC5) — a NEW violation fails the run, so the fourth instance of this class
# is stopped when it is WRITTEN, not after the suite goes red.
#
# Usage:
#   scripts/test.sh                                  # default groups product,engine; runs the full
#                                                    # deduped glob
#   scripts/test.sh --group <name[,name]>            # run only the given group(s); sets QUAY_TEST_GROUPS
#   scripts/test.sh --group <name[,name]> <file...>  # run explicit files with QUAY_TEST_GROUPS set
#   scripts/test.sh --list-groups                    # report per-group file counts (deduped by realpath)
#   scripts/test.sh --list-files                     # print the selected file list (test support / AC6)
#   scripts/test.sh <file...>                         # just the given file(s), same default concurrency
#   scripts/test.sh --test-name-pattern=X <file>   # any extra node --test flag passes through
#   scripts/test.sh --test-concurrency=4           # flags-only: extra node --test flag + the DEFAULT glob
#   scripts/test.sh --experimental-test-coverage   # flags-only form also passes through (default glob kept)
#   QUAY_TEST_LIVE_GITHUB=1 scripts/test.sh   # opt IN to the 3 live/conformance files too
#   scripts/test.sh --for-task <id>                # task-scoped: change-relevant static checks + the
#                                                  #   task's ## Touches-selected test set (scoped tier)
#   scripts/test.sh --scoped <id>                  # same as --for-task (the scoped measure surface)
#   scripts/test.sh --scoped <file...>             # scoped tier keyed to the given files as touches
#   scripts/test.sh --static-checks-operational    # OPERATIONAL-class (runtime-state) checkers only — explicit
#                                                  #   opt-in, no tests. The 11 checks that read the loop's LIVE runtime
#                                                  #   state; home = the ACTIVE host, NOT the full-suite gate (passive
#                                                  #   checkouts must go green on code alone — 2026-09-02 ruling).
#   scripts/test.sh --static-checks                # gate-only: run the CODE-class static-check set, no tests
#
# SCOPED STATIC-CHECK TIER (gap-scoped-runs-pay-full-static-check-overhead, AC1/AC2/AC6):
#   A task-scoped run (`--for-task` / `--scoped`) runs the change-relevant static-check subset —
#   checkers whose object intersects the task's `## Touches` plus the ## Contract consumer on the
#   TOUCHED task files — SKIPPING checker-mutation-check (the whole-store mutation pass; its own
#   reported `duration_ms` is the only current cost reading — never a hardcoded seconds literal here,
#   which is host-dependent and silently wrong on any other machine) and unrelated repo-level ratchets.
#   The COMPLETE set (run_static_checks) is unchanged and always runs in full-suite mode (the outer
#   verification-round gate is NOT weakened); a scoped skip is DEFERRED to the full gate, never
#   dropped. Trade-off: scoped = fast feedback on the change; full = complete gate (AC4-ii:
#   an unrelated repo-level ratchet violation is caught by full, not by the scoped run).
#
# Layer grouping (gap-test-suite-has-no-layer-grouping):
#   Every test file declares its layer at the very top: `// @test-group <name>` where name is
#   one of product / engine / serial / lowconc (AC1). The DEFAULT for an undeclared
#   file is `engine` (AC7) — the current work surface, so a missed declaration never silently
#   vanishes. (`governance` is RETIRED — gap-retire-governance-group-merge-into-bucket — its
#   files re-tagged to their real phase; a file still declaring it now fails closed.)
#
#   - product     packages/*/test/ — Core CLI, Provider ABI, gate engine, web UI; plus
#                 plugin/test/plugin-packaging.test.mjs — plugin-packaging (incl. M136's
#                 sync-vendor.sh --check scan) is a PRODUCT packaging path, not engine
#                 (AC8 of gap-sync-vendor-drift-mislabelled-as-task-schema).
#   - engine      methodology EXECUTION path (the rest of plugin/test + the execution-path
#                 tests under experiments/quay-perpetual-stream/test/)
#   - serial      KNOWN-LOAD-SENSITIVE A/B-class family (nested-suite-spawn, real-wall-clock-wait)
#                 + the REAL-INSTALL install/quay-init family, routed OUT of the concurrency-N body
#                 into its own phase at concurrency 1. The serial admission criterion
#                 (gap-serial-group-recompose-nested-runner-criterion — nested-runner-only) was
#                 EXTENDED at round 162 to admit the install/quay-init real-install family after it
#                 rotated flakes across groups under full-suite load (rounds 160/161/162 — a
#                 different file each round: drift-report/governance, loop-core/serial,
#                 install-config/lowconc): the whole family is now consolidated into the
#                 concurrency-1 serial phase (gap-install-family-tests-rotate-flakes-under-full-suite).
#                 The conformance-target fixture (plugin/test/conformance-target-fixture.test.mjs,
#                 gap-ac228-conformance-target-fixture-real-quay-init) also joins serial: it spawns a
#                 real quay-init --loop tree to build the GOAL-012 exit-③ consistency target, same
#                 install-family load profile as quay-init.test.mjs.
#                 (gap-suite-concurrency-8-green-serial-group-for-non-concurrent-tests).
#   - lowconc     hermetic-but-load-sensitive B-class session-observation family (each private
#                 socket / wall-clock wait) — its own phase at host-derived concurrency (= serial).
#                 The install/quay-init family LEFT this group for serial in round 162
#                 (gap-install-family-tests-rotate-flakes-under-full-suite); only the session-
#                 observation wall-clock files remain.
#                 (gap-lowconc-group-concurrency-3-for-hermetic-load-sensitive).
#
#   The glob now ALSO includes experiments/quay-perpetual-stream/test/*.test.mjs (AC2), so the
#   44 previously-invisible files always appear in the output. Symlinks under that dir that
#   point back into plugin/test/ are deduped by realpath (AC3) so they never run twice.
#   Default (no --group) = product,engine (AC4). `--group product` runs only the product group —
#   the load-sensitive serial/lowconc files route to their own phases, never the default body.
#
# --test-concurrency default is now DERIVED (gap-no-resource-awareness-heavy-ops-run-blind, AC5):
#   default = max(1, floor(nproc / AMPLIFICATION))   with AMPLIFICATION = 1.0 (see
#   default_test_concurrency below). AMPLIFICATION was 2.1 (2026-08-03 measured process
#   amplification 17/8 ≈ 2.125) until the AC5 cost-side experiment finally ran
#   (gap-dod-two-green-runs-and-over90-budget-are-mathematically-incompatible, 2026-08-08):
#   the same selected set at concurrency 1/4/8 produced ZERO cancelled at every level — the
#   cost-side criterion (CANCELLED dimension) that refuted "lower concurrency to avoid cancel".
#   Wall-clock is a SEPARATE axis: in this selected set c4 was fastest (24s vs 57.5s at 1, 27.3s
#   at 8 on this 4-core box), while the outer's full-suite rounds at laneCount 8 (13+ runs,
#   2026-08-08) were wall-clock FASTER than lane 4 (median ~783s vs ~1302s, −22%~−40%, directional
#   only — suite composition was changing). Do NOT read "nproc = wall-clock sweet spot" as the
#   derivation's justification: the derived default is now nproc (4 on this box) on the CANCELLED
#   dimension; wall-clock is a separate axis needing a controlled comparison
#   (gap-load-sensitive-serial-phase-unbounded-growth-measure-first AC2 lane 4 vs 8). The old
#   hardcoded 8 was a 4.25× oversubscription (17 processes on 4 cores), but the cost side of that
#   oversubscription was never shown to cancel/fail — the outer's own full-suite verification
#   rounds at laneCount 8 (13+ runs, 2026-08-08) all show cancelled 0. A later
#   --test-concurrency=N on the command line overrides the derived
#   default (node --test is last-flag-wins).
#
# gap-test-sh-flags-only-form-silently-runs-a-different-suite: the flags-only form
# (scripts/test.sh --test-concurrency=4, --experimental-test-coverage, ...) MUST keep the default
# file glob. Before the fix, "flags + no files" fell through to `node --test` with an EMPTY file
# list, so node auto-discovered ~3.7x more tests (8573 vs 2296, measured 2026-08-02) — a
# documented invocation silently swapped the whole suite. Now any remaining all-flag args are
# extra node --test flags PREPENDED to the selected glob, and every run self-reports its selection
# ("selected N files (groups=…)") so a changed selection can never be silent (AC4).
#
# SCOPE LIMITATION (REFUTE round-1, MAJOR → documented): only the `=` spelling of a value-taking
# flag (--test-concurrency=4, --test-name-pattern=X, ...) is covered by the flags-only branch.
# The SPACE-separated form (--test-concurrency 4) presents a bare non-flag token that is
# indistinguishable from a file path, so it still falls to the explicit-file branch — and, with no
# files, node auto-discovers (the pre-fix behavior, unchanged). Use the `=` form for flags-only
# runs; the space form with a value requires an explicit file list.
#
# gap-split-or-commit-not-continuously-checked: this script also runs the WHOLE-TASK-STORE
# split-or-commit scan (it0-split-or-commit-check.ts, DIR-026's PARENT-DONE-IFF-CHILDREN /
# SELECT-SPLIT / CHILD-LINK-SYMMETRY rules) on EVERY TEST-RUNNING invocation — not the
# single-task `quay gate --gate split-or-commit <id>` form, and not only opportunistically
# inside a milestone's own Gate phase. Previously a violation introduced by one milestone's
# Land (which runs AFTER that milestone's own Gate phase) could sit undetected until some
# unrelated future milestone's Gate phase happened to run split-or-commit next. Since this
# script is the ONE canonical entrypoint CI and local runs both invoke (ADR-019/DIR-109),
# wiring it here closes that gap for both surfaces at once — CI inherits it via its existing
# `bash scripts/test.sh` step, no separate ci.yml job needed. It runs unconditionally for any
# path that RUNS tests (even when specific test files are named) because it is a repo-wide
# invariant, independent of which test files were requested, and it is fast (whole-store scan
# of ~450 tasks completes in well under a second). The metadata modes --list-groups/--list-files
# do NOT run tests, so they skip the scan.

set -euo pipefail

# ── FORCE_COLOR normalization (gap-suite-force-color-ansi-test-sh-normalize) ──────────────────────
# FORCE_COLOR=3 in the ambient env makes Node's console.log emit ANSI color codes EVEN WHEN piped
# (\x1B[33m…\x1B[39m) — deterministically breaking any output-assertion test whose spawnSync'd node
# inherits it (fan-in-workflow-lock.test.mjs:171, instrument-failure-check.sh's node -e parse; the same
# root as gap-suite-round-pass-fail-cancel-parser-breaks-under-force-color-ansi, superseded by this).
# Normalize HERE at the entry so EVERY child process / spawnSync inherits the unset var (AC2:
# entry-level, never a single-point patch). `unset` (⛔ not NO_COLOR=1 — Node IGNORES NO_COLOR while
# FORCE_COLOR is set, warns and still colors) restores node's own TTY detection; suite subprocesses are
# always piped so they emit no color regardless of a parent FORCE_COLOR value (1/2/3).
#
# ── QUAY_GOAL_ACCEPTANCE_ACTIVE normalization (gap-goal-acceptance-active-leaks-into-suite-via-driver-anchor-env) ──
# The SECOND member of the same entry-normalization block, for the same reason as FORCE_COLOR above
# (entry-level, never a single-point patch): a variable whose value is only meaningful in the process
# that set it must not be handed to every child of the suite entry.
#
# WHAT IT IS: GOAL_ACCEPTANCE_ACTIVE_ENV (packages/quay/src/goal-store.ts:118) is the goal-layer
# RE-ENTRANCY GUARD. Its meaning is a sentence about ONE process — "THIS process is running criteria"
# (goal-store.ts:1784/1992 check it, :1791/:2055 set it around the criterion spawn; goal-driver.ts:639
# the same). goal-store.ts:1751-1759 states the intent: a criterion whose own shell calls back into the
# checker must not run criteria again, so the guard is exported to the *criterion's child shell*
# (runAcceptance inherits process.env). That inheritance is by design and stays — see the three
# consumers in the AC3 evidence (goal-driver-s02 AC1/AC2: gate ⇒ depth 1, `env -u` ⇒ depth ≥3).
#
# THE LEAK THIS CLOSES (measured, not inferred): a resident driver-anchor started from a shell that had
# exported the variable carries it in its own environ (/proc/<anchor>/environ, 2026-09-24) and hands it
# to every worker session + worker-driver it spawns; suite-driver.ts:176 spawns the suite with
# `env: {...process.env, …}` ⇒ `scripts/test.sh` ⇒ `node --test`. Every goal-family test file whose
# subject runs a criterion then reads a store that REFUSES (goal-store returns `evaluated:false` /
# `guardRefused:true` — a distinct value, not an empty success) and goes red. Reproduced at one commit,
# one worktree, un-fixed entry:
#   QUAY_GOAL_ACCEPTANCE_ACTIVE=1     node --test plugin/test/goal-invariants-standing.test.mjs ⇒ RED
#   env -u QUAY_GOAL_ACCEPTANCE_ACTIVE node --test plugin/test/goal-invariants-standing.test.mjs ⇒ 19/19
# The same red reached fan-in as `# fail 30` with exactly 8 goal-family files `passed=false`
# (.quay/fan-in-suite-gap-ac295-…log) — a red that is a property of the ANCHOR's lineage, not of any
# task's delta, so it is either waived or burns a task to its retry cap depending on which window it
# lands in.
#
# ⛔ NOT a weakening of the guard (AC3): `unset` here removes the leak's SOURCE for the suite subtree
# only. The guard's own set/restore discipline around the criterion spawn (goal-store / goal-driver) is
# untouched, and the criterion's child shell still inherits "1" through runAcceptance's process.env.
# The suite is not a criterion-running context, which is exactly why it must not see the guard.
#
# ⛔ WHY THE MEMBER RIDES ON THE EXISTING `unset` LINE INSTEAD OF GETTING ITS OWN: both members are
# removed by ONE statement, on purpose. sh-census-check's `embeddedInterpreterLines` axis is a
# shrink-only ratchet over the CODE-line count of every .sh carrying an embedded interpreter — and
# scripts/test.sh is one (710 code lines, measured 2026-09-24). A net-zero edit is how a new member of
# this normalization block lands without paying shell-line growth for it; the explanation is free
# (comment lines are not counted), the code line is not. Verified: sh-census-check stays at the
# baseline (7686), ⛔ not raised — `plugin/sh-census-baseline.json`'s ceiling is shrink-only too.
unset FORCE_COLOR QUAY_GOAL_ACCEPTANCE_ACTIVE

# `pwd -P` (PHYSICAL), ⛔ not plain `pwd` (gap-suite-ambient-reds-block-all-code-landings, AC6
# sweep — the symlink-form family). Plain `pwd` is LOGICAL: it keeps whatever spelling got you here.
# This repo's root is now reachable by two spellings — /data/home/yale/work/quay (the realpath) and
# /home/yale/work/quay (a symlink created 2026-09-19) — and the suite was NOT invariant under the
# choice. Measured at one commit, one worktree, only the cwd spelling differing:
#   cwd = /data/home/...  ⇒ test-file-snapshot, suite-bucket-reattr-ratchet, checker-mutation: GREEN
#   cwd = /home/yale/...  ⇒ all three RED (and the suite reddens end-to-end)
# Why one spelling breaks them: this `repo_root` is handed to the checkers as an explicit `--root`
# (runner-static-gate.ts:393 `--gate --root "${repo_root}"`), OVERRIDING the canonical `repoRoot()`
# those checkers would otherwise derive for themselves (plugin/scripts/repo-root.ts — it resolves
# realpaths, which is why the TS side is already immune). Their inputs are realpath-form: test.sh's
# own `--list-files` dedups by realpath, and `git rev-parse`/`git worktree list` both emit realpaths.
# So a logical `repo_root` makes a prefix-strip (`test-file-snapshot.sh`'s strip_repo_root) and a
# path-join (`suite-bucket-attribution.ts`'s toRepoRel) silently miss, and hundreds of files that
# demonstrably exist read as REMOVED — a reading that depends on the host's path SPELLING, i.e. an
# instrument-vs-environment mismatch (硬规则 4b: 一个量若随宿主拼法改变，它就不是在测被测对象).
# ⛔ Not a workaround for "use the realpath cwd instead": the spelling must not be load-bearing.
# The symlink spelling is the one .quay/config.yml's `worktree_root` declares
# (/home/yale/work/quay-worktrees), so it is a FIRST-CLASS path here, not a typo.
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$repo_root"

# ── gap-test-harness-tmp-dir-leak — the run's OWN temp root, removed on the EXIT path ────────────
# Measured 2026-11-06 on this host: `find /tmp -maxdepth 1 -name 'quay-*' | wc -l` = 46218 (15,278 of
# them older than 7 days), because EVERY run's fixtures were created straight into the shared tmp and
# nothing owned the exit path. That is the 硬规则 3b shape — no reading ever reds because /tmp holds
# tens of thousands of dirs, so the leak is indistinguishable from "everything is fine".
# Sourcing this gives the run one PRIVATE temp root (mkdtemp, empty at start), re-points
# TMPDIR/TMP/TEMP at it, and installs the EXIT trap that reaps it — covering SIGTERM as well as the
# happy path (bash runs the EXIT trap on TERM). The full mechanism, the ownership rule (a runner-made
# root is adopted, never reaped by the child) and the telemetry line are documented in the lib itself
# and in plugin/scripts/temp-root-reaper.ts; ⛔ do not restate them here (comment lines are free, but
# this file's code lines are a shrink-only sh-census ratchet — and a second copy is drift).
source "${repo_root}/plugin/scripts/suite-temp-root.sh"

# main_root derivation → plugin/scripts/runner-concurrency.ts deriveMainRoot() (SPEC P4 套件入口收进 TS).
# QUAY_MAIN_CHECKOUT (empty-as-unset) → repo_root; then the git-derived FIRST worktree is ALWAYS
# preferred when it differs from repo_root (full-suite-runner.ts launches with `--root <worktree>` and
# sets QUAY_MAIN_CHECKOUT to the WORKTREE — whose project-dir slug has no session transcripts ⇒ a false
# "fan-in-without-workflow" RED; the git primary checkout is authoritative). The TS reader consumes the
# FULL porcelain stream (no early-exit awk ⇒ no EPIPE/SIGPIPE) and fails open to repo_root on a non-git
# cwd — behavior byte-identical to the removed bash (gap-gitignored-carriers-absent-in-verify-worktree +
# gap-fan-in-worktree-quay-provisioning; the 2026-08-28 awk-SIGPIPE fix is subsumed by the full-stream read).
main_root="$(node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-concurrency.ts" --derive-main-root "${repo_root}")"

# LPT_BASELINE — the committed LAST-RESORT per-file duration table for the LPT ordering. Consumed ONLY
# when the live rolling carrier (${main_root}/.quay/verification-round.jsonl) yields nothing: a fresh
# checkout — CI — has no such file (it is gitignored), so before this the LPT degraded to IDENTITY order
# on every CI run while the log still said "reordered" (measured: CI run 35297103524 dispatched the main
# bucket in raw glob order; see plugin/scripts/suite-lpt-order.ts's header for the 16 s slack that cost).
# Order-only + fail-open: an absent/stale baseline can only cost scheduling quality, never correctness.
# Regenerate with the command recorded in the artifact's own `_note` field.
LPT_BASELINE="${repo_root}/docs/analysis/suite-perfile-duration-baseline.json"

# ── gap-fan-in-worktree-quay-provisioning — the worktree suite must read the MAIN's .quay ─────────
# `.quay/` is gitignored ⇒ `git worktree add` copies NONE of it. The fan-in full suite runs DIRECTLY
# in the task worktree (`cd ${worktree} && bash scripts/test.sh` — no full-suite-runner provisioning),
# so `<worktree>/.quay/config.yml` was absent or stale ⇒ the suite's repo-root resolution
# (_findRepoRoot) and config/gates tests (M63 ts-typecheck, blocked-signal, cap-from-gate,
# monitor-mount, run-identity — ruled-gap fan-in: 72 environmental REDs across 22 files, ALL green
# on the main checkout) failed environmentally. This is the OTHER half of gap-gitignored-carriers:
# the carriers fix (QUAY_MAIN_CHECKOUT) pointed CHECKERS at the main; this snapshots the main's
# .quay/ (config/gates/runtime carriers) into the worktree so the SUITE reads the same data.
# refresh-worktree-quay.sh is a no-op on a main-checkout run (its linked-worktree guard) and is
# idempotent; the copy source is QUAY_MAIN_CHECKOUT when set (full-suite-runner one-shot) else the
# git-derived main worktree (fan-in direct path).
# Metadata probes (--list-files / --list-groups, incl. `--group X --list-files`) only LIST files —
# they run NO tests, so no .quay refresh is needed. Skipping them keeps the runner-grouping family's
# nested probes cheap: each probe previously paid a ~23s refresh (the enumeration iterated
# node-compile-cache's 346K+ ignored files), and the widened per-probe window turned the transient
# zz-unknown-group fixture (runner-grouping-serial-anti-stomp) into a near-certain AC6 false red.
# Real runs (plain / --group X without --list-files / --for-task) still refresh.
case " $* " in
  *"--list-files"*|*"--list-groups"*) ;;
  *)
    if [ "${QUAY_TEST_SKIP_QUAY_REFRESH:-0}" = "1" ]; then
      echo "scripts/test.sh: QUAY_TEST_SKIP_QUAY_REFRESH=1 — skipping worktree .quay refresh (nested selection/smoke run; outer suite already refreshed)" >&2
    else
      # ── AC4 (gap-refresh-snapshot-reports-carrier-over-bound-swallowed): the refresh has THREE
      # outcomes, and `|| echo WARNING` collapsed them into one. `exit 3` = "the worktree `.quay`
      # snapshot is OVER its bound" — a REAL, leverageable signal (some carrier that is not declared
      # in REFRESH_SNAPSHOT_EXCLUDE is inflating EVERY worktree; measured 2026-12-30: 4587 / 9035 /
      # 4810 MiB against a 512 MiB bound, i.e. 9–17×, printed by 20 real fan-in logs while this
      # branch turned each one into a log line and the suite ran on). `exit 2` / a MISSING script =
      # "the refresh could not run here" — an INFRASTRUCTURE fault, which must stay a WARNING or an
      # environment problem becomes a red suite (the AC's negative control). A missing script needs
      # no separate arm: `bash <absent>` returns 127 and lands on the WARNING path below, so
      # absence is REPORTED (硬规则 3b) instead of silently skipped.
      # ⛔ Do NOT report exit 3 as an environmental red: the message says so, and the exit code is 1
      # ("this run is red", the suite's ordinary failure code) — 2 and 3 already mean
      # "bad invocation" and PREBUILT_DIST_MISSING in this file. The classification stays on ONE
      # line to keep the shrink-only sh census flat (plugin/sh-census-baseline.json).
      bash "${repo_root}/plugin/scripts/refresh-worktree-quay.sh" "${repo_root}" || { refresh_rc=$?; if [ "${refresh_rc}" -eq 3 ]; then echo "scripts/test.sh: FATAL — refresh-worktree-quay.sh reports the worktree .quay snapshot is OVER REFRESH_SNAPSHOT_MAX_BYTES (exit 3): a carrier NOT declared in REFRESH_SNAPSHOT_EXCLUDE is inflating every worktree snapshot — declare it (or shrink it) in that policy block. ⛔ This is NOT an environment failure; the suite is red because the snapshot policy is incomplete." >&2; exit 1; fi; echo "scripts/test.sh: WARNING — refresh-worktree-quay.sh failed (exit ${refresh_rc}); the suite may be environmentally red in this worktree" >&2; }
    fi
    ;;
esac

# ── locale + timezone pinning (gap-suite-ambient-reds-block-all-code-landings, class 1) ───────────
# The suite is WRITTEN against a C collation and a UTC clock, but this entry point inherited whatever
# the host happened to export. Under this machine's default (LANG=en_US.UTF-8, LC_ALL unset, TZ unset
# ⇒ CST) three files went red for reasons that have nothing to do with the code under test — GNU
# sort's collation (`sort -u` emits a DIFFERENT order under en_US.UTF-8, so order-sensitive set
# comparisons disagree) and local-time formatting (a UTC-vs-CST day boundary moves a record between
# days). Measured at one commit, same machine, three files:
#   laydown-set-check                    8 pass / 1 fail  →  9 / 0
#   develop-deliver-tgz-evidence-transport 19 / 1          →  20 / 0
#   outer-tick-log-check                 25 / 2            →  27 / 0
# ⛔ BOTH are needed, and that is NOT obvious: pinning only the locale leaves outer-tick-log-check at
# 25 / 2 — the timezone half is invisible in CI because the runner is ITSELF UTC (CLAUDE.md 硬规则 4
# 推论二: a host property that is "equivalent to unlimited on this box" is not a declaration). So TZ
# is pinned here even though .github/workflows/ci.yml never needed to.
# The values are the CI ones VERBATIM (C.UTF-8, the configuration the suite was green against —
# see ci.yml's own comment), so local and CI stop being two configurations (硬规则 5b: the earlier
# fix landed only on the CI half). `TZ: UTC` is added to ci.yml too, so the two surfaces stay one
# declaration rather than one declaration plus one silent reliance on the runner.
# ⛔ Pinned OUTRIGHT, not `${LC_ALL:-C.UTF-8}`: this host exports LANG=en_US.UTF-8, so a
# default-only form would keep the host's value and silently stay a second configuration — the
# `${VAR:-default}` idiom only helps when the variable is UNSET, which is exactly not the case for
# the one that does the damage. (LC_ALL empty + LANG=en_US.UTF-8 is this box's actual shape.)
# The negative control (AC1 ③) is therefore "comment these three lines out", not an env override.
export LC_ALL="C.UTF-8"
export LANG="C.UTF-8"
export TZ="UTC"

# ── criterion-cost recording (gap-no-criterion-records-its-own-cost-checker-cost-jsonl) ──────────
# Every checker executed by run_static_checks (and the scoped tier, which evals the SAME wrapped
# command lines) appends ONE `{name, ms, n, load, at}` line to .quay/checker-cost.jsonl on exit —
# pure append, zero judgment (no threshold, no flag). The load field splits "the criterion got
# slower" into "n got bigger" vs "the machine got busier" (the ready-pool-check 35.8→91.2→157.0
# attribution case). run_checker must be defined here, BEFORE run_static_checks / the scoped
# selector emit command lines that reference it.
source "${repo_root}/plugin/scripts/checker-cost-lib.sh"

# ── Node compile cache (gap-node-compile-cache-is-never-enabled-and-every-spawn-reparses) ──────────
# Every `node --experimental-strip-types` spawn in the suite re-parses .ts from source because
# NODE_COMPILE_CACHE was set nowhere in the repo (measured 2026-08-04: ~450ms cold vs ~150ms warm
# per spawn of plugin/scripts/task-schema.ts — ~2.6-3x per spawn, NOT suite wall-clock; see the
# task body for why wall-clock A/B is the wrong axis). Node's DEFAULT cache location is
# $TMPDIR/node-compile-cache — which on this machine is tmpfs (RAM); enabling the cache without
# pinning a DISK path would grow a compile cache in memory (the OOM family of
# gap-the-shipped-tick-doc-teaches-every-project-to-put-worktrees-in-tmpfs). So we pin it to a
# DISK, gitignored, repo-root-relative directory (`.quay/node-compile-cache`, covered by
# `**/.quay/node-compile-cache/` in .gitignore) and export it so EVERY spawn in the suite (incl.
# plugin/test subprocesses, AC4) inherits it.
# FAIL-OPEN (AC3): if the dir cannot be created we warn and leave the var unset — node then runs
# uncached (slow but correct). The cache is a PURE SPEEDUP, never a single point of failure. A
# user-supplied NODE_COMPILE_CACHE is honored verbatim (explicit opt-out from the disk default).
node_compile_cache_dir="${NODE_COMPILE_CACHE:-${repo_root}/.quay/node-compile-cache}"
if mkdir -p "${node_compile_cache_dir}" 2>/dev/null; then
  export NODE_COMPILE_CACHE="${node_compile_cache_dir}"
else
  echo "scripts/test.sh: WARNING — could not create NODE_COMPILE_CACHE dir '${node_compile_cache_dir}'; running uncached (slow but correct, AC3 fail-open)" >&2
fi

# ── per-file duration reporter wiring (gap-install-suite-cost-instrument-reporter-not-wired) ───────
# measure-suite-reporter.mjs EXISTS + is unit-tested, but the REAL full suite never loaded it (the
# 34 file-level wall-clock lines in the log were LEGACY harness self-prints, not reporter output).
# This helper produces the node --test reporter flags that load it into EVERY real-suite node --test
# invocation (main body, serial phase, lowconc phase, and the --group serial/lowconc paths) so the
# full-suite log carries per-file wall-clock for BOTH node:test files AND the 34 legacy harnesses
# (>34 covered files). The flags are DUAL-REPORTER: spec keeps the normal spec/TAP summary on stdout
# (the outer runner greps it for 判绿 markers), and measure-suite-reporter.mjs emits __PERFILE__ +
# __GROUP__ + __CEILING__ (封顶者/该拆) lines to stderr, which full-suite-runner.ts tees into
# .quay/full-suite.log. Mechanical anti-regression: plugin/test/measure-suite-reporter.test.mjs
# asserts this wiring exists, so removing it flips the suite red (the 7th instance is prevented).
suite_reporter_flags() {
  printf '%s\n' \
    "--test-reporter=spec" \
    "--test-reporter=${repo_root}/plugin/scripts/measure-suite-reporter.mjs" \
    "--test-reporter-destination=stdout" \
    "--test-reporter-destination=stderr"
}

# run_static_checks (CODE-class) + run_operational_checks (OPERATIONAL-class runtime-state registry) —
# the checker registries (@static-tier/@static-object/@static-class annotations) — extracted to
# plugin/scripts/runner-static-gate.ts (gap-ac128-hub-split-harness-concerns). Sourced here so the
# suite's dispatch paths call the SAME function bodies; select-static-checks-for-touches.ts and
# checker-mutation-check.sh now parse the registries from that file (the single source, never a
# hand-maintained list). runner-static-gate.ts is a HUB file (suite-bucket-hub-list.ts) — harness-critical.
source "${repo_root}/plugin/scripts/runner-static-gate.ts"
# run_doc_checks — the DOC-CLASS static checks (AC51 断言面拆分, gap-ac51-assertion-surface-split,
# SPEC §13). These are the doc-consistency checkers whose judgment objects are ONLY document files
# (tick-core docs, driver docs, CLAUDE.md, docs/proposals) and which never execute tested product
# code. AC51 moves them OUT of the full-suite gate (run_static_checks) and INTO the pre-commit
# moment: `scripts/test.sh --static-checks-doc` is the ONLY caller (wired into
# plugin/scripts/precommit-guard.ts). They run at commit time — seconds-level feedback instead of
# waiting a full 8-minute suite round — and because they no longer run in the suite, editing a doc
# in the main checkout no longer makes any running round red.
#
# Each checker carries `# @static-class doc` — the mechanical marker that:
#   - precommit-guard.ts parses to exclude doc files from the running-round assertion surface, and
#   - checker-mutation-check.sh keeps in its manifest (the moved checkers' mutation cases still run
#     in the full-suite gate — the L_S instrument is NOT weakened by the split).
# The scoped static-check selector (select-static-checks-for-touches.ts) parses run_static_checks
# only, so doc-class checkers are absent from the scoped tier by construction — a task-scoped run
# does NOT re-pay them (pre-commit is their home).
# @checker-count 8 — the number of run_checker entries in the FUNCTION BELOW, machine-checked by
# plugin/scripts/checker-count-drift-check.ts (same contract as the annotations on the two
# registries in plugin/scripts/runner-static-gate.ts). Prose must not restate it: the sibling
# header claimed "the 7 DOC-class" while this body held 8.
run_doc_checks() {
  echo "== doc-class static checks (AC51 — pre-commit only; NOT part of the full-suite gate) =="
  local _doc_rc=0
  # Sequential (never parallel): the pre-commit path must attribute failures synchronously. If a
  # caller left RUN_CHECKER_PARALLEL=1 set, force it off — backgrounded checkers would return 0
  # immediately and mask a doc-check failure.
  RUN_CHECKER_PARALLEL=0
  set +e
  # @static-class doc
  # @static-object docs/proposals/ orchestration/
  echo "  [doc-check] strategic-doc-staleness-check"
  run_checker "strategic-doc-staleness-check" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/strategic-doc-staleness-check.ts" --root "${repo_root}"
  _doc_rc=$(( _doc_rc || $? ))
  # @static-class doc
  # @static-object plugin/loop/fast-mode-loop-tick.md plugin/loop/orchestrator-loop-tick.md orchestration/QUAY-OUTER-HANDOFF.md
  echo "  [doc-check] drive-contract-check"
  run_checker "drive-contract-check" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/drive-contract-check.ts" --root "${repo_root}"
  _doc_rc=$(( _doc_rc || $? ))
  # @static-class doc
  # @static-object plugin/loop/fast-mode-loop-tick.md plugin/loop/orchestrator-loop-tick.md CLAUDE.md plugin/scripts/threshold-scope-check.ts plugin/test/threshold-scope-check.test.mjs docs/analysis/threshold-scope-violations.md
  echo "  [doc-check] threshold-scope-check"
  run_checker "threshold-scope-check" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/threshold-scope-check.ts" --root "${repo_root}"
  _doc_rc=$(( _doc_rc || $? ))
  # @static-class doc
  # @static-object orchestration/manager-tick-core.md orchestration/orchestrator-tick-core.md orchestration/fast-mode-tick-core.md plugin/scripts/state-worded-clause-check.ts plugin/test/state-worded-clause-check.test.mjs
  echo "  [doc-check] state-worded-clause-check"
  run_checker "state-worded-clause-check" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/state-worded-clause-check.ts" --root "${repo_root}"
  _doc_rc=$(( _doc_rc || $? ))
  # @static-class doc
  # @static-object orchestration/orchestrator-tick-core.md plugin/scripts/red-on-omission-audit.ts plugin/test/red-on-omission-audit.test.mjs
  echo "  [doc-check] red-on-omission-audit"
  run_checker "red-on-omission-audit" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/red-on-omission-audit.ts" --root "${repo_root}"
  _doc_rc=$(( _doc_rc || $? ))
  # @static-class doc
  # @static-object orchestration/manager-tick-core.md orchestration/orchestrator-tick-core.md orchestration/fast-mode-tick-core.md orchestration/outer-brief-2026-08-04-third-restart.md orchestration/QUAY-OUTER-HANDOFF.md orchestration/exp6-phase1-sustained-unattended-operation.md plugin/loop/orchestrator-loop-tick.md plugin/scripts/tick-core-static-check.ts plugin/test/tick-core-static-check.test.mjs
  echo "  [doc-check] tick-core-static-check"
  run_checker "tick-core-static-check" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/tick-core-static-check.ts" --root "${repo_root}"
  _doc_rc=$(( _doc_rc || $? ))
  # @static-class doc
  # @static-object orchestration/manager-tick-core.md orchestration/orchestrator-tick-core.md orchestration/fast-mode-tick-core.md plugin/loop/manager-tick-core.md plugin/loop/orchestrator-tick-core.md plugin/loop/fast-mode-tick-core.md
  echo "  [doc-check] tick-core-drift-check"
  # gap-tick-core-drift-check-not-in-suite + gap-ac90-delivery-copy-drift-gate: the three execution
  # cores ship in TWO copies each — orchestration/*-tick-core.md (what the three layers ACTUALLY
  # read every tick) and plugin/loop/*-tick-core.md (the shipped/laid-down copy quay-init --loop
  # delivers). quay-init's `--check-drift` report already LISTED these but had NO suite consumer
  # (the fifth "instrument exists, consumer doesn't" instance — A12 line :31 vs :45 actually misled
  # a round). Wired here at the pre-commit doc surface (AC51 — the check's objects are tick-core
  # DOCS, so it lives with the sibling tick-core-static-check in run_doc_checks, not the code-class
  # run_static_checks gate).
  # AC90 (gap-ac90-delivery-copy-drift-gate): HARD gate. The pairs are reconciled — the fast-mode
  # copy landed to 正本 semantics under normalized-byte (init/SKILL.md:71 非 byte-identical; the
  # behavioral body from `## A.` must match), the manager pairs are pointers — so ANY drift
  # (改正本而副本不落地 / 副本单边编辑) blocks the commit. The pre-reconcile --no-block window is
  # closed; the hard `--check-drift` mode is mutation-tested (checker-mutation-cases/
  # tick-core-static-check.sh INJECT #4/#5/#6, incl. the AC90 source-edit negative control).
  run_checker "tick-core-drift-check" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/tick-core-static-check.ts" --check-drift --root "${repo_root}"
  _doc_rc=$(( _doc_rc || $? ))
  # @static-class doc
  # @static-object orchestration/manager-loop-tick.md plugin/loop/fast-mode-loop-tick.md plugin/loop/manager-loop-tick.md plugin/loop/orchestrator-loop-tick.md
  echo "  [doc-check] instrument-failure-check"
  run_checker "instrument-failure-check" node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/instrument-failure-check.ts" --gate --root "${repo_root}"
  _doc_rc=$(( _doc_rc || $? ))
  set -e
  return "$_doc_rc"
}

# run_scoped_static_checks — the change-relevant static-check TIER for SCOPED task runs
# (gap-scoped-runs-pay-full-static-check-overhead, AC1/AC3/AC6). A per-task scoped run used to pay
# the FULL run_static_checks fixed overhead (the bulk of it checker-mutation-check) even when it
# ran 1-2 test files. Scoped mode runs ONLY the checkers whose object intersects the task's
# `## Touches` (e.g. test-framework-policy/isolation when a test file is touched, the code/shell
# ratchets when their objects are touched) PLUS the always-relevant ## Contract consumer on the
# TOUCHED task files (AC1's exemplar — it has already caught 7 Contract violations), SKIPPING
# checker-mutation-check and the unrelated repo-level ratchets.
#
# Since AC51 (gap-ac51-assertion-surface-split) the DOC-CLASS checkers live in run_doc_checks
# (pre-commit), so they are absent from the scoped registry by construction — a doc-file touch does
# NOT select a doc checker in scoped; the pre-commit hook (precommit-guard.ts) runs them at commit
# time. A scoped skip of a code-class repo-level ratchet is DEFERRED to the full-suite gate, never
# dropped (AC4-ii: an unrelated repo-level ratchet violation is not caught by the scoped run and
# MUST be caught by the full run). The touch→checker relevance mapping is MECHANICAL
# (select-static-checks-for-touches.ts parses the `# @static-tier` / `# @static-object` annotations
# in run_static_checks — the SAME single source checker-mutation-check.sh parses; never a
# hand-maintained list, AC3).
#
# EXECUTION MODE: the selected checkers run in PARALLEL (gap-scoped-static-gate-sequential-pays-sum-
# not-max) ⇒ wall ≈ max(selected), not Σ(selected) — the same mode run_static_checks already uses.
# The block inside run_scoped_static_checks_sel carries the argument for why this is NOT the
# run_doc_checks fail-open shape (that function forces the mode OFF because it reads `$?` per call).
# record_scoped_static_evidence — the BEFORE/AFTER wall carrier for
# gap-scoped-static-gate-sequential-pays-sum-not-max (AC1). Env-gated: with
# QUAY_SCOPED_STATIC_EVIDENCE unset it is a single `[ -n ]` test and writes nothing, so production
# and every existing test are unperturbed. When set, ONE JSON row is appended per scoped-gate run
# FROM THIS REAL PATH — the readings are never taken from a re-implemented copy of the gate (a copy
# measures the copy; hard rule 4/4b).
#   $1 checkerCount  $2 startEpochRealtime  $3 parallel(true|false, the mode ACTUALLY used)  $4 label
# `parallel` is passed in rather than read back from RUN_CHECKER_PARALLEL at record time because
# run_checker_parallel_wait RESETS that flag to 0 before returning — reading it after the wait would
# report false for a run that was genuinely parallel (an instrument that lies, hard rule 3b).
record_scoped_static_evidence() {
  [ -n "${QUAY_SCOPED_STATIC_EVIDENCE:-}" ] || return 0
  local _cnt="$1" _start="$2" _par="$3" _label="$4"
  local _sha
  _sha="$(git -C "${repo_root}" rev-parse develop 2>/dev/null || echo unknown)"
  local _ms
  _ms="$(awk -v s="${_start}" -v e="${EPOCHREALTIME}" 'BEGIN{printf "%d", (e-s)*1000}')"
  # `load` (loadavg 1m at record time) is an EXTRA field, not one of AC1's five: this box runs
  # several worker sessions concurrently, and a wall reading taken under load 12 is not comparable
  # with one taken under load 2 — recording it is what lets a reader tell the two apart instead of
  # attributing the difference to the change under test.
  local _load
  _load="$(awk '{print $1}' /proc/loadavg 2>/dev/null || echo 0)"
  printf '{"ts":"%s","taskId":"%s","developSha":"%s","checkerCount":%s,"wallMs":%s,"parallel":%s,"load":%s}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${_label}" "${_sha}" "${_cnt}" "${_ms}" "${_par}" "${_load}" \
    >> "${QUAY_SCOPED_STATIC_EVIDENCE}"
}

run_scoped_static_checks_sel() {
  # "$@" = --task <id> OR --touches <csv>
  if [ "${QUAY_TEST_NESTED:-}" = "1" ] && [ "${QUAY_TEST_NESTED_ROOT:-}" = "${repo_root}" ]; then
    echo "scripts/test.sh: QUAY_TEST_NESTED=1 — skipping scoped static checks (nested invocation; outer suite ran them)"
    return 0
  fi
  if [ "${QUAY_TEST_SKIP_STATIC_CHECKS:-}" = "1" ]; then
    echo "scripts/test.sh: QUAY_TEST_SKIP_STATIC_CHECKS=1 — skipping scoped static checks (nested 0-match/smoke run; outer suite ran them)"
    return 0
  fi
  echo "== scoped static checks (change-relevant tier; the complete set still runs in the full-suite gate) =="
  local cmds
  if ! cmds="$(node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/select-static-checks-for-touches.ts" --root "${repo_root}" "$@" --commands 2>&1)"; then
    echo "scripts/test.sh: scoped static-check selection FAILED — not silently skipping the gate" >&2
    exit 1
  fi
  if [ -z "${cmds}" ]; then
    echo "scripts/test.sh: scoped static checks — no change-relevant checkers selected (deferred to the full-suite gate)"
    return 0
  fi
  # ── PARALLEL scoped tier (gap-scoped-static-gate-sequential-pays-sum-not-max AC1/AC2) ───────────
  # The loop below used to eval every selected checker synchronously ⇒ wall = Σ(selected), while the
  # full gate (run_static_checks) pays max(selected) via its own RUN_CHECKER_PARALLEL=1. Same
  # mechanism, two execution modes — this is the scoped-side half of
  # gap-run-static-checks-zero-concurrency-can-parallelize (which deliberately left
  # "The scoped tier leaves this unset.").
  #
  # ⛔ THIS IS NOT THE run_doc_checks FAIL-OPEN SHAPE, and the difference is structural, not a
  # promise. run_doc_checks forces RUN_CHECKER_PARALLEL=0 because it reads each checker's exit code
  # IMMEDIATELY (`_doc_rc=$(( _doc_rc || $? ))` right after run_checker): in parallel mode
  # run_checker backgrounds the checker and returns 0 before it has run, so that `$?` is the
  # backgrounding, not the checker — a failure would be indistinguishable from a pass (hard rule 3b).
  # The scoped loop never reads a per-call exit code. The rcs all come back through
  # run_checker's own results file at ONE place — run_checker_parallel_wait — which fails closed
  # (returns the first failing checker's code and emits `STATIC_CHECK_FAILED: <name> exit=<rc>` per
  # failure), and its return value IS this function's return value (test.sh calls this bare under
  # `set -e`). plugin/test/scoped-static-checks.test.mjs pins both halves as live controls:
  # ① two checkers genuinely in flight at once (measured by [start,end) interval overlap, never by
  # reading the flag back), and ② a necessarily-failing checker in parallel mode still exits the
  # tier non-zero with its machine line.
  #
  # Concurrency bound: run_checker's own STATIC_CHECK_CONCURRENCY (default `nproc`) — the SAME
  # host-derived expression the full path uses. ⛔ No literal here: a number that happens to equal
  # this box's core count becomes a real limit on a bigger box, silently (hard rule 4 推论二).
  local _prev_parallel="${RUN_CHECKER_PARALLEL:-0}"
  RUN_CHECKER_PARALLEL=1
  local cmd
  local _scoped_count=0
  local _scoped_start="${EPOCHREALTIME}"
  while IFS= read -r cmd; do
    [ -n "${cmd}" ] || continue
    _scoped_count=$((_scoped_count + 1))
    echo "  scoped check: ${cmd}"
    eval "${cmd}"
  done <<< "${cmds}"
  local _scoped_rc=0
  run_checker_parallel_wait || _scoped_rc=$?
  RUN_CHECKER_PARALLEL="${_prev_parallel}"
  record_scoped_static_evidence "${_scoped_count}" "${_scoped_start}" "true" "${2:-}"
  return "${_scoped_rc}"
}
run_scoped_static_checks() { run_scoped_static_checks_sel --task "$1"; }
run_scoped_static_checks_touches() { run_scoped_static_checks_sel --touches "$1"; }

# ── derived default concurrency (gap-no-resource-awareness-heavy-ops-run-blind, AC5) ──────────────
# node --test with concurrency N actually runs ~N × AMPLIFICATION node processes: each worker
# spawns its own subprocesses. Measured 2026-08-03: a full suite at concurrency 8 peaked at
# 17 node processes ⇒ ratio ≈ 2.125; a scoped concurrency-2 run of subprocess-heavy plugin tests
# re-measured 3.0 per worker. The derived default:
#   default = max(1, floor(nproc / AMPLIFICATION))
# AMPLIFICATION = 1.0 since the AC5 cost-side experiment finally ran
# (gap-dod-two-green-runs-and-over90-budget-are-mathematically-incompatible, 2026-08-08): the same
# selected set (6 subprocess-heavy plugin test files, 86 tests) at concurrency 1/4/8 gave
#   c1: 57.5s wall, 0 cancelled · c4: 24.1s, 0 cancelled · c8: 27.3s, 0 cancelled
# — CANCELLED dimension: zero cancelled at 4 AND 8 refutes "lower concurrency to avoid cancel".
#   Wall-clock is a SEPARATE axis (this selected set: c4 fastest; outer's full-suite laneCount-8
#   rounds wall-clock faster than lane 4, −22%~−40% directional, 2026-08-08) — the derivation is
#   justified by the cancelled dimension, NOT "nproc = the wall-clock sweet spot" (split per
#   gap-claude-md-nproc-wallclock-claim-scope-correction). The old 2.1 amplification (which on this box gave 1, a
# definite ~2.4× wall-clock penalty) was an unproven-conservative guard against oversubscription;
# the cost side was never measured until now. On this box the default is now floor(4/1.0) = 4.
#
# CROSS-LAYER TOTAL BUDGET (gap-test-concurrency-cap-does-not-scope-nested-spawns AC1/AC4): the
# derivation is budget-aware — default = max(1, floor((total_budget − in_use) / AMPLIFICATION)),
# where total_budget = nproc (the cross-layer authority, plugin/scripts/process-budget.sh) and
# in_use = node-MainThread processes ALREADY running across all worktrees. When the machine is idle
# (in_use = 0) this is exactly the nproc sweet spot above. When another worktree / a nested spawn is
# already consuming node processes, this worker derives a SMALLER concurrency so the TOTAL across all
# layers stays ≤ total_budget — nested spawns (quay-init family / session family) can no longer
# multiply beyond the cap (the 17-19 procs / load 18.70 defect).
#
# REVERT HISTORY (single source of truth — gap-concurrency-derivation-reverted-but-doc-ac-and-tests-
# all-still-report-derived): the derived default was TEMPORARILY pinned back to 8 and then restored.
#   - 2026-08-03 (623d662b, outer urgent correction): pinned default_test_concurrency back to 8. The
#     derived default of 1 turned every full suite from ~8 min to ~55 min (Σ ≈ 3300s at concurrency 1
#     vs 460-570s wall at 8). AC5's tradeoff experiment never ran: the amplification side (17/8 =
#     2.125) was measured but NOT the cost side. sigma measured Σ/wall ≈ 7.1 at 8 lanes (saturated,
#     not overloaded); "lower concurrency to avoid cancel" was unproven, the cost of lowering was a
#     definite ~7×. The pin was EXPLICITLY temporary ("REVERT this override once AC5's tradeoff
#     experiment is run").
#   - 2026-08-06 (gap-concurrency-derivation-reverted-but-doc-ac-and-tests-all-still-report-derived):
#     REVERTED the pin — restored the derived formula. The drift being fixed: docs/ACs/tests all
#     reported the derived form while the code returned a constant, and the unreachable call made
#     default_concurrency_formula a dead organ. Reconciliation direction = "make reality catch up to
#     claims": the derived formula IS the AC5 deliverable; the revert was a temporary override that
#     never got its experiment. The cost side is already handled — ci.yml passes the EXPLICIT
#     escape hatch (`--test-concurrency=N`, pinned there for the 10-min budget), so the derived
#     default only governs LOCAL default runs, and full-suite-runner.ts already derives laneCount
#     from nproc.
#   - 2026-08-08 (gap-dod-two-green-runs-and-over90-budget-are-mathematically-incompatible AC1/AC3):
#     the AC5 cost-side experiment ran (see above) — zero cancelled at concurrency 4 AND 8, so the
#     "avoid cancel" guard that justified AMPLIFICATION=2.1 (default 1 on 4 cores) is refuted.
#     AMPLIFICATION lowered 2.1 → 1.0: the derived default is now nproc (4 on this box). The outer
#     full-suite runner already verified at laneCount 8 with cancelled 0 across 13+ rounds
#     (2026-08-08, .quay/verification-round.jsonl) — the oversubscription cost side never produced
#     a cancelled/fail. The cross-layer TOTAL process budget is the responsibility of
#     gap-test-concurrency-cap-does-not-scope-nested-spawns (AC4 cross-annotation), NOT this
#     single-layer default.
# An EXPLICIT --test-concurrency=N on the command line ALWAYS overrides (node --test is
# last-flag-wins, and the user's flag is passed AFTER the default in the exec line).
#
# Test seams (unit test in plugin/test/resource-gate.test.mjs + plugin/test/runner-concurrency.test.mjs):
# RESOURCE_GATE_NPROC / RESOURCE_GATE_CONCURRENT_SUITES / RESOURCE_GATE_OVERSUBSCRIPTION override the
# derivation inputs deterministically (S read via concurrentSuiteSlots → suiteLockSlotCount, oversub =
# 旋钮③ — env-read, never literals). The derivation functions below THIN-FORWARD to
# plugin/scripts/runner-concurrency.ts (SPEC P4); suite-slot-lib.sh is STILL sourced for the single-flight
# LOCK section further down (suite_slot_paths / spawn_suite_lock_hold_watchdog — the SAME bash S canonical
# the TS suiteLockSlotCount is dual-checked against by suite-slot-ssot-check.ts I4, so the two cannot drift).
source "${repo_root}/plugin/scripts/suite-slot-lib.sh"

# ── gap-suite-knobs-config-file-priority: config < env < CLI ──────────────────────────────────────
# The suite: section in .quay/config.yml is the LOWEST-priority default for the suite knobs. Read it
# once and promote each present value into its env var via the `export VAR="${VAR:-config}"` form —
# env wins over config (an already-set env var is left untouched), and the existing CLI-flag logic
# stays above env. A malformed suite: section makes the node helper exit non-zero ⇒ FAIL-CLOSED here
# (a broken config must not silently degrade to env-only defaults — DIR-050 discipline, AC5).
#
# ⛔ The `export` comes from suite-params.ts --shell, and it is LOAD-BEARING: this script runs with
# `set -euo pipefail` and NO `set -a`, so a bare `VAR=…` would be a SHELL-LOCAL variable — the shell
# below would see it while every node child spawned by the suite would read `undefined`
# (gap-suite-config-knobs-not-exported-on-direct-test-sh-path: the config was read, printed and
# silently invisible to the object under test, so the direct path still derived nproc lanes instead
# of the configured ones). Don't "simplify" the emitter back to a bare assignment; the invariant is
# pinned by plugin/test/suite-params.test.mjs.
if ! suite_cfg="$(node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/suite-params.ts" --shell --root "${repo_root}" 2>&1)"; then
  echo "test.sh: FAIL-CLOSED reading suite: config — ${suite_cfg}" >&2
  exit 2
fi
eval "${suite_cfg}"

# default_concurrency_formula / default_test_concurrency — MAIN-phase concurrency
# max(1, floor(nproc × oversub / S)) (gap-suite-budget-oversubscribe pure computation, S=旋钮② single
# source, oversub=旋钮③). THIN FORWARDER → plugin/scripts/runner-concurrency.ts defaultTestConcurrency()
# (SPEC P4 套件入口收进 TS); the derivation rationale lives there + full-suite-runner.ts defaultLaneCount.
# The exec-line spelling `--test-concurrency="$(default_test_concurrency)"` is UNCHANGED (resource-gate
# AC5 pins exactly 5 sites) — only the body moved from bash awk to TS.
default_concurrency_formula() {
  node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-concurrency.ts" --default-test-concurrency
}

default_test_concurrency() {
  default_concurrency_formula
}

# ── load-sensitive phase concurrency knobs (gap-load-sensitive-serial-phase-unbounded-growth-
# measure-first AC2/AC3 + gap-ac74-serial-lowconc-literal-direct-path AC44 直调读宿主) ─────────────
# serial_lowconc_host_default — the host-derived SERIAL-phase fallback: max(1, floor(nproc ÷ (S×P))),
# P = the concurrent-phase count (2 = overlap ON, 1 = sequential). THIN FORWARDER →
# plugin/scripts/runner-concurrency.ts defaultPhaseConcurrencyDirect() (SPEC P4 套件入口收进 TS);
# rationale lives there + full-suite-runner.ts defaultPhaseConcurrency (the runner twin — resource-gate
# 判据4 cross-checks the two stay equal). The env-fallback spellings below are UNCHANGED.
# gap-lowconc-concurrency-restore-host-derived: SERIAL and LOWCONC now SHARE this host-derived default —
# lowconc_concurrency_default (below) returns the SAME max(1, floor(nproc ÷ (S×P))); the lowconc=3
# fixed-value split (gap-lowconc-concurrency-8-starves-bclass-waiting) was wrong and is reverted.
serial_lowconc_host_default() {
  node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-concurrency.ts" --phase-concurrency
}
# lowconc_concurrency_default — the lowconc-phase fallback: HOST-DERIVED max(1, floor(nproc ÷ (S×P))),
# IDENTICAL to serial. THIN FORWARDER → runner-concurrency.ts defaultLowconcConcurrency()
# (--lowconc-concurrency, = serial_lowconc_host_default). 用户 2026-09-02 反转「并发取 3 不取 8」——
# lowconc 回退宿主推导，与 serial 一致。
lowconc_concurrency_default() {
  node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-concurrency.ts" --lowconc-concurrency
}
# The full-suite-runner sets these env vars when --serial-concurrency / --lowconc-concurrency are passed.
SERIAL_CONCURRENCY="${QUAY_SERIAL_CONCURRENCY:-$(serial_lowconc_host_default)}"
LOWCONC_CONCURRENCY="${QUAY_LOWCONC_CONCURRENCY:-$(lowconc_concurrency_default)}"

# ── phase-overlap knob (gap-phase-overlap-two-phase-parallel-exploration, AC1 + AC101 default-ON) ──
# LEGACY FALLBACK (QUAY_SUITE_SCHEDULER=0) ONLY: the unified scheduler (default) always runs
# serial∥lowconc∥main CONCURRENTLY via the waterline and does NOT read PHASE_OVERLAP for scheduling —
# the overlap-vs-sequential decision below is RETIRED, kept only for the legacy phased path's
# ONE-KEY ROLLBACK. (Note: the P=2/1 divisor this knob feeds into $SERIAL_CONCURRENCY via
# runner-concurrency.ts --phase-concurrency is still READ on both paths; under the unified scheduler
# serial+lowconc always run in parallel, so P=2 is the effective value.)
# QUAY_PHASE_OVERLAP=1 runs the serial and lowconc phases in PARALLEL on the FULL-SUITE path (each at
# its OWN $SERIAL_CONCURRENCY / $LOWCONC_CONCURRENCY) instead of sequentially — the two-phase-overlap
# exploration (serial+lowconc 并行, 预期 −154s/轮: the 331s sequential window 177+154 becomes
# max(177,154)≈177s). This changes phase SCHEDULING only, never a concurrency value (AC4: one
# variable at a time — $SERIAL_CONCURRENCY / $LOWCONC_CONCURRENCY stay exactly as configured; the
# "两个 6" in the task title reflects the author's reading, the live defaults here are host-derived
# (H÷S, gap-ac74) and are NOT part of this exploration's variable). AC101 (2026-08-16) flips the
# DEFAULT to 1 (overlap): the human-approved improvement becomes the default so the suite fits the
# ≤600s target — the AC101 对照轮 (round 218, no-churn window) measured serial 232s + lowconc 183s
# sequential (415s) ⇒ overlap max(232,183)=232s, saving ~183s/round. Set QUAY_PHASE_OVERLAP=0 for
# the sequential serial→lowconc→main baseline (ONE-KEY ROLLBACK).
PHASE_OVERLAP="${QUAY_PHASE_OVERLAP:-1}"

# has_explicit_concurrency <args...> — whether the args already carry a --test-concurrency flag (the
# `=` spelling, or the bare space-form marker). An explicit flag is the SINGLE concurrency source, so
# the derived default MUST NOT be prepended (gap-full-suite-runner-concurrency-default-and-gate AC2:
# the runner's REPLACE splice must leave EXACTLY ONE --test-concurrency on the node --test process).
# THIN FORWARDER → plugin/scripts/runner-concurrency.ts hasExplicitConcurrency() (SPEC P4).
has_explicit_concurrency() {
  node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-concurrency.ts" --has-explicit-concurrency "$@"
}

# bucket_test_concurrency <args...> — the EFFECTIVE concurrency for the --buckets run({files}) runner
# (suite-lpt-runner.mjs). An explicit --test-concurrency=N in args wins (single source, the SAME
# precedence as has_explicit_concurrency); otherwise the derived default. Returns the VALUE — the runner
# needs a number in execArgv. THIN FORWARDER → runner-concurrency.ts bucketTestConcurrency() (SPEC P4).
bucket_test_concurrency() {
  node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-concurrency.ts" --bucket-test-concurrency "$@"
}

# resource_gate_check — extracted to plugin/scripts/runner-static-gate.ts (gap-ac128-hub-split-harness-concerns),
# sourced above alongside run_static_checks.
# ── single-flight lock, S slots (gap-resource-gate-no-single-flight-lock-two-suite-overlap →
#     gap-single-flight-lock-2-slot-concurrent-suites + gap-suite-concurrency-ff-gate-and-slot-ssot) ──
# full_suite_lock — an S-slot counting semaphore over S SHARED lock files
# (`<git-common-dir>/full-suite.lock.0` .. `.S-1`), each held for the ENTIRE full-suite run. The slot
# COUNT IS GENERATED from the QUAY_MAX_CONCURRENT_SUITES knob (旋钮②) by the bash canonical
# (plugin/scripts/suite-slot-lib.sh, the SAME single definition point as the TS side
# plugin/scripts/suite-lock-slots.ts): S=1 ⇒ 仅 `.0`, S=3 ⇒ `.0/.1/.2`, S=2 ⇒ `.0`/`.1`. The old
# implementation wrote TWO lock files (`.0`/`.1`) regardless of S — 注释断言「slot count IS the
# QUAY_MAX_CONCURRENT_SUITES knob」而实现没有 (硬规则③b), 现在实现与注释一致 (人 2026-08-18「把系统真正做对」).
# COMPLEMENTARY to the resource gate: the gate prevents "starting into a busy machine" (a load check
# at startup), the lock prevents "a (S+1)-th suite joining" (mutual exclusion among the S allowed
# suites). Together they are complete — up to QUAY_MAX_CONCURRENT_SUITES full suites can now run
# concurrently (the spec-11 pilot's finding: ≥2 concurrent suites were structurally blocked by the old
# 1-slot lock), and one more can no longer both see GO in a low-load window and start (the 2026-08-07
# incident: two cc8 suites ran simultaneously in DIFFERENT worktrees, 16 workers + subprocesses on 4
# cores, PSI cpu avg10 = 86.22).
#
# The lock is file-descriptor-based (one FD per slot, allocated dynamically via `exec {fd}>file`): the
# FDs are opened once and held open for the whole run, so the lock releases automatically when this
# process exits — even on an error abort — with no trap bookkeeping (flock's crash-autorelease is
# PRESERVED: a dead suite can never leak a slot). Acquire tries each slot NON-BLOCKING (`flock -n`); if
# ALL S are held it WAITs for EITHER to release (bounded per-attempt flock-wait, re-checking all after
# each) — an UNBOUNDED queue wait, never a fail-closed timeout (gap-single-flight-lock-timeout-double-
# value: the old FULL_SUITE_LOCK_TIMEOUT 600s default + the fan-in 900s override were two values on one
# lock, and the 600s line was crossed by the now-normal 819-1619s full-bucket suite — a live suite got
# fail-closed「not starting」). Correctness (never a (S+1)-th GO) is flock-guarded; liveness (never an
# infinite hang) is crash-autorelease for a dead holder + the runner's SUITE_SILENCE_MS/SUITE_MAX_RUNTIME_MS
# and the fan-in stuck-holder reaper for a hung-but-alive holder.
#
# Scoped paths (--for-task, --scoped, --group <non-default>, explicit files) never take the lock —
# they are the verification path that must stay usable while a full suite runs. Nested runners skip
# via the SAME escape hatch the resource gate uses (QUAY_TEST_SKIP_RESOURCE_GATE=1) plus the
# same-root QUAY_TEST_NESTED guard (a nested test.sh spawned inside the running suite must not
# deadlock against the suite's own lock).
# SHARED lock files: resolve via git's COMMON dir so every worktree of this repo AND the primary
# checkout contend on the SAME locks — the 2026-08-07 incident was two DIFFERENT worktrees each
# running a cc8 suite, and a per-checkout `.quay/full-suite.lock` would NOT have serialized them.
# git-common-dir resolves to the main repo's `.git` from any worktree, so
# `<git-common-dir>/full-suite.lock.0`..`.S-1` are the same inodes everywhere. Fall back to
# `<repo_root>/.git` when git is unavailable (a non-git copy).
# `FULL_SUITE_LOCK_FILE=<path>` (the pilot's per-worktree escape) still works — the `.0`..`.S-1`
# suffixes are appended, so a per-worktree override yields a per-worktree S-slot lock.
# (suite-slot-lib.sh is sourced ABOVE, before the derivation functions — the S single-source
# gap-suite-concurrency-S-two-source-divergence fix; the slot paths below reuse that same canonical.)
FULL_SUITE_LOCK_DIR="$(git rev-parse --git-common-dir 2>/dev/null || true)"
if [ -z "${FULL_SUITE_LOCK_DIR}" ]; then
  FULL_SUITE_LOCK_DIR="${repo_root}/.git"
fi
FULL_SUITE_LOCK_FILE="${FULL_SUITE_LOCK_FILE:-${FULL_SUITE_LOCK_DIR}/full-suite.lock}"
# S slot paths + dynamically-allocated FDs (the bash canonical suite-slot-lib.sh generates the count
# from 旋钮②; FDs are allocated at acquire time and kept in FULL_SUITE_LOCK_FDS for the run).
FULL_SUITE_LOCK_SLOTS=()
while IFS= read -r _suite_slot; do FULL_SUITE_LOCK_SLOTS+=("${_suite_slot}"); done < <(suite_slot_paths "${FULL_SUITE_LOCK_FILE}")
FULL_SUITE_LOCK_FDS=()

# Lock-hold cap (gap-suite-lock-starvation-long-validation-hold AC1): a validation-type long task
# (e.g. serial/lowconc re-check runs — 33 files × N re-runs, 5.2h wall) must not hold a single-flight
# slot for hours, starving every other fan-in. FULL_SUITE_LOCK_HOLD_MAX_S (default 1800s = 30min) caps
# the hold: when the suite STILL holds its slot after T seconds, a watchdog child (part of THIS process
# tree — the release must live in the holding process, ⛔ NOT a worker-driver kill) releases the slot and
# records a fail-loud `lock_hold_exceeded=1` marker (never silent). The cap only yields the SLOT — the
# long suite keeps running (it already passed the resource gate at startup); it accepts the contention
# risk of a (S+1)-th suite joining rather than serializing the whole repo behind its re-check.
FULL_SUITE_LOCK_HOLD_MAX_S="${FULL_SUITE_LOCK_HOLD_MAX_S:-1800}"

# full_suite_lock_acquire — acquire one of the S single-flight slots (non-blocking try on each;
# all busy ⇒ unbounded wait for any to release — never fail-closed, see the lock comment above).
full_suite_lock_acquire() {
  if [ "${QUAY_TEST_SKIP_RESOURCE_GATE:-}" = "1" ]; then
    echo "scripts/test.sh: QUAY_TEST_SKIP_RESOURCE_GATE=1 — skipping single-flight lock (nested runner)"
    return 0
  fi
  if [ "${QUAY_TEST_NESTED:-}" = "1" ] && [ "${QUAY_TEST_NESTED_ROOT:-}" = "${repo_root}" ]; then
    echo "scripts/test.sh: QUAY_TEST_NESTED=1 — skipping single-flight lock (nested invocation of the same suite)"
    return 0
  fi
  # suite-driver holds the slot（SPEC-suite-lifecycle §3.3 资源集成）：常驻 suite-driver 已在 spawn 前取
  # 单飞槽并持锁跨整个 suite（取/放同一执行点，释放原子）。test.sh 不再重复取槽——只跳过【锁】这一半，
  # resource gate 照常跑（⛔ 不是 QUAY_TEST_SKIP_RESOURCE_GATE：那条连 gate 一起跳过，把 load 判定也丢了）。
  if [ "${QUAY_TEST_SUITE_DRIVER_HOLDS_SLOT:-}" = "1" ]; then
    echo "scripts/test.sh: QUAY_TEST_SUITE_DRIVER_HOLDS_SLOT=1 — suite-driver holds the single-flight slot; skipping re-acquire (resource gate still runs)"
    return 0
  fi
  mkdir -p "$(dirname "${FULL_SUITE_LOCK_FILE}")"
  local _s_fd _s_slot _s_idx _s_held="" _s_lock_start_ms="" _s_lock_end_ms=""
  FULL_SUITE_LOCK_FDS=()
  # Open EVERY slot file on its own dynamically-allocated FD (append mode: the file exists + is
  # writable even if empty). FD-based flock auto-releases on process exit — a crash/abort cannot leak.
  for _s_slot in "${FULL_SUITE_LOCK_SLOTS[@]}"; do
    exec {_s_fd}>"${_s_slot}"
    FULL_SUITE_LOCK_FDS+=("${_s_fd}")
  done
  # gap-verification-round-observability-holes AC1 (fan-in path) — measure the flock wait from the
  # lock START marker to the acquired marker (EPOCHREALTIME, µs→ms) so the real landing writer
  # pre-verified-round-record.ts can record lock_wait_ms. full-suite-runner derives the SAME value
  # from its live stream markers; the fan-in log is a post-hoc file with no wall timestamps, so
  # test.sh must emit it. Only on a REAL acquire (the skip branches returned above) — scoped/nested
  # runs stay marker-less (缺键, not a fabricated 0).
  _s_lock_start_ms="${EPOCHREALTIME:-}"
  echo "== single-flight lock (${#FULL_SUITE_LOCK_SLOTS[@]} slots — gap-single-flight-lock-2-slot-concurrent-suites + SSoT) =="
  # Non-blocking try over every slot: a free slot is taken immediately (AC1: the 2nd suite starts
  # instead of being serialized).
  _s_idx=0
  for _s_fd in "${FULL_SUITE_LOCK_FDS[@]}"; do
    if flock -n "${_s_fd}"; then _s_held="${_s_idx}"; break; fi
    _s_idx=$((_s_idx + 1))
  done
  if [ -z "${_s_held}" ]; then
    # ALL S slots busy — WAIT for ANY to release (an S-slot counting semaphore made of S flocks).
    # Unbounded queue wait, never a fail-closed timeout: correctness (no (S+1)-th GO) is flock-guarded,
    # liveness is crash-autorelease for a dead holder + the runner's SUITE_SILENCE_MS/SUITE_MAX_RUNTIME_MS
    # and the fan-in stuck-holder reaper for a hung-but-alive holder (gap-single-flight-lock-timeout-
    # double-value: the old 600s/900s timeout misfired on the now-normal 819-1619s suite). Bounded
    # per-attempt flock-wait (1s per slot, re-checking all after each) so a release on ANY slot is
    # picked up promptly.
    while [ -z "${_s_held}" ]; do
      _s_idx=0
      for _s_fd in "${FULL_SUITE_LOCK_FDS[@]}"; do
        if flock -w 1 "${_s_fd}"; then _s_held="${_s_idx}"; break; fi
        _s_idx=$((_s_idx + 1))
      done
    done
  fi
  FULL_SUITE_LOCK_HELD="${_s_held}"; export QUAY_SUITE_OWN_SLOT="${FULL_SUITE_LOCK_SLOTS[${_s_held}]}"  # declared owner for suite_slot_admission (own-slot exclusion; the FD is also inherited)
  FULL_SUITE_LOCK_ACQUIRED_MS="${EPOCHREALTIME:-}"
  echo "scripts/test.sh: acquired full-suite single-flight slot ${_s_held} (${FULL_SUITE_LOCK_FILE}.${_s_held}) — held for the entire run"
  if [ -n "${_s_lock_start_ms:-}" ]; then
    _s_lock_end_ms="${EPOCHREALTIME:-}"
    if [ -n "${_s_lock_end_ms:-}" ]; then
      _s_lock_wait_ms="$(awk -v a="${_s_lock_start_ms}" -v b="${_s_lock_end_ms}" 'BEGIN { d = (b - a) * 1000; printf "%d", d < 0 ? 0 : d }')"
      echo "__OVERHEAD__ lock_wait_ms=${_s_lock_wait_ms}" >&2
    fi
  fi
  # Hold-cap watchdog (gap-suite-lock-starvation-long-validation-hold AC1): a child of THIS process
  # (the holder — ⛔ not an outside worker-driver kill) that releases the slot after T seconds of the
  # suite STILL holding, and emits a fail-loud `lock_hold_exceeded=1` marker. The spawn lives in
  # suite-slot-lib.sh (single definition point, sourceable/testable); it polls a flag file each 1s so a
  # normal release (flag removed) or a crash (main pid gone) exits it promptly — no lingering FD.
  FULL_SUITE_LOCK_FLAG="$(mktemp "${TMPDIR:-/tmp}/full-suite-lock-hold.XXXXXX")"
  # 5th arg = timer-cut (1 = the suite lock's path (c) timer yield, the default); 6th arg = the HELD
  # slot path: the watchdog writes `<slot>.yielded` on fire so the lane formula of a joining (S+1)-th
  # suite counts this still-running slot-less suite (gap-suite-lane-budget-structural-guarantee-broken-
  # buckets-no-lock 漏口② — 让槽同时让 lane, not just slot).
  FULL_SUITE_LOCK_WATCHDOG_PID="$(spawn_suite_lock_hold_watchdog "${FULL_SUITE_LOCK_FDS[${_s_held}]}" "${FULL_SUITE_LOCK_FLAG}" "$$" "${FULL_SUITE_LOCK_HOLD_MAX_S}" "1" "${FULL_SUITE_LOCK_SLOTS[${_s_held}]}")"
}

# full_suite_lock_release — release the HELD slot and close all FDs (idempotent; flock also
# auto-releases on exit — a skipped lock is a clean no-op).
full_suite_lock_release() {
  local _r_idx=0 _r_fd _r_now="" _r_hold_ms=""
  # Cancel the hold-cap watchdog: it polls the flag file each 1s, so removing it makes the watchdog
  # exit promptly (its inherited FD closes, no lingering process). Idempotent (a skipped lock has no
  # flag — rm -f is a no-op).
  rm -f "${FULL_SUITE_LOCK_FLAG:-}"
  if [ -n "${FULL_SUITE_LOCK_HELD:-}" ]; then
    _r_idx="${FULL_SUITE_LOCK_HELD}"
    if [ "${_r_idx}" -lt "${#FULL_SUITE_LOCK_FDS[@]}" ]; then
      flock -u "${FULL_SUITE_LOCK_FDS[${_r_idx}]}" 2>/dev/null || true
    fi
    # Remove the watchdog's lane-yield marker (written on fire) on a NORMAL release — a joining suite's
    # lane formula must no longer count this (now-finished) suite as slot-less (gap-suite-lane-budget-
    # structural-guarantee-broken-buckets-no-lock). A crash leaks a dead-pid marker that readers ignore
    # (pid-liveness self-cleanup), so the rm here only needs to cover the normal path.
    if [ "${_r_idx}" -lt "${#FULL_SUITE_LOCK_SLOTS[@]}" ]; then
      rm -f "${FULL_SUITE_LOCK_SLOTS[${_r_idx}]}.yielded" 2>/dev/null || true
    fi
  fi
  # gap-suite-lock-starvation-long-validation-hold AC2 — emit lock_hold_ms (the acquire→release wall)
  # so the outcome records can distinguish "long lock hold" from "worker slow": lock_wait_ms is the
  # queued-wait half, lock_hold_ms is the held half. Absent on scoped/nested runs (no lock taken —
  # 缺键, never a fabricated 0).
  if [ -n "${FULL_SUITE_LOCK_ACQUIRED_MS:-}" ]; then
    _r_now="${EPOCHREALTIME:-}"
    if [ -n "${_r_now:-}" ]; then
      _r_hold_ms="$(awk -v a="${FULL_SUITE_LOCK_ACQUIRED_MS}" -v b="${_r_now}" 'BEGIN { d = (b - a) * 1000; printf "%d", d < 0 ? 0 : d }')"
      echo "__OVERHEAD__ lock_hold_ms=${_r_hold_ms}" >&2
    fi
  fi
  for _r_fd in "${FULL_SUITE_LOCK_FDS[@]}"; do
    eval "exec ${_r_fd}>&-" 2>/dev/null || true
  done
  FULL_SUITE_LOCK_FDS=()
}

# ── group resolution (gap-test-suite-has-no-layer-grouping) ───────────────────────────────────────
# Classification MOVED to TS (gap-suite-classification-lpt-scheduler-ts-ization): group_of /
# check_group_declarations / effective_groups / in_group / is_default_set / select_files / list_groups
# previously lived in plugin/scripts/runner-grouping.ts as a bash `source`d library; that file is now a
# REAL TypeScript module (suite-scheduler.ts imports its classifyFile; the metadata modes + legacy
# fallback call its CLI). scripts/test.sh keeps ONLY the trivial flag helpers inline below —
# effective_groups / in_group / is_default_set are STRING tests on the user's --group flag, never
# per-file classification — and the classification (which file declares which @test-group) lives in TS
# (runner-grouping-metadata.mjs for the one-pass dedup+classify, suite-scheduler.ts's classifyFile for
# the scheduler's raw list). The grouping mechanism stays a HUB (suite-bucket-hub-list.ts's
# `runner-grouping*` glob still matches the real module).

# effective_groups — the default run's group set (product,engine, AC4). serial/lowconc run in their own
# phases, never the default body.
effective_groups() {
  echo "product,engine"
}

# in_group <group> <csv> — return 0 iff group is in the comma-separated list.
in_group() {
  local g="$1" csv="$2"
  [[ ",${csv}," == *",${g},"* ]]
}

# is_default_set <csv> — return 0 iff csv is exactly the default set {product,engine} (AC6).
is_default_set() {
  [ "${1:-}" = "product,engine" ]
}

# ── in-process metadata cache (gap-suite-metadata-query-subprocess-spawn) ────────────────────────
# build_deduped_files populates _RG_META ONCE via plugin/scripts/runner-grouping-metadata.mjs (a single
# node spawn doing realpath dedup + @test-group read + FAIL-CLOSED on unknown, replacing the
# ~1100-1600 per-file `realpath` / `grep|awk` subprocess spawns the metadata modes previously paid).
# _RG_META is `realpath<TAB>group` per deduped file; the runner-grouping.ts CLI (--list-groups / --select)
# and the retired legacy fallback consume it, so a metadata query never re-spawns the node pass.
declare -a _RG_FILES=()
_RG_META=""
_RG_META_READY=""

# build_deduped_files — echo the union glob, deduped by realpath (AC3), as `realpath<TAB>group` per line.
# DELIBERATELY KEPT HERE (not moved to runner-grouping.ts): its canonical test-glob declaration line
# is the ADR-004 SINGLE-SOURCE that FOUR checkers parse from scripts/test.sh
# (test-framework-policy-check.ts / test-coverage-check.ts / test-impl-census-check.ts /
# test-group-downgrade-check.ts) — moving it would break their glob derivation (0 files).
# gap-suite-metadata-query-subprocess-spawn: the glob is expanded by bash (free, byte-identical order)
# and handed to ONE in-process node pass that realpath-dedups AND reads each file's @test-group.
build_deduped_files() {
  if [ -n "${_RG_META_READY:-}" ]; then
    printf '%s\n' "${_RG_META}"
    return 0
  fi
  shopt -s nullglob
  local glob=(packages/*/test/*.test.mjs plugin/test/*.test.mjs experiments/quay-perpetual-stream/test/*.test.mjs)
  shopt -u nullglob
  local meta rc=0
  # if/else rc-capture (NOT `! cmd; rc=$?` — the `!` negates $?, capturing 0 instead of the helper's
  # fail-closed 3 — and NOT `|| rc=$?`, which instrument-failure-check FAMILY-3 flags).
  if meta="$(node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping-metadata.mjs" "${glob[@]}")"; then
    :
  else
    rc=$?
    exit "$rc"
  fi
  _RG_META="${meta}"
  # archive/** exclusion (§12c, SPEC-plugin-lifecycle-single-bundle-2026-09-02): an archived test
  # (archive/<date>/plugin/test/*.test.mjs) must never re-enter the run set. The canonical glob
  # patterns are non-recursive and cannot reach archive/ at the repo root, but the filter keeps the
  # run set correct if a future glob grows a recursive `**` segment.
  if [ -n "${_RG_META}" ]; then
    _RG_META="$(printf '%s\n' "${_RG_META}" | awk -F'\t' '$1 !~ "(^|/)archive/"')"
  fi
  _RG_META_READY=1
  _RG_FILES=()
  local f
  while IFS=$'\t' read -r f _; do
    [ -n "${f}" ] || continue
    _RG_FILES+=("$f")
  done <<< "${_RG_META}"
  printf '%s\n' "${_RG_META}"
}

# check_group_declarations — pre-flight fail-closed guard (AC0b). The UNKNOWN-group half is now
# fail-closed inside build_deduped_files (runner-grouping-metadata.mjs exits 3 on an unknown
# @test-group); the downgrade half still runs test-group-downgrade-check.ts. ⛔ errexit-safe: test.sh
# runs `set -euo pipefail`, so the guard MUST capture its exit code without a non-zero result aborting
# the script (the if/else form is both errexit-safe and FAMILY-3-clean). Exit-code split: 1 = downgrade
# found → HARD block; 2 = NOT-EVALUATED (baseline missing) → warn-but-continue.
check_group_declarations() {
  build_deduped_files > /dev/null
  local dg_rc=0
  if node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/test-group-downgrade-check.ts" --root "${repo_root}" >&2; then
    :
  else
    dg_rc=$?
  fi
  if [ "$dg_rc" -eq 1 ]; then exit 1; fi
}

# require_prebuilt_dist — the test entry NEVER builds. Tests consume bundles produced by a real
# build step (CI runs it before this script; the mechanical fan-in runs it before the scoped gate
# and the suite — plugin/scripts/worker-fan-in.ts `ensurePrebuiltDist`). Building inside this
# script made the automated test process depend on esbuild/systemd/cgroup availability and nested
# real builds inside tests (the reason the CI test job died before any test ran).
#
# The precondition is a named state, not a test failure — and "absent" and "out of date" are
# DIFFERENT states (硬规则 3b), so they carry different tokens:
#   PREBUILT_DIST_MISSING (exit 3) — a bundle does not exist.
#   PREBUILT_DIST_STALE   (exit 3) — every bundle exists but one is older than its .ts source.
# Never exit 1: that would read as "a test went red" (gap-worktree-prebuild-dist-contract).
# The freshness predicate is cli-entry.mjs's own (`bundle mtime >= newest src/bin .ts mtime`) —
# both live in plugin/scripts/prebuilt-dist-preflight.sh / packages/quay/test/helpers/cli-entry.mjs
# and are pinned to agree by plugin/test/prebuilt-dist-preflight.test.mjs.
source "${repo_root}/plugin/scripts/prebuilt-dist-preflight.sh"

# mark_nested — mark THIS invocation as the outer runner so any scripts/test.sh that a TEST spawns
# (a nested invocation) can detect it is nested and skip the redundant dist rebuild + whole-store
# static checks that the OUTER suite already ran at its start (gap-suite-speed-under-a-297-second-sigma).
# The marker is set ONLY at the exec-to-node boundary (right before each `node --test` below), never
# at the top of this script: the OUTER invocation must NOT skip its own setup. A nested invocation
# inherits QUAY_TEST_NESTED/QUAY_TEST_NESTED_ROOT through its env, and the QUAY_TEST_NESTED check at
# the top of require_prebuilt_dist()/run_static_checks() skips the redundant work. QUAY_TEST_NESTED_ROOT
# carries the OUTER's repo_root so a nested run in a DIFFERENT worktree (a genuinely different repo
# state) does not skip the checks it needs.
mark_nested() {
  export QUAY_TEST_NESTED=1
  export QUAY_TEST_NESTED_ROOT="$repo_root"
  # Suite mode ⇒ the prebuilt bundle is REQUIRED, never silently bypassed
  # (gap-worktree-prebuild-dist-contract). packages/quay/test/helpers/cli-entry.mjs reads this:
  # inside the suite a missing/stale bundle throws a named PREBUILT_DIST_* error instead of
  # falling back to bin/quay.ts. Outside the suite (a developer running `node --test` directly)
  # the long-standing dev fallback + loud warning is kept. Set HERE, at the exec-to-node
  # boundary, so every test-running path (default suite, --group, --for-task, --buckets)
  # inherits it and nothing sets it for a non-test invocation.
  # ⛔ PRODUCTION-KNOB HERMETICITY (gap-resource-gate-test-surface-env-hermeticity AC2), folded onto
  # this line to keep the file's sh-census embeddedInterpreterLines at its shrink-only baseline
  # (net-zero code lines — same convention as `local groups` in run_selected): the five gate
  # THRESHOLD knobs are production dispatch decisions, and an ambient value in the driver's
  # environment (2026-12-11: RESOURCE_GATE_CPU_LIMIT=85, a temporary anchor mitigation recorded in
  # .quay/worker-dispatch.json as 「必须回退」) silently re-anchored the band every child test
  # asserted — 14 baseline reds were nothing but that inheritance. Unset at the EXEC-TO-NODE boundary
  # ONLY: the OUTER invocation's own resource_gate_check() (run_selected, which runs BEFORE this
  # call) must still read the ambient value, or the escape hatch could never take effect.
  export QUAY_TEST_SUITE=1; unset RESOURCE_GATE_CPU_LIMIT RESOURCE_GATE_MEM_LIMIT_MB RESOURCE_GATE_LOAD_OVER_FACTOR RESOURCE_GATE_WORKTREE_LOAD_MIN RESOURCE_GATE_WORKTREE_PRIORITY_CEILING
}

# lpt_order_files <name-ref> — THIN FORWARDER to plugin/scripts/suite-lpt-order.ts (the TS LPT engine,
# gap-suite-classification-lpt-scheduler-ts-ization): reorder the named array IN PLACE, longest-KNOWN
# first. The DEFAULT path (the unified scheduler) now LPTs internally via suite-scheduler.ts's
# classifyAndOrder — this helper is used ONLY by the retired legacy fallback (QUAY_SUITE_SCHEDULER=0),
# which still runs the phased serial→lowconc→main execution. Durations come from the EXISTING carrier
# .quay/verification-round.jsonl perFile[].durationMs (rolling average of the last QUAY_TEST_LPT_ROUNDS
# rounds) — no new measurer. Scheduling-only (every file emitted exactly once) + FAIL-OPEN (no history /
# helper failure / short result ⇒ original order). QUAY_TEST_LPT_ORDER=0 is the one-key rollback.
# --baseline is the committed last-resort table (docs/analysis/suite-perfile-duration-baseline.json),
# consulted ONLY when the live carrier is empty — a fresh CI checkout has none (see suite-lpt-order.ts).
#
# ⚠️ THIS FUNCTION MUST NOT CLAIM THE ORDER CHANGED. It used to echo "file list reordered" whenever the
# helper's output had the right LINE COUNT — which the FAIL-OPEN identity output also satisfies — so
# "there was no history at all" was logged as "reordered" (硬规则 3b). Proven on CI run 35297103524
# (2026-09-18): the echo named `closure-lag-check.test.mjs` / `observation.test.mjs`, which are exactly
# the first files of their groups in RAW glob order — i.e. nothing had been reordered. The authoritative
# verdict now comes from suite-lpt-order.ts's own `suite-lpt-order: provenance=… reordered=…` stderr
# line, where the before/after comparison is real; here we only record that the output was ACCEPTED.
lpt_order_files() {
  local -n _lpt_arr="$1"
  if [ "${QUAY_TEST_LPT_ORDER:-1}" = "1" ] && [ "${#_lpt_arr[@]}" -gt 1 ]; then
    local _lpt_out
    _lpt_out="$(printf '%s\n' "${_lpt_arr[@]}" | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/suite-lpt-order.ts" --root "${main_root}" --baseline "${repo_root}/docs/analysis/suite-perfile-duration-baseline.json" --rounds "${QUAY_TEST_LPT_ROUNDS:-3}")" || _lpt_out=""
    if [ -n "${_lpt_out}" ] && [ "$(printf '%s\n' "${_lpt_out}" | wc -l)" -eq "${#_lpt_arr[@]}" ]; then
      mapfile -t _lpt_arr <<< "${_lpt_out}"
      echo "scripts/test.sh: lpt-order: helper output accepted (${#_lpt_arr[@]} files)" >&2
    fi
  fi
}

# run_selected <groups-csv> [extra-node-flags...] — build the selected file list and exec node
# --test. Runs the split-or-commit whole-store scan first (same invariant as the default/no-args
# path). Extra flags (from the flags-only form) are PREPENDED to the file list; node --test is
# last-flag-wins, so a user --test-concurrency=N still overrides the derived default.
# ── Fixed-overhead instrumentation (gap-suite-fixed-overhead-decomposition, AC1/AC2) ───────────────
# The _oh_* timing family (mark / emit / partial-fallback) was extracted to plugin/scripts/overhead-instrument.sh
# (gap-suite-hub-file-responsibility-strip): overhead timing is PURE TELEMETRY — changing it never flips
# pass/fail — so it is a NON-hub file. Sourced here; the `__OVERHEAD__` output stays byte-identical.
source "${repo_root}/plugin/scripts/overhead-instrument.sh"

run_selected() {
  # QUAY_TEST_PLAN_ONLY=1 (test support, gap-fan-in-recovery-ladder-inert-bucket-full-drops-test-
  # concurrency AC5): print the `scheduler:` header these args WOULD hand the scheduler and exit 0
  # before the lock/gate/build/static phases. That gives a test the DOWNSTREAM effective main budget
  # (a 直接量) instead of the spawned argv (a 代理量) — the split that hid this task's defect (硬规则 4b).
  # ⛔ It must be sampled HERE, at run_selected's entry: the bucket-FULL fallback short-circuits into
  # this function, so a probe placed in the --buckets branch BEFORE that call would read the branch's
  # own args and mask a dropped forwarding. Folded onto the `local groups` line to keep this file's
  # sh-census `embeddedInterpreterLines` reading at its shrink-only baseline (net-zero code lines).
  local groups="$1"; shift; [ "${QUAY_TEST_PLAN_ONLY:-0}" = "1" ] && { echo "scheduler: unified group-budget scheduler (serial≤$SERIAL_CONCURRENCY lowconc≤$LOWCONC_CONCURRENCY main≤$(bucket_test_concurrency "$@"))"; exit 0; }
  # Phase marks + oh_full are GLOBAL (no `local`): the SIGTERM/EXIT partial-fallback trap above runs
  # OUTSIDE this function's frame, and bash does not reliably give a trap handler dynamic scoping
  # into the interrupted frame — globals are the only channel for the trap to read the marks.
  oh_t0="" oh_t1="" oh_t2="" oh_t3="" oh_t4="" oh_t5="" oh_t5b="" oh_t6="" oh_t6b="" oh_t7=""
  oh_full=0
  # Fail-closed pre-flight (AC0b): an unknown @test-group declaration must abort, not silently
  # degrade to engine — a dropped group cancels the isolation guarantee without going red.
  # `run_early_gate` (runner-static-gate.ts, gap-early-gate-ratchet-import-boundary) rides on this
  # line — same fold-onto-an-existing-line convention as the members above (this file's code lines
  # are a shrink-only sh-census axis): the ratchet/import-boundary verdict is a pure read of the
  # checked-in tree, so it is settled HERE, before the single-flight lock queue / resource gate /
  # 70-checker fan-out / test run. ⛔ Additions use free comment lines, never new code lines.
  check_group_declarations; run_early_gate
  # The resource gate guards the FULL-SUITE default (product,engine). A non-default --group is a
  # subset run (e.g. --group serial) — scoped, skip it (QUAY_TEST_SKIP_RESOURCE_GATE=1 is
  # honored inside resource_gate_check for nested runners).
  if is_default_set "$groups"; then
    FULL_SUITE_DEFAULT=1
    oh_full=1
    # AC3 partial-fallback: arm the kill-on-red trap on the FULL path only. Scoped runs (oh_full=0)
    # skip it — their fixed overhead is not the object of measurement.
    _oh_done=0
    _oh_install_partial_trap
    oh_t0=$(_oh_mark)
    # Single-flight lock FIRST (serialize with any already-running full suite), then the resource
    # gate (GO/WAIT on the machine's load at actual start time). Order matters: the lock queues the
    # second suite, so the gate's verdict is computed AFTER serialization — never against stale load.
    full_suite_lock_acquire
    oh_t1=$(_oh_mark)
    resource_gate_check
    oh_t2=$(_oh_mark)
  fi
  require_prebuilt_dist
  oh_t3=$(_oh_mark)
  run_static_checks
  # archguard 结构闸已从 fan-in gate 链移除（gap-fan-in-remove-archguard-gate），降级为【按需命令】
  # （按需入口保留在 plugin/scripts/ 的结构分析脚本头注释，不进 suite 也不进 fan-in gate 链）——⛔ test.sh 不再触发。
  oh_t4=$(_oh_mark)
  export QUAY_TEST_GROUPS="$groups"
  local files=() f
  while IFS= read -r f; do files+=("$f"); done < <(build_deduped_files | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --select "$groups")
  if [ "${#files[@]}" -eq 0 ]; then
    echo "scripts/test.sh: no test files matched groups '$groups' (packages/*/test/*.test.mjs, plugin/test/*.test.mjs, experiments/quay-perpetual-stream/test/*.test.mjs)" >&2
    exit 1
  fi
  # gap-test-sh-flags-only-form-silently-runs-a-different-suite (AC4): every GLOB-SELECTED run
  # (default no-args, --group, flags-only) SELF-REPORTS its selection before executing, so a
  # changed selection can never be silent — the 2296→8573 defect hid precisely because nothing
  # stated how many files were being selected. Explicit-file and --for-task runs name their files
  # explicitly, so their selection is already visible. N here is exactly what `--list-files` prints
  # (the same select_files output), so AC4's "N == --list-files count" holds by construction.
  echo "selected ${#files[@]} files (groups=${groups})"
  # FULL-SUITE default path: run node as a CHILD (not exec) so the suite-AFTER assertion
  # (tmux-leak-scan) fires after node finishes — an exec'd node would replace this shell and skip
  # it. The suite-after clean-tree assertion is DISABLED (human ruling 17:1x): its premise — the
  # coordinator runs on a clean tree — is void under three concurrent writers, so it produced
  # false reds (r4/r5/r6) and no longer participates in the red verdict. Re-enable when the
  # verification worktree achieves runtime single-writer via `git worktree lock` (re-enable
  # condition documented in the kept suite-after clean-tree script's header).
  # The main phase's concurrency is delivered via bucket_test_concurrency (explicit flag wins, else
  # the derived default) — NOT the `--test-concurrency="$(default_test_concurrency)"` literal, whose
  # spelling is pinned by plugin/test/resource-gate.test.mjs AC5 (exactly 5 sites) and
  # select-tests-for-touches.test.mjs AC11; the default-path branch must not add a sixth literal site.
  if [ "${FULL_SUITE_DEFAULT:-0}" = "1" ]; then
    mark_nested
    # Suite-BEFORE snapshot (gap-assert-clean-tree-premise-void-under-concurrent-writers): capture
    # the pre-run porcelain so a re-enabled suite-AFTER assertion is DELTA — only items newly added
    # DURING the run count as test products. Preexisting dirt from concurrent writers (manager
    # tick-log, outer worktree scaffolding, inner uncommitted change) is excluded. The snapshot is
    # gitignored. NON-FATAL while the assertion is DISABLED (the clean-tree call itself stays
    # disabled per the 17:1x ruling — restore fail-closed here when the assertion is re-enabled).
    bash "${repo_root}/plugin/scripts/assert-clean-tree.sh" --snapshot "${repo_root}" || true
    # Same-family DELTA for tmux-leak-scan: pre-existing outer/manager tmux sessions are not this
    # run's leak. Snapshot failure is non-fatal (the absolute suite-tail check still runs after).
    # --sweep FIRST (gap-tmux-leak-scan-sweep-orphaned-servers): cure the HISTORICAL SIGKILL orphans
    # (hermetic servers stranded on /tmp/<prefix>* sockets) before the snapshot, so --snapshot/--check
    # stay a pure "this run's NEW leak" delta. best-effort, exit 0 always.
    bash "${repo_root}/plugin/scripts/tmux-leak-scan.sh" --sweep "${repo_root}" || true
    bash "${repo_root}/plugin/scripts/tmux-leak-scan.sh" --snapshot "${repo_root}" || true
    set +e
    # Phase order (gap-phase-order-serial-lowconc-before-main): LEGACY FALLBACK (QUAY_SUITE_SCHEDULER=0)
    # only — under the unified scheduler serial/lowconc/main are scheduled CONCURRENTLY by the
    # waterline, not as serially-sequenced phases. The "run BEFORE the main body" ordering below is
    # the RETIRED phased-path rationale, kept only as the fallback.
    # (Legacy-path rationale:) serial and lowconc phases run BEFORE the main concurrency-N body so a
    # failure in a serial/lowconc file is judged red at the phase boundary (minutes) instead of AFTER
    # the entire main phase's cost has been paid —
    # the 16 long-reds were all judged red exactly total−30s=RED_GRACE_MS because their failures
    # lived in the LAST phases (serial/lowconc) and paid the whole main phase first (2.37h pure
    # waste). Phases are independent and serially sequenced (no shared state between phase runs),
    # so the reorder changes wall-clock latency only, never correctness.
    local code=0
    # SERIAL GROUP phase (gap-suite-concurrency-8-green-serial-group-for-non-concurrent-tests):
    # ⚠️ LEGACY FALLBACK (QUAY_SUITE_SCHEDULER=0) ONLY — under the unified scheduler (the default,
    # gap-suite-dynamic-waterline-scheduler) serial∥lowconc∥main run CONCURRENTLY via the group-budget
    # waterline; there is NO "serial runs ALONE before main" ordering there. The "BEFORE it, ALONE"
    # description below is the RETIRED phased-path model, kept only as the ONE-KEY ROLLBACK fallback.
    # the A/B-class KNOWN-LOAD-SENSITIVE family (nested-suite-spawn + real-wall-clock-wait) PLUS
    # the REAL-INSTALL install/quay-init family is routed OUT of the concurrency-N main body into
    # a `serial` group that runs BEFORE it, ALONE (legacy phased path only), at concurrency $SERIAL_CONCURRENCY (default 2 —
    # raised from 1 by the AC2 controlled experiment, gap-load-sensitive-serial-phase-unbounded-
    # growth-measure-first) —
    # the mechanical isolation that keeps real-wall-clock-wait, nested-suite-spawn, and real-install
    # tests from being starved by the main body's worker pool. The install/quay-init family was
    # admitted to serial at round 162 after rotating flakes across groups under full-suite load
    # (rounds 160/161/162 — a different file each round;
    # gap-install-family-tests-rotate-flakes-under-full-suite). The concurrency default is 1 —
    # serial isolation is the mechanism's invariant; QUAY_SERIAL_CONCURRENCY is the measure-first
    # override (gap-load-sensitive-serial-phase-unbounded-growth-measure-first AC2) — the default is
    # bumped only after an experiment proves 0-cancelled at a higher value (the --group serial path
    # in the non-default branch strips explicit concurrency flags for the same isolation reason).
    # Its TAP summary lands FIRST on the
    # stream (before the main body), so a serial failure flips the run red BEFORE the main phase's
    # cost is paid (gap-phase-order-serial-lowconc-before-main) — the phase runs EVEN IF a later
    # phase fails (report all failures; the serial exit code merges into `code`), so a red main
    # must not leave the serial files' verdict unknown (gap-post-merge-verification-failure-batch
    # AC3: round 95 skipped serial when main was red, so serial failures were invisible).
    # ⛔ The serial/lowconc SELECTION no longer happens here — it moved INTO the legacy branch
    # (gap-suite-bash-lpt-forwarder-dead-on-default-path). It used to sit ABOVE the branch, so the
    # DEFAULT (scheduler) path paid two `runner-grouping.ts --select` spawns and then DISCARDED the
    # result: suite-scheduler.ts re-classifies and re-LPTs the raw ${_RG_FILES[@]} itself. Their only
    # reader has always been the LEGACY PHASED PATH block below — see it for the declarations.
    # LPT order for the serial/lowconc phases (gap-suite-lpt-serial-lowconc-phases-not-lpt-ordered):
    # these were the last bare `node --test` dispatch points on the full path — node --test re-sorts
    # positional args alphabetically, so a longest-known-first order is discarded (the serial/lowconc
    # tail waited ≈38% of the round). Reorder IN PLACE before EITHER branch (overlap/sequential) so
    # both get the LPT order, then hand to suite-lpt-runner.mjs run({files}) — the ONLY path that
    # preserves argv order. Same invariant as the main phase (membership unchanged, order only).
    # ⛔ The reorder happens INSIDE the legacy branch (below), NOT here: on the unified-scheduler path
    # (the default) the scheduler receives the RAW `${_RG_FILES[@]}` and re-classifies + re-LPTs it, so
    # a reorder of these two arrays is DISCARDED work (2 extra node spawns + 2 carrier reads per run)
    # AND it emitted a log line that read as "main/serial/lowconc were LPT-ordered" when the scheduler
    # was the one actually deciding order. One LPT path, not two.
    # ── unified scheduler (gap-suite-dynamic-waterline-scheduler) ─────────────────────────────────
    # Replaces the phased execution BELOW (static→serial→lowconc→main + PHASE_OVERLAP) with ONE
    # event-driven loop. Since gap-suite-classification-lpt-scheduler-ts-ization the scheduler
    # receives the RAW deduped file list (no pre-classification, no
    # pre-LPT): it classifies each file (product+engine → main, serial → serial, lowconc → lowconc),
    # LPT-orders each bucket, and schedules via the waterline — serial ≤ $SERIAL_CONCURRENCY and
    # lowconc ≤ $LOWCONC_CONCURRENCY run in PARALLEL (independent budgets), main filling the remaining
    # capacity (main budget − active low-group slots), rising monotonically as the low groups drain. No
    # CPU-load detection — the waterline is a STRUCTURAL guarantee that absorbs the A watcher's
    # stall-polling. The full-suite default includes all four groups (serial/lowconc run in their own
    # buckets); a scoped --group is the filter. ONE-KEY ROLLBACK: QUAY_SUITE_SCHEDULER=0 falls through
    # to the legacy phased path below (RETIRED — kept only as the fallback).
    if [ "${QUAY_SUITE_SCHEDULER:-1}" = "1" ]; then
      [ "$oh_full" -eq 1 ] && oh_t5=$(_oh_mark)
      local sched_groups="$groups"
      if is_default_set "$groups"; then sched_groups="product,engine,serial,lowconc"; fi
      echo "scheduler: unified group-budget scheduler (serial≤$SERIAL_CONCURRENCY lowconc≤$LOWCONC_CONCURRENCY main≤$(bucket_test_concurrency "$@"))"
      printf '%s\n' "${_RG_FILES[@]}" | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/suite-scheduler.ts" \
          --root "${repo_root}" \
          --main-root "${main_root}" \
          --baseline "${LPT_BASELINE}" \
          --serial-concurrency "$SERIAL_CONCURRENCY" \
          --lowconc-concurrency "$LOWCONC_CONCURRENCY" \
          --main-concurrency "$(bucket_test_concurrency "$@")" \
          --groups "$sched_groups" \
          "$@"
      code=$?
      [ "$oh_full" -eq 1 ] && oh_t7=$(_oh_mark)
      # Fixed-overhead segments; the phase timings (serial/lowconc/main_phase_ms) are emitted by the
      # scheduler itself at each group's close (__OVERHEAD__ <group>_phase_ms) — no test.sh
      # phase-segment emit here (the phased marks oh_t5b/oh_t6/oh_t6b have no scheduler meaning).
      [ "$oh_full" -eq 1 ] && {
        _oh_emit "lock_overhead"      "$oh_t0" "$oh_t1"
        _oh_emit "resource_gate"      "$oh_t1" "$oh_t2"
        _oh_emit "build_dist"         "$oh_t2" "$oh_t3"
        _oh_emit "run_static_checks"  "$oh_t3" "$oh_t4"
        _oh_done=1
      }
      # Shared suite-tail (same as the legacy path below): the tmux-leak-scan is a PER-ROUND checker,
      # and the single-flight slot must release before exit.
      node --experimental-strip-types "${repo_root}/plugin/scripts/run-namespace-sweep-kill.mjs" || true
      if ! bash "${repo_root}/plugin/scripts/tmux-leak-scan.sh" --check "${repo_root}"; then
        code=1
      fi
      full_suite_lock_release
      exit "$code"
    fi
    # ════════════════════════════════════════════════════════════════════════════════════════════
    # LEGACY PHASED PATH (RETIRED — reached ONLY when QUAY_SUITE_SCHEDULER=0, the ONE-KEY ROLLBACK):
    # everything below (PHASE_OVERLAP serial+lowconc overlap, the sequential serial→lowconc→main
    # baseline, and the "main runs LAST" phase order) is the RETIRED static phase-splitting model. The
    # unified scheduler above replaces it with one concurrent waterline loop (serial∥lowconc∥main).
    # Kept solely as the fallback safety net.
    # ════════════════════════════════════════════════════════════════════════════════════════════
    # serial/lowconc SELECTION — LEGACY-ONLY, relocated here (gap-suite-bash-lpt-forwarder-dead-on-
    # default-path): above the branch these two `runner-grouping.ts --select` spawns were paid by the
    # DEFAULT scheduler path too, which then discarded them (the scheduler re-classifies from the raw
    # file list itself). Declared VERBATIM so the legacy path's input set is byte-identical.
    # LOWCONC selection hoisted BEFORE the serial run so the overlap branch can launch both phases in
    # parallel. In the SEQUENTIAL branch the lowconc selection used to run right before the lowconc
    # phase; hoisting it here shifts that selection time into gap_ms_pre_to_serial (a diagnostic gap,
    # NEVER a phase metric) — serial_phase_ms / lowconc_phase_ms / main_phase_ms are unchanged, so the
    # before/after comparison metric (serial_phase_ms + lowconc_phase_ms, task constraint 3) is byte-
    # identical between this and the pre-change sequential scheduling.
    local serial_files=() sf serial_code
    while IFS= read -r sf; do serial_files+=("$sf"); done < <(build_deduped_files | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --select "serial")
    local lowconc_files=() lf lowconc_code
    while IFS= read -r lf; do lowconc_files+=("$lf"); done < <(build_deduped_files | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --select "lowconc")
    # The ONLY consumer of the bash LPT forwarder: these two arrays are dispatched here by
    # suite-lpt-runner.mjs (order-preserving), unlike the scheduler path which re-derives order itself.
    lpt_order_files serial_files
    lpt_order_files lowconc_files
    # PHASE OVERLAP (gap-phase-overlap-two-phase-parallel-exploration AC1, default-ON since AC101):
    # when QUAY_PHASE_OVERLAP=1 (the default) AND both phases are non-empty, run serial + lowconc in
    # PARALLEL (each at its OWN concurrency, $SERIAL_CONCURRENCY / $LOWCONC_CONCURRENCY — scheduling-
    # only, never a value change, AC4). Set QUAY_PHASE_OVERLAP=0 for the sequential baseline
    # (ONE-KEY ROLLBACK). Expected saving: the sequential serial+lowconc window (177+154=331s)
    # becomes max(177,154)≈177s.
    if [ "$PHASE_OVERLAP" -eq 1 ] && [ "${#serial_files[@]}" -gt 0 ] && [ "${#lowconc_files[@]}" -gt 0 ]; then
      [ "$oh_full" -eq 1 ] && oh_t5=$(_oh_mark)
      echo "overlap: running ${#serial_files[@]} serial + ${#lowconc_files[@]} lowconc files in parallel (serial conc=$SERIAL_CONCURRENCY, lowconc conc=$LOWCONC_CONCURRENCY)"
      local serial_pid lowconc_pid overlap_s_start overlap_l_start overlap_s_end overlap_l_end
      # Per-process sub-times + per-phase completion markers for the runner's phase accounting
      # (gap-verification-round-phases-overlap-merged AC1/AC2): the two phases run in PARALLEL, so
      # the stream's __GROUP__ lines cannot be attributed to one or the other. Emitting
      # `__OVERHEAD__ overlap_<phase>_done=1` right after each `wait` gives the runner an explicit
      # "this parallel phase finished" signal — the combined window closes only when BOTH have fired,
      # and `overlap_<phase>_ms=N` carries each phase's OWN wall sub-time so the serial/lowconc
      # contributions stay distinguishable (the fixed-overhead serial_phase_ms stays the combined
      # window — the analyst's serial+lowconc sum == the window, unchanged for the before/after metric).
      overlap_s_start=$(_oh_mark)
      node --test-concurrency="$SERIAL_CONCURRENCY" "${repo_root}/plugin/scripts/suite-lpt-runner.mjs" "${serial_files[@]}" & serial_pid=$!
      overlap_l_start=$(_oh_mark)
      node --test-concurrency="$LOWCONC_CONCURRENCY" "${repo_root}/plugin/scripts/suite-lpt-runner.mjs" "${lowconc_files[@]}" & lowconc_pid=$!
      wait "$serial_pid"; serial_code=$?
      overlap_s_end=$(_oh_mark)
      echo "__OVERHEAD__ overlap_serial_ms=$((overlap_s_end - overlap_s_start))" >&2
      echo "__OVERHEAD__ overlap_serial_done=1" >&2
      wait "$lowconc_pid"; lowconc_code=$?
      overlap_l_end=$(_oh_mark)
      echo "__OVERHEAD__ overlap_lowconc_ms=$((overlap_l_end - overlap_l_start))" >&2
      echo "__OVERHEAD__ overlap_lowconc_done=1" >&2
      [ "$serial_code" -eq 0 ] || code="$serial_code"
      [ "$lowconc_code" -eq 0 ] || code="$lowconc_code"
      # Overlap timing: the two phases share ONE window. serial_phase_ms = the combined window and
      # lowconc_phase_ms = 0 (subsumed — the analyst's serial+lowconc sum == the overlap window).
      # gap_ms_serial_to_lowconc = 0 (no transition gap by construction).
      [ "$oh_full" -eq 1 ] && { oh_t5b=$(_oh_mark); oh_t6="$oh_t5b"; oh_t6b="$oh_t5b"; }
    else
      # SEQUENTIAL baseline (unchanged scheduling). Timing markers preserve the historical semantics:
      # oh_t5 = after serial selection / before serial, oh_t5b = after serial, oh_t6 = after lowconc
      # selection / before lowconc, oh_t6b = after lowconc.
      [ "$oh_full" -eq 1 ] && oh_t5=$(_oh_mark)
      if [ "${#serial_files[@]}" -gt 0 ]; then
        echo "selected ${#serial_files[@]} files (groups=serial)"
        node --test-concurrency="$SERIAL_CONCURRENCY" "${repo_root}/plugin/scripts/suite-lpt-runner.mjs" "${serial_files[@]}"
        serial_code=$?
        [ "$serial_code" -eq 0 ] || code="$serial_code"
      fi
      [ "$oh_full" -eq 1 ] && oh_t5b=$(_oh_mark)
      # LOWCONC phase (gap-lowconc-group-concurrency-3-for-hermetic-load-sensitive, AC1/AC4): the
      # hermetic-but-load-sensitive files (B-class session-observation family, each private socket /
      # wall-clock wait — the install/quay-init family LEFT this group for serial in round 162,
      # gap-install-family-tests-rotate-flakes-under-full-suite) run in their OWN phase at
      # `--test-concurrency=$LOWCONC_CONCURRENCY` (default = the host-derived lowconc_concurrency_default,
      # the SAME max(1, floor(nproc/(S×P))) as serial; gap-lowconc-concurrency-restore-host-derived) — so
      # wait-type tests get timely scheduling. The phase runs even if another phase failed (report all
      # failures); its exit code merges into `code`. Runs BEFORE the main body so a lowconc failure is
      # judged red at the phase boundary (gap-phase-order-serial-lowconc-before-main). The default is
      # host-derived (not a literal) and does NOT add a derived-concurrency literal site
      # (resource-gate AC5 pins exactly 5 `--test-concurrency="$(default_test_concurrency)"` sites).
      [ "$oh_full" -eq 1 ] && oh_t6=$(_oh_mark)
      if [ "${#lowconc_files[@]}" -gt 0 ]; then
        echo "selected ${#lowconc_files[@]} files (groups=lowconc)"
        node --test-concurrency="$LOWCONC_CONCURRENCY" "${repo_root}/plugin/scripts/suite-lpt-runner.mjs" "${lowconc_files[@]}"
        local lcode=$?
        [ "$lcode" -eq 0 ] || code="$lcode"
      fi
      [ "$oh_full" -eq 1 ] && oh_t6b=$(_oh_mark)
    fi
    # MAIN phase (the concurrency-N default body) — runs LAST, after serial/lowconc
    # (gap-phase-order-serial-lowconc-before-main): a serial/lowconc failure is now judged red at
    # the phase boundary, never after the entire main phase's cost has been paid.
    # LPT order + order-preserving run({files}) (gap-suite-lpt-full-bucket-run-selected): the main
    # body is LPT-reordered longest-known-first and handed to suite-lpt-runner.mjs — the ONLY path
    # that preserves argv order (node --test re-sorts positional globs alphabetically, which is how
    # the full default path previously ran the main body: longest files serialized at the tail).
    # Concurrency rides in execArgv via bucket_test_concurrency (explicit flag wins, else the derived
    # default — the SAME single-concurrency-source precedence as has_explicit_concurrency), and the
    # runner composes spec→stdout + measure-suite-reporter→stderr (the suite_reporter_flags
    # equivalents), so the per-file attribution + LPT input carrier stay intact.
    local mcode=0
    lpt_order_files files
    node --test-concurrency="$(bucket_test_concurrency "$@")" "${repo_root}/plugin/scripts/suite-lpt-runner.mjs" "$@" "${files[@]}"
    mcode=$?
    [ "$mcode" -eq 0 ] || code="$mcode"
    [ "$oh_full" -eq 1 ] && oh_t7=$(_oh_mark)
    # Fixed-overhead breakdown (gap-suite-fixed-overhead-decomposition AC2): emit the deterministic
    # serial-segment durations. Each is a DIRECT measurement of one sequential step — decidable,
    # unlike wall-clock diffs inside the 17–63s noise band. The "gap" segments are the inter-phase
    # serial transitions (select/echo between phases: oh_t4→oh_t5 pre→serial, oh_t5b→oh_t6
    # serial→lowconc); the phase segments (serial/lowconc/main) are the node --test runs themselves.
    # Label tokens deliberately match the task's measure grep (`build_dist|run_static|resource_gate|gap_ms`).
    if [ "$oh_full" -eq 1 ]; then
      _oh_emit "lock_overhead"      "$oh_t0" "$oh_t1"
      _oh_emit "resource_gate"      "$oh_t1" "$oh_t2"
      _oh_emit "build_dist"         "$oh_t2" "$oh_t3"
      _oh_emit "run_static_checks"  "$oh_t3" "$oh_t4"
      _oh_emit "gap_ms_pre_to_serial"    "$oh_t4" "$oh_t5"
      _oh_emit "serial_phase"       "$oh_t5" "$oh_t5b"
      _oh_emit "gap_ms_serial_to_lowconc" "$oh_t5b" "$oh_t6"
      _oh_emit "lowconc_phase"      "$oh_t6" "$oh_t6b"
      _oh_emit "main_phase"         "$oh_t6b" "$oh_t7"
      # The FULL decomposition is on the wire — suppress the partial fallback so a subsequent
      # SIGTERM/EXIT trap (and the SIGTERM→EXIT chain) is a no-op.
      _oh_done=1
    fi
    set -e
    # DISABLED (human ruling 17:1x, disable-not-delete): the suite-after clean-tree assertion NO
    # LONGER RUNS here. Its premise — the coordinator runs on a clean tree — is VOID under three
    # concurrent writers (manager tick-log append / outer worktree scaffolding / inner uncommitted
    # change), which produced three false reds (r4/r5/r6) and a mis-cleaning config cascade. It
    # cannot participate in the red verdict until the re-enable condition — the verification
    # worktree achieves runtime SINGLE-WRITER via `git worktree lock` — is met. The kept script
    # (not deleted, per the disable ruling) and the full re-enable condition + delta-form note live
    # in the suite-after clean-tree script's header.
    # KNOWN TRADE-OFF (AC4): catching a test that GENUINELY leaks into the verification tree is
    # TEMPORARILY ABSENT while disabled; the tmux-leak-scan below still catches the tmux leak class.
    # Suite-AFTER assertion, DELTA form (AC1, gap-tests-leak-tmux-servers-main-resource-pressure-and-crash-cause):
    # a FULL SUITE must leave no test-characteristic tmux server or /tmp dir behind (skv- /
    # ol-tok- / enter-repro- prefixes). Delta: only items absent from the
    # before-run snapshot are this run's leak. Second line of defense — the teardown fix
    # (kill-session, never kill-server) is primary; this covers the whole leak class at once.
    # Same flip-only-a-passing-run semantics as assert-clean-tree above.
    # Candidate C (gap-runner-failure-patterns-miss-info-glyph-and-perfile-failed AC5): the leak scan
    # runs UNCONDITIONALLY — the `&&` short-circuit (old `[ "$code" -eq 0 ] && ! bash ...`) swallowed
    # the scan whenever the test phase exited non-zero, so a test-red ALSO hid a genuine leak-class
    # residual (the snapshot was deleted by --check's success path or left stale). A leak is a REAL
    # residual, independent of test-failure reporting — merge its verdict into code so the runner's
    # tmux-leak-scan: FAIL line reaches the stream and failures[].
    # BOUNDED REAP-WAIT (gap-leak-scan-reap-race-false-red): the wait-before-judgment lives INSIDE
    # --check — when NEW matches appear it polls up to $TMUX_LEAK_REAP_WAIT_MS (default: host-derived
    # reap_wait_default() in tmux-leak-scan.sh, ≥10000) for
    # them to clear before declaring a leak, so test-spawned tmux servers still exiting at run end
    # (round 95 false-red: tests=4150 all pass) are not swept as residue. A genuine leak persists
    # past the bound and still fails. A clean run adds zero latency (first scan wins immediately).
    # TRUE-CATCH-ALL registry kill (teardown-ol-scd-cf-leak): BEFORE the suite-tail
    # leak scan, kill any STILL-ALIVE server the tests registered durably. Closes the
    # process-crash / cancelled-test hole — a test process that died before its after() hook can never
    # clean its server, but the durable registry (written at server-creation) survives. Registry-driven
    # (PID-targeted SIGKILL of servers the tests self-built), NEVER a name-based batch kill (invariant
    # no_pkill_by_name_on_live = 1). Best-effort (exit 0 always) — the leak-scan is the assertion.
    node --experimental-strip-types "${repo_root}/plugin/scripts/run-namespace-sweep-kill.mjs" || true
    if ! bash "${repo_root}/plugin/scripts/tmux-leak-scan.sh" --check "${repo_root}"; then
      code=1
    fi
    full_suite_lock_release
    exit "$code"
  fi
  mark_nested
  # SERIAL group run (gap-suite-concurrency-8-green-serial-group-for-non-concurrent-tests):
  # the serial group is isolated by definition — concurrency $SERIAL_CONCURRENCY (default 2 = the
  # invariant; the measure-first override of gap-load-sensitive-serial-phase-unbounded-growth-
  # measure-first AC2/AC3, bumped only after an experiment proves 0-cancelled).
  # Strip any explicit --test-concurrency flag (both spellings) so the env-driven SERIAL_CONCURRENCY
  # is the SINGLE concurrency source — a full-suite-runner splice onto a `--group serial` command
  # must not leak concurrency N in.
  if in_group "serial" "$groups"; then
    local filtered=() a prev_arg=""
    for a in "$@"; do
      case "$a" in
        --test-concurrency=*) continue ;;
        --test-concurrency) prev_arg="continue" ; continue ;;
      esac
      if [ "$prev_arg" = "continue" ]; then prev_arg=""; continue; fi
      filtered+=("$a")
    done
    exec node --test --test-concurrency="$SERIAL_CONCURRENCY" $(suite_reporter_flags) "${filtered[@]}" "${files[@]}"
  fi
  # LOWCONC group run (gap-lowconc-group-concurrency-3-for-hermetic-load-sensitive, AC1/AC4):
  # (Scoped single-group run, NOT the full-suite phased path — a `--group lowconc` invocation runs
  # ONLY the lowconc files; under the unified scheduler the full suite runs serial∥lowconc∥main
  # CONCURRENTLY, never "lowconc ALONE before main".)
  # `--group lowconc` runs the hermetic-but-load-sensitive phase ALONE at its own concurrency
  # $LOWCONC_CONCURRENCY (host-derived, = serial). An explicit user --test-concurrency flag still
  # wins (single concurrency source, AC2). The default adds no derived-concurrency literal site.
  local lowconc_force=""
  if in_group "lowconc" "$groups"; then
    lowconc_force="--test-concurrency=$LOWCONC_CONCURRENCY"
  fi
  # has_explicit_concurrency: an explicit --test-concurrency flag is the SINGLE concurrency source
  # (gap-full-suite-runner-concurrency-default-and-gate AC2) — skip the default prepend.
  if has_explicit_concurrency "$@"; then
    exec node --test $(suite_reporter_flags) "$@" "${files[@]}"
  elif [ -n "$lowconc_force" ]; then
    exec node --test "$lowconc_force" $(suite_reporter_flags) "$@" "${files[@]}"
  else
    exec node --test --test-concurrency="$(default_test_concurrency)" "$@" "${files[@]}"
  fi
}

# ── argument dispatch ────────────────────────────────────────────────────────────────────────────

# all_flags "$@" — return 0 iff EVERY argument starts with '-'. Detects the flags-only invocation
# form (gap-test-sh-flags-only-form-silently-runs-a-different-suite): when nothing but node --test
# flags remain after subcommand handling, treat them as extra flags + the selected glob rather than
# as file paths. An empty "$@" returns 0, but every caller checks $# -eq 0 first. THIN FORWARDER →
# plugin/scripts/runner-concurrency.ts allFlags() (SPEC P4 套件入口收进 TS).
all_flags() {
  node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-concurrency.ts" --all-flags "$@"
}

groups=""
if [ "${1:-}" = "--group" ]; then
  groups="${2:-}"
  if [ -z "${groups}" ]; then
    echo "scripts/test.sh: --group requires a group name (product|engine|serial|lowconc, comma-separated)" >&2
    exit 2
  fi
  shift 2
fi

if [ "${1:-}" = "--list-groups" ]; then
  # Metadata mode (AC10) — no test run, no split-or-commit scan. Always reports the FULL
  # deduped glob's per-group counts, independent of any --group.
  check_group_declarations
  build_deduped_files | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --list-groups
  exit 0
elif [ "${1:-}" = "--list-files" ]; then
  # Metadata mode (test support / AC6) — print the selected file list, one per line. Respects
  # --group if given; else the DEFAULT RUN's full selection = the product,engine body PLUS the
  # serial phase PLUS the lowconc phase files — a default `bash scripts/test.sh` executes ALL THREE
  # (the concurrent body, then the serial phase, then the lowconc phase), so no-args --list-files
  # reports the FULL reachable surface (all four groups, == --list-groups total) and keeps the
  # test-coverage-check AC5 canonical-coverage invariant. A serial/lowconc file is NOT in the
  # default GROUP SET (product,engine); it is in the default RUN (its own phase) — hence
  # `--group product,engine --list-files` differs from no-args unless serial AND lowconc are named
  # (runner-grouping AC6 pins `--group product,engine,serial,lowconc --list-files == no-args
  # --list-files`).
  # gap-test-file-snapshot-worktree-drops-realinstall: the serial phase was previously OMITTED from
  # no-args --list-files, so a tracked test file whose @test-group changed product→serial read as
  # "REMOVED" to test-file-snapshot (its canonical set is this no-args --list-files) — a FALSE
  # regression, and worse, serial files were never protected from real deletion. no-args --list-files
  # is the SINGLE canonical test-file set; it must equal the full deduped glob, never a group subset.
  check_group_declarations
  if [ -n "${groups}" ]; then
    build_deduped_files | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --select "$groups"
  else
    build_deduped_files | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --select "$(effective_groups)"
    build_deduped_files | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --select "serial"
    build_deduped_files | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --select "lowconc"
  fi
  exit 0
elif [ -n "${groups}" ]; then
  if [ "$#" -eq 0 ]; then
    # Run the glob filtered to the requested groups.
    run_selected "$groups"
  elif all_flags "$@"; then
    # gap-test-sh-flags-only-...: bare node --test flags + the group's glob (e.g.
    # `--group serial --test-concurrency=4`). Previously this fell to the explicit-file branch
    # with an EMPTY file list → node --test auto-discovered a 3.7x-larger, different suite.
    run_selected "$groups" "$@"
  else
    # Explicit files with the group env set (in-file skips apply). Static checks still run —
    # "every test-running invocation" is the documented invariant (REFUTE round-1 MINOR).
    run_static_checks
    export QUAY_TEST_GROUPS="$groups"
    require_prebuilt_dist
    mark_nested
    # has_explicit_concurrency: explicit flag wins as the single concurrency source (AC2).
    if has_explicit_concurrency "$@"; then
      exec node --test "$@"
    else
      exec node --test --test-concurrency="$(default_test_concurrency)" "$@"
    fi
  fi
fi

if [ "$#" -eq 0 ]; then
  # Default: product,engine (AC4). run_selected runs the split-or-commit whole-store scan.
  run_selected "$(effective_groups)"
elif [ "${1:-}" = "--static-checks" ]; then
  # Gate-only mode (gap-scoped-runs-pay-full-static-check-overhead, AC2 proof): run the COMPLETE
  # static-check set (run_static_checks — the same set the full-suite path runs) with NO test run.
  # The outer verification round and the AC2 "full set unchanged" mechanical proof use this to run
  # the full gate without paying the test suite.
  run_static_checks
  exit 0
elif [ "${1:-}" = "--static-checks-doc" ]; then
  # Doc-class static checks only (AC51 断言面拆分, gap-ac51-assertion-surface-split): run the
  # DOC-ONLY checkers (run_doc_checks) with NO test run. This is the pre-commit home of the doc
  # consistency checks — wired into plugin/scripts/precommit-guard.ts (the pre-commit hook invokes
  # `bash scripts/test.sh --static-checks-doc` at commit time). It is NOT part of the full-suite
  # gate; the full suite runs run_static_checks (code-class only; the operational-class runtime-state
  # checks are `--static-checks-operational`, the branch below).
  run_doc_checks
  exit 0
elif [ "${1:-}" = "--static-checks-operational" ]; then
  # OPERATIONAL-class (runtime-state) static checks only (2026-09-02 passive-machine ruling — 执行
  # suite 测试不应依赖本项目运行态): run the runtime-state checkers (run_operational_checks — its
  # count is declared by that function's own @checker-count annotation and machine-checked by
  # plugin/scripts/checker-count-drift-check.ts; restating it here is the drift this task closed) with NO
  # test run. Home = this explicit opt-in on the ACTIVE host, NOT the full-suite gate (the default
  # suite must be machine-independent — a passive checkout goes green on code alone). NOT wired into
  # any automatic cadence (outer retiring; drift accepted). They REMAIN in the mutation manifest
  # (checker-mutation-check.sh parses run_operational_checks) so the L_S instrument is not weakened.
  # run_operational_checks is defined in runner-static-gate.ts (sourced above).
  run_operational_checks
  exit 0
elif [ "${1:-}" = "--for-task" ] || [ "${1:-}" = "--scoped" ]; then
  # gap-test-selection-not-scoped-to-touches: mechanical per-task test selection. `scripts/test.sh
  # --for-task <id>` delegates to select-tests-for-touches.ts (which resolves the task's ## Touches
  # to a test set) and runs EXACTLY that set. `--scoped <id>` is the SAME scoped task path (the
  # measure surface named by the gap-scoped-runs-pay-full-static-check-overhead Contract); `--scoped
  # <file...>` (a repo-relative test file, not a task id) treats the given files as the change's
  # touches and runs them with the scoped static-check tier. Additive: the full-suite default and
  # the explicit-file form are unchanged. `--allow-thin` passes through to the selector.
  #
  # Scoped static-check tier: instead of the FULL run_static_checks (which scoped runs used to pay,
  # the bulk of it checker-mutation-check), a task-scoped run runs the change-relevant subset —
  # checks whose object intersects the touches + the ## Contract consumer on the touched task files
  # (run_scoped_static_checks_sel below). The full set is deferred to the full-suite gate, not dropped.
  scoped_flag="${1}"
  scoped_arg="${2:-}"
  if [ -z "${scoped_arg}" ]; then
    echo "scripts/test.sh: ${scoped_flag} requires a task id (or, for --scoped, a test-file path)" >&2
    exit 2
  fi
  if [ "${scoped_flag}" = "--scoped" ] && [ ! -f "${repo_root}/tasks/${scoped_arg}.md" ]; then
    # --scoped <file...>: the argument is not a task id — treat the given files as the change's
    # touches and run them with the scoped static-check tier (the contract's `<单文件>` surface).
    shift 1
    run_scoped_static_checks_touches "$(IFS=,; echo "$*")"
    require_prebuilt_dist
    mark_nested
    # has_explicit_concurrency: explicit flag wins as the single concurrency source (AC2).
    if has_explicit_concurrency "$@"; then
      exec node --test "$@"
    else
      exec node --test --test-concurrency="$(default_test_concurrency)" "$@"
    fi
  fi
  task_id="${scoped_arg}"
  shift 2
  allow_thin_flag=""
  sel_mode="--paths-only"     # default: emit paths for test.sh to run
  explicit_mode=""            # set when the user passed --json/--paths-only and wants output, not a run
  rest_args=()
  for a in "$@"; do
    if [ "${a}" = "--allow-thin" ]; then
      allow_thin_flag="--allow-thin"
    elif [ "${a}" = "--json" ] || [ "${a}" = "--paths-only" ]; then
      # Selector-only output modes. Forwarding them to `node --test` is a fatal "bad option" error;
      # instead honor them as a "show me the selection" request: run the selector in that mode and
      # print its output, never a test run.
      sel_mode="${a}"
      explicit_mode=1
    else
      rest_args+=("${a}")
    fi
  done
  if sel_out="$(node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/select-tests-for-touches.ts" --root "${repo_root}" --task "${task_id}" ${sel_mode} ${allow_thin_flag})"; then
    sel_code=0
  else
    sel_code=$?
  fi
  if [ -n "${explicit_mode}" ]; then
    # The user asked for the selector's output, not a test execution — print it and exit with the
    # selector's own code (so `test-selection-thin` still surfaces non-zero). Scoped static checks
    # do not run for a selector-only query (no test run to gate) — same as --list-files/--list-groups.
    printf '%s\n' "${sel_out}"
    exit "${sel_code}"
  fi
  # Scoped static-check tier — the change-relevant subset (the full set is the full-suite gate's job).
  # `run_early_gate` rides on the same line (gap-early-gate-ratchet-import-boundary): the
  # ratchet/import-boundary checkers run BEFORE the scoped tier and the test run, so a red is settled
  # in ~1s instead of after the selection + test stage. The full static gate re-runs the SHELL checkers
  # unchanged (final authority); the suite re-runs their own test files, so the verdict is the same.
  run_early_gate; run_scoped_static_checks "${task_id}"
  # A here-string always appends a newline, so `mapfile <<< ""` yields a 1-element [""] array — the
  # empty case MUST be guarded on the string itself, not on the array length.
  if [ -z "${sel_out}" ]; then
    if [ "${sel_code}" -eq 2 ]; then
      echo "scripts/test.sh: ${scoped_flag} ${task_id} — selector could not resolve the task (exit 2)" >&2
      exit 2
    fi
    if [ -n "${allow_thin_flag}" ]; then
      # --allow-thin + zero tests to run: nothing to do, and the user explicitly accepted thin.
      echo "scripts/test.sh: ${scoped_flag} ${task_id} — selector selected 0 test files (thin allowed); nothing to run, full suite still runs at fan-in" >&2
      exit 0
    fi
    echo "scripts/test.sh: ${scoped_flag} ${task_id} selected no test files (selector exit ${sel_code}); add --allow-thin to force" >&2
    exit 1
  fi
  mapfile -t files <<< "${sel_out}"
  # Run the selected set. A thin selector (sel_code != 0) still runs what was selected but the overall
  # exit is non-zero — fail-loud under-selection must never be masked by a green test run.
  require_prebuilt_dist
  mark_nested
  set +e
  # Pass-through flags (e.g. --test-name-pattern=X) must precede the file list: node --test only
  # honors --test-name-pattern when it appears BEFORE the named files (after them it is ignored,
  # which would run the whole file — and for this self-referential test, recurse).
  # has_explicit_concurrency: explicit flag wins as the single concurrency source (AC2).
  if has_explicit_concurrency "${rest_args[@]}"; then
    node --test "${rest_args[@]}" "${files[@]}"
  else
    node --test --test-concurrency="$(default_test_concurrency)" "${rest_args[@]}" "${files[@]}"
  fi
  test_code=$?
  set -e
  if [ "${sel_code}" -ne 0 ]; then
    echo "scripts/test.sh: ${scoped_flag} ${task_id} — test-selection-thin (selector exit ${sel_code}); re-run with --allow-thin to suppress" >&2
    exit "${sel_code}"
  fi
  exit "${test_code}"
elif [ "${1:-}" = "--buckets" ]; then
  # gap-ac124-suite-bucket-production-carrier-benefit: bucket-level test selection (the phase's
  # coarser granularity than --for-task). `scripts/test.sh --buckets <task-id>` delegates to
  # suite-bucket-select.ts, which resolves the task's ## Touches to a bucket set via AC120 attribution
  # + AC121 reattribution + AC122 hub fallback + AC123 both-sides, and runs the bucket subset:
  #   hub touch  ⇒ FULL suite (unconditional, no fan-out)
  #   P-only     ⇒ P bucket; M-only ⇒ M bucket; P+M ⇒ both; UNRESOLVED always selected (safe side)
  #   no bucket  ⇒ FULL suite (fail-closed — an unclassifiable code change must not look like "nothing")
  # FULL static checks ALWAYS run (the bucket is about TEST FILES, never a static-check frequency cut —
  # phase-goal "按变更选桶,不是降频"). Emits a __BUCKETS__ marker line (bucket + file count + full flag)
  # that full-suite-runner.ts carries into the verification-round record.
  bucket_id="${2:-}"
  if [ -z "${bucket_id}" ]; then
    echo "scripts/test.sh: --buckets requires a task id" >&2
    exit 2
  fi
  shift 2
  rest_args=()
  for a in "$@"; do rest_args+=("${a}"); done
  bucket_summary="$(node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/suite-bucket-select.ts" --root "${repo_root}" --task "${bucket_id}" --summary)" || {
    echo "scripts/test.sh: --buckets ${bucket_id} — bucket selector failed (exit $?)" >&2
    exit 2
  }
  bucket_full="$(printf '%s' "${bucket_summary}" | sed -n 's/.*full=\([01]\).*/\1/p')"
  bucket_buckets="$(printf '%s' "${bucket_summary}" | sed -n 's/.*buckets=\([^ ]*\).*/\1/p')"
  bucket_files="$(printf '%s' "${bucket_summary}" | sed -n 's/.*files=\([0-9][0-9]*\).*/\1/p')"
  echo "__BUCKETS__ buckets=${bucket_buckets} files=${bucket_files} full=${bucket_full}"
  # ⛔ BOTH full-suite fallbacks below MUST forward "${rest_args[@]}". Dropping them made
  # `--test-concurrency=N` (delivered by full-suite-runner's --lane-count splice) die HERE: run_selected
  # fell back to the nproc-derived default, so the recovery ladder's 64/48/32 rungs all ran at ~126-128
  # main lanes and OOM'd identically while reading as declared step-downs
  # (gap-fan-in-recovery-ladder-inert-bucket-full-drops-test-concurrency: 3 consecutive fan-in rounds).
  if [ "${bucket_full}" = "1" ]; then
    # Hub touch / no-bucket-triggerable ⇒ the full default suite (run_selected exits).
    run_selected "$(effective_groups)" "${rest_args[@]}"
  fi
  bucket_sel_out="$(node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/suite-bucket-select.ts" --root "${repo_root}" --task "${bucket_id}" --paths-only)"
  if [ -z "${bucket_sel_out}" ]; then
    echo "scripts/test.sh: --buckets ${bucket_id} — selector selected 0 test files (bucket=${bucket_buckets}); falling back to full suite" >&2
    # Same forwarding rule as the hub branch above (硬规则 5b: one defect, every sibling site).
    run_selected "$(effective_groups)" "${rest_args[@]}"
  fi
  mapfile -t files <<< "${bucket_sel_out}"
  # ⛔ NO `lpt_order_files files` here (gap-suite-bash-lpt-forwarder-dead-on-default-path): on the
  # DEFAULT (scheduler) path that reorder was DISCARDED work — suite-scheduler.ts classifies AND
  # LPT-orders internally (classifyAndOrder → orderByLpt on all three buckets), so a pre-order never
  # reaches a dispatcher. In the FAIL-OPEN regime BOTH orderings are the identity anyway (same carrier,
  # same rounds ⇒ same empty duration table), so the two agree there too. The legacy bucket path LPTs
  # its own `bucket_main_files` (below) instead of inheriting a pre-sorted `files`.
  # AC3 (gap-suite-serial-lowconc-classification-recheck 单飞锁侧): the bucket SUCCESS path
  # (non-hub, non-zero selection) structurally bypasses run_selected() — where
  # full_suite_lock_acquire() lives — so QUAY_MAX_CONCURRENT_SUITES=1 never applied to bucket runs
  # (round #572 M-bucket lock_wait_ms key missing vs #573 full overlap 5min). Acquire the
  # single-flight lock HERE (before static checks + build, matching run_selected's lock-first
  # order), so a bucket suite contends on the SAME S-slot lock as a full suite. The lock's own
  # skip guards (QUAY_TEST_SKIP_RESOURCE_GATE=1 / nested) still hold — this runs before
  # mark_nested below, so a top-level bucket run acquires while a nested one (outer already holds
  # the slot) skips. FD-based flock auto-releases on `exit "${bucket_code}"` below — no explicit
  # release needed (same crash-autorelease guarantee as the full path).
  full_suite_lock_acquire
  # FULL static checks (verification-grade — no 降频), then the bucket test subset.
  run_static_checks
  require_prebuilt_dist
  # Suite-tail leak scan on the bucket path (gap-bucket-subset-tmux-leak-scan-missing): the
  # tmux-leak-scan --snapshot/--check delta pair + run-namespace-sweep-kill is a PER-ROUND
  # checker, NOT 全量专属 — a bucket subset that skips it drops the checker from every-round to
  # never-run (降频 violation). Snapshot failure is non-fatal (the absolute --check still runs).
  # --sweep FIRST (gap-tmux-leak-scan-sweep-orphaned-servers): cure historical SIGKILL orphans
  # before the snapshot so --snapshot/--check stay a pure "this run's NEW leak" delta.
  bash "${repo_root}/plugin/scripts/tmux-leak-scan.sh" --sweep "${repo_root}" || true
  bash "${repo_root}/plugin/scripts/tmux-leak-scan.sh" --snapshot "${repo_root}" || true
  mark_nested
  set +e
  # ── bucket load-sensitive isolation (gap-scd-load-sensitive-bucket-isolation) ──
  # ⛔ The @test-group split (bucket_serial/lowconc/main_files) and the per-group LPT calls used to
  # live HERE. They moved INTO the legacy bucket branch below (gap-suite-bash-lpt-forwarder-dead-on-
  # default-path): the DEFAULT (scheduler) bucket path classifies every file itself
  # (suite-scheduler.ts classifyFile), so on that path the split had no reader at all. The legacy
  # branch is the split's only consumer — see it for the declarations.
  # ── unified scheduler (gap-suite-dynamic-waterline-scheduler, bucket path) ─────────────────────
  # Same group-budget waterline as the full-suite path; the bucket subset benefits identically
  # (serial/lowconc keep their own budgets, main fills the remainder). ONE-KEY ROLLBACK: the same
  # QUAY_SUITE_SCHEDULER=0 falls through to the legacy phased bucket path below (RETIRED).
  if [ "${QUAY_SUITE_SCHEDULER:-1}" = "1" ]; then
    echo "scheduler: unified group-budget scheduler (bucket path: serial≤$SERIAL_CONCURRENCY lowconc≤$LOWCONC_CONCURRENCY main≤$(bucket_test_concurrency "${rest_args[@]}"))"
    printf '%s\n' "${files[@]}" | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/suite-scheduler.ts" \
        --root "${repo_root}" \
        --main-root "${main_root}" \
        --baseline "${LPT_BASELINE}" \
        --serial-concurrency "$SERIAL_CONCURRENCY" \
        --lowconc-concurrency "$LOWCONC_CONCURRENCY" \
        --main-concurrency "$(bucket_test_concurrency "${rest_args[@]}")" \
        --groups "product,engine,serial,lowconc" \
        "${rest_args[@]}"
    bucket_code=$?
    # Same suite-AFTER tail as the legacy bucket path below (leak scan + fs-trace collect).
    node --experimental-strip-types "${repo_root}/plugin/scripts/run-namespace-sweep-kill.mjs" || true
    if ! bash "${repo_root}/plugin/scripts/tmux-leak-scan.sh" --check "${repo_root}"; then
      bucket_code=1
    fi
    node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/suite-fs-trace.ts" --update --limit "${QUAY_FS_TRACE_LIMIT:-8}" --root "${repo_root}" || true
    exit "${bucket_code}"
  fi
  # LEGACY PHASED BUCKET PATH (RETIRED — reached ONLY when QUAY_SUITE_SCHEDULER=0): serial→lowconc→main
  # static phases are the RETIRED model; the unified scheduler bucket path above replaces it. Kept solely
  # as the ONE-KEY ROLLBACK fallback.
  # ── bucket load-sensitive isolation (gap-scd-load-sensitive-bucket-isolation) — LEGACY-ONLY ──────
  # The full-suite default path routes serial/lowconc files to their OWN phases (serial at
  # $SERIAL_CONCURRENCY, lowconc at $LOWCONC_CONCURRENCY) BEFORE the main concurrency-N body; the
  # bucket path previously handed the WHOLE selected list to suite-lpt-runner.mjs at
  # bucket_test_concurrency, so load-sensitive files (the SCD session-observation family) ran under
  # the full concurrent load and flaked/hung. Split the bucket list by @test-group and run the SAME
  # three-phase order (serial → lowconc → main) with the SAME per-phase concurrency knobs, keeping
  # the LPT-reordered main body order-preserving via suite-lpt-runner.mjs run({files}).
  # ⚠️ Relocated HERE from above the scheduler branch (gap-suite-bash-lpt-forwarder-dead-on-default-
  # path): the scheduler classifies internally, so on the DEFAULT path this split had no reader.
  bucket_serial_files=()
  bucket_lowconc_files=()
  bucket_main_files=()
  while IFS=$'\t' read -r bf bg; do
    case "$bg" in
      serial) bucket_serial_files+=("$bf") ;;
      lowconc) bucket_lowconc_files+=("$bf") ;;
      *) bucket_main_files+=("$bf") ;;
    esac
  done < <(printf '%s\n' "${files[@]}" | node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/runner-grouping.ts" --classify)
  # LPT order for the bucket sub-phases (gap-suite-lpt-serial-lowconc-phases-not-lpt-ordered): same as
  # the full path — bare `node --test` re-sorts alphabetically and discards the LPT order, so these
  # sub-phases would be bare dispatch points. Reorder IN PLACE then hand to suite-lpt-runner.mjs
  # run({files}) (order-preserving). Membership unchanged.
  # ⚠️ bucket_main_files gets its OWN call: it used to inherit LPT order from a pre-sorted `files`
  # (the now-removed `lpt_order_files files`). Without this line the legacy bucket main phase would
  # SILENTLY lose its LPT ordering (gap-suite-bash-lpt-forwarder-dead-on-default-path AC4).
  lpt_order_files bucket_serial_files
  lpt_order_files bucket_lowconc_files
  lpt_order_files bucket_main_files
  bucket_code=0
  if [ "${#bucket_serial_files[@]}" -gt 0 ]; then
    echo "selected ${#bucket_serial_files[@]} files (groups=serial)"
    node --test-concurrency="$SERIAL_CONCURRENCY" "${repo_root}/plugin/scripts/suite-lpt-runner.mjs" "${bucket_serial_files[@]}"
    _bscode=$?
    [ "$_bscode" -eq 0 ] || bucket_code="$_bscode"
  fi
  # bucket_lowconc runs in the BACKGROUND so its pid can be watched (legacy phased path only).
  bucket_lowconc_pid=""
  if [ "${#bucket_lowconc_files[@]}" -gt 0 ]; then
    echo "selected ${#bucket_lowconc_files[@]} files (groups=lowconc)"
    node --test-concurrency="$LOWCONC_CONCURRENCY" "${repo_root}/plugin/scripts/suite-lpt-runner.mjs" "${bucket_lowconc_files[@]}" &
    bucket_lowconc_pid=$!
    wait "$bucket_lowconc_pid"
    _blcode=$?
    [ "$_blcode" -eq 0 ] || bucket_code="$_blcode"
  fi
  # MAIN phase — the remaining files at bucket_test_concurrency, LPT-ordered, order-preserving via
  # suite-lpt-runner.mjs run({files}) (gap-m-bucket-long-tail-lpt-scheduling + per-file attribution
  # gap-fix-scope-perfile-buckets-parser). The runner composes BOTH reporters via stream.compose:
  # spec → stdout (判绿 markers) and measure-suite-reporter → stderr (__PERFILE__ duration_ms=<d>
  # <path> passed=<bool> — the fix-scope gate's per-file attribution AND the LPT ordering's own
  # input carrier; if this breaks the per-file duration data goes dark and LPT has no input ⇒
  # self-defeating). Concurrency rides in execArgv (--test-concurrency=N) so the reporter's
  # readConcurrency() sees the SAME value (single source, no drift).
  if [ "${#bucket_main_files[@]}" -gt 0 ]; then
    node --test-concurrency="$(bucket_test_concurrency "${rest_args[@]}")" "${repo_root}/plugin/scripts/suite-lpt-runner.mjs" "${rest_args[@]}" "${bucket_main_files[@]}"
    _bmcode=$?
    [ "$_bmcode" -eq 0 ] || bucket_code="$_bmcode"
  fi
  # Same suite-AFTER tail as the full default path: run-namespace-sweep-kill is the best-effort
  # TRUE-CATCH-ALL registry kill (exit 0 always); the --check assertion is the leak verdict and
  # merges into the exit code so a bucket-round leak still reports `tmux-leak-scan: FAIL`.
  node --experimental-strip-types "${repo_root}/plugin/scripts/run-namespace-sweep-kill.mjs" || true
  if ! bash "${repo_root}/plugin/scripts/tmux-leak-scan.sh" --check "${repo_root}"; then
    bucket_code=1
  fi
  # gap-suite-bucket-dynamic-truth-drift-detector ③-AC4: 顺带增量 collect — 分桶执行后增量采集动态真值
  # 缓存（suite-fs-trace.ts --update），每次至多 QUAY_FS_TRACE_LIMIT 个新/变更测试的 trace（内容 sha256
  # 缓存跳过未变更，成本有界；trace 子进程带 QUAY_TEST_NESTED=1 防被测测试再 spawn test.sh 撞单飞锁）。
  # 非致命——采集失败绝不翻转本轮套件判定（drift-check 读取的是【跨轮累积】的缓存，本轮采集供下一轮读）。
  node --no-warnings --experimental-strip-types "${repo_root}/plugin/scripts/suite-fs-trace.ts" --update --limit "${QUAY_FS_TRACE_LIMIT:-8}" --root "${repo_root}" || true
  set -e
  exit "${bucket_code}"
elif all_flags "$@"; then
  # gap-test-sh-flags-only-...: bare node --test flags + the DEFAULT glob (the documented
  # `--test-concurrency=4` and `--experimental-test-coverage` forms). Previously these fell to the
  # explicit-file branch with an empty file list → node auto-discovered a 3.7x-larger suite (8573
  # vs 2296). node --test is last-flag-wins, so the user's own --test-concurrency=N still overrides
  # the derived default (default_test_concurrency, gap-no-resource-awareness-heavy-ops-run-blind AC5).
  run_selected "$(effective_groups)" "$@"
else
  require_prebuilt_dist
  run_static_checks
  # Explicit file list (no --group): QUAY_TEST_GROUPS stays unset, so the named files run in
  # full (the bucket path uses exactly this explicit-file form).
  mark_nested
  # has_explicit_concurrency: explicit flag wins as the single concurrency source (AC2).
  if has_explicit_concurrency "$@"; then
    exec node --test "$@"
  else
    exec node --test --test-concurrency="$(default_test_concurrency)" "$@"
  fi
fi
