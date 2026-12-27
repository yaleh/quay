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
//   · `recordAcCostEvent` — the O(1) append hook the sweep calls right after `appendGateEvent`,
//     so steady-state cost is proportional to one event, not to the ledger (309MB / 973k events).
// WHY IT LIVES HERE: the carrier is a DERIVED READING OF THE LEDGER, the same family as `gateTails`
// and `ledgerEvidenceMap` (硬规则 5b: one home per ledger-derived reading). The shapes are in
// `goal-store-types.ts`; the producer hook is the sweep's (which is the only unconditional appender
// of goal events, hence the only place an append is always observable in-process).
//
// ⛔ THREE-VALUED BY CONSTRUCTION: a missing / unparseable / foreign-schema carrier is `null` from
// `readAcCostCalibration`, NEVER an empty-but-valid carrier — the checker turns `null` into exit 3
// with a CAUSE, never into "no violations" (hard rule 3b).

/** Repo-relative location of the carrier, under the same `.quay/` the ledger lives in. */
export const GOAL_AC_COST_CALIBRATION_REL = path.join(".quay", "goal-ac-cost-calibration.json");

/** The kill predicate — THE definition, shared by the carrier's producer and (via the same regex
 *  in prose) the AC-1087 criterion: a `not-evaluated` verdict whose reason names a bound kill or a
 *  spawn failure. Kept as one exported constant so the carrier and the criterion cannot drift. */
export const GOAL_AC_COST_KILL_REASON_RE = /timeout|SIGKILL|spawn/i;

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
    producedBy: "",
    ledgerBytesScanned: 0,
    skippedLines: 0,
    updatedAt: "",
    acs: {},
  };
}

/** Read the carrier, or `null` when it does not exist / cannot be read / carries a foreign schema.
 *  ⛔ `null` (not an empty carrier): "I could not read the calibration" and "the calibration found
 *  nothing" are different answers and the caller must be able to say which (hard rule 3b). */
export function readAcCostCalibration(goalDir: string): GoalAcCostCalibration | null {
  let raw: string;
  try {
    raw = fs.readFileSync(acCostCalibrationPathFor(goalDir), "utf8");
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object") return null;
  const o = parsed as Record<string, unknown>;
  if (o.schema !== GOAL_AC_COST_CALIBRATION_SCHEMA) return null;
  const acs = o.acs;
  if (acs === null || typeof acs !== "object") return null;
  return {
    schema: GOAL_AC_COST_CALIBRATION_SCHEMA,
    producedBy: typeof o.producedBy === "string" ? o.producedBy : "",
    ledgerBytesScanned: Number.isFinite(o.ledgerBytesScanned) ? (o.ledgerBytesScanned as number) : 0,
    skippedLines: Number.isFinite(o.skippedLines) ? (o.skippedLines as number) : 0,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : "",
    acs: acs as Record<string, GoalAcCostCalibrationEntry>,
  };
}

/** Write the carrier ATOMICALLY (tmp + rename in the same directory): a reader must never observe
 *  half a carrier, and a crash mid-write must leave the PREVIOUS one intact (the resume point is
 *  the carrier's whole value — a torn one would silently re-fold or skip bytes). */
export function writeAcCostCalibration(goalDir: string, cal: GoalAcCostCalibration): void {
  const file = acCostCalibrationPathFor(goalDir);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(cal, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

/** Fold ONE ledger row into the carrier. Pure apart from the in-place mutation of `cal`.
 *
 *  The three readings are the AC-1087 criterion's own, unchanged:
 *    · the DURATION is `payload.durationMs` and only when it is a finite number (an event without
 *      one is "not measured" — ⛔ never a 0);
 *    · the KILL is `verdict:"not-evaluated"` + a timeout/SIGKILL/spawn reason;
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
  const killed = String(row.verdict ?? "") === "not-evaluated" && GOAL_AC_COST_KILL_REASON_RE.test(reason);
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
 * Two cases, one code path:
 *   · no usable carrier (missing / torn / foreign schema / resume point beyond EOF because the
 *     ledger was rotated) ⇒ start from byte 0 with an empty accumulator;
 *   · a usable carrier ⇒ continue from `ledgerBytesScanned`.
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
  const resumed = loaded !== null && loaded.ledgerBytesScanned <= size;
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
  } catch {
    /* derived state — the ledger is still the source of truth (see the doc comment) */
  }
}
