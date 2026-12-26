// report/run-store/cancel-fact.ts — the CANCELLATION FACT carrier (`runs/<runId>/cancel.json`,
// task gap-routine-architecture-analysis-god-package-report-run-store-1559-lines-87-expor,
// extracted from report-run-store.ts, GOAL-920 S3).
//
// ── WHY CANCELLATION IS A SEPARATE FILE ───────────────────────────────────────────────────────
// The executor rewrites `run.json` at every phase boundary; `report cancel` may run in another
// process at any moment. If cancellation were a field in `run.json`, the two writers would race and
// one would erase the other's write. As its own write-once file, `cancel.json` is a FACT the
// executor CHECKS between phases: no lock, no lost update, and the request is visible to `status`
// immediately. A cancelled run keeps `phase:"cancelled"` and writes no report — it never degrades
// into a silent success.
//
// ⛔ `report-service.ts` is NOT in this module's import surface (nor in any sibling's).

import fs from "node:fs";
import { writeJsonAtomic } from "../../kernel/write-json-atomic.ts";
import { cancelFilePath } from "./layout.ts";
import type { CarrierState } from "./types.ts";

export interface CancelRecord {
  schema: "quay-report-cancel/v1";
  runId: string;
  requestedAt: string;
  reason: string;
}

export function requestCancel(root: string, runId: string, reason: string, now: () => Date = () => new Date()): { written: boolean; record: CancelRecord } {
  const file = cancelFilePath(root, runId);
  if (fs.existsSync(file)) {
    try {
      const existing = JSON.parse(fs.readFileSync(file, "utf8")) as CancelRecord;
      if (existing && existing.schema === "quay-report-cancel/v1") return { written: false, record: existing };
    } catch {
      // An unreadable cancel file is overwritten by this explicit request; the new fact is at least
      // well-formed. (The old bytes are not a fact this service can honour.)
    }
  }
  const record: CancelRecord = { schema: "quay-report-cancel/v1", runId, requestedAt: now().toISOString(), reason };
  writeJsonAtomic(file, record);
  return { written: true, record };
}

export function readCancel(root: string, runId: string): { state: CarrierState; record: CancelRecord | null; reason: string | null } {
  const file = cancelFilePath(root, runId);
  if (!fs.existsSync(file)) return { state: "absent", record: null, reason: null };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as CancelRecord;
    if (!parsed || parsed.schema !== "quay-report-cancel/v1") {
      return { state: "unreadable", record: null, reason: "not a quay-report-cancel/v1 document" };
    }
    return { state: "ok", record: parsed, reason: null };
  } catch (e) {
    return { state: "unreadable", record: null, reason: (e as Error).message };
  }
}

export function isCancelRequested(root: string, runId: string): boolean {
  return readCancel(root, runId).state === "ok";
}
