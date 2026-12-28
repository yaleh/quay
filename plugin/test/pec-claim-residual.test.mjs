// @test-group product
// pec-claim-residual.test.mjs — PEC-006: Goal / Claim / Evidence / Residual as one typed claim graph.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// The claim layer's value is in four properties, none of which is visible from the happy path:
//   1. the FOUR classes are storable through PEC-003's store and readable back by class,
//   2. an edge without a stance word is `undetermined`, and an edge without re-readable evidence is
//      REFUSED — never silently stored as `supports` / as a bare relation,
//   3. a model open item stays a candidate: reaching a `task_todo` requires a decision that NAMES it,
//   4. zero relations is a READING (`relationCount: 0` + an explicit state + coverage), not a
//      dropped field.
// Every test drives the real module (`packages/quay/src/semantic/graph/claim-residual.ts`). The fixtures
// come from `scripts/analysis/pec-006-007-residual-decision.mjs` so this file and the AC checker
// judge the SAME sample set — one definition of "a claim layer", not two.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC2 (four classes + support/oppose/unresolved edges storable, each edge with evidenceType +
//        evidenceRefs)              → "the four classes round-trip through the store" +
//                                       "every stance word round-trips" +
//                                       "an edge without evidence is refused" +
//                                       "an edge outside the matrix is refused"
//   AC3 (model open item ≠ residual ≠ task todo; 11 open items must not become 11 todos)
//                                   → "a model open item is not a task and cannot become one" +
//                                     "a decision that names no residual confirms nothing" +
//                                     "one explicit decision produces exactly one typed proposal"
//   AC4 (0-relation project returns relationCount: 0 + coverage, never an omitted field)
//                                   → "a claim layer with no asserted edges reads back as an
//                                      explicit zero" + "the explicit-zero reading is load-bearing"
//   DoD (positive/negative evidence, 0 relations, candidate-not-task)
//                                   → all of the above
//
// Run: scripts/test.sh plugin/test/pec-claim-residual.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as C from "../../packages/quay/src/semantic/graph/claim-residual.ts";
import {
  CLAIM_REPORT_FIXTURE,
  CLAIM_REPORT_FIXTURE_RUN_ID,
  CLAIM_TASK_FIXTURE,
  CLAIM_TASK_FIXTURE_ID,
  carriesExplicitRelationReading,
  edgeCarriesEvidence,
  isTaskTodo,
} from "../../scripts/analysis/pec-006-007-residual-decision.mjs";

// ── HARNESS ────────────────────────────────────────────────────────────────────────────────────

/** A temp workspace root removed when the test finishes (no /tmp accumulation — the suite has a
 *  documented history of leaving thousands of test dirs behind). */
function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pec006-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function store(t, label = "store") {
  const root = workspace(t);
  const created = S.createGraphStore({ root, workspaceScope: `workspace:${label}`, at: "2026-12-28T00:00:00.000Z" });
  assert.equal(created.state, "created");
  return { root, store: created.store };
}

function ingest(store, result, at = "2026-12-28T00:00:01.000Z") {
  const outcome = S.ingestSlice(store, {
    sourceKey: result.ledger.sourceKey,
    sourceFingerprint: S.fingerprintOfText(result.ledger.sourceKey),
    slice: result.slice,
    at,
  });
  assert.equal(outcome.state, "applied", `ingest of ${result.ledger.sourceKey}: ${outcome.reason ?? ""}`);
  return outcome;
}

const REF = {
  kind: "task-section",
  taskId: "gap-dup-helper",
  section: "verification",
  startLine: 51,
  endLine: 62,
  excerptHash: `sha256:${"a".repeat(64)}`,
  locator: "task:gap-dup-helper#verification@L51-L62",
};

function node(id, kind, attrs) {
  return { id, kind, label: id, attrs, evidenceRefs: [REF], temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "test" } };
}

// ── AC2: FOUR CLASSES + EDGES STORABLE AND RETRIEVABLE ──────────────────────────────────────

test("the four classes round-trip through the store", (t) => {
  const { store: graph } = store(t, "four-classes");
  ingest(graph, C.linkClaimsToGoal(C.sliceFromTaskClaimLayer({ text: CLAIM_TASK_FIXTURE, taskId: CLAIM_TASK_FIXTURE_ID }), { goalId: "AC-1091" }));
  ingest(graph, C.sliceFromReportClaimLayer({ report: CLAIM_REPORT_FIXTURE, reportRunId: CLAIM_REPORT_FIXTURE_RUN_ID }), "2026-12-28T00:00:02.000Z");

  const reading = C.readClaimLayer(graph);
  for (const entityClass of C.CLAIM_ENTITY_CLASSES) {
    assert.ok(reading.nodeCounts[entityClass] >= 1, `${entityClass} nodes should be stored (got ${reading.nodeCounts[entityClass]})`);
  }
  // Every class is a CONTRACT node kind: the store validated the rows on the way in, so a class the
  // contract did not know would have been refused instead of counted.
  for (const entityClass of C.CLAIM_ENTITY_CLASSES) assert.ok(G.GRAPH_NODE_KINDS.includes(entityClass));
  // The evidence node's natural key is the locator: two developments citing the same section are ONE
  // piece of evidence, not two.
  const evidenceIds = Object.keys(graph.nodes).filter((id) => id.startsWith("evidence:"));
  assert.equal(new Set(evidenceIds).size, evidenceIds.length);
  assert.equal(evidenceIds.length, 3, "the report fixture cites three DISTINCT sections (one is shared)");
});

test("every stance word round-trips, including undetermined", (t) => {
  const { store: graph } = store(t, "stances");
  const nodes = [
    node("claim:c1", "claim", { claimId: "c1", text: "the layer stores claims" }),
    node("claim:c2", "claim", { claimId: "c2", text: "the layer stores edges" }),
    node("goal:AC-1091", "goal", { goalId: "AC-1091" }),
    node("evidence:e1", "evidence", { evidenceId: "e1", summary: "a cited span" }),
    node("residual:r1", "residual", { description: "still open", status: "candidate" }),
  ];
  const wants = [
    ["supports", "claim:c1", "goal:AC-1091"],
    ["opposes", "claim:c2", "goal:AC-1091"],
    ["qualifies", "claim:c1", "goal:AC-1091"],
    ["refutes", "evidence:e1", "claim:c1"],
    ["undetermined", "evidence:e1", "claim:c2"],
    ["unresolved", "residual:r1", "claim:c2"],
    ["partially_resolved", "residual:r1", "goal:AC-1091"],
  ];
  const relations = wants.map(([kind, from, to]) => {
    const built = C.buildClaimEdge({ kind, from, to, evidenceType: "model", evidenceRefs: [REF], assertedAt: "unknown", datePrecision: "unknown", note: null });
    assert.equal(built.state, "built", `${kind} ${from}->${to} should build`);
    return built.relation;
  });
  const outcome = S.ingestSlice(graph, { sourceKey: "claim-layer:stances", sourceFingerprint: S.fingerprintOfText("stances"), slice: { nodes, relations, incomplete: [] } });
  assert.equal(outcome.state, "applied");

  const reading = C.readClaimLayer(graph);
  for (const [kind] of wants) assert.equal(reading.edgeCountsByKind[kind], 1, `${kind} should survive the round-trip`);
  assert.equal(reading.edgesWithoutEvidence, 0);
  assert.equal(reading.contractInvalidEdges, 0);
  for (const relation of reading.relations.relations) assert.ok(edgeCarriesEvidence(relation), `${relation.id} carries evidence`);
});

test("an edge without evidence is refused, in both directions", () => {
  const noRefs = C.buildClaimEdge({ kind: "supports", from: "evidence:e1", to: "claim:c1", evidenceType: "model", evidenceRefs: [], assertedAt: "unknown", datePrecision: "unknown", note: null });
  assert.equal(noRefs.state, "refused");
  assert.equal(noRefs.code, "CLAIM_EDGE_EVIDENCE_REQUIRED");

  const bogus = C.buildClaimEdge({ kind: "supports", from: "evidence:e1", to: "claim:c1", evidenceType: "verified", evidenceRefs: [REF], assertedAt: "unknown", datePrecision: "unknown", note: null });
  assert.equal(bogus.state, "refused");
  assert.equal(bogus.code, "CLAIM_EDGE_EVIDENCE_TYPE_REQUIRED");

  // An un-re-readable ref (a citation whose hash is not a hash) is evidence-shaped, not evidence.
  const unreadable = C.buildClaimEdge({
    kind: "refutes",
    from: "evidence:e1",
    to: "claim:c1",
    evidenceType: "model",
    evidenceRefs: [{ ...REF, excerptHash: "not-a-hash" }],
    assertedAt: "unknown",
    datePrecision: "unknown",
    note: null,
  });
  assert.equal(unreadable.state, "refused");
  assert.equal(unreadable.code, "CLAIM_EDGE_EVIDENCE_INVALID");
});

test("an edge outside the matrix is refused, and the stance cannot be guessed", () => {
  // evidence→goal skips the claim in the middle: the layer does not define that edge.
  const skip = C.buildClaimEdge({ kind: "supports", from: "evidence:e1", to: "goal:AC-1091", evidenceType: "mechanical", evidenceRefs: [REF], assertedAt: "unknown", datePrecision: "unknown", note: null });
  assert.equal(skip.state, "refused");
  assert.equal(skip.code, "CLAIM_EDGE_PAIR_ILLEGAL");

  // refutes is evidence→claim only; a claim does not "refute" a goal, it opposes it.
  const wrongWord = C.buildClaimEdge({ kind: "refutes", from: "claim:c1", to: "goal:AC-1091", evidenceType: "model", evidenceRefs: [REF], assertedAt: "unknown", datePrecision: "unknown", note: null });
  assert.equal(wrongWord.state, "refused");
  assert.equal(wrongWord.code, "CLAIM_EDGE_PAIR_ILLEGAL");

  // A word nobody declared is not carried through as an unknown kind.
  const invented = C.buildClaimEdge({ kind: "proves", from: "evidence:e1", to: "claim:c1", evidenceType: "model", evidenceRefs: [REF], assertedAt: "unknown", datePrecision: "unknown", note: null });
  assert.equal(invented.state, "refused");
  assert.equal(invented.code, "CLAIM_EDGE_KIND_UNKNOWN");
});

test("the real report's unstated stances are recorded as undetermined, never as support", () => {
  const report = C.sliceFromReportClaimLayer({ report: CLAIM_REPORT_FIXTURE, reportRunId: CLAIM_REPORT_FIXTURE_RUN_ID });
  const evidenceEdges = report.slice.relations.filter((relation) => relation.kind === "undetermined");
  assert.ok(evidenceEdges.length > 0, "the fixture cites evidence for its interpretations");
  // Nothing in the fixture states a stance, so nothing may claim one.
  for (const kind of ["supports", "refutes"]) {
    assert.equal(report.slice.relations.filter((relation) => relation.kind === kind).length, 0, `no ${kind} edge may be invented from an unstated stance`);
  }
  // The unresolved edges come from the open items' own `status`, which IS stated.
  const unresolved = report.slice.relations.filter((relation) => relation.kind === "unresolved");
  assert.equal(unresolved.length, 1, "one open item names a task the report also has a development for");
  assert.ok(unresolved[0].note.includes("pending-verification"));
});

// ── AC3: MODEL OPEN ITEM / RESIDUAL / TASK TODO ─────────────────────────────────────────────

test("a model open item is not a task and cannot become one", (t) => {
  const { store: graph } = store(t, "candidates");
  const { items } = C.modelOpenItemsOfReport(CLAIM_REPORT_FIXTURE);
  assert.equal(items.length, CLAIM_REPORT_FIXTURE.openItems.length);
  for (const item of items) {
    assert.equal(item.itemClass, "model_open_item");
    assert.equal(isTaskTodo(item), false);
    const refused = C.residualToTaskProposal(C.residualCandidateOf(item), null);
    assert.equal(refused.state, "refused");
    assert.equal(refused.code, "CLAIM_NO_CONFIRMATION");
  }

  // The graph stores residual NODES for them — and zero task nodes.
  ingest(graph, C.sliceFromReportClaimLayer({ report: CLAIM_REPORT_FIXTURE, reportRunId: CLAIM_REPORT_FIXTURE_RUN_ID }));
  assert.equal(Object.keys(graph.nodes).filter((id) => id.startsWith("task:")).length, 0);
  assert.equal(C.readClaimLayer(graph).nodeCounts.residual, items.length);
});

test("a decision that names no residual confirms nothing", () => {
  const candidate = C.residualCandidateOf(C.modelOpenItemsOfReport(CLAIM_REPORT_FIXTURE).items[0]);
  const blanket = C.residualToTaskProposal(candidate, {
    decisionId: "DEC-blanket",
    decidedBy: "human",
    decidedAt: "2026-12-28T00:00:00.000Z",
    residualIds: [],
    evidenceRefs: [REF],
  });
  assert.equal(blanket.state, "refused");
  assert.equal(blanket.code, "CLAIM_CONFIRMATION_INCOMPLETE");

  const wrong = C.residualToTaskProposal(candidate, {
    decisionId: "DEC-other",
    decidedBy: "human",
    decidedAt: "2026-12-28T00:00:00.000Z",
    residualIds: ["residual:open-someone-else"],
    evidenceRefs: [REF],
  });
  assert.equal(wrong.state, "refused");
  assert.equal(wrong.code, "CLAIM_CONFIRMATION_WRONG_RESIDUAL");
});

test("one explicit decision produces exactly one typed proposal, and only it can name a todo", () => {
  const { items } = C.modelOpenItemsOfReport(CLAIM_REPORT_FIXTURE);
  const candidate = C.residualCandidateOf(items[0]);
  const decision = {
    decisionId: "DEC-001",
    decidedBy: "human",
    decidedAt: "2026-12-28T00:00:00.000Z",
    residualIds: [candidate.residualId],
    evidenceRefs: [REF],
  };
  const proposed = C.residualToTaskProposal(candidate, decision);
  assert.equal(proposed.state, "proposed");
  assert.equal(proposed.proposal.itemClass, "task_proposal");
  assert.deepEqual(proposed.proposal.residualIds, [candidate.residualId]);

  // The gate is at RUNTIME, not only in the types: a plain-JS caller can pass anything.
  assert.equal(C.proposalToTaskTodoRef(items[0], "PEC-999").code, "CLAIM_NOT_A_PROPOSAL");
  assert.equal(C.proposalToTaskTodoRef(candidate, "PEC-999").code, "CLAIM_NOT_A_PROPOSAL");

  const todo = C.proposalToTaskTodoRef(proposed.proposal, "PEC-999");
  assert.equal(todo.state, "todo");
  assert.equal(todo.todo.itemClass, "task_todo");
  assert.equal(todo.todo.taskId, "PEC-999");
});

// ── AC4: ZERO RELATIONS IS A READING ────────────────────────────────────────────────────────

test("a claim layer with no asserted edges reads back as an explicit zero", (t) => {
  const { store: graph } = store(t, "zero");
  const slice = C.sliceFromTaskClaimLayer({ text: CLAIM_TASK_FIXTURE, taskId: CLAIM_TASK_FIXTURE_ID });
  assert.equal(slice.slice.relations.length, 0, "a task file asserts no claim→goal edge");
  ingest(graph, slice);

  const reading = C.readClaimLayer(graph);
  assert.equal(reading.relationCount, 0);
  assert.equal(reading.relations.state, "evaluated", "a claim layer WAS ingested: zero edges is a judgement, not 'not looked'");
  assert.deepEqual(reading.relations.relations, []);
  assert.ok(reading.coverage && typeof reading.coverage.state === "string", "coverage must be carried");
  assert.ok(carriesExplicitRelationReading(reading));
  assert.equal(reading.nodeCounts.claim, 4);
  assert.equal(reading.nodeCounts.goal, 1);

  // The counter can move: an explicit assertion yields one edge per claim, so "0" is not an adapter
  // that simply never emits edges.
  const linked = C.linkClaimsToGoal(slice, { goalId: "AC-1091" });
  assert.equal(linked.slice.relations.length, 4);
  assert.equal(slice.slice.relations.length, 0, "linkClaimsToGoal must not mutate the slice it was given");
});

test("a store with no claim layer at all reads as unknown, not as zero", (t) => {
  const { store: graph } = store(t, "empty");
  const reading = C.readClaimLayer(graph);
  assert.equal(reading.relationCount, 0);
  assert.equal(reading.relations.state, "unknown", "'never ingested' and 'judged zero' must be different values");
  assert.ok(reading.relations.reason);
  assert.ok(carriesExplicitRelationReading(reading), "even the unknown reading carries the field");
});

test("the explicit-zero reading is load-bearing", (t) => {
  const { store: graph } = store(t, "load-bearing");
  ingest(graph, C.sliceFromTaskClaimLayer({ text: CLAIM_TASK_FIXTURE, taskId: CLAIM_TASK_FIXTURE_ID }));
  const reading = C.readClaimLayer(graph);

  const noCount = { ...reading };
  delete noCount.relationCount;
  assert.equal(carriesExplicitRelationReading(noCount), false, "an omitted relationCount must fail the predicate");

  assert.equal(carriesExplicitRelationReading({ ...reading, coverage: undefined }), false, "an omitted coverage must fail the predicate");
  assert.equal(
    carriesExplicitRelationReading({ ...reading, relations: { ...reading.relations, state: false } }),
    false,
    "a boolean state must fail the predicate — false is not a state word",
  );
});
