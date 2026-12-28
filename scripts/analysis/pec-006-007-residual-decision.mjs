// pec-006-007-residual-decision.mjs — the SHARED, segmented checker for the PEC residual-decision
// track (PEC-006, PEC-007).
//
// ── WHY ONE SCRIPT FOR TWO TASKS ────────────────────────────────────────────────────────────────
// PEC-006 builds the Goal/Claim/Evidence/Residual layer and PEC-007 assesses it. Their ACs name the
// SAME command (`--check` with each task's segment green), because an assessment layer judged against
// a different fixture than the layer it reads would be able to pass while the layer it consumes is
// broken. One fixture set, one judge, two segments.
//
// ── THE SEGMENTS ────────────────────────────────────────────────────────────────────────────────
//   pec-006  the claim/residual layer (`packages/quay/src/semantic/graph/claim-residual.ts`).
//   pec-007  the status assessment ON TOP of it (`packages/quay/src/semantic/graph/status-assessment.ts`):
//            done / accepted / open / blocked / unknown, both polarities kept, conflict as its own
//            value, and the ClaudeCodeUI "done but the user is still unsatisfied" regression.
//
// ── EXIT CODES (stated, because "not evaluated" must not look like "passed" — 硬规则 3b) ────────
//   0  every blocking arm passed
//   1  at least one arm FAILED
//   3  no arm failed, but at least one blocking arm could not be evaluated (e.g. the real
//      plantuml-js report is absent on this host). 3 is NOT a pass: it says the judge could not look.
//      Arms that consume a host-specific checkout (the ClaudeCodeUI regression, the plantuml-js
//      report) declare `blocking: false` when that carrier is absent: they then report
//      not-evaluated WITHOUT turning the whole verdict into "could not look" — the same shape
//      pec-006's live-sample arm already uses.
//
// ── WHAT EACH ARM IS FOR (each one names the AC/DoD clause it mechanizes) ──────────────────────
//   surface           AC2  the four classes and the edge vocabulary exist, are IMPORTED from the
//                          contract (subset-checked, not restated), and describeClaimLayer() exposes
//                          the matrix as data.
//   no-redeclaration  AC2  no module re-declares the graph vocabulary (PEC-002's own scanner, reused),
//                          AND the claim layer imports the contract — judged on the RESOLVED target
//                          (import-graph-check's resolver), never on a specifier spelling, so a legal
//                          file move cannot turn this arm red. A contract module that the resolver
//                          cannot see is `target-missing`: its own value, not "the module violates".
//   four-classes      AC2  goal/claim/evidence/residual nodes are WRITTEN THROUGH PEC-003's store and
//                          READ BACK with per-class counts ≥ 1.
//   edge-evidence     AC2  every stored claim edge carries evidenceType + non-empty evidenceRefs, and
//                          the builder REFUSES an edge without them (both directions).
//   polarity          AC2  supports / opposes / qualifies / refutes / undetermined / unresolved /
//                          partially_resolved each round-trip; illegal (class, class, kind) triples
//                          are refused — including "evidence undocumented ⇒ supports" guesses.
//   candidate-not-task AC3 the REAL 11 open items stay 11 candidates and produce ZERO todos; a
//                          confirmation that names no residual, or the wrong one, is refused, and a
//                          correct one produces exactly ONE typed proposal (positive control, so the
//                          refusals above are not vacuous).
//   zero-relations    AC4  a real slice with a claim layer and no asserted edges reads back as
//                          `relationCount: 0` + an explicit `evaluated` reading + coverage — and the
//                          field is load-bearing (a reading without it fails the same predicate).
//   self-bite         —   four mutations each turn a predicate red, including the unmutated control.
//   live-sample       DoD  the REAL plantuml-js report + a REAL quay task file, ingested, with the
//                          claim/evidence/residual/goal readings printed.
//
//   ── pec-007 (the assessment layer) ──
//   vocabulary        AC2  six terminal states of which one is the CONFLICT (not a dimension), the
//                          five dimensions, the polarity/source sets, an EXHAUSTIVE stance→polarity
//                          table over the claim layer's edge kinds, and a fixed output key set.
//   done-not-accepted AC2  `done` is read from the board; `accepted` needs an explicit act with
//                          re-readable evidence AND an evaluated negative side. done≠accepted, and
//                          the accepted path is exercised (so "never accepted" cannot pass).
//   both-polarities   AC2  supporting / opposing / neutral come out of ONE input with their refs,
//                          and an `undetermined` stance never lands in `supporting`.
//   unknown           AC2  the fifth word is reachable and is NOT a synonym for done or open: no
//                          reading, an unreadable status word, an uncited acceptance, an unevaluated
//                          claim layer, an unreadable residual state — each reads `not-evaluated`.
//   conflict          AC2  done ∧ open evidence = `done_with_open_evidence`, with done=yes AND
//                          accepted=no in the same object; both halves are load-bearing (dropping
//                          either side leaves the conflict).
//   read-only         AC3  frozen input unchanged, residual states copied through (none invented as
//                          closed), two runs byte-identical, output JSON-round-trippable with exactly
//                          the declared keys and no writable field.
//   doc               DoD  the module HEADER itself carries the vocabulary and the NOT-AUTO-CLOSE
//                          constraint — the doc is an artifact the checker reads, not prose.
//   claudecodeui      AC4  the REAL ClaudeCodeUI regression: the done task's `status: done` line,
//                          the AC-omission line (`不改默认 filter…`), and the dissatisfaction line
//                          are re-read from the checkout, hashed, validated, and assessed →
//                          `done_with_open_evidence` linked to the original requirement.
//   live-residuals    DoD  the REAL plantuml-js report's 11 open items read as 11 OPEN residuals
//                          (not 0, not closed) through the real store, with a real goal assessed.
//
// Run: node scripts/analysis/pec-006-007-residual-decision.mjs --check [--segment pec-006|pec-007]

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as C from "../../packages/quay/src/semantic/graph/claim-residual.ts";
import * as A from "../../packages/quay/src/semantic/graph/status-assessment.ts";
import { findFieldRedefinitions } from "./pec-002-graph-contract.mjs";
// The repo's own import instrument — `extractImports` is position-anchored (a commented-out import
// is not an edge) and `resolveSpecifier` maps a relative specifier to a real node. Reused instead of
// a second regex: the defect this file repairs was a hand-rolled regex, and any hand-rolled
// replacement recovers the same class of bug one layout move later.
import { extractImports, gitLsFiles, resolveSpecifier } from "../../plugin/scripts/import-graph-check.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");

export const STATE = Object.freeze({ PASS: "pass", FAIL: "fail", NOT_EVALUATED: "not-evaluated" });

export const CLAIM_REL = "packages/quay/src/semantic/graph/claim-residual.ts";
/** The ONE point where this checker couples to code LAYOUT. A file move must update this line and
 *  nothing else; if it does not, the arm reports `target-missing` (see judgeContractImport). */
export const CONTRACT_REL = "packages/quay/src/semantic/graph/contract/graph-contract.ts";
const DEFAULT_PLANTUML_ROOT = process.env.PLANTUML_JS_ROOT || "/home/yale/work/plantuml-js";
const PLANTUML_RUN_ID = "run-20261227T232252Z-a03121";
const DEFAULT_PLANTUML_REPORT = path.join(DEFAULT_PLANTUML_ROOT, ".quay", "task-history-reports", PLANTUML_RUN_ID, "report.json");
const REAL_TASK_REL = "tasks/PEC-006.md";

// ── FIXTURES (exported, so plugin/test/pec-claim-residual.test.mjs judges the SAME shapes) ─────

const H = (ch) => `sha256:${String(ch).repeat(64)}`;

/**
 * A small but STRUCTURALLY REAL claim-layer source: it carries the exact key names the real report
 * uses (`developments[].interpretation`, `developments[].evidence[].excerptHash`,
 * `openItems[].question`, `openItems[].status`, `openItems[].evidenceRefs`) so the adapter is
 * exercised on the real shape instead of on a shape invented here.
 *
 * Two developments over two tasks (one cited section SHARED, which is what proves the evidence node
 * is deduped by locator), two open items (one of which names a task no development covers, so the
 * "unresolved edge omitted and recorded" path is exercised too).
 */
export const CLAIM_REPORT_FIXTURE = Object.freeze({
  schema: "quay-task-history-report/v1",
  schemaVersion: "1",
  generatedAt: "2026-12-27T23:22:52.000Z",
  developments: [
    {
      id: "dev-aaaa1111",
      themeId: "theme-aaaa",
      taskId: "gap-dup-helper",
      at: "2026-12-23T11:27:55.058Z",
      interpretation: "Duplication confirmed (grep count 3); the fix extracts scripts/chrome.mjs.",
      evidence: [
        { taskId: "gap-dup-helper", section: "verification", startLine: 51, endLine: 62, excerptHash: H("a") },
        { taskId: "gap-dup-helper", section: "section-requested-action", startLine: 34, endLine: 35, excerptHash: H("b") },
      ],
    },
    {
      id: "dev-bbbb2222",
      themeId: "theme-aaaa",
      taskId: "gap-tolerance",
      at: "2026-12-24T09:00:00.000Z",
      interpretation: "Two divergent tolerances are one predicate after extraction.",
      evidence: [
        // The SAME section as dev-aaaa1111's first ref: one evidence node, two claims.
        { taskId: "gap-dup-helper", section: "verification", startLine: 51, endLine: 62, excerptHash: H("a") },
      ],
    },
  ],
  openItems: [
    {
      id: "open-1111111111",
      category: "needs-human-verification",
      status: "pending-verification",
      taskIds: ["gap-dup-helper"],
      question: "Has the effect prediction been confirmed by later routine records?",
      reason: "The verification section reports immediate post-fix readings only.",
      source: "semantic",
      evidenceRefs: [{ taskId: "gap-dup-helper", section: "verification", startLine: 51, endLine: 62, excerptHash: H("a") }],
    },
    {
      id: "open-2222222222",
      category: "scope",
      status: "pending-verification",
      taskIds: ["gap-not-in-developments"],
      question: "Does this finding apply outside the architecture-analysis routine?",
      reason: "Only one routine was sampled.",
      source: "semantic",
      evidenceRefs: [{ taskId: "gap-not-in-developments", section: "summary", startLine: 3, endLine: 5, excerptHash: H("c") }],
    },
  ],
});
export const CLAIM_REPORT_FIXTURE_RUN_ID = "run-fixture-claim-layer";
export const CLAIM_REPORT_FIXTURE_KEY = `claim-layer:report:${CLAIM_REPORT_FIXTURE_RUN_ID}`;

/** A real-shaped task body: a goal declaration, four ACs (two ticked), and NO evidence section — the
 *  zero-relation carrier. Line numbers are meaningful only to the adapter, which measures them. */
export const CLAIM_TASK_FIXTURE = `---
id: PEC-TEST
title: fixture task
status: ready
goal_ac: AC-1091
---

## Proposal

Some proposal text.

## Acceptance Criteria

- [x] first claim: the layer stores four classes
- [ ] second claim: every edge carries evidence
- [x] third claim: a model open item is not a todo
- [ ] fourth claim: zero relations is a reading

## Definition of Done

- [ ] a test covers it
`;
export const CLAIM_TASK_FIXTURE_ID = "PEC-TEST";

// ── THE PREDICATES THE ARMS AND THE SELF-BITE SHARE ─────────────────────────────────────────

/** AC4, as one predicate: the reading must CARRY the relation count, the reading state and the
 *  coverage. An omitted key fails; a present zero passes. */
export function carriesExplicitRelationReading(reading) {
  if (!reading || typeof reading !== "object") return false;
  if (!Object.prototype.hasOwnProperty.call(reading, "relationCount")) return false;
  if (typeof reading.relationCount !== "number") return false;
  const relations = reading.relations;
  if (!relations || typeof relations !== "object" || typeof relations.state !== "string" || !Array.isArray(relations.relations)) return false;
  if (typeof relations.state === "string" && !(G.RELATION_STATES || []).includes(relations.state)) return false;
  const coverage = reading.coverage;
  if (!coverage || typeof coverage !== "object" || typeof coverage.state !== "string") return false;
  return Array.isArray(coverage.includedSources) && Array.isArray(coverage.excludedSources);
}

/** AC2, as one predicate: an edge is an assertion only if it says HOW it was asserted and WHAT it can
 *  be re-read from. */
export function edgeCarriesEvidence(relation) {
  if (!relation || typeof relation !== "object") return false;
  if (!G.EVIDENCE_TYPES.includes(relation.evidenceType)) return false;
  return Array.isArray(relation.evidenceRefs) && relation.evidenceRefs.length > 0;
}

/** AC3, as one predicate: a model open item / candidate is NOT a todo, and `task_todo` can only be
 *  reached through a proposal. */
export function isTaskTodo(item) {
  return !!item && typeof item === "object" && item.itemClass === "task_todo";
}

// ── HELPERS ─────────────────────────────────────────────────────────────────────────────────

const TEMP_ROOTS = [];
function tempRoot(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pec006-${label}-`));
  TEMP_ROOTS.push(root);
  return root;
}
function cleanup() {
  for (const root of TEMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* a temp dir we cannot remove is not a verdict */
    }
  }
  TEMP_ROOTS.length = 0;
}

/** A store with the FIXTURE claim layer ingested — the base every arm builds on. */
function fixtureStore(label) {
  const root = tempRoot(label);
  const created = S.createGraphStore({ root, workspaceScope: "workspace:claim-fixture", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") throw new Error(`createGraphStore → ${created.state}`);
  return { root, store: created.store };
}

function ingestClaimLayer(store, result, fingerprintSeed, at) {
  const fingerprint = S.fingerprintOfText(`${result.ledger.sourceKey}|${fingerprintSeed}`);
  const outcome = S.ingestSlice(store, {
    sourceKey: result.ledger.sourceKey,
    sourceFingerprint: fingerprint,
    slice: result.slice,
    coverageScope: result.ledger.sourceKey,
    at,
  });
  if (outcome.state !== "applied" && outcome.state !== "unchanged") {
    throw new Error(`ingestSlice(${result.ledger.sourceKey}) → ${outcome.state}: ${outcome.reason ?? ""}`);
  }
  return outcome;
}

function reportFixtureSlice() {
  return C.sliceFromReportClaimLayer({ report: CLAIM_REPORT_FIXTURE, reportRunId: CLAIM_REPORT_FIXTURE_RUN_ID });
}

function taskFixtureSlice() {
  return C.sliceFromTaskClaimLayer({ text: CLAIM_TASK_FIXTURE, taskId: CLAIM_TASK_FIXTURE_ID });
}

function arm(name, fn) {
  const started = Date.now();
  try {
    const ran = fn();
    return { name, state: ran.state, detail: ran.detail, blocking: ran.blocking, ms: Date.now() - started };
  } catch (err) {
    return { name, state: STATE.FAIL, detail: `arm threw: ${(err && err.stack) || err}`, ms: Date.now() - started };
  }
}

// ── ARMS ────────────────────────────────────────────────────────────────────────────────────

function armSurface() {
  const problems = [];
  const described = C.describeClaimLayer();

  const required = [
    "CLAIM_ENTITY_CLASSES",
    "CLAIM_EDGE_KINDS",
    "CLAIM_EDGE_MATRIX",
    "CLAIM_LAYER_ERROR_CODES",
    "RESIDUAL_STATES",
    "OPEN_ITEM_CLASSES",
    "buildClaimEdge",
    "claimEdgeVerdict",
    "nodeClassOf",
    "sliceFromReportClaimLayer",
    "sliceFromTaskClaimLayer",
    "linkClaimsToGoal",
    "modelOpenItemsOfReport",
    "residualCandidateOf",
    "residualToTaskProposal",
    "proposalToTaskTodoRef",
    "readClaimLayer",
    "describeClaimLayer",
  ];
  for (const symbol of required) if (!(symbol in C)) problems.push(`missing export "${symbol}"`);

  // The four classes must be CONTRACT node kinds — a class the store would reject at write time is
  // not a class, it is a promise.
  for (const entityClass of ["goal", "claim", "evidence", "residual"]) {
    if (!C.CLAIM_ENTITY_CLASSES.includes(entityClass)) problems.push(`claim class "${entityClass}" missing from CLAIM_ENTITY_CLASSES`);
    if (!G.GRAPH_NODE_KINDS.includes(entityClass)) problems.push(`claim class "${entityClass}" is not a GRAPH_NODE_KINDS member`);
  }
  if (described.nodeKindsOutsideContract.length > 0) problems.push(`classes outside the contract: ${described.nodeKindsOutsideContract.join(",")}`);

  // The stance words the AC names, each a CONTRACT relation kind.
  for (const kind of ["supports", "opposes", "qualifies", "refutes", "undetermined", "unresolved", "partially_resolved"]) {
    if (!C.CLAIM_EDGE_KINDS.includes(kind)) problems.push(`edge kind "${kind}" missing from CLAIM_EDGE_KINDS`);
    if (!G.GRAPH_RELATION_KINDS.includes(kind)) problems.push(`edge kind "${kind}" is not a GRAPH_RELATION_KINDS member`);
  }
  if (described.edgeKindsOutsideContract.length > 0) problems.push(`edge kinds outside the contract: ${described.edgeKindsOutsideContract.join(",")}`);

  // The matrix must only mention classes and kinds that exist, and must cover every pair the AC
  // names. A matrix key pointing at a class nobody defined would be a typo the arms never see.
  const knownClasses = new Set(C.CLAIM_ENTITY_CLASSES);
  for (const [pair, kinds] of Object.entries(C.CLAIM_EDGE_MATRIX)) {
    const [from, to] = pair.split("->");
    if (!knownClasses.has(from) || !knownClasses.has(to)) problems.push(`matrix pair "${pair}" names an undefined class`);
    if (!Array.isArray(kinds) || kinds.length === 0) problems.push(`matrix pair "${pair}" allows nothing`);
    for (const kind of kinds || []) if (!C.CLAIM_EDGE_KINDS.includes(kind)) problems.push(`matrix pair "${pair}" allows non-claim kind "${kind}"`);
  }
  for (const pair of ["claim->goal", "evidence->claim", "residual->claim", "residual->goal"]) {
    if (!C.CLAIM_EDGE_MATRIX[pair]) problems.push(`matrix is missing the AC-named pair "${pair}"`);
  }
  if (!C.CLAIM_EDGE_MATRIX["evidence->claim"].includes("undetermined")) {
    problems.push('evidence->claim must allow "undetermined": a stance nobody judged cannot be forced into supports/refutes');
  }
  // The three separated types must be distinguishable at the JSON boundary.
  for (const itemClass of ["model_open_item", "residual_candidate", "task_proposal", "task_todo"]) {
    if (!C.OPEN_ITEM_CLASSES.includes(itemClass)) problems.push(`open-item class "${itemClass}" missing`);
  }

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `version=${described.version} classes=${described.entityClasses.join("|")} edgeKinds=${described.edgeKinds.join("|")} pairs=${Object.keys(described.matrix).length} errorCodes=${described.errorCodes.length}`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armNoRedeclaration() {
  // Reuse PEC-002's scanner rather than a second copy of the rule. It flags a module that declares
  // the graph vocabulary again (a second source of truth) — the layer must IMPORT it.
  const findings = findFieldRedefinitions(REPO_ROOT, [
    "scripts/analysis/pec-002-graph-contract.mjs",
    "scripts/analysis/pec-006-007-residual-decision.mjs",
  ]);
  const mine = findings.filter((finding) => finding.file === CLAIM_REL || finding.file === CONTRACT_REL);
  if (mine.length > 0) {
    return {
      state: STATE.FAIL,
      detail: `redefinition in ${mine.map((f) => `${f.file}(${f.kind}:${f.detail})`).join(", ")} — the claim layer must import the graph vocabulary, not restate it`,
    };
  }
  // A file-scope import of the contract is the positive half: the layer's words come from there.
  const source = fs.readFileSync(path.join(REPO_ROOT, CLAIM_REL), "utf8");
  let nodes;
  try {
    nodes = gitLsFiles(REPO_ROOT);
  } catch (err) {
    // "could not enumerate the modules" is its own reading (硬规则 3b): without the node set every
    // specifier resolves to null and the arm would report "does not import" — a false red.
    return { state: STATE.NOT_EVALUATED, detail: `cannot enumerate repo modules (${err && err.message}) — the import target could not be resolved, so this arm did not look` };
  }
  const judged = judgeContractImport({ source, nodes, targetExists: fs.existsSync(path.join(REPO_ROOT, CONTRACT_REL)) });
  return { state: judged.state, detail: `redefinitions=${findings.length} (none in the claim layer or the contract); ${judged.detail}` };
}

/**
 * Resolve a module's relative imports to repo-relative node ids. The comparison is on the RESOLVED
 * TARGET, never on the specifier's spelling: `./contract/graph-contract.ts` and
 * `./contract/graph-contract.js` name the same node, and a literal that names a file which no longer
 * exists resolves to nothing.
 */
export function contractImportReading({ source, fromRel = CLAIM_REL, contractRel = CONTRACT_REL, nodes }) {
  const nodeSet = nodes instanceof Set ? nodes : new Set(nodes ?? []);
  const relativeEdges = extractImports(source)
    .map((entry) => ({ spec: entry.spec, line: entry.line, kind: entry.kind, target: resolveSpecifier(fromRel, entry.spec, nodeSet) }))
    .filter((entry) => entry.target !== null);
  return { contractEdges: relativeEdges.filter((entry) => entry.target === contractRel), relativeEdges };
}

/**
 * AC-1091's judgment. THREE distinct values, because the failure this repair exists for was one
 * value standing for two facts (硬规则 3b):
 *   pass          — an import edge RESOLVES to the contract module
 *   fail          — the layer has no such edge (the module really does not import the contract)
 *   fail:target-missing — the contract module is not in the resolved node set: the CONSTANT and the
 *                         LAYOUT disagree. Never reported as "does not import": that would blame the
 *                         module for the checker's own stale path (the 4fafa8377 accident).
 */
export function judgeContractImport({ source, fromRel = CLAIM_REL, contractRel = CONTRACT_REL, nodes, targetExists = true }) {
  const expected = path.join(REPO_ROOT, contractRel);
  const nodeSet = nodes instanceof Set ? nodes : new Set(nodes ?? []);
  if (!targetExists || !nodeSet.has(contractRel)) {
    return {
      state: STATE.FAIL,
      detail: `target-missing: the contract module ${contractRel} is not present (expected at ${expected}) — the checker's target constant and the code layout disagree; this is NOT "the claim layer does not import the contract"`,
    };
  }
  const { contractEdges, relativeEdges } = contractImportReading({ source, fromRel, contractRel, nodes: nodeSet });
  if (contractEdges.length === 0) {
    const seen = relativeEdges.length === 0 ? "none" : relativeEdges.map((entry) => `${entry.spec}@L${entry.line}→${entry.target}`).join(", ");
    return {
      state: STATE.FAIL,
      detail: `${fromRel} has no import edge that RESOLVES to ${contractRel} (relative imports seen: ${seen}) — the claim layer must import the graph vocabulary, not restate it`,
    };
  }
  return {
    state: STATE.PASS,
    detail: `imports ${contractRel} via ${contractEdges.map((entry) => `${entry.spec}@L${entry.line} (${entry.kind})`).join(", ")} — matched on the resolved target, not the spelling`,
  };
}

function armFourClasses() {
  const problems = [];
  const { root, store } = fixtureStore("four-classes");
  const report = reportFixtureSlice();
  const task = taskFixtureSlice();
  ingestClaimLayer(store, report, "report", "2026-12-28T00:00:01.000Z");
  ingestClaimLayer(store, task, "task", "2026-12-28T00:00:02.000Z");

  const written = S.writeGraphStore(root, store, "2026-12-28T00:00:03.000Z");
  const read = S.readGraphStore(root);
  if (read.state !== "ok") {
    return { state: STATE.FAIL, detail: `the store did not read back (${read.state}: ${read.reason ?? ""})` };
  }
  const reading = C.readClaimLayer(read.store);

  for (const entityClass of ["goal", "claim", "evidence", "residual"]) {
    if (!(reading.nodeCounts[entityClass] >= 1)) problems.push(`${entityClass} nodes were not stored/read back (count=${reading.nodeCounts[entityClass]})`);
  }
  // The evidence node must be DEDUPED by locator: dev-bbbb2222 cites the same `verification@L51-L62`
  // section as dev-aaaa1111, so the report alone contributes 3 distinct evidence nodes, not 4.
  const reportOnly = report.ledger.counts.evidence;
  if (reportOnly !== 3) problems.push(`report evidence nodes=${reportOnly}, expected 3 (two developments share one cited section — the locator is the natural key)`);
  if (report.ledger.counts.residual !== 2) problems.push(`report residual nodes=${report.ledger.counts.residual}, expected 2`);
  if (report.ledger.counts.claim !== 2) problems.push(`report claim nodes=${report.ledger.counts.claim}, expected 2`);
  if (report.ledger.counts.goal !== 0) problems.push(`report goal nodes=${report.ledger.counts.goal}, expected 0 (a task-history report carries no goals — and 0 must be REPORTED, not omitted)`);
  if (!report.ledger.absentClasses.some((entry) => entry.class === "goal")) problems.push("the report ledger does not explain its zero goal count");

  // Every node must carry the contract's required attrs and validate with the CONTRACT's validator.
  for (const node of Object.values(read.store.nodes)) {
    if (C.nodeClassOf(node.id) === null) continue;
    const issues = [];
    G.validateGraphNode(node, issues, node.id);
    if (issues.length > 0) problems.push(`${node.id}: ${issues.map((i) => `${i.code}@${i.path}`).join(",")}`);
  }
  if (problems.length > 0) return { state: STATE.FAIL, detail: problems.join("; ") };
  return {
    state: STATE.PASS,
    detail: `nodeCounts=${JSON.stringify(reading.nodeCounts)} graphId=${reading.graphId} (store read back from disk)`,
  };
}

function armEdgeEvidence() {
  const problems = [];
  const { store } = fixtureStore("edge-evidence");
  const report = reportFixtureSlice();
  ingestClaimLayer(store, report, "report", "2026-12-28T00:00:01.000Z");
  const reading = C.readClaimLayer(store);

  if (reading.relationCount === 0) problems.push("the report fixture produced no claim edges — nothing to judge");
  if (reading.edgesWithoutEvidence !== 0) problems.push(`${reading.edgesWithoutEvidence} stored edge(s) lack evidenceType/evidenceRefs`);
  if (reading.contractInvalidEdges !== 0) problems.push(`${reading.contractInvalidEdges} stored edge(s) fail the contract validator`);

  // Both directions per stored edge: the contract accepts it, and it carries its evidence.
  for (const relation of reading.relations.relations) {
    if (!edgeCarriesEvidence(relation)) problems.push(`${relation.id} carries no evidenceType/evidenceRefs`);
    const issues = [];
    G.validateGraphRelation(relation, issues, relation.id);
    if (issues.length > 0) problems.push(`${relation.id}: ${issues.map((i) => i.code).join(",")}`);
    if (relation.evidenceType === "mechanical" && relation.evidenceRefs.length === 0) problems.push(`${relation.id}: mechanical without evidence`);
  }

  // Negative half: the builder REFUSES an edge without evidence, and refuses a bogus evidenceType.
  const ref = report.slice.nodes.find((node) => node.kind === "claim");
  const evidence = report.slice.nodes.find((node) => node.kind === "evidence");
  if (!ref || !evidence) {
    problems.push("fixture produced no claim+evidence pair");
  } else {
    const noRefs = C.buildClaimEdge({ kind: "supports", from: evidence.id, to: ref.id, evidenceType: "model", evidenceRefs: [] });
    if (noRefs.state !== "refused" || noRefs.code !== "CLAIM_EDGE_EVIDENCE_REQUIRED") {
      problems.push(`an edge with no evidenceRefs was not refused with CLAIM_EDGE_EVIDENCE_REQUIRED (got ${JSON.stringify(noRefs.state === "refused" ? noRefs.code : noRefs.state)})`);
    }
    const bogusType = C.buildClaimEdge({ kind: "supports", from: evidence.id, to: ref.id, evidenceType: "verified", evidenceRefs: evidence.evidenceRefs });
    if (bogusType.state !== "refused" || bogusType.code !== "CLAIM_EDGE_EVIDENCE_TYPE_REQUIRED") {
      problems.push('an edge with evidenceType "verified" was not refused');
    }
    const badRef = C.buildClaimEdge({
      kind: "supports",
      from: evidence.id,
      to: ref.id,
      evidenceType: "model",
      evidenceRefs: [{ kind: "task-section", taskId: "x", section: "s", startLine: 1, endLine: 2, excerptHash: "not-a-hash", locator: "task:x#s@L1-L2" }],
    });
    if (badRef.state !== "refused" || badRef.code !== "CLAIM_EDGE_EVIDENCE_INVALID") {
      problems.push("an edge citing an un-re-readable ref (bad excerptHash) was not refused");
    }
  }

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `edges=${reading.relationCount} withoutEvidence=${reading.edgesWithoutEvidence} contractInvalid=${reading.contractInvalidEdges}; refusals: noRefs+bogusType+unreadableRef`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armPolarity() {
  const problems = [];
  const { store } = fixtureStore("polarity");
  const base = {
    claim: "claim:dev-aaaa1111",
    claim2: "claim:dev-bbbb2222",
    goal: "goal:AC-1091",
    evidence: "evidence:task:gap-dup-helper#verification@L51-L62",
    residual: "residual:open-1111111111",
  };
  const ref = { kind: "task-section", taskId: "gap-dup-helper", section: "verification", startLine: 51, endLine: 62, excerptHash: H("a"), locator: "task:gap-dup-helper#verification@L51-L62" };
  const nodes = [
    { id: base.claim, kind: "claim", label: "c", attrs: { claimId: "dev-aaaa1111", text: "c" }, evidenceRefs: [ref], temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "fixture" } },
    { id: base.claim2, kind: "claim", label: "c2", attrs: { claimId: "dev-bbbb2222", text: "c2" }, evidenceRefs: [ref], temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "fixture" } },
    { id: base.goal, kind: "goal", label: "g", attrs: { goalId: "AC-1091" }, evidenceRefs: [], temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "fixture" } },
    { id: base.evidence, kind: "evidence", label: "e", attrs: { evidenceId: "e", summary: "s" }, evidenceRefs: [ref], temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "fixture" } },
    { id: base.residual, kind: "residual", label: "r", attrs: { description: "open question", status: "candidate" }, evidenceRefs: [ref], temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "fixture" } },
  ];

  const cases = [
    { kind: "supports", from: base.claim, to: base.goal, expect: "built" },
    { kind: "opposes", from: base.claim2, to: base.goal, expect: "built" },
    { kind: "qualifies", from: base.claim, to: base.goal, expect: "built" },
    { kind: "refutes", from: base.evidence, to: base.claim, expect: "built" },
    { kind: "undetermined", from: base.evidence, to: base.claim2, expect: "built" },
    { kind: "unresolved", from: base.residual, to: base.claim, expect: "built" },
    { kind: "partially_resolved", from: base.residual, to: base.goal, expect: "built" },
    // Illegal triples: the matrix, not the caller, decides.
    { kind: "supports", from: base.evidence, to: base.goal, expect: "refused", code: "CLAIM_EDGE_PAIR_ILLEGAL" },
    { kind: "refutes", from: base.claim, to: base.goal, expect: "refused", code: "CLAIM_EDGE_PAIR_ILLEGAL" },
    { kind: "unresolved", from: base.residual, to: base.evidence, expect: "refused", code: "CLAIM_EDGE_PAIR_ILLEGAL" },
    { kind: "supports", from: "task:PEC-006", to: base.claim, expect: "refused", code: "CLAIM_EDGE_PAIR_ILLEGAL" },
    { kind: "proves", from: base.evidence, to: base.claim, expect: "refused", code: "CLAIM_EDGE_KIND_UNKNOWN" },
  ];

  const relations = [];
  for (const testCase of cases) {
    const built = C.buildClaimEdge({
      kind: testCase.kind,
      from: testCase.from,
      to: testCase.to,
      evidenceType: "model",
      evidenceRefs: [ref],
      assertedAt: "unknown",
      datePrecision: "unknown",
      note: null,
    });
    if (built.state !== testCase.expect) {
      problems.push(`${testCase.kind} ${testCase.from}->${testCase.to}: expected ${testCase.expect}, got ${built.state}${built.state === "refused" ? ` (${built.code})` : ""}`);
      continue;
    }
    if (built.state === "refused" && testCase.code && built.code !== testCase.code) {
      problems.push(`${testCase.kind} ${testCase.from}->${testCase.to}: expected code ${testCase.code}, got ${built.code}`);
    }
    if (built.state === "built") relations.push(built.relation);
  }

  // Round-trip all seven through PEC-003's store, then read them back by kind: "storable" is not a
  // claim about the builder, it is a claim about the store.
  const ingest = S.ingestSlice(store, {
    sourceKey: "claim-layer:polarity",
    sourceFingerprint: S.fingerprintOfText("polarity-fixture"),
    slice: { nodes, relations, incomplete: [] },
    at: "2026-12-28T00:00:01.000Z",
  });
  if (ingest.state !== "applied") {
    problems.push(`the polarity slice did not ingest (${ingest.state}: ${ingest.reason ?? ""}): ${(ingest.issues || []).map((i) => `${i.code}@${i.path}`).join(",")}`);
    return { state: STATE.FAIL, detail: problems.join("; ") };
  }
  const readBack = C.readClaimLayer(store);
  for (const kind of ["supports", "opposes", "qualifies", "refutes", "undetermined", "unresolved", "partially_resolved"]) {
    if ((readBack.edgeCountsByKind[kind] ?? 0) < 1) problems.push(`edge kind "${kind}" did not survive the store round-trip (${readBack.edgeCountsByKind[kind] ?? 0})`);
  }
  const snapshot = S.snapshotDocument(store);
  if (snapshot.state !== "ok") problems.push(`the store could not project a document: ${snapshot.reason ?? ""}`);
  else if (snapshot.document.relations.state !== "evaluated") problems.push(`document relations.state=${snapshot.document.relations.state}, expected evaluated`);

  return problems.length === 0
    ? { state: STATE.PASS, detail: `kinds round-tripped=${readBack.relationCount} refusals=${cases.filter((c) => c.expect === "refused").length}` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armCandidateNotTask() {
  const problems = [];
  const { store } = fixtureStore("candidate-not-task");
  const report = reportFixtureSlice();
  ingestClaimLayer(store, report, "report", "2026-12-28T00:00:01.000Z");
  const reading = C.readClaimLayer(store);

  // The model's open items stay open items.
  const opened = C.modelOpenItemsOfReport(CLAIM_REPORT_FIXTURE);
  if (opened.items.length !== CLAIM_REPORT_FIXTURE.openItems.length) {
    problems.push(`${opened.items.length} open items read, expected ${CLAIM_REPORT_FIXTURE.openItems.length}`);
  }
  const candidates = opened.items.map((item) => C.residualCandidateOf(item));
  if (candidates.some((candidate) => candidate.state !== "candidate")) problems.push("a candidate was not in state \"candidate\"");
  if (candidates.some((candidate) => isTaskTodo(candidate))) problems.push("a candidate is a task_todo");

  // The refusal is the AC: no decision ⇒ no proposal, for EVERY open item.
  for (const candidate of candidates) {
    const refused = C.residualToTaskProposal(candidate, null);
    if (refused.state !== "refused" || refused.code !== "CLAIM_NO_CONFIRMATION") {
      problems.push(`residual ${candidate.residualId} became ${refused.state} without any decision`);
    }
  }
  const blanket = C.residualToTaskProposal(candidates[0], {
    decisionId: "DEC-blanket",
    decidedBy: "human",
    decidedAt: "2026-12-28T00:00:00.000Z",
    residualIds: [],
    evidenceRefs: [candidates[0].node.evidenceRefs[0]],
  });
  if (blanket.state !== "refused" || blanket.code !== "CLAIM_CONFIRMATION_INCOMPLETE") {
    problems.push("a decision that names no residual confirmed one anyway (a blanket confirmation)");
  }
  const wrong = C.residualToTaskProposal(candidates[0], {
    decisionId: "DEC-wrong",
    decidedBy: "human",
    decidedAt: "2026-12-28T00:00:00.000Z",
    residualIds: [candidates[1].residualId],
    evidenceRefs: [candidates[0].node.evidenceRefs[0]],
  });
  if (wrong.state !== "refused" || wrong.code !== "CLAIM_CONFIRMATION_WRONG_RESIDUAL") {
    problems.push("a decision covering a DIFFERENT residual confirmed this one");
  }

  // Positive control: with an explicit decision, exactly ONE typed proposal appears — otherwise the
  // three refusals above could be vacuous (a function that always refuses would pass them all).
  const confirmed = C.residualToTaskProposal(candidates[0], {
    decisionId: "DEC-001",
    decidedBy: "human",
    decidedAt: "2026-12-28T00:00:00.000Z",
    residualIds: [candidates[0].residualId],
    evidenceRefs: [candidates[0].node.evidenceRefs[0]],
  });
  if (confirmed.state !== "proposed") problems.push(`an explicit decision did not produce a proposal (${confirmed.code ?? confirmed.state})`);

  // A todo reference may not be constructed from anything but a proposal.
  const fromOpenItem = C.proposalToTaskTodoRef(opened.items[0], "PEC-999");
  if (fromOpenItem.state !== "refused" || fromOpenItem.code !== "CLAIM_NOT_A_PROPOSAL") {
    problems.push("a model open item was accepted as a task proposal");
  }
  const fromCandidate = C.proposalToTaskTodoRef(candidates[0], "PEC-999");
  if (fromCandidate.state !== "refused" || fromCandidate.code !== "CLAIM_NOT_A_PROPOSAL") {
    problems.push("a residual candidate was accepted as a task proposal");
  }
  if (confirmed.state === "proposed") {
    const todo = C.proposalToTaskTodoRef(confirmed.proposal, "PEC-999");
    if (todo.state !== "todo") problems.push("a confirmed proposal could not produce a todo reference");
    else if (!isTaskTodo(todo.todo)) problems.push("the todo reference is not itemClass task_todo");
  }

  // And the store: the report ingests NO task nodes at all. "11 open items ⇒ 11 todos" would show up
  // here as task nodes, and the count is the falsifiable half of the AC.
  const taskNodes = Object.keys(store.nodes).filter((id) => id.startsWith("task:"));
  if (taskNodes.length !== 0) problems.push(`${taskNodes.length} task node(s) were created from the open items: ${taskNodes.slice(0, 3).join(", ")}`);
  if (reading.nodeCounts.residual !== candidates.length) {
    problems.push(`stored residual nodes=${reading.nodeCounts.residual}, expected ${candidates.length}`);
  }

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `openItems=${opened.items.length} candidates=${candidates.length} proposalsWithoutDecision=0 proposalsWithDecision=1 taskNodes=${taskNodes.length}`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armZeroRelations() {
  const problems = [];
  const { store } = fixtureStore("zero-relations");

  // A REAL task file from this repo: it declares a goal and four AC claims and asserts NO edge.
  const taskFile = path.join(REPO_ROOT, REAL_TASK_REL);
  if (!fs.existsSync(taskFile)) {
    return { state: STATE.NOT_EVALUATED, detail: `${REAL_TASK_REL} not present in this checkout — no real zero-relation carrier to read`, blocking: true };
  }
  const text = fs.readFileSync(taskFile, "utf8");
  const result = C.sliceFromTaskClaimLayer({ text, filePath: REAL_TASK_REL });
  if (result.slice.relations.length !== 0) {
    problems.push(`a task file slice emitted ${result.slice.relations.length} relation(s); the left (unasserted) claim→goal link must not be inferred`);
  }
  ingestClaimLayer(store, result, "task", "2026-12-28T00:00:01.000Z");
  const reading = C.readClaimLayer(store);

  if (reading.relationCount !== 0) problems.push(`relationCount=${reading.relationCount}, expected 0 for an unasserted claim layer`);
  if (reading.relations.state !== "evaluated") {
    problems.push(`relations.state=${reading.relations.state}, expected "evaluated" (a claim layer WAS ingested; zero edges is a judgement, not "not looked")`);
  }
  if (!carriesExplicitRelationReading(reading)) problems.push("the reading omits relationCount / relations / coverage");
  if (!reading.coverage || typeof reading.coverage.state !== "string") problems.push("the reading carries no coverage");
  if (reading.nodeCounts.claim < 1) problems.push("the real task file produced no claim nodes");

  // Load-bearing check: the SAME predicate must go red on a reading with the field removed. Without
  // this, `carriesExplicitRelationReading` could be a function that always returns true.
  const stripped = { ...reading };
  delete stripped.relationCount;
  if (carriesExplicitRelationReading(stripped)) problems.push("a reading WITHOUT relationCount passed the explicitness predicate — the predicate is not load-bearing");
  const noCoverage = { ...reading, coverage: undefined };
  if (carriesExplicitRelationReading(noCoverage)) problems.push("a reading without coverage passed the explicitness predicate");
  const badState = { ...reading, relations: { ...reading.relations, state: false } };
  if (carriesExplicitRelationReading(badState)) problems.push("a boolean relation state passed the explicitness predicate (false must not stand in for a state word)");

  // Positive control the other way: asserting the link explicitly must move the count off zero, so
  // "it read 0" is not an artifact of an adapter that never emits edges.
  const linked = C.linkClaimsToGoal(result, { goalId: "AC-1091" });
  if (linked.slice.relations.length !== result.slice.relations.length + result.slice.nodes.filter((n) => n.kind === "claim").length) {
    problems.push(`linkClaimsToGoal emitted ${linked.slice.relations.length} edges, expected one per claim`);
  } else {
    const linkedStore = fixtureStore("zero-relations-linked");
    ingestClaimLayer(linkedStore.store, linked, "task-linked", "2026-12-28T00:00:02.000Z");
    const linkedReading = C.readClaimLayer(linkedStore.store);
    if (linkedReading.relationCount === 0) problems.push("after explicitly asserting the claim→goal link the reading is still 0 — the counter cannot move");
    if (linkedReading.relations.state !== "evaluated") problems.push("a non-zero layer did not read as evaluated");
  }

  return problems.length === 0
    ? { state: STATE.PASS, detail: `source=${REAL_TASK_REL} claimNodes=${reading.nodeCounts.claim} goalNodes=${reading.nodeCounts.goal} relationCount=0 state=evaluated coverage=${reading.coverage.state}; explicit link ⇒ ${reading.nodeCounts.claim} edges` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armSelfBite() {
  const problems = [];
  const { store } = fixtureStore("self-bite");
  const report = reportFixtureSlice();
  ingestClaimLayer(store, report, "report", "2026-12-28T00:00:01.000Z");
  const reading = C.readClaimLayer(store);
  const edge = reading.relations.relations[0];

  // The unmutated inputs must PASS, or "it bit" means nothing.
  if (!carriesExplicitRelationReading(reading)) problems.push("the healthy reading failed the explicitness predicate");
  if (!edge || !edgeCarriesEvidence(edge)) problems.push("the healthy edge failed the evidence predicate");
  if (!isTaskTodo({ itemClass: "task_todo" })) problems.push("a real task_todo failed the todo predicate");

  // (1) dropping the relation count must be caught.
  const noCount = { ...reading };
  delete noCount.relationCount;
  if (carriesExplicitRelationReading(noCount)) problems.push("mutation 1: a reading without relationCount still passed");
  // (2) an edge whose evidence refs were emptied must be caught.
  if (edge && edgeCarriesEvidence({ ...edge, evidenceRefs: [] })) problems.push("mutation 2: an edge with no evidenceRefs still passed");
  // (3) a bogus evidenceType must be caught.
  if (edge && edgeCarriesEvidence({ ...edge, evidenceType: "verified" })) problems.push("mutation 3: evidenceType \"verified\" still passed");
  // (4) a model open item must not read as a todo.
  const item = C.modelOpenItemsOfReport(CLAIM_REPORT_FIXTURE).items[0];
  if (isTaskTodo({ ...item, itemClass: "model_open_item" })) problems.push("mutation 4: a model open item passed the todo predicate");
  // (5) the matrix must refuse a triple it does not list.
  if (C.claimEdgeVerdict("supports", "goal:a", "claim:a").legal) problems.push("mutation 5: an illegal pair (goal->claim) was judged legal");

  return problems.length === 0
    ? { state: STATE.PASS, detail: "mutations=5 all bit; unmutated reading/edge/todo stayed green" }
    : { state: STATE.FAIL, detail: `negative-control-arm-not-biting: ${problems.join("; ")}` };
}

function armLiveSample() {
  const reportPath = DEFAULT_PLANTUML_REPORT;
  if (!fs.existsSync(reportPath)) {
    return {
      state: STATE.NOT_EVALUATED,
      blocking: false,
      detail: `real report absent (${reportPath}) — set PLANTUML_JS_ROOT to point at a checkout with the ${PLANTUML_RUN_ID} run`,
    };
  }
  const problems = [];
  let report;
  try {
    report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  } catch (err) {
    return { state: STATE.NOT_EVALUATED, blocking: false, detail: `real report is unreadable (${(err && err.message) || err})` };
  }
  const { store } = fixtureStore("live-sample");
  const claimLayer = C.sliceFromReportClaimLayer({ report, reportRunId: PLANTUML_RUN_ID });
  ingestClaimLayer(store, claimLayer, "live-report", "2026-12-28T00:00:01.000Z");

  const taskFile = path.join(REPO_ROOT, REAL_TASK_REL);
  let taskReading = null;
  if (fs.existsSync(taskFile)) {
    const taskLayer = C.sliceFromTaskClaimLayer({ text: fs.readFileSync(taskFile, "utf8"), filePath: REAL_TASK_REL });
    ingestClaimLayer(store, taskLayer, "live-task", "2026-12-28T00:00:02.000Z");
    taskReading = taskLayer.ledger;
  } else {
    problems.push(`${REAL_TASK_REL} absent — no real quay task carrier to ingest`);
  }

  const reading = C.readClaimLayer(store);
  const openItems = C.modelOpenItemsOfReport(report).items.length;
  const reportOpenItems = Array.isArray(report.openItems) ? report.openItems.length : 0;
  if (openItems !== reportOpenItems) problems.push(`${openItems} open items read from a report with ${reportOpenItems}`);
  if (reading.nodeCounts.residual === 0) problems.push("no residual nodes came out of the real report");
  if (reading.nodeCounts.claim === 0) problems.push("no claim nodes came out of the real report");
  if (reading.nodeCounts.evidence === 0) problems.push("no evidence nodes came out of the real report");
  if (reading.edgesWithoutEvidence !== 0) problems.push(`${reading.edgesWithoutEvidence} edge(s) without evidence`);
  if (reading.contractInvalidEdges !== 0) problems.push(`${reading.contractInvalidEdges} edge(s) rejected by the contract validator`);
  const taskNodes = Object.keys(store.nodes).filter((id) => id.startsWith("task:"));
  if (taskNodes.length !== 0) problems.push(`${taskNodes.length} task node(s) were created out of the open items`);

  const edgeSummary = Object.entries(reading.edgeCountsByKind)
    .map(([kind, count]) => `${kind}=${count}`)
    .join(" ");
  const sample = reading.relations.relations[0];
  const sampleLocator = sample && sample.evidenceRefs[0] ? sample.evidenceRefs[0].locator : "n/a";

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `report=${PLANTUML_RUN_ID} goals=${reading.nodeCounts.goal} claims=${reading.nodeCounts.claim} evidence=${reading.nodeCounts.evidence} residuals=${reading.nodeCounts.residual} openItems=${openItems} relations=${reading.relationCount} (${edgeSummary}) taskFile=${taskReading ? `${REAL_TASK_REL} claims=${taskReading.counts.claim}` : "absent"} sampleLocator=${sampleLocator} taskNodes=0`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

// ── PEC-007 FIXTURES: the assessment layer + the ClaudeCodeUI regression ──────────────────

const STATUS_ASSESSMENT_REL = "packages/quay/src/semantic/graph/status-assessment.ts";
const CCUI_ROOT_DEFAULT = process.env.CLAUDECODEUI_ROOT || "/home/yale/work/claudecodeui";
const CCUI_DONE_TASK = "architecture-empty-state-scope-causes";
const CCUI_FIX_TASK = "gap-architecture-session-first-default";

/**
 * The regression that motivated PEC-007, as ANCHORS into the real ClaudeCodeUI checkout rather than
 * as a rewritten story. Each anchor is `{file, section, phrase}`: the phrase must still occur in the
 * file, on a line inside the named section, and the line is hashed into a `task-section` evidence ref
 * whose locator is re-read and re-hashed before the assessment runs. A rewritten paraphrase would
 * pass forever; an anchor that can no longer be found FAILS, because the carrier moved and the
 * fixture is stale (the same discipline as pec-001's "exists in ClaudeCodeUI but the audit does not
 * claim it" check).
 *
 * The shape being pinned:
 *   original requirement  "首次进入 Architecture tab 即画出节点，无需点击"   → the fix task's DoD
 *   done board fact       "status: done"                                  → the earlier task's frontmatter
 *   AC omission           "不改默认 filter（functions 仍默认关闭）"          → its own §非目标 line
 *   user dissatisfaction  "所以用户仍要先按一个按钮才看得到图"                 → the fix task's Proposal
 */
export const CLAUDE_CODE_UI_REGRESSION = Object.freeze({
  scenario: "ClaudeCodeUI: a task reaches status=done with every AC ticked, the user is still unsatisfied, and the reason is that the ACs never covered the requirement",
  defaultRoot: CCUI_ROOT_DEFAULT,
  doneTaskId: CCUI_DONE_TASK,
  fixTaskId: CCUI_FIX_TASK,
  anchors: Object.freeze({
    requirement: Object.freeze([
      Object.freeze({ file: `tasks/${CCUI_FIX_TASK}.md`, section: "frontmatter", phrase: "函数-only 会话首开不空白", role: "the original requirement, in the user's words" }),
      Object.freeze({ file: `tasks/${CCUI_FIX_TASK}.md`, section: "DoD", phrase: "首次进入 Architecture tab 即画出节点，无需点击", role: "the same requirement as an observable condition" }),
    ]),
    status: Object.freeze([Object.freeze({ file: `tasks/${CCUI_DONE_TASK}.md`, section: "frontmatter", phrase: "status: done", role: "the board fact that says done" })]),
    dissatisfaction: Object.freeze([Object.freeze({ file: `tasks/${CCUI_FIX_TASK}.md`, section: "Proposal", phrase: "所以用户仍要先按一个按钮才看得到图", role: "the user is still unsatisfied" })]),
    acOmission: Object.freeze([Object.freeze({ file: `tasks/${CCUI_DONE_TASK}.md`, section: "Proposal", phrase: "不改默认 filter（functions 仍默认关闭）", role: "the done task's AC never covered the requirement" })]),
  }),
});

/** The four carrier lines, VERBATIM (captured 2026-12-28), so the offline test judges the same text
 *  the real arm re-reads — one fixture, two judges. Only the line NUMBERS are a capture-time
 *  snapshot; the real arm re-resolves them by phrase, which is why a drifted file cannot pass
 *  silently. */
export const CLAUDE_CODE_UI_REGRESSION_EXCERPTS = Object.freeze({
  requirementTitle: Object.freeze({ taskId: CCUI_FIX_TASK, section: "frontmatter", line: 3, text: "title: 函数-only 会话首开不空白：把被提到的种类自动纳入默认视图" }),
  requirementCondition: Object.freeze({
    taskId: CCUI_FIX_TASK,
    section: "DoD",
    line: 29,
    text: "真实浏览器打开一个只提到函数的会话（本会话即可），首次进入 Architecture tab 即画出节点，无需点击 `Show mentioned`；readout 说明自动包含了哪些种类与数量；手动关掉后重新打开不再自动。截图与 DOM 读数（`data-architecture-empty` 不存在、`[data-entity-id]` 数量 >0、自动标记文本）贴入任务；不修改服务端默认过滤、不新增第二套过滤器。",
  }),
  status: Object.freeze({ taskId: CCUI_DONE_TASK, section: "frontmatter", line: 4, text: "status: done" }),
  dissatisfaction: Object.freeze({
    taskId: CCUI_FIX_TASK,
    section: "Proposal",
    line: 14,
    text: "Architecture tab 的默认元素过滤只开 `class / interface / enum / abstract`，关系预设是 `dependency`，`keepMentionedKinds` 为空；当一次会话只提到函数（本会话就是 13 个 function、0 个 class）时，首屏必然显示 “No nodes to draw in this view. 393 functions (13 mentioned in this session)”。上一轮 `architecture-empty-state-scope-causes` 只把空态原因讲清楚并加了 `Show mentioned (13)` 按钮，没有改默认，所以用户仍要先按一个按钮才看得到图。",
  }),
  acOmission: Object.freeze({
    taskId: CCUI_DONE_TASK,
    section: "Proposal",
    line: 26,
    text: "**非目标**：不改服务端/API；不做 unresolved reason taxonomy（JSON vs out-of-scope vs stale 的服务端精确分类，后续另立任务）；不改默认 filter（functions 仍默认关闭）；不修 cache/refresh；不修改 `.archguard` 或请求参数字段。",
  }),
});

/** Build a contract-legal `task-section` ref from one excerpt (the hash is over the excerpt text, so
 *  a re-reader that cannot reproduce it does not have evidence). */
function taskSectionRefOf(excerpt) {
  const ref = {
    kind: "task-section",
    taskId: excerpt.taskId,
    section: excerpt.section,
    startLine: excerpt.line,
    endLine: excerpt.line,
    excerptHash: S.fingerprintOfText(excerpt.text),
    locator: "",
  };
  const locator = G.locatorFor(ref);
  if (locator === null) throw new Error(`cannot derive a locator for ${excerpt.taskId}#${excerpt.section}@L${excerpt.line}`);
  ref.locator = locator;
  return ref;
}

/** The offline refs (used by plugin/test/pec-status-assessment.test.mjs). */
export function claudeCodeUiSanitizedRefs() {
  const E = CLAUDE_CODE_UI_REGRESSION_EXCERPTS;
  return {
    requirement: [taskSectionRefOf(E.requirementTitle), taskSectionRefOf(E.requirementCondition)],
    status: [taskSectionRefOf(E.status)],
    dissatisfaction: [taskSectionRefOf(E.dissatisfaction)],
    acOmission: [taskSectionRefOf(E.acOmission)],
  };
}

/**
 * Re-read one `task-section` ref straight from the carrier and re-hash it. `{ok: true, excerpt}` or
 * `{ok: false, reason}`. This is the instrument behind "证据路径" — a ref whose excerpt cannot be
 * reproduced is not evidence, whatever it is labelled.
 */
export function rereadTaskSectionRef(root, ref) {
  if (!ref || ref.kind !== "task-section") return { ok: false, reason: "not a task-section ref" };
  const file = path.join(root, "tasks", `${ref.taskId}.md`);
  if (!fs.existsSync(file)) return { ok: false, reason: `${file} is absent` };
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  if (!(ref.startLine >= 1) || ref.startLine > lines.length) return { ok: false, reason: `startLine ${ref.startLine} is outside ${file} (${lines.length} lines)` };
  const excerpt = lines.slice(ref.startLine - 1, ref.endLine).join("\n");
  const actual = S.fingerprintOfText(excerpt);
  if (actual !== ref.excerptHash) return { ok: false, reason: `hash mismatch for ${ref.locator}: ref says ${ref.excerptHash}, re-read gives ${actual}` };
  return { ok: true, excerpt };
}

/** Resolve every anchor against a real checkout. Returns the refs (in role order) plus any drift. */
function resolveClaudeCodeUiAnchors(root) {
  const resolved = { requirement: [], status: [], dissatisfaction: [], acOmission: [] };
  const problems = [];
  for (const [role, anchors] of Object.entries(CLAUDE_CODE_UI_REGRESSION.anchors)) {
    for (const anchor of anchors) {
      const file = path.join(root, anchor.file);
      if (!fs.existsSync(file)) {
        problems.push(`${anchor.file} is absent (${anchor.role})`);
        continue;
      }
      const text = fs.readFileSync(file, "utf8");
      const lines = text.split(/\r?\n/);
      const lineIndex = lines.findIndex((line) => line.includes(anchor.phrase));
      if (lineIndex < 0) {
        problems.push(`anchor phrase ${JSON.stringify(anchor.phrase)} no longer occurs in ${anchor.file} (${anchor.role}) — re-read the carrier and update the fixture`);
        continue;
      }
      // The line must sit INSIDE the section the ref names, or the ref's `section` is decoration.
      if (anchor.section !== "frontmatter") {
        const headings = lines.map((line) => /^(#{1,6})\s+(.*)$/.exec(line)).filter(Boolean).map((match) => match[2].trim());
        const wanted = headings.find((heading) => heading.toLowerCase() === anchor.section.toLowerCase());
        if (wanted === undefined) {
          problems.push(`${anchor.file} has no "## ${anchor.section}" heading, so ${anchor.role} cannot be cited as being in that section`);
          continue;
        }
        const span = S.sectionSpan(text, wanted);
        const lineNumber = lineIndex + 1;
        if (!span || lineNumber < span.startLine || lineNumber > span.endLine) {
          problems.push(`${anchor.file}:${lineNumber} is not inside "## ${wanted}" (span ${span ? `${span.startLine}-${span.endLine}` : "none"}) — the ref would name a section the line is not in`);
          continue;
        }
      }
      const ref = taskSectionRefOf({ taskId: path.basename(anchor.file).replace(/\.md$/, ""), section: anchor.section, line: lineIndex + 1, text: lines[lineIndex] });
      const issues = [];
      G.validateEvidenceRef(ref, issues, `${anchor.file}:${lineIndex + 1}`);
      if (issues.length > 0) {
        problems.push(`${anchor.file}:${lineIndex + 1} resolved to an invalid ref: ${issues.map((issue) => `${issue.code}@${issue.path}`).join(",")}`);
        continue;
      }
      const reread = rereadTaskSectionRef(root, ref);
      if (!reread.ok) {
        problems.push(`${anchor.file}:${lineIndex + 1} is not re-readable: ${reread.reason}`);
        continue;
      }
      resolved[role].push({ ...ref, role: anchor.role, line: lineIndex + 1, file: anchor.file });
    }
  }
  return { refs: resolved, problems };
}

/** A claim layer reading with the shapes the assessment consumes (relations `evaluated`, coverage). */
function evaluatedLayer(options = {}) {
  const relations = Array.isArray(options.relations) ? options.relations : [];
  const coverage = options.coverage ?? { state: "full", scope: "workspace:pec-007-fixture", includedSources: ["tasks/"], excludedSources: [], note: null };
  const edgeCountsByKind = {};
  for (const kind of C.CLAIM_EDGE_KINDS) edgeCountsByKind[kind] = 0;
  for (const relation of relations) edgeCountsByKind[relation.kind] = (edgeCountsByKind[relation.kind] ?? 0) + 1;
  return {
    schema: C.CLAIM_LAYER_VERSION,
    graphId: "graph:pec-007-fixture",
    workspaceScope: "workspace:pec-007-fixture",
    nodeCounts: { goal: 1, claim: 0, evidence: 0, residual: 0 },
    relationCount: relations.length,
    relations: { state: "evaluated", relations, reason: null },
    coverage,
    edgeCountsByKind,
    edgesWithoutEvidence: 0,
    contractInvalidEdges: 0,
  };
}

/** One claim-layer edge through PEC-006's own builder (so the matrix and evidence rules judge it). */
function claimEdge(kind, from, to, evidenceRefs) {
  const built = C.buildClaimEdge({ kind, from, to, evidenceType: "model", evidenceRefs, assertedAt: "unknown", datePrecision: "unknown", note: `pec-007 fixture edge (${kind})` });
  if (built.state !== "built") throw new Error(`buildClaimEdge(${kind}, ${from}->${to}) → ${built.code}: ${built.detail}`);
  return built.relation;
}

/** The subject of the regression: the task that was marked done. */
const CCUI_SUBJECT = Object.freeze({ subjectId: `task:${CCUI_DONE_TASK}`, kind: "task", label: "架构空状态作用域修正（done，但用户仍不满）" });

/**
 * Build the assessment INPUT for the regression from resolved refs. Shared by the checker arm (real
 * refs) and the unit test (sanitized refs with the same text), so the two cannot drift into judging
 * two different scenarios.
 */
export function claudeCodeUiRegressionInput(refs) {
  const requirement = refs.requirement;
  const dissatisfaction = refs.dissatisfaction;
  const acOmission = refs.acOmission;
  const status = refs.status;
  return {
    subject: { ...CCUI_SUBJECT, requirementRefs: requirement },
    taskStatus: { taskId: CCUI_DONE_TASK, status: "done", readFrom: `claudecodeui tasks/${CCUI_DONE_TASK}.md frontmatter`, evidenceRefs: status },
    claimLayer: evaluatedLayer({
      relations: [claimEdge("unresolved", "residual:ccui-default-filter-gap", "goal:pec-ccui-first-open", dissatisfaction)],
      coverage: { state: "full", scope: "claudecodeui tasks/", includedSources: [`tasks/${CCUI_DONE_TASK}.md`, `tasks/${CCUI_FIX_TASK}.md`], excludedSources: [], note: null },
    }),
    residuals: [
      {
        residualId: "residual:ccui-default-filter-gap",
        state: "candidate",
        description: "用户仍要先按 Show mentioned 才能看到图：done 的任务没有改默认视图",
        category: "needs-user-acceptance",
        evidenceRefs: dissatisfaction,
      },
    ],
    acceptances: [],
    adverseSignals: [
      { signalId: "ccui-user-dissatisfaction", kind: "user-dissatisfaction", detail: "上一轮 done 之后用户仍要先按一个按钮才看得到图", evidenceRefs: dissatisfaction },
      { signalId: "ccui-ac-omission", kind: "ac-omission", detail: "该 done 任务自己把「不改默认 filter（functions 仍默认关闭）」列为非目标，所以它的 AC 从未覆盖原始需求", evidenceRefs: acOmission },
    ],
    evaluatedAt: "2026-12-28T00:00:00.000Z",
  };
}

function deepFreeze(value) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function sameKeySet(actual, expected) {
  const left = [...actual].sort();
  const right = [...expected].sort();
  return left.length === right.length && left.every((key, index) => key === right[index]);
}

// ── PEC-007 ARMS ───────────────────────────────────────────────────────────────────────────

function armAssessmentVocabulary() {
  const problems = [];
  const described = A.describeStatusAssessment();
  const required = ["assessStatus", "assessStatusOfStore", "describeStatusAssessment", "ASSESSMENT_STATES", "ASSESSMENT_DIMENSIONS", "ASSESSMENT_CONFLICT_STATE", "ASSESSMENT_OUTPUT_KEYS", "CLAIM_STANCE_BEARING"];
  for (const symbol of required) if (!(symbol in A)) problems.push(`missing export "${symbol}"`);

  // Five dimensions + the composite conflict state: the conflict may not be one of the five, or a
  // consumer could not tell "accepted" from "accepted but contested".
  const five = ["done", "accepted", "open", "blocked", "unknown"];
  if (described.dimensions.length !== five.length) problems.push(`dimensions=${described.dimensions.join("|")}, expected exactly ${five.length} (${five.join("|")})`);
  for (const word of five) {
    if (!described.dimensions.includes(word)) problems.push(`dimension "${word}" missing`);
    if (!described.states.includes(word)) problems.push(`terminal state "${word}" missing (the five words must also be states)`);
  }
  if (!described.states.includes(A.ASSESSMENT_CONFLICT_STATE)) problems.push(`terminal state ${A.ASSESSMENT_CONFLICT_STATE} missing`);
  if (described.dimensions.includes(A.ASSESSMENT_CONFLICT_STATE)) problems.push(`${A.ASSESSMENT_CONFLICT_STATE} is listed as a DIMENSION — it is the composite, not a fifth reading`);
  if (described.states.length !== five.length + 1) problems.push(`states=${described.states.length}, expected ${five.length + 1} (five words + the conflict)`);

  // Every claim-layer stance must be mapped, and neither "nobody judged" nor "partly true" may be
  // counted as support (硬规则 3b).
  if (described.unmappedClaimEdgeKinds.length > 0) problems.push(`claim-edge kinds with no assessment bearing: ${described.unmappedClaimEdgeKinds.join(",")}`);
  for (const kind of C.CLAIM_EDGE_KINDS) if (!described.claimStanceBearing[kind]) problems.push(`stance "${kind}" has no bearing row`);
  if (described.claimStanceBearing.undetermined.polarity !== "neutral") problems.push(`"undetermined" is ${described.claimStanceBearing.undetermined.polarity} — an unjudged stance must be neutral`);
  if (described.claimStanceBearing.qualifies.polarity !== "neutral") problems.push(`"qualifies" is ${described.claimStanceBearing.qualifies.polarity} — a qualified claim is neither support nor opposition`);
  if (described.claimStanceBearing.supports.polarity !== "supporting") problems.push(`"supports" is not supporting`);
  for (const kind of ["opposes", "refutes", "unresolved", "partially_resolved"]) if (described.claimStanceBearing[kind].polarity !== "opposing") problems.push(`"${kind}" is not opposing`);

  if (described.authority.writes.length !== 0) problems.push(`the declared write surface is ${described.authority.writes.join(",")} — the assessment must have none`);
  if (described.outputKeys.length !== A.ASSESSMENT_OUTPUT_KEYS.length) problems.push("describe() and ASSESSMENT_OUTPUT_KEYS disagree about the output shape");

  return problems.length === 0
    ? { state: STATE.PASS, detail: `states=${described.states.join("|")} dimensions=${described.dimensions.join("|")} conflict=${described.conflictState} stances=${Object.keys(described.claimStanceBearing).length}/${C.CLAIM_EDGE_KINDS.length} writes=0 outputKeys=${described.outputKeys.length}` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

/** A board `done` reading + an evaluated, empty claim layer: the base every control starts from. */
function doneAssessmentInput(overrides = {}) {
  const ref = claudeCodeUiSanitizedRefs().status[0];
  return {
    subject: { subjectId: "task:pec-007-fixture", kind: "task" },
    taskStatus: { taskId: "pec-007-fixture", status: "done", readFrom: "tasks/pec-007-fixture.md frontmatter", evidenceRefs: [ref] },
    claimLayer: evaluatedLayer(),
    residuals: [],
    acceptances: [],
    adverseSignals: [],
    ...overrides,
  };
}

const VALID_ACCEPTANCE = Object.freeze({ decisionId: "decision-ccui-1", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: [claudeCodeUiSanitizedRefs().status[0]] });

function armDoneNotAccepted() {
  const problems = [];
  const ref = claudeCodeUiSanitizedRefs().status[0];

  // (1) THE READING THE TASK EXISTS FOR: done, and NOT accepted.
  const done = A.assessStatus(doneAssessmentInput());
  if (done.state !== "done") problems.push(`done+no-acceptance read as ${done.state}, expected done (accepted must not be inferred)`);
  if (done.dimensions.done.value !== "yes") problems.push(`done dimension=${done.dimensions.done.value} for a status=done reading`);
  if (done.dimensions.accepted.value !== "no") problems.push(`accepted dimension=${done.dimensions.accepted.value}, expected no (no acceptance record exists)`);
  if (done.conflict !== false) problems.push("done+no-acceptance reported as a conflict — there is nothing opposing it");

  // (2) POSITIVE CONTROL: an explicit acceptance WITH re-readable evidence, an evaluated claim layer
  // and full coverage DOES reach `accepted` — otherwise "never accepted" would pass the arm.
  const accepted = A.assessStatus(doneAssessmentInput({ acceptances: [VALID_ACCEPTANCE] }));
  if (accepted.state !== "accepted") problems.push(`explicit acceptance read as ${accepted.state}, expected accepted (control)`);
  if (accepted.dimensions.accepted.value !== "yes") problems.push(`accepted dimension=${accepted.dimensions.accepted.value} for a valid acceptance (control)`);

  // (3) `undefined` (never looked) is NOT `[]` (looked, none) — 硬规则 6.
  const neverLooked = A.assessStatus(doneAssessmentInput({ acceptances: undefined }));
  if (neverLooked.dimensions.accepted.value !== "not-evaluated") problems.push(`acceptances:undefined read as ${neverLooked.dimensions.accepted.value}, expected not-evaluated`);
  if (!neverLooked.unevaluated.some((item) => item.aspect === "acceptances")) problems.push("acceptances:undefined left no unevaluated entry");
  if (neverLooked.state !== "done") problems.push(`acceptances:undefined read as ${neverLooked.state} — an unlooked acceptance is not a granted one`);

  // (4) An acceptance nobody can re-read is not an acceptance.
  const uncited = A.assessStatus(doneAssessmentInput({ acceptances: [{ decisionId: "decision-uncited", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: [] }] }));
  if (uncited.dimensions.accepted.value !== "no") problems.push(`an acceptance with no evidence read as ${uncited.dimensions.accepted.value}, expected no`);
  if (uncited.state !== "done") problems.push(`an uncited acceptance produced state=${uncited.state}, expected done`);

  // (5) Absence of opposing evidence only counts where the source is complete (硬规则 5).
  const partial = A.assessStatus(doneAssessmentInput({ acceptances: [VALID_ACCEPTANCE], claimLayer: evaluatedLayer({ coverage: { state: "partial", scope: "workspace:pec-007-fixture", includedSources: ["tasks/"], excludedSources: ["reports/"], note: null } }) }));
  if (partial.dimensions.accepted.value !== "not-evaluated") problems.push(`partial coverage + acceptance read as ${partial.dimensions.accepted.value}, expected not-evaluated`);
  if (partial.state !== "done") problems.push(`partial coverage + acceptance produced state=${partial.state}, expected done`);

  // (6) The board word is the ONLY source of `done`: the same acceptance over status=ready is open.
  const ready = A.assessStatus(doneAssessmentInput({ taskStatus: { taskId: "pec-007-fixture", status: "ready", readFrom: "tasks/pec-007-fixture.md frontmatter", evidenceRefs: [ref] }, acceptances: [VALID_ACCEPTANCE] }));
  if (ready.state !== "open") problems.push(`status=ready with an acceptance read as ${ready.state}, expected open (an acceptance cannot manufacture done)`);
  if (ready.dimensions.done.value !== "no") problems.push(`status=ready read done=${ready.dimensions.done.value}`);

  return problems.length === 0
    ? { state: STATE.PASS, detail: `done=${done.state}/accepted=${done.dimensions.accepted.value}; explicit acceptance ⇒ ${accepted.state}; acceptances:undefined ⇒ ${neverLooked.dimensions.accepted.value}; uncited ⇒ ${uncited.dimensions.accepted.value}; partial coverage ⇒ ${partial.dimensions.accepted.value}; ready ⇒ ${ready.state}` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armBothPolarities() {
  const problems = [];
  const ref = claudeCodeUiSanitizedRefs().status[0];
  const relations = [
    claimEdge("supports", "claim:c1", "goal:g", [ref]),
    claimEdge("opposes", "claim:c2", "goal:g", [ref]),
    claimEdge("qualifies", "claim:c3", "goal:g", [ref]),
    claimEdge("refutes", "evidence:e1", "claim:c1", [ref]),
    claimEdge("undetermined", "evidence:e2", "claim:c2", [ref]),
    claimEdge("unresolved", "residual:r1", "goal:g", [ref]),
  ];
  const assessment = A.assessStatus(doneAssessmentInput({ claimLayer: evaluatedLayer({ relations }) }));
  const { supporting, opposing, neutral } = assessment.evidence;

  if (supporting.length < 1) problems.push("no supporting evidence came out of an input with a `supports` edge");
  if (opposing.length < 3) problems.push(`opposing=${opposing.length}, expected ≥3 (opposes + refutes + unresolved)`);
  if (neutral.length < 2) problems.push(`neutral=${neutral.length}, expected ≥2 (qualifies + undetermined)`);
  for (const item of [...supporting, ...opposing, ...neutral]) {
    if (!Array.isArray(item.refs) || item.refs.length === 0) problems.push(`evidence ${item.source}/${item.kind ?? item.detail} carries no refs`);
    if (!A.ASSESSMENT_POLARITIES.includes(item.polarity)) problems.push(`evidence polarity ${item.polarity} is not in the closed set`);
    if (!A.ASSESSMENT_EVIDENCE_SOURCES.includes(item.source)) problems.push(`evidence source ${item.source} is not in the closed set`);
  }
  // The two laundering directions, both must be refused.
  if (supporting.some((item) => item.kind === "undetermined" || item.kind === "qualifies")) problems.push("an unjudged/qualified stance landed in `supporting`");
  if (opposing.some((item) => item.kind === "supports")) problems.push("a `supports` edge landed in `opposing`");
  // Both polarities coexisting with done IS the conflict, and `open` reads yes.
  if (assessment.state !== A.ASSESSMENT_CONFLICT_STATE) problems.push(`state=${assessment.state} with both polarities + done, expected ${A.ASSESSMENT_CONFLICT_STATE}`);
  if (assessment.dimensions.open.value !== "yes") problems.push(`open=${assessment.dimensions.open.value}, expected yes with unresolved edges`);

  return problems.length === 0
    ? { state: STATE.PASS, detail: `supporting=${supporting.length} opposing=${opposing.length} neutral=${neutral.length} state=${assessment.state} open=${assessment.dimensions.open.value}` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armAssessmentUnknown() {
  const problems = [];
  const ref = claudeCodeUiSanitizedRefs().status[0];

  // (1) No task-status reading at all.
  const noStatus = A.assessStatus({ subject: { subjectId: "goal:g", kind: "goal" }, claimLayer: evaluatedLayer(), residuals: [], acceptances: [], adverseSignals: [] });
  if (noStatus.state !== "unknown") problems.push(`no task-status reading read as ${noStatus.state}, expected unknown`);
  if (noStatus.dimensions.done.value !== "not-evaluated") problems.push(`no task-status reading gave done=${noStatus.dimensions.done.value}`);
  if (noStatus.dimensions.unknown.value !== "yes") problems.push("the unknown dimension is not yes for an unmade assessment");
  if (!noStatus.unevaluated.some((item) => item.aspect === "taskStatus")) problems.push("no task-status reading left no unevaluated entry");

  // (2) A status word this module does not know must not be coerced either way.
  const oddWord = A.assessStatus(doneAssessmentInput({ taskStatus: { taskId: "pec-007-fixture", status: "probably-done", readFrom: "somewhere", evidenceRefs: [ref] } }));
  if (oddWord.state !== "unknown") problems.push(`an unknown status word read as ${oddWord.state}, expected unknown`);
  if (!oddWord.unevaluated.some((item) => /unknown task-status word/.test(item.reason))) problems.push("an unknown status word left no unevaluated entry naming it");

  // (3) No claim layer ⇒ the negative side was not evaluated, so acceptance cannot be granted.
  const noLayer = A.assessStatus({ subject: { subjectId: "task:pec-007-fixture", kind: "task" }, taskStatus: doneAssessmentInput().taskStatus, acceptances: [VALID_ACCEPTANCE], residuals: undefined, adverseSignals: [] });
  if (noLayer.dimensions.accepted.value !== "not-evaluated") problems.push(`no claim layer + acceptance read accepted=${noLayer.dimensions.accepted.value}, expected not-evaluated`);
  if (noLayer.state !== "done") problems.push(`no claim layer + acceptance read state=${noLayer.state}, expected done`);

  // (4) An unreadable residual state is neither open nor closed.
  const unreadable = A.assessStatus(doneAssessmentInput({ residuals: [{ residualId: "residual:odd", state: "maybe-open", description: "unreadable", category: null, evidenceRefs: [ref] }], acceptances: [VALID_ACCEPTANCE] }));
  if (unreadable.state !== "done") problems.push(`an unreadable residual produced state=${unreadable.state}, expected done (not a conflict — nothing says it is open)`);
  if (unreadable.dimensions.accepted.value !== "not-evaluated") problems.push(`an unreadable residual still allowed accepted=${unreadable.dimensions.accepted.value}`);
  if (unreadable.residuals.counts.unknown !== 1) problems.push(`an unreadable residual was counted as ${JSON.stringify(unreadable.residuals.counts)}`);

  // (5) The non-done terminal words stay reachable and distinct.
  const blocked = A.assessStatus(doneAssessmentInput({ taskStatus: { taskId: "pec-007-fixture", status: "needs-human", readFrom: "frontmatter", evidenceRefs: [ref] } }));
  if (blocked.state !== "blocked") problems.push(`status=needs-human read as ${blocked.state}, expected blocked`);

  return problems.length === 0
    ? { state: STATE.PASS, detail: `no-reading ⇒ ${noStatus.state}; unknown word ⇒ ${oddWord.state}; no layer ⇒ accepted=${noLayer.dimensions.accepted.value}; unreadable residual ⇒ ${unreadable.state}/accepted=${unreadable.dimensions.accepted.value}; needs-human ⇒ ${blocked.state}` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armConflict() {
  const problems = [];
  const ref = claudeCodeUiSanitizedRefs().status[0];
  const openResidual = { residualId: "residual:open", state: "candidate", description: "still open", category: null, evidenceRefs: [ref] };
  const closedResidual = { residualId: "residual:closed", state: "closed", description: "closed explicitly", category: null, evidenceRefs: [ref] };
  const adverse = { signalId: "signal-1", kind: "user-dissatisfaction", detail: "the user is still not satisfied", evidenceRefs: [ref] };

  // (1) done + an OPEN residual: the conflict, and BOTH halves are visible in one object.
  const byResidual = A.assessStatus(doneAssessmentInput({ residuals: [openResidual] }));
  if (byResidual.state !== A.ASSESSMENT_CONFLICT_STATE) problems.push(`done + an open residual read as ${byResidual.state}`);
  if (byResidual.conflict !== true) problems.push("the conflict flag is not set for done + an open residual");
  if (byResidual.dimensions.done.value !== "yes" || byResidual.dimensions.accepted.value !== "no") {
    problems.push(`the conflict does not carry done=yes AND accepted=no (done=${byResidual.dimensions.done.value}, accepted=${byResidual.dimensions.accepted.value})`);
  }

  // (2) The same conflict from an ADVERSE SIGNAL alone — so the state names the class of evidence,
  // not one particular producer.
  const bySignal = A.assessStatus(doneAssessmentInput({ residuals: [closedResidual], adverseSignals: [adverse] }));
  if (bySignal.state !== A.ASSESSMENT_CONFLICT_STATE) problems.push(`done + a user-dissatisfaction signal + a CLOSED residual read as ${bySignal.state}`);

  // (3) The conflict is not sticky: close the residual and drop the signal and it is plain done.
  const control = A.assessStatus(doneAssessmentInput({ residuals: [closedResidual] }));
  if (control.state !== "done") problems.push(`done + a closed residual read as ${control.state}, expected done (the conflict must not be sticky)`);
  if (control.conflict !== false) problems.push("the control reports a conflict with nothing opposing it");

  // (4) An acceptance cannot outvote the opposing evidence.
  const contested = A.assessStatus(doneAssessmentInput({ residuals: [openResidual], acceptances: [VALID_ACCEPTANCE] }));
  if (contested.state !== A.ASSESSMENT_CONFLICT_STATE) problems.push(`an acceptance coexisting with an open residual read as ${contested.state}, expected the conflict`);
  if (contested.dimensions.accepted.value !== "no") problems.push(`accepted=${contested.dimensions.accepted.value} with an open residual, expected no`);

  return problems.length === 0
    ? { state: STATE.PASS, detail: `open residual ⇒ ${byResidual.state} (done=${byResidual.dimensions.done.value}, accepted=${byResidual.dimensions.accepted.value}); signal ⇒ ${bySignal.state}; control ⇒ ${control.state}; acceptance vs open residual ⇒ ${contested.state}` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armReadOnly() {
  const problems = [];
  const input = claudeCodeUiRegressionInput(claudeCodeUiSanitizedRefs());
  const before = JSON.stringify(input);
  deepFreeze(input);
  let first;
  let second;
  try {
    first = A.assessStatus(input);
    second = A.assessStatus(input);
  } catch (err) {
    return { state: STATE.FAIL, detail: `assessing a FROZEN input threw — the assessment writes to its input: ${(err && err.message) || err}` };
  }

  if (JSON.stringify(input) !== before) problems.push("the input changed during the assessment");
  if (JSON.stringify(first) !== JSON.stringify(second)) problems.push("two runs on the same input differ — the assessment is not a pure reading");

  // The output's shape is closed, and it carries no field a caller could apply to the store.
  const keys = Object.keys(first);
  if (!sameKeySet(keys, A.ASSESSMENT_OUTPUT_KEYS)) problems.push(`output keys ${keys.join(",")} ≠ declared ${A.ASSESSMENT_OUTPUT_KEYS.join(",")}`);
  for (const forbidden of ["status", "taskStatus", "mutations", "writes", "close", "closedResidualsToWrite"]) {
    if (Object.prototype.hasOwnProperty.call(first, forbidden)) problems.push(`the output carries a writable-looking field "${forbidden}"`);
  }

  // Residual states are COPIED, never rewritten: a candidate stays a candidate and nothing is closed.
  const outputResiduals = [...first.residuals.open, ...first.residuals.closed, ...first.residuals.unknown];
  for (const residual of input.residuals) {
    const seen = outputResiduals.find((entry) => entry.residualId === residual.residualId);
    if (!seen) problems.push(`residual ${residual.residualId} vanished from the output`);
    else if (seen.state !== residual.state) problems.push(`residual ${residual.residualId} came back as ${seen.state}, input said ${residual.state} — the assessment rewrote a closure state`);
  }
  if (first.residuals.closed.length !== 0) problems.push(`the assessment emitted ${first.residuals.closed.length} CLOSED residual(s) from an input with none closed`);

  // Stable across the JSON boundary (PEC-008 will project it, not this module).
  const roundTripped = JSON.parse(JSON.stringify(first));
  if (JSON.stringify(roundTripped) !== JSON.stringify(first)) problems.push("the output is not JSON-round-trippable — a projection could not consume it");

  return problems.length === 0
    ? { state: STATE.PASS, detail: `frozen input unchanged; two runs identical; keys=${keys.length} closedResiduals=0 residualsCopied=${outputResiduals.length}; jsonRoundTrip=ok` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

/** The doc predicate, so the doc arm cannot pass vacuously: it must FAIL on a header with the
 *  constraint removed. */
function headerDocuments(text) {
  // Normalise the comment block first (comment markers off, lines joined) so a clause that WRAPS in
  // the source still reads as one sentence to the predicate — otherwise the check would be about
  // line wrapping rather than about what the doc says.
  const header = String(text)
    .split(/^export /m)[0]
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\/\/\s?/, "").trim())
    .join(" ")
    .replace(/\s+/g, " ");
  const missing = [];
  for (const word of ["done", "accepted", "open", "blocked", "unknown", "done_with_open_evidence"]) {
    if (!new RegExp(`(^|[^a-z_])${word}([^a-z_]|$)`, "m").test(header)) missing.push(`word "${word}"`);
  }
  if (!/NOT-AUTO-CLOSE/.test(header)) missing.push("the NOT-AUTO-CLOSE marker");
  if (!/never writes a residual's state/i.test(header)) missing.push("the 'never writes a residual state' clause");
  if (!/never flips a task's status/i.test(header)) missing.push("the 'never flips a task status' clause");
  return { ok: missing.length === 0, missing };
}

function armDoc() {
  const problems = [];
  const source = fs.readFileSync(path.join(REPO_ROOT, STATUS_ASSESSMENT_REL), "utf8");
  const real = headerDocuments(source);
  if (!real.ok) problems.push(`the module header does not document ${real.missing.join(", ")}`);
  // The predicate must bite: strip the marker and the same check has to fail.
  const stripped = headerDocuments(source.replace(/NOT-AUTO-CLOSE/g, "not-a-rule"));
  if (stripped.ok) problems.push("the doc predicate passed a header with the NOT-AUTO-CLOSE marker removed — it is not load-bearing");
  return problems.length === 0
    ? { state: STATE.PASS, detail: `vocabulary documented in the header; NOT-AUTO-CLOSE present; predicate bites when it is removed (missing=${stripped.missing.length})` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armClaudeCodeUiRegression() {
  const root = CLAUDE_CODE_UI_REGRESSION.defaultRoot;
  if (!fs.existsSync(path.join(root, "tasks"))) {
    return {
      state: STATE.NOT_EVALUATED,
      blocking: false,
      detail: `ClaudeCodeUI checkout absent (${root}) — set CLAUDECODEUI_ROOT to a checkout carrying tasks/${CCUI_DONE_TASK}.md and tasks/${CCUI_FIX_TASK}.md`,
    };
  }
  const { refs, problems } = resolveClaudeCodeUiAnchors(root);
  if (problems.length > 0) return { state: STATE.FAIL, detail: `anchor drift: ${problems.join("; ")}` };

  // The real done task's own AC count must equal the claim count the fixture asserts (otherwise the
  // fixture would be describing a task shape the carrier no longer has).
  const doneTaskText = fs.readFileSync(path.join(root, "tasks", `${CCUI_DONE_TASK}.md`), "utf8");
  const realAcCount = C.sliceFromTaskClaimLayer({ text: doneTaskText, taskId: CCUI_DONE_TASK, section: "AC" }).ledger.counts.claim;
  if (realAcCount !== 4) problems.push(`the real done task carries ${realAcCount} AC claims, the regression fixture assumes 4 — re-read it`);

  const input = claudeCodeUiRegressionInput(refs);
  if (input.subject.requirementRefs.length !== refs.requirement.length) problems.push("the requirement refs were not carried into the subject");

  const assessment = A.assessStatus(input);
  if (assessment.state !== A.ASSESSMENT_CONFLICT_STATE) problems.push(`the regression read as ${assessment.state}, expected ${A.ASSESSMENT_CONFLICT_STATE}`);
  if (assessment.dimensions.done.value !== "yes") problems.push(`done=${assessment.dimensions.done.value} for a task whose frontmatter says status: done`);
  if (assessment.dimensions.accepted.value !== "no") problems.push(`accepted=${assessment.dimensions.accepted.value} — the user never accepted it`);

  // The two links AC4 asks for: the ORIGINAL requirement, and the AC OMISSION.
  const requirementLocators = input.subject.requirementRefs.map((ref) => ref.locator);
  if (requirementLocators.length < 2) problems.push(`requirementRefs=${requirementLocators.length}, expected the requirement title AND its observable condition`);
  for (const ref of input.subject.requirementRefs) {
    const reread = rereadTaskSectionRef(root, ref);
    if (!reread.ok) problems.push(`requirement ref ${ref.locator} is not re-readable: ${reread.reason}`);
  }
  const signalKinds = assessment.evidence.opposing.filter((item) => item.source === "adverse-signal").map((item) => item.kind ?? item.detail.split(":")[0]);
  const detailKinds = assessment.evidence.opposing.filter((item) => item.source === "adverse-signal").map((item) => item.detail);
  if (!detailKinds.some((detail) => detail.startsWith("user-dissatisfaction"))) problems.push("no user-dissatisfaction evidence item came out of the regression");
  if (!detailKinds.some((detail) => detail.startsWith("ac-omission"))) problems.push("no ac-omission evidence item came out of the regression");
  for (const item of assessment.evidence.opposing) {
    for (const ref of item.refs) {
      const reread = rereadTaskSectionRef(root, ref);
      if (!reread.ok) problems.push(`opposing evidence ref ${ref.locator} is not re-readable: ${reread.reason}`);
    }
  }
  if (assessment.residuals.counts.open !== 1) problems.push(`open residuals=${assessment.residuals.counts.open}, expected the one gap the user reported`);

  // Positive control against THIS scenario: the same task WITH an acceptance and the gap closed
  // reads `accepted` — so the conflict is the evidence, not a hard-wired answer.
  const settled = A.assessStatus({
    ...input,
    acceptances: [{ decisionId: "decision-ccui-accepted", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: refs.requirement }],
    residuals: [],
    adverseSignals: [],
    claimLayer: evaluatedLayer({ coverage: input.claimLayer.coverage }),
  });
  if (settled.state !== "accepted") problems.push(`the settled control read as ${settled.state}, expected accepted (the conflict is not hard-wired)`);

  const statusRef = refs.status[0];
  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `root=${root} doneRef=${statusRef.locator} doneHash=${statusRef.excerptHash.slice(0, 15)}… acCount=${realAcCount} requirementRefs=${requirementLocators.join(" , ")} evidence(supporting=${assessment.evidence.supporting.length} opposing=${assessment.evidence.opposing.length} neutral=${assessment.evidence.neutral.length}) signals=${signalKinds.length} residualsOpen=${assessment.residuals.counts.open} ⇒ state=${assessment.state} done=${assessment.dimensions.done.value} accepted=${assessment.dimensions.accepted.value}; settled control ⇒ ${settled.state}`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armLiveResiduals() {
  const reportPath = DEFAULT_PLANTUML_REPORT;
  if (!fs.existsSync(reportPath)) {
    return { state: STATE.NOT_EVALUATED, blocking: false, detail: `real report absent (${reportPath}) — set PLANTUML_JS_ROOT to point at a checkout with the ${PLANTUML_RUN_ID} run` };
  }
  const problems = [];
  let report;
  try {
    report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  } catch (err) {
    return { state: STATE.NOT_EVALUATED, blocking: false, detail: `real report is unreadable (${(err && err.message) || err})` };
  }
  const { root, store } = fixtureStore("pec007-live");
  ingestClaimLayer(store, C.sliceFromReportClaimLayer({ report, reportRunId: PLANTUML_RUN_ID }), "live-report", "2026-12-28T00:00:01.000Z");
  // The report carries goals only as CLAIMS-ABOUT-goals; the goal NODE comes from a real task file
  // (same pairing pec-006's live-sample uses). Without it there is nothing to assess, and inventing
  // a goal node here would be the fixture proving itself.
  const taskFile = path.join(REPO_ROOT, REAL_TASK_REL);
  if (!fs.existsSync(taskFile)) return { state: STATE.FAIL, detail: `${REAL_TASK_REL} is absent — no real goal node to assess` };
  ingestClaimLayer(store, C.sliceFromTaskClaimLayer({ text: fs.readFileSync(taskFile, "utf8"), filePath: REAL_TASK_REL }), "live-task", "2026-12-28T00:00:01.500Z");
  const written = S.writeGraphStore(root, store, "2026-12-28T00:00:02.000Z");
  if (written && written.state && written.state !== "written") problems.push(`store write → ${written.state}`);
  const read = S.readGraphStore(root);
  if (read.state !== "ok") return { state: STATE.FAIL, detail: `the live store did not read back (${read.state}: ${read.reason ?? ""})` };

  const goalId = Object.keys(read.store.nodes).find((id) => id.startsWith("goal:"));
  if (!goalId) return { state: STATE.FAIL, detail: "the real plantuml-js report produced no goal node to assess" };
  const assessment = A.assessStatusOfStore({
    store: read.store,
    subject: { subjectId: goalId, kind: "goal" },
    acceptances: [],
    adverseSignals: [],
    evaluatedAt: "2026-12-28T00:00:03.000Z",
  });

  const openItems = Array.isArray(report.openItems) ? report.openItems.length : 0;
  if (assessment.residuals.counts.open !== openItems) problems.push(`${assessment.residuals.counts.open} open residual(s) out of ${openItems} real open items`);
  if (assessment.residuals.counts.closed !== 0) problems.push(`${assessment.residuals.counts.closed} residual(s) came back CLOSED from a report that closes none`);
  if (assessment.residuals.open.some((residual) => residual.evidenceRefs.length === 0)) problems.push("an open residual carries no evidence ref");
  if (assessment.dimensions.open.value !== "yes") problems.push(`open=${assessment.dimensions.open.value} with ${openItems} open items`);
  if (assessment.state !== "unknown") problems.push(`state=${assessment.state}; with no task-status reading the honest terminal word is unknown`);
  if (!assessment.unevaluated.some((item) => item.aspect === "taskStatus")) problems.push("the missing task-status reading was not recorded as unevaluated");
  if (assessment.readings.relationState !== "evaluated") problems.push(`relationState=${assessment.readings.relationState}, expected evaluated`);

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `report=${PLANTUML_RUN_ID} goal=${goalId} openItems=${openItems} openResiduals=${assessment.residuals.counts.open} closed=0 opposing=${assessment.evidence.opposing.length} relationState=${assessment.readings.relationState} state=${assessment.state} (no board reading ⇒ unknown, not done)`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

// ── SEGMENTS ───────────────────────────────────────────────────────────────────────────────

const SEGMENTS = [
  {
    id: "pec-006",
    task: "PEC-006",
    module: CLAIM_REL,
    arms: () => [
      arm("pec-006:surface", armSurface),
      arm("pec-006:no-redeclaration", armNoRedeclaration),
      arm("pec-006:four-classes", armFourClasses),
      arm("pec-006:edge-evidence", armEdgeEvidence),
      arm("pec-006:polarity", armPolarity),
      arm("pec-006:candidate-not-task", armCandidateNotTask),
      arm("pec-006:zero-relations", armZeroRelations),
      arm("pec-006:self-bite", armSelfBite),
      arm("pec-006:live-sample", armLiveSample),
    ],
  },
  {
    id: "pec-007",
    task: "PEC-007",
    module: STATUS_ASSESSMENT_REL,
    arms: () => [
      arm("pec-007:vocabulary", armAssessmentVocabulary),
      arm("pec-007:done-not-accepted", armDoneNotAccepted),
      arm("pec-007:both-polarities", armBothPolarities),
      arm("pec-007:unknown", armAssessmentUnknown),
      arm("pec-007:conflict", armConflict),
      arm("pec-007:read-only", armReadOnly),
      arm("pec-007:doc", armDoc),
      arm("pec-007:claudecodeui-regression", armClaudeCodeUiRegression),
      arm("pec-007:live-residuals", armLiveResiduals),
    ],
  },
];

// ── RUNNER ─────────────────────────────────────────────────────────────────────────────────

function run(segments) {
  const results = [];
  for (const segment of segments) {
    const modulePath = path.join(REPO_ROOT, segment.module);
    const moduleExists = fs.existsSync(modulePath);
    if (!segment.arms) {
      results.push({
        segment: segment.id,
        task: segment.task,
        arms: [
          {
            name: `${segment.id}:segment`,
            state: STATE.NOT_EVALUATED,
            blocking: false,
            ms: 0,
            detail: moduleExists
              ? `${segment.module} exists but ${segment.task} has not registered its arms in this script — register them here (this is the segment's extension point)`
              : `${segment.module} not landed yet (${segment.task} is not done) — nothing to evaluate`,
          },
        ],
      });
      continue;
    }
    if (!moduleExists) {
      results.push({
        segment: segment.id,
        task: segment.task,
        arms: [{ name: `${segment.id}:segment`, state: STATE.FAIL, blocking: true, ms: 0, detail: `${segment.module} is missing but ${segment.task} registers arms against it` }],
      });
      continue;
    }
    results.push({ segment: segment.id, task: segment.task, arms: segment.arms() });
  }
  return results;
}

function summarize(results) {
  const arms = results.flatMap((result) => result.arms);
  const failed = arms.filter((entry) => entry.state === STATE.FAIL);
  const notEvaluated = arms.filter((entry) => entry.state === STATE.NOT_EVALUATED);
  const blockingNotEvaluated = notEvaluated.filter((entry) => entry.blocking !== false);
  const passed = arms.filter((entry) => entry.state === STATE.PASS);
  let exitCode = 0;
  let verdict = "pass";
  if (failed.length > 0) {
    exitCode = 1;
    verdict = "fail";
  } else if (blockingNotEvaluated.length > 0) {
    exitCode = 3;
    verdict = "not-evaluated";
  }
  return { arms, failed, passed, notEvaluated, blockingNotEvaluated, exitCode, verdict };
}

function render(results) {
  const lines = [`pec-006..007 residual decision · repo=${REPO_ROOT}`];
  for (const result of results) {
    lines.push(`  segment ${result.segment} (${result.task})`);
    for (const entry of result.arms) {
      lines.push(`    [${entry.state}] ${entry.name} — ${entry.detail} (${entry.ms}ms)`);
    }
  }
  const summary = summarize(results);
  lines.push(
    `summary: arms=${summary.arms.length} pass=${summary.passed.length} fail=${summary.failed.length} not-evaluated=${summary.notEvaluated.length} (blocking=${summary.blockingNotEvaluated.length})`,
  );
  lines.push(`verdict: ${summary.verdict} (exit ${summary.exitCode})`);
  return { text: lines.join("\n"), summary };
}

function parseArgs(argv) {
  const options = { check: false, segment: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") options.check = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--segment") options.segment = argv[(i += 1)] ?? null;
    else if (arg.startsWith("--segment=")) options.segment = arg.slice("--segment=".length);
    else throw new Error(`unknown argument ${JSON.stringify(arg)}`);
  }
  return options;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`${(err && err.message) || err}\n`);
    process.exit(2);
  }
  if (!options.check) {
    process.stderr.write("nothing to do — pass --check (and optionally --segment <id>)\n");
    process.exit(2);
  }
  const selected = options.segment ? SEGMENTS.filter((segment) => segment.id === options.segment) : SEGMENTS;
  if (selected.length === 0) {
    process.stderr.write(`unknown segment ${JSON.stringify(options.segment)} — known: ${SEGMENTS.map((s) => s.id).join(", ")}\n`);
    process.exit(2);
  }
  try {
    const results = run(selected);
    const { text, summary } = render(results);
    process.stdout.write(text + "\n");
    if (options.json) process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
    cleanup();
    process.exit(summary.exitCode);
  } catch (err) {
    cleanup();
    process.stderr.write(`checker crashed: ${(err && err.stack) || err}\n`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
