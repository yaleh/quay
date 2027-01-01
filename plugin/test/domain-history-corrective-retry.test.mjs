// @test-group engine
// plugin/test/domain-history-corrective-retry.test.mjs — the ONE BOUNDED CORRECTIVE RETRY's witness
// (task gap-domain-history-corrective-retry-on-refusal; GOAL-932 / AC-1104).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// The analyzer shard loop always had a bounded retry, but it re-sent the SAME BYTES: the retained Q8
// run `rep-20261231T064640Z-d6633e` asked shard `u012` twice and got two byte-identical replies, so
// attempt 2 could not differ by construction. Every clause below drives the SHIPPING runtime
// (`executeReportRun` + the shipping compact adapter + an injected offline caller) and can be FALSE:
//
//  1 ONE-REPAIR-PUBLISHES  an out-of-catalog token in the first reply costs exactly ONE repair
//                          attempt: attempt 2's prompt DIFFERS from attempt 1's, carries the
//                          deterministic bounded note (refusal code + subject + capped reason + the
//                          exact token ranges this shard printed), the valid second reply publishes,
//                          and the ledger + shard cache carry the repair lineage.
//  2 SECOND-REFUSAL-FAILS  a second, differently-named refusal fails with ITS OWN code after exactly
//                          `retries + 1` attempts — the repair is not a licence to re-roll.
//  3 RETRIES-ZERO          a run prepared with `retries: 0` makes ONE attempt and sends NO note: the
//                          repair spends the SAME declared budget, ⛔ never a widened one.
//  4 ARM SEMANTIC        a factual refusal (`answer-unlabelled-member`) is asked EXACTLY ONCE: a
//                          semantic refusal carries no new information on a byte-identical re-ask,
//                          so it is never re-rolled (task gap-domain-history-refusal-retry-
//                          classification — the Q8 attempt that cost 159,288 tokens this way).
//  4b ARM FORM           a malformed reply IS still re-asked byte-identically (its re-emission can
//                          genuinely differ) — the negative control that the change did not widen.
//  4b3 ARM SHAPE-INVALID a FIELD of the right type but the WRONG SHAPE (prose where the contract
//                          declares an array of citations) is REPAIRED with the reference note —
//                          witness for task gap-domain-history-form-refusals-get-the-repair-note:
//                          a naked blind re-ask of this defect reproduced wesep's `u009` byte for
//                          byte (28,542 tokens, twice, both refused `answer-shape-invalid`).
//  4c ARM FIDELITY       a `answer-relation-drift` refusal is REPAIRED: attempt 2 carries the
//                          fidelity note, copies the unit's own printed relation, and publishes.
//  5 TABLE                 the refusal families are ONE table: exactly nine codes are repairable,
//                          every enumerated factual code is not, each repairable code has an
//                          EXPLICIT note kind, and an UNLISTED code is neither (fail-closed).
//  6 NOTE-BOUNDED          the note is deterministic for one (refusal, catalog), carries no frozen
//                          corpus content (no heading, no excerpt, no digest), and its reason is
//                          length-capped.
//  7 ZERO-CALL-REPLAY      a second run over the same corpus serves the repaired shard from the cache
//                          with ZERO invocations; a TAMPERED lineage is a NAMED refusal
//                          (`repair-lineage-unrebuildable`), ⛔ never a silent hit.
//
// Run: bash scripts/test.sh plugin/test/domain-history-corrective-retry.test.mjs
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
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const RR = await import(mod("packages/quay/src/semantic/domain-history/refusal-repair.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
const RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const SC = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const SF = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const DOMAIN_KIND = "domain-history";
const NOW = () => new Date("2026-12-31T00:00:00.000Z");
const BUDGET = { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 };
const LIMITS = (retries) => ({ timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries, maxWallMs: 0, retryBackoffMs: 0 });
const sha256 = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");

// ── the isolated PRODUCTION-SHAPED workspace ────────────────────────────────────────────────────
//
// The profile carrier is the run's ONLY statement about which producer exists, and the generated
// offline launcher is what the binding probe resolves — so this run is CACHEABLE (the replay arm
// depends on it) without a single model call: the shards are answered by the injected caller below.
const ROWS = [
  {
    id: "retry-alpha",
    title: "the first witness task",
    status: "done",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1104",
    body: "## Proposal\nretry-alpha carries the frozen material the shard under test reads.\n\n## Plan\nThe plan names no second mechanism; the corpus is the only input.\n",
  },
  {
    id: "retry-beta",
    title: "the second witness task",
    status: "todo",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1104",
    body: "## Proposal\nretry-beta is the peer that makes the pass a cluster, not one row.\n\n## Plan\nBoth rows share the label the theme names.\n",
  },
];

function makeWorkspace(tag) {
  const root = makeTmpDir(`retry-${tag}`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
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
      "# generated by the corrective-retry witness — the ONLY producer a run of this workspace may launch",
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
      "    name: q8-retry-witness-synthesizer",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, ""].join("\n"),
    "utf8",
  );
  const tasks = ROWS.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    labels: row.labels,
    depends_on: row.dependsOn,
    goal_ac: row.goalAc,
    body: row.body,
  }));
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

function adapterOf(snapshot, overrides = {}) {
  const built = TA.createTaskDomainAnalyzer({ snapshot, transport: "model", answerProtocol: "compact", ...overrides });
  assert.equal(built.ok, true, `the compact analyzer refused to construct: ${JSON.stringify(built).slice(0, 600)}`);
  return built.value;
}

function registryOf(adapter) {
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, adapter);
  assert.equal(registered.ok, true, `the adapter did not register: ${JSON.stringify(registered)}`);
  return registry;
}

/** The accepted plan, built by the SAME compact adapter the run will execute. */
function acceptedPlanOf(adapter, snapshot) {
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(input.ok, true, JSON.stringify(input));
  const planned = adapter.plan(input.value, BUDGET);
  assert.equal(planned.ok, true, `the plan did not build: ${JSON.stringify(planned).slice(0, 400)}`);
  return planned.value;
}

function prepareRun(workspace, snapshot, plan, retries) {
  const prepared = S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    synthesis: { source: "model", role: "report-synthesizer", limits: LIMITS(retries) },
    hostArgv: HOST_ARGV,
    analyzerAdapters: registryOf(adapterOf(snapshot)),
    domainHandoff: {
      snapshot,
      plan,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  return prepared;
}

async function execute(workspace, prepared, snapshot, call) {
  const adapter = adapterOf(snapshot);
  return S.executeReportRun({
    root: workspace.root,
    runId: prepared.runId,
    call,
    analyzerAdapters: registryOf(adapter),
    hostArgv: HOST_ARGV,
  });
}

// ── the offline caller: a reply DERIVED FROM THE PROMPT IT WAS GIVEN ───────────────────────────
//
// ⛔ Nothing here is a recorded fixture: the reply is written from the prompt's own printed header
// (its catalog refs, its task rows, its digests), so the arm under test can never be satisfied by
// material the run did not actually print. `mutate` lets an arm corrupt ONE property deterministically.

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

function unitReply(header) {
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

function synthesisReply(header) {
  const members = header.tasks.map((task) => ({ taskRef: task.ref, labels: task.labels }));
  const common = header.tasks[0].labels.filter((label) => header.tasks.every((task) => task.labels.includes(label)));
  return {
    schema: header.answerSchema,
    shardId: header.shardId,
    corpusDigest: header.corpusDigest,
    catalogDigest: header.catalogDigest,
    themes: [{
      key: "thm-witness",
      title: "the witness cluster",
      summary: "both frozen rows carry the label this theme names",
      labels: [common[0] ?? members[0].labels[0]],
      members,
      basis: { kind: "none", value: null },
      evidence: [header.tasks[0].sections[0].ref],
    }],
    relations: [],
  };
}

/** A caller that answers from the prompt and records every request it received. `mutate` may return
 *  a replacement text for the Nth call to one shard (or null to answer normally). */
function callerFor({ mutate = null, tokens = 40 } = {}) {
  const calls = [];
  const call = async (request) => {
    const prompt = String(request.prompt ?? "");
    const header = headerOf(prompt);
    const index = calls.length;
    calls.push({ prompt, shardId: header.shardId, pass: header.pass, header });
    const replacement = mutate === null ? null : mutate({ header, prompt, index, calls });
    const text = replacement ?? JSON.stringify(header.pass === "task-synthesis" ? synthesisReply(header) : unitReply(header));
    return { text, usage: { actualTokens: tokens }, attempts: 1, invocations: 1, servedModel: "fake-domain-model", terminal: "ok" };
  };
  return { call, calls };
}

const shardCalls = (calls, shardId) => calls.filter((entry) => entry.shardId === shardId);

// ══ 1. ONE REPAIR, AND THE REPAIRED ANSWER PUBLISHES ═══════════════════════════════════════════

test("1 ONE repair: an out-of-catalog token costs one corrected ask, and the valid second reply publishes", async () => {
  const ws = makeWorkspace("one-repair");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  const prepared = prepareRun(ws, snapshot, plan, 1);

  const unitShardId = plan.shards[0].shardId;
  const call = callerFor({
    mutate: ({ header, calls }) => {
      if (header.shardId !== unitShardId || shardCalls(calls, unitShardId).length > 1) return null;
      // THE DEFECT'S OWN SHAPE (Q8 `u012`): a reference to an ordinal this shard's catalog never
      // printed. Nothing else about the reply is wrong, so the repair note is the only thing that
      // can change attempt 2.
      const reply = unitReply(header);
      reply.tasks[0].development.evidence = [`s${header.catalog.tag}-99`];
      return JSON.stringify(reply);
    },
  });
  const result = await execute(ws, prepared, snapshot, call.call);

  assert.equal(result.run.phase, "succeeded", `the repaired run did not publish: ${result.error}`);
  const shardCallsHere = shardCalls(call.calls, unitShardId);
  assert.equal(shardCallsHere.length, 2, `the refused shard was asked ${shardCallsHere.length} time(s), not 2`);

  // ── ATTEMPT 2 IS A DIFFERENT PROMPT, AND IT CARRIES THE NOTE ────────────────────────────────
  const [first, second] = shardCallsHere;
  assert.notEqual(second.prompt, first.prompt, "attempt 2 re-sent the identical prompt — the blind retry this task replaces");
  assert.match(second.prompt, new RegExp(RR.REPAIR_NOTE_MARKER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "attempt 2 carries no repair note");
  assert.match(second.prompt, /answer-unknown-ref/, "the note does not name the refusal code");
  assert.match(second.prompt, new RegExp(`t${first.header.catalog.tag}-01`), "the note does not print this shard's task token range");
  assert.match(second.prompt, new RegExp(`s${first.header.catalog.tag}-01`), "the note does not print this shard's section token range");
  assert.ok(second.prompt.startsWith(first.prompt), "the repaired prompt must keep the shard's own bytes UNCHANGED and append the note");

  // ── THE LINEAGE IS ON THE LEDGER, AND ON THE SHARD CACHE ──────────────────────────────────
  const ledger = result.run.modelCalls.filter((record) => record.callId === unitShardId);
  assert.equal(ledger.length, 2, `the ledger holds ${ledger.length} record(s) for the repaired shard`);
  assert.equal(ledger[0].status, "failed");
  assert.equal(ledger[0].terminal, "answer-unknown-ref");
  assert.equal(ledger[0].repair ?? null, null, "the first ask must not claim a repair");
  assert.equal(ledger[1].status, "ok");
  const lineage = ledger[1].repair;
  assert.ok(lineage, "the repaired attempt's ledger record carries no lineage");
  assert.equal(lineage.refusal.code, "answer-unknown-ref");
  assert.equal(lineage.noteHash, sha256(second.prompt.slice(first.prompt.length + "\n\n---\n".length).replace(/\n$/, "")));
  assert.equal(lineage.basePromptHash, sha256(first.prompt));
  assert.equal(lineage.promptHash, sha256(second.prompt));
  assert.notEqual(lineage.promptHash, lineage.basePromptHash);
  assert.equal(lineage.refusedAttempt, 1);

  const shardsDir = path.join(ws.root, ".quay", "reports", "analyzers", DOMAIN_KIND, "shards");
  const shardFile = fs.readdirSync(shardsDir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join(shardsDir, name))
    .find((candidate) => JSON.parse(fs.readFileSync(candidate, "utf8")).shardId === unitShardId);
  assert.ok(shardFile, "the repaired shard was not written to the shard cache");
  const stored = JSON.parse(fs.readFileSync(shardFile, "utf8"));
  assert.deepEqual(stored.repair, lineage, "the shard cache does not carry the SAME lineage the ledger does");
  assert.equal(stored.rawText, JSON.stringify(unitReply(first.header)), "the stored raw reply is not the ACCEPTED (repaired) attempt's bytes");

  const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
  assert.equal(artifact.state, "ok", artifact.reason);
});

// ══ 2. A SECOND REFUSAL FAILS WITH ITS OWN CODE, AFTER `retries + 1` ATTEMPTS ═════════════════

test("2 a second refusal fails with ITS code after exactly retries + 1 attempts", async () => {
  const ws = makeWorkspace("second-refusal");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  const prepared = prepareRun(ws, snapshot, plan, 1);
  const unitShardId = plan.shards[0].shardId;

  const call = callerFor({
    mutate: ({ header, calls }) => {
      if (header.shardId !== unitShardId) return null;
      const prior = shardCalls(calls, unitShardId).length;
      if (prior === 1) {
        const reply = unitReply(header);
        reply.tasks[0].development.evidence = [`s${header.catalog.tag}-99`];
        return JSON.stringify(reply);
      }
      // THE SECOND refused reply names ITS OWN defect: prose where one JSON answer object was asked
      // for (`answer-malformed-json`). There is no attempt left, so it is the shard's named failure.
      return "the reply is prose about an answer, not an answer object";
    },
  });
  const result = await execute(ws, prepared, snapshot, call.call);

  assert.equal(result.run.phase, "failed", `the run was expected to fail, got ${result.run.phase}`);
  assert.match(String(result.error), /answer-malformed-json/, `the failure is not the SECOND refusal's code: ${result.error}`);
  assert.equal(shardCalls(call.calls, unitShardId).length, 2, "the attempt cap is retries + 1");
  const ledger = result.run.modelCalls.filter((record) => record.callId === unitShardId);
  assert.equal(ledger.length, 2, `both attempts must be LEDGERED, found ${ledger.length}`);
  assert.deepEqual(ledger.map((record) => record.terminal), ["answer-unknown-ref", "answer-malformed-json"]);
  assert.ok(ledger[1].repair, "the second (repaired) attempt's lineage is missing");
  assert.equal(ledger[1].repair.refusal.code, "answer-unknown-ref");
});

// ══ 3. `retries: 0` ⇒ ONE ATTEMPT AND NO NOTE ═════════════════════════════════════════════════

test("3 retries: 0 yields ONE attempt and NO note — the repair never widens the declared budget", async () => {
  const ws = makeWorkspace("retries-zero");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  const prepared = prepareRun(ws, snapshot, plan, 0);
  const unitShardId = plan.shards[0].shardId;

  const call = callerFor({
    mutate: ({ header }) => {
      if (header.shardId !== unitShardId) return null;
      const reply = unitReply(header);
      reply.tasks[0].development.evidence = [`s${header.catalog.tag}-99`];
      return JSON.stringify(reply);
    },
  });
  const result = await execute(ws, prepared, snapshot, call.call);

  assert.equal(result.run.phase, "failed", "a repairable refusal with no declared retry must still fail");
  assert.match(String(result.error), /answer-unknown-ref/);
  const here = shardCalls(call.calls, unitShardId);
  assert.equal(here.length, 1, `the declared cap is 1 attempt, the shard was asked ${here.length} time(s)`);
  for (const entry of call.calls) {
    assert.equal(entry.prompt.includes(RR.REPAIR_NOTE_MARKER), false, "a repair note was attached although the run declared no retry");
  }
  const ledger = result.run.modelCalls.filter((record) => record.callId === unitShardId);
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].repair ?? null, null);
});

// ══ 4. A SEMANTIC REFUSAL IS ASKED ONCE — IT IS NEVER BLIND-RE-ASKED ═══════════════════════════

test("4 ARM SEMANTIC: a factual refusal is asked EXACTLY ONCE — never blind-re-asked", async () => {
  const ws = makeWorkspace("non-repairable");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  // `retries: 2` on purpose: the claim below is that the FIRST refusal terminates the shard even
  // with a second attempt still in the declared budget. With `retries: 1` the two readings would be
  // indistinguishable from 「the cap ran out」 — 硬规则 3b.
  const prepared = prepareRun(ws, snapshot, plan, 2);
  const synthesisShardId = TP.TASK_SYNTHESIS_SHARD_ID;

  const call = callerFor({
    mutate: ({ header }) => {
      if (header.pass !== "task-synthesis") return null;
      // A member claiming a label its frozen row does not carry: a FACT reading, ⛔ never a format one.
      const reply = synthesisReply(header);
      reply.themes[0].members[0].labels = [...reply.themes[0].members[0].labels, "invented-label"];
      return JSON.stringify(reply);
    },
  });
  const result = await execute(ws, prepared, snapshot, call.call);

  assert.equal(result.run.phase, "failed");
  assert.match(String(result.error), /answer-unlabelled-member/, `the refusal is not the factual one: ${result.error}`);
  const here = shardCalls(call.calls, synthesisShardId);
  assert.equal(here.length, 1, "a semantic refusal must NOT be re-asked: a byte-identical re-ask cannot carry new information");
  const ledger = result.run.modelCalls.filter((record) => record.callId === synthesisShardId);
  assert.equal(ledger.length, 1, `exactly one attempt must be LEDGERED, found ${ledger.length}`);
  assert.equal(ledger[0].terminal, "answer-unlabelled-member");
  assert.equal(ledger[0].repair ?? null, null, "a factual refusal must never carry repair lineage");
});

// ══ 4b. ARM FORM: THE NEGATIVE CONTROL — A MALFORMED REPLY IS STILL RE-ASKED ══════════════════

test("4b ARM FORM: a malformed reply is REPAIRED once, then still BLIND-RE-ASKED — never dropped", async () => {
  const ws = makeWorkspace("form-retry");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  // `retries: 2` ⇒ three attempts: ① malformed (repairable) → ② the REPAIR ask, also malformed
  // (the repair is now spent) → ③ the blind re-ask of the shard's own bytes, which answers.
  const prepared = prepareRun(ws, snapshot, plan, 2);
  const synthesisShardId = TP.TASK_SYNTHESIS_SHARD_ID;

  const call = callerFor({
    mutate: ({ header, calls }) => {
      if (header.pass !== "task-synthesis") return null;
      return shardCalls(calls, synthesisShardId).length <= 2 ? "the reply is prose about an answer, not an answer object" : null;
    },
  });
  const result = await execute(ws, prepared, snapshot, call.call);

  assert.equal(result.run.phase, "succeeded", `the form retry did not recover: ${result.error ?? ""}`);
  const here = shardCalls(call.calls, synthesisShardId);
  assert.equal(here.length, 3, `a FORM defect must still consume the declared attempts, found ${here.length} call(s)`);
  assert.notEqual(here[1].prompt, here[0].prompt, "the first re-ask is the REPAIR (it carries a note)");
  assert.equal(here[2].prompt, here[0].prompt, "once the repair is spent, a FORM defect is re-asked BYTE-IDENTICALLY");
  const ledger = result.run.modelCalls.filter((record) => record.callId === synthesisShardId);
  assert.deepEqual(ledger.map((record) => record.terminal), ["answer-malformed-json", "answer-malformed-json", "ok"]);
  assert.equal(ledger[1].repair?.refusal?.code, "answer-malformed-json", "attempt 2 is the repair of attempt 1");
  assert.equal(ledger[2].repair ?? null, null, "the blind re-ask carries no lineage");
});

// ══ 4b2. ARM FORM AT THE AC'S OWN BUDGET: `retries: 1` BUYS THE SECOND ASK ═════════════════════
//
// 4b runs `retries: 2` on purpose — three attempts are the ONLY way to reach the blind re-ask of a
// REPAIRABLE form code — so 4b alone does NOT pay AC-4's literal figure (`retries: 1` ⇒ 2 calls,
// 硬规则 4c: a criterion must be paid by a reading that survives the change of shape). This arm is
// that figure and nothing wider: with ONE declared retry the malformed shard is asked exactly
// twice, the second being the repair ask, and the shard then fails BY NAME — no third ask exists.

test("4b2 ARM FORM at the AC's own budget: retries:1 pays exactly two asks", async () => {
  const ws = makeWorkspace("form-retry-one");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  const prepared = prepareRun(ws, snapshot, plan, 1);
  const synthesisShardId = TP.TASK_SYNTHESIS_SHARD_ID;

  const call = callerFor({
    // EVERY synthesis attempt is prose: attempt 1 is the defect, attempt 2 (the repair ask) repeats
    // it, and the declared budget is then spent.
    mutate: ({ header }) => (header.pass === "task-synthesis" ? "the reply is prose about an answer, not an answer object" : null),
  });
  const result = await execute(ws, prepared, snapshot, call.call);

  const here = shardCalls(call.calls, synthesisShardId);
  assert.equal(here.length, 2, `retries:1 must buy exactly two asks for a FORM defect, found ${here.length}`);
  const ledger = result.run.modelCalls.filter((record) => record.callId === synthesisShardId);
  assert.deepEqual(ledger.map((record) => record.terminal), ["answer-malformed-json", "answer-malformed-json"]);
  assert.equal(ledger[1].repair?.refusal?.code, "answer-malformed-json", "the second ask is the FORM repair, not a blind re-send");
  assert.equal(result.run.phase, "failed", `with the declared budget spent the shard must fail, got ${result.run.phase}`);
  assert.match(String(result.error), /answer-malformed-json/, `the failure is not the shard's own code: ${result.error}`);
});

// ══ 4b3. ARM SHAPE-INVALID: A FIELD OF THE WRONG SHAPE GETS THE NOTE, NOT A BLIND RE-ASK ════════

test("4b3 ARM SHAPE-INVALID: a mistyped field is REPAIRED with the note, ⛔ not blindly re-asked", async () => {
  const ws = makeWorkspace("shape-invalid");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  const prepared = prepareRun(ws, snapshot, plan, 1);
  const synthesisShardId = TP.TASK_SYNTHESIS_SHARD_ID;

  const call = callerFor({
    mutate: ({ header }) => {
      if (header.pass !== "task-synthesis") return null;
      // PROSE where the contract declares an array of citations — the exact defect measured on
      // wesep's `u009` (28,542 tokens, twice, byte-identical, both refused `answer-shape-invalid`).
      const reply = synthesisReply(header);
      reply.themes[0].evidence = "the witness section supports this cluster";
      return JSON.stringify(reply);
    },
  });
  const result = await execute(ws, prepared, snapshot, call.call);

  const here = shardCalls(call.calls, synthesisShardId);
  assert.equal(here.length, 2, `retries:1 must buy exactly two asks, found ${here.length}`);
  assert.notEqual(here[1].prompt, here[0].prompt, "the second ask must be the REPAIR (it carries a note), ⛔ never a byte-identical re-ask");
  assert.match(notePartOf(here[1].prompt), /answer-shape-invalid/, "the note does not name the refusal it answers");
  const ledger = result.run.modelCalls.filter((record) => record.callId === synthesisShardId);
  assert.deepEqual(ledger.map((record) => record.terminal), ["answer-shape-invalid", "answer-shape-invalid"]);
  assert.equal(ledger[1].repair?.refusal?.code, "answer-shape-invalid", "the repaired attempt carries no lineage");
});

// ══ 4c. ARM FIDELITY: A DRIFTED RELATION IS REPAIRED FROM THE UNIT'S OWN PRINTED ANSWER ═════════

/** The relation ONE unit records, in the compact wire shape (`from`/`to` = task tokens, `evidence`
 *  = citation tokens). Both endpoints live in the SAME unit, so the cross-unit two-side floor does
 *  not apply. */
function unitRelationReply(header) {
  return {
    kind: "precedes",
    direction: "forward",
    from: header.tasks[0].ref,
    to: header.tasks[1].ref,
    labels: [],
    note: "the unit's own reading of this link",
    evidence: [header.tasks[0].sections[0].ref, header.tasks[1].sections[0].ref],
  };
}

/** The EVIDENCE a unit answer printed, carried into the reduce. Since prompt v9 (task
 *  gap-domain-history-synthesis-units-printed-in-v4-citation-form) the GLOBAL prompt's `units[]` block
 *  prints each citation as the catalog TOKEN this same prompt carries, so the copy a model performs is
 *  the IDENTITY map: ⛔ no locator lookup, ⛔ no invented id. A decoded (v4-shaped) citation here would
 *  mean the block regressed to the spelling the codec refuses — which is exactly what this arm would
 *  then be unable to repair. */
function copiedEvidenceOf(recorded) {
  return (recorded.evidence ?? []).map((ref) => {
    assert.equal(typeof ref, "string", `the units block printed a ${typeof ref} citation instead of a catalog token: ${JSON.stringify(ref)}`);
    assert.match(ref, /^[tsf][0-9a-f]{6}-\d{2}$/, `the units block printed ${JSON.stringify(ref)}, which is not a catalog token`);
    return ref;
  });
}

/** The task TOKEN for a resolved task id, from the same printed catalog. */
function tokenOfTask(header, taskId) {
  const hit = (header.catalog?.refs ?? []).find((entry) => entry.kind === "task" && entry.taskId === taskId);
  assert.ok(hit, `no catalog token names task ${JSON.stringify(taskId)}`);
  return hit.ref;
}

/** The note half of a repaired prompt — everything from the marker down. */
function notePartOf(prompt) {
  const at = prompt.indexOf(RR.REPAIR_NOTE_MARKER);
  assert.notEqual(at, -1, "the repaired prompt carries no note");
  return prompt.slice(at);
}

test("4c ARM FIDELITY: a drifted relation is repaired — attempt 2 copies the unit's own reading", async () => {
  const ws = makeWorkspace("fidelity-repair");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  const prepared = prepareRun(ws, snapshot, plan, 1);
  const synthesisShardId = TP.TASK_SYNTHESIS_SHARD_ID;

  const call = callerFor({
    mutate: ({ header, calls }) => {
      if (header.pass !== "task-synthesis") {
        const reply = unitReply(header);
        // A one-task unit cannot carry a relation; the plan puts both witness rows in one unit.
        if (header.tasks.length >= 2) reply.relations = [unitRelationReply(header)];
        return JSON.stringify(reply);
      }
      const source = (header.units ?? []).find((unit) => Array.isArray(unit.answer?.relations) && unit.answer.relations.length > 0);
      assert.ok(source, "no unit answer carries the relation the global pass must reduce");
      const recorded = source.answer.relations[0];
      // ⛔ The reduce carries the relation with the unit's OWN note — this is the legal reading. The
      // endpoints are still DECODED (a unit answer names them by frozen id), so they are carried back
      // as the `t…` tokens this prompt printed; the EVIDENCE, by contrast, is printed as tokens
      // already (prompt v9), so its copy is byte-identical.
      const carried = {
        kind: recorded.kind,
        direction: recorded.direction,
        from: tokenOfTask(header, recorded.fromRef),
        to: tokenOfTask(header, recorded.toRef),
        labels: Array.isArray(recorded.labels) ? recorded.labels : [],
        note: recorded.note,
        evidence: copiedEvidenceOf(recorded),
      };
      const reply = synthesisReply(header);
      // FIRST synthesis attempt RE-WORDS the note (the unit's relation with a different note).
      reply.relations = [shardCalls(calls, synthesisShardId).length === 1 ? { ...carried, note: `${carried.note} — re-worded by the reduce` } : carried];
      return JSON.stringify(reply);
    },
  });
  const result = await execute(ws, prepared, snapshot, call.call);

  const here = shardCalls(call.calls, synthesisShardId);
  assert.equal(here.length, 2, `a fidelity refusal must be REPAIRED (2 asks), found ${here.length}`);
  assert.notEqual(here[1].prompt, here[0].prompt, "the repaired attempt must not be a byte-identical re-ask");
  const note = notePartOf(here[1].prompt);
  assert.match(note, /answer-relation-drift/, "the note does not name the refusal it answers");
  assert.match(note, /FIDELITY to the unit readings/, "the note is not the FIDELITY body");
  assert.doesNotMatch(note, /[tsf][0-9a-f]{6}-[0-9]{2}/, "a fidelity note must print no catalog token — it corrects copying, not reference-finding");
  const ledger = result.run.modelCalls.filter((record) => record.callId === synthesisShardId);
  assert.deepEqual(ledger.map((record) => record.terminal), ["answer-relation-drift", "ok"]);
  assert.equal(ledger[1].repair?.refusal?.code, "answer-relation-drift", "the repaired attempt carries no lineage");
  assert.equal(result.run.phase, "succeeded", `the repaired run did not publish: ${result.error ?? ""}`);
});

// ══ 5. THE TABLE: EXACTLY THIRTEEN REPAIRABLE CODES, EACH WITH ITS OWN NOTE KIND, ELSE FAIL CLOSED ══

test("5 the refusal families are ONE table: thirteen repairable codes, each with a note kind", () => {
  const expected = [
    "answer-unknown-ref",
    "answer-foreign-ref",
    "answer-ref-kind-mismatch",
    "answer-fact-unbound-task",
    // task gap-domain-history-prose-token-resolution: an id-shaped string written INSIDE prose
    // (`rep-20270101T061738Z-852dd9`'s `tbbd11d-…` relation note) — a reference defect like its four
    // siblings, answered by re-reading the prompt, so it belongs in THIS family and nowhere else.
    "answer-prose-ref-unresolved",
    "answer-malformed-json",
    "answer-not-an-object",
    // task gap-domain-history-form-refusals-get-the-repair-note: a FIELD of the wrong shape is the
    // same class as bytes of the wrong shape — the declared shape is what the note states, and a
    // naked blind re-ask reproduced wesep's `u009` answer byte for byte (28,542 tokens, twice).
    "answer-shape-invalid",
    "answer-relation-drift",
    "answer-omitted-relation",
    "answer-theme-basis-mismatch",
    // task gap-domain-history-truncated-citation-must-declare-prefix: a citation of a section the
    // prompt only printed as a PREFIX must DECLARE it (`readPrefix: true`). Two codes, one repair
    // class: the refusal NAMES the field path and both lengths, so a `reference` note carries the
    // whole correction — and its mirror (a declaration on a section that fits the window) is repaired
    // the same way, by dropping a field. ⛔ Neither is repairable by copying a prior reading and ⛔
    // neither is a blind re-ask (the bytes were well-formed; the citation was not).
    "answer-truncated-citation-undeclared",
    "answer-prefix-declaration-unfounded",
  ].sort();
  assert.deepEqual([...RR.REPAIRABLE_REFUSAL_CODES].sort(), expected, "the repairable family moved");
  assert.equal(Object.keys(RR.REFUSAL_REPAIR_TABLE).length, expected.length + RR.NON_REPAIRABLE_REFUSAL_CODES.length);
  for (const code of expected) assert.equal(RR.isRepairableRefusal(code), true, `${code} is not repairable`);
  for (const code of RR.NON_REPAIRABLE_REFUSAL_CODES) {
    assert.equal(RR.refusalFamily(code), "not-repairable", `${code} must not be repairable`);
  }
  // EVERY repairable code states WHICH correction its note makes — ⛔ never a silent default, because
  // a `reference` note attached to a fidelity refusal would tell the model to hunt for a token that
  // is not its problem.
  assert.deepEqual(Object.keys(RR.REPAIR_NOTE_KIND).sort(), expected, "a repairable code has no explicit note kind");
  for (const code of ["answer-relation-drift", "answer-omitted-relation"]) {
    assert.equal(RR.repairNoteKind(code), "fidelity", `${code} must take the fidelity note`);
  }
  assert.equal(RR.repairNoteKind("answer-theme-basis-mismatch"), "internal", "a self-inconsistency must take the INTERNAL note");
  // ⛔ THE TRUNCATION CODES TAKE THEIR OWN BODY, and the reason is a measured contradiction rather
  // than taste: `referenceNoteBody` closes with 「replace every citation with exactly one of the tokens
  // above」, which is the BARE-TOKEN spelling the truncation rule refuses. rep-20270101T143424Z-2fe2d7
  // spent its one repair on `answer-unknown-ref`; the reply came back citing a truncated section as a
  // bare token, having been told by that very note to do so.
  for (const code of ["answer-truncated-citation-undeclared", "answer-prefix-declaration-unfounded"]) {
    assert.equal(RR.repairNoteKind(code), "declaration", `${code} must take the DECLARATION note`);
  }
  // ⛔ A SYNTHETIC catalog is enough HERE and is the right instrument: this arm judges the note's
  // BYTES (which spellings it teaches), not the catalog build — arm 6 derives a real one.
  const CATALOG = Object.freeze({
    tag: "abcdef",
    tasks: [{ ref: "tabcdef-01" }, { ref: "tabcdef-02" }],
    sections: [{ ref: "sabcdef-01" }],
    facts: [{ ref: "fabcdef-01" }],
  });
  const declarationNote = RR.repairNoteFor(
    { code: "answer-truncated-citation-undeclared", subject: "synthesis.themes[0].evidence[0].readPrefix", reason: "a frozen section of 1106 chars, but the prompt printed only its first 600" },
    CATALOG,
  );
  assert.match(declarationNote, /"readPrefix": true/, "the note must print the declaration spelling verbatim");
  assert.match(declarationNote, /excerptTruncated: false/, "the note must state the OTHER spelling too, or it trades one trap for another");
  assert.doesNotMatch(declarationNote, /every citation replaced by exactly one of the tokens/, "the reference body's closing instruction would re-teach the refused spelling");
  assert.match(declarationNote, /⛔ A fact token never takes the declaration/);
  // ⛔ AND THE ASSOCIATION CODE TAKES ITS OWN BODY, for the same measured reason: `reference` answers
  // 「cite a token this prompt printed」, but a reply refused here ALREADY cited a printed token — the
  // defect is that the fact's own `taskIds` do not name the task the claim is about.
  // rep-20270101T161729Z-8d0558 (unit u006) spent 38,152 tokens on the first attempt and 6,315 on a
  // repair that died here.
  assert.equal(RR.repairNoteKind("answer-fact-unbound-task"), "association", "a wrong-task fact citation must take the ASSOCIATION note");
  const associationNote = RR.repairNoteFor(
    { code: "answer-fact-unbound-task", subject: "unit.tasks[0].development.evidence[5]", reason: "the reference cites event:lifecycle-07b6…, whose OWN declared task association is [\"gap-layout-multiscale-samples\"] — it does not name \"gap-layout-module-grouping-hubs\"" },
    CATALOG,
  );
  assert.match(associationNote, /taskIds/, "the note must point at the field the fact rows print");
  assert.match(associationNote, /⛔ not an association/, "the note must refuse 「printed here ⇒ supports this task」");
  assert.match(associationNote, /Do ONE of two things/, "the note must name BOTH corrections, or the reply can only guess which one is wanted");
  assert.doesNotMatch(associationNote, /every citation replaced by exactly one of the tokens/, "the reference body's instruction is what a wrong-task citation already obeyed");
  assert.doesNotMatch(associationNote, /[tsf][0-9a-f]{6}-[0-9]{2}/, "an association note must name no catalog token — the correction is a task binding, not a lookup");
  for (const code of expected.filter((entry) => !["answer-relation-drift", "answer-omitted-relation", "answer-theme-basis-mismatch", "answer-truncated-citation-undeclared", "answer-prefix-declaration-unfounded", "answer-fact-unbound-task"].includes(entry))) {
    assert.equal(RR.repairNoteKind(code), "reference", `${code} must take the reference note`);
  }
  // THE SECOND, INDEPENDENT DECISION: a blind re-ask is worth its cost only for a FORM defect.
  assert.deepEqual([...RR.BLIND_RETRY_REFUSAL_CODES].sort(), ["answer-invalid", "answer-malformed-json", "answer-not-an-object", "answer-shape-invalid", "answer-truncated"]);
  for (const code of ["answer-relation-drift", "answer-omitted-relation", "answer-unknown-ref", "answer-unlabelled-member"]) {
    assert.equal(RR.isBlindRetryableRefusal(code), false, `${code} must never be blind-re-asked`);
  }
  // FAIL-CLOSED: a code nobody classified is not repairable — including a code that does not exist.
  for (const code of ["answer-a-code-that-does-not-exist", "answer-incomplete-unit", "THREW", "TIMEOUT", ""]) {
    assert.equal(RR.refusalFamily(code), "not-repairable", `${JSON.stringify(code)} must fail closed`);
    assert.equal(RR.repairNoteKind(code), null, `${JSON.stringify(code)} must have NO note kind`);
    assert.equal(RR.isBlindRetryableRefusal(code), false, `${JSON.stringify(code)} must not be blind-re-asked`);
  }
  assert.equal(RR.refusalFamily(null), "not-repairable");
  assert.equal(RR.refusalFamily(undefined), "not-repairable");
  assert.equal(RR.repairNoteKind(null), null);
  assert.equal(RR.isBlindRetryableRefusal(undefined), false);
});

// ══ 6. THE NOTE: DETERMINISTIC, BOUNDED, AND CARRYING NO FROZEN CONTENT ═══════════════════════

test("6 the note is deterministic for (refusal, catalog), bounded, and carries no frozen corpus content", async () => {
  const ws = makeWorkspace("note");
  const snapshot = freezeBound(ws);
  const adapter = adapterOf(snapshot);
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(input.ok, true);
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), 2);
  const catalog = CA.unitCatalogOf(corpus, units[0], input.value.inputHash);

  const refusal = { code: "answer-unknown-ref", subject: "unit.tasks[0].development.evidence[0]", reason: `reference "s${catalog.tag}-99" is tagged with this catalog but binds nothing in it` };
  const first = RR.repairNoteFor(refusal, catalog);
  const again = RR.repairNoteFor({ ...refusal }, catalog);
  assert.equal(again, first, "the same (refusal, catalog) produced two different notes");
  const other = RR.repairNoteFor({ ...refusal, code: "answer-not-an-object" }, catalog);
  assert.notEqual(other, first, "the note does not name the refusal code");

  // ── BOUNDED: the validator's reason is CAPPED, so the note's cost is not the refusal's verbosity.
  const longReason = "x".repeat(5000);
  const capped = RR.repairNoteFor({ ...refusal, reason: longReason }, catalog);
  assert.ok(capped.length < first.length + RR.REPAIR_REASON_CAP + 40, `an unbounded reason leaked into the note (${capped.length} chars)`);
  assert.ok(capped.includes("…"), "a capped reason is not marked as truncated");

  // ── NO FROZEN CONTENT: nothing the corpus says, only which tokens the prompt printed.
  for (const task of corpus.tasks) {
    for (const section of task.sections) {
      assert.equal(first.includes(section.heading), false, `the note leaks the frozen heading ${JSON.stringify(section.heading)}`);
      const excerpt = String(section.excerpt ?? "");
      if (excerpt.length >= 24) assert.equal(first.includes(excerpt.slice(0, 24)), false, "the note leaks a frozen excerpt");
    }
    assert.equal(first.includes(task.recordHash), false, "the note leaks a frozen record hash");
  }
  assert.equal(first.includes(catalog.digest), false, "the note leaks the catalog digest");
  assert.equal(first.includes(catalog.bindingDigest), false, "the note leaks the catalog binding digest");

  // ── THE TOKEN RANGES ARE THE SHARD'S OWN, INCLUDING 「none printed」 FOR AN ABSENT KIND.
  assert.match(first, new RegExp(`t${catalog.tag}-01 \\.\\. t${catalog.tag}-0${catalog.tasks.length}`));
  assert.match(first, new RegExp(`s${catalog.tag}-01`));
  assert.match(first, /none printed/);
  const rebuilt = RR.repairLineageOf({ basePrompt: "BASE", refusal, catalog, refusedAttempt: 1 });
  assert.equal(rebuilt.lineage.noteHash, sha256(first));
  assert.equal(rebuilt.lineage.basePromptHash, sha256("BASE"));
  assert.equal(rebuilt.lineage.promptHash, sha256(rebuilt.prompt));
  assert.ok(rebuilt.prompt.startsWith("BASE"), "the repaired prompt must not rewrite the shard's own bytes");
});

// ══ 7. THE REPAIRED SHARD IS REUSED WITH ZERO CALLS — AND A TAMPERED LINEAGE REFUSES BY NAME ═══

test("7 a repaired shard replays from the cache with ZERO invocations, and a tampered lineage refuses by name", async () => {
  const ws = makeWorkspace("replay");
  const snapshot = freezeBound(ws);
  const plan = acceptedPlanOf(adapterOf(snapshot), snapshot);
  const unitShardId = plan.shards[0].shardId;

  const first = prepareRun(ws, snapshot, plan, 1);
  const call = callerFor({
    mutate: ({ header, calls }) => {
      if (header.shardId !== unitShardId || shardCalls(calls, unitShardId).length > 1) return null;
      const reply = unitReply(header);
      reply.tasks[0].development.evidence = [`s${header.catalog.tag}-99`];
      return JSON.stringify(reply);
    },
  });
  const produced = await execute(ws, first, snapshot, call.call);
  assert.equal(produced.run.phase, "succeeded", produced.error);

  // ── A SECOND RUN OVER THE SAME CORPUS: the caller THROWS if it is ever invoked. ─────────────
  const second = prepareRun(ws, snapshot, plan, 1);
  let invoked = 0;
  const forbidden = async () => {
    invoked += 1;
    throw new Error("the caller must not be invoked for a cached shard");
  };
  const replayed = await execute(ws, second, snapshot, forbidden);
  assert.equal(replayed.run.phase, "succeeded", replayed.error);
  assert.equal(replayed.run.analyzer.shards.reused, plan.shards.length, `the unchanged corpus reused ${replayed.run.analyzer.shards.reused} of ${plan.shards.length} shard(s)`);
  assert.equal(replayed.run.analyzer.shards.invocations, 0, "a replay of a repaired shard must spend ZERO invocations");
  assert.equal(invoked, 0, "the caller was invoked although every shard was a cache hit");

  // ── THE TAMPERED LINEAGE: change ONE byte of the recorded repair prompt hash. ───────────────
  const shardsDir = path.join(ws.root, ".quay", "reports", "analyzers", DOMAIN_KIND, "shards");
  const file = fs.readdirSync(shardsDir).filter((name) => name.endsWith(".json"))
    .map((name) => path.join(shardsDir, name))
    .find((candidate) => JSON.parse(fs.readFileSync(candidate, "utf8")).shardId === unitShardId);
  assert.ok(file, "the repaired shard file is gone");
  const record = JSON.parse(fs.readFileSync(file, "utf8"));
  record.repair = { ...record.repair, promptHash: sha256("a prompt this run never sent") };
  fs.writeFileSync(file, JSON.stringify(record), "utf8");

  const third = prepareRun(ws, snapshot, plan, 1);
  const tampered = await execute(ws, third, snapshot, forbidden);
  assert.equal(tampered.run.phase, "failed", "a lineage that no longer rebuilds was served as a reading");
  assert.match(String(tampered.error), /repair-lineage-unrebuildable/, `the tampered lineage was not refused by name: ${tampered.error}`);
  assert.equal(invoked, 0, "a refused lineage must not fall through to a model call in this arm");
});
