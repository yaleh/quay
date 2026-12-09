// workspace-driver-reconciliation.ts — READ-ONLY reconciliation of a Quay workspace's driver
// DEPLOYMENT (what was configured/installed/declared) against its OBSERVED ACTIVITY (what the
// runtime carriers actually show).
//
// What question it makes askable: "for each Quay workspace under a root, do the configured routines,
// their effective schedules/owners, the declared/active/alive driver kinds, and the latest round the
// drivers ACTUALLY produced agree — and when they do not, WHICH of the many different failure modes
// is it?" Before this file the answer was assembled by hand from six different carriers, and every
// mode (no anchor / unreadable anchor / driver not declared / routine not installed / not due /
// failed round / missing carrier / unreadable carrier / not evaluated) collapsed into "looks fine".
//
// ⛔ READ-ONLY, BY CONSTRUCTION (also verified mechanically — see the negative control in
// plugin/test/workspace-driver-reconciliation.test.mjs): this module imports NO child_process, never
// calls process.kill, and never opens a carrier for writing. It must never start/stop a driver, write
// to a workspace, or mutate a carrier.
//
// ⛔ REUSES, NEVER RE-DERIVES, every runtime reading (the task's Proposal names them):
//   · loaded-version provenance ........ driver-version-readings.loadedVersionReading (proc-cmdline
//     vs the anchor readback second source — the two provenances stay distinguishable)
//   · anchor carriers/paths/readback ... driver-anchor-state.anchorPaths / readAnchorBundleReading
//   · declared kind + hosts + liveness . driver-runtime.kindDeclaration / anchorHosts / pidAlive /
//     statePaths / readAnchorStateDetailed / readAnchorStart / DRIVER_KINDS / KNOWN_KINDS
//   · routine declarations/schedules .. probe-routine.readRoutinesConfig / selectProbeRoutines /
//     readLastRunMap / PROBE_TRACK_OWNER, quality-gate-driver.DEFAULT_PROBE_ROUTINE_DECLS,
//     routine-scheduler.parseTrigger / intervalMinutesOf / isDue, read-probe-spec.readProbeSpec
// The ONE genuinely new reading is "latest attempt vs latest SUCCESSFUL round" — no existing reader
// answers that (carrierStats/roundHeartbeatProbe report only the newest ts, which may be a FAILED
// attempt). It is derived from the very carriers DRIVER_KINDS registers, tail-first, so it stays
// bounded on the multi-MB production carriers.
//
// ⛔ EVERY absent/unreadable input keeps its OWN value (hard rule 3b): "no carrier" ≠ "carrier
// unreadable" ≠ "carrier readable but no round record" ≠ "round ran and failed"; "no anchor" ≠
// "anchor file unreadable" ≠ "anchor readback malformed" ≠ "anchor dead"; a kind nobody declared is
// `not-evaluated`, never `not-enabled`; a routine whose last-run table is unreadable is
// `not-evaluated`, never "never ran ⇒ due".
//
// Determinism: the output contains NO wall-clock "now". The only time-sensitive decision (a routine's
// due/not-due window) is computed against the carrier's own last-run value with an injectable clock
// (default Date.now), exactly like routine-scheduler.isDue; the JSON rendering of unchanged fixtures
// is therefore byte-identical (see the focused test).
//
// Usage:
//   node --experimental-strip-types plugin/scripts/workspace-driver-reconciliation.ts \
//     --root <workspace-or-parent> [--discover] [--json] [--now <epoch-ms>] [--plugin-root <dir>]
//   Exit: 0 = report produced; 2 = usage/selection error (bad root, no valid workspace selected).

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { isDirectEntry, parseArgs } from "./gate-script-base.ts";
import { parseTrigger, intervalMinutesOf, isDue } from "./routine-scheduler.ts";
import {
  DRIVER_KINDS,
  KNOWN_KINDS,
  anchorHosts,
  kindDeclaration,
  pidAlive,
  readAnchorStart,
  readAnchorStateDetailed,
  readDeclarationSnapshot,
  readPidFile,
  statePaths,
  type DriverKind,
} from "./driver-runtime.ts";
import { anchorPaths } from "./driver-anchor-state.ts";
import { loadedVersionReading } from "./driver-version-readings.ts";
import {
  PROBE_TRACK_OWNER,
  ROUTINE_LAST_RUN_REL,
  readLastRunMap,
  readRoutinesConfig,
  resolveProbeSpecRoot,
  selectProbeRoutines,
  type RoutineDecl,
} from "./probe-routine.ts";
import { DEFAULT_PROBE_ROUTINE_DECLS } from "./quality-gate-driver.ts";
import { readProbeSpec } from "./read-probe-spec.ts";
import type { LoadedVersionReading } from "../../packages/quay/src/core/loaded-version.ts";

export const SCHEMA = "quay-workspace-driver-reconciliation/v1";

// ── carrier activity: bounded tail reads ─────────────────────────────────────────────────────────
// Production round carriers are multi-MB append-only JSONL (measured 2026-12-10 in the live quay
// workspace: quality 35 MB / goal 8.6 MB / outer 8.5 MB). The "latest successful round" can sit
// behind a run of failed attempts, so a single tail line is not enough — but reading the whole file
// is not acceptable either. We scan the last window, and only expand (doubling) when no successful
// record is found AND the window has not reached the start of the file. `complete` carries the honest
// fact "we did not see the whole file", so `not-found-in-scanned-window` never masquerades as
// "this driver has never had a successful round".
const TAIL_WINDOW_BYTES = 64 * 1024;
const TAIL_WINDOW_MAX_BYTES = 8 * 1024 * 1024;

export interface BuildOptions {
  /** Clock for the routine due/not-due window (default Date.now). ⛔ never rendered in the output. */
  nowMs?: number;
  /** Plugin root carrying probes/<name>.md (default resolveProbeSpecRoot()). */
  pluginRoot?: string;
  /** HOME override forwarded to the loaded-version reader (test seam, production omits). */
  homeDir?: string;
}

export interface RoundRef {
  /** Carrier basename relative to <root>/.quay/ (e.g. "quality-round.jsonl"). */
  carrier: string;
  /** Exact absolute carrier path — the report names its own source. */
  path: string;
  /** The round record's own `ts` (ISO-8601), verbatim. */
  ts: string;
  outcome: "success" | "failed";
  /** Stable status token: "ok" / the record's action / the failure marker. */
  status: string;
}

export interface ActivityReport {
  state: "observed" | "no-carrier" | "unreadable-carrier" | "not-evaluated";
  reason: string | null;
  lastOutcome: "success" | "failed" | "none" | "not-evaluated";
  carriers: { present: string[]; missing: string[]; unreadable: string[] };
  latestAttempt: RoundRef | null;
  latestSuccess: RoundRef | null;
  latestSuccessScan: "found" | "not-found-in-scanned-window" | "not-evaluated";
}

export type AnchorState = "alive" | "dead" | "no-anchor" | "unreadable" | "malformed" | "not-evaluated";

export interface AnchorReport {
  state: AnchorState;
  reason: string | null;
  pid: number | null;
  pidFile: string;
  stateFile: string;
  /** Kinds the anchor's own readback says are running loops. `null` = readback unusable (≠ []). */
  reportedKinds: DriverKind[] | null;
  /** The anchor's own `startedAt` (ISO) — read through driver-runtime.readAnchorStart. */
  startedAt: string | null;
}

export interface DriverReport {
  kind: DriverKind;
  enabled: "enabled" | "stopped-explicitly" | "not-enabled" | "not-evaluated";
  enabledReason: string | null;
  active: "active" | "inactive" | "not-evaluated";
  alive: {
    state: "alive" | "dead" | "not-hosted" | "not-evaluated";
    host: "anchor" | "supervisor" | null;
    pid: number | null;
    reason: string | null;
  };
  activity: ActivityReport;
}

export interface RoutineReport {
  name: string;
  trigger: string;
  probe: string | null;
  dispatch: string | null;
  declarationSource: "loop.routines" | "default-assembly";
  owner: string | null;
  installed: "installed" | "not-installed" | "not-evaluated";
  installedReason: string | null;
  effective: "effective" | "never-trigger" | "not-effective";
  triggerState: "due" | "not-due" | "never-trigger" | "not-evaluated";
  intervalMinutes: number | null;
  lastRun: {
    /** ISO instant from the durable last-run table; null when absent/unreadable/no entry. */
    ts: string | null;
    source: string;
    state: "read" | "missing" | "unreadable" | "malformed";
  };
  reason: string | null;
}

export interface RoutineSection {
  state: "read" | "not-evaluated";
  reason: string | null;
  configPath: string | null;
  entries: RoutineReport[];
}

export interface WorkspaceReport {
  schema: typeof SCHEMA;
  root: string;
  layout: {
    configPath: string;
    source: "unified-config" | "legacy-loop-yml";
  };
  anchor: AnchorReport;
  drivers: DriverReport[];
  routines: RoutineSection;
  loadedVersion: LoadedVersionReading;
}

export interface ReconciliationReport {
  schema: typeof SCHEMA;
  mode: "selected" | "discover";
  root: string;
  workspaces: WorkspaceReport[];
}

// ── workspace validity / discovery ────────────────────────────────────────────────────────────────
/** A directory is a Quay workspace when `.quay/` holds a unified `config.yml` or the legacy
 *  `.quay/loop.yml`. The file need not PARSE here: a malformed config is still a workspace whose
 *  fault this report must be able to name (only the routine section reports the read failure). */
export function workspaceLayout(root: string): WorkspaceReport["layout"] | null {
  const unified = path.join(root, ".quay", "config.yml");
  const legacy = path.join(root, ".quay", "loop.yml");
  try {
    if (fs.statSync(unified).isFile()) return { configPath: unified, source: "unified-config" };
  } catch {
    /* fall through to the legacy probe */
  }
  try {
    if (fs.statSync(legacy).isFile()) return { configPath: legacy, source: "legacy-loop-yml" };
  } catch {
    /* no workspace config */
  }
  return null;
}

/** Recursive, deterministic discovery of workspace roots under `parent` (sorted absolute paths).
 *  Symlinked directories are never followed (a symlink loop must not hang a scan), and the
 *  well-known heavy/non-workspace directories are pruned. `<dir>/.quay` itself is not descended —
 *  a workspace lives AT a directory, never inside its own carrier dir. */
const DISCOVERY_SKIP_DIRS = new Set([".git", "node_modules", ".quay", "dist", ".claude"]);
export function discoverWorkspaceRoots(parent: string, opts: { maxDepth?: number } = {}): string[] {
  const maxDepth = typeof opts.maxDepth === "number" && Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : 8;
  const out: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (workspaceLayout(dir) !== null) out.push(path.resolve(dir));
    if (depth >= maxDepth) return;
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return; // unreadable directory ⇒ it contributes no discovered roots (and no crash)
    }
    names.sort();
    for (const name of names) {
      if (DISCOVERY_SKIP_DIRS.has(name)) continue;
      if (name.startsWith(".")) continue; // hidden dirs are not workspaces here
      const child = path.join(dir, name);
      let st: fs.Stats;
      try {
        st = fs.lstatSync(child);
      } catch {
        continue;
      }
      if (!st.isDirectory() || st.isSymbolicLink()) continue;
      walk(child, depth + 1);
    }
  };
  walk(parent, 0);
  out.sort();
  return out;
}

// ── anchor ────────────────────────────────────────────────────────────────────────────────────────
type TextRead =
  | { state: "read"; text: string }
  | { state: "missing" }
  | { state: "unreadable"; reason: string };

/** Read a whole text file with "missing" and "unreadable" as DIFFERENT values. readPidFile folds
 *  both to "", which is fine for its liveness consumers but cannot express this report's anchor
 *  states (hard rule 3b). */
function readTextStrict(file: string): TextRead {
  try {
    return { state: "read", text: fs.readFileSync(file, "utf8") };
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === "ENOENT" ? { state: "missing" } : { state: "unreadable", reason: (e as Error).message };
  }
}

function buildAnchorReport(root: string): AnchorReport {
  const p = anchorPaths(root);
  const pidFile = readTextStrict(p.pidFile);
  const stateReading = readAnchorStateDetailed(root);
  const stateFileReason =
    stateReading.ok ? null : stateReading.reason === "missing" ? "anchor readback (.quay/anchor.json) is absent" : stateReading.reason === "unreadable" ? "anchor readback (.quay/anchor.json) is unreadable" : "anchor readback (.quay/anchor.json) is malformed";

  const base = { pidFile: p.pidFile, stateFile: p.stateFile };
  const withKinds = stateReading.ok ? stateReading.kinds : null;

  if (pidFile.state === "unreadable") {
    return { ...base, state: "unreadable", reason: `anchor pid file unreadable: ${pidFile.reason}`, pid: null, reportedKinds: withKinds, startedAt: null };
  }
  if (pidFile.state === "read") {
    const raw = pidFile.text.trim();
    if (!/^\d+$/.test(raw)) {
      return { ...base, state: "malformed", reason: `anchor.pid does not carry a pid (got ${JSON.stringify(raw)})`, pid: null, reportedKinds: withKinds, startedAt: null };
    }
    const pid = Number(raw);
    if (!pidAlive(pid)) {
      return { ...base, state: "dead", reason: `anchor pid ${pid} is not alive`, pid, reportedKinds: withKinds, startedAt: null };
    }
    // pid alive: the readback is now the load-bearing input. A malformed/unreadable/missing readback
    // must NOT be read as "no kinds running" ([] would say that).
    if (!stateReading.ok) {
      const state: AnchorState =
        stateReading.reason === "missing" ? "not-evaluated" : stateReading.reason === "unreadable" ? "unreadable" : "malformed";
      return { ...base, state, reason: `${stateFileReason} while anchor pid ${pid} is alive — the active kind set cannot be read`, pid, reportedKinds: null, startedAt: null };
    }
    if (stateReading.pid !== null && stateReading.pid !== pid) {
      return {
        ...base,
        state: "malformed",
        reason: `anchor.pid says ${pid} but .quay/anchor.json says ${stateReading.pid} — the two carriers disagree about which process is the anchor`,
        pid,
        reportedKinds: stateReading.kinds,
        startedAt: null,
      };
    }
    const start = readAnchorStart(root);
    return {
      ...base,
      state: "alive",
      reason: null,
      pid,
      reportedKinds: stateReading.kinds,
      startedAt: start.evaluated ? new Date(start.started_at_ms).toISOString() : null,
    };
  }
  // pid file absent.
  if (stateReading.ok) {
    // A readback exists but no pid file: we cannot say whether that process is alive.
    return { ...base, state: "not-evaluated", reason: "anchor readback exists but .quay/anchor.pid is absent — liveness cannot be read", pid: stateReading.pid, reportedKinds: stateReading.kinds, startedAt: null };
  }
  if (stateReading.reason === "unreadable") {
    return { ...base, state: "unreadable", reason: `${stateFileReason}, and .quay/anchor.pid is absent`, pid: null, reportedKinds: null, startedAt: null };
  }
  if (stateReading.reason === "malformed") {
    return { ...base, state: "malformed", reason: stateFileReason, pid: null, reportedKinds: null, startedAt: null };
  }
  return { ...base, state: "no-anchor", reason: "neither .quay/anchor.pid nor .quay/anchor.json exists — no anchor was ever started for this workspace", pid: null, reportedKinds: null, startedAt: null };
}

// ── round activity ───────────────────────────────────────────────────────────────────────────────
interface ParsedRoundLine {
  rec: Record<string, unknown>;
  ts: string;
}

/** Failure markers this report recognises on a round record. Each is a shape the producing drivers
 *  actually write: generic `error` (promotion/worker/goal round records), `action:"error"` (worker),
 *  `stopped_mid_round` (quality/goal interruption), `ok:false` / non-zero `exit`, and a Fact with
 *  `state:"failed"` (a round that ran a check which FAILED did not fully succeed — the Fact state
 *  vocabulary is the driver's own, not a re-spelling of it).
 *
 *  ⛔ `watchdogs` is deliberately NOT a marker: a round record's `watchdogs` is a per-routine
 *  DESCRIPTIVE reading (`{routine, watchdogMs, bounded, source}`), present on every healthy round
 *  (measured 2026-12-10 on the live quay workspace: goal-round's 386/386 records carry it with
 *  `bounded:true`). Treating a non-empty array as a failure turned every goal round red — that is
 *  the "a normal field read as a verdict" failure mode (hard rule 2: judge by position/shape, not by
 *  a keyword being present).
 *
 *  Anything else that has a parseable `ts` is a round that ran. */
function failureMarker(rec: Record<string, unknown>): string | null {
  const err = rec.error;
  if (err !== null && err !== undefined && (typeof err !== "string" || err.trim() !== "")) return "error";
  if (rec.action === "error") return "error";
  if (rec.stopped_mid_round === true || (rec.stopped_mid_round !== null && typeof rec.stopped_mid_round === "object")) return "stopped_mid_round";
  if (rec.ok === false) return "ok=false";
  if (typeof rec.exit === "number" && rec.exit !== 0) return `exit=${rec.exit}`;
  if (Array.isArray(rec.facts) && rec.facts.some((f) => f !== null && typeof f === "object" && (f as Record<string, unknown>).state === "failed")) return "fact-failed";
  return null;
}

function successStatus(rec: Record<string, unknown>): string {
  if (typeof rec.action === "string" && rec.action.trim() !== "") return rec.action;
  if (typeof rec.ok === "boolean") return `ok=${rec.ok}`;
  return "ok";
}

function classifyRound(rec: Record<string, unknown>): { outcome: "success" | "failed"; status: string } {
  const marker = failureMarker(rec);
  return marker !== null ? { outcome: "failed", status: marker } : { outcome: "success", status: successStatus(rec) };
}

interface TailRead {
  state: "read" | "unreadable";
  reason?: string;
  /** Records in FILE ORDER (oldest→newest) that carry a parseable `ts`. */
  records: ParsedRoundLine[];
  /** True when the scanned window reached the start of the file. */
  complete: boolean;
}

/** Read the last `windowBytes` bytes of `file` into parsed round records. A partial first line (the
 *  window began mid-record) is dropped: it is the OLDEST line of the window, never the newest. */
function readTailRecords(file: string, windowBytes: number): TailRead {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch (e) {
    return { state: "unreadable", reason: (e as Error).message, records: [], complete: false };
  }
  try {
    const size = fs.fstatSync(fd).size;
    if (size <= 0) return { state: "read", records: [], complete: true };
    const want = Math.min(windowBytes, size);
    const start = size - want;
    const buf = Buffer.alloc(want);
    let filled = 0;
    while (filled < want) {
      const n = fs.readSync(fd, buf, filled, want - filled, start + filled);
      if (n <= 0) break;
      filled += n;
    }
    let text = buf.subarray(0, filled).toString("utf8");
    if (start > 0) {
      const nl = text.indexOf("\n");
      text = nl === -1 ? "" : text.slice(nl + 1);
    }
    const records: ParsedRoundLine[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let rec: unknown;
      try {
        rec = JSON.parse(line);
      } catch {
        continue; // torn/partial tail line (a live writer may be mid-append)
      }
      if (rec === null || typeof rec !== "object" || Array.isArray(rec)) continue;
      const ts = (rec as Record<string, unknown>).ts;
      if (typeof ts !== "string") continue; // ts-less lines are OTHER writers (e.g. pool-quality-judge)
      if (!Number.isFinite(Date.parse(ts))) continue;
      records.push({ rec: rec as Record<string, unknown>, ts });
    }
    return { state: "read", records, complete: start === 0 };
  } catch (e) {
    return { state: "unreadable", reason: (e as Error).message, records: [], complete: false };
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

interface CarrierActivity {
  name: string;
  state: "present" | "missing" | "unreadable";
  reason: string | null;
  latestAttempt: ParsedRoundLine | null;
  latestSuccess: ParsedRoundLine | null;
  successComplete: boolean;
}

/** One carrier's latest attempt and latest SUCCESSFUL round. The window doubles only while no success
 *  has been seen and the file has not been read from its start, so a healthy carrier costs one 64 KiB
 *  tail read while a long run of failed rounds is still searched honestly (bounded at 8 MiB). */
function readCarrierActivity(root: string, name: string): CarrierActivity {
  const file = path.join(root, ".quay", name);
  let st: fs.Stats;
  try {
    st = fs.statSync(file);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT"
      ? { name, state: "missing", reason: null, latestAttempt: null, latestSuccess: null, successComplete: false }
      : { name, state: "unreadable", reason: (e as Error).message, latestAttempt: null, latestSuccess: null, successComplete: false };
  }
  if (!st.isFile()) {
    return { name, state: "unreadable", reason: "path exists but is not a regular file", latestAttempt: null, latestSuccess: null, successComplete: false };
  }
  let window = TAIL_WINDOW_BYTES;
  for (;;) {
    const r = readTailRecords(file, window);
    if (r.state === "unreadable") {
      return { name, state: "unreadable", reason: r.reason ?? "unreadable", latestAttempt: null, latestSuccess: null, successComplete: false };
    }
    let latestAttempt: ParsedRoundLine | null = null;
    let latestSuccess: ParsedRoundLine | null = null;
    for (const row of r.records) {
      if (latestAttempt === null || Date.parse(row.ts) >= Date.parse(latestAttempt.ts)) latestAttempt = row;
      if (classifyRound(row.rec).outcome === "success" && (latestSuccess === null || Date.parse(row.ts) >= Date.parse(latestSuccess.ts))) latestSuccess = row;
    }
    if (latestSuccess !== null || r.complete || window >= TAIL_WINDOW_MAX_BYTES) {
      return { name, state: "present", reason: null, latestAttempt, latestSuccess, successComplete: r.complete };
    }
    window = Math.min(window * 2, TAIL_WINDOW_MAX_BYTES);
  }
}

function buildActivityReport(root: string, kind: DriverKind): ActivityReport {
  const carriers: CarrierActivity[] = DRIVER_KINDS[kind].carriers.map((n) => readCarrierActivity(root, n));
  const present = carriers.filter((c) => c.state === "present").map((c) => c.name);
  const missing = carriers.filter((c) => c.state === "missing").map((c) => c.name);
  const unreadable = carriers.filter((c) => c.state === "unreadable").map((c) => c.name);

  const toRef = (c: CarrierActivity, row: ParsedRoundLine): RoundRef => {
    const cls = classifyRound(row.rec);
    return { carrier: c.name, path: path.join(root, ".quay", c.name), ts: row.ts, outcome: cls.outcome, status: cls.status };
  };
  let attempt: { ref: RoundRef; ms: number } | null = null;
  let success: { ref: RoundRef; ms: number; complete: boolean } | null = null;
  for (const c of carriers) {
    if (c.state !== "present") continue;
    if (c.latestAttempt !== null) {
      const ms = Date.parse(c.latestAttempt.ts);
      if (attempt === null || ms > attempt.ms) attempt = { ref: toRef(c, c.latestAttempt), ms };
    }
    if (c.latestSuccess !== null) {
      const ms = Date.parse(c.latestSuccess.ts);
      if (success === null || ms > success.ms) success = { ref: toRef(c, c.latestSuccess), ms, complete: c.successComplete };
    }
  }

  if (present.length === 0) {
    return {
      state: unreadable.length > 0 ? "unreadable-carrier" : "no-carrier",
      reason: unreadable.length > 0 ? `no carrier could be read (unreadable: ${unreadable.join(", ")})` : `none of ${DRIVER_KINDS[kind].carriers.join(", ")} exists`,
      lastOutcome: unreadable.length > 0 ? "not-evaluated" : "none",
      carriers: { present, missing, unreadable },
      latestAttempt: null,
      latestSuccess: null,
      latestSuccessScan: unreadable.length > 0 ? "not-evaluated" : "not-found-in-scanned-window",
    };
  }
  if (attempt === null) {
    // A carrier exists and is readable, but its scanned tail holds no ts-bearing round record.
    return {
      state: "not-evaluated",
      reason: "carrier(s) readable but the scanned tail holds no round record with a parseable `ts`",
      lastOutcome: "not-evaluated",
      carriers: { present, missing, unreadable },
      latestAttempt: null,
      latestSuccess: null,
      latestSuccessScan: "not-evaluated",
    };
  }
  return {
    state: "observed",
    reason: null,
    lastOutcome: attempt.ref.outcome,
    carriers: { present, missing, unreadable },
    latestAttempt: attempt.ref,
    latestSuccess: success === null ? null : success.ref,
    latestSuccessScan: success === null ? "not-found-in-scanned-window" : "found",
  };
}

// ── drivers ──────────────────────────────────────────────────────────────────────────────────────
function buildDriverReport(root: string, kind: DriverKind, anchor: AnchorReport, snap: ReturnType<typeof readDeclarationSnapshot>): DriverReport {
  const declaration = kindDeclaration(root, kind, snap);
  const enabled: DriverReport["enabled"] =
    declaration === "declared" ? "enabled" : declaration === "stopped-explicitly" ? "stopped-explicitly" : declaration === "not-declared" ? "not-enabled" : "not-evaluated";
  const enabledReason =
    enabled === "enabled"
      ? null
      : enabled === "stopped-explicitly"
        ? "an explicit stop record exists in .quay/anchor-kind-stops.json"
        : enabled === "not-enabled"
          ? "not present in .quay/anchor-desired.json (and no explicit stop record)"
          : snap.desired === null
            ? "no readable .quay/anchor-desired.json — whether this kind is enabled cannot be read"
            : "the kind-stop record (.quay/anchor-kind-stops.json) is unreadable";

  const active: DriverReport["active"] = anchor.reportedKinds === null ? "not-evaluated" : anchor.reportedKinds.includes(kind) ? "active" : "inactive";

  const host = anchorHosts(root, kind);
  const st = statePaths(root, kind);
  const supRaw = readPidFile(st.supervisorPidFile);
  const supervisorPid = /^\d+$/.test(supRaw) ? Number(supRaw) : null;
  let alive: DriverReport["alive"];
  if (host.hosted && host.anchorPid !== null && pidAlive(host.anchorPid)) {
    alive = { state: "alive", host: "anchor", pid: host.anchorPid, reason: null };
  } else if (supervisorPid !== null) {
    alive = pidAlive(supervisorPid)
      ? { state: "alive", host: "supervisor", pid: supervisorPid, reason: null }
      : { state: "dead", host: "supervisor", pid: supervisorPid, reason: `supervisor pid ${supervisorPid} is not alive` };
  } else if (anchor.state === "alive") {
    alive = { state: "not-hosted", host: "anchor", pid: anchor.pid, reason: "anchor is alive but does not report this kind, and no per-kind supervisor carrier exists" };
  } else if (anchor.state === "dead") {
    alive = { state: "dead", host: "anchor", pid: anchor.pid, reason: "the anchor process is not alive and no per-kind supervisor carrier exists" };
  } else {
    alive = { state: "not-evaluated", host: null, pid: null, reason: `no live host reading available (anchor state: ${anchor.state})` };
  }

  return { kind, enabled, enabledReason, active, alive, activity: buildActivityReport(root, kind) };
}

// ── routines ────────────────────────────────────────────────────────────────────────────────────
/** THREE-state read of the durable last-run table. readLastRunMap() is still the ONE normaliser for
 *  the map itself; this wrapper only answers "was there a table at all, and could it be read?", so
 *  an unreadable table is `not-evaluated` instead of "never ran ⇒ due" (hard rule 3b). */
function readLastRunState(file: string): { state: RoutineReport["lastRun"]["state"]; map: Record<string, number> } {
  const text = readTextStrict(file);
  if (text.state === "missing") return { state: "missing", map: {} };
  if (text.state === "unreadable") return { state: "unreadable", map: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.text);
  } catch {
    return { state: "malformed", map: {} };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return { state: "malformed", map: {} };
  return { state: "read", map: readLastRunMap(file) };
}

function probeInstalled(name: string, pluginRoot: string): Pick<RoutineReport, "installed" | "installedReason"> {
  try {
    readProbeSpec(name, pluginRoot);
    return { installed: "installed", installedReason: null };
  } catch (e) {
    const message = (e as Error).message;
    // readProbeSpec is the ONE spec loader; its "not found at" branch is the not-installed state and
    // every other failure (malformed YAML / missing instrument / unreadable) is not-evaluated.
    return { installed: /probe spec not found at/.test(message) ? "not-installed" : "not-evaluated", installedReason: message };
  }
}

function buildEffectiveRoutine(
  decl: RoutineDecl,
  declarationSource: RoutineReport["declarationSource"],
  ctx: { lastRunState: ReturnType<typeof readLastRunState>; lastRunPath: string; pluginRoot: string; nowMs: number },
): RoutineReport {
  const schedule = parseTrigger(decl.trigger);
  const installed = decl.probe === null ? { installed: "not-evaluated" as const, installedReason: "no 'probe:' — legacy 'dispatch:' form has no probe spec" } : probeInstalled(decl.probe, ctx.pluginRoot);
  const rawLast = ctx.lastRunState.state === "read" ? ctx.lastRunState.map[decl.name] : undefined;
  const lastRunMs = typeof rawLast === "number" && Number.isFinite(rawLast) && rawLast > 0 ? rawLast : null;
  const base = {
    name: decl.name,
    trigger: decl.trigger,
    probe: decl.probe,
    dispatch: decl.dispatch,
    declarationSource,
    owner: decl.probe !== null ? PROBE_TRACK_OWNER : null,
    installed: installed.installed,
    installedReason: installed.installedReason,
    intervalMinutes: intervalMinutesOf(schedule),
    lastRun: {
      ts: lastRunMs === null ? null : new Date(lastRunMs).toISOString(),
      source: ctx.lastRunPath,
      state: ctx.lastRunState.state,
    },
  };
  if (decl.probe === null) {
    return { ...base, effective: "not-effective", triggerState: "not-evaluated", reason: "legacy 'dispatch:' routine — the probe track does not host it" };
  }
  if (schedule.kind !== "interval") {
    // TWO-LAYER cannot evaluate every(N)/on(<event>) triggers at all. This is its OWN value, not
    // "not due yet": `not-due` says the window was checked and has not elapsed.
    return { ...base, effective: "never-trigger", triggerState: "never-trigger", reason: `trigger kind '${schedule.kind}' is not a two-layer quantity (only 'interval:<N>m' can fire)` };
  }
  if (ctx.lastRunState.state === "unreadable") {
    return { ...base, effective: "effective", triggerState: "not-evaluated", reason: `${ROUTINE_LAST_RUN_REL} is unreadable — the durable window cannot be evaluated (⛔ not treated as 'never ran ⇒ due')` };
  }
  if (ctx.lastRunState.state === "malformed") {
    return { ...base, effective: "effective", triggerState: "not-evaluated", reason: `${ROUTINE_LAST_RUN_REL} is not a JSON object — the durable window cannot be evaluated` };
  }
  const due = isDue(schedule, { now: ctx.nowMs, lastRun: lastRunMs ?? undefined });
  return { ...base, effective: "effective", triggerState: due ? "due" : "not-due", reason: null };
}

function buildRoutineSection(root: string, layout: WorkspaceReport["layout"], opts: Required<Pick<BuildOptions, "nowMs" | "pluginRoot">>): RoutineSection {
  const lastRunPath = path.join(root, ROUTINE_LAST_RUN_REL);
  const lastRunState = readLastRunState(lastRunPath);
  const ctx = { lastRunState, lastRunPath, pluginRoot: opts.pluginRoot, nowMs: opts.nowMs };

  let decls: RoutineDecl[] | null = null;
  let reason: string | null = null;
  if (layout.source === "unified-config") {
    try {
      decls = readRoutinesConfig(root);
    } catch (e) {
      reason = (e as Error).message;
    }
  } else {
    // Legacy branch-B workspace: the unified reader returns [] when config.yml is absent by design,
    // so the legacy loop.yml has to be read through its own reader (loop-params.readLoopParams).
    // `require` keeps that Core module out of the STATIC import graph of a kernel that only ever
    // ships plugin/ — and it resolves relative to THIS file, so it works in a source checkout.
    try {
      const mod = requireFromHere("../../packages/quay/src/loop-params.ts") as { readLoopParams: (root: string) => unknown };
      const params = mod.readLoopParams(root) as { routines?: unknown };
      const raw = Array.isArray(params.routines) ? params.routines : [];
      const parsed: RoutineDecl[] = [];
      for (const r of raw as Record<string, unknown>[]) {
        const name = typeof r.name === "string" ? r.name.trim() : "";
        const trigger = typeof r.trigger === "string" ? r.trigger.trim() : "";
        if (name === "" || trigger === "") continue;
        parsed.push({
          name,
          trigger,
          probe: typeof r.probe === "string" && r.probe.trim() !== "" ? r.probe.trim() : null,
          dispatch: typeof r.dispatch === "string" && r.dispatch.trim() !== "" ? r.dispatch.trim() : null,
        });
      }
      decls = parsed;
    } catch (e) {
      reason = (e as Error).message;
    }
  }
  if (decls === null) {
    return { state: "not-evaluated", reason, configPath: layout.configPath, entries: [] };
  }

  const declared = new Set(decls.map((d) => d.name));
  const { probes, skipped } = selectProbeRoutines(decls);
  const probeNames = new Set(probes.map((d) => d.name));
  const skipReason = new Map(skipped.map((s) => [s.name, s.reason]));
  const entries: RoutineReport[] = [];
  for (const d of decls) {
    const entry = buildEffectiveRoutine(d, "loop.routines", ctx);
    if (!probeNames.has(d.name) && skipReason.has(d.name)) {
      // The driver's own rejection reason (selectProbeRoutines) is the authoritative "why this
      // declared routine is not effective"; keep it rather than a re-phrased equivalent.
      entry.reason = skipReason.get(d.name) ?? entry.reason;
      entry.effective = d.probe === null ? "not-effective" : "never-trigger";
      if (d.probe === null) entry.triggerState = "not-evaluated";
    }
    entries.push(entry);
  }
  // The driver's DEFAULT assembly is part of the EFFECTIVE routine set whenever the workspace did not
  // declare that name (quality-gate-driver.buildDefaultProbeRoutines). Reporting it is what makes
  // "declared but rejected ⇒ the default silently took over" visible.
  for (const d of DEFAULT_PROBE_ROUTINE_DECLS) {
    if (declared.has(d.name)) continue;
    entries.push(buildEffectiveRoutine(d as RoutineDecl, "default-assembly", ctx));
  }
  return { state: "read", reason: null, configPath: layout.configPath, entries };
}

// `require` anchored to THIS file: the legacy-only Core reader is loaded on demand and resolved
// relative to the kernel, never relative to the (arbitrary) workspace root.
const requireFromHere = createRequire(import.meta.url);

// ── workspace / top-level report ────────────────────────────────────────────────────────────────
export function buildWorkspaceReport(root: string, opts: BuildOptions = {}): WorkspaceReport {
  const absRoot = path.resolve(root);
  const layout = workspaceLayout(absRoot);
  if (layout === null) throw new Error(`not a Quay workspace (neither .quay/config.yml nor .quay/loop.yml): ${absRoot}`);
  const resolved = {
    nowMs: opts.nowMs ?? Date.now(),
    pluginRoot: opts.pluginRoot ?? resolveProbeSpecRoot(),
  };
  const anchor = buildAnchorReport(absRoot);
  const snap = readDeclarationSnapshot(absRoot);
  const drivers = KNOWN_KINDS.map((kind) => buildDriverReport(absRoot, kind, anchor, snap));
  const hostPid = anchor.state === "alive" ? anchor.pid : null;
  const loadedVersion = loadedVersionReading(absRoot, hostPid, opts.homeDir !== undefined ? { homeDir: opts.homeDir } : {});
  return {
    schema: SCHEMA,
    root: absRoot,
    layout,
    anchor,
    drivers,
    routines: buildRoutineSection(absRoot, layout, resolved),
    loadedVersion,
  };
}

export function buildReconciliationReport(
  roots: string[],
  opts: BuildOptions & { mode?: "selected" | "discover"; rootArg?: string } = {},
): ReconciliationReport {
  const sorted = [...roots].map((r) => path.resolve(r)).sort();
  return {
    schema: SCHEMA,
    mode: opts.mode ?? "selected",
    root: path.resolve(opts.rootArg ?? sorted[0] ?? process.cwd()),
    workspaces: sorted.map((r) => buildWorkspaceReport(r, opts)),
  };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────
const USAGE = `usage: workspace-driver-reconciliation.ts --root <workspace-or-parent> [--discover] [--json] [--now <epoch-ms>] [--plugin-root <dir>] [--max-depth <n>]

Read-only reconciliation of Quay workspace driver DEPLOYMENT against OBSERVED activity.

Root selection:
  --root <dir>            REQUIRED. Either ONE Quay workspace (a dir whose .quay/ holds config.yml
                          or loop.yml) or, with --discover, a PARENT directory to scan recursively.
  --discover              Discover nested workspaces under --root (sorted, absolute; symlinks are
                          never followed). Without it, --root must itself be a valid workspace.
  --max-depth <n>         Discovery recursion depth (default 8).

Output:
  --json                  Machine output: one deterministic JSON document. Every absent/unreadable
                          input keeps its own state (no-anchor / unreadable / malformed / not-enabled /
                          not-installed / never-trigger / failed / no-carrier / unreadable-carrier /
                          not-evaluated). Repeated runs over unchanged fixtures are byte-identical.
  (default)               Human-readable rendering of the same values.

Other:
  --now <epoch-ms>        Clock for the routine due/not-due window (default: current time). The value
                          itself is never printed.
  --plugin-root <dir>     Plugin root carrying probes/<name>.md (default: this kernel's plugin root).
  -h, --help              This help.

READ-ONLY: this command never starts/stops a driver, signals a process, writes to a workspace, or
mutates a carrier. Exit codes: 0 = report produced; 2 = usage/selection error.
`;

export function renderText(report: ReconciliationReport): string {
  const lines: string[] = [`${report.schema} (${report.mode}) root=${report.root}`];
  for (const ws of report.workspaces) {
    lines.push("");
    lines.push(`workspace ${ws.root} [${ws.layout.source}]`);
    lines.push(`  anchor: ${ws.anchor.state}${ws.anchor.pid !== null ? ` pid=${ws.anchor.pid}` : ""}${ws.anchor.reportedKinds !== null ? ` kinds=${ws.anchor.reportedKinds.join(",") || "<none>"}` : ""}${ws.anchor.reason ? ` — ${ws.anchor.reason}` : ""}`);
    lines.push(`  loaded-version: state=${ws.loadedVersion.state} loaded=${ws.loadedVersion.loaded ?? "<null>"} source=${ws.loadedVersion.loadedKernelSource ?? "<null>"} kernel=${ws.loadedVersion.loadedKernel ?? "<null>"}${ws.loadedVersion.reason ? ` — ${ws.loadedVersion.reason}` : ""}`);
    for (const d of ws.drivers) {
      const act = d.activity;
      const attempt = act.latestAttempt ? `${act.latestAttempt.ts} ${act.latestAttempt.outcome}/${act.latestAttempt.status} @${act.latestAttempt.carrier}` : "<none>";
      const success = act.latestSuccess ? `${act.latestSuccess.ts} ${act.latestSuccess.outcome}/${act.latestSuccess.status} @${act.latestSuccess.carrier}` : `<${act.latestSuccessScan}>`;
      lines.push(`  driver ${d.kind}: enabled=${d.enabled} active=${d.active} alive=${d.alive.state}${d.alive.pid !== null ? `(pid ${d.alive.pid})` : ""} activity=${act.state} lastOutcome=${act.lastOutcome} attempt=${attempt} lastSuccess=${success}`);
    }
    lines.push(`  routines: ${ws.routines.state}${ws.routines.reason ? ` — ${ws.routines.reason}` : ""}`);
    for (const r of ws.routines.entries) {
      lines.push(`    ${r.name} (${r.trigger}) src=${r.declarationSource} owner=${r.owner ?? "<none>"} installed=${r.installed} effective=${r.effective} trigger=${r.triggerState} lastRun=${r.lastRun.ts ?? "<none>"}${r.reason ? ` — ${r.reason}` : ""}`);
    }
  }
  return lines.join("\n");
}

export async function main(argv: string[] = process.argv): Promise<number> {
  const parsed = parseArgs(argv, {
    help: "return",
    unknown: "reject",
    errors: "return",
    minArgs: 0,
    usage: "",
    flags: {
      root: { type: "string" },
      discover: { type: "boolean" },
      json: { type: "boolean" },
      now: { type: "string" },
      "plugin-root": { type: "string" },
      "max-depth": { type: "string" },
    },
  });
  if (parsed.help === true) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (parsed.error) {
    process.stderr.write(`${parsed.error}\n${USAGE}`);
    return 2;
  }
  if (parsed.args.length > 0) {
    process.stderr.write(`unexpected positional argument(s): ${parsed.args.join(" ")}\n${USAGE}`);
    return 2;
  }
  const rootArg = typeof parsed.flags.root === "string" ? parsed.flags.root : "";
  if (rootArg.trim() === "") {
    process.stderr.write(`--root is required\n${USAGE}`);
    return 2;
  }
  const root = path.resolve(rootArg);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(root);
  } catch (e) {
    process.stderr.write(`--root does not exist or cannot be read: ${root} (${(e as Error).message})\n`);
    return 2;
  }
  if (!stat.isDirectory()) {
    process.stderr.write(`--root must be a directory: ${root}\n`);
    return 2;
  }
  let nowMs: number | undefined;
  if (typeof parsed.flags.now === "string") {
    nowMs = Number(parsed.flags.now);
    if (!Number.isFinite(nowMs)) {
      process.stderr.write(`--now is not a finite epoch-ms number: ${parsed.flags.now}\n`);
      return 2;
    }
  }
  let maxDepth: number | undefined;
  if (typeof parsed.flags["max-depth"] === "string") {
    maxDepth = Number(parsed.flags["max-depth"]);
    if (!Number.isInteger(maxDepth) || maxDepth < 0) {
      process.stderr.write(`--max-depth must be a non-negative integer: ${parsed.flags["max-depth"]}\n`);
      return 2;
    }
  }
  const discover = parsed.flags.discover === true;
  let roots: string[];
  if (discover) {
    roots = discoverWorkspaceRoots(root, { maxDepth });
  } else {
    if (workspaceLayout(root) === null) {
      process.stderr.write(`--root is not a Quay workspace (no .quay/config.yml or .quay/loop.yml): ${root}\n`);
      return 2;
    }
    roots = [root];
  }
  const opts: BuildOptions & { mode: "selected" | "discover"; rootArg: string } = {
    mode: discover ? "discover" : "selected",
    rootArg: root,
    ...(nowMs !== undefined ? { nowMs } : {}),
    ...(typeof parsed.flags["plugin-root"] === "string" ? { pluginRoot: parsed.flags["plugin-root"] } : {}),
  };
  const report = buildReconciliationReport(roots, opts);
  // ⛔ process.exitCode (never process.exit): a pending stdout write to a PIPE must be flushed.
  process.stdout.write(parsed.flags.json === true ? `${JSON.stringify(report, null, 2)}\n` : `${renderText(report)}\n`);
  return 0;
}

if (isDirectEntry(import.meta, process.argv[1], "workspace-driver-reconciliation")) {
  process.exitCode = await main();
}
