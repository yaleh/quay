#!/usr/bin/env node
// scripts/analysis/domain-history-task-analysis.mjs — AC-1104's criterion
// (GOAL-932 / AC-1104; task gap-domain-history-task-theme-synthesis).
//
// ── WHAT THIS ANSWERS, AND HOW ──────────────────────────────────────────────────────────────────
// 「Quay 自己能对冻结的 task 语料做 task-only 的领域抽取与主题综合吗 —— 结构在具名字段里、证据可核、
// 录制回复逐字节重放、零模型调用，而且它确实【适配】了 THSR 的纯领域逻辑却没有复制其文本、没有
// 依赖其运行环境？」
//
// Every arm IMPORTs the shipping modules and RUNS them. ⛔ Nothing is asserted from prose, a source
// token grep or a declared marker:
//
//   IMPORT            the destination modules import (a deleted/renamed implementation is a NAMED fail);
//   PROVENANCE        docs/analysis/domain-history-thsr-provenance.json is COMPLETE: a licence
//                     determination with a stated consequence, one mapping per adapted behaviour, and
//                     every mapped destination symbol actually exists on the shipping module;
//   SOURCE-LEDGER     every recorded source hash RE-DERIVES from the referenced file. ⛔ not-evaluated
//                     (exit 3), never a pass, when the source tree is not on this host;
//   VERBATIM-FREE     no source line of >= 40 non-whitespace characters appears in the destination
//                     files — the licence determination is INCOMPATIBLE-for-verbatim, so a copied line
//                     would be both a licence problem and a ledger lie (same not-evaluated rule);
//   REPLAY            an ISOLATED workspace is frozen through the real authority-aware snapshot, the
//                     Q2 plan is bound, the analyzer is prepared through `prepareReportRun` with an
//                     ACCEPTED HANDOFF and executed by `executeReportRun` with the recorded replies —
//                     the SAME runtime the claims analyzer uses. The artifact is read back FROM DISK;
//   SEMANTICS         the frozen fixture's EXPECTED readings are compared structurally against the
//                     produced document: taskSemantics, 16 many-label themes (member label sets
//                     preserved), cross-unit relations with two evidence refs, developments, open
//                     items, and the mechanical comparison (the frozen row wins a disagreement);
//   CITATION          every evidence span re-derives: sha256(excerpt) === excerptHash === rawHash, the
//                     locator is in THIS report's scope, and the cited bytes are the FROZEN slice of
//                     that task's section (⛔ a paraphrase cannot pass);
//   ADVERSARIAL       twenty forgeries of a recorded reply (malformed / truncated / wrong shard /
//                     corpus drift / unknown task / missing / unresolvable / cross-scope / unsafe
//                     locator / excerpt mismatch / claims encoding / omitted relation / single-evidence
//                     cross-unit relation / fabricated coverage / unlabelled member / basis mismatch /
//                     duplicate theme / unknown endpoint / self relation / empty synthesis) each produce
//                     their OWN named code — and an end-to-end run over a bad reply FAILS with no
//                     artifact published;
//   TASK-ONLY         the scope declaration says task-only, the report's coverage labels the five
//                     uncollected families `unimported` (⛔ never `evaluated-zero`), and the SHIPPING
//                     capability document is unchanged (it still advertises the domain generator as
//                     unsupported / absence of a shipped adapter is not a capability leak);
//   NO-CLOUDPIT       no destination file names the source tree, its packages or its inference gateway,
//                     and no destination module imports anything outside Quay's own tree;
//   CONTROL-*         three forgeries of the PERSISTED readings (a citation, a semantic field, a
//                     provenance mapping) are each rejected by a NAMED result, with the untampered
//                     reading kept as the negative control.
//
// ── EXIT CODES ─────────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED.   2 = usage error.
//   3 = NOT-EVALUATED — an input this criterion needs is absent (the source tree for the licence
//       arms, or no writable temp root). Nonzero on purpose: 「读不到输入」 must never aggregate to
//       green (硬规则 3b).
//
// ── SELF-CHECK ─────────────────────────────────────────────────────────────────────────────────
// `--inject-control-failure <arm>` DISABLES one control's forgery (citation | semantic-field |
// provenance). The criterion must then turn RED: a criterion that cannot fail is not a measurement.
//
// ── WHAT IT REFUSES TO DO ──────────────────────────────────────────────────────────────────────
//  · ⛔ It never makes a model call: the shards are answered from the fixture's recorded bytes and a
//       replay is counted as a replay (`invocations: 0`).
//  · ⛔ It never writes inside the repository: every artifact lives in a `mkdtemp` workspace.
//  · ⛔ It never reads the destination modules' SOURCE TEXT to decide behaviour — the only source-text
//       use is the licence arm's verbatim check, which is ABOUT the text, not about behaviour.
//  · ⛔ It never runs a build and never imports the source project.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const FIXTURE_PATH = path.join(ROOT, "plugin", "test", "fixtures", "domain-history-task-replay.json");
const PROVENANCE_PATH = path.join(ROOT, "docs", "analysis", "domain-history-thsr-provenance.json");
const SOURCE_ROOT = "/home/yale/work/claudecodeui";

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const INJECTED = (() => {
  const at = ARGS.indexOf("--inject-control-failure");
  return at === -1 ? null : String(ARGS[at + 1] ?? "");
})();
if (!ARGS.includes("--check")) {
  console.error("usage: node scripts/analysis/domain-history-task-analysis.mjs --check [--json] [--inject-control-failure <citation|semantic-field|provenance>]");
  process.exit(2);
}
for (const [i, arg] of ARGS.entries()) {
  if (arg === "--check" || arg === "--json") continue;
  if (arg === "--inject-control-failure") continue;
  if (ARGS[i - 1] === "--inject-control-failure") continue;
  console.error(`unknown argument ${JSON.stringify(arg)}`);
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
  const dir = fs.mkdtempSync(path.join(base, `quay-q4-${tag}-`));
  created.push(dir);
  return dir;
}
function cleanup() {
  for (const dir of created.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort
    }
  }
}
process.on("exit", cleanup);

const mod = (rel) => pathToFileURL(path.join(ROOT, rel)).href;
const sha256 = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");

// ── IMPORT ───────────────────────────────────────────────────────────────────────────────────
let C = null;
let SNAP = null;
let TP = null;
let TC = null;
let TA = null;
let A = null;
let SVC = null;
let RRS = null;
let CAP = null;
let MAP = null;
try {
  C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
  SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
  TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
  TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
  TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
  A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
  SVC = await import(mod("packages/quay/src/report/report-service.ts"));
  RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
  CAP = await import(mod("packages/quay/src/semantic/domain-history/capabilities.ts"));
  MAP = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
  pass("IMPORT", "contract, snapshot, task-prompts, task-codec, task-analyzer, analyzer, report-service, report-run-store, capabilities and the run manifest all import");
} catch (error) {
  fail("IMPORT", "IMPORT-FAILED", (error && error.stack ? error.stack : String(error)).split("\n").slice(0, 4).join(" | "));
}
if (arms.some((arm) => arm.state === "fail")) {
  output();
}

// ── the fixture ─────────────────────────────────────────────────────────────────────────────
let fixture = null;
try {
  fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
} catch (error) {
  fail("FIXTURE", "FIXTURE-UNREADABLE", `${FIXTURE_PATH}: ${error.message}`);
  output();
}

// ── workspace + freeze (the SAME calls a real run makes) ────────────────────────────────────
function fixtureTasks() {
  return fixture.corpus.tasks.map((task) => ({
    id: task.id,
    title: task.title,
    status: task.status,
    labels: task.labels,
    depends_on: task.dependsOn,
    goal_ac: task.goalAc,
    body: task.body,
  }));
}

function makeWorkspace(tag) {
  const root = makeTempDir(tag);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${path.join(ROOT, "packages", "quay-native")}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  return { root, tasks: fixtureTasks(), tag };
}

/** Freeze the fixture corpus through the REAL authority-aware snapshot and BIND the Q2 plan, which
 *  is what an approved handoff is. */
function freezeBoundQ2(workspace) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: workspace.root,
    provider: "native",
    tasks: workspace.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: () => new Date("2026-12-30T00:00:00.000Z"),
  });
  if (!ok(frozen)) throw new Error(`the Q2 freeze refused: ${JSON.stringify(frozen)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now: () => new Date("2026-12-30T00:00:00.000Z") });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  if (!ok(bound)) throw new Error(`the Q2 plan did not bind: ${JSON.stringify(bound)}`);
  return bound.snapshot;
}

function analyzerFor(snapshot, responses) {
  const built = TA.createTaskDomainAnalyzer({ snapshot, responses, recordedAt: fixture.recordedAt });
  if (!ok(built)) throw new Error(`the task analyzer refused to construct: ${JSON.stringify(built)}`);
  return built.value;
}

function registryWith(adapter) {
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(registry, adapter);
  if (!ok(registered)) throw new Error(`the adapter did not register: ${JSON.stringify(registered)}`);
  return registry;
}

function rawReplies() {
  const replies = new Map();
  for (const unit of fixture.replies.units) replies.set(unit.shardId, unit.raw);
  replies.set(fixture.replies.synthesis.shardId, fixture.replies.synthesis.raw);
  return replies;
}

function responsesKeyedTo(inputHash, replies = rawReplies()) {
  const responses = {};
  for (const [shardId, raw] of replies) responses[TA.taskDomainReplayKey(inputHash, shardId)] = raw;
  return responses;
}

// ── PROVENANCE (the ledger is complete and its symbols exist) ───────────────────────────────
{
  const ledger = (() => {
    try {
      return JSON.parse(fs.readFileSync(PROVENANCE_PATH, "utf8"));
    } catch (error) {
      return { error: error.message };
    }
  })();
  const problems = [];
  if (ledger.error) {
    fail("PROVENANCE", "LEDGER-UNREADABLE", `${PROVENANCE_PATH}: ${ledger.error}`);
  } else {
    const determination = ledger.licenseDetermination ?? {};
    if (typeof determination.state !== "string" || determination.state === "") problems.push("licenseDetermination.state is missing");
    if (determination.notGuessedFromOwnership !== true) problems.push("licenseDetermination.notGuessedFromOwnership must be stated as true (ownership is not a licence grant)");
    if (determination.verbatimPolicy?.reusedText !== "none") problems.push(`verbatimPolicy.reusedText is ${JSON.stringify(determination.verbatimPolicy?.reusedText)} — an incompatible licence requires \"none\"`);
    if (typeof determination.consequence !== "string" || determination.consequence.length < 40) problems.push("licenseDetermination.consequence is missing or too short to say what was done instead");
    if (!Array.isArray(ledger.source?.files) || ledger.source.files.length === 0) problems.push("source.files is empty — a ledger with no source hash binds nothing");
    const symbols = Array.isArray(ledger.symbols) ? ledger.symbols : [];
    if (symbols.length < 8) problems.push(`symbols carries ${symbols.length} mapping(s) — a complete ledger names every adapted behaviour (>= 8)`);
    // Every mapped destination symbol must EXIST on the shipping module (⛔ not a prose claim).
    const moduleByFile = new Map([
      ["packages/quay/src/semantic/domain-history/task-prompts.ts", TP],
      ["packages/quay/src/semantic/domain-history/task-codec.ts", TC],
      ["packages/quay/src/semantic/domain-history/task-analyzer.ts", TA],
    ]);
    let controlTampered = 0;
    const mappings = INJECTED === "provenance" ? symbols.slice(1) : symbols;
    if (INJECTED === "provenance") controlTampered = 1;
    const injectedMissing = INJECTED === "provenance" && symbols.length > 0 ? `${symbols[0].destinationFile}#${symbols[0].destinationSymbol}` : null;
    for (const [index, mapping] of mappings.entries()) {
      const module = moduleByFile.get(mapping.destinationFile);
      if (!module) {
        problems.push(`symbols[${index}] names an unregistered destination file ${JSON.stringify(mapping.destinationFile)}`);
        continue;
      }
      if (typeof mapping.destinationSymbol !== "string" || mapping.destinationSymbol === "") {
        problems.push(`symbols[${index}] carries no destinationSymbol`);
      } else if (!(mapping.destinationSymbol in module)) {
        // a comma-separated source-symbol list is allowed; the destination symbol is the first name
        const primaries = mapping.destinationSymbol.split(",").map((entry) => entry.trim()).filter(Boolean);
        const found = primaries.some((name) => name in module);
        if (!found) problems.push(`symbols[${index}]: ${mapping.destinationFile} exports no ${JSON.stringify(mapping.destinationSymbol)} — the ledger claims an adaptation that does not ship`);
      }
      if (mapping.disposition !== "adapted") problems.push(`symbols[${index}].disposition is ${JSON.stringify(mapping.disposition)} — every mapped behaviour is adapted, ⛔ never \"reused\" (the licence forbids verbatim reuse)`);
      if (mapping.expression !== "re-implemented") problems.push(`symbols[${index}].expression is ${JSON.stringify(mapping.expression)} — an incompatible licence requires a re-implementation`);
      if (typeof mapping.behaviourAdapted !== "string" || mapping.behaviourAdapted.length < 20) problems.push(`symbols[${index}] does not say which behaviour was adapted`);
    }
    if (injectedMissing !== null) problems.push(`CONTROL-INJECTED: the ledger is missing ${injectedMissing} and this arm must therefore fail (a ledger check that cannot fail is not a measurement)`);
    if (problems.length === 0) {
      pass("PROVENANCE", `licence ${determination.state} (${ledger.source.license} -> ${ledger.destination.license}), ${symbols.length} adapted symbol mapping(s), ${ledger.notAdopted?.length ?? 0} not-adopted entr(ies); every mapped destination symbol exists on its shipping module${controlTampered ? " [control injected]" : ""}`);
    } else {
      fail("PROVENANCE", "LEDGER-INCOMPLETE", problems.slice(0, 5).join("; "), { problems });
    }
  }
}

// ── SOURCE-LEDGER + VERBATIM-FREE (needs the source tree; ⛔ not-evaluated, never pass) ─────
const destinationFiles = [
  "packages/quay/src/semantic/domain-history/task-prompts.ts",
  "packages/quay/src/semantic/domain-history/task-codec.ts",
  "packages/quay/src/semantic/domain-history/task-analyzer.ts",
];
const sourceTreePresent = fs.existsSync(SOURCE_ROOT) && fs.statSync(SOURCE_ROOT).isDirectory();
if (!sourceTreePresent) {
  notEvaluated("SOURCE-LEDGER", "SOURCE-TREE-ABSENT", `${SOURCE_ROOT} is not on this host, so the recorded source hashes cannot re-derive — this is NOT a pass`);
  notEvaluated("VERBATIM-FREE", "SOURCE-TREE-ABSENT", `${SOURCE_ROOT} is not on this host, so no source line can be compared — this is NOT a pass`);
} else {
  const ledger = JSON.parse(fs.readFileSync(PROVENANCE_PATH, "utf8"));
  const problems = [];
  let checked = 0;
  for (const file of ledger.source?.files ?? []) {
    const absolute = path.join(SOURCE_ROOT, file.path);
    if (!fs.existsSync(absolute)) {
      problems.push(`${file.path} is recorded but absent from the source tree`);
      continue;
    }
    const digest = sha256(fs.readFileSync(absolute, "utf8"));
    checked += 1;
    if (digest !== file.sha256) problems.push(`${file.path} hashes to ${digest.slice(0, 12)}…, the ledger records ${String(file.sha256).slice(0, 12)}… — the recorded evidence is stale`);
  }
  if (problems.length === 0) pass("SOURCE-LEDGER", `${checked} source file(s) re-hash to the recorded sha256; the source checkout observes ${ledger.source.revisionObserved ?? "(no revision recorded)"}`);
  else fail("SOURCE-LEDGER", "SOURCE-HASH-MISMATCH", problems.slice(0, 4).join("; "), { problems });

  // VERBATIM-FREE: a line of the source must not appear verbatim in the destination.
  const destinationText = destinationFiles.map((file) => fs.readFileSync(path.join(ROOT, file), "utf8"));
  const destinationLines = new Set();
  for (const text of destinationText) for (const line of text.split("\n")) destinationLines.add(line.trim());
  const copied = [];
  const longEnough = (line) => line.replace(/\s/g, "").length >= 40 && /[A-Za-z]/.test(line);
  for (const file of ledger.source?.files ?? []) {
    const absolute = path.join(SOURCE_ROOT, file.path);
    if (!fs.existsSync(absolute)) continue;
    for (const line of fs.readFileSync(absolute, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!longEnough(trimmed)) continue;
      if (destinationLines.has(trimmed)) copied.push(`${file.path}: ${trimmed.slice(0, 80)}`);
    }
  }
  if (copied.length === 0) {
    pass("VERBATIM-FREE", `no line of >= 40 non-whitespace characters from the ${(ledger.source?.files ?? []).length} recorded source files appears in the ${destinationFiles.length} destination files (licence: ${ledger.source.license} vs ${ledger.destination.license} — verbatim reuse refused)`);
  } else {
    fail("VERBATIM-FREE", "VERBATIM-SOURCE-COPIED", `${copied.length} source line(s) appear verbatim in the destination: ${copied.slice(0, 3).join(" | ")}`, { copied });
  }
}

// ── REPLAY (the real runtime) ──────────────────────────────────────────────────────────────
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(
  mod("packages/quay/src/semantic/section-contract.ts")
);
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const namespaceFor = (root) => ({
  servedModel: "unassigned",
  promptSchema: EXTRACTION_PROMPT_SCHEMA,
  extractionContract: EXTRACTION_CONTRACT_VERSION,
  canonicalizationVersion: CANONICALIZATION_VERSION,
  scope: workspaceScopeFor(root),
});

let produced = null;
{
  const problems = [];
  let detail = null;
  try {
    const ws = makeWorkspace("replay");
    const snapshot = freezeBoundQ2(ws);
    const adapter = analyzerFor(snapshot, {});
    const frozenSource = SVC.domainSnapshotFrozenSource(snapshot);
    const frozen = adapter.buildFrozenInput(frozenSource);
    if (!ok(frozen)) throw new Error(`the approved input did not freeze: ${JSON.stringify(frozen)}`);
    const plan = adapter.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 });
    if (!ok(plan)) throw new Error(`the accepted plan did not build: ${JSON.stringify(plan)}`);
    const registry = registryWith(analyzerFor(snapshot, responsesKeyedTo(frozen.value.inputHash)));
    const prepared = SVC.prepareReportRun({
      root: ws.root,
      tasks: ws.tasks,
      provider: "native",
      namespace: namespaceFor(ws.root),
      analyzerKind: "domain-history",
      analyzerAdapters: registry,
      domainHandoff: {
        snapshot,
        plan: plan.value,
        reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
        protection: SVC.domainSnapshotProtection(snapshot),
      },
    });
    const result = await SVC.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registry });
    if (result.run.phase !== "succeeded") throw new Error(`the run ended ${result.run.phase}: ${result.error}`);
    const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
    if (artifact.state !== "ok") throw new Error(`the persisted artifact reads ${artifact.state}: ${JSON.stringify(artifact.issues ?? []).slice(0, 300)}`);
    const manifest = MAP.readRun(ws.root, prepared.runId).run;
    const document = artifact.document;
    // ── the readings that must agree ────────────────────────────────────────────────────────
    if (manifest.analyzer?.transport?.mode !== "replay") problems.push(`the manifest names transport ${JSON.stringify(manifest.analyzer?.transport?.mode)}, not replay`);
    if (manifest.progress?.modelCalls !== 0) problems.push(`the run counted ${JSON.stringify(manifest.progress?.modelCalls)} model call(s) — a replay must be zero`);
    if (manifest.usage?.actual !== null) problems.push(`the run reports actual usage ${JSON.stringify(manifest.usage?.actual)} for a replay`);
    if (document.analysis?.modelCalls !== 0 || document.analysis?.synthesis !== "none") problems.push(`the document declares synthesis=${JSON.stringify(document.analysis?.synthesis)} modelCalls=${JSON.stringify(document.analysis?.modelCalls)}`);
    if (manifest.analyzer?.accepted?.source !== "domain-snapshot") problems.push(`the accepted source reads ${JSON.stringify(manifest.analyzer?.accepted?.source)}, not the approved artifact`);
    if (manifest.analyzer?.accepted?.manifestHash !== snapshot.manifestHash) problems.push("the accepted manifest hash is not the approved artifact's");
    if (manifest.snapshotId !== snapshot.snapshotId) problems.push("the run names another snapshot than the approved one");
    if (document.identity?.runId !== prepared.runId) problems.push("the document's identity does not name this run");
    if (C.validateDomainReport(document).ok !== true) problems.push("the contract refused the persisted document");
    const spans = document.taskSemantics.items.reduce((count, task) => count + (Array.isArray(task.evidence) ? task.evidence.reduce((inner, ref) => inner + ref.spans.length, 0) : 0), 0);
    if (!(spans > 0)) problems.push("the document cites no frozen span at all");
    detail = {
      runId: prepared.runId,
      artifactState: artifact.state,
      shards: manifest.analyzer?.shards,
      spans,
      reportId: document.identity?.reportId,
      reportHash: document.identity?.reportHash,
      workspaceScope: document.identity?.workspaceScope,
    };
    produced = { workspace: ws, snapshot, document, manifest, responses: rawReplies(), inputHash: frozen.value.inputHash, plan: plan.value, adapter };
  } catch (error) {
    problems.push(error && error.message ? error.message : String(error));
  }
  if (problems.length === 0) {
    pass("REPLAY", `prepared from the APPROVED handoff and executed by the shared runtime: phase=succeeded, shards ${JSON.stringify(detail.shards)}, zero model calls, artifact read back from disk in state ${detail.artifactState}, ${detail.spans} frozen span(s) cited, reportId ${detail.reportId}`, detail);
  } else {
    fail("REPLAY", "REPLAY-FAILED", problems.slice(0, 4).join("; "), { problems });
  }
}

// ── SEMANTICS (expected vs actual) ─────────────────────────────────────────────────────────
if (produced === null) {
  fail("SEMANTICS", "SEMANTICS-NOT-EVALUATED", "no document was produced, so no expected reading can be compared (⛔ not a pass)");
} else {
  const document = produced.document;
  const expected = fixture.expected;
  const problems = [];
  const notes = [];

  // taskSemantics
  const taskIds = document.taskSemantics.items.map((item) => item.taskId);
  if (JSON.stringify(taskIds) !== JSON.stringify(expected.taskSemantics.taskIds)) problems.push(`taskSemantics ids ${JSON.stringify(taskIds)} != expected ${JSON.stringify(expected.taskSemantics.taskIds)}`);
  if (document.taskSemantics.state !== expected.taskSemantics.state) problems.push(`taskSemantics state ${JSON.stringify(document.taskSemantics.state)}`);
  for (const item of document.taskSemantics.items) {
    if (item.status.authority === undefined) problems.push(`taskSemantics ${item.taskId} carries no status authority`);
  }
  notes.push(`${taskIds.length} taskSemantics`);

  // themes: 16, many-label members preserved, ids re-derive from the expected keys
  if (document.themes.items.length !== expected.themes.count) problems.push(`themes ${document.themes.items.length} != expected ${expected.themes.count}`);
  for (const theme of expected.themes.items) {
    const id = `theme:${sha256(theme.key).slice(0, 16)}`;
    const actual = document.themes.items.find((candidate) => candidate.themeId === id);
    if (!actual) {
      problems.push(`theme ${theme.key} (${id}) is absent from the document`);
      continue;
    }
    if (JSON.stringify(actual.labels) !== JSON.stringify(theme.labels)) problems.push(`theme ${theme.key} labels ${JSON.stringify(actual.labels)} != ${JSON.stringify(theme.labels)}`);
    // ⛔ A member's labels are compared in the FROZEN ROW's order: the contract promises source
    // order, and the reply only SELECTS a subset (task gap-domain-history-counts-drop-refs). The
    // fixture's `expected` was re-anchored to the same rule — its orders had recorded the reply's.
    const members = actual.members.map((member) => ({ taskId: member.subject.subjectId, labels: member.labels }));
    if (JSON.stringify(members) !== JSON.stringify(theme.members)) problems.push(`theme ${theme.key} members ${JSON.stringify(members)} != ${JSON.stringify(theme.members)}`);
    if (!(Array.isArray(actual.evidence) && actual.evidence.length >= 1)) problems.push(`theme ${theme.key} cites no evidence`);
  }
  const manyLabel = document.themes.items.filter((theme) => theme.members.some((member) => member.labels.length > 1)).length;
  const expectedManyLabel = expected.themes.items.filter((theme) => theme.members.some((member) => member.labels.length > 1)).length;
  if (manyLabel !== expectedManyLabel) problems.push(`${manyLabel} theme(s) carry a many-label member, the recording carries ${expectedManyLabel} — a flattened member is a LOSSY reading`);
  if (expectedManyLabel !== expected.themes.count) problems.push(`the recording itself only carries ${expectedManyLabel}/${expected.themes.count} themes with a many-label member — this fixture cannot demonstrate the property`);
  notes.push(`${document.themes.items.length} themes, ${manyLabel} with many-label members`);

  // relations: original kind/direction preserved, cross-unit ones carry >= 2 evidence refs
  if (document.relations.items.length !== expected.relations.items.length) problems.push(`relations ${document.relations.items.length} != expected ${expected.relations.items.length}`);
  for (const relation of expected.relations.items) {
    const actual = document.relations.items.find(
      (candidate) =>
        candidate.kind === relation.kind &&
        candidate.direction === relation.direction &&
        candidate.from.subjectId === relation.from &&
        candidate.to.subjectId === relation.to,
    );
    if (!actual) {
      problems.push(`relation ${relation.kind} ${relation.from}->${relation.to} (${relation.direction}) is absent — the original kind and direction must be preserved`);
      continue;
    }
    if (actual.evidence.length < relation.evidenceCount) problems.push(`relation ${relation.kind} ${relation.from}->${relation.to} carries ${actual.evidence.length} evidence ref(s), expected at least ${relation.evidenceCount}`);
    if (typeof actual.note !== "string" || actual.note === "") problems.push(`relation ${relation.kind} ${relation.from}->${relation.to} states nothing in \`note\``);
  }
  for (const cross of expected.relations.crossUnit) {
    const actual = document.relations.items.find((candidate) => candidate.from.subjectId === cross.from && candidate.to.subjectId === cross.to);
    if (!actual) problems.push(`cross-unit relation ${cross.from}->${cross.to} is absent`);
    else if (actual.evidence.length < 2) problems.push(`cross-unit relation ${cross.from}->${cross.to} carries ${actual.evidence.length} evidence ref(s); a relation that spans two units needs two`);
  }
  notes.push(`${document.relations.items.length} relations (${expected.relations.crossUnit.length} cross-unit)`);

  // developments + open items
  if (document.developments.items.length !== expected.developments.count) problems.push(`developments ${document.developments.items.length} != expected ${expected.developments.count}`);
  for (const development of document.developments.items) {
    if (typeof development.explanation !== "string" || development.explanation === "") problems.push(`development ${development.developmentId} carries no explanation`);
    if (development.change !== "added") problems.push(`development ${development.developmentId} derived change ${JSON.stringify(development.change)} from from/to`);
  }
  const mechanicalOpenItems = document.openItems.items.filter((item) => item.provenance.evidenceType === "mechanical");
  const proposedOpenItems = document.openItems.items.filter((item) => item.provenance.evidenceType === "proposed");
  const mechanicalIds = mechanicalOpenItems.map((item) => item.subject.subjectId).sort();
  const expectedMechanicalIds = expected.openItems.mechanical.map((entry) => entry.taskId).sort();
  if (JSON.stringify(mechanicalIds) !== JSON.stringify(expectedMechanicalIds)) problems.push(`mechanical open items ${JSON.stringify(mechanicalIds)} != expected ${JSON.stringify(expectedMechanicalIds)}`);
  const expectedProposed = expected.openItems.proposed.reduce((sum, entry) => sum + entry.count, 0);
  if (proposedOpenItems.length !== expectedProposed) problems.push(`proposed open items ${proposedOpenItems.length} != expected ${expectedProposed}`);
  for (const item of proposedOpenItems) if (typeof item.question !== "string" || item.question === "") problems.push(`proposed open item ${item.openItemId} states no question`);
  notes.push(`${document.developments.items.length} developments, ${mechanicalOpenItems.length} mechanical + ${proposedOpenItems.length} proposed open items`);

  // the comparison is three-valued and the frozen row WINS a disagreement
  if (document.comparison === null) problems.push("the document carries no mechanical comparison");
  else {
    if (document.comparison.state !== expected.comparison.state) problems.push(`comparison state ${JSON.stringify(document.comparison.state)} != expected ${JSON.stringify(expected.comparison.state)}`);
    const disagreeing = document.comparison.fields.filter((field) => field.state === "disagree").map((field) => field.field).sort();
    const expectedDisagreeing = expected.comparison.disagreeing.map((taskId) => `status:${taskId}`).sort();
    if (JSON.stringify(disagreeing) !== JSON.stringify(expectedDisagreeing)) problems.push(`disagreeing fields ${JSON.stringify(disagreeing)} != expected ${JSON.stringify(expectedDisagreeing)}`);
    for (const taskId of expected.comparison.disagreeing) {
      const field = document.comparison.fields.find((candidate) => candidate.field === `status:${taskId}`);
      if (field && field.left.value === field.right.value) problems.push(`the disagreement on ${taskId} has identical sides — the frozen row must keep its own value`);
      const task = document.taskSemantics.items.find((candidate) => candidate.taskId === taskId);
      if (field && task && field.left.value !== task.status.value) problems.push(`the comparison's frozen side for ${taskId} (${JSON.stringify(field.left.value)}) is not the taskSemantics status (${JSON.stringify(task.status.value)})`);
    }
  }
  notes.push(`comparison ${document.comparison === null ? "absent" : document.comparison.state} (${expected.comparison.disagreeing.length} field(s) disagree)`);

  // no claims encoding anywhere in the document
  if ("claims" in document) problems.push("the document carries a claims field — domain structure must be first-class");
  const claimsEncoded = JSON.stringify(document).includes('"claims"');
  if (claimsEncoded) problems.push("the document's bytes contain a claims array — domain structure was encoded as claim strings");

  if (problems.length === 0) pass("SEMANTICS", `${notes.join("; ")}; every payload lives in a named field (⛔ no claims string anywhere)`);
  else fail("SEMANTICS", "SEMANTIC-MISMATCH", problems.slice(0, 5).join("; "), { problems });
}

// ── CITATION (every span re-derives against the FROZEN body) ───────────────────────────────
if (produced === null) {
  fail("CITATION", "CITATION-NOT-EVALUATED", "no document was produced, so no citation can be checked (⛔ not a pass)");
} else {
  const document = produced.document;
  const scope = document.identity.workspaceScope;
  const byId = new Map(produced.snapshot.tasks.map((task) => [task.taskId, task]));
  const problems = [];
  let checked = 0;
  let tamperedRejected = null;
  const collections = ["taskSemantics", "themes", "relations", "developments", "openItems"];
  for (const name of collections) {
    for (const item of document[name].items) {
      for (const ref of item.evidence ?? []) {
        checked += 1;
        if (ref.locator.workspaceScope !== scope) problems.push(`${name} cites scope ${JSON.stringify(ref.locator.workspaceScope)} but the report's is ${JSON.stringify(scope)}`);
        const task = byId.get(ref.locator.ref);
        if (!task) {
          problems.push(`${name} cites task ${JSON.stringify(ref.locator.ref)} which the frozen corpus does not carry`);
          continue;
        }
        const section = task.sections.find(
          (candidate) => candidate.heading === ref.locator.selector || candidate.canonicalHeading === ref.locator.selector,
        );
        if (!section) {
          problems.push(`${name} cites ${ref.locator.ref}#${JSON.stringify(ref.locator.selector)} — no frozen section with that heading (canonical or as written)`);
          continue;
        }
        // A section carries TWO frozen slices (its heading and its content) and the snapshot's own
        // projection cites whichever it read. Each cited span must be one of them, byte for byte.
        const frozenSpans = [section.headingSpan, section.contentSpan].filter((span) => span !== null && span !== undefined);
        for (const span of ref.spans) {
          if (span.excerptHash !== sha256(span.excerpt)) problems.push(`${name} span excerptHash does not hash its excerpt`);
          if (span.rawHash !== span.excerptHash) problems.push(`${name} span rawHash != excerptHash`);
          const matched = frozenSpans.find((candidate) => candidate.excerptHash === span.rawHash && candidate.excerpt === span.excerpt);
          if (!matched) {
            problems.push(
              `${name} cites ${ref.locator.ref}#${ref.locator.selector} with a span that is not a FROZEN slice (${String(span.rawHash).slice(0, 12)}… vs ${frozenSpans.map((candidate) => candidate.excerptHash.slice(0, 12) + "…").join("/")})`,
            );
          }
        }
      }
    }
  }
  // CONTROL: an independently tampered copy of ONE span must be rejected by the same judge.
  if (INJECTED !== "citation") {
    const target = document.themes.items[0];
    const copy = JSON.parse(JSON.stringify(target));
    copy.evidence[0].spans[0].excerpt = `${copy.evidence[0].spans[0].excerpt} (paraphrased)`;
    const span = copy.evidence[0].spans[0];
    const frozenSection = byId
      .get(copy.evidence[0].locator.ref)
      ?.sections.find((candidate) => candidate.heading === copy.evidence[0].locator.selector || candidate.canonicalHeading === copy.evidence[0].locator.selector);
    const frozenSlices = frozenSection ? [frozenSection.headingSpan, frozenSection.contentSpan].filter((candidate) => candidate !== null && candidate !== undefined) : [];
    const rejected = span.excerptHash !== sha256(span.excerpt) || !frozenSlices.some((candidate) => candidate.excerptHash === span.rawHash && candidate.excerpt === span.excerpt);
    tamperedRejected = rejected ? "the tampered span is rejected" : null;
    if (!rejected) problems.push("CONTROL: a tampered excerpt passed the citation judge");
  } else {
    problems.push("CONTROL-INJECTED: the citation forgery was skipped and this arm must therefore fail (a citation judge that cannot fail is not a measurement)");
  }
  if (problems.length === 0) pass("CITATION", `${checked} evidence reference(s) re-derive: excerptHash === sha256(excerpt) === rawHash === the frozen section's slice, every locator is in the report's own scope, and ${tamperedRejected ?? "(control injected)"}`);
  else fail("CITATION", "CITATION-MISMATCH", problems.slice(0, 5).join("; "), { problems });
}

// ── ADVERSARIAL (twenty forgeries, each with its OWN named code) ───────────────────────────
if (produced === null) {
  fail("ADVERSARIAL", "ADVERSARIAL-NOT-EVALUATED", "no produced plan/corpus exists, so no forged reply can be judged (⛔ not a pass)");
  fail("NO-PUBLISH-ON-BAD-ANSWER", "BAD-ANSWER-NOT-EVALUATED", "no produced plan/corpus exists (⛔ not a pass)");
} else {
  const cases = [];
  const rawFor = (shardId) => rawReplies().get(shardId);
  const units = TP.planTaskUnits(fixture.corpus.tasks.map((task) => task.id));
  const corpus = TP.buildTaskCorpus(produced.snapshot, { basis: "observed", precision: "second", at: produced.snapshot.frozenAt, interval: null });
  const firstUnit = produced.plan.shards.find((shard) => shard.kind === "map");
  const unitShard = { shardId: firstUnit.shardId, unit: units.find((unit) => unit.shardId === firstUnit.shardId) };

  const mutateUnit = (mutate) => {
    const payload = JSON.parse(rawFor(unitShard.shardId));
    mutate(payload);
    return JSON.stringify(payload);
  };
  const mutateSynthesis = (mutate) => {
    const payload = JSON.parse(rawFor("task:synthesis"));
    mutate(payload);
    return JSON.stringify(payload);
  };

  // ①–⑩: judged by `decodeUnitAnswer` on a mutated MAP reply
  const unitCases = [
    ["malformed JSON", "answer-malformed-json", "this is not json at all, it is prose about a reply"],
    ["truncated JSON", "answer-truncated", rawFor(unitShard?.shardId ?? "task:units:none").slice(0, Math.max(60, Math.floor(rawFor(unitShard?.shardId ?? "task:units:none").length / 2)))],
    ["wrong shard id", "answer-wrong-shard", (() => { const other = produced.plan.shards.filter((shard) => shard.kind === "map")[1]; if (!other) return null; const payload = JSON.parse(rawFor(other.shardId)); payload.shardId = unitShard.shardId; return JSON.stringify(payload); })()],
    ["corpus drift", "answer-corpus-drift", mutateUnit((payload) => { payload.corpusDigest = "0".repeat(64); })],
    ["unknown task", "answer-unknown-task", mutateUnit((payload) => { payload.tasks.push({ ...payload.tasks[0], taskId: "gap-domain-zzz" }); })],
    ["missing section", "answer-missing-ref", mutateUnit((payload) => { payload.tasks[0].development.evidence[0].section = "## Nonexistent Heading"; })],
    ["excerpt mismatch", "answer-excerpt-mismatch", mutateUnit((payload) => { payload.tasks[0].development.evidence[0].excerptHash = "f".repeat(64); })],
    ["cross-scope ref", "answer-cross-scope-ref", mutateUnit((payload) => { payload.tasks[0].development.evidence[0].workspaceScope = "ws:deadbeefdeadbeef"; })],
    ["unsafe locator", "answer-unsafe-locator", mutateUnit((payload) => { payload.tasks[0].development.evidence[0].taskId = "../../etc/passwd"; })],
    ["claims encoding", "answer-claims-encoding", mutateUnit((payload) => { payload.claims = ["the theme is obvious from the labels"]; })],
    ["incomplete unit", "answer-incomplete-unit", mutateUnit((payload) => { payload.tasks.pop(); })],
    ["unresolved ref", "answer-unresolved-ref", mutateUnit((payload) => { delete payload.tasks[0].development.evidence[0].excerptHash; })],
  ];
  for (const [label, expectedCode, text] of unitCases) {
    if (text === null || text === undefined) {
      cases.push({ label, expectedCode, actual: "adversarial-case-unavailable", detail: `${label}: the fixture does not carry the shard this forgery needs` });
      continue;
    }
    const decoded = TC.decodeUnitAnswer({ shardId: unitShard.shardId, unit: unitShard.unit, corpus, text });
    cases.push({ label, expectedCode, actual: ok(decoded) ? "accepted" : refusalCode(decoded), detail: ok(decoded) ? `${label}: the forged reply was ACCEPTED` : `${label}: ${refusalCode(decoded)}` });
  }

  // ⑪–⑳: judged by the synthesized decode/reduce
  const unitDecoded = units.map((unit) => {
    const decoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: rawFor(unit.shardId) });
    return ok(decoded) ? { unitId: decoded.value.unitId, taskIds: unit.taskIds, answer: decoded.value } : null;
  });
  const unitsUsable = unitDecoded.every((entry) => entry !== null);
  const synthesisCases = [
    ["omitted relation", "answer-omitted-relation", mutateSynthesis((payload) => { payload.relations.shift(); })],
    ["single-evidence cross-unit relation", "answer-multi-evidence-missing", mutateSynthesis((payload) => {
      const cross = payload.relations.find((relation) => relation.from === "gap-domain-d" && relation.to === "gap-domain-f");
      if (cross) cross.evidence = cross.evidence.slice(0, 1);
    })],
    ["fabricated coverage", "answer-fabricated-coverage", mutateSynthesis((payload) => { payload.coverage = { goal: { state: "evaluated-zero", recordCount: 0 } }; })],
    ["unlabelled member", "answer-unlabelled-member", mutateSynthesis((payload) => { payload.themes[0].members[0].labels = ["runtime"]; })],
    // ── A LABEL BASIS IS TWO FACT READINGS (task gap-domain-history-compact-theme-basis-idiom) ──
    // `report` is a REAL frozen label carried by ONE of this theme's four members, so the reading is
    // 「the label does not cover the cluster」 (`answer-basis-partial-label`), not 「no member carries
    // it」. `docs` is carried by NO member of this theme, which is the move-mismatch reading. ⛔ One
    // code for both would tell the model 「your label is invented」 when a legal spelling exists.
    ["theme basis partially covered", "answer-basis-partial-label", mutateSynthesis((payload) => { payload.themes[0].basis = { kind: "label", value: "report" }; })],
    ["theme basis names a label no member carries", "answer-theme-basis-mismatch", mutateSynthesis((payload) => { payload.themes[0].basis = { kind: "label", value: "docs" }; })],
    ["theme basis is not a label at all", "answer-basis-not-a-label", mutateSynthesis((payload) => { payload.themes[0].basis = { kind: "label", value: ["gap", "report"] }; })],
    // ── Q8 (task gap-domain-history-q8-offline-readiness): a MALFORMED edge spelling is a PARSE
    //    reading, ⛔ never the claim 「the corpus carries no such edge」. The spelling below is the
    //    measured Q8 shape (multiple endpoints); the shipping codec refused it BEFORE the fix by
    //    reporting the corpus, which the evidence could only explain by re-running the model.
    ["edge format not a fact", "answer-edge-syntax-invalid", mutateSynthesis((payload) => { payload.themes[0].basis = { kind: "dependency-edge", value: "gap-domain-a -> gap-domain-b -> gap-domain-c" }; })],
    ["unicode edge is a declared spelling", "answer-theme-basis-mismatch", mutateSynthesis((payload) => { payload.themes[0].basis = { kind: "dependency-edge", value: "gap-domain-a → gap-domain-zzz" }; })],
    ["duplicate theme key", "answer-duplicate-theme", mutateSynthesis((payload) => { payload.themes[1].key = payload.themes[0].key; })],
    ["unknown endpoint", "answer-unknown-endpoint", mutateSynthesis((payload) => { payload.relations[0].to = "gap-domain-zzz"; })],
    ["self relation", "answer-self-relation", mutateSynthesis((payload) => { payload.relations[0].to = payload.relations[0].from; })],
    ["empty synthesis", "answer-empty-synthesis", mutateSynthesis((payload) => { payload.themes = []; payload.relations = []; })],
    ["theme without a name", "answer-shape-invalid", mutateSynthesis((payload) => { delete payload.themes[0].title; delete payload.themes[0].summary; })],
  ];
  for (const [label, expectedCode, text] of synthesisCases) {
    const decoded = TC.decodeSynthesisAnswer({ shardId: "task:synthesis", corpus, units: unitsUsable ? unitDecoded : [], text });
    cases.push({ label, expectedCode, actual: ok(decoded) ? "accepted" : refusalCode(decoded), detail: ok(decoded) ? `${label}: the forged reply was ACCEPTED` : `${label}: ${refusalCode(decoded)}` });
  }

  const mismatched = cases.filter((entry) => entry.actual !== entry.expectedCode);
  if (mismatched.length === 0) {
    pass("ADVERSARIAL", `${cases.length} forged replies each produced its OWN named code (${[...new Set(cases.map((entry) => entry.expectedCode))].join(", ")})`, { cases });
  } else {
    fail("ADVERSARIAL", "ADVERSARIAL-MISMATCH", mismatched.slice(0, 4).map((entry) => `${entry.label}: expected ${entry.expectedCode}, got ${entry.actual}`).join("; "), { cases, mismatched });
  }

  // ── an end-to-end run over a bad reply publishes NOTHING ────────────────────────────────
  const problems = [];
  let detail = null;
  try {
    const ws = makeWorkspace("bad-answer");
    const snapshot = freezeBoundQ2(ws);
    const adapter = analyzerFor(snapshot, {});
    const frozenSource = SVC.domainSnapshotFrozenSource(snapshot);
    const frozen = adapter.buildFrozenInput(frozenSource);
    const plan = adapter.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
    if (!ok(frozen) || !ok(plan)) throw new Error("the bad-answer arm could not plan");
    const replies = rawReplies();
    const synthesis = JSON.parse(replies.get("task:synthesis"));
    synthesis.relations = [];
    replies.set("task:synthesis", JSON.stringify(synthesis));
    const registry = registryWith(analyzerFor(snapshot, responsesKeyedTo(frozen.value.inputHash, replies)));
    const prepared = SVC.prepareReportRun({
      root: ws.root,
      tasks: ws.tasks,
      provider: "native",
      namespace: namespaceFor(ws.root),
      analyzerKind: "domain-history",
      analyzerAdapters: registry,
      domainHandoff: { snapshot, plan: plan.value, protection: SVC.domainSnapshotProtection(snapshot) },
    });
    const result = await SVC.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registry });
    const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
    const pointer = (await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"))).readAnalyzerLatest(ws.root, "domain-history");
    if (result.run.phase !== "failed") problems.push(`the run ended ${result.run.phase}, not failed`);
    if (!/^answer-omitted-relation:/.test(String(result.run.error))) problems.push(`the run failed with ${JSON.stringify(result.run.error)}, not the named codec refusal`);
    if (artifact.state !== "absent") problems.push(`an artifact was published for a bad reply (state ${artifact.state})`);
    if (pointer.state !== "absent") problems.push(`the domain pointer moved for a bad reply (state ${pointer.state})`);
    detail = { phase: result.run.phase, error: String(result.run.error).slice(0, 120), artifact: artifact.state, pointer: pointer.state };
  } catch (error) {
    problems.push(error && error.message ? error.message : String(error));
  }
  if (problems.length === 0) pass("NO-PUBLISH-ON-BAD-ANSWER", `a reply with a dropped relation fails by name (${detail.error}) and installs no artifact (${detail.artifact}) and no pointer (${detail.pointer})`, detail);
  else fail("NO-PUBLISH-ON-BAD-ANSWER", "BAD-ANSWER-PUBLISHED", problems.slice(0, 3).join("; "), { problems });
}

// ── TASK-ONLY (the boundary is a reading, not prose) ──────────────────────────────────────
if (produced === null) {
  fail("TASK-ONLY", "TASK-ONLY-NOT-EVALUATED", "no document was produced (⛔ not a pass)");
} else {
  const document = produced.document;
  const problems = [];
  const scope = TA.describeTaskOnlyScope();
  const capabilityScope = CAP.taskOnlyScopeReading();
  if (!ok(scope)) problems.push(`describeTaskOnlyScope refused: ${refusalCode(scope)}`);
  else {
    if (scope.value.scope !== "task-only-interim") problems.push(`scope is ${JSON.stringify(scope.value.scope)}`);
    if (JSON.stringify(scope.value.evaluatedFamilies) !== JSON.stringify(["task"])) problems.push(`evaluatedFamilies ${JSON.stringify(scope.value.evaluatedFamilies)}`);
    if (scope.value.fullGoalEstablished !== false) problems.push("the scope claims full-goal establishment");
    const uncollected = scope.value.families.filter((entry) => entry.reading === "not-collected").map((entry) => entry.source);
    if (JSON.stringify(uncollected) !== JSON.stringify(["goal", "commit", "event", "attempt", "session-ref"])) problems.push(`uncollected families ${JSON.stringify(uncollected)}`);
    for (const entry of scope.value.families.filter((family) => family.reading === "not-collected")) {
      if (entry.state !== "unimported") problems.push(`${entry.source} is declared ${JSON.stringify(entry.state)}, not unimported`);
    }
    // ONE statement, ONE home: the analyzer's reading and the capability probe's reading must agree.
    if (!ok(capabilityScope)) problems.push(`the capability probe refused the task-only scope: ${capabilityScope.reason ?? refusalCode(capabilityScope)}`);
    else if (JSON.stringify(capabilityScope.reading) !== JSON.stringify(scope.value)) problems.push("the analyzer's task-only reading and the capability probe's disagree");
  }
  const widened = TA.describeTaskOnlyScope({ evaluatedFamilies: ["task", "goal"] });
  if (ok(widened) || refusalCode(widened) !== "answer-fabricated-coverage") problems.push(`claiming the goal family was not refused by name (got ${ok(widened) ? "accepted" : refusalCode(widened)})`);
  const capabilityWidened = CAP.taskOnlyScopeReading({ evaluatedFamilies: ["task", "goal"] });
  if (capabilityWidened.ok !== false || capabilityWidened.code !== "not-collected-family-claimed") problems.push(`the capability probe did not refuse a wider family claim (got ${JSON.stringify(capabilityWidened.code ?? "accepted")})`);
  const coverageBySource = new Map(document.coverage.map((entry) => [entry.source, entry]));
  if (coverageBySource.get("task")?.state !== "evaluated-nonzero") problems.push(`the task family reads ${JSON.stringify(coverageBySource.get("task")?.state)}`);
  for (const source of ["goal", "commit", "event", "attempt", "session-ref"]) {
    const row = coverageBySource.get(source);
    if (!row) {
      problems.push(`coverage carries no row for ${source}`);
      continue;
    }
    if (row.state !== "unimported") problems.push(`${source} reads ${JSON.stringify(row.state)} — an uncollected family must stay unimported (⛔ never evaluated-zero)`);
    if (row.recordCount !== null) problems.push(`${source} carries recordCount ${JSON.stringify(row.recordCount)} — an unread family has NO count`);
    if (!(Array.isArray(row.diagnostics) && row.diagnostics.some((line) => line.includes("task-only-interim")))) problems.push(`${source} carries no task-only-interim diagnostic`);
  }
  // The SHIPPING capability document is unchanged: the domain generator is still not a shipped
  // capability, so an absence of an adapter is never advertised as presence.
  const caps = CAP.buildCapabilitiesDocument();
  if (!ok(caps)) problems.push(`the capability probe refused its own kind: ${refusalCode(caps)}`);
  else {
    const domain = caps.document.kinds.find((kind) => kind.kind === "domain-history");
    const runOp = domain?.operations.find((operation) => operation.operation === "run");
    if (runOp?.state !== "unsupported") problems.push(`the shipping capability document advertises domain run as ${JSON.stringify(runOp?.state)} — only the task-only operation is implemented, so the whole-family \`run\` must stay unsupported`);
  }
  if (problems.length === 0) {
    pass("TASK-ONLY", "scope says task-only-interim with fullGoalEstablished=false; the report's coverage keeps goal/commit/event/attempt/session-ref at unimported with recordCount=null and a task-only diagnostic; a wider claim is refused by name; the shipping capability document advertises only `run-task-only` and keeps the whole-family `run` unsupported");
  } else {
    fail("TASK-ONLY", "TASK-ONLY-MISMATCH", problems.slice(0, 4).join("; "), { problems });
  }
}

// ── NO-CLOUDPIT (no runtime dependency on the source project) ─────────────────────────────
{
  const problems = [];
  const banned = [/claudecodeui/, /cloudpit/i, /@shared\/task-history/, /llm-gateway/, /modules\/quay-history/];
  for (const file of destinationFiles) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const pattern of banned) {
      if (pattern.test(text)) problems.push(`${file} names ${pattern} — the destination may not reference the source project at all`);
    }
    for (const match of text.matchAll(/^\s*(?:import|export)[^;]*?from\s+"([^"]+)"/gm)) {
      const specifier = match[1];
      if (!specifier.startsWith(".") && !specifier.startsWith("node:")) problems.push(`${file} imports the non-relative specifier ${JSON.stringify(specifier)}`);
    }
  }
  if (problems.length === 0) pass("NO-CLOUDPIT", `the ${destinationFiles.length} destination files name neither the source repository, its packages nor its inference gateway, and import only relative paths`);
  else fail("NO-CLOUDPIT", "SOURCE-DEPENDENCY", problems.slice(0, 4).join("; "), { problems });
}

// ── SEMANTIC-FIELD control (a removed semantic field cannot publish) ──────────────────────
{
  const problems = [];
  if (INJECTED === "semantic-field") {
    problems.push("CONTROL-INJECTED: the semantic-field forgery was skipped and this arm must therefore fail (a contract check that cannot fail is not a measurement)");
  } else if (produced === null) {
    problems.push("no document was produced to tamper with");
  } else {
    const document = JSON.parse(JSON.stringify(produced.document));
    const theme = document.themes.items[0];
    theme.evidenceType = "proposed";
    theme.title = null;
    theme.summary = null;
    // re-seal the identity so the ONLY defect is the missing payload
    const identity = document.identity;
    identity.reportHash = "";
    const hash = C.computeReportHash(document);
    identity.reportHash = hash;
    identity.reportId = C.domainReportIdFor(hash);
    const verdict = C.validateDomainReport(document);
    const codes = ok(verdict) ? [] : verdict.issues.map((issue) => issue.code);
    if (ok(verdict)) problems.push("a proposed theme with neither title nor summary was ACCEPTED");
    else if (!codes.includes("theme-payload-missing")) problems.push(`the missing payload was refused, but not by NAME: ${JSON.stringify(codes.slice(0, 4))}`);
    if (problems.length === 0) pass("CONTROL-SEMANTIC-FIELD", `removing a proposed theme's title+summary (and re-sealing the identity, so the ONLY defect is the payload) is refused by name: theme-payload-missing`);
  }
  if (problems.length > 0) fail("CONTROL-SEMANTIC-FIELD", "SEMANTIC-FIELD-NOT-REJECTED", problems.join("; "), { problems });
}

// ── GENERATION (production-shaped, reachable, zero live calls) ──────────────────────────────
//
// ⛔ The arm the first landing was missing: a recorded REPLAY proves the corpus/prompt/codec/reduce
// work, but it does NOT prove Quay can GENERATE. Here the SAME approved Q2 flow runs with NO
// recorded replies at all — the adapter comes from the RUNTIME'S DEFAULT registry (a per-run
// generator, ⛔ not one this script constructed), its transport is `model`, and the model answers are
// supplied by an injected caller (the existing `ExecuteRunOptions.call` seam) that reports
// `invocations: 0`. Generation path exercised end to end, zero live model calls.
if (produced === null) {
  fail("GENERATION", "GENERATION-NOT-EVALUATED", "no approved corpus was produced (⛔ not a pass)");
} else {
  const problems = [];
  let detail = null;
  try {
    const ws = makeWorkspace("generation");
    const snapshot = freezeBoundQ2(ws);
    const source = SVC.domainSnapshotFrozenSource(snapshot);
    // ① THE RUNTIME'S OWN DEFAULT REGISTRY — ⛔ not a registry this script filled.
    const shipping = SVC.defaultAnalyzerAdapters();
    const resolved = A.resolveAnalyzerAdapter(shipping, "domain-history", source);
    if (!ok(resolved)) throw new Error(`the default registry did not resolve the generator: ${JSON.stringify(resolved)}`);
    const generator = resolved.value;
    if (generator.implementation !== "model") problems.push(`the generator's implementation is ${JSON.stringify(generator.implementation)}, not model`);
    if (generator.transport?.mode !== "model") problems.push(`the generator's transport is ${JSON.stringify(generator.transport?.mode)}, not model`);
    if (generator.call !== null) problems.push("the shipping generator carries its own caller — a run could not tell an injected caller from a launcher");
    const frozen = generator.buildFrozenInput(source);
    if (!ok(frozen)) throw new Error(`the generator refused its own source: ${JSON.stringify(frozen)}`);
    const acceptedPlan = generator.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
    if (!ok(acceptedPlan)) throw new Error(`the generator refused the plan: ${JSON.stringify(acceptedPlan)}`);
    // ② PREPARE through the runtime with NO adapter registry of our own and NO recorded replies.
    const prepared = SVC.prepareReportRun({
      root: ws.root,
      tasks: ws.tasks,
      provider: "native",
      namespace: namespaceFor(ws.root),
      analyzerKind: "domain-history",
      domainHandoff: {
        snapshot,
        plan: acceptedPlan.value,
        reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
        protection: SVC.domainSnapshotProtection(snapshot),
      },
    });
    // ③ EXECUTE with a FAKE caller: the recorded bytes, announced as no invocation.
    const recorded = rawReplies();
    let calls = 0;
    const fakeCall = async (request) => {
      calls += 1;
      const shardId = String(request.id).slice(String(request.id).indexOf(":") + 1);
      const text = recorded.get(shardId);
      return { text: text ?? null, attempts: 1, invocations: 0, reused: false, servedModel: null, terminal: "ok" };
    };
    const result = await SVC.executeReportRun({ root: ws.root, runId: prepared.runId, call: fakeCall });
    if (result.run.phase !== "succeeded") throw new Error(`the generation run ended ${result.run.phase}: ${result.error}`);
    const artifact = RRS.readAnalyzerArtifact(ws.root, prepared.runId, A.validateDomainArtifact);
    if (artifact.state !== "ok") throw new Error(`the generation run published no artifact (${artifact.state})`);
    const manifest = MAP.readRun(ws.root, prepared.runId).run;
    if (manifest.analyzer?.transport?.mode !== "model") problems.push(`the manifest names transport ${JSON.stringify(manifest.analyzer?.transport?.mode)}, not model`);
    if (manifest.progress?.modelCalls !== 0) problems.push(`the fake caller spent ${JSON.stringify(manifest.progress?.modelCalls)} model call(s) — it reports invocations:0`);
    if (calls < 3) problems.push(`the generator answered ${calls} shard(s); the plan carries 3`);
    // ④ THE SAME READINGS as the replay: one synthesis, two transports. The two runs are in two
    //    WORKSPACES, so every evidence locator's scope is normalised away — the reading is the
    //    domain content, not the directory it was read in.
    const dropScope = (node) => {
      if (Array.isArray(node)) return node.map(dropScope);
      if (node === null || typeof node !== "object") return node;
      const out = {};
      for (const [key, value] of Object.entries(node)) {
        if (key === "workspaceScope") continue;
        // The comparison's corpus subject is `corpus:<workspace scope>`; the scope is normalised
        // away above, so the derived id is normalised with it.
        if (key === "subjectId" && typeof value === "string" && value.startsWith("corpus:")) {
          out[key] = "corpus:<scope>";
          continue;
        }
        out[key] = dropScope(value);
      }
      return out;
    };
    const readingsOf = (document) => {
      const copy = dropScope(JSON.parse(JSON.stringify(document)));
      delete copy.identity;
      delete copy.analysis;
      return JSON.stringify(copy);
    };
    if (readingsOf(artifact.document) !== readingsOf(produced.document)) {
      problems.push("the generated document's readings differ from the replayed ones — the two transports must run ONE synthesis");
    }
    // ⑤ A DOMAIN RUN WITH NO APPROVED ARTIFACT IS REFUSED BY NAME (⛔ never `unimplemented-kind`).
    let missingArtifactCode = null;
    try {
      SVC.prepareReportRun({ root: ws.root, tasks: ws.tasks, provider: "native", namespace: namespaceFor(ws.root), analyzerKind: "domain-history" });
    } catch (error) {
      missingArtifactCode = String(error && error.message ? error.message : error).split(":")[0];
    }
    if (missingArtifactCode === null) problems.push("a domain run without an approved artifact was ACCEPTED");
    else if (missingArtifactCode !== "source-required") problems.push(`a domain run without an approved artifact was refused as ${JSON.stringify(missingArtifactCode)}, not source-required (⛔ 「no generator」 is a different reading)`);
    detail = { runId: prepared.runId, shards: manifest.analyzer?.shards, modelCalls: manifest.progress?.modelCalls, artifact: artifact.state, missingArtifactCode, calls };
  } catch (error) {
    problems.push(error && error.message ? error.message : String(error));
  }
  if (problems.length === 0) {
    pass("GENERATION", `the runtime's DEFAULT registry resolves the domain generator (model transport, no caller of its own); the approved Q2 flow runs with NO recorded replays through an injected fake caller (${detail.calls} shard(s), modelCalls=${detail.modelCalls}) and publishes the SAME readings as the replay; a domain run without an approved artifact is refused by name (${detail.missingArtifactCode})`, detail);
  } else {
    fail("GENERATION", "GENERATION-BROKEN", problems.slice(0, 4).join("; "), { problems });
  }
}

// ── REACHABILITY (the capability + registration surface) ───────────────────────────────────
{
  const problems = [];
  const notes = [];
  // ① The runtime's registry does not report 「unregistered」 for the domain kind: it holds a PER-RUN
  //    generator, and addressing the kind without its artifact says exactly that.
  const seam = A.dispatchAnalyzerAdapter(SVC.defaultAnalyzerAdapters(), "domain-history");
  if (ok(seam) || refusalCode(seam) !== "source-required") problems.push(`the registry answers ${ok(seam) ? "an adapter" : refusalCode(seam)} for domain-history, not source-required`);
  // ② The runtime's DEFAULT registry carries the generator and binds it per source.
  const withoutSource = A.resolveAnalyzerAdapter(SVC.defaultAnalyzerAdapters(), "domain-history", null);
  if (ok(withoutSource) || refusalCode(withoutSource) !== "source-required") problems.push(`resolving the generator without a source answered ${ok(withoutSource) ? "an adapter" : refusalCode(withoutSource)}`);
  // ③ The capability document advertises the TASK-ONLY generator as implemented, and still refuses
  //    to advertise the FULL domain analysis — two different operations, on purpose.
  const caps = CAP.buildCapabilitiesDocument();
  if (!ok(caps)) problems.push(`the capability probe refused its own document: ${refusalCode(caps)}`);
  else {
    const domain = caps.document.kinds.find((kind) => kind.kind === "domain-history");
    const op = (name) => domain?.operations.find((operation) => operation.operation === name)?.state;
    if (op("run-task-only") !== "implemented") problems.push(`the capability document advertises run-task-only as ${JSON.stringify(op("run-task-only"))} — a shipped generator must be readable`);
    if (op("run") !== "unsupported") problems.push(`the capability document advertises the FULL domain run as ${JSON.stringify(op("run"))} — five of six source families have no collector`);
    if (op("publish") !== "unsupported") problems.push(`the capability document advertises full publish as ${JSON.stringify(op("publish"))}`);
    notes.push(`domain run-task-only=${op("run-task-only")}, run=${op("run")}, publish=${op("publish")}`);
  }
  if (problems.length === 0) pass("REACHABILITY", `the shipping seam answers source-required (⛔ not unregistered-kind) and the runtime's default registry binds the generator per run; ${notes.join("; ")}`);
  else fail("REACHABILITY", "REACHABILITY-BROKEN", problems.slice(0, 4).join("; "), { problems });
}

// ── RAW-REPLY (the complete bytes are RETAINED by the shard store) ─────────────────────────
//
// ⛔ A fixture is a RECORDING, not a retention mechanism: the RUN's own store must keep the exact
// bytes it decoded, or 「逐字节重放」 is a claim about `plugin/test/` rather than about the run.
if (produced === null) {
  fail("RAW-REPLY", "RAW-REPLY-NOT-EVALUATED", "no run was produced to read a shard store from (⛔ not a pass)");
} else {
  const problems = [];
  let checked = 0;
  try {
    const ws = makeWorkspace("raw-reply");
    const snapshot = freezeBoundQ2(ws);
    const adapter = analyzerFor(snapshot, {});
    const frozen = adapter.buildFrozenInput(SVC.domainSnapshotFrozenSource(snapshot));
    const plan = adapter.plan(frozen.value, { contextTokens: 120_000, outputReserveTokens: 16_000 });
    if (!ok(frozen) || !ok(plan)) throw new Error("the raw-reply arm could not plan");
    const registry = registryWith(analyzerFor(snapshot, responsesKeyedTo(frozen.value.inputHash)));
    const prepared = SVC.prepareReportRun({
      root: ws.root,
      tasks: ws.tasks,
      provider: "native",
      namespace: namespaceFor(ws.root),
      analyzerKind: "domain-history",
      analyzerAdapters: registry,
      domainHandoff: {
        snapshot,
        plan: plan.value,
        reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
        protection: SVC.domainSnapshotProtection(snapshot),
      },
    });
    const result = await SVC.executeReportRun({ root: ws.root, runId: prepared.runId, analyzerAdapters: registry });
    if (result.run.phase !== "succeeded") throw new Error(`the replay run ended ${result.run.phase}: ${result.error}`);
    const shardDir = path.join(ws.root, ".quay", "reports", "analyzers", "domain-history", "shards");
    const shardFiles = fs.existsSync(shardDir) ? fs.readdirSync(shardDir).filter((name) => name.endsWith(".json")) : [];
    if (shardFiles.length === 0) problems.push("the run wrote no analyzer shard");
    const byShard = new Map(rawReplies());
    for (const name of shardFiles) {
      const record = JSON.parse(fs.readFileSync(path.join(shardDir, name), "utf8"));
      const expected = byShard.get(record.shardId);
      if (expected === undefined) {
        problems.push(`the store holds a shard ${JSON.stringify(record.shardId)} this analysis did not plan`);
        continue;
      }
      if (record.rawText !== expected) {
        problems.push(`shard ${JSON.stringify(record.shardId)} kept ${typeof record.rawText === "string" ? `${record.rawText.length} byte(s)` : "NO raw reply"} — the reply the caller returned is ${expected.length} byte(s)`);
      }
      checked += 1;
    }
    if (checked !== byShard.size) problems.push(`the store kept ${checked} of ${byShard.size} shard(s)`);
  } catch (error) {
    problems.push(error && error.message ? error.message : String(error));
  }
  if (problems.length === 0) pass("RAW-REPLY", `${checked} answered shard(s) are stored with their COMPLETE raw reply bytes (byte-identical to the reply the caller returned), so a replay re-decodes the reply instead of replaying its conclusion`);
  else fail("RAW-REPLY", "RAW-REPLY-NOT-RETAINED", problems.slice(0, 4).join("; "), { problems });
}

// ── SYNTHESIS-SEES-MAP (the reduce prompt carries its map outputs) ─────────────────────────
//
// ⛔ The first landing's global prompt carried unit IDs and task hashes: a synthesis could not see
// the relations its units recorded, and an edited MAP relation left the reduce prompt BYTE-IDENTICAL.
if (produced === null) {
  fail("SYNTHESIS-SEES-MAP", "SYNTHESIS-SEES-MAP-NOT-EVALUATED", "no produced plan/corpus exists (⛔ not a pass)");
} else {
  const problems = [];
  try {
    const corpus = TP.buildTaskCorpus(produced.snapshot, { basis: "observed", precision: "second", at: produced.snapshot.frozenAt, interval: null });
    const units = TP.planTaskUnits(fixture.corpus.tasks.map((task) => task.id));
    const answersOf = () =>
      units.map((unit) => {
        const decoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: rawReplies().get(unit.shardId) });
        return { unitId: unit.unitId, taskIds: unit.taskIds, answer: ok(decoded) ? decoded.value : null };
      });
    const base = answersOf();
    const promptBase = TP.taskSynthesisPrompt({ corpus, inputHash: produced.inputHash, units: base });
    if (!promptBase.includes("the runtime task builds on the frozen corpus")) {
      problems.push("the global prompt does not print the unit relations it is asked to reduce");
    }
    const edited = answersOf();
    const firstRelation = edited.flatMap((unit) => (unit.answer && Array.isArray(unit.answer.relations) ? unit.answer.relations : []))[0];
    if (!firstRelation) problems.push("the recording carries no unit relation to edit");
    else {
      firstRelation.note = `${firstRelation.note} (re-stated)`;
      const promptEdited = TP.taskSynthesisPrompt({ corpus, inputHash: produced.inputHash, units: edited });
      if (promptEdited === promptBase) problems.push("editing a MAP relation note left the global prompt BYTE-IDENTICAL — the synthesis never sees its units");
      const digestOf = (prompt) => JSON.parse(prompt.slice(0, prompt.indexOf("\n}\n") + 2)).corpusDigest;
      if (digestOf(promptEdited) === digestOf(promptBase)) problems.push("the corpus binding did not move when the map material changed");
    }
  } catch (error) {
    problems.push(error && error.message ? error.message : String(error));
  }
  if (problems.length === 0) pass("SYNTHESIS-SEES-MAP", "the global prompt prints the decoded unit readings (relations, notes, citations), and both its bytes and its corpus binding change when a MAP relation note changes");
  else fail("SYNTHESIS-SEES-MAP", "SYNTHESIS-BLIND-TO-MAP", problems.slice(0, 4).join("; "), { problems });
}

// ── SEMANTIC-PRESERVATION (each counterexample, with its OWN named outcome) ────────────────
if (produced === null) {
  fail("SEMANTIC-PRESERVATION", "PRESERVATION-NOT-EVALUATED", "no produced plan/corpus exists (⛔ not a pass)");
} else {
  const corpus = TP.buildTaskCorpus(produced.snapshot, { basis: "observed", precision: "second", at: produced.snapshot.frozenAt, interval: null });
  const units = TP.planTaskUnits(fixture.corpus.tasks.map((task) => task.id));
  const answersAll = units.map((unit) => {
    const decoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: rawReplies().get(unit.shardId) });
    return { unitId: unit.unitId, taskIds: unit.taskIds, answer: ok(decoded) ? decoded.value : null };
  });
  const judge = (mutate) => {
    const payload = JSON.parse(rawReplies().get("task:synthesis"));
    mutate(payload);
    const decoded = TC.decodeSynthesisAnswer({ shardId: "task:synthesis", corpus, units: answersAll, text: JSON.stringify(payload) });
    return ok(decoded) ? "accepted" : refusalCode(decoded);
  };
  const cases = [
    // S1 — the same side's citation repeated is NOT a second side.
    ["same-side evidence duplicated", "answer-multi-evidence-missing", judge((payload) => {
      const cross = payload.relations.find((relation) => relation.from === "gap-domain-d" && relation.to === "gap-domain-f");
      if (cross) cross.evidence = [cross.evidence[0], { ...cross.evidence[0] }];
    })],
    // S3 — a unit relation re-stated by the reduce is a DIFFERENT claim.
    ["relation note inverted", "answer-relation-drift", judge((payload) => {
      payload.relations[0].note = "the OPPOSITE of what the unit recorded";
    })],
    ["relation citation replaced", "answer-relation-drift", judge((payload) => {
      // Two copies of the OTHER side: the citation set changed, so the reduce restated the claim.
      const first = payload.relations[0];
      first.evidence = [first.evidence[1], { ...first.evidence[1] }];
    })],
    // S5 — a list-wrapped reply and a reply carrying a second document are NOT answers.
    ["object wrapped in an array", "answer-not-an-object", (() => {
      const decoded = TC.decodeUnitAnswer({ shardId: units[0].shardId, unit: units[0], corpus, text: `[${rawReplies().get(units[0].shardId)}]` });
      return ok(decoded) ? "accepted" : refusalCode(decoded);
    })()],
    ["valid object then a second document", "answer-malformed-json", (() => {
      const decoded = TC.decodeUnitAnswer({ shardId: units[0].shardId, unit: units[0], corpus, text: `${rawReplies().get(units[0].shardId)}{"truncated":` });
      return ok(decoded) ? "accepted" : refusalCode(decoded);
    })()],
  ];
  // S6 — a relation endpoint that names a THEME must resolve to the theme the document PUBLISHES.
  // The recording's own relations are task→task, so this is exercised by CONSTRUCTING the case the
  // counterexample named: a theme→task relation whose endpoint is the reply-local theme KEY. Two
  // independent readings:
  //   ① the document's own theme endpoints (when the recording carries any) join a published themeId;
  //   ② the endpoint the codec/assembly DERIVES for a theme key is the theme record's own id.
  const publishedThemeIds = new Set((produced.document.themes.items ?? []).map((theme) => theme.themeId));
  const themeRelations = (produced.document.relations.items ?? []).filter((relation) => String(relation.from?.subjectId ?? "").startsWith("theme:") || String(relation.to?.subjectId ?? "").startsWith("theme:"));
  let endpointOk = null;
  for (const relation of themeRelations) {
    const endpoint = String(relation.from?.subjectId ?? "").startsWith("theme:") ? relation.from : relation.to;
    if (!publishedThemeIds.has(endpoint.subjectId)) endpointOk = false;
    else if (endpointOk === null) endpointOk = true;
  }
  const firstTheme = produced.document.themes.items?.[0] ?? null;
  let constructed = null;
  if (firstTheme) {
    const themeKey = fixture.expected?.themes?.items?.find((entry) => `theme:${sha256(entry.key).slice(0, 16)}` === firstTheme.themeId)?.key ?? null;
    const subject = themeKey === null ? null : TC.themeSubject(themeKey, firstTheme.title ?? null);
    const derivedId = themeKey === null ? null : TA.themeIdOf(themeKey);
    constructed = {
      key: themeKey,
      subjectId: subject?.subjectId ?? null,
      derivedId,
      joinsPublished: subject?.subjectId === firstTheme.themeId,
    };
    if (!constructed.joinsPublished) endpointOk = false;
  }
  const mismatched = cases.filter(([label, expected, actual]) => {
    if (actual === expected) return false;
    console.log(`# ${label}: expected ${expected}, got ${actual}`);
    return true;
  });
  const brokenEndpoint = endpointOk === false;
  if (!brokenEndpoint && mismatched.length === 0) {
    pass("SEMANTIC-PRESERVATION", `${cases.length} forged replies each produced its OWN named refusal (${[...new Set(cases.map((entry) => entry[1]))].join(", ")}); a relation endpoint naming theme ${JSON.stringify(constructed?.key ?? null)} resolves to ${JSON.stringify(constructed?.subjectId ?? null)}, which IS the published themeId (${publishedThemeIds.size} theme(s) published; ${themeRelations.length} recorded theme endpoint relation(s) also join)`);
  } else {
    fail("SEMANTIC-PRESERVATION", "PRESERVATION-BROKEN", [
      ...mismatched.map(([label, expected, actual]) => `${label}: expected ${expected}, got ${actual}`),
      ...(brokenEndpoint ? ["a theme endpoint resolves to an id no published theme carries"] : []),
    ].join("; "), { mismatched });
  }
}

output();

// ── output ────────────────────────────────────────────────────────────────────────────────
function output() {
  const failed = arms.filter((arm) => arm.state === "fail");
  const skipped = arms.filter((arm) => arm.state === "not-evaluated");
  const passed = arms.filter((arm) => arm.state === "pass");
  if (WANT_JSON) {
    process.stdout.write(`${JSON.stringify({ verdict: failed.length > 0 ? "fail" : skipped.length > 0 ? "not-evaluated" : "pass", passed: passed.length, failed: failed.length, notEvaluated: skipped.length, arms }, null, 2)}\n`);
  } else {
    for (const arm of arms) {
      const marker = arm.state === "pass" ? "pass" : arm.state === "fail" ? "FAIL" : "not-evaluated";
      process.stdout.write(`[${marker}] ${arm.arm.padEnd(28)} ${arm.detail}\n`);
    }
    process.stdout.write(`\n${passed.length} passed, ${failed.length} failed, ${skipped.length} not-evaluated\n`);
  }
  cleanup();
  process.exit(failed.length > 0 ? 1 : skipped.length > 0 ? 3 : 0);
}
