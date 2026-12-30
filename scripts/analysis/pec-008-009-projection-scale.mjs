// pec-008-009-projection-scale.mjs — the SHARED, segmented checker for the PEC projection/scale
// track (PEC-008 projection API, PEC-009 scale validation).
//
// ── WHY ONE SCRIPT FOR TWO TASKS ────────────────────────────────────────────────────────────────
// PEC-009 measures the SAME API PEC-008 defines. A scale number produced by a different reader
// would be a measurement of a second implementation, so both tasks name this one `--check` and
// each owns a segment. PEC-009's segment judges its readings artifact (a file it does not produce
// itself) AND re-runs the bench pipeline at a small size — so 「measured」 is a predicate here, not
// a claim the artifact makes about itself.
//
// ── THE PEC-009 ARMS (each names the AC/DoD clause it mechanizes) ───────────────────────────────
//   artifact        AC1  the artifact's shape: every op present, every reading MEASURED (p50 is one
//                        of the recorded samples) or explicitly not-evaluated with a reason.
//   inputs          AC2  a real Quay slice (count re-checked against this checkout) AND synthetic
//                        inputs padded to 1000/3000 — never only a small fixture.
//   composition      AC3  node/edge counts, source counts, and the two ratios (unknown, zero-relation)
//                        are internally derived — the readings are explainable from the input.
//   growth          AC4  the 1k→3k ratio is classified per op; a superlinear reading is a RECORDED
//                        defect with a follow-up task and a falsifiable attribution, and the input
//                        is never shrunk to make it disappear.
//   incremental     AC3  the dirty query's layers are reported separately (read / diff / diffOnly)
//                        and the diff does not track the change count; the SAME predicates are
//                        re-run on a live store (unchanged→0, 1 flipped→1, no fingerprint→not
//                        unchanged, absent→stale, no store→not-evaluated, duplicate→refused).
//   reproducible    DoD  the benchmark itself is re-executed twice at a small size: counts are
//                        identical and every reading is a real sample.
//   no-external-db  AC4  no new dependency, no second reader, no graph database — checked on the
//                        script's imports and package.json, not on the artifact's own claim.
//   doc             DoD  the measured ceiling, the known bottlenecks, the host readings and the
//                        per-dataset working set are all present.
//   self-bite       —    the predicates above must go RED on mutated artifacts.
//
// ── THE ARMS (each names the AC/DoD clause it mechanizes) ──────────────────────────────────────
//   surface            AC1  the exported API + the versioned vocabulary, compared as DATA through
//                           `describeGraphProjection()` (not restated here).
//   no-redeclaration   AC4  the graph vocabulary is IMPORTED from PEC-002 (PEC-002's own scanner,
//                           reused) and the import direction is one-way: PEC-003..007 never import
//                           the projection (no cycle, no second source of truth). Every required
//                           module is judged on its RESOLVED target (import-graph-check's
//                           resolver), never on a specifier spelling, so a legal file move cannot
//                           turn this arm red; a target the resolver cannot see is `target-missing`,
//                           its OWN value (AC-1096 — 硬规则 3b).
//   four-views         AC1  all four views answer `ok` over ONE real-shaped store, through the
//                           PEC-003..007 modules, with their own rows.
//   identity           AC2  a record carries the SAME store id in every view: every theme's
//                           nodeIds/relationIds and every residual/relation row is found in the
//                           timeline, verbatim. The predicate has a mutation arm (self-bite).
//   metadata           AC3  coverage + unknown + relationCount + relations + datePrecision are
//                           present on ALL FOUR views, 0 included, and the predicate bites on each
//                           removed field.
//   empty-relations    AC3  a store nobody ingested reads `unknown` + reason; a store that ingested
//                           a source asserting no edge reads `evaluated` 0; a store with edges reads
//                           `evaluated` n. Three states, three answers — no fabricated emptiness.
//   pagination         Plan3 a cursor walk returns every row exactly once; a STALE cursor (store
//                           changed) and an INVALID/cross-view cursor are REFUSED, never resumed.
//   refusals           Plan3 an unknown field / unknown view / inverted range / wrong scope / bad
//                           bound is refused with its own code (never answered as if absent).
//   time-basis         AC3  the timeline filters by an explicit window, `undecided-precision` is its
//                           own reading, the observed clock works, and the report display window
//                           (`report.frozenAt`) is NOT reused (PEC-001 C1/R2).
//   themes-identity    Plan2 PEC-004's ledger is the only source of theme identity ids: absent ⇒
//                           not-evaluated + a named unknown item; present ⇒ anchored/proposed ids;
//                           a MERGE ⇒ lineage edges replay out of the journal.
//   residuals          Plan2 open / closed / unreadable buckets AND the subject's PEC-007 decision
//                           (conflict / accepted / not-evaluated). `closed` is NOT `accepted`.
//   read-only          AC4  store + ledger bytes are identical after projecting all four views; two
//                           runs are byte-identical; `authority.writes` is empty behaviourally.
//   serve-reader       AC4  the EXISTING report API/UI contract is unchanged (pinned exports, pinned
//                           route literals, the display window still `report.frozenAt`), and the new
//                           read-only endpoints answer from the same `projectView`. The reader
//                           direction (report-ui imports the projection) is judged on the RESOLVED
//                           target, with `target-missing` as its own value (AC-1096).
//   doc                DoD  the module HEADER carries the version, the four views, the CLI entry and
//                           the time-basis rule; the predicate bites when the rule is removed.
//   self-bite          —   the predicates above must go RED on mutated inputs.
//   live-sample        DoD  REAL Quay task slices (and the real plantuml-js report when present)
//                           ingested and projected; per-view counts + coverage printed for Evidence.
//
// Run: node scripts/analysis/pec-008-009-projection-scale.mjs --check [--segment pec-008|pec-009]

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as C from "../../packages/quay/src/semantic/graph/claim-residual.ts";
import * as T from "../../packages/quay/src/semantic/graph/theme-identity.ts";
import * as P from "../../packages/quay/src/semantic/graph/graph-projection.ts";
import { findFieldRedefinitions } from "./pec-002-graph-contract.mjs";
// The repo's own import instrument — `extractImports` is position-anchored (a commented-out import
// is not an edge) and `resolveSpecifier` maps a relative specifier to a real node. Reused instead of
// a hand-rolled `line.includes(...)` literal: the defect AC-1096 repairs was exactly such a literal,
// and any hand-rolled replacement recovers the same class of bug one layout move later.
import { extractImports, gitLsFiles, resolveSpecifier } from "../../plugin/scripts/import-graph-check.ts";
import * as B from "./pec-009-scale-bench.mjs";
import { THEME_REPORT_FIXTURE, THEME_REPORT_RUN_ID, themeReportFixture } from "./pec-003-005-graph-history.mjs";
import { CLAIM_REPORT_FIXTURE, CLAIM_REPORT_FIXTURE_RUN_ID } from "./pec-006-007-residual-decision.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");

export const STATE = Object.freeze({ PASS: "pass", FAIL: "fail", NOT_EVALUATED: "not-evaluated" });

export const PROJECTION_REL = "packages/quay/src/semantic/graph/graph-projection.ts";
export const REPORT_UI_REL = "packages/quay/src/serve/report-ui.ts";
const REPORT_ROUTES_REL = "packages/quay/src/serve/report-routes.ts";
const SEMANTIC_RELS = [
  "packages/quay/src/semantic/graph/graph-store.ts",
  "packages/quay/src/semantic/graph/theme-identity.ts",
  "packages/quay/src/semantic/graph/history-query.ts",
  "packages/quay/src/semantic/graph/claim-residual.ts",
  "packages/quay/src/semantic/graph/status-assessment.ts",
];

/**
 * The ONE point where this checker couples to code LAYOUT. Commit 4fafa8377 moved the graph contract
 * to `semantic/graph/contract/` and updated every real import, but the arm below still asserted the
 * pre-move specifier `./graph-contract.ts` — so a legal move made the arm report "the projection does
 * not import the contract" while it did. A move must update THIS line and nothing else; if it does
 * not, the arm reports `target-missing` (its own value) instead of a module violation.
 */
export const PROJECTION_CONTRACT_REL = "packages/quay/src/semantic/graph/contract/graph-contract.ts";
/** Every module the projection must IMPORT rather than re-derive, named by its RESOLVED
 *  repo-relative target — never by the specifier's spelling (see judgeResolvedImport). */
export const PROJECTION_REQUIRED_TARGETS = [PROJECTION_CONTRACT_REL, ...SEMANTIC_RELS];

const H = (ch) => `sha256:${String(ch).repeat(64)}`;
const REAL_TASK_IDS = ["PEC-001", "PEC-002", "PEC-003", "PEC-004", "PEC-005", "PEC-006", "PEC-007", "PEC-008"];
const DEFAULT_PLANTUML_ROOT = process.env.PLANTUML_JS_ROOT || "/home/yale/work/plantuml-js";
const PLANTUML_RUN_ID = "run-20261227T232252Z-a03121";
const DEFAULT_PLANTUML_REPORT = path.join(DEFAULT_PLANTUML_ROOT, ".quay", "task-history-reports", PLANTUML_RUN_ID, "report.json");

// ── FIXTURES (exported: plugin/test/pec-graph-projection.test.mjs judges the SAME shapes) ─────

const TEMP_ROOTS = [];
export function tempRootFor(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pec008-${label}-`));
  TEMP_ROOTS.push(root);
  return root;
}

export function cleanupProjectionFixtures() {
  for (const root of TEMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* a scratch dir we cannot remove is not a verdict */
    }
  }
  TEMP_ROOTS.length = 0;
}

function createStoreAt(root, scope, at = "2026-12-28T00:00:00.000Z") {
  const created = S.createGraphStore({ root, workspaceScope: scope, at });
  if (created.state !== "created") throw new Error(`createGraphStore → ${created.state}`);
  return created.store;
}

function ingestOrThrow(store, { sourceKey, fingerprint, slice, at }) {
  const outcome = S.ingestSlice(store, { sourceKey, sourceFingerprint: fingerprint, slice, at });
  if (outcome.state !== "applied" && outcome.state !== "unchanged") {
    throw new Error(`ingestSlice(${sourceKey}) → ${outcome.state}: ${outcome.reason ?? ""} ${(outcome.issues || []).map((i) => i.code).join(",")}`);
  }
  return outcome;
}

/** A task-section ref built through the CONTRACT's own locator derivation (no hand-built locators). */
export function contractRef(fields) {
  const ref = { kind: "task-section", locator: "", excerptHash: H("a"), ...fields };
  ref.locator = G.locatorFor(ref);
  if (ref.locator === null) throw new Error(`cannot derive a locator for ${JSON.stringify(fields)}`);
  return ref;
}

/**
 * ONE real-shaped store carrying every node class the four views need:
 *   · the PEC-003 theme fixture (task + theme + report-section nodes, timed belongs_to/evidenced_by
 *     edges) — cross-checked with PEC-004's fixture, so this file invented nothing;
 *   · the PEC-006 claim fixture (claim / evidence / residual nodes);
 *   · a goal node, claim→goal `supports` edges and ONE residual→goal `unresolved` edge.
 * With all three in one store, a timeline/theme/relation/residual id can be compared in one place.
 */
export function buildProjectionFixtureStore({ label = "fixture", at = "2026-12-28T00:00:00.000Z" } = {}) {
  const root = tempRootFor(label);
  const store = createStoreAt(root, `workspace:${label}`, at);
  const themeSlice = S.sliceFromTaskHistoryReport({ report: THEME_REPORT_FIXTURE, reportRunId: THEME_REPORT_RUN_ID });
  ingestOrThrow(store, {
    sourceKey: `task-history-report:${THEME_REPORT_RUN_ID}`,
    fingerprint: S.fingerprintOfText(JSON.stringify(THEME_REPORT_FIXTURE)),
    slice: themeSlice,
    at: "2026-12-28T00:00:01.000Z",
  });
  const claimLayer = C.sliceFromReportClaimLayer({ report: CLAIM_REPORT_FIXTURE, reportRunId: CLAIM_REPORT_FIXTURE_RUN_ID });
  ingestOrThrow(store, { sourceKey: claimLayer.ledger.sourceKey, fingerprint: S.fingerprintOfText("claim-fixture"), slice: claimLayer.slice, at: "2026-12-28T00:00:02.000Z" });

  // The goal + its explicit links are the caller's assertions, built through PEC-006's builder.
  const residual = claimLayer.slice.nodes.find((node) => node.kind === "residual" && node.id.endsWith("open-1111111111"));
  if (!residual || residual.evidenceRefs.length === 0) throw new Error("the claim fixture produced no cited residual");
  const goalNode = {
    id: "goal:AC-1092",
    kind: "goal",
    label: "PEC-008 projection API",
    attrs: { goalId: "AC-1092" },
    evidenceRefs: [],
    temporal: { at: "2026-12-20T00:00:00.000Z", datePrecision: "millisecond", timeSource: "declared", reason: null },
  };
  // `linkClaimsToGoal` links the claims IN THE SLICE, so the goal is appended to a COPY of the
  // claim slice (never mutating the fixture the zero-edge readings are taken from).
  const linked = C.linkClaimsToGoal(
    {
      ...claimLayer,
      slice: { nodes: [...claimLayer.slice.nodes, goalNode], relations: [...claimLayer.slice.relations], incomplete: [...claimLayer.slice.incomplete] },
    },
    { goalId: "AC-1092", assertedAt: "2026-12-27T10:00:00.000Z", datePrecision: "millisecond" },
  );
  const supportEdges = linked.slice.relations.filter((relation) => relation.kind === "supports" && relation.to === "goal:AC-1092");
  if (supportEdges.length === 0) throw new Error("linkClaimsToGoal asserted no claim→goal edge for the fixture");
  const unresolved = C.buildClaimEdge({
    kind: "unresolved",
    from: residual.id,
    to: "goal:AC-1092",
    evidenceType: "model",
    evidenceRefs: residual.evidenceRefs,
    assertedAt: "2026-12-27T09:00:00.000Z",
    datePrecision: "millisecond",
    note: "PEC-008 fixture: this residual's subject is the goal",
  });
  if (unresolved.state !== "built") throw new Error(`buildClaimEdge(unresolved) → ${unresolved.code}`);
  ingestOrThrow(store, {
    sourceKey: "claim-layer:goal-links",
    fingerprint: S.fingerprintOfText("goal-links"),
    slice: { nodes: [goalNode], relations: [...supportEdges, unresolved.relation], incomplete: [] },
    at: "2026-12-28T00:00:03.000Z",
  });
  S.writeGraphStore(root, store, "2026-12-28T00:00:04.000Z");
  return { root, store };
}

/** Create + resolve + WRITE PEC-004's ledger for a store (the real path, so the projection reads a
 *  ledger file rather than a hand-built object). */
export function writeIdentityLedger(root, store, at = "2026-12-28T00:00:05.000Z") {
  const created = T.createThemeIdentityLedger({ root, workspaceScope: store.workspaceScope, at });
  if (created.state === "not-evaluated") throw new Error(`createThemeIdentityLedger → not-evaluated: ${created.reason}`);
  // `exists` carries the READ, not a ledger — using `created.ledger` there would resolve against
  // `undefined` and report not-evaluated for a perfectly readable ledger.
  const ledger = created.state === "created" ? created.ledger : created.reading.ledger;
  if (!ledger) throw new Error(`createThemeIdentityLedger → exists but the ledger is not readable: ${created.reading.reason ?? created.reading.state}`);
  const observations = T.observationsFromStore(store);
  const resolved = T.resolveThemeIdentities({ ledger, observations, at });
  if (resolved.state !== "resolved") throw new Error(`resolveThemeIdentities → ${resolved.state}: ${resolved.reason}`);
  T.writeThemeIdentityLedger(root, resolved.ledger, at);
  return resolved;
}

/** A store with NO ingested source: create + write only. */
export function bareGraphStore({ label = "bare" } = {}) {
  const root = tempRootFor(label);
  const store = createStoreAt(root, `workspace:${label}`);
  S.writeGraphStore(root, store, "2026-12-28T00:00:01.000Z");
  return { root, store };
}

/** A store that ingested a source which asserted NO edge — 「judged zero」, not 「not looked」. */
export function taskOnlyGraphStore({ label = "task-only" } = {}) {
  const root = tempRootFor(label);
  const store = createStoreAt(root, `workspace:${label}`);
  const text = ["---", "id: fixture-task", "title: A fixture task", "status: ready", "---", "", "## Acceptance Criteria", "", "- [ ] one claim", ""].join("\n");
  ingestOrThrow(store, {
    sourceKey: "task-file:fixture-task",
    fingerprint: S.fingerprintOfText(text),
    slice: S.sliceFromTaskFile({ text, taskId: "fixture-task", filePath: "tasks/fixture-task.md" }),
    at: "2026-12-28T00:00:01.000Z",
  });
  S.writeGraphStore(root, store, "2026-12-28T00:00:02.000Z");
  return { root, store };
}

/** A closed residual whose subject is supplied by the CALLER (no edge asserts it). Only THIS
 *  residual: an acceptance cannot coexist with an unreadable residual state (PEC-007 refuses that
 *  conclusion), so the unreadable case has its own store below. */
export function closedResidualStore({ label = "closed-residual" } = {}) {
  const root = tempRootFor(label);
  const store = createStoreAt(root, `workspace:${label}`);
  const ref = contractRef({ taskId: "PEC-008", section: "Acceptance Criteria", startLine: 36, endLine: 42 });
  const nodes = [
    {
      id: "goal:AC-1092",
      kind: "goal",
      label: "PEC-008 projection API",
      attrs: { goalId: "AC-1092" },
      evidenceRefs: [],
      temporal: { at: "2026-12-20T00:00:00.000Z", datePrecision: "millisecond", timeSource: "declared", reason: null },
    },
    {
      id: "residual:r-closed",
      kind: "residual",
      label: "residual settled with evidence",
      attrs: { description: "the residual this projection was asked to close", status: "closed", category: "scope" },
      evidenceRefs: [ref],
      temporal: { at: "2026-12-21T00:00:00.000Z", datePrecision: "millisecond", timeSource: "declared", reason: null },
    },
  ];
  ingestOrThrow(store, { sourceKey: "claim-layer:closed-fixture", fingerprint: S.fingerprintOfText("closed"), slice: { nodes, relations: [], incomplete: [] }, at: "2026-12-28T00:00:01.000Z" });
  S.writeGraphStore(root, store, "2026-12-28T00:00:02.000Z");
  return { root, store, ref };
}

/** A residual whose closure word is outside RESIDUAL_STATES: neither open nor closed. */
export function unreadableResidualStore({ label = "unreadable-residual" } = {}) {
  const root = tempRootFor(label);
  const store = createStoreAt(root, `workspace:${label}`);
  const ref = contractRef({ taskId: "PEC-008", section: "Acceptance Criteria", startLine: 43, endLine: 47 });
  const nodes = [
    {
      id: "goal:AC-1092",
      kind: "goal",
      label: "PEC-008 projection API",
      attrs: { goalId: "AC-1092" },
      evidenceRefs: [],
      temporal: { at: "2026-12-20T00:00:00.000Z", datePrecision: "millisecond", timeSource: "declared", reason: null },
    },
    {
      id: "residual:r-unreadable",
      kind: "residual",
      label: "residual with an unreadable closure word",
      attrs: { description: "closure word is not in RESIDUAL_STATES", status: "maybe-open", category: "model" },
      evidenceRefs: [ref],
      temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "fixture: no instant recorded" },
    },
  ];
  ingestOrThrow(store, { sourceKey: "claim-layer:unreadable-fixture", fingerprint: S.fingerprintOfText("unreadable"), slice: { nodes, relations: [], incomplete: [] }, at: "2026-12-28T00:00:01.000Z" });
  S.writeGraphStore(root, store, "2026-12-28T00:00:02.000Z");
  return { root, store, ref };
}

/** A single day-precision node, for the `undecided-precision` arm. */
export function dayPrecisionGraphStore({ label = "day-precision" } = {}) {
  const root = tempRootFor(label);
  const store = createStoreAt(root, `workspace:${label}`);
  const nodes = [
    {
      id: "commit:abc1234",
      kind: "commit",
      label: "a commit known only to the day",
      attrs: { sha: "abc1234" },
      evidenceRefs: [contractRef({ kind: "git-commit", commit: "abc1234", excerptHash: H("b") })],
      temporal: { at: "2026-12-27", datePrecision: "day", timeSource: "declared", reason: null },
    },
  ];
  ingestOrThrow(store, { sourceKey: "commit:day-fixture", fingerprint: S.fingerprintOfText("day"), slice: { nodes, relations: [], incomplete: [] }, at: "2026-12-28T00:00:01.000Z" });
  S.writeGraphStore(root, store, "2026-12-28T00:00:02.000Z");
  return { root, store };
}

// ── PREDICATES SHARED BY THE ARMS, THE SELF-BITE AND THE UNIT TEST ───────────────────────────

/** AC3 as one predicate: EVERY view carries coverage, unknown, an explicit relation count, its
 *  relation reading and a date-precision reading. Absent = fail (an omitted field is not "none"). */
export function carriesProjectionMetadata(result) {
  if (!result || typeof result !== "object") return false;
  if (!(P.PROJECTION_VIEWS || []).includes(result.view)) return false;
  if (!(P.PROJECTION_STATES || []).includes(result.state)) return false;
  if (!Object.prototype.hasOwnProperty.call(result, "relationCount")) return false;
  if (typeof result.relationCount !== "number") return false;
  const relations = result.relations;
  if (!relations || typeof relations !== "object") return false;
  if (!(G.RELATION_STATES || []).includes(relations.state)) return false;
  if (!Array.isArray(relations.relations)) return false;
  if (relations.state === "evaluated" && relations.reason !== null) return false;
  if (relations.state !== "evaluated" && typeof relations.reason !== "string") return false;
  const coverage = result.coverage;
  if (!coverage || typeof coverage !== "object" || !(G.COVERAGE_STATES || []).includes(coverage.state)) return false;
  if (!Array.isArray(coverage.includedSources) || !Array.isArray(coverage.excludedSources)) return false;
  const unknown = result.unknown;
  if (!unknown || typeof unknown !== "object" || !(G.UNKNOWN_STATES || []).includes(unknown.state)) return false;
  if (typeof unknown.count !== "number" || !Array.isArray(unknown.items)) return false;
  if (unknown.count < unknown.items.length) return false;
  if (unknown.count > unknown.items.length && unknown.truncated !== true) return false;
  const precision = result.datePrecision;
  if (!precision || typeof precision !== "object") return false;
  if (!precision.store || !precision.store.nodes || !precision.store.relations) return false;
  if (!precision.rows || !precision.rows.nodes || !precision.rows.relations) return false;
  if (typeof precision.undatedRowCount !== "number") return false;
  const basis = result.timeBasis;
  if (!basis || basis.perItemTimestamps !== true || basis.reportDisplayWindow !== false) return false;
  return true;
}

/** AC3's other half: the relation reading is HONEST. `evaluated` may say 0 only when some source was
 *  actually ingested; `unknown` must carry a reason and may not carry relations. */
export function relationReadingIsHonest(result) {
  if (!result || !result.relations) return false;
  const { relations, relationCount, store } = result;
  if (relations.state === "evaluated") {
    if (relationCount !== relations.relations.length) return false;
    if (relationCount === 0 && !(store.sourceCount > 0)) return false;
    return relations.reason === null;
  }
  if (relations.state === "unknown") return relationCount === 0 && relations.relations.length === 0 && typeof relations.reason === "string" && relations.reason !== "";
  return relationCount === 0 && relations.relations.length === 0 && typeof relations.reason === "string";
}

/** AC2 as one predicate: the id set each view exposes is a SUBSET of the timeline's id set (rows
 *  AND the unknown ledger, which also names ids). A view-local id breaks it. */
export function idsAgreeAcrossViews(views) {
  const timeline = views.timeline;
  if (!timeline || timeline.state !== "ok") return false;
  const timelineIds = new Set([...timeline.rows.map((row) => row.id), ...timeline.unknown.items.flatMap((item) => item.affectedNodeIds)]);
  const problems = [];
  for (const row of views.themes ? views.themes.rows : []) {
    if (!timelineIds.has(row.id)) problems.push(`theme row ${row.id}`);
    for (const id of [...row.nodeIds, ...row.relationIds]) if (!timelineIds.has(id)) problems.push(`theme ${row.id} member ${id}`);
  }
  for (const row of views.relations ? views.relations.rows : []) {
    if (!timelineIds.has(row.id)) problems.push(`relation row ${row.id}`);
  }
  for (const row of views.residuals ? views.residuals.rows : []) {
    if (!timelineIds.has(row.id)) problems.push(`residual row ${row.id}`);
    if (row.subjectId !== null && !timelineIds.has(row.subjectId) && !timelineIds.has(`task:${row.subjectId}`)) {
      problems.push(`residual ${row.id} subject ${row.subjectId}`);
    }
  }
  return problems.length === 0 ? true : problems;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// ── HARNESS ─────────────────────────────────────────────────────────────────────────────────

function arm(name, fn) {
  const started = Date.now();
  try {
    const ran = fn();
    return { name, state: ran.state, detail: ran.detail, blocking: ran.blocking !== false, ms: Date.now() - started };
  } catch (err) {
    return { name, state: STATE.FAIL, detail: `arm threw: ${(err && err.stack) || err}`, blocking: true, ms: Date.now() - started };
  }
}

async function asyncArm(name, fn) {
  const started = Date.now();
  try {
    const ran = await fn();
    return { name, state: ran.state, detail: ran.detail, blocking: ran.blocking !== false, ms: Date.now() - started };
  } catch (err) {
    return { name, state: STATE.FAIL, detail: `arm threw: ${(err && err.stack) || err}`, blocking: true, ms: Date.now() - started };
  }
}

const pass = (detail) => ({ state: STATE.PASS, detail });
const fail = (detail) => ({ state: STATE.FAIL, detail });
// Fail-closed default (硬规则 3b): a reading that did not look BLOCKS the verdict unless its own
// producer declares the absence is by design (the declaration-style segment gate in `run()` says
// `blocking: false` explicitly, because a segment that has not landed is not an instrument fault).
// The opposite default let an enumeration failure print `verdict: pass` next to two arms that said
// "did not look" — the two facts shared one output shape.
const notEvaluated = (detail, blocking = true) => ({ state: STATE.NOT_EVALUATED, detail, blocking });

// ── RESOLVED-TARGET JUDGMENT (AC-1096) ──────────────────────────────────────────────────────
//
// 「module A imports module B」 must be judged on the node the specifier RESOLVES to, never on the
// specifier's spelling. The specifier is a pointer; the target is the fact. Judging the pointer made
// a legal file move (4fafa8377) print a module violation that did not exist — the reading had stopped
// reflecting the actual, and the reader had no way to tell that from "the layer really imports nothing"
// (硬规则 4b / 4c).

/**
 * Resolve a module's relative import edges to repo-relative node ids. Only relative specifiers can
 * name a repo node (`resolveSpecifier` returns null for `node:`/bare imports, which is not a verdict
 * about the module). `extractImports` reads statement POSITION: a specifier written inside a comment
 * or a string is not an edge (硬规则 2).
 */
export function resolvedRelativeEdges({ source, fromRel, nodes }) {
  const nodeSet = nodes instanceof Set ? nodes : new Set(nodes ?? []);
  return extractImports(source)
    .map((entry) => ({ spec: entry.spec, line: entry.line, kind: entry.kind, target: resolveSpecifier(fromRel, entry.spec, nodeSet) }))
    .filter((entry) => entry.target !== null);
}

/**
 * THREE values, because the accident this repair exists for was one value standing for two facts
 * (硬规则 3b):
 *   pass   (`resolved-import`)  an import edge RESOLVES to the target module
 *   fail   (`no-import`)        no edge resolves to it — the module really does not import the target
 *   fail   (`target-missing`)   the target is absent from the node set / disk: the checker's CONSTANT
 *                               and the code LAYOUT disagree. Never printed in the shape of
 *                               `no-import`: that blames the module for the checker's own stale path.
 * The two failure values are separately named in `value` AND distinguishable in `detail`, so a caller
 * never has to re-derive which one it got.
 */
export function judgeResolvedImport({ edges, fromRel, targetRel, targetExists = true, consequence = "it would be re-deriving that layer" }) {
  const expected = path.join(REPO_ROOT, targetRel);
  // The checker-side fact is decided FIRST and independently of the edges: if the constant names a
  // module the layout no longer has, the reading must say so even when some edge happens to resolve
  // (a contradiction is still "the constant is stale"), never silently pass.
  if (!targetExists) {
    return {
      state: STATE.FAIL,
      value: "target-missing",
      detail: `target-missing: ${targetRel} is not present (expected at ${expected}) — the checker's target constant and the code layout disagree; this is NOT "${fromRel} does not import it"`,
    };
  }
  const hits = edges.filter((edge) => edge.target === targetRel);
  if (hits.length === 0) {
    const seen = edges.length === 0 ? "none" : edges.map((edge) => `${edge.spec}@L${edge.line}→${edge.target}`).join(", ");
    return {
      state: STATE.FAIL,
      value: "no-import",
      detail: `${fromRel} has no import edge that RESOLVES to ${targetRel} (relative imports seen: ${seen}) — ${consequence}`,
    };
  }
  return {
    state: STATE.PASS,
    value: "resolved-import",
    detail: `${fromRel} → ${targetRel} via ${hits.map((edge) => `${edge.spec}@L${edge.line} (${edge.kind})`).join(", ")} — matched on the resolved target, not the spelling`,
  };
}

/** The node set for resolution, or a BLOCKING NOT-EVALUATED reading when the modules cannot be
 *  enumerated: with no node set every specifier resolves to null and the arms would report "does
 *  not import" for every module — a false red of exactly the kind this file is being repaired for.
 *  BLOCKING, because the failure is the INSTRUMENT's (git could not enumerate the checkout), not a
 *  fact about the modules: a caller that cannot distinguish "could not look" from "looked and it
 *  was clean" has no reading at all (硬规则 3b), and AC-1092's criterion is this script alone, so
 *  nothing downstream would catch it. State stays `not-evaluated` (never `fail`): `1374fe9e5` fixed
 *  the direction where an instrument failure was printed as "the module stopped importing".
 *  `lsFiles` is injectable ONLY so a test drives this very failure path (a re-implementation in the
 *  test would prove nothing about resolveNodes); the default is the production enumerator. */
export function resolveNodes({ lsFiles = gitLsFiles } = {}) {
  try {
    return { nodes: new Set(lsFiles(REPO_ROOT)) };
  } catch (err) {
    return { unevaluated: notEvaluated(`cannot enumerate repo modules (${err && err.message}) — the import targets could not be resolved, so this arm did not look`) };
  }
}

function targetPresent(targetRel) {
  return fs.existsSync(path.join(REPO_ROOT, targetRel));
}

/** The reader direction (AC4): report-ui must IMPORT the projection API. Judged on the resolved
 *  target for the same reason as the projection's imports — the arm used to spell
 *  `from "../semantic/graph-projection.ts"` and went red when the module moved into `graph/`. */
export function judgeReaderDirection({ source, nodes, fromRel = REPORT_UI_REL, targetRel = PROJECTION_REL, targetExists = true }) {
  return judgeResolvedImport({
    edges: resolvedRelativeEdges({ source, fromRel, nodes }),
    fromRel,
    targetRel,
    targetExists,
    consequence: "the report surface must read the projection API, not a second reader",
  });
}

/**
 * Arm `pec-008:no-redeclaration`'s import predicate, as its OWN function so a test drives exactly
 * what the arm runs (a re-implementation in the test would prove nothing about the arm).
 * Every required module must be reachable through an import edge that RESOLVES to it; a required
 * module the checker's constant cannot see is reported as `target-missing`, never as "does not
 * import". `targetExists` is injectable for the same reason the reading is: the test must be able to
 * drive the "constant and layout disagree" direction without deleting a file from the tree.
 */
export function judgeProjectionImports({ source, nodes, targetExists = (targetRel) => targetPresent(targetRel) && (nodes instanceof Set ? nodes : new Set(nodes ?? [])).has(targetRel) }) {
  const nodeSet = nodes instanceof Set ? nodes : new Set(nodes ?? []);
  const edges = resolvedRelativeEdges({ source, fromRel: PROJECTION_REL, nodes: nodeSet });
  const problems = [];
  const imported = [];
  const targetMissing = [];
  for (const targetRel of PROJECTION_REQUIRED_TARGETS) {
    // One judgment per required module, always — the target's presence is checked before its edges,
    // so a stale constant can never be masked by another module's healthy edge.
    const judged = judgeResolvedImport({ edges, fromRel: PROJECTION_REL, targetRel, targetExists: targetExists(targetRel) });
    if (judged.state === STATE.PASS) {
      const hits = edges.filter((edge) => edge.target === targetRel);
      imported.push(`${targetRel} via ${hits.map((edge) => `${edge.spec}@L${edge.line}`).join("+")}`);
      continue;
    }
    problems.push(judged.detail);
    if (judged.value === "target-missing") targetMissing.push(targetRel);
  }
  return { problems, imported, targetMissing, edges };
}

// ── ARMS: surface / reuse / views ───────────────────────────────────────────────────────────

function armSurface() {
  const problems = [];
  const described = P.describeGraphProjection();
  const required = ["projectView", "projectAll", "describeGraphProjection", "mintProjectionCursor", "PROJECTION_VIEWS", "PROJECTION_STATES", "PROJECTION_REFUSAL_CODES", "PROJECTION_TIME_BASIS", "GRAPH_PROJECTION_SCHEMA_VERSION"];
  for (const symbol of required) if (!(symbol in P)) problems.push(`missing export "${symbol}"`);
  if (described.version !== P.GRAPH_PROJECTION_SCHEMA_VERSION) problems.push("describeGraphProjection().version disagrees with the constant");
  const four = ["timeline", "themes", "relations", "residuals"];
  if (JSON.stringify([...described.views]) !== JSON.stringify(four)) problems.push(`views=${JSON.stringify(described.views)}, expected ${JSON.stringify(four)}`);
  if (described.viewsOutsideContract.length > 0) problems.push(`views outside the declared set: ${described.viewsOutsideContract.join(",")}`);
  if (described.states.length !== 3) problems.push(`states=${described.states.length}, expected 3 (ok|refused|not-evaluated)`);
  if (described.authority.writes.length !== 0) problems.push(`the declared write surface is ${described.authority.writes.join(",")} — the projection must have none`);
  if (described.authority.usesExternalGraphDatabase !== false) problems.push("the vocabulary declares an external graph database");
  if (described.authority.reusesReportDisplayWindow !== false) problems.push("the vocabulary says the report display window is reused");
  if (described.authority.createsReport !== false) problems.push("the vocabulary says a report is created");
  if (described.timeBasis.perItemTimestamps !== true) problems.push("timeBasis.perItemTimestamps is not true");
  if (described.timeBasis.reportDisplayWindow !== false) problems.push("timeBasis.reportDisplayWindow is not false");
  // The refusal vocabulary must cover every state that is not ok — a code nobody declared could be
  // pushed and a consumer could not enumerate it.
  for (const code of ["PROJECTION_UNKNOWN_FIELD", "PROJECTION_CURSOR_STALE", "PROJECTION_CURSOR_INVALID", "PROJECTION_SCOPE_MISMATCH", "PROJECTION_STORE_ABSENT"]) {
    if (!described.refusalCodes.includes(code)) problems.push(`refusal code ${code} is not declared`);
  }
  if (described.responseKeys.length !== P.PROJECTION_RESPONSE_KEYS.length) problems.push("describe() and PROJECTION_RESPONSE_KEYS disagree about the response shape");
  // Per-view query fields: a view may only answer what it can evaluate, and every view must accept
  // the shared pagination/window fields.
  for (const view of described.views) {
    const fields = P.VIEW_QUERY_FIELDS ? P.VIEW_QUERY_FIELDS[view] : null;
    if (!fields) {
      problems.push(`VIEW_QUERY_FIELDS has no entry for ${view}`);
      continue;
    }
    for (const shared of ["view", "from", "to", "clock", "limit", "cursor"]) if (!fields.includes(shared)) problems.push(`${view} refuses the shared field ${shared}`);
  }
  // The response shape of every ANSWER must be the declared key set (no invented field, no omission).
  const { root } = buildProjectionFixtureStore({ label: "surface" });
  const result = P.projectView({ root, query: { view: "timeline" } });
  const missing = described.responseKeys.filter((key) => !hasOwn(result, key));
  const extra = Object.keys(result).filter((key) => !described.responseKeys.includes(key));
  if (missing.length > 0) problems.push(`response omits declared key(s): ${missing.join(",")}`);
  if (extra.length > 0) problems.push(`response carries undeclared key(s): ${extra.join(",")}`);
  return problems.length === 0
    ? pass(`version=${described.version} views=${described.views.join("|")} states=${described.states.join("|")} refusals=${described.refusalCodes.length} responseKeys=${described.responseKeys.length} writes=0`)
    : fail(problems.join("; "));
}

function armNoRedeclaration() {
  const problems = [];
  // PEC-002's scanner, reused: the graph vocabulary must be IMPORTED, not restated.
  const findings = findFieldRedefinitions(REPO_ROOT, ["scripts/analysis/pec-002-graph-contract.mjs", "scripts/analysis/pec-008-009-projection-scale.mjs"]);
  const mine = findings.filter((finding) => finding.file === PROJECTION_REL);
  if (mine.length > 0) problems.push(`the projection restates the graph vocabulary: ${mine.map((f) => `${f.kind}:${f.detail}`).join(", ")}`);

  const source = fs.readFileSync(path.join(REPO_ROOT, PROJECTION_REL), "utf8");
  // The judgment is on the RESOLVED target (see the RESOLVED-TARGET JUDGMENT section): a required
  // module is imported when SOME import edge of the projection resolves to that module's node — not
  // when some line happens to contain a specifier string. A target that is absent from the layout is
  // `target-missing`, its own value; if the modules cannot be enumerated at all, the arm says so
  // instead of reporting six false "does not import"s.
  const resolved = resolveNodes();
  if (resolved.unevaluated) return resolved.unevaluated;
  const judged = judgeProjectionImports({ source, nodes: resolved.nodes });
  problems.push(...judged.problems);
  // One-way dependency: none of PEC-003..007 imports the projection (that would be a cycle). Same
  // rule as above — the other module's edge must RESOLVE to the projection, not merely spell it.
  for (const rel of SEMANTIC_RELS) {
    const text = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    const importsProjection = resolvedRelativeEdges({ source: text, fromRel: rel, nodes: resolved.nodes }).some((edge) => edge.target === PROJECTION_REL);
    if (importsProjection) problems.push(`${rel} imports graph-projection — the projection is a CONSUMER, never a dependency`);
  }
  // No external graph database, by import position (comments mentioning it are not imports).
  const importLines = source.split(/\r?\n/).filter((line) => /^\s*import\s/.test(line));
  for (const line of importLines) {
    if (/from\s+"(neo4j|arangojs|gremlin|dgraph|@aws-sdk\/client-neptune)/.test(line)) problems.push(`the projection imports an external graph database: ${line.trim()}`);
  }
  return problems.length === 0
    ? pass(`redefinitions=${findings.length} (none in the projection); imports ${PROJECTION_REQUIRED_TARGETS.length} modules on the RESOLVED target (${judged.imported.join(", ")}; contract target ${PROJECTION_CONTRACT_REL}); none of them imports it; no external graph database`)
    : fail(`${judged.targetMissing.length > 0 ? `target-missing:${judged.targetMissing.length} ` : ""}${problems.join("; ")}`);
}

function armFourViews() {
  const problems = [];
  const { root } = buildProjectionFixtureStore({ label: "four-views" });
  writeIdentityLedger(root, S.readGraphStore(root).store);
  const views = P.projectAll({ root, query: {} });
  for (const view of ["timeline", "themes", "relations", "residuals"]) {
    if (views[view].state !== "ok") problems.push(`${view} → ${views[view].state} ${views[view].code ?? ""}: ${views[view].reason ?? ""}`);
    if (!carriesProjectionMetadata(views[view])) problems.push(`${view} omits part of the metadata contract`);
    if (views[view].rows.length === 0) problems.push(`${view} returned NO row over a store that carries ${view} data`);
  }
  // Each view's readings must quote the store's own counts, not a view-local guess.
  const relationCount = Object.keys(S.readGraphStore(root).store.relations).length;
  for (const view of ["timeline", "themes", "relations", "residuals"]) {
    if (views[view].relationCount !== relationCount) problems.push(`${view}.relationCount=${views[view].relationCount}, store has ${relationCount}`);
    if (views[view].relationScope !== "store") problems.push(`${view}.relationScope is not "store"`);
  }
  if (views.relations.rows.length !== relationCount) problems.push(`relations view rows=${views.relations.rows.length}, store has ${relationCount} relation(s)`);
  if (views.residuals.readings.decisionSource !== "not-supplied") problems.push("the residuals view did not say the decision source was not supplied");
  if (views.residuals.rows.some((row) => row.decision.kind !== "not-evaluated")) problems.push("a residual decision was produced without any decision source");
  return problems.length === 0
    ? pass(`timeline=${views.timeline.page.total} themes=${views.themes.page.total} relations=${views.relations.page.total} residuals=${views.residuals.page.total} (store relations=${relationCount}) coverage=${views.timeline.coverage.state}`)
    : fail(problems.join("; "));
}

function armIdentity() {
  const problems = [];
  const { root } = buildProjectionFixtureStore({ label: "identity" });
  writeIdentityLedger(root, S.readGraphStore(root).store);
  const views = P.projectAll({ root, query: {} });
  const agreed = idsAgreeAcrossViews(views);
  if (agreed !== true) problems.push(`ids do not agree across views: ${Array.isArray(agreed) ? agreed.join(", ") : String(agreed)}`);

  // The id must BE the store's natural key, not a view ordinal: a theme row's id is `theme:<id>`,
  // a relation row's id is the store's `<kind>:<from>-><to>`.
  for (const row of views.themes.rows) {
    if (row.id !== `theme:${row.themeId}`) problems.push(`theme row id ${row.id} is not theme:<themeId>`);
  }
  for (const row of views.relations.rows) {
    if (!row.id.startsWith(`${row.kind}:`) || !row.id.includes("->")) problems.push(`relation row id ${row.id} is not <kind>:<from>-><to>`);
  }
  for (const row of views.residuals.rows) if (!row.id.startsWith("residual:")) problems.push(`residual row id ${row.id} is not a residual node id`);

  // Same record in the TWO views the AC names explicitly.
  const timelineRelationIds = new Set(views.timeline.rows.filter((row) => row.perspective === "relation").map((row) => row.id));
  for (const row of views.relations.rows) if (!timelineRelationIds.has(row.id)) problems.push(`relation ${row.id} is not in the timeline`);
  const timelineNodeIds = new Set([...views.timeline.rows.filter((row) => row.perspective === "node").map((row) => row.id), ...views.timeline.unknown.items.flatMap((item) => item.affectedNodeIds)]);
  for (const row of views.themes.rows) if (!timelineNodeIds.has(row.id)) problems.push(`theme ${row.id} is not in the timeline`);

  // The predicate must BITE: a view-local id must break it.
  const mutated = JSON.parse(JSON.stringify(views));
  mutated.themes.rows[0].id = "row-1";
  if (idsAgreeAcrossViews(mutated) === true) problems.push("the identity predicate passed a theme row with a view-local id — it is not load-bearing");

  return problems.length === 0
    ? pass(`timeline ids=${views.timeline.rows.length}+${views.timeline.unknown.items.length} unknown; themes=${views.themes.rows.length} relations=${views.relations.rows.length} residuals=${views.residuals.rows.length}; every id found in the timeline; view-local id rejected`)
    : fail(problems.join("; "));
}

function armMetadata() {
  const problems = [];
  const { root } = buildProjectionFixtureStore({ label: "metadata" });
  writeIdentityLedger(root, S.readGraphStore(root).store);
  const views = P.projectAll({ root, query: {} });
  for (const view of P.PROJECTION_VIEWS) {
    const result = views[view];
    if (!carriesProjectionMetadata(result)) problems.push(`${view} fails the metadata predicate`);
    if (!relationReadingIsHonest(result)) problems.push(`${view} carries a DISHONEST relation reading: ${JSON.stringify({ state: result.relations.state, relationCount: result.relationCount, sources: result.store.sourceCount, reason: result.relations.reason })}`);
    if (result.datePrecision.store.nodes === undefined) problems.push(`${view} carries no store-wide date precision`);
    for (const precision of Object.values(result.datePrecision.rows.nodes)) if (typeof precision !== "number") problems.push(`${view} datePrecision.rows.nodes carries a non-number`);
  }
  // The relation count must be present on EVERY view even when it is 0.
  const bare = bareGraphStore({ label: "metadata-bare" });
  const bareViews = P.projectAll({ root: bare.root, query: {} });
  for (const view of P.PROJECTION_VIEWS) {
    const result = bareViews[view];
    if (!hasOwn(result, "relationCount") || result.relationCount !== 0) problems.push(`${view} over a bare store does not report relationCount 0 explicitly`);
    if (!carriesProjectionMetadata(result)) problems.push(`${view} over a bare store fails the metadata predicate`);
  }
  // BITE: removing any one of the five fields must fail the predicate.
  const healthy = JSON.parse(JSON.stringify(views.timeline));
  if (!carriesProjectionMetadata(healthy)) problems.push("the healthy timeline fails the metadata predicate");
  for (const field of ["coverage", "unknown", "relationCount", "relations", "datePrecision", "timeBasis"]) {
    const mutated = JSON.parse(JSON.stringify(healthy));
    delete mutated[field];
    if (carriesProjectionMetadata(mutated)) problems.push(`the metadata predicate passed a result without ${field}`);
  }
  const booleanState = JSON.parse(JSON.stringify(healthy));
  booleanState.relations.state = false;
  if (carriesProjectionMetadata(booleanState)) problems.push("a boolean relation state passed the metadata predicate (false must not stand in for a state word)");
  return problems.length === 0
    ? pass(`four views carry coverage/unknown/relationCount/relations/datePrecision/timeBasis; bare store reports 0 explicitly; six mutations all bit`)
    : fail(problems.join("; "));
}

function armEmptyRelations() {
  const problems = [];
  // (1) nobody ingested ⇒ unknown + reason (NOT "evaluated 0").
  const bare = bareGraphStore({ label: "empty-bare" });
  const bareResult = P.projectView({ root: bare.root, query: { view: "relations" } });
  if (bareResult.state !== "ok") problems.push(`bare store projection → ${bareResult.state}`);
  if (bareResult.relationCount !== 0) problems.push(`bare store relationCount=${bareResult.relationCount}, expected 0`);
  if (bareResult.relations.state !== "unknown") problems.push(`bare store relations.state=${bareResult.relations.state}, expected unknown (nothing was looked at)`);
  if (typeof bareResult.relations.reason !== "string" || bareResult.relations.reason === "") problems.push("the bare store's unknown relation reading carries no reason");
  if (!relationReadingIsHonest(bareResult)) problems.push("the bare store's reading fails the honesty predicate");

  // (2) a source WAS ingested and asserted no edge ⇒ evaluated 0, with full coverage.
  const taskOnly = taskOnlyGraphStore({ label: "empty-task" });
  const taskResult = P.projectView({ root: taskOnly.root, query: { view: "relations" } });
  if (taskResult.relations.state !== "evaluated") problems.push(`task-only store relations.state=${taskResult.relations.state}, expected evaluated (a source was ingested)`);
  if (taskResult.relationCount !== 0) problems.push(`task-only store relationCount=${taskResult.relationCount}, expected 0`);
  if (taskResult.coverage.state !== "full") problems.push(`task-only store coverage=${taskResult.coverage.state}, expected full`);
  if (!relationReadingIsHonest(taskResult)) problems.push("the task-only store's zero reading fails the honesty predicate");

  // (3) positive control: edges present ⇒ evaluated n (so (2)'s zero is not an artifact).
  const fixture = buildProjectionFixtureStore({ label: "empty-control" });
  const control = P.projectView({ root: fixture.root, query: { view: "relations" } });
  if (control.relations.state !== "evaluated" || control.relationCount === 0) problems.push(`control store reads ${control.relations.state}/${control.relationCount}, expected evaluated/>0`);
  if (control.rows.length !== control.relationCount) problems.push(`control rows=${control.rows.length} ≠ relationCount=${control.relationCount}`);
  for (const row of control.rows) {
    if (row.evidenceRefs.length === 0) problems.push(`${row.id} carries no evidenceRef (a relation without re-readable evidence)`);
    if (row.evidenceOk !== true) problems.push(`${row.id} is projected as not-re-readable`);
  }

  // (4) BITE: the honesty predicate must reject "evaluated 0" with no ingested source, and a count
  //     that disagrees with its own relation list.
  const disguised = JSON.parse(JSON.stringify(bareResult));
  disguised.relations = { state: "evaluated", relations: [], reason: null };
  if (relationReadingIsHonest(disguised)) problems.push('the honesty predicate accepted "evaluated 0" over a store with no ingested source');
  const miscounted = JSON.parse(JSON.stringify(control));
  miscounted.relationCount = 0;
  if (relationReadingIsHonest(miscounted)) problems.push("the honesty predicate accepted a relation count that disagrees with its own relation list");

  return problems.length === 0
    ? pass(`no-ingest ⇒ unknown(0); task-only ⇒ evaluated(0) coverage=full; control ⇒ evaluated(${control.relationCount}) all edges re-readable; two mutations bit`)
    : fail(problems.join("; "));
}

// ── ARMS: pagination / refusals / time basis ────────────────────────────────────────────────

function walkAll(root, query) {
  const ids = [];
  let cursor = null;
  const pages = [];
  for (let page = 0; page < 50; page += 1) {
    const result = P.projectView({ root, query: { ...query, cursor } });
    if (result.state !== "ok") return { error: `${result.state}:${result.code}:${result.reason}` };
    pages.push(result);
    ids.push(...result.rows.map((row) => row.id));
    cursor = result.page.nextCursor;
    if (!cursor) return { ids, pages };
  }
  return { error: "the cursor walk did not terminate within 50 pages" };
}

function armPagination() {
  const problems = [];
  const fixture = buildProjectionFixtureStore({ label: "pagination" });
  writeIdentityLedger(fixture.root, S.readGraphStore(fixture.root).store);
  for (const view of P.PROJECTION_VIEWS) {
    const whole = P.projectView({ root: fixture.root, query: { view, limit: 200 } });
    // A page size BELOW the row count, so the walk is actually paginated even for a short view.
    const limit = whole.page.total > 2 ? 2 : 1;
    const walk = walkAll(fixture.root, { view, limit });
    if (walk.error) {
      problems.push(`${view}: ${walk.error}`);
      continue;
    }
    if (walk.ids.length !== whole.page.total) problems.push(`${view}: cursor walk returned ${walk.ids.length} row(s), one page returned ${whole.page.total}`);
    if (new Set(walk.ids).size !== walk.ids.length) problems.push(`${view}: the cursor walk repeated a row`);
    if (JSON.stringify(walk.ids) !== JSON.stringify(whole.rows.map((row) => row.id))) problems.push(`${view}: the cursor walk is not the same ORDER as one big page`);
    const expectedPages = whole.page.total === 0 ? 1 : Math.ceil(whole.page.total / limit);
    if (walk.pages.length !== expectedPages) problems.push(`${view}: limit=${limit} produced ${walk.pages.length} page(s), expected ${expectedPages} over ${whole.page.total} row(s)`);
    if (whole.page.total > limit && walk.pages.length < 2) problems.push(`${view}: pagination was not exercised`);
    for (const page of walk.pages) {
      if (page.page.limit !== limit) problems.push(`${view}: a page reports limit=${page.page.limit}`);
      if (!carriesProjectionMetadata(page)) problems.push(`${view}: a page fails the metadata predicate`);
    }
  }

  // A STALE cursor (the graph moved) must be refused, never resumed.
  const first = P.projectView({ root: fixture.root, query: { view: "timeline", limit: 2 } });
  if (!first.page.nextCursor) return fail("the fixture produced no nextCursor to test staleness with");
  const store = S.readGraphStore(fixture.root).store;
  ingestOrThrow(store, {
    sourceKey: "task-file:late-arrival",
    fingerprint: S.fingerprintOfText("late"),
    slice: S.sliceFromTaskFile({ text: "---\nid: late\ntitle: Late\nstatus: todo\n---\n## Acceptance Criteria\n\n- [ ] late\n", taskId: "late", filePath: "tasks/late.md" }),
    at: "2026-12-28T00:00:09.000Z",
  });
  S.writeGraphStore(fixture.root, store, "2026-12-28T00:00:10.000Z");
  const stale = P.projectView({ root: fixture.root, query: { view: "timeline", limit: 2, cursor: first.page.nextCursor } });
  if (stale.state !== "refused" || stale.code !== "PROJECTION_CURSOR_STALE") problems.push(`a cursor minted before an ingest → ${stale.state}/${stale.code}, expected refused/PROJECTION_CURSOR_STALE`);
  if (stale.rows.length !== 0) problems.push("a stale cursor still returned rows");

  // An INVALID token and a CROSS-VIEW cursor are refused with distinct codes.
  const invalid = P.projectView({ root: fixture.root, query: { view: "timeline", cursor: "not-a-cursor" } });
  if (invalid.state !== "refused" || invalid.code !== "PROJECTION_CURSOR_INVALID") problems.push(`a garbage cursor → ${invalid.state}/${invalid.code}`);
  const themesCursor = P.projectView({ root: fixture.root, query: { view: "themes", limit: 1 } }).page.nextCursor;
  if (themesCursor) {
    const crossView = P.projectView({ root: fixture.root, query: { view: "timeline", cursor: themesCursor } });
    if (crossView.state !== "refused" || crossView.code !== "PROJECTION_CURSOR_INVALID") problems.push(`a themes cursor presented to the timeline → ${crossView.state}/${crossView.code}`);
  }
  // A limit outside the declared range is refused, not silently clamped.
  for (const limit of [0, -1, P.PROJECTION_PAGE_MAX_LIMIT + 1, 1.5]) {
    const bad = P.projectView({ root: fixture.root, query: { view: "timeline", limit } });
    if (bad.state !== "refused" || bad.code !== "PROJECTION_LIMIT_INVALID") problems.push(`limit=${limit} → ${bad.state}/${bad.code}, expected refused/PROJECTION_LIMIT_INVALID`);
  }
  return problems.length === 0
    ? pass(`four views walked at limit=2 with no duplicate/omission and page metadata intact; stale → PROJECTION_CURSOR_STALE; garbage/cross-view → PROJECTION_CURSOR_INVALID; four bad limits refused`)
    : fail(problems.join("; "));
}

function armRefusals() {
  const problems = [];
  const fixture = buildProjectionFixtureStore({ label: "refusals" });
  const cases = [
    { name: "unknown field", query: { view: "timeline", orderBy: "id" }, code: "PROJECTION_UNKNOWN_FIELD" },
    { name: "unknown view", query: { view: "graph" }, code: "PROJECTION_VIEW_UNKNOWN" },
    { name: "inverted range", query: { view: "timeline", from: "2026-12-28T00:00:00.000Z", to: "2026-12-27T00:00:00.000Z" }, code: "PROJECTION_RANGE_INVERTED" },
    { name: "bad bound", query: { view: "timeline", from: "yesterday" }, code: "PROJECTION_BOUND_INVALID" },
    { name: "bad clock", query: { view: "timeline", clock: "wall" }, code: "PROJECTION_QUERY_INVALID" },
    { name: "bad relation kind", query: { view: "relations", relationKind: "proves" }, code: "PROJECTION_QUERY_INVALID" },
    // A field a view CANNOT answer is refused, not silently ignored (`nodeKind` has no meaning for
    // themes: every theme would come back and the caller would believe the filter was applied).
    { name: "nodeKind on themes", query: { view: "themes", nodeKind: "task" }, code: "PROJECTION_QUERY_INVALID" },
    { name: "includeUnknown on residuals", query: { view: "residuals", includeUnknown: true }, code: "PROJECTION_QUERY_INVALID" },
  ];
  for (const testCase of cases) {
    const result = P.projectView({ root: fixture.root, query: testCase.query });
    if (result.state !== "refused") problems.push(`${testCase.name} was ANSWERED (${result.state}) instead of refused`);
    else if (result.code !== testCase.code) problems.push(`${testCase.name} → ${result.code}, expected ${testCase.code}`);
    if (result.rows.length !== 0) problems.push(`${testCase.name} returned rows`);
  }
  // Scope mismatch: another workspace's scope is refused, never silently answered with these rows.
  const scope = P.projectView({ root: fixture.root, query: { view: "timeline", workspaceScope: "workspace:someone-else" } });
  if (scope.state !== "refused" || scope.code !== "PROJECTION_SCOPE_MISMATCH") problems.push(`a foreign workspaceScope → ${scope.state}/${scope.code}`);
  const ownScope = P.projectView({ root: fixture.root, query: { view: "timeline", workspaceScope: S.readGraphStore(fixture.root).store.workspaceScope } });
  if (ownScope.state !== "ok") problems.push(`the store's OWN workspaceScope was refused (${ownScope.code})`);
  // An ABSENT store is `not-evaluated` with its own code — not a refusal and not an empty answer.
  const emptyDir = tempRootFor("no-store");
  const absent = P.projectView({ root: emptyDir, query: { view: "timeline" } });
  if (absent.state !== "not-evaluated" || absent.code !== "PROJECTION_STORE_ABSENT") problems.push(`an absent store → ${absent.state}/${absent.code}`);
  if (absent.rows.length !== 0) problems.push("an absent store returned rows");
  return problems.length === 0
    ? pass(`six malformed queries refused with their own codes; foreign scope refused; own scope accepted; absent store ⇒ not-evaluated/PROJECTION_STORE_ABSENT`)
    : fail(problems.join("; "));
}

function armTimeBasis() {
  const problems = [];
  const fixture = buildProjectionFixtureStore({ label: "time-basis" });
  // (1) An explicit event-time window is applied (PEC-005 is the judge).
  const window = P.projectView({ root: fixture.root, query: { view: "timeline", from: "2026-12-27T10:30:00.000Z", to: "2026-12-27T11:30:00.000Z" } });
  if (window.state !== "ok") problems.push(`windowed timeline → ${window.state}/${window.code}`);
  if (window.rows.length === 0) problems.push("a window around 11:00 returned no row");
  for (const row of window.rows) {
    const ms = Date.parse(row.eventAt);
    if (!(ms >= Date.parse("2026-12-27T10:30:00.000Z") && ms <= Date.parse("2026-12-27T11:30:00.000Z"))) problems.push(`row ${row.id} at ${row.eventAt} is outside the requested window`);
  }
  if (!(window.readings.outOfRangeCount > 0)) problems.push("the windowed reading does not report how many rows were out of range");
  const unfiltered = P.projectView({ root: fixture.root, query: { view: "timeline" } });
  if (!(unfiltered.page.total > window.page.total)) problems.push("the window did not narrow the timeline");

  // (2) A day-wide claim straddling the boundary is `undecided`, not in and not out.
  const day = dayPrecisionGraphStore({ label: "time-undecided" });
  const straddle = P.projectView({ root: day.root, query: { view: "timeline", from: "2026-12-27T12:00:00.000Z" } });
  if (straddle.state !== "ok") problems.push(`day-precision timeline → ${straddle.state}/${straddle.code}`);
  if (straddle.rows.some((row) => row.id === "commit:abc1234")) problems.push("a day-precision row straddling the window boundary was placed INSIDE it");
  if (!(straddle.readings.undecidedCount >= 1)) problems.push(`undecidedCount=${straddle.readings.undecidedCount}, expected ≥1 for a straddling day-precision row`);

  // (3) The observed clock is a DIFFERENT, working reading.
  const observed = P.projectView({ root: fixture.root, query: { view: "timeline", clock: "observed" } });
  if (observed.state !== "ok") problems.push(`observed-clock timeline → ${observed.state}/${observed.code}`);
  if (observed.timeBasis.clock !== "observed") problems.push(`observed-clock result declares clock=${observed.timeBasis.clock}`);
  if (!observed.rows.some((row) => typeof row.observedAt === "string" && row.observedAt !== "")) problems.push("no observed-clock row carries an observedAt");

  // (4) The report display window is NOT the projection's time basis (PEC-001 C1/R2).
  if (unfiltered.timeBasis.reportDisplayWindow !== false) problems.push("the projection says it reuses report.frozenAt");
  if (unfiltered.timeBasis.perItemTimestamps !== true) problems.push("the projection does not claim per-item timestamps");
  const source = fs.readFileSync(path.join(REPO_ROOT, PROJECTION_REL), "utf8");
  const importLines = source.split(/\r?\n/).filter((line) => /^\s*import\s/.test(line));
  if (importLines.some((line) => /report-ui|report-routes|\.\.\/report\//.test(line))) problems.push("the projection imports the report layer — it would be reusing the display window");
  // And the projection's rows DO carry per-item times (the positive half).
  if (!unfiltered.rows.some((row) => typeof row.eventAt === "string")) problems.push("no timeline row carries a per-item eventAt");

  return problems.length === 0
    ? pass(`window narrowed ${unfiltered.page.total}→${window.page.total} rows (outOfRange=${window.readings.outOfRangeCount}); day-straddle ⇒ undecided=${straddle.readings.undecidedCount}; observed clock rows=${observed.rows.length}; reportDisplayWindow=false; no report import`)
    : fail(problems.join("; "));
}

// ── ARMS: themes / residuals ────────────────────────────────────────────────────────────────

function armThemesIdentity() {
  const problems = [];
  // (1) No ledger: identities are NOT evaluated, and that is NAMED.
  const orphan = buildProjectionFixtureStore({ label: "themes-no-ledger" });
  const noLedger = P.projectView({ root: orphan.root, query: { view: "themes" } });
  if (noLedger.state !== "ok") problems.push(`themes without a ledger → ${noLedger.state}`);
  if (noLedger.rows.length === 0) problems.push("no theme row came out of the theme fixture");
  for (const row of noLedger.rows) {
    if (row.identityState !== "not-evaluated") problems.push(`theme ${row.id} identityState=${row.identityState} with no ledger, expected not-evaluated`);
    if (row.identityId !== null) problems.push(`theme ${row.id} carries an identityId with no ledger`);
  }
  if (!noLedger.unknown.items.some((item) => item.aspect === "theme-identity-ledger")) problems.push("the missing ledger was not named in the unknown ledger");
  if (noLedger.readings.themeIdentity.state !== "absent") problems.push(`readings.themeIdentity.state=${noLedger.readings.themeIdentity.state}, expected absent`);

  // (2) Ledger present: the ids come from PEC-004, anchored vs proposed stay distinct.
  const fixture = buildProjectionFixtureStore({ label: "themes-ledger" });
  const resolved = writeIdentityLedger(fixture.root, S.readGraphStore(fixture.root).store);
  const withLedger = P.projectView({ root: fixture.root, query: { view: "themes" } });
  const ledgerIds = new Set(Object.keys(resolved.ledger.identities));
  for (const row of withLedger.rows) {
    if (row.identityId === null) {
      problems.push(`theme ${row.id} has no identityId although the ledger is readable (state=${row.identityState})`);
      continue;
    }
    if (row.identityState === "unresolved") problems.push(`theme ${row.id} identity is unresolved although its anchor set was resolved: ${row.identityReason}`);
    if (row.identityState === "anchored" && !row.identityId.startsWith("theme-id:")) problems.push(`anchored theme ${row.id} carries ${row.identityId}`);
    if (row.identityState === "proposed" && !row.identityId.startsWith("theme-key:")) problems.push(`proposed theme ${row.id} carries ${row.identityId}`);
    if (row.identityState === "anchored" && !ledgerIds.has(row.identityId)) problems.push(`theme ${row.id} carries ${row.identityId} which is not in the ledger`);
    if (row.anchors.length === 0 && row.identityState === "anchored") problems.push(`anchored theme ${row.id} carries no anchors`);
  }
  if (!withLedger.rows.some((row) => row.identityState === "anchored")) problems.push("no theme read anchored with a resolved ledger");
  if (!withLedger.rows.some((row) => row.identityState === "proposed")) problems.push("the anchorless theme did not read `proposed`");

  // (3) A MERGE replays out of the journal into the theme row's lineage.
  const mergeRoot = tempRootFor("themes-merge");
  const mergedRoot = tempRootFor("themes-merge-result");
  const originalStore = createStoreAt(mergeRoot, "workspace:themes-merge");
  ingestOrThrow(originalStore, {
    sourceKey: `task-history-report:${THEME_REPORT_RUN_ID}`,
    fingerprint: S.fingerprintOfText(JSON.stringify(THEME_REPORT_FIXTURE)),
    slice: S.sliceFromTaskHistoryReport({ report: THEME_REPORT_FIXTURE, reportRunId: THEME_REPORT_RUN_ID }),
    at: "2026-12-28T00:00:01.000Z",
  });
  S.writeGraphStore(mergeRoot, originalStore, "2026-12-28T00:00:01.500Z");
  const ledgerCreated = T.createThemeIdentityLedger({ root: mergeRoot, workspaceScope: "workspace:themes-merge", at: "2026-12-28T00:00:02.000Z" });
  const before = T.resolveThemeIdentities({ ledger: ledgerCreated.ledger, observations: T.observationsFromStore(originalStore), at: "2026-12-28T00:00:03.000Z" });
  if (before.state !== "resolved") return fail(`the pre-merge resolve → ${before.state}: ${before.reason}`);
  const mergedReport = themeReportFixture((report) => {
    report.themes = [
      {
        id: "theme-merged",
        key: "merged-subject",
        title: "One subject out of two",
        taskIds: ["task-alpha", "task-beta", "task-gamma"],
        evidenceRefs: [
          { taskId: "task-alpha", section: "verification", startLine: 5, endLine: 8, excerptHash: H("4") },
          { taskId: "task-gamma", section: "verification", startLine: 3, endLine: 6, excerptHash: H("5") },
        ],
      },
    ];
    report.developments = report.developments.map((development) => ({ ...development, themeId: "theme-merged" }));
  });
  const mergedStore = createStoreAt(mergedRoot, "workspace:themes-merge-result", "2026-12-28T00:00:04.000Z");
  ingestOrThrow(mergedStore, {
    sourceKey: `task-history-report:${THEME_REPORT_RUN_ID}`,
    fingerprint: S.fingerprintOfText(JSON.stringify(mergedReport)),
    slice: S.sliceFromTaskHistoryReport({ report: mergedReport, reportRunId: THEME_REPORT_RUN_ID }),
    at: "2026-12-28T00:00:05.000Z",
  });
  S.writeGraphStore(mergedRoot, mergedStore, "2026-12-28T00:00:06.000Z");
  const merge = T.resolveThemeIdentities({ ledger: before.ledger, observations: T.observationsFromStore(mergedStore), at: "2026-12-28T00:00:07.000Z" });
  if (merge.state !== "resolved") return fail(`the merge resolve → ${merge.state}: ${merge.reason}`);
  T.writeThemeIdentityLedger(mergedRoot, merge.ledger, "2026-12-28T00:00:08.000Z");
  const merged = P.projectView({ root: mergedRoot, query: { view: "themes" } });
  const mergedRow = merged.rows.find((row) => row.id === "theme:theme-merged");
  if (!mergedRow) problems.push("the merged theme is not in the projection");
  else {
    if (mergedRow.identityState !== "anchored") problems.push(`the merged theme read ${mergedRow.identityState}, expected anchored`);
    const mergedEdges = mergedRow.lineage.filter((edge) => edge.kind === "merged_into");
    if (mergedEdges.length !== 2) problems.push(`the merged theme carries ${mergedEdges.length} merged_into lineage edge(s), expected 2`);
    for (const edge of mergedEdges) {
      if (edge.to !== mergedRow.identityId) problems.push(`lineage edge ${edge.from}->${edge.to} does not point at the projected identity ${mergedRow.identityId}`);
      if (!Array.isArray(edge.evidenceRefs) || edge.evidenceRefs.length === 0) problems.push(`lineage edge ${edge.from}->${edge.to} cites no evidence`);
    }
  }

  return problems.length === 0
    ? pass(`no ledger ⇒ identity not-evaluated + named; with ledger anchored=${withLedger.rows.filter((r) => r.identityState === "anchored").length} proposed=${withLedger.rows.filter((r) => r.identityState === "proposed").length}; merge ⇒ ${merged.rows.find((r) => r.id === "theme:theme-merged")?.lineage.length ?? 0} lineage edge(s)`)
    : fail(problems.join("; "));
}

function armResiduals() {
  const problems = [];
  // (1) No decision source: the residual's OWN closure is projected, the subject decision is not.
  const fixture = buildProjectionFixtureStore({ label: "residuals" });
  const noDecisions = P.projectView({ root: fixture.root, query: { view: "residuals" } });
  if (noDecisions.rows.length === 0) problems.push("no residual row came out of the claim fixture");
  for (const row of noDecisions.rows) {
    if (row.decision.kind !== "not-evaluated") problems.push(`residual ${row.id} produced decision ${row.decision.kind} without a decision source`);
    if (!(row.closure === "open" || row.closure === "closed" || row.closure === "unknown")) problems.push(`residual ${row.id} closure=${row.closure}`);
  }
  if (noDecisions.readings.decisionSource !== "not-supplied") problems.push("the readings do not say the decision source was not supplied");
  if (!(P.PROJECTION_VIEWS || []).includes(noDecisions.view)) problems.push(`unknown view ${noDecisions.view}`);
  for (const row of noDecisions.rows) {
    if (!(C.RESIDUAL_STATES || []).includes(row.state) && row.state !== "unknown") problems.push(`residual ${row.id} carries state ${row.state}, which is neither a residual state nor unknown`);
    const expectedClosure = C.residualClosureOf(row.state);
    if (row.closure !== expectedClosure) problems.push(`residual ${row.id} closure=${row.closure} disagrees with residualClosureOf(${row.state})=${expectedClosure}`);
  }

  // (2) CONFLICT: done + an open residual with an asserted edge.
  const conflict = P.projectView({
    root: fixture.root,
    query: { view: "residuals" },
    decisions: { taskStatuses: [{ subjectId: "goal:AC-1092", taskId: "PEC-008", status: "done", readFrom: "fixture://board" }], acceptances: [], adverseSignals: [] },
  });
  const conflicted = conflict.rows.filter((row) => row.decision.kind === "conflict");
  if (conflicted.length === 0) problems.push("done + an open residual did NOT read as a conflict");
  else if (conflicted[0].decision.assessmentState !== "done_with_open_evidence") problems.push(`the conflict carries assessmentState=${conflicted[0].decision.assessmentState}`);

  // (3) ACCEPTED: a CLOSED residual (with its subject SUPPLIED) + a valid acceptance reads accepted.
  //     And the same closed residual WITHOUT a decision source stays not-evaluated — closed ≠ accepted.
  const closed = closedResidualStore({ label: "residuals-closed" });
  const notAccepted = P.projectView({ root: closed.root, query: { view: "residuals" } });
  const closedRow = notAccepted.rows.find((row) => row.id === "residual:r-closed");
  if (!closedRow) problems.push("the closed residual is missing");
  else {
    if (closedRow.closure !== "closed") problems.push(`residual:r-closed closure=${closedRow.closure}, expected closed`);
    if (closedRow.decision.kind !== "not-evaluated") problems.push(`a CLOSED residual read decision=${closedRow.decision.kind} with no decision source — closed must not mean accepted`);
  }
  const accepted = P.projectView({
    root: closed.root,
    query: { view: "residuals" },
    decisions: {
      subjectOfResidual: { "residual:r-closed": "goal:AC-1092" },
      taskStatuses: [{ subjectId: "goal:AC-1092", taskId: "PEC-008", status: "done", readFrom: "fixture://board" }],
      acceptances: [{ decisionId: "DEC-1", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: [closed.ref] }],
      adverseSignals: [],
    },
  });
  const acceptedRow = accepted.rows.find((row) => row.id === "residual:r-closed");
  if (!acceptedRow) problems.push("the closed residual vanished when decisions were supplied");
  else if (acceptedRow.decision.kind !== "accepted") problems.push(`closed + acceptance + done → decision=${acceptedRow.decision.kind} (${acceptedRow.decision.reason})`);
  if (accepted.readings.decisionCounts.accepted !== 1) problems.push(`decisionCounts.accepted=${accepted.readings.decisionCounts.accepted}, expected 1`);

  // (4) An UNREADABLE closure word is its own bucket — never open, never closed.
  const unreadableFixture = unreadableResidualStore({ label: "residuals-unreadable" });
  const unreadableView = P.projectView({
    root: unreadableFixture.root,
    query: { view: "residuals" },
    decisions: { taskStatuses: [], acceptances: [], adverseSignals: [] },
  });
  const unreadable = unreadableView.rows.find((row) => row.id === "residual:r-unreadable");
  if (!unreadable) problems.push("the unreadable residual is missing");
  else {
    if (unreadable.closure !== "unknown") problems.push(`an unreadable residual closure=${unreadable.closure}, expected unknown`);
    if (unreadable.state !== "unknown") problems.push(`an unreadable residual state=${unreadable.state}, expected unknown`);
  }
  if (!unreadableView.unknown.items.some((item) => item.aspect === "residual:state" && item.affectedNodeIds.includes("residual:r-unreadable"))) problems.push("the unreadable closure word was not named in the unknown ledger");

  // (5) A residual with no subject relation and no supplied mapping is not assessed.
  const subjectless = P.projectView({
    root: unreadableFixture.root,
    query: { view: "residuals" },
    decisions: { taskStatuses: [], acceptances: [], adverseSignals: [] },
  });
  const subjectlessRow = subjectless.rows.find((row) => row.id === "residual:r-unreadable");
  if (subjectlessRow && subjectlessRow.decision.kind !== "not-evaluated") problems.push(`a subjectless residual read decision=${subjectlessRow.decision.kind}`);
  if (subjectlessRow && !/no relation links/.test(subjectlessRow.decision.reason)) problems.push("the subjectless residual's reason does not say no relation links it");

  return problems.length === 0
    ? pass(`no-decision ⇒ not-evaluated; done+open ⇒ conflict(${conflicted.length}); closed alone ⇒ not-evaluated; closed+acceptance ⇒ accepted; unreadable ⇒ unknown bucket + named; subjectless ⇒ not-evaluated`)
    : fail(problems.join("; "));
}

// ── ARMS: read-only / serve contract ───────────────────────────────────────────────────────

function armReadOnly() {
  const problems = [];
  const fixture = buildProjectionFixtureStore({ label: "read-only" });
  writeIdentityLedger(fixture.root, S.readGraphStore(fixture.root).store);
  const storeFile = S.storeFileFor(fixture.root);
  const ledgerFile = T.themeIdentityFileFor(fixture.root);
  const storeBefore = fs.readFileSync(storeFile);
  const ledgerBefore = fs.readFileSync(ledgerFile);
  let first;
  let second;
  try {
    first = P.projectAll({ root: fixture.root, query: {} });
    second = P.projectAll({ root: fixture.root, query: {} });
  } catch (err) {
    return fail(`projecting threw: ${(err && err.message) || err}`);
  }
  if (!fs.readFileSync(storeFile).equals(storeBefore)) problems.push("the store file changed during projection — the projection WRITES");
  if (!fs.readFileSync(ledgerFile).equals(ledgerBefore)) problems.push("the theme-identity ledger changed during projection");
  for (const view of P.PROJECTION_VIEWS) {
    if (JSON.stringify(first[view]) !== JSON.stringify(second[view])) problems.push(`${view} is not deterministic: two runs differ`);
    if (first[view].authority.writes.length !== 0) problems.push(`${view} declares a write surface`);
    if (first[view].authority.reusesReportDisplayWindow !== false) problems.push(`${view} declares display-window reuse`);
  }
  // No new file is created anywhere under the workspace root, either.
  const before = new Set(fs.readdirSync(path.join(fixture.root, ".quay", "semantic-graph")));
  P.projectAll({ root: fixture.root, query: {} });
  const after = new Set(fs.readdirSync(path.join(fixture.root, ".quay", "semantic-graph")));
  const created = [...after].filter((name) => !before.has(name));
  if (created.length > 0) problems.push(`projection created file(s) under .quay/semantic-graph: ${created.join(",")}`);
  return problems.length === 0
    ? pass(`store+ledger bytes unchanged; four views byte-identical across two runs; authority.writes=0; no file created`)
    : fail(problems.join("; "));
}

async function armServeReader() {
  const problems = [];
  const ui = await import("../../packages/quay/src/serve/report-ui.ts");
  const routes = await import("../../packages/quay/src/serve/report-routes.ts");
  // (1) The EXISTING presentation surface is intact.
  const existingExports = [
    "buildReportView",
    "buildPreviewView",
    "parseDisplayWindow",
    "resolveCitation",
    "unavailableReportView",
    "freshnessForReport",
    "uiPhaseOf",
    "isActiveUiPhase",
    "citationHref",
    "renderReportsListPage",
    "renderReportDetailPage",
    "renderReportPreviewPage",
    "renderCitationPage",
  ];
  for (const symbol of existingExports) if (typeof ui[symbol] !== "function") problems.push(`report-ui no longer exports ${symbol}`);
  if (typeof routes.handleReportRoutes !== "function") problems.push("report-routes no longer exports handleReportRoutes");
  // The report display window still declares its own time basis (GOAL-920 is untouched).
  const window = ui.parseDisplayWindow(new URLSearchParams(""), 0);
  if (window.timeBasis !== "report.frozenAt") problems.push(`parseDisplayWindow timeBasis=${window.timeBasis}, expected "report.frozenAt"`);
  // (2) Every pre-existing route literal is still dispatched, and the projection routes are ADDED.
  const routeSource = fs.readFileSync(path.join(REPO_ROOT, REPORT_ROUTES_REL), "utf8");
  const existingPaths = ["/reports/run", "/reports/api/run", "/reports/cancel", "/reports/api/cancel", "/reports/api/runs", "/reports/api/status", "/reports/api/show", "/reports/api/latest", "/reports/api/validate", "/reports/api/view", "/reports/api/preview", "/reports/api/previews", "/reports/api/citation"];
  for (const routePath of existingPaths) if (!routeSource.includes(`"${routePath}"`)) problems.push(`report-routes no longer dispatches ${routePath}`);
  for (const added of ["/reports/api/projection", "/reports/graph-projection"]) if (!routeSource.includes(`"${added}"`)) problems.push(`the projection route ${added} is not dispatched`);
  // The reader direction: report-ui imports the projection; the projection never imports either.
  // Judged on the RESOLVED target (AC-1096): the previous regex pinned the pre-move specifier
  // `../semantic/graph-projection.ts` and reported "report-ui does not read the projection API" after
  // 4fafa8377 moved the module into `semantic/graph/` — a stale red in the shape of a code defect.
  const resolved = resolveNodes();
  if (resolved.unevaluated) return resolved.unevaluated;
  const uiSource = fs.readFileSync(path.join(REPO_ROOT, REPORT_UI_REL), "utf8");
  const reader = judgeReaderDirection({
    source: uiSource,
    nodes: resolved.nodes,
    targetExists: targetPresent(REPORT_UI_REL) && targetPresent(PROJECTION_REL) && resolved.nodes.has(PROJECTION_REL),
  });
  if (reader.state !== STATE.PASS) problems.push(reader.detail);
  // (3) BEHAVIOUR: the new route answers from the SAME projectView over the served workspace.
  const fixture = buildProjectionFixtureStore({ label: "serve" });
  writeIdentityLedger(fixture.root, S.readGraphStore(fixture.root).store);
  const makeRes = () => {
    const res = {
      statusCode: null,
      headers: null,
      body: "",
      writeHead(status, headers) {
        this.statusCode = status;
        this.headers = headers;
      },
      end(body) {
        this.body = String(body ?? "");
      },
    };
    return res;
  };
  const cfg = { workspaceRoot: fixture.root, lang: "en", identity: null };
  const jsonRes = makeRes();
  const handled = await routes.handleReportRoutes({ method: "GET", headers: { accept: "application/json" } }, jsonRes, new URL("http://localhost/reports/api/projection?view=relations"), null, null, cfg);
  if (handled !== true) problems.push("the projection API route was not handled");
  if (jsonRes.statusCode !== 200) problems.push(`the projection API route answered ${jsonRes.statusCode}`);
  let document = null;
  try {
    document = JSON.parse(jsonRes.body);
  } catch {
    problems.push("the projection API route did not answer JSON");
  }
  if (document) {
    const direct = P.projectView({ root: fixture.root, query: { view: "relations" } });
    if (document.schema !== P.GRAPH_PROJECTION_SCHEMA_VERSION) problems.push(`the route answered schema ${document.schema}`);
    if (document.view !== "relations") problems.push(`the route answered view ${document.view}`);
    if (document.page.total !== direct.page.total) problems.push(`the route answered ${document.page.total} row(s), the API ${direct.page.total}`);
    if (!carriesProjectionMetadata(document)) problems.push("the route's document fails the metadata predicate");
  }
  const htmlRes = makeRes();
  await routes.handleReportRoutes({ method: "GET", headers: {} }, htmlRes, new URL("http://localhost/reports/graph-projection?view=themes"), null, null, cfg);
  if (htmlRes.statusCode !== 200) problems.push(`the projection page answered ${htmlRes.statusCode}`);
  for (const marker of ["data-graph-projection", 'data-projection-view="themes"', "data-relation-state", "data-coverage-state"]) {
    if (!htmlRes.body.includes(marker)) problems.push(`the projection page omits ${marker}`);
  }
  // A refused query is a 400 that still says WHY (not a 404 "nothing there").
  const refusedRes = makeRes();
  await routes.handleReportRoutes({ method: "GET", headers: {} }, refusedRes, new URL("http://localhost/reports/api/projection?view=graph"), null, null, cfg);
  if (refusedRes.statusCode !== 400) problems.push(`a refused projection answered ${refusedRes.statusCode}, expected 400`);
  try {
    const refusedDoc = JSON.parse(refusedRes.body);
    if (refusedDoc.code !== "PROJECTION_VIEW_UNKNOWN") problems.push(`the refused body carries code ${refusedDoc.code}`);
  } catch {
    problems.push("the refused projection body is not JSON");
  }
  return problems.length === 0
    ? pass(`report-ui exports intact (${existingExports.length}); parseDisplayWindow still report.frozenAt; ${existingPaths.length} existing routes still dispatched; ${reader.detail}; /reports/api/projection answered ${document ? document.page.total : "?"} relation row(s) from projectView; HTML page markers present; refused ⇒ 400 + code`)
    : fail(problems.join("; "));
}

function armDoc() {
  const source = fs.readFileSync(path.join(REPO_ROOT, PROJECTION_REL), "utf8");
  const predicate = (text) => {
    const header = String(text).split(/\r?\n(?:import|export)\s/)[0].replace(/\s+/g, " ");
    const missing = [];
    if (!header.includes(P.GRAPH_PROJECTION_SCHEMA_VERSION)) missing.push("the schema version");
    for (const view of ["timeline", "themes", "relations", "residuals"]) if (!new RegExp(`(^|[^a-z])${view}([^a-z]|$)`).test(header)) missing.push(`view "${view}"`);
    if (!/\bCLI\b/.test(header)) missing.push("the CLI entry");
    if (!/--view/.test(header)) missing.push("the CLI --view flag");
    if (!/report\.frozenAt/.test(header)) missing.push("the report-display-window rule (report.frozenAt)");
    if (!/PROJECTION_CURSOR_STALE/.test(header)) missing.push("the stale-cursor rule");
    if (!/[Nn]o external graph database|NO NEW STORAGE/.test(header)) missing.push("the no-new-storage rule");
    if (!/never writes|writes/i.test(header)) missing.push("the read-only rule");
    return missing;
  };
  const missing = predicate(source);
  if (missing.length > 0) return fail(`the module header does not document ${missing.join(", ")}`);
  // BITE: remove the frozenAt mention and the same predicate must go red.
  const stripped = source.replace(/report\.frozenAt/g, "the report window (name removed)");
  if (predicate(stripped).length === 0) return fail("the doc predicate passed a header with the report.frozenAt rule removed — it is not load-bearing");
  return pass(`header documents version, four views, CLI entry (--view), report.frozenAt rule, stale-cursor rule, no-new-storage and read-only; predicate bites when the frozenAt rule is removed`);
}

function armSelfBite() {
  const problems = [];
  const fixture = buildProjectionFixtureStore({ label: "self-bite" });
  writeIdentityLedger(fixture.root, S.readGraphStore(fixture.root).store);
  const views = P.projectAll({ root: fixture.root, query: {} });
  // The unmutated inputs must pass, or "it bit" means nothing.
  if (!carriesProjectionMetadata(views.timeline)) problems.push("the healthy timeline failed the metadata predicate");
  if (!relationReadingIsHonest(views.relations)) problems.push("the healthy relations view failed the honesty predicate");
  if (idsAgreeAcrossViews(views) !== true) problems.push("the healthy views failed the identity predicate");

  // 1. dropping relationCount
  const noCount = JSON.parse(JSON.stringify(views.timeline));
  delete noCount.relationCount;
  if (carriesProjectionMetadata(noCount)) problems.push("mutation 1: a result without relationCount still passed");
  // 2. a boolean relation state
  const booleanState = JSON.parse(JSON.stringify(views.timeline));
  booleanState.relations = { state: false, relations: [], reason: null };
  if (carriesProjectionMetadata(booleanState)) problems.push("mutation 2: a boolean relation state still passed");
  // 3. a count that disagrees with the relations it lists
  const miscounted = JSON.parse(JSON.stringify(views.relations));
  miscounted.relationCount = miscounted.relationCount + 1;
  if (relationReadingIsHonest(miscounted)) problems.push("mutation 3: a relation count that disagrees with its list still passed");
  // 4. a view-local id
  const localId = JSON.parse(JSON.stringify(views));
  localId.residuals.rows[0].id = "residual#0";
  if (idsAgreeAcrossViews(localId) === true) problems.push("mutation 4: a view-local residual id still passed the identity predicate");
  // 5. claiming the report display window is reused
  const windowReuse = JSON.parse(JSON.stringify(views.timeline));
  windowReuse.timeBasis.reportDisplayWindow = true;
  if (carriesProjectionMetadata(windowReuse)) problems.push("mutation 5: reportDisplayWindow=true still passed the metadata predicate");

  return problems.length === 0
    ? pass("five mutations all bit; the unmutated metadata/relation/identity predicates stayed green")
    : fail(`negative-control-arm-not-biting: ${problems.join("; ")}`);
}

// ── ARMS: live sample ──────────────────────────────────────────────────────────────────────

function armLiveSample() {
  const problems = [];
  const root = tempRootFor("live");
  const store = createStoreAt(root, "workspace:live-sample");
  let taskCount = 0;
  for (const taskId of REAL_TASK_IDS) {
    const rel = `tasks/${taskId}.md`;
    const file = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    ingestOrThrow(store, {
      sourceKey: `task-file:${taskId}`,
      fingerprint: S.fingerprintOfText(text),
      slice: S.sliceFromTaskFile({ text, taskId, filePath: rel }),
      at: "2026-12-28T00:00:01.000Z",
    });
    taskCount += 1;
  }
  if (taskCount < 5) return notEvaluated(`only ${taskCount} real task file(s) present in this checkout — no real slice to project`, true);

  // The real plantuml-js report, when this host has the checkout: it is the only REAL carrier with
  // per-item event times, so the timeline arm is not vacuous. Absent ⇒ a recorded unknown, not a fail.
  let reportIngested = false;
  let realOpenItems = 0;
  if (fs.existsSync(DEFAULT_PLANTUML_REPORT)) {
    try {
      const report = JSON.parse(fs.readFileSync(DEFAULT_PLANTUML_REPORT, "utf8"));
      realOpenItems = Array.isArray(report.openItems) ? report.openItems.length : 0;
      const layer = C.sliceFromReportClaimLayer({ report, reportRunId: PLANTUML_RUN_ID });
      ingestOrThrow(store, { sourceKey: layer.ledger.sourceKey, fingerprint: S.fingerprintOfText(JSON.stringify(report)), slice: layer.slice, at: "2026-12-28T00:00:02.000Z" });
      reportIngested = true;
    } catch (err) {
      problems.push(`the real report exists but could not be ingested: ${(err && err.message) || err}`);
    }
  }
  S.writeGraphStore(root, store, "2026-12-28T00:00:03.000Z");

  const views = P.projectAll({ root, query: {} });
  for (const view of P.PROJECTION_VIEWS) {
    if (views[view].state !== "ok") problems.push(`${view} → ${views[view].state}: ${views[view].reason ?? ""}`);
    if (!carriesProjectionMetadata(views[view])) problems.push(`${view} fails the metadata predicate on the real slice`);
  }
  if (views.timeline.rows.length + views.timeline.unknown.items.length === 0) problems.push("the real slice produced no timeline row and no unknown item");
  const timelineIds = new Set([...views.timeline.rows.map((row) => row.id), ...views.timeline.unknown.items.flatMap((item) => item.affectedNodeIds)]);
  for (const taskId of REAL_TASK_IDS) {
    if (!timelineIds.has(`task:${taskId}`)) problems.push(`real task node task:${taskId} is missing from the timeline/unknown ledger`);
  }
  // A real task file carries no event instant by design (PEC-003): the timeline must NAME that,
  // not invent a date. This is the AC3 behaviour observed on REAL data.
  const undatedTaskItems = views.timeline.unknown.items.filter((item) => item.aspect === "node:event-time" && item.affectedNodeIds.some((id) => id.startsWith("task:")));
  if (undatedTaskItems.length === 0) problems.push("the real task nodes were not named as event-time unknown");
  if (!views.relations.rows.every((row) => row.evidenceRefs.length > 0)) problems.push("a real relation row carries no evidenceRef");
  if (reportIngested) {
    if (views.residuals.rows.length === 0) problems.push("the real report produced no residual row");
    if (realOpenItems > 0 && views.residuals.readings.closureCounts.open === 0) problems.push(`the real report's ${realOpenItems} open item(s) did not read as open residuals`);
    if (views.timeline.rows.length === 0) problems.push("the real report produced no dated timeline row");
  }
  return problems.length === 0
    ? pass(
        `real tasks=${taskCount} report=${reportIngested ? PLANTUML_RUN_ID : "absent(non-blocking)"} openItems=${realOpenItems} · timeline rows=${views.timeline.rows.length} unknown=${views.timeline.unknown.count} · themes=${views.themes.rows.length} · relations=${views.relations.rows.length} (reading=${views.relations.relations.state}) · residuals=${views.residuals.rows.length} open=${views.residuals.readings.closureCounts.open} · coverage=${views.timeline.coverage.state} included=${views.timeline.coverage.includedSources.length}`,
      )
    : fail(problems.join("; "));
}

// ── ARMS: PEC-009 SCALE BENCH ──────────────────────────────────────────────────────────────
//
// PEC-009's subject is a READINGS ARTIFACT (`docs/analysis/pec-009-scale-bench.json`) produced by
// `scripts/analysis/pec-009-scale-bench.mjs`. These arms are the independent judge: they validate
// the artifact's SHAPE and INTERNAL CONSISTENCY, then RE-RUN the pipeline at a small size so
// 「measured, not estimated」 is a predicate rather than a claim about a file. No arm here asserts an
// absolute duration: a millisecond figure is a fact about this host, and the only interpreted number
// is a ratio between two datasets measured in the same run.

const BENCH_REL = "docs/analysis/pec-009-scale-bench.json";
const BENCH_SCRIPT_REL = "scripts/analysis/pec-009-scale-bench.mjs";
const BENCH_SCHEMA_EXPECTED = "quay-pec-009-scale-bench/v1";
/** Every op a dataset must carry. `query.theme` may be `not-evaluated` for a dataset whose
 *  carriers assert no theme — but it must SAY so, never be absent. */
const BENCH_MEASURED_OPS = [
  "ingest.full",
  "ingest.unchanged",
  "ingest.delta-1",
  "ingest.delta-10",
  "ingest.delta-100",
  "ingest.delta-all",
  "projection.all",
  "projection.timeline",
  "projection.themes",
  "projection.relations",
  "projection.residuals",
  "query.timeRange",
  "query.theme",
  "incremental.read",
];
const BENCH_INCREMENTAL_LEVELS = [0, 1, 10, 100, "all"];

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readBenchArtifact() {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, BENCH_REL), "utf8"));
}

/** A reading is either MEASURED or explicitly `not-evaluated` with a reason. There is no third
 *  shape, and an interpolated statistic is not a measurement — `p50` must BE one of the samples. */
function benchReadingProblems(label, reading) {
  const problems = [];
  if (!isObject(reading)) return [`${label}: not an object`];
  if (reading.state === "not-evaluated") {
    if (typeof reading.reason !== "string" || reading.reason === "") problems.push(`${label}: not-evaluated without a reason`);
    if (typeof reading.blocking !== "boolean") problems.push(`${label}: not-evaluated without an explicit blocking flag`);
    return problems;
  }
  for (const key of ["n", "samples", "p50", "p95", "min", "max"]) if (!(key in reading)) problems.push(`${label}: missing ${key}`);
  if (!Array.isArray(reading.samples)) return [...problems, `${label}: samples is not an array`];
  if (reading.samples.length !== reading.n) problems.push(`${label}: n=${reading.n} but ${reading.samples.length} samples`);
  if (reading.n < 3) problems.push(`${label}: n=${reading.n} — fewer than 3 samples is not a distribution`);
  if (!reading.samples.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)) problems.push(`${label}: a sample is not a finite non-negative number`);
  if (!reading.samples.includes(reading.p50)) problems.push(`${label}: p50=${reading.p50} is not one of the measured samples (an interpolated or estimated statistic)`);
  if (typeof reading.p50 === "number" && typeof reading.p95 === "number" && reading.p95 < reading.p50) problems.push(`${label}: p95 < p50`);
  if (typeof reading.max === "number" && typeof reading.p95 === "number" && reading.max < reading.p95) problems.push(`${label}: max < p95`);
  return problems;
}

function benchArtifactProblems(artifact) {
  const problems = [];
  if (!isObject(artifact)) return ["the artifact is not an object"];
  if (artifact.schema !== BENCH_SCHEMA_EXPECTED) problems.push(`schema=${JSON.stringify(artifact.schema)}, expected ${JSON.stringify(BENCH_SCHEMA_EXPECTED)}`);
  for (const key of ["generatedBy", "command", "repetitions", "measurementContract", "host", "datasets", "growth", "defects", "limits", "reproducibility"]) {
    if (!(key in artifact)) problems.push(`missing top-level key ${key}`);
  }
  if (!Number.isInteger(artifact.repetitions) || artifact.repetitions < 3) problems.push(`repetitions=${JSON.stringify(artifact.repetitions)} — at least 3 samples per op are required`);
  if (!Array.isArray(artifact.datasets) || artifact.datasets.length === 0) return [...problems, "datasets is empty"];
  for (const dataset of artifact.datasets) {
    for (const key of ["id", "kind", "taskCount", "sourceCounts", "storeBytes", "composition", "ingestOutcomes", "ingestFailures", "workingSet", "readings"]) {
      if (!(key in (dataset ?? {}))) problems.push(`${dataset?.id ?? "?"}: missing ${key}`);
    }
    if (!["real", "synthetic"].includes(dataset.kind)) problems.push(`${dataset.id}: kind=${JSON.stringify(dataset.kind)}`);
    if (!(dataset.storeBytes > 0)) problems.push(`${dataset.id}: storeBytes is not a positive reading`);
    const readings = dataset.readings ?? {};
    for (const op of BENCH_MEASURED_OPS) {
      if (!(op in readings)) {
        problems.push(`${dataset.id}: missing reading ${op}`);
        continue;
      }
      problems.push(...benchReadingProblems(`${dataset.id}:${op}`, readings[op]));
    }
    // The incremental query is measured as a DECOMPOSITION: carrier read / diff / diff-with-store.
    // A missing half would let a total be presented as if it were a property of the delta.
    for (const level of BENCH_INCREMENTAL_LEVELS) {
      const key = `incremental.diff-${level}`;
      if (!(key in readings)) {
        problems.push(`${dataset.id}: missing reading ${key}`);
        continue;
      }
      problems.push(...benchReadingProblems(`${dataset.id}:${key}`, readings[key]));
      const diffOnly = readings[`${key}.diffOnly`];
      if (!diffOnly) problems.push(`${dataset.id}: ${key} has no .diffOnly decomposition (the carrier read would be hidden inside the delta)`);
      else problems.push(...benchReadingProblems(`${dataset.id}:${key}.diffOnly`, diffOnly));
    }
  }
  return problems;
}

function benchInputProblems(artifact) {
  const problems = [];
  const real = (artifact.datasets ?? []).find((dataset) => dataset.kind === "real");
  if (!real) problems.push("no real dataset — AC2 requires a real Quay slice, not only synthetic inputs");
  else {
    if (real.taskCount !== real.sourceCounts?.taskFiles) problems.push(`${real.id}: taskCount=${real.taskCount} disagrees with sourceCounts.taskFiles=${real.sourceCounts?.taskFiles}`);
    if (real.sourceCounts?.reports !== 0) problems.push(`${real.id}: the real slice carries ${real.sourceCounts?.reports} report source(s) — it would no longer be a real slice`);
    if (!(real.taskCount >= 500)) problems.push(`${real.id}: only ${real.taskCount} real task file(s) — a small fixture is not a scale input`);
    let liveFiles = 0;
    try {
      liveFiles = B.realTaskFiles().length;
    } catch {
      liveFiles = 0;
    }
    if (liveFiles > 0) {
      const drift = Math.abs(real.taskCount - liveFiles) / liveFiles;
      if (drift > 0.2) problems.push(`${real.id}: recorded ${real.taskCount} real task files but this checkout has ${liveFiles} (>20% drift — the reading is not about this repo)`);
    }
  }
  const synthetic = (artifact.datasets ?? []).filter((dataset) => dataset.kind === "synthetic");
  if (synthetic.length < 2) problems.push(`synthetic datasets=${synthetic.length}, expected at least 2 (the 1k input and the padded growth end)`);
  if (!synthetic.some((dataset) => dataset.taskCount >= 1000)) problems.push("no synthetic dataset reaches 1000 tasks");
  if (!synthetic.some((dataset) => dataset.taskCount >= 3000)) problems.push("no synthetic dataset reaches 3000 tasks — the growth pair's upper end is missing");
  for (const dataset of synthetic) {
    if (!((dataset.sourceCounts?.reports ?? 0) >= 1)) problems.push(`${dataset.id}: no report overlay, so the relation/theme views would have nothing to project`);
    if (dataset.sourceCounts?.total !== (dataset.sourceCounts?.taskFiles ?? 0) + (dataset.sourceCounts?.reports ?? 0)) problems.push(`${dataset.id}: sourceCounts do not add up`);
  }
  return problems;
}

function benchCompositionProblems(artifact) {
  const problems = [];
  for (const dataset of artifact.datasets ?? []) {
    const composition = dataset.composition ?? {};
    const nodesByKind = composition.nodesByKind ?? {};
    const relationsByKind = composition.relationsByKind ?? {};
    const sumNodes = Object.values(nodesByKind).reduce((sum, value) => sum + value, 0);
    const sumRelations = Object.values(relationsByKind).reduce((sum, value) => sum + value, 0);
    if (sumNodes !== composition.nodeCount) problems.push(`${dataset.id}: nodesByKind sums to ${sumNodes}, nodeCount=${composition.nodeCount}`);
    if (sumRelations !== composition.relationCount) problems.push(`${dataset.id}: relationsByKind sums to ${sumRelations}, relationCount=${composition.relationCount}`);
    if (composition.sourceCount !== dataset.sourceCounts?.total) problems.push(`${dataset.id}: composition.sourceCount=${composition.sourceCount} disagrees with sourceCounts.total=${dataset.sourceCounts?.total}`);
    // The two ratios AC3 names must be DERIVED from their counts, not asserted beside them.
    const expectedZeroRelation = composition.sourceCount === 0 ? null : Number((composition.zeroRelationSourceCount / composition.sourceCount).toFixed(4));
    if (composition.zeroRelationSourceRatio !== expectedZeroRelation) problems.push(`${dataset.id}: zeroRelationSourceRatio=${composition.zeroRelationSourceRatio} is not the ratio of its own counts (${expectedZeroRelation})`);
    const expectedUnknown = composition.nodeCount === 0 ? null : Number((composition.undatedNodeCount / composition.nodeCount).toFixed(4));
    if (composition.unknownNodeRatio !== expectedUnknown) problems.push(`${dataset.id}: unknownNodeRatio=${composition.unknownNodeRatio} is not the ratio of its own counts (${expectedUnknown})`);
    if (typeof composition.zeroRelationSourceRatio !== "number" && composition.zeroRelationSourceRatio !== null) problems.push(`${dataset.id}: zeroRelationSourceRatio is neither a number nor null`);
  }
  // The artifact must CONTAIN both readings AC3 asks for — a slice where every source asserts zero
  // relations, and one where edges exist. One alone would not show the projection distinguishes them.
  const real = (artifact.datasets ?? []).find((dataset) => dataset.kind === "real");
  const synthetic = (artifact.datasets ?? []).find((dataset) => dataset.kind === "synthetic" && dataset.composition.relationCount > 0);
  if (real && real.composition.zeroRelationSourceRatio !== 1) problems.push(`${real.id}: the real task-file slice should record zeroRelationSourceRatio=1 (a task file asserts no edge), got ${real.composition.zeroRelationSourceRatio}`);
  if (!synthetic) problems.push("no dataset records edges — the 0-relation reading would be the only reading");
  return problems;
}

function benchGrowthProblems(artifact) {
  const problems = [];
  const growth = artifact.growth ?? {};
  if (!Array.isArray(growth.pair) || growth.pair.length !== 2) problems.push("growth.pair is not a dataset pair");
  if (!(growth.taskRatio > 1)) problems.push(`growth.taskRatio=${growth.taskRatio} — a growth pair with equal sizes cannot show growth`);
  if (!Array.isArray(growth.ops) || growth.ops.length === 0) problems.push("growth.ops is empty — no op was compared across the pair");
  for (const entry of growth.ops ?? []) {
    if (!["linear-or-flat", "within-noise", "superlinear"].includes(entry.classification)) problems.push(`${entry.op}: classification=${JSON.stringify(entry.classification)} is outside the declared vocabulary`);
    if (typeof entry.excessOverLinearMs !== "number") problems.push(`${entry.op}: no excessOverLinearMs — a ratio alone cannot say whether the excess is measurable`);
  }
  // AC4: a superlinear reading is RECORDED as a defect with a follow-up and the inputs are NOT
  // shrunk. The two lists must agree in BOTH directions — a defect with no slow reading is as wrong
  // as a slow reading with no defect.
  const superlinearOps = (growth.ops ?? []).filter((entry) => entry.classification === "superlinear").map((entry) => entry.op).sort();
  const defects = artifact.defects ?? [];
  const defectOps = defects.map((defect) => defect.op).sort();
  if (JSON.stringify(superlinearOps) !== JSON.stringify(defectOps)) problems.push(`superlinear ops ${JSON.stringify(superlinearOps)} disagree with defects[] ${JSON.stringify(defectOps)} — a slow reading must be recorded, not dropped`);
  for (const defect of defects) {
    if (defect.disposition !== "recorded, inputs NOT shrunk") problems.push(`${defect.id}: disposition=${JSON.stringify(defect.disposition)}`);
    if (typeof defect.followUpTask !== "string" || defect.followUpTask === "") problems.push(`${defect.id}: no followUpTask — a recorded defect must be carried by a task`);
    if (!isObject(defect.attribution) || typeof defect.attribution.hypothesis !== "string" || defect.attribution.hypothesis === "") problems.push(`${defect.id}: no attribution.hypothesis`);
    // 硬规则 4 推论四: an explanation is a HYPOTHESIS until it carries a falsifier.
    if (!isObject(defect.attribution) || typeof defect.attribution.falsifier !== "string" || defect.attribution.falsifier === "" || defect.attribution.falsifier === "—") problems.push(`${defect.id}: attribution carries no falsifier — an explanation is not a conclusion`);
  }
  // The inputs were not shrunk: the growth pair's upper end is still present at its declared size.
  const upper = (artifact.datasets ?? []).find((dataset) => dataset.id === growth.pair?.[1]);
  if (!upper) problems.push(`the growth pair's upper dataset ${JSON.stringify(growth.pair?.[1])} is not in the artifact`);
  else if (growth.pair[1].includes("3000") && !(upper.taskCount >= 3000)) problems.push(`${upper.id}: taskCount=${upper.taskCount} — the padded input was shrunk instead of measured`);
  return problems;
}

function benchIncrementalProblems(artifact) {
  const problems = [];
  for (const dataset of artifact.datasets ?? []) {
    const readings = dataset.readings ?? {};
    const read = readings["incremental.read"];
    const baseline = readings["incremental.diff-0.diffOnly"];
    if (typeof read?.p50 === "number" && typeof baseline?.p50 === "number") {
      // The decomposition's own claim, checked on this run: the carrier read is the larger term.
      if (read.p50 < baseline.p50 * 2) problems.push(`${dataset.id}: the carrier read (${read.p50}ms) is not >= 2x the diff at 0 changes (${baseline.p50}ms) — the artifact's decomposition claim does not hold here`);
    }
    for (const level of [1, 10, 100, "all"]) {
      const key = `incremental.diff-${level}`;
      const measured = readings[key];
      if (!measured) continue;
      const expectedChanged = level === "all" ? dataset.sourceCounts?.total : Math.min(level, dataset.sourceCounts?.total ?? level);
      if (measured.changedSources !== expectedChanged) problems.push(`${dataset.id}: ${key} changedSources=${measured.changedSources}, expected ${expectedChanged}`);
      // AC3 as a measurement: the diff must NOT track the change count. Bound = 3x the 0-change
      // figure, or +5ms when the baseline is below the clock's resolution.
      const diffOnly = readings[`${key}.diffOnly`];
      if (typeof diffOnly?.p50 === "number" && typeof baseline?.p50 === "number") {
        const bound = Math.max(baseline.p50 * 3, baseline.p50 + B.MEASUREMENT_NOISE_FLOOR_MS);
        if (diffOnly.p50 > bound) problems.push(`${dataset.id}: diffOnly p50 at ${level} changed sources (${diffOnly.p50}ms) exceeds the change-independent bound ${Number(bound.toFixed(3))}ms — the delta tracks the change count`);
      }
      if (typeof measured.journalTruncated !== "boolean" && typeof diffOnly?.journalTruncated !== "boolean") problems.push(`${dataset.id}: ${key} does not report whether the ingest journal was truncated`);
    }
  }
  return problems;
}

function armBenchArtifact() {
  const problems = [...benchArtifactProblems(readBenchArtifact())];
  return problems.length === 0 ? pass(`artifact schema=${BENCH_SCHEMA_EXPECTED} datasets=${readBenchArtifact().datasets.map((dataset) => dataset.id).join("|")} — every reading is a measured sample or an explicit not-evaluated`) : fail(problems.join("; "));
}

function armBenchInputs() {
  const artifact = readBenchArtifact();
  const problems = benchInputProblems(artifact);
  return problems.length === 0
    ? pass(artifact.datasets.map((dataset) => `${dataset.id}[${dataset.kind}]=${dataset.taskCount} tasks/${dataset.sourceCounts.total} sources`).join(" · "))
    : fail(problems.join("; "));
}

function armBenchComposition() {
  const artifact = readBenchArtifact();
  const problems = benchCompositionProblems(artifact);
  return problems.length === 0
    ? pass(artifact.datasets.map((dataset) => `${dataset.id}: nodes=${dataset.composition.nodeCount} rels=${dataset.composition.relationCount} unknownRatio=${dataset.composition.unknownNodeRatio} zeroRelationSources=${dataset.composition.zeroRelationSourceRatio}`).join(" · "))
    : fail(problems.join("; "));
}

function armBenchGrowth() {
  const artifact = readBenchArtifact();
  const problems = benchGrowthProblems(artifact);
  const growth = artifact.growth ?? {};
  const defects = artifact.defects ?? [];
  return problems.length === 0
    ? pass(`pair=${growth.pair?.join("→")} taskRatio=${growth.taskRatio} ops=${growth.ops?.length ?? 0} superlinear=${(growth.superlinearOps ?? []).join("|") || "none"} defects=${defects.map((defect) => `${defect.op}→${defect.followUpTask}`).join("|") || "none"}`)
    : fail(problems.join("; "));
}

function armBenchIncremental() {
  const problems = [...benchIncrementalProblems(readBenchArtifact())];

  // ── the predicate must bite on a LIVE store, not only on the committed artifact ──
  const { root } = buildProjectionFixtureStore({ label: "pec009-incremental" });
  const store = S.readGraphStore(root);
  if (store.state !== "ok" || !store.store) return fail(`the fixture store could not be read back: ${store.state}`);
  const sources = Object.values(store.store.watermarks).map((watermark) => ({ sourceKey: watermark.sourceKey, sourceFingerprint: watermark.sourceFingerprint }));
  if (sources.length < 2) return fail(`the fixture store has ${sources.length} source(s) — a delta needs at least two`);
  const same = P.projectIncremental({ root, sources });
  if (same.state !== "ok") problems.push(`projectIncremental(unchanged) → ${same.state}: ${same.reason}`);
  else if (same.readings.changed !== 0 || same.readings.unchanged !== sources.length || same.readings.requiresIngest !== 0) {
    problems.push(`projectIncremental(unchanged): changed=${same.readings.changed} unchanged=${same.readings.unchanged} requiresIngest=${same.readings.requiresIngest}`);
  }
  const flipped = sources.map((source, index) => (index === 0 ? { ...source, sourceFingerprint: `sha256:${"f".repeat(64)}` } : source));
  const changed = P.projectIncremental({ root, sources: flipped });
  if (changed.state !== "ok") problems.push(`projectIncremental(1 changed) → ${changed.state}: ${changed.reason}`);
  else {
    if (changed.readings.changed !== 1 || changed.readings.requiresIngest !== 1) problems.push(`projectIncremental(1 changed): changed=${changed.readings.changed} requiresIngest=${changed.readings.requiresIngest}`);
    if (changed.readings.affectedNodeIds.length + changed.readings.affectedRelationIds.length === 0) problems.push("projectIncremental(1 changed) named no affected id — a delta that says 「nothing to recompute」 about a changed source is not a delta");
  }
  // 「缺值 = 未查」: a source presented WITHOUT a fingerprint is not unchanged.
  const unfingerprinted = P.projectIncremental({ root, sources: sources.map((source) => ({ sourceKey: source.sourceKey })) });
  if (unfingerprinted.state !== "ok") problems.push(`projectIncremental(no fingerprints) → ${unfingerprinted.state}`);
  else if (unfingerprinted.readings.unfingerprinted !== sources.length || unfingerprinted.readings.unchanged !== 0) problems.push(`projectIncremental(no fingerprints): unfingerprinted=${unfingerprinted.readings.unfingerprinted} unchanged=${unfingerprinted.readings.unchanged} — an uncompared source must not borrow 「unchanged」`);
  // A persisted source missing from the run is STALE, and said so.
  const absent = P.projectIncremental({ root, sources: sources.slice(1) });
  if (absent.state !== "ok" || absent.readings.absent !== 1) problems.push(`projectIncremental(one source absent): absent=${absent.readings?.absent}`);
  // 「no store」 is not-evaluated, never 「nothing changed」.
  const noStore = P.projectIncremental({ root: tempRootFor("pec009-no-store"), sources: [] });
  if (noStore.state !== "not-evaluated" || noStore.code !== "PROJECTION_STORE_ABSENT") problems.push(`projectIncremental(no store): state=${noStore.state} code=${noStore.code} — an unread carrier must not read as 「nothing changed」`);
  // Two answers to one question is refused, not resolved by picking the last.
  const duplicate = P.projectIncremental({ root, sources: [sources[0], sources[0]] });
  if (duplicate.state !== "refused") problems.push(`projectIncremental(duplicate sourceKey): state=${duplicate.state}`);

  return problems.length === 0
    ? pass(`live store: ${sources.length} sources · unchanged→0 changed · 1 flipped→1 changed/${changed.readings.affectedNodeIds.length + changed.readings.affectedRelationIds.length} ids · no-fingerprint→${unfingerprinted.readings.unfingerprinted} unfingerprinted · absent→1 · no-store→not-evaluated · duplicate→refused`)
    : fail(problems.join("; "));
}

function armBenchReproducible() {
  const problems = [];
  const artifact = readBenchArtifact();
  const spec = { id: "checker-small", kind: "synthetic", taskCount: 120, reportOverlay: true, description: "checker re-run: the SAME pipeline at a small size" };
  let first;
  let second;
  try {
    first = B.runBenchmark({ repetitions: 3, specs: [spec], command: "checker re-run" });
    second = B.runBenchmark({ repetitions: 3, specs: [spec], command: "checker re-run" });
  } finally {
    B.cleanupBenchTemps();
  }
  for (const [label, run] of [["first", first], ["second", second]]) {
    if (run.schema !== artifact.schema) problems.push(`${label} run schema=${run.schema}`);
    const dataset = run.datasets[0];
    // 120 task carriers + 120 report-sections + 12 themes = 252 nodes; 120 belongs_to + 120 evidenced_by = 240 edges.
    if (dataset.composition.nodeCount !== 252) problems.push(`${label} run nodes=${dataset.composition.nodeCount}, expected 252`);
    if (dataset.composition.relationCount !== 240) problems.push(`${label} run relations=${dataset.composition.relationCount}, expected 240`);
    for (const [op, reading] of Object.entries(dataset.readings)) problems.push(...benchReadingProblems(`${label}:${op}`, reading));
    if (run.growth.superlinearOps?.length) problems.push(`${label} run: a single-dataset run cannot classify growth`);
    if (run.defects.length !== 0) problems.push(`${label} run: a single-dataset run produced ${run.defects.length} defect(s)`);
  }
  // Determinism is about the INPUTS (counts), never the durations.
  if (JSON.stringify(first.datasets[0].composition) !== JSON.stringify(second.datasets[0].composition)) problems.push("two runs over the same deterministic inputs produced different compositions");
  return problems.length === 0
    ? pass(`re-ran the pipeline twice at 120 tasks: nodes=252 relations=240 both times, ${Object.keys(first.datasets[0].readings).length} readings measured per run`)
    : fail(problems.join("; "));
}

function armBenchNoExternalDb() {
  const problems = [];
  const artifact = readBenchArtifact();
  const source = fs.readFileSync(path.join(REPO_ROOT, BENCH_SCRIPT_REL), "utf8");
  const specifiers = source
    .split(/\r?\n/)
    .filter((line) => /^\s*import\s/.test(line))
    .flatMap((line) => [...line.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]));
  for (const specifier of specifiers) {
    if (!/^(node:|\.{1,2}\/)/.test(specifier)) problems.push(`the bench imports ${JSON.stringify(specifier)} — an external module is a new dependency`);
  }
  // It must be the SAME reader (AC/Plan: numbers from a second implementation are not measurements).
  if (!specifiers.some((specifier) => specifier.endsWith("graph-projection.ts"))) problems.push("the bench does not import the projection module it measures");
  if (/\bfunction\s+projectView\s*\(/.test(source) || /\bfunction\s+projectAll\s*\(/.test(source)) problems.push("the bench defines its own projection — every number would then be about a second reader");
  const described = P.describeGraphProjection();
  if (described.authority.usesExternalGraphDatabase !== false) problems.push("the projection vocabulary says an external graph database is used");
  if ((described.incremental?.writes ?? []).length !== 0) problems.push("the incremental entry declares a write surface");
  if (artifact.limits?.externalGraphDatabase !== false) problems.push("the artifact does not declare externalGraphDatabase=false");
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
  const dependencies = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  const graphDatabases = dependencies.filter((name) => /neo4j|arangodb|orientdb|tinkerpop|gremlin|janus|dgraph|graphdb|memgraph/i.test(name));
  if (graphDatabases.length > 0) problems.push(`package.json carries a graph database dependency: ${graphDatabases.join(",")}`);
  return problems.length === 0
    ? pass(`bench imports=${specifiers.length} (all node:/relative) · same reader=graph-projection.ts · graph-db deps=0 · declared writes=0`)
    : fail(problems.join("; "));
}

function benchDocProblems(artifact) {
  const problems = [];
  const limits = artifact.limits ?? {};
  if (typeof limits.scaleCap !== "string" || limits.scaleCap.length < 20) problems.push("limits.scaleCap is missing or too short — DoD requires the measured ceiling in words");
  if (!isObject(limits.scaleValidated) || !Array.isArray(limits.scaleValidated.datasets) || limits.scaleValidated.datasets.length === 0) problems.push("limits.scaleValidated carries no dataset list");
  if (!Array.isArray(limits.knownBottlenecks) || limits.knownBottlenecks.length < 3) problems.push(`limits.knownBottlenecks has ${limits.knownBottlenecks?.length ?? 0} entr(ies) — the artifact must name the known bottlenecks`);
  for (const entry of limits.knownBottlenecks ?? []) {
    if (typeof entry.area !== "string" || entry.area === "") problems.push("a known bottleneck carries no area");
    if (typeof entry.description !== "string" || entry.description === "") problems.push(`bottleneck ${JSON.stringify(entry.area)} carries no description`);
  }
  const contract = artifact.measurementContract ?? {};
  for (const key of ["statistic", "thresholds", "exogenousN", "costDecomposition"]) {
    if (typeof contract[key] !== "string" || contract[key] === "") problems.push(`measurementContract.${key} is missing`);
  }
  if (artifact.reproducibility?.deterministicInputs !== true) problems.push("reproducibility.deterministicInputs is not true");
  const host = artifact.host ?? {};
  for (const key of ["platform", "arch", "nodeVersion"]) if (typeof host[key] !== "string" || host[key] === "") problems.push(`host.${key} is missing — the host readings are part of the evidence`);
  if (!(host.cpuCount > 0)) problems.push("host.cpuCount is not a reading");
  if (!(host.totalMemBytes > 0)) problems.push("host.totalMemBytes is not a reading");
  for (const dataset of artifact.datasets ?? []) {
    if (!(dataset.workingSet?.rssBytes > 0)) problems.push(`${dataset.id}: no working-set reading (DoD requires the host working set)`);
    if (typeof dataset.workingSet?.heapUsedBytes !== "number") problems.push(`${dataset.id}: no heap reading`);
  }
  if (typeof limits.noTruncation?.allSourcesIngested !== "boolean") problems.push("limits.noTruncation.allSourcesIngested is missing — 「no hidden/truncated tasks」 must be a reading");
  return problems;
}

function armBenchDoc() {
  const problems = benchDocProblems(readBenchArtifact());
  return problems.length === 0
    ? pass(`limits.scaleCap, ${readBenchArtifact().limits.knownBottlenecks.length} known bottlenecks, host readings, per-dataset working set, noTruncation — all present`)
    : fail(problems.join("; "));
}

function armBenchSelfBite() {
  const artifact = readBenchArtifact();
  const problems = [];
  const clone = () => JSON.parse(JSON.stringify(artifact));
  // A run may legitimately end with `defects[]` EMPTY — after
  // gap-theme-projection-quadratic-themescope-relations-scan removed the last quadratic term, every
  // op is linear, so there is no defect to mutate. The three defect-shaped cases below therefore
  // SEED their own superlinear reading + defect. A mutation test whose subject comes from the live
  // artifact reports 「the predicate does not bite」 on a good run and 「it bites」 on a bad one — that
  // is backwards (硬规则 3b), so the subject is constructed here and the SEED is checked to pass the
  // predicate first: an unmutated seed that already fails would make every mutation below vacuous.
  const seeded = () => {
    const copy = clone();
    const target = (copy.growth.ops ?? []).find((entry) => entry.classification !== "superlinear" && typeof entry.excessOverLinearMs === "number") ?? null;
    // No op to seed (every one already reads superlinear): the artifact's own defect list is the
    // subject, and the mutations below bite on it directly.
    if (target === null) return copy;
    target.classification = "superlinear";
    copy.defects = [
      ...(copy.defects ?? []),
      {
        id: `seeded-${target.op}`,
        kind: "superlinear-cost",
        op: target.op,
        reading: { fromP50: target.fromP50, toP50: target.toP50, timeRatio: target.timeRatio, linearBound: target.linearBound, taskRatio: copy.growth.taskRatio },
        attribution: { hypothesis: "seeded by the self-bite arm — see the seed comment above", falsifier: "seeded", path: null },
        disposition: "recorded, inputs NOT shrunk",
        followUpTask: "seeded-follow-up",
      },
    ];
    return copy;
  };
  const seed = seeded();
  const seedProblems = benchGrowthProblems(seed);
  if (seedProblems.length > 0) problems.push(`the seeded superlinear-reading copy does not pass the predicate (${seedProblems.join("; ")}) — every defect mutation below would be vacuous`);
  const cases = [
    ["a deleted reading", (copy) => delete copy.datasets[0].readings["projection.timeline"], benchArtifactProblems],
    ["an interpolated p50 that is not a sample", (copy) => (copy.datasets[0].readings["projection.timeline"].p50 += 0.0001), benchArtifactProblems],
    ["a fabricated zeroRelationSourceRatio", (copy) => (copy.datasets[0].composition.zeroRelationSourceRatio = 0.5), benchCompositionProblems],
    ["a dropped defect beside a superlinear reading", (copy) => (copy.defects = []), benchGrowthProblems, seeded],
    ["a defect with no follow-up task", (copy) => (copy.defects[0].followUpTask = ""), benchGrowthProblems, seeded],
    ["a defect with no falsifier", (copy) => (copy.defects[0].attribution.falsifier = ""), benchGrowthProblems, seeded],
    ["a shrunk 3000-task input", (copy) => (copy.datasets.find((dataset) => dataset.id === "synthetic-3000").taskCount = 300), benchGrowthProblems],
    ["a missing scaleCap", (copy) => delete copy.limits.scaleCap, benchDocProblems],
    ["a dataset whose ratio no longer follows its counts", (copy) => (copy.datasets[0].composition.unknownNodeRatio = 0.1), benchCompositionProblems],
    ["a reading with too few samples", (copy) => (copy.datasets[0].readings["projection.themes"].n = 2), benchArtifactProblems],
  ];
  for (const [label, mutate, predicate, subject] of cases) {
    const copy = subject === undefined ? clone() : subject();
    mutate(copy);
    const caught = predicate(copy);
    if (!Array.isArray(caught) || caught.length === 0) problems.push(`the predicate does not bite on ${label}`);
  }
  return problems.length === 0
    ? pass(`all ${cases.length} mutations of the artifact were caught (a predicate that never fails is not a measurement)${artifact.defects.length === 0 ? " — the defect-shaped cases ran on a seeded superlinear copy (this run found no defect)" : ""}`)
    : fail(problems.join("; "));
}

// ── SEGMENTS ───────────────────────────────────────────────────────────────────────────────

const SEGMENTS = [
  {
    id: "pec-008",
    task: "PEC-008",
    module: PROJECTION_REL,
    arms: async () => [
      arm("pec-008:surface", armSurface),
      arm("pec-008:no-redeclaration", armNoRedeclaration),
      arm("pec-008:four-views", armFourViews),
      arm("pec-008:identity", armIdentity),
      arm("pec-008:metadata", armMetadata),
      arm("pec-008:empty-relations", armEmptyRelations),
      arm("pec-008:pagination", armPagination),
      arm("pec-008:refusals", armRefusals),
      arm("pec-008:time-basis", armTimeBasis),
      arm("pec-008:themes-identity", armThemesIdentity),
      arm("pec-008:residuals", armResiduals),
      arm("pec-008:read-only", armReadOnly),
      await asyncArm("pec-008:serve-reader", armServeReader),
      arm("pec-008:doc", armDoc),
      arm("pec-008:self-bite", armSelfBite),
      arm("pec-008:live-sample", armLiveSample),
    ],
  },
  {
    id: "pec-009",
    task: "PEC-009",
    // PEC-009 measures the SAME reader PEC-008 defines. Its arms validate the committed readings
    // AND re-run the pipeline at a small size: a committed file alone would be a claim, not a
    // measurement (硬规则 4 推论三 — 「关掉注入面还能通过」才是测量).
    module: "docs/analysis/pec-009-scale-bench.json",
    arms: async () => [
      arm("pec-009:artifact", armBenchArtifact),
      arm("pec-009:inputs", armBenchInputs),
      arm("pec-009:composition", armBenchComposition),
      arm("pec-009:growth", armBenchGrowth),
      arm("pec-009:incremental", armBenchIncremental),
      arm("pec-009:reproducible", armBenchReproducible),
      arm("pec-009:no-external-db", armBenchNoExternalDb),
      arm("pec-009:doc", armBenchDoc),
      arm("pec-009:self-bite", armBenchSelfBite),
    ],
  },
];

// ── RUNNER ─────────────────────────────────────────────────────────────────────────────────

async function run(segments) {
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
    results.push({ segment: segment.id, task: segment.task, arms: await segment.arms() });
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
  const lines = [`pec-008..009 projection/scale · repo=${REPO_ROOT}`];
  for (const result of results) {
    lines.push(`  segment ${result.segment} (${result.task})`);
    for (const entry of result.arms) lines.push(`    [${entry.state}] ${entry.name} — ${entry.detail} (${entry.ms}ms)`);
  }
  const summary = summarize(results);
  lines.push(`summary: arms=${summary.arms.length} pass=${summary.passed.length} fail=${summary.failed.length} not-evaluated=${summary.notEvaluated.length} (blocking=${summary.blockingNotEvaluated.length})`);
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

async function main(argv) {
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
    const results = await run(selected);
    const { text, summary } = render(results);
    process.stdout.write(text + "\n");
    if (options.json) process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
    process.exit(summary.exitCode);
  } catch (err) {
    process.stderr.write(`checker crashed: ${(err && err.stack) || err}\n`);
    process.exit(1);
  } finally {
    cleanupProjectionFixtures();
  }
}

const invokedDirectly = process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) main(process.argv.slice(2));
