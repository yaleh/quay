// quay Core: the goal store's LEDGER read substrate — the bounded scan of
// `<workspaceRoot>/.quay/gate-events.jsonl` and the two derived maps over it.
//
// Extracted verbatim from `./goal-store.ts` (tasks/gap-routine-architecture-analysis-god-function-
// creategoalstore). These were already free functions taking only a path, so the move leaves their
// behaviour byte-identical; the store now imports them instead of owning them.
//
// Two readers, two questions (⛔ one scan each, bounded memory):
//   · `gateTails`         — per-record LAST event + last ROTATION-written event (the rotation's
//                           eligibility and the amendment gate read this).
//   · `ledgerEvidenceMap` — per-record ledger-DERIVED evidence (the view-model's `evidence`).
// `SWEEP_ACTOR` / `AMEND_ACTOR` live here because `gateTails` is the ONE place that classifies a
// row as rotation-written; a second copy of those strings would silently stop matching.

import fs from "node:fs";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import {
  GOAL_AC_COST_CALIBRATION_SCHEMA,
  type GoalAcCostCalibration,
  type GoalAcCostCalibrationEntry,
} from "./goal-store-types.ts";

export const SWEEP_ACTOR = "goal-sweep";
/** The AMENDMENT dry-run's actor — deliberately a DIFFERENT string from `SWEEP_ACTOR`
 *  (gap-ac242-derived-criterion-double-judged-and-amendment-unguarded, defect ②):
 *  「对一条已 achieved 的 AC 修订 criterion」时，本轮对**新**判据的空跑以本 actor 落账，读台账的人
 *  能区分「轮转按年龄轮到了它」与「判据文本变了，所以立刻重跑了一次」——两者是不同的**成因**，
 *  用同一个 actor 记就不可归因（硬规则 3：枚举态而非布尔态；这里的第二态就是「为什么这次跑了它」）。
 *  ⛔ 它与 `SWEEP_ACTOR` 一样是**轮转写者**：`gateTails` 把两者的尾部都读进 `lastSweep`（见下），
 *  否则这条空跑写下的 verdict 不会被判定面读到，机制就等于没接。 */
export const AMEND_ACTOR = "goal-amend";

/** One `gate:"goal"` ledger row, reduced to the fields a rotation judgment needs.
 *  `criterionHash` = the criterion fingerprint the writer verified (`payload.criterionHash`),
 *  empty string when the event predates the amendment gate or carries none — see
 *  `checkStalePass`, where "no fingerprint" is read as「不知道这条 verdict 针对哪一版判据」,
 *  ⛔ never as "it matches the current one" (hard rule 3b: 读不懂输入不得伪装成合格). */
export type GateTail = { at: string; verdict: string; actor: string; reason: string; criterionHash: string };

/**
 * Per-record ledger TAILS in ONE pass: `last` = the most recent `gate:"goal"` event for the id;
 * `lastSweep` = the most recent one written by the ROTATION (`actor` ∈ {`SWEEP_ACTOR`, `AMEND_ACTOR`}).
 * Two maps because they answer two different questions — "what does the ledger say" vs "has the
 * rotation actually looked at this recently" — and collapsing them would make a rotation-written
 * verdict indistinguishable from a per-round-loop one (hard rule 4b: the tail is read as a proxy for
 * current truth, so who wrote it and when is part of the reading, not decoration).
 *
 * ⚠️ `AMEND_ACTOR` counts as a rotation writer ON PURPOSE: the amendment dry-run IS a re-verification
 * (it runs the criterion and records the verdict) — the only difference is WHY this one was picked.
 * Excluding it would make an amendment-triggered verdict invisible to the judgment it exists to feed.
 */
// ── the BOUNDED goal-ledger scan (gap-suite-heavy-files-and-phase-concurrency-…) ─────────────────
// THE DEFECT THIS REPLACES. Both readers below used to call
// `queryGateEvents(logPath, { gate: "goal" })`, which materializes a `GateEvent[]` for the WHOLE
// ledger before either of them looks at a single row. Measured 2026-10-16 on the production ledger
// (148.7 MB / 560,752 lines, 559,192 of them `gate:"goal"`): **588.6 MB heap + 781 MB peak RSS per
// call**, paid on EVERY goal read (`get()` and `list()` both reach `ledgerEvidenceMap`). Four
// otherwise-trivial suite files that only READ the stored criterion — ac341, ac260-ac261, ac272,
// gap-dashboard-goal-card-… — were measured at 1.7-1.8 GB peak for exactly this reason, and at
// 64-way under the 16 GiB suite cgroup that is what tipped the main phase into OOM. The cost is not
// the ledger's content, it is the ARRAY: every row is parsed and retained even though both callers
// keep only an id-keyed running maximum.
//
// WHAT THIS DOES INSTEAD. Scan the file in fixed-size chunks, parse ONE line at a time, and hand
// each `gate:"goal"` row to `visit` — so the live set is one decoded line plus the caller's own (id
// → ≤5 fields) accumulators, and the peak no longer tracks the ledger's length. The answers are
// unchanged by construction: on-disk order is preserved, so "last wins" and "first seen" still
// resolve to the same rows the eager array gave.
//
// FORMAT CONSTRAINT. `core/gate-event-store.ts` owns the JSONL contract (one GateEvent per line);
// this is the same read without the array, deliberately NOT a second format — the row shape below
// mirrors the `GateEvent` fields the two readers actually consume.
//
// ⛔ `StringDecoder`, not `Buffer.toString()` per chunk: a multi-byte character can straddle a chunk
// boundary and decoding the halves independently would corrupt the line (the ledger carries CJK task
// subjects).
//
// FAIL-SAFE, byte-compatible with the call it replaces: `queryGateEvents` built its array EAGERLY,
// so one malformed line threw before ANY caller saw a row and the caller's `catch` returned an empty
// result. `false` reproduces that exactly — the caller must discard what it accumulated so far,
// never keep a prefix of the ledger (a half-read ledger is not "no evidence", it is "unknown", and
// hard rule 3b forbids the two sharing an output).
export type GoalLedgerRow = { id: string; timestamp: unknown; verdict: unknown; actor: unknown; payload: unknown };

/** Fixed chunk size, so the scan's own memory is O(chunk) and independent of the ledger's size. */
export const GOAL_LEDGER_CHUNK_BYTES = 1 << 20;

/** Visit every `gate:"goal"` row on disk at `logPath`, in append order, with bounded memory.
 *  Returns `true` when the whole ledger was read; `false` when it could not be (unreadable /
 *  malformed) — in which case the caller has seen a PREFIX and must discard it. A missing ledger is
 *  `true` with no rows (a fresh checkout has no evidence — hard rule 6, missing ≠ false). */
export function scanGoalLedger(logPath: string, visit: (row: GoalLedgerRow) => void): boolean {
  let fd: number;
  try {
    fd = fs.openSync(logPath, "r");
  } catch {
    return true; // no ledger ⇒ no rows (the eager read produced `[]` for the same reason)
  }
  try {
    const decoder = new StringDecoder("utf8");
    const chunk = Buffer.allocUnsafe(GOAL_LEDGER_CHUNK_BYTES);
    let carry = "";
    const consume = (line: string): void => {
      if (line === "") return; // blank lines: `queryGateEvents` filtered these before parsing
      const ev = JSON.parse(line) as Record<string, unknown>;
      if (ev.gate !== "goal") return;
      const id = String(ev.pipeline_id ?? ev.item_id ?? "");
      if (id === "") return;
      visit({ id, timestamp: ev.timestamp, verdict: ev.verdict, actor: ev.actor, payload: ev.payload });
    };
    for (;;) {
      const n = fs.readSync(fd, chunk, 0, GOAL_LEDGER_CHUNK_BYTES, null);
      if (n <= 0) break;
      const text = carry + decoder.write(chunk.subarray(0, n));
      const lines = text.split("\n");
      carry = lines.pop() ?? "";
      for (const line of lines) consume(line);
    }
    carry += decoder.end();
    if (carry !== "") consume(carry);
    return true;
  } catch {
    return false; // unreadable/malformed ⇒ the caller keeps NO evidence (never crashes a read)
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      /* best-effort */
    }
  }
}

export function gateTails(goalDir: string): { last: Map<string, GateTail>; lastSweep: Map<string, GateTail> } {
  const last = new Map<string, GateTail>();
  const lastSweep = new Map<string, GateTail>();
  const logPath = path.join(path.dirname(goalDir), ".quay", "gate-events.jsonl");
  const complete = scanGoalLedger(logPath, ({ id, timestamp, verdict, actor, payload }) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    const row: GateTail = {
      at: String(timestamp ?? ""),
      verdict: String(verdict ?? ""),
      actor: String(actor ?? ""),
      reason: typeof p.reason === "string" ? p.reason : "",
      criterionHash: typeof p.criterionHash === "string" ? p.criterionHash : "",
    };
    last.set(id, row); // append order = on-disk order ⇒ the LAST matching event wins
    if (row.actor === SWEEP_ACTOR || row.actor === AMEND_ACTOR) lastSweep.set(id, row);
  });
  // An unreadable/malformed ledger yields NO tails — the partial scan's rows are discarded, exactly
  // as the eager read threw before the caller's loop started (never a half-read tail).
  return complete ? { last, lastSweep } : { last: new Map(), lastSweep: new Map() };
}

// ── evidence is ledger-DERIVED (gap-goal-evidence-cache-should-not-enter-git) ───────────────────
// `evidence` is NOT a stored field: it is the gitignored `.quay/gate-events.jsonl`'s LAST
// `gate:"goal"` event for a record, read back into the view-model at read time. The ledger path is
// DERIVED from goalDir (`<workspaceRoot>/.quay/gate-events.jsonl`, where goalDir is
// `<workspaceRoot>/goals`) — the same `dirname(goalDir)` derivation `readGoalConfig` already uses.
// A fresh checkout with no ledger ⇒ no evidence ⇒ notEvaluated / "—" (hard rule 6: missing =
// not-checked, not false). This is the SINGLE point both consumers share: `checkStaleness` reads
// `ac.evidence.at` from `list()`'s view-models, and the native provider's `goal_list`/`goal_get`
// verbs surface the same view-models to serve-goal.
export type LedgerEvidence = { at?: string; verdict?: string; reading?: string; firstAt?: string };

export function ledgerEvidenceMap(goalDir: string): Map<string, LedgerEvidence> {
  const map = new Map<string, LedgerEvidence>();
  const logPath = path.join(path.dirname(goalDir), ".quay", "gate-events.jsonl");
  const complete = scanGoalLedger(logPath, ({ id, timestamp, verdict, payload }) => {
    const reading = payload && typeof payload === "object"
      && typeof (payload as Record<string, unknown>).reason === "string"
      ? (payload as Record<string, unknown>).reason as string
      : undefined;
    // Append order = on-disk order, so the LAST matching event wins (the most recent). `firstAt`
    // keeps the FIRST matching event (the earliest evidence) — the SAME single pass supplies both
    // extremes with zero extra I/O (firstEvidenceAt's min is the first-seen timestamp).
    const prev = map.get(id);
    map.set(id, {
      at: timestamp as string | undefined,
      verdict: verdict as string | undefined,
      reading,
      firstAt: prev?.firstAt ?? (timestamp as string | undefined),
    });
  });
  // An unreadable/malformed ledger yields NO evidence for any record: the partial scan's rows are
  // discarded, exactly as the eager read threw before the caller's loop started.
  return complete ? map : new Map();
}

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
