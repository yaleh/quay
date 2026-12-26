// @test-group engine
// goal920-carrier-install-gate.test.mjs — AC-1009's INSTALL AUTHORITY
// (task gap-ac1009-carrier-install-gated-to-recovered-execution).
//
// THE GAP THIS FILE CLOSES: `.quay/report-goal-920.json` was installed by EVERY succeeded
// execution, so the criterion (「the run the carrier points at carries a recovery record」) flipped
// green on a routine round and red again the moment ANY plain run succeeded in the same root — a
// hand model run, a verification drill, an MCP/Web-UI trigger. The fix is not 「run the routine
// once」 (that goes red again next time): it is that only an execution which RESUMED an interrupted
// run may install the carrier, read from the PERSISTED manifest, never from a caller's flag.
//
// THE THREE ARMS (each names the claim it settles):
//   1 plain-run-does-not-install-the-production-carrier
//       a sentinel carrier is seeded (its sha256 recorded), then a PLAIN run executes to
//       `succeeded`. The carrier's BYTES are unchanged (⛔ not merely 「the file is absent」), the
//       manifest records `goalCarrier.state:"skipped"` with a named reason, and the run really is
//       a plain run (`recovery:null`, every phase attempt 1).
//   2 recovered-run-installs-the-production-carrier
//       the production checkpoint seam leaves the run `phase:"running"` with a dangling `map`
//       started record, then the recovery entry terminalises it. The carrier IS rewritten, points
//       at THIS runId, and the manifest carries `goalCarrier.state:"installed"` + the recovery fact
//       (`state:"recovered"`, `attempts ≥ 2`, a named `resumedFromPhase`, a phase attempt ≥ 2).
//   3 install-gate-is-not-a-caller-flag
//       the SAME plain execution is repeated with DIFFERENT caller parameters (the declared
//       cadence, the run id, the run name): the carrier's sha256 never changes. If the gate were a
//       caller-declared flag, at least one of these would install it.
//
// 「NOT RECORDED」 IS ITS OWN VALUE: arm 1 also reads a manifest with the verdict removed and shows
// `report status` reports `not-recorded`, never `skipped` (硬规则 3b — a manifest written before
// this field existed says nothing about the carrier).
//
// Run: scripts/test.sh plugin/test/goal920-carrier-install-gate.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const {
  CARRIER_INSTALL_GATE_REASON,
  REPORT_CHECKPOINT_PHASE_ENV,
  executeReportRun,
  prepareReportRun,
  resumeReportRun,
} = await import(mod("packages/quay/src/report/report-service.ts"));
// The carrier schema + its producer binding live in the sibling module since `report-service.ts`
// was split (GOAL-920 carrier half). Importing them from the service would be `undefined`, not a
// load error — the arm would then fail with ERR_INVALID_ARG_TYPE instead of asserting its claim.
const {
  GOAL_CARRIER_PRODUCER_REL,
  REPORT_GOAL_CARRIER_GOAL,
  REPORT_GOAL_CARRIER_SCHEMA,
  readGoalCarrier,
} = await import(mod("packages/quay/src/report/report-goal-carrier.ts"));
const { REPORT_LAYOUT } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { buildRunStatus } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { readRun, writeRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { danglingStartedPhase, executorAlive } = await import(mod("packages/quay/src/report/run-store/run-recovery.ts"));

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const CONTRACT_BODY = bodyOf([
  ["Contract", long("contract")],
  ["Acceptance Criteria", `- [ ] ${long("ac")}`],
  ["Definition of Done", long("dod")],
]);

/** A workspace with a task store, a `.quay/` runtime dir and the producer source the carrier binds
 *  to (AC-1012): the carrier's `producerSha` is `git hash-object` of THESE bytes, never fabricated. */
function fixture(tag) {
  const root = makeTmpDir(`${tag}-`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.dirname(path.join(root, GOAL_CARRIER_PRODUCER_REL)), { recursive: true });
  fs.writeFileSync(path.join(root, GOAL_CARRIER_PRODUCER_REL), `// fixture producer for ${tag}\n`, "utf8");
  const tasks = [
    { id: "gap-a", title: "task gap-a", status: "ready", labels: ["gap"], depends_on: [], body: CONTRACT_BODY },
    { id: "gap-b", title: "task gap-b", status: "ready", labels: ["gap"], depends_on: [], body: CONTRACT_BODY },
  ];
  const namespace = {
    servedModel: "unassigned",
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    scope: workspaceScopeFor(root),
  };
  return { root, tasks, namespace };
}

const carrierFile = (root) => path.join(root, REPORT_LAYOUT.goalCarrierFile);
const sha256 = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** Seed the carrier a PREVIOUS succeeded run left behind and return its bytes' sha256. The sentinel
 *  is a READABLE carrier document (the service's own reader accepts it), so arm 1's assertion is
 *  about THESE BYTES surviving — ⛔ not about a file that could have been absent all along. */
function seedSentinelCarrier(root, runId = "rep-20260101T000000Z-senti1") {
  const sentinel = {
    schema: REPORT_GOAL_CARRIER_SCHEMA,
    goal: REPORT_GOAL_CARRIER_GOAL,
    runId,
    evaluated: true,
    refreshIntervalMinutes: 720,
    maintenance: { allTasks: true, tasksScanned: 2, tasksMalformed: 0, incrementalDirtySections: true, sections: 6 },
    report: { fullHistory: true, citationsValidated: true, citationsChecked: 6, citationsInvalid: 0, snapshotHash: "seeded" },
    delivery: { cli: true, mcp: true, webUi: true, reportReadable: true, latestPointer: true },
    states: { failure: "not-evaluated", cancellation: "not-evaluated", usage: "not-evaluated", latest: "not-evaluated", evaluated: false, reason: "sentinel: the reader's four-state block is not the claim under test" },
    note: "a carrier a RESUMED execution installed; a plain run must not replace it",
  };
  fs.writeFileSync(carrierFile(root), `${JSON.stringify(sentinel, null, 2)}\n`, "utf8");
  return { sha: sha256(carrierFile(root)), runId };
}

function prepared(t, runId) {
  return prepareReportRun({
    root: t.root,
    tasks: t.tasks,
    provider: "native",
    namespace: t.namespace,
    execution: "inline",
    ...(runId ? { runId } : {}),
  });
}

/** A run that reaches the production checkpoint (`map`) and STOPS, executed in a CHILD process so
 *  the recorded executor pid is genuinely gone — the interrupted shape the recovery entry reads.
 *  `checkpoint-observed` is asserted so a seam that stopped working can never silently turn this
 *  arm into 「a plain run was resumed」. */
function interruptViaCheckpoint(t, runId) {
  const res = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CLI, "report", "run", "--execute-run", runId, "--root", t.root, "--json"],
    {
      cwd: t.root,
      env: { ...process.env, [REPORT_CHECKPOINT_PHASE_ENV]: "map" },
      encoding: "utf8",
      timeout: 600_000,
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const manifest = readRun(t.root, runId).run;
  assert.ok(manifest, `segment 1 must leave a manifest (exit ${res.status}): ${res.stderr ?? ""}`);
  assert.equal(manifest.phase, "running", `the checkpoint must leave the run running, got ${manifest.phase}: ${res.stdout ?? ""}${res.stderr ?? ""}`);
  const dangling = danglingStartedPhase(manifest);
  assert.ok(dangling, "checkpoint-observed: the interrupted manifest must carry a dangling started phase");
  assert.equal(dangling.phase, "map");
  // The child has exited; make the recorded executor a pid that is REALLY gone so liveness is a
  // direct reading (`/proc/<pid>` miss) rather than a lucky pid reuse.
  const dead = spawnSync(process.execPath, ["-e", "process.exit(0)"], { encoding: "utf8" });
  assert.equal(dead.status, 0);
  manifest.executorPid = dead.pid;
  writeRun(t.root, manifest);
  assert.equal(executorAlive(dead.pid, runId).alive, false, "precondition: the recorded executor is not alive");
  return { exitCode: res.status, dangling };
}

// ── 1: a PLAIN run does not install the carrier ───────────────────────────────────────────────
test("plain-run-does-not-install-the-production-carrier", async () => {
  const t = fixture("gate-plain");
  const sentinel = seedSentinelCarrier(t.root);
  assert.ok(fs.existsSync(carrierFile(t.root)), "precondition: a previous carrier is installed");

  const preparedRun = prepared(t, "rep-20260101T000100Z-plain1");
  const executed = await executeReportRun({ root: t.root, runId: preparedRun.runId });
  assert.equal(executed.run.phase, "succeeded", `the fixture run must succeed: ${executed.error ?? ""}`);
  assert.ok(executed.report, "a succeeded run still writes its own report");

  // (a) the carrier is BYTE-IDENTICAL — an assertion about the bytes, not about existence.
  assert.equal(sha256(carrierFile(t.root)), sentinel.sha,
    `a plain run must leave ${REPORT_LAYOUT.goalCarrierFile} byte-identical (it must NOT be deleted, nulled or replaced)`);
  const carrier = readGoalCarrier(t.root);
  assert.equal(carrier.state, "ok");
  assert.equal(carrier.carrier.runId, sentinel.runId, "the old carrier still names the run that installed it");

  // (b) the skip is RECORDED on the manifest with a named reason.
  const run = readRun(t.root, preparedRun.runId).run;
  assert.equal(run.phase, "succeeded");
  assert.equal(run.recovery, null, "(c) this run really is a plain run — it was never interrupted");
  assert.ok(run.phases.length > 0, "precondition: the run recorded phases");
  assert.equal(run.phases.every((p) => p.attempt === 1), true,
    `(c) every phase of a plain run is attempt 1 — got ${JSON.stringify(run.phases.map((p) => `${p.phase}#${p.attempt}`))}`);
  assert.equal(run.goalCarrier?.state, "skipped", `the manifest must record the skip — got ${JSON.stringify(run.goalCarrier)}`);
  assert.equal(typeof run.goalCarrier?.reason, "string");
  assert.ok(run.goalCarrier.reason.trim() !== "", "the skip's reason must be NAMED, never an empty string");
  assert.equal(run.goalCarrier.reason, CARRIER_INSTALL_GATE_REASON, "the reason is the service's exported one (one definition)");

  // …and `report status` carries the same verdict (DoD 1: readable through the status surface).
  const status = buildRunStatus(t.root, preparedRun.runId);
  assert.equal(status.goalCarrier.state, "skipped");
  assert.equal(status.goalCarrier.reason, CARRIER_INSTALL_GATE_REASON);

  // (d) 「not recorded」 is its OWN value: a manifest that predates the field must NOT be read as
  // `skipped` (that would fabricate a verdict about a carrier nobody decided on).
  const legacy = readRun(t.root, preparedRun.runId).run;
  delete legacy.goalCarrier;
  writeRun(t.root, legacy);
  const legacyStatus = buildRunStatus(t.root, preparedRun.runId);
  assert.equal(legacyStatus.goalCarrier.state, "not-recorded", `an absent key must read as not-recorded, got ${legacyStatus.goalCarrier.state}`);
  assert.match(legacyStatus.goalCarrier.reason, /no goalCarrier verdict/);
});

// ── 2: only the RECOVERED execution installs it ───────────────────────────────────────────────
test("recovered-run-installs-the-production-carrier", async () => {
  const t = fixture("gate-recovered");
  const sentinel = seedSentinelCarrier(t.root);

  const preparedRun = prepared(t, "rep-20260101T000200Z-recov1");
  const { exitCode } = interruptViaCheckpoint(t, preparedRun.runId);
  assert.notEqual(exitCode, 0, "the interrupted segment must not report success");

  const resumed = await resumeReportRun({ root: t.root, runId: preparedRun.runId, refreshIntervalMinutes: 720 });
  assert.equal(resumed.outcome, "resumed", `${resumed.outcome}: ${resumed.result.error}`);
  assert.equal(resumed.result.run.phase, "succeeded", resumed.result.error);

  const run = readRun(t.root, preparedRun.runId).run;
  assert.equal(run.phase, "succeeded");
  const rc = run.recovery;
  assert.ok(rc && typeof rc === "object", `a resumed run must carry a recovery record — got ${JSON.stringify(rc)}`);
  assert.equal(rc.state, "recovered");
  assert.equal(Number.isInteger(rc.attempts) && rc.attempts >= 2, true, `recovery.attempts=${JSON.stringify(rc.attempts)}`);
  assert.equal(typeof rc.resumedFromPhase, "string");
  assert.ok(rc.resumedFromPhase.trim() !== "", "recovery.resumedFromPhase must name a phase");
  assert.equal(run.phases.some((p) => Number.isInteger(p.attempt) && p.attempt >= 2), true,
    "the resumed work must be visible as a phase attempt ≥ 2");

  // THE CARRIER IS (RE)INSTALLED — by THIS recovered run, over the sentinel's bytes.
  assert.notEqual(sha256(carrierFile(t.root)), sentinel.sha, "the recovered run must install ITS carrier");
  const carrier = readGoalCarrier(t.root);
  assert.equal(carrier.state, "ok", `the installed carrier must parse: ${carrier.reason ?? ""}`);
  assert.equal(carrier.carrier.runId, preparedRun.runId, "the carrier must point at the run that installed it");
  assert.equal(carrier.carrier.refreshIntervalMinutes, 720, "the cadence handed to the recovery entry is projected");

  assert.equal(run.goalCarrier?.state, "installed", `the manifest must record the install — got ${JSON.stringify(run.goalCarrier)}`);
  assert.equal(run.goalCarrier.reason, null, "an install carries no reason (null, not an empty string)");
  assert.equal(buildRunStatus(t.root, preparedRun.runId).goalCarrier.state, "installed");
});

// ── 3: the gate is not a caller-declared flag ────────────────────────────────────────────────
test("install-gate-is-not-a-caller-flag", async () => {
  const t = fixture("gate-not-a-flag");
  const sentinel = seedSentinelCarrier(t.root);

  // The SAME plain execution, three times, with everything a caller controls CHANGED: the declared
  // cadence (the field a routine sets), the run id, and the run's synthesis intent (deterministic
  // both times — the point is that the parameter varies, not the shape).
  const callerParams = [
    { runId: "rep-20260101T000300Z-flag01", refreshIntervalMinutes: undefined },
    { runId: "rep-20260101T000400Z-flag02", refreshIntervalMinutes: 720 },
    { runId: "rep-20260101T000500Z-flag03", refreshIntervalMinutes: 15 },
  ];
  for (const params of callerParams) {
    const preparedRun = prepared(t, params.runId);
    const executed = await executeReportRun({
      root: t.root,
      runId: preparedRun.runId,
      ...(params.refreshIntervalMinutes === undefined ? {} : { refreshIntervalMinutes: params.refreshIntervalMinutes }),
    });
    assert.equal(executed.run.phase, "succeeded", `run ${params.runId} must succeed: ${executed.error ?? ""}`);
    assert.equal(sha256(carrierFile(t.root)), sentinel.sha,
      `run ${params.runId} (refreshIntervalMinutes=${String(params.refreshIntervalMinutes)}) must NOT install the carrier — the gate reads the manifest, not the caller`);
    const run = readRun(t.root, preparedRun.runId).run;
    assert.equal(run.recovery, null, `precondition for ${params.runId}: still a plain run`);
    assert.equal(run.goalCarrier?.state, "skipped", `run ${params.runId} must record skipped, got ${JSON.stringify(run.goalCarrier)}`);
  }
  const carrier = readGoalCarrier(t.root);
  assert.equal(carrier.carrier.runId, sentinel.runId, "after three varying plain runs the carrier still names its original installer");
});
