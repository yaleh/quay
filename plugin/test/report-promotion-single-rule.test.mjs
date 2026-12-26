// @test-group engine
// report-promotion-single-rule.test.mjs — task gap-report-promotion-single-rule (GOAL-923 S4 /
// AC-1017).
//
// THE RULE THIS FILE SETTLES. There are exactly two ways a report run gets started: the STANDING
// periodic refresh (`plugin/scripts/report-refresh-routine.ts`, every due round) and a MANUAL
// `quay report run` (CLI / MCP / Web UI). Before this task the two were governed by an ACCIDENT:
// the periodic path happened not to pass a model seam, so it produced deterministic reports, while
// the manual path with `--model` produced Claude ones — and the write phase moved the formal
// `latest.json` pointer for both. After AC-1004 there is ONE judgement (`assessLatestEligibility`
// in the report service's write phase, reading the PERSISTED report document). This file proves the
// two paths obey it, and that no path carries a private rule:
//
//   A  the periodic round is DETERMINISTIC and PROVISIONAL (S4's choice B, declared as
//      `REFRESH_SYNTHESIS_POLICY`) and never moves `latest` — while a complete model+citation run
//      over the same store does move it, and `report validate` passes on that report;
//   B  the periodic round's verdict is READ BACK from the run manifest (the routine derives
//      nothing), and a manual deterministic run over the SAME store produces the SAME named
//      reasons — one judgement, not two `if`s;
//   C  PARTIAL (incomplete frozen snapshot) — even a model-seam run cannot move the pointer;
//   D  FAILED — a run that fails by name writes no report and moves nothing;
//   E  CANCELLED — a cancellation fact observed at a phase boundary writes no report and moves
//      nothing;
//   F  EMPTY / UNVALIDATED — an empty store produces a report with no task and no cited item
//      (refused), and a report whose citation verification failed never reaches the write phase.
//
// ⛔ ZERO REAL MODEL CALLS: every model run here goes through the production adapter with its host
// process REPLAYED (`plugin/test/helpers/report-model-replay.mjs`) — `modelSynthesis.modelCalls` is
// incremented only by the adapter's own ledger, which is why a `call:`-injected seam could not be
// used for the positive arm (a zero-call report is a deterministic report, by design).
//
// Run: scripts/test.sh plugin/test/report-promotion-single-rule.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpWorkspace } from "./helpers/tmp-workspace.mjs";
import { QUAY_CLI, QUAY_NATIVE_CLI } from "../../packages/quay/test/helpers/cli-entry.mjs";
import { MODEL_SYNTHESIS, replayExecuteOptions } from "./helpers/report-model-replay.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { executeReportRun, prepareReportRun } = await import(
  mod("packages/quay/src/report/report-service.ts")
);
// `resolveExtractionNamespace` moved out of the run-orchestration module when `report-service.ts`
// was split (routine finding `god-package-report-entity-dense-god-file`) — read it from its own
// sibling, the same surface every other report test uses.
const { resolveExtractionNamespace } = await import(
  mod("packages/quay/src/report/report-namespace.ts")
);
const { readReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { latestFilePath } = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { requestCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
const { DEFAULT_INTERVAL_MINUTES, REFRESH_SYNTHESIS_POLICY, runReportPipeline } = await import(
  mod("plugin/scripts/report-refresh-routine.ts")
);
const { createStore } = await import(mod("packages/quay-native/src/store.ts"));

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

const long = (label) =>
  `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

function taskBody(tag) {
  return [
    "## Proposal",
    long(`${tag} proposal`),
    "",
    "## Acceptance Criteria",
    `- [ ] ${long(`${tag} ac`)}`,
    "",
    "## Definition of Done",
    `- [ ] ${long(`${tag} dod`)}`,
    "",
  ].join("\n");
}

/** A real quay workspace (config.yml + native provider) holding `count` readable tasks. `count: 0`
 *  is the empty-store arm — the directory exists and is empty, which is a different fact from an
 *  absent store. */
function makeWorkspace(tag, { count = 2 } = {}) {
  const { workspaceRoot, tasksDir } = makeTmpWorkspace(tag, { nativeBin: QUAY_NATIVE_CLI, nativeProviderDir });
  for (let i = 0; i < count; i += 1) {
    fs.writeFileSync(
      path.join(tasksDir, `gap-fixture-${i}.md`),
      `---\nid: gap-fixture-${i}\ntitle: fixture task ${i}\nstatus: ready\nlabels:\n  - gap\n---\n\n${taskBody(`task ${i}`)}\n`,
      "utf8",
    );
  }
  created.push(workspaceRoot, tasksDir);
  return { workspaceRoot, tasksDir };
}

/** The task rows the service takes, read through the NATIVE store's own parser. `listWithMalformed`
 *  (not `list`) so the PARTIAL arm can see the unparseable file the snapshot must record. */
function taskRows(tasksDir) {
  const { tasks, malformed } = createStore(tasksDir).listWithMalformed();
  return {
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      labels: t.labels,
      depends_on: t.depends_on,
      body: t.body,
    })),
    malformed,
  };
}

/** The standing producer's own pipeline (the periodic door). */
async function periodicRound(root) {
  return runReportPipeline(root, Date.now, DEFAULT_INTERVAL_MINUTES);
}

/** A MANUAL run — the same two service calls the CLI/MCP/Web UI make. `synthesis` omitted ⇒
 *  deterministic; `replay: true` ⇒ the model plan runs through the production adapter with its host
 *  replayed (⛔ never a real model). */
async function manualRun(root, tasksDir, { runId, synthesis = null, replay = false, malformed = null, failAt = null } = {}) {
  const reading = taskRows(tasksDir);
  const resolution = resolveExtractionNamespace(root);
  assert.equal(
    resolution.state === "ambiguous" || resolution.state === "unreadable",
    false,
    `the fixture namespace must be resolvable — got ${resolution.state}: ${resolution.reason ?? ""}`,
  );
  const prepared = prepareReportRun({
    root,
    tasks: reading.tasks,
    malformed: malformed ?? reading.malformed,
    provider: "native",
    namespace: resolution.namespace,
    execution: "inline",
    ...(runId ? { runId } : {}),
    ...(synthesis ? { synthesis } : {}),
    now: () => new Date(),
  });
  const options = { root, runId: prepared.runId, ...(replay ? replayExecuteOptions() : {}), ...(failAt ? { failAt } : {}) };
  const result = await executeReportRun(options);
  return { prepared, result };
}

function latestBytes(root) {
  const file = latestFilePath(root);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

function promotionOf(root, runId) {
  const read = readRun(root, runId);
  assert.equal(read.state, "ok", `the run manifest must be readable: ${read.state} ${read.reason ?? ""}`);
  return read.run.latestPromotion ?? null;
}

// ── A: the periodic round is deterministic/provisional and NEVER moves the pointer ──────────────

test("periodic-round-is-det-provisional-and-never-moves-latest", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rpsr-periodic-");

  // A complete model+citation run is what the formal pointer IS for: establish it first, so the
  // periodic round below has something it could wrongly overwrite.
  const model = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000000Z-model",
    synthesis: MODEL_SYNTHESIS,
    replay: true,
  });
  assert.equal(model.result.run.phase, "succeeded", model.result.error ?? "");
  assert.equal(model.result.report?.modelSynthesis?.source, "model");
  assert.ok(model.result.report.modelSynthesis.modelCalls > 0, "the replayed adapter's ledger must report real calls");
  assert.deepEqual(model.result.run.latestPromotion, { moved: true, reasons: [] }, "a complete model report IS the mover");
  const modelLatest = latestBytes(workspaceRoot);
  assert.ok(modelLatest, "the model run installed the pointer");

  // THE PERIODIC ROUND over the same store (the standing producer's own pipeline).
  const periodic = await periodicRound(workspaceRoot);
  assert.equal(periodic.phase, "succeeded", periodic.error ?? "");
  assert.ok(periodic.reportId, "the periodic run writes a report");
  const periodicReport = readReport(workspaceRoot, periodic.runId);
  assert.equal(periodicReport.state, "ok", `the periodic report must be on disk: ${periodicReport.reason ?? ""}`);
  assert.equal(periodicReport.report.modelSynthesis.source, "deterministic", "the periodic path never synthesises with Claude");
  assert.equal(periodicReport.report.modelSynthesis.modelCalls, 0);

  // THE READING THE TASK EXISTS FOR: the pointer did not move, BYTE FOR BYTE.
  assert.equal(latestBytes(workspaceRoot), modelLatest, "a deterministic periodic refresh must leave latest.json byte-identical");
  assert.equal(periodic.latestPromotion?.moved, false, "the service's gate must record moved:false for the periodic run");
  assert.ok(
    (periodic.latestPromotion?.reasons ?? []).some((r) => /modelSynthesis/.test(r)),
    `the periodic run's refusal must NAME the field: ${JSON.stringify(periodic.latestPromotion?.reasons ?? [])}`,
  );

  // The declared policy is the thing that makes that determinism a decision, not an accident.
  assert.equal(REFRESH_SYNTHESIS_POLICY, "deterministic-provisional");

  // `report validate` passes on the report the manual model run installed (DoD).
  const validated = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", QUAY_CLI, "report", "validate", "--root", workspaceRoot, "--run", "rep-20260101T000000Z-model", "--json"],
    { encoding: "utf8" },
  );
  assert.equal(validated.status, 0, `report validate exited ${validated.status}: ${(validated.stderr ?? "").slice(0, 400)}`);
  const doc = JSON.parse(validated.stdout);
  assert.equal(doc.evaluated, true, `report validate must evaluate the model report: ${JSON.stringify(doc.reason ?? null)}`);
});

// ── B: one judgement, reached by both paths ────────────────────────────────────────────────────

test("both-paths-reach-the-same-named-judgement", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rpsr-same-rule-");

  const periodic = await periodicRound(workspaceRoot);
  assert.equal(periodic.phase, "succeeded", periodic.error ?? "");

  // The routine's verdict is READ BACK from the manifest — it is the service's, not its own.
  assert.deepEqual(
    periodic.latestPromotion,
    promotionOf(workspaceRoot, periodic.runId),
    "the periodic summary must carry the manifest's verdict verbatim (no second opinion in the routine)",
  );

  const manual = await manualRun(workspaceRoot, tasksDir, { runId: "rep-20260101T000100Z-det" });
  assert.equal(manual.result.run.phase, "succeeded", manual.result.error ?? "");
  assert.equal(manual.result.run.latestPromotion.moved, false);

  // ONE judgement ⇒ the SAME named reasons for the same store, whichever door the run came in.
  assert.deepEqual(
    periodic.latestPromotion.reasons,
    manual.result.run.latestPromotion.reasons,
    "the periodic and manual paths must produce the SAME refusal reasons — different reasons would mean two rules",
  );
  assert.equal(latestBytes(workspaceRoot), null, "neither deterministic path may install the pointer");
});

// ── C: PARTIAL — an incomplete frozen snapshot cannot move it, even for a model run ────────────

test("partial-snapshot-cannot-move-latest", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rpsr-partial-");
  const baseline = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000200Z-base",
    synthesis: MODEL_SYNTHESIS,
    replay: true,
  });
  assert.deepEqual(baseline.result.run.latestPromotion, { moved: true, reasons: [] });
  const before = latestBytes(workspaceRoot);
  assert.ok(before);

  // One task file the store cannot parse ⇒ `snapshot.complete:false` on the frozen reading.
  const broken = path.join(tasksDir, "gap-broken.md");
  fs.writeFileSync(broken, "---\nid: [unterminated\ntitle: broken\n---\n\nbody\n", "utf8");
  const reading = taskRows(tasksDir);
  assert.equal(reading.malformed.length, 1, `the fixture must really be unparseable — got ${JSON.stringify(reading.malformed)}`);

  // A MODEL run: it has every other eligible field, so only the incomplete snapshot can refuse it.
  const partial = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000201Z-partial",
    synthesis: MODEL_SYNTHESIS,
    replay: true,
  });
  assert.equal(partial.result.run.phase, "succeeded", partial.result.error ?? "");
  assert.ok(partial.result.report, "the report is a legal product even when it is not the formal latest");
  assert.equal(partial.result.report.snapshot.complete, false);
  assert.equal(partial.result.run.latestPromotion.moved, false);
  assert.ok(
    partial.result.run.latestPromotion.reasons.some((r) => /snapshot\.complete/.test(r)),
    `the refusal must name the incomplete snapshot: ${JSON.stringify(partial.result.run.latestPromotion.reasons)}`,
  );
  assert.equal(latestBytes(workspaceRoot), before, "an incomplete snapshot must leave latest.json byte-identical");
});

// ── D: FAILED — a named failure writes no report and moves nothing ────────────────────────────

test("failed-run-cannot-move-latest", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rpsr-failed-");
  const baseline = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000300Z-base",
    synthesis: MODEL_SYNTHESIS,
    replay: true,
  });
  assert.deepEqual(baseline.result.run.latestPromotion, { moved: true, reasons: [] });
  const before = latestBytes(workspaceRoot);

  // A `model` plan with no role is refused BEFORE any call (fail-closed, not a silent default).
  const { result } = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000301Z-roleless",
    synthesis: { source: "model", role: null, limits: MODEL_SYNTHESIS.limits },
  });
  assert.equal(result.run.phase, "failed", `a role-less model run must fail by name — got ${result.run.phase}`);
  assert.match(String(result.error ?? ""), /ROLE_UNDECLARED/, `the failure must name ROLE_UNDECLARED: ${result.error}`);
  assert.equal(result.report ?? null, null, "a failed run writes no report");
  assert.equal(readReport(workspaceRoot, "rep-20260101T000301Z-roleless").state, "absent");
  assert.equal(latestBytes(workspaceRoot), before, "a failed run must leave latest.json byte-identical");
});

// ── E: CANCELLED — a cancellation fact observed at a boundary moves nothing ──────────────────

test("cancelled-run-cannot-move-latest", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rpsr-cancelled-");
  const baseline = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000400Z-base",
    synthesis: MODEL_SYNTHESIS,
    replay: true,
  });
  assert.deepEqual(baseline.result.run.latestPromotion, { moved: true, reasons: [] });
  const before = latestBytes(workspaceRoot);

  const reading = taskRows(tasksDir);
  const resolution = resolveExtractionNamespace(workspaceRoot);
  prepareReportRun({
    root: workspaceRoot,
    tasks: reading.tasks,
    malformed: reading.malformed,
    provider: "native",
    namespace: resolution.namespace,
    execution: "inline",
    runId: "rep-20260101T000401Z-cancelled",
    synthesis: MODEL_SYNTHESIS,
    now: () => new Date(),
  });
  const cancel = requestCancel(workspaceRoot, "rep-20260101T000401Z-cancelled", "fixture cancellation");
  assert.equal(cancel.written, true);

  const result = await executeReportRun({ root: workspaceRoot, runId: "rep-20260101T000401Z-cancelled" });
  assert.equal(result.run.phase, "cancelled", `the cancellation fact must terminalise the run — got ${result.run.phase}`);
  assert.equal(result.report ?? null, null, "a cancelled run writes no report");
  assert.equal(readReport(workspaceRoot, "rep-20260101T000401Z-cancelled").state, "absent");
  assert.equal(latestBytes(workspaceRoot), before, "a cancelled run must leave latest.json byte-identical");
});

// ── F: EMPTY and UNVALIDATED ──────────────────────────────────────────────────────────────────

test("empty-store-cannot-move-latest", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rpsr-empty-", { count: 0 });

  // The periodic path over an empty store: a report is still produced (and the carrier says so),
  // but there is no task row and no cited item, so the pointer stays absent.
  const periodic = await periodicRound(workspaceRoot);
  assert.equal(periodic.phase, "succeeded", periodic.error ?? "");
  assert.equal(periodic.latestPromotion?.moved, false);
  const reasons = periodic.latestPromotion?.reasons ?? [];
  assert.ok(reasons.some((r) => /^tasks is empty/.test(r)), `the refusal must name the empty task set: ${JSON.stringify(reasons)}`);
  assert.ok(reasons.some((r) => /^items is empty/.test(r)), `the refusal must name the empty item set: ${JSON.stringify(reasons)}`);
  assert.equal(latestBytes(workspaceRoot), null, "an empty store must not install a pointer");

  // The manual model path agrees (same store, same judgement), including the cited-item refusal.
  const manual = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000500Z-empty-model",
    synthesis: MODEL_SYNTHESIS,
    replay: true,
  });
  assert.equal(manual.result.run.phase, "succeeded", manual.result.error ?? "");
  assert.equal(manual.result.run.progress.modelCalls, 0, "no unit ⇒ no launcher call");
  assert.equal(manual.result.run.latestPromotion.moved, false);
  assert.ok(manual.result.run.latestPromotion.reasons.some((r) => /^items is empty/.test(r)));
  assert.equal(latestBytes(workspaceRoot), null);
});

test("unvalidated-report-cannot-move-latest", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rpsr-unvalidated-");
  const baseline = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000600Z-base",
    synthesis: MODEL_SYNTHESIS,
    replay: true,
  });
  assert.deepEqual(baseline.result.run.latestPromotion, { moved: true, reasons: [] });
  const before = latestBytes(workspaceRoot);

  // A model run whose citation verification fails: it never reaches the write phase at all.
  const { result } = await manualRun(workspaceRoot, tasksDir, {
    runId: "rep-20260101T000601Z-unvalidated",
    synthesis: MODEL_SYNTHESIS,
    replay: true,
    failAt: "verify",
  });
  assert.equal(result.run.phase, "failed", `an unvalidated run must fail — got ${result.run.phase}`);
  assert.equal(result.report ?? null, null, "an unvalidated run publishes no report");
  assert.equal(readReport(workspaceRoot, "rep-20260101T000601Z-unvalidated").state, "absent");
  assert.equal(latestBytes(workspaceRoot), before, "an unvalidated run must leave latest.json byte-identical");
});
