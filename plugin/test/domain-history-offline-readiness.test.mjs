// @test-group engine
// plugin/test/domain-history-offline-readiness.test.mjs — THE OFFLINE READINESS WITNESS
// (task gap-domain-history-q8-offline-readiness; GOAL-932; repairs the four Q8-discovered gaps).
//
// ── WHAT THIS FILE SETTLES (and what it deliberately does NOT) ─────────────────────────────────
// Four repair legs, each with arms that can be FALSE:
//
//   1 GROUNDED CODEC      the SHIPPING codec accepts the SAME real frozen dependency written with
//                         ASCII `->` and with the Unicode arrow `→`, and refuses a malformed or
//                         multi-endpoint value as a FORMAT reading (`answer-edge-syntax-invalid`),
//                         ⛔ never as 「the corpus carries no edge」. A syntactically valid edge the
//                         corpus does NOT carry stays a FACT refusal. The other fabrications the Q4
//                         codec refuses (invented member label, nonexistent section, wrong hash,
//                         cross-scope reference, rewritten relation) still fail.
//   2 DURABLE RAW REPLY   a contract-invalid answer leaves its COMPLETE bytes + hash + attempt +
//                         producer + refusal on disk BEFORE the retry can discard it, survives a
//                         real process exit, is never a shared-cache shard / artifact / latest move,
//                         and a retried shard keeps BOTH attempts while the accepted one still
//                         populates the shard cache the resume path reads.
//   3 KIND-CORRECT VALIDATE  the PUBLIC `report validate --kind domain-history` is evaluated over the
//                         domain artifact + frozen source, and names its nonpasses: unknown kind,
//                         mismatched run kind, forged evidence, corrupt/missing frozen bytes. The
//                         legacy claims/default/latest validation is byte-for-byte unchanged.
//   4 FULL FACTS          all five available non-task families PLUS the tasks travel through the
//                         accepted public generation path (plan → run), the captured requests carry
//                         them, the persisted citations re-derive, the coverage re-derives over MORE
//                         THAN ONE PAGE, and the explicit task-only mode carries none.
//
// ⛔ No test spawns a live model, invokes a build, or asserts Q8/Q9 success. Every workspace is an
// isolated mkdtemp; every caller is a GENERATED OFFLINE launcher (announced as such) or a recorded
// replay. Offline readiness is NOT a real evaluation and NOT a release.
//
// Run: bash scripts/test.sh plugin/test/domain-history-offline-readiness.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-offline-readiness.mjs");
const PRODUCER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-real-evaluation-produce.mjs");
const HOST_SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "report-model-host.ts");
const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", HOST_SCRIPT];

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const F = await import(mod("packages/quay/src/semantic/domain-history/facts.ts"));
const CS = await import(mod("packages/quay/src/semantic/domain-history/collection-service.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const DV = await import(mod("packages/quay/src/report/domain-validation.ts"));
const AA = await import(mod("packages/quay/src/report/run-store/analyzer-attempts.ts"));
const RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
const LP = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const MS = await import(mod("packages/quay/src/report/run-store/model-shards.ts"));
const LAYOUT = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(
  mod("packages/quay/src/semantic/section-contract.ts")
);
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const DOMAIN_KIND = "domain-history";
const sha256 = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");

// ══ helpers ══════════════════════════════════════════════════════════════════════════════════

function cli(root, argv, env = {}) {
  const result = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, ...argv], {
    cwd: root,
    encoding: "utf8",
    timeout: 300_000,
    env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(REPO_ROOT, "plugin"), ...env },
  });
  let json = null;
  try {
    json = JSON.parse(String(result.stdout ?? ""));
  } catch {
    json = null;
  }
  return { exit: result.status, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? ""), json };
}

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
function taskBody(id) {
  return [
    ["Proposal", long(`${id} proposal`)],
    ["Plan", long(`${id} plan`)],
    ["Acceptance Criteria", `- [ ] ${long(`${id} ac`)}`],
    ["Definition of Done", `- [ ] ${long(`${id} dod`)}`],
  ]
    .map(([heading, text]) => `## ${heading}\n${text}\n`)
    .join("\n");
}

function taskFile({ id, title, labels, goalAc, status, dependsOn = [], body }) {
  return [
    "---",
    `id: ${id}`,
    `title: ${title}`,
    `status: ${status}`,
    "labels:",
    ...labels.map((label) => `  - ${label}`),
    ...(goalAc === null ? [] : [`goal_ac: ${goalAc}`]),
    ...(dependsOn.length === 0 ? [] : ["depends_on:", ...dependsOn.map((dep) => `  - ${dep}`)]),
    "---",
    body,
    "",
  ].join("\n");
}

const goalFile = (front, body) => ["---", ...front, "---", body, ""].join("\n");

/** An isolated, CONFIGURED workspace carrying every fact family the collectors read: a real git
 *  repository (commit), a goal store (goal), gate events + task-status events (event), worker
 *  attempts (attempt/session-ref) and the task store itself. ⛔ Nothing is copied from the live
 *  checkout — every carrier is written here. */
function makeWorkspace(tag, options = {}) {
  const root = makeTmpDir(`q8-${tag}-`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      "    mcp_entry: [\"node\", \"./bin/quay-native.ts\", \"mcp\"]",
      "    env:",
      `      QUAY_NATIVE_TASKS_DIR: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );

  const tasks = options.tasks ?? [
    { id: "Q8-A", title: "Offline readiness A", labels: ["gap", "offline"], goalAc: "AC-9101", status: "ready", dependsOn: [] },
    { id: "Q8-B", title: "Offline readiness B", labels: ["gap"], goalAc: "AC-9101", status: "done", dependsOn: ["Q8-A"] },
    { id: "Q8-C", title: "Offline readiness C", labels: ["gap", "carrier"], goalAc: "AC-9102", status: "ready", dependsOn: [] },
  ];
  for (const task of tasks) {
    fs.writeFileSync(path.join(root, "tasks", `${task.id}.md`), taskFile({ ...task, body: taskBody(task.id) }), "utf8");
  }

  fs.writeFileSync(path.join(root, "goals", "GOAL-9100.md"), goalFile([
    "id: GOAL-9100",
    "title: The offline readiness goal",
    "status: active",
    "kind: goal",
  ], "## Outcomes\n\nOffline readiness is witnessed.\n"), "utf8");
  // MORE goals than one collection page (DEFAULT_PAGE_SIZE = 25), so the coverage reading must
  // re-derive over SEVERAL pages rather than a single window (leg 4).
  const extraGoals = options.extraGoals ?? 30;
  for (let index = 0; index < extraGoals; index += 1) {
    const id = `AC-${9200 + index}`;
    fs.writeFileSync(path.join(root, "goals", `${id}.md`), goalFile([
      `id: ${id}`,
      `title: Criterion ${index}`,
      "status: active",
      "kind: criterion",
      "goal: GOAL-9100",
      `criterion: "node -e \\"process.exit(0)\\""`,
    ], "## Evidence\n\nPending.\n"), "utf8");
  }
  fs.writeFileSync(path.join(root, "goals", "AC-9101.md"), goalFile([
    "id: AC-9101",
    "title: Offline readiness is evaluated",
    "status: achieved",
    "kind: criterion",
    "goal: GOAL-9100",
    'criterion: "node -e \\"process.exit(0)\\""',
  ], "## Evidence\n\nWitnessed.\n"), "utf8");
  fs.writeFileSync(path.join(root, "goals", "AC-9102.md"), goalFile([
    "id: AC-9102",
    "title: Facts survive a reread",
    "status: active",
    "kind: criterion",
    "goal: GOAL-9100",
    'criterion: "node -e \\"process.exit(0)\\""',
  ], "## Evidence\n\nNot yet.\n"), "utf8");

  fs.writeFileSync(
    path.join(root, ".quay", "gate-events.jsonl"),
    [
      { id: "11111111-1111-4111-8111-111111111111", item_id: "Q8-A", gate: "acceptance", verdict: "fail", at: "2026-12-30T09:00:00.000Z" },
      { id: "22222222-2222-4222-8222-222222222222", item_id: "Q8-B", gate: "acceptance", verdict: "pass", at: "2026-12-30T09:30:00.000Z" },
      { id: "33333333-3333-4333-8333-333333333333", item_id: "Q8-C", gate: "acceptance", verdict: "pass", at: "2026-12-30T10:00:00.000Z" },
    ].map((event) => JSON.stringify({
      id: event.id,
      item_id: event.item_id,
      pipeline_id: event.item_id,
      gate: event.gate,
      actor: "test",
      verdict: event.verdict,
      timestamp: event.at,
      payload: {},
    })).join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, ".quay", "worker-outcome.jsonl"),
    JSON.stringify({
      ts: "2026-12-30T08:10:00.000Z", task: "Q8-A", selector_reason: "first", exit_code: 0, signal: null,
      wall_clock_ms: 60_000, final_state: "completed", failure_reason: null,
      started_at: "2026-12-30T08:00:00.000Z", ended_at: "2026-12-30T08:10:00.000Z", worker_pid: 111, run_id: "wk-q8",
      in_flight_count: 1, timed_out: false, session_id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
      mechanical_fan_in: { outcome: "landed", step: null, reason: null, landedSha: "abc1234" },
      dispatched_at: "2026-12-30T08:00:00.000Z", worker_exited_at: "2026-12-30T08:10:00.000Z",
      fanin_ended_at: "2026-12-30T08:12:00.000Z", lock_acquired_at: "2026-12-30T08:11:00.000Z",
      suite_started_at: "2026-12-30T08:10:30.000Z", suite_ended_at: "2026-12-30T08:11:30.000Z",
    }) + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, ".quay", "task-status-events.jsonl"),
    JSON.stringify({ eventId: "e1", taskId: "Q8-A", from: "todo", to: "ready", kind: "status", at: "2026-12-30T07:00:00.000Z", actor: { kind: "driver", id: "promotion" }, reason: "promoted" }) + "\n",
    "utf8",
  );
  // A REAL repository: the commit family reads `git log`, ⛔ never a marker this test wrote.
  const git = (...args) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "test");
  git("add", "-A");
  git("commit", "-q", "-m", "feat(Q8-A): implement the offline readiness slice\n\nTask: Q8-A");

  const namespace = {
    servedModel: "unassigned",
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    scope: workspaceScopeFor(root),
  };
  return { root, tasks, namespace };
}

/** Run the PUBLIC `report plan --kind domain-history` and return its document + the handoff file. */
function planDomain(workspace, extra = []) {
  const out = path.join(workspace.root, ".quay", "handoff.json");
  const result = cli(workspace.root, ["report", "plan", "--kind", DOMAIN_KIND, "--out", out, "--root", workspace.root, ...extra]);
  return { ...result, out, handoff: fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : null };
}

/** The shipping generator resolved for one approved artifact (the SAME factory the runtime uses). */
function resolveGenerator(snapshot) {
  const source = S.domainSnapshotFrozenSource(snapshot);
  const resolved = A.resolveAnalyzerAdapter(S.defaultAnalyzerAdapters(), DOMAIN_KIND, source);
  assert.equal(resolved.ok, true, `the default registry did not resolve the generator: ${JSON.stringify(resolved)}`);
  return { adapter: resolved.value, source };
}

/**
 * A GENERATED OFFLINE LAUNCHER'S ANSWER SET: every planned shard answered from material DERIVED
 * from the frozen artifact (⛔ not a hand-written fixture, ⛔ not a model call). Each reply is decoded
 * by the SHIPPING codec before it is recorded, so the set cannot be 「valid-looking」.
 */
/** THE CITATION OF ONE FROZEN SECTION, DECLARING THE PREFIX WHEN THE PROMPT ONLY SHOWED ONE (task
 *  gap-domain-history-truncated-citation-must-declare-prefix).
 *
 *  The replies this harness generates answer TODAY'S contract, and today's contract refuses a citation
 *  of a section longer than `TASK_SECTION_EXCERPT_CHARS` unless the reference says it read only the
 *  prefix — the prompt prints those sections as `excerptTruncated: true`. The declaration is DERIVED
 *  from the frozen section (⛔ never hard-coded `true`), so a case that cites a SHORT section still
 *  carries no declaration and the codec's mirror refusal (`…-unfounded`) stays reachable. */
const citationOf = (taskId, section) => ({
  taskId,
  section: section.heading,
  excerptHash: section.excerptHash,
  ...(String(section.excerpt ?? "").length > TP.TASK_SECTION_EXCERPT_CHARS ? { readPrefix: true } : {}),
});

function generateOfflineReplies(snapshot, plan, adapter, input) {
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt ?? null, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const first = corpus.tasks[0];
  const section = first.sections.find((entry) => entry.state === "present" && entry.excerptHash !== null) ?? first.sections[0];
  const themeKey = "t01-offline-offline";
  const label = (first.labels ?? [])[0] ?? "gap";
  const responses = {};
  const texts = new Map();
  const answers = new Map();
  const context = { answers };
  const headerOf = (request) => JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
  for (const shard of plan.shards.filter((entry) => entry.kind === "map")) {
    const request = adapter.requestFor(shard, input, context);
    const header = headerOf(request);
    const reply = {
      schema: TP.TASK_UNIT_ANSWER_SCHEMA,
      shardId: shard.shardId,
      unitId: header.unitId,
      corpusDigest: header.corpusDigest,
      tasks: (header.unitTaskIds ?? []).map((taskId) => {
        const frozen = corpus.byId.get(taskId);
        return { taskId, themeKeys: [themeKey], claimedStatus: frozen === undefined ? null : frozen.status, development: null, openItems: [] };
      }),
      relations: [],
    };
    const text = JSON.stringify(reply);
    const decoded = adapter.decode(shard, input, text, context);
    assert.equal(decoded.ok, true, `generated unit reply ${shard.shardId} must decode: ${JSON.stringify(decoded)}`);
    answers.set(shard.shardId, decoded.value.payload);
    responses[request.id] = text;
    texts.set(shard.shardId, text);
  }
  for (const shard of plan.shards.filter((entry) => entry.kind === "reduce")) {
    const request = adapter.requestFor(shard, input, context);
    const header = headerOf(request);
    const reply = {
      schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
      shardId: shard.shardId,
      corpusDigest: header.corpusDigest,
      themes: [{
        key: themeKey,
        title: "The offline readiness cohort",
        summary: "Tasks read against one frozen factual material, offline.",
        labels: [label],
        members: (header.tasks ?? []).map((task) => {
          const frozen = corpus.byId.get(task.taskId);
          return { taskId: task.taskId, labels: [frozen.labels.includes(label) ? label : frozen.labels[0]] };
        }),
        basis: { kind: "label", value: label },
        evidence: [citationOf(first.taskId, section)],
      }],
      relations: [],
    };
    const text = JSON.stringify(reply);
    const decoded = adapter.decode(shard, input, text, context);
    assert.equal(decoded.ok, true, `generated synthesis reply must decode: ${JSON.stringify(decoded)}`);
    answers.set(shard.shardId, decoded.value.payload);
    responses[request.id] = text;
    texts.set(shard.shardId, text);
  }
  return { responses, texts, answers };
}

/** The run options that make a MODEL-transport shard CACHEABLE (a resolved producer binding) while
 *  every answer still comes from the generated offline launcher — ⛔ no spawn, ⛔ no live model. */
function prepareDomainRun(workspace, handoff, options = {}) {
  return S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    synthesis: {
      source: "model",
      role: "report-synthesizer",
      limits: { timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries: options.retries ?? 0, maxWallMs: 0, retryBackoffMs: 0 },
    },
    hostArgv: HOST_ARGV,
    domainHandoff: {
      snapshot: handoff.snapshot,
      plan: handoff.plan,
      reference: { ref: handoff.snapshot.manifest.authority?.ref ?? null, refSha: handoff.snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(handoff.snapshot),
    },
  });
}

/** An OFFLINE launcher: it answers from `texts` (or from `override` for a chosen shard), announces
 *  its own offline identity, and NEVER spawns anything. */
function offlineCaller(texts, override = null) {
  const calls = [];
  const call = async (request) => {
    calls.push(request);
    const shardId = String(request.id).slice(String(request.id).indexOf(":") + 1);
    const text = override !== null && typeof override?.applies === "function" && override.applies(request, shardId)
      ? override.text(request, shardId)
      : texts.get(shardId) ?? null;
    return { text, attempts: 1, invocations: 1, reused: false, servedModel: "offline-launcher:generated", terminal: "ok", usage: { actualTokens: 100 } };
  };
  return { call, calls };
}

// ══ 1. GROUNDED CODEC (leg 1) ═══════════════════════════════════════════════════════════════

/** The REAL frozen dependency the Q8 evaluation quoted: `gap-domain-history-shared-report-runtime`
 *  depends_on `gap-domain-history-authority-aware-snapshot`. The two task files ARE the corpus —
 *  their bodies and frontmatter are read from this checkout, ⛔ never invented. */
const REAL_EDGE_FROM = "gap-domain-history-shared-report-runtime";
const REAL_EDGE_TO = "gap-domain-history-authority-aware-snapshot";

function realEdgeSnapshot(tag) {
  const root = makeTmpDir(`q8-codec-${tag}-`);
  const rows = [REAL_EDGE_FROM, REAL_EDGE_TO].map((id) => {
    const file = path.join(REPO_ROOT, "tasks", `${id}.md`);
    assert.equal(fs.existsSync(file), true, `the real task ${id} must exist in this checkout`);
    const raw = fs.readFileSync(file, "utf8");
    const front = raw.slice(raw.indexOf("---") + 3, raw.indexOf("\n---", 3));
    const body = raw.slice(raw.indexOf("\n---", 3) + 4);
    const line = (key) => {
      const match = front.match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
      return match === null ? null : match[1].trim().replace(/^"(.*)"$/, "$1");
    };
    const labelBlock = front.split("\n");
    const labels = [];
    const at = labelBlock.findIndex((entry) => entry.startsWith("labels:"));
    if (at !== -1) {
      for (const entry of labelBlock.slice(at + 1)) {
        if (!entry.startsWith("  - ")) break;
        labels.push(entry.slice(4).trim());
      }
    }
    const dependsOn = [];
    const depAt = labelBlock.findIndex((entry) => entry.startsWith("depends_on:"));
    if (depAt !== -1) {
      for (const entry of labelBlock.slice(depAt + 1)) {
        if (!entry.startsWith("  - ")) break;
        dependsOn.push(entry.slice(4).trim());
      }
    }
    return { id, title: line("title") ?? id, status: line("status"), labels, depends_on: dependsOn, body: body.trimStart() };
  });
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root,
    provider: "native",
    tasks: rows,
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
  });
  assert.equal(frozen.ok, true, JSON.stringify(frozen));
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, SNAP.planFromFrozenSnapshot(frozen.snapshot, { root }));
  assert.equal(bound.ok, true, JSON.stringify(bound));
  return bound.snapshot;
}

/** One synthesis reply over the real edge, with the basis written exactly as `basisValue` says. */
function synthesisReplyWithBasis(tag, basisValue, mutate = (reply) => reply) {
  const snapshot = realEdgeSnapshot(tag);
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt ?? null, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const { adapter } = resolveGenerator(snapshot);
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(input.ok, true, JSON.stringify(input));
  const plan = adapter.plan(input.value, { contextTokens: 200_000, outputReserveTokens: 32_000 });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const answers = new Map();
  const units = [];
  const context = { answers };
  for (const shard of plan.value.shards.filter((entry) => entry.kind === "map")) {
    const request = adapter.requestFor(shard, input.value, context);
    const header = JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
    const reply = {
      schema: TP.TASK_UNIT_ANSWER_SCHEMA,
      shardId: shard.shardId,
      unitId: header.unitId,
      corpusDigest: header.corpusDigest,
      tasks: (header.unitTaskIds ?? []).map((taskId) => ({ taskId, themeKeys: [], claimedStatus: (corpus.byId.get(taskId) ?? {}).status ?? null, development: null, openItems: [] })),
      relations: [],
    };
    const text = JSON.stringify(reply);
    const decoded = adapter.decode(shard, input.value, text, context);
    assert.equal(decoded.ok, true, JSON.stringify(decoded));
    answers.set(shard.shardId, decoded.value.payload);
    units.push({ unitId: header.unitId, taskIds: header.unitTaskIds ?? [], answer: decoded.value.payload });
  }
  const synth = plan.value.shards.find((entry) => entry.kind === "reduce");
  const synthRequest = adapter.requestFor(synth, input.value, context);
  const header = JSON.parse(synthRequest.prompt.slice(0, synthRequest.prompt.indexOf("\n\n")));
  const fromTask = corpus.byId.get(REAL_EDGE_FROM);
  const toTask = corpus.byId.get(REAL_EDGE_TO);
  const section = fromTask.sections.find((entry) => entry.state === "present" && entry.excerptHash !== null) ?? fromTask.sections[0];
  const reply = mutate({
    schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: synth.shardId,
    corpusDigest: header.corpusDigest,
    themes: [{
      key: "t01-runtime-cohort",
      title: "The shared runtime cohort",
      summary: "Two frozen tasks joined by their own declared dependency.",
      labels: [fromTask.labels[0]],
      members: [
        { taskId: fromTask.taskId, labels: [fromTask.labels[0]] },
        { taskId: toTask.taskId, labels: [toTask.labels[0]] },
      ],
      basis: { kind: "dependency-edge", value: basisValue },
      evidence: [citationOf(fromTask.taskId, section)],
    }],
    relations: [],
  });
  return { corpus, units, synth, reply, decode: (text) => TC.decodeSynthesisAnswer({ shardId: synth.shardId, corpus, units, text: JSON.stringify(text) }) };
}

test("1a the SHIPPING codec accepts the REAL frozen dependency in BOTH declared arrow spellings", () => {
  for (const spelling of [`${REAL_EDGE_FROM}->${REAL_EDGE_TO}`, `${REAL_EDGE_FROM} → ${REAL_EDGE_TO}`, `${REAL_EDGE_FROM}→${REAL_EDGE_TO}`]) {
    const harness = synthesisReplyWithBasis(`ascii-${spelling.includes("→") ? "unicode" : "ascii"}`, spelling);
    const decoded = harness.decode(harness.reply);
    assert.equal(decoded.ok, true, `the real edge written ${JSON.stringify(spelling)} must decode: ${JSON.stringify(decoded)}`);
    assert.equal(decoded.value.themes[0].basis.kind, "dependency-edge");
    assert.equal(decoded.value.themes[0].basis.value, spelling, "the reply's own spelling is preserved, not rewritten");
  }
});

test("1b a malformed or multi-endpoint edge is a FORMAT reading, not a corpus assertion", () => {
  for (const spelling of [`${REAL_EDGE_FROM} -> ${REAL_EDGE_TO} -> ${REAL_EDGE_TO}`, `${REAL_EDGE_FROM}->`, `->${REAL_EDGE_TO}`, REAL_EDGE_FROM, `${REAL_EDGE_FROM} ⇒ ${REAL_EDGE_TO}`]) {
    const harness = synthesisReplyWithBasis(`bad-${Math.random().toString(16).slice(2)}`, spelling);
    const decoded = harness.decode(harness.reply);
    assert.equal(decoded.ok, false, `${JSON.stringify(spelling)} must be refused`);
    assert.equal(decoded.code, "answer-edge-syntax-invalid", `a parse failure must NOT be reported as a corpus fact: ${JSON.stringify(decoded)}`);
    assert.notEqual(decoded.code, "answer-theme-basis-mismatch", "the two readings are different codes");
  }
});

test("1c a syntactically VALID edge the corpus does not carry stays a FACT refusal", () => {
  const harness = synthesisReplyWithBasis("absent", `${REAL_EDGE_TO}->${REAL_EDGE_FROM}`);
  const decoded = harness.decode(harness.reply);
  assert.equal(decoded.ok, false);
  assert.equal(decoded.code, "answer-theme-basis-mismatch", `a real parse of an unreal edge is a fact reading: ${JSON.stringify(decoded)}`);
  assert.match(decoded.reason, /carries no dependency edge/);
});

test("1d invented label / nonexistent section / wrong hash / cross-scope / rewritten relation still fail", () => {
  // An invented member label — a member's label set is READ, never assigned.
  const invented = synthesisReplyWithBasis("label", `${REAL_EDGE_FROM}->${REAL_EDGE_TO}`, (reply) => {
    reply.themes[0].members[0].labels = [...reply.themes[0].members[0].labels, "invented-q8-label"];
    return reply;
  });
  const inventedDecoded = invented.decode(invented.reply);
  assert.equal(inventedDecoded.ok, false);
  assert.equal(inventedDecoded.code, "answer-unlabelled-member", JSON.stringify(inventedDecoded));

  // A section the frozen body does not carry.
  const missingSection = synthesisReplyWithBasis("section", `${REAL_EDGE_FROM}->${REAL_EDGE_TO}`, (reply) => {
    reply.themes[0].evidence[0].section = "Nonexistent Section Q8";
    return reply;
  });
  const missingDecoded = missingSection.decode(missingSection.reply);
  assert.equal(missingDecoded.ok, false);
  assert.equal(missingDecoded.code, "answer-missing-ref", JSON.stringify(missingDecoded));

  // A hash that is not the frozen excerpt's.
  const wrongHash = synthesisReplyWithBasis("hash", `${REAL_EDGE_FROM}->${REAL_EDGE_TO}`, (reply) => {
    reply.themes[0].evidence[0].excerptHash = "f".repeat(64);
    return reply;
  });
  const wrongDecoded = wrongHash.decode(wrongHash.reply);
  assert.equal(wrongDecoded.ok, false);
  assert.equal(wrongDecoded.code, "answer-excerpt-mismatch", JSON.stringify(wrongDecoded));

  // A reference to ANOTHER workspace's bytes.
  const crossScope = synthesisReplyWithBasis("scope", `${REAL_EDGE_FROM}->${REAL_EDGE_TO}`, (reply) => {
    reply.themes[0].evidence[0].workspaceScope = "ws://another-project";
    return reply;
  });
  const crossDecoded = crossScope.decode(crossScope.reply);
  assert.equal(crossDecoded.ok, false);
  assert.equal(crossDecoded.code, "answer-cross-scope-ref", JSON.stringify(crossDecoded));

  // A unit relation the synthesis REWRITES is not the same reading.
  const snapshot = realEdgeSnapshot("relation");
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt ?? null, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const { adapter } = resolveGenerator(snapshot);
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot)).value;
  const plan = adapter.plan(input, { contextTokens: 200_000, outputReserveTokens: 32_000 }).value;
  const context = { answers: new Map() };
  const units = [];
  const fromTask = corpus.byId.get(REAL_EDGE_FROM);
  const toTask = corpus.byId.get(REAL_EDGE_TO);
  const section = fromTask.sections.find((entry) => entry.state === "present" && entry.excerptHash !== null) ?? fromTask.sections[0];
  const edge = {
    kind: "depends-on",
    direction: "forward",
    from: fromTask.taskId,
    to: toTask.taskId,
    labels: [],
    note: "the runtime task builds on the authority-aware snapshot",
    evidence: [citationOf(fromTask.taskId, section)],
  };
  for (const shard of plan.shards.filter((entry) => entry.kind === "map")) {
    const request = adapter.requestFor(shard, input, context);
    const header = JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
    const hasBoth = (header.unitTaskIds ?? []).includes(fromTask.taskId) && (header.unitTaskIds ?? []).includes(toTask.taskId);
    const reply = {
      schema: TP.TASK_UNIT_ANSWER_SCHEMA,
      shardId: shard.shardId,
      unitId: header.unitId,
      corpusDigest: header.corpusDigest,
      tasks: (header.unitTaskIds ?? []).map((taskId) => ({ taskId, themeKeys: [], claimedStatus: (corpus.byId.get(taskId) ?? {}).status ?? null, development: null, openItems: [] })),
      relations: hasBoth ? [edge] : [],
    };
    const text = JSON.stringify(reply);
    const decoded = adapter.decode(shard, input, text, context);
    assert.equal(decoded.ok, true, JSON.stringify(decoded));
    context.answers.set(shard.shardId, decoded.value.payload);
    units.push({ unitId: header.unitId, taskIds: header.unitTaskIds ?? [], answer: decoded.value.payload });
  }
  const synth = plan.shards.find((entry) => entry.kind === "reduce");
  const synthHeader = JSON.parse(adapter.requestFor(synth, input, context).prompt.slice(0, adapter.requestFor(synth, input, context).prompt.indexOf("\n\n")));
  const rewritten = {
    schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: synth.shardId,
    corpusDigest: synthHeader.corpusDigest,
    themes: [],
    relations: [{ ...edge, note: "a DIFFERENT claim about the same endpoints" }],
  };
  const rewrittenDecoded = TC.decodeSynthesisAnswer({ shardId: synth.shardId, corpus, units, text: JSON.stringify(rewritten) });
  assert.equal(rewrittenDecoded.ok, false, "a rewritten relation note must not be accepted");
  assert.equal(rewrittenDecoded.code, "answer-relation-drift", JSON.stringify(rewrittenDecoded));
  assert.match(rewrittenDecoded.reason, /DIFFERENT reading/, "the refusal names the rewrite, ⛔ not a count mismatch");
});

test("1e the committed Q8 refusal cases are DIAGNOSTIC-DERIVED and reproduce the declared readings", () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-q8-refusal-cases.json"), "utf8"));
  assert.equal(fixture.schema, "quay-domain-history-q8-refusal-cases/v1");
  // ⛔ The fixture cannot claim to BE the historical bytes: it must say they are unavailable.
  assert.match(fixture.provenance.note, /never persisted/);
  assert.match(fixture.provenance.note, /DIAGNOSTIC-DERIVED/);
  assert.equal(fixture.cases.length > 0, true);
  const seen = new Set();
  for (const entry of fixture.cases) {
    assert.equal(typeof entry.id, "string");
    assert.equal(typeof entry.diagnosticDerivation, "string", `${entry.id} must say why it is this case`);
    assert.equal(seen.has(entry.id), false, `${entry.id} is duplicated`);
    seen.add(entry.id);
    const harness = synthesisReplyWithBasis(`case-${entry.id}`, entry.value);
    const decoded = harness.decode(harness.reply);
    const actual = decoded.ok ? "accepted" : decoded.code;
    assert.equal(actual, entry.expected, `${entry.id} (${JSON.stringify(entry.value)}): ${JSON.stringify(decoded)}`);
  }
  // The two spellings of the REAL edge are both accepted, and the two directions are NOT confused:
  // a regression that stopped parsing `→` would surface here as a format refusal, and one that
  // dropped the edge lookup would accept the reversed edge.
  const accepted = fixture.cases.filter((entry) => entry.expected === "accepted");
  assert.equal(accepted.length, 3, "ASCII, Unicode and spaced spellings are accepted");
});

// ══ 2. DURABLE REJECTED RAW REPLY (leg 2) ═══════════════════════════════════════════════════

/** CHILD MODE: a REAL process death between an invalid first attempt and its retry. Registered
 *  before any `test()` call (the module body below waits on this top-level await), so the child
 *  never registers a suite. */
if (process.env.QUAY_Q8_CHILD === "mid-retry") {
  const root = process.env.QUAY_Q8_ROOT;
  const runId = process.env.QUAY_Q8_RUN;
  const handoff = JSON.parse(fs.readFileSync(process.env.QUAY_Q8_PLAN, "utf8"));
  const { adapter } = resolveGenerator(handoff.snapshot);
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(handoff.snapshot)).value;
  generateOfflineReplies(handoff.snapshot, handoff.plan, adapter, input);
  let calls = 0;
  await S.executeReportRun({
    root,
    runId,
    hostArgv: HOST_ARGV,
    call: async () => {
      calls += 1;
      if (calls === 2) process.exit(0);
      return { text: "not json at all", attempts: 1, invocations: 1, reused: false, servedModel: "offline-launcher:generated", terminal: "ok", usage: { actualTokens: 100 } };
    },
  });
  process.exit(0);
}

function firstUnitShard(texts) {
  const shardId = [...texts.keys()].find((id) => id.startsWith(TP.TASK_UNIT_SHARD_PREFIX));
  assert.ok(shardId !== undefined, "the plan must carry at least one unit shard");
  return shardId;
}

async function planAndAnswer(tag, options = {}) {
  const ws = makeWorkspace(tag);
  const planned = planDomain(ws);
  assert.equal(planned.exit, 0, `public plan failed: ${planned.stderr}`);
  assert.ok(planned.handoff !== null, "the public plan must write a handoff document");
  const { adapter } = resolveGenerator(planned.handoff.snapshot);
  const input = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(planned.handoff.snapshot)).value;
  const generated = generateOfflineReplies(planned.handoff.snapshot, planned.handoff.plan, adapter, input);
  const badShardId = firstUnitShard(generated.texts);
  return { ws, planned, adapter, input, generated, badShardId };
}

test("2a a contract-invalid reply leaves its COMPLETE bytes, hash, attempt, producer and refusal on disk", async () => {
  const { ws, planned, generated, badShardId } = await planAndAnswer("attempt-a");
  const badText = "not json at all";
  const prepared = prepareDomainRun(ws, planned.handoff, { retries: 0 });
  const caller = offlineCaller(generated.texts, { applies: (_request, shardId) => shardId === badShardId, text: () => badText });
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: caller.call, hostArgv: HOST_ARGV });
  assert.equal(result.run.phase, "failed", "a contract-invalid answer must fail the run, ⛔ never publish");

  // An attempt is addressed by (execution, shard, attempt) — a resumed execution restarts its
  // retry counter, so the carrier is ENUMERATED here rather than guessed at.
  const recordedRows = AA.listAnalyzerAttempts(ws.root, prepared.runId).filter((row) => row.record?.shardId === badShardId);
  assert.equal(recordedRows.length, 1, `exactly one attempt is on disk: ${JSON.stringify(recordedRows.map((row) => row.state))}`);
  const read = recordedRows[0];
  assert.equal(read.state, "ok", read.reason);
  const record = read.record;
  assert.equal(record.runId, prepared.runId);
  assert.equal(record.execution >= 1, true, "the attempt names the execution it belonged to");
  assert.equal(record.shardId, badShardId);
  assert.equal(record.attempt, 1);
  assert.equal(record.outcome, "refused");
  assert.equal(record.rawText, badText, "the EXACT bytes the caller returned");
  assert.equal(record.rawHash, sha256(badText), "the bytes are hash-bound");
  assert.equal(record.rawChars, badText.length);
  assert.equal(record.refusal.code, "answer-malformed-json", JSON.stringify(record.refusal));
  assert.equal(typeof record.refusal.subject, "string");
  assert.equal(record.producer.kind, DOMAIN_KIND);
  assert.match(record.producer.planFingerprint, /^[0-9a-f]{64}$/, "the producer identity binds the accepted plan");
  assert.match(record.producer.model, /^model:/, `the producer's model axis is recorded (got ${JSON.stringify(record.producer.model)})`);
  assert.equal(record.transport, "model");
  assert.equal(record.usage.invocations, 1);
  assert.equal(record.usage.actualTokens, 100, "the attempt's own usage reading travels with its bytes");
  assert.equal(record.usage.reported, true);
  // The ledger and the carrier agree about the SAME attempt.
  const ledger = (RM.readRun(ws.root, prepared.runId).run.modelCalls ?? []).filter((entry) => entry.callId === badShardId);
  assert.equal(ledger.length, 1, JSON.stringify(ledger));
  assert.equal(ledger[0].status, "failed");
  assert.equal(ledger[0].actualTokens, 100);
});

test("2b rejected bytes are NEVER a shared-cache shard, a published artifact or a latest move", async () => {
  const { ws, planned, generated, badShardId } = await planAndAnswer("attempt-b");
  const badText = "not json at all";
  const prepared = prepareDomainRun(ws, planned.handoff, { retries: 0 });
  const caller = offlineCaller(generated.texts, { applies: (_request, shardId) => shardId === badShardId, text: () => badText });
  const before = fs.existsSync(path.join(ws.root, LAYOUT.REPORT_LAYOUT.latestFile)) ? fs.readFileSync(path.join(ws.root, LAYOUT.REPORT_LAYOUT.latestFile), "utf8") : null;
  await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: caller.call, hostArgv: HOST_ARGV });

  const shardDir = LAYOUT.analyzerShardDir(ws.root, DOMAIN_KIND);
  const shardFiles = fs.existsSync(shardDir) ? fs.readdirSync(shardDir).filter((name) => name.endsWith(".json")) : [];
  for (const name of shardFiles) {
    const record = JSON.parse(fs.readFileSync(path.join(shardDir, name), "utf8"));
    assert.notEqual(record.rawText, badText, `a rejected reply became a shared-cache hit (${name})`);
    assert.notEqual(record.shardId, badShardId, `the rejected shard was cached anyway (${name})`);
  }
  assert.equal(fs.existsSync(LAYOUT.analyzerReportFilePath(ws.root, prepared.runId)), false, "no artifact for a refused run");
  const after = fs.existsSync(path.join(ws.root, LAYOUT.REPORT_LAYOUT.latestFile)) ? fs.readFileSync(path.join(ws.root, LAYOUT.REPORT_LAYOUT.latestFile), "utf8") : null;
  assert.equal(after, before, "a refused answer may not move the claims latest pointer");
  const analyzerLatest = LP.readAnalyzerLatest(ws.root, DOMAIN_KIND);
  assert.notEqual(analyzerLatest.state, "ok", "a refused answer may not publish a domain latest pointer");
});

test("2c the attempt survives a REAL process exit before the retry, and the ledger agrees after resume", async () => {
  const { ws, planned, badShardId } = await planAndAnswer("attempt-c");
  const prepared = prepareDomainRun(ws, planned.handoff, { retries: 1 });
  const planFile = path.join(ws.root, ".quay", "handoff.json");
  const child = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", SELF], {
    encoding: "utf8",
    timeout: 300_000,
    env: { ...process.env, QUAY_Q8_CHILD: "mid-retry", QUAY_Q8_ROOT: ws.root, QUAY_Q8_RUN: prepared.runId, QUAY_Q8_PLAN: planFile },
  });
  assert.equal(child.status, 0, child.stderr);
  // The child DIED between attempt 1 and attempt 2. Attempt 1's bytes are already durable.
  const rowsAfterKill = AA.listAnalyzerAttempts(ws.root, prepared.runId).filter((row) => row.record?.shardId === badShardId);
  assert.equal(rowsAfterKill.length, 1, `the killed process lost its first attempt: ${JSON.stringify(rowsAfterKill.map((row) => row.state))}`);
  assert.equal(rowsAfterKill[0].state, "ok", rowsAfterKill[0].reason);
  assert.equal(rowsAfterKill[0].record.rawText, "not json at all");
  assert.equal(rowsAfterKill[0].record.refusal.code, "answer-malformed-json");
  assert.equal(rowsAfterKill[0].record.attempt, 1, "the retry never ran");
  const manifest = RM.readRun(ws.root, prepared.runId);
  assert.equal(manifest.state, "ok");
  const attempts = (manifest.run.modelCalls ?? []).filter((entry) => entry.callId === badShardId);
  assert.equal(attempts.length, 1, "the ledger kept the failed attempt's spend");
  assert.equal(attempts[0].actualTokens, 100);
});

test("2d a retried shard keeps BOTH attempts while the accepted one still populates the shard cache", async () => {
  const { ws, planned, generated, badShardId } = await planAndAnswer("attempt-d");
  const badText = "not json at all";
  const goodText = generated.texts.get(badShardId);
  const prepared = prepareDomainRun(ws, planned.handoff, { retries: 1 });
  let calls = 0;
  const call = async (request) => {
    const shardId = String(request.id).slice(String(request.id).indexOf(":") + 1);
    calls += 1;
    const text = shardId === badShardId && calls === 1 ? badText : generated.texts.get(shardId) ?? null;
    return { text, attempts: 1, invocations: 1, reused: false, servedModel: "offline-launcher:generated", terminal: "ok", usage: { actualTokens: 100 } };
  };
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call, hostArgv: HOST_ARGV });
  assert.equal(result.run.phase, "succeeded", result.error);

  const rows = AA.listAnalyzerAttempts(ws.root, prepared.runId)
    .filter((row) => row.record?.shardId === badShardId)
    .sort((left, right) => left.record.attempt - right.record.attempt);
  assert.equal(rows.length, 2, JSON.stringify(rows.map((row) => row.state)));
  const first = rows[0];
  const second = rows[1];
  assert.equal(first.state, "ok", first.reason);
  assert.equal(second.state, "ok", second.reason);
  assert.equal(first.record.outcome, "refused");
  assert.equal(first.record.rawText, badText);
  assert.equal(second.record.outcome, "accepted");
  assert.equal(second.record.rawText, goodText);
  assert.notEqual(first.record.digest, second.record.digest, "two attempts are two distinct historical facts");

  // The ACCEPTED answer is the one the shared cache (and therefore the resume path) holds.
  const shardDir = LAYOUT.analyzerShardDir(ws.root, DOMAIN_KIND);
  const shards = fs.readdirSync(shardDir).filter((name) => name.endsWith(".json")).map((name) => JSON.parse(fs.readFileSync(path.join(shardDir, name), "utf8")));
  const cached = shards.find((record) => record.shardId === badShardId);
  assert.ok(cached !== undefined, "the accepted answer must populate the shard cache");
  assert.equal(cached.rawText, goodText);
  assert.equal(shards.some((record) => record.rawText === badText), false, "the rejected bytes are not in the shared cache");

  // Both attempts reach the ledger, in order, with their own outcomes.
  const ledger = (RM.readRun(ws.root, prepared.runId).run.modelCalls ?? []).filter((entry) => entry.callId === badShardId);
  assert.equal(ledger.length, 2, JSON.stringify(ledger));
  assert.equal(ledger[0].status, "failed");
  assert.equal(ledger[1].status, "ok");
});

test("2e attempt records are IMMUTABLE and digest-bound", async () => {
  const { ws, planned, generated, badShardId } = await planAndAnswer("attempt-e");
  const prepared = prepareDomainRun(ws, planned.handoff, { retries: 0 });
  const caller = offlineCaller(generated.texts, { applies: (_request, shardId) => shardId === badShardId, text: () => "not json at all" });
  await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: caller.call, hostArgv: HOST_ARGV });

  const file = AA.listAnalyzerAttempts(ws.root, prepared.runId).find((row) => row.record?.shardId === badShardId).file;
  const original = JSON.parse(fs.readFileSync(file, "utf8"));
  // A hand-edited record no longer re-derives: the bytes were altered after they were recorded.
  const tampered = { ...original, rawText: JSON.stringify({ schema: "a-different-answer" }) };
  fs.writeFileSync(file, JSON.stringify(tampered, null, 2), "utf8");
  const reread = AA.listAnalyzerAttempts(ws.root, prepared.runId).find((row) => row.record?.shardId === badShardId);
  assert.equal(reread.state, "unreadable");
  assert.match(reread.reason, /does not re-derive/);

  // A second write at the same address with DIFFERENT content is refused by name.
  fs.writeFileSync(file, JSON.stringify(original, null, 2), "utf8");
  assert.throws(
    () => AA.writeAnalyzerAttempt(ws.root, { ...original, rawText: "another answer", rawHash: sha256("another answer"), rawChars: 14, digest: undefined }),
    /immutable historical fact/,
  );
});

// ══ 3. KIND-CORRECT PUBLIC VALIDATION (leg 3) ═══════════════════════════════════════════════

/** Plan (public CLI) → prepare (the service `report run` calls) → execute with a GENERATED OFFLINE
 *  launcher. The artifact is then read back FROM DISK by every reader below. */
async function publishedDomainRun(tag) {
  const { ws, planned, adapter, input, generated, badShardId } = await planAndAnswer(tag);
  const prepared = prepareDomainRun(ws, planned.handoff, { retries: 0 });
  const caller = offlineCaller(generated.texts);
  const result = await S.executeReportRun({ root: ws.root, runId: prepared.runId, call: caller.call, hostArgv: HOST_ARGV });
  assert.equal(result.run.phase, "succeeded", `the generated offline run must publish: ${result.error}`);
  return { ws, planned, adapter, input, generated, badShardId, prepared, result };
}

test("3a PUBLIC validate --kind domain-history is EVALUATED over the domain artifact and frozen source", async () => {
  const { ws, prepared, result } = await publishedDomainRun("validate-ok");
  const validated = cli(ws.root, ["report", "validate", "--kind", DOMAIN_KIND, "--run", prepared.runId, "--root", ws.root, "--json"]);
  assert.equal(validated.exit, 0, `${validated.stdout}\n${validated.stderr}`);
  const doc = validated.json;
  assert.equal(doc.command, "report validate");
  assert.equal(doc.schema, DV.DOMAIN_VALIDATE_SCHEMA);
  assert.equal(doc.kind, DOMAIN_KIND);
  assert.equal(doc.evaluated, true);
  assert.equal(doc.nonpass, null);
  assert.equal(doc.artifact.state, "ok");
  assert.equal(doc.artifact.reportId, result.report?.reportId ?? doc.artifact.reportId);
  assert.equal(doc.binding.state, "bound");
  assert.ok(doc.evidence.checked > 0, "the artifact addresses evidence that must be re-derived");
  assert.equal(doc.evidence.verified, doc.evidence.checked, JSON.stringify(doc.evidence.invalid));
  // The FROZEN source is named, and the fact families are the five the collectors read.
  assert.equal(typeof doc.frozen.snapshotId, "string");
  assert.deepEqual(doc.frozen.facts.map((family) => family.source).sort(), ["attempt", "commit", "event", "goal", "session-ref"]);
  // A validate of the DOMAIN run under the LEGACY reader is a DIFFERENT reading (proves the kinds
  // are separated rather than one reader pretending to be both).
  const legacyReading = cli(ws.root, ["report", "validate", "--run", prepared.runId, "--root", ws.root, "--json"]);
  assert.notEqual(legacyReading.exit, 0, "a domain run is not a claims run");
});

test("3b an UNKNOWN kind and a MISMATCHED run kind are named nonpasses, ⛔ never claims fallbacks", async () => {
  const { ws, prepared } = await publishedDomainRun("validate-kinds");
  const unknown = cli(ws.root, ["report", "validate", "--kind", "not-an-analysis-kind", "--root", ws.root, "--json"]);
  assert.equal(unknown.exit, 2, unknown.stdout);
  assert.equal(unknown.json.nonpass, "unknown-kind");
  assert.equal(unknown.json.evaluated, false);

  // A CLAIMS run validated AS a domain run: the manifest's own kind is the judge.
  const claims = S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace });
  await S.executeReportRun({ root: ws.root, runId: claims.runId });
  const mismatch = cli(ws.root, ["report", "validate", "--kind", DOMAIN_KIND, "--run", claims.runId, "--root", ws.root, "--json"]);
  assert.equal(mismatch.exit, 1, mismatch.stdout);
  assert.equal(mismatch.json.nonpass, "run-kind-mismatch", mismatch.stdout);
  assert.match(mismatch.json.reason, /report-claims/);

  // And the DOMAIN run's own identity still validates (the mismatch is about the REQUEST, not the run).
  assert.equal(cli(ws.root, ["report", "validate", "--kind", DOMAIN_KIND, "--run", prepared.runId, "--root", ws.root, "--json"]).exit, 0);
});

test("3c FORGED evidence is a named nonpass even when the document is re-sealed to its own hash", async () => {
  const { ws, prepared } = await publishedDomainRun("validate-forged");
  const file = LAYOUT.analyzerReportFilePath(ws.root, prepared.runId);
  const artifact = JSON.parse(fs.readFileSync(file, "utf8"));
  const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
  // Find ONE evidence span and rewrite its bytes, keeping every hash inside the document
  // self-consistent (so the artifact's OWN reportHash still re-derives).
  let tampered = 0;
  const walk = (node) => {
    if (node === null || typeof node !== "object" || tampered > 0) return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (Array.isArray(node.spans) && node.spans.length > 0) {
      const span = node.spans[0];
      const forged = `${String(span.excerpt ?? "")} — FORGED Q8 BYTES`;
      span.excerpt = forged;
      span.excerptHash = sha256(forged);
      tampered += 1;
      return;
    }
    for (const value of Object.values(node)) walk(value);
  };
  walk(artifact);
  assert.equal(tampered, 1, "the published artifact must carry at least one evidence span");
  const resealed = C.sealReportIdentity(artifact);
  fs.writeFileSync(file, JSON.stringify(resealed, null, 2), "utf8");
  // The artifact is still INTACT by its own address — the forgery is caught by the FROZEN BYTES.
  assert.equal(RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact).state, "ok");
  const validated = cli(ws.root, ["report", "validate", "--kind", DOMAIN_KIND, "--run", prepared.runId, "--root", ws.root, "--json"]);
  assert.equal(validated.exit, 1, validated.stdout);
  assert.equal(validated.json.nonpass, "forged-evidence", validated.stdout);
  assert.ok(validated.json.evidence.invalid.length > 0);
});

test("3d MISSING and CORRUPT frozen bytes are named nonpasses", async () => {
  const { ws, prepared } = await publishedDomainRun("validate-frozen");
  const snapshotId = prepared.run.snapshotId ?? RM.readRun(ws.root, prepared.runId).run.snapshotId;
  const snapshotFile = LAYOUT.domainSnapshotFilePath(ws.root, snapshotId);
  assert.equal(fs.existsSync(snapshotFile), true, "the prepared run must install its approved snapshot");
  const original = fs.readFileSync(snapshotFile);
  fs.writeFileSync(snapshotFile, "{ not the frozen artifact", "utf8");
  const corrupt = cli(ws.root, ["report", "validate", "--kind", DOMAIN_KIND, "--run", prepared.runId, "--root", ws.root, "--json"]);
  // A CORRUPT artifact is a NONPASS (exit 1); only a MISSING one is 「nothing to validate」 (exit 3).
  assert.equal(corrupt.exit, 1, corrupt.stdout);
  assert.match(String(corrupt.json.nonpass), /frozen-snapshot-absent|frozen-bytes-corrupt/, corrupt.stdout);
  assert.equal(corrupt.json.evaluated, false);

  fs.rmSync(snapshotFile);
  const missing = cli(ws.root, ["report", "validate", "--kind", DOMAIN_KIND, "--run", prepared.runId, "--root", ws.root, "--json"]);
  assert.equal(missing.exit, 3, missing.stdout);
  assert.equal(missing.json.nonpass, "frozen-snapshot-absent");
  fs.writeFileSync(snapshotFile, original);
});

test("3e the domain artifact is QUERYABLE and its evidence re-derives through the public commands", async () => {
  const { ws, prepared } = await publishedDomainRun("validate-query");
  const query = (kind) => cli(ws.root, ["report", "query", "--kind", DOMAIN_KIND, "--query", kind, "--all", "--run", prepared.runId, "--root", ws.root, "--json"]);
  for (const kind of ["task", "theme", "member", "relation", "fact", "evidence"]) {
    const page = query(kind);
    assert.equal(page.exit, 0, `${kind}: ${page.stdout}\n${page.stderr}`);
    assert.equal(page.json.evaluated, true, `${kind}: ${page.stdout}`);
    assert.ok(page.json.state === "evaluated" || page.json.state === "ok", `${kind}: ${page.stdout}`);
  }
  const taskPage = query("task");
  assert.equal(taskPage.json.total, 3, "every frozen task is queryable");
  const evidencePage = query("evidence");
  assert.ok(evidencePage.json.items.length > 0, "the artifact addresses at least one evidence id");
  const first = evidencePage.json.items[0];
  const evidenceId = first.evidenceId ?? first.key ?? first.value?.evidenceId ?? first.id;
  assert.equal(typeof evidenceId, "string");
  const evidenced = cli(ws.root, ["report", "evidence", "--kind", DOMAIN_KIND, "--evidence", evidenceId, "--run", prepared.runId, "--root", ws.root, "--json"]);
  assert.equal(evidenced.exit, 0, `${evidenced.stdout}\n${evidenced.stderr}`);
  assert.equal(evidenced.json.state, "verified");
  assert.ok(evidenced.json.spans.every((span) => span.verified === true));
  // Works WITHOUT any graph / Cloudpit dependency: the run published with no graph at all.
  assert.equal(fs.existsSync(path.join(ws.root, ".archguard")), false);
});

test("3f LEGACY claims validation is unchanged (default kind, latest and validate)", async () => {
  const ws = makeWorkspace("legacy-claims");
  const claims = S.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: ws.namespace });
  const executed = await S.executeReportRun({ root: ws.root, runId: claims.runId });
  assert.equal(executed.run.phase, "succeeded", executed.error);
  const validated = cli(ws.root, ["report", "validate", "--run", claims.runId, "--root", ws.root, "--json"]);
  assert.equal(validated.exit, 0, `${validated.stdout}\n${validated.stderr}`);
  assert.equal(validated.json.schema, "quay-report-validate/v1", "the legacy document shape is byte-for-byte unchanged");
  assert.equal(validated.json.evaluated, true);
  assert.equal(validated.json.nonpass, undefined, "the legacy validator does not grow a domain field");
  const latest = cli(ws.root, ["report", "latest", "--root", ws.root, "--json"]);
  assert.equal(latest.json.command, "report latest");
});

// ══ 4. FULL AVAILABLE FACTS THROUGH THE PUBLIC GENERATION PATH (leg 4) ══════════════════════

const EXPECTED_FAMILIES = ["goal", "commit", "event", "attempt", "session-ref"];

test("4a the PUBLIC plan freezes all five non-task families PLUS the tasks, with real counts", async () => {
  const ws = makeWorkspace("facts-plan");
  const planned = planDomain(ws);
  assert.equal(planned.exit, 0, `${planned.stdout}\n${planned.stderr}`);
  const doc = planned.json;
  assert.equal(doc.command, "report plan");
  assert.equal(doc.evaluated, true);
  assert.equal(doc.modelCalls, 0, "the plan is ZERO-MODEL: ⛔ no paid invocation");
  assert.equal(doc.factsMode, "factful");
  assert.deepEqual(doc.factFamilies.map((family) => family.source).sort(), [...EXPECTED_FAMILIES].sort());
  for (const family of doc.factFamilies) {
    assert.notEqual(family.state, "unimported", `${family.source} must be COLLECTED, not advertised`);
    assert.equal(typeof family.records, "number", `${family.source} carries the reader's own count`);
    assert.ok(family.records > 0, `${family.source} read 0 records — the isolated workspace wrote real ones`);
  }
  assert.equal(doc.tasks, 3, "the task family is the frozen corpus itself");
  // The frozen artifact ON DISK carries the bundle, and it re-derives.
  const snapshot = planned.handoff.snapshot;
  assert.ok(snapshot.facts && Array.isArray(snapshot.facts.families));
  assert.equal(F.verifyDomainFacts(snapshot.facts).state, "ok");
  assert.equal(SNAP.verifyDomainHistorySnapshot(snapshot).state, "ok");
  // The bundle is inside the artifact's CONTENT ADDRESS: the manifest hash re-derives WITHOUT the
  // facts block to a DIFFERENT value, so a factless corpus cannot share this artifact's address.
  assert.equal(snapshot.manifest.facts.factsHash, snapshot.facts.factsHash, "the manifest names the bundle it carries");
  const withoutFacts = JSON.parse(JSON.stringify(snapshot.manifest));
  delete withoutFacts.facts;
  assert.notEqual(SNAP.computeManifestHash(withoutFacts), snapshot.manifestHash, "a factless artifact is a DIFFERENT corpus");
});

test("4b the captured REQUESTS consume the facts, and the persisted citations re-derive", async () => {
  const { ws, planned, adapter, input, generated, prepared } = await publishedDomainRun("facts-requests");
  const plan = planned.handoff.plan;
  const context = { answers: new Map() };
  const prompts = [];
  for (const shard of plan.shards) {
    const request = adapter.requestFor(shard, input, context);
    prompts.push({ shard, header: JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n"))) });
    const payload = generated.answers.get(shard.shardId);
    if (payload !== undefined) context.answers.set(shard.shardId, payload);
  }
  const withFacts = prompts.filter((entry) => entry.header.facts && Array.isArray(entry.header.facts.families));
  assert.equal(withFacts.length, prompts.length, "EVERY planned shard's prompt carries the fact roster");
  for (const entry of withFacts) {
    assert.deepEqual(entry.header.facts.families.map((family) => family.source).sort(), [...EXPECTED_FAMILIES].sort(), `${entry.shard.shardId} prints every family (an empty slice is visible, ⛔ never absent)`);
    for (const family of entry.header.facts.families) {
      assert.equal(family.state, "evaluated-nonzero", `${entry.shard.shardId}/${family.source}: ${JSON.stringify(family)}`);
      assert.ok(family.total > 0, `${entry.shard.shardId}/${family.source} prints its own size`);
    }
  }
  const synthesisPrompt = withFacts.find((entry) => entry.shard.shardId === TP.TASK_SYNTHESIS_SHARD_ID);
  assert.ok(synthesisPrompt !== undefined, "the global pass is planned");
  assert.ok(
    synthesisPrompt.header.facts.families.some((family) => family.facts.some((fact) => typeof fact.raw === "string" && fact.raw.length > 0)),
    "the reduce actually PRINTS fact material, ⛔ not only a roster",
  );

  // The published document CITES facts, and those citations verify against the frozen bytes.
  const factsQueried = cli(ws.root, ["report", "query", "--kind", DOMAIN_KIND, "--query", "fact", "--all", "--run", prepared.runId, "--root", ws.root, "--json"]);
  assert.equal(factsQueried.exit, 0, factsQueried.stdout);
  assert.ok(factsQueried.json.total > 0, "the artifact carries fact items");
  const evidencePage = cli(ws.root, ["report", "query", "--kind", DOMAIN_KIND, "--query", "evidence", "--all", "--run", prepared.runId, "--root", ws.root, "--json"]);
  assert.equal(evidencePage.exit, 0, evidencePage.stdout);
  const ids = evidencePage.json.items.map((item) => item.evidenceId ?? item.key ?? item.value?.evidenceId).filter((id) => typeof id === "string");
  let verifiedFacts = 0;
  for (const id of ids) {
    const read = cli(ws.root, ["report", "evidence", "--kind", DOMAIN_KIND, "--evidence", id, "--run", prepared.runId, "--root", ws.root, "--json"]);
    assert.equal(read.exit, 0, `${id}: ${read.stdout}`);
    assert.equal(read.json.state, "verified");
    if (read.json.frozen?.kind === "fact") verifiedFacts += 1;
  }
  assert.ok(verifiedFacts > 0, "at least one FACT citation re-derives from the frozen bundle");
});

test("4c the source coverage re-derives over MORE THAN ONE PAGE (counts and cursors are not a page)", () => {
  const ws = makeWorkspace("facts-pages");
  const planned = planDomain(ws);
  assert.equal(planned.exit, 0, planned.stderr);
  const bundle = planned.handoff.snapshot.facts;
  const goals = bundle.families.find((family) => family.source === "goal");
  assert.ok(goals !== undefined);
  assert.ok(goals.pages.length > 1, `the goal family must span >1 page (got ${goals.pages.length})`);
  assert.equal(goals.pages[0].cursor, null, "page 0 starts at no cursor");
  assert.equal(goals.pages.at(-1).hasMore, false, "the last page says so");
  assert.equal(goals.pages.at(-1).nextCursor, null);
  for (let index = 1; index < goals.pages.length; index += 1) {
    assert.equal(goals.pages[index].cursor, goals.pages[index - 1].nextCursor, "the pages CHAIN by cursor");
  }
  const summed = goals.pages.reduce((total, page) => total + page.count, 0);
  assert.equal(summed, goals.recordCount, "every selected record is on exactly one page");
  assert.equal(goals.recordCount > goals.pages[0].count, true, "the count is the corpus, ⛔ never the first page");
  assert.deepEqual(goals.items.length, goals.recordCount, "the frozen family keeps the whole selection");
  // And the FROZEN artifact still re-derives from those readings.
  assert.equal(SNAP.verifyDomainHistorySnapshot(planned.handoff.snapshot).state, "ok");
});

test("4d the explicit task-only mode carries NO facts and is a different address", () => {
  const ws = makeWorkspace("facts-task-only");
  const factful = planDomain(ws, []);
  assert.equal(factful.exit, 0, factful.stderr);
  const out = path.join(ws.root, ".quay", "handoff-task-only.json");
  const taskOnly = cli(ws.root, ["report", "plan", "--kind", DOMAIN_KIND, "--no-facts", "--out", out, "--root", ws.root, "--json"]);
  assert.equal(taskOnly.exit, 0, `${taskOnly.stdout}\n${taskOnly.stderr}`);
  assert.equal(taskOnly.json.factsMode, "task-only");
  assert.deepEqual(taskOnly.json.factFamilies, []);
  const handoff = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal("facts" in handoff.snapshot, false, "a task-only artifact is byte-for-byte the pre-AC-1105 shape");
  assert.notEqual(handoff.snapshot.manifestHash, factful.handoff.snapshot.manifestHash, "facts are part of the corpus address");
  assert.notEqual(taskOnly.json.inputHash, factful.json.inputHash, "a plan over a different corpus is a different plan");
  assert.equal(SNAP.verifyDomainHistorySnapshot(handoff.snapshot).state, "ok", "and the task-only artifact still re-derives");
});

test("4e the Q8 producer's PREFLIGHT is factful and launches NOTHING through an offline launcher", () => {
  const ws = makeWorkspace("producer-preflight");
  // A GENERATED OFFLINE LAUNCHER: the file a launch WOULD have announced. It is a recording of
  // zero model answers, and the preflight records its identity ⛔ without ever executing it.
  const launcher = path.join(ws.root, ".quay", "offline-launcher.json");
  fs.writeFileSync(launcher, JSON.stringify({ schema: "quay-offline-launcher/v1", modelCalls: 0, responses: {} }, null, 2), "utf8");
  const before = {
    runs: fs.existsSync(path.join(ws.root, ".quay", "reports", "runs")) ? fs.readdirSync(path.join(ws.root, ".quay", "reports", "runs")).length : 0,
    latest: fs.existsSync(path.join(ws.root, ".quay", "reports", "latest.json")),
    domainLatest: fs.existsSync(path.join(ws.root, ".quay", "reports", "analyzers", DOMAIN_KIND, "latest.json")),
  };
  const executed = spawnSync(process.execPath, [
    "--no-warnings", "--experimental-strip-types", PRODUCER,
    "--only", "quay-cohort", "--root", ws.root, "--selection", "all-tasks",
    "--preflight", "--offline-launcher", launcher, "--out", path.join(ws.root, ".quay", "preflight.json"),
  ], { cwd: REPO_ROOT, encoding: "utf8", timeout: 300_000, env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(REPO_ROOT, "plugin") } });
  assert.equal(executed.status, 0, `${executed.stdout}\n${executed.stderr}`);
  const summary = JSON.parse(executed.stdout.trim().split("\n").at(-1));
  assert.equal(summary.failed, null, JSON.stringify(summary));
  assert.equal(summary.bundles.length, 1);
  // ── THE NO-LAUNCH READING ────────────────────────────────────────────────────────────────
  const after = {
    runs: fs.existsSync(path.join(ws.root, ".quay", "reports", "runs")) ? fs.readdirSync(path.join(ws.root, ".quay", "reports", "runs")).length : 0,
    latest: fs.existsSync(path.join(ws.root, ".quay", "reports", "latest.json")),
    domainLatest: fs.existsSync(path.join(ws.root, ".quay", "reports", "analyzers", DOMAIN_KIND, "latest.json")),
  };
  assert.deepEqual(after, before, "the preflight minted no run and moved no pointer");
  const bundleFile = path.join(ws.root, ".quay", "domain-history-evaluation");
  assert.equal(fs.existsSync(bundleFile), true, "the preflight writes its own bundle");
  const bundleDir = fs.readdirSync(bundleFile).map((name) => path.join(bundleFile, name))[0];
  const producer = JSON.parse(fs.readFileSync(path.join(bundleDir, "producer.json"), "utf8"));
  assert.equal(producer.kind, "plan-only");
  assert.equal(producer.preflight.modelCalls, 0);
  assert.equal(producer.preflight.launchAuthorized, false, "no launch without an explicit --launch");
  assert.equal(producer.preflight.launcher.executed, false);
  assert.equal(producer.preflight.launcher.sha256, sha256(fs.readFileSync(launcher)));
  // THE FACTFUL HANDOFF: the same five families the public plan carries.
  assert.equal(producer.facts.mode, "factful");
  assert.deepEqual(producer.facts.families.map((family) => family.source).sort(), [...EXPECTED_FAMILIES].sort());
  const handoff = JSON.parse(fs.readFileSync(producer.snapshot.handoffFile, "utf8"));
  assert.ok(handoff.snapshot.facts && Array.isArray(handoff.snapshot.facts.families), "the producer's handoff is the FACTFUL artifact");
  assert.equal(SNAP.verifyDomainHistorySnapshot(handoff.snapshot).state, "ok");
  // `--launch` is REQUIRED to spend, and it cannot be combined with `--preflight`.
  const contradiction = spawnSync(process.execPath, [
    "--no-warnings", "--experimental-strip-types", PRODUCER, "--only", "quay-cohort", "--root", ws.root, "--preflight", "--launch",
  ], { cwd: REPO_ROOT, encoding: "utf8", timeout: 120_000 });
  assert.equal(contradiction.status, 2);
  assert.match(contradiction.stderr, /preflight-cannot-launch/);
  const defaultInvocation = spawnSync(process.execPath, [
    "--no-warnings", "--experimental-strip-types", PRODUCER, "--only", "quay-cohort", "--root", ws.root, "--selection", "all-tasks", "--out", path.join(ws.root, ".quay", "default.json"),
  ], { cwd: REPO_ROOT, encoding: "utf8", timeout: 300_000, env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(REPO_ROOT, "plugin") } });
  assert.equal(defaultInvocation.status, 0, `${defaultInvocation.stdout}\n${defaultInvocation.stderr}`);
  assert.equal(JSON.parse(defaultInvocation.stdout.trim().split("\n").at(-1)).bundles[0].state, "plan-only", "⛔ the DEFAULT invocation cannot initiate a paid launch");
});

// ══ 5. THE CRITERION ITSELF (AC: `--check` exits 0 only on real executions) ══════════════════

function runChecker(extra = []) {
  const result = spawnSync(process.execPath, [CHECKER, "--check", "--json", ...extra], { cwd: REPO_ROOT, encoding: "utf8", timeout: 600_000 });
  let json = null;
  try {
    json = JSON.parse(String(result.stdout ?? ""));
  } catch {
    json = null;
  }
  return { exit: result.status, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? ""), json };
}

test("5a the readiness criterion exits 0 on ACTUAL offline executions of all four legs", () => {
  const executed = runChecker();
  assert.equal(executed.exit, 0, `${executed.stdout}\n${executed.stderr}`);
  assert.equal(executed.json.schema, "quay-domain-history-offline-readiness/v1");
  assert.equal(executed.json.failed, 0);
  assert.equal(executed.json.notEvaluated, 0);
  const armNames = executed.json.arms.map((arm) => arm.arm).sort();
  assert.deepEqual(armNames, ["CODEC-GROUNDED", "DOMAIN-VALIDATE", "FACTFUL-COVERAGE", "REJECTED-RAW"], "every leg has its own arm");
  for (const arm of executed.json.arms) {
    assert.equal(arm.state, "pass", `${arm.arm}: ${arm.detail}`);
    assert.ok(arm.detail.length > 40, `${arm.arm} carries a READING, ⛔ not a bare pass`);
  }
});

test("5b each NAMED control makes ITS OWN arm nonpass (a criterion that cannot fail is not a measurement)", () => {
  const controls = {
    "false-edge-acceptance": "CODEC-GROUNDED",
    "rejected-raw-loss": "REJECTED-RAW",
    "claims-fallback-validation": "DOMAIN-VALIDATE",
    "fact-family-omission": "FACTFUL-COVERAGE",
  };
  for (const [control, arm] of Object.entries(controls)) {
    const executed = runChecker(["--inject-control-failure", control]);
    assert.equal(executed.exit, 1, `${control} must make the criterion RED:\n${executed.stdout}\n${executed.stderr}`);
    const target = executed.json.arms.find((entry) => entry.arm === arm);
    assert.equal(target.state, "fail", `${control} did not turn ${arm} red: ${JSON.stringify(target)}`);
    const others = executed.json.arms.filter((entry) => entry.arm !== arm);
    assert.equal(others.every((entry) => entry.state === "pass"), true, `${control} should only redden its OWN arm: ${JSON.stringify(others.map((entry) => [entry.arm, entry.state]))}`);
    const recordedControl = executed.json.arms.find((entry) => entry.arm === "CONTROL");
    assert.equal(recordedControl.state, "pass");
    // The red arm names a READING, not just a byte difference.
    assert.ok(target.detail.length > 40, `${arm} must say WHY it failed`);
  }
});
