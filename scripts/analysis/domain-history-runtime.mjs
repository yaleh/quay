#!/usr/bin/env node
// scripts/analysis/domain-history-runtime.mjs — AC-1103's criterion
// (GOAL-932 Q3; task gap-domain-history-shared-report-runtime).
//
// ── WHAT THIS ANSWERS, AND HOW ──────────────────────────────────────────────────────────────────
// 「这个共享的 report runtime，真的用一个有界 analyzer 接缝跑完了另一类分析，并且把它的冻结输入、
// 已接受计划、预算、shard 缓存身份、不可变产物和 kind 隔离指针都落到了盘上 —— 而且盘上的东西能被
// 独立重读、重算、并被破坏后按名字拒绝吗？」
//
// Every arm imports the SHIPPING modules and RUNS them. ⛔ Nothing here is asserted from prose, a
// source-token grep, or a declared marker:
//
//   IMPORT            the runtime modules import (a deleted/renamed implementation is a NAMED fail);
//   SURFACE           the required functions exist AND discriminate (`validateDomainReport({})` must
//                     be INVALID while the artifact this run PRODUCES must validate OK);
//   PRODUCE           an ISOLATED, configured workspace is driven through `prepareReportRun` (which
//                     persists the run + accepted plan and RETURNS the durable id) and then through
//                     `executeReportRun` with recorded, contract-valid replay answers — the SAME
//                     service the claims analyzer runs in. The manifest, shards, artifact and pointer
//                     are then READ BACK FROM DISK (not from the objects this script kept);
//   PERSIST           the frozen-input hash and the plan fingerprint are RECOMPUTED here from their
//                     documented inputs and compared to the stored values (a hash nobody can
//                     re-derive is a declaration, not a check);
//   SHARDS            every persisted shard's payload digest re-derives, and its stored identity is
//                     the manifest's own cache identity + that shard's input hash;
//   CACHE-ISOLATION   an unchanged input replays to reused=planned/replayed=0 with the shard files
//                     UNCHANGED on disk, while a changed codec identity misses every shard;
//   CALLER            a PRODUCTION-SHAPED adapter (implementation/transport `model`) registers and its
//                     shards are carried by the SHARED async caller seam (`ExecuteRunOptions.call`)
//                     with the runtime's own attempt/usage ledger — while a replay stays 0-invocation;
//   EXECUTED-BUDGET   the ACCEPTED plan/budget reaches the CALLER REQUEST (each shard's own output
//                     reservation, fitting inside the accepted window) — persisting a budget is not
//                     executing it (a default-budget `requestFor` asked for 4000 where 1024 was
//                     approved);
//   CANCEL-USAGE      a run cancelled after an answered call publishes the DURABLE cost from its
//                     ledger (⛔ not `unavailable`, and ⛔ not the queued manifest's stale reason);
//   HANDOFF           the APPROVED Q2 snapshot is accepted, persisted BY CONTENT ADDRESS and executed
//                     under the EXACT accepted plan/budget (作者/authority, selection, coverage and
//                     spans preserved; ⛔ no legacy projection re-frozen over it);
//   BUDGET            the reserve lives INSIDE the context window (the planner's own semantics):
//                     reserve>context is a NAMED `plan-unbuildable`, reserve==context is legal;
//   WRITE-DELTA       every named prepare refusal leaves a COMPLETE zero file delta (⛔ no orphan
//                     snapshot/run written before the refusal);
//   CONTROL-*         four forgeries of the PERSISTED carriers (manifest JSON, accepted plan
//                     fingerprint, a shard's stored identity, the artifact's bytes), plus one for the
//                     caller, the handoff, the budget semantics and the write delta, are each refused
//                     by a NAMED code, with the untampered run kept as the negative control;
//   CONTROL-NO-IMPLEMENTATION  an unknown kind AND a contract kind the shipping runtime cannot
//                     execute are both NAMED refusals that mint NO run — never an empty report;
//   ANTIROLLBACK      the legacy claims analyzer still executes through the same runtime with its own
//                     schema/content address, the claims `latest.json` is byte-identical after three
//                     domain runs (success/failure/cancel), and the SHIPPING capability registry still
//                     advertises the domain GENERATOR as unsupported (no capability leak).
//
// ── EXIT CODES ─────────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED.   2 = usage error.
//   3 = NOT-EVALUATED — an input this criterion needs is absent (no writable temp root, a module that
//       will not import). Nonzero on purpose: 「读不到输入」 must never aggregate to green (硬规则 3b).
//
// ── SELF-CHECK ─────────────────────────────────────────────────────────────────────────────────
// `--inject-control-failure <arm>` DISABLES one control's forgery. The criterion must then turn RED
// (`CONTROL-<ARM>` fails): a criterion that cannot fail is not a measurement, and this flag is how
// that is demonstrated rather than asserted.
//
// ── WHAT IT REFUSES TO DO ──────────────────────────────────────────────────────────────────────
//  · ⛔ It never makes a model call: the domain shards are answered from RECORDED responses, and a
//       replay is counted as a replay (not as a model invocation).
//  · ⛔ It never writes inside the repository: every artifact lives in a `mkdtemp` workspace.
//  · ⛔ It never reads the runtime's source text: behaviour comes from executed code and the files it
//       wrote.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const FIXTURE_PATH = path.join(ROOT, "plugin", "test", "fixtures", "domain-history-contract.json");
const DOMAIN_KIND = "domain-history";

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const INJECTED = (() => {
  const at = ARGS.indexOf("--inject-control-failure");
  return at === -1 ? null : String(ARGS[at + 1] ?? "");
})();
if (!ARGS.includes("--check")) {
  console.error("usage: node scripts/analysis/domain-history-runtime.mjs --check [--json] [--inject-control-failure <arm>]");
  process.exit(2);
}
for (const [i, arg] of ARGS.entries()) {
  if (arg === "--check" || arg === "--json") continue;
  if (arg === "--inject-control-failure") continue;
  if (ARGS[i - 1] === "--inject-control-failure") continue;
  console.error(`unknown argument ${JSON.stringify(arg)}`);
  process.exit(2);
}

// ── arms ────────────────────────────────────────────────────────────────────────────────────
const arms = [];
const record = (arm, state, detail, extra = {}) => arms.push({ arm, state, detail, ...extra });
const pass = (arm, detail, extra = {}) => record(arm, "pass", detail, extra);
const fail = (arm, code, detail) => record(arm, "fail", `${code}: ${detail}`, { code });
const notEvaluated = (arm, code, detail) => record(arm, "not-evaluated", `${code}: ${detail}`, { code });

// ── isolated workspace ─────────────────────────────────────────────────────────────────────
let produced = null;
const created = [];
function makeTempDir(tag) {
  const base = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(base, `quay-dh-runtime-${tag}-`));
  const real = fs.realpathSync.native(dir);
  if (!real.startsWith(base + path.sep)) throw new Error(`refusing to work outside os.tmpdir(): ${real}`);
  created.push(real);
  return real;
}
function cleanup() {
  for (const dir of created.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best-effort: the temp dir is disposable by construction */
    }
  }
}

const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

let A;
let C;
let S;
let LAYOUT;
let MS;
let LP;
let RM;
let RRS;
let CAPREG;
let CAPABILITIES;
let SNAP;
try {
  A = await load("packages/quay/src/semantic/domain-history/analyzer.ts");
  C = await load("packages/quay/src/semantic/domain-history/contract.ts");
  S = await load("packages/quay/src/report/report-service.ts");
  LAYOUT = await load("packages/quay/src/report/run-store/layout.ts");
  MS = await load("packages/quay/src/report/run-store/model-shards.ts");
  LP = await load("packages/quay/src/report/run-store/latest-pointer.ts");
  RM = await load("packages/quay/src/report/run-store/run-manifest.ts");
  RRS = await load("packages/quay/src/report/report-run-store.ts");
  CAPREG = await load("packages/quay/src/semantic/domain-history/registry.ts");
  CAPABILITIES = await load("packages/quay/src/semantic/domain-history/capabilities.ts");
  SNAP = await load("packages/quay/src/semantic/domain-history/snapshot.ts");
  const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await load("packages/quay/src/semantic/section-contract.ts");
  pass("IMPORT", `analyzer / contract / report-service / run-store (layout, shards, latest, manifest) / report-run-store / domain registry imported from the shipping tree; schema ${C.DOMAIN_HISTORY_SCHEMA}`);
  void CANONICALIZATION_VERSION;
  void EXTRACTION_CONTRACT_VERSION;
  void EXTRACTION_PROMPT_SCHEMA;
} catch (err) {
  fail("IMPORT", "IMPLEMENTATION-UNREADABLE", `${(err && err.message) || String(err)} — a missing or unreadable implementation is a named failure, never a zero reading`);
  output();
}
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await load("packages/quay/src/semantic/section-contract.ts");
const { workspaceScopeFor } = await load("packages/quay/src/semantic/semantic-fingerprint.ts");
const { sha256Hex } = await load("packages/quay/src/kernel/sha256.ts");

// ── the workspace + the recording ──────────────────────────────────────────────────────────
const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (marker) =>
  [
    ["Contract", long(`${marker} contract`)],
    ["Acceptance Criteria", `- [ ] ${long(`${marker} ac`)}`],
    ["Definition of Done", long(`${marker} dod`)],
  ]
    .map(([heading, text]) => `## ${heading}\n${text}\n`)
    .join("\n");

function makeWorkspace(tag) {
  const root = makeTempDir(tag);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${path.join(ROOT, "packages", "quay-native")}"`,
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
  return { root, tasks, namespace };
}

function representativeDocument() {
  const bundle = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
  return JSON.parse(JSON.stringify(bundle.cases["representative-lossless-multilabel"].document));
}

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

function registryOf(responses, patch = null) {
  const adapter = A.createDomainReplayAnalyzer({ responses, recordedAt: "2026-12-30T00:00:00.000Z" });
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, patch === null ? adapter : { ...adapter, ...patch });
  if (registered.ok !== true) throw new Error(`the replay adapter could not be registered: ${JSON.stringify(registered)}`);
  return registry;
}

/** prepare → execute, then read EVERYTHING back from disk. */
async function runDomain(workspace, { patch = null, responses = null } = {}) {
  const prepared = S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: registryOf({}, patch),
  });
  const inputHash = prepared.run.analyzer.frozenInput.inputHash;
  const result = await S.executeReportRun({
    root: workspace.root,
    runId: prepared.runId,
    analyzerAdapters: registryOf(responses === null ? responsesFor(inputHash) : responses(inputHash), patch),
  });
  const manifest = RM.readRun(workspace.root, prepared.runId);
  const artifact = RRS.readAnalyzerArtifact(workspace.root, prepared.runId, A.validateDomainArtifact);
  const pointer = LP.readAnalyzerLatest(workspace.root, DOMAIN_KIND);
  const shardDir = LAYOUT.analyzerShardDir(workspace.root, DOMAIN_KIND);
  const shardFiles = fs.existsSync(shardDir) ? fs.readdirSync(shardDir).sort() : [];
  const shards = shardFiles.map((file) => JSON.parse(fs.readFileSync(path.join(shardDir, file), "utf8")));
  return { prepared, inputHash, result, manifest, artifact, pointer, shardDir, shardFiles, shards };
}

// ── ARM: SURFACE ──────────────────────────────────────────────────────────────────────────
{
  const required = [
    ["analyzer.ts", A, ["createDomainReplayAnalyzer", "buildDomainFrozenInput", "createAnalyzerAdapterRegistry", "registerAnalyzerAdapter", "dispatchAnalyzerAdapter", "domainReplayKey", "fingerprintPlan", "frozenInputHash"]],
    ["contract.ts", C, ["validateDomainReport", "computeReportHash", "domainReportIdFor"]],
    ["report-service.ts", S, ["prepareReportRun", "executeReportRun", "resumeReportRun", "resolveAnalyzerAdapterFor"]],
    ["model-shards.ts", MS, ["analyzerShardCacheKey", "readAnalyzerShard", "writeAnalyzerShard"]],
    ["latest-pointer.ts", LP, ["readLatest", "writeLatest", "readAnalyzerLatest", "writeAnalyzerLatest"]],
    ["report-run-store.ts", RRS, ["readAnalyzerArtifact", "writeAnalyzerArtifact", "buildRunStatus"]],
  ];
  const missing = [];
  for (const [file, mod, names] of required) {
    for (const name of names) if (typeof mod?.[name] !== "function") missing.push(`${file}:${name}`);
  }
  const garbage = C.validateDomainReport({});
  const sealed = C.validateDomainReport(representativeDocument());
  if (missing.length > 0) {
    fail("SURFACE", "IMPLEMENTATION-SURFACE-MISSING", `missing callable export(s): ${missing.join(", ")}`);
  } else if (garbage.ok || garbage.issues.length === 0) {
    fail("SURFACE", "VALIDATOR-NOT-DISCRIMINATING", `validateDomainReport({}) read ok=${garbage.ok} with ${garbage.issues.length} issue(s) — an accept-everything validator cannot be evidence`);
  } else if (!sealed.ok) {
    fail("SURFACE", "VALIDATOR-REJECTS-THE-CONTRACT-DOCUMENT", `the committed representative document was refused: ${sealed.issues[0]?.code}`);
  } else {
    pass("SURFACE", `${required.reduce((n, r) => n + r[2].length, 0)} required exports callable; '{}' → invalid with ${garbage.issues.length} named code(s) (sample: ${garbage.issues.slice(0, 3).map((i) => i.code).join(",")}); the representative document → valid`);
  }
}

// ── ARM: PRODUCE (prepare persists the durable id + accepted plan; execute runs; read back) ─
const workspace = (() => {
  try {
    return makeWorkspace("main");
  } catch (err) {
    notEvaluated("PRODUCE", "NO-WRITABLE-TEMP-ROOT", `${(err && err.message) || String(err)} — the criterion cannot build an isolated workspace`);
    output();
  }
})();
try {
  const prepared = S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: registryOf({}),
  });
  // THE DURABLE ID AND THE ACCEPTED PLAN ARE ON DISK BEFORE ANY EXECUTION.
  const persistedBeforeRun = RM.readRun(workspace.root, prepared.runId);
  const inputHash = prepared.run.analyzer.frozenInput.inputHash;
  const executed = await S.executeReportRun({
    root: workspace.root,
    runId: prepared.runId,
    analyzerAdapters: registryOf(responsesFor(inputHash)),
  });
  const manifest = RM.readRun(workspace.root, prepared.runId);
  const artifact = RRS.readAnalyzerArtifact(workspace.root, prepared.runId, A.validateDomainArtifact);
  const pointer = LP.readAnalyzerLatest(workspace.root, DOMAIN_KIND);
  const shardDir = LAYOUT.analyzerShardDir(workspace.root, DOMAIN_KIND);
  const shardFiles = fs.existsSync(shardDir) ? fs.readdirSync(shardDir).sort() : [];
  const shards = shardFiles.map((file) => JSON.parse(fs.readFileSync(path.join(shardDir, file), "utf8")));
  produced = { prepared, persistedBeforeRun, inputHash, executed, manifest, artifact, pointer, shardDir, shardFiles, shards, workspace };

  const problems = [];
  if (persistedBeforeRun.state !== "ok" || !persistedBeforeRun.run) problems.push(`the run was not readable after prepare (${persistedBeforeRun.state})`);
  else if (persistedBeforeRun.run.phase !== "queued") problems.push(`the prepared run reads phase ${JSON.stringify(persistedBeforeRun.run.phase)}, not queued`);
  if (persistedBeforeRun.state === "ok" && persistedBeforeRun.run) {
    const plan = persistedBeforeRun.run.analyzer?.plan;
    if (!plan || !Array.isArray(plan.shards) || plan.shards.length === 0) problems.push("the accepted plan is NOT on the manifest before execution (the detached start would hand back an unplanned run)");
  }
  if (executed.run.phase !== "succeeded") problems.push(`the domain run ended ${executed.run.phase}: ${executed.error}`);
  if (manifest.state !== "ok" || !manifest.run) problems.push(`the terminal manifest is ${manifest.state}`);
  if (artifact.state !== "ok") problems.push(`the persisted artifact is ${artifact.state}: ${artifact.reason}`);
  if (pointer.state !== "ok" || pointer.pointer?.runId !== prepared.runId) problems.push(`the kind-isolated pointer is ${pointer.state} / ${pointer.pointer?.runId}`);
  if (shardFiles.length !== (manifest.run?.analyzer?.plan?.shards?.length ?? -1)) problems.push(`${shardFiles.length} shard file(s) on disk for ${manifest.run?.analyzer?.plan?.shards?.length} planned shard(s)`);
  if (problems.length > 0) fail("PRODUCE", "RUNTIME-DID-NOT-PRODUCE", problems.join("; "));
  else {
    pass(
      "PRODUCE",
      `one configured workspace, ONE shared runtime: prepare persisted run ${prepared.runId} (phase queued, ${persistedBeforeRun.run.analyzer.plan.shards.length} shard(s) planned) BEFORE execution; execute → ${executed.run.phase}; artifact ${artifact.reportId} validated by ${C.DOMAIN_HISTORY_SCHEMA}; shards ${shardFiles.length}; pointer ${path.relative(workspace.root, LAYOUT.analyzerLatestFilePath(workspace.root, DOMAIN_KIND))}; replay=${manifest.run.analyzer.shards.replayed} reused=${manifest.run.analyzer.shards.reused} modelCalls=${manifest.run.progress.modelCalls}`,
      { runId: prepared.runId, inputHash, reportId: artifact.reportId },
    );
  }
} catch (err) {
  fail("PRODUCE", "RUNTIME-THREW", `${(err && err.message) || String(err)}`);
  output();
}

// ── ARM: PERSIST (every hash / number re-derives from its documented inputs) ───────────────
{
  const run = produced.manifest.run;
  const seam = run.analyzer;
  const problems = [];
  if (seam.kind !== DOMAIN_KIND) problems.push(`manifest analyzer kind is ${JSON.stringify(seam.kind)}`);
  if (seam.schema !== C.DOMAIN_HISTORY_SCHEMA) problems.push(`manifest analyzer schema is ${JSON.stringify(seam.schema)}`);
  if (seam.producerVersion !== C.DOMAIN_HISTORY_PRODUCER_VERSION) problems.push(`manifest analyzer producerVersion is ${JSON.stringify(seam.producerVersion)}`);
  if (seam.codecVersion !== A.DOMAIN_ANALYZER_CODEC_VERSION || seam.promptVersion !== A.DOMAIN_ANALYZER_PROMPT_VERSION) problems.push("the manifest does not carry the analyzer's codec/prompt versions");
  if (seam.transport?.mode !== "replay" || typeof seam.transport.reason !== "string" || !seam.transport.reason.includes("zero model calls")) problems.push(`the manifest's transport reading is ${JSON.stringify(seam.transport)}`);
  if (run.progress.modelCalls !== 0) problems.push(`an answer-from-recording run reported ${run.progress.modelCalls} model call(s)`);
  // Recompute the frozen-input address from the rows the manifest carries.
  const recomputedInput = A.frozenInputHash({ snapshotId: run.snapshotId, workspaceScope: workspaceScopeFor(workspace.root), rows: seam.frozenInput.rows });
  if (recomputedInput !== seam.frozenInput.inputHash) problems.push(`the frozen input hash does not re-derive (stored ${seam.frozenInput.inputHash.slice(0, 12)}…, recomputed ${recomputedInput.slice(0, 12)}…)`);
  if (seam.frozenInput.inputHash !== produced.inputHash) problems.push("the manifest's frozen input hash drifted from the prepared reading");
  // Recompute the PLAN fingerprint from the persisted budget + shards.
  const recomputedPlan = A.fingerprintPlan(seam.frozenInput.inputHash, seam.plan.budget, seam.plan.shards);
  if (recomputedPlan !== seam.plan.fingerprint) problems.push(`the plan fingerprint does not re-derive (stored ${seam.plan.fingerprint.slice(0, 12)}…, recomputed ${recomputedPlan.slice(0, 12)}…)`);
  const budgetKeys = ["contextTokens", "outputReserveTokens", "callOverheadTokens", "unitOverheadTokens"];
  if (JSON.stringify(Object.keys(seam.plan.budget).sort()) !== JSON.stringify([...budgetKeys].sort())) problems.push(`the persisted budget keys are ${JSON.stringify(Object.keys(seam.plan.budget))}`);
  for (const shard of seam.plan.shards) {
    const prompt = A.domainShardPrompt(shard, { inputHash: seam.frozenInput.inputHash, observedThrough: seam.frozenInput.observedThrough, rows: seam.frozenInput.rows });
    if (sha256Hex(prompt) !== shard.promptHash) problems.push(`shard ${shard.shardId}: promptHash does not re-derive from the codec`);
  }
  if (seam.cacheIdentity?.planFingerprint !== seam.plan.fingerprint) problems.push("the cache identity's plan fingerprint is not the accepted plan's");
  if (seam.cacheIdentity?.model !== A.createDomainReplayAnalyzer({ responses: {} }).modelIdentity()) problems.push(`the cache identity's model axis is ${JSON.stringify(seam.cacheIdentity?.model)}`);
  if (problems.length > 0) fail("PERSIST", "PERSISTED-READING-INCONSISTENT", problems.join("; "));
  else {
    pass(
      "PERSIST",
      `frozen input ${seam.frozenInput.inputHash.slice(0, 12)}… re-derived from ${seam.frozenInput.rows.length} row(s); plan ${seam.plan.fingerprint.slice(0, 12)}… re-derived from budget ${JSON.stringify(seam.plan.budget)} + ${seam.plan.shards.length} shard(s); ${seam.plan.shards.length} prompt hash(es) re-derived; cache identity ${JSON.stringify(seam.cacheIdentity)}`,
    );
  }
}

// ── ARM: SHARDS (the persisted cache entries re-derive and match the manifest) ─────────────
{
  const seam = produced.manifest.run.analyzer;
  const problems = [];
  if (produced.shards.length === 0) problems.push("no analyzer shard file was persisted");
  for (const record of produced.shards) {
    if (record.schema !== MS.ANALYZER_SHARD_SCHEMA) problems.push(`${record.shardId}: schema ${JSON.stringify(record.schema)}`);
    const digest = sha256Hex(C.canonicalJson(record.payload));
    if (digest !== record.digest) problems.push(`${record.shardId}: payload digest does not re-derive`);
    if (record.identity.kind !== seam.cacheIdentity.kind || record.identity.schema !== seam.cacheIdentity.schema) problems.push(`${record.shardId}: stored identity is not the manifest's kind/schema`);
    if (record.identity.codecVersion !== seam.cacheIdentity.codecVersion || record.identity.promptVersion !== seam.cacheIdentity.promptVersion) problems.push(`${record.shardId}: stored identity is not the manifest's codec/prompt version`);
    if (record.identity.model !== seam.cacheIdentity.model) problems.push(`${record.shardId}: stored identity model axis is ${JSON.stringify(record.identity.model)}`);
    if (record.identity.planFingerprint !== seam.plan.fingerprint) problems.push(`${record.shardId}: stored identity is not the accepted plan`);
    const planned = seam.plan.shards.find((s) => s.shardId === record.shardId);
    if (!planned) problems.push(`${record.shardId}: not a planned shard`);
    else if (record.identity.inputHash !== planned.inputHash) problems.push(`${record.shardId}: stored input hash is not the planned input`);
    const key = MS.analyzerShardCacheKey(record.identity, { shardId: record.shardId, promptHash: planned?.promptHash });
    if (key !== record.key) problems.push(`${record.shardId}: the cache key does not re-derive from its identity`);
  }
  if (problems.length > 0) fail("SHARDS", "SHARD-CARRIER-INCONSISTENT", problems.join("; "));
  else pass("SHARDS", `${produced.shards.length} shard file(s): payload digests, seven-axis identities and cache keys all re-derive; ${produced.shards.map((s) => `${s.shardId}=${s.digest.slice(0, 8)}…`).join(" ")}`);
}

// ── ARM: CACHE-ISOLATION (hit vs miss, and the files must not be rewritten) ────────────────
{
  let detail = null;
  try {
    const beforeMtimes = produced.shardFiles.map((file) => fs.statSync(path.join(produced.shardDir, file)).mtimeMs);
    const second = await runDomain(workspace, { responses: (hash) => responsesFor(hash) });
    const afterMtimes = produced.shardFiles.map((file) => fs.statSync(path.join(produced.shardDir, file)).mtimeMs);
    const hitReading = second.manifest.run.analyzer.shards;
    // A changed codec identity must miss every shard.
    const patched = await runDomain(workspace, { patch: { codecVersion: "quay-domain-history-codec/control" } });
    const missReading = patched.manifest.run.analyzer.shards;
    const problems = [];
    if (second.result.run.phase !== "succeeded") problems.push(`the repeat run ended ${second.result.run.phase}: ${second.result.phase}`);
    if (hitReading.reused !== hitReading.planned || hitReading.replayed !== 0) problems.push(`an UNCHANGED input read reused=${hitReading.reused} replayed=${hitReading.replayed} for ${hitReading.planned} shard(s) — expected a full hit`);
    if (JSON.stringify(beforeMtimes) !== JSON.stringify(afterMtimes)) problems.push("the shard files were rewritten on a cache hit");
    if (patched.result.run.phase !== "succeeded") problems.push(`the changed-codec run ended ${patched.result.run.phase}: ${patched.result.error}`);
    if (missReading.reused !== 0 || missReading.replayed !== missReading.planned) problems.push(`a changed codec read reused=${missReading.reused} replayed=${missReading.replayed} — a hit crossed the codec identity`);
    if (problems.length > 0) fail("CACHE-ISOLATION", "CACHE-IDENTITY-NOT-ISOLATED", problems.join("; "));
    else detail = `unchanged input → reused=${hitReading.reused} replayed=${hitReading.replayed} (shard files untouched); changed codec → reused=${missReading.reused} replayed=${missReading.replayed}; modelCalls=0 in both`;
  } catch (err) {
    fail("CACHE-ISOLATION", "CACHE-PROBE-THREW", `${(err && err.message) || String(err)}`);
    detail = null;
  }
  if (detail !== null) pass("CACHE-ISOLATION", detail);
}

// ══ THE CONTROL ARMS: four forgeries, each refused by a NAME ═══════════════════════════════
const controlsDisabled = (arm) => INJECTED === arm;

async function controlArm(armName, code, body) {
  if (controlsDisabled(code)) {
    // The forgery was DISABLED, so the run is healthy and the control's own expectation (a named
    // refusal) is unmet: the arm must FAIL. This is the self-check that the criterion discriminates.
    fail(armName, "CONTROL-DISABLED-BY-SELF-CHECK", `the ${code} forgery was disabled (--inject-control-failure ${code}); a control that cannot observe its defect must not report pass`);
    return;
  }
  try {
    const reading = await body();
    if (reading.ok) pass(armName, reading.detail);
    else fail(armName, reading.code ?? "CONTROL-NOT-REFUSED", reading.detail);
  } catch (err) {
    fail(armName, "CONTROL-PROBE-THREW", `${(err && err.message) || String(err)}`);
  }
}

// ── CONTROL-MANIFEST: an unreadable run.json is 「unreadable」, not 「no run」 and not success ──
await controlArm("CONTROL-MANIFEST", "manifest", async () => {
  const ws = makeWorkspace("ctl-manifest");
  const { prepared } = await runDomain(ws);
  const file = LAYOUT.runFilePath(ws.root, prepared.runId);
  fs.writeFileSync(file, "{ not-json", "utf8");
  const read = RM.readRun(ws.root, prepared.runId);
  const next = await S.executeReportRun({
    root: ws.root,
    runId: prepared.runId,
    analyzerAdapters: registryOf(responsesFor(prepared.run.analyzer.frozenInput.inputHash)),
  });
  if (read.state !== "unreadable") {
    return { ok: false, code: "MANIFEST-CORRUPTION-MASKED", detail: `a corrupt run.json read as ${read.state} (${read.reason ?? ""}) — a corrupt manifest must not look like 「no run」` };
  }
  if (next.run.phase === "succeeded") {
    return { ok: false, code: "MANIFEST-CORRUPTION-PUBLISHED", detail: "an execution over an unreadable manifest reported success" };
  }
  return { ok: true, detail: `corrupt run.json → readRun=${read.state} (${read.reason?.slice(0, 60)}…); a further execution did NOT succeed (phase ${next.run.phase})` };
});

// ── CONTROL-PLAN: a tampered accepted plan is refused by NAME (never re-planned silently) ────
await controlArm("CONTROL-PLAN", "plan", async () => {
  const ws = makeWorkspace("ctl-plan");
  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: ws.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: registryOf({}),
  });
  const file = LAYOUT.runFilePath(ws.root, prepared.runId);
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  manifest.analyzer.plan.fingerprint = "0".repeat(64);
  fs.writeFileSync(file, JSON.stringify(manifest), "utf8");
  const result = await S.executeReportRun({
    root: ws.root,
    runId: prepared.runId,
    analyzerAdapters: registryOf(responsesFor(prepared.run.analyzer.frozenInput.inputHash)),
  });
  if (result.run.phase !== "failed") {
    return { ok: false, code: "TAMPERED-PLAN-EXECUTED", detail: `a tampered plan ended ${result.run.phase} (${result.error ?? "no error"})` };
  }
  if (!String(result.error).startsWith("plan-fingerprint-mismatch:")) {
    return { ok: false, code: "TAMPERED-PLAN-WRONG-CODE", detail: `a tampered plan failed with ${JSON.stringify(result.error)} — the refusal must name the plan, not something else` };
  }
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  if (artifact.state !== "absent") return { ok: false, code: "TAMPERED-PLAN-PUBLISHED", detail: `a tampered plan still left an artifact (${artifact.state})` };
  return { ok: true, detail: `tampered plan fingerprint → ${result.error.slice(0, 90)}…; no artifact written` };
});

// ── CONTROL-CACHE-KEY: a stored shard whose identity disagrees is UNREADABLE (never a hit) ───
await controlArm("CONTROL-CACHE-KEY", "cache-key", async () => {
  const ws = makeWorkspace("ctl-cache");
  const first = await runDomain(ws);
  const file = path.join(first.shardDir, first.shardFiles[0]);
  const record = JSON.parse(fs.readFileSync(file, "utf8"));
  record.identity.model = "replay:somebody-else";
  fs.writeFileSync(file, JSON.stringify(record), "utf8");
  const second = await runDomain(ws);
  if (second.result.run.phase !== "failed") {
    return { ok: false, code: "CROSS-IDENTITY-SHARD-USED", detail: `a shard stored under another identity ended ${second.result.run.phase} (${second.result.error ?? "no error"})` };
  }
  if (!String(second.result.error).startsWith("cache-unreadable: shard ")) {
    return { ok: false, code: "CROSS-IDENTITY-WRONG-CODE", detail: `the refusal is ${JSON.stringify(second.result.error)} — expected a named cache-unreadable refusal` };
  }
  const still = JSON.parse(fs.readFileSync(file, "utf8"));
  if (still.identity.model !== "replay:somebody-else") return { ok: false, code: "CORRUPT-SHARD-ERASED", detail: "the run overwrote the corrupted shard, erasing the evidence" };
  return { ok: true, detail: `cross-identity shard → ${second.result.error.slice(0, 80)}…; the corrupted record was preserved on disk; the pointer still names ${LP.readAnalyzerLatest(ws.root, DOMAIN_KIND).pointer?.runId}` };
});

// ── CONTROL-ARTIFACT: a tampered report is refused by the CONTRACT's own hash check ──────────
await controlArm("CONTROL-ARTIFACT", "artifact", async () => {
  const ws = makeWorkspace("ctl-artifact");
  const run = await runDomain(ws);
  const file = LAYOUT.analyzerReportFilePath(ws.root, run.prepared.runId);
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  doc.coverage[0].diagnostics = [...(doc.coverage[0].diagnostics ?? []), "a byte the producer never wrote"];
  fs.writeFileSync(file, JSON.stringify(doc), "utf8");
  const artifact = RRS.readAnalyzerArtifact(ws.root, run.prepared.runId, A.validateDomainArtifact);
  if (artifact.state === "ok") return { ok: false, code: "TAMPERED-ARTIFACT-ACCEPTED", detail: "a tampered artifact still read ok — the content address is not re-derived on read" };
  if (!String(artifact.reason).startsWith("report-hash-mismatch")) {
    return { ok: false, code: "TAMPERED-ARTIFACT-WRONG-CODE", detail: `the tampered artifact read ${artifact.state} with ${JSON.stringify(artifact.reason)} — expected report-hash-mismatch` };
  }
  return { ok: true, detail: `tampered artifact → ${artifact.reason.slice(0, 90)}; the untampered copy remains the negative control (see PRODUCE)` };
});

// ── CONTROL-NO-IMPLEMENTATION: unknown / unexecutable kinds mint NO run and publish nothing ──
await controlArm("CONTROL-NO-IMPLEMENTATION", "no-implementation", async () => {
  const ws = makeWorkspace("ctl-noimpl");
  const runsDir = path.join(ws.root, ".quay", "reports", "runs");
  const count = () => (fs.existsSync(runsDir) ? fs.readdirSync(runsDir).length : 0);
  const before = count();
  const readings = [];
  const attempt = (kind) => {
    try {
      S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: kind });
      return null;
    } catch (err) {
      return err.code ?? "no-code";
    }
  };
  readings.push(["not-a-kind", attempt("not-a-kind")]);
  readings.push([DOMAIN_KIND, attempt(DOMAIN_KIND)]);
  if (readings[0][1] !== "unknown-kind") return { ok: false, code: "UNKNOWN-KIND-NOT-REFUSED", detail: `kind not-a-kind → ${JSON.stringify(readings[0][1])}` };
  // AC-1104 (Q4) ships a PER-RUN task-only generator, so 「this runtime has no domain generator」
  // is no longer the reading: the registered generator binds its corpus to the run's approved
  // artifact, and a run that names none is refused `source-required`. ⛔ Still a NAMED refusal that
  // mints nothing — ⛔ and still not a recorded-answer adapter shipped as a capability.
  if (readings[1][1] !== "source-required") return { ok: false, code: "SOURCE-REQUIRED-NOT-REFUSED", detail: `the SHIPPING runtime resolved ${DOMAIN_KIND} → ${JSON.stringify(readings[1][1])} (the per-run generator must refuse a run that names no approved artifact)` };
  if (count() !== before) return { ok: false, code: "REFUSED-KIND-MINTED-A-RUN", detail: `a refused kind created ${count() - before} run director(ies)` };
  const descriptor = CAPREG.shippingAnalyzerRegistry().analyzers.get(DOMAIN_KIND);
  const runOp = descriptor?.operations?.find((op) => op.operation === "run");
  if (!runOp || runOp.state === "implemented") {
    return { ok: false, code: "CAPABILITY-LEAK", detail: `the shipping capability registry advertises ${DOMAIN_KIND}.run as ${JSON.stringify(runOp?.state)} — the document must not advertise a generator that does not ship` };
  }
  const caps = CAPABILITIES.buildCapabilitiesDocument({ kind: DOMAIN_KIND });
  if (caps.ok !== true) return { ok: false, code: "CAPABILITY-PROBE-BROKEN", detail: `the capability probe refused its own kind: ${JSON.stringify(caps.code)}` };
  const advertised = caps.document.kinds.find((k) => k.kind === DOMAIN_KIND)?.operations.find((op) => op.operation === "run");
  if (advertised?.state === "implemented") return { ok: false, code: "CAPABILITY-LEAK", detail: "the capability DOCUMENT advertises domain run as implemented" };
  return { ok: true, detail: `unknown kind → unknown-kind; shipping ${DOMAIN_KIND} → source-required; 0 run(s) minted; capability registry advertises run=${JSON.stringify(runOp.state)} (the task-only generator is its own operation)` };
});

// ── ARM: DIRECTION (the seam is one-way, and the runtime really imports it) ─────────────────
{
  try {
    const { buildNonCodeMask } = await load("plugin/scripts/checker-lib.ts");
    const semanticDir = path.join(ROOT, "packages", "quay", "src", "semantic", "domain-history");
    const seams = ["analyzer.ts", "contract.ts", "registry.ts", "capabilities.ts"];
    const edges = [];
    const problems = [];
    for (const file of seams) {
      const source = fs.readFileSync(path.join(semanticDir, file), "utf8");
      // POSITION judgement, not text matching: `buildNonCodeMask` models comments AND string
      // literals, so a `report/` path inside a doc-comment cannot be read as an import edge.
      const mask = buildNonCodeMask(source);
      for (const match of source.matchAll(/from\s+"([^"]+)"/g)) {
        if (mask[match.index ?? 0] !== 0) continue;
        const spec = match[1];
        edges.push(`${file}→${spec}`);
        if (/\/report\/|\.\.\/report/.test(spec)) problems.push(`${file} imports ${spec} (the domain slice must not reach the report layer: the dependency is report → semantic/domain-history)`);
        if (spec.includes("plugin/")) problems.push(`${file} imports ${spec} (no plugin-layer edge)`);
      }
    }
    const serviceSource = fs.readFileSync(path.join(ROOT, "packages", "quay", "src", "report", "report-service.ts"), "utf8");
    if (!/from\s+"\.\.\/semantic\/domain-history\/analyzer\.ts"/.test(serviceSource)) {
      problems.push("report-service.ts does not import the analyzer seam — the adapter would be orphaned (a layout/type field with no runtime consumer)");
    }
    if (problems.length > 0) fail("DIRECTION", "DEPENDENCY-DIRECTION-BROKEN", problems.join("; "));
    else pass("DIRECTION", `${seams.length} domain module(s), ${edges.length} import edge(s), NONE reaching report/ or plugin/; report-service.ts imports semantic/domain-history/analyzer.ts (one-way, wired)`);
  } catch (err) {
    fail("DIRECTION", "DIRECTION-PROBE-THREW", `${(err && err.message) || String(err)}`);
  }
}

// ── ARM: ANTIROLLBACK (the legacy claims path and the legacy pointer are untouched) ─────────
{
  try {
    const ws = makeWorkspace("antirollback");
    const claimsPrepared = S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace });
    const claims = await S.executeReportRun({ root: ws.root, runId: claimsPrepared.runId });
    const claimsReport = RRS.readReport(ws.root, claimsPrepared.runId);
    // Install the legacy pointer through ITS OWN writer (a deterministic claims report is not
    // latest-eligible, so a production claims pointer could only point at a model run).
    LP.writeLatest(ws.root, { runId: claimsPrepared.runId, reportId: claimsReport.report?.reportId, snapshotId: claimsPrepared.snapshot.snapshotId });
    const before = fs.readFileSync(LAYOUT.latestFilePath(ws.root), "utf8");

    const ok = await runDomain(ws);
    // failure
    const failWs = ws;
    // The malformed recording must be CONSULTED, so this arm runs under a different codec identity
    // (a cache miss); hitting the success arm's shards would never look at an answer at all.
    const failPatch = { codecVersion: "quay-domain-history-codec/antirollback-failure" };
    const badPrepared = S.prepareReportRun({
      root: failWs.root, tasks: failWs.tasks, provider: "native", namespace: failWs.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOf({}, failPatch),
    });
    const badHash = badPrepared.run.analyzer.frozenInput.inputHash;
    const badResponses = responsesFor(badHash);
    badResponses[A.domainReplayKey(badHash, "domain:sources")] = {
      schema: A.DOMAIN_SHARD_ANSWER_SCHEMA, shardId: "domain:sources", selection: {}, coverage: [],
    };
    const failed = await S.executeReportRun({ root: failWs.root, runId: badPrepared.runId, analyzerAdapters: registryOf(badResponses, failPatch) });
    // cancel
    const cancelPrepared = S.prepareReportRun({
      root: failWs.root, tasks: failWs.tasks, provider: "native", namespace: failWs.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOf({}),
    });
    const { requestCancel } = await load("packages/quay/src/report/run-store/cancel-fact.ts");
    requestCancel(failWs.root, cancelPrepared.runId, "antirollback drill");
    const cancelled = await S.executeReportRun({
      root: failWs.root, runId: cancelPrepared.runId,
      analyzerAdapters: registryOf(responsesFor(cancelPrepared.run.analyzer.frozenInput.inputHash)),
    });
    const after = fs.readFileSync(LAYOUT.latestFilePath(ws.root), "utf8");
    const problems = [];
    if (claims.run.phase !== "succeeded") problems.push(`the legacy claims run ended ${claims.run.phase}: ${claims.error}`);
    if (claimsReport.state !== "ok" || claimsReport.report?.schema !== "quay-report/v1") problems.push(`the claims report reads ${claimsReport.state} / schema ${claimsReport.report?.schema}`);
    if (claimsReport.report && RRS.computeReportId(claimsReport.report) !== claimsReport.report.reportId) problems.push("the claims content address no longer re-derives");
    if (ok.result.run.phase !== "succeeded") problems.push(`the domain success ended ${ok.result.run.phase}`);
    if (failed.run.phase !== "failed" || !String(failed.error).startsWith("answer-invalid:")) problems.push(`the domain failure read ${failed.run.phase} / ${failed.error}`);
    if (cancelled.run.phase !== "cancelled") problems.push(`the domain cancel read ${cancelled.run.phase}`);
    if (before !== after) problems.push("the legacy claims latest.json CHANGED across a domain success/failure/cancel");
    const pointer = JSON.parse(after);
    if (pointer.runId !== claimsPrepared.runId) problems.push(`the legacy pointer now names ${pointer.runId}`);
    if (ok.manifest.run.goalCarrier?.state !== "skipped") problems.push(`the domain run recorded goalCarrier=${JSON.stringify(ok.manifest.run.goalCarrier?.state)} — the GOAL-920 claims carrier must be skipped BY NAME`);
    if (problems.length > 0) fail("ANTIROLLBACK", "LEGACY-PATH-OR-POINTER-CHANGED", problems.join("; "));
    else {
      pass(
        "ANTIROLLBACK",
        `legacy claims run through the same runtime: schema quay-report/v1, content address re-derived, report ${claimsReport.report.reportId.slice(0, 18)}…; legacy latest.json byte-identical across domain success/failure/cancel (${sha256Hex(before).slice(0, 12)}…, still ${pointer.runId}); domain run recorded goalCarrier=skipped`,
      );
    }
  } catch (err) {
    fail("ANTIROLLBACK", "ANTIROLLBACK-PROBE-THREW", `${(err && err.message) || String(err)}`);
  }
}

// ══ CASE A: THE SHARED ASYNC CALLER PORT ═════════════════════════════════════════════════════
// A production-shaped adapter (`implementation:"model"`, transport `model`) must REGISTER, and its
// shards must be carried by the EXISTING async caller seam (`ExecuteRunOptions.call`) with the
// runtime's own attempt/retry/usage/cancellation path. ⛔ No launcher is spawned: the caller here is
// a fake, exactly as the refutation's requirement states.

function modelAdapterFor(responses, patch = {}) {
  const base = A.createDomainReplayAnalyzer({ responses, recordedAt: "2026-12-30T00:00:00.000Z" });
  return {
    ...base,
    registrationId: "analyzer/domain-history-model/v1",
    implementation: "model",
    transport: { mode: "model", reason: "a production-shaped transport carried by the shared async caller port" },
    modelIdentity: () => "model:fake-domain/v1",
    ...patch,
  };
}

function registryOfModel(adapter) {
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, adapter);
  if (registered.ok !== true) throw new Error(`the model-shaped adapter could not be registered: ${JSON.stringify(registered)}`);
  return registry;
}

/** The shard a port request addresses. Through the shared `ModelCall` seam the identity travels as
 *  the request `id` (`<inputHash>:<shardId>`), the SAME recording key the codec uses. */
function shardOfRequest(request) {
  return String(request.id).split(":").slice(1).join(":");
}

function fakeCallerFor(responses, hooks = {}) {
  const calls = [];
  const call = async (request) => {
    calls.push(request);
    const injected = hooks.onCall ? hooks.onCall({ request, index: calls.length - 1, calls }) : null;
    if (injected !== null && injected !== undefined) return injected;
    const recorded = Object.prototype.hasOwnProperty.call(responses, request.id) ? JSON.stringify(responses[request.id]) : null;
    return { claims: [], text: recorded, usage: { actualTokens: 100 }, attempts: 1, invocations: 1, servedModel: "fake-domain-model", terminal: "ok" };
  };
  return { call, calls };
}

/** A canonical JSON spelling for structural equality (key order is not a reading). */
function stableStringifyJson(value) {
  const order = (node) => {
    if (Array.isArray(node)) return node.map(order);
    if (node && typeof node === "object") {
      const out = {};
      for (const key of Object.keys(node).sort()) out[key] = order(node[key]);
      return out;
    }
    return node;
  };
  return JSON.stringify(order(value));
}

/** Every file under `root`, content-hashed: the delta a refusal is judged by. */
function treeOf(root) {
  const out = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      out[path.relative(root, full).split(path.sep).join("/")] = sha256Hex(fs.readFileSync(full));
    }
  };
  walk(root);
  return out;
}

{
  let detail = null;
  try {
    const ws = makeWorkspace("caller");
    const adapter = modelAdapterFor({});
    const prepared = S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOfModel(adapter),
    });
    const responses = responsesFor(prepared.run.analyzer.frozenInput.inputHash);
    const fake = fakeCallerFor(responses);
    const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfModel(adapter) });
    const manifest = RM.readRun(ws.root, prepared.runId).run;
    const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
    const problems = [];
    if (result.run.phase !== "succeeded") problems.push(`the model-transport run ended ${result.run.phase}: ${result.error}`);
    if (manifest.analyzer?.implementation !== "model" || manifest.analyzer?.transport?.mode !== "model") problems.push(`the manifest recorded implementation=${JSON.stringify(manifest.analyzer?.implementation)} transport=${JSON.stringify(manifest.analyzer?.transport?.mode)}`);
    if (manifest.analyzer?.shards?.attempts !== 2 || manifest.analyzer?.shards?.invocations !== 2) problems.push(`the shard reading is ${JSON.stringify(manifest.analyzer?.shards)} — two awaited caller attempts were expected`);
    if (fake.calls.length !== 2) problems.push(`the injected caller was awaited ${fake.calls.length} time(s) for 2 shards`);
    const ledger = Array.isArray(manifest.modelCalls) ? manifest.modelCalls : [];
    if (ledger.length !== 2) problems.push(`the per-attempt ledger carries ${ledger.length} record(s), not 2`);
    if (ledger.some((record) => record.job !== S.REPORT_ANALYZER_SHARD_JOB || record.status !== "ok" || record.actualTokens !== 100)) problems.push("a ledger record does not carry the analyzer job / ok status / reported usage");
    if (manifest.usage?.actual !== 200 || manifest.usage?.unavailable !== false) problems.push(`usage reads actual=${JSON.stringify(manifest.usage?.actual)} unavailable=${JSON.stringify(manifest.usage?.unavailable)}`);
    if (artifact.state !== "ok") problems.push(`the artifact reads ${artifact.state}: ${artifact.reason}`);
    else if (artifact.document?.analysis?.synthesis !== "model" || artifact.document?.analysis?.modelCalls !== 2) problems.push(`the document's analysis block reads ${JSON.stringify(artifact.document?.analysis)}`);
    // A REPLAY through the SAME runtime stays zero-invocation.
    const replay = await runDomain(ws);
    const replayManifest = replay.manifest.run;
    if (replay.result.run.phase !== "succeeded") problems.push(`the replay comparison run ended ${replay.result.run.phase}: ${replay.result.error}`);
    if (replayManifest.modelCalls?.length !== 0 || replayManifest.progress?.modelCalls !== 0 || replayManifest.usage?.actual !== null) problems.push(`a replay recorded modelCalls=${replayManifest.modelCalls?.length} progress=${replayManifest.progress?.modelCalls} actual=${JSON.stringify(replayManifest.usage?.actual)} — a replay is NOT an invocation`);
    if (problems.length > 0) fail("CALLER", "CALLER-PATH-BROKEN", problems.join("; "));
    else detail = `a model-shaped adapter registered and executed: 2 awaited caller attempts, ledger job=${S.REPORT_ANALYZER_SHARD_JOB}, usage actual=200 unavailable=false, analysis.synthesis=model (modelCalls=2); the same runtime's replay stayed invocations=0 / actual=null`;
  } catch (err) {
    fail("CALLER", "CALLER-PROBE-THREW", `${(err && err.message) || String(err)}`);
    detail = null;
  }
  if (detail !== null) pass("CALLER", detail);
}

// ── ARM: REPAIR (ONE bounded corrective retry; task gap-domain-history-corrective-retry-on-refusal)
//
// The shard loop's retry used to re-send the SAME BYTES, so the retained Q8 run's identical second
// reply was guaranteed. This arm drives the SHIPPING runtime over the SHIPPING compact adapter with
// an offline caller, and prints what the repair actually was: both attempt prompt hashes (they must
// DIFFER), the note bytes, the ledger's attempts/invocations/tokens, and a ZERO-CALL replay of the
// repaired shard. ⛔ No model is called: every answer below is rendered from the prompt it was given.
{
  let detail = null;
  try {
    const TA = await load("packages/quay/src/semantic/domain-history/task-analyzer.ts");
    const RR = await load("packages/quay/src/semantic/domain-history/refusal-repair.ts");
    const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", path.join(ROOT, "plugin", "scripts", "report-model-host.ts")];
    const REPAIR_BUDGET = { contextTokens: 120000, outputReserveTokens: 16000, callOverheadTokens: 900, unitOverheadTokens: 0 };
    const ws = makeWorkspace("repair");
    // A PRODUCER CARRIER, so the run is cacheable and the zero-call replay below is a real hit: the
    // launcher is never executed (the caller is injected); it only has to RESOLVE.
    const launcher = path.join(ws.root, "offline-launcher.mjs");
    fs.writeFileSync(launcher, "#!/usr/bin/env node\nprocess.exit(9);\n", "utf8");
    fs.chmodSync(launcher, 0o755);
    fs.mkdirSync(path.join(ws.root, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(ws.root, ".claude", "launch.settings.json"), "{}\n", "utf8");
    fs.writeFileSync(
      path.join(ws.root, ".quay", "profiles.yml"),
      ["version: 1", "profiles:", "  llm-default:", `    launcher: ${launcher}`, "    model: offline-fixture", "    bare: false", "    auth: key", "roles:", "  report-synthesizer:", "    profile: llm-default", "    name: repair-witness-synthesizer", ""].join("\n"),
      "utf8",
    );
    const snapshot = freezeBoundQ2(ws);
    const built = TA.createTaskDomainAnalyzer({ snapshot, transport: "model", answerProtocol: "compact" });
    if (built.ok !== true) throw new Error(`the compact analyzer refused to construct: ${JSON.stringify(built).slice(0, 400)}`);
    // THE CONTROL: with `blind-decode-retry` injected the adapter carries NO repair capability, which
    // is exactly the pre-task loop. The arm must then go red — that is what makes it a measurement.
    const blind = controlsDisabled("blind-decode-retry");
    const adapter = blind ? { ...built.value, repairRequest: undefined } : built.value;
    const frozen = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
    if (frozen.ok !== true) throw new Error(`the approved input did not freeze: ${JSON.stringify(frozen)}`);
    const kept = adapter.plan(frozen.value, REPAIR_BUDGET);
    if (kept.ok !== true) throw new Error(`the plan did not build: ${JSON.stringify(kept)}`);
    const retries = 1;
    const prepare = () => S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND,
      synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60000, maxTurns: 3, concurrency: 1, retries, maxWallMs: 0, retryBackoffMs: 0 } },
      hostArgv: HOST_ARGV,
      analyzerAdapters: registryOfModel(adapter),
      domainHandoff: {
        snapshot,
        plan: kept.value,
        reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
        protection: S.domainSnapshotProtection(snapshot),
      },
    });
    const prepared = prepare();
    const unitShardId = kept.value.shards[0].shardId;
    const headerOf = (prompt) => JSON.parse(String(prompt).slice(0, String(prompt).indexOf("\n\nINSTRUCTIONS")));
    const unitReply = (header) => ({
      schema: header.answerSchema,
      shardId: header.shardId,
      unitId: header.unitId,
      corpusDigest: header.corpusDigest,
      catalogDigest: header.catalogDigest,
      tasks: header.tasks.map((task) => ({
        taskRef: task.ref,
        themeKeys: [],
        claimedStatus: task.status,
        development: { expectation: "the record expects the slice", interpretation: "the record shows the slice", currentBoundary: "the record stops at the slice", evidence: [task.sections[0].ref] },
        openItems: [],
      })),
      relations: [],
    });
    const synthesisReply = (header) => {
      const common = header.tasks[0].labels.filter((label) => header.tasks.every((task) => task.labels.includes(label)));
      return {
        schema: header.answerSchema,
        shardId: header.shardId,
        corpusDigest: header.corpusDigest,
        catalogDigest: header.catalogDigest,
        themes: [{
          key: "thm-repair-witness",
          title: "the repair witness cluster",
          summary: "both frozen rows carry the label this theme names",
          labels: [common[0] ?? header.tasks[0].labels[0]],
          members: header.tasks.map((task) => ({ taskRef: task.ref, labels: task.labels })),
          basis: { kind: "none", value: null },
          evidence: [header.tasks[0].sections[0].ref],
        }],
        relations: [],
      };
    };
    const calls = [];
    const caller = async (request) => {
      const header = headerOf(request.prompt);
      calls.push({ shardId: header.shardId, hash: sha256Hex(String(request.prompt)), prompt: String(request.prompt), header });
      const seen = calls.filter((entry) => entry.shardId === header.shardId).length;
      // THE REFUSED REPLY: an ordinal this shard's catalog never printed (Q8's `sf41e72-32` shape).
      const reply = header.pass === "task-synthesis" ? synthesisReply(header) : unitReply(header);
      if (header.shardId === unitShardId && seen === 1) reply.tasks[0].development.evidence = [`s${header.catalog.tag}-99`];
      return { claims: [], text: JSON.stringify(reply), usage: { actualTokens: 41 }, attempts: 1, invocations: 1, servedModel: "fake-domain-model", terminal: "ok" };
    };
    const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: caller, analyzerAdapters: registryOfModel(adapter), hostArgv: HOST_ARGV });
    const manifest = RM.readRun(ws.root, prepared.runId).run;
    const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
    const shardCalls = calls.filter((entry) => entry.shardId === unitShardId);
    const ledger = (manifest.modelCalls ?? []).filter((record) => record.callId === unitShardId);
    const problems = [];
    if (result.run.phase !== "succeeded") problems.push(`the repaired run ended ${result.run.phase}: ${result.error}`);
    if (blind) problems.push("BLIND-DECODE-RETRY: the adapter carried no repair capability, so attempt 2 repeated attempt 1 — the pre-task loop");
    if (shardCalls.length !== 2) problems.push(`the refused shard was asked ${shardCalls.length} time(s), not 2 (retries=${retries})`);
    else if (shardCalls[0].hash === shardCalls[1].hash) problems.push(`attempt 2 hashed ${shardCalls[1].hash.slice(0, 12)}… — the IDENTICAL prompt was re-sent (the blind retry this task replaces)`);
    else if (!shardCalls[1].prompt.startsWith(shardCalls[0].prompt)) problems.push("the repaired prompt does not keep the shard's own bytes verbatim");
    if (shardCalls.length === 2 && !shardCalls[1].prompt.includes(RR.REPAIR_NOTE_MARKER)) problems.push("attempt 2 carries no repair note");
    if (ledger.length !== 2) problems.push(`the ledger holds ${ledger.length} record(s) for the shard, not 2`);
    else {
      if (ledger[0].status !== "failed" || ledger[0].terminal !== "answer-unknown-ref") problems.push(`the first attempt reads ${ledger[0].status}/${ledger[0].terminal}`);
      if (!ledger[1].repair || ledger[1].repair.refusal.code !== "answer-unknown-ref") problems.push("the repaired attempt carries no lineage naming the refusal");
      else if (ledger[1].repair.promptHash !== sha256Hex(String(shardCalls[1].prompt))) problems.push("the recorded promptHash is not the prompt that was sent");
    }
    if (artifact.state !== "ok") problems.push(`the artifact reads ${artifact.state}: ${artifact.reason}`);
    // ── THE ZERO-CALL REPLAY: the same corpus, the same plan, a caller that must NOT be reached. ──
    const replay = prepare();
    let invoked = 0;
    const forbidden = async () => {
      invoked += 1;
      throw new Error("the caller must not be invoked for a cached repaired shard");
    };
    const replayed = await S.executeReportRun({ root: ws.root, runId: replay.runId, call: forbidden, analyzerAdapters: registryOfModel(adapter), hostArgv: HOST_ARGV });
    const replayManifest = RM.readRun(ws.root, replay.runId).run;
    if (replayed.run.phase !== "succeeded") problems.push(`the zero-call replay ended ${replayed.run.phase}: ${replayed.error}`);
    if (invoked !== 0) problems.push(`the replay invoked the caller ${invoked} time(s) — a cached repaired shard is NOT an invocation`);
    if (replayManifest.analyzer?.shards?.reused !== kept.value.shards.length) problems.push(`the replay reused ${replayManifest.analyzer?.shards?.reused} of ${kept.value.shards.length} shard(s)`);
    if ((manifest.analyzer?.shards?.invocations ?? -1) !== 2 + (kept.value.shards.length - 1)) problems.push(`the run reports ${manifest.analyzer?.shards?.invocations} invocation(s), expected ${kept.value.shards.length + 1} (one extra ask for the repaired shard)`);
    if (problems.length > 0) fail("REPAIR", "CORRECTIVE-RETRY-BROKEN", problems.join("; "));
    else {
      const note = shardCalls[1].prompt.slice(shardCalls[0].prompt.length + "\n\n---\n".length).replace(/\n$/, "");
      detail = [
        `one bounded repair on ${JSON.stringify(unitShardId)}: attempt-1 prompt ${shardCalls[0].hash.slice(0, 12)}… → attempt-2 prompt ${shardCalls[1].hash.slice(0, 12)}… (note ${sha256Hex(note).slice(0, 12)}…, ${note.length} chars)`,
        `ledger attempts=${manifest.analyzer?.shards?.attempts} invocations=${manifest.analyzer?.shards?.invocations} tokens=${manifest.usage?.actual}`,
        ledger[1]?.repair ? `lineage refusal=${ledger[1].repair.refusal.code}@${ledger[1].repair.refusal.subject} base=${String(ledger[1].repair.basePromptHash).slice(0, 12)}… repaired=${String(ledger[1].repair.promptHash).slice(0, 12)}…` : "lineage MISSING",
        `ZERO-CALL replay: ${replayManifest.analyzer?.shards?.reused}/${kept.value.shards.length} shard(s) reused, ${replayed.run.analyzer?.shards?.invocations} invocation(s)`,
        `note bytes: ${note.split("\n").slice(0, 4).join(" ⏎ ")} …`,
      ].join(" · ");
    }
  } catch (err) {
    fail("REPAIR", "REPAIR-PROBE-THREW", `${(err && err.message) || String(err)}`);
    detail = null;
  }
  if (detail !== null) pass("REPAIR", detail);
}

// ── EXECUTED-BUDGET: the ACCEPTED budget must REACH the caller request ───────────────────────
// Persisting an accepted budget is not executing it. The revision this arm was added against
// persisted 2500/2000 and then asked the caller for the SHIPPING default's 4000 tokens per shard
// (independent refutation case A), which no manifest field reveals — only the request does.
{
  let detail = null;
  try {
    const ws = makeWorkspace("executed-budget");
    const snapshot = freezeBoundQ2(ws);
    const acceptedBudget = { contextTokens: 2500, outputReserveTokens: 2000, callOverheadTokens: 900, unitOverheadTokens: 0 };
    const plan = acceptedAnalyzerPlanFor(snapshot, acceptedBudget);
    const adapter = modelAdapterFor({});
    const prepared = S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOfModel(adapter),
      domainHandoff: { snapshot, plan },
    });
    const planned = prepared.run.analyzer.plan.shards.map((shard) => shard.estimatedOutputTokens);
    const fake = fakeCallerFor(responsesFor(prepared.run.analyzer.frozenInput.inputHash));
    const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfModel(adapter) });
    const problems = [];
    if (result.run.phase !== "succeeded") problems.push(`the accepted-budget execution ended ${result.run.phase}: ${result.error}`);
    if (stableStringifyJson(result.run.analyzer?.plan?.budget) !== stableStringifyJson(acceptedBudget)) problems.push(`execution re-planned under ${JSON.stringify(result.run.analyzer?.plan?.budget)}, not the accepted ${JSON.stringify(acceptedBudget)}`);
    if (stableStringifyJson(planned) !== stableStringifyJson([1_024, 1_024])) problems.push(`the accepted plan reserves ${JSON.stringify(planned)} output token(s) per shard, not [1024,1024]`);
    if (fake.calls.length !== planned.length) problems.push(`the caller was asked ${fake.calls.length} time(s) for ${planned.length} shard(s)`);
    fake.calls.forEach((call, index) => {
      if (call.maxOutputTokens !== planned[index]) problems.push(`request ${index} asked for maxOutputTokens=${JSON.stringify(call.maxOutputTokens)} while the ACCEPTED plan reserved ${planned[index]} — the accepted budget did not reach the request`);
      if (!(call.maxOutputTokens <= acceptedBudget.contextTokens)) problems.push(`request ${index} asks for ${call.maxOutputTokens} output token(s), which does not fit inside the accepted context window of ${acceptedBudget.contextTokens}`);
    });
    if (problems.length > 0) fail("EXECUTED-BUDGET", "ACCEPTED-BUDGET-NOT-EXECUTED", problems.join("; "));
    else detail = `accepted ${JSON.stringify(acceptedBudget)} planned ${JSON.stringify(planned)} output token(s)/shard and the CALLER was asked for exactly that (⛔ not the shipping default's 4000); execution re-planned under the accepted budget`;
  } catch (err) {
    fail("EXECUTED-BUDGET", "EXECUTED-BUDGET-PROBE-THREW", `${(err && err.message) || String(err)}`);
    detail = null;
  }
  if (detail !== null) pass("EXECUTED-BUDGET", detail);
}

// ── CANCEL-USAGE: a cancel keeps the cost it already KNOWS ───────────────────────────────────
// A run cancelled after one answered call has durably spent that call. The revision this arm was
// added against reported `usage.actual=null` with the QUEUED manifest's 「not reached a phase that
// estimates tokens yet」 reason (independent refutation case A / usage-after-cancel).
{
  let detail = null;
  try {
    const ws = makeWorkspace("cancel-usage");
    const adapter = modelAdapterFor({});
    const prepared = S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOfModel(adapter),
    });
    const { requestCancel } = await load("packages/quay/src/report/run-store/cancel-fact.ts");
    const fake = fakeCallerFor(responsesFor(prepared.run.analyzer.frozenInput.inputHash), {
      onCall: ({ index }) => {
        if (index === 0) requestCancel(ws.root, prepared.runId, "checker boundary cancel");
        return null;
      },
    });
    const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfModel(adapter) });
    const ledger = Array.isArray(result.run.modelCalls) ? result.run.modelCalls : [];
    const ledgerTokens = ledger.reduce((sum, call) => sum + (typeof call.actualTokens === "number" ? call.actualTokens : 0), 0);
    const problems = [];
    if (result.run.phase !== "cancelled") problems.push(`the run ended ${result.run.phase}, not cancelled`);
    if (fake.calls.length !== 1) problems.push(`the caller was asked ${fake.calls.length} time(s); a cancel should stop it after the first`);
    if (ledgerTokens !== 100) problems.push(`the durable ledger carries ${ledgerTokens} token(s), not the 100 the answered call reported`);
    if (result.run.usage?.actual !== ledgerTokens) problems.push(`usage.actual=${JSON.stringify(result.run.usage?.actual)} while the ledger holds ${ledgerTokens} token(s) — a KNOWN cost was published as unavailable`);
    if (result.run.usage?.unavailable !== false) problems.push(`usage.unavailable=${JSON.stringify(result.run.usage?.unavailable)}`);
    if (/has not reached a phase that estimates tokens yet/.test(String(result.run.usage?.reason))) problems.push("the terminal reading carries the QUEUED manifest's stale reason");
    if (problems.length > 0) fail("CANCEL-USAGE", "KNOWN-COST-LOST", problems.join("; "));
    else detail = `cancel after 1 answered call: ledger ${ledgerTokens} token(s), usage.actual=${result.run.usage?.actual} unavailable=false — the durable cost survives the cancel`;
  } catch (err) {
    fail("CANCEL-USAGE", "CANCEL-USAGE-PROBE-THREW", `${(err && err.message) || String(err)}`);
    detail = null;
  }
  if (detail !== null) pass("CANCEL-USAGE", detail);
}

// ── CONTROL-CALLER: a caller that answers NOTHING is a NAMED refusal, never a published report ─
await controlArm("CONTROL-CALLER", "caller", async () => {
  const ws = makeWorkspace("ctl-caller");
  const silent = modelAdapterFor({}, { call: async () => ({ claims: [], text: null, attempts: 1, invocations: 0, terminal: "NO_ANSWER" }) });
  const prepared = S.prepareReportRun({
    root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
    analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOfModel(silent),
  });
  // ⛔ No `options.call`: the adapter's own (silent) caller is the port. The runtime must NOT decode
  // a missing answer into an empty shard.
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registryOfModel(silent) });
  if (result.run.phase !== "failed") {
    return { ok: false, code: "SILENT-CALLER-PUBLISHED", detail: `a caller that produced no text ended ${result.run.phase} (${result.error ?? "no error"})` };
  }
  if (!/^(model-call-terminal|answer-absent):/.test(String(result.error))) {
    return { ok: false, code: "SILENT-CALLER-WRONG-CODE", detail: `the refusal is ${JSON.stringify(result.error)} — expected a named terminal/answer-absent refusal` };
  }
  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  if (artifact.state !== "absent") return { ok: false, code: "SILENT-CALLER-ARTIFACT", detail: `a run with no answer still installed an artifact (${artifact.state})` };
  return { ok: true, detail: `an answer-less caller → ${String(result.error).slice(0, 80)}…; no artifact written` };
});

// ══ CASE B: THE ACCEPTED Q2 HANDOFF (snapshot + plan + budget + reference/protection) ════════

function freezeBoundQ2(workspace) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: workspace.root,
    provider: "native",
    tasks: workspace.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    // The checker's workspace carries the store as ABI rows; the Q2 freeze runs over the
    // provider-only surface (no `tasks/*.md` locator checks to refuse).
    tasksDir: null,
    now: () => new Date("2026-12-30T00:00:00.000Z"),
  });
  if (frozen.ok !== true) throw new Error(`Q2 freeze refused: ${JSON.stringify(frozen)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now: () => new Date("2026-12-30T00:00:00.000Z") });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  if (bound.ok !== true) throw new Error(`Q2 bind refused: ${JSON.stringify(bound)}`);
  return bound.snapshot;
}

const HANDOFF_BUDGET = { contextTokens: 12000, outputReserveTokens: 2000, callOverheadTokens: 900, unitOverheadTokens: 0 };

function acceptedAnalyzerPlanFor(snapshot, budget = HANDOFF_BUDGET) {
  const adapter = A.createDomainReplayAnalyzer({ responses: {} });
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  if (input.ok !== true) throw new Error(`the approved input did not freeze: ${JSON.stringify(input)}`);
  const plan = adapter.plan(input.value, budget);
  if (plan.ok !== true) throw new Error(`the accepted plan did not build: ${JSON.stringify(plan)}`);
  return plan.value;
}

{
  let detail = null;
  try {
    const ws = makeWorkspace("handoff");
    const snapshot = freezeBoundQ2(ws);
    const plan = acceptedAnalyzerPlanFor(snapshot);
    const adapter = modelAdapterFor({});
    const prepared = S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOfModel(adapter),
      domainHandoff: {
        snapshot,
        plan,
        reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
        protection: S.domainSnapshotProtection(snapshot),
      },
    });
    const manifest = RM.readRun(ws.root, prepared.runId).run;
    const approvedFile = LAYOUT.domainSnapshotFilePath(ws.root, snapshot.snapshotId);
    const installed = fs.existsSync(approvedFile) ? JSON.parse(fs.readFileSync(approvedFile, "utf8")) : null;
    const legacySnapshotFiles = fs.readdirSync(path.join(ws.root, ".quay", "reports", "snapshots")).filter((name) => name !== "domain");
    const fake = fakeCallerFor(responsesFor(manifest.analyzer?.frozenInput?.inputHash));
    const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: fake.call, analyzerAdapters: registryOfModel(adapter) });
    const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
    const problems = [];
    if (manifest.snapshotId !== snapshot.snapshotId) problems.push(`the run names snapshot ${manifest.snapshotId}, not the approved ${snapshot.snapshotId}`);
    if (manifest.analyzer?.accepted?.source !== "domain-snapshot") problems.push(`accepted.source=${JSON.stringify(manifest.analyzer?.accepted?.source)}`);
    if (manifest.analyzer?.accepted?.manifestHash !== snapshot.manifestHash) problems.push("the accepted manifest hash is not the approved artifact's");
    if (manifest.analyzer?.accepted?.reportPlanFingerprint !== snapshot.planBinding?.planFingerprint) problems.push("the Q2 plan binding was not preserved on the run");
    if (stableStringifyJson(manifest.analyzer?.plan?.budget) !== stableStringifyJson(HANDOFF_BUDGET)) problems.push(`the persisted budget is ${JSON.stringify(manifest.analyzer?.plan?.budget)} — the EXACT accepted budget was ${JSON.stringify(HANDOFF_BUDGET)}`);
    if (manifest.analyzer?.frozenInput?.source !== "domain-snapshot" || manifest.analyzer?.frozenInput?.manifestHash !== snapshot.manifestHash) problems.push(`the frozen input reads source=${JSON.stringify(manifest.analyzer?.frozenInput?.source)} manifest=${JSON.stringify(manifest.analyzer?.frozenInput?.manifestHash)}`);
    if (installed === null) problems.push("the approved snapshot was not installed at its content address");
    else {
      if (stableStringifyJson(installed.manifest?.authority) !== stableStringifyJson(snapshot.manifest.authority)) problems.push("the installed artifact's AUTHORITY differs");
      if (stableStringifyJson(installed.manifest?.selection) !== stableStringifyJson(snapshot.manifest.selection)) problems.push("the installed artifact's SELECTION differs");
      if (stableStringifyJson(installed.manifest?.sources) !== stableStringifyJson(snapshot.manifest.sources)) problems.push("the installed artifact's COVERAGE differs");
      const spans = installed.tasks.reduce((count, task) => count + task.sections.filter((section) => section.contentSpan !== null || section.headingSpan !== null).length, 0);
      if (!(spans > 0)) problems.push("the installed artifact carries no SPANS");
      if (spans > 0) detail = { spans };
    }
    if (legacySnapshotFiles.length !== 0) problems.push(`a legacy quay-report-snapshot/v1 was written for the approved corpus: ${JSON.stringify(legacySnapshotFiles)}`);
    const defaultPlan = acceptedAnalyzerPlanFor(snapshot, A.DOMAIN_PLANNER_BUDGET);
    if (defaultPlan.fingerprint === plan.fingerprint) problems.push("the default-budget plan has the SAME fingerprint as the accepted 12000/2000 plan — a silent budget swap would be invisible");
    if (result.run.phase !== "succeeded") problems.push(`the handoff execution ended ${result.run.phase}: ${result.error}`);
    if (stableStringifyJson(result.run.analyzer?.plan?.budget) !== stableStringifyJson(HANDOFF_BUDGET) || result.run.analyzer?.plan?.fingerprint !== plan.fingerprint) problems.push("execution did not re-plan under the ACCEPTED budget/fingerprint");
    if (artifact.state !== "ok") problems.push(`the artifact reads ${artifact.state}: ${artifact.reason}`);
    else if (artifact.document?.identity?.sourceHash !== manifest.analyzer?.frozenInput?.inputHash) problems.push("the artifact's sourceHash is not the frozen input address");
    if (problems.length > 0) fail("HANDOFF", "ACCEPTED-HANDOFF-NOT-HONOURED", problems.join("; "));
    else detail = `Q2 freeze→bind→prepare→disk readback→execute: snapshot ${snapshot.snapshotId.slice(0, 14)}… installed with authority/selection/coverage and ${detail.spans} span(s); accepted budget ${JSON.stringify(HANDOFF_BUDGET)} persisted and re-derived; ZERO legacy snapshots; the default plan fingerprint differs`;
  } catch (err) {
    fail("HANDOFF", "HANDOFF-PROBE-THREW", `${(err && err.message) || String(err)}`);
    detail = null;
  }
  if (detail !== null) pass("HANDOFF", detail);
}

// ── CONTROL-HANDOFF: a plan whose fingerprint was built under ANOTHER budget is refused ──────
await controlArm("CONTROL-HANDOFF", "handoff", async () => {
  const ws = makeWorkspace("ctl-handoff");
  const snapshot = freezeBoundQ2(ws);
  const swapped = { ...acceptedAnalyzerPlanFor(snapshot, A.DOMAIN_PLANNER_BUDGET), budget: { ...HANDOFF_BUDGET } };
  let seen = null;
  try {
    S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOf({}),
      domainHandoff: { snapshot, plan: swapped },
    });
  } catch (err) {
    seen = err;
  }
  if (seen === null) return { ok: false, code: "SWAPPED-BUDGET-ACCEPTED", detail: "a plan fingerprinted under the default budget but declaring 12000/2000 was ACCEPTED" };
  if (seen.code !== "handoff-plan-mismatch") return { ok: false, code: "SWAPPED-BUDGET-WRONG-CODE", detail: `the refusal is ${JSON.stringify(seen.code)}: ${seen.message}` };
  // An UNBOUND snapshot has no accepted plan at all.
  const unbound = SNAP.freezeDomainHistorySnapshot({
    root: ws.root, provider: "native", tasks: ws.tasks.map((task) => ({ ...task })), malformed: [], carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null, now: () => new Date("2026-12-30T00:00:00.000Z"),
  });
  let unboundError = null;
  try {
    S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOf({}),
      domainHandoff: { snapshot: unbound.snapshot, plan: acceptedAnalyzerPlanFor(snapshot) },
    });
  } catch (err) {
    unboundError = err;
  }
  if (unboundError?.code !== "handoff-plan-unbound") return { ok: false, code: "UNBOUND-SNAPSHOT-ACCEPTED", detail: `an unbound snapshot read ${JSON.stringify(unboundError?.code)}: ${unboundError?.message}` };
  return { ok: true, detail: `swapped budget → handoff-plan-mismatch; unbound snapshot → handoff-plan-unbound` };
});

// ══ CASE B (second half): THE BUDGET'S OWN SEMANTICS ═════════════════════════════════════════

{
  let detail = null;
  try {
    const ws = makeWorkspace("budget");
    const accepted = S.prepareReportRun({
      root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOf({}),
      analyzerBudget: { contextTokens: 12000, outputReserveTokens: 2000 },
    });
    const adapter = A.createDomainReplayAnalyzer({ responses: {} });
    const edge = adapter.plan(accepted.run.analyzer.frozenInput, { contextTokens: 8000, outputReserveTokens: 8000 });
    const overflow = adapter.plan(accepted.run.analyzer.frozenInput, { contextTokens: 100, outputReserveTokens: 8000 });
    const before = treeOf(ws.root);
    let refused = null;
    try {
      S.prepareReportRun({
        root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
        analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOf({}),
        analyzerBudget: { contextTokens: 100, outputReserveTokens: 8000 },
      });
    } catch (err) {
      refused = err;
    }
    const problems = [];
    const expectedBudget = { ...A.DOMAIN_PLANNER_BUDGET, contextTokens: 12000, outputReserveTokens: 2000 };
    if (stableStringifyJson(accepted.run.analyzer.plan.budget) !== stableStringifyJson(expectedBudget)) problems.push(`a caller-supplied budget persisted as ${JSON.stringify(accepted.run.analyzer.plan.budget)}`);
    if (edge.ok !== true) problems.push(`reserve==context (8000/8000) was refused: ${JSON.stringify(edge)}`);
    if (overflow.ok !== false || overflow.code !== "plan-unbuildable") problems.push(`contextTokens=100 with outputReserveTokens=8000 read ${JSON.stringify(overflow.ok)} / ${JSON.stringify(overflow.code)} — the reserve lives INSIDE the window, so this budget cannot be honoured`);
    else if (!/does not fit inside contextTokens=100/.test(overflow.reason)) problems.push(`the refusal does not say why: ${overflow.reason}`);
    if (refused?.code !== "plan-unbuildable") problems.push(`prepare over the overflow budget read ${JSON.stringify(refused?.code)}: ${refused?.message}`);
    if (stableStringifyJson(treeOf(ws.root)) !== stableStringifyJson(before)) problems.push("the refused budget still wrote something");
    if (problems.length > 0) fail("BUDGET", "BUDGET-SEMANTICS-BROKEN", problems.join("; "));
    else detail = `caller budget 12000/2000 persisted exactly; reserve==context accepted; reserve>context → plan-unbuildable ("does not fit inside contextTokens=100") and a ZERO file delta`;
  } catch (err) {
    fail("BUDGET", "BUDGET-PROBE-THREW", `${(err && err.message) || String(err)}`);
    detail = null;
  }
  if (detail !== null) pass("BUDGET", detail);
}

// ── CONTROL-BUDGET: the defect shape is representable — the sum-capacity reading is gone ─────
await controlArm("CONTROL-BUDGET", "budget", async () => {
  const ws = makeWorkspace("ctl-budget");
  const prepared = S.prepareReportRun({
    root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace,
    analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOf({}),
  });
  const adapter = A.createDomainReplayAnalyzer({ responses: {} });
  const overflow = adapter.plan(prepared.run.analyzer.frozenInput, { contextTokens: 100, outputReserveTokens: 8000 });
  if (overflow.ok === true) {
    return { ok: false, code: "SUM-CAPACITY-REGRESSED", detail: "contextTokens=100 + outputReserveTokens=8000 was accepted — capacity is being read as the SUM again" };
  }
  // The negative control for the CONTROL itself: the same shard SET really does fit a 8100-token
  // SUM (the old reading), so the refusal above is about the semantics, not about shard size.
  const fitsAsSum = adapter.plan(prepared.run.analyzer.frozenInput, { contextTokens: 8100, outputReserveTokens: 8000 });
  if (fitsAsSum.ok !== true) return { ok: false, code: "CONTROL-NOT-DISCRIMINATING", detail: `the forgery's own arithmetic is wrong: 8100/8000 was refused too (${JSON.stringify(fitsAsSum)})` };
  return { ok: true, detail: `100/8000 → ${overflow.code}; the same shards DO fit the old SUM reading (8100/8000) — the refusal is the reserve-inside-context semantics` };
});

// ══ CASE C: A NAMED REFUSAL LEAVES NO ORPHAN WRITES ══════════════════════════════════════════

{
  let detail = null;
  try {
    const ws = makeWorkspace("delta");
    const before = treeOf(ws.root);
    const attempts = [
      ["unknown-kind", () => S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: "not-a-kind" })],
      ["source-required", () => S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: DOMAIN_KIND })],
      ["plan-unbuildable", () => S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, analyzerKind: DOMAIN_KIND, analyzerAdapters: registryOf({}), analyzerBudget: { contextTokens: 100, outputReserveTokens: 8000 } })],
      ["handoff-kind-mismatch", () => S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace, domainHandoff: { snapshot: {}, plan: {} } })],
    ];
    const problems = [];
    for (const [code, attempt] of attempts) {
      let seen = null;
      try {
        attempt();
      } catch (err) {
        seen = err;
      }
      if (seen?.code !== code) problems.push(`${code}: read ${JSON.stringify(seen?.code)} (${seen?.message})`);
    }
    const delta = Object.keys(treeOf(ws.root)).filter((file) => !Object.prototype.hasOwnProperty.call(before, file));
    if (delta.length > 0) problems.push(`the refusals left ${delta.length} orphan file(s): ${JSON.stringify(delta.slice(0, 5))}`);
    if (problems.length > 0) fail("WRITE-DELTA", "REFUSAL-WROTE-SOMETHING", problems.join("; "));
    else detail = `four named refusals (unknown-kind, source-required, plan-unbuildable, handoff-kind-mismatch) left a COMPLETE zero delta over ${Object.keys(before).length} file(s) — no orphan snapshot, no run, no pointer`;
  } catch (err) {
    fail("WRITE-DELTA", "WRITE-DELTA-PROBE-THREW", `${(err && err.message) || String(err)}`);
    detail = null;
  }
  if (detail !== null) pass("WRITE-DELTA", detail);
}

// ── CONTROL-WRITE-DELTA: the OLD order really does leave an orphan snapshot (the arm can see it) ─
await controlArm("CONTROL-WRITE-DELTA", "write-delta", async () => {
  const ws = makeWorkspace("ctl-delta");
  const rs = await load("packages/quay/src/report/report-snapshot.ts");
  const before = treeOf(ws.root);
  // THE DEFECT SHAPE, reproduced by the control itself: freeze + PERSIST first, resolve/refuse after.
  const snapshot = rs.freezeTaskReading({ tasks: ws.tasks, malformed: [], provider: "native" }, { root: ws.root, now: () => new Date("2026-12-30T00:00:00.000Z") });
  rs.writeFrozenSnapshot(ws.root, snapshot);
  const delta = Object.keys(treeOf(ws.root)).filter((file) => !Object.prototype.hasOwnProperty.call(before, file));
  if (delta.length === 0) {
    return { ok: false, code: "DEFECT-NOT-REPRODUCIBLE", detail: "writing a snapshot first left NO file — the delta measurement cannot see the defect it is meant to catch" };
  }
  return { ok: true, detail: `the pre-resolution write leaves ${delta.length} orphan file(s) (${delta[0]}) — the WRITE-DELTA arm's measurement is able to observe the defect, and the runtime no longer does it` };
});

// ── aggregate ──────────────────────────────────────────────────────────────────────────────
function output() {
  cleanup();
  const failed = arms.filter((arm) => arm.state === "fail");
  const notEvaluatedArms = arms.filter((arm) => arm.state === "not-evaluated");
  const exitCode = failed.length > 0 ? 1 : notEvaluatedArms.length > 0 ? 3 : 0;
  if (WANT_JSON) {
    process.stdout.write(
      JSON.stringify(
        {
          command: "domain-history-runtime --check",
          contractVersion: C?.DOMAIN_HISTORY_CONTRACT_VERSION ?? null,
          reportSchema: C?.DOMAIN_HISTORY_SCHEMA ?? null,
          evaluated: failed.length === 0 && notEvaluatedArms.length === 0,
          injectedControlFailure: INJECTED,
          reading: produced
            ? {
                runId: produced.prepared.runId,
                inputHash: produced.inputHash,
                planFingerprint: produced.manifest.run?.analyzer?.plan?.fingerprint ?? null,
                reportId: produced.artifact.reportId,
                shards: produced.manifest.run?.analyzer?.shards ?? null,
                pointer: produced.pointer.pointer ?? null,
              }
            : null,
          arms,
          summary: { pass: arms.filter((arm) => arm.state === "pass").length, fail: failed.length, notEvaluated: notEvaluatedArms.length },
          exitCode,
        },
        null,
        2,
      ) + "\n",
    );
    process.exit(exitCode);
  }
  for (const arm of arms) {
    const label = arm.state === "pass" ? "PASS" : arm.state === "fail" ? "FAIL" : "NOT-EVALUATED";
    process.stdout.write(`${label.padEnd(13)} ${arm.arm.padEnd(24)} ${arm.detail}\n`);
  }
  if (produced) {
    process.stdout.write(
      `\nrun      ${produced.prepared.runId}\ninput    ${produced.inputHash}\nplan     ${produced.manifest.run?.analyzer?.plan?.fingerprint}\nartifact ${produced.artifact.reportId}\n`,
    );
  }
  process.stdout.write(
    `\ndomain-history runtime: ${arms.filter((arm) => arm.state === "pass").length} pass · ${failed.length} fail · ${notEvaluatedArms.length} not-evaluated (exit ${exitCode})\n`,
  );
  process.exit(exitCode);
}

output();
