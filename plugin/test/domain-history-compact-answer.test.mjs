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
//  10..15                     fact tokens, plan invariance, fact citations (positive + adverse),
//                             fact-bearing synthesis, and the paid reply's offline REPLAY.
//  16 MULTI-LABEL-BASIS       a cluster no single label covers decodes under the DECLARED idiom
//                             (`{"kind":"none","value":null}`), while each wrong spelling names
//                             itself — the paid pilot's invented hyphen-join among them. ⛔ The rule is
//                             pinned in the PROMPT's own bytes as well as in the decoder.
//  17 IDENTITY-MOVE           the ask moved (v6 → v7) and the reading moved (compact/v2 → compact/v3),
//                             so a v6 reply is not a shard-cache hit and an older preflight fails the
//                             pilot's identity comparison.
//  18 DUPLICATE-HEADING-ADDRESSABLE  a heading repeated THREE times in one body is addressable per
//                             OCCURRENCE: each printed token re-derives to ITS OWN span/hash through
//                             both contracts; drifting one occurrence refuses exactly that token while
//                             its siblings still resolve; a hash no occurrence carries, a heading the
//                             corpus lacks and a hash-less citation keep three DIFFERENT names.
//  19 ROUND7-REPLAY           Q8 round 7's retained refusal (`answer-ref-reassigned` on the SECOND
//                             `## Needs-Human` occurrence of the real frozen corpus) now decodes from
//                             its UNCHANGED bytes to that second span, with the prompt/catalog
//                             identity and the recorded refusal untouched. ⛔ A replay, not a paid pass.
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
const F = await import(mod("packages/quay/src/semantic/domain-history/facts.ts"));
const TSE = await import(mod("packages/quay/src/domain/task-status-events.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const RC = await import(mod("packages/quay/src/semantic/domain-history/reference-catalog.ts"));
const A = await import(mod("packages/quay/src/semantic/domain-history/analyzer.ts"));
const Q = await import(mod("packages/quay/src/semantic/domain-history/query.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));
const RRS = await import(mod("packages/quay/src/report/report-run-store.ts"));
const LP = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const RM = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const RS = await import(mod("packages/quay/src/report/run-store/model-shards.ts"));
const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } = await import(
  mod("packages/quay/src/semantic/section-contract.ts")
);
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const DOMAIN_KIND = "domain-history";
const FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
const BUDGET = { contextTokens: 120_000, outputReserveTokens: 16_000, callOverheadTokens: 900, unitOverheadTokens: 0 };

// ── the isolated workspace + the approved artifact ────────────────────────────────────────────

/** Write the fixture's REAL carriers into this workspace. ⛔ Nothing here is a hand-built fact
 *  bundle: `collectDomainFacts` reads these files with the shipping collectors, so every fact id,
 *  its `rawHash` and its OWN declared task association are produced by production code. The fixture
 *  only says what the CARRIERS contain (goals, gate events, a lifecycle transition, raw
 *  worker-outcome rows, and commits in a real git repository). */
function writeFactCarriers(root) {
  const carriers = FIXTURE.facts;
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
  for (const transition of carriers.lifecycle) {
    const appended = TSE.appendTaskStatusEvent(root, {
      taskId: transition.taskId,
      from: transition.from,
      to: transition.to,
      kind: transition.kind,
      actor: { kind: "probe", id: "compact-witness" },
      at: transition.at,
      recordedAt: transition.at,
    });
    assert.equal(appended.ok, true, `the lifecycle carrier refused ${JSON.stringify(transition)}: ${JSON.stringify(appended)}`);
  }
  fs.writeFileSync(
    path.join(root, ".quay", "worker-outcome.jsonl"),
    carriers.attempts.map((row) => JSON.stringify(row)).join("\n") + "\n",
    "utf8",
  );
  // ── a REAL git repository: the commit facts come from `git log`, and the message links are the
  //    collector's own match bases (an explicit `tasks/<id>.md` path, never a hand-written taskIds).
  const git = (...args) => {
    const run = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(run.status, 0, `git ${args.join(" ")} failed: ${run.stderr}`);
    return run.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "compact@example.invalid");
  git("config", "user.name", "compact-witness");
  git("config", "commit.gpgsign", "false");
  for (const commit of carriers.commits) {
    fs.writeFileSync(path.join(root, commit.file), commit.content, "utf8");
    git("add", "--", commit.file);
    const env = { ...process.env, GIT_AUTHOR_DATE: commit.at, GIT_COMMITTER_DATE: commit.at };
    const run = spawnSync("git", ["-C", root, "commit", "-q", "-m", commit.message], { encoding: "utf8", env });
    assert.equal(run.status, 0, `git commit failed: ${run.stderr}`);
  }
}

/** Collect this workspace's facts with the SHIPPING collector over the SELECTED fixture tasks. */
function collectFacts(root, tasks) {
  return F.collectDomainFacts({
    root,
    scope: workspaceScopeFor(root),
    selectedTaskIds: tasks.map((task) => task.id),
    taskGoalLinks: tasks.filter((task) => task.goalAc).map((task) => ({ taskId: task.id, acId: task.goalAc })),
    observedThrough: FIXTURE.facts.observedThrough,
    now: () => new Date(FIXTURE.recordedAt),
    pageSize: 2,
    readers: {},
  });
}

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
  writeFactCarriers(root);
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
  const facts = collectFacts(workspace.root, workspace.tasks);
  assert.equal(F.verifyDomainFacts(facts).state, "ok", `the collected fact bundle does not re-derive: ${JSON.stringify(F.verifyDomainFacts(facts).issues?.slice(0, 3))}`);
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

/** A workspace carrying ONLY the given task rows (the multi-label witness): ⛔ no fact carriers, so
 *  the arm under test is the BASIS reading and nothing else. The frozen snapshot is built from the
 *  rows themselves, so nothing is written to `tasks/`. */
function witnessWorkspace(tag, rows) {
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
  const tasks = rows.map((task) => ({
    id: task.id,
    title: task.title,
    status: task.status,
    labels: task.labels,
    depends_on: task.dependsOn,
    goal_ac: task.goalAc,
    body: task.body,
  }));
  return { root, tasks, tag };
}

/** Freeze a witness workspace with NO fact bundle (see {@link witnessWorkspace}). */
function freezePlain(workspace) {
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
  assert.equal(frozen.ok, true, `the witness snapshot freeze refused: ${JSON.stringify(frozen).slice(0, 600)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: workspace.root, now: () => new Date(FIXTURE.recordedAt) });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the witness plan did not bind: ${JSON.stringify(bound).slice(0, 600)}`);
  return bound.snapshot;
}

const sha256Of = (text) => crypto.createHash("sha256").update(text, "utf8").digest("hex");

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
      // ONE SIDE, ONE KIND: the freeze is cited by a frozen span, the assembly by a frozen fact that
      // declares it. A relation's evidence is a set of CITATIONS, not a count of section refs.
      evidence: [["compact-beta", "Proposal"], { source: "goal", factId: "AC-1104" }],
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
    // ⛔ BOTH evidence kinds in ONE reading: a frozen SECTION and a frozen FACT that DECLARES this
    // task. A protocol that can only carry one of them drops half the material the prompt printed.
    const fact = factFor(corpus, taskId);
    return {
      taskId,
      themeKeys: [index % 2 === 0 ? "thm-compact-core" : "thm-compact-edge"],
      claimedStatus: task.status,
      development: {
        expectation: `what ${taskId} is expected to do`,
        interpretation: `what the frozen material shows about ${taskId}`,
        currentBoundary: `where the record of ${taskId} stops`,
        evidence: [[taskId, heading], { source: fact.source, factId: fact.factId }],
      },
      openItems: index === 0
        ? [{
            kind: "documentation-gap",
            question: `which consumer reads ${taskId} first?`,
            reason: "the documentation is a todo",
            category: "docs",
            status: "open",
            evidence: [[taskId, heading], { source: fact.source, factId: fact.factId }],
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

function refOf(corpus, entry) {
  if (Array.isArray(entry)) {
    const section = sectionOf(corpus, entry[0], entry[1]);
    return { taskId: entry[0], section: entry[1], excerptHash: section.excerptHash };
  }
  // A FACT citation: identity is (source, factId), and the hash comes from the FROZEN FACT — never
  // from the test's own idea of what the bytes are.
  const fact = factOf(corpus, entry.source, entry.factId);
  return { source: entry.source, factId: entry.factId, rawHash: fact.rawHash };
}

function tokenOf(catalog, entry) {
  if (Array.isArray(entry)) {
    const found = catalog.sections.find((candidate) => candidate.taskId === entry[0] && candidate.heading === entry[1]);
    assert.ok(found, `the catalog binds no section ${entry[0]}/${JSON.stringify(entry[1])}`);
    return found.ref;
  }
  const found = catalog.facts.find((candidate) => candidate.source === entry.source && candidate.factId === entry.factId);
  assert.ok(found, `the catalog binds no fact ${entry.source}:${entry.factId}`);
  return found.ref;
}

// ── the frozen facts of a corpus (all read from the COLLECTOR's own bundle) ──────────────────

function factOf(corpus, source, factId) {
  assert.ok(corpus.facts !== null, "the corpus carries no fact bundle");
  const fact = corpus.facts.byId.get(`${source}:${factId}`);
  assert.ok(fact, `the corpus carries no fact ${source}:${factId}`);
  return fact;
}

function factsOf(corpus) {
  assert.ok(corpus.facts !== null, "the corpus carries no fact bundle");
  return corpus.facts.families.flatMap((family) => family.facts);
}

/** A fact whose OWN declared association names `taskId` — the only thing that may support a
 *  statement about that task. Sorted so the choice is deterministic across runs. */
function factFor(corpus, taskId) {
  const candidates = factsOf(corpus)
    .filter((fact) => fact.taskIds.includes(taskId))
    .sort((left, right) => `${left.source}:${left.factId}` < `${right.source}:${right.factId}` ? -1 : 1);
  assert.ok(candidates.length > 0, `no collected fact declares ${taskId} (the fixture carriers must produce one)`);
  return candidates[0];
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
  const paid = FIXTURE.paidReplay;
  const paidReadable = (file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  const paidPresent = paidReadable(paid.snapshotFile) && paidReadable(paid.replyFile);
  // The second campaign's synthesis reply is a SEPARATE replay and a separate not-evaluated reading.
  const basis = FIXTURE.paidBasisReplay;
  const basisPresent = [basis.snapshotFile, basis.replyFile, basis.mapReplyFile].every(paidReadable);
  // The round-7 replay needs the frozen quay-cohort snapshot AND the retained refusal's raw bytes.
  const round7 = FIXTURE.round7Refusal;
  const real = FIXTURE.realDuplicateHeading;
  const round7Present = [real.snapshotFile, round7.replyFile].every(paidReadable);
  const expectedUnmeasured = [
    ...(paidPresent ? [] : ["PAID-REPLAY"]),
    ...(basisPresent ? [] : ["PAID-BASIS-REPLAY"]),
    ...(round7Present ? [] : ["ROUND7-REPLAY"]),
  ].sort();
  if (paidPresent && basisPresent && round7Present) {
    assert.equal(green.status, 0, `the criterion did not exit 0:\n${green.stdout}\n${green.stderr}`);
  } else {
    // ⛔ NOT-EVALUATED is its own outcome (硬规则 3b): the paid originals are not on this host, so the
    // replay arm says so instead of rendering 「replayed」 — and every OTHER arm must still be green.
    assert.equal(green.status, 3, `with the paid originals absent the criterion must report NOT-EVALUATED, not a silent pass:\n${green.stdout}\n${green.stderr}`);
    const report = JSON.parse(run(["--check", "--json"]).stdout);
    const notEvaluated = report.arms.filter((arm) => arm.state === "not-evaluated").map((arm) => arm.arm).sort();
    assert.deepEqual(notEvaluated, expectedUnmeasured, `an arm other than the absent paid replays was not-evaluated: ${JSON.stringify(notEvaluated)}`);
    assert.equal(report.failed, 0, `the criterion failed an arm while reporting the paid replay as absent: ${JSON.stringify(report.arms.filter((arm) => arm.state === "fail"))}`);
  }

  for (const control of [
    "catalog-drift-acceptance",
    "foreign-token-acceptance",
    "field-loss-tolerance",
    "incompatible-cache-reuse",
    "malformed-acceptance",
    // the fact-citation repair's four adverse controls
    "section-only-regression",
    "wrong-kind-as-unknown",
    "wrong-task-fact-binding",
    "frozen-hash-tampering",
    // the multi-label basis repair's four adverse controls (task
    // gap-domain-history-compact-theme-basis-idiom): each swallows ONE of the four label-basis
    // readings and must turn MULTI-LABEL-BASIS red by name.
    "multi-label-compound-acceptance",
    "multi-label-unshared-acceptance",
    "multi-label-partial-acceptance",
    "multi-label-unreadable-acceptance",
    // the duplicate-heading repair's control: the FIRST-MATCH-BY-HEADING resolver this task replaces
    // must turn DUPLICATE-HEADING red.
    "first-match-by-heading",
  ]) {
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

// ══ 12. FACT-CITATIONS-UNIT ═════════════════════════════════════════════════════════════════
// THE DEFECT (task gap-domain-history-compact-fact-citations): the prompt published frozen `f…` fact
// tokens as citable, the paid pilot's reply selected one (`f497486-19`), and the decoder refused it as
// `answer-unknown-ref` — 「an evidence token (`s…`) is required here」 — about an id its OWN catalog had
// bound and its OWN prompt had printed. These arms make the fact-bearing path a measurement.
test("12 FACT-CITATIONS-UNIT: a printed `f…` token resolves to the FROZEN fact, and the public evidence read re-derives it", async () => {
  const workspace = makeWorkspace("fact-unit");
  const run = await runProtocol(workspace, "compact");
  assert.equal(run.artifact.state, "ok", `the compact run published no artifact (${run.artifact.state}: ${run.artifact.reason ?? ""})`);
  const corpus = run.corpus;
  assert.ok(corpus.facts !== null, "the frozen corpus carries no fact bundle — this arm would measure nothing");
  const unit = run.units[0];
  const catalog = CA.unitCatalogOf(corpus, unit, run.inputHash);

  // (a) the SHIPPED prompt prints the token this arm exercises (⛔ not a token the test invented).
  const taskId = unit.taskIds[0];
  const fact = factFor(corpus, taskId);
  const token = tokenOf(catalog, { source: fact.source, factId: fact.factId });
  const printedTokens = headerOf(run.prompts.units[0]).facts.refs.map((entry) => `${entry.source}:${entry.factId}`);
  assert.ok(printedTokens.includes(`${fact.source}:${fact.factId}`), `the unit prompt did not print ${fact.source}:${fact.factId} (printed ${JSON.stringify(printedTokens)})`);
  assert.ok(run.prompts.units[0].includes(token), `the shipped prompt bytes do not carry ${token}`);

  // (b) both contracts read ONE citation the same way: the compact token and the v4 fact object
  //     decode to BYTE-IDENTICAL payloads (⛔ one resolver, one builder).
  const compactPrompt = headerOf(run.prompts.units[0]);
  const compactPayload = renderCompactUnit(corpus, unit, catalog, compactPrompt.corpusDigest);
  const legacyPayload = renderLegacyUnit(corpus, unit, compactPrompt.corpusDigest);
  const compactDecoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(compactPayload) });
  const legacyDecoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(legacyPayload) });
  assert.equal(isOk(compactDecoded), true, `the fact-bearing compact reply did not decode: ${describe(compactDecoded)}`);
  assert.equal(isOk(legacyDecoded), true, `the fact-bearing v4 reply did not decode: ${describe(legacyDecoded)}`);
  assert.deepEqual(compactDecoded.value, legacyDecoded.value, "the two contracts decoded ONE fact citation into two different payloads");

  // (c) the citation names the FROZEN FACT's own identity, bytes and scope — never a task section.
  const cited = compactDecoded.value.tasks.find((entry) => entry.taskId === taskId).development.evidence
    .find((entry) => entry.locator.source !== "task");
  assert.ok(cited, `the decoded development cites no fact for ${taskId}`);
  assert.equal(cited.locator.source, fact.source);
  assert.equal(cited.locator.ref, fact.factId);
  assert.equal(cited.locator.selector, null);
  assert.equal(cited.locator.workspaceScope, corpus.scope);
  assert.equal(cited.spans.length, 1);
  assert.equal(cited.spans[0].start, 0);
  assert.equal(cited.spans[0].end, fact.raw.length);
  assert.equal(cited.spans[0].rawHash, fact.rawHash);
  assert.equal(cited.spans[0].excerpt, fact.raw);
  assert.equal(crypto.createHash("sha256").update(cited.spans[0].excerpt, "utf8").digest("hex"), cited.spans[0].rawHash, "the cited bytes do not hash to the claimed rawHash");
  // The SAME builder the mechanical fact items use (one fact ⇒ one citation address).
  assert.equal(cited.evidenceId, `ev:${fact.source}:${fact.factId}`);

  // (d) the PUBLISHED report carries it, the contract's own validator accepts it, and the public
  //     evidence read re-derives the ORIGINAL frozen bytes through the fact bundle.
  const document = run.artifact.document;
  const development = document.developments.items.find((item) => item.subject.localId === taskId);
  assert.ok(development, `the published document carries no development for ${taskId}`);
  const published = development.evidence.find((ref) => ref.locator.source !== "task");
  assert.ok(published, "the published development carries no fact evidence");
  assert.deepEqual(published, cited, "the published citation is not the decoded citation");
  const read = Q.readDomainEvidence({ report: document, evidenceId: published.evidenceId, frozen: Q.frozenEvidenceSourceOf(run.snapshot) });
  assert.equal(read.state, "verified", `the public evidence read did not verify a fact citation: ${JSON.stringify(read).slice(0, 600)}`);
  assert.equal(read.locator.ref, fact.factId);
  assert.equal(read.frozen.kind, "fact");
  assert.equal(read.spans[0].raw, fact.raw, "the public evidence read did not return the frozen fact's OWN bytes");
  assert.equal(read.spans[0].verified, true);

  // and the TASK-ONLY shape is untouched: a corpus frozen without facts still decodes section-only
  // replies, and a fact citation against it says 「no facts were collected」 by name.
  const taskOnly = { ...corpus, facts: null };
  const taskOnlyDecoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus: taskOnly, catalog, text: JSON.stringify(compactPayload) });
  assert.equal(isOk(taskOnlyDecoded), false, "a fact citation was accepted against a corpus that carries NO facts");
  assert.equal(taskOnlyDecoded.code, "answer-unknown-fact", `expected answer-unknown-fact, got ${describe(taskOnlyDecoded)}`);
});

// ══ 13. FACT-CITATION-ADVERSE ═══════════════════════════════════════════════════════════════
test("13 FACT-CITATION-ADVERSE: wrong-task / foreign / unprinted / corrupt / reassigned facts and wrong-kind tokens each name themselves", () => {
  const workspace = makeWorkspace("fact-adverse");
  const corpus = corpusOf(freezeBound(workspace));
  const units = unitsOf(corpus);
  const unit = units[0];
  const catalog = CA.unitCatalogOf(corpus, unit, "adverse-run");
  const digest = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash: "adverse-run" })).corpusDigest;
  const base = () => renderCompactUnit(corpus, unit, catalog, digest);
  const decode = (payload, cat = catalog) => CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: cat, text: JSON.stringify(payload) });
  const alphaTask = unit.taskIds[0];

  // (a) WRONG-TASK BINDING: a fact whose own declared association names the unit's OTHER task, cited
  //     for this one. ⛔ Its token IS in this unit's catalog (the prompt printed it) — being printed
  //     is not an association, and that is exactly the rule being measured.
  const otherTask = unit.taskIds[1];
  const otherTaskFact = factsOf(corpus)
    .filter((fact) => fact.taskIds.includes(otherTask) && !fact.taskIds.includes(alphaTask))
    .sort((left, right) => (`${left.source}:${left.factId}` < `${right.source}:${right.factId}` ? -1 : 1))[0];
  assert.ok(otherTaskFact, `the fixture collected no fact declaring ${otherTask} alone`);
  const wrongTask = base();
  wrongTask.tasks[0].development.evidence = [tokenOf(catalog, { source: otherTaskFact.source, factId: otherTaskFact.factId })];
  const wrongTaskResult = decode(wrongTask);
  assert.equal(wrongTaskResult.code, "answer-fact-unbound-task", `expected answer-fact-unbound-task, got ${describe(wrongTaskResult)}`);
  assert.ok(wrongTaskResult.reason.includes(alphaTask), "the refusal does not name the task the fact fails to support");

  // (b) UNPRINTED / UNBOUND FACT: a fact id this corpus never collected, with this catalog's tag.
  const unprinted = base();
  unprinted.tasks[0].development.evidence = [`f${catalog.tag}-97`];
  const unprintedResult = decode(unprinted);
  assert.equal(unprintedResult.code, "answer-unknown-ref", `expected answer-unknown-ref for an unprinted ordinal, got ${describe(unprintedResult)}`);

  // (c) FOREIGN: a fact token from ANOTHER shard's catalog.
  const otherCatalog = CA.unitCatalogOf(corpus, units[1], "adverse-run");
  const foreignFact = otherCatalog.facts[0];
  assert.ok(foreignFact, "the second unit's catalog bound no fact");
  const foreign = base();
  foreign.tasks[0].development.evidence = [foreignFact.ref];
  const foreignResult = decode(foreign);
  assert.equal(foreignResult.code, "answer-foreign-ref", `expected answer-foreign-ref, got ${describe(foreignResult)}`);

  // (d) CORRUPT: the frozen fact's bytes were altered after it was collected — the citation's hash no
  //     longer re-derives from what the corpus holds (`answer-fact-hash-mismatch`).
  const corrupted = { ...corpus, facts: { ...corpus.facts, byId: new Map(corpus.facts.byId) } };
  const target = factFor(corpus, alphaTask);
  corrupted.facts.byId.set(`${target.source}:${target.factId}`, { ...target, raw: `${target.raw} ` });
  const corruptedReply = base();
  corruptedReply.tasks[0].development.evidence = [tokenOf(catalog, { source: target.source, factId: target.factId })];
  const corruptedResult = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus: corrupted, catalog, text: JSON.stringify(corruptedReply) });
  assert.equal(corruptedResult.code, "answer-fact-hash-mismatch", `expected answer-fact-hash-mismatch, got ${describe(corruptedResult)}`);
  // …and a v4 reply carrying a WRONG hash for the same fact is refused the same way.
  const wrongHash = renderLegacyUnit(corpus, unit, digest);
  wrongHash.tasks[0].development.evidence = [{ source: target.source, factId: target.factId, rawHash: "f".repeat(64) }];
  const wrongHashResult = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(wrongHash) });
  assert.equal(wrongHashResult.code, "answer-fact-hash-mismatch", `expected answer-fact-hash-mismatch, got ${describe(wrongHashResult)}`);

  // (e) REASSIGNED: the catalog's fact mapping was modified after the prompt printed it.
  const reassignedTarget = catalog.facts.find((entry) => entry.factId === target.factId && entry.source === target.source);
  const mutated = { ...catalog, facts: catalog.facts.map((entry) => (entry.ref === reassignedTarget.ref ? { ...entry, rawHash: "0".repeat(64) } : entry)) };
  const reassignedReply = base();
  reassignedReply.tasks[0].development.evidence = [reassignedTarget.ref];
  const reassignedResult = decode(reassignedReply, mutated);
  assert.equal(reassignedResult.code, "answer-ref-reassigned", `expected answer-ref-reassigned, got ${describe(reassignedResult)}`);

  // (f) CROSS-SCOPE: a fact cited from another workspace.
  const crossScope = renderLegacyUnit(corpus, unit, digest);
  crossScope.tasks[0].development.evidence = [{ source: target.source, factId: target.factId, rawHash: target.rawHash, workspaceScope: "ws://another" }];
  const crossScopeResult = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(crossScope) });
  assert.equal(crossScopeResult.code, "answer-cross-scope-ref", `expected answer-cross-scope-ref, got ${describe(crossScopeResult)}`);

  // (g) KNOWN-WRONG-KIND vs UNKNOWN — the paid defect's own reading. A `t…` token (this catalog's own,
  //     printed) in an evidence slot is a KIND MISMATCH; an ordinal that was never bound is UNKNOWN.
  //     ⛔ The two must not collapse, and the mismatch must not be reported as 「unknown」.
  const taskInEvidence = base();
  taskInEvidence.tasks[0].development.evidence = [taskToken(catalog, alphaTask)];
  const kindMismatch = decode(taskInEvidence);
  assert.equal(kindMismatch.code, "answer-ref-kind-mismatch", `expected answer-ref-kind-mismatch, got ${describe(kindMismatch)}`);
  const factAsEndpoint = base();
  factAsEndpoint.relations = [{
    kind: "precedes",
    direction: "forward",
    from: tokenOf(catalog, { source: target.source, factId: target.factId }),
    to: taskToken(catalog, unit.taskIds[1]),
    labels: [],
    note: "a fact is not an endpoint",
    evidence: [tokenOf(catalog, { source: target.source, factId: target.factId })],
  }];
  const factEndpointResult = decode(factAsEndpoint);
  assert.equal(factEndpointResult.code, "answer-ref-kind-mismatch", `expected answer-ref-kind-mismatch for a fact endpoint, got ${describe(factEndpointResult)}`);
  const invented = base();
  invented.tasks[0].development.evidence = [`s${catalog.tag}-97`];
  const inventedResult = decode(invented);
  assert.equal(inventedResult.code, "answer-unknown-ref", `expected answer-unknown-ref, got ${describe(inventedResult)}`);
  assert.notEqual(kindMismatch.code, inventedResult.code, "a KNOWN wrong-kind token and an UNBOUND id collapsed into one reading");

  // (h) a reference that carries BOTH citations is refused rather than resolved by picking a side.
  const mixed = renderLegacyUnit(corpus, unit, digest);
  mixed.tasks[0].development.evidence = [{
    taskId: alphaTask,
    section: sectionOf(corpus, alphaTask, "Proposal") && "Proposal",
    excerptHash: sectionOf(corpus, alphaTask, "Proposal").excerptHash,
    source: target.source,
    factId: target.factId,
    rawHash: target.rawHash,
  }];
  const mixedResult = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(mixed) });
  assert.equal(mixedResult.code, "answer-shape-invalid", `expected answer-shape-invalid for a two-kind reference, got ${describe(mixedResult)}`);

  // SIX distinct codes for six distinct defects.
  const codes = [wrongTaskResult.code, unprintedResult.code, foreignResult.code, corruptedResult.code, reassignedResult.code, crossScopeResult.code, kindMismatch.code];
  assert.equal(new Set(codes).size, codes.length, `two fact defects shared one code: ${JSON.stringify(codes)}`);
});

// ══ 14. FACT-SYNTHESIS + RELATION SIDES ═════════════════════════════════════════════════════
test("14 FACT-SYNTHESIS: the global pass cites facts, and a relation's two sides cannot be satisfied by one citation", () => {
  const workspace = makeWorkspace("fact-synth");
  const snapshot = freezeBound(workspace);
  const corpus = corpusOf(snapshot);
  const units = unitsOf(corpus);
  const synthCatalog = CA.synthesisCatalogOf(corpus, "synth-run");
  const synthPrompt = CA.compactSynthesisPrompt({ corpus, inputHash: "synth-run", units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })) });
  const digest = headerOf(synthPrompt).corpusDigest;
  // the synthesis prompt prints the fact material AND its tokens
  const printed = headerOf(synthPrompt).facts.families.flatMap((family) => family.facts.map((fact) => `${family.source}:${fact.factId}`));
  assert.ok(printed.length > 0, "the synthesis prompt printed no fact material");

  // The ONE fact that declares several tasks (a commit whose message names two task files): it is
  // what makes 「one citation covering both sides」 a real case rather than a constructed one.
  const multi = factsOf(corpus).filter((fact) => fact.taskIds.length >= 2).sort((left, right) => (left.taskIds.length > right.taskIds.length ? -1 : 1))[0];
  assert.ok(multi, "the fixture collected no multi-task fact");
  const [first, second] = multi.taskIds;
  const multiToken = tokenOf(synthCatalog, { source: multi.source, factId: multi.factId });
  assert.ok(synthPrompt.includes(multiToken), `the synthesis prompt did not print ${multiToken}`);

  const payload = renderCompactSynthesis(corpus, synthCatalog, digest, units);
  // ── the fact-bearing positive control: one theme cites a section, one relation cites a fact
  payload.themes[0].evidence = [tokenOf(synthCatalog, [first, "Proposal"]), multiToken];
  const accepted = CA.decodeCompactSynthesisAnswer({ shardId: TP.TASK_SYNTHESIS_SHARD_ID, corpus, catalog: synthCatalog, units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })), text: JSON.stringify(payload) });
  assert.equal(isOk(accepted), true, `the fact-bearing synthesis reply did not decode: ${describe(accepted)}`);
  const citedFacts = accepted.value.themes[0].evidence.filter((ref) => ref.locator.source !== "task");
  assert.equal(citedFacts.length, 1);
  assert.equal(citedFacts[0].locator.ref, multi.factId);
  assert.equal(citedFacts[0].spans[0].rawHash, multi.rawHash);

  // ── ONE multi-task fact alone is ONE citation: it covers both declared tasks but cannot BE two
  //    sides of a spanning relation (the floor is distinct CITATIONS, not distinct tasks-in-a-fact).
  const oneFact = JSON.parse(JSON.stringify(payload));
  oneFact.relations = [{
    kind: "complements",
    direction: "bidirectional",
    from: taskToken(synthCatalog, first),
    to: taskToken(synthCatalog, second),
    labels: [],
    note: "both tasks are named by one commit",
    evidence: [multiToken],
  }];
  const oneFactResult = CA.decodeCompactSynthesisAnswer({ shardId: TP.TASK_SYNTHESIS_SHARD_ID, corpus, catalog: synthCatalog, units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })), text: JSON.stringify(oneFact) });
  assert.equal(isOk(oneFactResult), false, "a relation was joined by ONE citation of a multi-task fact");
  assert.equal(oneFactResult.code, "answer-multi-evidence-missing", `expected answer-multi-evidence-missing, got ${describe(oneFactResult)}`);

  // ── …and a second DISTINCT citation makes it a real two-sided relation.
  const twoSides = JSON.parse(JSON.stringify(payload));
  twoSides.relations = [{
    kind: "complements",
    direction: "bidirectional",
    from: taskToken(synthCatalog, first),
    to: taskToken(synthCatalog, second),
    labels: [],
    note: "the commit names both tasks, and the second side is cited again from its own span",
    evidence: [multiToken, tokenOf(synthCatalog, [second, "Proposal"])],
  }];
  const twoSidesResult = CA.decodeCompactSynthesisAnswer({ shardId: TP.TASK_SYNTHESIS_SHARD_ID, corpus, catalog: synthCatalog, units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })), text: JSON.stringify(twoSides) });
  assert.equal(isOk(twoSidesResult), true, `a relation with two distinct citations did not decode: ${describe(twoSidesResult)}`);

  // ── a relation whose SECOND citation does not name the requested side is refused by name — and ⛔
  //    not for its count: there ARE two distinct citations, but only one side is covered.
  const unrelatedTask = corpus.tasks.map((task) => task.taskId).find((taskId) => !multi.taskIds.includes(taskId));
  assert.ok(unrelatedTask, "the fixture has no task outside the multi-task fact");
  const unrelatedFact = factFor(corpus, unrelatedTask);
  const wrongSide = JSON.parse(JSON.stringify(payload));
  wrongSide.relations = [{
    kind: "complements",
    direction: "bidirectional",
    from: taskToken(synthCatalog, first),
    to: taskToken(synthCatalog, second),
    labels: [],
    note: "the first side is cited twice and the second side is not cited at all",
    evidence: [tokenOf(synthCatalog, [first, "Proposal"]), tokenOf(synthCatalog, { source: unrelatedFact.source, factId: unrelatedFact.factId })],
  }];
  const wrongSideResult = CA.decodeCompactSynthesisAnswer({ shardId: TP.TASK_SYNTHESIS_SHARD_ID, corpus, catalog: synthCatalog, units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })), text: JSON.stringify(wrongSide) });
  assert.equal(isOk(wrongSideResult), false, "a relation missing one side's citation was accepted");
  assert.equal(wrongSideResult.code, "answer-multi-evidence-missing", `expected answer-multi-evidence-missing, got ${describe(wrongSideResult)}`);
});

// ══ 15. PAID-REPLAY ═════════════════════════════════════════════════════════════════════════
// The UNCHANGED paid pilot reply. ⛔ Not regenerated, not edited, no model call: an offline REPLAY of
// the original bytes against the repaired decoder — and ⛔ not a pilot pass either way.
test("15 PAID-REPLAY: the unchanged paid reply now decodes, and the recorded original refusal stays recorded", () => {
  const paid = FIXTURE.paidReplay;
  assert.equal(paid.rawTextSha256, "e53c3e91c112d8713f291a2a1bc354d174850e73d8a2d328f7d8308825a1e947", "the fixture no longer records the paid reply's own hash");
  assert.equal(paid.originalRefusal.code, "answer-unknown-ref", "the fixture no longer records the ORIGINAL refusal");
  assert.equal(paid.citedToken, "f497486-19");
  // The refusal this task repairs said a KNOWN fact token was an unknown evidence token. That exact
  // sentence must remain recorded (the paid run is history, ⛔ not a defect to edit away).
  assert.match(paid.originalRefusal.reason, /binds a fact, but an evidence token \(`s…`\) is required here/);

  const readable = (file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  if (!readable(paid.snapshotFile) || !readable(paid.replyFile)) {
    // NOT-EVALUATED (硬规则 3b): the paid originals are not on this host, so the replay did not run.
    // ⛔ It is NOT reported as 「replayed successfully」 and it is NOT a failure of the repair.
    assert.equal(paid.required, false, "the fixture says the paid replay is required, but its files are absent");
    return;
  }
  const record = JSON.parse(fs.readFileSync(paid.replyFile, "utf8"));
  const rawText = record.rawText;
  assert.equal(crypto.createHash("sha256").update(rawText, "utf8").digest("hex"), paid.rawTextSha256, "the paid reply's bytes MOVED — the original was altered");
  assert.equal(record.rawHash, paid.rawTextSha256);
  assert.equal(record.runId, paid.runId);
  assert.deepEqual(record.refusal, { code: paid.originalRefusal.code, subject: paid.originalRefusal.subject, reason: paid.originalRefusal.reason }, "the recorded refusal was altered");

  const snapshot = JSON.parse(fs.readFileSync(paid.snapshotFile, "utf8"));
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const unit = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId)).find((candidate) => candidate.shardId === paid.unitShardId);
  assert.ok(unit, "the paid reply's unit could not be re-derived from the paid snapshot");
  const catalog = CA.unitCatalogOf(corpus, unit, paid.inputHash);
  assert.equal(catalog.digest, paid.catalogDigest, "the catalog digest moved — the replay is not against the catalog the reply answered");
  const prompt = CA.compactUnitPrompt({ corpus, unit, inputHash: paid.inputHash });
  assert.ok(prompt.includes(paid.citedToken), "the repaired prompt no longer prints the token the paid reply cited");
  assert.equal(crypto.createHash("sha256").update(prompt, "utf8").digest("hex"), paid.repairedPromptHash, "the repaired prompt bytes moved (re-record the intent, do not edit the paid reply)");

  // `citationMode: "historical"` (task gap-domain-history-truncated-citation-must-declare-prefix): these
  // bytes were produced under the v7-era contract, which never asked for a `readPrefix` declaration. The
  // replay exists to re-derive the spans/hashes of that acceptance, ⛔ not to re-ask a question the reply
  // was never given — and it must decode to the SAME answer object, which is why it is not annotated.
  const replayed = CA.decodeCompactUnitAnswer({ shardId: paid.unitShardId, unit, corpus, catalog, text: rawText, citationMode: "historical" });
  assert.equal(isOk(replayed), true, `the unchanged paid reply still does not decode: ${describe(replayed)}`);
  const factCited = replayed.value.tasks
    .flatMap((task) => [...task.development.evidence, ...task.openItems.flatMap((item) => item.evidence)])
    .filter((ref) => ref.locator.source !== "task");
  assert.ok(factCited.length > 0, "the paid reply decoded but cites no fact — the repair is not what made it pass");
  // …and the citation the paid reply actually made is the fact the CATALOG bound for that token
  // (⛔ the test does not assume which family/ordinal the paid token named: the catalog says).
  const paidEntry = catalog.facts.find((entry) => entry.ref === paid.citedToken);
  assert.ok(paidEntry, `the repaired catalog does not bind the paid reply's token ${paid.citedToken}`);
  assert.ok(
    factCited.some((ref) => ref.locator.source === paidEntry.source && ref.locator.ref === paidEntry.factId),
    `the paid reply's fact citation ${paid.citedToken} did not resolve to ${paidEntry.source}:${paidEntry.factId} (got ${JSON.stringify(factCited.map((ref) => `${ref.locator.source}:${ref.locator.ref}`))})`,
  );
  for (const ref of factCited) {
    assert.equal(crypto.createHash("sha256").update(ref.spans[0].excerpt, "utf8").digest("hex"), ref.spans[0].rawHash, "a paid citation's bytes do not hash to its rawHash");
  }
  // A REPLAY is not a model invocation.
  assert.equal(replayed.value.tasks.length > 0, true);
});

// ══ 16. MULTI-LABEL-BASIS ═══════════════════════════════════════════════════════════════════
// THE DEFECT THIS REPAIRS (task gap-domain-history-compact-theme-basis-idiom): the paid synthesis
// reply `rep-20261231T031432Z-6122a4` grouped one theme by three labels and wrote their hyphen-join
// as its basis, because the contract printed NO legal spelling for a multi-label cluster. The
// contract is repaired in TWO places at once — the ASK (prompt v7 states the idiom) and the READING
// (three named refusals instead of one) — and this arm proves each half can be false.
test("16 MULTI-LABEL-BASIS: a cluster no single label expresses decodes under the declared idiom, and every wrong spelling names itself", () => {
  const witness = FIXTURE.multiLabelWitness;
  assert.ok(witness, "the fixture carries no multi-label witness");
  const workspace = witnessWorkspace("multi-label", witness.tasks);
  const corpus = corpusOf(freezePlain(workspace));
  const units = unitsOf(corpus);
  const inputHash = "multi-label-run";
  const catalog = CA.synthesisCatalogOf(corpus, inputHash);
  const prompt = CA.compactSynthesisPrompt({
    corpus,
    inputHash,
    units: units.map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null })),
  });
  const header = headerOf(prompt);

  // ── (a) THE ASK CARRIES THE RULE. ⛔ A rule that lives only in `task-codec.ts` is the defect: the
  //    model cannot obey an instruction the prompt never printed. Two lines are pinned as SOURCE
  //    text, not paraphrased.
  const instructionLines = prompt.split("\n").filter((line) => line.startsWith("- "));
  const everyMemberLine = instructionLines.filter((line) => line.includes("must be carried by EVERY member"));
  const multiLabelLines = instructionLines.filter((line) => line.includes("no single label is carried by EVERY member") && line.includes("\"kind\":\"none\""));
  assert.equal(everyMemberLine.length, 1, `the synthesis prompt does not state the single-label rule: ${JSON.stringify(instructionLines.filter((line) => line.includes("basis")))}`);
  assert.equal(multiLabelLines.length, 1, `the synthesis prompt does not state the multi-label idiom: ${JSON.stringify(instructionLines.filter((line) => line.includes("basis")))}`);
  assert.match(everyMemberLine[0], /never several labels joined into one name/);
  const promptHash = sha256Of(prompt);
  console.log(`# MULTI-LABEL-BASIS prompt ${CA.COMPACT_PROMPT_VERSION} hash=${promptHash}`);
  console.log(`#   rule(1): ${everyMemberLine[0].trim()}`);
  console.log(`#   rule(2): ${multiLabelLines[0].trim()}`);

  // ── the payload builder: ONE theme, everything but `basis` held fixed ──────────────────────
  const sectionToken = (taskId) => {
    const entry = catalog.sections.find((candidate) => candidate.taskId === taskId);
    assert.ok(entry, `the catalog binds no section for ${taskId}`);
    return entry.ref;
  };
  const themeOf = (cluster, basis) => ({
    key: cluster.key,
    title: `the ${cluster.key} cluster`,
    summary: "the frozen rows that carry these labels",
    labels: [...cluster.labels],
    members: cluster.members.map((taskId) => {
      const task = corpus.byId.get(taskId);
      assert.ok(task, `the witness corpus does not carry ${taskId}`);
      return { taskRef: taskToken(catalog, taskId), labels: [...task.labels] };
    }),
    basis,
    evidence: [sectionToken(cluster.members[0])],
  });
  const decodeThemes = (themes) => CA.decodeCompactSynthesisAnswer({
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
  const readingOf = (themes) => {
    const result = decodeThemes(themes);
    return isOk(result) ? "accepted" : result.code;
  };

  // ── (b) POSITIVE ARM: the declared idiom. Every member carries all three labels, so no single
  //    label EXPRESSES the cluster; `none` plus the already-verified `labels` array does.
  const shared = witness.clusters.shared;
  const positive = decodeThemes([themeOf(shared, shared.legalBasis)]);
  assert.equal(isOk(positive), true, `the declared multi-label idiom did not decode: ${describe(positive)}`);
  assert.deepEqual(positive.value.themes[0].labels, shared.labels);
  assert.equal(positive.value.themes[0].basis.kind, "none");
  assert.equal(positive.value.themes[0].basis.value, null);
  const payloadDigest = sha256Of(JSON.stringify(positive.value));
  console.log(`# MULTI-LABEL-BASIS accepted payload digest=${payloadDigest}`);

  // ── (c) ADVERSE ARM: the retained spelling, everything else IDENTICAL. The hyphen-join names a
  //    label no member carries, so it is the FACT reading `answer-theme-basis-mismatch`.
  const adverseThemes = [themeOf(shared, { kind: "label", value: shared.inventedBasis })];
  const adverse = decodeThemes(adverseThemes);
  assert.equal(isOk(adverse), false, "the invented hyphen-join was ACCEPTED as a label basis");
  assert.equal(adverse.code, "answer-theme-basis-mismatch", `the invented compound read as ${describe(adverse)}`);
  assert.equal(adverse.subject, "synthesis.themes[0].basis");
  assert.match(adverse.reason, /is grouped by label "gap-defect-layout" but member "witness-core" does not carry it/);
  console.log(`# MULTI-LABEL-BASIS refused code=${adverse.code} (${shared.inventedBasis})`);
  // ⛔ the two arms differ in `basis` and in NOTHING else
  const strip = (theme) => {
    const copy = JSON.parse(JSON.stringify(theme));
    delete copy.basis;
    return copy;
  };
  assert.deepEqual(strip(adverseThemes[0]), strip([themeOf(shared, shared.legalBasis)][0]), "the two arms differ in more than `basis`");

  // ── (d) A REAL LABEL THAT DOES NOT COVER THE CLUSTER: a third reading, not 「mismatch」 — a legal
  //    spelling of THIS cluster exists (name a shared label, or say none), and the reason says so.
  const partialCluster = witness.clusters.partial;
  const partial = decodeThemes([themeOf(partialCluster, { kind: "label", value: partialCluster.partialLabel })]);
  assert.equal(isOk(partial), false, "a label carried by only SOME members was ACCEPTED as the cluster's basis");
  assert.equal(partial.code, "answer-basis-partial-label", `a partially-carried label read as ${describe(partial)}`);
  assert.match(partial.reason, /carried by 1 of 2 members/);
  assert.match(partial.reason, /"kind":"none"/);
  // …and the SAME cluster decodes under the declared idiom, so the arm is not 「this cluster is bad」
  assert.equal(readingOf([themeOf(partialCluster, partialCluster.legalBasis)]), "accepted", "the partially-shared cluster has no legal spelling");

  // ── (e) A FROZEN LABEL THAT NO MEMBER OF THE CLUSTER CARRIES (still the FACT reading)
  const notCarried = readingOf([themeOf(shared, { kind: "label", value: witness.clusters.notCarriedLabel })]);
  assert.equal(notCarried, "answer-theme-basis-mismatch", `a frozen label no member carries read as ${notCarried}`);

  // ── (f) UNREADABLE BASIS VALUES ARE THEIR OWN READING: ⛔ not a generic shape error, and ⛔ not
  //    folded into 「mismatch」 (a value the codec cannot read is not evidence about the corpus).
  const unreadable = [];
  for (const candidate of witness.clusters.unreadableValues) {
    const reading = readingOf([themeOf(shared, { kind: "label", value: candidate.value })]);
    assert.equal(reading, "answer-basis-not-a-label", `${JSON.stringify(candidate.value)} (${candidate.why}) read as ${reading}`);
    unreadable.push(`${JSON.stringify(candidate.value)}=${reading}`);
  }
  console.log(`# MULTI-LABEL-BASIS unreadable: ${unreadable.join(", ")}`);

  // ── (g) THE FOUR READINGS ARE DISTINCT. If any two collapse, the repair lost its enumeration.
  const readings = new Set([adverse.code, partial.code, notCarried, "answer-basis-not-a-label"]);
  assert.equal(readings.size, 3, `the label-basis readings collapsed: ${JSON.stringify([...readings])}`);
  assert.equal(readingOf([themeOf(shared, shared.legalBasis)]), "accepted");
});

// ══ 17. IDENTITY-MOVE ═══════════════════════════════════════════════════════════════════════
// The repair moves BOTH axes (the ask and the reading), so a stored v6 reply can never be served as
// this contract's answer — and the pilot's run/preflight identity comparison keeps rejecting an
// older preflight. ⛔ Zero model calls: the identity is read from the shipping constants and the
// shard cache is exercised through its own writer/reader.
test("17 IDENTITY-MOVE: the ask moved to v17 and the reading to compact/v7, so every earlier reply is not servable", () => {
  const paid = FIXTURE.paidReplay;
  const replay = FIXTURE.paidBasisReplay;

  // ── the identities themselves
  // v8 (task gap-domain-history-synthesis-shape-teaches-unrefusable-spelling): the GLOBAL pass's
  // ANSWER SHAPE stopped teaching two spellings the codec refuses; ⛔ no judgement moved, only the
  // example. The version moves because the prompt BYTES moved, so a v7-cached shard cannot be served
  // as a v8 reading.
  // v9 (task gap-domain-history-synthesis-units-printed-in-v4-citation-form): the GLOBAL pass's
  // `units[].answer` block prints every citation as the token its own catalog binds instead of the
  // decoded v4 evidence object — the spelling the rules forbid and Q8's round-10 reduce copied.
  // ⛔ Still no judgement: the decoder accepts exactly the tokens it accepted before.
  // v10 (task gap-domain-history-bounded-view-claims): the SHARED rule set — printed by BOTH passes —
  // now forbids a NEGATIVE EXISTENTIAL about a section the prompt marked `excerptTruncated` and a
  // count taken from the printed fact rows instead of the family's `recordCount`. ⛔ Again no
  // judgement: every validator is untouched; what moved is what the reply is TOLD about its window.
  // Unlike v8/v9 (GLOBAL-block-only), v10's block is printed by the UNIT prompt too, so this UNIT
  // hash moves through bytes the unit pass really reads.
  // v11 (task gap-domain-history-mechanical-claim-checks): the printed FACT line for an `attempt`
  // now states WHY it ended that way (`process.failureReason`, `fanIn.reason`, plus the sibling
  // scalars the frozen `raw` drops), because the projection had stopped at the state and a reviewer
  // reported 「the frozen attempt rows carry no failure reason」 about rows that carry one. ⛔ No
  // judgement moved: every validator and every refusal is the one v10 had, and `corpusDigest` is
  // unchanged (it folds `(factId, rawHash)`, ⛔ not the summary). The label moves because the FACTS
  // BLOCK — printed by BOTH passes — changed, so a v10-cached shard is stale beyond the label.
  // v12 (task gap-domain-history-structured-quantitative-claims): the ANSWER SHAPE now prints the
  // two structured quantitative families (`counts`/`scope`) and `QUANTITATIVE_CLAIMS_RULE` moves a
  // number and a unit membership out of prose, for BOTH passes. ⛔ Still no re-reading: the fields
  // are OPTIONAL, so `COMPACT_CODEC_VERSION` stays `compact/v3` and every payload accepted under v3
  // decodes to the same reading — the codec only REFUSES more (a count or membership that disagrees
  // with frozen material). The `catalogDigest` is unchanged for the same reason: no MATERIAL moved.
  // v13 = the MERGE of two branches that had each claimed v12 for different bytes; v14 made the
  // `counts`/`scope` examples print BARE JSON instead of quoted placeholders (a reply copied
  // `"<…>"` as the STRING `"42"`); v15 deleted `refs` from a count. ⛔ None of the three moved the
  // codec: the fields are optional and the readings are the ones v3/v4 had.
  // `compact/v5` (task gap-domain-history-counts-drop-refs) is the FIRST codec move since v4 and it
  // is a SCOPE move, not a field move: a `family: "task"` count is judged against the tasks the
  // answer was ASKED about, so an honest unit answer counting its own 4 of the corpus's 10 is no
  // longer refused. That is a different READING of the same payload (`value: 4` in a four-task unit
  // went from refused to accepted), which is exactly what this axis exists to name.
  // `compact/v6` (same task) is a SPELLING move in task slots: the exact `taskId` the header prints
  // beside a token now binds that task, because two paid runs were refused `answer-unknown-ref` for
  // copying an id their own prompt had printed (`scope[0].subject` / `scope[4].subject`). Authoritative
  // per-version rationale lives in `compact-answer.ts`; this arm only pins the shipped identity.
  assert.equal(CA.COMPACT_PROMPT_VERSION, "quay-domain-history-task-prompt/v17");
  assert.equal(CA.COMPACT_CODEC_VERSION, "quay-domain-history-task-codec/compact/v7");
  assert.equal(TA.TASK_DOMAIN_PROMPT_VERSION_COMPACT, CA.COMPACT_PROMPT_VERSION, "the adapter reports another prompt version than the contract");
  assert.equal(TA.TASK_DOMAIN_CODEC_VERSION_COMPACT, CA.COMPACT_CODEC_VERSION, "the adapter reports another codec version than the contract");
  // the anchor is UNCHANGED: the catalog did not move (a basis READING moved, not the material)
  assert.equal(CA.COMPACT_CATALOG_SCHEMA_VERSION, RC.REFERENCE_CATALOG_VERSION);

  const readable = (file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };

  // ── (a) THE ASK MOVED: the recorded prompt hash is THIS identity's, and it is neither the v6, the
  //    v7, the v8 nor the v9 one — a reply cached under any older label is not a reading of the
  //    shipping ask. ⛔ v10 differs from v8/v9 here in KIND: those two moved only the shared
  //    `COMPACT_PROMPT_VERSION` label as far as this UNIT prompt was concerned (the blocks they
  //    changed are GLOBAL-only), while v10's `COMPACT_RULES` block is printed by BOTH passes — so a
  //    v9-cached UNIT shard is stale for a reason beyond the label (硬规则 3b). The `catalogDigest`
  //    is unchanged either way: no unit-level judgement moved.
  if (readable(paid.snapshotFile)) {
    const snapshot = JSON.parse(fs.readFileSync(paid.snapshotFile, "utf8"));
    const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
    const unit = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId)).find((candidate) => candidate.shardId === paid.unitShardId);
    assert.ok(unit, "the paid reply's unit cannot be re-derived from the paid snapshot");
    const promptHash = sha256Of(CA.compactUnitPrompt({ corpus, unit, inputHash: paid.inputHash }));
    assert.equal(promptHash, paid.repairedPromptHash, "the fixture does not record THIS identity's prompt bytes");
    assert.notEqual(promptHash, paid.repairedPromptHashV6, "the ask did NOT move — a v6 reply would still be served as this contract's answer");
    assert.notEqual(promptHash, paid.repairedPromptHashV7, "the ask did NOT move — a v7 reply would still be served as this contract's answer");
    assert.notEqual(promptHash, paid.repairedPromptHashV8, "the ask did NOT move — a v8 reply would still be served as this contract's answer");
    assert.notEqual(promptHash, paid.repairedPromptHashV9, "the ask did NOT move — a v9 reply would still be served as this contract's answer");
    assert.notEqual(promptHash, paid.repairedPromptHashV10, "the ask did NOT move — a v10 reply would still be served as this contract's answer");
    assert.notEqual(promptHash, paid.repairedPromptHashV14, "the ask did NOT move — a v14 reply would still be served as this contract's answer");
    assert.notEqual(promptHash, paid.repairedPromptHashV11, "the ask did NOT move — a v11 reply would still be served as this contract's answer");
    console.log(`# IDENTITY-MOVE ${paid.unitShardId}: v6=${paid.repairedPromptHashV6}\n#   v7=${paid.repairedPromptHashV7}\n#   v8=${paid.repairedPromptHashV8}\n#   v9=${paid.repairedPromptHashV9}\n#   v10=${paid.repairedPromptHashV10}\n#   v11=${paid.repairedPromptHashV11}\n#   v12=${paid.repairedPromptHash}`);
  }

  // ── (b) A v6 REPLY IS NOT SERVABLE, and the miss is the IDENTITY — not an empty cache. The
  //    shipping shard cache is written under the OLD identity and read under the NEW one.
  const shard = { shardId: "task:synthesis", promptHash: sha256Of("multi-label-run prompt") };
  const identityOf = (promptVersion, codecVersion) => ({
    kind: DOMAIN_KIND,
    schema: "quay-domain-history-report/v2",
    codecVersion,
    promptVersion,
    model: "model:replay:witness",
    planFingerprint: "plan-fingerprint-witness",
    inputHash: "input-hash-witness",
  });
  const v6 = identityOf("quay-domain-history-task-prompt/v6", "quay-domain-history-task-codec/compact/v2");
  const v7 = identityOf(CA.COMPACT_PROMPT_VERSION, CA.COMPACT_CODEC_VERSION);
  const keyV6 = RS.analyzerShardCacheKey(v6, shard);
  const keyV7 = RS.analyzerShardCacheKey(v7, shard);
  assert.notEqual(keyV6, keyV7, "the two identities share one shard cache key — a v6 answer WOULD be served");
  const root = makeTmpDir("compact-identity");
  RS.writeAnalyzerShard(root, {
    schema: RS.ANALYZER_SHARD_SCHEMA,
    key: keyV6,
    identity: v6,
    shardId: shard.shardId,
    shardKind: "reduce",
    level: 1,
    payload: { themes: [], relations: [] },
    digest: sha256Of(JSON.stringify({ themes: [], relations: [] })),
    rawText: "{}",
    recordedAt: FIXTURE.recordedAt,
  });
  const asV7 = RS.readAnalyzerShard(root, v7, keyV7);
  const asV6 = RS.readAnalyzerShard(root, v6, keyV6);
  assert.equal(asV7.state, "absent", `a v6 shard answered under the v7 identity (${asV7.state})`);
  assert.equal(asV6.state, "ok", "the control read failed — the miss above is not evidence about the identity");

  // ── (c) THE PILOT'S PREFLIGHT/RUN IDENTITY COMPARISON KEEPS REJECTING AN OLDER PREFLIGHT: the
  //    campaign declares v6/compact/v2 and the shipped adapter no longer does.
  if (replay !== undefined && readable(replay.runFile)) {
    const run = JSON.parse(fs.readFileSync(replay.runFile, "utf8"));
    assert.equal(run.analyzer.promptVersion, replay.promptVersion, "the campaign's recorded prompt version moved — history was rewritten");
    assert.equal(run.analyzer.codecVersion, replay.codecVersion, "the campaign's recorded codec version moved — history was rewritten");
    assert.notEqual(run.analyzer.promptVersion, TA.TASK_DOMAIN_PROMPT_VERSION_COMPACT, "an older preflight would pass the identity comparison");
    assert.notEqual(run.analyzer.codecVersion, TA.TASK_DOMAIN_CODEC_VERSION_COMPACT, "an older preflight would pass the codec comparison");
    console.log(`# IDENTITY-MOVE campaign ${replay.runId}: ${run.analyzer.promptVersion} + ${run.analyzer.codecVersion} ≠ shipped ${CA.COMPACT_PROMPT_VERSION} + ${CA.COMPACT_CODEC_VERSION}`);
  }
});

// ══ 18. DUPLICATE-HEADING-ADDRESSABLE ═══════════════════════════════════════════════════════
// THE DEFECT (task gap-domain-history-duplicate-heading-addressability): the frozen catalog prints
// ONE TOKEN PER OCCURRENCE, but both resolvers re-derived a section by its HEADING — so the 2nd..Nth
// occurrence of a repeated heading could never resolve (`answer-ref-reassigned`, a false claim that
// the mapping changed after the prompt was printed) and a v4 citation of it read
// `answer-excerpt-mismatch` against the FIRST occurrence's hash. The shared corpus has no repeated
// heading at all, so this arm runs on FIXTURE.duplicateHeadingWitness: ONE body, THREE
// `## Needs-Human` sections, three DISTINCT excerpts.
test("18 DUPLICATE-HEADING-ADDRESSABLE: each occurrence of a repeated heading is its own address, through both contracts", () => {
  const witness = FIXTURE.duplicateHeadingWitness;
  assert.ok(witness, "the fixture carries no duplicate-heading witness");
  const corpus = corpusOf(freezePlain(witnessWorkspace("duplicate-heading", witness.tasks)));
  const task = corpus.byId.get(witness.taskId);
  assert.ok(task, `the witness corpus does not carry ${witness.taskId}`);
  const frozen = task.sections.filter((section) => section.heading === witness.heading && section.excerptHash !== null);
  assert.equal(frozen.length, witness.occurrences, `the witness body froze ${frozen.length} occurrence(s) of ${JSON.stringify(witness.heading)}`);
  assert.equal(
    new Set(frozen.map((section) => section.excerptHash)).size,
    frozen.length,
    "two occurrences share an excerpt hash — the witness cannot show that a citation names ONE of them",
  );

  const unit = TP.planTaskUnits([witness.taskId], 1)[0];
  const inputHash = "duplicate-heading-run";
  const catalog = CA.unitCatalogOf(corpus, unit, inputHash);
  const group = catalog.sections.filter((entry) => entry.taskId === witness.taskId && entry.heading === witness.heading);
  assert.equal(group.length, witness.occurrences, "the catalog did not print one token per occurrence");
  assert.equal(new Set(group.map((entry) => entry.ref)).size, group.length, "two occurrences were bound to the SAME token");

  // ── (a) EVERY printed token re-derives, and each to ITS OWN frozen span/hash ────────────────
  for (const [index, entry] of group.entries()) {
    const verified = RC.verifySectionEntry(entry, corpus, "duplicate-heading");
    assert.equal(isOk(verified), true, `${entry.ref} did not re-derive: ${describe(verified)}`);
    assert.equal(verified.value.section.start, frozen[index].start, `${entry.ref} resolved to the WRONG occurrence (start)`);
    assert.equal(verified.value.section.end, frozen[index].end, `${entry.ref} resolved to the WRONG occurrence (end)`);
    assert.equal(verified.value.section.excerptHash, frozen[index].excerptHash, `${entry.ref} resolved to the WRONG occurrence (hash)`);
  }

  // ── (b) BOTH contracts cite the LAST occurrence and land on THAT span ───────────────────────
  const last = group[group.length - 1];
  const legacyHeader = headerOf(TP.taskUnitPrompt({ unit, corpus, inputHash }));
  const compactHeader = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash }));

  // ONE citation, ONE reading: the arm is about WHICH frozen occurrence a citation names, so the
  // rest of the unit answer is held constant and no fact bundle is involved.
  const reading = (expectation) => ({ expectation, interpretation: "what the frozen material shows", currentBoundary: "where the record stops" });
  const compactPayload = (token) => ({
    schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: unit.shardId,
    unitId: unit.unitId,
    corpusDigest: compactHeader.corpusDigest,
    catalogDigest: catalog.digest,
    tasks: [{
      taskRef: taskToken(catalog, witness.taskId),
      themeKeys: [],
      claimedStatus: null,
      development: { ...reading("what the task is expected to do"), evidence: [token] },
      openItems: [],
    }],
    relations: [],
  });
  // ⛔ The v4 shape carries no position: the occurrence is decided by the HASH the reply carries.
  const legacyPayload = (ref) => ({
    schema: TP.TASK_UNIT_ANSWER_SCHEMA,
    shardId: unit.shardId,
    unitId: unit.unitId,
    corpusDigest: legacyHeader.corpusDigest,
    tasks: [{
      taskId: witness.taskId,
      themeKeys: [],
      claimedStatus: null,
      development: { ...reading("what the task is expected to do"), evidence: [ref] },
      openItems: [],
    }],
    relations: [],
  });

  const compactDecoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(compactPayload(last.ref)) });
  assert.equal(isOk(compactDecoded), true, `a v5 reply citing the LAST occurrence did not decode: ${describe(compactDecoded)}`);

  const legacyDecoded = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(legacyPayload({ taskId: witness.taskId, section: witness.heading, excerptHash: last.excerptHash })) });
  assert.equal(isOk(legacyDecoded), true, `a v4 reply citing the LAST occurrence's hash did not decode: ${describe(legacyDecoded)}`);

  const compactSpan = compactDecoded.value.tasks[0].development.evidence[0].spans[0];
  const legacySpan = legacyDecoded.value.tasks[0].development.evidence[0].spans[0];
  for (const [label, span] of [["v5", compactSpan], ["v4", legacySpan]]) {
    assert.equal(span.start, last.start, `the ${label} citation of ${last.ref} landed on the WRONG occurrence (start)`);
    assert.equal(span.end, last.end, `the ${label} citation of ${last.ref} landed on the WRONG occurrence (end)`);
    assert.equal(span.excerptHash, last.excerptHash, `the ${label} citation of ${last.ref} carries another occurrence's hash`);
  }
  // …and the two contracts produce the SAME EvidenceRef for the same occurrence.
  assert.deepEqual(compactDecoded.value, legacyDecoded.value, "the two contracts decoded ONE occurrence into two different payloads");

  // ── (c) ALTERING ONE occurrence refuses EXACTLY that token; its siblings still resolve ──────
  const middle = group[1];
  const withMiddle = (patch) => ({ ...catalog, sections: catalog.sections.map((entry) => (entry.ref === middle.ref ? { ...entry, ...patch } : entry)) });
  for (const [label, patch] of [["span", { start: middle.start + 1 }], ["hash", { excerptHash: "0".repeat(64) }]]) {
    const mutated = withMiddle(patch);
    const drifted = RC.verifySectionEntry(mutated.sections.find((entry) => entry.ref === middle.ref), corpus, "duplicate-heading");
    assert.equal(isOk(drifted), false, `an occurrence whose ${label} no longer matches the corpus still resolved`);
    assert.equal(drifted.code, "answer-ref-reassigned", `a genuine mapping change read as ${describe(drifted)}`);
    for (const sibling of [group[0], group[group.length - 1]]) {
      assert.equal(isOk(RC.verifySectionEntry(sibling, corpus, "duplicate-heading")), true, `altering ${middle.ref} also broke its sibling ${sibling.ref}`);
    }
    // end-to-end: the decoder refuses THAT token and still accepts a sibling's
    const target = compactPayload(middle.ref);
    const refused = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: mutated, text: JSON.stringify(target) });
    assert.equal(isOk(refused), false, `the decoder ACCEPTED ${middle.ref} whose ${label} no longer matches the corpus`);
    assert.equal(refused.code, "answer-ref-reassigned", `expected answer-ref-reassigned, got ${describe(refused)}`);
    const sibling = compactPayload(last.ref);
    const stillFine = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: mutated, text: JSON.stringify(sibling) });
    assert.equal(isOk(stillFine), true, `altering ${middle.ref} (${label}) refused its sibling ${last.ref}: ${describe(stillFine)}`);
  }

  // ── (d) the OTHER refusals keep their own names (⛔ not folded into a resolution reading) ───
  const wrongHashRead = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(legacyPayload({ taskId: witness.taskId, section: witness.heading, excerptHash: "0".repeat(64) })) });
  assert.equal(isOk(wrongHashRead), false, "a citation whose hash no occurrence carries was ACCEPTED");
  assert.equal(wrongHashRead.code, "answer-excerpt-mismatch", `expected answer-excerpt-mismatch, got ${describe(wrongHashRead)}`);

  const missingRead = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(legacyPayload({ taskId: witness.taskId, section: "No-Such-Heading", excerptHash: last.excerptHash })) });
  assert.equal(isOk(missingRead), false, "a citation of a heading the corpus lacks was ACCEPTED");
  assert.equal(missingRead.code, "answer-missing-ref", `expected answer-missing-ref, got ${describe(missingRead)}`);

  const unresolvedRead = TC.decodeUnitAnswer({ shardId: unit.shardId, unit, corpus, text: JSON.stringify(legacyPayload({ taskId: witness.taskId, section: witness.heading, excerptHash: null })) });
  assert.equal(isOk(unresolvedRead), false, "a citation with no hash was ACCEPTED");
  assert.equal(unresolvedRead.code, "answer-unresolved-ref", `expected answer-unresolved-ref, got ${describe(unresolvedRead)}`);

  const codes = [wrongHashRead.code, missingRead.code, unresolvedRead.code, "answer-ref-reassigned"];
  assert.equal(new Set(codes).size, codes.length, `two defects shared one code: ${JSON.stringify(codes)}`);
});

// ══ 19. ROUND7-REPLAY ═══════════════════════════════════════════════════════════════════════
// Q8 round 7 refused the whole `quay-cohort` run with `answer-ref-reassigned` on `s688440-29` — the
// SECOND `## Needs-Human` occurrence of `gap-domain-history-real-project-evaluation`. This arm
// replays the RETAINED raw bytes over the FROZEN snapshot. ⛔ A REPLAY: zero model calls, none of the
// paid bytes / snapshot / record edited, and the accepted shards stay cache hits because the prompt
// and catalog identity do not move.
test("19 ROUND7-REPLAY: the frozen corpus's repeated heading is addressable and the retained refusal now resolves", () => {
  const real = FIXTURE.realDuplicateHeading;
  const replay = FIXTURE.round7Refusal;
  assert.ok(real && replay, "the fixture carries no real-corpus duplicate-heading record");
  const readable = (file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  if (!readable(real.snapshotFile) || !readable(replay.replyFile)) {
    // NOT-EVALUATED (硬规则 3b): the round-7 originals are not on this host, so the replay did not run.
    // ⛔ It is NOT reported as 「replayed successfully」 and it is NOT a failure of the repair.
    assert.equal(real.required, false, "the fixture says the round-7 snapshot is required, but it is absent");
    assert.equal(replay.required, false, "the fixture says the round-7 reply is required, but it is absent");
    return;
  }

  const snapshot = JSON.parse(fs.readFileSync(real.snapshotFile, "utf8"));
  assert.equal(snapshot.snapshotId, real.snapshotId, "the frozen snapshot is not the one the refusal was earned against");
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const unit = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId)).find((candidate) => candidate.shardId === real.shardId);
  assert.ok(unit, `the refused shard ${real.shardId} cannot be re-derived from the frozen snapshot`);

  // ── the identity the repair must NOT move ──────────────────────────────────────────────────
  const catalog = CA.unitCatalogOf(corpus, unit, real.inputHash);
  assert.equal(catalog.digest, real.catalogDigest, "the catalog digest moved — already-accepted shards would stop being cache hits");
  const prompt = CA.compactUnitPrompt({ corpus, unit, inputHash: real.inputHash });
  assert.equal(sha256Of(prompt), real.promptSha256, "the prompt bytes moved — already-accepted shards would stop being cache hits");
  // …and they moved for a REAL reason, not a re-recording: none of the earlier values is these bytes,
  // so a round-7 shard cached under ANY of those labels cannot be served as a v12 reading (硬规则 3b).
  assert.notEqual(sha256Of(prompt), real.promptSha256V9, "the ask did NOT move — a v9-cached round-7 shard would still be served");
  assert.notEqual(sha256Of(prompt), real.promptSha256V10, "the ask did NOT move — a v10-cached round-7 shard would still be served");
  // v11 (task gap-domain-history-mechanical-claim-checks) → v12 (task
  // gap-domain-history-structured-quantitative-claims): the answer shape now prints `counts`/`scope`
  // and states where a number belongs. The label moves with the bytes, so a v11-cached round-7 shard
  // is not servable as this contract's answer.
  assert.notEqual(sha256Of(prompt), real.promptSha256V11, "the ask did NOT move — a v11-cached round-7 shard would still be served");
  assert.ok(prompt.includes(replay.citedToken), `the repaired prompt no longer prints ${replay.citedToken}`);

  // ── EVERY occurrence of the repeated heading re-derives to ITS OWN span ─────────────────────
  const group = catalog.sections.filter((entry) => entry.taskId === real.taskId && entry.heading === real.heading);
  assert.equal(group.length, real.occurrences.length, `the frozen corpus binds ${group.length} token(s) for ${real.occurrences.length} recorded occurrence(s)`);
  for (const expected of real.occurrences) {
    const entry = group.find((candidate) => candidate.ref === expected.ref);
    assert.ok(entry, `the catalog no longer binds ${expected.ref}`);
    assert.deepEqual([entry.start, entry.end], [expected.start, expected.end], `${expected.ref} now binds another span`);
    assert.equal(entry.excerptHash, expected.excerptHash, `${expected.ref} now binds another excerpt hash`);
    const verified = RC.verifySectionEntry(entry, corpus, "round-7");
    assert.equal(isOk(verified), true, `${expected.ref} did not re-derive: ${describe(verified)}`);
    assert.deepEqual([verified.value.section.start, verified.value.section.end], [expected.start, expected.end], `${expected.ref} re-derived to the WRONG occurrence`);
  }

  // ── the retained reply, replayed from its OWN bytes ─────────────────────────────────────────
  const record = JSON.parse(fs.readFileSync(replay.replyFile, "utf8"));
  assert.equal(sha256Of(record.rawText), replay.rawTextSha256, "the retained reply's bytes MOVED — the original was altered");
  assert.equal(record.rawText.length, replay.rawChars, "the retained reply's length moved");
  assert.deepEqual(
    { code: record.refusal?.code, subject: record.refusal?.subject, reason: record.refusal?.reason },
    replay.originalRefusal,
    "the recorded original refusal was altered — history is not a defect to edit away",
  );

  // ── the CONTROL: drifting ONE occurrence discriminates, and drifting the OTHER does not ─────
  const citedEntry = group.find((entry) => entry.ref === replay.citedToken);
  const otherEntry = group.find((entry) => entry.ref !== replay.citedToken);
  const drift = (entry) => ({ ...catalog, sections: catalog.sections.map((candidate) => (candidate.ref === entry.ref ? { ...candidate, end: candidate.end + 1 } : candidate)) });
  const citedDrift = CA.decodeCompactUnitAnswer({ shardId: replay.shardId, unit, corpus, catalog: drift(citedEntry), text: record.rawText, citationMode: "historical" });
  assert.equal(isOk(citedDrift), false, `drifting the cited occurrence ${citedEntry.ref} still decoded the reply`);
  assert.equal(citedDrift.code, "answer-ref-reassigned", `expected answer-ref-reassigned, got ${describe(citedDrift)}`);
  const otherDrift = CA.decodeCompactUnitAnswer({ shardId: replay.shardId, unit, corpus, catalog: drift(otherEntry), text: record.rawText, citationMode: "historical" });
  assert.equal(isOk(otherDrift), true, `drifting the UNCITED occurrence ${otherEntry.ref} broke the replay: ${describe(otherDrift)}`);

  // ── REPLAY: the unchanged bytes now decode, and the refused citation lands on occurrence #2 ─
  const replayed = CA.decodeCompactUnitAnswer({ shardId: replay.shardId, unit, corpus, catalog, text: record.rawText, citationMode: "historical" });
  assert.equal(isOk(replayed), true, `the unchanged round-7 reply still does not decode: ${describe(replayed)}`);
  const citations = replayed.value.tasks
    .flatMap((task, index) => [...task.development.evidence, ...task.openItems.flatMap((item) => item.evidence)].map((ref) => ({ index, ref })))
    .filter((entry) => entry.ref.spans[0].start === replay.citedSpan[0] && entry.ref.spans[0].end === replay.citedSpan[1]);
  assert.ok(citations.length > 0, `no decoded citation lands on span ${replay.citedSpan.join("..")} — ${replay.citedToken} resolved elsewhere`);
  assert.equal(citations[0].index, replay.citedTaskIndex, `the citation landed on unit.tasks[${citations[0].index}], the recorded refusal was at unit.tasks[${replay.citedTaskIndex}]`);
  assert.equal(citations[0].ref.spans[0].excerptHash, citedEntry.excerptHash, `${replay.citedToken} resolved to another occurrence's excerpt hash`);
  assert.notEqual(citations[0].ref.spans[0].start, group[0].start, "the citation landed on the FIRST occurrence — the defect was not repaired");
  console.log(`# ROUND7-REPLAY ${replay.runId}: ${replay.citedToken} → unit.tasks[${citations[0].index}] span ${replay.citedSpan.join("..")} (was ${replay.originalRefusal.code})`);
});
