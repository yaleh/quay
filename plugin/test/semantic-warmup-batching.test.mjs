// @test-group engine
// semantic-warmup-batching.test.mjs — AC2 of task gap-quay-semantic-warmup-continuous-drain.
//
// WHAT THIS FILE PROVES:
//   A1 ONE REQUEST FOR TEN SECTIONS — a run with `batch_size=10` sends all 10 requested sections in
//      ONE call (not ten calls), and every section carries its own `id=` header.
//   A2 PER-ITEM MATCHING — an answer is matched by id; the per-item verdicts are independent. One
//      section whose summary is blank and one the answer OMITS are the ONLY ones re-asked.
//   A3 SINGLE-SECTION RETRY — the retry requests carry exactly one section each (never the batch).
//   A4 IMMEDIATE, ATOMIC CACHE — by the time the FIRST retry is issued, every successful item is
//      already durable and resolvable from the store's index: the batch did not hold its answers
//      until the call was over.
//   A5 NAMESPACE BINDING — the cached object carries the served model and the extraction/prompt/
//      canonicalization contract versions the run declared, and a different served model produces a
//      DIFFERENT fingerprint/object for the same section text (the namespace is part of the key).

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const STORE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "semantic-store.ts");
const CONTRACT_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "section-contract.ts");
const SERVICE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "task-semantic-service.ts");

const { createWarmupRun, runWarmupDrain, warmupStatus, readWarmupSnapshot } = await import(pathToFileURL(WARMUP_MODULE).href);
const { createSemanticStore } = await import(pathToFileURL(STORE_MODULE).href);
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION } = await import(pathToFileURL(CONTRACT_MODULE).href);
const { TASK_SEMANTIC_PROMPT_SCHEMA } = await import(pathToFileURL(SERVICE_MODULE).href);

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

function fourSectionBody() {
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
/** A one-section body: only the shape carrier, so it contributes exactly ONE eligible section. */
function oneSectionBody(id) {
  return ["## Contract", `The contract of ${id} explains what must hold before this task may land.`, ""].join("\n");
}
/** Exactly 10 eligible sections: 2 tasks × 4 slots + 2 tasks × 1 slot. */
function tenSectionTasks() {
  return [
    { id: "T-1", title: "task T-1", status: "ready", labels: [], body: fourSectionBody(), updatedAt: 1 },
    { id: "T-2", title: "task T-2", status: "ready", labels: [], body: fourSectionBody(), updatedAt: 2 },
    { id: "T-3", title: "task T-3", status: "ready", labels: [], body: oneSectionBody("T-3"), updatedAt: 3 },
    { id: "T-4", title: "task T-4", status: "ready", labels: [], body: oneSectionBody("T-4"), updatedAt: 4 },
  ];
}

function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}
/** The section descriptors a prompt carries: the short alias, the task id and the slot#occurrence.
 *  The alias is what the answer echoes; the descriptor is what a reader checks it against. */
function sectionsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=(\S+) slot=(\S+) /g)].map((m) => ({ alias: m[1], taskId: m[2], slot: m[3] }));
}
function answerFor(ids, { omit = [], malformed = [] } = {}) {
  return JSON.stringify({
    items: ids
      .filter((id) => !omit.includes(id))
      .map((id) =>
        malformed.includes(id)
          ? { id, summary: "", claims: [], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" }
          : { id, summary: `a reading of ${id}`, claims: ["c1"], entities: ["packages/quay"], openQuestions: [], version: "quay-task-semantic-extract/v1" },
      ),
  });
}

test("A1-A4 — ten sections in one request; only the malformed/missing ones are retried singly, after the rest are cached", async () => {
  const root = makeRoot("wsw-batch-");
  const tasks = tenSectionTasks();
  const store = createSemanticStore({ root });
  const calls = [];
  let firstRetryObservation = null;

  const prompts = [];
  let batchSections = [];
  const callFn = async (prompt) => {
    const ids = idsInPrompt(prompt);
    calls.push(ids);
    prompts.push(prompt);
    if (prompts.length === 1) batchSections = sectionsInPrompt(prompt).map((s2) => `${s2.taskId}|${s2.slot}`);
    // On the FIRST single-section retry, take the observation A4 depends on: what the store can
    // already answer, BEFORE this retry's answer exists.
    if (calls.length === 2 && firstRetryObservation === null) {
      const index = store.readIndex();
      const resolver = store.createResolver(index.index);
      firstRetryObservation = {
        indexState: index.state,
        entries: index.index?.entries.length ?? null,
        resolvable: (index.index?.entries ?? []).filter((e) => resolver(e.fingerprint).state === "hit").length,
      };
    }
    if (ids.length === 1) {
      // The single retry: the section that was MISSING the first time answers correctly now; the
      // one with a blank summary stays malformed.
      const missingOne = calls[0].find((id) => !ids.includes(id)) ?? null;
      void missingOne;
      return { ok: true, body: answerFor(ids, { malformed: calls.length === 3 ? ids : [] }), reason: null, status: 0, usage: { turns: 1, durationMs: 2, costUsd: 0.0001 } };
    }
    // The batch answer: one section malformed (blank summary), one omitted entirely.
    const malformed = [ids[0]];
    const omit = [ids[1]];
    return { ok: true, body: answerFor(ids, { malformed, omit }), reason: null, status: 0, usage: { turns: 1, durationMs: 5, costUsd: 0.0005 } };
  };

  const created = createWarmupRun({ root, tasks, batchSize: 10, maxConcurrency: 1, servedModel: "model-a" });
  const snapshot = readWarmupSnapshot(root, created.runId).snapshot;
  assert.equal(snapshot.counts.eligible, 10, "the fixture offers exactly ten eligible sections");

  const outcome = await runWarmupDrain(root, created.runId, { callFn, store });
  assert.equal(outcome.terminalReason, "snapshot-drained");

  // A1: the first call carried ALL TEN sections; the ten sections with their own id headers.
  assert.equal(calls.length, 3, "one batch call + exactly two single-section retries");
  assert.equal(calls[0].length, 10, "the batch request carried all ten sections");
  assert.equal(new Set(calls[0]).size, 10);
  assert.deepEqual(calls[0], ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10"], "each section carries its own short request id");

  // A3: the retries asked for ONE section each, and only the two rejected identities.
  assert.deepEqual([calls[1].length, calls[2].length], [1, 1], "each retry is a single-section request");
  const retriedSections = [sectionsInPrompt(prompts[1])[0], sectionsInPrompt(prompts[2])[0]].map((s2) => `${s2.taskId}|${s2.slot}`);
  assert.deepEqual(retriedSections.sort(), [batchSections[0], batchSections[1]].sort(), "only the malformed and the missing sections were retried");

  // A4: at the first retry, the 8 successful items were already durable and index-resolvable.
  assert.equal(firstRetryObservation.indexState, "ok");
  assert.equal(firstRetryObservation.entries, 8, "the batch's 8 valid items were written before any retry ran");
  assert.equal(firstRetryObservation.resolvable, 8, "each is resolvable through the rebuilt index (a real cache hit)");

  // A2/A3: per-item verdicts, not a single pass/fail for the call.
  const status = warmupStatus(root, created.runId).document;
  assert.equal(status.completed, 9, "8 from the batch + 1 from a successful retry");
  assert.equal(status.failed, 1, "the blank-summary section exhausted its attempts");
  assert.match(status.failedItems[0].reason, /PAYLOAD_MISSING_SUMMARY/);

  // A5: the cached objects bind the served model and every contract version the run declared.
  const index = store.readIndex();
  assert.equal(index.state, "ok");
  const objects = index.index.entries.map((e) => store.readObject(e.objectId)).filter(Boolean);
  assert.equal(objects.length, 9);
  for (const object of objects) {
    assert.equal(object.servedModel, "model-a");
    assert.equal(object.extractionContract, EXTRACTION_CONTRACT_VERSION);
    assert.equal(object.promptSchema, TASK_SEMANTIC_PROMPT_SCHEMA);
    assert.equal(object.canonicalizationVersion, CANONICALIZATION_VERSION);
  }
  assert.deepEqual(snapshot.contract, {
    servedModel: "model-a",
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  });
});

test("A5 — a different served model produces a DIFFERENT fingerprint and object for the same section", async () => {
  const tasks = tenSectionTasks();
  const roots = [makeRoot("wsw-ns-a-"), makeRoot("wsw-ns-b-")];
  const fingerprints = [];

  for (const [i, root] of roots.entries()) {
    const store = createSemanticStore({ root });
    const callFn = async (prompt) => {
      const ids = idsInPrompt(prompt);
      return { ok: true, body: answerFor(ids), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
    };
    const created = createWarmupRun({ root, tasks, batchSize: 10, maxConcurrency: 1, servedModel: i === 0 ? "model-a" : "model-b" });
    await runWarmupDrain(root, created.runId, { callFn, store });
    const index = store.readIndex();
    const first = store.readObject(index.index.entries[0].objectId);
    fingerprints.push({ fingerprint: first.fingerprint, objectId: first.objectId, servedModel: first.servedModel });
  }

  assert.equal(fingerprints[0].servedModel, "model-a");
  assert.equal(fingerprints[1].servedModel, "model-b");
  assert.notEqual(fingerprints[0].fingerprint, fingerprints[1].fingerprint, "the served model is part of the semantic key");
  assert.notEqual(fingerprints[0].objectId, fingerprints[1].objectId, "different namespaces cannot dedupe into one object");
});

/** A TRUNCATED answer: the first two items are complete, the third is cut mid-JSON. */
function truncatedAnswer(ids) {
  const head = answerFor(ids.slice(0, 2)).slice(0, -2); // drop the closing `]}`
  return `${head}, {"id":"${ids[2]}","summary":"a reading that was cut o`;
}

test("A2 — a TRUNCATED answer keeps every complete item and re-asks only the rest", async () => {
  const root = makeRoot("wsw-batch-trunc-");
  const tasks = tenSectionTasks();
  const store = createSemanticStore({ root });
  const calls = [];
  const callFn = async (prompt) => {
    const ids = idsInPrompt(prompt);
    calls.push(ids);
    const body = ids.length > 1 ? truncatedAnswer(ids) : answerFor(ids);
    return { ok: true, body, reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0.0001 } };
  };
  const created = createWarmupRun({ root, tasks, batchSize: 10, maxConcurrency: 1, servedModel: "model-a" });
  const outcome = await runWarmupDrain(root, created.runId, { callFn, store });
  assert.equal(outcome.terminalReason, "snapshot-drained");
  const status = warmupStatus(root, created.runId).document;
  assert.equal(status.completed, 10, "the two complete items were cached from the truncated answer; the other eight succeeded on their single retry");
  assert.equal(status.failed, 0);
  assert.equal(calls.length, 1 + 8, "the two salvaged items were NOT re-asked; only the eight un-carried sections were");
});
