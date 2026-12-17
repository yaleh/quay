// loop-section-config.ts — THE single reader for a `loop.<section>:` block of `.quay/config.yml`.
//
// WHY THIS EXISTS (task gap-routine-semantic-dedup-scan-discovery-config-reader-template, routine
// `semantic-dedup-scan`, finding `discovery-config-reader-template`, runId
// `semantic-dedup-scan-1793943196283`): FOURTEEN `read*Config(workspaceRoot)` functions across TEN
// files carried a BYTE-IDENTICAL 1154-char envelope — open `.quay/config.yml`, parse it, walk
// `loop:`, extract the section, hand it to a per-routine `parse*Section` — each copy differing only
// in (a) the loop key it names and (b) the parse callee it calls. Fourteen copies of a FAIL-CLOSED
// judgement is fourteen places a reader can drift into wearing the same face as "合格" (硬规则 3b),
// so the envelope now lives here ONCE and each routine keeps only what is genuinely its own: its
// section key and its parser.
//
// THE FAMILY (each call site is one line now): arch_discovery · discovery_method ·
// open_semantic_discovery · resource_diagnostic · design_evolution_readings · touches_relax ·
// cross_project_dogfood · architecture_review · arch_coverage_report · arch_cycle_report ·
// adr_enforcement_report · instrument_decay · host_readiness · throughput_ab_refresh.
// (The last two landed AFTER this module did — host_readiness 2026-12-10, throughput_ab_refresh
// 2026-12-12 — carrying fresh hand copies; 硬规则 5b: a same-family new copy is absorbed here, and
// the position test's file enumeration is what makes the next one red.)
//
// ⛔ THE RESIDUAL COPIERS, AND WHY THEY ARE NOT THIS TEMPLATE (硬规则 5b: the count, not a vague
// "elsewhere" — `plugin/test/loop-section-config.test.mjs` pins the exact file sets):
//   · `probe-routine.ts` (`loop.routines`) — a THROWING contract (fail-closed `throw`), not a
//     `{present, config, error}` verdict;
//   · `fan-in-push-lag-check.ts` (`loop.push_lag_threshold_ms`) — a `null | {ms} | {error}` sentinel;
//   · `suite-params.ts` (top-level `suite:`) and `carrier-retention.ts` (top-level `retention:`) —
//     not `loop.<section>` at all;
//   · `packages/quay/src/loop-params.ts` — the KERNEL side, which may not import plugin/scripts.
// A 13th `loop.<section>` tri-state reader copied by hand turns the position test red.
//
// THE CONTRACT THIS MODULE OWNS (and the call sites therefore stop re-deciding):
//   · absent (`present:false`) — no `.quay/config.yml`, or no `loop:` mapping, or no
//     `loop.<section>` key. DEFAULT OFF: the routine is simply not configured. This is a LEGAL
//     answer, not an error.
//   · fail-closed (`present:true` + `error`) — the file could not be READ (any errno other than
//     ENOENT), it is not valid YAML, or `loop:` is not a mapping. ⛔ An unreadable config must not
//     be shaped like "nobody declared the section": "I could not read it" and "it said no" are
//     different facts and stay different values (硬规则 3b).
//   · declared (`present:true`, `error:null`) — `config` is whatever the caller's parser returned
//     (`null` + the parser's own `error` when the section is present but invalid). The parser owns
//     field-level judgement; this module never inspects the section's contents.
//
// ORDER: `readLoopSectionRaw` (I/O) → `readLoopSectionConfig` (the join with one parser). A caller
// that needs the UNPARSED value (three-state loaders, e.g. `touches-relax-config.ts`) calls the raw
// reader; everyone else calls the join.
//
// ── SECOND EXTRACTION: the INNER body, not just the envelope ─────────────────────────────────────
// (task gap-routine-architecture-analysis-dup-interval-section-parser-family-11-sites-7-fi, routine
// `architecture-analysis`, finding `dup-interval-section-parser-family-11-sites-7-files`, runId
// `architecture-analysis-1797524354956`.) Moving the ENVELOPE here left the BODY behind: eleven
// `parse*Section` functions in seven files each re-decided the SAME seven judgements — not a mapping /
// `enabled` missing-or-not-boolean / `enabled:false` short-circuit / `interval` wrong type /
// `parseTrigger` threw / trigger is not `interval:<N>m` / below the floor — and each spelled the SAME
// six refusal strings. The copies were invisible to the old guard because it fingerprinted only the
// envelope's `'loop:' must be a mapping` string, so the copy that landed 2026-12-17
// (`report-refresh-routine.ts`, commit 1c1242047) and its siblings stayed green.
// `parseDeclaredRoutineSection` is that body, ONCE. Each call site keeps only what is genuinely its
// own: its section key, its floor, and the config object it builds from the resolved cadence.
// ⛔ What the grammar does NOT include, and why the call sites still decide it themselves:
//   · `interval_until` (discovery_method / open_semantic_discovery) — a rule about WHICH cadences are
//     legal, layered on top of the floor, not part of the interval grammar;
//   · the remaining per-field bounds (`max_ms`, `top_n`, `max_age_hours`, …) — different key sets;
//   · whether a DISABLED section carries the default cadence or `null` — a config-shape choice.
//
// ⛔ NOT the same thing as `worker-fan-in.ts`'s local `readLoopSection(dir)`, which returns the
// whole `loop:` MAPPING as `Record | null` for the test_command/test_output knobs. That name is
// taken; this module's exports are `readLoopSectionRaw` / `readLoopSectionConfig` /
// `parseDeclaredRoutineSection`.

import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { parseTrigger } from "./routine-scheduler.ts";

/** Workspace-relative path of the file every reader here opens. Spelled ONCE. */
export const LOOP_CONFIG_REL = path.join(".quay", "config.yml");

/** What a parser hands back for ONE declared section. `config:null` + `error` = declared but
 *  refused; the pair is never `config` AND `error` both set (the envelope does not re-judge it). */
export interface LoopSectionParseResult<T> {
  config: T | null;
  error: string | null;
}

/** The raw read: `present` = the section exists; `section` = its RAW value; `error` = a fail-closed
 *  reason. `present:false` covers BOTH "no config file at all" and "no `loop.<section>:` key" —
 *  the default-off posture. */
export interface LoopSectionRawRead {
  present: boolean;
  section: unknown | null;
  error: string | null;
}

/** The join a consumer reads: `{present, config, error}` — the shape every `read*Config` in
 *  plugin/scripts returns, so call sites did not change when the envelope moved here. */
export interface LoopSectionRead<T> {
  present: boolean;
  config: T | null;
  error: string | null;
}

/** The fail-closed prefix every read error carries, so a caller printing `error` says what it is. */
const FAIL_CLOSED = "FAIL-CLOSED: .quay/config.yml";

/** A section key is data supplied by the CALL SITE (a literal in the routine), never by a config
 *  file or a CLI flag — an empty one is a programming error, not a workspace condition, so it THROWS
 *  instead of being folded into a present/absent answer. */
function assertSectionKey(sectionKey: unknown): asserts sectionKey is string {
  if (typeof sectionKey !== "string" || sectionKey.trim() === "") {
    throw new Error(`readLoopSection: sectionKey must be a non-empty string (got ${JSON.stringify(sectionKey)})`);
  }
}

/** Read `<workspaceRoot>/.quay/config.yml`'s `loop.<sectionKey>`. Does NO judgement of the
 *  section's CONTENTS — that is the caller's parser, so the two can be tested apart. */
export function readLoopSectionRaw(workspaceRoot: string, sectionKey: string): LoopSectionRawRead {
  assertSectionKey(sectionKey);
  const configPath = path.join(workspaceRoot, LOOP_CONFIG_REL);
  let text: string;
  try {
    text = fs.readFileSync(configPath, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    // ENOENT is the ONLY erratum that means "there is no config file", i.e. the default-off
    // posture. Every other errno (EACCES, EISDIR, EIO …) means the file is THERE and we could not
    // read it — an unreadable config must never be reported as "nobody declared the section".
    if (code === "ENOENT") return { present: false, section: null, error: null };
    return { present: true, section: null, error: `${FAIL_CLOSED} could not be read — ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (e) {
    return { present: true, section: null, error: `${FAIL_CLOSED} is malformed YAML — ${(e as Error).message}` };
  }
  const loop = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).loop : undefined;
  if (loop === undefined || loop === null) return { present: false, section: null, error: null };
  if (typeof loop !== "object" || Array.isArray(loop)) {
    return { present: true, section: null, error: `${FAIL_CLOSED} 'loop:' must be a mapping` };
  }
  const raw = (loop as Record<string, unknown>)[sectionKey];
  if (raw === undefined || raw === null) return { present: false, section: null, error: null };
  return { present: true, section: raw, error: null };
}

/** The join: raw read, then ONE parser call when — and only when — the section is declared. A
 *  read error short-circuits: the parser is never handed `null` as though that were the section
 *  (⛔ "we could not read it" must not be parsed into "it said nothing"). */
export function readLoopSectionConfig<T>(
  workspaceRoot: string,
  sectionKey: string,
  parse: (raw: unknown) => LoopSectionParseResult<T>,
): LoopSectionRead<T> {
  const read = readLoopSectionRaw(workspaceRoot, sectionKey);
  if (read.error !== null) return { present: true, config: null, error: read.error };
  if (!read.present) return { present: false, config: null, error: null };
  const { config, error } = parse(read.section);
  return { present: true, config, error };
}

// ── the INNER body: one `loop.<section>:` declaration's grammar ────────────────────────────────────

/** What every declarative routine's section has to answer before its own keys are looked at, and
 *  the ONE cadence it resolves to. Three states, ⛔ never a boolean (硬规则 3): `disabled` is a
 *  DECLARATION an operator made, `refused` is a declaration the routine would not act on, and
 *  `enabled` carries the minutes. Collapsing `refused` into `disabled` would make a typo look
 *  like a deliberate kill switch (硬规则 3b). */
export type DeclaredRoutineSection =
  /** The section is present but the declaration is not usable. `error` names the exact key. */
  | { state: "refused"; error: string }
  /** `enabled:false` — the kill switch fired. The caller still assembles its routine (so the
   *  kill switch stays OBSERVABLE) and records `not-evaluated:disabled`. */
  | { state: "disabled" }
  /** A usable declaration: run every `minutes` minutes. */
  | { state: "enabled"; minutes: number };

/** What is genuinely each call site's own about the shared grammar. Everything else — the seven
 *  judgements and their six messages — is the same for every routine and lives in the parser. */
export interface DeclaredRoutineSectionSpec {
  /** The key as it is written after `loop:` (`"host_readiness"`). Used ONLY to build the refusal
   *  messages, which must name the key an operator has to go and edit. */
  sectionName: string;
  /** Refuse a declared cadence below this many minutes — the routine's own cost floor. */
  floorMinutes: number;
  /** One clause naming what a below-floor round COSTS. Appended to the refusal so the operator
   *  reads why the floor exists, not just a number. */
  floorReason: string;
  /** When set, an ENABLED section may omit `interval` and means this many minutes. When absent, an
   *  enabled section MUST declare `interval` — the grammar never invents a cadence the operator did
   *  not write (`enabled:true` with no `interval` is a bad declaration, not a default). */
  defaultMinutes?: number;
  /** Prefix every refusal with `FAIL-CLOSED: ` — for the reads the codebase treats as a fail-closed
   *  gate (host_readiness / report_refresh / throughput_ab_refresh). */
  failClosed?: boolean;
  /** An OPTIONAL shape check that runs on the MAPPING, after judgement 1 and before judgement 2 —
   *  for a routine that also refuses unknown keys. Return a refusal reason, or `null` to accept.
   *  ⛔ Why a hook instead of letting the caller re-do the "is it a mapping" branch: the mapping
   *  refusal is judgement 1, and a caller that has to guard `Object.keys(rec)` re-writes it. */
  rejectShape?: (rec: Record<string, unknown>) => string | null;
}

/** Parse the DECLARATION GRAMMAR of one `loop.<section>:` mapping — the seven judgements every
 *  declarative routine used to re-implement by hand:
 *
 *    1. the section is a mapping                         → `refused`
 *    2. `enabled` is present and boolean                 → `refused`
 *    3. `enabled:false`                                  → `disabled` (short-circuit: the kill switch
 *       must work even when the other keys are absent or malformed)
 *    4. `interval` type (required, or optional w/ `defaultMinutes`) → `refused`
 *    5. `parseTrigger` accepts it                        → `refused` (ONE trigger grammar, ADR-004)
 *    6. the trigger is `interval:<N>m`, not every/on     → `refused`
 *    7. the cadence is at or above `floorMinutes`        → `refused` (never silently rounded)
 *
 *  ⛔ Does NO field-level judgement beyond the cadence: `rec` is only read for `enabled` and
 *  `interval`, so a caller's own keys are untouched and stay its own business. */
export function parseDeclaredRoutineSection(raw: unknown, spec: DeclaredRoutineSectionSpec): DeclaredRoutineSection {
  const bad = (why: string): DeclaredRoutineSection => ({
    state: "refused",
    error: `${spec.failClosed ? "FAIL-CLOSED: " : ""}loop.${spec.sectionName} ${why}`,
  });
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return bad(`must be a mapping (got ${Array.isArray(raw) ? "array" : raw === null ? "null" : typeof raw})`);
  }
  const rec = raw as Record<string, unknown>;
  if (spec.rejectShape) {
    const why = spec.rejectShape(rec);
    if (why !== null) return bad(why);
  }
  if (typeof rec.enabled !== "boolean") {
    return bad(`needs a boolean 'enabled' (got ${rec.enabled === undefined ? "missing" : JSON.stringify(rec.enabled)})`);
  }
  if (rec.enabled === false) return { state: "disabled" };
  const intervalOptional = spec.defaultMinutes !== undefined;
  if (intervalOptional && (rec.interval === undefined || rec.interval === null)) {
    return { state: "enabled", minutes: spec.defaultMinutes as number };
  }
  if (typeof rec.interval !== "string") {
    // Two wordings, kept apart on purpose: a REQUIRED interval is "missing" (nothing was written),
    // an OPTIONAL one that is present-but-wrong-type "must be a string". ⛔ Not one message — an
    // operator with `interval: 60` needs to be told which of the two they did.
    return intervalOptional
      ? bad(`'interval' must be a string of the form interval:<N>m (got ${JSON.stringify(rec.interval)})`)
      : bad(`needs an 'interval' string of the form interval:<N>m (got ${rec.interval === undefined ? "missing" : JSON.stringify(rec.interval)})`);
  }
  let trigger: { kind: string; minutes?: number };
  try {
    trigger = parseTrigger(rec.interval) as { kind: string; minutes?: number };
  } catch (e) {
    return bad(`invalid 'interval' — ${(e as Error).message}`);
  }
  if (trigger.kind !== "interval" || typeof trigger.minutes !== "number") {
    return bad(`'interval' must be interval:<N>m (got kind '${trigger.kind}')`);
  }
  if (trigger.minutes < spec.floorMinutes) {
    return bad(`interval ${trigger.minutes}m is below the ${spec.floorMinutes}m floor — ${spec.floorReason}`);
  }
  return { state: "enabled", minutes: trigger.minutes };
}
