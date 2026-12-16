// @test-group engine
// task-semantic-routine-checkpoint.test.mjs — AC3 of task gap-quay-task-semantic-maintenance-routine.
//
// The claim: a round that is interrupted in the middle of its paid work leaves a READABLE state, and
// resuming from it spends ZERO calls on the sections that already succeeded.
//
//   C1 INTERRUPTION — the call for the K-th section fails; the manifest on disk names the section
//                     being attempted (`last`), the pass and the shard, and carries the
//                     completed/deferred/failed counts.
//   C2 RESUME, HARD — the K-th call THROWS (the process dies mid-attempt). The manifest still says
//                     `running` and the item is `pending` — ⛔ which must never be read as
//                     completed. The resumed round re-attempts the pending item and calls NOTHING
//                     for the completed ones.
//   C3 RESUME, SOFT — a resumed round over a manifest whose sections ALL completed makes ZERO
//                     calls, and records WHICH identities it skipped (not merely a count).
//   C4 WALL LIMIT   — running out of wall clock DEFERS the rest with a named reason; a `deferred`
//                     item is not a failure and the manifest counts it separately.
//
// Everything is the replay/fixture seam: `spawnFn` decides whether a call succeeds, so the fault is
// injected at a chosen section and nowhere else.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROUTINE_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-routine.ts");
const MANIFEST_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-manifest.ts");

const { runTaskSemanticRound } = await import(pathToFileURL(ROUTINE_MODULE).href);
const { readManifest, TASK_SEMANTIC_MANIFEST_REL } = await import(pathToFileURL(MANIFEST_MODULE).href);

/** Every fixture dir is registered in ONE carrier and removed in ONE `after()` hook — the
 *  tmp-leak-pairing gate's accepted shape (an unpaired `mkdtemp` result leaks /tmp across runs). */
const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});

function makeTmpDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

function contractBody(texts = {}) {
  return [
    "## Proposal",
    texts.proposal ?? "The proposal explains why this task exists and what it changes in the system.",
    "",
    "## Contract",
    texts.contract ?? "The contract text explains what must hold before this task may land.",
    "",
    "## Acceptance Criteria",
    `- [ ] ${texts.ac ?? "The acceptance criterion states a runnable check that must pass."}`,
    "",
    "## Definition of Done",
    texts.dod ?? "The definition of done states the real landing that must be observed.",
    "",
  ].join("\n");
}

/** Five tasks ⇒ 20 canonical sections. */
function makeTasks(n) {
  return Array.from({ length: n }, (_, i) => ({ id: `T-${i + 1}`, title: `task ${i + 1}`, status: "ready", body: contractBody() }));
}

const PAYLOAD = { summary: "a reading", claims: [], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" };

function streamResult(payload = PAYLOAD) {
  return JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify(payload), num_turns: 1, duration_ms: 3, total_cost_usd: 0.0002 }) + "\n";
}

function fakeLaunch(role, prompt, root, opts) {
  return ["fake-claude", "--settings", "/dev/null", "-n", role, "-p"];
}

/** A spawn whose behaviour is decided by `decide(callIndex, stdin)`:
 *   { kind: "ok" } | { kind: "fail", exit, stderr } | { kind: "throw", message }. */
function scriptedSpawn(decide) {
  const calls = [];
  const fn = async (argv, opts) => {
    const index = calls.length;
    calls.push({ argv, opts });
    const verdict = decide(index, String(opts.stdinData ?? ""));
    if (verdict.kind === "throw") throw new Error(verdict.message);
    if (verdict.kind === "fail") return { status: verdict.exit ?? 1, signal: null, stdout: "", stderr: verdict.stderr ?? "boom", error: null };
    return { status: 0, signal: null, stdout: streamResult(), stderr: "", error: null };
  };
  fn.calls = calls;
  return fn;
}

function optionsFor(root, tasks, spawnFn, overrides = {}) {
  return {
    root,
    config: {
      enabled: true,
      intervalMinutes: 60,
      maxSectionsPerRound: 100,
      maxConcurrency: 1,
      maxWallMs: 600_000,
      servedModel: "test-model",
    },
    snapshotFn: async () => ({ tasks, source: "fixture", error: null }),
    spawnFn,
    launchFn: fakeLaunch,
    ...overrides,
  };
}

function manifestOnDisk(root) {
  return JSON.parse(fs.readFileSync(path.join(root, TASK_SEMANTIC_MANIFEST_REL), "utf8"));
}

// ── C1: INTERRUPTION (a failing call at the K-th section) ──────────────────────────────────────
test("C1 — the K-th call fails: the manifest names the attempt, the pass/shard, and the counts", async () => {
  const root = makeTmpDir("tsc-interrupt-");
  const tasks = makeTasks(5);
  const spawnFn = scriptedSpawn((i) => (i === 2 ? { kind: "fail", exit: 1, stderr: "gateway exploded" } : { kind: "ok" }));
  const fact = await runTaskSemanticRound(root, optionsFor(root, tasks, spawnFn));
  assert.equal(fact.state, "verified", `a partial round is still a reading — reason: ${fact.reason}`);
  // The round does NOT stop at a failed call: one failure is a per-section reading, and the rest of
  // the backlog is still work. 20 sections ⇒ 19 land, 1 fails.
  assert.equal(fact.value.completed, 19);
  assert.equal(fact.value.failed, 1);
  assert.equal(spawnFn.calls.length, 20);

  const manifest = manifestOnDisk(root);
  assert.equal(manifest.state, "completed", "the round closed normally even though one section failed");
  assert.equal(manifest.pass, 1);
  assert.ok(manifest.last, "the manifest must name the last ATTEMPT");
  assert.equal(manifest.last.phase, "attempt-end");
  assert.ok(manifest.last.sectionKey, "the last attempt names its section");
  assert.ok(manifest.last.taskId && manifest.last.slot, "and its task/slot coordinates");
  assert.equal(typeof manifest.last.shard, "number");
  assert.equal(manifest.counts.candidates, 20);
  assert.equal(manifest.counts.completed, 19);
  assert.equal(manifest.counts.failed, 1);
  assert.equal(manifest.counts.deferred + manifest.counts.pending, 0, "with the bound at 100 nothing is left pending");
  assert.equal(manifest.items.filter((i) => i.state === "failed").length, 1);
  assert.match(String(manifest.items.find((i) => i.state === "failed").reason), /EXIT_1/);
});

// ── C2: RESUME after a HARD interruption (throw mid-attempt) ───────────────────────────────────
test("C2 — a hard interruption leaves `pending`, and the resumed round spends ZERO calls on completed sections", async () => {
  const root = makeTmpDir("tsc-resume-hard-");
  const tasks = makeTasks(5);
  const spawnFn = scriptedSpawn((i) => (i === 2 ? { kind: "throw", message: "simulated process death mid-call" } : { kind: "ok" }));

  await assert.rejects(() => runTaskSemanticRound(root, optionsFor(root, tasks, spawnFn)), /simulated process death/);

  const interrupted = manifestOnDisk(root);
  assert.equal(interrupted.state, "running", "a crashed round must NOT claim to have completed");
  assert.equal(interrupted.endedAt, null);
  const states = interrupted.items.map((i) => i.state);
  assert.equal(states.filter((s) => s === "completed").length, 2, `two sections had already landed — got ${JSON.stringify(states)}`);
  assert.ok(
    interrupted.items.some((i) => i.state === "pending"),
    "the in-flight / unreached sections are `pending`, which resume must treat as UNKNOWN",
  );
  const completedIdentities = interrupted.items.filter((i) => i.state === "completed").map((i) => i.identity);
  assert.equal(completedIdentities.length, 2);

  // ── resume ────────────────────────────────────────────────────────────────────────────────────
  const resumedSpawn = scriptedSpawn(() => ({ kind: "ok" }));
  const resumed = await runTaskSemanticRound(root, optionsFor(root, tasks, resumedSpawn));
  assert.equal(resumed.state, "verified");

  // THE CLAIM: no call for a section the interrupted round had already completed.
  for (const identity of completedIdentities) {
    const slot = identity.split("|")[1].split("#")[0];
    const taskId = identity.split("|")[0];
    const called = resumedSpawn.calls.some((c) => c.opts.stdinData.includes(`TASK ID: ${taskId}`) && c.opts.stdinData.includes(`SECTION SLOT: ${slot} (`));
    assert.equal(called, false, `the resumed round must NOT call for completed ${identity}`);
  }
  // ...and it DID proceed to the unseen ones (it did not simply stop).
  assert.ok(resumedSpawn.calls.length >= 1, "the resumed round continues the backlog");
  // The store's index is the primary witness (it answers those two as HIT); the manifest is the
  // second. Either way the round did not call them — which is the claim above.
  assert.ok(
    resumed.value.scan.hit >= 2 || resumed.value.scan.completedFromManifest >= 2,
    `the two completed sections must be settled without a call — hit=${resumed.value.scan.hit} completedFromManifest=${resumed.value.scan.completedFromManifest}`,
  );

  const resumedManifest = manifestOnDisk(root);
  assert.equal(resumedManifest.pass, 2, "a resumed round is pass 2, never a fresh pass 1");
  assert.ok(resumedManifest.resumed, "the manifest records that it resumed a previous round");
  assert.equal(resumedManifest.resumed.roundId, interrupted.roundId);
  assert.deepEqual(resumedManifest.resumed.completedSkipped.sort(), [...completedIdentities].sort(), "and WHICH identities it skipped");
});

// ── C3: RESUME over an all-completed manifest ⇒ zero calls ────────────────────────────────────
test("C3 — resuming a fully-completed manifest makes ZERO extraction calls", async () => {
  const root = makeTmpDir("tsc-resume-clean-");
  const tasks = makeTasks(2);
  const first = scriptedSpawn(() => ({ kind: "ok" }));
  const round1 = await runTaskSemanticRound(root, optionsFor(root, tasks, first));
  assert.equal(round1.value.completed, 8);

  // Delete the derived INDEX so the store cannot answer: only the MANIFEST's completed items can.
  fs.rmSync(path.join(root, ".quay", "semantic-cache", "index.json"));

  const second = scriptedSpawn(() => ({ kind: "ok" }));
  const fact = await runTaskSemanticRound(root, optionsFor(root, tasks, second));
  assert.equal(second.calls.length, 0, "the manifest is the second witness — no re-call when the index is gone");
  assert.equal(fact.value.modelCalls, 0);
  assert.equal(fact.value.scan.completedFromManifest, 8);
  assert.equal(fact.value.dirty, 0);

  const manifest = manifestOnDisk(root);
  assert.deepEqual(manifest.resumed.completedSkipped.length, 8);
  assert.equal(manifest.counts.candidates, 0);
});

// ── C4: WALL LIMIT ⇒ deferred, not failed ────────────────────────────────────────────────────
test("C4 — running out of wall clock DEFERS the rest (a deferred item is not a failure)", async () => {
  const root = makeTmpDir("tsc-wall-");
  const tasks = makeTasks(3); // 12 sections
  let clock = Date.parse("2026-12-16T00:00:00.000Z");
  const now = () => new Date(clock);
  // each call advances the clock by 1s; the wall budget is 3s ⇒ about three calls fit.
  const spawnFn = scriptedSpawn(() => {
    clock += 1000;
    return { kind: "ok" };
  });
  const fact = await runTaskSemanticRound(root, optionsFor(root, tasks, spawnFn, { now, wallMs: 3000 }));
  assert.equal(fact.value.completed, 3, "three calls fit in the wall budget");
  assert.equal(fact.value.failed, 0, "a wall-limit stop is NOT a failure");
  assert.ok(fact.value.deferred >= 1);
  assert.ok(fact.value.deferredItems.every((d) => /wall-limit/.test(d.reason)), `deferred reasons: ${JSON.stringify(fact.value.deferredItems)}`);

  const manifest = manifestOnDisk(root);
  assert.equal(manifest.state, "interrupted");
  assert.match(String(manifest.endReason), /wall-limit/);
  assert.equal(manifest.counts.completed, 3);
  assert.ok(manifest.counts.deferred >= 1, `the manifest counts the deferred ones separately — got ${JSON.stringify(manifest.counts)}`);
  assert.equal(manifest.counts.failed, 0);
  assert.equal(manifest.wallMs >= 3000, true);
});
