// @test-group engine
// semantic-warmup-multi-workspace.test.mjs — AC1 of task gap-quay-multi-workspace-warmup-coordinator.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 CANONICALISATION — a manifest of three fixture workspaces is canonicalised: every root is
//      pinned by REALPATH, the name defaults to the root's basename, the model namespace and the
//      requested concurrency come from THAT workspace's own `.quay/config.yml`, and the guaranteed
//      share / ceiling are computed from the two hard caps.
//   A2 REFUSALS — two entries resolving to ONE realpath (a symlink and its target) are REFUSED by
//      name and nothing runs; two different roots with one basename are refused too.
//   A3 INDEPENDENT NOT-EVALUATED ROWS — a missing root, a directory that is not a quay workspace,
//      an unparseable config and an unreadable task store each become their OWN named row while the
//      readable workspaces are still planned (a read failure never reads as 「0 sections」).
//   A4 NO CROSS-ROOT WRITES — a real coordinated run over three fixtures leaves every workspace's
//      files where they belong: its task bodies are untouched, its cache objects carry only ITS
//      task ids, and no other workspace's carriers appear under its root.
//
// The model is a replay seam (`makeCallFn`): no test spawns a launcher. A real call is the task's
// DoD evidence, never a test input.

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
  SEMANTIC_WARMUP_PROJECTS_DIR_REL,
  canonicalizeProjectsManifest,
  createProjectsRun,
  effectiveWorkspaceConcurrency,
  planWarmupProjects,
  readProjectsManifest,
  readProjectsRun,
  warmupProjectsStatus,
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

/** Four eligible contract-shape sections (the drain tests' fixture body — every section is above
 *  the 40-non-whitespace-character extraction floor, so a cold cache is a full miss). */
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

/**
 * A REAL quay-shaped workspace on disk: `.quay/config.yml` (the file whose presence and
 * parseability canonicalisation judges) plus `<root>/tasks/*.md` bodies the fixture reader can
 * parse. `declaration` lets one arm set `loop.semantic_warmup` values the coordinator must honour.
 */
function makeWorkspace(prefix, name, { taskCount = 2, declaration = null, config = "valid" } = {}) {
  const root = makeRoot(prefix);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  if (config === "valid") {
    const lines = ["providers:", "  native:", "    enabled: true", "    tasks_dir: \"./tasks\""];
    if (declaration !== null) {
      lines.push("loop:", "  semantic_warmup:");
      if (declaration.servedModel) lines.push(`    served_model: "${declaration.servedModel}"`);
      if (declaration.maxConcurrency) lines.push(`    max_concurrency: ${declaration.maxConcurrency}`);
    }
    fs.writeFileSync(path.join(root, ".quay", "config.yml"), lines.join("\n") + "\n", "utf8");
  } else if (config === "malformed") {
    fs.writeFileSync(path.join(root, ".quay", "config.yml"), "providers: [\n  - : :\n", "utf8");
  }
  if (taskCount > 0) {
    const tasksDir = path.join(root, "tasks");
    fs.mkdirSync(tasksDir, { recursive: true });
    for (let i = 1; i <= taskCount; i += 1) {
      const id = `${name}-T${i}`;
      const body = contractBody(id);
      fs.writeFileSync(
        path.join(tasksDir, `${id}.md`),
        `---\nid: ${id}\ntitle: fixture task ${id}\nstatus: ready\nlabels:\n  - gap\n---\n${body}`,
        "utf8",
      );
    }
  }
  return root;
}

/** The injected reader: parse `<root>/tasks/*.md`. A workspace with no tasks dir is UNREADABLE (a
 *  named failure), which is how A3 gets its independent not-evaluated row. */
function readFixtureWorkspace(ws) {
  const tasksDir = path.join(ws.realRoot, "tasks");
  if (!fs.existsSync(tasksDir)) return Promise.resolve({ ok: false, tasks: [], provider: null, reason: `no task store at ${tasksDir}` });
  const tasks = [];
  for (const file of fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md"))) {
    const raw = fs.readFileSync(path.join(tasksDir, file), "utf8");
    const parts = raw.split("---");
    const front = parts[1] ?? "";
    const body = parts.slice(2).join("---");
    const id = /^id:\s*(.+)$/m.exec(front)?.[1]?.trim() ?? file.replace(/\.md$/, "");
    const title = /^title:\s*(.+)$/m.exec(front)?.[1]?.trim() ?? id;
    tasks.push({ id, title, status: "ready", labels: ["gap"], body });
  }
  return Promise.resolve({ ok: true, tasks, provider: "native", reason: null });
}

function writeManifest(host, document) {
  const file = path.join(host, "manifest.json");
  fs.writeFileSync(file, JSON.stringify(document, null, 2) + "\n", "utf8");
  return file;
}

async function canonicalize(manifestPath) {
  const read = await readProjectsManifest(manifestPath);
  assert.equal(read.present, true, `manifest present: ${manifestPath}`);
  assert.equal(read.error, null, `manifest readable: ${read.error ?? ""}`);
  return await canonicalizeProjectsManifest(read.document, { manifestPath });
}

// ── A1: three fixture workspaces canonicalised ────────────────────────────────────────────────
test("A1 — a three-workspace manifest is canonicalised with realpath pins, workspace-declared namespace and computed shares", async () => {
  const host = makeRoot("wsmw-host-");
  const a = makeWorkspace("wsmw-a-", "alpha", { declaration: { servedModel: "model-alpha", maxConcurrency: 16 } });
  const b = makeWorkspace("wsmw-b-", "beta", { declaration: { servedModel: "model-beta", maxConcurrency: 2 } });
  const c = makeWorkspace("wsmw-c-", "gamma");
  const manifestPath = writeManifest(host, {
    global_max_concurrency: 16,
    workspace_max_concurrency: 8,
    workspaces: [{ name: "alpha", root: a }, { root: b }, { root: c }],
  });
  const canonical = await canonicalize(manifestPath);

  assert.equal(canonical.refusals.length, 0, `no refusal: ${JSON.stringify(canonical.refusals)}`);
  assert.equal(canonical.notEvaluated.length, 0, `no not-evaluated row: ${JSON.stringify(canonical.notEvaluated)}`);
  assert.equal(canonical.workspaces.length, 3, "all three workspaces are canonical");
  assert.equal(canonical.evaluated, true);

  const [wa, wb, wc] = canonical.workspaces;
  // REALPATH pins (the pin is what a later resume re-verifies).
  for (const [row, root] of [[wa, a], [wb, b], [wc, c]]) {
    assert.equal(row.realRoot, fs.realpathSync(root), `${row.name}: realRoot is the resolved path`);
    assert.equal(row.symlinked, false);
  }
  // The name defaults to the root's basename; an explicit manifest name wins.
  assert.equal(wa.name, "alpha", "an explicit manifest name wins");
  assert.equal(wb.name, `beta`.length > 0 ? path.basename(fs.realpathSync(b)) : "", "a missing name defaults to the root basename");
  assert.equal(wc.name, path.basename(fs.realpathSync(c)));

  // Namespace + requested concurrency come from THAT WORKSPACE's own config.
  assert.equal(wa.servedModel, "model-alpha");
  assert.equal(wa.modelSource, "workspace-config");
  assert.equal(wa.requestedConcurrency, 16);
  assert.equal(wa.concurrencySource, "workspace-config");
  assert.equal(wb.servedModel, "model-beta");
  assert.equal(wb.requestedConcurrency, 2);
  // A workspace that declares neither gets the documented defaults — never a guessed value.
  assert.equal(wc.modelSource, "unassigned");
  assert.equal(wc.concurrencySource, "default");

  // The two hard ceilings: 16 host-wide, 8 per workspace, three active workspaces ⇒ fair share 5.
  assert.equal(canonical.globalMaxConcurrency, 16);
  assert.equal(canonical.workspaceMaxConcurrency, 8);
  assert.equal(wa.ceiling, 8, "a workspace asking for 16 is still capped at the per-workspace ceiling");
  assert.equal(wa.effectiveConcurrency, 5, "the guaranteed share is floor(16/3)");
  assert.equal(wb.ceiling, 2, "a workspace asking for 2 keeps its own (lower) ceiling");
  assert.equal(wb.effectiveConcurrency, 2);
  assert.deepEqual(effectiveWorkspaceConcurrency(16, { globalCap: 16, workspaceCap: 8, activeWorkspaces: 3 }), { ceiling: 8, effective: 5, fairShare: 5 });
});

// ── A2: duplicate realpath / duplicate name are REFUSED ──────────────────────────────────────
test("A2 — duplicate realpath roots (a symlink to a listed root) and duplicate names are refused by name", async () => {
  const host = makeRoot("wsmw-dup-host-");
  const a = makeWorkspace("wsmw-dup-a-", "alpha");
  const linkParent = makeRoot("wsmw-dup-link-");
  const link = path.join(linkParent, "alpha-as-link");
  fs.symlinkSync(a, link);
  const manifestPath = writeManifest(host, { workspaces: [a, link] });
  const canonical = await canonicalize(manifestPath);

  assert.equal(canonical.evaluated, false, "a manifest naming one store twice is not usable");
  assert.equal(canonical.refusals.length, 1);
  assert.equal(canonical.refusals[0].code, "duplicate-realpath");
  assert.deepEqual(canonical.refusals[0].entries, [0, 1], "both entries are named");
  assert.match(canonical.refusals[0].reason, /same real path/);
  assert.match(canonical.reason, /duplicate-realpath/);

  // Two DIFFERENT roots whose default names collide are refused as well: a row name is the
  // operator's handle on a workspace, so two rows must never share one.
  const host2 = makeRoot("wsmw-dup-name-host-");
  const parentX = makeRoot("wsmw-x-");
  const parentY = makeRoot("wsmw-y-");
  const sameName = (parent) => {
    const root = path.join(parent, "same");
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(root, ".quay", "config.yml"), "providers:\n  native:\n    enabled: true\n", "utf8");
    return root;
  };
  const manifestPath2 = writeManifest(host2, { workspaces: [sameName(parentX), sameName(parentY)] });
  const canonical2 = await canonicalize(manifestPath2);
  assert.equal(canonical2.evaluated, false);
  assert.equal(canonical2.refusals.length, 1);
  assert.equal(canonical2.refusals[0].code, "duplicate-name");
  assert.equal(canonical2.refusals[0].entries.length, 2);
});

// ── A3: unreadable / malformed workspaces are INDEPENDENT not-evaluated rows ──────────────────
test("A3 — a missing root, a non-workspace dir, a malformed config and an unreadable task store each get their own named row, and the readable workspaces still proceed", async () => {
  const host = makeRoot("wsmw-ne-host-");
  const good = makeWorkspace("wsmw-ne-good-", "good", { taskCount: 1 });
  const noConfig = makeRoot("wsmw-ne-noconfig-");
  const malformed = makeWorkspace("wsmw-ne-bad-", "bad", { taskCount: 0, config: "malformed" });
  const noStore = makeWorkspace("wsmw-ne-nostore-", "nostore", { taskCount: 0 });
  const missing = path.join(makeRoot("wsmw-ne-missing-"), "does-not-exist");
  const manifestPath = writeManifest(host, { workspaces: [{ name: "good", root: good }, missing, noConfig, malformed, { name: "nostore", root: noStore }] });
  const canonical = await canonicalize(manifestPath);

  assert.equal(canonical.refusals.length, 0, "a broken workspace is NOT a manifest refusal — the others must still run");
  assert.equal(canonical.workspaces.length, 2, "the two dirs with a readable config remain candidates (one of them fails later, at the task-store read)");
  assert.equal(canonical.evaluated, true, "a manifest with readable workspaces is usable");

  const codes = canonical.notEvaluated.map((row) => row.code).sort();
  assert.deepEqual(codes, ["invalid-workspace-config", "no-workspace-config", "unreadable-root"].sort(), `distinct named causes: ${JSON.stringify(canonical.notEvaluated)}`);
  const byCode = (code) => canonical.notEvaluated.find((row) => row.code === code);
  assert.match(byCode("unreadable-root").reason, /does not resolve/, "a root that does not exist names the resolution failure");
  assert.match(byCode("no-workspace-config").reason, /not a quay workspace/);
  assert.ok(byCode("invalid-workspace-config"), "an unparseable config is its own cause, never conflated with 「missing」");

  // The TASK-STORE failure is a PLANNING reading (it needs the Provider ABI): the injected reader
  // fails for the tasks-dir-less workspace only, and the plan keeps the other rows intact.
  const plan = await planWarmupProjects({ hostRoot: host, manifest: canonical, readWorkspace: readFixtureWorkspace });
  const goodRow = plan.workspaces.find((row) => row.name === "good");
  assert.equal(goodRow.evaluated, true, "the readable workspace is planned");
  assert.equal(goodRow.counts.eligible, 4, "1 task × 4 eligible sections on a cold cache");
  assert.equal(goodRow.cache.coverage, 0, "a cold cache is a measured 0% coverage, not null");
  const unreadable = plan.notEvaluated.filter((row) => row.code === "unreadable-task-store");
  assert.equal(unreadable.length, 1, `one independent unreadable-task-store row: ${JSON.stringify(plan.notEvaluated)}`);
  assert.equal(unreadable[0].name, "nostore");
  assert.match(unreadable[0].reason, /no task store/);
  assert.equal(plan.evaluated, true);
  assert.equal(plan.writes, 0, "plan declares zero writes");
  assert.equal(plan.modelCalls, 0, "plan declares zero model calls");
  // ⛔ A plan writes NO carrier: the host run directory must not exist after a plan.
  assert.equal(fs.existsSync(path.join(host, SEMANTIC_WARMUP_PROJECTS_DIR_REL)), false, "plan created no run carrier");
});

// ── A4: a coordinated run writes only inside each workspace ──────────────────────────────────
const SECTION_ID_RE = /=== SECTION id=(\S+) task=(\S+) /g;
function requestedSections(prompt) {
  return [...String(prompt).matchAll(SECTION_ID_RE)].map((m) => ({ identity: m[1], taskId: m[2] }));
}
function answerFor(identities) {
  return JSON.stringify({
    items: identities.map((id) => ({ id, summary: `a reading of ${id}`, claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" })),
  });
}

test("A4 — a coordinated run leaves each workspace's task bodies untouched and its cache holding only its own task ids", async () => {
  const host = makeRoot("wsmw-run-host-");
  const roots = {
    alpha: makeWorkspace("wsmw-run-a-", "alpha", { taskCount: 2 }),
    beta: makeWorkspace("wsmw-run-b-", "beta", { taskCount: 2 }),
    gamma: makeWorkspace("wsmw-run-c-", "gamma", { taskCount: 2 }),
  };
  const manifestPath = writeManifest(host, {
    global_max_concurrency: 16,
    workspace_max_concurrency: 8,
    batch_size: 2,
    workspaces: [roots.alpha, roots.beta, roots.gamma].map((root, index) => ({ name: ["alpha", "beta", "gamma"][index], root })),
  });
  const canonical = await canonicalize(manifestPath);
  assert.equal(canonical.workspaces.length, 3);
  assert.deepEqual(canonical.workspaces.map((ws) => ws.name), ["alpha", "beta", "gamma"], "the manifest names are the row handles");
  const created = createProjectsRun({ hostRoot: host, manifest: canonical, manifestPath });

  // Snapshot every task body BEFORE the run: the coordinator must not rewrite a task file.
  const bodiesBefore = new Map();
  for (const [name, root] of Object.entries(roots)) {
    for (const file of fs.readdirSync(path.join(root, "tasks"))) {
      bodiesBefore.set(`${name}/${file}`, fs.readFileSync(path.join(root, "tasks", file), "utf8"));
    }
  }

  const calls = [];
  const outcome = await runWarmupCoordinator(host, created.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: (ws) => ({ role: "meta-driver", model: `model-${ws.name}`, launcher: "fake-launcher", error: null }),
    makeCallFn: (ws) => async (prompt) => {
      const sections = requestedSections(prompt);
      calls.push({ workspace: ws.name, identities: sections.map((s) => s.identity) });
      return { ok: true, body: answerFor(sections.map((s) => s.identity)), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
    },
    pollIntervalMs: 20,
  });

  assert.equal(outcome.evaluated, true);
  assert.deepEqual(outcome.workspaces.map((w) => w.coverageComplete), [true, true, true], `every workspace drained: ${JSON.stringify(outcome.workspaces)}`);
  assert.equal(outcome.state, "completed", `host verdict: ${outcome.summary}`);

  // Task bodies are byte-identical after the run (the coordinator never writes a task file).
  for (const [name, root] of Object.entries(roots)) {
    for (const file of fs.readdirSync(path.join(root, "tasks"))) {
      assert.equal(fs.readFileSync(path.join(root, "tasks", file), "utf8"), bodiesBefore.get(`${name}/${file}`), `${name}/${file} unchanged`);
    }
  }

  // Each workspace's cache holds ONLY its own task ids — the direct reading for 「no cross-root
  // cache writes」. A foreign task id appearing under a root would name a write that crossed roots.
  const allIds = Object.fromEntries(Object.entries(roots).map(([name, root]) => [name, `alpha-T1 alpha-T2 beta-T1 beta-T2 gamma-T1 gamma-T2`.split(" ").filter((id) => id.startsWith(name))]));
  for (const [name, root] of Object.entries(roots)) {
    const objectsDir = path.join(root, ".quay", "semantic-cache", "objects");
    const objects = fs.readdirSync(objectsDir).filter((f) => f.endsWith(".json"));
    assert.equal(objects.length > 0, true, `${name}: the workspace's own cache holds objects`);
    const taskIds = new Set(objects.map((file) => JSON.parse(fs.readFileSync(path.join(objectsDir, file), "utf8")).taskId));
    for (const taskId of taskIds) {
      assert.equal(allIds[name].includes(taskId), true, `${name}: cache object task id ${taskId} belongs to this workspace`);
    }
    // No other workspace's warmup carrier may exist under this root.
    const warmupRoot = path.join(root, ".quay", "semantic-cache", "warmup");
    const runDirs = fs.existsSync(warmupRoot) ? fs.readdirSync(warmupRoot) : [];
    assert.equal(runDirs.length, 1, `${name}: exactly one workspace-local warmup run`);
    const hostRun = readProjectsRun(host, created.runId).run;
    assert.equal(hostRun.workspaces.find((w) => w.name === name).warmupRunId, runDirs[0], `${name}: the host manifest names ITS OWN run id`);
  }

  // The host-level carrier holds the cross-workspace readings (and no section progress).
  const hostRun = readProjectsRun(host, created.runId).run;
  assert.equal(hostRun.workspaces.length, 3);
  assert.equal(hostRun.workspaces.every((w) => w.remainingEligible === 0), true, `post-run eligible counts are measured and zero: ${JSON.stringify(hostRun.workspaces.map((w) => w.remainingEligible))}`);
  const status = warmupProjectsStatus(host, created.runId).document;
  assert.equal(status.complete, true, `verdict: ${JSON.stringify(status.verdict)}`);
  assert.deepEqual(status.verdict.complete.sort(), ["alpha", "beta", "gamma"]);
  assert.match(status.coordinatorSummary ?? "", /complete=\[alpha, beta, gamma\]/);
});
