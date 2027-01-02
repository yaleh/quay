// @test-group engine
// plugin/test/domain-history-task-analysis.test.mjs — AC-1104's WITNESS
// (task gap-domain-history-task-theme-synthesis; GOAL-932 Q4).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// Quay's own task/theme domain synthesis, exercised through the SHARING runtime and through the
// standalone criterion. Every clause below has an arm that can be FALSE:
//
//   1 RUNTIME-EXECUTED   the analyzer is prepared from the APPROVED authority-aware snapshot (Q2
//                        handoff, bound plan) and executed by the SAME `report-service.ts` the claims
//                        analyzer uses; the artifact is read back FROM DISK and re-validated by the
//                        contract. Its five collections, the mechanical comparison and the coverage
//                        boundary are read from that artifact, not from a returned object.
//   2 REPLAY-ZERO-MODEL  the recorded replies replay byte-for-byte (the caller hands the adapter the
//                        fixture's EXACT raw text), two consecutive runs produce the same content
//                        address, and the run reports `modelCalls: 0` with no usage — a replay is not
//                        a model invocation.
//   3 BAD-ANSWER-STOPS   a reply that drops a relation the map pass recorded fails the run by NAME
//                        (`answer-omitted-relation`), publishes no artifact and moves no pointer.
//   4 TASK-ONLY-SCOPE    the scope reading says task-only-interim with `fullGoalEstablished: false`,
//                        the report keeps the five uncollected families `unimported` with NO count,
//                        and the capability document advertises the task-only generator as its OWN
//                        operation while `run`/`publish` stay `unsupported` (a shipped capability is
//                        never widened by an absence of collectors).
//   5 PROVENANCE-LEDGER  the licence determination and the symbol ledger exist, every mapped
//                        destination symbol is real, and the destination carries no verbatim source
//                        line — OR (on a host without the source checkout) the checker says so by
//                        NAME and this file asserts that those are the ONLY not-evaluated arms.
//   6 CHECKER-EXITS-0    `scripts/analysis/domain-history-task-analysis.mjs --check` exits 0 with
//                        every arm pass on a host that carries the source tree.
//   7 CHECKER-CAN-FAIL   the SAME checker exits 1 under each of its three injected control failures,
//                        and the failing arm is the one that was injected (a criterion that cannot
//                        fail is not a measurement).
//   8 EXECUTION-CONTROLS the run's DECLARED controls reach the domain shards: `--no-model-synthesis`
//                        refuses by NAME with zero launches, `--model-retries N` sets the shard's
//                        attempt cap (0 ⇒ one attempt, malformed answer kept on the ledger), and
//                        `--model-max-wall-ms N` stops before the next invocation while `0` stays
//                        unlimited (2026-12-30 refutation C1–C3).
//   9 OUTPUT-CAP-PER-CALL a unit's output cap is the PER-CALL reserve, bounded only by that shard's
//                        own window: the SAME unit is planned at the SAME cap in a 2-unit plan and
//                        an 8-unit plan. Read from the REAL planner (`plan()`), ⛔ not from the
//                        helper — the `reserve / shardCount` division that truncated wesep's units
//                        twice at 40,366 identical tokens lived in the CALL SITE
//                        (task gap-domain-history-shard-output-cap-divides-by-shard-count).
//
// Run: bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs
//      (⛔ no test spawns a model, no test invokes a build, every workspace is an isolated mkdtemp)

import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-task-analysis.mjs");
const FIXTURE_PATH = path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-task-replay.json");
const PROVENANCE_PATH = path.join(REPO_ROOT, "docs", "analysis", "domain-history-thsr-provenance.json");

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const CAP = await import(mod("packages/quay/src/semantic/domain-history/capabilities.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const RMC = await import(mod("packages/quay/src/report/report-model-call.ts"));
const RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
const LP = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const LAYOUT = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(
  mod("packages/quay/src/semantic/section-contract.ts")
);
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const DOMAIN_KIND = "domain-history";
const FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));

// ── isolated workspace + the approved artifact ─────────────────────────────────────────────

function makeWorkspace(tag) {
  const root = makeTmpDir(`q4-${tag}`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  const tasks = FIXTURE.corpus.tasks.map((task) => ({
    id: task.id,
    title: task.title,
    status: task.status,
    labels: task.labels,
    depends_on: task.dependsOn,
    goal_ac: task.goalAc,
    body: task.body,
  }));
  const namespace = {
    servedModel: "unassigned",
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    scope: workspaceScopeFor(root),
  };
  return { root, tasks, namespace, tag };
}

/** Freeze the corpus through the REAL authority-aware snapshot and BIND the Q2 plan — the approved
 *  handoff a real run is prepared from. */
function freezeBoundQ2(workspace) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: workspace.root,
    provider: "native",
    tasks: workspace.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: () => new Date("2026-12-30T00:00:00.000Z"),
  });
  assert.equal(frozen.ok, true, `the Q2 freeze refused: ${JSON.stringify(frozen)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now: () => new Date("2026-12-30T00:00:00.000Z") });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the Q2 plan did not bind: ${JSON.stringify(bound)}`);
  return bound.snapshot;
}

function rawReplies() {
  const replies = new Map();
  for (const unit of FIXTURE.replies.units) replies.set(unit.shardId, unit.raw);
  replies.set(FIXTURE.replies.synthesis.shardId, FIXTURE.replies.synthesis.raw);
  return replies;
}

/** Re-key the recorded replies to the LIVE frozen input address (the recording is `inputHash`-free;
 *  the runtime's replay key is not — that is what stops a recording for another corpus being read as
 *  this run's answer). */
function responsesKeyedTo(inputHash, replies = rawReplies()) {
  const responses = {};
  for (const [shardId, raw] of replies) responses[TA.taskDomainReplayKey(inputHash, shardId)] = raw;
  return responses;
}

function adapterFor(snapshot, responses) {
  const built = TA.createTaskDomainAnalyzer({ snapshot, responses, recordedAt: FIXTURE.recordedAt });
  assert.equal(built.ok, true, `the task analyzer refused to construct: ${JSON.stringify(built)}`);
  return built.value;
}

function registryWith(adapter) {
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, adapter);
  assert.equal(registered.ok, true, `the adapter did not register: ${JSON.stringify(registered)}`);
  return registry;
}

/** prepare (accepts the plan) + execute — the two calls the runtime's own callers make. */
async function runDomain(workspace, replies = rawReplies(), options = {}) {
  // A real caller prepares EVERY run from the SAME approved artifact (a second freeze of unchanged
  // content is a different DOCUMENT — the Q2 binding stamps when it was bound — and the runtime
  // refuses to overwrite an approved input, which is exactly what the next assertion is about).
  const snapshot = options.snapshot ?? freezeBoundQ2(workspace);
  const planAdapter = adapterFor(snapshot, {});
  const frozen = planAdapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozen.ok, true, `the approved input did not freeze: ${JSON.stringify(frozen)}`);
  const plan = planAdapter.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 });
  assert.equal(plan.ok, true, `the accepted plan did not build: ${JSON.stringify(plan)}`);
  const registry = registryWith(adapterFor(snapshot, responsesKeyedTo(frozen.value.inputHash, replies)));
  const prepared = S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: registry,
    domainHandoff: {
      snapshot,
      plan: plan.value,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  const result = await S.executeReportRun({ root: workspace.root, runId: prepared.runId, analyzerAdapters: registry });
  const artifact = RRS.readAnalyzerArtifact(workspace.root, prepared.runId, A.validateDomainArtifact);
  return { snapshot, plan: plan.value, frozen: frozen.value, prepared, result, artifact, manifest: RM.readRun(workspace.root, prepared.runId).run };
}

// ══ 1. RUNTIME-EXECUTED ═════════════════════════════════════════════════════════════════════

test("1a the task analyzer executes through the shared report runtime and its artifact re-derives from disk", async () => {
  const ws = makeWorkspace("runtime");
  const run = await runDomain(ws);
  assert.equal(run.result.run.phase, "succeeded", `the run failed: ${run.result.error}`);
  assert.equal(run.artifact.state, "ok", `the persisted artifact reads ${run.artifact.state}`);
  const document = run.artifact.document;

  // The artifact is the CONTRACT's document, produced by the contract's own validator.
  assert.equal(document.schema, C.DOMAIN_HISTORY_SCHEMA);
  assert.equal(document.contractVersion, C.DOMAIN_HISTORY_CONTRACT_VERSION);
  assert.equal(document.producerVersion, C.DOMAIN_HISTORY_PRODUCER_VERSION);
  assert.equal(C.validateDomainReport(document).ok, true, "the contract re-validates the persisted document");
  assert.equal(C.computeReportHash(document), document.identity.reportHash, "the content address re-derives");
  assert.equal(document.identity.runId, run.prepared.runId);
  assert.equal(document.identity.workspaceScope, run.snapshot.manifest.workspaceScope);

  // The runtime recorded the seam it executed: the APPROVED artifact, the accepted plan, a replay.
  const analyzer = run.manifest.analyzer;
  assert.equal(analyzer.kind, DOMAIN_KIND);
  assert.equal(analyzer.transport.mode, "replay");
  assert.equal(analyzer.accepted.source, "domain-snapshot");
  assert.equal(analyzer.accepted.manifestHash, run.snapshot.manifestHash);
  assert.equal(analyzer.frozenInput.inputHash, run.frozen.inputHash);
  assert.deepEqual(analyzer.plan.shards.map((shard) => shard.kind), ["map", "map", "reduce"], "two units and one global pass");

  // The five collections + the mechanical comparison, read FROM THE ARTIFACT.
  const taskIds = document.taskSemantics.items.map((item) => item.taskId);
  assert.deepEqual(taskIds, FIXTURE.expected.taskSemantics.taskIds);
  assert.equal(document.themes.items.length, FIXTURE.expected.themes.count, "sixteen many-label themes");
  assert.equal(document.relations.items.length, FIXTURE.expected.relations.items.length);
  assert.equal(document.developments.items.length, FIXTURE.expected.developments.count);
  const mechanical = document.openItems.items.filter((item) => item.provenance.evidenceType === "mechanical");
  const proposed = document.openItems.items.filter((item) => item.provenance.evidenceType === "proposed");
  assert.deepEqual(mechanical.map((item) => item.subject.subjectId).sort(), FIXTURE.expected.openItems.mechanical.map((entry) => entry.taskId).sort());
  assert.equal(proposed.length, FIXTURE.expected.openItems.proposed.reduce((sum, entry) => sum + entry.count, 0));

  // The frozen row WINS the disagreement, and the comparison is three-valued.
  assert.equal(document.comparison.state, "disagree");
  const disagreeing = document.comparison.fields.filter((field) => field.state === "disagree").map((field) => field.field);
  assert.deepEqual(disagreeing, FIXTURE.expected.comparison.disagreeing.map((taskId) => `status:${taskId}`));
  const frozenTask = document.taskSemantics.items.find((item) => item.taskId === "gap-domain-c");
  const field = document.comparison.fields.find((candidate) => candidate.field === "status:gap-domain-c");
  assert.equal(field.left.value, frozenTask.status.value, "the comparison's frozen side is the frozen row");
  assert.notEqual(field.left.value, field.right.value, "the model's claim did not overwrite the record");

  // Domain structure is FIRST-CLASS: no claims string anywhere in the bytes.
  assert.equal("claims" in document, false);
  assert.equal(JSON.stringify(document).includes('"claims"'), false);

  // Every semantic payload sits in a named field.
  for (const theme of document.themes.items) {
    assert.ok(typeof theme.title === "string" || typeof theme.summary === "string", `theme ${theme.themeId} carries no payload`);
    assert.ok(theme.members.length > 0);
  }
  for (const relation of document.relations.items) {
    assert.equal(typeof relation.note, "string");
    assert.ok(relation.note.length > 0);
  }
});

test("1b the item authority distinguishes interpretation from mechanical fact", async () => {
  const ws = makeWorkspace("authority");
  const run = await runDomain(ws);
  assert.equal(run.result.run.phase, "succeeded", run.result.error);
  const document = run.artifact.document;
  // A replay made ZERO model calls, so the document may not claim model-authored payload: the
  // analysis says synthesis none / modelCalls 0 and no item is typed `model`.
  assert.equal(document.analysis.synthesis, "none");
  assert.equal(document.analysis.modelCalls, 0);
  const modelItems = ["themes", "relations", "developments", "openItems"].flatMap((name) =>
    document[name].items.filter((item) => item.provenance.evidenceType === "model"),
  );
  assert.deepEqual(modelItems, [], "a zero-model report must not carry model-typed payload");
  // Proposed items name their producer; mechanical items name none (a field delta has no producer).
  for (const name of ["themes", "relations", "developments"]) {
    for (const item of document[name].items) {
      assert.equal(item.provenance.evidenceType, "proposed", `${name} item ${JSON.stringify(item.themeId ?? item.relationId ?? item.developmentId)}`);
      assert.equal(item.provenance.producerId, TA.TASK_DOMAIN_PRODUCER_ID);
    }
  }
  for (const item of document.openItems.items.filter((entry) => entry.provenance.evidenceType === "mechanical")) {
    assert.equal(item.provenance.producerId, null, "a mechanical reading names no producer");
    assert.equal(item.provenance.rawReplyHash, null);
  }
  // taskSemantics is a mechanical PROJECTION of the frozen rows, with per-field authority.
  for (const item of document.taskSemantics.items) {
    assert.ok(["ref", "worktree", "collector", "mixed", "unknown"].includes(item.status.authority));
    assert.ok(Array.isArray(item.evidence) && item.evidence.length > 0, "a task reading cites its frozen spans");
  }
});

// ══ 2. REPLAY-ZERO-MODEL ════════════════════════════════════════════════════════════════════

test("2a a recorded reply replays BYTE-FOR-BYTE through the caller port, and two runs agree", async () => {
  const replies = rawReplies();
  const probeWorkspace = makeWorkspace("replay-probe");
  const snapshot = freezeBoundQ2(probeWorkspace);
  const adapter = adapterFor(snapshot, {});
  const frozen = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozen.ok, true);
  const plan = adapter.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  assert.equal(plan.ok, true);

  // THE CALLER PORT: the adapter answers with the fixture's EXACT bytes, and says it invoked nothing.
  const replayed = adapterFor(snapshot, responsesKeyedTo(frozen.value.inputHash, replies));
  // The reduce's answer is judged against the MATERIAL ITS PROMPT PRINTED, so the direct calls below
  // carry the answers the runtime would hand it (`{answers}`) — the same view the prompt is built from.
  const answersSoFar = new Map();
  for (const shard of plan.value.shards) {
    const request = replayed.requestFor(shard, frozen.value, { answers: answersSoFar });
    const answer = await replayed.call(request);
    assert.equal(answer.text, replies.get(shard.shardId), `shard ${shard.shardId} was not replayed byte-for-byte`);
    assert.equal(answer.invocations, 0, "a replay is not a model invocation");
    assert.equal(answer.servedModel, null, "a replay names no model");
    const decoded = replayed.decode(shard, frozen.value, answer.text, { answers: answersSoFar });
    assert.equal(decoded.ok, true, `the recorded reply did not decode: ${JSON.stringify(decoded)}`);
    assert.match(decoded.value.digest, /^[0-9a-f]{64}$/);
    answersSoFar.set(shard.shardId, decoded.value.payload);
  }

  // TWO full runs on ONE workspace (the same scope, two run ids): the READINGS must be identical,
  // and the second run may reuse the shards the first one wrote — both are zero-model.
  const ws = makeWorkspace("replay-run");
  const first = await runDomain(ws, replies);
  const second = await runDomain(ws, replies, { snapshot: first.snapshot });
  assert.equal(first.result.run.phase, "succeeded", first.result.error);
  assert.equal(second.result.run.phase, "succeeded", second.result.error);
  for (const run of [first, second]) {
    assert.equal(run.manifest.progress.modelCalls, 0);
    assert.equal(run.manifest.usage.actual, null, "a replay has no model usage to report");
  }
  assert.equal(first.manifest.analyzer.shards.replayed, 3);
  assert.equal(first.manifest.analyzer.shards.reused, 0);
  assert.equal(second.manifest.analyzer.shards.reused, 3, "the second run must find the shards the first one wrote");
  // DETERMINISM, stated precisely: the identity block legitimately differs (it names the run), so the
  // claim is that the READINGS are identical for the same recording, corpus and scope.
  const readings = (document) => {
    const copy = JSON.parse(JSON.stringify(document));
    delete copy.identity;
    return copy;
  };
  assert.deepEqual(readings(first.artifact.document), readings(second.artifact.document), "two replays of one recording produced different readings");
  assert.equal(first.artifact.document.identity.workspaceScope, first.snapshot.manifest.workspaceScope);
  assert.notEqual(first.artifact.document.identity.reportHash, second.artifact.document.identity.reportHash, "each run is its own document (the identity names the run)");
});

test("2b a reply recorded against ANOTHER corpus is refused by name", async () => {
  const ws = makeWorkspace("corpus-drift");
  const snapshot = freezeBoundQ2(ws);
  const changed = FIXTURE.corpus.tasks.map((task) =>
    task.id === "gap-domain-a" ? { ...task, body: `${task.body}\nA LATER EDIT THAT THE RECORDING NEVER SAW.\n` } : task,
  );
  const drifted = SNAP.freezeDomainHistorySnapshot({
    root: ws.root,
    provider: "native",
    tasks: changed.map((task) => ({ id: task.id, title: task.title, status: task.status, labels: task.labels, depends_on: task.dependsOn, goal_ac: task.goalAc, body: task.body })),
    carrier: null,
    tasksDir: null,
    now: () => new Date("2026-12-30T00:00:00.000Z"),
  });
  assert.equal(drifted.ok, true);
  const adapter = adapterFor(drifted.snapshot, {});
  const frozen = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(drifted.snapshot));
  assert.equal(frozen.ok, true);
  const plan = adapter.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  assert.equal(plan.ok, true);
  const unit = plan.value.shards.find((shard) => shard.kind === "map");
  const decoded = adapter.decode(unit, frozen.value, repliesFor(frozen.value.inputHash).get(unit.shardId));
  assert.equal(decoded.ok, false);
  assert.equal(decoded.code, "answer-corpus-drift", `the drifted corpus produced ${JSON.stringify(decoded.code)}`);
  // The snapshot it was constructed from is untouched by the second freeze.
  assert.notEqual(snapshot.manifestHash, drifted.snapshot.manifestHash);

  function repliesFor(inputHash) {
    return { get: (shardId) => responsesKeyedTo(inputHash)[TA.taskDomainReplayKey(inputHash, shardId)] };
  }
});

// ══ 3. BAD-ANSWER-STOPS ═════════════════════════════════════════════════════════════════════

test("3a a dropped relation fails the run by NAME and publishes nothing", async () => {
  const ws = makeWorkspace("bad-answer");
  const replies = rawReplies();
  const synthesis = JSON.parse(replies.get(FIXTURE.replies.synthesis.shardId));
  synthesis.relations = synthesis.relations.slice(1); // drop the first relation a unit recorded
  replies.set(FIXTURE.replies.synthesis.shardId, JSON.stringify(synthesis));
  const run = await runDomain(ws, replies);
  assert.equal(run.result.run.phase, "failed");
  assert.match(String(run.result.error), /^answer-omitted-relation:/, `the run failed with ${JSON.stringify(run.result.error)}`);
  assert.equal(run.artifact.state, "absent", "an invalid synthesis published an artifact");
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).state, "absent", "an invalid synthesis moved the domain pointer");
  assert.equal(fs.existsSync(path.join(ws.root, ".quay", "reports", "latest.json")), false, "the claims pointer was written by a domain run");
});

// ══ 4. TASK-ONLY-SCOPE ══════════════════════════════════════════════════════════════════════

test("4a task-only coverage is stated, and no uncollected family is counted", async () => {
  const ws = makeWorkspace("scope");
  const run = await runDomain(ws);
  assert.equal(run.result.run.phase, "succeeded", run.result.error);
  const document = run.artifact.document;
  const bySource = new Map(document.coverage.map((entry) => [entry.source, entry]));
  assert.equal(bySource.get("task").state, "evaluated-nonzero");
  assert.equal(bySource.get("task").recordCount, document.taskSemantics.items.length);
  for (const source of ["goal", "commit", "event", "attempt", "session-ref"]) {
    const row = bySource.get(source);
    assert.ok(row, `coverage carries no row for ${source}`);
    assert.equal(row.state, "unimported", `${source} reads ${row.state} — an uncollected family may not read evaluated-zero`);
    assert.equal(row.recordCount, null, `${source} carries a count — an unread family has none`);
    assert.ok(row.diagnostics.some((line) => line.includes("task-only-interim")), `${source} carries no task-only diagnostic`);
  }

  // The declaration says the same thing, from ONE home.
  const scope = TA.describeTaskOnlyScope();
  assert.equal(scope.ok, true);
  assert.equal(scope.value.scope, "task-only-interim");
  assert.deepEqual(scope.value.evaluatedFamilies, ["task"]);
  assert.equal(scope.value.fullGoalEstablished, false);
  assert.deepEqual(CAP.taskOnlyScopeReading().reading, scope.value, "the analyzer and the capability probe disagree about the boundary");
  const widened = TA.describeTaskOnlyScope({ evaluatedFamilies: ["task", "goal"] });
  assert.equal(widened.ok, false);
  assert.equal(widened.code, "answer-fabricated-coverage");

  // The SHIPPING capability document is unchanged: the domain generator is still not shipped.
  const caps = CAP.buildCapabilitiesDocument();
  assert.equal(caps.ok, true);
  const domain = caps.document.kinds.find((kind) => kind.kind === DOMAIN_KIND);
  assert.equal(domain.operations.find((operation) => operation.operation === "run").state, "unsupported");
  assert.equal(A.dispatchAnalyzerAdapter(A.shippingAnalyzerAdapters(), DOMAIN_KIND).ok, false, "the SHIPPING registry must carry no domain adapter");
});

// ══ 5. PROVENANCE-LEDGER ════════════════════════════════════════════════════════════════════

test("5a the provenance ledger is complete and its licence determination is stated", () => {
  const ledger = JSON.parse(fs.readFileSync(PROVENANCE_PATH, "utf8"));
  assert.equal(ledger.licenseDetermination.state, "incompatible-for-verbatim-text");
  assert.equal(ledger.licenseDetermination.notGuessedFromOwnership, true);
  assert.equal(ledger.licenseDetermination.verbatimPolicy.reusedText, "none");
  assert.ok(ledger.source.license !== ledger.destination.license, "the two licences differ, which is why verbatim reuse was refused");
  assert.ok(Array.isArray(ledger.symbols) && ledger.symbols.length >= 8, "the ledger names every adapted behaviour");
  const modules = new Map([
    ["packages/quay/src/semantic/domain-history/task-prompts.ts", TP],
    ["packages/quay/src/semantic/domain-history/task-codec.ts", TC],
    ["packages/quay/src/semantic/domain-history/task-analyzer.ts", TA],
  ]);
  for (const mapping of ledger.symbols) {
    const module = modules.get(mapping.destinationFile);
    assert.ok(module, `the ledger names an unknown destination file ${mapping.destinationFile}`);
    assert.equal(mapping.disposition, "adapted");
    assert.equal(mapping.expression, "re-implemented");
    const names = String(mapping.destinationSymbol).split(",").map((entry) => entry.trim());
    assert.ok(names.some((name) => name in module), `${mapping.destinationFile} exports no ${mapping.destinationSymbol}`);
  }
});

// ══ 6. CHECKER-EXITS-0 / 7. CHECKER-CAN-FAIL ════════════════════════════════════════════════

const SOURCE_DEPENDENT = new Set(["SOURCE-LEDGER", "VERBATIM-FREE"]);

function runChecker(extra = []) {
  const result = spawnSync(process.execPath, [CHECKER, "--check", "--json", ...extra], { encoding: "utf8", timeout: 240_000 });
  let report = null;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    report = null;
  }
  return { status: result.status, report, stderr: result.stderr };
}

test("6a the criterion passes, or names the absent source tree as the ONLY not-evaluated input", () => {
  const run = runChecker();
  assert.ok(run.report, `the checker produced no JSON (status ${run.status}): ${run.stderr.slice(0, 400)}`);
  const failed = run.report.arms.filter((arm) => arm.state === "fail");
  assert.deepEqual(failed.map((arm) => arm.arm), [], `the criterion failed: ${failed.map((arm) => arm.detail).join(" | ")}`);
  const notEvaluated = run.report.arms.filter((arm) => arm.state === "not-evaluated");
  for (const arm of notEvaluated) {
    assert.ok(SOURCE_DEPENDENT.has(arm.arm), `${arm.arm} is not-evaluated for a reason other than the absent source tree: ${arm.detail}`);
    assert.match(arm.detail, /SOURCE-TREE-ABSENT/);
  }
  if (notEvaluated.length === 0) {
    assert.equal(run.status, 0, "every arm passed, so the criterion must exit 0");
    assert.equal(run.report.verdict, "pass");
    assert.ok(run.report.arms.length >= 12, `the criterion carries ${run.report.arms.length} arm(s)`);
    assert.ok(run.report.arms.some((arm) => arm.arm === "REPLAY"));
    assert.ok(run.report.arms.some((arm) => arm.arm === "ADVERSARIAL"));
  } else {
    assert.equal(run.status, 3, "an absent input is NOT-EVALUATED (exit 3), never a pass");
    assert.equal(run.report.verdict, "not-evaluated");
  }
});

test("7a each injected control failure turns its OWN arm red", () => {
  const cases = [
    ["citation", "CITATION"],
    ["semantic-field", "CONTROL-SEMANTIC-FIELD"],
    ["provenance", "PROVENANCE"],
  ];
  const baseline = runChecker();
  assert.ok(baseline.report, "the baseline checker run produced no JSON");
  const baselineFailing = new Set(baseline.report.arms.filter((arm) => arm.state === "fail").map((arm) => arm.arm));
  for (const [injection, expectedArm] of cases) {
    const injected = runChecker(["--inject-control-failure", injection]);
    assert.ok(injected.report, `the ${injection} injection produced no JSON`);
    assert.equal(injected.status, 1, `injecting ${injection} must turn the criterion red`);
    const failing = injected.report.arms.filter((arm) => arm.state === "fail").map((arm) => arm.arm);
    for (const arm of failing) assert.equal(arm, expectedArm, `injecting ${injection} also broke ${arm}`);
    assert.ok(failing.includes(expectedArm), `injecting ${injection} did not break ${expectedArm}`);
    assert.equal(failing.length, 1, `injecting ${injection} broke ${failing.length} arms: ${failing.join(", ")}`);
    assert.equal(baselineFailing.has(expectedArm), false, `the baseline already fails ${expectedArm}`);
  }
});

// ══ 9. GENERATION (production-shaped, reachable, zero live calls) ════════════════════════════

test("9a the runtime's DEFAULT registry carries the generator, and it runs with an injected caller", async () => {
  const ws = makeWorkspace("generation");
  const snapshot = freezeBoundQ2(ws);
  const source = S.domainSnapshotFrozenSource(snapshot);

  // The generator is REGISTERED (a per-run factory), not constructed by this test.
  const shipped = S.defaultAnalyzerAdapters();
  const resolved = A.resolveAnalyzerAdapter(shipped, DOMAIN_KIND, source);
  assert.equal(resolved.ok, true, `the default registry did not resolve the generator: ${JSON.stringify(resolved)}`);
  assert.equal(resolved.value.implementation, "model", "a shipping generator is a MODEL transport, not a recorded replay");
  assert.equal(resolved.value.transport.mode, "model");
  assert.equal(resolved.value.call, null, "the shipping generator carries no caller of its own — the run supplies one");
  // ⛔ 「registered」 is not 「runs over anything」: without the run's approved artifact it refuses by name.
  const withoutArtifact = A.resolveAnalyzerAdapter(shipped, DOMAIN_KIND, null);
  assert.equal(withoutArtifact.ok, false);
  assert.equal(withoutArtifact.code, "source-required");
  assert.equal(A.dispatchAnalyzerAdapter(shipped, DOMAIN_KIND).code, "source-required", "⛔ `unregistered-kind` would say the generator does not exist");

  const frozen = resolved.value.buildFrozenInput(source);
  assert.equal(frozen.ok, true);
  const plan = resolved.value.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  assert.equal(plan.ok, true);
  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: ws.namespace,
    analyzerKind: DOMAIN_KIND,
    domainHandoff: {
      snapshot,
      plan: plan.value,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  // An INJECTED caller: the recorded bytes, announced as no invocation ⇒ zero live model calls.
  const replies = rawReplies();
  let served = 0;
  const fakeCall = async (request) => {
    served += 1;
    const shardId = String(request.id).slice(String(request.id).indexOf(":") + 1);
    return { text: replies.get(shardId) ?? null, attempts: 1, invocations: 0, reused: false, servedModel: null, terminal: "ok" };
  };
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fakeCall });
  assert.equal(result.run.phase, "succeeded", result.error);
  const manifest = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(manifest.analyzer.transport.mode, "model");
  assert.equal(manifest.progress.modelCalls, 0, "the injected caller invoked no model");
  assert.equal(served, 3, "every planned shard was answered through the caller port");
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok");
  assert.equal(artifact.document.themes.items.length, FIXTURE.expected.themes.count, "the generated document is the same synthesis");
  assert.equal(artifact.document.relations.items.length, FIXTURE.expected.relations.items.length);
});

test("9b the shard store keeps the COMPLETE raw reply, byte for byte", async () => {
  const ws = makeWorkspace("raw-reply");
  const run = await runDomain(ws);
  assert.equal(run.result.run.phase, "succeeded", run.result.error);
  const shardDir = path.join(ws.root, ".quay", "reports", "analyzers", DOMAIN_KIND, "shards");
  const files = fs.readdirSync(shardDir).filter((name) => name.endsWith(".json"));
  assert.equal(files.length, 3);
  const replies = rawReplies();
  for (const name of files) {
    const record = JSON.parse(fs.readFileSync(path.join(shardDir, name), "utf8"));
    assert.equal(record.rawText, replies.get(record.shardId), `shard ${record.shardId} did not retain the reply bytes it decoded`);
    assert.match(record.digest, /^[0-9a-f]{64}$/);
  }
});

// ══ 10. SYNTHESIS SEES ITS MAP OUTPUTS (S2) ═════════════════════════════════════════════════

test("10a the reduce prompt carries the map readings, so a re-stated map relation changes its bytes", () => {
  const ws = makeWorkspace("sees-map");
  const snapshot = freezeBoundQ2(ws);
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const units = TP.planTaskUnits(FIXTURE.corpus.tasks.map((task) => task.id));
  const answersOf = () =>
    units.map((unit) => {
      const decoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: rawReplies().get(unit.shardId) });
      assert.equal(decoded.ok, true, JSON.stringify(decoded));
      return { unitId: unit.unitId, taskIds: unit.taskIds, answer: decoded.value };
    });
  const base = TP.taskSynthesisPrompt({ corpus, inputHash: "probe", units: answersOf() });
  assert.match(base, /the runtime task builds on the frozen corpus/, "the global prompt must print the unit relation notes it is asked to reduce");
  const edited = answersOf();
  edited[0].answer.relations[0].note = "the OPPOSITE of what this unit recorded";
  const changed = TP.taskSynthesisPrompt({ corpus, inputHash: "probe", units: edited });
  assert.notEqual(changed, base, "a re-stated MAP relation left the global prompt byte-identical — the synthesis never sees its units");
  const digestOf = (prompt) => JSON.parse(prompt.slice(0, prompt.indexOf("\n}\n") + 2)).corpusDigest;
  assert.notEqual(digestOf(changed), digestOf(base), "the binding must move with the map material it covers");
});

// ══ 11. SEMANTIC PRESERVATION (S1 / S3 / S5 / S6) ═══════════════════════════════════════════

test("11a both sides, the stated note and the citation set are judged; a non-object reply is not unwrapped", () => {
  const ws = makeWorkspace("preservation");
  const snapshot = freezeBoundQ2(ws);
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const units = TP.planTaskUnits(FIXTURE.corpus.tasks.map((task) => task.id));
  const answers = units.map((unit) => {
    const decoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: rawReplies().get(unit.shardId) });
    assert.equal(decoded.ok, true);
    return { unitId: unit.unitId, taskIds: unit.taskIds, answer: decoded.value };
  });
  const judge = (mutate) => {
    const payload = JSON.parse(rawReplies().get(FIXTURE.replies.synthesis.shardId));
    mutate(payload);
    return TC.decodeSynthesisAnswer({ shardId: "task:synthesis", corpus, units: answers, text: JSON.stringify(payload) });
  };

  // S1 — the same side's citation repeated is NOT a second side.
  const duplicated = judge((payload) => {
    const cross = payload.relations.find((relation) => relation.from === "gap-domain-d" && relation.to === "gap-domain-f");
    cross.evidence = [cross.evidence[0], { ...cross.evidence[0] }];
  });
  assert.equal(duplicated.ok, false);
  assert.equal(duplicated.code, "answer-multi-evidence-missing", `a duplicated side read as ${duplicated.code}`);

  // S3 — a unit relation re-stated (note or citations) by the reduce is a DIFFERENT claim.
  const reworded = judge((payload) => { payload.relations[0].note = "the OPPOSITE of what the unit recorded"; });
  assert.equal(reworded.ok, false);
  assert.equal(reworded.code, "answer-relation-drift", `a re-worded relation read as ${reworded.code}`);
  const recitation = judge((payload) => {
    const first = payload.relations[0];
    first.evidence = [first.evidence[1], { ...first.evidence[1] }];
  });
  assert.equal(recitation.ok, false);
  assert.equal(recitation.code, "answer-relation-drift", `a re-cited relation read as ${recitation.code}`);

  // S5 — an array-wrapped object and a reply carrying a second document are NOT answers.
  const unit = units[0];
  const wrapped = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: `[${rawReplies().get(unit.shardId)}]` });
  assert.equal(wrapped.ok, false);
  assert.equal(wrapped.code, "answer-not-an-object", `a list-wrapped reply read as ${wrapped.code}`);
  const twoDocs = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: `${rawReplies().get(unit.shardId)}{"truncated":` });
  assert.equal(twoDocs.ok, false);
  assert.equal(twoDocs.code, "answer-malformed-json", `a reply carrying a second document read as ${twoDocs.code}`);

  // S6 — the endpoint a reply-local theme KEY resolves to IS the theme's own published id.
  const themeKey = FIXTURE.expected.themes.items[0].key;
  const publishedId = `theme:${crypto.createHash("sha256").update(themeKey).digest("hex").slice(0, 16)}`;
  assert.equal(TC.themeSubject(themeKey, null).subjectId, publishedId);
  assert.equal(TC.themeSubject(themeKey, null).localId, publishedId);
  assert.equal(TA.themeIdOf(themeKey), publishedId);
});

// ══ 12. CAPABILITY SURFACE ══════════════════════════════════════════════════════════════════

test("12a the capability document advertises the task-only generator as its OWN operation", () => {
  const caps = CAP.buildCapabilitiesDocument();
  assert.equal(caps.ok, true);
  const domain = caps.document.kinds.find((kind) => kind.kind === DOMAIN_KIND);
  const op = (name) => domain.operations.find((operation) => operation.operation === name)?.state;
  assert.equal(op("run-task-only"), "implemented", "the shipped task-only generator must be readable as a capability");
  // ⛔ and the FULL domain analysis is still refused: five of six families have no collector.
  assert.equal(op("run"), "unsupported");
  assert.equal(op("publish"), "unsupported");
  const taskRow = domain.sources.find((row) => row.source === "task");
  assert.equal(taskRow.state, "unimported", "the FULL document still collects no family — the task-only slice is a separate operation");
  // The runtime's registry is not the capability document: one is per-run binding, the other a claim.
  assert.equal(A.dispatchAnalyzerAdapter(S.defaultAnalyzerAdapters(), DOMAIN_KIND).code, "source-required");
});

// ══ 14. THE PRODUCTION HOST BOUNDARY ════════════════════════════════════════════════════════
//
// Independent Q4 refutation (2026-12-30): the shipping caller sent the host `--kind analyzer-shard`
// while `report-model-host.ts` accepts only `map|reduce`, so a real domain run was refused with exit
// 2 BEFORE any profile/model was resolved; and the host's claims codec refused a valid domain answer
// (`the payload has no claims array`). Faking `options.call` proves neither: it bypasses the host.
//
// The three tests below close that by exercising the SAME boundary production uses:
//   · the REAL host script, as a PROCESS (its own argv parsing, launcher resolution, stream-json
//     parser and result decoder), with a FAKE launcher that prints a canned stream — ⛔ zero live
//     model calls (the launcher is a generated script answering from the recorded fixture);
//   · the shipping CALLER (`createAnalyzerModelCall`) over that process;
//   · the shipping RUNTIME (`executeReportRun`) with NO recorded replies, NO injected caller and NO
//     injected spawn — only the host script path is pinned to THIS checkout (the installed plugin
//     root inside a worktree resolves to the main checkout, whose host may predate this change).

const HOST_SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "report-model-host.ts");
const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", HOST_SCRIPT];

/** A generated LAUNCHER (what `profiles.yml` would name) that answers the shard id it is asked for
 *  from the recorded fixture, as a real `stream-json` result event. `claims:true` answers the
 *  legacy claims shape instead — the anti-rollback control. */
function makeFakeLauncher(root, { claims = false } = {}) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  const script = path.join(root, "fake-launcher.mjs");
  fs.writeFileSync(
    script,
    [
      "#!/usr/bin/env node",
      'import fs from "node:fs";',
      "const prompt = fs.readFileSync(0, \"utf8\");",
      `const ANSWER = ${JSON.stringify(claims ? JSON.stringify({ claims: [{ text: "ledger text", unitId: "u1" }] }) : null)};`,
      `const FIXTURE = ${JSON.stringify(FIXTURE_PATH)};`,
      "let answer = ANSWER;",
      "if (answer === null) {",
      "  const fixture = JSON.parse(fs.readFileSync(FIXTURE, \"utf8\"));",
      "  const match = /\"shardId\"\\s*:\\s*\"([^\"]+)\"/.exec(prompt);",
      "  const shardId = match ? match[1] : null;",
      "  const recorded = shardId === fixture.replies.synthesis.shardId",
      "    ? fixture.replies.synthesis",
      "    : fixture.replies.units.find((unit) => unit.shardId === shardId);",
      "  if (!recorded) { process.stderr.write(`fake launcher: no recorded reply for ${JSON.stringify(shardId)}\\n`); process.exit(9); }",
      "  answer = recorded.raw;",
      "}",
      "process.stdout.write(JSON.stringify({",
      '  type: "result", subtype: "success", is_error: false, result: answer, num_turns: 1,',
      '  duration_ms: 1, total_cost_usd: 0.0001,',
      '  modelUsage: { "fixture-model-1": { input_tokens: 11, output_tokens: 22 } },',
      '  usage: { input_tokens: 11, output_tokens: 22 },',
      '}) + "\\n");',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.chmodSync(script, 0o755);
  fs.writeFileSync(
    path.join(root, ".quay", "profiles.yml"),
    [
      "version: 1",
      "profiles:",
      "  llm-default:",
      `    launcher: ${script}`,
      "    model: fixture-model-1",
      "    bare: false",
      "    auth: key",
      "roles:",
      "  report-synthesizer:",
      "    profile: llm-default",
      "    name: q4-fake-synthesizer",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(root, ".claude", "launch.settings.json"), JSON.stringify({ env: {} }), "utf8");
  return script;
}

/** The analyzer's OWN request for one planned shard, produced by the shipping codec/prompt path —
 *  ⛔ not a hand-built stub, so the kind/level fields the host needs are the ones it really sends. */
function shardRequest(snapshot, shardId) {
  const instance = TA.createTaskDomainAnalyzer({ snapshot, transport: "model" });
  assert.equal(instance.ok, true);
  const frozen = instance.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozen.ok, true);
  const plan = instance.value.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  assert.equal(plan.ok, true);
  const shard = plan.value.shards.find((entry) => entry.shardId === shardId);
  assert.ok(shard, `the plan carries no shard ${shardId}`);
  return { adapter: instance.value, request: instance.value.requestFor(shard, frozen.value) };
}

test("13a the REAL host answers domain shards in raw mode, and its claims codec stays off that answer", async () => {
  const ws = makeWorkspace("host-raw");
  makeFakeLauncher(ws.root);
  const snapshot = freezeBoundQ2(ws);
  const call = RMC.createAnalyzerModelCall({ root: ws.root, hostArgv: HOST_ARGV, role: "report-synthesizer" });
  const replies = rawReplies();

  // ── A UNIT PASS (map) AND THE GLOBAL SYNTHESIS (reduce) BOTH REACH THE HOST ────────────────
  // The old argv (`--kind analyzer-shard`) was refused before any launcher existed; these two
  // requests carry the host's own kind vocabulary, built by the shipping `requestFor`.
  for (const shardId of [FIXTURE.replies.units[0].shardId, FIXTURE.replies.synthesis.shardId]) {
    const { request } = shardRequest(snapshot, shardId);
    const answer = await call(request);
    assert.equal(answer.terminal, "ok", `the host refused shard ${shardId}: ${answer.terminal} — ${answer.reason}`);
    assert.equal(answer.invocations, 1, "one launcher process carried the shard");
    assert.equal(answer.attempts, 1);
    assert.equal(answer.servedModel, "fixture-model-1", "the served model is read OFF THE STREAM by the host");
    assert.equal(answer.usage.actualTokens, 33, "the host's usage reading came off the result event");
    assert.equal(answer.text, replies.get(shardId), `the reply bytes for ${shardId} were not preserved verbatim through the host`);
  }

  // ── THE CLAIMS CODEC DOES NOT JUDGE A DOMAIN ANSWER, BUT STILL JUDGES ITS OWN ─────────────
  // ① the SAME canned domain answer through the DEFAULT (claims) mode is refused BY NAME — this is
  //   the reading the refutation measured (`the payload has no claims array`), kept as the proof
  //   that raw mode is a real switch and not a loosening of the claims path.
  const domainPrompt = shardRequest(snapshot, FIXTURE.replies.units[0].shardId).request.prompt;
  const claimsModeOverDomain = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", HOST_SCRIPT, "--root", ws.root, "--call-id", "claims-over-domain", "--kind", "map", "--role", "report-synthesizer"],
    { input: domainPrompt, encoding: "utf8" },
  );
  assert.equal(claimsModeOverDomain.status, 0, claimsModeOverDomain.stderr);
  const claimsDoc = JSON.parse(claimsModeOverDomain.stdout.trim().split("\n").pop());
  assert.equal(claimsDoc.answerMode, "claims");
  assert.equal(claimsDoc.terminal, "SCHEMA_INVALID");
  assert.match(String(claimsDoc.reason), /no `claims` array/);
  assert.equal(claimsDoc.rawAnswer, null, "a claims-mode document carries no raw answer");

  // ② A CLAIMS ANSWER STILL WORKS (anti-rollback: the legacy path is unchanged by raw mode).
  const claimsWs = makeWorkspace("host-claims");
  makeFakeLauncher(claimsWs.root, { claims: true });
  const claimsHost = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", HOST_SCRIPT, "--root", claimsWs.root, "--call-id", "claims-1", "--kind", "map", "--role", "report-synthesizer"],
    { input: "prompt", encoding: "utf8" },
  );
  assert.equal(claimsHost.status, 0, claimsHost.stderr);
  const claimsOut = JSON.parse(claimsHost.stdout.trim().split("\n").pop());
  assert.equal(claimsOut.terminal, "ok");
  assert.deepEqual(claimsOut.claims, [{ text: "ledger text", unitId: "u1" }]);
});

test("13b a host that refused its argv, or exited non-zero, is named — and costs no invocation", async () => {
  const ws = makeWorkspace("host-refusals");
  makeFakeLauncher(ws.root);
  const snapshot = freezeBoundQ2(ws);
  const { request } = shardRequest(snapshot, FIXTURE.replies.units[0].shardId);
  const options = { root: ws.root, hostArgv: HOST_ARGV, role: "report-synthesizer" };

  // ① THE PRE-FIX ARGV IS REFUSED BY THE REAL HOST, BEFORE ANY LAUNCHER — the exact boundary the
  //   refutation measured. (Exit 2 = usage error; ⛔ not 「the model failed」.)
  const stale = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", HOST_SCRIPT, "--root", ws.root, "--call-id", "stale", "--kind", "analyzer-shard", "--answer-mode", "raw"],
    { input: request.prompt, encoding: "utf8" },
  );
  assert.equal(stale.status, 2);
  assert.match(stale.stderr, /--kind <map\|reduce> are required/);

  // ② READ THROUGH THE CALLER: no document + exit 2 ⇒ HOST_REJECTED, ZERO invocations.
  const rejected = await RMC.createAnalyzerModelCall({ ...options, spawn: async () => ({ status: 2, stdout: "", stderr: "report-model-host: usage error", error: null }) })(request);
  assert.equal(rejected.terminal, "HOST_REJECTED");
  assert.equal(rejected.invocations, 0, "a refused argv launched no model");
  assert.equal(rejected.text, null);
  assert.match(String(rejected.reason), /exit 2/);

  // ③ A DOCUMENT THAT SAYS ok FROM A PROCESS THAT EXITED 1 IS NOT ok.
  const doc = { schema: "quay-report-model-call/v1", ok: true, callId: request.id, kind: "map", answerMode: "raw", level: 0, claims: [], rawAnswer: "{}", servedModel: null, declaredModel: null, usage: { actualTokens: null, inputTokens: null, outputTokens: null, cacheReadInputTokens: null, cacheCreationInputTokens: null, costUsd: null, source: "none" }, turns: 1, stopReason: null, terminal: "ok", reason: null, launcher: null, argv: [], promptChars: 1, promptViaStdin: true, wallMs: 1, stdoutBytes: 1, stderrTail: null };
  const nonzero = await RMC.createAnalyzerModelCall({ ...options, spawn: async () => ({ status: 1, stdout: JSON.stringify(doc) + "\n", stderr: "boom", error: null }) })(request);
  assert.equal(nonzero.terminal, "EXIT_NONZERO");
  assert.equal(nonzero.text, null, "a non-zero exit may not publish an answer");

  // ④ THE HOST ITSELF COULD NOT BUILD A LAUNCHER ARGV (a role the carrier does not declare):
  //    the host reports it by name and NO launcher was started.
  const noLauncher = await RMC.createAnalyzerModelCall({ ...options, spawn: async () => ({ status: 0, stdout: JSON.stringify({ ...doc, ok: false, terminal: "LAUNCHER_UNAVAILABLE", reason: 'ROLE_UNDECLARED: role "report-synthesizer"', rawAnswer: null }) + "\n", stderr: "", error: null }) })(request);
  assert.equal(noLauncher.terminal, "LAUNCHER_UNAVAILABLE");
  assert.equal(noLauncher.invocations, 0);

  // ⑤ A LAUNCHER THAT CANNOT BE STARTED (the profile names a path that does not exist) — the REAL
  //    host's own SPAWN_ERROR reading, with no process and no invocation.
  const brokenWs = makeWorkspace("host-broken-launcher");
  makeFakeLauncher(brokenWs.root);
  fs.writeFileSync(
    path.join(brokenWs.root, ".quay", "profiles.yml"),
    ["version: 1", "profiles:", "  llm-default:", `    launcher: ${path.join(brokenWs.root, "no-such-launcher.sh")}`, "    model: fixture-model-1", "    bare: false", "    auth: key", "roles:", "  report-synthesizer:", "    profile: llm-default", "    name: q4-fake-synthesizer", ""].join("\n"),
    "utf8",
  );
  const broken = await RMC.createAnalyzerModelCall({ root: brokenWs.root, hostArgv: HOST_ARGV, role: "report-synthesizer" })(request);
  assert.notEqual(broken.terminal, "ok", "a launcher that was never started cannot produce an answer");
  assert.equal(broken.invocations, 0, `the host reported ${broken.terminal}: no model ran`);

  // ⑥ NO HOST AT ALL: no process, no attempt, a NAMED terminal.
  const absent = await RMC.createAnalyzerModelCall({ root: ws.root, hostArgv: null })(request);
  assert.equal(absent.terminal, "HOST_UNAVAILABLE");
  assert.equal(absent.attempts, 0);
  assert.equal(absent.invocations, 0);

  // ⑦ A CLAIMS-MODE DOCUMENT IS NOT A DOMAIN ANSWER (no claim text is ever joined into `text`).
  const claimsDoc = { ...doc, answerMode: "claims", rawAnswer: null, claims: [{ text: "ledger text", unitId: "u1" }] };
  const mismatched = await RMC.createAnalyzerModelCall({ ...options, spawn: async () => ({ status: 0, stdout: JSON.stringify(claimsDoc) + "\n", stderr: "", error: null }) })(request);
  assert.equal(mismatched.terminal, "SCHEMA_INVALID");
  assert.equal(mismatched.text, null);

  // ⑧ THE ARGV THE CALLER BUILDS NAMES THE HOST'S KIND, THE RAW MODE, THE ROLE AND THE LIMITS —
  //   the four values the boundary refutation found dropped or mis-sent.
  let seen = null;
  await RMC.createAnalyzerModelCall({
    ...options,
    role: "report-synthesizer",
    limits: { maxTurns: 3, timeoutMs: 12_345 },
    spawn: async (argv, opts) => {
      seen = { argv, prompt: opts.stdinData };
      return { status: 0, stdout: JSON.stringify({ ...doc, callId: request.id }) + "\n", stderr: "", error: null };
    },
  })(request);
  assert.ok(seen, "the caller did not reach its spawn seam");
  const flag = (name) => seen.argv[seen.argv.indexOf(name) + 1];
  assert.equal(flag("--kind"), request.shardKind, "the host is handed the shard's map|reduce kind, ⛔ never the analyzer's own kind token");
  assert.equal(flag("--answer-mode"), "raw");
  assert.equal(flag("--role"), "report-synthesizer");
  assert.equal(flag("--max-turns"), "3", "the run's own turn ceiling reaches the host");
  assert.equal(flag("--timeout-ms"), "12345", "the run's own wall bound reaches the host");
  assert.equal(seen.prompt, request.prompt, "the prompt travels on stdin, unchanged");
});

test("14a the runtime's PRODUCTION launcher path generates the same artifact with no recorded replies and no injected seam", async () => {
  const ws = makeWorkspace("production-host");
  makeFakeLauncher(ws.root);
  const snapshot = freezeBoundQ2(ws);
  const source = S.domainSnapshotFrozenSource(snapshot);
  const generator = A.resolveAnalyzerAdapter(S.defaultAnalyzerAdapters(), DOMAIN_KIND, source);
  assert.equal(generator.ok, true);
  const frozen = generator.value.buildFrozenInput(source);
  assert.equal(frozen.ok, true);
  const plan = generator.value.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  assert.equal(plan.ok, true);
  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: ws.namespace,
    analyzerKind: DOMAIN_KIND,
    // THE MODEL INTENT, stated the way the CLI states it (`--model <ns>`): a model-transport
    // generator is only reachable behind a `model` synthesis plan — a `deterministic` manifest is a
    // per-run refusal (test 15a), because 「zero model calls」 and 「the body is the model's reading」
    // cannot both be true. `maxWallMs: 0` = unlimited, `retries: 0` = one attempt per shard.
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    // The PRODUCER BINDING is resolved through the SAME host the calls use (the probe asks the host
    // what the configured role resolves to; this checkout's host path is pinned for the reason in the
    // section header above).
    hostArgv: HOST_ARGV,
    domainHandoff: {
      snapshot,
      plan: plan.value,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  // ⛔ NO `call`, NO `spawn`, NO recorded replies: the run reaches the real host process, which
  // reaches the configured role's launcher (the generated fake) — the production shape, zero live
  // model calls. Only the host SCRIPT path is pinned to this checkout (see the section header).
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, hostArgv: HOST_ARGV });
  assert.equal(result.run.phase, "succeeded", result.error);
  const manifest = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(manifest.analyzer.transport.mode, "model");
  assert.equal(manifest.progress.modelCalls, 3, "three shards went through the launcher host");
  assert.equal(manifest.analyzer.shards.invocations, 3);
  assert.ok(
    (manifest.modelCalls ?? []).every((record) => record.status === "ok" && record.servedModel === "fixture-model-1"),
    `the attempt ledger does not read like three launcher calls: ${JSON.stringify(manifest.modelCalls)}`,
  );
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", JSON.stringify(artifact.issues ?? []));
  const document = artifact.document;
  // THE SAME SYNTHESIS the recorded replay produces — produced here through the production path.
  assert.equal(document.themes.items.length, FIXTURE.expected.themes.count);
  assert.equal(document.relations.items.length, FIXTURE.expected.relations.items.length);
  assert.equal(document.coverage.find((row) => row.source === "task").state, "evaluated-nonzero");
  assert.equal(document.coverage.find((row) => row.source === "goal").state, "unimported");
  // THE MODEL'S BYTES SURVIVED THE HOST: each shard's stored rawText is the canned reply verbatim.
  const replies = rawReplies();
  const shardDir = path.join(ws.root, ".quay", "reports", "analyzers", DOMAIN_KIND, "shards");
  const records = fs.readdirSync(shardDir).filter((name) => name.endsWith(".json"));
  assert.equal(records.length, 3);
  for (const name of records) {
    const record = JSON.parse(fs.readFileSync(path.join(shardDir, name), "utf8"));
    assert.equal(record.rawText, replies.get(record.shardId), `shard ${record.shardId} lost the reply bytes on the production path`);
  }
});

test("14b the RUN's declared role/limits and the caller's spawn reach the analyzer shards (no private ceiling)", async () => {
  const ws = makeWorkspace("production-seam");
  // The workspace's OWN carrier declares the producer, so the run's accepted binding and the answer
  // the injected spawn returns describe the SAME launcher/model (a fake that reported another
  // producer would — correctly — be refused as `PRODUCER_DRIFT`).
  const launcherPath = makeFakeLauncher(ws.root);
  const snapshot = freezeBoundQ2(ws);
  const source = S.domainSnapshotFrozenSource(snapshot);
  const generator = A.resolveAnalyzerAdapter(S.defaultAnalyzerAdapters(), DOMAIN_KIND, source);
  assert.equal(generator.ok, true);
  const frozen = generator.value.buildFrozenInput(source);
  assert.equal(frozen.ok, true);
  const plan = generator.value.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  assert.equal(plan.ok, true);
  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: ws.namespace,
    analyzerKind: DOMAIN_KIND,
    // THE RUN'S OWN CONFIGURATION — what the claims path's synthesis plan carries.
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    // The PRODUCER BINDING is resolved through the SAME host the calls use (the probe asks the host
    // what the configured role resolves to; this checkout's host path is pinned for the reason in the
    // section header above).
    hostArgv: HOST_ARGV,
    domainHandoff: {
      snapshot,
      plan: plan.value,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  const replies = rawReplies();
  const calls = [];
  // A SPAWN SEAM (not `options.call`): the analyzer shards still go through the HOST ARGV, and this
  // fake answers with the host's own document shape — so what is proven here is the wiring of the
  // run's configuration into that argv, ⛔ not a caller that bypasses the host.
  const spawn = async (argv, opts) => {
    calls.push({ argv, prompt: opts.stdinData });
    const match = /"shardId"\s*:\s*"([^"]+)"/.exec(String(opts.stdinData ?? ""));
    const shardId = match ? match[1] : null;
    const text = replies.get(shardId);
    if (text === undefined) return { status: 0, stdout: "", stderr: `no fixture reply for ${shardId}`, error: null };
    const doc = {
      schema: "quay-report-model-call/v1",
      ok: true,
      callId: argv[argv.indexOf("--call-id") + 1],
      kind: argv[argv.indexOf("--kind") + 1],
      answerMode: "raw",
      level: 0,
      claims: [],
      rawAnswer: text,
      servedModel: "fixture-model-1",
      declaredModel: "fixture-model-1",
      usage: { actualTokens: 33, inputTokens: 11, outputTokens: 22, cacheReadInputTokens: null, cacheCreationInputTokens: null, costUsd: null, source: "launcher" },
      turns: 1,
      stopReason: null,
      terminal: "ok",
      reason: null,
      launcher: launcherPath,
      argv,
      promptChars: String(opts.stdinData ?? "").length,
      promptViaStdin: true,
      wallMs: 1,
      stdoutBytes: 0,
      stderrTail: null,
    };
    return { status: 0, stdout: JSON.stringify(doc) + "\n", stderr: "", error: null };
  };
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, spawn, hostArgv: HOST_ARGV });
  assert.equal(result.run.phase, "succeeded", result.error);
  assert.equal(calls.length, 3, "every planned shard went through the host argv");
  for (const { argv } of calls) {
    const flag = (name) => argv[argv.indexOf(name) + 1];
    assert.equal(flag("--answer-mode"), "raw", "a domain shard is never judged by the claims codec");
    assert.ok(["map", "reduce"].includes(flag("--kind")), `the host is handed a kind it accepts (got ${flag("--kind")})`);
    assert.equal(flag("--role"), "report-synthesizer", "the RUN's declared role reaches the launcher argv");
    assert.equal(flag("--max-turns"), "3", "the RUN's limits reach the launcher argv, ⛔ not an analyzer-private default");
    assert.equal(flag("--timeout-ms"), "60000");
  }
  const manifest = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(manifest.progress.modelCalls, 3);
  assert.equal(manifest.analyzer.shards.invocations, 3);
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", JSON.stringify(artifact.issues ?? []));
  assert.equal(artifact.document.themes.items.length, FIXTURE.expected.themes.count);
});

// ══ 15. THE RUN'S DECLARED EXECUTION CONTROLS ARE HONOURED (2026-12-30 refutation C1–C3) ══════
//
// The three controls a `report run` already accepts were measured as NOT reaching the domain shards:
// `--no-model-synthesis` still launched 3 calls behind a `deterministic` manifest, `--model-retries 0`
// still asked the malformed shard twice, and `--model-max-wall-ms 1` still ran to completion. Each
// arm below is a reading of the SHIPPING runtime, with a generated/fake caller (zero live models).

/** The prepared domain run shared by the three arms: the SAME approved Q2 handoff, a synthesis plan
 *  the caller states explicitly (`null` = the deterministic default, exactly what the CLI freezes when
 *  `--no-model-synthesis` is given). */
function prepareWithSynthesis(ws, synthesis) {
  const snapshot = freezeBoundQ2(ws);
  const source = S.domainSnapshotFrozenSource(snapshot);
  const generator = A.resolveAnalyzerAdapter(S.defaultAnalyzerAdapters(), DOMAIN_KIND, source);
  assert.equal(generator.ok, true);
  const frozen = generator.value.buildFrozenInput(source);
  assert.equal(frozen.ok, true);
  const plan = generator.value.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  assert.equal(plan.ok, true);
  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: ws.namespace,
    analyzerKind: DOMAIN_KIND,
    ...(synthesis ? { synthesis } : {}),
    domainHandoff: {
      snapshot,
      plan: plan.value,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  return { prepared, snapshot };
}

/** A host-shaped answer document carrying the reply bytes this test wants the codec to judge.
 *  `launcher` is the producer the run was ACCEPTED under (`makeFakeLauncher`'s script, which is what
 *  `.quay/profiles.yml` names): the host reports the launcher it really built, and a doc naming any
 *  other producer is refused by name (PRODUCER_DRIFT) before the codec ever judges its bytes —
 *  so a fabricated doc MUST carry the accepted identity to reach the answer judge at all. */
function hostDocFor(argv, rawAnswer, launcher) {
  return {
    schema: "quay-report-model-call/v1",
    ok: true,
    callId: argv[argv.indexOf("--call-id") + 1],
    kind: argv[argv.indexOf("--kind") + 1],
    answerMode: "raw",
    level: 0,
    claims: [],
    rawAnswer,
    servedModel: "fixture-model-1",
    declaredModel: null,
    usage: { actualTokens: 33, inputTokens: 11, outputTokens: 22, cacheReadInputTokens: null, cacheCreationInputTokens: null, costUsd: null, source: "launcher" },
    turns: 1,
    stopReason: null,
    terminal: "ok",
    reason: null,
    launcher: typeof launcher === "string" && launcher !== "" ? launcher : null,
    argv,
    promptChars: 0,
    promptViaStdin: true,
    wallMs: 1,
    stdoutBytes: 0,
    stderrTail: null,
  };
}

test("15a an explicit zero-model plan never launches a domain synthesis (C1)", async () => {
  const ws = makeWorkspace("zero-model");
  makeFakeLauncher(ws.root);
  const { prepared } = prepareWithSynthesis(ws, null);
  assert.equal(prepared.run.synthesis.source, "deterministic", "the CLI's --no-model-synthesis freezes this plan");
  let spawns = 0;
  const result = await S.executeReportRun({
    root: ws.root,
    runId: prepared.runId,
    spawn: async () => {
      spawns += 1;
      return { status: 0, stdout: "", stderr: "the zero-model run must never reach the host", error: null };
    },
  });
  // ⛔ Refused BY NAME, before any caller exists: 「deterministic」 is the carrier that says this run
  // spent no model call, and a domain synthesis cannot be produced without one.
  assert.equal(result.run.phase, "failed");
  assert.match(String(result.error), /deterministic-synthesis-unavailable/);
  assert.equal(spawns, 0, "a deterministic manifest launched a synthesis");
  const manifest = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(manifest.progress.modelCalls ?? 0, 0, "no invocation was recorded, and none was spent");
  assert.equal(manifest.analyzer.shards?.invocations ?? 0, 0);
  assert.equal(manifest.analyzer.publication ?? null, null, "a refused run published an artifact");
  assert.equal(RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact).state, "absent");
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).state, "absent", "a refused run moved the kind pointer");
});

test("15b the run's declared retry policy bounds the shard, and the malformed answer is not re-asked (C2)", async () => {
  const ws = makeWorkspace("retries-zero");
  const launcherPath = makeFakeLauncher(ws.root);
  const limits = (retries) => ({ timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries, maxWallMs: 0, retryBackoffMs: 0 });
  const { prepared } = prepareWithSynthesis(ws, { source: "model", role: "report-synthesizer", limits: limits(0) });

  // EVERY shard is answered with the SAME malformed bytes: the first answer is what must be judged.
  let spawns = 0;
  const malformed = async (argv) => {
    spawns += 1;
    return { status: 0, stdout: JSON.stringify(hostDocFor(argv, "<<<not json>>>", launcherPath)) + "\n", stderr: "", error: null };
  };
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, hostArgv: HOST_ARGV, spawn: malformed });
  assert.equal(result.run.phase, "failed", "a malformed reply published a run");
  assert.match(String(result.error), /answer-malformed-json/);
  assert.equal(spawns, 1, `--model-retries 0 re-asked the same shard (${spawns} invocations)`);
  const manifest = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(manifest.progress.modelCalls, 1, "the run's declared policy is retries + 1 attempts");
  const ledger = manifest.modelCalls ?? [];
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].status, "failed");
  assert.equal(ledger[0].terminal, "answer-malformed-json");
  assert.equal(RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact).state, "absent", "a failed shard published an artifact");
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).state, "absent");

  // ── THE ANTI-REGRESSION HALF: an UNDECLARED cap keeps the documented default ────────────────
  // The same malformed answer under the default `retries: 1` is asked TWICE (the legacy behaviour),
  // so the arm above measures the RUN's policy rather than a lowered hard-coded ceiling.
  const ws2 = makeWorkspace("retries-default");
  const launcherPath2 = makeFakeLauncher(ws2.root);
  const second = prepareWithSynthesis(ws2, { source: "model", role: "report-synthesizer", limits: limits(1) });
  let spawns2 = 0;
  const result2 = await S.executeReportRun({
    root: ws2.root,
    runId: second.prepared.runId,
    hostArgv: HOST_ARGV,
    spawn: async (argv) => {
      spawns2 += 1;
      return { status: 0, stdout: JSON.stringify(hostDocFor(argv, "<<<not json>>>", launcherPath2)) + "\n", stderr: "", error: null };
    },
  });
  assert.equal(result2.run.phase, "failed");
  assert.equal(spawns2, 2, `retries: 1 must still mean two attempts (got ${spawns2})`);
  assert.equal((RM.readRun(ws2.root, second.prepared.runId).run.modelCalls ?? []).length, 2, "the retry spend is not on the ledger");
});

test("15c the run's declared wall budget stops the shard before the next invocation (C3)", async () => {
  const ws = makeWorkspace("wall-budget");
  makeFakeLauncher(ws.root);
  // `--model-max-wall-ms 1`: the budget is already spent by the time the first shard would be asked.
  const { prepared } = prepareWithSynthesis(ws, {
    source: "model",
    role: "report-synthesizer",
    limits: { timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries: 0, maxWallMs: 1, retryBackoffMs: 0 },
  });
  let spawns = 0;
  const result = await S.executeReportRun({
    root: ws.root,
    runId: prepared.runId,
    hostArgv: HOST_ARGV,
    spawn: async () => {
      spawns += 1;
      return { status: 0, stdout: "", stderr: "the wall budget was exceeded before this invocation", error: null };
    },
  });
  assert.equal(result.run.phase, "failed", "a run that spent past its declared wall published");
  assert.match(String(result.error), /WALL_BUDGET_EXCEEDED/);
  assert.equal(spawns, 0, "the shard was launched past the declared wall budget");
  const manifest = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(manifest.analyzer.shards.invocations ?? 0, 0, "a wall refusal is not an invocation");
  const wallRecord = (manifest.modelCalls ?? []).find((record) => record.terminal === "WALL_BUDGET_EXCEEDED");
  assert.ok(wallRecord, "the wall refusal left no ledger record");
  assert.equal(wallRecord.status, "failed");
  assert.equal(RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact).state, "absent");
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).state, "absent");
  // `maxWallMs: 0` = UNLIMITED is the control: test 14b declares exactly that budget and runs all
  // three shards to a published artifact, so 「0 is not a zero-millisecond budget」 is measured there.
});

// ══ 13. LEGACY ANTI-ROLLBACK ═════════════════════════════════════════════════════════════════

test("8a a domain run leaves the legacy claims schema, bytes and pointer untouched", async () => {
  const ws = makeWorkspace("antirollback");
  // ① the legacy claims path still produces ITS document through the same runtime.
  const claimsPrepare = S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace });
  assert.equal(claimsPrepare.run.analyzer.kind, "report-claims", "an omitted kind IS still the legacy claims analyzer");
  assert.equal(claimsPrepare.run.analyzer.plan, null, "the claims path plans through mapReduce, not the analyzer seam");
  const claims = await S.executeReportRun({ root: ws.root, runId: claimsPrepare.runId });
  assert.equal(claims.run.phase, "succeeded", claims.error);
  assert.equal(claims.report.schema, "quay-report/v1");
  assert.equal(claims.report.modelSynthesis.modelCalls, 0);
  assert.equal(RRS.computeReportId(claims.report), claims.report.reportId, "the claims content address still re-derives");
  const claimsFile = LAYOUT.reportFilePath(ws.root, claimsPrepare.runId);
  assert.equal(fs.existsSync(claimsFile), true, "the claims report file the anti-rollback reading needs is absent");
  const claimsBytes = fs.readFileSync(claimsFile, "utf8");
  const latestPath = path.join(ws.root, ".quay", "reports", "latest.json");
  const before = fs.existsSync(latestPath) ? fs.readFileSync(latestPath, "utf8") : null;

  // ② a full domain run in the SAME workspace.
  const run = await runDomain(ws);
  assert.equal(run.result.run.phase, "succeeded", run.result.error);
  assert.equal(run.artifact.document.analysis.kind, "domain-history");
  assert.notEqual(run.artifact.document.identity.reportId, claims.report.reportId, "the two kinds are two documents");

  // ③ the claims carrier is byte-identical, and its pointer never moved.
  const after = fs.existsSync(latestPath) ? fs.readFileSync(latestPath, "utf8") : null;
  assert.equal(after, before, "a domain run moved the legacy claims latest pointer");
  assert.equal(fs.readFileSync(claimsFile, "utf8"), claimsBytes, "a domain run rewrote the claims report bytes");
  assert.equal(LP.readLatest(ws.root).state, "absent", "no claims pointer exists for a deterministic claims report — and the domain run did not create one");
  // ④ the claims path still executes AFTER the domain run (no registry/pointer contamination).
  const again = S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace });
  const claimsAgain = await S.executeReportRun({ root: ws.root, runId: again.runId });
  assert.equal(claimsAgain.run.phase, "succeeded", claimsAgain.error);
  assert.equal(claimsAgain.report.schema, "quay-report/v1");
});

// ══ 9. A SHARD'S OUTPUT CAP IS ITS OWN — IT DOES NOT SHRINK AS THE CORPUS GROWS ═════════════════
// MEASURED on `rep-20270101T161808Z-4a8448` (wesep-js, 16 shards): every unit was planned for
// `outputReserveTokens / shardCount` = 32,000 / 16 = 2,000 output tokens, so a unit answer carrying
// several tasks, their relations and their open items was cut off mid-JSON and refused
// `answer-truncated` TWICE at the identical 40,366 bytes — one reading, paid for twice, nothing
// learned (the re-ask used the SAME cap, so it could not produce different bytes).
// `outputReserveTokens` is what ONE call reserves for its OWN answer — a PER-CALL quantity — and the
// per-shard window already contains it (`plannerCapacityTokens` compares `input + output` against
// `contextTokens`), so dividing it by the number of shards asks a model for an answer the shard's
// own material cannot fit into.
//
// ⛔ THE ARM READS THE REAL PLANNER, ⛔ NOT THE HELPER IN ISOLATION: the division lived in
// `plannedShards`'s CALL SITE. Measured while writing this arm: with `/ shardIds.length` put back at
// that call site, the helper-level arm in `domain-history-mechanical-claim-checks.test.mjs` plus
// `domain-history-task-analysis` / `domain-history-execution-binding` / `domain-history-runtime`
// (28 + 40 tests) all stayed GREEN — a cap read from the planner is the only shape that can witness
// this defect. So this arm plans the SAME corpus at two sizes and compares the caps `plannedShards`
// really emitted.
test("9 ARM OUTPUT-CAP-INDEPENDENT-OF-SHARD-COUNT: the same unit gets the SAME cap whether the corpus is 2 units or 8, and that cap is the per-call reserve", () => {
  const BUDGET = { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 };
  // Ids that sort AFTER the fixture's own, so the fixture's FIRST unit keeps exactly its members
  // (`planTaskUnits` orders by id BEFORE batching): the only thing that changes between the two
  // plans is HOW MANY units exist — the shard whose cap is compared is the same shard.
  const filler = Array.from({ length: 24 }, (_, i) => ({
    id: `zz-filler-${String(i).padStart(2, "0")}`,
    title: `filler ${i}`,
    status: "done",
    labels: ["gap"],
    depends_on: [],
    goal_ac: null,
    body: `## Finding\n\nfiller task ${i} — present only to change the SHARD COUNT.\n`,
  }));

  const unitsOf = (workspace, tasks) => {
    const snapshot = freezeBoundQ2({ ...workspace, tasks });
    const adapter = adapterFor(snapshot, {});
    const frozen = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
    assert.equal(frozen.ok, true, `the approved input did not freeze: ${JSON.stringify(frozen)}`);
    const planned = adapter.plan(frozen.value, BUDGET);
    assert.equal(planned.ok, true, `the plan did not build: ${JSON.stringify(planned)}`);
    return { shards: planned.value.shards, units: planned.value.shards.filter((shard) => shard.kind === "map") };
  };

  const base = makeWorkspace("cap-few");
  const few = unitsOf(base, base.tasks);
  const many = unitsOf(makeWorkspace("cap-many"), [...base.tasks, ...filler]);

  // ── (a) THE PREMISE: the two plans really do differ in shard count, and the compared shard is the
  //        SAME shard (else the comparison below would be vacuous).
  assert.equal(few.units.length, 2, `the fixture corpus planned ${few.units.length} unit shards, not 2 — the contrast no longer holds`);
  assert.equal(many.units.length, 8, `the enlarged corpus planned ${many.units.length} unit shards, not 8 — the contrast no longer holds`);
  assert.equal(few.shards.length, 3);
  assert.equal(many.shards.length, 9);
  assert.equal(many.units[0].shardId, few.units[0].shardId, "the two plans do not share a unit shard — nothing is being compared");

  // ── (b) THE WITNESS: the same shard, a plan with 3× as many shards, the SAME cap — and that cap is
  //        the ACCEPTED per-call reserve, not a share of it.
  assert.equal(many.units[0].estimatedOutputTokens, few.units[0].estimatedOutputTokens,
    `one shard's cap changed with the number of shards (${few.units[0].estimatedOutputTokens} → ${many.units[0].estimatedOutputTokens}) — the reserve is being treated as a POOL`);
  assert.equal(many.units[0].estimatedOutputTokens, BUDGET.outputReserveTokens,
    `a 9-shard plan capped a shard at ${many.units[0].estimatedOutputTokens} of a ${BUDGET.outputReserveTokens}-token per-CALL reserve`);

  // ── (c) THE FORM: every unit's cap is a function of THAT shard alone — `min(reserve, its window)` —
  //        with no shard count anywhere in it (the window bound was never the defect and must hold).
  for (const [label, planned] of [["few", few], ["many", many]]) {
    for (const shard of planned.units) {
      const expected = Math.max(1_024, Math.min(BUDGET.outputReserveTokens, BUDGET.contextTokens - shard.estimatedInputTokens));
      assert.equal(shard.estimatedOutputTokens, expected,
        `${label}: ${shard.shardId} (${shard.estimatedInputTokens} input tokens) was capped at ${shard.estimatedOutputTokens}, not ${expected} — its cap is not min(per-call reserve, its own window)`);
      assert.ok(shard.estimatedInputTokens + shard.estimatedOutputTokens <= BUDGET.contextTokens,
        `${label}: ${shard.shardId} does not fit its own window`);
    }
  }

  // ── (d) THE NEGATIVE CONTROL, in arithmetic: the old pool arithmetic on THIS plan's shard count.
  //        Reintroducing the division at the call site moves the reading onto this number and turns
  //        (b)/(c) red — measured, not assumed.
  //        Both the exact division the defect shipped (fractional, `532… / 5 333.3`) and a rounded
  //        revival are named, so "somebody put it back" cannot slip through as a rounding difference.
  const divided = BUDGET.outputReserveTokens / many.shards.length;
  const dividedRounded = Math.max(1_024, Math.ceil(divided));
  assert.ok(divided < BUDGET.outputReserveTokens, "the control is vacuous: reserve/shardCount is not below the reserve");
  for (const pool of [divided, dividedRounded]) {
    assert.notEqual(many.units[0].estimatedOutputTokens, pool,
      `the shard's cap equals reserve / shardCount = ${pool} — the division that truncated wesep's units is back`);
  }
});
