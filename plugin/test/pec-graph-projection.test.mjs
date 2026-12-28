// @test-group product
// pec-graph-projection.test.mjs — PEC-008: the four projection views over the semantic graph.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// A projection API is easy to make LOOK right: return the store's current contents under four
// headings and nobody notices until a consumer cannot join two views, or reads 「no relations」
// where the truth is 「nobody looked」. The properties below are the ones that fail silently, and
// each is judged against the modules the API actually reads (`graph-store` / `theme-identity` /
// `history-query` / `claim-residual` / `status-assessment`) on the fixtures the checker also uses
// (`scripts/analysis/pec-008-009-projection-scale.mjs`), so this file and the `pec-008` arms judge
// the SAME data:
//   1. all four views answer, and every view carries coverage / unknown / relationCount /
//      relations / datePrecision (0 included);
//   2. a record keeps the store's natural id in every view (timeline ⇄ themes ⇄ relations ⇄
//      residuals) — and a view-local id is rejected;
//   3. an empty relation table reads `unknown` with a reason when nothing was ingested, and
//      `evaluated` 0 when a source was ingested and asserted no edge;
//   4. an unknown event time is NAMED (unknown ledger / datePrecision "unknown"), never invented;
//   5. the cursor walks a view exactly once, and a STALE / invalid / cross-view cursor is refused;
//   6. a closed residual is NOT an accepted one (acceptance needs an explicit act);
//   7. the projection never writes and two runs are byte-identical;
//   8. the CLI answers the same document as the API, and the serve reader says 「not evaluated」
//      instead of 「0 relations」.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC2 (four projections share node/edge identity)
//        → "the same record keeps its id in every view"
//   AC3 (coverage / unknown / 0-relation / date precision; no fabricated relations)
//        → "every view carries the reading contract" + "an empty relation table is a reading"
//          + "an unknown event time is named"
//   AC4 (existing report/UI contract unchanged; Fast Track not blocked) + DoD 3 (API/CLI entry)
//        → "the CLI answers the same document" + "the serve reader says not-evaluated, not zero"
//        (the unchanged-contract half lives in the checker's `pec-008:serve-reader`, which pins the
//          existing exports and route literals — this file only judges the reader's words)
//   DoD 1 (this file) + DoD 2 (real-slice readings live in the checker's `pec-008:live-sample`)
//   Plan 3 (pagination / incremental cursor) → "the cursor walks the view exactly once"
//
// Run: scripts/test.sh plugin/test/pec-graph-projection.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as S from "../../packages/quay/src/semantic/graph-store.ts";
import * as P from "../../packages/quay/src/semantic/graph-projection.ts";
import * as UI from "../../packages/quay/src/serve/report-ui.ts";
import {
  REPO_ROOT,
  bareGraphStore,
  buildProjectionFixtureStore,
  carriesProjectionMetadata,
  cleanupProjectionFixtures,
  closedResidualStore,
  idsAgreeAcrossViews,
  relationReadingIsHonest,
  taskOnlyGraphStore,
  writeIdentityLedger,
} from "../../scripts/analysis/pec-008-009-projection-scale.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(REPO_ROOT, "packages/quay/src/semantic/graph-projection.ts");

after(() => cleanupProjectionFixtures());

function ledgerFor(root) {
  writeIdentityLedger(root, S.readGraphStore(root).store);
}

function walk(root, query) {
  const ids = [];
  let cursor = null;
  let pages = 0;
  for (let guard = 0; guard < 60; guard += 1) {
    const page = P.projectView({ root, query: { ...query, cursor } });
    assert.equal(page.state, "ok", `cursor walk hit ${page.state}/${page.code}: ${page.reason}`);
    pages += 1;
    ids.push(...page.rows.map((row) => row.id));
    cursor = page.page.nextCursor;
    if (!cursor) return { ids, pages };
  }
  throw new Error("the cursor walk did not terminate");
}

// ── 1. the four views + the reading contract ────────────────────────────────────────────────

test("every view answers and carries the reading contract", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-four-views" });
  ledgerFor(root);
  const views = P.projectAll({ root, query: {} });
  for (const view of P.PROJECTION_VIEWS) {
    assert.equal(views[view].state, "ok", `${view} → ${views[view].state}: ${views[view].reason}`);
    assert.ok(carriesProjectionMetadata(views[view]), `${view} omits part of the metadata contract`);
    assert.ok(relationReadingIsHonest(views[view]), `${view} carries a dishonest relation reading`);
    assert.equal(views[view].schema, P.GRAPH_PROJECTION_SCHEMA_VERSION);
    assert.equal(views[view].timeBasis.perItemTimestamps, true);
    assert.equal(views[view].timeBasis.reportDisplayWindow, false);
    assert.deepEqual(views[view].authority.writes, []);
    assert.ok(views[view].rows.length > 0, `${view} returned no row over a store that carries ${view} data`);
  }
  // 0 is a reading, so the field is present on every view even where it is zero.
  assert.ok(Object.prototype.hasOwnProperty.call(views.themes, "relationCount"));
  assert.equal(typeof views.themes.relationCount, "number");
});

test("a boolean is never a relation state", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-boolean-state" });
  const result = P.projectView({ root, query: { view: "timeline" } });
  const mutated = { ...result, relations: { state: false, relations: [], reason: null } };
  assert.equal(carriesProjectionMetadata(mutated), false, "a boolean relation state passed the metadata predicate");
});

// ── 2. identity across views ───────────────────────────────────────────────────────────────

test("the same record keeps its store id in every view", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-identity" });
  ledgerFor(root);
  const views = P.projectAll({ root, query: {} });
  assert.equal(idsAgreeAcrossViews(views), true, `ids disagree: ${JSON.stringify(idsAgreeAcrossViews(views))}`);

  // The id is the store's natural key, not a view ordinal.
  for (const row of views.themes.rows) assert.equal(row.id, `theme:${row.themeId}`);
  for (const row of views.relations.rows) {
    assert.ok(row.id.startsWith(`${row.kind}:`), `${row.id} does not carry its kind prefix`);
    assert.ok(row.id.includes("->"), `${row.id} is not <kind>:<from>-><to>`);
  }
  for (const row of views.residuals.rows) assert.ok(row.id.startsWith("residual:"));

  // And the same record's id is IDENTICAL in the two views the AC names.
  const timelineIds = new Set([...views.timeline.rows.map((row) => row.id), ...views.timeline.unknown.items.flatMap((item) => item.affectedNodeIds)]);
  const theme = views.themes.rows[0];
  assert.ok(timelineIds.has(theme.id), `theme ${theme.id} is missing from the timeline`);
  const relation = views.relations.rows[0];
  assert.ok(timelineIds.has(relation.id), `relation ${relation.id} is missing from the timeline`);
});

test("a view-local id is rejected by the identity predicate", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-identity-mutation" });
  ledgerFor(root);
  const views = P.projectAll({ root, query: {} });
  const mutated = JSON.parse(JSON.stringify(views));
  mutated.residuals.rows[0].id = "residual#0";
  assert.notEqual(idsAgreeAcrossViews(mutated), true, "a view-local residual id still passed the identity predicate");
});

// ── 3. empty relations: unknown ≠ zero ────────────────────────────────────────────────────

test("an empty relation table is a reading, and its state says which one", () => {
  const bare = bareGraphStore({ label: "test-bare" });
  const nothingLooked = P.projectView({ root: bare.root, query: { view: "relations" } });
  assert.equal(nothingLooked.state, "ok");
  assert.equal(nothingLooked.relationCount, 0);
  assert.equal(nothingLooked.relations.state, "unknown");
  assert.ok(nothingLooked.relations.reason && nothingLooked.relations.reason.length > 0);
  assert.equal(relationReadingIsHonest(nothingLooked), true);

  const taskOnly = taskOnlyGraphStore({ label: "test-task-only" });
  const judgedZero = P.projectView({ root: taskOnly.root, query: { view: "relations" } });
  assert.equal(judgedZero.relationCount, 0);
  assert.equal(judgedZero.relations.state, "evaluated", "a source WAS ingested and asserted no edge — that is a zero reading");
  assert.equal(judgedZero.relations.reason, null);
  assert.equal(judgedZero.coverage.state, "full");

  // Positive control: edges present ⇒ a non-zero evaluated reading (so the zero is not an artifact).
  const fixture = buildProjectionFixtureStore({ label: "test-relations-control" });
  const control = P.projectView({ root: fixture.root, query: { view: "relations" } });
  assert.equal(control.relations.state, "evaluated");
  assert.ok(control.relationCount > 0);
  assert.equal(control.rows.length, control.relationCount);
  for (const row of control.rows) assert.ok(row.evidenceRefs.length > 0, `${row.id} carries no re-readable evidence`);

  // The predicate must bite: "evaluated 0" over a store nobody ingested is not honest.
  const disguised = JSON.parse(JSON.stringify(nothingLooked));
  disguised.relations = { state: "evaluated", relations: [], reason: null };
  assert.equal(relationReadingIsHonest(disguised), false);
});

// ── 4. unknown event time is named, never invented ────────────────────────────────────────

test("an unknown event time is named, never given an invented date", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-unknown-time" });
  ledgerFor(root);
  const timeline = P.projectView({ root, query: { view: "timeline" } });
  assert.ok(timeline.unknown.items.some((item) => item.aspect === "node:event-time"), "no undated node was named");
  for (const row of timeline.rows) {
    if (row.datePrecision === "unknown") assert.equal(row.eventAt, null, `row ${row.id} has datePrecision unknown but carries an invented eventAt`);
  }
  // A WINDOWED timeline never lists an untimed row — it names it instead.
  const windowed = P.projectView({ root, query: { view: "timeline", from: "2026-12-27T00:00:00.000Z" } });
  assert.equal(windowed.rows.every((row) => row.eventAt !== null), true, "a windowed timeline listed an undated row");
  assert.ok(windowed.unknown.items.length > 0, "the windowed timeline dropped the undated rows without naming them");

  // The themes view carries the same discipline: undated themes are rows with datePrecision
  // "unknown" AND a named unknown item — never a date.
  const themes = P.projectView({ root, query: { view: "themes" } });
  const undatedThemes = themes.rows.filter((row) => row.datePrecision === "unknown");
  assert.ok(undatedThemes.length > 0, "the fixture has no undated theme to judge");
  assert.ok(themes.unknown.items.some((item) => item.aspect === "theme:event-time"));
  assert.ok(themes.datePrecision.undatedRowCount >= undatedThemes.length);
});

// ── 5. pagination + incremental cursor ────────────────────────────────────────────────────

test("the cursor walks the view exactly once", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-cursor" });
  ledgerFor(root);
  const whole = P.projectView({ root, query: { view: "timeline", limit: 200 } });
  const walked = walk(root, { view: "timeline", limit: 3 });
  assert.equal(walked.ids.length, whole.page.total);
  assert.equal(new Set(walked.ids).size, walked.ids.length, "the walk repeated a row");
  assert.deepEqual(walked.ids, whole.rows.map((row) => row.id), "the walk is not the same order as one big page");
  assert.equal(walked.pages, Math.ceil(whole.page.total / 3));
});

test("a stale, invalid or cross-view cursor is refused", () => {
  const fixture = buildProjectionFixtureStore({ label: "test-cursor-stale" });
  const first = P.projectView({ root: fixture.root, query: { view: "timeline", limit: 2 } });
  assert.ok(first.page.nextCursor);

  // The graph moves: the cursor's fingerprint no longer describes it.
  const store = S.readGraphStore(fixture.root).store;
  S.ingestSlice(store, {
    sourceKey: "task-file:late",
    sourceFingerprint: S.fingerprintOfText("late"),
    slice: S.sliceFromTaskFile({ text: "---\nid: late\ntitle: Late\nstatus: todo\n---\n## Acceptance Criteria\n\n- [ ] late\n", taskId: "late", filePath: "tasks/late.md" }),
    at: "2026-12-28T00:00:20.000Z",
  });
  S.writeGraphStore(fixture.root, store, "2026-12-28T00:00:21.000Z");
  const stale = P.projectView({ root: fixture.root, query: { view: "timeline", limit: 2, cursor: first.page.nextCursor } });
  assert.equal(stale.state, "refused");
  assert.equal(stale.code, "PROJECTION_CURSOR_STALE");
  assert.equal(stale.rows.length, 0);

  const invalid = P.projectView({ root: fixture.root, query: { view: "timeline", cursor: "not-a-cursor" } });
  assert.equal(invalid.state, "refused");
  assert.equal(invalid.code, "PROJECTION_CURSOR_INVALID");

  const themesCursor = P.projectView({ root: fixture.root, query: { view: "themes", limit: 1 } }).page.nextCursor;
  if (themesCursor) {
    const crossView = P.projectView({ root: fixture.root, query: { view: "timeline", cursor: themesCursor } });
    assert.equal(crossView.state, "refused");
    assert.equal(crossView.code, "PROJECTION_CURSOR_INVALID");
  }
});

// ── 6. residuals: closed ≠ accepted ───────────────────────────────────────────────────────

test("a closed residual is not an accepted one", () => {
  const closed = closedResidualStore({ label: "test-closed" });
  const noDecisions = P.projectView({ root: closed.root, query: { view: "residuals" } });
  const row = noDecisions.rows.find((entry) => entry.id === "residual:r-closed");
  assert.ok(row, "the closed residual is missing from the view");
  assert.equal(row.closure, "closed");
  assert.equal(row.decision.kind, "not-evaluated", "a closed residual was reported as accepted with no acceptance act");

  const accepted = P.projectView({
    root: closed.root,
    query: { view: "residuals" },
    decisions: {
      subjectOfResidual: { "residual:r-closed": "goal:AC-1092" },
      taskStatuses: [{ subjectId: "goal:AC-1092", taskId: "PEC-008", status: "done", readFrom: "test://board" }],
      acceptances: [{ decisionId: "DEC-test", acceptedBy: "operator", acceptedAt: "2026-12-28T00:00:00.000Z", evidenceRefs: [closed.ref] }],
      adverseSignals: [],
    },
  });
  const acceptedRow = accepted.rows.find((entry) => entry.id === "residual:r-closed");
  assert.equal(acceptedRow.decision.kind, "accepted");
  assert.equal(accepted.readings.decisionCounts.accepted, 1);
});

test("done plus an open residual is a conflict, not a done", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-conflict" });
  const conflict = P.projectView({
    root,
    query: { view: "residuals" },
    decisions: { taskStatuses: [{ subjectId: "goal:AC-1092", taskId: "PEC-008", status: "done", readFrom: "test://board" }], acceptances: [], adverseSignals: [] },
  });
  const conflicted = conflict.rows.filter((row) => row.decision.kind === "conflict");
  assert.ok(conflicted.length >= 1, "done + an open residual did not read as a conflict");
  assert.equal(conflicted[0].decision.conflict, true);
  assert.equal(conflicted[0].decision.assessmentState, "done_with_open_evidence");
});

// ── 7. read-only + deterministic ─────────────────────────────────────────────────────────

test("the projection never writes, and two runs are byte-identical", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-read-only" });
  ledgerFor(root);
  const storeFile = S.storeFileFor(root);
  const before = fs.readFileSync(storeFile);
  const first = P.projectAll({ root, query: {} });
  const second = P.projectAll({ root, query: {} });
  assert.deepEqual(fs.readFileSync(storeFile), before, "the store file changed during projection");
  for (const view of P.PROJECTION_VIEWS) assert.deepEqual(second[view], first[view], `${view} is not deterministic`);
});

// ── 8. CLI entry + serve reader ───────────────────────────────────────────────────────────

test("the CLI answers the same document as the API", () => {
  const { root } = buildProjectionFixtureStore({ label: "test-cli" });
  const out = execFileSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "--root", root, "--view", "relations", "--json"], { encoding: "utf8" });
  const cli = JSON.parse(out);
  const api = P.projectView({ root, query: { view: "relations" } });
  assert.equal(cli.schema, P.GRAPH_PROJECTION_SCHEMA_VERSION);
  assert.equal(cli.view, "relations");
  assert.equal(cli.state, "ok");
  assert.equal(cli.page.total, api.page.total);
  assert.deepEqual(cli.relations.state, api.relations.state);
  // An unresolvable carrier is exit 3 (not-evaluated), never exit 0 pretending success.
  const empty = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "pec008-cli-"));
  try {
    let code = 0;
    try {
      execFileSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "--root", empty, "--view", "timeline"], { encoding: "utf8" });
    } catch (err) {
      code = err.status;
    }
    assert.equal(code, 3, `an absent store exited ${code}, expected 3 (not-evaluated)`);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});

test("the serve reader says not-evaluated instead of zero relations", () => {
  const bare = bareGraphStore({ label: "test-reader-bare" });
  const unknownResult = UI.readGraphProjection(bare.root, { view: "relations" });
  const unknownDisplay = UI.graphProjectionDisplayOf(unknownResult);
  assert.match(unknownDisplay.relationLine, /NOT evaluated/);
  assert.doesNotMatch(unknownDisplay.relationLine, /^0 relation/);
  assert.ok(unknownDisplay.notices.some((note) => /not evaluated/.test(note)));

  const taskOnly = taskOnlyGraphStore({ label: "test-reader-zero" });
  const zeroResult = UI.readGraphProjection(taskOnly.root, { view: "relations" });
  const zeroDisplay = UI.graphProjectionDisplayOf(zeroResult);
  assert.match(zeroDisplay.relationLine, /^0 relation/);
  assert.match(zeroDisplay.relationLine, /judged/);

  const page = UI.renderGraphProjectionPage({ result: zeroResult, identity: null });
  assert.match(page, /data-graph-projection/);
  assert.match(page, /data-relation-state="evaluated"/);
  assert.match(page, /data-relation-count="0"/);
  assert.match(page, /data-coverage-state="full"/);

  // The query adapter maps the URL's field names onto the API's.
  const query = UI.projectionQueryOf(new URLSearchParams("view=themes&limit=2&theme=theme-alpha&clock=observed"));
  assert.equal(query.view, "themes");
  assert.equal(query.limit, 2);
  assert.equal(query.themeId, "theme-alpha");
  assert.equal(query.clock, "observed");
});

test("the checker script that owns the PEC-008 segment is present", () => {
  const checker = path.join(REPO_ROOT, "scripts/analysis/pec-008-009-projection-scale.mjs");
  assert.ok(fs.existsSync(checker), "the AC's checker script is missing");
  assert.ok(fs.existsSync(path.join(HERE, "pec-graph-projection.test.mjs")));
});
