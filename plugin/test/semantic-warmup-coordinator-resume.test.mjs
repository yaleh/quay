// @test-group engine
// semantic-warmup-coordinator-resume.test.mjs — AC3 of task gap-quay-multi-workspace-warmup-coordinator.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   C1 NO REPLAY — an interrupted coordinated run (a bounded invocation that stops while two
//      workspaces still owe work) is RESTARTED, and the restart spends ZERO calls on the sections
//      the first invocation already completed: the completed-section ids and the resumed-call ids
//      are disjoint, and the workspace's own journal is the witness both invocations read.
//   C2 PER-WORKSPACE IDENTITY SURVIVES — each workspace keeps ITS OWN model namespace, ITS OWN
//      workspace scope and ITS OWN cache across the restart; nothing about one project's identity
//      leaks into another's carrier.
//   C3 ISOLATION — a workspace whose calls throw is FAILED BY NAME while the others complete, and
//      its failed attempts appear in its own journal only. A host-level CANCEL that lands mid-run
//      stops the drains without corrupting the other workspaces' carriers, and a cancelled
//      coordinated run cannot be resumed under its old id.
//
// The model is a replay seam (`makeCallFn`): no test spawns a launcher.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const COORDINATOR_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "semantic-warmup-coordinator.ts");

const {
  canonicalizeProjectsManifest,
  cancelProjectsRun,
  createProjectsRun,
  readProjectsManifest,
  readProjectsRun,
  readWarmupSnapshot,
  readWarmupRun,
  resumeProjectsRun,
  warmupProjectsStatus,
  warmupStatus,
  foldWarmupJournal,
} = await import(pathToFileURL(WARMUP_MODULE).href);
const { runWarmupCoordinator } = await import(pathToFileURL(COORDINATOR_MODULE).href);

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
function contractBody(tag) {
  return [
    "## Proposal",
    `The ${tag} proposal explains why this task exists and what it changes in the system.`,
    "",
    "## Contract",
    `The ${tag} contract explains what must hold before this task may land.`,
    "",
    "## Acceptance Criteria",
    `- [ ] The ${tag} acceptance criterion states a runnable check that must pass.`,
    "",
    "## Definition of Done",
    `The ${tag} definition of done states the real landing that must be observed.`,
    "",
  ].join("\n");
}
function makeWorkspace(prefix, name, { taskCount = 3, maxConcurrency = 2, servedModel = null } = {}) {
  const root = makeRoot(prefix);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const lines = ["providers:", "  native:", "    enabled: true", "    tasks_dir: \"./tasks\"", "loop:", "  semantic_warmup:", `    max_concurrency: ${maxConcurrency}`];
  if (servedModel !== null) lines.push(`    served_model: "${servedModel}"`);
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), lines.join("\n") + "\n", "utf8");
  const tasksDir = path.join(root, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  for (let i = 1; i <= taskCount; i += 1) {
    const id = `${name}-T${i}`;
    fs.writeFileSync(path.join(tasksDir, `${id}.md`), `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ready\n---\n${contractBody(id)}`, "utf8");
  }
  return root;
}
function readFixtureWorkspace(ws) {
  const tasksDir = path.join(ws.realRoot, "tasks");
  if (!fs.existsSync(tasksDir)) return Promise.resolve({ ok: false, tasks: [], provider: null, reason: `no task store at ${tasksDir}` });
  const tasks = fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md")).map((file) => {
    const raw = fs.readFileSync(path.join(tasksDir, file), "utf8");
    const parts = raw.split("---");
    const front = parts[1] ?? "";
    const id = /^id:\s*(.+)$/m.exec(front)?.[1]?.trim() ?? file.replace(/\.md$/, "");
    return { id, title: id, status: "ready", labels: ["gap"], body: parts.slice(2).join("---") };
  });
  return Promise.resolve({ ok: true, tasks, provider: "native", reason: null });
}
const SECTION_ID_RE = /=== SECTION id=(\S+) task=(\S+) /g;
function requestedSections(prompt) {
  return [...String(prompt).matchAll(SECTION_ID_RE)].map((m) => m[1]);
}
function answerFor(ids) {
  return JSON.stringify({ items: ids.map((id) => ({ id, summary: `a reading of ${id}`, claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" })) });
}
async function prepareRun(host, workspaces, options = {}) {
  const manifestPath = path.join(host, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify({ global_max_concurrency: 16, workspace_max_concurrency: 8, batch_size: options.batchSize ?? 2, workspaces }, null, 2) + "\n", "utf8");
  const read = await readProjectsManifest(manifestPath);
  assert.equal(read.error, null);
  const canonical = await canonicalizeProjectsManifest(read.document, { manifestPath });
  assert.equal(canonical.refusals.length, 0, JSON.stringify(canonical.refusals));
  return createProjectsRun({ hostRoot: host, manifest: canonical, manifestPath });
}
/** A replay call that records WHICH section ids were asked for, per workspace. */
function recordingCalls() {
  const byWorkspace = {};
  return {
    byWorkspace,
    callFor(name, behaviour = {}) {
      byWorkspace[name] = byWorkspace[name] ?? [];
      return async (prompt) => {
        const ids = requestedSections(prompt);
        byWorkspace[name].push(ids);
        if (behaviour.throwOnEveryCall) throw new Error(`BOOM from ${name}`);
        if (behaviour.gate) await behaviour.gate();
        return { ok: true, body: answerFor(ids), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
      };
    },
    identities(name) {
      return (byWorkspace[name] ?? []).flat();
    },
  };
}
const launcher = (ws) => ({ role: "meta-driver", model: `model-${ws.name}`, launcher: "fake-launcher", error: null });

// ── C1 / C2: restart after an interruption replays nothing, and identity survives ─────────────
test("C1/C2 — restarting an interrupted coordinated run spends zero calls on completed sections and keeps each workspace's own model, scope and cache", async () => {
  const host = makeRoot("wsmw-resume-host-");
  const alphaRoot = makeWorkspace("wsmw-resume-a-", "alpha", { servedModel: "model-alpha" });
  const betaRoot = makeWorkspace("wsmw-resume-b-", "beta", { servedModel: "model-beta" });
  // 3 tasks × 4 sections = 12 eligible sections per workspace; batch 2 and a ceiling of 2 mean one
  // round starts 4 sections — so a single-round invocation is a REAL interruption with work left.
  const created = await prepareRun(host, [{ name: "alpha", root: alphaRoot }, { name: "beta", root: betaRoot }]);
  const calls = recordingCalls();

  const first = await runWarmupCoordinator(host, created.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: launcher,
    makeCallFn: (ws) => calls.callFor(ws.name),
    maxRounds: 1,
    pollIntervalMs: 20,
  });
  assert.equal(first.evaluated, true);
  assert.equal(first.state, "running", `a bounded invocation leaves the run resumable (got ${first.state}: ${first.summary})`);
  assert.equal(first.workspaces.every((w) => w.state === "running"), true, JSON.stringify(first.workspaces));
  const firstRun = readProjectsRun(host, created.runId).run;
  const alphaRunId = firstRun.workspaces.find((w) => w.name === "alpha").warmupRunId;
  const betaRunId = firstRun.workspaces.find((w) => w.name === "beta").warmupRunId;

  const alphaCompletedBefore = new Set(foldWarmupJournal(alphaRoot, alphaRunId).completed);
  const betaCompletedBefore = new Set(foldWarmupJournal(betaRoot, betaRunId).completed);
  assert.equal(alphaCompletedBefore.size, 4, "alpha completed exactly the first round's 4 sections");
  assert.equal(betaCompletedBefore.size, 4, "beta completed exactly the first round's 4 sections");
  const callsBefore = calls.identities("alpha").length + calls.identities("beta").length;
  assert.equal(calls.identities("alpha").length, 4, "alpha asked for exactly the first round's 4 sections (2 batches of 2)");
  assert.equal(callsBefore, 8, "two workspaces × 4 sections in the interrupted round");

  // ── RESTART the coordinator (a new invocation, reading only the carriers) ────────────────────
  const resumedCalls = recordingCalls();
  const second = await runWarmupCoordinator(host, created.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: launcher,
    makeCallFn: (ws) => resumedCalls.callFor(ws.name),
    pollIntervalMs: 20,
  });
  assert.equal(second.evaluated, true);
  assert.equal(second.state, "completed", `the restart drains what is left: ${second.summary}`);

  // C1: the resumed call ids are DISJOINT from what was already completed — zero replayed sections.
  for (const [name, completedBefore] of [["alpha", alphaCompletedBefore], ["beta", betaCompletedBefore]]) {
    const resumedIds = resumedCalls.identities(name);
    assert.equal(resumedIds.length > 0, true, `${name}: the restart did call the remaining sections`);
    for (const id of resumedIds) {
      assert.equal(completedBefore.has(id), false, `${name}: section ${id} was already completed and must NOT be re-called`);
    }
    assert.equal(resumedIds.length, 8, `${name}: exactly the 8 sections the interruption left`);
    const journal = foldWarmupJournal(name === "alpha" ? alphaRoot : betaRoot, name === "alpha" ? alphaRunId : betaRunId);
    assert.equal(journal.completed.size, 12, `${name}: the workspace's own journal now proves all 12`);
    assert.equal(journal.interrupted.length, 0, `${name}: every attempt has both ends (no limbo attempt)`);
    const status = warmupStatus(name === "alpha" ? alphaRoot : betaRoot, name === "alpha" ? alphaRunId : betaRunId).document;
    assert.equal(status.calls, 6, `${name}: 2 interrupted + 4 resumed calls — 12 sections at 2 per call, and NOTHING re-called`);
  }

  // C2: each workspace keeps its OWN namespace, scope and cache — before AND after the restart.
  for (const [name, root, runId, model] of [["alpha", alphaRoot, alphaRunId, "model-alpha"], ["beta", betaRoot, betaRunId, "model-beta"]]) {
    const snapshot = readWarmupSnapshot(root, runId).snapshot;
    assert.equal(snapshot.contract.servedModel, model, `${name}: the workspace's own model namespace is unchanged across the restart`);
    assert.ok(snapshot.workspaceScope.startsWith("ws:"), `${name}: the snapshot carries a workspace scope`);
    const objectsDir = path.join(root, ".quay", "semantic-cache", "objects");
    assert.equal(fs.readdirSync(objectsDir).filter((f) => f.endsWith(".json")).length > 0, true, `${name}: ITS OWN cache holds the objects`);
    // The workspace's run head never acquired the other's namespace.
    const run = readWarmupRun(root, runId).run;
    assert.equal(run.contract.servedModel, model);
  }
  const alphaScope = readWarmupSnapshot(alphaRoot, alphaRunId).snapshot.workspaceScope;
  const betaScope = readWarmupSnapshot(betaRoot, betaRunId).snapshot.workspaceScope;
  assert.notEqual(alphaScope, betaScope, "the two workspaces have DIFFERENT scopes (no shared namespace)");

  const status = warmupProjectsStatus(host, created.runId).document;
  assert.equal(status.complete, true);
  assert.deepEqual(status.verdict.complete.sort(), ["alpha", "beta"]);
});

// ── C3a: one workspace's failure is isolated ─────────────────────────────────────────────────
test("C3 — a workspace whose calls throw is failed by name, the others complete, and its failures stay in its own journal", async () => {
  const host = makeRoot("wsmw-fail-host-");
  const alphaRoot = makeWorkspace("wsmw-fail-a-", "alpha", { taskCount: 2 });
  const betaRoot = makeWorkspace("wsmw-fail-b-", "beta", { taskCount: 2 });
  const gammaRoot = makeWorkspace("wsmw-fail-c-", "gamma", { taskCount: 2 });
  const created = await prepareRun(host, [{ name: "alpha", root: alphaRoot }, { name: "beta", root: betaRoot }, { name: "gamma", root: gammaRoot }]);
  const calls = recordingCalls();

  const outcome = await runWarmupCoordinator(host, created.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: launcher,
    makeCallFn: (ws) => calls.callFor(ws.name, { throwOnEveryCall: ws.name === "gamma" }),
    pollIntervalMs: 20,
  });

  assert.equal(outcome.evaluated, true);
  const byName = Object.fromEntries(outcome.workspaces.map((w) => [w.name, w]));
  assert.equal(byName.alpha.coverageComplete, true, "alpha completed despite gamma's failure");
  assert.equal(byName.beta.coverageComplete, true, "beta completed despite gamma's failure");
  assert.equal(byName.gamma.state, "failed");
  assert.equal(byName.gamma.coverageComplete, false);
  assert.equal(outcome.state, "failed", "the coordinated run names the failure rather than claiming success");
  assert.match(outcome.summary, /failed=\[gamma\]/);
  assert.match(outcome.summary, /complete=\[alpha, beta\]/);

  const run = readProjectsRun(host, created.runId).run;
  const gammaRunId = run.workspaces.find((w) => w.name === "gamma").warmupRunId;
  const gammaJournal = foldWarmupJournal(gammaRoot, gammaRunId);
  assert.equal(gammaJournal.completed.size, 0, "gamma never cached a section");
  assert.equal(gammaJournal.lastFailure.size > 0, true, "gamma's failures are recorded in ITS OWN journal");
  assert.equal([...gammaJournal.lastFailure.values()].every((reason) => /CALL_THREW: BOOM from gamma/.test(reason)), true, `named failure reasons: ${JSON.stringify([...gammaJournal.lastFailure.values()].slice(0, 2))}`);
  for (const [name, root] of [["alpha", alphaRoot], ["beta", betaRoot]]) {
    const runId = run.workspaces.find((w) => w.name === name).warmupRunId;
    const journal = foldWarmupJournal(root, runId);
    assert.equal(journal.lastFailure.size, 0, `${name}: no failed attempt leaked in from gamma`);
    assert.equal(journal.completed.size, 8, `${name}: all 8 of its sections completed`);
    assert.equal(journal.interrupted.length, 0);
  }
  // gamma's failed rounds left the other two workspaces' caches intact and separate.
  const gammaCache = path.join(gammaRoot, ".quay", "semantic-cache", "objects");
  assert.equal(fs.existsSync(gammaCache) ? fs.readdirSync(gammaCache).length : 0, 0, "gamma wrote no cache object (nothing it received was valid)");
});

// ── C3b: a host-level CANCEL stops the drains and refuses a resume under the old id ───────────
test("C3b — a cancel that lands mid-run stops the coordinated drains, keeps the other carriers readable, and a cancelled run cannot be resumed", async () => {
  const host = makeRoot("wsmw-cancel-host-");
  const alphaRoot = makeWorkspace("wsmw-cancel-a-", "alpha", { taskCount: 3 });
  const betaRoot = makeWorkspace("wsmw-cancel-b-", "beta", { taskCount: 3 });
  const created = await prepareRun(host, [{ name: "alpha", root: alphaRoot }, { name: "beta", root: betaRoot }], { batchSize: 2 });

  // Gate the first 2 calls of each workspace, then cancel while they are IN FLIGHT.
  let released;
  const gate = new Promise((resolve) => { released = resolve; });
  let inFlight = 0;
  let cancelled = false;
  const calls = recordingCalls();
  const gatedCallFor = (name) => async (prompt) => {
    const ids = requestedSections(prompt);
    calls.byWorkspace[name] = calls.byWorkspace[name] ?? [];
    calls.byWorkspace[name].push(ids);
    inFlight += 1;
    try { await gate; } finally { inFlight -= 1; }
    return { ok: true, body: answerFor(ids), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
  };

  const pending = runWarmupCoordinator(host, created.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: launcher,
    makeCallFn: (ws) => gatedCallFor(ws.name),
    pollIntervalMs: 20,
  });
  // Wait until calls are genuinely in flight, then cancel the coordinated run.
  for (let guard = 0; guard < 200 && inFlight === 0; guard += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(inFlight > 0, true, "calls were in flight before the cancel");
  const cancelledRun = cancelProjectsRun(host, created.runId, { reason: "test cancel" });
  assert.equal(cancelledRun.changed, true);
  assert.equal(cancelledRun.run.state, "cancelled");
  cancelled = true;
  released();
  const outcome = await pending;

  assert.equal(outcome.state, "cancelled", `the coordinator reports the operator's state (got ${outcome.state}: ${outcome.summary})`);
  const run = readProjectsRun(host, created.runId).run;
  assert.equal(run.state, "cancelled", "the operator's lifecycle command wins over the coordinator's own verdict");
  assert.equal(run.terminalReason, "cancelled");
  // The other workspaces' carriers remain READABLE and consistent: every attempt has both ends.
  for (const [name, root] of [["alpha", alphaRoot], ["beta", betaRoot]]) {
    const runId = run.workspaces.find((w) => w.name === name).warmupRunId;
    const status = warmupStatus(root, runId);
    assert.notEqual(status.document, undefined, `${name}: its carrier is still readable`);
    assert.equal(foldWarmupJournal(root, runId).interrupted.length, 0, `${name}: the in-flight call wrote its attempt-end before the stop`);
    const snapshot = readWarmupSnapshot(root, runId).snapshot;
    assert.ok(snapshot.order.length > 0, `${name}: its frozen snapshot is intact`);
  }
  // A cancelled coordinated run cannot be resumed under its old id.
  const resumed = resumeProjectsRun(host, created.runId);
  assert.equal(resumed.refused !== null, true, "the resume is REFUSED, not silently restarted");
  assert.match(resumed.refused, /cancelled/);
  assert.equal(cancelled, true);
});
