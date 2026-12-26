// @test-group engine
// quay-report-latest-complete-only.test.mjs — AC2 and AC5 of task
// gap-quay-partial-report-during-warmup, and AC-1004 of task
// gap-goal920-latest-promotion-model-citation-gate.
//
// AC2 (test 1): the formal `latest.json` pointer is moved by ONE thing only — a complete formal
// report run whose citation validation passed. Six preview states are built over real warmup
// carriers and every one of them leaves latest untouched:
//    queued    — the drain has started no attempt (journal attempt ledger empty)
//    running   — a live drain, partial coverage
//    partial   — a paused drain, partial coverage
//    complete  — the frozen eligible set is fully extracted (still NOT the formal report)
//    failed    — the drain reached its failed terminal
//    cancelled — the drain was cancelled
// Then a formal run that FAILS at verification moves nothing, and a complete formal run (Claude
// map/reduce through the injected seam + citation validation) is the one that advances latest.
//
// AC5 (test 2): a REAL coordinated warmup over two workspaces — one drained to completion, one left
// incomplete — exposes a readable provisional preview for the incomplete workspace, keeps BOTH
// workspaces' formal latest unchanged, and publishes a formal latest only for the workspace whose
// complete snapshot then goes through model synthesis + citation validation.
//
// ── AC-1004 (tests 3 and 4): WHO MAY MOVE `latest` AT ALL ────────────────────────────────────
// The write phase no longer repoints `latest.json` unconditionally: `assessLatestEligibility` reads
// the PERSISTED report and refuses a deterministic one (`modelSynthesis.modelCalls:0`) or one with
// no cited item. The two named arms below are the readings AC-1004 asks for by name:
//   deterministic-zero-model-cannot-move-latest — a model run installs the pointer, then a
//     deterministic run over the same store writes its report and leaves `latest.json` BYTE-IDENTICAL;
//   unvalidated-empty-report-cannot-move-latest — an empty store (zero eligible section) with a
//     `model` plan still records zero launcher calls and no item, so it cannot move the pointer
//     either — and a TAMPERED citation on an otherwise compliant report is refused by the gate
//     itself, with the offending item named (「unvalidated」 is read by the gate, not merely by the
//     runner that would have thrown earlier).
//
// ── WHY THE POSITIVE ARMS RUN THE PRODUCTION ADAPTER WITH A REPLAYED HOST ────────────────────
// `modelSynthesis.modelCalls` is incremented only by the adapter's own ledger, so a `call:`-injected
// seam records `modelCalls:0` — and a zero-call report is (correctly) never the formal latest. The
// positive arms therefore use `plugin/test/helpers/report-model-replay.mjs`, which runs the real
// adapter with its host process replayed. ⛔ No test spawns a model.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir, makeTmpWorkspace } from "./helpers/tmp-workspace.mjs";
import { QUAY_NATIVE_CLI } from "../../packages/quay/test/helpers/cli-entry.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { createStore } = await import(mod("packages/quay-native/src/store.ts"));
const {
  cancelWarmupRun,
  canonicalizeProjectsManifest,
  createProjectsRun,
  createWarmupRun,
  mutateWarmupRun,
  pauseWarmupRun,
  readProjectsManifest,
  readProjectsRun,
  runWarmupDrain,
} = await import(mod("packages/quay/src/cli/semantic-warmup.ts"));
const { runWarmupCoordinator } = await import(pathToFileURL(path.join(REPO_ROOT, "plugin", "scripts", "semantic-warmup-coordinator.ts")).href);
const {
  CANONICALIZATION_VERSION,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_PROMPT_SCHEMA,
} = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { MODEL_NAMESPACE_UNASSIGNED } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { executeReportRun, prepareReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { buildReportPreview, resolvePreviewWorkspace } = await import(mod("packages/quay/src/report/report-preview.ts"));
const { readReport, assessLatestEligibility } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { latestFilePath } = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { readLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const { MODEL_SYNTHESIS, REPLAY_SERVED_MODEL, replayExecuteOptions } = await import("./helpers/report-model-replay.mjs");

const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");
const created = [];
after(() => {
  for (const dir of created) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* already gone */
    }
  }
});

function makeWorkspace(prefix) {
  const { workspaceRoot, tasksDir } = makeTmpWorkspace(prefix, { nativeBin: QUAY_NATIVE_CLI, nativeProviderDir });
  execFileSync("git", ["init", "-q"], { cwd: workspaceRoot });
  fs.writeFileSync(path.join(workspaceRoot, "README.md"), "report preview latest fixture\n");
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "add", "."], { cwd: workspaceRoot });
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "commit", "-q", "-m", "fixture"], { cwd: workspaceRoot });
  created.push(workspaceRoot, tasksDir);
  return { workspaceRoot, tasksDir };
}

const long = (label) =>
  `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

function contractBody(tag) {
  return [
    "## Proposal",
    long(`${tag} proposal`),
    "",
    "## Contract",
    long(`${tag} contract`),
    "",
    "## Acceptance Criteria",
    `- [ ] ${long(`${tag} ac`)}`,
    "",
    "## Definition of Done",
    long(`${tag} dod`),
    "",
  ].join("\n");
}

function taskLikesFromStore(tasksDir) {
  return createStore(tasksDir).list().map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    labels: t.labels,
    depends_on: t.depends_on,
    body: t.body,
  }));
}

function namespace() {
  return {
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
}

const SECTION_RE = /=== SECTION id=(\S+) task=(\S+) slot=(\S+) /g;
function requestedIds(prompt) {
  return [...String(prompt).matchAll(SECTION_RE)].map((m) => m[1]);
}
function answerFor(ids) {
  return JSON.stringify({
    items: ids.map((id) => ({
      id,
      summary: `a reading of ${id}`,
      claims: [`claim about ${id}`],
      entities: [],
      openQuestions: [],
      version: "quay-task-semantic-extract/v1",
    })),
  });
}

/** The model seam for a formal report run: every map claim cites one of its units, every reduce
 *  claim cites one of its inputs (the only two shapes the executor accepts). */
function reportCallSeam() {
  return async (request) => {
    if (request.kind === "map") {
      return {
        claims: request.units.slice(0, 2).map((u, i) => ({ text: `map claim ${i} over ${u.unitId}`, unitId: u.unitId })),
        usage: { actualTokens: 10 },
        servedModel: "replay-model",
        invocations: 1,
      };
    }
    return {
      claims: request.claims.slice(0, 2).map((c, i) => ({ text: `reduced claim ${i}`, claimId: c.claimId })),
      usage: { actualTokens: 5 },
      servedModel: "replay-model",
      invocations: 1,
    };
  };
}

async function drainAll(workspaceRoot, runId) {
  return runWarmupDrain(workspaceRoot, runId, {
    callFn: async (prompt) => {
      const ids = requestedIds(prompt);
      return { ok: true, body: answerFor(ids), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
    },
  });
}

function latestFingerprint(root) {
  const file = latestFilePath(root);
  if (!fs.existsSync(file)) return { state: "absent", bytes: null };
  return { state: "ok", bytes: fs.readFileSync(file, "utf8") };
}

test("AC2: queued/running/partial/complete/failed/cancelled previews cannot move latest; only a complete validated formal run can", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rep-prev-latest-");
  const store = createStore(tasksDir);
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: contractBody("a") }, { commit: false });
  const tasks = taskLikesFromStore(tasksDir);

  assert.equal(latestFingerprint(workspaceRoot).state, "absent", "no formal report exists yet");

  // ── queued: a frozen run no attempt has touched ──────────────────────────────────────────
  const queued = createWarmupRun({ root: workspaceRoot, tasks, runId: "wsw-state-queued", batchSize: 2, maxConcurrency: 1 });
  const queuedPreview = buildReportPreview({ root: workspaceRoot, warmupRunId: queued.runId });
  assert.equal(queuedPreview.preview?.state, "queued", `a never-attempted drain reads queued (got ${queuedPreview.preview?.state})`);
  assert.equal(queuedPreview.preview?.coverage.covered, 0);
  assert.equal(queuedPreview.preview?.complete, false);
  assert.equal(latestFingerprint(workspaceRoot).state, "absent", "a queued preview does not publish a report");

  // ── running: a live drain with partial coverage ─────────────────────────────────────────
  const running = createWarmupRun({ root: workspaceRoot, tasks, runId: "wsw-state-running", batchSize: 1, maxConcurrency: 1, maxAttempts: 1 });
  let calls = 0;
  await runWarmupDrain(workspaceRoot, running.runId, {
    maxRounds: 1,
    callFn: async (prompt) => {
      calls += 1;
      if (calls === 1) return { ok: true, body: answerFor(requestedIds(prompt)), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
      return { ok: false, body: null, reason: "injected", status: 1, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
    },
  });
  const runningPreview = buildReportPreview({ root: workspaceRoot, warmupRunId: running.runId });
  assert.equal(runningPreview.preview?.state, "running", `a live partial drain reads running (got ${runningPreview.preview?.state})`);
  assert.ok(runningPreview.preview.coverage.covered >= 1);
  assert.equal(runningPreview.preview.complete, false);
  assert.equal(latestFingerprint(workspaceRoot).state, "absent", "a running preview does not publish a report");

  // ── partial: the same run paused ────────────────────────────────────────────────────────
  const paused = pauseWarmupRun(workspaceRoot, running.runId);
  assert.equal(paused.changed, true, `the warmup paused: ${paused.refused ?? paused.error ?? ""}`);
  const partialPreview = buildReportPreview({ root: workspaceRoot, warmupRunId: running.runId });
  assert.equal(partialPreview.preview?.state, "partial", `a paused partial drain reads partial (got ${partialPreview.preview?.state})`);
  assert.equal(partialPreview.preview.complete, false);
  assert.equal(latestFingerprint(workspaceRoot).state, "absent", "a partial preview does not publish a report");

  // ── failed / cancelled: the drain's own terminals ───────────────────────────────────────
  const failed = createWarmupRun({ root: workspaceRoot, tasks, runId: "wsw-state-failed" });
  mutateWarmupRun(workspaceRoot, failed.runId, (r) => {
    r.state = "failed";
    r.terminalReason = "injected terminal";
  });
  const failedPreview = buildReportPreview({ root: workspaceRoot, warmupRunId: failed.runId });
  assert.equal(failedPreview.preview?.state, "failed", `a failed drain reads failed (got ${failedPreview.preview?.state})`);

  const cancelled = createWarmupRun({ root: workspaceRoot, tasks, runId: "wsw-state-cancelled" });
  const cancelResult = cancelWarmupRun(workspaceRoot, cancelled.runId, { reason: "fixture cancel" });
  assert.equal(cancelResult.changed, true, `the warmup cancelled: ${cancelResult.refused ?? cancelResult.error ?? ""}`);
  const cancelledPreview = buildReportPreview({ root: workspaceRoot, warmupRunId: cancelled.runId });
  assert.equal(cancelledPreview.preview?.state, "cancelled", `a cancelled drain reads cancelled (got ${cancelledPreview.preview?.state})`);

  assert.equal(latestFingerprint(workspaceRoot).state, "absent", "failed/cancelled previews do not publish a report");

  // ── complete: every frozen eligible section extracted — STILL not a formal publication ──
  const complete = createWarmupRun({ root: workspaceRoot, tasks, runId: "wsw-state-complete", batchSize: 2, maxConcurrency: 2 });
  const drained = await drainAll(workspaceRoot, complete.runId);
  assert.equal(drained.state, "completed", `the complete drain finished: ${JSON.stringify(drained.terminalReason ?? drained.reason)}`);
  const completePreview = buildReportPreview({ root: workspaceRoot, warmupRunId: complete.runId });
  const cp = completePreview.preview;
  assert.ok(cp);
  assert.equal(cp.state, "complete", `a fully extracted snapshot reads complete (got ${cp.state})`);
  assert.equal(cp.complete, true, `coverage ${cp.coverage.covered}/${cp.coverage.eligible}`);
  assert.equal(cp.coverage.covered, cp.coverage.eligible);
  assert.deepEqual(cp.omissions, [], "no section is omitted");
  assert.equal(cp.provisional, true, "even a fully covered preview is provisional");
  assert.equal(cp.formalPublication.coverageComplete, true);
  assert.equal(cp.formalPublication.requiresModelSynthesis, true);
  assert.ok(
    cp.formalPublication.requiredBeforeLatest.some((r) => /model/i.test(r)),
    `a complete preview still names model synthesis as missing: ${JSON.stringify(cp.formalPublication.requiredBeforeLatest)}`,
  );
  assert.equal(latestFingerprint(workspaceRoot).state, "absent", "a COMPLETE preview still does not publish a report");

  // The warmup's own extraction contract is the namespace the report must be built under for its
  // scan to RESOLVE the drain's objects (a key computed under another namespace is a guaranteed
  // miss). It is read from the preview, not guessed.
  const warmupNamespace = { ...cp.contract };

  // ── a formal run that FAILS verification moves nothing ─────────────────────────────────
  const failingRunId = "rep-20260301T000000Z-verifyfail";
  prepareReportRun({
    root: workspaceRoot,
    tasks,
    provider: "native",
    namespace: warmupNamespace,
    execution: "inline",
    runId: failingRunId,
    synthesis: { source: "model", role: "meta-driver", limits: null },
  });
  const failedFormal = await executeReportRun({ root: workspaceRoot, runId: failingRunId, call: reportCallSeam(), failAt: "verify" });
  assert.equal(failedFormal.run.phase, "failed");
  assert.equal(latestFingerprint(workspaceRoot).state, "absent", "a formal run that failed verification publishes nothing");

  // ── the complete, validated formal run IS the pointer's mover ──────────────────────────
  // It runs the PRODUCTION adapter with a replayed host: `modelCalls` must be > 0 for the promotion
  // gate (AC-1004) to accept it, and only the adapter's own ledger increments that counter.
  const formalRunId = "rep-20260301T000001Z-formal";
  prepareReportRun({
    root: workspaceRoot,
    tasks,
    provider: "native",
    namespace: warmupNamespace,
    execution: "inline",
    runId: formalRunId,
    synthesis: MODEL_SYNTHESIS,
  });
  const formal = await executeReportRun({ root: workspaceRoot, runId: formalRunId, ...replayExecuteOptions() });
  assert.equal(formal.run.phase, "succeeded", `the formal run succeeded: ${formal.error ?? ""}`);
  assert.equal(formal.report?.modelSynthesis.source, "model", "the formal report records actual Claude synthesis");
  assert.equal(formal.report?.modelSynthesis.servedModel, REPLAY_SERVED_MODEL, "the model the launcher reported serving is recorded from the seam");
  assert.ok((formal.report?.modelSynthesis.planCalls ?? 0) > 0, "the formal run planned real map/reduce calls");
  assert.equal(formal.run.latestPromotion?.moved, true, `a model run holds the formal pointer: ${JSON.stringify(formal.run.latestPromotion?.reasons)}`);
  assert.equal(formal.report?.coverage.miss, 0, "the formal report covers every section");
  const pointer = readLatest(workspaceRoot);
  assert.equal(pointer.state, "ok");
  assert.equal(pointer.pointer?.runId, formalRunId, "the complete validated formal run is what moved latest");
  assert.equal(pointer.pointer?.reportId, formal.report?.reportId);

  // A LATER preview over the same complete snapshot still cannot move it.
  const afterFormal = buildReportPreview({ root: workspaceRoot, warmupRunId: complete.runId });
  assert.equal(afterFormal.evaluated, true);
  assert.equal(readLatest(workspaceRoot).pointer?.runId, formalRunId, "a preview never re-points latest");
});

// ── AC5: a real multi-workspace warmup, one incomplete and one completed ─────────────────────
function writeManifest(host, document) {
  const file = path.join(host, "manifest.json");
  fs.writeFileSync(file, JSON.stringify(document, null, 2) + "\n", "utf8");
  return file;
}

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

test("AC5: a real two-workspace warmup previews the incomplete project and publishes latest only for the completed one", async () => {
  const host = makeTmpDir("rep-prev-ac5-host-");
  const alpha = makeWorkspace("rep-prev-ac5-alpha-");
  const beta = makeWorkspace("rep-prev-ac5-beta-");
  // The coordinated reader (`readFixtureWorkspace`) reads `<root>/tasks`, the layout a real quay
  // workspace uses; `makeTmpWorkspace` puts the store elsewhere, so each fixture gets its own.
  const alphaTasksDir = path.join(alpha.workspaceRoot, "tasks");
  const betaTasksDir = path.join(beta.workspaceRoot, "tasks");
  fs.mkdirSync(alphaTasksDir, { recursive: true });
  fs.mkdirSync(betaTasksDir, { recursive: true });
  const alphaStore = createStore(alphaTasksDir);
  const betaStore = createStore(betaTasksDir);
  alphaStore.write("alpha-T1", { title: "Alpha task", status: "ready", labels: ["gap"], body: contractBody("alpha") }, { commit: false });
  betaStore.write("beta-T1", { title: "Beta task", status: "ready", labels: ["gap"], body: contractBody("beta") }, { commit: false });

  const manifestPath = writeManifest(host, {
    global_max_concurrency: 4,
    workspace_max_concurrency: 2,
    batch_size: 2,
    workspaces: [
      { name: "alpha", root: alpha.workspaceRoot },
      { name: "beta", root: beta.workspaceRoot },
    ],
  });
  const read = await readProjectsManifest(manifestPath);
  assert.equal(read.error, null, `the manifest is readable: ${read.error ?? ""}`);
  const canonical = await canonicalizeProjectsManifest(read.document, { manifestPath });
  assert.deepEqual(canonical.refusals, [], "no workspace is refused");
  const projectsRun = createProjectsRun({ hostRoot: host, manifest: canonical, manifestPath });

  // A REAL coordinated drain: alpha's launcher answers, beta's always fails (an incomplete drain).
  const callsByWorkspace = { alpha: 0, beta: 0 };
  const outcome = await runWarmupCoordinator(host, projectsRun.runId, {
    readWorkspace: readFixtureWorkspace,
    resolveLauncher: (ws) => ({ role: "meta-driver", model: `model-${ws.name}`, launcher: "replay", error: null }),
    makeCallFn: (ws) => async (prompt) => {
      callsByWorkspace[ws.name] += 1;
      // alpha's launcher answers everything; beta's answers ONE call and then fails, so beta ends
      // its drain INCOMPLETE while still holding a readable (partially covered) snapshot.
      if (ws.name === "alpha" || callsByWorkspace.beta === 1) {
        return { ok: true, body: answerFor(requestedIds(prompt)), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
      }
      return { ok: false, body: null, reason: "injected: beta's launcher is unavailable", status: 1, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
    },
    pollIntervalMs: 20,
  });
  assert.equal(outcome.evaluated, true, `the coordinated run evaluated: ${outcome.reason ?? ""}`);
  assert.ok(callsByWorkspace.alpha > 0 && callsByWorkspace.beta > 0, `both workspaces were drained: ${JSON.stringify(callsByWorkspace)}`);

  const hostRun = readProjectsRun(host, projectsRun.runId);
  assert.equal(hostRun.error, null);
  const rows = Object.fromEntries(hostRun.run.workspaces.map((ws) => [ws.name, ws]));
  assert.ok(rows.alpha.warmupRunId && rows.beta.warmupRunId, `each workspace has its own warmup run: ${JSON.stringify(hostRun.run.workspaces.map((w) => [w.name, w.warmupRunId]))}`);

  // Neither workspace has a formal report yet.
  assert.equal(latestFingerprint(alpha.workspaceRoot).state, "absent");
  assert.equal(latestFingerprint(beta.workspaceRoot).state, "absent");

  // Workspace selection resolves through the coordinated run (the multi-project read).
  const resolved = resolvePreviewWorkspace(host, "beta");
  assert.equal(resolved.ok, true, `'beta' resolves: ${resolved.reason ?? ""}`);
  assert.equal(resolved.warmupRunId, rows.beta.warmupRunId);
  assert.equal(fs.realpathSync(resolved.root), fs.realpathSync(beta.workspaceRoot));

  const alphaPreview = buildReportPreview({ root: alpha.workspaceRoot, warmupRunId: rows.alpha.warmupRunId });
  const betaPreview = buildReportPreview({ root: beta.workspaceRoot, warmupRunId: rows.beta.warmupRunId });
  assert.equal(alphaPreview.evaluated, true, `alpha's preview evaluated: ${alphaPreview.reason ?? ""}`);
  assert.equal(betaPreview.evaluated, true, `beta's preview evaluated (a readable provisional reading for the incomplete project): ${betaPreview.reason ?? ""}`);
  assert.equal(alphaPreview.preview.complete, true, `alpha drained fully: ${alphaPreview.preview.coverage.covered}/${alphaPreview.preview.coverage.eligible}`);
  assert.equal(betaPreview.preview.complete, false, `beta is incomplete: ${betaPreview.preview.coverage.covered}/${betaPreview.preview.coverage.eligible}`);
  assert.ok(betaPreview.preview.items.length >= 1, "the incomplete workspace still has a readable preview body");
  assert.ok(betaPreview.preview.omissions.length >= 1, "beta's omissions are named with causes");
  assert.ok(
    betaPreview.preview.omissions.every((o) => ["pending", "deferred", "failed", "tombstoned", "dangling"].includes(o.cause)),
    "every omission carries a cause",
  );
  assert.equal(alphaPreview.preview.provisional, true);
  assert.equal(betaPreview.preview.provisional, true);

  // Each project's formal latest is untouched by either preview.
  assert.equal(latestFingerprint(alpha.workspaceRoot).state, "absent", "alpha's latest is unchanged by its preview");
  assert.equal(latestFingerprint(beta.workspaceRoot).state, "absent", "beta's latest is unchanged by its preview");

  // Formal publication for the COMPLETED workspace only: model synthesis + citation validation.
  const alphaTasks = readFixtureWorkspace({ realRoot: alpha.workspaceRoot }).then((r) => r.tasks);
  const tasks = await alphaTasks;
  const formalRunId = "rep-20260401T000000Z-alpha";
  prepareReportRun({
    root: alpha.workspaceRoot,
    tasks,
    provider: "native",
    namespace: {
      ...namespace(),
      servedModel: alphaPreview.preview.contract.servedModel,
    },
    execution: "inline",
    runId: formalRunId,
    synthesis: MODEL_SYNTHESIS,
  });
  const formal = await executeReportRun({ root: alpha.workspaceRoot, runId: formalRunId, ...replayExecuteOptions() });
  assert.equal(formal.run.phase, "succeeded", `alpha's formal run succeeded: ${formal.error ?? ""}`);
  assert.equal(formal.report?.modelSynthesis.source, "model");
  assert.equal(formal.run.latestPromotion?.moved, true, `alpha's model run holds the formal pointer: ${JSON.stringify(formal.run.latestPromotion?.reasons)}`);
  assert.equal(readLatest(alpha.workspaceRoot).pointer?.runId, formalRunId, "alpha publishes a formal latest");
  assert.equal(latestFingerprint(beta.workspaceRoot).state, "absent", "beta publishes NO formal latest (its snapshot is incomplete)");
});

// ── AC-1004: the two promotion arms the criterion names ────────────────────────────────────────
// (Top-level, unprefixed names: the TAP reporter prints them as `# Subtest: <name>`, which is how
// the acceptance criterion names them.)

test("deterministic-zero-model-cannot-move-latest", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rep-latest-det-");
  const store = createStore(tasksDir);
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: contractBody("a") }, { commit: false });
  const tasks = taskLikesFromStore(tasksDir);

  // ── the baseline: a MODEL run (production adapter, replayed host) holds the formal pointer ──
  const modelRunId = "rep-20261220T000000Z-model0";
  prepareReportRun({
    root: workspaceRoot,
    tasks,
    provider: "native",
    namespace: namespace(),
    execution: "inline",
    runId: modelRunId,
    synthesis: MODEL_SYNTHESIS,
  });
  const model = await executeReportRun({ root: workspaceRoot, runId: modelRunId, ...replayExecuteOptions() });
  assert.equal(model.run.phase, "succeeded", `the model baseline must succeed: ${model.error ?? ""}`);
  assert.ok((model.report?.modelSynthesis.modelCalls ?? 0) > 0, "the baseline made real (replayed) launcher calls");
  assert.deepEqual(model.run.latestPromotion, { moved: true, reasons: [] }, "a model report IS the formal latest");
  const baseline = latestFingerprint(workspaceRoot);
  assert.equal(baseline.state, "ok", "the baseline installed latest.json");
  assert.equal(readLatest(workspaceRoot).pointer?.runId, modelRunId);

  // ── the arm: a deterministic run over the SAME store — zero model calls, no seam, no plan ────
  const detRunId = "rep-20261220T000001Z-det000";
  prepareReportRun({ root: workspaceRoot, tasks, provider: "native", namespace: namespace(), execution: "inline", runId: detRunId });
  const det = await executeReportRun({ root: workspaceRoot, runId: detRunId });
  assert.equal(det.run.phase, "succeeded", `a deterministic report is a legal product: ${det.error ?? ""}`);
  assert.ok(det.report, "the deterministic run still produced a report");
  assert.equal(det.report.modelSynthesis.source, "deterministic");
  assert.equal(det.report.modelSynthesis.modelCalls, 0, "a deterministic run makes zero launcher calls");
  assert.equal(readReport(workspaceRoot, detRunId).state, "ok", "report.json IS on disk — the run succeeded, only the pointer stayed");

  // ── the pointer did not move, and the refusal is NAMED on the manifest ──────────────────────
  assert.equal(det.run.latestPromotion?.moved, false, "a zero-model run must not move the formal pointer");
  assert.ok(det.run.latestPromotion.reasons.length > 0, "a refusal names its reasons");
  assert.ok(
    det.run.latestPromotion.reasons.some((r) => r.includes("modelSynthesis")),
    `the refusal names modelSynthesis: ${JSON.stringify(det.run.latestPromotion.reasons)}`,
  );
  assert.equal(latestFingerprint(workspaceRoot).bytes, baseline.bytes, "latest.json is BYTE-IDENTICAL after the deterministic run");
  assert.equal(readLatest(workspaceRoot).pointer?.runId, modelRunId, "the pointer still names the model run");
  assert.equal(readLatest(workspaceRoot).pointer?.reportId, model.report.reportId);
  // The verdict survives on disk: 「the pointer did not move」 is readable from the run manifest,
  // and is distinguishable from 「this run never ran」 (which carries no `latestPromotion` at all).
  assert.deepEqual(readRun(workspaceRoot, detRunId).run.latestPromotion, det.run.latestPromotion);
  const writePhase = readRun(workspaceRoot, detRunId).run.phases.filter((p) => p.phase === "write").pop();
  assert.match(String(writePhase?.note ?? ""), /latest NOT moved: .*modelSynthesis/, "the write phase's note states the refusal verbatim");
});

test("unvalidated-empty-report-cannot-move-latest", async () => {
  const { workspaceRoot } = makeWorkspace("rep-latest-empty-");

  // A `model` PLAN over an EMPTY store: nothing to map, so nothing is called and nothing is cited.
  const emptyRunId = "rep-20261220T000002Z-empty0";
  prepareReportRun({ root: workspaceRoot, tasks: [], provider: "native", namespace: namespace(), execution: "inline", runId: emptyRunId, synthesis: MODEL_SYNTHESIS });
  const empty = await executeReportRun({ root: workspaceRoot, runId: emptyRunId, ...replayExecuteOptions() });
  assert.equal(empty.run.phase, "succeeded", `an empty store is still a legal run: ${empty.error ?? ""}`);
  assert.ok(empty.report, "the empty report is written");
  assert.deepEqual(empty.report.items, [], "no item exists to cite");
  assert.equal(empty.report.modelSynthesis.modelCalls, 0, "no shard was planned, so no launcher ran");
  assert.equal(latestFingerprint(workspaceRoot).state, "absent", "the empty report cannot create a formal latest");
  assert.equal(empty.run.latestPromotion?.moved, false);
  assert.ok(empty.run.latestPromotion.reasons.some((r) => r.includes("items")), `the refusal names items: ${JSON.stringify(empty.run.latestPromotion.reasons)}`);
  assert.ok(empty.run.latestPromotion.reasons.some((r) => r.includes("modelCalls")), "the refusal names the zero launcher calls");

  // ── 「unvalidated」 is read by the GATE, not merely by the runner that would have thrown ─────
  // A compliant model report is eligible; one flipped character in one item's citation hash is not,
  // and the refusal names THAT item.
  const { tasksDir } = makeWorkspace("rep-latest-tamper-");
  const store = createStore(tasksDir);
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: contractBody("a") }, { commit: false });
  const tasks = taskLikesFromStore(tasksDir);
  const goodRunId = "rep-20261220T000003Z-good00";
  prepareReportRun({ root: workspaceRoot, tasks, provider: "native", namespace: namespace(), execution: "inline", runId: goodRunId, synthesis: MODEL_SYNTHESIS });
  const good = await executeReportRun({ root: workspaceRoot, runId: goodRunId, ...replayExecuteOptions() });
  assert.equal(good.run.phase, "succeeded", `the compliant run must succeed: ${good.error ?? ""}`);
  assert.deepEqual(assessLatestEligibility(good.report), { eligible: true, reasons: [] }, "a compliant report is eligible with no reason");

  const tampered = JSON.parse(JSON.stringify(good.report));
  const victim = tampered.items[0];
  const originalHash = victim.citation.sourceHash;
  victim.citation.sourceHash = originalHash.slice(0, -1) + (originalHash.endsWith("0") ? "1" : "0");
  const verdict = assessLatestEligibility(tampered);
  assert.equal(verdict.eligible, false, "a report whose citation no longer matches its section row is NOT eligible");
  assert.ok(
    verdict.reasons.some((r) => r.includes(victim.itemId) && r.includes("sourceHash")),
    `the refusal names the offending item and field: ${JSON.stringify(verdict.reasons)}`,
  );
  assert.equal(assessLatestEligibility(good.report).eligible, true, "the untouched report is still eligible (the mutation is what reds it)");
});

