#!/usr/bin/env node
// scripts/analysis/domain-history-execution-binding.mjs — AC-1103's EXECUTION-BINDING criterion
// (task gap-domain-history-production-execution-binding).
//
// ── WHAT THIS ANSWERS, AND HOW ─────────────────────────────────────────────────────────────────
// 「这个 report runtime 跑一个 PRODUCTION 配置的 domain 分析时，(1) shard 缓存的 model 轴真的是
// 它实际会启动的那个 launcher/model 吗？换了模型或 launcher 还会复用上一个生产者的答案吗？
// (2) 被接受的 context 预算真的是【实际发出的那个请求】的预算吗 —— 还是只量了计划时那个
// 没有答案正文的模板？」」
//
// Every arm IMPORTS the shipping modules and RUNS them; ⛔ nothing is asserted from prose, from a
// source-token grep, or from a declared marker:
//
//   IMPORT              the shipping modules import and discriminate (a deleted/renamed producer
//                       binding is a NAMED fail, not a skip);
//   BINDING-RESOLVE     the producer binding is taken from the workspace's OWN carrier through the
//                       host that will make the calls: it is REPRODUCIBLE (two probes agree) and
//                       SENSITIVE (a changed model alias OR a changed launcher changes the digest,
//                       while the role stays); a carrier that does not declare the role resolves
//                       NOTHING, by name;
//   PRODUCTION-RUNS     the REAL CLI (`report run --kind domain-history --domain-handoff …`) runs
//                       four times over ONE approved artifact and ONE accepted plan, with an
//                       exclusive generated offline launcher: first (3 invocations), unchanged
//                       (3 REUSED, 0 invocations), changed model (3 invocations, NEW identity),
//                       changed launcher (3 invocations, NEW identity). The corpus/plan/cache axes
//                       that did NOT change are compared to prove the re-key came from the producer
//                       axis alone;
//   PERSISTED-CARRIER   the manifest's binding re-derives from the launcher's OWN recorded argv, its
//                       identity IS the cache identity's model axis, and every stored shard's
//                       identity carries it — read FROM DISK, ⛔ not from the objects the run kept;
//   UNKNOWN-PRODUCER    a carrier that declares no `report-synthesizer` role resolves to the NAMED
//                       unresolved reading and the run is marked NON-CACHEABLE: with an injected
//                       caller it still executes, but writes NO shard — so two unresolved runs can
//                       never share a slot;
//   LEGACY-READ         a manifest written BEFORE these readings existed still reads (state ok) and
//                       is NOT back-filled (absences stay absences);
//   SECRETS             a marker planted in the profile and in the launcher settings never appears
//                       under `.quay/reports` (the binding persists the argv DIGEST, not the argv);
//   ENVELOPE-LOW        the recorded counterexample: an accepted budget that FITS the plan's
//                       null-answer estimate but NOT the late-bound request refuses BY NAME before
//                       the caller is invoked — the unit replies, their bytes and their usage stay,
//                       no artifact, no pointer move;
//   ENVELOPE-HIGH       the positive control (context raised to the measured actual need) succeeds,
//                       publishes, and every actual request fits;
//   CONTROL-FORGED-BINDING      a manifest edited so the binding and the cache identity disagree is
//                       refused by name (`model-binding-inconsistent`) instead of reusing the slot;
//   CONTROL-CONSTANT-IDENTITY   two DIFFERENT producers do NOT share one identity (the defect was
//                       every producer reading `model:unstated`);
//   CONTROL-SIBLINGS    the two pre-existing criteria (`domain-history-runtime`, `-task-analysis`)
//                       still exit 0 — a repair that turned an old control red is not a repair.
//
// ── EXIT CODES ─────────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED.
//   2 = usage error.
//   3 = NOT-EVALUATED — an input this criterion needs is absent (no writable temp root, a module
//       that will not import, a missing fixture). Nonzero on purpose: 「读不到输入」 must never
//       aggregate to green (硬规则 3b).
//
// ── INJECTED CONTROLS (the criterion can be made to fail, on purpose) ──────────────────────────
//   --inject-control-failure forged-binding     skips the forgery ⇒ CONTROL-FORGED-BINDING red
//   --inject-control-failure constant-identity  skips the second producer ⇒ CONTROL-CONSTANT-IDENTITY red
//   --inject-control-failure over-envelope      asserts the LOW run SUCCEEDED ⇒ ENVELOPE-LOW red
// Each injection turns EXACTLY the named arm red (pinned by the node:test witness).
//
// ── WHAT IT REFUSES TO DO ──────────────────────────────────────────────────────────────────────
//  · ⛔ It never makes a real model call: every launcher is an exclusive generated offline node
//    script, and the checker VERIFIES the resolved argv points at it before the run executes.
//  · ⛔ It never writes inside the repository: every workspace is a fresh `mkdtemp` tree.
//  · ⛔ It never runs a build and never imports a dist bundle.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const FIXTURE_PATH = path.join(ROOT, "plugin", "test", "fixtures", "domain-history-task-replay.json");
const BIN = path.join(ROOT, "packages", "quay", "bin", "quay.ts");
const PLUGIN_ROOT = path.join(ROOT, "plugin");
const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", path.join(PLUGIN_ROOT, "scripts", "report-model-host.ts")];
const SECRET_MARKER = "sk-execution-binding-secret-MARKER-1d4f";

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const INJECTED = (() => {
  const at = ARGS.indexOf("--inject-control-failure");
  return at === -1 ? null : String(ARGS[at + 1] ?? "");
})();
const INJECTIONS = ["forged-binding", "constant-identity", "over-envelope"];
if (!ARGS.includes("--check")) {
  console.error("usage: node scripts/analysis/domain-history-execution-binding.mjs --check [--json] [--inject-control-failure <forged-binding|constant-identity|over-envelope>]");
  process.exit(2);
}
for (const [index, arg] of ARGS.entries()) {
  if (arg === "--check" || arg === "--json") continue;
  if (arg === "--inject-control-failure") continue;
  if (ARGS[index - 1] === "--inject-control-failure") {
    if (!INJECTIONS.includes(arg)) {
      console.error(`unknown injection ${JSON.stringify(arg)}; one of ${JSON.stringify(INJECTIONS)}`);
      process.exit(2);
    }
    continue;
  }
  console.error(`unknown argument ${JSON.stringify(arg)}`);
  process.exit(2);
}

// ── arms ────────────────────────────────────────────────────────────────────────────────────
const arms = [];
const record = (arm, state, detail, extra = {}) => arms.push({ arm, state, detail, ...extra });
const pass = (arm, detail, extra = {}) => record(arm, "pass", detail, extra);
const fail = (arm, code, detail, extra = {}) => record(arm, "fail", `${code}: ${detail}`, { code, ...extra });
const notEvaluated = (arm, code, detail) => record(arm, "not-evaluated", `${code}: ${detail}`, { code });

const created = [];
function makeTempDir(tag) {
  const base = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(base, `quay-eb-${tag}-`));
  created.push(dir);
  return dir;
}
const reading = (value) => {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
};
const estimate = (text) => Math.ceil(String(text ?? "").length / 4);
const sha256 = (text) => crypto.createHash("sha256").update(String(text), "utf8").digest("hex");

/** The checker's own vocabulary: every module it needs, or a NAMED not-evaluated. */
let MOD = null;
async function loadModules() {
  const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
  return {
    EB: await load("packages/quay/src/report/analyzer-execution-binding.ts"),
    A: await load("packages/quay/src/semantic/domain-history/analyzer.ts"),
    TA: await load("packages/quay/src/semantic/domain-history/task-analyzer.ts"),
    S: await load("packages/quay/src/report/report-service.ts"),
    SNAP: await load("packages/quay/src/semantic/domain-history/snapshot.ts"),
    SC: await load("packages/quay/src/semantic/section-contract.ts"),
    SF: await load("packages/quay/src/semantic/semantic-fingerprint.ts"),
    RM: await load("packages/quay/src/report/run-store/run-manifest.ts"),
    SHARDS: await load("packages/quay/src/report/run-store/model-shards.ts"),
    RRS: await load("packages/quay/src/report/report-run-store.ts"),
    LAYOUT: await load("packages/quay/src/report/run-store/layout.ts"),
  };
}

// ── a PRODUCTION-SHAPED workspace: its own profile carrier + an exclusive offline launcher ───
//
// Every launcher here is a generated node script that answers the shard id it is asked for from the
// recorded fixture, as a real `stream-json` result event, and LOGS the argv it was started with. So
// 「which launcher/model really ran」 is a reading taken from the process, ⛔ not from the config file
// the run was prepared under.
function buildWorkspace(tag, options = {}) {
  const { model = "offline-fixture", launcherTag = "a", declareRole = true, budget = { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 }, secret = false } = options;
  const root = makeTempDir(tag);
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
      'process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: row.raw, num_turns: 1, duration_ms: 1, total_cost_usd: 0, modelUsage: { "offline-fixture": { input_tokens: 7, output_tokens: 9 } }, usage: { input_tokens: 7, output_tokens: 9 } }) + "\\n");',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.chmodSync(launcher, 0o755);
  fs.writeFileSync(
    path.join(root, ".quay", "profiles.yml"),
    [
      "# generated by the execution-binding criterion — the ONLY producer a run of this workspace may launch",
      ...(secret ? [`# ${SECRET_MARKER}`] : []),
      "version: 1",
      "profiles:",
      "  llm-default:",
      `    launcher: ${launcher}`,
      `    model: ${model}`,
      "    bare: false",
      "    auth: key",
      "roles:",
      ...(declareRole ? ["  report-synthesizer:", "    profile: llm-default", "    name: q4-eb-synthesizer"] : ["  some-other-role:", "    profile: llm-default", "    name: q4-eb-other"]),
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(root, ".claude", "launch.settings.json"), JSON.stringify({ env: secret ? { SECRET_TOKEN: SECRET_MARKER } : {} }), "utf8");
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${path.join(ROOT, "packages", "quay-native")}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, ""].join("\n"),
    "utf8",
  );
  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
  const tasks = fixture.corpus.tasks.map((task) => ({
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
  return { root, launcher, callLog, model, tag, tasks, budget };
}

/** The producer this workspace's REAL host resolves (the criterion never parses profiles.yml). */
function resolvedProducer(workspace, role = "report-synthesizer") {
  const probe = spawnSync(HOST_ARGV[0], [...HOST_ARGV.slice(1), "--binding-only", "--root", workspace.root, "--role", role], { encoding: "utf8", timeout: 60_000, input: "", maxBuffer: 4 * 1024 * 1024 });
  const lines = String(probe.stdout ?? "").trim().split("\n");
  const doc = JSON.parse(lines[lines.length - 1] ?? "{}");
  return { doc, argv: Array.isArray(doc.argv) ? doc.argv : [] };
}

/** Freeze the corpus through the REAL authority-aware snapshot and BIND the Q2 plan. */
function freezeBound(workspace, now = () => new Date("2026-12-30T00:00:00.000Z")) {
  const { SNAP } = MOD;
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: workspace.root,
    provider: "native",
    tasks: workspace.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now,
  });
  if (!frozen.ok) throw new Error(`the Q2 freeze refused: ${JSON.stringify(frozen)}`);
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now }));
  if (!bound.ok) throw new Error(`the Q2 plan did not bind: ${JSON.stringify(bound)}`);
  return bound.snapshot;
}

/** The accepted ANALYZER plan for one approved artifact, under a budget the caller names. */
function acceptedPlan(snapshot, budget) {
  const { A, S, TA } = MOD;
  const source = S.domainSnapshotFrozenSource(snapshot);
  const generator = A.resolveAnalyzerAdapter(S.defaultAnalyzerAdapters(), "domain-history", source);
  if (!generator.ok) throw new Error(`the default registry refused the generator: ${JSON.stringify(generator)}`);
  const input = generator.value.buildFrozenInput(source);
  if (!input.ok) throw new Error(`the approved input did not freeze: ${JSON.stringify(input)}`);
  const planned = generator.value.plan(input.value, budget);
  return { planned, input: input.value };
}

function writeHandoff(workspace, snapshot, plan) {
  const file = path.join(workspace.root, "approved.json");
  fs.writeFileSync(file, JSON.stringify({ snapshot, plan }), "utf8");
  return file;
}

function launcherCalls(workspace) {
  if (!fs.existsSync(workspace.callLog)) return [];
  return fs
    .readFileSync(workspace.callLog, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/** `report run --kind domain-history --domain-handoff …` — the REAL CLI, no module shortcut. */
function runCli(workspace, handoff, extraArgs = []) {
  // ⛔ WHICH run this call produced — by DIRECTORY DELTA, not by name order. Run ids carry a
  // seconds-resolution stamp plus a random suffix, so two runs inside one second sort arbitrarily:
  // reading the lexicographic 「last」 then reads the WRONG run's manifest (measured: a changed-model
  // run was reported with the previous run's reused=3).
  const runsDirBefore = path.join(workspace.root, ".quay", "reports", "runs");
  const before = new Set(fs.existsSync(runsDirBefore) ? fs.readdirSync(runsDirBefore) : []);
  const r = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-strip-types",
      BIN,
      "report",
      "run",
      "--kind",
      "domain-history",
      "--domain-handoff",
      handoff,
      "--model",
      workspace.model,
      "--root",
      workspace.root,
      "--json",
      ...extraArgs,
    ],
    {
      cwd: workspace.root,
      encoding: "utf8",
      timeout: 180_000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, QUAY_PLUGIN_ROOT: PLUGIN_ROOT, QUAY_REPORT_ANALYZER_REPLAY: "", QUAY_NATIVE_TASKS_DIR: path.join(workspace.root, "tasks") },
    },
  );
  const runsDir = path.join(workspace.root, ".quay", "reports", "runs");
  const dirs = fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : [];
  const created = dirs.filter((name) => !before.has(name));
  const latestRunId = created.length === 1 ? created[0] : null;
  const manifest = latestRunId ? JSON.parse(fs.readFileSync(path.join(runsDir, latestRunId, "run.json"), "utf8")) : null;
  const artifactsDir = path.join(runsDir, latestRunId ?? "", "analyzer-report.json");
  const pointer = path.join(workspace.root, ".quay", "reports", "analyzers", "domain-history", "latest.json");
  return {
    exit: r.status,
    stderr: String(r.stderr ?? ""),
    // ⛔ An unreadable/missing run is its OWN reading, never 「the run was fine」.
    runReadError: created.length === 1 ? null : `expected exactly one new run directory under ${runsDir}, found ${created.length}`,
    runId: latestRunId,
    manifest,
    artifactOnDisk: latestRunId !== null && fs.existsSync(artifactsDir),
    pointer: fs.existsSync(pointer) ? JSON.parse(fs.readFileSync(pointer, "utf8")) : null,
  };
}

function shardRecords(root) {
  const dir = path.join(root, ".quay", "reports", "analyzers", "domain-history", "shards");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => ({ file: path.join(dir, name), record: JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) }));
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walkFiles(full) : [full];
  });
}

// ── ARM: IMPORT ─────────────────────────────────────────────────────────────────────────────
const importArm = () => {
  const problems = [];
  const { EB, A, S } = MOD;
  for (const [name, value] of Object.entries({
    "analyzer-execution-binding.probeModelBinding": EB.probeModelBinding,
    "analyzer-execution-binding.analyzerModelIdentity": EB.analyzerModelIdentity,
    "analyzer-execution-binding.bindingDriftProblem": EB.bindingDriftProblem,
    "analyzer.requestEnvelopeProblem": A.requestEnvelopeProblem,
    "analyzer.analyzerRequestEnvelope": A.analyzerRequestEnvelope,
    "report-service.prepareReportRun": S.prepareReportRun,
    "report-service.executeReportRun": S.executeReportRun,
  })) {
    if (typeof value !== "function") problems.push(`${name} is ${typeof value}, not a function`);
  }
  // The identity must DISCRIMINATE, ⛔ not merely exist.
  const bound = EB.modelBindingFromArgv("report-synthesizer", ["/bin/launcher-a", "--model", "m-a"]);
  const other = EB.modelBindingFromArgv("report-synthesizer", ["/bin/launcher-a", "--model", "m-b"]);
  const unresolved = EB.unresolvedModelBinding("report-synthesizer", "host-unavailable", "no host");
  if (EB.analyzerModelIdentity(bound) === EB.analyzerModelIdentity(other)) problems.push("two different producers share ONE identity");
  if (EB.analyzerModelIdentity(unresolved) === EB.analyzerModelIdentity(bound)) problems.push("an unresolved producer shares a BOUND producer's identity");
  if (EB.bindingIsCacheable(unresolved)) problems.push("an unresolved producer is treated as cacheable");
  if (problems.length > 0) return fail("IMPORT", "SURFACE", problems.join("; "), { problems });
  pass("IMPORT", `the shipping seam exposes the producer binding, the request envelope and the two runtime entries; identities discriminate (${JSON.stringify(EB.analyzerModelIdentity(bound))} vs ${JSON.stringify(EB.analyzerModelIdentity(unresolved))})`);
};

// ── ARM: BINDING-RESOLVE ────────────────────────────────────────────────────────────────────
const bindingResolveArm = () => {
  const { EB } = MOD;
  const problems = [];
  const ws = buildWorkspace("resolve-a", { model: "offline-fixture" });
  const role = { root: ws.root, role: "report-synthesizer", hostArgv: HOST_ARGV };
  const first = EB.probeModelBinding(role);
  const second = EB.probeModelBinding(role);
  if (first.state !== "bound") return fail("BINDING-RESOLVE", "NOT-BOUND", `the workspace's own carrier did not resolve a producer: ${EB.describeModelBinding(first)}`);
  if (first.launcher !== ws.launcher) return fail("BINDING-RESOLVE", "LAUNCHER-MISMATCH", `the resolved launcher is ${JSON.stringify(first.launcher)}, the carrier names ${JSON.stringify(ws.launcher)}`);
  if (first.model !== "offline-fixture") return fail("BINDING-RESOLVE", "MODEL-MISMATCH", `the resolved model is ${JSON.stringify(first.model)}`);
  if (EB.analyzerModelIdentity(first) !== EB.analyzerModelIdentity(second)) problems.push("two probes of ONE unchanged configuration disagree (not reproducible)");

  // THE RESOLVED ARGV IS THE SAFETY GATE: the criterion may only run workspaces whose producer is
  // the exclusive offline script it generated.
  const preflight = resolvedProducer(ws);
  if (preflight.argv[0] !== ws.launcher) return fail("BINDING-RESOLVE", "UNSAFE-LAUNCHER", `the host would spawn ${JSON.stringify(preflight.argv[0])}, not the generated offline launcher ${JSON.stringify(ws.launcher)} — refusing to run anything`);

  const modelChanged = buildWorkspace("resolve-b", { model: "offline-fixture-b" });
  const modelBinding = EB.probeModelBinding({ root: modelChanged.root, role: "report-synthesizer", hostArgv: HOST_ARGV });
  const launcherChanged = buildWorkspace("resolve-c", { model: "offline-fixture", launcherTag: "b" });
  const launcherBinding = EB.probeModelBinding({ root: launcherChanged.root, role: "report-synthesizer", hostArgv: HOST_ARGV });
  if (modelBinding.state !== "bound" || launcherBinding.state !== "bound") problems.push("a changed model/launcher configuration stopped resolving at all");
  if (EB.analyzerModelIdentity(modelBinding) === EB.analyzerModelIdentity(first)) problems.push("changing ONLY the profile model did not change the identity");
  if (EB.analyzerModelIdentity(launcherBinding) === EB.analyzerModelIdentity(first)) problems.push("changing ONLY the launcher did not change the identity");
  if (EB.analyzerModelIdentity(launcherBinding) === EB.analyzerModelIdentity(modelBinding)) problems.push("two different configurations share ONE identity");

  const undeclared = buildWorkspace("resolve-d", { declareRole: false });
  const unresolved = EB.probeModelBinding({ root: undeclared.root, role: "report-synthesizer", hostArgv: HOST_ARGV });
  if (unresolved.state !== "unresolved") problems.push(`a carrier that declares no report-synthesizer role resolved ${JSON.stringify(unresolved.state)} instead of the named unresolved reading`);
  if (!/ROLE_UNDECLARED/.test(String(unresolved.reason ?? ""))) problems.push(`the unresolved reading does not name the undeclared role: ${JSON.stringify(unresolved.reason)}`);
  if (EB.bindingIsCacheable(unresolved)) problems.push("an unresolved producer is cacheable");

  if (problems.length > 0) return fail("BINDING-RESOLVE", "PRODUCER-AXIS", problems.join("; "), { problems });
  pass("BINDING-RESOLVE", `producer resolved from the workspace's own carrier: ${JSON.stringify(first.launcher)} model ${JSON.stringify(first.model)} → ${EB.analyzerModelIdentity(first)}; reproducible, and a changed model (${EB.analyzerModelIdentity(modelBinding)}) / launcher (${EB.analyzerModelIdentity(launcherBinding)}) each re-key it; an undeclared role is ${JSON.stringify(EB.analyzerModelIdentity(unresolved))} (${String(unresolved.reason).slice(0, 90)}…)`, {
    identity: EB.analyzerModelIdentity(first),
    modelIdentity: EB.analyzerModelIdentity(modelBinding),
    launcherIdentity: EB.analyzerModelIdentity(launcherBinding),
  });
};

// ── ARM: PRODUCTION-RUNS + PERSISTED-CARRIER ───────────────────────────────────────────────
const productionRunsArm = () => {
  const { EB } = MOD;
  const ws = buildWorkspace("runs", { model: "offline-fixture", secret: true });
  const snapshot = freezeBound(ws);
  const { planned, input } = acceptedPlan(snapshot, { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 });
  if (!planned.ok) return fail("PRODUCTION-RUNS", "PLAN", `the accepted plan did not build: ${JSON.stringify(planned)}`);
  const handoff = writeHandoff(ws, snapshot, planned.value);

  const first = runCli(ws, handoff);
  if (first.runReadError !== null) return fail("PRODUCTION-RUNS", "RUN-READ", first.runReadError);
  if (first.exit !== 0 || first.manifest?.phase !== "succeeded") return fail("PRODUCTION-RUNS", "FIRST-RUN", `the first production run did not succeed (exit ${String(first.exit)}): ${first.manifest?.error ?? first.stderr.slice(-400)}`);
  const afterFirst = launcherCalls(ws);
  if (afterFirst.length !== 3) return fail("PRODUCTION-RUNS", "FIRST-INVOCATIONS", `the first run launched ${afterFirst.length} shard(s), not 3`);

  const unchanged = runCli(ws, handoff);
  if (unchanged.exit !== 0 || unchanged.manifest?.phase !== "succeeded") return fail("PRODUCTION-RUNS", "UNCHANGED-RUN", `the unchanged run did not succeed: ${unchanged.manifest?.error ?? unchanged.stderr.slice(-400)}`);
  const afterUnchanged = launcherCalls(ws);
  if (afterUnchanged.length !== afterFirst.length) return fail("PRODUCTION-RUNS", "UNCHANGED-NOT-REUSED", `an UNCHANGED configuration launched ${afterUnchanged.length - afterFirst.length} new shard(s) instead of reusing all 3`);
  if (unchanged.manifest?.analyzer?.shards?.reused !== 3) return fail("PRODUCTION-RUNS", "UNCHANGED-NOT-REUSED", `an unchanged configuration reports reused=${JSON.stringify(unchanged.manifest?.analyzer?.shards?.reused)}, not 3`);

  // The producer changes in the CARRIER the run itself reads (⛔ not a patched adapter).
  const profilesFile = path.join(ws.root, ".quay", "profiles.yml");
  const originalProfiles = fs.readFileSync(profilesFile, "utf8");
  fs.writeFileSync(profilesFile, originalProfiles.replace(`    model: offline-fixture\n`, `    model: offline-fixture-b\n`), "utf8");
  const modelProbe = resolvedProducer(ws);
  if (modelProbe.argv[modelProbe.argv.indexOf("--model") + 1] !== "offline-fixture-b") return fail("PRODUCTION-RUNS", "PREFLIGHT-MODEL", `the changed profile does not reach the launcher argv: ${JSON.stringify(modelProbe.argv)}`);
  const changedModel = runCli(ws, handoff);
  if (changedModel.exit !== 0 || changedModel.manifest?.phase !== "succeeded") return fail("PRODUCTION-RUNS", "CHANGED-MODEL-RUN", `the changed-model run did not succeed: ${changedModel.manifest?.error ?? changedModel.stderr.slice(-400)}`);
  const afterModel = launcherCalls(ws);
  const modelInvocations = afterModel.length - afterUnchanged.length;
  if (modelInvocations !== 3) return fail("PRODUCTION-RUNS", "CHANGED-MODEL-REUSED", `changing ONLY the profile model launched ${modelInvocations} new shard(s), not 3 — the previous producer's answers were reused`);

  const launcherB = path.join(ws.root, "offline-launcher-b.mjs");
  fs.copyFileSync(ws.launcher, launcherB);
  fs.chmodSync(launcherB, 0o755);
  const beforeLauncherChange = fs.readFileSync(profilesFile, "utf8");
  fs.writeFileSync(profilesFile, beforeLauncherChange.replace(`    launcher: ${ws.launcher}\n`, `    launcher: ${launcherB}\n`), "utf8");
  const launcherProbe = resolvedProducer(ws);
  if (launcherProbe.argv[0] !== launcherB) return fail("PRODUCTION-RUNS", "PREFLIGHT-LAUNCHER", `the changed profile does not reach the launcher argv: ${JSON.stringify(launcherProbe.argv.slice(0, 2))}`);
  const changedLauncher = runCli(ws, handoff);
  if (changedLauncher.exit !== 0 || changedLauncher.manifest?.phase !== "succeeded") return fail("PRODUCTION-RUNS", "CHANGED-LAUNCHER-RUN", `the changed-launcher run did not succeed: ${changedLauncher.manifest?.error ?? changedLauncher.stderr.slice(-400)}`);
  const afterLauncher = launcherCalls(ws);
  const launcherInvocations = afterLauncher.length - afterModel.length;
  if (launcherInvocations !== 3) return fail("PRODUCTION-RUNS", "CHANGED-LAUNCHER-REUSED", `changing ONLY the launcher launched ${launcherInvocations} new shard(s), not 3 — the previous producer's answers were reused`);

  // ── WHAT DID *NOT* CHANGE: the corpus, the accepted plan and the other cache axes ─────────
  const axesOf = (manifest) => manifest?.analyzer?.cacheIdentity ?? null;
  const corpusOf = (manifest) => ({
    snapshotId: manifest?.snapshotId,
    inputHash: manifest?.analyzer?.frozenInput?.inputHash,
    planFingerprint: manifest?.analyzer?.plan?.fingerprint,
    kind: axesOf(manifest)?.kind,
    schema: axesOf(manifest)?.schema,
    codecVersion: axesOf(manifest)?.codecVersion,
    promptVersion: axesOf(manifest)?.promptVersion,
    planCacheFingerprint: axesOf(manifest)?.planFingerprint,
  });
  const corpusProblems = [];
  for (const [label, other] of [["unchanged", unchanged], ["changed-model", changedModel], ["changed-launcher", changedLauncher]]) {
    const left = JSON.stringify(corpusOf(first.manifest));
    const right = JSON.stringify(corpusOf(other.manifest));
    if (left !== right) corpusProblems.push(`${label} changed an axis other than the producer: ${left} vs ${right}`);
  }
  const identities = [first.manifest, changedModel.manifest, changedLauncher.manifest].map((manifest) => axesOf(manifest)?.model);
  if (new Set(identities).size !== 3) corpusProblems.push(`the three producers do NOT have three distinct cache identities: ${JSON.stringify(identities)}`);
  if (identities.some((identity) => typeof identity !== "string" || identity === "model:unstated")) corpusProblems.push(`a run still carries a shared/blank model identity: ${JSON.stringify(identities)}`);

  if (corpusProblems.length > 0) return fail("PRODUCTION-RUNS", "CORPUS-AXIS", corpusProblems.join("; "), { corpusProblems });

  pass(
    "PRODUCTION-RUNS",
    `the REAL CLI ran four times over ONE approved artifact and ONE accepted plan with an exclusive offline launcher (${path.basename(ws.launcher)}): first=3 invocations, unchanged=3 REUSED/0 invocations, changed-model=3 invocations under a NEW identity, changed-launcher=3 invocations under a NEW identity; snapshot/inputHash/planFingerprint/codec/prompt axes byte-identical throughout (${JSON.stringify(identities)})`,
    { identities, launcherInvocations: [afterFirst.length, afterUnchanged.length, afterModel.length, afterLauncher.length] },
  );

  // ── ARM: PERSISTED-CARRIER (read FROM DISK) ───────────────────────────────────────────────
  const problems = [];
  const records = shardRecords(ws.root);
  const manifests = [first, unchanged, changedModel, changedLauncher].map((r) => r.manifest);
  const identitiesByManifest = manifests.map((manifest) => manifest?.analyzer?.cacheIdentity?.model);
  // The digest re-derives from the launcher's OWN recorded argv (the process, not the config).
  const calls = launcherCalls(ws);
  const argvOfLauncherA = calls[0]?.argv ?? [];
  const bindingA = manifests[0]?.analyzer?.modelBinding;
  const recomputedDigest = EB.modelBindingDigest("report-synthesizer", [ws.launcher, ...argvOfLauncherA]);
  if (bindingA?.digest !== recomputedDigest) problems.push(`the persisted binding digest ${JSON.stringify(bindingA?.digest)} does not re-derive from the launcher's recorded argv (${JSON.stringify(recomputedDigest)})`);
  if (bindingA?.launcher !== ws.launcher) problems.push(`the persisted binding names launcher ${JSON.stringify(bindingA?.launcher)}`);
  for (const [index, manifest] of manifests.entries()) {
    const binding = manifest?.analyzer?.modelBinding;
    if (!binding || binding.identity !== identitiesByManifest[index]) problems.push(`run ${String(index)}: the binding identity and the cache identity's model axis disagree (${JSON.stringify(binding?.identity)} vs ${JSON.stringify(identitiesByManifest[index])})`);
    if (manifest?.analyzer?.cacheability?.cacheable !== true) problems.push(`run ${String(index)}: a BOUND producer was not cacheable (${JSON.stringify(manifest?.analyzer?.cacheability)})`);
  }
  // EVERY stored shard carries the identity it was written under, and re-reads as a hit for it.
  if (records.length !== 3 * 3) problems.push(`expected 9 distinct stored shards (3 producers × 3 shards), found ${records.length}`);
  for (const { record } of records) {
    if (!record.identity || typeof record.identity.model !== "string") {
      problems.push(`shard ${JSON.stringify(record.shardId)} carries no model axis`);
      continue;
    }
    if (!identitiesByManifest.includes(record.identity.model)) problems.push(`shard ${JSON.stringify(record.shardId)} was written under ${JSON.stringify(record.identity.model)}, which no run of this workspace accepted`);
    if (typeof record.rawText !== "string" || record.rawText === "") problems.push(`shard ${JSON.stringify(record.shardId)} lost its raw reply bytes`);
  }
  const { SHARDS } = MOD;
  const sample = records[0]?.record;
  if (sample) {
    const reread = SHARDS.readAnalyzerShard(ws.root, sample.identity, sample.key);
    if (reread.state !== "ok") problems.push(`a stored shard does not re-read under its own identity: ${reread.state} ${reread.reason ?? ""}`);
  }
  if (problems.length > 0) return fail("PERSISTED-CARRIER", "DISK-READBACK", problems.join("; "), { problems });
  pass("PERSISTED-CARRIER", `${records.length} shard(s) on disk each carry one of the ${new Set(records.map((r) => r.record.identity.model)).size} accepted producer identities and re-read under their own key; the persisted digest re-derives from the launcher's RECORDED argv (${String(recomputedDigest).slice(0, 16)}…), so the carrier addresses the process that really ran`);
};

// ── ARM: UNKNOWN-PRODUCER ──────────────────────────────────────────────────────────────────
const unknownProducerArm = async () => {
  const { S, TA, RM } = MOD;
  const ws = buildWorkspace("unknown", { declareRole: false });
  const snapshot = freezeBound(ws);
  const { planned } = acceptedPlan(snapshot, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  if (!planned.ok) return fail("UNKNOWN-PRODUCER", "PLAN", JSON.stringify(planned));
  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
  const replies = new Map([...fixture.replies.units.map((unit) => [unit.shardId, unit.raw]), [fixture.replies.synthesis.shardId, fixture.replies.synthesis.raw]]);
  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: { servedModel: "offline-fixture", promptSchema: MOD.SC.EXTRACTION_PROMPT_SCHEMA, extractionContract: MOD.SC.EXTRACTION_CONTRACT_VERSION, canonicalizationVersion: MOD.SC.CANONICALIZATION_VERSION, scope: MOD.SF.workspaceScopeFor(ws.root) },
    analyzerKind: "domain-history",
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 1, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    hostArgv: HOST_ARGV,
    domainHandoff: { snapshot, plan: planned.value, protection: S.domainSnapshotProtection(snapshot) },
  });
  const queueManifest = RM.readRun(ws.root, prepared.runId).run;
  const problems = [];
  if (queueManifest.analyzer.cacheability?.cacheable !== false) problems.push(`a run with NO resolvable producer is cacheable (${JSON.stringify(queueManifest.analyzer.cacheability)})`);
  if (!/^model:unresolved:/.test(String(queueManifest.analyzer.cacheIdentity?.model))) problems.push(`its model axis is ${JSON.stringify(queueManifest.analyzer.cacheIdentity?.model)}, not the NAMED unresolved reading`);
  const inputs = TA.createTaskDomainAnalyzer({ snapshot, transport: "model" }).value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  // An ANALYZER-PORT caller (the adapter's own seam), so what is measured is the runtime's treatment
  // of an unresolved producer — ⛔ not the claims-shaped `ExecuteRunOptions.call` adapter.
  const requests = [];
  const call = async (request) => {
    requests.push(request.shardId);
    const text = replies.get(request.shardId);
    return { text: typeof text === "string" ? text : null, attempts: 1, invocations: 0, reused: false, servedModel: null, terminal: "ok" };
  };
  const adapter = TA.createTaskDomainAnalyzer({ snapshot, transport: "model", call });
  const registry = MOD.A.createAnalyzerAdapterRegistry();
  MOD.A.registerAnalyzerAdapter(registry, adapter.value);
  const executed = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registry, hostArgv: HOST_ARGV });
  if (executed.run.phase !== "succeeded") problems.push(`the injected-caller run did not complete: ${executed.error}`);
  const shards = shardRecords(ws.root);
  if (shards.length !== 0) problems.push(`an UNRESOLVED producer wrote ${shards.length} shard(s) into the shared slot`);
  if (requests.length !== 3) problems.push(`the injected caller answered ${requests.length} shard(s), not 3`);
  if (executed.run.analyzer.shards.reused !== 0) problems.push("an unresolved producer REUSED shards");
  if (problems.length > 0) return fail("UNKNOWN-PRODUCER", "SHARED-SLOT", problems.join("; "), { problems });
  pass("UNKNOWN-PRODUCER", `a carrier that declares no report-synthesizer role yields ${JSON.stringify(queueManifest.analyzer.cacheIdentity.model)} with cacheable=false: the run still executes through its caller (${requests.length} shards) but writes NO shard, so two unresolved producers can never share a slot (${JSON.stringify(inputs.ok ? inputs.value.inputHash.slice(0, 12) : null)}…)`);
};

// ── ARM: LEGACY-READ ──────────────────────────────────────────────────────────────────────
const legacyReadArm = () => {
  const { RM } = MOD;
  const ws = buildWorkspace("legacy", {});
  const snapshot = freezeBound(ws);
  const { planned } = acceptedPlan(snapshot, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  const handoff = writeHandoff(ws, snapshot, planned.value);
  const run = runCli(ws, handoff);
  if (run.exit !== 0 || run.manifest?.phase !== "succeeded") return fail("LEGACY-READ", "SOURCE-RUN", `the source run did not succeed: ${run.manifest?.error ?? run.stderr.slice(-300)}`);
  const file = path.join(ws.root, ".quay", "reports", "runs", run.runId, "run.json");
  const legacy = JSON.parse(fs.readFileSync(file, "utf8"));
  delete legacy.analyzer.modelBinding;
  delete legacy.analyzer.cacheability;
  fs.writeFileSync(file, JSON.stringify(legacy, null, 2), "utf8");
  const read = RM.readRun(ws.root, run.runId);
  const problems = [];
  if (read.state !== "ok") problems.push(`a manifest without the new readings reads ${read.state}: ${read.reason}`);
  if (read.run?.analyzer && "modelBinding" in read.run.analyzer) problems.push("the absent modelBinding was BACK-FILLED on read");
  if (read.run?.analyzer && "cacheability" in read.run.analyzer) problems.push("the absent cacheability was BACK-FILLED on read");
  if (problems.length > 0) return fail("LEGACY-READ", "BACKFILL", problems.join("; "), { problems });
  pass("LEGACY-READ", "a manifest written before these readings existed still reads (state ok) and its absences stay absences — ⛔ nothing is back-filled into 「this old run was verified」");
};

// ── ARM: SECRETS ──────────────────────────────────────────────────────────────────────────
const secretsArm = () => {
  const ws = buildWorkspace("secrets", { secret: true });
  const snapshot = freezeBound(ws);
  const { planned } = acceptedPlan(snapshot, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  const handoff = writeHandoff(ws, snapshot, planned.value);
  const run = runCli(ws, handoff);
  if (run.exit !== 0 || run.manifest?.phase !== "succeeded") return fail("SECRETS", "SOURCE-RUN", `the run did not succeed: ${run.manifest?.error ?? run.stderr.slice(-300)}`);
  const leaked = walkFiles(path.join(ws.root, ".quay", "reports")).filter((file) => fs.readFileSync(file, "utf8").includes(SECRET_MARKER));
  if (leaked.length > 0) return fail("SECRETS", "LEAK", `the profile/settings marker appears in ${leaked.length} carrier(s): ${leaked.map((file) => path.relative(ws.root, file)).join(", ")}`);
  const binding = run.manifest?.analyzer?.modelBinding;
  pass("SECRETS", `a marker planted in the profile (auth + a comment) and in launch.settings.json appears in NO run/shard/report carrier; the binding persists launcher ${JSON.stringify(binding?.launcher)} + model ${JSON.stringify(binding?.model)} + a digest (${String(binding?.digest).slice(0, 12)}…), ⛔ never the argv or the settings body`);
};

// ── ARMS: ENVELOPE (the late-bound request) ────────────────────────────────────────────────
//
// The boundary is DERIVED from the ordinary fixture, ⛔ not a performance target: the output
// reservation is three times the largest recorded reply's estimate, and the low context window is
// that same reservation (so the plan's own null-answer arithmetic fits, while the real request does
// not). The positive control raises ONLY `contextTokens` to the measured actual need.
const envelopeArm = () => {
  const { A } = MOD;
  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
  const replyEstimates = [...fixture.replies.units.map((unit) => unit.raw), fixture.replies.synthesis.raw].map((raw) => estimate(raw));
  const perShardOutput = Math.max(...replyEstimates);
  const outputReserveTokens = perShardOutput * replyEstimates.length;
  const lowBudget = { contextTokens: outputReserveTokens, outputReserveTokens, callOverheadTokens: 900, unitOverheadTokens: 0 };

  const lowWs = buildWorkspace("envelope-low", { model: "offline-fixture" });
  const lowSnapshot = freezeBound(lowWs);
  const lowPlan = acceptedPlan(lowSnapshot, lowBudget);
  if (!lowPlan.planned.ok) return fail("ENVELOPE-LOW", "BOUNDARY", `the derived low boundary no longer builds a plan (${JSON.stringify(lowPlan.planned)}) — the fixture boundary must be re-derived explicitly before calling this repaired`);
  const lowHandoff = writeHandoff(lowWs, lowSnapshot, lowPlan.planned.value);
  const low = runCli(lowWs, lowHandoff);
  const lowCalls = launcherCalls(lowWs);

  if (INJECTED === "over-envelope") {
    // The INJECTED control: this arm's measurement is DISABLED, so it must go RED. A criterion whose
    // arms cannot fail is not a measurement.
    return fail("ENVELOPE-LOW", "CONTROL-INJECTED", `the envelope measurement was disabled; the run actually reported ${JSON.stringify(low.manifest?.error ?? `${String(low.manifest?.phase)} (no error)`).slice(0, 200)} (a criterion that cannot fail is not a measurement)`);
  }

  const problems = [];
  const error = String(low.manifest?.error ?? "");
  if (low.manifest?.phase !== "failed") problems.push(`a request that exceeds the accepted context did not fail the run (phase ${JSON.stringify(low.manifest?.phase)})`);
  if (!/^request-envelope-exceeded:/.test(error)) problems.push(`the refusal is not NAMED request-envelope-exceeded: ${JSON.stringify(error.slice(0, 240))}`);
  const named = /input estimate (\d+) \+ output reservation (\d+)[\s\S]*?but the ACCEPTED budget allows (\d+)/.exec(error);
  if (!named) {
    problems.push("the refusal does not carry the actual request's numbers");
  }
  // ⛔ NUMBER(), not the regex's strings: `"8973" + "3812"` is a concatenation, and a boundary that
  // is compared as text is not a boundary.
  const actualInput = named === null ? null : Number(named[1]);
  const actualReservation = named === null ? null : Number(named[2]);
  const refusedContext = named === null ? null : Number(named[3]);
  if (named !== null && !(actualInput + actualReservation > refusedContext)) problems.push(`the refusal's own numbers fit (${actualInput}+${actualReservation} <= ${refusedContext})`);
  if (low.artifactOnDisk) problems.push("an artifact was written for a refused run");
  if (low.pointer !== null) problems.push(`the kind-isolated pointer names ${JSON.stringify(low.pointer)} after a refusal`);
  // ⛔ The reduce shard never reached the producer: only the two unit shards were launched.
  const launchedShards = lowCalls.map((call) => call.shardId);
  if (launchedShards.length !== 2) problems.push(`the producer was launched ${launchedShards.length} time(s) for an over-envelope run (expected the 2 unit shards only): ${JSON.stringify(launchedShards)}`);
  if (launchedShards.includes(fixture.replies.synthesis.shardId)) problems.push("the over-envelope GLOBAL request reached the producer");
  // The completed units keep their evidence: bytes on disk + ledger usage.
  const lowShards = shardRecords(lowWs.root);
  if (lowShards.length !== 2) problems.push(`the refused run kept ${lowShards.length} unit shard(s) on disk, not 2`);
  for (const { record } of lowShards) {
    if (typeof record.rawText !== "string" || record.rawText === "") problems.push(`unit shard ${JSON.stringify(record.shardId)} lost its raw bytes on refusal`);
  }
  const ledger = Array.isArray(low.manifest?.modelCalls) ? low.manifest.modelCalls : [];
  if (ledger.length !== 2 || ledger.some((record) => record.status !== "ok")) problems.push(`the refused run's ledger reads ${JSON.stringify(ledger.map((record) => record.status))}, not two completed unit calls`);
  if (!(typeof low.manifest?.usage?.actual === "number" && low.manifest.usage.actual > 0)) problems.push(`the refused run lost its known usage (${JSON.stringify(low.manifest?.usage)})`);
  // THE EARLIER TEMPLATE REALLY DID FIT: the accepted plan's own global estimate + reservation is
  // inside the accepted window, which is exactly why the plan-time check could not catch this.
  const planShards = low.manifest?.analyzer?.plan?.shards ?? [];
  const globalPlan = planShards.find((shard) => shard.shardId === fixture.replies.synthesis.shardId);
  if (!globalPlan) {
    problems.push("the accepted plan carries no global shard");
  } else if (globalPlan.estimatedInputTokens + globalPlan.estimatedOutputTokens > lowBudget.contextTokens) {
    problems.push(`the plan-time estimate for the global shard already exceeded the window (${globalPlan.estimatedInputTokens}+${globalPlan.estimatedOutputTokens} > ${lowBudget.contextTokens}) — the boundary is not the recorded counterexample`);
  }

  if (problems.length > 0) return fail("ENVELOPE-LOW", "PREFLIGHT", problems.join("; "), { problems, error: error.slice(0, 400) });

  // ── THE POSITIVE CONTROL: only `contextTokens` moves, to the measured actual need ─────────
  // ⛔ The positive control grows the window by the ACCEPTED RESERVE, ⛔ not by the reservation the
  // refused plan happened to use: the per-shard reservation is `min(reserve, window − that shard's
  // prompt)`, so it GROWS when the window grows — sizing the new window from the OLD reservation
  // would make the reservation chase it and never fit (measured: 7,681 → 11,436 against a window
  // raised to 17,029, so the control refused at 20,784).
  const actualNeed = named === null ? null : actualInput + outputReserveTokens;
  const highWs = buildWorkspace("envelope-high", { model: "offline-fixture" });
  const highSnapshot = freezeBound(highWs);
  const highPlan = acceptedPlan(highSnapshot, { ...lowBudget, contextTokens: Math.max(lowBudget.contextTokens, actualNeed) });
  if (!highPlan.planned.ok) return fail("ENVELOPE-HIGH", "PLAN", `the within-window control did not plan: ${JSON.stringify(highPlan.planned)}`);
  const highHandoff = writeHandoff(highWs, highSnapshot, highPlan.planned.value);
  const high = runCli(highWs, highHandoff);
  const highProblems = [];
  if (high.exit !== 0 || high.manifest?.phase !== "succeeded") highProblems.push(`the within-window control did not succeed: ${high.manifest?.error ?? high.stderr.slice(-300)}`);
  if (!high.artifactOnDisk) highProblems.push("the within-window control published no artifact");
  if (high.manifest?.analyzer?.latest?.moved !== true) highProblems.push(`the within-window control did not move the kind-isolated pointer (${JSON.stringify(high.manifest?.analyzer?.latest)})`);
  const highCalls = launcherCalls(highWs).length;
  if (highCalls !== 3) highProblems.push(`the within-window control launched ${highCalls} shard(s), not 3`);
  if (highProblems.length > 0) return fail("ENVELOPE-HIGH", "POSITIVE-CONTROL", highProblems.join("; "), { highProblems });

  pass(
    "ENVELOPE-LOW",
    `the ACTUAL expanded request for ${JSON.stringify(fixture.replies.synthesis.shardId)} needed ${actualInput}+${actualReservation}=${actualInput + actualReservation} token(s) inside an accepted ${refusedContext} (the plan's own null-answer estimate was ${globalPlan.estimatedInputTokens}+${globalPlan.estimatedOutputTokens}=${globalPlan.estimatedInputTokens + globalPlan.estimatedOutputTokens}, so it PASSED the plan-time check) — refused BY NAME before the producer was invoked (2 unit launches only), unit bytes + ledger usage + ${lowShards.length} shard(s) preserved, no artifact, no pointer move`,
    { lowBudget, actualNeed, refusals: error.slice(0, 240) },
  );
  pass("ENVELOPE-HIGH", `raising ONLY contextTokens to the measured need (${actualNeed}) succeeds: 3 shards launched, artifact published, kind-isolated pointer moved`);
};

// ── ARM: CONTROL-FORGED-BINDING ───────────────────────────────────────────────────────────
const forgedBindingArm = async () => {
  const { S, RM, TA, A } = MOD;
  const ws = buildWorkspace("forged", { model: "offline-fixture" });
  const snapshot = freezeBound(ws);
  const { planned } = acceptedPlan(snapshot, { contextTokens: 120_000, outputReserveTokens: 16_000 });
  const prepared = S.prepareReportRun({
    root: ws.root,
    tasks: ws.tasks,
    provider: "native",
    namespace: { servedModel: "offline-fixture", promptSchema: MOD.SC.EXTRACTION_PROMPT_SCHEMA, extractionContract: MOD.SC.EXTRACTION_CONTRACT_VERSION, canonicalizationVersion: MOD.SC.CANONICALIZATION_VERSION, scope: MOD.SF.workspaceScopeFor(ws.root) },
    analyzerKind: "domain-history",
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 1, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    hostArgv: HOST_ARGV,
    domainHandoff: { snapshot, plan: planned.value, protection: S.domainSnapshotProtection(snapshot) },
  });
  if (INJECTED === "forged-binding") {
    return fail("CONTROL-FORGED-BINDING", "CONTROL-INJECTED", "the forged-binding control was skipped, so this arm cannot have observed a refusal (a criterion that cannot fail is not a measurement)");
  }
  const file = path.join(ws.root, ".quay", "reports", "runs", prepared.runId, "run.json");
  const forged = JSON.parse(fs.readFileSync(file, "utf8"));
  forged.analyzer.cacheIdentity.model = "model:report-synthesizer:0000000000000000";
  fs.writeFileSync(file, JSON.stringify(forged, null, 2), "utf8");
  const adapter = TA.createTaskDomainAnalyzer({ snapshot, transport: "model" });
  const registry = A.createAnalyzerAdapterRegistry();
  A.registerAnalyzerAdapter(registry, adapter.value);
  const executed = await S.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registry, hostArgv: HOST_ARGV });
  const problems = [];
  if (executed.run.phase !== "failed") problems.push(`a forged cache identity still ran (phase ${JSON.stringify(executed.run.phase)})`);
  if (!/^model-binding-inconsistent:/.test(String(executed.error ?? ""))) problems.push(`the refusal is not NAMED model-binding-inconsistent: ${JSON.stringify(String(executed.error ?? "").slice(0, 200))}`);
  if (shardRecords(ws.root).length !== 0) problems.push(`${shardRecords(ws.root).length} shard(s) were written under a forged identity`);
  if (problems.length > 0) return fail("CONTROL-FORGED-BINDING", "FORGERY-ACCEPTED", problems.join("; "), { problems });
  pass("CONTROL-FORGED-BINDING", `a manifest edited so the binding addresses one producer and the cache identity another is refused by name (${String(executed.error).slice(0, 120)}…); no shard is written`);
};

// ── ARM: CONTROL-CONSTANT-IDENTITY ────────────────────────────────────────────────────────
const constantIdentityArm = () => {
  const { EB } = MOD;
  if (INJECTED === "constant-identity") {
    return fail("CONTROL-CONSTANT-IDENTITY", "CONTROL-INJECTED", "the second producer's binding was skipped, so the two configurations were never compared (a criterion that cannot fail is not a measurement)");
  }
  const a = EB.probeModelBinding({ root: buildWorkspace("const-a", { model: "offline-fixture" }).root, role: "report-synthesizer", hostArgv: HOST_ARGV });
  const b = EB.probeModelBinding({ root: buildWorkspace("const-b", { model: "offline-fixture-b" }).root, role: "report-synthesizer", hostArgv: HOST_ARGV });
  const problems = [];
  if (a.state !== "bound" || b.state !== "bound") problems.push(`a configuration did not resolve: ${a.state}/${b.state}`);
  if (EB.analyzerModelIdentity(a) === EB.analyzerModelIdentity(b)) problems.push(`two different producers share ONE identity (${JSON.stringify(EB.analyzerModelIdentity(a))}) — the 「everyone is equal」 defect`);
  if (/^model:(unstated|unknown|null)$/.test(String(EB.analyzerModelIdentity(a)))) problems.push(`the identity is a shared literal: ${JSON.stringify(EB.analyzerModelIdentity(a))}`);
  if (problems.length > 0) return fail("CONTROL-CONSTANT-IDENTITY", "SHARED-IDENTITY", problems.join("; "), { problems });
  pass("CONTROL-CONSTANT-IDENTITY", `two carriers that differ ONLY in model resolve to ${JSON.stringify(EB.analyzerModelIdentity(a))} and ${JSON.stringify(EB.analyzerModelIdentity(b))} — distinct, reproducible, ⛔ no shared literal identity`);
};

// ── ARM: CONTROL-SIBLINGS ─────────────────────────────────────────────────────────────────
const siblingsArm = () => {
  const problems = [];
  const detail = [];
  for (const script of ["domain-history-runtime.mjs", "domain-history-task-analysis.mjs"]) {
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "analysis", script), "--check"], { encoding: "utf8", timeout: 600_000, maxBuffer: 8 * 1024 * 1024, cwd: ROOT });
    const tail = String(r.stdout ?? "").trim().split("\n").slice(-1)[0] ?? "";
    detail.push(`${script}: exit ${String(r.status)} — ${tail.slice(0, 120)}`);
    if (r.status !== 0) problems.push(`${script} exits ${String(r.status)}: ${String(r.stderr ?? "").slice(-300) || tail}`);
  }
  if (problems.length > 0) return fail("CONTROL-SIBLINGS", "REGRESSION", problems.join("; "), { problems });
  pass("CONTROL-SIBLINGS", `the two pre-existing domain criteria still exit 0 with their own controls: ${detail.join("; ")}`);
};

// ── main ──────────────────────────────────────────────────────────────────────────────────
async function main() {
  if (!fs.existsSync(FIXTURE_PATH)) {
    notEvaluated("IMPORT", "FIXTURE-ABSENT", `the recorded-reply fixture ${FIXTURE_PATH} is absent`);
  } else {
    try {
      MOD = await loadModules();
    } catch (e) {
      notEvaluated("IMPORT", "MODULES-UNREADABLE", `the shipping modules did not import: ${(e && e.message) || String(e)}`);
      MOD = null;
    }
  }
  if (MOD !== null) {
    try {
      importArm();
      bindingResolveArm();
      productionRunsArm();
      await unknownProducerArm();
      legacyReadArm();
      secretsArm();
      envelopeArm();
      await forgedBindingArm();
      constantIdentityArm();
      siblingsArm();
    } catch (e) {
      for (const arm of ["IMPORT", "BINDING-RESOLVE", "PRODUCTION-RUNS", "PERSISTED-CARRIER", "UNKNOWN-PRODUCER", "LEGACY-READ", "SECRETS", "ENVELOPE-LOW", "ENVELOPE-HIGH", "CONTROL-FORGED-BINDING", "CONTROL-CONSTANT-IDENTITY", "CONTROL-SIBLINGS"]) {
        if (!arms.some((entry) => entry.arm === arm)) fail(arm, "THREW", `the arm did not complete: ${(e && e.stack) || String(e)}`);
      }
    }
  }
  for (const dir of created) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // a leaked temp tree is not a criterion failure
    }
  }
  const passed = arms.filter((arm) => arm.state === "pass");
  const failed = arms.filter((arm) => arm.state === "fail");
  const skipped = arms.filter((arm) => arm.state === "not-evaluated");
  const report = { verdict: failed.length > 0 ? "fail" : skipped.length > 0 ? "not-evaluated" : "pass", passed: passed.length, failed: failed.length, notEvaluated: skipped.length, injected: INJECTED, arms };
  if (WANT_JSON) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else {
    for (const arm of arms) process.stdout.write(`${arm.state === "pass" ? "PASS" : arm.state === "fail" ? "FAIL" : "NOT-EVAL"}  ${arm.arm.padEnd(28)} ${arm.detail}\n`);
    process.stdout.write(`\ndomain-history execution binding: ${passed.length} pass · ${failed.length} fail · ${skipped.length} not-evaluated (exit ${failed.length > 0 ? 1 : skipped.length > 0 ? 3 : 0})${INJECTED ? ` [injected: ${INJECTED}]` : ""}\n`);
  }
  process.exitCode = failed.length > 0 ? 1 : skipped.length > 0 ? 3 : 0;
}

await main();
