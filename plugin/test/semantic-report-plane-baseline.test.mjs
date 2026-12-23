// @test-group engine
// semantic-report-plane-baseline.test.mjs — GOAL-923 / task gap-semantic-report-plane-baseline.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 BASELINE      — the committed baseline fixture is a real reading (non-empty prompts, real
//                      content addresses, both planes present), not a placeholder.
//   A2 EXTRACTION    — the extraction plane's behaviour readings — prompt chars + prompt sha256,
//                      prompt schema, expected payload schema/version, cache object identity
//                      (content address, workspace-scope normalised), and the hardened argv — are
//                      IDENTICAL before and after the role separation, and identical to the
//                      baseline. The ONLY call delta is the launched session name.
//   A3 EXTRATION ADD — the extraction round manifest gains exactly ONE carrier field (`provenance`)
//                      over the baseline's recorded core keys, carrying exactly the recorded
//                      provenance quadruple (job/role/declaredModel/transport).
//   A4 REPORT        — the report map/reduce plane's readings — prompt chars + sha256, prompt
//                      schemas, shard cache input keys, citation inputs (scope-normalised section
//                      keys and object ids) and the citation verification result — are IDENTICAL
//                      before and after the role separation, and identical to the baseline. The
//                      ONLY host-argv delta is `--role`.
//   A5 REPORT ADD    — every report attempt record gains exactly THREE fields (job/role/
//                      declaredModel) over the baseline's recorded core keys.
//   A6 NEGATIVE (input)  — changing ONE character of a section's text changes the live prompt
//                      reading and the live cache object identity; the comparator NAMES both. (硬规则
//                      2/4: a baseline that cannot red is not a baseline.)
//   A7 NEGATIVE (fixture) — changing ONE recorded prompt character, or ONE hex digit of a recorded
//                      object id, makes the same comparator red at that field. This is the AC-2
//                      negative arm: 「改一个 prompt 字符或一个 object ID 会让测试红」.
//
// ── HOW "BEFORE" IS OBTAINED (read before trusting A2/A4) ──────────────────────────────────────
// The two dependency tasks (`gap-semantic-extractor-role`, `gap-report-synthesizer-role`) had ALREADY
// landed when this baseline was recorded, so the pre-switch tree cannot be re-run. The role switch's
// PRODUCTION delta is exactly three things: the role constant's value, the profile-carrier additions
// (`llm-default` + the two role declarations), and the provenance fields written to carriers. (2) is
// carrier-only: this fixture's own `.quay/profiles.yml` declares BOTH role sets against MIRRORED
// profiles (Phase 1: `llm-default` copies `worker-default`'s launcher/model/auth). So the pre-switch
// arm below runs the SAME production call path with the pre-switch role NAME — the one production
// input that reached the launcher — and the carrier delta is asserted separately as A3/A5. If the
// switch had touched prompt, schema, cache identity or citation inputs, A2/A4 would red.
//
// Zero real model calls: extraction replays the launcher through an injected `spawnFn` (the real
// `launchArgv` still builds the argv); the report replays the adapter's `spawn` seam. Nothing here
// reads a served model — `servedModel`/`declaredModel` are fixture-declared constants.
//
// Record the fixture deliberately (then commit it and re-run WITHOUT the flag):
//   QUAY_SEMANTIC_BASELINE_RECORD=1 node --test plugin/test/semantic-report-plane-baseline.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

// `resolvePluginRoot()` resolves a linked worktree to the MAIN checkout's `plugin/`; pin the kernel
// root to THIS checkout — the same seam the sibling semantic/report replay tests use.
if (!process.env.QUAY_PLUGIN_ROOT) process.env.QUAY_PLUGIN_ROOT = path.join(REPO_ROOT, "plugin");

const { runTaskSemanticRound } = await import(mod("plugin/scripts/task-semantic-routine.ts"));
const { launchArgv } = await import(mod("plugin/scripts/driver-runtime.ts"));
const { TASK_SEMANTIC_MANIFEST_REL } = await import(mod("plugin/scripts/task-semantic-manifest.ts"));
const { TASK_SEMANTIC_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/task-semantic-service.ts"));
const { buildTaskSemanticKeys, workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { createSemanticStore, objectContentAddress } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { validateReport } = await import(mod("packages/quay/src/report/report-readings.ts"));
const { readReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { SERVED_MODEL_NOT_REPORTED } = await import(mod("packages/quay/src/core/profile-roles.ts"));
const { MAP_PROMPT_SCHEMA, REDUCE_PROMPT_SCHEMA } = await import(mod("packages/quay/src/report/report-map-reduce.ts"));

// ── the baseline contract ─────────────────────────────────────────────────────────────────────
const FIXTURE_FILE = path.join(REPO_ROOT, "plugin", "test", "fixtures", "semantic-report-plane-baseline.json");
const RECORD = process.env.QUAY_SEMANTIC_BASELINE_RECORD === "1";
const BASELINE_SCHEMA = "quay-semantic-report-plane-baseline/v1";
/** The workspace scope is a workspace IDENTITY (sha256 of the checkout path), not a behaviour
 *  reading. It is folded into fingerprints/object ids, so it is replaced by this one placeholder
 *  before a reading is recorded — otherwise the baseline would only match a temp path. */
const PLACEHOLDER_SCOPE = "ws:<workspace-scope>";
const FIXED_NOW = () => new Date("2026-12-21T00:00:00.000Z");

const ROLES = {
  before: {
    extraction: "meta-driver",
    extractionSessionName: "quay-meta-driver",
    report: "task-worker",
  },
  after: {
    extraction: "semantic-extractor",
    extractionSessionName: "quay-semantic-extractor",
    report: "report-synthesizer",
  },
};

const AC1046_PROVENANCE_KEYS = ["servedModel", "servedModelReason"];

const EXTRACTION_SERVED_MODEL = "fixture-model-1";
const EXTRACTION_NAMESPACE = {
  servedModel: EXTRACTION_SERVED_MODEL,
  promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
  extractionContract: EXTRACTION_CONTRACT_VERSION,
  canonicalizationVersion: CANONICALIZATION_VERSION,
};
const REPORT_NAMESPACE = {
  servedModel: "v4.1flash",
  promptSchema: EXTRACTION_PROMPT_SCHEMA,
  extractionContract: EXTRACTION_CONTRACT_VERSION,
  canonicalizationVersion: CANONICALIZATION_VERSION,
};
const PLAN_BUDGET = { contextTokens: 2_000, outputReserveTokens: 200, callOverheadTokens: 100, unitOverheadTokens: 24 };
const MODEL_LIMITS = { timeoutMs: 5_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 };

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────
/** Every fixture dir is registered in ONE carrier and removed in ONE `after()` hook (the
 *  tmp-leak-pairing gate's accepted shape). */
const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});
function makeRoot(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

/** A minimal, VALID profiles.yml declaring BOTH role sets against MIRRORED profiles — the Phase 1
 *  identity property the whole comparison rests on (`llm-default` copies worker-default). The same
 *  file is read by the REAL `launchArgv` in both extraction arms. */
function profilesYaml() {
  return [
    "version: 1",
    "profiles:",
    "  worker-default:",
    "    launcher: claude",
    "    model: null",
    "    bare: false",
    "    auth: key",
    "  llm-default:",
    "    launcher: claude",
    "    model: null",
    "    bare: false",
    "    auth: key",
    "roles:",
    "  task-worker:",
    "    profile: worker-default",
    "    name: quay-task-worker",
    "  meta-driver:",
    "    profile: worker-default",
    "    name: quay-meta-driver",
    "  semantic-extractor:",
    "    profile: llm-default",
    "    name: quay-semantic-extractor",
    "  report-synthesizer:",
    "    profile: llm-default",
    "    name: quay-report-synthesizer",
    "",
  ].join("\n");
}

/** A temp workspace carrying its OWN profiles.yml + launch settings — the two files the real
 *  `launchArgv` reads. Nothing else is needed: the task snapshot is a seam. */
function makeWorkspace(prefix) {
  const root = makeRoot(prefix);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "profiles.yml"), profilesYaml(), "utf8");
  // `pickSettingsFile` fails closed when neither settings file exists; keeping it present makes a
  // failure attributable to the role rather than to a missing settings file.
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
const CONTRACT_BODY_ONE_CHAR_CHANGED = bodyOf([
  ["Contract", long("contract")],
  ["Acceptance Criteria", `- [ ] ${long("ac").replace("commitment", "commitmenT")}`],
  ["Definition of Done", long("dod")],
]);
const EXTRACTION_TASKS = [task("gap-a", CONTRACT_BODY), task("gap-b", CONTRACT_BODY)];
const REPORT_TASKS = [task("gap-a", CONTRACT_BODY), task("gap-b", CONTRACT_BODY)];

// ── reading helpers ──────────────────────────────────────────────────────────────────────────
const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const identityOf = (taskId, slot, occurrence) => `${taskId}/${slot}#${occurrence}`;
const byString = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** One scope-normalised fingerprint per section: the fp1 key this fixture's tasks produce under
 *  the placeholder workspace scope. Everything below normalises against this map, so the recorded
 *  content address does not depend on which checkout/temp dir the test runs in. */
function fingerprintMap(tasks, namespace) {
  const map = new Map();
  for (const item of tasks) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: PLACEHOLDER_SCOPE,
      task: item,
      servedModel: namespace.servedModel,
      canonicalizationVersion: namespace.canonicalizationVersion,
      extractionContract: namespace.extractionContract,
      promptSchema: namespace.promptSchema,
    });
    for (const { section, fingerprint } of keys.sections) {
      map.set(identityOf(item.id, section.slot, section.occurrence), fingerprint.key);
    }
  }
  return map;
}

/** The scope-normalised identity + content of one extraction object. `objectId` is a content address
 *  over a body that CONTAINS the workspace scope and the scope-dependent fingerprint; both are
 *  replaced by their placeholder forms here, so the recorded id is a real pinned reading that still
 *  matches on any checkout. */
function normalizeObject(object, fingerprints) {
  const identity = identityOf(object.taskId, object.slot, object.occurrence);
  const normalizedFingerprint = fingerprints.get(identity);
  assert.equal(typeof normalizedFingerprint, "string", `no baseline fingerprint for ${identity}`);
  return {
    identity,
    normalizedFingerprint,
    normalizedObjectId: objectContentAddress({
      fingerprint: normalizedFingerprint,
      workspaceScope: PLACEHOLDER_SCOPE,
      taskId: object.taskId,
      shape: object.shape,
      slot: object.slot,
      occurrence: object.occurrence,
      sourceHash: object.sourceHash,
      canonicalizationVersion: object.canonicalizationVersion,
      extractionContract: object.extractionContract,
      promptSchema: object.promptSchema,
      servedModel: object.servedModel,
      extractedAt: object.extractedAt,
      payload: object.payload,
    }),
    payload: object.payload,
    sourceHash: object.sourceHash,
    extractionContract: object.extractionContract,
    canonicalizationVersion: object.canonicalizationVersion,
    promptSchema: object.promptSchema,
    servedModel: object.servedModel,
    extractedAt: object.extractedAt,
  };
}

/** Redact the values of the named flags: the settings path and role name are per-arm identity
 *  slots, deliberately compared separately (not as behaviour). */
function redactArgv(argv, flags) {
  return argv.map((token, index) => (index > 0 && flags.includes(argv[index - 1]) ? `<${argv[index - 1]}>` : token));
}

/** A recursive field-by-field comparator. Returns [] ⇔ identical; every mismatch is NAMED by its
 *  dotted path, so a negative arm can assert WHICH reading red. */
function diffReadings(expected, observed, trail = []) {
  const at = trail.join(".");
  if (Array.isArray(expected) || Array.isArray(observed)) {
    if (!Array.isArray(expected) || !Array.isArray(observed)) return [{ path: at, expected, observed }];
    const diffs = expected.length === observed.length ? [] : [{ path: `${at}.length`, expected: expected.length, observed: observed.length }];
    for (let index = 0; index < Math.max(expected.length, observed.length); index += 1) {
      diffs.push(...diffReadings(expected[index], observed[index], [...trail, String(index)]));
    }
    return diffs;
  }
  const expectedObject = expected !== null && typeof expected === "object";
  const observedObject = observed !== null && typeof observed === "object";
  if (expectedObject || observedObject) {
    if (!expectedObject || !observedObject) return [{ path: at, expected, observed }];
    const diffs = [];
    for (const key of [...new Set([...Object.keys(expected), ...Object.keys(observed)])].sort()) {
      diffs.push(...diffReadings(expected[key], observed[key], [...trail, key]));
    }
    return diffs;
  }
  return Object.is(expected, observed) ? [] : [{ path: at, expected, observed }];
}

function assertNoDiff(expected, observed, what) {
  const diffs = diffReadings(expected, observed);
  assert.deepEqual(diffs, [], `${what} differs from the baseline at: ${diffs.map((d) => d.path).join(", ")}`);
}

// ── extraction plane (real routine + real launchArgv; injected spawn) ───────────────────────
function extractionReplaySpawn(calls) {
  return async (argv, options) => {
    const prompt = String(options?.stdinData ?? "");
    calls.push({ argv, prompt });
    const payload = { summary: "a reading", claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" };
    return {
      status: 0,
      signal: null,
      stdout: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify(payload), num_turns: 1, duration_ms: 3, total_cost_usd: 0.0002 }) + "\n",
      stderr: "",
      error: null,
    };
  };
}

function identityFromExtractionPrompt(prompt) {
  const taskId = /^TASK ID: (.+)$/m.exec(prompt)?.[1]?.trim();
  const slot = /^SECTION SLOT: (.+?) \(occurrence (\d+)\)$/m.exec(prompt);
  assert.ok(taskId && slot, "every extraction prompt names its section");
  return identityOf(taskId, slot[1], Number(slot[2]));
}

async function extractionArm(roleName, tasks = EXTRACTION_TASKS) {
  const root = makeWorkspace("srb-extract-");
  const calls = [];
  // The pre/post switch input that actually reaches the launcher is the ROLE. The real launcher
  // resolves it against this fixture's own profiles.yml; everything else is the same code path.
  const launch = (role, prompt, workspace, options) => launchArgv(roleName, prompt, workspace, options);
  const fact = await runTaskSemanticRound(root, {
    root,
    config: { enabled: true, intervalMinutes: 60, maxSectionsPerRound: 50, maxConcurrency: 1, maxWallMs: 600_000, servedModel: EXTRACTION_SERVED_MODEL },
    snapshotFn: async () => ({ tasks, source: "fixture", error: null }),
    spawnFn: extractionReplaySpawn(calls),
    launchFn: launch,
    now: FIXED_NOW,
    roundId: "semantic-report-plane-baseline",
    maxSections: 20,
  });
  assert.equal(fact.state, "verified", `the fixture extraction round must complete — ${fact.reason}`);
  assert.equal(calls.length, tasks.length * 3, "the fixture covers three canonical sections per task");

  const manifest = JSON.parse(fs.readFileSync(path.join(root, TASK_SEMANTIC_MANIFEST_REL), "utf8"));
  const store = createSemanticStore({ root, now: FIXED_NOW });
  const rebuilt = store.rebuildIndex({ dryRun: true });
  const fingerprints = fingerprintMap(tasks, EXTRACTION_NAMESPACE);
  const objects = rebuilt.index.entries
    .map((entry) => store.readObject(entry.objectId))
    .filter(Boolean)
    .map((object) => normalizeObject(object, fingerprints))
    .sort((a, b) => byString(a.identity, b.identity));

  const prompts = calls
    .map((call) => ({ identity: identityFromExtractionPrompt(call.prompt), chars: call.prompt.length, sha256: sha256(call.prompt) }))
    .sort((a, b) => byString(a.identity, b.identity));

  const argvTemplates = calls.map((call) => redactArgv(call.argv, ["--settings", "-n"]).join("\u0000"));
  assert.equal(new Set(argvTemplates).size, 1, "every extraction call ran the same hardened argv shape");
  const sessionNameIndex = calls[0].argv.indexOf("-n") + 1;

  const manifestKeys = Object.keys(manifest).sort();
  const manifestProvenanceKeys = Object.keys(manifest.provenance ?? {}).sort();
  const payloadSchemas = [...new Set(objects.map((object) => JSON.stringify(Object.keys(object.payload).sort())))];
  assert.equal(payloadSchemas.length, 1, "every extraction payload carries the same schema");
  const payloadVersions = [...new Set(objects.map((object) => String(object.payload.version)))];

  return {
    readings: {
      promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
      extractionContract: EXTRACTION_CONTRACT_VERSION,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      payloadSchema: JSON.parse(payloadSchemas[0]),
      payloadVersions,
      prompts,
      argvTemplate: calls[0].argv.map((token, index) => (index === sessionNameIndex ? "<role-session-name>" : redactArgv(calls[0].argv, ["--settings"])[index])),
      objects,
      manifestCoreKeys: manifestKeys.filter((key) => key !== "provenance"),
    },
    sessionName: calls[0].argv[sessionNameIndex],
    manifestKeys,
    manifestProvenanceKeys,
    provenance: manifest.provenance ?? null,
  };
}

// ── report plane (real service + real adapter; injected spawn) ───────────────────────────────
/** A report workspace whose extraction cache already covers every canonical section. */
function seedReportStore(root) {
  const store = createSemanticStore({ root });
  for (const item of REPORT_TASKS) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: workspaceScopeFor(root),
      task: item,
      servedModel: REPORT_NAMESPACE.servedModel,
      canonicalizationVersion: REPORT_NAMESPACE.canonicalizationVersion,
      extractionContract: REPORT_NAMESPACE.extractionContract,
      promptSchema: REPORT_NAMESPACE.promptSchema,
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
        canonicalizationVersion: REPORT_NAMESPACE.canonicalizationVersion,
        extractionContract: REPORT_NAMESPACE.extractionContract,
        promptSchema: REPORT_NAMESPACE.promptSchema,
        servedModel: REPORT_NAMESPACE.servedModel,
        extractedAt: "2026-12-16T00:00:00.000Z",
        payload: {
          summary: `summary ${keys.taskId} ${section.slot}`,
          claims: [`claim ${keys.taskId} ${section.slot}`],
          entities: [],
          openQuestions: [],
          version: "quay-task-semantic-extract/v1",
        },
      });
    }
  }
  store.rebuildIndex();
  return store;
}

/** A replay of the adapter's process seam: answers the host protocol for every shard, citing only
 *  the ids the prompt really carried. No process, no model. */
function reportReplaySpawn(calls) {
  return async (argv, options) => {
    const callId = argv[argv.indexOf("--call-id") + 1];
    const kind = argv[argv.indexOf("--kind") + 1];
    const prompt = String(options?.stdinData ?? "");
    calls.push({ argv, prompt });
    const ids = [...prompt.matchAll(/^\[([^\]]+)\]/gm)].map((match) => match[1]);
    const claims = ids.map((id, index) => (kind === "map"
      ? { text: `model claim ${index} of ${callId}`, unitId: id }
      : { text: `model merge ${index} of ${callId}`, claimId: id }));
    const answer = {
      schema: "quay-report-model-call/v1",
      ok: true,
      callId,
      kind,
      level: kind === "map" ? 0 : 1,
      claims,
      servedModel: REPORT_NAMESPACE.servedModel,
      declaredModel: null,
      usage: { actualTokens: 11, inputTokens: 10, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.01, source: "launcher" },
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
}

async function reportArm(roleName) {
  const root = makeWorkspace("srb-report-");
  const store = seedReportStore(root);
  const calls = [];
  const prepared = prepareReportRun({
    root,
    tasks: REPORT_TASKS,
    provider: "native",
    namespace: REPORT_NAMESPACE,
    runId: "semantic-report-plane-baseline",
    now: FIXED_NOW,
    synthesis: { source: "model", role: roleName, limits: MODEL_LIMITS },
  });
  const result = await executeReportRun({
    root,
    runId: prepared.runId,
    spawn: reportReplaySpawn(calls),
    sleep: async () => {},
    hostArgv: ["/fake/node", "/fake/report-model-host.ts"],
    budget: PLAN_BUDGET,
    now: FIXED_NOW,
  });
  assert.equal(result.run?.phase, "succeeded", `the fixture report run must succeed — ${result.error}`);
  const read = readReport(root, prepared.runId);
  assert.equal(read.state, "ok", `the fixture report must be readable — ${read.reason}`);
  const verification = validateReport(root, { runId: prepared.runId, store });
  assert.equal(verification.citations.evaluated, true, "citation verification was evaluated");

  const records = result.run.modelCalls;
  assert.ok(records.length >= 2, `a map AND a reduce attempt must be recorded — got ${records.length}`);
  const recordKeySet = [...new Set(records.map((record) => Object.keys(record).sort().join(",")))];
  assert.equal(recordKeySet.length, 1, "every attempt record carries the same field set");

  const fingerprints = fingerprintMap(REPORT_TASKS, REPORT_NAMESPACE);
  const citationInputs = [...new Map(
    read.report.items
      .filter((item) => item.citation && item.citation.objectId)
      .map((item) => {
        const citation = item.citation;
        const object = store.readObject(citation.objectId);
        assert.ok(object, `the report cites ${citation.objectId}, which must be readable`);
        const normalized = normalizeObject(object, fingerprints);
        assert.equal(citation.sectionKey, object.fingerprint, "the citation's section key IS the cited object's fingerprint");
        const key = identityOf(citation.taskId, citation.slot, citation.occurrence);
        return [key, {
          identity: key,
          taskId: citation.taskId,
          slot: citation.slot,
          occurrence: citation.occurrence,
          sourceHash: citation.sourceHash,
          normalizedSectionKey: normalized.normalizedFingerprint,
          normalizedObjectId: normalized.normalizedObjectId,
        }];
      }),
  ).values()].sort((a, b) => byString(a.identity, b.identity));

  const prompts = calls
    .map((call) => ({
      callId: call.argv[call.argv.indexOf("--call-id") + 1],
      kind: call.argv[call.argv.indexOf("--kind") + 1],
      chars: call.prompt.length,
      sha256: sha256(call.prompt),
    }))
    .sort((a, b) => byString(a.callId, b.callId));

  const hostArgvTemplates = calls
    .map((call) => ({
      callId: call.argv[call.argv.indexOf("--call-id") + 1],
      argv: redactArgv(call.argv, ["--root", "--role"]),
    }))
    .sort((a, b) => byString(a.callId, b.callId));

  const recordKeys = Object.keys(records[0]).sort();
  const provenanceKeys = ["declaredModel", "job", "role"];
  return {
    readings: {
      mapPromptSchema: MAP_PROMPT_SCHEMA,
      reducePromptSchema: REDUCE_PROMPT_SCHEMA,
      prompts,
      shardInputKeys: records.map((record) => ({ callId: record.callId, inputKey: record.inputKey })).sort((a, b) => byString(a.callId, b.callId)),
      hostArgvTemplates,
      citationInputs,
      citationVerification: {
        evaluated: verification.citations.evaluated,
        checked: verification.citations.checked,
        valid: verification.citations.valid,
        invalid: verification.citations.invalid.length,
      },
      modelSynthesis: {
        source: read.report.modelSynthesis.source,
        planCalls: read.report.modelSynthesis.planCalls,
        modelCalls: read.report.modelSynthesis.modelCalls,
        reusedShards: read.report.modelSynthesis.reusedShards,
      },
      recordCoreKeys: recordKeys.filter((key) => !provenanceKeys.includes(key)),
    },
    reportRole: records[0].role,
    recordKeys,
    recordProvenanceKeys: recordKeys.filter((key) => provenanceKeys.includes(key)),
    provenanceValues: records.map((record) => ({ callId: record.callId, job: record.job, role: record.role, declaredModel: record.declaredModel })),
  };
}

// ── the committed baseline ──────────────────────────────────────────────────────────────────
let afterArmsPromise = null;
function afterArms() {
  afterArmsPromise ??= (async () => ({
    extraction: await extractionArm(ROLES.after.extraction),
    report: await reportArm(ROLES.after.report),
  }))();
  return afterArmsPromise;
}

if (RECORD) {
  const observed = await afterArms();
  const document = {
    schema: BASELINE_SCHEMA,
    note: "GOAL-923 semantic/report plane identity baseline. Readings are workspace-scope normalised. Recorded after the role split landed; the pre-switch arm (A2/A4) runs the same production call path under the legacy role names, which is the only production input the switch changed in the call. Re-recorded for gap-semantic-report-namespace-alignment: the extraction round manifest now carries its `namespace` (a named S2 addition); it is part of the recorded core keys, so the provenance delta this file settles is unchanged.",
    roles: ROLES,
    provenanceOnlyAdditions: {
      extractionManifest: ["provenance"],
      extractionProvenance: observed.extraction.manifestProvenanceKeys,
      reportRecord: observed.report.recordProvenanceKeys,
    },
    extraction: observed.extraction.readings,
    report: observed.report.readings,
  };
  fs.mkdirSync(path.dirname(FIXTURE_FILE), { recursive: true });
  fs.writeFileSync(FIXTURE_FILE, JSON.stringify(document, null, 2) + "\n", "utf8");
}

function loadBaseline() {
  let raw;
  try {
    raw = fs.readFileSync(FIXTURE_FILE, "utf8");
  } catch (error) {
    throw new Error(`the semantic/report plane baseline fixture is missing (${FIXTURE_FILE}); record it deliberately with QUAY_SEMANTIC_BASELINE_RECORD=1 — ${error.message}`);
  }
  const document = JSON.parse(raw);
  assert.equal(document.schema, BASELINE_SCHEMA, "the baseline fixture names its own schema");
  return document;
}
const BASELINE = loadBaseline();

// ── A1: the baseline is a real, non-vacuous reading ─────────────────────────────────────────
test("A1 — the committed baseline records both planes with real, non-empty readings", () => {
  assert.deepEqual(BASELINE.roles, ROLES, "the baseline pins the pre/post role names");
  assert.equal(BASELINE.extraction.promptSchema, TASK_SEMANTIC_PROMPT_SCHEMA);
  assert.equal(BASELINE.report.mapPromptSchema, MAP_PROMPT_SCHEMA);
  assert.equal(BASELINE.report.reducePromptSchema, REDUCE_PROMPT_SCHEMA);

  assert.equal(BASELINE.extraction.prompts.length, EXTRACTION_TASKS.length * 3, "one extraction prompt per canonical section");
  assert.equal(BASELINE.extraction.objects.length, EXTRACTION_TASKS.length * 3, "one cache object per canonical section");
  for (const prompt of BASELINE.extraction.prompts) {
    assert.ok(prompt.chars > 100, `${prompt.identity} records a real prompt length`);
    assert.match(prompt.sha256, /^[a-f0-9]{64}$/, `${prompt.identity} records a real prompt hash`);
  }
  for (const object of BASELINE.extraction.objects) {
    assert.match(object.normalizedObjectId, /^sha256:[a-f0-9]{64}$/, `${object.identity} records a real content address`);
    assert.match(object.normalizedFingerprint, /^fp1:[a-f0-9]{64}$/, `${object.identity} records a real fingerprint`);
  }
  assert.equal(BASELINE.report.prompts.length >= 2, true, "the report plane records a map AND a reduce prompt");
  assert.equal(BASELINE.report.citationInputs.length, EXTRACTION_TASKS.length * 3, "one citation input per cached section");
  for (const citation of BASELINE.report.citationInputs) {
    assert.match(citation.normalizedSectionKey, /^fp1:[a-f0-9]{64}$/, `${citation.identity} records a real section key`);
    assert.match(citation.normalizedObjectId, /^sha256:[a-f0-9]{64}$/, `${citation.identity} records a real object id`);
  }
  assert.deepEqual(BASELINE.provenanceOnlyAdditions.extractionManifest, ["provenance"]);
  assert.deepEqual(BASELINE.provenanceOnlyAdditions.extractionProvenance, ["declaredModel", "job", "role", "transport"]);
  assert.deepEqual(BASELINE.provenanceOnlyAdditions.reportRecord, ["declaredModel", "job", "role"]);
});

// ── A2: extraction behaviour is identical before/after the role split, and equals the baseline ──
test("A2 — extraction prompt/schema/payload/cache identity/argv read identically before and after the split", async () => {
  const before = await extractionArm(ROLES.before.extraction);
  const after = await extractionArm(ROLES.after.extraction);

  assertNoDiff(BASELINE.extraction, after.readings, "the post-split extraction arm");
  assertNoDiff(before.readings, after.readings, "the pre-split extraction arm");

  // What DID change: the session name the launcher was invoked as — nothing else in the argv.
  assert.equal(before.sessionName, ROLES.before.extractionSessionName);
  assert.equal(after.sessionName, ROLES.after.extractionSessionName);
  assert.notEqual(before.sessionName, after.sessionName);
});

// ── A3: `provenance` is the only carrier field the split added to the extraction manifest ──────
test("A3 — the extraction round manifest gains exactly one `provenance` field over the baseline", async () => {
  const after = await extractionArm(ROLES.after.extraction);
  const added = after.manifestKeys.filter((key) => !BASELINE.extraction.manifestCoreKeys.includes(key));
  assert.deepEqual(added, BASELINE.provenanceOnlyAdditions.extractionManifest, "no other carrier field was introduced");
  assert.deepEqual(after.manifestProvenanceKeys.filter((key) => !AC1046_PROVENANCE_KEYS.includes(key)), BASELINE.provenanceOnlyAdditions.extractionProvenance);
  // AC-1046 (human ruling 2026-12-23) is a LATER, named addition to the provenance block — it is
  // not part of the role split this baseline settles, so the role-split quadruple is compared
  // WITHOUT it, and the served-model reading is asserted on its own immediately below.
  assert.deepEqual(AC1046_PROVENANCE_KEYS.filter((key) => after.manifestProvenanceKeys.includes(key)), ["servedModel", "servedModelReason"], "the served-model fields are named, not silently folded into the quadruple");
  const { servedModel, servedModelReason, ...roleSplitProvenance } = after.provenance;
  assert.deepEqual(roleSplitProvenance, {
    job: "semantic-extraction",
    role: ROLES.after.extraction,
    declaredModel: null,
    transport: "replay",
  }, "the role-split provenance quadruple names the job, the role, the declared model and the transport");
  // The replay stream carries no model at all, so AC-1046's reading is the honest null + named reason.
  assert.equal(servedModel, null, "the replay stream reported no served model");
  assert.equal(servedModelReason, SERVED_MODEL_NOT_REPORTED, "…and the carrier names WHY (not the --model alias, not an absent key)");
});

// ── A4: report behaviour is identical before/after the role split, and equals the baseline ─────
test("A4 — report prompt/schema/shard-cache identity/citation inputs read identically before and after the split", async () => {
  const before = await reportArm(ROLES.before.report);
  const after = await reportArm(ROLES.after.report);

  assertNoDiff(BASELINE.report, after.readings, "the post-split report arm");
  assertNoDiff(before.readings, after.readings, "the pre-split report arm");

  // What DID change: the role every attempt ran as — nothing else in the host argv.
  assert.equal(before.reportRole, ROLES.before.report);
  assert.equal(after.reportRole, ROLES.after.report);
  assert.notEqual(before.reportRole, after.reportRole);
});

// ── A5: job/role/declaredModel are the only record fields the split added ──────────────────────
test("A5 — every report attempt record gains exactly job/role/declaredModel over the baseline", async () => {
  const after = await reportArm(ROLES.after.report);
  const added = after.recordKeys.filter((key) => !BASELINE.report.recordCoreKeys.includes(key));
  assert.deepEqual(added, BASELINE.provenanceOnlyAdditions.reportRecord, "no other record field was introduced");
  assert.deepEqual(after.recordProvenanceKeys, BASELINE.provenanceOnlyAdditions.reportRecord);
  assert.equal(after.provenanceValues.every((record) => record.job === "report-map-reduce"), true, "every attempt names its job");
  assert.equal(after.provenanceValues.every((record) => record.role === ROLES.after.report), true, "every attempt names its role");
  assert.equal(after.provenanceValues.every((record) => record.declaredModel === null), true, "the declared model is read off the same argv (no --model flag emitted)");
});

// ── A6: a ONE-CHARACTER input change moves the live reading (end-to-end negative arm) ─────────
test("A6 — one changed character in a section's text changes the prompt reading and the cache identity", async () => {
  const mutatedTasks = [task("gap-a", CONTRACT_BODY_ONE_CHAR_CHANGED), task("gap-b", CONTRACT_BODY)];
  const mutated = await extractionArm(ROLES.after.extraction, mutatedTasks);
  const diffs = diffReadings(BASELINE.extraction, mutated.readings);
  assert.ok(diffs.length > 0, "a one-character input change MUST move the reading");
  const paths = diffs.map((diff) => diff.path);
  assert.equal(paths.some((p) => p.startsWith("prompts.")), true, `the prompt reading reds — got: ${paths.join(", ")}`);
  assert.equal(paths.some((p) => p.startsWith("objects.") && p.endsWith("normalizedObjectId")), true, "the cache object identity reds");

  // ⛔ and the mirror of it: the unmutated input still reads clean, so the diff above is the INPUT's
  // doing, not an unrelated fixture drift.
  const untouched = await extractionArm(ROLES.after.extraction);
  assertNoDiff(BASELINE.extraction, untouched.readings, "the untouched input still matches the baseline");
});

// ── A7: the comparator itself is sensitive to one prompt char / one object-id digit ──────────
test("A7 — changing one recorded prompt character, or one object-id digit, reds the comparison", () => {
  const clone = () => JSON.parse(JSON.stringify(BASELINE));

  const promptMutated = clone();
  const promptIndex = promptMutated.extraction.prompts.findIndex((prompt) => prompt.chars > 100);
  assert.ok(promptIndex >= 0, "the baseline has a prompt to mutate");
  promptMutated.extraction.prompts[promptIndex].chars += 1;
  promptMutated.extraction.prompts[promptIndex].sha256 = sha256(`one character more\n${promptMutated.extraction.prompts[promptIndex].sha256}`);
  const promptDiffs = diffReadings(BASELINE.extraction, promptMutated.extraction);
  assert.ok(promptDiffs.length > 0, "a changed prompt character MUST red the comparison");
  assert.equal(promptDiffs.every((diff) => diff.path.startsWith(`prompts.${promptIndex}.`)), true, `only the mutated prompt reds — got: ${promptDiffs.map((d) => d.path).join(", ")}`);

  const objectMutated = clone();
  const objectId = objectMutated.extraction.objects[0].normalizedObjectId;
  objectMutated.extraction.objects[0].normalizedObjectId = objectId.slice(0, -1) + (objectId.endsWith("0") ? "1" : "0");
  const objectDiffs = diffReadings(BASELINE.extraction, objectMutated.extraction);
  assert.ok(objectDiffs.length > 0, "a changed object-id digit MUST red the comparison");
  assert.deepEqual(objectDiffs.map((diff) => diff.path), ["objects.0.normalizedObjectId"], "exactly the mutated object id reds");
});
