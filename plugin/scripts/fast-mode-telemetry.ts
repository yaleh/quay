// fast-mode-telemetry.ts — gap-fast-mode-no-telemetry: thin metering CLI for fast-mode (direct,
// non-workflow) execution. The ≤1-hour-per-task target is unmeasurable today because fast mode
// runs neither prepare-milestone.js nor execute-milestone.js, so A1b's `_emitStageEvent` call
// sites never fire. This module is the meter: three modes wired onto the EXISTING A1a schema.
//
// Byte-identical mirror: experiments/quay-perpetual-stream/scripts/fast-mode-telemetry.ts
// (symlink → ../../../plugin/scripts/fast-mode-telemetry.ts).
//
// THE HARD CONSTRAINT (task body): reuse the existing A1a `workflow-event-schema.mjs`
// (SCHEMA_VERSION, VALID_STAGES, VALID_OUTCOMES, validateEvent, emitEvent, parseEventStream,
// --emit-event CLI). Do NOT invent a second event format. Zero new schema logic lives here.
//
// STAGE-VOCABULARY DECISION (AC9):
//   EXTEND VALID_STAGES additively with a single "Fast" stage (fast-mode direct execution), and
//   VALID_OUTCOMES additively with "abandoned" (a task that never reached --task-end with a
//   terminal outcome). Purely additive — SCHEMA_VERSION stays "1" (M207 additive-growth
//   precedent; no re-write of existing events). NOT a map-onto-existing choice: mapping
//   fast-mode onto e.g. "Build"/"Gate" would pollute the workflow phase metrics this schema
//   also feeds. Start vs end is distinguished by the A1b `eventKind` extra field
//   ('start'/'end') — the same convention execute-milestone.js `_emitStageEvent` already uses —
//   NOT by separate stage values.
//
// FAIL-CLOSED DIVERGENCE from A1a's --emit-event CLI: A1a is fire-and-forget (exit 0 even on
// validation failure) because a workflow must not crash on observability. This CLI instead exits
// nonzero on bad input / failed writes — a meter that silently drops is the exact defect this
// task exists to fix ("the 1-task/hour target has no meter").
//
// Run:
//   node --experimental-strip-types fast-mode-telemetry.ts --task-start --taskId <id> [--root <dir>]
//   node --experimental-strip-types fast-mode-telemetry.ts --task-end --taskId <id> --runId <r> --outcome <done|needs-human|abandoned|deferred> [--fanInCommit <sha>] [--root <dir>]  (--fanInCommit overrides the auto-looked-up fan-in commit sha)
//   node --experimental-strip-types fast-mode-telemetry.ts --report [--since <iso>] [--json] [--root <dir>]   (PURE READ)
//   node --experimental-strip-types fast-mode-telemetry.ts --snapshot [--since <iso>] [--json] [--root <dir>] (explicit persist)
//   node --experimental-strip-types fast-mode-telemetry.ts --reconcile [--json] [--root <dir>] (close in-flight records whose executor is observably gone)
//
// RECONCILE (gap-a-crash-leaves-phantom-in-flight-tasks-and-the-one-signal-that-fires-is-
// documented-backwards): a crash kills the executor and `--task-end` never comes — the record sits
// in `inProgress` forever (phantom), and the ONLY signal that eventually fires about it (OVER90,
// 90-minute budget) is indistinguishable from a genuinely slow task. `--reconcile` closes an
// in-flight record ONLY when the executor is OBSERVABLY gone (branch merged / worktree gone /
// process gone — never age), writing an end event (outcome "abandoned" + reconcileReason) so it
// leaves `inProgress`; records whose executor is still present are KEPT (fail-closed). The report
// routes reconcile-closed pairs to `reconciled[]` (never `tasks[]`) so they cannot pollute
// throughput, and marks backfilled starts (`startedAtMs` later than the task's first known commit)
// `startedAtMsUnreliable`, excluded from the throughput numerator and denominator (AC7).
//
// RECONCILE-COMPLIANCE PRODUCT (gap-reconcile-step-skipped-no-compliance-product, C17): the A13
// rule "stale_brackets > 0 ⇒ run --reconcile" previously had no record-observable product separating
// 守 from 不守 — a tick that observed stale_brackets > 0 and skipped --reconcile left no trace
// (04:01 incident: realConcurrency=8 residual occupancy written, --reconcile never run). `--reconcile`
// now records each INVOCATION timestamp (`.workflow-events/reconcile-invocations.jsonl`, appended
// before any bracket close so even a zero-close run leaves a record), and the pure-read slot views
// (`--slot-status` reconcile_compliant / `--slots` reconcileCompliant) compare stale_brackets > 0
// against the last invocation time within RECONCILE_COMPLIANCE_WINDOW_MS — stale exists but no recent
// reconcile ⇒ non-compliant (the outer tick reads this and drives "inner 未对账").
//
// BLOCKED-WAIT METRICS (gap-no-explicit-blocked-signal-from-inner-layer, AC7): --report/--snapshot
// also aggregate blocked-wait periods. The inner layer's inner-blocked-signal.ts --clear emits a
// `Fast`-stage event with eventKind "blocked" (timing.startedAtMs = block since, endedAtMs = clear
// time); aggregate() pulls those out before task pairing and reports `blocked[]` plus
// totalBlockedMs (cumulative dead time) and longestBlockedMs (single longest wait) — the dead-time
// number that "does not exist today". SCHEMA_VERSION stays "1".
//
// THROUGHPUT SEMANTICS (gap-tasksperhour-measures-mean-duration-not-throughput, AC1-AC5):
// `tasksPerHour` used to be `count*60/totalMinutes` ≡ `60/mean` — a per-task SPEED metric that
// penalizes concurrency (two 60-min tasks finishing in the same wall-clock hour reported 1.0, not
// the real 2.0). It is now `count / windowHours` where windowHours is wall-clock: windowStart =
// `--since` (AC2) or the earliest startedAtMs; windowEnd = max(latest endedAtMs, now) — the live
// CLI report passes now = Date.now() (window extends to the present), a historical analysis omits
// it (window ends at the latest endedAtMs). The report also carries windowStart/windowEnd/windowHours
// (AC3) so any consumer can see which span a rate covers. The OLD definition is kept RENAMED as
// `serialEquivalentPerHour` with an explicit "unrelated to concurrency" annotation (AC5); it is a
// deterministic transform of meanMinutes.
//
// HALT-TIME DENOMINATOR FIX (gap-tasksperhour-counts-halted-time-as-slow-work, AC1-AC8): the
// throughput denominator is wall-clock window hours, so a `.halt` pause freezes the numerator while
// the denominator keeps growing — a deliberate stop reads identically to working slowly, and the
// pause §0d uses for cross-project resource arbitration becomes a throughput penalty that rewards
// picking light tasks. The fix subtracts RECORDED halt intervals from the denominator. The numerator
// (completed-task count) is UNCHANGED and never weighted by task size (AC6) — "修的是仪器，不是去挑任务".
//
// DATA SOURCE (AC1): the authoritative source is an append-only halt event log at
// <root>/.workflow-events/halt-events.jsonl, written by this CLI's `--halt-start` / `--halt-end`
// subcommands (the actor that places/removes the `.halt` sentinel calls them). The `.halt` GIT
// HISTORY was measured and rejected: this task's own halt shows the file content self-reporting
// placement at 09:33:12Z while the commit landed at 09:55:08Z (22 min late), and the removal at
// 10:32Z was not yet committed at measurement time — git-history intervals are systematically SHORT
// and may miss the removal entirely. Do NOT default to git history as authoritative.
//
// CONSERVATIVE MISSED-RECORD SEMANTICS: only CLOSED intervals (a `start` followed by an `end`)
// subtract anything. A `start` with no matching `end` (halt still active OR its end line lost) and an
// `end` with no preceding `start` subtract NOTHING — the window keeps that halt time, degrading to
// the pre-fix behavior. This can only UNDERSTATE throughput, never overstate it ("漏写 ⇒ 偏保守").
//
// REPORT SURFACE (AC2): both windowHours (already reduced) and haltedHours (the subtracted amount)
// appear in the report, plus the halted[] intervals. windowStart/windowEnd are already there, so a
// reader can recompute elapsed = windowEnd - windowStart and verify elapsed - windowHours ==
// haltedHours independently.
//
// Storage: raw events append to <root>/.workflow-events/<runId>.jsonl (gitignored). The committed
// roll-up under <root>/milestones/fast-mode-telemetry/<YYYY-MM-DD>.json is written ONLY by the
// explicit --snapshot subcommand (task end / Land / day-end moments). --report is PURE READ — it
// must never write a file, so an observation poll (outer Monitor, every 60s) cannot dirty the
// working tree and deadlock restart-readiness-check.sh. The roll-up is the only persistent
// per-task-duration history, so it stays git-tracked (gap-telemetry-report-writes-and-deadlocks-readiness).

import fs from "node:fs";
import { repoRoot } from "./repo-root.ts";
import { acquireCoreSrc } from "./core-src-import.ts";
// The SINGLE resolver of "where do THIS workspace's task worktrees live" (loop.worktree_root from
// .quay/config.yml, falling back to the <parent-of-root>/quay-worktrees convention). Shared with the
// Core serve path — packages/quay/src/observation.ts — so the read side can never drift from the
// write side again (gap-observation-hardcodes-quay-worktrees-ignoring-config-worktree-root).
// ⛔ Acquired layout-independently (core-src-import.ts): this file is reached by `quay driver`'s own
// kernel import graph (driver-runtime.ts → driver-filters.ts → concurrent-batch-scheduler.ts → here),
// and a bare `../../packages/quay/src/…` literal dies in the staged `packages/quay/plugin/` copy.
const { resolveWorktreeNamespace } = await acquireCoreSrc(
  () => import("../../packages/quay/src/core/worktree-namespace.ts"),
  "core/worktree-namespace.ts",
);
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
// getArgValue now lives in gate-script-base.ts as `flagValue` (it was one of the byte-identical
// copies of the indexOf+next-arg idiom in plugin/scripts; .quay/routine-findings.jsonl finding
// `arg-parsing-helper-family`, routine `semantic-dedup-scan`).
import { isDirectEntry, flagValue } from "./gate-script-base.ts";
// The ONE regex-literal escaper (kernel leaf via the plugin shim). This file used to inline the body
// with the receiver spelled `String(s)` instead of `s` — which is exactly why the previous sweep's
// `s.replace(` byte needle could not see it (finding `escaperegexp-sweep-missed-two`, routine
// `semantic-dedup-scan`; see packages/quay/test/kernel-regex-escape.test.mjs ④).
import { escapeRegExp } from "./regex-escape.ts";
// The median — the ONE definition and its empty policy (routine `semantic-dedup-scan`, finding
// `median-empty-policy-diverged`). This file's local copy answered `0` for an empty sample, which is
// indistinguishable from a measured median of 0; the shared leaf answers `null`, and the one call
// site below keeps its `0` deliberately and VISIBLY (`?? 0`).
import { median } from "./median.ts";
// Start/end classification — the ONE definition, in Core, shared with the web read path
// (packages/quay/src/observation.ts). This file used to carry a byte-identical local copy and
// observation.ts carried the other one, each documented as a deliberate mirror of the other and
// neither pinned by a test naming it (gap-routine-semantic-dedup-scan-is-start-end-like-cross-surface,
// routine `semantic-dedup-scan`). ⛔ Acquired via acquireCoreSrc, NOT a bare `../../packages/...`
// literal: this module is in `quay driver`'s kernel import graph (driver-runtime.ts →
// driver-filters.ts → concurrent-batch-scheduler.ts → here), and the literal dies in the staged
// `packages/quay/plugin/` copy that `build-plugin-dist.mjs` compiles from.
const { isStartLike, isEndLike } = await acquireCoreSrc(
  () => import("../../packages/quay/src/kernel/start-end-like.ts"),
  "kernel/start-end-like.ts",
);
import {
  SCHEMA_VERSION,
  VALID_STAGES,
  VALID_OUTCOMES,
  IMPL_COMPLETE_EVENT_KIND,
  validateEvent,
  emitEvent,
  parseEventStream,
} from "./workflow-event-schema.mjs";

// ── Constants ──────────────────────────────────────────────────────────────────────────────────────────

/** Fast-mode's single stage value (added additively to VALID_STAGES; see header decision). */
export const FAST_MODE_STAGE = "Fast";
/** agentLabel carried by fast-mode events. */
export const FAST_MODE_AGENT_LABEL = "fast-mode";

// ── Repo-root detection ──────────────────────────────────────────────────────────────────────────────


/**
 * Best-effort current commit for provenance; null when not a git repo (fail-soft).
 * @param {string} root
 * @returns {string | null}
 */
export function getBaseCommit(root) {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
      encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

// ── Reconcile observable probes ───────────────────────────────────────────────────────────────────────
// `--reconcile` closes an in-flight record ONLY when the executor is OBSERVABLY gone (gap-a-crash-
// leaves-phantom-in-flight-tasks...). The criteria are structural facts — a merged branch, an absent
// worktree, an absent process — NEVER wall-clock age (age alone is exactly the "phantom vs genuinely
// slow" confusion this feature exists to fix). Fail-closed toward KEEP: any positive presence signal
// (process alive, worktree checked out) keeps the record in `inProgress` (AC3 negative control).

/**
 * Best-effort check for a live process whose command line references the runId. Linux `/proc`
 * scan; any failure → false (never a positive "alive" signal from an unavailable source).
 *
 * Matches only the runId's DISTINCTIVE TAIL (`<ts>-<rand>`, the last two dash-segments), NOT the
 * full runId: a runId embeds the taskId, and the taskId can appear in any diagnostic command's
 * cmdline (the `pgrep -f` self-match trap CLAUDE.md documents) — that would falsely keep a phantom.
 * The random tail is unique to the run and appears only in a process that was actually passed the
 * runId. The fast-mode executor's cmdline does NOT normally carry the runId, so this is a weak KEEP
 * signal by design — the worktree/branch checks carry the close/keep weight.
 * @param {string} runId
 * @returns {boolean}
 */
export function processAlive(runId) {
  return processAliveInCmdlines(snapshotProcCmdlines(), runId);
}

/**
 * The runId "needle" `processAlive` scans for — the last two `-`-joined segments of the runId (the
 * dispatch-timestamp + random-suffix tail), which is what a live executor's cmdline actually carries.
 * Null when the runId is too short to be a reliable signal (matches `processAlive`'s guards).
 * @param {string} runId
 * @returns {string|null}
 */
function processAliveNeedle(runId) {
  if (!runId || String(runId).length < 4) return null;
  const parts = String(runId).split("-");
  const needle = parts.length >= 2 ? parts.slice(-2).join("-") : String(runId);
  return needle.length < 4 ? null : needle;
}

/**
 * Snapshot every live process's cmdline in ONE `/proc` pass. Split out of `processAlive` so a
 * multi-bracket scan (the reverse-direction closed-bracket detector) can share one snapshot instead
 * of re-scanning /proc per bracket (gap-fast-mode-telemetry-hangs-on-verification-round-growth:
 * ~380 closed brackets × a full /proc scan ≈ 10s). Best-effort: a per-pid read failure is skipped;
 * /proc unavailable (non-Linux, sandbox) → [] (never a positive signal from an unavailable source).
 * @returns {string[]}
 */
function snapshotProcCmdlines() {
  const cmdlines = [];
  try {
    const procs = fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d));
    for (const pid of procs) {
      try {
        cmdlines.push(fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " "));
      } catch (_) { /* pid exited mid-scan; skip */ }
    }
  } catch (_) { /* /proc unavailable (non-Linux, sandbox) → no positive signal */ }
  return cmdlines;
}

/**
 * Whether any cmdline in a pre-captured `/proc` snapshot carries the runId needle. Pure over the
 * injected snapshot (tests inject deterministic payloads). Absent needle ⇒ false.
 * @param {string[]} cmdlines
 * @param {string} runId
 * @returns {boolean}
 */
function processAliveInCmdlines(cmdlines, runId) {
  const needle = processAliveNeedle(runId);
  if (needle == null) return false;
  for (const cmd of cmdlines) {
    if (cmd.includes(needle)) return true;
  }
  return false;
}

// ── Subagent-transcript liveness (gap-reconcile-processalive-blind-spot-brief-phase-false-close) ──────
// `processAlive(runId)` has a structural blind spot: an impl subagent is dispatched by the Agent tool,
// and its process cmdline does NOT carry the runId (the runId is a telemetry identifier, not a process
// identifier). In the BRIEF phase — subagent dispatched, its worktree not yet forked — neither
// `processAlive` nor `worktreeExists` sees it, so the old four-level probe fell through to
// `worktree-gone-and-no-process` and false-closed a LIVE bracket (2026-08-18 13:1xZ: closure-skips-
// task-end + git-history-counts-stale, both impl agents still active). The subagent IS observably
// alive via its transcript file (`<session>/subagents/agent-*.jsonl` — the same source
// cap-counts-subagents-check.ts 判据2 reads): the spawn record's prompt names `tasks/<taskId>.md` and
// `quay-worktrees/<taskId>`. A transcript written within the recency window whose content names the
// task ⇒ a live impl subagent ⇒ KEEP.

/** Subagent transcript filename pattern (`agent-<id>.jsonl`; same as cap-counts-subagents-check.ts). */
export const SUBAGENT_TRANSCRIPT_RE = /^agent-.+\.jsonl$/;

/** Recency window for a live subagent transcript. Mirrors the reconcile-compliance proximity window
 *  (RECONCILE_COMPLIANCE_WINDOW_MS — one inner tick) and stays well under OVER90 (90 min), so a
 *  crashed subagent's bracket lingers at most this long before --reconcile closes it. */
export const TRANSCRIPT_LIVENESS_WINDOW_MS = 30 * 60 * 1000;

/**
 * Claude Code's project-dir slug for a repo root: every `/` → `-` (e.g. `/home/yale/work/quay` →
 * `-home-yale-work-quay`). The on-disk convention fan-in-ff-merge.sh:170 uses for
 * `$HOME/.claude/projects/<slug>/`.
 * @param {string} root
 * @returns {string}
 */
export function claudeProjectsSlug(root) {
  return String(root).replace(/\//g, "-");
}

/**
 * Whether a live impl subagent transcript names this taskId. Scans each session's
 * `subagents/agent-*.jsonl` under the project dir (slug) for a transcript written within `windowMs`
 * whose content references the task's file path (`tasks/<taskId>.md`) or worktree path
 * (`quay-worktrees/<taskId>`). A brief-phase subagent (dispatched, no worktree yet) is observably
 * alive ONLY through this transcript — its process cmdline carries no runId and its cwd is the main
 * checkout. Fail-closed toward FALSE (never a positive "alive" from an unavailable source): any fs
 * error / missing dir / stale transcript ⇒ false.
 * @param {string} root — the repo root (derives the project-dir slug)
 * @param {string} taskId
 * @param {object} [opts]
 * @param {string|null} [opts.projectsDir] — Claude Code projects dir. Default `$HOME/.claude/projects`
 *   (tests inject a temp HOME/projectsDir so the scan never touches the real corpus).
 * @param {number} [opts.nowMs] — default Date.now()
 * @param {number} [opts.windowMs] — default TRANSCRIPT_LIVENESS_WINDOW_MS
 * @returns {boolean}
 */
export function subagentTranscriptAlive(root, taskId, { projectsDir = null, nowMs = Date.now(), windowMs = TRANSCRIPT_LIVENESS_WINDOW_MS } = {}) {
  if (!root || !taskId) return false;
  let projDir;
  try {
    const base = projectsDir ?? path.join(os.homedir(), ".claude", "projects");
    projDir = path.join(base, claudeProjectsSlug(root));
  } catch (_) {
    return false;
  }
  let sessions;
  try {
    sessions = fs.readdirSync(projDir, { withFileTypes: true });
  } catch (_) {
    return false; // no project dir — no positive signal
  }
  const needleFile = `tasks/${taskId}.md`;
  // The task's worktree path, from THIS workspace's resolved namespace (gap-observation-hardcodes-quay-
  // worktrees-ignoring-config-worktree-root). Matched in EITHER form — the absolute path as the
  // dispatch prompt / tool calls spell it, and the `<namespace-segment>/<taskId>` suffix the historical
  // needle used — so the match is a strict SUPERSET of the old behavior (a transcript that named the
  // worktree under the old literal keeps being recognized; a sibling project's identically-named
  // namespace no longer is).
  const needleWorktrees = [];
  try {
    const namespaceDir = resolveWorktreeNamespace(root).dir;
    needleWorktrees.push(`${namespaceDir}/${taskId}`);
    needleWorktrees.push(`${path.basename(namespaceDir)}/${taskId}`);
  } catch (_) {
    // resolution is total by contract; if it ever threw, the task-file needle alone still applies
  }
  const cutoff = nowMs - windowMs;
  for (const sess of sessions) {
    if (!sess || !sess.isDirectory()) continue;
    const subDir = path.join(projDir, sess.name, "subagents");
    let files;
    try {
      files = fs.readdirSync(subDir);
    } catch (_) {
      continue; // no subagents dir for this session
    }
    for (const f of files) {
      if (!SUBAGENT_TRANSCRIPT_RE.test(f)) continue;
      const fp = path.join(subDir, f);
      let mtimeMs;
      try {
        mtimeMs = fs.statSync(fp).mtimeMs;
      } catch (_) {
        continue;
      }
      if (!Number.isFinite(mtimeMs) || mtimeMs < cutoff) continue;
      if (transcriptReferencesTask(fp, needleFile, needleWorktrees)) return true;
    }
  }
  return false;
}

/**
 * Whether a transcript file's leading bytes reference the task (its task-file path or worktree path).
 * Reads only a bounded prefix — the spawn record's prompt (which names both paths) is the first line,
 * so 64 KiB is ample. Any read error ⇒ false.
 * @param {string} fp
 * @param {string} needleFile — `tasks/<taskId>.md`
 * @param {string[]} needleWorktrees — the task's worktree path(s): the absolute form under THIS
 *   workspace's resolved namespace, and its `<namespace-segment>/<taskId>` suffix.
 * @returns {boolean}
 */
function transcriptReferencesTask(fp, needleFile, needleWorktrees) {
  let text;
  try {
    const fd = fs.openSync(fp, "r");
    try {
      const buf = Buffer.alloc(64 * 1024);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      text = buf.subarray(0, n).toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch (_) {
    return false;
  }
  return text.includes(needleFile) || needleWorktrees.some((n) => text.includes(n));
}

/**
 * Whether the fast-mode branch `task/<taskId>` exists AND is merged into HEAD. A merged branch is
 * the strongest "executor is done" observable: the task's work landed, so nothing is still building
 * it. A missing branch is NOT merged (returns false) — absence of a branch is not itself evidence.
 * @param {string} root
 * @param {string} taskId
 * @returns {boolean}
 */
export function isBranchMerged(root, taskId) {
  const branch = `task/${taskId}`;
  try {
    execFileSync("git", ["-C", root, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], {
      stdio: "ignore", timeout: 5_000,
    });
    execFileSync("git", ["-C", root, "merge-base", "--is-ancestor", branch, "HEAD"], {
      stdio: "ignore", timeout: 5_000,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Does ONE presented name BIND to `taskId`?
 *   exact    the name IS the task id;
 *   suffix   the name is the task id followed by the `-` BOUNDARY and a slug — the worker's natural
 *            `task/<ID>-<slug>` naming (gap-worktree-branch-task-id-slug-suffix-unmatched). The
 *            boundary is what keeps `MU-020-foo` from binding `MU-02`: a shared character prefix is
 *            not a task-id boundary.
 * `taskIdSet` GROUNDS the suffix arm, with three distinct states (hard rule 3b — they must not wear
 * each other's face):
 *   omitted (null/undefined)  the pure shape question — "is this the `<taskId>-<slug>` form?" — asked
 *                             by callers with no store at hand. The boundary match stands alone.
 *   supplied, non-empty       the name must resolve BACK to `taskId` under `resolveTaskName`, so an
 *                             ambiguous name (`MU-02-foo-bar` against both `MU-02` and `MU-02-foo`) is
 *                             claimed by nobody instead of by both, and a name that binds EXACTLY to
 *                             another id (`MU-02-foo`) is not that other task's here.
 *   supplied, empty           the store was read and holds nothing to ground against ⇒ the suffix arm
 *                             contributes NOTHING (exact equality is the whole judgment), the same
 *                             fail-closed rule the truncation arm follows.
 * Pure.
 * @param {string|null|undefined} name
 * @param {string} taskId
 * @param {Set<string>|null|undefined} [taskIdSet]
 * @returns {boolean}
 */
function nameBindsTask(name, taskId, taskIdSet = null) {
  if (!name || !taskId) return false;
  if (name === taskId) return true;
  if (!name.startsWith(`${taskId}-`)) return false;
  if (taskIdSet == null) return true;
  if (taskIdSet.size === 0) return false;
  return resolveTaskName(name, taskIdSet).taskId === taskId;
}

/**
 * Shape-aware worktree→task match — the SINGLE judgment source for "is this worktree the task's?"
 * (gap-task-branch-prefix-assumption-scattered-read-sites-orphan-enumeration-blind). A worktree
 * matches `taskId` when EITHER its path basename OR its branch ref (with the `refs/heads/` namespace
 * and an optional `task/` prefix stripped) binds to `taskId` — either EXACTLY, or as the slug-suffixed
 * form `<taskId>-<slug>` (gap-worktree-branch-task-id-slug-suffix-unmatched: a worker's natural
 * `git worktree add -b task/<ID>-<slug>` presents a name LONGER than the id, which neither exact
 * equality nor the truncation arm's direction can see). A detached-HEAD worktree (branch null)
 * matches only by path basename. `taskIdSet`, when supplied, grounds the suffix arm (an AMBIGUOUS
 * name is claimed by no task — see `nameBindsTask`). Pure — the caller supplies the worktree record
 * (from listWorktrees), so tests inject deterministic facts without faking git.
 * @param {{path?:string|null, branch?:string|null}} worktree
 * @param {string} taskId
 * @param {Set<string>|null} [taskIdSet] — grounding for the suffix arm
 * @returns {boolean}
 */
export function worktreeMatchesTask(worktree, taskId, taskIdSet = null) {
  if (!worktree || !taskId) return false;
  if (nameBindsTask(worktree.path ? path.basename(worktree.path) : null, taskId, taskIdSet)) return true;
  if (!worktree.branch) return false;
  let short = worktree.branch.startsWith("refs/heads/") ? worktree.branch.slice("refs/heads/".length) : worktree.branch;
  if (short.startsWith("task/")) short = short.slice("task/".length);
  return nameBindsTask(short, taskId, taskIdSet);
}

/**
 * The task-shaped NAMES a worktree presents — the same two slots `worktreeMatchesTask` compares:
 * first the path basename, then the branch ref with the `refs/heads/` namespace and an optional
 * `task/` prefix stripped. A detached-HEAD worktree (branch null) presents only its basename.
 * Deduped, order-preserving. Pure.
 * @param {{path?:string|null, branch?:string|null}} worktree
 * @returns {string[]}
 */
export function worktreeNames(worktree) {
  if (!worktree) return [];
  const names = [];
  const base = worktree.path ? path.basename(worktree.path) : null;
  if (base) names.push(base);
  if (worktree.branch) {
    let short = worktree.branch.startsWith("refs/heads/") ? worktree.branch.slice("refs/heads/".length) : worktree.branch;
    if (short.startsWith("task/")) short = short.slice("task/".length);
    if (short && !names.includes(short)) names.push(short);
  }
  return names;
}

/**
 * Bind ONE presented worktree name to a REAL task id.
 *
 * Five verdicts, pairwise distinct (hard rule 3b — `ungrounded` must not wear `unmatched`'s face, and
 * neither may wear `exact`'s):
 *   `exact`      the name IS a real task id.
 *   `prefix`     the name is a PROPER PREFIX of exactly ONE real task id — the truncation shape
 *                (gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption). Uniqueness is
 *                what makes the inference safe; an AMBIGUOUS prefix (≥2 candidates) resolves to
 *                nothing and is reported as `unmatched`, never guessed.
 *   `suffix`     the name is exactly ONE real task id followed by the `-` boundary and a slug — the
 *                natural `task/<ID>-<slug>` worker naming (gap-worktree-branch-task-id-slug-suffix-
 *                unmatched, the direction the `prefix` arm structurally cannot see). Same uniqueness
 *                rule: two or more candidate ids ⇒ `unmatched`.
 *   `unmatched`  grounded (a non-empty task-id set was supplied) and nothing bound.
 *   `ungrounded` no task-id set to ground against (empty/absent task store) — reporting `unmatched`
 *                here would be a fabricated diagnosis (hard rule 6: 缺值 = 未查).
 * Priority: `exact` > `prefix` > `suffix` (a name that both truncates one id and slug-extends another
 * is not a real shape; the ordering is fixed here so no caller re-derives it).
 * Pure; `taskIdSet` injected (`listTaskIds` / `allTasks.keys()` in production).
 * @param {string|null|undefined} name
 * @param {Set<string>} taskIdSet
 * @returns {{taskId:string|null, match:"exact"|"prefix"|"suffix"|"unmatched"|"ungrounded"}}
 */
export function resolveTaskName(name, taskIdSet) {
  if (!name || !taskIdSet || taskIdSet.size === 0) return { taskId: null, match: "ungrounded" };
  if (taskIdSet.has(name)) return { taskId: name, match: "exact" };
  const candidates = [];
  for (const t of taskIdSet) if (t !== name && t.startsWith(name)) candidates.push(t);
  if (candidates.length === 1) return { taskId: candidates[0], match: "prefix" };
  // An ambiguous PREFIX and a suffix candidate can coexist in principle; the ambiguity is the
  // stronger fact (≥2 ids already claim the name), so it resolves to nothing rather than falling
  // through to the other direction.
  if (candidates.length > 1) return { taskId: null, match: "unmatched" };
  const suffixCandidates = [];
  for (const t of taskIdSet) if (t !== name && name.startsWith(`${t}-`)) suffixCandidates.push(t);
  if (suffixCandidates.length === 1) return { taskId: suffixCandidates[0], match: "suffix" };
  return { taskId: null, match: "unmatched" };
}

/**
 * Resolve a WORKTREE's presented name(s) to a real task id — the answer `worktreeMatchesTask` cannot
 * give when the name is off by a suffix.
 *
 * WHY THIS EXISTS (measured 2026-09-15): a worktree created as
 * `…/quay-worktrees/gap-worker-driver-counts-transient-rate-limit` on branch
 * `task/gap-worker-driver-counts-transient-rate-limit` for the task
 * `…-as-fast-death-and-parks-task-needs-human` matched NOTHING under exact equality. Both consumers
 * that read the name as the task id then went silently wrong — the leftover-worktree exemption in
 * `ready-pool-check.notYetFlipped` never fired (task trapped out of the pool 30+ h with zero signal)
 * and `worker-driver.reclaimSupersededWorktrees` reported `unreadable` (a wrong string queried
 * against the real store). Root cause of the truncation itself is NOT assumed here; this binds what
 * the name CAN be bound to and reports the rest.
 *
 * EXACT wins over PREFIX wins over SUFFIX across all presented names (three passes, `worktreeNames`
 * order within each): a worktree whose basename merely prefixes some task must not shadow its own
 * `task/<id>` branch, and a basename that slug-extends one id must not shadow a branch naming
 * another.
 * Returns `{ taskId: null, name, match: "ungrounded" }` when there is no task-id set to ground
 * against — the exact-equality arm is the CALLER's to keep in that case (hard rule 3b: an unreadable
 * store must not silently widen into a diagnosis).
 * @param {{path?:string|null, branch?:string|null}} worktree
 * @param {Set<string>} taskIdSet
 * @returns {{taskId:string|null, name:string|null, match:"exact"|"prefix"|"suffix"|"unmatched"|"ungrounded"}}
 */
export function resolveWorktreeTaskId(worktree, taskIdSet) {
  const names = worktreeNames(worktree);
  if (!taskIdSet || taskIdSet.size === 0) return { taskId: null, name: names[0] ?? null, match: "ungrounded" };
  for (const name of names) if (taskIdSet.has(name)) return { taskId: name, name, match: "exact" };
  for (const name of names) {
    const { taskId, match } = resolveTaskName(name, taskIdSet);
    if (match === "prefix") return { taskId, name, match };
  }
  for (const name of names) {
    const { taskId, match } = resolveTaskName(name, taskIdSet);
    if (match === "suffix") return { taskId, name, match };
  }
  return { taskId: null, name: names[0] ?? null, match: "unmatched" };
}

/**
 * Whether the task `<taskId>` is checked out in an open worktree (shape-aware via
 * `worktreeMatchesTask`; an open worktree is a positive "executor may be mid-flight" signal — the
 * record is kept). Any git failure → false (listWorktrees is fail-soft).
 *
 * The exact-equality arm is ALWAYS evaluated (it is the whole judgment when the store is unreadable);
 * the off-by-a-name arms are added on top, grounded against the real task-id set — truncation
 * (gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption) and slug-suffix
 * (gap-worktree-branch-task-id-slug-suffix-unmatched). Without them a worktree whose name is off by a
 * suffix in EITHER direction is invisible and the callers read "no executor" while one is mid-flight.
 * `listTaskIds` is fail-soft ([] ⇒ ungrounded ⇒ the off-name arms fall back to their boundary form).
 */
export function worktreeExists(root, taskId) {
  const taskIdSet = new Set(listTaskIds(root));
  return listWorktrees(root).some((wt) => worktreeMatchesTask(wt, taskId, taskIdSet) || resolveWorktreeTaskId(wt, taskIdSet).taskId === taskId);
}

/**
 * AC2 carrier — the `mismatched-worktree-name` diagnostic records for a worktree listing.
 *
 * A worktree is IN SCOPE when it presents itself as a task worktree BY CONVENTION — it sits under
 * this workspace's worktree namespace (`isQuayWorktree`) or checks out a `task/<name>` branch — and
 * its name binds to no real task id (`unmatched`). A worktree outside that convention (the main
 * checkout, an analysis worktree under `.claude/worktrees/`, a `/tmp` fixture, a `develop` ref) is
 * NOT flagged: "is not a task worktree" is a different fact from "is a task worktree whose name is
 * wrong", and conflating them would bury the real signal in noise.
 *
 * Returns `{ evaluated, records }` rather than a bare array: `evaluated: false` (no task-id set to
 * ground against) is the "could not tell" state and must stay distinguishable from `evaluated: true`
 * with `records: []` ("checked, all names bind") — a bare `[]` makes an unreadable store look like a
 * clean bill of health (hard rule 3b).
 * Pure; `worktrees`, `taskIdSet` and `isQuayWorktree` are injected.
 * @param {Array<{path:string|null, branch:string|null}>} worktrees
 * @param {Set<string>} taskIdSet
 * @param {{isQuayWorktree?: ((worktreePath: string) => boolean) | null}} [opts] — namespace filter;
 *   omitted ⇒ no namespace constraint (every path passes, the `task/*`-branch convention still applies)
 * @returns {{evaluated:boolean, records:Array<{type:string, name:string|null, path:string|null, branch:string|null}>}}
 */
export function mismatchedWorktreeNames(worktrees, taskIdSet, opts = {}) {
  const records = [];
  if (!taskIdSet || taskIdSet.size === 0) return { evaluated: false, records };
  const isQuayWorktree = typeof opts.isQuayWorktree === "function" ? opts.isQuayWorktree : null;
  for (const wt of worktrees ?? []) {
    if (!wt || !wt.path) continue;
    const names = worktreeNames(wt);
    if (names.length === 0) continue;
    const byConvention = (isQuayWorktree ? isQuayWorktree(wt.path) : true) || taskIdFromBranch(wt.branch) != null;
    if (!byConvention) continue;
    const { name, match } = resolveWorktreeTaskId(wt, taskIdSet);
    if (match !== "unmatched") continue;
    records.push({ type: "mismatched-worktree-name", name, path: wt.path, branch: wt.branch ?? null });
  }
  return { evaluated: true, records };
}

/**
 * Parse `git worktree list --porcelain` output into `[{ path, branch }]`. Pure — the caller injects
 * the raw text, so tests need no git subprocess. `branch` is the `refs/heads/...` ref or null for a
 * detached-HEAD worktree.
 * @param {string} text
 * @returns {Array<{path:string, branch:string|null}>}
 */
export function parseWorktreePorcelain(text) {
  const worktrees = [];
  let cur = null;
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("worktree ")) {
      cur = { path: line.slice("worktree ".length), branch: null };
      worktrees.push(cur);
    } else if (line.startsWith("branch ") && cur) {
      cur.branch = line.slice("branch ".length);
    }
  }
  return worktrees;
}

/**
 * Enumerate ALL open worktrees (`git worktree list --porcelain`): `[{ path, branch }]`. `branch` is
 * the `refs/heads/...` ref or null for a detached-HEAD worktree. Any git failure → [] (fail-soft:
 * an unreadable worktree list must not fabricate leaks).
 * @param {string} root
 * @returns {Array<{path:string, branch:string|null}>}
 */
export function listWorktrees(root) {
  try {
    // ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): the
    // `worktree <path>` line is split into a PATH that downstream consumers match against task ids
    // and container paths (worktreeMatchesTask, slot-refill, ready-pool-check, concurrent-batch-
    // scheduler, the leak detector). git C-quotes non-ASCII pathnames by default.
    const out = execFileSync("git", ["-C", root, "-c", "core.quotepath=false", "worktree", "list", "--porcelain"], {
      encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"],
    });
    return parseWorktreePorcelain(out);
  } catch {
    return [];
  }
}

/**
 * Real task ids from the working-tree task store (`tasks/*.md`, `.md` stripped). Fail-soft: an
 * unreadable store ⇒ [] (absence of grounding, ⛔ never a fabricated task id — hard rule 3b).
 * @param {string} root
 * @returns {string[]}
 */
export function listTaskIds(root) {
  try {
    return fs.readdirSync(path.join(root, "tasks"))
      .filter((f) => f.endsWith(".md"))
      .map((f) => f.slice(0, -".md".length));
  } catch {
    return [];
  }
}

/**
 * The taskId carried by a `task/<id>` branch (accepts both `task/<id>` and the full
 * `refs/heads/task/<id>` ref form). Returns null for any other branch — a non-task worktree
 * (integration / feat / milestone / detached) is never a task-worktree leak.
 * @param {string|null|undefined} branch
 * @returns {string|null}
 */
export function taskIdFromBranch(branch) {
  const m = /^(?:refs\/heads\/)?task\/(.+)$/.exec(branch ?? "");
  return m ? m[1] : null;
}

/**
 * Shape-aware "which task does this BRANCH REF belong to" — the ref-space twin of
 * `taskIdFromWorktree` (which resolves in worktree space). Returns the taskId when:
 *   (a) the ref is `task/<id>` (the naming convention — accepted even if absent from the store);
 *   (b) the ref's short name IS a real task id (the bare-`<id>` branch a worker's free
 *       `git worktree add` produces — the very blindness this task exists to close).
 * Any other ref (`develop`/`author`/`master`, `feat/*`, `verify-round-*`) yields null: grounding
 * (b) against the REAL task-id set is what makes widening the read safe — a widened ref scan with
 * no grounding would misread every local branch as a task branch.
 * Pure; `taskIdSet` injected (listTaskIds in production).
 * @param {string|null|undefined} branch — `task/<id>`, `refs/heads/<name>`, or a short name
 * @param {Set<string>} taskIdSet
 * @returns {string|null}
 */
export function taskIdFromBranchRef(branch, taskIdSet) {
  const prefixed = taskIdFromBranch(branch);
  if (prefixed != null) return prefixed;
  if (!branch) return null;
  const short = branch.startsWith("refs/heads/") ? branch.slice("refs/heads/".length) : branch;
  if (short && taskIdSet && taskIdSet.has(short)) return short;
  return null;
}

/**
 * Shape-aware "which task does this worktree belong to" — the enumeration half of
 * `worktreeMatchesTask` (gap-task-branch-prefix-assumption-scattered-read-sites-orphan-enumeration-
 * blind). Returns the taskId when the worktree is a task worktree:
 *   (a) its branch resolves via `taskIdFromBranchRef` (`task/<id>`, or a bare-`<id>` ref grounded
 *       against the real task-id set);
 *   (b) its path basename is a REAL task id (a bare-`<id>` or detached-HEAD worktree under the
 *       quay-worktrees convention).
 * A non-task worktree (`develop`/`author`/`master`, the main checkout, an analysis worktree) yields
 * null — grounding against the real task-id set is what stops a widened read from mis-enumerating
 * every bare branch as a task. Pure; `taskIdSet` injected (listTaskIds in production).
 * @param {{path?:string|null, branch?:string|null}} worktree
 * @param {Set<string>} taskIdSet
 * @returns {string|null}
 */
export function taskIdFromWorktree(worktree, taskIdSet) {
  if (!worktree) return null;
  const branchId = taskIdFromBranchRef(worktree.branch, taskIdSet);
  if (branchId != null) return branchId;
  const cand = worktree.path ? path.basename(worktree.path) : null;
  if (cand && taskIdSet && taskIdSet.has(cand)) return cand;
  return null;
}

/**
 * Whether a worktree path is a task worktree OF THIS WORKSPACE:
 * `<loop.worktree_root>/<task-id>` — the namespace resolved from THIS workspace's
 * `.quay/config.yml` by `resolveWorktreeNamespace` (falling back to the historical
 * `<parent-of-main>/quay-worktrees` convention, reported not silent). The MAIN checkout itself
 * (path === root) and any test fixture outside the namespace (e.g. /tmp) are NOT task worktrees —
 * they never occupy a fast-mode concurrency slot.
 *
 * gap-observation-hardcodes-quay-worktrees-ignoring-config-worktree-root: the namespace used to be
 * derived in place as `<parent-of-main>/quay-worktrees`, which for a project sharing a parent
 * directory with another project (quay-fleet vs quay under /home/yale/work) resolved to the OTHER
 * project's namespace — so a sibling project's worktrees were counted as this workspace's slots.
 * @param {string} worktreePath
 * @param {string} root — the workspace root (main checkout)
 * @returns {boolean}
 */
export function isQuayWorktreePath(worktreePath, root) {
  if (!worktreePath || !root) return false;
  const mainRoot = path.resolve(root);
  const wt = path.resolve(worktreePath);
  if (wt === mainRoot) return false;
  let namespace;
  try {
    namespace = resolveWorktreeNamespace(mainRoot).dir;
  } catch (_) {
    return false; // resolution is total by contract; belt-and-suspenders → not a task worktree
  }
  return wt.startsWith(namespace + path.sep);
}

/**
 * Detect worktree LEAKS: open quay-worktree whose `task/<id>` branch is already MERGED into the
 * merge target — the work landed via fan-in but the worktree was never removed
 * (gap-worktree-leak-after-fan-in-occupies-slot-permanently). Each such leak permanently occupies a
 * concurrency slot: `worktreeExists`/`worktree-present` reads it as an alive executor, so occupied
 * climbs monotonically until the worktree is removed.
 *
 * PURE: all observable facts arrive via injected arguments (`worktrees` listing + `isMerged`
 * verdict), so tests inject deterministic facts without faking git; the production wiring
 * (`listWorktrees` + `isBranchMerged`) is injected at the CLI boundary.
 *
 * A worktree is a merged-leak when ALL of:
 *   1. its path follows the quay-worktrees convention (`isQuayWorktree`, NOT the main checkout);
 *   2. it checks out a `task/<taskId>` branch;
 *   3. that branch is merged into the merge target (`isMerged(taskId) === true`).
 *
 * ADVISORY — NOT a cleaner, never auto-removes. The `isMerged` criterion is an ANCESTOR
 * relationship, and the manager's runIds finding (gap-worktree-leak-... 07:3x) proves that is
 * unreliable for IN-USE worktrees: a live subagent's worktree whose branch was fan-in-merged and
 * then advanced again looks like a leak in the window between the merge and the subagent's next
 * commit (its tip is an ancestor of the target). A worktree freshly forked from a base commit that
 * a LATER fan-in carried into the target is likewise indistinguishable from a merged-leak by refs
 * alone. This report therefore lists CANDIDATES for manual inspection (taskId + path) and the
 * compliance verdict is a signal, never a delete instruction. Mechanized cleanup must wait for the
 * inner heartbeat's `runIds` to be restored (gap-inner-heartbeat-fields-shrunk-no-minimal-contract)
 * — the only reliable "who is actually in use" source; until then cleanup stays human-judged.
 * @param {Array<{path:string, branch:string|null}>} worktrees — from listWorktrees (inject in tests)
 * @param {object} [opts]
 * @param {(taskId:string) => boolean} [opts.isMerged] — merged-into-target verdict per taskId.
 *   Default: no probe ⇒ no leak flagged (fail-closed toward "nothing is a leak" without evidence).
 * @param {(path:string) => boolean} [opts.isQuayWorktree] — path-convention filter. Default:
 *   `isQuayWorktreePath(path, root)` when `root` is provided, else every path passes.
 * @returns {Array<{taskId:string, path:string, branch:string}>} — sorted by taskId.
 */
export function detectWorktreeLeaks(worktrees, { isMerged, isQuayWorktree } = {}) {
  const leaks = [];
  for (const wt of worktrees ?? []) {
    if (!wt || !wt.path || !wt.branch) continue;
    const taskId = taskIdFromBranch(wt.branch);
    if (!taskId) continue;
    if (isQuayWorktree && !isQuayWorktree(wt.path)) continue;
    if (isMerged && isMerged(taskId)) {
      leaks.push({ taskId, path: wt.path, branch: wt.branch });
    }
  }
  leaks.sort((a, b) => a.taskId.localeCompare(b.taskId));
  return leaks;
}

/**
 * The task's earliest KNOWN WORK commit (ms epoch) — the reference a `--task-start` must PREDATE to
 * be trustworthy (AC7). A start whose startedAtMs is LATER than this is a backfilled/distorted
 * record: the work was already known to have begun/landed, so the start was written after the fact
 * (a real dispatch always brackets its work — start BEFORE the first work commit). Returns null when
 * no reliable reference exists — such a record is NOT treated as unreliable (never over-flag a
 * normal dispatch, whose start is always later than the task file's creation).
 *
 * Resolution order (only commits that EVIDENCE the task's WORK count; a branch pointing at an
 * ancestor of HEAD with no own commits is freshly dispatched, not merged):
 *   1. Earliest commit on the task's own branch `task/<taskId>` NOT reachable from master
 *      (`branch ^master`) — the work began at the first task-specific commit.
 *   2. The merge commit that landed the branch into master (`Merge branch 'task/<taskId>'`) — a
 *      start AFTER the merge is a backfill (the work was already known done); a start BEFORE it is
 *      real. This is the reference for the crash-recovery backfill scenario (code landed, then a
 *      restarted session backfilled `--task-start`).
 * @param {string} root
 * @param {string} taskId
 * @returns {number|null}
 */
export function firstKnownCommitMs(root, taskId) {
  const branch = `task/${taskId}`;
  try {
    const out = execFileSync("git", ["-C", root, "log", "--reverse", "--format=%ct", branch, "^master"], {
      encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"],
    });
    const line = out.trim().split("\n")[0];
    if (line && /^\d+$/.test(line)) return Number(line) * 1000;
  } catch (_) { /* branch absent or git failure — fall through to the merge reference */ }
  try {
    const out = execFileSync("git", ["-C", root, "log", "--all", "--format=%ct", "--merges", "--grep", branch], {
      encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"],
    });
    const line = out.trim().split("\n")[0];
    if (line && /^\d+$/.test(line)) return Number(line) * 1000;
  } catch (_) { /* no merge found */ }
  return null;
}

/**
 * Memoized `firstKnownCommitMs` factory for the aggregate/reconcile paths — BATCHED
 * (gap-fast-mode-telemetry-hangs-on-verification-round-growth). The previous lazy factory delegated
 * each distinct taskId to `firstKnownCommitMs`, i.e. up to two git subprocesses per task (the
 * `--all --merges --grep` fallback is a full-repo scan). At ~330 completed tasks that was ~40s,
 * which pushed `--report`/`--snapshot` past their 60s/30s timeouts. This factory gathers BOTH
 * sources in one pass each — one live-branch enumeration (with a per-live-branch first-commit log;
 * live task branches are few) and ONE `git log --all --merges` — then answers lookups from
 * in-memory maps. Semantics match `firstKnownCommitMs`'s ORDERING exactly: live-branch first-commit
 * wins; else the NEWEST merge commit whose subject mentions `task/<taskId>`; else null.
 *
 * One deliberate WIDENING over `firstKnownCommitMs` (gap-task-branch-prefix-assumption-scattered-
 * read-sites-orphan-enumeration-blind): the branch pass resolves refs through `taskIdFromBranchRef`,
 * so a bare-`<id>` branch counts too, where `firstKnownCommitMs` hard-codes `task/${taskId}` and is
 * blind to it. Wider, never narrower — the enumeration must stay in REF space (not worktree space),
 * or a task branch whose worktree is already gone loses its attempt-1 reading.
 * @param {string} root
 * @returns {(taskId: string) => number|null}
 */
export function makeFirstKnownCommitMsByTask(root) {
  // taskId -> ms. Branch map wins over merge map (matches firstKnownCommitMs's attempt ordering).
  const branchFirstCommitMs = new Map();
  const mergeFirstCommitMs = new Map();
  try {
    // Enumerate ALL local branch refs and resolve each to its taskId via the shape-aware
    // `taskIdFromBranchRef`. TWO blindnesses are closed at once, and the enumeration SPACE matters:
    //   • the old `for-each-ref refs/heads/task/` was blind to a bare-`<id>` branch;
    //   • enumerating OPEN WORKTREES instead would be a NARROWING — a task branch whose worktree
    //     was already removed (the whole exited-not-landed population) would silently lose its
    //     attempt-1 reading and fall back to merge-only, so an UNMERGED such branch would read
    //     null where it previously read a real timestamp (measured on this repo: 9 of 17 task
    //     branches lose attempt-1, 1 of them has no merge fallback either).
    // Ref space is therefore the correct one — it is where `firstKnownCommitMs` looks — and
    // grounding (b) against the real task-id set is what keeps the widened scan from misreading
    // develop/author/master as task branches. Semantics stay strictly WIDER than the old refs-only
    // enumeration, never narrower.
    const taskIdSet = new Set(listTaskIds(root));
    const refs = execFileSync(
      "git", ["-C", root, "for-each-ref", "--format=%(refname:short)", "refs/heads/"],
      { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] },
    ).split("\n").map((s) => s.trim()).filter(Boolean);
    for (const ref of refs) {
      const taskId = taskIdFromBranchRef(ref, taskIdSet);
      if (!taskId) continue;
      // First commit on the branch not reachable from master (firstKnownCommitMs attempt 1).
      const out = execFileSync(
        "git", ["-C", root, "log", "--reverse", "--format=%ct", ref, "^master"],
        { encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] },
      );
      const line = out.trim().split("\n")[0];
      // A `task/<id>` ref wins over a bare-`<id>` ref for the same task (the convention is the
      // stronger signal); first-writer-wins is enough because for-each-ref sorts refs/heads/task/*
      // after a bare `<id>` only lexically — so compare explicitly rather than rely on order.
      if (line && /^\d+$/.test(line)) {
        const ms = Number(line) * 1000;
        const prev = branchFirstCommitMs.get(taskId);
        if (prev == null || ref.startsWith("task/")) branchFirstCommitMs.set(taskId, ms);
      }
    }
  } catch (_) { /* no local task branches / git unavailable — degrade to merge-only */ }

  try {
    // ONE pass over all merge commits replaces the per-task `--all --merges --grep` scans. `%ct`
    // (seconds) + a record separator + subject, so a multi-line subject cannot corrupt the parse.
    const out = execFileSync(
      "git", ["-C", root, "log", "--all", "--format=%ct%x1e%s", "--merges"],
      { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] },
    );
    // git log emits newest-first, so first-wins = newest — matches firstKnownCommitMs's
    // `.split("\n")[0]` on the per-task `--grep` output.
    for (const line of out.split("\n")) {
      const sep = line.indexOf("\x1e");
      if (sep < 1) continue;
      const t = Number(line.slice(0, sep));
      if (!Number.isFinite(t)) continue;
      const subject = line.slice(sep + 1);
      const re = /task\/([A-Za-z0-9._-]+)/g;
      let m;
      while ((m = re.exec(subject)) !== null) {
        const taskId = m[1];
        if (!mergeFirstCommitMs.has(taskId)) mergeFirstCommitMs.set(taskId, t * 1000);
      }
    }
  } catch (_) { /* no merge commits / git unavailable — degrade to branch-only */ }

  const cache = new Map();
  return (taskId) => {
    if (cache.has(taskId)) return cache.get(taskId);
    let v = null;
    if (branchFirstCommitMs.has(taskId)) v = branchFirstCommitMs.get(taskId);
    else if (mergeFirstCommitMs.has(taskId)) v = mergeFirstCommitMs.get(taskId);
    cache.set(taskId, v);
    return v;
  };
}

// ── runId ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Generate a filename-safe, collision-resistant runId for one fast-mode task execution.
 * `--task-start` prints this; the caller holds it and passes it to `--task-end`, so the two
 * events append to the same `.workflow-events/<runId>.jsonl`.
 * @param {string} taskId
 * @returns {string}
 */
export function generateRunId(taskId) {
  const safe = String(taskId).replace(/[^A-Za-z0-9._-]/g, "-");
  return `fm-${safe}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// ── Fan-in runId bridge (gap-task-telemetry-6-percent-join) ──────────────────────────────────────────
// The defect: task landing records (git fan-in merge commits) and telemetry records were only 6%
// joinable (manager 2026-08-12 021354: git 139 fan-in names vs telemetry 152 taskIds, intersection 9)
// — a landed task had no mechanical path to its run duration, and a telemetry record had no
// mechanical path to its code. The bridge: a fan-in commit subject carries the telemetry runId at a
// FIXED position — `merge: fan-in task/<id> (runId: fm-...)` — so the two record sets join on the
// runId. These helpers (a) read the runId back out of a fan-in subject (the position-parseable
// `(runId: …)` group), (b) trace a telemetry taskId → its fan-in landing commit (AC3 traceability),
// and (c) resolve a fan-in commit by runId/taskId on a ref.

/** The position-parseable runId group in a fan-in commit subject: `(runId: <filename-safe id>)`. */
export const RUN_ID_IN_SUBJECT_RE = /\(runId:\s*([A-Za-z0-9._-]+)\)/;

/**
 * Extract the runId from a fan-in merge-commit subject BY POSITION — the trailing `(runId: <id>)`
 * group. Null when absent (a pre-bridge fan-in, or a subject that is not a runId-carrying fan-in).
 * Pure — no git, no filesystem.
 * @param {string|null|undefined} subject
 * @returns {string|null}
 */
export function extractRunIdFromCommitSubject(subject) {
  if (!subject) return null;
  const m = RUN_ID_IN_SUBJECT_RE.exec(String(subject));
  return m ? m[1] : null;
}

/**
 * The fan-in merge commit that landed `task/<taskId>` — the NEWEST merge commit whose message matches
 * the fan-in convention and references the task. Resolution order (first match wins, each the newest
 * such commit):
 *   1. `task/<taskId>` in the commit message — catches `merge: fan-in task/<id>` and git's own
 *      `Merge branch 'task/<id>'`.
 *   2. `fan-in <taskId>` in the message — catches the bare-id convention `merge: fan-in <id>`.
 *
 * Returns the full commit sha, or null when no such commit exists (not yet fan-in'd / branch never
 * merged / git unavailable — fail-soft). This is the AC3 traceability primitive: a telemetry taskId
 * → its landing commit/branch, mechanically.
 * @param {string} root
 * @param {string} taskId
 * @returns {string|null}
 */
export function findFanInCommitSha(root, taskId) {
  const safe = String(taskId).replace(/[^A-Za-z0-9._-]/g, "");
  if (!safe) return null;
  const patterns = [`task/${safe}`, `fan-in ${safe}`];
  for (const pat of patterns) {
    try {
      const out = execFileSync("git", ["-C", root, "log", "--all", "--merges", "--format=%H", "-1", "--grep", pat], {
        encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"],
      });
      const line = out.trim();
      if (line) return line;
    } catch (_) { /* no matching merge commit / git unavailable — try the next pattern */ }
  }
  return null;
}

/**
 * Resolve the fan-in merge commit for a task execution: the most recent commit on `ref` whose
 * subject carries the runId (position `(runId: <r>)`, the A6 merge-message convention), falling
 * back to the task's fan-in merge subject (`merge: fan-in task/<taskId>`). Returns the commit sha,
 * or null when unresolvable (no git / no matching commit).
 *
 * PURE READ — never writes. Best-effort: any git failure → null (fail-soft, never fabricated).
 * @param {string} root
 * @param {object} opts
 * @param {string} [opts.taskId]
 * @param {string|null} [opts.runId]
 * @param {string} [opts.ref] — ref to scan (default "HEAD")
 * @returns {string|null} — the fan-in commit sha, or null
 */
export function findFanInCommit(root, { taskId, runId, ref = "HEAD" } = {}) {
  const patterns = [];
  if (runId) patterns.push(escapeRegExp(String(runId)));
  if (taskId) patterns.push(`merge: fan-in task/${taskId}`);
  for (const pat of patterns) {
    try {
      const out = execFileSync("git", ["-C", root, "log", ref, "--format=%H", "--grep", pat, "-1"], {
        encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"],
      });
      const sha = out.trim().split("\n")[0];
      if (sha) return sha;
    } catch (_) { /* no git / no match — try the next pattern */ }
  }
  return null;
}


// ── Event builders (A1a schema-shaped; pass validateEvent) ───────────────────────────────────────────

/**
 * Build the schema-valid `Fast` start event (eventKind 'start').
 * @param {object} opts
 * @param {string} opts.taskId
 * @param {string} opts.runId
 * @param {string} [opts.executionCwd]
 * @param {string|null} [opts.baseCommit]
 * @param {number} [opts.recordedAtMs]
 * @returns {object} — a plain object that A1a validateEvent accepts
 */
export function buildStartEvent({ taskId, runId, executionCwd, baseCommit = null, recordedAtMs = Date.now() }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId,
    candidateId: String(taskId),
    taskId: String(taskId),
    stage: FAST_MODE_STAGE,
    attempt: 0,
    timing: { queuedAtMs: null, startedAtMs: recordedAtMs, endedAtMs: null },
    agentLabel: FAST_MODE_AGENT_LABEL,
    commandIdentity: "fast-mode-telemetry:task-start",
    executionCwd: executionCwd ?? process.cwd(),
    worktreePath: null,
    baseCommit,
    candidateCommit: null,
    outcome: null,
    waitReason: null,
    resourceClaim: null,
    observedWrites: [],
    isolationMode: null,
    dispatchMode: "serial",
    recordedAtMs,
    eventKind: "start",
  };
}

/**
 * Build the schema-valid `Fast` end event (eventKind 'end') carrying the terminal outcome.
 * @param {object} opts
 * @param {string} opts.taskId
 * @param {string} opts.runId
 * @param {string} opts.outcome — one of VALID_OUTCOMES (done|needs-human|skipped|error|abandoned|deferred)
 * @param {string} [opts.executionCwd]
 * @param {string|null} [opts.baseCommit]
 * @param {number} [opts.recordedAtMs]
 * @param {string|null} [opts.reconcileReason] — when set, marks this end event as written by
 *   `--reconcile` closing a phantom in-flight record (executor observably gone). aggregate() routes
 *   such pairs to `reconciled[]` (never `tasks[]`), so a reconcile-close can never pollute
 *   throughput. An A1a extra field — forward-compat allowed, VALID_OUTCOMES unchanged.
 * @param {string|null} [opts.fanInCommitSha] — the fan-in merge commit that landed the task's branch
 *   (gap-task-telemetry-6-percent-join AC3 traceability: a telemetry record → its landing commit).
 *   `--task-end` auto-populates it via findFanInCommitSha; null when the task was never fan-in'd
 *   (needs-human/abandoned/deferred) or git is unavailable. An A1a extra field — forward-compat
 *   allowed, REQUIRED_FIELDS unchanged.
 * @returns {object} — a plain object that A1a validateEvent accepts
 */
export function buildEndEvent({ taskId, runId, outcome, executionCwd, baseCommit = null, recordedAtMs = Date.now(), reconcileReason = null, candidateCommit = null }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId,
    candidateId: String(taskId),
    taskId: String(taskId),
    stage: FAST_MODE_STAGE,
    attempt: 0,
    timing: { queuedAtMs: null, startedAtMs: null, endedAtMs: recordedAtMs },
    agentLabel: FAST_MODE_AGENT_LABEL,
    commandIdentity: "fast-mode-telemetry:task-end",
    executionCwd: executionCwd ?? process.cwd(),
    worktreePath: null,
    baseCommit,
    candidateCommit,
    outcome,
    waitReason: null,
    resourceClaim: null,
    observedWrites: [],
    isolationMode: null,
    dispatchMode: "serial",
    recordedAtMs,
    eventKind: "end",
    reconcileReason,
    fanInCommitSha: candidateCommit,
  };
}

/**
 * Build the schema-valid `Fast` impl-complete event (eventKind 'impl-complete') — the THIRD
 * task-lifecycle event (gap-inflight-states-missing-impl-complete-event). The PRIMARY writer is the
 * Build subagent's completion (gap-impl-complete-event-written-by-fan-in-not-build); fan-in step 4.4
 * re-invokes it as an idempotent backstop. It splits the start→end span into start→impl-complete
 * (implementing) and impl-complete→end (awaiting-land). timing is all-null (a boundary marker, not a
 * start/end), so aggregate() classifies it as neither start-like nor end-like; the boundary instant
 * is recordedAtMs.
 * @param {object} opts
 * @param {string} opts.taskId
 * @param {string} opts.runId
 * @param {string} [opts.executionCwd]
 * @param {string|null} [opts.baseCommit]
 * @param {number} [opts.recordedAtMs]
 * @returns {object} — a plain object that A1a validateEvent accepts
 */
export function buildImplCompleteEvent({ taskId, runId, executionCwd, baseCommit = null, recordedAtMs = Date.now() }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId,
    candidateId: String(taskId),
    taskId: String(taskId),
    stage: FAST_MODE_STAGE,
    attempt: 0,
    timing: { queuedAtMs: null, startedAtMs: null, endedAtMs: null },
    agentLabel: FAST_MODE_AGENT_LABEL,
    commandIdentity: "fast-mode-telemetry:impl-complete",
    executionCwd: executionCwd ?? process.cwd(),
    worktreePath: null,
    baseCommit,
    candidateCommit: null,
    outcome: null,
    waitReason: null,
    resourceClaim: null,
    observedWrites: [],
    isolationMode: null,
    dispatchMode: "serial",
    recordedAtMs,
    eventKind: IMPL_COMPLETE_EVENT_KIND,
  };
}

// ── Write / read ──────────────────────────────────────────────────────────────────────────────────────

/** runId is used verbatim as a `.workflow-events/<runId>.jsonl` path component — must be filename-safe. */
const RUN_ID_SAFE_RE = /^[A-Za-z0-9._-]+$/;

/**
 * Validate (A1a) and append one event to `<root>/.workflow-events/<runId>.jsonl`.
 * Throws on validation failure (fail-closed — see header).
 *
 * Also rejects a runId that is not filename-safe (DEFECT-1 fix: a caller-supplied `--runId`
 * like `../../escape` must never escape `.workflow-events/`). `generateRunId` already produces
 * safe ids; this is the single persistence choke point that defends all callers.
 * @param {object} event
 * @param {string} root
 * @returns {string} — the log path written
 */
export function writeEvent(event, root) {
  const validation = validateEvent(event);
  if (!validation.ok) {
    throw new Error(`event failed A1a validation: ${validation.error}`);
  }
  const runId = validation.event.runId;
  if (typeof runId !== "string" || !RUN_ID_SAFE_RE.test(runId)) {
    throw new Error(`refusing to write event: runId "${runId}" is not filename-safe (must match ${RUN_ID_SAFE_RE})`);
  }
  const eventsDir = path.join(root, ".workflow-events");
  fs.mkdirSync(eventsDir, { recursive: true });
  const logPath = path.join(eventsDir, `${runId}.jsonl`);
  fs.appendFileSync(logPath, emitEvent(validation.event) + "\n", "utf8");
  return logPath;
}

/**
 * Whether the runId's event file already carries an end-like event (eventKind "end" OR a
 * non-null `timing.endedAtMs` — the same marker `aggregate`'s isEndLike uses). A runId is
 * dispatched once (one `--task-start`) and must be closed once; a SECOND `--task-end` for the
 * same runId is the double-end defect (gap-fan-in-closure-skips-task-end: 6 tasks observed with
 * start=1 end=2 — two closure writers both observed the bracket open and both wrote). This is the
 * WRITE-time idempotency guard: the read-then-write pattern in --close-task / --close-terminal is
 * racy (each writer looks up the open bracket, then writes — two writers in the same window both
 * see "open"), so the guard lives at the single write choke point instead.
 *
 * PURE READ — never writes. Missing file / malformed line ⇒ false (a bracket with no readable
 * events cannot be known-closed; the writer proceeds — fail-open on the read side is safe because
 * a false negative here at worst reproduces the pre-fix single end, never a fabricated skip).
 * @param {string} root
 * @param {string} runId
 * @returns {boolean}
 */
export function hasEndEvent(root, runId) {
  if (!runId || !RUN_ID_SAFE_RE.test(runId)) return false;
  const logPath = path.join(root, ".workflow-events", `${runId}.jsonl`);
  if (!fs.existsSync(logPath)) return false;
  for (const line of fs.readFileSync(logPath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e && (e.eventKind === "end" || (e.timing && e.timing.endedAtMs != null))) return true;
  }
  return false;
}

/**
 * Whether the runId's event file already carries an impl-complete event (eventKind "impl-complete").
 * The write-time idempotency guard for `--impl-complete`: the Build subagent writes the boundary at
 * completion AND fan-in step 4.4 re-runs the command as a backstop (an ff-retry re-runs phase 2 which
 * writes impl-complete again); the guard skips the second write so a runId carries exactly one
 * impl-complete boundary. PURE READ — never writes. Missing file / malformed line ⇒ false (a bracket
 * with no readable impl-complete proceeds to write; a false negative here at worst reproduces a
 * harmless duplicate boundary that aggregate() dedups by first-wins).
 * @param {string} root
 * @param {string} runId
 * @returns {boolean}
 */
export function hasImplCompleteEvent(root, runId) {
  if (!runId || !RUN_ID_SAFE_RE.test(runId)) return false;
  const logPath = path.join(root, ".workflow-events", `${runId}.jsonl`);
  if (!fs.existsSync(logPath)) return false;
  for (const line of fs.readFileSync(logPath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e && e.eventKind === IMPL_COMPLETE_EVENT_KIND) return true;
  }
  return false;
}

// ── Halt event log (gap-tasksperhour-counts-halted-time-as-slow-work, AC1) ─────────────────────────
// The append-only halt log is the authoritative source of halt intervals. It is a SEPARATE file from
// the runId event stream: its lines are {type:"halt", event:"start"|"end", atMs, reason?}, NOT A1a
// StageEvents. `--halt-start`/`--halt-end` append to it; the telemetry reads it and subtracts the
// closed intervals from the throughput window denominator. The `.halt` git history was measured and
// REJECTED as the source (placement commit landed 22 min after the file's self-reported time; the
// removal commit may not exist at measurement time) — see the header DATA SOURCE note.

/** Fixed filename of the append-only halt event log (sibling of the runId event files, same gitignored dir). */
export const HALT_LOG_FILENAME = "halt-events.jsonl";

/**
 * Append one halt log line to `<root>/.workflow-events/halt-events.jsonl`.
 * Fail-closed (like writeEvent): a structurally invalid halt event throws and writes nothing.
 * @param {{type:"halt", event:"start"|"end", atMs:number, reason?:string|null}} event
 * @param {string} root
 * @returns {string} — the log path written
 */
export function writeHaltEvent(event, root) {
  if (!event || event.type !== "halt" || (event.event !== "start" && event.event !== "end")) {
    throw new Error(`refusing to write halt event: expected {type:"halt", event:"start"|"end"}, got ${JSON.stringify(event)}`);
  }
  if (typeof event.atMs !== "number" || !Number.isFinite(event.atMs)) {
    throw new Error(`refusing to write halt event: atMs must be a finite number, got ${event.atMs}`);
  }
  const eventsDir = path.join(root, ".workflow-events");
  fs.mkdirSync(eventsDir, { recursive: true });
  const logPath = path.join(eventsDir, HALT_LOG_FILENAME);
  const line = JSON.stringify({ type: "halt", event: event.event, atMs: event.atMs, reason: event.reason ?? null });
  fs.appendFileSync(logPath, line + "\n", "utf8");
  return logPath;
}

/**
 * Read every halt log line from `<root>/.workflow-events/halt-events.jsonl`, in append order.
 * Malformed lines are skipped silently (never crash the report). Missing file → [].
 * @param {string} root
 * @returns {Array<{type:"halt", event:"start"|"end", atMs:number, reason?:string|null}>}
 */
export function readHaltEvents(root) {
  const logPath = path.join(root, ".workflow-events", HALT_LOG_FILENAME);
  if (!fs.existsSync(logPath)) return [];
  const out = [];
  for (const line of fs.readFileSync(logPath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e && e.type === "halt" && (e.event === "start" || e.event === "end") && typeof e.atMs === "number" && Number.isFinite(e.atMs)) {
      out.push(e);
    }
  }
  return out;
}

// ── Reconcile-invocation log (gap-reconcile-step-skipped-no-compliance-product, C17) ────────────────
// The A13 rule "stale_brackets > 0 ⇒ run --reconcile" previously had NO record-observable product
// separating 守 from 不守 — a tick could observe stale_brackets > 0, skip --reconcile, and nothing
// in any artifact would differ. This log is that product: `--reconcile` appends one line per
// INVOCATION (at the START, before any bracket is closed, so even a zero-close run leaves a record),
// and the pure-read slot views (`--slot-status` / `--slots`) compare the last invocation time against
// stale_brackets > 0 to answer "did the actor run --reconcile near the last time stale existed?"
// It is a SEPARATE file from the runId event stream (like halt-events.jsonl): its lines are
// {type:"reconcile", event:"invoke", atMs}, NOT A1a StageEvents, and readAllEvents excludes it.

/** Fixed filename of the append-only reconcile-invocation log (sibling of halt-events.jsonl, same gitignored dir). */
export const RECONCILE_LOG_FILENAME = "reconcile-invocations.jsonl";

/** Proximity window for "this round / adjacent" reconcile compliance — one inner tick is 1200–1800s. */
export const RECONCILE_COMPLIANCE_WINDOW_MS = 30 * 60 * 1000;

/**
 * Append one reconcile-invocation line to `<root>/.workflow-events/reconcile-invocations.jsonl`.
 * Called at the START of every `--reconcile` run — an invocation that closes zero brackets (nothing
 * stale, or stale but all KEPT) still leaves a record, so a later reader can distinguish "ran
 * --reconcile" from "never ran it". Fail-closed: invalid atMs throws and writes nothing.
 * @param {string} root
 * @param {number} [atMs] — epoch ms; defaults to Date.now()
 * @returns {string} — the log path written
 */
export function writeReconcileInvocation(root, atMs = Date.now()) {
  if (typeof atMs !== "number" || !Number.isFinite(atMs)) {
    throw new Error(`refusing to write reconcile invocation: atMs must be a finite number, got ${atMs}`);
  }
  const eventsDir = path.join(root, ".workflow-events");
  fs.mkdirSync(eventsDir, { recursive: true });
  const logPath = path.join(eventsDir, RECONCILE_LOG_FILENAME);
  fs.appendFileSync(logPath, JSON.stringify({ type: "reconcile", event: "invoke", atMs }) + "\n", "utf8");
  return logPath;
}

/**
 * Read every reconcile-invocation line from `<root>/.workflow-events/reconcile-invocations.jsonl`,
 * in append order. Malformed lines are skipped silently (never crash the report). Missing file → [].
 * @param {string} root
 * @returns {Array<{type:"reconcile", event:"invoke", atMs:number}>}
 */
export function readReconcileInvocations(root) {
  const logPath = path.join(root, ".workflow-events", RECONCILE_LOG_FILENAME);
  if (!fs.existsSync(logPath)) return [];
  const out = [];
  for (const line of fs.readFileSync(logPath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e && e.type === "reconcile" && e.event === "invoke" && typeof e.atMs === "number" && Number.isFinite(e.atMs)) {
      out.push(e);
    }
  }
  return out;
}

/**
 * The most recent --reconcile invocation's atMs, or null if none was ever recorded.
 * @param {string} root
 * @returns {number|null}
 */
export function lastReconcileAtMs(root) {
  const invocations = readReconcileInvocations(root);
  if (invocations.length === 0) return null;
  return invocations[invocations.length - 1].atMs;
}

/**
 * Async-generate every schema-valid event across all `.workflow-events/*.jsonl` files.
 * Malformed lines are skipped by parseEventStream (never crash the report). The halt event log
 * (`halt-events.jsonl`) and the reconcile-invocation log (`reconcile-invocations.jsonl`) are
 * explicitly EXCLUDED — their lines are not A1a StageEvents and must never pollute the task
 * pairing (orphaned/inProgress/tasks).
 * @param {string} root
 * @returns {AsyncGenerator<object>}
 */
export async function* readAllEvents(root) {
  const eventsDir = path.join(root, ".workflow-events");
  if (!fs.existsSync(eventsDir)) return;
  const files = fs
    .readdirSync(eventsDir)
    .filter((f) => f.endsWith(".jsonl") && f !== HALT_LOG_FILENAME && f !== RECONCILE_LOG_FILENAME)
    .sort();
  for (const file of files) {
    for await (const result of parseEventStream(path.join(eventsDir, file))) {
      if (result.ok) yield result.event;
    }
  }
}

// ── Aggregate ─────────────────────────────────────────────────────────────────────────────────────────


/** Start/end classification is IMPORTED, not defined here — the ONE definition lives in
 *  `packages/quay/src/kernel/start-end-like.ts` and is shared with the web read path
 *  (packages/quay/src/observation.ts). These two names used to be a local byte-identical copy of
 *  that file's predicates, each documented as a mirror of the other and neither pinned by a test
 *  (gap-routine-semantic-dedup-scan-is-start-end-like-cross-surface). Re-exported so the SSOT
 *  ratchet (plugin/test/start-end-like-ssot.test.mjs) can assert runtime identity across the
 *  plugin/Core boundary instead of comparing prose. */
export { isStartLike, isEndLike };
/** Impl-complete boundary event (gap-inflight-states-missing-impl-complete-event): the third
 *  task-lifecycle kind. Its timing is all-null so it is NEVER start-like nor end-like — it is a
 *  mid-span marker that splits start→end into start→impl-complete and impl-complete→end. */
function isImplComplete(e) {
  if (!e || !e.timing) return false;
  return e.eventKind === IMPL_COMPLETE_EVENT_KIND;
}

/**
 * Compute the halt time to subtract from a throughput window (AC2/AC4).
 *
 * Pairing is a LIFO stack over the append-only halt log: each `start` is closed by the NEXT `end`
 * in log order; a `start` with no following `end` (halt still active OR its end line lost) and an
 * `end` with no unmatched `start` subtract NOTHING — conservative, can only understate throughput,
 * never overstate it ("漏写 ⇒ 偏保守", AC1). Each closed interval is intersected with the window
 * before summing, so a halt that straddles the window boundary only subtracts its overlapping part.
 *
 * @param {Array<{event:"start"|"end", atMs:number}>} haltEvents — in append order
 * @param {number|null} windowStartMs
 * @param {number|null} windowEndMs
 * @returns {{haltedMs:number, halted:Array<{startMs:number,endMs:number}>}} — halted[] sorted by startMs
 */
export function computeHaltedMs(haltEvents, windowStartMs, windowEndMs) {
  if (windowStartMs == null || windowEndMs == null) return { haltedMs: 0, halted: [] };
  const starts = [];
  const closed = [];
  for (const e of haltEvents ?? []) {
    if (e.event === "start") {
      starts.push(e.atMs);
    } else if (e.event === "end" && starts.length > 0) {
      closed.push({ startMs: starts.pop(), endMs: e.atMs });
    }
    // An `end` with no unmatched `start` is an orphan — ignored (conservative).
  }
  let haltedMs = 0;
  const halted = [];
  for (const iv of closed) {
    const s = Math.max(iv.startMs, windowStartMs);
    const en = Math.min(iv.endMs, windowEndMs);
    if (en > s) {
      haltedMs += en - s;
      halted.push({ startMs: s, endMs: en });
    }
  }
  halted.sort((a, b) => a.startMs - b.startMs);
  return { haltedMs, halted };
}

/**
 * Aggregate `Fast` stage events into the report shape AC5 requires.
 *
 * Pairing key is runId (one fast-mode execution instance). A start+end pair → a completed task
 * (wall-clock = end.timing.endedAtMs − start.timing.startedAtMs). An end with NO matching start
 * → `orphaned` (AC10: never silently dropped). A start with no end → `inProgress` (the
 * abandoned-mid-flight signal). Mean/median/serialEquivalentPerHour are computed over completed
 * tasks only; tasksPerHour is count / wall-clock window hours (AC1) — see header for the fix.
 *
 * `--since` is applied at PAIR level, never per-event (DEFECT-2 fix): a completed task is
 * included when its END falls at/after sinceMs, so a task straddling the window boundary is not
 * mislabelled as orphaned. Negative wall-clock (clock skew / mispaired runId) is clamped to 0
 * (DEFECT-3 fix) so a corrupt record cannot drag mean/median negative.
 *
 * BLOCKED-WAIT EVENTS (gap-no-explicit-blocked-signal-from-inner-layer, AC7): a `Fast` stage event
 * with `eventKind: "blocked"` is a blocked-wait period emitted by inner-blocked-signal.ts --clear,
 * NOT a task start/end pair. It is pulled out BEFORE pairing so it can never pollute `orphaned` or
 * `inProgress`, and aggregated into a `blocked` section: one entry per wait with durationMs =
 * endedAtMs − startedAtMs (clamped to 0), plus totalBlockedMs (cumulative dead time) and
 * longestBlockedMs (single longest wait) — the number the task body says "does not exist today".
 * `--since` windows blocked events on their CLEAR time (consistent with task pairing windowing on
 * end time).
 *
 * @param {object[]} events — schema-valid StageEvents (any stage; only "Fast" is consumed)
 * @param {{sinceMs?: number|null, nowMs?: number|null, haltEvents?: Array<{event:"start"|"end", atMs:number}>|null, firstKnownCommitMsByTask?: ((taskId:string)=>number|null)|null}} [opts]
 *   sinceMs     — window start when given (AC2); else the earliest startedAtMs in the data.
 *   nowMs       — the observation instant. windowEnd = max(latest endedAtMs, nowMs). A live report
 *                 passes nowMs = Date.now() (window extends to now); a historical analysis passes
 *                 null or a past instant (window ends at the latest endedAtMs) — "活报告用 now，
 *                 历史窗口用最晚 end".
 *   haltEvents  — the append-only halt log lines (AC1/AC2). Closed halt intervals overlapping the
 *                 window are subtracted from windowHours; open/orphan lines subtract nothing
 *                 (conservative). Absent/null ⇒ haltedHours = 0 (byte-identical to pre-fix).
 *   firstKnownCommitMsByTask — AC7 annotation probe (taskId → the task's earliest known WORK
 *                 commit, ms epoch — the branch's first own commit or its merge into master). When
 *                 given, a record whose startedAtMs is LATER than this is marked
 *                 `startedAtMsUnreliable` (a backfilled/distorted start) and EXCLUDED from the
 *                 throughput numerator AND denominator. Absent/null ⇒ no annotation (byte-identical
 *                 to pre-fix behavior).
 * @returns {{tasks: Array<{taskId:string,runId:string,minutes:number,outcome:string|null}>, orphaned: Array<{taskId:string,runId:string,outcome:string|null}>, inProgress: Array<{taskId:string,runId:string,startedAtMs:number,startedAtMsUnreliable:boolean}>, deferred: Array<{taskId:string,runId:string,minutes:number,outcome:string,startedAtMs:number}>, reconciled: Array<{taskId:string,runId:string,minutes:number,outcome:string|null,reconcileReason:string,startedAtMsUnreliable:boolean}>, unreliable: Array<{taskId:string,runId:string,minutes:number,outcome:string|null,startedAtMsUnreliable:boolean,startedAtMs:number}>, meanMinutes:number, medianMinutes:number, tasksPerHour:number, serialEquivalentPerHour:number, windowStart:string|null, windowEnd:string|null, windowHours:number, haltedHours:number, halted:Array<{startMs:number,endMs:number}>, blocked: Array<{taskId:string,reason:string|null,sinceMs:number|null,clearedAtMs:number|null,durationMs:number}>, totalBlockedMs:number, longestBlockedMs:number}}
 */
export function aggregate(events, { sinceMs = null, nowMs = null, haltEvents = null, firstKnownCommitMsByTask = null } = {}) {
  const fastEvents = events.filter((e) => e && e.stage === FAST_MODE_STAGE);
  // Blocked-wait events are NOT task start/end pairs — separate them before the byRun pairing.
  const blockedEvents = fastEvents.filter((e) => e.eventKind === "blocked");
  const taskEvents = fastEvents.filter((e) => e.eventKind !== "blocked");

  const byRun = new Map();
  for (const e of taskEvents) {
    if (!byRun.has(e.runId)) {
      byRun.set(e.runId, { runId: e.runId, taskId: e.taskId, start: null, implComplete: null, ends: [] });
    }
    const rec = byRun.get(e.runId);
    // impl-complete is checked FIRST: its timing is all-null so it is never start-like/end-like, but
    // the explicit branch keeps the boundary classification unambiguous.
    if (isImplComplete(e)) {
      if (!rec.implComplete) rec.implComplete = e; // first impl-complete wins (idempotent re-write safe)
    } else if (isStartLike(e)) {
      if (!rec.start) rec.start = e;
    } else if (isEndLike(e)) {
      rec.ends.push(e);
    }
    // A Fast event that is neither start-like nor end-like (no timing markers, no eventKind)
    // is ignored by the pairing — it cannot contribute a wall-clock or an orphan.
  }

  /** @type {Array<{taskId:string,minutes:number,outcome:string|null}>} */
  const tasks = [];
  /** @type {Array<{taskId:string,runId:string,outcome:string|null}>} */
  const orphaned = [];
  /** @type {Array<{taskId:string,runId:string,startedAtMs:number,startedAtMsUnreliable:boolean}>} */
  const inProgress = [];
  /** @type {Array<{taskId:string,runId:string,startedAtMs:number}>} */
  const implementing = [];
  /** @type {Array<{taskId:string,runId:string,startedAtMs:number,implCompletedAtMs:number|null}>} */
  const awaitingLand = [];
  /** @type {Array<{taskId:string,runId:string,minutes:number,outcome:string,startedAtMs:number}>} */
  const deferred = [];
  /** @type {Array<{taskId:string,runId:string,minutes:number,outcome:string|null,reconcileReason:string,startedAtMsUnreliable:boolean}>} */
  const reconciled = [];
  /** @type {Array<{taskId:string,runId:string,minutes:number,outcome:string|null,startedAtMsUnreliable:boolean,startedAtMs:number}>} */
  const unreliable = [];
  // Wall-clock window bounds (AC2/AC3): earliest start across all task events; latest end across
  // completed pairs. These feed tasksPerHour = count / windowHours below.
  // Reconcile-closed pairs (phantom starts) and `startedAtMsUnreliable` records (backfilled starts)
  // are EXCLUDED from both bounds — they must never enter the throughput numerator OR denominator
  // (AC7 / the phantom fix).
  let earliestStartMs = null;
  let latestEndMs = null;

  for (const rec of byRun.values()) {
    const end = rec.ends.length ? rec.ends[rec.ends.length - 1] : null; // last end wins
    const reconcileReason = end?.reconcileReason ?? null;
    const startedAtMs = rec.start?.timing?.startedAtMs ?? null;
    const firstCommitMs = firstKnownCommitMsByTask ? firstKnownCommitMsByTask(rec.taskId) : null;
    const startedAtMsUnreliable =
      firstCommitMs != null && startedAtMs != null && startedAtMs > firstCommitMs;
    // A defer-close (end outcome "deferred") is NOT a completed task: it never contributes to the
    // throughput window bounds. It pairs a real start with a defer-close end; the task is still
    // pending (queue), so its bracket open/close instants must not stretch the throughput window.
    const isDeferredClose = rec.start && end && end.outcome === "deferred";
    if (startedAtMs != null && !reconcileReason && !startedAtMsUnreliable && !isDeferredClose) {
      earliestStartMs = earliestStartMs == null ? startedAtMs : Math.min(earliestStartMs, startedAtMs);
    }
    if (rec.start && end) {
      // Completed pair — window filter on the END time (pair level).
      if (sinceMs != null && end.timing.endedAtMs < sinceMs) continue;
      const raw = startedAtMs != null ? (end.timing.endedAtMs - startedAtMs) / 60_000 : 0;
      const minutes = raw > 0 ? raw : 0;
      if (end.timing.endedAtMs != null && !reconcileReason && !startedAtMsUnreliable && !isDeferredClose) {
        latestEndMs = latestEndMs == null ? end.timing.endedAtMs : Math.max(latestEndMs, end.timing.endedAtMs);
      }
      if (reconcileReason != null) {
        // `--reconcile` wrote this end event closing a phantom in-flight record. It pairs with the
        // original start (both real events — never deleted), but it is NOT a completed task: it
        // must never contribute to throughput. Surfaced in `reconciled[]` for the audit trail.
        reconciled.push({ taskId: rec.taskId, runId: rec.runId, minutes, outcome: end.outcome, reconcileReason, startedAtMsUnreliable });
      } else if (end.outcome === "deferred") {
        // gap-over90-clock-measures-queue-time-not-work-time: a bracket CLOSED on a touches-overlap
        // DEFER (--close-task --outcome deferred). The queue segment (bracket open → defer-close)
        // must NEVER count toward OVER90 (the bracket leaves inProgress) and must NEVER pollute
        // throughput (surfaced here in `deferred[]`, not `tasks[]`). The task is not complete — it
        // will be re-`--task-start`ed when work actually begins (fresh clock). startedAtMs is the
        // bracket's open instant, so a reader can see how long the pre-defer bracket was open.
        deferred.push({ taskId: rec.taskId, runId: rec.runId, minutes, outcome: "deferred", startedAtMs });
      } else if (startedAtMsUnreliable) {
        // A completed pair whose start is backfilled (startedAtMs later than the task's first known
        // commit) asserts a wall-clock that did not happen — excluded from throughput (AC7).
        unreliable.push({ taskId: rec.taskId, runId: rec.runId, minutes, outcome: end.outcome, startedAtMsUnreliable: true, startedAtMs });
      } else {
        // runId carried on completed pairs so the reverse-direction slot detector
        // (gap-closed-bracket-leaves-live-agent-consuming-slots) can probe the executor process.
        // fanInCommit (gap-task-telemetry-6-percent-join): the fan-in merge commit sha recorded on
        // the end event (candidateCommit) — the mechanical taskId → git branch traceability link
        // that turns the 6% telemetry/git join into a full one.
        tasks.push({ taskId: rec.taskId, runId: rec.runId, minutes, outcome: end.outcome, fanInCommit: end.candidateCommit ?? null });
      }
    } else if (end && !rec.start) {
      if (sinceMs != null && end.recordedAtMs < sinceMs) continue;
      orphaned.push({ taskId: rec.taskId, runId: rec.runId, outcome: end.outcome });
    } else if (rec.start && !end) {
      if (sinceMs != null && rec.start.recordedAtMs < sinceMs) continue;
      inProgress.push({ taskId: rec.taskId, runId: rec.runId, startedAtMs, startedAtMsUnreliable });
      // gap-inflight-states-missing-impl-complete-event: the impl-complete boundary splits the open
      // span into two INDEPENDENT counts — implementing (start, no impl-complete: 真正在实现) and
      // awaiting-land (impl-complete, no end: 排队待落地). Build dispatch reads the former; the land
      // single-flight gate reads the latter. Both are start-without-end (still in `inProgress`).
      if (rec.implComplete) {
        awaitingLand.push({ taskId: rec.taskId, runId: rec.runId, startedAtMs, implCompletedAtMs: rec.implComplete.recordedAtMs ?? null });
      } else {
        implementing.push({ taskId: rec.taskId, runId: rec.runId, startedAtMs });
      }
    }
  }

  tasks.sort((a, b) => a.taskId.localeCompare(b.taskId));
  orphaned.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  inProgress.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  implementing.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  awaitingLand.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  deferred.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  reconciled.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  unreliable.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));

  const minutes = tasks.map((t) => t.minutes);
  const totalMinutes = minutes.reduce((s, m) => s + m, 0);
  const count = minutes.length;
  const meanMinutes = count ? totalMinutes / count : 0;
  // `?? 0` is this report's OWN stated convention for "no duration reading" (identical to
  // `meanMinutes` above) — the helper no longer makes that choice silently (median.ts).
  const medianMinutes = count ? (median(minutes) ?? 0) : 0;

  // Serial-equivalent rate — the OLD tasksPerHour definition (60 / mean). How fast tasks would
  // complete if they ran back-to-back with zero concurrency. It is a deterministic transform of
  // meanMinutes and is EXPLICITLY unrelated to concurrency (gap-tasksperhour-measures-mean-duration-
  // not-throughput, AC5): two 60-min tasks finishing in the same wall-clock hour report serial-
  // equivalent 1.0 while real throughput is 2.0. Kept renamed (not deleted) so reports can carry
  // both the true throughput and the serial-equivalent baseline.
  const serialEquivalentPerHour = totalMinutes > 0 ? (count * 60) / totalMinutes : 0;

  // THROUGHPUT (AC1): completedCount / window hours. The window is:
  //   windowStart = --since (AC2), else the earliest startedAtMs in the data.
  //   windowEnd   = max(latest endedAtMs, nowMs) — a LIVE report passes nowMs = Date.now() so the
  //                 window extends to the present; a HISTORICAL analysis passes nowMs = null (or a
  //                 past instant) so the window ends at the latest endedAtMs ("活报告用 now，历史窗口
  //                 用最晚 end").
  // HALT-TIME FIX (gap-tasksperhour-counts-halted-time-as-slow-work): windowHours =
  // elapsed − haltedHours, where haltedHours is the overlap of CLOSED halt-log intervals with the
  // window. Both windowHours (already reduced) and haltedHours (the subtracted amount) are exposed,
  // plus the halted[] intervals, so the subtraction is independently verifiable (AC2). The numerator
  // (count) is untouched — never weighted by task size (AC6). A zero-halt window is byte-identical
  // to the pre-fix value (haltedHours = 0). windowHours is clamped >= 0 (DEFECT-3 clock skew; an
  // over-subtracted window clamps to 0 rather than going negative).
  const windowStartMs = sinceMs != null ? sinceMs : earliestStartMs;
  let windowEndMs = null;
  if (windowStartMs != null) {
    windowEndMs = latestEndMs != null ? Math.max(latestEndMs, nowMs ?? 0) : (nowMs ?? null);
  }
  if (windowEndMs != null && windowEndMs < windowStartMs) {
    windowEndMs = windowStartMs;
  }
  const elapsedMs = windowStartMs != null && windowEndMs != null ? windowEndMs - windowStartMs : 0;
  const haltRes = computeHaltedMs(haltEvents, windowStartMs, windowEndMs);
  const haltedHours = haltRes.haltedMs / 3_600_000;
  let windowHours = 0;
  if (windowStartMs != null && windowEndMs != null) {
    windowHours = Math.max(0, elapsedMs / 3_600_000 - haltedHours);
  }
  const tasksPerHour = windowHours > 0 ? count / windowHours : 0;

  // Blocked-wait aggregation (gap-no-explicit-blocked-signal-from-inner-layer, AC7). One entry per
  // blocked period; duration = endedAtMs − startedAtMs (clamped to 0 for skew). Windowed on the
  // CLEAR time (end), consistent with task pairing windowing on end time.
  const blocked = [];
  for (const e of blockedEvents) {
    const sinceMsE = e.timing?.startedAtMs ?? null;
    const clearedAtMs = e.timing?.endedAtMs ?? e.recordedAtMs ?? null;
    const durationMs =
      sinceMsE != null && clearedAtMs != null ? Math.max(0, clearedAtMs - sinceMsE) : 0;
    if (sinceMs != null && (clearedAtMs ?? sinceMsE) < sinceMs) continue;
    blocked.push({
      taskId: e.taskId,
      reason: e.blockedReason ?? null,
      sinceMs: sinceMsE,
      clearedAtMs,
      durationMs,
    });
  }
  blocked.sort((a, b) => a.taskId.localeCompare(b.taskId) || (a.sinceMs ?? 0) - (b.sinceMs ?? 0));
  const totalBlockedMs = blocked.reduce((s, b) => s + b.durationMs, 0);
  const longestBlockedMs = blocked.length ? Math.max(...blocked.map((b) => b.durationMs)) : 0;

  return {
    tasks, orphaned, inProgress, implementing, awaitingLand, deferred, meanMinutes, medianMinutes,
    tasksPerHour, serialEquivalentPerHour,
    windowStart: windowStartMs != null ? new Date(windowStartMs).toISOString() : null,
    windowEnd: windowEndMs != null ? new Date(windowEndMs).toISOString() : null,
    windowHours, haltedHours,
    halted: haltRes.halted,
    blocked, totalBlockedMs, longestBlockedMs,
    reconciled, unreliable,
  };
}

// ── Reconcile (gap-a-crash-leaves-phantom-in-flight-tasks-and-the-one-signal-that-fires-is-documented-backwards) ──
//
// RETIRED (AC76 C24-1, 人 2026-08-14 09:1xZ「在飞不应当靠任务记录,而应当查 inner 任务 subagent」):
// the IN-FLIGHT DIMENSION of this module — reconcileInFlight / detectClosedButLive /
// analyzeSlotStatus and the realInFlight / closed_but_live / worktree_leaks / brackets_reflect_subagents
// output family — is RETIRED as an in-flight READ (telemetry brackets + worktree/process probes
// structurally cannot distinguish done from ready: 2026-08-14 实测 /live 把三条 done AC66/AC72/AC73
// 误报在跑). 在飞的唯一读法 = inner 任务 subagent (<session>/subagents/agent-*.jsonl,
// cap-counts-subagents-check.ts 判据2); 任务状态只走 tasks/*.md status. The implementation is kept as
// reason archive (AC48 判据2 做法, 不删除) — the A1a event schema, --task-start/--task-end 派发留痕
// use, throughput, blocked-wait and reconcile-cleanup accounting all remain; only the IN-FLIGHT
// DERIVATION is retired.
// `--reconcile` closes in-flight records whose executor is OBSERVABLY gone — a crash left them in
// `inProgress` forever and the only signal that fired about them (OVER90 after 90 minutes) was
// documented backwards. The decision is a pure function over observable probes so it is testable
// without faking processes/git state; the CLI wires real probes (processAlive / isBranchMerged /
// worktreeExists). Fail-closed toward KEEP: no positive evidence of absence ⇒ the record stays in
// `inProgress` (AC3 negative control — never trade the phantom problem for a blindness problem).

/**
 * Decide, for each in-flight record, whether to close it (executor observably gone) or keep it.
 * PURE: all observable facts arrive via the `executorGone` probe — this function itself never runs
 * git/ps, so tests inject deterministic verdicts.
 *
 * AC7: a record whose startedAtMs is LATER than the task's earliest known WORK commit (the branch's
 * first own commit or its merge into master — see `firstKnownCommitMs`) is a backfilled/distorted
 * `--task-start` — marked `startedAtMsUnreliable` in both the closed and kept outputs; such records
 * never enter throughput stats (see aggregate's `firstKnownCommitMsByTask` handling).
 *
 * @param {Array<{taskId:string, runId:string, startedAtMs:number}>} inProgress — from aggregate()
 * @param {object} [opts]
 * @param {(rec: {taskId:string, runId:string, startedAtMs:number}) => {gone:boolean, reason?:string|null}} [opts.executorGone]
 *   — observable-executor probe. Default: { gone:false, reason:"no-executor-probe" } — never close
 *   without evidence.
 * @param {(taskId:string) => number|null} [opts.firstKnownCommitMs] — AC7 annotation probe.
 * @returns {{closed: Array<{taskId:string, runId:string, startedAtMs:number, startedAtMsUnreliable:boolean, outcome:string, reconcileReason:string}>, kept: Array<{taskId:string, runId:string, startedAtMs:number, startedAtMsUnreliable:boolean, keepReason:string|null}>}}
 */
export function reconcileInFlight(inProgress, { executorGone, firstKnownCommitMs = null } = {}) {
  const closed = [];
  const kept = [];
  for (const rec of inProgress ?? []) {
    const firstCommit = firstKnownCommitMs ? firstKnownCommitMs(rec.taskId) : null;
    const startedAtMsUnreliable =
      firstCommit != null && typeof rec.startedAtMs === "number" && rec.startedAtMs > firstCommit;
    const verdict = executorGone ? executorGone(rec) : { gone: false, reason: "no-executor-probe" };
    const base = { taskId: rec.taskId, runId: rec.runId, startedAtMs: rec.startedAtMs, startedAtMsUnreliable };
    if (verdict.gone) {
      closed.push({ ...base, outcome: "abandoned", reconcileReason: verdict.reason ?? "executor-gone" });
    } else {
      kept.push({ ...base, keepReason: verdict.reason ?? null });
    }
  }
  closed.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  kept.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  return { closed, kept };
}

/**
 * The production observable-executor probe wired by `--reconcile`. Checks in priority order:
 *   1. process alive          → KEEP (a live process carrying the runId needle)
 *   2. subagent transcript    → KEEP (brief-phase impl subagent — dispatched, no worktree yet; its
 *                               process cmdline carries no runId, so only the transcript proves it)
 *   3. branch merged          → CLOSE (work landed; the executor that was building it is done)
 *   4. none of the above      → CLOSE (no process, no transcript, branch not merged ⇒ dispatch gone)
 * Presence (process / transcript) ALWAYS trumps absence — never close a record whose dispatch is
 * still observably running. The `worktreeExists`/worktree-present probe is RETIRED
 * (gap-inflight-states-missing-impl-complete-event): a worktree is pure implementation detail, never
 * a concurrency-accounting signal — the impl-complete event is the state record. Never consults
 * wall-clock age — see the file-header note.
 * @param {string} root
 * @returns {(rec: {taskId:string, runId:string}) => {gone:boolean, reason:string}}
 */
export function makeDefaultExecutorGone(root) {
  return (rec) => {
    if (processAlive(rec.runId)) return { gone: false, reason: "process-alive" };
    if (subagentTranscriptAlive(root, rec.taskId)) return { gone: false, reason: "subagent-transcript-alive" };
    // gap-inflight-states-missing-impl-complete-event: the `worktreeExists` probe is RETIRED — a
    // worktree is pure implementation detail (where code lives), never a concurrency-accounting
    // signal. The impl-complete event is the state record, not the worktree's presence. So an open
    // worktree no longer KEEPs a record alive in --reconcile.
    if (isBranchMerged(root, rec.taskId)) return { gone: true, reason: "branch-merged" };
    return { gone: true, reason: "no-observable-executor" };
  };
}

// ── Closed-bracket-but-live executor detection (gap-closed-bracket-leaves-live-agent-consuming-slots) ──
//
// REVERSE-direction bracket-lifecycle defect. The known four bracket defects are "bracket should
// close but didn't" (a `--task-end` never written leaves a stale `inProgress` entry — handled by
// `--reconcile`, which closes a bracket only when the executor is observably gone). THIS direction is
// the OPPOSITE: the bracket CLOSED (`--task-end` written, the record left `inProgress`) but the
// executor PROCESS is still observably present (open worktree / live process) — the agent is still
// running (or not yet reaped) while slot accounting already reads the slot as free. Bracket-close ≠
// agent-exit; the two are independent. A closed-bracket-but-live agent consumes a concurrency slot
// INVISIBLY — a new dispatch could land in a slot that is actually busy.
//
// The detector scans CLOSED brackets (completed start+end pairs) with the SAME observable-presence
// signals `--reconcile` uses on OPEN brackets (worktree open / process alive). Any closed-bracket
// task whose executor is still observably present is a "closed bracket but live agent" — its slot is
// NOT free and must be counted as occupied (AC2/AC3).

/**
 * Detect closed-bracket-but-live agents: completed (start+end) telemetry records whose executor is
 * STILL observably present. PURE: all observable facts arrive via the injected `executorPresent`
 * probe — this function never runs git/ps, so tests inject deterministic verdicts.
 * @param {Array<{taskId:string, runId?:string|null}>} completed — closed-bracket records (the
 *   report's tasks + reconciled + unreliable arrays — start+end pairs that left `inProgress`).
 * @param {object} [opts]
 * @param {(rec: {taskId:string, runId?:string|null}) => {present:boolean, reason?:string|null}} [opts.executorPresent]
 *   — observable-executor presence probe. Default: { present:false, reason:"no-executor-present-probe" }
 *   — never flag a closed bracket as occupied without evidence (fail-closed toward free only on
 *   verified absence).
 * @returns {Array<{taskId:string, runId:string|null, reason:string}>}
 */
export function detectClosedButLive(completed, { executorPresent } = {}) {
  const out = [];
  for (const rec of completed ?? []) {
    if (!rec || !rec.taskId) continue;
    const verdict = executorPresent ? executorPresent(rec) : { present: false, reason: "no-executor-present-probe" };
    if (verdict.present) {
      out.push({ taskId: rec.taskId, runId: rec.runId ?? null, reason: verdict.reason ?? "executor-present" });
    }
  }
  out.sort((a, b) => a.taskId.localeCompare(b.taskId) || (a.runId ?? "").localeCompare(b.runId ?? ""));
  return out;
}

/**
 * The production observable-presence probe for closed-bracket detection (wired by the
 * `--slot-status` / `--slots` / `--report` CLIs). Same presence signals `--reconcile` uses on OPEN
 * brackets, applied to CLOSED brackets:
 *   1. worktree open   → PRESENT (dispatch environment still on disk — the agent is still working or
 *                        not yet reaped; the slot must NOT be treated as free)
 *   2. process alive   → PRESENT (a live process still carries this runId)
 *   3. neither         → not present (bracket closed AND dispatch environment gone ⇒ slot genuinely
 *                        free)
 * Absence of a positive signal is NEVER treated as "present" — fail-closed toward reporting the slot
 * as busy while any evidence of occupancy remains.
 * @param {string} root
 * @returns {(rec: {taskId:string, runId?:string|null}) => {present:boolean, reason:string}}
 */
export function makeDefaultExecutorPresent(root) {
  // BATCHED (gap-fast-mode-telemetry-hangs-on-verification-round-growth): the reverse-direction
  // closed-bracket scan calls this per CLOSED bracket, and the per-call probes — `worktreeExists`
  // (a `git worktree list --porcelain` subprocess) + `processAlive` (a full /proc scan) — made it
  // O(closed brackets × (git + /proc)) ≈ 10s at ~380 completed tasks. Snapshot both ONCE (the open
  // worktree branch set, and the live-process cmdlines), then answer every bracket from memory.
  // Fail-closed toward "free" exactly as before: an unreadable worktree list / /proc ⇒ no positive
  // signal, so the report degrades to the forward-only view rather than a false occupied slot.
  // Shape-aware (gap-task-branch-prefix-assumption-...): resolve each open worktree to its taskId via
  // the shared helper, so a bare-`<id>` branch worktree is present too — ⛔ not a raw
  // `refs/heads/task/<id>` string match on the branch ref.
  const openTaskIds = new Set();
  try {
    const taskIdSet = new Set(listTaskIds(root));
    for (const wt of listWorktrees(root)) {
      const id = taskIdFromWorktree(wt, taskIdSet);
      if (id) openTaskIds.add(id);
    }
  } catch (_) { /* unreadable worktree list — no worktree-present signal */ }
  const procCmdlines = snapshotProcCmdlines();
  return (rec) => {
    if (rec.taskId && openTaskIds.has(rec.taskId)) return { present: true, reason: "worktree-present" };
    if (rec.runId && processAliveInCmdlines(procCmdlines, rec.runId)) return { present: true, reason: "process-alive" };
    return { present: false, reason: "no-present-signal" };
  };
}

// ── Non-task subagent in-flight count (gap-telemetry-underreport-nontask-subagents-not-counted-in-slots) ──
//
// The UNDER-REPORT direction of the brackets-vs-subagents defect. The slot view above counts brackets
// whose executor is observably present — but an INVESTIGATION-type subagent (a `general-purpose` /
// `Explore` / `Plan` dispatch with no --task-start bracket) never enters the bracket store at all, so
// `real_in_flight` reads 0 while an actual subagent burns CPU. The inner's state self-check ① read
// `realInFlight ≤ cap` and judged free slots that were not free (real concurrency was brackets + the
// running investigation subagent).
//
// The fix does NOT put investigation subagents into task brackets (wrong semantics — they are not
// tasks). Instead `--slots`/`--slot-status` report a separate `subagentsInFlight` count of non-task
// subagent PROCESSES, and the REAL concurrency is `realInFlight + subagentsInFlight` — which is what
// the state self-check ① must compare against the cap. The classification follows the Contract's
// measure: `pgrep -af "general-purpose|Explore|Plan" | grep -v pgrep | grep -v "bash -c" | wc -l`.

/** A process cmdline that identifies a non-task subagent (Contract measure pattern). Case-sensitive: a lowercase "plan" in a path must not match. */
export const SUBAGENT_CMDLINE_RE = /general-purpose|Explore|Plan/;

/**
 * Marker substrings in the telemetry CLI's own cmdline that must never be counted as a subagent
 * (the `pgrep -f` self-match trap CLAUDE.md documents). The meter must not count itself as measured.
 */
export const TELEMETRY_SELF_CMDLINE_MARKERS = ["fast-mode-telemetry.ts", "--slots", "--slot-status"];

/**
 * Count non-task subagent processes from a list of process cmdlines. PURE: takes the process list,
 * so tests inject deterministic payloads instead of scanning the live machine.
 *
 * Exclusions mirror the Contract's pipeline:
 *   - `pgrep`-matching lines and `bash -c` wrapper lines are skipped (the `grep -v` legs);
 *   - the telemetry CLI's own processes are skipped (never count the meter as the measured);
 *   - any cmdline carrying a subagent role token (general-purpose / Explore / Plan) counts.
 *
 * @param {Array<string>} cmdlines — each process's cmdline (NUL-joined /proc/<pid>/cmdline, or
 *   pgrep -af output lines). Absent/null ⇒ 0.
 * @returns {number}
 */
export function countNonTaskSubagents(cmdlines) {
  let n = 0;
  for (const cmd of cmdlines ?? []) {
    if (typeof cmd !== "string" || cmd === "") continue;
    if (cmd.includes("pgrep") || cmd.includes("bash -c")) continue;
    if (TELEMETRY_SELF_CMDLINE_MARKERS.some((m) => cmd.includes(m))) continue;
    if (SUBAGENT_CMDLINE_RE.test(cmd)) n++;
  }
  return n;
}

/**
 * Scan /proc for live non-task subagent processes. Best-effort: a per-pid read failure is skipped;
 * /proc unavailable (non-Linux, sandbox) → 0 (never a positive count from an unavailable source).
 * @returns {number}
 */
export function scanNonTaskSubagents() {
  const cmdlines = [];
  try {
    const procs = fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d));
    for (const pid of procs) {
      try {
        const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
        cmdlines.push(cmd);
      } catch (_) { /* pid exited mid-scan; skip */ }
    }
  } catch (_) { /* /proc unavailable (non-Linux, sandbox) → no count */ }
  return countNonTaskSubagents(cmdlines);
}

/**
 * The subagent in-flight count the --slots/--slot-status CLIs report. `QUAY_TELEMETRY_SUBAGENTS`
 * (a non-negative integer) OVERRIDES the live /proc scan — the deterministic injection the scoped
 * tests use so slot arithmetic never depends on what else happens to be running on the machine at
 * test time. Unset ⇒ real scan.
 * @returns {number}
 */
export function readSubagentsInFlight() {
  const envVal = process.env.QUAY_TELEMETRY_SUBAGENTS;
  if (envVal !== undefined && envVal !== "") {
    const n = Number(envVal);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return scanNonTaskSubagents();
}

// ── Slot status (gap-telemetry-brackets-vs-subagents-no-slot-visibility) ─────────────────────────────
//
// `--slot-status` exposes the CONCURRENCY-SLOT view of the telemetry store as a PURE READ (like
// `--report`, it never writes a file, so a poll cannot dirty the tree and deadlock
// restart-readiness-check.sh). The slot view is the fix for "telemetry brackets ≠ real subagents":
// the raw `inProgress[]` counts brackets (a `--task-start` written, `--task-end` not yet), which
// includes red-window leftovers — phantoms whose executor is observably gone (crash killed the
// subagent and `--task-end` never came). A 5-bracket store with 1 live agent reads as "5 in flight"
// in `--report`, which is what made the state self-check item ① vacuous (`5 ≤ cap 3` false-RED a
// healthy 1-agent state, and `0` always-true when the store only ever holds phantoms).
//
// The slot view applies the SAME observable-executor probe `--reconcile` uses (process alive /
// worktree open → KEEP; branch merged / nothing → CLOSE) as a DRY RUN — nothing is written — and
// reports:
//   in_progress_total  — raw bracket count (`--report` inProgress.length).
//   stale_brackets     — brackets whose executor is observably gone (`--reconcile` would close them).
//   real_in_flight     — brackets whose executor is still present (the REAL concurrency).
//   slots_free         — max(0, cap − real_in_flight): the "how many slots are idle" number that was
//                        previously invisible to both layers.
//   brackets_reflect_subagents — invariant: in_progress_total === real_in_flight. false ⇒ stale
//                        brackets exist (reconcile them) or the --task-start/--task-end pair was not
//                        called in the dispatch path (AC4).
//
// AC5 regression shape: 5 red-window leftover brackets + 1 real agent with cap 3 ⇒ stale_brackets 5,
// real_in_flight 1, slots_free 2 — visible as "2 slots idle", NOT "full" (raw 6 > cap) and NOT
// "empty" (0 in flight).
//
// cap is an INPUT (--cap, the effective_cap from cap-from-gate.sh at the dispatch decision point).
// The default is a degraded fallback for a caller that does not pass one — a separate slot-status
// quantity, NOT the dispatch cap (which now derives from driver-config's single source).

/** Degraded fallback cap for --slot-status when no --cap is passed (a separate slot-status fallback,
 *  ⛔ NOT the dispatch cap — that derives from driver-config's defaultDriverConfig().worker.cap).
 *  concurrency-default-fallback: degraded fallback (declared per
 *  gap-concurrency-literal-only-at-definition-points; the single source is QUAY_MAX_TASK_SUBAGENTS
 *  once gap-single-flight-lock-2-slot-concurrent-suites lands). */
export const SLOT_STATUS_CAP_DEFAULT = 3;

/**
 * Reconcile compliance (gap-reconcile-step-skipped-no-compliance-product, C17 shape): the A13 rule
 * "stale_brackets > 0 ⇒ run --reconcile" previously had NO product separating 守 from 不守 — a tick
 * that observed stale_brackets > 0 and skipped --reconcile left no observable trace (the 04:01
 * incident: realConcurrency=8 residual occupancy written, --reconcile never run). This is that
 * product: `stale_brackets > 0` and no --reconcile invocation recorded in the same/adjacent round
 * (the RECONCILE_COMPLIANCE_WINDOW_MS proximity window) ⇒ non-compliant. When stale_brackets === 0
 * there is nothing to reconcile ⇒ always compliant regardless of the invocation log.
 *
 * PURE: all observable facts arrive as args — never reads the log itself (callers inject
 * `lastReconcileAtMs`), so tests can assert deterministic verdicts.
 * @param {number} staleBrackets — the count `--reconcile` would close (executor observably gone).
 * @param {number|null} lastReconcileAtMs — most recent --reconcile invocation's atMs, or null.
 * @param {number} [nowMs] — default Date.now().
 * @returns {{compliant:boolean, reason:string}} — reason ∈
 *   no-stale-brackets | stale-but-no-reconcile-invocation | reconcile-invoked-recently |
 *   stale-and-last-reconcile-stale
 */
export function computeReconcileCompliance(staleBrackets, lastReconcileAtMs, nowMs = Date.now()) {
  const stale = Number.isFinite(staleBrackets) && staleBrackets > 0 ? staleBrackets : 0;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (stale === 0) {
    return { compliant: true, reason: "no-stale-brackets" };
  }
  if (lastReconcileAtMs == null) {
    return { compliant: false, reason: "stale-but-no-reconcile-invocation" };
  }
  if (now - lastReconcileAtMs <= RECONCILE_COMPLIANCE_WINDOW_MS) {
    return { compliant: true, reason: "reconcile-invoked-recently" };
  }
  return { compliant: false, reason: "stale-and-last-reconcile-stale" };
}

/**
 * Compute the slot view of an in-flight set. PURE: all observable facts arrive via the injected
 * `executorGone` probe (default: no-executor-probe, keep everything) so tests can inject
 * deterministic verdicts without faking processes/git. Reuses `reconcileInFlight` — the same
 * classification `--reconcile` would write, but computed without writing anything.
 *
 * REVERSE-DIRECTION DIMENSION (gap-closed-bracket-leaves-live-agent-consuming-slots): the forward
 * reconcile pass (`executorGone`) only sees OPEN brackets. A CLOSED bracket (`--task-end` written)
 * whose executor is still observably present is invisible to it — the slot would read free while a
 * live agent burns CPU. `completed` + `executorPresent` close that gap: every closed-bracket record
 * whose executor is still present counts toward `occupied_slots`, so `slots_free` never offers a
 * slot that an actually-busy process still holds (AC3 negative control). With no `completed` array
 * the reverse dimension is a no-op (byte-identical to the pre-fix forward-only view).
 *
 * @param {Array<{taskId:string, runId:string, startedAtMs:number}>} inProgress — from aggregate()
 * @param {object} [opts]
 * @param {number} [opts.cap] — concurrency cap (effective_cap from cap-from-gate.sh); default
 *   SLOT_STATUS_CAP_DEFAULT.
 * @param {(rec: {taskId:string, runId:string, startedAtMs:number}) => {gone:boolean, reason?:string|null}} [opts.executorGone]
 *   — observable-executor probe, same contract as reconcileInFlight (FORWARD: open brackets).
 * @param {Array<{taskId:string, runId?:string|null}>} [opts.completed] — closed-bracket records
 *   (report tasks + reconciled + unreliable — start+end pairs that left inProgress). Absent/empty ⇒
 *   the reverse dimension contributes nothing (pre-fix behavior).
 * @param {(rec: {taskId:string, runId?:string|null}) => {present:boolean, reason?:string|null}} [opts.executorPresent]
 *   — closed-bracket executor-presence probe (REVERSE). Default: no-executor-present-probe — never
 *   flag a closed bracket as occupied without evidence.
 * @param {(taskId:string) => number|null} [opts.firstKnownCommitMs] — AC7 annotation probe.
 * @param {number} [opts.subagentsInFlight] — non-task subagent PROCESSES in flight (no bracket —
 *   investigation-type subagents, gap-telemetry-underreport-nontask-subagents-not-counted-in-slots).
 *   Default 0. These are NOT brackets and are counted on top of real_in_flight: real concurrency =
 *   real_in_flight + subagents_in_flight, and they occupy slots (slots_free must never offer a slot
 *   an actually-busy investigation subagent holds).
 * @param {number|null} [opts.lastReconcileAtMs] — most recent --reconcile invocation's atMs
 *   (gap-reconcile-step-skipped-no-compliance-product, C17 compliance product). Default null.
 * @param {number} [opts.nowMs] — wall-clock for the compliance proximity window. Default Date.now().
 * @param {Array<{taskId:string, path:string, branch:string}>} [opts.worktreeLeaks] — merged-task
 *   worktrees still present (gap-worktree-leak-after-fan-in-occupies-slot-permanently). Default [].
 *   A leak is a worktree whose task branch has already been merged (the work landed) but the
 *   worktree was never removed — it permanently occupies a concurrency slot. The COMPLIANCE verdict
 *   (`worktree_leak_compliant`) fails exactly when `occupied_slots > cap` AND leaks exist (AC4).
 * @returns {{cap:number, in_progress_total:number, stale_brackets:number, real_in_flight:number,
 *   subagents_in_flight:number, real_concurrency:number, closed_but_live_agents:Array<object>,
 *   worktree_leaks:Array<object>, worktree_leaks_count:number, worktree_leak_compliant:boolean,
 *   occupied_slots:number, slots_free:number, slot_state:"free"|"full",
 *   brackets_reflect_subagents:boolean, closed_brackets_reflect_processes:boolean,
 *   last_reconcile_at_ms:number|null, reconcile_compliant:boolean, reconcile_compliant_reason:string,
 *   closed:Array<object>, kept:Array<object>}}
 */
export function analyzeSlotStatus(inProgress, { cap = SLOT_STATUS_CAP_DEFAULT, executorGone, completed = [], executorPresent, firstKnownCommitMs = null, subagentsInFlight = 0, worktreeLeaks = [], lastReconcileAtMs = null, nowMs = Date.now() } = {}) {
  const { closed, kept } = reconcileInFlight(inProgress ?? [], { executorGone, firstKnownCommitMs });
  const realInFlight = kept.length;
  const closedButLive = detectClosedButLive(completed, { executorPresent });
  const nonTaskSubagents = Number.isFinite(subagentsInFlight) && subagentsInFlight > 0 ? Math.floor(subagentsInFlight) : 0;
  const realConcurrency = realInFlight + nonTaskSubagents;
  const occupiedSlots = realConcurrency + closedButLive.length;
  const slotsFree = Math.max(0, cap - occupiedSlots);
  const leaks = Array.isArray(worktreeLeaks) ? worktreeLeaks : [];
  const worktreeLeakCompliant = !(occupiedSlots > cap && leaks.length > 0);
  const reconcile = computeReconcileCompliance(closed.length, lastReconcileAtMs, nowMs);
  return {
    cap,
    in_progress_total: (inProgress ?? []).length,
    stale_brackets: closed.length,
    real_in_flight: realInFlight,
    subagents_in_flight: nonTaskSubagents,
    real_concurrency: realConcurrency,
    closed_but_live_agents: closedButLive,
    worktree_leaks: leaks,
    worktree_leaks_count: leaks.length,
    worktree_leak_compliant: worktreeLeakCompliant,
    occupied_slots: occupiedSlots,
    slots_free: slotsFree,
    slot_state: slotsFree > 0 ? "free" : "full",
    brackets_reflect_subagents: (inProgress ?? []).length === realInFlight,
    closed_brackets_reflect_processes: closedButLive.length === 0,
    last_reconcile_at_ms: lastReconcileAtMs,
    reconcile_compliant: reconcile.compliant,
    reconcile_compliant_reason: reconcile.reason,
    closed,
    kept,
  };
}

/**
 * Human-readable slot-status lines for --slot-status (without --json).
 */
function printHumanSlotStatus(slot) {
  console.log(`slot status (generated ${new Date().toISOString()})`);
  console.log(`  cap: ${slot.cap}`);
  console.log(`  in-progress brackets (raw --report inProgress): ${slot.in_progress_total}`);
  console.log(`  stale brackets (reconcile would close, executor observably gone): ${slot.stale_brackets}`);
  console.log(`  real in-flight (open-bracket executor still present): ${slot.real_in_flight}`);
  console.log(`  non-task subagents in-flight (no bracket — investigation subagents, Contract pgrep): ${slot.subagents_in_flight}`);
  console.log(`  real concurrency (real in-flight + non-task subagents): ${slot.real_concurrency}`);
  console.log(`  closed-bracket-but-live agents (bracket closed, executor still present): ${slot.closed_but_live_agents.length}`);
  for (const c of slot.closed_but_live_agents) {
    console.log(`    ${c.taskId} (${c.reason})`);
  }
  console.log(`  occupied slots (real concurrency + closed-but-live): ${slot.occupied_slots}`);
  console.log(`  slots free: ${slot.slots_free} (slot_state ${slot.slot_state})`);
  console.log(`  worktree leaks (branch merged, worktree still present): ${slot.worktree_leaks_count}`);
  for (const l of slot.worktree_leaks) {
    console.log(`    ${l.taskId} (${l.path})`);
  }
  console.log(`  worktree-leak compliance (occupied>cap AND leaks ⇒ NON-COMPLIANT): ${slot.worktree_leak_compliant ? "COMPLIANT" : "NON-COMPLIANT"}`);
  console.log(`  brackets reflect subagents: ${slot.brackets_reflect_subagents ? "YES" : "NO (stale brackets or missing --task-end)"}`);
  console.log(`  reconcile compliant: ${slot.reconcile_compliant ? "YES" : `NO — ${slot.reconcile_compliant_reason}`}`);
  if (!slot.reconcile_compliant) {
    console.log(`    stale_brackets > 0 but no --reconcile invocation recorded in the last window; run '--reconcile' to close them (gap-reconcile-step-skipped-no-compliance-product)`);
  }
  if (slot.closed_but_live_agents.length > 0) {
    console.log(`  closed brackets reflect processes: NO — ${slot.closed_but_live_agents.length} closed-bracket agent(s) still present (bracket-close ≠ agent-exit); their slots are NOT free`);
  }
  if (!slot.brackets_reflect_subagents) {
    console.log(`  run '--reconcile' to close the ${slot.stale_brackets} stale bracket(s); if a real in-flight task has NO bracket, its --task-start was never called (AC4)`);
  }
}

// ── Committed aggregate ──────────────────────────────────────────────────────────────────────────────

/**
 * Write the committed roll-up snapshot under `<root>/milestones/fast-mode-telemetry/<date>.json`.
 * @param {object} report
 * @param {string} root
 * @param {string} [dateStr] — YYYY-MM-DD; defaults to today's UTC date
 * @returns {string} — the file path written
 */
export function writeAggregateReport(report, root, dateStr = new Date().toISOString().slice(0, 10)) {
  const dir = path.join(root, "milestones", "fast-mode-telemetry");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${dateStr}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2) + "\n", "utf8");
  return file;
}

// ── Human-readable report ────────────────────────────────────────────────────────────────────────────

/**
 * Human-readable report. aggFile is only shown when it was actually written (i.e. from
 * --snapshot). --report passes null — it is pure-read and must NOT claim a write.
 */
function printHumanReport(report, aggFile) {
  console.log(`fast-mode telemetry report (generated ${report.generatedAt})`);
  if (report.since) console.log(`since: ${report.since}`);
  console.log(`completed tasks: ${report.tasks.length}`);
  for (const t of report.tasks) {
    // fanInCommit (gap-task-telemetry-6-percent-join): the fan-in merge commit sha, when the end
    // event recorded one — the mechanical taskId → git traceability link.
    const fanPart = t.fanInCommit ? `  ${String(t.fanInCommit).slice(0, 12)}` : "";
    console.log(`  ${String(t.taskId).padEnd(40)} ${t.minutes.toFixed(1).padStart(8)}m  ${t.outcome ?? "null"}${fanPart}`);
  }
  console.log(`mean minutes/task: ${report.meanMinutes.toFixed(2)}`);
  console.log(`median minutes/task: ${report.medianMinutes.toFixed(2)}`);
  console.log(`tasks per hour (throughput, count/window-hours): ${report.tasksPerHour.toFixed(2)}`);
  console.log(`serial-equivalent per hour (60/mean; NOT throughput, unrelated to concurrency): ${report.serialEquivalentPerHour.toFixed(2)}`);
  console.log(`window: ${report.windowStart ?? "null"} → ${report.windowEnd ?? "null"} (${report.windowHours.toFixed(2)}h)`);
  console.log(`halted time (subtracted from window, AC2): ${(report.haltedHours ?? 0).toFixed(2)}h`);
  if (report.orphaned.length) {
    console.log(`orphaned (end without start): ${report.orphaned.length}`);
    for (const o of report.orphaned) console.log(`  ${o.taskId} (runId ${o.runId}, outcome ${o.outcome})`);
  }
  if (report.inProgress.length) {
    console.log(`in-progress (start without end): ${report.inProgress.length}`);
    for (const p of report.inProgress) {
      const unrel = p.startedAtMsUnreliable ? " [startedAtMs-unreliable]" : "";
      console.log(`  ${p.taskId} (runId ${p.runId})${unrel}`);
    }
  }
  // Reconcile-aware real in-flight (gap-telemetry-brackets-vs-subagents-no-slot-visibility):
  // the raw bracket count does NOT reflect real concurrency (stale red-window brackets); realInFlight
  // = brackets whose executor is observably present. This is the number the state self-check ① reads.
  console.log(`real in-flight (reconcile-aware, executor present): ${report.realInFlight ?? report.inProgress.length} of ${report.inProgress.length} brackets`);
  // Closed-bracket-but-live agents (gap-closed-bracket-leaves-live-agent-consuming-slots): a CLOSED
  // bracket whose executor is still observably present (worktree open / process alive) occupies a
  // slot invisibly — bracket-close ≠ agent-exit. These are the reverse-direction phantom: the slot
  // view must NOT read them as free.
  if ((report.closedButLive ?? []).length) {
    console.log(`closed-bracket-but-live agents (bracket closed, executor still present): ${report.closedButLive.length}`);
    for (const c of report.closedButLive) console.log(`  ${c.taskId} (runId ${c.runId ?? "?"}, ${c.reason})`);
  }
  if (typeof report.occupiedSlots === "number") {
    console.log(`occupied slots (real in-flight + closed-but-live): ${report.occupiedSlots}`);
  }
  // Reconcile-closed phantom records (gap-a-crash-leaves-phantom-in-flight-tasks...): real events
  // preserved, but never counted as completed tasks.
  if ((report.reconciled ?? []).length) {
    console.log(`reconciled (phantom, executor observably gone): ${report.reconciled.length}`);
    for (const r of report.reconciled) console.log(`  ${r.taskId} (runId ${r.runId}, ${r.reconcileReason})`);
  }
  // Backfilled/distorted starts (AC7): excluded from throughput numerator and denominator.
  if ((report.unreliable ?? []).length) {
    console.log(`unreliable (startedAtMs-unreliable, excluded from throughput): ${report.unreliable.length}`);
    for (const u of report.unreliable) console.log(`  ${u.taskId} (runId ${u.runId})`);
  }
  // Defers (gap-over90-clock-measures-queue-time-not-work-time): brackets closed on a touches-overlap
  // defer — the queue segment excluded from OVER90 AND from throughput. A task listed here was NOT
  // completed; it waits in the queue and will be re-`--task-start`ed when work begins.
  if ((report.deferred ?? []).length) {
    console.log(`deferred (bracket closed on defer, excluded from OVER90 + throughput): ${report.deferred.length}`);
    for (const d of report.deferred) {
      console.log(`  ${d.taskId} (runId ${d.runId}, bracket open ${d.minutes.toFixed(1)}m before defer-close)`);
    }
  }
  // Blocked-wait (dead-time) metrics — gap-no-explicit-blocked-signal-from-inner-layer (AC7).
  if ((report.blocked ?? []).length) {
    console.log(`blocked-wait periods: ${report.blocked.length}`);
    for (const b of report.blocked) {
      console.log(`  ${String(b.taskId).padEnd(40)} ${b.reason ?? "null"} ${(b.durationMs / 60_000).toFixed(1).padStart(8)}m`);
    }
  }
  console.log(`cumulative blocked (dead) time: ${((report.totalBlockedMs ?? 0) / 60_000).toFixed(2)} min`);
  console.log(`longest single blocked wait: ${((report.longestBlockedMs ?? 0) / 60_000).toFixed(2)} min`);
  if (aggFile) console.log(`aggregate snapshot written: ${aggFile}`);
}

// ── CLI entry point ──────────────────────────────────────────────────────────────────────────────────

const usage = `fast-mode-telemetry.ts — fast-mode (direct) execution metering (gap-fast-mode-no-telemetry)

Usage:
  node --experimental-strip-types fast-mode-telemetry.ts --task-start --taskId <id> [--root <dir>]
  node --experimental-strip-types fast-mode-telemetry.ts --task-end --taskId <id> --runId <r> --outcome <done|needs-human|abandoned|deferred> [--fanInCommit <sha>] [--root <dir>]  (--fanInCommit overrides the auto-looked-up fan-in commit sha)
  node --experimental-strip-types fast-mode-telemetry.ts --impl-complete --taskId <id> [--runId <r>] [--root <dir>]  (the third lifecycle event: impl done, awaiting land; --runId optional — auto-resolved from the open bracket when omitted)
  node --experimental-strip-types fast-mode-telemetry.ts --run-id-for --taskId <id> [--root <dir>]     (PURE READ — the open bracket's runId for the A6 fan-in merge message)
  node --experimental-strip-types fast-mode-telemetry.ts --halt-start [--atMs <iso>] [--reason <str>] [--root <dir>]   (record a .halt placement)
  node --experimental-strip-types fast-mode-telemetry.ts --halt-end   [--atMs <iso>] [--root <dir>]                    (record a .halt removal)
  node --experimental-strip-types fast-mode-telemetry.ts --report [--since <iso>] [--json] [--root <dir>]   (PURE READ — never writes)
  node --experimental-strip-types fast-mode-telemetry.ts --slot-status [--cap <n>] [--json] [--root <dir>] (PURE READ — slot view: real in-flight + non-task subagents vs stale brackets vs closed-but-live agents vs slots free; carries reconcile_compliant)
  node --experimental-strip-types fast-mode-telemetry.ts --report [--since <iso>] [--json] [--root <dir>]   (PURE READ — never writes; carries reconcilable/realInFlight/closedButLive/occupiedSlots)
  node --experimental-strip-types fast-mode-telemetry.ts --snapshot [--since <iso>] [--json] [--root <dir>] (writes the committed aggregate)
  node --experimental-strip-types fast-mode-telemetry.ts --slots [--cap N] [--json] [--root <dir>]          (PURE READ slot visibility: brackets vs real in-flight + non-task subagents vs closed-but-live; carries reconcileCompliant)
  node --experimental-strip-types fast-mode-telemetry.ts --reconcile [--json] [--root <dir>]  (close in-flight records whose executor is observably gone — WRITES an end event per close + records the invocation timestamp)`;

/**
 * Read every event and build the report-with-meta shape. Shared by --report and --snapshot so
 * both paths compute the SAME object from the SAME events — the persisted snapshot cannot diverge
 * from a same-moment --report (AC4). PURE READ: never writes any file. Throws on a bad --since
 * or an unreadable event store.
 * @param {string} root
 * @param {string|null} sinceArg
 * @returns {Promise<{report: object}>}
 */
async function loadAndAggregate(root, sinceArg) {
  let sinceMs = null;
  if (sinceArg) {
    sinceMs = Date.parse(sinceArg);
    if (Number.isNaN(sinceMs)) throw new Error(`invalid --since "${sinceArg}" (expected an ISO timestamp)`);
  }
  const events = [];
  for await (const e of readAllEvents(root)) events.push(e);
  const haltEvents = readHaltEvents(root);
  // AC7 (gap-a-crash-leaves-phantom-in-flight-tasks...): the report annotates backfilled starts
  // (startedAtMs later than the task's first known commit) as `startedAtMsUnreliable` and excludes
  // them from throughput — the same probe --reconcile uses. Best-effort; no git → no annotation.
  const firstKnownCommitMsByTask = makeFirstKnownCommitMsByTask(root);
  // nowMs = Date.now(): a live report's window extends to the current instant (AC1's window end).
  const report = aggregate(events, { sinceMs, nowMs: Date.now(), haltEvents, firstKnownCommitMsByTask });
  // Reconcile-aware slot visibility (gap-telemetry-brackets-vs-subagents-no-slot-visibility).
  // `--report` is PURE READ, so this is a DRY-RUN verdict: which inProgress brackets WOULD be closed
  // by `--reconcile` (executor observably gone — process dead / worktree gone / branch merged),
  // WITHOUT writing end events. `realInFlight` = brackets whose executor is still present — the
  // number that reflects REAL concurrency, as opposed to the raw bracket count that made the state
  // self-check ① a vacuous `≤ cap` check (5 stale red-window brackets ≠ 1 real subagent). Fail-closed:
  // a probe failure leaves realInFlight = raw count (never understate in-flight).
  let reconcilable = [];
  let realInFlight = report.inProgress.length;
  try {
    const { closed } = reconcileInFlight(report.inProgress, {
      executorGone: makeDefaultExecutorGone(root),
      firstKnownCommitMs: (taskId) => firstKnownCommitMsByTask(taskId),
    });
    reconcilable = closed;
    realInFlight = report.inProgress.length - closed.length;
  } catch (_) {
    reconcilable = [];
    realInFlight = report.inProgress.length;
  }
  // REVERSE-DIRECTION DIMENSION (gap-closed-bracket-leaves-live-agent-consuming-slots): CLOSED
  // brackets (completed start+end pairs) whose executor is STILL observably present are invisible to
  // the forward reconcile pass above (which only sees OPEN brackets). They still occupy a slot — a
  // closed bracket does NOT mean the agent process exited. Fail-closed: a probe failure leaves the
  // reverse dimension empty (the report degrades to the forward-only view, never a false occupied).
  let closedButLive = [];
  try {
    const completed = [
      ...(report.tasks ?? []),
      ...(report.reconciled ?? []),
      ...(report.unreliable ?? []),
    ];
    closedButLive = detectClosedButLive(completed, { executorPresent: makeDefaultExecutorPresent(root) });
  } catch (_) {
    closedButLive = [];
  }
  return {
    report: {
      generatedAt: new Date().toISOString(),
      since: sinceArg ?? null,
      ...report,
      reconcilable,
      realInFlight,
      closedButLive,
      occupiedSlots: realInFlight + closedButLive.length,
    },
  };
}

/**
 * FAST slot view (QUAY_TELEMETRY_FAST_SLOTS=1) — the occupancy.in_flight source accounting-emit.ts's
 * autoOccupancy uses (task gap-ac39-accounting-emit-layer, AC3: occupancy.in_flight 三层统一).
 *
 * The full `loadAndAggregate` is heavy in a large workspace: it annotates EVERY task's throughput
 * with git history lookups (makeFirstKnownCommitMsByTask — measured ~20s at 369 tasks) and
 * reverse-scans every closed bracket for closed-but-live agents (detectClosedButLive — ~10s). Slot
 * VISIBILITY only needs the open-bracket reconcile (few brackets) + non-task subagents; both heavy
 * annotations are irrelevant to `realConcurrency`, the number the accounting-emit occupancy reads.
 * Skipping them makes the per-tick in_flight read ~0.6s instead of ~30s.
 *
 * Output contract is a SUBSET of the full --slots view with the same core fields: realInFlight /
 * realConcurrency / reconcileCompliant are computed identically; `closedButLive` is empty (the
 * reverse-dimension scan is the expensive part and does not change realConcurrency) and
 * `occupiedSlots` = realConcurrency. PURE READ — never writes.
 */
async function loadSlotsFast(root) {
  const events = [];
  for await (const e of readAllEvents(root)) events.push(e);
  const haltEvents = readHaltEvents(root);
  // firstKnownCommitMsByTask: null → aggregate skips the per-task git history (AC7 annotation is a
  // throughput nicety, irrelevant to slot visibility; the code is null-safe at line "firstCommitMs =
  // firstKnownCommitMsByTask ? ... : null").
  const report = aggregate(events, { nowMs: Date.now(), haltEvents, firstKnownCommitMsByTask: null });
  let reconcilable = [];
  let realInFlight = report.inProgress.length;
  try {
    const { closed } = reconcileInFlight(report.inProgress, {
      executorGone: makeDefaultExecutorGone(root),
      firstKnownCommitMs: () => null,
    });
    reconcilable = closed;
    realInFlight = report.inProgress.length - closed.length;
  } catch (_) {
    reconcilable = [];
    realInFlight = report.inProgress.length;
  }
  return {
    report: {
      generatedAt: new Date().toISOString(),
      since: null,
      ...report,
      reconcilable,
      realInFlight,
      closedButLive: [],
      occupiedSlots: realInFlight,
    },
  };
}

/**
 * CLI main. @param {string[]} argv — process.argv @returns {Promise<number>} exit code
 */
export async function main(argv) {
  const args = argv.slice(2);
  const rootArg = flagValue(args, "--root");
  const root = rootArg ?? repoRoot();

  // --task-start
  if (args.includes("--task-start")) {
    const taskId = flagValue(args, "--taskId");
    if (!taskId) {
      console.error("fast-mode-telemetry: --task-start requires --taskId <id>");
      return 1;
    }
    const runId = generateRunId(taskId);
    const event = buildStartEvent({
      taskId,
      runId,
      executionCwd: process.cwd(),
      baseCommit: getBaseCommit(root),
      recordedAtMs: Date.now(),
    });
    try {
      writeEvent(event, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    // Single line: the runId the caller must hold for --task-end.
    console.log(runId);
    return 0;
  }

  // --task-end
  if (args.includes("--task-end")) {
    const taskId = flagValue(args, "--taskId");
    const runId = flagValue(args, "--runId");
    const outcome = flagValue(args, "--outcome");
    if (!taskId || !runId || !outcome) {
      console.error("fast-mode-telemetry: --task-end requires --taskId <id> --runId <r> --outcome <done|needs-human|abandoned|deferred>");
      return 1;
    }
    if (!VALID_OUTCOMES.includes(outcome)) {
      console.error(`fast-mode-telemetry: invalid outcome "${outcome}"; must be one of: ${VALID_OUTCOMES.join(", ")}`);
      return 1;
    }
    // WRITE-time idempotency guard (gap-fan-in-closure-skips-task-end, double-end): a runId is
    // dispatched once and closed once. Two closure writers (fan-in --close-task vs the outer's
    // --close-terminal / step-② --task-end) can each look up the open bracket and then both write —
    // the read-then-write window is racy, so the guard lives here at the single write choke point.
    // A second end for an already-closed runId is skipped (exit 0, idempotent success — the caller
    // treats it exactly like "bracket already closed"). Distinct message so 守/不守 are record-
    // distinguishable (硬规则 ⑨), never a silent double write.
    if (hasEndEvent(root, runId)) {
      console.log(`fast-mode-telemetry: --task-end idempotent — runId ${runId} already closed; no second end written (outcome ${outcome} ignored)`);
      return 0;
    }
    // Fan-in commit sha (gap-task-telemetry-6-percent-join AC3): `--fanInCommit <sha>` overrides;
    // otherwise auto-lookup the task's fan-in merge commit (best-effort — null when never fan-in'd
    // or git unavailable, so a needs-human/abandoned/deferred close records null, not a wrong sha).
    let fanInCommit = flagValue(args, "--fanInCommit") ?? null;
    if (fanInCommit == null) {
      fanInCommit = findFanInCommit(root, { taskId, runId }) ?? findFanInCommitSha(root, taskId);
    }
    const event = buildEndEvent({
      taskId,
      runId,
      outcome,
      executionCwd: process.cwd(),
      baseCommit: getBaseCommit(root),
      recordedAtMs: Date.now(),
      candidateCommit: fanInCommit,
    });
    try {
      writeEvent(event, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(`fast-mode-telemetry: end event written for ${taskId} (runId ${runId}, outcome ${outcome}${fanInCommit ? `, fanInCommit ${fanInCommit}` : ""})`);
    return 0;
  }

  // --impl-complete (gap-inflight-states-missing-impl-complete-event): write the THIRD task-lifecycle
  // event — the boundary between "implementing" and "awaiting-land". The PRIMARY writer is the BUILD
  // subagent's completion (gap-impl-complete-event-written-by-fan-in-not-build): Build reports
  // impl-complete at the moment it finishes implementing, so a task that has completed Build but is
  // still queued in fan-in already carries the boundary and is NOT counted as implementing by the
  // Build dispatch gate. fan-in step 4.4 re-invokes this as an IDEMPOTENT BACKSTOP (the
  // hasImplCompleteEvent guard skips the second write), so a task whose Build path did not write the
  // event still gets it before land. `--runId` is optional: when omitted it is auto-resolved from the
  // task's OPEN bracket (the runId --task-start generated at dispatch, the same lookup --run-id-for
  // uses) — the Build subagent does not hold the runId, only the taskId. No open bracket ⇒ fail-closed
  // (exit 1, nothing written): a Build completion without a --task-start bracket is an anomaly, and
  // the caller must not silently drop the boundary.
  if (args.includes("--impl-complete")) {
    const taskId = flagValue(args, "--taskId");
    if (!taskId) {
      console.error("fast-mode-telemetry: --impl-complete requires --taskId <id>");
      return 1;
    }
    let runId = flagValue(args, "--runId");
    if (!runId) {
      const events = [];
      for await (const e of readAllEvents(root)) events.push(e);
      const report = aggregate(events, {});
      const open = report.inProgress.find((p) => p.taskId === taskId);
      runId = open && open.runId ? open.runId : "";
      if (!runId) {
        console.error(`fast-mode-telemetry: --impl-complete could not resolve an open runId for task ${taskId} (no --task-start bracket?); nothing written`);
        return 1;
      }
    }
    if (hasImplCompleteEvent(root, runId)) {
      console.log(`fast-mode-telemetry: --impl-complete idempotent — runId ${runId} already marked impl-complete; no second event written`);
      return 0;
    }
    const event = buildImplCompleteEvent({
      taskId,
      runId,
      executionCwd: process.cwd(),
      baseCommit: getBaseCommit(root),
      recordedAtMs: Date.now(),
    });
    try {
      writeEvent(event, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(`fast-mode-telemetry: impl-complete event written for ${taskId} (runId ${runId})`);
    return 0;
  }

  // --run-id-for (gap-task-telemetry-6-percent-join): PURE READ — print the OPEN bracket's runId
  // for one taskId, or nothing when no bracket is open. The A6 fan-in step uses this to build the
  // runId-bearing merge message (`merge: fan-in task/<id> (runId: <r>)`) — the runId the inner
  // generated at --task-start, recoverable here without the caller having held onto it (robust
  // against crash-restart, same rationale as --close-task). Never writes a file.
  if (args.includes("--run-id-for")) {
    const taskId = flagValue(args, "--taskId");
    if (!taskId) {
      console.error("fast-mode-telemetry: --run-id-for requires --taskId <id>");
      return 1;
    }
    const events = [];
    for await (const e of readAllEvents(root)) events.push(e);
    const report = aggregate(events, {});
    const open = report.inProgress.find((p) => p.taskId === taskId);
    console.log(open && open.runId ? open.runId : "");
    return 0;
  }

  // --halt-start / --halt-end (gap-tasksperhour-counts-halted-time-as-slow-work, AC1): the append-
  // only halt event log. The actor that places/removes the `.halt` sentinel calls these at the same
  // moment, recording the actual halt placement/removal instants (default now; `--atMs` allows a
  // precise backfill). These are the ONLY writers of the halt log. A forgotten call means no halt
  // interval is recorded → haltedHours stays 0 → the window keeps that halt time (the pre-fix,
  // conservative behavior; never an overestimate).
  if (args.includes("--halt-start")) {
    const atMsArg = flagValue(args, "--atMs");
    const reason = flagValue(args, "--reason");
    let atMs = Date.now();
    if (atMsArg !== undefined) {
      atMs = Date.parse(atMsArg);
      if (Number.isNaN(atMs)) {
        console.error(`fast-mode-telemetry: invalid --atMs "${atMsArg}" (expected an ISO timestamp)`);
        return 1;
      }
    }
    try {
      writeHaltEvent({ type: "halt", event: "start", atMs, reason: reason ?? null }, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(`fast-mode-telemetry: halt start recorded at ${new Date(atMs).toISOString()}`);
    return 0;
  }
  if (args.includes("--halt-end")) {
    const atMsArg = flagValue(args, "--atMs");
    let atMs = Date.now();
    if (atMsArg !== undefined) {
      atMs = Date.parse(atMsArg);
      if (Number.isNaN(atMs)) {
        console.error(`fast-mode-telemetry: invalid --atMs "${atMsArg}" (expected an ISO timestamp)`);
        return 1;
      }
    }
    try {
      writeHaltEvent({ type: "halt", event: "end", atMs }, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(`fast-mode-telemetry: halt end recorded at ${new Date(atMs).toISOString()}`);
    return 0;
  }

  // --report — PURE READ (gap-telemetry-report-writes-and-deadlocks-readiness). Computes the
  // roll-up from .workflow-events/*.jsonl and prints it. NEVER writes the committed aggregate —
  // persisting is the explicit --snapshot subcommand's job. An observation poll (outer Monitor,
  // every 60s) therefore cannot dirty the working tree and deadlock restart-readiness-check.sh.
  if (args.includes("--report")) {
    const sinceArg = flagValue(args, "--since");
    let reportWithMeta;
    try {
      ({ report: reportWithMeta } = await loadAndAggregate(root, sinceArg));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    if (args.includes("--json")) {
      console.log(JSON.stringify(reportWithMeta, null, 2));
    } else {
      printHumanReport(reportWithMeta, null);
    }
    return 0;
  }

  // --slot-status — PURE READ (gap-telemetry-brackets-vs-subagents-no-slot-visibility). The slot
  // view of the telemetry store: applies the SAME observable-executor probe --reconcile uses as a
  // DRY RUN (no writes — never dirties the tree) and reports real_in_flight (brackets whose executor
  // is still present) vs stale_brackets (would-be-closed phantoms) vs slots_free (max(0, cap −
  // real_in_flight)). This is the "how many concurrency slots are idle" number both layers were blind
  // to (AC2): the raw --report inProgress counts brackets, which includes red-window leftovers and
  // made the state self-check item ① vacuous. cap is an INPUT (--cap, effective_cap from
  // cap-from-gate.sh); default SLOT_STATUS_CAP_DEFAULT.
  if (args.includes("--slot-status")) {
    const capArg = flagValue(args, "--cap");
    const cap = capArg !== undefined ? Number(capArg) : SLOT_STATUS_CAP_DEFAULT;
    if (capArg !== undefined && (!Number.isFinite(cap) || cap < 0)) {
      console.error(`fast-mode-telemetry: invalid --cap "${capArg}" (expected a non-negative integer)`);
      return 1;
    }
    let reportWithMeta;
    try {
      ({ report: reportWithMeta } = await loadAndAggregate(root, null));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    const firstKnownCommitMsByTask = makeFirstKnownCommitMsByTask(root);
    // Non-task subagent in-flight (gap-telemetry-underreport-nontask-subagents-not-counted-in-slots):
    // investigation-type subagents carry no bracket, so the bracket-based real_in_flight alone
    // UNDER-reports real concurrency (0/3 slots while a general-purpose subagent burns CPU). The
    // real count adds the live non-task subagent PROCESSES; real_concurrency = real_in_flight +
    // subagents_in_flight is what the state self-check ① must compare against the cap.
    // Worktree leaks (gap-worktree-leak-after-fan-in-occupies-slot-permanently): open quay-worktrees
    // whose task branch is ALREADY merged — the work landed via fan-in but the worktree was never
    // removed. Each leak permanently occupies a slot (worktree-present reads as an alive executor).
    // The compliance verdict below fails exactly when occupied > cap AND leaks exist (AC4).
    const worktreeLeaks = detectWorktreeLeaks(listWorktrees(root), {
      isMerged: (taskId) => isBranchMerged(root, taskId),
      isQuayWorktree: (wtPath) => isQuayWorktreePath(wtPath, root),
    });
    const slot = analyzeSlotStatus(reportWithMeta.inProgress, {
      cap,
      executorGone: makeDefaultExecutorGone(root),
      completed: [
        ...(reportWithMeta.tasks ?? []),
        ...(reportWithMeta.reconciled ?? []),
        ...(reportWithMeta.unreliable ?? []),
      ],
      executorPresent: makeDefaultExecutorPresent(root),
      firstKnownCommitMs: (taskId) => firstKnownCommitMsByTask(taskId),
      subagentsInFlight: readSubagentsInFlight(),
      worktreeLeaks,
      lastReconcileAtMs: lastReconcileAtMs(root),
      nowMs: Date.now(),
    });
    // gap-in-flight-liveness-worktree-proxy-not-process: expose the reconcile process probe per open
    // bracket so the panel/reader can read process-level liveness from the REAL --slot-status output
    // (the DoD-named surface). The scanning process's own cmdline carries no runIds (they come from
    // the telemetry store), so processAlive here is free of the self-match trap a runId-in-argv CLI
    // would hit. Reconcile's retention criteria are untouched (AC3); this is additive read-only.
    const bracketLiveness = (reportWithMeta.inProgress ?? []).map((r) => ({
      taskId: r.taskId,
      runId: r.runId,
      process_alive: r.runId ? processAlive(r.runId) : null,
    }));
    const slotOut = { ...slot, bracket_liveness: bracketLiveness };
    if (args.includes("--json")) {
      console.log(JSON.stringify(slotOut, null, 2));
    } else {
      printHumanSlotStatus(slot);
    }
    return 0;
  }

  // --snapshot — the ONLY path that writes the committed aggregate, called at task end / Land /
  // day-end moments. Computes the SAME report --report would, then persists it to
  // milestones/fast-mode-telemetry/<date>.json and prints it (so --snapshot --json stdout is
  // byte-identical to the file it wrote — AC4's no-divergence guarantee).
  if (args.includes("--snapshot")) {
    const sinceArg = flagValue(args, "--since");
    let reportWithMeta;
    try {
      ({ report: reportWithMeta } = await loadAndAggregate(root, sinceArg));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    let aggFile;
    try {
      aggFile = writeAggregateReport(reportWithMeta, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: failed to write aggregate: ${e.message}`);
      return 1;
    }
    if (args.includes("--json")) {
      console.log(JSON.stringify(reportWithMeta, null, 2));
    } else {
      printHumanReport(reportWithMeta, aggFile);
    }
    return 0;
  }

  // --slots (gap-telemetry-brackets-vs-subagents-no-slot-visibility, AC2/AC5): machine-readable
  // slot visibility — how many real concurrency slots are in flight vs remaining. PURE READ (never
  // writes). `bracketsInFlight` is the raw start-without-end count; `reconcilable` is the subset
  // whose executor is OBSERVABLY gone (would be closed by --reconcile); `realInFlight` = brackets
  // whose executor is still present. `subagentsInFlight` = non-task subagent PROCESSES (no bracket —
  // investigation-type subagents, gap-telemetry-underreport-nontask-subagents-not-counted-in-slots);
  // `realConcurrency` = realInFlight + subagentsInFlight is the REAL concurrency signal the state
  // self-check ① must read instead of the raw bracket count (a bare investigation subagent read as
  // 0/3 empty slots is exactly the UNDER-report this fixes). `--cap` supplies the concurrency cap
  // (the tick passes its `effective_cap` from cap-from-gate.sh); when omitted, slotsTotal/
  // slotsRemaining are null.
  if (args.includes("--slots")) {
    const capArg = flagValue(args, "--cap");
    let cap = null;
    if (capArg !== undefined) {
      cap = Number(capArg);
      if (!Number.isFinite(cap) || cap < 0) {
        console.error(`fast-mode-telemetry: invalid --cap "${capArg}" (expected a non-negative number)`);
        return 1;
      }
    }
    let reportWithMeta;
    // Fast slot view (QUAY_TELEMETRY_FAST_SLOTS=1): the per-tick occupancy.in_flight source
    // (accounting-emit.ts autoOccupancy). Skips the per-task git-history + closed-but-live scans
    // (~30s → ~0.6s in a large workspace) — both irrelevant to realConcurrency, the number the
    // accounting-emit occupancy reads. Same core slot fields; closedButLive is empty by design.
    const useFast = process.env.QUAY_TELEMETRY_FAST_SLOTS === "1";
    try {
      if (useFast) {
        reportWithMeta = (await loadSlotsFast(root)).report;
      } else {
        ({ report: reportWithMeta } = await loadAndAggregate(root, null));
      }
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    const slotsTotal = cap != null ? cap : null;
    // Reverse-direction dimension (gap-closed-bracket-leaves-live-agent-consuming-slots): a CLOSED
    // bracket whose executor is still observably present (worktree open / process alive) occupies a
    // slot even though it is not in `inProgress`. Plus the UNDER-report direction: non-task
    // subagent processes occupy slots even though they carry NO bracket. `occupiedSlots` = real
    // in-flight (open brackets with a live executor) + non-task subagents + closed-but-live agents
    // — the number `slots-remaining` must subtract from the cap so a new dispatch is never
    // recommended into an actually-busy slot (AC3).
    const subagentsInFlight = readSubagentsInFlight();
    const realConcurrency = reportWithMeta.realInFlight + subagentsInFlight;
    const closedButLive = reportWithMeta.closedButLive ?? [];
    const occupiedSlots = realConcurrency + closedButLive.length;
    const slotsRemaining = cap != null ? Math.max(0, cap - occupiedSlots) : null;
    // Reconcile compliance (gap-reconcile-step-skipped-no-compliance-product, C17): the A13 rule
    // "stale_brackets > 0 ⇒ run --reconcile" needs a record-observable product — stale exists but
    // no --reconcile invocation in the proximity window ⇒ non-compliant.
    const lastReconcile = lastReconcileAtMs(root);
    const reconcile = computeReconcileCompliance(reportWithMeta.reconcilable.length, lastReconcile, Date.now());
    const out = {
      bracketsInFlight: reportWithMeta.inProgress.length,
      reconcilable: reportWithMeta.reconcilable.length,
      realInFlight: reportWithMeta.realInFlight,
      subagentsInFlight,
      realConcurrency,
      // occupancy.in_flight three-layer UNIFIED (AC39): the explicit occupancy alias the
      // accounting-emit auto path reads as its in_flight — the real concurrency signal, present
      // (0 when idle) even in a worktree with no `.quay/config.yml`. Same value as realConcurrency.
      inFlight: realConcurrency,
      closedButLive,
      occupiedSlots,
      slotsTotal,
      slotsRemaining,
      lastReconcileAtMs: lastReconcile,
      reconcileCompliant: reconcile.compliant,
      reconcileCompliantReason: reconcile.reason,
    };
    if (args.includes("--json")) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      const capPart = cap != null ? `, slots-total ${out.slotsTotal}, slots-remaining ${out.slotsRemaining}` : "";
      const closedPart = out.closedButLive.length > 0 ? `, closed-but-live ${out.closedButLive.map((c) => c.taskId).join(",")}` : "";
      const subPart = out.subagentsInFlight > 0 ? `, non-task subagents ${out.subagentsInFlight}` : "";
      console.log(
        `slot visibility: brackets-in-flight ${out.bracketsInFlight}, reconcilable ${out.reconcilable}, real-in-flight ${out.realInFlight}, real-concurrency ${out.realConcurrency}${subPart}${closedPart}, occupied ${out.occupiedSlots}${capPart}, reconcile-compliant ${out.reconcileCompliant}`,
      );
    }
    return 0;
  }

  // --reconcile (gap-a-crash-leaves-phantom-in-flight-tasks-and-the-one-signal-that-fires-is-
  // documented-backwards): close in-flight records whose executor is OBSERVABLY gone (branch
  // merged / worktree gone / process gone — NEVER wall-clock age). Writes one schema-valid end event
  // per close (outcome "abandoned" + reconcileReason extra field) so the record leaves `inProgress`;
  // raw events are never deleted. Records whose executor is still present (process alive / open
  // worktree) are KEPT — fail-closed toward not making the phantom problem into a blindness problem
  // (AC3). Prints { closed, kept, inProgress } as JSON (or human lines).
  if (args.includes("--reconcile")) {
    // Record the INVOCATION (gap-reconcile-step-skipped-no-compliance-product, C17): one line per
    // --reconcile run, written BEFORE any bracket is closed so even a zero-close invocation leaves a
    // record. The pure-read slot views compare stale_brackets > 0 against the last such timestamp to
    // separate 守 (ran --reconcile near the observation) from 不守 (stale observed, --reconcile never
    // run — the 04:01 incident shape).
    try {
      writeReconcileInvocation(root);
    } catch (e) {
      console.error(`fast-mode-telemetry: failed to record reconcile invocation: ${e.message}`);
      return 1;
    }
    let reportWithMeta;
    try {
      ({ report: reportWithMeta } = await loadAndAggregate(root, null));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    const firstKnownCommitMsByTask = makeFirstKnownCommitMsByTask(root);
    const { closed, kept } = reconcileInFlight(reportWithMeta.inProgress, {
      executorGone: makeDefaultExecutorGone(root),
      firstKnownCommitMs: (taskId) => firstKnownCommitMsByTask(taskId),
    });
    let writeFailed = false;
    for (const c of closed) {
      const ev = buildEndEvent({
        taskId: c.taskId,
        runId: c.runId,
        outcome: c.outcome,
        reconcileReason: c.reconcileReason,
        executionCwd: process.cwd(),
        baseCommit: getBaseCommit(root),
        recordedAtMs: Date.now(),
      });
      try {
        writeEvent(ev, root);
      } catch (e) {
        console.error(`fast-mode-telemetry: failed to write reconcile end for ${c.taskId} (${c.runId}): ${e.message}`);
        writeFailed = true;
      }
    }
    if (writeFailed) return 1;
    // Re-read to reflect the written end events in the final inProgress.
    let finalReport;
    try {
      ({ report: finalReport } = await loadAndAggregate(root, null));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    const out = { closed, kept, inProgress: finalReport.inProgress };
    if (args.includes("--json")) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(`reconcile: ${closed.length} closed, ${kept.length} kept, ${finalReport.inProgress.length} still in-progress`);
      for (const c of closed) console.log(`  closed: ${c.taskId} (runId ${c.runId}, ${c.reconcileReason}${c.startedAtMsUnreliable ? ", startedAtMs-unreliable" : ""})`);
      for (const k of kept) console.log(`  kept:   ${k.taskId} (runId ${k.runId}, ${k.keepReason ?? "no-evidence-of-gone"}${k.startedAtMsUnreliable ? ", startedAtMs-unreliable" : ""})`);
    }
    return 0;
  }

  console.log(usage);
  return 0;
}

// ── Direct-entry check ───────────────────────────────────────────────────────────────────────────────

if (isDirectEntry(import.meta, undefined, "fast-mode-telemetry")) {
  main(process.argv).then((code) => process.exit(code));
}
