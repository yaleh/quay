// @test-group engine
// plugin/test/domain-history-runtime.test.mjs — AC-1103's WITNESS
// (task gap-domain-history-shared-report-runtime; GOAL-932 Q3).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// ONE report runtime, TWO analyzers. Every clause below has an arm that can be FALSE:
//
//   1 SAME-RUNTIME-TWO-ANALYZERS   the legacy claims run and a registered recorded-answer DOMAIN
//                                  run execute through `report-service.ts` (same manifest, same phase
//                                  ledger, same cancel fact, same recovery entry, same writer) and
//                                  persist their frozen input, accepted plan, budgets, versions and
//                                  provenance. A kind this runtime cannot execute is a NAMED refusal
//                                  and mints NO run.
//   2 CACHE-IDENTITY-IS-SEVEN-AXES  a shard is reused only when kind/schema/codec/prompt/model/plan/
//                                  input ALL agree; each axis is changed on its own and must MISS.
//                                  A stored shard whose identity disagrees with the request is
//                                  `unreadable` (⛔ never a hit), and the run refuses by name.
//   3 DETACHED-AND-DISCONNECT      a real detached child obtains a DURABLE run id before it
//                                  completes; the caller's disconnect does not cancel it.
//   4 CANCEL-AT-A-BOUNDARY         the explicit cancel FACT stops the run at a phase boundary; no
//                                  artifact is written and no pointer moves.
//   5 INTERRUPTED-RECOVERY         an interrupted analyzer run resumes under the SAME accepted plan,
//                                  records the recovery fact, and a TERMINAL run is never resumed —
//                                  failed/cancelled work needs a fresh run id.
//   6 LEGACY-ANTIROLLBACK          the default claims report is byte-stable in shape (schema, model
//                                  synthesis reading, content address) and its `latest.json` moves;
//                                  a domain success/failure/cancel never touches that file.
//   7 NO-FAKE-SUCCESS-OR-FAILURE   malformed recorded output fails by name; an absent recording is a
//                                  named refusal; and a workspace with NO graph carrier still
//                                  publishes (the optional derivative cannot block publication).
//   8 CHECKER-DISCRIMINATES        `scripts/analysis/domain-history-runtime.mjs --check` exits 0 and
//                                  reports every arm pass — and the SAME checker exits 1 under an
//                                  injected control failure (a criterion that cannot fail is not a
//                                  measurement).
//
// Run: bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs
//      (⛔ no test spawns a model, and no test invokes a build)

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-runtime.mjs");
const FIXTURE_PATH = path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-contract.json");

const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const LAYOUT = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const MS = await import(mod("packages/quay/src/report/run-store/model-shards.ts"));
const LP = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(
  mod("packages/quay/src/semantic/section-contract.ts")
);
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const DOMAIN_KIND = "domain-history";

// ── the isolated, configured workspace ─────────────────────────────────────────────────────
const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
function bodyOf(marker) {
  return [
    ["Contract", long(`${marker} contract`)],
    ["Acceptance Criteria", `- [ ] ${long(`${marker} ac`)}`],
    ["Definition of Done", long(`${marker} dod`)],
  ]
    .map(([heading, text]) => `## ${heading}\n${text}\n`)
    .join("\n");
}

function fixture(tag) {
  const root = makeTmpDir(`dh-runtime-${tag}-`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  // A REAL config: this is a configured workspace, not a bare tasks directory.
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
  const tasks = [
    { id: "DH-1", title: "domain history one", status: "ready", labels: ["gap"], depends_on: [], body: bodyOf("DH-1") },
    { id: "DH-2", title: "domain history two", status: "done", labels: ["gap"], depends_on: ["DH-1"], body: bodyOf("DH-2") },
  ];
  const namespace = {
    servedModel: "unassigned",
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    scope: workspaceScopeFor(root),
  };
  return { root, tasks, namespace, tag };
}

// ── the recorded answers: the contract's OWN representative document, split into two shards ───
function representativeDocument() {
  const bundle = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
  const doc = bundle.cases["representative-lossless-multilabel"].document;
  return JSON.parse(JSON.stringify(doc));
}

/** The two shard answers for one frozen input. They are the FIXTURE's (contract-valid) halves, and
 *  the worked example the checker prints is this exact recording — ⛔ no generator is exercised. */
function responsesFor(inputHash) {
  const doc = representativeDocument();
  return {
    [A.domainReplayKey(inputHash, "domain:sources")]: {
      schema: A.DOMAIN_SHARD_ANSWER_SCHEMA,
      shardId: "domain:sources",
      selection: doc.selection,
      coverage: doc.coverage,
    },
    [A.domainReplayKey(inputHash, "domain:semantics")]: {
      schema: A.DOMAIN_SHARD_ANSWER_SCHEMA,
      shardId: "domain:semantics",
      taskSemantics: doc.taskSemantics,
      themes: doc.themes,
      relations: doc.relations,
      developments: doc.developments,
      openItems: doc.openItems,
      comparison: doc.comparison,
    },
  };
}

/** A registry carrying ONE recorded-answer adapter (the shipping registry carries none). */
function replayRegistry(responses, adapterPatch = null) {
  const adapter = A.createDomainReplayAnalyzer({ responses, recordedAt: "2026-12-30T00:00:00.000Z" });
  const patched = adapterPatch === null ? adapter : { ...adapter, ...adapterPatch };
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, patched);
  assert.equal(registered.ok, true, `the replay adapter must register: ${JSON.stringify(registered)}`);
  return registry;
}

/** prepare (accepts the plan, needs NO answers) — the same call the CLI makes. */
function prepareDomain(workspace, overrides = {}) {
  return S.prepareReportRun({
    root: workspace.root,
    tasks: overrides.tasks ?? workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: replayRegistry({}, overrides.adapterPatch ?? null),
    ...(overrides.runId ? { runId: overrides.runId } : {}),
  });
}

async function executeDomain(workspace, prepared, responses, options = {}) {
  return S.executeReportRun({
    root: workspace.root,
    runId: prepared.runId,
    analyzerAdapters: replayRegistry(responses, options.adapterPatch ?? null),
    ...(options.extra ?? {}),
  });
}

/** One full domain run: prepare → execute, returning the terminal manifest + artifact reading. */
async function fullDomainRun(workspace, tag, options = {}) {
  const prepared = prepareDomain(workspace, options.prepare ?? {});
  const inputHash = prepared.run.analyzer.frozenInput.inputHash;
  const responses = options.responses ? options.responses(inputHash) : responsesFor(inputHash);
  const result = await executeDomain(workspace, prepared, responses, options);
  const artifact = RRS.readAnalyzerArtifact(workspace.root, prepared.runId, A.validateDomainArtifact);
  return { prepared, inputHash, result, artifact };
}

function legacyLatestBytes(root) {
  const file = LAYOUT.latestFilePath(root);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

function runFiles(root, runId) {
  return {
    manifest: RM.readRun(root, runId),
    artifact: LAYOUT.analyzerReportFilePath(root, runId),
    report: LAYOUT.reportFilePath(root, runId),
  };
}

// ══ 1. SAME RUNTIME, TWO ANALYZERS ═══════════════════════════════════════════════════════════

test("1a legacy claims run: the default analyzer is recorded, unchanged in shape, and its latest moves", async () => {
  const ws = fixture("claims");
  const prepared = S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace });
  assert.equal(prepared.run.analyzer.kind, "report-claims", "an omitted kind IS the legacy claims analyzer");
  assert.equal(prepared.run.analyzer.implementation, "legacy-claims");
  assert.equal(prepared.run.analyzer.plan, null, "the claims pipeline plans through planMapReduce, not the seam");
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId });
  assert.equal(result.run.phase, "succeeded", `claims run must succeed: ${result.error}`);
  assert.equal(result.report.schema, "quay-report/v1");
  assert.equal(result.report.modelSynthesis.source, "deterministic");
  assert.equal(result.report.modelSynthesis.modelCalls, 0);
  assert.match(result.report.reportId, /^report:[0-9a-f]{64}$/);
  assert.equal(RRS.computeReportId(result.report), result.report.reportId, "the claims content address still re-derives");
  // GOLDEN CLAIMS POLICY (AC-1004): a deterministic claims report is a LEGAL PRODUCT but is not the
  // formal latest, and the run records the NAMED reasons rather than silently skipping the move.
  assert.equal(RRS.assessLatestEligibility(result.report).eligible, false);
  assert.equal(result.run.latestPromotion.moved, false);
  assert.ok(result.run.latestPromotion.reasons.length > 0);
  assert.equal(LP.readLatest(ws.root).state, "absent", "no claims pointer is moved for a deterministic report");
  // The claims path does not write the kind-isolated pointer, and vice versa.
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).state, "absent");
});

test("1b a registered domain replay run executes through the same runtime and persists the seam's readings", async () => {
  const ws = fixture("domain-ok");
  const { prepared, inputHash, result, artifact } = await fullDomainRun(ws, "ok");
  assert.equal(result.run.phase, "succeeded", `domain run must succeed: ${result.error}`);

  const manifest = RM.readRun(ws.root, prepared.runId).run;
  const seam = manifest.analyzer;
  assert.equal(seam.kind, DOMAIN_KIND);
  assert.equal(seam.implementation, "replay");
  assert.equal(seam.schema, C.DOMAIN_HISTORY_SCHEMA);
  assert.equal(seam.producerVersion, C.DOMAIN_HISTORY_PRODUCER_VERSION);
  assert.equal(seam.codecVersion, A.DOMAIN_ANALYZER_CODEC_VERSION);
  assert.equal(seam.promptVersion, A.DOMAIN_ANALYZER_PROMPT_VERSION);
  assert.equal(seam.transport.mode, "replay");
  assert.equal(seam.transport.reason.includes("zero model calls"), true);
  // FROZEN INPUT (address + per-family rows)
  assert.equal(seam.frozenInput.inputHash, inputHash);
  assert.equal(seam.frozenInput.rows.filter((row) => row.source.startsWith("task:")).length, 2);
  assert.equal(seam.frozenInput.observedThrough, prepared.snapshot.frozenAt);
  // ACCEPTED PLAN with budgets and shards (persisted, re-derivable)
  assert.match(seam.plan.fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(seam.plan.shards.length, 2);
  assert.deepEqual(Object.keys(seam.plan.budget).sort(), ["callOverheadTokens", "contextTokens", "outputReserveTokens", "unitOverheadTokens"]);
  for (const shard of seam.plan.shards) {
    assert.match(shard.inputHash, /^[0-9a-f]{64}$/);
    assert.match(shard.promptHash, /^[0-9a-f]{64}$/);
    assert.equal(shard.kind, "map");
  }
  // SHARD READING: both answered by the recorded codec, none reused
  assert.deepEqual(seam.shards, { planned: 2, replayed: 2, reused: 0 });
  assert.equal(manifest.progress.modelCalls, 0, "a replay invokes no model");
  assert.equal(manifest.progress.reusedShards, 0);
  assert.equal(manifest.usage.actual, null);
  assert.equal(manifest.usage.unavailable, true);
  // ARTIFACT: contract-valid, content-addressed, installed at the KIND-ISOLATED path
  assert.equal(artifact.state, "ok", `artifact must validate: ${artifact.reason}`);
  assert.equal(artifact.reportId, seam.publication.reportId);
  assert.equal(seam.publication.file, path.relative(ws.root, LAYOUT.analyzerReportFilePath(ws.root, prepared.runId)));
  assert.equal(fs.existsSync(LAYOUT.reportFilePath(ws.root, prepared.runId)), false, "a domain run writes NO claims report.json");
  const doc = artifact.document;
  assert.equal(doc.analyzerSchema ?? doc.schema, C.DOMAIN_HISTORY_SCHEMA);
  assert.equal(doc.identity.runId, prepared.runId, "the artifact names the durable run it came from");
  assert.equal(doc.identity.sourceHash, inputHash, "the artifact's sourceHash IS the frozen input address");
  assert.equal(doc.analysis.synthesis, "none");
  assert.equal(doc.analysis.modelCalls, 0);
  // KIND-ISOLATED POINTER moved; the LEGACY pointer was never created by this run
  const pointer = LP.readAnalyzerLatest(ws.root, DOMAIN_KIND);
  assert.equal(pointer.state, "ok");
  assert.equal(pointer.pointer.runId, prepared.runId);
  assert.equal(pointer.pointer.reportHash, artifact.reportHash);
  assert.equal(seam.latest.moved, true);
  assert.deepEqual(seam.latest.reasons, []);
  assert.equal(legacyLatestBytes(ws.root), null, "a domain run must not create the legacy claims latest.json");
});

test("1d the KIND-ISOLATED public readers report the analyzer without touching the claims surfaces", async () => {
  const ws = fixture("readers");
  const run = await fullDomainRun(ws, "readers");
  assert.equal(run.result.run.phase, "succeeded", run.result.error);

  const status = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "report", "status", "--run", run.prepared.runId, "--root", ws.root, "--json"], { encoding: "utf8" });
  assert.equal(status.status, 0, status.stderr);
  const statusDoc = JSON.parse(status.stdout);
  assert.equal(statusDoc.analyzer.kind, DOMAIN_KIND);
  assert.equal(statusDoc.analyzer.plan.shards.length, 2);
  assert.equal(statusDoc.analyzer.shards.replayed, 2);
  assert.equal(statusDoc.analyzerArtifact, "ok");
  assert.equal(statusDoc.carriers.report, "absent", "a domain run writes no claims report.json");

  const show = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "report", "show", "--kind", DOMAIN_KIND, "--run", run.prepared.runId, "--root", ws.root, "--json"], { encoding: "utf8" });
  assert.equal(show.status, 0, show.stderr);
  const showDoc = JSON.parse(show.stdout);
  assert.equal(showDoc.state, "ok");
  assert.equal(showDoc.reportId, run.artifact.reportId);
  assert.equal(showDoc.reportHash, run.artifact.reportHash);
  assert.equal(showDoc.identity.runId, run.prepared.runId);

  // Following the KIND pointer (no --run) reads the same artifact ...
  const byPointer = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "report", "show", "--kind", DOMAIN_KIND, "--root", ws.root, "--json"], { encoding: "utf8" });
  assert.equal(byPointer.status, 0, byPointer.stderr);
  assert.equal(JSON.parse(byPointer.stdout).reportId, run.artifact.reportId);
  // ... while the CLAIMS reader still sees nothing (kind isolation, both directions).
  const claimsShow = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "report", "show", "--run", run.prepared.runId, "--root", ws.root, "--json"], { encoding: "utf8" });
  assert.equal(claimsShow.status, 3, claimsShow.stdout + claimsShow.stderr);
  assert.notEqual(JSON.parse(claimsShow.stdout).state, "ok", "the claims reader must not read a domain artifact");
  // An unknown kind has NO reader: a named refusal, not a claims fallback.
  const unknownKind = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "report", "show", "--kind", "not-a-kind", "--root", ws.root, "--json"], { encoding: "utf8" });
  assert.equal(unknownKind.status, 1);
  assert.match(unknownKind.stderr, /no reader is registered for analysis kind "not-a-kind"/);
});

test("1c unknown and unexecutable kinds are NAMED refusals that mint NO run", () => {
  const ws = fixture("refuse");
  const before = fs.existsSync(path.join(ws.root, ".quay", "reports", "runs"))
    ? fs.readdirSync(path.join(ws.root, ".quay", "reports", "runs")).length
    : 0;
  assert.throws(
    () => S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: "not-a-kind",
    }),
    (err) => err.code === "unknown-kind",
    "a kind outside ANALYSIS_KINDS is `unknown-kind`",
  );
  assert.throws(
    () => S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: DOMAIN_KIND,
    }),
    (err) => err.code === "unimplemented-kind",
    "the SHIPPING registry carries no domain adapter, so a domain run is `unimplemented-kind` — never a claims run in disguise",
  );
  const after = fs.existsSync(path.join(ws.root, ".quay", "reports", "runs"))
    ? fs.readdirSync(path.join(ws.root, ".quay", "reports", "runs")).length
    : 0;
  assert.equal(after, before, "a refused kind writes NO run directory");
});

// ══ 2. CACHE IDENTITY IS SEVEN AXES ══════════════════════════════════════════════════════════

test("2a an unchanged frozen input is a full cache HIT (replayed=0, reused=2) on the next run", async () => {
  const ws = fixture("cache-hit");
  const first = await fullDomainRun(ws, "hit-1");
  const second = await fullDomainRun(ws, "hit-2");
  assert.equal(first.result.run.phase, "succeeded", first.result.error);
  assert.equal(second.result.run.phase, "succeeded", second.result.error);
  assert.notEqual(first.prepared.runId, second.prepared.runId, "each execution is its own durable run");
  assert.deepEqual(first.result.run.analyzer.shards, { planned: 2, replayed: 2, reused: 0 });
  assert.deepEqual(second.result.run.analyzer.shards, { planned: 2, replayed: 0, reused: 2 }, "the SAME input and identity must hit the cache");
  assert.equal(second.result.run.progress.reusedShards, 2);
  assert.equal(second.result.run.progress.modelCalls, 0);
  assert.equal(second.artifact.state, "ok");
});

test("2b every changed identity axis MISSES: schema · codec · prompt · model · input", async () => {
  const ws = fixture("cache-axes");
  const baseline = await fullDomainRun(ws, "axes-0");
  assert.deepEqual(baseline.result.run.analyzer.shards, { planned: 2, replayed: 2, reused: 0 });

  const axisCases = [
    ["schema", { schema: `${C.DOMAIN_HISTORY_SCHEMA}+control` }],
    ["codecVersion", { codecVersion: "quay-domain-history-codec/control" }],
    ["promptVersion", { promptVersion: "quay-domain-history-prompt/control" }],
    ["model", { modelIdentity: () => "replay:control-model" }],
  ];
  for (const [axis, patch] of axisCases) {
    // The run is ACCEPTED under the patched identity and executes under the same one (an accepted
    // plan and the executing codec may not disagree — that is `analyzer-identity-drift`, above).
    const prepared = prepareDomain(ws, { adapterPatch: patch });
    const inputHash = prepared.run.analyzer.frozenInput.inputHash;
    const result = await executeDomain(ws, prepared, responsesFor(inputHash), { adapterPatch: patch });
    assert.equal(result.run.phase, "succeeded", `${axis}: ${result.error}`);
    assert.deepEqual(result.run.analyzer.shards, { planned: 2, replayed: 2, reused: 0 }, `a changed ${axis} must MISS every cached shard`);
  }

  // INPUT axis: an edited corpus is a new snapshot ⇒ a new input hash ⇒ a new plan ⇒ a miss.
  const editedTasks = [...ws.tasks, { id: "DH-3", title: "domain history three", status: "ready", labels: ["gap"], depends_on: [], body: bodyOf("DH-3") }];
  const editedPrepared = prepareDomain(ws, { tasks: editedTasks });
  const editedHash = editedPrepared.run.analyzer.frozenInput.inputHash;
  assert.notEqual(editedHash, baseline.inputHash, "an edited corpus must hash differently");
  const edited = await executeDomain(ws, editedPrepared, responsesFor(editedHash));
  assert.equal(edited.run.phase, "succeeded", edited.error);
  assert.deepEqual(edited.run.analyzer.shards, { planned: 2, replayed: 2, reused: 0 }, "a changed frozen input must MISS every cached shard");
});

test("2c a stored shard whose identity disagrees with the request is UNREADABLE, never a hit", async () => {
  const ws = fixture("cache-corrupt");
  const first = await fullDomainRun(ws, "corrupt-1");
  assert.equal(first.result.run.phase, "succeeded", first.result.error);

  // Corrupt ONE stored shard's identity (the file still parses, so only an identity check can see it).
  const shardDir = LAYOUT.analyzerShardDir(ws.root, DOMAIN_KIND);
  const files = fs.readdirSync(shardDir);
  assert.equal(files.length, 2);
  const victim = path.join(shardDir, files[0]);
  const record = JSON.parse(fs.readFileSync(victim, "utf8"));
  record.identity.model = "replay:somebody-else";
  fs.writeFileSync(victim, JSON.stringify(record), "utf8");

  const second = await fullDomainRun(ws, "corrupt-2");
  assert.equal(second.result.run.phase, "failed");
  assert.match(second.result.error, /^cache-unreadable: shard /, "the refusal is NAMED, not a silent miss");
  assert.equal(second.result.run.phase === "failed", true);
  // A failed run writes no artifact and does not move the pointer.
  assert.equal(second.artifact.state, "absent");
  const pointer = LP.readAnalyzerLatest(ws.root, DOMAIN_KIND);
  assert.equal(pointer.pointer.runId, first.prepared.runId, "the previous eligible latest is unchanged");
  // The corrupted record is STILL on disk: the run must not erase the evidence it found.
  assert.equal(JSON.parse(fs.readFileSync(victim, "utf8")).identity.model, "replay:somebody-else");
});

// ══ 3. DETACHED START, DURABLE ID, DISCONNECT ═══════════════════════════════════════════════

function waitFor(predicate, { timeoutMs = 20_000, everyMs = 40 } = {}) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      let value;
      try {
        value = predicate();
      } catch (err) {
        reject(err);
        return;
      }
      if (value) {
        resolve(value);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error(`timeout after ${timeoutMs}ms waiting for the child`));
        return;
      }
      setTimeout(tick, everyMs);
    };
    tick();
  });
}

test("3a a detached child obtains the durable run id before completion, and a caller disconnect does not cancel it", async () => {
  const ws = fixture("detach");
  const prepared = prepareDomain(ws);
  const inputHash = prepared.run.analyzer.frozenInput.inputHash;
  const replayFile = path.join(ws.root, ".quay", "replay.json");
  fs.writeFileSync(replayFile, JSON.stringify({ recordedAt: "2026-12-30T00:00:00.000Z", responses: responsesFor(inputHash) }), "utf8");

  // The DURABLE ID exists before the child is even spawned (prepare persisted it).
  const queued = RM.readRun(ws.root, prepared.runId);
  assert.equal(queued.state, "ok");
  assert.equal(queued.run.phase, "queued");
  assert.equal(queued.run.execution, "inline");

  const child = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "report", "run", "--execute-run", prepared.runId, "--root", ws.root, "--json"], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, QUAY_REPORT_ANALYZER_REPLAY: replayFile },
  });
  // DISCONNECT: we never read its stdout/stderr and do not wait on its pipes; we only reap the pid.
  child.unref();
  const terminal = await waitFor(() => {
    const read = RM.readRun(ws.root, prepared.runId);
    if (read.state !== "ok" || !read.run) return null;
    return ["succeeded", "failed", "cancelled"].includes(read.run.phase) ? read.run : null;
  });
  assert.equal(terminal.phase, "succeeded", terminal.error);
  assert.equal(terminal.cancelRequestedAt, null, "a disconnected caller must not request cancel");
  assert.equal(fs.existsSync(LAYOUT.cancelFilePath(ws.root, prepared.runId)), false, "no cancel fact was written");
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", artifact.reason);
});

// ══ 4. CANCEL AT A DOCUMENTED BOUNDARY ══════════════════════════════════════════════════════

test("4a an explicit cancel FACT stops the run at a phase boundary: no artifact, no pointer move", async () => {
  const ws = fixture("cancel");
  const prepared = prepareDomain(ws);
  const inputHash = prepared.run.analyzer.frozenInput.inputHash;
  const { requestCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
  requestCancel(ws.root, prepared.runId, "cancel drill");
  const result = await executeDomain(ws, prepared, responsesFor(inputHash));
  assert.equal(result.run.phase, "cancelled", `expected cancelled, got ${result.run.phase}: ${result.error}`);
  assert.equal(result.cancelled, true);
  assert.equal(RM.readRun(ws.root, prepared.runId).run.phase, "cancelled");
  assert.equal(fs.existsSync(LAYOUT.analyzerReportFilePath(ws.root, prepared.runId)), false, "a cancelled run writes no artifact");
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).state, "absent");
  assert.equal(legacyLatestBytes(ws.root), null);
});

test("4b a cancel arriving DURING execution is observed at the next shard boundary", async () => {
  const ws = fixture("cancel-mid");
  const prepared = prepareDomain(ws);
  const inputHash = prepared.run.analyzer.frozenInput.inputHash;
  const { requestCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
  let boundaries = 0;
  const result = await executeDomain(ws, prepared, responsesFor(inputHash), {
    extra: {
      cancelCheck: () => {
        boundaries += 1;
        // Boundaries: before freeze, before scan, before plan, before map, per shard. Request the
        // cancel after the MAP phase has started but before both shards have run.
        if (boundaries === 5) requestCancel(ws.root, prepared.runId, "mid-flight cancel");
        return fs.existsSync(LAYOUT.cancelFilePath(ws.root, prepared.runId));
      },
    },
  });
  assert.ok(boundaries >= 5, `the executor must check the cancel fact at boundaries (saw ${boundaries})`);
  assert.equal(result.run.phase, "cancelled", `expected cancelled, got ${result.run.phase}: ${result.error}`);
  assert.equal(fs.existsSync(LAYOUT.analyzerReportFilePath(ws.root, prepared.runId)), false);
});

// ══ 5. INTERRUPTED RECOVERY + FRESH IDS AFTER TERMINALS ═════════════════════════════════════

test("5a an interrupted analyzer run resumes under the SAME accepted plan and records recovery", async () => {
  const ws = fixture("recover");
  const prepared = prepareDomain(ws);
  const inputHash = prepared.run.analyzer.frozenInput.inputHash;
  const replayFile = path.join(ws.root, ".quay", "replay.json");
  fs.writeFileSync(replayFile, JSON.stringify({ responses: responsesFor(inputHash) }), "utf8");

  // SEGMENT 1: the production checkpoint stops the run at the map phase start (a real child exit).
  const first = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CLI, "report", "run", "--execute-run", prepared.runId, "--root", ws.root, "--json"],
    { encoding: "utf8", env: { ...process.env, QUAY_REPORT_ANALYZER_REPLAY: replayFile, QUAY_REPORT_CHECKPOINT_PHASE: "map" } },
  );
  assert.equal(first.status, 1, `the checkpoint segment exits nonzero (stdout ${first.stdout} stderr ${first.stderr})`);
  const interrupted = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(interrupted.phase, "running", "the checkpoint leaves the run non-terminal");
  const { danglingStartedPhase, executorAlive } = await import(mod("packages/quay/src/report/run-store/run-recovery.ts"));
  assert.equal(danglingStartedPhase(interrupted)?.phase, "map");
  // The recorded executor is this exited child: a real /proc miss, not a fabricated manifest.
  const liveness = executorAlive(interrupted.executorPid, prepared.runId);
  assert.equal(liveness.alive, false, `the interrupted executor must be gone: ${liveness.reason}`);

  const planBefore = interrupted.analyzer.plan.fingerprint;
  const resumed = await S.resumeReportRun({
    root: ws.root,
    runId: prepared.runId,
    analyzerAdapters: replayRegistry(responsesFor(inputHash)),
  });
  assert.equal(resumed.outcome, "resumed", JSON.stringify(resumed.result.error));
  assert.equal(resumed.result.run.phase, "succeeded", resumed.result.error);
  const terminal = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(terminal.recovery.state, "recovered");
  assert.equal(terminal.recovery.resumedFromPhase, "map");
  assert.ok(terminal.recovery.attempts >= 2);
  assert.equal(terminal.analyzer.plan.fingerprint, planBefore, "the SAME accepted plan is executed on resume (no re-plan)");
  assert.ok(terminal.executionAttempts >= 2);
  assert.equal(terminal.executorPid, null, "a terminal run has no executor");
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", artifact.reason);
});

test("5b a failed or cancelled TERMINAL run is never mutated into a resumed success (fresh id required)", async () => {
  const ws = fixture("terminal");
  // FAILED terminal: recorded answers that violate the codec.
  const bad = prepareDomain(ws);
  const badHash = bad.run.analyzer.frozenInput.inputHash;
  const brokenResponses = responsesFor(badHash);
  brokenResponses[A.domainReplayKey(badHash, "domain:sources")] = { schema: A.DOMAIN_SHARD_ANSWER_SCHEMA, shardId: "domain:sources", selection: {}, coverage: [] };
  const failed = await executeDomain(ws, bad, brokenResponses);
  assert.equal(failed.run.phase, "failed");
  assert.match(failed.run.error, /^answer-invalid:/);
  const failedBytes = fs.readFileSync(LAYOUT.runFilePath(ws.root, bad.runId), "utf8");

  // Repaired answers do NOT resurrect the terminal run.
  const again = await S.executeReportRun({ root: ws.root, runId: bad.runId, analyzerAdapters: replayRegistry(responsesFor(badHash)) });
  assert.equal(again.run.phase, "failed", "a terminal run's phase is not rewritten by a later execution");
  assert.equal(fs.readFileSync(LAYOUT.runFilePath(ws.root, bad.runId), "utf8"), failedBytes, "its bytes are untouched");
  const resumedFailed = await S.resumeReportRun({ root: ws.root, runId: bad.runId, analyzerAdapters: replayRegistry(responsesFor(badHash)) });
  assert.equal(resumedFailed.outcome, "terminal");

  // A FRESH run id over the same corpus succeeds — that is the only way forward.
  const fresh = await fullDomainRun(ws, "terminal-fresh");
  assert.equal(fresh.result.run.phase, "succeeded", fresh.result.error);
  assert.notEqual(fresh.prepared.runId, bad.runId);

  // CANCELLED terminal: same discipline.
  const cancelledPrepared = prepareDomain(ws);
  const cancelledHash = cancelledPrepared.run.analyzer.frozenInput.inputHash;
  const { requestCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
  requestCancel(ws.root, cancelledPrepared.runId, "terminal-cancel drill");
  const cancelled = await executeDomain(ws, cancelledPrepared, responsesFor(cancelledHash));
  assert.equal(cancelled.run.phase, "cancelled");
  const resumedCancelled = await S.resumeReportRun({ root: ws.root, runId: cancelledPrepared.runId, analyzerAdapters: replayRegistry(responsesFor(cancelledHash)) });
  assert.equal(resumedCancelled.outcome, "terminal");
  assert.equal(RM.readRun(ws.root, cancelledPrepared.runId).run.phase, "cancelled");
});

// ══ 6. LEGACY ANTI-ROLLBACK ═════════════════════════════════════════════════════════════════

test("6a domain success/failure/cancel never change the legacy claims latest pointer or report bytes", async () => {
  const ws = fixture("antirollback");
  // Install a real claims report + latest first.
  const claimsPrepare = S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace });
  const claims = await S.executeReportRun({ root: ws.root, runId: claimsPrepare.runId });
  assert.equal(claims.run.phase, "succeeded", claims.error);
  // A deterministic claims report is not latest-ELIGIBLE (AC-1004), so a production pointer is
  // installed through the claims pointer's own writer — the file the domain path must never touch.
  LP.writeLatest(ws.root, { runId: claimsPrepare.runId, reportId: claims.report.reportId, snapshotId: claimsPrepare.snapshot.snapshotId });
  const latestBefore = legacyLatestBytes(ws.root);
  const reportBefore = fs.readFileSync(LAYOUT.reportFilePath(ws.root, claimsPrepare.runId), "utf8");
  assert.notEqual(latestBefore, null);

  // ① success
  const ok = await fullDomainRun(ws, "ar-ok");
  assert.equal(ok.result.run.phase, "succeeded");
  assert.equal(legacyLatestBytes(ws.root), latestBefore, "a domain SUCCESS must not move the claims pointer");
  // ② failure (malformed recorded output). The codec identity is CHANGED for this arm so the
  // recording is actually consulted instead of hitting the shards the success arm cached — the
  // cache-hit/miss distinction is the point of the previous two tests.
  const failPatch = { codecVersion: "quay-domain-history-codec/antirollback-failure" };
  const bad = prepareDomain(ws, { adapterPatch: failPatch });
  const badHash = bad.run.analyzer.frozenInput.inputHash;
  const badResponses = responsesFor(badHash);
  badResponses[A.domainReplayKey(badHash, "domain:semantics")] = {
    schema: A.DOMAIN_SHARD_ANSWER_SCHEMA, shardId: "domain:semantics",
    taskSemantics: "not-a-collection", themes: null, relations: [], developments: [], openItems: [], comparison: null,
  };
  const failed = await executeDomain(ws, bad, badResponses, { adapterPatch: failPatch });
  assert.equal(failed.run.phase, "failed");
  assert.match(failed.run.error, /^answer-invalid:/);
  assert.equal(legacyLatestBytes(ws.root), latestBefore, "a domain FAILURE must not move the claims pointer");
  // ③ cancel
  const cancelledPrepared = prepareDomain(ws);
  const { requestCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
  requestCancel(ws.root, cancelledPrepared.runId, "antirollback cancel");
  const cancelled = await executeDomain(ws, cancelledPrepared, responsesFor(cancelledPrepared.run.analyzer.frozenInput.inputHash));
  assert.equal(cancelled.run.phase, "cancelled");
  assert.equal(legacyLatestBytes(ws.root), latestBefore, "a domain CANCEL must not move the claims pointer");
  assert.equal(fs.readFileSync(LAYOUT.reportFilePath(ws.root, claimsPrepare.runId), "utf8"), reportBefore, "the claims report is untouched");
  // The claims pointer still names the claims run.
  assert.equal(LP.readLatest(ws.root).pointer.runId, claimsPrepare.runId);
  // ...and the domain pointer exists, isolated, naming the domain run.
  const domainPointer = LP.readAnalyzerLatest(ws.root, DOMAIN_KIND);
  assert.equal(domainPointer.state, "ok");
  assert.equal(domainPointer.pointer.runId, ok.prepared.runId);
  assert.notEqual(domainPointer.pointer.runId, claimsPrepare.runId);
  // The GOAL-920 production carrier is NOT installed by a domain run, and says why.
  assert.equal(fs.existsSync(path.join(ws.root, LAYOUT.REPORT_LAYOUT.goalCarrierFile)), false);
  assert.equal(ok.result.run.goalCarrier.state, "skipped");
  assert.match(ok.result.run.goalCarrier.reason, /KIND-ISOLATED artifact/);
});

// ══ 7. NO FAKE SUCCESS / NO FAKE FAILURE ════════════════════════════════════════════════════

test("7a an ABSENT recording is a named refusal (the generator is not implemented at this stage)", async () => {
  const ws = fixture("absent-answers");
  const prepared = prepareDomain(ws);
  const result = await executeDomain(ws, prepared, {});
  assert.equal(result.run.phase, "failed");
  assert.match(result.run.error, /^answer-absent:/);
  assert.match(result.run.error, /domain GENERATOR is not implemented/);
  assert.equal(fs.existsSync(LAYOUT.analyzerReportFilePath(ws.root, prepared.runId)), false);
});

test("7b malformed recorded output never publishes, and an absent graph never blocks publication", async () => {
  const ws = fixture("graph-optional");
  // The workspace carries NO semantic graph carrier at all: the immutable report is authoritative
  // and the graph is an optional DERIVATIVE, so publication must not depend on it.
  assert.equal(fs.existsSync(path.join(ws.root, ".quay", "semantic")), false);
  const ok = await fullDomainRun(ws, "graph-ok");
  assert.equal(ok.result.run.phase, "succeeded", ok.result.error);
  const pointer = LP.readAnalyzerLatest(ws.root, DOMAIN_KIND);
  assert.equal(pointer.state, "ok", "an unavailable graph cannot prevent publication");

  // A DOCUMENT the contract refuses (a tampered identity hash) is a named failure, not a published
  // artifact — the adapter's `validate` is the contract's own, not a second shape check.
  const tampered = { ...representativeDocument() };
  const badPatch = { codecVersion: "quay-domain-history-codec/graph-control" };
  const prepared = prepareDomain(ws, { adapterPatch: badPatch });
  const responseHash = prepared.run.analyzer.frozenInput.inputHash;
  const responses = responsesFor(responseHash);
  responses[A.domainReplayKey(responseHash, "domain:sources")] = {
    schema: A.DOMAIN_SHARD_ANSWER_SCHEMA, shardId: "domain:sources",
    selection: tampered.selection, coverage: tampered.coverage,
  };
  // An `evaluated-nonzero` coverage row carrying recordCount=0 is refused by the SEAM's codec.
  const badCoverage = JSON.parse(JSON.stringify(tampered.coverage));
  badCoverage[0].recordCount = 0;
  responses[A.domainReplayKey(responseHash, "domain:sources")].coverage = badCoverage;
  const failed = await executeDomain(ws, prepared, responses, { adapterPatch: badPatch });
  assert.equal(failed.run.phase, "failed");
  assert.match(failed.run.error, /^answer-invalid:/);
  assert.equal(fs.existsSync(LAYOUT.analyzerReportFilePath(ws.root, prepared.runId)), false);
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).pointer.runId, ok.prepared.runId, "the previous eligible latest stays");
});

// ══ 8. THE CHECKER ══════════════════════════════════════════════════════════════════════════

test("8a the criterion checker exits 0 and reports every arm pass", () => {
  const run = spawnSync(process.execPath, ["--no-warnings", CHECKER, "--check", "--json"], { encoding: "utf8", timeout: 240_000 });
  assert.equal(run.status, 0, `checker must pass (stdout ${run.stdout}\nstderr ${run.stderr})`);
  const doc = JSON.parse(run.stdout);
  assert.equal(doc.evaluated, true);
  assert.equal(doc.exitCode, 0);
  assert.equal(doc.arms.filter((arm) => arm.state !== "pass").length, 0, JSON.stringify(doc.arms.filter((a) => a.state !== "pass")));
  const names = doc.arms.map((arm) => arm.arm);
  for (const required of ["IMPORT", "PRODUCE", "PERSIST", "CACHE-ISOLATION", "CONTROL-MANIFEST", "CONTROL-PLAN", "CONTROL-CACHE-KEY", "CONTROL-ARTIFACT", "CONTROL-NO-IMPLEMENTATION", "ANTIROLLBACK"]) {
    assert.ok(names.includes(required), `checker must report the ${required} arm (got ${names.join(", ")})`);
  }
});

test("8b the SAME checker exits 1 when a control arm is disabled (a criterion that cannot fail is not a measurement)", () => {
  const run = spawnSync(process.execPath, ["--no-warnings", CHECKER, "--check", "--json", "--inject-control-failure", "plan"], { encoding: "utf8", timeout: 240_000 });
  assert.equal(run.status, 1, `the injected control failure must turn the checker red (stdout ${run.stdout}\nstderr ${run.stderr})`);
  const doc = JSON.parse(run.stdout);
  assert.equal(doc.evaluated, false);
  const failed = doc.arms.filter((arm) => arm.state === "fail");
  assert.equal(failed.length, 1);
  assert.equal(failed[0].arm, "CONTROL-PLAN");
});
