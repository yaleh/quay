// @test-group engine
// pec-decision-proposal.test.mjs — PEC-012: a residual becomes a decision proposal, and a proposal
// becomes work only after an explicit, complete confirmation — never before, and never by accident.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// The two claims this layer makes are negative ones, and a test suite that only exercised the happy
// path would pass against a module that quietly created tasks: "a draft creates NOTHING" and
// "feedback never closes a residual" are properties about what does NOT happen. So every test here
// measures the absence on the real bytes — the tasks/ and goals/ tree digests before and after, the
// proposal store's `absent` reading, the caller's own store object — and every refusal is asserted by
// its OWN code, because "confirmation rejected" would not distinguish a missing operator from a
// missing reason.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC2 (proposal carries source residual / evidence / priority / risks / unknowns / state machine;
//        an unconfirmed proposal creates or activates no Goal/Task)   → tests 1, 2, 4
//   AC3 (a confirmation must carry operator / time / reason / action; any missing field is refused)
//                                                                     → test 2
//   AC4 (execution feedback writes the residual back and never closes it; no path auto-creates a
//        Goal)                                                        → tests 4, 5
//   DoD1 (this file: draft, confirmation, rejection, missing-field refusals, no auto write)
//                                                                     → tests 1-6
//   DoD2 (a real residual → draft, with the "task count unchanged" negative arm) → the shared
//        checker's `live-sample` arm (a fixture cannot be that measurement)
//   DoD3 (the doc states the Quay-lifecycle boundary)                  → test 7
//
// Run: scripts/test.sh plugin/test/pec-decision-proposal.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as D from "../../packages/quay/src/semantic/graph/decision-proposal.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import {
  REPO_ROOT,
  addResidual,
  addTask,
  cleanupDecisionFixtures,
  fileEvidenceRef,
  makeWorkspace,
  parseFactsBlock,
  persist,
  tempRootFor,
  treeDigest,
} from "../../scripts/analysis/pec-011-012-agent-decision.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOC_PATH = path.resolve(HERE, "..", "..", "docs", "references", "pec-decision-proposal.md");
const MODULE_PATH = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "graph", "decision-proposal.ts");
const AT = "2026-12-28T00:00:00.000Z";

after(() => cleanupDecisionFixtures());

const GOOD_CONFIRMATION = Object.freeze({
  operator: "operator@fixture",
  decidedAt: "2026-12-28T01:00:00.000Z",
  reason: "the open coverage gap blocks the review this proposal belongs to",
  action: "create-task",
});

/** One workspace, four residuals, one branch of `draftProposals()` each. */
function residualWorkspace(label) {
  const ws = makeWorkspace(label);
  addTask(ws, { taskId: "T-RS", acLines: ["the residual source task"] });
  const openRef = fileEvidenceRef(ws, "evidence/report.md", "the report says the coverage gap is still open\n");
  addResidual(ws, { residualId: "R-OPEN", description: "the coverage gap is still open", status: "candidate", category: "coverage", evidenceRefs: [openRef] });
  addResidual(ws, { residualId: "R-BARE", description: "a gap asserted with no carrier", status: "candidate" });
  addResidual(ws, { residualId: "R-CLOSED", description: "a gap already closed", status: "closed", evidenceRefs: [openRef] });
  addResidual(ws, { residualId: "R-WEIRD", description: "a gap with an unreadable closure word", status: "in-progress" });
  persist(ws);
  return ws;
}

function draftOf(ws, residualId = "residual:R-OPEN") {
  const drafted = D.draftProposals({ root: ws.root, generatedAt: AT });
  const proposal = drafted.store.proposals.find((entry) => entry.residual.id === residualId);
  assert.ok(proposal, `the fixture draft must contain ${residualId}`);
  return { drafted, proposal };
}

function confirmGood(ws) {
  const { drafted, proposal } = draftOf(ws);
  const confirmed = D.confirmProposal(drafted.store, proposal.proposalId, GOOD_CONFIRMATION);
  assert.equal(confirmed.state, "confirmed", `the fixture confirmation must be accepted: ${confirmed.state === "refused" ? confirmed.code : ""}`);
  return { ws, drafted, proposal, confirmed };
}

// ── 1. DRAFTING (AC2) ────────────────────────────────────────────────────────────────────────

test("open residuals draft; closed and unreadable-closure ones are skipped with distinct reasons; a draft writes nothing", () => {
  const ws = residualWorkspace("draft");
  const tasksBefore = treeDigest(ws.root, "tasks");
  const goalsBefore = treeDigest(ws.root, "goals");
  const storeBefore = fs.readFileSync(S.storeFileFor(ws.root), "utf8");

  const { drafted } = draftOf(ws);
  const ids = drafted.store.proposals.map((proposal) => proposal.residual.id);
  assert.deepEqual(ids.sort(), ["residual:R-BARE", "residual:R-OPEN"], "only the two OPEN residuals may draft");
  const skipped = Object.fromEntries(drafted.skipped.map((skip) => [skip.residualId, skip.reason]));
  assert.equal(skipped["residual:R-CLOSED"], "residual-closed", "a closed gap is not work");
  assert.equal(skipped["residual:R-WEIRD"], "closure-unknown", "an unreadable closure must not be drafted as an open gap");
  assert.equal(drafted.readings.drafted, 2);
  assert.equal(drafted.readings.closed, 1);
  assert.equal(drafted.readings.unknownClosure, 1);

  // The draft's CONTENT, field by field (AC2's list).
  const open = drafted.store.proposals.find((proposal) => proposal.residual.id === "residual:R-OPEN");
  assert.equal(open.itemClass, "decision_proposal");
  assert.equal(open.state, "draft");
  assert.equal(open.confirmation, null, "only confirmProposal() may attach a confirmation");
  assert.equal(open.rejection, null);
  assert.equal(open.residual.description, "the coverage gap is still open", "the source residual is carried, not paraphrased");
  assert.deepEqual(open.residual.closure, "open");
  assert.equal(open.evidence.reachable.length, 1, "the cited carrier is re-read by PEC-011 and reported here");
  assert.equal(open.evidence.unreachable.length, 0);
  assert.equal(open.priority.value, "P2");
  assert.equal(open.priority.basis, "category:coverage", "a priority must name the rule that produced it");
  assert.ok(open.risks.some((risk) => risk.startsWith("queue-cost:")), "the queue cost of a new task must be a recorded risk");
  assert.ok(open.risks.some((risk) => risk.startsWith("derived-priority:")), "a derived priority must say so in the risks");
  assert.deepEqual(open.unknowns, []);
  assert.equal(open.authority.createsTasks, false);
  assert.equal(open.authority.createsGoals, false);

  const bare = drafted.store.proposals.find((proposal) => proposal.residual.id === "residual:R-BARE");
  assert.ok(bare.risks.some((risk) => risk.startsWith("no-evidence:")), "a carrier-less residual must raise the no-evidence risk");
  assert.equal(bare.priority.value, "P3", "an unprioritised gap must not look urgent");

  // Determinism: no clock, no ordering leak.
  const again = D.draftProposals({ root: ws.root, generatedAt: AT });
  assert.equal(JSON.stringify(again.store), JSON.stringify(drafted.store));
  assert.throws(() => D.draftProposals({ root: ws.root, generatedAt: "" }), /PROPOSAL_GENERATED_AT_REQUIRED/);
  assert.throws(() => D.draftProposals({ root: ws.root, generatedAt: "2026-12-28" }), /PROPOSAL_GENERATED_AT_INVALID/);

  // THE NEGATIVE ARM: nothing was written anywhere.
  assert.equal(fs.readFileSync(S.storeFileFor(ws.root), "utf8"), storeBefore, "drafting must not touch the semantic graph store");
  assert.deepEqual(treeDigest(ws.root, "tasks"), tasksBefore, "drafting must not touch the tasks/ tree");
  assert.deepEqual(treeDigest(ws.root, "goals"), goalsBefore, "drafting must not touch the goals/ tree");
  assert.equal(D.readProposalStore(ws.root).state, "absent", "drafting must not persist the proposal store either");
});

// ── 2. CONFIRMATION (AC3) ───────────────────────────────────────────────────────────────────

test("a confirmation needs operator, time, reason and action — each missing field has its own refusal", () => {
  const ws = residualWorkspace("confirm");
  const { drafted, proposal } = draftOf(ws);
  const id = proposal.proposalId;
  const cases = [
    [null, "PROPOSAL_CONFIRMATION_MISSING"],
    ["not an object", "PROPOSAL_CONFIRMATION_MISSING"],
    [{ ...GOOD_CONFIRMATION, operator: "   " }, "PROPOSAL_CONFIRMATION_MISSING_OPERATOR"],
    [{ ...GOOD_CONFIRMATION, decidedAt: "yesterday" }, "PROPOSAL_CONFIRMATION_MISSING_TIME"],
    [{ ...GOOD_CONFIRMATION, reason: "" }, "PROPOSAL_CONFIRMATION_MISSING_REASON"],
    [{ ...GOOD_CONFIRMATION, reason: "ok" }, "PROPOSAL_CONFIRMATION_MISSING_REASON"],
    [{ ...GOOD_CONFIRMATION, action: "  " }, "PROPOSAL_CONFIRMATION_MISSING_ACTION"],
    [{ ...GOOD_CONFIRMATION, action: "delete-task" }, "PROPOSAL_CONFIRMATION_ACTION_UNKNOWN"],
  ];
  for (const [confirmation, expected] of cases) {
    const outcome = D.confirmProposal(drafted.store, id, confirmation);
    assert.equal(outcome.state, "refused", `expected a refusal for ${JSON.stringify(confirmation)}`);
    assert.equal(outcome.code, expected, `wrong code for ${JSON.stringify(confirmation)}`);
  }
  const unknownId = D.confirmProposal(drafted.store, "proposal:nope", GOOD_CONFIRMATION);
  assert.equal(unknownId.code, "PROPOSAL_UNKNOWN");

  // A complete record is accepted, immutably, and still creates nothing.
  const tasksBefore = treeDigest(ws.root, "tasks");
  const goalsBefore = treeDigest(ws.root, "goals");
  const snapshot = JSON.stringify(drafted.store);
  const confirmed = D.confirmProposal(drafted.store, id, GOOD_CONFIRMATION);
  assert.equal(confirmed.state, "confirmed");
  assert.equal(JSON.stringify(drafted.store), snapshot, "confirmProposal must not mutate the caller's store");
  const record = confirmed.proposal.confirmation;
  for (const field of D.CONFIRMATION_FIELDS) assert.ok(record[field], `the stored confirmation lost ${field}`);
  assert.equal(record.reason, GOOD_CONFIRMATION.reason);
  assert.deepEqual(treeDigest(ws.root, "tasks"), tasksBefore, "confirming is not creating");
  assert.deepEqual(treeDigest(ws.root, "goals"), goalsBefore);
  assert.equal(D.readProposalStore(ws.root).state, "absent", "confirming does not silently persist either");

  // A proposal over a residual that is not open cannot be confirmed — even if a caller doctors it.
  const doctored = structuredClone(drafted.store);
  doctored.proposals.find((entry) => entry.proposalId === id).residual.closure = "closed";
  const closed = D.confirmProposal(doctored, id, GOOD_CONFIRMATION);
  assert.equal(closed.code, "PROPOSAL_RESIDUAL_NOT_OPEN");
});

// ── 3. STATE MACHINE AND EXECUTION REQUESTS (AC2) ───────────────────────────────────────────

test("draft → confirmed|rejected only; a terminated proposal never re-opens; execution requests exist only after confirmation", () => {
  const ws = residualWorkspace("machine");
  const { drafted, proposal } = draftOf(ws);
  const id = proposal.proposalId;

  const early = D.executionRequestOf(drafted.store, id);
  assert.equal(early.code, "PROPOSAL_EXECUTION_REQUIRES_CONFIRMATION", "a draft must not be executable");

  const rejection = { operator: "operator@fixture", decidedAt: GOOD_CONFIRMATION.decidedAt, reason: "not worth a task this round" };
  assert.equal(D.rejectProposal(drafted.store, id, { decidedAt: GOOD_CONFIRMATION.decidedAt, reason: "no operator named" }).code, "PROPOSAL_CONFIRMATION_MISSING_OPERATOR");
  const rejected = D.rejectProposal(drafted.store, id, rejection);
  assert.equal(rejected.state, "rejected");
  assert.equal(rejected.proposal.confirmation, null, "a rejection is not a confirmation");
  assert.equal(rejected.proposal.rejection.reason, rejection.reason);
  assert.equal(D.confirmProposal(rejected.store, id, GOOD_CONFIRMATION).code, "PROPOSAL_STATE_TRANSITION_INVALID");
  assert.equal(D.rejectProposal(rejected.store, id, rejection).code, "PROPOSAL_STATE_TRANSITION_INVALID");
  assert.equal(D.executionRequestOf(rejected.store, id).code, "PROPOSAL_EXECUTION_REQUIRES_CONFIRMATION");

  const confirmed = D.confirmProposal(drafted.store, id, GOOD_CONFIRMATION);
  assert.equal(D.confirmProposal(confirmed.store, id, GOOD_CONFIRMATION).code, "PROPOSAL_STATE_TRANSITION_INVALID", "a second confirmation is not a stronger one");
  assert.equal(D.rejectProposal(confirmed.store, id, rejection).code, "PROPOSAL_STATE_TRANSITION_INVALID");

  const request = D.executionRequestOf(confirmed.store, id);
  assert.equal(request.state, "ready-to-execute");
  assert.equal(request.abi.verb, "task_write", "creation goes through the EXISTING task ABI");
  assert.equal(request.submittedByModule, false, "this module describes the call; it never submits it");
  assert.equal(request.abi.payload.status, "todo");
  assert.ok(String(request.abi.payload.body).includes(GOOD_CONFIRMATION.reason), "the task body carries the confirming reason");

  const activated = D.confirmProposal(drafted.store, id, { ...GOOD_CONFIRMATION, action: "activate-task" });
  assert.equal(D.executionRequestOf(activated.store, id).code, "PROPOSAL_EXECUTION_TARGET_REQUIRED");
  const withTarget = D.executionRequestOf(activated.store, id, { taskId: "T-RS" });
  assert.equal(withTarget.state, "ready-to-execute");
  assert.equal(withTarget.abi.verb, "lifecycle_promote", "activation goes through the EXISTING lifecycle verb");
});

// ── 4. NO AUTOMATIC WRITE OF ANY KIND (AC2 / AC4) ──────────────────────────────────────────

test("the module has no task/goal ABI call site, one derived write path, and no store may claim write authority", () => {
  const source = fs.readFileSync(MODULE_PATH, "utf8");
  for (const invocation of ["task_write(", "goal_write(", "lifecycle_promote(", "lifecycle_complete("]) {
    assert.equal(source.includes(invocation), false, `${invocation} must not be invoked by this module`);
  }
  assert.equal((source.match(/writeFileSync\(/g) ?? []).length, 1, "exactly one write call site");
  const writeBody = source.slice(source.indexOf("export function writeProposalStore"), source.indexOf("// ── VOCABULARY AS DATA"));
  assert.ok(writeBody.includes("proposalStoreFileFor(root)"), "the write path is DERIVED, never supplied by the caller");

  const fixture = confirmGood(residualWorkspace("no-write"));
  const tasksBefore = treeDigest(fixture.ws.root, "tasks");
  const goalsBefore = treeDigest(fixture.ws.root, "goals");
  D.executionRequestOf(fixture.confirmed.store, fixture.proposal.proposalId);
  D.recordExecutionFeedback(fixture.confirmed.store, { proposalId: fixture.proposal.proposalId, event: "task-created", taskId: "T-NEW" });
  assert.deepEqual(treeDigest(fixture.ws.root, "tasks"), tasksBefore, "a request plus a feedback record creates no task file");
  assert.deepEqual(treeDigest(fixture.ws.root, "goals"), goalsBefore, "and no goal file");

  // The property is enforced AT REST too: a document that records an execution on a draft, or that
  // claims write authority, is refused by the validator.
  const doctored = structuredClone(fixture.drafted.store);
  const draftOne = doctored.proposals.find((entry) => entry.state === "draft");
  draftOne.feedback.push({
    event: "task-created",
    at: AT,
    taskId: "T-NEW",
    note: null,
    residual: { residualId: draftOne.residual.id, stateBefore: "candidate", stateAfter: "task-proposed", closureBefore: "open", closureAfter: "open", autoClosed: false, closureCandidate: false, reason: "doctored" },
  });
  assert.ok(D.validateProposalStore(doctored).issues.some((issue) => issue.code === "PROPOSAL_EXECUTION_WITHOUT_CONFIRMATION"));
  const claiming = structuredClone(fixture.confirmed.store);
  claiming.authority.createsTasks = true;
  assert.ok(D.validateProposalStore(claiming).issues.some((issue) => issue.code === "PROPOSAL_AUTHORITY_OVERCLAIM"));
});

// ── 5. EXECUTION FEEDBACK NEVER CLOSES A RESIDUAL (AC4) ────────────────────────────────────

test("every execution event writes the residual back to task-proposed and leaves it open; closing is refused", () => {
  const ws = residualWorkspace("feedback");
  const { drafted, proposal } = draftOf(ws);
  const draftFeedback = D.recordExecutionFeedback(drafted.store, { proposalId: proposal.proposalId, event: "task-created", taskId: "T-X" });
  assert.equal(draftFeedback.code, "PROPOSAL_FEEDBACK_NOT_CONFIRMED", "execution without a decision is exactly what this layer forbids");

  const confirmed = D.confirmProposal(drafted.store, proposal.proposalId, GOOD_CONFIRMATION);
  let store = confirmed.store;
  const expectations = [
    ["task-created", false],
    ["task-activated", false],
    ["task-failed", false],
    ["task-completed", true],
  ];
  for (const [event, closureCandidate] of expectations) {
    const outcome = D.recordExecutionFeedback(store, { proposalId: proposal.proposalId, event, at: "2026-12-28T02:00:00.000Z", taskId: `T-${event}` });
    assert.equal(outcome.state, "recorded", `event ${event} must be recordable`);
    store = outcome.store;
    assert.equal(outcome.writeback.residualId, "residual:R-OPEN");
    assert.equal(outcome.writeback.stateAfter, "task-proposed");
    assert.equal(outcome.writeback.closureAfter, "open", `${event} must not close the residual`);
    assert.equal(outcome.writeback.autoClosed, false);
    assert.equal(outcome.writeback.closureCandidate, closureCandidate, `${event}: closure candidate must be ${closureCandidate}`);
  }
  const updated = store.proposals.find((entry) => entry.proposalId === proposal.proposalId);
  assert.equal(updated.feedback.length, expectations.length);
  assert.equal(updated.residual.closure, "open");
  assert.deepEqual(D.validateProposalStore(store).issues, [], "the honest post-feedback store must validate");

  assert.equal(D.recordExecutionFeedback(store, { proposalId: proposal.proposalId, event: "task-completed", closeResidual: true }).code, "PROPOSAL_RESIDUAL_AUTO_CLOSE_REFUSED");
  assert.equal(D.recordExecutionFeedback(store, { proposalId: proposal.proposalId, event: "task-vanished" }).code, "PROPOSAL_FEEDBACK_EVENT_UNKNOWN");
  assert.equal(D.recordExecutionFeedback(store, { proposalId: "proposal:nope", event: "task-created" }).code, "PROPOSAL_UNKNOWN");

  const doctored = structuredClone(store);
  doctored.proposals.find((entry) => entry.proposalId === proposal.proposalId).feedback[0].residual.closureAfter = "closed";
  assert.ok(D.validateProposalStore(doctored).issues.some((issue) => issue.code === "PROPOSAL_RESIDUAL_AUTO_CLOSED"));
});

// ── 6. THE PROPOSAL STORE (the one file) ───────────────────────────────────────────────────

test("the proposal store is the only thing written, its path is derived, and its reads are four-valued", () => {
  const root = tempRootFor("store");
  const ws = residualWorkspace("store-source");
  const { drafted } = draftOf(ws);
  const written = D.writeProposalStore(root, drafted.store);
  assert.equal(written.state, "written");
  assert.equal(written.filePath, path.join(root, D.PROPOSAL_STORE_LAYOUT.file), "the write lands exactly at the declared layout");
  assert.ok(fs.existsSync(written.filePath));
  assert.deepEqual(fs.readdirSync(root).sort(), [".quay"], "nothing else appears in the root");

  const read = D.readProposalStore(root);
  assert.equal(read.state, "ok");
  assert.deepEqual(read.store.proposals.map((proposal) => proposal.proposalId), drafted.store.proposals.map((proposal) => proposal.proposalId));

  const emptyRoot = tempRootFor("store-absent");
  assert.equal(D.readProposalStore(emptyRoot).state, "absent", "'no store yet' is not an error");
  fs.mkdirSync(path.join(emptyRoot, ".quay", "decision-proposals"), { recursive: true });
  fs.writeFileSync(path.join(emptyRoot, D.PROPOSAL_STORE_LAYOUT.file), "{ not json");
  assert.equal(D.readProposalStore(emptyRoot).state, "invalid", "'corrupt' must not share an output with 'absent'");

  // An invalid document is refused rather than persisted (the next reader would see a valid-looking file).
  const invalid = { ...structuredClone(drafted.store), schema: "quay-pec-decision-proposal/v0" };
  assert.equal(D.writeProposalStore(tempRootFor("store-invalid"), invalid).code, "PROPOSAL_STORE_INVALID");
  // A boolean in a state position is not a state.
  const booleanState = structuredClone(drafted.store);
  booleanState.proposals[0].state = false;
  assert.ok(D.validateProposalStore(booleanState).issues.some((issue) => issue.code === "PROPOSAL_BOOLEAN_STATE_NOT_ALLOWED"));
  // A duplicate id is refused.
  const duplicated = structuredClone(drafted.store);
  duplicated.proposals.push(structuredClone(duplicated.proposals[0]));
  assert.ok(D.validateProposalStore(duplicated).issues.some((issue) => issue.code === "PROPOSAL_DUPLICATE_ID"));
});

// ── 7. DOC + THE AC COMMAND (DoD3 / AC1) ───────────────────────────────────────────────────

test("the doc's facts block equals the module's, the lifecycle boundary is stated verbatim, and the AC command is green", () => {
  const markdown = fs.readFileSync(DOC_PATH, "utf8");
  const facts = parseFactsBlock(markdown, "decision-proposal-facts");
  assert.ok(facts, "the doc must carry a `decision-proposal-facts` block");
  assert.deepEqual(facts, { ...D.DECISION_PROPOSAL_DOC_FACTS });
  for (const code of D.PROPOSAL_ERROR_CODES) assert.ok(markdown.includes(code), `the doc must document ${code}`);
  for (const statement of Object.values(D.DECISION_PROPOSAL_BOUNDARY)) assert.ok(markdown.includes(statement), `the doc must carry the boundary statement verbatim: ${statement.slice(0, 50)}…`);

  const script = path.join(REPO_ROOT, "scripts", "analysis", "pec-011-012-agent-decision.mjs");
  // ⛔ TWO HONEST OUTCOMES, not one (measured 2026-12-29, red on every CI run for nine days):
  // the segment carries a `live-sample` arm whose carrier is a REAL report from another project on
  // the developer host (`PLANTUML_JS_ROOT`, default /home/yale/work/plantuml-js). A fresh CI
  // checkout has no such report, so the checker answers `not-evaluated` and exits 3 — which is the
  // CORRECT answer (硬规则 3b / its own arm states "a fixture is not a measurement"). Calling
  // `execFileSync` threw on that exit code and turned an honest absence into a red suite.
  // What must NOT be tolerated is an arm that FAILS, or a not-evaluated that spreads to any arm
  // other than the live sample: those are the readings that would let a real defect through.
  const proc = spawnSync(process.execPath, ["--experimental-strip-types", script, "--check", "--segment", "pec-012", "--json"], { cwd: REPO_ROOT, encoding: "utf8" });
  assert.notEqual(proc.stdout.trim(), "", `the checker must print its JSON on stdout (stderr=${proc.stderr})`);
  const result = JSON.parse(proc.stdout);
  assert.equal(result.segments.length, 1);
  const arms = result.segments[0].arms;
  assert.deepEqual(arms.filter((arm) => arm.state === "fail"), [], "NO pec-012 arm may FAIL — the only permitted non-pass is the live sample's absence");
  assert.equal(proc.status, result.exitCode, "the process exit code must be the one the checker reports");

  if (proc.status === 0) {
    // The developer-host arm: the real sample was present, so the whole segment is green.
    assert.equal(result.verdict, "pass");
    assert.ok(arms.every((arm) => arm.state === "pass"), "every pec-012 arm must pass when the live sample exists");
  } else {
    // The CI arm: absence of the real sample is the ONLY licensed reason to be short of green.
    assert.equal(proc.status, 3, `exit must be 0 (live sample present) or 3 (absent and honestly reported); got ${proc.status}`);
    assert.equal(result.verdict, "not-evaluated");
    const notEvaluated = arms.filter((arm) => arm.state === "not-evaluated");
    assert.deepEqual(notEvaluated.map((arm) => arm.name), ["pec-012:live-sample"], "the live sample is the ONLY arm allowed to be not-evaluated");
    assert.match(notEvaluated[0].detail, /no real task-history report/, `the not-evaluated arm must name its absent carrier; got: ${notEvaluated[0].detail}`);
  }
});
