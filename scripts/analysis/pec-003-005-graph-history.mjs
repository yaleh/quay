// pec-003-005-graph-history.mjs — the SHARED, segmented checker for the PEC graph-history track.
//
// ── WHY ONE SCRIPT FOR THREE TASKS ───────────────────────────────────────────────────────────────
// PEC-003 (store), PEC-004 (theme identity) and PEC-005 (history query) each ship a segment here, and
// each of their ACs names the SAME command (`--check` with its own segment green). The alternative —
// three scripts each re-deriving a store fixture — would let the three tasks disagree about what a
// valid store looks like. One fixture, one judge, three segments.
//
// ── THE SEGMENTS ─────────────────────────────────────────────────────────────────────────────────
//   pec-003  the incremental graph store (`packages/quay/src/semantic/graph-store.ts`).
//   pec-004  NOT-EVALUATED until `theme-identity.ts` lands; that task registers its arms here.
//   pec-005  NOT-EVALUATED until `history-query.ts` lands; that task registers its arms here.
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

import * as G from "../../packages/quay/src/semantic/graph-contract.ts";
import * as S from "../../packages/quay/src/semantic/graph-store.ts";
import { findFieldRedefinitions } from "./pec-002-graph-contract.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");

export const STATE = Object.freeze({ PASS: "pass", FAIL: "fail", NOT_EVALUATED: "not-evaluated" });

const STORE_REL = "packages/quay/src/semantic/graph-store.ts";
const CONTRACT_REL = "packages/quay/src/semantic/graph-contract.ts";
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
  "- packages/quay/src/semantic/graph-store.ts",
  "",
].join("\n");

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

/** AC4 — no graph database: the store's imports are node builtins + sibling semantic modules, and its
 *  code names no backend. Judged by POSITION (comments/strings stripped). */
function armNoExternalBackend() {
  const problems = [];
  const code = stripComments(fs.readFileSync(path.join(REPO_ROOT, STORE_REL), "utf8"));
  const specifiers = [...new Set([...code.matchAll(/^import[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]))].sort();
  const allowed = (spec) =>
    spec.startsWith("node:") ||
    spec === "./graph-contract.ts" ||
    spec === "./semantic-fingerprint.ts" ||
    spec === "../kernel/sha256.ts" ||
    spec === "../kernel/frontmatter.ts" ||
    // The plain-record narrowing: a zero-import kernel leaf, the ONE home of a guard the
    // repo-wide kernel-record-narrow test forbids re-declaring. Allowed here for the same reason
    // sha256/frontmatter are — it is a kernel neighbour, not a backend.
    spec === "../kernel/plain-record.ts";
  for (const spec of specifiers) {
    if (!allowed(spec)) problems.push(`unexpected import "${spec}" (the store may depend only on node:* and its semantic/kernel neighbours)`);
  }
  const backendPattern = /\b(neo4j|cayley|dgraph|janusgraph|arangodb|sqlite|better-sqlite3|postgres|mongodb|redis|graphql|neo4j-driver)\b/gi;
  const hits = [...code.matchAll(backendPattern)].map((m) => m[0]);
  if (hits.length > 0) problems.push(`graph-backend identifier(s) in code: ${[...new Set(hits)].join(",")}`);
  if (!/node:fs/.test(code)) problems.push("the store does not use node:fs — it cannot be file-backed");
  return problems.length === 0
    ? pass(`imports=[${specifiers.join(", ")}] backendIdentifiers=0 fileBacked=node:fs`)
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
    module: "packages/quay/src/semantic/theme-identity.ts",
    arms: null,
  },
  {
    id: "pec-005",
    task: "PEC-005",
    module: "packages/quay/src/semantic/history-query.ts",
    arms: null,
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
