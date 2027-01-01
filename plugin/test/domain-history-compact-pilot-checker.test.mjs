// @test-group engine
// plugin/test/domain-history-compact-pilot-checker.test.mjs — the WITNESS for AC-1108's compact
// pilot criterion (task gap-domain-history-compact-answer-pilot; GOAL-932 / AC-1108).
//
// ── WHAT THIS FILE SETTLES ────────────────────────────────────────────────────────────────────
// The criterion `scripts/analysis/domain-history-compact-pilot.mjs --check` is supposed to be a
// READ-ONLY judge of somebody else's paid real-model pilot. A judge that cannot be made to fail is
// not a measurement (硬规则 4), and a judge whose only passing input must be a paid campaign would
// make this suite depend on spending money (⛔ forbidden here).
//
// So this file builds ONE **private, complete, well-formed** evidence tree in `mkdtemp` workspaces —
// three REAL approved authority-aware snapshots through the SHIPPING compact contract, three REAL
// runs through the SHIPPING report runtime with the caller port INJECTED (the documented seam the
// production launcher uses: zero live model calls either way), REAL public read transcripts, and a
// recorded raw-reply replay — and then:
//
//   1 POSITIVE        the complete private evidence PASSES (exit 0, verdict pass)
//   2 ABSENT          a missing evidence file is NOT-EVALUATED (exit 3, ⛔ never a pass)
//   3 UNREADABLE      unparseable evidence is a NAMED failure (exit 1, ⛔ not 「no input」)
//   4 NOT-PUBLISHED   a campaign that did not publish fails REQUIRED-ARMS by name (exit 1)
//   5 ZERO-SPEND      checking an EXISTING campaign twice causes ZERO new invocation: the ENUMERATED
//                     checker-writable surface (run store, campaign bundles, the other kind's
//                     pointer, the task store) is byte-identical afterwards, and the run inventory
//                     is unchanged — the runs present afterwards are exactly the ones the campaign
//                     minted. ⛔ Never a count pinned to a calendar literal (see arm 5).
//   6..13 FORGE-*     the eight named forgings (replay-only / preimplementation / wrong-producer /
//                     swapped-ids / missing-raw / forged-review / budget-drift / hidden-retry) each
//                     turn ONE named detector red — driven through `--forge <case>`, which runs the
//                     SAME detector the real arm runs
//
// ⛔ No model call, no build, no live provider service, no writes outside the test's own `mkdtemp`
//    workspaces and temp evidence files.
//
// Run: bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-compact-pilot.mjs");
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const NATIVE = path.join(REPO_ROOT, "packages", "quay-native");
const KIND = "domain-history";
const FIXTURE = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-compact-answer.json"), "utf8"));

const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const Q = await import(mod("packages/quay/src/semantic/domain-history/query.ts"));
const SC = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const SF = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}
// ONE temp-root policy for the whole suite: the shared helper picks a WRITABLE root (resolving
// `os.tmpdir()` against a real write probe) and removes what it created when this file ends — ⛔ no
// hand-rolled `mkdtemp` that would leak a directory per run.
const makeDir = (tag) => makeTmpDir(`compact-pilot-${tag}-`);

// The encoding of a cell of the declared failure-shape matrix: three distinct shapes, one per
// workspace, so the criterion cannot be satisfied by three copies of the same reading.
const SHAPES = [
  { kind: "chinese-near-match-heading", originRefusalCode: "answer-missing-ref", claimedHeading: "Rhf" },
  { kind: "evidence-placement", originRefusalCode: "answer-shape-invalid", claimedHeading: null },
  { kind: "unbalanced-json", originRefusalCode: "answer-truncated", claimedHeading: null },
];

// ── one private workspace carrying a frozen corpus ──────────────────────────────────────────
function writeWorkspace(tag) {
  const root = makeDir(tag);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay", "reports"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${NATIVE}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, "loop:", "  merge_target: develop", ""].join("\n"),
    "utf8",
  );
  // The other KIND's pointer: the pilot must never move it (read before/after).
  writeJson(path.join(root, ".quay", "reports", "latest.json"), { schema: "quay-report-latest/v1", kind: "claims", runId: "rep-claims-fixture", reportId: "report-claims-fixture" });
  const tasks = FIXTURE.corpus.tasks.map((task) => ({
    id: task.id,
    title: task.title,
    status: task.status,
    labels: task.labels,
    depends_on: task.dependsOn,
    goal_ac: task.goalAc,
    body: task.body,
  }));
  return { root, tasks };
}

function freezeBound(ws) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root,
    provider: "native",
    tasks: ws.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST, mode: "all-tasks" },
    tasksDir: null,
    now: () => new Date(),
  });
  assert.equal(frozen.ok, true, `the private freeze was refused: ${JSON.stringify(frozen)}`);
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: ws.root }));
  assert.equal(bound.ok, true, `the private plan did not bind: ${JSON.stringify(bound)}`);
  return bound.snapshot;
}

/** The compact reply set for ONE frozen corpus, rendered from the frozen material itself (⛔ never
 *  copied from a previous run's bytes). The synthesis reply is built at CALL TIME from the request's
 *  own header, because its `corpusDigest` binds the map answers it was shown. */
function compactResponder(snapshot) {
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
  const built = TA.createTaskDomainAnalyzer({ snapshot, transport: "model", answerProtocol: "compact", call: async () => ({ text: null }) });
  assert.equal(built.ok, true, JSON.stringify(built));
  const input = built.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(input.ok, true, JSON.stringify(input));
  const inputHash = input.value.inputHash;
  const catalog = CA.unitCatalogOf(corpus, units[0], inputHash);
  const synthCatalog = CA.synthesisCatalogOf(corpus, inputHash);
  const headerOf = (prompt) => JSON.parse(prompt.slice(0, prompt.indexOf("\n\nINSTRUCTIONS")));
  const unitPrompt = CA.compactUnitPrompt({ unit: units[0], corpus, inputHash });
  const unitReply = JSON.stringify({
    schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: units[0].shardId,
    unitId: units[0].unitId,
    corpusDigest: headerOf(unitPrompt).corpusDigest,
    catalogDigest: catalog.digest,
    tasks: units[0].taskIds.map((taskId) => {
      const task = corpus.byId.get(taskId);
      const section = catalog.sections.find((entry) => entry.taskId === taskId);
      return {
        taskRef: catalog.tasks.find((entry) => entry.taskId === taskId).ref,
        themeKeys: [],
        claimedStatus: task.status,
        development: {
          expectation: `what the frozen material expects of ${taskId}`,
          interpretation: `what the frozen material shows about ${taskId}`,
          currentBoundary: `where the record of ${taskId} stops`,
          evidence: [section.ref],
        },
        openItems: [],
      };
    }),
    relations: [],
  });
  const synthesisReplyFor = (prompt) => {
    const grouped = units[0].taskIds.filter((taskId) => (corpus.byId.get(taskId).labels ?? []).includes("gap"));
    return JSON.stringify({
      schema: CA.COMPACT_SYNTHESIS_ANSWER_SCHEMA,
      shardId: TP.TASK_SYNTHESIS_SHARD_ID,
      corpusDigest: headerOf(prompt).corpusDigest,
      catalogDigest: synthCatalog.digest,
      themes: [{
        key: "thm-private",
        title: "the private fixture's one theme",
        summary: "the tasks the frozen rows group under one label",
        labels: ["gap"],
        members: grouped.map((taskId) => ({ taskRef: synthCatalog.tasks.find((entry) => entry.taskId === taskId).ref, labels: corpus.byId.get(taskId).labels })),
        basis: { kind: "label", value: "gap" },
        evidence: [synthCatalog.sections.find((entry) => entry.taskId === grouped[0]).ref],
      }],
      relations: [],
    });
  };
  return { corpus, units, inputHash, catalog, synthCatalog, unitReply, synthesisReplyFor };
}

function runCli(root, argv) {
  const result = spawnSync(process.execPath, ["--no-warnings", CLI, ...argv], {
    cwd: root,
    encoding: "utf8",
    timeout: 300_000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(REPO_ROOT, "plugin") },
  });
  return { argv, exit: result.status, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? "") };
}

function recordCommand(bundleDir, name, executed) {
  const file = path.join(bundleDir, "public-commands", `${name}.json`);
  writeJson(file, {
    argv: [process.execPath, "--no-warnings", CLI, ...executed.argv],
    exit: executed.exit,
    signal: null,
    stdoutSha256: sha256(executed.stdout),
    stderrSha256: sha256(executed.stderr),
    stdout: executed.stdout,
    stderr: executed.stderr,
  });
  return { name, file, sha256: sha256(fs.readFileSync(file)), argv: executed.argv, exit: executed.exit, stdoutSha256: sha256(executed.stdout) };
}

function storeDigest(root) {
  const dir = path.join(root, "tasks");
  const map = {};
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    if (!name.endsWith(".md")) continue;
    map[name] = sha256(fs.readFileSync(path.join(dir, name)));
  }
  const rows = Object.entries(map).map(([rel, hash]) => `${rel}\u0000${hash}`).sort();
  return { state: "evaluated", dir, count: Object.keys(map).length, digest: sha256(rows.join("\n")), files: map };
}

/** The synthetic ORIGIN carrier each campaign declares: the rejected unit the pilot's slice is
 *  taken from. Its bytes are written here so the SHAPE arm has something real to re-derive. */
function writeOrigin(spec, ws, sliceIds) {
  const runId = `rep-origin-${spec.index}`;
  const shardId = `task:units:u000-origin${spec.index}`;
  const runDir = path.join(ws.root, ".quay", "reports", "runs", runId);
  const attemptsDir = path.join(runDir, "analyzer-attempts");
  fs.mkdirSync(attemptsDir, { recursive: true });
  writeJson(path.join(runDir, "run.json"), { schema: "quay-report-run/v1", runId, snapshotId: `dh-snap:origin-${spec.index}`, phase: "failed" });
  const payload = {
    schema: "quay-domain-history-task-unit-answer/v1",
    shardId,
    unitId: `u000-origin${spec.index}`,
    corpusDigest: `origin-corpus-${spec.index}`,
    tasks: sliceIds.map((taskId, at) => (spec.shape.kind === "evidence-placement" && at === 0
      ? { taskId, evidence: [{ taskId, section: "Proposal", excerptHash: "0".repeat(64) }] }
      : { taskId, development: { evidence: [] } })),
    relations: [],
  };
  const rawText = spec.shape.kind === "unbalanced-json"
    ? `${JSON.stringify(payload).slice(0, 120)}` // cut before the document closes: it does NOT parse
    : JSON.stringify(payload);
  const rawHash = sha256(rawText);
  const refusal = {
    code: spec.shape.originRefusalCode,
    subject: "unit.tasks[0].development.evidence",
    reason: spec.shape.kind === "chinese-near-match-heading"
      ? `task "${sliceIds[0]}" carries no frozen section heading "${spec.shape.claimedHeading}" — a citation must name a section the artifact actually froze`
      : "the reply was refused by the shipping validator for the declared shape",
  };
  const attemptFile = path.join(attemptsDir, `${shardId.replace(/[^A-Za-z0-9._-]/g, "_")}--e1-a1.json`);
  writeJson(attemptFile, { schema: "quay-analyzer-attempt/v1", runId, shardId, execution: 1, attempt: 1, outcome: "refused", transport: "model", refusal, rawHash, rawChars: rawText.length, rawText, usage: { invocations: 1 } });
  return {
    runId,
    shardId,
    runDir,
    present: true,
    snapshotId: `dh-snap:origin-${spec.index}`,
    originTaskIds: spec.shape.kind === "unbalanced-json" ? null : sliceIds,
    attempts: [{ file: attemptFile, name: path.basename(attemptFile), execution: 1, attempt: 1, outcome: "refused", refusalCode: refusal.code, refusalReason: refusal.reason, claimedHeading: spec.shape.kind === "chinese-near-match-heading" ? spec.shape.claimedHeading : null, rawHash, rawChars: rawText.length, taskIds: spec.shape.kind === "unbalanced-json" ? null : sliceIds }],
    rawTextHashes: [{ file: attemptFile, rawHash, rawChars: rawText.length }],
  };
}

/** ONE complete private campaign: a real frozen corpus, a real accepted plan, a real run through
 *  the SHIPPING runtime with the caller port injected, real public transcripts, and the recorded
 *  replay. */
async function buildCampaign(spec) {
  const ws = writeWorkspace(`case-${spec.index}`);
  const claimsLatestFile = path.join(ws.root, ".quay", "reports", "latest.json");
  const claimsLatestBefore = sha256(fs.readFileSync(claimsLatestFile));
  const sourceBefore = storeDigest(ws.root);
  const snapshot = freezeBound(ws);
  const responder = compactResponder(snapshot);
  assert.equal(responder.units.length, 1, "the private corpus must plan ONE unit for this fixture");
  const sliceIds = responder.corpus.tasks.map((task) => task.taskId);
  const origin = writeOrigin(spec, ws, sliceIds);

  const built = TA.createTaskDomainAnalyzer({
    snapshot,
    transport: "model",
    answerProtocol: "compact",
    modelIdentity: "model:private-synthesizer:0123456789abcdef",
    call: async (request) => {
      const text = request.shardId === TP.TASK_SYNTHESIS_SHARD_ID ? responder.synthesisReplyFor(request.prompt) : responder.unitReply;
      return {
        text,
        attempts: 1,
        invocations: 1,
        reused: false,
        servedModel: "v4.1flash",
        terminal: "ok",
        usage: { inputTokens: 900, outputTokens: 300, actualTokens: 1200, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.01, source: "launcher" },
      };
    },
  });
  assert.equal(built.ok, true, JSON.stringify(built));
  const input = built.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(input.ok, true, JSON.stringify(input));
  const planned = built.value.plan(input.value, { ...A.DOMAIN_PLANNER_BUDGET });
  assert.equal(planned.ok, true, JSON.stringify(planned));
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, built.value);
  assert.equal(registered.ok, true, JSON.stringify(registered));

  const bundleDir = path.join(ws.root, ".quay", "domain-history-compact-pilot", `private-${spec.index}`);
  fs.mkdirSync(path.join(bundleDir, "public-commands"), { recursive: true });
  writeJson(path.join(bundleDir, "snapshot.json"), snapshot);
  writeJson(path.join(bundleDir, "plan.json"), planned.value);
  writeJson(path.join(bundleDir, "preflight.json"), { kind: "preflight", startedAt: new Date(Date.now() - 60_000).toISOString() });

  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: {
      servedModel: "v4.1flash",
      promptSchema: SC.EXTRACTION_PROMPT_SCHEMA,
      extractionContract: SC.EXTRACTION_CONTRACT_VERSION,
      canonicalizationVersion: SC.CANONICALIZATION_VERSION,
      scope: SF.workspaceScopeFor(ws.root),
    },
    analyzerKind: KIND,
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    analyzerAdapters: registry,
    analyzerBudget: { ...A.DOMAIN_PLANNER_BUDGET },
    domainHandoff: { snapshot, plan: planned.value, protection: S.domainSnapshotProtection(snapshot) },
  });
  const executed = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registry });
  assert.equal(executed.run.phase, "succeeded", `the private run failed: ${executed.error}`);

  const runId = prepared.runId;
  const runDir = path.join(ws.root, ".quay", "reports", "runs", runId);
  const manifestFile = path.join(runDir, "run.json");
  const manifest = readJson(manifestFile);
  const artifactFile = path.join(runDir, "analyzer-report.json");
  const artifactBytes = fs.readFileSync(artifactFile);
  const artifact = JSON.parse(artifactBytes.toString("utf8"));

  const base = ["--root", ws.root];
  const commands = [];
  commands.push(recordCommand(bundleDir, "status", runCli(ws.root, ["report", "status", "--run", runId, ...base, "--json"])));
  commands.push(recordCommand(bundleDir, "show", runCli(ws.root, ["report", "show", "--kind", KIND, "--run", runId, ...base, "--json"])));
  commands.push(recordCommand(bundleDir, "validate", runCli(ws.root, ["report", "validate", "--kind", KIND, "--run", runId, ...base, "--json"])));
  const queryReadings = {};
  for (const queryKind of Q.QUERY_KINDS) {
    const executedQuery = runCli(ws.root, ["report", "query", "--kind", KIND, "--query", queryKind, "--all", "--run", runId, ...base, "--json"]);
    commands.push(recordCommand(bundleDir, `query-${queryKind}`, executedQuery));
    let page = null;
    try {
      page = JSON.parse(executedQuery.stdout);
    } catch {
      page = null;
    }
    queryReadings[queryKind] = { exit: executedQuery.exit, state: page?.state ?? null, total: page?.total ?? null, returned: page?.returned ?? null };
  }

  const attemptsDir = path.join(runDir, "analyzer-attempts");
  const attempts = [];
  for (const name of fs.existsSync(attemptsDir) ? fs.readdirSync(attemptsDir).sort() : []) {
    if (!name.endsWith(".json")) continue;
    const file = path.join(attemptsDir, name);
    const record = readJson(file);
    attempts.push({
      file,
      name,
      sha256: sha256(fs.readFileSync(file)),
      shardId: record.shardId,
      shardKind: record.shardKind,
      execution: record.execution,
      attempt: record.attempt,
      outcome: record.outcome,
      terminal: record.terminal ?? null,
      transport: record.transport,
      rawHash: record.rawHash,
      rawChars: record.rawChars,
      refusal: record.refusal ?? null,
      usage: record.usage ?? null,
    });
  }
  assert.ok(attempts.length >= 2, `the private run retained ${attempts.length} attempt(s)`);

  const sourceAfter = storeDigest(ws.root);
  const claimsLatestAfter = sha256(fs.readFileSync(claimsLatestFile));

  // ── the independent review of THIS campaign: every sample must resolve to a real report item ──
  const withEvidence = (items) => (items ?? []).find((item) => Array.isArray(item.evidence) && item.evidence.length > 0) ?? null;
  const sampleItem = withEvidence(artifact.taskSemantics?.items);
  const samples = sampleItem === null ? [] : [{
    verdict: "supported",
    collection: "taskSemantics",
    itemKey: sampleItem.taskId,
    evidenceIds: sampleItem.evidence.map((ref) => ref.evidenceId).slice(0, 2),
    rationale: "the task's claimed status and the cited span re-hash to the frozen body byte for byte",
  }];
  const review = {
    schema: "quay-domain-history-compact-pilot-review/v1",
    reviewedBy: `independent-reviewer:private-fixture-${spec.index}`,
    producedBy: "task-worker:gap-domain-history-compact-answer-pilot",
    reviewedAt: new Date().toISOString(),
    method: "re-derived every sample against the frozen snapshot and the shipping evidence reader; the producer's own readings were not trusted",
    samples,
  };
  writeJson(path.join(bundleDir, "review.json"), review);

  const header = responder;
  return {
    id: spec.id,
    kind: "published",
    role: spec.role,
    note: spec.note,
    root: ws.root,
    bundleDir,
    failureShape: { ...spec.shape, observedAs: `the retained origin reply exhibits ${spec.shape.kind}` },
    origin,
    declaredSlice: { mode: "roots", roots: sliceIds, resolved: responder.corpus.tasks.map((task) => task.taskId) },
    shape: {
      tasks: sliceIds.length,
      frozenHeadings: responder.catalog.sections.length,
      nonAsciiHeadings: responder.catalog.sections.filter((section) => /[^\x00-\x7f]/.test(String(section.heading))).length,
      originClaimedHeadings: spec.shape.claimedHeading === null ? [] : [{ heading: spec.shape.claimedHeading, presentInFrozenSet: responder.catalog.sections.some((section) => section.heading === spec.shape.claimedHeading), frozenHeadingsSharingText: [] }],
      complexity: responder.corpus.tasks.map((task) => ({ taskId: task.taskId, bodyChars: String(task.body ?? "").length, sections: task.sections.length })).sort((a, b) => b.bodyChars - a.bodyChars),
    },
    // A CAMPAIGN's own preflight is the zero-model reading that then AUTHORIZED its spend:
    // `produce.mjs` writes `launchAuthorized: true` for exactly this record and `false` only for a
    // standalone plan-only bundle. The fixture must carry the shape the producer really writes,
    // or the witness cannot see a criterion that judges the wrong shape (硬规则 4c).
    preflight: { modelCalls: 0, evaluated: true, launchAuthorized: true, protection: { budget: { ...A.DOMAIN_PLANNER_BUDGET }, limits: { retries: 0 }, retries: 0, role: "report-synthesizer" } },
    snapshot: { snapshotId: snapshot.snapshotId, manifestHash: snapshot.manifestHash, frozenAt: snapshot.frozenAt ?? null, schema: snapshot.schema, tasks: snapshot.tasks.length, rows: Object.fromEntries(snapshot.tasks.map((task) => [task.taskId, task.recordHash ?? null])), authority: snapshot.manifest.authority ?? null, file: path.join(bundleDir, "snapshot.json"), planFile: path.join(bundleDir, "plan.json") },
    protocol: { promptVersion: built.value.promptVersion, codecVersion: built.value.codecVersion, producerVersion: built.value.producerVersion, catalogVersion: CA.COMPACT_CATALOG_SCHEMA_VERSION, inputHash: header.inputHash, planFingerprint: planned.value.fingerprint },
    modelConfig: { declaredServedModel: "v4.1flash", declarationSource: "explicit", namespaceState: "explicit", namespaceBasis: "test-fixture", namespace: manifest.namespace, role: "report-synthesizer", limits: { retries: 0 }, modelBinding: manifest.analyzer.modelBinding },
    budget: { accepted: { ...A.DOMAIN_PLANNER_BUDGET }, shipping: { ...A.DOMAIN_PLANNER_BUDGET }, widened: false },
    declaredDesign: { unitShards: 1, synthesisShards: 1, logicalShards: 2, retries: 0, planShardIds: planned.value.shards.map((shard) => shard.shardId), planShardCount: planned.value.shards.length, estimates: planned.value.shards.map((shard) => ({ shardId: shard.shardId, estimatedInputTokens: shard.estimatedInputTokens, estimatedOutputTokens: shard.estimatedOutputTokens })) },
    run: {
      runId,
      dir: runDir,
      manifestFile,
      manifestSha256: sha256(fs.readFileSync(manifestFile)),
      phase: manifest.phase,
      error: manifest.error ?? null,
      createdAt: manifest.createdAt,
      namespace: manifest.namespace,
      synthesis: manifest.synthesis,
      transport: manifest.analyzer.transport,
      modelBinding: manifest.analyzer.modelBinding,
      cacheIdentity: manifest.analyzer.cacheIdentity,
      cacheability: manifest.analyzer.cacheability,
      plan: manifest.analyzer.plan,
      frozenInput: manifest.analyzer.frozenInput,
      progress: manifest.progress,
      usage: manifest.usage,
      provenance: manifest.provenance ?? null,
      publication: manifest.analyzer.publication ?? null,
      refusal: manifest.analyzer.refusal ?? null,
      modelCalls: Array.isArray(manifest.modelCalls) ? manifest.modelCalls.length : 0,
      modelCallRecords: (manifest.modelCalls ?? []).map((call) => ({ callId: call.callId ?? null, ok: call.ok ?? null, terminal: call.terminal ?? null, reused: call.reused ?? false, servedModel: call.servedModel ?? null, usage: call.usage ?? null })),
    },
    attempts,
    report: {
      file: artifactFile,
      sha256: sha256(artifactBytes),
      reportId: artifact.identity?.reportId ?? null,
      reportHash: artifact.identity?.reportHash ?? null,
      sourceHash: artifact.identity?.sourceHash ?? null,
      analysis: artifact.analysis ?? null,
      counts: Object.fromEntries(["taskSemantics", "themes", "relations", "developments", "openItems", "evidenceRefs"].map((key) => [key, Array.isArray(artifact[key]?.items) ? artifact[key].items.length : null])),
      validated: C.validateDomainReport(artifact).ok === true,
      coverage: (artifact.coverage ?? []).map((row) => ({ family: row.source, state: row.state, recordCount: row.recordCount })),
    },
    commands,
    queryReadings,
    sourceStore: { tasksBefore: sourceBefore, tasksAfter: sourceAfter, goalsBefore: { state: "absent", dir: path.join(ws.root, "goals"), count: null, digest: null, files: {} }, goalsAfter: { state: "absent", dir: path.join(ws.root, "goals"), count: null, digest: null, files: {} }, changedFiles: [] },
    sourceUnchanged: sourceBefore.digest === sourceAfter.digest,
    claimsLatest: { file: claimsLatestFile, before: claimsLatestBefore, after: claimsLatestAfter, unchanged: claimsLatestBefore === claimsLatestAfter },
    reviewFile: path.join(bundleDir, "review.json"),
    review,
  };
}

// ── THE PRIVATE EVIDENCE TREE, BUILT ONCE ───────────────────────────────────────────────────
const IMPLEMENTATION_SOURCES = [
  "packages/quay/src/semantic/domain-history/compact-answer.ts",
  "packages/quay/src/semantic/domain-history/reference-catalog.ts",
  "packages/quay/src/semantic/domain-history/task-prompts.ts",
  "packages/quay/src/semantic/domain-history/task-codec.ts",
  "packages/quay/src/semantic/domain-history/task-analyzer.ts",
  "packages/quay/src/semantic/domain-history/analyzer.ts",
  "packages/quay/src/semantic/domain-history/collection-service.ts",
  "packages/quay/src/semantic/domain-history/snapshot.ts",
  "packages/quay/src/report/report-service.ts",
  "packages/quay/src/report/report-model-call.ts",
  "scripts/analysis/domain-history-compact-pilot-produce.mjs",
  "scripts/analysis/domain-history-compact-pilot.mjs",
];
const boundary = (() => {
  const r = spawnSync("git", ["-C", REPO_ROOT, "log", "-1", "--format=%cI", "--", "packages/quay/src/semantic/domain-history/compact-answer.ts"], { encoding: "utf8" });
  return r.status === 0 ? String(r.stdout).trim() : null;
})();

const PRIVATE = await (async () => {
  const specs = [
    { index: 1, id: "wesep-js", role: "principal-requested-corpus", note: "private fixture: unfrozen heading", shape: SHAPES[0] },
    { index: 2, id: "plantuml-js", role: "real-small-project", note: "private fixture: misplaced evidence", shape: SHAPES[1] },
    { index: 3, id: "quay", role: "larger-quay-diagnostic-slice", note: "private fixture: unbalanced document", shape: SHAPES[2] },
  ];
  const campaigns = [];
  for (const spec of specs) {
    const campaign = await buildCampaign(spec);

    campaigns.push(campaign);
  }
  const sources = IMPLEMENTATION_SOURCES.map((rel) => ({ file: rel, sha256: sha256(fs.readFileSync(path.join(REPO_ROOT, rel))) }));
  return {
    workspaceRoots: campaigns.map((campaign) => campaign.root),
    evidence: {
      schema: "quay-domain-history-compact-pilot/v1",
      task: "gap-domain-history-compact-answer-pilot",
      goalAc: "AC-1108",
      goal: "GOAL-932",
      kind: "small-diagnostic-pilot",
      statement: "A SMALL diagnostic pilot of the compact answer contract on three declared workspaces (private witness tree). It is NOT the full Q8 corpus and NOT Q9 release acceptance.",
      generatedAt: new Date().toISOString(),
      implementation: {
        protocol: "compact",
        promptVersion: CA.COMPACT_PROMPT_VERSION,
        codecVersion: CA.COMPACT_CODEC_VERSION,
        catalogVersion: CA.COMPACT_CATALOG_SCHEMA_VERSION,
        boundary: { file: "packages/quay/src/semantic/domain-history/compact-answer.ts", landedAt: boundary },
        sources,
        digest: sha256(sources.map((source) => `${source.file}\u0000${source.sha256}`).join("\n")),
      },
      scope: {
        workspaces: campaigns.map((campaign) => ({ id: campaign.id, root: campaign.root, role: campaign.role, failureShape: campaign.failureShape, selectedTaskIds: campaign.declaredSlice.roots })),
        design: { unitShardsPerWorkspace: 1, synthesisShardsPerWorkspace: 1, logicalShardsPerWorkspace: 2, logicalShardsTotal: 6 },
        retries: 0,
        budget: { ...A.DOMAIN_PLANNER_BUDGET },
        modelRole: "report-synthesizer",
        modelLimits: { retries: 0 },
      },
      campaigns,
      review: {
        reviewedBy: "independent-reviewer:private-fixture",
        producedBy: "task-worker:gap-domain-history-compact-answer-pilot",
        reviewedAt: new Date().toISOString(),
        method: "every sample was re-derived against the frozen snapshot and the shipping evidence reader; the producer's own claims were not used as evidence",
        samples: campaigns.flatMap((campaign) => campaign.review.samples.map((sample) => ({ campaign: campaign.id, ...sample }))),
      },
      preservedOtherKindLatest: { file: campaigns[0].claimsLatest.file, readings: campaigns.map((campaign) => ({ id: campaign.id, file: campaign.claimsLatest.file, before: campaign.claimsLatest.before, after: campaign.claimsLatest.after })), unchanged: true },
      result: { published: 3, refused: 0, absent: 0 },
      limitations: [
        "A SMALL diagnostic pilot: one unit plus one synthesis per workspace, over the selected slices only — NOT the full Q8 corpus and NOT Q9 release acceptance.",
        "A pass here admits the separately queued FULL Q8 stage only.",
        "This private tree is the criterion's WITNESS, not evidence of model compliance.",
      ],
    },
  };
})();

const EVIDENCE_FILE = path.join(makeDir("evidence"), "evidence.json");
function writeEvidence(document) {
  fs.writeFileSync(EVIDENCE_FILE, JSON.stringify(document, null, 2) + "\n", "utf8");
  return EVIDENCE_FILE;
}
writeEvidence(PRIVATE.evidence);

function check(args) {
  const result = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CHECKER, ...args, "--json"], { cwd: REPO_ROOT, encoding: "utf8", timeout: 300_000, maxBuffer: 32 * 1024 * 1024 });
  let document = null;
  try {
    document = JSON.parse(result.stdout);
  } catch {
    document = null;
  }
  return { exit: result.status, stdout: result.stdout, stderr: result.stderr, document };
}

// ══ 1 POSITIVE ══════════════════════════════════════════════════════════════════════════════
test("1 a complete private evidence tree PASSES the read-only checker", () => {
  const run = check(["--check", "--evidence", EVIDENCE_FILE]);
  assert.equal(run.exit, 0, `the private evidence did not pass: ${JSON.stringify(run.document?.results?.filter((result) => result.state !== "pass"), null, 2)?.slice(0, 4000) ?? run.stderr}`);
  assert.equal(run.document.verdict, "pass");
  assert.ok(run.document.results.every((result) => result.state === "pass"));
});

// ══ 2 ABSENT ════════════════════════════════════════════════════════════════════════════════
test("2 an ABSENT evidence file is NOT-EVALUATED (exit 3), never a pass", () => {
  const run = check(["--check", "--evidence", path.join(makeDir("absent"), "nope.json")]);
  assert.equal(run.exit, 3);
  assert.equal(run.document.verdict, "not-evaluated");
  assert.equal(run.document.evaluated, false);
});

// ══ 3 UNREADABLE ════════════════════════════════════════════════════════════════════════════
test("3 UNREADABLE evidence is a NAMED failure (exit 1), not 「no input」", () => {
  const file = path.join(makeDir("broken"), "evidence.json");
  fs.writeFileSync(file, "{ this is not json", "utf8");
  const run = check(["--check", "--evidence", file]);
  assert.equal(run.exit, 1, `unreadable evidence read as ${run.exit}/${run.document?.verdict}`);
  assert.ok(run.document.results.some((result) => result.state === "fail" && /UNREADABLE/i.test(String(result.code ?? ""))), `no UNREADABLE failure was named: ${JSON.stringify(run.document.results.filter((result) => result.state === "fail"))}`);
});

// ══ 4 NOT-PUBLISHED ═════════════════════════════════════════════════════════════════════════
test("4 a campaign that did not publish fails REQUIRED-ARMS by name", () => {
  const forged = JSON.parse(JSON.stringify(PRIVATE.evidence));
  forged.campaigns[2].kind = "preflight";
  const file = path.join(makeDir("unpublished"), "evidence.json");
  fs.writeFileSync(file, JSON.stringify(forged, null, 2), "utf8");
  const run = check(["--check", "--evidence", file]);
  assert.equal(run.exit, 1);
  const arm = run.document.results.find((result) => result.arm === "REQUIRED-ARMS");
  assert.equal(arm.state, "fail");
  assert.equal(arm.code, "REQUIRED-WORKSPACE-NOT-PUBLISHED");
  assert.ok(/quay/.test(arm.detail), `the refusal did not name the unpublished workspace: ${arm.detail}`);
});

// ══ 5 ZERO-SPEND ════════════════════════════════════════════════════════════════════════════
// The claim: checking an ALREADY-EXISTING campaign spends nothing and writes nothing. Two readings
// are taken over the campaign workspaces, both DERIVED from the evidence this file just built:
//
//   a) CONTENT   — every file in the CHECKER-WRITABLE SURFACE is byte-identical after each check.
//                  The surface is an ENUMERATED list of subdirectories, ⛔ not a recursive walk of
//                  the whole `.quay` tree: a walk of a metadata directory judges whatever else
//                  lives in it rather than this checker, so an unrelated writer would be reported
//                  as this judge's spend.
//   b) INVENTORY — the run directories present before and after are the SAME SET, and that set is
//                  exactly the runs this campaign minted (`origin.runId` + `run.runId`). That is
//                  stronger than counting: an addition OR a removal of any run is caught, and it
//                  is not limited to one year's ids.
//
// ⛔ The inventory is COMPARED, never counted against a literal. The previous form asserted
//    `runDirs.filter((name) => name.startsWith("rep-2026")).length === 3`, which pinned the arm to
//    the CALENDAR: run ids are `rep-<UTC timestamp>` (`rep-20270101T023637Z-56c57d`), so the arm
//    went red at the first UTC year rollover while every campaign was correct — a judgement pinned
//    to a moving quantity measures the pin, not the quantity (硬规则 4c 恒假).
const RUN_STORE = ["reports", "runs"];
const CAMPAIGN_STORE = ["domain-history-compact-pilot"];

/** The only places a checker run could write: the enumerated surface, per campaign workspace. */
function checkerSurface(root) {
  return [
    path.join(root, ".quay", ...RUN_STORE),
    path.join(root, ".quay", ...CAMPAIGN_STORE),
    path.join(root, ".quay", "reports", "latest.json"),
    path.join(root, "tasks"),
  ];
}

/** name+content digest of the enumerated surface of every campaign workspace. */
function treeDigest() {
  const rows = [];
  const walk = (root, absolute) => {
    const stat = fs.statSync(absolute, { throwIfNoEntry: false });
    if (stat === undefined) return;
    const rel = path.relative(root, absolute);
    if (!stat.isDirectory()) {
      rows.push(`${rel}\u0000${sha256(fs.readFileSync(absolute))}`);
      return;
    }
    rows.push(`${rel}/`);
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) walk(root, path.join(absolute, entry.name));
  };
  for (const root of PRIVATE.workspaceRoots) for (const target of checkerSurface(root)) walk(root, target);
  return sha256(rows.join("\n"));
}

/** The run directories each campaign workspace holds right now, sorted by name. */
function runInventory() {
  return PRIVATE.evidence.campaigns.map((campaign) => {
    const dir = path.join(campaign.root, ".quay", ...RUN_STORE);
    return { root: campaign.root, runs: fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [] };
  });
}

/** The run directories each campaign SHOULD hold: the origin carrier it declared + its own run. */
function mintedRuns() {
  return PRIVATE.evidence.campaigns.map((campaign) => ({ root: campaign.root, runs: [campaign.origin.runId, campaign.run.runId].sort() }));
}

test("5 checking an existing campaign TWICE causes zero new invocation", () => {
  const before = treeDigest();
  const inventoryBefore = runInventory();
  // 硬规则 4: an equality asserted on a digest that cannot see the tree passes whether or not the
  // tree was written. Write ONE file into the digested surface and require the digest to MOVE —
  // then remove it and require the surface to come back byte for byte (no residue).
  const probe = path.join(PRIVATE.evidence.campaigns[0].bundleDir, "negative-control-probe.json");
  fs.writeFileSync(probe, `${JSON.stringify({ probe: "a write the digest must see" })}\n`, "utf8");
  const duringProbe = treeDigest();
  fs.rmSync(probe);
  assert.notEqual(duringProbe, before, "the digest did not see a file written into the campaign bundle — the equality below could not have failed");
  assert.equal(treeDigest(), before, "the negative-control probe left residue in the digested surface");

  const first = check(["--check", "--evidence", EVIDENCE_FILE]);
  const afterFirst = treeDigest();
  const second = check(["--check", "--evidence", EVIDENCE_FILE]);
  const afterSecond = treeDigest();
  assert.equal(first.exit, 0);
  assert.equal(second.exit, 0);
  assert.equal(afterFirst, before, "the first check WROTE into the campaign's workspace");
  assert.equal(afterSecond, before, "the second check WROTE into the campaign's workspace");
  // ⛔ No vacuity: an inventory that is empty on both sides would make its own invariance a
  //    tautology, so the BEFORE reading must already be the runs the campaign minted.
  assert.deepEqual(inventoryBefore, mintedRuns(), `the campaigns' run store does not hold exactly the runs they minted before checking: ${JSON.stringify(inventoryBefore)}`);
  assert.deepEqual(runInventory(), inventoryBefore, `a new run was minted by checking: ${JSON.stringify(runInventory())} (was ${JSON.stringify(inventoryBefore)})`);
});

// ══ 6..13 FORGE-* ═══════════════════════════════════════════════════════════════════════════
const FORGE_CASES = [
  ["replay-only", "REPLAY-ONLY"],
  ["preimplementation", "PREIMPLEMENTATION"],
  ["wrong-producer", "WRONG-PRODUCER"],
  ["swapped-ids", "SWAPPED-IDS"],
  ["missing-raw", "RAW-MISSING"],
  ["forged-review", "FORGED-REVIEW"],
  ["budget-drift", "BUDGET-DRIFT"],
  ["hidden-retry", "HIDDEN-RETRY"],
];
for (const [index, [forgeCase, expectedCode]] of FORGE_CASES.entries()) {
  test(`${6 + index} the ${forgeCase} forgery is caught by its OWN detector (${expectedCode})`, () => {
    const run = check(["--forge", forgeCase, "--evidence", EVIDENCE_FILE]);
    const document = JSON.parse(run.stdout);
    assert.equal(run.exit, 0, `the ${forgeCase} forgery was NOT caught: ${run.stdout}`);
    assert.equal(document.caught, true);
    // The forged-review case may be caught one step earlier (a review that names no producer) —
    // accepted only when the caught code is a NAMED review defect, never a generic crash.
    const accepted = forgeCase === "forged-review" ? ["FORGED-REVIEW", "REVIEW-NO-PRODUCER", "REVIEW-ABSENT"] : [expectedCode];
    assert.ok(accepted.includes(document.code), `the ${forgeCase} forgery was caught as ${JSON.stringify(document.code)}, expected ${JSON.stringify(accepted)} — ${document.reason}`);
  });
}

// ══ 14 the control itself can fail ═══════════════════════════════════════════════════════════
test("14 the criterion can be made to FAIL: a deleted artifact is a named non-pass", () => {
  const forged = JSON.parse(JSON.stringify(PRIVATE.evidence));
  // Point ONE campaign's artifact at a file that does not exist: an absent input must never read as
  // a pass (硬规则 3b).
  forged.campaigns[0].report = { ...forged.campaigns[0].report, file: `${forged.campaigns[0].report.file}.deleted` };
  const file = path.join(makeDir("deleted"), "evidence.json");
  fs.writeFileSync(file, JSON.stringify(forged, null, 2), "utf8");
  const run = check(["--check", "--evidence", file]);
  assert.notEqual(run.exit, 0, "a deleted artifact was read as a pass");
  assert.ok(run.document.results.some((result) => result.arm === "wesep-js/REPORT" && result.state !== "pass"), "the deleted artifact did not turn its own REPORT arm non-pass");
});

// ══ 15 the launch-authorization shape is judged by KIND (false-always regression) ═════════════
test("15 a campaign's preflight must record the spend it authorized (launchAuthorized=true)", () => {
  // The producer writes `launchAuthorized: true` on the zero-model preflight EMBEDDED in a paid
  // campaign (it is the reading that authorized the spend) and `false` only on a plan-only bundle.
  // Judging both with one constant made the arm FALSE-ALWAYS for every real campaign: no pilot
  // could ever pass it, no matter how well the run went (硬规则 4 推论三 / 4c).
  const forged = JSON.parse(JSON.stringify(PRIVATE.evidence));
  forged.campaigns[1].preflight = { ...forged.campaigns[1].preflight, launchAuthorized: false };
  const file = path.join(makeDir("launch-authorization"), "evidence.json");
  fs.writeFileSync(file, JSON.stringify(forged, null, 2), "utf8");
  const run = check(["--check", "--evidence", file]);
  assert.equal(run.exit, 1, "a campaign whose preflight denies that it authorized its own spend was read as a pass");
  const arm = run.document.results.find((result) => result.arm === "plantuml-js/PREFLIGHT");
  assert.equal(arm.state, "fail");
  assert.ok(/launchAuthorized/.test(arm.detail), `the refusal did not name the field: ${arm.detail}`);
});

// ══ 16 a preflight recorded under an OLDER contract is not a preflight of this one ═══════════
test("16 a preflight of an older contract identity fails its own PREFLIGHT arm", () => {
  // Plan 9 asks for a FRESH zero-model preflight of the CURRENT source. A preflight taken under
  // an OLDER contract identity than the document binds satisfies every other check in the arm
  // (2 shards, shipping budget, retries 0) and still describes a DIFFERENT experiment — a green
  // reading of the wrong object (硬规则 4c). Measured on the real record: the two never-launched
  // slices were preflighted under prompt v5 while the document bound a later identity, and the
  // arm passed them.
  //
  // ⛔ BOTH identities are DERIVED from the document, never written as literals. The previous
  //    form asserted on the literal `…/v6` and went red the hour the contract legitimately moved
  //    to v7 — it reported a CORRECT refusal as a failure. That is 硬规则 4c turned on the test's
  //    own reading: a judgement pinned to a moving quantity measures the pin, not the quantity.
  const forged = JSON.parse(JSON.stringify(PRIVATE.evidence));
  const boundPrompt = String(forged.implementation.promptVersion);
  const boundCodec = String(forged.implementation.codecVersion);
  const stalePrompt = boundPrompt.replace(/v\d+$/, "v5");
  const staleCodec = boundCodec.replace(/v\d+$/, "v1");
  // 硬规则 4: a predicate that cannot take the value it forbids is not a measurement. If the
  // document already bound v5/v1 the forged value would EQUAL the bound one and this test would
  // assert nothing while staying green.
  assert.notEqual(stalePrompt, boundPrompt, `the forged prompt identity ${stalePrompt} is the bound one — this test would assert nothing`);
  assert.notEqual(staleCodec, boundCodec, `the forged codec identity ${staleCodec} is the bound one — this test would assert nothing`);
  forged.campaigns[1].protocol = { ...forged.campaigns[1].protocol, promptVersion: stalePrompt, codecVersion: staleCodec };
  const file = path.join(makeDir("stale-preflight-identity"), "evidence.json");
  fs.writeFileSync(file, JSON.stringify(forged, null, 2), "utf8");
  const run = check(["--check", "--evidence", file]);
  assert.equal(run.exit, 1, "a preflight of an older contract was read as a preflight of this one");
  const arm = run.document.results.find((result) => result.arm === "plantuml-js/PREFLIGHT");
  assert.equal(arm.state, "fail", `the stale-identity preflight did not turn its arm red: ${JSON.stringify(arm)}`);
  assert.equal(arm.code, "PREFLIGHT-INVALID");
  assert.ok(arm.detail.includes(stalePrompt) && arm.detail.includes(boundPrompt), `the refusal did not name both identities (${stalePrompt} vs ${boundPrompt}): ${arm.detail}`);
});
