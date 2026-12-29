// report/run-store/layout.ts — THE REPORT STORE LAYOUT (task
// gap-routine-architecture-analysis-god-package-report-run-store-1559-lines-87-expor; originally
// report-run-store.ts's header, GOAL-920 S3).
//
// ── THE LAYOUT (ONE definition — imported by every reader, never re-spelled) ──────────────────
//   .quay/reports/snapshots/<snap>.json          ← the frozen input (IMMUTABLE, report-snapshot.ts)
//   .quay/reports/runs/<runId>/run.json          ← the run manifest (single writer, atomic rewrite)
//                                                   incl. the model-call ledger + the synthesis plan
//   .quay/reports/runs/<runId>/report.json       ← the report (IMMUTABLE once written)
//   .quay/reports/runs/<runId>/cancel.json       ← a cancellation FACT (write-once, append-only)
//   .quay/reports/runs/<runId>/quarantine.json   ← an abandoned-run FACT (write-once, append-only)
//   .quay/reports/model-shards/<snapshotId>/<key>.json ← answered map/reduce shards (resume cache)
//   .quay/reports/latest.json                    ← pointer to the most recent SUCCEEDED report that
//                                                   ALSO passed `assessLatestEligibility` (AC-1004)
//
// ⛔ This module is the LAYOUT'S single writer: the four carriers under `report/run-store/` import
// these builders instead of writing a path of their own. A second literal `.quay/reports/...` in a
// carrier would be a second layout definition that can disagree with this one (硬规则 5b).
//
// ⛔ It is also a LEAF of the directory graph: it imports `node:path` and nothing from `report/`.
// `report/` (the document + preview carriers and `report-service.ts`) imports this module — never
// the reverse — so the extraction cannot close a `report ⇄ report/run-store` directory SCC.

import path from "node:path";

export const REPORT_LAYOUT = {
  dir: path.join(".quay", "reports"),
  snapshotsDir: path.join(".quay", "reports", "snapshots"),
  runsDir: path.join(".quay", "reports", "runs"),
  latestFile: path.join(".quay", "reports", "latest.json"),
  /** The GOAL-920 PRODUCTION carrier (AC-989): ONE projection of a succeeded run's own readings.
   *  Written by `report-service.ts` at the write phase — the same phase that installs the immutable
   *  report and moves `latest`. Distinct from the report store on purpose: the report is the full
   *  product (whole snapshot bodies, every claim), while this carrier is the small, stable reading a
   *  goal criterion can evaluate each round without loading the report. Absent ⇒ AC-989 reads
   *  not-evaluated (exit 3), never 「pass」. Runtime state, gitignored per-carrier. */
  goalCarrierFile: path.join(".quay", "report-goal-920.json"),
} as const;

export function runDir(root: string, runId: string): string {
  return path.join(root, REPORT_LAYOUT.runsDir, runId);
}

export function runFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), "run.json");
}

export function reportFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), "report.json");
}

export function cancelFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), "cancel.json");
}

export function quarantineFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), "quarantine.json");
}

export function latestFilePath(root: string): string {
  return path.join(root, REPORT_LAYOUT.latestFile);
}

// ── the model shard cache (resume across runs) ──────────────────────────────────────────────
//   .quay/reports/model-shards/<snapshotId>/<inputKey>.json
// One file per answered shard. The DIRECTORY is the snapshot id ⇒ a shard can only ever be read by
// a run over the SAME frozen snapshot (AC4: 「whose inputs still match the snapshot」). Runtime state
// under `.quay/reports/`, which is gitignored wholesale — no new carrier needs registering.

export const MODEL_SHARD_LAYOUT = path.join(".quay", "reports", "model-shards");

export function modelShardDir(root: string, snapshotId: string): string {
  return path.join(root, MODEL_SHARD_LAYOUT, snapshotId.replace(/[^A-Za-z0-9._-]/g, "_"));
}

export function modelShardPath(root: string, snapshotId: string, inputKey: string): string {
  return path.join(modelShardDir(root, snapshotId), `${inputKey}.json`);
}

// ── the ANALYZER store (GOAL-932 / AC-1103) ─────────────────────────────────────────────────
//   .quay/reports/runs/<runId>/analyzer-report.json        ← the kind's immutable artifact
//   .quay/reports/analyzers/<kind>/latest.json            ← the kind-isolated pointer
//   .quay/reports/analyzers/<kind>/shards/<key>.json      ← the analyzer shard cache
//
// ⛔ KIND-ISOLATION IS STRUCTURAL, not a rule someone remembers: the kind is a DIRECTORY segment of
// both the pointer and the shard cache, so a domain run cannot read — or move — the claims
// `latest.json`. The legacy claims carriers above are unchanged: an analyzer-less run keeps writing
// exactly the files it always wrote.
export const ANALYZER_LAYOUT = {
  dir: path.join(".quay", "reports", "analyzers"),
  /** The report document inside a run directory (beside `run.json`, never `report.json`). */
  reportFile: "analyzer-report.json",
  latestFile: "latest.json",
  shardsDir: "shards",
} as const;

/** A contract kind is a closed-vocabulary token; the sanitiser is for a foreign/corrupt manifest. */
export function analyzerKindSegment(kind: string): string {
  return String(kind ?? "").replace(/[^A-Za-z0-9._-]/g, "_") || "_";
}

export function analyzerDir(root: string, kind: string): string {
  return path.join(root, ANALYZER_LAYOUT.dir, analyzerKindSegment(kind));
}

export function analyzerLatestFilePath(root: string, kind: string): string {
  return path.join(analyzerDir(root, kind), ANALYZER_LAYOUT.latestFile);
}

export function analyzerShardDir(root: string, kind: string): string {
  return path.join(analyzerDir(root, kind), ANALYZER_LAYOUT.shardsDir);
}

export function analyzerShardPath(root: string, kind: string, key: string): string {
  return path.join(analyzerShardDir(root, kind), `${key.replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
}

export function analyzerReportFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), ANALYZER_LAYOUT.reportFile);
}

// ── the ACCEPTED HANDOFF store (case B) ─────────────────────────────────────────────────────
//   .quay/reports/snapshots/domain/<snapshotId>.json      ← the APPROVED authority-aware snapshot
//
// The Q2 artifact (`semantic/domain-history/snapshot.ts`) is the accepted INPUT of a domain run; a
// run prepared from it persists it BY CONTENT ADDRESS here, so a later execution/resume reads the
// SAME approved document instead of re-freezing a legacy `quay-report-snapshot/v1` projection of the
// same rows. It is a distinct directory from `snapshots/<id>.json` because the two documents are
// different artifacts with different addresses — one must never be read as the other.
export const DOMAIN_SNAPSHOT_LAYOUT = path.join(".quay", "reports", "snapshots", "domain");

export function domainSnapshotDir(root: string): string {
  return path.join(root, DOMAIN_SNAPSHOT_LAYOUT);
}

export function domainSnapshotFilePath(root: string, snapshotId: string): string {
  return path.join(domainSnapshotDir(root), `${snapshotId.replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
}

