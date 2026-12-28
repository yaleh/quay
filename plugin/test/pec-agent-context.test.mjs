// @test-group engine
// pec-agent-context.test.mjs — PEC-011: the context pack an agent receives when it takes over a
// subject.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// The pack's load-bearing claims are (a) every claim is traceable to a re-readable carrier or
// explicitly `proposed`, and (b) what the pack could not look at is NAMED rather than rendered as
// an empty answer. A test that only checked "a good pack validates" would pass against a pack that
// marks everything reachable without reading anything. So the fixtures here are real on-disk task
// files ingested through PEC-006's own adapters, and the assertions include the REFUSAL side: drift
// the cited text and the claim must fall out of `evidenced`; empty the unknown ledger of a partial
// pack and the validator must refuse; declare `evidenced` over an unreachable ref and it must be
// refused.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC1 (the AC command is green)                → "the AC command is green for the pec-011 segment"
//   AC2 (subject / evidence / residual / coverage / unknown / version; every claim traceable or
//        proposed)                                → tests 1, 2, 3
//   AC3 (no ClaudeCodeUI product code; external ownership + trigger documented)
//                                                → test 7 (ownership statements verbatim) + the
//                                                  checker's `no-consumer-product-code` arm
//   AC4 (unknown not omitted or fabricated; incomplete data still reports coverage)
//                                                → tests 4, 5
//   DoD 1 (this file: reachability, unknown, proposed, incomplete data) → tests 2, 3, 4
//   DoD 3 (doc states consumer interface + version policy) → test 7 (facts block + sections)
//
// Run: scripts/test.sh plugin/test/pec-agent-context.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as A from "../../packages/quay/src/semantic/graph/agent-context.ts";
import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import {
  REPO_ROOT,
  addClaim,
  addTask,
  addTheme,
  cleanupDecisionFixtures,
  makeWorkspace,
  parseFactsBlock,
  persist,
  standardWorkspace,
  tempRootFor,
} from "../../scripts/analysis/pec-011-012-agent-decision.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOC_PATH = path.resolve(HERE, "..", "..", "docs", "references", "pec-agent-context.md");
const AT = "2026-12-28T00:00:00.000Z";

after(() => cleanupDecisionFixtures());

function codesOf(validation) {
  return validation.issues.map((issue) => issue.code);
}

function assertRefused(pack, expectedCode, why) {
  const validation = A.validateAgentContext(pack);
  assert.equal(validation.ok, false, `${why}: the pack was ACCEPTED but must be refused`);
  assert.ok(codesOf(validation).includes(expectedCode), `${why}: expected ${expectedCode}, got ${codesOf(validation).join(",") || "(none)"}`);
}

// ── 1. STRUCTURE + VERSIONS (AC2) ───────────────────────────────────────────────────────────

test("a pack carries the subject, nodes/edges, evidence refs, residuals, coverage, unknown and the generator version", () => {
  const ws = standardWorkspace("test-structure");
  const pack = A.buildAgentContext({ root: ws.root, generatedAt: AT });

  for (const key of ["schema", "generatedAt", "generator", "scope", "subject", "themes", "nodes", "edges", "claims", "residuals", "evidence", "relations", "coverage", "unknown", "referenceSummary", "authority"]) {
    assert.ok(Object.prototype.hasOwnProperty.call(pack, key), `the pack is missing "${key}"`);
  }
  assert.equal(pack.schema, A.AGENT_CONTEXT_SCHEMA_VERSION);
  assert.equal(pack.generatedAt, AT, "the pack echoes the caller's instant verbatim (it must not read a clock)");
  assert.deepEqual(pack.generator.versions, A.AGENT_CONTEXT_VERSION_POINTERS);
  assert.equal(pack.generator.versions.contract, G.GRAPH_CONTRACT_VERSION, "the contract version is read, never re-typed");
  assert.equal(pack.generator.versions.store, S.GRAPH_STORE_SCHEMA_VERSION);
  assert.deepEqual(codesOf(A.validateAgentContext(pack)), [], "the standard pack must validate");

  assert.ok(pack.nodes.some((node) => node.id === "task:T-ALPHA"), "the task node is absent");
  assert.ok(pack.themes.some((theme) => theme.themeId === "theme-alpha"), "the theme is absent");
  assert.ok(pack.claims.length > 0, "the fixture's AC claims are absent");
  for (const claim of pack.claims) {
    for (const ref of claim.evidenceRefs) {
      assert.ok(
        pack.evidence.some((check) => check.locator === ref.locator),
        `claim ${claim.id} cites ${ref.locator} with no check row — an unchecked citation is not traceable`,
      );
    }
  }
  const summary = pack.referenceSummary;
  assert.equal(summary.total, pack.evidence.length);
  assert.equal(summary.reachable, pack.evidence.filter((check) => check.state === "reachable").length);
  assert.equal(summary.unreachable + summary.notEvaluated, pack.evidence.filter((check) => check.state !== "reachable").length);

  // JSON round-trip: the pack is data, not a class instance.
  const roundTrip = A.parseAgentContext(JSON.stringify(pack));
  assert.equal(roundTrip.ok, true);
  assert.deepEqual(roundTrip.pack, pack);

  // A pack from another version is refused rather than silently read.
  assertRefused({ ...structuredClone(pack), schema: "quay-pec-agent-context/v0" }, "CONTEXT_SCHEMA_UNSUPPORTED", "junk schema");
});

// ── 2. CLAIM BASIS (AC2 / DoD 1) ────────────────────────────────────────────────────────────

test("every claim is evidenced, unverified or proposed — and a declared basis is re-derived, never trusted", () => {
  const ws = standardWorkspace("test-basis");
  addClaim(ws, { claimId: "bare", text: "a model statement with no carrier at all" });
  addClaim(ws, {
    claimId: "elsewhere",
    text: "cites a carrier that is not in this workspace",
    evidenceRefs: [
      {
        kind: "task-section",
        taskId: "T-ELSEWHERE",
        section: "Acceptance Criteria",
        startLine: 1,
        endLine: 1,
        excerptHash: `sha256:${"0".repeat(64)}`,
        locator: "task:T-ELSEWHERE#Acceptance Criteria@L1-L1",
      },
    ],
  });
  persist(ws);
  const pack = A.buildAgentContext({ root: ws.root, evidenceRoot: ws.root, generatedAt: AT });
  const byId = new Map(pack.claims.map((claim) => [claim.id, claim]));

  const evidenced = pack.claims.filter((claim) => claim.basis === "evidenced");
  assert.ok(evidenced.length > 0, "the AC-line claims must be evidenced (their own line is the carrier)");
  assert.equal(byId.get("claim:bare")?.basis, "proposed", "a claim with NO refs is a hypothesis");
  assert.deepEqual(byId.get("claim:bare")?.evidenceRefs, [], "a proposed claim must not carry invented refs");
  assert.equal(
    byId.get("claim:elsewhere")?.basis,
    "unverified",
    "a claim whose only ref cannot be re-read is unverified — neither evidenced nor 'no evidence'",
  );
  assert.deepEqual(codesOf(A.validateAgentContext(pack)), []);

  // Declaring a stronger basis than the pack's own evidence implies is REFUSED.
  const stronger = structuredClone(pack);
  stronger.claims.find((claim) => claim.id === "claim:elsewhere").basis = "evidenced";
  assertRefused(stronger, "CONTEXT_CLAIM_BASIS_MISDECLARED", "evidenced over an unreachable ref");

  // The mirror direction: demoting a genuinely evidenced claim to proposed.
  const weaker = structuredClone(pack);
  weaker.claims.find((claim) => claim.basis === "evidenced").basis = "proposed";
  assertRefused(weaker, "CONTEXT_CLAIM_BASIS_MISDECLARED", "proposed while carrying reachable refs");

  // A claim whose citation has no check row is not traceable.
  const noCheck = structuredClone(pack);
  const locator = noCheck.claims.find((claim) => claim.basis === "evidenced").evidenceRefs[0].locator;
  noCheck.evidence = noCheck.evidence.filter((check) => check.locator !== locator);
  noCheck.referenceSummary = {
    total: noCheck.evidence.length,
    reachable: noCheck.evidence.filter((check) => check.state === "reachable").length,
    unreachable: noCheck.evidence.filter((check) => check.state === "unreachable").length,
    notEvaluated: noCheck.evidence.filter((check) => check.state === "not-evaluated").length,
  };
  assertRefused(noCheck, "CONTEXT_EVIDENCE_CHECK_MISSING", "a citation with no check row");
});

// ── 3. REFERENCE REACHABILITY + DRIFT (DoD 1) ───────────────────────────────────────────────

test("citations are re-read, and drift in the cited text drops the claim out of evidenced", () => {
  const ws = makeWorkspace("test-drift");
  addTask(ws, { taskId: "T-DRIFT", acLines: ["the line a claim cites"] });
  persist(ws);

  const before = A.buildAgentContext({ root: ws.root, evidenceRoot: ws.root, generatedAt: AT });
  const claim = before.claims.find((entry) => entry.basis === "evidenced");
  assert.ok(claim, "the fixture must produce at least one evidenced claim");
  const ref = claim.evidenceRefs.find((entry) => entry.kind === "task-section");
  assert.ok(ref, "the evidenced claim must cite a task section");
  const check = before.evidence.find((entry) => entry.locator === ref.locator);
  assert.equal(check.state, "reachable");
  assert.match(check.detail, /re-read/, "a reachable reading must say it re-read the carrier, not just assert it");

  // Re-read the extract independently (the same derivation the module documents) and re-hash it.
  const file = path.join(ws.root, "tasks", "T-DRIFT.md");
  const original = fs.readFileSync(file, "utf8");
  const lines = original.split(/\r?\n/);
  assert.equal(S.fingerprintOfText(lines[ref.startLine - 1]), ref.excerptHash, "the cited line's hash must match independently");

  // Drift the CITED line, not an unrelated tail.
  lines[ref.startLine - 1] = `${lines[ref.startLine - 1]} (edited)`;
  fs.writeFileSync(file, lines.join("\n"));
  const drilled = A.buildAgentContext({ root: ws.root, evidenceRoot: ws.root, generatedAt: AT });
  const drilledCheck = drilled.evidence.find((entry) => entry.locator === ref.locator);
  assert.equal(drilledCheck.state, "unreachable", "a citation whose text changed can no longer read as reachable");
  assert.match(drilledCheck.detail, /no longer matches|hashes differently/, "the reading must say what failed to match");
  assert.equal(
    drilled.claims.find((entry) => entry.id === claim.id).basis,
    "unverified",
    "the claim falls to unverified (refs exist, none re-readable) — it must not stay evidenced",
  );
  assert.equal(drilled.coverage.state !== "full", true, "coverage cannot stay full with an unreadable citation");
  assert.ok(
    drilled.unknown.some((item) => item.aspect === "evidence:unreachable" && item.item === ref.locator),
    "the unreadable citation must be named in the unknown ledger",
  );

  // Restoring the text restores the reading: the check carries no state between runs.
  fs.writeFileSync(file, original);
  const restored = A.buildAgentContext({ root: ws.root, evidenceRoot: ws.root, generatedAt: AT });
  assert.equal(restored.evidence.find((entry) => entry.locator === ref.locator).state, "reachable");
  assert.equal(restored.claims.find((entry) => entry.id === claim.id).basis, "evidenced");

  // A citation into a workspace we cannot look at is `not-evaluated`, never `reachable` — and a
  // `task-section` there is specifically "could not look", not "the text is gone".
  const elsewherePack = A.buildAgentContext({ root: ws.root, evidenceRoot: tempRootFor("drift-empty-evidence"), generatedAt: AT });
  assert.ok(elsewherePack.evidence.every((entry) => entry.state !== "reachable"), "no citation can be reachable from an evidence root with no carriers");
  assert.ok(
    elsewherePack.evidence.filter((entry) => entry.kind === "task-section").every((entry) => entry.state === "not-evaluated"),
    "a task file outside the evidence root means 'could not look', not 'the text is gone'",
  );
  assert.ok(
    elsewherePack.claims.every((claim) => claim.basis !== "evidenced"),
    "no claim may read as evidenced when its carriers are outside the evidence root",
  );
});

// ── 4. UNKNOWN + INCOMPLETE DATA (AC4 / DoD 1) ──────────────────────────────────────────────

test("incomplete data still yields an explicit coverage reading and a named unknown ledger", () => {
  // (a) no store at all
  const absent = A.buildAgentContext({ root: tempRootFor("test-absent"), generatedAt: AT });
  assert.equal(absent.coverage.state, "none");
  assert.equal(absent.relations.state, "missing", "no relation layer is not zero relations");
  assert.equal(absent.relations.count, null, "an unjudged relation count is not a number");
  assert.equal(absent.subject.state, "not-evaluated");
  assert.ok(absent.unknown.some((item) => item.aspect === "store"), "the missing store must be named");
  assert.deepEqual(codesOf(A.validateAgentContext(absent)), []);

  // (b) a store file that cannot be read
  const broken = tempRootFor("test-broken");
  fs.mkdirSync(path.join(broken, ".quay", "semantic-graph"), { recursive: true });
  fs.writeFileSync(S.storeFileFor(broken), "{ not json");
  const unreadable = A.buildAgentContext({ root: broken, generatedAt: AT });
  assert.equal(unreadable.coverage.state, "unknown", "'could not read the store' must not read as 'no store'");
  assert.equal(unreadable.relations.state, "unknown");
  assert.deepEqual(codesOf(A.validateAgentContext(unreadable)), []);

  // (c) a store that is fine but the requested subject is not in it
  const ws = standardWorkspace("test-scope");
  for (const [kind, query] of [
    ["theme", { themeId: "no-such-theme" }],
    ["task", { taskId: "NO-SUCH-TASK" }],
  ]) {
    const pack = A.buildAgentContext({ root: ws.root, scope: { kind, ...query }, generatedAt: AT });
    assert.equal(pack.subject.state, "unresolved", `a missing ${kind} is unresolved`);
    assert.equal(pack.coverage.state, "none");
    assert.equal(pack.relations.state, "out-of-coverage");
    assert.deepEqual([pack.nodes, pack.edges, pack.claims], [[], [], []], `a missing ${kind} must fabricate no rows`);
    assert.ok(pack.unknown.some((item) => item.aspect === "scope"));
    assert.deepEqual(codesOf(A.validateAgentContext(pack)), []);
  }

  // (d) nodes with no event instant are named, not dated by guesswork
  const timed = A.buildAgentContext({ root: ws.root, generatedAt: AT });
  assert.ok(timed.unknown.some((item) => item.aspect === "node:event-time"), "a task file carries no event instant — that must be named");

  // (e) the ledger cannot be emptied on a non-full pack, and a boolean cannot stand in for a state
  const partial = A.buildAgentContext({ root: ws.root, scope: { kind: "task", taskId: "T-ALPHA" }, generatedAt: AT });
  assert.notEqual(partial.coverage.state, "full");
  const emptied = structuredClone(partial);
  emptied.unknown = [];
  assertRefused(emptied, "CONTEXT_UNKNOWN_LEDGER_MISSING", "partial coverage with an empty ledger");
  const booleanState = structuredClone(partial);
  booleanState.relations.state = false;
  assertRefused(booleanState, "CONTEXT_BOOLEAN_STATE_NOT_ALLOWED", "a boolean relation state");
  const noLedger = structuredClone(partial);
  delete noLedger.unknown;
  assertRefused(noLedger, "CONTEXT_MISSING_FIELD", "no ledger at all");
});

// ── 5. THE FOUR-VALUED RELATION READING (AC4) ───────────────────────────────────────────────

test("a subject with no relations reads an explicit zero, not an omitted field", () => {
  const ws = makeWorkspace("test-zero");
  addTask(ws, { taskId: "T-ZERO", acLines: ["zero one"] });
  addTheme(ws, { themeId: "theme-bare", title: "Bare" });
  persist(ws);

  const pack = A.buildAgentContext({ root: ws.root, scope: { kind: "theme", themeId: "theme-bare" }, generatedAt: AT });
  assert.equal(pack.subject.state, "resolved", "the theme exists — the zero must be about a real subject");
  assert.equal(pack.relations.state, "evaluated", "an evaluated zero is a judgement, not an absence");
  assert.equal(pack.relations.count, 0, "the count must be an explicit 0");
  assert.deepEqual(pack.edges, []);
  assert.deepEqual(codesOf(A.validateAgentContext(pack)), []);

  const miscounted = structuredClone(pack);
  miscounted.relations.count = 1;
  assertRefused(miscounted, "CONTEXT_RELATION_READING_INVALID", "a count that disagrees with the edges");

  const carrying = structuredClone(pack);
  carrying.relations.state = "missing";
  carrying.relations.reason = "doctored";
  assertRefused(carrying, "CONTEXT_RELATION_READING_INVALID", "a non-evaluated state carrying a count");

  const omitted = structuredClone(pack);
  delete omitted.relations;
  assertRefused(omitted, "CONTEXT_MISSING_FIELD", "an omitted relation reading");
});

// ── 6. READ-ONLY + DETERMINISM (AC3) ───────────────────────────────────────────────────────

test("building a pack writes nothing and two builds are byte-identical", () => {
  const ws = standardWorkspace("test-readonly");
  const storeBefore = fs.readFileSync(S.storeFileFor(ws.root), "utf8");
  const tasksBefore = ws.taskIds.map((taskId) => fs.readFileSync(path.join(ws.root, "tasks", `${taskId}.md`), "utf8"));

  const first = A.buildAgentContext({ root: ws.root, generatedAt: AT });
  const second = A.buildAgentContext({ root: ws.root, generatedAt: AT });

  assert.equal(fs.readFileSync(S.storeFileFor(ws.root), "utf8"), storeBefore, "the store file changed");
  ws.taskIds.forEach((taskId, index) => {
    assert.equal(fs.readFileSync(path.join(ws.root, "tasks", `${taskId}.md`), "utf8"), tasksBefore[index], `tasks/${taskId}.md changed`);
  });
  assert.equal(JSON.stringify(first), JSON.stringify(second), "two builds over equal inputs differ (a clock or ordering leaked in)");
  assert.deepEqual(first.authority.writes, []);
  assert.equal(first.authority.mutatesTasks, false);
  assert.equal(first.authority.injectsIntoExternalSessions, false);

  const stuffed = structuredClone(first);
  stuffed.authority.mutatesTasks = true;
  assertRefused(stuffed, "CONTEXT_AUTHORITY_NOT_READ_ONLY", "a pack declaring write power");

  // The parameter that makes a pack reproducible is REQUIRED, not defaulted to a clock read.
  for (const [input, expected] of [
    [{ root: ws.root, generatedAt: "" }, "CONTEXT_GENERATED_AT_REQUIRED"],
    [{ root: ws.root, generatedAt: "2026-12-28" }, "CONTEXT_GENERATED_AT_INVALID"],
  ]) {
    assert.throws(
      () => A.buildAgentContext(input),
      (err) => err instanceof A.AgentContextError && err.code === expected,
      `expected ${expected}`,
    );
  }
});

// ── 7. DOC ↔ MODULE + EXTERNAL OWNERSHIP (AC3 / DoD 3) ─────────────────────────────────────

test("the doc's facts block equals the module's, and the external ownership is stated verbatim", () => {
  const markdown = fs.readFileSync(DOC_PATH, "utf8");
  const facts = parseFactsBlock(markdown, "agent-context-facts");
  assert.ok(facts, "the doc must carry an `agent-context-facts` block");
  assert.deepEqual(facts, { ...A.AGENT_CONTEXT_DOC_FACTS });

  // Consumer interface + version policy are prose a human reads: the doc must say both.
  for (const section of ["## 2. 入口", "## 8. 外部消费方", "## 9. 版本策略", "## 10. 错误码"]) {
    assert.ok(markdown.includes(section), `the doc is missing the "${section}" section`);
  }
  for (const statement of [
    A.AGENT_CONTEXT_CONSUMER.taskCreation,
    A.AGENT_CONTEXT_CONSUMER.trigger,
    A.AGENT_CONTEXT_CONSUMER.acceptanceResponsibility,
  ]) {
    assert.ok(markdown.includes(statement), `the doc does not carry the ownership statement verbatim: ${statement.slice(0, 50)}…`);
  }
  assert.equal(A.AGENT_CONTEXT_CONSUMER.blockingEdge, "none");
  for (const code of A.AGENT_CONTEXT_ERROR_CODES) assert.ok(markdown.includes(code), `the doc does not document ${code}`);
  for (const aspect of A.CONTEXT_UNKNOWN_ASPECTS) assert.ok(markdown.includes(aspect), `the doc does not document the unknown aspect ${aspect}`);
});

// ── 8. THE AC COMMAND ITSELF (AC1) ─────────────────────────────────────────────────────────

test("the AC command is green for the pec-011 segment, and the sibling segment is never borrowed green from this side", () => {
  const script = path.join(REPO_ROOT, "scripts", "analysis", "pec-011-012-agent-decision.mjs");
  const stdout = execFileSync(process.execPath, [script, "--check", "--segment", "pec-011", "--json"], { cwd: REPO_ROOT, encoding: "utf8" });
  const result = JSON.parse(stdout);
  assert.equal(result.verdict, "pass");
  assert.equal(result.exitCode, 0);
  assert.ok(result.segments.every((segment) => segment.arms.every((arm) => arm.state === "pass")), "every pec-011 arm must pass");

  // The sibling segment's verdict is READ, never assumed. PEC-011 must not be able to claim it —
  // so the assertions below hold in BOTH worlds: while PEC-012 is unlanded the whole run is
  // `not-evaluated` (exit 3, never 0), and once it has landed the run may only be all-pass (0) or
  // an honest not-evaluated (3) — never a failure that PEC-011's green would be hiding.
  const full = (() => {
    try {
      return { code: 0, stdout: execFileSync(process.execPath, [script, "--check", "--json"], { cwd: REPO_ROOT, encoding: "utf8" }) };
    } catch (err) {
      return { code: err.status, stdout: String(err.stdout ?? "") };
    }
  })();
  assert.ok([0, 3].includes(full.code), `the whole run must be all-pass (0) or honestly not-evaluated (3), got ${full.code}`);
  const fullResult = JSON.parse(full.stdout);
  const pec012 = fullResult.segments.find((segment) => segment.segment === "pec-012");
  assert.ok(pec012, "the pec-012 segment must be registered");
  assert.equal(pec012.arms.some((arm) => arm.state === "fail"), false, "a failed sibling arm is a real failure, not PEC-011's business to absorb");
  const anyNotPass = pec012.arms.some((arm) => arm.state !== "pass");
  assert.equal(full.code === 3, anyNotPass, "the run's exit code must agree with the sibling's own arms (3 ⟺ some arm is not a pass)");
});
