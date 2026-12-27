// routine-driver-consistency.ts — READ-ONLY cross-workspace checker: for every Quay workspace in a
// phase-1 workspace-driver reconciliation record, does each configured routine actually have an
// execution surface (an enabled, active DRIVER KIND that owns it), and can its trigger kind fire in
// that workspace's CURRENT OPERATING MODE?
//
// THE QUESTION THIS MAKES ASKABLE (gap-routine-driver-consistency):
//   "A routine is declared in .quay/config.yml. WHO would run it, and CAN its trigger ever fire
//    here?" The phase-1 record (`workspace-driver-reconciliation.ts`, tasks/
//    gap-workspace-driver-deployment-reconciliation) already answers, per workspace, what is
//    declared / enabled / active / alive and what the routine's effective schedule + trigger state
//    are. This checker CONSUMES that record — it does not re-read anchors, re-derive schedules or
//    re-implement the trigger grammar — and crosses the two axes that record deliberately keeps
//    apart:
//
//     · EXECUTION SURFACE — the routine's owner (the phase-1 `owner`, i.e. the driver that hosts the
//       probe track) resolved against the driver-kind registry, then against the record's own
//       enabled/active/alive readings for that kind. Values: available / declared-not-active /
//       disabled / absent / not-evaluated.
//     · TRIGGER COMPATIBILITY — whether the trigger KIND can fire in this workspace's operating
//       mode (two-layer ⇒ only `interval:<N>m`; the loop-driver ⇒ every(N) / interval / on(event)),
//       and, when it can, whether it is DUE according to the record's own `triggerState`.
//       Values: supported-and-due / supported-but-not-due / unsupported-in-mode / not-evaluated.
//
//   ⛔ THE TWO AXES ARE NEVER FOLDED INTO ONE VERDICT. A routine whose owner driver is disabled can
//   still be `supported-and-due` on the trigger axis, and a routine with a live driver can still be
//   `unsupported-in-mode`. Conflating them is exactly the "looks fine" failure mode this file exists
//   to remove.
//
// ⛔ AN ENUMERATED, NON-BOOLEAN VOCABULARY, with `not-evaluated` as a first-class value (hard rule
// 3/3b). An unknown or unreadable input is NEVER rendered as a supported/due/available reading:
//   · a routine with no owner (`owner: null` — the legacy `dispatch:` form) has no execution surface
//     to read ⇒ not-evaluated, never "absent" (absent would claim the driver KIND does not exist);
//   · an owner naming no registered driver kind ⇒ absent (that IS a positive reading);
//   · the record's own `enabled: "not-evaluated"` ⇒ the surface is not-evaluated, never "disabled";
//   · a workspace whose record does not settle the operating mode ⇒ every routine's trigger axis is
//     not-evaluated, never supported;
//   · a malformed/missing reconciliation document ⇒ the whole source is not-evaluated (exit 3).
//
// ⛔ DELIBERATELY NOT THE SAME CHECK AS architecture-analysis-schedule-check.ts
// (tasks/gap-architecture-analysis-effective-schedule-contract). That checker judges ONE routine in
// ONE workspace against four surfaces that each carry a cadence opinion. This one judges EVERY
// configured routine across EVERY workspace in a phase-1 record, against two axes the single-routine
// checker does not model at all: whether an ENABLED/ACTIVE owner driver kind exists, and whether the
// trigger kind can fire in the workspace's operating mode. Neither re-implements the other, and
// neither re-derives what the phase-1 record already read.
//
// ⛔ READ-ONLY, BY CONSTRUCTION (verified mechanically in
// plugin/test/routine-driver-consistency.test.mjs): this module imports NO child_process, never calls
// process.kill, and never opens anything for writing. It starts/stops no driver and writes no carrier.
// The only filesystem calls are reads (readFileSync / statSync).
//
// Determinism: the output carries NO wall-clock value. Workspaces keep the record's order (phase-1
// sorts them), routine entries keep the record's order, and every summary count is keyed by a fixed
// enum ⇒ repeated runs over an unchanged record are byte-identical.
//
// Usage:
//   node --experimental-strip-types plugin/scripts/routine-driver-consistency.ts \
//     --reconciliation-report <record.json> [--workspace-root <dir>] [--json]
//   node --experimental-strip-types plugin/scripts/routine-driver-consistency.ts \
//     --workspace-root <workspace-or-parent> [--json]
//   Exit: 0 = every routine classified and no configured routine's owner driver is absent/disabled;
//         1 = a configured routine's owner driver is absent or disabled (a named finding);
//         2 = usage/selection error;
//         3 = NOT-EVALUATED (the record could not be read/validated, or some input could not be
//             evaluated). ⛔ 3 is never folded into 0 — "could not look" must not read as "clean".

import fs from "node:fs";
import path from "node:path";
import { isDirectEntry, parseArgs } from "./gate-script-base.ts";
// The ONE "plain record" narrowing (kernel leaf, finding `asrecord-pair`, routine `semantic-dedup-scan`).
// `isRecord` is the local reading name; the BODY exists once, in the leaf.
import { isPlainRecord as isRecord } from "../../packages/quay/src/kernel/plain-record.ts";
import { parseTrigger } from "./routine-scheduler.ts";
import { DRIVER_KINDS, KNOWN_KINDS, type DriverKind } from "./driver-kinds.ts";
import {
  SCHEMA as RECONCILIATION_SCHEMA,
  buildReconciliationReport,
  discoverWorkspaceRoots,
  workspaceLayout,
  type ReconciliationReport,
} from "./workspace-driver-reconciliation.ts";

export const SCHEMA = "quay-routine-driver-consistency/v1";

// ── vocabulary (enumerated — every value is its own fact, 硬规则 3) ──────────────────────────────
export type OperatingMode = "two-layer" | "loop-driver" | "not-evaluated";
export type ExecutionSurfaceState = "available" | "declared-not-active" | "disabled" | "absent" | "not-evaluated";
export type TriggerSupport = "supported" | "unsupported" | "not-evaluated";
export type TriggerDue = "due" | "not-due" | "not-evaluated";
export type TriggerClassification = "supported-and-due" | "supported-but-not-due" | "unsupported-in-mode" | "not-evaluated";
export type OwnerFlag = "owner-driver-disabled" | "owner-driver-absent" | null;
export type TriggerKind = "interval" | "every" | "on" | "invalid" | "not-evaluated";

export interface OperatingModeReading {
  mode: OperatingMode;
  reason: string;
  /** The record fields the mode was derived from — enumerated so the reading is takeable-false. */
  evidence: string[];
}

export interface ExecutionSurface {
  /** The phase-1 `owner` string, verbatim (null = the routine carries no owner). */
  owner: string | null;
  /** The driver kind that owns the probe track, resolved from DRIVER_KINDS (null = no such kind). */
  ownerKind: DriverKind | null;
  /** The registered driver script for `ownerKind` (`null` when the kind is unresolved). */
  ownerDriver: string | null;
  state: ExecutionSurfaceState;
  /** The record's own per-kind readings, passed through verbatim (`not-reported` when the record has
   *  no driver entry for `ownerKind`). ⛔ never coerced to "inactive"/"not-enabled". */
  enabled: string;
  active: string;
  alive: string;
  reason: string | null;
}

export interface RoutineConsistency {
  /** Stable position in the record's routine list (0-based). */
  index: number;
  name: string;
  trigger: string;
  triggerKind: TriggerKind;
  /** True when the workspace itself declared the routine (`loop.routines`); false = driver default. */
  configured: boolean;
  declarationSource: string;
  installed: string;
  executionSurface: ExecutionSurface;
  triggerSupport: TriggerSupport;
  due: TriggerDue;
  classification: TriggerClassification;
  /** A CONFIGURED routine whose owner driver is absent/disabled — the defect this checker flags. */
  flag: OwnerFlag;
  reason: string | null;
}

export interface WorkspaceConsistency {
  root: string;
  /** "evaluated" = the record is structurally usable; "not-evaluated" = it is not (reason below). */
  record: "evaluated" | "not-evaluated";
  recordReason: string | null;
  operatingMode: OperatingModeReading;
  routineSection: { state: string; reason: string | null; entryCount: number };
  routines: RoutineConsistency[];
}

export interface SourceReading {
  kind: "reconciliation-report-file" | "phase-1-api" | "none";
  path: string | null;
  state: "read" | "not-evaluated";
  reason: string | null;
  reconciliationSchema: string | null;
}

export interface FlaggedRoutine {
  workspace: string;
  routine: string;
  reason: string;
}

export interface ConsistencySummary {
  workspaces: number;
  evaluatedWorkspaces: number;
  notEvaluatedWorkspaces: number;
  routines: number;
  configuredRoutines: number;
  byOperatingMode: Record<OperatingMode, number>;
  byExecutionSurface: Record<ExecutionSurfaceState, number>;
  byTriggerClassification: Record<TriggerClassification, number>;
  /** Routine sections the record could not read (a workspace whose configured set is unknown). */
  routineSectionsNotEvaluated: number;
  flagged: FlaggedRoutine[];
}

export interface ConsistencyReport {
  schema: typeof SCHEMA;
  source: SourceReading;
  /** The directory the record is expected to describe (null when the flag was not given). */
  workspaceRoot: string | null;
  mode: "selected" | "discover" | "not-evaluated";
  root: string;
  workspaces: WorkspaceConsistency[];
  summary: ConsistencySummary;
}

export interface BuildOptions {
  /** The `--workspace-root` value (null/absent = no containment check). */
  workspaceRoot?: string | null;
  /** Provenance of the consumed record (defaults to "phase-1-api"). */
  source?: SourceReading;
}

// ── small structural helpers ─────────────────────────────────────────────────────────────────────
type UnknownRecord = Record<string, unknown>;
function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}
function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

/** True when `target` is `root` itself or lies under it (both resolved absolute paths). */
export function isWithin(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

// ── driver-kind resolution (data-driven from the registry — ⛔ no hardcoded owner→kind map) ──────
/** Resolve a phase-1 routine OWNER (e.g. "quality-gate-driver") to its DriverKind by matching the
 *  registry's own `driver` field. The registry is the single source: adding a kind needs no edit
 *  here. Returns null when no registered kind names that driver (a positive "absent" reading). */
export function resolveOwnerKind(owner: string | null): DriverKind | null {
  if (owner === null || owner.trim() === "") return null;
  const wanted = owner.trim().replace(/\.ts$/, "");
  for (const kind of KNOWN_KINDS) {
    if (DRIVER_KINDS[kind].driver.replace(/\.ts$/, "") === wanted) return kind;
  }
  return null;
}

// ── phase-1 record validation ────────────────────────────────────────────────────────────────────
interface ValidatedDriver {
  kind: string;
  enabled: string;
  active: string;
  alive: string;
  activityState: string;
}

interface ValidatedRoutineEntry {
  name: string;
  trigger: string;
  owner: string | null;
  declarationSource: string;
  triggerState: string;
  installed: string;
  /** Set when the entry itself is structurally unusable; the routine is then not-evaluated. */
  error: string | null;
}

interface ValidatedWorkspace {
  root: string;
  anchorState: string;
  drivers: ValidatedDriver[];
  routineSectionState: string;
  routineSectionReason: string | null;
  entries: ValidatedRoutineEntry[];
  error: string | null;
}

const MODES = ["two-layer", "loop-driver", "not-evaluated"] as const;
const SURFACES = ["available", "declared-not-active", "disabled", "absent", "not-evaluated"] as const;
const CLASSIFICATIONS = ["supported-and-due", "supported-but-not-due", "unsupported-in-mode", "not-evaluated"] as const;
const TRIGGER_STATES = ["due", "not-due", "never-trigger", "not-evaluated"] as const;

/** Validate ONE workspace record from a phase-1 document. A structurally unusable record keeps its
 *  own value (`error`) instead of being dropped or silently coerced (hard rule 3). */
export function validateWorkspaceRecord(raw: unknown, index: number): ValidatedWorkspace {
  if (!isRecord(raw)) {
    return {
      root: `<unnamed workspace record #${index}>`,
      anchorState: "not-evaluated",
      drivers: [],
      routineSectionState: "not-evaluated",
      routineSectionReason: "the workspace record is not an object",
      entries: [],
      error: "the workspace record is not an object",
    };
  }
  const errors: string[] = [];
  const root = str(raw.root);
  if (root === null || root.trim() === "") errors.push("`root` is missing or not a string");

  const anchor = isRecord(raw.anchor) ? str(raw.anchor.state) : null;
  if (anchor === null) errors.push("`anchor.state` is missing or not a string");

  const driversRaw = Array.isArray(raw.drivers) ? raw.drivers : null;
  if (driversRaw === null) errors.push("`drivers` is missing or not an array");
  const drivers: ValidatedDriver[] = [];
  for (const d of driversRaw ?? []) {
    if (!isRecord(d) || typeof d.kind !== "string") continue; // an unnamed driver cannot be matched
    const alive = isRecord(d.alive) ? str(d.alive.state) : null;
    const activity = isRecord(d.activity) ? str(d.activity.state) : null;
    drivers.push({
      kind: d.kind,
      enabled: str(d.enabled) ?? "not-evaluated",
      active: str(d.active) ?? "not-evaluated",
      alive: alive ?? "not-evaluated",
      activityState: activity ?? "not-evaluated",
    });
  }

  const routinesObj = isRecord(raw.routines) ? raw.routines : null;
  if (routinesObj === null) errors.push("`routines` is missing or not an object");
  const routineSectionState = routinesObj === null ? "not-evaluated" : (str(routinesObj.state) ?? "not-evaluated");
  const routineSectionReason = routinesObj === null ? "`routines` is missing or not an object" : str(routinesObj.reason);
  const entriesRaw = routinesObj !== null && Array.isArray(routinesObj.entries) ? routinesObj.entries : null;
  if (routinesObj !== null && entriesRaw === null && routineSectionState !== "not-evaluated") {
    errors.push("`routines.entries` is missing or not an array");
  }
  const entries: ValidatedRoutineEntry[] = [];
  for (const e of entriesRaw ?? []) {
    if (!isRecord(e)) {
      entries.push({
        name: `<unnamed routine entry>`,
        trigger: "",
        owner: null,
        declarationSource: "not-evaluated",
        triggerState: "not-evaluated",
        installed: "not-evaluated",
        error: "the routine entry is not an object",
      });
      continue;
    }
    const name = str(e.name);
    const trigger = str(e.trigger);
    const owner = typeof e.owner === "string" ? e.owner : null;
    const declarationSource = str(e.declarationSource) ?? "not-evaluated";
    const triggerState = oneOf(e.triggerState, TRIGGER_STATES) ?? "not-evaluated";
    const installed = str(e.installed) ?? "not-evaluated";
    const entryErrors: string[] = [];
    if (name === null || name.trim() === "") entryErrors.push("`name` is missing or not a string");
    if (trigger === null || trigger.trim() === "") entryErrors.push("`trigger` is missing or not a string");
    entries.push({
      name: name ?? `<unnamed routine entry>`,
      trigger: trigger ?? "",
      owner,
      declarationSource,
      triggerState,
      installed,
      error: entryErrors.length > 0 ? entryErrors.join("; ") : null,
    });
  }

  return {
    root: root ?? `<unnamed workspace record #${index}>`,
    anchorState: anchor ?? "not-evaluated",
    drivers,
    routineSectionState,
    routineSectionReason,
    entries,
    error: errors.length > 0 ? errors.join("; ") : null,
  };
}

// ── operating mode (derived from the record's own readings — ⛔ never from absence alone) ────────
/** What executor drives this workspace's routines?
 *
 *  `two-layer`     — POSITIVE driver-runtime evidence in the record: an anchor that was started, a
 *                    readable desired-kind declaration, an active/inactive readback, or an observed
 *                    round carrier. Only `interval:<N>m` triggers can fire in this mode.
 *  `loop-driver`   — POSITIVE evidence that the driver runtime is NOT the executor: the desired-kind
 *                    carrier was READ and declares no kinds, no anchor was ever started, and no round
 *                    carrier exists. The generic loop-driver skill's iteration/event scheduler is
 *                    what would drive routines here (every(N) / interval / on(event) are all
 *                    expressible; the record carries no iteration/event state, so due-ness cannot be
 *                    computed from it).
 *  `not-evaluated` — neither reading is available (e.g. no desired-kind carrier at all, or an
 *                    unreadable/malformed anchor). ⛔ absence of evidence is never "loop-driver". */
export function deriveOperatingMode(ws: ValidatedWorkspace): OperatingModeReading {
  if (ws.error !== null) {
    return { mode: "not-evaluated", reason: `the workspace record is structurally unusable: ${ws.error}`, evidence: ["record.error"] };
  }
  const evidence: string[] = [];
  if (ws.anchorState === "alive" || ws.anchorState === "dead") evidence.push(`anchor.state=${ws.anchorState}`);
  for (const d of ws.drivers) {
    if (d.enabled === "enabled" || d.enabled === "stopped-explicitly") evidence.push(`driver.${d.kind}.enabled=${d.enabled}`);
    if (d.active === "active" || d.active === "inactive") evidence.push(`driver.${d.kind}.active=${d.active}`);
    if (d.activityState === "observed" || d.activityState === "unreadable-carrier") evidence.push(`driver.${d.kind}.activity=${d.activityState}`);
  }
  if (evidence.length > 0) {
    return { mode: "two-layer", reason: "the record carries two-layer driver-runtime evidence", evidence };
  }

  // No driver-runtime evidence. `loop-driver` needs a POSITIVE "the runtime is not deployed" reading:
  // a READABLE desired-kind carrier that declares no kinds, no anchor, no round carrier.
  const anyDrivers = ws.drivers.length > 0;
  const desiredReadable = anyDrivers && ws.drivers.every((d) => d.enabled !== "not-evaluated");
  const noKindsEnabled = anyDrivers && ws.drivers.every((d) => d.enabled === "not-enabled");
  const noRounds = anyDrivers && ws.drivers.every((d) => d.activityState === "no-carrier");
  if (ws.anchorState === "no-anchor" && desiredReadable && noKindsEnabled && noRounds) {
    return {
      mode: "loop-driver",
      reason:
        "the desired-kind carrier was READ and declares no kinds, no anchor was ever started, and no round carrier exists — the two-layer driver runtime is not the executor here",
      evidence: ["anchor.state=no-anchor", `drivers.enabled=not-enabled(${ws.drivers.length})`, "drivers.activity=no-carrier"],
    };
  }

  const why: string[] = [];
  if (ws.anchorState !== "no-anchor") why.push(`anchor.state=${ws.anchorState}`);
  for (const d of ws.drivers) {
    if (d.enabled === "not-evaluated") why.push(`driver.${d.kind}.enabled=not-evaluated`);
  }
  if (!anyDrivers) why.push("drivers=<none reported>");
  return {
    mode: "not-evaluated",
    reason: `the record does not settle which executor drives these routines: ${why.length > 0 ? why.join(", ") : "no driver-runtime evidence and no readable desired-kind declaration"}`,
    evidence: why.length > 0 ? why : ["record has no mode-settling reading"],
  };
}

// ── execution surface ────────────────────────────────────────────────────────────────────────────
export function evaluateExecutionSurface(entry: ValidatedRoutineEntry, ws: ValidatedWorkspace): ExecutionSurface {
  const owner = entry.owner;
  if (entry.error !== null) {
    return {
      owner,
      ownerKind: null,
      ownerDriver: null,
      state: "not-evaluated",
      enabled: "not-reported",
      active: "not-reported",
      alive: "not-reported",
      reason: `the routine entry is structurally unusable: ${entry.error}`,
    };
  }
  if (owner === null || owner.trim() === "") {
    // The legacy `dispatch:` form carries no probe-track owner. That is an ABSENCE OF A READING, not
    // a reading of absence — `absent` would claim the owner driver kind does not exist.
    return {
      owner,
      ownerKind: null,
      ownerDriver: null,
      state: "not-evaluated",
      enabled: "not-reported",
      active: "not-reported",
      alive: "not-reported",
      reason: "the routine carries no owner — its execution surface cannot be resolved from this record (legacy 'dispatch:' form)",
    };
  }
  const kind = resolveOwnerKind(owner);
  if (kind === null) {
    return {
      owner,
      ownerKind: null,
      ownerDriver: null,
      state: "absent",
      enabled: "not-reported",
      active: "not-reported",
      alive: "not-reported",
      reason: `owner '${owner}' names no registered driver kind (registry: ${KNOWN_KINDS.join(", ")})`,
    };
  }
  const driver = ws.drivers.find((d) => d.kind === kind);
  if (driver === undefined) {
    return {
      owner,
      ownerKind: kind,
      ownerDriver: DRIVER_KINDS[kind].driver,
      state: "not-evaluated",
      enabled: "not-reported",
      active: "not-reported",
      alive: "not-reported",
      reason: `the record carries no driver entry for the owner kind '${kind}'`,
    };
  }
  const base = {
    owner,
    ownerKind: kind,
    ownerDriver: DRIVER_KINDS[kind].driver,
    enabled: driver.enabled,
    active: driver.active,
    alive: driver.alive,
  };
  if (driver.enabled === "stopped-explicitly") {
    return { ...base, state: "disabled", reason: `the owner driver kind '${kind}' has an explicit stop record` };
  }
  if (driver.enabled === "not-enabled") {
    return { ...base, state: "disabled", reason: `the owner driver kind '${kind}' is not enabled in this workspace's desired-kind declaration` };
  }
  if (driver.enabled === "not-evaluated") {
    return { ...base, state: "not-evaluated", reason: `the owner driver kind '${kind}' — whether it is enabled cannot be read from the record` };
  }
  // enabled
  if (driver.active === "active") {
    return { ...base, state: "available", reason: null };
  }
  if (driver.active === "inactive") {
    return { ...base, state: "declared-not-active", reason: `the owner driver kind '${kind}' is enabled but the anchor readback does not report it running` };
  }
  return { ...base, state: "not-evaluated", reason: `the owner driver kind '${kind}' is enabled but its active set cannot be read from the record` };
}

// ── trigger compatibility ───────────────────────────────────────────────────────────────────────
/** Classify the trigger. `every(N)` / `on(<event>)` are not two-layer quantities: the two-layer
 *  scheduler only evaluates `interval:<N>m` (the phase-1 record's `never-trigger` value is exactly
 *  that fact). The loop-driver scheduler understands all three kinds, but the record carries no
 *  iteration counter / event, so due-ness is not computable there — `supported` with due
 *  `not-evaluated` (⛔ never "due"). */
export function classifyTrigger(
  entry: ValidatedRoutineEntry,
  mode: OperatingMode,
): { triggerKind: TriggerKind; support: TriggerSupport; due: TriggerDue; classification: TriggerClassification; reason: string | null } {
  if (entry.error !== null) {
    return {
      triggerKind: "not-evaluated",
      support: "not-evaluated",
      due: "not-evaluated",
      classification: "not-evaluated",
      reason: `the routine entry is structurally unusable: ${entry.error}`,
    };
  }
  let parsed: { kind?: unknown } | null = null;
  try {
    parsed = parseTrigger(entry.trigger) as { kind?: unknown };
  } catch (e) {
    return {
      triggerKind: "invalid",
      support: "not-evaluated",
      due: "not-evaluated",
      classification: "not-evaluated",
      reason: `the trigger does not parse: ${(e as Error).message}`,
    };
  }
  const kind: TriggerKind =
    parsed !== null && parsed.kind === "interval" ? "interval" : parsed !== null && parsed.kind === "every" ? "every" : parsed !== null && parsed.kind === "on" ? "on" : "not-evaluated";
  if (kind === "not-evaluated") {
    return { triggerKind: "not-evaluated", support: "not-evaluated", due: "not-evaluated", classification: "not-evaluated", reason: "the trigger kind is not one the scheduler recognises" };
  }

  if (mode === "not-evaluated") {
    return {
      triggerKind: kind,
      support: "not-evaluated",
      due: "not-evaluated",
      classification: "not-evaluated",
      reason: "the workspace's operating mode is not-evaluated, so trigger compatibility cannot be judged",
    };
  }

  if (mode === "two-layer") {
    if (kind !== "interval") {
      return {
        triggerKind: kind,
        support: "unsupported",
        due: "not-evaluated",
        classification: "unsupported-in-mode",
        reason: `a '${kind}' trigger is not a two-layer quantity — only 'interval:<N>m' can fire in the driver-runtime mode`,
      };
    }
    // The record's own triggerState is the two-layer due reading. ⛔ never re-computed here.
    if (entry.triggerState === "due") {
      return { triggerKind: kind, support: "supported", due: "due", classification: "supported-and-due", reason: null };
    }
    if (entry.triggerState === "not-due") {
      return { triggerKind: kind, support: "supported", due: "not-due", classification: "supported-but-not-due", reason: null };
    }
    return {
      triggerKind: kind,
      support: "supported",
      due: "not-evaluated",
      classification: "not-evaluated",
      reason: `the record's trigger state for this interval routine is '${entry.triggerState}' — its durable window cannot be evaluated`,
    };
  }

  // loop-driver: all three kinds are expressible. An INTERVAL trigger's durable window is the same
  // quantity in both schedulers (`now - lastRun >= N`), so the record's own triggerState is reusable
  // for it; every(N) / on(event) need an iteration counter / event that the record does not carry.
  if (kind === "interval") {
    if (entry.triggerState === "due") {
      return { triggerKind: kind, support: "supported", due: "due", classification: "supported-and-due", reason: null };
    }
    if (entry.triggerState === "not-due") {
      return { triggerKind: kind, support: "supported", due: "not-due", classification: "supported-but-not-due", reason: null };
    }
    return {
      triggerKind: kind,
      support: "supported",
      due: "not-evaluated",
      classification: "not-evaluated",
      reason: `the record's trigger state for this interval routine is '${entry.triggerState}' — its durable window cannot be evaluated`,
    };
  }
  return {
    triggerKind: kind,
    support: "supported",
    due: "not-evaluated",
    classification: "not-evaluated",
    reason: `a '${kind}' trigger is expressible in loop-driver mode, but the record carries no iteration/event state — due-ness is not computable from it`,
  };
}

// ── per-workspace evaluation ────────────────────────────────────────────────────────────────────
export function evaluateWorkspace(ws: ValidatedWorkspace): WorkspaceConsistency {
  const operatingMode = deriveOperatingMode(ws);
  const routines: RoutineConsistency[] = ws.entries.map((entry, index) => {
    const executionSurface = evaluateExecutionSurface(entry, ws);
    const trigger = classifyTrigger(entry, operatingMode.mode);
    const configured = entry.declarationSource === "loop.routines";
    const flag: OwnerFlag =
      configured && executionSurface.state === "disabled"
        ? "owner-driver-disabled"
        : configured && executionSurface.state === "absent"
          ? "owner-driver-absent"
          : null;
    const reasons = [executionSurface.reason, trigger.reason].filter((r): r is string => r !== null && r !== "");
    return {
      index,
      name: entry.name,
      trigger: entry.trigger,
      triggerKind: trigger.triggerKind,
      configured,
      declarationSource: entry.declarationSource,
      installed: entry.installed,
      executionSurface,
      triggerSupport: trigger.support,
      due: trigger.due,
      classification: trigger.classification,
      flag,
      reason: reasons.length > 0 ? reasons.join(" | ") : null,
    };
  });
  return {
    root: ws.root,
    record: ws.error === null ? "evaluated" : "not-evaluated",
    recordReason: ws.error,
    operatingMode,
    routineSection: {
      state: ws.routineSectionState,
      reason: ws.routineSectionReason,
      entryCount: ws.entries.length,
    },
    routines,
  };
}

// ── the report ──────────────────────────────────────────────────────────────────────────────────
function emptySummary(): ConsistencySummary {
  return {
    workspaces: 0,
    evaluatedWorkspaces: 0,
    notEvaluatedWorkspaces: 0,
    routines: 0,
    configuredRoutines: 0,
    byOperatingMode: { "two-layer": 0, "loop-driver": 0, "not-evaluated": 0 },
    byExecutionSurface: { available: 0, "declared-not-active": 0, disabled: 0, absent: 0, "not-evaluated": 0 },
    byTriggerClassification: { "supported-and-due": 0, "supported-but-not-due": 0, "unsupported-in-mode": 0, "not-evaluated": 0 },
    routineSectionsNotEvaluated: 0,
    flagged: [],
  };
}

export function summarize(workspaces: readonly WorkspaceConsistency[]): ConsistencySummary {
  const s = emptySummary();
  s.workspaces = workspaces.length;
  for (const ws of workspaces) {
    if (ws.record === "evaluated") s.evaluatedWorkspaces++;
    else s.notEvaluatedWorkspaces++;
    s.byOperatingMode[ws.operatingMode.mode]++;
    if (ws.routineSection.state !== "read") s.routineSectionsNotEvaluated++;
    for (const r of ws.routines) {
      s.routines++;
      if (r.configured) s.configuredRoutines++;
      s.byExecutionSurface[r.executionSurface.state]++;
      s.byTriggerClassification[r.classification]++;
      if (r.flag !== null) {
        s.flagged.push({
          workspace: ws.root,
          routine: r.name,
          reason: r.executionSurface.reason ?? r.flag,
        });
      }
    }
  }
  return s;
}

/** Build the report from an already-parsed phase-1 document. */
export function buildConsistencyReport(doc: unknown, opts: BuildOptions = {}): ConsistencyReport {
  const source: SourceReading = opts.source ?? { kind: "phase-1-api", path: null, state: "read", reason: null, reconciliationSchema: RECONCILIATION_SCHEMA };
  const workspaceRoot = opts.workspaceRoot !== undefined && opts.workspaceRoot !== null ? path.resolve(opts.workspaceRoot) : null;

  if (!isRecord(doc)) {
    // Keep the caller's own read/parse failure (a missing file is not "not a JSON object").
    const priorNotEvaluated = source.state === "not-evaluated" && source.reason !== null;
    return {
      schema: SCHEMA,
      source: { ...source, state: "not-evaluated", reason: priorNotEvaluated ? source.reason : "the reconciliation record is not a JSON object" },
      workspaceRoot,
      mode: "not-evaluated",
      root: workspaceRoot ?? "",
      workspaces: [],
      summary: emptySummary(),
    };
  }
  const docSchema = str(doc.schema);
  if (docSchema !== RECONCILIATION_SCHEMA) {
    return {
      schema: SCHEMA,
      source: {
        ...source,
        state: "not-evaluated",
        reason: `the reconciliation record's schema is ${docSchema === null ? "missing" : `'${docSchema}'`} — expected '${RECONCILIATION_SCHEMA}'`,
        reconciliationSchema: docSchema,
      },
      workspaceRoot,
      mode: "not-evaluated",
      root: workspaceRoot ?? (str(doc.root) ?? ""),
      workspaces: [],
      summary: emptySummary(),
    };
  }
  const workspacesRaw = doc.workspaces;
  if (!Array.isArray(workspacesRaw)) {
    return {
      schema: SCHEMA,
      source: { ...source, state: "not-evaluated", reason: "the reconciliation record's `workspaces` is missing or not an array", reconciliationSchema: docSchema },
      workspaceRoot,
      mode: "not-evaluated",
      root: workspaceRoot ?? (str(doc.root) ?? ""),
      workspaces: [],
      summary: emptySummary(),
    };
  }

  const workspaces: WorkspaceConsistency[] = [];
  for (let i = 0; i < workspacesRaw.length; i++) {
    const ws = validateWorkspaceRecord(workspacesRaw[i], i);
    // --workspace-root is the directory the record is expected to describe. A record outside it is
    // NOT evaluated silently (that would apply one workspace's reading to another tree).
    if (workspaceRoot !== null && ws.error === null && !isWithin(workspaceRoot, ws.root)) {
      ws.error = `the workspace root '${ws.root}' is outside --workspace-root '${workspaceRoot}'`;
    }
    workspaces.push(evaluateWorkspace(ws));
  }
  const mode = oneOf(doc.mode, ["selected", "discover"] as const) ?? "selected";
  return {
    schema: SCHEMA,
    source: { ...source, reconciliationSchema: docSchema },
    workspaceRoot,
    mode,
    root: workspaceRoot ?? (str(doc.root) ?? ""),
    workspaces,
    summary: summarize(workspaces),
  };
}

/** Build the report by reading a phase-1 document from disk. A read/parse failure is its own
 *  not-evaluated reading (⛔ never an empty "clean" report). */
export function buildConsistencyReportFromFile(file: string, opts: BuildOptions = {}): ConsistencyReport {
  const abs = path.resolve(file);
  const source: SourceReading = { kind: "reconciliation-report-file", path: abs, state: "read", reason: null, reconciliationSchema: null };
  let text: string;
  try {
    text = fs.readFileSync(abs, "utf8");
  } catch (e) {
    return buildConsistencyReport(null, { ...opts, source: { ...source, state: "not-evaluated", reason: `the reconciliation record could not be read: ${(e as Error).message}` } });
  }
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return buildConsistencyReport(null, { ...opts, source: { ...source, state: "not-evaluated", reason: `the reconciliation record is not valid JSON: ${(e as Error).message}` } });
  }
  return buildConsistencyReport(doc, { ...opts, source });
}

/** Build the report by calling the phase-1 API directly for `root` (selected or discovered). */
export function buildConsistencyReportForRoot(root: string, opts: { discover?: boolean; nowMs?: number; pluginRoot?: string } = {}): ConsistencyReport {
  const abs = path.resolve(root);
  const source: SourceReading = { kind: "phase-1-api", path: null, state: "read", reason: null, reconciliationSchema: RECONCILIATION_SCHEMA };
  let live: ReconciliationReport;
  try {
    const buildOpts: Parameters<typeof buildReconciliationReport>[1] = { mode: opts.discover === true ? "discover" : "selected", rootArg: abs };
    if (opts.nowMs !== undefined) buildOpts.nowMs = opts.nowMs;
    if (opts.pluginRoot !== undefined) buildOpts.pluginRoot = opts.pluginRoot;
    const roots = opts.discover === true ? discoverWorkspaceRoots(abs) : workspaceLayout(abs) === null ? [] : [abs];
    if (roots.length === 0) {
      return buildConsistencyReport(null, { ...opts, source: { ...source, state: "not-evaluated", reason: `no Quay workspace found at ${abs}` }, workspaceRoot: abs });
    }
    live = buildReconciliationReport(roots, buildOpts);
  } catch (e) {
    return buildConsistencyReport(null, { ...opts, source: { ...source, state: "not-evaluated", reason: `the phase-1 reconciliation could not be produced: ${(e as Error).message}` }, workspaceRoot: abs });
  }
  return buildConsistencyReport(live, { ...opts, source, workspaceRoot: abs });
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────
const USAGE = `usage: routine-driver-consistency.ts --reconciliation-report <record.json> [--workspace-root <dir>] [--json]
       routine-driver-consistency.ts --workspace-root <workspace-or-parent> [--discover] [--json]

Read-only cross-workspace check: does every configured routine have an enabled, active OWNER DRIVER,
and can its trigger kind fire in the workspace's current operating mode?

Input:
  --reconciliation-report <file>  A phase-1 workspace-driver reconciliation record
                                  (schema ${RECONCILIATION_SCHEMA}). Consumed as-is: the
                                  record's own anchor/driver/routine readings are the inputs, and no
                                  schedule or anchor reader is re-run over them.
  --workspace-root <dir>          The directory the record is expected to describe (one workspace,
                                  or a discovery parent). A record rooted outside it is
                                  not-evaluated rather than silently evaluated.
                                  Without --reconciliation-report, this flag alone runs the phase-1
                                  API live (reuse, not a second reader); --discover scans nested
                                  workspaces.

Output:
  --json                          One deterministic JSON document. per workspace:
                                  operatingMode (two-layer | loop-driver | not-evaluated) and, per
                                  routine, executionSurface (available | declared-not-active |
                                  disabled | absent | not-evaluated) SEPARATELY from
                                  classification (supported-and-due | supported-but-not-due |
                                  unsupported-in-mode | not-evaluated). A configured routine whose
                                  owner driver is absent/disabled is listed under summary.flagged.
  (default)                       Human-readable rendering of the same values.

Exit:
  0  every routine classified and no configured routine's owner driver is absent/disabled
  1  a configured routine's owner driver is absent or disabled (a named finding)
  2  usage/selection error (no input, bad flag, --workspace-root is not a Quay workspace)
  3  NOT-EVALUATED: the record could not be read/validated, or some input could not be evaluated
     (⛔ never folded into 0)

READ-ONLY: this command never starts/stops a driver, signals a process, writes to a workspace, or
mutates a carrier. It only reads.
`;

export function renderText(report: ConsistencyReport): string {
  const lines: string[] = [`${report.schema} mode=${report.mode} root=${report.root}`];
  lines.push(`source: ${report.source.kind} state=${report.source.state}${report.source.path !== null ? ` path=${report.source.path}` : ""}${report.source.reason ? ` — ${report.source.reason}` : ""}`);
  for (const ws of report.workspaces) {
    lines.push("");
    lines.push(`workspace ${ws.root} record=${ws.record} mode=${ws.operatingMode.mode}${ws.recordReason ? ` — ${ws.recordReason}` : ""}`);
    if (ws.operatingMode.mode === "not-evaluated" || ws.operatingMode.evidence.length > 0) {
      lines.push(`  mode-reason: ${ws.operatingMode.reason}`);
    }
    lines.push(`  routines: ${ws.routineSection.state} (${ws.routineSection.entryCount})${ws.routineSection.reason ? ` — ${ws.routineSection.reason}` : ""}`);
    for (const r of ws.routines) {
      const surf = r.executionSurface;
      lines.push(
        `    ${r.name} (${r.trigger}) configured=${r.configured ? "yes" : "no"} surface=${surf.state}${surf.ownerKind !== null ? `[${surf.ownerKind}]` : ""} classification=${r.classification}${r.flag !== null ? ` FLAG=${r.flag}` : ""}${r.reason ? ` — ${r.reason}` : ""}`,
      );
    }
  }
  const s = report.summary;
  lines.push("");
  lines.push(
    `summary: workspaces=${s.workspaces} (evaluated ${s.evaluatedWorkspaces} / not-evaluated ${s.notEvaluatedWorkspaces}) routines=${s.routines} configured=${s.configuredRoutines} flagged=${s.flagged.length} surfaces=${SURFACES.map((k) => `${k}:${s.byExecutionSurface[k]}`).join(",")} classifications=${CLASSIFICATIONS.map((k) => `${k}:${s.byTriggerClassification[k]}`).join(",")} modes=${MODES.map((k) => `${k}:${s.byOperatingMode[k]}`).join(",")}`,
  );
  for (const f of s.flagged) {
    lines.push(`  FLAGGED ${f.workspace} ${f.routine} — ${f.reason}`);
  }
  return lines.join("\n");
}

/** Aggregate exit code. `not-evaluated` outranks a finding: an unreadable input must not be reported
 *  as if the check had looked and found something (or nothing). */
export function exitCodeFor(report: ConsistencyReport): number {
  const s = report.summary;
  const notEvaluated = s.byTriggerClassification["not-evaluated"] + s.routineSectionsNotEvaluated + s.notEvaluatedWorkspaces;
  if (report.source.state !== "read" || report.workspaces.length === 0 || notEvaluated > 0) return 3;
  if (s.flagged.length > 0) return 1;
  return 0;
}

export async function main(argv: string[] = process.argv): Promise<number> {
  const parsed = parseArgs(argv, {
    help: "return",
    unknown: "reject",
    errors: "return",
    minArgs: 0,
    usage: "",
    flags: {
      "reconciliation-report": { type: "string" },
      "workspace-root": { type: "string" },
      discover: { type: "boolean" },
      json: { type: "boolean" },
      now: { type: "string" },
      "plugin-root": { type: "string" },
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
  const reportPath = str(parsed.flags["reconciliation-report"]);
  const workspaceRoot = str(parsed.flags["workspace-root"]);
  let nowMs: number | undefined;
  if (typeof parsed.flags.now === "string") {
    nowMs = Number(parsed.flags.now);
    if (!Number.isFinite(nowMs)) {
      process.stderr.write(`--now is not a finite epoch-ms number: ${parsed.flags.now}\n`);
      return 2;
    }
  }
  const pluginRoot = typeof parsed.flags["plugin-root"] === "string" ? parsed.flags["plugin-root"] : undefined;

  let report: ConsistencyReport;
  if (reportPath !== null) {
    report = buildConsistencyReportFromFile(reportPath, { workspaceRoot });
  } else if (workspaceRoot !== null) {
    const stat = fs.statSync(path.resolve(workspaceRoot), { throwIfNoEntry: false });
    if (stat === undefined || !stat.isDirectory()) {
      process.stderr.write(`--workspace-root must be an existing directory: ${path.resolve(workspaceRoot)}\n`);
      return 2;
    }
    const liveOpts: { discover?: boolean; nowMs?: number; pluginRoot?: string } = { discover: parsed.flags.discover === true };
    if (nowMs !== undefined) liveOpts.nowMs = nowMs;
    if (pluginRoot !== undefined) liveOpts.pluginRoot = pluginRoot;
    report = buildConsistencyReportForRoot(workspaceRoot, liveOpts);
    if (report.source.state === "not-evaluated") {
      // A root that carries no Quay workspace is a SELECTION error, not a produced report.
      if (/no Quay workspace found/.test(report.source.reason ?? "")) {
        process.stderr.write(`${report.source.reason}\n`);
        return 2;
      }
    }
  } else {
    process.stderr.write(`one of --reconciliation-report or --workspace-root is required\n${USAGE}`);
    return 2;
  }

  process.stdout.write(parsed.flags.json === true ? `${JSON.stringify(report, null, 2)}\n` : `${renderText(report)}\n`);
  return exitCodeFor(report);
}

if (isDirectEntry(import.meta, process.argv[1], "routine-driver-consistency")) {
  process.exitCode = await main();
}
