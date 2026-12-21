// @test-group engine
// goal920-prompt-schema-single-definition.test.mjs — WITNESS for
// (task gap-meta-extraction-prompt-schema, GOAL-920).
//
// THE GAP THIS FILE CLOSES: `EXTRACTION_PROMPT_SCHEMA` (section-contract.ts) and
// `TASK_SEMANTIC_PROMPT_SCHEMA` (task-semantic-service.ts) named the SAME prompt/schema namespace
// with DIFFERENT literals. The extraction plane writes every cached extraction under the second,
// while `validateReport`'s `versionsConsistent` arm compared the report against the first — so every
// real report read `evaluated:false` with 「built under a different contract version than this code」
// even when the report, its namespace and the cited cache objects agreed with each other.
//
// THE ARMS (each names the claim it settles):
//   A  ONE DEFINITION — the alias IS the contract constant, and the fingerprint's DEFAULT namespace
//      is the same value: a key built with no explicit `promptSchema` equals the key the extraction
//      plane builds with `TASK_SEMANTIC_PROMPT_SCHEMA`. Two literals would make these two keys
//      differ (a cache split), so the equality is the single-definition contract, not a wording pin.
//   B  A REAL REPORT FROM THE EXTRACTION PLANE VALIDATES — a report whose namespace is the
//      extraction plane's own constant, over a cache seeded the way production seed it, reads
//      `versions.consistent:true` AND `evaluated:true` with `reason:null`. Before the fix this arm
//      was structurally unreachable (the validator's current arm was the OTHER literal).
//   C  THE RETIRED SECOND LITERAL IS REJECTED — a report that declares the namespace the second
//      declaration used to write reads `versions.consistent:false`, `evaluated:false` and the reason
//      names the contract-version mismatch, while `report.namespace` still equals `report.contract`
//      (so the refusal is about the CONTRACT VERSION, never a mixed-namespace artifact). This is the
//      falsification arm: reverting the constant to that literal turns it green and reds the claim.
//
// Zero model calls: the report run is the deterministic inline path, and the cache is seeded through
// the production store writer.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { TASK_SEMANTIC_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/task-semantic-service.ts"));
const { MODEL_NAMESPACE_UNASSIGNED, buildTaskSemanticKeys, workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { createSemanticStore } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { validateReport } = await import(mod("packages/quay/src/report/report-readings.ts"));

/** The literal the removed second declaration wrote. Kept as a NEGATIVE-CONTROL value only: no
 *  production path may produce it again, and a report carrying it must stay rejected (arm C). */
const RETIRED_SECOND_LITERAL = "quay-section-extract-prompt/v1";

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const CONTRACT_BODY = [
  `## Contract\n${long("contract")}\n`,
  `## Acceptance Criteria\n- [ ] ${long("ac")}\n`,
  `## Definition of Done\n${long("dod")}\n`,
].join("\n");
const task = (id) => ({ id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body: CONTRACT_BODY });

function workspace(tag) {
  const root = makeTmpDir(`goal920-prompt-schema-${tag}-`);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  return root;
}

/** The extraction plane's namespace — exactly what the routine / warmup write into every object. */
function extractionNamespace() {
  return {
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
    promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
}

/** Seed the extraction cache the way the production extraction plane writes it. The store is
 *  returned so citation verification can be given the same reader the production caller passes. */
function seed(root, tasks, namespace) {
  const scope = workspaceScopeFor(root);
  const store = createSemanticStore({ root, scope });
  for (const t of tasks) {
    const keys = buildTaskSemanticKeys({ workspaceScope: scope, task: t, ...namespace });
    for (const { section, fingerprint } of keys.sections) {
      store.writeObject({
        fingerprint: fingerprint.key,
        workspaceScope: scope,
        taskId: keys.taskId,
        shape: keys.shape,
        slot: section.slot,
        occurrence: section.occurrence,
        sourceHash: section.sourceHash,
        canonicalizationVersion: namespace.canonicalizationVersion,
        extractionContract: namespace.extractionContract,
        promptSchema: namespace.promptSchema,
        servedModel: namespace.servedModel,
        extractedAt: "2026-12-21T00:00:00.000Z",
        payload: {
          summary: `summary ${keys.taskId} ${section.slot}`,
          claims: [`claim ${keys.taskId} ${section.slot}`],
          entities: [],
          openQuestions: [],
          version: "quay-task-semantic-extract/v1",
        },
      });
    }
  }
  store.rebuildIndex();
  return store;
}

async function runReport(root, tasks, namespace, runId) {
  const prepared = prepareReportRun({ root, tasks, provider: "native", namespace, runId });
  const executed = await executeReportRun({ root, runId: prepared.runId });
  assert.equal(executed.run?.phase, "succeeded", `the fixture report run must succeed — ${executed.error ?? ""}`);
  return prepared;
}

// ── A: the two names are ONE value, and the fingerprint default is that value ─────────────────
test("A the extraction namespace IS the contract constant, and the fingerprint default agrees", () => {
  assert.equal(
    TASK_SEMANTIC_PROMPT_SCHEMA,
    EXTRACTION_PROMPT_SCHEMA,
    "TASK_SEMANTIC_PROMPT_SCHEMA must be an alias of EXTRACTION_PROMPT_SCHEMA, not a second literal",
  );

  const root = workspace("a-identity");
  const t = task("gap-a");
  const scope = workspaceScopeFor(root);
  const common = {
    workspaceScope: scope,
    task: t,
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
  };
  // No explicit `promptSchema` ⇒ the fingerprint's own default. The extraction plane always passes
  // the constant explicitly. Equal keys prove the two spellings are one namespace; while two
  // literals existed they produced two different keys for the SAME section (a split cache).
  const byDefault = buildTaskSemanticKeys(common);
  const byExtractionPlane = buildTaskSemanticKeys({ ...common, promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA });
  assert.deepEqual(
    byExtractionPlane.sections.map(({ fingerprint }) => fingerprint.key),
    byDefault.sections.map(({ fingerprint }) => fingerprint.key),
    "a section must have ONE key whether the extraction namespace is passed explicitly or defaulted",
  );
  assert.ok(byDefault.sections.length > 0, "the fixture task must yield at least one canonical section");
});

// ── B: a real report built on the extraction plane's cache VALIDATES ─────────────────────────
test("B a report under the extraction plane's namespace validates as consistent and evaluated", async () => {
  const root = workspace("b-consistent");
  const tasks = [task("gap-a"), task("gap-b")];
  const namespace = extractionNamespace();
  const store = seed(root, tasks, namespace);
  const prepared = await runReport(root, tasks, namespace, "rep-20261221T000001Z-ps0000");

  const validation = validateReport(root, { runId: prepared.runId, currentTasks: tasks, store });
  assert.equal(validation.state, "ok", `the report must be readable — ${validation.reason ?? ""}`);
  assert.equal(validation.present, true, "the fixture report must be on disk");
  assert.equal(validation.intact, true, "the fixture report must hash to its own reportId");
  assert.equal(validation.snapshot.matchesReport, true, "the frozen snapshot must match the report");
  assert.equal(validation.citations.evaluated, true, `citations must be verifiable — ${validation.citations.reason ?? ""}`);
  assert.deepEqual(validation.citations.invalid, [], "every cited extraction object must resolve");
  assert.equal(
    validation.versions.report.promptSchema,
    validation.versions.current.promptSchema,
    "the report's contract promptSchema must equal the validator's current arm",
  );
  assert.equal(validation.versions.current.promptSchema, TASK_SEMANTIC_PROMPT_SCHEMA);
  assert.equal(validation.versions.consistent, true, "the versions arm MUST be consistent for a real report");
  assert.equal(validation.freshness.state, "current", "the unchanged store must read current");
  assert.equal(validation.evaluated, true, `a real report from the production plane must evaluate — ${validation.reason ?? ""}`);
  assert.equal(validation.reason, null, "an evaluated report must not carry a rejection reason");
});

// ── C: the retired second literal is REJECTED, and the refusal names the contract version ────
test("C a report carrying the retired second literal is rejected by the versions arm", async () => {
  const root = workspace("c-retired");
  const tasks = [task("gap-a")];
  const retiredNamespace = { ...extractionNamespace(), promptSchema: RETIRED_SECOND_LITERAL };
  assert.notEqual(
    EXTRACTION_PROMPT_SCHEMA,
    RETIRED_SECOND_LITERAL,
    "the control only means something while the contract no longer declares the retired literal",
  );
  const store = seed(root, tasks, retiredNamespace);
  const prepared = await runReport(root, tasks, retiredNamespace, "rep-20261221T000002Z-ps0001");

  const validation = validateReport(root, { runId: prepared.runId, currentTasks: tasks, store });
  assert.equal(validation.state, "ok", "the negative-control report is readable; it is the VERSION arm that must reject it");
  assert.equal(validation.versions.report.promptSchema, RETIRED_SECOND_LITERAL);
  // The refusal is about the CONTRACT VERSION, not a mixed namespace: the report's own `namespace`
  // and `contract` blocks agree with each other on the retired literal.
  const reportDoc = JSON.parse(fs.readFileSync(path.join(root, ".quay", "reports", "runs", prepared.runId, "report.json"), "utf8"));
  assert.equal(reportDoc.namespace.promptSchema, RETIRED_SECOND_LITERAL);
  assert.equal(reportDoc.namespace.promptSchema, reportDoc.contract.promptSchema, "the control report must NOT be a mixed-namespace artifact");
  assert.equal(validation.versions.consistent, false, "a report under the retired literal must NOT read as consistent");
  assert.equal(validation.evaluated, false, "an inconsistent report must not be evaluated");
  assert.match(String(validation.reason), /different contract version/, `the refusal must name the contract-version mismatch, got ${JSON.stringify(validation.reason)}`);
});
