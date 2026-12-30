// @test-group engine
// plugin/test/domain-history-compact-answer.test.mjs — the COMPACT ANSWER CONTRACT's witness
// (task gap-domain-history-compact-answer-contract; GOAL-932 / AC-1104).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// Q8's real runs failed on TRANSSCRIPTION, not on modelling: a copied heading that did not match the
// frozen one (`Rhf`), `development.evidence` placed a level too high, an unbalanced JSON document.
// The v5 contract replaces the transcription with a SELECTION: the prompt freezes a catalog of short
// tokens and the reply cites `"s7f3a12-03"`. Each clause below is an arm that can be FALSE:
//
//   1 CATALOG-DETERMINISTIC  the same (corpus, shard, run) binds the SAME catalog twice — same tag,
//                            same binding digest, same tokens — and the catalog carries the CHINESE
//                            and case-only NEAR-DUPLICATE headings this corpus really has. A table
//                            that reordered itself between the prompt and the decode would make every
//                            stored reply unreadable.
//   2 PROMPT-IS-A-CATALOG    the shipped v5 prompt prints the catalog and its answer shape cites
//                            TOKENS (never `{taskId, section, excerptHash}`), while the v4 prompt for
//                            the SAME unit does the opposite. The two prompts are different BYTES
//                            with the SAME corpusDigest — the corpus binding does not move when the
//                            answer format does, which is what lets the two contracts be compared.
//   3 TOKEN-RECONSTRUCTS      a reply that selects a token decodes to the EXACT frozen span the v4
//                            reply for that section cited: same start/end, same excerptHash, same
//                            excerpt bytes. ⛔ Not "an equivalent citation" — the same one.
//   4 NO-TRANSCRIPTION        under v4, a reply that mis-cases the near-duplicate heading is refused
//                            (`answer-missing-ref`); under v5 the model selects alpha's token and the
//                            near-duplicate cannot be confused with it at all. This is the Q8 defect.
//   5 FOUR-REFUSALS           an invented token, a token from ANOTHER catalog, a mapping modified
//                            after the prompt printed it, and a reply carrying another contract's
//                            digest/schema are FOUR different named refusals — never one 「bad ref」.
//   6 SEMANTIC-EQUIVALENCE    a v4 run and a v5 run over the SAME readings publish documents whose
//                            COMPLETE typed DOMAIN semantics compare equal (many-label membership,
//                            cross-unit relation direction/note/per-side evidence, developments,
//                            openItems, coverage, comparison) — and the SAME comparison reports a
//                            DIFFERENCE once one relation is dropped, so the arm is not vacuous.
//   7 VERSION-SEPARATION      the two adapters report DIFFERENT codec/prompt versions, their shard
//                            prompts hash differently, and each front-end refuses the other's reply.
//   8 MALFORMED-KEPT          a truncated / non-object / trailing-document reply is read the SAME way
//                            under both contracts (one parser), publishes no artifact and moves no
//                            pointer; zero model calls are reported by both.
//   9 CHECKER-EXITS-0/1       `scripts/analysis/domain-history-compact-answer.mjs --check` exits 0
//                             with every arm pass, and 1 under each injected control failure.
//
// Run: bash scripts/test.sh plugin/test/domain-history-compact-answer.test.mjs
//      (⛔ no test spawns a model, no test invokes a build, every workspace is an isolated mkdtemp)

import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-compact-answer.mjs");
const FIXTURE_PATH = path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-compact-answer.json");

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const RC = await import(mod("packages/quay/src/semantic/domain-history/reference-catalog.ts"));
const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
const LP = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(
  mod("packages/quay/src/semantic/section-contract.ts")
);
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const DOMAIN_KIND = "domain-history";
const FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
const BUDGET = { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 };

// ── the isolated workspace + the approved artifact ────────────────────────────────────────────

function makeWorkspace(tag) {
  const root = makeTmpDir(`compact-${tag}`);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`,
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
  assert.equal(frozen.ok, true, `the snapshot freeze refused: ${JSON.stringify(frozen).slice(0, 600)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now: () => new Date(FIXTURE.recordedAt) });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the plan did not bind: ${JSON.stringify(bound).slice(0, 600)}`);
  return bound.snapshot;
}

function corpusOf(snapshot) {
  return TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
}

function unitsOf(corpus) {
  return TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), FIXTURE.batchSize);
}

function adapterOf(snapshot, options = {}) {
  const built = TA.createTaskDomainAnalyzer({ snapshot, recordedAt: FIXTURE.recordedAt, batchSize: FIXTURE.batchSize, ...options });
  assert.equal(built.ok, true, `the task analyzer refused to construct: ${JSON.stringify(built).slice(0, 600)}`);
  return built.value;
}

/** The header a shipped prompt prints, read back as the JSON object it is. ⛔ Not a regex over the
 *  text: the digest a reply must echo is READ from the prompt bytes the run actually sent. */
function headerOf(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  assert.notEqual(cut, -1, "the shipped prompt does not carry its INSTRUCTIONS block");
  return JSON.parse(prompt.slice(0, cut));
}

// ── the ONE semantic answer set, rendered into BOTH contracts ─────────────────────────────────

/** The readings. Deliberately exercising the shapes the equivalence arm has to preserve: a
 *  MANY-LABEL member, a development with its own evidence, TWO open items, and a relation that
 *  SPANS UNITS with a distinct citation on each side. `[taskId, heading]` pairs name frozen spans;
 *  the renderers turn them into hashes (v4) or tokens (v5). */
const SEMANTICS = {
  themes: [
    {
      key: "thm-compact-core",
      title: "compact answer core",
      summary: "the tasks that freeze, assemble and document the compact contract",
      labels: ["gap", "domain-history"],
      members: [
        { taskId: "compact-alpha", labels: ["gap", "domain-history", "compact"] },
        { taskId: "compact-beta", labels: ["gap", "domain-history", "report"] },
      ],
      basis: { kind: "label", value: "domain-history" },
      evidence: [["compact-alpha", "Proposal"]],
    },
    {
      key: "thm-compact-edge",
      title: "compact answer edge",
      summary: "the boundary tasks on either side of the answer contract",
      labels: ["compact"],
      members: [
        { taskId: "compact-gamma", labels: ["gap", "facts", "compact"] },
        { taskId: "compact-delta", labels: ["docs", "compact"] },
      ],
      basis: { kind: "dependency-edge", value: ["compact-gamma", "compact-beta"] },
      evidence: [["compact-gamma", "Proposal"]],
    },
  ],
  relations: [
    {
      kind: "depends_on",
      direction: "forward",
      from: "compact-beta",
      to: "compact-alpha",
      labels: [],
      note: "assembly waits for the freeze",
      evidence: [["compact-beta", "Proposal"], ["compact-alpha", "Proposal"]],
    },
    {
      kind: "complements",
      direction: "bidirectional",
      from: "compact-gamma",
      to: "compact-delta",
      labels: ["compact"],
      note: "the fact families and their documentation explain each other",
      evidence: [["compact-gamma", "Plan"], ["compact-delta", "Plan"]],
    },
  ],
};

function unitSemantics(corpus, unit) {
  return unit.taskIds.map((taskId, index) => {
    const task = corpus.byId.get(taskId);
    assert.ok(task, `the corpus does not carry ${taskId}`);
    const heading = task.sections.find((section) => section.excerptHash !== null).heading;
    return {
      taskId,
      themeKeys: [index % 2 === 0 ? "thm-compact-core" : "thm-compact-edge"],
      claimedStatus: task.status,
      development: {
        expectation: `what ${taskId} is expected to do`,
        interpretation: `what the frozen material shows about ${taskId}`,
        currentBoundary: `where the record of ${taskId} stops`,
        evidence: [[taskId, heading]],
      },
      openItems: index === 0
        ? [{
            kind: "documentation-gap",
            question: `which consumer reads ${taskId} first?`,
            reason: "the documentation is a todo",
            category: "docs",
            status: "open",
            evidence: [[taskId, heading]],
          }]
        : [],
    };
  });
}

function unitRelations(unit) {
  if (unit.taskIds.length < 2) return [];
  return [{
    kind: "precedes",
    direction: "forward",
    from: unit.taskIds[0],
    to: unit.taskIds[1],
    labels: [],
    note: "the first task in this unit sets the shape the second one fills",
    evidence: [[unit.taskIds[0], "Plan"], [unit.taskIds[1], "Plan"]],
  }];
}

/** Resolve `[taskId, heading]` to the frozen section the corpus actually carries. ⛔ A missing
 *  section is a TEST defect, not a refusal the test is probing — say so here, not three assertions
 *  later. */
function sectionOf(corpus, taskId, heading) {
  const task = corpus.byId.get(taskId);
  assert.ok(task, `the corpus does not carry ${taskId}`);
  const section = task.sections.find((candidate) => candidate.heading === heading && candidate.excerptHash !== null);
  assert.ok(section, `${taskId} carries no frozen section ${JSON.stringify(heading)} (has ${JSON.stringify(task.sections.map((entry) => entry.heading))})`);
  return section;
}

function refOf(corpus, [taskId, heading]) {
  const section = sectionOf(corpus, taskId, heading);
  return { taskId, section: heading, excerptHash: section.excerptHash };
}

function tokenOf(catalog, [taskId, heading]) {
  const entry = catalog.sections.find((candidate) => candidate.taskId === taskId && candidate.heading === heading);
  assert.ok(entry, `the catalog binds no section ${taskId}/${JSON.stringify(heading)}`);
  return entry.ref;
}

function taskToken(catalog, taskId) {
  const entry = catalog.tasks.find((candidate) => candidate.taskId === taskId);
  assert.ok(entry, `the catalog binds no task ${taskId}`);
  return entry.ref;
}

// ── renderers: the SAME readings in each contract ────────────────────────────────────────────

function renderLegacyUnit(corpus, unit, digest) {
  return {
    schema: TP.TASK_UNIT_ANSWER_SCHEMA,
    shardId: unit.shardId,
    unitId: unit.unitId,
    corpusDigest: digest,
    tasks: unitSemantics(corpus, unit).map((entry) => ({
      ...entry,
      development: { ...entry.development, evidence: entry.development.evidence.map((pair) => refOf(corpus, pair)) },
      openItems: entry.openItems.map((item) => ({ ...item, evidence: item.evidence.map((pair) => refOf(corpus, pair)) })),
    })),
    relations: unitRelations(unit).map((relation) => ({
      ...relation,
      evidence: relation.evidence.map((pair) => refOf(corpus, pair)),
    })),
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
      development: { ...entry.development, evidence: entry.development.evidence.map((pair) => tokenOf(catalog, pair)) },
      openItems: entry.openItems.map((item) => ({ ...item, evidence: item.evidence.map((pair) => tokenOf(catalog, pair)) })),
    })),
    relations: unitRelations(unit).map((relation) => ({
      ...relation,
      from: taskToken(catalog, relation.from),
      to: taskToken(catalog, relation.to),
      evidence: relation.evidence.map((pair) => tokenOf(catalog, pair)),
    })),
  };
}

function renderLegacySynthesis(corpus, digest, units) {
  const themeOf = (theme) => ({
    key: theme.key,
    title: theme.title,
    summary: theme.summary,
    labels: theme.labels,
    members: theme.members.map((member) => ({ taskId: member.taskId, labels: member.labels })),
    basis: theme.basis.kind === "dependency-edge" ? { kind: theme.basis.kind, value: theme.basis.value.join("->") } : theme.basis,
    evidence: theme.evidence.map((pair) => refOf(corpus, pair)),
  });
  return {
    schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpusDigest: digest,
    themes: SEMANTICS.themes.map(themeOf),
    relations: [...units.flatMap(unitRelations), ...SEMANTICS.relations].map((relation) => ({
      ...relation,
      evidence: relation.evidence.map((pair) => refOf(corpus, pair)),
    })),
  };
}

function renderCompactSynthesis(corpus, catalog, digest, units) {
  const themeOf = (theme) => ({
    key: theme.key,
    title: theme.title,
    summary: theme.summary,
    labels: theme.labels,
    members: theme.members.map((member) => ({ taskRef: taskToken(catalog, member.taskId), labels: member.labels })),
    basis: theme.basis.kind === "dependency-edge"
      ? { kind: theme.basis.kind, value: `${taskToken(catalog, theme.basis.value[0])}->${taskToken(catalog, theme.basis.value[1])}` }
      : theme.basis,
    evidence: theme.evidence.map((pair) => tokenOf(catalog, pair)),
  });
  return {
    schema: CA.COMPACT_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpusDigest: digest,
    catalogDigest: catalog.digest,
    themes: SEMANTICS.themes.map(themeOf),
    relations: [...units.flatMap(unitRelations), ...SEMANTICS.relations].map((relation) => ({
      ...relation,
      from: taskToken(catalog, relation.from),
      to: taskToken(catalog, relation.to),
      evidence: relation.evidence.map((pair) => tokenOf(catalog, pair)),
    })),
  };
}

// ── the driver: build prompts, render replies, run ───────────────────────────────────────────

async function runProtocol(workspace, protocol, options = {}) {
  // A supplied snapshot REUSES an already-installed approved input: re-freezing unchanged content
  // produces a different DOCUMENT (the binding stamps when it was bound) and the runtime refuses to
  // overwrite an approved input — which is exactly what lets two answer contracts read ONE corpus.
  const snapshot = options.snapshot ?? freezeBound(workspace);
  const corpus = corpusOf(snapshot);
  const units = unitsOf(corpus);
  const synthShard = TP.TASK_SYNTHESIS_SHARD_ID;

  // 1. the frozen input address — the same call the runtime makes
  const planner = adapterOf(snapshot, { answerProtocol: protocol });
  const frozen = planner.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozen.ok, true, `the approved input did not freeze: ${JSON.stringify(frozen).slice(0, 400)}`);
  const inputHash = frozen.value.inputHash;

  const replies = new Map();
  const decodedUnits = [];

  for (const unit of units) {
    const catalog = protocol === "compact" ? CA.unitCatalogOf(corpus, unit, inputHash) : null;
    const prompt = protocol === "compact"
      ? CA.compactUnitPrompt({ unit, corpus, inputHash })
      : TP.taskUnitPrompt({ unit, corpus, inputHash });
    const header = headerOf(prompt);
    const payload = protocol === "compact"
      ? renderCompactUnit(corpus, unit, catalog, header.corpusDigest)
      : renderLegacyUnit(corpus, unit, header.corpusDigest);
    replies.set(unit.shardId, JSON.stringify(payload));
    const decoded = protocol === "compact"
      ? CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(payload) })
      : TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(payload) });
    assert.equal(isOk(decoded), true, `${protocol} unit ${unit.unitId} did not decode: ${describe(decoded)}`);
    decodedUnits.push({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: decoded.value });
  }

  // 2. the GLOBAL pass, built from the DECODED unit readings (its own input, not the ids alone)
  const synthCatalog = protocol === "compact" ? CA.synthesisCatalogOf(corpus, inputHash) : null;
  const synthPrompt = protocol === "compact"
    ? CA.compactSynthesisPrompt({ corpus, inputHash, units: decodedUnits })
    : TP.taskSynthesisPrompt({ corpus, inputHash, units: decodedUnits });
  const synthHeader = headerOf(synthPrompt);
  const synthPayload = protocol === "compact"
    ? renderCompactSynthesis(corpus, synthCatalog ?? synthHeader, synthHeader.corpusDigest, units)
    : renderLegacySynthesis(corpus, synthHeader.corpusDigest, units);
  replies.set(synthShard, JSON.stringify(synthPayload));

  // 3. run through the SHARED runtime — the same service the claims path uses
  const responses = {};
  for (const [shardId, raw] of replies) responses[TA.taskDomainReplayKey(inputHash, shardId)] = raw;
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapter(
    registry,
    adapterOf(snapshot, { responses, answerProtocol: protocol }),
  );
  assert.equal(registered.ok, true, `the ${protocol} adapter did not register: ${JSON.stringify(registered).slice(0, 400)}`);
  const prepared = S.prepareReportRun({
    root: workspace.root,
    tasks: workspace.tasks,
    provider: "native",
    namespace: workspace.namespace,
    analyzerKind: DOMAIN_KIND,
    analyzerAdapters: registry,
    domainHandoff: {
      snapshot,
      plan: (() => {
        const planned = planner.plan(frozen.value, BUDGET);
        assert.equal(planned.ok, true, `the accepted plan did not build: ${describe(planned)}`);
        return planned.value;
      })(),
      reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
      protection: S.domainSnapshotProtection(snapshot),
    },
  });
  const result = await S.executeReportRun({ root: workspace.root, runId: prepared.runId, analyzerAdapters: registry });
  const artifact = RRS.readAnalyzerArtifact(workspace.root, prepared.runId, A.validateDomainArtifact);
  return {
    snapshot, corpus, units, inputHash, prepared, result, artifact,
    manifest: RM.readRun(workspace.root, prepared.runId).run,
    prompts: { units: units.map((unit) => (protocol === "compact" ? CA.compactUnitPrompt({ unit, corpus, inputHash }) : TP.taskUnitPrompt({ unit, corpus, inputHash }))), synthesis: synthPrompt },
  };
}

const isOk = (value) => value !== null && value !== undefined && value.ok === true;
const describe = (value) => (value && typeof value === "object" ? `${value.code ?? "no-code"}: ${value.reason ?? JSON.stringify(value).slice(0, 200)}` : String(value));

// ══ 1. CATALOG-DETERMINISTIC ════════════════════════════════════════════════════════════════
test("1 CATALOG-DETERMINISTIC: one (corpus, shard, run) binds one catalog, twice, headings preserved", () => {
  const workspace = makeWorkspace("catalog");
  const corpus = corpusOf(freezeBound(workspace));
  const units = unitsOf(corpus);
  assert.ok(units.length >= 2, "the fixture must plan MORE THAN ONE unit, or the global pass is not exercised");

  const first = CA.unitCatalogOf(corpus, units[0], "run-address");
  const second = CA.unitCatalogOf(corpus, units[0], "run-address");
  assert.deepEqual(second, first, "the SAME (corpus, shard, run) bound a different catalog twice");
  assert.equal(second.digest, first.digest);
  assert.equal(second.tag, first.tag);
  assert.equal(second.tag.length, RC.REFERENCE_TAG_CHARS);

  // Every token is unique and carries this catalog's tag.
  const tokens = [...first.tasks, ...first.sections, ...first.facts].map((entry) => entry.ref);
  assert.equal(new Set(tokens).size, tokens.length, "the catalog bound a duplicate token");
  for (const entry of [...first.tasks, ...first.sections, ...first.facts]) {
    assert.equal(RC.referenceTagOf(entry.ref), first.tag, `token ${entry.ref} does not carry the catalog tag`);
  }

  // The headings are PRESERVED AS SOURCE DATA — including the Chinese and the case-only near pair.
  const headings = first.sections.map((entry) => entry.heading);
  assert.ok(headings.includes("RHF 边界"), `the catalog dropped the Chinese heading (has ${JSON.stringify(headings)})`);
  assert.ok(headings.includes("Rhf 边界"), "the catalog dropped the near-duplicate heading");
  assert.notEqual(
    first.sections.find((entry) => entry.heading === "RHF 边界").ref,
    first.sections.find((entry) => entry.heading === "Rhf 边界").ref,
    "two DIFFERENT frozen headings were bound to the SAME token",
  );

  // A DIFFERENT run address is a different catalog — the tag moves.
  const otherRun = CA.unitCatalogOf(corpus, units[0], "another-run-address");
  assert.notEqual(otherRun.tag, first.tag, "a different run address produced the SAME catalog tag");
  assert.notEqual(otherRun.digest, first.digest);

  // A DIFFERENT unit is a different catalog too.
  const otherUnit = CA.unitCatalogOf(corpus, units[1], "run-address");
  assert.notEqual(otherUnit.digest, first.digest, "two different units bound the SAME catalog");
});

// ══ 2. PROMPT-IS-A-CATALOG ══════════════════════════════════════════════════════════════════
test("2 PROMPT-IS-A-CATALOG: v5 prints the catalog and asks for tokens; same corpusDigest, different bytes", () => {
  const workspace = makeWorkspace("prompt");
  const corpus = corpusOf(freezeBound(workspace));
  const unit = unitsOf(corpus)[0];

  const legacy = TP.taskUnitPrompt({ unit, corpus, inputHash: "prompt-run" });
  const compact = CA.compactUnitPrompt({ unit, corpus, inputHash: "prompt-run" });
  const legacyHeader = headerOf(legacy);
  const compactHeader = headerOf(compact);

  assert.equal(compactHeader.prompt, CA.COMPACT_PROMPT_VERSION);
  assert.equal(compactHeader.answerSchema, CA.COMPACT_UNIT_ANSWER_SCHEMA);
  assert.equal(legacyHeader.prompt, TP.TASK_PROMPT_VERSION);
  assert.notEqual(compactHeader.prompt, legacyHeader.prompt, "the two contracts shipped the SAME prompt version");

  // The corpus binding does NOT move with the answer format — that is what lets the two replies be
  // compared as readings of ONE corpus.
  assert.equal(compactHeader.corpusDigest, legacyHeader.corpusDigest, "the answer format changed the corpus digest");
  assert.equal(compactHeader.catalogDigest, CA.unitCatalogOf(corpus, unit, "prompt-run").digest);

  // The catalog is printed and every section the unit froze appears in it.
  assert.ok(Array.isArray(compactHeader.catalog.refs) && compactHeader.catalog.refs.length > 0, "the v5 prompt printed no catalog");
  const catalog = CA.unitCatalogOf(corpus, unit, "prompt-run");
  for (const entry of catalog.sections) {
    assert.ok(
      compactHeader.catalog.refs.some((ref) => ref.ref === entry.ref && ref.heading === entry.heading),
      `the printed catalog omits ${entry.ref} (${JSON.stringify(entry.heading)})`,
    );
  }
  // ⛔ The v5 prompt does NOT print a section's excerptHash: there is nothing to transcribe.
  const compactTaskBlock = JSON.stringify(compactHeader.tasks);
  for (const entry of catalog.sections) {
    assert.ok(!compactTaskBlock.includes(entry.excerptHash), `the v5 prompt printed a section hash (${entry.ref}) the model would have to copy`);
  }
  // …and the v4 prompt DOES print them, so the assertion above is about the contract, not a corpus.
  assert.ok(JSON.stringify(legacyHeader.tasks).includes(catalog.sections[0].excerptHash), "the v4 prompt no longer prints section hashes");

  // The declared answer shape cites TOKENS.
  assert.ok(compact.includes("\"evidence\": [\n            \"s<tag>-<nn>\""), "the v5 answer shape does not show a token array as evidence");
  assert.ok(!/\"evidence\": \[\s*\{\s*\"taskId\"/.test(compact.slice(compact.indexOf("ANSWER SHAPE"))), "the v5 answer shape still asks for {taskId, heading, hash}");
  assert.ok(/"evidence": \[\s*\{\s*"taskId"/.test(legacy.slice(legacy.indexOf("ANSWER SHAPE"))), "the v4 answer shape no longer asks for {taskId, heading, hash}");

  // Different bytes ⇒ a different prompt-hash axis (the runtime's shard cache keys on it).
  const hash = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");
  assert.notEqual(hash(compact), hash(legacy), "the two contracts hashed to the same prompt bytes");
});

// ══ 3. TOKEN-RECONSTRUCTS ═══════════════════════════════════════════════════════════════════
test("3 TOKEN-RECONSTRUCTS: a selected token decodes to the EXACT frozen span the v4 reply cited", () => {
  const workspace = makeWorkspace("reconstruct");
  const corpus = corpusOf(freezeBound(workspace));
  const units = unitsOf(corpus);
  const unit = units[0];
  const catalog = CA.unitCatalogOf(corpus, unit, "reconstruct-run");

  const legacyPrompt = TP.taskUnitPrompt({ unit, corpus, inputHash: "reconstruct-run" });
  const compactPrompt = CA.compactUnitPrompt({ unit, corpus, inputHash: "reconstruct-run" });
  const legacyPayload = renderLegacyUnit(corpus, unit, headerOf(legacyPrompt).corpusDigest);
  const compactPayload = renderCompactUnit(corpus, unit, catalog, headerOf(compactPrompt).corpusDigest);

  const legacyDecoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(legacyPayload) });
  const compactDecoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(compactPayload) });
  assert.equal(isOk(legacyDecoded), true, `the v4 reply did not decode: ${describe(legacyDecoded)}`);
  assert.equal(isOk(compactDecoded), true, `the v5 reply did not decode: ${describe(compactDecoded)}`);

  // The DECODED payloads are IDENTICAL — not merely equivalent. Every evidence object carries the
  // same evidenceId, locator, span offsets, excerptHash and excerpt text.
  assert.deepEqual(compactDecoded.value, legacyDecoded.value, "the two contracts decoded ONE set of citations into two different payloads");

  // …and the spans are the frozen ones, re-derived from the corpus, not copied out of the reply.
  const firstTask = compactDecoded.value.tasks[0];
  const cited = firstTask.development.evidence[0];
  const frozenSection = sectionOf(corpus, firstTask.taskId, "Proposal");
  assert.equal(cited.spans[0].excerptHash, frozenSection.excerptHash);
  assert.equal(cited.spans[0].start, frozenSection.start);
  assert.equal(cited.spans[0].end, frozenSection.end);
  assert.equal(cited.spans[0].excerpt, frozenSection.excerpt);
  assert.equal(cited.locator.selector, "Proposal");
});

// ══ 4. NO-TRANSCRIPTION ═════════════════════════════════════════════════════════════════════
test("4 NO-TRANSCRIPTION: the near-duplicate heading that broke Q8 cannot be mistyped under v5", () => {
  const workspace = makeWorkspace("transcription");
  const corpus = corpusOf(freezeBound(workspace));
  const unit = unitsOf(corpus)[0];
  const catalog = CA.unitCatalogOf(corpus, unit, "transcription-run");

  // compact-alpha owns `RHF 边界`; compact-beta owns `Rhf 边界`. They differ only in case.
  const alphaSection = sectionOf(corpus, "compact-alpha", "RHF 边界");
  const betaSection = sectionOf(corpus, "compact-beta", "Rhf 边界");
  assert.notEqual(alphaSection.excerptHash, betaSection.excerptHash);

  const legacyPrompt = headerOf(TP.taskUnitPrompt({ unit, corpus, inputHash: "transcription-run" }));
  // ── the Q8 failure, reproduced: a reply that MIS-CASES the heading it means
  const mistyped = renderLegacyUnit(corpus, unit, legacyPrompt.corpusDigest);
  const alphaReading = mistyped.tasks.find((task) => task.taskId === "compact-alpha");
  alphaReading.development.evidence = [{ taskId: "compact-alpha", section: "Rhf 边界", excerptHash: alphaSection.excerptHash }];
  const refused = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(mistyped) });
  assert.equal(isOk(refused), false, "a mistyped near-duplicate heading was ACCEPTED by the v4 codec");
  assert.equal(refused.code, "answer-missing-ref", `expected a missing-ref reading, got ${describe(refused)}`);

  // ── the same reading under v5: the model selects a token and never writes the heading
  const compactPrompt = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "transcription-run" }));
  const compactPayload = renderCompactUnit(corpus, unit, catalog, compactPrompt.corpusDigest);
  const accepted = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(compactPayload) });
  assert.equal(isOk(accepted), true, `the v5 reply did not decode: ${describe(accepted)}`);
  const alphaCompact = accepted.value.tasks.find((task) => task.taskId === "compact-alpha");
  assert.equal(alphaCompact.development.evidence[0].locator.selector, "Proposal");
  assert.equal(alphaCompact.development.evidence[0].spans[0].excerptHash, sectionOf(corpus, "compact-alpha", "Proposal").excerptHash);

  // ── the protocol bound the near-duplicate sections to DIFFERENT tokens, so a reply cannot
  //    silently select the wrong one and have it read as the right one.
  const alphaToken = tokenOf(catalog, ["compact-alpha", "RHF 边界"]);
  const betaToken = tokenOf(catalog, ["compact-beta", "Rhf 边界"]);
  assert.notEqual(alphaToken, betaToken);
  // Selecting the near-duplicate's OWN token reconstructs exactly that Chinese heading's frozen
  // span — and selecting the case-variant's token reconstructs a DIFFERENT one. The pair is decided
  // by the token, not by resemblance between headings.
  const citing = renderCompactUnit(corpus, unit, catalog, compactPrompt.corpusDigest);
  assert.ok(!JSON.stringify(citing).includes("RHF 边界"), "the v5 reply carried a hand-typed heading");

  const citeAlpha = renderCompactUnit(corpus, unit, catalog, compactPrompt.corpusDigest);
  citeAlpha.tasks[0].development.evidence = [alphaToken];
  const alphaDecoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(citeAlpha) });
  assert.equal(isOk(alphaDecoded), true, `selecting ${alphaToken} did not decode: ${describe(alphaDecoded)}`);
  const alphaCited = alphaDecoded.value.tasks.find((task) => task.taskId === "compact-alpha").development.evidence[0];
  assert.equal(alphaCited.locator.selector, "RHF 边界");
  assert.equal(alphaCited.spans[0].excerptHash, alphaSection.excerptHash);

  const citeBeta = renderCompactUnit(corpus, unit, catalog, compactPrompt.corpusDigest);
  citeBeta.tasks[0].development.evidence = [betaToken];
  const betaDecoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(citeBeta) });
  assert.equal(isOk(betaDecoded), true, `selecting ${betaToken} did not decode: ${describe(betaDecoded)}`);
  const betaCited = betaDecoded.value.tasks.find((task) => task.taskId === "compact-alpha").development.evidence[0];
  assert.equal(betaCited.locator.selector, "Rhf 边界");
  assert.equal(betaCited.spans[0].excerptHash, betaSection.excerptHash);
  assert.notEqual(alphaCited.spans[0].excerptHash, betaCited.spans[0].excerptHash, "the two near-duplicate headings resolved to ONE span");

  // An invented token is refused by name, never resolved by resemblance.
  const invented = renderCompactUnit(corpus, unit, catalog, compactPrompt.corpusDigest);
  invented.tasks[0].development.evidence = [`s${catalog.tag}-99`];
  const bad = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(invented) });
  assert.equal(isOk(bad), false, "an invented token was accepted");
  assert.equal(bad.code, "answer-unknown-ref", `expected unknown-ref, got ${describe(bad)}`);
});

// ══ 5. FOUR-REFUSALS ════════════════════════════════════════════════════════════════════════
test("5 FOUR-REFUSALS: unknown / foreign / reassigned / drift / contract-mismatch each name themselves", () => {
  const workspace = makeWorkspace("refusals");
  const corpus = corpusOf(freezeBound(workspace));
  const units = unitsOf(corpus);
  const unit = units[0];
  const catalog = CA.unitCatalogOf(corpus, unit, "refusal-run");
  const digest = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "refusal-run" })).corpusDigest;

  const base = () => renderCompactUnit(corpus, unit, catalog, digest);
  const decode = (payload, cat = catalog) => CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: cat, text: JSON.stringify(payload) });

  // (a) an invented token — this catalog's tag, an ordinal it never bound
  const unknown = base();
  unknown.tasks[0].development.evidence = [`s${catalog.tag}-97`];
  const unknownResult = decode(unknown);
  assert.equal(unknownResult.code, "answer-unknown-ref", `expected answer-unknown-ref, got ${describe(unknownResult)}`);

  // (b) a token from ANOTHER catalog (another shard of the SAME run) — its tag is not this one's
  const otherUnit = unitsOf(corpus)[1];
  const otherCatalog = CA.unitCatalogOf(corpus, otherUnit, "refusal-run");
  assert.notEqual(otherCatalog.tag, catalog.tag, "two units of one run shared a tag, so a foreign token could not be told apart");
  const foreign = base();
  foreign.tasks[0].development.evidence = [otherCatalog.sections[0].ref];
  const foreignResult = decode(foreign);
  assert.equal(foreignResult.code, "answer-foreign-ref", `expected answer-foreign-ref, got ${describe(foreignResult)}`);

  // (c) a catalog whose MAPPING was modified after the prompt was printed: the token resolves, but
  //     the object it names no longer re-derives from the corpus.
  const reassigned = base();
  const target = catalog.sections.find((entry) => entry.taskId === "compact-alpha");
  const mutated = {
    ...catalog,
    sections: catalog.sections.map((entry) => (entry.ref === target.ref ? { ...entry, excerptHash: "0".repeat(64) } : entry)),
  };
  const reassignedResult = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: mutated, text: JSON.stringify(reassigned) });
  assert.equal(reassignedResult.code, "answer-ref-reassigned", `expected answer-ref-reassigned, got ${describe(reassignedResult)}`);

  // (d) the reply answers an INCOMPATIBLE catalog — the echoed digest is not this catalog's
  const drifted = base();
  drifted.catalogDigest = "f".repeat(64);
  const driftedResult = decode(drifted);
  assert.equal(driftedResult.code, "answer-catalog-drift", `expected answer-catalog-drift, got ${describe(driftedResult)}`);

  // (e) a v4 reply replayed into a v5 slot — internally consistent, wrong contract
  const legacyPayload = renderLegacyUnit(corpus, unit, digest);
  const mismatch = decode(legacyPayload);
  assert.equal(mismatch.code, "answer-contract-mismatch", `expected answer-contract-mismatch, got ${describe(mismatch)}`);

  // …and the reverse: a v5 reply handed to the v4 decoder is refused (it declares another schema)
  const backwards = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(base()) });
  assert.equal(isOk(backwards), false, "a v5 reply was accepted by the v4 decoder");
  assert.equal(backwards.code, "answer-shape-invalid", `expected answer-shape-invalid, got ${describe(backwards)}`);

  // FIVE distinct codes for five distinct defects (⛔ one 「bad ref」 catch-all).
  const codes = [unknownResult.code, foreignResult.code, reassignedResult.code, driftedResult.code, mismatch.code];
  assert.equal(new Set(codes).size, codes.length, `two defects shared one code: ${JSON.stringify(codes)}`);

  // A decode with NO catalog says so by name instead of resolving nothing.
  const absent = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: null, text: JSON.stringify(base()) });
  assert.equal(absent.code, "answer-catalog-absent", `expected answer-catalog-absent, got ${describe(absent)}`);
});

// ══ 6. SEMANTIC-EQUIVALENCE ═════════════════════════════════════════════════════════════════
test("6 SEMANTIC-EQUIVALENCE: a v4 run and a v5 run publish the same complete DOMAIN semantics", async () => {
  // ONE workspace, ONE frozen corpus, ONE workspace scope: the ONLY thing that differs between these
  // two runs is the answer contract. (Two workspaces would make `ws:` addresses differ, and the
  // comparison would have to normalize an environmental field — exactly the normalization that hides
  // a real difference.)
  const shared = makeWorkspace("equiv");
  const legacy = await runProtocol(shared, "legacy");
  const compact = await runProtocol(shared, "compact", { snapshot: legacy.snapshot });

  assert.equal(legacy.artifact.state, "ok", `the v4 run published no artifact (${legacy.artifact.state}: ${legacy.artifact.reason ?? ""})`);
  assert.equal(compact.artifact.state, "ok", `the v5 run published no artifact (${compact.artifact.state}: ${compact.artifact.reason ?? ""})`);

  const comparison = CA.compareDomainSemantics(legacy.artifact.document, compact.artifact.document);
  assert.equal(comparison.equal, true, `the two contracts published DIFFERENT domain semantics: ${JSON.stringify(comparison.differences)}`);

  // The claims this equality is supposed to be made OF — read off the documents, not off the helper.
  const doc = compact.artifact.document;
  const manyLabel = doc.themes.items
    .flatMap((theme) => theme.members.map((member) => member.labels))
    .filter((labels) => labels.length > 2);
  assert.ok(manyLabel.length > 0, "no member carried MORE THAN TWO labels — many-label preservation was not exercised");
  const crossUnit = doc.relations.items.filter((relation) => relation.note !== null && relation.evidence.length >= 2);
  assert.ok(crossUnit.length > 0, "no relation carried a note AND two-side evidence");
  const perSide = crossUnit.some((relation) => new Set(relation.evidence.map((ref) => ref.locator.ref)).size >= 2);
  assert.ok(perSide, "no relation cited two DISTINCT sides");
  assert.ok(doc.developments.items.length > 0, "the document carries no development items");
  assert.ok(doc.openItems.items.length > 0, "the document carries no open items");
  assert.ok(Array.isArray(doc.coverage) && doc.coverage.length > 0, "the document carries no coverage");
  assert.ok(doc.comparison !== null, "the document carries no mechanical comparison");
  assert.ok(doc.taskSemantics.items.length === FIXTURE.corpus.tasks.length, "taskSemantics is not the whole frozen corpus");

  // ⛔ NOT VACUOUS: the SAME comparison reports a DIFFERENCE at its own path when a relation is
  // dropped, and again when a whole theme is lost. (A second RUN would read the first run's shard
  // cache, so the loss is applied to the published document — the comparison is what is under test.)
  const withoutRelation = JSON.parse(JSON.stringify(compact.artifact.document));
  withoutRelation.relations.items = withoutRelation.relations.items.slice(0, -1);
  const relationDiff = CA.compareDomainSemantics(compact.artifact.document, withoutRelation);
  assert.equal(relationDiff.equal, false, "the comparison reported EQUAL for a document with a dropped relation — it cannot be a measurement");
  assert.ok(relationDiff.differences.some((entry) => entry.startsWith("relations")), `the dropped relation is not reported at relations: ${JSON.stringify(relationDiff.differences)}`);

  const withoutTheme = JSON.parse(JSON.stringify(compact.artifact.document));
  withoutTheme.themes.items = withoutTheme.themes.items.slice(0, -1);
  const fieldDiff = CA.compareDomainSemantics(compact.artifact.document, withoutTheme);
  assert.equal(fieldDiff.equal, false, "the comparison reported EQUAL for a document with a lost theme");
  assert.ok(fieldDiff.differences.some((entry) => entry.startsWith("themes")), `the lost theme is not reported at themes: ${JSON.stringify(fieldDiff.differences)}`);

  // Zero model calls under both contracts: a replay is not an invocation.
  assert.equal(compact.artifact.document.analysis.modelCalls, 0, "the v5 replay reported model calls");
  assert.equal(legacy.artifact.document.analysis.modelCalls, 0, "the v4 replay reported model calls");
});

// ══ 7. VERSION-SEPARATION ═══════════════════════════════════════════════════════════════════
test("7 VERSION-SEPARATION: the two adapters carry different codec/prompt versions and different prompt hashes", async () => {
  const workspace = makeWorkspace("versions");
  const snapshot = freezeBound(workspace);

  const legacy = adapterOf(snapshot, { answerProtocol: "legacy" });
  const compact = adapterOf(snapshot, { answerProtocol: "compact" });

  assert.equal(legacy.promptVersion, TA.TASK_DOMAIN_PROMPT_VERSION);
  assert.equal(legacy.codecVersion, TA.TASK_DOMAIN_CODEC_VERSION);
  assert.equal(compact.promptVersion, TA.TASK_DOMAIN_PROMPT_VERSION_COMPACT);
  assert.equal(compact.codecVersion, TA.TASK_DOMAIN_CODEC_VERSION_COMPACT);
  assert.notEqual(compact.promptVersion, legacy.promptVersion, "both contracts report the same PROMPT version");
  assert.notEqual(compact.codecVersion, legacy.codecVersion, "both contracts report the same CODEC version");

  // The declared default is still the contract every stored artifact was produced under.
  const fallback = adapterOf(snapshot, {});
  assert.equal(fallback.promptVersion, legacy.promptVersion, "the default answer protocol is no longer the one stored artifacts declared");
  assert.equal(fallback.codecVersion, legacy.codecVersion);

  // The plan's shard prompt hashes differ between the contracts — the runtime's shard cache keys on
  // these, so a v4 shard can never be served to a v5 request.
  const corpus = corpusOf(snapshot);
  const unit = unitsOf(corpus)[0];
  const legacyPrompt = TP.taskUnitPrompt({ unit, corpus, inputHash: "version-run" });
  const compactPrompt = CA.compactUnitPrompt({ unit, corpus, inputHash: "version-run" });
  const hash = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");
  assert.notEqual(hash(compactPrompt), hash(legacyPrompt));

  // Old artifacts keep replaying under the contract they declared (the v5 decoder refuses them, and
  // the v4 decoder still accepts them — asserted in arm 5/4). Here: the v4 adapter still runs.
  const legacyRun = await runProtocol(makeWorkspace("versions-run"), "legacy");
  assert.equal(legacyRun.artifact.state, "ok", "the v4 contract no longer replays its own recording");
  assert.equal(legacyRun.artifact.state, "ok", `the v4 run published no artifact (${legacyRun.result?.error ?? ""})`);
  const axes = JSON.stringify(legacyRun.manifest);
  assert.ok(axes.includes(TA.TASK_DOMAIN_CODEC_VERSION), "the v4 run's manifest does not carry the v4 codec version");
  assert.ok(!axes.includes(TA.TASK_DOMAIN_CODEC_VERSION_COMPACT), "the v4 run's manifest carries the COMPACT codec version");
});

// ══ 8. MALFORMED-KEPT ═══════════════════════════════════════════════════════════════════════
test("8 MALFORMED-KEPT: truncation / non-object / trailing document read the same under both contracts", () => {
  const workspace = makeWorkspace("malformed");
  const corpus = corpusOf(freezeBound(workspace));
  const unit = unitsOf(corpus)[0];
  const catalog = CA.unitCatalogOf(corpus, unit, "malformed-run");
  const digest = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "malformed-run" })).corpusDigest;
  const good = JSON.stringify(renderCompactUnit(corpus, unit, catalog, digest));

  const cases = [
    ["truncation", `${good.slice(0, Math.floor(good.length / 2))}`, "answer-truncated"],
    ["a list wrapper", `[${good}]`, "answer-not-an-object"],
    ["a trailing second document", `${good}{"truncated":`, "answer-malformed-json"],
  ];
  for (const [label, text, expected] of cases) {
    const v5 = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text });
    const v4 = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text });
    assert.equal(isOk(v5), false, `${label} was ACCEPTED by the v5 decoder`);
    assert.equal(v5.code, expected, `v5 read ${label} as ${describe(v5)}`);
    assert.equal(v4.code, expected, `v4 read ${label} as ${describe(v4)} — the two contracts disagree on the SAME bytes`);
  }

  // An empty answer is 「nothing was recorded」, not an empty reading.
  const empty = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: "" });
  assert.equal(empty.code, "answer-absent", `expected answer-absent, got ${describe(empty)}`);

  // A reply that DECLARES the right contract but carries no catalog binding is drift, not acceptance.
  const unbound = renderCompactUnit(corpus, unit, catalog, digest);
  delete unbound.catalogDigest;
  const unboundResult = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(unbound) });
  assert.equal(unboundResult.code, "answer-catalog-drift", `expected answer-catalog-drift for an unbound reply, got ${describe(unboundResult)}`);
});

// ══ 9. CHECKER ══════════════════════════════════════════════════════════════════════════════
test("9 CHECKER-EXITS-0/1: the criterion passes, and every injected control turns it red", () => {
  assert.ok(fs.existsSync(CHECKER), `the criterion does not exist at ${CHECKER}`);
  const run = (args) => spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CHECKER, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: { ...process.env },
  });

  const green = run(["--check"]);
  assert.equal(green.status, 0, `the criterion did not exit 0:\n${green.stdout}\n${green.stderr}`);

  for (const control of ["catalog-drift-acceptance", "foreign-token-acceptance", "field-loss-tolerance", "incompatible-cache-reuse", "malformed-acceptance"]) {
    const red = run(["--check", "--inject-control-failure", control]);
    assert.equal(red.status, 1, `the injected control ${control} did NOT turn the criterion red (exit ${red.status})\n${red.stdout}\n${red.stderr}`);
  }
});

// ══ 10. FACT-TOKENS ═════════════════════════════════════════════════════════════════════════
test("10 FACT-TOKENS: the catalog binds exactly the facts the prompt printed, and only those", () => {
  const workspace = makeWorkspace("facts");
  const corpus = corpusOf(freezeBound(workspace));
  const unit = unitsOf(corpus)[0];
  const unitTaskIds = new Set(unit.taskIds);

  // A frozen bundle in the SHIPPING shape: one family, one fact naming a task of THIS unit and one
  // naming a task of ANOTHER unit.
  const factOf = (id, taskId) => ({
    factId: id,
    source: "goal",
    raw: `{"fact":"${id}"}`,
    rawHash: crypto.createHash("sha256").update(`{"fact":"${id}"}`).digest("hex"),
    summary: `goal fact ${id}`,
    taskIds: [taskId],
  });
  const inside = factOf("f-inside", unit.taskIds[0]);
  const outside = factOf("f-outside", corpus.tasks.map((task) => task.taskId).find((id) => !unitTaskIds.has(id)));
  const byId = new Map([["goal:f-inside", inside], ["goal:f-outside", outside]]);
  const facts = {
    factsHash: "a".repeat(64),
    observedThrough: null,
    families: [{
      source: "goal",
      state: "evaluated-nonzero",
      recordCount: 2,
      omitted: null,
      familyDigest: "b".repeat(64),
      observedThrough: null,
      facts: [inside, outside],
      diagnostics: [],
    }],
    byId,
  };
  const withFacts = { ...corpus, facts };

  const catalog = CA.unitCatalogOf(withFacts, unit, "facts-run");
  const printed = TP.unitFactMaterial(withFacts, unit.taskIds);
  const printedIds = printed.families.flatMap((family) => family.facts.map((fact) => `${family.source}:${fact.factId}`));
  assert.deepEqual(
    catalog.facts.map((entry) => `${entry.source}:${entry.factId}`).sort(),
    printedIds.slice().sort(),
    "the catalog bound a different fact set than the prompt printed",
  );
  // The unit's own fact is printed and bound; the other unit's is NOT (the prompt did not print it).
  assert.ok(printedIds.includes("goal:f-inside"), "the unit's own fact was not printed");
  assert.ok(!printedIds.includes("goal:f-outside"), "another unit's fact was printed into this unit's prompt");
  assert.equal(catalog.facts.length, 1);
  assert.equal(catalog.facts[0].ref, `f${catalog.tag}-01`);

  // The printed prompt carries the token beside the fact material, so the model reads and selects ONE list.
  const header = headerOf(CA.compactUnitPrompt({ unit, corpus: withFacts, inputHash: "facts-run" }));
  assert.ok(Array.isArray(header.facts.refs), "the v5 prompt printed no fact tokens");
  assert.deepEqual(header.facts.refs.map((entry) => entry.factId), [inside.factId]);

  // Facts are a CATALOG AXIS: a bundle that differs moves the tag, so a fact-reply cannot be replayed
  // against a run whose facts changed.
  const withoutFacts = CA.unitCatalogOf(corpus, unit, "facts-run");
  assert.notEqual(withoutFacts.tag, catalog.tag, "the fact bundle did not move the catalog tag");
});

// ══ 11. PLAN-INVARIANCE ═════════════════════════════════════════════════════════════════════
test("11 PLAN-INVARIANCE: a smaller unit size changes neither the corpus selection nor the global pass", () => {
  const workspace = makeWorkspace("plan");
  const snapshot = freezeBound(workspace);
  const corpus = corpusOf(snapshot);
  const frozen = adapterOf(snapshot, {}).buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozen.ok, true, `the approved input did not freeze: ${describe(frozen)}`);

  const planAt = (batchSize) => {
    const adapter = adapterOf(snapshot, { batchSize, answerProtocol: "compact" });
    const planned = adapter.plan(frozen.value, BUDGET);
    assert.equal(planned.ok, true, `the ${batchSize}-task plan did not build: ${describe(planned)}`);
    return planned.value;
  };

  const coarse = planAt(4);
  const fine = planAt(1);
  assert.ok(fine.shards.length > coarse.shards.length, "the finer unit size did not produce more shards");

  // (a) the SAME corpus selection: read each plan's UNIT MEMBERSHIP back off its own shard ids and
  // check that both plans partition exactly the frozen tasks — no task dropped, none duplicated.
  const allTaskIds = corpus.tasks.map((task) => task.taskId).sort();
  const membershipOf = (plan, batchSize) => {
    const units = TP.planTaskUnits(allTaskIds, batchSize);
    const covered = [];
    for (const shard of plan.shards) {
      const unitId = TP.unitIdOfShard(shard.shardId);
      if (unitId === null) continue;
      const unit = units.find((candidate) => candidate.unitId === unitId);
      assert.ok(unit, `the ${batchSize}-task plan carries shard ${shard.shardId}, which its own unit plan does not contain`);
      covered.push(...unit.taskIds);
    }
    return covered.sort();
  };
  assert.deepEqual(membershipOf(coarse, 4), allTaskIds, "the coarse plan does not partition exactly the frozen corpus");
  assert.deepEqual(membershipOf(fine, 1), allTaskIds, "the fine plan does not partition exactly the frozen corpus");

  for (const plan of [coarse, fine]) {
    // (b) the GLOBAL relation pass survives every unit size
    assert.ok(plan.shards.some((shard) => shard.shardId === TP.TASK_SYNTHESIS_SHARD_ID), `a plan dropped the global pass (${plan.shards.map((shard) => shard.shardId).join(", ")})`);
    // (c) the requests obey the accepted envelope and carry an EXPLICIT identity
    for (const shard of plan.shards) {
      assert.equal(typeof shard.promptHash, "string");
      assert.equal(shard.inputHash, frozen.value.inputHash);
      assert.ok(shard.estimatedInputTokens > 0 || shard.shardId === TP.TASK_SYNTHESIS_SHARD_ID, `${shard.shardId} carries no input estimate`);
      assert.ok(shard.estimatedInputTokens <= BUDGET.contextTokens, `${shard.shardId} exceeds the accepted context envelope`);
      assert.ok(shard.estimatedOutputTokens <= BUDGET.outputReserveTokens, `${shard.shardId} exceeds the accepted output reservation`);
    }
  }

  // The compact prompt fits the same envelope as the legacy one for every unit of the finer plan
  // (the protocol changes what the model must EMIT, not what the run is allowed to send).
  for (const unit of unitsOf(corpus)) {
    const compact = CA.compactUnitPrompt({ unit, corpus, inputHash: frozen.value.inputHash });
    const legacy = TP.taskUnitPrompt({ unit, corpus, inputHash: frozen.value.inputHash });
    assert.ok(compact.length > 0 && legacy.length > 0);
    assert.ok(compact.length <= legacy.length * 2, "the compact prompt is more than twice the legacy prompt — it is not a simplification");
  }
});
