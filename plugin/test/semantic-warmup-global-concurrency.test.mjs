// @test-group engine
// semantic-warmup-global-concurrency.test.mjs — AC2 of task gap-quay-multi-workspace-warmup-coordinator.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   B1 THE SHARED BUDGET — the slot scheduler never grants more than the host-wide cap 16, never
//      more than 8 to one workspace, admits the workspace with the FEWEST in-flight calls next
//      (which is what makes an idle workspace's share lendable), admits a starved workspace at the
//      very next freed slot (its wait is bounded by ONE completion), and a double release frees
//      nobody else's slot.
//   B2 THE SAME BUDGET UNDER REAL (DELAYED) CALLS — a coordinated run over three workspaces with
//      24 calls of demand never has more than 16 model calls in flight host-wide and never more
//      than 8 for one workspace, measured by an INDEPENDENT counter inside the fake calls (not by
//      the scheduler's own bookkeeping) — the two readings must agree.
//   B3 LENDING — with two coordinated workspaces idle and one demanding more than its fair share
//      (floor(16/3) = 5), the busy workspace reaches its own ceiling of 8: the unused global slots
//      are LENT, and the per-workspace cap of 8 still holds.
//
// Why the readings are ORDER-based (and reproducible): the scheduler reads no clock, so 「who was
// admitted next」 is a property of the queue, not of machine speed. The only timing-dependent arm
// (B2) asserts the CAPS (upper bounds) plus a deliberately loose lower bound that proves contention
// actually happened.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const SLOT_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "semantic-warmup-global-slot.ts");
const COORDINATOR_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "semantic-warmup-coordinator.ts");

const { canonicalizeProjectsManifest, createProjectsRun, readProjectsManifest, readProjectsRun } = await import(pathToFileURL(WARMUP_MODULE).href);
const { createGlobalSlotScheduler } = await import(pathToFileURL(SLOT_MODULE).href);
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
function makeWorkspace(prefix, name, taskCount) {
  const root = makeRoot(prefix);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", "    tasks_dir: \"./tasks\"", "loop:", "  semantic_warmup:", "    max_concurrency: 8"].join("\n") + "\n",
    "utf8",
  );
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

/** A fake model call that measures concurrency from INSIDE the call: the independent reading the
 *  scheduler's own bookkeeping is checked against. */
function concurrencyProbe(delayMs) {
  const probe = { active: 0, max: 0, perWorkspaceActive: {}, perWorkspaceMax: {}, calls: 0 };
  const callFor = (name) => async (prompt) => {
    const ids = requestedSections(prompt);
    probe.calls += 1;
    probe.active += 1;
    probe.max = Math.max(probe.max, probe.active);
    probe.perWorkspaceActive[name] = (probe.perWorkspaceActive[name] ?? 0) + 1;
    probe.perWorkspaceMax[name] = Math.max(probe.perWorkspaceMax[name] ?? 0, probe.perWorkspaceActive[name]);
    try {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    } finally {
      probe.active -= 1;
      probe.perWorkspaceActive[name] -= 1;
    }
    return { ok: true, body: answerFor(ids), reason: null, status: 0, usage: { turns: 1, durationMs: delayMs, costUsd: 0.0001 } };
  };
  return { probe, callFor };
}

// ── B1: the shared budget and the admission rule (deterministic, order-based) ─────────────────
test("B1 — the scheduler caps at 16 host-wide and 8 per workspace, lends idle slots and admits a starved workspace at the next freed slot", async () => {
  const scheduler = createGlobalSlotScheduler({ globalCap: 16, workspaceCap: 8 });

  // Three workspaces each want 20 slots, asked ROUND-ROBIN (the shape a set of concurrent drains
  // produces): only 16 can exist at once, and no workspace may hold 9.
  const leases = { a: [], b: [], c: [] };
  const pending = [];
  for (let i = 0; i < 20; i += 1) {
    for (const name of ["a", "b", "c"]) {
      pending.push(scheduler.acquire(name).then((lease) => { leases[name].push(lease); return lease; }));
    }
  }
  // Let the scheduler admit everything it can, then read the ceilings (no clock involved).
  await new Promise((resolve) => setImmediate(resolve));
  const saturated = scheduler.readings();
  assert.equal(saturated.inFlight, 16, "exactly the host-wide cap is in flight");
  assert.equal(saturated.peak, 16, "the peak reading equals the cap it reached");
  assert.equal(saturated.waiting, 60 - 16, "the rest are waiting");
  for (const name of ["a", "b", "c"]) {
    assert.ok(saturated.perWorkspace[name].inFlight <= 8, `${name}: in-flight never exceeds the per-workspace cap (got ${saturated.perWorkspace[name].inFlight})`);
    assert.ok(saturated.perWorkspace[name].inFlight > 0, `${name}: every workspace got at least one slot`);
    assert.equal(saturated.perWorkspace[name].peak, saturated.perWorkspace[name].inFlight);
  }
  assert.equal(saturated.perWorkspace.a.inFlight + saturated.perWorkspace.b.inFlight + saturated.perWorkspace.c.inFlight, 16, "the three shares sum to the global cap");

  // LENDING + FAIRNESS: a FOURTH workspace asks while the host is saturated. It holds 0 in flight,
  // so it must be admitted at the very next freed slot — ahead of the others' 44 queued requests.
  let starved = null;
  const starvedPromise = scheduler.acquire("starved").then((lease) => { starved = lease; return lease; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scheduler.readings().waiting > 0, true, "the starved workspace is waiting");
  const richest = ["a", "b", "c"].reduce((best, name) => (saturated.perWorkspace[name].inFlight > saturated.perWorkspace[best].inFlight ? name : best), "a");
  leases[richest][0].release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.notEqual(starved, null, "the starved workspace was admitted at the next freed slot");
  assert.equal(scheduler.readings().perWorkspace.starved.inFlight, 1);
  assert.equal(scheduler.readings().perWorkspace.starved.maxWaitAdmissions, 0, "it waited through ZERO other admissions — its wait was bounded by one completion");
  assert.ok(scheduler.readings().maxWaitAdmissions < 16, `no request waited more than the cap in admissions (got ${scheduler.readings().maxWaitAdmissions})`);

  // A DOUBLE RELEASE frees nobody else's slot: with 44 requests still waiting, a genuine second
  // free slot WOULD admit one more — so the admission delta is the discriminating reading.
  const before = scheduler.readings();
  starved.release();
  starved.release();
  const after = scheduler.readings();
  assert.equal(after.doubleReleases, 1, "the second release is counted as a double release");
  assert.equal(after.admissions - before.admissions, 1, "exactly ONE admission came from the one real release");
  assert.equal(after.inFlight, 16, "the freed slot went to the next waiter (the host stayed full)");
  assert.ok(after.inFlight <= 16);

  // Drain every remaining lease so the queue settles (the scheduler owns no timers or handles — a
  // settled queue is simply one whose waiters have all been admitted and released).
  for (let guard = 0; guard < 200 && scheduler.readings().waiting > 0; guard += 1) {
    for (const name of ["a", "b", "c"]) {
      for (const lease of leases[name].splice(0)) lease.release();
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(scheduler.readings().waiting, 0, "every queued request was eventually admitted");
});

// ── B2: the same budget under real (delayed) calls ───────────────────────────────────────────
test("B2 — a coordinated run over three workspaces keeps at most 16 calls in flight host-wide and at most 8 per workspace, read independently inside the calls", async () => {
  const host = makeRoot("wsmw-gc-host-");
  const roots = {
    alpha: makeWorkspace("wsmw-gc-a-", "alpha", 4),
    beta: makeWorkspace("wsmw-gc-b-", "beta", 4),
    gamma: makeWorkspace("wsmw-gc-c-", "gamma", 4),
  };
  // 4 tasks × 4 sections = 16 eligible sections per workspace; batch 2 ⇒ 8 concurrent batches per
  // workspace ⇒ 24 calls of demand against a cap of 16.
  const created = await prepareRun(host, Object.entries(roots).map(([name, root]) => ({ name, root })), { batchSize: 2 });
  const { probe, callFor } = concurrencyProbe(40);
  const outcome = await runWarmupCoordinator(host, created.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: (ws) => ({ role: "meta-driver", model: `model-${ws.name}`, launcher: "fake-launcher", error: null }),
    makeCallFn: (ws) => callFor(ws.name),
    pollIntervalMs: 20,
  });

  assert.equal(outcome.evaluated, true);
  assert.deepEqual(outcome.workspaces.map((w) => w.coverageComplete), [true, true, true], JSON.stringify(outcome.workspaces));
  assert.equal(probe.calls, 24, "every workspace drained (8 batch calls each)");

  // THE CAPS — the independent in-call reading.
  assert.ok(probe.max <= 16, `host-wide in-flight never exceeded 16 (observed ${probe.max})`);
  for (const name of ["alpha", "beta", "gamma"]) {
    assert.ok(probe.perWorkspaceMax[name] <= 8, `${name}: in-flight never exceeded 8 (observed ${probe.perWorkspaceMax[name]})`);
  }
  assert.ok(probe.max >= 12, `contention really happened (observed host peak ${probe.max})`);

  // The scheduler's own reading agrees with the independent one (same cap, never above it).
  const hostRun = readProjectsRun(host, created.runId).run;
  assert.ok(hostRun.readings.peakGlobalInFlight <= 16, `recorded host peak <= 16 (got ${hostRun.readings.peakGlobalInFlight})`);
  assert.ok(hostRun.readings.peakGlobalInFlight >= probe.max - 1, `recorded peak tracks the observed peak (recorded ${hostRun.readings.peakGlobalInFlight}, observed ${probe.max})`);
  for (const name of ["alpha", "beta", "gamma"]) {
    assert.ok((hostRun.readings.peakPerWorkspace[name] ?? 0) <= 8, `${name}: recorded per-workspace peak <= 8`);
  }
  assert.ok(hostRun.readings.maxWaitAdmissions < 16, `the longest wait is bounded (${hostRun.readings.maxWaitAdmissions} admissions)`);
});

// ── B3: lending — idle workspaces' slots go to the busy one, up to its own ceiling ────────────
test("B3 — with two coordinated workspaces idle, the busy workspace reaches its own ceiling of 8 instead of being pinned to its fair share of 5", async () => {
  const host = makeRoot("wsmw-lend-host-");
  const roots = {
    busy: makeWorkspace("wsmw-lend-busy-", "busy", 4),
    idle1: makeWorkspace("wsmw-lend-idle1-", "idle1", 2),
    idle2: makeWorkspace("wsmw-lend-idle2-", "idle2", 2),
  };
  // First: drain the two future-idle workspaces so their caches are warm (0 eligible sections).
  const warm = await prepareRun(host, [{ name: "idle1", root: roots.idle1 }, { name: "idle2", root: roots.idle2 }], { batchSize: 2 });
  const { callFor: warmCallFor } = concurrencyProbe(1);
  const warmOutcome = await runWarmupCoordinator(host, warm.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: (ws) => ({ role: "meta-driver", model: `model-${ws.name}`, launcher: "fake-launcher", error: null }),
    makeCallFn: (ws) => warmCallFor(ws.name),
    pollIntervalMs: 20,
  });
  assert.deepEqual(warmOutcome.workspaces.map((w) => w.coverageComplete), [true, true], "the two workspaces are drained first");

  // Then: the coordinated run has three workspaces, only one of which has work.
  const created = await prepareRun(host, [{ name: "busy", root: roots.busy }, { name: "idle1", root: roots.idle1 }, { name: "idle2", root: roots.idle2 }], { batchSize: 2 });
  // The fair share of a 3-workspace set is floor(16/3) = 5 — the reading the busy workspace must beat.
  const fairShare = Math.floor(16 / 3);
  const { probe, callFor } = concurrencyProbe(40);
  const outcome = await runWarmupCoordinator(host, created.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: (ws) => ({ role: "meta-driver", model: `model-${ws.name}`, launcher: "fake-launcher", error: null }),
    makeCallFn: (ws) => callFor(ws.name),
    pollIntervalMs: 20,
  });

  assert.equal(outcome.evaluated, true);
  const hostRun = readProjectsRun(host, created.runId).run;
  assert.equal(probe.calls, 8, "only the busy workspace calls the model (8 batches of 2)");
  assert.equal(probe.perWorkspaceMax.idle1 ?? 0, 0, "an idle workspace spends no call");
  assert.equal(probe.perWorkspaceMax.idle2 ?? 0, 0);
  assert.equal(hostRun.readings.peakPerWorkspace.busy, 8, `the busy workspace reached its own ceiling of 8 (got ${hostRun.readings.peakPerWorkspace.busy})`);
  assert.ok(hostRun.readings.peakPerWorkspace.busy > fairShare, `lending beats the fair share of ${fairShare}`);
  assert.equal(hostRun.readings.peakGlobalInFlight, 8, "one workspace cannot exceed its own ceiling even though 8 global slots were free");
  assert.deepEqual(outcome.workspaces.map((w) => w.coverageComplete), [true, true, true], "idle workspaces are complete with 0 eligible sections (never 「unmeasured」)");
  assert.ok(outcome.workspaces.every((w) => w.remainingEligible === 0), "each workspace's post-run eligible count is MEASURED as 0");
});
