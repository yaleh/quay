// report/run-store/latest-pointer.ts — the FORMAL LATEST POINTER carrier (`latest.json`, task
// gap-routine-architecture-analysis-god-package-report-run-store-1559-lines-87-expor, extracted
// from report-run-store.ts, GOAL-920 S3).
//
// ── latest (a pointer to the most recent ELIGIBLE succeeded report, never to a failure) ─────
//
// ⛔ `writeLatest` is a LOW-LEVEL pointer write. Its ONLY permitted caller is the report service's
// write phase, and only after `assessLatestEligibility(report).eligible` is true (AC-1004). The gate
// is not re-implemented here on purpose: one definition, read by the writer AND by the criteria that
// judge it (硬规则 4c — the writing judgement and the judging judgement must be the same function).
// The gate reads the report DOCUMENT, so it lives with the document in
// `report/report-run-store.ts#assessLatestEligibility`; this module owns only the pointer carrier.
//
// ⛔ `report-service.ts` is NOT in this module's import surface (nor in any sibling's).

import fs from "node:fs";
import { writeJsonAtomic } from "../../kernel/write-json-atomic.ts";
import { latestFilePath } from "./layout.ts";
import type { CarrierState } from "./types.ts";

export const REPORT_LATEST_SCHEMA = "quay-report-latest/v1";

export interface LatestPointer {
  schema: typeof REPORT_LATEST_SCHEMA;
  runId: string;
  reportId: string;
  snapshotId: string;
  updatedAt: string;
}

export function writeLatest(root: string, pointer: Omit<LatestPointer, "schema" | "updatedAt">, now: () => Date = () => new Date()): { path: string } {
  const value: LatestPointer = { schema: REPORT_LATEST_SCHEMA, ...pointer, updatedAt: now().toISOString() };
  const file = latestFilePath(root);
  writeJsonAtomic(file, value);
  return { path: file };
}

export function readLatest(root: string): { state: CarrierState; pointer: LatestPointer | null; reason: string | null } {
  const file = latestFilePath(root);
  if (!fs.existsSync(file)) return { state: "absent", pointer: null, reason: "no report has succeeded in this workspace yet" };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as LatestPointer;
    if (!parsed || parsed.schema !== REPORT_LATEST_SCHEMA || typeof parsed.runId !== "string") {
      return { state: "unreadable", pointer: null, reason: "not a quay-report-latest/v1 document" };
    }
    return { state: "ok", pointer: parsed, reason: null };
  } catch (e) {
    return { state: "unreadable", pointer: null, reason: (e as Error).message };
  }
}
