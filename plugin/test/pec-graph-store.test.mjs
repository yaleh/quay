// @test-group product
// pec-graph-store.test.mjs — PEC-003: the incremental, file-backed semantic-graph store.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// The store's whole value is in four properties that are invisible when they are absent:
//   1. re-ingesting does not inflate the graph,
//   2. a changed source recomputes only its own rows and LEAVES A DIRTY TRACE,
//   3. a failed derive is a recorded failure with retry state, never an empty graph,
//   4. a restart reads the same graph back from DISK (and a store it cannot read is `not-evaluated`,
//      never an empty graph).
// Every test below drives the real module (`packages/quay/src/semantic/graph/graph-store.ts`). The fixtures
// come from `scripts/analysis/pec-003-005-graph-history.mjs` so this file and the AC checker judge the
// SAME sample set — one definition of "a valid store", not two.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC1 (store fields follow the PEC-002 contract) → "a fresh store's document is empty but VALID" +
//                                                     "every stored row re-validates against the
//                                                      contract's own per-row validators"
//   AC2 (idempotent; changed fingerprint → affected only + dirty record)
//                                                  → "the same slice twice does not double" +
//                                                    "a changed fingerprint recomputes only its own rows"
//   AC3 (failure is explicit and retryable; never an empty graph)
//                                                  → "a producer failure writes no rows and records
//                                                     the dirty ledger" + "a retry applies and clears"
//                                                    + "an unresolvable retry keeps the key"
//   AC4 (restart reads the same graph id + evidence refs; no external store)
//                                                  → "a restart returns the PERSISTED graph id" +
//                                                    "the real carriers ingest into a valid document"
//   DoD  (idempotency, dirty retry, restart read, corruption/unknown version)
//                                                  → all of the above + the three corruption tests
//
// Run: scripts/test.sh plugin/test/pec-graph-store.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import {
  REPO_ROOT,
  REPORT_FIXTURE,
  REPORT_FIXTURE_FINGERPRINT,
  REPORT_FIXTURE_KEY,
  REPORT_FIXTURE_RUN_ID,
  TASK_FIXTURE_KEY,
  TASK_FIXTURE_TEXT,
  judgeImportBoundary,
  stripComments,
} from "../../scripts/analysis/pec-003-005-graph-history.mjs";

// ── HARNESS ────────────────────────────────────────────────────────────────────────────────────

/** A temp workspace root removed when the test finishes (no /tmp accumulation — the suite already
 *  has a documented history of leaving thousands of test dirs behind). */
function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pec003-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function created(t, options = {}) {
  const root = workspace(t);
  const outcome = S.createGraphStore({ root, workspaceScope: "workspace:test", at: "2026-12-28T00:00:00.000Z", ...options });
  assert.equal(outcome.state, "created", `createGraphStore → ${outcome.state}: ${outcome.reason ?? ""}`);
  return { root, store: outcome.store };
}

function reportSlice(overrides = {}) {
  const report = overrides.report ?? REPORT_FIXTURE;
  return S.sliceFromTaskHistoryReport({ report, reportRunId: REPORT_FIXTURE_RUN_ID });
}

function ingestReport(store, overrides = {}) {
  return S.ingestSlice(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: overrides.sourceFingerprint ?? REPORT_FIXTURE_FINGERPRINT,
    slice: overrides.slice ?? reportSlice(overrides),
    at: overrides.at ?? "2026-12-28T00:00:01.000Z",
    ...(overrides.recompute ? { recompute: true } : {}),
  });
}

function ingestTask(store) {
  return S.ingestSlice(store, {
    sourceKey: TASK_FIXTURE_KEY,
    sourceFingerprint: S.fingerprintOfText(TASK_FIXTURE_TEXT),
    slice: S.sliceFromTaskFile({ text: TASK_FIXTURE_TEXT, filePath: "tasks/fixture-task.md" }),
    at: "2026-12-28T00:00:02.000Z",
  });
}

function rowsOf(store, ids, kind) {
  const out = {};
  for (const id of ids) out[id] = JSON.stringify(kind === "nodes" ? store.nodes[id] : store.relations[id]);
  return out;
}

// ── CREATE / PROJECTION (AC1) ────────────────────────────────────────────────────────────────

test("a fresh store's document is empty but VALID (an explicit zero, not a missing graph)", (t) => {
  const root = workspace(t);

  // Before creation the file does not exist: `absent` is a real reading, and it is NOT projectable.
  const before = S.readGraphStore(root);
  assert.equal(before.state, "absent", "a workspace with no store must read as absent");
  assert.equal(before.store, null);
  assert.equal(S.snapshotDocument(before).state, "not-evaluated", "an absent store must not project an empty graph");

  const outcome = S.createGraphStore({ root, workspaceScope: "workspace:test", at: "2026-12-28T00:00:00.000Z" });
  assert.equal(outcome.state, "created");
  assert.equal(outcome.store.storeSchemaVersion, S.GRAPH_STORE_SCHEMA_VERSION);
  assert.equal(outcome.store.contractVersion, G.GRAPH_CONTRACT_VERSION, "the store takes its contract version from the contract");

  const snapshot = S.snapshotDocument(outcome.store);
  assert.equal(snapshot.state, "ok", `an empty store must still project a VALID document: ${snapshot.state}`);
  assert.deepEqual(snapshot.document.nodes, []);
  assert.deepEqual(snapshot.document.relations, G.evaluatedZeroRelations(), "zero relations must be the explicit `evaluated` reading");
  assert.equal(snapshot.document.coverage.state, "none", "a store that covered nothing may not claim full coverage");
  assert.equal(snapshot.document.unknown.state, "none-recorded");

  // Creating over a live store is refused unless explicitly asked for.
  const again = S.createGraphStore({ root, workspaceScope: "workspace:test" });
  assert.equal(again.state, "exists", "createGraphStore must refuse to clobber a readable store");
});

test("every stored row re-validates against the contract's own per-row validators", (t) => {
  const { store } = created(t);
  assert.equal(ingestReport(store).state, "applied");
  assert.equal(ingestTask(store).state, "applied");

  const readings = S.storeReadings(store);
  assert.ok(readings.nodeCount > 0 && readings.relationCount > 0, "the fixture must produce a non-empty graph");

  for (const [id, node] of Object.entries(store.nodes)) {
    const issues = [];
    G.validateGraphNode(node, issues, id);
    assert.deepEqual(issues, [], `stored node ${id} must satisfy the contract`);
  }
  for (const [id, relation] of Object.entries(store.relations)) {
    const issues = [];
    G.validateGraphRelation(relation, issues, id);
    assert.deepEqual(issues, [], `stored relation ${id} must satisfy the contract`);
  }

  const snapshot = S.snapshotDocument(store);
  assert.equal(snapshot.state, "ok");
  const revalidated = G.validateGraphDocument(snapshot.document);
  assert.equal(revalidated.ok, true, `the projected document must be a valid GraphDocument: ${JSON.stringify(revalidated.issues)}`);
  assert.equal(snapshot.document.contractVersion, G.GRAPH_CONTRACT_VERSION);
  assert.equal(snapshot.document.graphId, store.graphId);
});

// ── IDEMPOTENCY (AC2) ────────────────────────────────────────────────────────────────────────

test("ingesting the same slice twice does not double the node or relation counts", (t) => {
  const { store } = created(t);
  assert.equal(ingestReport(store).state, "applied");
  const first = S.storeReadings(store);

  // Mechanism (a): the fingerprint short-circuit.
  const second = ingestReport(store);
  assert.equal(second.state, "unchanged", "the same fingerprint must be skipped, not re-applied");
  assert.deepEqual(second.recomputedNodeIds, []);
  const afterShortcut = S.storeReadings(store);
  assert.equal(afterShortcut.nodeCount, first.nodeCount);
  assert.equal(afterShortcut.relationCount, first.relationCount);

  // Mechanism (b): a DIFFERENT fingerprint carrying identical content takes the merge path — the one
  // the short-circuit hides. This is the load-bearing half: an append-shaped store would double here.
  const merged = ingestReport(store, { sourceFingerprint: S.fingerprintOfText("a changed fingerprint, same content"), at: "2026-12-28T00:00:03.000Z" });
  assert.equal(merged.state, "applied", "a changed fingerprint must recompute");
  const afterMerge = S.storeReadings(store);
  assert.equal(afterMerge.nodeCount, first.nodeCount, "the id-keyed merge must not add nodes");
  assert.equal(afterMerge.relationCount, first.relationCount, "the id-keyed merge must not add relations");

  // Re-asserting a relation merges its evidence instead of duplicating the citations.
  for (const relation of Object.values(store.relations)) {
    const locators = relation.evidenceRefs.map((ref) => ref.locator);
    assert.equal(new Set(locators).size, locators.length, `relation ${relation.id} must not carry duplicate evidence refs`);
  }
  assert.equal(afterMerge.sourceCount, 1, "one source key is one watermark, not one per ingest");
});

// ── INCREMENTAL (AC2) ───────────────────────────────────────────────────────────────────────

test("a changed fingerprint recomputes only its own rows and leaves a dirty record", (t) => {
  const { store } = created(t);
  assert.equal(ingestReport(store).state, "applied");
  assert.equal(ingestTask(store).state, "applied");

  const ownedBefore = S.ownedIds(store, REPORT_FIXTURE_KEY);
  const foreignBefore = {
    nodes: rowsOf(store, S.ownedIds(store, TASK_FIXTURE_KEY).nodeIds, "nodes"),
    relations: rowsOf(store, S.ownedIds(store, TASK_FIXTURE_KEY).relationIds, "relations"),
  };

  const mutated = JSON.parse(JSON.stringify(REPORT_FIXTURE));
  mutated.themes[0].title = "Theme one (renamed)";
  mutated.themes.splice(1, 1);
  mutated.developments = mutated.developments.filter((dev) => dev.themeId !== "theme-bbbbbbbbbbbb");

  const outcome = ingestReport(store, {
    report: mutated,
    sourceFingerprint: S.fingerprintOfText("mutated"),
    at: "2026-12-28T00:00:04.000Z",
  });
  assert.equal(outcome.state, "applied");

  // The dirty marking is recorded, and the successful apply cleared it.
  assert.ok(outcome.record, "an applied ingest must leave a journal record");
  assert.ok(outcome.record.dirtyMarkedNodeIds.length > 0, "a changed fingerprint must mark its affected ids dirty first");
  assert.ok(outcome.record.dirtyPeak > 0, "the dirty peak must show the marking happened");
  assert.equal(outcome.record.dirtyAfter, 0, "a successful apply must clear the keys it marked");
  assert.deepEqual(S.dirtyKeys(store), [], "no dirty key may survive a successful apply");

  // Only the affected (own) ids were recomputed; another source's rows are byte-identical.
  for (const id of outcome.recomputedNodeIds) {
    assert.ok(ownedBefore.nodeIds.includes(id), `recomputed ${id} is not owned by ${REPORT_FIXTURE_KEY}`);
  }
  assert.deepEqual(rowsOf(store, Object.keys(foreignBefore.nodes), "nodes"), foreignBefore.nodes, "another source's nodes must not change");
  assert.deepEqual(rowsOf(store, Object.keys(foreignBefore.relations), "relations"), foreignBefore.relations, "another source's relations must not change");

  // The rename landed; the dropped theme was pruned by its own source.
  assert.equal(store.nodes["theme:theme-aaaaaaaaaaaa"].attrs.title, "Theme one (renamed)");
  assert.equal(store.nodes["theme:theme-bbbbbbbbbbbb"], undefined, "a theme removed from its own source must be pruned");
});

test("a source absent from the run is marked dirty, and a same-fingerprint retry recovers it", (t) => {
  const { store } = created(t);
  assert.equal(ingestReport(store).state, "applied");
  assert.equal(ingestTask(store).state, "applied");

  // The run enumerated its inputs and this report was not among them.
  const marked = S.markAbsentSourcesDirty(store, [TASK_FIXTURE_KEY], { at: "2026-12-28T00:00:05.000Z" });
  assert.ok(marked.length > 0, "an absent source must leave dirty keys, not silently keep contributing rows");
  assert.ok(marked.every((key) => key.reason === "source-absent"));

  // Its rows are still there (absence is not deletion — a transient read failure must not destroy data).
  assert.ok(Object.keys(store.nodes).some((id) => id.startsWith("theme:")), "an absent source's rows must survive");

  // Retrying with the SAME fingerprint must still recompute — the unchanged shortcut may not swallow it.
  const retried = S.retryDirtySources(store, {
    resolve: () => ({ sourceFingerprint: REPORT_FIXTURE_FINGERPRINT, slice: reportSlice() }),
    at: "2026-12-28T00:00:06.000Z",
  });
  assert.equal(retried.state, "retried");
  assert.equal(retried.attempts[0]?.state, "applied", "a dirty source must be re-derived even when its fingerprint is unchanged");
  assert.deepEqual(S.dirtyKeys(store), [], "the successful retry must clear the ledger");
});

// ── FAILURE + RETRY (AC3) ───────────────────────────────────────────────────────────────────

test("a producer failure writes no rows, records the dirty ledger, and never reads as an empty graph", (t) => {
  const { root, store } = created(t);

  const failed = S.ingestSource(store, {
    sourceKey: REPORT_FIXTURE_KEY,
    sourceFingerprint: REPORT_FIXTURE_FINGERPRINT,
    produce: () => {
      throw new Error("report.json is unreadable (simulated)");
    },
    at: "2026-12-28T00:00:07.000Z",
  });
  assert.equal(failed.state, "failed", "a throwing producer is a FAILED ingest");
  assert.equal(failed.record?.outcome, "failed", "the failure must be journalled");
  assert.equal(store.failures.length, 1);
  assert.equal(store.failures[0].retryable, true, "an unreadable source is retryable");
  assert.deepEqual(S.dirtyKeys(store).map((key) => key.nodeId), [null], "a first-ingest failure carries a SOURCE-level dirty key");
  assert.equal(S.storeReadings(store).nodeCount, 0, "a failed ingest must not write nodes");

  // The document NAMES the failure: it may not claim "nothing unknown" or "full coverage".
  const snapshot = S.snapshotDocument(store);
  assert.equal(snapshot.state, "ok", "a valid document that records the failure is expected");
  assert.equal(snapshot.document.unknown.state, "recorded");
  assert.ok(snapshot.document.unknown.items.some((item) => item.aspect.includes(REPORT_FIXTURE_KEY)), "the unknown ledger must name the failed source");
  assert.notEqual(snapshot.document.coverage.state, "full", "a store with a failed source may not claim full coverage");

  // The failure survives a restart (retry state is persisted, not in-memory).
  S.writeGraphStore(root, store, "2026-12-28T00:00:08.000Z");
  const reopened = S.readGraphStore(root);
  assert.equal(reopened.state, "ok");
  assert.equal(reopened.store.failures.length, 1, "the failure ledger must survive a restart");
  assert.equal(S.dirtyKeys(reopened.store).length, 1, "the dirty ledger must survive a restart");

  // A retry applies and clears.
  const retried = S.retryDirtySources(store, {
    resolve: () => ({ sourceFingerprint: REPORT_FIXTURE_FINGERPRINT, slice: reportSlice() }),
    at: "2026-12-28T00:00:09.000Z",
  });
  assert.equal(retried.attempts[0]?.state, "applied");
  assert.deepEqual(retried.dirtyAfter, []);
  assert.ok(S.storeReadings(store).nodeCount > 0);

  // …and the DOCUMENT recovers with it: the failure stays in the journal as history, but coverage is
  // full again and the unknown ledger no longer reports it. (A coverage derived from the failure
  // HISTORY would read "partial" forever — a healthy store describing itself as degraded.)
  const recovered = S.snapshotDocument(store);
  assert.equal(recovered.state, "ok");
  assert.equal(recovered.document.coverage.state, "full", `coverage after a successful retry: ${JSON.stringify(recovered.document.coverage)}`);
  assert.ok(
    !recovered.document.unknown.items.some((item) => item.aspect.includes(REPORT_FIXTURE_KEY)),
    "a RECOVERED source must not linger in the unknown ledger",
  );
  assert.equal(store.failures.length, 1, "the failure row stays in the journal (history is not erased, it is just no longer pending)");
});

test("a retry that cannot resolve keeps the dirty key and increments attempts", (t) => {
  const { store } = created(t);
  S.markAbsentSourcesDirty(store, [], { at: "2026-12-28T00:00:10.000Z" });
  const seeded = ingestReport(store);
  assert.equal(seeded.state, "applied");
  S.markAbsentSourcesDirty(store, [], { at: "2026-12-28T00:00:11.000Z" });
  const before = S.dirtyKeys(store).length;
  assert.ok(before > 0);

  const unresolved = S.retryDirtySources(store, { resolve: () => null, at: "2026-12-28T00:00:12.000Z" });
  assert.equal(unresolved.attempts[0]?.state, "unresolved");
  assert.equal(S.dirtyKeys(store).length, before, "an unresolved retry must NOT drop the keys");
  for (const key of S.dirtyKeys(store)) {
    assert.ok(key.attempts >= 2, `key ${key.sourceKey}/${key.nodeId} should have attempts >= 2, got ${key.attempts}`);
  }
});

// ── RESTART (AC4) ───────────────────────────────────────────────────────────────────────────

test("a restart returns the PERSISTED graph id and the same evidence refs", (t) => {
  const graphId = "graph:re-rooted-for-the-test";
  const { root, store } = created(t, { graphId });
  assert.equal(ingestReport(store).state, "applied");
  const written = S.writeGraphStore(root, store, "2026-12-28T00:00:13.000Z");

  // Mutate the in-memory copy after the write: a read that returns memory instead of disk would show it.
  const nodeCountOnDisk = S.storeReadings(store).nodeCount;
  store.nodes["task:phantom"] = {
    id: "task:phantom",
    kind: "task",
    label: "phantom",
    attrs: { title: "phantom", status: "ready" },
    evidenceRefs: [],
    temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "never written to disk" },
  };

  const reading = S.readGraphStore(root);
  assert.equal(reading.state, "ok");
  assert.equal(reading.store.graphId, graphId, "the PERSISTED graph id must be read back verbatim");
  assert.notEqual(reading.derivedGraphId, graphId, "the default id must differ here — otherwise this test could not distinguish a read from a recompute");
  assert.equal(S.storeReadings(reading.store).nodeCount, nodeCountOnDisk, "the read must come from disk, not from the mutated in-memory copy");
  assert.equal(reading.store.nodes["task:phantom"], undefined);

  const before = Object.values(store.relations).find((relation) => relation.evidenceRefs.length > 0);
  assert.ok(before, "the fixture must produce a relation with evidence");
  assert.deepEqual(reading.store.relations[before.id].evidenceRefs, before.evidenceRefs, "evidence refs must survive the restart byte-for-byte");

  // Deterministic bytes: the file is a function of the store, not of the process.
  assert.equal(S.serializeGraphStore(reading.store), fs.readFileSync(written.filePath, "utf8"));
  assert.equal(reading.migratedFrom, null, "a current-version store must not report a migration");
});

// ── CORRUPTION / UNKNOWN VERSION (DoD) ─────────────────────────────────────────────────────

test("a store the module cannot read is `not-evaluated` — never an empty graph", (t) => {
  const { root, store } = created(t);
  assert.equal(ingestReport(store).state, "applied");
  S.writeGraphStore(root, store, "2026-12-28T00:00:14.000Z");
  const filePath = S.storeFileFor(root);
  const good = fs.readFileSync(filePath, "utf8");
  const goodObject = JSON.parse(good);

  const cases = [
    {
      name: "truncated JSON",
      write: () => good.slice(0, Math.floor(good.length / 2)),
      state: "unreadable",
      code: "STORE_FILE_NOT_JSON",
    },
    {
      name: "an array instead of an object",
      write: () => "[]",
      state: "unreadable",
      code: "STORE_NOT_OBJECT",
    },
    {
      name: "the relations map removed",
      write: () => {
        const file = JSON.parse(good);
        delete file.relations;
        return JSON.stringify(file, null, 2);
      },
      state: "unreadable",
      code: "STORE_FIELD_MISSING",
    },
    {
      name: "an unregistered node kind",
      write: () => {
        const file = JSON.parse(good);
        const id = Object.keys(file.nodes)[0];
        file.nodes[id] = { ...file.nodes[id], kind: "concept" };
        return JSON.stringify(file, null, 2);
      },
      state: "unreadable",
      code: "STORE_NODE_INVALID",
    },
    {
      name: "a node whose map key disagrees with its id",
      write: () => {
        const file = JSON.parse(good);
        const id = Object.keys(file.nodes)[0];
        file.nodes["task:elsewhere"] = file.nodes[id];
        delete file.nodes[id];
        return JSON.stringify(file, null, 2);
      },
      state: "unreadable",
      code: "STORE_NODE_INVALID",
    },
    {
      name: "an unknown store schema version",
      write: () => {
        const file = JSON.parse(good);
        file.storeSchemaVersion = "quay-pec-graph-store/v99";
        return JSON.stringify(file, null, 2);
      },
      state: "unsupported-version",
      code: "STORE_VERSION_UNSUPPORTED",
    },
    {
      name: "a different contract version",
      write: () => {
        const file = JSON.parse(good);
        file.contractVersion = "quay-pec-graph/v0";
        return JSON.stringify(file, null, 2);
      },
      state: "contract-mismatch",
      code: "STORE_CONTRACT_MISMATCH",
    },
  ];

  for (const testCase of cases) {
    fs.writeFileSync(filePath, testCase.write(), "utf8");
    const reading = S.readGraphStore(root);
    assert.equal(reading.state, testCase.state, `${testCase.name}: state=${reading.state} (expected ${testCase.state})`);
    assert.ok(
      reading.issues.some((issue) => issue.code === testCase.code),
      `${testCase.name}: expected issue ${testCase.code}, got ${reading.issues.map((issue) => issue.code).join(",") || "(none)"}`,
    );
    const snapshot = S.snapshotDocument(reading);
    assert.equal(snapshot.state, "not-evaluated", `${testCase.name}: an unreadable store must NOT project a document`);
    assert.equal(reading.store, null, `${testCase.name}: no store may be handed back`);
  }

  // A GOOD file is still readable afterwards (the failures above were the file's, not the reader's).
  fs.writeFileSync(filePath, good, "utf8");
  assert.equal(S.readGraphStore(root).state, "ok");
});

test("an unknown store version becomes readable ONLY through a registered migration", (t) => {
  const { root, store } = created(t);
  assert.equal(ingestReport(store).state, "applied");
  S.writeGraphStore(root, store, "2026-12-28T00:00:15.000Z");
  const filePath = S.storeFileFor(root);
  const futureFile = JSON.parse(fs.readFileSync(filePath, "utf8"));
  futureFile.storeSchemaVersion = "quay-pec-graph-store/v99";
  fs.writeFileSync(filePath, JSON.stringify(futureFile, null, 2), "utf8");

  // No registered step ⇒ refuse (the registry is EMPTY at v1 — see STORE_MIGRATIONS).
  assert.equal(S.STORE_MIGRATIONS.length, 0, "this assertion documents the v1 status: no production migration exists yet");
  const refused = S.readGraphStore(root);
  assert.equal(refused.state, "unsupported-version");
  assert.match(refused.reason, /v99/, "the refusal must name the version it could not read");

  // An injected step proves the chain executes, and reports what it upgraded from.
  const applied = S.readGraphStore(root, {
    migrations: [
      {
        from: "quay-pec-graph-store/v99",
        to: S.GRAPH_STORE_SCHEMA_VERSION,
        describe: "test-injected identity upgrade",
        migrate: (file) => ({ ok: true, file: { ...file, storeSchemaVersion: S.GRAPH_STORE_SCHEMA_VERSION } }),
      },
    ],
  });
  assert.equal(applied.state, "ok");
  assert.equal(applied.migratedFrom, "quay-pec-graph-store/v99");

  // A migration that REFUSES surfaces its own reason instead of a generic message.
  const refusing = S.readGraphStore(root, {
    migrations: [
      {
        from: "quay-pec-graph-store/v99",
        to: S.GRAPH_STORE_SCHEMA_VERSION,
        describe: "test-injected refusal",
        migrate: () => ({ ok: false, reason: "this store cannot be upgraded without a backfill" }),
      },
    ],
  });
  assert.equal(refusing.state, "unsupported-version");
  assert.match(refusing.reason, /backfill/);
});

// ── REAL CARRIERS (DoD: a real data slice, real readings) ───────────────────────────────────

const PLANTUML_RUN_ID = "run-20261227T232252Z-a03121";
const PLANTUML_REPORT = path.join(
  process.env.PLANTUML_JS_ROOT || "/home/yale/work/plantuml-js",
  ".quay",
  "task-history-reports",
  PLANTUML_RUN_ID,
  "report.json",
);

test("the real plantuml-js report plus a real quay task ingest into a valid, idempotent graph", (t) => {
  if (!fs.existsSync(PLANTUML_REPORT)) {
    t.skip(`no real report at ${PLANTUML_REPORT} on this machine`);
    return;
  }
  const rawReport = fs.readFileSync(PLANTUML_REPORT, "utf8");
  const report = JSON.parse(rawReport);
  const taskPath = path.join(import.meta.dirname, "..", "..", "tasks", "PEC-003.md");
  const taskText = fs.readFileSync(taskPath, "utf8");

  const { store } = created(t, { workspaceScope: "workspace:plantuml-js" });
  const reportIngest = S.ingestSource(store, {
    sourceKey: `task-history-report:${PLANTUML_RUN_ID}`,
    sourceFingerprint: S.fingerprintOfText(rawReport),
    produce: () => S.sliceFromTaskHistoryReport({ report, reportRunId: PLANTUML_RUN_ID, workspaceScope: "workspace:plantuml-js" }),
    at: "2026-12-28T00:00:16.000Z",
  });
  assert.equal(reportIngest.state, "applied", `real report ingest → ${reportIngest.state}: ${reportIngest.reason}`);
  const taskIngest = S.ingestSlice(store, {
    sourceKey: "task-file:tasks/PEC-003.md",
    sourceFingerprint: S.fingerprintOfText(taskText),
    slice: S.sliceFromTaskFile({ text: taskText, filePath: "tasks/PEC-003.md" }),
    at: "2026-12-28T00:00:17.000Z",
  });
  assert.equal(taskIngest.state, "applied", `real task ingest → ${taskIngest.state}: ${taskIngest.reason}`);

  const readings = S.storeReadings(store);
  // The readings the task's Evidence quotes; pinned loosely (>=) so report growth does not break it
  // while an EMPTY or collapsed graph does.
  assert.ok(readings.nodeCount >= report.themes.length + report.taskSemantics.length, `nodes=${readings.nodeCount}`);
  assert.ok(readings.relationCount >= report.developments.length, `relations=${readings.relationCount}`);
  assert.equal(readings.dirtyCount, 0, "the real carriers ingest cleanly (any dirty key here is a defect)");

  const snapshot = S.snapshotDocument(store);
  assert.equal(snapshot.state, "ok", `real slice does not project: ${snapshot.state === "ok" ? "" : snapshot.reason}`);
  assert.equal(G.validateGraphDocument(snapshot.document).ok, true);
  assert.ok(
    snapshot.document.nodes.some((node) => node.id === "task:PEC-003"),
    "the real quay task must appear as a node",
  );

  // The task node carries a re-readable evidence ref (a citation, not a label).
  const taskNode = snapshot.document.nodes.find((node) => node.id === "task:PEC-003");
  assert.equal(taskNode.evidenceRefs.length, 1);
  assert.match(taskNode.evidenceRefs[0].locator, /^task:PEC-003#Acceptance Criteria@L\d+-L\d+$/);
  assert.match(taskNode.evidenceRefs[0].excerptHash, /^sha256:[a-f0-9]{64}$/);

  // Re-ingesting the unchanged real report does not even re-derive it.
  const again = S.ingestSource(store, {
    sourceKey: `task-history-report:${PLANTUML_RUN_ID}`,
    sourceFingerprint: S.fingerprintOfText(rawReport),
    produce: () => {
      throw new Error("the store must not re-derive an unchanged source");
    },
    at: "2026-12-28T00:00:18.000Z",
  });
  assert.equal(again.state, "unchanged");
  assert.equal(S.storeReadings(store).nodeCount, readings.nodeCount);
});

// ── AC4 / the `no-external-backend` judgement must still be able to turn RED ──────────────────
//
// The arms used to decide by comparing each specifier against a literal path table, which encoded
// the directory layout: moving the store one folder deeper (`4fafa8377`) made the repo's OWN kernel
// neighbours read as an "external backend". The judgement now resolves each specifier. That change
// is only worth anything if the judgement can still say NO — these two controls are the negative
// arms that the resolution-based rule must keep biting on.

test("the import-boundary judge refuses a real external backend (a bare package specifier)", () => {
  const filePath = path.join(REPO_ROOT, "packages/quay/src/semantic/graph/graph-store.ts");
  const verdict = judgeImportBoundary({
    code: stripComments('import neo4j from "neo4j-driver";'),
    filePath,
    repoRoot: REPO_ROOT,
  });
  assert.equal(verdict.state, "fail", "a bare package specifier is outside the repo by construction");
  assert.equal(verdict.problems.length, 1);
  assert.match(verdict.problems[0], /neo4j-driver/, "the refusal must NAME the offending specifier");
});

test("the import-boundary judge refuses a relative specifier that leaves the repo", () => {
  const filePath = path.join(REPO_ROOT, "packages/quay/src/semantic/graph/graph-store.ts");
  const verdict = judgeImportBoundary({
    code: stripComments('import x from "../../../../outside/x.ts";'),
    filePath,
    repoRoot: REPO_ROOT,
  });
  assert.equal(verdict.state, "fail", "a path that is not an in-repo file is not a neighbour");
  assert.equal(verdict.problems.length, 1);
  assert.match(verdict.problems[0], /outside\/x\.ts/);
});
