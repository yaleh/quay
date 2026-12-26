// @test-group engine
// plugin/test/quay-report-run-recovery.test.mjs — GOAL-920 AC-1009 (task
// gap-ac1009-report-run-recovery-production-carrier).
//
// THE CLAIM: a report run interrupted mid-phase can be RESUMED, and the evidence of that lives in
// the run's PERSISTED manifest (a `recovery` record + a phase attempt ≥2), not in a caller's intent.
// Five named arms, each one of the criterion's clauses:
//
//   1 plain-run-has-no-recovery-record
//       a plain succeeded run has `recovery:null` and every phase attempt is 1 — 「resumable」 is not
//       a property every run has, so the positive arm cannot be satisfied by a normal run.
//   2 interrupted-run-resumes-with-recovery
//       a manifest that is `phase:"running"` with a dangling `started` phase and an executor that is
//       GONE is resumed through the recovery entry to `succeeded`; the terminal manifest carries
//       `recovery.state:"recovered"`, integer `attempts ≥ 2`, a non-empty `resumedFromPhase`, a
//       parseable `recoveredAt`, and at least one phase attempt ≥ 2.
//   3 live-executor-is-not-resumed
//       a run whose recorded executor pid is ALIVE (`/proc/<pid>` + its cmdline names the run) is
//       refused by the CLI recovery entry with a NAMED reason and a non-zero exit — liveness is a
//       direct reading, not a timestamp age.
//   4 terminal-run-is-never-resumed
//       a succeeded run is refused and its bytes are untouched (the recovery entry's exit 0 must
//       mean 「this call resumed it」, never 「it was already done」).
//   5 recovery-survives-finalise
//       the terminal transition clears `executorPid` and KEEPS `recovery` — a recovered run that
//       later succeeded still says it was recovered.
//
// The interruption is produced by the PRODUCTION checkpoint seam (`QUAY_REPORT_CHECKPOINT_PHASE`) —
// the same mechanism the standing producer uses every round — so the fixture is the real shape and
// not a hand-written manifest pretending to be interrupted.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const {
  DEFAULT_REPORT_CHECKPOINT_PHASE,
  REPORT_CHECKPOINT_PHASE_ENV,
  executeReportRun,
  prepareReportRun,
  resumeReportRun,
} = await import(mod("packages/quay/src/report/report-service.ts"));
const { runFilePath } = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { readRun, writeRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const {
  danglingStartedPhase,
  executorAlive,
  findInterruptedRuns,
  isQuarantined,
  quarantineInterruptedRun,
  readQuarantine,
} = await import(mod("packages/quay/src/report/run-store/run-recovery.ts"));

const createdDirs = [];
const tmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
};
process.on("exit", () => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const CONTRACT_BODY = bodyOf([
  ["Contract", long("contract")],
  ["Acceptance Criteria", `- [ ] ${long("ac")}`],
  ["Definition of Done", long("dod")],
]);

function fixture() {
  const root = tmp("rep-recovery-");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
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

function preparedRun({ root, tasks, namespace }, runId) {
  return prepareReportRun({
    root,
    tasks,
    provider: "native",
    namespace,
    execution: "inline",
    ...(runId ? { runId } : {}),
  });
}

/** Produce a GENUINELY interrupted manifest through the production checkpoint: the executor records
 *  `map` as started and stops, then the recorded executor pid is replaced by a pid that has already
 *  exited (a real `/proc` miss). `checkpoint-observed` is asserted, so a seam that stopped working
 *  can never silently turn this arm into 「a plain run was resumed」. */
async function interruptedRun(t) {
  const prepared = preparedRun(t);
  const previous = process.env[REPORT_CHECKPOINT_PHASE_ENV];
  process.env[REPORT_CHECKPOINT_PHASE_ENV] = DEFAULT_REPORT_CHECKPOINT_PHASE;
  let stopped;
  try {
    stopped = await executeReportRun({ root: t.root, runId: prepared.runId });
  } finally {
    if (previous === undefined) delete process.env[REPORT_CHECKPOINT_PHASE_ENV];
    else process.env[REPORT_CHECKPOINT_PHASE_ENV] = previous;
  }
  assert.equal(stopped.run.phase, "running", `the checkpoint must leave the run running, got ${stopped.run.phase}: ${stopped.error}`);
  const interruptedRead = readRun(t.root, prepared.runId).run;
  const dangling = danglingStartedPhase(interruptedRead);
  assert.ok(dangling, "checkpoint-observed: the interrupted manifest must carry a dangling started phase");
  assert.equal(dangling.phase, "map");

  // A pid that has really exited — `/proc/<pid>` is gone for every later read.
  const dead = spawnSync(process.execPath, ["-e", "process.exit(0)"], { encoding: "utf8" });
  assert.equal(dead.status, 0);
  interruptedRead.executorPid = dead.pid;
  writeRun(t.root, interruptedRead);
  assert.equal(executorAlive(dead.pid, prepared.runId).alive, false, "precondition: the recorded executor is not alive");
  return { runId: prepared.runId, dangling };
}

function resumeViaCli(root, runId) {
  const res = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CLI, "report", "run", "--resume", runId, "--root", root, "--json"],
    { cwd: root, encoding: "utf8", timeout: 120_000, maxBuffer: 32 * 1024 * 1024 },
  );
  let json = null;
  try { json = JSON.parse(res.stdout); } catch { /* asserted by the caller's exit/stream checks */ }
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", json };
}

// ── 1: a plain run carries NO recovery record ────────────────────────────────────────────────
test("plain-run-has-no-recovery-record", async () => {
  const t = fixture();
  const prepared = preparedRun(t);
  const result = await executeReportRun({ root: t.root, runId: prepared.runId });
  assert.equal(result.run.phase, "succeeded", result.error);

  const run = readRun(t.root, prepared.runId).run;
  assert.equal(run.recovery, null, "a plain succeeded run must NOT read as recovered");
  assert.equal(run.phases.length > 0, true, "precondition: the run recorded phases");
  assert.equal(run.phases.every((p) => p.attempt === 1), true,
    `every phase of a plain run is attempt 1 — got ${JSON.stringify(run.phases.map((p) => `${p.phase}#${p.attempt}`))}`);
  // The pair semantics this task introduces: every recorded phase is started AND completed.
  const started = run.phases.filter((p) => p.status === "started").map((p) => `${p.phase}#${p.attempt}`).sort();
  const completed = run.phases.filter((p) => p.status === "completed").map((p) => `${p.phase}#${p.attempt}`).sort();
  assert.deepEqual(started, completed, "every started record must have its completed pair (on a run that did not die)");
});

// ── 2: an interrupted run resumes with a real recovery record ────────────────────────────────
test("interrupted-run-resumes-with-recovery", async () => {
  const t = fixture();
  const { runId } = await interruptedRun(t);

  const resumed = await resumeReportRun({ root: t.root, runId, refreshIntervalMinutes: 720 });
  assert.equal(resumed.outcome, "resumed", `${resumed.outcome}: ${resumed.result.error}`);
  assert.equal(resumed.result.run.phase, "succeeded", resumed.result.error);

  const run = readRun(t.root, runId).run;
  assert.equal(run.phase, "succeeded");
  const rc = run.recovery;
  assert.ok(rc && typeof rc === "object", `run ${runId} must carry a recovery record — got ${JSON.stringify(rc)}`);
  assert.equal(rc.state, "recovered");
  assert.equal(Number.isInteger(rc.attempts) && rc.attempts >= 2, true, `recovery.attempts=${JSON.stringify(rc.attempts)}`);
  assert.equal(typeof rc.resumedFromPhase, "string");
  assert.ok(rc.resumedFromPhase.trim() !== "", "recovery.resumedFromPhase must name a phase");
  assert.equal(Number.isFinite(Date.parse(rc.recoveredAt)), true, `recoveredAt=${JSON.stringify(rc.recoveredAt)}`);
  assert.equal(run.phases.some((p) => Number.isInteger(p.attempt) && p.attempt >= 2), true,
    "the resumed work must be visible as a phase attempt ≥ 2");
  assert.equal(run.executionAttempts >= rc.attempts, true, "executionAttempts counts the executions that produced the recovery");
});

// ── 3: a LIVE executor is never resumed ──────────────────────────────────────────────────────
test("live-executor-is-not-resumed", async () => {
  const t = fixture();
  const prepared = preparedRun(t);
  // A real live process whose cmdline NAMES the run id (what an executor looks like).
  const live = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60_000)", prepared.runId], { stdio: "ignore" });
  try {
    const manifest = readRun(t.root, prepared.runId).run;
    manifest.phase = "running";
    manifest.executorPid = live.pid;
    writeRun(t.root, manifest);
    const liveness = executorAlive(live.pid, prepared.runId);
    assert.equal(liveness.alive, true, `precondition: the spawned executor is alive (${liveness.reason})`);

    const cli = resumeViaCli(t.root, prepared.runId);
    assert.notEqual(cli.status, 0, "a live executor must make the recovery entry exit non-zero");
    assert.match(`${cli.stdout}\n${cli.stderr}`, /executor-alive/, "the refusal must be NAMED");
    if (cli.json) {
      assert.equal(cli.json.outcome, "executor-alive");
      assert.equal(cli.json.resumed, false);
    }
    assert.equal(readRun(t.root, prepared.runId).run.phase, "running",
      "a refused resume must leave the manifest non-terminal (no second writer)");
  } finally {
    live.kill("SIGKILL");
  }
});

// ── 4: a terminal run is never resumed ───────────────────────────────────────────────────────
test("terminal-run-is-never-resumed", async () => {
  const t = fixture();
  const prepared = preparedRun(t);
  const first = await executeReportRun({ root: t.root, runId: prepared.runId });
  assert.equal(first.run.phase, "succeeded", first.error);
  const before = fs.readFileSync(runFilePath(t.root, prepared.runId), "utf8");

  const cli = resumeViaCli(t.root, prepared.runId);
  assert.notEqual(cli.status, 0, "「already succeeded」 is NOT a green resume reading");
  assert.match(`${cli.stdout}\n${cli.stderr}`, /terminal-run/, "the refusal must be NAMED");
  if (cli.json) {
    assert.equal(cli.json.outcome, "terminal");
    assert.equal(cli.json.resumed, false);
  }
  assert.equal(fs.readFileSync(runFilePath(t.root, prepared.runId), "utf8"), before,
    "the terminal manifest must not be rewritten by the refused entry");

  const service = await resumeReportRun({ root: t.root, runId: prepared.runId });
  assert.equal(service.outcome, "terminal");
});

// ── 5: recovery survives the terminal transition ─────────────────────────────────────────────
test("recovery-survives-finalise", async () => {
  const t = fixture();
  const { runId } = await interruptedRun(t);
  const resumed = await resumeReportRun({ root: t.root, runId });
  assert.equal(resumed.outcome, "resumed", resumed.result.error);

  const run = readRun(t.root, runId).run;
  assert.equal(run.phase, "succeeded");
  assert.equal(run.executorPid, null, "a terminal run has no live executor");
  assert.ok(run.recovery, "the terminal transition must KEEP the recovery record (a succeeded resumed run still says it was resumed)");
  assert.equal(run.recovery.state, "recovered");
  assert.equal(resumed.result.report?.runId, runId);
});

// ── 6: QUARANTINE is a NAMED write-once fact, not a delete ─────────────────────────────────
// Task gap-ac1012-unresumable-interrupted-run-wedges-report-refresh. A run that cannot be resumed
// must be ABANDONED BY NAME — never silently dropped (硬规则 3) and never left `running` (or the
// producer re-attempts it forever, which is the permanent wedge this record removes).
test("quarantine-is-a-named-write-once-fact", async () => {
  const t = fixture();
  const { runId } = await interruptedRun(t);
  assert.deepEqual(findInterruptedRuns(t.root).map((r) => r.runId), [runId], "precondition: the run is interrupted");
  const before = fs.readFileSync(runFilePath(t.root, runId), "utf8");

  const first = quarantineInterruptedRun(t.root, runId, { reason: "resume failed: frozen snapshot snap:… is absent" });
  assert.equal(first.state, "quarantined");
  assert.equal(first.terminalised, true, "a `running` run must be terminalised by the quarantine");

  const record = readQuarantine(t.root, runId);
  assert.equal(record.state, "ok", record.reason ?? "");
  assert.equal(record.record.schema, "quay-report-quarantine/v1");
  assert.equal(record.record.runId, runId);
  assert.equal(record.record.side, "orphan-resume");
  assert.equal(record.record.resumedFromPhase, "map", "the record names the phase the abandoned resume was continuing from");
  assert.equal(record.record.phaseAtQuarantine, "running");
  assert.match(record.record.reason, /frozen snapshot/);
  assert.equal(Number.isFinite(Date.parse(record.record.quarantinedAt)), true);

  // The manifest is TERMINAL and its own error names the abandonment.
  const run = readRun(t.root, runId).run;
  assert.equal(run.phase, "failed");
  assert.equal(run.executorPid, null);
  assert.match(String(run.error), /^quarantined: resume failed/);
  assert.notEqual(fs.readFileSync(runFilePath(t.root, runId), "utf8"), before, "the manifest really was rewritten");

  // WRITE-ONCE: a second abandonment keeps the first record verbatim (the fact is when it was
  // FIRST given up on, not the latest retry) — and it never re-terminalises.
  const second = quarantineInterruptedRun(t.root, runId, { reason: "a later attempt" });
  assert.equal(second.state, "already-quarantined");
  assert.equal(second.terminalised, false);
  assert.equal(readQuarantine(t.root, runId).record.reason, record.record.reason);

  // …and a quarantined run is no longer returned as interrupted ⇒ the set cannot grow.
  assert.equal(isQuarantined(t.root, runId), true);
  assert.deepEqual(findInterruptedRuns(t.root), []);
});

test("quarantine-requires-a-named-reason", async () => {
  const t = fixture();
  const { runId } = await interruptedRun(t);
  // 硬规则 3: a boolean/blank reason is the silent delete this record exists to forbid.
  assert.throws(() => quarantineInterruptedRun(t.root, runId, { reason: "   " }), /NAMED reason/);
  assert.equal(readQuarantine(t.root, runId).state, "absent", "a refused quarantine writes nothing");
  assert.deepEqual(findInterruptedRuns(t.root).map((r) => r.runId), [runId], "the run is still interrupted (not silently dropped)");
  // An unknown run is a reading, not a throw: the producer must be able to say 「nothing to abandon」.
  const absent = quarantineInterruptedRun(t.root, "rep-19700101T000000Z-000000", { reason: "x" });
  assert.equal(absent.state, "absent");
  assert.equal(absent.record, null);
});
