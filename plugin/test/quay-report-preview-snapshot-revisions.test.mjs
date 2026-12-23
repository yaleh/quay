// @test-group engine
// quay-report-preview-snapshot-revisions.test.mjs — AC3 of task
// gap-quay-partial-report-during-warmup.
//
// WHAT THIS FILE PROVES:
//   A  A task edit AFTER the warmup snapshot makes the preview STALE — and the stale reading does not
//      rewrite the revision: the file is byte-identical and its id is unchanged.
//   B  A LATER warmup snapshot produces a DISTINCT revision that names the earlier one as its
//      predecessor (coverage grew), and that revision is a different content address.
//   C  The later revision does not MIX namespaces: every included object and every cited
//      sourceHash belongs to the SECOND snapshot, and the first revision's object ids do not
//      reappear in it (the old extraction is keyed to the old fingerprint and is simply not
//      re-used).
//   D  The first revision remains readable and unchanged after the second is written (an immutable
//      carrier, not a mutable "current preview").
//
// The model is a replay seam: no test spawns a launcher.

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
const { createWarmupRun, readWarmupSnapshot, runWarmupDrain } = await import(mod("packages/quay/src/cli/semantic-warmup.ts"));
const { buildReportPreview, previewStaleness, showReportPreview } = await import(mod("packages/quay/src/report/report-preview.ts"));
const { PREVIEW_LAYOUT, listPreviewRevisionIds } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { readLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));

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
  fs.writeFileSync(path.join(workspaceRoot, "README.md"), "report preview revisions fixture\n");
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "add", "."], { cwd: workspaceRoot });
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "commit", "-q", "-m", "fixture"], { cwd: workspaceRoot });
  created.push(workspaceRoot, tasksDir);
  return { workspaceRoot, tasksDir };
}

const long = (label) =>
  `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

function bodyV1(tag) {
  return [
    "## Proposal",
    long(`${tag} proposal v1`),
    "",
    "## Contract",
    long(`${tag} contract v1`),
    "",
    "## Acceptance Criteria",
    `- [ ] ${long(`${tag} ac v1`)}`,
    "",
    "## Definition of Done",
    long(`${tag} dod v1`),
    "",
  ].join("\n");
}

function bodyV2(tag) {
  return [
    "## Proposal",
    long(`${tag} proposal v1`),
    "",
    "## Contract",
    long(`${tag} contract v2 — the contract text changed after the first snapshot`),
    "",
    "## Acceptance Criteria",
    `- [ ] ${long(`${tag} ac v1`)}`,
    "",
    "## Definition of Done",
    long(`${tag} dod v1`),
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

async function drainOne(workspaceRoot, runId) {
  let calls = 0;
  return runWarmupDrain(workspaceRoot, runId, {
    maxRounds: 1,
    callFn: async (prompt) => {
      calls += 1;
      if (calls === 1) return { ok: true, body: answerFor(requestedIds(prompt)), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
      return { ok: false, body: null, reason: "injected (only the first call answers)", status: 1, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
    },
  });
}

async function drainAll(workspaceRoot, runId) {
  return runWarmupDrain(workspaceRoot, runId, {
    callFn: async (prompt) => ({ ok: true, body: answerFor(requestedIds(prompt)), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0 } }),
  });
}

test("AC3: a post-snapshot task edit marks the preview stale without rewriting it; a later snapshot makes a distinct revision that does not mix namespaces", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rep-prev-rev-");
  const store = createStore(tasksDir);
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: bodyV1("a") }, { commit: false });

  // ── snapshot #1 + a partial drain ───────────────────────────────────────────────────────
  const tasksV1 = taskLikesFromStore(tasksDir);
  const runOne = createWarmupRun({
    root: workspaceRoot,
    tasks: tasksV1,
    runId: "wsw-rev-one",
    batchSize: 1,
    maxConcurrency: 1,
    maxAttempts: 1,
    now: () => new Date("2026-05-01T00:00:00Z"),
  });
  await drainOne(workspaceRoot, runOne.runId);
  const snapOne = readWarmupSnapshot(workspaceRoot, runOne.runId).snapshot;
  assert.ok(snapOne, "snapshot #1 is readable");

  const first = buildReportPreview({ root: workspaceRoot, warmupRunId: runOne.runId, now: () => new Date("2026-05-01T00:00:10Z") });
  assert.equal(first.evaluated, true, `preview #1 evaluated: ${first.reason ?? ""}`);
  const previewOne = first.preview;
  assert.ok(previewOne);
  assert.equal(previewOne.complete, false, "preview #1 is partial");
  assert.ok(previewOne.included.length >= 1, "preview #1 covers the one answered section");
  const firstFile = path.join(workspaceRoot, PREVIEW_LAYOUT.dir, `${previewOne.revisionId}.json`);
  const firstBytes = fs.readFileSync(firstFile, "utf8");
  const firstObjectIds = new Set(previewOne.includedObjectIds);

  // ── A: a task edit after the snapshot makes the preview stale — and does NOT rewrite it ──
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: bodyV2("a") }, { commit: false });
  const tasksV2 = taskLikesFromStore(tasksDir);

  const stale = previewStaleness(previewOne, tasksV2);
  assert.equal(stale.state, "stale", `the edit is a live change: ${stale.reason ?? ""}`);
  assert.equal(stale.evaluated, true);
  assert.ok(stale.changed.length >= 1, "the edited section's frozen identity no longer matches the live store");
  assert.ok(stale.changed.every((id) => typeof id === "string" && id.includes("|")), "a changed identity is the full semantic identity (task|slot#occurrence|fingerprint)");
  assert.equal(fs.readFileSync(firstFile, "utf8"), firstBytes, "the stale preview is NOT rewritten");
  const rereadFirst = showReportPreview(workspaceRoot, { revisionId: previewOne.revisionId });
  assert.equal(rereadFirst.evaluated, true, "the first revision is still readable");
  assert.equal(rereadFirst.preview.revisionId, previewOne.revisionId, "its id is unchanged");
  assert.equal(rereadFirst.preview.warmupSnapshotId, previewOne.warmupSnapshotId, "it still names snapshot #1");
  // Freshness with an UNREADABLE store is `unknown`, never `current` (硬规则 3b).
  assert.equal(previewStaleness(previewOne, null).state, "unknown");

  // ── snapshot #2 (after the edit), drained completely ────────────────────────────────────
  const runTwo = createWarmupRun({
    root: workspaceRoot,
    tasks: tasksV2,
    runId: "wsw-rev-two",
    batchSize: 2,
    maxConcurrency: 2,
    now: () => new Date("2026-05-02T00:00:00Z"),
  });
  const drained = await drainAll(workspaceRoot, runTwo.runId);
  assert.equal(drained.state, "completed", `snapshot #2 drained: ${drained.reason ?? ""}`);
  const snapTwo = readWarmupSnapshot(workspaceRoot, runTwo.runId).snapshot;
  assert.ok(snapTwo);

  const second = buildReportPreview({ root: workspaceRoot, warmupRunId: runTwo.runId, now: () => new Date("2026-05-02T00:00:10Z") });
  assert.equal(second.evaluated, true, `preview #2 evaluated: ${second.reason ?? ""}`);
  const previewTwo = second.preview;
  assert.ok(previewTwo);

  // ── B: a distinct revision that names its predecessor ──────────────────────────────────
  assert.notEqual(previewTwo.revisionId, previewOne.revisionId, "a later snapshot is a distinct revision");
  assert.notEqual(previewTwo.warmupSnapshotId, previewOne.warmupSnapshotId, "the snapshot identity moved with the edit");
  assert.equal(previewTwo.predecessorRevisionId, previewOne.revisionId, "the new revision references the one it grew out of");
  assert.equal(previewTwo.complete, true, `snapshot #2 is fully extracted: ${previewTwo.coverage.covered}/${previewTwo.coverage.eligible}`);
  assert.equal(listPreviewRevisionIds(workspaceRoot).length, 2, "both revisions are stored");

  // ── C: no namespace mixing — every included object / cited hash belongs to snapshot #2 ──
  const snapTwoIdentities = new Set(snapTwo.targets.map((t) => t.identity));
  const snapTwoHashes = new Set(snapTwo.targets.map((t) => t.sourceHash));
  for (const included of previewTwo.included) {
    assert.ok(snapTwoIdentities.has(included.identity), `included identity ${included.identity} is frozen in snapshot #2`);
    assert.ok(firstObjectIds.has(included.objectId) === false, `object ${included.objectId} from snapshot #1 is NOT re-used`);
  }
  for (const item of previewTwo.items) {
    assert.ok(snapTwoHashes.has(item.citation.sourceHash), `citation sourceHash ${item.citation.sourceHash.slice(0, 12)}… is snapshot #2's`);
  }
  assert.equal(previewTwo.citations.invalid.length, 0, "every citation re-derives against snapshot #2");
  assert.deepEqual(previewTwo.omissions, [], "a complete snapshot has no omissions");

  // ── D: the first revision is untouched by the second ───────────────────────────────────
  assert.equal(fs.readFileSync(firstFile, "utf8"), firstBytes, "revision #1 is byte-identical after revision #2 is written");
  const rereadAfter = showReportPreview(workspaceRoot, { revisionId: previewOne.revisionId });
  assert.equal(rereadAfter.preview.warmupRunId, runOne.runId, "revision #1 still belongs to warmup run #1");

  // The stored revision is content-addressed: editing the file by hand makes it unreadable rather
  // than 「a slightly different preview」.
  const secondFile = path.join(workspaceRoot, PREVIEW_LAYOUT.dir, `${previewTwo.revisionId}.json`);
  const doc = JSON.parse(fs.readFileSync(secondFile, "utf8"));
  doc.coverage.covered = 0;
  fs.writeFileSync(secondFile, JSON.stringify(doc, null, 2) + "\n", "utf8");
  const tampered = showReportPreview(workspaceRoot, { revisionId: previewTwo.revisionId });
  assert.equal(tampered.state, "unreadable", "an edited revision does not hash to its id");
  assert.equal(tampered.evaluated, false);

  // Neither preview build moved the formal pointer.
  assert.equal(readLatest(workspaceRoot).state, "absent", "previews never publish a report");
});
