// @test-group product
// pec-history-query.test.mjs — PEC-005: snapshots and time/theme/relation queries over the graph store.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// A history query is easy to make *look* right: return the current graph and call it "as of
// yesterday" and nobody notices until they rely on it. The properties below are the ones that fail
// silently when they are wrong, so each one is asserted against the real modules
// (`history-query.ts` over a store built by `graph-store.ts`), on the fixture the AC checker also
// uses — `scripts/analysis/pec-003-005-graph-history.mjs` — so this file and the `pec-005` arms judge
// the SAME data:
//   1. the same store + the same cutoff give the same set, twice (replay);
//   2. a cutoff BEFORE a later ingest hides what was not known yet and NAMES it (`unobserved`);
//   3. a row with no instant is in the `unknown` ledger with a reason — never on a made-up date;
//   4. a range, a theme and a relation kind compose, and every answer carries coverage/excluded/
//      per-precision counts that add up;
//   5. a day-wide claim that straddles the window is `undecided-precision`, not "in" and not "out";
//   6. an ingest appended later does not change an earlier snapshot;
//   7. a snapshot references ids, so a pruned body is `body-not-retained` — not silently gone and not
//      resurrected;
//   8. a malformed query is REFUSED rather than answered as if the field were absent.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC2 (as-of replayable; untimed rows in `unknown`, no fabricated dates)
//        → "the same cutoff answers identically twice" + "a cutoff before a later ingest hides what
//          was not yet known" + "an untimed row is in the unknown ledger, never on a date"
//   AC3 (range + theme + relation-kind compose; coverage/excluded/datePrecision returned)
//        → "a range, a theme and a relation kind compose" + "counts add up" + "a day-wide claim
//          straddling the boundary is undecided" + "the range can be read on the observed clock"
//   AC4 (snapshots reference instead of copying; no external graph database)
//        → "the snapshot index carries ids, not bodies" + "a pruned body is named, not resurrected"
//          + "a store read off disk is queried, and an unreadable one is refused"
//   Plan 5 (new events only change later snapshots)
//        → "an ingest appended later leaves the earlier snapshot untouched"
//   DoD 1 (this file) + DoD 2 (the live-sample readings live in the checker's `pec-005:live-sample`)
//
// Run: scripts/test.sh plugin/test/pec-history-query.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as H from "../../packages/quay/src/semantic/graph/history-query.ts";
import {
  REPO_ROOT,
  REPORT_FIXTURE,
  REPORT_FIXTURE_FINGERPRINT,
  REPORT_FIXTURE_KEY,
  REPORT_FIXTURE_RUN_ID,
  TASK_FIXTURE_TEXT,
  historyFixtureStore,
  ingestFixtureTaskInto,
  judgeImportBoundary,
  reportOnlyStore,
  stripComments,
  themeReportFixture,
} from "../../scripts/analysis/pec-003-005-graph-history.mjs";

// ── HARNESS ────────────────────────────────────────────────────────────────────────────────────

const CUTOFF_AFTER_REPORT = "2026-12-28T00:00:01.500Z"; // after the report ingest, before the task file
const REPORT_OBSERVED_AT = "2026-12-28T00:00:01.000Z";
const TASK_OBSERVED_AT = "2026-12-28T00:00:02.000Z";

/** Ids only — the comparison a replay assertion needs, without the readings that legitimately move
 *  with the store (journal length, current file digest). */
const idSet = (result) => ({
  nodes: result.rows.nodes.map((row) => row.id).sort(),
  relations: result.rows.relations.map((row) => row.id).sort(),
  unknown: result.unknown.items.map((item) => `${item.kind}|${item.id}|${item.aspect}`).sort(),
  excluded: result.excluded.map((row) => `${row.kind}|${row.id}|${row.rowState}`).sort(),
});

const bucketOf = (result) => {
  const buckets = new Map();
  for (const row of result.rows.nodes) buckets.set(row.id, "row");
  for (const row of result.rows.relations) buckets.set(row.id, "row");
  for (const item of result.unknown.items) buckets.set(item.id, `unknown:${item.aspect}`);
  for (const row of result.excluded) buckets.set(row.id, row.rowState);
  return buckets;
};

const totalPrecision = (counts) => Object.values(counts).reduce((sum, value) => sum + value, 0);

// ── AC2: replay ───────────────────────────────────────────────────────────────────────────────

test("the same cutoff answers identically twice — including across a store round-trip", () => {
  const { store } = historyFixtureStore("history-test-replay");
  const first = H.queryHistory(store, { asOf: CUTOFF_AFTER_REPORT });
  const second = H.queryHistory(JSON.parse(JSON.stringify(store)), { asOf: CUTOFF_AFTER_REPORT });
  assert.equal(first.state, "ok");
  assert.equal(second.state, "ok");
  assert.deepEqual(idSet(first), idSet(second), "the query is not a function of (store, query) — a rerun moved rows");
  assert.deepEqual(first.rows, second.rows);
  assert.equal(first.snapshot.snapshotId, second.snapshot.snapshotId);
  assert.equal(first.snapshot.at, CUTOFF_AFTER_REPORT);
  assert.equal(first.snapshot.entryCount, 1, "the cutoff must select exactly the first ingest entry");
});

test("a cutoff before a later ingest hides what was not yet known, and names it", () => {
  const { store } = historyFixtureStore("history-test-cutoff");
  const early = H.queryHistory(store, { asOf: CUTOFF_AFTER_REPORT, includeUnknown: true });
  const latest = H.queryHistory(store, { includeUnknown: true });

  const taskOnly = latest.rows.nodes.filter((row) => row.id === "task:fixture-task").map((row) => row.id);
  assert.deepEqual(taskOnly, ["task:fixture-task"], "the fixture task node should be in the store");
  assert.ok(!early.rows.nodes.some((row) => row.id === "task:fixture-task"), "a row observed after the cutoff appeared in an as-of result");

  const unobserved = early.excluded.filter((row) => row.rowState === "unobserved");
  assert.ok(unobserved.length >= 1, "the row the cutoff could not see is not named as `unobserved`");
  assert.ok(
    unobserved.some((row) => /after asOf/.test(row.reason)),
    "the refusal reason does not say the row was observed after the cutoff",
  );
  for (const row of early.rows.nodes) {
    assert.ok(row.observedAt === null || row.observedAt <= CUTOFF_AFTER_REPORT, `${row.id} is dated ${row.observedAt}, after the cutoff`);
  }
  assert.ok(latest.readings.nodeCount > early.readings.nodeCount, "the later store does not have more visible rows than the early cutoff");
});

// ── AC2: unknown, never fabricated ────────────────────────────────────────────────────────────

test("an untimed row is in the unknown ledger with a reason, never on a date", () => {
  const { store } = historyFixtureStore("history-test-unknown");
  const untimedNodes = Object.values(store.nodes).filter((node) => node.temporal.datePrecision === "unknown").map((node) => node.id);
  const untimedRelations = Object.values(store.relations).filter((relation) => relation.datePrecision === "unknown").map((relation) => relation.id);
  assert.ok(untimedNodes.length > 0, "the fixture carries no untimed node — the assertion would be vacuous");

  const strict = H.queryHistory(store, {});
  for (const id of untimedNodes) {
    assert.ok(!strict.rows.nodes.some((row) => row.id === id), `untimed node ${id} was returned as a dated row`);
    const item = strict.unknown.items.find((entry) => entry.id === id);
    assert.ok(item, `untimed node ${id} is missing from the unknown ledger`);
    assert.equal(item.aspect, "event-time");
    assert.ok(item.reason.trim().length > 0, `unknown item for ${id} carries no reason`);
  }
  for (const id of untimedRelations) {
    assert.ok(strict.unknown.items.some((entry) => entry.kind === "relation" && entry.id === id), `untimed relation ${id} is not in the ledger`);
  }
  assert.equal(strict.unknown.state, "recorded");
  assert.equal(strict.coverage.state, "partial", "an answer with untimed rows is not full coverage");

  // Every returned row carries its own literal, byte for byte — no interpolated instant.
  for (const row of strict.rows.nodes) {
    const node = store.nodes[row.id];
    assert.equal(row.eventAt, node.temporal.at, `${row.id} reports an eventAt the node does not carry`);
    assert.equal(row.datePrecision, node.temporal.datePrecision);
  }

  // The flag lists them; it must not change the ledger.
  const loose = H.queryHistory(store, { includeUnknown: true });
  for (const id of untimedNodes) assert.ok(loose.rows.nodes.some((row) => row.id === id), `includeUnknown:true did not list ${id}`);
  assert.equal(loose.unknown.items.length, strict.unknown.items.length, "includeUnknown changed the unknown ledger itself");
  assert.equal(loose.coverage.state, strict.coverage.state, "listing untimed rows must not upgrade the coverage claim");
});

// ── AC3: composition + the envelope ──────────────────────────────────────────────────────────

test("a range, a theme and a relation kind compose, and every answer carries the envelope", () => {
  const { store } = historyFixtureStore("history-test-compose");
  const window = { from: "2026-12-27T10:30:00.000Z", to: "2026-12-27T12:00:00.000Z" };
  const base = H.queryHistory(store, {});
  const ranged = H.queryHistory(store, window);
  const themed = H.queryHistory(store, { themeId: "theme-aaaaaaaaaaaa" });
  const kinded = H.queryHistory(store, { relationKind: "belongs_to" });
  const combined = H.queryHistory(store, { ...window, themeId: "theme-aaaaaaaaaaaa", relationKind: "belongs_to" });

  for (const result of [base, ranged, themed, kinded, combined]) {
    assert.equal(result.state, "ok", result.reason ?? "query refused");
    assert.ok(G.COVERAGE_STATES.includes(result.coverage.state), `coverage.state ${result.coverage.state} is not a contract coverage word`);
    assert.ok(Array.isArray(result.excluded));
    assert.equal(totalPrecision(result.datePrecision.nodes), result.rows.nodes.length, "the node precision histogram does not add up to the rows returned");
    assert.equal(totalPrecision(result.datePrecision.relations), result.rows.relations.length, "the relation precision histogram does not add up");
    assert.equal(result.excluded.length, result.readings.excludedCount);
  }

  const ids = (result, frame) => result.rows[frame].map((row) => row.id);
  const subset = (small, big) => small.every((id) => big.includes(id));
  assert.ok(subset(ids(ranged, "nodes"), ids(base, "nodes")), "the window returned a node the unfiltered query did not");
  assert.ok(subset(ids(themed, "nodes"), ids(base, "nodes")), "the theme returned a node the unfiltered query did not");
  assert.ok(subset(ids(kinded, "relations"), ids(base, "relations")), "the kind filter returned a relation the unfiltered query did not");
  assert.ok(subset(ids(combined, "nodes"), ids(themed, "nodes")), "combining is not an intersection (theme)");
  assert.ok(subset(ids(combined, "relations"), ids(kinded, "relations")), "combining is not an intersection (kind)");

  // Composition verified against the STORE, not against another query's output.
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  for (const row of combined.rows.relations) {
    assert.equal(row.kind, "belongs_to");
    if (row.datePrecision !== "unknown") {
      const at = Date.parse(row.eventAt);
      assert.ok(at >= from && at <= to, `${row.id} is outside the window: ${row.eventAt}`);
    }
  }
  assert.ok(ranged.readings.outOfRangeCount > 0, "the window excluded nothing as out-of-range — it is not narrowing");
  assert.ok(combined.readings.nodeCount < themed.readings.nodeCount, "composing the window with the theme did not narrow the answer");
});

test("a day-wide claim straddling the window boundary is undecided — neither in nor out", () => {
  // The real adapter derives precision from the literal, so a bare date becomes a day-wide claim.
  const report = themeReportFixture((copy) => {
    copy.taskSemantics[0].lastEventAt = "2026-12-27";
  });
  const { store } = reportOnlyStore(report, "pec005-test-precision");
  const dayNode = Object.values(store.nodes).find((node) => node.temporal.datePrecision === "day");
  assert.ok(dayNode, "the mutated report produced no day-precision node");

  const midDay = H.queryHistory(store, { from: "2026-12-27T12:00:00.000Z", to: "2026-12-27T18:00:00.000Z" });
  assert.ok(!midDay.rows.nodes.some((row) => row.id === dayNode.id), "a day-wide row was placed inside a window it may not fall in");
  const undecided = midDay.excluded.find((row) => row.id === dayNode.id);
  assert.ok(undecided, "the straddling row was not reported at all — undecided must be a named state");
  assert.equal(undecided.rowState, "undecided-precision");
  assert.match(undecided.reason, /precision|straddl/i);
  assert.equal(midDay.readings.undecidedCount, midDay.excluded.filter((row) => row.rowState === "undecided-precision").length);

  const wholeDay = H.queryHistory(store, { from: "2026-12-27", to: "2026-12-27" });
  assert.ok(wholeDay.rows.nodes.some((row) => row.id === dayNode.id), "a day-wide window must include a day-wide row");
  const exact = H.queryHistory(store, { from: "2026-12-27T00:00:00.000Z", to: "2026-12-27T23:59:59.999Z" });
  assert.ok(exact.rows.nodes.some((row) => row.id === dayNode.id), "a millisecond window covering the whole day must include the day-wide row");
});

test("the range can be read on the observed clock, which places rows with no event time", () => {
  const { store } = historyFixtureStore("history-test-observed");
  const observed = H.queryHistory(store, { clock: "observed", from: "2026-12-28T00:00:01.500Z", to: "2026-12-28T00:00:03.000Z" });
  assert.equal(observed.state, "ok");
  assert.equal(observed.query.clock, "observed");
  // Nothing was ingested in that observed window except the fixture task file.
  assert.ok(observed.rows.nodes.some((row) => row.id === "task:fixture-task"), "the observed-clock window missed the row ingested inside it");
  for (const row of observed.rows.nodes) {
    if (row.observedAt !== null) assert.ok(row.observedAt >= "2026-12-28T00:00:01.500Z" && row.observedAt <= "2026-12-28T00:00:03.000Z");
  }
  const eventClock = H.queryHistory(store, { from: "2026-12-28T00:00:01.500Z", to: "2026-12-28T00:00:03.000Z" });
  assert.notDeepEqual(idSet(observed).nodes, idSet(eventClock).nodes, "the two clocks returned the same rows — the clock parameter is inert");

  // An untimed row inside the observed window is a ROW here, not an unknown: the observed clock does
  // place it. It must still be counted as untimed in the precision histogram.
  const untimedInside = observed.rows.nodes.filter((row) => row.datePrecision === "unknown");
  assert.ok(untimedInside.length > 0, "no untimed row fell inside the observed window — the contrast is untested");
  assert.equal(observed.datePrecision.nodes.unknown, untimedInside.length);
});

// ── Plan 5: new events only change later snapshots ───────────────────────────────────────────

test("an ingest appended later leaves the earlier snapshot — and its rows — untouched", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pec005-new-events-"));
  try {
    const created = S.createGraphStore({ root, workspaceScope: "workspace:new-events-test", at: "2026-12-28T00:00:00.000Z" });
    assert.equal(created.state, "created");
    const store = created.store;
    const report = S.ingestSlice(store, {
      sourceKey: REPORT_FIXTURE_KEY,
      sourceFingerprint: REPORT_FIXTURE_FINGERPRINT,
      slice: S.sliceFromTaskHistoryReport({ report: REPORT_FIXTURE, reportRunId: REPORT_FIXTURE_RUN_ID }),
      at: REPORT_OBSERVED_AT,
    });
    assert.equal(report.state, "applied");

    const before = H.snapshotAt(store, CUTOFF_AFTER_REPORT);
    const beforeQuery = H.queryHistory(store, { asOf: CUTOFF_AFTER_REPORT });
    assert.equal(before.state, "ok");
    assert.equal(before.snapshot.counts.entryCount, 1);

    const task = ingestFixtureTaskInto(store, TASK_OBSERVED_AT);
    assert.equal(task.state, "applied");

    const after = H.snapshotAt(store, CUTOFF_AFTER_REPORT);
    assert.equal(after.state, "ok");
    assert.equal(after.snapshot.snapshotId, before.snapshot.snapshotId, "a later ingest moved the earlier snapshot id");
    assert.deepEqual(after.snapshot.entries, before.snapshot.entries, "a later ingest changed the earlier snapshot's prefix");

    const afterQuery = H.queryHistory(store, { asOf: CUTOFF_AFTER_REPORT });
    assert.deepEqual(afterQuery.rows, beforeQuery.rows, "a later ingest changed the rows an earlier as-of query returns");
    // …and ids the earlier answer already classified must keep their classification.
    const beforeBuckets = bucketOf(beforeQuery);
    const afterBuckets = bucketOf(afterQuery);
    const moved = [...beforeBuckets.entries()].filter(([id, bucket]) => afterBuckets.has(id) && afterBuckets.get(id) !== bucket);
    assert.deepEqual(moved, [], "a later ingest re-classified an already-known row");

    // The new snapshot must differ, or the comparison above proves nothing.
    const latest = H.snapshotAt(store);
    assert.equal(latest.state, "ok");
    assert.notEqual(latest.snapshot.snapshotId, after.snapshot.snapshotId, "the latest snapshot did not move after an ingest");
    assert.equal(latest.snapshot.counts.entryCount, after.snapshot.counts.entryCount + 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── AC4: reference not copy ─────────────────────────────────────────────────────────────────

test("the snapshot index carries ids and journal metadata, not node bodies", () => {
  const { store } = reportOnlyStore(REPORT_FIXTURE, "pec005-test-index");
  const index = H.buildSnapshotIndex(store);
  assert.equal(index.state, "ok");
  const serialized = JSON.stringify(index);
  for (const literal of ["Task one", "Task two", "Theme one", "first theme", "fixture"]) {
    assert.ok(!serialized.includes(literal), `the snapshot index contains node text ${JSON.stringify(literal)} — it copied a body`);
  }
  for (const field of ["attrs", "evidenceRefs", "excerptHash"]) {
    assert.ok(!serialized.includes(field), `the snapshot index carries the row field ${field}`);
  }
  assert.equal(index.entries.length, store.ingests.length);
  for (const entry of index.entries) {
    assert.deepEqual(
      Object.keys(entry).sort(),
      ["at", "ingestId", "nodeIds", "ordinal", "outcome", "relationIds", "removedNodeIds", "removedRelationIds", "sourceKey"],
      "a snapshot entry carries a field that is not a reference",
    );
  }
  assert.ok(index.entries.some((entry) => entry.nodeIds.length > 0), "the index references no node id");
  assert.equal(index.graphVersion.graphId, store.graphId);
  assert.ok(index.graphVersion.prefixDigest.startsWith("sha256:"));
});

test("a pruned body is named as body-not-retained — never resurrected, never silently dropped", () => {
  const shrunk = themeReportFixture((copy) => {
    copy.themes = copy.themes.filter((theme) => theme.id !== "theme-beta");
    copy.taskSemantics = copy.taskSemantics.filter((task) => task.taskId !== "task-gamma");
    copy.developments = copy.developments.filter((development) => development.taskId !== "task-gamma");
  });
  const { store } = reportOnlyStore(themeReportFixture(), "pec005-test-prune");
  // The full report DOES carry theme-beta; the shrunk one does not, so re-ingesting prunes it.
  assert.ok(store.nodes["theme:theme-beta"], "the full report did not produce theme-beta — the prune would be vacuous");
  const pruned = S.ingestSlice(store, {
    sourceKey: "task-history-report:pec005-test-prune",
    sourceFingerprint: S.fingerprintOfText(JSON.stringify(shrunk)),
    slice: S.sliceFromTaskHistoryReport({ report: shrunk, reportRunId: "pec005-test-prune" }),
    at: "2026-12-28T00:00:03.000Z",
  });
  assert.equal(pruned.state, "applied");
  assert.equal(store.nodes["theme:theme-beta"], undefined, "the node was not pruned — the journal has nothing to report");

  const journalEntry = store.ingests.at(-1);
  assert.ok(Array.isArray(journalEntry.removedNodeIds) && journalEntry.removedNodeIds.includes("theme:theme-beta"), "the pruning ingest journaled no removal");
  assert.ok(Array.isArray(journalEntry.removedRelationIds));

  // At a cutoff BEFORE the prune, the row existed — and its body is gone, which must be said.
  const beforePrune = H.queryHistory(store, { asOf: "2026-12-28T00:00:02.500Z" });
  assert.equal(beforePrune.state, "ok");
  assert.ok(!beforePrune.rows.nodes.some((row) => row.id === "theme:theme-beta"), "a pruned body was resurrected as a row");
  const retained = beforePrune.excluded.find((row) => row.id === "theme:theme-beta");
  assert.ok(retained, "a row that existed at the cutoff and lost its body is reported as neither a row nor an exclusion");
  assert.equal(retained.rowState, "body-not-retained");
  assert.match(retained.reason, /reference|copy|body/i);

  // AFTER the prune the same row is simply not there any more: `unobserved` is the right word, and
  // the two states are distinguishable (the difference is the reason a snapshot may not copy).
  const afterPrune = H.queryHistory(store, { asOf: "2026-12-28T00:00:03.500Z" });
  const withdrawn = afterPrune.excluded.find((row) => row.id === "theme:theme-beta");
  assert.ok(withdrawn, "the withdrawal disappeared from the record instead of being classified");
  assert.equal(withdrawn.rowState, "unobserved");
});

test("a store read off disk answers the same, and an unreadable one is refused — not an empty result", () => {
  const { root, store } = reportOnlyStore(REPORT_FIXTURE, "pec005-test-disk");
  try {
    S.writeGraphStore(root, store, "2026-12-28T00:05:00.000Z");
    const fromDisk = H.queryHistoryFromRoot(root, { asOf: CUTOFF_AFTER_REPORT });
    assert.equal(fromDisk.state, "ok");
    const fromMemory = H.queryHistory(store, { asOf: CUTOFF_AFTER_REPORT });
    assert.deepEqual(idSet(fromDisk), idSet(fromMemory), "the on-disk store answered differently from the in-memory one");

    const filePath = S.storeFileFor(root);
    fs.writeFileSync(filePath, "{ not json", "utf8");
    const broken = H.queryHistoryFromRoot(root, {});
    assert.equal(broken.state, "refused");
    assert.equal(broken.code, "STORE_NOT_READABLE");
    assert.equal(broken.rows.nodes.length, 0);
    assert.equal(broken.coverage.state, "unknown", "an unreadable store must not claim any coverage");
    assert.equal(broken.unknown.state, "not-evaluated");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── refusals: a malformed query is not answered ─────────────────────────────────────────────

test("a malformed query is refused, not answered as if the field were absent", () => {
  const { store } = historyFixtureStore("history-test-refusals");
  const cases = [
    [{ themes: "theme-aaaaaaaaaaaa" }, "QUERY_UNKNOWN_FIELD"],
    [{ asOf: "yesterday" }, "QUERY_AS_OF_INVALID"],
    [{ from: "2026-12-27T12:00:00.000Z", to: "2026-12-27T09:00:00.000Z" }, "QUERY_RANGE_INVERTED"],
    [{ clock: "wall" }, "QUERY_CLOCK_INVALID"],
    [{ themeId: "theme-does-not-exist" }, "QUERY_THEME_UNKNOWN"],
    [{ relationKind: "causes" }, "QUERY_RELATION_KIND_INVALID"],
    [{ nodeKind: "concept" }, "QUERY_NODE_KIND_INVALID"],
    [{ includeUnknown: "yes" }, "QUERY_FLAG_NOT_BOOLEAN"],
    [{ to: "2026-13-40" }, "QUERY_BOUND_INVALID"],
  ];
  for (const [query, code] of cases) {
    const result = H.queryHistory(store, query);
    assert.equal(result.state, "refused", `${JSON.stringify(query)} was answered instead of refused`);
    assert.equal(result.code, code, `${JSON.stringify(query)} was refused with ${result.code}, expected ${code}`);
    assert.equal(result.rows.nodes.length, 0);
    assert.equal(result.coverage.state, "unknown");
    assert.match(result.coverage.note, new RegExp(code));
  }
  // The control: the SAME field spelled correctly is answered, so the refusal is about the spelling.
  const good = H.queryHistory(store, { themeId: "theme-aaaaaaaaaaaa" });
  assert.equal(good.state, "ok");
});

// ── the empty store: "judged, nothing there" is not "we could not look" ─────────────────────

test("a fresh store answers with coverage none and an empty unknown ledger, not 'not evaluated'", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pec005-test-empty-"));
  try {
    const created = S.createGraphStore({ root, workspaceScope: "workspace:empty-test", at: "2026-12-28T00:00:00.000Z" });
    assert.equal(created.state, "created");
    const result = H.queryHistory(created.store, {});
    assert.equal(result.state, "ok");
    assert.equal(result.rows.nodes.length, 0);
    assert.equal(result.rows.relations.length, 0);
    assert.equal(result.coverage.state, "none");
    assert.equal(result.unknown.state, "none-recorded", "an empty store has nothing untimed — that is a claim, not a non-evaluation");
    assert.equal(result.readings.snapshotEntryCount, 0);
    assert.equal(result.snapshot.at, "2026-12-28T00:00:00.000Z");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── AC4 / the `no-external-backend` judgement must be DEPTH-INVARIANT, not literal ────────────
//
// The arms used to compare each specifier against a table of literal paths pinned at their then-
// current relative depth; `4fafa8377` moved these modules one level deeper and the arms reported the
// repo's OWN neighbours as an external backend. The judgement resolves specifiers now, so the same
// set of imported files must pass from any depth — while the same STRINGS at the wrong depth are a
// genuine resolution miss and stay red.

test("the import-boundary judge is depth-invariant: the same import set one level deeper still passes", () => {
  const filePath = path.join(REPO_ROOT, "packages/quay/src/semantic/graph/history-query.ts");
  const code = stripComments(fs.readFileSync(filePath, "utf8"));
  const deeperPath = path.join(path.dirname(filePath), "deeper", "history-query.ts");

  // The same literal specifiers one level deeper resolve to files that do not exist — red, and
  // correctly so: this is a real dangling import, not a layout artefact.
  const naive = judgeImportBoundary({ code, filePath: deeperPath, repoRoot: REPO_ROOT });
  assert.equal(naive.state, "fail", "unadjusted specifiers at a deeper depth do not resolve — that must stay red");

  // The same TARGET FILES, expressed relative to the deeper location: green, because what is judged
  // is where each specifier lands, not how many `..` it happens to spell.
  const shifted = code.replace(/from\s+"(\.\.?\/[^"]+)"/g, (_m, spec) => `from "${spec.startsWith("./") ? `../${spec.slice(2)}` : `../${spec}`}"`);
  const moved = judgeImportBoundary({ code: shifted, filePath: deeperPath, repoRoot: REPO_ROOT });
  assert.equal(moved.state, "pass", `moved judgement should pass, problems: ${moved.problems.join("; ")}`);
  assert.equal(moved.problems.length, 0);
  assert.ok(moved.specifiers.length >= 3, `the scan must keep reading the file (specifiers=${moved.specifiers.length})`);
});
