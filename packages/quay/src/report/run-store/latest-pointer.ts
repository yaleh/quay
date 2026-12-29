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
import path from "node:path";
import { writeJsonAtomic } from "../../kernel/write-json-atomic.ts";
import { analyzerLatestFilePath, latestFilePath } from "./layout.ts";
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

// ── the KIND-ISOLATED analyzer pointer (GOAL-932 / AC-1103) ────────────────────────────────
//
// `latest.json` above stays the LEGACY CLAIMS contract, byte for byte: an omitted analyzer kind is a
// claims run and its pointer is that file. A registered analyzer kind has its OWN pointer at
// `.quay/reports/analyzers/<kind>/latest.json`, so:
//   · a domain run can never move the claims `latest.json` (a failure, a cancel or a success alike);
//   · a claims run can never move a domain pointer;
//   · reading one kind's pointer never reads another's.
// ⛔ The isolation is the PATH, not a convention: there is no code path from these functions to
// `latestFilePath()` (the claims file), and the claims writer has no `kind` parameter to widen.
export const ANALYZER_LATEST_SCHEMA = "quay-analyzer-latest/v1";

export interface AnalyzerLatestPointer {
  schema: typeof ANALYZER_LATEST_SCHEMA;
  /** The kind this pointer belongs to — repeated IN the document so a copied/moved file says so. */
  kind: string;
  runId: string;
  reportId: string;
  reportHash: string;
  /** The contract schema the pointed-at artifact was written under (a version bump is visible). */
  artifactSchema: string;
  updatedAt: string;
}

export function writeAnalyzerLatest(
  root: string,
  kind: string,
  pointer: Omit<AnalyzerLatestPointer, "schema" | "kind" | "updatedAt">,
  now: () => Date = () => new Date(),
): { path: string } {
  const value: AnalyzerLatestPointer = { schema: ANALYZER_LATEST_SCHEMA, kind, ...pointer, updatedAt: now().toISOString() };
  const file = analyzerLatestFilePath(root, kind);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJsonAtomic(file, value);
  return { path: file };
}

export function readAnalyzerLatest(
  root: string,
  kind: string,
): { state: CarrierState; pointer: AnalyzerLatestPointer | null; reason: string | null } {
  const file = analyzerLatestFilePath(root, kind);
  if (!fs.existsSync(file)) return { state: "absent", pointer: null, reason: `no ${kind} analysis has been published in this workspace yet` };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as AnalyzerLatestPointer;
    if (!parsed || parsed.schema !== ANALYZER_LATEST_SCHEMA || typeof parsed.runId !== "string") {
      return { state: "unreadable", pointer: null, reason: `not a ${ANALYZER_LATEST_SCHEMA} document` };
    }
    if (parsed.kind !== kind) {
      // A pointer stored under another kind's path is a READING failure, not a hit: 「this domain
      // pointer names a claims run」 must never be followed.
      return { state: "unreadable", pointer: null, reason: `the pointer at ${kind}/latest.json names kind ${JSON.stringify(parsed.kind)}` };
    }
    return { state: "ok", pointer: parsed, reason: null };
  } catch (e) {
    return { state: "unreadable", pointer: null, reason: (e as Error).message };
  }
}
