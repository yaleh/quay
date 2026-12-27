// @test-group engine
// model-batch-token-provenance.test.mjs — task gap-model-batch-token-provenance (AC-1085, GOAL-929).
//
// WHAT THIS FILE PROVES (each arm names the claim it settles):
//   A1 EXACT PER-CALL LEDGER — every spent call writes ITS OWN four token/cache readings and the
//                              `transport` that carried it on its `batch` journal line, and the two
//                              carriers' readings stay DISTINCT (a run that swapped carriers cannot
//                              be read as one carrier's spend).
//   A2 STATUS EXPOSES THEM   — the operator's carrier (`semantic warmup status`, plus the `run.json`
//                              head behind it) publishes the four readings, the transport(s) and the
//                              price provenance: the numbers a bill reconciliation needs are where
//                              the operator already looks.
//   A3 NULL, WITH A REASON   — a carrier that reports no token usage reads `null` for all four
//                              (⛔ never 0), and a carrier that reports only SOME components reads
//                              `null` for the rest WITH a reason naming each gap — and a component
//                              only some calls reported says its sum is a LOWER BOUND.
//   A4 COST IS LABELLED      — the Claude Code launcher's `total_cost_usd` is recorded and labelled
//                              `claude-code-total-cost-usd` (a CLIENT-side fallback estimate for the
//                              alias, ⛔ not the served provider's price), while the direct carrier
//                              reports no money at all ⇒ `unreported`, `costUsd: null`, `priceUnit:
//                              null` — ⛔ never `0 usd`.
//   A5 SAME VOCABULARY, ROUND MANIFEST — the task-semantic round manifest carries the same token and
//                              price reading, so the two model-batch planes do not speak two dialects.
//
// ⛔ ZERO real model calls: the Claude Code carrier is a replay `spawnFn` (the argv is REAL) and the
// direct carrier is an injected `fetchFn` (the request is BUILT for real). A5's replay is the
// routine's own `spawnFn` seam. A real smoke call is the task's DoD evidence, never a test input.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROUTINE_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-routine.ts");
const WARMUP_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "cli", "semantic-warmup.ts");
const CARRIERS_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "core", "semantic-warmup-carriers.ts");
const MANIFEST_MODULE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-manifest.ts");

const { makeWarmupDrainCallFn } = await import(pathToFileURL(ROUTINE_MODULE).href);
const { runTaskSemanticRound } = await import(pathToFileURL(ROUTINE_MODULE).href);
const { createWarmupRun, runWarmupDrain, warmupStatus, readWarmupRun, warmupJournalFile } = await import(
  pathToFileURL(WARMUP_MODULE).href
);
const { WARMUP_TOKEN_FIELDS, tokenReadingOf, addTokenUsage, mergePriceSource } = await import(
  pathToFileURL(CARRIERS_MODULE).href
);
const { TASK_SEMANTIC_MANIFEST_REL } = await import(pathToFileURL(MANIFEST_MODULE).href);

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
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

const ROLE_MODEL = "v4.1flash-anthropic";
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

/**
 * The REAL readings this task came from (AC-1085 origin): one ten-section DIRECT call measured
 * 16,564 input + 1,536 cache-read + 2,530 output. Deliberately different from the launcher's own
 * numbers below, so 「the two carriers are distinct」 is a falsifiable claim rather than two copies
 * of one fixture.
 */
const DIRECT_USAGE = { input_tokens: 16_564, output_tokens: 2_530, cache_read_input_tokens: 1_536 };
/** The Claude Code launcher's `result` event: the same four keys, its own values, plus the money
 *  figure whose provenance A4 is about. */
const LAUNCHER_USAGE = { input_tokens: 11, output_tokens: 22, cache_read_input_tokens: 33, cache_creation_input_tokens: 44 };
const LAUNCHER_COST_USD = 0.0003;

function idsInPrompt(prompt) {
  return [...String(prompt).matchAll(/=== SECTION id=(\S+) task=/g)].map((m) => m[1]);
}

function answerFor(prompt) {
  const item = (id) => ({ id, summary: `reading of ${id}`, claims: ["c"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" });
  return JSON.stringify({ items: idsInPrompt(prompt).map(item) });
}

/** The Claude Code carrier's replay. `omitUsage: true` ⇒ the launcher reported NO usage object at
 *  all — the 「silent carrier」 A3 is about (⛔ not 「it reported zeros」). */
function replaySpawn({ usage = LAUNCHER_USAGE, costUsd = LAUNCHER_COST_USD, omitUsage = false } = {}) {
  const calls = [];
  const fn = async (argv, opts) => {
    const stdin = String(opts?.stdinData ?? "");
    calls.push({ argv, stdin });
    const event = { type: "result", subtype: "success", is_error: false, result: answerFor(stdin), num_turns: 1, duration_ms: 7 };
    if (costUsd !== null) event.total_cost_usd = costUsd;
    if (!omitUsage) event.usage = usage;
    return { status: 0, signal: null, stdout: `${JSON.stringify(event)}\n`, stderr: "", error: null };
  };
  fn.calls = calls;
  return fn;
}

/** The direct carrier's replay: an Anthropic-format body whose `usage` is whatever the real gateway
 *  reported for that call. */
function answeringFetch({ usage = DIRECT_USAGE } = {}) {
  const requests = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, body, prompt: body.messages[0].content });
    const payload = {
      id: "msg_fixture",
      type: "message",
      role: "assistant",
      content: [{ type: "text", text: answerFor(body.messages[0].content) }],
      stop_reason: "end_turn",
    };
    if (usage !== undefined) payload.usage = usage;
    return { status: 200, ok: true, text: async () => JSON.stringify(payload) };
  };
  fn.requests = requests;
  return fn;
}

const DIRECT_ENV = { ANTHROPIC_BASE_URL: "http://direct.invalid/base/", ANTHROPIC_AUTH_TOKEN: "fixture-token" };

function drainOnce(root, callFn, overrides = {}) {
  const created = createWarmupRun({ root, tasks: [makeTask("T-1")], batchSize: 10, maxConcurrency: 1, servedModel: ROLE_MODEL, ...overrides });
  return { created, run: () => runWarmupDrain(root, created.runId, { callFn }) };
}

/** Every `batch` journal line of a run — the per-call ledger. */
function batchRecords(root, runId) {
  return fs
    .readFileSync(warmupJournalFile(root, runId), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line))
    .filter((record) => record.t === "batch");
}

const completedCalls = (records) => records.filter((record) => record.ok);

// ── A1: the per-call ledger carries exact readings + the carrier that produced them ────────────
test("A1 EXACT PER-CALL LEDGER — both carriers write their own four readings and transport, and they stay DISTINCT", async () => {
  // ── carrier 1: claude-code (the production default) ──
  const ccRoot = makeWorkspace("mbtp-cc-");
  const spawnFn = replaySpawn();
  const cc = drainOnce(ccRoot, makeWarmupDrainCallFn(ccRoot, { spawnFn }));
  assert.equal((await cc.run()).state, "completed");
  const ccRecords = batchRecords(ccRoot, cc.created.runId);
  assert.ok(ccRecords.length >= 1, "the drain spent at least one call");
  for (const record of ccRecords) {
    assert.equal(record.transport, "claude-code", `call ${record.callId} names the carrier that carried it`);
    assert.deepEqual(
      { inputTokens: record.tokens?.inputTokens, outputTokens: record.tokens?.outputTokens, cacheReadInputTokens: record.tokens?.cacheReadInputTokens, cacheCreationInputTokens: record.tokens?.cacheCreationInputTokens },
      { inputTokens: 11, outputTokens: 22, cacheReadInputTokens: 33, cacheCreationInputTokens: 44 },
      "the launcher's own four readings, field-for-field, on the line that proves the call was spent",
    );
  }

  // ── carrier 2: http-anthropic (opt-in) ──
  const httpRoot = makeWorkspace("mbtp-http-");
  const fetchFn = answeringFetch();
  const http = drainOnce(httpRoot, makeWarmupDrainCallFn(httpRoot, { transport: "http-anthropic", fetchFn, httpEnv: DIRECT_ENV }));
  assert.equal((await http.run()).state, "completed");
  const httpRecords = batchRecords(httpRoot, http.created.runId);
  assert.ok(httpRecords.length >= 1);
  for (const record of httpRecords) {
    assert.equal(record.transport, "http-anthropic", "…the direct carrier names ITSELF, not the default");
    assert.equal(record.tokens.inputTokens, 16_564, "the number read off the provider's OWN response");
    assert.equal(record.tokens.outputTokens, 2_530);
    assert.equal(record.tokens.cacheReadInputTokens, 1_536);
    assert.equal(record.tokens.cacheCreationInputTokens, null, "a component the response did not carry is null — ⛔ not 0");
  }

  // THE CLAIM: the two carriers' readings are NOT interchangeable. Same ask, same prompt, different
  // spend — a run's totals are only readable if each call says which carrier produced them.
  assert.notDeepEqual(
    [ccRecords[0].tokens.inputTokens, ccRecords[0].tokens.outputTokens],
    [httpRecords[0].tokens.inputTokens, httpRecords[0].tokens.outputTokens],
    "the two carriers' token readings are distinct",
  );
  assert.notEqual(ccRecords[0].transport, httpRecords[0].transport);
});

// ── A2: the operator's carrier exposes the readings, the transport and the price provenance ─────
test("A2 STATUS EXPOSES THEM — semantic warmup status and run.json carry the four readings, the transport(s) and the price provenance", async () => {
  const root = makeWorkspace("mbtp-status-");
  const spawnFn = replaySpawn();
  const { created, run } = drainOnce(root, makeWarmupDrainCallFn(root, { spawnFn }));
  assert.equal((await run()).state, "completed");

  const records = batchRecords(root, created.runId);
  const calls = completedCalls(records).length;
  assert.ok(calls >= 1);
  const status = warmupStatus(root, created.runId).document;
  assert.ok(status, "the run has a status document");

  // (a) the four fields, summed over the calls that reported them
  for (const field of WARMUP_TOKEN_FIELDS) {
    const expected = LAUNCHER_USAGE[`${field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`];
    assert.equal(status.tokens[field], expected * calls, `${field} is the sum of every call's own reading`);
  }
  assert.equal(status.tokensReason, null, "every call reported all four components ⇒ the sum IS the total, so there is nothing to explain");

  // (b) WHICH carrier(s) carried the run
  assert.deepEqual(status.transports, ["claude-code"], "the status names the carrier — not a default, a reading");

  // (c) the price provenance rides on the SAME document
  assert.equal(status.priceSource, "claude-code-total-cost-usd");
  assert.equal(status.priceUnit, "usd");
  assert.equal(status.usage.costUsd, LAUNCHER_COST_USD * calls);
  assert.match(status.priceReason, /CLIENT-side fallback estimate/, "the label travels with the number");
  assert.match(status.priceReason, /not the served provider's price/);

  // (d) the run HEAD carries the same readings, so a consumer that reads `run.json` (the inventory
  //     projection, a dashboard) sees them without folding the journal.
  const runHead = readWarmupRun(root, created.runId).run;
  assert.equal(runHead.usage.tokens.inputTokens, LAUNCHER_USAGE.input_tokens * calls);
  assert.equal(runHead.usage.tokens.cacheCreationInputTokens, LAUNCHER_USAGE.cache_creation_input_tokens * calls);
  assert.equal(runHead.usage.priceSource, "claude-code-total-cost-usd");
  assert.equal(runHead.usage.priceUnit, "usd");
});

// ── A3: absent readings are null WITH a reason — never zero ────────────────────────────────────
test("A3 NULL WITH A REASON — a silent carrier reads null (⛔ not 0) and a partial one names each gap", async () => {
  // (a) a launcher that reported NO usage object at all
  const silentRoot = makeWorkspace("mbtp-silent-");
  const silent = drainOnce(silentRoot, makeWarmupDrainCallFn(silentRoot, { spawnFn: replaySpawn({ omitUsage: true }) }));
  assert.equal((await silent.run()).state, "completed");
  for (const record of batchRecords(silentRoot, silent.created.runId)) {
    assert.equal(record.tokens, null, "no token object was reported ⇒ the ledger says null, ⛔ not a zero-filled object");
  }
  const silentStatus = warmupStatus(silentRoot, silent.created.runId).document;
  assert.equal(silentStatus.tokens, null, "⛔ 0 tokens and 「no reading」 must not share a shape");
  assert.equal(silentStatus.tokensReason, "no call reported a token usage object", "…and the reason says WHICH fact this is");
  // the falsifier: nothing anywhere turned that silence into a number
  assert.equal(silentStatus.usage.tokens, null);
  assert.notEqual(silentStatus.tokens, 0);

  // (b) a response that carried only SOME of the four components (the real direct-call shape: the
  //     gateway reported input/output/cache-read and no cache-creation field at all)
  const partialRoot = makeWorkspace("mbtp-partial-");
  const partial = drainOnce(partialRoot, makeWarmupDrainCallFn(partialRoot, { transport: "http-anthropic", fetchFn: answeringFetch(), httpEnv: DIRECT_ENV }));
  assert.equal((await partial.run()).state, "completed");
  const partialStatus = warmupStatus(partialRoot, partial.created.runId).document;
  const partialCalls = completedCalls(batchRecords(partialRoot, partial.created.runId)).length;
  assert.equal(partialStatus.tokens.inputTokens, 16_564 * partialCalls);
  assert.equal(partialStatus.tokens.cacheCreationInputTokens, null, "the component nobody reported stays null");
  assert.match(partialStatus.tokensReason, /cacheCreationInputTokens: no call reported it \(⛔ null, not 0\)/, "…and it is NAMED");

  // (c) a component only SOME calls reported ⇒ the sum is a LOWER BOUND and says so. This is the
  //     mixed-carrier run a resume produces; ⛔ the total must not be published as if it were whole.
  const lowerBound = tokenReadingOf(
    { inputTokens: 100, outputTokens: 200, cacheReadInputTokens: 50, cacheCreationInputTokens: null },
    4,
    { inputTokens: 2, outputTokens: 4, cacheReadInputTokens: 1, cacheCreationInputTokens: 0 },
    { completed: 4, failedUnreported: 0 },
  );
  assert.match(lowerBound.tokensReason, /inputTokens: reported by 2 of 4 call\(s\) — the sum is a LOWER BOUND/);
  assert.match(lowerBound.tokensReason, /cacheReadInputTokens: reported by 1 of 4 call\(s\)/);

  // (d) summation itself never zero-fills: absent + reported = reported, and a FAILED call's spend
  //     is called out rather than folded in as if it had been measured.
  assert.deepEqual(addTokenUsage(null, { inputTokens: null, outputTokens: 7, cacheReadInputTokens: null, cacheCreationInputTokens: null }), { inputTokens: null, outputTokens: 7, cacheReadInputTokens: null, cacheCreationInputTokens: null });
  assert.equal(addTokenUsage(null, null), null);
  const withFailures = tokenReadingOf({ inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 }, 3, { inputTokens: 3, outputTokens: 3, cacheReadInputTokens: 3, cacheCreationInputTokens: 3 }, { completed: 2, failedUnreported: 1 });
  assert.match(withFailures.tokensReason, /1 failed call\(s\) reported no reading/, "a failed call spent tokens the reading cannot see — NAMED");
});

// ── A4: `total_cost_usd` is recorded, labelled, and never passed off as the provider's price ────
test("A4 COST IS LABELLED — the launcher's total_cost_usd is a client-side estimate; the direct carrier reports no money at all", async () => {
  // (a) the Claude Code carrier's money figure: recorded, and labelled with what it IS
  const ccRoot = makeWorkspace("mbtp-cost-cc-");
  const cc = drainOnce(ccRoot, makeWarmupDrainCallFn(ccRoot, { spawnFn: replaySpawn() }));
  assert.equal((await cc.run()).state, "completed");
  for (const record of batchRecords(ccRoot, cc.created.runId)) {
    assert.equal(record.priceSource, "claude-code-total-cost-usd", "the source is on the call's own line, not inferred later");
    assert.equal(record.priceUnit, "usd");
  }
  const ccStatus = warmupStatus(ccRoot, cc.created.runId).document;
  assert.equal(ccStatus.priceSource, "claude-code-total-cost-usd");
  assert.match(ccStatus.priceReason, /total_cost_usd/, "the reason names the field it came from");
  // ⛔ The forbidden reading: this never claims to be the served provider's price.
  assert.equal(/provider price$|deepseek/i.test(ccStatus.priceReason), false);
  assert.notEqual(ccStatus.priceSource, "provider-response");

  // (b) the direct carrier reports tokens and NO money: `unreported`, null figure, null unit — and
  //     in particular not `0 usd`, which would read as 「this call was free」.
  const httpRoot = makeWorkspace("mbtp-cost-http-");
  const http = drainOnce(httpRoot, makeWarmupDrainCallFn(httpRoot, { transport: "http-anthropic", fetchFn: answeringFetch(), httpEnv: DIRECT_ENV }));
  assert.equal((await http.run()).state, "completed");
  for (const record of batchRecords(httpRoot, http.created.runId)) {
    assert.equal(record.priceSource, "unreported");
    assert.equal(record.priceUnit, null, "no figure ⇒ no unit");
  }
  const httpStatus = warmupStatus(httpRoot, http.created.runId).document;
  assert.equal(httpStatus.priceSource, "unreported");
  assert.equal(httpStatus.usage.costUsd, null, "⛔ not 0");
  assert.equal(httpStatus.priceUnit, null, "⛔ not 'usd'");
  assert.match(httpStatus.priceReason, /reports token counts, not price/, "the absence is explained, not silent");

  // (c) a run that used BOTH sources says `mixed` rather than publishing one carrier's label for the
  //     other's number (the shape a resume over a different carrier produces).
  assert.equal(mergePriceSource("claude-code-total-cost-usd", "unreported"), "mixed");
  assert.equal(mergePriceSource(null, "unreported"), "unreported");
  assert.equal(mergePriceSource("unreported", null), "unreported");
});

// ── A5: the round manifest speaks the same vocabulary ──────────────────────────────────────────
test("A5 ROUND MANIFEST — the task-semantic manifest records the same exact readings and price label", async () => {
  const root = makeRoot("mbtp-manifest-");
  const spawnCalls = [];
  const spawnFn = async (argv, opts) => {
    spawnCalls.push({ argv, opts });
    return {
      status: 0,
      signal: null,
      stdout: `${JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: false,
        result: JSON.stringify({ summary: "a reading", claims: ["c1"], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" }),
        num_turns: 1,
        duration_ms: 7,
        total_cost_usd: LAUNCHER_COST_USD,
        usage: LAUNCHER_USAGE,
      })}\n`,
      stderr: "",
      error: null,
    };
  };
  const fact = await runTaskSemanticRound(root, {
    root,
    config: { enabled: true, intervalMinutes: 60, maxSectionsPerRound: 50, maxConcurrency: 1, maxWallMs: 60_000, servedModel: ROLE_MODEL },
    snapshotFn: async () => ({ tasks: [makeTask("T-1")], source: "fixture", error: null }),
    spawnFn,
    // The launcher argv in the shape `buildExtractionArgv` expects (prompt via stdin: `-p` last).
    launchFn: (role, _prompt, _root, opts) => {
      assert.equal(opts?.promptViaStdin, true, "the routine must ask for stdin prompt transport");
      return ["fake-claude", "--settings", "/dev/null", "-n", role, "-p"];
    },
  });
  assert.equal(fact.state, "verified", `round must be verified — reason: ${fact.reason}`);
  const calls = spawnCalls.length;
  assert.ok(calls >= 1, "the round really spent calls");

  const manifest = JSON.parse(fs.readFileSync(path.join(root, TASK_SEMANTIC_MANIFEST_REL), "utf8"));
  assert.equal(manifest.usage.modelCalls, calls);
  for (const field of WARMUP_TOKEN_FIELDS) {
    const snake = field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
    assert.equal(manifest.usage.tokens[field], LAUNCHER_USAGE[snake] * calls, `${field} is summed in the round manifest too`);
    assert.equal(fact.value.usage.tokens[field], manifest.usage.tokens[field], "the Fact and the manifest agree — one reading, two carriers");
  }
  assert.equal(manifest.usage.priceSource, "claude-code-total-cost-usd", "the round's money figure is the launcher's estimate, and says so");
  assert.equal(manifest.usage.priceUnit, "usd");
  assert.equal(fact.value.usage.priceSource, "claude-code-total-cost-usd");
});
