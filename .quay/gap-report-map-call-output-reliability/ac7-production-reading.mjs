#!/usr/bin/env node
// ac7-production-reading.mjs — AC7 of task gap-report-map-call-output-reliability.
//
// AC7 is the PRODUCTION reading: a real `--model` report run whose manifest says
// `phase === "succeeded"`, whose report says `modelSynthesis.source === "model"` with
// `modelCalls > 0`, and whose `usage.actual` is finite. ⛔ A failed real call is a real reading:
// this script reports the failure BY NAME and exits non-zero — it never substitutes the
// deterministic path (a `modelCalls:0` report must never be read as this AC).
//
// Usage: node ac7-production-reading.mjs [--root <workspace>] [--run <runId>]

import fs from "node:fs";
import path from "node:path";

const MAIN = "/data/home/yale/work/quay";
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const ROOT = path.resolve(arg("--root", MAIN));
const RUN = arg("--run", null);

const runsDir = path.join(ROOT, ".quay", "reports", "runs");
const runId = RUN ?? fs.readdirSync(runsDir).filter((d) => fs.existsSync(path.join(runsDir, d, "run.json"))).sort().at(-1);
if (!runId) {
  process.stderr.write(`ac7: no run manifest under ${runsDir}\n`);
  process.exit(2);
}
const manifest = JSON.parse(fs.readFileSync(path.join(runsDir, runId, "run.json"), "utf8"));
// The IMMUTABLE report lives beside its run manifest: `reportFilePath(root, runId)` =
// `<runsDir>/<runId>/report.json` (packages/quay/src/report/report-run-store.ts:352) — NOT a
// content-addressed file under a separate `reports/` dir. Reading the wrong path made this script
// report `modelSynthesis=null` for a succeeded run (a false red on the very reading it exists for).
const reportPath = path.join(runsDir, runId, "report.json");
const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, "utf8")) : null;
const reportId = manifest.reportId ?? report?.reportId ?? null;
if (reportId !== null && report !== null && report.reportId !== reportId) {
  process.stderr.write(`ac7: ${reportPath} is report ${report.reportId}, but the run manifest points at ${reportId}\n`);
  process.exit(2);
}

const mapAttention = (manifest.modelCalls ?? []).filter((c) => c.kind === "map" && c.status !== "ok");
const ms = report?.modelSynthesis ?? null;

const reading = {
  root: ROOT,
  runId,
  phase: manifest.phase,
  error: manifest.error ?? null,
  durationMs: manifest.durationMs ?? null,
  progress: { modelCalls: manifest.progress?.modelCalls ?? null, reusedShards: manifest.progress?.reusedShards ?? null, mapBatches: manifest.progress?.mapBatches ?? null, reduceLevels: manifest.progress?.reduceLevels ?? null },
  synthesis: manifest.synthesis ?? null,
  modelSynthesis: ms,
  usage: report?.usage ?? null,
  attempts: (manifest.modelCalls ?? []).length,
  failedAttempts: (manifest.modelCalls ?? []).filter((c) => c.status === "failed").length,
  repairAttempts: (manifest.modelCalls ?? []).filter((c) => c.attempt > 1).length,
  nonOkMapCalls: mapAttention.map((c) => ({ callId: c.callId, attempt: c.attempt, terminal: c.terminal, reason: c.reason })),
};

console.log(JSON.stringify(reading, null, 2));

const ok =
  manifest.phase === "succeeded" &&
  ms !== null &&
  ms.source === "model" &&
  typeof ms.modelCalls === "number" &&
  ms.modelCalls > 0 &&
  report?.usage?.actual !== null &&
  report?.usage?.actual !== undefined &&
  Number.isFinite(report.usage.actual);
if (!ok) {
  process.stderr.write(`\nAC7 NOT SATISFIED for ${runId}: phase=${manifest.phase} modelSynthesis=${JSON.stringify(ms)} usage.actual=${JSON.stringify(report?.usage?.actual ?? null)}${manifest.error ? ` — ${manifest.error}` : ""}\n`);
  process.exitCode = 1;
} else {
  console.log(`\nAC7 OK: ${runId} phase=succeeded, modelSynthesis.source=model, modelCalls=${ms.modelCalls}, usage.actual=${report.usage.actual}`);
}
