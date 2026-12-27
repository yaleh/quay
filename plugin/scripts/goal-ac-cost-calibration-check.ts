// goal-ac-cost-calibration-check.ts — AC-1087: every goal AC's measured cost must be calibrated
// against the acceptance bound IT resolves — over the WHOLE store, not a bounded ledger window.
//
// THE DEFECT THIS REPLACES. AC-1087's criterion read the last 8MiB of `.quay/gate-events.jsonl`
// plus `slice(-400)` of the goal events. Measured 2026-12-27 on this repo: 973,651 goal events, and
// the bound-kill events sit at goal-event indices 375,530…969,668 while that window began at
// 973,710 ⇒ **the killed arm could not fire at all**. The criterion reported
// `{measured:138, calibrated:true}` exit 0 while the full ledger held FOUR violations (AC-307,
// AC-927, AC-930, AC-1007 — all `achieved`, all killed at the gate bound, none declaring
// `timeoutMs`). The pass was not wrong about the window; it was a pass ABOUT THE WINDOW, and any
// violation aged out of it after ~400 unrelated events — the "silently oscillating between pass and
// not-measured" state AC-1087's `expect` forbids outright.
//
// THE READING. Read the persisted derivation `.quay/goal-ac-cost-calibration.json`
// (`packages/quay/src/core/goal-store-ledger.ts` — accumulated over the ledger's FULL history by the
// rotation's append hook + a resumable rebuild), never the ledger tail:
//   arm ①  an AC that was KILLED at its gate bound (`verdict:"not-evaluated"` with a
//          timeout / SIGKILL / spawn reason) and declares NO `timeoutMs` ⇒ red.
//   arm ②  an AC whose measured cost reached 60% of the bound it resolves ⇒ red.
// ⛔ The bound is `resolveAcceptanceTimeout(record.timeoutMs)` — the SAME resolver the two goal gate
// entry points use (record > env > default), imported here. ⛔ NO default literal is re-spelled in
// this file: the previous criterion hard-coded the default and that copy is exactly how the reading
// and the mechanism drift apart (the default lives once, in `domain/gate-run-options.ts`).
//
// FAIL-CLOSED, FOUR-VALUED (硬规则 3b). "The carrier is not usable" is exit 3 with a `CAUSE=` that
// NAMES WHICH state it is — `carrier-absent` (ENOENT) / `carrier-unreadable` (the OS refused) /
// `carrier-torn` (bytes that do not parse) / `carrier-foreign-schema` (parseable, someone else's
// shape) — plus a `PRODUCER=` line carrying the producer's own recorded failure (or `none-recorded`
// when no production attempt has ever recorded one). ⛔ never exit 0 with an empty violation list,
// and ⛔ never one lumped cause: the single `carrier-missing-or-unreadable` this replaces left a
// six-round-dark carrier unattributable (gap-meta-readaccostcalibration).
//
// Usage:
//   node --no-warnings --experimental-strip-types goal-ac-cost-calibration-check.ts [--root <dir>] [--json]
// Exit codes: 0 = calibrated · 1 = >=1 AC violates arm ① or ② · 3 = NOT-EVALUATED (with CAUSE=).
//
// The AC-1087 criterion (`goals/AC-1087-*.md`) delegates to THIS file, so the store-side judgment
// and this checker's judgment cannot diverge — one implementation, two consumers (硬规则 5b).

import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { helpExit, isDirectEntry } from "./gate-script-base.ts";
import { resolveAcceptanceTimeout } from "../../packages/quay/src/domain/gate-run-options.ts";
import {
  GOAL_AC_COST_KILL_REASON_RE,
  acCostCalibrationCause,
  acCostProducerFailurePathFor,
  readAcCostCalibrationState,
  readAcCostProducerFailure,
  type AcCostCalibrationReadState,
} from "../../packages/quay/src/core/goal-ac-cost-calibration.ts";

const USAGE = `goal-ac-cost-calibration-check — AC-1087: every goal AC's cost is calibrated against its own bound.

Usage:
  node --no-warnings --experimental-strip-types goal-ac-cost-calibration-check.ts [--root <dir>] [--json]

Reads <root>/.quay/goal-ac-cost-calibration.json (the full-history derivation of the goal ledger)
plus every <root>/goals/AC-*.md record, and judges two arms:
  arm ①  killed at its gate bound (not-evaluated + timeout/SIGKILL/spawn) and declares no timeoutMs
  arm ②  measured cost >= 60% of the bound the record resolves (record timeoutMs > env > default)

Exit codes:
  0  every measured AC leaves at least 40% headroom
  1  >=1 AC violates arm ① or ② (named, with its reading)
  3  NOT-EVALUATED — the carrier is absent / unreadable / torn / foreign-schema (CAUSE= names which,
     and PRODUCER= carries the producer's recorded reason), goals dir unreadable, or nothing in the
     store has ever been measured. stderr carries CAUSE=… (⛔ exit 0 is never a substitute)
`;

/** One violation, with the reading that produced it — a reader must not have to re-derive why. */
export interface CalibrationViolation {
  id: string;
  arm: "undeclared-kill" | "over-60";
  file: string;
  message: string;
}

export interface CalibrationReading {
  acRecords: number;
  /** AC records with an actual cost reading (`maxDurationMs`), i.e. the denominator arm ② needs. */
  measured: number;
  /** AC records this check had anything to judge: a reading OR a kill. `measured === 0` with
   *  `judged > 0` is legitimate (every entry was kill-only); `judged === 0` is NOT-EVALUATED. */
  judged: number;
  undeclaredKill: number;
  over60: number;
  bad: string[];
  violations: CalibrationViolation[];
  producedBy: string;
  ledgerBytesScanned: number;
  carrierUpdatedAt: string;
  /** AC records whose frontmatter could not be read. Reported, ⛔ never silently skipped: a record
   *  we could not open must not quietly leave the population (硬规则 3b). They do not fail the run —
   *  the store-level schema check owns record validity — but their names travel with the reading. */
  unreadableRecords: string[];
  /** Carrier entries that match no AC record (a deleted/renamed record). Counted so the population
   *  is legible; ⛔ not a violation (the carrier is append-only history). */
  orphanEntries: number;
}

/** NOT-EVALUATED with a stable cause. Separate from a violation on purpose: "I could not measure"
 *  and "I measured a violation" must never share an exit code (硬规则 3b). */
export class NotEvaluated extends Error {
  readonly cause: string;
  /** The producer's own recorded reason for a dark carrier (`PRODUCER=`), when this failure is ABOUT
   *  the carrier. ⛔ Never invented here: it is read back from the record the producer wrote, so the
   *  checker can say "the producer failed with ENOSPC at stage open" instead of one lumped "absent". */
  readonly producer: string | null;
  constructor(cause: string, detail: string, producer: string | null = null) {
    super(detail);
    this.cause = cause;
    this.producer = producer;
  }
}

/** One line describing WHY the producer believes the carrier is not there.
 *  ⛔ `none-recorded` is an ANSWER, not a blank: it says no production attempt has ever recorded a
 *  failure, so the likely cause is that no producer round ran — a different repair than ENOSPC. */
export function describeProducerFailure(goalDir: string): string {
  const f = readAcCostProducerFailure(goalDir);
  if (f === null) {
    return `none-recorded (no producer failure recorded at ${acCostProducerFailurePathFor(goalDir)} — no production attempt has ever recorded a failure there; either no producer round ran, or its recorder could not write either)`;
  }
  const code = f.code === "" ? "" : ` code=${f.code}`;
  return `stage=${f.stage}${code} at=${f.failedAt} error=${f.error}`;
}

/** The NOT-EVALUATED detail for a non-`ok` carrier state — one sentence per state, each naming the
 *  evidence that produced it (path / OS error / truncation / foreign schema value). */
function carrierStateDetail(s: Exclude<AcCostCalibrationReadState, { state: "ok" }>): string {
  switch (s.state) {
    case "absent":
      return `${s.path} does not exist (ENOENT) — no carrier has been written there`;
    case "unreadable":
      return `${s.path} exists but could not be read (${s.error})`;
    case "torn":
      return `${s.path} exists but does not parse as JSON (${s.error}) — a truncated or half-applied write`;
    case "foreign-schema":
      return `${s.path} parses but is not this carrier (${s.found})`;
  }
}

/** The judged population: AC records (id → declared `timeoutMs` or null) read from `<root>/goals`.
 *  ⛔ Declared-ness is `null`, never `0`/`undefined`-as-absent-hidden: "no declaration" is the very
 *  input arm ① branches on. */
export function readAcRecords(goalDir: string): {
  records: Map<string, { file: string; declaredTimeoutMs: number | null }>;
  unreadable: string[];
} {
  const records = new Map<string, { file: string; declaredTimeoutMs: number | null }>();
  const unreadable: string[] = [];
  let names: string[];
  try {
    names = fs.readdirSync(goalDir).sort();
  } catch (e) {
    throw new NotEvaluated("goals-dir-unreadable", `${goalDir}: ${(e as Error).message}`);
  }
  for (const name of names) {
    if (!/^AC-[0-9].*\.md$/.test(name)) continue;
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(goalDir, name), "utf8");
    } catch {
      unreadable.push(name);
      continue;
    }
    const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw);
    if (!fm) {
      unreadable.push(name);
      continue;
    }
    let doc: unknown;
    try {
      doc = parseYaml(fm[1]);
    } catch {
      unreadable.push(name);
      continue;
    }
    if (doc === null || typeof doc !== "object") {
      unreadable.push(name);
      continue;
    }
    const rec = doc as { id?: unknown; timeoutMs?: unknown };
    const id = typeof rec.id === "string" ? rec.id : "";
    if (!/^AC-[0-9]{3,}$/.test(id)) {
      unreadable.push(name);
      continue;
    }
    // ⛔ A declaration that is not a finite positive number is NOT a declaration: the resolver
    // ignores it too (`spawnSync({timeout: NaN})` = no deadline), so reading it as one here would
    // let a typo look like a calibrated record on the very axis this check exists for.
    const declared = typeof rec.timeoutMs === "number" && Number.isFinite(rec.timeoutMs) && rec.timeoutMs > 0
      ? rec.timeoutMs
      : null;
    records.set(id, { file: name, declaredTimeoutMs: declared });
  }
  return { records, unreadable };
}

/** Judge the carrier against the records. Pure: no disk, so the test drives it directly. */
export function judgeCalibration(
  records: Map<string, { file: string; declaredTimeoutMs: number | null }>,
  carrier: { acs: Record<string, { maxDurationMs?: unknown; killCount?: unknown; lastKillReason?: unknown }>; producedBy?: unknown; ledgerBytesScanned?: unknown; updatedAt?: unknown },
  env: NodeJS.ProcessEnv = process.env,
): CalibrationReading {
  const violations: CalibrationViolation[] = [];
  let measured = 0;
  let judged = 0;
  for (const [id, rec] of records) {
    const entry = carrier.acs[id];
    if (entry === undefined || typeof entry !== "object") continue;
    const maxDurationMs = typeof entry.maxDurationMs === "number" && Number.isFinite(entry.maxDurationMs)
      ? entry.maxDurationMs
      : null;
    const killCount = typeof entry.killCount === "number" && Number.isFinite(entry.killCount) ? entry.killCount : 0;
    const killReason = typeof entry.lastKillReason === "string" ? entry.lastKillReason : "";
    // ⛔ The population is "a cost reading OR a kill", not "a cost reading" alone. A kill is itself a
    // measurement (the gate bound terminated the run — that IS what happened), so an AC that was
    // killed but whose event predates `payload.durationMs` must still be judged; reading only
    // duration-bearing entries would silently exempt the OLDEST and worst-offending records, which is
    // the same bounded-window amnesia this checker exists to remove, one level down.
    if (maxDurationMs === null && killCount === 0) continue;
    judged += 1;
    if (killCount > 0 && rec.declaredTimeoutMs === null) {
      violations.push({
        id,
        arm: "undeclared-kill",
        file: rec.file,
        message: `${id} was killed at the gate bound (${killReason.slice(0, 80)}) and declares no timeoutMs`,
      });
      continue; // ① subsumes ②: the bound that killed it is the one to declare first
    }
    if (maxDurationMs === null) {
      // Judged by arm ① only: it carries no cost reading, so there is no ratio to compute. ⛔ NOT an
      // exemption — `measured` below counts only the readings, and a store whose entries are all
      // reading-less is reported NOT-EVALUATED rather than as calibrated.
      measured += 0;
      continue;
    }
    measured += 1;
    const bound = resolveAcceptanceTimeout(rec.declaredTimeoutMs ?? undefined, env).timeoutMs;
    if (maxDurationMs >= bound * 0.6) {
      const how = rec.declaredTimeoutMs === null
        ? "the default bound (no timeoutMs declared)"
        : `a declared timeoutMs of ${rec.declaredTimeoutMs}ms`;
      violations.push({
        id,
        arm: "over-60",
        file: rec.file,
        message: `${id} measured ${maxDurationMs}ms against ${how} — ${Math.round((100 * maxDurationMs) / bound)}% of its own bound`,
      });
    }
  }
  const undeclaredKill = violations.filter((v) => v.arm === "undeclared-kill").length;
  const over60 = violations.filter((v) => v.arm === "over-60").length;
  const acsInCarrier = Object.keys(carrier.acs);
  return {
    acRecords: records.size,
    measured,
    judged,
    undeclaredKill,
    over60,
    bad: violations.map((v) => v.message),
    violations,
    producedBy: typeof carrier.producedBy === "string" ? carrier.producedBy : "",
    ledgerBytesScanned: typeof carrier.ledgerBytesScanned === "number" ? carrier.ledgerBytesScanned : 0,
    carrierUpdatedAt: typeof carrier.updatedAt === "string" ? carrier.updatedAt : "",
    unreadableRecords: [],
    orphanEntries: acsInCarrier.filter((id) => !records.has(id)).length,
  };
}

/** The whole check, root in → reading out. Throws `NotEvaluated` for every "cannot measure" state. */
export function checkRoot(root: string, env: NodeJS.ProcessEnv = process.env): CalibrationReading {
  const goalDir = path.join(root, "goals");
  const state = readAcCostCalibrationState(goalDir);
  if (state.state !== "ok") {
    // ⛔ ONE cause per carrier state (absent / unreadable / torn / foreign-schema), each carrying its
    // own evidence, and — for every one of them — the producer's recorded reason beside it. The
    // single lumped `carrier-missing-or-unreadable` this replaces made six rounds of a dark carrier
    // unattributable: "never written", "unreadable", "half-written" and "someone else's file" all
    // produced the same sentence, so no layer could say which repair was needed.
    throw new NotEvaluated(acCostCalibrationCause(state), carrierStateDetail(state), describeProducerFailure(goalDir));
  }
  const carrier = state.carrier;
  if (carrier.producedBy.trim() === "") {
    // ⛔ A carrier nobody claims to have produced is not a reading: its `ledgerBytesScanned` could be
    // anything, and an empty provenance would make "calibrated" and "hand-written stub" isomorphic.
    throw new NotEvaluated("carrier-producedby-missing", "the carrier carries no producedBy — its provenance is unknown, so its readings cannot be trusted");
  }
  if (!(carrier.ledgerBytesScanned > 0)) {
    throw new NotEvaluated("carrier-ledger-bytes-zero", "ledgerBytesScanned is 0 — the carrier has not folded any ledger bytes, so it is not a reading of the store");
  }
  const { records, unreadable } = readAcRecords(goalDir);
  const reading = judgeCalibration(records, carrier, env);
  reading.unreadableRecords = unreadable;
  if (reading.judged === 0) {
    // The store has AC records but the carrier knows nothing about any of them — the same "no
    // subject" state the criterion this replaces called out. It is NOT a pass: an empty denominator
    // is not calibration.
    throw new NotEvaluated(
      "no-judged-ac",
      `${reading.acRecords} AC record(s) scanned, none with a measured goal-gate cost or a bound kill — the calibration has no subject`,
    );
  }
  return reading;
}

function main(argv: readonly string[]): number {
  if (argv.includes("--help") || argv.includes("-h")) helpExit(USAGE);
  let root = process.cwd();
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root") {
      const v = argv[i + 1];
      if (!v) {
        process.stderr.write("goal-ac-cost-calibration-check: --root requires a directory\n");
        return 2;
      }
      root = path.resolve(v);
      i++;
    } else if (argv[i] === "--json") {
      json = true;
    } else {
      process.stderr.write(`goal-ac-cost-calibration-check: unknown argument ${argv[i]}\n`);
      return 2;
    }
  }
  let reading: CalibrationReading;
  try {
    reading = checkRoot(root);
  } catch (e) {
    if (e instanceof NotEvaluated) {
      // The producer's own reason travels as its own line: a reader (or the AC-1087 criterion) can
      // grep ONE token (`PRODUCER=`) for "why is the carrier not there" regardless of which carrier
      // state it was (hard rule 3b — a dark instrument must report why).
      const producer = e.producer === null ? "" : `PRODUCER=${e.producer.replace(/\s+/g, " ")}\n`;
      process.stderr.write(`NOT-EVALUATED: ${e.message}\nCAUSE=${e.cause}\n${producer}`);
      return 3;
    }
    process.stderr.write(`NOT-EVALUATED: ${(e as Error).message}\nCAUSE=checker-threw\n`);
    return 3;
  }
  if (json) process.stdout.write(`${JSON.stringify(reading, null, 2)}\n`);
  if (reading.bad.length > 0) {
    if (!json) {
      process.stderr.write(`UNMET: ${reading.bad.length} of ${reading.measured} measured AC(s) run at or past their bound with no calibrated headroom:\n`);
      for (const v of reading.violations) process.stderr.write(`  - ${v.message}\n`);
    }
    return 1;
  }
  if (!json) {
    process.stdout.write(
      `goal-ac-cost-calibration-check: ${reading.judged} judged AC(s) (${reading.measured} with a cost reading) of ${reading.acRecords} record(s) all leave >=40% headroom ` +
        `(carrier ${reading.producedBy}, ${reading.ledgerBytesScanned} ledger byte(s) folded)\n`,
    );
    if (reading.unreadableRecords.length > 0) {
      process.stderr.write(`⚠ ${reading.unreadableRecords.length} AC record(s) could not be read and were NOT judged: ${reading.unreadableRecords.join(", ")}\n`);
    }
  }
  return 0;
}

if (isDirectEntry(import.meta, undefined, "goal-ac-cost-calibration-check")) {
  process.exit(main(process.argv.slice(2)));
}

/** Re-exported so the AC-1087 criterion and the tests can name the SAME kill predicate. */
export { GOAL_AC_COST_KILL_REASON_RE };
