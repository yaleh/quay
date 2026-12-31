#!/usr/bin/env node
// execution-throughput-profile.ts — task gap-exec-profile-72h-critical-path.
// @instrument "Across the three real projects (quay / claudecodeui / meta-cc), over ONE frozen 72h
// UTC window: what is the P50/P95 of each execution stage (queue / selector / worker-LLM / tool /
// shell / scoped-test / suite / fan-in / land / merge-develop / typecheck / suite-wait), what is the
// accepted-landed-tasks-per-hour rate, the retry distribution, slot busy/idle, and — stratified by
// changed-lines / Touches count / test tier — which stage is the largest P95 critical-path share?"
//
// WHY THIS EXISTS
// ---------------
// The repo has several throughput documents (docs/analysis/suite-got-5x-faster-and-throughput-did-
// not-follow.md, dispatch-supply-ceiling-2026-11-02.md, task-granularity-and-throughput-2026-10-07.md)
// but no SINGLE re-runnable artifact that reads the three projects' raw driver carriers through the
// same window definition and the same stage vocabulary. Without it, every "make X faster" proposal
// picks its own denominator, window and workload mix, so the before/after numbers cannot be compared.
// This script is that shared baseline. It is a READ-ONLY instrument: it never writes a task, a gate
// event, or a production carrier.
//
// ── 口径 (definitions, fixed before any number is read) ────────────────────────────────────────────
// * window — half-open `[start, end)` in UTC, recorded verbatim; default 72h ending at the current
//   UTC hour. Every stage statistic is computed ONLY from records whose own timestamp is inside it.
// * accepted landed task — a distinct task id with a done-flip commit on the project's target branch
//   inside the window. The done-flip commit subject is the fan-in's own product
//   (`tasks: 翻 <id> done…`), i.e. the landing only exists after the acceptance gate passed — the
//   instrument does not re-adjudicate it. `acceptedLandedTasksPerHour = distinctIds / windowHours`,
//   with BOTH the numerator and the denominator written into the artifact.
// * stage durations are MARGINAL per-stage samples (each stage reports its own n and denominator).
//   They are never added across different task sets to fake an end-to-end identity. The critical-path
//   share is computed from a per-task additive decomposition (queue + worker + fan-in) whose task set
//   and denominator are recorded.
// * complexity — changed-lines / Touches-count / test-tier buckets computed from the landing merge's
//   develop-side numstat and the landed task file's `## Touches`. A bucket with n < 5 is
//   `insufficientSample: true` and carries NO statistics (it is "unreadable", never "0").
//
// ── 读不懂的输入 (硬规则 3b) ────────────────────────────────────────────────────────────────────────
// A missing carrier, a corrupt carrier, a project root that is not a git repo, and an empty in-window
// sample are ALL answered with `evaluated: false` + a reason and `n: null` / `p50: null`. None of them
// is rendered as `0` (the shape of a healthy empty answer). The selector stage is deliberately
// `not-evaluated` in every project: no raw carrier records the selector call's duration (worker-round
// carries the PICK, worker-outcome carries the free-text reason), and this instrument refuses to
// synthesize one from working-tree state.
//
// ── determinism (AC5) ─────────────────────────────────────────────────────────────────────────────
// `--snapshot-out` freezes the in-window records PLUS the git extract into one directory;
// `--snapshot-in` replays from it without touching the live carriers or git. Canonical JSON (sorted
// object keys, sorted arrays at every producer) hashed with `generatedAt` removed must be identical
// across replays. The artifact records that hash under `replay.canonicalSha256`.
//
// ENTRY POINT
//   node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts \
//     --end 2026-12-10T23:00:00Z --window-hours 72 \
//     --project quay=/data/home/yale/work/quay \
//     --project claudecodeui=/data/home/yale/work/claudecodeui \
//     --project meta-cc=/data/home/yale/work/meta-cc \
//     --snapshot-out <dir> --out-json <file> --out-md <file>
//   node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts \
//     --snapshot-in <dir> --out-json <file> [--json]
// Flags: --project <id>=<root> (repeatable) · --end <ISO> · --window-hours <n> (72) ·
//        --snapshot-out <dir> · --snapshot-in <dir> · --out-json <file> · --out-md <file> ·
//        --json (stdout) · --no-write · --help
// Exit: 0 on a produced profile (not-evaluated faces live IN the artifact), 2 on usage error.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { sha256Hex } from "./sha256.ts";
// The INVOCATION is git-runner.ts's (semantic-dedup-scan finding `git-spawn-helper-nine-files`,
// runId `semantic-dedup-scan-1797766620698`); what stays local is this instrument's fold — every
// non-zero read THROWS into the caller's not-evaluated reason, so a git that cannot answer is never
// rendered as an empty landed set.
import { git as runGit } from "./git-runner.ts";
import { readGitObjectsAt } from "./git-object-batch.ts";
// ONE percentile convention (ceil(p·n)−1, empty ⇒ null). ⛔ Do not re-derive it here.
import { quantile } from "./dist-stats.ts";
// The production final_state classifier — the four-state judgement is REUSED, never re-implemented.
import { classifyFinalState, type StateClass } from "./rework-predictors.ts";
// ONE Touches parser (ADR-004 single source).
import { parseTouchEntries, extractTouchesSection } from "./touches-parser.ts";
import { isDirectEntry, parseArgs as baseParseArgs } from "./gate-script-base.ts";
import { canonicalJson, canonicalValue } from "./canonical-json-lib.ts";

// ── constants ─────────────────────────────────────────────────────────────────────────────────────

export const SCHEMA = "quay.execution-throughput-profile";
export const SCHEMA_VERSION = 1;
export const DEFAULT_WINDOW_HOURS = 72;
/** A bucket below this is unreadable, not empty (AC4). */
export const MIN_BUCKET_N = 5;
/** Slot time-weighting: gaps longer than this are driver downtime, not a busy/idle interval. */
export const INTER_ROUND_GAP_WINDOW_MS = 10 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;

/** The stage vocabulary. Every project renders ALL rows; a stage with no carrier is
 *  `evaluated:false` rather than absent, so "no carrier" and "0 ms" stay distinguishable. */
export const STAGE_IDS = [
  "queue",
  "selector",
  "worker-llm",
  "tool",
  "shell",
  "scoped-test",
  "suite",
  "fan-in",
  "land",
  "merge-develop",
  "typecheck",
  "suite-wait",
] as const;
export type StageId = (typeof STAGE_IDS)[number];

export interface StageDefinition {
  id: StageId;
  label: string;
  unit: "ms";
  carrier: string;
  definition: string;
  caveat?: string;
}

export const STAGE_DEFINITIONS: StageDefinition[] = [
  {
    id: "queue",
    label: "queue (ready → worker start)",
    unit: "ms",
    carrier: "task-status-events.jsonl + promotion-outcome.jsonl → worker-outcome.started_at",
    definition: "latest ready transition at or before a worker round's started_at, subtracted from it",
    caveat: "one sample per worker round that has a ready anchor; a task re-entering ready yields a new anchor",
  },
  {
    id: "selector",
    label: "selector (LLM pick)",
    unit: "ms",
    carrier: "(none)",
    definition: "duration of the selector LLM call",
    caveat:
      "NOT-EVALUATED in every project: worker-round records the pick and worker-outcome a free-text reason, but neither records the call's duration. Refusing to synthesize it is the point.",
  },
  {
    id: "worker-llm",
    label: "worker session wall (LLM-driven loop)",
    unit: "ms",
    carrier: "worker-outcome: worker_exited_at − started_at (fallbacks lock_requested_at / suite_started_at)",
    definition: "one worker session, from spawn to the worker process exiting (fan-in EXCLUDED)",
    caveat:
      "wall_clock_ms is NOT used here: the carriers set ended_at = fanin_ended_at, so wall_clock_ms spans worker + fan-in. Raw carriers also do not split LLM turns from the tool/shell calls the session issues; this is the upper bound of the LLM-driven segment, not a pure token-latency reading. retry.workerEndSource records which field supplied the end for each sample; records with none are excluded and counted.",
  },
  {
    id: "tool",
    label: "tool (checker invocation)",
    unit: "ms",
    carrier: "checker-cost.jsonl ms",
    definition: "one mechanical checker/gate invocation",
    caveat: "checker-cost is written by the gate runner, so this is the check phase's tool cost, not the worker's in-session tool calls",
  },
  {
    id: "shell",
    label: "shell (fan-in subprocess steps)",
    unit: "ms",
    carrier: "fan-in-step-trace.jsonl step-end durationMs (merge-develop, anti-drift, typecheck, doc-check, anti-drift-land, ac-gate, read-develop, worktree-add, merge)",
    definition: "one non-suite, non-ff fan-in subprocess step",
  },
  {
    id: "scoped-test",
    label: "scoped-test (task-scoped gate)",
    unit: "ms",
    carrier: "fan-in-step-trace.jsonl step=scoped-gate; fallback per-task-suite-records.durationMs",
    definition: "the task-scoped test gate run inside fan-in",
  },
  {
    id: "suite",
    label: "suite (full verification round)",
    unit: "ms",
    carrier: "verification-round.jsonl durationMs",
    definition: "one full verification-round suite run",
  },
  {
    id: "fan-in",
    label: "fan-in (per task run span)",
    unit: "ms",
    carrier: "fan-in-step-trace.jsonl first step-begin → last step-end per (task, runId)",
    definition: "the wall span of one task's fan-in run",
    caveat: "steps may overlap (typecheck and doc-check do); this is a span, not a sum",
  },
  {
    id: "land",
    label: "land (ff to target branch)",
    unit: "ms",
    carrier: "fan-in-step-trace.jsonl step=ff durationMs",
    definition: "the fast-forward/push step that lands the branch",
  },
  {
    id: "merge-develop",
    label: "merge-develop (pre-fan-in merge)",
    unit: "ms",
    carrier: "fan-in-step-trace.jsonl step=merge-develop durationMs",
    definition: "merging develop into the task worktree",
  },
  {
    id: "typecheck",
    label: "typecheck",
    unit: "ms",
    carrier: "fan-in-step-trace.jsonl step=typecheck durationMs",
    definition: "the fan-in typecheck step",
  },
  {
    id: "suite-wait",
    label: "suite-wait (worker exit → suite/fan-in start)",
    unit: "ms",
    carrier: "worker-outcome: suite_started_at − worker_exited_at; fallback fan-in-trace first begin − worker exit",
    definition: "time between the worker process exiting and its verification suite / fan-in beginning",
    caveat: "the same-record pair is preferred; the cross-carrier fan-in fallback is used only when no record carries the pair",
  },
];

/** Source manifest. Order is the artifact's source order (deterministic). */
export interface SourceSpec {
  type: string;
  relPath: string;
  tsFields: string[];
}

export const SOURCE_SPECS: SourceSpec[] = [
  { type: "checker-cost", relPath: ".quay/checker-cost.jsonl", tsFields: ["at"] },
  { type: "fan-in-step-trace", relPath: ".quay/fan-in-step-trace.jsonl", tsFields: ["ts"] },
  { type: "per-task-suite-records", relPath: ".quay/per-task-suite-records.jsonl", tsFields: ["ts", "startedAt"] },
  { type: "promotion-outcome", relPath: ".quay/promotion-outcome.jsonl", tsFields: ["ts"] },
  { type: "task-status-events", relPath: ".quay/task-status-events.jsonl", tsFields: ["ts", "at"] },
  { type: "verification-round", relPath: ".quay/verification-round.jsonl", tsFields: ["ts", "startedAt"] },
  { type: "worker-outcome", relPath: ".quay/worker-outcome.jsonl", tsFields: ["ts"] },
  { type: "worker-round", relPath: ".quay/worker-round.jsonl", tsFields: ["ts"] },
];

/** Fan-in steps counted as `shell` (subprocess wall) — land (ff) and the test steps are excluded so
 *  they do not appear in two stages. */
export const SHELL_STEPS = new Set([
  "merge-develop",
  "anti-drift",
  "typecheck",
  "doc-check",
  "anti-drift-land",
  "ac-gate",
  "read-develop",
  "worktree-add",
  "merge",
  "dark-axis",
  "slice-readings-post",
  "delta-shadow",
]);

// ── tiny deterministic helpers ────────────────────────────────────────────────────────────────────

// SINGLE HOME: the `string | Buffer` dispatcher lives in `./sha256.ts` (routine `architecture-analysis`
// finding `sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf`); this module re-exports it
// because `throughput-ab.ts` and the profile's tests read the name from here. Digest unchanged.
export { sha256Hex };

export function isoOf(ms: number): string {
  return new Date(ms).toISOString();
}

export function parseTimeMs(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    // Heuristic epoch units: seconds vs milliseconds (carriers use ISO strings, fixtures may use ms).
    return v < 1e12 ? v * 1000 : v;
  }
  if (typeof v !== "string" || !v.trim()) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

// `canonicalValue` / `canonicalJson` (deep key sort, `JSON.stringify` semantics) are imported from
// canonical-json-lib.ts — the single home shared with dispatch-gap-profile.ts, whose pair was
// byte-identical. Re-exported because both were this module's public surface.
export { canonicalJson, canonicalValue };

/** The canonical form AC5 compares: `generatedAt` and the self-referential hash are removed. */
export function canonicalForReplay(doc: Record<string, unknown>): string {
  const clone = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
  delete clone.generatedAt;
  if (clone.replay && typeof clone.replay === "object") {
    const replay = clone.replay as Record<string, unknown>;
    delete replay.canonicalSha256;
  }
  return canonicalJson(clone);
}

export function canonicalSha256(doc: Record<string, unknown>): string {
  return sha256Hex(canonicalForReplay(doc));
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function ratio(num_: number, den: number): number | null {
  return den > 0 ? Math.round((num_ / den) * 1e6) / 1e6 : null;
}

// ── source reading ────────────────────────────────────────────────────────────────────────────────

export interface SourceRead {
  type: string;
  relPath: string;
  /** Absolute path as resolved for this run (null when the root was unreadable). */
  path: string | null;
  evaluated: boolean;
  reason: string | null;
  /** sha256 of the WINDOWED canonical records — the frozen-input fingerprint (null when absent). */
  sha256: string | null;
  /** sha256 of the whole raw file at read time — informational only (live files grow). */
  fileSha256: string | null;
  /** Physical non-empty lines in the raw file (null when absent/unreadable — never 0). */
  lineCount: number | null;
  /** Records whose own timestamp is inside the window (null when absent/unreadable). */
  windowRecordCount: number | null;
  /** In-window lines that failed JSON.parse (null when absent/unreadable). */
  malformedLines: number | null;
  /** Lines with no recognized timestamp field (null when absent/unreadable). */
  undatedLines: number | null;
  records: unknown[];
}

function tsFromRawLine(line: string, fields: string[]): string | null {
  for (const f of fields) {
    const m = line.match(new RegExp(`"${f}"\\s*:\\s*"([^"]+)"`));
    if (m) return m[1];
  }
  return null;
}

/** Stream a JSONL carrier and keep only records whose own timestamp is in `[startMs, endMs)`.
 *  The raw timestamp is read with a cheap regex BEFORE JSON.parse, so out-of-window history is
 *  skipped without decoding (the big carriers are hundreds of MB). A line whose timestamp cannot be
 *  found is parsed anyway and counted as `undatedLines` if still undated — never silently dropped. */
export async function readSourceWindow(
  file: string,
  spec: SourceSpec,
  startMs: number,
  endMs: number,
): Promise<SourceRead> {
  const base: SourceRead = {
    type: spec.type,
    relPath: spec.relPath,
    path: file,
    evaluated: false,
    reason: null,
    sha256: null,
    fileSha256: null,
    lineCount: null,
    windowRecordCount: null,
    malformedLines: null,
    undatedLines: null,
    records: [],
  };
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch (e) {
    return { ...base, reason: `carrier-missing: ${(e as Error).message}` };
  }
  if (!stat.isFile()) return { ...base, reason: "carrier-not-a-file" };
  try {
    fs.accessSync(file, fs.constants.R_OK);
  } catch (e) {
    return { ...base, reason: `carrier-unreadable: ${(e as Error).message}` };
  }

  const fileHash = createHash("sha256");
  const records: unknown[] = [];
  let lineCount = 0;
  let malformedLines = 0;
  let undatedLines = 0;

  const stream = fs.createReadStream(file);
  let buf = "";
  for await (const chunk of stream) {
    const b = chunk as Buffer;
    fileHash.update(b);
    buf += b.toString("utf8");
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (!line.trim()) continue;
      lineCount++;
      const rawTs = tsFromRawLine(line, spec.tsFields);
      if (rawTs !== null) {
        const t = parseTimeMs(rawTs);
        if (t === null) {
          undatedLines++;
          continue;
        }
        if (t < startMs || t >= endMs) continue; // out of window — never decoded
      }
      let rec: unknown;
      try {
        rec = JSON.parse(line);
      } catch {
        malformedLines++;
        continue;
      }
      if (rawTs === null) {
        const t = spec.tsFields.map((f) => parseTimeMs((rec as Record<string, unknown>)?.[f])).find((x) => x !== null) ?? null;
        if (t === null) {
          undatedLines++;
          continue;
        }
        if (t < startMs || t >= endMs) continue;
      }
      records.push(rec);
    }
  }
  if (buf.trim()) {
    lineCount++;
    let rec: unknown;
    try {
      rec = JSON.parse(buf);
    } catch {
      malformedLines++;
      rec = null;
    }
    if (rec !== null) {
      const t = spec.tsFields.map((f) => parseTimeMs((rec as Record<string, unknown>)?.[f])).find((x) => x !== null) ?? null;
      if (t === null) undatedLines++;
      else if (t >= startMs && t < endMs) records.push(rec);
    }
  }

  const windowedBytes = records.map((r) => JSON.stringify(canonicalValue(r))).join("\n") + (records.length ? "\n" : "");
  const readable = lineCount > 0 || records.length > 0;
  // A file whose every in-window line is malformed is UNPARSEABLE — not "0 records". That is the
  // 3b mirror half: `records.length === 0` alone cannot distinguish the two.
  const unparseable = records.length === 0 && malformedLines > 0;
  return {
    ...base,
    evaluated: readable && !unparseable,
    reason: unparseable
      ? "carrier-unparseable: every in-window line failed JSON.parse"
      : readable
        ? null
        : "carrier-empty",
    sha256: sha256Hex(windowedBytes),
    fileSha256: fileHash.digest("hex"),
    lineCount,
    windowRecordCount: records.length,
    malformedLines,
    undatedLines,
    records,
  };
}

// ── git extract (landed tasks + landing diffs + task files) ──────────────────────────────────────

export interface LandedCommit {
  sha: string;
  iso: string;
  subject: string;
  taskId: string;
}

export interface LandingMerge {
  mergeSha: string;
  /** `git diff --numstat <merge>^2 <merge>` rows: [path, insertions, deletions]. */
  numstat: [string, number, number][];
}

export interface GitExtract {
  evaluated: boolean;
  reason: string | null;
  targetBranch: string | null;
  head: string | null;
  landed: LandedCommit[];
  merges: Record<string, LandingMerge>;
  taskFiles: Record<string, string | null>;
}

/** The fold this instrument keeps: a non-zero status (or `-1` — the process never ran / overflowed
 *  the budget) THROWS, and the callers above turn that into a named not-evaluated reason. The output
 *  budget is this caller's own declared policy (a 72h window over a large history); `quotepath` is
 *  the shared runner's, applied to every read here — including `log --name-only` / `diff --numstat`,
 *  whose path cells must arrive raw UTF-8 (gap-c-quote-sibling-path-emitters-unswept). */
function git(root: string, args: string[]): string {
  const r = runGit(root, args, { maxBuffer: 1 << 30 });
  if (r.status !== 0) {
    const stderr = r.stderr.trim() || (r.status === -1 ? "git could not be invoked" : "");
    throw new Error(`git ${args.join(" ")} failed (exit ${r.status}): ${stderr.slice(0, 240)}`);
  }
  return r.stdout;
}

function resolveTargetBranch(root: string): string | null {
  for (const b of ["develop", "master", "main"]) {
    try {
      git(root, ["rev-parse", "--verify", "--quiet", `${b}^{commit}`]);
      return b;
    } catch {
      /* try next */
    }
  }
  return null;
}

const DONE_FLIP_RE = /tasks:\s*翻\s+(.+?)\s+done\b/;
const TASK_MERGE_RE = /^Merge branch 'develop' into task\/(.+)$/;

/** Read the landed set + landing diffs + landed task files from a project root. Pure subprocess
 *  calls; every failure is a not-evaluated reading with a reason, never an empty landed set. */
export function readGitExtract(root: string, startMs: number, endMs: number): GitExtract {
  const empty: GitExtract = {
    evaluated: false,
    reason: null,
    targetBranch: null,
    head: null,
    landed: [],
    merges: {},
    taskFiles: {},
  };
  try {
    if (!fs.statSync(root).isDirectory()) return { ...empty, reason: "root-not-a-directory" };
  } catch (e) {
    return { ...empty, reason: `root-missing: ${(e as Error).message}` };
  }
  const branch = resolveTargetBranch(root);
  if (!branch) return { ...empty, reason: "target-branch-unresolved: no develop/master/main" };
  let head: string;
  try {
    head = git(root, ["rev-parse", branch]).trim();
  } catch (e) {
    return { ...empty, targetBranch: branch, reason: `git-unavailable: ${(e as Error).message}` };
  }

  // Landed = done-flip commits on the target branch whose committer time is inside the window.
  let logOut: string;
  try {
    logOut = git(root, [
      "log",
      branch,
      `--since=${isoOf(startMs)}`,
      `--until=${isoOf(endMs)}`,
      "--format=%H%x09%cI%x09%s",
    ]);
  } catch (e) {
    return { ...empty, targetBranch: branch, head, reason: `git-log-failed: ${(e as Error).message}` };
  }
  const landed: LandedCommit[] = [];
  for (const line of logOut.split("\n")) {
    if (!line.trim()) continue;
    const [sha, iso, ...rest] = line.split("\t");
    const subject = rest.join("\t");
    const m = subject.match(DONE_FLIP_RE);
    if (!m) continue;
    landed.push({ sha, iso, subject, taskId: m[1].trim() });
  }
  landed.sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : a.sha < b.sha ? -1 : 1));

  // Landing diff per task = the LAST `Merge branch 'develop' into task/<id>` (newest-first log,
  // first hit per id wins — the same 口径 as task-granularity-advice.ts).
  const merges: Record<string, LandingMerge> = {};
  try {
    const mergeOut = git(root, [
      "log",
      "--all",
      "--merges",
      "--grep=^Merge branch 'develop' into task/",
      "-E",
      "--format=%H%x09%P%x09%s",
    ]);
    const firstFor: Record<string, { sha: string; parents: string[] }> = {};
    for (const line of mergeOut.split("\n")) {
      if (!line.trim()) continue;
      const [sha, parentsRaw, ...rest] = line.split("\t");
      const m = rest.join("\t").match(TASK_MERGE_RE);
      if (!m) continue;
      const id = m[1].trim();
      if (!id || firstFor[id]) continue;
      firstFor[id] = { sha, parents: parentsRaw.trim().split(/\s+/).filter(Boolean) };
    }
    for (const id of Object.keys(firstFor).sort()) {
      const { sha, parents } = firstFor[id];
      if (parents.length < 2) continue;
      try {
        // `core.quotepath=false` is no longer passed here: the shared runner applies it to EVERY
        // read in this file (it used to be a local patch on this one call, which left `log
        // --format`/path reads quoting non-ASCII names — semantic-dedup-scan finding
        // `git-spawn-helper-nine-files`).
        const ns = git(root, ["diff", "--numstat", `${sha}^2`, sha]);
        const rows: [string, number, number][] = [];
        for (const l of ns.split("\n")) {
          if (!l.trim()) continue;
          const parts = l.split("\t");
          if (parts.length < 3) continue;
          const ins = parts[0] === "-" ? 0 : Number(parts[0]);
          const del = parts[1] === "-" ? 0 : Number(parts[1]);
          if (!Number.isFinite(ins) || !Number.isFinite(del)) continue;
          rows.push([parts.slice(2).join("\t").replace(/^"|"$/g, ""), ins, del]);
        }
        rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        merges[id] = { mergeSha: sha, numstat: rows };
      } catch {
        /* a single unreadable merge is not counted; it is not a zero */
      }
    }
  } catch {
    /* merge index unavailable ⇒ complexity axis is not-evaluated (reason recorded by the caller) */
  }

  // Landed task files are read at their done-flip commits in one batch.
  const taskFiles: Record<string, string | null> = {};
  const lastFlip: Record<string, string> = {};
  for (const l of landed) lastFlip[l.taskId] = l.sha; // landed is sorted ascending ⇒ last wins
  const ids = Object.keys(lastFlip).sort();
  const atFlip = readGitObjectsAt(root, ids.map((id) => `${lastFlip[id]}:tasks/${id}.md`));
  const missingIds = ids.filter((_, index) => atFlip[index] === null);
  const atHead = readGitObjectsAt(root, missingIds.map((id) => `${branch}:tasks/${id}.md`));
  const fallback = new Map(missingIds.map((id, index) => [id, atHead[index] ?? null]));
  ids.forEach((id, index) => { taskFiles[id] = atFlip[index] ?? fallback.get(id) ?? null; });

  return { evaluated: true, reason: null, targetBranch: branch, head, landed, merges, taskFiles };
}

// ── stage statistics ─────────────────────────────────────────────────────────────────────────────

export interface StageRow {
  id: StageId;
  label: string;
  unit: "ms";
  carrier: string;
  definition: string;
  caveat: string | null;
  evaluated: boolean;
  reason: string | null;
  /** null when not evaluated — NEVER 0 (硬规则 3b). */
  n: number | null;
  p50: number | null;
  p95: number | null;
  min: number | null;
  max: number | null;
}

export function stageFromSamples(
  id: StageId,
  samples: number[],
  emptyReason: string,
): StageRow {
  const def = STAGE_DEFINITIONS.find((d) => d.id === id)!;
  const clean = samples.filter((x) => Number.isFinite(x) && x >= 0);
  const base: StageRow = {
    id,
    label: def.label,
    unit: "ms",
    carrier: def.carrier,
    definition: def.definition,
    caveat: def.caveat ?? null,
    evaluated: false,
    reason: null,
    n: null,
    p50: null,
    p95: null,
    min: null,
    max: null,
  };
  if (clean.length === 0) return { ...base, reason: emptyReason };
  const sorted = [...clean].sort((a, b) => a - b);
  return {
    ...base,
    evaluated: true,
    n: clean.length,
    p50: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
}

export function stageNotEvaluated(id: StageId, reason: string): StageRow {
  return stageFromSamples(id, [], reason);
}

// ── project profile ─────────────────────────────────────────────────────────────────────────────

export interface ProjectInput {
  id: string;
  root: string;
  sources: Record<string, SourceRead>;
  git: GitExtract;
}

export interface BucketRow {
  axis: "changedLines" | "touches" | "testTier";
  bucket: string;
  n: number;
  insufficientSample: boolean;
  reason: string | null;
  /** Present only when the bucket is comparable (n >= MIN_BUCKET_N). */
  stats: {
    meanChangedLines: number | null;
    workerMsP50: number | null;
    workerMsP95: number | null;
    retriesPerTaskP50: number | null;
    retriesPerTaskP95: number | null;
  } | null;
  denominator: string;
}

export const CHANGED_LINE_BUCKETS = [
  { id: "0-50", lo: 0, hi: 50 },
  { id: "51-200", lo: 51, hi: 200 },
  { id: ">200", lo: 201, hi: Number.POSITIVE_INFINITY },
] as const;
export const TOUCHES_BUCKETS = [
  { id: "1-3", lo: 1, hi: 3 },
  { id: "4-8", lo: 4, hi: 8 },
  { id: ">8", lo: 9, hi: Number.POSITIVE_INFINITY },
] as const;
export const TEST_TIERS = ["none", "unit", "e2e"] as const;
export type TestTier = (typeof TEST_TIERS)[number];

/** The ONE size-accounting predicate: `tasks/`, `goals/`, `.quay/` and lockfiles are bookkeeping,
 *  not work; everything else counts. `task-granularity-advice.ts` re-exports this as
 *  `countsTowardSize` — ⛔ do not re-derive the rule there, or a one-sided edit splits the
 *  throughput profile's changed-lines 口径 from the granularity advice's size 口径 again
 *  (routine finding `dup-size-accounting-predicate-two-exported-names`). */
export function countsTowardChangedLines(p: string): boolean {
  if (p.startsWith("tasks/") || p.startsWith("goals/") || p.startsWith(".quay/")) return false;
  const base = p.split("/").pop() || "";
  if (/^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/.test(base)) return false;
  return true;
}

export function testTierOf(paths: string[]): TestTier {
  const isTest = (p: string) =>
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(p) ||
    /(^|\/)tests?\//.test(p) ||
    /(^|\/)__tests__\//.test(p);
  const isE2E = (p: string) =>
    /e2e|playwright|browser|chrome-devtools|cypress/i.test(p) || /\.spec\.[cm]?[jt]sx?$/.test(p);
  if (paths.some((p) => isTest(p) && isE2E(p))) return "e2e";
  if (paths.some((p) => isTest(p))) return "unit";
  return "none";
}

interface TaskComplexity {
  taskId: string;
  changedLines: number;
  touchesCount: number | null;
  testTier: TestTier;
  workerMs: number | null;
  retries: number | null;
}

function bucketize(
  axis: BucketRow["axis"],
  rows: { bucket: string; items: TaskComplexity[] }[],
  denominator: string,
): BucketRow[] {
  const out: BucketRow[] = [];
  for (const { bucket, items } of rows) {
    const n = items.length;
    const comparable = n >= MIN_BUCKET_N;
    const worker = items.map((i) => i.workerMs).filter((x): x is number => x !== null && Number.isFinite(x));
    const retries = items.map((i) => i.retries).filter((x): x is number => x !== null && Number.isFinite(x));
    const changed = items.map((i) => i.changedLines);
    out.push({
      axis,
      bucket,
      n,
      insufficientSample: !comparable,
      reason: comparable
        ? null
        : `insufficient-sample: n=${n} < ${MIN_BUCKET_N}; no statistics are rendered and nothing is extrapolated from another bucket`,
      stats: comparable
        ? {
            meanChangedLines: changed.length
              ? Math.round((changed.reduce((a, b) => a + b, 0) / changed.length) * 1000) / 1000
              : null,
            workerMsP50: quantile(worker, 0.5),
            workerMsP95: quantile(worker, 0.95),
            retriesPerTaskP50: quantile(retries, 0.5),
            retriesPerTaskP95: quantile(retries, 0.95),
          }
        : null,
      denominator: comparable ? denominator : `n=${n} (below the ${MIN_BUCKET_N}-sample floor)`,
    });
  }
  return out;
}

function buildComplexity(
  landedIds: string[],
  git: GitExtract,
  workerRoundsByTask: Map<string, number[]>,
): {
  evaluated: boolean;
  reason: string | null;
  rows: TaskComplexity[];
  buckets: BucketRow[];
  nLanded: number;
  nWithMerge: number;
  nMissingMerge: number;
  nMissingTouches: number;
} {
  const rows: TaskComplexity[] = [];
  let mergesMissing = 0;
  let touchesMissing = 0;
  for (const id of landedIds) {
    const merge = git.merges[id];
    if (!merge) {
      mergesMissing++;
      continue;
    }
    let changedLines = 0;
    for (const [p, ins, del] of merge.numstat) {
      if (countsTowardChangedLines(p)) changedLines += ins + del;
    }
    const file = git.taskFiles[id];
    let touchesCount: number | null = null;
    if (typeof file === "string") {
      const sec = extractTouchesSection(file);
      if (sec.hasSection) touchesCount = parseTouchEntries(sec.section).length;
    }
    if (touchesCount === null) touchesMissing++;
    const rounds = workerRoundsByTask.get(id) ?? [];
    const workerMs = rounds.length ? rounds.reduce((a, b) => a + b, 0) : null;
    rows.push({
      taskId: id,
      changedLines,
      touchesCount,
      testTier: testTierOf(merge.numstat.map(([p]) => p)),
      workerMs,
      retries: rounds.length ? rounds.length - 1 : null,
    });
  }
  if (rows.length === 0) {
    return {
      evaluated: false,
      reason:
        git.evaluated
          ? `no landed task has a landing-merge diff (landed=${landedIds.length}, mergesMissing=${mergesMissing})`
          : `git-extract-not-evaluated: ${git.reason}`,
      rows,
      buckets: [],
      nLanded: landedIds.length,
      nWithMerge: 0,
      nMissingMerge: mergesMissing,
      nMissingTouches: touchesMissing,
    };
  }
  const byChanged = CHANGED_LINE_BUCKETS.map((b) => ({
    bucket: b.id,
    items: rows.filter((r) => r.changedLines >= b.lo && r.changedLines <= b.hi),
  }));
  const byTouches = TOUCHES_BUCKETS.map((b) => ({
    bucket: b.id,
    items: rows.filter((r) => r.touchesCount !== null && r.touchesCount >= b.lo && r.touchesCount <= b.hi),
  }));
  const byTier = TEST_TIERS.map((t) => ({ bucket: t, items: rows.filter((r) => r.testTier === t) }));
  return {
    evaluated: true,
    reason: null,
    rows,
    buckets: [
      ...bucketize("changedLines", byChanged, "landed tasks in this changed-lines bucket (n)"),
      ...bucketize("touches", byTouches, "landed tasks whose task file declares Touches in this bucket (n)"),
      ...bucketize("testTier", byTier, "landed tasks whose landing diff has this test tier (n)"),
    ],
    nLanded: landedIds.length,
    nWithMerge: rows.length,
    nMissingMerge: mergesMissing,
    nMissingTouches: touchesMissing,
  };
}

export interface CriticalPath {
  evaluated: boolean;
  reason: string | null;
  n: number | null;
  denominator: string;
  totalP95Ms: number | null;
  stage: StageId | null;
  stageP95Ms: number | null;
  share: number | null;
  components: { stage: "queue" | "worker" | "fan-in"; p50: number | null; p95: number | null }[];
  e2eP95Ms: number | null;
  e2eN: number | null;
}

function buildCriticalPath(
  landedIds: string[],
  sources: Record<string, SourceRead>,
  git: GitExtract,
): CriticalPath {
  const empty: CriticalPath = {
    evaluated: false,
    reason: null,
    n: null,
    denominator: "per-task (queue + worker + fan-in), one sample per landed task carrying all three",
    totalP95Ms: null,
    stage: null,
    stageP95Ms: null,
    share: null,
    components: [],
    e2eP95Ms: null,
    e2eN: null,
  };
  const outcomes = recordsOf(sources, "worker-outcome");
  const steps = recordsOf(sources, "fan-in-step-trace");
  const ready = readyIndex(sources);
  const outcomeByTask = new Map<string, { start: number; ms: number }[]>();
  for (const r of outcomes) {
    const rec = r as Record<string, unknown>;
    if (typeof rec.task !== "string") continue;
    if (rec.reconstructed === true) continue;
    const start = parseTimeMs(rec.started_at ?? rec.dispatched_at);
    const session = workerSessionOf(rec);
    if (start === null || session === null) continue;
    const arr = outcomeByTask.get(rec.task) ?? [];
    arr.push({ start, ms: session.ms });
    outcomeByTask.set(rec.task, arr);
  }
  const fanInByTask = new Map<string, { begin: number; end: number; ff: number | null }>();
  for (const evs of groupFanIn(steps).values()) {
    const task = evs.task;
    const begin = Math.min(...evs.begins);
    const end = Math.max(...evs.ends);
    if (!Number.isFinite(begin) || !Number.isFinite(end) || end < begin) continue;
    // `ff` here is informational; the critical-path total uses the fan-in span (which contains ff),
    // so summing them would double count.
    const ff = evs.ffEntries
      .filter((e) => classifyStepEntry(e) === "executed")
      .map((e) => e.ms)
      .sort((a, b) => a - b)[0] ?? null;
    const prev = fanInByTask.get(task);
    // keep the LATEST run per task (the landing run) — deterministic: larger begin wins
    if (!prev || begin >= prev.begin) fanInByTask.set(task, { begin, end, ff });
  }

  const totals: number[] = [];
  const queueS: number[] = [];
  const workerS: number[] = [];
  const fanInS: number[] = [];
  for (const id of landedIds) {
    const rounds = outcomeByTask.get(id);
    const fan = fanInByTask.get(id);
    if (!rounds || rounds.length === 0 || !fan) continue;
    const firstStart = Math.min(...rounds.map((r) => r.start));
    const worker = rounds.reduce((a, r) => a + r.ms, 0);
    const anchor = latestAtOrBefore(ready.get(id) ?? [], firstStart);
    if (anchor === null) continue;
    const queue = firstStart - anchor;
    if (queue < 0 || queue > 7 * 24 * HOUR_MS) continue;
    const fanMs = fan.end - fan.begin;
    if (fanMs <= 0) continue;
    queueS.push(queue);
    workerS.push(worker);
    fanInS.push(fanMs);
    totals.push(queue + worker + fanMs);
  }

  // Independent ready→done cross-check (does NOT feed the share denominator).
  const e2e: number[] = [];
  for (const l of git.landed) {
    const doneTs = parseTimeMs(l.iso);
    const anchor = latestAtOrBefore(ready.get(l.taskId) ?? [], doneTs ?? Number.NaN);
    if (doneTs === null || anchor === null) continue;
    const v = doneTs - anchor;
    if (v > 0) e2e.push(v);
  }

  if (totals.length === 0) {
    return {
      ...empty,
      reason: "no landed task carries queue + worker + fan-in carriers in this window; the path is not-evaluated (not 0)",
      e2eP95Ms: quantile(e2e, 0.95),
      e2eN: e2e.length || null,
    };
  }
  const comps = [
    { stage: "queue" as const, p50: quantile(queueS, 0.5), p95: quantile(queueS, 0.95) },
    { stage: "worker" as const, p50: quantile(workerS, 0.5), p95: quantile(workerS, 0.95) },
    { stage: "fan-in" as const, p50: quantile(fanInS, 0.5), p95: quantile(fanInS, 0.95) },
  ];
  const sumP95 = comps.reduce((a, c) => a + (c.p95 ?? 0), 0);
  const largest = comps.reduce((a, c) => ((c.p95 ?? -1) > (a.p95 ?? -1) ? c : a), comps[0]);
  const totalP95 = quantile(totals, 0.95);
  return {
    evaluated: true,
    reason: null,
    n: totals.length,
    denominator:
      "share = component P95 / Σ(queue,worker,fan-in P95); each component is a marginal P95 over the SAME " +
      "per-task sample set, so shares are an indicative decomposition and are not summed as an identity",
    totalP95Ms: totalP95,
    stage: largest.stage === "worker" ? "worker-llm" : largest.stage === "queue" ? "queue" : "fan-in",
    stageP95Ms: largest.p95,
    share: sumP95 > 0 && largest.p95 !== null ? Math.round((largest.p95 / sumP95) * 1e6) / 1e6 : null,
    components: comps,
    e2eP95Ms: quantile(e2e, 0.95),
    e2eN: e2e.length || null,
  };
}

// ── carrier index helpers ───────────────────────────────────────────────────────────────────────

export function recordsOf(sources: Record<string, SourceRead>, type: string): unknown[] {
  return sources[type]?.records ?? [];
}

function readyIndex(sources: Record<string, SourceRead>): Map<string, number[]> {
  const byTask = new Map<string, number[]>();
  const push = (task: unknown, ts: unknown) => {
    if (typeof task !== "string") return;
    const t = parseTimeMs(ts);
    if (t === null) return;
    const arr = byTask.get(task) ?? [];
    arr.push(t);
    byTask.set(task, arr);
  };
  for (const r of recordsOf(sources, "task-status-events")) {
    const rec = r as Record<string, unknown>;
    if (rec.to === "ready" && rec.from !== "ready") push(rec.taskId, rec.ts ?? rec.at);
  }
  // Fallback: the promotion outcome's own todo->ready record (a project with no task-status-events
  // carrier still has this one).
  for (const r of recordsOf(sources, "promotion-outcome")) {
    const rec = r as Record<string, unknown>;
    const result = (rec.result ?? {}) as Record<string, unknown>;
    if (rec.action === "promote" && result.ok === true && typeof result.detail === "string" && /todo->ready/.test(result.detail)) {
      push(rec.task_id, rec.ts);
    }
  }
  for (const [k, arr] of byTask) byTask.set(k, [...new Set(arr)].sort((a, b) => a - b));
  return byTask;
}

/** Which worker-outcome field supplied the worker SESSION end. `none` means the record cannot
 *  separate the worker from its fan-in and is therefore excluded from the worker-llm stage. */
export type WorkerEndSource =
  | "worker_exited_at"
  | "lock_requested_at"
  | "suite_started_at"
  | "ended_at_no_fanin"
  | "none";

/** The worker SESSION wall — ONE definition used by both the stage row and the critical path.
 *  `wall_clock_ms` is deliberately not an input: the carriers set `ended_at = fanin_ended_at`, so
 *  the raw wall spans worker + fan-in. `ended_at` is only usable when `fanin_ended_at` is EXPLICITLY
 *  null (no fan-in phase ran), in which case it IS the worker exit. */
export function workerSessionOf(rec: Record<string, unknown>): { ms: number; source: Exclude<WorkerEndSource, "none"> } | null {
  const start = parseTimeMs(rec.started_at ?? rec.dispatched_at);
  if (start === null) return null;
  for (const field of ["worker_exited_at", "lock_requested_at", "suite_started_at"] as const) {
    const end = parseTimeMs(rec[field]);
    if (end !== null && end >= start) return { ms: end - start, source: field };
  }
  if (rec.fanin_ended_at === null) {
    const end = parseTimeMs(rec.ended_at);
    if (end !== null && end >= start) return { ms: end - start, source: "ended_at_no_fanin" };
  }
  return null;
}

export function latestAtOrBefore(sorted: number[], t: number): number | null {
  if (!Number.isFinite(t)) return null;
  let lo = 0;
  let hi = sorted.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans >= 0 ? sorted[ans] : null;
}

/** One step-end record, carrying whether it was an EXECUTION or a skip/cache marker. The carriers
 *  write skipped steps as `durationMs: 0` with a `reason` (`no-scoped-command-declared`,
 *  `cache-hit(worker-premerge)`, `no-baseline`, …). Counting those as 0ms samples would render
 *  "the gate never ran" as "it ran in 0ms" — the 3b shape. They are accounted for separately. */
export interface StepEntry {
  ms: number;
  reason: string | null;
  ok: boolean;
}

export type StepClass = "executed" | "cache-hit" | "skipped";

const SKIP_REASON_RE = /^(?:cache-hit\b.*|no-baseline|not-applicable|not-run|skipped\b.*|no[- ].*declared)$/i;

export function classifyStepEntry(e: StepEntry): StepClass {
  if (!e.reason) return "executed";
  if (/^cache-hit\b/i.test(e.reason)) return "cache-hit";
  if (SKIP_REASON_RE.test(e.reason)) return "skipped";
  // An unrecognized reason is treated as an EXECUTION (a failed run still spent wall time); it is
  // still listed in the step accounting, so it does not disappear.
  return "executed";
}

export interface StepAccountingRow {
  step: string;
  records: number;
  executed: number;
  cacheHit: number;
  skipped: number;
  failedExecutions: number;
  reasons: Record<string, number>;
}

interface FanInRun {
  task: string;
  begins: number[];
  ends: number[];
  /** step-end entries by step name (duration + reason + ok). */
  durations: Map<string, StepEntry[]>;
  ffEntries: StepEntry[];
}

export function groupFanIn(records: unknown[]): Map<string, FanInRun> {
  const runs = new Map<string, FanInRun>();
  for (const r of records) {
    const rec = r as Record<string, unknown>;
    const task = typeof rec.task === "string" ? rec.task : null;
    if (!task) continue;
    const runId = typeof rec.runId === "string" ? rec.runId : "";
    const key = `${task}\u0000${runId}`;
    const run = runs.get(key) ?? { task, begins: [], ends: [], durations: new Map(), ffEntries: [] };
    const t = parseTimeMs(rec.ts);
    if (rec.event === "step-begin" && t !== null) run.begins.push(t);
    if (rec.event === "step-end" && t !== null) {
      run.ends.push(t);
      const d = num(rec.durationMs);
      const step = typeof rec.step === "string" ? rec.step : "";
      if (d !== null && step) {
        const entry: StepEntry = {
          ms: d,
          reason: typeof rec.reason === "string" ? rec.reason : null,
          ok: rec.ok !== false,
        };
        const arr = run.durations.get(step) ?? [];
        arr.push(entry);
        run.durations.set(step, arr);
        if (step === "ff") run.ffEntries.push(entry);
      }
    }
    runs.set(key, run);
  }
  return runs;
}

/** Fold the step-end entries into executed/cache/skipped counters for the steps this instrument
 *  consumes. The accounting is the "deletion map" for non-executions: nothing silently vanishes. */
export function summarizeSteps(entriesByStep: Map<string, StepEntry[]>): StepAccountingRow[] {
  const rows: StepAccountingRow[] = [];
  for (const step of [...entriesByStep.keys()].sort()) {
    const entries = entriesByStep.get(step)!;
    const reasons: Record<string, number> = {};
    let executed = 0;
    let cacheHit = 0;
    let skipped = 0;
    let failedExecutions = 0;
    for (const e of entries) {
      const cls = classifyStepEntry(e);
      if (cls === "executed") {
        executed++;
        if (!e.ok) failedExecutions++;
      } else if (cls === "cache-hit") cacheHit++;
      else skipped++;
      if (e.reason) reasons[e.reason] = (reasons[e.reason] ?? 0) + 1;
    }
    rows.push({ step, records: entries.length, executed, cacheHit, skipped, failedExecutions, reasons });
  }
  return rows;
}

// ── the project profile ────────────────────────────────────────────────────────────────────────

export interface ProjectProfile {
  id: string;
  root: string;
  evaluated: boolean;
  reason: string | null;
  targetBranch: string | null;
  head: string | null;
  sources: {
    type: string;
    path: string | null;
    sha256: string | null;
    lineCount: number | null;
    windowRecordCount: number | null;
    malformedLines: number | null;
    undatedLines: number | null;
    evaluated: boolean;
    reason: string | null;
  }[];
  stages: StageRow[];
  notEvaluated: { id: StageId; reason: string }[];
  /** The deletion map for non-executions: every consumed fan-in step's records, split into
   *  executed / cache-hit / skipped so a skipped step never masquerades as a 0ms sample. */
  stepAccounting: StepAccountingRow[];
  landed: {
    acceptedTasks: number;
    landedCommits: number;
    windowHours: number;
    tasksPerHour: number | null;
    denominator: string;
  } | null;
  retry: {
    nTasks: number | null;
    nRounds: number | null;
    roundsPerTaskP50: number | null;
    roundsPerTaskP95: number | null;
    retriesPerTaskP50: number | null;
    retriesPerTaskP95: number | null;
    finalStateClasses: Record<StateClass, number>;
    excludedReconstructed: number;
    /** Round records with no usable worker-session end (excluded from worker-llm while still
     *  counted in rounds/retries — the two readings must not silently merge). */
    excludedNoWorkerEnd: number;
    workerEndSource: Record<WorkerEndSource, number>;
    denominator: string;
  };
  slot: {
    evaluated: boolean;
    reason: string | null;
    nRounds: number | null;
    busyRoundRatio: number | null;
    idleRoundRatio: number | null;
    busyTimeRatio: number | null;
    meanInFlight: number | null;
    maxInFlight: number | null;
    interRoundGapWindowMs: number;
    denominator: string;
  };
  complexity: {
    evaluated: boolean;
    reason: string | null;
    nLanded: number;
    nWithMerge: number;
    nMissingMerge: number;
    nMissingTouches: number;
    buckets: BucketRow[];
  };
  criticalPath: CriticalPath;
}

function sourceRow(r: SourceRead) {
  return {
    type: r.type,
    path: r.path,
    sha256: r.sha256,
    lineCount: r.lineCount,
    windowRecordCount: r.windowRecordCount,
    malformedLines: r.malformedLines,
    undatedLines: r.undatedLines,
    evaluated: r.evaluated,
    reason: r.reason,
  };
}

export function buildProjectProfile(input: ProjectInput, windowStartMs: number, windowEndMs: number): ProjectProfile {
  const { id, root, sources, git } = input;
  const windowHours = (windowEndMs - windowStartMs) / HOUR_MS;
  const anySourceReadable = Object.values(sources).some((s) => s.evaluated);
  const projectEvaluated = anySourceReadable || git.evaluated;
  const projectReason = projectEvaluated
    ? null
    : `no readable carrier and no git extract: ${Object.values(sources).map((s) => s.reason).filter(Boolean)[0] ?? git.reason ?? "unknown"}`;

  // ── worker rounds (session duration + retry) ──
  //
  // ⚠️ `wall_clock_ms` is NOT the worker session: the carriers set `ended_at = fanin_ended_at`, so
  // the wall spans the worker AND its fan-in. The worker-session end is `worker_exited_at` (falling
  // back to lock_requested_at / suite_started_at, in that order). A record with NO usable end is
  // EXCLUDED and counted — its wall is an attempt (worker+fan-in) reading, not a session reading.
  const workerRoundsByTask = new Map<string, number[]>();
  const roundCountByTask = new Map<string, number>();
  const workerSamples: number[] = [];
  const workerEndSource: Record<WorkerEndSource, number> = {
    worker_exited_at: 0,
    lock_requested_at: 0,
    suite_started_at: 0,
    ended_at_no_fanin: 0,
    none: 0,
  };
  const classCounts: Record<StateClass, number> = { success: 0, "legacy-alias": 0, "non-landed": 0, unrecognized: 0 };
  let excludedReconstructed = 0;
  for (const r of recordsOf(sources, "worker-outcome")) {
    const rec = r as Record<string, unknown>;
    classCounts[classifyFinalState(rec.final_state)]++;
    if (rec.reconstructed === true) {
      excludedReconstructed++;
      continue;
    }
    const task = typeof rec.task === "string" ? rec.task : null;
    if (task) roundCountByTask.set(task, (roundCountByTask.get(task) ?? 0) + 1);
    const session = workerSessionOf(rec);
    if (session === null) {
      workerEndSource.none++;
      continue;
    }
    workerEndSource[session.source]++;
    workerSamples.push(session.ms);
    if (task) {
      const arr = workerRoundsByTask.get(task) ?? [];
      arr.push(session.ms);
      workerRoundsByTask.set(task, arr);
    }
  }
  const roundsPerTask = [...roundCountByTask.values()];
  const retriesPerTask = roundsPerTask.map((n) => Math.max(0, n - 1));

  // ── queue ──
  const ready = readyIndex(sources);
  const queueSamples: number[] = [];
  for (const r of recordsOf(sources, "worker-outcome")) {
    const rec = r as Record<string, unknown>;
    if (typeof rec.task !== "string") continue;
    const start = parseTimeMs(rec.started_at ?? rec.dispatched_at);
    if (start === null) continue;
    const anchor = latestAtOrBefore(ready.get(rec.task) ?? [], start);
    if (anchor === null) continue;
    const q = start - anchor;
    if (q >= 0 && q <= 7 * 24 * HOUR_MS) queueSamples.push(q);
  }

  // ── tool ──
  const toolSamples = recordsOf(sources, "checker-cost")
    .map((r) => num((r as Record<string, unknown>).ms))
    .filter((x): x is number => x !== null && x > 0);

  // ── fan-in stages ──
  const shellSamples: number[] = [];
  const scopedGateSamples: number[] = [];
  const ffSamples: number[] = [];
  const mergeSamples: number[] = [];
  const typecheckSamples: number[] = [];
  const fanInSpans: number[] = [];
  const fanInBeginByTask = new Map<string, number>();
  const stepEntries = new Map<string, StepEntry[]>();
  for (const run of groupFanIn(recordsOf(sources, "fan-in-step-trace")).values()) {
    if (run.begins.length && run.ends.length) {
      const begin = Math.min(...run.begins);
      const end = Math.max(...run.ends);
      if (end > begin) {
        const task = run.task;
        fanInSpans.push(end - begin);
        const prev = fanInBeginByTask.get(task);
        if (prev === undefined || begin > prev) fanInBeginByTask.set(task, begin);
      }
    }
    for (const [step, arr] of run.durations) {
      const acc = stepEntries.get(step) ?? [];
      acc.push(...arr);
      stepEntries.set(step, acc);
      // ONLY executions contribute a duration sample. A skipped/cached step's `durationMs: 0` is a
      // marker, not a measurement (classifyStepEntry carries why).
      const executedMs = arr.filter((e) => classifyStepEntry(e) === "executed").map((e) => e.ms);
      if (step === "scoped-gate") scopedGateSamples.push(...executedMs);
      if (step === "ff") ffSamples.push(...executedMs);
      if (step === "merge-develop") mergeSamples.push(...executedMs);
      if (step === "typecheck") typecheckSamples.push(...executedMs);
      if (SHELL_STEPS.has(step)) shellSamples.push(...executedMs);
    }
  }
  const stepAccounting = summarizeSteps(stepEntries);
  // scoped-test fallback: the per-task suite record when no scoped-gate EXECUTION exists.
  const perTaskSuite = recordsOf(sources, "per-task-suite-records")
    .map((r) => num((r as Record<string, unknown>).durationMs))
    .filter((x): x is number => x !== null && x >= 0);
  const scopedTest = scopedGateSamples.length > 0 ? scopedGateSamples : perTaskSuite;
  const scopedGateAcc = stepAccounting.find((s) => s.step === "scoped-gate");
  const scopedTestEmptyReason =
    scopedGateSamples.length > 0 || perTaskSuite.length > 0
      ? ""
      : scopedGateAcc
        ? `no-executed-samples: ${scopedGateAcc.records} scoped-gate step-end records, 0 executed (cacheHit=${scopedGateAcc.cacheHit}, skipped=${scopedGateAcc.skipped}; reasons=${JSON.stringify(
            scopedGateAcc.reasons,
          )})`
        : "no-records-in-window: no fan-in scoped-gate step and no per-task-suite record in this window";

  const suiteSamples = recordsOf(sources, "verification-round")
    .map((r) => num((r as Record<string, unknown>).durationMs))
    .filter((x): x is number => x !== null && x >= 0);

  // ── suite-wait (worker exit → fan-in/suite start) ──
  // Primary source: the worker-outcome record's own `suite_started_at − worker_exited_at` pair —
  // same-record, no cross-carrier join. Fallback: the fan-in trace's first begin minus the latest
  // worker exit at or before it (only used when no record carries the pair).
  const suiteWaitFromRecords: number[] = [];
  for (const r of recordsOf(sources, "worker-outcome")) {
    const rec = r as Record<string, unknown>;
    const exit = parseTimeMs(rec.worker_exited_at);
    const suiteStart = parseTimeMs(rec.suite_started_at);
    if (exit === null || suiteStart === null) continue;
    const v = suiteStart - exit;
    if (v >= 0 && v <= 7 * 24 * HOUR_MS) suiteWaitFromRecords.push(v);
  }
  const workerExitByTask = new Map<string, number[]>();
  for (const r of recordsOf(sources, "worker-outcome")) {
    const rec = r as Record<string, unknown>;
    if (typeof rec.task !== "string") continue;
    const end = parseTimeMs(rec.worker_exited_at ?? rec.lock_requested_at);
    if (end === null) continue;
    const arr = workerExitByTask.get(rec.task) ?? [];
    arr.push(end);
    workerExitByTask.set(rec.task, arr);
  }
  const suiteWaitFromFanIn: number[] = [];
  for (const [task, begin] of fanInBeginByTask) {
    const anchor = latestAtOrBefore((workerExitByTask.get(task) ?? []).sort((a, b) => a - b), begin);
    if (anchor === null) continue;
    const v = begin - anchor;
    if (v >= 0 && v <= 7 * 24 * HOUR_MS) suiteWaitFromFanIn.push(v);
  }
  const suiteWaitSamples = suiteWaitFromRecords.length > 0 ? suiteWaitFromRecords : suiteWaitFromFanIn;
  const suiteWaitSource = suiteWaitFromRecords.length > 0 ? "worker-outcome:suite_started_at−worker_exited_at" : "fan-in-trace:first-begin−worker-exit";

  // ── stages ──
  const sourceReason = (type: string): string => {
    const s = sources[type];
    if (!s) return `carrier-not-declared: ${type}`;
    if (!s.evaluated) return s.reason ?? "carrier-not-evaluated";
    if ((s.windowRecordCount ?? 0) === 0) return `no-records-in-window: ${s.relPath}`;
    return `no-usable-samples: ${s.relPath}`;
  };
  const stages: StageRow[] = [
    stageFromSamples("queue", queueSamples, sourceReason("worker-outcome")),
    stageNotEvaluated(
      "selector",
      "no-carrier: no raw carrier records the selector call's duration (worker-round records the pick; worker-outcome records a free-text reason); the instrument will not synthesize one",
    ),
    stageFromSamples("worker-llm", workerSamples, sourceReason("worker-outcome")),
    stageFromSamples("tool", toolSamples, sourceReason("checker-cost")),
    stageFromSamples("shell", shellSamples, sourceReason("fan-in-step-trace")),
    stageFromSamples("scoped-test", scopedTest, scopedTestEmptyReason || sourceReason("per-task-suite-records")),
    stageFromSamples("suite", suiteSamples, sourceReason("verification-round")),
    stageFromSamples("fan-in", fanInSpans, sourceReason("fan-in-step-trace")),
    stageFromSamples("land", ffSamples, sourceReason("fan-in-step-trace")),
    stageFromSamples("merge-develop", mergeSamples, sourceReason("fan-in-step-trace")),
    stageFromSamples("typecheck", typecheckSamples, sourceReason("fan-in-step-trace")),
    stageFromSamples(
      "suite-wait",
      suiteWaitSamples,
      `no-records-in-window: no task carries both a worker exit and a suite/fan-in start (${suiteWaitSource})`,
    ),
  ];

  // ── landed ──
  const landedIds = [...new Set(git.landed.map((l) => l.taskId))].sort();
  const landed = git.evaluated
    ? {
        acceptedTasks: landedIds.length,
        landedCommits: git.landed.length,
        windowHours,
        tasksPerHour: ratio(landedIds.length, windowHours),
        denominator: `distinct done-flip task ids / ${windowHours}h window (numerator=${landedIds.length}, commits=${git.landed.length})`,
      }
    : null;

  // ── slot ──
  const roundRecords = recordsOf(sources, "worker-round") as Record<string, unknown>[];
  const points = roundRecords
    .map((r) => ({ t: parseTimeMs(r.ts), inFlight: num(r.in_flight) }))
    .filter((p): p is { t: number; inFlight: number } => p.t !== null && p.inFlight !== null)
    .sort((a, b) => a.t - b.t);
  let slot: ProjectProfile["slot"];
  if (points.length === 0) {
    slot = {
      evaluated: false,
      reason: sourceReason("worker-round"),
      nRounds: null,
      busyRoundRatio: null,
      idleRoundRatio: null,
      busyTimeRatio: null,
      meanInFlight: null,
      maxInFlight: null,
      interRoundGapWindowMs: INTER_ROUND_GAP_WINDOW_MS,
      denominator: "worker-round records with a numeric in_flight (n)",
    };
  } else {
    const busy = points.filter((p) => p.inFlight > 0).length;
    let busyDt = 0;
    let totalDt = 0;
    for (let i = 1; i < points.length; i++) {
      const dt = Math.min(INTER_ROUND_GAP_WINDOW_MS, Math.max(0, points[i].t - points[i - 1].t));
      totalDt += dt;
      if (points[i - 1].inFlight > 0) busyDt += dt;
    }
    slot = {
      evaluated: true,
      reason: null,
      nRounds: points.length,
      busyRoundRatio: ratio(busy, points.length),
      idleRoundRatio: ratio(points.length - busy, points.length),
      busyTimeRatio: ratio(busyDt, totalDt),
      meanInFlight: Math.round((points.reduce((a, p) => a + p.inFlight, 0) / points.length) * 1e6) / 1e6,
      maxInFlight: points.reduce((a, p) => (p.inFlight > a ? p.inFlight : a), 0),
      interRoundGapWindowMs: INTER_ROUND_GAP_WINDOW_MS,
      denominator: `time-weighted over ${points.length} rounds; inter-round dt capped at ${INTER_ROUND_GAP_WINDOW_MS}ms`,
    };
  }

  // ── complexity ──
  const complexity = buildComplexity(landedIds, git, workerRoundsByTask);

  // ── critical path ──
  const criticalPath = buildCriticalPath(landedIds, sources, git);

  return {
    id,
    root,
    evaluated: projectEvaluated,
    reason: projectReason,
    targetBranch: git.targetBranch,
    head: git.head,
    sources: Object.values(sources)
      .map(sourceRow)
      .sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : 0)),
    stages,
    notEvaluated: stages.filter((s) => !s.evaluated).map((s) => ({ id: s.id, reason: s.reason ?? "not-evaluated" })),
    stepAccounting,
    landed,
    retry: {
      nTasks: roundCountByTask.size || null,
      nRounds: roundsPerTask.reduce((a, b) => a + b, 0) || null,
      roundsPerTaskP50: quantile(roundsPerTask, 0.5),
      roundsPerTaskP95: quantile(roundsPerTask, 0.95),
      retriesPerTaskP50: quantile(retriesPerTask, 0.5),
      retriesPerTaskP95: quantile(retriesPerTask, 0.95),
      finalStateClasses: classCounts,
      excludedReconstructed,
      excludedNoWorkerEnd: workerEndSource.none,
      workerEndSource,
      denominator: "tasks with ≥1 non-reconstructed worker-outcome record in the window (nTasks); retries = rounds−1",
    },
    slot,
    complexity,
    criticalPath,
  };
}

// ── snapshot freeze / replay ──────────────────────────────────────────────────────────────────

export interface SnapshotManifest {
  schema: string;
  version: number;
  window: { start: string; end: string; hours: number; timezone: "UTC" };
  projects: {
    id: string;
    root: string;
    targetBranch: string | null;
    head: string | null;
    sources: {
      type: string;
      file: string | null;
      /** The ORIGINAL live carrier path — replay reports it, so the artifact keeps naming where the
       *  raw source actually lives (the snapshot file is an implementation detail). */
      originalPath: string | null;
      sha256: string | null;
      lineCount: number | null;
      windowRecordCount: number | null;
    }[];
  }[];
}

function safeName(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]/g, "_");
}

export function snapshotFileFor(projectId: string, type: string): string {
  return `${safeName(projectId)}__${safeName(type)}.jsonl`;
}

export function gitFileFor(projectId: string): string {
  return `${safeName(projectId)}__git.json`;
}

export function writeSnapshot(
  dir: string,
  projects: { id: string; root: string; sources: Record<string, SourceRead>; git: GitExtract }[],
  windowStartMs: number,
  windowEndMs: number,
): SnapshotManifest {
  fs.mkdirSync(dir, { recursive: true });
  const manifest: SnapshotManifest = {
    schema: SCHEMA,
    version: SCHEMA_VERSION,
    window: {
      start: isoOf(windowStartMs),
      end: isoOf(windowEndMs),
      hours: (windowEndMs - windowStartMs) / HOUR_MS,
      timezone: "UTC",
    },
    projects: [],
  };
  for (const p of projects.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const srcRows: SnapshotManifest["projects"][number]["sources"] = [];
    for (const type of Object.keys(p.sources).sort()) {
      const s = p.sources[type];
      if (s.evaluated) {
        const file = snapshotFileFor(p.id, type);
        const bytes = s.records.map((r) => JSON.stringify(canonicalValue(r))).join("\n") + (s.records.length ? "\n" : "");
        fs.writeFileSync(path.join(dir, file), bytes);
        srcRows.push({
          type,
          file,
          originalPath: s.path,
          sha256: s.sha256,
          lineCount: s.lineCount,
          windowRecordCount: s.windowRecordCount,
        });
      } else {
        srcRows.push({
          type,
          file: null,
          originalPath: s.path,
          sha256: null,
          lineCount: s.lineCount,
          windowRecordCount: null,
        });
      }
    }
    fs.writeFileSync(path.join(dir, gitFileFor(p.id)), JSON.stringify(canonicalValue(p.git), null, 0) + "\n");
    manifest.projects.push({
      id: p.id,
      root: p.root,
      targetBranch: p.git.targetBranch,
      head: p.git.head,
      sources: srcRows,
    });
  }
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(canonicalValue(manifest), null, 2) + "\n");
  return manifest;
}

export function readSnapshot(dir: string): {
  manifest: SnapshotManifest;
  projects: { id: string; root: string; sources: Record<string, SourceRead>; git: GitExtract }[];
} {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")) as SnapshotManifest;
  const projects = manifest.projects.map((p) => {
    const sources: Record<string, SourceRead> = {};
    for (const s of p.sources) {
      const spec = SOURCE_SPECS.find((x) => x.type === s.type) ?? { type: s.type, relPath: `snapshot:${s.file}`, tsFields: [] };
      if (s.file === null || s.sha256 === null) {
        sources[s.type] = {
          type: s.type,
          relPath: spec.relPath,
          path: s.originalPath ?? null,
          evaluated: false,
          reason: "snapshot-carrier-not-evaluated: absent at freeze time",
          sha256: null,
          fileSha256: null,
          lineCount: s.lineCount,
          windowRecordCount: null,
          malformedLines: null,
          undatedLines: null,
          records: [],
        };
        continue;
      }
      const raw = fs.readFileSync(path.join(dir, s.file), "utf8");
      const records: unknown[] = [];
      let malformed = 0;
      for (const line of raw.split("\n")) {
        if (!line.trim()) continue;
        try {
          records.push(JSON.parse(line));
        } catch {
          malformed++;
        }
      }
      sources[s.type] = {
        type: s.type,
        relPath: spec.relPath,
        // The ORIGINAL live carrier path (AC2 asks for the raw source's path). The snapshot file is
        // in `file`/`sha256`; it is where the bytes were read from during replay.
        path: s.originalPath ?? path.join(dir, s.file),
        evaluated: records.length > 0 || malformed === 0,
        reason: records.length === 0 && malformed > 0 ? "snapshot-carrier-unparseable" : null,
        sha256: s.sha256,
        fileSha256: sha256Hex(raw),
        lineCount: s.lineCount,
        windowRecordCount: records.length,
        malformedLines: malformed,
        undatedLines: 0,
        records,
      };
    }
    const git = JSON.parse(fs.readFileSync(path.join(dir, gitFileFor(p.id)), "utf8")) as GitExtract;
    return { id: p.id, root: p.root, sources, git };
  });
  return { manifest, projects };
}

// ── document ────────────────────────────────────────────────────────────────────────────────────

export interface ProfileDoc {
  schema: string;
  version: number;
  generatedAt: string;
  window: { start: string; end: string; hours: number; timezone: "UTC" };
  method: {
    stageDefinitions: StageDefinition[];
    bucketDefinitions: Record<string, unknown>;
    minBucketN: number;
    retryDefinition: string;
    slotDefinition: string;
    acceptedLandedDefinition: string;
  };
  inputs: {
    mode: "live" | "snapshot" | "mixed";
    snapshotPath: string | null;
    frozen: boolean;
    manifestSha256: string | null;
  };
  projects: ProjectProfile[];
  replay: {
    generatedAtExcluded: true;
    canonicalSha256: string;
    replayCommand: string;
  };
}

export function buildProfileDoc(opts: {
  projects: { id: string; root: string; sources: Record<string, SourceRead>; git: GitExtract }[];
  windowStartMs: number;
  windowEndMs: number;
  generatedAt: string;
  inputMode: "live" | "snapshot" | "mixed";
  snapshotPath: string | null;
  manifestSha256: string | null;
  replayCommand: string;
}): ProfileDoc {
  const profiles = opts.projects
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((p) => buildProjectProfile(p, opts.windowStartMs, opts.windowEndMs));
  const doc: ProfileDoc = {
    schema: SCHEMA,
    version: SCHEMA_VERSION,
    generatedAt: opts.generatedAt,
    window: {
      start: isoOf(opts.windowStartMs),
      end: isoOf(opts.windowEndMs),
      hours: (opts.windowEndMs - opts.windowStartMs) / HOUR_MS,
      timezone: "UTC",
    },
    method: {
      stageDefinitions: STAGE_DEFINITIONS,
      bucketDefinitions: {
        changedLines: CHANGED_LINE_BUCKETS.map((b) => b.id),
        touches: TOUCHES_BUCKETS.map((b) => b.id),
        testTier: [...TEST_TIERS],
      },
      minBucketN: MIN_BUCKET_N,
      retryDefinition: "rounds per task = non-reconstructed worker-outcome records per task; retries = rounds − 1",
      slotDefinition: `round-busy = in_flight>0; time-weighted busy ratio over inter-round dt capped at ${INTER_ROUND_GAP_WINDOW_MS}ms`,
      acceptedLandedDefinition:
        "distinct task ids with a done-flip commit on the target branch inside the window; the flip is fan-in's product after acceptance, not re-adjudicated here",
    },
    inputs: {
      mode: opts.inputMode,
      snapshotPath: opts.snapshotPath,
      // `frozen` = this artifact's input has a materialized snapshot (written now or replayed).
      frozen: opts.inputMode === "snapshot" || opts.snapshotPath !== null,
      manifestSha256: opts.manifestSha256,
    },
    projects: profiles,
  } as ProfileDoc;
  doc.replay = {
    generatedAtExcluded: true,
    canonicalSha256: canonicalSha256(doc as unknown as Record<string, unknown>),
    replayCommand: opts.replayCommand,
  };
  return doc;
}

// ── markdown rendering ──────────────────────────────────────────────────────────────────────────

function fmtMs(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "NOT-EVALUATED";
  if (v >= 1000) return `${(v / 1000).toFixed(1)}s`;
  return `${v.toFixed(0)}ms`;
}

function fmtRatio(v: number | null): string {
  return v === null ? "NOT-EVALUATED" : v.toFixed(3);
}

export function renderMarkdown(doc: ProfileDoc): string {
  const L: string[] = [];
  L.push("# 执行吞吐 72h 分阶段画像（机器基线）");
  L.push("");
  L.push(`> 生成于 \`${doc.generatedAt}\` · 窗口 \`${doc.window.start}\` → \`${doc.window.end}\`（UTC，${doc.window.hours}h）`);
  L.push(">");
  L.push("> 机器基线是 `docs/analysis/execution-throughput-profile-72h.json`；本文是它的可读视图。");
  L.push("> 复跑：见文末命令。同一 frozen input 的 canonical JSON sha256 = `" + doc.replay.canonicalSha256 + "`。");
  L.push("");
  L.push("## 口径");
  L.push("");
  L.push("- **accepted landed tasks/h** = 窗口内目标分支上 done-flip 提交去重后的任务数 ÷ 窗口小时数。done-flip 是 fan-in 在验收门通过后的产物，本工具不重新裁定验收。");
  L.push("- **阶段 P50/P95** 是各阶段**边缘分布**，每个阶段自带 n 与分母；不同阶段的任务集合不同，⛔ 不把不同阶段的 P95 相加冒充端到端恒等式。");
  L.push("- **critical path** 只用同一批「同时具备 queue + worker + fan-in 载体」的已落地任务做逐任务可加分解；share 的分母写在 `criticalPath.denominator`。");
  L.push("- **not-evaluated**：缺失载体、损坏载体、窗口内空样本一律 `n=null/p50=null` 并给出原因，**不补零**。");
  L.push("- **复杂度分桶**：changed-lines / Touches 数 / test tier；n < " + doc.method.minBucketN + " 标 `insufficient-sample`，不跨桶外推。");
  L.push("");
  L.push("## 总表");
  L.push("");
  L.push("| 项目 | 状态 | accepted landed | tasks/h | worker P95 | fan-in P95 | P95 关键路径 | 占比 |");
  L.push("|---|---|---|---|---|---|---|---|");
  for (const p of doc.projects) {
    const c = p.criticalPath;
    L.push(
      `| ${p.id} | ${p.evaluated ? "evaluated" : "NOT-EVALUATED"} | ${p.landed ? p.landed.acceptedTasks : "—"} | ${
        p.landed ? fmtRatio(p.landed.tasksPerHour) : "—"
      } | ${fmtMs(p.stages.find((s) => s.id === "worker-llm")!.p95)} | ${fmtMs(
        p.stages.find((s) => s.id === "fan-in")!.p95,
      )} | ${c.evaluated ? c.stage : "NOT-EVALUATED"} | ${c.evaluated ? fmtRatio(c.share) : "—"} |`,
    );
  }
  L.push("");
  for (const p of doc.projects) {
    L.push(`## ${p.id}`);
    L.push("");
    L.push(`- root: \`${p.root}\` · target branch: \`${p.targetBranch ?? "NOT-EVALUATED"}\` · head: \`${p.head ?? "NOT-EVALUATED"}\``);
    if (!p.evaluated) L.push(`- **项目 NOT-EVALUATED**: ${p.reason}`);
    L.push("");
    L.push("### 原始输入（指纹）");
    L.push("");
    L.push("| source | path | sha256 | lineCount | windowRecords | malformed | evaluated |");
    L.push("|---|---|---|---|---|---|---|");
    for (const s of p.sources) {
      L.push(
        `| ${s.type} | \`${s.path ?? "—"}\` | \`${s.sha256 ?? "—"}\` | ${s.lineCount ?? "—"} | ${s.windowRecordCount ?? "—"} | ${
          s.malformedLines ?? "—"
        } | ${s.evaluated ? "yes" : `no (${s.reason})`} |`,
      );
    }
    L.push("");
    L.push("### 阶段 P50/P95");
    L.push("");
    L.push("| stage | n | P50 | P95 | min | max | 载体 |");
    L.push("|---|---|---|---|---|---|---|");
    for (const s of p.stages) {
      L.push(
        `| ${s.id} | ${s.n ?? "—"} | ${fmtMs(s.p50)} | ${fmtMs(s.p95)} | ${s.min === null ? "—" : fmtMs(s.min)} | ${
          s.max === null ? "—" : fmtMs(s.max)
        } | ${s.evaluated ? "evaluated" : `NOT-EVALUATED: ${s.reason}`} |`,
      );
    }
    L.push("");
    if (p.stepAccounting.length) {
      L.push("#### fan-in 步记账（跳过/缓存 ≠ 0ms）");
      L.push("");
      L.push("| step | records | executed | cache-hit | skipped | failed executions | reasons |");
      L.push("|---|---|---|---|---|---|---|");
      for (const s of p.stepAccounting) {
        L.push(
          `| ${s.step} | ${s.records} | ${s.executed} | ${s.cacheHit} | ${s.skipped} | ${s.failedExecutions} | ${
            Object.keys(s.reasons).length ? Object.entries(s.reasons).map(([k, v]) => `${k}×${v}`).join(", ") : "—"
          } |`,
        );
      }
      L.push("");
    }
    if (p.landed) {
      L.push(`**accepted landed**: ${p.landed.acceptedTasks} tasks / ${p.landed.windowHours}h = ${fmtRatio(p.landed.tasksPerHour)} tasks/h（分母：${p.landed.denominator}）`);
    } else {
      L.push("**accepted landed**: NOT-EVALUATED（target branch / git 不可读）");
    }
    L.push("");
    L.push(
      `**retry/task**: nTasks=${p.retry.nTasks ?? "—"} · rounds/task P50=${fmtRatio(p.retry.roundsPerTaskP50)} P95=${fmtRatio(
        p.retry.roundsPerTaskP95,
      )} · retries/task P50=${fmtRatio(p.retry.retriesPerTaskP50)} P95=${fmtRatio(p.retry.retriesPerTaskP95)}`,
    );
    L.push(
      `**slot**: ${
        p.slot.evaluated
          ? `rounds=${p.slot.nRounds} · busy(round)=${fmtRatio(p.slot.busyRoundRatio)} · idle=${fmtRatio(
              p.slot.idleRoundRatio,
            )} · busy(time)=${fmtRatio(p.slot.busyTimeRatio)} · mean in-flight=${fmtRatio(p.slot.meanInFlight)}`
          : `NOT-EVALUATED: ${p.slot.reason}`
      }`,
    );
    L.push("");
    L.push("### 复杂度分桶");
    L.push("");
    L.push("| axis | bucket | n | comparable | mean changed-lines | worker P50 | worker P95 | retries P50 |");
    L.push("|---|---|---|---|---|---|---|---|");
    for (const b of p.complexity.buckets) {
      L.push(
        `| ${b.axis} | ${b.bucket} | ${b.n} | ${b.insufficientSample ? "NO（insufficient-sample）" : "yes"} | ${
          b.stats?.meanChangedLines ?? "—"
        } | ${fmtMs(b.stats?.workerMsP50 ?? null)} | ${fmtMs(b.stats?.workerMsP95 ?? null)} | ${fmtRatio(
          b.stats?.retriesPerTaskP50 ?? null,
        )} |`,
      );
    }
    if (p.complexity.evaluated) {
      L.push(
        `> 复杂度分母：landed=${p.complexity.nLanded} · 有落地 merge=${p.complexity.nWithMerge} · 缺 merge=${p.complexity.nMissingMerge} · 缺 Touches=${p.complexity.nMissingTouches}（缺失者不进入任何 bucket，不当作 0 行/0 Touches）`,
      );
    } else {
      L.push(`\n复杂度分桶 NOT-EVALUATED：${p.complexity.reason}`);
    }
    L.push("");
    L.push("### 关键路径（P95）");
    L.push("");
    if (p.criticalPath.evaluated) {
      const c = p.criticalPath;
      L.push(`- 最大 P95 阶段：**${c.stage}** = ${fmtMs(c.stageP95Ms)}，占总延迟 **${fmtRatio(c.share)}**（分母：${c.denominator}）`);
      for (const comp of c.components) L.push(`  - ${comp.stage}: P50=${fmtMs(comp.p50)} · P95=${fmtMs(comp.p95)}`);
      L.push(`- 逐任务路径总 P95 = ${fmtMs(c.totalP95Ms)}（n=${c.n}）；独立 ready→done P95 = ${fmtMs(c.e2eP95Ms)}（n=${c.e2eN ?? "—"}）`);
    } else {
      L.push(`NOT-EVALUATED：${p.criticalPath.reason}`);
      if (p.criticalPath.e2eP95Ms !== null) L.push(`- 独立 ready→done P95 = ${fmtMs(p.criticalPath.e2eP95Ms)}（n=${p.criticalPath.e2eN}）`);
    }
    L.push("");
  }
  L.push("## 复跑");
  L.push("");
  L.push("```bash");
  L.push(doc.replay.replayCommand);
  L.push("```");
  L.push("");
  L.push(`> 同一 frozen input 重放两次，除 \`generatedAt\` 外 canonical JSON 的 sha256 相同：\`${doc.replay.canonicalSha256}\`。`);
  L.push("");
  return L.join("\n");
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────

const USAGE = `execution-throughput-profile.ts — frozen 72h execution-stage profile across projects.

Usage:
  node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts \\
    --project <id>=<root> [--project <id>=<root> ...] \\
    --end <ISO> [--window-hours 72] [--snapshot-out <dir>] [--out-json <file>] [--out-md <file>] [--json]

Replay (no live carriers / no git):
  node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts \\
    --snapshot-in <dir> --out-json <file> [--out-md <file>] [--json]

Flags:
  --project <id>=<root>   project id + root (repeatable; live mode)
  --end <ISO>             window end, UTC (default: the current UTC hour)
  --window-hours <n>      window length (default ${DEFAULT_WINDOW_HOURS})
  --snapshot-out <dir>    freeze the in-window records + git extract
  --snapshot-in <dir>     replay from a frozen snapshot
  --out-json <file>       write the machine artifact
  --out-md <file>         write the markdown view
  --json                  print the artifact to stdout
  --no-write              with --out-json/--out-md: validate, do not write
  --help                  this text
Exit: 0 on a produced profile (not-evaluated faces live in the artifact), 2 on usage error.`;

interface Args {
  projects: { id: string; root: string }[];
  endMs: number;
  windowHours: number;
  snapshotOut: string | null;
  snapshotIn: string | null;
  outJson: string | null;
  outMd: string | null;
  json: boolean;
  noWrite: boolean;
}

// Finding `parsecli-nine-divergent` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798717507069`): the token loop is gone; the flag TABLE goes to the ONE shared
// parser (`gate-script-base.parseArgs`) and what remains is only what the parser must not own
// (`<id>=<root>`, the live-vs-snapshot rules, the ISO window). `help`/`errors` are `"return"` because
// this module owns the usage TEXT and the exit codes; `unknown: "reject"` is declared explicitly (the
// inherited `"accept"` default stores a typo'd flag AND eats the next token as its value — 硬规则 3b).
function parseCli(argv: string[]): Args | { help: true } | { error: string } {
  const parsed = baseParseArgs(["node", "execution-throughput-profile", ...argv], {
    minArgs: 0,
    usage: "--project <id>=<root> [--project ...] [--end <ISO>] [--window-hours <n>] [--snapshot-out <dir>] [--snapshot-in <dir>] [--out-json <file>] [--out-md <file>] [--json] [--no-write] [--help]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      project: { type: "string[]" },
      end: { type: "string" },
      "window-hours": { type: "string" },
      "snapshot-out": { type: "string" },
      "snapshot-in": { type: "string" },
      "out-json": { type: "string" },
      "out-md": { type: "string" },
      json: { type: "boolean" },
      "no-write": { type: "boolean" },
    },
  });
  if (parsed.help) return { help: true };
  if (parsed.error) return { error: parsed.error };
  if (parsed.args.length > 0) return { error: `unknown flag: ${parsed.args[0]}` };
  const str = (v: string | boolean | undefined): string | undefined => (typeof v === "string" ? v : undefined);
  const projects: { id: string; root: string }[] = [];
  const endRaw = str(parsed.flags.end) ?? null;
  let windowHours = DEFAULT_WINDOW_HOURS;
  const snapshotOut = str(parsed.flags["snapshot-out"]) ?? null;
  const snapshotIn = str(parsed.flags["snapshot-in"]) ?? null;
  const outJson = str(parsed.flags["out-json"]) ?? null;
  const outMd = str(parsed.flags["out-md"]) ?? null;
  const json = parsed.flags.json === true;
  const noWrite = parsed.flags["no-write"] === true;
  for (const raw of parsed.lists?.project ?? []) {
    if (!raw) return { error: "--project needs <id>=<root>" };
    const eq = raw.indexOf("=");
    if (eq <= 0) return { error: `--project needs <id>=<root>, got ${raw}` };
    projects.push({ id: raw.slice(0, eq), root: raw.slice(eq + 1) });
  }
  const endGiven = parsed.flags.end !== undefined;
  if (endGiven && !endRaw) return { error: "--end needs an ISO timestamp" };
  const windowRaw = str(parsed.flags["window-hours"]);
  if (windowRaw !== undefined) {
    const n = Number(windowRaw);
    if (windowRaw === "" || !Number.isFinite(n) || n <= 0) return { error: `--window-hours needs a positive number, got ${windowRaw}` };
    windowHours = n;
  }
  if (parsed.flags["snapshot-out"] !== undefined && !snapshotOut) return { error: "--snapshot-out needs a directory" };
  if (parsed.flags["snapshot-in"] !== undefined && !snapshotIn) return { error: "--snapshot-in needs a directory" };
  if (parsed.flags["out-json"] !== undefined && !outJson) return { error: "--out-json needs a file" };
  if (parsed.flags["out-md"] !== undefined && !outMd) return { error: "--out-md needs a file" };
  if (snapshotIn && snapshotOut) return { error: "--snapshot-in and --snapshot-out are mutually exclusive" };
  if (snapshotIn && projects.length) return { error: "--project is live-mode only; a snapshot already names its projects" };
  if (!snapshotIn && projects.length === 0) return { error: "live mode needs at least one --project <id>=<root>" };
  let endMs: number;
  if (endRaw) {
    const t = Date.parse(endRaw);
    if (!Number.isFinite(t)) return { error: `--end is not an ISO timestamp: ${endRaw}` };
    endMs = t;
  } else {
    // floor to the current UTC hour: the window end is a property of the RUN, recorded verbatim.
    endMs = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
  }
  return { projects, endMs, windowHours, snapshotOut, snapshotIn, outJson, outMd, json, noWrite };
}

export async function runProfile(opts: {
  projects: { id: string; root: string }[];
  endMs: number;
  windowHours: number;
  snapshotOut?: string | null;
  snapshotIn?: string | null;
  generatedAt?: string;
}): Promise<ProfileDoc> {
  const windowEndMs = opts.endMs;
  const windowStartMs = windowEndMs - opts.windowHours * HOUR_MS;
  const generatedAt = opts.generatedAt ?? new Date().toISOString();

  if (opts.snapshotIn) {
    const { manifest, projects } = readSnapshot(opts.snapshotIn);
    // The window is a property of the FROZEN input, not of the replay invocation: replaying later
    // must reproduce the same artifact, so the manifest's verbatim window wins.
    const frozenStart = Date.parse(manifest.window.start);
    const frozenEnd = Date.parse(manifest.window.end);
    if (!Number.isFinite(frozenStart) || !Number.isFinite(frozenEnd) || frozenEnd <= frozenStart) {
      throw new Error(`snapshot manifest has an invalid window: ${manifest.window.start} → ${manifest.window.end}`);
    }
    const manifestSha = sha256Hex(canonicalJson(manifest));
    return buildProfileDoc({
      projects,
      windowStartMs: frozenStart,
      windowEndMs: frozenEnd,
      generatedAt,
      inputMode: "snapshot",
      snapshotPath: opts.snapshotIn,
      manifestSha256: manifestSha,
      replayCommand: `node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts --snapshot-in ${opts.snapshotIn} --json`,
    });
  }

  const loaded: { id: string; root: string; sources: Record<string, SourceRead>; git: GitExtract }[] = [];
  for (const p of opts.projects) {
    const sources: Record<string, SourceRead> = {};
    for (const spec of SOURCE_SPECS) {
      sources[spec.type] = await readSourceWindow(path.join(p.root, spec.relPath), spec, windowStartMs, windowEndMs);
    }
    const gitExtract = readGitExtract(p.root, windowStartMs, windowEndMs);
    loaded.push({ id: p.id, root: p.root, sources, git: gitExtract });
  }

  let manifestSha: string | null = null;
  if (opts.snapshotOut) {
    const manifest = writeSnapshot(opts.snapshotOut, loaded, windowStartMs, windowEndMs);
    manifestSha = sha256Hex(canonicalJson(manifest));
  } else {
    // The in-memory manifest is the same fingerprint surface even when nothing is written.
    const manifest: SnapshotManifest = {
      schema: SCHEMA,
      version: SCHEMA_VERSION,
      window: { start: isoOf(windowStartMs), end: isoOf(windowEndMs), hours: opts.windowHours, timezone: "UTC" },
      projects: loaded
        .map((p) => ({
          id: p.id,
          root: p.root,
          targetBranch: p.git.targetBranch,
          head: p.git.head,
          sources: Object.keys(p.sources)
            .sort()
            .map((t) => ({
              type: t,
              file: null,
              originalPath: p.sources[t].path,
              sha256: p.sources[t].sha256,
              lineCount: p.sources[t].lineCount,
              windowRecordCount: p.sources[t].windowRecordCount,
            })),
        }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    };
    manifestSha = sha256Hex(canonicalJson(manifest));
  }

  const projectArgs = opts.projects.map((p) => `--project ${p.id}=${p.root}`).join(" ");
  return buildProfileDoc({
    projects: loaded,
    windowStartMs,
    windowEndMs,
    generatedAt,
    inputMode: "live",
    snapshotPath: opts.snapshotOut ?? null,
    manifestSha256: manifestSha,
    replayCommand: `node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts ${projectArgs} --end ${isoOf(windowEndMs)} --window-hours ${opts.windowHours} --snapshot-out <dir> --out-json <file> --out-md <file>`,
  });
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const parsed = parseCli(argv);
  if ("help" in parsed) {
    console.log(USAGE);
    return 0;
  }
  if ("error" in parsed) {
    console.error(`execution-throughput-profile: ${parsed.error}\n\n${USAGE}`);
    return 2;
  }
  const doc = await runProfile({
    projects: parsed.projects,
    endMs: parsed.endMs,
    windowHours: parsed.windowHours,
    snapshotOut: parsed.snapshotOut,
    snapshotIn: parsed.snapshotIn,
  });
  if (parsed.json) console.log(JSON.stringify(doc, null, 2));
  if (parsed.outJson) {
    const text = JSON.stringify(doc, null, 2) + "\n";
    if (parsed.noWrite) {
      console.error(`--no-write: would have written ${parsed.outJson} (${text.length} bytes)`);
    } else {
      fs.mkdirSync(path.dirname(path.resolve(parsed.outJson)), { recursive: true });
      fs.writeFileSync(parsed.outJson, text);
    }
  }
  if (parsed.outMd) {
    const md = renderMarkdown(doc);
    if (parsed.noWrite) {
      console.error(`--no-write: would have written ${parsed.outMd} (${md.length} bytes)`);
    } else {
      fs.mkdirSync(path.dirname(path.resolve(parsed.outMd)), { recursive: true });
      fs.writeFileSync(parsed.outMd, md);
    }
  }
  if (!parsed.json && !parsed.outJson && !parsed.outMd) {
    // The profile's own summary line — still exit 0: not-evaluated faces live in the artifact.
    for (const p of doc.projects) {
      const w = p.stages.find((s) => s.id === "worker-llm")!;
      console.log(
        `${p.id}: ${p.evaluated ? "evaluated" : "NOT-EVALUATED"} landed=${p.landed?.acceptedTasks ?? "—"} workerP95=${w.p95 ?? "—"}`,
      );
    }
  }
  return 0;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
if (isDirectEntry(import.meta, process.argv[1], "execution-throughput-profile")) {
  main().then((code) => process.exit(code));
}

// Re-exported for the test's positional assertions (the ONE parser/classifier, never a copy).
export { parseTouchEntries as _parseTouchEntries, classifyFinalState as _classifyFinalState };
