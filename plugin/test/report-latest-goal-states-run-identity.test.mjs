// @test-group engine
// report-latest-goal-states-run-identity.test.mjs — the WITNESS for the task of the same name:
// the GOAL-920 carrier must record BOTH run identities (the run that WROTE it and the run `latest`
// named), and `report latest` must publish the four states OF THE RUN THE POINTER NAMES.
//
// THE GAP THIS FILE CLOSES: the carrier carries one `runId` (the run whose report it projects), and
// every reader asked 「what are the four run states」 compared that single id with the run it cared
// about. Once the promotion gate (AC-1004) stopped deterministic refresh runs from moving `latest`,
// those two runs became DIFFERENT BY DESIGN — so `report latest --json` printed
//
//     "the carrier at .quay/report-goal-920.json describes run <refresh>, not <latest>"
//
// as four `not-evaluated` entries. 「载体身份不一致」 (a named, checkable inconsistency) and 「根本没
// 评估」 (no reading exists) rendered IDENTICALLY — the 硬规则 3b failure mode. The task turns that
// into: record both ids, derive the pointer's run from ITS OWN manifest/report, and name a genuine
// disagreement `run-identity-mismatch` instead of a generic not-evaluated.
//
// THE ARMS (each names the claim it settles):
//   A  TWO IDENTITIES ON DISK — a refresh run's carrier carries `refreshRunId` (its own run) AND
//      `latestRunId` (the run the pointer held), and the two are DIFFERENT runs.
//   B  `report latest` IS THE POINTER'S RUN — its `goalStates` deep-equal the production derivation
//      for the LATEST run (not the carrier's own block: the deferred counts differ, so a reader
//      that quietly returned the carrier's block fails here).
//   C  CLI — `quay report latest --json` prints that same block (the surface a human reads).
//   D  NEGATIVE — a carrier that neither describes nor names the requested run reads
//      `run-identity-mismatch`, never the un-named not-evaluated.
//   E  LEGACY — a carrier written before the split (one `runId`, no `latestRunId`) resolves the
//      requested run from its own artifacts instead of condemning it to not-evaluated.
//
// ⛔ NO REAL MODEL: both runs are deterministic (zero model calls), so the arm cannot be satisfied
// by a launcher. Run: scripts/test.sh plugin/test/report-latest-goal-states-run-identity.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpWorkspace } from "./helpers/tmp-workspace.mjs";
import { QUAY_CLI, QUAY_NATIVE_CLI } from "../../packages/quay/test/helpers/cli-entry.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { MODEL_NAMESPACE_UNASSIGNED } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { REPORT_LAYOUT, readFrozenSnapshot } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { latestReport } = await import(mod("packages/quay/src/report/report-readings.ts"));
const {
  buildGoalCarrier,
  buildGoalCarrierStates,
  writeGoalCarrier,
  readGoalCarrier,
  readGoalStates,
} = await import(mod("packages/quay/src/report/report-goal-carrier.ts"));
const { verifyClaims } = await import(mod("packages/quay/src/report/report-map-reduce.ts"));
const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { writeLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));

const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");
const GOAL_STATE_KEYS = ["failure", "cancellation", "usage", "deferred"];

function workspace(prefix) {
  const { workspaceRoot } = makeTmpWorkspace(prefix, { nativeBin: QUAY_NATIVE_CLI, nativeProviderDir });
  return workspaceRoot;
}

function namespace() {
  return {
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
}

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

/** A task body that yields BOTH an extractable section and a DEFERRED one (the deferred state is
 *  decided by the section's own content, so it is a real row — not a fixture-only state). */
function bodyWithDeferredSection(label) {
  return [
    `## Proposal\n${long(`${label} proposal`)}\n`,
    `## Contract\n${long(`${label} contract`)}\n`,
    `## Acceptance Criteria\n- [ ] ${long(`${label} ac`)}\n`,
    `## Definition of Done\n${label} dod\n`,
  ].join("\n");
}

function task(id) {
  return { id, title: `fixture task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body: bodyWithDeferredSection(id) };
}

/** Produce a REAL deterministic report run (zero model calls) and return what a projection needs. */
async function produce(root, tasks, runId) {
  const prepared = prepareReportRun({ root, tasks, provider: "native", namespace: namespace(), execution: "inline", runId });
  const executed = await executeReportRun({ root, runId: prepared.runId });
  assert.equal(executed.run.phase, "succeeded", `fixture run ${runId} must succeed`);
  assert.ok(executed.report, `fixture run ${runId} must produce a report`);
  return { prepared, executed, runId };
}

/** Install the production carrier exactly as the service's write phase does (the service itself
 *  installs one only for a RESUMED execution since AC-1009; these arms are about the carrier's
 *  identity block, so the projection is invoked with the same arguments). */
function installCarrier(root, produced) {
  const frozen = readFrozenSnapshot(root, produced.prepared.snapshot.snapshotId);
  const snapshot = frozen.snapshot ?? produced.prepared.snapshot;
  const report = produced.executed.report;
  const ns = produced.executed.run.namespace;
  const verification = verifyClaims(report.items, {
    snapshot,
    root,
    servedModel: ns.servedModel,
    promptSchema: ns.promptSchema,
    extractionContract: ns.extractionContract,
    canonicalizationVersion: ns.canonicalizationVersion,
  });
  const carrier = buildGoalCarrier({ root, snapshot, report, coverage: report.coverage, verification, verifiedItems: report.items.length });
  writeGoalCarrier(root, carrier);
  return carrier;
}

/** The production derivation of ONE run's four states, from that run's OWN artifacts. */
function derive(root, runId) {
  const runRead = readRun(root, runId);
  const report = JSON.parse(fs.readFileSync(path.join(root, REPORT_LAYOUT.runsDir, runId, "report.json"), "utf8"));
  return buildGoalCarrierStates({
    runId,
    run: runRead.state === "ok" ? runRead.run : null,
    runState: runRead.state,
    runReason: runRead.reason,
    tasks: report.tasks,
    deferredCount: report.coverage.deferred,
    deferredCountLabel: `run ${runId}'s own report.coverage.deferred`,
  });
}

const carrierFile = (root) => JSON.parse(fs.readFileSync(path.join(root, REPORT_LAYOUT.goalCarrierFile), "utf8"));

/** latest = the LATEST run (a model run in production), carrier = a LATER deterministic refresh run
 *  over a SMALLER task set. That difference is what makes the resolution observable. */
async function seedLatestAndRefresh(root) {
  const latestProduced = await produce(root, [task("gap-a"), task("gap-b"), task("gap-c")], "rep-20261220T000100Z-lat");
  installCarrier(root, latestProduced);
  writeLatest(root, {
    runId: latestProduced.runId,
    reportId: latestProduced.executed.report.reportId,
    snapshotId: latestProduced.prepared.snapshot.snapshotId,
  });
  // The refresh run: it does NOT move `latest` (AC-1004), it only rewrites the carrier.
  const refreshProduced = await produce(root, [task("gap-a")], "rep-20261220T000200Z-ref");
  const carrier = installCarrier(root, refreshProduced);
  return { latestProduced, refreshProduced, carrier };
}

test("A the carrier records BOTH identities, and they are different runs", async () => {
  const root = workspace("report-run-identity-a");
  const { latestProduced, refreshProduced } = await seedLatestAndRefresh(root);

  const onDisk = carrierFile(root);
  assert.equal(onDisk.runId, refreshProduced.runId, "the legacy single identity stays the run the carrier describes");
  assert.equal(onDisk.refreshRunId, refreshProduced.runId, "refreshRunId names the run that WROTE the carrier");
  assert.equal(onDisk.latestRunId, latestProduced.runId, "latestRunId names the run the pointer held at write time");
  assert.notEqual(onDisk.latestRunId, onDisk.refreshRunId, "precondition: the two identities must really differ for this witness to mean anything");
});

test("B `report latest` evaluates THE POINTER'S run, not the carrier's", async () => {
  const root = workspace("report-run-identity-b");
  const { latestProduced, refreshProduced, carrier } = await seedLatestAndRefresh(root);

  const r1 = derive(root, latestProduced.runId);
  const r2 = derive(root, refreshProduced.runId);
  assert.notEqual(r1.deferred.count, r2.deferred.count, "precondition: the two runs' deferred counts must differ, so the arm can tell which one was read");

  const latest = latestReport(root);
  assert.equal(latest.state, "ok");
  assert.equal(latest.pointer.runId, latestProduced.runId, "precondition: the pointer names the latest run");
  assert.deepEqual(latest.goalStates, r1, "`report latest`.goalStates must be the derivation for the run the POINTER names");
  assert.notDeepEqual(latest.goalStates, carrier.states, "…and NOT the carrier's own block (that block describes the refresh run)");
  assert.notDeepEqual(latest.goalStates, r2, "…nor the refresh run's derivation");

  for (const key of GOAL_STATE_KEYS) {
    assert.notEqual(latest.goalStates[key].state, "not-evaluated", `states.${key} must be a REAL reading of the latest run, not not-evaluated`);
  }

  // The carrier's own run still reads its own block (the first branch is unchanged).
  assert.deepEqual(readGoalStates(root, refreshProduced.runId), carrier.states, "asking about the run the carrier describes must still return the carrier's own block");
});

test("C `quay report latest --json` prints the pointer's run states", async () => {
  const root = workspace("report-run-identity-c");
  const { latestProduced } = await seedLatestAndRefresh(root);
  const res = spawnSync(process.execPath, [QUAY_CLI, "report", "latest", "--json", "--root", root], { encoding: "utf8" });
  assert.equal(res.status, 0, `quay report latest must exit 0:\n${res.stderr}`);
  const doc = JSON.parse(res.stdout);
  assert.equal(doc.pointer.runId, latestProduced.runId);
  assert.deepEqual(doc.goalStates, derive(root, latestProduced.runId), "the CLI document must carry the pointer's run states");
});

test("D a carrier that neither describes nor names the run reads `run-identity-mismatch`", async () => {
  const root = workspace("report-run-identity-d");
  const { latestProduced } = await seedLatestAndRefresh(root);

  const states = readGoalStates(root, "rep-20261220T235959Z-none");
  for (const key of GOAL_STATE_KEYS) {
    assert.equal(states[key].state, "not-evaluated", `states.${key} must be not-evaluated for an unknown run`);
    assert.match(String(states[key].reason), /run-identity-mismatch/, `states.${key} must NAME the mismatch, not publish a generic not-evaluated`);
    assert.match(String(states[key].reason), new RegExp(latestProduced.runId), "the reason must state which run the carrier records as latest");
  }
});

test("E a LEGACY carrier (single runId) resolves the requested run from its own artifacts", async () => {
  const root = workspace("report-run-identity-e");
  const { latestProduced, refreshProduced } = await seedLatestAndRefresh(root);

  // Strip the two identities the way every carrier written before this task looks on disk.
  const legacy = carrierFile(root);
  delete legacy.latestRunId;
  delete legacy.refreshRunId;
  fs.writeFileSync(path.join(root, REPORT_LAYOUT.goalCarrierFile), JSON.stringify(legacy));

  const read = readGoalCarrier(root);
  assert.equal(read.state, "ok", "a legacy carrier must stay readable (the block is additive, not required)");

  assert.deepEqual(readGoalStates(root, latestProduced.runId), derive(root, latestProduced.runId),
    "a legacy carrier must not condemn the requested run to not-evaluated while that run's own manifest/report are right there");
  assert.deepEqual(readGoalStates(root, refreshProduced.runId), legacy.states, "…and it still answers for the run it describes");

  // With no artifacts for the run AND no second identity, the failure is still NAMED.
  const unknown = readGoalStates(root, "rep-20261220T235958Z-absent");
  assert.match(String(unknown.failure.reason), /run-identity-mismatch/);
});
