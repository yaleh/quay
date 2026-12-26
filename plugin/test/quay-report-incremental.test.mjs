// @test-group engine
// quay-report-incremental.test.mjs — the extraction cache as an INCREMENTAL input to a full report
// (task gap-quay-full-history-report-generation, AC2, GOAL-920 S3).
//
//   A  WARM CACHE   — every unchanged section is a cache HIT: zero misses, zero model work, and the
//                     report's claims come from the cached extraction objects.
//   B  ONE EDIT     — changing ONE character of ONE AC section produces EXACTLY ONE miss (that
//                     section's identity); every other section of the task (and the store) is a hit.
//   C  FULL COVERAGE— a single miss does not shrink the report: the map/reduce plan still covers
//                     EVERY section of the CURRENT full snapshot, and the report carries a cited
//                     item for all of them (the uncached section is carried as a section item — no
//                     invented claim, no omission).
//   D  DELETION     — deleting a task/section leaves a TOMBSTONE fact (never a silent hit), the old
//                     report's citation still reads its object, and validating the old report against
//                     the new store says `stale`/`removed` rather than corrupting the historical report.
//   E  NAMESPACE    — reading the cache under a DIFFERENT served-model namespace is 0 hits / N misses:
//                     contract namespaces are never mixed, and the report resolves the real one.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { buildTaskSemanticKeys, diffSectionKeys, workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { createSemanticStore } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { validateReport } = await import(mod("packages/quay/src/report/report-readings.ts"));
const { resolveExtractionNamespace } = await import(mod("packages/quay/src/report/report-namespace.ts"));
const { readReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { buildReportUnits } = await import(mod("packages/quay/src/report/report-map-reduce.ts"));
const { planMapReduce } = await import(mod("packages/quay/src/report/report-planner.ts"));

const createdDirs = [];
const tmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
};
process.on("exit", () => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const CONTRACT_BODY = bodyOf([
  ["Contract", long("contract")],
  ["Acceptance Criteria", `- [ ] ${long("ac")}`],
  ["Definition of Done", long("dod")],
]);
const FINDING_BODY = bodyOf([
  ["Finding", long("finding")],
  ["AC", `- [ ] ${long("finding ac")}`],
  ["DoD", long("finding dod")],
]);
const task = (id, body, extra = {}) => ({ id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body, ...extra });

function nsOf(root, servedModel = "unassigned") {
  return {
    servedModel,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    scope: workspaceScopeFor(root),
  };
}

function keysOf(root, t, ns) {
  return buildTaskSemanticKeys({
    workspaceScope: ns.scope,
    task: t,
    servedModel: ns.servedModel,
    canonicalizationVersion: ns.canonicalizationVersion,
    extractionContract: ns.extractionContract,
    promptSchema: ns.promptSchema,
  });
}

function seed(root, tasks, ns) {
  const store = createSemanticStore({ root, scope: ns.scope });
  const objects = [];
  for (const t of tasks) {
    const keys = keysOf(root, t, ns);
    for (const { section, fingerprint } of keys.sections) {
      const written = store.writeObject({
        fingerprint: fingerprint.key,
        workspaceScope: ns.scope,
        taskId: keys.taskId,
        shape: keys.shape,
        slot: section.slot,
        occurrence: section.occurrence,
        sourceHash: section.sourceHash,
        canonicalizationVersion: ns.canonicalizationVersion,
        extractionContract: ns.extractionContract,
        promptSchema: ns.promptSchema,
        servedModel: ns.servedModel,
        extractedAt: "2026-12-16T00:00:00.000Z",
        payload: { summary: `summary ${keys.taskId} ${section.slot}`, claims: [`claim ${keys.taskId} ${section.slot}`], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" },
      });
      objects.push({ taskId: keys.taskId, slot: section.slot, occurrence: section.occurrence, fingerprint: fingerprint.key, sourceHash: section.sourceHash, objectId: written.objectId });
    }
  }
  store.rebuildIndex();
  return { store, objects };
}

function run(root, tasks, ns, runId) {
  return (async () => {
    const prepared = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId });
    const result = await executeReportRun({ root, runId: prepared.runId });
    return { prepared, result };
  })();
}

test("A a warm cache answers every section: 0 misses and the report's claims come from the cache", async () => {
  const root = tmp("rep-inc-warm-");
  const ns = nsOf(root);
  const tasks = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  const { objects } = seed(root, tasks, ns);
  const { result } = await run(root, tasks, ns, "rep-warm-1");
  assert.equal(result.run.phase, "succeeded", result.error);
  const coverage = result.report.coverage;
  assert.equal(coverage.sections, objects.length);
  assert.equal(coverage.hit, objects.length, "every section must be a hit");
  assert.equal(coverage.miss, 0);
  assert.equal(coverage.deferred, 0);
  assert.equal(result.report.claims.length, objects.length * 2, "one summary + one claim per cached extraction");
  assert.equal(result.report.claims.every((c) => c.source === "cache" && c.citation.objectId), true);
  assert.equal(result.report.items.every((i) => i.citation.sourceHash), true, "every item is cited");
});

test("B one changed AC character triggers EXACTLY that section's miss", async () => {
  const root = tmp("rep-inc-edit-");
  const ns = nsOf(root);
  const v1 = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  seed(root, v1, ns);

  const v2 = [task("gap-a", CONTRACT_BODY.replace("Acceptance Criteria\n- [ ] ac:", "Acceptance Criteria\n- [ ] ac!")), task("gap-b", FINDING_BODY)];
  const before = keysOf(root, v1[0], ns).sections;
  const after = keysOf(root, v2[0], ns).sections;
  const diff = diffSectionKeys(before, after);
  assert.equal(diff.miss.length, 1, "a one-character AC edit invalidates exactly one section");
  assert.equal(diff.miss[0].section.slot, "ac");
  assert.equal(diff.removed.length, 0);
  assert.equal(diff.added.length, 0);

  const built = buildReportUnits({
    root,
    snapshot: (await import(mod("packages/quay/src/report/report-snapshot.ts"))).freezeTaskReading({ tasks: v2, provider: "native" }, { root }),
    servedModel: ns.servedModel,
    promptSchema: ns.promptSchema,
    extractionContract: ns.extractionContract,
    canonicalizationVersion: ns.canonicalizationVersion,
  });
  assert.equal(built.coverage.sections, 6, "2 tasks × 3 sections");
  assert.equal(built.coverage.miss, 1, "exactly the edited AC section misses");
  assert.equal(built.coverage.hit, 5);
  const miss = built.units.filter((u) => u.state === "miss");
  assert.equal(miss.length, 1);
  assert.equal(miss[0].citation.taskId, "gap-a");
  assert.equal(miss[0].citation.slot, "ac");

  // The full report still covers the whole store; the miss adds ONE section item, not an omission.
  const { result } = await run(root, v2, ns, "rep-edit-1");
  assert.equal(result.run.phase, "succeeded", result.error);
  assert.equal(result.report.coverage.miss, 1);
  assert.equal(result.report.coverage.hit, 5);
  assert.equal(result.report.items.length, 5 * 2 + 1, "5 cached extraction pairs + 1 verbatim section item");
  assert.equal(result.report.claims.length, 10, "no claim is invented for the uncached section");
  const sectionItem = result.report.items.find((i) => i.kind === "section");
  assert.ok(sectionItem, "the uncached section must be carried as a cited section item");
  assert.equal(sectionItem.citation.taskId, "gap-a");
  assert.equal(sectionItem.citation.slot, "ac");
  assert.match(sectionItem.text, /ac!/, "the section item carries the CURRENT (edited) source");
});

test("C one miss does not shrink the plan: every section of the current snapshot is mapped", async () => {
  const root = tmp("rep-inc-plan-");
  const ns = nsOf(root);
  const v1 = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY), task("gap-c", CONTRACT_BODY)];
  seed(root, v1, ns);
  const v2 = [task("gap-a", CONTRACT_BODY.replace("contract:", "contract, one edit:")), task("gap-b", FINDING_BODY), task("gap-c", CONTRACT_BODY)];
  const snapshot = (await import(mod("packages/quay/src/report/report-snapshot.ts"))).freezeTaskReading({ tasks: v2, provider: "native" }, { root });
  const built = buildReportUnits({ root, snapshot, servedModel: ns.servedModel, promptSchema: ns.promptSchema, extractionContract: ns.extractionContract, canonicalizationVersion: ns.canonicalizationVersion });
  const plan = planMapReduce(built.units);
  assert.equal(plan.evaluated, true, plan.reason);
  assert.equal(plan.units, built.coverage.sections, "the plan maps EVERY section, hit or miss");
  const planned = plan.batches.flatMap((b) => b.units.map((c) => c.sourceUnitId));
  assert.equal(new Set(planned).size, built.coverage.sections, "every unit appears in exactly one map batch");
  assert.equal(plan.splits.length, 0, "these sections are small enough not to split");
  const { result } = await run(root, v2, ns, "rep-plan-1");
  assert.equal(result.report.mapReduce.units, built.coverage.sections);
  assert.equal(result.report.tasks.reduce((sum, t) => sum + t.sections.length, 0), built.coverage.sections);
});

test("D a deletion is a TOMBSTONE: no silent hit, historical citation still readable, old report stale", async () => {
  const root = tmp("rep-inc-delete-");
  const ns = nsOf(root);
  const v1 = [task("gap-a", CONTRACT_BODY), task("gap-b", CONTRACT_BODY)];
  const { store, objects } = seed(root, v1, ns);
  const { prepared, result } = await run(root, v1, ns, "rep-del-1");
  assert.equal(result.run.phase, "succeeded", result.error);
  const citedObjects = result.report.claims.map((c) => c.citation.objectId).filter(Boolean);
  assert.equal(citedObjects.length > 0, true);

  // Delete task b: every section of it is tombstoned as a FACT (with its object for citation).
  const tombstoned = objects.filter((o) => o.taskId === "gap-b");
  for (const o of tombstoned) {
    store.tombstone({ fingerprint: o.fingerprint, objectId: o.objectId, taskId: o.taskId, slot: o.slot, occurrence: o.occurrence, reason: "task gap-b deleted" });
  }
  const reappeared = buildTaskSemanticKeys({
    workspaceScope: ns.scope,
    task: task("gap-b", CONTRACT_BODY),
    servedModel: ns.servedModel,
    canonicalizationVersion: ns.canonicalizationVersion,
    extractionContract: ns.extractionContract,
    promptSchema: ns.promptSchema,
  });
  for (const { fingerprint } of reappeared.sections) {
    assert.equal(store.resolve(fingerprint.key).state, "tombstoned", "a deleted section must never read as a hit");
  }

  for (const objectId of citedObjects) {
    const object = store.readCitation(objectId);
    assert.ok(object, `historical citation ${objectId} must remain readable after deletion`);
  }
  assert.equal(readReport(root, prepared.runId).state, "ok", "the old report is retained");

  const v2 = [task("gap-a", CONTRACT_BODY)];
  const stale = validateReport(root, { runId: prepared.runId, currentTasks: v2 });
  assert.equal(stale.freshness.state, "stale");
  assert.deepEqual(stale.freshness.diff.removedTaskIds, ["gap-b"]);
  assert.equal(stale.citations.invalid.length, 0, "the old report still validates against its frozen snapshot");

  // A NEW report over the current store has no gap-b rows at all — the deletion is not resurrected.
  const { result: second } = await run(root, v2, ns, "rep-del-2");
  assert.equal(second.report.tasks.some((t) => t.taskId === "gap-b"), false);
  assert.equal(validateReport(root, { runId: "rep-del-2", currentTasks: v2 }).freshness.state, "current");
});

test("E a different served-model namespace is 0 hits: namespaces are never mixed", async () => {
  const root = tmp("rep-inc-ns-");
  const ns = nsOf(root, "model-a");
  const tasks = [task("gap-a", CONTRACT_BODY)];
  seed(root, tasks, ns);
  const detected = resolveExtractionNamespace(root);
  assert.equal(detected.state, "detected");
  assert.equal(detected.namespace.servedModel, "model-a");
  assert.equal(detected.namespace.promptSchema, EXTRACTION_PROMPT_SCHEMA);

  const other = nsOf(root, "model-b");
  const snapshot = (await import(mod("packages/quay/src/report/report-snapshot.ts"))).freezeTaskReading({ tasks, provider: "native" }, { root });
  const built = buildReportUnits({ root, snapshot, servedModel: other.servedModel, promptSchema: other.promptSchema, extractionContract: other.extractionContract, canonicalizationVersion: other.canonicalizationVersion });
  assert.equal(built.coverage.hit, 0, "a key under another namespace must never hit");
  assert.equal(built.coverage.miss, built.coverage.sections);
});

test("E2 an ambiguous cache is REFUSED, not silently mixed", async () => {
  const root = tmp("rep-inc-ambiguous-");
  const tasks = [task("gap-a", CONTRACT_BODY)];
  seed(root, tasks, nsOf(root, "model-a"));
  seed(root, tasks, nsOf(root, "model-b"));
  const resolution = resolveExtractionNamespace(root);
  assert.equal(resolution.state, "ambiguous");
  assert.match(resolution.reason, /never mixes namespaces/);
  assert.equal(resolution.pairs.length, 2);

  const chosen = resolveExtractionNamespace(root, { servedModel: "model-b" });
  assert.equal(chosen.state, "explicit");
  assert.equal(chosen.namespace.servedModel, "model-b");
  assert.equal(chosen.namespace.promptSchema, EXTRACTION_PROMPT_SCHEMA);
});
