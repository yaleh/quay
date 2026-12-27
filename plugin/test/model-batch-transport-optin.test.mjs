// @test-group engine
// model-batch-transport-optin.test.mjs — task gap-model-batch-transport-rollout (AC-1086, GOAL-929 T6).
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 PRODUCTION DEFAULT — a workspace that declares NOTHING runs `claude-code` with the production
//                           prompt: the resolver says so, the spawned runner argv carries no
//                           `--transport` token at all, a real drain over the default carrier records
//                           `claude-code`, and the prompt text is byte-identical to the pre-variant one.
//   A2 DIRECT IS EXPLICIT — `http-anthropic` is reachable ONLY by declaring it (`--transport` or
//                           `loop.semantic_warmup.transport:`) and the flag outranks the config; a real
//                           drain over the config-selected carrier carries its calls AND its
//                           single-section retry (the drain's own fallback) with no code change.
//   A3 MALFORMED FAILS    — a typo, a number, an empty string, a non-mapping section, and the RESERVED
//      CLOSED               but unimplemented `http-openai` are each a NAMED refusal, never the
//                           default; and a valid `--transport` flag does NOT repair a broken config.
//   A4 ROLLBACK IS ONE    — a workspace whose declared direct carrier cannot run spends ZERO
//      CONFIG CHANGE        `claude-code` calls (⛔ no silent degradation to the other carrier), and
//                           deleting the one key puts the same workspace back on `claude-code`.
//   A5 VARIANT IS GATED   — the conservative prompt is OFF by default and the default text is
//                           unchanged; an ABSENT judge and a FAILING judge both keep the production
//                           prompt; a pass licenses ONLY the exact variant it measured; a malformed
//                           request is an error (not 「off」 and not 「on」); the run's FROZEN contract
//                           decides the prompt text + its cache namespace, and a contract naming an
//                           unregistered schema makes the drain REFUSE instead of caching an answer
//                           under a namespace its prompt does not render.
//
// ⛔ ZERO real model calls and ZERO sockets: the claude-code carrier is driven through an injected
// `spawnFn`, the direct carrier through an injected `fetchFn` (the request is still BUILT for real).
// The permission/argv of task-worker / fix-worker are untouched by this task and by this file.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROUTINE_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-routine.ts");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const SERVICE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "task-semantic-service.ts");
const CONTRACT_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "section-contract.ts");

const { makeWarmupDrainCallFn } = await import(pathToFileURL(ROUTINE_MODULE).href);
const {
  DEFAULT_WARMUP_TRANSPORT,
  WARMUP_CONFIG_TRANSPORTS,
  WARMUP_PROMPT_VARIANT_JUDGE_CONFIG_KEY,
  WARMUP_TRANSPORT_CLAUDE_CODE,
  WARMUP_TRANSPORT_HTTP_ANTHROPIC,
  WARMUP_TRANSPORT_HTTP_OPENAI,
  buildWarmupRunnerArgv,
  createWarmupRun,
  readWarmupRolloutConfig,
  readWarmupRun,
  resolveConfiguredWarmupTransport,
  resolveWarmupTransport,
  runWarmupDrain,
  warmupRolloutReading,
  warmupRunFile,
  warmupStatus,
} = await import(pathToFileURL(WARMUP_MODULE).href);
const {
  CONSERVATIVE_GRANULARITY_V2_ADDITION_LINES,
  EXTRACTION_PAYLOAD_VERSION,
  QUALITY_JUDGE_REPORT_REL,
  buildBatchExtractionPrompt,
  promptVariantForSchema,
  readQualityJudgeReading,
  resolvePromptVariantRollout,
} = await import(pathToFileURL(SERVICE_MODULE).href);
const {
  CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
  CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT,
  DEFAULT_EXTRACTION_PROMPT_VARIANT,
  EXTRACTION_PROMPT_SCHEMA,
} = await import(pathToFileURL(CONTRACT_MODULE).href);

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
/** Every temp dir is registered here and removed in ONE `after()` hook. */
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

/** A contract-shape body: all four slots clear the extraction floor, so a cold run drains 4 sections. */
function contractBody() {
  return [
    "## Proposal",
    "The proposal explains why this task exists and what it changes in the system.",
    "",
    "## Contract",
    "The contract text explains what must hold before this task may land.",
    "",
    "## Acceptance Criteria",
    "- [ ] The acceptance criterion states a runnable check that must pass.",
    "",
    "## Definition of Done",
    "The definition of done states the real landing that must be observed.",
    "",
  ].join("\n");
}
function makeTask(id) {
  return { id, title: `task ${id}`, status: "ready", labels: ["gap"], body: contractBody(), updatedAt: 1000 };
}

/**
 * A workspace with the carrier/profiles wiring the REAL launcher needs. `rolloutLines` are written
 * under `loop.semantic_warmup:` verbatim (each already indented), so the YAML the test parses is the
 * SAME text an operator would commit — one spelling of the key, no in-code object literal pretending
 * to be a config file.
 */
function makeWorkspace(prefix, rolloutLines = null) {
  const root = makeRoot(prefix);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  const config = rolloutLines === null
    ? "loop: {}\n"
    : `loop:\n  semantic_warmup:\n${rolloutLines.map((line) => `    ${line}`).join("\n")}\n`;
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), config, "utf8");
  fs.writeFileSync(
    path.join(root, ".quay", "profiles.yml"),
    [
      "version: 1",
      "profiles:",
      "  llm-default:",
      "    launcher: claude",
      "    model: fixture-role-model-1",
      "    bare: false",
      "    auth: key",
      "roles:",
      "  semantic-extractor:",
      "    profile: llm-default",
      "    name: quay-semantic-extractor",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(root, ".claude", "launch.settings.json"), JSON.stringify({ env: {} }), "utf8");
  return root;
}

/** The workspace's config AS THE CLI SEES IT (`loadConfig(root).config` is the parsed YAML object). */
function configOf(root) {
  return parseYaml(fs.readFileSync(path.join(root, ".quay", "config.yml"), "utf8"));
}

/** Replace the workspace's `loop.semantic_warmup` block — the ONE config edit A4 rolls back with. */
function writeRollout(root, rolloutLines) {
  const text = rolloutLines === null
    ? "loop: {}\n"
    : `loop:\n  semantic_warmup:\n${rolloutLines.map((line) => `    ${line}`).join("\n")}\n`;
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), text, "utf8");
}

function judgeDoc({ verdict, candidateVariant, candidateArm = "direct-conservative" }) {
  return {
    schema: "quay.goal929-quality-judge/v1",
    decision: { verdict },
    rolloutCandidateArm: candidateArm,
    arms: { [candidateArm]: { prompt: { variant: candidateVariant } } },
  };
}

/** Write a judge report at the workspace's DEFAULT licence path. */
function writeJudge(root, document) {
  const file = path.join(root, QUALITY_JUDGE_REPORT_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(document), "utf8");
  return file;
}

// ── replay carriers (no socket, no launcher process) ───────────────────────────────────────────
function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}
function itemFor(id) {
  return { id, summary: `reading of ${id}`, claims: ["c"], entities: [], openQuestions: [], version: EXTRACTION_PAYLOAD_VERSION };
}
/**
 * ONE canned model for both carriers. With `omitSingle=false` a multi-section batch omits its SECOND
 * item, which is what forces the drain's single-section retry; a single-section ask is always answered.
 */
function answerFor(prompt, omitSingle = true) {
  const ids = idsInPrompt(prompt);
  if (ids.length === 1) return JSON.stringify({ items: [itemFor(ids[0])] });
  const items = ids.filter((_, index) => !omitSingle || index !== 1).map(itemFor);
  return JSON.stringify({ items });
}
function replaySpawn(answerFn = answerFor) {
  const calls = [];
  const fn = async (argv, opts) => {
    const stdin = String(opts?.stdinData ?? "");
    calls.push({ argv, stdin });
    return {
      status: 0,
      signal: null,
      stdout: `${JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: false,
        result: answerFn(stdin),
        num_turns: 1,
        duration_ms: 5,
        total_cost_usd: 0.0001,
        usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      })}\n`,
      stderr: "",
      error: null,
    };
  };
  fn.calls = calls;
  return fn;
}
function replayFetch(answerFn = answerFor) {
  const requests = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    const prompt = body.messages[0].content;
    requests.push({ url, prompt, body });
    return {
      status: 200,
      ok: true,
      text: async () => JSON.stringify({
        content: [{ type: "text", text: answerFn(prompt) }],
        usage: { input_tokens: 5, output_tokens: 6, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        stop_reason: "end_turn",
      }),
    };
  };
  fn.requests = requests;
  return fn;
}
const DIRECT_ENV = { ANTHROPIC_BASE_URL: "http://direct.invalid/base/", ANTHROPIC_AUTH_TOKEN: "fixture-token" };

function batchRecords(root, runId) {
  const journal = path.join(root, ".quay", "semantic-cache", "warmup", runId, "journal.jsonl");
  if (!fs.existsSync(journal)) return [];
  return fs.readFileSync(journal, "utf8").split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line)).filter((record) => record.t === "batch");
}

async function drainRun(root, callFn, overrides = {}) {
  const created = createWarmupRun({ root, tasks: [makeTask("T-1")], batchSize: 10, maxConcurrency: 1, servedModel: "test-model", ...overrides });
  const outcome = await runWarmupDrain(root, created.runId, { callFn, maxRounds: 12 });
  return { created, outcome };
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// A1 — the production default is `claude-code`, and it is the ABSENCE of an opt-in
// ══════════════════════════════════════════════════════════════════════════════════════════════
test("A1 PRODUCTION DEFAULT — nothing declared ⇒ claude-code, no --transport token, and the production prompt", async () => {
  assert.equal(DEFAULT_WARMUP_TRANSPORT, "claude-code", "「opt-in」 is only measurable against ONE named default");
  assert.deepEqual([...WARMUP_CONFIG_TRANSPORTS].slice(0, 2), ["claude-code", "http-anthropic"], "the config vocabulary starts with the two carriers that exist");

  const root = makeWorkspace("mbto-default-");
  const cfg = readWarmupRolloutConfig(configOf(root), path.join(root, ".quay", "config.yml"));
  assert.equal(cfg.evaluated, true);
  assert.equal(cfg.transport, null, "an absent key is ABSENT, not 「claude-code was selected」");
  assert.equal(cfg.promptVariant, undefined);
  assert.equal(cfg.judgeReportPath, null);
  assert.deepEqual(cfg.errors, [], `an empty workspace config is not an error (got ${cfg.errors.join("; ")})`);

  const resolved = resolveConfiguredWarmupTransport(cfg, null);
  assert.deepEqual({ transport: resolved.transport, source: resolved.source, error: resolved.error }, { transport: "claude-code", source: "default", error: null });

  // The runner argv keeps its historical shape: the default carrier is the ABSENCE of the flag.
  const argv = buildWarmupRunnerArgv(["node", "runner.ts"], root, "run-1", { transport: null });
  assert.equal(argv.includes("--transport"), false, "⛔ the default invocation carries no --transport token");
  assert.deepEqual(argv, ["node", "runner.ts", "--warmup-drain", "run-1", "--root", path.resolve(root), "--json"]);

  // A REAL drain over the default carrier.
  const spawnFn = replaySpawn();
  const callFn = makeWarmupDrainCallFn(root, { spawnFn });
  const { created, outcome } = await drainRun(root, callFn);
  assert.equal(outcome.state, "completed", "the default carrier drains the frozen run");
  assert.ok(spawnFn.calls.length >= 1, "…through the claude-code launcher (spawn is real, the answer is a fixture)");
  for (const record of batchRecords(root, created.runId)) assert.equal(record.transport, "claude-code", `batch ${record.callId} is carried by the default transport`);
  const status = warmupStatus(root, created.runId).document;
  assert.equal(status.contract.promptSchema, EXTRACTION_PROMPT_SCHEMA, "no variant ⇒ the production prompt's OWN namespace");
  assert.deepEqual(status.transports, ["claude-code"]);
  assert.equal(spawnFn.calls[0].stdin.includes("Granularity rules"), false, "the production prompt is unchanged");
});

// ══════════════════════════════════════════════════════════════════════════════════════════════
// A2 — direct transport is reachable only by declaring it, and the flag outranks the config
// ══════════════════════════════════════════════════════════════════════════════════════════════
test("A2 DIRECT IS EXPLICIT — config selects the carrier, the flag outranks it, and calls + retry really travel over it", async () => {
  const root = makeWorkspace("mbto-direct-", ["transport: http-anthropic"]);
  const cfg = readWarmupRolloutConfig(configOf(root));
  assert.deepEqual(cfg.errors, []);
  assert.equal(cfg.transport, "http-anthropic", "the declared carrier is READ");

  const fromConfig = resolveConfiguredWarmupTransport(cfg, null);
  assert.deepEqual({ transport: fromConfig.transport, source: fromConfig.source }, { transport: "http-anthropic", source: "config" });
  const fromFlag = resolveConfiguredWarmupTransport(cfg, "claude-code");
  assert.deepEqual({ transport: fromFlag.transport, source: fromFlag.source }, { transport: "claude-code", source: "flag" }, "an explicit flag outranks the declaration (A2: the opt-in is per-invocation)");

  // The opt-in is carried to the child by name — the same seam `--transport` always used.
  const argv = buildWarmupRunnerArgv(["node", "runner.ts"], root, "run-1", { transport: fromConfig.transport });
  assert.equal(argv[argv.indexOf("--transport") + 1], "http-anthropic");

  // A REAL drain over the CONFIG-selected carrier: the batch calls AND the drain's single-section
  // retry travel over it (answerFor omits the batch's second item ⇒ one retry is required).
  const fetchFn = replayFetch();
  const callFn = makeWarmupDrainCallFn(root, { transport: fromConfig.transport, fetchFn, httpEnv: DIRECT_ENV });
  const { created, outcome } = await drainRun(root, callFn);
  assert.equal(outcome.state, "completed", `the direct carrier drains the run (reason: ${outcome.reason ?? "none"})`);
  assert.ok(fetchFn.requests.length >= 2, `the batch and its single-section retry both went over HTTP (got ${fetchFn.requests.length})`);
  assert.equal(fetchFn.requests.every((r) => r.url.endsWith("/v1/messages")), true);
  const records = batchRecords(root, created.runId);
  assert.equal(records.every((r) => r.transport === "http-anthropic"), true, "every spent call is recorded as the direct carrier");
  assert.equal(records.some((r) => r.kind === "single"), true, "the drain's own retry fallback ran under the configured carrier");
  assert.equal(warmupStatus(root, created.runId).document.completed, 4, "all four frozen sections were extracted");
});

// ══════════════════════════════════════════════════════════════════════════════════════════════
// A3 — a malformed declaration is a NAMED refusal (never the default), and a flag cannot bypass it
// ══════════════════════════════════════════════════════════════════════════════════════════════
test("A3 MALFORMED FAILS CLOSED — typo, number, empty string, non-mapping and the reserved name are all named refusals", () => {
  const cases = [
    { lines: ["transport: http"], match: /unknown transport/, why: "a typo must not quietly drain over the other carrier" },
    { lines: ["transport: 42"], match: /must be a non-empty string/, why: "a number is not a carrier name" },
    { lines: ['transport: ""'], match: /must be a non-empty string/, why: "a declared-but-empty value is a mistake, not 「absent」" },
    { lines: ["transport: http-openai"], match: /WARMUP_TRANSPORT_NOT_IMPLEMENTED/, why: "a RESERVED name must say so instead of aliasing onto another format" },
    { lines: [`prompt_variant_judge: ""`], match: new RegExp(WARMUP_PROMPT_VARIANT_JUDGE_CONFIG_KEY.replaceAll(".", "\\.")), why: "the licence path is validated too" },
  ];
  for (const item of cases) {
    const root = makeWorkspace("mbto-bad-", item.lines);
    const cfg = readWarmupRolloutConfig(configOf(root));
    assert.equal(cfg.errors.length, 1, `${item.lines.join(" ")} ⇒ one named error (got ${JSON.stringify(cfg.errors)})`);
    assert.match(cfg.errors[0], item.match, item.why);
    // …and the resolution REFUSES instead of returning a usable carrier.
    const resolved = resolveConfiguredWarmupTransport(cfg, null);
    assert.equal(resolved.error, cfg.errors[0], "the caller gets the named cause, not a carrier");
    // ⛔ A valid flag does NOT repair a broken declaration.
    const withFlag = resolveConfiguredWarmupTransport(cfg, "claude-code");
    assert.notEqual(withFlag.error, null, "a flag cannot paper over a config the reader could not understand");
  }

  // A section that is not a mapping: every declaration below it is UNREADABLE (not 「absent」).
  const root = makeRoot("mbto-nonmap-");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "loop:\n  semantic_warmup: yes\n", "utf8");
  const cfg = readWarmupRolloutConfig(configOf(root));
  assert.equal(cfg.evaluated, false, "「could not read」 is its own value");
  assert.match(cfg.errors[0], /must be a mapping/);
  assert.notEqual(resolveConfiguredWarmupTransport(cfg, null).error, null);

  // The vocabulary is CLOSED and the reserved name is not silently accepted by the flag resolver
  // either — one vocabulary, one answer (硬规则 5b).
  const reserved = resolveWarmupTransport(WARMUP_TRANSPORT_HTTP_OPENAI);
  assert.equal(reserved.transport, null, "⛔ the reserved name must not resolve to a carrier");
  assert.match(reserved.error, new RegExp(WARMUP_TRANSPORT_HTTP_OPENAI));
  assert.match(reserved.error, /NOT_IMPLEMENTED/);
  assert.equal(WARMUP_TRANSPORT_HTTP_OPENAI, "http-openai");
  assert.equal(WARMUP_TRANSPORT_CLAUDE_CODE, "claude-code");
  assert.equal(WARMUP_TRANSPORT_HTTP_ANTHROPIC, "http-anthropic");
});

// ══════════════════════════════════════════════════════════════════════════════════════════════
// A4 — rollback is ONE config change, and a broken direct carrier never silently degrades
// ══════════════════════════════════════════════════════════════════════════════════════════════
test("A4 ROLLBACK IS ONE CONFIG CHANGE — a failing direct carrier spends ZERO claude-code calls, and deleting the key restores the default", async () => {
  const root = makeWorkspace("mbto-rollback-", ["transport: http-anthropic"]);
  const direct = resolveConfiguredWarmupTransport(readWarmupRolloutConfig(configOf(root)), null);
  assert.equal(direct.source, "config");

  // The declared carrier cannot run here (the endpoint is dead) ⇒ every call fails by NAME, no
  // launcher is ever spawned, and the run does not claim coverage.
  const spawnFn = replaySpawn();
  const deadEndpoint = async () => { throw new Error("ECONNREFUSED fixture: the direct endpoint is not there"); };
  const brokenCallFn = makeWarmupDrainCallFn(root, { transport: direct.transport, fetchFn: deadEndpoint, httpEnv: DIRECT_ENV });
  const broken = await drainRun(root, brokenCallFn);
  assert.equal(spawnFn.calls.length, 0, "⛔ the drain never quietly switched to the claude-code carrier");
  assert.equal(broken.outcome.state, "completed", "the frozen set settles (attempts exhausted) — the drain does not hang on a dead carrier");
  const brokenStatus = warmupStatus(root, broken.created.runId).document;
  assert.equal(brokenStatus.completed, 0, "nothing was extracted");
  assert.equal(brokenStatus.failed, 4, "every frozen section is NAMED as failed");
  assert.equal(brokenStatus.coverage.complete, false, "an all-failed run is INCOMPLETE, never a green coverage reading");
  const brokenRecords = batchRecords(root, broken.created.runId);
  assert.equal(brokenRecords.length > 0, true);
  for (const record of brokenRecords) {
    assert.equal(record.transport, "http-anthropic", "the failure is attributed to the carrier that was CONFIGURED");
    assert.match(String(record.reason), /HTTP_/, `the failure is named (got ${JSON.stringify(record.reason)})`);
  }

  // ── the rollback: delete the ONE key. Same workspace, same task, same code. ────────────────────
  writeRollout(root, null);
  const rolledBack = resolveConfiguredWarmupTransport(readWarmupRolloutConfig(configOf(root)), null);
  assert.deepEqual({ transport: rolledBack.transport, source: rolledBack.source }, { transport: "claude-code", source: "default" });
  const spawnFnAfter = replaySpawn();
  const after = await drainRun(root, makeWarmupDrainCallFn(root, { spawnFn: spawnFnAfter }));
  assert.equal(after.outcome.state, "completed");
  assert.equal(warmupStatus(root, after.created.runId).document.completed, 4, "the production carrier drains the same workspace to full coverage");
  assert.ok(spawnFnAfter.calls.length > 0);
});

// ══════════════════════════════════════════════════════════════════════════════════════════════
// A5 — the prompt variant is OFF by default and only a judge PASS for THAT text licenses it
// ══════════════════════════════════════════════════════════════════════════════════════════════
test("A5 VARIANT IS GATED — absent/failing judge keeps the production prompt; a pass licenses only the variant it measured", async () => {
  const items = [
    { identity: "T-1|proposal#0", taskId: "T-1", title: "t", canonicalContent: "The proposal explains why this task exists and what it changes.", slot: "proposal", occurrence: 0 },
  ];
  // The default prompt text is UNCHANGED by the rollout: no variant === explicit `default`.
  assert.equal(buildBatchExtractionPrompt(items), buildBatchExtractionPrompt(items, { promptVariant: DEFAULT_EXTRACTION_PROMPT_VARIANT }), "an absent selection renders the production prompt byte-for-byte");
  assert.equal(buildBatchExtractionPrompt(items).includes("Granularity rules"), false);

  const emptyRoot = makeRoot("mbto-judge-absent-");
  const absent = readQualityJudgeReading({ root: emptyRoot });
  assert.deepEqual({ present: absent.present, evaluated: absent.evaluated }, { present: false, evaluated: false }, "an absent report is a NAMED reading, not a pass");
  assert.match(absent.reason, /no quality-judge report/);

  // (1) OFF by default — with a judge that could not even be read.
  const off = resolvePromptVariantRollout({ requested: undefined, judge: absent });
  assert.deepEqual({ requested: off.requested, variant: off.variant, enabled: off.enabled, evaluated: off.evaluated, error: off.error }, { requested: null, variant: "default", enabled: false, evaluated: true, error: null }, "nothing requested ⇒ the production prompt, and that IS an evaluated answer");
  assert.equal(off.promptSchema, EXTRACTION_PROMPT_SCHEMA);

  // (2) AN ABSENT judge cannot enable a requested variant (not-evaluated, never 「on」).
  const noJudge = resolvePromptVariantRollout({ requested: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, judge: absent });
  assert.deepEqual({ variant: noJudge.variant, enabled: noJudge.enabled, evaluated: noJudge.evaluated }, { variant: "default", enabled: false, evaluated: false }, "a missing licence is NOT a licence");
  assert.match(noJudge.reason, /no quality-judge report/);

  // (3) A FAILING judge cannot enable it either — through the FILE reader this time.
  const failingRoot = makeRoot("mbto-judge-fail-");
  writeJudge(failingRoot, judgeDoc({ verdict: "fail", candidateVariant: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT }));
  const failing = resolvePromptVariantRollout({ requested: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, judge: readQualityJudgeReading({ root: failingRoot }) });
  assert.deepEqual({ variant: failing.variant, enabled: failing.enabled, evaluated: failing.evaluated }, { variant: "default", enabled: false, evaluated: true }, "a judged fail keeps the production prompt");
  assert.match(failing.reason, /says "fail"/);

  // (4) A report with NO verdict is 「could not be judged」 — a third value, not a pass and not a fail.
  const noVerdict = readQualityJudgeReading({ root: REPO_ROOT, reportPath: path.join("docs", "analysis", "goal929-quality-judge.baseline-fail.v1.json") });
  assert.equal(noVerdict.present, true);
  assert.equal(noVerdict.evaluated, false, "the failing BASELINE artifact carries no decision verdict ⇒ it licenses nothing");
  assert.match(noVerdict.reason, /no `decision\.verdict`/);

  // (5) A pass is attributable: it licenses the variant it MEASURED, and no other.
  const v1Pass = { path: "fixture-judge.json", present: true, evaluated: true, verdict: "pass", candidateVariant: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT, reason: null };
  const wrongVariant = resolvePromptVariantRollout({ requested: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, judge: v1Pass });
  assert.deepEqual({ variant: wrongVariant.variant, enabled: wrongVariant.enabled }, { variant: "default", enabled: false }, "a v1 pass does not license v2");
  assert.match(wrongVariant.reason, /not "conservative-granularity\/v2"/);
  assert.equal(resolvePromptVariantRollout({ requested: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT, judge: v1Pass }).enabled, true, "…while it DOES license the text it measured");

  // (6) A MALFORMED request fails closed — neither 「off」 nor 「on」.
  for (const bad of ["cons", 5, "conservative-granularity"]) {
    const malformed = resolvePromptVariantRollout({ requested: bad, judge: absent });
    assert.notEqual(malformed.error, null, `${JSON.stringify(bad)} ⇒ an error, not a silent default`);
    assert.equal(malformed.variant, "default");
    assert.equal(malformed.evaluated, false);
  }

  // (7) A PASS for exactly that variant, from a report on disk: ENABLED, with its own namespace.
  const passRoot = makeRoot("mbto-judge-pass-");
  writeJudge(passRoot, judgeDoc({ verdict: "pass", candidateVariant: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT }));
  const judge = readQualityJudgeReading({ root: passRoot });
  assert.deepEqual({ evaluated: judge.evaluated, verdict: judge.verdict, candidateVariant: judge.candidateVariant }, { evaluated: true, verdict: "pass", candidateVariant: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT });
  const licensed = resolvePromptVariantRollout({ requested: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, judge });
  assert.deepEqual({ variant: licensed.variant, enabled: licensed.enabled, error: licensed.error }, { variant: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, enabled: true, error: null });
  assert.equal(licensed.promptSchema, `${EXTRACTION_PROMPT_SCHEMA}+${CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT}`, "the variant and its cache namespace travel together");

  // (8) …and the workspace's REAL committed judge report licenses v2 through the DEFAULT path.
  const shipped = readQualityJudgeReading({ root: REPO_ROOT });
  assert.equal(shipped.present, true, `the committed report exists at ${QUALITY_JUDGE_REPORT_REL}`);
  assert.deepEqual({ evaluated: shipped.evaluated, verdict: shipped.verdict, candidateVariant: shipped.candidateVariant }, { evaluated: true, verdict: "pass", candidateVariant: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT }, `the shipped reading is the pass the rollout relies on (reason: ${shipped.reason ?? "none"})`);
  assert.equal(resolvePromptVariantRollout({ requested: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, judge: shipped }).enabled, true);
  // v1 (the superseded, FAILING candidate) is still registered and still refused by the same pass.
  assert.equal(resolvePromptVariantRollout({ requested: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT, judge: shipped }).enabled, false, "the judge's pass names v2; v1 stays off");

  // (9) The inverse mapping refuses what it cannot attribute.
  for (const variant of ["default", CONSERVATIVE_GRANULARITY_PROMPT_VARIANT, CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT]) {
    assert.equal(promptVariantForSchema(`${EXTRACTION_PROMPT_SCHEMA}${variant === "default" ? "" : `+${variant}`}`), variant);
  }
  assert.equal(promptVariantForSchema(`${EXTRACTION_PROMPT_SCHEMA}+not-a-variant`), null);
  assert.equal(promptVariantForSchema("some-other-schema/v1"), null);

  // (10) A REAL drain under the FROZEN variant contract: the prompt text carries the variant prefix,
  //      the cache namespace is the variant's, and the default run's prompt does not.
  const variantRoot = makeWorkspace("mbto-variant-run-", ["prompt_variant: conservative-granularity/v2"]);
  const variantCfg = readWarmupRolloutConfig(configOf(variantRoot));
  const variantDecision = resolvePromptVariantRollout({ requested: variantCfg.promptVariant, judge: shipped });
  assert.equal(variantDecision.enabled, true, "the declared variant is licensed by the shipped pass");
  const prompts = [];
  const capturingCallFn = async (prompt) => {
    prompts.push(prompt);
    return { ok: true, body: answerFor(prompt, false), reason: null, status: 200, usage: { turns: 1, durationMs: 1, costUsd: null }, transport: "http-anthropic", tokens: null };
  };
  const { created, outcome } = await drainRun(variantRoot, capturingCallFn, { promptVariant: variantDecision.variant });
  assert.equal(outcome.state, "completed", `the variant run drains (reason: ${outcome.reason ?? "none"})`);
  assert.ok(prompts.length > 0);
  assert.equal(prompts[0].includes("Granularity rules"), true, "the conservative prefix is really in the batch prompt");
  assert.equal(prompts[0].includes(CONSERVATIVE_GRANULARITY_V2_ADDITION_LINES[0]), true, "…and it is v2's text, not v1's");
  const runHead = readWarmupRun(variantRoot, created.runId).run;
  assert.equal(runHead.contract.promptSchema, `${EXTRACTION_PROMPT_SCHEMA}+${CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT}`, "the FROZEN contract carries the variant's namespace");

  const defaultRoot = makeWorkspace("mbto-variant-off-");
  const defaultPrompts = [];
  const defaultRun = await drainRun(defaultRoot, async (prompt) => {
    defaultPrompts.push(prompt);
    return { ok: true, body: answerFor(prompt, false), reason: null, status: 200, usage: { turns: 1, durationMs: 1, costUsd: null }, transport: "claude-code", tokens: null };
  });
  assert.equal(defaultRun.outcome.state, "completed");
  assert.equal(defaultPrompts[0].includes("Granularity rules"), false, "an unlicensed run keeps the production prompt");
  assert.equal(readWarmupRun(defaultRoot, defaultRun.created.runId).run.contract.promptSchema, EXTRACTION_PROMPT_SCHEMA);

  // (11) A CORRUPT contract is refused by name — ⛔ never cached under a namespace it cannot render.
  const corruptRoot = makeWorkspace("mbto-variant-corrupt-");
  const corrupt = createWarmupRun({ root: corruptRoot, tasks: [makeTask("T-1")], batchSize: 10, maxConcurrency: 1, servedModel: "test-model" });
  const file = warmupRunFile(corruptRoot, corrupt.runId);
  const head = JSON.parse(fs.readFileSync(file, "utf8"));
  head.contract.promptSchema = `${EXTRACTION_PROMPT_SCHEMA}+not-a-variant`;
  fs.writeFileSync(file, JSON.stringify(head), "utf8");
  let called = 0;
  const corruptOutcome = await runWarmupDrain(corruptRoot, corrupt.runId, { callFn: async () => { called += 1; throw new Error("must not be called"); } });
  assert.deepEqual({ evaluated: corruptOutcome.evaluated, state: corruptOutcome.state, terminalReason: corruptOutcome.terminalReason }, { evaluated: false, state: "failed", terminalReason: "prompt-schema-unrecognized" });
  assert.match(corruptOutcome.reason, /cannot attribute to a registered prompt variant/);
  assert.equal(called, 0, "⛔ zero model calls were spent under an unattributable namespace");

  // (12) The rollout READING the CLI publishes: config provenance + the judge reading + the decision.
  const readingRoot = makeWorkspace("mbto-reading-", ["transport: http-anthropic", "prompt_variant: conservative-granularity/v2"]);
  const readingCfg = readWarmupRolloutConfig(configOf(readingRoot), path.join(readingRoot, ".quay", "config.yml"));
  const reading = warmupRolloutReading({
    config: readingCfg,
    transport: resolveConfiguredWarmupTransport(readingCfg, null),
    promptVariant: resolvePromptVariantRollout({ requested: readingCfg.promptVariant, judge: shipped }),
    judge: shipped,
  });
  assert.deepEqual({ transport: reading.transport.value, source: reading.transport.source }, { transport: "http-anthropic", source: "config" });
  assert.equal(reading.config.errors.length, 0);
  assert.equal(reading.promptVariant.enabled, true);
  assert.equal(reading.judge.verdict, "pass");
  assert.equal(JSON.parse(JSON.stringify(reading)).promptVariant.variant, CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, "the reading is JSON-serialisable (it is published in the plan/start documents)");
});
