// @test-group engine
// plugin/test/domain-history-execution-binding.test.mjs — the WITNESS for
// task gap-domain-history-production-execution-binding (GOAL-932 / AC-1103's execution binding).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// Two independently reproduced integration defects shared one boundary: the runtime PERSISTED a
// declared plan/identity, but the actual configured producer or the actual expanded request was never
// bound to it. Every clause below has an arm that can be FALSE:
//
//   1a PRODUCER-CARRIER      the shard cache's model axis is resolved from the WORKSPACE'S OWN
//                            carrier through the host that will make the call (⛔ never a shared
//                            `model:unstated`): reproducible for one configuration, re-keyed by a
//                            changed model AND by a changed launcher, and NAMED when nothing resolves;
//   1b UNCHANGED-REUSES      the REAL CLI reuses an unchanged configuration's three shards (0 new
//                            invocations) and spends three NEW invocations after the profile's model
//                            changes — with the corpus/plan/codec axes proven unchanged;
//   1c UNRESOLVED-NO-SLOT    an unresolved producer is marked non-cacheable and writes NO shard, so
//                            two unresolved runs can never read each other's answers;
//   1d PRODUCER-DRIFT        a configuration that changed BETWEEN acceptance and execution is refused
//                            by name before any caller exists;
//   1e ANSWER-FROM-OTHER     a host answer that reports another launcher is a NAMED failure, and its
//                            bytes are never stored under the accepted identity;
//   2a ENVELOPE-LOW          the recorded counterexample: a request that fits the plan's null-answer
//                            arithmetic but NOT the accepted window refuses by name BEFORE the caller
//                            is invoked — unit bytes/usage kept, no artifact, no pointer move;
//   2b ENVELOPE-HIGH         the positive control (context raised to the measured need) publishes;
//   3a LEGACY-READ           a manifest written before these readings existed still reads and is not
//                            back-filled;
//   3b NO-SECRETS            a marker in the profile/settings never reaches a run/shard/report;
//   4a/4b/4c CRITERION       `scripts/analysis/domain-history-execution-binding.mjs --check` exits 0,
//                            each injected control turns its OWN arm red, and the two pre-existing
//                            domain criteria still exit 0.
//
// Run: bash scripts/test.sh plugin/test/domain-history-execution-binding.test.mjs
//      (⛔ no test spawns a real model or a build; every launcher is an exclusive generated offline
//      node script whose argv is verified before the run, and every workspace is an isolated mkdtemp)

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
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-execution-binding.mjs");
const FIXTURE_PATH = path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-task-replay.json");
const BIN = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const PLUGIN_ROOT = path.join(REPO_ROOT, "plugin");
const HOST_SCRIPT = path.join(PLUGIN_ROOT, "scripts", "report-model-host.ts");
const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", HOST_SCRIPT];
const SECRET_MARKER = "sk-witness-secret-MARKER-7a1c";

const EB = await import(mod("packages/quay/src/report/analyzer-execution-binding.ts"));
const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const SC = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const SF = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));

const DOMAIN_KIND = "domain-history";
const FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
const ESTIMATE = (text) => Math.ceil(String(text ?? "").length / 4);
const NOW = () => new Date("2026-12-30T00:00:00.000Z");

// ── an isolated PRODUCTION-SHAPED workspace ─────────────────────────────────────────────────────
//
// The profile carrier is the run's ONLY statement about which producer exists, and the launcher is a
// generated offline node script that answers the shard id it is asked for from the recorded fixture
// and LOGS the argv it was started with. 「which launcher/model really ran」 is therefore a reading
// taken from the process, ⛔ not from the config the run was prepared under.
function makeWorkspace(tag, { model = "offline-fixture", launcherTag = "a", declareRole = true, secret = false } = {}) {
  const root = makeTmpDir(`quay-eb-${tag}-`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  const callLog = path.join(root, `launcher-${launcherTag}-calls.jsonl`);
  const launcher = path.join(root, `offline-launcher-${launcherTag}.mjs`);
  fs.writeFileSync(
    launcher,
    [
      `#!${process.execPath}`,
      'import fs from "node:fs";',
      'const prompt = fs.readFileSync(0, "utf8");',
      `const fixture = JSON.parse(fs.readFileSync(${JSON.stringify(FIXTURE_PATH)}, "utf8"));`,
      'const id = /"shardId"\\s*:\\s*"([^"]+)"/.exec(prompt)?.[1];',
      "const row = id === fixture.replies.synthesis.shardId ? fixture.replies.synthesis : fixture.replies.units.find((unit) => unit.shardId === id);",
      'if (!row) { process.stderr.write(`offline launcher: no recorded reply for ${JSON.stringify(id)}\\n`); process.exit(9); }',
      `fs.appendFileSync(${JSON.stringify(callLog)}, JSON.stringify({ shardId: id, argv: process.argv.slice(2) }) + "\\n");`,
      'process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: row.raw, num_turns: 1, modelUsage: { "offline-fixture": { input_tokens: 7, output_tokens: 9 } }, usage: { input_tokens: 7, output_tokens: 9 } }) + "\\n");',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.chmodSync(launcher, 0o755);
  const profiles = (m, l) =>
    [
      "# generated by the execution-binding witness — the ONLY producer a run of this workspace may launch",
      ...(secret ? [`# ${SECRET_MARKER}`] : []),
      "version: 1",
      "profiles:",
      "  llm-default:",
      `    launcher: ${l}`,
      `    model: ${m}`,
      "    bare: false",
      "    auth: key",
      "roles:",
      ...(declareRole ? ["  report-synthesizer:", "    profile: llm-default", "    name: q4-eb-witness-synthesizer"] : ["  another-role:", "    profile: llm-default", "    name: q4-eb-witness-other"]),
      "",
    ].join("\n");
  const profilesFile = path.join(root, ".quay", "profiles.yml");
  fs.writeFileSync(profilesFile, profiles(model, launcher), "utf8");
  fs.writeFileSync(path.join(root, ".claude", "launch.settings.json"), JSON.stringify({ env: secret ? { SECRET_TOKEN: SECRET_MARKER } : {} }), "utf8");
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, ""].join("\n"),
    "utf8",
  );
  const tasks = FIXTURE.corpus.tasks.map((task) => ({ id: task.id, title: task.title, status: task.status, labels: task.labels, depends_on: task.dependsOn, goal_ac: task.goalAc, body: task.body }));
  for (const task of tasks) {
    fs.writeFileSync(path.join(root, "tasks", `${task.id}.md`), `---\nid: ${JSON.stringify(task.id)}\ntitle: ${JSON.stringify(task.title)}\nstatus: ${JSON.stringify(task.status)}\nlabels: ${JSON.stringify(task.labels)}\ndepends_on: ${JSON.stringify(task.depends_on)}\n---\n${task.body}`, "utf8");
  }
  return { root, launcher, callLog, profilesFile, model, tasks, profiles };
}

/** Every workspace comes from the shared helper: a resolvable writable tmp root (⛔ not a hardcoded
 *  `/tmp`), and one file-level cleanup — a leaked tree is a suite defect, not a per-test courtesy. */
const tempRoot = (tag, options) => makeWorkspace(tag, options);

function freezeBound(ws) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root,
    provider: "native",
    tasks: ws.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: NOW,
  });
  assert.equal(frozen.ok, true, `the Q2 freeze refused: ${JSON.stringify(frozen)}`);
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: ws.root, now: NOW }));
  assert.equal(bound.ok, true, `the Q2 plan did not bind: ${JSON.stringify(bound)}`);
  return bound.snapshot;
}

function acceptedPlan(snapshot, budget = { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 }) {
  const source = S.domainSnapshotFrozenSource(snapshot);
  const generator = A.resolveAnalyzerAdapter(S.defaultAnalyzerAdapters(), DOMAIN_KIND, source);
  assert.equal(generator.ok, true, `the default registry refused the generator: ${JSON.stringify(generator)}`);
  const input = generator.value.buildFrozenInput(source);
  assert.equal(input.ok, true, JSON.stringify(input));
  const planned = generator.value.plan(input.value, budget);
  assert.equal(planned.ok, true, `the accepted plan did not build: ${JSON.stringify(planned)}`);
  return { plan: planned.value, input: input.value };
}

function namespace(ws) {
  return {
    servedModel: "offline-fixture",
    promptSchema: SC.EXTRACTION_PROMPT_SCHEMA,
    extractionContract: SC.EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: SC.CANONICALIZATION_VERSION,
    scope: SF.workspaceScopeFor(ws.root),
  };
}

function writeHandoff(ws, snapshot, plan) {
  const file = path.join(ws.root, "approved.json");
  fs.writeFileSync(file, JSON.stringify({ snapshot, plan }), "utf8");
  return file;
}

function launcherCalls(ws) {
  if (!fs.existsSync(ws.callLog)) return [];
  return fs.readFileSync(ws.callLog, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

function shardFiles(ws) {
  const dir = path.join(ws.root, ".quay", "reports", "analyzers", DOMAIN_KIND, "shards");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith(".json")).map((name) => ({ file: path.join(dir, name), record: JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) }));
}

function runCli(ws, handoff) {
  // ⛔ WHICH run this call produced — by DIRECTORY DELTA, not by name order (two runs inside one
  // second sort arbitrarily, and reading the 「last」 one then reads the PREVIOUS run's manifest).
  const before = new Set(fs.existsSync(path.join(ws.root, ".quay", "reports", "runs")) ? fs.readdirSync(path.join(ws.root, ".quay", "reports", "runs")) : []);
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", BIN, "report", "run", "--kind", DOMAIN_KIND, "--domain-handoff", handoff, "--model", ws.model, "--root", ws.root, "--json"],
    { cwd: ws.root, encoding: "utf8", timeout: 180_000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, QUAY_PLUGIN_ROOT: PLUGIN_ROOT, QUAY_REPORT_ANALYZER_REPLAY: "", QUAY_NATIVE_TASKS_DIR: path.join(ws.root, "tasks") } },
  );
  const runsDir = path.join(ws.root, ".quay", "reports", "runs");
  const dirs = fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : [];
  const created = dirs.filter((name) => !before.has(name));
  const runId = created.length === 1 ? created[0] : null;
  const manifest = runId ? JSON.parse(fs.readFileSync(path.join(runsDir, runId, "run.json"), "utf8")) : null;
  const pointerFile = path.join(ws.root, ".quay", "reports", "analyzers", DOMAIN_KIND, "latest.json");
  return {
    exit: r.status,
    stderr: String(r.stderr ?? ""),
    runReadError: created.length === 1 ? null : `expected exactly one new run directory, found ${created.length}`,
    runId,
    manifest,
    artifactOnDisk: runId !== null && fs.existsSync(path.join(runsDir, runId, "analyzer-report.json")),
    pointer: fs.existsSync(pointerFile) ? JSON.parse(fs.readFileSync(pointerFile, "utf8")) : null,
  };
}

/** Prepare a MODEL-transport domain run through the SHIPPING runtime (the factory + the real host
 *  probe), the way the CLI does — the module-level arms below drive the same path. */
function prepareModelRun(ws, snapshot, plan, extra = {}) {
  return S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: namespace(ws),
    analyzerKind: DOMAIN_KIND,
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    hostArgv: HOST_ARGV,
    domainHandoff: { snapshot, plan, protection: S.domainSnapshotProtection(snapshot) },
    ...extra,
  });
}

function registryOf(adapter) {
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, adapter);
  assert.equal(registered.ok, true, `the adapter did not register: ${JSON.stringify(registered)}`);
  return registry;
}

const producerOf = (manifest) => manifest?.analyzer?.modelBinding;

// ══ 1a. PRODUCER-CARRIER ════════════════════════════════════════════════════════════════════

test("1a the model axis is the producer the workspace's carrier resolves, ⛔ never a shared unknown", () => {
  const ws = tempRoot("carrier", { model: "offline-fixture" });
  const probe = { root: ws.root, role: "report-synthesizer", hostArgv: HOST_ARGV };
  const first = EB.probeModelBinding(probe);
  const again = EB.probeModelBinding(probe);
  assert.equal(first.state, "bound", EB.describeModelBinding(first));
  assert.equal(first.launcher, ws.launcher, "the resolved launcher IS the carrier's launcher");
  assert.equal(first.model, "offline-fixture");
  assert.equal(EB.analyzerModelIdentity(first), EB.analyzerModelIdentity(again), "one configuration, one identity");
  assert.match(EB.analyzerModelIdentity(first), /^model:report-synthesizer:[0-9a-f]{16}$/);
  assert.notEqual(EB.analyzerModelIdentity(first), "model:unstated", "⛔ the shared unknown is gone");
  // The digest is over the argv the host says it WOULD spawn — re-derivable, ⛔ not a declared string.
  const argv = spawnSync(HOST_ARGV[0], [...HOST_ARGV.slice(1), "--binding-only", "--root", ws.root, "--role", "report-synthesizer"], { encoding: "utf8", timeout: 60_000, input: "" });
  const document = JSON.parse(String(argv.stdout).trim().split("\n").pop());
  assert.equal(document.answerMode, "binding");
  assert.equal(document.argv[0], ws.launcher, "the host would spawn the generated offline launcher, ⛔ nothing else");
  assert.equal(first.digest, EB.modelBindingDigest("report-synthesizer", document.argv), "the binding digest re-derives from the resolved argv");

  // A changed MODEL and a changed LAUNCHER each re-key the identity; the role does not.
  const changedModel = EB.probeModelBinding({ root: tempRoot("carrier-model", { model: "offline-fixture-b" }).root, role: "report-synthesizer", hostArgv: HOST_ARGV });
  const changedLauncher = EB.probeModelBinding({ root: tempRoot("carrier-launcher", { launcherTag: "b" }).root, role: "report-synthesizer", hostArgv: HOST_ARGV });
  assert.equal(changedModel.state, "bound");
  assert.equal(changedLauncher.state, "bound");
  const identities = new Set([EB.analyzerModelIdentity(first), EB.analyzerModelIdentity(changedModel), EB.analyzerModelIdentity(changedLauncher)]);
  assert.equal(identities.size, 3, `three different producers must have three identities, got ${JSON.stringify([...identities])}`);

  // An UNRESOLVED carrier is a NAMED reading, not an empty identity.
  const undeclared = EB.probeModelBinding({ root: tempRoot("carrier-none", { declareRole: false }).root, role: "report-synthesizer", hostArgv: HOST_ARGV });
  assert.equal(undeclared.state, "unresolved");
  assert.match(String(undeclared.reason), /ROLE_UNDECLARED/, "the reading names WHY nothing resolved");
  assert.match(EB.analyzerModelIdentity(undeclared), /^model:unresolved:/);
  assert.equal(EB.bindingIsCacheable(undeclared), false);

  // THE ONE HOME of the fallback literal: the adapter's own unresolved identity IS the binding
  // module's — pinned here so the two cannot drift apart.
  assert.equal(TA.TASK_MODEL_IDENTITY_UNRESOLVED, EB.analyzerModelIdentity(null));
});

// ══ 1b. UNCHANGED-REUSES (the REAL CLI) ═════════════════════════════════════════════════════

test("1b the production CLI reuses an unchanged producer's shards and spends new invocations after the model changes", () => {
  const ws = tempRoot("cli", { model: "offline-fixture" });
  const snapshot = freezeBound(ws);
  const { plan } = acceptedPlan(snapshot);
  const handoff = writeHandoff(ws, snapshot, plan);

  const first = runCli(ws, handoff);
  assert.equal(first.runReadError, null, String(first.runReadError));
  assert.equal(first.exit, 0, `the first production run failed: ${first.manifest?.error ?? first.stderr.slice(-400)}`);
  assert.equal(first.manifest.phase, "succeeded");
  assert.equal(launcherCalls(ws).length, 3, "three shards went through the offline launcher");
  const firstIdentity = producerOf(first.manifest).identity;
  assert.equal(firstIdentity, first.manifest.analyzer.cacheIdentity.model, "the binding addresses the cache identity's model axis");
  assert.equal(first.manifest.analyzer.cacheability.cacheable, true);

  const unchanged = runCli(ws, handoff);
  assert.equal(unchanged.exit, 0, unchanged.manifest?.error);
  assert.equal(launcherCalls(ws).length, 3, "an UNCHANGED configuration launched NOTHING new");
  assert.equal(unchanged.manifest.analyzer.shards.reused, 3);
  assert.equal(unchanged.manifest.analyzer.shards.invocations, 0);
  assert.equal(unchanged.manifest.analyzer.cacheIdentity.model, firstIdentity, "the identity is reproducible across runs");

  // The producer changes in the CARRIER the run itself reads (⛔ not a patched adapter).
  fs.writeFileSync(ws.profilesFile, fs.readFileSync(ws.profilesFile, "utf8").replace("    model: offline-fixture\n", "    model: offline-fixture-b\n"), "utf8");
  const changed = runCli(ws, handoff);
  assert.equal(changed.exit, 0, changed.manifest?.error);
  assert.equal(launcherCalls(ws).length, 6, "the changed producer's three shards were asked AGAIN");
  assert.equal(changed.manifest.analyzer.shards.reused, 0, "a changed producer may not reuse the previous one's answers");
  assert.equal(changed.manifest.analyzer.shards.invocations, 3);
  assert.notEqual(changed.manifest.analyzer.cacheIdentity.model, firstIdentity, "a changed producer gets a NEW identity");

  // WHAT DID NOT CHANGE: the corpus, the accepted plan and every other cache axis.
  for (const field of ["snapshotId"]) assert.equal(changed.manifest[field], first.manifest[field], `${field} changed`);
  for (const field of ["inputHash", "planFingerprint"]) assert.equal(changed.manifest.analyzer.frozenInput[field] ?? changed.manifest.analyzer.plan[field], first.manifest.analyzer.frozenInput[field] ?? first.manifest.analyzer.plan[field], `${field} changed`);
  for (const field of ["kind", "schema", "codecVersion", "promptVersion", "planFingerprint"]) {
    assert.equal(changed.manifest.analyzer.cacheIdentity[field], first.manifest.analyzer.cacheIdentity[field], `cache axis ${field} changed — the re-key did not come from the producer axis alone`);
  }

  // The nine shards on disk are one per (producer, shard), each carrying the identity it was
  // written under — read FROM DISK.
  const files = shardFiles(ws);
  assert.equal(files.length, 6, `expected 6 stored shards (2 producers × 3), found ${files.length}`);
  const byIdentity = new Map();
  for (const { record } of files) {
    byIdentity.set(record.identity.model, (byIdentity.get(record.identity.model) ?? 0) + 1);
    assert.equal(typeof record.rawText, "string");
    assert.ok(record.rawText.length > 0, "the raw reply bytes survive");
  }
  assert.equal(byIdentity.size, 2, `the shards carry ${byIdentity.size} identities, not 2: ${JSON.stringify([...byIdentity])}`);
  assert.ok(byIdentity.has(firstIdentity) && byIdentity.has(changed.manifest.analyzer.cacheIdentity.model));

  // The launcher REALLY ran with the declared model — the argv is the process's own reading.
  const argvModels = new Set(launcherCalls(ws).map((call) => call.argv[call.argv.indexOf("--model") + 1]));
  assert.deepEqual([...argvModels].sort(), ["offline-fixture", "offline-fixture-b"]);
  assert.equal(runCli(ws, handoff).manifest.analyzer.shards.reused, 3, "the changed configuration is itself reusable once unchanged");
});

// ══ 1c. UNRESOLVED-NO-SLOT ══════════════════════════════════════════════════════════════════

test("1c an unresolved producer is non-cacheable and writes no shard", async () => {
  const ws = tempRoot("unresolved", { declareRole: false });
  const snapshot = freezeBound(ws);
  const { plan } = acceptedPlan(snapshot);
  const prepared = prepareModelRun(ws, snapshot, plan);
  const queued = RM.readRun(ws.root, prepared.runId).run;
  assert.match(String(queued.analyzer.cacheIdentity.model), /^model:unresolved:/);
  assert.equal(queued.analyzer.cacheability.cacheable, false, "an unresolved producer may not use the cache");
  assert.match(String(queued.analyzer.cacheability.reason), /launcher-unavailable/);

  // The run still EXECUTES (its caller answers) but nothing is stored in the slot every unresolved
  // producer would share.
  const replies = new Map([...FIXTURE.replies.units.map((unit) => [unit.shardId, unit.raw]), [FIXTURE.replies.synthesis.shardId, FIXTURE.replies.synthesis.raw]]);
  const call = async (request) => ({ text: replies.get(request.shardId) ?? null, attempts: 1, invocations: 0, reused: false, servedModel: null, terminal: "ok" });
  const adapter = TA.createTaskDomainAnalyzer({ snapshot, transport: "model", call });
  assert.equal(adapter.ok, true, JSON.stringify(adapter));
  const executed = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registryOf(adapter.value), hostArgv: HOST_ARGV });
  assert.equal(executed.run.phase, "succeeded", executed.error);
  assert.equal(executed.run.analyzer.shards.reused, 0);
  assert.equal(shardFiles(ws).length, 0, "an unresolved producer wrote a shard into the shared slot");
});

// ══ 1d. PRODUCER-DRIFT ══════════════════════════════════════════════════════════════════════

test("1d a producer that changed between acceptance and execution is refused by name", async () => {
  const ws = tempRoot("drift", { model: "offline-fixture" });
  const snapshot = freezeBound(ws);
  const { plan } = acceptedPlan(snapshot);
  const prepared = prepareModelRun(ws, snapshot, plan);
  const accepted = producerOf(RM.readRun(ws.root, prepared.runId).run);
  assert.equal(accepted.model, "offline-fixture");

  fs.writeFileSync(ws.profilesFile, fs.readFileSync(ws.profilesFile, "utf8").replace("    model: offline-fixture\n", "    model: offline-fixture-b\n"), "utf8");
  const adapter = TA.createTaskDomainAnalyzer({ snapshot, transport: "model" });
  const executed = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registryOf(adapter.value), hostArgv: HOST_ARGV });
  assert.equal(executed.run.phase, "failed");
  assert.match(String(executed.error), /^producer-drift:/, `the drift was not refused by name: ${executed.error}`);
  assert.match(String(executed.error), /offline-fixture-b/, "the refusal names the producer that WOULD have run");
  assert.equal(executed.run.analyzer.refusal?.code, "producer-drift");
  assert.equal(shardFiles(ws).length, 0, "no answer was stored under the accepted identity");
});

// ══ 1e. ANSWER-FROM-OTHER ═══════════════════════════════════════════════════════════════════

test("1e an answer from a producer the run was not accepted under is a NAMED failure, never a stored answer", async () => {
  const ws = tempRoot("other-producer", { model: "offline-fixture" });
  const snapshot = freezeBound(ws);
  const { plan } = acceptedPlan(snapshot);
  const prepared = prepareModelRun(ws, snapshot, plan);
  const replies = new Map([...FIXTURE.replies.units.map((unit) => [unit.shardId, unit.raw]), [FIXTURE.replies.synthesis.shardId, FIXTURE.replies.synthesis.raw]]);
  // A HOST whose answer says it ran ANOTHER launcher: the bytes exist, but they belong to a producer
  // this run was not accepted under.
  const spawn = async (argv, options) => {
    const shardId = /"shardId"\s*:\s*"([^"]+)"/.exec(String(options.stdinData ?? ""))?.[1] ?? null;
    const doc = {
      schema: "quay-report-model-call/v1",
      ok: true,
      callId: argv[argv.indexOf("--call-id") + 1],
      kind: argv[argv.indexOf("--kind") + 1],
      answerMode: "raw",
      level: 0,
      claims: [],
      rawAnswer: replies.get(shardId) ?? null,
      servedModel: "offline-fixture",
      declaredModel: "offline-fixture",
      launcher: "/somewhere/else/another-launcher",
      usage: { actualTokens: 16, inputTokens: 7, outputTokens: 9, source: "launcher" },
      turns: 1,
      stopReason: null,
      terminal: "ok",
      reason: null,
      argv,
      promptChars: 0,
      promptViaStdin: true,
      wallMs: 1,
      stdoutBytes: 0,
      stderrTail: null,
    };
    return { status: 0, stdout: JSON.stringify(doc) + "\n", stderr: "", error: null };
  };
  const adapter = TA.createTaskDomainAnalyzer({ snapshot, transport: "model" });
  const executed = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registryOf(adapter.value), hostArgv: HOST_ARGV, spawn });
  assert.equal(executed.run.phase, "failed");
  assert.match(String(executed.error), /PRODUCER_DRIFT/, `the wrong producer's answer was not refused: ${executed.error}`);
  assert.equal(shardFiles(ws).length, 0, "another producer's bytes were stored under the accepted identity");
  assert.equal(executed.run.analyzer.publication, null, "a refused run published nothing");
});

// ══ 2a / 2b. THE LATE-BOUND REQUEST ═════════════════════════════════════════════════════════

test("2a the counterexample boundary: the expanded request refuses by name, its positive control publishes", () => {
  const replyEstimates = [...FIXTURE.replies.units.map((unit) => unit.raw), FIXTURE.replies.synthesis.raw].map(ESTIMATE);
  const perShardOutput = Math.max(...replyEstimates);
  const outputReserveTokens = perShardOutput * replyEstimates.length;
  const lowBudget = { contextTokens: outputReserveTokens, outputReserveTokens, callOverheadTokens: 900, unitOverheadTokens: 0 };

  const lowWs = tempRoot("envelope-low", {});
  const lowSnapshot = freezeBound(lowWs);
  const low = acceptedPlan(lowSnapshot, lowBudget);
  const lowRun = runCli(lowWs, writeHandoff(lowWs, lowSnapshot, low.plan));

  assert.equal(lowRun.manifest.phase, "failed", "an over-envelope request must not publish");
  const error = String(lowRun.manifest.error);
  assert.match(error, /^request-envelope-exceeded:/, `the refusal is not NAMED: ${error}`);
  const numbers = /input estimate (\d+) \+ output reservation (\d+)[\s\S]*?but the ACCEPTED budget allows (\d+)/.exec(error);
  assert.ok(numbers, `the refusal does not carry the actual request's numbers: ${error.slice(0, 300)}`);
  const input = Number(numbers[1]);
  const reservation = Number(numbers[2]);
  const context = Number(numbers[3]);
  assert.ok(input + reservation > context, "the refused request really does exceed the accepted window");
  assert.equal(context, lowBudget.contextTokens, "the refusal reads the ACCEPTED window, not a default");

  // The plan-time arithmetic DID fit — which is exactly why the old check could not catch this.
  const globalPlan = lowRun.manifest.analyzer.plan.shards.find((shard) => shard.shardId === FIXTURE.replies.synthesis.shardId);
  assert.ok(globalPlan, "the accepted plan carries the global shard");
  assert.ok(globalPlan.estimatedInputTokens + globalPlan.estimatedOutputTokens <= lowBudget.contextTokens, "the plan-time (null-answer) estimate must fit for this to be the recorded counterexample");
  assert.ok(input > globalPlan.estimatedInputTokens, "the ACTUAL request is larger than the plan-time template");

  // ⛔ The producer was reached for the two unit shards only; the global request never left.
  const launched = launcherCalls(lowWs).map((call) => call.shardId);
  assert.deepEqual(launched.sort(), FIXTURE.replies.units.map((unit) => unit.shardId).sort(), "only the unit shards reached the producer");
  assert.equal(launched.includes(FIXTURE.replies.synthesis.shardId), false, "the over-envelope global request reached the producer");

  // The completed work is PRESERVED: bytes, ledger usage, shards; nothing is published or pointed at.
  const kept = shardFiles(lowWs);
  assert.equal(kept.length, 2, `the two unit shards must survive the refusal (found ${kept.length})`);
  for (const { record } of kept) assert.ok(record.rawText.length > 0, `shard ${record.shardId} lost its raw bytes`);
  const ledger = lowRun.manifest.modelCalls ?? [];
  assert.equal(ledger.length, 2);
  assert.ok(ledger.every((record) => record.status === "ok"), `the unit calls stay completed: ${JSON.stringify(ledger.map((record) => record.status))}`);
  assert.ok(lowRun.manifest.usage.actual > 0, `the known usage survives: ${JSON.stringify(lowRun.manifest.usage)}`);
  assert.equal(lowRun.artifactOnDisk, false, "no artifact may be written for a refused run");
  assert.equal(lowRun.pointer, null, "the kind-isolated pointer must not move");
  assert.equal(lowRun.manifest.analyzer.latest, null);
  // ⛔ Not a truncation: the accepted plan is still the plan (no silent re-plan), and the shard that
  // did not fit is refused rather than asked with a shorter prompt.
  assert.equal(lowRun.manifest.analyzer.plan.fingerprint, low.plan.fingerprint, "the accepted plan was silently re-planned under refusal");
  for (const shard of lowRun.manifest.analyzer.plan.shards) assert.ok(shard.estimatedOutputTokens > 0, "a shard lost its output reservation");

  // THE POSITIVE CONTROL: only the accepted context moves, to the measured need.
  const highWs = tempRoot("envelope-high", {});
  const highSnapshot = freezeBound(highWs);
  // ⛔ By the ACCEPTED RESERVE, not by the refused plan's own reservation: that reservation is
  // `min(reserve, window − prompt)` and therefore GROWS with the window it is being sized against.
  const high = acceptedPlan(highSnapshot, { ...lowBudget, contextTokens: Math.max(lowBudget.contextTokens, input + outputReserveTokens) });
  const highRun = runCli(highWs, writeHandoff(highWs, highSnapshot, high.plan));
  assert.equal(highRun.exit, 0, highRun.manifest?.error ?? highRun.stderr.slice(-400));
  assert.equal(highRun.manifest.phase, "succeeded");
  assert.equal(highRun.artifactOnDisk, true, "the positive control publishes its artifact");
  assert.equal(highRun.manifest.analyzer.latest.moved, true, "the positive control moves the kind-isolated pointer");
  assert.equal(launcherCalls(highWs).length, 3);
});

// ══ 3a. LEGACY-READ ═════════════════════════════════════════════════════════════════════════

test("3a a manifest written before these readings existed still reads, and nothing is back-filled", () => {
  const ws = tempRoot("legacy", {});
  const snapshot = freezeBound(ws);
  const { plan } = acceptedPlan(snapshot);
  const run = runCli(ws, writeHandoff(ws, snapshot, plan));
  assert.equal(run.exit, 0, run.manifest?.error ?? run.stderr.slice(-300));
  const file = path.join(ws.root, ".quay", "reports", "runs", run.runId, "run.json");
  const legacy = JSON.parse(fs.readFileSync(file, "utf8"));
  delete legacy.analyzer.modelBinding;
  delete legacy.analyzer.cacheability;
  fs.writeFileSync(file, JSON.stringify(legacy, null, 2), "utf8");

  const read = RM.readRun(ws.root, run.runId);
  assert.equal(read.state, "ok", `a legacy manifest must still read: ${read.reason}`);
  assert.equal("modelBinding" in read.run.analyzer, false, "the absent binding was fabricated on read");
  assert.equal("cacheability" in read.run.analyzer, false, "the absent cacheability was fabricated on read");
  // Its artifact and its shards are still readable under their own contract.
  const artifact = RRS.readAnalyzerArtifact(ws.root, run.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", JSON.stringify(artifact.reason ?? null));
  assert.equal(shardFiles(ws).length, 3);
});

// ══ 3b. NO-SECRETS ═════════════════════════════════════════════════════════════════════════

test("3b no profile/settings secret reaches a run, shard or report carrier", () => {
  const ws = tempRoot("secrets", { secret: true });
  const snapshot = freezeBound(ws);
  const { plan } = acceptedPlan(snapshot);
  const run = runCli(ws, writeHandoff(ws, snapshot, plan));
  assert.equal(run.exit, 0, run.manifest?.error ?? run.stderr.slice(-300));
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
  const carriers = walk(path.join(ws.root, ".quay", "reports"));
  assert.ok(carriers.length > 0, "the run produced no carrier to inspect");
  const leaked = carriers.filter((file) => fs.readFileSync(file, "utf8").includes(SECRET_MARKER));
  assert.deepEqual(leaked, [], `the secret marker reached ${leaked.length} carrier(s)`);
  // And the binding that IS persisted names the producer honestly, without the argv or the settings.
  const binding = producerOf(run.manifest);
  assert.equal(binding.launcher, ws.launcher);
  assert.equal(binding.model, "offline-fixture");
  assert.equal(JSON.stringify(binding).includes("launch.settings.json"), false, "the binding persists the settings PATH or its body");
});

// ══ 4a / 4b / 4c. THE CRITERION ════════════════════════════════════════════════════════════

function runChecker(args = []) {
  const r = spawnSync(process.execPath, ["--no-warnings", CHECKER, "--check", "--json", ...args], { encoding: "utf8", timeout: 900_000, maxBuffer: 8 * 1024 * 1024, cwd: REPO_ROOT });
  let report = null;
  try {
    report = JSON.parse(String(r.stdout ?? "").trim());
  } catch {
    report = null;
  }
  return { status: r.status, report, stderr: String(r.stderr ?? "") };
}

test("4a the executable criterion exits 0 with every arm passing", () => {
  const run = runChecker();
  assert.ok(run.report, `the criterion printed no report: ${run.stderr.slice(-600)}`);
  const failing = run.report.arms.filter((arm) => arm.state !== "pass").map((arm) => `${arm.arm}: ${arm.detail}`);
  assert.deepEqual(failing, [], `the criterion did not pass: ${failing.join(" | ")}`);
  assert.equal(run.status, 0);
  for (const arm of ["IMPORT", "BINDING-RESOLVE", "PRODUCTION-RUNS", "PERSISTED-CARRIER", "UNKNOWN-PRODUCER", "LEGACY-READ", "SECRETS", "ENVELOPE-LOW", "ENVELOPE-HIGH", "CONTROL-FORGED-BINDING", "CONTROL-CONSTANT-IDENTITY", "CONTROL-SIBLINGS"]) {
    assert.ok(run.report.arms.some((entry) => entry.arm === arm), `the criterion carries no ${arm} arm`);
  }
});

test("4b each injected control failure turns its OWN arm red", () => {
  const cases = [
    ["forged-binding", "CONTROL-FORGED-BINDING"],
    ["constant-identity", "CONTROL-CONSTANT-IDENTITY"],
    ["over-envelope", "ENVELOPE-LOW"],
  ];
  for (const [injection, expectedArm] of cases) {
    const injected = runChecker(["--inject-control-failure", injection]);
    assert.ok(injected.report, `the ${injection} injection printed no report: ${injected.stderr.slice(-400)}`);
    assert.equal(injected.status, 1, `injecting ${injection} must turn the criterion red`);
    const failing = injected.report.arms.filter((arm) => arm.state === "fail").map((arm) => arm.arm);
    const detail = injected.report.arms.filter((arm) => arm.state === "fail").map((arm) => `${arm.arm}: ${arm.detail}`);
    assert.deepEqual(failing, [expectedArm], `injecting ${injection} broke ${JSON.stringify(failing)} — ${detail.join(" | ")}`);
  }
});

test("4c the pre-existing domain criteria still exit 0 (a repair that reddened an old control is not a repair)", () => {
  for (const script of ["domain-history-runtime.mjs", "domain-history-task-analysis.mjs"]) {
    const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO_ROOT, "scripts", "analysis", script), "--check"], { encoding: "utf8", timeout: 900_000, maxBuffer: 8 * 1024 * 1024, cwd: REPO_ROOT });
    assert.equal(r.status, 0, `${script} exits ${r.status}: ${String(r.stderr ?? "").slice(-400)}`);
  }
});
