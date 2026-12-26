// @test-group engine
// semantic-report-namespace-alignment.test.mjs — the witness for task
// gap-semantic-report-namespace-alignment (GOAL-923 S2).
//
// THE DEFECT THIS FILE PINS: the extraction plane and the report plane each carried their OWN
// default for the SAME value (the served-model extraction namespace). On 2026-12-22 the real
// workspace held 1,346 extraction objects under `unassigned` while a model report ran under
// `v4.1flash`: `report plan --model v4.1flash` read hit=0 / miss=12757 and the report carrier said
// `coverage.hit=0`. Every carrier looked healthy. That is 「读不懂 ⇒ 伪装成空」 (硬规则 3b), and it
// is fixed by ONE declaration point (`loop.semantic_warmup.served_model`, read by
// `semantic/canonical-namespace.ts`) used by the routine, the warmup drain and the report run.
//
// THE ARMS (each names the claim it settles):
//   A  ONE DECLARATION, THREE READS — the same config value is read by (i) the routine assembly,
//      (ii) the extraction round manifest and (iii) the report run's manifest; the two manifests
//      agree FIELD-BY-FIELD with each other and with the canonical namespace. Absent value ⇒ the
//      ONE code default (`unassigned`); a present-but-invalid value ⇒ a named error, never a
//      silent default (negative arm).
//   B  THE PLAN CAN SEE THE CHOICE — over the SAME store the canonical namespace reads hit>0 and
//      another namespace reads hit=0 (namespaces are never mixed; a 0 here is a real 0, not a
//      missing reading).
//   C  A MODEL-SEAM REPORT READS THE CACHE — a `report run --model <canonical>` (synthesis enabled,
//      replay `spawn`) succeeds with `coverage.hit>0`, and the run manifest's namespace is the one
//      the extraction manifest recorded. Zero real model calls: the launcher adapter's spawn seam
//      is the only model surface.
//
// Run: node --test plugin/test/semantic-report-namespace-alignment.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
import {
  TASK_SEMANTIC_ROUTINE_NAME,
  taskSemanticRoutineFromRoutines,
} from "../scripts/task-semantic-routine.ts";
import { readManifest } from "../scripts/task-semantic-manifest.ts";
import { REPORT_SYNTHESIZER_ROLE } from "../../packages/quay/src/core/profile-roles.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { parseCanonicalServedModel, readCanonicalServedModel, canonicalExtractionNamespace, DEFAULT_CANONICAL_SERVED_MODEL } =
  await import(mod("packages/quay/src/semantic/canonical-namespace.ts"));
const { buildReportPlanDocument } = await import(mod("packages/quay/src/semantic/report-plan.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { EXTRACTION_PROMPT_SCHEMA, EXTRACTION_CONTRACT_VERSION, CANONICALIZATION_VERSION } =
  await import(mod("packages/quay/src/semantic/section-contract.ts"));

const CANONICAL = "ns-canonical-fixture";
const OTHER = "ns-other-fixture";

// ── fixture ─────────────────────────────────────────────────────────────────────────────────
const long = (label) =>
  `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

function contractBody(id) {
  return [
    `## Proposal`, long(`${id} proposal`), "",
    `## Contract`, long(`${id} contract`), "",
    `## Acceptance Criteria`, `- [ ] ${long(`${id} ac`)}`, "",
    `## Definition of Done`, long(`${id} dod`), "",
  ].join("\n");
}

function makeTask(id) {
  return { id, title: `fixture ${id}`, status: "ready", labels: ["gap"], depends_on: [], body: contractBody(id) };
}

/** A fixture workspace: tasks/ + an optional `.quay/config.yml`. The served model is the ONLY
 *  thing under test, so the config surface is exactly the canonical declaration. */
function makeWorkspace(config) {
  const root = makeTmpDir("semantic-report-ns-");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  for (const id of ["F-ONE", "F-TWO"]) {
    fs.writeFileSync(
      path.join(root, "tasks", `${id}.md`),
      `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ready\nlabels:\n  - gap\n---\n\n${contractBody(id)}\n`,
      "utf8",
    );
  }
  if (config !== undefined) {
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(root, ".quay", "config.yml"), config, "utf8");
  }
  return root;
}

function configWithServedModel(servedModel) {
  return [
    "loop:",
    "  semantic_warmup:",
    `    served_model: ${JSON.stringify(servedModel)}`,
    "  routines:",
    `    - name: ${TASK_SEMANTIC_ROUTINE_NAME}`,
    "      trigger: interval:60m",
    `      routine: ${TASK_SEMANTIC_ROUTINE_NAME}`,
    "",
  ].join("\n");
}

const TASKS = [makeTask("F-ONE"), makeTask("F-TWO")];

// ── replay seams (ZERO real model calls) ────────────────────────────────────────────────────
function fakeLaunch(_role, _prompt, _root, opts) {
  assert.equal(opts?.promptViaStdin, true, "the extraction call must ask for stdin prompt transport");
  return ["fake-claude", "--settings", "/dev/null", "-p"];
}

const GOOD_PAYLOAD = { summary: "a reading", claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" };

function extractionSpawn() {
  const calls = [];
  const fn = async (argv, opts) => {
    calls.push({ argv, opts });
    return {
      status: 0,
      signal: null,
      stdout: JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: false,
        result: JSON.stringify(GOOD_PAYLOAD),
        num_turns: 1,
        duration_ms: 5,
        total_cost_usd: 0.0004,
      }) + "\n",
      stderr: "",
      error: null,
    };
  };
  fn.calls = calls;
  return fn;
}

/** The report adapter's process seam: answers the host protocol, citing exactly the ids the prompt
 *  carried. Real `report-model-host` protocol, no process. */
function reportSpawn() {
  const calls = [];
  const fn = async (argv, options) => {
    const callId = argv[argv.indexOf("--call-id") + 1];
    const kind = argv[argv.indexOf("--kind") + 1];
    const prompt = String(options?.stdinData ?? "");
    calls.push({ callId, kind, prompt });
    const ids = [...prompt.matchAll(/^\[([^\]]+)\]/gm)].map((match) => match[1]);
    const claims = ids.map((id, index) =>
      kind === "map"
        ? { text: `model claim ${index} of ${callId}`, unitId: id }
        : { text: `model merge ${index} of ${callId}`, claimId: id },
    );
    const answer = {
      schema: "quay-report-model-call/v1",
      ok: true,
      callId,
      kind,
      level: kind === "map" ? 0 : 1,
      claims,
      servedModel: "replay-model",
      declaredModel: null,
      usage: { actualTokens: 9, inputTokens: 8, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.001, source: "launcher" },
      turns: 1,
      stopReason: "end_turn",
      terminal: "ok",
      reason: null,
      launcher: "claude",
      argv,
      promptChars: prompt.length,
      promptViaStdin: true,
      wallMs: 1,
      stdoutBytes: 1,
      stderrTail: null,
    };
    return { status: 0, stdout: JSON.stringify(answer), stderr: "", error: null };
  };
  fn.calls = calls;
  return fn;
}

const MODEL_LIMITS = { timeoutMs: 5_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 };
const PLAN_BUDGET = { contextTokens: 2_000, outputReserveTokens: 200, callOverheadTokens: 100, unitOverheadTokens: 24 };

// ── A1: the declaration is read once, with a named error for an unusable value ──────────────
test("A1 — the canonical declaration: declared / default / invalid are three different readings", () => {
  const declared = parseCanonicalServedModel({ loop: { semantic_warmup: { served_model: CANONICAL } } }, "fixture.yml");
  assert.equal(declared.servedModel, CANONICAL);
  assert.equal(declared.source, "declared");
  assert.equal(declared.error, null);

  const absent = parseCanonicalServedModel({ loop: {} }, "fixture.yml");
  assert.equal(absent.servedModel, DEFAULT_CANONICAL_SERVED_MODEL);
  assert.equal(absent.source, "default");
  assert.equal(absent.error, null);
  assert.equal(DEFAULT_CANONICAL_SERVED_MODEL, "unassigned", "the ONE code default is the extraction plane's own 'no model declared' namespace");

  for (const bad of [{ loop: { semantic_warmup: { served_model: "" } } }, { loop: { semantic_warmup: { served_model: 7 } } }, { loop: { semantic_warmup: "x" } }]) {
    const reading = parseCanonicalServedModel(bad, "fixture.yml");
    assert.equal(reading.source, "default", "an unusable value is not reported as a declaration");
    assert.match(String(reading.error), /loop\.semantic_warmup/, "the error NAMES the key (a default is never silently substituted)");
  }

  // The root reader and the pure parser agree (one file-read implementation).
  const root = makeWorkspace(configWithServedModel(CANONICAL));
  const viaRoot = readCanonicalServedModel(root);
  assert.equal(viaRoot.servedModel, CANONICAL);
  assert.equal(viaRoot.source, "declared");
  assert.equal(viaRoot.error, null);
});

// ── A2: the extraction routine writes under the declared namespace and RECORDS it ──────────
test("A2 — the extraction round manifest carries the canonical namespace the routine assembled from config", async () => {
  const root = makeWorkspace(configWithServedModel(CANONICAL));
  const spawnFn = extractionSpawn();
  const assembled = taskSemanticRoutineFromRoutines(root, {
    snapshotFn: async () => ({ tasks: TASKS, source: "fixture", error: null }),
    spawnFn,
    launchFn: fakeLaunch,
  });
  assert.equal(assembled.error, null, `assembly must succeed: ${assembled.error}`);
  assert.equal(assembled.source, "loop.routines");
  assert.equal(assembled.config.servedModel, CANONICAL, "an undeclared per-routine served_model follows the canonical declaration");

  const facts = await assembled.routine.run({ halted: false });
  assert.equal(facts.length, 1);
  const fact = facts[0];
  assert.equal(fact.state, "verified", `the round must verify — ${fact.reason}`);
  assert.equal(fact.value.contract.servedModel, CANONICAL);
  assert.equal(spawnFn.calls.length, fact.value.modelCalls);

  const manifest = readManifest(root).manifest;
  assert.ok(manifest, "the round writes a readable manifest");
  assert.deepEqual(manifest.namespace, canonicalExtractionNamespace(CANONICAL), "the extraction manifest records the full canonical namespace");
  assert.deepEqual(manifest.namespace, {
    servedModel: CANONICAL,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  });
});

// ── A3: the default is ONE value; an unusable declaration is fail-closed ───────────────────
test("A3 — no declaration assembles the ONE default; an invalid declaration fails the routine by name", async () => {
  const root = makeWorkspace(undefined);
  const noDecl = parseCanonicalServedModel(undefined, "fixture.yml");
  assert.equal(noDecl.servedModel, DEFAULT_CANONICAL_SERVED_MODEL);

  const spawnFn = extractionSpawn();
  const assembled = taskSemanticRoutineFromRoutines(root, {
    snapshotFn: async () => ({ tasks: TASKS, source: "fixture", error: null }),
    spawnFn,
    launchFn: fakeLaunch,
  });
  // No loop.routines and no demand ⇒ no routine (the workspace's table is unchanged), but if one
  // IS assembled from demand it must use the same default. The declaration path is exercised with
  // a config that has routines but omits `semantic_warmup`:
  const rootWithRoutines = makeWorkspace(configWithServedModel(DEFAULT_CANONICAL_SERVED_MODEL).replace(/\n  semantic_warmup:\n    served_model: "unassigned"/, ""));
  const declaredOnly = taskSemanticRoutineFromRoutines(rootWithRoutines, {
    snapshotFn: async () => ({ tasks: TASKS, source: "fixture", error: null }),
    spawnFn: extractionSpawn(),
    launchFn: fakeLaunch,
  });
  assert.equal(declaredOnly.error, null);
  assert.equal(declaredOnly.config.servedModel, DEFAULT_CANONICAL_SERVED_MODEL, "an absent declaration is the one code default, not a private literal");
  assert.equal(assembled.routine, null, "no declaration and no demand mounts nothing (unchanged table)");

  // Invalid declaration ⇒ the routine is still MOUNTED (observable) but refuses with a named error.
  const broken = makeWorkspace(configWithServedModel("").replace('""', '"   "'));
  const brokenAssembly = taskSemanticRoutineFromRoutines(broken, {
    snapshotFn: async () => ({ tasks: TASKS, source: "fixture", error: null }),
    spawnFn: extractionSpawn(),
    launchFn: fakeLaunch,
  });
  assert.ok(brokenAssembly.routine, "a broken declaration must remain visible, never silently absent");
  assert.match(String(brokenAssembly.error), /loop\.semantic_warmup\.served_model/);
  const facts = await brokenAssembly.routine.run({ halted: false });
  assert.equal(facts[0].state, "failed", "the round fails closed instead of writing under a guessed namespace");
});

// ── B: the same store, two namespaces: canonical hit>0, another hit=0 ──────────────────────
test("B — a plan under the canonical namespace hits the cache; another namespace is a real 0", async () => {
  const root = makeWorkspace(configWithServedModel(CANONICAL));
  const spawnFn = extractionSpawn();
  const assembled = taskSemanticRoutineFromRoutines(root, {
    snapshotFn: async () => ({ tasks: TASKS, source: "fixture", error: null }),
    spawnFn,
    launchFn: fakeLaunch,
  });
  const facts = await assembled.routine.run({ halted: false });
  assert.equal(facts[0].state, "verified", facts[0].reason);

  const snapshot = { tasks: TASKS, malformed: [], provider: "native" };
  const chosen = buildReportPlanDocument(snapshot, { root, servedModel: CANONICAL, summary: true });
  assert.equal(chosen.evaluated, true);
  assert.ok(chosen.sections.hit > 0, `the canonical namespace must hit the objects the round just wrote — got hit=${chosen.sections.hit}`);
  assert.equal(chosen.sections.partition, true);

  const other = buildReportPlanDocument({ tasks: TASKS, malformed: [], provider: "native" }, { root, servedModel: OTHER, summary: true });
  assert.equal(other.evaluated, true);
  assert.equal(other.sections.hit, 0, "a different namespace never mixes with the canonical one");
  assert.equal(other.sections.miss, other.sections.total, "every section is a miss under the other namespace (a real reading, not unevaluated)");
});

// ── C: a model-seam report reads the cache and records the SAME namespace ──────────────────
test("C — a model report under the canonical namespace reads hit>0 and agrees with the extraction manifest", async () => {
  const root = makeWorkspace(configWithServedModel(CANONICAL));
  const assembled = taskSemanticRoutineFromRoutines(root, {
    snapshotFn: async () => ({ tasks: TASKS, source: "fixture", error: null }),
    spawnFn: extractionSpawn(),
    launchFn: fakeLaunch,
  });
  const facts = await assembled.routine.run({ halted: false });
  assert.equal(facts[0].state, "verified", facts[0].reason);
  const extractionManifest = readManifest(root).manifest;
  assert.ok(extractionManifest?.namespace);

  const namespace = canonicalExtractionNamespace(CANONICAL);
  const prepared = prepareReportRun({
    root,
    tasks: TASKS,
    provider: "native",
    namespace,
    execution: "inline",
    runId: "ns-alignment-report",
    synthesis: { source: "model", role: REPORT_SYNTHESIZER_ROLE, limits: MODEL_LIMITS },
  });
  const spawn = reportSpawn();
  const executed = await executeReportRun({
    root,
    runId: prepared.runId,
    spawn,
    sleep: async () => {},
    hostArgv: ["/fake/node", "/fake/report-model-host.ts"],
    budget: PLAN_BUDGET,
  });
  assert.equal(executed.run?.phase, "succeeded", `the model report must succeed — ${executed.error ?? "no error"}`);
  assert.equal(executed.report?.modelSynthesis.source, "model", "this arm is a MODEL report, not the deterministic path");
  assert.ok((executed.report?.coverage.hit ?? 0) > 0, `the report must read the extraction cache — got hit=${executed.report?.coverage.hit}`);
  assert.ok(spawn.calls.length >= 2, "a map AND a reduce call ran through the replay seam (zero real models)");

  // THE ALIGNMENT CLAIM: the namespace the report READ is the namespace the extraction WROTE.
  const saved = readRun(root, prepared.runId);
  assert.equal(saved.state, "ok", `the run manifest must be readable — ${saved.reason ?? ""}`);
  assert.deepEqual(saved.run.namespace, extractionManifest.namespace, "the report run and the extraction round share one namespace, field by field");
  assert.equal(saved.run.namespace.servedModel, CANONICAL);
});
