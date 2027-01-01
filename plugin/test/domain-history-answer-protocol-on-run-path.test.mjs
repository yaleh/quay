// @test-group engine
// plugin/test/domain-history-answer-protocol-on-run-path.test.mjs — the PROTOCOL AXIS ON THE RUN
// PATH witness (task gap-domain-history-compact-protocol-unreachable-on-run-path).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// Six tasks landed the compact answer protocol (frozen reference catalog + token selection + its
// own prompt/codec identities), and the RUN PATH could not reach any of it. Measured on a real run:
//   `.quay/reports/runs/rep-20261231T123401Z-4f7907/analyzer-attempts/task_synthesis--e2-a1.json`
//   recorded `producer.promptVersion = "quay-domain-history-task-prompt/v4"` and
//   `producer.codecVersion  = "quay-domain-history-task-codec/v2"`.
// The three seams that pinned it: `AnalyzerFactoryRunOptions` carried only `modelIdentity`; the
// shipping factory called `createTaskDomainAnalyzer` without a protocol; and no public flag named
// one. Every clause below drives the SHIPPING run path (`prepareReportRun` + `executeReportRun`
// with the DEFAULT adapter registry, i.e. through `TASK_DOMAIN_ANALYZER_FACTORY`) over a fake
// injected model port, so each one can be FALSE:
//
//  1 ARM FLAG-REACHES-ADAPTER  with `answerProtocol:"compact"` the run's recorded producer identity
//                              — on the manifest AND on the per-attempt carrier written to disk —
//                              carries the compact `promptVersion`/`codecVersion`, and every prompt
//                              actually sent carries that same contract in its own `prompt` header.
//  2 ARM DEFAULT-UNCHANGED     with the option ABSENT the identity is v4/v2, the manifest carries
//                              no `answerProtocol` field at all, and the prompt bytes are the
//                              PRE-CHANGE v4 bytes (a sha256 pinned from the code BEFORE this
//                              change; measured stable and path-normalised — see GOLDEN below).
//  3 ARM PLAN-PERSISTED        the protocol persisted by prepare is what execute USES, and a
//                              request that disagrees in EITHER direction is a NAMED refusal
//                              (`answer-protocol-mismatch`) raised BEFORE any caller is built —
//                              ⛔ never 「execute wins」. A compact prepare over a V4-SHAPED plan is
//                              refused by name at prepare (`handoff-plan-mismatch`), so a compact
//                              decode over a v4 plan cannot be minted in the first place.
//
// Run: bash scripts/test.sh plugin/test/domain-history-answer-protocol-on-run-path.test.mjs
//      (⛔ no test spawns a model, no test invokes a build, every workspace is an isolated mkdtemp)

import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const PLUGIN_ROOT = path.join(REPO_ROOT, "plugin");
const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", path.join(PLUGIN_ROOT, "scripts", "report-model-host.ts")];

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const SC = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const SF = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const DOMAIN_KIND = "domain-history";
const NOW = () => new Date("2026-12-31T00:00:00.000Z");
const BUDGET = { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 };
const LIMITS = (retries) => ({ timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries, maxWallMs: 0, retryBackoffMs: 0 });
const sha256 = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");

// ── THE PRE-CHANGE BYTES (ARM 2's anchor) ──────────────────────────────────────────────────────
//
// sha256 of the shipped v4 unit prompt over this fixture, taken from the tree BEFORE this change and
// normalised over the TWO fields that are a function of the workspace PATH (`workspaceScope` is
// sha256(realpath); `inputHash` binds it), so the pin is reproducible inside a per-run mkdtemp.
// Measured stable across repeated runs (the v4 prompts are deterministic; the COMPACT ones are not —
// their catalog carries a per-run tag — which is why no compact byte golden is asserted here).
// ⛔ If a later change moves the v4 prompt bytes for any other reason, this constant must be
// re-measured deliberately — that is exactly the drift a byte pin exists to catch.
const GOLDEN = Object.freeze({
  v4UnitPromptChars: 8656,
  v4UnitPromptSha: "2c60da63fae2b8073450d6b1161f1adbf883f0d7b6bab68c5395b6e9948f2e02",
  // ── RE-MEASURED for the v4→v5 prompt move (task
  //    gap-domain-history-structured-quantitative-claims) ────────────────────────────────────────
  // ⛔ The PROTOCOL is still `v4` (that axis names the payload SHAPE and did not move); what moved is
  // the prompt's own version label, because the v4 answer shape now prints `counts`/`scope` and the
  // shared rule that moves a number out of prose. The codec version does NOT move: both fields are
  // optional, so every payload accepted under `v2` still reads exactly as it did.
  // ── RE-MEASURED AGAIN for the v5 → v6 prompt move (task gap-domain-history-counts-drop-refs) ───
  // ⛔ The v4 unit prompt is a SHIPPED prompt, so it lost `refs` and its quoted `value` placeholder in
  // the same change as the compact one: a shape that prints a field the codec refuses BY NAME
  // (`answer-count-refs-not-in-contract`) is the 「obeying the example gets you refused」 defect this
  // pin exists to catch, whichever contract the run used. Measured over 8656 chars (was 8367) with the
  // SAME normalisation — the delta is the longer one-spelling rule, the two removed `refs` lists and
  // the two bare `42`s. ⛔ `v4CodecVersion` still does not move: `counts`/`scope` remain OPTIONAL and a
  // payload that omits `refs` decodes to exactly the reading it had.
  v4PromptVersion: "quay-domain-history-task-prompt/v6",
  v4CodecVersion: "quay-domain-history-task-codec/v2",
});

/** The same normalisation the golden was measured with. */
function normalizePrompt(text) {
  return text
    .replace(/"workspaceScope": "[^"]*"/g, '"workspaceScope": "<scope>"')
    .replace(/"inputHash": "[0-9a-f]{64}"/g, '"inputHash": "<inputHash>"');
}

// ── the isolated PRODUCTION-SHAPED workspace ────────────────────────────────────────────────────
//
// The profile carrier is the run's ONLY statement about which producer exists; the generated offline
// launcher is what the binding probe resolves, so no clause below needs a live model.
const ROWS = [
  {
    id: "proto-alpha",
    title: "the first protocol witness task",
    status: "done",
    labels: ["gap", "protocol-witness"],
    dependsOn: [],
    goalAc: "AC-1104",
    body: "## Proposal\nproto-alpha carries the frozen material the protocol arm reads.\n\n## Plan\nThe plan names no second mechanism; the corpus is the only input.\n",
  },
  {
    id: "proto-beta",
    title: "the second protocol witness task",
    status: "todo",
    labels: ["gap", "protocol-witness"],
    dependsOn: [],
    goalAc: "AC-1104",
    body: "## Proposal\nproto-beta is the peer that makes the pass a cluster, not one row.\n\n## Plan\nBoth rows share the label the theme names.\n",
  },
];

function makeWorkspace(tag) {
  const root = makeTmpDir(`protocol-${tag}`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const launcher = path.join(root, "offline-launcher.mjs");
  fs.writeFileSync(
    launcher,
    ["#!/usr/bin/env node", 'process.stderr.write("offline fixture launcher: this witness injects its caller and never runs a model\\n");', "process.exit(9);", ""].join("\n"),
    "utf8",
  );
  fs.chmodSync(launcher, 0o755);
  fs.writeFileSync(
    path.join(root, ".quay", "profiles.yml"),
    [
      "# generated by the answer-protocol witness — the ONLY producer a run of this workspace may launch",
      "version: 1",
      "profiles:",
      "  llm-default:",
      `    launcher: ${launcher}`,
      "    model: offline-fixture",
      "    bare: false",
      "    auth: key",
      "roles:",
      "  report-synthesizer:",
      "    profile: llm-default",
      "    name: q8-protocol-witness-synthesizer",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, ""].join("\n"),
    "utf8",
  );
  const tasks = ROWS.map((row) => ({ id: row.id, title: row.title, status: row.status, labels: row.labels, depends_on: row.dependsOn, goal_ac: row.goalAc, body: row.body }));
  const namespace = {
    servedModel: "offline-fixture",
    promptSchema: SC.EXTRACTION_PROMPT_SCHEMA,
    extractionContract: SC.EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: SC.CANONICALIZATION_VERSION,
    scope: SF.workspaceScopeFor(root),
  };
  return { root, launcher, tasks, namespace, tag };
}

function freezeBound(workspace) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: workspace.root,
    provider: "native",
    tasks: workspace.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: NOW,
  });
  assert.equal(frozen.ok, true, `the snapshot freeze refused: ${JSON.stringify(frozen).slice(0, 600)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now: NOW });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the plan did not bind: ${JSON.stringify(bound).slice(0, 600)}`);
  return bound.snapshot;
}

/**
 * The accepted plan, derived through the SHIPPING FACTORY (`defaultAnalyzerAdapters()` ⇒
 * `TASK_DOMAIN_ANALYZER_FACTORY.create`) under the given contract — the same seam the runtime uses
 * to build the plan, so the handoff is real rather than constructed by a second path.
 */
function planViaFactory(snapshot, protocol) {
  const registry = S.defaultAnalyzerAdapters();
  const source = S.domainSnapshotFrozenSource(snapshot);
  const resolved = A.resolveAnalyzerAdapter(registry, DOMAIN_KIND, source, protocol === null ? null : { answerProtocol: protocol });
  assert.equal(resolved.ok, true, `the factory refused to build the ${protocol ?? "default"} generator: ${JSON.stringify(resolved).slice(0, 600)}`);
  const input = resolved.value.buildFrozenInput(source);
  assert.equal(input.ok, true, JSON.stringify(input).slice(0, 600));
  const planned = resolved.value.plan(input.value, BUDGET);
  assert.equal(planned.ok, true, `the plan did not build: ${JSON.stringify(planned).slice(0, 600)}`);
  return { adapter: resolved.value, plan: planned.value };
}

/** Prepare a domain run. `analyzerAdapters` is DELIBERATELY omitted so the DEFAULT registry (with
 *  the per-run factory) is what answers — an explicitly registered adapter would bypass the very
 *  seam under test. */
function prepareRun(workspace, snapshot, protocol) {
  const built = planViaFactory(snapshot, protocol);
  return S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    synthesis: { source: "model", role: "report-synthesizer", limits: LIMITS(0) },
    hostArgv: HOST_ARGV,
    ...(protocol === null ? {} : { answerProtocol: protocol }),
    domainHandoff: {
      snapshot,
      plan: built.plan,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
}

/** Execute a prepared run with the DEFAULT registry and an injected caller. */
function executeRun(workspace, prepared, call, protocol) {
  return S.executeReportRun({
    root: workspace.root,
    runId: prepared.runId,
    call,
    hostArgv: HOST_ARGV,
    ...(protocol === null ? {} : { answerProtocol: protocol }),
  });
}

// ── the offline caller: a reply DERIVED FROM THE PROMPT IT WAS GIVEN ───────────────────────────
//
// ⛔ Nothing here is a recorded fixture: the reply is written from the prompt's own printed header
// (its contract version, catalog refs, task rows, digests), so a clause can never be satisfied by
// material the run did not actually print. It answers BOTH contracts, which is what lets clause 2
// publish a v4 run with the same harness clause 1 uses for compact.

function headerOf(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  assert.notEqual(cut, -1, "the shipped prompt carries no INSTRUCTIONS block");
  return JSON.parse(prompt.slice(0, cut));
}

const FAKE_TEXT = {
  expectation: "the frozen record expects this task to land its slice",
  interpretation: "the frozen record shows the slice is present",
  currentBoundary: "the record stops at the slice boundary",
};

const commonLabelOf = (labelsByTask) => labelsByTask[0].filter((label) => labelsByTask.every((labels) => labels.includes(label)))[0] ?? labelsByTask[0][0];

function replyFor(header) {
  if (header.prompt === CA.COMPACT_PROMPT_VERSION) {
    if (header.pass === "task-synthesis") {
      const members = header.tasks.map((task) => ({ taskRef: task.ref, labels: task.labels }));
      return {
        schema: header.answerSchema,
        shardId: header.shardId,
        corpusDigest: header.corpusDigest,
        catalogDigest: header.catalogDigest,
        themes: [{
          key: "thm-witness",
          title: "the witness cluster",
          summary: "both frozen rows carry the label this theme names",
          labels: [commonLabelOf(header.tasks.map((task) => task.labels))],
          members,
          basis: { kind: "none", value: null },
          evidence: [header.tasks[0].sections[0].ref],
        }],
        relations: [],
      };
    }
    return {
      schema: header.answerSchema,
      shardId: header.shardId,
      unitId: header.unitId,
      corpusDigest: header.corpusDigest,
      catalogDigest: header.catalogDigest,
      tasks: header.tasks.map((task) => ({
        taskRef: task.ref,
        themeKeys: [],
        claimedStatus: task.status,
        development: { ...FAKE_TEXT, evidence: [task.sections[0].ref] },
        openItems: [],
      })),
      relations: [],
    };
  }
  // ── the v4 (legacy) contract: the reply TRANSCRIBES ids/headings/hashes, it does not select ──
  const cite = (task) => ({ taskId: task.taskId, section: task.sections[0].heading, excerptHash: task.sections[0].excerptHash });
  if (header.pass === "task-synthesis") {
    const members = header.tasks.map((task) => ({ taskId: task.taskId, labels: task.labels }));
    return {
      schema: header.answerSchema,
      shardId: header.shardId,
      corpusDigest: header.corpusDigest,
      themes: [{
        key: "thm-witness",
        title: "the witness cluster",
        summary: "both frozen rows carry the label this theme names",
        labels: [commonLabelOf(header.tasks.map((task) => task.labels))],
        members,
        basis: { kind: "none", value: null },
        evidence: [cite(header.tasks[0])],
      }],
      relations: [],
    };
  }
  return {
    schema: header.answerSchema,
    shardId: header.shardId,
    unitId: header.unitId,
    corpusDigest: header.corpusDigest,
    tasks: header.tasks.map((task) => ({
      taskId: task.taskId,
      themeKeys: [],
      claimedStatus: task.status,
      development: { ...FAKE_TEXT, evidence: [cite(task)] },
      openItems: [],
    })),
    relations: [],
  };
}

/** A caller that answers from the prompt and records every request it received. */
function callerFor() {
  const calls = [];
  const call = async (request) => {
    const prompt = String(request.prompt ?? "");
    const header = headerOf(prompt);
    calls.push({ prompt, shardId: header.shardId, pass: header.pass, promptVersion: header.prompt });
    return { text: JSON.stringify(replyFor(header)), usage: { actualTokens: 40 }, attempts: 1, invocations: 1, servedModel: "fake-domain-model", terminal: "ok" };
  };
  return { call, calls };
}

// ── the carriers on disk ──────────────────────────────────────────────────────────────────────
//
// ⛔ Read from DISK, not from the objects the runtime returned: the measured defect is a claim about
// what the run RECORDED (`run.json` + `analyzer-attempts/*.json`), and a reading taken from the
// in-memory object could agree with the code while disagreeing with what a later reader finds.

const runDir = (workspace, runId) => path.join(workspace.root, ".quay", "reports", "runs", runId);
const readRunFile = (workspace, runId) => JSON.parse(fs.readFileSync(path.join(runDir(workspace, runId), "run.json"), "utf8"));
const attemptsOf = (workspace, runId) => {
  const dir = path.join(runDir(workspace, runId), "analyzer-attempts");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith(".json")).sort()
    .map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")));
};

// ══ 1. THE FLAG REACHES THE ADAPTER ════════════════════════════════════════════════════════════

test("1 ARM FLAG-REACHES-ADAPTER: answerProtocol:compact reaches the shipping factory; the recorded identity AND every prompt say so", async () => {
  const ws = makeWorkspace("flag-reaches");
  const snapshot = freezeBound(ws);
  const prepared = prepareRun(ws, snapshot, "compact");

  // ── the accepted run names the contract it was planned under ────────────────────────────────
  const planned = readRunFile(ws, prepared.runId);
  assert.equal(planned.analyzer.answerProtocol, "compact", "the prepared run does not record the contract its plan was built under");
  assert.equal(planned.analyzer.promptVersion, CA.COMPACT_PROMPT_VERSION, `the accepted identity is ${planned.analyzer.promptVersion}, not the compact one`);
  assert.equal(planned.analyzer.codecVersion, CA.COMPACT_CODEC_VERSION, `the accepted codec is ${planned.analyzer.codecVersion}, not the compact one`);
  assert.equal(planned.analyzer.cacheIdentity.promptVersion, CA.COMPACT_PROMPT_VERSION, "the shard cache identity still keys on the v4 prompt");
  assert.equal(planned.analyzer.cacheIdentity.codecVersion, CA.COMPACT_CODEC_VERSION, "the shard cache identity still keys on the v4 codec");

  const caller = callerFor();
  const result = await executeRun(ws, prepared, caller.call, null);
  assert.equal(result.run.phase, "succeeded", `the compact run did not publish: ${result.error}`);

  // ── the PERSISTED run after execution still says compact (the acceptance is not re-minted) ───
  const executed = readRunFile(ws, prepared.runId);
  assert.equal(executed.analyzer.answerProtocol, "compact");
  assert.equal(executed.analyzer.promptVersion, CA.COMPACT_PROMPT_VERSION);
  assert.equal(executed.analyzer.codecVersion, CA.COMPACT_CODEC_VERSION);

  // ── AND EVERY PROMPT ACTUALLY SENT CARRIES THAT SAME CONTRACT ────────────────────────────────
  assert.ok(caller.calls.length >= 2, `the run asked ${caller.calls.length} shard(s) — expected the unit pass plus the synthesis`);
  for (const sent of caller.calls) {
    assert.equal(sent.promptVersion, CA.COMPACT_PROMPT_VERSION, `shard ${sent.shardId} was asked in ${sent.promptVersion}, not the compact contract`);
    assert.notEqual(sent.promptVersion, GOLDEN.v4PromptVersion, `shard ${sent.shardId} was asked in the v4 contract — the flag did not reach the adapter`);
  }

  // ── THE PER-ATTEMPT CARRIER (the file the measured defect cites) ─────────────────────────────
  const attempts = attemptsOf(ws, prepared.runId);
  assert.equal(attempts.length, caller.calls.length, `the attempt ledger holds ${attempts.length} record(s) for ${caller.calls.length} ask(s)`);
  for (const attempt of attempts) {
    assert.equal(attempt.producer.promptVersion, CA.COMPACT_PROMPT_VERSION, `attempt ${attempt.shardId} recorded promptVersion ${attempt.producer.promptVersion}`);
    assert.equal(attempt.producer.codecVersion, CA.COMPACT_CODEC_VERSION, `attempt ${attempt.shardId} recorded codecVersion ${attempt.producer.codecVersion}`);
    assert.equal(attempt.outcome, "accepted", `attempt ${attempt.shardId} was ${attempt.outcome}: ${attempt.refusal ? attempt.refusal.code : attempt.terminal}`);
  }
});

// ══ 2. THE DEFAULT IS UNCHANGED ════════════════════════════════════════════════════════════════

test("2 ARM DEFAULT-UNCHANGED: with the option absent the run stays v4/v2 and the prompt bytes are the PRE-CHANGE bytes", async () => {
  const ws = makeWorkspace("default-unchanged");
  const snapshot = freezeBound(ws);
  const prepared = prepareRun(ws, snapshot, null);

  // ── the accepted run is the PRE-CHANGE one, INCLUDING the absence of the new field ───────────
  const planned = readRunFile(ws, prepared.runId);
  assert.equal("answerProtocol" in planned.analyzer, false, "an option the caller never passed was written onto the manifest — the default carrier must stay byte-identical");
  assert.equal(planned.analyzer.promptVersion, GOLDEN.v4PromptVersion);
  assert.equal(planned.analyzer.codecVersion, GOLDEN.v4CodecVersion);

  const caller = callerFor();
  const result = await executeRun(ws, prepared, caller.call, null);
  assert.equal(result.run.phase, "succeeded", `the default run did not publish: ${result.error}`);

  // ── the identity is the v4 one on BOTH carriers ──────────────────────────────────────────────
  const executed = readRunFile(ws, prepared.runId);
  assert.equal(executed.analyzer.promptVersion, GOLDEN.v4PromptVersion);
  assert.equal(executed.analyzer.codecVersion, GOLDEN.v4CodecVersion);
  assert.equal("answerProtocol" in executed.analyzer, false, "execution back-filled a protocol the acceptance never recorded");
  const attempts = attemptsOf(ws, prepared.runId);
  assert.ok(attempts.length >= 2, `the run kept ${attempts.length} attempt record(s)`);
  for (const attempt of attempts) {
    assert.equal(attempt.producer.promptVersion, GOLDEN.v4PromptVersion, `attempt ${attempt.shardId} recorded ${attempt.producer.promptVersion}`);
    assert.equal(attempt.producer.codecVersion, GOLDEN.v4CodecVersion, `attempt ${attempt.shardId} recorded ${attempt.producer.codecVersion}`);
  }

  // ── THE BYTES: the unit prompt a v4 run sends is the v5 prompt, byte for byte ─────────────────
  const unitSent = caller.calls.find((sent) => sent.pass === "task-units");
  assert.ok(unitSent, "the run never asked the unit pass");
  assert.equal(unitSent.promptVersion, GOLDEN.v4PromptVersion);
  // ⛔ Both measured values are printed on failure, so re-measuring a pin is one run away rather than
  // a guess (硬规则 4c: the reading must be readable at the moment the judgement is made).
  assert.equal(unitSent.prompt.length, GOLDEN.v4UnitPromptChars, `the v4 unit prompt is ${unitSent.prompt.length} chars, pre-change it was ${GOLDEN.v4UnitPromptChars}`);
  const unitPromptSha = sha256(normalizePrompt(unitSent.prompt));
  assert.equal(unitPromptSha, GOLDEN.v4UnitPromptSha, `the v4 unit prompt bytes MOVED — the default is no longer the pre-change contract. measured ${unitPromptSha} over ${unitSent.prompt.length} chars; the pin holds ${GOLDEN.v4UnitPromptSha} over ${GOLDEN.v4UnitPromptChars} chars`);

  // ── the pin is not vacuous: the compact contract really produces DIFFERENT bytes ─────────────
  const compactWs = makeWorkspace("default-unchanged-compact-control");
  const compactSnapshot = freezeBound(compactWs);
  const compactAdapter = planViaFactory(compactSnapshot, "compact").adapter;
  const compactInput = compactAdapter.buildFrozenInput(S.domainSnapshotFrozenSource(compactSnapshot));
  const compactPlanned = compactAdapter.plan(compactInput.value, BUDGET);
  const compactUnitPrompt = compactAdapter.requestFor(compactPlanned.value.shards[0], compactInput.value, { answers: new Map() }).prompt;
  assert.notEqual(sha256(normalizePrompt(compactUnitPrompt)), GOLDEN.v4UnitPromptSha, "both contracts render the SAME unit prompt — the byte pin above proves nothing");
});

// ══ 3. THE PERSISTED PROTOCOL IS WHAT EXECUTE USES — AND A DISAGREEMENT IS REFUSED BY NAME ═════

test("3 ARM PLAN-PERSISTED: execute uses the ACCEPTED contract, and requesting another one is a named refusal before any caller is built", async () => {
  const ws = makeWorkspace("plan-persisted");
  const snapshot = freezeBound(ws);

  // ── A. prepared without the option (⇒ v4), executed while requesting compact ⇒ REFUSED ───────
  const v4Prepared = prepareRun(ws, snapshot, null);
  const refusedCaller = callerFor();
  const refused = await executeRun(ws, v4Prepared, refusedCaller.call, "compact");
  assert.equal(refused.run.phase, "failed", `a protocol disagreement published anyway: ${refused.run.phase}`);
  assert.match(String(refused.error), /answer-protocol-mismatch/, `the refusal is not named: ${refused.error}`);
  assert.match(String(refused.error), /"v4"/, "the refusal does not name the contract the acceptance RECORDED");
  assert.match(String(refused.error), /"compact"/, "the refusal does not name the contract this execution requested");
  assert.equal(refusedCaller.calls.length, 0, `${refusedCaller.calls.length} model call(s) were made BEFORE the refusal — the check must precede any caller`);
  const refusedFile = readRunFile(ws, v4Prepared.runId);
  assert.equal(refusedFile.analyzer.refusal?.code, "answer-protocol-mismatch", "the manifest does not carry the named refusal");

  // ── B. prepared compact, executed while requesting v4 ⇒ REFUSED (the other direction) ────────
  const compactPrepared = prepareRun(ws, snapshot, "compact");
  const otherCaller = callerFor();
  const reversed = await executeRun(ws, compactPrepared, otherCaller.call, "v4");
  assert.equal(reversed.run.phase, "failed", "the reversed disagreement published");
  assert.match(String(reversed.error), /answer-protocol-mismatch/, `the reversed refusal is not named: ${reversed.error}`);
  assert.equal(otherCaller.calls.length, 0, "a caller was invoked before the reversed refusal");

  // ── C. prepared compact, executed WITHOUT a request ⇒ the ACCEPTED contract is what runs ─────
  // A FRESH run: a terminal manifest is never re-executed (a failed one returns its own recorded
  // error), so reusing B's run would test the terminal guard instead of the agreement.
  const agreedPrepared = prepareRun(ws, snapshot, "compact");
  const agreedCaller = callerFor();
  const agreed = await executeRun(ws, agreedPrepared, agreedCaller.call, null);
  assert.equal(agreed.run.phase, "succeeded", `the agreed execution did not publish: ${agreed.error}`);
  assert.ok(agreedCaller.calls.length >= 2, "the agreed execution asked no shard");
  for (const sent of agreedCaller.calls) {
    assert.equal(sent.promptVersion, CA.COMPACT_PROMPT_VERSION, `shard ${sent.shardId} ran under ${sent.promptVersion} although the acceptance recorded compact`);
  }
  assert.equal(readRunFile(ws, agreedPrepared.runId).analyzer.answerProtocol, "compact");

  // ── D. an UNKNOWN protocol is refused by name, ⛔ never defaulted to v4 ──────────────────────
  const bogusPrepared = prepareRun(ws, snapshot, "compact");
  const bogus = callerFor();
  await assert.rejects(
    () => executeRun(ws, bogusPrepared, bogus.call, "v5"),
    (error) => /answer-protocol-unknown/.test(String(error?.message ?? error)),
    "an unreadable --answer-protocol was not refused by name",
  );
  assert.equal(bogus.calls.length, 0, "an unreadable protocol still reached a caller");
  assert.notEqual(readRunFile(ws, bogusPrepared.runId).phase, "succeeded", "an unreadable protocol still published a report");

  // ── E. a COMPACT prepare over a V4-SHAPED plan is refused at prepare, not silently reshaped ──
  // The plan's shard hashes are built by the contract, so the two cannot be mixed: this is the
  // structural half of 「a compact decode over a v4-shaped plan is a lie」.
  const v4Plan = planViaFactory(snapshot, null).plan;
  assert.throws(
    () => S.prepareReportRun({
      root: ws.root,
      tasks: ws.tasks,
      provider: "native",
      namespace: ws.namespace,
      analyzerKind: DOMAIN_KIND,
      synthesis: { source: "model", role: "report-synthesizer", limits: LIMITS(0) },
      hostArgv: HOST_ARGV,
      answerProtocol: "compact",
      domainHandoff: {
        snapshot,
        plan: v4Plan,
        reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
        protection: S.domainSnapshotProtection(snapshot),
      },
    }),
    (error) => /handoff-plan-mismatch/.test(String(error?.message ?? error)),
    "a compact prepare accepted a v4-shaped plan",
  );
});
