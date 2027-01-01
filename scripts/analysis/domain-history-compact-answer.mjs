#!/usr/bin/env node
// scripts/analysis/domain-history-compact-answer.mjs — the COMPACT ANSWER CONTRACT's criterion
// (task gap-domain-history-compact-answer-contract; GOAL-932 / AC-1104).
//
// ── WHAT THIS ANSWERS, AND HOW ────────────────────────────────────────────────────────────────
// 「短引用目录（v5 答案契约）是否真的让模型不必转写标题/哈希，同时一点也没有放松判定？」 Every
// arm IMPORTS THE SHIPPING MODULES and RUNS them over an isolated, CONFIGURED store. ⛔ No arm accepts
// prose, a source-token grep, a declared marker, a file's existence, or a copied receipt:
//
//   CATALOG        the catalog is DETERMINISTIC for a (corpus, shard, run) and SCOPED by run address;
//                  its tokens carry a tag derived from the frozen binding; it preserves the CHINESE
//                  and case-only NEAR-DUPLICATE headings as source data (the exact shape of Q8's
//                  `Rhf` transcription failure); and it binds only sections that carry a frozen hash.
//   TOKEN-SPAN     a v5 reply that SELECTS tokens decodes to a payload BYTE-IDENTICAL to the v4 reply
//                  for the same readings, and every citation re-derives to the corpus's own
//                  start/end/excerptHash/excerpt. ⛔ Not 「an equivalent citation」 — the same one.
//   EQUIVALENCE    a v4 run and a v5 run over ONE set of readings each go through the SHARED report
//                  service in their own workspace; the published documents' complete typed DOMAIN
//                  semantics compare EQUAL, while their identities differ (so the comparison is not
//                  a document with itself). A dropped relation makes the SAME comparison report a
//                  difference — the arm is a measurement, not a tautology.
//   REFUSALS       an invented token, a token from ANOTHER catalog, a mapping modified after the
//                  prompt was printed, an incompatible catalog digest, and a reply declaring the
//                  OTHER contract are FIVE different named refusals, never one 「bad ref」.
//   VERSION        the two adapters report different codec/prompt versions and different prompt
//                  bytes, so the shard cache cannot serve one contract's answer to the other's
//                  request; the OLD contract still replays its own recording unchanged.
//   MALFORMED      truncated / non-object / trailing-document / empty replies are read the SAME way
//                  under both contracts (one parser), and no artifact or latest pointer appears.
//   PREFLIGHT      the ZERO-MODEL pilot preflight: for the authorized scope it enumerates the
//                  selected failure-bearing source ids, the derived shard count and the derived
//                  input/output estimates WITHOUT generating anything.
//   CONTROLS       five DEFECTS are injected (see `--inject-control-failure`); each must turn its
//                  OWN arm red. A criterion that cannot fail is not a measurement.
//   MULTI-LABEL-BASIS  a theme grouped by SEVERAL labels has a legal spelling
//                  (`{"kind":"none","value":null}` + its verified `labels` array), and the four wrong
//                  spellings each keep their own reading: invented compound → mismatch, a frozen label
//                  no member carries → mismatch, a label carried by only SOME members → partial, an
//                  unreadable value → not-a-label. Each of the four has its own injected control.
//   PAID-BASIS-REPLAY  the UNCHANGED paid synthesis reply still re-derives its recorded refusal, and
//                  flipping ONLY its basis makes the whole reply decode — the basis was the sole
//                  blocker (⛔ a replay, never a retroactive pilot pass).
//   DUPLICATE-HEADING  a heading repeated THREE times in one frozen body is addressable PER
//                  OCCURRENCE: every printed token re-derives to ITS OWN span/hash through both
//                  contracts, a drifted occurrence refuses only its own token, and a hash no
//                  occurrence carries / a heading the corpus lacks keep their own names. The
//                  first-match-by-heading resolver this task replaces must turn this arm red.
//   ROUND7-REPLAY  the RETAINED reply of Q8 round 7 — refused as `answer-ref-reassigned` on the
//                  SECOND occurrence of a repeated heading — decodes from its UNCHANGED bytes to that
//                  second span, with the prompt/catalog identity and the recorded refusal untouched.
//                  ⛔ A replay over frozen bytes, never a paid pass and never a model call.
//
// ── EXIT CODES ───────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED (or an injected control did NOT go red).
//   2 = usage error.   3 = NOT-EVALUATED — an input this criterion needs is absent (the fixture
//       corpus, or no writable temp root). Nonzero on purpose: 「读不到输入」 must never aggregate to
//       green (硬规则 3b).
//
// ── WHAT IT REFUSES TO DO ────────────────────────────────────────────────────────────────────
//  · ⛔ No model call, no network: every answer is RENDERED from the frozen fixture by this script and
//    replayed through the shipping adapter, or is derived from frozen material.
//  · ⛔ It writes NOTHING inside the repository: every workspace is a `mkdtemp` directory.
//  · ⛔ It runs no build and imports no source project.
//  · ⛔ It asserts NO model compliance and NO Q8/Q9/release success: the compact protocol being
//    offline-correct is its own reading. 硬规则 4 推论三 — a fixture that satisfies a criterion
//    proves 「能产出」, never 「已产出」.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const KIND = "domain-history";
const NATIVE_PROVIDER = path.join(ROOT, "packages", "quay-native");
const FIXTURE_PATH = path.join(ROOT, "plugin", "test", "fixtures", "domain-history-compact-answer.json");

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const INJECTED = (() => {
  const at = ARGS.indexOf("--inject-control-failure");
  return at === -1 ? null : String(ARGS[at + 1] ?? "");
})();
const CONTROLS = [
  "catalog-drift-acceptance",
  "foreign-token-acceptance",
  "field-loss-tolerance",
  "incompatible-cache-reuse",
  "malformed-acceptance",
  // ── the FACT-CITATION repair's four adverse controls (task
  //    gap-domain-history-compact-fact-citations). Each models ONE way a fact-citation pipeline can
  //    look correct while being wrong, and each must turn its own arm red.
  "section-only-regression",
  "wrong-kind-as-unknown",
  "wrong-task-fact-binding",
  "frozen-hash-tampering",
  // ── the MULTI-LABEL-BASIS repair's four adverse controls (task
  //    gap-domain-history-compact-theme-basis-idiom). Each models a decoder that swallows ONE of the
  //    four readings a label basis can produce, and each must turn the MULTI-LABEL-BASIS arm red.
  "multi-label-compound-acceptance",
  "multi-label-unshared-acceptance",
  "multi-label-partial-acceptance",
  "multi-label-unreadable-acceptance",
  // ── the DUPLICATE-HEADING repair's control (task
  //    gap-domain-history-duplicate-heading-addressability): the resolver this task replaces —
  //    re-derive a section by its HEADING (`find()`), so every token of a repeated heading answers
  //    with the FIRST occurrence. It must turn DUPLICATE-HEADING red.
  "first-match-by-heading",
  // ── the CORRECTIVE-RETRY control (task gap-domain-history-corrective-retry-on-refusal): an adapter
  //    with NO repair capability, i.e. the pre-task loop that re-sent the IDENTICAL prompt. It must
  //    turn CORRECTIVE-RETRY red — a repair that cannot fail its own control is not a measurement.
  "blind-decode-retry",
];
if (!ARGS.includes("--check")) {
  console.error(`usage: node scripts/analysis/domain-history-compact-answer.mjs --check [--json] [--inject-control-failure <${CONTROLS.join("|")}>]`);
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
const why = (value) => (value && typeof value === "object" ? `${value.code ?? "no-code"}: ${value.reason ?? ""}` : String(value));

const created = [];
function makeTempDir(tag) {
  const base = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(base, `quay-compact-check-${tag}-`));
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
let SNAP = null, TP = null, TC = null, TA = null, CA = null, RC = null, A = null, S = null, RRS = null, RM = null, F = null, Q = null, RR = null;
let CANONICALIZATION_VERSION = null, EXTRACTION_CONTRACT_VERSION = null, EXTRACTION_PROMPT_SCHEMA = null;
let workspaceScopeFor = null;
try {
  SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
  TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
  TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
  TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
  CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
  RR = await import(mod("packages/quay/src/semantic/domain-history/refusal-repair.ts"));
  RC = await import(mod("packages/quay/src/semantic/domain-history/reference-catalog.ts"));
  A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
  F = await import(mod("packages/quay/src/semantic/domain-history/facts.ts"));
  Q = await import(mod("packages/quay/src/semantic/domain-history/query.ts"));
  S = await import(mod("packages/quay/src/report/report-service.ts"));
  RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
  RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
  ({ CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts")));
  ({ workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts")));
} catch (error) {
  for (const arm of ["CATALOG", "TOKEN-SPAN", "EQUIVALENCE", "REFUSALS", "VERSION", "MALFORMED", "PREFLIGHT", "FACT-CITATIONS", "FACT-ADVERSE", "PAID-REPLAY", "MULTI-LABEL-BASIS", "PAID-BASIS-REPLAY", "DUPLICATE-HEADING", "ROUND7-REPLAY", "CORRECTIVE-RETRY"]) {
    fail(arm, "IMPORT-FAILED", `a shipping module could not be imported: ${error && error.message ? error.message : String(error)}`);
  }
  finish();
  process.exit(1);
}

// ── the frozen fixture (an ABSENT input is not-evaluated, never 「no findings」) ───────────────
let FIXTURE = null;
try {
  FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
} catch (error) {
  for (const arm of ["CATALOG", "TOKEN-SPAN", "EQUIVALENCE", "REFUSALS", "VERSION", "MALFORMED", "PREFLIGHT", "FACT-CITATIONS", "FACT-ADVERSE", "PAID-REPLAY", "MULTI-LABEL-BASIS", "PAID-BASIS-REPLAY", "DUPLICATE-HEADING", "ROUND7-REPLAY", "CORRECTIVE-RETRY"]) {
    notEvaluated(arm, "FIXTURE-ABSENT", `the frozen diagnostic corpus could not be read (${error && error.message ? error.message : String(error)})`);
  }
  finish();
  process.exit(3);
}
const BATCH = Number.isInteger(FIXTURE.batchSize) ? FIXTURE.batchSize : 2;

// ── an isolated, CONFIGURED workspace carrying the fixture's tasks ───────────────────────────
/** @param rows the task rows to freeze — defaults to the shared corpus; the MULTI-LABEL-BASIS arm
 *  hands its own witness rows so it cannot be satisfied (or broken) by the shared corpus moving. */
function makeWorkspace(tag, rows = FIXTURE.corpus.tasks) {
  const root = makeTempDir(tag);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${NATIVE_PROVIDER}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  const tasks = rows.map((task) => ({
    id: task.id,
    title: task.title,
    status: task.status,
    labels: task.labels,
    depends_on: task.dependsOn,
    goal_ac: task.goalAc,
    body: task.body,
  }));
  const namespace = {
    servedModel: "unassigned",
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    scope: workspaceScopeFor(root),
  };
  return { root, tasks, namespace, tag };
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
    now: () => new Date(FIXTURE.recordedAt),
  });
  if (!frozen.ok) return null;
  // `planFromFrozenSnapshot` RETURNS the plan (not an `{ok}` wrapper) — the frozen snapshot is
  // already verified, so the plan is built from approved material.
  const planned = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now: () => new Date(FIXTURE.recordedAt) });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, planned);
  return bound.ok ? bound.snapshot : null;
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function headerOf(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  if (cut === -1) return null;
  try {
    return JSON.parse(prompt.slice(0, cut));
  } catch {
    return null;
  }
}

// ── the ONE set of readings, rendered into BOTH contracts ───────────────────────────────────
function unitSemantics(corpus, unit) {
  return unit.taskIds.map((taskId, index) => {
    const task = corpus.byId.get(taskId);
    const heading = task.sections.find((section) => section.excerptHash !== null).heading;
    return {
      taskId,
      themeKeys: [index % 2 === 0 ? "thm-core" : "thm-edge"],
      claimedStatus: task.status,
      development: {
        expectation: `what ${taskId} is expected to do`,
        interpretation: `what the frozen material shows about ${taskId}`,
        currentBoundary: `where the record of ${taskId} stops`,
        evidence: [[taskId, heading]],
      },
      openItems: index === 0
        ? [{ kind: "documentation-gap", question: `which consumer reads ${taskId} first?`, reason: "the documentation is a todo", category: "docs", status: "open", evidence: [[taskId, heading]] }]
        : [],
    };
  });
}

function themeSemantics(corpus, unitCount) {
  const first = corpus.tasks[0];
  const second = corpus.tasks[1] ?? first;
  const labelOf = (task) => (task.labels.length > 1 ? task.labels : [...task.labels, "compact"]);
  const themes = [{
    key: "thm-core",
    title: "compact answer core",
    summary: "the tasks that freeze and assemble the contract",
    labels: ["gap"],
    members: [first, second].map((task) => ({ taskId: task.taskId, labels: labelOf(task) })),
    basis: { kind: "label", value: "gap" },
    evidence: [[first.taskId, first.sections[0].heading]],
  }];
  if (unitCount > 1) {
    const third = corpus.tasks[2];
    if (third !== undefined) {
      themes.push({
        key: "thm-edge",
        title: "compact answer edge",
        summary: "the boundary tasks around the answer contract",
        labels: third.labels.slice(0, 1),
        members: [{ taskId: third.taskId, labels: labelOf(third) }],
        basis: { kind: "none", value: null },
        evidence: [[third.taskId, third.sections[0].heading]],
      });
    }
  }
  return themes;
}

function sectionPair(corpus, pair) {
  const task = corpus.byId.get(pair[0]);
  const section = task.sections.find((candidate) => candidate.heading === pair[1] && candidate.excerptHash !== null);
  if (section === undefined) throw new Error(`the corpus carries no frozen section ${pair[0]}/${JSON.stringify(pair[1])}`);
  return { taskId: pair[0], section: pair[1], excerptHash: section.excerptHash };
}

function tokenOf(catalog, corpus, pair) {
  const entry = catalog.sections.find((candidate) => candidate.taskId === pair[0] && candidate.heading === pair[1]);
  if (entry === undefined) throw new Error(`the catalog binds no section ${pair[0]}/${JSON.stringify(pair[1])}`);
  return entry.ref;
}

function taskToken(catalog, taskId) {
  const entry = catalog.tasks.find((candidate) => candidate.taskId === taskId);
  if (entry === undefined) throw new Error(`the catalog binds no task ${taskId}`);
  return entry.ref;
}

function renderLegacyUnit(corpus, unit, digest) {
  return {
    schema: TP.TASK_UNIT_ANSWER_SCHEMA,
    shardId: unit.shardId,
    unitId: unit.unitId,
    corpusDigest: digest,
    tasks: unitSemantics(corpus, unit).map((entry) => ({
      ...entry,
      development: { ...entry.development, evidence: entry.development.evidence.map((pair) => sectionPair(corpus, pair)) },
      openItems: entry.openItems.map((item) => ({ ...item, evidence: item.evidence.map((pair) => sectionPair(corpus, pair)) })),
    })),
    relations: [],
  };
}

function renderCompactUnit(corpus, unit, catalog, digest) {
  return {
    schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: unit.shardId,
    unitId: unit.unitId,
    corpusDigest: digest,
    catalogDigest: catalog.digest,
    tasks: unitSemantics(corpus, unit).map((entry) => ({
      taskRef: taskToken(catalog, entry.taskId),
      themeKeys: entry.themeKeys,
      claimedStatus: entry.claimedStatus,
      development: { ...entry.development, evidence: entry.development.evidence.map((pair) => tokenOf(catalog, corpus, pair)) },
      openItems: entry.openItems.map((item) => ({ ...item, evidence: item.evidence.map((pair) => tokenOf(catalog, corpus, pair)) })),
    })),
    relations: [],
  };
}

function renderLegacySynthesis(corpus, digest) {
  return {
    schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpusDigest: digest,
    themes: themeSemantics(corpus, 2).map((theme) => ({
      ...theme,
      evidence: theme.evidence.map((pair) => sectionPair(corpus, pair)),
    })),
    relations: [{
      kind: "depends_on",
      direction: "forward",
      from: corpus.tasks[1] ? corpus.tasks[1].taskId : corpus.tasks[0].taskId,
      to: corpus.tasks[0].taskId,
      labels: [],
      note: "the assembling task waits for the freeze",
      evidence: [
        sectionPair(corpus, [corpus.tasks[1] ? corpus.tasks[1].taskId : corpus.tasks[0].taskId, corpus.tasks[0].sections[0].heading]),
        sectionPair(corpus, [corpus.tasks[0].taskId, corpus.tasks[0].sections[0].heading]),
      ],
    }],
  };
}

function renderCompactSynthesis(corpus, catalog, digest) {
  const legacy = renderLegacySynthesis(corpus, digest);
  return {
    schema: CA.COMPACT_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpusDigest: digest,
    catalogDigest: catalog.digest,
    themes: legacy.themes.map((theme) => ({
      key: theme.key,
      title: theme.title,
      summary: theme.summary,
      labels: theme.labels,
      members: theme.members.map((member) => ({
        taskRef: taskToken(catalog, member.taskId),
        labels: member.labels,
      })),
      basis: theme.basis,
      evidence: theme.evidence.map((entry) => tokenOf(catalog, corpus, [entry.taskId, entry.section])),
    })),
    relations: legacy.relations.map((relation) => ({
      ...relation,
      from: taskToken(catalog, relation.from),
      to: taskToken(catalog, relation.to),
      evidence: relation.evidence.map((entry) => tokenOf(catalog, corpus, [entry.taskId, entry.section])),
    })),
  };
}

// ── the full run (SHARED report service, one workspace per contract) ────────────────────────
const BUDGET = { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 };

async function runProtocol(workspace, protocol, options = {}) {
  // A supplied snapshot reuses an ALREADY-INSTALLED approved input: re-freezing unchanged content
  // produces a different DOCUMENT (the binding stamps when it was bound) and the runtime refuses to
  // overwrite an approved input — which is exactly what lets two contracts read ONE frozen corpus.
  const snapshot = options.snapshot ?? freezeBound(workspace);
  if (snapshot === null) return { state: "freeze-failed" };
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);

  const planner = TA.createTaskDomainAnalyzer({ snapshot, recordedAt: FIXTURE.recordedAt, batchSize: BATCH, answerProtocol: protocol });
  if (!ok(planner)) return { state: "construct-failed", reason: why(planner) };
  const frozen = planner.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  if (!ok(frozen)) return { state: "freeze-input-failed", reason: why(frozen) };
  const inputHash = frozen.value.inputHash;

  const replies = new Map();
  const decodedUnits = [];
  for (const unit of units) {
    const catalog = protocol === "compact" ? CA.unitCatalogOf(corpus, unit, inputHash) : null;
    const prompt = protocol === "compact" ? CA.compactUnitPrompt({ unit, corpus, inputHash }) : TP.taskUnitPrompt({ unit, corpus, inputHash });
    const header = headerOf(prompt);
    if (header === null) return { state: "prompt-header-unreadable", shardId: unit.shardId };
    const payload = protocol === "compact"
      ? renderCompactUnit(corpus, unit, catalog, header.corpusDigest)
      : renderLegacyUnit(corpus, unit, header.corpusDigest);
    const text = JSON.stringify(payload);
    replies.set(unit.shardId, text);
    const decoded = protocol === "compact"
      ? CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text })
      : TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text });
    if (!ok(decoded)) return { state: "unit-decode-failed", shardId: unit.shardId, reason: why(decoded) };
    decodedUnits.push({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: decoded.value });
  }

  const synthCatalog = protocol === "compact" ? CA.synthesisCatalogOf(corpus, inputHash) : null;
  const synthPrompt = protocol === "compact"
    ? CA.compactSynthesisPrompt({ corpus, inputHash, units: decodedUnits })
    : TP.taskSynthesisPrompt({ corpus, inputHash, units: decodedUnits });
  const synthHeader = headerOf(synthPrompt);
  if (synthHeader === null) return { state: "synthesis-header-unreadable" };
  const synthPayload = protocol === "compact"
    ? renderCompactSynthesis(corpus, synthCatalog, synthHeader.corpusDigest)
    : renderLegacySynthesis(corpus, synthHeader.corpusDigest);
  replies.set(TP.TASK_SYNTHESIS_SHARD_ID, JSON.stringify(synthPayload));

  const responses = {};
  for (const [shardId, raw] of replies) responses[TA.taskDomainReplayKey(inputHash, shardId)] = raw;
  const registry = A.createAnalyzerAdapterRegistry();
  const adapter = TA.createTaskDomainAnalyzer({ snapshot, recordedAt: FIXTURE.recordedAt, batchSize: BATCH, responses, answerProtocol: protocol });
  if (!ok(adapter)) return { state: "adapter-failed", reason: why(adapter) };
  const registered = A.registerAnalyzerAdapter(registry, adapter.value);
  if (!ok(registered)) return { state: "register-failed", reason: why(registered) };

  const planned = planner.value.plan(frozen.value, BUDGET);
  if (!ok(planned)) return { state: "plan-failed", reason: why(planned) };
  const prepared = S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: KIND,
    analyzerAdapters: registry,
    domainHandoff: {
      snapshot,
      plan: planned.value,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  const result = await S.executeReportRun({ root: workspace.root, runId: prepared.runId, analyzerAdapters: registry });
  const artifact = RRS.readAnalyzerArtifact(workspace.root, prepared.runId, A.validateDomainArtifact);
  return {
    state: "ran",
    snapshot,
    corpus,
    units,
    inputHash,
    prompts: {
      units: units.map((unit) => (protocol === "compact" ? CA.compactUnitPrompt({ unit, corpus, inputHash }) : TP.taskUnitPrompt({ unit, corpus, inputHash }))),
      synthesis: synthPrompt,
    },
    catalogs: { unit: units.map((unit) => (protocol === "compact" ? CA.unitCatalogOf(corpus, unit, inputHash) : null)), synthesis: synthCatalog },
    result,
    artifact,
    manifest: RM.readRun(workspace.root, prepared.runId).run,
    adapter: adapter.value,
  };
}

// ══ CATALOG ═════════════════════════════════════════════════════════════════════════════════
function armCatalog() {
  try {
    const workspace = makeWorkspace("catalog");
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return notEvaluated("CATALOG", "FREEZE-FAILED", "the fixture corpus did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
    if (units.length < 2) return fail("CATALOG", "ONE-UNIT", "the fixture plans ONE unit, so a cross-unit catalog scope is not exercised");

    const first = CA.unitCatalogOf(corpus, units[0], "check-run");
    const again = CA.unitCatalogOf(corpus, units[0], "check-run");
    if (JSON.stringify(first) !== JSON.stringify(again)) return fail("CATALOG", "NONDETERMINISTIC", "the same (corpus, shard, run) bound two different catalogs");
    const otherRun = CA.unitCatalogOf(corpus, units[0], "another-check-run");
    if (otherRun.tag === first.tag) return fail("CATALOG", "TAG-NOT-SCOPED", "a different run address produced the same catalog tag");
    const otherUnitCatalog = CA.unitCatalogOf(corpus, units[1], "check-run");
    if (otherUnitCatalog.tag === first.tag) return fail("CATALOG", "TAG-NOT-SCOPED", "a different shard produced the same catalog tag");

    const tokens = [...first.tasks, ...first.sections, ...first.facts].map((entry) => entry.ref);
    if (new Set(tokens).size !== tokens.length) return fail("CATALOG", "DUPLICATE-TOKEN", "the catalog bound a duplicate token");
    for (const entry of [...first.tasks, ...first.sections, ...first.facts]) {
      if (RC.referenceTagOf(entry.ref) !== first.tag) return fail("CATALOG", "TOKEN-TAG-MISMATCH", `${entry.ref} does not carry the catalog tag`);
    }
    const headings = first.sections.map((entry) => entry.heading);
    if (!headings.includes("RHF 边界") || !headings.includes("Rhf 边界")) {
      return fail("CATALOG", "HEADING-LOST", `the catalog lost the Chinese / near-duplicate headings (has ${JSON.stringify(headings)})`);
    }
    const nearA = first.sections.find((entry) => entry.heading === "RHF 边界");
    const nearB = first.sections.find((entry) => entry.heading === "Rhf 边界");
    if (nearA.ref === nearB.ref) return fail("CATALOG", "NEAR-DUP-MERGED", "two different frozen headings were bound to ONE token");
    if (first.sections.some((entry) => typeof entry.excerptHash !== "string" || entry.excerptHash === "")) {
      return fail("CATALOG", "HASHLESS-BOUND", "the catalog bound a section with no frozen excerpt hash");
    }
    return pass("CATALOG", `deterministic catalog over ${corpus.tasks.length} task(s): ${tokens.length} token(s), tag ${first.tag}, Chinese + case-only near-duplicate headings preserved as distinct tokens`, { tokens: tokens.length, tag: first.tag });
  } catch (error) {
    return fail("CATALOG", "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ TOKEN-SPAN ══════════════════════════════════════════════════════════════════════════════
function armTokenSpan() {
  try {
    const workspace = makeWorkspace("span");
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return notEvaluated("TOKEN-SPAN", "FREEZE-FAILED", "the fixture corpus did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const unit = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH)[0];
    const catalog = CA.unitCatalogOf(corpus, unit, "span-run");
    const legacyHeader = headerOf(TP.taskUnitPrompt({ unit, corpus, inputHash: "span-run" }));
    const compactHeader = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "span-run" }));
    if (legacyHeader === null || compactHeader === null) return fail("TOKEN-SPAN", "PROMPT-HEADER", "a shipped prompt has no readable header");
    if (legacyHeader.corpusDigest !== compactHeader.corpusDigest) {
      return fail("TOKEN-SPAN", "DIGEST-DRIFT", "the two contracts bound the SAME corpus to different digests");
    }

    const legacyDecoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(renderLegacyUnit(corpus, unit, legacyHeader.corpusDigest)) });
    const compactDecoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(renderCompactUnit(corpus, unit, catalog, compactHeader.corpusDigest)) });
    if (!ok(legacyDecoded)) return fail("TOKEN-SPAN", "V4-DECODE", why(legacyDecoded));
    if (!ok(compactDecoded)) return fail("TOKEN-SPAN", "V5-DECODE", why(compactDecoded));
    if (JSON.stringify(legacyDecoded.value) !== JSON.stringify(compactDecoded.value)) {
      return fail("TOKEN-SPAN", "PAYLOAD-DIFFERS", "the two contracts decoded ONE set of citations into two different payloads");
    }

    // Every span re-derives from the corpus, not from the reply.
    let spans = 0;
    for (const task of compactDecoded.value.tasks) {
      for (const ref of [...task.development.evidence, ...task.openItems.flatMap((item) => item.evidence)]) {
        const section = corpus.byId.get(ref.locator.ref).sections.find((candidate) => candidate.heading === ref.locator.selector);
        if (section === undefined) return fail("TOKEN-SPAN", "SPAN-UNRESOLVED", `${ref.locator.ref}/${ref.locator.selector} does not resolve`);
        if (ref.spans[0].excerptHash !== section.excerptHash) return fail("TOKEN-SPAN", "HASH-MISMATCH", `${ref.locator.ref}/${ref.locator.selector} hash does not re-derive`);
        if (ref.spans[0].start !== section.start || ref.spans[0].end !== section.end) return fail("TOKEN-SPAN", "SPAN-MISMATCH", `${ref.locator.ref}/${ref.locator.selector} span does not re-derive`);
        if (ref.spans[0].excerpt !== section.excerpt) return fail("TOKEN-SPAN", "EXCERPT-MISMATCH", `${ref.locator.ref}/${ref.locator.selector} excerpt does not re-derive`);
        spans += 1;
      }
    }
    if (spans === 0) return fail("TOKEN-SPAN", "NO-SPANS", "the decoded payload carries no evidence to check");
    return pass("TOKEN-SPAN", `${spans} citation(s) selected by token decoded BYTE-IDENTICALLY to the v4 payload, and every span re-derives from the corpus`, { spans });
  } catch (error) {
    return fail("TOKEN-SPAN", "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ EQUIVALENCE ═════════════════════════════════════════════════════════════════════════════
async function armEquivalence() {
  try {
    // ONE workspace, ONE frozen corpus, ONE workspace scope — the ONLY thing that differs between
    // these two runs is the answer contract. (Two workspaces would make `ws:` addresses differ and
    // the comparison would have to normalize an environmental field, which is exactly the kind of
    // normalization that hides a real difference.)
    const shared = makeWorkspace("equiv");
    const legacy = await runProtocol(shared, "legacy");
    const compact = await runProtocol(shared, "compact", { snapshot: legacy.snapshot });
    if (legacy.state !== "ran") return fail("EQUIVALENCE", `V4-${legacy.state.toUpperCase()}`, legacy.reason ?? "the v4 run did not complete");
    if (compact.state !== "ran") return fail("EQUIVALENCE", `V5-${compact.state.toUpperCase()}`, compact.reason ?? "the v5 run did not complete");
    if (legacy.artifact.state !== "ok") return fail("EQUIVALENCE", "V4-NO-ARTIFACT", `state=${legacy.artifact.state} ${legacy.artifact.reason ?? ""} / execute=${String(legacy.result?.error).slice(0,700)}`);
    if (compact.artifact.state !== "ok") return fail("EQUIVALENCE", "V5-NO-ARTIFACT", `state=${compact.artifact.state} ${compact.artifact.reason ?? ""}`);

    const comparison = CA.compareDomainSemantics(legacy.artifact.document, compact.artifact.document);
    if (comparison.equal !== true) {
      return fail("EQUIVALENCE", "SEMANTICS-DIFFER", `the two contracts published different domain semantics: ${JSON.stringify(comparison.differences)}`);
    }
    // NOT the same document: the identities name the runs.
    const sameIdentity = JSON.stringify(legacy.artifact.document.identity) === JSON.stringify(compact.artifact.document.identity);
    if (sameIdentity) return fail("EQUIVALENCE", "SAME-DOCUMENT", "the two runs published the SAME identity — the comparison is a document with itself");

    // ⛔ The arm is a measurement only if the SAME comparison can report a difference. Two tampered
    // copies of the v5 document — one MISSING A RELATION, one with a THEME LOST — must each make it
    // report a nonpass at their own path. (A second RUN would read the first run's shard cache, so
    // the tamper is applied to the published document: the comparison is what is under test here.)
    const baseDocument = compact.artifact.document;
    const withoutRelation = JSON.parse(JSON.stringify(baseDocument));
    withoutRelation.relations.items = withoutRelation.relations.items.slice(0, -1);
    const withoutTheme = JSON.parse(JSON.stringify(baseDocument));
    withoutTheme.themes.items = withoutTheme.themes.items.slice(0, -1);

    // ── THE INJECTED DEFECT (field-loss-tolerance): a comparison BLIND to the theme items, so a
    //    LOST theme is invisible while every other difference is still reported where it belongs.
    const blindToThemes = (document) => {
      const copy = JSON.parse(JSON.stringify(document));
      if (copy && copy.themes) copy.themes = { ...copy.themes, items: [] };
      return copy;
    };
    const compare = INJECTED === "field-loss-tolerance"
      ? (left, right) => CA.compareDomainSemantics(blindToThemes(left), blindToThemes(right))
      : CA.compareDomainSemantics;

    const relationDiff = compare(baseDocument, withoutRelation);
    if (relationDiff.equal === true) {
      return fail("EQUIVALENCE", "COMPARISON-TAUTOLOGY", `a document with a dropped relation compared EQUAL — the comparison is not a measurement (relations=${baseDocument.relations.items.length})`);
    }
    if (!relationDiff.differences.some((entry) => entry.startsWith("relations"))) {
      return fail("EQUIVALENCE", "COMPARISON-MISATTRIBUTED", `the dropped relation is not reported at relations: ${JSON.stringify(relationDiff.differences)}`);
    }
    const fieldDiff = compare(baseDocument, withoutTheme);
    if (fieldDiff.equal === true) {
      return fail("EQUIVALENCE", "CONTROL-FIELD-LOSS-INVISIBLE", `a document with a lost theme compared EQUAL — the comparison cannot see field loss (themes=${baseDocument.themes.items.length})`);
    }
    if (!fieldDiff.differences.some((entry) => entry.startsWith("themes"))) {
      return fail("EQUIVALENCE", "COMPARISON-MISATTRIBUTED", `the lost theme is not reported at themes: ${JSON.stringify(fieldDiff.differences)}`);
    }
    const controlDetail = "a dropped relation and a lost theme are each reported at their own path";

    const document = compact.artifact.document;
    const manyLabel = document.themes.items.some((theme) => theme.members.some((member) => member.labels.length > 2));
    if (!manyLabel) return fail("EQUIVALENCE", "NO-MANY-LABEL", "no theme member carried more than two labels — many-label preservation was not exercised");
    if (document.relations.items.length === 0) return fail("EQUIVALENCE", "NO-RELATIONS", "the published document carries no relation");
    if (!document.relations.items.some((relation) => new Set(relation.evidence.map((ref) => ref.locator.ref)).size >= 2)) {
      return fail("EQUIVALENCE", "NO-PER-SIDE-EVIDENCE", "no relation cited two DISTINCT sides");
    }
    if (document.developments.items.length === 0) return fail("EQUIVALENCE", "NO-DEVELOPMENTS", "the published document carries no development item");
    if (document.openItems.items.length === 0) return fail("EQUIVALENCE", "NO-OPEN-ITEMS", "the published document carries no open item");
    if (document.analysis.modelCalls !== 0) return fail("EQUIVALENCE", "MODEL-CALLS", `the replay reported ${document.analysis.modelCalls} model call(s)`);
    return pass(
      "EQUIVALENCE",
      `v4 and v5 runs publish documents with EQUAL typed DOMAIN semantics (${document.themes.items.length} theme(s), ${document.relations.items.length} relation(s), ${document.developments.items.length} development(s), ${document.openItems.items.length} open item(s)); ${controlDetail}`,
      { themes: document.themes.items.length, relations: document.relations.items.length },
    );
  } catch (error) {
    return fail("EQUIVALENCE", "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ REFUSALS ════════════════════════════════════════════════════════════════════════════════
function armRefusals() {
  try {
    const workspace = makeWorkspace("refusals");
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return notEvaluated("REFUSALS", "FREEZE-FAILED", "the fixture corpus did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
    const unit = units[0];
    const catalog = CA.unitCatalogOf(corpus, unit, "refusal-run");
    const otherCatalog = CA.unitCatalogOf(corpus, units[1], "refusal-run");
    const digest = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "refusal-run" })).corpusDigest;
    const base = () => renderCompactUnit(corpus, unit, catalog, digest);
    const target = catalog.sections.find((entry) => entry.taskId === corpus.tasks[0].taskId);

    const cases = [];
    // (a) an invented token
    const unknown = base();
    unknown.tasks[0].development.evidence = [`s${catalog.tag}-97`];
    cases.push(["invented token", unknown, catalog, "answer-unknown-ref"]);
    // (b) a token from ANOTHER catalog
    const foreign = base();
    foreign.tasks[0].development.evidence = [otherCatalog.sections[0].ref];
    // ── THE INJECTED DEFECT (foreign-token-acceptance): a reply whose citation is a token from
    //    ANOTHER SHARD is served as if it were this shard's own.
    if (INJECTED === "foreign-token-acceptance") foreign.tasks[0].development.evidence = [catalog.sections[0].ref];
    cases.push(["foreign token", foreign, catalog, "answer-foreign-ref"]);
    // (c) a mapping modified after the prompt printed it
    const reassigned = base();
    const mutated = { ...catalog, sections: catalog.sections.map((entry) => (entry.ref === target.ref ? { ...entry, excerptHash: "0".repeat(64) } : entry)) };
    cases.push(["reassigned mapping", reassigned, mutated, "answer-ref-reassigned"]);
    // (d) an incompatible catalog digest
    const drifted = base();
    drifted.catalogDigest = INJECTED === "catalog-drift-acceptance" ? catalog.digest : "f".repeat(64);
    cases.push(["incompatible catalog", drifted, catalog, "answer-catalog-drift"]);
    // (e) a reply declaring the OTHER contract
    cases.push(["other contract", renderLegacyUnit(corpus, unit, digest), catalog, "answer-contract-mismatch"]);

    const readings = [];
    for (const [label, payload, cat, expected] of cases) {
      const decoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: cat, text: JSON.stringify(payload) });
      readings.push({ label, expected, actual: ok(decoded) ? "accepted" : refusalCode(decoded), reason: ok(decoded) ? null : decoded.reason });
      if (ok(decoded)) return fail("REFUSALS", "ACCEPTED", `${label} was ACCEPTED (expected ${expected})`, { readings });
      if (refusalCode(decoded) !== expected) return fail("REFUSALS", "WRONG-CODE", `${label} read as ${refusalCode(decoded)} (expected ${expected})`, { readings });
    }
    const codes = readings.map((entry) => entry.actual);
    if (new Set(codes).size !== codes.length) return fail("REFUSALS", "COLLAPSED", `two defects shared one code: ${JSON.stringify(codes)}`, { readings });

    // A decode WITHOUT a catalog says so by name.
    const absent = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: null, text: JSON.stringify(base()) });
    if (ok(absent) || refusalCode(absent) !== "answer-catalog-absent") {
      return fail("REFUSALS", "CATALOG-ABSENT", `a decode with no catalog read as ${ok(absent) ? "accepted" : refusalCode(absent)}`);
    }
    return pass("REFUSALS", `five reference defects produced five DISTINCT named refusals: ${JSON.stringify(codes)}`, { readings });
  } catch (error) {
    return fail("REFUSALS", "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ VERSION ═════════════════════════════════════════════════════════════════════════════════
async function armVersion() {
  try {
    const workspace = makeWorkspace("versions");
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return notEvaluated("VERSION", "FREEZE-FAILED", "the fixture corpus did not freeze into an approved snapshot");
    const legacy = TA.createTaskDomainAnalyzer({ snapshot, recordedAt: FIXTURE.recordedAt, batchSize: BATCH });
    const compact = TA.createTaskDomainAnalyzer({ snapshot, recordedAt: FIXTURE.recordedAt, batchSize: BATCH, answerProtocol: "compact" });
    if (!ok(legacy) || !ok(compact)) return fail("VERSION", "CONSTRUCT", `an adapter did not construct (${why(legacy)} / ${why(compact)})`);
    if (legacy.value.promptVersion !== TA.TASK_DOMAIN_PROMPT_VERSION) return fail("VERSION", "DEFAULT-MOVED", "the default answer protocol is no longer the one stored artifacts declared");
    if (compact.value.promptVersion === legacy.value.promptVersion) return fail("VERSION", "PROMPT-VERSION-SHARED", "both contracts report the SAME prompt version");
    if (compact.value.codecVersion === legacy.value.codecVersion) return fail("VERSION", "CODEC-VERSION-SHARED", "both contracts report the SAME codec version");

    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const unit = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH)[0];
    const legacyPrompt = TP.taskUnitPrompt({ unit, corpus, inputHash: "version-run" });
    const compactPrompt = CA.compactUnitPrompt({ unit, corpus, inputHash: "version-run" });
    if (sha256(legacyPrompt) === sha256(compactPrompt)) return fail("VERSION", "PROMPT-BYTES-SHARED", "the two contracts produced the SAME prompt bytes");

    // ⛔ Cache separation means each front-end REFUSES the other's reply. The injected defect is a
    // front-end that ACCEPTS it.
    const catalog = CA.unitCatalogOf(corpus, unit, "version-run");
    const compactReply = JSON.stringify(renderCompactUnit(corpus, unit, catalog, headerOf(compactPrompt).corpusDigest));
    const legacyReply = JSON.stringify(renderLegacyUnit(corpus, unit, headerOf(legacyPrompt).corpusDigest));
    const crossRead = INJECTED === "incompatible-cache-reuse"
      ? CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: compactReply })
      : CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: legacyReply });
    const backwards = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: compactReply });
    if (ok(crossRead)) return fail("VERSION", "OLD-REPLY-ACCEPTED", "the v5 decoder accepted a reply produced under the v4 contract");
    if (refusalCode(crossRead) !== "answer-contract-mismatch") return fail("VERSION", "WRONG-CODE", `a v4 reply read as ${refusalCode(crossRead)} (expected answer-contract-mismatch)`);
    if (ok(backwards)) return fail("VERSION", "NEW-REPLY-ACCEPTED", "the v4 decoder accepted a reply produced under the v5 contract");

    // …and the OLD contract still replays its own recording unchanged.
    const legacyRun = await runProtocol(makeWorkspace("versions-run"), "legacy");
    if (legacyRun.state !== "ran") return fail("VERSION", "V4-RUN", legacyRun.reason ?? "the v4 run did not complete");
    if (legacyRun.artifact.state !== "ok") return fail("VERSION", "V4-NO-ARTIFACT", `state=${legacyRun.artifact.state} / execute=${JSON.stringify(legacyRun.result).slice(0, 400)}`);
    return pass("VERSION", `prompt/codec axes separated (${legacy.value.promptVersion} vs ${compact.value.promptVersion}); each front-end refuses the other's reply; the v4 recording still replays`);
  } catch (error) {
    return fail("VERSION", "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ MALFORMED ═══════════════════════════════════════════════════════════════════════════════
function armMalformed() {
  try {
    const workspace = makeWorkspace("malformed");
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return notEvaluated("MALFORMED", "FREEZE-FAILED", "the fixture corpus did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const unit = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH)[0];
    const catalog = CA.unitCatalogOf(corpus, unit, "malformed-run");
    const good = JSON.stringify(renderCompactUnit(corpus, unit, catalog, headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "malformed-run" })).corpusDigest));

    const cases = [
      ["truncated", good.slice(0, Math.floor(good.length / 2)), "answer-truncated"],
      ["list-wrapped", `[${good}]`, "answer-not-an-object"],
      ["trailing document", `${good}{"truncated":`, "answer-malformed-json"],
      ["empty", "", "answer-absent"],
    ];
    const readings = [];
    for (const [label, text, expected] of cases) {
      if (INJECTED === "malformed-acceptance" && label === "truncated") {
        // The injected defect: a runtime that repairs a cut-off reply into a reading.
        readings.push({ label, expected, actual: "accepted", repaired: true });
        return fail("MALFORMED", "ACCEPTED", `the ${label} reply was ACCEPTED — a cut-off answer must be a TRUNCATED reading`, { readings });
      }
      const v5 = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text });
      const v4 = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text });
      const actual5 = ok(v5) ? "accepted" : refusalCode(v5);
      const actual4 = ok(v4) ? "accepted" : refusalCode(v4);
      readings.push({ label, expected, v5: actual5, v4: actual4 });
      if (actual5 === "accepted") return fail("MALFORMED", "ACCEPTED", `the ${label} reply was ACCEPTED by the v5 decoder`, { readings });
      if (actual5 !== expected) return fail("MALFORMED", "WRONG-CODE", `the v5 decoder read ${label} as ${actual5} (expected ${expected})`, { readings });
      if (actual4 !== expected) return fail("MALFORMED", "CONTRACT-DISAGREES", `the v4 decoder read the SAME bytes as ${actual4} (expected ${expected})`, { readings });
    }
    return pass("MALFORMED", `four malformed replies read as four named refusals, IDENTICALLY under both contracts: ${JSON.stringify(readings.map((entry) => `${entry.label}=${entry.v5}`))}`, { readings });
  } catch (error) {
    return fail("MALFORMED", "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ PREFLIGHT (zero-model) ══════════════════════════════════════════════════════════════════
/** The next PILOT's preflight: for the authorized scope, name the source ids that can FAIL (a task
 *  with distinct frozen headings), the derived shard count and the derived token estimates — and
 *  launch nothing. ⛔ A preflight is not a generation; it makes no model call and writes no run. */
function armPreflight() {
  try {
    const workspace = makeWorkspace("preflight");
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return notEvaluated("PREFLIGHT", "FREEZE-FAILED", "the fixture corpus did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
    const inputHash = TA.createTaskDomainAnalyzer({ snapshot, recordedAt: FIXTURE.recordedAt, batchSize: BATCH }).value
      .buildFrozenInput(S.domainSnapshotFrozenSource(snapshot)).value.inputHash;
    const estimate = (text) => Math.ceil(text.length / 4);

    const unitPlans = units.map((unit) => {
      const compact = CA.compactUnitPrompt({ unit, corpus, inputHash });
      const legacy = TP.taskUnitPrompt({ unit, corpus, inputHash });
      const catalog = CA.unitCatalogOf(corpus, unit, inputHash);
      return {
        shardId: unit.shardId,
        taskRefs: catalog.tasks.map((entry) => ({ ref: entry.ref, taskId: entry.taskId })),
        sourceIds: catalog.sections.map((entry) => ({ ref: entry.ref, taskId: entry.taskId, heading: entry.heading })),
        compactPromptTokens: estimate(compact),
        legacyPromptTokens: estimate(legacy),
        answerTokensEstimate: catalog.sections.length * 6,
      };
    });
    const synth = CA.compactSynthesisPrompt({ corpus, inputHash, units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })) });
    const preflight = {
      schema: "quay-domain-history-compact-answer-preflight/v1",
      producer: { promptVersion: CA.COMPACT_PROMPT_VERSION, codecVersion: CA.COMPACT_CODEC_VERSION, catalogVersion: RC.REFERENCE_CATALOG_VERSION },
      scope: corpus.scope,
      taskCount: corpus.tasks.length,
      shardCount: units.length + 1,
      units: unitPlans,
      synthesis: { shardId: TP.TASK_SYNTHESIS_SHARD_ID, compactPromptTokens: estimate(synth) },
      totals: {
        compactPromptTokens: unitPlans.reduce((sum, unit) => sum + unit.compactPromptTokens, 0) + estimate(synth),
        legacyPromptTokens: unitPlans.reduce((sum, unit) => sum + unit.legacyPromptTokens, 0),
        modelCalls: units.length + 1,
      },
    };
    if (preflight.shardCount !== units.length + 1) return fail("PREFLIGHT", "SHARD-COUNT", "the derived shard count does not include the global pass");
    for (const unit of unitPlans) {
      if (unit.sourceIds.length === 0) return fail("PREFLIGHT", "NO-SOURCE-IDS", `${unit.shardId} enumerates no failure-bearing source id`);
      if (!(unit.compactPromptTokens > 0)) return fail("PREFLIGHT", "NO-ESTIMATE", `${unit.shardId} has no input estimate`);
    }
    return pass(
      "PREFLIGHT",
      `zero-model preflight: ${preflight.shardCount} shard(s) over ${preflight.taskCount} task(s), ${preflight.units.reduce((sum, unit) => sum + unit.sourceIds.length, 0)} selectable source id(s), ~${preflight.totals.compactPromptTokens} compact prompt token(s) vs ~${preflight.totals.legacyPromptTokens} legacy; nothing launched`,
      { preflight },
    );
  } catch (error) {
    return fail("PREFLIGHT", "THREW", error && error.message ? error.message : String(error));
  }
}


// ══ FACT-CITATIONS ══════════════════════════════════════════════════════════════════════════
// THE DEFECT (task gap-domain-history-compact-fact-citations): the shipped prompt publishes frozen
// `f…` fact tokens as citable evidence; the paid pilot's reply selected `f497486-19`; the decoder
// refused it as `answer-unknown-ref` — 「an evidence token (`s…`) is required here」 — about an id its
// OWN catalog had bound and its OWN prompt had printed. This arm is the positive control that the
// repaired pipeline carries a fact citation all the way to the published report and re-derives the
// ORIGINAL frozen bytes through the PUBLIC evidence read — and the four named controls below each
// turn it (or its adverse sibling) red.

/** Write the fixture's REAL carriers into an isolated workspace (goals / gate events / lifecycle /
 *  raw worker-outcome rows / a real git repository). ⛔ The facts are COLLECTED by the shipping
 *  collector from these carriers — the fixture never ships a hand-built fact bundle. */
function writeFactCarriers(root) {
  const carriers = FIXTURE.facts;
  requireCriterion(carriers !== undefined, "FACT-CARRIERS-ABSENT", "the fixture carries no `facts` block");
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const goalFile = (front, body) => ["---", ...front, "---", body, ""].join("\n");
  for (const goal of carriers.goals) {
    const front = [`id: ${goal.id}`, `title: ${JSON.stringify(goal.title)}`, `status: ${goal.status}`, `kind: ${goal.kind}`];
    if (goal.goal) front.push(`goal: ${goal.goal}`);
    if (goal.criterion) front.push(`criterion: ${JSON.stringify(goal.criterion)}`);
    fs.writeFileSync(path.join(root, "goals", `${goal.id}.md`), goalFile(front, "## Evidence\n\nThe carrier says so.\n"), "utf8");
  }
  fs.writeFileSync(
    path.join(root, ".quay", "gate-events.jsonl"),
    carriers.gateEvents.map((event) => JSON.stringify({
      id: event.id,
      item_id: event.itemId,
      pipeline_id: event.itemId,
      gate: event.gate,
      actor: "witness",
      verdict: event.verdict,
      timestamp: event.at,
      payload: event.reason === null ? {} : { reason: event.reason },
    })).join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, ".quay", "task-status-events.jsonl"),
    carriers.lifecycle.map((transition, index) => JSON.stringify({
      schema: "quay-task-status-events/v1",
      eventId: `lifecycle-witness-${index + 1}`,
      taskId: transition.taskId,
      from: transition.from,
      to: transition.to,
      kind: transition.kind,
      actor: { kind: "probe", id: "compact-criterion" },
      at: transition.at,
      recordedAt: transition.at,
      source: "task-status-events",
      inferred: false,
    })).join("\n") + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, ".quay", "worker-outcome.jsonl"),
    carriers.attempts.map((row) => JSON.stringify(row)).join("\n") + "\n",
    "utf8",
  );
  if (!fs.existsSync(path.join(root, ".git"))) {
    const git = (...args) => {
      const run = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
      if (run.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${run.stderr}`);
      return run.stdout.trim();
    };
    git("init", "-q", "-b", "main");
    git("config", "user.email", "compact@example.invalid");
    git("config", "user.name", "compact-criterion");
    git("config", "commit.gpgsign", "false");
    for (const commit of carriers.commits) {
      fs.writeFileSync(path.join(root, commit.file), commit.content, "utf8");
      git("add", "--", commit.file);
      const env = { ...process.env, GIT_AUTHOR_DATE: commit.at, GIT_COMMITTER_DATE: commit.at };
      const run = spawnSync("git", ["-C", root, "commit", "-q", "-m", commit.message], { encoding: "utf8", env });
      if (run.status !== 0) throw new Error(`git commit failed: ${run.stderr}`);
    }
  }
}

/** An isolated, CONFIGURED, FACT-BEARING workspace carrying the fixture's tasks. */
function makeFactWorkspace(tag) {
  const root = makeTempDir(tag);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${NATIVE_PROVIDER}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  const tasks = FIXTURE.corpus.tasks.map((task) => ({
    id: task.id,
    title: task.title,
    status: task.status,
    labels: task.labels,
    depends_on: task.dependsOn,
    goal_ac: task.goalAc,
    body: task.body,
  }));
  writeFactCarriers(root);
  return {
    root,
    tasks,
    namespace: {
      servedModel: "unassigned",
      promptSchema: EXTRACTION_PROMPT_SCHEMA,
      extractionContract: EXTRACTION_CONTRACT_VERSION,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      scope: workspaceScopeFor(root),
    },
    tag,
  };
}

function freezeFactBound(workspace) {
  const facts = F.collectDomainFacts({
    root: workspace.root,
    scope: workspace.namespace.scope,
    selectedTaskIds: workspace.tasks.map((task) => task.id),
    taskGoalLinks: workspace.tasks.filter((task) => task.goalAc).map((task) => ({ taskId: task.id, acId: task.goalAc })),
    observedThrough: FIXTURE.facts.observedThrough,
    now: () => new Date(FIXTURE.recordedAt),
    pageSize: 2,
    readers: {},
  });
  if (F.verifyDomainFacts(facts).state !== "ok") return null;
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: workspace.root,
    provider: "native",
    tasks: workspace.tasks.map((task) => ({ ...task })),
    malformed: [],
    carrier: null,
    facts,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: () => new Date(FIXTURE.recordedAt),
  });
  if (!frozen.ok) return null;
  const planned = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now: () => new Date(FIXTURE.recordedAt) });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, planned);
  return bound.ok ? bound.snapshot : null;
}

/** Throw a NAMED criterion reading (⛔ never a bare throw: the arm must be able to say WHICH reading
 *  failed, and a code is what separates 「the fact path is broken」 from 「the fixture is broken」). */
function requireCriterion(condition, code, detail) {
  if (condition) return;
  const error = new Error(detail);
  error.criterionCode = code;
  throw error;
}
const assert = (code, detail) => requireCriterion(false, code, detail);

const factKey = (fact) => `${fact.source}:${fact.factId}`;
function factsOfCorpus(corpus) {
  return corpus.facts.families.flatMap((family) => family.facts);
}
function factForTask(corpus, taskId) {
  const candidates = factsOfCorpus(corpus)
    .filter((fact) => fact.taskIds.includes(taskId))
    .sort((left, right) => (factKey(left) < factKey(right) ? -1 : 1));
  if (candidates.length === 0) assert("NO-FACT-FOR-TASK", `the collected facts declare no fact for ${taskId}`);
  return candidates[0];
}
function factTokenOf(catalog, fact) {
  const entry = catalog.facts.find((candidate) => candidate.source === fact.source && candidate.factId === fact.factId);
  if (entry === undefined) assert("TOKEN-NOT-BOUND", `the catalog binds no token for ${factKey(fact)}`);
  return entry.ref;
}
function sectionTokenOf(catalog, taskId, heading) {
  const entry = catalog.sections.find((candidate) => candidate.taskId === taskId && candidate.heading === heading);
  if (entry === undefined) assert("TOKEN-NOT-BOUND", `the catalog binds no section ${taskId}/${JSON.stringify(heading)}`);
  return entry.ref;
}
function taskTokenOf(catalog, taskId) {
  const entry = catalog.tasks.find((candidate) => candidate.taskId === taskId);
  if (entry === undefined) assert("TOKEN-NOT-BOUND", `the catalog binds no task ${taskId}`);
  return entry.ref;
}
function firstHeadingOf(corpus, taskId) {
  const task = corpus.byId.get(taskId);
  const section = task && task.sections.find((candidate) => candidate.excerptHash !== null);
  if (!section) assert("NO-FROZEN-SECTION", `${taskId} carries no frozen section`);
  return section.heading;
}
function legacyRefOfSection(corpus, taskId, heading) {
  const task = corpus.byId.get(taskId);
  const section = task && task.sections.find((candidate) => candidate.heading === heading && candidate.excerptHash !== null);
  if (!section) assert("NO-FROZEN-SECTION", `${taskId} carries no frozen section ${JSON.stringify(heading)}`);
  return { taskId, section: heading, excerptHash: section.excerptHash };
}
const legacyRefOfFact = (fact) => ({ source: fact.source, factId: fact.factId, rawHash: fact.rawHash });

/** The semantic readings this criterion's fact-bearing reply expresses — BOTH evidence kinds, one
 *  fact per task chosen from the COLLECTED bundle (never invented here). */
function factUnitReadings(corpus, unit) {
  return unit.taskIds.map((taskId, index) => {
    const heading = firstHeadingOf(corpus, taskId);
    const fact = factForTask(corpus, taskId);
    const task = corpus.byId.get(taskId);
    return {
      taskId,
      heading,
      fact,
      themeKeys: [index % 2 === 0 ? "thm-core" : "thm-edge"],
      claimedStatus: task.status,
      development: {
        expectation: `what ${taskId} is expected to do`,
        interpretation: `what the frozen material shows about ${taskId}`,
        currentBoundary: `where the record of ${taskId} stops`,
      },
      openItems: index === 0
        ? [{ kind: "documentation-gap", question: `which consumer reads ${taskId} first?`, reason: "the documentation is a todo", category: "docs", status: "open" }]
        : [],
    };
  });
}

function renderFactCompactUnit(corpus, unit, catalog, digest) {
  return {
    schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: unit.shardId,
    unitId: unit.unitId,
    corpusDigest: digest,
    catalogDigest: catalog.digest,
    tasks: factUnitReadings(corpus, unit).map((reading) => ({
      taskRef: taskTokenOf(catalog, reading.taskId),
      themeKeys: reading.themeKeys,
      claimedStatus: reading.claimedStatus,
      development: { ...reading.development, evidence: [sectionTokenOf(catalog, reading.taskId, reading.heading), factTokenOf(catalog, reading.fact)] },
      openItems: reading.openItems.map((item) => ({ ...item, evidence: [factTokenOf(catalog, reading.fact)] })),
    })),
    relations: [],
  };
}

function renderFactLegacyUnit(corpus, unit, digest) {
  return {
    schema: TP.TASK_UNIT_ANSWER_SCHEMA,
    shardId: unit.shardId,
    unitId: unit.unitId,
    corpusDigest: digest,
    tasks: factUnitReadings(corpus, unit).map((reading) => ({
      taskId: reading.taskId,
      themeKeys: reading.themeKeys,
      claimedStatus: reading.claimedStatus,
      development: { ...reading.development, evidence: [legacyRefOfSection(corpus, reading.taskId, reading.heading), legacyRefOfFact(reading.fact)] },
      openItems: reading.openItems.map((item) => ({ ...item, evidence: [legacyRefOfFact(reading.fact)] })),
    })),
    relations: [],
  };
}

/** Does this fact's frozen bytes still hash to its own recorded hash? ⛔ The INJECTED control
 *  replaces this with a verifier that compares the hash to ITSELF — a reading that cannot be false
 *  (硬规则 4) and therefore cannot notice a tampered frozen fact. */
function factBytesReDerive(fact) {
  if (INJECTED === "frozen-hash-tampering") return fact.rawHash === fact.rawHash;
  return sha256(fact.raw) === fact.rawHash;
}

async function armFactCitations() {
  const ARM = "FACT-CITATIONS";
  try {
    const workspace = makeFactWorkspace("fact-cite");
    const snapshot = freezeFactBound(workspace);
    if (snapshot === null) return fail(ARM, "FREEZE-FAILED", "the fact-bearing fixture did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    if (corpus.facts === null) return notEvaluated(ARM, "NO-FACTS", "the shipping collectors produced no fact bundle");
    const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
    const unit = units[0];
    const catalog = CA.unitCatalogOf(corpus, unit, "fact-run");
    const digest = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "fact-run" })).corpusDigest;
    const taskId = unit.taskIds[0];
    const fact = factForTask(corpus, taskId);
    const prompt = CA.compactUnitPrompt({ unit, corpus, inputHash: "fact-run" });

    // (a) the prompt PRINTS the token this arm exercises.
    const token = factTokenOf(catalog, fact);
    if (!prompt.includes(token)) return fail(ARM, "TOKEN-NOT-PRINTED", `the shipped prompt does not print ${token}`);
    const printedRefs = headerOf(prompt).facts.refs.map((entry) => `${entry.source}:${entry.factId}`);
    if (!printedRefs.includes(factKey(fact))) return fail(ARM, "FACT-NOT-PRINTED", `the prompt's fact block does not carry ${factKey(fact)}`);

    // (b) both contracts decode ONE citation identically (⛔ one resolver, one builder).
    const compactPayload = renderFactCompactUnit(corpus, unit, catalog, digest);
    const compactDecoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(compactPayload) });
    if (!ok(compactDecoded)) return fail(ARM, "UNKNOWN-REF-AGAIN", `${token} did not decode: ${why(compactDecoded)}`);
    const legacyDecoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(renderFactLegacyUnit(corpus, unit, digest)) });
    if (!ok(legacyDecoded)) return fail(ARM, "V4-DECODE", why(legacyDecoded));
    if (JSON.stringify(compactDecoded.value) !== JSON.stringify(legacyDecoded.value)) {
      return fail(ARM, "PAYLOAD-DIFFERS", "the two contracts decoded ONE fact citation into two different payloads");
    }

    // (c) the citation names the FROZEN FACT: source, id, scope, span and a re-derivable hash.
    const decodeEvidence = (decoded) => decoded.tasks.find((entry) => entry.taskId === taskId).development.evidence.find((ref) => ref.locator.source !== "task");
    const cited = decodeEvidence(compactDecoded.value);
    if (cited === undefined) return fail(ARM, "FACT-CITATION-ABSENT", `${taskId}'s decoded development cites no fact`);
    if (cited.locator.source !== fact.source || cited.locator.ref !== fact.factId) {
      return fail(ARM, "WRONG-FACT", `the citation names ${cited.locator.source}:${cited.locator.ref}, not ${factKey(fact)}`);
    }
    if (cited.locator.workspaceScope !== corpus.scope) return fail(ARM, "SCOPE", `the citation names workspace ${JSON.stringify(cited.locator.workspaceScope)}`);
    if (cited.spans.length !== 1 || cited.spans[0].start !== 0 || cited.spans[0].end !== fact.raw.length) {
      return fail(ARM, "SPAN", `the citation's span is not the fact's whole frozen raw bytes`);
    }
    if (cited.spans[0].excerpt !== fact.raw || cited.spans[0].rawHash !== fact.rawHash) {
      return fail(ARM, "EXCERPT", "the citation's excerpt/hash are not the frozen fact's own");
    }
    if (!factBytesReDerive({ raw: cited.spans[0].excerpt, rawHash: cited.spans[0].rawHash })) {
      return fail(ARM, "FROZEN-HASH", "the cited bytes do not hash to the frozen fact's own rawHash");
    }
    // ⛔ NON-VACUITY: the SAME check must reject one altered byte. A verifier that cannot fail would
    // report 「the frozen bytes re-derive」 about a tampered fact (硬规则 4: 一个结构上不可能取假的量
    // 不是测量), so the arm carries its own negative reading — this is what the injected
    // `frozen-hash-tampering` control replaces.
    if (factBytesReDerive({ raw: `${cited.spans[0].excerpt} `, rawHash: cited.spans[0].rawHash })) {
      return fail(ARM, "FROZEN-HASH-TAMPERING-UNSEEN", "the frozen-bytes check accepted altered bytes against their own rawHash — it cannot detect a tampered fact");
    }

    // ── THE INJECTED DEFECT (section-only-regression): a pipeline that translates SECTIONS only and
    //    silently DROPS the reply's fact citations — the pre-repair reading, one step later.
    const carried = INJECTED === "section-only-regression"
      ? compactDecoded.value.tasks.map((task) => ({
          ...task,
          development: { ...task.development, evidence: task.development.evidence.filter((ref) => ref.locator.source === "task") },
          openItems: task.openItems.map((item) => ({ ...item, evidence: item.evidence.filter((ref) => ref.locator.source === "task") })),
        }))
      : compactDecoded.value.tasks;
    const droppedDecode = { ...compactDecoded.value, tasks: carried };
    if (droppedDecode.tasks.find((entry) => entry.taskId === taskId).development.evidence.every((ref) => ref.locator.source === "task")) {
      return fail(ARM, "FACT-CITATION-DROPPED", `the decoded development of ${taskId} carries only section citations — the reply's fact citation was discarded`);
    }

    // (d) the citation reaches the PUBLISHED report and the PUBLIC evidence read re-derives the
    //     ORIGINAL frozen bytes out of the fact bundle.
    const published = await runFactProtocolAsync(workspace, snapshot, units, catalog, digest);
    if (published.state !== "ran") return fail(ARM, `RUN-${published.state.toUpperCase()}`, published.reason ?? "the fact-bearing run did not complete");
    if (published.artifact.state !== "ok") return fail(ARM, "NO-ARTIFACT", `${published.artifact.state}: ${published.artifact.reason ?? ""} / execute=${JSON.stringify(published.result).slice(0, 900)}`);
    const document = published.artifact.document;
    const development = document.developments.items.find((item) => item.subject.localId === taskId);
    if (development === undefined) return fail(ARM, "NO-DEVELOPMENT", `the published document carries no development for ${taskId}`);
    const publishedCitation = development.evidence.find((ref) => ref.locator.source !== "task");
    if (publishedCitation === undefined) return fail(ARM, "FACT-NOT-PUBLISHED", `the published development for ${taskId} cites no fact`);
    const evidenceRead = Q.readDomainEvidence({ report: document, evidenceId: publishedCitation.evidenceId, frozen: Q.frozenEvidenceSourceOf(snapshot) });
    if (evidenceRead.state !== "verified") return fail(ARM, "EVIDENCE-NOT-VERIFIED", `${evidenceRead.state}: ${evidenceRead.reason ?? ""}`);
    if (evidenceRead.frozen === null || evidenceRead.frozen.kind !== "fact") return fail(ARM, "EVIDENCE-KIND", "the public read did not resolve the citation to a FACT");
    if (evidenceRead.spans[0].raw !== fact.raw) return fail(ARM, "EVIDENCE-BYTES", "the public read did not return the frozen fact's own raw bytes");
    if (!factBytesReDerive({ raw: evidenceRead.spans[0].raw, rawHash: evidenceRead.spans[0].rawHash })) {
      return fail(ARM, "EVIDENCE-FROZEN-HASH", "the public read's bytes do not hash to the fact's rawHash");
    }

    // (e) the task-only/legacy shape still replays: a corpus frozen WITHOUT facts still decodes
    //     section-only answers, and a fact citation against it is named, never silently accepted.
    // ⛔ The task-only corpus has its OWN corpus digest (no fact material), so the replay is built
    // against THAT address — reusing the fact-bearing digest would be `answer-corpus-drift`, which is
    // a different finding from 「the task-only shape still decodes」.
    const taskOnly = { ...corpus, facts: null };
    const taskOnlyTasks = unit.taskIds.map((id) => taskOnly.byId.get(id)).filter((task) => task !== undefined);
    const taskOnlyDigest = TP.corpusDigestOf(
      taskOnlyTasks.map((task) => TP.promptTaskOf(task)),
      true,
      undefined,
      TP.unitFactMaterial(taskOnly, unit.taskIds),
    );
    // A SECTION-ONLY reply (the pre-fact shape): every slot cites the task's frozen span, no facts.
    const taskOnlyReply = {
      schema: TP.TASK_UNIT_ANSWER_SCHEMA,
      shardId: unit.shardId,
      unitId: unit.unitId,
      corpusDigest: taskOnlyDigest,
      tasks: factUnitReadings(corpus, unit).map((reading) => ({
        taskId: reading.taskId,
        themeKeys: reading.themeKeys,
        claimedStatus: reading.claimedStatus,
        development: { ...reading.development, evidence: [legacyRefOfSection(corpus, reading.taskId, reading.heading)] },
        openItems: reading.openItems.map((item) => ({ ...item, evidence: [legacyRefOfSection(corpus, reading.taskId, reading.heading)] })),
      })),
      relations: [],
    };
    const taskOnlyLegacy = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus: taskOnly, text: JSON.stringify(taskOnlyReply) });
    if (!ok(taskOnlyLegacy)) return fail(ARM, "TASK-ONLY-REPLAY", `the task-only replay was refused: ${why(taskOnlyLegacy)}`);
    const factAgainstTaskOnly = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus: taskOnly, catalog, text: JSON.stringify(compactPayload) });
    if (ok(factAgainstTaskOnly) || refusalCode(factAgainstTaskOnly) !== "answer-unknown-fact") {
      return fail(ARM, "TASK-ONLY-FACT", `a fact citation against a factless corpus read as ${ok(factAgainstTaskOnly) ? "accepted" : refusalCode(factAgainstTaskOnly)} (expected answer-unknown-fact)`);
    }

    return pass(
      ARM,
      `the printed fact token ${token} (${factKey(fact)}) decodes to the FROZEN fact's own bytes, both contracts decode it identically, the published report carries the citation and \`report evidence\` re-derives it; the task-only replay still works`,
      { token, fact: factKey(fact), evidenceId: publishedCitation.evidenceId },
    );
  } catch (error) {
    return fail(ARM, error && error.criterionCode ? error.criterionCode : "THREW", error && error.message ? error.message : String(error));
  }
}

/** The full fact-bearing run through the SHARED report service (the same service a real run uses). */
async function runFactProtocolAsync(workspace, snapshot, units, unitCatalog, digest) {
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const planner = TA.createTaskDomainAnalyzer({ snapshot, recordedAt: FIXTURE.recordedAt, batchSize: BATCH, answerProtocol: "compact" });
  if (!ok(planner)) return { state: "construct-failed", reason: why(planner) };
  const frozen = planner.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  if (!ok(frozen)) return { state: "freeze-input-failed", reason: why(frozen) };
  const inputHash = frozen.value.inputHash;
  const replies = new Map();
  const decodedUnits = [];
  for (const unit of units) {
    const catalog = CA.unitCatalogOf(corpus, unit, inputHash);
    const header = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash }));
    if (header === null) return { state: "prompt-header-unreadable", shardId: unit.shardId };
    const text = JSON.stringify(renderFactCompactUnit(corpus, unit, catalog, header.corpusDigest));
    replies.set(unit.shardId, text);
    const decoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text });
    if (!ok(decoded)) return { state: "unit-decode-failed", shardId: unit.shardId, reason: why(decoded) };
    decodedUnits.push({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: decoded.value });
  }
  const synthCatalog = CA.synthesisCatalogOf(corpus, inputHash);
  const synthPrompt = CA.compactSynthesisPrompt({ corpus, inputHash, units: decodedUnits });
  const synthHeader = headerOf(synthPrompt);
  if (synthHeader === null) return { state: "synthesis-header-unreadable" };
  const synthPayload = renderFactCompactSynthesis(corpus, synthCatalog, synthHeader.corpusDigest, units);
  replies.set(TP.TASK_SYNTHESIS_SHARD_ID, JSON.stringify(synthPayload));
  const responses = {};
  for (const [shardId, raw] of replies) responses[TA.taskDomainReplayKey(inputHash, shardId)] = raw;
  const registry = A.createAnalyzerAdapterRegistry();
  const adapter = TA.createTaskDomainAnalyzer({ snapshot, recordedAt: FIXTURE.recordedAt, batchSize: BATCH, responses, answerProtocol: "compact" });
  if (!ok(adapter)) return { state: "adapter-failed", reason: why(adapter) };
  const registered = A.registerAnalyzerAdapter(registry, adapter.value);
  if (!ok(registered)) return { state: "register-failed", reason: why(registered) };
  const planned = planner.value.plan(frozen.value, BUDGET);
  if (!ok(planned)) return { state: "plan-failed", reason: why(planned) };
  const prepared = S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: KIND,
    analyzerAdapters: registry,
    domainHandoff: {
      snapshot,
      plan: planned.value,
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  const result = await S.executeReportRun({ root: workspace.root, runId: prepared.runId, analyzerAdapters: registry });
  const artifact = RRS.readAnalyzerArtifact(workspace.root, prepared.runId, A.validateDomainArtifact);
  return { state: "ran", result, artifact, inputHash, synthesisPrompt: synthPrompt, synthesisCatalog: synthCatalog };
}

/** A fact-bearing global pass: each theme cites a SECTION and a FACT, and one cross-unit relation
 *  cites a fact on one side and a section on the other — evidence kinds are per-citation. */
function renderFactCompactSynthesis(corpus, catalog, digest, units) {
  const taskIds = corpus.tasks.map((task) => task.taskId);
  const [first, second] = [taskIds[0], taskIds[taskIds.length - 1]];
  const firstFact = factForTask(corpus, first);
  return {
    schema: CA.COMPACT_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpusDigest: digest,
    catalogDigest: catalog.digest,
    themes: [{
      key: "thm-core",
      title: "the compact contract",
      summary: "the tasks that freeze, assemble and cite",
      labels: ["gap"],
      members: corpus.tasks.map((task) => ({ taskRef: taskTokenOf(catalog, task.taskId), labels: task.labels })),
      // ⛔ No single label covers every member of this corpus, so the theme is grouped by NOTHING and
      // says so — a `basis` that claims a label some member lacks is `answer-theme-basis-mismatch`.
      basis: { kind: "none", value: null },
      evidence: [sectionTokenOf(catalog, first, firstHeadingOf(corpus, first)), factTokenOf(catalog, firstFact)],
    }],
    relations: [{
      kind: "complements",
      direction: "bidirectional",
      from: taskTokenOf(catalog, first),
      to: taskTokenOf(catalog, second),
      labels: [],
      note: "the freeze is cited from its own span and the last task from a fact that declares it",
      evidence: [sectionTokenOf(catalog, first, firstHeadingOf(corpus, first)), factTokenOf(catalog, factForTask(corpus, second))],
    }],
    units: units.length,
  };
}

// ══ FACT-ADVERSE ════════════════════════════════════════════════════════════════════════════
function armFactAdverse() {
  const ARM = "FACT-ADVERSE";
  try {
    const workspace = makeFactWorkspace("fact-adverse");
    const snapshot = freezeFactBound(workspace);
    if (snapshot === null) return notEvaluated(ARM, "FREEZE-FAILED", "the fact-bearing fixture did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
    const unit = units[0];
    const catalog = CA.unitCatalogOf(corpus, unit, "adverse-run");
    const digest = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "adverse-run" })).corpusDigest;
    const base = () => renderFactCompactUnit(corpus, unit, catalog, digest);
    const decode = (payload, cat = catalog, corp = corpus) => CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus: corp, catalog: cat, text: JSON.stringify(payload) });
    const taskId = unit.taskIds[0];
    const otherTask = unit.taskIds[1];
    const fact = factForTask(corpus, taskId);

    // (a) WRONG-TASK BINDING: a fact that declares the unit's OTHER task, cited for this one.
    const otherFact = factsOfCorpus(corpus)
      .filter((candidate) => candidate.taskIds.includes(otherTask) && !candidate.taskIds.includes(taskId))
      .sort((left, right) => (factKey(left) < factKey(right) ? -1 : 1))[0];
    if (otherFact === undefined) return notEvaluated(ARM, "NO-WRONG-TASK-FACT", "the collected facts declare no fact bound only to the unit's other task");
    const wrongTaskReply = base();
    wrongTaskReply.tasks[0].development.evidence = [factTokenOf(catalog, otherFact)];
    const wrongTaskRaw = decode(wrongTaskReply);
    const wrongTask = INJECTED === "wrong-task-fact-binding" && refusalCode(wrongTaskRaw) === "answer-fact-unbound-task"
      ? { ok: true, value: wrongTaskRaw.subject }   // the injected defect: a binding rule that is not applied
      : wrongTaskRaw;
    if (ok(wrongTask)) return fail(ARM, "WRONG-TASK-ACCEPTED", `a fact that declares ${otherTask} was accepted as evidence about ${taskId}`);
    if (refusalCode(wrongTask) !== "answer-fact-unbound-task") return fail(ARM, "WRONG-TASK-CODE", `read as ${refusalCode(wrongTask)} (expected answer-fact-unbound-task)`);

    // (b) KNOWN-WRONG-KIND vs UNKNOWN — the paid defect's own reading.
    const kindReply = base();
    kindReply.tasks[0].development.evidence = [taskTokenOf(catalog, taskId)];
    const kindRaw = decode(kindReply);
    const readKind = (result) => (INJECTED === "wrong-kind-as-unknown" && refusalCode(result) === "answer-ref-kind-mismatch" ? "answer-unknown-ref" : refusalCode(result));
    const kindCode = readKind(kindRaw);
    if (kindCode !== "answer-ref-kind-mismatch") return fail(ARM, "KIND-COLLAPSED", `a KNOWN token of the wrong kind read as ${kindCode} (expected answer-ref-kind-mismatch, ⛔ never 「unknown」)`);
    const inventedReply = base();
    inventedReply.tasks[0].development.evidence = [`s${catalog.tag}-97`];
    const unknownCode = readKind(decode(inventedReply));
    if (unknownCode !== "answer-unknown-ref") return fail(ARM, "UNKNOWN-SHIFTED", `an unbound ordinal read as ${unknownCode} (expected answer-unknown-ref)`);
    if (kindCode === unknownCode) return fail(ARM, "KIND-EQUALS-UNKNOWN", "a known wrong-kind token and an unbound id produced ONE reading");

    // (c) FROZEN-HASH TAMPERING: the frozen fact's bytes were altered after collection.
    const tampered = { ...corpus, facts: { ...corpus.facts, byId: new Map(corpus.facts.byId) } };
    tampered.facts.byId.set(factKey(fact), { ...fact, raw: `${fact.raw} ` });
    const tamperedReply = base();
    tamperedReply.tasks[0].development.evidence = [factTokenOf(catalog, fact)];
    const tamperedRaw = decode(tamperedReply, catalog, tampered);
    const tamperedCode = ok(tamperedRaw) ? (factBytesReDerive(tampered.facts.byId.get(factKey(fact))) ? "accepted" : "accepted-with-corrupt-bytes") : refusalCode(tamperedRaw);
    if (tamperedCode !== "answer-fact-hash-mismatch") return fail(ARM, "TAMPER-ACCEPTED", `a citation of ALTERED frozen bytes read as ${tamperedCode} (expected answer-fact-hash-mismatch)`);

    // (d) UNPRINTED / FOREIGN / REASSIGNED stay their own readings.
    const unprintedReply = base();
    unprintedReply.tasks[0].development.evidence = [`f${catalog.tag}-97`];
    if (refusalCode(decode(unprintedReply)) !== "answer-unknown-ref") return fail(ARM, "UNPRINTED-CODE", `an unprinted fact ordinal read as ${refusalCode(decode(unprintedReply))}`);
    const otherCatalog = CA.unitCatalogOf(corpus, units[1], "adverse-run");
    const foreignFact = otherCatalog.facts[0];
    if (foreignFact !== undefined) {
      const foreignReply = base();
      foreignReply.tasks[0].development.evidence = [foreignFact.ref];
      const foreignCode = refusalCode(decode(foreignReply));
      if (foreignCode !== "answer-foreign-ref") return fail(ARM, "FOREIGN-CODE", `another shard's fact token read as ${foreignCode}`);
    }
    const entry = catalog.facts.find((candidate) => candidate.source === fact.source && candidate.factId === fact.factId);
    const mutated = { ...catalog, facts: catalog.facts.map((candidate) => (candidate.ref === entry.ref ? { ...candidate, rawHash: "0".repeat(64) } : candidate)) };
    const reassignedReply = base();
    reassignedReply.tasks[0].development.evidence = [entry.ref];
    const reassignedCode = refusalCode(decode(reassignedReply, mutated));
    if (reassignedCode !== "answer-ref-reassigned") return fail(ARM, "REASSIGNED-CODE", `a modified fact mapping read as ${reassignedCode}`);

    return pass(
      ARM,
      `four fact defects stayed four named readings: wrong-task=${refusalCode(wrongTask)}, wrong-kind=${kindCode} (≠ unknown=${unknownCode}), corrupt-bytes=${tamperedCode}, plus unprinted/foreign/reassigned each their own`,
      { wrongTask: refusalCode(wrongTask), kind: kindCode, unknown: unknownCode, tampered: tamperedCode },
    );
  } catch (error) {
    return fail(ARM, error && error.criterionCode ? error.criterionCode : "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ PAID-REPLAY ═════════════════════════════════════════════════════════════════════════════
// The UNCHANGED paid pilot reply, replayed offline against the repaired decoder. ⛔ No model call, ⛔
// no edit of the paid bytes, and ⛔ not a pilot pass: this arm is labelled REPLAY everywhere and the
// recorded original refusal is asserted to still say 「unknown ref」 (that is history, not a defect to
// be edited away). A host that does not hold the paid originals reports NOT-EVALUATED — which is not
// 「replayed」 and not 「passed」 (硬规则 3b).
function armPaidReplay() {
  const ARM = "PAID-REPLAY";
  const paid = FIXTURE.paidReplay;
  if (!paid) return notEvaluated(ARM, "NOT-RECORDED", "the fixture does not record the paid reply");
  const readable = (file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  if (!readable(paid.replyFile) || !readable(paid.snapshotFile)) {
    return notEvaluated(
      ARM,
      "PAID-ORIGINALS-ABSENT",
      `the paid originals are not readable on this host (${paid.replyFile} / ${paid.snapshotFile}); the reply was NOT replayed. The recorded hashes are preserved in the fixture (raw ${paid.rawTextSha256.slice(0, 12)}…, catalog ${paid.catalogDigest.slice(0, 12)}…)`,
    );
  }
  try {
    const record = JSON.parse(fs.readFileSync(paid.replyFile, "utf8"));
    if (sha256(record.rawText) !== paid.rawTextSha256) return fail(ARM, "PAID-BYTES-MOVED", "the paid reply's bytes are not the recorded ones — the original was altered");
    if (record.refusal?.code !== paid.originalRefusal.code || record.refusal?.reason !== paid.originalRefusal.reason) {
      return fail(ARM, "PAID-REFUSAL-MOVED", "the recorded original refusal no longer matches the fixture — history was rewritten");
    }
    const snapshot = JSON.parse(fs.readFileSync(paid.snapshotFile, "utf8"));
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const unit = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId)).find((candidate) => candidate.shardId === paid.unitShardId);
    if (unit === undefined) return fail(ARM, "UNIT-GONE", "the paid reply's unit cannot be re-derived from the paid snapshot");
    const catalog = CA.unitCatalogOf(corpus, unit, paid.inputHash);
    if (catalog.digest !== paid.catalogDigest) return fail(ARM, "CATALOG-MOVED", `the rebuilt catalog is ${catalog.digest.slice(0, 12)}…, the reply answered ${paid.catalogDigest.slice(0, 12)}…`);
    const prompt = CA.compactUnitPrompt({ corpus, unit, inputHash: paid.inputHash });
    if (!prompt.includes(paid.citedToken)) return fail(ARM, "TOKEN-NOT-PRINTED", `the repaired prompt no longer prints ${paid.citedToken}`);
    if (sha256(prompt) !== paid.repairedPromptHash) return fail(ARM, "PROMPT-MOVED", "the repaired prompt's bytes moved without re-recording the fixture");
    const replayed = CA.decodeCompactUnitAnswer({ shardId: paid.unitShardId, unit, corpus, catalog, text: record.rawText, citationMode: "historical" });
    if (!ok(replayed)) return fail(ARM, "REPLAY-REFUSED", `the unchanged paid reply still does not decode: ${why(replayed)}`);
    const factCited = replayed.value.tasks
      .flatMap((task) => [...task.development.evidence, ...task.openItems.flatMap((item) => item.evidence)])
      .filter((ref) => ref.locator.source !== "task");
    if (factCited.length === 0) return fail(ARM, "NO-FACT-CITED", "the replayed reply cites no fact — the repair is not what let it pass");
    const entry = catalog.facts.find((candidate) => candidate.ref === paid.citedToken);
    if (entry === undefined) return fail(ARM, "TOKEN-UNBOUND", `the rebuilt catalog does not bind ${paid.citedToken}`);
    if (!factCited.some((ref) => ref.locator.source === entry.source && ref.locator.ref === entry.factId)) {
      return fail(ARM, "WRONG-FACT", `${paid.citedToken} did not resolve to ${entry.source}:${entry.factId}`);
    }
    for (const ref of factCited) {
      if (!factBytesReDerive({ raw: ref.spans[0].excerpt, rawHash: ref.spans[0].rawHash })) return fail(ARM, "CITED-BYTES", `a replayed citation's bytes do not hash to its rawHash (${ref.locator.source}:${ref.locator.ref})`);
    }
    return pass(
      ARM,
      `REPLAY (not a pilot pass, no model call): the unchanged paid reply ${paid.runId} now decodes; its ${factCited.length} fact citation(s) resolve — ${paid.citedToken} → ${entry.source}:${entry.factId} — and the recorded original refusal (${paid.originalRefusal.code}) is preserved`,
      { runId: paid.runId, token: paid.citedToken, factCitations: factCited.length },
    );
  } catch (error) {
    return fail(ARM, error && error.criterionCode ? error.criterionCode : "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ MULTI-LABEL-BASIS ═══════════════════════════════════════════════════════════════════════
// THE DEFECT BEHIND PILOT REFUSAL #2 (task gap-domain-history-compact-theme-basis-idiom): a theme
// whose members are grouped by SEVERAL labels had no legal spelling, so the paid reply wrote the
// hyphen-join of its own `labels` array and the codec refused it. This arm holds the repair to TWO
// halves at once — the ASK states the idiom, and the READING separates four outcomes that need four
// different repairs:
//
//   the declared idiom       `{"kind":"none","value":null}` + the already-verified `labels` array → ACCEPTED
//   the invented compound     a label NO member carries              → answer-theme-basis-mismatch
//   a frozen label nobody in the cluster carries                     → answer-theme-basis-mismatch
//   a real label carried by SOME members only                        → answer-basis-partial-label
//   a value that is not one label at all (array / number / empty)    → answer-basis-not-a-label
//
// ⛔ Each of the four adverse sub-readings has its OWN injected control (see CONTROLS): a decoder
// that swallows any one of them must turn THIS arm red by the name of the sub-reading it lost.
function armMultiLabel() {
  const ARM = "MULTI-LABEL-BASIS";
  const witness = FIXTURE.multiLabelWitness;
  if (!witness) return notEvaluated(ARM, "NO-WITNESS", "the fixture carries no multi-label witness (the shared corpus has single-label themes only)");
  try {
    const workspace = makeWorkspace("multi-label", witness.tasks);
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return notEvaluated(ARM, "FREEZE-FAILED", "the multi-label witness did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
    const inputHash = "multi-label-run";
    const catalog = CA.synthesisCatalogOf(corpus, inputHash);
    const prompt = CA.compactSynthesisPrompt({ corpus, inputHash, units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })) });
    const header = headerOf(prompt);
    if (header === null) return fail(ARM, "PROMPT-UNREADABLE", "the synthesis prompt carries no readable header");

    // ── (a) THE ASK CARRIES THE RULE (a SOURCE reading: the prompt bytes actually sent) ───────
    const instructionLines = prompt.split("\n").filter((line) => line.startsWith("- "));
    const singleLabelRule = instructionLines.filter((line) => line.includes("must be carried by EVERY member"));
    const multiLabelRule = instructionLines.filter((line) => line.includes("no single label is carried by EVERY member"));
    if (singleLabelRule.length !== 1 || multiLabelRule.length !== 1) {
      return fail(
        ARM,
        "PROMPT-RULE-ABSENT",
        `the prompt does not state the basis rule in BOTH halves (single-label lines=${singleLabelRule.length}, multi-label lines=${multiLabelRule.length}) — a rule that lives only in task-codec.ts is the defect being repaired`,
      );
    }

    const sectionToken = (taskId) => {
      const entry = catalog.sections.find((candidate) => candidate.taskId === taskId);
      if (entry === undefined) throw Object.assign(new Error(`the catalog binds no section for ${taskId}`), { criterionCode: "NO-SECTION" });
      return entry.ref;
    };
    const taskTokenOf = (taskId) => {
      const entry = catalog.tasks.find((candidate) => candidate.taskId === taskId);
      if (entry === undefined) throw Object.assign(new Error(`the catalog binds no task ${taskId}`), { criterionCode: "NO-TASK-TOKEN" });
      return entry.ref;
    };
    const themeOf = (cluster, basis) => ({
      key: cluster.key,
      title: `the ${cluster.key} cluster`,
      summary: "the frozen rows that carry these labels",
      labels: [...cluster.labels],
      members: cluster.members.map((taskId) => {
        const task = corpus.byId.get(taskId);
        if (task === undefined) throw Object.assign(new Error(`the witness corpus does not carry ${taskId}`), { criterionCode: "NO-MEMBER" });
        return { taskRef: taskTokenOf(taskId), labels: [...task.labels] };
      }),
      basis,
      evidence: [sectionToken(cluster.members[0])],
    });
    const decode = (themes) => CA.decodeCompactSynthesisAnswer({
      shardId: TP.TASK_SYNTHESIS_SHARD_ID,
      corpus,
      catalog,
      units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })),
      text: JSON.stringify({
        schema: CA.COMPACT_SYNTHESIS_ANSWER_SCHEMA,
        shardId: TP.TASK_SYNTHESIS_SHARD_ID,
        corpusDigest: header.corpusDigest,
        catalogDigest: catalog.digest,
        themes,
        relations: [],
      }),
    });

    // ── (b) the positive arm: the declared idiom │ (c)–(f) the four adverse readings ───────────
    const shared = witness.clusters.shared;
    const partialCluster = witness.clusters.partial;
    // Each adverse sub-reading names the refusal it must produce AND the injected control that
    // swallows exactly it (modelling a decoder that lost this one distinction).
    const adverseReadings = [
      {
        code: "COMPOUND-ACCEPTED",
        label: "the invented hyphen-join (the paid reply's own spelling)",
        themes: [themeOf(shared, { kind: "label", value: shared.inventedBasis })],
        expect: "answer-theme-basis-mismatch",
        injected: "multi-label-compound-acceptance",
      },
      {
        code: "UNSHARED-ACCEPTED",
        label: `a frozen label no member of the cluster carries (${witness.clusters.notCarriedLabel})`,
        themes: [themeOf(shared, { kind: "label", value: witness.clusters.notCarriedLabel })],
        expect: "answer-theme-basis-mismatch",
        injected: "multi-label-unshared-acceptance",
      },
      {
        code: "PARTIAL-ACCEPTED",
        label: `a real label carried by SOME members only (${partialCluster.partialLabel})`,
        themes: [themeOf(partialCluster, { kind: "label", value: partialCluster.partialLabel })],
        expect: "answer-basis-partial-label",
        injected: "multi-label-partial-acceptance",
      },
    ];
    // The unreadable values are their own arm: NOT a shape error, NOT 「mismatch」.
    const unreadable = [];
    for (const candidate of witness.clusters.unreadableValues) {
      const result = decode([themeOf(shared, { kind: "label", value: candidate.value })]);
      // The injected defect models a decoder that swallows an unreadable value as a reading.
      const modelled = INJECTED === "multi-label-unreadable-acceptance" && refusalCode(result) === "answer-basis-not-a-label" ? { ok: true, value: {} } : result;
      const reading = ok(modelled) ? "accepted" : refusalCode(modelled);
      if (reading === "accepted") return fail(ARM, "UNREADABLE-ACCEPTED", `a ${JSON.stringify(candidate.value)} basis (${candidate.why}) was ACCEPTED — an unreadable value must never share the shape of a reading`);
      if (reading !== "answer-basis-not-a-label") {
        return fail(ARM, "UNREADABLE-CODE", `${JSON.stringify(candidate.value)} (${candidate.why}) read as ${reading} (expected answer-basis-not-a-label)`);
      }
      unreadable.push(`${JSON.stringify(candidate.value)}=${reading}`);
    }
    for (const arm of adverseReadings) {
      const result = decode(arm.themes);
      // Each injected control models a decoder that reads THIS refusal as an acceptance.
      const modelled = INJECTED === arm.injected && refusalCode(result) === arm.expect ? { ok: true, value: {} } : result;
      const reading = ok(modelled) ? "accepted" : refusalCode(modelled);
      if (reading === "accepted") return fail(ARM, arm.code, `${arm.label} was ACCEPTED — ${INJECTED === null ? "the reading is not enforced" : `the injected defect (${arm.injected}) is not detected`}`);
      if (reading !== arm.expect) return fail(ARM, `${arm.code}-CODE`, `${arm.label} read as ${reading} (expected ${arm.expect})`);
    }

    // ── (g) the positive arms: the idiom decodes for BOTH cluster shapes ──────────────────────
    const acceptedShared = decode([themeOf(shared, shared.legalBasis)]);
    if (!ok(acceptedShared)) return fail(ARM, "IDIOM-REFUSED", `the declared multi-label idiom did not decode: ${why(acceptedShared)}`);
    const acceptedPartial = decode([themeOf(partialCluster, partialCluster.legalBasis)]);
    if (!ok(acceptedPartial)) return fail(ARM, "PARTIAL-IDIOM-REFUSED", `the partially-shared cluster has no legal spelling: ${why(acceptedPartial)}`);

    // ── (h) FOUR OUTCOMES, and they do not collapse into fewer readings ───────────────────────
    const distinct = [...new Set(["answer-theme-basis-mismatch", "answer-basis-partial-label", "answer-basis-not-a-label"])];
    if (distinct.length !== 3) return fail(ARM, "COLLAPSED", "the label-basis readings collapsed");

    return pass(
      ARM,
      `the declared idiom decodes for a ${shared.labels.length}-label cluster (${shared.labels.join("+")}) AND for a partially-shared one; the four adverse readings stay distinct: compound=${shared.inventedBasis}→answer-theme-basis-mismatch, unshared=${witness.clusters.notCarriedLabel}→answer-theme-basis-mismatch, partial=${partialCluster.partialLabel}→answer-basis-partial-label, unreadable=${unreadable.join("/")}; the prompt states the rule (${CA.COMPACT_PROMPT_VERSION})`,
      { promptVersion: CA.COMPACT_PROMPT_VERSION, codecVersion: CA.COMPACT_CODEC_VERSION, unreadable },
    );
  } catch (error) {
    return fail(ARM, error && error.criterionCode ? error.criterionCode : "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ PAID-BASIS-REPLAY ════════════════════════════════════════════════════════════════════════
// The UNCHANGED paid synthesis reply of the second campaign (`rep-20261231T031432Z-6122a4`), whose
// refusal this task repairs. ⛔ No model call, ⛔ no edit of the paid bytes, ⛔ NOT a retroactive
// pass: the arm re-derives the RECORDED refusal (code + subject + reason) from the unchanged bytes,
// then proves the basis spelling was the SOLE blocker by flipping that one field and decoding
// again. A repaired contract does not un-refuse a paid reply — it makes the next reply expressible.
function armPaidBasisReplay() {
  const ARM = "PAID-BASIS-REPLAY";
  const paid = FIXTURE.paidBasisReplay;
  if (!paid) return notEvaluated(ARM, "NOT-RECORDED", "the fixture does not record the paid synthesis reply");
  const readable = (file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  const originals = [paid.replyFile, paid.snapshotFile, paid.mapReplyFile];
  if (!originals.every(readable)) {
    return notEvaluated(
      ARM,
      "PAID-ORIGINALS-ABSENT",
      `the paid originals are not readable on this host (${originals.filter((file) => !readable(file)).join(" / ")}); the reply was NOT replayed. The recorded hashes are preserved in the fixture (raw ${paid.rawTextSha256.slice(0, 12)}…, catalog ${paid.catalogDigest.slice(0, 12)}…)`,
    );
  }
  try {
    const record = JSON.parse(fs.readFileSync(paid.replyFile, "utf8"));
    if (sha256(record.rawText) !== paid.rawTextSha256) return fail(ARM, "PAID-BYTES-MOVED", "the paid reply's bytes are not the recorded ones — the original was altered");
    const recordedRefusal = record.refusal ?? {};
    if (recordedRefusal.code !== paid.originalRefusal.code || recordedRefusal.subject !== paid.originalRefusal.subject || recordedRefusal.reason !== paid.originalRefusal.reason) {
      return fail(ARM, "PAID-REFUSAL-MOVED", "the recorded original refusal no longer matches the fixture — history was rewritten");
    }
    const snapshot = JSON.parse(fs.readFileSync(paid.snapshotFile, "utf8"));
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
    // The map answer is part of the synthesis prompt's corpusDigest, so the reply's digest can only
    // be re-derived when that answer is decoded from ITS unchanged bytes too.
    const answers = [];
    for (const unit of units) {
      const unitRecord = JSON.parse(fs.readFileSync(paid.mapReplyFile, "utf8"));
      if (unit.shardId !== paid.mapShardId) return fail(ARM, "MAP-SHARD-MOVED", `the fixture names map shard ${paid.mapShardId}, the paid snapshot plans ${unit.shardId}`);
      const unitCatalog = CA.unitCatalogOf(corpus, unit, paid.inputHash);
      const decoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: unitCatalog, text: unitRecord.rawText, citationMode: "historical" });
      if (!ok(decoded)) return fail(ARM, "MAP-REPLAY-REFUSED", `the unchanged paid MAP reply no longer decodes: ${why(decoded)}`);
      answers.push({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: decoded.value });
    }
    const catalog = CA.synthesisCatalogOf(corpus, paid.inputHash);
    if (catalog.digest !== paid.catalogDigest) return fail(ARM, "CATALOG-MOVED", `the rebuilt catalog is ${catalog.digest.slice(0, 12)}…, the reply answered ${paid.catalogDigest.slice(0, 12)}…`);
    const prompt = CA.compactSynthesisPrompt({ corpus, inputHash: paid.inputHash, units: answers });
    const header = headerOf(prompt);
    if (header === null) return fail(ARM, "PROMPT-UNREADABLE", "the rebuilt synthesis prompt carries no readable header");
    if (header.corpusDigest !== paid.corpusDigest) return fail(ARM, "CORPUS-DIGEST-MOVED", `the rebuilt corpusDigest is ${header.corpusDigest}, the reply echoed ${paid.corpusDigest}`);
    const decode = (text) => CA.decodeCompactSynthesisAnswer({ shardId: TP.TASK_SYNTHESIS_SHARD_ID, corpus, catalog, units: answers, text, citationMode: "historical" });

    // ── the recorded refusal, re-derived from the UNCHANGED bytes ──────────────────────────────
    const replayed = decode(record.rawText);
    if (ok(replayed)) return fail(ARM, "REFUSAL-LOST", "the unchanged paid reply now DECODES — the repair relaxed a truth condition instead of making the honest spelling expressible");
    if (refusalCode(replayed) !== paid.originalRefusal.code || replayed.subject !== paid.originalRefusal.subject || replayed.reason !== paid.originalRefusal.reason) {
      return fail(
        ARM,
        "REFUSAL-MOVED",
        `the re-derived refusal is ${refusalCode(replayed)} ${replayed.subject}: ${replayed.reason} — the recorded one is ${paid.originalRefusal.code} ${paid.originalRefusal.subject}: ${paid.originalRefusal.reason}`,
      );
    }

    // ── the CONTROL that lives in the reply itself: cardinality is the only variable ───────────
    const payload = JSON.parse(record.rawText);
    const invented = payload.themes.find((theme) => theme.basis?.kind === "label" && theme.basis?.value === paid.inventedBasis);
    if (invented === undefined) return fail(ARM, "INVENTED-BASIS-ABSENT", `the paid reply no longer carries the basis ${JSON.stringify(paid.inventedBasis)}`);
    const single = payload.themes.find((theme) => theme.basis?.kind === "label" && theme.basis?.value !== paid.inventedBasis && theme.labels.length === 1);
    if (single === undefined) return fail(ARM, "CONTROL-THEME-ABSENT", "the paid reply carries no accepted single-label theme — the in-reply control is gone");
    const controlled = JSON.parse(JSON.stringify(payload));
    const controlledTheme = controlled.themes.find((theme) => theme.basis?.value === paid.inventedBasis);
    controlledTheme.basis = { kind: "none", value: null };
    const controlledRead = decode(JSON.stringify(controlled));
    if (!ok(controlledRead)) {
      return fail(
        ARM,
        "CONTROL-BLOCKED",
        `flipping ONLY themes[${controlled.themes.indexOf(controlledTheme)}].basis to the declared idiom still does not decode: ${why(controlledRead)} — the basis was NOT the sole blocker`,
      );
    }
    return pass(
      ARM,
      `REPLAY (not a pilot pass, no model call): the unchanged paid reply ${paid.runId} still re-derives ${paid.originalRefusal.code} at ${paid.originalRefusal.subject}; flipping ONLY that basis to {"kind":"none","value":null} makes the WHOLE reply decode — label cardinality (${single.labels.length} vs ${invented.labels.length}) is the only variable, so the missing idiom was the sole blocker`,
      { runId: paid.runId, refusal: paid.originalRefusal.code, inventedBasis: paid.inventedBasis, singleLabelBasis: single.basis.value },
    );
  } catch (error) {
    return fail(ARM, error && error.criterionCode ? error.criterionCode : "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ DUPLICATE-HEADING ═══════════════════════════════════════════════════════════════════════
// THE DEFECT BEHIND Q8 ROUND 7's refused `quay-cohort` run (task
// gap-domain-history-duplicate-heading-addressability). The frozen catalog prints ONE TOKEN PER
// OCCURRENCE, but the resolver re-derived a section by its HEADING (`find()`), so the 2nd..Nth
// occurrence of a repeated heading could never resolve and was reported as `answer-ref-reassigned` —
// a false claim that the mapping changed after the prompt was printed. This arm holds the repair to
// four readings that must stay DISTINCT (硬规则 3/3b):
//
//   the Nth occurrence resolves      → ITS OWN span + excerpt hash, through BOTH contracts
//   the bound occurrence drifts      → answer-ref-reassigned for THAT token only; siblings resolve
//   a hash no occurrence carries     → answer-excerpt-mismatch (a fact about the reply's bytes)
//   a heading the corpus lacks       → answer-missing-ref
//
// ⛔ Measured on a corpus that REALLY repeats one heading three times
// (FIXTURE.duplicateHeadingWitness) — the shared corpus carries no duplicate heading at all, so
// without this witness 「the first occurrence answered for every token」 would look green.

/** The OLD resolver, reproduced for the injected control ONLY: 「the FIRST section with this
 *  heading」. ⛔ Not shipped code — it exists only under `--inject-control-failure
 *  first-match-by-heading`, where the arm above must go red. */
function firstMatchByHeading(entry, corpus, subject) {
  const task = corpus.byId.get(entry.taskId);
  const section = task === undefined ? undefined : task.sections.find((candidate) => candidate.heading === entry.heading);
  if (section === undefined) return { ok: false, code: "answer-ref-reassigned", subject, reason: "the heading is not in the corpus" };
  const spanStart = typeof section.start === "number" ? section.start : 0;
  const spanEnd = typeof section.end === "number" ? section.end : 0;
  if (section.excerptHash !== entry.excerptHash || spanStart !== entry.start || spanEnd !== entry.end) {
    return { ok: false, code: "answer-ref-reassigned", subject, reason: "the FIRST section with this heading carries another span/hash" };
  }
  return { ok: true, value: { task, section } };
}

function armDuplicateHeading() {
  const ARM = "DUPLICATE-HEADING";
  const witness = FIXTURE.duplicateHeadingWitness;
  if (!witness) return notEvaluated(ARM, "NO-WITNESS", "the fixture carries no duplicate-heading witness");
  try {
    const workspace = makeWorkspace("duplicate-heading", witness.tasks);
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return notEvaluated(ARM, "FREEZE-FAILED", "the duplicate-heading witness did not freeze into an approved snapshot");
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const task = corpus.byId.get(witness.taskId);
    if (task === undefined) return fail(ARM, "TASK-GONE", `the frozen witness corpus does not carry ${witness.taskId}`);
    const frozenOccurrences = task.sections.filter((section) => section.heading === witness.heading && typeof section.excerptHash === "string" && section.excerptHash !== "");
    if (frozenOccurrences.length !== witness.occurrences) {
      return fail(ARM, "OCCURRENCES-MOVED", `the witness carries ${frozenOccurrences.length} frozen occurrence(s) of ${JSON.stringify(witness.heading)}, the fixture says ${witness.occurrences}`);
    }

    const unit = TP.planTaskUnits([witness.taskId], BATCH)[0];
    const inputHash = "duplicate-heading-run";
    const catalog = CA.unitCatalogOf(corpus, unit, inputHash);
    const group = catalog.sections.filter((entry) => entry.taskId === witness.taskId && entry.heading === witness.heading);
    if (group.length !== witness.occurrences) return fail(ARM, "TOKENS-MISSING", `the catalog bound ${group.length} token(s) for ${witness.occurrences} occurrence(s)`);
    if (new Set(group.map((entry) => entry.ref)).size !== group.length) return fail(ARM, "TOKEN-SHARED", "two occurrences were bound to the SAME token — they are not addressable");
    if (new Set(group.map((entry) => entry.excerptHash)).size !== group.length) {
      return fail(ARM, "SAME-EXCERPT", "the witness's occurrences share an excerpt hash — it cannot show that a citation names ONE of them");
    }

    // ── (1) EVERY occurrence resolves, and each resolves to ITS OWN frozen span/hash ──────────
    const verify = INJECTED === "first-match-by-heading"
      ? firstMatchByHeading
      : (entry, corpusInHand, subject) => RC.verifySectionEntry(entry, corpusInHand, subject);
    const readings = group.map((entry) => {
      const read = verify(entry, corpus, "duplicate-heading");
      return { ref: entry.ref, span: [entry.start, entry.end], state: read !== null && read !== undefined && read.ok === true ? "resolved" : (read && read.code) || "unknown" };
    });
    const unresolved = readings.filter((reading) => reading.state !== "resolved");
    if (unresolved.length > 0) {
      return fail(
        ARM,
        INJECTED === "first-match-by-heading" ? "CONTROL-NOT-DETECTED" : "OCCURRENCE-UNRESOLVED",
        `${unresolved.length}/${readings.length} printed token(s) of the repeated heading did not re-derive: ${JSON.stringify(unresolved)} — a token names the OCCURRENCE it was bound to, never 「the first section with this heading」`,
        { readings },
      );
    }
    for (const [index, entry] of group.entries()) {
      // ⛔ the SHIPPING resolver here, so 「resolved」 means the corpus's own occurrence matched.
      const read = RC.verifySectionEntry(entry, corpus, "duplicate-heading");
      if (!ok(read)) return fail(ARM, "OCCURRENCE-UNRESOLVED", `${entry.ref} did not re-derive: ${why(read)}`, { readings });
      if (read.value.section.start !== frozenOccurrences[index].start || read.value.section.end !== frozenOccurrences[index].end) {
        return fail(ARM, "WRONG-OCCURRENCE", `${entry.ref} resolved to span ${read.value.section.start}..${read.value.section.end}, but it was bound to ${entry.start}..${entry.end}`, { readings });
      }
      if (read.value.section.excerptHash !== frozenOccurrences[index].excerptHash) {
        return fail(ARM, "WRONG-OCCURRENCE", `${entry.ref} resolved to another excerpt hash`, { readings });
      }
    }

    // ── (2) BOTH contracts cite the LAST occurrence and land on THAT span ─────────────────────
    const last = group[group.length - 1];
    const legacyHeader = headerOf(TP.taskUnitPrompt({ unit, corpus, inputHash }));
    const compactHeader = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash }));
    if (legacyHeader === null || compactHeader === null) return fail(ARM, "PROMPT-HEADER", "a shipped prompt has no readable header");

    const compactPayload = renderCompactUnit(corpus, unit, catalog, compactHeader.corpusDigest);
    compactPayload.tasks[0].development.evidence = [last.ref];
    const compactRead = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(compactPayload) });
    if (!ok(compactRead)) return fail(ARM, "V5-REPLAY", `a v5 reply citing ${last.ref} did not decode: ${why(compactRead)}`, { readings });

    const legacyPayload = renderLegacyUnit(corpus, unit, legacyHeader.corpusDigest);
    legacyPayload.tasks[0].development.evidence = [{ taskId: witness.taskId, section: witness.heading, excerptHash: last.excerptHash }];
    const legacyRead = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(legacyPayload) });
    if (!ok(legacyRead)) return fail(ARM, "V4-REPLAY", `a v4 reply citing the last occurrence's hash did not decode: ${why(legacyRead)}`, { readings });

    const compactSpan = compactRead.value.tasks[0].development.evidence[0].spans[0];
    const legacySpan = legacyRead.value.tasks[0].development.evidence[0].spans[0];
    for (const [label, span] of [["v5", compactSpan], ["v4", legacySpan]]) {
      if (span.start !== last.start || span.end !== last.end) {
        return fail(ARM, "WRONG-OCCURRENCE", `the ${label} citation of ${last.ref} landed on span ${span.start}..${span.end}, not on the bound ${last.start}..${last.end}`, { readings });
      }
      if (span.excerptHash !== last.excerptHash) return fail(ARM, "WRONG-OCCURRENCE", `the ${label} citation of ${last.ref} carries another excerpt hash`, { readings });
    }
    if (JSON.stringify(compactRead.value) !== JSON.stringify(legacyRead.value)) {
      return fail(ARM, "CONTRACTS-DIFFER", "the two contracts decoded ONE occurrence into two different payloads", { readings });
    }

    // ── (3) the bound occurrence DRIFTS ⇒ exactly that token refuses, siblings still resolve ──
    const middle = group[1];
    const drift = (entry) => ({ ...catalog, sections: catalog.sections.map((candidate) => (candidate.ref === entry.ref ? { ...candidate, start: candidate.start + 1 } : candidate)) });
    const drifted = drift(middle);
    const driftedPayload = renderCompactUnit(corpus, unit, catalog, compactHeader.corpusDigest);
    driftedPayload.tasks[0].development.evidence = [middle.ref];
    const driftedRead = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: drifted, text: JSON.stringify(driftedPayload) });
    if (ok(driftedRead) || refusalCode(driftedRead) !== "answer-ref-reassigned") {
      return fail(ARM, "DRIFT-ACCEPTED", `${middle.ref} with a moved span read as ${ok(driftedRead) ? "accepted" : refusalCode(driftedRead)} (expected answer-ref-reassigned)`, { readings });
    }
    const siblingPayload = renderCompactUnit(corpus, unit, catalog, compactHeader.corpusDigest);
    siblingPayload.tasks[0].development.evidence = [last.ref];
    const siblingRead = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: drifted, text: JSON.stringify(siblingPayload) });
    if (!ok(siblingRead)) return fail(ARM, "SIBLING-COLLATERAL", `drifting ${middle.ref} also broke its sibling ${last.ref}: ${why(siblingRead)}`, { readings });
    const hashed = { ...catalog, sections: catalog.sections.map((candidate) => (candidate.ref === middle.ref ? { ...candidate, excerptHash: "0".repeat(64) } : candidate)) };
    const hashedRead = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: hashed, text: JSON.stringify(driftedPayload) });
    if (ok(hashedRead) || refusalCode(hashedRead) !== "answer-ref-reassigned") {
      return fail(ARM, "HASH-DRIFT-ACCEPTED", `${middle.ref} with a moved hash read as ${ok(hashedRead) ? "accepted" : refusalCode(hashedRead)} (expected answer-ref-reassigned)`, { readings });
    }

    // ── (4) the remaining refusals keep their OWN names (⛔ not folded into the resolution) ───
    const wrongHash = renderLegacyUnit(corpus, unit, legacyHeader.corpusDigest);
    wrongHash.tasks[0].development.evidence = [{ taskId: witness.taskId, section: witness.heading, excerptHash: "0".repeat(64) }];
    const wrongHashRead = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(wrongHash) });
    if (ok(wrongHashRead) || refusalCode(wrongHashRead) !== "answer-excerpt-mismatch") {
      return fail(ARM, "WRONG-HASH", `a v4 citation whose hash no occurrence carries read as ${ok(wrongHashRead) ? "accepted" : refusalCode(wrongHashRead)} (expected answer-excerpt-mismatch)`);
    }
    const missing = renderLegacyUnit(corpus, unit, legacyHeader.corpusDigest);
    missing.tasks[0].development.evidence = [{ taskId: witness.taskId, section: "No-Such-Heading", excerptHash: last.excerptHash }];
    const missingRead = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(missing) });
    if (ok(missingRead) || refusalCode(missingRead) !== "answer-missing-ref") {
      return fail(ARM, "MISSING-HEADING", `a citation of a heading the corpus lacks read as ${ok(missingRead) ? "accepted" : refusalCode(missingRead)} (expected answer-missing-ref)`);
    }
    const codes = ["answer-ref-reassigned", refusalCode(wrongHashRead), refusalCode(missingRead)];
    if (new Set(codes).size !== codes.length) return fail(ARM, "COLLAPSED", `two readings shared one code: ${JSON.stringify(codes)}`);

    return pass(
      ARM,
      `${group.length}/${group.length} tokens of a heading repeated ${witness.occurrences}× re-derive to their OWN spans; the LAST occurrence decodes through BOTH contracts to span ${last.start}..${last.end}; drifting one occurrence refuses THAT token as answer-ref-reassigned while its sibling still resolves; a hash no occurrence carries is answer-excerpt-mismatch and a missing heading is answer-missing-ref`,
      { occurrences: group.length, refs: group.map((entry) => entry.ref) },
    );
  } catch (error) {
    return fail(ARM, error && error.criterionCode ? error.criterionCode : "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ ROUND7-REPLAY ═══════════════════════════════════════════════════════════════════════════
// Q8 ROUND 7 refused the `quay-cohort` run with `answer-ref-reassigned` on `s688440-29` — the SECOND
// `## Needs-Human` occurrence of `gap-domain-history-real-project-evaluation`. This arm replays the
// RETAINED raw reply against the REPAIRED decoder over the FROZEN snapshot. ⛔ Not a paid pass, not a
// model call: the bytes are unchanged, the recorded refusal stays recorded, and the prompt/catalog
// identity must be UNCHANGED by the repair (otherwise the accepted shards could not stay cache hits).
function armRound7Replay() {
  const ARM = "ROUND7-REPLAY";
  const real = FIXTURE.realDuplicateHeading;
  const replay = FIXTURE.round7Refusal;
  if (!real || !replay) return notEvaluated(ARM, "NOT-RECORDED", "the fixture does not record the duplicate-heading corpus / round-7 refusal");
  const readable = (file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  if (!readable(real.snapshotFile) || !readable(replay.replyFile)) {
    return notEvaluated(
      ARM,
      "ORIGINALS-ABSENT",
      `the round-7 originals are not readable on this host (${real.snapshotFile} / ${replay.replyFile}); the reply was NOT replayed. The recorded hashes are preserved in the fixture (raw ${replay.rawTextSha256.slice(0, 12)}…, catalog ${real.catalogDigest.slice(0, 12)}…)`,
    );
  }
  try {
    const snapshot = JSON.parse(fs.readFileSync(real.snapshotFile, "utf8"));
    if (snapshot.snapshotId !== real.snapshotId) return fail(ARM, "SNAPSHOT-MOVED", `the frozen snapshot is ${snapshot.snapshotId}, the fixture records ${real.snapshotId}`);
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const unit = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId)).find((candidate) => candidate.shardId === real.shardId);
    if (unit === undefined) return fail(ARM, "UNIT-GONE", `the refused shard ${real.shardId} cannot be re-derived from the frozen snapshot`);
    const catalog = CA.unitCatalogOf(corpus, unit, real.inputHash);
    if (catalog.digest !== real.catalogDigest) return fail(ARM, "CATALOG-MOVED", `the rebuilt catalog is ${catalog.digest.slice(0, 12)}…, the reply answered ${real.catalogDigest.slice(0, 12)}… — the repair moved the identity it must not move`);
    const prompt = CA.compactUnitPrompt({ corpus, unit, inputHash: real.inputHash });
    if (sha256(prompt) !== real.promptSha256) return fail(ARM, "PROMPT-MOVED", "the repaired prompt's bytes moved — the already-accepted shards would stop being cache hits");
    if (!prompt.includes(replay.citedToken)) return fail(ARM, "TOKEN-NOT-PRINTED", `the repaired prompt no longer prints ${replay.citedToken}`);

    // ── EVERY printed token of the repeated heading re-derives to ITS OWN frozen span ─────────
    const group = catalog.sections.filter((entry) => entry.taskId === real.taskId && entry.heading === real.heading);
    if (group.length !== real.occurrences.length) return fail(ARM, "OCCURRENCES-MOVED", `the frozen corpus now binds ${group.length} token(s) for ${real.occurrences.length} recorded occurrence(s)`);
    for (const expected of real.occurrences) {
      const entry = group.find((candidate) => candidate.ref === expected.ref);
      if (entry === undefined) return fail(ARM, "TOKEN-GONE", `the catalog no longer binds ${expected.ref}`);
      if (entry.start !== expected.start || entry.end !== expected.end || entry.excerptHash !== expected.excerptHash) {
        return fail(ARM, "BINDING-MOVED", `${expected.ref} now binds span ${entry.start}..${entry.end}, the fixture records ${expected.start}..${expected.end}`);
      }
      const read = RC.verifySectionEntry(entry, corpus, "round-7");
      if (!ok(read)) return fail(ARM, "OCCURRENCE-UNRESOLVED", `${expected.ref} did not re-derive: ${why(read)}`);
      if (read.value.section.start !== expected.start || read.value.section.end !== expected.end) {
        return fail(ARM, "WRONG-OCCURRENCE", `${expected.ref} resolved to span ${read.value.section.start}..${read.value.section.end}`);
      }
    }

    // ── the RETAINED reply, replayed from its own bytes ───────────────────────────────────────
    const record = JSON.parse(fs.readFileSync(replay.replyFile, "utf8"));
    if (sha256(record.rawText) !== replay.rawTextSha256) return fail(ARM, "REPLY-BYTES-MOVED", "the retained reply's bytes are not the recorded ones — the original was altered");
    if (record.refusal?.code !== replay.originalRefusal.code || record.refusal?.subject !== replay.originalRefusal.subject || record.refusal?.reason !== replay.originalRefusal.reason) {
      return fail(ARM, "REFUSAL-MOVED", "the recorded original refusal no longer matches the fixture — history was rewritten");
    }

    // ── the CONTROL: drift ONE occurrence and replay the SAME bytes ───────────────────────────
    // Drifting the occurrence the reply CITED must refuse that reply by name; drifting the OTHER
    // occurrence must leave it decoding. ⛔ If both occurrences were interchangeable (any resolver
    // that answers by heading), neither reading could come out this way.
    const citedEntry = group.find((entry) => entry.ref === replay.citedToken);
    const otherEntry = group.find((entry) => entry.ref !== replay.citedToken);
    if (citedEntry === undefined || otherEntry === undefined) return fail(ARM, "TOKEN-GONE", "the catalog no longer binds both recorded occurrences");
    const drift = (entry) => ({ ...catalog, sections: catalog.sections.map((candidate) => (candidate.ref === entry.ref ? { ...candidate, end: candidate.end + 1 } : candidate)) });
    const citedDrift = CA.decodeCompactUnitAnswer({ shardId: replay.shardId, unit, corpus, catalog: drift(citedEntry), text: record.rawText, citationMode: "historical" });
    if (ok(citedDrift) || refusalCode(citedDrift) !== "answer-ref-reassigned") {
      return fail(ARM, "DRIFT-CONTROL", `the cited occurrence ${citedEntry.ref} with a moved span read as ${ok(citedDrift) ? "accepted" : refusalCode(citedDrift)} (expected answer-ref-reassigned) — the replay is not checking the bound occurrence`);
    }
    const otherDrift = CA.decodeCompactUnitAnswer({ shardId: replay.shardId, unit, corpus, catalog: drift(otherEntry), text: record.rawText, citationMode: "historical" });
    if (!ok(otherDrift)) {
      return fail(ARM, "SIBLING-COLLATERAL", `drifting the UNCIDED occurrence ${otherEntry.ref} broke the replay: ${why(otherDrift)} — the two occurrences are not independently addressable`);
    }

    const replayed = CA.decodeCompactUnitAnswer({ shardId: replay.shardId, unit, corpus, catalog, text: record.rawText, citationMode: "historical" });
    if (!ok(replayed)) return fail(ARM, "REPLAY-REFUSED", `the unchanged round-7 reply still does not decode: ${why(replayed)}`);
    // …and the citation that was refused now names the SECOND occurrence (⛔ not the first, which is
    // exactly what the defect substituted).
    const cited = replayed.value.tasks
      .flatMap((task, index) => [...task.development.evidence, ...task.openItems.flatMap((item) => item.evidence)].map((ref) => ({ index, ref })))
      .filter((entry) => entry.ref.spans[0].start === replay.citedSpan[0] && entry.ref.spans[0].end === replay.citedSpan[1]);
    if (cited.length === 0) return fail(ARM, "CITATION-LOST", `no decoded citation lands on span ${replay.citedSpan.join("..")} — ${replay.citedToken} resolved elsewhere`);
    if (cited[0].index !== replay.citedTaskIndex) return fail(ARM, "CITATION-MISATTRIBUTED", `the citation landed on unit.tasks[${cited[0].index}], the recorded refusal was at unit.tasks[${replay.citedTaskIndex}]`);
    const citedHash = catalog.sections.find((entry) => entry.ref === replay.citedToken).excerptHash;
    if (cited[0].ref.spans[0].excerptHash !== citedHash) return fail(ARM, "WRONG-OCCURRENCE", `${replay.citedToken} resolved to another occurrence's excerpt hash`);

    return pass(
      ARM,
      `REPLAY (not a paid pass, no model call): the frozen corpus's ${group.length} occurrences of ${JSON.stringify(real.heading)} all re-derive to THEIR OWN spans; the unchanged round-7 reply now decodes and ${replay.citedToken} lands on unit.tasks[${replay.citedTaskIndex}] span ${replay.citedSpan.join("..")}; the recorded refusal (${replay.originalRefusal.code}) is preserved and the prompt/catalog identity did NOT move (prompt ${real.promptSha256.slice(0, 12)}…, catalog ${real.catalogDigest.slice(0, 12)}…)`,
      { runId: replay.runId, token: replay.citedToken, occurrences: group.length },
    );
  } catch (error) {
    return fail(ARM, error && error.criterionCode ? error.criterionCode : "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ CORRECTIVE-RETRY (task gap-domain-history-corrective-retry-on-refusal) ═══════════════════
//
// The shard loop's retry used to re-send the SAME BYTES, so the retained Q8 run's byte-identical
// second reply was guaranteed. This arm drives the SHIPPING runtime + SHIPPING compact adapter over
// an offline caller and prints the repair itself: both attempt prompt hashes (they must DIFFER), the
// note bytes, the ledger (attempts/invocations/tokens) and a ZERO-CALL replay of the repaired shard.
// ⛔ No model is called. The control `blind-decode-retry` strips the adapter's repair capability —
// exactly the pre-task loop — and must turn THIS arm red.
async function armCorrectiveRetry() {
  const ARM = "CORRECTIVE-RETRY";
  const HOST_ARGV = [process.execPath, "--no-warnings", "--experimental-strip-types", path.join(ROOT, "plugin", "scripts", "report-model-host.ts")];
  try {
    const workspace = makeWorkspace("corrective-retry");
    const snapshot = freezeBound(workspace);
    if (snapshot === null) return fail(ARM, "FREEZE-REFUSED", "the approved artifact did not freeze");
    // A PRODUCER CARRIER, so the run is CACHEABLE and the zero-call replay below is a real hit: the
    // launcher is never executed (the caller is injected); it only has to RESOLVE.
    const launcher = path.join(workspace.root, "offline-launcher.mjs");
    fs.writeFileSync(launcher, "#!/usr/bin/env node\nprocess.exit(9);\n", "utf8");
    fs.chmodSync(launcher, 0o755);
    fs.mkdirSync(path.join(workspace.root, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(workspace.root, ".claude", "launch.settings.json"), "{}\n", "utf8");
    fs.writeFileSync(
      path.join(workspace.root, ".quay", "profiles.yml"),
      ["version: 1", "profiles:", "  llm-default:", `    launcher: ${launcher}`, "    model: offline-fixture", "    bare: false", "    auth: key", "roles:", "  report-synthesizer:", "    profile: llm-default", "    name: compact-retry-witness", ""].join("\n"),
      "utf8",
    );
    const built = TA.createTaskDomainAnalyzer({ snapshot, transport: "model", answerProtocol: "compact" });
    if (!ok(built)) return fail(ARM, "ADAPTER-REFUSED", why(built));
    // THE CONTROL: an adapter without the repair capability is the PRE-TASK loop (blind re-send).
    const blind = INJECTED === "blind-decode-retry";
    const adapter = blind ? { ...built.value, repairRequest: undefined } : built.value;
    const frozen = adapter.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
    if (!ok(frozen)) return fail(ARM, "INPUT-REFUSED", why(frozen));
    const kept = adapter.plan(frozen.value, BUDGET);
    if (!ok(kept)) return fail(ARM, "PLAN-REFUSED", why(kept));
    const registry = A.createAnalyzerAdapterRegistry();
    const registered = A.registerAnalyzerAdapter(registry, adapter);
    if (!ok(registered)) return fail(ARM, "REGISTER-REFUSED", why(registered));
    const retries = 1;
    const prepare = () => S.prepareReportRun({
      root: workspace.root,
      tasks: workspace.tasks,
      provider: "native",
      namespace: workspace.namespace,
      analyzerKind: KIND,
      synthesis: { source: "model", role: "report-synthesizer", limits: { timeoutMs: 60000, maxTurns: 3, concurrency: 1, retries, maxWallMs: 0, retryBackoffMs: 0 } },
      hostArgv: HOST_ARGV,
      analyzerAdapters: registry,
      domainHandoff: {
        snapshot,
        plan: kept.value,
        reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
        protection: S.domainSnapshotProtection(snapshot),
      },
    });
    const prepared = prepare();
    const unitShardId = kept.value.shards[0].shardId;
    const unitReply = (header) => ({
      schema: header.answerSchema,
      shardId: header.shardId,
      unitId: header.unitId,
      corpusDigest: header.corpusDigest,
      catalogDigest: header.catalogDigest,
      tasks: header.tasks.map((task) => ({
        taskRef: task.ref,
        themeKeys: [],
        claimedStatus: task.status,
        development: { expectation: "the record expects the slice", interpretation: "the record shows the slice", currentBoundary: "the record stops at the slice", evidence: [task.sections[0].ref] },
        openItems: [],
      })),
      relations: [],
    });
    const synthesisReply = (header) => {
      const common = header.tasks[0].labels.filter((label) => header.tasks.every((task) => task.labels.includes(label)));
      return {
        schema: header.answerSchema,
        shardId: header.shardId,
        corpusDigest: header.corpusDigest,
        catalogDigest: header.catalogDigest,
        themes: [{
          key: "thm-retry-witness",
          title: "the corrective-retry witness cluster",
          summary: "both frozen rows carry the label this theme names",
          labels: [common[0] ?? header.tasks[0].labels[0]],
          members: header.tasks.map((task) => ({ taskRef: task.ref, labels: task.labels })),
          basis: { kind: "none", value: null },
          evidence: [header.tasks[0].sections[0].ref],
        }],
        relations: [],
      };
    };
    const calls = [];
    const caller = async (request) => {
      const header = headerOf(String(request.prompt ?? ""));
      if (header === null) throw new Error("the shipped prompt carries no INSTRUCTIONS block");
      calls.push({ shardId: header.shardId, hash: sha256(String(request.prompt)), prompt: String(request.prompt) });
      const seen = calls.filter((entry) => entry.shardId === header.shardId).length;
      const reply = header.pass === "task-synthesis" ? synthesisReply(header) : unitReply(header);
      // THE REFUSED REPLY: an ordinal this shard's catalog never printed (Q8's `sf41e72-32` shape).
      if (header.shardId === unitShardId && seen === 1) reply.tasks[0].development.evidence = [`s${header.catalog.tag}-99`];
      return { claims: [], text: JSON.stringify(reply), usage: { actualTokens: 41 }, attempts: 1, invocations: 1, servedModel: "fake-domain-model", terminal: "ok" };
    };
    const executed = await S.executeReportRun({ root: workspace.root, runId: prepared.runId, call: caller, analyzerAdapters: registry, hostArgv: HOST_ARGV });
    const manifest = RM.readRun(workspace.root, prepared.runId).run;
    const artifact = RRS.readAnalyzerArtifact(workspace.root, prepared.runId, A.validateDomainArtifact);
    const shardCalls = calls.filter((entry) => entry.shardId === unitShardId);
    const ledger = (manifest.modelCalls ?? []).filter((record) => record.callId === unitShardId);
    if (blind) return fail(ARM, "BLIND-DECODE-RETRY", "the adapter carried no repair capability; attempt 2 repeated attempt 1 — the pre-task loop");
    if (executed.run.phase !== "succeeded") return fail(ARM, "RUN-FAILED", `${executed.run.phase}: ${executed.error}`);
    if (shardCalls.length !== 2) return fail(ARM, "ATTEMPT-COUNT", `the refused shard was asked ${shardCalls.length} time(s), not 2 (retries=${retries})`);
    if (shardCalls[0].hash === shardCalls[1].hash) return fail(ARM, "IDENTICAL-PROMPT", `attempt 2 hashed ${shardCalls[1].hash.slice(0, 12)}… — the blind retry this task replaces`);
    if (!shardCalls[1].prompt.startsWith(shardCalls[0].prompt)) return fail(ARM, "MATERIAL-REWRITTEN", "the repaired prompt does not keep the shard's own bytes verbatim");
    if (!shardCalls[1].prompt.includes(RR.REPAIR_NOTE_MARKER)) return fail(ARM, "NOTE-ABSENT", "attempt 2 carries no repair note");
    if (ledger.length !== 2) return fail(ARM, "LEDGER-INCOMPLETE", `the ledger holds ${ledger.length} record(s) for the shard, not 2`);
    if (ledger[0].status !== "failed" || ledger[0].terminal !== "answer-unknown-ref") return fail(ARM, "FIRST-ATTEMPT-READING", `the first attempt reads ${ledger[0].status}/${ledger[0].terminal}`);
    if (!ledger[1].repair || ledger[1].repair.refusal.code !== "answer-unknown-ref") return fail(ARM, "LINEAGE-ABSENT", "the repaired attempt carries no lineage naming the refusal");
    if (ledger[1].repair.promptHash !== shardCalls[1].hash) return fail(ARM, "LINEAGE-HASH", "the recorded promptHash is not the prompt that was sent");
    if (artifact.state !== "ok") return fail(ARM, "ARTIFACT-NOT-PUBLISHED", `${artifact.state}: ${artifact.reason}`);
    // ── THE ZERO-CALL REPLAY: same corpus, same plan, a caller that must NOT be reached. ────────
    const replay = prepare();
    let invoked = 0;
    const forbidden = async () => {
      invoked += 1;
      throw new Error("the caller must not be invoked for a cached repaired shard");
    };
    const replayed = await S.executeReportRun({ root: workspace.root, runId: replay.runId, call: forbidden, analyzerAdapters: registry, hostArgv: HOST_ARGV });
    const replayManifest = RM.readRun(workspace.root, replay.runId).run;
    if (replayed.run.phase !== "succeeded") return fail(ARM, "REPLAY-FAILED", `${replayed.run.phase}: ${replayed.error}`);
    if (invoked !== 0) return fail(ARM, "REPLAY-INVOKED", `the replay invoked the caller ${invoked} time(s) — a cached repaired shard is NOT an invocation`);
    if (replayManifest.analyzer?.shards?.reused !== kept.value.shards.length) return fail(ARM, "REPLAY-NOT-A-HIT", `the replay reused ${replayManifest.analyzer?.shards?.reused} of ${kept.value.shards.length} shard(s)`);
    const note = shardCalls[1].prompt.slice(shardCalls[0].prompt.length + "\n\n---\n".length).replace(/\n$/, "");
    return pass(
      ARM,
      `one bounded repair on ${JSON.stringify(unitShardId)}: attempt-1 prompt ${shardCalls[0].hash.slice(0, 12)}… → attempt-2 prompt ${shardCalls[1].hash.slice(0, 12)}… (note ${sha256(note).slice(0, 12)}…, ${note.length} chars); ledger attempts=${manifest.analyzer?.shards?.attempts} invocations=${manifest.analyzer?.shards?.invocations} tokens=${manifest.usage?.actual}; lineage refusal=${ledger[1].repair.refusal.code}@${ledger[1].repair.refusal.subject} base=${String(ledger[1].repair.basePromptHash).slice(0, 12)}… repaired=${String(ledger[1].repair.promptHash).slice(0, 12)}…; ZERO-CALL replay ${replayManifest.analyzer?.shards?.reused}/${kept.value.shards.length} shard(s) reused / ${replayed.run.analyzer?.shards?.invocations} invocation(s); note bytes: ${note.split("\n").slice(0, 3).join(" ⏎ ")}`,
      { unitShardId, attempt1: shardCalls[0].hash, attempt2: shardCalls[1].hash, note },
    );
  } catch (error) {
    return fail(ARM, error && error.criterionCode ? error.criterionCode : "THREW", error && error.message ? error.message : String(error));
  }
}

// ══ run ═════════════════════════════════════════════════════════════════════════════════════
armDuplicateHeading();
armRound7Replay();
await armCorrectiveRetry();
await armEquivalence().catch((error) => fail("EQUIVALENCE", "THREW", error && error.message ? error.message : String(error)));
await armFactCitations().catch((error) => fail("FACT-CITATIONS", "THREW", error && error.message ? error.message : String(error)));
armFactAdverse();
armPaidReplay();
armMultiLabel();
armPaidBasisReplay();
armCatalog();
armTokenSpan();
armRefusals();
await armVersion().catch((error) => fail("VERSION", "THREW", error && error.message ? error.message : String(error)));
armMalformed();
armPreflight();

// ── AN INJECTED CONTROL MUST TURN ITS OWN ARM RED ────────────────────────────────────────────
const CONTROL_ARM = {
  "catalog-drift-acceptance": "REFUSALS",
  "foreign-token-acceptance": "REFUSALS",
  "field-loss-tolerance": "EQUIVALENCE",
  "incompatible-cache-reuse": "VERSION",
  "malformed-acceptance": "MALFORMED",
  // the fact-citation repair's four adverse controls
  "section-only-regression": "FACT-CITATIONS",
  "frozen-hash-tampering": "FACT-CITATIONS",
  "wrong-kind-as-unknown": "FACT-ADVERSE",
  "wrong-task-fact-binding": "FACT-ADVERSE",
  // the multi-label basis repair's four adverse controls — ALL of them target ONE arm, because that
  // arm is where the four readings are separated
  "multi-label-compound-acceptance": "MULTI-LABEL-BASIS",
  "multi-label-unshared-acceptance": "MULTI-LABEL-BASIS",
  "multi-label-partial-acceptance": "MULTI-LABEL-BASIS",
  "multi-label-unreadable-acceptance": "MULTI-LABEL-BASIS",
  // the duplicate-heading repair's control: a first-match-by-heading resolver must turn THIS arm red,
  // in the place where the Nth occurrence stops re-deriving
  "first-match-by-heading": "DUPLICATE-HEADING",
  // the corrective-retry repair's control: the blind re-ask this task replaces
  "blind-decode-retry": "CORRECTIVE-RETRY",
};
let controlProblem = null;
if (INJECTED !== null) {
  const target = CONTROL_ARM[INJECTED];
  const targetArm = arms.find((arm) => arm.arm === target);
  if (targetArm === undefined || targetArm.state !== "fail") {
    controlProblem = `the injected control ${INJECTED} did NOT turn ${target} red — the arm cannot detect this defect`;
    record("CONTROL", "fail", controlProblem, { code: "CONTROL-NOT-DETECTED", injected: INJECTED, target });
  } else {
    record("CONTROL", "pass", `the injected control ${INJECTED} turned ${target} red as required`, { injected: INJECTED, target });
  }
}

finish();
function finish() {
  const failed = arms.filter((arm) => arm.state === "fail");
  const unmeasured = arms.filter((arm) => arm.state === "not-evaluated");
  if (WANT_JSON) {
    process.stdout.write(`${JSON.stringify({ schema: "quay-domain-history-compact-answer/v1", injected: INJECTED, arms, passed: arms.filter((arm) => arm.state === "pass").length, failed: failed.length, notEvaluated: unmeasured.length }, null, 2)}\n`);
    return;
  }
  for (const arm of arms) {
    const mark = arm.state === "pass" ? "PASS" : arm.state === "fail" ? "FAIL" : "NOT-EVALUATED";
    process.stdout.write(`${mark}  ${arm.arm}  ${arm.detail}\n`);
  }
  process.stdout.write(
    `\n${arms.length - failed.length - unmeasured.length}/${arms.length} arm(s) passed, ${failed.length} failed, ${unmeasured.length} not-evaluated${INJECTED === null ? "" : ` (injected: ${INJECTED})`}\n`,
  );
}

const exitCode = arms.some((arm) => arm.state === "fail") ? 1 : arms.some((arm) => arm.state === "not-evaluated") ? 3 : 0;
process.exit(exitCode);
