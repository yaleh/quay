// pec-003-005-graph-history.mjs — the SHARED, segmented checker for the PEC graph-history track.
//
// ── WHY ONE SCRIPT FOR THREE TASKS ───────────────────────────────────────────────────────────────
// PEC-003 (store), PEC-004 (theme identity) and PEC-005 (history query) each ship a segment here, and
// each of their ACs names the SAME command (`--check` with its own segment green). The alternative —
// three scripts each re-deriving a store fixture — would let the three tasks disagree about what a
// valid store looks like. One fixture, one judge, three segments.
//
// ── THE SEGMENTS ─────────────────────────────────────────────────────────────────────────────────
//   pec-003  the incremental graph store (`packages/quay/src/semantic/graph/graph-store.ts`).
//   pec-004  stable theme identity + merge/split lineage (`packages/quay/src/semantic/graph/theme-identity.ts`).
//   pec-005  snapshots + time/theme/relation queries (`packages/quay/src/semantic/graph/history-query.ts`);
//            its arms are listed in the `ARMS: pec-005` section, next to the code that implements them.
//
// ── EXIT CODES (stated, because "not evaluated" must not look like "passed" — 硬规则 3b) ─────────
//   0  every blocking arm passed
//   1  at least one arm FAILED
//   3  no arm failed, but at least one blocking arm could not be evaluated (e.g. the external live
//      sample is absent). 3 is NOT a pass: it says the judge could not look.
//      `--allow-missing-live-sample` downgrades ONLY the live-sample arm to non-blocking (recorded as
//      not-evaluated in the output, never printed as a pass).
//
// ── WHAT EACH ARM IS FOR (each one names the AC clause it mechanizes) ───────────────────────────
//   surface            AC1  the store exports the API its consumers use, and imports its vocabulary
//                           from the PEC-002 contract instead of re-declaring it.
//   contract-consistency AC1  every stored row and the projected document validate with the CONTRACT's
//                           own validators (one judge, not two).
//   idempotency        AC2  ingest twice → counts identical, through BOTH mechanisms (fingerprint
//                           short-circuit AND id-keyed merge when the fingerprint changed).
//   incremental        AC2  a fingerprint change recomputes ONLY the affected rows, leaves a dirty
//                           record, and does not touch another source's rows.
//   dirty-retry        AC3  a failed derive yields `failed` + a dirty key and writes NO rows; a retry
//                           applies and clears the ledger. The failure is never an empty graph.
//   restart            AC4  the persisted graphId and evidence refs are read back from disk (and the
//                           persisted graphId is NOT recomputed — proven with a re-rooted id, because
//                           the default id is derivable and therefore unfalsifiable — 硬规则 4).
//   corruption         AC3/AC4  unreadable / unknown-version / contract-mismatch are distinct
//                           NOT-EVALUATED states, and none of them projects a document.
//   no-external-backend AC4  the store's file I/O is `node:fs` on one JSON file: no graph database.
//   joy-of-self-bite   —   the arms' judgement is falsifiable: 4 mutations each turn it red.
//   live-sample        DoD  a REAL plantuml-js task-history report + a REAL quay task file, ingested,
//                           with the readings (nodes/relations/dirty) printed.
//
// Run: node scripts/analysis/pec-003-005-graph-history.mjs --check [--segment pec-003]
//      node scripts/analysis/pec-003-005-graph-history.mjs --check --allow-missing-live-sample

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as T from "../../packages/quay/src/semantic/graph/theme-identity.ts";
import * as HQ from "../../packages/quay/src/semantic/graph/history-query.ts";
import { findFieldRedefinitions } from "./pec-002-graph-contract.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");

export const STATE = Object.freeze({ PASS: "pass", FAIL: "fail", NOT_EVALUATED: "not-evaluated" });

const STORE_REL = "packages/quay/src/semantic/graph/graph-store.ts";
const HISTORY_REL = "packages/quay/src/semantic/graph/history-query.ts";
const CONTRACT_REL = "packages/quay/src/semantic/graph/contract/graph-contract.ts";
const PLANTUML_RUN_ID = "run-20261227T232252Z-a03121";
const DEFAULT_PLANTUML_ROOT = process.env.PLANTUML_JS_ROOT || "/home/yale/work/plantuml-js";
const DEFAULT_PLANTUML_REPORT = path.join(DEFAULT_PLANTUML_ROOT, ".quay", "task-history-reports", PLANTUML_RUN_ID, "report.json");
const REAL_QUAY_TASK_REL = "tasks/PEC-003.md";

// ── THE ONE FIXTURE (imported by plugin/test/pec-graph-store.test.mjs) ───────────────────────

const H = (ch) => `sha256:${String(ch).repeat(64)}`;

/**
 * A small but STRUCTURALLY REAL task-history report: two themes, two tasks, one development with
 * evidence, one theme-level evidence ref. It carries the same key names the real report does
 * (`themes[].taskIds`, `taskSemantics[].lastEventAt`, `developments[].evidence[].excerptHash`) so the
 * adapter is exercised on the real shape, not on a shape invented here.
 */
export const REPORT_FIXTURE = Object.freeze({
  schema: "quay-task-history-report/v1",
  schemaVersion: "1",
  promptVersion: "fixture",
  generatedAt: "2026-12-28T00:00:00.000Z",
  snapshotHash: H("a"),
  inputHash: H("b"),
  reportHash: H("c"),
  themes: [
    {
      id: "theme-aaaaaaaaaaaa",
      key: "theme-one",
      title: "Theme one",
      summary: "first theme",
      taskIds: ["task-one", "task-two"],
      evidenceRefs: [{ taskId: "task-one", section: "verification", startLine: 10, endLine: 12, excerptHash: H("d") }],
    },
    {
      id: "theme-bbbbbbbbbbbb",
      key: "theme-two",
      title: "Theme two",
      summary: "second theme",
      taskIds: ["task-two"],
      evidenceRefs: [{ taskId: "task-two", section: "verification", startLine: 20, endLine: 22, excerptHash: H("e") }],
    },
  ],
  taskSemantics: [
    {
      taskId: "task-one",
      title: "Task one",
      status: "done",
      labels: ["fixture"],
      dependsOn: [],
      lastEventAt: "2026-12-27T10:00:00.000Z",
      timeSource: "status-event",
    },
    {
      taskId: "task-two",
      title: "Task two",
      status: "ready",
      labels: ["fixture"],
      dependsOn: ["task-one"],
      lastEventAt: "2026-12-27T11:00:00.000Z",
      timeSource: "status-event",
    },
  ],
  developments: [
    {
      id: "dev-one",
      themeId: "theme-aaaaaaaaaaaa",
      taskId: "task-one",
      at: "2026-12-27T10:00:00.000Z",
      evidence: [{ taskId: "task-one", section: "verification", startLine: 10, endLine: 12, excerptHash: H("d") }],
    },
    {
      id: "dev-two",
      themeId: "theme-bbbbbbbbbbbb",
      taskId: "task-two",
      at: "2026-12-27T11:00:00.000Z",
      evidence: [{ taskId: "task-two", section: "verification", startLine: 20, endLine: 22, excerptHash: H("e") }],
    },
  ],
  openItems: [],
});

export const REPORT_FIXTURE_RUN_ID = "run-fixture-pec003";
export const REPORT_FIXTURE_KEY = `task-history-report:${REPORT_FIXTURE_RUN_ID}`;
export const REPORT_FIXTURE_FINGERPRINT = S.fingerprintOfText(JSON.stringify(REPORT_FIXTURE));
export const TASK_FIXTURE_KEY = "task-file:fixture-task";
export const TASK_FIXTURE_TEXT = [
  "---",
  "id: fixture-task",
  "title: A fixture task",
  "status: ready",
  "labels:",
  "  - fixture",
  "---",
  "## Proposal",
  "",
  "A fixture proposal body.",
  "",
  "## Acceptance Criteria",
  "",
  "- [ ] the checker sees this section",
  "",
  "## Touches",
  "",
  "- packages/quay/src/semantic/graph/graph-store.ts",
  "",
].join("\n");

// ── THE PEC-004 THEME FIXTURE (one definition, used by the arms AND by the test file) ──────

/**
 * A task-history report whose themes have DISJOINT anchor sets, so merge/split/shrink scenarios
 * are expressible by mutating this object instead of hand-building nodes: every reader below goes
 * through the REAL adapter (`sliceFromTaskHistoryReport`) and the REAL projection
 * (`themeAnchorProjections`), so the arms judge the same path production uses.
 *
 * theme-alpha   task-alpha + task-beta (+ the sections its developments cite)
 * theme-beta    task-gamma
 * theme-noanchor  no taskIds, no evidenceRefs — the `proposed` case (Plan 4)
 */
export const THEME_REPORT_RUN_ID = "run-fixture-pec004";

export const THEME_REPORT_FIXTURE = Object.freeze({
  schema: "quay-task-history-report/v1",
  schemaVersion: "1",
  promptVersion: "fixture",
  generatedAt: "2026-12-28T00:00:00.000Z",
  snapshotHash: H("1"),
  inputHash: H("2"),
  reportHash: H("3"),
  themes: [
    {
      id: "theme-alpha",
      key: "duplication-consolidation",
      title: "Duplication consolidation",
      summary: "first anchored theme",
      taskIds: ["task-alpha", "task-beta"],
      evidenceRefs: [{ taskId: "task-alpha", section: "verification", startLine: 5, endLine: 8, excerptHash: H("4") }],
    },
    {
      id: "theme-beta",
      key: "structural-extraction",
      title: "Structural extraction",
      summary: "second anchored theme",
      taskIds: ["task-gamma"],
      evidenceRefs: [{ taskId: "task-gamma", section: "verification", startLine: 3, endLine: 6, excerptHash: H("5") }],
    },
    {
      id: "theme-noanchor",
      key: "unanchored-note",
      title: "A theme with nothing verifiable",
      summary: "no task ids and no evidence refs",
      taskIds: [],
      evidenceRefs: [],
    },
  ],
  taskSemantics: [
    { taskId: "task-alpha", title: "Task alpha", status: "done", labels: ["fixture"], dependsOn: [], lastEventAt: "2026-12-27T10:00:00.000Z", timeSource: "status-event" },
    { taskId: "task-beta", title: "Task beta", status: "ready", labels: ["fixture"], dependsOn: [], lastEventAt: "2026-12-27T11:00:00.000Z", timeSource: "status-event" },
    { taskId: "task-gamma", title: "Task gamma", status: "ready", labels: ["fixture"], dependsOn: [], lastEventAt: "2026-12-27T12:00:00.000Z", timeSource: "status-event" },
  ],
  developments: [
    {
      id: "dev-alpha-a",
      themeId: "theme-alpha",
      taskId: "task-alpha",
      at: "2026-12-27T10:00:00.000Z",
      evidence: [{ taskId: "task-alpha", section: "verification", startLine: 5, endLine: 8, excerptHash: H("4") }],
    },
    {
      id: "dev-alpha-b",
      themeId: "theme-alpha",
      taskId: "task-beta",
      at: "2026-12-27T11:00:00.000Z",
      evidence: [{ taskId: "task-beta", section: "verification", startLine: 9, endLine: 12, excerptHash: H("6") }],
    },
    {
      id: "dev-beta",
      themeId: "theme-beta",
      taskId: "task-gamma",
      at: "2026-12-27T12:00:00.000Z",
      evidence: [{ taskId: "task-gamma", section: "verification", startLine: 3, endLine: 6, excerptHash: H("5") }],
    },
  ],
  openItems: [],
});

/** A deep copy of the theme fixture, optionally mutated — this is how merge/split/shrink/no-anchor
 *  variants are expressed without a second hand-written report. */
export function themeReportFixture(mutate) {
  const copy = JSON.parse(JSON.stringify(THEME_REPORT_FIXTURE));
  if (mutate) mutate(copy);
  return copy;
}

// ── HARNESS ─────────────────────────────────────────────────────────────────────────────────

const TEMP_ROOTS = [];

function tmpRoot(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pec003-${label}-`));
  TEMP_ROOTS.push(root);
  return root;
}

function cleanup() {
  for (const root of TEMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* scratch dirs: a failure to remove one must not change the verdict */
    }
  }
  TEMP_ROOTS.length = 0;
}

function arm(name, fn) {
  const started = Date.now();
  try {
    const ran = fn();
    return { name, state: ran.state, detail: ran.detail, blocking: ran.blocking !== false, ms: Date.now() - started };
  } catch (err) {
    return { name, state: STATE.FAIL, detail: `arm threw: ${(err && err.stack) || err}`, blocking: true, ms: Date.now() - started };
  }
}

const pass = (detail) => ({ state: STATE.PASS, detail });
const fail = (detail) => ({ state: STATE.FAIL, detail });
const notEvaluated = (detail, blocking = true) => ({ state: STATE.NOT_EVALUATED, detail, blocking });

/** A ready-to-ingest store populated with the fixture report + the fixture task file. */
function seededStore(label = "seed") {
  const root = tmpRoot(label);
  const created = S.createGraphStore({ root, workspaceScope: "workspace:fixture", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") throw new Error(`createGraphStore → ${created.state}`);
  const store = created.store;
  const report = S.ingestSlice(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: REPORT_FIXTURE_FINGERPRINT,
    slice: S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID }),
    at: "2026-12-28T00:00:01.000Z",
  });
  if (report.state !== "applied") throw new Error(`fixture report ingest → ${report.state}: ${report.reason}`);
  const task = S.ingestSlice(store, {
    sourceKey: TASK_FIXTURE_KEY,
    sourceFingerprint: S.fingerprintOfText(TASK_FIXTURE_TEXT),
    slice: S.sliceFromTaskFile({ text: TASK_FIXTURE_TEXT, filePath: "tasks/fixture-task.md" }),
    at: "2026-12-28T00:00:02.000Z",
  });
  if (task.state !== "applied") throw new Error(`fixture task ingest → ${task.state}: ${task.reason}`);
  return { root, store };
}

/**
 * Derive the PEC-004 observations for a report through the REAL path — create a store, ingest the
 * report slice, project the themes — so the arms (and `plugin/test/pec-theme-identity.test.mjs`)
 * judge the path production uses rather than a hand-built observation list.
 */
export function themeObservationsFor(report = THEME_REPORT_FIXTURE, label = "themes") {
  const root = tmpRoot(label);
  const created = S.createGraphStore({ root, workspaceScope: "workspace:theme-fixture", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") throw new Error(`createGraphStore → ${created.state}`);
  const outcome = S.ingestSlice(created.store, {
    sourceKey: `task-history-report:${THEME_REPORT_RUN_ID}`,
    sourceFingerprint: S.fingerprintOfText(JSON.stringify(report)),
    slice: S.sliceFromTaskHistoryReport({ report, reportRunId: THEME_REPORT_RUN_ID }),
    at: "2026-12-28T00:00:01.000Z",
  });
  if (outcome.state !== "applied") throw new Error(`theme fixture ingest → ${outcome.state}: ${outcome.reason}`);
  return { observations: T.observationsFromStore(created.store), store: created.store, root };
}

/** A fresh ledger built by the REAL constructor (`createThemeIdentityLedger`) — never a hand-copied
 *  shape, so the arms cannot drift from the module's own layout. */
export function emptyIdentityLedger(label = "identity-ledger") {
  const root = tmpRoot(label);
  const created = T.createThemeIdentityLedger({ root, workspaceScope: "workspace:theme-fixture", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") throw new Error(`createThemeIdentityLedger → ${created.state}`);
  return { ledger: created.ledger, root };
}

/** Resolve, or throw with the module's own refusal reason (an arm must never treat `not-evaluated`
 *  as a pass — 硬规则 3b). */
export function resolveOrThrow(ledger, observations, at, decisions) {
  const outcome = T.resolveThemeIdentities({ ledger, observations, at, decisions });
  if (outcome.state !== "resolved") throw new Error(`resolveThemeIdentities → ${outcome.state}: ${outcome.reason}`);
  return outcome;
}

// ── ARMS: pec-003 ───────────────────────────────────────────────────────────────────────────
/** AC1 — the exported surface PEC-004/005 and the tests consume, plus the import rule that makes the
 *  contract the SINGLE definition of the graph vocabulary. */
function armSurface() {
  const problems = [];
  const functions = [
    "createGraphStore",
    "readGraphStore",
    "writeGraphStore",
    "serializeGraphStore",
    "validateStoreFile",
    "ingestSlice",
    "ingestSource",
    "retryDirtySources",
    "markAbsentSourcesDirty",
    "dirtyKeys",
    "storeReadings",
    "snapshotDocument",
    "sliceFromTaskHistoryReport",
    "sliceFromTaskFile",
    "fingerprintOfText",
    "fingerprintOfFile",
    "sectionSpan",
    "storeFileFor",
    "graphIdFor",
    "combinedFingerprint",
    "mergeNodeNodes",
    "mergeRelationRows",
  ];
  for (const name of functions) {
    if (typeof S[name] !== "function") problems.push(`missing export "${name}"`);
  }
  const values = [
    "GRAPH_STORE_SCHEMA_VERSION",
    "GRAPH_STORE_LAYOUT",
    "STORE_READ_STATES",
    "STORE_ERROR_CODES",
    "DIRTY_REASONS",
    "STORE_MIGRATIONS",
    "MAX_INGEST_RECORDS",
  ];
  for (const name of values) {
    if (!(name in S)) problems.push(`missing export "${name}"`);
  }

  // The read states must be >2 distinct words: "ok"/"not ok" is exactly the boolean that lets a
  // corrupt store pass as an absent one (硬规则 3).
  if (!Array.isArray(S.STORE_READ_STATES) || S.STORE_READ_STATES.length < 4) {
    problems.push(`STORE_READ_STATES must enumerate at least 4 states, got ${JSON.stringify(S.STORE_READ_STATES)}`);
  }
  for (const word of ["ok", "absent", "unreadable", "unsupported-version", "contract-mismatch"]) {
    if (!S.STORE_READ_STATES.includes(word)) problems.push(`read state "${word}" missing`);
  }

  // Store-level error codes must be DISJOINT from the contract's: a caller that sees a code must be
  // able to tell "the file is broken" from "a node is broken" without parsing the message.
  const overlap = S.STORE_ERROR_CODES.filter((code) => G.CONTRACT_ERROR_CODES.includes(code));
  if (overlap.length > 0) problems.push(`store error codes overlap the contract's: ${overlap.join(",")}`);

  // The store's own vocabulary must come from the contract, not a local copy.
  const storePath = path.join(REPO_ROOT, STORE_REL);
  const storeCode = stripComments(fs.readFileSync(storePath, "utf8"));
  const importSpecifiers = [...storeCode.matchAll(/^import[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  if (!importSpecifiers.some((spec) => spec.endsWith("/graph-contract.ts"))) {
    problems.push(`${STORE_REL} does not import from graph-contract.ts`);
  }
  const relit = [...new Set(importSpecifiers)].sort();

  return problems.length === 0
    ? pass(
        `exports functions=${functions.length} values=${values.length} readStates=${S.STORE_READ_STATES.join("|")} storeErrorCodes=${S.STORE_ERROR_CODES.length} contractOverlap=0 imports=[${relit.join(", ")}]`,
      )
    : fail(problems.join("; "));
}

/** AC1 — the stored rows and the projected document are judged by the CONTRACT's validators, and no
 *  module outside the contract re-declares the graph vocabulary. */
function armContractConsistency() {
  const problems = [];
  const { store } = seededStore("consistency");
  const readings = S.storeReadings(store);
  if (readings.contractVersion !== G.GRAPH_CONTRACT_VERSION) {
    problems.push(`store contractVersion=${readings.contractVersion} ≠ contract ${G.GRAPH_CONTRACT_VERSION}`);
  }
  if (readings.nodeCount === 0 || readings.relationCount === 0) {
    problems.push(`fixture produced an empty graph (nodes=${readings.nodeCount} relations=${readings.relationCount}) — the arm would pass vacuously`);
  }

  // Every stored row, re-judged with the contract's per-row validators.
  let rowIssues = 0;
  for (const [id, node] of Object.entries(store.nodes)) {
    const issues = [];
    G.validateGraphNode(node, issues, id);
    rowIssues += issues.length;
  }
  for (const [id, relation] of Object.entries(store.relations)) {
    const issues = [];
    G.validateGraphRelation(relation, issues, id);
    rowIssues += issues.length;
  }

  // The projected document must be a VALID GraphDocument — this is the end-to-end claim.
  const snapshot = S.snapshotDocument(store);
  if (snapshot.state !== "ok") {
    problems.push(`snapshotDocument → ${snapshot.state}: ${snapshot.reason}`);
  } else {
    const revalidated = G.validateGraphDocument(snapshot.document);
    if (!revalidated.ok) {
      problems.push(`projected document refused by the contract: ${revalidated.issues.map((i) => i.code).join(",")}`);
    }
    if (snapshot.document.contractVersion !== G.GRAPH_CONTRACT_VERSION) problems.push("projected document lost contractVersion");
    if (snapshot.document.graphId !== store.graphId) problems.push("projected document lost graphId");
  }

  // No second declaration of the graph vocabulary anywhere else in the repo.
  const redefinitions = findFieldRedefinitions(REPO_ROOT, [
    "scripts/analysis/pec-002-graph-contract.mjs",
    "scripts/analysis/pec-003-005-graph-history.mjs",
  ]);
  for (const finding of redefinitions) problems.push(`redefinition: ${finding.file} (${finding.kind}: ${finding.detail})`);

  return problems.length === 0
    ? pass(
        `rows re-judged=${readings.nodeCount + readings.relationCount} rowIssues=${rowIssues} document=${snapshot.state} nodeKinds=${JSON.stringify(readings.nodeKinds)} relationKinds=${JSON.stringify(readings.relationKinds)} redefinitions=0`,
      )
    : fail(problems.join("; "));
}

/** AC2 — same input twice must not double the counts, through BOTH the short-circuit and the merge. */
function armIdempotency() {
  const problems = [];
  const { store } = seededStore("idem");
  const before = S.storeReadings(store);

  // (a) the fingerprint short-circuit.
  const shortcut = S.ingestSlice(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: REPORT_FIXTURE_FINGERPRINT,
    slice: S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID }),
    at: "2026-12-28T00:00:10.000Z",
  });
  if (shortcut.state !== "unchanged") problems.push(`second ingest of the same fingerprint → ${shortcut.state} (expected "unchanged")`);
  const afterShortcut = S.storeReadings(store);
  if (afterShortcut.nodeCount !== before.nodeCount || afterShortcut.relationCount !== before.relationCount) {
    problems.push(`shortcut doubled the graph: nodes ${before.nodeCount}→${afterShortcut.nodeCount}, relations ${before.relationCount}→${afterShortcut.relationCount}`);
  }

  // (b) the load-bearing one: a DIFFERENT fingerprint with identical content must MERGE by id. This is
  //     the path the short-circuit skips, so if the merge were append-shaped the counts would double
  //     here even though (a) looked fine.
  const mergePath = S.ingestSlice(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: S.fingerprintOfText("a different fingerprint for the same content"),
    slice: S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID }),
    at: "2026-12-28T00:00:11.000Z",
  });
  if (mergePath.state !== "applied") problems.push(`re-ingest with a changed fingerprint → ${mergePath.state} (expected "applied")`);
  const afterMerge = S.storeReadings(store);
  if (afterMerge.nodeCount !== before.nodeCount || afterMerge.relationCount !== before.relationCount) {
    problems.push(`id-keyed merge doubled the graph: nodes ${before.nodeCount}→${afterMerge.nodeCount}, relations ${before.relationCount}→${afterMerge.relationCount}`);
  }
  // A merge must not duplicate the evidence either.
  for (const [id, relation] of Object.entries(store.relations)) {
    const seen = new Set();
    for (const ref of relation.evidenceRefs) {
      if (seen.has(ref.locator)) problems.push(`relation ${id} carries a duplicated evidence ref ${ref.locator}`);
      seen.add(ref.locator);
    }
  }

  // Control: what a NON-merging implementation would have produced. If the two numbers were equal the
  // arm could not tell a correct store from an append-shaped one.
  const slice = S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID });
  const appendShapedNodes = new Set([...slice.nodes.map((n) => n.id), ...slice.nodes.map((n) => n.id)]).size + slice.nodes.length;
  if (appendShapedNodes === before.nodeCount) {
    problems.push("control failed: an append-shaped implementation would report the same node count — the arm cannot distinguish them");
  }

  return problems.length === 0
    ? pass(
        `first ingest nodes=${before.nodeCount} relations=${before.relationCount} · shortcut=${shortcut.state} (${afterShortcut.nodeCount}/${afterShortcut.relationCount}) · changed-fingerprint=${mergePath.state} (${afterMerge.nodeCount}/${afterMerge.relationCount}) · appendShapedWouldBe=${appendShapedNodes} nodes`,
      )
    : fail(problems.join("; "));
}

/** AC2 — a changed fingerprint recomputes ONLY the affected ids and leaves a dirty record; a second
 *  source's rows are untouched. */
function armIncremental() {
  const problems = [];
  const { store } = seededStore("incremental");
  const otherOwned = S.ownedIds(store, TASK_FIXTURE_KEY);
  const otherRowsBefore = {
    nodes: Object.fromEntries(otherOwned.nodeIds.map((id) => [id, JSON.stringify(store.nodes[id])])),
    relations: Object.fromEntries(otherOwned.relationIds.map((id) => [id, JSON.stringify(store.relations[id])])),
  };
  const ownedBefore = S.ownedIds(store, REPORT_FIXTURE_KEY);

  // Mutate the report: one theme title changes, one theme disappears.
  const mutated = JSON.parse(JSON.stringify(REPORT_FIXTURE));
  mutated.themes[0].title = "Theme one (renamed)";
  mutated.themes.splice(1, 1);
  mutated.developments = mutated.developments.filter((dev) => dev.themeId !== "theme-bbbbbbbbbbbb");

  const outcome = S.ingestSlice(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: S.fingerprintOfText("mutated report fingerprint"),
    slice: S.sliceFromTaskHistoryReport({ report: mutated, reportRunId: REPORT_FIXTURE_RUN_ID }),
    at: "2026-12-28T00:00:20.000Z",
  });
  if (outcome.state !== "applied") problems.push(`mutated re-ingest → ${outcome.state}: ${outcome.reason}`);

  // 1. The dirty record exists for the affected ids and was cleared by the successful apply.
  if (outcome.dirtyMarkedNodeIds.length === 0) problems.push("no dirty ids were marked for a changed fingerprint");
  const markedOutside = outcome.dirtyMarkedNodeIds.filter((id) => !ownedBefore.nodeIds.includes(id));
  if (markedOutside.length > 0) problems.push(`marked ids outside the source's own set: ${markedOutside.join(",")}`);
  const record = outcome.record;
  if (!record || record.dirtyMarkedNodeIds.length === 0) problems.push("the ingest record did not record the dirty marking");
  if (!record || record.dirtyPeak === 0) problems.push("dirtyPeak=0 after marking a changed fingerprint — the mark left no trace");
  if (record && record.dirtyAfter !== 0) problems.push(`dirtyAfter=${record.dirtyAfter} after a successful apply (expected 0)`);
  if (S.dirtyKeys(store).length !== 0) problems.push(`dirty ledger left ${S.dirtyKeys(store).length} key(s) after a successful apply`);

  // 2. Only affected ids were recomputed.
  const recomputedOutside = outcome.recomputedNodeIds.filter((id) => !ownedBefore.nodeIds.includes(id));
  if (recomputedOutside.length > 0) problems.push(`recomputed ids outside the source's own set: ${recomputedOutside.join(",")}`);

  // 3. The OTHER source's rows are byte-identical.
  let touchedForeign = 0;
  for (const [id, before] of Object.entries(otherRowsBefore.nodes)) {
    if (JSON.stringify(store.nodes[id]) !== before) touchedForeign += 1;
  }
  for (const [id, before] of Object.entries(otherRowsBefore.relations)) {
    if (JSON.stringify(store.relations[id]) !== before) touchedForeign += 1;
  }
  if (touchedForeign > 0) problems.push(`${touchedForeign} row(s) owned by ${TASK_FIXTURE_KEY} changed during another source's ingest`);

  // 4. The renamed title landed and the removed theme's node is gone (pruned only for its owner).
  const renamed = S.snapshotDocument(store);
  if (renamed.state !== "ok") {
    problems.push(`post-mutation snapshot → ${renamed.state}: ${renamed.reason}`);
  } else {
    const theme = renamed.document.nodes.find((node) => node.id === "theme:theme-aaaaaaaaaaaa");
    if (!theme || theme.attrs.title !== "Theme one (renamed)") problems.push("the renamed theme title did not land in the store");
    if (renamed.document.nodes.some((node) => node.id === "theme:theme-bbbbbbbbbbbb")) {
      problems.push("the removed theme survived its own source's re-ingest");
    }
  }

  return problems.length === 0
    ? pass(
        `recomputed nodes=${outcome.recomputedNodeIds.length} rels=${outcome.recomputedRelationIds.length} · dirtyMarked=${outcome.dirtyMarkedNodeIds.length} peak=${record.dirtyPeak} after=${record.dirtyAfter} · foreignRowsTouched=${touchedForeign}`,
      )
    : fail(problems.join("; "));
}

/** AC3 — a failed derive is a `failed` STATE with a dirty key and NO rows; a retry applies and clears.
 *  The failure must never be recorded as an empty graph. */
function armDirtyRetry() {
  const problems = [];
  const root = tmpRoot("dirty");
  const created = S.createGraphStore({ root, workspaceScope: "workspace:dirty", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") throw new Error(`createGraphStore → ${created.state}`);
  const store = created.store;

  const boom = new Error("history report is unreadable (simulated)");
  const failed = S.ingestSource(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: REPORT_FIXTURE_FINGERPRINT,
    produce: () => {
      throw boom;
    },
    at: "2026-12-28T00:00:30.000Z",
  });
  if (failed.state !== "failed") problems.push(`a throwing producer → ${failed.state} (expected "failed")`);
  if (failed.record?.outcome !== "failed") problems.push("the failed ingest left no journal record");
  if (store.failures.length !== 1) problems.push(`failure ledger has ${store.failures.length} row(s) (expected 1)`);
  if (S.dirtyKeys(store).length !== 1) problems.push(`dirty ledger has ${S.dirtyKeys(store).length} key(s) (expected 1 source-level key)`);
  if (S.dirtyKeys(store)[0]?.nodeId !== null) problems.push("a first-ingest failure should carry a source-level dirty key (nodeId null)");
  const afterFailure = S.storeReadings(store);
  if (afterFailure.nodeCount !== 0) problems.push(`a failed ingest wrote ${afterFailure.nodeCount} node(s)`);

  // The failure must not be projectable as a successful empty graph either: the coverage is "none"
  // and the unknown ledger RECORDS the failure.
  const failedDoc = S.snapshotDocument(store);
  if (failedDoc.state !== "ok") problems.push(`snapshot after a failure → ${failedDoc.state} (a valid document NAMING the failure is expected)`);
  else {
    if (failedDoc.document.unknown.state !== "recorded") problems.push("the document after a failure claims nothing is unknown");
    if (failedDoc.document.coverage.state === "full") problems.push("the document after a failure claims full coverage");
  }

  // A retry that resolves applies the slice and clears the ledger.
  const retried = S.retryDirtySources(store, {
    resolve: () => ({
      sourceFingerprint: REPORT_FIXTURE_FINGERPRINT,
      slice: S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID }),
    }),
    at: "2026-12-28T00:00:31.000Z",
  });
  if (retried.state !== "retried") problems.push(`retryDirtySources → ${retried.state}`);
  if (retried.attempts[0]?.state !== "applied") problems.push(`retry attempt → ${retried.attempts[0]?.state} (expected "applied")`);
  if (retried.dirtyAfter.length !== 0) problems.push(`retry left ${retried.dirtyAfter.length} dirty key(s)`);

  // A retry whose resolver cannot produce anything must KEEP the key (with attempts incremented) —
  // "tried and still broken" is NOT done.
  const store2 = seededStore("dirty-unresolved").store;
  S.markAbsentSourcesDirty(store2, [TASK_FIXTURE_KEY], { at: "2026-12-28T00:00:40.000Z" });
  const dirtyBeforeUnresolved = S.dirtyKeys(store2).length;
  const unresolved = S.retryDirtySources(store2, { resolve: () => null, at: "2026-12-28T00:00:41.000Z" });
  if (unresolved.attempts.every((attempt) => attempt.state !== "unresolved")) problems.push("an unresolved retry was not reported as unresolved");
  if (S.dirtyKeys(store2).length !== dirtyBeforeUnresolved) problems.push("an unresolved retry dropped its dirty keys");
  if (!S.dirtyKeys(store2).every((key) => key.attempts >= 2)) problems.push("an unresolved retry did not increment attempts");

  // …and resolving it afterwards DOES clear the ledger (a source marked absent then re-supplied), even
  // though its fingerprint never changed. This is the `recompute` bypass: the unchanged shortcut must
  // not turn a retry into a silent no-op.
  const recovered = S.retryDirtySources(store2, {
    resolve: () => ({
      sourceFingerprint: S.fingerprintOfText(JSON.stringify(REPORT_FIXTURE)),
      slice: S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID }),
    }),
    at: "2026-12-28T00:00:42.000Z",
  });
  if (recovered.attempts[0]?.state !== "applied") {
    problems.push(`a same-fingerprint retry → ${recovered.attempts[0]?.state} (the unchanged shortcut must not swallow a retry)`);
  }
  if (S.dirtyKeys(store2).length !== 0) problems.push("a successful same-fingerprint retry left dirty keys");

  return problems.length === 0
    ? pass(
        `failed=${failed.state} failureRows=${S.storeReadings(store).failureCount} dirtyAfterFailure=1 retry=${retried.attempts[0]?.state} dirtyAfterRetry=${retried.dirtyAfter.length} · unresolvedKept=${dirtyBeforeUnresolved} · sameFingerprintRetry=${recovered.attempts[0]?.state}`,
      )
    : fail(problems.join("; "));
}

/** AC4 — a restart reads the SAME graphId and evidence refs from DISK, and the persisted graphId is
 *  not recomputed (proven by re-rooting it: the default id is derivable, so it cannot falsify this). */
function armRestart() {
  const problems = [];
  const customGraphId = "graph:re-rooted-0001";
  const root = tmpRoot("restart");
  const created = S.createGraphStore({ root, workspaceScope: "workspace:restart", graphId: customGraphId, at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") throw new Error(`createGraphStore → ${created.state}`);
  const store = created.store;
  const ingest = S.ingestSlice(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: REPORT_FIXTURE_FINGERPRINT,
    slice: S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID }),
    at: "2026-12-28T00:00:50.000Z",
  });
  if (ingest.state !== "applied") problems.push(`seed ingest → ${ingest.state}`);
  const written = S.writeGraphStore(root, store, "2026-12-28T00:00:51.000Z");

  // Mutate the IN-MEMORY copy after the write. A read that returns the in-memory graph instead of the
  // file would then disagree — that is what makes this a measurement instead of an echo.
  store.nodes["task:phantom"] = {
    id: "task:phantom",
    kind: "task",
    label: "phantom",
    attrs: { title: "phantom", status: "ready" },
    evidenceRefs: [],
    temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "never written" },
  };

  const readBack = S.readGraphStore(root);
  if (readBack.state !== "ok") {
    problems.push(`restart read → ${readBack.state}: ${readBack.reason}`);
  } else {
    const restored = readBack.store;
    if (restored.graphId !== customGraphId) problems.push(`graphId after restart = ${JSON.stringify(restored.graphId)} (expected the persisted ${JSON.stringify(customGraphId)})`);
    if (readBack.derivedGraphId === customGraphId) problems.push("the derived graphId equals the persisted one — the arm cannot distinguish a read from a recompute");
    if (S.storeReadings(restored).nodeCount !== S.storeReadings(store).nodeCount - 1) {
      problems.push("the read returned the in-memory graph (the post-write mutation leaked into the read)");
    }
    if ("task:phantom" in restored.nodes) problems.push("the post-write in-memory node was read back from disk — it cannot have been persisted");

    // Evidence refs survive byte-for-byte.
    const before = Object.values(store.relations).find((relation) => relation.evidenceRefs.length > 0);
    const after = before ? restored.relations[before.id] : undefined;
    if (!before) problems.push("fixture produced no relation with evidence — the evidence-survival check would be vacuous");
    else if (!after) problems.push(`relation ${before.id} did not survive the restart`);
    else if (JSON.stringify(after.evidenceRefs) !== JSON.stringify(before.evidenceRefs)) problems.push("evidence refs changed across the restart");

    // Deterministic bytes: re-serializing the read-back store reproduces the file byte-for-byte.
    const secondPass = S.serializeGraphStore(restored);
    const onDisk = fs.readFileSync(written.filePath, "utf8");
    if (secondPass !== onDisk) problems.push("re-serializing the read-back store did not reproduce the file bytes");
    if (readBack.migratedFrom !== null) problems.push(`a v1 store reported migratedFrom=${readBack.migratedFrom}`);
  }

  return problems.length === 0
    ? pass(
        `graphId=${customGraphId} derived=${readBack.derivedGraphId} nodes=${S.storeReadings(readBack.store).nodeCount} bytes=${written.bytes} evidenceRefsSurvived=ok bytesReproduced=ok`,
      )
    : fail(problems.join("; "));
}

/** AC3/AC4 — corruption, unknown versions and contract mismatches are DISTINCT not-evaluated states and
 *  none of them projects a document. */
function armCorruption() {
  const problems = [];
  const { root, store } = seededStore("corrupt");
  S.writeGraphStore(root, store, "2026-12-28T00:01:00.000Z");
  const filePath = S.storeFileFor(root);
  const goodText = fs.readFileSync(filePath, "utf8");
  const goodFile = JSON.parse(goodText);

  const check = (label, textOrObject, expectedState, expectedCode) => {
    fs.writeFileSync(filePath, typeof textOrObject === "string" ? textOrObject : JSON.stringify(textOrObject, null, 2), "utf8");
    const reading = S.readGraphStore(root);
    if (reading.state !== expectedState) problems.push(`${label}: state=${reading.state} (expected ${expectedState})`);
    if (reading.state !== "ok") {
      if (expectedCode && !reading.issues.some((issue) => issue.code === expectedCode)) {
        problems.push(`${label}: expected issue ${expectedCode}, got ${reading.issues.map((i) => i.code).join(",") || "(none)"}`);
      }
      const snapshot = S.snapshotDocument(reading);
      if (snapshot.state !== "not-evaluated") problems.push(`${label}: an unreadable store projected a document (state=${snapshot.state})`);
    }
    return reading;
  };

  // (a) truncated JSON
  check("truncated json", goodText.slice(0, Math.floor(goodText.length / 2)), "unreadable", "STORE_FILE_NOT_JSON");
  // (b) a JSON array instead of an object
  check("array instead of object", "[]", "unreadable", "STORE_NOT_OBJECT");
  // (c) the relations map deleted — "no relations" must NOT read as an empty relation layer
  const noRelations = JSON.parse(goodText);
  delete noRelations.relations;
  check("relations map removed", noRelations, "unreadable", "STORE_FIELD_MISSING");
  // (d) one node whose kind is unregistered
  const badKind = JSON.parse(goodText);
  const someNodeId = Object.keys(badKind.nodes)[0];
  badKind.nodes[someNodeId] = { ...badKind.nodes[someNodeId], kind: "concept" };
  check("unregistered node kind", badKind, "unreadable", "STORE_NODE_INVALID");
  // (e) a node whose map key disagrees with its id (the dedupe key would be wrong)
  const badKey = JSON.parse(goodText);
  const firstId = Object.keys(badKey.nodes)[0];
  badKey.nodes["task:somewhere-else"] = badKey.nodes[firstId];
  delete badKey.nodes[firstId];
  check("map key disagrees with node id", badKey, "unreadable", "STORE_NODE_INVALID");
  // (f) an unknown store schema version, with NO registered migration
  const futureVersion = JSON.parse(goodText);
  futureVersion.storeSchemaVersion = "quay-pec-graph-store/v99";
  const unsupported = check("unknown schema version", futureVersion, "unsupported-version", "STORE_VERSION_UNSUPPORTED");
  if (!unsupported.reason || !/v99/.test(unsupported.reason)) problems.push("the unsupported-version reason does not name the declared version");
  // (g) a store written under a different CONTRACT version
  const otherContract = JSON.parse(goodText);
  otherContract.contractVersion = "quay-pec-graph/v0";
  check("contract version mismatch", otherContract, "contract-mismatch", "STORE_CONTRACT_MISMATCH");

  // (h) THE MIGRATION SEAM: with a registered step the same file becomes readable, and the read says
  //     what it upgraded from. This proves the chain executes; it does NOT prove a production
  //     migration has ever run (the registry is empty at v1 — see STORE_MIGRATIONS' status note).
  fs.writeFileSync(filePath, JSON.stringify(futureVersion, null, 2), "utf8");
  const migration = {
    from: "quay-pec-graph-store/v99",
    to: S.GRAPH_STORE_SCHEMA_VERSION,
    describe: "checker-injected: v99 → v1 (identity upgrade)",
    migrate: (file) => ({ ok: true, file: { ...file, storeSchemaVersion: S.GRAPH_STORE_SCHEMA_VERSION } }),
  };
  const migrated = S.readGraphStore(root, { migrations: [migration] });
  if (migrated.state !== "ok") problems.push(`injected migration → ${migrated.state}: ${migrated.reason}`);
  else if (migrated.migratedFrom !== "quay-pec-graph-store/v99") problems.push(`migratedFrom=${migrated.migratedFrom} (expected the declared v99)`);
  const refusing = S.readGraphStore(root, {
    migrations: [{ ...migration, migrate: () => ({ ok: false, reason: "injected refusal" }) }],
  });
  if (refusing.state !== "unsupported-version") problems.push(`a refusing migration → ${refusing.state} (expected unsupported-version)`);
  if (!refusing.reason || !/injected refusal/.test(refusing.reason)) problems.push("the refusing migration's reason was not surfaced");

  // A missing file is `absent` — a REAL reading, distinct from every failure above.
  const absentRoot = tmpRoot("absent");
  const absent = S.readGraphStore(absentRoot);
  if (absent.state !== "absent") problems.push(`a root with no store → ${absent.state} (expected "absent")`);
  const absentSnapshot = S.snapshotDocument(absent);
  if (absentSnapshot.state !== "not-evaluated") problems.push("an absent store projected a document");

  return problems.length === 0
    ? pass(
        `cases=8 unreadable/notEvaluated=5 unsupported-version=2(none+refusing) contract-mismatch=1 absent=1 projectedDocuments=0 · registrySize=${S.STORE_MIGRATIONS.length} (injected migration applied: v99→${migrated.migratedFrom ? "v1" : "?"})`,
      )
    : fail(problems.join("; "));
}

/** AC4 — no graph database: every import the store makes RESOLVES to a `node:*` builtin or to a file
 *  inside this repo (a sibling semantic module or a kernel leaf), and its code names no backend.
 *  Judged by POSITION (comments/strings stripped) and by RESOLUTION (see `judgeImportBoundary`) —
 *  never by a table of literal paths, which encodes the directory layout of the day it was written. */
function armNoExternalBackend() {
  const filePath = path.join(REPO_ROOT, STORE_REL);
  const code = stripComments(fs.readFileSync(filePath, "utf8"));
  const boundary = judgeImportBoundary({ code, filePath, repoRoot: REPO_ROOT });
  const problems = [...boundary.problems];
  const backendPattern = /\b(neo4j|cayley|dgraph|janusgraph|arangodb|sqlite|better-sqlite3|postgres|mongodb|redis|graphql|neo4j-driver)\b/gi;
  const hits = [...code.matchAll(backendPattern)].map((m) => m[0]);
  if (hits.length > 0) problems.push(`graph-backend identifier(s) in code: ${[...new Set(hits)].join(",")}`);
  if (!/node:fs/.test(code)) problems.push("the store does not use node:fs — it cannot be file-backed");
  return problems.length === 0
    ? pass(`imports=[${boundary.specifiers.join(", ")}] backendIdentifiers=0 fileBacked=node:fs`)
    : fail(problems.join("; "));
}

/** The arms' judgement must be FALSIFIABLE. Four mutations, each of which a broken store would show,
 *  must turn the corresponding judgement red. */
function armSelfBite() {
  const problems = [];
  const { store } = seededStore("bite");
  let bites = 0;

  // 1. A dangling relation endpoint must make the projected document invalid.
  const dangling = S.snapshotDocument(store);
  if (dangling.state !== "ok") problems.push("the seeded store does not project cleanly — the self-bite baseline is broken");
  else {
    const doctored = JSON.parse(JSON.stringify(dangling.document));
    doctored.relations.relations[0].to = "theme:does-not-exist";
    doctored.relations.relations[0].id = `belongs_to:${doctored.relations.relations[0].from}->theme:does-not-exist`;
    const refused = G.validateGraphDocument(doctored);
    if (!refused.ok && refused.issues.some((issue) => issue.code === "RELATION_ENDPOINT_DANGLING")) bites += 1;
    else problems.push("a dangling endpoint was not refused");
  }

  // 2. A relation with no evidence must be refused.
  const noEvidence = S.snapshotDocument(store);
  if (noEvidence.state === "ok") {
    const doctored = JSON.parse(JSON.stringify(noEvidence.document));
    doctored.relations.relations[0].evidenceRefs = [];
    const refused = G.validateGraphDocument(doctored);
    if (!refused.ok && refused.issues.some((issue) => issue.code === "RELATION_EVIDENCE_REQUIRED")) bites += 1;
    else problems.push("a relation with empty evidence was not refused");
  }

  // 3. A store file with a doctored node must read as unreadable, NOT as a smaller graph.
  const root = tmpRoot("bite-disk");
  S.writeGraphStore(root, store, "2026-12-28T00:02:00.000Z");
  const filePath = S.storeFileFor(root);
  const onDisk = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const victim = Object.keys(onDisk.nodes)[0];
  onDisk.nodes[victim] = { ...onDisk.nodes[victim], temporal: { at: "2026-12-28T00:00:00.000Z", datePrecision: "unknown", timeSource: "declared", reason: null } };
  fs.writeFileSync(filePath, JSON.stringify(onDisk, null, 2), "utf8");
  const reading = S.readGraphStore(root);
  if (reading.state === "unreadable" && S.snapshotDocument(reading).state === "not-evaluated") bites += 1;
  else problems.push(`a store with a node whose precision claims more than its literal → ${reading.state} (expected unreadable)`);

  // 4. The idempotency arm's MEASUREMENT must be able to distinguish merge from append: an
  //    append-shaped result for the fixture's own slice is a different number.
  const slice = S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID });
  const merging = new Set(slice.nodes.map((node) => node.id)).size;
  const appending = slice.nodes.length * 2;
  if (merging !== slice.nodes.length) problems.push("the fixture slice contains duplicate node ids — the merge/append control is meaningless");
  if (appending === merging) problems.push("append and merge produce the same count — the control cannot distinguish them");
  else bites += 1;

  return problems.length === 0 && bites === 4
    ? pass(`mutations=4 all bit (danglingEndpoint, emptyEvidence, corruptNodeOnDisk, mergeVsAppendControl) merges=${merging} appends=${appending}`)
    : fail(`${problems.join("; ")} (bites=${bites}/4)`);
}

/** DoD — the contract DOC must state the storage path and the migration rules, and what it states must
 *  be what the CODE does. Prose that names a path the code does not use is drift, and drift in a path
 *  is how a reader goes looking for a store that is not there. */
function armDocAlignment() {
  const problems = [];
  const docRel = "docs/references/pec-graph-contract.md";
  const docPath = path.join(REPO_ROOT, docRel);
  let doc;
  try {
    doc = fs.readFileSync(docPath, "utf8");
  } catch (err) {
    return fail(`cannot read ${docRel}: ${(err && err.message) || err}`);
  }

  // 1. The documented store path is the one the code resolves.
  const layoutPath = S.GRAPH_STORE_LAYOUT.storeFile;
  if (!doc.includes(layoutPath)) problems.push(`${docRel} does not state the store path ${JSON.stringify(layoutPath)}`);

  // 2. The documented schema version is the one the code writes.
  if (!doc.includes(S.GRAPH_STORE_SCHEMA_VERSION)) problems.push(`${docRel} does not state the store schema version ${S.GRAPH_STORE_SCHEMA_VERSION}`);

  // 3. Every read state the code can return is named in the doc — a state a reader has never heard of
  //    is a state they will mistake for success.
  for (const state of S.STORE_READ_STATES) {
    if (!doc.includes(state)) problems.push(`${docRel} never names the read state "${state}"`);
  }

  // 4. The migration mechanism and the registry are documented together (a version bump with no
  //    documented rule is exactly how an existing store gets stranded).
  for (const term of ["STORE_MIGRATIONS", "unsupported-version", "contract-mismatch"]) {
    if (!doc.includes(term)) problems.push(`${docRel} does not document "${term}"`);
  }

  // 5. The doc must not claim a migration has been executed in production while the registry is empty.
  if (S.STORE_MIGRATIONS.length === 0 && /生产上.{0,8}(已|曾经).{0,6}迁移/.test(doc)) {
    problems.push(`${docRel} claims a production migration ran, but STORE_MIGRATIONS is empty`);
  }

  return problems.length === 0
    ? pass(`doc=${docRel} path=${layoutPath} schemaVersion=${S.GRAPH_STORE_SCHEMA_VERSION} readStatesDocumented=${S.STORE_READ_STATES.length} migrationRegistry=${S.STORE_MIGRATIONS.length}`)
    : fail(problems.join("; "));
}

/** DoD — the REAL carriers: the plantuml-js task-history report and a real quay task file. The
 *  readings printed here are the numbers the task's Evidence quotes. */
function armLiveSample(allowMissing) {
  let raw;
  try {
    raw = fs.readFileSync(DEFAULT_PLANTUML_REPORT, "utf8");
  } catch (err) {
    const detail = `cannot read ${DEFAULT_PLANTUML_REPORT}: ${(err && err.message) || err}`;
    return notEvaluated(`${detail} — the real-slice reading cannot be taken on this machine`, !allowMissing);
  }
  let report;
  try {
    report = JSON.parse(raw);
  } catch (err) {
    return fail(`the real report is not JSON: ${(err && err.message) || err}`);
  }

  const root = tmpRoot("live");
  const created = S.createGraphStore({ root, workspaceScope: "workspace:plantuml-js", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") return fail(`createGraphStore → ${created.state}`);
  const store = created.store;

  const reportIngest = S.ingestSource(store, {
    sourceKey: `task-history-report:${PLANTUML_RUN_ID}`,
    sourceFingerprint: S.fingerprintOfText(raw),
    produce: () => S.sliceFromTaskHistoryReport({ report, reportRunId: PLANTUML_RUN_ID, workspaceScope: "workspace:plantuml-js" }),
    coverageScope: "plantuml-js task-history report",
    at: "2026-12-28T00:01:00.000Z",
  });
  if (reportIngest.state !== "applied") return fail(`real report ingest → ${reportIngest.state}: ${reportIngest.reason}`);

  const taskPath = path.join(REPO_ROOT, REAL_QUAY_TASK_REL);
  let taskText;
  try {
    taskText = fs.readFileSync(taskPath, "utf8");
  } catch (err) {
    return fail(`cannot read the real quay task ${REAL_QUAY_TASK_REL}: ${(err && err.message) || err}`);
  }
  const taskIngest = S.ingestSource(store, {
    sourceKey: `task-file:${REAL_QUAY_TASK_REL}`,
    sourceFingerprint: S.fingerprintOfText(taskText),
    produce: () => S.sliceFromTaskFile({ text: taskText, filePath: REAL_QUAY_TASK_REL }),
    coverageScope: "quay task slice",
    at: "2026-12-28T00:01:01.000Z",
  });
  if (taskIngest.state !== "applied") return fail(`real quay task ingest → ${taskIngest.state}: ${taskIngest.reason}`);

  const readings = S.storeReadings(store);
  const snapshot = S.snapshotDocument(store);
  if (snapshot.state !== "ok") return fail(`the real slice does NOT project into a valid document: ${snapshot.reason}`);
  if (readings.nodeCount === 0) return fail("the real slice produced an empty graph");

  // Repeated ingest of the real carriers must be a no-op (the same invariant, on real bytes).
  const again = S.ingestSource(store, {
    sourceKey: `task-history-report:${PLANTUML_RUN_ID}`,
    sourceFingerprint: S.fingerprintOfText(raw),
    produce: () => {
      throw new Error("the store must not re-derive an unchanged source");
    },
    at: "2026-12-28T00:01:02.000Z",
  });
  if (again.state !== "unchanged") return fail(`re-ingesting the unchanged real report → ${again.state} (expected "unchanged" without re-deriving)`);
  const after = S.storeReadings(store);
  if (after.nodeCount !== readings.nodeCount || after.relationCount !== readings.relationCount) {
    return fail(`re-ingesting the same real report changed the counts: ${readings.nodeCount}/${readings.relationCount} → ${after.nodeCount}/${after.relationCount}`);
  }

  return pass(
    `report=${PLANTUML_RUN_ID} themes=${report.themes?.length} taskSemantics=${report.taskSemantics?.length} developments=${report.developments?.length} · readings nodes=${readings.nodeCount} relations=${readings.relationCount} dirty=${readings.dirtyCount} nodeKinds=${JSON.stringify(readings.nodeKinds)} relationKinds=${JSON.stringify(readings.relationKinds)} · quayTask=${REAL_QUAY_TASK_REL} · reingest=${again.state} stable=(nodes ${after.nodeCount}, relations ${after.relationCount})`,
  );
}

// ── ARMS: pec-004 (theme identity) ─────────────────────────────────────────────────────────

const THEME_SURFACE_FUNCTIONS = [
  "canonicalAnchors",
  "taskAnchor",
  "commitAnchor",
  "sectionAnchor",
  "themeIdentityIdFor",
  "provisionalIdentityIdFor",
  "observationsFromStore",
  "observationsFromProjections",
  "createThemeIdentityLedger",
  "readThemeIdentityLedger",
  "writeThemeIdentityLedger",
  "serializeThemeIdentityLedger",
  "validateThemeIdentityLedger",
  "resolveThemeIdentities",
  "replayThemeLineage",
  "themeIdentityReadings",
  "identityOfObservation",
  "themeIdentityFileFor",
];

const THEME_SURFACE_VALUES = [
  "THEME_IDENTITY_SCHEMA_VERSION",
  "THEME_IDENTITY_LAYOUT",
  "THEME_IDENTITY_STATES",
  "THEME_EVENT_KINDS",
  "THEME_ANCHOR_KINDS",
  "THEME_IDENTITY_READ_STATES",
  "THEME_IDENTITY_ERROR_CODES",
  "MAX_THEME_EVENTS",
];

const themeId = (observations, node) => observations.find((observation) => observation.themeNodeId === node)?.anchors ?? [];

/** AC1/parameter — the exported surface exists, the closed sets are complete, and the id is a
 *  function of the ANCHOR SET only: order-insensitive, set-sensitive, de-duplicating, and refusing
 *  to mint an anchored id from an empty set. */
function armThemeSurface() {
  const problems = [];
  for (const name of THEME_SURFACE_FUNCTIONS) if (typeof T[name] !== "function") problems.push(`missing export "${name}"`);
  for (const name of THEME_SURFACE_VALUES) if (!(name in T)) problems.push(`missing export "${name}"`);
  if (problems.length > 0) return fail(problems.join("; "));

  const orderA = T.themeIdentityIdFor(["task:b", "task:a", "commit:c"]);
  const orderB = T.themeIdentityIdFor(["commit:c", "task:a", "task:b"]);
  if (orderA !== orderB) problems.push("themeIdentityIdFor is order-SENSITIVE — an anchor set has no order, so the id would drift on a reshuffle");
  if (T.themeIdentityIdFor(["task:a", "task:a"]) !== T.themeIdentityIdFor(["task:a"])) problems.push("themeIdentityIdFor does not de-duplicate — the same anchor twice yields a different id");
  if (T.themeIdentityIdFor(["task:a"]) === T.themeIdentityIdFor(["task:a", "task:b"])) problems.push("themeIdentityIdFor ignores an added anchor — the id cannot be anchor-derived");
  if (T.themeIdentityIdFor.length !== 1) problems.push(`themeIdentityIdFor takes ${T.themeIdentityIdFor.length} parameters — the id must be a function of the anchor set ALONE (a name parameter would make AC2 unsatisfiable)`);
  let emptyThrew = false;
  try {
    T.themeIdentityIdFor([]);
  } catch (err) {
    emptyThrew = err?.code === "THEME_ANCHOR_INVALID";
  }
  if (!emptyThrew) problems.push("themeIdentityIdFor([]) did not refuse with THEME_ANCHOR_INVALID — an anchorless identity would look anchored");
  let bareThrew = false;
  try {
    T.canonicalAnchors(["bare-task-id"]);
  } catch (err) {
    bareThrew = err?.code === "THEME_ANCHOR_INVALID";
  }
  if (!bareThrew) problems.push("canonicalAnchors accepted a bare task id — a malformed anchor must not become a stable-looking key");

  for (const state of ["anchored", "proposed", "unresolved"]) if (!T.THEME_IDENTITY_STATES.includes(state)) problems.push(`state "${state}" missing from THEME_IDENTITY_STATES`);
  for (const kind of ["created", "renamed", "anchors_extended", "anchors_retired", "merged_into", "split_from", "retired", "unresolved", "resolved"]) {
    if (!T.THEME_EVENT_KINDS.includes(kind)) problems.push(`event kind "${kind}" missing from THEME_EVENT_KINDS`);
  }
  for (const kind of ["task", "commit", "section"]) if (!T.THEME_ANCHOR_KINDS.includes(kind)) problems.push(`anchor kind "${kind}" missing from THEME_ANCHOR_KINDS`);
  if (T.THEME_IDENTITY_READ_STATES.length < 4) problems.push(`THEME_IDENTITY_READ_STATES has ${T.THEME_IDENTITY_READ_STATES.length} states — "absent" must not double as "unreadable"`);
  if (!T.themeIdentityIdFor(["task:a"]).startsWith("theme-id:")) problems.push("an anchored id does not carry the theme-id: prefix");
  if (!T.provisionalIdentityIdFor("k").startsWith("theme-key:")) problems.push("a provisional id does not carry the theme-key: prefix (it would be indistinguishable from an anchored one)");

  return problems.length === 0
    ? pass(
        `exports functions=${THEME_SURFACE_FUNCTIONS.length} values=${THEME_SURFACE_VALUES.length} · idOrderInsensitive=ok idSetSensitive=ok dedupe=ok emptyThrows=ok · states=${T.THEME_IDENTITY_STATES.join("|")} eventKinds=${T.THEME_EVENT_KINDS.length} anchorKinds=${T.THEME_ANCHOR_KINDS.join("|")} readStates=${T.THEME_IDENTITY_READ_STATES.join("|")}`,
      )
    : fail(problems.join("; "));
}

/** AC2 — rerunning the same store changes nothing; rewriting every theme name changes nothing but
 *  the names. The PROPOSED (unanchored) theme is the contrast case: its id DOES move, which is why
 *  it may never claim to be stable. */
function armThemeRerunStability() {
  const problems = [];
  const { observations } = themeObservationsFor();
  const { ledger } = emptyIdentityLedger("theme-stability");
  const run1 = resolveOrThrow(ledger, observations, "2026-12-28T01:00:00.000Z");
  const anchored1 = T.themeIdentityReadings(run1.ledger).identityIds.filter((id) => id.startsWith("theme-id:"));
  if (anchored1.length !== 2) problems.push(`the fixture produced ${anchored1.length} anchored identities (expected 2)`);
  const proposed1 = run1.readings.proposedCount;
  if (proposed1 !== 1) problems.push(`the fixture produced ${proposed1} proposed identities (expected 1: the theme with no anchors)`);

  const run2 = resolveOrThrow(run1.ledger, observations, "2026-12-28T01:01:00.000Z");
  const anchored2 = run2.readings.identityIds.filter((id) => id.startsWith("theme-id:"));
  if (JSON.stringify(anchored2) !== JSON.stringify(anchored1)) problems.push(`a rerun of the same store moved the ids: ${anchored1.join(",")} → ${anchored2.join(",")}`);
  if (run2.events.length !== 0) problems.push(`a rerun of the same store journaled ${run2.events.length} event(s): ${run2.events.map((event) => event.kind).join(",")}`);

  // Rewrite EVERY declared name. The anchored ids must survive; the proposed one must not (there is
  // nothing to anchor it to), and that difference is the documented V1 limit.
  const renamed = themeReportFixture((report) => {
    report.themes.forEach((theme, index) => {
      theme.key = `rewritten-key-${index}`;
      theme.title = `A completely different name ${index}`;
    });
  });
  const { observations: renamedObservations } = themeObservationsFor(renamed, "theme-renamed");
  const run3 = resolveOrThrow(run2.ledger, renamedObservations, "2026-12-28T01:02:00.000Z");
  const anchored3 = run3.readings.identityIds.filter((id) => id.startsWith("theme-id:"));
  if (JSON.stringify(anchored3) !== JSON.stringify(anchored1)) problems.push(`rewriting every theme name moved the anchored ids: ${anchored1.join(",")} → ${anchored3.join(",")}`);
  const renamedEvents = run3.events.filter((event) => event.kind === "renamed");
  if (renamedEvents.length !== 2) problems.push(`a full rename produced ${renamedEvents.length} renamed event(s) (expected 2 — one per anchored theme)`);
  const aliases = Object.values(run3.ledger.identities).reduce((sum, record) => sum + record.aliases.length, 0);
  if (aliases < 2) problems.push(`the rewrite left ${aliases} alias row(s) — the old names must stay readable, not be overwritten`);
  const proposed3 = Object.values(run3.ledger.identities).filter((record) => record.state === "proposed" && !record.retired);
  if (proposed3.length !== 1) problems.push(`after a rename there are ${proposed3.length} live proposed identities (expected exactly 1)`);
  if (proposed3.length === 1 && anchored1.includes(proposed3[0].id)) problems.push("a proposed identity carries an anchored id — the two must not be confusable");

  return problems.length === 0
    ? pass(
        `anchored=${anchored1.join(",")} · rerunEvents=${run2.events.length} renameEvents=${renamedEvents.length} aliases=${aliases} · proposedStableAcrossRename=${proposed3.length === 1 && run1.readings.identityIds.includes(proposed3[0].id)} (false is the documented V1 limit)`,
      )
    : fail(problems.join("; "));
}

/** AC2/AC4 — a merge and a split are the ONLY ways an identity moves, they cite the original
 *  evidence, and the resulting lineage replays out of the journal. */
function armThemeMergeSplit() {
  const problems = [];
  const { observations } = themeObservationsFor();
  const { ledger } = emptyIdentityLedger("theme-merge");
  const run1 = resolveOrThrow(ledger, observations, "2026-12-28T02:00:00.000Z");
  const alphaId = T.identityOfObservation(run1.ledger, observations.find((observation) => observation.themeNodeId === "theme:theme-alpha")).id;
  const betaId = T.identityOfObservation(run1.ledger, observations.find((observation) => observation.themeNodeId === "theme:theme-beta")).id;
  if (!alphaId || !betaId) return fail(`the fixture did not produce both anchored identities (alpha=${alphaId} beta=${betaId})`);

  // MERGE: one theme whose anchors are the union of both.
  const merged = themeReportFixture((report) => {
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
  const { observations: mergedObservations } = themeObservationsFor(merged, "theme-merged");
  const merge = resolveOrThrow(run1.ledger, mergedObservations, "2026-12-28T02:01:00.000Z");
  const mergedEvents = merge.events.filter((event) => event.kind === "merged_into");
  if (mergedEvents.length !== 2) problems.push(`the merge journaled ${mergedEvents.length} merged_into event(s) (expected 2 — one per absorbed identity)`);
  const absorbedFrom = mergedEvents.map((event) => event.from[0]).sort();
  if (JSON.stringify(absorbedFrom) !== JSON.stringify([alphaId, betaId].sort())) {
    problems.push(`the merge's predecessors are ${JSON.stringify(absorbedFrom)} (expected ${JSON.stringify([alphaId, betaId].sort())})`);
  }
  for (const event of mergedEvents) {
    if (!Array.isArray(event.evidenceRefs) || event.evidenceRefs.length === 0) problems.push(`merged_into ${event.from[0]} cites NO evidence — the lineage cannot be audited`);
    if (!(event.from[0] in merge.ledger.identities) || !merge.ledger.identities[event.from[0]].retired) problems.push(`absorbed identity ${event.from[0]} was not retired`);
  }
  const successorId = mergedEvents[0]?.themeId ?? null;
  const mergedReplay = T.replayThemeLineage(merge.ledger);
  if (mergedReplay.state !== "ok") problems.push(`replaying the merged ledger → ${mergedReplay.state}: ${mergedReplay.reason}`);
  if (mergedReplay.edges.filter((edge) => edge.kind === "merged_into").length !== 2) problems.push(`the replayed lineage has ${mergedReplay.edges.length} edge(s) (expected 2 merged_into)`);

  // SPLIT: back to two disjoint pieces of the merged identity.
  const split = themeReportFixture((report) => {
    report.themes = [
      {
        id: "theme-alpha2",
        key: "dup-again",
        title: "Duplication, again",
        taskIds: ["task-alpha", "task-beta"],
        evidenceRefs: [{ taskId: "task-alpha", section: "verification", startLine: 5, endLine: 8, excerptHash: H("4") }],
      },
      {
        id: "theme-beta2",
        key: "structure-again",
        title: "Structure, again",
        taskIds: ["task-gamma"],
        evidenceRefs: [{ taskId: "task-gamma", section: "verification", startLine: 3, endLine: 6, excerptHash: H("5") }],
      },
    ];
    report.developments = report.developments.map((development) => ({
      ...development,
      themeId: development.taskId === "task-gamma" ? "theme-beta2" : "theme-alpha2",
    }));
  });
  const { observations: splitObservations } = themeObservationsFor(split, "theme-split");
  const splitRun = resolveOrThrow(merge.ledger, splitObservations, "2026-12-28T02:02:00.000Z");
  const splitEvents = splitRun.events.filter((event) => event.kind === "split_from");
  if (splitEvents.length !== 2) problems.push(`the split journaled ${splitEvents.length} split_from event(s) (expected 2 — one per piece)`);
  for (const event of splitEvents) {
    if (event.from[0] !== successorId) problems.push(`split child ${event.themeId} points at ${event.from[0]} (expected the merged identity ${successorId})`);
    if (!Array.isArray(event.evidenceRefs) || event.evidenceRefs.length === 0) problems.push(`split_from ${event.themeId} cites NO evidence`);
  }
  if (successorId && !splitRun.ledger.identities[successorId]?.retired) problems.push("the split parent was not retired");
  const splitReplay = T.replayThemeLineage(splitRun.ledger);
  if (splitReplay.state !== "ok") problems.push(`replaying the split ledger → ${splitReplay.state}: ${splitReplay.reason}`);
  if (splitReplay.edges.filter((edge) => edge.kind === "split_from").length !== 2) problems.push(`the replayed lineage has ${splitReplay.edges.filter((edge) => edge.kind === "split_from").length} split edge(s) (expected 2)`);

  return problems.length === 0
    ? pass(
        `merge: ${mergedEvents.length} merged_into (evidenceRefs>0) → successor ${successorId} · split: ${splitEvents.length} split_from → ${splitEvents
          .map((event) => event.themeId)
          .join(",")} · replay merged=${mergedReplay.state} split=${splitReplay.state} edges=${splitReplay.edges.length}`,
      )
    : fail(problems.join("; "));
}

/** AC3 — an anchor set that only PARTIALLY overlaps a previous identity is `unresolved`, carries
 *  its candidates + the overlapping anchors, and gets NO id. A rerun does not quietly allocate one,
 *  and only an EXPLICIT decision can take it out of limbo. */
function armThemeUnresolved() {
  const problems = [];
  const { observations } = themeObservationsFor();
  const { ledger } = emptyIdentityLedger("theme-unresolved");
  const run1 = resolveOrThrow(ledger, observations, "2026-12-28T03:00:00.000Z");
  const alphaId = T.identityOfObservation(run1.ledger, observations.find((observation) => observation.themeNodeId === "theme:theme-alpha")).id;

  // Partial overlap: task-alpha is shared, task-zeta is new, task-beta is gone. Neither set contains
  // the other, so it is neither a rename, an extension, a shrink, a merge nor a split.
  const partial = themeReportFixture((report) => {
    report.themes = [
      {
        id: "theme-partial",
        key: "partially-remembered",
        title: "Partially remembered",
        taskIds: ["task-alpha", "task-zeta"],
        evidenceRefs: [{ taskId: "task-alpha", section: "verification", startLine: 5, endLine: 8, excerptHash: H("4") }],
      },
    ];
    report.developments = report.developments.filter((development) => development.taskId === "task-alpha").map((development) => ({ ...development, themeId: "theme-partial" }));
  });
  const { observations: partialObservations } = themeObservationsFor(partial, "theme-partial");
  const run2 = resolveOrThrow(run1.ledger, partialObservations, "2026-12-28T03:01:00.000Z");

  if (run2.unresolved.length !== 1) problems.push(`a partial overlap produced ${run2.unresolved.length} unresolved observation(s) (expected 1)`);
  const entry = run2.unresolved[0];
  if (entry) {
    if (!entry.reason || entry.reason.trim() === "") problems.push("the unresolved observation carries no reason");
    if (entry.candidates.length === 0) problems.push("the unresolved observation names NO candidate identity");
    if (!entry.candidates.some((candidate) => candidate.id === alphaId)) problems.push(`the candidate list does not include the overlapping identity ${alphaId}`);
    if (entry.candidates.some((candidate) => candidate.anchors.length === 0)) problems.push("a candidate carries no anchors — the reader cannot tell WHY it was a candidate");
    if (entry.overlappingAnchors.length === 0) problems.push("the unresolved observation does not name the overlapping anchors");
    if (!entry.overlappingAnchors.includes("task:task-alpha")) problems.push(`the overlapping anchors are ${JSON.stringify(entry.overlappingAnchors)} (expected to include task:task-alpha)`);
  }
  // The decisive claim: NO id was allocated for the ambiguous anchors.
  const allocated = Object.values(run2.ledger.identities).some((record) => record.anchors.includes("task:task-zeta") && !record.retired);
  if (allocated) problems.push("an id was SILENTLY allocated for the ambiguous anchor set — that is the 'looks the same' new subject AC3 forbids");
  const answer = T.identityOfObservation(run2.ledger, partialObservations[0]);
  if (answer.state !== "unresolved" || answer.id !== null) problems.push(`identityOfObservation answered state=${answer.state} id=${answer.id} (expected unresolved with a null id)`);

  // A rerun of the SAME ambiguity allocates nothing and does not spam the journal.
  const run3 = resolveOrThrow(run2.ledger, partialObservations, "2026-12-28T03:02:00.000Z");
  if (run3.unresolved.length !== 1) problems.push(`the rerun reported ${run3.unresolved.length} unresolved observation(s) (expected 1)`);
  if (run3.events.filter((event) => event.kind === "unresolved").length !== 0) problems.push("the rerun journaled the SAME unresolved observation again");
  if (Object.values(run3.ledger.identities).some((record) => !record.retired && record.anchors.includes("task:task-zeta"))) problems.push("the rerun allocated an id for the ambiguous anchors");

  // Only an explicit decision takes it out of limbo.
  const resolved = resolveOrThrow(run3.ledger, partialObservations, "2026-12-28T03:03:00.000Z", [
    { anchors: partialObservations[0].anchors, action: "create" },
  ]);
  if (resolved.unresolved.length !== 0) problems.push(`an explicit create decision left ${resolved.unresolved.length} unresolved observation(s)`);
  const decided = T.identityOfObservation(resolved.ledger, partialObservations[0]);
  if (decided.state !== "anchored" || !decided.id) problems.push(`after the decision identityOfObservation answered state=${decided.state} id=${decided.id}`);
  const replay = T.replayThemeLineage(resolved.ledger);
  if (replay.state !== "ok") problems.push(`replaying the decided ledger → ${replay.state}: ${replay.reason}`);

  return problems.length === 0
    ? pass(
        `partialOverlap→unresolved=1 candidates=${entry?.candidates.length} overlapping=${JSON.stringify(entry?.overlappingAnchors)} allocatedId=none rerunEvents=${run3.events.length} · decision→${decided.state} ${decided.id} replay=${replay.state}`,
      )
    : fail(problems.join("; "));
}

/** Plan 4 — a theme with no evidence may only be `proposed`: it must never borrow the authority of
 *  an anchored identity, and gaining anchors later must not silently promote the provisional id. */
function armThemeProposed() {
  const problems = [];
  const { observations } = themeObservationsFor();
  const noAnchor = observations.find((observation) => observation.themeNodeId === "theme:theme-noanchor");
  if (!noAnchor) return fail("the fixture did not project the anchorless theme");
  if (noAnchor.anchors.length !== 0) problems.push(`the anchorless theme carries ${noAnchor.anchors.length} anchor(s): ${noAnchor.anchors.join(",")}`);
  if (noAnchor.unknown.length === 0) problems.push("the projection did not record the missing anchors as an unknown");

  const { ledger } = emptyIdentityLedger("theme-proposed");
  const run1 = resolveOrThrow(ledger, observations, "2026-12-28T04:00:00.000Z");
  const answer = T.identityOfObservation(run1.ledger, noAnchor);
  if (answer.state !== "proposed") problems.push(`the anchorless theme resolved to state=${answer.state} (expected "proposed")`);
  if (!answer.id || !answer.id.startsWith("theme-key:")) problems.push(`the anchorless theme got id ${JSON.stringify(answer.id)} (expected a theme-key: provisional id)`);

  const anchoredWithNoAnchors = Object.values(run1.ledger.identities).filter((record) => record.state === "anchored" && record.anchors.length === 0);
  if (anchoredWithNoAnchors.length > 0) problems.push(`${anchoredWithNoAnchors.length} ANCHORED identities carry no anchors — a proposal claimed mechanical authority`);
  const anchoredWithoutEvidence = Object.values(run1.ledger.identities).filter((record) => record.state === "anchored" && record.evidenceRefs.length === 0);
  if (anchoredWithoutEvidence.length > 0) problems.push(`${anchoredWithoutEvidence.length} anchored identit(ies) cite no evidence: ${anchoredWithoutEvidence.map((record) => record.id).join(",")}`);

  // Gaining an anchor later: the theme becomes anchored under a NEW (anchor-derived) id. The
  // provisional id must NOT be promoted to anchored — that is the "冒充 mechanical" failure.
  const anchoredReport = themeReportFixture((report) => {
    const theme = report.themes.find((entry) => entry.id === "theme-noanchor");
    theme.taskIds = ["task-gamma"];
    theme.evidenceRefs = [{ taskId: "task-gamma", section: "verification", startLine: 3, endLine: 6, excerptHash: H("5") }];
    // No new development: `themes[].taskIds` already yields the `belongs_to` edge, and pushing a
    // development for task-gamma would duplicate an existing relation id (the store refuses that).
  });
  const { observations: anchoredObservations } = themeObservationsFor(anchoredReport, "theme-proposed-anchored");
  const run2 = resolveOrThrow(run1.ledger, anchoredObservations, "2026-12-28T04:01:00.000Z");
  const provisionalRecord = answer.id ? run2.ledger.identities[answer.id] : null;
  if (provisionalRecord && provisionalRecord.state === "anchored") problems.push(`the provisional id ${answer.id} was promoted to "anchored" once anchors appeared — a proposed identity must never be re-labelled`);
  const promoted = T.identityOfObservation(run2.ledger, anchoredObservations.find((observation) => observation.themeNodeId === "theme:theme-noanchor"));
  if (promoted.state !== "anchored" || !promoted.id?.startsWith("theme-id:")) problems.push(`the now-anchored theme answered state=${promoted.state} id=${promoted.id} (expected an anchored theme-id:)`);

  return problems.length === 0
    ? pass(
        `anchorless→state=proposed id=${answer.id} unknownRecorded=ok anchoredWithoutEvidence=0 · afterGainingAnchors→${promoted.state} ${promoted.id} provisionalPromoted=${Boolean(provisionalRecord && provisionalRecord.state === "anchored")}`,
      )
    : fail(problems.join("; "));
}

/** AC4 — the lineage replays out of the PERSISTED ledger, and a journal that does not describe the
 *  ledger (doctored, truncated, dangling) is REFUSED rather than replayed into a confident lie. */
function armThemeReplayFromStore() {
  const problems = [];
  const { root } = emptyIdentityLedger("theme-replay");
  const { observations } = themeObservationsFor();
  const created = T.createThemeIdentityLedger({ root, workspaceScope: "workspace:theme-fixture", at: "2026-12-28T05:00:00.000Z", overwrite: true });
  if (created.state !== "created") return fail(`createThemeIdentityLedger → ${created.state}`);
  const run1 = resolveOrThrow(created.ledger, observations, "2026-12-28T05:01:00.000Z");
  T.writeThemeIdentityLedger(root, run1.ledger, "2026-12-28T05:02:00.000Z");
  const readBack = T.readThemeIdentityLedger(root);
  if (readBack.state !== "ok") return fail(`readThemeIdentityLedger → ${readBack.state}: ${readBack.reason}`);
  const replay = T.replayThemeLineage(readBack.ledger);
  if (replay.state !== "ok") problems.push(`replaying the ledger read from DISK → ${replay.state}: ${replay.reason}`);
  const ids = Object.keys(readBack.ledger.identities).sort();
  if (JSON.stringify(Object.keys(replay.identities ?? {}).sort()) !== JSON.stringify(ids)) problems.push("the replay rebuilt a different identity set than the ledger holds");

  // (a) a DOCTORED journal (a `created` event whose anchors were changed) must be refused.
  const doctored = JSON.parse(JSON.stringify(readBack.ledger));
  const createdEvent = doctored.events.find((event) => event.kind === "created");
  createdEvent.anchors = ["task:someone-else"];
  const doctoredReplay = T.replayThemeLineage(doctored);
  if (doctoredReplay.state !== "not-evaluated") problems.push(`a doctored journal replayed as ${doctoredReplay.state} (expected not-evaluated)`);

  // (b) a TRUNCATED journal must be refused: the surviving suffix is not the history.
  const truncated = JSON.parse(JSON.stringify(readBack.ledger));
  truncated.eventsTruncated = true;
  const truncatedReplay = T.replayThemeLineage(truncated);
  if (truncatedReplay.state !== "not-evaluated") problems.push(`a truncated journal replayed as ${truncatedReplay.state} (expected not-evaluated)`);

  // (c) an identity with no creating event must be refused.
  const orphaned = JSON.parse(JSON.stringify(readBack.ledger));
  orphaned.events = orphaned.events.filter((event) => event.kind !== "created");
  const orphanReplay = T.replayThemeLineage(orphaned);
  if (orphanReplay.state !== "not-evaluated") problems.push(`a journal with no creating events replayed as ${orphanReplay.state} (expected not-evaluated)`);

  // (d) the read states are DISTINCT: absent / unsupported-version / unreadable are three answers.
  const absentRoot = tmpRoot("theme-absent");
  if (T.readThemeIdentityLedger(absentRoot).state !== "absent") problems.push("a root with no ledger is not `absent`");
  const versionRoot = tmpRoot("theme-version");
  T.createThemeIdentityLedger({ root: versionRoot, workspaceScope: "w", at: "2026-12-28T05:03:00.000Z" });
  const versionFile = JSON.parse(fs.readFileSync(T.themeIdentityFileFor(versionRoot), "utf8"));
  versionFile.schemaVersion = "quay-pec-theme-identity/v99";
  fs.writeFileSync(T.themeIdentityFileFor(versionRoot), JSON.stringify(versionFile, null, 2), "utf8");
  if (T.readThemeIdentityLedger(versionRoot).state !== "unsupported-version") problems.push("an unknown ledger version is not `unsupported-version`");
  const brokenRoot = tmpRoot("theme-broken");
  T.createThemeIdentityLedger({ root: brokenRoot, workspaceScope: "w", at: "2026-12-28T05:04:00.000Z" });
  fs.writeFileSync(T.themeIdentityFileFor(brokenRoot), "{not json", "utf8");
  if (T.readThemeIdentityLedger(brokenRoot).state !== "unreadable") problems.push("a corrupt ledger is not `unreadable`");

  return problems.length === 0
    ? pass(
        `readBack=${readBack.state} identities=${ids.length} replay=${replay.state} edges=${replay.edges.length} · doctored=${doctoredReplay.state} truncated=${truncatedReplay.state} orphaned=${orphanReplay.state} · readStates=absent|unsupported-version|unreadable distinct`,
      )
    : fail(problems.join("; "));
}

/** The arms above must be able to go RED. Four mutations, each aimed at one of their load-bearing
 *  comparisons, must flip the corresponding judgement. */
function armThemeSelfBite() {
  const problems = [];
  let bites = 0;

  // 1. The id must distinguish a one-anchor change (otherwise rename/merge detection is decoration).
  const base = T.themeIdentityIdFor(["task:a", "task:b"]);
  const changed = T.themeIdentityIdFor(["task:a", "task:b", "task:c"]);
  if (base === changed) problems.push("adding an anchor did not change the id — the merge/extend arms could not tell them apart");
  else bites += 1;

  // 2. A name-derived id must be TELLABLE APART from an anchor-derived one — this is the control for
  //    AC2: if they coincided, "the id survived the rename" would be a coincidence, not a property.
  const { observations } = themeObservationsFor();
  const alpha = observations.find((observation) => observation.themeNodeId === "theme:theme-alpha");
  const anchoredId = T.themeIdentityIdFor(alpha.anchors);
  const nameDerivedId = "theme-id:" + alpha.title.replace(/\W+/g, "").slice(0, 16);
  if (anchoredId === nameDerivedId) problems.push("a name-derived id equals the anchor-derived one — the rename arm cannot distinguish the two designs");
  else bites += 1;

  // 3. A doctored journal must be refused (replay must not be an echo).
  const { ledger } = emptyIdentityLedger("theme-bite");
  const run = resolveOrThrow(ledger, observations, "2026-12-28T06:00:00.000Z");
  const doctored = JSON.parse(JSON.stringify(run.ledger));
  doctored.events[0].anchors = ["task:impostor"];
  if (T.replayThemeLineage(doctored).state === "not-evaluated") bites += 1;
  else problems.push("a doctored journal was replayed as if it were the history");

  // 4. The opposite direction: an UNdoctored ledger must replay, or the refusal above would be
  //    constant-true and carry no information.
  if (T.replayThemeLineage(run.ledger).state === "ok") bites += 1;
  else problems.push("an untouched ledger failed to replay — the refusal check above cannot be falsified");

  return problems.length === 0 && bites === 4
    ? pass(`mutations=4 all bit (anchorSetSensitivity, nameVsAnchorId, doctoredJournalRefused, honestLedgerReplays)`)
    : fail(`${problems.join("; ")} (bites=${bites}/4)`);
}

/** DoD 3 — the documentation states what V1 actually promises, and every name it states is the one
 *  the code uses. A doc that promises more stability than the code delivers is drift. */
function armThemeDocAlignment() {
  const problems = [];
  const docRel = "docs/references/pec-theme-identity.md";
  let doc;
  try {
    doc = fs.readFileSync(path.join(REPO_ROOT, docRel), "utf8");
  } catch (err) {
    return fail(`cannot read ${docRel}: ${(err && err.message) || err}`);
  }
  const required = [
    T.THEME_IDENTITY_LAYOUT.ledgerFile,
    T.THEME_IDENTITY_SCHEMA_VERSION,
    ...T.THEME_IDENTITY_STATES,
    ...T.THEME_EVENT_KINDS,
    ...T.THEME_ANCHOR_KINDS,
    "theme-id:",
    "theme-key:",
    "不承诺跨报告的全量稳定",
    "已锚定",
  ];
  for (const token of required) if (!doc.includes(token)) problems.push(`${docRel} does not state ${JSON.stringify(token)}`);
  // The V1 limit must be stated as a LIMIT, not as a promise: a doc claiming a provisional id
  // survives a rename would contradict the module (and the rename arm).
  if (/proposed[^\n]{0,40}(保持稳定|保持不变|不会漂移)/.test(doc)) problems.push(`${docRel} claims a proposed identity is stable — the code + the rerun arm say it is not`);
  if (T.THEME_IDENTITY_SCHEMA_VERSION !== doc.match(/`quay-pec-theme-identity\/v\d+`/)?.[0]?.replace(/`/g, "")) {
    const documented = doc.match(/`quay-pec-theme-identity\/v\d+`/)?.[0];
    if (documented) problems.push(`${docRel} documents ${documented} but the code writes ${T.THEME_IDENTITY_SCHEMA_VERSION}`);
  }
  return problems.length === 0
    ? pass(
        `doc=${docRel} ledger=${T.THEME_IDENTITY_LAYOUT.ledgerFile} schemaVersion=${T.THEME_IDENTITY_SCHEMA_VERSION} states=${T.THEME_IDENTITY_STATES.length} eventKinds=${T.THEME_EVENT_KINDS.length} anchorKinds=${T.THEME_ANCHOR_KINDS.length} v1LimitStated=ok`,
      )
    : fail(problems.join("; "));
}

/** DoD 2 — a REAL project slice: the plantuml-js report's two themes must come out with stable ids,
 *  and rewriting both names must leave them alone. These are the numbers the task's Evidence quotes. */
function armThemeLiveSample(allowMissing) {
  let raw;
  try {
    raw = fs.readFileSync(DEFAULT_PLANTUML_REPORT, "utf8");
  } catch (err) {
    return notEvaluated(`cannot read ${DEFAULT_PLANTUML_REPORT}: ${(err && err.message) || err} — the real theme reading cannot be taken on this machine`, !allowMissing);
  }
  let report;
  try {
    report = JSON.parse(raw);
  } catch (err) {
    return fail(`the real report is not JSON: ${(err && err.message) || err}`);
  }
  const { observations } = themeObservationsFor(report, "theme-live");
  if (observations.length === 0) return fail("the real report produced no theme observations");
  const { ledger } = emptyIdentityLedger("theme-live-ledger");
  const run = resolveOrThrow(ledger, observations, "2026-12-28T07:00:00.000Z");
  const anchored = Object.values(run.ledger.identities).filter((record) => record.state === "anchored");
  if (anchored.length !== observations.length) {
    return fail(`${observations.length} real theme(s) produced ${anchored.length} anchored identit(ies) (unresolved=${run.unresolved.length})`);
  }
  const before = run.readings.identityIds;

  const renamed = JSON.parse(JSON.stringify(report));
  renamed.themes = renamed.themes.map((theme, index) => ({ ...theme, key: `${theme.key}-rewritten-${index}`, title: `Rewritten name ${index}` }));
  const { observations: renamedObservations } = themeObservationsFor(renamed, "theme-live-renamed");
  const after = resolveOrThrow(run.ledger, renamedObservations, "2026-12-28T07:01:00.000Z");
  if (JSON.stringify(after.readings.identityIds) !== JSON.stringify(before)) {
    return fail(`rewriting the real report's theme names moved the ids: ${before.join(",")} → ${after.readings.identityIds.join(",")}`);
  }
  const replay = T.replayThemeLineage(after.ledger);
  if (replay.state !== "ok") return fail(`replaying the real-slice ledger → ${replay.state}: ${replay.reason}`);

  return pass(
    `report=${PLANTUML_RUN_ID} themes=${observations.length} ids=${before.join(",")} · anchors=${observations
      .map((observation) => observation.anchors.length)
      .join(",")} · evidenceRefs=${Object.values(after.ledger.identities)
      .filter((record) => !record.retired)
      .map((record) => record.evidenceRefs.length)
      .join(",")} · renameEvents=${after.events.filter((event) => event.kind === "renamed").length} idsStableAcrossRename=ok replay=${replay.state}`,
  );
}

// ── ARMS: pec-005 (history query: snapshots, as-of, ranges, unknown) ─────────────────────────
//
// Each arm names the AC clause it mechanizes:
//   surface              AC1/AC3  the exported query surface and its closed vocabularies
//   as-of-replay         AC2     the same store + the same instant give the same set, twice, and a
//                                cutoff actually cuts (a store later appended by B still answers A)
//   unknown-not-fabricated AC2/Plan 4  an untimed row is in `unknown` with a reason, never on a date;
//                                and nothing in the module reads a clock
//   range-theme-kind     AC3     the three filters compose (AND), and every result carries coverage,
//                                excluded and per-precision counts
//   precision-boundary   AC3     a day-wide claim that straddles the window is `undecided`, neither in
//                                nor out — the alternative is inventing millisecond precision
//   new-events           AC2/Plan 5  an event appended later does not change an earlier snapshot
//   reference-not-copy   AC4     snapshots carry ids and journal metadata, never a node body; a pruned
//                                row is named, not resurrected
//   no-external-backend  AC4     semantic siblings + kernel only: no graph database, no network
//   self-bite            —       four control readings that must DIFFER from the correct ones
//   doc-alignment        DoD 3   the documented three clocks / precision / unknown vocabulary is the
//                                code's own vocabulary
//   live-sample          DoD 2   a real plantuml-js report + a real quay task file, with readings

/** A store seeded by the REAL ingest path, with the two standard fixture ingests. Exported so
 *  `plugin/test/pec-history-query.test.mjs` and the arms below judge the same data. */
export function historyFixtureStore(label = "history") {
  const { root, store } = seededStore(label);
  return { root, store };
}

/** A store with only the fixture REPORT ingested, at a caller-chosen instant (the two-step cases
 *  need the observation times under the caller's control). */
export function reportOnlyStore(report, label, at = "2026-12-28T00:00:01.000Z") {
  const root = tmpRoot(label);
  const created = S.createGraphStore({ root, workspaceScope: `workspace:${label}`, at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") throw new Error(`createGraphStore → ${created.state}`);
  const outcome = S.ingestSlice(created.store, {
    sourceKey: `task-history-report:${label}`,
    sourceFingerprint: S.fingerprintOfText(JSON.stringify(report)),
    slice: S.sliceFromTaskHistoryReport({ report, reportRunId: label }),
    at,
  });
  if (outcome.state !== "applied") throw new Error(`report ingest → ${outcome.state}: ${outcome.reason}`);
  return { root, store: created.store };
}

/** Ingest the fixture TASK file into an existing store at a chosen instant. */
export function ingestFixtureTaskInto(store, at = "2026-12-28T00:00:02.000Z") {
  const outcome = S.ingestSlice(store, {
    sourceKey: TASK_FIXTURE_KEY,
    sourceFingerprint: S.fingerprintOfText(TASK_FIXTURE_TEXT),
    slice: S.sliceFromTaskFile({ text: TASK_FIXTURE_TEXT, filePath: "tasks/fixture-task.md" }),
    at,
  });
  if (outcome.state !== "applied") throw new Error(`task ingest → ${outcome.state}: ${outcome.reason}`);
  return outcome;
}

const historyIds = (result) => ({
  nodes: result.rows.nodes.map((row) => row.id).sort(),
  relations: result.rows.relations.map((row) => row.id).sort(),
  unknown: result.unknown.items.map((item) => `${item.kind}:${item.id}:${item.aspect}`).sort(),
  excluded: result.excluded.map((row) => `${row.kind}:${row.id}:${row.rowState}`).sort(),
});

function armHistorySurface() {
  const problems = [];
  const functions = [
    "observedTimeline",
    "graphVersionOf",
    "buildSnapshotIndex",
    "snapshotAt",
    "visibleIdsAt",
    "queryHistory",
    "queryHistoryFromRoot",
    "describeHistoryResult",
    "describeHistoryQuery",
    "instantOfLiteral",
    "eventIntervalOf",
    "boundInstant",
    "themeScope",
    "isMillisecondIso",
  ];
  for (const name of functions) if (typeof HQ[name] !== "function") problems.push(`missing export "${name}"`);
  const values = [
    "HISTORY_QUERY_SCHEMA_VERSION",
    "HISTORY_CLOCKS",
    "HISTORY_ROW_STATES",
    "HISTORY_RESULT_STATES",
    "HISTORY_REFUSAL_CODES",
    "PRECISION_INTERVAL_MS",
    "HISTORY_BODY_BASIS",
    "MAX_HISTORY_ROWS",
  ];
  for (const name of values) if (!(name in HQ)) problems.push(`missing export "${name}"`);
  if (problems.length > 0) return fail(problems.join("; "));

  if (JSON.stringify(HQ.HISTORY_CLOCKS) !== JSON.stringify(["event", "observed"])) problems.push(`HISTORY_CLOCKS must be event|observed, got ${JSON.stringify(HQ.HISTORY_CLOCKS)}`);
  // A boolean could not express "we could not decide"; six-plus distinct absence words can.
  if (HQ.HISTORY_ROW_STATES.length < 8) problems.push(`HISTORY_ROW_STATES has ${HQ.HISTORY_ROW_STATES.length} states — absence is at least six different facts`);
  for (const state of ["out-of-range", "undecided-precision", "unknown-time", "unobserved", "body-not-retained", "filtered-by-theme", "filtered-by-kind"]) {
    if (!HQ.HISTORY_ROW_STATES.includes(state)) problems.push(`row state "${state}" missing from HISTORY_ROW_STATES`);
  }
  for (const state of ["ok", "refused", "not-evaluated"]) {
    if (!HQ.HISTORY_RESULT_STATES.includes(state)) problems.push(`result state "${state}" missing`);
  }
  // "unknown" precision must have NO width: an interval would be a fabricated date.
  if (HQ.PRECISION_INTERVAL_MS.unknown !== null) problems.push("PRECISION_INTERVAL_MS.unknown is not null — an unknown instant must have no width");
  for (const precision of G.DATE_PRECISIONS.filter((entry) => entry !== "unknown")) {
    if (!(precision in HQ.PRECISION_INTERVAL_MS)) problems.push(`PRECISION_INTERVAL_MS has no width for "${precision}"`);
  }
  const vocabulary = HQ.describeHistoryQuery();
  for (const field of ["asOf", "from", "to", "clock", "themeId", "relationKind", "nodeKind", "includeUnknown"]) {
    if (!vocabulary.queryFields.includes(field)) problems.push(`describeHistoryQuery().queryFields omits "${field}"`);
  }
  if (vocabulary.bodyBasis !== "current-store") problems.push(`bodyBasis must be "current-store" (the set is as-of, the body is current), got ${JSON.stringify(vocabulary.bodyBasis)}`);
  return problems.length === 0
    ? pass(
        `exports functions=${functions.length} values=${values.length} · clocks=${HQ.HISTORY_CLOCKS.join("|")} rowStates=${HQ.HISTORY_ROW_STATES.length} refusalCodes=${HQ.HISTORY_REFUSAL_CODES.length} · bodyBasis=${HQ.HISTORY_BODY_BASIS} maxRows=${HQ.MAX_HISTORY_ROWS}`,
      )
    : fail(problems.join("; "));
}

/** AC2 — replayability: the same store and the same instant produce the same set, and a cutoff that
 *  is EARLIER than a later ingest still answers only what was observed by then. */
function armHistoryAsOfReplay() {
  const problems = [];
  const { store } = historyFixtureStore("history-as-of");
  const cutoff = "2026-12-28T00:00:01.500Z"; // after the report ingest, before the task-file ingest
  const first = HQ.queryHistory(store, { asOf: cutoff });
  const second = HQ.queryHistory(JSON.parse(JSON.stringify(store)), { asOf: cutoff });
  if (first.state !== "ok" || second.state !== "ok") return fail(`query state ${first.state}/${second.state}: ${first.reason ?? second.reason}`);
  if (JSON.stringify(first) !== JSON.stringify(second)) problems.push("two runs of the same as-of query on the same store produced different results — the query is not replayable");
  if (first.snapshot === null || first.snapshot.entryCount !== 1) {
    problems.push(`asOf ${cutoff} does not select exactly the first ingest entry (entryCount=${first.snapshot?.entryCount})`);
  }
  const latest = HQ.queryHistory(store, { includeUnknown: true });
  const lateIds = latest.rows.nodes.map((row) => row.id).filter((id) => !first.rows.nodes.some((early) => early.id === id));
  if (lateIds.length === 0) problems.push("the later task-file ingest added no row — the cutoff comparison is vacuous");
  const leaked = first.rows.nodes.filter((row) => typeof row.observedAt === "string" && row.observedAt > cutoff);
  if (leaked.length > 0) problems.push(`${leaked.length} row(s) observed AFTER the cutoff appear in the as-of result: ${leaked.map((row) => row.id).join(",")}`);
  if (!first.excluded.some((row) => row.rowState === "unobserved")) {
    problems.push("no row was excluded as `unobserved` — a cutoff before an ingest must name what it could not see, not silently omit it");
  }
  // The cutoff is read from the STORE, never from the clock: an unchanged store answers identically
  // across processes and across wall-clock time (the second run above is a clone, not a re-read).
  if (first.snapshot.at !== cutoff) problems.push(`the result reports asOf ${first.snapshot.at}, not the requested ${cutoff}`);
  return problems.length === 0
    ? pass(
        `replayIdentical=ok cutoff=${cutoff} entries=${first.snapshot.entryCount} nodes=${first.readings.nodeCount} unobserved=${first.readings.unobservedCount} laterOnly=${lateIds.length} excludedUnobserved=${first.excluded.filter((row) => row.rowState === "unobserved").length}`,
      )
    : fail(problems.join("; "));
}

/** AC2/Plan 4 — an untimed row is a LEDGER entry with a reason, never a dated row; and the module
 *  cannot fabricate one because it reads no clock at all (position-based source scan). */
function armHistoryUnknownNotFabricated() {
  const problems = [];
  const { store } = historyFixtureStore("history-unknown");
  const untimed = Object.values(store.nodes).filter((node) => node.temporal.datePrecision === "unknown").map((node) => node.id);
  const untimedRelations = Object.values(store.relations).filter((relation) => relation.datePrecision === "unknown").map((relation) => relation.id);
  if (untimed.length === 0) return fail("the fixture carries no untimed node — the arm would assert nothing");

  const strict = HQ.queryHistory(store, {});
  for (const id of untimed) {
    if (strict.rows.nodes.some((row) => row.id === id)) problems.push(`untimed node ${id} appears in rows (includeUnknown defaults to false)`);
    const item = strict.unknown.items.find((entry) => entry.kind === "node" && entry.id === id);
    if (!item) problems.push(`untimed node ${id} is missing from the unknown ledger`);
    else if (item.aspect !== "event-time" || typeof item.reason !== "string" || item.reason.trim() === "") {
      problems.push(`unknown item for ${id} lacks an aspect/reason (${JSON.stringify(item)})`);
    }
  }
  for (const id of untimedRelations) {
    if (!strict.unknown.items.some((entry) => entry.kind === "relation" && entry.id === id)) problems.push(`untimed relation ${id} is missing from the unknown ledger`);
  }
  if (strict.unknown.state !== "recorded") problems.push(`unknown.state is ${strict.unknown.state} while ${untimed.length} node(s) are untimed`);
  if (strict.readings.unknownCount !== strict.unknown.items.length) problems.push("unknownCount disagrees with the ledger length");
  if (strict.coverage.state !== "partial") problems.push(`coverage.state is ${strict.coverage.state} for a store with untimed rows — a partial answer must say so`);

  // The opt-in must ADD rows, not change the ledger: the count of untimed rows is a fact either way.
  const loose = HQ.queryHistory(store, { includeUnknown: true });
  for (const id of untimed) {
    if (!loose.rows.nodes.some((row) => row.id === id)) problems.push(`includeUnknown:true did not list untimed node ${id}`);
  }
  if (loose.unknown.items.length !== strict.unknown.items.length) problems.push("includeUnknown changed the unknown LEDGER — the flag must only decide whether untimed rows are listed");

  // No fabricated instant: every returned row's eventAt is the node's own literal, byte for byte.
  for (const row of strict.rows.nodes) {
    const node = store.nodes[row.id];
    if (node === undefined) continue;
    if (row.eventAt !== node.temporal.at) problems.push(`row ${row.id} reports eventAt ${JSON.stringify(row.eventAt)} but the node carries ${JSON.stringify(node.temporal.at)}`);
    if (row.datePrecision !== node.temporal.datePrecision) problems.push(`row ${row.id} reports precision ${row.datePrecision}, the node carries ${node.temporal.datePrecision}`);
  }

  // Position-based source scan: a clock read is the only way to fabricate "now".
  const code = stripComments(fs.readFileSync(path.join(REPO_ROOT, HISTORY_REL), "utf8"));
  for (const pattern of [/\bDate\.now\b/, /\bnew Date\(\s*\)/, /\bDate\.UTC\(/, /\.mtime\b/, /\bbirthtime\b/, /\bhrtime\b/]) {
    const hit = pattern.exec(code);
    if (hit) problems.push(`history-query.ts reads the wall clock / filesystem time (${hit[0]}) — an untimed row must stay untimed`);
  }
  return problems.length === 0
    ? pass(
        `untimedNodes=${untimed.length} untimedRelations=${untimedRelations.length} ledger=${strict.unknown.items.length} strictRows=${strict.readings.nodeCount}+${strict.readings.relationCount} looseRows=${loose.readings.nodeCount}+${loose.readings.relationCount} coverage=${strict.coverage.state} clockReads=0`,
      )
    : fail(problems.join("; "));
}

/** AC3 — the window, the theme and the relation kind COMPOSE (each narrows the previous answer), and
 *  every answer carries `coverage`, `excluded` and per-precision counts that add up. */
function armHistoryRangeThemeKind() {
  const problems = [];
  const { store } = historyFixtureStore("history-compose");
  // 10:30–12:00 UTC: the fixture's task-one (10:00) is outside it and task-two (11:00) inside, so the
  // window genuinely narrows — a window that excludes nothing would let composition pass vacuously.
  const window = { from: "2026-12-27T10:30:00.000Z", to: "2026-12-27T12:00:00.000Z" };
  const base = HQ.queryHistory(store, {});
  const ranged = HQ.queryHistory(store, window);
  const themed = HQ.queryHistory(store, { themeId: "theme-aaaaaaaaaaaa" });
  const kinded = HQ.queryHistory(store, { relationKind: "belongs_to" });
  const combined = HQ.queryHistory(store, { ...window, themeId: "theme-aaaaaaaaaaaa", relationKind: "belongs_to" });

  for (const [name, result] of Object.entries({ base, ranged, themed, kinded, combined })) {
    if (result.state !== "ok") {
      problems.push(`${name} query → ${result.state}: ${result.reason}`);
      continue;
    }
    if (!result.coverage || typeof result.coverage.state !== "string") problems.push(`${name} carries no coverage.state`);
    if (!Array.isArray(result.excluded)) problems.push(`${name} carries no excluded[]`);
    if (!result.datePrecision || !result.datePrecision.nodes || !result.datePrecision.relations) problems.push(`${name} carries no datePrecision counts`);
    // Counts must account for every listed row — a precision histogram that does not add up is a
    // histogram of something else.
    const nodeSum = Object.values(result.datePrecision.nodes).reduce((sum, value) => sum + value, 0);
    const relationSum = Object.values(result.datePrecision.relations).reduce((sum, value) => sum + value, 0);
    if (nodeSum !== result.rows.nodes.length) problems.push(`${name}: precision node counts sum to ${nodeSum} but ${result.rows.nodes.length} node row(s) were returned`);
    if (relationSum !== result.rows.relations.length) problems.push(`${name}: precision relation counts sum to ${relationSum} but ${result.rows.relations.length} relation row(s) were returned`);
  }
  if (problems.length > 0) return fail(problems.join("; "));

  const subset = (small, big) => small.every((id) => big.includes(id));
  const baseNodes = base.rows.nodes.map((row) => row.id);
  const baseRelations = base.rows.relations.map((row) => row.id);
  if (!subset(ranged.rows.nodes.map((row) => row.id), baseNodes)) problems.push("the range query returned a node the unfiltered query did not");
  if (!subset(themed.rows.nodes.map((row) => row.id), baseNodes)) problems.push("the theme query returned a node the unfiltered query did not");
  if (!subset(kinded.rows.relations.map((row) => row.id), baseRelations)) problems.push("the kind query returned a relation the unfiltered query did not");
  if (!subset(combined.rows.relations.map((row) => row.id), kinded.rows.relations.map((row) => row.id))) problems.push("combined result is not a subset of the kind-only result");
  if (!subset(combined.rows.nodes.map((row) => row.id), themed.rows.nodes.map((row) => row.id))) problems.push("combined result is not a subset of the theme-only result");

  // Compose = AND, verified against the store, not against another query's output.
  const windowFrom = Date.parse(window.from);
  const windowTo = Date.parse(window.to);
  for (const row of combined.rows.nodes) {
    if (row.datePrecision === "unknown") {
      problems.push(`combined result carries untimed node ${row.id}`);
      continue;
    }
    const at = Date.parse(row.eventAt);
    if (!(at >= windowFrom && at <= windowTo)) problems.push(`combined result carries node ${row.id} whose event time ${row.eventAt} is outside the window`);
  }
  for (const row of combined.rows.relations) {
    if (row.kind !== "belongs_to") problems.push(`combined result carries relation ${row.id} of kind ${row.kind}`);
  }
  if (combined.rows.nodes.length === 0) problems.push("the composed query returned nothing — composition is untested");
  if (combined.readings.nodeCount >= themed.readings.nodeCount) problems.push("composing the window with the theme did not narrow the node answer");
  if (ranged.readings.outOfRangeCount === 0) problems.push("the range query excluded nothing as out-of-range — the window is not narrowing anything");
  for (const result of [ranged, themed, kinded, combined]) {
    if (result.excluded.length !== result.readings.excludedCount) problems.push("excluded[] length disagrees with readings.excludedCount");
  }
  return problems.length === 0
    ? pass(
        `base=${base.readings.nodeCount}+${base.readings.relationCount} ranged=${ranged.readings.nodeCount}+${ranged.readings.relationCount}(outOfRange=${ranged.readings.outOfRangeCount}) themed=${themed.readings.nodeCount}+${themed.readings.relationCount} kinded=${kinded.readings.nodeCount}+${kinded.readings.relationCount} combined=${combined.readings.nodeCount}+${combined.readings.relationCount} coverage=${combined.coverage.state}`,
      )
    : fail(problems.join("; "));
}

/** AC3 — precision-aware boundaries. A `day`-wide claim that straddles the window is UNDECIDED;
 *  the day-wide window that contains it is in-range; a millisecond row at the same instant is
 *  decided. All three together are what "does not invent precision" means concretely. */
function armHistoryPrecisionBoundary() {
  const problems = [];
  const report = themeReportFixture((copy) => {
    // The real adapter derives the precision from the literal, so a bare date makes a day-wide claim.
    copy.taskSemantics[0].lastEventAt = "2026-12-27";
    copy.taskSemantics[0].timeSource = "status-event";
  });
  const { store } = reportOnlyStore(report, "pec005-precision");
  const dayNode = Object.values(store.nodes).find((node) => node.temporal.datePrecision === "day");
  if (!dayNode) return fail("the mutated report produced no day-precision node — the fixture does not exercise the boundary");

  const midDay = HQ.queryHistory(store, { from: "2026-12-27T12:00:00.000Z", to: "2026-12-27T18:00:00.000Z" });
  const wholeDay = HQ.queryHistory(store, { from: "2026-12-27", to: "2026-12-27" });
  const exactSame = HQ.queryHistory(store, { from: "2026-12-27T00:00:00.000Z", to: "2026-12-27T23:59:59.999Z" });

  const undecided = midDay.excluded.filter((row) => row.rowState === "undecided-precision").map((row) => row.id);
  if (!undecided.includes(dayNode.id)) problems.push(`a day-precision node straddling the mid-day window is not reported as undecided (undecided=${undecided.join(",") || "none"})`);
  if (midDay.rows.nodes.some((row) => row.id === dayNode.id)) problems.push("the day-precision node was placed INSIDE a window it may not fall in — that is a fabricated answer");
  if (!wholeDay.rows.nodes.some((row) => row.id === dayNode.id)) problems.push("a day-wide window did not include the day-precision row");
  if (!exactSame.rows.nodes.some((row) => row.id === dayNode.id)) problems.push("a millisecond window covering the whole day did not include the day-precision row");
  const undecidedRow = midDay.excluded.find((row) => row.id === dayNode.id);
  if (undecidedRow && !/precision|straddl/i.test(undecidedRow.reason)) problems.push(`the undecided reason does not explain the precision problem: ${undecidedRow?.reason}`);
  if (midDay.readings.undecidedCount !== undecided.length) problems.push("readings.undecidedCount disagrees with the excluded undecided rows");

  // The millisecond control: a node whose instant IS inside the window must come back, so the arm
  // cannot pass by refusing everything.
  const millisecondNode = Object.values(store.nodes).find((node) => node.temporal.datePrecision === "millisecond" && node.temporal.at !== null);
  const inside = millisecondNode ? HQ.queryHistory(store, { from: millisecondNode.temporal.at, to: millisecondNode.temporal.at }) : null;
  if (!millisecondNode) problems.push("the fixture has no millisecond-precision node — the positive control is missing");
  else if (!inside.rows.nodes.some((row) => row.id === millisecondNode.id)) {
    problems.push(`millisecond node ${millisecondNode.id} at ${millisecondNode.temporal.at} did not match a window of exactly that instant`);
  }
  return problems.length === 0
    ? pass(
        `dayNode=${dayNode.id}@${dayNode.temporal.at} midDayUndecided=${undecided.length} wholeDayIncluded=ok exactWindowIncluded=ok positiveControl=${millisecondNode.id}`,
      )
    : fail(problems.join("; "));
}

/** AC2/Plan 5 — a later ingest changes only the snapshots AFTER it: the earlier snapshot id, its
 *  entries and the rows an earlier as-of query returns are byte-identical before and after. */
function armHistoryNewEvents() {
  const problems = [];
  const root = tmpRoot("history-new-events");
  const created = S.createGraphStore({ root, workspaceScope: "workspace:new-events", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") return fail(`createGraphStore → ${created.state}`);
  const store = created.store;

  const reportIngest = S.ingestSlice(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: REPORT_FIXTURE_FINGERPRINT,
    slice: S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID }),
    at: "2026-12-28T00:00:01.000Z",
  });
  if (reportIngest.state !== "applied") return fail(`report ingest → ${reportIngest.state}`);

  const cutoff = "2026-12-28T00:00:01.500Z";
  const before = HQ.snapshotAt(store, cutoff);
  const beforeQuery = HQ.queryHistory(store, { asOf: cutoff });
  if (before.state !== "ok" || beforeQuery.state !== "ok") return fail(`pre-append snapshot → ${before.state} / ${beforeQuery.state}`);

  ingestFixtureTaskInto(store, "2026-12-28T00:00:02.000Z");

  const after = HQ.snapshotAt(store, cutoff);
  const afterQuery = HQ.queryHistory(store, { asOf: cutoff });
  if (after.state !== "ok" || afterQuery.state !== "ok") return fail(`post-append snapshot → ${after.state} / ${afterQuery.state}`);
  if (before.snapshot.snapshotId !== after.snapshot.snapshotId) {
    problems.push(`appending a later ingest moved the earlier snapshot id: ${before.snapshot.snapshotId} → ${after.snapshot.snapshotId}`);
  }
  if (JSON.stringify(before.snapshot.entries) !== JSON.stringify(after.snapshot.entries)) problems.push("appending a later ingest changed the earlier snapshot's journal prefix");
  if (JSON.stringify(beforeQuery.rows) !== JSON.stringify(afterQuery.rows)) {
    problems.push("appending a later ingest changed the rows an earlier as-of query returns");
  }
  // Every id the earlier answer already knew about must KEEP its classification: the append may add
  // ids, never re-bucket an existing one.
  const bucketOf = (result) => {
    const buckets = new Map();
    for (const row of result.rows.nodes) buckets.set(row.id, "row");
    for (const row of result.rows.relations) buckets.set(row.id, "row");
    for (const item of result.unknown.items) buckets.set(item.id, `unknown:${item.aspect}`);
    for (const row of result.excluded) buckets.set(row.id, row.rowState);
    return buckets;
  };
  const beforeBuckets = bucketOf(beforeQuery);
  const afterBuckets = bucketOf(afterQuery);
  const moved = [...beforeBuckets.entries()].filter(([id, bucket]) => afterBuckets.has(id) && afterBuckets.get(id) !== bucket).map(([id]) => id);
  if (moved.length > 0) problems.push(`${moved.length} already-known id(s) changed classification after a later ingest: ${moved.join(",")}`);
  // …and the NEW snapshot must actually differ, or the comparison above proves nothing.
  const latest = HQ.snapshotAt(store);
  if (latest.state !== "ok") return fail(`latest snapshot → ${latest.state}`);
  if (latest.snapshot.snapshotId === after.snapshot.snapshotId) problems.push("the latest snapshot equals the earlier one after an ingest — the snapshot is not tracking the journal");
  if (latest.snapshot.counts.entryCount !== after.snapshot.counts.entryCount + 1) {
    problems.push(`the latest snapshot has ${latest.snapshot.counts.entryCount} entries, expected ${after.snapshot.counts.entryCount + 1}`);
  }
  const newlyVisible = HQ.queryHistory(store, { asOf: "2026-12-28T00:00:02.500Z", includeUnknown: true });
  const knownBefore = new Set(bucketOf(beforeQuery).keys());
  const appeared = [...bucketOf(newlyVisible).keys()].filter((id) => !knownBefore.has(id));
  if (appeared.length === 0) problems.push("the post-ingest snapshot shows no additional id — the append is invisible");
  return problems.length === 0
    ? pass(
        `snapshotBefore=${before.snapshot.snapshotId} entries=${before.snapshot.counts.entryCount} unchangedAfterAppend=ok latest=${latest.snapshot.snapshotId} entries=${latest.snapshot.counts.entryCount} newlyVisible=${appeared.length}`,
      )
    : fail(problems.join("; "));
}

/** AC4 — snapshots REFERENCE (graph version + journal ids), they do not copy the graph; and a row a
 *  later ingest pruned is NAMED (`body-not-retained`), never silently resurrected or dropped. */
function armHistoryReferenceNotCopy() {
  const problems = [];
  const small = reportOnlyStore(REPORT_FIXTURE, "pec005-ref-small");
  const index = HQ.buildSnapshotIndex(small.store);
  if (index.state !== "ok") return fail(`buildSnapshotIndex → ${index.state}: ${index.reason}`);
  const serialized = JSON.stringify(index);
  // The fixture's own words: if any of them survives serialisation, a body was copied.
  for (const literal of ["Task one", "Task two", "Theme one", "Theme two", "first theme", "second theme", "fixture"]) {
    if (serialized.includes(literal)) problems.push(`the snapshot index contains the node text ${JSON.stringify(literal)} — it copied a body instead of referencing it`);
  }
  for (const key of ["attrs", "evidenceRefs", "label\"", "excerptHash"]) {
    if (serialized.includes(key)) problems.push(`the snapshot index carries the row field ${JSON.stringify(key)}`);
  }
  const allowedKeys = ["ordinal", "at", "ingestId", "sourceKey", "outcome", "nodeIds", "relationIds", "removedNodeIds", "removedRelationIds"];
  for (const entry of index.entries) {
    for (const key of Object.keys(entry)) if (!allowedKeys.includes(key)) problems.push(`snapshot entry carries the unexpected field ${JSON.stringify(key)}`);
  }
  if (index.entries.length !== (small.store.ingests ?? []).length) problems.push(`the index has ${index.entries.length} entries for a ${(small.store.ingests ?? []).length}-entry journal`);
  const nodeRows = Object.keys(small.store.nodes).length;
  const referenced = index.entries.reduce((sum, entry) => sum + entry.nodeIds.length + entry.removedNodeIds.length, 0);
  if (referenced === 0) problems.push("the index references no node id — it cannot answer anything");

  // Prune: re-ingest the same source with a report that no longer contains theme two.
  const shrunk = themeReportFixture((copy) => {
    copy.themes = copy.themes.filter((theme) => theme.id !== "theme-beta");
    copy.taskSemantics = copy.taskSemantics.filter((task) => task.taskId !== "task-gamma");
    copy.developments = copy.developments.filter((development) => development.taskId !== "task-gamma");
  });
  const pruned = S.ingestSlice(small.store, {
    sourceKey: `task-history-report:pec005-ref-small`,
    sourceFingerprint: S.fingerprintOfText(JSON.stringify(shrunk)),
    slice: S.sliceFromTaskHistoryReport({ report: shrunk, reportRunId: "pec005-ref-small" }),
    at: "2026-12-28T00:00:03.000Z",
  });
  if (pruned.state !== "applied") return fail(`shrunk re-ingest → ${pruned.state}: ${pruned.reason}`);
  const lastEntry = (small.store.ingests ?? []).at(-1);
  if (!Array.isArray(lastEntry?.removedNodeIds) || lastEntry.removedNodeIds.length === 0) {
    problems.push("the pruning ingest journaled no removedNodeIds — an as-of replay cannot tell 'not yet ingested' from 'withdrawn'");
  }
  const afterPrune = HQ.queryHistory(small.store, { asOf: "2026-12-28T00:00:02.500Z" });
  const retained = afterPrune.excluded.filter((row) => row.rowState === "body-not-retained");
  if (retained.length === 0) problems.push("a row that existed at the cutoff and was pruned later is reported as neither a row nor `body-not-retained`");
  if (afterPrune.rows.nodes.some((row) => row.id === "theme:theme-beta")) problems.push("a pruned node was resurrected from the snapshot");
  for (const row of retained) {
    if (!/reference|copy|body/i.test(row.reason)) problems.push(`body-not-retained row ${row.id} does not explain why the body is missing: ${row.reason}`);
  }
  return problems.length === 0
    ? pass(
        `indexEntries=${index.entries.length} nodeRefs=${referenced} graphRows=${nodeRows} bodyCopies=0 · prunedNodes=${lastEntry.removedNodeIds.length} prunedRelations=${(lastEntry.removedRelationIds ?? []).length} bodyNotRetained=${retained.length}`,
      )
    : fail(problems.join("; "));
}

/** AC4 — the query is a pure function over the store file: every import RESOLVES to an in-repo
 *  neighbour or a `node:*` builtin; no graph database, no network, no plugin-layer import. Judged by
 *  RESOLUTION (`judgeImportBoundary`), never by a table of literal paths. */
function armHistoryNoExternalBackend() {
  const filePath = path.join(REPO_ROOT, HISTORY_REL);
  const code = stripComments(fs.readFileSync(filePath, "utf8"));
  const boundary = judgeImportBoundary({ code, filePath, repoRoot: REPO_ROOT });
  const problems = [...boundary.problems];
  const backendPattern = /\b(neo4j|cayley|dgraph|janusgraph|arangodb|sqlite|better-sqlite3|postgres|mongodb|redis|graphql|cypher|fetch\(|node:http|node:https|node:net)\b/gi;
  const hits = [...code.matchAll(backendPattern)].map((match) => match[0]);
  if (hits.length > 0) problems.push(`external-backend identifier(s) in code: ${[...new Set(hits)].join(",")}`);
  if (boundary.specifiers.length < 3) problems.push(`only ${boundary.specifiers.length} import(s) recognised — the scan is not reading the file`);
  return problems.length === 0
    ? pass(`imports=[${boundary.specifiers.join(", ")}] backendIdentifiers=0 network=0`)
    : fail(problems.join("; "));
}

/** The judgements must be FALSIFIABLE: four deliberately-wrong readings, each of which the arms
 *  above would reject. If a control equals the correct reading, that arm is measuring nothing. */
function armHistorySelfBite() {
  const problems = [];
  const { store } = historyFixtureStore("history-bite");
  let bites = 0;

  // 1. "asOf ignored" — answering an early cutoff with the latest state must differ from the truth.
  const early = HQ.queryHistory(store, { asOf: "2026-12-28T00:00:01.500Z", includeUnknown: true });
  const latest = HQ.queryHistory(store, { includeUnknown: true });
  const earlyIds = new Set([...early.rows.nodes, ...early.rows.relations].map((row) => row.id));
  const earlyUnknown = new Set(early.unknown.items.map((item) => item.id));
  const latestOnly = [...latest.rows.nodes, ...latest.rows.relations]
    .map((row) => row.id)
    .filter((id) => !earlyIds.has(id) && !earlyUnknown.has(id));
  if (latestOnly.length > 0) bites += 1;
  else problems.push("ignoring the cutoff changes no row — the as-of arm cannot detect a broken cutoff");

  // 2. "untimed row given a fabricated instant" — the ledger must lose it and `rows` must gain it, so
  //    the two readings are distinguishable. (A code path that invented a date for it would land on
  //    the FABRICATED side of this control, and the unknown arm would reject it.)
  const untimedNode = Object.values(store.nodes).find((node) => node.temporal.datePrecision === "unknown");
  if (!untimedNode) problems.push("the fixture has no untimed node — the unknown control is missing");
  else {
    const fabricated = JSON.parse(JSON.stringify(store));
    fabricated.nodes[untimedNode.id].temporal = { at: "2026-12-27T09:00:00.000Z", datePrecision: "millisecond", timeSource: "declared", reason: null };
    const truth = HQ.queryHistory(store, {});
    const lie = HQ.queryHistory(fabricated, {});
    const truthLedgerOnly = !truth.rows.nodes.some((row) => row.id === untimedNode.id) && truth.unknown.items.some((item) => item.id === untimedNode.id);
    const lieRowsOnly = lie.rows.nodes.some((row) => row.id === untimedNode.id) && !lie.unknown.items.some((item) => item.id === untimedNode.id);
    if (truthLedgerOnly && lieRowsOnly) bites += 1;
    else problems.push(`a fabricated instant does not move ${untimedNode.id} from the ledger to rows (truthLedgerOnly=${truthLedgerOnly} lieRowsOnly=${lieRowsOnly})`);
  }

  // 3. "day treated as midnight" — the naive reading of a day literal differs from the interval one.
  const naiveIn = Date.parse("2026-12-27") >= Date.parse("2026-12-27T12:00:00.000Z");
  const intervalIn = (() => {
    const interval = HQ.eventIntervalOf("2026-12-27", "day");
    return interval === null ? null : interval.start >= Date.parse("2026-12-27T12:00:00.000Z") || interval.end <= Date.parse("2026-12-27T12:00:00.000Z");
  })();
  if (intervalIn === false && naiveIn === false) bites += 1;
  else problems.push("the day-interval reading does not differ from the instants-only reading");

  // 4. "removal invisible" — a pruned id must be journalled, or the replay silently keeps it.
  const root = tmpRoot("history-bite-prune");
  const created = S.createGraphStore({ root, workspaceScope: "workspace:bite", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") return fail(`createGraphStore → ${created.state}`);
  const prunedStore = created.store;
  S.ingestSlice(prunedStore, {
    sourceKey: "task-history-report:bite",
    sourceFingerprint: S.fingerprintOfText(JSON.stringify(THEME_REPORT_FIXTURE)),
    slice: S.sliceFromTaskHistoryReport({ report: THEME_REPORT_FIXTURE, reportRunId: "bite" }),
    at: "2026-12-28T00:00:01.000Z",
  });
  const shrunk = themeReportFixture((copy) => {
    copy.themes = copy.themes.filter((theme) => theme.id !== "theme-beta");
    copy.taskSemantics = copy.taskSemantics.filter((task) => task.taskId !== "task-gamma");
    copy.developments = copy.developments.filter((development) => development.taskId !== "task-gamma");
  });
  S.ingestSlice(prunedStore, {
    sourceKey: "task-history-report:bite",
    sourceFingerprint: S.fingerprintOfText(JSON.stringify(shrunk)),
    slice: S.sliceFromTaskHistoryReport({ report: shrunk, reportRunId: "bite" }),
    at: "2026-12-28T00:00:02.000Z",
  });
  const journaled = (prunedStore.ingests ?? []).some((entry) => (entry.removedNodeIds ?? []).length > 0 || (entry.removedRelationIds ?? []).length > 0);
  const replay = HQ.queryHistory(prunedStore, { asOf: "2026-12-28T00:00:01.500Z" });
  const namesIt = replay.excluded.some((row) => row.rowState === "body-not-retained") || replay.rows.nodes.some((row) => row.id === "theme:theme-beta");
  if (journaled && namesIt) bites += 1;
  else problems.push(`a pruned row is neither journalled (${journaled}) nor named by the replay (${namesIt}) — it would vanish without a trace`);

  return problems.length === 0 && bites === 4
    ? pass(`mutations=4 all bit (asOfIgnored, untimedInvented, dayAsMidnight, removalInvisible) earlyOnly=${latestOnly.length}`)
    : fail(`${problems.join("; ")} (bites=${bites}/4)`);
}

/** DoD 3 — the documented time vocabulary must be the code's own, and it must state the three clocks,
 *  the unknown state and the reference-not-copy trade-off. */
function armHistoryDocAlignment() {
  const problems = [];
  const docRel = "docs/references/pec-graph-contract.md";
  let doc;
  try {
    doc = fs.readFileSync(path.join(REPO_ROOT, docRel), "utf8");
  } catch (err) {
    return fail(`cannot read ${docRel}: ${(err && err.message) || err}`);
  }
  if (!doc.includes(HISTORY_REL)) problems.push(`${docRel} does not name ${HISTORY_REL}`);
  if (!doc.includes(HQ.HISTORY_QUERY_SCHEMA_VERSION)) problems.push(`${docRel} does not state the query schema version ${HQ.HISTORY_QUERY_SCHEMA_VERSION}`);
  for (const clock of HQ.HISTORY_CLOCKS) {
    if (!doc.includes(clock)) problems.push(`${docRel} never names the "${clock}" clock`);
  }
  for (const word of ["事件时间", "观察时间", "日期精度", "unknown", "coverage", "excluded", "asOf", "includeUnknown"]) {
    if (!doc.includes(word)) problems.push(`${docRel} does not document "${word}"`);
  }
  for (const state of HQ.HISTORY_ROW_STATES) {
    if (!doc.includes(state)) problems.push(`${docRel} never names the row state "${state}" — a state a reader has not heard of reads as success`);
  }
  for (const state of HQ.HISTORY_RESULT_STATES) {
    if (!doc.includes(state)) problems.push(`${docRel} never names the result state "${state}"`);
  }
  if (!doc.includes(HQ.HISTORY_BODY_BASIS)) problems.push(`${docRel} does not state bodyBasis=${HQ.HISTORY_BODY_BASIS} (the set is as-of, the body is current)`);
  // The documented default of the one flag that changes what a caller SEES.
  if (!/includeUnknown[^\n]{0,40}(默认|default)[^\n]{0,20}false/.test(doc)) {
    problems.push(`${docRel} does not state that includeUnknown defaults to false`);
  }
  return problems.length === 0
    ? pass(
        `doc=${docRel} schema=${HQ.HISTORY_QUERY_SCHEMA_VERSION} clocks=${HQ.HISTORY_CLOCKS.length} rowStates=${HQ.HISTORY_ROW_STATES.length} resultStates=${HQ.HISTORY_RESULT_STATES.length} bodyBasis=${HQ.HISTORY_BODY_BASIS}`,
      )
    : fail(problems.join("; "));
}

/** DoD 2 — the readings come from REAL carriers: the plantuml-js task-history report and a real quay
 *  task file, through the real adapter and the real ingest path. */
function armHistoryLiveSample(allowMissing) {
  let raw;
  try {
    raw = fs.readFileSync(DEFAULT_PLANTUML_REPORT, "utf8");
  } catch (err) {
    return notEvaluated(
      `cannot read ${DEFAULT_PLANTUML_REPORT}: ${(err && err.message) || err} — the real-slice history reading cannot be taken on this machine`,
      !allowMissing,
    );
  }
  let report;
  try {
    report = JSON.parse(raw);
  } catch (err) {
    return fail(`the real report is not JSON: ${(err && err.message) || err}`);
  }
  let taskText;
  try {
    taskText = fs.readFileSync(path.join(REPO_ROOT, REAL_QUAY_TASK_REL), "utf8");
  } catch (err) {
    return notEvaluated(`cannot read ${REAL_QUAY_TASK_REL}: ${(err && err.message) || err}`, !allowMissing);
  }

  const root = tmpRoot("history-live");
  const created = S.createGraphStore({ root, workspaceScope: "workspace:plantuml-js", at: "2026-12-28T00:00:00.000Z" });
  if (created.state !== "created") return fail(`createGraphStore → ${created.state}`);
  const store = created.store;
  const reportIngest = S.ingestSlice(store, {
    sourceKey: `task-history-report:${PLANTUML_RUN_ID}`,
    sourceFingerprint: S.fingerprintOfText(raw),
    slice: S.sliceFromTaskHistoryReport({ report, reportRunId: PLANTUML_RUN_ID }),
    at: "2026-12-28T00:01:00.000Z",
  });
  if (reportIngest.state !== "applied") return fail(`real report ingest → ${reportIngest.state}: ${reportIngest.reason}`);
  const taskIngest = S.ingestSlice(store, {
    sourceKey: `task-file:${REAL_QUAY_TASK_REL}`,
    sourceFingerprint: S.fingerprintOfText(taskText),
    slice: S.sliceFromTaskFile({ text: taskText, filePath: REAL_QUAY_TASK_REL }),
    at: "2026-12-28T00:02:00.000Z",
  });
  if (taskIngest.state !== "applied") return fail(`real task ingest → ${taskIngest.state}: ${taskIngest.reason}`);

  const all = HQ.queryHistory(store, { includeUnknown: true });
  if (all.state !== "ok") return fail(`live query → ${all.state}: ${all.reason}`);
  const cutoff = "2026-12-28T00:01:30.000Z";
  const early = HQ.queryHistory(store, { asOf: cutoff, includeUnknown: true });
  const replay = HQ.queryHistory(store, { asOf: cutoff, includeUnknown: true });
  if (JSON.stringify(historyIds(early)) !== JSON.stringify(historyIds(replay))) return fail("the live as-of query is not replayable");

  const earlyIdsAll = new Set([...early.rows.nodes, ...early.rows.relations].map((row) => row.id));
  const hidden = all.rows.nodes.filter((row) => !earlyIdsAll.has(row.id)).map((row) => row.id);
  if (all.readings.nodeCount === 0) return fail("the real slice produced no node — the live reading is empty");
  const taskNodeId = Object.keys(store.nodes).find((id) => id.includes("PEC-003")) ?? null;
  if (taskNodeId !== null && !hidden.includes(taskNodeId)) {
    return fail(`the real task node ${taskNodeId} is visible at asOf ${cutoff} although it was ingested after it`);
  }
  const stats = S.storeReadings(store);
  return pass(
    `report=${PLANTUML_RUN_ID} task=${REAL_QUAY_TASK_REL} storeNodes=${stats.nodeCount} storeRelations=${stats.relationCount} · all: nodes=${all.readings.nodeCount} relations=${all.readings.relationCount} unknown=${all.readings.unknownCount} coverage=${all.coverage.state} precisionNodes=${JSON.stringify(all.datePrecision.nodes)} · asOf=${cutoff}: nodes=${early.readings.nodeCount} relations=${early.readings.relationCount} hiddenAfterCutoff=${hidden.length} snapshot=${early.snapshot.snapshotId} replayIdentical=ok · taskNodeSeen=${taskNodeId ?? "none"}`,
  );
}


// ── SEGMENTS ────────────────────────────────────────────────────────────────────────────────

const pec003Arms = () => [
  arm("pec-003:surface", armSurface),
  arm("pec-003:contract-consistency", armContractConsistency),
  arm("pec-003:idempotency", armIdempotency),
  arm("pec-003:incremental", armIncremental),
  arm("pec-003:dirty-retry", armDirtyRetry),
  arm("pec-003:restart", armRestart),
  arm("pec-003:corruption", armCorruption),
  arm("pec-003:no-external-backend", armNoExternalBackend),
  arm("pec-003:doc-alignment", armDocAlignment),
  arm("pec-003:self-bite", armSelfBite),
  arm("pec-003:live-sample", () => armLiveSample(OPTIONS.allowMissingLiveSample)),
];

/** PEC-004's arms. Each one names the AC clause it mechanizes:
 *   surface       AC2/参数  the id is a function of the anchor set alone (order-insensitive,
 *                           set-sensitive, no name parameter, empty set refused)
 *   rerun-stability AC2     a rerun changes nothing; a full rename moves no anchored id
 *   merge-split   AC2/AC4   a merge/split is the ONLY way an identity moves, and it cites evidence
 *   unresolved    AC3       a partial overlap gets candidates + a reason and NO id; a rerun does not
 *                           allocate one; only an explicit decision resolves it
 *   proposed      Plan 4    a theme with no evidence is `proposed`, never `anchored`
 *   replay        AC4       the lineage replays from the ledger read off DISK; doctored/truncated/
 *                           orphaned journals are refused
 *   self-bite     —         four mutations, each of which turns a judgement red
 *   doc-alignment DoD 3     the documented V1 limit and vocabulary are the code's own names
 *   live-sample   DoD 2     the REAL plantuml-js report's two themes keep their ids under a rename
 */
const pec004Arms = () => [
  arm("pec-004:surface", armThemeSurface),
  arm("pec-004:rerun-stability", armThemeRerunStability),
  arm("pec-004:merge-split", armThemeMergeSplit),
  arm("pec-004:unresolved", armThemeUnresolved),
  arm("pec-004:proposed", armThemeProposed),
  arm("pec-004:replay-from-store", armThemeReplayFromStore),
  arm("pec-004:self-bite", armThemeSelfBite),
  arm("pec-004:doc-alignment", armThemeDocAlignment),
  arm("pec-004:live-sample", () => armThemeLiveSample(OPTIONS.allowMissingLiveSample)),
];

const pec005Arms = () => [
  arm("pec-005:surface", armHistorySurface),
  arm("pec-005:as-of-replay", armHistoryAsOfReplay),
  arm("pec-005:unknown-not-fabricated", armHistoryUnknownNotFabricated),
  arm("pec-005:range-theme-kind", armHistoryRangeThemeKind),
  arm("pec-005:precision-boundary", armHistoryPrecisionBoundary),
  arm("pec-005:new-events", armHistoryNewEvents),
  arm("pec-005:reference-not-copy", armHistoryReferenceNotCopy),
  arm("pec-005:no-external-backend", armHistoryNoExternalBackend),
  arm("pec-005:self-bite", armHistorySelfBite),
  arm("pec-005:doc-alignment", armHistoryDocAlignment),
  arm("pec-005:live-sample", () => armHistoryLiveSample(OPTIONS.allowMissingLiveSample)),
];

/**
 * The segment registry. A task that lands a module registers its arms HERE — the runner refuses to
 * report a segment as passing on the strength of its module existing.
 */
export const SEGMENTS = [
  {
    id: "pec-003",
    task: "PEC-003",
    module: STORE_REL,
    arms: pec003Arms,
  },
  {
    id: "pec-004",
    task: "PEC-004",
    module: "packages/quay/src/semantic/graph/theme-identity.ts",
    arms: pec004Arms,
  },
  {
    id: "pec-005",
    task: "PEC-005",
    module: HISTORY_REL,
    arms: pec005Arms,
  },
];

// ── CODE SCANNING HELPERS (position-based: comments and strings are stripped first) ───────────

/** Remove `//` and block comments, so a keyword inside prose never counts (硬规则 2: 按位置判定).
 *  String CONTENTS are kept on purpose: an import specifier IS a position we need to read, and a
 *  backend name inside a string literal is still a backend reference in code. */
export function stripComments(source) {
  let out = "";
  let quote = null;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") {
        i += 1;
        out += source[i] ?? "";
        continue;
      }
      if (ch === quote) quote = null;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out += ch;
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Judge an import list by WHERE EACH SPECIFIER RESOLVES, not by what the specifier literally says.
 *
 * ── WHY (the defect this replaced) ────────────────────────────────────────────────────────────
 * Both `no-external-backend` arms used to decide with a table of literal specifier strings (one entry
 * per kernel/semantic neighbour, pinned at its then-current relative depth). A literal table encodes
 * the DIRECTORY LAYOUT of the day it was written: when `4fafa8377` moved the store into
 * `semantic/graph/`, the same imports at a deeper relative depth stopped matching, and the arms
 * reported the repo's OWN kernel/semantic neighbours as "external backend". The property they exist
 * to assert — "no external graph database" — never changed; only the strings did (硬规则 4b:
 * 代理量偏离实际).
 *
 * The property is about RESOLUTION: `node:*` is a builtin; a bare specifier is a package (outside the
 * repo by construction); a relative/absolute specifier is in-repo iff it resolves inside `repoRoot`,
 * without a `node_modules` segment, to a file that exists. That judgement is invariant under moving
 * the importing file — which is exactly what "the store may depend only on its in-repo neighbours"
 * means.
 *
 * Returns `{ state, specifiers, problems }`. `state` has an independent NOT_EVALUATED value: being
 * handed nothing to read must not be shaped like a pass (硬规则 3b).
 */
export function judgeImportBoundary({ code, filePath, repoRoot } = {}) {
  if (typeof code !== "string" || typeof filePath !== "string" || typeof repoRoot !== "string") {
    return {
      state: STATE.NOT_EVALUATED,
      specifiers: [],
      problems: ["the import boundary judge needs code + filePath + repoRoot — without them it cannot look"],
    };
  }
  const rootAbs = path.resolve(repoRoot);
  const fileAbs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(rootAbs, filePath);
  const specifiers = [...new Set([...code.matchAll(/^import[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]))].sort();
  const problems = [];
  for (const spec of specifiers) {
    if (spec.startsWith("node:")) continue;
    if (!spec.startsWith(".") && !path.isAbsolute(spec)) {
      problems.push(`unexpected import "${spec}" (a bare specifier is a package outside the repo, i.e. an external dependency)`);
      continue;
    }
    const resolved = path.resolve(path.dirname(fileAbs), spec);
    const rel = path.relative(rootAbs, resolved);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      problems.push(`unexpected import "${spec}" → ${resolved} (resolves OUTSIDE the repo root ${rootAbs})`);
      continue;
    }
    if (rel.split(path.sep).includes("node_modules")) {
      problems.push(`unexpected import "${spec}" → ${resolved} (resolves into node_modules — not an in-repo neighbour)`);
      continue;
    }
    if (!fs.existsSync(resolved)) {
      problems.push(`unexpected import "${spec}" → ${resolved} (in-repo path, but no such file on disk)`);
    }
  }
  return { state: problems.length === 0 ? STATE.PASS : STATE.FAIL, specifiers, problems };
}

// ── RUNNER ──────────────────────────────────────────────────────────────────────────────────

const OPTIONS = { allowMissingLiveSample: false };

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
        arms: [
          {
            name: `${segment.id}:segment`,
            state: STATE.FAIL,
            blocking: true,
            ms: 0,
            detail: `${segment.module} is missing but ${segment.task} registers arms against it`,
          },
        ],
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
  const lines = [`pec-003..005 graph history · repo=${REPO_ROOT}`];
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
  const options = { check: false, segment: null, allowMissingLiveSample: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") options.check = true;
    else if (arg === "--allow-missing-live-sample") options.allowMissingLiveSample = true;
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
  OPTIONS.allowMissingLiveSample = options.allowMissingLiveSample;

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
    process.exit(summary.exitCode);
  } finally {
    cleanup();
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) main(process.argv.slice(2));
