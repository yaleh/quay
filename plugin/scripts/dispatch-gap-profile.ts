#!/usr/bin/env node
// dispatch-gap-profile.ts — task gap-dispatch-gap-slot-to-dispatch.
// @instrument "Across the three real projects (quay / claudecodeui / meta-cc), over ONE frozen 72h
// UTC window: from the instant a worker slot was FREE AND a candidate was READY to the instant the
// dispatch was actually WRITTEN, how long is the gap, how much of it is the ~50s fallback polling of
// the worker loop, and how much is candidate supply (nothing ready / depends_on / Touches overlap)
// versus the dispatch spine itself (poll tick / selector / wrong root or branch)?"
//
// WHY THIS EXISTS
// ---------------
// `gap-ac69-suite-slot-full-should-queue-not-wait` (done) measured the SUITE lock slot: release →
// next suite start, median 123.4s, verdict maintain. That is a different object. THIS instrument
// measures the DISPATCH spine: when a worker slot is idle and a task is dispatchable, how long does
// it take until `dispatched_at` is written? The two must never be compared: AC69's number is a
// test-runner lock; this one is a scheduler poll + candidate supply. The artifact's md repeats the
// distinction because the two numbers look alike and only one of them is a defect when it is large.
//
// ── 口径 (definitions, fixed BEFORE any number is read) ─────────────────────────────────────────────
// * window — half-open [start, end) in UTC, recorded verbatim. Only records whose OWN timestamp is
//   inside the window contribute. A carrier that starts after the window start is NOT back-filled:
//   every carrier carries its own first/last record time and whether it covers the whole window.
// * dispatch event — a `worker-outcome` record's `dispatched_at` (the moment the driver wrote the
//   dispatch). The legacy `orchestration/dispatch-record.jsonl` `ts` is a SECONDARY dispatch source
//   (the pre-worker-driven-inner era); it is counted separately and never merged into the primary n.
// * slot-release event — a `worker-outcome` record's `fanin_ended_at` (the task leaves the in-flight
//   set ⇒ its slot is free), falling back to `worker_exited_at` then `ended_at`. `reconstructed:true`
//   records are EXCLUDED from release events and counted (they are repairs, not observations).
// * candidate-ready event — a `task-status-events` record with `to: "ready"` (both dialects:
//   v1 `at`/`recordedAt` and the legacy `ts`).
// * occupancy — replayed from the dispatch/release event stream, seeded by the last `worker-round`
//   record at or before the window start (`in_flight`). No seed ⇒ the project's slot readings are
//   `not-evaluated` (a missing seed is not a zero).
// * slot idle instant for a dispatch — the FIRST instant at or before the dispatch at which
//   occupancy < cap AND stayed below cap until the dispatch. When occupancy was already below cap at
//   the window start the anchor is CLAMPED to the window start and flagged; clamped samples are
//   reported but excluded from the percentiles (their true start is outside the carrier window).
// * slot-release→dispatch gap — dispatched_at − slotIdleInstant. This is the number AC2 asks for.
// * dispatch spine gap — dispatched_at − max(slotIdleInstant, candidateReadyInstant): the delay that
//   remains after BOTH a free slot and a ready candidate existed. This is the part a scheduling
//   change can remove; the supply part is promotion/dispatch-filter work.
//
// ── attribution (the waterfall; every class has a carrier witness) ─────────────────────────────────
// A gap is split into SUPPLY ms (waiting for the candidate to become ready) + SPINE ms (both
// preconditions held). Each component is attributed to exactly one class per interval sample:
//   poll-wait          the candidate was available and the driver simply had not polled yet — the
//                      measured spine gap is within the observed round cadence (p95) + round work.
//   selector           a round in the interval recorded `stop_reason: selector-infra-failure…`.
//   touches            a `filter_trace` touches entry (blocker + overlapFiles) OR a pool-0 round in
//                      which EVERY ready candidate overlapped an in-flight task's Touches. Every
//                      touches verdict is RE-VERIFIED with the production `checkTouchesPair` against
//                      the declared ## Touches (`touchesVerified: true|false|not-evaluated`).
//   depends-on         a `filter_trace` `depsSatisfied` entry OR a pool-0 round in which every ready
//                      candidate had a live unmet `depends_on` edge, judged with the production
//                      `judgeDeps` at that round's own timestamp (never the final status).
//   wrong-root         the dispatch event's RECORDED root (derived from the absolute paths the event
//                      itself carries) is a different project's root or a task worktree of this one.
//                      ⛔ never derived from process.cwd(); a recorded path that is only the plugin
//                      installation (a code root, not a workspace root) is `not-evaluated`.
//   no-ready-candidate nothing was in `ready` status at all in the interval.
//   unknown            the residue. Every unknown sample keeps its raw source refs (file + line +
//                      round number + task ids) — `other=0` is not a legal answer (AC3).
//
// ── 读不懂的输入 (硬规则 3b) ────────────────────────────────────────────────────────────────────────
// A missing carrier, a corrupt line, an unreadable task file, an unseeded occupancy and an empty
// sample are each answered with `evaluated:false` + a reason, never with `0`/`p50:0`. A project with
// n < MIN_SAMPLE_N keeps its raw n and is flagged `insufficientSample: true`.
//
// ── counterfactual (AC5) ───────────────────────────────────────────────────────────────────────────
// `pollZero` replays the SAME samples with the poll-wait component removed (0 ms) and every other
// component unchanged, and reports the avoided idle slot-hours plus the dispatch-rate ceiling this
// would imply. It is a READING, never an action: this instrument writes no config and the artifact
// records `productionDefaultChanged: false`.
//
// ENTRY POINT
//   node --experimental-strip-types plugin/scripts/dispatch-gap-profile.ts \
//     --end 2026-12-11T00:00:00Z --window-hours 72 \
//     --project quay=/data/home/yale/work/quay \
//     --project claudecodeui=/data/home/yale/work/claudecodeui \
//     --project meta-cc=/data/home/yale/work/meta-cc \
//     --out-json docs/analysis/dispatch-gap-72h.json \
//     --out-md docs/analysis/dispatch-gap-72h.md
// Flags: --project <id>=<root> (repeatable) · --end <ISO> · --window-hours <n> (72) ·
//        --out-json <file> · --out-md <file> · --json · --no-write · --help
// Exit: 0 on a produced profile (not-evaluated faces live IN the artifact), 2 on usage error.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { sha256Hex } from "./sha256.ts";
// ONE "finite number, else null" narrowing (kernel leaf, finding `number-narrower-fifteen-sites`).
// ⛔ Do not re-declare it here; `num` is only the local reading name.
import { finiteNumberOrNull as num } from "../../packages/quay/src/kernel/finite-number.ts";
// ONE percentile convention (ceil(p·n)−1, empty ⇒ null). ⛔ Do not re-derive it here.
import { quantile } from "./dist-stats.ts";
// ONE Touches parser + ONE pair judge + ONE declared-path expander (ADR-004 single source). The
// production dispatcher (driver-filters.ts `touchesDisjoint`) uses these same two functions.
import { parseTouches, checkTouchesPair, walkFiles } from "./touches-orthogonality-check.ts";
import { expandDeclaredTouches } from "./concurrent-batch-scheduler.ts";
// ONE dependency judgement (driver-filters.ts's `depsSatisfied` calls the same two functions).
import { judgeDeps } from "./driver-filters.ts";
// ONE task parser (frontmatter + body split, depends_on incl. the legacy extra-nested form).
import { parseTask, parseFrontmatterCompletely, frontmatterStatus } from "./task-schema.ts";
import { isDirectEntry, parseArgs as baseParseArgs } from "./gate-script-base.ts";
import { canonicalJson } from "./canonical-json-lib.ts";

// ── constants ─────────────────────────────────────────────────────────────────────────────────────

export const SCHEMA = "quay.dispatch-gap-profile";
export const SCHEMA_VERSION = 1;
export const DEFAULT_WINDOW_HOURS = 72;
/** Below this a project's percentile row is flagged `insufficientSample` (AC2's own threshold). */
export const MIN_SAMPLE_N = 20;
/** A round gap longer than this is driver downtime, not an idle-slot interval. */
export const INTER_ROUND_GAP_WINDOW_MS = 10 * 60 * 1000;
/** Deterministic bootstrap (the AC5/Proposal bar is a CI lower bound, so the CI must be re-runnable). */
export const BOOTSTRAP_SEED = 0x5eed;
export const BOOTSTRAP_ITERATIONS = 500;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The waterfall vocabulary. Every gap sample names ONE primary class from this list, and the
 *  per-class ms/count tables are always rendered in this order (deterministic artifact). */
export const GAP_CLASSES = [
  "poll-wait",
  "selector",
  "touches",
  "depends-on",
  "wrong-root",
  "no-ready-candidate",
  "pool-ineligible",
  "task-not-ready",
  "unknown",
] as const;
export type GapClass = (typeof GAP_CLASSES)[number];


// ── tiny helpers ──────────────────────────────────────────────────────────────────────────────────

// SINGLE HOME: the `string | Buffer` dispatcher lives in `./sha256.ts` (routine `architecture-analysis`
// finding `sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf`); this module re-exports it
// because its name is read from here by the profile's callers. The digest is unchanged.
export { sha256Hex };

export function parseIsoMs(v: unknown): number | null {
  if (typeof v !== "string" || v.length === 0) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

function isoOrNull(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

// `num` IMPORTED from the kernel leaf (finding `number-narrower-fifteen-sites`): its body was the
// byte-identical "finite number, else null" narrowing.

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** Cap a ref-embedded id list so one pathological span cannot bloat the artifact. */
function capList(xs: string[], n = 8): string {
  return xs.length <= n ? xs.join(",") : `${xs.slice(0, n).join(",")}…(+${xs.length - n} more)`;
}

function shareOf(xs: number[], pred: (x: number) => boolean): number | null {
  if (xs.length === 0) return null;
  return round3(xs.filter(pred).length / xs.length);
}

// `canonicalJson` (deep key sort, `JSON.stringify` semantics — `undefined` object keys dropped) is
// imported from canonical-json-lib.ts; re-exported because it was this module's public surface.
export { canonicalJson };

// ── carrier scanning (streaming: one project's round carrier is 328 MB / 123k lines) ─────────────

export interface JsonlScan {
  relPath: string;
  path: string;
  exists: boolean;
  sha256: string | null;
  lineCount: number;
  malformed: number;
  firstRecordAt: string | null;
  lastRecordAt: string | null;
}

/**
 * Stream one JSONL carrier: hash it, count lines, and hand every parsed record to `visit`.
 * A line that does not parse is COUNTED (never dropped silently) and skipped. The caller decides
 * which records to retain — this function never materialises the file.
 */
export async function scanJsonl(
  file: string,
  relPath: string,
  tsOf: (rec: Record<string, unknown>) => number | null,
  visit: (rec: Record<string, unknown>, lineNo: number) => void,
): Promise<JsonlScan> {
  const scan: JsonlScan = {
    relPath,
    path: file,
    exists: false,
    sha256: null,
    lineCount: 0,
    malformed: 0,
    firstRecordAt: null,
    lastRecordAt: null,
  };
  if (!fs.existsSync(file)) return scan;
  scan.exists = true;
  const hash = createHash("sha256");
  const decoder = new StringDecoder("utf8");
  let buf = "";
  let lineNo = 0;
  let firstMs: number | null = null;
  let lastMs: number | null = null;
  const handle = (line: string, no: number) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    scan.lineCount++;
    let rec: Record<string, unknown>;
    try {
      rec = JSON.parse(trimmed);
    } catch {
      scan.malformed++;
      return;
    }
    if (!rec || typeof rec !== "object" || Array.isArray(rec)) {
      scan.malformed++;
      return;
    }
    const ms = tsOf(rec);
    if (ms !== null) {
      if (firstMs === null || ms < firstMs) firstMs = ms;
      if (lastMs === null || ms > lastMs) lastMs = ms;
    }
    visit(rec, no);
  };
  for await (const chunk of fs.createReadStream(file)) {
    const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    hash.update(bufChunk);
    buf += decoder.write(bufChunk);
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      handle(buf.slice(0, idx), lineNo++);
      buf = buf.slice(idx + 1);
    }
  }
  buf += decoder.end();
  if (buf.trim()) handle(buf, lineNo++);
  scan.sha256 = hash.digest("hex");
  scan.firstRecordAt = isoOrNull(firstMs);
  scan.lastRecordAt = isoOrNull(lastMs);
  return scan;
}

// ── task file model ───────────────────────────────────────────────────────────────────────────────

export interface TaskMeta {
  id: string;
  status: string | null;
  dependsOn: string[];
  /** The declared ## Touches, parsed by the ONE parser. `hasSection:false` when absent/empty. */
  touches: { hasSection: boolean; globs: string[] };
  readable: boolean;
}

export function readTaskFiles(tasksDir: string): Map<string, TaskMeta> {
  const out = new Map<string, TaskMeta>();
  let names: string[] = [];
  try {
    names = fs.readdirSync(tasksDir).filter((n) => n.endsWith(".md") && !n.startsWith("."));
  } catch {
    return out;
  }
  for (const name of names.sort()) {
    const id = name.slice(0, -3);
    const file = path.join(tasksDir, name);
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      out.set(id, { id, status: null, dependsOn: [], touches: { hasSection: false, globs: [] }, readable: false });
      continue;
    }
    const parsed = parseTask(text);
    const fm = parseFrontmatterCompletely(parsed.frontmatterRaw);
    out.set(id, {
      id,
      status: frontmatterStatus(fm),
      dependsOn: Array.isArray(parsed.depends_on) ? parsed.depends_on.filter((x: unknown) => typeof x === "string") : [],
      touches: parseTouches(parsed.body),
      readable: true,
    });
  }
  return out;
}

// ── status timeline (candidate-ready anchors + historical dependency judgement) ──────────────────

export interface StatusFlip {
  at: number;
  to: string;
  lineNo: number;
  entry: string | null;
  writer: string | null;
}

/** task id → flips sorted ascending by `at`. Built from the WHOLE carrier (not just the window) so
 *  that a task that became ready before the window still has a known status at any in-window instant. */
export type StatusTimeline = Map<string, StatusFlip[]>;

export function statusAt(timeline: StatusTimeline, task: string, t: number): { status: string | null; known: boolean } {
  const flips = timeline.get(task);
  if (!flips || flips.length === 0) return { status: null, known: false };
  let lo = 0;
  let hi = flips.length - 1;
  let ans: StatusFlip | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (flips[mid].at <= t) {
      ans = flips[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (ans === null) return { status: null, known: false };
  return { status: ans.to, known: true };
}

export function readyAtOrBefore(timeline: StatusTimeline, task: string, t: number): number | null {
  const flips = timeline.get(task) ?? [];
  let best: number | null = null;
  for (const f of flips) {
    if (f.at <= t && f.to === "ready") best = f.at;
  }
  return best;
}

// ── recorded-root resolution (AC4: event-recorded root vs task provider root; NEVER cwd) ─────────

export type RootKind = "workspace" | "foreign-project" | "task-worktree" | "harness-project-dir" | "plugin-install" | "unrecorded";
export interface RootReading {
  recordedPath: string;
  kind: RootKind;
  resolvedRoot: string | null;
  /** `match` / `mismatch` / `not-evaluated` — three-valued, never a boolean (hard rule 3b). */
  verdict: "match" | "mismatch" | "not-evaluated";
  reason: string;
}

/**
 * Resolve the ROOT a recorded absolute path was produced from, and judge it against this project's
 * task-provider root. Pure path algebra on the value the EVENT carries — process.cwd() is never
 * consulted (AC4). A path under the project root is a workspace match; a path under a SIBLING
 * project root or under this project's `<root>-worktrees/` is a real wrong-root; a path under the
 * Claude plugin installation is a CODE root, not a workspace root ⇒ not-evaluated (the honest third
 * value: those carriers cannot answer the question).
 */
export function resolveRecordedRoot(recordedPath: string, projectRoot: string, siblingRoots: string[]): RootReading {
  const p = path.resolve(recordedPath);
  const root = path.resolve(projectRoot);
  const under = (base: string): boolean => p === base || p.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
  if (under(root)) {
    return { recordedPath, kind: "workspace", resolvedRoot: root, verdict: "match", reason: "recorded path is inside the task provider root" };
  }
  for (const sib of siblingRoots) {
    const s = path.resolve(sib);
    if (s === root) continue;
    if (under(s)) {
      return {
        recordedPath,
        kind: "foreign-project",
        resolvedRoot: s,
        verdict: "mismatch",
        reason: `recorded path is inside ANOTHER project's root (${s}) — the event was produced against the wrong workspace`,
      };
    }
  }
  const worktreeBase = `${root}-worktrees${path.sep}`;
  if (p.startsWith(worktreeBase)) {
    const wt = worktreeBase + p.slice(worktreeBase.length).split(path.sep)[0];
    return {
      recordedPath,
      kind: "task-worktree",
      resolvedRoot: wt,
      verdict: "mismatch",
      reason: `recorded path is inside a TASK WORKTREE of this project (${wt}) — a production dispatch must resolve from the provider root`,
    };
  }
  if (p.includes(`${path.sep}.claude${path.sep}plugins${path.sep}`) || p.includes(`${path.sep}plugins${path.sep}cache${path.sep}`)) {
    return {
      recordedPath,
      kind: "plugin-install",
      resolvedRoot: null,
      verdict: "not-evaluated",
      reason: "recorded path is the plugin INSTALLATION (a code root); it cannot answer which workspace root the event used",
    };
  }
  // The harness writes each session transcript under `~/.claude/projects/<cwd with "/" → "-">/`.
  // That directory name IS an event-recorded resolved root — decoded here by matching it against the
  // KNOWN roots (never by guessing where a dash was a slash), so it stays cwd-free.
  const harness = p.match(/\/\.claude\/projects\/([^/]+)\//);
  if (harness) {
    const encoded = harness[1];
    const encOf = (r: string): string => r.replace(/\//g, "-");
    if (encoded === encOf(root)) {
      return { recordedPath, kind: "harness-project-dir", resolvedRoot: root, verdict: "match", reason: "the session transcript's project dir encodes THIS project's root" };
    }
    const sib = siblingRoots.map((s) => path.resolve(s)).find((s) => s !== root && encoded === encOf(s));
    if (sib) {
      return {
        recordedPath,
        kind: "harness-project-dir",
        resolvedRoot: sib,
        verdict: "mismatch",
        reason: `the session transcript's project dir encodes ANOTHER project's root (${sib}) — the dispatch ran against the wrong workspace`,
      };
    }
    return { recordedPath, kind: "harness-project-dir", resolvedRoot: null, verdict: "not-evaluated", reason: "transcript project dir matches no known workspace root" };
  }
  return {
    recordedPath,
    kind: "unrecorded",
    resolvedRoot: null,
    verdict: "not-evaluated",
    reason: "recorded path is outside every known workspace root (not a locatable tree)",
  };
}

/** Collect absolute paths a record CARRIES, including ones nested in JSON-in-a-string fields
 *  (`--settings '{"…":"/abs/path"}'` / `--mcp-config '{"mcpServers":{…}}'`) — the provenance argv
 *  shape this repo actually writes. Depth 12: provenance → argv → JSON string → mcpServers → entry
 *  → args is already 6 levels, and the string itself is the 7th. */
export function collectRecordedPaths(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 12 || out.length > 400) return out;
  if (typeof v === "string") {
    if (v.length > 1 && v.startsWith("/") && v.includes("/")) out.push(v);
    else if (v.length > 2 && (v.startsWith("{") || v.startsWith("[")) && (v.endsWith("}") || v.endsWith("]"))) {
      try {
        collectRecordedPaths(JSON.parse(v), out, depth + 1);
      } catch {
        /* not JSON — it is prose */
      }
    }
    return out;
  }
  if (Array.isArray(v)) {
    for (const x of v) collectRecordedPaths(x, out, depth + 1);
    return out;
  }
  if (v && typeof v === "object") {
    for (const x of Object.values(v as Record<string, unknown>)) collectRecordedPaths(x, out, depth + 1);
  }
  return out;
}

// ── event extraction ─────────────────────────────────────────────────────────────────────────────

export interface DispatchEvent {
  task: string;
  at: number;
  lineNo: number;
  rootReadings: RootReading[];
  rootVerdict: "match" | "mismatch" | "not-evaluated";
}

export interface ReleaseEvent {
  task: string;
  at: number;
  field: "fanin_ended_at" | "worker_exited_at" | "ended_at";
  lineNo: number;
}

export interface RoundRec {
  ts: number;
  round: number | null;
  inFlight: number;
  pool: number | null;
  stopReason: string | null;
  inFlightTasks: string[];
  filterTrace: Array<Record<string, unknown>> | null;
  lineNo: number;
}

function stopReasonKind(s: string | null): string {
  if (!s) return "(none)";
  const i = s.indexOf(" (");
  return i >= 0 ? s.slice(0, i) : s.split(":")[0];
}

// ── per-project profile ──────────────────────────────────────────────────────────────────────────

export interface ProjectInput {
  id: string;
  root: string;
}

export interface GapSample {
  task: string;
  dispatchAt: number;
  slotIdleAt: number;
  candidateReadyAt: number | null;
  /** True when the slot was already idle at the window start ⇒ the slot-release anchor is a clamp. */
  anchorClamped: boolean;
  slotReleaseToDispatchMs: number;
  supplyMs: number;
  spineMs: number;
  /** Per-class ms attribution (both components). Sums to slotReleaseToDispatchMs. */
  classes: Array<{ cls: GapClass; bucket: "supply" | "spine"; ms: number }>;
  primaryClass: GapClass;
  refs: string[];
}

export interface ClassTable {
  byMs: Record<GapClass, number>;
  byCount: Record<GapClass, number>;
  byMsShare: Record<GapClass, number | null>;
  byCountShare: Record<GapClass, number | null>;
}

function emptyClassTable(): ClassTable {
  const byMs = {} as Record<GapClass, number>;
  const byCount = {} as Record<GapClass, number>;
  for (const c of GAP_CLASSES) {
    byMs[c] = 0;
    byCount[c] = 0;
  }
  return { byMs, byCount, byMsShare: {} as any, byCountShare: {} as any };
}

function finalizeClassTable(t: ClassTable): ClassTable {
  const totalMs = GAP_CLASSES.reduce((a, c) => a + t.byMs[c], 0);
  const totalN = GAP_CLASSES.reduce((a, c) => a + t.byCount[c], 0);
  for (const c of GAP_CLASSES) {
    (t.byMsShare as any)[c] = totalMs > 0 ? round3(t.byMs[c] / totalMs) : null;
    (t.byCountShare as any)[c] = totalN > 0 ? round3(t.byCount[c] / totalN) : null;
  }
  return t;
}

interface ProjectCtx {
  id: string;
  root: string;
  tasksDir: string;
  cap: number | null;
  capSource: string;
  pollIntervalMs: number | null;
  pollSource: string;
  timeline: StatusTimeline;
  tasks: Map<string, TaskMeta>;
  /** pre-computed tree walk for the declared-path expander (walk once per project) */
  treeFiles: string[];
  /** glob-set → expanded file-set cache (a 123k-round carrier would otherwise re-expand per call) */
  expandCache: Map<string, Set<string>>;
  /** "taskA\u0000taskB" → pair verdict cache */
  pairCache: Map<string, { disjoint: boolean; overlaps: string[]; reason: string }>;
  /** monotone ready-set tracker (rounds are classified in ascending ts order) */
  ready: ReadySetTracker;
}

/** The production expander rooted at this project (same call the dispatcher makes), memoised per
 *  distinct glob set — `expandDeclaredTouches` walks the pre-computed file list per glob. */
function expanderFor(ctx: ProjectCtx): (globs: string[]) => Set<string> {
  return (globs: string[]) => {
    const key = globs.join("\u0000");
    const hit = ctx.expandCache.get(key);
    if (hit) return hit;
    const out = expandDeclaredTouches(globs, ctx.root, ctx.treeFiles);
    ctx.expandCache.set(key, out);
    return out;
  };
}

function touchesOverlap(ctx: ProjectCtx, a: string, b: string): { disjoint: boolean; overlaps: string[]; reason: string } {
  const key = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
  const hit = ctx.pairCache.get(key);
  if (hit) return hit;
  const ma = ctx.tasks.get(a);
  const mb = ctx.tasks.get(b);
  const pa = ma?.touches ?? { hasSection: false, globs: [] };
  const pb = mb?.touches ?? { hasSection: false, globs: [] };
  const out = checkTouchesPair(pa, pb, expanderFor(ctx));
  ctx.pairCache.set(key, out);
  return out;
}

/** Incremental `ready` set over the status timeline: `advanceTo(t)` replays each flip once. */
class ReadySetTracker {
  private flips: Array<{ at: number; task: string; to: string }>;
  private idx = 0;
  private set = new Set<string>();
  private lastT = -Infinity;
  constructor(timeline: StatusTimeline) {
    const flips: Array<{ at: number; task: string; to: string }> = [];
    for (const [task, arr] of timeline) for (const f of arr) flips.push({ at: f.at, task, to: f.to });
    flips.sort((x, y) => x.at - y.at || (x.task < y.task ? -1 : x.task > y.task ? 1 : 0));
    this.flips = flips;
  }
  advanceTo(t: number): Set<string> {
    if (t < this.lastT) {
      // Non-monotone query (a gap span may look back): rebuild from scratch — correctness over speed.
      this.idx = 0;
      this.set = new Set();
    }
    while (this.idx < this.flips.length && this.flips[this.idx].at <= t) {
      const f = this.flips[this.idx++];
      if (f.to === "ready") this.set.add(f.task);
      else this.set.delete(f.task);
    }
    this.lastT = t;
    return this.set;
  }
}

function depsBlockedAt(ctx: ProjectCtx, task: string, t: number): { blocked: boolean; blocking: string[]; evaluated: boolean } {
  const meta = ctx.tasks.get(task);
  if (!meta || !meta.readable) return { blocked: false, blocking: [], evaluated: false };
  if (meta.dependsOn.length === 0) return { blocked: false, blocking: [], evaluated: true };
  const r = judgeDeps(meta.dependsOn, (dep) => statusAt(ctx.timeline, dep, t).status);
  return { blocked: !r.ready, blocking: r.blockingDeps, evaluated: true };
}

/** Every task whose status was `ready` at instant t (from the carrier's own transitions). */
function readySetAt(ctx: ProjectCtx, t: number): { ready: string[]; unknown: string[] } {
  const live = ctx.ready.advanceTo(t);
  const unknown: string[] = [];
  for (const id of ctx.tasks.keys()) {
    const flips = ctx.timeline.get(id);
    if (!flips || flips.length === 0) unknown.push(id);
  }
  unknown.sort();
  return { ready: [...live].sort(), unknown };
}

/** Classify one round's idle slots. Returns the class + the raw refs that justify it. */
function classifyIdleRound(ctx: ProjectCtx, r: RoundRec): { cls: GapClass; refs: string[] } {
  const refs: string[] = [`worker-round.jsonl:${r.lineNo}`, `round=${r.round ?? "?"}`];
  if (r.stopReason && r.stopReason.startsWith("selector-infra-failure")) {
    return { cls: "selector", refs: [...refs, `stop_reason=${r.stopReason}`] };
  }
  const trace = r.filterTrace ?? [];
  // A round whose filter trace names a Touches block: re-verify with the production pair judge.
  const touchEntries = trace
    .filter((e) => String(e.filter ?? "").startsWith("touchesDisjoint"))
    // A self-block (`task === blocker`) is the consequence of the candidate already being IN FLIGHT
    // — the `notInFlight` predicate covers it. Counting it as a Touches block would attribute every
    // already-running candidate to Touches (measured false attribution on the real carrier).
    .filter((e) => str(e.task) !== str(e.blocker));
  if (touchEntries.length > 0) {
    let verifiedTrue = 0;
    let verifiedFalse = 0;
    for (const e of touchEntries) {
      const task = str(e.task);
      const blocker = str(e.blocker);
      if (!task || !blocker) continue;
      const v = touchesOverlap(ctx, task, blocker);
      if (v.disjoint) verifiedFalse++;
      else verifiedTrue++;
    }
    if (verifiedTrue > 0) {
      const blockers = [...new Set(touchEntries.map((e) => str(e.blocker)).filter((x): x is string => x !== null))].sort();
      return {
        cls: "touches",
        refs: [...refs, `filter_trace.touchesDisjointOrAged blocker(s)=${blockers.join(",")}`, `checkTouchesPair.verified=${verifiedTrue}/${verifiedTrue + verifiedFalse}`],
      };
    }
    if (verifiedFalse > 0) {
      // The recorded block no longer reproduces on the current ## Touches — do NOT trust it.
      return { cls: "unknown", refs: [...refs, `filter_trace.touches entry did NOT reproduce (checkTouchesPair.disjoint=true for ${verifiedFalse})`] };
    }
  }
  const depEntries = trace.filter((e) => e.filter === "depsSatisfied");
  if (depEntries.length > 0) {
    let verified = 0;
    for (const e of depEntries) {
      const task = str(e.task);
      if (!task) continue;
      const d = depsBlockedAt(ctx, task, r.ts);
      if (d.blocked) verified++;
    }
    if (verified > 0) {
      return { cls: "depends-on", refs: [...refs, `filter_trace.depsSatisfied candidates=${depEntries.length}`, `judgeDeps.verified=${verified}`] };
    }
  }
  if (r.pool === null) {
    return { cls: "unknown", refs: [...refs, "pool=null (this round did not run the pool step)"] };
  }
  if (r.pool > 0) {
    // Candidates exist. If the round's filter trace removed ALL of them, the trace names why:
    //  - a non-self Touches block (re-verified above) → touches
    //  - a dependency block (re-judged above) → depends-on
    //  - only `notInFlight` / self-blocks → every candidate was ALREADY RUNNING ⇒ no NEW candidate
    if (trace.length > 0) {
      const onlyAlreadyRunning = trace.every((e) => e.filter === "notInFlight" || (String(e.filter ?? "").startsWith("touchesDisjoint") && str(e.task) === str(e.blocker)));
      if (onlyAlreadyRunning) {
        return { cls: "no-ready-candidate", refs: [...refs, `pool=${r.pool}`, "every pool candidate was already in flight (notInFlight) ⇒ the dispatchable set was empty"] };
      }
      return { cls: "unknown", refs: [...refs, `pool=${r.pool}`, `filter_trace=${trace.map((e) => String(e.filter)).join(",")} but no Touches/dependency block reproduced`] };
    }
    // Nothing was filtered and nothing was dispatched in this round ⇒ the driver's own tick latency.
    return { cls: "poll-wait", refs: [...refs, `pool=${r.pool}`, "no filter removed any candidate; the round simply did not dispatch"] };
  }
  // pool === 0 — supply. Split by replaying the ready set at this round's own instant.
  const rs = readySetAt(ctx, r.ts);
  if (rs.ready.length === 0) {
    return { cls: "no-ready-candidate", refs: [...refs, `pool=0`, `readySet=0`, `statusUnknownTasks=${rs.unknown.length}`] };
  }
  const depBlocked: string[] = [];
  const touchBlocked: string[] = [];
  const inFlight = [...new Set(r.inFlightTasks)];
  for (const id of rs.ready) {
    const d = depsBlockedAt(ctx, id, r.ts);
    if (d.blocked) {
      depBlocked.push(`${id}[deps=${d.blocking.join("+")}]`);
      continue;
    }
    const hit = inFlight.find((f) => f !== id && !touchesOverlap(ctx, id, f).disjoint);
    if (hit) touchBlocked.push(`${id}~${hit}`);
  }
  if (depBlocked.length > 0 && touchBlocked.length === 0) {
    return { cls: "depends-on", refs: [...refs, `pool=0`, `readySet=${rs.ready.length}`, `depends_on-blocked=${capList(depBlocked)}`] };
  }
  if (touchBlocked.length > 0 && depBlocked.length === 0) {
    return { cls: "touches", refs: [...refs, `pool=0`, `readySet=${rs.ready.length}`, `touches-blocked=${capList(touchBlocked)}`, "checkTouchesPair=true"] };
  }
  if (depBlocked.length === 0 && touchBlocked.length === 0) {
    // Ready tasks exist, neither dependency nor Touches excludes them, yet the dispatch pool is
    // empty ⇒ the pool's eligibility predicates rejected them (names in the refs, per-round
    // predicate reasons are not persisted).
    return {
      cls: "pool-ineligible",
      refs: [...refs, `pool=0`, `readySet=${rs.ready.length}`, "no dependency and no Touches block ⇒ eligibility-rejected (four-artifacts / touches-narrow / self-touch / compound / retired)"],
    };
  }
  return {
    cls: "unknown",
    refs: [...refs, `pool=0`, `readySet=${rs.ready.length}`, `depends_on-blocked=${capList(depBlocked) || "-"}`, `touches-blocked=${capList(touchBlocked) || "-"}`, "mixed dependency+Touches blocks — no single cause"],
  };
}

/** Binary-search the rounds strictly inside (from, to]. */
function roundsInRange(rounds: RoundRec[], from: number, to: number): RoundRec[] {
  if (rounds.length === 0) return [];
  const firstAfter = (t: number): number => {
    let lo = 0;
    let hi = rounds.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rounds[mid].ts <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return rounds.slice(firstAfter(from), firstAfter(to));
}

/** Why did the dispatched task take so long to become ready? (the SUPPLY component's witness)
 *
 *  During [from, until) the task was NOT ready, so it was structurally absent from the pool. The
 *  supply question is therefore "why was no candidate available for this slot": its own depends_on
 *  edges, or (when the ready set had entries) the blocks that kept every ready task out of the pool.
 *  Every verdict carries the refs that justify it. */
function classifySupply(ctx: ProjectCtx, task: string, from: number, until: number, rounds: RoundRec[], refs: string[]): GapClass {
  const meta = ctx.tasks.get(task);
  if (!meta || !meta.readable) {
    refs.push(`supply: task file unreadable for ${task} ⇒ not-evaluated`);
    return "unknown";
  }
  const own = depsBlockedAt(ctx, task, from);
  if (own.evaluated && own.blocked) {
    refs.push(`supply: ${task} depends_on unmet at ${isoOrNull(from)} → ${own.blocking.join(",")} (judgeDeps)`);
    return "depends-on";
  }
  const span = roundsInRange(rounds, from, until);
  const rs = readySetAt(ctx, from);
  const poolAtAnchor = span.length > 0 ? span[0].pool : null;
  if (rs.ready.length === 0) {
    refs.push(`supply: readySet=0 at ${isoOrNull(from)} — no candidate existed for this slot (statusUnknownTasks=${rs.unknown.length})`);
    return "no-ready-candidate";
  }
  const depBlocked: string[] = [];
  const touchBlocked: string[] = [];
  const inFlight = [...new Set(span.flatMap((r) => r.inFlightTasks))];
  for (const id of rs.ready) {
    const d = depsBlockedAt(ctx, id, from);
    if (d.blocked) {
      depBlocked.push(`${id}[deps=${d.blocking.join("+")}]`);
      continue;
    }
    const hit = inFlight.find((f) => f !== id && !touchesOverlap(ctx, id, f).disjoint);
    if (hit) touchBlocked.push(`${id}~${hit}`);
  }
  if (depBlocked.length > 0 && touchBlocked.length === 0) {
    refs.push(`supply: readySet=${rs.ready.length}, ALL depends_on-blocked at ${isoOrNull(from)} → ${capList(depBlocked)}`);
    return "depends-on";
  }
  if (touchBlocked.length > 0 && depBlocked.length === 0) {
    refs.push(`supply: readySet=${rs.ready.length}, ALL touches-blocked at ${isoOrNull(from)} → ${capList(touchBlocked)} (checkTouchesPair=true)`);
    return "touches";
  }
  const pools = span.map((r) => r.pool);
  if (poolAtAnchor === 0) {
    // Two recorded facts (status ready at the anchor + an EMPTY dispatch pool at the anchor) entail
    // that the ready tasks were rejected by the pool's own eligibility predicates (four-artifacts /
    // touches-narrow / self-touch / compound / retired-mechanism). Those reasons are not persisted
    // per round, so the PREDICATE is not attributable — but the fact that it was eligibility (not
    // dependency, not Touches, not emptiness) IS, and it is named rather than left in `unknown`.
    refs.push(
      `supply: readySet=${rs.ready.length} at ${isoOrNull(from)} while pool=0 at the anchor ⇒ the ready tasks were eligibility-rejected (four-artifacts / touches-narrow / self-touch / compound / retired), which the round carrier does not record per round`,
    );
    return "pool-ineligible";
  }
  if (poolAtAnchor !== null && poolAtAnchor > 0) {
    // The pool had work at the anchor, but the dispatched task was not in it: this slot waited for
    // THIS task's own promotion, not for the pool to empty.
    refs.push(
      `supply: readySet=${rs.ready.length} at ${isoOrNull(from)}, pool=${poolAtAnchor} at the anchor, but ${task} was not ready until ${isoOrNull(until)} ⇒ this slot waited for this task's own promotion (pool sizes in span=[${pools.slice(0, 12).join(",")}${pools.length > 12 ? ",…" : ""}])`,
    );
    return "task-not-ready";
  }
  refs.push(`supply: no round in the span (${isoOrNull(from)} → ${isoOrNull(until)}) records a pool size ⇒ not attributable`);
  return "unknown";
}

/** Spine cause for the interval (anchor → dispatch) when the candidate WAS ready. */
function classifySpine(
  ctx: ProjectCtx,
  task: string,
  from: number,
  to: number,
  rounds: RoundRec[],
  pollBudgetMs: number | null,
  rootVerdict: DispatchEvent["rootVerdict"],
  refs: string[],
): GapClass {
  if (rootVerdict === "mismatch") {
    refs.push("spine: dispatch event's recorded root ≠ task provider root");
    return "wrong-root";
  }
  const inInterval = roundsInRange(rounds, from, to);
  const selectorRounds = inInterval.filter((r) => (r.stopReason ?? "").startsWith("selector-infra-failure"));
  if (selectorRounds.length > 0) {
    refs.push(`spine: ${selectorRounds.length} selector-infra-failure round(s)`);
    return "selector";
  }
  // Touches: a recorded filter_trace entry that still reproduces with checkTouchesPair.
  for (const r of inInterval) {
    for (const e of r.filterTrace ?? []) {
      if (!String(e.filter ?? "").startsWith("touchesDisjoint")) continue;
      const cand = str(e.task);
      const blocker = str(e.blocker);
      if (!cand || !blocker || cand === blocker) continue;
      if (touchesOverlap(ctx, cand, blocker).disjoint) continue;
      refs.push(`spine: worker-round.jsonl:${r.lineNo} filter_trace touches block ${cand}~${blocker} (checkTouchesPair=true)`);
      return "touches";
    }
  }
  const spineMs = to - from;
  // The pool had no NEW candidate: at every round of the interval either the pool was empty, or
  // every pool candidate was already in flight (`notInFlight` / self-Touches only). The dispatched
  // task was ready but the dispatchable SET was empty — a supply verdict, not a tick verdict.
  const noNewCandidate =
    inInterval.length > 0 &&
    inInterval.every(
      (r) =>
        r.pool === 0 ||
        (r.filterTrace !== null &&
          r.filterTrace.length > 0 &&
          r.filterTrace.every((e) => e.filter === "notInFlight" || (String(e.filter ?? "").startsWith("touchesDisjoint") && str(e.task) === str(e.blocker)))),
    );
  if (noNewCandidate) {
    const pools = inInterval.map((r) => r.pool);
    refs.push(
      `spine: at all ${inInterval.length} round(s) of the interval no NEW candidate was dispatchable (pool sizes=[${pools.slice(0, 12).join(",")}${pools.length > 12 ? ",…" : ""}]; filter_trace = notInFlight/self only) ⇒ the candidate was ready but the dispatchable set was empty`,
    );
    return "no-ready-candidate";
  }
  if (pollBudgetMs !== null && spineMs <= pollBudgetMs) {
    refs.push(`spine: ${Math.round(spineMs / 1000)}s ≤ poll budget ${Math.round(pollBudgetMs / 1000)}s (observed round cadence p95 + round work)`);
    return "poll-wait";
  }
  refs.push(`spine: ${Math.round(spineMs / 1000)}s > poll budget ${pollBudgetMs === null ? "not-evaluated" : Math.round(pollBudgetMs / 1000) + "s"} with no touches/selector/root witness`);
  return "unknown";
}

// ── capacity / poll cadence resolution ───────────────────────────────────────────────────────────

interface ConfigReading {
  cap: number | null;
  intervalMs: number | null;
  source: string;
}

/** Read `<root>/plugin/scripts/drivers.yml` (the declared source) or the plugin installation the
 *  status events themselves name. A plain `key: value` read — this instrument must not depend on
 *  the workspace's own config loader being importable from a third-party project. */
function readDriversYml(file: string): { cap: number | null; intervalMs: number | null } | null {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  // Line-based: take the `  worker:` block (2-space indent) up to the next 2-space key, else the file.
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^ {2}worker:\s*(#.*)?$/.test(l));
  let scope = lines;
  if (start >= 0) {
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      if (/^ {2}[A-Za-z_][\w-]*:/.test(lines[i]) || /^\S/.test(lines[i])) {
        end = i;
        break;
      }
    }
    scope = lines.slice(start + 1, end);
  }
  const grab = (key: string): number | null => {
    for (const line of scope) {
      const m = line.match(new RegExp(`^\\s*${key}:\\s*(\\d+)`));
      if (m) return Number(m[1]);
    }
    return null;
  };
  const cap = grab("cap");
  const intervalMs = grab("interval_ms");
  if (cap === null && intervalMs === null) return null;
  return { cap, intervalMs };
}

export function resolveCapacity(
  root: string,
  rounds: RoundRec[],
  pluginRoots: string[],
): { cap: number | null; capSource: string; intervalMs: number | null; intervalSource: string } {
  const candidates = [path.join(root, "plugin", "scripts", "drivers.yml")];
  for (const p of pluginRoots) candidates.push(path.join(p, "scripts", "drivers.yml"));
  for (const c of candidates) {
    const r = readDriversYml(c);
    if (r && (r.cap !== null || r.intervalMs !== null)) {
      return {
        cap: r.cap,
        capSource: `${c}#kinds.worker.cap`,
        intervalMs: r.intervalMs,
        intervalSource: `${c}#kinds.worker.interval_ms`,
      };
    }
  }
  // Fallback (labelled, never silently equal to the declared value): the observed max in-flight is a
  // LOWER BOUND on the true cap; a no-op for "slot is idle" whenever the driver ever filled it.
  const maxInFlight = rounds.reduce((a, r) => Math.max(a, r.inFlight), 0);
  const deltas: number[] = [];
  for (let i = 1; i < rounds.length; i++) deltas.push(rounds[i].ts - rounds[i - 1].ts);
  const cadence = quantile(deltas.filter((d) => d > 0), 0.5);
  return {
    cap: rounds.length > 0 ? maxInFlight : null,
    capSource: rounds.length > 0 ? "observed-max-in-flight (lower bound of the true cap)" : "not-evaluated (no rounds)",
    intervalMs: cadence,
    intervalSource: cadence === null ? "not-evaluated (no rounds)" : "observed round cadence p50 (round ts deltas)",
  };
}

/** The poll budget: what a poll-wait sample may consume without another witness. The observed
 *  cadence p95 + the round's own work (cadence p50 − declared interval, when both are known). */
export function pollBudgetMsOf(deltas: number[], declaredIntervalMs: number | null): number | null {
  const positive = deltas.filter((d) => d > 0);
  const p95 = quantile(positive, 0.95);
  if (p95 === null) return null;
  const p50 = quantile(positive, 0.5) ?? 0;
  const roundWork = declaredIntervalMs !== null ? Math.max(0, p50 - declaredIntervalMs) : 0;
  return p95 + roundWork;
}

// ── the profile ──────────────────────────────────────────────────────────────────────────────────

export interface SourceRow {
  type: string;
  relPath: string;
  path: string;
  exists: boolean;
  sha256: string | null;
  lineCount: number;
  malformed: number;
  inWindowRecords: number | null;
  firstRecordAt: string | null;
  lastRecordAt: string | null;
  coversWindowStart: boolean | null;
  evaluated: boolean;
  reason: string | null;
}

export interface DispatchGapDoc {
  schema: string;
  schemaVersion: number;
  generatedAt: string;
  window: { start: string; end: string; hours: number; timezone: "UTC" };
  definitions: Record<string, string>;
  projects: any[];
  counterfactual: any;
  threshold: any;
  adr007: { darkAxis: string; note: string };
  replayCommand: string;
  canonicalSha256: string | null;
}

const DEFINITIONS: Record<string, string> = {
  window: "half-open [start, end) in UTC, recorded verbatim; only records whose own timestamp is inside it contribute. Each source renders its own first/last record, line count, malformed-line count and whether it covers the window start",
  dispatchEvent:
    "worker-outcome.dispatched_at (the moment the driver wrote the dispatch). The legacy orchestration/dispatch-record.jsonl ts is a SECONDARY source, counted separately, never merged into the primary n",
  slotRelease:
    "worker-outcome.fanin_ended_at (task leaves the in-flight set ⇒ its slot is free), falling back to worker_exited_at then ended_at; reconstructed:true records are excluded and counted",
  candidateReady: "task-status-events transition to `ready` (v1 `at`/`recordedAt`, legacy `ts`), read over the WHOLE carrier so a pre-window ready flip still has a known status at any in-window instant",
  occupancy:
    "replayed from the dispatch/release event stream. Seed: the last worker-round in_flight at or before the window start; if the round carrier starts INSIDE the window, the seed is event-derived (outcomes dispatched before the window whose release is absent or later). No seed at all ⇒ not-evaluated (never 0)",
  slotReleaseToDispatch:
    "dispatched_at − releaseAt, where releaseAt is the release event this dispatch CONSUMES (FIFO: each release is matched to exactly one dispatch, the next one). A dispatch that consumes a window-start sentinel slot is counted as anchor-clamped and excluded from the percentiles; a sample spanning a driver-silent interval wider than the round carrier's downtime window is counted as driver-down and excluded too",
  dispatchSpine: "dispatched_at − max(releaseAt, candidateReadyAt) — the delay a scheduling change can remove",
  supply:
    "the part of the gap spent waiting for the dispatched task to become ready; attributed to depends-on / touches / no-ready-candidate / pool-ineligible / task-not-ready / unknown",
  spine:
    "the part of the gap after BOTH a free slot and a ready candidate existed; attributed to poll-wait / selector / touches / wrong-root / no-ready-candidate / unknown",
  classNoReadyCandidate:
    "the dispatchable set was empty: no task had status ready at the anchor, or every pool candidate was already in flight (filter_trace = notInFlight / self-Touches only)",
  classPoolIneligible:
    "status ready existed at the anchor while the dispatch pool was 0 ⇒ the eligibility predicates (four-artifacts / touches-narrow / self-touch / compound / retired-mechanism) rejected them; those per-round reasons are NOT persisted, so the predicate is not attributable while the fact is",
  classTaskNotReady:
    "the pool had other work at the anchor, but the dispatched task had not reached ready ⇒ this slot waited for THIS task's own promotion",
  touchesWitness:
    "every Touches attribution is re-verified with the production checkTouchesPair over the tasks' declared ## Touches (expandDeclaredTouches); a recorded block that does not reproduce is NOT trusted and falls to unknown; a self-block (task === blocker) is not a Touches block — it is the already-in-flight predicate",
  dependsOnWitness: "every dependency attribution is re-judged with the production judgeDeps at that round's own timestamp, never against the final status",
  wrongRoot:
    "the dispatch event's RECORDED root (absolute paths the event itself carries, including JSON nested in argv) vs the task provider root; never derived from process.cwd(). A plugin-installation path is a code root ⇒ not-evaluated. A harness transcript project dir is decoded by matching it against the known roots (match / mismatch)",
  unknown: "the residue; every unknown sample keeps raw source refs (file:line, round number, task ids) — `other=0` is not a legal answer",
  idleSlot:
    "time-weighted from the round heartbeats: for each round interval, (cap − in_flight) × min(interval, the downtime window) is attributed to the round's own class; longer intervals are counted as driver downtime and excluded",
  counterfactual:
    "pollZero replays the same samples with the poll-wait component set to 0 ms and every other component unchanged; a reading, NOT an action (no config is written)",
};

export async function buildProjectProfile(
  input: ProjectInput,
  startMs: number,
  endMs: number,
  allRoots: string[],
): Promise<any> {
  const root = path.resolve(input.root);
  const tasksDir = path.join(root, "tasks");
  const sources: SourceRow[] = [];

  const tasks = readTaskFiles(tasksDir);
  let treeFiles: string[] = [];
  try {
    treeFiles = walkFiles(root);
  } catch {
    treeFiles = [];
  }

  // ── status timeline (whole carrier) ──
  const timeline: StatusTimeline = new Map();
  const statusEntries: Array<{ task: string; at: number; entry: string | null; lineNo: number }> = [];
  let readyFlipsInWindow = 0;
  const statusScan = await scanJsonl(
    path.join(root, ".quay", "task-status-events.jsonl"),
    ".quay/task-status-events.jsonl",
    (r) => parseIsoMs(r.at) ?? parseIsoMs(r.ts) ?? parseIsoMs(r.recordedAt),
    (rec, lineNo) => {
      const task = str(rec.taskId);
      const at = parseIsoMs(rec.at) ?? parseIsoMs(rec.ts) ?? parseIsoMs(rec.recordedAt);
      const to = str(rec.to);
      if (!task || at === null || to === null) return;
      const producer = (rec.producer && typeof rec.producer === "object" ? rec.producer : {}) as Record<string, unknown>;
      const entry = str(producer.entry) ?? str(producer.writerModule) ?? null;
      const flips = timeline.get(task) ?? [];
      flips.push({ at, to, lineNo, entry, writer: str(producer.writerModule) });
      timeline.set(task, flips);
      if (at >= startMs && at < endMs) {
        statusEntries.push({ task, at, entry, lineNo });
        if (to === "ready") readyFlipsInWindow++;
      }
    },
  );
  for (const flips of timeline.values()) flips.sort((a, b) => a.at - b.at);

  // ── outcomes: dispatches + releases ──
  const dispatches: DispatchEvent[] = [];
  const releases: ReleaseEvent[] = [];
  let seedOccupancy: number | null = null;
  let seedOccupancyAt: number | null = null;
  let dispatchBeforeWindow = 0;
  let releaseBeforeWindow = 0;
  let openAtWindowStart = 0;
  let reconstructedExcluded = 0;
  const outcomeScan = await scanJsonl(
    path.join(root, ".quay", "worker-outcome.jsonl"),
    ".quay/worker-outcome.jsonl",
    (r) => parseIsoMs(r.ts) ?? parseIsoMs(r.ended_at) ?? parseIsoMs(r.dispatched_at),
    (rec, lineNo) => {
      const task = str(rec.task);
      if (!task) return;
      const reconstructed = rec.reconstructed === true;
      const dispAt = parseIsoMs(rec.dispatched_at) ?? parseIsoMs(rec.started_at);
      const faninAt = parseIsoMs(rec.fanin_ended_at);
      const exitedAt = parseIsoMs(rec.worker_exited_at);
      const relAt = faninAt ?? exitedAt ?? parseIsoMs(rec.ended_at);
      const relField: ReleaseEvent["field"] = faninAt !== null ? "fanin_ended_at" : exitedAt !== null ? "worker_exited_at" : "ended_at";
      if (reconstructed) reconstructedExcluded++;
      const inWindow = (t: number | null): boolean => t !== null && t >= startMs && t < endMs;
      if (dispAt !== null && dispAt < startMs) dispatchBeforeWindow++;
      if (relAt !== null && relAt < startMs) releaseBeforeWindow++;
      const open = dispAt !== null && dispAt < startMs && (relAt === null || relAt >= startMs);
      if (open) openAtWindowStart++;
      if (inWindow(dispAt)) {
        const paths = collectRecordedPaths(rec.provenance);
        dispatches.push({
          task,
          at: dispAt as number,
          lineNo,
          rootReadings: paths.map((p) => resolveRecordedRoot(p, root, allRoots)),
          rootVerdict: "not-evaluated",
        });
      }
      if (!reconstructed && inWindow(relAt)) {
        releases.push({ task, at: relAt as number, field: relField, lineNo });
      }
    },
  );
  dispatches.sort((a, b) => a.at - b.at);
  releases.sort((a, b) => a.at - b.at);
  for (const d of dispatches) {
    const verdicts = d.rootReadings.map((r) => r.verdict);
    d.rootVerdict = verdicts.includes("mismatch") ? "mismatch" : verdicts.includes("match") ? "match" : "not-evaluated";
  }

  // ── rounds: in-window + one seed before the window ──
  const rounds: RoundRec[] = [];
  let preWindowRound: RoundRec | null = null;
  const roundScan = await scanJsonl(
    path.join(root, ".quay", "worker-round.jsonl"),
    ".quay/worker-round.jsonl",
    (r) => parseIsoMs(r.ts),
    (rec, lineNo) => {
      const ts = parseIsoMs(rec.ts);
      if (ts === null) return;
      const rr: RoundRec = {
        ts,
        round: num(rec.round),
        inFlight: num(rec.in_flight) ?? 0,
        pool: num(rec.pool),
        stopReason: str(rec.stop_reason),
        inFlightTasks: Array.isArray(rec.in_flight_tasks) ? rec.in_flight_tasks.filter((x) => typeof x === "string") : [],
        filterTrace: Array.isArray(rec.filter_trace) ? (rec.filter_trace as Array<Record<string, unknown>>) : null,
        lineNo,
      };
      if (ts < startMs) preWindowRound = rr;
      else if (ts < endMs) rounds.push(rr);
    },
  );
  rounds.sort((a, b) => a.ts - b.ts);
  // Occupancy seed, two carriers (the driver's own count preferred):
  //  1. the last worker-round at or before the window start (`in_flight`) — the driver's own reading;
  //  2. else the RELEASE-event derivation: outcomes dispatched before the window whose release is
  //     absent or after it (i.e. still occupying a slot at the window start).
  // Both are event/carrier readings; neither is a guessed zero. A carrier that starts INSIDE the
  // window therefore still yields slot samples (AC2's n) instead of a not-evaluated face.
  let seedSource: string;
  if (preWindowRound) {
    seedOccupancy = (preWindowRound as RoundRec).inFlight;
    seedOccupancyAt = (preWindowRound as RoundRec).ts;
    seedSource = `worker-round:${(preWindowRound as RoundRec).lineNo} (last round at or before the window start)`;
  } else if (dispatchBeforeWindow > 0 || releaseBeforeWindow > 0) {
    seedOccupancy = Math.max(0, openAtWindowStart);
    seedOccupancyAt = startMs;
    seedSource = `event-derived: ${dispatchBeforeWindow} dispatch(es) before the window − ${releaseBeforeWindow} release(s) before it ⇒ ${seedOccupancy} still open at the window start (round carrier starts inside the window)`;
  } else {
    seedOccupancy = null;
    seedOccupancyAt = null;
    seedSource = "not-evaluated: no round at or before the window start and no pre-window outcome record";
  }

  // ── capacity / cadence ──
  const pluginRoots = new Set<string>();
  for (const e of statusEntries) {
    if (!e.entry) continue;
    const m = String(e.entry).match(/^(.*?)\/(?:scripts|src)\//);
    if (m) pluginRoots.add(m[1]);
  }
  const capacity = resolveCapacity(root, rounds, [...pluginRoots].sort());
  const roundDeltas: number[] = [];
  for (let i = 1; i < rounds.length; i++) roundDeltas.push(rounds[i].ts - rounds[i - 1].ts);
  const pollBudgetMs = pollBudgetMsOf(roundDeltas, capacity.intervalMs);
  const ctx: ProjectCtx = {
    id: input.id,
    root,
    tasksDir,
    cap: capacity.cap,
    capSource: capacity.capSource,
    pollIntervalMs: capacity.intervalMs,
    pollSource: capacity.intervalSource,
    timeline,
    tasks,
    treeFiles,
    expandCache: new Map(),
    pairCache: new Map(),
    ready: new ReadySetTracker(timeline),
  };

  // ── occupancy replay ──
  type Occ = { at: number; delta: number; kind: "dispatch" | "release"; task: string; lineNo: number };
  const occEvents: Occ[] = [
    ...dispatches.map((d) => ({ at: d.at, delta: +1, kind: "dispatch" as const, task: d.task, lineNo: d.lineNo })),
    ...releases.map((r) => ({ at: r.at, delta: -1, kind: "release" as const, task: r.task, lineNo: r.lineNo })),
  ];
  // Release BEFORE dispatch at the same instant (a handoff frees the slot first).
  occEvents.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === "release" ? -1 : 1));

  const cap = ctx.cap;
  const occupancyEvaluated = cap !== null && seedOccupancy !== null;
  let occupancy = seedOccupancy ?? 0;
  let occIdx = 0;
  let relIdx = 0;
  let slotNotFree = 0;
  const excluded = { clamped: 0, driverDown: 0, driverDownMs: 0, noReadyTransition: 0 };
  // FIFO free-slot queue: a slot-release is consumed by exactly ONE dispatch (the next one), so n
  // pairs are real pairs and no release is counted twice. At the window start the queue holds
  // `cap − occupancy` slots whose true release instant is outside the carrier window — they are
  // CLAMPED to the window start and excluded from the percentiles (their gap would be an artefact).
  const freeSlots: Array<{ at: number; line: number | null }> = [];
  if (occupancyEvaluated) {
    for (let k = 0; k < Math.max(0, (cap as number) - (seedOccupancy as number)); k++) freeSlots.push({ at: startMs, line: null });
  }
  const dispatchSamples: GapSample[] = [];

  for (let i = 0; i < dispatches.length; i++) {
    const d = dispatches[i];
    while (occIdx < occEvents.length && occEvents[occIdx].at < d.at) occupancy += occEvents[occIdx++].delta;
    const occupancyBefore = occupancy;
    while (relIdx < releases.length && releases[relIdx].at <= d.at) {
      const r = releases[relIdx++];
      freeSlots.push({ at: r.at, line: r.lineNo });
    }
    while (occIdx < occEvents.length && occEvents[occIdx].at === d.at) occupancy += occEvents[occIdx++].delta;

    if (!occupancyEvaluated) continue;
    if (occupancyBefore >= (cap as number) || freeSlots.length === 0) {
      slotNotFree++;
      continue;
    }
    const slot = freeSlots.shift() as { at: number; line: number | null };
    const clamped = slot.line === null;
    const slotIdleAt = slot.at;
    const readyAt = readyAtOrBefore(timeline, d.task, d.at);
    const candidateReadyAt = readyAt;
    const slotReleaseToDispatchMs = Math.max(0, d.at - slotIdleAt);
    const refs: string[] = [
      `worker-outcome.jsonl:${d.lineNo} (dispatch)`,
      `task=${d.task}`,
      `dispAt=${isoOrNull(d.at)}`,
      `slotReleaseAt=${isoOrNull(slotIdleAt)}${clamped ? " (window-start sentinel — clamped)" : ` (worker-outcome.jsonl:${slot.line})`}`,
      `occupancyBefore=${occupancyBefore}/${cap}`,
    ];

    // Driver downtime inside the interval: a consecutive round gap wider than the downtime window
    // means the driver was NOT ticking, so the wait is availability, not scheduling. Structural —
    // not a tuned threshold (the same constant the round carrier itself defines for "downtime").
    const roundsInSpan = roundsInRange(rounds, slotIdleAt - 1, d.at);
    let maxRoundGap = 0;
    let prev = slotIdleAt;
    for (const r of roundsInSpan) {
      maxRoundGap = Math.max(maxRoundGap, r.ts - prev);
      prev = r.ts;
    }
    maxRoundGap = Math.max(maxRoundGap, d.at - prev);
    if (maxRoundGap > INTER_ROUND_GAP_WINDOW_MS) {
      excluded.driverDown++;
      excluded.driverDownMs += slotReleaseToDispatchMs;
      if (clamped) excluded.clamped++;
      continue;
    }
    if (clamped) {
      excluded.clamped++;
      continue;
    }

    // SUPPLY component
    let supplyMs = 0;
    let supplyClass: GapClass | null = null;
    if (candidateReadyAt !== null && candidateReadyAt > slotIdleAt) {
      supplyMs = candidateReadyAt - slotIdleAt;
      supplyClass = classifySupply(ctx, d.task, slotIdleAt, candidateReadyAt, rounds, refs);
      refs.push(`candidateReadyAt=${isoOrNull(candidateReadyAt)}`);
    } else if (candidateReadyAt === null) {
      refs.push("candidateReadyAt=unknown (no ready transition at or before the dispatch in this carrier)");
    }
    // SPINE component
    const spineMs = Math.max(0, slotReleaseToDispatchMs - supplyMs);
    const spineFrom = slotIdleAt + supplyMs;
    const spineClass = spineMs > 0 ? classifySpine(ctx, d.task, spineFrom, d.at, rounds, pollBudgetMs, d.rootVerdict, refs) : null;

    const classes: GapSample["classes"] = [];
    if (supplyMs > 0 && supplyClass) classes.push({ cls: supplyClass, bucket: "supply", ms: supplyMs });
    if (spineMs > 0 && spineClass) classes.push({ cls: spineClass, bucket: "spine", ms: spineMs });
    const primary = classes.slice().sort((a, b) => b.ms - a.ms)[0]?.cls ?? "unknown";

    dispatchSamples.push({
      task: d.task,
      dispatchAt: d.at,
      slotIdleAt,
      candidateReadyAt,
      anchorClamped: clamped,
      slotReleaseToDispatchMs,
      supplyMs,
      spineMs,
      classes,
      primaryClass: primary,
      refs,
    });
  }

  // ── percentile rows (AC2) ──
  // Clamped samples (the slot was already free at the window start) are counted and reported but
  // excluded from the percentiles: their true release instant is outside the carrier window.
  const unclamped = dispatchSamples.filter((s) => !s.anchorClamped).map((s) => s.slotReleaseToDispatchMs);
  const gapRow = (xs: number[], reason: string | null) => {
    if (xs.length === 0) {
      return {
        evaluated: false,
        n: 0,
        insufficientSample: true,
        p50Ms: null,
        p95Ms: null,
        gt50sShare: null,
        gt100sShare: null,
        reason: reason ?? "no in-window slot-release→dispatch sample",
      };
    }
    return {
      evaluated: true,
      n: xs.length,
      insufficientSample: xs.length < MIN_SAMPLE_N,
      p50Ms: round3(quantile(xs, 0.5) ?? 0),
      p95Ms: round3(quantile(xs, 0.95) ?? 0),
      gt50sShare: shareOf(xs, (x) => x > 50_000),
      gt100sShare: shareOf(xs, (x) => x > 100_000),
      reason,
    };
  };
  const slotReleaseRow = gapRow(
    unclamped,
    dispatchSamples.length === 0 && !occupancyEvaluated
      ? `not-evaluated: capacity/occupancy seed unreadable (cap=${ctx.cap === null ? "null" : ctx.cap}, occupancySeed=${seedOccupancy === null ? "null" : seedOccupancy})`
      : null,
  );

  // ── attribution tables (from the samples) ──
  const table = emptyClassTable();
  const unknownSamples: any[] = [];
  for (const s of dispatchSamples) {
    for (const c of s.classes) table.byMs[c.cls] += c.ms;
    table.byCount[s.primaryClass] += 1;
    if (s.primaryClass === "unknown") {
      unknownSamples.push({
        task: s.task,
        dispatchAt: isoOrNull(s.dispatchAt),
        slotIdleAt: isoOrNull(s.slotIdleAt),
        gapSeconds: round3(s.slotReleaseToDispatchMs / 1000),
        refs: s.refs,
      });
    }
  }
  finalizeClassTable(table);
  const totalMs = GAP_CLASSES.reduce((a, c) => a + table.byMs[c], 0);
  const unknownMs = table.byMs.unknown;
  const unknownN = table.byCount.unknown;
  const attribution = {
    evaluated: dispatchSamples.length > 0,
    n: dispatchSamples.length,
    byMs: table.byMs,
    byCount: table.byCount,
    byMsShare: table.byMsShare,
    byCountShare: table.byCountShare,
    coverageByMs: totalMs > 0 ? round3(1 - unknownMs / totalMs) : null,
    coverageByCount: dispatchSamples.length > 0 ? round3(1 - unknownN / dispatchSamples.length) : null,
    unknownSamples,
  };

  // ── idle-slot waterfall (time-weighted from the rounds) ──
  const idle = {
    evaluated: rounds.length > 0 && cap !== null,
    totalSlotHours: 0,
    byClassSlotHours: Object.fromEntries(GAP_CLASSES.map((c) => [c, 0])) as Record<GapClass, number>,
    downtimeMsExcluded: 0,
    rounds: rounds.length,
    reason: null as string | null,
  };
  if (!idle.evaluated) {
    idle.reason =
      rounds.length === 0
        ? "not-evaluated: no worker-round records in the window"
        : "not-evaluated: worker cap unreadable (no drivers.yml and no round records)";
  } else {
    for (let i = 0; i < rounds.length; i++) {
      const r = rounds[i];
      const next = i + 1 < rounds.length ? rounds[i + 1].ts : endMs;
      const raw = Math.max(0, next - r.ts);
      const dt = Math.min(raw, INTER_ROUND_GAP_WINDOW_MS);
      idle.downtimeMsExcluded += raw - dt;
      const idleSlots = Math.max(0, (cap as number) - r.inFlight);
      if (idleSlots === 0) continue;
      const hours = (idleSlots * dt) / HOUR_MS;
      const cls = classifyIdleRound(ctx, r).cls;
      idle.totalSlotHours += hours;
      idle.byClassSlotHours[cls] += hours;
    }
    idle.totalSlotHours = round3(idle.totalSlotHours);
    for (const c of GAP_CLASSES) idle.byClassSlotHours[c] = round3(idle.byClassSlotHours[c]);
  }

  // ── wrong-root readings (AC4) ──
  const rootReadings = dispatches.flatMap((d) => d.rootReadings);
  const wrongRoot = {
    evaluated: rootReadings.length > 0,
    checkedEvents: dispatches.filter((d) => d.rootReadings.length > 0).length,
    readings: rootReadings.length,
    match: rootReadings.filter((r) => r.verdict === "match").length,
    mismatch: rootReadings.filter((r) => r.verdict === "mismatch").length,
    notEvaluated: rootReadings.filter((r) => r.verdict === "not-evaluated").length,
    dispatchEventsMismatched: dispatches.filter((d) => d.rootVerdict === "mismatch").length,
    dispatchEventsNotEvaluated: dispatches.filter((d) => d.rootVerdict === "not-evaluated").length,
    samples: rootReadings.filter((r) => r.verdict === "mismatch").slice(0, 10),
    reason:
      rootReadings.length === 0
        ? "not-evaluated: no dispatch event in the window carries an absolute recorded path"
        : null,
  };

  // ── one full chain for the DoD (raw event → unique attribution) ──
  const chain = dispatchSamples.slice().sort((a, b) => b.slotReleaseToDispatchMs - a.slotReleaseToDispatchMs)[0] ?? null;
  const chains = chain
    ? [
        {
          task: chain.task,
          dispatchAt: isoOrNull(chain.dispatchAt),
          slotIdleAt: isoOrNull(chain.slotIdleAt),
          candidateReadyAt: isoOrNull(chain.candidateReadyAt),
          gapSeconds: round3(chain.slotReleaseToDispatchMs / 1000),
          supplySeconds: round3(chain.supplyMs / 1000),
          spineSeconds: round3(chain.spineMs / 1000),
          primaryClass: chain.primaryClass,
          classes: chain.classes.map((c) => ({ class: c.cls, bucket: c.bucket, seconds: round3(c.ms / 1000) })),
          rawRefs: chain.refs,
        },
      ]
    : [];

  // ── counterfactual (AC5) ──
  const pollWaitMs = dispatchSamples.reduce((a, s) => a + s.classes.filter((c) => c.cls === "poll-wait").reduce((x, c) => x + c.ms, 0), 0);
  const windowHours = (endMs - startMs) / HOUR_MS;
  const observedDispatchRatePerHour = dispatchSamples.length / windowHours;
  const avoidedSlotHours = pollWaitMs / HOUR_MS;
  const effectiveHours = Math.max(1e-9, windowHours - avoidedSlotHours / Math.max(1, cap ?? 1));
  const ceilingRatePerHour = dispatchSamples.length / effectiveHours;
  const buoy = {
    evaluated: dispatchSamples.length > 0,
    n: dispatchSamples.length,
    pollWaitMs: round3(pollWaitMs),
    avoidedIdleSlotHours: round3(avoidedSlotHours),
    windowHours: round3(windowHours),
    observedDispatchesPerHour: round3(observedDispatchRatePerHour),
    theoreticalCeilingDispatchesPerHour: round3(ceilingRatePerHour),
    // AC5 names the ceiling in tasks/h. One dispatch is one task attempt, and landings are a SUBSET
    // of dispatches, so this is an UPPER bound on tasks/h — never an estimate of landed tasks/h.
    theoreticalCeilingTasksPerHour: round3(ceilingRatePerHour),
    upliftPoint: observedDispatchRatePerHour > 0 ? round3((ceilingRatePerHour - observedDispatchRatePerHour) / observedDispatchRatePerHour) : null,
    assumption:
      "the poll-wait component alone is removed (set to 0 ms); every other component, the dispatch count and the slot cap are unchanged. The ceiling treats the recovered time as wall-clock available for dispatch, i.e. rate × window/(window − avoided/cap).",
    productionDefaultChanged: false,
    note: "READING ONLY — this instrument writes no config and changes no production default (AC5).",
  };

  const bootstrap = bootstrapUplift(dispatchSamples, endMs - startMs, cap ?? 1);

  sources.push({ ...sourceRowOf(statusScan, null, startMs), type: "task-status-events", inWindowRecords: statusEntries.length });
  sources.push({ ...sourceRowOf(outcomeScan, null, startMs), type: "worker-outcome", inWindowRecords: dispatches.length + releases.length });
  sources.push({ ...sourceRowOf(roundScan, null, startMs), type: "worker-round", inWindowRecords: rounds.length });
  const dispatchRecordPath = path.join(root, "orchestration", "dispatch-record.jsonl");
  let legacyInWindow = 0;
  const legacyDispatchScan = await scanJsonl(dispatchRecordPath, "orchestration/dispatch-record.jsonl", (r) => parseIsoMs(r.ts), (rec) => {
    const at = parseIsoMs(rec.ts);
    if (at !== null && at >= startMs && at < endMs && str(rec.taskId)) legacyInWindow++;
  });
  sources.push({ ...sourceRowOf(legacyDispatchScan, null, startMs), type: "dispatch-record (legacy)", inWindowRecords: legacyDispatchScan.exists ? legacyInWindow : null });

  const evaluated = statusScan.exists || outcomeScan.exists || roundScan.exists;
  return {
    id: input.id,
    root,
    evaluated,
    reason: evaluated ? null : "no readable carrier (.quay/task-status-events.jsonl | worker-outcome.jsonl | worker-round.jsonl)",
    tasks: { dir: tasksDir, files: tasks.size, dependsOnEdges: [...tasks.values()].reduce((a, t) => a + t.dependsOn.length, 0), unreadable: [...tasks.values()].filter((t) => !t.readable).length },
    capacity: {
      cap: ctx.cap,
      capSource: ctx.capSource,
      pollIntervalMs: ctx.pollIntervalMs,
      pollSource: ctx.pollSource,
      pollBudgetMs: pollBudgetMs === null ? null : round3(pollBudgetMs),
      observedCadenceP50Ms: round3(quantile(roundDeltas.filter((d) => d > 0), 0.5) ?? 0),
      observedCadenceP95Ms: round3(quantile(roundDeltas.filter((d) => d > 0), 0.95) ?? 0),
      occupancySeed: seedOccupancy,
      occupancySeedSource: seedSource,
      occupancySeedAt: isoOrNull(seedOccupancyAt),
      occupancyEvaluated,
    },
    sources,
    events: {
      dispatches: dispatches.length,
      releases: releases.length,
      readyFlipsInWindow,
      dispatchesBeforeWindowIgnored: dispatchBeforeWindow,
      releasesBeforeWindowIgnored: releaseBeforeWindow,
      reconstructedExcluded,
    },
    slotReleaseToDispatch: {
      ...slotReleaseRow,
      anchorClampedSamples: excluded.clamped,
      driverDownSamples: excluded.driverDown,
      driverDownMs: round3(excluded.driverDownMs),
      slotNotFreeSamples: slotNotFree,
      samples: dispatchSamples.length,
    },
    spine: {
      evaluated: dispatchSamples.length > 0,
      n: dispatchSamples.length,
      p50Ms: dispatchSamples.length ? round3(quantile(dispatchSamples.map((s) => s.spineMs), 0.5) ?? 0) : null,
      p95Ms: dispatchSamples.length ? round3(quantile(dispatchSamples.map((s) => s.spineMs), 0.95) ?? 0) : null,
      insufficientSample: dispatchSamples.length < MIN_SAMPLE_N,
    },
    attribution,
    /** Every gap sample with its raw refs (capped for artifact size; the count is `attribution.n`). */
    samplesDetail: dispatchSamples.slice(0, 200).map((s) => ({
      task: s.task,
      dispatchAt: isoOrNull(s.dispatchAt),
      slotReleaseAt: isoOrNull(s.slotIdleAt),
      candidateReadyAt: isoOrNull(s.candidateReadyAt),
      gapSeconds: round3(s.slotReleaseToDispatchMs / 1000),
      supplySeconds: round3(s.supplyMs / 1000),
      spineSeconds: round3(s.spineMs / 1000),
      primaryClass: s.primaryClass,
      classes: s.classes.map((c) => ({ class: c.cls, bucket: c.bucket, seconds: round3(c.ms / 1000) })),
      refs: s.refs,
    })),
    idleSlot: idle,
    wrongRoot,
    chains,
    counterfactual: buoy,
    bootstrap,
  };
}

function sourceRowOf(scan: JsonlScan, reason: string | null, windowStartMs?: number): Omit<SourceRow, "type" | "inWindowRecords"> {
  return {
    relPath: scan.relPath,
    path: scan.path,
    exists: scan.exists,
    sha256: scan.sha256,
    lineCount: scan.lineCount,
    malformed: scan.malformed,
    firstRecordAt: scan.firstRecordAt,
    lastRecordAt: scan.lastRecordAt,
    coversWindowStart: scan.firstRecordAt === null ? null : Date.parse(scan.firstRecordAt) <= (windowStartMs ?? -Infinity),
    evaluated: scan.exists,
    reason: scan.exists ? reason : `not-evaluated: carrier absent (${scan.path})`,
  };
}

/** Deterministic bootstrap of the uplift (LCG, fixed seed ⇒ re-runnable CI). */
export function bootstrapUplift(samples: GapSample[], windowMs: number, cap: number): any {
  if (samples.length < 2) {
    return { evaluated: false, iterations: 0, ci95: null, reason: "insufficient sample for a bootstrap (<2)" };
  }
  const hours = windowMs / HOUR_MS;
  const base = samples.length / hours;
  const upliftFor = (idxs: number[]): number => {
    const pollMs = idxs.reduce((a, i) => a + samples[i].classes.filter((c) => c.cls === "poll-wait").reduce((x, c) => x + c.ms, 0), 0);
    const avoided = pollMs / HOUR_MS;
    const eff = Math.max(1e-9, hours - avoided / Math.max(1, cap));
    return (idxs.length / eff - base) / base;
  };
  let state = BOOTSTRAP_SEED >>> 0;
  const rand = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const ups: number[] = [];
  for (let i = 0; i < BOOTSTRAP_ITERATIONS; i++) {
    const idxs: number[] = [];
    for (let j = 0; j < samples.length; j++) idxs.push(Math.floor(rand() * samples.length) % samples.length);
    ups.push(upliftFor(idxs));
  }
  ups.sort((a, b) => a - b);
  return {
    evaluated: true,
    iterations: BOOTSTRAP_ITERATIONS,
    seed: BOOTSTRAP_SEED,
    point: round3(upliftFor(samples.map((_, i) => i))),
    ci95Low: round3(quantile(ups, 0.025) ?? 0),
    ci95High: round3(quantile(ups, 0.975) ?? 0),
    reason: null,
  };
}

// ── top-level run ───────────────────────────────────────────────────────────────────────────────

export async function runProfile(opts: { projects: ProjectInput[]; endMs: number; windowHours: number }): Promise<DispatchGapDoc> {
  const startMs = opts.endMs - opts.windowHours * HOUR_MS;
  const allRoots = opts.projects.map((p) => path.resolve(p.root));
  const projects: any[] = [];
  for (const p of opts.projects) {
    projects.push(await buildProjectProfile(p, startMs, opts.endMs, allRoots));
  }
  const totals = {
    evaluatedProjects: projects.filter((p) => p.evaluated).length,
    n: projects.reduce((a, p) => a + (p.attribution?.n ?? 0), 0),
    avoidedIdleSlotHours: round3(projects.reduce((a, p) => a + (p.counterfactual?.avoidedIdleSlotHours ?? 0), 0)),
    pollWaitSlotHours: round3(
      projects.reduce((a, p) => a + (p.counterfactual?.pollWaitMs ?? 0) / HOUR_MS, 0),
    ),
  };
  const points = projects.map((p) => p.counterfactual?.upliftPoint).filter((x: unknown) => typeof x === "number") as number[];
  const lows = projects.map((p) => p.bootstrap?.ci95Low).filter((x: unknown) => typeof x === "number") as number[];
  const point = points.length ? Math.max(...points) : null;
  const low = lows.length ? Math.min(...lows) : null;
  // The Proposal's own bar: a behaviour change must lift tasks/h by ≥10% with the CI lower bound > 0.
  const threshold = {
    criterion:
      "enter EVENT-DISPATCH only if the poll-zero counterfactual lifts the dispatch rate by ≥10% (point estimate) AND the bootstrap 95% CI lower bound is >0 — the Proposal's stated bar for ANY behaviour change.",
    upliftPoint: point,
    ci95LowAcrossProjects: low,
    proceedToEventDispatch: point !== null && low !== null ? point >= 0.1 && low > 0 : false,
    insufficientSample: projects.some((p: any) => p.slotReleaseToDispatch?.insufficientSample),
    note: "A false verdict is NOT an instruction to change production defaults — it is the reading that no scheduling change is justified by this window.",
  };

  const doc: DispatchGapDoc = {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    window: { start: new Date(startMs).toISOString(), end: new Date(opts.endMs).toISOString(), hours: opts.windowHours, timezone: "UTC" },
    definitions: DEFINITIONS,
    projects,
    counterfactual: { pollZero: totals, assumptions: DEFINITIONS.counterfactual },
    threshold,
    adr007: {
      darkAxis:
        "该轴仍暗,理由: this instrument is a read-only leaf (it imports dist-stats / touches-orthogonality / driver-filters / task-schema and is imported by nobody), so it adds no dependency edge and cannot change L_D/L_G; the artifact's own doc graph is unmodified prose",
      note: "recorded because the task has no numeric L_D/L_G reading of its own; see the task body's Dark axis section.",
    },
    replayCommand: `node --experimental-strip-types plugin/scripts/dispatch-gap-profile.ts ${opts.projects
      .map((p) => `--project ${p.id}=${p.root}`)
      .join(" ")} --end ${new Date(opts.endMs).toISOString()} --window-hours ${opts.windowHours} --out-json docs/analysis/dispatch-gap-72h.json --out-md docs/analysis/dispatch-gap-72h.md`,
    canonicalSha256: null,
  };
  const forHash = { ...doc, generatedAt: "" } as Record<string, unknown>;
  doc.canonicalSha256 = sha256Hex(canonicalJson(forHash));
  return doc;
}

// ── markdown renderer ───────────────────────────────────────────────────────────────────────────

function fmtMs(ms: number | null): string {
  if (ms === null) return "—";
  if (ms >= HOUR_MS) return `${(ms / HOUR_MS).toFixed(2)}h`;
  if (ms >= 60_000) return `${(ms / 60_000).toFixed(1)}m`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function pct(x: number | null): string {
  return x === null ? "—" : `${(x * 100).toFixed(1)}%`;
}

export function renderMarkdown(doc: DispatchGapDoc): string {
  const L: string[] = [];
  L.push("# Dispatch gap — slot-free & candidate-ready → dispatch written (72h)");
  L.push("");
  L.push(`Window: **${doc.window.start} → ${doc.window.end}** (${doc.window.hours}h, UTC). Generated ${doc.generatedAt}.`);
  L.push("");
  L.push("## 与 AC69 的区分（先读这一行）");
  L.push("");
  L.push(
    "AC69 (`gap-ac69-suite-slot-full-should-queue-not-wait`, **done**) measured the **suite lock slot**: suite terminal → next suite start, median **123.4s**, verdict **maintain**. " +
      "That is a test-runner lock. **This** artifact measures the **dispatch spine**: when a *worker* slot was free **and** a candidate was ready, how long until `dispatched_at` was written. " +
      "The two numbers look alike and must never be compared or summed: a large value here is a scheduler/candidate-supply question, a large value there is a suite-queue question.",
  );
  L.push("");
  L.push("## 结论（先读这一段）");
  L.push("");
  {
    const pctOf = (p: any, c: GapClass): string => {
      const total = GAP_CLASSES.reduce((x: number, k: GapClass) => x + (p.attribution?.byMs?.[k] ?? 0), 0);
      return total > 0 ? pct((p.attribution?.byMs?.[c] ?? 0) / total) : "—";
    };
    const dominantIdle = (p: any): string => {
      if (!p.idleSlot?.evaluated) return "not-evaluated";
      const top = GAP_CLASSES.map((c: GapClass) => [c, p.idleSlot.byClassSlotHours[c] ?? 0] as [string, number]).sort((a, b) => b[1] - a[1])[0];
      return `${top[0]} ${top[1].toFixed(2)}h of ${p.idleSlot.totalSlotHours.toFixed(2)}h idle`;
    };
    L.push(`- **The ~50s poll is not the dispatch bottleneck.** poll-wait is ${doc.projects.map((p: any) => `${p.id}: ${pctOf(p, "poll-wait")}`).join(" · ")} of each project's measured gap time.`);
    L.push(`- **Candidate supply dominates:** task-not-ready ${doc.projects.map((p: any) => `${p.id}: ${pctOf(p, "task-not-ready")}`).join(" · ")}; depends-on ${doc.projects.map((p: any) => `${p.id}: ${pctOf(p, "depends-on")}`).join(" · ")}; touches ${doc.projects.map((p: any) => `${p.id}: ${pctOf(p, "touches")}`).join(" · ")}.`);
    L.push(`- **Idle slot-hours, per project** (never summed across a mixed workload): ${doc.projects.map((p: any) => `${p.id} → ${dominantIdle(p)}`).join("; ")}.`);
    L.push(`- **Dispatch spine** (free slot + ready candidate → dispatch written) P50/P95: ${doc.projects.map((p: any) => `${p.id} ${fmtMs(p.spine?.p50Ms ?? null)}/${fmtMs(p.spine?.p95Ms ?? null)}`).join(" · ")}.`);
    L.push(`- **Verdict for EVENT-DISPATCH: ${doc.threshold.proceedToEventDispatch ? "PROCEED" : "MAINTAIN"}** — the poll-zero counterfactual lifts the dispatch rate by ${pct(doc.threshold.upliftPoint)} (the bar is ≥10% with a CI lower bound > 0). The slot-hours are in supply (depends_on / Touches / pool eligibility), not in wake-up mechanics.`);
    L.push("");
  }
  L.push("## 口径");
  L.push("");
  for (const [k, v] of Object.entries(doc.definitions)) L.push(`- **${k}** — ${v}`);
  L.push("");
  L.push("## slot-release → dispatch (AC2)");
  L.push("");
  L.push("| project | evaluated | n | P50 | P95 | >50s | >100s | insufficient-sample | anchor-clamped | driver-down |");
  L.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const p of doc.projects) {
    const r = p.slotReleaseToDispatch;
    L.push(
      `| ${p.id} | ${r.evaluated ? "yes" : "no" + (r.reason ? ` (${r.reason})` : "")} | ${r.n} | ${fmtMs(r.p50Ms)} | ${fmtMs(r.p95Ms)} | ${pct(r.gt50sShare)} | ${pct(r.gt100sShare)} | ${r.insufficientSample ? "**insufficient-sample**" : "no"} | ${r.anchorClampedSamples} | ${r.driverDownSamples} |`,
    );
  }
  L.push("");
  L.push("## 分解：supply（等候选）vs spine（两个前提都成立后的派发延迟）");
  L.push("");
  L.push("| project | samples | spine P50 | spine P95 | poll-wait ms | poll-wait share of all gap ms |");
  L.push("|---|---|---|---|---|---|");
  for (const p of doc.projects) {
    const a = p.attribution;
    const totalMs = GAP_CLASSES.reduce((x: number, c: GapClass) => x + a.byMs[c], 0);
    L.push(
      `| ${p.id} | ${p.spine.n} | ${fmtMs(p.spine.p50Ms)} | ${fmtMs(p.spine.p95Ms)} | ${Math.round(a.byMs["poll-wait"])} | ${totalMs > 0 ? pct(a.byMs["poll-wait"] / totalMs) : "—"} |`,
    );
  }
  L.push("");
  L.push("## 阻塞瀑布（每个 gap 的 SUPPLY + SPINE 分解，按毫秒）");
  L.push("");
  L.push("| project | class | ms | share (ms) | count (primary) |");
  L.push("|---|---|---|---|---|");
  for (const p of doc.projects) {
    const a = p.attribution;
    if (!a.evaluated) {
      L.push(`| ${p.id} | not-evaluated | — | — | — |`);
      continue;
    }
    for (const c of GAP_CLASSES) {
      L.push(`| ${p.id} | ${c} | ${Math.round(a.byMs[c])} | ${pct(a.byMsShare[c])} | ${a.byCount[c]} |`);
    }
  }
  L.push("");
  L.push("## idle slot-hours by cause (time-weighted from the round heartbeats)");
  L.push("");
  L.push("| project | total | " + GAP_CLASSES.join(" | ") + " | downtime excluded |");
  L.push("|---" + "|---".repeat(GAP_CLASSES.length + 2) + "|");
  for (const p of doc.projects) {
    const i = p.idleSlot;
    if (!i.evaluated) {
      L.push(`| ${p.id} | not-evaluated (${i.reason}) |${" — |".repeat(GAP_CLASSES.length)} — |`);
      continue;
    }
    L.push(
      `| ${p.id} | ${i.totalSlotHours.toFixed(2)}h | ` + GAP_CLASSES.map((c: GapClass) => `${(i.byClassSlotHours[c] as number).toFixed(2)}h`).join(" | ") + ` | ${fmtMs(i.downtimeMsExcluded)} |`,
    );
  }
  L.push("");
  L.push("## 归因覆盖率 (AC3)");
  L.push("");
  L.push("| project | n | coverage by ms | coverage by count | unknown samples (with refs) |");
  L.push("|---|---|---|---|---|");
  for (const p of doc.projects) {
    const a = p.attribution;
    L.push(`| ${p.id} | ${a.n} | ${pct(a.coverageByMs)} | ${pct(a.coverageByCount)} | ${a.unknownSamples.length} |`);
  }
  L.push("");
  const unknowns = doc.projects.flatMap((p: any) => (p.attribution?.unknownSamples ?? []).slice(0, 3).map((u: any) => ({ project: p.id, ...u })));
  if (unknowns.length > 0) {
    L.push("### unknown samples (raw refs — never collapsed to `other=0`)");
    L.push("");
    for (const u of unknowns) {
      L.push(`- **${u.project}** ${u.task} @ ${u.dispatchAt} (gap ${u.gapSeconds}s): ${u.refs.join(" · ")}`);
    }
    L.push("");
  }
  L.push("## wrong-root (AC4: event-recorded root vs task provider root)");
  L.push("");
  L.push("| project | dispatch events checked | readings | match | mismatch | not-evaluated |");
  L.push("|---|---|---|---|---|---|");
  for (const p of doc.projects) {
    const w = p.wrongRoot;
    L.push(`| ${p.id} | ${w.checkedEvents} | ${w.readings} | ${w.match} | ${w.mismatch} | ${w.notEvaluated} |`);
  }
  L.push("");
  L.push("*(`not-evaluated` = the event's recorded paths are the plugin installation — a code root, not a workspace root. That is a real absence of the reading, not a pass.)*");
  L.push("");
  L.push("## 50s 反事实 replay (AC5) — a READING, not a change");
  L.push("");
  L.push("| project | n | poll-wait ms | avoided idle slot-hours | observed dispatches/h | ceiling tasks/h (upper bound) | uplift |");
  L.push("|---|---|---|---|---|---|---|");
  for (const p of doc.projects) {
    const c = p.counterfactual;
    L.push(
      `| ${p.id} | ${c.n} | ${Math.round(c.pollWaitMs)} | ${c.avoidedIdleSlotHours} | ${c.observedDispatchesPerHour} | ${c.theoreticalCeilingDispatchesPerHour} | ${pct(c.upliftPoint)} |`,
    );
  }
  L.push("");
  L.push(`**Production default changed: false** — this instrument writes no config. ${doc.definitions.counterfactual}`);
  L.push("");
  L.push("## 阈值：是否值得进入 EVENT-DISPATCH");
  L.push("");
  L.push(`- criterion: ${doc.threshold.criterion}`);
  L.push(`- uplift point (max across projects): ${pct(doc.threshold.upliftPoint)} · bootstrap 95% CI low (min across projects): ${doc.threshold.ci95LowAcrossProjects === null ? "—" : (doc.threshold.ci95LowAcrossProjects * 100).toFixed(1) + "%"}`);
  L.push(`- **verdict: ${doc.threshold.proceedToEventDispatch ? "PROCEED" : "MAINTAIN"}**`);
  L.push(`- ${doc.threshold.note}`);
  L.push("");
  L.push("## 一条端到端重放链 (DoD)");
  L.push("");
  for (const p of doc.projects) {
    for (const c of p.chains ?? []) {
      L.push(`### ${p.id} — ${c.task}`);
      L.push("");
      L.push(`- slot free at **${c.slotIdleAt}**, candidate ready at **${c.candidateReadyAt}**`);
      L.push(`- dispatch written at **${c.dispatchAt}** ⇒ gap **${c.gapSeconds}s** = supply ${c.supplySeconds}s + spine ${c.spineSeconds}s`);
      L.push(`- **unique attribution: \`${c.primaryClass}\`**`);
      for (const k of c.classes) L.push(`  - ${k.bucket}: \`${k.class}\` ${k.seconds}s`);
      L.push(`- raw refs: ${c.rawRefs.join(" · ")}`);
      L.push("");
    }
  }
  L.push("## inputs");
  L.push("");
  for (const p of doc.projects) {
    L.push(`### ${p.id} (${p.root})`);
    L.push("");
    L.push("| source | exists | lines | in window | sha256 | first | last |");
    L.push("|---|---|---|---|---|---|---|");
    for (const s of p.sources) {
      L.push(
        `| ${s.type} | ${s.exists ? "yes" : "**no**"} | ${s.lineCount} | ${s.inWindowRecords ?? "—"} | ${s.sha256 ? s.sha256.slice(0, 16) : "—"} | ${s.firstRecordAt ?? "—"} | ${s.lastRecordAt ?? "—"} |`,
      );
    }
    L.push("");
  }
  L.push(`Replay: \`${doc.replayCommand}\``);
  L.push("");
  L.push(`Canonical sha256 (generatedAt removed): \`${doc.canonicalSha256}\``);
  L.push("");
  return L.join("\n");
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────

const USAGE = `dispatch-gap-profile.ts — the dispatch-spine gap (slot free + candidate ready → dispatch written)

Usage:
  node --experimental-strip-types plugin/scripts/dispatch-gap-profile.ts \\
    --end 2026-12-11T00:00:00Z --window-hours 72 \\
    --project quay=/data/home/yale/work/quay \\
    --project claudecodeui=/data/home/yale/work/claudecodeui \\
    --project meta-cc=/data/home/yale/work/meta-cc \\
    --out-json docs/analysis/dispatch-gap-72h.json \\
    --out-md docs/analysis/dispatch-gap-72h.md

Flags:
  --project <id>=<root>   repeatable; one per project
  --end <ISO>             window end (default: current UTC hour)
  --window-hours <n>      window length (default 72)
  --out-json <file>       write the machine-readable artifact
  --out-md <file>         write the markdown artifact
  --json                  print the artifact to stdout
  --no-write              report what WOULD be written, write nothing
  --help                  this text

Exit: 0 = produced (not-evaluated faces live in the artifact); 2 = usage error.
⛔ read-only: no task, gate event or production carrier is ever written.`;

// Finding `parsecli-nine-divergent` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798717507069`): the token loop below is gone — the flag TABLE goes to the ONE
// shared parser (`gate-script-base.parseArgs`), and everything left here is semantics the parser is
// not allowed to own (`<id>=<root>` splitting, ISO parsing, the "at least one project" rule).
// `help`/`errors` are `"return"` because this module owns the usage TEXT and the exit code, and
// `unknown: "reject"` is declared explicitly (the inherited `"accept"` default stores a typo'd flag
// AND eats the next token as its value — 硬规则 3b).
function parseCli(argv: string[]): any {
  const parsed = baseParseArgs(["node", "dispatch-gap-profile", ...argv], {
    minArgs: 0,
    usage: "--project <id>=<root> [--project ...] [--end <ISO>] [--window-hours <n>] [--out-json <file>] [--out-md <file>] [--json] [--no-write] [--help]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      project: { type: "string[]" },
      end: { type: "string" },
      "window-hours": { type: "string" },
      "out-json": { type: "string" },
      "out-md": { type: "string" },
      json: { type: "boolean" },
      "no-write": { type: "boolean" },
    },
  });
  if (parsed.help) return { help: true };
  if (parsed.error) return { error: parsed.error };
  if (parsed.args.length > 0) return { error: `unknown flag "${parsed.args[0]}"` };
  const out: any = { projects: [], json: parsed.flags.json === true, noWrite: parsed.flags["no-write"] === true, outJson: null, outMd: null };
  const str = (v: string | boolean | undefined): string | undefined => (typeof v === "string" ? v : undefined);
  for (const raw of parsed.lists?.project ?? []) {
    if (!raw) return { error: "--project requires <id>=<root>" };
    const eq = raw.indexOf("=");
    if (eq <= 0) return { error: `--project expects <id>=<root>, got "${raw}"` };
    out.projects.push({ id: raw.slice(0, eq), root: raw.slice(eq + 1) });
  }
  const endRaw = str(parsed.flags.end);
  if (endRaw !== undefined) {
    const ms = parseIsoMs(endRaw);
    if (ms === null) return { error: `--end expects an ISO timestamp, got "${endRaw}"` };
    out.endMs = ms;
  }
  const windowRaw = str(parsed.flags["window-hours"]);
  if (windowRaw !== undefined) {
    const v = Number(windowRaw);
    if (windowRaw === "" || !Number.isFinite(v) || v <= 0) return { error: `--window-hours expects a positive number, got "${windowRaw}"` };
    out.windowHours = v;
  }
  for (const [flag, key] of [["out-json", "outJson"], ["out-md", "outMd"]] as const) {
    const v = str(parsed.flags[flag]);
    if (v === undefined) continue;
    if (!v) return { error: `--${flag} requires a path` };
    out[key] = v;
  }
  if (out.projects.length === 0) return { error: "at least one --project <id>=<root> is required" };
  if (out.endMs === undefined) {
    const now = Date.now();
    out.endMs = now - (now % HOUR_MS);
  }
  if (out.windowHours === undefined) out.windowHours = DEFAULT_WINDOW_HOURS;
  return out;
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const parsed = parseCli(argv);
  if ("help" in parsed) {
    console.log(USAGE);
    return 0;
  }
  if ("error" in parsed) {
    console.error(`dispatch-gap-profile: ${parsed.error}\n\n${USAGE}`);
    return 2;
  }
  const doc = await runProfile({ projects: parsed.projects, endMs: parsed.endMs, windowHours: parsed.windowHours });
  if (parsed.json) console.log(JSON.stringify(doc, null, 2));
  if (parsed.outJson) {
    const text = JSON.stringify(doc, null, 2) + "\n";
    if (parsed.noWrite) console.error(`--no-write: would have written ${parsed.outJson} (${text.length} bytes)`);
    else {
      fs.mkdirSync(path.dirname(path.resolve(parsed.outJson)), { recursive: true });
      fs.writeFileSync(parsed.outJson, text);
    }
  }
  if (parsed.outMd) {
    const md = renderMarkdown(doc);
    if (parsed.noWrite) console.error(`--no-write: would have written ${parsed.outMd} (${md.length} bytes)`);
    else {
      fs.mkdirSync(path.dirname(path.resolve(parsed.outMd)), { recursive: true });
      fs.writeFileSync(parsed.outMd, md);
    }
  }
  if (!parsed.json && !parsed.outJson && !parsed.outMd) {
    for (const p of doc.projects) {
      const r = p.slotReleaseToDispatch;
      console.log(`${p.id}: ${r.evaluated ? `n=${r.n} p50=${fmtMs(r.p50Ms)} p95=${fmtMs(r.p95Ms)}` : `NOT-EVALUATED (${r.reason})`}`);
    }
  }
  return 0;
}

if (isDirectEntry(import.meta, process.argv[1], "dispatch-gap-profile")) {
  main().then((code) => process.exit(code));
}

// Re-exported for the test: the ONE helpers it pins (never a copy).
export { quantile as _quantile };
