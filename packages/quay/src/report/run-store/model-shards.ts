// report/run-store/model-shards.ts — the MODEL SHARD RESUME CACHE carrier
// (`model-shards/<snapshotId>/<inputKey>.json`, task gap-routine-architecture-analysis-god-package-
// report-run-store-1559-lines-87-expor, extracted from report-run-store.ts, GOAL-920 S3).
//
// One file per answered shard. The DIRECTORY is the snapshot id ⇒ a shard can only ever be read by a
// run over the SAME frozen snapshot (AC4: 「whose inputs still match the snapshot」). Runtime state
// under `.quay/reports/`, which is gitignored wholesale — no new carrier needs registering.
//
// ⛔ `report-service.ts` is NOT in this module's import surface (nor in any sibling's).

import fs from "node:fs";
import { writeJsonAtomic } from "../../kernel/write-json-atomic.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { stableStringify } from "../../semantic/semantic-fingerprint.ts";
import { analyzerShardPath, modelShardPath } from "./layout.ts";
import type { ModelShardRecord } from "./types.ts";

/** Three states, never two (硬规则 3b): an unreadable shard is NOT a miss — a corrupt cache entry
 *  must stay visible instead of silently becoming 「we never answered this」. */
export function readModelShard(root: string, snapshotId: string, inputKey: string): { state: "ok" | "absent" | "unreadable"; record: ModelShardRecord | null; reason: string | null } {
  const file = modelShardPath(root, snapshotId, inputKey);
  if (!fs.existsSync(file)) return { state: "absent", record: null, reason: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  const rec = parsed as ModelShardRecord | null;
  if (!rec || rec.schema !== "quay-report-model-shard/v1" || !Array.isArray(rec.claims)) {
    return { state: "unreadable", record: null, reason: "not a quay-report-model-shard/v1 document" };
  }
  if (rec.inputKey !== inputKey || rec.snapshotId !== snapshotId) {
    // A shard stored under a key that does not match its own identity cannot be trusted as a hit.
    return { state: "unreadable", record: null, reason: `the shard names ${rec.snapshotId}/${rec.inputKey}, not the requested identity` };
  }
  return { state: "ok", record: rec, reason: null };
}

export function writeModelShard(root: string, record: ModelShardRecord): { path: string } {
  const file = modelShardPath(root, record.snapshotId, record.inputKey);
  writeJsonAtomic(file, record);
  return { path: file };
}

// ── the ANALYZER shard cache (GOAL-932 / AC-1103, Plan 3) ──────────────────────────────────
//
// ONE runtime, TWO analyzers, and a cache hit may NOT cross the seam. The legacy claims cache above
// is keyed by (snapshotId ␀ map|reduce ␀ callId ␀ prompt) and lives under `model-shards/`; an
// analyzer shard is keyed by ALL SIX identity axes below and lives under `analyzers/<kind>/shards/`:
//
//   kind · schema · codecVersion · promptVersion · model · planFingerprint ␀ shardId ␀ promptHash
//
// `inputHash` is a seventh axis recorded IN the key input (the frozen input a plan was accepted
// against), so an edited corpus misses. The stored record carries the identity it was written
// under and read refuses a key whose identity disagrees (a collision is `unreadable`, ⛔ never a hit
// — 硬规则 3b: 「读不懂」 must never share a shape with 「合格」).
export const ANALYZER_SHARD_SCHEMA = "quay-analyzer-shard/v1";

export interface AnalyzerShardIdentity {
  kind: string;
  schema: string;
  codecVersion: string;
  promptVersion: string;
  model: string;
  planFingerprint: string;
  inputHash: string;
}

export interface AnalyzerShardCacheRecord {
  schema: typeof ANALYZER_SHARD_SCHEMA;
  key: string;
  identity: AnalyzerShardIdentity;
  shardId: string;
  shardKind: "map" | "reduce";
  level: number;
  /** The analyzer codec's decoded answer (the payload `assemble` consumes). */
  payload: unknown;
  /** sha256 of the payload's canonical bytes — the binding `assemble` can re-check. */
  digest: string;
  /** THE COMPLETE ANSWER BYTES exactly as they were returned (S4). `payload` is what the DECODER
   *  read; this is what it read it FROM, so a replay re-runs the decoder instead of replaying its
   *  conclusion — a decoder change is then a real diff, not an invisible one. */
  rawText: string;
  recordedAt: string;
}

/** The full cache key: seven identity axes + the shard's own id and prompt bytes. */
export function analyzerShardCacheKey(identity: AnalyzerShardIdentity, shard: { shardId: string; promptHash: string }): string {
  return sha256Hex(
    stableStringify({
      schema: "quay-analyzer-shard-key/v1",
      identity: {
        kind: identity.kind,
        schema: identity.schema,
        codecVersion: identity.codecVersion,
        promptVersion: identity.promptVersion,
        model: identity.model,
        planFingerprint: identity.planFingerprint,
        inputHash: identity.inputHash,
      },
      shardId: shard.shardId,
      promptHash: shard.promptHash,
    }),
  );
}

export function readAnalyzerShard(
  root: string,
  identity: AnalyzerShardIdentity,
  key: string,
): { state: "ok" | "absent" | "unreadable"; record: AnalyzerShardCacheRecord | null; reason: string | null } {
  const file = analyzerShardPath(root, identity.kind, key);
  if (!fs.existsSync(file)) return { state: "absent", record: null, reason: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  const record = parsed as AnalyzerShardCacheRecord | null;
  if (!record || record.schema !== ANALYZER_SHARD_SCHEMA || !record.identity || typeof record.key !== "string") {
    return { state: "unreadable", record: null, reason: `not a ${ANALYZER_SHARD_SCHEMA} document` };
  }
  if (record.key !== key) return { state: "unreadable", record: null, reason: `the shard names key ${record.key.slice(0, 12)}…, not the requested ${key.slice(0, 12)}…` };
  // A shard written before the raw reply was retained cannot be replayed byte-for-byte, so it is NOT
  // a hit: 「读不懂/读不全」 must never share a shape with 「合格」 (硬规则 3b).
  if (typeof record.rawText !== "string") {
    return { state: "unreadable", record: null, reason: "the shard carries no raw reply — a replay needs the bytes the decoder read, not only its conclusion" };
  }
  const stored = stableStringify(record.identity);
  const requested = stableStringify(identity);
  if (stored !== requested) {
    return { state: "unreadable", record: null, reason: `the shard's stored identity does not match the requested identity (a ${identity.kind} hit may not cross schema/codec/prompt/model/plan/input)` };
  }
  return { state: "ok", record, reason: null };
}

export function writeAnalyzerShard(root: string, record: AnalyzerShardCacheRecord): { path: string } {
  const file = analyzerShardPath(root, record.identity.kind, record.key);
  writeJsonAtomic(file, record);
  return { path: file };
}
