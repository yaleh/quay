#!/usr/bin/env node
// scripts/analysis/domain-history-offline-readiness.mjs — OFFLINE READINESS' criterion
// (task gap-domain-history-q8-offline-readiness; GOAL-932; repairs the four Q8-discovered gaps).
//
// ── WHAT THIS ANSWERS, AND HOW ────────────────────────────────────────────────────────────────
// 「Q8 的四条修复 —— grounded codec、rejected raw reply、kind-correct validate、full facts —— 是否
//   真的在【离线机制上】成立？」 Every arm IMPORTS the shipping modules and RUNS them against real
// carried material. ⛔ No arm accepts prose, a source-token grep, a declared marker, a file's
// existence, or a copied receipt:
//
//   CODEC-GROUNDED      the SHIPPING codec decodes the REAL frozen dependency in this checkout
//                       (`gap-domain-history-shared-report-runtime` → `…authority-aware-snapshot`)
//                       written with ASCII `->` AND with the Unicode arrow `→`; a malformed or
//                       multi-endpoint value is refused as a FORMAT reading
//                       (`answer-edge-syntax-invalid`) while a syntactically valid edge the corpus
//                       does not carry stays a FACT reading (`answer-theme-basis-mismatch`); and the
//                       other fabrications (invented member label, nonexistent section, wrong hash,
//                       cross-scope reference) still fail by their own names;
//   REJECTED-RAW        a REAL report run over an isolated workspace is answered by a GENERATED
//                       OFFLINE launcher with a contract-invalid reply; the attempt carrier on disk
//                       holds the COMPLETE bytes, their sha256, the attempt number, the producer
//                       identity and the named refusal, while NO shared-cache shard, NO artifact and
//                       NO latest pointer was produced;
//   DOMAIN-VALIDATE     the PUBLIC reader (`validateDomainRun`, the body of
//                       `report validate --kind domain-history`) is EVALUATED over a published domain
//                       artifact and its frozen source, and names `unknown-kind`,
//                       `run-kind-mismatch`, `forged-evidence` and `frozen-snapshot-absent` as
//                       DIFFERENT nonpasses — while the legacy claims validator is unchanged;
//   FACTFUL-COVERAGE    the one generation service carries all FIVE non-task families plus the
//                       tasks into the frozen artifact, the analyzer's captured REQUESTS print them,
//                       the coverage re-derives over MORE THAN ONE PAGE, and the explicit task-only
//                       mode is a DIFFERENT content address;
//   CONTROLS            four DEFECTS are injected (see `--inject-control-failure`); each one must
//                       turn its OWN arm red. A criterion that cannot fail is not a measurement.
//
// ── EXIT CODES ───────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED (or an injected control did NOT go red).
//   2 = usage error.   3 = NOT-EVALUATED — an input this criterion needs is absent (the real task
//       files for the codec arm, or no writable temp root). Nonzero on purpose: 「读不到输入」 must
//       never aggregate to green (硬规则 3b).
//
// ── WHAT IT REFUSES TO DO ────────────────────────────────────────────────────────────────────
//  · ⛔ No model call, no network, no Cloudpit/graph dependency: every answer comes from a GENERATED
//    OFFLINE launcher (`invocations` announced as what they are) or is derived from frozen material.
//  · ⛔ It writes NOTHING inside the repository: every artifact lives in a `mkdtemp` workspace.
//  · ⛔ It runs no build and imports no source project.
//  · ⛔ It asserts NO Q8 semantic/model success and NO release: offline readiness is its own reading.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const KIND = "domain-history";
const REPO_TASKS = path.join(ROOT, "tasks");
const NATIVE_PROVIDER = path.join(ROOT, "packages", "quay-native");

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const INJECTED = (() => {
  const at = ARGS.indexOf("--inject-control-failure");
  return at === -1 ? null : String(ARGS[at + 1] ?? "");
})();
const CONTROLS = ["false-edge-acceptance", "rejected-raw-loss", "claims-fallback-validation", "fact-family-omission"];
if (!ARGS.includes("--check")) {
  console.error(`usage: node scripts/analysis/domain-history-offline-readiness.mjs --check [--json] [--inject-control-failure <${CONTROLS.join("|")}>]`);
  process.exit(2);
}
for (const [index, arg] of ARGS.entries()) {
  if (arg === "--check" || arg === "--json" || arg === "--inject-control-failure") continue;
  if (ARGS[index - 1] === "--inject-control-failure") continue;
  console.error(`unknown argument ${JSON.stringify(arg)}`);
  process.exit(2);
}
if (INJECTED !== null && !CONTROLS.includes(INJECTED)) {
  console.error(`unknown control ${JSON.stringify(INJECTED)} (expected one of ${CONTROLS.join(", ")})`);
  process.exit(2);
}

// ── arms ────────────────────────────────────────────────────────────────────────────────────
const arms = [];
const record = (arm, state, detail, extra = {}) => arms.push({ arm, state, detail, ...extra });
const pass = (arm, detail, extra = {}) => record(arm, "pass", detail, extra);
const fail = (arm, code, detail, extra = {}) => record(arm, "fail", `${code}: ${detail}`, { code, ...extra });
const notEvaluated = (arm, code, detail) => record(arm, "not-evaluated", `${code}: ${detail}`, { code });
const ok = (value) => value !== null && value !== undefined && value.ok === true;
const refusalCode = (value) => (value && typeof value === "object" && typeof value.code === "string" ? value.code : null);

const created = [];
function makeTempDir(tag) {
  const base = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(base, `quay-q8-check-${tag}-`));
  created.push(dir);
  return dir;
}
process.on("exit", () => {
  for (const dir of created.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
});

const mod = (rel) => pathToFileURL(path.join(ROOT, rel)).href;
const sha256 = (value) => crypto.createHash("sha256").update(value, "utf8").digest("hex");

// ── the shipping modules (a missing one is a NAMED import failure, never a silent skip) ───────
let SNAP = null;
let TP = null;
let TC = null;
let TA = null;
let A = null;
let CS = null;
let SVC = null;
let DV = null;
let AA = null;
let RM = null;
let RRS = null;
let LP = null;
let LAYOUT = null;
let RR = null;
try {
  SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
  TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
  TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
  TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
  A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
  CS = await import(mod("packages/quay/src/semantic/domain-history/collection-service.ts"));
  SVC = await import(mod("packages/quay/src/report/report-service.ts"));
  DV = await import(mod("packages/quay/src/report/domain-validation.ts"));
  AA = await import(mod("packages/quay/src/report/run-store/analyzer-attempts.ts"));
  RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
  RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
  LP = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
  LAYOUT = await import(mod("packages/quay/src/report/run-store/layout.ts"));
  RR = await import(mod("packages/quay/src/report/report-readings.ts"));
} catch (error) {
  for (const arm of ["CODEC-GROUNDED", "REJECTED-RAW", "DOMAIN-VALIDATE", "FACTFUL-COVERAGE"]) {
    fail(arm, "IMPORT-FAILED", `a shipping module could not be imported: ${error && error.message ? error.message : String(error)}`);
  }
  finish();
  process.exit(1);
}
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(
  mod("packages/quay/src/semantic/section-contract.ts")
);

// ── an isolated, CONFIGURED workspace with REAL carriers for every fact family ────────────────
const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (id) => ["Proposal", "Plan", "Acceptance Criteria", "Definition of Done"].map((heading) => `## ${heading}\n${long(`${id} ${heading}`)}\n`).join("\n");
const frontmatter = (fields, body) => ["---", ...fields, "---", body, ""].join("\n");

function makeWorkspace(tag) {
  const root = makeTempDir(tag);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${NATIVE_PROVIDER}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      `    env:`,
      `      QUAY_NATIVE_TASKS_DIR: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  const tasks = [
    { id: "Q8-A", title: "Offline readiness A", labels: ["gap", "offline"], status: "ready", dependsOn: [] },
    { id: "Q8-B", title: "Offline readiness B", labels: ["gap"], status: "done", dependsOn: ["Q8-A"] },
    { id: "Q8-C", title: "Offline readiness C", labels: ["gap", "carrier"], status: "ready", dependsOn: [] },
  ];
  for (const task of tasks) {
    fs.writeFileSync(path.join(root, "tasks", `${task.id}.md`), frontmatter([
      `id: ${task.id}`,
      `title: ${task.title}`,
      `status: ${task.status}`,
      "labels:",
      ...task.labels.map((label) => `  - ${label}`),
      "goal_ac: AC-9101",
      ...(task.dependsOn.length === 0 ? [] : ["depends_on:", ...task.dependsOn.map((dep) => `  - ${dep}`)]),
    ], bodyOf(task.id)), "utf8");
  }
  fs.writeFileSync(path.join(root, "goals", "GOAL-9100.md"), frontmatter(["id: GOAL-9100", "title: The readiness goal", "status: active", "kind: goal"], "## Outcomes\n\nReadiness.\n"), "utf8");
  for (let index = 0; index < 30; index += 1) {
    fs.writeFileSync(
      path.join(root, "goals", `AC-${9200 + index}.md`),
      frontmatter([`id: AC-${9200 + index}`, `title: Criterion ${index}`, "status: active", "kind: criterion", "goal: GOAL-9100", `criterion: "node -e \\"process.exit(0)\\""`], "## Evidence\n\nPending.\n"),
      "utf8",
    );
  }
  fs.writeFileSync(
    path.join(root, ".quay", "gate-events.jsonl"),
    ["Q8-A", "Q8-B", "Q8-C"].map((id, index) => JSON.stringify({
      id: `${index + 1}1111111-1111-4111-8111-111111111111`,
      item_id: id,
      pipeline_id: id,
      gate: "acceptance",
      actor: "checker",
      verdict: index === 0 ? "fail" : "pass",
      timestamp: `2026-12-30T09:0${index}:00.000Z`,
      payload: {},
    })).join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(path.join(root, ".quay", "worker-outcome.jsonl"), JSON.stringify({
    ts: "2026-12-30T08:10:00.000Z", task: "Q8-A", selector_reason: "first", exit_code: 0, signal: null,
    wall_clock_ms: 60_000, final_state: "completed", failure_reason: null,
    started_at: "2026-12-30T08:00:00.000Z", ended_at: "2026-12-30T08:10:00.000Z", worker_pid: 111, run_id: "wk-q8",
    in_flight_count: 1, timed_out: false, session_id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
    mechanical_fan_in: { outcome: "landed", step: null, reason: null, landedSha: "abc1234" },
    dispatched_at: "2026-12-30T08:00:00.000Z", worker_exited_at: "2026-12-30T08:10:00.000Z",
    fanin_ended_at: "2026-12-30T08:12:00.000Z", lock_acquired_at: "2026-12-30T08:11:00.000Z",
    suite_started_at: "2026-12-30T08:10:30.000Z", suite_ended_at: "2026-12-30T08:11:30.000Z",
  }) + "\n", "utf8");
  fs.writeFileSync(
    path.join(root, ".quay", "task-status-events.jsonl"),
    JSON.stringify({ eventId: "e1", taskId: "Q8-A", from: "todo", to: "ready", kind: "status", at: "2026-12-30T07:00:00.000Z", actor: { kind: "driver", id: "promotion" }, reason: "promoted" }) + "\n",
    "utf8",
  );
  const git = (...args) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "checker@example.com");
  git("config", "user.name", "checker");
  git("add", "-A");
  git("commit", "-q", "-m", "feat(Q8-A): the offline readiness slice\n\nTask: Q8-A");
  const namespace = {
    servedModel: "unassigned",
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    scope: workspaceScopeFor(root),
  };
  return { root, tasks, namespace };
}

/** The tasks as the ABI hands them over (body included): the same rows the Provider would return. */
function abiRows(workspace) {
  return workspace.tasks.map((task) => ({
    id: task.id,
    title: task.title,
    status: task.status,
    labels: task.labels,
    goal_ac: "AC-9101",
    depends_on: task.dependsOn,
    body: fs.readFileSync(path.join(workspace.root, "tasks", `${task.id}.md`), "utf8").split("\n---\n")[1] ?? "",
  }));
}

/** The ONE generation service — the same call the public `report plan --kind domain-history` makes. */
function generate(workspace, options = {}) {
  return CS.prepareDomainGeneration(SVC.defaultAnalyzerAdapters(), {
    root: workspace.root,
    provider: "native",
    tasks: abiRows(workspace),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: path.join(workspace.root, "tasks"),
    ...(options.facts === false ? { facts: false } : {}),
  });
}

/** A GENERATED OFFLINE LAUNCHER: every planned shard answered from material derived from the frozen
 *  artifact, decoded by the SHIPPING codec before it is recorded. ⛔ Not a model, ⛔ not a fixture. */
/** THE CITATION OF ONE FROZEN SECTION, DECLARING THE PREFIX WHEN THE PROMPT ONLY SHOWED ONE (task
 *  gap-domain-history-truncated-citation-must-declare-prefix). The replies this criterion generates are
 *  answers to TODAY'S contract, which refuses a citation of a section longer than
 *  `TASK_SECTION_EXCERPT_CHARS` unless the reference says it saw only the prefix. ⛔ The declaration is
 *  DERIVED from the frozen section, never hard-coded. */
const citationOf = (taskId, section) => ({
  taskId,
  section: section.heading,
  excerptHash: section.excerptHash,
  ...(String(section.excerpt ?? "").length > TP.TASK_SECTION_EXCERPT_CHARS ? { readPrefix: true } : {}),
});

function generatedReplies(snapshot, plan, adapter, input) {
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt ?? null, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const first = corpus.tasks[0];
  const section = first.sections.find((entry) => entry.state === "present" && entry.excerptHash !== null) ?? first.sections[0];
  const themeKey = "t01-offline-offline";
  const label = (first.labels ?? [])[0] ?? "gap";
  const texts = new Map();
  const answers = new Map();
  const context = { answers };
  const headerOf = (request) => JSON.parse(request.prompt.slice(0, request.prompt.indexOf("\n\n")));
  for (const shard of plan.shards) {
    const request = adapter.requestFor(shard, input, context);
    const header = headerOf(request);
    const reply = shard.kind === "map"
      ? {
          schema: TP.TASK_UNIT_ANSWER_SCHEMA,
          shardId: shard.shardId,
          unitId: header.unitId,
          corpusDigest: header.corpusDigest,
          tasks: (header.unitTaskIds ?? []).map((taskId) => ({ taskId, themeKeys: [themeKey], claimedStatus: (corpus.byId.get(taskId) ?? {}).status ?? null, development: null, openItems: [] })),
          relations: [],
        }
      : {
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
    if (!ok(decoded)) throw new Error(`the generated reply for ${shard.shardId} does not decode: ${JSON.stringify(decoded)}`);
    answers.set(shard.shardId, decoded.value.payload);
    texts.set(shard.shardId, text);
  }
  return texts;
}

/** An OFFLINE caller: it announces one invocation per answer and never spawns anything. */
function offlineCaller(texts, override = null) {
  return async (request) => {
    const shardId = String(request.id).slice(String(request.id).indexOf(":") + 1);
    const text = override !== null && override.shardId === shardId ? override.text : texts.get(shardId) ?? null;
    return { text, attempts: 1, invocations: 1, reused: false, servedModel: "offline-launcher:generated", terminal: "ok", usage: { actualTokens: 100 } };
  };
}

function resolveGenerator(snapshot) {
  const source = SVC.domainSnapshotFrozenSource(snapshot);
  const resolved = A.resolveAnalyzerAdapter(SVC.defaultAnalyzerAdapters(), KIND, source);
  if (!ok(resolved)) throw new Error(`the default registry refused the generator: ${JSON.stringify(resolved)}`);
  const input = resolved.value.buildFrozenInput(source);
  if (!ok(input)) throw new Error(`the approved input did not freeze: ${JSON.stringify(input)}`);
  return { adapter: resolved.value, input: input.value };
}

// ══ ARM 1 — CODEC-GROUNDED ════════════════════════════════════════════════════════════════════
async function armCodecGrounded() {
  const ARM = "CODEC-GROUNDED";
  const FROM = "gap-domain-history-shared-report-runtime";
  const TO = "gap-domain-history-authority-aware-snapshot";
  const fromFile = path.join(REPO_TASKS, `${FROM}.md`);
  const toFile = path.join(REPO_TASKS, `${TO}.md`);
  if (!fs.existsSync(fromFile) || !fs.existsSync(toFile)) {
    return notEvaluated(ARM, "REAL-TASKS-ABSENT", `the real task files for the frozen edge are not in ${REPO_TASKS} — the codec arm cannot use the ACTUAL dependency`);
  }
  const readTask = (file, id) => {
    const raw = fs.readFileSync(file, "utf8");
    const close = raw.indexOf("\n---", 3);
    const front = raw.slice(raw.indexOf("---") + 3, close);
    const body = raw.slice(close + 4);
    const scalar = (key) => {
      const match = front.match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
      return match === null ? null : match[1].trim().replace(/^"(.*)"$/, "$1");
    };
    const list = (key) => {
      const lines = front.split("\n");
      const at = lines.findIndex((entry) => entry.startsWith(`${key}:`));
      const out = [];
      if (at === -1) return out;
      for (const entry of lines.slice(at + 1)) {
        if (!entry.startsWith("  - ")) break;
        out.push(entry.slice(4).trim());
      }
      return out;
    };
    return { id, title: scalar("title") ?? id, status: scalar("status"), labels: list("labels"), depends_on: list("depends_on"), body: body.trimStart() };
  };
  const rows = [readTask(fromFile, FROM), readTask(toFile, TO)];
  const dir = makeTempDir("codec");
  const frozen = SNAP.freezeDomainHistorySnapshot({ root: dir, provider: "native", tasks: rows, malformed: [], carrier: null, request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST }, tasksDir: null });
  if (!ok(frozen)) return fail(ARM, "FREEZE-REFUSED", `${frozen.code}: ${frozen.reason}`);
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: dir }));
  if (!ok(bound)) return fail(ARM, "BIND-REFUSED", `${bound.code}: ${bound.reason}`);
  const snapshot = bound.snapshot;
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt ?? null, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const { adapter, input } = resolveGenerator(snapshot);
  const plan = adapter.plan(input, { contextTokens: 200_000, outputReserveTokens: 32_000 });
  if (!ok(plan)) return fail(ARM, "PLAN-REFUSED", `${plan.code}: ${plan.reason}`);
  const answers = new Map();
  const units = [];
  const context = { answers };
  for (const shard of plan.value.shards.filter((entry) => entry.kind === "map")) {
    const header = JSON.parse(adapter.requestFor(shard, input, context).prompt.split("\n\n")[0]);
    const reply = {
      schema: TP.TASK_UNIT_ANSWER_SCHEMA,
      shardId: shard.shardId,
      unitId: header.unitId,
      corpusDigest: header.corpusDigest,
      tasks: (header.unitTaskIds ?? []).map((taskId) => ({ taskId, themeKeys: [], claimedStatus: (corpus.byId.get(taskId) ?? {}).status ?? null, development: null, openItems: [] })),
      relations: [],
    };
    const decoded = adapter.decode(shard, input, JSON.stringify(reply), context);
    if (!ok(decoded)) return fail(ARM, "UNIT-REPLY-REFUSED", `${shard.shardId}: ${JSON.stringify(decoded)}`);
    answers.set(shard.shardId, decoded.value.payload);
    units.push({ unitId: header.unitId, taskIds: header.unitTaskIds ?? [], answer: decoded.value.payload });
  }
  const synth = plan.value.shards.find((entry) => entry.kind === "reduce");
  const synthHeader = JSON.parse(adapter.requestFor(synth, input, context).prompt.split("\n\n")[0]);
  const fromTask = corpus.byId.get(FROM);
  const toTask = corpus.byId.get(TO);
  const section = fromTask.sections.find((entry) => entry.state === "present" && entry.excerptHash !== null) ?? fromTask.sections[0];
  const build = (basis, mutate = (reply) => reply) => mutate({
    schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: synth.shardId,
    corpusDigest: synthHeader.corpusDigest,
    themes: [{
      key: "t01-runtime-cohort",
      title: "The shared runtime cohort",
      summary: "Two frozen tasks joined by their own declared dependency.",
      labels: [fromTask.labels[0]],
      members: [{ taskId: fromTask.taskId, labels: [fromTask.labels[0]] }, { taskId: toTask.taskId, labels: [toTask.labels[0]] }],
      basis: { kind: "dependency-edge", value: basis },
      evidence: [citationOf(fromTask.taskId, section)],
    }],
    relations: [],
  });
  // ── THE INJECTED DEFECT: a codec that accepts ANY edge, including one the corpus lacks.
  const decode = INJECTED === "false-edge-acceptance"
    ? (_text) => ({ ok: true, value: { themes: [{ basis: { kind: "dependency-edge", value: "whatever" } }], relations: [] } })
    : (text) => TC.decodeSynthesisAnswer({ shardId: synth.shardId, corpus, units, text: JSON.stringify(text) });
  const read = (spelling, mutate) => {
    const decoded = decode(build(spelling, mutate));
    return { spelling, accepted: ok(decoded), code: refusalCode(decoded), reason: decoded && decoded.reason ? decoded.reason : null };
  };
  const readings = [
    read(`${FROM}->${TO}`),
    read(`${FROM} → ${TO}`),
    read(`${FROM}->${TO}->${TO}`),
    read(`${TO}->${FROM}`),
    read(`${FROM}->${TO}`, (reply) => { reply.themes[0].members[0].labels = [...reply.themes[0].members[0].labels, "invented-q8-label"]; return reply; }),
    read(`${FROM}->${TO}`, (reply) => { reply.themes[0].evidence[0].section = "Nonexistent Section Q8"; return reply; }),
    read(`${FROM}->${TO}`, (reply) => { reply.themes[0].evidence[0].excerptHash = "f".repeat(64); return reply; }),
    read(`${FROM}->${TO}`, (reply) => { reply.themes[0].evidence[0].workspaceScope = "ws://another"; return reply; }),
  ];
  const expected = [
    "accepted", "accepted", "answer-edge-syntax-invalid", "answer-theme-basis-mismatch",
    "answer-unlabelled-member", "answer-missing-ref", "answer-excerpt-mismatch", "answer-cross-scope-ref",
  ];
  const problems = readings.map((entry, index) => {
    const got = entry.accepted ? "accepted" : entry.code;
    return got === expected[index] ? null : `${JSON.stringify(entry.spelling)} expected ${expected[index]}, got ${got}`;
  }).filter((entry) => entry !== null);
  if (problems.length > 0) return fail(ARM, "READING-MISMATCH", problems.join("; "), { readings });
  return pass(ARM, `the REAL edge ${FROM} -> ${TO} decodes with ASCII and Unicode spellings; ${readings.length} readings each produced their own code (${[...new Set(expected)].join(", ")})`, { readings });
}

// ══ ARM 2 — REJECTED-RAW ══════════════════════════════════════════════════════════════════════
async function armRejectedRaw() {
  const ARM = "REJECTED-RAW";
  const workspace = makeWorkspace("raw");
  const generated = generate(workspace);
  if (!ok(generated)) return fail(ARM, "GENERATION-REFUSED", `${generated.stage}: ${generated.code}: ${generated.reason}`);
  const { adapter, input } = resolveGenerator(generated.snapshot);
  const texts = generatedReplies(generated.snapshot, generated.plan, adapter, input);
  const badShardId = [...texts.keys()].find((shardId) => shardId.startsWith(TP.TASK_UNIT_SHARD_PREFIX));
  const badText = "not json at all";
  const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", path.join(ROOT, "plugin", "scripts", "report-model-host.ts")];
  const prepared = SVC.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: KIND,
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    hostArgv: HOST_ARGV,
    domainHandoff: {
      snapshot: generated.snapshot,
      plan: generated.plan,
      reference: { ref: generated.snapshot.manifest.authority?.ref ?? null, refSha: generated.snapshot.manifest.authority?.refSha ?? null },
      protection: SVC.domainSnapshotProtection(generated.snapshot),
    },
  });
  const before = fs.existsSync(path.join(workspace.root, LAYOUT.REPORT_LAYOUT.latestFile)) ? fs.readFileSync(path.join(workspace.root, LAYOUT.REPORT_LAYOUT.latestFile), "utf8") : null;
  const result = await SVC.executeReportRun({
    root: workspace.root,
    runId: prepared.runId,
    call: offlineCaller(texts, { shardId: badShardId, text: badText }),
    hostArgv: HOST_ARGV,
  });
  if (result.run.phase === "succeeded") return fail(ARM, "REFUSAL-PASSED-AS-SUCCESS", "a contract-invalid answer published a report");
  // An attempt is addressed by (execution, shard, attempt): ENUMERATE the carrier rather than guess.
  const listed = AA.listAnalyzerAttempts(workspace.root, prepared.runId).filter((row) => row.record?.shardId === badShardId);
  // ── THE INJECTED DEFECT: a runtime that DROPS the rejected bytes.
  if (INJECTED === "rejected-raw-loss") {
    for (const row of listed) {
      if (fs.existsSync(row.file)) fs.rmSync(row.file);
    }
  }
  // RE-READ FROM DISK after the (possibly injected) removal: the reading must be about what is
  // actually on the carrier now, ⛔ not about a row this process happened to hold in memory.
  const attempt = listed.length === 1
    ? AA.readAnalyzerAttempt(workspace.root, prepared.runId, badShardId, listed[0].record.attempt, listed[0].record.execution)
    : { state: "absent", record: null, reason: `${listed.length} attempt row(s) for the shard` };
  const attemptFile = listed.length === 1 ? listed[0].file : null;
  if (attempt.state !== "ok" || attempt.record === null) {
    return fail(ARM, "RAW-REPLY-LOST", `attempt 1 on disk reads ${attempt.state}: ${attempt.reason ?? "(absent)"} — the rejected bytes are unrecoverable`);
  }
  const record = attempt.record;
  const problems = [];
  if (record.rawText !== badText) problems.push("rawText is not the exact bytes the caller returned");
  if (record.rawHash !== sha256(badText)) problems.push("rawHash does not hash the recorded bytes");
  if (record.attempt !== 1) problems.push(`attempt is ${record.attempt}, not 1`);
  if (record.shardId !== badShardId) problems.push("the record does not name the shard it answered");
  if (record.runId !== prepared.runId) problems.push("the record does not name the run it belongs to");
  if (record.outcome !== "refused") problems.push(`outcome is ${JSON.stringify(record.outcome)}`);
  if (!record.refusal || record.refusal.code !== "answer-malformed-json") problems.push(`refusal is ${JSON.stringify(record.refusal)}`);
  if (!record.producer || record.producer.kind !== KIND) problems.push("the producer identity is missing");
  if (record.usage.actualTokens !== 100 || record.usage.invocations !== 1) problems.push(`usage is ${JSON.stringify(record.usage)}`);
  const shardDir = LAYOUT.analyzerShardDir(workspace.root, KIND);
  const cached = fs.existsSync(shardDir)
    ? fs.readdirSync(shardDir).filter((name) => name.endsWith(".json")).map((name) => JSON.parse(fs.readFileSync(path.join(shardDir, name), "utf8")))
    : [];
  if (cached.some((entry) => entry.rawText === badText || entry.shardId === badShardId)) problems.push("the rejected answer became a shared-cache shard");
  if (fs.existsSync(LAYOUT.analyzerReportFilePath(workspace.root, prepared.runId))) problems.push("a refused run published an artifact");
  const after = fs.existsSync(path.join(workspace.root, LAYOUT.REPORT_LAYOUT.latestFile)) ? fs.readFileSync(path.join(workspace.root, LAYOUT.REPORT_LAYOUT.latestFile), "utf8") : null;
  if (after !== before) problems.push("a refused run moved the claims latest pointer");
  if (LP.readAnalyzerLatest(workspace.root, KIND).state === "ok") problems.push("a refused run published a domain latest pointer");
  if (problems.length > 0) return fail(ARM, "CARRIER-MISMATCH", problems.join("; "), { record });
  return pass(ARM, `attempt 1 of ${badShardId} kept ${record.rawChars} byte(s) (sha256 ${record.rawHash.slice(0, 12)}…) with refusal ${record.refusal.code}; no cache shard, artifact or pointer came from it`, { path: attemptFile });
}

// ══ ARM 3 — DOMAIN-VALIDATE ═══════════════════════════════════════════════════════════════════
async function armDomainValidate() {
  const ARM = "DOMAIN-VALIDATE";
  const workspace = makeWorkspace("validate");
  const generated = generate(workspace);
  if (!ok(generated)) return fail(ARM, "GENERATION-REFUSED", `${generated.stage}: ${generated.code}: ${generated.reason}`);
  const { adapter, input } = resolveGenerator(generated.snapshot);
  const texts = generatedReplies(generated.snapshot, generated.plan, adapter, input);
  const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", path.join(ROOT, "plugin", "scripts", "report-model-host.ts")];
  const prepared = SVC.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: KIND,
    synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60_000, maxTurns: 3, concurrency: 1, retries: 0, maxWallMs: 0, retryBackoffMs: 0 } },
    hostArgv: HOST_ARGV,
    domainHandoff: {
      snapshot: generated.snapshot,
      plan: generated.plan,
      reference: { ref: generated.snapshot.manifest.authority?.ref ?? null, refSha: generated.snapshot.manifest.authority?.refSha ?? null },
      protection: SVC.domainSnapshotProtection(generated.snapshot),
    },
  });
  const executed = await SVC.executeReportRun({ root: workspace.root, runId: prepared.runId, call: offlineCaller(texts), hostArgv: HOST_ARGV });
  if (executed.run.phase !== "succeeded") return fail(ARM, "RUN-NOT-PUBLISHED", String(executed.error));
  const problems = [];
  // ── THE INJECTED DEFECT: the CLAIMS validator standing in for the domain one (the measured Q8
  //    shape: a domain run read as `claims-absent`).
  const validated = INJECTED === "claims-fallback-validation"
    ? { evaluated: RR.validateReport(workspace.root, { runId: prepared.runId }).evaluated, nonpass: null, evidence: { checked: 0, invalid: [] } }
    : DV.validateDomainRun(workspace.root, { runId: prepared.runId, kind: KIND });
  if (validated.evaluated !== true) problems.push("the published domain artifact did not validate as evaluated");
  if (validated.nonpass !== null) problems.push(`a valid artifact read nonpass ${JSON.stringify(validated.nonpass)}`);
  if (!(validated.evidence.checked > 0) || validated.evidence.invalid.length !== 0) problems.push(`the evidence sweep is ${JSON.stringify(validated.evidence)}`);
  const unknown = DV.validateDomainRun(workspace.root, { runId: prepared.runId, kind: "not-an-analysis-kind" });
  if (unknown.nonpass !== "unknown-kind" || unknown.evaluated !== false) problems.push(`an unknown kind read ${JSON.stringify({ nonpass: unknown.nonpass, evaluated: unknown.evaluated })}`);
  const claims = SVC.prepareReportRun({ root: workspace.root, tasks: workspace.tasks, provider: "native", namespace: workspace.namespace });
  await SVC.executeReportRun({ root: workspace.root, runId: claims.runId });
  const mismatch = DV.validateDomainRun(workspace.root, { runId: claims.runId, kind: KIND });
  if (mismatch.nonpass !== "run-kind-mismatch") problems.push(`a claims run validated as domain read ${JSON.stringify(mismatch.nonpass)}`);
  const legacy = RR.validateReport(workspace.root, { runId: claims.runId, currentTasks: workspace.tasks });
  if (legacy.schema !== "quay-report-validate/v1" || legacy.evaluated !== true) problems.push("the LEGACY claims validator changed shape or verdict");
  // A FORGED citation, re-sealed so the document's own address still re-derives.
  const artifactFile = LAYOUT.analyzerReportFilePath(workspace.root, prepared.runId);
  const originalArtifactBytes = fs.readFileSync(artifactFile);
  const artifact = JSON.parse(originalArtifactBytes.toString("utf8"));
  const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
  let forged = 0;
  const walk = (node) => {
    if (node === null || typeof node !== "object" || forged > 0) return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (Array.isArray(node.spans) && node.spans.length > 0) {
      const forgedBytes = `${String(node.spans[0].excerpt ?? "")} — FORGED`;
      node.spans[0].excerpt = forgedBytes;
      node.spans[0].excerptHash = sha256(forgedBytes);
      forged += 1;
      return;
    }
    for (const value of Object.values(node)) walk(value);
  };
  walk(artifact);
  if (forged === 0) problems.push("the published artifact carries no evidence span to forge");
  fs.writeFileSync(artifactFile, JSON.stringify(C.sealReportIdentity(artifact), null, 2), "utf8");
  const forgedReading = DV.validateDomainRun(workspace.root, { runId: prepared.runId, kind: KIND });
  if (forgedReading.nonpass !== "forged-evidence") problems.push(`a re-sealed forgery read ${JSON.stringify(forgedReading.nonpass)}`);
  // The frozen artifact MISSING is its own nonpass, distinct from a forged citation. The artifact
  // is restored BYTE FOR BYTE (`walk` mutated the parsed object, so re-serialising it would restore
  // the forgery and turn the NEXT arm into an artifact-integrity reading).
  fs.writeFileSync(artifactFile, originalArtifactBytes);
  const snapshotId = RM.readRun(workspace.root, prepared.runId).run.snapshotId;
  const snapshotFile = LAYOUT.domainSnapshotFilePath(workspace.root, snapshotId);
  const snapshotBytes = fs.readFileSync(snapshotFile);
  fs.rmSync(snapshotFile);
  const missing = DV.validateDomainRun(workspace.root, { runId: prepared.runId, kind: KIND });
  if (missing.nonpass !== "frozen-snapshot-absent") problems.push(`a missing frozen artifact read ${JSON.stringify(missing.nonpass)}`);
  fs.writeFileSync(snapshotFile, snapshotBytes);
  if (problems.length > 0) return fail(ARM, "VALIDATION-MISMATCH", problems.join("; "));
  return pass(ARM, `the domain artifact validated evaluated (${validated.evidence.verified}/${validated.evidence.checked} evidence id(s)); unknown-kind, run-kind-mismatch, forged-evidence and frozen-snapshot-absent are four DIFFERENT nonpasses; the legacy claims validator is unchanged`);
}

// ══ ARM 4 — FACTFUL-COVERAGE ══════════════════════════════════════════════════════════════════
async function armFactfulCoverage() {
  const ARM = "FACTFUL-COVERAGE";
  const workspace = makeWorkspace("facts");
  const generated = generate(workspace);
  if (!ok(generated)) return fail(ARM, "GENERATION-REFUSED", `${generated.stage}: ${generated.code}: ${generated.reason}`);
  const problems = [];
  const expected = ["goal", "commit", "event", "attempt", "session-ref"];
  // ── THE INJECTED DEFECT: a generation path that freezes WITHOUT facts (the measured Q8 producer).
  const facts = INJECTED === "fact-family-omission" ? [] : generated.factFamilies;
  const sources = facts.map((family) => family.source).sort();
  if (JSON.stringify(sources) !== JSON.stringify([...expected].sort())) problems.push(`the frozen artifact carries ${JSON.stringify(sources)} instead of all five families`);
  for (const family of facts) {
    if (family.state === "unimported") problems.push(`${family.source} is unimported — the collector was not run`);
    else if (!(typeof family.records === "number" && family.records > 0)) problems.push(`${family.source} read ${JSON.stringify(family.records)} record(s)`);
  }
  if (generated.snapshot.tasks.length !== 3) problems.push(`the task family froze ${generated.snapshot.tasks.length} row(s)`);
  const goals = (generated.snapshot.facts?.families ?? []).find((family) => family.source === "goal");
  if (goals === undefined) problems.push("the frozen bundle carries no goal family");
  else {
    if (!(goals.pages.length > 1)) problems.push(`the goal family spans ${goals.pages.length} page(s); multi-page coverage is untested`);
    for (let index = 1; index < goals.pages.length; index += 1) {
      if (goals.pages[index].cursor !== goals.pages[index - 1].nextCursor) problems.push("the pages do not chain by cursor");
    }
    const summed = goals.pages.reduce((total, page) => total + page.count, 0);
    if (summed !== goals.recordCount) problems.push(`the pages sum to ${summed} but the family reads ${goals.recordCount}`);
    if (goals.pages.at(-1).hasMore !== false) problems.push("the last page claims more");
  }
  // The captured REQUESTS consume the facts (the roster is printed by EVERY planned shard).
  const { adapter, input } = resolveGenerator(generated.snapshot);
  const answers = new Map();
  const context = { answers };
  const texts = generatedReplies(generated.snapshot, generated.plan, adapter, input);
  let shardsSeen = 0;
  for (const shard of generated.plan.shards) {
    const request = adapter.requestFor(shard, input, context);
    const header = JSON.parse(request.prompt.split("\n\n")[0]);
    shardsSeen += 1;
    const roster = header.facts && Array.isArray(header.facts.families) ? header.facts.families.map((family) => family.source).sort() : [];
    if (JSON.stringify(roster) !== JSON.stringify([...expected].sort())) problems.push(`${shard.shardId} printed ${JSON.stringify(roster)} instead of the five families`);
    const decoded = adapter.decode(shard, input, texts.get(shard.shardId), context);
    if (ok(decoded)) answers.set(shard.shardId, decoded.value.payload);
  }
  if (shardsSeen === 0) problems.push("the plan carries no shard");
  // The explicit TASK-ONLY mode is a DIFFERENT artifact (and carries no facts at all).
  const taskOnly = generate(workspace, { facts: false });
  if (!ok(taskOnly)) problems.push(`the task-only mode refused: ${taskOnly.stage}: ${taskOnly.code}`);
  else {
    if (taskOnly.facts !== null) problems.push("the task-only mode still collected facts");
    if ("facts" in taskOnly.snapshot) problems.push("the task-only artifact carries a facts key");
    if (taskOnly.snapshot.manifestHash === generated.snapshot.manifestHash) problems.push("the task-only and factful artifacts share one address");
  }
  if (problems.length > 0) return fail(ARM, "COVERAGE-MISMATCH", problems.join("; "));
  return pass(ARM, `all five families (${expected.join(", ")}) plus ${generated.snapshot.tasks.length} task(s) froze into ${generated.snapshot.snapshotId.slice(0, 20)}…; the goal family re-derives over ${goals.pages.length} pages; ${shardsSeen} captured request(s) print the roster; task-only is a different address`);
}

// ══ run ═══════════════════════════════════════════════════════════════════════════════════════
try {
  await armCodecGrounded();
  await armRejectedRaw();
  await armDomainValidate();
  await armFactfulCoverage();
} catch (error) {
  const message = error && error.stack ? error.stack : String(error);
  record("CHECKER", "fail", `UNCAUGHT: ${message}`, { code: "UNCAUGHT" });
}
finish();

function finish() {
  const failed = arms.filter((arm) => arm.state === "fail");
  const unmeasured = arms.filter((arm) => arm.state === "not-evaluated");
  // ── AN INJECTED CONTROL MUST TURN ITS OWN ARM RED ────────────────────────────────────────
  // 「A criterion that cannot fail is not a measurement」: with a defect injected, a GREEN run is
  // the failure (硬规则 4).
  const CONTROL_ARM = {
    "false-edge-acceptance": "CODEC-GROUNDED",
    "rejected-raw-loss": "REJECTED-RAW",
    "claims-fallback-validation": "DOMAIN-VALIDATE",
    "fact-family-omission": "FACTFUL-COVERAGE",
  };
  let controlProblem = null;
  if (INJECTED !== null) {
    const arm = CONTROL_ARM[INJECTED];
    const target = arms.find((entry) => entry.arm === arm);
    if (target === undefined || target.state !== "fail") {
      controlProblem = `the injected control ${INJECTED} did NOT turn ${arm} red — the arm cannot detect this defect`;
      record("CONTROL", "fail", controlProblem, { code: "CONTROL-NOT-DETECTED", injected: INJECTED, target: arm });
    } else {
      record("CONTROL", "pass", `the injected control ${INJECTED} turned ${arm} red as required`, { injected: INJECTED, target: arm });
    }
  }
  if (WANT_JSON) {
    process.stdout.write(`${JSON.stringify({ schema: "quay-domain-history-offline-readiness/v1", injected: INJECTED, arms, passed: arms.filter((arm) => arm.state === "pass").length, failed: failed.length, notEvaluated: unmeasured.length }, null, 2)}\n`);
  } else {
    for (const arm of arms) {
      process.stdout.write(`[${arm.state === "pass" ? "pass" : arm.state === "fail" ? "FAIL" : "not-evaluated"}] ${arm.arm.padEnd(18)} ${arm.detail}\n`);
    }
    process.stdout.write(`\n${arms.filter((arm) => arm.state === "pass").length} passed, ${failed.length} failed, ${unmeasured.length} not-evaluated\n`);
  }
  const exit = failed.length > 0 ? 1 : unmeasured.length > 0 ? 3 : 0;
  process.exit(exit);
}
