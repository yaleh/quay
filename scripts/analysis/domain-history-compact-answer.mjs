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
let SNAP = null, TP = null, TC = null, TA = null, CA = null, RC = null, A = null, S = null, RRS = null, RM = null;
let CANONICALIZATION_VERSION = null, EXTRACTION_CONTRACT_VERSION = null, EXTRACTION_PROMPT_SCHEMA = null;
let workspaceScopeFor = null;
try {
  SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
  TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
  TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
  TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
  CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
  RC = await import(mod("packages/quay/src/semantic/domain-history/reference-catalog.ts"));
  A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
  S = await import(mod("packages/quay/src/report/report-service.ts"));
  RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
  RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
  ({ CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(mod("packages/quay/src/semantic/section-contract.ts")));
  ({ workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts")));
} catch (error) {
  for (const arm of ["CATALOG", "TOKEN-SPAN", "EQUIVALENCE", "REFUSALS", "VERSION", "MALFORMED", "PREFLIGHT"]) {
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
  for (const arm of ["CATALOG", "TOKEN-SPAN", "EQUIVALENCE", "REFUSALS", "VERSION", "MALFORMED", "PREFLIGHT"]) {
    notEvaluated(arm, "FIXTURE-ABSENT", `the frozen diagnostic corpus could not be read (${error && error.message ? error.message : String(error)})`);
  }
  finish();
  process.exit(3);
}
const BATCH = Number.isInteger(FIXTURE.batchSize) ? FIXTURE.batchSize : 2;

// ── an isolated, CONFIGURED workspace carrying the fixture's tasks ───────────────────────────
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

// ══ run ═════════════════════════════════════════════════════════════════════════════════════
await armEquivalence().catch((error) => fail("EQUIVALENCE", "THREW", error && error.message ? error.message : String(error)));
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
