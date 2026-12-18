// @test-group engine
// semantic-warmup-lifecycle.test.mjs — AC4 of task gap-quay-semantic-warmup-continuous-drain.
//
// WHAT THIS FILE PROVES:
//   A1 PAUSE IS IDEMPOTENT — pausing a paused run is not an error and changes nothing; the drain
//      stops BETWEEN batches and the batch already in flight FINISHES (its attempt-ends are
//      written), so 「stopped」 never leaves a section in an unexplained state.
//   A2 RESUME IS IDEMPOTENT — resuming a running run changes nothing; resuming a paused run
//      continues it, and the sections cached before the pause are NOT called again.
//   A3 CANCEL IS IDEMPOTENT AND TERMINAL — cancel twice is one fact; completed cache objects stay
//      reusable (a plan over the same store reports them as hits).
//   A4 CANCELLED ≠ RESUMABLE — a cancelled run cannot be resumed under its OLD runId, and the drain
//      refuses it by name (state stays `cancelled`, zero calls).
//   A5 INTERRUPTED ≠ FAILED ≠ ABSENT — an attempt-start with no attempt-end (a crashed process) is
//      reported as `interrupted` and is re-attempted by the next drain; it is never counted as a
//      failure and never silently skipped.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const STORE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "semantic-store.ts");

const {
  createWarmupRun,
  runWarmupDrain,
  warmupStatus,
  planWarmup,
  pauseWarmupRun,
  resumeWarmupRun,
  cancelWarmupRun,
  readWarmupRun,
  readWarmupSnapshot,
  foldWarmupJournal,
  appendWarmupJournal,
} = await import(pathToFileURL(WARMUP_MODULE).href);
const { createSemanticStore } = await import(pathToFileURL(STORE_MODULE).href);

const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});
function makeRoot(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

function contractBody() {
  return [
    "## Proposal",
    "The proposal explains why this task exists and what it changes in the system.",
    "",
    "## Contract",
    "The contract text explains what must hold before this task may land.",
    "",
    "## Acceptance Criteria",
    "- [ ] The acceptance criterion states a runnable check that must pass.",
    "",
    "## Definition of Done",
    "The definition of done states the real landing that must be observed.",
    "",
  ].join("\n");
}
function makeTask(id, updatedAt) {
  return { id, title: `task ${id}`, status: "ready", labels: [], body: contractBody(), updatedAt };
}
function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}
/** `taskId|slot#occurrence` for every section a prompt carries — the section identity WITHOUT the
 *  fingerprint and WITHOUT the request's short alias. */
function sectionsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=\S+ task=(\S+) slot=(\S+) /g)].map((m) => `${m[1]}|${m[2]}`);
}
function answerFor(ids) {
  return JSON.stringify({
    items: ids.map((id) => ({ id, summary: `a reading of ${id}`, claims: [], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" })),
  });
}
function replayCall({ onCall } = {}) {
  const calls = [];
  const fn = async (prompt) => {
    const ids = idsInPrompt(prompt);
    calls.push({ ids, prompt });
    if (onCall) await onCall(ids, calls.length);
    return { ok: true, body: answerFor(ids), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
  };
  fn.calls = calls;
  return fn;
}
const TASKS = () => [makeTask("T-A", 1_700_000_001_000), makeTask("T-B", 1_700_000_002_000)];

test("A1/A2 — pause and resume are idempotent; the in-flight batch finishes and resume skips it", async () => {
  const root = makeRoot("wsw-lifecycle-");
  const store = createSemanticStore({ root });
  const created = createWarmupRun({ root, tasks: TASKS(), batchSize: 4, maxConcurrency: 1, servedModel: "m" });

  // Pause from INSIDE the first call: the batch in flight must finish, and the run must stop after it.
  const callFn = replayCall({ onCall: async () => { pauseWarmupRun(root, created.runId); } });
  const stopped = await runWarmupDrain(root, created.runId, { callFn, store });

  assert.equal(stopped.state, "paused");
  assert.equal(callFn.calls.length, 1, "the loop stopped after the in-flight batch, not before it");
  const inFlight = sectionsInPrompt(callFn.calls[0].prompt);
  const status = warmupStatus(root, created.runId).document;
  assert.equal(status.completed, inFlight.length, "the in-flight batch's sections were completed, not discarded");
  assert.deepEqual(status.interrupted, [], "a paused run leaves no attempt-start without an attempt-end");

  // Idempotent pause: one fact, not two.
  const again = pauseWarmupRun(root, created.runId);
  assert.equal(again.changed, false, "pause on a paused run changes nothing");
  assert.equal(again.run.state, "paused");
  assert.equal(again.refused, null);

  // Resume is idempotent for a running run: the first flips it, the second is a no-op.
  const firstResume = resumeWarmupRun(root, created.runId);
  assert.equal(firstResume.changed, true);
  assert.equal(firstResume.run.state, "running");
  const secondResume = resumeWarmupRun(root, created.runId);
  assert.equal(secondResume.changed, false, "resume on a running run changes nothing");
  assert.equal(secondResume.refused, null);

  // The continuation spends ZERO calls on what the paused invocation already cached.
  const resumeCall = replayCall();
  const done = await runWarmupDrain(root, created.runId, { callFn: resumeCall, store });
  assert.equal(done.state, "completed");
  const reasked = resumeCall.calls.flatMap((c) => sectionsInPrompt(c.prompt)).filter((key) => inFlight.includes(key));
  assert.deepEqual(reasked, [], "the sections cached before the pause are not called again");
  const final = warmupStatus(root, created.runId).document;
  assert.equal(final.completed, final.total);
  assert.equal(final.coverage.complete, true);
});

test("A3/A4 — cancel is idempotent and terminal; completed objects stay reusable; a cancelled run cannot be resumed", async () => {
  const root = makeRoot("wsw-cancel-");
  const store = createSemanticStore({ root });
  const tasks = TASKS();
  const created = createWarmupRun({ root, tasks, batchSize: 4, maxConcurrency: 1, servedModel: "m" });

  const callFn = replayCall({ onCall: async () => { cancelWarmupRun(root, created.runId, { reason: "operator stopped the drain" }); } });
  const stopped = await runWarmupDrain(root, created.runId, { callFn, store });
  assert.equal(stopped.state, "cancelled");
  assert.equal(readWarmupRun(root, created.runId).run.terminalReason, "cancelled");
  const completedCount = warmupStatus(root, created.runId).document.completed;
  assert.equal(completedCount, 4, "the batch that was already running finished and was cached");

  // A3: cancel twice is one fact.
  const again = cancelWarmupRun(root, created.runId);
  assert.equal(again.changed, false, "cancel on a cancelled run changes nothing");
  assert.equal(again.run.state, "cancelled");

  // A3: the completed objects are REUSABLE — a plan over the same store reports them as hits.
  const plan = planWarmup({ root, tasks, servedModel: "m" });
  assert.equal(plan.counts.hit, completedCount, "cancelling a run does not invalidate its cached objects");
  assert.equal(plan.counts.eligible, plan.counts.sections - completedCount);

  // A4: a cancelled run cannot be resumed under its old runId — by the lifecycle verb …
  const resumed = resumeWarmupRun(root, created.runId);
  assert.equal(resumed.changed, false);
  assert.match(resumed.refused, /cancelled run cannot be resumed under its old runId/);
  assert.equal(resumed.run.state, "cancelled");
  // … and by the drain itself (zero calls, state unchanged).
  const drainCall = replayCall();
  const refusedDrain = await runWarmupDrain(root, created.runId, { callFn: drainCall, store });
  assert.equal(refusedDrain.state, "cancelled");
  assert.equal(drainCall.calls.length, 0, "a cancelled run spends no calls when a drain is attempted");
  assert.match(refusedDrain.reason, /cancelled run cannot be resumed/);
});

test("A5 — an attempt with no end is reported as interrupted and is re-attempted, never counted as failed", async () => {
  const root = makeRoot("wsw-interrupted-");
  const store = createSemanticStore({ root });
  const tasks = [makeTask("T-A", 1_700_000_001_000)];
  const created = createWarmupRun({ root, tasks, batchSize: 4, maxConcurrency: 1, servedModel: "m" });
  const snapshot = readWarmupSnapshot(root, created.runId).snapshot;
  const victim = snapshot.order[0]; // the first identity the next call would attempt

  // Simulate a drain process that died BETWEEN attempt-start and attempt-end (the exact shape a
  // crash leaves): the start is durable, the end never happened.
  appendWarmupJournal(root, created.runId, { t: "attempt-start", identity: victim, kind: "batch", callId: "crashed-call", at: new Date().toISOString() });

  const before = warmupStatus(root, created.runId).document;
  assert.deepEqual(before.interrupted, [victim], "the open attempt is named, not hidden");
  assert.equal(before.failed, 0, "an interrupted attempt is NOT a failure");
  assert.equal(foldWarmupJournal(root, created.runId).completed.size, 0);

  // The next drain re-attempts it (it was never completed and its attempts are not exhausted).
  const callFn = replayCall();
  const done = await runWarmupDrain(root, created.runId, { callFn, store });
  assert.equal(done.state, "completed");
  assert.equal(foldWarmupJournal(root, created.runId).completed.has(victim), true, "the interrupted section is re-attempted and completed");
  const afterStatus = warmupStatus(root, created.runId).document;
  assert.deepEqual(afterStatus.interrupted, [], "once the retried attempt ends, nothing is left open");
  assert.equal(afterStatus.completed, afterStatus.total);
  assert.equal(afterStatus.coverage.complete, true);
});
