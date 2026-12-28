// @test-group product
// pec-status-assessment.test.mjs — PEC-007: done / accepted / open / blocked / unknown, both
// polarities kept, the conflict as its own value, and NOTHING closed by a judgement.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// The assessment's value is in properties that a happy path cannot show:
//   1. `done` is a BOARD FACT and `accepted` is an EXPLICIT ACT — the first never implies the second,
//   2. an acceptance nobody can re-read is not an acceptance, and an UNLOOKED acceptance is
//      `not-evaluated` rather than `no` (硬规则 6),
//   3. "no opposing evidence" only counts where the source is complete (coverage full) and where the
//      negative side was actually evaluated (claim layer evaluated) — 硬规则 5,
//   4. `unknown` is a real fifth word: no reading, an unreadable status word, an uncited acceptance,
//      an unreadable residual state all read `not-evaluated` instead of collapsing into done/open,
//   5. done ∧ open evidence is `done_with_open_evidence` — BOTH readings in one object, never a
//      choice between them,
//   6. the function is read-only: frozen input unchanged, residual states copied verbatim, no
//      closure invented, two runs byte-identical.
// The scenario fixtures come from `scripts/analysis/pec-006-007-residual-decision.mjs` (the same
// module the AC checker uses), so this file and the AC checker judge one scenario, not two.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC2 (done / accepted / open / blocked / unknown distinguished; both polarities kept; the
//        conflict has its own value)  → "a board done is not an acceptance" +
//                                        "both polarities survive one input…" +
//                                        "unknown is its own word…" +
//                                        "done plus open evidence is the conflict…"
//   AC3 (no path auto-closes a residual or writes a task status) → "the assessment is read-only…"
//   AC4 (ClaudeCodeUI: done but the user is still unsatisfied, linked to the requirement and to the
//        AC omission)                → "the ClaudeCodeUI regression…"
//   DoD (done≠accepted, both polarities, unknown, conflict)    → all of the above
//
// Run: scripts/test.sh plugin/test/pec-status-assessment.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as C from "../../packages/quay/src/semantic/graph/claim-residual.ts";
import * as A from "../../packages/quay/src/semantic/graph/status-assessment.ts";
import {
  CLAUDE_CODE_UI_REGRESSION,
  claudeCodeUiRegressionInput,
  claudeCodeUiSanitizedRefs,
  rereadTaskSectionRef,
} from "../../scripts/analysis/pec-006-007-residual-decision.mjs";

// ── HARNESS ────────────────────────────────────────────────────────────────────────────────────

/** A temp workspace root removed when the test finishes (the suite has a documented history of
 *  leaving thousands of test dirs behind, so cleanup is part of the test, not a habit). */
function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pec007-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function layer(options = {}) {
  const relations = Array.isArray(options.relations) ? options.relations : [];
  const coverage = options.coverage ?? { state: "full", scope: "workspace:pec-007-test", includedSources: ["tasks/"], excludedSources: [], note: null };
  const edgeCountsByKind = {};
  for (const kind of C.CLAIM_EDGE_KINDS) edgeCountsByKind[kind] = 0;
  for (const relation of relations) edgeCountsByKind[relation.kind] = (edgeCountsByKind[relation.kind] ?? 0) + 1;
  return {
    schema: C.CLAIM_LAYER_VERSION,
    graphId: "graph:pec-007-test",
    workspaceScope: "workspace:pec-007-test",
    nodeCounts: { goal: 1, claim: 0, evidence: 0, residual: 0 },
    relationCount: relations.length,
    relations: { state: options.relationState ?? "evaluated", relations, reason: options.relationReason ?? null },
    coverage,
    edgeCountsByKind,
    edgesWithoutEvidence: 0,
    contractInvalidEdges: 0,
  };
}

function edge(kind, from, to, evidenceRefs) {
  const built = C.buildClaimEdge({ kind, from, to, evidenceType: "model", evidenceRefs, assertedAt: "unknown", datePrecision: "unknown", note: `pec-007 test edge (${kind})` });
  assert.equal(built.state, "built", `${kind} ${from}->${to}: ${built.code ?? ""}`);
  return built.relation;
}

function statusRef() {
  return claudeCodeUiSanitizedRefs().status[0];
}

/** The control every derivation starts from: the board says done, the claim layer is evaluated and
 *  empty, nothing is open. */
function base(overrides = {}) {
  return {
    subject: { subjectId: "task:pec-007-fixture", kind: "task" },
    taskStatus: { taskId: "pec-007-fixture", status: "done", readFrom: "tasks/pec-007-fixture.md frontmatter", evidenceRefs: [statusRef()] },
    claimLayer: layer(),
    residuals: [],
    acceptances: [],
    adverseSignals: [],
    ...overrides,
  };
}

const ACCEPTANCE = Object.freeze({ decisionId: "decision-1", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: [statusRef()] });

// ── THE VOCABULARY ────────────────────────────────────────────────────────────────────────────

test("the vocabulary is closed: five dimensions plus a conflict state that is NOT one of them", () => {
  const described = A.describeStatusAssessment();
  assert.deepEqual([...described.dimensions], ["done", "accepted", "open", "blocked", "unknown"]);
  assert.deepEqual([...described.states], ["done", "accepted", "open", "blocked", "unknown", "done_with_open_evidence"]);
  assert.equal(described.states.includes(A.ASSESSMENT_CONFLICT_STATE), true);
  assert.equal(described.dimensions.includes(A.ASSESSMENT_CONFLICT_STATE), false);
  // Every claim-layer stance is mapped, and no unjudged stance can pass as support.
  assert.deepEqual(described.unmappedClaimEdgeKinds, []);
  assert.equal(described.claimStanceBearing.undetermined.polarity, "neutral");
  assert.equal(described.claimStanceBearing.qualifies.polarity, "neutral");
  assert.equal(described.claimStanceBearing.supports.polarity, "supporting");
  for (const kind of ["opposes", "refutes", "unresolved", "partially_resolved"]) assert.equal(described.claimStanceBearing[kind].polarity, "opposing", kind);
  // The declared write surface is empty (the assertion that it BEHAVES that way is the read-only test).
  assert.deepEqual(described.authority.writes, []);
});

// ── AC2: done ≠ accepted ─────────────────────────────────────────────────────────────────────

test("a board done is not an acceptance", () => {
  const done = A.assessStatus(base());
  assert.equal(done.state, "done");
  assert.equal(done.dimensions.done.value, "yes");
  assert.equal(done.dimensions.accepted.value, "no");
  assert.equal(done.conflict, false);
  assert.equal(done.dimensions.unknown.value, "no");

  // Positive control: the SAME input plus an explicit, cited acceptance reaches `accepted`.
  const accepted = A.assessStatus(base({ acceptances: [ACCEPTANCE] }));
  assert.equal(accepted.state, "accepted");
  assert.equal(accepted.dimensions.accepted.value, "yes");
});

test("an acceptance without re-readable evidence is not acceptance", () => {
  const uncited = A.assessStatus(base({ acceptances: [{ decisionId: "decision-uncited", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: [] }] }));
  assert.equal(uncited.dimensions.accepted.value, "no");
  assert.equal(uncited.state, "done");
  assert.ok(uncited.unevaluated.some((item) => item.aspect === "acceptance:decision-uncited"));

  // A ref that is not contract-valid is equally unusable.
  const malformed = A.assessStatus(base({ acceptances: [{ decisionId: "decision-malformed", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: [{ kind: "task-section", taskId: "x" }] }] }));
  assert.equal(malformed.dimensions.accepted.value, "no");
});

test("an unlooked acceptance is not-evaluated, not no (硬规则 6)", () => {
  const neverLooked = A.assessStatus(base({ acceptances: undefined }));
  assert.equal(neverLooked.dimensions.accepted.value, "not-evaluated");
  assert.equal(neverLooked.state, "done");
  assert.ok(neverLooked.unevaluated.some((item) => item.aspect === "acceptances"));
});

test("absence of opposing evidence only counts where the source is complete and evaluated", () => {
  const partial = A.assessStatus(base({ acceptances: [ACCEPTANCE], claimLayer: layer({ coverage: { state: "partial", scope: "s", includedSources: ["tasks/"], excludedSources: ["reports/"], note: null } }) }));
  assert.equal(partial.dimensions.accepted.value, "not-evaluated");
  assert.equal(partial.state, "done");

  const unevaluatedRelations = A.assessStatus(base({ acceptances: [ACCEPTANCE], claimLayer: layer({ relationState: "unknown", relationReason: "the store could not project a relation set" }) }));
  assert.equal(unevaluatedRelations.dimensions.accepted.value, "not-evaluated");
  assert.equal(unevaluatedRelations.state, "done");
});

// ── AC2: both polarities, and `unknown` as a real word ───────────────────────────────────────

test("both polarities survive one input, and an unjudged stance never becomes support", () => {
  const ref = statusRef();
  const relations = [
    edge("supports", "claim:c1", "goal:g", [ref]),
    edge("opposes", "claim:c2", "goal:g", [ref]),
    edge("qualifies", "claim:c3", "goal:g", [ref]),
    edge("refutes", "evidence:e1", "claim:c1", [ref]),
    edge("undetermined", "evidence:e2", "claim:c2", [ref]),
    edge("unresolved", "residual:r1", "goal:g", [ref]),
  ];
  const assessment = A.assessStatus(base({ claimLayer: layer({ relations }) }));

  assert.ok(assessment.evidence.supporting.length >= 1);
  assert.ok(assessment.evidence.opposing.length >= 3);
  assert.ok(assessment.evidence.neutral.length >= 2);
  for (const item of [...assessment.evidence.supporting, ...assessment.evidence.opposing, ...assessment.evidence.neutral]) {
    assert.ok(item.refs.length >= 1, `${item.source}/${item.detail} carries no refs`);
    assert.ok(A.ASSESSMENT_POLARITIES.includes(item.polarity));
    assert.ok(A.ASSESSMENT_EVIDENCE_SOURCES.includes(item.source));
  }
  const kinds = (items) => items.filter((item) => item.source === "claim-edge").map((item) => item.kind);
  assert.deepEqual(kinds(assessment.evidence.supporting), ["supports"]);
  assert.deepEqual(kinds(assessment.evidence.opposing).sort(), ["opposes", "refutes", "unresolved"]);
  assert.deepEqual(kinds(assessment.evidence.neutral).sort(), ["qualifies", "undetermined"]);
});

test("unknown is its own word: no reading / an unknown status word / no claim layer", () => {
  const noReading = A.assessStatus({ subject: { subjectId: "goal:g", kind: "goal" }, claimLayer: layer(), residuals: [], acceptances: [], adverseSignals: [] });
  assert.equal(noReading.state, "unknown");
  assert.equal(noReading.dimensions.done.value, "not-evaluated");
  assert.equal(noReading.dimensions.unknown.value, "yes");
  assert.ok(noReading.unevaluated.some((item) => item.aspect === "taskStatus"));

  const oddWord = A.assessStatus(base({ taskStatus: { taskId: "t", status: "probably-done", readFrom: "somewhere", evidenceRefs: [statusRef()] } }));
  assert.equal(oddWord.state, "unknown");
  assert.equal(oddWord.dimensions.done.value, "not-evaluated");
  assert.ok(oddWord.unevaluated.some((item) => /unknown task-status word/.test(item.reason)));

  const noLayer = A.assessStatus({ subject: { subjectId: "task:t", kind: "task" }, taskStatus: base().taskStatus, acceptances: [ACCEPTANCE], adverseSignals: [] });
  assert.equal(noLayer.dimensions.accepted.value, "not-evaluated");
  assert.equal(noLayer.state, "done");

  // A residual whose closure state cannot be read is neither open nor closed.
  const unreadable = A.assessStatus(base({ residuals: [{ residualId: "residual:odd", state: "maybe-open", description: "unreadable", category: null, evidenceRefs: [statusRef()] }], acceptances: [ACCEPTANCE] }));
  assert.equal(unreadable.residuals.counts.unknown, 1);
  assert.equal(unreadable.residuals.counts.open, 0);
  assert.equal(unreadable.dimensions.accepted.value, "not-evaluated");
  assert.equal(unreadable.state, "done");
});

test("blocked and open stay reachable and distinct from unknown", () => {
  const blocked = A.assessStatus(base({ taskStatus: { taskId: "t", status: "needs-human", readFrom: "frontmatter", evidenceRefs: [statusRef()] } }));
  assert.equal(blocked.state, "blocked");
  assert.equal(blocked.dimensions.blocked.value, "yes");

  const open = A.assessStatus(base({ taskStatus: { taskId: "t", status: "ready", readFrom: "frontmatter", evidenceRefs: [statusRef()] } }));
  assert.equal(open.state, "open");
  assert.equal(open.dimensions.open.value, "yes");
  assert.equal(open.dimensions.done.value, "no");
});

// ── AC2: the conflict ────────────────────────────────────────────────────────────────────────

test("done plus open evidence is the conflict, not a choice between them", () => {
  const openResidual = { residualId: "residual:open", state: "candidate", description: "the user is still waiting", category: null, evidenceRefs: [statusRef()] };
  const conflicted = A.assessStatus(base({ residuals: [openResidual] }));
  assert.equal(conflicted.state, A.ASSESSMENT_CONFLICT_STATE);
  assert.equal(conflicted.conflict, true);
  assert.equal(conflicted.dimensions.done.value, "yes");
  assert.equal(conflicted.dimensions.accepted.value, "no");
  assert.equal(conflicted.dimensions.open.value, "yes");

  // An adverse signal alone produces the same class of conflict.
  const bySignal = A.assessStatus(base({ adverseSignals: [{ signalId: "s1", kind: "user-dissatisfaction", detail: "still not satisfied", evidenceRefs: [statusRef()] }] }));
  assert.equal(bySignal.state, A.ASSESSMENT_CONFLICT_STATE);

  // An acceptance cannot outvote the open evidence.
  const contested = A.assessStatus(base({ residuals: [openResidual], acceptances: [ACCEPTANCE] }));
  assert.equal(contested.state, A.ASSESSMENT_CONFLICT_STATE);
  assert.equal(contested.dimensions.accepted.value, "no");
});

test("the conflict is not sticky: closing the gap drops it", () => {
  const closed = { residualId: "residual:closed", state: "closed", description: "closed by an explicit act", category: null, evidenceRefs: [statusRef()] };
  const control = A.assessStatus(base({ residuals: [closed] }));
  assert.equal(control.state, "done");
  assert.equal(control.conflict, false);
  assert.equal(control.residuals.counts.closed, 1);
  assert.equal(control.residuals.counts.open, 0);
});

// ── AC3: read-only ───────────────────────────────────────────────────────────────────────────

test("the assessment is read-only: frozen input, copied states, no closure invented", () => {
  const input = claudeCodeUiRegressionInput(claudeCodeUiSanitizedRefs());
  const before = JSON.stringify(input);
  const freeze = (value) => {
    if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
    for (const key of Object.keys(value)) freeze(value[key]);
    return Object.freeze(value);
  };
  freeze(input);

  const first = A.assessStatus(input);
  const second = A.assessStatus(input);

  assert.equal(JSON.stringify(input), before, "the input changed");
  assert.deepEqual(Object.keys(first), [...A.ASSESSMENT_OUTPUT_KEYS]);
  assert.equal(JSON.stringify(second), JSON.stringify(first), "two runs differ");
  // Residual states are copied through verbatim; nothing becomes closed.
  assert.equal(first.residuals.closed.length, 0);
  for (const residual of input.residuals) {
    const seen = [...first.residuals.open, ...first.residuals.closed, ...first.residuals.unknown].find((entry) => entry.residualId === residual.residualId);
    assert.ok(seen, `${residual.residualId} vanished`);
    assert.equal(seen.state, residual.state);
  }
  // Consumable by a projection (PEC-008): plain JSON, no functions, no class instances.
  assert.deepEqual(JSON.parse(JSON.stringify(first)), first);
  for (const forbidden of ["status", "taskStatus", "mutations", "writes", "close"]) assert.equal(Object.prototype.hasOwnProperty.call(first, forbidden), false, forbidden);
});

test("residual closure is decided in one place: an unreadable state is neither open nor closed", () => {
  assert.equal(C.residualClosureOf("candidate"), "open");
  assert.equal(C.residualClosureOf("confirmed"), "open");
  assert.equal(C.residualClosureOf("task-proposed"), "open");
  assert.equal(C.residualClosureOf("closed"), "closed");
  assert.equal(C.residualClosureOf("unknown"), "unknown");
  assert.equal(C.residualClosureOf("maybe-open"), "unknown");
});

// ── AC4: the ClaudeCodeUI regression ────────────────────────────────────────────────────────

test("the ClaudeCodeUI regression reads done-with-open-evidence and links the requirement and the AC omission", () => {
  const refs = claudeCodeUiSanitizedRefs();
  const assessment = A.assessStatus(claudeCodeUiRegressionInput(refs));

  assert.equal(assessment.state, A.ASSESSMENT_CONFLICT_STATE);
  assert.equal(assessment.dimensions.done.value, "yes");
  assert.equal(assessment.dimensions.accepted.value, "no");
  assert.equal(assessment.residuals.counts.open, 1);

  // The link AC4 asks for: the ORIGINAL requirement is carried with the subject…
  assert.equal(assessment.subject.requirementRefs.length, 2);
  for (const ref of assessment.subject.requirementRefs) assert.match(ref.locator, new RegExp(`task:${CLAUDE_CODE_UI_REGRESSION.fixTaskId}#`));
  // …and the two opposing evidence items name themselves (dissatisfaction vs AC omission).
  const adverse = assessment.evidence.opposing.filter((item) => item.source === "adverse-signal").map((item) => item.detail);
  assert.ok(adverse.some((detail) => detail.startsWith("user-dissatisfaction")), adverse.join(" | "));
  assert.ok(adverse.some((detail) => detail.startsWith("ac-omission")), adverse.join(" | "));

  // Positive control on the same scenario: an acceptance with the gap closed (and the unresolved
  // edge gone with it) reads accepted, so the conflict is the evidence and not a hard-wired answer.
  const settled = A.assessStatus({
    ...claudeCodeUiRegressionInput(refs),
    acceptances: [{ decisionId: "decision-accepted", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: refs.requirement }],
    claimLayer: layer({ coverage: { state: "full", scope: "claudecodeui tasks/", includedSources: [`tasks/${CLAUDE_CODE_UI_REGRESSION.doneTaskId}.md`], excludedSources: [], note: null } }),
    residuals: [],
    adverseSignals: [],
  });
  assert.equal(settled.state, "accepted");
});

test("the regression's evidence refs are re-readable where the real carrier exists", () => {
  const root = CLAUDE_CODE_UI_REGRESSION.defaultRoot;
  const refs = claudeCodeUiSanitizedRefs();
  const all = [...refs.requirement, ...refs.status, ...refs.dissatisfaction, ...refs.acOmission];
  if (!fs.existsSync(path.join(root, "tasks"))) {
    // The checkout is host-specific; the offline half above still judges the scenario. This half
    // reports honestly rather than pretending the carrier was read.
    assert.equal(all.every((ref) => typeof ref.locator === "string" && ref.locator.length > 0), true);
    return;
  }
  for (const ref of all) {
    const reread = rereadTaskSectionRef(root, ref);
    assert.equal(reread.ok, true, `${ref.locator}: ${reread.reason}`);
    assert.equal(S.fingerprintOfText(reread.excerpt), ref.excerptHash);
  }
});

// ── the store convenience path (what a projection will call) ─────────────────────────────────

test("assessStatusOfStore reads one store through the claim layer, without writing it", (t) => {
  const root = workspace(t);
  const created = S.createGraphStore({ root, workspaceScope: "workspace:pec-007-test", at: "2026-12-28T00:00:00.000Z" });
  assert.equal(created.state, "created");
  const ref = statusRef();
  const temporal = { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "pec-007 test node" };
  const slice = {
    nodes: [
      { id: "goal:AC-1", kind: "goal", label: "AC-1", attrs: { goalId: "AC-1", status: "declared" }, evidenceRefs: [ref], temporal },
      { id: "residual:r1", kind: "residual", label: "a gap", attrs: { description: "a gap", status: "candidate" }, evidenceRefs: [ref], temporal },
    ],
    relations: [],
    incomplete: [],
  };
  const outcome = S.ingestSlice(created.store, { sourceKey: "claim-layer:test", sourceFingerprint: S.fingerprintOfText("claim-layer:test"), slice, coverageScope: "claim-layer:test", at: "2026-12-28T00:00:01.000Z" });
  assert.equal(outcome.state, "applied", outcome.reason ?? "");
  const written = S.writeGraphStore(root, created.store, "2026-12-28T00:00:02.000Z");
  assert.notEqual(written.state, "failed");
  const read = S.readGraphStore(root);
  assert.equal(read.state, "ok");
  const before = JSON.stringify(read.store);

  const assessment = A.assessStatusOfStore({ store: read.store, subject: { subjectId: "goal:AC-1", kind: "goal" }, acceptances: [], adverseSignals: [] });
  assert.equal(assessment.residuals.counts.open, 1);
  assert.equal(assessment.dimensions.open.value, "yes");
  // No task-status reading in the store: the honest terminal word is `unknown`, not `done`.
  assert.equal(assessment.state, "unknown");
  assert.equal(JSON.stringify(read.store), before, "assessStatusOfStore wrote to the store");
});
