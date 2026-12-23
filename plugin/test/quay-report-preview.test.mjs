// @test-group engine
// quay-report-preview.test.mjs — AC1 of task gap-quay-partial-report-during-warmup.
//
// WHAT THIS FILE PROVES (each arm names the reading it settles):
//   A  ONLY VERIFIED EXTRACTIONS — a preview built over a PARTIALLY drained warmup snapshot includes
//      exactly the sections the drain actually extracted (each cited with its object id), and every
//      other eligible section is listed with a CAUSE (pending / failed / deferred / tombstoned /
//      dangling) — a bare miss bucket would fold 「not attempted yet」 into 「failed」.
//   B  PROVISIONAL + COMPLETE ARE DERIVED — `provisional:true` always; `complete:false` while the
//      frozen eligible set is not fully covered; the coverage numerator/denominator is the real
//      count, not a label.
//   C  IMMUTABLE REVISION — rebuilding the SAME coverage yields the SAME `revisionId`, writes
//      nothing, and leaves the stored revision byte-identical.
//   D  VALID CITATIONS — every item's citation re-derives from the frozen warmup target (task/slot/
//      occurrence/fingerprint/sourceHash) and its object id resolves in the cache.
//   E  LATEST IS UNTOUCHED — building a preview leaves `latest.json` absent; and when a formal report
//      has already published a pointer, the pointer file is byte-identical after a preview build.
//
// The model is a replay seam (`callFn`): no test spawns a launcher (a real call is the task's DoD
// evidence, never a test input).

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpWorkspace } from "./helpers/tmp-workspace.mjs";
import { QUAY_NATIVE_CLI } from "../../packages/quay/test/helpers/cli-entry.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { createStore } = await import(mod("packages/quay-native/src/store.ts"));
const { createWarmupRun, runWarmupDrain, warmupRunDir } = await import(mod("packages/quay/src/cli/semantic-warmup.ts"));
const {
  CANONICALIZATION_VERSION,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_PROMPT_SCHEMA,
} = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { MODEL_NAMESPACE_UNASSIGNED } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { executeReportRun, prepareReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { buildReportPreview } = await import(mod("packages/quay/src/report/report-preview.ts"));
const { PREVIEW_LAYOUT } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { latestFilePath } = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { readLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const { MODEL_SYNTHESIS, replayExecuteOptions } = await import("./helpers/report-model-replay.mjs");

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
  fs.writeFileSync(path.join(workspaceRoot, "README.md"), "report preview fixture\n");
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

const SECTION_ID_RE = /=== SECTION id=(\S+) task=(\S+) slot=(\S+) /g;
/** The short ids (`s1`, `s2`, …) the prompt asks an answer for — the model's only matching handle. */
function requestedIds(prompt) {
  return [...String(prompt).matchAll(SECTION_ID_RE)].map((m) => m[1]);
}
function requestedSlots(prompt) {
  return [...String(prompt).matchAll(SECTION_ID_RE)].map((m) => m[3]);
}
function answerFor(identities) {
  return JSON.stringify({
    items: identities.map((id) => ({
      id,
      summary: `a reading of ${id}`,
      claims: [`claim about ${id}`],
      entities: [],
      openQuestions: [],
      version: "quay-task-semantic-extract/v1",
    })),
  });
}

/**
 * Drain exactly TWO sections of the frozen snapshot and stop: the first answers, the second fails
 * permanently (maxAttempts 1) — so the preview must show one covered, one FAILED and the rest
 * PENDING. `maxRounds: 2` leaves the run `running` (a live warmup, the state this feature exists
 * for).
 */
async function drainTwoSections(workspaceRoot, runId) {
  let calls = 0;
  const answeredSlots = [];
  const outcome = await runWarmupDrain(workspaceRoot, runId, {
    maxRounds: 2,
    callFn: async (prompt) => {
      calls += 1;
      const ids = requestedIds(prompt);
      if (calls === 1) {
        answeredSlots.push(...requestedSlots(prompt));
        return { ok: true, body: answerFor(ids), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
      }
      return { ok: false, body: null, reason: "injected launcher failure for this section", status: 1, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
    },
  });
  return { outcome, answeredSlots };
}

test("AC1: a preview over a partially drained warmup covers only verified extractions, names omitted causes, and never touches latest", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rep-prev-ac1-");
  const store = createStore(tasksDir);
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: contractBody("a") }, { commit: false });
  store.write("gap-b", { title: "Task B", status: "todo", labels: ["gap"], body: contractBody("b") }, { commit: false });

  const tasks = taskLikesFromStore(tasksDir);
  const warmupRunId = "wsw-preview-ac1";
  const createdRun = createWarmupRun({
    root: workspaceRoot,
    tasks,
    runId: warmupRunId,
    batchSize: 1,
    maxConcurrency: 1,
    maxAttempts: 1,
    snapshotSource: "fixture",
  });
  const eligible = createdRun.snapshot.targets.length;
  assert.ok(eligible >= 4, `the fixture freezes every canonical section (got ${eligible})`);

  const { outcome, answeredSlots } = await drainTwoSections(workspaceRoot, warmupRunId);
  assert.equal(outcome.evaluated, true, `the drain ran: ${outcome.reason ?? ""} ${JSON.stringify(outcome.terminalReason)}`);
  assert.equal(outcome.run?.state, "running", `the fixture leaves a LIVE warmup (got ${outcome.run?.state})`);
  assert.equal(outcome.run?.totals.completed, 1, `exactly one section was extracted (got ${outcome.run?.totals.completed})`);
  assert.equal(answeredSlots.length, 1, `the answered call asked for one section (got ${JSON.stringify(answeredSlots)})`);

  // No formal report exists yet: latest is ABSENT and must stay absent.
  assert.equal(readLatest(workspaceRoot).state, "absent", "no formal report has been published");
  assert.equal(fs.existsSync(latestFilePath(workspaceRoot)), false, "latest.json does not exist before the preview");

  const first = buildReportPreview({ root: workspaceRoot, warmupRunId, now: () => new Date("2026-02-01T00:00:00Z") });
  assert.equal(first.evaluated, true, `the preview evaluated: ${first.reason ?? ""}`);
  assert.equal(first.state, "ok");
  const preview = first.preview;
  assert.ok(preview, "a preview document was built");

  // ── A: only verified extractions are included; the rest carry a CAUSE ──────────────────────
  assert.equal(preview.included.length, 1, `exactly one section has a verified extraction (got ${preview.included.length})`);
  assert.equal(preview.coverage.covered, 1);
  assert.equal(preview.coverage.eligible, eligible, "the denominator is the frozen eligible count");
  assert.equal(preview.coverage.ratio, 1 / eligible);
  assert.equal(`${preview.included[0].slot}#${preview.included[0].occurrence}`, answeredSlots[0], "the included section is the one the drain answered");
  assert.ok(preview.coverage.failed >= 1, `the permanently failed section is counted as failed (got ${preview.coverage.failed})`);
  assert.ok(preview.coverage.pending >= 1, `untouched sections are pending, not failed (got ${preview.coverage.pending})`);
  assert.equal(
    preview.coverage.covered + preview.coverage.pending + preview.coverage.failed + preview.coverage.deferred + preview.coverage.tombstoned + preview.coverage.dangling,
    eligible,
    "the omission partition accounts for EVERY eligible section",
  );
  assert.equal(preview.omissions.length, eligible - 1, "every uncovered section is named");
  for (const omission of preview.omissions) {
    assert.ok(omission.identity && omission.taskId && omission.slot !== undefined, "an omission names its identity, task and section");
    assert.ok(["pending", "deferred", "failed", "tombstoned", "dangling"].includes(omission.cause), `a cause is one of the five readings (got ${omission.cause})`);
  }
  const failed = preview.omissions.filter((o) => o.cause === "failed");
  assert.equal(failed.length, 1, "exactly one section failed permanently");
  assert.match(failed[0].detail ?? "", /injected launcher failure/, "the failure reason the drain recorded is carried");
  // Every item cites an INCLUDED identity — no raw section text sneaks in as coverage.
  const includedIdentities = new Set(preview.included.map((i) => i.identity));
  const citedIdentities = new Set(preview.items.map((i) => `${i.citation.taskId}|${i.citation.slot}#${i.citation.occurrence}|${i.citation.sectionKey}`));
  for (const identity of citedIdentities) assert.ok(includedIdentities.has(identity), `item identity ${identity} is an included extraction`);
  assert.ok(preview.items.length >= 1, "the covered extraction produced cited items");

  // ── B: provisional, not complete ──────────────────────────────────────────────────────────
  assert.equal(preview.provisional, true, "a preview is always provisional");
  assert.equal(preview.complete, false, "a 1-of-N coverage is not complete");
  assert.equal(preview.state, "running", `a live warmup reads as a running preview (got ${preview.state})`);
  assert.equal(preview.formalPublication.coverageComplete, false);
  assert.ok(preview.formalPublication.requiredBeforeLatest.length >= 1, "what a formal publication still needs is named");
  assert.equal(preview.synthesis.modelCalls, 0, "a preview makes no model call");

  // ── D: citations re-derive from the frozen targets ────────────────────────────────────────
  assert.equal(preview.citations.evaluated, true);
  assert.equal(preview.citations.checked, preview.items.length, "every item's citation was checked");
  assert.deepEqual(preview.citations.invalid, [], "no citation is invalid");
  assert.equal(preview.citations.valid, preview.citations.checked);

  // ── E (first half): the preview did not create a latest pointer ───────────────────────────
  assert.equal(readLatest(workspaceRoot).state, "absent", "building a preview does not publish a report");
  assert.equal(first.latest.state, "absent");
  assert.equal(first.latest.movedByPreview, false);

  // ── C: the same coverage rebuilds the SAME revision, byte-identically ─────────────────────
  const previewFile = path.join(workspaceRoot, PREVIEW_LAYOUT.dir, `${preview.revisionId}.json`);
  assert.equal(fs.existsSync(previewFile), true, "the revision was persisted");
  const bytesBefore = fs.readFileSync(previewFile, "utf8");
  const rebuilt = buildReportPreview({ root: workspaceRoot, warmupRunId, now: () => new Date("2026-02-02T00:00:00Z") });
  assert.equal(rebuilt.revisionId, preview.revisionId, "the same coverage is the same revision id (content-addressed)");
  assert.equal(rebuilt.written, false, "a rebuild of the same coverage writes nothing");
  assert.equal(fs.readFileSync(previewFile, "utf8"), bytesBefore, "the stored revision is unchanged");

  // ── E (second half): once a formal report publishes latest, a preview leaves it untouched ─
  // The formal run is a MODEL run (production adapter, replayed host): since AC-1004 a report may
  // only hold the pointer when it carries real map/reduce calls, so a deterministic run could not
  // establish the baseline this arm needs.
  const formalRunId = "rep-20260201T000000Z-form1";
  prepareReportRun({ root: workspaceRoot, tasks, provider: "native", namespace: namespace(), execution: "inline", runId: formalRunId, synthesis: MODEL_SYNTHESIS });
  const formal = await executeReportRun({ root: workspaceRoot, runId: formalRunId, ...replayExecuteOptions() });
  assert.equal(formal.run.phase, "succeeded", `the formal fixture run must succeed: ${formal.error ?? ""}`);
  assert.equal(formal.run.latestPromotion?.moved, true, `the formal model run holds the pointer: ${JSON.stringify(formal.run.latestPromotion?.reasons)}`);
  const latestBefore = fs.readFileSync(latestFilePath(workspaceRoot), "utf8");
  const latestPointer = readLatest(workspaceRoot);
  assert.equal(latestPointer.pointer?.runId, formalRunId);

  const afterFormal = buildReportPreview({ root: workspaceRoot, warmupRunId, now: () => new Date("2026-02-03T00:00:00Z") });
  assert.equal(afterFormal.evaluated, true);
  assert.equal(afterFormal.revisionId, preview.revisionId, "the coverage did not change, so neither did the revision");
  assert.equal(fs.readFileSync(latestFilePath(workspaceRoot), "utf8"), latestBefore, "the formal latest pointer is byte-identical after a preview build");
  assert.equal(afterFormal.latest.runId, formalRunId, "the preview's latest reading still names the formal run");
  assert.equal(afterFormal.latest.movedByPreview, false);

  // The preview's cache directory is a SIBLING of the run carriers — a preview can never be
  // mistaken for a run (it has no runs/<id>/run.json).
  assert.equal(fs.readdirSync(path.join(workspaceRoot, PREVIEW_LAYOUT.dir)).length, 1, "one revision file");
  const runDirEntries = fs.readdirSync(warmupRunDir(workspaceRoot, warmupRunId));
  assert.deepEqual(runDirEntries.sort(), ["journal.jsonl", "run.json", "snapshot.json"], "the warmup carriers are untouched by the preview");
});
