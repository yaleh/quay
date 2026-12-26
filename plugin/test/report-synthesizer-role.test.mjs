// @test-group engine
// report-synthesizer-role.test.mjs — GOAL-923 S2 / task gap-report-synthesizer-role.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 ROLE        — a report map/reduce call resolves to the `report-synthesizer` role (inheriting
//                    `llm-default`), and the hardened argv is `-n quay-report-synthesizer`,
//                    `--model <the profile's own model>`, `--tools ""`, `--max-turns 2`, prompt on
//                    stdin. ⛔ `task-worker` appears nowhere in it, and the CLI's own synthesis
//                    plan names the new role.
//   A2 MANIFEST    — a real model run (fake host answers, ⛔ no model call) writes `job`, `role` and
//                    `declaredModel` on EVERY attempt of the run manifest — map AND reduce — and a
//                    resumed run's reused attempts carry them too.
//   A3 FAIL-CLOSED (plan)    — a `source:"model"` plan whose role was lost FAILS the run by name
//                    (`ROLE_UNDECLARED`, naming the job and the role) with ZERO model calls and NO
//                    report — ⛔ never a silent fall back to a shared `worker-default` profile.
//   A4 FAIL-CLOSED (carrier) — deleting the role from the workspace's `.quay/profiles.yml` makes the
//                    host refuse by name (`ROLE_UNDECLARED` + the launcher's own `role not found`)
//                    BEFORE any launcher is spawned.
//   A5 CONTROL     — the A4 fixture is not the reason A4 fails: putting the role back into the SAME
//                    file makes the call resolve and record the profile's declared model (硬规则 2:
//                    a zero reading must be shown to be able to be non-zero).
//
// Zero real model calls: A2/A3 inject the adapter's spawn primitive, A4/A5 inject the host's runner,
// and A1 only CONSTRUCTS an argv.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

// `resolvePluginRoot()` deliberately resolves a LINKED WORKTREE to the MAIN checkout's `plugin/`
// (kernel path resolution), so pin the kernel root to THIS checkout — the same `QUAY_PLUGIN_ROOT`
// seam the sibling report tests and the installed/hosted environments use.
if (!process.env.QUAY_PLUGIN_ROOT) process.env.QUAY_PLUGIN_ROOT = path.join(REPO_ROOT, "plugin");

const host = await import(mod("plugin/scripts/report-model-host.ts"));
const { runReportModelHost, buildReportModelArgv, REPORT_MODEL_CALL_SCHEMA, REPORT_MODEL_ROLE: HOST_ROLE } = host;
const { launchArgv } = await import(mod("plugin/scripts/driver-runtime.ts"));
const adapter = await import(mod("packages/quay/src/report/report-model-call.ts"));
const { REPORT_MODEL_ROLE } = adapter;
const { REPORT_SYNTHESIZER_ROLE, REPORT_MAP_REDUCE_JOB } = await import(mod("packages/quay/src/core/profile-roles.ts"));
const { parseSynthesisFlags } = await import(mod("packages/quay/src/cli/report.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { readReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { readLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { buildTaskSemanticKeys, workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { createSemanticStore } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
/** Every fixture dir is registered in ONE carrier and removed in ONE `after()` hook (the
 *  tmp-leak-pairing shape). */
const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

const FIXTURE_MODEL = "fixture-model-9";

/** A minimal, VALID profiles.yml. `withSynthesizer` is a parameter so one fixture can be the
 *  positive arm and the next the negative one (the role deleted) — the ONLY difference between
 *  them (A4/A5). */
function profilesYaml({ withSynthesizer }) {
  const lines = [
    "version: 1",
    "profiles:",
    "  worker-default:",
    "    launcher: claude",
    "    model: null",
    "    bare: false",
    "    auth: key",
    "  llm-default:",
    "    launcher: claude",
    `    model: ${FIXTURE_MODEL}`,
    "    bare: false",
    "    auth: key",
    "roles:",
    "  task-worker:",
    "    profile: worker-default",
    "    name: quay-task-worker",
  ];
  if (withSynthesizer) {
    lines.push("  report-synthesizer:", "    profile: llm-default", "    name: quay-report-synthesizer");
  }
  return lines.join("\n") + "\n";
}

/** A temp workspace carrying its OWN profiles.yml + launch settings — the two files the real
 *  `launchArgv` reads. */
function makeProfilesWorkspace(prefix, { withSynthesizer }) {
  const root = tmp(prefix);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "profiles.yml"), profilesYaml({ withSynthesizer }), "utf8");
  // `pickSettingsFile` fails closed when neither settings file exists; keeping it present makes a
  // failure attributable to the ROLE alone.
  fs.writeFileSync(path.join(root, ".claude", "launch.settings.json"), JSON.stringify({ env: {} }), "utf8");
  return root;
}

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const task = (id, body) => ({ id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body });
const CONTRACT_BODY = bodyOf([
  ["Contract", long("contract")],
  ["Acceptance Criteria", `- [ ] ${long("ac")}`],
  ["Definition of Done", long("dod")],
]);
const FINDING_BODY = bodyOf([
  ["Finding", long("finding")],
  ["AC", `- [ ] ${long("finding ac")}`],
  ["DoD", long("finding dod")],
]);

/** A report workspace whose extraction cache already covers every canonical section. */
function reportWorkspace(tasks) {
  const root = tmp("rep-synth-ws-");
  const ns = { servedModel: "v4.1flash", promptSchema: EXTRACTION_PROMPT_SCHEMA, extractionContract: EXTRACTION_CONTRACT_VERSION, canonicalizationVersion: CANONICALIZATION_VERSION };
  const store = createSemanticStore({ root, scope: workspaceScopeFor(root) });
  for (const t of tasks) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: workspaceScopeFor(root),
      task: t,
      servedModel: ns.servedModel,
      canonicalizationVersion: ns.canonicalizationVersion,
      extractionContract: ns.extractionContract,
      promptSchema: ns.promptSchema,
    });
    for (const { section, fingerprint } of keys.sections) {
      store.writeObject({
        fingerprint: fingerprint.key,
        workspaceScope: workspaceScopeFor(root),
        taskId: keys.taskId,
        shape: keys.shape,
        slot: section.slot,
        occurrence: section.occurrence,
        sourceHash: section.sourceHash,
        canonicalizationVersion: ns.canonicalizationVersion,
        extractionContract: ns.extractionContract,
        promptSchema: ns.promptSchema,
        servedModel: ns.servedModel,
        extractedAt: "2026-12-16T00:00:00.000Z",
        payload: { summary: `summary ${keys.taskId} ${section.slot}`, claims: [`claim ${keys.taskId} ${section.slot}`], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" },
      });
    }
  }
  store.rebuildIndex();
  return { root, ns };
}

/** A spawn answering the host protocol for every shard: map cites unit ids, reduce cites claim ids,
 *  both re-derived from the prompt the adapter really sent. ⛔ No process, no model. */
function replaySpawn({ declaredModel = FIXTURE_MODEL } = {}) {
  const seen = [];
  const spawn = async (argv, opts) => {
    const callId = argv[argv.indexOf("--call-id") + 1];
    const kind = argv[argv.indexOf("--kind") + 1];
    const role = argv[argv.indexOf("--role") + 1];
    const prompt = String(opts?.stdinData ?? "");
    seen.push({ callId, kind, role, prompt, argv });
    const ids = [...prompt.matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1]);
    const claims = ids.map((id, i) => (kind === "map" ? { text: `model claim ${i} of ${callId}`, unitId: id } : { text: `model merge ${i} of ${callId}`, claimId: id }));
    const answer = {
      schema: REPORT_MODEL_CALL_SCHEMA, ok: true, callId, kind, level: kind === "map" ? 0 : 1,
      claims, servedModel: "v4.1flash", declaredModel,
      usage: { actualTokens: 11, inputTokens: 10, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.01, source: "launcher" },
      turns: 1, stopReason: "end_turn", terminal: "ok", reason: null, launcher: "claude",
      argv, promptChars: prompt.length, promptViaStdin: true, wallMs: 1, stdoutBytes: 1, stderrTail: null,
    };
    return { status: 0, stdout: JSON.stringify(answer), stderr: "", error: null };
  };
  spawn.seen = seen;
  return spawn;
}

/** A small planner budget: the fixture must span MORE THAN ONE map batch so the reduce is a real
 *  call and not a degenerate single-item level. */
const PLAN_BUDGET = { contextTokens: 2_000, outputReserveTokens: 200, callOverheadTokens: 100, unitOverheadTokens: 24 };
const MODEL_LIMITS = { timeoutMs: 5_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 };

/** A runner that records the argv it would have spawned and answers with ONE ok stream event. */
function fakeRunner() {
  const calls = [];
  const run = async (argv, opts) => {
    calls.push({ argv, opts });
    const callId = argv[argv.indexOf("--call-id") + 1];
    const kind = argv[argv.indexOf("--kind") + 1];
    const ids = [...String(opts?.stdinData ?? "").matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1]);
    const claims = ids.map((id) => (kind === "map" ? { text: `c ${id}`, unitId: id } : { text: `c ${id}`, claimId: id }));
    const stream = [
      JSON.stringify({ type: "system", subtype: "init", model: "served-fixture" }),
      JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify({ claims }), num_turns: 1, usage: { input_tokens: 5, output_tokens: 2 }, total_cost_usd: 0.001 }),
    ].join("\n") + "\n";
    void callId;
    return { status: 0, stdout: stream, stderr: "", error: null };
  };
  run.calls = calls;
  return run;
}

// ── A1: the role, and the argv it produces (real launcher, real profiles.yml, no spawn) ─────────
test("A1 — the report resolves to `report-synthesizer` and its argv never names task-worker", () => {
  assert.equal(REPORT_SYNTHESIZER_ROLE, "report-synthesizer", "the role constant is the synthesizer role");
  assert.equal(REPORT_MODEL_ROLE, REPORT_SYNTHESIZER_ROLE, "the report adapter's role IS the profile-roles constant");
  assert.equal(HOST_ROLE, REPORT_SYNTHESIZER_ROLE, "the host's default is the same single definition");
  assert.equal(REPORT_MAP_REDUCE_JOB, "report-map-reduce", "the job name is the batch job plane's");

  // The CLI's OWN synthesis plan — the object a real `quay report run --model <ns>` puts on the
  // manifest. (`--model` takes the extraction NAMESPACE as its value; the ROLE is the plan's own.)
  const plan = parseSynthesisFlags({ model: "v4.1flash" });
  assert.equal(plan.error, null);
  assert.equal(plan.synthesis.source, "model");
  assert.equal(plan.synthesis.role, REPORT_SYNTHESIZER_ROLE, "the CLI names the report-synthesizer role");

  // The REAL launcher against a carrier that declares the role: no spawn, no model call.
  const root = makeProfilesWorkspace("rep-synth-argv-", { withSynthesizer: true });
  const { argv, stdin } = buildReportModelArgv(launchArgv, { prompt: "PROMPT-BODY", maxTurns: 2, role: REPORT_SYNTHESIZER_ROLE }, root);

  assert.equal(argv[argv.indexOf("-n") + 1], "quay-report-synthesizer", `argv carries the synthesizer's session name: ${JSON.stringify(argv)}`);
  assert.equal(argv[argv.indexOf("--model") + 1], FIXTURE_MODEL, "the model is the llm-default profile's own declaration");
  assert.equal(argv[argv.indexOf("--tools") + 1], "", "--tools \"\" (the child has no tools)");
  assert.equal(argv[argv.indexOf("--max-turns") + 1], "2", "the turn ceiling is unchanged");
  assert.equal(argv[argv.length - 1], "-p", "the prompt stays out of argv (stdin transport)");
  assert.equal(stdin, "PROMPT-BODY");
  assert.equal(argv.some((a) => /task-worker/.test(a)), false, "⛔ the task-execution role is gone from the report argv");
});

// ── A2: job/role/declaredModel on EVERY attempt, map and reduce ─────────────────────────────────
test("A2 — a real model run records job/role/declaredModel on every attempt (map AND reduce)", async () => {
  const tasks = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  const { root, ns } = reportWorkspace(tasks);
  const spawn = replaySpawn();
  const prepared = prepareReportRun({
    root, tasks, provider: "native", namespace: ns, runId: "rep-synth-1",
    synthesis: { source: "model", role: REPORT_SYNTHESIZER_ROLE, limits: MODEL_LIMITS },
  });
  const result = await executeReportRun({ root, runId: prepared.runId, spawn, sleep: async () => {}, hostArgv: ["/fake/node", "/fake/host.ts"], budget: PLAN_BUDGET });
  assert.equal(result.run.phase, "succeeded", result.error);
  assert.equal(result.run.progress.modelCalls >= 2, true, `a map AND a reduce call ran — got ${result.run.progress.modelCalls}`);

  const records = result.run.modelCalls;
  assert.equal(records.length >= 2, true, "every attempt is on the manifest");
  assert.deepEqual([...new Set(records.map((r) => r.kind))].sort(), ["map", "reduce"], "the fixture really exercised both kinds");
  for (const record of records) {
    assert.equal(record.job, REPORT_MAP_REDUCE_JOB, `${record.callId} names the JOB it performed`);
    assert.equal(record.role, REPORT_SYNTHESIZER_ROLE, `${record.callId} names the ROLE it ran as`);
    assert.equal(record.declaredModel, FIXTURE_MODEL, `${record.callId} names the model the argv declared`);
  }
  assert.equal(result.run.synthesis.role, REPORT_SYNTHESIZER_ROLE, "the run's synthesis plan names the role too");
  // What was ACTUALLY spawned: every call ran as the synthesizer, and none borrowed task-worker.
  assert.equal(spawn.seen.length, records.filter((r) => r.status !== "reused").length);
  for (const call of spawn.seen) {
    assert.equal(call.role, REPORT_SYNTHESIZER_ROLE, `spawned argv --role: ${JSON.stringify(call.argv)}`);
    assert.equal(call.argv.some((a) => /task-worker/.test(a)), false, "⛔ no task-worker in any spawned report argv");
  }

  // ── a RESUMED run over the same snapshot: every attempt is a REUSE, and each still names the
  //    job / role / declared model (the provenance travels with the cached answer).
  const resumedSpawn = replaySpawn();
  const prepared2 = prepareReportRun({
    root, tasks, provider: "native", namespace: ns, runId: "rep-synth-2",
    synthesis: { source: "model", role: REPORT_SYNTHESIZER_ROLE, limits: MODEL_LIMITS },
  });
  const resumed = await executeReportRun({ root, runId: prepared2.runId, spawn: resumedSpawn, sleep: async () => {}, hostArgv: ["/fake/node", "/fake/host.ts"], budget: PLAN_BUDGET });
  assert.equal(resumed.run.phase, "succeeded", resumed.error);
  assert.equal(resumedSpawn.seen.length, 0, "a resume over the SAME snapshot calls no shard again");
  assert.equal(resumed.run.progress.modelCalls, 0, "⛔ a reused shard is not a model call");
  assert.equal(resumed.run.modelCalls.length >= 2, true);
  for (const record of resumed.run.modelCalls) {
    assert.equal(record.status, "reused");
    assert.equal(record.job, REPORT_MAP_REDUCE_JOB, "a reused attempt still names the job");
    assert.equal(record.role, REPORT_SYNTHESIZER_ROLE, "…and the role");
    assert.equal(record.declaredModel, FIXTURE_MODEL, "…and the model the original argv declared");
  }
});

// ── A3: fail-closed when the synthesis plan lost its role ───────────────────────────────────────
test("A3 — a model plan with no role FAILS by name, with zero model calls and no report", async () => {
  const tasks = [task("gap-a", CONTRACT_BODY)];
  const { root, ns } = reportWorkspace(tasks);
  const spawn = replaySpawn();
  const prepared = prepareReportRun({
    root, tasks, provider: "native", namespace: ns, runId: "rep-synth-norole",
    synthesis: { source: "model", role: null, limits: MODEL_LIMITS },
  });
  const result = await executeReportRun({ root, runId: prepared.runId, spawn, sleep: async () => {}, hostArgv: ["/fake/node", "/fake/host.ts"] });

  assert.equal(result.run.phase, "failed", "a model run that cannot name its role is a FAILED run");
  assert.match(String(result.run.error), /ROLE_UNDECLARED/, `the reason is named — got: ${result.run.error}`);
  assert.match(String(result.run.error), /report-map-reduce/, "…it names the JOB");
  assert.match(String(result.run.error), /report-synthesizer/, "…it names the role the run should have used");
  assert.doesNotMatch(String(result.run.error), /worker-default|task-worker/, "⛔ no silent fall back to a shared default profile");

  assert.equal(spawn.seen.length, 0, "zero model calls were spent");
  assert.equal(readReport(root, prepared.runId).state, "absent", "no report was written");
  assert.equal(readLatest(root).state, "absent", "the latest pointer is untouched");
  assert.equal(readRun(root, prepared.runId).run.modelCalls.length, 0, "the ledger is empty");
});

// ── A4: fail-closed when the CARRIER does not declare the role ─────────────────────────────────
test("A4 — deleting the role from .quay/profiles.yml makes the host refuse by name, before any spawn", async () => {
  const root = makeProfilesWorkspace("rep-synth-carrier-", { withSynthesizer: false });
  const run = fakeRunner();
  const result = await runReportModelHost({
    root,
    request: { callId: "batch-1", kind: "map", level: 0, prompt: "PROMPT", maxOutputTokens: 10, maxTurns: 2, timeoutMs: 1_000, role: REPORT_SYNTHESIZER_ROLE },
    run,
  });

  assert.equal(result.ok, false);
  assert.equal(result.terminal, "LAUNCHER_UNAVAILABLE", "no argv ⇒ no call was made (never 「the model failed」)");
  assert.match(String(result.reason), /ROLE_UNDECLARED/, `the reason is named — got: ${result.reason}`);
  assert.match(String(result.reason), /report-synthesizer/, "…it names the role that is missing");
  assert.match(String(result.reason), /role not found/, "…and carries the launcher's own diagnosis (⛔ not a generic error)");
  assert.doesNotMatch(String(result.reason), /worker-default/, "⛔ no silent fall back to a shared default profile");
  assert.equal(run.calls.length, 0, "zero launcher invocations");
});

// ── A5: the A4 fixture is not the reason A4 fails ──────────────────────────────────────────────
test("A5 — the SAME workspace, with the role put back, resolves and records the declared model", async () => {
  const root = makeProfilesWorkspace("rep-synth-withrole-", { withSynthesizer: true });
  const run = fakeRunner();
  const result = await runReportModelHost({
    root,
    request: { callId: "batch-1", kind: "map", level: 0, prompt: "PROMPT", maxOutputTokens: 10, maxTurns: 2, timeoutMs: 1_000, role: REPORT_SYNTHESIZER_ROLE },
    run,
  });

  assert.equal(result.ok, true, `the role resolves when declared — terminal ${result.terminal}: ${result.reason ?? ""}`);
  assert.equal(run.calls.length, 1, "…and the call really ran");
  const argv = run.calls[0].argv;
  assert.equal(argv[argv.indexOf("-n") + 1], "quay-report-synthesizer");
  assert.equal(argv[argv.indexOf("--model") + 1], FIXTURE_MODEL);
  assert.equal(argv[argv.length - 1], "-p", "prompt on stdin");
  assert.equal(run.calls[0].opts.stdinData, "PROMPT");
  assert.equal(result.declaredModel, FIXTURE_MODEL, "the declared model is read off the SAME argv the call ran with");
});
