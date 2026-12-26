// @test-group engine
// quay-report-claude-map-reduce.test.mjs — the PRODUCTION model adapter for the full-history report
// (task gap-quay-report-claude-map-reduce-execution, AC1/AC4; GOAL-920 S3).
//
//   A  STDIN TRANSPORT   — the default production adapter resolves the REAL launcher (`launchArgv`)
//                          and puts the prompt on STDIN: `-p` is the argv's last element with no
//                          value, and the child receives exactly the prompt. (A prompt in argv hits
//                          Linux MAX_ARG_STRLEN; a map batch is far bigger than that.)
//   B  SERVED MODEL      — the served model is read off the stream (modelUsage → assistant.model →
//                          init.model) and kept APART from the `--model` alias in argv.
//   C  USAGE             — actual tokens when the launcher reports them; `null` + `source:"none"`
//                          when it does not (never a fabricated 0).
//   D  REJECTIONS        — five distinct terminals: NO_RESULT_EVENT, RESULT_IS_ERROR, MAX_TURNS,
//                          TRUNCATED, SCHEMA_INVALID. Each is its own reading, none is 「ok」.
//   E  ADAPTER           — the report-side adapter spawns the host with the prompt on stdin, parses
//                          its document, retries a failed shard (bounded), names the terminal when
//                          the retries are exhausted, and reports an unreadable host BY NAME.
//   H  REPAIR (AC3)      — a PARSE failure retries with a REPAIR prompt that names the failure and
//                          demands the position citation shape; the repaired answer is cached under
//                          the SAME inputKey; a repair that never converges stays a NAMED failure
//                          (never an empty claims array).
//   J  POSITION (AC4)    — a claim may cite its 0-based position instead of an id; an in-range
//                          position resolves to exactly the id the request named, an out-of-range
//                          position is a named CITATION_UNKNOWN (never clamped), and a FABRICATED
//                          id is corrected by the repair arm with the attempt on the ledger.
//   K  TWO PATHS (AC5)   — a transport failure (TIMEOUT) and a parse failure are classified by two
//                          independent functions; the timeout retries the SAME prompt, the parse
//                          failure retries the REPAIR prompt.
//   F  RESUME            — the shard cache is keyed by (snapshotId, kind, callId, prompt): a second
//                          run over the same snapshot REUSES every completed shard (`modelCalls:0`,
//                          `reusedShards:N`), a run over a DIFFERENT snapshot reuses nothing.
//   G  NO REAL MODEL     — every arm above injects its spawn/launcher; the production spawn is never
//                          reached by a test (the only spawn site in `report/` is the adapter).
//
// Run: node --test plugin/test/quay-report-claude-map-reduce.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

// `resolvePluginRoot()` deliberately resolves a LINKED WORKTREE to the MAIN checkout's `plugin/`
// (kernel path resolution, constraint ①), so a worktree run of this test would look for
// `report-model-host.ts` in a checkout that does not have it yet. Pin the kernel root to THIS
// checkout explicitly — the same `QUAY_PLUGIN_ROOT` seam the installed/hosted environments use
// (and the same one the report-length readings pin). Never left unset when the module resolves to
// the checkout under test.
if (!process.env.QUAY_PLUGIN_ROOT) process.env.QUAY_PLUGIN_ROOT = path.join(REPO_ROOT, "plugin");

const host = await import(mod("plugin/scripts/report-model-host.ts"));
const { runReportModelHost, buildReportModelArgv, parseReportModelStream, REPORT_MODEL_CALL_SCHEMA } = host;
const { launchArgv } = await import(mod("plugin/scripts/driver-runtime.ts"));
const adapter = await import(mod("packages/quay/src/report/report-model-call.ts"));
const {
  createReportModelCall,
  resolveReportModelHostArgv,
  parseHostAnswer,
  modelShardInputKey,
  REPORT_MODEL_HOST_SCRIPT,
  buildRepairPrompt,
  canonicalizeClaims,
  classifyTransportFailure,
  classifyAnswerDocument,
  needsRepairPrompt,
} = adapter;
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { buildTaskSemanticKeys, workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { createSemanticStore } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { readReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { RUN_STEPS } = await import(mod("packages/quay/src/report/run-store/types.ts"));
const { modelShardPath } = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { readModelShard } = await import(mod("packages/quay/src/report/run-store/model-shards.ts"));
const { readLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));

const createdDirs = [];
const tmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
};
process.on("exit", () => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});

// ── a synthetic launcher stream (the ONLY thing tests ever feed the parser) ────────────────────
const event = (obj) => JSON.stringify(obj);
function streamOf({ result, isError = false, subtype = "success", model = "v4.1flash", turns = 1, stop = "end_turn", usage, assistantModel = model }) {
  const lines = [
    event({ type: "system", subtype: "init", model, tools: [], session_id: "s1" }),
    event({ type: "assistant", message: { model: assistantModel, content: [{ type: "text", text: "thinking…" }], usage: { input_tokens: 10, output_tokens: 2 } } }),
    event({
      type: "result",
      subtype,
      is_error: isError,
      num_turns: turns,
      stop_reason: stop,
      duration_ms: 12,
      total_cost_usd: 0.5,
      result: result === undefined ? undefined : result,
      ...(usage === undefined ? {} : { usage }),
      ...(model === null ? {} : { modelUsage: { [model]: { outputTokens: 2 } } }),
      session_id: "s1",
    }),
  ];
  return lines.join("\n") + "\n";
}
const MAP_REQUEST = { callId: "batch-1", kind: "map", level: 0, prompt: "PROMPT-FOR-BATCH-1", maxOutputTokens: 100, maxTurns: 2, timeoutMs: 1_000, role: "task-worker" };
// A request the answer is allowed to cite: the adapter refuses (and never caches) an answer whose
// citations are not ids the request named.
const mapRequest = (id, prompt) => ({
  kind: "map", id, prompt, maxOutputTokens: 10,
  units: [{ unitId: "u1", citation: { taskId: "t", slot: "plan", occurrence: 0, sourceHash: "s", sectionKey: "k" }, state: "hit", text: "unit text" }],
});
const reduceRequest = (id, prompt) => ({
  kind: "reduce", id, level: 1, prompt, maxOutputTokens: 10,
  claims: [{ claimId: "item:abc", text: "a claim", citation: { taskId: "t", slot: "plan", occurrence: 0, sourceHash: "s", sectionKey: "k" } }],
});
const fakeRun = (stdout, { status = 0, stderr = "", error = null } = {}) => {
  const calls = [];
  const run = async (argv, opts) => {
    calls.push({ argv, opts });
    return { status, stdout, stderr, error };
  };
  return { run, calls };
};

test("A the default production adapter resolves launchArgv and sends the prompt on stdin", async () => {
  // `launch` is NOT injected ⇒ the PRODUCTION `launchArgv` reads this repo's profiles.yml.
  const { run, calls } = fakeRun(streamOf({ result: '{"claims":[{"text":"c1","unitId":"u1"}]}' }));
  const result = await runReportModelHost({ root: REPO_ROOT, request: MAP_REQUEST, run });
  assert.equal(calls.length, 1);
  const { argv, opts } = calls[0];
  assert.equal(argv[argv.length - 1], "-p", "-p must be the LAST element (prompt travels on stdin)");
  assert.equal(argv.filter((a) => a === "-p").length, 1, "exactly one -p");
  assert.equal(argv.includes(MAP_REQUEST.prompt), false, "the prompt must NEVER appear in argv");
  assert.equal(opts.stdinData, MAP_REQUEST.prompt, "the child receives exactly the prompt on stdin");
  assert.equal(argv.includes("--output-format"), true, "stream-json is required (only form that carries a result event)");
  assert.equal(argv[argv.indexOf("--output-format") + 1], "stream-json");
  assert.equal(argv.includes("--verbose"), true);
  assert.equal(argv[argv.indexOf("--max-turns") + 1], "2");
  assert.equal(argv[argv.indexOf("--tools") + 1], "", "no tools: the call must not act, only answer");
  assert.equal(argv.includes("--no-session-persistence"), true);
  // The real launcher profile resolved (not a synthetic one).
  assert.equal(argv[0], launchArgv("task-worker", "", REPO_ROOT, { promptViaStdin: true })[0]);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.claims, [{ text: "c1", unitId: "u1" }]);
  assert.equal(result.promptViaStdin, true);
});

test("B/C the served model comes off the stream (not the argv alias) and usage is a real reading or null", async () => {
  const okStream = streamOf({
    result: '{"claims":[{"text":"c1","unitId":"u1"}]}',
    model: "v4pro-served",
    usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 1 },
  });
  const { run } = fakeRun(okStream);
  const answered = await runReportModelHost({ root: REPO_ROOT, request: MAP_REQUEST, run, launchRoot: REPO_ROOT });
  assert.equal(answered.servedModel, "v4pro-served", "the served model is what the stream reported");
  assert.notEqual(answered.servedModel, answered.declaredModel, "alias and served model stay separate fields");
  assert.equal(answered.usage.actualTokens, 120, "input+output as reported");
  assert.equal(answered.usage.inputTokens, 100);
  assert.equal(answered.usage.outputTokens, 20);
  assert.equal(answered.usage.cacheReadInputTokens, 5);
  assert.equal(answered.usage.source, "launcher");

  // No usage anywhere ⇒ null + source:none. ⛔ NOT 0 (a fabricated reading).
  const noUsage = streamOf({ result: '{"claims":[{"text":"c1","unitId":"u1"}]}', usage: undefined });
  const none = await runReportModelHost({ root: REPO_ROOT, request: MAP_REQUEST, run: fakeRun(noUsage).run });
  assert.equal(none.ok, true);
  assert.equal(none.usage.actualTokens, null);
  assert.equal(none.usage.source, "none");
});

test("D five distinct rejections — missing result, is_error, max-turns, truncated, schema-invalid", () => {
  const good = '{"claims":[{"text":"c","unitId":"u1"}]}';
  // 1. No result event at all (even though assistant text exists).
  const noResult = [
    event({ type: "system", subtype: "init", model: "m" }),
    event({ type: "assistant", message: { content: [{ type: "text", text: good }] } }),
  ].join("\n");
  assert.equal(parseReportModelStream(noResult, { kind: "map", maxTurns: 2 }).terminal, "NO_RESULT_EVENT");
  // 2. is_error.
  assert.equal(parseReportModelStream(streamOf({ result: "boom", isError: true }), { kind: "map", maxTurns: 2 }).terminal, "RESULT_IS_ERROR");
  // 3. max turns (both the subtype and the count are accepted readings).
  assert.equal(parseReportModelStream(streamOf({ result: "x", isError: true, subtype: "error_max_turns" }), { kind: "map", maxTurns: 2 }).terminal, "MAX_TURNS");
  assert.equal(parseReportModelStream(streamOf({ result: good, turns: 5 }), { kind: "map", maxTurns: 2 }).terminal, "MAX_TURNS");
  // 4. truncated: a max_tokens stop, and an unterminated JSON object.
  assert.equal(parseReportModelStream(streamOf({ result: good, stop: "max_tokens" }), { kind: "map", maxTurns: 2 }).terminal, "TRUNCATED");
  assert.equal(parseReportModelStream(streamOf({ result: '{"claims":[{"text":"cut"' }), { kind: "map", maxTurns: 2 }).terminal, "TRUNCATED");
  // 5. schema-invalid: no claims array / no id / empty text / not JSON at all.
  assert.equal(parseReportModelStream(streamOf({ result: '{"answer":"nope"}' }), { kind: "map", maxTurns: 2 }).terminal, "SCHEMA_INVALID");
  assert.equal(parseReportModelStream(streamOf({ result: '{"claims":[{"text":"c"}]}' }), { kind: "map", maxTurns: 2 }).terminal, "SCHEMA_INVALID");
  assert.equal(parseReportModelStream(streamOf({ result: '{"claims":[{"text":"  ","unitId":"u1"}]}' }), { kind: "map", maxTurns: 2 }).terminal, "SCHEMA_INVALID");
  assert.equal(parseReportModelStream(streamOf({ result: "no json here" }), { kind: "map", maxTurns: 2 }).terminal, "PAYLOAD_NOT_JSON");
  // A reduce answer must cite claimId, not unitId.
  assert.equal(parseReportModelStream(streamOf({ result: '{"claims":[{"text":"c","unitId":"u1"}]}' }), { kind: "reduce", maxTurns: 2 }).terminal, "SCHEMA_INVALID");
  // And every rejection carries a REASON (never a bare false).
  const rejected = parseReportModelStream(streamOf({ result: "{}" }), { kind: "map", maxTurns: 2 });
  assert.equal(rejected.terminal, "SCHEMA_INVALID");
  assert.equal(typeof rejected.reason, "string");
});

test("E the adapter spawns the host with the prompt on stdin, retries a failed shard, and names the terminal", async () => {
  const root = tmp("rep-claude-adapter-");
  const okAnswer = {
    schema: REPORT_MODEL_CALL_SCHEMA, ok: true, callId: "batch-1", kind: "map", level: 0,
    claims: [{ text: "c1", unitId: "u1" }], servedModel: "v4.1flash", declaredModel: "v4.1flash",
    usage: { actualTokens: 42, inputTokens: 40, outputTokens: 2, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.1, source: "launcher" },
    turns: 1, stopReason: "end_turn", terminal: "ok", reason: null, launcher: "claude-fjdac",
    argv: ["claude-fjdac", "-p"], promptChars: 19, promptViaStdin: true, wallMs: 5, stdoutBytes: 10, stderrTail: null,
  };
  const failedAnswer = { ...okAnswer, ok: false, claims: [], terminal: "SCHEMA_INVALID", reason: "a claim entry has no text" };
  const records = [];
  let attempt = 0;
  const spawn = async (argv, opts) => {
    attempt += 1;
    // arm 1: first attempt fails, second succeeds (bounded retry).
    if (attempt === 1) return { status: 0, stdout: JSON.stringify(failedAnswer), stderr: "", error: null };
    return { status: 0, stdout: JSON.stringify(okAnswer), stderr: "", error: null };
  };
  const { call } = createReportModelCall({
    root, snapshotId: "snap:aaa", hostArgv: ["/fake/node", "/fake/report-model-host.ts"], spawn,
    shardCache: false, onRecord: (r) => records.push(r), limits: { retries: 1, retryBackoffMs: 1 }, sleep: async () => {},
  });
  const request = mapRequest("batch-1", "P");
  const answer = await call(request);
  assert.equal(attempt, 2, "one retry after the failed attempt");
  assert.equal(answer.claims.length, 1);
  assert.equal(answer.invocations, 1, "the ANSWER's invocation count is the successful call");
  assert.equal(answer.attempts, 2);
  assert.equal(records.length, 2, "every attempt is recorded");
  assert.deepEqual(records.map((r) => r.status), ["failed", "ok"]);
  assert.equal(records[0].terminal, "SCHEMA_INVALID");
  assert.equal(records[0].attempt, 1);
  assert.equal(records[1].attempt, 2);
  assert.equal(records[1].actualTokens, 42);
  assert.equal(records[1].servedModel, "v4.1flash");

  // The SPAWN received the prompt on stdin and the plan identity in argv.
  const seen = [];
  const spySpawn = async (argv, opts) => { seen.push({ argv, opts }); return { status: 0, stdout: JSON.stringify({ ...okAnswer, callId: "batch-2" }), stderr: "", error: null }; };
  const { call: call2 } = createReportModelCall({ root, snapshotId: "snap:aaa", hostArgv: ["/fake/node", "/fake/host.ts"], spawn: spySpawn, shardCache: false });
  await call2(mapRequest("batch-2", "PROMPT-2"));
  assert.equal(seen[0].opts.stdinData, "PROMPT-2", "prompt on stdin");
  assert.equal(seen[0].argv.includes("PROMPT-2"), false, "prompt never in argv");
  assert.equal(seen[0].argv[seen[0].argv.indexOf("--call-id") + 1], "batch-2");
  assert.equal(seen[0].argv[seen[0].argv.indexOf("--kind") + 1], "map");
  assert.equal(seen[0].argv[seen[0].argv.indexOf("--root") + 1], root);

  // Retries exhausted ⇒ the SAME named terminal is thrown (a failure a caller can attribute).
  const alwaysBad = async () => ({ status: 0, stdout: JSON.stringify(failedAnswer), stderr: "", error: null });
  const { call: call3 } = createReportModelCall({ root, snapshotId: "snap:aaa", hostArgv: ["/fake/node", "/fake/host.ts"], spawn: alwaysBad, shardCache: false, limits: { retries: 0 }, sleep: async () => {} });
  await assert.rejects(() => call3(mapRequest("batch-9", "P")), /failed after 1 attempt\(s\): SCHEMA_INVALID/);

  // A host that prints nothing parseable is HOST_UNREADABLE, never an empty answer.
  const silent = async () => ({ status: 0, stdout: "not json at all", stderr: "oops", error: null });
  const { call: call4 } = createReportModelCall({ root, snapshotId: "snap:aaa", hostArgv: ["/fake/node", "/fake/host.ts"], spawn: silent, shardCache: false, limits: { retries: 0 }, sleep: async () => {} });
  await assert.rejects(() => call4(mapRequest("batch-10", "P")), /HOST_UNREADABLE/);
  assert.equal(parseHostAnswer("not json"), null);
  assert.equal(parseHostAnswer(JSON.stringify(okAnswer)).callId, "batch-1");

  // An unavailable host fails closed BY NAME (it never silently degrades into a deterministic run).
  const { call: noHost } = createReportModelCall({ root, snapshotId: "snap:aaa", hostArgv: null, hostUnavailableReason: "host not found (test)", spawn, shardCache: false });
  await assert.rejects(() => noHost(mapRequest("b", "P")), /host not found/);
});

/** A host answer document, in exactly the shape `report-model-host.ts` prints (one per process). */
function hostAnswer(callId, overrides = {}) {
  return {
    schema: REPORT_MODEL_CALL_SCHEMA, ok: true, callId, kind: "map", level: 0,
    claims: [], servedModel: "v4.1flash", declaredModel: "v4.1flash",
    usage: { actualTokens: 7, inputTokens: 5, outputTokens: 2, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0, source: "launcher" },
    turns: 1, stopReason: "end_turn", terminal: "ok", reason: null, launcher: "claude-fjdac",
    argv: ["claude-fjdac", "-p"], promptChars: 1, promptViaStdin: true, wallMs: 1, stdoutBytes: 1, stderrTail: null,
    ...overrides,
  };
}

test("H a PARSE failure is repaired by a prompt that NAMES it, and the repaired answer is cached under the SAME inputKey", async () => {
  const root = tmp("rep-claude-repair-");
  const request = mapRequest("batch-7", "P-ORIGINAL");
  // The production failure this arm reproduces, verbatim (run rep-20261220T053015Z-4184f5).
  const rejected = hostAnswer("batch-7", { ok: false, terminal: "SCHEMA_INVALID", reason: "the payload has no `claims` array" });
  const repaired = hostAnswer("batch-7", { claims: [{ text: "repaired claim", unitIndex: 0 }] });
  const sent = [];
  const spawn = async (_argv, opts) => {
    sent.push(opts.stdinData);
    return { status: 0, stdout: JSON.stringify(sent.length === 1 ? rejected : repaired), stderr: "", error: null };
  };
  const records = [];
  const { call } = createReportModelCall({
    root, snapshotId: "snap:repair", hostArgv: ["/fake/node", "/fake/host.ts"], spawn,
    onRecord: (r) => records.push(r), limits: { retries: 1, retryBackoffMs: 1 }, sleep: async () => {},
  });
  const answer = await call(request);

  // ── ① the repair changes the INPUT and names the failure ──
  assert.equal(sent[0], "P-ORIGINAL", "attempt 1 sends the planned prompt verbatim");
  assert.notEqual(sent[1], sent[0], "the repair attempt MUST change the input — a byte-identical re-ask reproduces the same payload (measured three times at offset 41243)");
  assert.match(sent[1], /^P-ORIGINAL\n\n---\nREPAIR REQUEST \(attempt 2\)/);
  assert.match(sent[1], /SCHEMA_INVALID: the payload has no `claims` array/, "the failure is carried into the repair BY NAME");
  assert.match(sent[1], /"unitIndex":number/, "the repair demands the POSITION citation shape");

  // ── ② the position shape resolved to the id the REQUEST named (not a neighbour, not a guess) ──
  assert.deepEqual(answer.claims, [{ text: "repaired claim", unitId: "u1" }]);

  // ── ③ every attempt is on the ledger, and the repair attempt records what it actually sent ──
  assert.equal(answer.attempts, 2);
  assert.deepEqual(records.map((r) => `${r.attempt}:${r.terminal}`), ["1:SCHEMA_INVALID", "2:ok"]);
  assert.equal(records[1].promptChars, sent[1].length, "the repair attempt records the prompt it really sent");
  assert.equal(records[1].promptChars > records[0].promptChars, true, "the repair block is visible in the reading");

  // ── ④ the RESUME KEY is the REQUEST's prompt ⇒ the repaired answer is reusable next run ──
  const inputKey = modelShardInputKey("snap:repair", request);
  assert.equal(fs.existsSync(modelShardPath(root, "snap:repair", inputKey)), true, "the repaired answer is cached under the request's own inputKey");
  assert.deepEqual(readModelShard(root, "snap:repair", inputKey).record.claims, [{ text: "repaired claim", unitId: "u1" }]);
  const second = createReportModelCall({ root, snapshotId: "snap:repair", hostArgv: ["/fake/node", "/fake/host.ts"], spawn, sleep: async () => {} });
  const resumed = await second.call(request);
  assert.equal(resumed.reused, true, "a second run over the same snapshot reuses the repaired shard");
  assert.equal(second.ledger.invocations, 0, "⛔ no launcher call is spent re-deriving a repaired answer");
});

test("H2 a repair that never converges stays a NAMED failure — never an empty claims array", async () => {
  const root = tmp("rep-claude-repair-fail-");
  let n = 0;
  const spawn = async () => {
    n += 1;
    return {
      status: 0,
      stdout: JSON.stringify(hostAnswer("batch-8", { ok: false, terminal: "PAYLOAD_UNPARSEABLE", reason: "the JSON object does not parse: Expected ',' or '}' after property value in JSON at position 41243" })),
      stderr: "", error: null,
    };
  };
  const { call } = createReportModelCall({
    root, snapshotId: "snap:bad", hostArgv: ["/fake/node", "/fake/h.ts"], spawn,
    shardCache: false, limits: { retries: 2, retryBackoffMs: 1 }, sleep: async () => {},
  });
  await assert.rejects(
    () => call(mapRequest("batch-8", "P")),
    (e) => {
      // The terminal AND the reason survive: a caller can attribute the failure without reading a log.
      assert.match(e.message, /failed after 3 attempt\(s\): PAYLOAD_UNPARSEABLE: the JSON object does not parse/);
      return true;
    },
  );
  assert.equal(n, 3, "bounded: retries=2 ⇒ 3 attempts, then it stops");
});

test("J a claim cites its 0-based POSITION; an out-of-range position is a NAMED rejection, never a clamp", async () => {
  const request = mapRequest("batch-pos", "P");
  // positive arm: every in-range position resolves to exactly the id the request named
  const legal = canonicalizeClaims(
    [{ text: "a", unitIndex: 0 }, { text: "b", unitIndex: 1 }],
    { ...request, units: [...request.units, { unitId: "u2", citation: {}, state: "hit", text: "t2" }] },
  );
  assert.equal(legal.reason, null);
  assert.deepEqual(legal.claims.map((c) => c.unitId), ["u1", "u2"]);
  // negative arm: out of range ⇒ NAMED, and NOT clamped onto the nearest unit
  const outOfRange = canonicalizeClaims([{ text: "a", unitIndex: 9 }], request);
  assert.deepEqual(outOfRange.claims, []);
  assert.match(outOfRange.reason, /unitIndex 9 is outside 0\.\.0 \(the 1 unit\(s\) this request named\)/);
  // an answer with neither shape is named, never an empty claim
  assert.match(canonicalizeClaims([{ text: "a" }], request).reason, /no unitId and no unitIndex/);
  // the legacy ID shape still resolves (the shard cache replays ids)
  assert.deepEqual(canonicalizeClaims([{ text: "a", unitId: "u1" }], request).claims, [{ text: "a", unitId: "u1" }]);
  // reduce claims cite claimId/claimIndex with the prompt's own `item:` prefix
  const reduce = reduceRequest("reduce-1", "P");
  assert.equal(canonicalizeClaims([{ text: "a", claimIndex: 0 }], reduce).claims[0].claimId, "item:abc");
  assert.match(canonicalizeClaims([{ text: "a", claimIndex: 3 }], reduce).reason, /claimIndex 3 is outside 0\.\.0/);
});

test("J2 a FABRICATED unitId is corrected by the repair arm, and the fabricated attempt stays on the ledger", async () => {
  const root = tmp("rep-claude-fabricated-");
  const request = mapRequest("batch-fab", "P");
  // The production failure, verbatim (2 of 14 in the 2026-12-20 corpus): the model invented an id.
  const fabricated = hostAnswer("batch-fab", { claims: [{ text: "made up", unitId: "codex-stage1-live-proof-check|ac#4" }] });
  const corrected = hostAnswer("batch-fab", { claims: [{ text: "made up", unitIndex: 0 }] });
  const sent = [];
  const records = [];
  const spawn = async (_argv, opts) => {
    sent.push(opts.stdinData);
    return { status: 0, stdout: JSON.stringify(sent.length === 1 ? fabricated : corrected), stderr: "", error: null };
  };
  const { call } = createReportModelCall({ root, snapshotId: "snap:fab", hostArgv: ["/fake/node", "/h.ts"], spawn, shardCache: false, onRecord: (r) => records.push(r), limits: { retries: 1, retryBackoffMs: 1 }, sleep: async () => {} });
  const answer = await call(request);
  // The fabricated id is CORRECTED to an id this request named — by POSITION, which cannot invent one.
  assert.deepEqual(answer.claims, [{ text: "made up", unitId: "u1" }]);
  // The reading is kept: attempt 1 is a failed CITATION_UNKNOWN naming the fabricated id.
  assert.equal(records[0].status, "failed");
  assert.equal(records[0].terminal, "CITATION_UNKNOWN");
  assert.match(records[0].reason, /unitId "codex-stage1-live-proof-check\|ac#4" is not an id this request named/);
  assert.equal(records[1].status, "ok");
});

test("K TIMEOUT and parseability are TWO independent paths — a timeout retries the SAME prompt, a parse failure the repair prompt", async () => {
  // ── transport path: the child never produced a document ──
  const timeoutRoot = tmp("rep-claude-timeout-");
  const timeoutRecords = [];
  const timeoutPrompts = [];
  const timeoutSpawn = async (_argv, opts) => {
    timeoutPrompts.push(opts.stdinData);
    return { status: null, stdout: "", stderr: "", error: new Error("the report model host exceeded 300000ms (SIGKILL)") };
  };
  const { call: timeoutCall } = createReportModelCall({ root: timeoutRoot, snapshotId: "snap:t", hostArgv: ["/fake/node", "/h.ts"], spawn: timeoutSpawn, shardCache: false, onRecord: (r) => timeoutRecords.push(r), limits: { retries: 1, retryBackoffMs: 1 }, sleep: async () => {} });
  await assert.rejects(() => timeoutCall(mapRequest("batch-t", "P-TIMEOUT")), /TIMEOUT/);
  assert.equal(timeoutPrompts[0], "P-TIMEOUT");
  assert.equal(timeoutPrompts[1], "P-TIMEOUT", "⛔ a TIMEOUT is NOT a payload defect: the SAME prompt is retried (repairing the text would hide a load fact)");
  assert.equal(timeoutRecords.every((r) => r.terminal === "TIMEOUT"), true);
  assert.equal(timeoutRecords.every((r) => r.actualTokens === null), true, "a timed-out attempt reports NO token usage (the launcher never answered)");

  // ── parse path: a document exists and its payload is unusable ──
  const parsePrompts = [];
  const parseSpawn = async (_argv, opts) => {
    parsePrompts.push(opts.stdinData);
    return { status: 0, stdout: JSON.stringify(hostAnswer("batch-p", { ok: false, terminal: "SCHEMA_INVALID", reason: "the payload has no `claims` array" })), stderr: "", error: null };
  };
  const { call: parseCall } = createReportModelCall({ root: tmp("rep-claude-parse-"), snapshotId: "snap:p", hostArgv: ["/fake/node", "/h.ts"], spawn: parseSpawn, shardCache: false, limits: { retries: 1, retryBackoffMs: 1 }, sleep: async () => {} });
  await assert.rejects(() => parseCall(mapRequest("batch-p", "P-PARSE")), /SCHEMA_INVALID/);
  assert.equal(parsePrompts[1] !== "P-PARSE", true, "a parse failure retries a REPAIRED prompt");
  assert.match(parsePrompts[1], /REPAIR REQUEST/);

  // ── the classifiers themselves are the two paths, and neither masks the other ──
  assert.deepEqual(classifyTransportFailure(null), null, "a produced document is NOT a transport failure");
  assert.equal(classifyTransportFailure(new Error("spawn timeout after 300000ms (SIGKILL)")).terminal, "TIMEOUT");
  assert.equal(classifyTransportFailure(new Error("spawn ENOENT")).terminal, "SPAWN_ERROR");
  assert.deepEqual(classifyAnswerDocument(hostAnswer("c"), 1, 0), { terminal: "ok", reason: null });
  assert.equal(classifyAnswerDocument(hostAnswer("c", { terminal: "SCHEMA_INVALID", reason: "r" }), 1, 0).terminal, "SCHEMA_INVALID");
  assert.match(classifyAnswerDocument(null, 0, 3).reason, /printed no quay-report-model-call\/v1 document/);
  assert.equal(needsRepairPrompt("TIMEOUT"), false);
  assert.equal(needsRepairPrompt("SCHEMA_INVALID"), true);
  // ⛔ the repair prompt carries the ORIGINAL prompt verbatim (the same units are being answered)
  assert.equal(buildRepairPrompt(mapRequest("b", "ORIGINAL"), { attempt: 2, terminal: "SCHEMA_INVALID", reason: "r" }).startsWith("ORIGINAL\n\n---\n"), true);
});


test("F the shard cache is the resume key: same snapshot reuses, a different snapshot reuses nothing", async () => {
  const root = tmp("rep-claude-resume-");
  const okAnswer = (callId) => ({
    schema: REPORT_MODEL_CALL_SCHEMA, ok: true, callId, kind: "map", level: 0,
    claims: [{ text: `claim for ${callId}`, unitId: "u1" }], servedModel: "v4.1flash", declaredModel: "v4.1flash",
    usage: { actualTokens: 7, inputTokens: 5, outputTokens: 2, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0, source: "launcher" },
    turns: 1, stopReason: "end_turn", terminal: "ok", reason: null, launcher: "claude-fjdac",
    argv: ["claude-fjdac", "-p"], promptChars: 1, promptViaStdin: true, wallMs: 1, stdoutBytes: 1, stderrTail: null,
  });
  const counts = new Map();
  const spawn = async (argv) => {
    const id = argv[argv.indexOf("--call-id") + 1];
    counts.set(id, (counts.get(id) ?? 0) + 1);
    return { status: 0, stdout: JSON.stringify(okAnswer(id)), stderr: "", error: null };
  };
  const request = mapRequest("batch-1", "SAME-PROMPT");
  const first = createReportModelCall({ root, snapshotId: "snap:one", hostArgv: ["/fake/node", "/h"], spawn, sleep: async () => {} });
  const a1 = await first.call(request);
  assert.equal(a1.reused, false);
  assert.equal(a1.invocations, 1);
  assert.equal(counts.get("batch-1"), 1);

  const second = createReportModelCall({ root, snapshotId: "snap:one", hostArgv: ["/fake/node", "/h"], spawn, sleep: async () => {} });
  const a2 = await second.call(request);
  assert.equal(a2.reused, true, "the same (snapshot, kind, callId, prompt) is a cache hit");
  assert.equal(a2.invocations, 0, "a reused shard is NOT a model call");
  assert.deepEqual(a2.claims, a1.claims);
  assert.equal(counts.get("batch-1"), 1, "the launcher was NOT spawned again");
  assert.equal(second.ledger.reusedShards, 1);
  assert.equal(second.ledger.invocations, 0);

  // A different snapshot ⇒ a different key ⇒ the shard is re-called.
  const third = createReportModelCall({ root, snapshotId: "snap:two", hostArgv: ["/fake/node", "/h"], spawn, sleep: async () => {} });
  const a3 = await third.call(request);
  assert.equal(a3.reused, false);
  assert.equal(counts.get("batch-1"), 2);
  assert.notEqual(modelShardInputKey("snap:one", request), modelShardInputKey("snap:two", request));
});

// ── the report service through the production adapter (fake spawn, REAL adoption path) ────────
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

function workspace(tasks) {
  const root = tmp("rep-claude-ws-");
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

/** A spawn that answers the host protocol correctly for every shard it is asked about. */
function okSpawn() {
  const seen = [];
  const spawn = async (argv, opts) => {
    const callId = argv[argv.indexOf("--call-id") + 1];
    const kind = argv[argv.indexOf("--kind") + 1];
    const prompt = opts.stdinData;
    seen.push({ callId, kind, prompt, argv });
    // Answer in the request's own schema: map cites unit ids, reduce cites claim ids. The ids are
    // re-derived from the prompt the adapter sent (the SAME text the model would have read).
    const ids = [...prompt.matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1]);
    const claims = ids.map((id, i) => (kind === "map" ? { text: `model claim ${i} of ${callId}`, unitId: id } : { text: `model merge ${i} of ${callId}`, claimId: id }));
    const answer = {
      schema: REPORT_MODEL_CALL_SCHEMA, ok: true, callId, kind, level: kind === "map" ? 0 : 1,
      claims, servedModel: "v4.1flash", declaredModel: "v4.1flash",
      usage: { actualTokens: 11, inputTokens: 10, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUsd: 0.01, source: "launcher" },
      turns: 1, stopReason: "end_turn", terminal: "ok", reason: null, launcher: "claude-fjdac",
      argv, promptChars: prompt.length, promptViaStdin: true, wallMs: 1, stdoutBytes: 1, stderrTail: null,
    };
    return { status: 0, stdout: JSON.stringify(answer), stderr: "", error: null };
  };
  return { spawn, seen };
}

test("F2 the service runs the REAL adapter shape: modelCalls>0, served model + usage recorded, then a resume run reuses every shard", async () => {
  const tasks = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  const { root, ns } = workspace(tasks);
  const limits = { timeoutMs: 5_000, maxTurns: 2, concurrency: 2, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 };
  const hostResolution = resolveReportModelHostArgv();
  assert.equal(hostResolution.argv !== null, true, `the production host must resolve: ${hostResolution.reason ?? ""}`);
  assert.equal(hostResolution.path.endsWith(REPORT_MODEL_HOST_SCRIPT), true);
  const first = okSpawn();
  const prepared = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-model-1", synthesis: { source: "model", role: "task-worker", limits } });
  const result = await executeReportRun({ root, runId: prepared.runId, spawn: first.spawn, sleep: async () => {}, hostArgv: ["/fake/node", "/fake/host.ts"] });
  assert.equal(result.run.phase, "succeeded", result.error);
  assert.equal(result.run.progress.modelCalls > 0, true, "the production adapter made real (spawned) calls");
  assert.equal(result.run.progress.modelCalls, first.seen.length);
  assert.equal(result.report.modelSynthesis.source, "model");
  assert.equal(result.report.modelSynthesis.servedModel, "v4.1flash");
  assert.equal(result.report.modelSynthesis.actualTokens > 0, true);
  assert.equal(result.report.modelSynthesis.planCalls, result.run.progress.mapBatches + result.run.progress.reduceLevels);
  assert.equal(result.report.claims.every((c) => c.source === "model"), true, "the model's claims are what the report carries");
  assert.equal(result.run.modelCalls.length >= result.run.progress.modelCalls, true, "every attempt is on the manifest");
  assert.equal(result.run.modelCalls.every((r) => r.promptChars > 0 && r.startedAt && r.endedAt), true, "prompt chars + attempt bounds recorded");

  // ── the phase ledger is a STARTED/COMPLETED PAIR per phase (task gap-ac1009) ──────────────
  const recorded = result.run.phases.map((p) => `${p.phase}#${p.attempt}:${p.status ?? "completed"}`).sort();
  const expected = [...RUN_STEPS].flatMap((step) => [`${step}#1:started`, `${step}#1:completed`]).sort();
  assert.deepEqual(recorded, expected, "every phase is recorded when it STARTS and when it COMPLETES, one attempt each");
  assert.equal(result.run.recovery, null, "a plain run carries NO recovery record");
  assert.equal(result.run.executorPid, null, "a terminal run names no executor");

  // ── the resume run: same snapshot ⇒ every shard is reused, ZERO launcher calls ──
  const second = okSpawn();
  const prepared2 = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-model-2", synthesis: { source: "model", role: "task-worker", limits } });
  const resumed = await executeReportRun({ root, runId: prepared2.runId, spawn: second.spawn, sleep: async () => {}, hostArgv: ["/fake/node", "/fake/host.ts"] });
  assert.equal(resumed.run.phase, "succeeded", resumed.error);
  assert.equal(second.seen.length, 0, "a retry over the SAME snapshot calls NO shard twice");
  assert.equal(resumed.run.progress.modelCalls, 0, "⛔ a reused shard is not a model call");
  assert.equal(resumed.run.progress.reusedShards, resumed.report.modelSynthesis.planCalls);
  assert.equal(resumed.report.modelSynthesis.reusedShards, resumed.report.modelSynthesis.planCalls);
  assert.equal(resumed.report.modelSynthesis.source, "model", "the report is still model synthesis (it came from model answers)");
  // The cached calls' own usage travels with the answers: a resumed run must not read as
  // 「the launcher reported nothing」 for calls that were already paid for.
  assert.equal(resumed.report.usage.unavailable, false);
  assert.equal(resumed.report.usage.actual > 0, true, `resumed usage actual=${resumed.report.usage.actual}`);
});

test("G a model run whose launcher host is unavailable FAILS by name (never a silent deterministic report)", async () => {
  const tasks = [task("gap-a", CONTRACT_BODY)];
  const { root, ns } = workspace(tasks);
  const limits = { timeoutMs: 5_000, maxTurns: 2, concurrency: 1, retries: 0, maxWallMs: 60_000, retryBackoffMs: 1 };
  const prepared = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-model-nohost", synthesis: { source: "model", role: "task-worker", limits } });
  const result = await executeReportRun({ root, runId: prepared.runId, hostArgv: null, sleep: async () => {} });
  assert.equal(result.run.phase, "failed");
  assert.match(result.run.error, /report model host is not available/);
  assert.equal(readReport(root, prepared.runId).state, "absent", "no report is written");
  assert.equal(readLatest(root).state, "absent", "the latest pointer is untouched");
  // The run's synthesis plan is still recorded — a reader can see what was asked for.
  assert.equal(readRun(root, prepared.runId).run.synthesis.source, "model");
});
