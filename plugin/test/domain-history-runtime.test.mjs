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
//   9 SHARED-CALLER-PORT           a PRODUCTION-SHAPED adapter (`model`) registers and its shards go
//                                  through the EXISTING async caller seam, with bounded retry, the
//                                  per-attempt ledger, usage (unavailable ≠ 0), cancellation between
//                                  attempts and recovery — while a replay stays 0-invocation.
//  10 ACCEPTED-Q2-HANDOFF          the APPROVED authority-aware snapshot + bound plan + EXACT budget
//                                  are validated BEFORE any write, persisted by content address and
//                                  executed as accepted (⛔ no legacy re-freeze, no default budget).
//  11 REFUSAL-LEAVES-NO-ORPHAN     every named prepare refusal leaves a complete zero file delta.
//
// Run: bash scripts/test.sh plugin/test/domain-history-runtime.test.mjs
//      (⛔ no test spawns a model, and no test invokes a build)

import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-runtime.mjs");
const FIXTURE_PATH = path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-contract.json");

const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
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

// ── CHILD ENTRY: a REAL process exit in the MIDDLE of the shard loop ───────────────────────────
// The parent re-runs THIS FILE with `QUAY_DHR_CHILD` set. The child executes the REAL
// `executeReportRun` through the shared caller port and then EXITS THE PROCESS at a precise point:
// an in-process seam can model an interruption, but not a GONE EXECUTOR (its pid has to really be
// gone), which is the state recovery is actually judged on. Registered BEFORE any `test()` call, so
// the child never registers a suite; `process.exit` inside the caller is the abrupt exit.
if (process.env.QUAY_DHR_CHILD) {
  const root = process.env.QUAY_DHR_ROOT;
  const runId = process.env.QUAY_DHR_RUN;
  const recorded = JSON.parse(fs.readFileSync(process.env.QUAY_DHR_REPLAY, "utf8"));
  const adapter = modelAdapter({});
  let calls = 0;
  const answer = (request) => ({
    claims: [],
    text: typeof recorded[request.id] === "string" ? recorded[request.id] : JSON.stringify(recorded[request.id]),
    usage: { actualTokens: 100 },
    attempts: 1,
    invocations: 1,
    servedModel: "fake-domain-model",
    terminal: "ok",
  });
  if (process.env.QUAY_DHR_CHILD === "mid-map") {
    // The FIRST shard is answered and durably recorded; the process dies before the SECOND answer.
    await S.executeReportRun({
      root,
      runId,
      analyzerAdapters: registryOfAdapter(adapter),
      call: async (request) => {
        calls += 1;
        if (calls === 2) process.exit(0);
        return answer(request);
      },
    });
  } else if (process.env.QUAY_DHR_CHILD === "mid-retry") {
    // The FIRST attempt answers MALFORMED text (spending 100 tokens, so the runtime must retry);
    // the process dies before the RETRY, which is the window an attempt's record has to survive.
    await S.executeReportRun({
      root,
      runId,
      analyzerAdapters: registryOfAdapter(adapter),
      call: async () => {
        calls += 1;
        if (calls === 2) process.exit(0);
        return { claims: [], text: "{this is not json", usage: { actualTokens: 100 }, attempts: 1, invocations: 1, servedModel: "fake-domain-model", terminal: "ok" };
      },
    });
  }
  process.exit(0);
}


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
    // AC-1104 (Q4) ships the task-only domain generator as a PER-RUN factory, so the refusal moved
    // from 「no generator exists」 (`unimplemented-kind`) to 「this generator is bound to the run's
    // approved artifact, and this run names none」 (`source-required`). ⛔ Still a NAMED refusal that
    // mints no run — the property this test exists for — and ⛔ still never a claims run in disguise.
    (err) => err.code === "source-required",
    "the SHIPPING runtime binds the domain generator to an approved artifact, so a domain run without one is `source-required` — never a claims run in disguise, never an empty domain report",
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

// ══ 9. THE SHARED ASYNC CALLER PORT (independent refutation case A) ═════════════════════════

/** A PRODUCTION-SHAPED analyzer: `implementation:"model"`, a `model` transport, and shards carried
 *  by the SHARED async caller port. ⛔ No test spawns a model — `options.call` is the fake. */
function modelAdapter(responses, patch = {}) {
  const base = A.createDomainReplayAnalyzer({ responses, recordedAt: "2026-12-30T00:00:00.000Z" });
  return {
    ...base,
    registrationId: "analyzer/domain-history-model/v1",
    implementation: "model",
    transport: { mode: "model", reason: "a production-shaped transport whose shards are carried by the shared async caller port (this test injects the caller)" },
    modelIdentity: () => "model:fake-domain/v1",
    ...patch,
  };
}

function registryOfAdapter(adapter) {
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, adapter);
  assert.equal(registered.ok, true, `the adapter must register: ${JSON.stringify(registered)}`);
  return registry;
}

/** The shard a request addresses. Through the shared `ModelCall` seam the shard identity travels as
 *  the request `id` (`<inputHash>:<shardId>`), which is the SAME recording key the codec uses. */
function shardOf(request) {
  return String(request.id).split(":").slice(1).join(":");
}

function textAnswer(responses, request) {
  return Object.prototype.hasOwnProperty.call(responses, request.id) ? JSON.stringify(responses[request.id]) : null;
}

/** A fake async caller. `onCall` may return a canned answer (a malformed one, a failure, …). */
function fakeCaller(responses, hooks = {}) {
  const calls = [];
  const call = async (request) => {
    calls.push(request);
    const injected = hooks.onCall ? hooks.onCall({ request, index: calls.length - 1, calls }) : null;
    if (injected !== null && injected !== undefined) return injected;
    return {
      claims: [],
      text: textAnswer(responses, request),
      usage: { actualTokens: hooks.tokens ?? 100 },
      attempts: 1,
      invocations: 1,
      servedModel: "fake-domain-model",
      terminal: "ok",
    };
  };
  return { call, calls };
}

function prepareModelDomain(workspace, adapter) {
  return S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: registryOfAdapter(adapter),
  });
}

test("9a a PRODUCTION-SHAPED adapter registers and its shards run through the SHARED async caller path", async () => {
  const ws = fixture("model-port");
  const adapter = modelAdapter({});
  const prepared = prepareModelDomain(ws, adapter);
  const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
  const fake = fakeCaller(responses);
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(adapter) });

  assert.equal(result.run.phase, "succeeded", result.error);
  assert.equal(result.run.analyzer.implementation, "model", "a model-shaped registration is EXECUTABLE (⛔ never `unimplemented-kind`)");
  assert.equal(result.run.analyzer.transport.mode, "model");
  assert.deepEqual(result.run.analyzer.shards, { planned: 2, replayed: 0, reused: 0, attempts: 2, invocations: 2 });
  assert.equal(fake.calls.length, 2, "the caller is awaited once per shard");
  assert.deepEqual(fake.calls.map(shardOf).sort(), ["domain:semantics", "domain:sources"]);
  assert.ok(String(fake.calls[0].id).startsWith(`${prepared.run.analyzer.frozenInput.inputHash}:`), "the port request id IS the shard's recording identity");

  // THE EXISTING PER-ATTEMPT LEDGER carries the domain attempts (same carrier as the claims job).
  assert.equal(result.run.modelCalls.length, 2);
  for (const record of result.run.modelCalls) {
    assert.equal(record.job, S.REPORT_ANALYZER_SHARD_JOB);
    assert.equal(record.status, "ok");
    assert.equal(record.actualTokens, 100);
    assert.equal(record.servedModel, "fake-domain-model");
    assert.equal(record.role, null, "a replay-side fake launches no profile role");
  }
  assert.equal(result.run.usage.actual, 200);
  assert.equal(result.run.usage.unavailable, false);
  assert.equal(result.run.progress.modelCalls, 2);
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", artifact.reason);
  assert.equal(artifact.document.analysis.synthesis, "model");
  assert.equal(artifact.document.analysis.modelCalls, 2);
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).state, "ok");

  // The SAME runtime's replay path stays zero-invocation: 「重放」 and 「调用」 never merge.
  const replay = await fullDomainRun(ws, "model-port-replay");
  assert.equal(replay.result.run.progress.modelCalls, 0);
  assert.equal(replay.result.run.modelCalls.length, 0);
  assert.equal(replay.result.run.usage.actual, null);
  assert.equal(replay.result.run.usage.unavailable, true);
});

test("9b a malformed model answer is RETRIED once, and the failed attempt is ON the ledger", async () => {
  const ws = fixture("model-retry");
  const adapter = modelAdapter({});
  const prepared = prepareModelDomain(ws, adapter);
  const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
  let malformed = 1;
  const fake = fakeCaller(responses, {
    onCall: ({ request }) => {
      if (shardOf(request) === "domain:semantics" && malformed > 0) {
        malformed -= 1;
        return { claims: [], text: "{not json", usage: { actualTokens: 120 }, attempts: 1, invocations: 1, servedModel: "fake-domain-model", terminal: "ok" };
      }
      return null;
    },
  });
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(adapter) });

  assert.equal(result.run.phase, "succeeded", result.error);
  assert.deepEqual(result.run.analyzer.shards, { planned: 2, replayed: 0, reused: 0, attempts: 3, invocations: 3 }, "the malformed shard was asked twice; the other once");
  assert.equal(fake.calls.length, 3);
  const failed = result.run.modelCalls.filter((record) => record.status === "failed");
  assert.equal(failed.length, 1, "the failed attempt is RECORDED, not overwritten by the successful retry");
  assert.equal(failed[0].terminal, "answer-invalid");
  assert.match(failed[0].reason, /^answer-invalid:/);
  assert.equal(result.run.modelCalls.filter((record) => record.status === "ok").length, 2);
  assert.equal(result.run.usage.actual, 320, "every attempt's reported usage is summed (100 + 120 + 100)");
});

test("9c a cancellation arriving between caller attempts is observed at that boundary", async () => {
  const ws = fixture("model-cancel");
  const adapter = modelAdapter({});
  const prepared = prepareModelDomain(ws, adapter);
  const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
  const { requestCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
  const fake = fakeCaller(responses, {
    onCall: ({ index }) => {
      if (index === 0) requestCancel(ws.root, prepared.runId, "caller-boundary cancel");
      return null;
    },
  });
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(adapter) });

  assert.equal(result.run.phase, "cancelled", `expected cancelled, got ${result.run.phase}: ${result.run.error}`);
  assert.equal(fake.calls.length, 1, "the cancel is observed at the next boundary — the second shard is never asked");
  assert.equal(result.run.modelCalls.length, 1);
  assert.equal(fs.existsSync(LAYOUT.analyzerReportFilePath(ws.root, prepared.runId)), false);
  assert.equal(LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).state, "absent");
});

test("9d an interrupted MODEL-transport run resumes through the SAME caller path and records recovery", async () => {
  const ws = fixture("model-recover");
  const adapter = modelAdapter({});
  const prepared = prepareModelDomain(ws, adapter);
  const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
  const fake = fakeCaller(responses);
  process.env.QUAY_REPORT_CHECKPOINT_PHASE = "map";
  try {
    const first = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(adapter) });
    assert.equal(first.run.phase, "running", `the checkpoint leaves the run non-terminal (${first.error})`);
    assert.equal(fake.calls.length, 0, "the checkpoint stops BEFORE a shard is asked");
  } finally {
    delete process.env.QUAY_REPORT_CHECKPOINT_PHASE;
  }
  const resumed = await S.resumeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(adapter) });
  assert.equal(resumed.outcome, "resumed", JSON.stringify(resumed.result?.error));
  assert.equal(resumed.result.run.phase, "succeeded", resumed.result.error);
  assert.equal(resumed.result.run.recovery.state, "recovered");
  assert.equal(resumed.result.run.recovery.resumedFromPhase, "map");
  assert.equal(fake.calls.length, 2, "the resumed execution asks the caller for the two shards it never got");
  assert.equal(resumed.result.run.modelCalls.length, 2);
  assert.equal(resumed.result.run.usage.actual, 200);
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", artifact.reason);
});

// ══ 10. THE ACCEPTED Q2 HANDOFF (independent refutation case B) ══════════════════════════════

/** A REAL authority-aware snapshot, frozen and bound by the Q2 module's own functions. */
function freezeQ2(workspace, { bind = true, now = () => new Date("2026-12-30T00:00:00.000Z") } = {}) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: workspace.root,
    provider: "native",
    tasks: workspace.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    // The fixture workspace carries the store as ABI rows, not as `tasks/*.md` files, so the Q2
    // freeze is driven over the provider-only surface (no file locator checks to refuse).
    tasksDir: null,
    now,
  });
  assert.equal(frozen.ok, true, `the Q2 freeze must succeed: ${JSON.stringify(frozen)}`);
  if (!bind) return frozen.snapshot;
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the Q2 bind must succeed: ${JSON.stringify(bound)}`);
  return bound.snapshot;
}

const DOMAIN_BUDGET = { contextTokens: 12000, outputReserveTokens: 2000, callOverheadTokens: 900, unitOverheadTokens: 0 };

function acceptedAnalyzerPlan(snapshot, budget = DOMAIN_BUDGET) {
  const adapter = A.createDomainReplayAnalyzer({ responses: {} });
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(input.ok, true, JSON.stringify(input));
  const plan = adapter.plan(input.value, budget);
  assert.equal(plan.ok, true, JSON.stringify(plan));
  return plan.value;
}

function prepareHandoff(workspace, snapshot, plan, extra = {}) {
  return S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: registryOfAdapter(modelAdapter({})),
    domainHandoff: { snapshot, plan, ...extra },
  });
}

/** Every file under `root`, content-hashed — the delta measurement a refusal is judged by. */
function treeOf(root) {
  const out = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      out[path.relative(root, full).split(path.sep).join("/")] = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
    }
  };
  walk(root);
  return out;
}

test("10a an APPROVED Q2 artifact is accepted, persisted and executed: exact budget, authority/selection/coverage/spans preserved", async () => {
  const ws = fixture("handoff");
  const snapshot = freezeQ2(ws);
  const plan = acceptedAnalyzerPlan(snapshot);
  const prepared = prepareHandoff(ws, snapshot, plan);

  // THE APPROVED ARTIFACT IS THE INPUT — persisted by content address, with its manifest intact.
  const approvedFile = LAYOUT.domainSnapshotFilePath(ws.root, snapshot.snapshotId);
  assert.equal(fs.existsSync(approvedFile), true, "the approved snapshot is installed at its own address");
  const installed = JSON.parse(fs.readFileSync(approvedFile, "utf8"));
  assert.equal(installed.manifestHash, snapshot.manifestHash);
  assert.deepEqual(installed.manifest.authority, snapshot.manifest.authority);
  assert.deepEqual(installed.manifest.selection, snapshot.manifest.selection);
  assert.deepEqual(installed.manifest.sources, snapshot.manifest.sources);
  const spans = installed.tasks.reduce((count, task) => count + task.sections.filter((section) => section.contentSpan !== null || section.headingSpan !== null).length, 0);
  assert.ok(spans > 0, "the approved artifact keeps its SPANS");
  const snapshotDirFiles = fs.readdirSync(path.join(ws.root, ".quay", "reports", "snapshots"));
  assert.deepEqual(snapshotDirFiles, ["domain"], "NO legacy quay-report-snapshot/v1 was frozen over the approved corpus");

  const manifest = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(manifest.snapshotId, snapshot.snapshotId);
  assert.equal(manifest.analyzer.accepted.source, "domain-snapshot");
  assert.equal(manifest.analyzer.accepted.manifestHash, snapshot.manifestHash);
  assert.equal(manifest.analyzer.accepted.reportPlanFingerprint, snapshot.planBinding.planFingerprint, "the Q2 binding is preserved on the run");
  assert.deepEqual(manifest.analyzer.plan.budget, DOMAIN_BUDGET, "the EXACT accepted budget is persisted");
  assert.equal(manifest.analyzer.frozenInput.source, "domain-snapshot");
  assert.equal(manifest.analyzer.frozenInput.manifestHash, snapshot.manifestHash);
  // The default-budget plan is a DIFFERENT plan: a silent swap would be detectable, not invisible.
  const defaultPlan = acceptedAnalyzerPlan(snapshot, A.DOMAIN_PLANNER_BUDGET);
  assert.notEqual(defaultPlan.fingerprint, plan.fingerprint, "an accepted 12000/2000 plan is NOT the default 60000/8000 plan");

  // EXECUTE over the accepted input through the shared async caller port.
  const responses = responsesFor(manifest.analyzer.frozenInput.inputHash);
  const fake = fakeCaller(responses);
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(modelAdapter({})) });
  assert.equal(result.run.phase, "succeeded", result.error);
  assert.deepEqual(result.run.analyzer.plan.budget, DOMAIN_BUDGET, "execution re-plans under the ACCEPTED budget");
  assert.equal(result.run.analyzer.plan.fingerprint, plan.fingerprint);
  assert.equal(result.run.analyzer.frozenInput.inputHash, manifest.analyzer.frozenInput.inputHash);
  assert.equal(fake.calls.length, 2);
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", artifact.reason);
  assert.equal(artifact.document.identity.sourceHash, manifest.analyzer.frozenInput.inputHash);

  // THE PUBLIC STATUS READER publishes the acceptance, not a recomputation.
  const status = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "report", "status", "--run", prepared.runId, "--root", ws.root, "--json"], { encoding: "utf8" });
  assert.equal(status.status, 0, status.stderr);
  const statusDoc = JSON.parse(status.stdout);
  assert.equal(statusDoc.analyzer.accepted.source, "domain-snapshot");
  assert.equal(statusDoc.analyzer.accepted.budget.contextTokens, 12000);
  assert.equal(statusDoc.analyzer.accepted.planFingerprint, plan.fingerprint);
});

test("10b the accepted handoff is CHECKED before any write, and every refusal leaves a ZERO delta", () => {
  const ws = fixture("handoff-refusals");
  const bound = freezeQ2(ws);
  const unbound = freezeQ2(ws, { bind: false });
  const plan = acceptedAnalyzerPlan(bound);
  const tree = treeOf(ws.root);

  const cases = [
    ["handoff-plan-unbound", { snapshot: unbound, plan }],
    // A plan whose FINGERPRINT was computed under one budget but which DECLARES another: the exact
    // silent-swap shape (accept 60000/8000 planning, persist 12000/2000) — refused by name.
    ["handoff-plan-mismatch", { snapshot: bound, plan: { ...acceptedAnalyzerPlan(bound, A.DOMAIN_PLANNER_BUDGET), budget: DOMAIN_BUDGET } }],
    ["handoff-malformed", { snapshot: bound, plan, unexpected: true }],
    ["handoff-reference-mismatch", { snapshot: bound, plan, reference: { ref: "develop", refSha: "0".repeat(40) } }],
    ["handoff-protection-mismatch", { snapshot: bound, plan, protection: { complete: true, contractVersion: bound.contractVersion, producerVersion: bound.producerVersion, counts: { tasks: 99, coverage: 0, spans: 0 } } }],
  ];
  for (const [code, handoff] of cases) {
    let seen = null;
    try {
      prepareHandoff(ws, handoff.snapshot, handoff.plan, handoff);
    } catch (err) {
      seen = err;
    }
    assert.ok(seen, `${code}: the handoff must be refused`);
    assert.equal(seen.code, code, `${code}: saw ${seen.code}: ${seen.message}`);
  }
  // A CORRUPT artifact is refused by the Q2 verifier itself (a tampered record hash).
  const corrupt = JSON.parse(JSON.stringify(bound));
  corrupt.tasks[0].recordHash = "0".repeat(64);
  let corruptError = null;
  try {
    prepareHandoff(ws, corrupt, plan);
  } catch (err) {
    corruptError = err;
  }
  assert.equal(corruptError?.code, "handoff-invalid", `a corrupt approved artifact is handoff-invalid: ${corruptError?.message}`);

  assert.deepEqual(treeOf(ws.root), tree, "a refused handoff writes NOTHING (no snapshot, no run)");
});

test("10c the planner budget keeps the report planner's semantics: the reserve lives INSIDE the context window", () => {
  const ws = fixture("budget");
  const accepted = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: ws.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: replayRegistry({}),
    analyzerBudget: { contextTokens: 12000, outputReserveTokens: 2000 },
  });
  assert.deepEqual(accepted.run.analyzer.plan.budget, { ...A.DOMAIN_PLANNER_BUDGET, contextTokens: 12000, outputReserveTokens: 2000 }, "a caller-supplied budget is the accepted budget, never silently the default");
  const adapter = A.createDomainReplayAnalyzer({ responses: {} });
  // reserve == context is legal (both inside the window) …
  const edge = adapter.plan(accepted.run.analyzer.frozenInput, { contextTokens: 8000, outputReserveTokens: 8000 });
  assert.equal(edge.ok, true, JSON.stringify(edge));
  // … while a reserve that does not fit is a NAMED refusal, never a durable plan.
  const overflow = adapter.plan(accepted.run.analyzer.frozenInput, { contextTokens: 100, outputReserveTokens: 8000 });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.code, "plan-unbuildable");
  assert.match(overflow.reason, /does not fit inside contextTokens=100/);

  const tree = treeOf(ws.root);
  let refused = null;
  try {
    S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: replayRegistry({}),
      analyzerBudget: { contextTokens: 100, outputReserveTokens: 8000 },
    });
  } catch (err) {
    refused = err;
  }
  assert.equal(refused?.code, "plan-unbuildable", refused?.message);
  assert.deepEqual(treeOf(ws.root), tree, "an impossible budget mints no run and freezes no snapshot");
});

// ══ 11. NAMED REFUSALS LEAVE NO ORPHAN WRITES (independent refutation case C) ════════════════

test("11a a refused prepare leaves a COMPLETE zero delta: no snapshot, no run, no artifact, no pointer", () => {
  const ws = fixture("write-delta");
  const tree = treeOf(ws.root);
  const refusals = [
    ["unknown-kind", () => S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: "not-a-kind" })],
    // AC-1104 moved this refusal from 「no generator」 to 「the generator needs this run's approved
    // artifact」 — still a NAMED refusal, and this test's property is the ZERO DELTA it leaves.
    ["source-required", () => S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: DOMAIN_KIND })],
    ["plan-unbuildable", () => S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: DOMAIN_KIND, analyzerAdapters: replayRegistry({}), analyzerBudget: { contextTokens: 100, outputReserveTokens: 8000 } })],
    ["handoff-kind-mismatch", () => S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, domainHandoff: { snapshot: {}, plan: {} } })],
  ];
  for (const [code, attempt] of refusals) {
    let seen = null;
    try {
      attempt();
    } catch (err) {
      seen = err;
    }
    assert.equal(seen?.code, code, `${code}: saw ${seen?.code}: ${seen?.message}`);
  }
  assert.deepEqual(treeOf(ws.root), tree, "no orphan snapshot/run/artifact/pointer was written by any refusal");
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

// ══ 12. THE EXECUTED-BUDGET / DURABLE-ACCOUNTING COUNTEREXAMPLES ═══════════════════════════════
// Each of these is an INDEPENDENTLY MEASURED counterexample against an earlier revision of this
// branch (records /tmp/quay-q3-repaired-independent-probe-20261230.json and
// /tmp/quay-q3-midretry-independent-probe-20261230.json), kept here so the arm can go RED again.

const ACCEPTED_SMALL_BUDGET = { contextTokens: 2500, outputReserveTokens: 2000, callOverheadTokens: 900, unitOverheadTokens: 0 };

function ledgerTokensOf(run) {
  return (run.modelCalls ?? []).reduce((sum, call) => sum + (typeof call.actualTokens === "number" ? call.actualTokens : 0), 0);
}

test("12a the ACCEPTED budget reaches the CALLER REQUEST (⛔ the shipping default)", async () => {
  const ws = fixture("accepted-budget-executed");
  const snapshot = freezeQ2(ws);
  const plan = acceptedAnalyzerPlan(snapshot, ACCEPTED_SMALL_BUDGET);
  const prepared = prepareHandoff(ws, snapshot, plan);
  assert.equal(prepared.run.phase, "queued", "the handoff was accepted and a run minted");
  const plannedOutputs = prepared.run.analyzer.plan.shards.map((shard) => shard.estimatedOutputTokens);
  // The accepted budget plans 1024/shard; the SHIPPING default plans 4000/shard. The two are far
  // apart on purpose, so a request that reads the default cannot look like a request that read the
  // accepted plan.
  assert.deepEqual(plannedOutputs, [1_024, 1_024], "the accepted 2500/2000 budget plans 1024 output token(s) per shard");

  const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
  const fake = fakeCaller(responses);
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(modelAdapter({})) });
  assert.equal(result.run.phase, "succeeded", result.error);
  assert.deepEqual(result.run.analyzer.plan.budget, ACCEPTED_SMALL_BUDGET, "execution re-plans under the ACCEPTED budget");
  assert.equal(fake.calls.length, 2);
  fake.calls.forEach((call, index) => {
    assert.equal(call.maxOutputTokens, plannedOutputs[index], "the request carries the ACCEPTED plan's shard reservation, ⛔ not the default's");
    assert.ok(call.maxOutputTokens <= ACCEPTED_SMALL_BUDGET.contextTokens, "the request must fit INSIDE the accepted context window");
  });
});

test("12b a cancel AFTER a known call reports that durable cost (⛔ unavailable)", async () => {
  const ws = fixture("cancel-usage");
  const adapter = modelAdapter({});
  const prepared = prepareModelDomain(ws, adapter);
  const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
  const { requestCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
  const fake = fakeCaller(responses, {
    onCall: ({ index }) => {
      if (index === 0) requestCancel(ws.root, prepared.runId, "caller-boundary cancel");
      return null;
    },
  });
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(adapter) });

  assert.equal(result.run.phase, "cancelled", `expected cancelled, got ${result.run.phase}: ${result.run.error}`);
  assert.equal(fake.calls.length, 1, "the cancel is observed at the next boundary");
  const ledgerTokens = ledgerTokensOf(result.run);
  assert.equal(ledgerTokens, 100, "one call spent 100 token(s) and the ledger recorded them");
  assert.equal(result.run.usage.actual, ledgerTokens, "a KNOWN durable cost may not be published as unavailable because a later phase never ran");
  assert.equal(result.run.usage.unavailable, false);
  assert.equal(result.run.progress.modelCalls, 1);
  assert.doesNotMatch(String(result.run.usage.reason), /has not reached a phase that estimates tokens yet/, "the queued manifest's stale reason is not the terminal reading");
  assert.equal(fs.existsSync(LAYOUT.analyzerReportFilePath(ws.root, prepared.runId)), false, "a cancelled run still writes no artifact");
});

test("12c a REAL process exit after one durable shard keeps the WHOLE-RUN counts cumulative on resume", async () => {
  const ws = fixture("mid-map-recover");
  const adapter = modelAdapter({});
  const prepared = prepareModelDomain(ws, adapter);
  const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
  const replayFile = path.join(ws.root, ".quay", "mid-map-replay.json");
  fs.writeFileSync(replayFile, JSON.stringify(responses), "utf8");

  const child = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", FILE], {
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, QUAY_DHR_CHILD: "mid-map", QUAY_DHR_ROOT: ws.root, QUAY_DHR_RUN: prepared.runId, QUAY_DHR_REPLAY: replayFile },
  });
  assert.equal(child.status, 0, `the interrupting child must exit cleanly: ${child.stderr}`);

  const interrupted = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(interrupted.phase, "running", "an abrupt exit leaves the run NON-TERMINAL");
  assert.equal(interrupted.modelCalls.length, 1, "the first shard's call is durable");
  assert.equal(interrupted.progress.modelCalls, 1);

  const fake = fakeCaller(responses);
  const resumed = await S.resumeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(adapter) });
  assert.equal(resumed.outcome, "resumed", JSON.stringify(resumed.result?.error));
  const run = resumed.result.run;
  assert.equal(run.phase, "succeeded", run.error);
  assert.equal(fake.calls.length, 1, "only the shard the interrupted execution LEFT is asked again");

  const ledgerCalls = run.modelCalls.length;
  const ledgerTokens = ledgerTokensOf(run);
  assert.equal(ledgerCalls, 2);
  assert.equal(ledgerTokens, 200);
  assert.equal(run.progress.modelCalls, ledgerCalls, "progress is the WHOLE-RUN count, ⛔ not the resumed fragment");
  assert.equal(run.usage.actual, ledgerTokens, "the resumed execution may report neither a fragment as the total nor a known cost as unavailable");
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", artifact.reason);
  assert.equal(artifact.document.analysis.modelCalls, ledgerCalls, "the artifact's own count is the whole run's, not this execution's");
});

test("12d a FAILED attempt is durable BEFORE the retry: a mid-retry exit keeps it, and the total stays cumulative", async () => {
  const ws = fixture("mid-retry-durable");
  const adapter = modelAdapter({});
  const prepared = prepareModelDomain(ws, adapter);
  const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
  const replayFile = path.join(ws.root, ".quay", "mid-retry-replay.json");
  fs.writeFileSync(replayFile, JSON.stringify(responses), "utf8");

  const child = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", FILE], {
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, QUAY_DHR_CHILD: "mid-retry", QUAY_DHR_ROOT: ws.root, QUAY_DHR_RUN: prepared.runId, QUAY_DHR_REPLAY: replayFile },
  });
  assert.equal(child.status, 0, `the interrupting child must exit cleanly: ${child.stderr}`);

  const interrupted = RM.readRun(ws.root, prepared.runId).run;
  assert.equal(interrupted.modelCalls.length, 1, "the FAILED attempt is on DISK before the retry starts (⛔ written only when the shard returns)");
  assert.equal(interrupted.modelCalls[0].status, "failed");
  assert.equal(interrupted.modelCalls[0].actualTokens, 100, "the tokens it already spent are recorded, not lost with the process");

  const fake = fakeCaller(responses);
  const resumed = await S.resumeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfAdapter(adapter) });
  assert.equal(resumed.outcome, "resumed", JSON.stringify(resumed.result?.error));
  const run = resumed.result.run;
  assert.equal(run.phase, "succeeded", run.error);

  assert.equal(run.modelCalls.filter((call) => call.status === "failed").length, 1, "the failed attempt is never erased by recovery");
  assert.equal(run.modelCalls.length, 3, "one failed + one retried + one untouched shard");
  assert.equal(ledgerTokensOf(run), 300);
  assert.equal(run.progress.modelCalls, 3, "whole-run invocations, failed attempt included");
  assert.equal(run.usage.actual, 300);
  assert.equal(run.usage.unavailable, false);
});
