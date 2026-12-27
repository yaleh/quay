// @test-group engine
// model-batch-direct-transport.test.mjs — task gap-model-batch-direct-transport.
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 DEFAULT PRESERVED — the carrier of a drain is `claude-code` unless an operator NAMES
//                          `http-anthropic`: the default resolver value, the default runner argv
//                          (no `--transport` token at all), and a real drain through the default
//                          carrier all say `claude-code` — and an UNRECOGNISED name is an error, not
//                          a silent fall back to either carrier.
//   A2 SAME ASK, TWO CARRIERS — the SAME canned model answer over both carriers produces the SAME
//                          prompt sequence (byte-identical, batch AND single-section retry), the
//                          same per-item verdicts, the same single-item retries and the same cached
//                          payloads. This is the whole point of the task: a transport swap may change
//                          latency and cost, and nothing else — the batch prompt/parser/validation/
//                          retry stay the drain's own code.
//   A3 NAMED 429       —   a throttled direct call is a NAMED reading (`HTTP_429_RATE_LIMITED`) that
//                          leaves ONE spent request, an explicit failed attempt and an INCOMPLETE
//                          run. ⛔ No hidden backoff loop; the drain's attempt bound is the retry
//                          policy.
//   A4 NAMED TIMEOUT   —   a call that outlives its own wall bound reports `HTTP_TIMEOUT_AFTER_<n>MS`
//                          with `status: null` (no response existed — not a 0/500 sentinel), and the
//                          wall bound really is wired to an AbortSignal.
//   A5 EXACT USAGE     —   the direct carrier reports the four EXACT token readings and its
//                          `transport` on the call result; the claude-code carrier reads the same
//                          four off the launcher's own `result` event through the SAME parser. A
//                          carrier that reports nothing is `null`, ⛔ never zero-filled.
//   A6 FAIL-CLOSED     —   a 2xx that is not JSON, and a missing base URL/credential, are each their
//                          OWN named failure — never an `ok` with an empty answer.
//
// ⛔ ZERO real model calls and ZERO sockets: the direct carrier is driven through its injected
// `fetchFn` (the request is still BUILT for real) and the claude-code carrier through an injected
// `spawnFn`. A real smoke call is the task's DoD evidence, deliberately NOT part of this file.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROUTINE_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-routine.ts");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const STORE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "semantic-store.ts");
const SERVICE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "task-semantic-service.ts");
const PROFILE_ROLES_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "core", "profile-roles.ts");

const { makeWarmupDrainCallFn, readModelStream } = await import(pathToFileURL(ROUTINE_MODULE).href);
const {
  resolveWarmupTransport,
  transportFromRunnerArgv,
  buildWarmupRunnerArgv,
  createHttpAnthropicWarmupCallFn,
  createWarmupRun,
  runWarmupDrain,
  warmupStatus,
  readWarmupRun,
  foldWarmupJournal,
  warmupJournalFile,
  DEFAULT_WARMUP_TRANSPORT,
  DEFAULT_WARMUP_HTTP_MAX_TOKENS,
  WARMUP_HTTP_ANTHROPIC_VERSION,
  WARMUP_TRANSPORT_CLAUDE_CODE,
  WARMUP_TRANSPORT_HTTP_ANTHROPIC,
} = await import(pathToFileURL(WARMUP_MODULE).href);
const { createSemanticStore } = await import(pathToFileURL(STORE_MODULE).href);
const { buildBatchExtractionPrompt, EXTRACTION_PAYLOAD_VERSION } = await import(pathToFileURL(SERVICE_MODULE).href);
const { SEMANTIC_TRANSPORT_HTTP_ANTHROPIC } = await import(pathToFileURL(PROFILE_ROLES_MODULE).href);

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

/** The minimal carrier the REAL `launchArgv` reads (`profiles.yml` + launch settings). `llm-default`
 *  declares the model the direct carrier must NAME — the one configured value both carriers share. */
const ROLE_MODEL = "fixture-role-model-1";
function makeWorkspace(prefix) {
  const root = makeRoot(prefix);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "profiles.yml"),
    [
      "version: 1",
      "profiles:",
      "  llm-default:",
      "    launcher: claude",
      `    model: ${ROLE_MODEL}`,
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

/** The section ids a batch prompt asks for, in request order (the carrier-agnostic reading). */
function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}

/**
 * ONE canned model, shared by BOTH carriers — this is what makes A2 a comparison instead of two
 * unrelated runs. It answers the ask it is given:
 *   · a multi-section batch ⇒ a DELIBERATELY imperfect answer (index 1 omitted, index 2 with a blank
 *     summary), so the per-item parser and the single-item retry are exercised rather than bypassed;
 *   · a single-section retry ⇒ a valid item for the one id asked.
 */
function answerFor(prompt) {
  const ids = idsInPrompt(prompt);
  const item = (id) => ({ id, summary: `reading of ${id}`, claims: ["c"], entities: [], openQuestions: [], version: EXTRACTION_PAYLOAD_VERSION });
  if (ids.length === 1) return JSON.stringify({ items: [item(ids[0])] });
  const items = [];
  ids.forEach((id, index) => {
    if (index === 1) return; // OMITTED ⇒ MISSING_ITEM
    items.push(index === 2 ? { ...item(id), summary: "   " } : item(id)); // blank summary ⇒ PAYLOAD_MISSING_SUMMARY
  });
  return JSON.stringify({ items });
}

/** The claude-code carrier's replay: records argv+stdin, answers with ONE stream-json result event. */
function replaySpawn() {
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
        result: answerFor(stdin),
        num_turns: 1,
        duration_ms: 7,
        total_cost_usd: 0.0003,
        usage: { input_tokens: 11, output_tokens: 22, cache_read_input_tokens: 33, cache_creation_input_tokens: 44 },
      })}\n`,
      stderr: "",
      error: null,
    };
  };
  fn.calls = calls;
  return fn;
}

/** The direct carrier's replay: records the BUILT request, answers with an Anthropic-format body. */
function answeringFetch() {
  const requests = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, headers: init.headers, init, body, prompt: body.messages[0].content });
    return {
      status: 200,
      ok: true,
      text: async () =>
        JSON.stringify({
          id: "msg_fixture",
          type: "message",
          role: "assistant",
          content: [{ type: "text", text: answerFor(body.messages[0].content) }],
          stop_reason: "end_turn",
          usage: { input_tokens: 11, output_tokens: 22, cache_read_input_tokens: 33, cache_creation_input_tokens: 44 },
        }),
    };
  };
  fn.requests = requests;
  return fn;
}

const DIRECT_ENV = { ANTHROPIC_BASE_URL: "http://direct.invalid/base/", ANTHROPIC_AUTH_TOKEN: "fixture-token" };

function drainOnce(root, callFn, overrides = {}) {
  const created = createWarmupRun({ root, tasks: [makeTask("T-1")], batchSize: 10, maxConcurrency: 1, servedModel: "test-model", ...overrides });
  return { created, run: () => runWarmupDrain(root, created.runId, { callFn }) };
}

/** The cached payload summaries a drained workspace holds, in a carrier-independent order. */
function cachedSummaries(root) {
  const store = createSemanticStore({ root });
  const index = store.readIndex();
  return index.index.entries
    .map((entry) => store.readObject(entry.objectId))
    .filter(Boolean)
    .map((object) => object.payload.summary)
    .sort();
}

/** The `batch` journal records of a run — the per-call ledger both carriers must fill identically. */
function batchRecords(root, runId) {
  return fs
    .readFileSync(warmupJournalFile(root, runId), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line))
    .filter((record) => record.t === "batch");
}

// ── A1: the default carrier is `claude-code`, and opting in is explicit ─────────────────────────
test("A1 DEFAULT PRESERVED — absent ⇒ claude-code, an unknown name is an error, and the default argv is unchanged", async () => {
  assert.equal(DEFAULT_WARMUP_TRANSPORT, "claude-code", "the production default is a NAMED constant");
  assert.equal(WARMUP_TRANSPORT_CLAUDE_CODE, "claude-code");
  assert.equal(WARMUP_TRANSPORT_HTTP_ANTHROPIC, "http-anthropic");

  // The resolver: absence ⇒ default; a known name ⇒ that name; a typo ⇒ ERROR (⛔ not "the default").
  assert.deepEqual(resolveWarmupTransport(undefined), { transport: "claude-code", error: null }, "no flag ⇒ the production default");
  assert.deepEqual(resolveWarmupTransport(""), { transport: "claude-code", error: null }, "an empty flag value is still absence");
  assert.deepEqual(resolveWarmupTransport("claude-code"), { transport: "claude-code", error: null });
  assert.deepEqual(resolveWarmupTransport("http-anthropic"), { transport: "http-anthropic", error: null }, "the direct carrier is reachable BY NAME");
  for (const bad of ["http", "direct", "HTTP-ANTHROPIC", true]) {
    const resolved = resolveWarmupTransport(bad);
    assert.equal(resolved.transport, null, `⛔ ${JSON.stringify(bad)} must not resolve to a carrier`);
    assert.match(resolved.error, /unknown transport/, "…and it says why, by name");
  }

  // The RUNNER ARGV the CLI spawns: the default shape carries NO `--transport` token at all (the
  // historical argv is byte-identical), and an explicit request appends the pair.
  const defaultArgv = buildWarmupRunnerArgv(["node", "runner.ts"], "/tmp/ws", "wsw-1");
  assert.deepEqual(defaultArgv, ["node", "runner.ts", "--warmup-drain", "wsw-1", "--root", path.resolve("/tmp/ws"), "--json"], "the default invocation is unchanged");
  assert.equal(defaultArgv.includes("--transport"), false, "⛔ the default carrier is the ABSENCE of the flag");
  const optedIn = buildWarmupRunnerArgv(["node", "runner.ts"], "/tmp/ws", "wsw-1", { transport: "http-anthropic" });
  assert.equal(optedIn[optedIn.indexOf("--transport") + 1], "http-anthropic", "an opt-in is carried to the child by name");
  assert.equal(optedIn[optedIn.length - 1], "--json", "…without disturbing the trailing flags");
  // …and a resume reads the opt-in back off the recorded argv (⛔ no silent downgrade on resume).
  assert.equal(transportFromRunnerArgv(optedIn), "http-anthropic");
  assert.equal(transportFromRunnerArgv(defaultArgv), null, "an argv with no flag inherits nothing");
  assert.equal(transportFromRunnerArgv(null), null);

  // A REAL drain through the DEFAULT carrier: `claude-code`, from a replay spawn (the argv is real,
  // the answer is a fixture — ⛔ never `replay` for this question: only an injected LAUNCHER is).
  const root = makeWorkspace("mbdt-default-");
  const spawnFn = replaySpawn();
  const { created, run } = drainOnce(root, makeWarmupDrainCallFn(root, { spawnFn }));
  assert.equal((await run()).state, "completed", "the default carrier drains the run");
  assert.ok(spawnFn.calls.length >= 1, "the claude-code carrier really built+spawned its argv");
  const argv = spawnFn.calls[0].argv;
  assert.equal(argv[argv.indexOf("-n") + 1], "quay-semantic-extractor", "the default carrier is the hardened launcher path");
  assert.equal(argv[argv.indexOf("--tools") + 1], "", "…unchanged: no tools");
  assert.equal(argv[argv.indexOf("--max-turns") + 1], "1", "…unchanged: one turn");
  const records = batchRecords(root, created.runId);
  assert.ok(records.length > 0);
  for (const record of records) assert.equal(record.provenance.transport, "claude-code", `batch record ${record.callId} names the default carrier`);
  assert.equal(readWarmupRun(root, created.runId).run.provenance.transport, "claude-code", "run.json names the default carrier");
});

// ── A2: one ask, two carriers — identical prompts, verdicts, retries and cached payloads ────────
test("A2 SAME ASK — both carriers send byte-identical prompts and yield identical verdicts, retries and payloads", async () => {
  // ── carrier 1: claude-code (default) ──
  const ccRoot = makeWorkspace("mbdt-parity-cc-");
  const spawnFn = replaySpawn();
  const ccRun = drainOnce(ccRoot, makeWarmupDrainCallFn(ccRoot, { spawnFn }));
  const ccOutcome = await ccRun.run();
  assert.equal(ccOutcome.state, "completed", `claude-code drain completed — ${ccOutcome.reason ?? ""}`);
  const ccPrompts = spawnFn.calls.map((call) => call.stdin);

  // ── carrier 2: http-anthropic (opt-in) ──
  const httpRoot = makeWorkspace("mbdt-parity-http-");
  const fetchFn = answeringFetch();
  const httpRun = drainOnce(httpRoot, makeWarmupDrainCallFn(httpRoot, { transport: "http-anthropic", fetchFn, httpEnv: DIRECT_ENV }));
  const httpOutcome = await httpRun.run();
  assert.equal(httpOutcome.state, "completed", `http-anthropic drain completed — ${httpOutcome.reason ?? ""}`);
  const httpPrompts = fetchFn.requests.map((request) => request.prompt);

  // (a) THE SAME PROMPT SEQUENCE — batch first, then one prompt per failed item. The direct carrier
  //     receives exactly what `buildBatchExtractionPrompt` produced for the same targets, because it
  //     is the SAME call site that builds it.
  assert.deepEqual(httpPrompts, ccPrompts, "both carriers received byte-identical prompt sequences");
  const targetById = new Map(ccRun.created.snapshot.targets.map((target) => [target.identity, target]));
  const firstBatchTargets = ccRun.created.snapshot.order.slice(0, 4).map((identity) => targetById.get(identity));
  assert.equal(
    ccPrompts[0],
    buildBatchExtractionPrompt(firstBatchTargets),
    "the FIRST prompt is `buildBatchExtractionPrompt`'s own output — the shared builder, ⛔ not a carrier-local copy",
  );

  // (b) THE SAME PER-ITEM VERDICTS AND SINGLE RETRIES: 4 sections in ONE batch, 2 unanswerable
  //     (one omitted, one blank summary) ⇒ 2 single-section retries, never a re-sent batch.
  const ccBatches = batchRecords(ccRoot, ccRun.created.runId);
  const httpBatches = batchRecords(httpRoot, httpRun.created.runId);
  assert.equal(ccPrompts.length, 3, `one batch + two single retries — got ${ccPrompts.length}`);
  assert.equal(httpPrompts.length, 3, `the direct carrier spends the same 3 calls — got ${httpPrompts.length}`);
  // A retry re-asks ONE section (its alias is re-numbered from `s1` inside its own request), and the
  // sections it re-asks are exactly the two the batch answer botched: the OMITTED `dod` and the
  // BLANK-summary `plan`. A batch re-send would show up here as a second four-section prompt.
  assert.deepEqual(ccPrompts.slice(1).map((prompt) => [...String(prompt).matchAll(/slot=(\S+)#/g)].map((m) => m[1])), [["dod"], ["plan"]], "the retries re-ask ONLY the two failed sections, one each");
  for (const prompt of ccPrompts.slice(1)) assert.equal(idsInPrompt(prompt).length, 1, "a retry request carries exactly ONE section");
  const kinds = (records) => records.map((record) => record.kind).sort();
  assert.deepEqual(kinds(httpBatches), kinds(ccBatches), "the same call kinds (batch + single) on both carriers");
  assert.equal(foldWarmupJournal(httpRoot, httpRun.created.runId).batches, foldWarmupJournal(ccRoot, ccRun.created.runId).batches, "same number of completed calls");

  // (c) THE SAME CACHED PAYLOADS — the parsed/validated extraction objects are carrier-independent.
  const ccSummaries = cachedSummaries(ccRoot);
  assert.equal(ccSummaries.length, 4, `all four sections were cached — got ${JSON.stringify(ccSummaries)}`);
  assert.deepEqual(cachedSummaries(httpRoot), ccSummaries, "the direct carrier cached byte-identical payloads");

  // (d) …and each carrier SAID which one carried it.
  assert.deepEqual([...new Set(ccBatches.map((r) => r.provenance.transport))], ["claude-code"]);
  assert.deepEqual([...new Set(httpBatches.map((r) => r.provenance.transport))], ["http-anthropic"]);
});

// ── A3: a 429 is a NAMED reading, spent ONCE, never a hidden retry loop ─────────────────────────
test("A3 NAMED 429 — a throttled direct call is `HTTP_429_RATE_LIMITED`, spent once, and the run is INCOMPLETE", async () => {
  const root = makeWorkspace("mbdt-429-");
  const throttled = [];
  const fetchFn = async (url, init) => {
    throttled.push({ url, init, body: JSON.parse(init.body) });
    return { status: 429, ok: false, text: async () => '{"type":"error","error":{"type":"rate_limit_error"}}' };
  };
  // maxAttempts: 1 — the drain's OWN attempt bound is the only retry policy there is.
  const { created, run } = drainOnce(root, makeWarmupDrainCallFn(root, { transport: "http-anthropic", fetchFn, httpEnv: DIRECT_ENV }), { maxAttempts: 1 });
  const outcome = await run();

  // ONE attempt ⇒ ONE request. The batch carried all four sections, and the carrier sent exactly one
  // request for it: ⛔ no in-carrier backoff loop exists — "retried until it works" would show up
  // here as a request count greater than the attempt count.
  assert.equal(throttled.length, 1, `one BATCH attempt = one request, none retried — got ${throttled.length}`);
  assert.deepEqual(idsInPrompt(throttled[0].body.messages[0].content), ["s1", "s2", "s3", "s4"], "the one request asked for all four sections");
  assert.equal(throttled[0].url, "http://direct.invalid/base/v1/messages", "the attempt went to the configured endpoint");
  assert.equal(outcome.state, "completed", "the run reached its terminal (with failures)");
  const status = warmupStatus(root, created.runId).document;
  assert.equal(status.completed, 0, "⛔ nothing was cached from a throttled call");
  assert.equal(status.failed, 4, "every section is a NAMED failure");
  assert.equal(status.coverage.complete, false, "⛔ an exhausted run never claims coverage");
  for (const record of batchRecords(root, created.runId)) assert.match(record.reason, /^HTTP_429_RATE_LIMITED/, `batch record names the throttle: ${record.reason}`);
  const ends = fs
    .readFileSync(warmupJournalFile(root, created.runId), "utf8")
    .split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line))
    .filter((record) => record.t === "attempt-end");
  assert.equal(ends.every((record) => record.outcome === "failed" && /^HTTP_429_RATE_LIMITED/.test(record.reason)), true, "the attempt ledger carries the named throttle, not a generic failure");

  // The carrier's own reading of one such call (the shape a caller can act on).
  const single = await createHttpAnthropicWarmupCallFn({ model: ROLE_MODEL, fetchFn, env: DIRECT_ENV })("PROMPT", { root, timeoutMs: 5_000, runId: created.runId, items: 1 });
  assert.equal(single.ok, false);
  assert.equal(single.status, 429, "the HTTP status is the carrier's own reading");
  assert.match(single.reason, /^HTTP_429_RATE_LIMITED: /);
  assert.equal(single.tokens, null, "⛔ no usage was reported ⇒ null, never zeros");
  assert.equal(single.transport, "http-anthropic");
});

// ── A4: a timeout is a NAMED reading with NO status, and the wall bound is really wired ─────────
test("A4 NAMED TIMEOUT — the call's own wall bound is an AbortSignal, and exceeding it names the bound", async () => {
  const seenSignals = [];
  const fetchFn = async (url, init) => {
    seenSignals.push(init.signal);
    const err = new Error("The operation was aborted due to timeout");
    err.name = "TimeoutError";
    throw err;
  };
  const call = await createHttpAnthropicWarmupCallFn({ model: ROLE_MODEL, fetchFn, env: DIRECT_ENV })("PROMPT", { root: "/tmp", timeoutMs: 4_242, runId: "wsw-x", items: 1 });

  assert.equal(seenSignals.length, 1);
  assert.ok(seenSignals[0] instanceof AbortSignal, "the per-call wall bound is carried on the request as a real AbortSignal");
  assert.equal(call.ok, false);
  assert.match(call.reason, /^HTTP_TIMEOUT_AFTER_4242MS: /, `the bound is named WITH its value — got ${call.reason}`);
  assert.equal(call.status, null, "⛔ no HTTP response existed ⇒ null, not a 0/500 sentinel");
  assert.equal(call.body, null, "⛔ a timeout never yields a body");
  assert.equal(call.tokens, null);

  // And through a drain: the timeout is a named failure on the ledger, not a silent item.
  const root = makeWorkspace("mbdt-timeout-");
  const { created, run } = drainOnce(root, makeWarmupDrainCallFn(root, { transport: "http-anthropic", fetchFn, httpEnv: DIRECT_ENV }), { callTimeoutMs: 4_242, maxAttempts: 1 });
  const outcome = await run();
  assert.equal(outcome.state, "completed");
  for (const record of batchRecords(root, created.runId)) assert.match(record.reason, /^HTTP_TIMEOUT_AFTER_4242MS/);
  assert.equal(warmupStatus(root, created.runId).document.coverage.complete, false);
});

// ── A5: exact token usage + transport on the call result, for BOTH carriers ─────────────────────
test("A5 EXACT USAGE — four exact token readings and the transport are on the call result, and a silent carrier reads null", async () => {
  const fetchFn = answeringFetch();
  const direct = await createHttpAnthropicWarmupCallFn({ model: ROLE_MODEL, fetchFn, env: DIRECT_ENV })("PROMPT-BODY", { root: "/tmp", timeoutMs: 5_000, runId: "wsw-x", items: 1 });

  // (a) the direct carrier's own reading
  assert.equal(direct.ok, true);
  assert.equal(direct.transport, "http-anthropic", "HOW the call was carried is on the result");
  assert.equal(direct.provenance.transport, "http-anthropic", "…and on the provenance the same result carries");
  assert.equal(direct.provenance.declaredModel, ROLE_MODEL, "the model the request NAMED is recorded");
  assert.equal(direct.usage.turns, 1, "one request/one completion is one turn");
  assert.deepEqual(direct.tokens, { inputTokens: 11, outputTokens: 22, cacheReadInputTokens: 33, cacheCreationInputTokens: 44 }, "the four EXACT token readings are the provider's own numbers");

  // The request is a real, well-formed Anthropic-format call (⛔ not a fixture-shaped shortcut).
  const request = fetchFn.requests[0];
  assert.equal(request.url, "http://direct.invalid/base/v1/messages", "the configured base URL + /v1/messages");
  assert.equal(request.headers["anthropic-version"], WARMUP_HTTP_ANTHROPIC_VERSION);
  assert.equal(request.headers["x-api-key"], "fixture-token", "the configured credential is sent");
  assert.equal(request.body.model, ROLE_MODEL, "the direct request NAMES its model — it never relies on a gateway default");
  assert.equal(request.body.max_tokens, DEFAULT_WARMUP_HTTP_MAX_TOKENS);
  assert.equal(request.body.messages[0].content, "PROMPT-BODY", "the prompt travels as the single user message");

  // (b) the claude-code carrier reads the SAME four keys off the launcher's own `result` event,
  //     through the SAME parser — so a run can compare carriers without translating two vocabularies.
  const stream = readModelStream(JSON.stringify({ type: "result", is_error: false, result: "ANSWER", usage: { input_tokens: 11, output_tokens: 22, cache_read_input_tokens: 33, cache_creation_input_tokens: 44 } }));
  assert.deepEqual(stream.tokens, direct.tokens, "both carriers report the same four readings from the same shape");
  assert.equal(readModelStream(JSON.stringify({ type: "result", is_error: false, result: "ANSWER" })).tokens, null, "⛔ a launcher that reported no usage reads null, never zeros");

  // (c) the drain's own result carries the transport too (what a caller of the seam sees).
  const root = makeWorkspace("mbdt-usage-");
  const ccSpawn = replaySpawn();
  const ccCall = makeWarmupDrainCallFn(root, { spawnFn: ccSpawn });
  const ccResult = await ccCall("PROMPT", { root, timeoutMs: 5_000, runId: "wsw-x", items: 1 });
  assert.equal(ccResult.transport, "claude-code", "a default-carrier call names its transport");
  assert.deepEqual(ccResult.tokens, { inputTokens: 11, outputTokens: 22, cacheReadInputTokens: 33, cacheCreationInputTokens: 44 }, "…and its exact usage, read off the stream");
});

// ── A6: configuration and body failures are their OWN named states ──────────────────────────────
test("A6 FAIL-CLOSED — a non-JSON 2xx, a missing base URL, a missing credential and an unresolved model are each named", async () => {
  const nonJson = await createHttpAnthropicWarmupCallFn({
    model: ROLE_MODEL,
    fetchFn: async () => ({ status: 200, ok: true, text: async () => "<html>not json</html>" }),
    env: DIRECT_ENV,
  })("P", { root: "/tmp", timeoutMs: 1_000, runId: "r", items: 1 });
  assert.equal(nonJson.ok, false, "⛔ a 2xx with an unparsable body is NOT an answer");
  assert.match(nonJson.reason, /^HTTP_BODY_NOT_JSON: /);
  assert.equal(nonJson.tokens, null);

  const emptyAnswer = await createHttpAnthropicWarmupCallFn({
    model: ROLE_MODEL,
    fetchFn: async () => ({ status: 200, ok: true, text: async () => JSON.stringify({ content: [], stop_reason: "max_tokens", usage: { input_tokens: 5, output_tokens: 0 } }) }),
    env: DIRECT_ENV,
  })("P", { root: "/tmp", timeoutMs: 1_000, runId: "r", items: 1 });
  assert.equal(emptyAnswer.ok, false);
  assert.match(emptyAnswer.reason, /^HTTP_EMPTY_ANSWER: .*stop_reason=max_tokens/, "a truncated empty answer says WHY, by name");

  const noBaseUrl = await createHttpAnthropicWarmupCallFn({ model: ROLE_MODEL, fetchFn: async () => assert.fail("must not send"), env: {} })("P", { root: "/tmp", timeoutMs: 1_000, runId: "r", items: 1 });
  assert.match(noBaseUrl.reason, /^HTTP_BASE_URL_UNRESOLVED: /, "no base URL is a named configuration failure");
  assert.equal(noBaseUrl.provenance.declaredModel, ROLE_MODEL, "…the job it was ABOUT is still recorded");

  const noAuth = await createHttpAnthropicWarmupCallFn({ model: ROLE_MODEL, fetchFn: async () => assert.fail("must not send"), env: { ANTHROPIC_BASE_URL: "http://direct.invalid" } })("P", { root: "/tmp", timeoutMs: 1_000, runId: "r", items: 1 });
  assert.match(noAuth.reason, /^HTTP_AUTH_UNRESOLVED: /);

  const noModel = await createHttpAnthropicWarmupCallFn({ model: null, fetchFn: async () => assert.fail("must not send"), env: DIRECT_ENV })("P", { root: "/tmp", timeoutMs: 1_000, runId: "r", items: 1 });
  assert.match(noModel.reason, /^HTTP_MODEL_UNRESOLVED: /);
  assert.equal(noModel.provenance, null, "⛔ an unresolved model records NO provenance — never `declaredModel: \"\"`");

  // The direct carrier's vocabulary is the profile-roles' own string (one spelling, not two).
  assert.equal(WARMUP_TRANSPORT_HTTP_ANTHROPIC, SEMANTIC_TRANSPORT_HTTP_ANTHROPIC);
});
