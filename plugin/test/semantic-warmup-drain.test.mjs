// @test-group engine
// semantic-warmup-drain.test.mjs — AC1 of task gap-quay-semantic-warmup-continuous-drain.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 FROZEN FULL-WORKSPACE TARGET — `start`/`createWarmupRun` freezes EVERY eligible section of
//      EVERY task it was handed (no page, no window, no bound at the snapshot step), and the run
//      reads that frozen set — not the live store — for the whole drain.
//   A2 CONTINUOUS, BOUNDED ROUNDS — rounds run back-to-back (no interval sleep): round N+1 starts
//      the moment round N ends, and each round spends at most `batch_size × max_concurrency` calls.
//   A3 NAMED TERMINAL — the run stops at `snapshot-drained` and only there; the state is a real
//      reading (`completed`), never 「it stopped, call it done」.
//   A4 STATUS IS A READING — snapshot counts, completed/total, dirty, failed, deferred, calls and
//      the launcher's usage readings are all reported, and the frozen target set is what they are
//      measured against.
//
// The model is a replay seam (`callFn`): no test spawns a launcher. A real call is the task's DoD
// evidence, never a test input.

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
  readWarmupSnapshot,
  foldWarmupJournal,
  readWarmupRun,
  warmupRunFile,
  warmupSnapshotFile,
  warmupJournalFile,
} = await import(pathToFileURL(WARMUP_MODULE).href);
const { createSemanticStore } = await import(pathToFileURL(STORE_MODULE).href);

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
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

/** A contract-shape body: `## Contract` is the shape carrier and every section is above the
 *  extraction floor (40 non-whitespace chars), so all four slots are ELIGIBLE (miss) on a cold
 *  cache. `contract` is a parameter so a test can assert WHY a section is a different input. */
function contractBody(contract = "The contract text explains what must hold before this task may land.") {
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
  return { id, title: `task ${id}`, status: "ready", labels: ["gap"], body, updatedAt };
}

/** The section ids a batch prompt asks for, in request order. */
function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}

/** A STRICT-JSON batch answer for the ids a prompt named, with per-id omissions/malformations. */
function answerFor(ids, { omit = [], malformed = [] } = {}) {
  const items = ids
    .filter((id) => !omit.includes(id))
    .map((id) =>
      malformed.includes(id)
        ? { id, summary: "   ", claims: [], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" }
        : { id, summary: `a reading of ${id}`, claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" },
    );
  return JSON.stringify({ items });
}

/** A replay call: answers every request in full, records prompt + ctx, reports usage readings. */
function replayCall({ respond } = {}) {
  const calls = [];
  const fn = async (prompt, ctx) => {
    const ids = idsInPrompt(prompt);
    calls.push({ prompt, ids, ctx });
    const body = respond ? respond(ids, calls.length, prompt, ctx) : answerFor(ids);
    return {
      ok: true,
      body,
      reason: null,
      status: 0,
      usage: { turns: 1, durationMs: 7, costUsd: 0.0005 },
      argv: ["fake-claude", "-p"],
      wallMs: 7,
    };
  };
  fn.calls = calls;
  return fn;
}

// ── A1/A2/A3: frozen target, continuous bounded rounds, named terminal ────────────────────────
test("A1-A3 — start freezes every eligible section and drains it in back-to-back bounded rounds to a named terminal", async () => {
  const root = makeRoot("wsw-drain-");
  const tasks = [makeTask("T-1", 1000), makeTask("T-2", 2000), makeTask("T-3", 3000)];
  const callFn = replayCall();

  const created = createWarmupRun({ root, tasks, batchSize: 2, maxConcurrency: 1, servedModel: "test-model", now: () => new Date() });
  // The run's carriers exist the moment `start` returns (AC5's 「persistent runId」).
  for (const file of [warmupRunFile(root, created.runId), warmupSnapshotFile(root, created.runId), warmupJournalFile(root, created.runId)]) {
    assert.equal(fs.existsSync(file), true, `carrier exists after start: ${path.basename(file)}`);
  }

  const outcome = await runWarmupDrain(root, created.runId, { callFn, store: createSemanticStore({ root }) });

  // A1: EVERY eligible section of EVERY task was frozen into the run.
  const snapshot = readWarmupSnapshot(root, created.runId).snapshot;
  assert.equal(snapshot.counts.tasks, 3, "the frozen snapshot covers all three tasks");
  assert.equal(snapshot.counts.sections, 12, "3 tasks × 4 canonical sections");
  assert.equal(snapshot.counts.eligible, 12, "a cold cache makes every section eligible");
  assert.equal(snapshot.counts.miss, 12);
  assert.equal(snapshot.order.length, 12, "the frozen order names every eligible identity");
  assert.equal(snapshot.targets.length, 12, "the frozen TARGET TEXT is carried for every identity");
  assert.equal(snapshot.targets.every((t) => typeof t.canonicalContent === "string" && t.canonicalContent.length > 0), true);

  // A3: a NAMED terminal.
  assert.equal(outcome.state, "completed");
  assert.equal(outcome.terminalReason, "snapshot-drained");

  // A2: bounded rounds, each starting immediately after the previous one ended.
  const run = readWarmupRun(root, created.runId).run;
  assert.equal(run.rounds.length, 6, "12 sections / batch 2 = 6 rounds");
  assert.equal(callFn.calls.length, 6, "one bounded call per round");
  assert.equal(callFn.calls.every((c) => c.ids.length === 2), true, "no round exceeded the batch bound");
  for (let i = 1; i < run.rounds.length; i += 1) {
    const gapMs = Date.parse(run.rounds[i].startedAt) - Date.parse(run.rounds[i - 1].endedAt);
    assert.ok(gapMs >= 0 && gapMs < 1_000, `round ${i} starts immediately after round ${i - 1} (no interval sleep; gap=${gapMs}ms)`);
  }
  assert.equal(run.cursor, snapshot.order[snapshot.order.length - 1], "the cursor advanced to the last started identity");

  // A4: the journal records every attempt with BOTH ends (no interrupted attempts on a clean run).
  const fold = foldWarmupJournal(root, created.runId);
  assert.equal(fold.completed.size, 12);
  assert.equal(fold.interrupted.length, 0);

  const status = warmupStatus(root, created.runId).document;
  assert.equal(status.state, "completed");
  assert.equal(status.total, 12);
  assert.equal(status.completed, 12);
  assert.equal(status.dirty, 0);
  assert.equal(status.failed, 0);
  assert.equal(status.deferred, 0);
  assert.equal(status.retryable, 0);
  assert.equal(status.calls, 6);
  assert.equal(status.snapshot.tasks, 3);
  assert.equal(status.snapshot.sections, 12);
  assert.equal(status.usage.turns, 6, "the usage readings are summed from the calls (non-binding telemetry)");
  assert.equal(status.usage.costUsd > 0, true);
  assert.deepEqual(status.coverage, { complete: true, reasons: [] }, "a fully drained run is the only COMPLETE coverage reading");
});

// ── A4: status separates the states a boolean would collapse ─────────────────────────────────
test("A4 — status reports failed targets, retryable failures and the snapshot separately", async () => {
  const root = makeRoot("wsw-drain-status-");
  const tasks = [makeTask("T-1", 1000)];
  // First call: everything valid except one (blank summary); the single retry keeps it malformed —
  // so it exhausts its attempts while the other three complete.
  let n = 0;
  const callFn = async (prompt) => {
    n += 1;
    const ids = idsInPrompt(prompt);
    const malformed = n === 1 ? [ids[0]] : ids;
    return { ok: true, body: answerFor(ids, { malformed }), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
  };

  const created = createWarmupRun({ root, tasks, batchSize: 10, maxConcurrency: 1, servedModel: "test-model" });
  const outcome = await runWarmupDrain(root, created.runId, { callFn, store: createSemanticStore({ root }) });
  assert.equal(outcome.terminalReason, "snapshot-drained", "the drain ends when nothing is left to attempt");

  const status = warmupStatus(root, created.runId).document;
  assert.equal(status.completed, 3);
  assert.equal(status.failed, 1, "the rejected section exhausted its attempts");
  assert.equal(status.failedItems.length, 1);
  assert.match(status.failedItems[0].reason, /PAYLOAD_MISSING_SUMMARY/);
  assert.equal(status.dirty, 1);
  assert.equal(status.coverage.complete, false, "a run with an exhausted target never claims full coverage");
  assert.ok(status.coverage.reasons.some((r) => /exhausted their attempts/.test(r)), status.coverage.reasons.join(" | "));
});
