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
import { modelShardPath } from "./layout.ts";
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
