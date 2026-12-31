// @test-group engine
// plugin/test/domain-history-synthesis-catalog-coverage.test.mjs — the GLOBAL prompt's CATALOG must
// cover every fact a UNIT answer cites (task
// gap-domain-history-synthesis-catalog-must-cover-unit-citations; GOAL-932 / AC-1108).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// `task-prompts.ts#promptFactsOf` prints at most `FACT_PRINT_LIMIT` facts per family. The GLOBAL pass
// selected EVERY fact, so it always hit that cap and printed a factId-sorted PREFIX — while a unit
// prompt (which selects only the facts naming its own tasks) printed its whole slice. A unit could
// therefore legitimately cite a fact the global prompt bound NO token for, and 「carry the unit's
// relation unchanged」 became unsatisfiable: measured on `rep-20261231T145156Z-881bb1` (compact, v9)
// the global prompt BUILD refused
//   answer-unit-evidence-unprintable: units[u000-df80677fd887].answer.tasks[1].development.evidence[6]:
//     the unit answer cites "event" fact "lifecycle-457a3a…" (ordinal 47 of 114)
// ⛔ That refusal was CORRECT (fail-closed). The defect is the SELECTION: a prefix is not a covering
// set. The selection is now 「the family's first FACT_PRINT_LIMIT ∪ every fact a unit answer cites」,
// deterministically re-sorted by factId, and ONE computation feeds BOTH the catalog and the facts
// block the prompt prints.
//
// Three arms, each of which can be FALSE:
//
//  1 ARM COVERED          a REAL frozen corpus whose fact count EXCEEDS `FACT_PRINT_LIMIT`, in which a
//                         unit cites a fact BEYOND the prefix: the global prompt BUILDS (⛔ no
//                         refusal), the cited fact is PRINTED, and EVERY unit citation resolves in
//                         that prompt's OWN catalog (the `catalogDigest` it printed). The arm also
//                         carries its own negative control: the PREFIX-ONLY selection binds no token
//                         for that same citation, so the arm is not vacuous.
//  2 ARM UNION-IS-BOUNDED the cap was UNIONED, ⛔ not removed: the printed fact count is exactly
//                         `FACT_PRINT_LIMIT + the cited overflow`, and an overflow fact NOBODY cited
//                         is still ABSENT from the prompt — even though it names a task of the very
//                         unit that answered (so the union is bounded by 「cited」, not by 「linked」).
//  3 ARM MISSING-FACT-NAMED a unit citation of a fact the corpus does NOT carry AT ALL (missing, not
//                         merely truncated) is still a NAMED refusal — ⛔ never silently dropped, and
//                         ⛔ never a prompt printed without it.
//
// ⛔ No test spawns a model, invokes a build, or writes to the repository: the corpus is frozen into
// an isolated mkdtemp workspace and every reply is derived from the prompt it was given.
//
// Run: bash scripts/test.sh plugin/test/domain-history-synthesis-catalog-coverage.test.mjs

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

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const RC = await import(mod("packages/quay/src/semantic/domain-history/reference-catalog.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));

const NOW = () => new Date("2026-12-31T00:00:00.000Z");
/** ONE unit over BOTH rows, stated explicitly — the unit must be able to cite a fact, and the fact
 *  must be one the GLOBAL pass's prefix does not reach. */
const BATCH = 8;

const ROWS = [
  {
    id: "coverage-alpha",
    title: "the row whose unit cites the truncated fact",
    status: "done",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1108",
    body: [
      "## Proposal",
      "coverage-alpha is the row the unit answer cites the overflow fact from.",
      "",
      "## Plan",
      "The plan names no second mechanism; the frozen body is the only material.",
      "",
      "## Acceptance Criteria",
      "- [x] the row is frozen with citable sections.",
      "",
    ].join("\n"),
  },
  {
    id: "coverage-beta",
    title: "the peer row",
    status: "todo",
    labels: ["gap", "witness"],
    dependsOn: ["coverage-alpha"],
    goalAc: "AC-1108",
    body: [
      "## Proposal",
      "coverage-beta is the peer that keeps the unit from being a single-row degenerate case.",
      "",
      "## Plan",
      "The peer's own plan is frozen beside the first row's.",
      "",
    ].join("\n"),
  },
];

function makeWorkspace() {
  const root = makeTmpDir("synthesis-coverage");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, ""].join("\n"),
    "utf8",
  );
  return root;
}

function freezeBound(root) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root,
    provider: "native",
    tasks: ROWS.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      labels: [...row.labels],
      depends_on: [...row.dependsOn],
      goal_ac: row.goalAc,
      body: row.body,
    })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: NOW,
  });
  assert.equal(frozen.ok, true, `the snapshot freeze refused: ${JSON.stringify(frozen).slice(0, 600)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root, now: NOW });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the plan did not bind: ${JSON.stringify(bound).slice(0, 600)}`);
  return bound.snapshot;
}

/** The prompt's own header — everything above the INSTRUCTIONS block, parsed as the JSON the model
 *  is given. ⛔ Never a re-derivation: the arms read the bytes the prompt ACTUALLY prints. */
function headerOf(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  assert.notEqual(cut, -1, "the shipped prompt does not carry its INSTRUCTIONS block");
  return JSON.parse(prompt.slice(0, cut));
}

/** Every value of every `evidence` array under `value`, in document order. */
function evidenceValuesOf(value, out = []) {
  if (Array.isArray(value)) {
    for (const entry of value) evidenceValuesOf(entry, out);
    return out;
  }
  if (value === null || typeof value !== "object") return out;
  for (const [key, entry] of Object.entries(value)) {
    if (key === "evidence" && Array.isArray(entry)) out.push(...entry);
    else evidenceValuesOf(entry, out);
  }
  return out;
}

// ── the frozen FACT bundle ──────────────────────────────────────────────────────────────────────
//
// ONE family with MORE facts than `FACT_PRINT_LIMIT` — the shape of every real campaign corpus (the
// `event` family of `rep-20261231T145156Z-881bb1` carried 114). The three roles are DERIVED from the
// shipping constant rather than written as literals, so an arm can never silently stop testing what
// it says it tests:
//   · the first `FACT_PRINT_LIMIT` facts             → the prefix the global prompt prints
//   · the first fact PAST that prefix                → CITED by the unit (the defect's subject)
//   · the second fact past that prefix               → NEVER cited (the union's upper bound)
const LIMIT = TP.FACT_PRINT_LIMIT;
const PREFIX_IDS = Array.from({ length: LIMIT }, (_, index) => `g${String(index).padStart(2, "0")}`);
const CITED_FACT_ID = `g${String(LIMIT).padStart(2, "0")}`;
const UNCITED_FACT_ID = `g${String(LIMIT + 1).padStart(2, "0")}`;
const FAMILY_SIZE = LIMIT + 2;

/** A fact in the SHIPPING `GoalFact` shape the projection reads: `taskLinks` is what makes a fact
 *  belong to a task (and therefore what a unit prompt selects and prints). */
function factOf(factId, taskIds) {
  const raw = JSON.stringify({ fact: factId, source: "goal" });
  return {
    factId,
    source: "goal",
    raw,
    rawHash: crypto.createHash("sha256").update(raw).digest("hex"),
    recordKind: "criterion",
    title: factId,
    status: "active",
    parentGoal: "GOAL-932",
    criterionHash: null,
    taskLinks: taskIds.map((taskId) => ({ taskId, basis: "task-goal-ac-field" })),
    statusLog: [],
  };
}

const FACTS_BUNDLE = {
  schema: "quay-domain-facts/v1",
  producer: "quay-domain-facts/v1",
  workspaceScope: "local",
  selectedTaskIds: ROWS.map((row) => row.id),
  observedThrough: null,
  generatedAt: "2026-12-31T00:00:00.000Z",
  factsHash: "c".repeat(64),
  families: [{
    source: "goal",
    state: "evaluated-nonzero",
    recordCount: FAMILY_SIZE,
    omitted: null,
    familyDigest: "d".repeat(64),
    observedThrough: null,
    diagnostics: [],
    // The prefix facts name NO task (the ordinary shape of a goal record that no frozen row's
    // `goal_ac` points at) — which is why a UNIT prompt never prints them.
    items: [
      ...PREFIX_IDS.map((id) => factOf(id, [])),
      // …and these two DO name tasks of the answering unit, so the unit prompt prints both. Only the
      // first one is CITED: the second is the arm-2 control that the union is bounded by citations.
      factOf(CITED_FACT_ID, ["coverage-alpha"]),
      factOf(UNCITED_FACT_ID, ["coverage-beta"]),
    ],
  }],
};

/** ONE real run of the shipping path up to the GLOBAL prompt. Memoized: the freeze is deterministic
 *  and every arm must read the SAME bytes. */
let WITNESS = null;
function witness() {
  if (WITNESS !== null) return WITNESS;
  const root = makeWorkspace();
  const snapshot = freezeBound(root);
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null };
  // The TASK half is a real freeze; the FACT half goes through the shipping projection
  // (`corpusFactsOf`) of a bundle in the shipping shape, so the corpus the prompts read is the
  // corpus the codec verifies — ⛔ not a hand-shaped `CorpusFacts`.
  const facts = TP.corpusFactsOf(FACTS_BUNDLE);
  assert.notEqual(facts, null, "the fact bundle did not project into a corpus");
  const corpus = { ...TP.buildTaskCorpus(snapshot, observedAt), facts };

  const built = TA.createTaskDomainAnalyzer({ snapshot, answerProtocol: "compact" });
  assert.equal(built.ok, true, `the compact analyzer refused to construct: ${JSON.stringify(built).slice(0, 600)}`);
  const frozenInput = built.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozenInput.ok, true, `the frozen input did not build: ${JSON.stringify(frozenInput).slice(0, 600)}`);
  const inputHash = frozenInput.value.inputHash;

  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
  assert.equal(units.length, 1, `the witness needs ONE unit over both rows, the plan made ${units.length}`);
  const unit = units[0];

  // ── the UNIT pass, through the shipping prompt + the shipping decoder ─────────────────────────
  const unitCatalog = CA.unitCatalogOf(corpus, unit, inputHash);
  const unitHeader = headerOf(CA.compactUnitPrompt({ unit, corpus, inputHash }));
  const factRef = (factId) => {
    const hit = (unitHeader.facts?.refs ?? []).find((entry) => entry.factId === factId);
    assert.ok(hit, `the unit prompt printed no token for ${JSON.stringify(factId)} — the unit could not cite it`);
    return hit.ref;
  };
  const citedToken = factRef(CITED_FACT_ID);
  const sectionRef = (taskId, index) => {
    // The prompt names a row by the `t…` token it printed for that frozen id (the row carries no raw
    // task id — that is the whole point of the catalog), so the token is read OUT OF the prompt.
    const taskRef = (unitHeader.catalog?.refs ?? []).find((entry) => entry.kind === "task" && entry.taskId === taskId);
    assert.ok(taskRef, `the unit prompt's catalog binds no task token for ${JSON.stringify(taskId)}`);
    const row = unitHeader.tasks.find((task) => task.ref === taskRef.ref);
    assert.ok(row, `the unit prompt prints no row for ${JSON.stringify(taskId)}`);
    assert.ok(row.sections.length > index, `the unit prompt prints ${row.sections.length} section(s) for ${JSON.stringify(taskId)}`);
    return row.sections[index].ref;
  };
  const taskTokenOf = (taskId) => {
    const hit = (unitHeader.catalog?.refs ?? []).find((entry) => entry.kind === "task" && entry.taskId === taskId);
    assert.ok(hit, `the unit prompt's catalog binds no task token for ${JSON.stringify(taskId)}`);
    return hit.ref;
  };
  const reply = {
    schema: unitHeader.answerSchema,
    shardId: unitHeader.shardId,
    unitId: unitHeader.unitId,
    corpusDigest: unitHeader.corpusDigest,
    catalogDigest: unitHeader.catalogDigest,
    tasks: unit.taskIds.map((taskId) => {
      const ref = taskTokenOf(taskId);
      const row = unitHeader.tasks.find((task) => task.ref === ref);
      assert.ok(row, `the unit prompt prints no row for ${JSON.stringify(taskId)}`);
      return {
        taskRef: ref,
        themeKeys: [],
        claimedStatus: row.status,
        development: {
          expectation: "the frozen record expects this task to land its slice",
          interpretation: "the frozen record shows the slice is present",
          currentBoundary: "the record stops at the slice boundary",
          // THE CITATION THIS FILE EXISTS FOR: a real token of a fact the GLOBAL pass's prefix does
          // not reach. ⛔ It is the unit's own catalog that bound it — the unit read what it printed.
          evidence: taskId === "coverage-alpha"
            ? [sectionRef("coverage-alpha", 0), citedToken]
            : [sectionRef("coverage-beta", 0)],
        },
        openItems: [],
      };
    }),
    relations: [],
  };
  const decoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: unitCatalog, text: JSON.stringify(reply) });
  assert.equal(decoded.ok, true, `the unit reply did not decode: ${JSON.stringify(decoded).slice(0, 600)}`);
  const unitAnswers = [{ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: decoded.value }];

  // ── the GLOBAL prompt, built from the DECODED answer (exactly what the runtime does) ──────────
  const synthPrompt = CA.compactSynthesisPrompt({ corpus, inputHash, units: unitAnswers });
  const synthHeader = headerOf(synthPrompt);
  const synthCatalog = CA.synthesisCatalogOf(corpus, inputHash, unitAnswers);

  WITNESS = { corpus, inputHash, unit, unitAnswers, citedToken, synthPrompt, synthHeader, synthCatalog, decoded };
  return WITNESS;
}

// ══ 1. THE CITED FACT IS PRINTED, AND EVERY UNIT CITATION RESOLVES ═════════════════════════════

test("1 ARM COVERED: a unit citing a fact beyond the prefix builds, and every citation resolves in the prompt's own catalog", () => {
  const w = witness();
  const family = w.synthHeader.facts?.families?.[0];
  assert.ok(family, "the global prompt printed no fact family");

  // ── (a) the cited fact is PRINTED (it was NOT before: the prefix stopped at FACT_PRINT_LIMIT) ──
  const printedIds = family.facts.map((fact) => fact.factId);
  assert.ok(
    printedIds.includes(CITED_FACT_ID),
    `the cited overflow fact ${JSON.stringify(CITED_FACT_ID)} is not printed (printed: ${printedIds.join(",")}) — a unit's citation has no token again`,
  );
  assert.ok(printedIds.indexOf(CITED_FACT_ID) > -1, "the cited fact is missing from the printed material");

  // ── (b) the CATALOG the same prompt printed binds a token for it ──────────────────────────────
  assert.equal(w.synthHeader.catalogDigest, w.synthCatalog.digest, "the prompt's printed catalogDigest is not this corpus's synthesis catalog");
  const factEntries = w.synthCatalog.facts.filter((entry) => entry.source === "goal" && entry.factId === CITED_FACT_ID);
  assert.equal(factEntries.length, 1, `the catalog bound ${factEntries.length} token(s) for the cited fact, not one`);

  // ── (c) EVERY citation of the unit's answer resolves against the digest the prompt printed ────
  const cited = evidenceValuesOf(w.synthHeader.units);
  assert.ok(cited.length >= 3, `the units block printed ${cited.length} evidence value(s); the unit answer cites 2 sections + 1 fact`);
  const kinds = new Set();
  for (const token of cited) {
    const resolved = RC.resolveReference(w.synthCatalog, token, {
      shardId: TP.TASK_SYNTHESIS_SHARD_ID,
      echoedDigest: w.synthHeader.catalogDigest,
      subject: "units[0].answer",
    });
    assert.equal(resolved.ok, true, `token ${JSON.stringify(token)} did not resolve in the prompt's own catalog: ${JSON.stringify(resolved).slice(0, 400)}`);
    kinds.add(resolved.value.kind);
    if (resolved.value.kind === "section") {
      const verified = RC.verifySectionEntry(resolved.value, w.corpus, "units[0].answer");
      assert.equal(verified.ok, true, `section token ${JSON.stringify(token)} no longer re-derives its frozen span`);
    }
  }
  assert.ok(kinds.has("fact"), "no FACT token survived the projection — the arm is not exercising the fact half at all");

  // ── (d) THE NEGATIVE CONTROL THAT MAKES THIS ARM NON-VACUOUS ─────────────────────────────────
  // The PREFIX-ONLY selection — the rule this task replaces — binds NO token for the same citation.
  // Read through the shipping `promptFactsOf` path (an EMPTY unit list ⇒ nothing is cited ⇒ prefix).
  const prefixOnly = TP.synthesisFactMaterial(w.corpus, []);
  const prefixIds = prefixOnly.families[0].facts.map((fact) => fact.factId);
  assert.ok(!prefixIds.includes(CITED_FACT_ID), "the prefix already carried the cited fact — this witness cannot observe the defect it exists for");
  assert.equal(prefixIds.length, LIMIT, `the prefix printed ${prefixIds.length} fact(s), not the family cap`);
});

// ══ 2. THE CAP WAS UNIONED, ⛔ NOT REMOVED ═════════════════════════════════════════════════════

test("2 ARM UNION-IS-BOUNDED: the uncited overflow fact is STILL truncated — the cap was unioned, not removed", () => {
  const w = witness();
  const family = w.synthHeader.facts.families[0];
  const printedIds = family.facts.map((fact) => fact.factId);

  // ── (a) EXACTLY one fact was added to the prefix ──────────────────────────────────────────────
  assert.equal(
    family.printed,
    LIMIT + 1,
    `the prompt printed ${family.printed} fact(s); the union is 「the ${LIMIT}-fact prefix ∪ the ONE cited overflow fact」`,
  );
  assert.equal(family.total, FAMILY_SIZE, "the family's OWN size stopped being printed — 「a page」 would read as 「the family」");

  // ── (b) the uncited overflow fact is ABSENT ───────────────────────────────────────────────────
  assert.ok(
    !printedIds.includes(UNCITED_FACT_ID),
    `${JSON.stringify(UNCITED_FACT_ID)} was printed although nobody cited it — the cap was removed, not unioned`,
  );
  // …and it is absent EVEN THOUGH it names a task of the answering unit, so the union is bounded by
  // 「a unit cited it」, ⛔ not by 「a unit COULD have cited it」 (which would print whole families).
  const fact = w.corpus.facts.byId.get(`goal:${UNCITED_FACT_ID}`);
  assert.ok(fact, "the witness corpus does not carry the uncited overflow fact");
  assert.deepEqual(fact.taskIds, ["coverage-beta"], "the uncited overflow fact must still name a task of the answering unit, or this arm proves the wrong bound");
  assert.equal(
    w.synthCatalog.facts.filter((entry) => entry.factId === UNCITED_FACT_ID).length,
    0,
    "the catalog bound a token for a fact the prompt did not print",
  );

  // ── (c) NOTHING of the prefix was dropped to make room ───────────────────────────────────────
  for (const id of PREFIX_IDS) {
    assert.ok(printedIds.includes(id), `the union DROPPED the prefix fact ${JSON.stringify(id)} — a union adds, it does not replace`);
  }
  // ── (d) and the list is still deterministically factId-sorted ────────────────────────────────
  assert.deepEqual([...printedIds].sort(), printedIds, "the printed facts are not in factId order — the order is part of the prompt's bytes");
});

// ══ 3. A FACT THE CORPUS DOES NOT CARRY IS STILL A NAMED REFUSAL ══════════════════════════════

test("3 ARM MISSING-FACT-NAMED: a citation of a fact absent from the corpus is refused by name, ⛔ never dropped", () => {
  const w = witness();
  // A decoded-answer-shaped citation of an `event` fact this corpus froze NOTHING of — the SHAPE of
  // the production refusal (`lifecycle-457a3a…`), but NOT merely truncated: no such fact exists.
  const missing = {
    evidenceId: "ev:event:lifecycle-00000000000000000000000000000000",
    locator: { workspaceScope: w.corpus.scope, source: "event", ref: "lifecycle-00000000000000000000000000000000", selector: null },
    spans: [{ start: 0, end: 7, rawHash: "0".repeat(64), excerpt: "lifecy", excerptHash: "0".repeat(64) }],
    observedAt: w.corpus.observedAt,
  };
  assert.equal(w.corpus.facts.byId.get(`event:${missing.locator.ref}`), undefined, "the witness corpus carries the fact this arm claims is missing");
  const answer = JSON.parse(JSON.stringify(w.decoded.value));
  answer.tasks[0].development.evidence.push(missing);
  const units = [{ unitId: w.unit.unitId, taskIds: [...w.unit.taskIds], answer }];

  const built = CA.compactSynthesisPromptResult({ corpus: w.corpus, inputHash: w.inputHash, units });
  assert.equal(built.ok, false, "a citation of a fact the corpus does not carry was PRINTED anyway");
  assert.equal(built.code, "answer-unit-evidence-unprintable", `the refusal is ${built.code}, not the named one`);
  assert.match(built.subject, /^units\[.*\]\.answer\.tasks\[0\]\.development\.evidence\[2\]$/, `the refusal does not name the citation: ${built.subject}`);
  assert.match(built.reason, /binds NO token/);

  // THE STRING ENTRY THE ANALYZER CALLS: it refuses, it does not print a prompt that silently lacks
  // the citation (硬规则 3b: 「dropped」 must never be readable as 「answered」).
  assert.throws(
    () => CA.compactSynthesisPrompt({ corpus: w.corpus, inputHash: w.inputHash, units }),
    (error) => error instanceof CA.CompactSynthesisPromptRefusal
      && error.refusal.code === "answer-unit-evidence-unprintable"
      && /^answer-unit-evidence-unprintable: /.test(error.message),
    "the shipping prompt builder neither refused by name nor threw the named refusal",
  );

  // THE CONTROL THAT MAKES ARM 3 NON-VACUOUS: the unit's OWN answer (which cites only objects this
  // corpus carries) still builds — so the refusal above is about the MISSING fact, not the build.
  const printable = CA.compactSynthesisPromptResult({ corpus: w.corpus, inputHash: w.inputHash, units: w.unitAnswers });
  assert.equal(printable.ok, true, `the unit's own answer did not build: ${JSON.stringify(printable).slice(0, 400)}`);
});
