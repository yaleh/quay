// architecture-analysis-schedule-check.ts — "ONE effective schedule, and every surface says so".
//
// THE QUESTION THIS MAKES ASKABLE (gap-architecture-analysis-effective-schedule-contract):
//   Who actually drives the `architecture-analysis` routine in THIS workspace, at WHAT cadence, and do
//   the four surfaces that each carry an opinion — the workspace config, the probe spec, the driver's
//   default declaration, and the runtime record — agree on that one answer?
//
// WHY IT EXISTS (measured 2026-12-09/10): the workspace config declared
//   { name: architecture-analysis, trigger: every(10) }
// which the two-layer mode can NEVER fire (`every(N)` is an iteration counter retired with ADR-022),
// while the quality driver DEFAULT-ASSEMBLED the same routine at `interval:1440m`. Both facts were
// true at once, and NOTHING in the runtime record said which declaration had been in force: the
// quality-round Fact carried `fired:true` and no owner/trigger at all. ⇒ «declared but dead» and
// «driven daily» produced the same-shaped readings (硬规则 3b/9). This check is the reader that makes
// the disagreement takeable-false, and `probe-routine.ts` now emits the identity on every Fact so the
// runtime record can be read back instead of inferred.
//
// THE FOUR SURFACES (all READ; this script writes nothing — no carrier, no cache, no last-run):
//   1. config     — `<root>/.quay/config.yml` `loop.routines:` entries for this routine/probe. The
//                   EFFECTIVE one is resolved by the driver's OWN filter (`selectProbeRoutines`),
//                   ⛔ never by a second parser: a declaration the driver rejects is not in force.
//   2. probe spec — `<pluginRoot>/probes/architecture-analysis.md` frontmatter `schedule:` + `owner:`.
//                   These are DECLARATIONS (machine-readable), not the prose that used to state the
//                   cadence — prose cannot be compared, so it could not disagree.
//   3. default    — `DEFAULT_PROBE_ROUTINE_DECLS` imported from `quality-gate-driver.ts` (the driver's
//                   own constant; ⛔ not re-typed here).
//   4. runtime    — the newest `architecture-analysis` Fact's `value` in the round log
//                   (default `<root>/.quay/quality-round.jsonl`), carrying `owner` / `trigger` /
//                   `intervalMinutes` / `declarationSource` / `triggerState` from the emitting code.
//
// THE EXPECTED ANSWER IS A LITERAL, ON PURPOSE (硬规则 4): `EXPECTED_OWNER` / `EXPECTED_INTERVAL_MINUTES`
// are the criterion this task fixed. If they were derived from the surfaces they judge, the check
// would be a tautology — it could never be false.
//
// FOUR RUNTIME OUTCOMES, NEVER A BOOLEAN (Plan item 1 / 硬规则 3):
//   disabled — NOTHING schedules it (no effective declaration on any surface). ⛔ not "not due";
//   not-due  — scheduled, and the durable last-run window says "not yet" (`triggerState:"not-due"`);
//   failed   — the most recent exercised round's Fact state is `failed`;
//   ran      — the most recent Fact is `verified`. **`findings:0` is still `ran`** — an empty deep
//              scan is a run that measured "nothing found", ⛔ not a disabled/failed/not-evaluated one.
// Anything this script cannot read is `not-evaluated:<reason>` — its own value, ⛔ never `disabled`
// (which means "there is no schedule" and WOULD be a false claim about a workspace it could not read).
//
// Usage:
//   node --experimental-strip-types plugin/scripts/architecture-analysis-schedule-check.ts \
//     [--root <workspace>] [--plugin-root <plugin>] [--runtime-log <file>] [--json]
//   defaults: --root = cwd, --plugin-root = <root>/plugin, --runtime-log = <root>/.quay/quality-round.jsonl
//
// Exit: 0 = one effective `interval:1440m` schedule owned by quality-gate-driver, every surface agrees,
//          and the runtime outcome is `ran` or `not-due` (the schedule is healthy);
//       1 = a named contract violation, or the runtime outcome is `failed` / `disabled`;
//       2 = usage error;
//       3 = NOT-EVALUATED — a surface could not be read at all (absent config, unreadable spec, no
//           runtime record, a runtime record whose Facts predate the schedule identity). ⛔ a distinct
//           value: it must never be folded into 0 ("checked and clean") NOR into 1 ("agrees: no").
//
// Consumers: `plugin/test/probe-spec-wiring.test.mjs` (fixtures, incl. the before/after cadence pair)
// and a human/CI invocation. ⛔ NOT wired into fan-in / scoped-gate / any per-task hot path.

import fs from "node:fs";
import path from "node:path";
import { isDirectEntrySafe, parseArgs as baseParseArgs } from "./gate-script-base.ts";
import { intervalMinutesOf, parseTrigger } from "./routine-scheduler.ts";
import { readRoutinesConfig, selectProbeRoutines, PROBE_TRACK_OWNER } from "./probe-routine.ts";
import { parseFrontmatter, readProbeSpec } from "./read-probe-spec.ts";
import { ARCHITECTURE_ANALYSIS_ROUTINE, DEFAULT_PROBE_ROUTINE_DECLS } from "./quality-gate-driver.ts";
import type { RoutineDecl } from "./probe-routine.ts";

/** The one answer this workspace owes. ⛔ Literals, not derivations (see the header). */
export const EXPECTED_OWNER = PROBE_TRACK_OWNER; // "quality-gate-driver"
export const EXPECTED_INTERVAL_MINUTES = 1440;   // daily — the cadence `every(10)` was standing in for
export const EXPECTED_CADENCE = `interval:${EXPECTED_INTERVAL_MINUTES}m`;
export const SUBJECT_ROUTINE = ARCHITECTURE_ANALYSIS_ROUTINE;
export const SUBJECT_PROBE = "architecture-analysis";

/** The runtime classes of the schedule. Enumerated (硬规则 3): there is no `ok:true` to hide in. */
export type ScheduleOutcome = "disabled" | "not-due" | "failed" | "ran" | `not-evaluated:${string}`;

export interface RejectedDeclaration {
  name: string;
  trigger: string;
  reason: string;
}

/** What an EFFECTIVE declaration looks like — resolved by the driver's own assembly rules. */
export interface EffectiveSchedule {
  owner: string;
  routine: string;
  trigger: string;
  intervalMinutes: number | null;
  /** Which path it entered the driver's table by. The two are different facts (see probe-routine.ts). */
  source: "loop.routines" | "default-assembly";
}

export interface ResolvedSchedule {
  /** `null` = nothing schedules this routine anywhere (⇒ outcome `disabled`). */
  effective: EffectiveSchedule | null;
  /** Declarations for this routine the mechanism REJECTED (named, with the reason) — ⛔ never dropped
   *  silently. A rejected `every(10)` is acceptable per AC1 ("absent or rejected"); an ACCEPTED one
   *  is not, and shows up as a cadence mismatch instead. */
  rejected: RejectedDeclaration[];
  /** The config entries that named this routine/probe at all (driven OR rejected). */
  declared: number;
}

function namesSubject(d: RoutineDecl): boolean {
  return d.name === SUBJECT_ROUTINE || d.probe === SUBJECT_PROBE;
}

/**
 * Resolve ONE effective schedule from the declarations, using the driver's OWN rules:
 *   • `selectProbeRoutines` is the filter `probeRoutinesFromConfig` applies — a non-interval trigger
 *     is rejected there, so it cannot be the effective declaration;
 *   • `buildDefaultProbeRoutines` adds a default decl only when NO DRIVEN routine carries its name —
 *     so a rejected same-name declaration does NOT suppress the default (that is exactly the
 *     `every(10)` + `interval:1440m` coexistence this task removes).
 * ⛔ Both rules are CALLED, not re-implemented (硬规则 5b): a second copy would be a second definition.
 */
export function resolveEffectiveSchedule(
  configDecls: readonly RoutineDecl[],
  defaultDecls: readonly RoutineDecl[] = DEFAULT_PROBE_ROUTINE_DECLS,
): ResolvedSchedule {
  const { probes, skipped } = selectProbeRoutines([...configDecls]);
  const driven = probes.find((d) => d.probe === SUBJECT_PROBE) ?? probes.find((d) => d.name === SUBJECT_ROUTINE);
  const rejected = skipped.filter(namesSubject).map((s) => ({ name: s.name, trigger: s.trigger, reason: s.reason }));
  const declared = configDecls.filter(namesSubject).length;
  if (driven) {
    return {
      effective: {
        owner: PROBE_TRACK_OWNER,
        routine: driven.name,
        trigger: driven.trigger,
        intervalMinutes: intervalMinutesOf(driven.trigger),
        source: "loop.routines",
      },
      rejected,
      declared,
    };
  }
  const takenNames = new Set(probes.map((p) => p.name));
  const fallback = defaultDecls.find((d) => d.name === SUBJECT_ROUTINE && !takenNames.has(d.name));
  return {
    effective: fallback
      ? {
        owner: PROBE_TRACK_OWNER,
        routine: fallback.name,
        trigger: fallback.trigger,
        intervalMinutes: intervalMinutesOf(fallback.trigger),
        source: "default-assembly",
      }
      : null,
    rejected,
    declared,
  };
}

// ── surface 2: the probe spec's machine-readable declarations ────────────────────────────────────

export interface SpecDeclaration {
  /** False only when the frontmatter could not be PARSED. A parseable spec that simply carries no
   *  `schedule:`/`owner:` is `readable:true` with null values — "the artifact does not declare it",
   *  which is a different fact from "I could not read the artifact" (硬规则 3b). */
  readable: boolean;
  schedule: string | null;
  owner: string | null;
  reason: string | null;
}

/** Read `schedule:` / `owner:` from a probe spec's FRONTMATTER. The caller passes the file text so the
 *  fixture path exercises the same parser as production. `readProbeSpec` is called FIRST by the
 *  orchestrator, so a spec that fails its fail-closed contract never reaches here. */
export function readSpecDeclaration(specText: string): SpecDeclaration {
  let fm: Record<string, unknown>;
  try {
    fm = parseFrontmatter(specText).frontmatter as Record<string, unknown>;
  } catch (e) {
    return { readable: false, schedule: null, owner: null, reason: `frontmatter-unreadable:${(e as Error).message}` };
  }
  const asStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  const schedule = asStr(fm.schedule);
  const owner = asStr(fm.owner);
  if (schedule === null && owner === null) {
    return { readable: true, schedule: null, owner: null, reason: "spec declares neither 'schedule:' nor 'owner:' in its frontmatter — the cadence lives only as prose, which cannot be compared" };
  }
  return { readable: true, schedule, owner, reason: null };
}

// ── surface 4: the runtime record ────────────────────────────────────────────────────────────────

export interface RuntimeFact {
  state: string;
  reason: string;
  value: Record<string, unknown>;
}

export type RuntimeReading =
  | { ok: true; fact: RuntimeFact; line: number }
  | { ok: false; reason: string };

/** The newest Fact for the routine in a round log (`.quay/quality-round.jsonl` shape: one JSON object
 *  per line, each carrying a `facts[]` array of `{name, value, state, reason}`). Scans from the END —
 *  the newest round is the readback. A log that exists but carries no such Fact is `ok:false` with a
 *  DIFFERENT reason than a missing log (硬规则 3b). */
export function readNewestRuntimeFact(roundLogPath: string): RuntimeReading {
  let text: string;
  try {
    text = fs.readFileSync(roundLogPath, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return { ok: false, reason: code === "ENOENT" ? "no-round-record-at-the-given-path" : `round-record-unreadable:${String(code ?? e)}` };
  }
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const raw = lines[i]!.trim();
    if (raw === "") continue;
    let rec: unknown;
    try { rec = JSON.parse(raw); } catch { continue; }
    if (!rec || typeof rec !== "object" || Array.isArray(rec)) continue;
    const facts = (rec as Record<string, unknown>).facts;
    if (!Array.isArray(facts)) continue;
    for (const f of facts) {
      if (!f || typeof f !== "object" || Array.isArray(f)) continue;
      const fact = f as Record<string, unknown>;
      if (fact.name !== SUBJECT_ROUTINE) continue;
      const value = fact.value && typeof fact.value === "object" && !Array.isArray(fact.value) ? fact.value as Record<string, unknown> : {};
      return {
        ok: true,
        line: i + 1,
        fact: { state: typeof fact.state === "string" ? fact.state : "unknown", reason: typeof fact.reason === "string" ? fact.reason : "", value },
      };
    }
  }
  return { ok: false, reason: `round-record-carries-no-${SUBJECT_ROUTINE}-fact` };
}

/** The schedule identity a runtime Fact carries, or why it carries none. This is the READBACK half:
 *  a Fact written before `probe-routine.ts` emitted the identity cannot answer the question, and that
 *  is `not-evaluated` — ⛔ never "agrees". */
export function scheduleIdentityOf(fact: RuntimeFact): { owner: string | null; trigger: string | null; intervalMinutes: number | null; declarationSource: string | null; triggerState: string | null } | null {
  const v = fact.value;
  const owner = typeof v.owner === "string" && v.owner.trim() ? v.owner.trim() : null;
  const trigger = typeof v.trigger === "string" && v.trigger.trim() ? v.trigger.trim() : null;
  const declarationSource = typeof v.declarationSource === "string" && v.declarationSource.trim() ? v.declarationSource.trim() : null;
  const triggerState = typeof v.triggerState === "string" && v.triggerState.trim() ? v.triggerState.trim() : null;
  const intervalMinutes = typeof v.intervalMinutes === "number" && Number.isFinite(v.intervalMinutes) ? v.intervalMinutes : null;
  if (owner === null || trigger === null || intervalMinutes === null) return null;
  return { owner, trigger, intervalMinutes, declarationSource, triggerState };
}

/**
 * Classify the runtime outcome. ORDER IS LOAD-BEARING:
 *   1. no effective declaration  ⇒ `disabled`            (the schedule does not exist);
 *   2. unreadable / identity-less record ⇒ `not-evaluated` (⛔ not `disabled`: we did not read it);
 *   3. `failed`                  ⇒ `failed`;
 *   4. `verified`                ⇒ `ran`  (**findings:0 included** — see the header);
 *   5. `triggerState:"not-due"`  ⇒ `not-due`;
 *   6. anything else             ⇒ `not-evaluated:<state>:<reason>` (a shape this classifier does not
 *      know is REPORTED, ⛔ not folded into a named class).
 */
export function classifyOutcome(resolved: ResolvedSchedule, reading: RuntimeReading): ScheduleOutcome {
  if (resolved.effective === null) return "disabled";
  if (!reading.ok) return `not-evaluated:${reading.reason}`;
  const identity = scheduleIdentityOf(reading.fact);
  if (identity === null) {
    return `not-evaluated:runtime-fact-carries-no-schedule-identity(owner/trigger/intervalMinutes)`;
  }
  if (reading.fact.state === "failed") return "failed";
  if (reading.fact.state === "verified") return "ran";
  if (identity.triggerState === "not-due") return "not-due";
  return `not-evaluated:${reading.fact.state}:${identity.triggerState ?? "no-trigger-state"}`;
}

// ── the contract verdict ────────────────────────────────────────────────────────────────────────

export interface ContractViolation {
  surface: "config" | "probe-spec" | "quality-gate-default" | "runtime-record" | "effective";
  reason: string;
}

export interface ContractReading {
  ok: boolean;
  outcome: ScheduleOutcome;
  effective: EffectiveSchedule | null;
  rejected: RejectedDeclaration[];
  surfaces: {
    config: { declared: number; entries: { name: string; trigger: string; driven: boolean }[] };
    spec: SpecDeclaration;
    default: { present: boolean; trigger: string | null; intervalMinutes: number | null };
    runtime: { read: boolean; reason: string | null; state: string | null; owner: string | null; trigger: string | null; intervalMinutes: number | null; declarationSource: string | null; triggerState: string | null };
  };
  violations: ContractViolation[];
  /** Surfaces that could not be READ (⇒ exit 3). ⛔ Separate from `violations`: "I read it and it
   *  disagrees" and "I could not read it" must not share an exit code (硬规则 3b). Empty ⇒ evaluated. */
  notEvaluated: string[];
  expected: { owner: string; intervalMinutes: number; cadence: string };
}

/** Everything the check knows, assembled from VALUES (so fixtures and production take one path). */
export function evaluateContract(input: {
  configDecls: readonly RoutineDecl[];
  spec: SpecDeclaration;
  defaultDecls?: readonly RoutineDecl[];
  runtime: RuntimeReading;
}): ContractReading {
  const resolved = resolveEffectiveSchedule(input.configDecls, input.defaultDecls ?? DEFAULT_PROBE_ROUTINE_DECLS);
  const outcome = classifyOutcome(resolved, input.runtime);
  const violations: ContractViolation[] = [];
  const notEvaluated: string[] = [];
  const expected = { owner: EXPECTED_OWNER, intervalMinutes: EXPECTED_INTERVAL_MINUTES, cadence: EXPECTED_CADENCE };

  const { probes } = selectProbeRoutines([...input.configDecls]);
  const configEntries = input.configDecls.filter(namesSubject).map((d) => ({
    name: d.name,
    trigger: d.trigger,
    driven: probes.some((p) => p.name === d.name),
  }));

  // ── effective owner + cadence (the whole point) ────────────────────────────────────────────────
  if (resolved.effective === null) {
    violations.push({ surface: "effective", reason: `nothing schedules '${SUBJECT_ROUTINE}': neither a drivable '${SUBJECT_PROBE}' declaration in loop.routines nor the driver's default` });
  } else {
    if (resolved.effective.owner !== EXPECTED_OWNER) {
      violations.push({ surface: "effective", reason: `effective owner is '${resolved.effective.owner}', expected '${EXPECTED_OWNER}'` });
    }
    if (resolved.effective.intervalMinutes !== EXPECTED_INTERVAL_MINUTES) {
      violations.push({ surface: "effective", reason: `effective cadence is '${resolved.effective.trigger}' (${String(resolved.effective.intervalMinutes)}m), expected '${EXPECTED_CADENCE}'` });
    }
  }

  // ── the driver's default declaration (named separately so the surface is visible) ─────────────
  const defaults = input.defaultDecls ?? DEFAULT_PROBE_ROUTINE_DECLS;
  const defaultDecl = defaults.find((d) => d.name === SUBJECT_ROUTINE) ?? null;
  if (defaultDecl === null) {
    violations.push({ surface: "quality-gate-default", reason: `DEFAULT_PROBE_ROUTINE_DECLS carries no '${SUBJECT_ROUTINE}' declaration` });
  } else if (intervalMinutesOf(defaultDecl.trigger) !== EXPECTED_INTERVAL_MINUTES) {
    violations.push({ surface: "quality-gate-default", reason: `default declaration is '${defaultDecl.trigger}', expected '${EXPECTED_CADENCE}'` });
  }

  // ── the probe spec's declarations ──────────────────────────────────────────────────────────────
  if (!input.spec.readable) {
    notEvaluated.push(`probe-spec: ${String(input.spec.reason)}`);
  } else {
    if (input.spec.reason !== null) {
      // Parsed fine, but carries no declarations at all — the artifact does not answer the question.
      violations.push({ surface: "probe-spec", reason: input.spec.reason });
    }
    const specMinutes = input.spec.schedule === null ? null : intervalMinutesOf(input.spec.schedule);
    if (input.spec.schedule !== null && specMinutes !== EXPECTED_INTERVAL_MINUTES) {
      violations.push({ surface: "probe-spec", reason: `spec 'schedule:' is '${input.spec.schedule}', expected '${EXPECTED_CADENCE}'` });
    } else if (input.spec.schedule === null && input.spec.reason === null) {
      violations.push({ surface: "probe-spec", reason: `spec declares no 'schedule:' (expected '${EXPECTED_CADENCE}')` });
    }
    if (input.spec.owner !== null && input.spec.owner !== EXPECTED_OWNER) {
      violations.push({ surface: "probe-spec", reason: `spec 'owner:' is '${input.spec.owner}', expected '${EXPECTED_OWNER}'` });
    } else if (input.spec.owner === null && input.spec.reason === null) {
      violations.push({ surface: "probe-spec", reason: `spec declares no 'owner:' (expected '${EXPECTED_OWNER}')` });
    }
  }

  // ── the runtime record's readback ─────────────────────────────────────────────────────────────
  const runtimeView = {
    read: input.runtime.ok,
    reason: input.runtime.ok ? null : input.runtime.reason,
    state: input.runtime.ok ? input.runtime.fact.state : null,
    owner: null as string | null,
    trigger: null as string | null,
    intervalMinutes: null as number | null,
    declarationSource: null as string | null,
    triggerState: null as string | null,
  };
  if (input.runtime.ok) {
    const id = scheduleIdentityOf(input.runtime.fact);
    if (id === null) {
      // The record was read, but it cannot answer the question — written before the identity was
      // emitted. That is NOT-EVALUATED (we cannot say whether it agrees), ⛔ not a disagreement.
      notEvaluated.push("runtime-record: the newest runtime Fact carries no owner/trigger/intervalMinutes — written before the identity was emitted, so the readback cannot be compared");
    } else {
      Object.assign(runtimeView, id);
      if (id.owner !== EXPECTED_OWNER) violations.push({ surface: "runtime-record", reason: `runtime owner is '${id.owner}', expected '${EXPECTED_OWNER}'` });
      if (id.intervalMinutes !== EXPECTED_INTERVAL_MINUTES) violations.push({ surface: "runtime-record", reason: `runtime cadence is '${id.trigger}' (${id.intervalMinutes}m), expected '${EXPECTED_CADENCE}'` });
    }
  } else {
    notEvaluated.push(`runtime-record: ${input.runtime.reason}`);
  }

  // A `failed`/`disabled` runtime is NOT a contract agreement (⛔ "the declarations agree" must not be
  // readable while the schedule is not operating). `not-due` and `ran` are the healthy classes.
  if (outcome === "failed") {
    violations.push({ surface: "runtime-record", reason: `the newest exercised round is 'failed': ${input.runtime.ok ? input.runtime.fact.reason : ""}` });
  }

  return {
    ok: violations.length === 0 && notEvaluated.length === 0,
    outcome,
    effective: resolved.effective,
    rejected: resolved.rejected,
    surfaces: {
      config: { declared: configEntries.length, entries: configEntries },
      spec: input.spec,
      default: { present: defaultDecl !== null, trigger: defaultDecl?.trigger ?? null, intervalMinutes: defaultDecl ? intervalMinutesOf(defaultDecl.trigger) : null },
      runtime: runtimeView,
    },
    violations,
    notEvaluated,
    expected,
  };
}

// ── read the real surfaces (production path) ────────────────────────────────────────────────────

export interface ReadResult {
  reading: ContractReading;
}

export function readAndEvaluate(input: { root: string; pluginRoot: string; runtimeLog: string }): ReadResult {
  let configDecls: RoutineDecl[];
  let configError: string | null = null;
  try {
    configDecls = readRoutinesConfig(input.root);
  } catch (e) {
    // A config the reader cannot parse is NOT "no routines declared" (硬规则 3b).
    configDecls = [];
    configError = `config-unreadable:${(e as Error).message}`;
  }

  let spec: SpecDeclaration;
  let specError: string | null = null;
  try {
    // The spec's fail-closed contract FIRST (instrument / fallback / output_routing …). The two
    // declarations are read separately below because `readProbeSpec` returns a fixed view that does
    // not include `schedule` / `owner`.
    readProbeSpec(SUBJECT_PROBE, input.pluginRoot);
    const specText = fs.readFileSync(path.join(input.pluginRoot, "probes", `${SUBJECT_PROBE}.md`), "utf8");
    spec = readSpecDeclaration(specText);
  } catch (e) {
    spec = { readable: false, schedule: null, owner: null, reason: `spec-unreadable:${(e as Error).message}` };
    specError = `probe-spec-unreadable:${(e as Error).message}`;
  }

  const reading = evaluateContract({ configDecls, spec, runtime: readNewestRuntimeFact(input.runtimeLog) });
  for (const extra of [configError, specError]) {
    if (extra === null) continue;
    if (!reading.notEvaluated.includes(extra)) reading.notEvaluated.push(extra);
    reading.ok = false;
  }
  return { reading };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────

const USAGE = "[--root <workspace>] [--plugin-root <plugin>] [--runtime-log <file>] [--json]";

export function main(argv: string[]): number {
  const parsed = baseParseArgs(argv, {
    minArgs: 0,
    usage: USAGE,
    unknown: "reject",
    flags: {
      root: { type: "string" },
      "plugin-root": { type: "string" },
      "runtime-log": { type: "string" },
      json: { type: "boolean" },
    },
    help: "return",
    errors: "return",
  });
  if (parsed.help) { process.stdout.write(`usage: architecture-analysis-schedule-check.ts ${USAGE}\n`); return 0; }
  if (parsed.error) { process.stderr.write(`${parsed.error}\n`); return 2; }
  const rootFlag = parsed.flags.root;
  const pluginRootFlag = parsed.flags["plugin-root"];
  const runtimeLogFlag = parsed.flags["runtime-log"];
  const root = path.resolve(typeof rootFlag === "string" && rootFlag ? rootFlag : process.cwd());
  const pluginRoot = path.resolve(typeof pluginRootFlag === "string" && pluginRootFlag ? pluginRootFlag : path.join(root, "plugin"));
  const runtimeLog = path.resolve(typeof runtimeLogFlag === "string" && runtimeLogFlag ? runtimeLogFlag : path.join(root, ".quay", "quality-round.jsonl"));

  const { reading } = readAndEvaluate({ root, pluginRoot, runtimeLog });
  const evaluated = reading.notEvaluated.length === 0;
  const payload = {
    kind: "architecture-analysis-schedule-check",
    root,
    pluginRoot,
    runtimeLog,
    evaluated,
    notEvaluated: reading.notEvaluated,
    ...reading,
  };
  if (parsed.flags.json) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    const eff = reading.effective;
    process.stdout.write(`architecture-analysis-schedule-check  root=${root}\n`);
    process.stdout.write(`  expected: owner=${reading.expected.owner} cadence=${reading.expected.cadence}\n`);
    process.stdout.write(`  effective: ${eff ? `${eff.trigger} via ${eff.source} (owner ${eff.owner})` : "(none — nothing schedules it)"}\n`);
    process.stdout.write(`  config: ${reading.surfaces.config.entries.length ? reading.surfaces.config.entries.map((e) => `${e.name}(${e.trigger}${e.driven ? "" : ",rejected"})`).join(", ") : "(no declaration)"}\n`);
    for (const r of reading.rejected) process.stdout.write(`  rejected: ${r.name} (${r.trigger}) — ${r.reason}\n`);
    process.stdout.write(`  spec: schedule=${String(reading.surfaces.spec.schedule)} owner=${String(reading.surfaces.spec.owner)}\n`);
    process.stdout.write(`  default: ${reading.surfaces.default.present ? String(reading.surfaces.default.trigger) : "(absent)"}\n`);
    process.stdout.write(`  runtime: ${reading.surfaces.runtime.read ? `${String(reading.surfaces.runtime.state)} owner=${String(reading.surfaces.runtime.owner)} trigger=${String(reading.surfaces.runtime.trigger)} source=${String(reading.surfaces.runtime.declarationSource)} triggerState=${String(reading.surfaces.runtime.triggerState)}` : `(unread: ${String(reading.surfaces.runtime.reason)})`}\n`);
    process.stdout.write(`  outcome: ${reading.outcome}\n`);
    for (const v of reading.violations) process.stdout.write(`  VIOLATION [${v.surface}] ${v.reason}\n`);
    for (const n of reading.notEvaluated) process.stdout.write(`  NOT-EVALUATED ${n}\n`);
    process.stdout.write(`  ${!evaluated ? "NOT-EVALUATED" : reading.ok ? "PASS" : "FAIL"}\n`);
  }

  // Three-valued exit (硬规则 3b): "could not read a surface" is its OWN code — ⛔ never 0 (which would
  // read as "checked and clean") and ⛔ never 1 (which would read as "read everything, it disagrees").
  if (!evaluated) return 3;
  if (!reading.ok) return 1;
  // A classifier shape this check does not know must not exit 0.
  if (reading.outcome.startsWith("not-evaluated:")) return 1;
  return 0;
}

if (isDirectEntrySafe("architecture-analysis-schedule-check")) process.exit(main(process.argv));
