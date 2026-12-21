#!/usr/bin/env node --experimental-strip-types
// coldstart-carrier-routine.ts — the STANDING PRODUCER of the GOAL-920 cold-start carrier
// (`.quay/report-goal-920-coldstart.json`) that AC-994 evaluates every round
// (task gap-meta-coldstart-carrier-standby-routine-missing).
//
// ── THE DEFECT THIS CLOSES ──────────────────────────────────────────────────────────────────────
// The producer already exists and is measured: `plugin/scripts/coldstart-warmup-carrier.ts`
// (`--run` executes the whole protocol once — ~55s wall, 2 real model calls, `evaluated:true` on
// 2026-12-19 per task gap-meta-coldstart-warmup-carrier-2). What was missing is a CALLER: the driver
// carried no `coldstart` reference at all (`grep -c coldstart plugin/scripts/quality-gate-driver.ts`
// returns no match; positive control — the same pattern matches its sibling `report-refresh` in the
// same file), and every write of the carrier was a human/agent typing `--run`. The carrier is
// WORKSPACE-LOCAL RUNTIME STATE (gitignored), so a worker can only ever produce it inside its own
// worktree — the production workspace root never sees it. That is half of the mechanism behind
// AC-994's 19 consecutive `not-evaluated` rounds: not "the capability is absent", but "nothing runs
// the capability here".
//
// ⛔ THIS MODULE IS NOT A SECOND PRODUCER. It composes no carrier document and derives no reading of
// its own: it (a) decides whether a round is due, (b) INVOKES the existing producer, and (c) READS
// THE CARRIER BACK through the producer's own reader (`readColdstartCarrier`) so the judgement is
// made on the bytes that landed, not on the round's intent (硬规则 4c). The single producer stays
// single: `PRODUCER_REPO_REL` below is the ONLY name that can produce this carrier, and the test
// pins it to the module this routine imports.
//
// ── THE ROUND, IN ORDER (every early return names WHICH gate stopped it) ────────────────────────
//   ① a malformed `loop.coldstart_carrier:` section        ⇒ `failed`, zero run
//   ② `enabled:false` (kill switch)                        ⇒ `not-evaluated:disabled`, zero run
//   ③ halted                                               ⇒ `not-evaluated`, zero run
//   ④ the carrier is a real measurement, YOUNGER than the interval, DECLARES THIS routine's cadence
//      (`producerBinding.intervalMinutes`), AND its `producerBinding.producerSha` IS the producer on
//      disk (the `git hash-object` of the very module this routine would run, read AT THIS ROUND)
//                                                           ⇒ `verified`, action `current`, zero run
//      (somebody else's `--run` already refreshed it; a second 55s / 2-model-call protocol buys
//       nothing)
//      ⛔ age + cadence alone are NOT sufficient (task gap-meta-runcoldstartcarrierround): a carrier
//      produced by OLDER code stays young, evaluated and cadence-declaring for a whole interval, so
//      the round would answer 「the mechanism keeps this current」 while the readings every criterion
//      evaluates were measured by code that no longer exists. The identity is read through the
//      producer's OWN `readProducerSha` (ONE definition of the hash — ⛔ not a second `git hash-object`
//      call site here). A carrier whose declared sha is missing, unreadable, or different from the
//      producer on disk FALLS THROUGH to the due/run path: identity unproven is not identity
//      confirmed (硬规则 3b), and the mismatch stays observable as `producerShaMatches:false` in the
//      Fact.
//   ④c the carrier's `kind:"operator-supplied"` root set IS the set declared NOW
//      (`loop.coldstart_carrier.workspaces:`, resolved against this workspace) — AC-1020. A changed
//      (or removed) declaration means nothing has re-measured the carrier under it yet, so the
//      carrier is not 「current」 and the round runs; the mismatch stays observable as
//      `declarationMatchesCarrier:false` with both sides recorded. ⛔ Two independent clauses: a
//      producer refresh (④b) and a declaration change (④c) both force a re-measure.
//      With NOTHING declared the routine keeps the producer's fixture twins and the Fact / the
//      carrier's own reasons say 「no real project roots declared (fixtures only)」 — ⛔ never silent.
//   ⑤ inside the durable window, UNLESS the producer identity is a NEW observation
//                                                           ⇒ `not-evaluated:not-due`, zero run
//      THE STATE-CHANGE BYPASS (AC-1023, task gap-coldstart-carrier-producer-identity-forces-
//      remeasure): a `mismatch` / `carrier-unbound` identity reading is a STATE CHANGE, so the FIRST
//      time a given reading (state + declared sha + on-disk sha) is seen it bypasses ⑤ ONCE and the
//      round re-measures. Without it the mismatch ④b just measured is discarded by a pure interval
//      gate — measured 2026-12-20 on the production carrier: `producerSha` `1f5687…` vs on-disk
//      `cad127…` (mismatch since 05:09Z), last attempt 1060m earlier, 1440m still to wait ⇒ every
//      round answers `not-due` and the stale carrier stays unjudgeable for ~13.5h. The signature is
//      stamped next to the attempt, so the SAME reading never bypasses twice: a persistently failing
//      producer still costs at most ONE extra spawn per new producer blob (the AC-977 discipline).
//      The SAME identity reading also feeds the routine's SECOND due clock (`RoutineSpec.forceDue`):
//      the driver invokes a routine only when its interval says so, so a bypass living only inside
//      the round body is UNREACHABLE in production (the measured 8.5h zero-re-measure defect, task
//      gap-goal918-carrier-remeasure-invocation-interval-gate). The predicate spawns no producer and
//      writes nothing.
//   ⑥ invoke the producer once, then read the carrier back:
//        · the invocation throws                             ⇒ `failed:<the error>`
//        · the producer wrote nothing (its own NOT-EVALUATED arm — CLI exit 3)
//                                                            ⇒ `failed:<the producer's reason>`
//        · carrier absent / unreadable after the run          ⇒ `failed:carrier-absent|carrier-unreadable`
//        · carrier present but `evaluated:false`              ⇒ `failed:<the carrier's own reason>`
//          (the protocol ran; its readings do not hold. ⛔ never 「written ⇒ done」, 硬规则 3b)
//        · carrier present and `evaluated:true`               ⇒ `verified`, action `refreshed`
//      The durable window is advanced on EVERY ATTEMPT, success or failure (the sibling
//      `report-refresh` / `throughput-ab-refresh` policy, same reason): the window is a RATE LIMITER,
//      not a success ledger. A round that fails is retried once per interval; advancing only on
//      success would turn a persistent failure into a duty cycle — a 55s, 2-model-call protocol on
//      EVERY driver round.
//
// ── WHY DEFAULT-ON IS A TRACKED DEMAND, NOT A CONFIG SECTION ───────────────────────────────────
// The sibling `report-refresh` cannot use "the carrier exists" as its declaration, because the
// carrier's ABSENCE is the defect. The same holds here, so the assembly input is the TRACKED WRITER
// OF THE QUESTION: a `goals/*.md` criterion whose `criterion:` (the command the goal store runs)
// names `CARRIER_REL` — today `goals/AC-994-*.md`. That is a tracked declaration (a task branch can
// carry it; a gitignored `.quay/config.yml` cannot), it is workspace-specific (a third-party host's
// `goals/` never names this carrier ⇒ no routine is assembled there and no GOAL-920 artifact is
// written into someone else's workspace), and it is exactly the condition that makes a standing
// producer necessary: *some criterion evaluates this path every round*.
// `loop.coldstart_carrier:` exists only to tune the cadence or to switch the routine off, and a
// declared section is ALWAYS observable (disabled / failed readings).
//
// ── THE CADENCE IS DERIVED FROM THE PRODUCER'S MEASURED COST (⛔ no magic number) ───────────────
// Measured cost of ONE full protocol run: ~55s wall for the producer itself (75s end-to-end for the
// first real round through this routine — fixture writes + report included) and 2 real model calls
// (the production arm's launcher call and the formal report's map/reduce), task
// gap-meta-coldstart-warmup-carrier-2, 2026-12-19. AC-994's criterion carries NO freshness term — it
// asks whether the carrier PROVES the measured multi-workspace/resumable/partial-safe protocol, not
// whether it did so recently — so the cadence is bounded by COST, not by a staleness budget: one
// re-measure per day (1440m) costs at most 2 model calls and ~1 minute of wall per day, i.e. roughly
// one interactive request, and still notices a regression within a day. The FLOOR (60m) is where that
// stops being routine: at the floor the producer already costs 48 model calls and ~60 minutes of wall
// per day (48 × the 75s end-to-end round), and a mistyped `interval: 1m` would be 2880 calls/day. Both
// numbers are the producer's own measured cost, not a preference.
//
// ── WHAT IT DOES NOT DO ────────────────────────────────────────────────────────────────────────
// ⛔ No task write, no status flip, no goal adjudication: whether the carrier's readings satisfy
// AC-994 is the goal driver's question; a round only records what it found. ⛔ Not on the fan-in /
// scoped-gate / suite hot path: one round spawns a 55s protocol with real model calls.
//
// CLI (the same code path the routine body uses, so "it ran" and "it was scheduled" never diverge):
//   node --experimental-strip-types plugin/scripts/coldstart-carrier-routine.ts \
//     [--root <workspace>] [--json] [--no-run]
// exit 0 = the carrier is a verified measurement (refreshed or already current)
// exit 1 = the round ran but the carrier is NOT evaluated / absent / unreadable (a named reason)
// exit 2 = usage error
// exit 3 = NOT-EVALUATED (disabled / halted / not due — ⛔ never folded into 0)

import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { isDue } from "./routine-scheduler.ts";
import { stampFactOutcome, type Fact, type RoutineForceDueReading, type RoutineSpec } from "./driver-runtime.ts";
import { ROUTINE_LAST_RUN_REL, readLastRunMap, writeLastRun } from "./probe-routine.ts";
import { isDirectEntry, makeRoutineFact, runRoutineRoundCli } from "./gate-script-base.ts";
import { readLoopSectionConfig, parseDeclaredRoutineSection } from "./loop-section-config.ts";
// The durable window's producer-identity state-change helpers (task gap-goal918-producer-identity-
// bypasses-durable-window, AC-977). IMPORTED, ⛔ never copied: the read-modify-write of the two
// `@producer_identity` keys has ONE implementation, and each routine passes its OWN name explicitly
// (their defaults bind to the sibling's name at definition time).
import {
  producerIdentityBypassesWindow,
  readProducerIdentityAttempt,
  recordProducerIdentityAttempt,
} from "./throughput-ab-refresh-routine.ts";
import type { ColdstartOptions, ColdstartRead, ColdstartResult } from "./coldstart-warmup-carrier.ts";

/** The routine's name — ONE key in `.quay/routine-last-run.json` (a shared map; names never collide). */
export const ROUTINE_NAME = "coldstart-carrier";

/** The ONE producer of this carrier. Written here ONCE and pinned to the module this routine
 *  dynamically imports by the test (a second literal would drift silently). */
export const PRODUCER_REPO_REL = "plugin/scripts/coldstart-warmup-carrier.ts";

/** The carrier AC-994 evaluates. Runtime state, gitignored per-carrier (`.gitignore`). Pinned to the
 *  producer's own `COLDSTART_CARRIER_FILE` by the test — ⛔ not re-derived at run time (no heavy
 *  module import at load time: the driver loads this file on every start). */
export const CARRIER_REL = path.posix.join(".quay", "report-goal-920-coldstart.json");

/** Default cadence: one re-measure per day. Derived in the header from the producer's measured cost
 *  (~55s + 2 real model calls per run); a declared `interval` may raise or lower it. */
export const DEFAULT_INTERVAL_MINUTES = 1440;

/** The floor stops a mistyped `interval:1m` from running a 55s / 2-model-call protocol every round
 *  (48 calls + ~44 min of wall per day at the floor; 2880 calls/day at 1m). */
export const INTERVAL_FLOOR_MINUTES = 60;

const MINUTE_MS = 60_000;

// ── the producer module (loaded LAZILY: it statically imports the quay source graph, which the
//    driver's own startup must not pay for; ⛔ never a second implementation) ────────────────────

type ProducerModule = typeof import("./coldstart-warmup-carrier.ts");
let producerModulePromise: Promise<ProducerModule> | null = null;

/** The ONE import site of the producer. A failure here is a NAMED `failed` round, never a silent
 *  `verified`: an unreadable producer is not an absent one (硬规则 3b). */
async function producerModule(): Promise<ProducerModule> {
  producerModulePromise ??= import("./coldstart-warmup-carrier.ts");
  return producerModulePromise;
}

/** The DEFAULT producer invocation — the real `runColdstartCarrier` with the whole protocol.
 *  `extra` is the DECLARED input of this round (the operator's `loop.coldstart_carrier.workspaces:`
 *  list) plus a TEST seam (the suite must not spend the producer's real model calls); production
 *  passes the declaration, never nothing. `root`/`intervalMinutes` are applied LAST so a seam can
 *  never redirect the write away from the workspace under judgement. */
export async function invokeProducer(
  root: string,
  intervalMinutes: number,
  extra: Partial<ColdstartOptions> = {},
): Promise<ColdstartResult> {
  const producer = await producerModule();
  return producer.runColdstartCarrier({ ...extra, root, intervalMinutes });
}

/** The DEFAULT carrier read — the PRODUCER'S OWN reader (`readColdstartCarrier`), so this module
 *  never decides what a valid carrier document is. Three states (`ok`/`absent`/`unreadable`) stay
 *  apart; ⛔ `unreadable` is never folded into `absent`. */
export async function readProducerCarrier(root: string): Promise<ColdstartRead> {
  const producer = await producerModule();
  return producer.readColdstartCarrier(root);
}

/** The producer's identity ON DISK, read at THIS round — through the producer's OWN
 *  `readProducerSha` (the ONE site that knows what `producerSha` means: `git hash-object` of the
 *  producer module; ⛔ not a second hash expression here, which would drift the moment the binding
 *  changes). The hash is of the module THIS routine imports — i.e. exactly the file a run at the end
 *  of this round would execute — so 「same producer」 compares the CODE, not a path.
 *
 *  `sha:null` (git could not run / exited non-zero / printed something that is not a 40-hex blob id)
 *  is NOT 「no producer」 and NOT 「matches」: gate ④ refuses to answer `current` on it (硬规则 3b/6). */
export async function producerIdentityOnDisk(): Promise<{ sha: string | null; reason: string | null }> {
  const producer = await producerModule();
  return producer.readProducerSha();
}

// ── config: `.quay/config.yml` `loop.coldstart_carrier:` (the OPTIONAL tuning/kill-switch face) ──

export interface ColdstartCarrierConfig {
  enabled: boolean;
  intervalMinutes: number;
  /** The DECLARED real project roots the production arm must read across (AC-1020). Paths are
   *  ABSOLUTE here: `readColdstartCarrierConfig` resolves relative entries against the workspace
   *  root, so the round and the producer compare one spelling. `undefined` ⇔ nothing declared (the
   *  producer falls back to its fixture twins and NAMES that in the carrier's reasons). */
  workspaces?: string[];
}
export interface ColdstartCarrierConfigRead {
  present: boolean;
  config: ColdstartCarrierConfig | null;
  error: string | null;
}

/** Parse ONE `loop.coldstart_carrier:` section. `enabled` is REQUIRED and boolean (the family's
 *  grammar — a section that cannot say whether it is on is a bad declaration, not a default);
 *  `interval` is OPTIONAL and, when present, must be `interval:<N>m` with N >= the floor. The seven
 *  judgements live ONCE in `parseDeclaredRoutineSection`; this call site keeps only its section key,
 *  its floor, and the config object it builds from the resolved cadence. */
export function parseColdstartCarrierSection(raw: unknown): { config: ColdstartCarrierConfig | null; error: string | null } {
  const declared = parseDeclaredRoutineSection(raw, {
    sectionName: "coldstart_carrier",
    floorMinutes: INTERVAL_FLOOR_MINUTES,
    floorReason: "one run is a ~55s protocol carrying 2 real model calls, so a below-floor cadence is refused, not silently rounded",
    defaultMinutes: DEFAULT_INTERVAL_MINUTES,
    failClosed: true,
    // `workspaces` is the OPTIONAL declaration of the REAL project roots the production arm must
    // read across (AC-1020). Present ⇒ a NON-EMPTY array of non-empty strings; anything else is
    // refused by NAME (与 `interval` 同族 fail-closed) — ⛔ never silently ignored, because a
    // dropped declaration is indistinguishable from "fixtures are enough".
    rejectShape: (rec) => {
      if (rec.workspaces === undefined || rec.workspaces === null) return null;
      if (!Array.isArray(rec.workspaces)) return `'workspaces' must be a non-empty array of paths (got ${typeof rec.workspaces})`;
      if (rec.workspaces.length === 0) return "'workspaces' must be a non-empty array of paths (got an empty array)";
      for (let i = 0; i < rec.workspaces.length; i += 1) {
        const entry = rec.workspaces[i];
        if (typeof entry !== "string" || entry.trim() === "") return `'workspaces[${i}]' must be a non-empty path string (got ${JSON.stringify(entry)})`;
      }
      return null;
    },
  });
  if (declared.state === "refused") return { config: null, error: declared.error };
  // The declared roots travel UNRESOLVED here (this parser sees no workspace root); the config
  // reader below resolves them against the workspace. A disabled section still carries them so
  // "what was declared" stays readable even with the kill switch on.
  const workspaces = Array.isArray((raw as Record<string, unknown> | null)?.workspaces)
    ? ((raw as Record<string, unknown>).workspaces as string[]).map((p) => p.trim())
    : undefined;
  const withWorkspaces = workspaces === undefined ? {} : { workspaces };
  // A DISABLED section still carries a cadence: "off" is a declaration an operator made, ⛔ not the
  // same shape as "declared but unusable" (硬规则 3b).
  if (declared.state === "disabled") return { config: { enabled: false, intervalMinutes: DEFAULT_INTERVAL_MINUTES, ...withWorkspaces }, error: null };
  return { config: { enabled: true, intervalMinutes: declared.minutes, ...withWorkspaces }, error: null };
}

/** Read `.quay/config.yml` `loop.coldstart_carrier:`. No config file / no `loop:` / no section ⇒
 *  `present:false` (this is NOT "off" — the demand reading below may still assemble the routine).
 *  Malformed YAML or a bad section ⇒ `present:true` + `error` (fail-closed, and OBSERVABLE).
 *
 *  `workspaces` entries are resolved HERE, against the workspace root (a relative declaration in
 *  `.quay/config.yml` means "relative to this workspace"), so the round, the comparison against the
 *  carrier, and the producer all speak ONE spelling. */
export function readColdstartCarrierConfig(workspaceRoot: string): ColdstartCarrierConfigRead {
  const read = readLoopSectionConfig(workspaceRoot, "coldstart_carrier", parseColdstartCarrierSection);
  if (read.config === null || read.config.workspaces === undefined) return read;
  return {
    ...read,
    config: { ...read.config, workspaces: read.config.workspaces.map((entry) => path.resolve(workspaceRoot, entry)) },
  };
}

// ── demand: a tracked goal criterion that READS the carrier ──────────────────────────────────────

export type CarrierDemandState = "present" | "absent" | "unreadable";
export interface ColdstartCarrierDemandRead {
  state: CarrierDemandState;
  /** The goal records whose criterion names the carrier (file names under `goals/`). */
  files: string[];
  reason: string | null;
}

/** Does any TRACKED goal criterion evaluate the carrier this routine produces?
 *
 *  Three states, ⛔ never collapsed: a `goals/` directory that could not be read must not read as
 *  "nobody needs the carrier" (硬规则 3b) — it records `unreadable` with the errno. A goal file
 *  whose frontmatter cannot be parsed is ALSO unreadable (an unreadable declaration is not an absent
 *  one). A `goals/` directory that does not exist at all is `absent`: a workspace with no goal layer
 *  has no criterion to make stale. */
export function readColdstartCarrierDemand(root: string): ColdstartCarrierDemandRead {
  const goalsDir = path.join(root, "goals");
  let names: string[];
  try {
    names = fs.readdirSync(goalsDir).filter((n) => n.endsWith(".md")).sort();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { state: "absent", files: [], reason: `no goals/ directory under ${root}` };
    return { state: "unreadable", files: [], reason: `goals/ could not be read — ${(e as Error).message}` };
  }
  if (names.length === 0) return { state: "absent", files: [], reason: "goals/ holds no .md records" };
  const hits: string[] = [];
  for (const name of names) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(goalsDir, name), "utf8");
    } catch (e) {
      return { state: "unreadable", files: [], reason: `${name} could not be read — ${(e as Error).message}` };
    }
    if (!text.includes(CARRIER_REL)) continue;
    // The path must be in the CRITERION the goal store runs, not in an origin/expect paragraph: a
    // prose mention is not a reader (硬规则 2 — position, not keyword).
    let criterion: unknown;
    try {
      if (!text.startsWith("---")) continue;
      const end = text.indexOf("\n---", 3);
      if (end < 0) continue;
      criterion = (parseYaml(text.slice(3, end)) as Record<string, unknown> | null)?.criterion;
    } catch (e) {
      return { state: "unreadable", files: [], reason: `${name}: frontmatter is unparseable — ${(e as Error).message}` };
    }
    if (typeof criterion === "string" && criterion.includes(CARRIER_REL)) hits.push(name);
  }
  if (hits.length === 0) return { state: "absent", files: [], reason: `no goals/*.md criterion reads ${CARRIER_REL}` };
  return { state: "present", files: hits, reason: null };
}

// ── the carrier reading (three states + the freshness the round needs) ──────────────────────────

/** Milliseconds since the carrier was written, or `null` when that cannot be read (absent /
 *  unreadable / no parseable `generatedAt`). ⛔ `null` is NOT 「old」 and NOT 「fresh」 — the caller
 *  records it as an unevaluated freshness, never as a value that happens to compare favourably. */
function carrierAgeMs(read: ColdstartRead, now: number): number | null {
  const at = read.carrier?.generatedAt;
  if (read.state !== "ok" || typeof at !== "string") return null;
  const parsed = Date.parse(at);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, now - parsed);
}

/** The cadence the carrier DECLARES (`producerBinding.intervalMinutes`); `null` = nothing external
 *  scheduled it (a one-shot `--run`), so it must not be read as 「the mechanism keeps this current」. */
function declaredInterval(read: ColdstartRead): number | null {
  const value = read.carrier?.producerBinding?.intervalMinutes;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** One spelling for a workspace root: the `realpath` when it exists (the coordinator records
 *  `realRoot`, so a symlinked declaration must compare equal), otherwise the resolved path. */
function normalizeRoot(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** Set equality over roots — ORDER and DUPLICATES are not part of the claim. */
function sameRootSet(left: string[], right: string[]): boolean {
  const a = [...new Set(left.map(normalizeRoot))].sort();
  const b = [...new Set(right.map(normalizeRoot))].sort();
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** The roots a carrier claims it really read across (`kind:"operator-supplied"` rows only —
 *  `generated-fixture` rows are the fallback, NOT the declaration's answer). */
function carrierOperatorRoots(read: ColdstartRead): string[] {
  const rows = read.carrier?.warmup?.workspaces;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((w) => w !== null && typeof w === "object" && (w as { kind?: unknown }).kind === "operator-supplied")
    .map((w) => String((w as { root?: unknown }).root ?? ""));
}

// ── THE PRODUCER IDENTITY — ONE READING, THREE GATES ────────────────────────────────────────────
// `producerBinding.producerSha` is a claim about the PAST. The carrier is still young,
// `evaluated:true` and cadence-declaring for a whole interval AFTER the producer source changes, so
// this is the only reading that separates 「this mechanism measured it」 from 「the readings were
// measured by a producer that is no longer on disk」. ONE function answers it, and all THREE gates
// that must agree read it: ④b's `current` verdict, ⑤'s durable-window bypass, and the driver's
// `forceDue` second clock. A second copy would let 「forced」 and 「the round's own verdict」 disagree
// (硬规则 5b); a second `git hash-object` site would drift the moment the binding changed.
//
// FOUR values, never a boolean (硬规则 3): `unavailable` (the carrier cannot be read, or the
// producer on disk cannot be hashed) is NEITHER a match NOR a mismatch — it must never fabricate a
// due-ness, and 「could not judge」 must stay readable as its own shape (硬规则 3b).
export type ColdstartProducerIdentityState = "match" | "mismatch" | "carrier-unbound" | "unavailable";

export interface ColdstartProducerIdentityReading {
  state: ColdstartProducerIdentityState;
  /** The sha the carrier CLAIMS; `null` unless the document declares a string. */
  declaredSha: string | null;
  /** The sha of the producer on disk AT THIS ROUND; `null` = it could not be read. */
  onDiskSha: string | null;
  /** WHY this is not a match — `null` ONLY for `match`. */
  reason: string | null;
}

/** THE ONE identity reading. `known` is the carrier this round ALREADY read (⛔ never a second disk
 *  read per gate); the on-disk side comes through the producer's OWN `readProducerSha` (default
 *  `producerIdentityOnDisk`) — ⛔ no second `git hash-object` call site here. Never throws: an
 *  unreadable carrier or an unhashable producer is the `unavailable` VALUE. */
export async function readColdstartProducerIdentity(
  root: string,
  readCarrierFn: (root: string) => Promise<ColdstartRead>,
  readProducerShaFn: () => Promise<{ sha: string | null; reason: string | null }>,
  known?: ColdstartRead,
): Promise<ColdstartProducerIdentityReading> {
  let carrier: ColdstartRead;
  try {
    carrier = known ?? (await readCarrierFn(root));
  } catch (e) {
    return { state: "unavailable", declaredSha: null, onDiskSha: null, reason: `the carrier could not be read — ${(e as Error).message}` };
  }
  if (carrier.state !== "ok" || carrier.carrier === null) {
    return {
      state: "unavailable", declaredSha: null, onDiskSha: null,
      reason: `the carrier is ${carrier.state} — its producer binding cannot be read (${carrier.reason ?? "no reason recorded"})`,
    };
  }
  const declaredRaw = carrier.carrier.producerBinding?.producerSha;
  const declared = typeof declaredRaw === "string" ? declaredRaw : null;
  let onDisk: { sha: string | null; reason: string | null };
  try {
    onDisk = await readProducerShaFn();
  } catch (e) {
    return { state: "unavailable", declaredSha: declared, onDiskSha: null, reason: `the producer identity could not be read — ${(e as Error).message}` };
  }
  // Identity unproven is not identity confirmed: an unreadable producer hash is UNAVAILABLE even
  // when the carrier claims nothing (硬规则 3b).
  if (onDisk.sha === null) {
    return { state: "unavailable", declaredSha: declared, onDiskSha: null, reason: onDisk.reason ?? "the producer on disk could not be hashed" };
  }
  if (declared === null) {
    return { state: "carrier-unbound", declaredSha: null, onDiskSha: onDisk.sha, reason: `the carrier declares no producerBinding.producerSha (the producer on disk is ${onDisk.sha})` };
  }
  if (declared === onDisk.sha) return { state: "match", declaredSha: declared, onDiskSha: onDisk.sha, reason: null };
  return { state: "mismatch", declaredSha: declared, onDiskSha: onDisk.sha, reason: `the carrier declares producerSha=${declared} but the producer on disk is ${onDisk.sha}` };
}

/** Does this identity reading force a re-measure? ⛔ `unavailable` does NOT: 「could not judge」 is
 *  never 「the producer changed」 (硬规则 3b), so it falls back to the interval exactly as before. */
export function coldstartProducerIdentityForcesRemeasure(state: ColdstartProducerIdentityState): boolean {
  return state === "mismatch" || state === "carrier-unbound";
}

/** The signature of an identity reading that FORCES a re-measure: the state plus BOTH shas.
 *  `null` ⇔ it does not force (so there is no bypass to stamp). Either side moving — a new producer
 *  blob on disk, or a carrier re-declaring a different sha — is a NEW observation and bypasses ⑤
 *  once. ⛔ NOT one key per blob: the value is stored in the two BOUNDED keys owned by
 *  `recordProducerIdentityAttempt` (shared with the sibling, one implementation). */
export function coldstartProducerIdentitySignature(reading: ColdstartProducerIdentityReading): string | null {
  if (!coldstartProducerIdentityForcesRemeasure(reading.state)) return null;
  return `producerIdentity=${reading.state} declared=${String(reading.declaredSha)} onDisk=${String(reading.onDiskSha)}`;
}

// ── the round ────────────────────────────────────────────────────────────────────────────────────

export interface ColdstartCarrierRunOptions {
  /** Workspace root: the carrier lives at `<root>/<CARRIER_REL>` and the durable window at
   *  `<root>/<ROUTINE_LAST_RUN_REL>` (⛔ never the driver process's cwd). */
  root: string;
  read: ColdstartCarrierConfigRead;
  /** Round context — `halted` gates the SPAWN, not the routine track. */
  halted?: boolean;
  /** Seams: the clock, the durable-window path, the producer invocation and the carrier reader. */
  now?: () => number;
  lastRunPath?: string;
  /** The producer seam receives the SAME declared input (`Partial<ColdstartOptions>`) the default
   *  invocation would hand `runColdstartCarrier` — so a spy asserts what the producer really got
   *  (⛔ not a re-derivation in the test). */
  runProducer?: (root: string, intervalMinutes: number, options: Partial<ColdstartOptions>) => Promise<ColdstartResult>;
  /** Merged into the DEFAULT producer invocation only (a test seam; production passes none). */
  producerOptions?: Partial<ColdstartOptions>;
  readCarrier?: (root: string) => Promise<ColdstartRead>;
  /** Seam for the producer identity on disk (default: the producer's own `readProducerSha`). */
  readProducerSha?: () => Promise<{ sha: string | null; reason: string | null }>;
}

const fact = makeRoutineFact(ROUTINE_NAME);

function lastRunPathOf(opts: ColdstartCarrierRunOptions): string {
  return opts.lastRunPath ?? path.join(opts.root, ROUTINE_LAST_RUN_REL);
}

/** ONE due round. Order is the point: config → kill switch → halt → current → durable window → the
 *  run. Every early return names WHICH gate stopped it, so "disabled", "not due", "halted",
 *  "current" and "ran" never share a shape. */
export async function runColdstartCarrierRound(opts: ColdstartCarrierRunOptions): Promise<Fact> {
  const now = opts.now ?? Date.now;
  const started = now();
  const root = opts.root;
  const read = opts.read;
  // THE DECLARED REAL ROOTS (AC-1020): an absolute, resolved list or `null`. This is the ONLY way
  // the production arm learns which real project roots to read across — ⛔ never a hardcoded host
  // path (that would be a literal that is "unlimited" on one machine and a real limit on another).
  const declaredWorkspaces = read.config?.workspaces ?? null;
  // The ONE declared input the producer receives. `producerOptions` is a TEST seam merged UNDER the
  // declaration (a test cannot accidentally override what the operator declared).
  const producerInput: Partial<ColdstartOptions> = {
    ...(opts.producerOptions ?? {}),
    ...(declaredWorkspaces === null ? {} : { workspaces: declaredWorkspaces }),
  };
  const runProducer = opts.runProducer ?? ((r: string, minutes: number) => invokeProducer(r, minutes, producerInput));
  const readCarrierFn = opts.readCarrier ?? readProducerCarrier;
  const readProducerShaFn = opts.readProducerSha ?? producerIdentityOnDisk;
  const base: Record<string, unknown> = {
    enabled: read.config?.enabled === true,
    intervalMinutes: read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES,
    carrier: CARRIER_REL,
    producer: PRODUCER_REPO_REL,
    declaredWorkspaces,
  };

  // ① a bad declaration is `failed` (fail-closed), never a silent default.
  if (read.error) return stampFactOutcome(fact("failed", { ...base, action: "failed" }, `config invalid — ${read.error} (nothing ran)`), "failed");
  // ①b a declaration that names FEWER THAN TWO roots cannot carry a multi-workspace reading: it is
  //    refused BY NAME and the producer is never invoked (⛔ not silently widened to fixtures, ⛔ not
  //    mixed with one generated twin).
  if (declaredWorkspaces !== null && declaredWorkspaces.length < 2) {
    return stampFactOutcome(
      fact("failed", { ...base, action: "failed" },
        `declared but unusable — loop.coldstart_carrier.workspaces names ${declaredWorkspaces.length} root(s); a multi-workspace reading needs >= 2 real project roots (nothing ran)`),
      "failed",
    );
  }
  // ② absent/disabled section: the kill switch is OBSERVABLE (the routine was assembled).
  if (!read.present || !read.config || read.config.enabled === false) {
    return stampFactOutcome(fact("not-evaluated", { ...base, enabled: false }, "disabled: loop.coldstart_carrier is absent without a demand or says enabled:false — nothing ran"), "disabled");
  }
  // ③ halt gates the spawn, not the reading below.
  if (opts.halted) {
    return stampFactOutcome(fact("not-evaluated", base, "halted: the producer invocation is suppressed (halt gates the spawn, not the routine track) — nothing ran"), "unknown");
  }

  // ④ somebody else's `--run` already refreshed it. `current` ALSO requires the carrier to DECLARE
  //    THIS routine's cadence: a fresh `evaluated:true` carrier that declares none (a hand-run
  //    one-shot) was produced by something that is not this standing producer, so it is not read as
  //    「the mechanism keeps this current」 — the durable window below still governs that case.
  const before = await readCarrierFn(root);
  const ageMs = carrierAgeMs(before, started);
  const intervalMs = read.config.intervalMinutes * MINUTE_MS;
  // ④b THE PRODUCER'S IDENTITY, READ NOW — ONCE. Every gate below reads THIS one reading, so ④b's
  //     verdict, ⑤'s bypass and the driver's `forceDue` predicate can never disagree. The carrier's
  //     `producerSha` is a claim about the past; a carrier written by OLDER code is still young,
  //     still `evaluated:true` and still declares this cadence, so only this comparison separates
  //     「this mechanism measured it」 from 「the measurements are from a producer that is no longer
  //     on disk」 (the defect: six GOAL-920 criteria read `not-evaluated` while the round kept
  //     answering `current`).
  const identity = await readColdstartProducerIdentity(root, readCarrierFn, readProducerShaFn, before);
  const windowFact: Record<string, unknown> = {
    ...base,
    carrierState: before.state,
    carrierAgeMinutes: ageMs === null ? null : Math.round(ageMs / MINUTE_MS),
    producedBy: before.carrier?.producerBinding?.producedBy ?? null,
    // ALWAYS present: the enum state (⛔ never a boolean), both sides, and why it is not a match.
    producerIdentity: identity.state,
    producerShaDeclared: identity.declaredSha,
    producerShaOnDisk: identity.onDiskSha,
    producerShaMatches: identity.state === "match",
    ...(identity.reason !== null ? { producerShaReason: identity.reason } : {}),
  };
  if (
    before.state === "ok"
    && before.carrier?.evaluated === true
    && declaredInterval(before) === read.config.intervalMinutes
    && ageMs !== null
    && ageMs < intervalMs
    && identity.state === "match"
  ) {
    // ④c THE DECLARATION ↔ CARRIER SET (AC-1020). A carrier whose `kind:"operator-supplied"` roots
    //     are not the roots declared NOW was measured under a DIFFERENT declaration (or before any
    //     declaration existed), so it is not 「current」 for this round: the declaration changed and
    //     nothing has re-measured it yet. Both sides read the SAME resolved spelling (`normalizeRoot`).
    //     ⛔ This clause coexists with ④b (whose reading is `identity`, taken ONCE above): neither
    //     replaces the other — a producer refresh and a declaration change are two different reasons
    //     to re-measure. The `identity.state === "match"` half already holds (outer condition).
    const carrierRoots = carrierOperatorRoots(before);
    const declarationMatchesCarrier = sameRootSet(carrierRoots, declaredWorkspaces ?? []);
    windowFact.carrierOperatorSuppliedRoots = carrierRoots;
    windowFact.declarationMatchesCarrier = declarationMatchesCarrier;
    if (declarationMatchesCarrier) {
      writeLastRun(lastRunPathOf(opts), ROUTINE_NAME, started);
      return stampFactOutcome(
        fact("verified", { ...windowFact, action: "current", evaluated: true, generatedAt: before.carrier?.generatedAt, producerSha: identity.declaredSha, intervalMinutesDeclared: declaredInterval(before) },
          `current: ${CARRIER_REL} is a real measurement ${Math.round(ageMs / MINUTE_MS)}m old (< ${read.config.intervalMinutes}m) that declares this routine's own ${read.config.intervalMinutes}m cadence, was produced by the producer on disk (producerSha=${identity.onDiskSha}), and its operator-supplied root set IS the one declared now (${declaredWorkspaces === null ? "none declared — fixtures only" : declaredWorkspaces.join(", ")}) — zero runs (a manual --run already refreshed it)`),
        "ran-empty",
      );
    }
  }
  // Fall through to ⑤/⑥: the carrier ages out of 「current」 (the Fact keeps `producerShaMatches:false`
  // / `declarationMatchesCarrier:false` + both sides), and the due/run path below re-measures it.
  // ⛔ A stale producer identity or a changed declaration is not repaired by waiting — only a run
  // rewrites the carrier.

  // ⑤ the durable window (the loop's own lastRun map is IN-MEMORY ⇒ a driver restart re-fires),
  //    with ONE exception: a NEW producer-identity observation is a STATE CHANGE, not a clock. The
  //    signature (state + declared sha + on-disk sha) is what was last ATTEMPTED — the same reading
  //    is rate-limited, a different one bypasses the window once (see the header).
  const lastRunPath = lastRunPathOf(opts);
  const last = Number(readLastRunMap(lastRunPath)[ROUTINE_NAME]);
  const identitySignature = coldstartProducerIdentitySignature(identity);
  const identityBypassesWindow =
    identitySignature !== null
    && producerIdentityBypassesWindow(readProducerIdentityAttempt(lastRunPath, ROUTINE_NAME), identitySignature);
  if (
    !isDue({ kind: "interval", minutes: read.config.intervalMinutes }, { now: started, lastRun: last })
    && !identityBypassesWindow
  ) {
    const agoMin = Number.isFinite(last) && last > 0 ? Math.round((started - last) / MINUTE_MS) : null;
    return stampFactOutcome(
      fact("not-evaluated", { ...windowFact, minutesSinceLastRun: agoMin, action: "not-due", windowBypass: null },
        `not due: ${agoMin === null ? "never ran (should be due — check the clock)" : `ran ${agoMin}m ago`} within the ${read.config.intervalMinutes}m interval — nothing ran`),
      "not-due",
    );
  }
  // 「interval elapsed」 and 「a state change bypassed the interval」 must not share a shape in the
  // round record (硬规则 3b): only a bypassed round carries this token.
  const attemptFact: Record<string, unknown> = identityBypassesWindow ? { windowBypass: "producer-identity" } : {};

  // ⑥ the run. The durable window is stamped FIRST (the attempt happens either way — see the header:
  //    the window is a rate limiter, and the Fact's state/action is what carries success vs failure).
  //    The identity ATTEMPT is stamped in the SAME place, before the producer: ⛔ a not-due / halted /
  //    disabled round must leave the previous stamp alone, or 「didn't run」 would share a shape with
  //    「ran and observed this」.
  let result: ColdstartResult;
  try {
    writeLastRun(lastRunPath, ROUTINE_NAME, started);
    if (identitySignature !== null) recordProducerIdentityAttempt(lastRunPath, identitySignature, started, ROUTINE_NAME);
    result = await runProducer(root, read.config.intervalMinutes, producerInput);
  } catch (e) {
    return stampFactOutcome(fact("failed", { ...windowFact, ...attemptFact, action: "failed" }, `the producer could not be invoked — ${(e as Error).message} (the attempt was recorded)`), "failed");
  }
  if (result.error !== null || !result.written) {
    return stampFactOutcome(
      fact("failed", { ...windowFact, ...attemptFact, action: "failed", producerEvaluated: result.evaluated, written: result.written },
        `the producer did not produce a carrier — ${result.error ?? "it wrote nothing (its own NOT-EVALUATED arm)"} (the attempt was recorded; ⛔ nothing written is not 「nothing to report」)`),
      "failed",
    );
  }

  // The reading is taken on the BYTES THAT LANDED, through the PRODUCER'S OWN reader (硬规则 4c) —
  // never on the run's own intent, never by re-parsing the JSON here.
  let after: ColdstartRead;
  try {
    after = await readCarrierFn(root);
  } catch (e) {
    return stampFactOutcome(fact("failed", { ...windowFact, ...attemptFact, action: "failed" }, `the carrier could not be read back — ${(e as Error).message} (the attempt was recorded)`), "failed");
  }
  const value = {
    ...windowFact,
    ...attemptFact,
    action: "refreshed",
    carrierState: after.state,
    evaluated: after.carrier?.evaluated ?? null,
    generatedAt: after.carrier?.generatedAt ?? null,
    producerSha: after.carrier?.producerBinding?.producerSha ?? null,
    intervalMinutesDeclared: declaredInterval(after),
  };
  if (after.state === "absent") {
    return stampFactOutcome(fact("failed", { ...value, action: "failed" }, `the producer reported a write but ${CARRIER_REL} is ABSENT — ${after.reason ?? "no reason recorded"} (the attempt was recorded)`), "failed");
  }
  if (after.state !== "ok" || after.carrier === null) {
    return stampFactOutcome(fact("failed", { ...value, action: "failed" }, `the producer reported a write but ${CARRIER_REL} is unreadable — ${after.reason ?? "no reason recorded"} (the attempt was recorded)`), "failed");
  }
  if (after.carrier.evaluated !== true) {
    return stampFactOutcome(
      fact("failed", value, `the producer wrote the carrier with FALSE readings — ${after.carrier.reason ?? "the document names no reason"} (a written carrier is not a satisfied one; the attempt was recorded)`),
      "failed",
    );
  }
  // The DECLARATION ↔ CARRIER reading is taken on the bytes that landed, too: the rows the producer
  // really wrote are compared with what is declared now, so a run that silently fell back to
  // fixtures under a real-root declaration is visible in the Fact (⛔ never "verified" by intent).
  const refreshedRoots = carrierOperatorRoots(after);
  const refreshedDeclarationMatches = sameRootSet(refreshedRoots, declaredWorkspaces ?? []);
  return stampFactOutcome(
    fact("verified", { ...value, carrierOperatorSuppliedRoots: refreshedRoots, declarationMatchesCarrier: refreshedDeclarationMatches },
      `refreshed: the producer ran the protocol and installed ${CARRIER_REL} with every reading true (producedBy=${after.carrier.producerBinding?.producedBy ?? "?"}, producerSha=${after.carrier.producerBinding?.producerSha ?? "?"}); operator-supplied roots=${refreshedRoots.length === 0 ? "none declared — fixtures only" : refreshedRoots.join(", ")} (declaration ${refreshedDeclarationMatches ? "matches" : "does NOT match"} the carrier)`),
    "ran-with-clusters",
  );
}

// ── the routine (Layer 1b) ───────────────────────────────────────────────────────────────────────

export interface ColdstartCarrierRoutineOptions extends Omit<ColdstartCarrierRunOptions, "root" | "read"> {}

/** THE SECOND DUE CLOCK (`RoutineSpec.forceDue`) — the identity reading evaluated BEFORE the driver
 *  decides whether to invoke this routine at all. Cheap (one carrier read + one `git hash-object`,
 *  ZERO producer spawn), WRITES NOTHING, never throws.
 *
 *  Why it must exist (measured 2026-12-16T08:10Z, task gap-goal918-carrier-remeasure-invocation-
 *  interval-gate): every gate in the round body lives INSIDE `runColdstartCarrierRound`, and the
 *  driver invokes a routine only when `scheduleIsDue(r.schedule, …)` says yes — a pure interval. So a
 *  bypass that only exists in ⑤ is UNREACHABLE in production: the producer source changes, ④b
 *  correctly reads `mismatch`, and nothing calls the round for up to a whole interval (the sibling's
 *  measured shape was 8.5h with zero re-measures). This predicate is the same reading, moved to the
 *  round's head. ⛔ It decides WHETHER the routine runs, never whether the producer is spawned: the
 *  spawn stays capped by ⑤ + the per-reading signature stamp.
 *
 *  Three shapes, never two (硬规则 3b): `mismatch` / `carrier-unbound` ⇒ forced; `match` ⇒ evaluated
 *  and not forced; the identity (or the carrier) cannot be read ⇒ `evaluated:false` — which is NOT
 *  「judged, no force」 and must never fabricate a state change. */
export async function evaluateColdstartCarrierForceDue(
  root: string,
  opts: Pick<ColdstartCarrierRunOptions, "readCarrier" | "readProducerSha"> = {},
): Promise<RoutineForceDueReading> {
  const identity = await readColdstartProducerIdentity(
    root,
    opts.readCarrier ?? readProducerCarrier,
    opts.readProducerSha ?? producerIdentityOnDisk,
  );
  if (identity.state === "unavailable") {
    return { forced: false, evaluated: false, reason: identity.reason ?? "the producer identity could not be read" };
  }
  const forced = coldstartProducerIdentityForcesRemeasure(identity.state);
  return {
    forced,
    evaluated: true,
    reason: forced
      ? `producer identity ${identity.state} — declared producerSha=${String(identity.declaredSha)}, producer on disk ${String(identity.onDiskSha)}`
      : null,
  };
}

/** Build the Layer-1b routine from an ALREADY-PARSED config read (the injection discipline: the
 *  driver's routine table must not read workspace state itself). */
export function buildColdstartCarrierRoutine(root: string, read: ColdstartCarrierConfigRead, opts: ColdstartCarrierRoutineOptions = {}): RoutineSpec {
  const minutes = read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  // The SECOND due clock (see `evaluateColdstartCarrierForceDue`). ⛔ Absent when the routine is not
  // actually ON: `enabled:false` and a malformed section are OBSERVABLE states (the routine still
  // runs on its interval and records `disabled` / `failed`), but they are not state changes that
  // force a re-measure — forcing them would emit a Fact per round for a routine that is off.
  const forceDue = read.error !== null || read.config?.enabled === false
    ? undefined
    : () => evaluateColdstartCarrierForceDue(root, opts);
  return {
    name: ROUTINE_NAME,
    schedule: { kind: "interval", minutes },
    ...(forceDue ? { forceDue } : {}),
    run: async (ctx) => [await runColdstartCarrierRound({ ...opts, root, read, halted: ctx?.halted === true })],
  };
}

export interface ColdstartCarrierAssemblyRead {
  present: boolean;
  error: string | null;
  enabled: boolean;
  demand: CarrierDemandState;
  demandFiles: string[];
}

/** Production entry: read the section + the demand, and build the routine. NEVER throws (an optional
 *  routine track must not take down the driver's startup) — an unreadable config or goal store is
 *  reported through `error` for the caller to surface VISIBLY (硬规则 3b/9).
 *
 *  `routine` is null ONLY when neither a declared section nor a tracked demand exists: a workspace
 *  whose goals never read `CARRIER_REL` keeps the EXACT routine set it had before. Everything else
 *  (a declared section, even `enabled:false`, even malformed; a demand; an unreadable demand) yields
 *  a routine, because the declaration has to be observable. */
export function coldstartCarrierRoutineFromConfig(
  root: string,
  opts: ColdstartCarrierRoutineOptions = {},
): { routine: RoutineSpec | null; error: string | null; present: boolean; enabled: boolean; demand: CarrierDemandState; demandFiles: string[] } {
  const read = readColdstartCarrierConfig(root);
  const demand = readColdstartCarrierDemand(root);
  // An explicit section wins. With no section: a tracked demand assembles the routine at the default
  // cadence; an UNREADABLE demand also assembles it (recording `failed`) so the outage is visible.
  let effective: ColdstartCarrierConfigRead = read;
  if (!read.present) {
    if (demand.state === "present") effective = { present: true, config: { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES }, error: null };
    else if (demand.state === "unreadable") effective = { present: true, config: null, error: `the carrier demand could not be read — ${demand.reason ?? "no reason recorded"}` };
  }
  const assemble = effective.present;
  return {
    routine: assemble ? buildColdstartCarrierRoutine(root, effective, opts) : null,
    error: effective.error,
    present: read.present || demand.state === "present",
    enabled: assemble && effective.config?.enabled !== false && effective.error === null,
    demand: demand.state,
    demandFiles: demand.files,
  };
}

/** The assembly line for the driver's startup log, as ONE string (硬规则 3b/9: absent / disabled /
 *  malformed / running must not look the same, and the cadence actually assembled must be readable). */
export function formatColdstartCarrierAssembly(a: ColdstartCarrierAssemblyRead & { intervalMinutes: number }): string {
  if (a.error !== null) return `coldstart-carrier 例程已装配（${a.error} — 每轮记 failed、零 spawn）`;
  if (!a.present && a.demand === "absent") {
    return `未声明 loop.coldstart_carrier 且无 goals/*.md 判据读 ${CARRIER_REL} — coldstart-carrier 例程未装配（例程表与未接此轨时逐条一致）`;
  }
  if (!a.enabled) return "coldstart-carrier 例程已装配（enabled:false — 每轮记 not-evaluated:disabled，零 spawn）";
  const declared = a.present ? "声明的节奏" : `未声明 loop.coldstart_carrier ⇒ 缺省节奏（default-on：${a.demandFiles.join(", ") || "一个 goal 判据"} 读 ${CARRIER_REL}）`;
  return `coldstart-carrier 例程已装配（enabled, interval=${a.intervalMinutes}m，${declared}；report-only：每 due 轮调用一次既有的生产者 ${PRODUCER_REPO_REL}（~55s + 2 次真模型调用），由其写相装 ${CARRIER_REL}，再用生产者自己的 readColdstartCarrier 回读判读——⛔ 不当判据、⛔ 不在 fan-in 热路径上）`;
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
const USAGE = [
  "Usage: node --experimental-strip-types plugin/scripts/coldstart-carrier-routine.ts [options]",
  "",
  "  --root <dir>   workspace root (default: cwd)",
  "  --json         emit the round Fact as JSON",
  "  --no-run       assemble + read the carrier, but never invoke the producer (manual kill switch)",
  "",
  "Exit: 0 = the carrier is a verified measurement (refreshed or already current)",
  "      1 = the round ran but the carrier is absent / unreadable / evaluated:false (named reason)",
  "      2 = usage error",
  "      3 = NOT-EVALUATED (disabled / halted / not due)",
].join("\n");

export async function main(argv: string[]): Promise<number> {
  return runRoutineRoundCli(argv, {
    usage: USAGE,
    defaultConfig: { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES },
    assemble: coldstartCarrierRoutineFromConfig,
    readConfig: readColdstartCarrierConfig,
    noRun: () => fact("not-evaluated", { carrier: CARRIER_REL, action: "no-run" }, "no-run: the producer was not invoked by request"),
    run: ({ root, read }) => runColdstartCarrierRound({ root, read }),
  });
}

if (isDirectEntry(import.meta, undefined, "coldstart-carrier-routine")) {
  main(process.argv).then((code) => { process.exitCode = code; });
}
