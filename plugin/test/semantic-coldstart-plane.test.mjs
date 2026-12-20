// @test-group engine
// semantic-coldstart-plane.test.mjs — GOAL-923 S4b / task gap-semantic-coldstart-plane-provenance.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 CARRIER   — a cold-start warmup run drained through the PRODUCTION call-fn factory (the real
//                  `launchArgv` against the workspace's own `.quay/profiles.yml`; only the SPAWN is a
//                  replay) records `job="semantic-extraction"`, `role="semantic-extractor"`,
//                  `declaredModel`, `transport="claude-code"` in `run.json`, in EVERY `batch` journal
//                  record, and in the journal fold.
//   A2 STATUS    — `quay semantic warmup status <runId>` reads that SAME carrier: the JSON document's
//                  `provenance` is the quadruple, and the human surface names job/role/model/transport.
//                  ⛔ A run that has spent no call reports `provenance: null` — 「nothing recorded」 is
//                  never rendered as a default triple (硬规则 3b).
//   A3 LIFECYCLE — pause / resume / cancel still work on such a run, and the provenance survives the
//                  pause→resume cycle (the run head is not rewritten away by a lifecycle verb).
//   A4 BATCH     — the cold start is still an OPERATOR BATCH: the drain records the plugin-runner
//                  process that owns the launcher, and the driver-kind registry has NO anchor /
//                  semantic kind (a closed-set ratchet — adding one reds this arm).
//
// Zero real model calls: every arm injects the SPAWN primitive (the launcher argv is real, the
// answer is a fixture), so `transport` legitimately reads `claude-code` without a model process.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROUTINE_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-routine.ts");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const STORE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "semantic-store.ts");
const DRIVER_KINDS_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "driver-kinds.ts");
const CORE_CLI_MODULE = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");

const { makeWarmupDrainCallFn } = await import(pathToFileURL(ROUTINE_MODULE).href);
const {
  buildWarmupRunnerArgv,
  cancelWarmupRun,
  createWarmupRun,
  foldWarmupJournal,
  pauseWarmupRun,
  readWarmupRun,
  resumeWarmupRun,
  runWarmupDrain,
  warmupJournalFile,
  warmupStatus,
} = await import(pathToFileURL(WARMUP_MODULE).href);
const { createSemanticStore } = await import(pathToFileURL(STORE_MODULE).href);
const { DRIVER_KINDS } = await import(pathToFileURL(DRIVER_KINDS_MODULE).href);
const { run: runCli } = await import(pathToFileURL(CORE_CLI_MODULE).href);

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
/** Every fixture dir is registered in ONE carrier and removed in ONE `after()` hook (the
 *  tmp-leak-pairing gate's accepted shape). */
const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});

const FIXTURE_MODEL = "fixture-model-coldstart";

/** A workspace carrying its OWN `.quay/config.yml` (the CLI's root resolver needs a real one),
 *  `.quay/profiles.yml` (the REAL `launchArgv` resolves `semantic-extractor` from it) and the
 *  launch-settings file `pickSettingsFile` requires. Nothing else is needed: the task snapshot and
 *  the model answer are seams. */
function makeWorkspace(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "provider: native\n", "utf8");
  fs.writeFileSync(
    path.join(root, ".quay", "profiles.yml"),
    [
      "version: 1",
      "profiles:",
      "  worker-default:",
      "    launcher: claude",
      "    model: null",
      "    bare: false",
      "    auth: key",
      "  llm-default:",
      "    launcher: claude",
      `    model: ${FIXTURE_MODEL}`,
      "    bare: false",
      "    auth: key",
      "roles:",
      "  task-worker:",
      "    profile: worker-default",
      "    name: quay-task-worker",
      "  semantic-extractor:",
      "    profile: llm-default",
      "    name: quay-semantic-extractor",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(root, ".claude", "launch.settings.json"), JSON.stringify({ env: {} }), "utf8");
  return root;
}

/** A contract-shape body: `## Contract` is the shape carrier and every section is above the
 *  extraction floor (40 non-whitespace chars), so all four slots are ELIGIBLE on a cold cache. */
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
function makeTask(id) {
  return { id, title: `task ${id}`, status: "ready", labels: ["gap"], body: contractBody(), updatedAt: 1_700_000_000_000 };
}

/** The section ids a batch prompt asks for, in request order (the short `s1`… aliases). */
function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}

/** A replay SPAWN: records every argv it was handed and answers with ONE stream-json result event
 *  carrying a STRICT-JSON batch answer for every requested id. ⛔ No process is created. */
function replaySpawn() {
  const calls = [];
  const fn = async (argv, opts) => {
    calls.push({ argv, opts });
    const payload = {
      items: idsInPrompt(String(opts?.stdinData ?? "")).map((id) => ({
        id,
        summary: `a reading of ${id}`,
        claims: ["c1"],
        entities: [],
        openQuestions: [],
        version: "quay-task-semantic-extract/v1",
      })),
    };
    return {
      status: 0,
      signal: null,
      stdout: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify(payload), num_turns: 1, duration_ms: 3, total_cost_usd: 0.0002 }) + "\n",
      stderr: "",
      error: null,
    };
  };
  fn.calls = calls;
  return fn;
}

/** The production call fn: the REAL `launchArgv` (so the carrier records what a real cold start
 *  would run as) with the SPAWN replayed (zero real model calls). */
function productionCallFn(root, spawnFn) {
  return makeWarmupDrainCallFn(root, { spawnFn });
}

const EXPECTED = {
  job: "semantic-extraction",
  role: "semantic-extractor",
  declaredModel: FIXTURE_MODEL,
  transport: "claude-code",
};

/** Drive one whole cold-start run and return everything the arms read. */
async function drainColdStart(root, { batchSize = 4 } = {}) {
  const tasks = [makeTask("T-1"), makeTask("T-2")];
  const spawnFn = replaySpawn();
  const created = createWarmupRun({ root, tasks, batchSize, maxConcurrency: 1, servedModel: FIXTURE_MODEL });
  const outcome = await runWarmupDrain(root, created.runId, {
    callFn: productionCallFn(root, spawnFn),
    store: createSemanticStore({ root }),
    runnerArgv: [process.execPath, "task-semantic-routine.ts", "--warmup-drain", created.runId],
  });
  return { created, outcome, spawnFn };
}

// ── A1: the carriers record job/role/declaredModel/transport ────────────────────────────────────
test("A1 CARRIER — run.json, every batch journal record and the fold carry the provenance quadruple", async () => {
  const root = makeWorkspace("coldstart-carrier-");
  const { created, outcome, spawnFn } = await drainColdStart(root);

  assert.equal(outcome.state, "completed", `the run drained — reason: ${outcome.reason}`);
  assert.equal(outcome.terminalReason, "snapshot-drained");
  assert.ok(spawnFn.calls.length >= 1, "the drain really spent (replayed) calls — otherwise this arm proves nothing");

  // The launcher is the REAL one resolved from the fixture profiles; only the spawn was replayed.
  assert.equal(spawnFn.calls.every((c) => c.argv[0] === "claude"), true, "the real launcher binary is argv[0]");
  assert.equal(spawnFn.calls.every((c) => c.argv[c.argv.indexOf("--model") + 1] === FIXTURE_MODEL), true, "the declared model is the profile's own declaration");

  // (a) run.json — the run head.
  const run = readWarmupRun(root, created.runId).run;
  assert.deepEqual(run.provenance, EXPECTED, "run.json names the job/role/model/transport the run spent calls as");

  // (b) the append-only journal — EVERY `batch` record carries it (what was spent, and as what).
  const journalLines = fs.readFileSync(warmupJournalFile(root, created.runId), "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
  const batchRecords = journalLines.filter((r) => r.t === "batch");
  assert.ok(batchRecords.length > 0, "at least one batch record exists");
  for (const record of batchRecords) assert.deepEqual(record.provenance, EXPECTED, `batch record ${record.callId} carries the quadruple`);

  // (c) the fold reads it back off the ledger (the resume witness, not a second copy).
  assert.deepEqual(foldWarmupJournal(root, created.runId).provenance, EXPECTED);

  // The per-item validation the cold start already owned is unchanged: 2 tasks × 4 sections, all 8 done.
  assert.equal(warmupStatus(root, created.runId).document.completed, 8);
});

// ── A2: `semantic warmup status` reads the same carrier; absent provenance stays absent ──────────
test("A2 STATUS — the operator surface reads the quadruple, and a run that spent no call reports null", async () => {
  const root = makeWorkspace("coldstart-status-");
  const { created } = await drainColdStart(root);

  // (a) the reader the control plane uses.
  assert.deepEqual(warmupStatus(root, created.runId).document.provenance, EXPECTED);

  // (b) the CLI surface itself (`quay semantic warmup status <runId> --json`).
  const json = await runCli(["semantic", "warmup", "status", created.runId, "--root", root, "--json"], { capture: true });
  process.exitCode = 0;
  assert.equal(json.code, 0, `the status verb reads a completed run — stderr: ${json.stderr}`);
  const document = JSON.parse(json.stdout);
  assert.deepEqual(document.provenance, EXPECTED, "the JSON document carries the same quadruple");

  // (c) the human surface names it too (a JSON-only reading would hide it from an operator).
  const human = await runCli(["semantic", "warmup", "status", created.runId, "--root", root], { capture: true });
  process.exitCode = 0;
  assert.equal(human.code, 0, human.stderr);
  assert.match(
    human.stdout,
    /job semantic-extraction · role semantic-extractor · model fixture-model-coldstart · transport claude-code/,
    `the human status line names the provenance — got:\n${human.stdout}`,
  );

  // (d) NEGATIVE CONTROL (硬规则 2/3b): a run that has spent NO call records `null` — the operator
  // surface must not render 「no call recorded it」 as a default triple.
  const fresh = createWarmupRun({ root, tasks: [makeTask("T-9")], batchSize: 1, maxConcurrency: 1, servedModel: FIXTURE_MODEL });
  assert.equal(readWarmupRun(root, fresh.runId).run.provenance, null, "a fresh run records NOTHING");
  assert.equal(warmupStatus(root, fresh.runId).document.provenance, null, "…and `status` reports the null, not a default");
  const freshHuman = await runCli(["semantic", "warmup", "status", fresh.runId, "--root", root], { capture: true });
  process.exitCode = 0;
  assert.doesNotMatch(freshHuman.stdout, /job semantic-extraction/, "no provenance line is fabricated for a run that spent no call");
});

// ── A3: pause / resume / cancel are unchanged, and provenance survives the lifecycle ────────────
test("A3 LIFECYCLE — pause/resume/cancel still work and the provenance survives the pause→resume cycle", async () => {
  const root = makeWorkspace("coldstart-lifecycle-");
  const tasks = [makeTask("T-A"), makeTask("T-B")];
  const created = createWarmupRun({ root, tasks, batchSize: 2, maxConcurrency: 1, servedModel: FIXTURE_MODEL });

  // Pause from INSIDE the first (replayed) call: the in-flight batch finishes, then the run stops.
  const firstSpawn = replaySpawn();
  const first = await runWarmupDrain(root, created.runId, {
    // The pause is issued by the lifecycle verb from the same process — the batch in flight completes.
    callFn: (prompt, ctx) => {
      const answer = productionCallFn(root, firstSpawn)(prompt, ctx);
      return answer.then((r) => { pauseWarmupRun(root, created.runId); return r; });
    },
    store: createSemanticStore({ root }),
  });
  assert.equal(first.state, "paused", "the drain stopped at the operator's pause");
  assert.deepEqual(readWarmupRun(root, created.runId).run.provenance, EXPECTED, "the pause did not erase the provenance");

  // Resume is idempotent, and the continuation records the same quadruple.
  const resumed = resumeWarmupRun(root, created.runId);
  assert.equal(resumed.changed, true);
  assert.equal(resumed.run.state, "running");
  const done = await runWarmupDrain(root, created.runId, { callFn: productionCallFn(root, replaySpawn()), store: createSemanticStore({ root }) });
  assert.equal(done.state, "completed");
  assert.deepEqual(readWarmupRun(root, created.runId).run.provenance, EXPECTED, "the resumed run keeps the same provenance");

  // Cancel is idempotent and terminal; a cancelled run cannot be resumed under its old runId.
  const cancelled = createWarmupRun({ root, tasks, batchSize: 2, maxConcurrency: 1, servedModel: FIXTURE_MODEL });
  const firstCancel = cancelWarmupRun(root, cancelled.runId, { reason: "operator stopped the cold start" });
  assert.equal(firstCancel.changed, true);
  assert.equal(firstCancel.run.state, "cancelled");
  assert.equal(cancelWarmupRun(root, cancelled.runId).changed, false, "cancel twice is one fact");
  const refused = resumeWarmupRun(root, cancelled.runId);
  assert.equal(refused.changed, false);
  assert.match(String(refused.refused), /cancelled run cannot be resumed under its old runId/);
});

// ── A4: still an operator batch; no anchor/driver kind was added ────────────────────────────────
test("A4 BATCH — the drain is the plugin-runner operator batch and the driver-kind registry has no anchor/semantic kind", async () => {
  const root = makeWorkspace("coldstart-batch-");
  const { created } = await drainColdStart(root);

  // The run head names the PROCESS that owned the launcher (the plugin runner), i.e. a detached
  // operator batch — not a driver kind looping over a task pool.
  const run = readWarmupRun(root, created.runId).run;
  assert.equal(run.runner.pid, process.pid, "the drain process recorded itself as the runner");
  assert.deepEqual(run.runner.argv, [process.execPath, "task-semantic-routine.ts", "--warmup-drain", created.runId]);

  // The detached start invocation is the plugin runner with `--warmup-drain <runId>` — the same
  // process boundary, pinned by the builder the CLI actually spawns.
  const argv = buildWarmupRunnerArgv([process.execPath, "--experimental-strip-types", "task-semantic-routine.ts"], root, created.runId);
  assert.equal(argv[argv.indexOf("--warmup-drain") + 1], created.runId, "the detached runner is started for THIS runId");
  assert.equal(argv[argv.indexOf("--root") + 1], root, "the root is pinned absolute (one flag, one meaning)");

  // Closed-set ratchet: no anchor / semantic driver kind was introduced (GOAL-923 Phase 1).
  const kinds = Object.keys(DRIVER_KINDS).sort();
  assert.deepEqual(kinds, ["goal", "meta", "outer", "promotion", "quality", "worker"], `the driver-kind registry is unchanged — got ${JSON.stringify(kinds)}`);
  assert.equal(kinds.includes("anchor"), false, "⛔ no anchor kind");
  assert.equal(kinds.includes("semantic"), false, "⛔ no semantic kind");
});
