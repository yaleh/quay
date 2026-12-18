// @test-group engine
// semantic-warmup-priority-resume.test.mjs — AC3 of task gap-quay-semantic-warmup-continuous-drain.
//
// WHAT THIS FILE PROVES:
//   A1 RECENCY FIRST — within the frozen snapshot, sections of the task with the newest `updatedAt`
//      are ordered first (then the durable `firstDirtyAt` aging key, then the stable identity).
//   A2 RESUME SKIPS COMPLETED — an interrupted run resumes from its journal: the identities it
//      already cached are NOT called again, and the remaining ones are.
//   A3 AGING / CURSOR — every remaining OLD section is eventually attempted: with a frozen order
//      and a cursor that advances, the oldest task's sections are reached even though recent work
//      sorts first.
//   A4 FROZEN INPUTS — a task edited AFTER the snapshot does not rewrite the run's inputs: the
//      snapshot carrier is unchanged, the section is extracted from the text that was frozen, and
//      the edited version stays a miss for a SUBSEQUENT drain (not silently absorbed by this one).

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
  readWarmupSnapshot,
  warmupSnapshotFile,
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

const CONTRACT_TEXT = "The contract text explains what must hold before this task may land.";
function contractBody(contract = CONTRACT_TEXT) {
  return [
    "## Proposal",
    "The proposal explains why this task exists and what it changes in the system.",
    "",
    "## Contract",
    contract,
    "",
    "## Acceptance Criteria",
    "- [ ] The acceptance criterion states a runnable check that must pass.",
    "",
    "## Definition of Done",
    "The definition of done states the real landing that must be observed.",
    "",
  ].join("\n");
}
function makeTask(id, updatedAt, body = contractBody()) {
  return { id, title: `task ${id}`, status: "ready", labels: [], body, updatedAt };
}
function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}
/** `taskId|slot#occurrence` for every section a prompt carries (the identity WITHOUT the
 *  fingerprint: what a resume must not re-ask is the same section, not just the same request id). */
function sectionsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=\S+ task=(\S+) slot=(\S+) /g)].map((m) => `${m[1]}|${m[2]}`);
}
function answerFor(ids) {
  return JSON.stringify({
    items: ids.map((id) => ({ id, summary: `a reading of ${id}`, claims: [], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" })),
  });
}
function replayCall() {
  const calls = [];
  const fn = async (prompt) => {
    const ids = idsInPrompt(prompt);
    calls.push({ ids, prompt });
    return { ok: true, body: answerFor(ids), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
  };
  fn.calls = calls;
  return fn;
}
const taskOf = (identity) => identity.split("|")[0];

test("A1 — the frozen order is task updatedAt newest-first, then stable identity", () => {
  const root = makeRoot("wsw-order-");
  // Deliberately handed in OLDEST-first: the run must not inherit the caller's list order.
  const tasks = [makeTask("T-OLD", 1_700_000_001_000), makeTask("T-NEW", 1_700_000_003_000), makeTask("T-MID", 1_700_000_002_000)];
  const created = createWarmupRun({ root, tasks, batchSize: 10, maxConcurrency: 1, servedModel: "m" });
  const snapshot = readWarmupSnapshot(root, created.runId).snapshot;
  const groups = [];
  for (const identity of snapshot.order) {
    const taskId = taskOf(identity);
    if (groups[groups.length - 1] !== taskId) groups.push(taskId);
  }
  assert.deepEqual(groups, ["T-NEW", "T-MID", "T-OLD"], "newest task first, oldest last — regardless of input order");
  // The frozen targets carry the SAME priority key, so the order is recomputable from the carrier.
  assert.equal(snapshot.targets.find((t) => t.taskId === "T-NEW").taskUpdatedAt, 1_700_000_003_000);
  assert.equal(snapshot.targets.find((t) => t.taskId === "T-OLD").taskUpdatedAt, 1_700_000_001_000);
});

test("A2/A3/A4 — interruption resumes without re-calling completed sections, aging reaches the old ones, and edits never rewrite the frozen inputs", async () => {
  const root = makeRoot("wsw-resume-");
  const store = createSemanticStore({ root });
  const originalTasks = [makeTask("T-OLD", 1_700_000_001_000), makeTask("T-NEW", 1_700_000_003_000), makeTask("T-MID", 1_700_000_002_000)];
  const firstCall = replayCall();

  const created = createWarmupRun({ root, tasks: originalTasks, batchSize: 4, maxConcurrency: 1, servedModel: "m" });
  const snapshotBefore = fs.readFileSync(warmupSnapshotFile(root, created.runId), "utf8");
  const snapshot = readWarmupSnapshot(root, created.runId).snapshot;

  // ── interruption: ONE round only, so the run is still `running` (an interruption, not a verdict)
  const first = await runWarmupDrain(root, created.runId, { callFn: firstCall, store, maxRounds: 1 });
  assert.equal(first.state, "running", "a bounded invocation leaves the run running — resume must be possible");
  assert.equal(firstCall.calls.length, 1, "one batch call in one round");
  const firstRoundSections = sectionsInPrompt(firstCall.calls[0].prompt);
  assert.equal(firstRoundSections.length, 4);
  assert.equal(firstRoundSections.every((key) => key.startsWith("T-NEW|")), true, "the newest task's four sections went first");

  // ── A4: edit a task that the run has NOT processed yet, then resume.
  const editedBody = contractBody("The EDITED contract text explains a different obligation that must hold before landing.");
  const resumedTasks = [makeTask("T-OLD", 1_700_000_009_000, editedBody), makeTask("T-NEW", 1_700_000_003_000), makeTask("T-MID", 1_700_000_002_000)];
  const resumeCall = replayCall();
  const second = await runWarmupDrain(root, created.runId, { callFn: resumeCall, store });
  assert.equal(second.state, "completed");
  assert.equal(second.terminalReason, "snapshot-drained");

  // A2: every identity the first invocation completed was NOT requested again.
  const reasked = resumeCall.calls.flatMap((c) => sectionsInPrompt(c.prompt)).filter((key) => firstRoundSections.includes(key));
  assert.deepEqual(reasked, [], "a resumed run spends zero calls on sections its journal says are completed");

  // A3: the frozen order's tail is the oldest task, and it WAS reached and cached.
  const status = warmupStatus(root, created.runId).document;
  assert.equal(status.completed, 12);
  assert.equal(status.failed, 0);
  const oldTaskIds = snapshot.order.filter((id) => taskOf(id) === "T-OLD");
  for (const identity of oldTaskIds) {
    assert.equal(status.failedItems.some((f) => f.identity === identity), false, `old section attempted: ${identity}`);
  }
  assert.equal(snapshot.order[snapshot.order.length - 1].startsWith("T-OLD|"), true, "the frozen order ends with the OLDEST task — and the drain still reached it");

  // A4: the snapshot carrier is byte-identical, and the extraction used the FROZEN text.
  assert.equal(fs.readFileSync(warmupSnapshotFile(root, created.runId), "utf8"), snapshotBefore, "an edit after the snapshot does not rewrite the run's frozen inputs");
  const oldContractPrompt = resumeCall.calls.map((c) => c.prompt).find((prompt) => prompt.includes(`task=T-OLD slot=plan#0`));
  assert.ok(oldContractPrompt, "the old task's contract section was requested on resume");
  assert.equal(oldContractPrompt.includes(CONTRACT_TEXT), true, "the prompt carried the FROZEN contract text");
  assert.equal(oldContractPrompt.includes("The EDITED contract text"), false, "the prompt did not carry the post-snapshot edit");

  // …and the edited version is a SEPARATE, still-dirty input for a subsequent drain — this run
  // did not silently absorb it under the old fingerprint.
  const livePlan = planWarmup({ root, tasks: resumedTasks, servedModel: "m" });
  assert.equal(livePlan.counts.eligible, 1, "the post-snapshot edit remains dirty for the next drain");
  assert.equal(livePlan.counts.hit, 11, "the frozen run's 12 objects answer everything except the edited section");
});
