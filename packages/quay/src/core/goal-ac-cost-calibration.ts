// quay Core: the GOAL-AC COST CALIBRATION carrier (AC-1087,
// tasks/gap-ac1087-goal-ac-cost-calibration-store-wide) — the read/produce half of
// `<workspaceRoot>/.quay/goal-ac-cost-calibration.json`.
//
// ⛔ WHY THIS IS ITS OWN MODULE. The carrier IS a derived reading of the gate ledger (same family as
// `gateTails` / `ledgerEvidenceMap` in `./goal-store-ledger.ts`), and a first cut appended it there.
// `packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs`
// (RATCHET 2) holds every module of the goal-store decomposition under 400 lines — that ratchet is
// deliberately a code change someone must make in the same commit as the growth, so growing the
// ledger module was the wrong way to add a new reading. The ledger MODULE keeps its two ledger-wide
// scans; this module owns the third, RESUME-POINTED scan plus the carrier it writes.
//
// The pieces:
//   · `.quay/goal-ac-cost-calibration.json` — per-AC `maxDurationMs` / `killCount` / last kill's
//     reason + the declaration in force then, accumulated over the ledger's FULL history;
//   · `ledgerBytesScanned` — the RESUME POINT, so a cold carrier is filled by one INTERRUPTIBLE,
//     RE-ENTRANT scan that continues from where it stopped (⛔ never a full re-scan every round);
//   · `recordAcCostEvent` — the O(1) append hook the sweep calls right after `appendGateEvent`,
//     so steady-state cost is proportional to one event, not to the ledger (309MB / 973k events).
import fs from "node:fs";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { GOAL_LEDGER_CHUNK_BYTES, type GoalLedgerRow } from "./goal-store-ledger.ts";
import {
  GOAL_AC_COST_CALIBRATION_SCHEMA,
  type GoalAcCostCalibration,
  type GoalAcCostCalibrationEntry,
} from "./goal-store-types.ts";

// ── the GOAL-AC COST CALIBRATION carrier (AC-1087, gap-ac1087-goal-ac-cost-calibration-store-wide) ──
//
// THE DEFECT THIS REPLACES. The judgment "any AC killed at its gate bound without a declared
// `timeoutMs`, or measured at ≥60% of its own bound, is red" was evaluated over an 8MiB tail +
// `slice(-400)` of the goal events. Measured on this repo 2026-12-27: 973,651 goal events, kill
// events at indices 375,530…969,668, window start 973,251 ⇒ the killed arm could never fire, and
// the criterion reported `{measured:138, calibrated:true}` exit 0 while the full ledger held FOUR
// violations (AC-307 / AC-927 / AC-930 / AC-1007). A bounded window is not itself the bug — every
// window decays; the bug is that the decay was UNOBSERVABLE, so a violation drifted back to pass
// after ~400 unrelated events.
//
// THE REPLACEMENT IS A CARRIER, NOT A WIDER WINDOW. This file owns the read/produce half of it:
//   · `.quay/goal-ac-cost-calibration.json` — per-AC `maxDurationMs` / `killCount` / last kill's
//     reason + the declaration in force then, accumulated over the ledger's FULL history;
//   · `ledgerBytesScanned` — the RESUME POINT, so a cold carrier is filled by one INTERRUPTIBLE,
//     RE-ENTRANT scan that continues from where it stopped (⛔ never a full re-scan every round);
//   · `derivation` — WHICH FOLD wrote those bytes (`GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION`).
//     ⛔ Resume-only + monotone `killCount` means a corrected predicate can never retract its
//     predecessor's readings; a derivation mismatch is therefore the ONE thing that forces the
//     accumulator to be rebuilt from byte 0 (see the constant's comment);
//   · `recordAcCostEvent` — the O(1) append hook the sweep calls right after `appendGateEvent`,
//     so steady-state cost is proportional to one event, not to the ledger (309MB / 973k events).
// WHY IT LIVES HERE: the carrier is a DERIVED READING OF THE LEDGER, the same family as `gateTails`
// and `ledgerEvidenceMap` (硬规则 5b: one home per ledger-derived reading). The shapes are in
// `goal-store-types.ts`; the producer hook is the sweep's (which is the only unconditional appender
// of goal events, hence the only place an append is always observable in-process).
//
// ⛔ FOUR-VALUED BY CONSTRUCTION: a missing / unreadable / torn / foreign-schema carrier is a NAMED
// state from `readAcCostCalibrationState`, NEVER an empty-but-valid carrier — the checker turns it
// into exit 3 with that state's own cause, never into "no violations" (hard rule 3b). A production
// FAILURE is recorded beside the carrier by the producer (`recordAcCostProducerFailure`), so
// "absent" can always be accompanied by WHY (gap-meta-readaccostcalibration).

/** Repo-relative location of the carrier, under the same `.quay/` the ledger lives in. */
export const GOAL_AC_COST_CALIBRATION_REL = path.join(".quay", "goal-ac-cost-calibration.json");

/** The two `payload.cause` values that mean "a bound ended this criterion": `timeout` (killed at
 *  its own deadline) and `spawn` (the run never got a process to run). The PRODUCER writes this
 *  field (`verdictFromAcceptance` in `acceptance-runner.ts`), so whenever it is present the kill is
 *  decided STRUCTURALLY, never by reading prose. Every other cause — `capability`, `unparsable`,
 *  `not-runnable`, `declared` — is a `not-evaluated` that did NOT die at a bound; `capability` in
 *  particular is refused BEFORE execution (⛔ a refusal is not a kill: that conflation is exactly
 *  the defect this predicate closes, one field over from the verdict it already fixed). */
export const GOAL_AC_COST_KILL_CAUSES: readonly string[] = ["timeout", "spawn"];

/** The kill predicate for the rows that carry NO `payload.cause` — the ledger's older history. The
 *  carrier folds the FULL ledger (that is its whole value), so pre-`cause` rows are permanent
 *  residents and this fallback can never be retired.
 *
 *  ⛔ HEAD-ANCHORED, NEVER A SUBSTRING SCAN over the free text (硬规则 2 — 按位置判定). The
 *  substring form this replaces was `/timeout|SIGKILL|spawn/i` tested against the WHOLE message, and
 *  it decided by keyword: a capability refusal whose ARTIFACT NAME happens to contain `timeoutms`
 *  (live instance AC-1112 via `plugin/test/goal-ac-timeoutms-admission.test.mjs`) was folded as a
 *  gate-bound kill — and `killCount` is monotone, so the false entry was permanent; meanwhile a real
 *  kill whose message says `timed out` matched nothing. A kill is what the message says FIRST, in
 *  the producer's own vocabulary:
 *    · `not-evaluated (timeout): acceptance timed out after 60000ms (killed) — …`
 *    · `not-evaluated (spawn): acceptance failed (exit null, signal SIGKILL) — …`
 *    · `gate spawn error: spawn timeout after 75000ms (SIGKILL)` — the pre-prefix shape;
 *  whereas a refusal's head is its stable CODE (`criterion-capability-unevaluable: …`), so any kill
 *  token it carries inside an artifact path or a proof quote can never reach this predicate.
 *
 *  Kept as one exported constant (paired with `isGoalAcCostKill`, the one predicate) so the carrier
 *  and the AC-1087 criterion cannot drift. */
export const GOAL_AC_COST_KILL_REASON_RE =
  /^(?:not-evaluated\s*\(\s*(?:timeout|spawn)\s*\)|gate spawn error\b|acceptance timed out\b|spawn (?:error|failed|failure)\b)/i;

/** THE kill predicate — one definition, used by the carrier's producer (and re-exported by the
 *  AC-1087 checker, so the criterion reads the same one). See the two constants above for why it is
 *  cause-first and head-anchored. */
export function isGoalAcCostKill(row: GoalLedgerRow): boolean {
  if (String(row.verdict ?? "") !== "not-evaluated") return false;
  const p = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
  const cause = typeof p.cause === "string" ? p.cause.trim() : "";
  if (cause !== "") return GOAL_AC_COST_KILL_CAUSES.includes(cause);
  return GOAL_AC_COST_KILL_REASON_RE.test(typeof p.reason === "string" ? p.reason : "");
}

/** THE DERIVATION VERSION of the carrier — which revision of the FOLD (the kill predicate above, in
 *  particular) folded the bytes currently in `.quay/goal-ac-cost-calibration.json`.
 *
 *  ⛔ WHY THIS EXISTS (the defect it closes). The carrier is RESUME-ONLY derived state:
 *  `openAcCostCalibration` continues from `ledgerBytesScanned` and by design never re-folds a byte it
 *  has already folded. `killCount` is monotone. So when `isGoalAcCostKill` was corrected (the
 *  substring → cause-first/head-anchored fix, `gap-meta-applygoaleventtocalibration`), the WRONG kills
 *  the old predicate had already folded stayed in the carrier forever: measured 2026-12-30,
 *  AC-1112 sat at `killCount:6` (max duration 1.2ms — a kill at a 60000ms bound is arithmetically
 *  impossible) and AC-927 at `killCount:52`, and the AC-1087 criterion stayed red AFTER the predicate
 *  was fixed. A fixed instrument that cannot retract its predecessor's readings is not fixed; the
 *  derived state needs a way to say "I was folded by a predicate that is no longer the current one".
 *
 *  ⛔ IT IS NOT `schema`. `schema` answers "is this the carrier at all?" (a reader that does not
 *  recognise it must REFUSE, reporting `foreign-schema`); `derivation` answers "was this carrier
 *  folded by the predicate I am running?" (a mismatch must REBUILD, which is a normal, expected
 *  event). Collapsing the two would make the `foreign-schema` arm lie about our own stale carrier.
 *
 *  ⛔ BUMP THIS WHENEVER `isGoalAcCostKill` / `GOAL_AC_COST_KILL_CAUSES` / `GOAL_AC_COST_KILL_REASON_RE`
 *  CHANGES MEANING — i.e. whenever the set of rows folded as kills can differ. Re-folding is then
 *  forced on the next `openAcCostCalibration` (same existing cold-rebuild path, from byte 0), which is
 *  the ONLY way the previous predicate's monotone `killCount` can be retracted.
 *  `plugin/test/goal-ac-cost-calibration-derivation.test.mjs` holds the pairing: it registers the
 *  predicate's decision vectors under each version, so a semantics change WITHOUT a bump makes that
 *  test red (a bump without registering is red too — the registry has no entry for the new version).
 *
 *  Version history:
 *    1 — cause-first (`payload.cause`) + head-anchored reason fallback. Everything folded by the
 *        version-less (substring `/timeout|SIGKILL|spawn/i`) predicate is `derivation: null` ⇒ stale.
 */
export const GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION = 1;

/** How many bytes one rebuild folds before checkpointing `ledgerBytesScanned`. Small enough that a
 *  kill loses seconds of work, large enough that a 309MB ledger costs ~39 carrier writes. */
export const GOAL_AC_COST_CHECKPOINT_BYTES = 8 << 20;

/** `<workspaceRoot>/.quay/gate-events.jsonl` — the SAME derivation `gateTails`/`ledgerEvidenceMap`
 *  use (`dirname(goalDir)`), stated once here because three readers now need it. */
export function goalLedgerPathFor(goalDir: string): string {
  return path.join(path.dirname(goalDir), ".quay", "gate-events.jsonl");
}

export function acCostCalibrationPathFor(goalDir: string): string {
  return path.join(path.dirname(goalDir), GOAL_AC_COST_CALIBRATION_REL);
}

export function freshAcCostCalibration(): GoalAcCostCalibration {
  return {
    schema: GOAL_AC_COST_CALIBRATION_SCHEMA,
    derivation: GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION,
    producedBy: "",
    ledgerBytesScanned: 0,
    skippedLines: 0,
    updatedAt: "",
    acs: {},
  };
}

/** WHY the carrier could not be read — ONE VALUE PER DISTINGUISHABLE STATE (hard rule 3b).
 *
 *  ⛔ The `null` this replaces collapsed four states into one: "the file is not there", "I am not
 *  allowed to open it", "it is half-written", and "some other writer's schema". Six rounds of a dark
 *  AC-1087 carrier were reported as one lumped `carrier-missing-or-unreadable`, so no layer could say
 *  WHY it was dark — and "the producer never ran" was indistinguishable from "the producer wrote
 *  garbage" (the cause tokens below are the AC-1087 criterion's own vocabulary).
 *
 *  Each state also carries what the caller needs to NAME it: the path, the OS error, or the schema
 *  value actually found. A state without evidence would just be a lumped cause wearing a new name. */
export type AcCostCalibrationReadState =
  | { state: "ok"; carrier: GoalAcCostCalibration }
  | { state: "absent"; path: string }
  | { state: "unreadable"; path: string; error: string }
  | { state: "torn"; path: string; error: string }
  | { state: "foreign-schema"; path: string; found: string };

/** The stable cause TOKEN for a non-`ok` state — the single spelling shared by the checker's
 *  `CAUSE=` line and its tests (⛔ never re-spelled at the call site; hard rule 5b). */
export function acCostCalibrationCause(state: AcCostCalibrationReadState): string {
  return `carrier-${state.state}`;
}

/**
 * Read the carrier, ENUMERATING why it is not usable. Never throws, never returns an empty-but-valid
 * carrier: "I could not read the calibration" and "the calibration found nothing" are different
 * answers and every caller must be able to say which (hard rule 3b).
 *
 * The four failure states are separated by WHERE the read stopped, which is also what a repair would
 * have to act on:
 *   · `absent`          — ENOENT: nothing has ever been written there;
 *   · `unreadable`      — the file exists but the OS refused (EACCES / EISDIR / EIO);
 *   · `torn`            — bytes exist but do not parse (a half-applied write, a truncated file);
 *   · `foreign-schema`  — it parses, but it is not this carrier (another writer/schema version).
 */
export function readAcCostCalibrationState(goalDir: string): AcCostCalibrationReadState {
  const file = acCostCalibrationPathFor(goalDir);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === "ENOENT") return { state: "absent", path: file };
    return { state: "unreadable", path: file, error: `${err.code ?? ""}: ${err.message}`.trim() };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    // The bytes are there but no JSON reader can use them — the write was torn, not absent.
    return { state: "torn", path: file, error: (e as Error).message };
  }
  if (parsed === null || typeof parsed !== "object") {
    return { state: "foreign-schema", path: file, found: typeof parsed };
  }
  const o = parsed as Record<string, unknown>;
  if (o.schema !== GOAL_AC_COST_CALIBRATION_SCHEMA) {
    return { state: "foreign-schema", path: file, found: `schema=${JSON.stringify(o.schema)}` };
  }
  const acs = o.acs;
  if (acs === null || typeof acs !== "object") {
    return { state: "foreign-schema", path: file, found: `acs=${acs === null ? "null" : typeof acs}` };
  }
  return {
    state: "ok",
    carrier: {
      schema: GOAL_AC_COST_CALIBRATION_SCHEMA,
      // ⛔ A carrier that predates the stamp, and one whose stamp is not a finite number, both mean
      // the same thing — "an UNKNOWN fold wrote these bytes" — and both are STALE by definition
      // (`openAcCostCalibration` re-folds). They are deliberately NOT a fifth failure state: the
      // carrier is perfectly usable, its derivation is merely not the current one.
      derivation: Number.isFinite(o.derivation) ? (o.derivation as number) : null,
      producedBy: typeof o.producedBy === "string" ? o.producedBy : "",
      ledgerBytesScanned: Number.isFinite(o.ledgerBytesScanned) ? (o.ledgerBytesScanned as number) : 0,
      skippedLines: Number.isFinite(o.skippedLines) ? (o.skippedLines as number) : 0,
      updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : "",
      acs: acs as Record<string, GoalAcCostCalibrationEntry>,
    },
  };
}

/** The two-valued projection of {@link readAcCostCalibrationState} — kept for callers that only ask
 *  "did a usable carrier load?". ⛔ A caller that must REPORT the cause has to use the state form:
 *  `null` cannot say which of the four states it was (that collapse was this task's defect). */
export function readAcCostCalibration(goalDir: string): GoalAcCostCalibration | null {
  const s = readAcCostCalibrationState(goalDir);
  return s.state === "ok" ? s.carrier : null;
}

// ── the PRODUCER's own failure record ────────────────────────────────────────────────────────────
//
// The carrier is written by a producer that is deliberately BEST-EFFORT (a failed derived write must
// not fail a rotation whose verdict is already in the ledger). That design is right — but it made the
// failure UNOBSERVABLE: `catch { acCostCal = null }` left no trace anywhere, so a store whose carrier
// had never been produced once looked exactly like a store whose carrier had just been written.
// ⇒ every failed production attempt now leaves ONE record next to the carrier, and a successful write
// deletes it. The checker reports it as `PRODUCER=…` beside `CAUSE=carrier-absent`, so "no producer
// has ever run" (no record) and "the producer failed at stage X with error Y" (record) are different
// answers (hard rule 3b). ⛔ This is NOT a second carrier and not a second mechanism: it is the
// producer's failure evidence, owned by the same module that owns the carrier.

export const GOAL_AC_COST_PRODUCER_FAILURE_SCHEMA = 1;

export interface GoalAcCostProducerFailure {
  schema: number;
  /** Which production stage failed (`open` / `ledger-rebuild` / `append-hook`). */
  stage: string;
  /** The error's message, single-line, truncated. */
  error: string;
  /** The OS error code when there is one (`ENOSPC`, `EACCES`, …), else `""`. */
  code: string;
  /** When the failed attempt happened (ISO). */
  failedAt: string;
}

export function acCostProducerFailurePathFor(goalDir: string): string {
  return path.join(path.dirname(goalDir), ".quay", "goal-ac-cost-calibration.producer.json");
}

/** Record a failed production attempt. ⛔ Best-effort by design (the caller is already on a failure
 *  path); a recorder that throws would turn "the carrier is dark" into "the rotation died". */
export function recordAcCostProducerFailure(
  goalDir: string,
  o: { stage: string; error: unknown },
  nowIso: string = new Date().toISOString(),
): void {
  try {
    const e = o.error as NodeJS.ErrnoException | undefined;
    const rec: GoalAcCostProducerFailure = {
      schema: GOAL_AC_COST_PRODUCER_FAILURE_SCHEMA,
      stage: o.stage,
      // One line, bounded: the record is read by a human-facing checker line.
      error: String(e?.message ?? o.error ?? "unknown error").replace(/\s+/g, " ").slice(0, 300),
      code: typeof e?.code === "string" ? e.code : "",
      failedAt: nowIso,
    };
    const file = acCostProducerFailurePathFor(goalDir);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(rec, null, 2)}\n`);
    fs.renameSync(tmp, file);
  } catch {
    /* the failure record is itself derived evidence — never let it mask the original failure */
  }
}

/** Read the last recorded production failure, or null when none is recorded / it is unreadable. */
export function readAcCostProducerFailure(goalDir: string): GoalAcCostProducerFailure | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(acCostProducerFailurePathFor(goalDir), "utf8")) as Record<string, unknown>;
    if (parsed === null || typeof parsed !== "object") return null;
    if (parsed.schema !== GOAL_AC_COST_PRODUCER_FAILURE_SCHEMA) return null;
    return {
      schema: GOAL_AC_COST_PRODUCER_FAILURE_SCHEMA,
      stage: typeof parsed.stage === "string" ? parsed.stage : "",
      error: typeof parsed.error === "string" ? parsed.error : "",
      code: typeof parsed.code === "string" ? parsed.code : "",
      failedAt: typeof parsed.failedAt === "string" ? parsed.failedAt : "",
    };
  } catch {
    return null;
  }
}

/** Drop the failure record after a SUCCESSFUL production. ⛔ Called from `writeAcCostCalibration`
 *  (the one place a carrier becomes real), so a months-old ENOSPC can never be reported as the
 *  current reason for a carrier that is now being written every round. */
export function clearAcCostProducerFailure(goalDir: string): void {
  try {
    fs.rmSync(acCostProducerFailurePathFor(goalDir), { force: true });
  } catch {
    /* stale evidence is a nuisance, not a failure of the rotation */
  }
}

/** Write the carrier ATOMICALLY (tmp + rename in the same directory): a reader must never observe
 *  half a carrier, and a crash mid-write must leave the PREVIOUS one intact (the resume point is
 *  the carrier's whole value — a torn one would silently re-fold or skip bytes).
 *
 *  ⛔ THE ONE PLACE `derivation` IS STAMPED. Every byte in this carrier was folded by THIS version's
 *  predicate — the writer is downstream of exactly one fold function — so the stamp belongs here and
 *  nowhere else: a caller cannot accidentally write a carrier that claims a version it was not folded
 *  by, and a caller cannot forget the field either. (A caller that wanted to write a STALE carrier
 *  has to write the file by hand, which is precisely what the invalidation arm of
 *  `plugin/test/goal-ac-cost-calibration-derivation.test.mjs` does to reproduce a legacy carrier.) */
export function writeAcCostCalibration(goalDir: string, cal: GoalAcCostCalibration): void {
  cal.derivation = GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION;
  const file = acCostCalibrationPathFor(goalDir);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(cal, null, 2)}\n`);
  fs.renameSync(tmp, file);
  // A carrier that IS on disk retires any recorded production failure: the record describes the
  // CURRENT reason the carrier is unusable, and a stale one would report a cause that no longer holds
  // (hard rule 4 — a reading that cannot change when the world changes is not a reading).
  clearAcCostProducerFailure(goalDir);
}

/** Fold ONE ledger row into the carrier. Pure apart from the in-place mutation of `cal`.
 *
 *  The three readings are the AC-1087 criterion's own, unchanged:
 *    · the DURATION is `payload.durationMs` and only when it is a finite number (an event without
 *      one is "not measured" — ⛔ never a 0);
 *    · the KILL is `verdict:"not-evaluated"` AND `isGoalAcCostKill` says so — the producer's own
 *      `payload.cause` when the row carries one (`timeout`/`spawn`), else the head-anchored reason
 *      for pre-`cause` rows. ⛔ Never a substring scan: a refusal that names an artifact containing
 *      a kill token is not a kill, and `killCount` is monotone, so a mis-fold is permanent;
 *    · the DECLARATION is whatever `timeoutMs` was in force when the row was folded (the ledger
 *      does not carry it, so the caller supplies it — see `openAcCostCalibration`).
 *  ⛔ Monotone: `maxDurationMs` never shrinks and `killCount` never resets, so folding the same
 *  history twice yields the same reading as folding it once (that is what makes a resumed rebuild
 *  safe). `killCount` itself is the one non-idempotent value, which is why the resume point is
 *  advanced past every folded row instead of re-reading it. */
export function applyGoalEventToCalibration(
  cal: GoalAcCostCalibration,
  row: GoalLedgerRow,
  declaredTimeoutMs: number | null,
  nowIso: string,
): void {
  if (row.id === "") return;
  const p = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
  const duration = Number.isFinite(p.durationMs) ? (p.durationMs as number) : null;
  const reason = typeof p.reason === "string" ? p.reason : "";
  const killed = isGoalAcCostKill(row);
  if (duration === null && !killed) return; // nothing this carrier measures — ⛔ don't create an entry
  // ⛔ The EVENT's own timestamp, not the fold time: a cold rebuild folds the whole history in
  // seconds, so stamping rows with "now" would report a 2026-09 kill as having happened during the
  // rebuild — a reading that changes meaning depending on when it was produced (hard rule 4).
  // `nowIso` is only the fallback for a row that carries no usable timestamp.
  const at = typeof row.timestamp === "string" && row.timestamp !== "" ? row.timestamp : nowIso;
  const prev: GoalAcCostCalibrationEntry = cal.acs[row.id] ?? {
    maxDurationMs: null,
    durationSamples: 0,
    killCount: 0,
    lastKillReason: "",
    lastKillAt: null,
    declaredTimeoutMsAtKill: null,
    updatedAt: at,
  };
  const next: GoalAcCostCalibrationEntry = { ...prev };
  if (duration !== null) {
    next.durationSamples = prev.durationSamples + 1;
    next.maxDurationMs = prev.maxDurationMs === null ? duration : Math.max(prev.maxDurationMs, duration);
  }
  if (killed) {
    next.killCount = prev.killCount + 1;
    next.lastKillReason = reason.slice(0, 160);
    next.lastKillAt = at;
    next.declaredTimeoutMsAtKill = declaredTimeoutMs;
  }
  next.updatedAt = at;
  cal.acs[row.id] = next;
}

/**
 * Scan `logPath` from `startOffset` to EOF, handing every `gate:"goal"` row to `visit`.
 *
 * DIFFERENCES FROM `scanGoalLedger` (deliberate, and both are load-bearing here):
 *   1. **Resumable**: `endOffset` is `startOffset` + bytes of COMPLETE lines, so an interrupted
 *      rebuild continues instead of restarting. A trailing line with no `\n` is NOT consumed (a
 *      crashed writer's half line would otherwise be folded as a truncated row and its completion
 *      would then be read as garbage) — a healthy ledger always ends with `\n`.
 *   2. **One corrupt line does not discard the history** (硬规则 3b's other half): `scanGoalLedger`
 *      returns `false` so its callers can drop a PREFIX; a carrier cannot do that — dropping 900k
 *      folded rows because line 900,001 is torn would be strictly worse than skipping it. Skipped
 *      lines are COUNTED (`skipped`) and carried in the carrier, so "unreadable" stays visible
 *      instead of becoming "no violations".
 *   `onProgress` fires every `checkpointBytes` so the caller can persist the resume point.
 */
export function scanGoalLedgerFrom(
  logPath: string,
  startOffset: number,
  visit: (row: GoalLedgerRow) => void,
  opts: {
    checkpointBytes?: number;
    onProgress?: (endOffset: number) => void;
    /** Counted, never thrown: called once per unparseable line. */
    onSkip?: () => void;
  } = {},
): { complete: boolean; endOffset: number; skipped: number } {
  const checkpointBytes = opts.checkpointBytes ?? GOAL_AC_COST_CHECKPOINT_BYTES;
  let fd: number;
  try {
    fd = fs.openSync(logPath, "r");
  } catch {
    return { complete: false, endOffset: startOffset, skipped: 0 };
  }
  let skipped = 0;
  let consumed = 0; // bytes of COMPLETE (newline-terminated) lines seen since startOffset
  let sinceCheckpoint = 0;
  // ⛔ The read position is TRACKED, never implicit (`fs.readSync(..., null)` always reads from byte
  // 0, so a resumed scan would re-fold the whole ledger and double-count every kill).
  let readPos = startOffset;
  try {
    const decoder = new StringDecoder("utf8");
    const chunk = Buffer.allocUnsafe(GOAL_LEDGER_CHUNK_BYTES);
    let carry = "";
    const consume = (line: string): void => {
      if (line === "") return;
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(line) as Record<string, unknown>;
      } catch {
        skipped += 1;
        opts.onSkip?.();
        return;
      }
      if (ev.gate !== "goal") return;
      const id = String(ev.pipeline_id ?? ev.item_id ?? "");
      if (id === "") return;
      visit({ id, timestamp: ev.timestamp, verdict: ev.verdict, actor: ev.actor, payload: ev.payload });
    };
    for (;;) {
      // ⛔ EXPLICIT read position, never the implicit "current offset": a RESUMED scan starts at
      // `startOffset`, while `fs.readSync(fd, chunk, 0, n, null)` always starts at byte 0 — which
      // silently re-folds the whole ledger and double-counts every kill on each catch-up. (Caught by
      // the decay arm of plugin/test/goal-ac-cost-calibration-check.test.mjs: killCount 1 → 2.)
      const n = fs.readSync(fd, chunk, 0, GOAL_LEDGER_CHUNK_BYTES, readPos);
      if (n <= 0) break;
      readPos += n;
      const text = carry + decoder.write(chunk.subarray(0, n));
      const lines = text.split("\n");
      carry = lines.pop() ?? "";
      // Everything except the trailing partial line is complete: advance by its byte length.
      for (const line of lines) {
        consume(line);
        consumed += Buffer.byteLength(line, "utf8") + 1; // + the "\n"
      }
      sinceCheckpoint += n;
      if (sinceCheckpoint >= checkpointBytes) {
        sinceCheckpoint = 0;
        opts.onProgress?.(startOffset + consumed);
      }
    }
    // ⛔ `carry` (a trailing line with no newline) is deliberately NOT consumed — see (1) above.
    return { complete: true, endOffset: startOffset + consumed, skipped };
  } catch {
    return { complete: false, endOffset: startOffset + consumed, skipped };
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      /* best-effort */
    }
  }
}

/**
 * Bring the carrier up to the LEDGER's current end — the cold-start / catch-up entry point.
 *
 * Three cases, one code path:
 *   · no usable carrier (missing / torn / foreign schema / resume point beyond EOF because the
 *     ledger was rotated) ⇒ start from byte 0 with an empty accumulator;
 *   · a usable carrier folded by a DIFFERENT derivation (`derivation` ≠ the current
 *     `GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION`, including the version-less legacy carrier whose
 *     stamp is `null`) ⇒ ALSO start from byte 0, through this same rebuild path: its `acs` are not
 *     readings of the current predicate, and since `killCount` is monotone a resumed fold could never
 *     retract them. ⛔ A version mismatch that kept the old accumulator would reproduce the exact
 *     defect this field exists to close;
 *   · a usable carrier whose `derivation` matches ⇒ continue from `ledgerBytesScanned` (the O(1)
 *     steady-state path — ⛔ a matching version must NEVER trigger a full re-scan).
 * The scan CHECKPOINTS every `GOAL_AC_COST_CHECKPOINT_BYTES`, so an interrupted rebuild keeps
 * everything it folded; `producedBy` names which writer last touched the carrier (`rebuild` here),
 * because a reading whose provenance is unknown must not be indistinguishable from a calibrated one.
 *
 * ⛔ `declaredTimeoutMsFor` is REQUIRED. The ledger carries no record declaration, so a cold rebuild
 * that cannot resolve one would store `null` for every kill — the same value as "no declaration was
 * in force", which is exactly the collapse hard rule 3b forbids. Making it required means a caller
 * that cannot supply the lookup must say so instead of silently minting a wrong reading.
 */
export function openAcCostCalibration(
  goalDir: string,
  o: {
    declaredTimeoutMsFor: (id: string) => number | null;
    nowIso?: () => string;
    checkpointBytes?: number;
  },
): GoalAcCostCalibration {
  const nowIso = o.nowIso ?? (() => new Date().toISOString());
  const logPath = goalLedgerPathFor(goalDir);
  let size = 0;
  try {
    size = fs.statSync(logPath).size;
  } catch {
    size = 0; // no ledger: an empty carrier at offset 0 is the honest reading (hard rule 6)
  }
  const loaded = readAcCostCalibration(goalDir);
  // ⛔ THREE conditions. The third is what makes a corrected predicate able to RETRACT an older
  // predicate's monotone readings; dropping it re-opens AC-1112/AC-927 (a 1.2ms "kill at a 60000ms
  // bound" surviving forever). The first two are the pre-existing resume guards — a resume point past
  // EOF (rotated ledger) is just as unusable as a missing carrier.
  const derivationCurrent = loaded !== null && loaded.derivation === GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION;
  const resumed = derivationCurrent && (loaded as GoalAcCostCalibration).ledgerBytesScanned <= size;
  const cal: GoalAcCostCalibration = resumed
    ? { ...(loaded as GoalAcCostCalibration), acs: { ...(loaded as GoalAcCostCalibration).acs } }
    : freshAcCostCalibration();
  const resumeAt = resumed ? (loaded as GoalAcCostCalibration).ledgerBytesScanned : 0;

  const fold = (row: GoalLedgerRow): void => applyGoalEventToCalibration(cal, row, o.declaredTimeoutMsFor(row.id), nowIso());
  const scanned = scanGoalLedgerFrom(logPath, resumeAt, fold, {
    checkpointBytes: o.checkpointBytes,
    onSkip: () => { cal.skippedLines += 1; },
    onProgress: (endOffset) => {
      cal.ledgerBytesScanned = endOffset;
      cal.producedBy = "goal-store:ledger-rebuild";
      cal.updatedAt = nowIso();
      writeAcCostCalibration(goalDir, cal);
    },
  });
  cal.ledgerBytesScanned = scanned.endOffset;
  // Write when the reading MOVED (new bytes folded) or when there was no usable carrier to begin
  // with (including "resume point beyond EOF" — a rotated ledger must not leave the stale carrier
  // in place). ⛔ Never on a no-op catch-up: `updatedAt` advancing without new bytes would be a
  // reading that claims to have measured something it did not (hard rule 4).
  if (scanned.endOffset > resumeAt || !resumed) {
    cal.producedBy = "goal-store:ledger-rebuild";
    cal.updatedAt = nowIso();
    writeAcCostCalibration(goalDir, cal);
  }
  return cal;
}

/**
 * The O(1) append hook: fold the row the sweep JUST appended and advance the resume point past it.
 * ⛔ Caller order matters — `appendGateEvent` first, this second, and `cal` must be the object
 * `openAcCostCalibration` returned for the SAME sweep invocation: the resume point is set to the
 * ledger's current size on the documented single-writer assumption (M161), so a row that this
 * process appended is exactly the last byte in the file.
 * ⛔ Best-effort by design: a carrier write failure must not fail a rotation whose verdict is
 * already in the ledger. It is safe to swallow because the carrier is DERIVED — the next
 * `openAcCostCalibration` re-folds every byte the failed write left behind, and a carrier that
 * cannot be produced at all makes the checker exit 3 with a CAUSE (never a false green).
 */
export function recordAcCostEvent(
  goalDir: string,
  cal: GoalAcCostCalibration,
  row: GoalLedgerRow,
  declaredTimeoutMs: number | null,
  nowIso: string = new Date().toISOString(),
): void {
  try {
    applyGoalEventToCalibration(cal, row, declaredTimeoutMs, nowIso);
    cal.ledgerBytesScanned = fs.statSync(goalLedgerPathFor(goalDir)).size;
    cal.producedBy = "goal-store:append-hook";
    cal.updatedAt = nowIso;
    writeAcCostCalibration(goalDir, cal);
  } catch (e) {
    // ⛔ Swallowed FOR THE ROTATION (the ledger is still the source of truth — see the doc comment),
    // but NOT silently: the failure is recorded beside the carrier so the checker can name it
    // (`PRODUCER=`) instead of reporting a bare "absent" (硬规则 3b).
    recordAcCostProducerFailure(goalDir, { stage: "append-hook", error: e }, nowIso);
  }
}
