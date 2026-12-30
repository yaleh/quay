// @test-group engine
// plugin/test/domain-history-evaluation-checker.test.mjs — AC-1108's CHECKER WITNESS
// (task gap-domain-history-real-project-evaluation; GOAL-932).
//
// ── WHAT THIS FILE SETTLES ────────────────────────────────────────────────────────────────────
// The criterion `scripts/analysis/domain-history-real-evaluation.mjs --check` is supposed to be a
// READ-ONLY judge of somebody else's real-model evidence. A judge that cannot be made to fail is
// not a measurement (硬规则 4), and a judge whose only passing input is the live artifact would
// make this suite depend on a paid model run (⛔ forbidden: no live models here).
//
// So this file builds ONE **private, complete, well-formed** evidence tree — a real `git`-less
// Quay workspace, a REAL approved authority-aware snapshot, a REAL accepted plan, a REAL run
// produced by the SHIPPING runtime (`prepareReportRun` + `executeReportRun`) over the shared
// async caller port, REAL public read commands whose transcripts are kept verbatim, and a
// recorded per-shard raw reply replay — and then:
//
//   1 POSITIVE     the complete private evidence PASSES (`--check` exit 0, verdict `pass`);
//   2 ABSENT       a missing evidence file is NOT-EVALUATED (exit 3, ⛔ never a pass);
//   3 MALFORMED    unparseable evidence is a NAMED failure (exit 1);
//   4 SWAPPED      a report digest that is not the artifact on disk is refused (exit 1);
//   5 REPLAY-ONLY  a run whose manifest says `replay` / 0 calls / no usage is refused (exit 1);
//   6 PREIMPL      a run dated before the implementation boundary is refused (exit 1);
//   7 SCOPE        a corpus claim that is not the frozen corpus is refused (exit 1);
//   8 CITATION     a frozen body that no longer re-hashes its cited spans is refused (exit 1);
//   9 SOURCE       a source-store digest pair that disagrees is refused (exit 1);
//  10 SAMPLES      a review with no samples is refused (exit 1);
//  11 NO-ARTIFACT  a deleted run artifact is NOT-EVALUATED (exit 3, the third state);
//
// ⛔ No model call, no build, no live provider service, no writes outside the test's own
//    `mkdtemp` workspace. The runtime's caller port is INJECTED, which is the documented seam the
//    production launcher uses (zero live calls either way).
//
// Run: bash scripts/test.sh plugin/test/domain-history-evaluation-checker.test.mjs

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
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-real-evaluation.mjs");
const PRODUCER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-real-evaluation-produce.mjs");
const ATTRIBUTION = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-refusal-attribution.mjs");
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const NATIVE = path.join(REPO_ROOT, "packages", "quay-native");
const KIND = "domain-history";
const FIXTURE = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-task-replay.json"), "utf8"));

const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
const Q = await import(mod("packages/quay/src/semantic/domain-history/query.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const SC = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const SF = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const NOW = () => new Date("2026-12-30T00:00:00.000Z");
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

const IMPLEMENTATION_SOURCES = [
  "packages/quay/src/semantic/domain-history/task-prompts.ts",
  "packages/quay/src/semantic/domain-history/task-codec.ts",
  "packages/quay/src/semantic/domain-history/task-analyzer.ts",
  "packages/quay/src/semantic/domain-history/analyzer.ts",
  "packages/quay/src/semantic/domain-history/snapshot.ts",
  "packages/quay/src/semantic/domain-history/contract.ts",
  "packages/quay/src/report/report-service.ts",
  "packages/quay/src/report/report-model-call.ts",
];
const implementationDigest = () => sha256(IMPLEMENTATION_SOURCES.map((rel) => `${rel}\u0000${sha256(fs.readFileSync(path.join(REPO_ROOT, rel)))}`).join("\n"));

// ── the private workspace ──────────────────────────────────────────────────────────────────
function writeWorkspace(tag) {
  const root = makeTmpDir(`dh-eval-${tag}-`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  // A launcher that is NEVER executed by this test: the caller port is injected. The profile is
  // still required, because the runtime binds the run to the producer it WOULD launch.
  const launcher = path.join(root, "offline-launcher.sh");
  fs.writeFileSync(launcher, "#!/bin/sh\nexit 1\n");
  fs.chmodSync(launcher, 0o755);
  fs.writeFileSync(
    path.join(root, ".quay", "profiles.yml"),
    ["version: 1", "profiles:", "  llm-default:", `    launcher: ${launcher}`, "    model: v4.1flash", "    bare: false", "    auth: key", "roles:", "  report-synthesizer:", "    profile: llm-default", "    name: private-synthesizer", ""].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(root, ".claude", "launch.settings.json"), JSON.stringify({ env: {} }), "utf8");
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${NATIVE}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, "loop:", "  merge_target: develop", ""].join("\n"),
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
  for (const task of tasks) {
    fs.writeFileSync(
      path.join(root, "tasks", `${task.id}.md`),
      `---\nid: ${JSON.stringify(task.id)}\ntitle: ${JSON.stringify(task.title)}\nstatus: ${JSON.stringify(task.status)}\nlabels: ${JSON.stringify(task.labels)}\ndepends_on: ${JSON.stringify(task.depends_on)}\n---\n${task.body}`,
      "utf8",
    );
  }
  // An unrelated kind's published pointer, so the preservation arm has something to preserve.
  writeJson(path.join(root, ".quay", "reports", "latest.json"), { schema: "quay-report-latest/v1", runId: "rep-private-claims", reportId: "report:private-claims", snapshotId: "snap:private-claims", updatedAt: "2026-12-29T00:00:00.000Z" });
  return { root, tasks, launcher };
}

function storeDigest(dir) {
  const files = {};
  if (!fs.existsSync(dir)) return { state: "absent", dir, count: null, digest: null, files };
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && entry.name.endsWith(".md")) files[path.relative(dir, absolute)] = sha256(fs.readFileSync(absolute));
    }
  };
  walk(dir);
  const rows = Object.entries(files).map(([rel, digest]) => `${rel}\u0000${digest}`).sort();
  return { state: "evaluated", dir, count: Object.keys(files).length, digest: sha256(rows.join("\n")), files };
}

function sourceStoreReading(before, after) {
  const changedFiles = [];
  for (const [label, b, a] of [["tasks", before.tasks, after.tasks], ["goals", before.goals, after.goals]]) {
    for (const rel of new Set([...Object.keys(b.files ?? {}), ...Object.keys(a.files ?? {})])) {
      if ((b.files ?? {})[rel] !== (a.files ?? {})[rel]) changedFiles.push(`${label}/${rel}`);
    }
  }
  return { tasksBefore: before.tasks, tasksAfter: after.tasks, goalsBefore: before.goals, goalsAfter: after.goals, changedFiles };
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
    now: NOW,
  });
  assert.equal(frozen.ok, true, `the private freeze was refused: ${JSON.stringify(frozen)}`);
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: ws.root, now: NOW }));
  assert.equal(bound.ok, true, `the private plan did not bind: ${JSON.stringify(bound)}`);
  return bound.snapshot;
}

function acceptedPlan(ws, snapshot) {
  const source = S.domainSnapshotFrozenSource(snapshot);
  const generator = A.resolveAnalyzerAdapter(S.defaultAnalyzerAdapters(), KIND, source);
  assert.equal(generator.ok, true, JSON.stringify(generator));
  const input = generator.value.buildFrozenInput(source);
  assert.equal(input.ok, true, JSON.stringify(input));
  const planned = generator.value.plan(input.value, { ...A.DOMAIN_PLANNER_BUDGET });
  assert.equal(planned.ok, true, `the private plan was refused: ${JSON.stringify(planned)}`);
  return { plan: planned.value, input: input.value };
}

const REPLIES = new Map([
  ...FIXTURE.replies.units.map((unit) => [unit.shardId, unit.raw]),
  [FIXTURE.replies.synthesis.shardId, FIXTURE.replies.synthesis.raw],
]);

/** A MODEL-transport run through the SHIPPING runtime, with the caller port injected (⛔ no live
 *  model). The usage reading is supplied because a run that reports no usage cannot be evidence
 *  of an invocation — and this test needs a run that CAN be evidence, so the checker has something
 *  complete to accept before the negative controls break it one arm at a time. */
function modelRun(ws, snapshot, plan) {
  const call = async (request) => ({
    text: REPLIES.get(request.shardId) ?? null,
    attempts: 1,
    invocations: 1,
    reused: false,
    servedModel: "v4.1flash",
    terminal: "ok",
    usage: { inputTokens: 900, outputTokens: 300, actualTokens: 1200, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.01, source: "launcher" },
  });
  const built = TA.createTaskDomainAnalyzer({ snapshot, transport: "model", call, modelIdentity: "model:private-synthesizer:0123456789abcdef" });
  assert.equal(built.ok, true, JSON.stringify(built));
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, built.value);
  assert.equal(registered.ok, true, JSON.stringify(registered));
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
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    analyzerAdapters: registry,
    domainHandoff: { snapshot, plan, protection: S.domainSnapshotProtection(snapshot) },
  });
  return { prepared, registry };
}

function runCli(root, argv) {
  const result = spawnSync(process.execPath, ["--no-warnings", CLI, ...argv], { cwd: root, encoding: "utf8", timeout: 300_000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(REPO_ROOT, "plugin") } });
  return { argv, exit: result.status, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? "") };
}

function recordCommand(bundleDir, name, executed) {
  const file = path.join(bundleDir, "public-commands", `${name}.json`);
  const document = {
    argv: [process.execPath, "--no-warnings", CLI, ...executed.argv],
    exit: executed.exit,
    signal: null,
    stdoutSha256: sha256(executed.stdout),
    stderrSha256: sha256(executed.stderr),
    stdout: executed.stdout,
    stderr: executed.stderr,
  };
  writeJson(file, document);
  return { name, file, sha256: sha256(fs.readFileSync(file)), argv: executed.argv, exit: executed.exit, stdoutSha256: document.stdoutSha256 };
}


/** The private review: three readings over REAL report items, each citing an evidence id the
 *  shipping reader re-verifies. The items are chosen by SHAPE (the first that carries evidence),
 *  so the fixture's own content decides which ids are cited. */
function buildSamples(artifact) {
  const firstWithEvidence = (items) => (items ?? []).find((item) => Array.isArray(item.evidence) && item.evidence.length > 0) ?? null;
  const task = firstWithEvidence(artifact.taskSemantics?.items) ?? artifact.taskSemantics?.items?.[0] ?? null;
  const relation = firstWithEvidence(artifact.relations?.items) ?? firstWithEvidence(artifact.themes?.items) ?? null;
  const openItem = firstWithEvidence(artifact.openItems?.items) ?? null;
  const keyOf = (item) => item === null ? null : item.taskId ?? item.relationId ?? item.themeId ?? item.openItemId ?? null;
  const idsOf = (item) => item === null ? [] : (item.evidence ?? []).map((ref) => ref.evidenceId).slice(0, 2);
  const samples = [];
  if (task !== null) {
    samples.push({
      verdict: "supported",
      collection: "taskSemantics",
      itemKey: keyOf(task),
      evidenceIds: idsOf(task),
      rationale: "the task reading names a status and sections the frozen row carries; the cited span re-hashes to the frozen body byte for byte",
    });
  }
  if (relation !== null) {
    samples.push({
      verdict: "adverse",
      collection: Array.isArray(artifact.relations?.items) && artifact.relations.items.includes(relation) ? "relations" : "themes",
      itemKey: keyOf(relation),
      evidenceIds: idsOf(relation),
      rationale: "the model stated this relation from the material it was shown; the frozen rows carry the endpoints as TASKS but not the relation itself, so the reading stays a model judgement and is not counted as a mechanical fact",
      disposition: "limitation: kept as a model judgement, never promoted to a mechanical fact",
    });
  }
  if (openItem !== null) {
    samples.push({
      verdict: "unresolved",
      collection: "openItems",
      itemKey: keyOf(openItem),
      evidenceIds: idsOf(openItem),
      rationale: "the item is stated as open, but the frozen sections it cites do not name a closing event either way",
      openQuestion: "does any frozen section name a closing event for this item, or only its own wording?",
    });
  }
  return samples;
}

// ── build the private evidence tree ONCE ───────────────────────────────────────────────────
const privateCase = await (async () => {
  const ws = writeWorkspace("positive");
  const claimsLatestFile = path.join(ws.root, ".quay", "reports", "latest.json");
  const claimsLatestBefore = sha256(fs.readFileSync(claimsLatestFile));
  const sourceBefore = { tasks: storeDigest(path.join(ws.root, "tasks")), goals: storeDigest(path.join(ws.root, "goals")) };
  const snapshot = freezeBound(ws);
  const { plan, input } = acceptedPlan(ws, snapshot);

  const bundleDir = path.join(ws.root, ".quay", "domain-history-evaluation", "private-evaluation");
  fs.mkdirSync(path.join(bundleDir, "public-commands"), { recursive: true });
  const snapshotFile = path.join(bundleDir, "snapshot.json");
  writeJson(snapshotFile, snapshot);
  const planFile = path.join(bundleDir, "plan.json");
  writeJson(planFile, plan);
  writeJson(path.join(bundleDir, "handoff.json"), { snapshot, plan });

  const { prepared, registry } = modelRun(ws, snapshot, plan);
  const executed = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registry });
  assert.equal(executed.run.phase, "succeeded", `the private run failed: ${executed.error}`);

  const runId = prepared.runId;
  const runDir = path.join(ws.root, ".quay", "reports", "runs", runId);
  const manifest = readJson(path.join(runDir, "run.json"));
  const artifactFile = path.join(runDir, "analyzer-report.json");
  const artifact = readJson(artifactFile);

  // the public read commands, recorded verbatim (⛔ they read, they never generate)
  const commands = [];
  const base = ["--root", ws.root];
  commands.push(recordCommand(bundleDir, "status", runCli(ws.root, ["report", "status", "--run", runId, ...base, "--json"])));
  commands.push(recordCommand(bundleDir, "show", runCli(ws.root, ["report", "show", "--kind", KIND, "--run", runId, ...base, "--json"])));
  commands.push(recordCommand(bundleDir, "validate", runCli(ws.root, ["report", "validate", "--run", runId, ...base, "--json"])));
  commands.push(recordCommand(bundleDir, "capabilities-surface", runCli(ws.root, ["report", "capabilities", "--surface", "--json"])));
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
    queryReadings[queryKind] = { exit: executedQuery.exit, state: page?.state ?? null, total: page?.total ?? null };
  }

  // the source store, read again after everything (nothing was written outside `.quay/`)
  const sourceAfter = { tasks: storeDigest(path.join(ws.root, "tasks")), goals: storeDigest(path.join(ws.root, "goals")) };
  const claimsLatestAfter = sha256(fs.readFileSync(claimsLatestFile));

  // the replay: every recorded raw reply re-decoded with the shipping codec, zero new calls
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
  const shardsDir = path.join(ws.root, ".quay", "reports", "analyzers", KIND, "shards");
  const records = fs.readdirSync(shardsDir).filter((name) => name.endsWith(".json")).map((name) => readJson(path.join(shardsDir, name)));
  const payloadByShard = new Map(records.map((record) => [record.shardId, record.payload]));
  let replayed = 0;
  for (const record of records) {
    const text = String(record.rawText ?? "");
    const decoded = record.shardId.startsWith(TP.TASK_UNIT_SHARD_PREFIX)
      ? TC.decodeUnitAnswer({ shardId: record.shardId, unit: units.find((unit) => `task:units:${unit.unitId}` === record.shardId), corpus, text })
      : TC.decodeSynthesisAnswer({ shardId: record.shardId, corpus, units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: payloadByShard.get(`task:units:${unit.unitId}`) ?? null })), text });
    assert.equal(decoded.ok, true, `the recorded reply did not replay: ${JSON.stringify(decoded)}`);
    assert.equal(TC.payloadDigest(decoded.value), record.digest, "the replay is not the stored payload");
    replayed += 1;
  }

  const frozen = Q.frozenEvidenceSourceOf(snapshot);
  const { refs } = Q.evidenceRefsOf(artifact);
  let verified = 0;
  for (const ref of refs) if (Q.readDomainEvidence({ report: artifact, evidenceId: ref.evidenceId, frozen }).state === "verified") verified += 1;

  const producerFile = path.join(bundleDir, "producer.json");
  writeJson(producerFile, {
    kind: "real-run",
    id: "private-evaluation",
    root: ws.root,
    bundleDir,
    snapshot: { snapshotId: snapshot.snapshotId, manifestHash: snapshot.manifestHash, frozenAt: snapshot.frozenAt, file: snapshotFile },
    plan: { fingerprint: plan.fingerprint, inputHash: plan.inputHash ?? null },
    selection: {
      declared: { mode: "all-tasks", roots: [], exclude: [], includeDependencies: false, depth: null, displayWindow: null },
      resolved: { taskCount: snapshot.tasks.length, taskIds: snapshot.tasks.map((task) => task.taskId), corpusHash: sha256(snapshot.tasks.map((task) => task.taskId).sort().join("\n")), snapshotId: snapshot.snapshotId, manifestHash: snapshot.manifestHash },
    },
    sourceBefore,
    sourceAfter,
    sourceStore: sourceStoreReading(sourceBefore, sourceAfter),
    claimsLatestBefore,
    claimsLatestAfter,
    run: { runId, dir: runDir },
  });

  const coverage = (artifact.coverage ?? []).map((row) => ({ family: row.source, state: row.state, recordCount: row.recordCount }));
  const evaluation = {
    id: "private-evaluation",
    kind: "real-run",
    role: "real-small-project",
    note: "the private complete control: the SHIPPING runtime, a REAL approved artifact and a recorded raw reply per shard",
    root: ws.root,
    bundle: { dir: bundleDir, producerFile, producerSha256: sha256(fs.readFileSync(producerFile)) },
    selection: {
      declared: { mode: "all-tasks", roots: [], exclude: [], includeDependencies: false, depth: null, displayWindow: null },
      resolved: { taskCount: snapshot.tasks.length, taskIds: snapshot.tasks.map((task) => task.taskId), corpusHash: sha256(snapshot.tasks.map((task) => task.taskId).sort().join("\n")), snapshotId: snapshot.snapshotId, manifestHash: snapshot.manifestHash },
    },
    sourceStore: sourceStoreReading(sourceBefore, sourceAfter),
    snapshot: { snapshotId: snapshot.snapshotId, manifestHash: snapshot.manifestHash, file: snapshotFile },
    plan: { fingerprint: plan.fingerprint, shardCount: plan.shards.length, inputHash: input.inputHash, budget: plan.budget },
    run: {
      runId,
      dir: runDir,
      commandSource: "runtime-api",
      phase: manifest.phase,
      transport: manifest.analyzer?.transport?.mode ?? null,
      modelCalls: manifest.progress?.modelCalls ?? 0,
      createdAt: manifest.createdAt,
      usage: manifest.usage ?? null,
      binding: manifest.analyzer?.modelBinding ?? null,
    },
    report: {
      file: artifactFile,
      sha256: sha256(fs.readFileSync(artifactFile)),
      reportId: artifact.identity.reportId,
      reportHash: artifact.identity.reportHash,
      runId: artifact.identity.runId,
      sourceHash: artifact.identity.sourceHash,
      counts: { taskSemantics: artifact.taskSemantics?.items?.length ?? null, themes: artifact.themes?.items?.length ?? null, relations: artifact.relations?.items?.length ?? null, developments: artifact.developments?.items?.length ?? null, openItems: artifact.openItems?.items?.length ?? null },
    },
    pointer: { file: path.join(ws.root, ".quay", "reports", "analyzers", KIND, "latest.json"), sha256: sha256(fs.readFileSync(path.join(ws.root, ".quay", "reports", "analyzers", KIND, "latest.json"))) },
    commands,
    queryReadings,
    replay: { shards: records.length, matching: replayed, replayed, modelCalls: 0, mismatches: [] },
    coverage,
    citations: { refs: refs.length, verified },
    samples: buildSamples(artifact),
  };

  // the plan-only arm (a DECLARED reading, ⛔ not a run)
  const planOnlyDir = path.join(ws.root, ".quay", "domain-history-evaluation", "private-plan-only");
  fs.mkdirSync(planOnlyDir, { recursive: true });
  writeJson(path.join(planOnlyDir, "snapshot.json"), snapshot);
  writeJson(path.join(planOnlyDir, "plan.json"), plan);
  writeJson(path.join(planOnlyDir, "handoff.json"), { snapshot, plan });
  const planOnlyProducer = path.join(planOnlyDir, "producer.json");
  const planOnlySelection = {
    declared: { mode: "all-tasks", roots: [], exclude: [], includeDependencies: false, depth: null, displayWindow: null },
    resolved: { taskCount: snapshot.tasks.length, taskIds: snapshot.tasks.map((task) => task.taskId), corpusHash: sha256(snapshot.tasks.map((task) => task.taskId).sort().join("\n")), snapshotId: snapshot.snapshotId, manifestHash: snapshot.manifestHash },
  };
  writeJson(planOnlyProducer, { kind: "plan-only", id: "private-plan-only", root: ws.root, bundleDir: planOnlyDir, snapshot: { snapshotId: snapshot.snapshotId, manifestHash: snapshot.manifestHash, frozenAt: snapshot.frozenAt, file: path.join(planOnlyDir, "snapshot.json") }, plan: { fingerprint: plan.fingerprint, inputHash: plan.inputHash ?? null }, selection: planOnlySelection, sourceBefore, sourceAfter, sourceStore: sourceStoreReading(sourceBefore, sourceAfter) });
  const planOnly = {
    id: "private-plan-only",
    kind: "plan-only",
    role: "larger-quay-representative-plan",
    note: "the declared zero-model plan arm: a plan reading, ⛔ never a run",
    root: ws.root,
    bundle: { dir: planOnlyDir, producerFile: planOnlyProducer, producerSha256: sha256(fs.readFileSync(planOnlyProducer)) },
    selection: planOnlySelection,
    sourceStore: sourceStoreReading(sourceBefore, sourceAfter),
    snapshot: { snapshotId: snapshot.snapshotId, manifestHash: snapshot.manifestHash, file: path.join(planOnlyDir, "snapshot.json") },
    plan: { fingerprint: plan.fingerprint, shardCount: plan.shards.length, inputHash: input.inputHash, budget: plan.budget },
  };

  const identity = TA.TASK_DOMAIN_ANALYZER;
  const evidence = {
    schema: "quay-domain-history-real-evaluation/v1",
    task: "gap-domain-history-real-project-evaluation",
    goalAc: "AC-1108",
    origin: "real-project",
    recordedAt: new Date().toISOString(),
    implementation: {
      sourceDigest: implementationDigest(),
      sources: IMPLEMENTATION_SOURCES,
      checkerSha256: sha256(fs.readFileSync(CHECKER)),
      producerSha256: sha256(fs.readFileSync(PRODUCER)),
      refusalAttributionSha256: sha256(fs.readFileSync(ATTRIBUTION)),
      producerId: identity.producerId,
      registrationId: identity.registrationId,
      codecVersion: identity.codecVersion,
      promptVersion: identity.promptVersion,
      snapshotSchema: identity.snapshotSchema,
      evaluationBoundary: { mode: "harness-freeze", at: "2026-01-01T00:00:00.000Z", source: "the private control's own harness freeze" },
    },
    scope: {
      declaredRoots: [ws.root],
      requiredRoles: ["real-small-project", "larger-quay-representative-plan"],
      publishedRoles: ["real-small-project"],
      originalRequest: { corpus: "the private control corpus", taskCount: snapshot.tasks.length, evaluationId: "private-evaluation" },
      displayWindow: null,
      preflight: { modelCalls: 0, budget: { ...A.DOMAIN_PLANNER_BUDGET } },
    },
    evaluations: [evaluation, planOnly],
    preservedOtherKindLatest: { file: claimsLatestFile, unchanged: claimsLatestBefore === claimsLatestAfter, readings: [{ file: claimsLatestFile, before: claimsLatestBefore, after: claimsLatestAfter }] },
    limitations: ["a private control: the injected caller port is the documented seam, so this proves the CHECKER, not a paid invocation"],
    review: { reviewedBy: "private positive control", reviewedAt: new Date().toISOString(), method: "the samples above are read against the frozen spans this workspace installed, never against a rendered report" },
  };

  const evidenceDir = makeTmpDir("dh-eval-evidence-");
  const evidenceFile = path.join(evidenceDir, "evidence.json");
  writeJson(evidenceFile, evidence);
  return { ws, evidenceFile, evidence, claimsLatestFile };
})();

// ── the harness ────────────────────────────────────────────────────────────────────────────
const PRISTINE = makeTmpDir("dh-eval-pristine-");
fs.cpSync(privateCase.ws.root, path.join(PRISTINE, "ws"), { recursive: true, dereference: false });
fs.cpSync(privateCase.evidenceFile, path.join(PRISTINE, "evidence.json"));

function restore() {
  fs.rmSync(privateCase.ws.root, { recursive: true, force: true });
  fs.cpSync(path.join(PRISTINE, "ws"), privateCase.ws.root, { recursive: true, dereference: false });
  fs.cpSync(path.join(PRISTINE, "evidence.json"), privateCase.evidenceFile);
}

function check(evidenceFile = privateCase.evidenceFile) {
  const result = spawnSync(process.execPath, ["--no-warnings", CHECKER, "--check", "--evidence", evidenceFile, "--json"], { encoding: "utf8", timeout: 600_000, maxBuffer: 32 * 1024 * 1024 });
  let document = null;
  try {
    document = JSON.parse(String(result.stdout ?? ""));
  } catch {
    document = null;
  }
  return { exit: result.status, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? ""), document };
}

function armOf(document, arm) {
  return (document?.results ?? []).find((entry) => entry.arm === arm) ?? null;
}

function expectFail(result, code) {
  assert.equal(result.exit, 1, `expected exit 1, got ${result.exit}\n${result.stdout.slice(-3000)}\n${result.stderr.slice(-2000)}`);
  const failed = (result.document?.results ?? []).filter((entry) => entry.state === "fail");
  assert.ok(failed.length > 0, "exit 1 with no failing arm");
  if (code !== undefined) assert.ok(failed.some((entry) => entry.code === code), `no arm failed with ${code}: ${failed.map((entry) => `${entry.arm}=${entry.code}`).join(", ")}`);
  return failed;
}

// ══ 1. THE POSITIVE CONTROL ═══════════════════════════════════════════════════════════════

test("1 a complete private evidence tree PASSES the read-only checker", () => {
  const result = check();
  if (result.exit !== 0) fs.writeFileSync("/tmp/dh-private-check.json", result.stdout);
  const notPassing = (result.document?.results ?? []).filter((entry) => entry.state !== "pass");
  assert.equal(result.exit, 0, `the positive control did not pass (exit ${result.exit})\nNOT PASSING: ${JSON.stringify(notPassing, null, 1)}\n${result.stderr.slice(-2000)}`);
  assert.ok(result.document, "the checker printed no JSON document");
  assert.equal(result.document.verdict, "pass");
  assert.equal(result.document.counts.fail, 0);
  assert.equal(result.document.counts.notEvaluated, 0);
  const arms = (result.document.results ?? []).map((entry) => entry.arm);
  for (const required of ["IMPORT", "EVIDENCE-SHAPE", "IMPLEMENTATION", "SCOPE", "private-evaluation/SELECTION", "private-evaluation/RUN", "private-evaluation/REPORT", "private-evaluation/COMMANDS", "private-evaluation/REPLAY", "private-evaluation/CITATIONS", "private-evaluation/COVERAGE", "private-evaluation/AUTHORITY", "private-evaluation/SAMPLES", "private-evaluation/SOURCE-STORE", "PRESERVED-OTHER-KIND-LATEST", "REVIEW", "CONTROL-REPLAY-ONLY", "CONTROL-PREIMPLEMENTATION", "CONTROL-CITATION-MISMATCH"]) {
    assert.ok(arms.includes(required), `the criterion never ran the ${required} arm`);
  }
  // the plan-only arm is judged as a plan, never as a run
  assert.ok(arms.includes("private-plan-only/RUN"), "the plan-only evaluation skipped its own RUN arm");
  assert.equal(armOf(result.document, "private-plan-only/RUN").state, "pass");
});

// ══ 2. THE THIRD STATE, AND THE NAMED REFUSALS ════════════════════════════════════════════

test("2 an ABSENT evidence file is NOT-EVALUATED (exit 3), never a pass", () => {
  const result = check(path.join(makeTmpDir("dh-eval-absent-"), "nope.json"));
  assert.equal(result.exit, 3, `absent evidence read as exit ${result.exit}\n${result.stdout.slice(-2000)}`);
  assert.equal(result.document.evaluated, false);
  const shape = armOf(result.document, "EVIDENCE-SHAPE");
  assert.equal(shape.state, "not-evaluated");
});

test("3 MALFORMED evidence is a named failure", () => {
  restore();
  fs.writeFileSync(privateCase.evidenceFile, "{ this is not json", "utf8");
  const result = check();
  const failed = expectFail(result);
  assert.ok(failed.some((entry) => entry.arm === "EVIDENCE-SHAPE"), "malformed evidence did not fail EVIDENCE-SHAPE");
});

test("4 a SWAPPED report digest is refused", () => {
  restore();
  const evidence = readJson(privateCase.evidenceFile);
  evidence.evaluations[0].report.sha256 = "0".repeat(64);
  writeJson(privateCase.evidenceFile, evidence);
  expectFail(check());
});

test("5 a REPLAY-ONLY run cannot satisfy the real-run arm", () => {
  restore();
  const manifestFile = path.join(privateCase.ws.root, ".quay", "reports", "runs", privateCase.evidence.evaluations[0].run.runId, "run.json");
  const manifest = readJson(manifestFile);
  manifest.analyzer.transport = { mode: "replay", reason: "forged by the checker witness" };
  manifest.progress.modelCalls = 0;
  manifest.modelCalls = [];
  manifest.usage = { ...(manifest.usage ?? {}), actual: null, unavailable: true, source: "estimate" };
  writeJson(manifestFile, manifest);
  const failed = expectFail(check(), "RUN-NOT-A-REAL-MODEL-RUN");
  assert.ok(failed.some((entry) => entry.arm.endsWith("/RUN") && /replay/i.test(String(entry.detail))), `the refusal did not name the replay transport: ${JSON.stringify(failed)}`);
});

test("6 a PREIMPLEMENTATION run cannot satisfy the real-run arm", () => {
  restore();
  const manifestFile = path.join(privateCase.ws.root, ".quay", "reports", "runs", privateCase.evidence.evaluations[0].run.runId, "run.json");
  const manifest = readJson(manifestFile);
  manifest.createdAt = "2020-01-01T00:00:00.000Z";
  writeJson(manifestFile, manifest);
  const failed = expectFail(check(), "RUN-NOT-A-REAL-MODEL-RUN");
  assert.ok(failed.some((entry) => /BEFORE the (declared )?implementation boundary/.test(String(entry.detail))), "the refusal did not name the preimplementation boundary");
});

test("7 an ALTERED SCOPE (a corpus claim that is not the frozen corpus) is refused", () => {
  restore();
  const evidence = readJson(privateCase.evidenceFile);
  evidence.evaluations[0].selection.resolved.taskCount = evidence.evaluations[0].selection.resolved.taskCount + 1;
  writeJson(privateCase.evidenceFile, evidence);
  const failed = expectFail(check());
  assert.ok(failed.some((entry) => entry.arm.endsWith("/SELECTION")), `the scope change was not caught by SELECTION: ${JSON.stringify(failed.map((entry) => entry.arm))}`);
});

test("8 a CITATION that no longer re-hashes against the frozen body is refused", () => {
  restore();
  const snapshotFile = privateCase.evidence.evaluations[0].snapshot.file;
  const snapshot = readJson(snapshotFile);
  const custom = snapshot.tasks.find((task) => task.body && typeof task.body.value === "string" && task.body.value.length > 10);
  assert.ok(custom, "the private snapshot carries no body to forge");
  custom.body.value = `${custom.body.value.slice(0, -1)}${custom.body.value.endsWith("x") ? "y" : "x"}`;
  writeJson(snapshotFile, snapshot);
  const failed = expectFail(check());
  assert.ok(failed.some((entry) => entry.arm.endsWith("/CITATIONS")), `the forged frozen body was not caught by CITATIONS: ${JSON.stringify(failed.map((entry) => entry.arm))}`);
});

test("9 a SOURCE-STORE pair that disagrees with itself is refused", () => {
  restore();
  const evidence = readJson(privateCase.evidenceFile);
  evidence.evaluations[0].sourceStore.tasksAfter = { ...evidence.evaluations[0].sourceStore.tasksBefore, digest: "f".repeat(64) };
  writeJson(privateCase.evidenceFile, evidence);
  const failed = expectFail(check());
  assert.ok(failed.some((entry) => entry.arm.endsWith("/SOURCE-STORE")), `the moved store was not caught by SOURCE-STORE: ${JSON.stringify(failed.map((entry) => entry.arm))}`);
});

test("10 a review with NO SAMPLES is refused", () => {
  restore();
  const evidence = readJson(privateCase.evidenceFile);
  evidence.evaluations[0].samples = [];
  writeJson(privateCase.evidenceFile, evidence);
  const failed = expectFail(check());
  assert.ok(failed.some((entry) => entry.arm.endsWith("/SAMPLES")), `an empty review was not caught by SAMPLES: ${JSON.stringify(failed.map((entry) => entry.arm))}`);
});

test("11 a DELETED run artifact is NOT-EVALUATED (exit 3), not a failure", () => {
  restore();
  const artifactFile = privateCase.evidence.evaluations[0].report.file;
  fs.rmSync(artifactFile);
  const result = check();
  assert.equal(result.exit, 3, `a deleted artifact read as exit ${result.exit}\n${result.stdout.slice(-3000)}`);
  assert.equal(armOf(result.document, "private-evaluation/REPORT").state, "not-evaluated");
});

test("12 the criterion can be made to FAIL by disabling a control (a criterion that cannot fail is not a measurement)", () => {
  const result = spawnSync(process.execPath, ["--no-warnings", CHECKER, "--check", "--evidence", privateCase.evidenceFile, "--json", "--inject-control-failure", "replay-only"], { encoding: "utf8", timeout: 600_000, maxBuffer: 32 * 1024 * 1024 });
  assert.equal(result.status, 1, "the injected control failure did not turn the criterion red");
  const document = JSON.parse(String(result.stdout ?? ""));
  const control = armOf(document, "CONTROL-REPLAY-ONLY");
  assert.equal(control.state, "fail");
  assert.equal(control.code, "CONTROL-DISABLED");
});

// ── the refusal-attribution detector ──────────────────────────────────────────────────────
// 「被拒了」 is not a finding until somebody says WHO was wrong. These controls pin that
// judgement to the frozen rows: a claim the corpus contradicts is the MODEL's error, a claim the
// corpus carries is the VALIDATOR's defect, and neither claim nor any other is merely asserted.
const ATTRIBUTION_MODULE = await import(pathToFileURL(ATTRIBUTION).href);

const frozenRow = ({ taskId, labels = null, body = null, dependsOn = null }) => ({
  taskId,
  ...(labels === null ? {} : { labels: { value: labels } }),
  ...(body === null ? {} : { body: { value: body } }),
  ...(dependsOn === null ? {} : { dependsOn: { value: dependsOn } }),
});
const FROZEN_ROWS = [
  frozenRow({ taskId: "gap-ac006-determinism-session-evidence", labels: ["gap"] }),
  frozenRow({ taskId: "gap-harness-render-via-public-pipeline", labels: ["gap"], body: "intro\n## Finding\ntext\n## AC\ntext\n## DoD\ntext\n## Touches\nlist\n" }),
  frozenRow({ taskId: "gap-domain-history-shared-report-runtime", labels: ["gap"], dependsOn: ["gap-domain-history-contract-capabilities", "gap-domain-history-authority-aware-snapshot"] }),
];

test("13 a refused label claim / section citation the frozen rows contradict is the MODEL's error", () => {
  const label = ATTRIBUTION_MODULE.deriveRefusalAttribution({
    reason: 'answer-unlabelled-member: synthesis.themes[0].members[0]: member "gap-ac006-determinism-session-evidence" claims label "gap:goal-ac-evidence-carrier" but the frozen row carries ["gap"] — a member\'s label set is READ, never assigned',
    frozenRows: FROZEN_ROWS,
  });
  assert.equal(label.evaluated, true);
  assert.deepEqual(label.assertion, { kind: "label-claim", taskId: "gap-ac006-determinism-session-evidence", label: "gap:goal-ac-evidence-carrier" });
  assert.equal(label.claimHolds, false);
  assert.equal(label.verdict, "model-error");

  const section = ATTRIBUTION_MODULE.deriveRefusalAttribution({
    reason: 'answer-missing-ref: unit.tasks[2].development.evidence[0]: task "gap-harness-render-via-public-pipeline" carries no frozen section heading "Proposal" — a citation must name a section the artifact actually froze',
    frozenRows: FROZEN_ROWS,
  });
  assert.equal(section.claimHolds, false);
  assert.equal(section.verdict, "model-error");
});

test("14 a refused dependency edge the frozen rows DO carry is the VALIDATOR's defect, and the cause is derived", () => {
  const unicode = ATTRIBUTION_MODULE.deriveRefusalAttribution({
    reason: 'answer-theme-basis-mismatch: synthesis.themes[1].basis: the frozen corpus carries no dependency edge "gap-domain-history-shared-report-runtime → gap-domain-history-authority-aware-snapshot" — a basis must be a frozen fact, ⛔ never an assertion',
    frozenRows: FROZEN_ROWS,
  });
  assert.equal(unicode.claimHolds, true);
  assert.equal(unicode.verdict, "validator-defect");
  assert.equal(unicode.assertion.separator, "→");
  assert.match(String(unicode.cause), /separator the shipping codec does not parse/);

  // The SAME corpus, an edge it genuinely does not carry, written in the ASCII form the codec
  // parses: the detector must still call this a model error — the arrow alone proves nothing.
  const absent = ATTRIBUTION_MODULE.deriveRefusalAttribution({
    reason: 'answer-theme-basis-mismatch: synthesis.themes[1].basis: the frozen corpus carries no dependency edge "gap-domain-history-shared-report-runtime -> gap-ac006-determinism-session-evidence" — a basis must be a frozen fact, ⛔ never an assertion',
    frozenRows: FROZEN_ROWS,
  });
  assert.equal(absent.claimHolds, false);
  assert.equal(absent.verdict, "model-error");
  assert.equal(absent.cause, null);
});

test("15 an unreadable refusal — or one whose row the corpus does not hold — is NOT-EVALUATED, never a pass", () => {
  for (const [reason, code] of [
    ["", "REFUSAL-REASON-ABSENT"],
    ["answer-shape-invalid: synthesis: themes must be an array", "REFUSAL-REASON-UNREADABLE"],
    ['answer-theme-basis-mismatch: the frozen corpus carries no dependency edge "no separator here" — …', "EDGE-VALUE-UNPARSEABLE"],
    ['answer-unlabelled-member: member "gap-absent-row" claims label "x" but the frozen row carries []', "FROZEN-ROW-ABSENT"],
  ]) {
    const derived = ATTRIBUTION_MODULE.deriveRefusalAttribution({ reason, frozenRows: FROZEN_ROWS });
    assert.equal(derived.evaluated, false, `an unreadable refusal was read as evaluated: ${reason}`);
    assert.equal(derived.code, code);
    assert.equal(derived.verdict, undefined, "an unreadable refusal must not carry a verdict");
  }
});

test("16 a recorded attribution that disagrees with the frozen rows is rejected, and an agreeing one passes", () => {
  const reason = 'answer-theme-basis-mismatch: synthesis.themes[1].basis: the frozen corpus carries no dependency edge "gap-domain-history-shared-report-runtime → gap-domain-history-authority-aware-snapshot" — a basis must be a frozen fact, ⛔ never an assertion';
  const derived = ATTRIBUTION_MODULE.deriveRefusalAttribution({ reason, frozenRows: FROZEN_ROWS });
  const truthful = { verdict: "validator-defect", assertion: derived.assertion, claimHolds: true, cause: derived.cause };
  assert.deepEqual(ATTRIBUTION_MODULE.attributionProblems(truthful, derived), []);

  const swearsTheModelWasWrong = ATTRIBUTION_MODULE.attributionProblems({ ...truthful, verdict: "model-error", claimHolds: false }, derived);
  assert.ok(swearsTheModelWasWrong.length > 0, "the first round's 「each refusal is correct」 claim was accepted");

  const wrongAssertion = ATTRIBUTION_MODULE.attributionProblems({ ...truthful, assertion: { ...truthful.assertion, to: "gap-ac006-determinism-session-evidence" } }, derived);
  assert.ok(wrongAssertion.some((problem) => /is not the assertion the validator refused/.test(problem)));

  const hiddenCause = ATTRIBUTION_MODULE.attributionProblems({ ...truthful, cause: "the corpus does not carry the edge" }, derived);
  assert.ok(hiddenCause.some((problem) => /disagrees with the derived cause/.test(problem)));

  // A defect recorded with NO cause hides the mechanism that makes it a defect; and a parse cause
  // claimed where the derivation found none is the mirror error.
  const noCause = ATTRIBUTION_MODULE.attributionProblems({ ...truthful, cause: "" }, derived);
  assert.ok(noCause.some((problem) => /records none/.test(problem)), `a causeless defect was accepted: ${JSON.stringify(noCause)}`);
  const modelError = ATTRIBUTION_MODULE.deriveRefusalAttribution({ reason: 'answer-unlabelled-member: member "gap-ac006-determinism-session-evidence" claims label "gap:goal-ac-evidence-carrier" but the frozen row carries ["gap"]', frozenRows: FROZEN_ROWS });
  const inventedCause = ATTRIBUTION_MODULE.attributionProblems({ verdict: "model-error", assertion: modelError.assertion, claimHolds: false, cause: "a separator the codec does not parse" }, modelError);
  assert.ok(inventedCause.some((problem) => /blames a parse\/separator cause/.test(problem)), `an invented parse cause was accepted: ${JSON.stringify(inventedCause)}`);

  assert.ok(ATTRIBUTION_MODULE.attributionProblems(null, derived).some((problem) => /records no refusal attribution/.test(problem)));
});

