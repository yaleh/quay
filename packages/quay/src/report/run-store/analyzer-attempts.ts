// report/run-store/analyzer-attempts.ts — THE ATTEMPT'S OWN RAW-REPLY CARRIER
// (task gap-domain-history-q8-offline-readiness, leg 2; repairs the Q8 leg where a decoder
//  REJECTION erased the bytes it rejected).
//
// ── WHY THIS CARRIER EXISTS (the measured Q8 loss) ─────────────────────────────────────────────
// The shared analyzer shard cache (`model-shards.ts#writeAnalyzerShard`) stores the COMPLETE raw
// reply — but only for an answer the codec ACCEPTED. A rejected answer left exactly one trace: the
// sentence `${code}: ${subject}: ${reason}` on the run's ledger. The bytes were dropped at the
// throw, so 「模型到底回了什么」 was UNRECOVERABLE — and a reason string cannot be replayed by a
// codec, a later reader, or an auditor. That is 硬规则 3b's mirror: 「读不懂」 became
// indistinguishable from 「没有回复」, and the corpus/format attribution debate (Q8 §2) could only be
// settled by re-running the paid evaluation.
//
// ── WHAT IT OWNS ───────────────────────────────────────────────────────────────────────────────
// ONE file per (run, shard, attempt) under the run's OWN directory:
//
//   .quay/reports/runs/<runId>/analyzer-attempts/<shard>--a<attempt>.json
//
// It is written for EVERY actual analyzer attempt — accepted, refused, threw or terminal — BEFORE
// the retry loop can start the next attempt. So a kill between attempt N and N+1 leaves attempt N's
// bytes on disk, which is what makes the attempt ledger's usage reading checkable rather than
// asserted.
//
// ⛔ IT IS NOT A CACHE AND NOT A PUBLICATION INPUT. `readAnalyzerShard` reads
// `analyzers/<kind>/shards/`; this module reads `runs/<runId>/analyzer-attempts/`. A rejected reply
// therefore cannot become a shared-cache hit, a report, or a `latest` movement — the only writer of
// those (`report-service.ts`) never reads this carrier.
//
// ⛔ IMMUTABLE, like the artifact it explains: a second write at the same address is a no-op when
// the bytes are identical and a NAMED throw when they are not. An attempt is a historical fact; a
// silent overwrite would let a resumed run rewrite what the first attempt said.
//
// ⛔ A LEAF of the run-store graph: it imports `./layout.ts` (for `runDir`, the single run-path
// definition), `node:fs`/`node:path`, and the two pure helpers. It imports nothing from `report/`
// and nothing from `report-service.ts`, so it cannot close a directory SCC.

import fs from "node:fs";
import path from "node:path";

import { writeJsonAtomic } from "../../kernel/write-json-atomic.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { stableStringify } from "../../semantic/semantic-fingerprint.ts";
import { runDir } from "./layout.ts";

export const ANALYZER_ATTEMPT_SCHEMA = "quay-analyzer-attempt/v1";
export const ANALYZER_ATTEMPTS_DIR = "analyzer-attempts";

/** The PRODUCER identity an attempt was made under — the same six axes the shard cache keys on,
 *  so an attempt can be joined to the plan that dispatched it without reading the manifest. */
export interface AnalyzerAttemptProducer {
  kind: string;
  schema: string;
  codecVersion: string;
  promptVersion: string;
  model: string;
  planFingerprint: string;
}

/** The four outcomes a single attempt can have. Enumerated, never a boolean: 「被拒绝的回复」,
 *  「调用抛错」, 「传输终止」 and 「接受」 are four different facts about the spend. */
export const ANALYZER_ATTEMPT_OUTCOMES = ["accepted", "refused", "threw", "terminal"] as const;
export type AnalyzerAttemptOutcome = (typeof ANALYZER_ATTEMPT_OUTCOMES)[number];

export interface AnalyzerAttemptRecord {
  schema: typeof ANALYZER_ATTEMPT_SCHEMA;
  runId: string;
  shardId: string;
  shardKind: string;
  level: number;
  /** WHICH EXECUTION of the run this attempt belongs to (`run.executionAttempts`, 1-based). A
   *  resumed execution restarts its per-shard retry counter at 1, so `attempt` alone does not name
   *  one historical act — (execution, attempt) does. */
  execution: number;
  /** 1-based, the same number the run ledger records for this attempt. */
  attempt: number;
  inputHash: string;
  /** The analyzer shard cache key this attempt WOULD have been written under (⚠ would: a refused
   *  answer is never written there). Joins the attempt to the exact prompt/model/plan axis. */
  cacheKey: string;
  producer: AnalyzerAttemptProducer;
  transport: string;
  outcome: AnalyzerAttemptOutcome;
  /** THE COMPLETE RAW REPLY, byte for byte, exactly as the caller returned it. `null` ⇔ the caller
   *  returned no text, and then `rawAbsence` says WHY (⛔ never a blank field: 硬规则 3b). */
  rawText: string | null;
  /** sha256 of `rawText` (sha256 of the EMPTY STRING is NOT used as a sentinel — `rawText:null`
   *  carries "no bytes" on its own). */
  rawHash: string | null;
  rawChars: number | null;
  rawAbsence: string | null;
  /** The codec's named refusal, when the bytes were judged (`refused`). */
  refusal: { code: string; subject: string; reason: string } | null;
  /** The transport terminal, when the caller reported one (`terminal`/`threw`). */
  terminal: string | null;
  usage: { invocations: number; actualTokens: number | null; reported: boolean };
  startedAt: string;
  /** Why the LESSON is separate from the ledger: a failed attempt is a real spend, and this is the
   *  attempt's own clock. */
  endedAt: string;
  recordedAt: string;
  /** Content address over every field above except `recordedAt` and `digest` itself. */
  digest: string;
}

function attemptFileName(shardId: string, attempt: number, execution: number): string {
  return `${String(shardId).replace(/[^A-Za-z0-9._-]/g, "_")}--e${Math.max(1, Math.trunc(execution))}-a${Math.max(1, Math.trunc(attempt))}.json`;
}

export function analyzerAttemptsDir(root: string, runId: string): string {
  return path.join(runDir(root, runId), ANALYZER_ATTEMPTS_DIR);
}

export function analyzerAttemptPath(root: string, runId: string, shardId: string, attempt: number, execution = 1): string {
  return path.join(analyzerAttemptsDir(root, runId), attemptFileName(shardId, attempt, execution));
}

/** The content address of an attempt record. `recordedAt` is DELIBERATELY outside it: re-recording
 *  identical evidence at a later instant is the same fact (the same discipline every frozen address
 *  in this repo follows). */
export function analyzerAttemptDigest(record: object): string {
  const rest: Record<string, unknown> = { ...record };
  delete rest.recordedAt;
  delete rest.digest;
  return sha256Hex(stableStringify({ schema: "quay-analyzer-attempt-digest/v1", ...rest }));
}

export interface AnalyzerAttemptWriteResult {
  path: string;
  /** `false` ⇔ an IDENTICAL record already lived at this address (a resumed execution re-observed
   *  the same attempt). ⛔ A different record is never silently replaced. */
  created: boolean;
  /** The sealed record (digest stamped) — the caller reads back what is actually on disk. */
  record: AnalyzerAttemptRecord;
}

/** Persist ONE attempt. Byte-identical re-writes are idempotent; anything else is a named throw. */
export function writeAnalyzerAttempt(root: string, input: Omit<AnalyzerAttemptRecord, "digest">): AnalyzerAttemptWriteResult {
  const record: AnalyzerAttemptRecord = { ...input, digest: analyzerAttemptDigest(input as unknown as Record<string, unknown>) };
  const file = analyzerAttemptPath(root, record.runId, record.shardId, record.attempt, record.execution ?? 1);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) {
    const existing = readAttemptFile(file);
    if (existing.state === "ok" && existing.record !== null && existing.record.digest === record.digest) {
      return { path: file, created: false, record: existing.record };
    }
    throw new Error(
      `analyzer attempt store: ${file} already holds a DIFFERENT attempt ${existing.record?.digest?.slice(0, 12) ?? "(unreadable)"} — an attempt is an immutable historical fact, never rewritten`,
    );
  }
  writeJsonAtomic(file, record);
  return { path: file, created: true, record };
}

export interface AnalyzerAttemptRead {
  state: "ok" | "absent" | "unreadable";
  record: AnalyzerAttemptRecord | null;
  reason: string | null;
}

function readAttemptFile(file: string): AnalyzerAttemptRead {
  if (!fs.existsSync(file)) return { state: "absent", record: null, reason: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  const record = parsed as AnalyzerAttemptRecord | null;
  if (!record || record.schema !== ANALYZER_ATTEMPT_SCHEMA || typeof record.shardId !== "string" || typeof record.attempt !== "number") {
    return { state: "unreadable", record: null, reason: `not a ${ANALYZER_ATTEMPT_SCHEMA} document` };
  }
  // The digest is RE-DERIVED, never trusted: a hand-edited attempt (e.g. a rewritten `rawText`) must
  // read `unreadable`, not `ok` with different bytes than the ones that were hash-bound.
  const derived = analyzerAttemptDigest(record);
  if (derived !== record.digest) {
    return { state: "unreadable", record, reason: `the record's own digest ${String(record.digest).slice(0, 12)}… does not re-derive (${derived.slice(0, 12)}…) — the bytes were altered after they were recorded` };
  }
  if (record.rawText !== null && (typeof record.rawHash !== "string" || sha256Hex(record.rawText) !== record.rawHash)) {
    return { state: "unreadable", record, reason: "rawText does not hash to its own rawHash" };
  }
  return { state: "ok", record, reason: null };
}

export function readAnalyzerAttempt(root: string, runId: string, shardId: string, attempt: number, execution = 1): AnalyzerAttemptRead {
  return readAttemptFile(analyzerAttemptPath(root, runId, shardId, attempt, execution));
}

/** Every attempt recorded for a run, in (shardId, attempt) order. An unreadable file is RETURNED as
 *  a row with its state, ⛔ never skipped: a reader that silently dropped it could not tell 「没有这次
 *  尝试」 from 「这次尝试的记录坏了」. */
export function listAnalyzerAttempts(root: string, runId: string): Array<AnalyzerAttemptRead & { file: string }> {
  const dir = analyzerAttemptsDir(root, runId);
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  return files.map((name) => {
    const file = path.join(dir, name);
    const read = readAttemptFile(file);
    return { ...read, file };
  });
}
