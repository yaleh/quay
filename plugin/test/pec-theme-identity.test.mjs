// @test-group product
// pec-theme-identity.test.mjs — PEC-004: a stable theme identity, and the merge/split lineage that
// explains every change of it.
//
// ── WHAT THIS FILE IS FOR ─────────────────────────────────────────────────────────────────────
// The identity module's whole value is in properties that are invisible when they are absent:
//   1. the id is a function of the ANCHOR SET, never of the model's wording, so a rerun or a rename
//      moves nothing;
//   2. when the subject REALLY changes shape (two become one, one becomes two), the change is
//      journaled as `merged_into` / `split_from` with the original evidence attached, and the
//      lineage replays from the journal alone;
//   3. when the anchors only partially overlap, the answer is `unresolved` + candidates and NO id —
//      never a fresh "looks the same" subject;
//   4. an identity with no anchors is `proposed` and may not borrow anchored authority.
// Every test drives the real module against the real adapter (`sliceFromTaskHistoryReport` →
// `themeAnchorProjections` → `observationsFromStore`), using the fixture that the AC checker also
// uses, so this file and `scripts/analysis/pec-003-005-graph-history.mjs` judge the SAME data.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC2 (rerun + rename stability; real change only via merge/split)
//        → "the id is a function of the anchor set alone" + "a rerun changes nothing" +
//          "rewriting every declared name moves no anchored id" + "gaining an anchor keeps the id" +
//          "two subjects that become one theme journal merged_into" + "one subject that becomes two
//          journal split_from"
//   AC3 (unresolvable ⇒ `unresolved` with a reason and candidates; never a silent new subject)
//        → "a partial overlap is unresolved and allocates no id" + "a rerun allocates nothing and
//          only an explicit decision resolves it"
//   AC4 (the merge/split lineage replays from the store and cites the original evidence)
//        → the merge/split observations' `evidenceRefs` assertions + "the lineage replays from the
//          ledger on disk" (doctored / truncated / orphaned journals refused)
//   Plan 4 (no evidence ⇒ proposed, never mechanical)
//        → "a theme with no anchors is proposed and is not promoted later"
//   DoD 2 (a real project slice: plantuml-js, 2 themes, stable ids + lineage readings)
//        → "the real plantuml-js report's two themes keep their ids under a rewrite"
//
// Run: scripts/test.sh plugin/test/pec-theme-identity.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as T from "../../packages/quay/src/semantic/graph/theme-identity.ts";
import { THEME_REPORT_FIXTURE, THEME_REPORT_RUN_ID, themeReportFixture } from "../../scripts/analysis/pec-003-005-graph-history.mjs";

// ── HARNESS ─────────────────────────────────────────────────────────────────────────────────

/** A temp workspace removed when the test finishes — no /tmp accumulation (the suite has a
 *  documented history of leaving thousands of temp dirs behind). */
function workspace(t, label = "pec004") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${label}-`));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** Real path: create a store, ingest the report slice, project the themes. */
function observationsFor(t, report = THEME_REPORT_FIXTURE, label = "store") {
  const root = workspace(t, `pec004-${label}`);
  const created = S.createGraphStore({ root, workspaceScope: "workspace:fixture", at: "2026-12-28T00:00:00.000Z" });
  assert.equal(created.state, "created");
  const outcome = S.ingestSlice(created.store, {
    sourceKey: `task-history-report:${THEME_REPORT_RUN_ID}`,
    sourceFingerprint: S.fingerprintOfText(JSON.stringify(report)),
    slice: S.sliceFromTaskHistoryReport({ report, reportRunId: THEME_REPORT_RUN_ID }),
    at: "2026-12-28T00:00:01.000Z",
  });
  assert.equal(outcome.state, "applied", `theme fixture ingest → ${outcome.state}: ${outcome.reason}`);
  return { observations: T.observationsFromStore(created.store), store: created.store };
}

/** A ledger built by the module's own constructor (never a hand-copied shape). */
function ledgerFor(t, label = "ledger") {
  const root = workspace(t, `pec004-${label}`);
  const created = T.createThemeIdentityLedger({ root, workspaceScope: "workspace:fixture", at: "2026-12-28T00:00:00.000Z" });
  assert.equal(created.state, "created");
  return { ledger: created.ledger, root };
}

function resolve(ledger, observations, at, decisions) {
  const outcome = T.resolveThemeIdentities({ ledger, observations, at, decisions });
  assert.equal(outcome.state, "resolved", `resolveThemeIdentities → ${outcome.state}: ${outcome.reason}`);
  return outcome;
}

const anchoredIds = (ledger) =>
  Object.values(ledger.identities)
    .filter((record) => record.state === "anchored" && !record.retired)
    .map((record) => record.id)
    .sort();

const byNode = (observations, nodeId) => {
  const found = observations.find((observation) => observation.themeNodeId === nodeId);
  assert.ok(found, `no observation for ${nodeId} (have ${observations.map((observation) => observation.themeNodeId).join(",")})`);
  return found;
};

// ── AC2: the id is a function of the anchor set alone ───────────────────────────────────────

test("the id is a function of the anchor set alone (order-insensitive, set-sensitive, never empty)", () => {
  assert.equal(T.themeIdentityIdFor(["task:b", "task:a"]), T.themeIdentityIdFor(["task:a", "task:b"]));
  assert.equal(T.themeIdentityIdFor(["task:a", "task:a"]), T.themeIdentityIdFor(["task:a"]));
  assert.notEqual(T.themeIdentityIdFor(["task:a"]), T.themeIdentityIdFor(["task:a", "task:b"]));
  assert.match(T.themeIdentityIdFor(["task:a"]), /^theme-id:[a-f0-9]{16}$/);
  assert.match(T.provisionalIdentityIdFor("a-key"), /^theme-key:[a-f0-9]{16}$/);

  // The signature is the mechanical form of "the name is not an input": one parameter, the anchors.
  assert.equal(T.themeIdentityIdFor.length, 1);

  assert.throws(() => T.themeIdentityIdFor([]), (err) => err.code === "THEME_ANCHOR_INVALID");
  assert.throws(() => T.canonicalAnchors(["bare-task-id"]), (err) => err.code === "THEME_ANCHOR_INVALID");
  assert.throws(() => T.provisionalIdentityIdFor("   "), (err) => err.code === "THEME_ANCHOR_INVALID");
});

test("the section anchor carries the task and the section NAME, never a line span", () => {
  assert.equal(T.sectionAnchor("task-a", "verification"), "section:task-a#verification");
  assert.equal(T.taskAnchor("task-a"), "task:task-a");
  assert.equal(T.commitAnchor("abc123"), "commit:abc123");

  // A line span in an identity anchor would make the id drift whenever the cited body grew, so the
  // projection must not put one there. (The span survives in `evidenceRefs`, where it is a citation.)
  const spans = T.observationsFromProjections([
    {
      themeNodeId: "theme:t",
      themeId: "t",
      key: "k",
      title: "t",
      taskIds: ["task-a"],
      sectionKeys: ["task-a#verification"],
      evidenceRefs: [{ kind: "task-section", locator: "task:task-a#verification@L5-L9", taskId: "task-a", section: "verification", startLine: 5, endLine: 9, excerptHash: "sha256:" + "a".repeat(64) }],
      coverage: { state: "full", scope: "theme:t", includedSources: ["s"], excludedSources: [], note: null },
      unknown: [],
    },
  ]);
  assert.deepEqual(spans[0].anchors, ["section:task-a#verification", "task:task-a"]);
  assert.ok(spans[0].anchors.every((anchor) => !/@L\d+/.test(anchor)), "no anchor may carry a line span");
});

// ── AC2: rerun + rename stability ───────────────────────────────────────────────────────────

test("a rerun of the same store changes no id and journals nothing", (t) => {
  const { observations } = observationsFor(t);
  const { ledger } = ledgerFor(t, "rerun");
  const run1 = resolve(ledger, observations, "2026-12-28T01:00:00.000Z");
  const ids1 = anchoredIds(run1.ledger);
  assert.equal(ids1.length, 2, `expected the two anchored fixture themes, got ${ids1.join(",")}`);
  assert.equal(run1.readings.proposedCount, 1, "the anchorless fixture theme is proposed");

  const run2 = resolve(run1.ledger, observations, "2026-12-28T01:01:00.000Z");
  assert.deepEqual(anchoredIds(run2.ledger), ids1, "a rerun moved an anchored id");
  assert.deepEqual(run2.events, [], `a rerun journaled ${run2.events.map((event) => event.kind).join(",")}`);
  assert.equal(run2.readings.runCount, 2);
});

test("rewriting every declared name moves no anchored id and records the old names as aliases", (t) => {
  const { observations } = observationsFor(t);
  const { ledger } = ledgerFor(t, "rename");
  const run1 = resolve(ledger, observations, "2026-12-28T01:00:00.000Z");
  const ids1 = anchoredIds(run1.ledger);

  const renamed = themeReportFixture((report) => {
    report.themes.forEach((theme, index) => {
      theme.key = `rewritten-key-${index}`;
      theme.title = `A completely different name ${index}`;
    });
  });
  const { observations: renamedObservations } = observationsFor(t, renamed, "renamed-store");
  const run2 = resolve(run1.ledger, renamedObservations, "2026-12-28T01:02:00.000Z");

  assert.deepEqual(anchoredIds(run2.ledger), ids1, "a full rename moved an anchored id");
  const renames = run2.events.filter((event) => event.kind === "renamed");
  assert.equal(renames.length, ids1.length, `expected one renamed event per anchored theme, got ${renames.length}`);
  for (const event of renames) {
    assert.match(event.note, /display changed/);
    assert.ok(event.anchors.length > 0, "a renamed event must carry the anchors it kept");
  }
  const aliases = Object.values(run2.ledger.identities).flatMap((record) => record.aliases);
  assert.ok(aliases.length >= ids1.length, `the old names were overwritten instead of aliased (aliases=${aliases.length})`);
  assert.ok(aliases.every((alias) => typeof alias.at === "string" && alias.at !== ""));

  // And the PROPOSED theme is the contrast case: its id does move, which is exactly why the doc
  // says it is not promised stable.
  const liveProposed = (value) =>
    Object.values(value.identities)
      .filter((record) => record.state === "proposed" && !record.retired)
      .map((record) => record.id);
  const proposed1 = liveProposed(run1.ledger);
  const proposed2 = liveProposed(run2.ledger);
  assert.equal(proposed1.length, 1);
  assert.equal(proposed2.length, 1);
  assert.notEqual(proposed1[0], proposed2[0], "a renamed proposed identity keeps a key-derived id — that would claim stability it does not have");
  assert.ok(!ids1.includes(proposed2[0]), "a proposed identity may never carry an anchored id");
});

test("a theme that gains an anchor keeps its id (an extension is not a new subject)", (t) => {
  const { observations } = observationsFor(t);
  const { ledger } = ledgerFor(t, "extend");
  const run1 = resolve(ledger, observations, "2026-12-28T01:00:00.000Z");
  const before = anchoredIds(run1.ledger);

  const extended = themeReportFixture((report) => {
    // A NEW task, not one another theme already claims: extending alpha with `task-gamma` would
    // make two themes claim the same task, which is an AMBIGUITY (correctly reported as unresolved),
    // not an extension.
    report.taskSemantics.push({ taskId: "task-delta", title: "Task delta", status: "ready", labels: ["fixture"], dependsOn: [], lastEventAt: "2026-12-27T13:00:00.000Z", timeSource: "status-event" });
    const alpha = report.themes.find((theme) => theme.id === "theme-alpha");
    alpha.taskIds = ["task-alpha", "task-beta", "task-delta"];
  });
  const { observations: extendedObservations } = observationsFor(t, extended, "extended-store");
  const run2 = resolve(run1.ledger, extendedObservations, "2026-12-28T01:03:00.000Z");

  const extension = run2.events.find((event) => event.kind === "anchors_extended");
  assert.ok(extension, `no anchors_extended event (got ${run2.events.map((event) => event.kind).join(",")})`);
  assert.ok(before.includes(extension.themeId), `${extension.themeId} is not one of the previous ids ${before.join(",")} — the identity was reallocated`);
  assert.deepEqual(anchoredIds(run2.ledger), before, "gaining an anchor changed the live identity set");
});

// ── AC2/AC4: merge and split lineage ───────────────────────────────────────────────────────

/** The union of both anchored themes, expressed through the real fixture: one theme, all three
 *  tasks, and developments re-pointed at it. */
function mergedReport() {
  return themeReportFixture((report) => {
    report.themes = [
      {
        id: "theme-merged",
        key: "merged-subject",
        title: "One subject out of two",
        taskIds: ["task-alpha", "task-beta", "task-gamma"],
        evidenceRefs: [
          { taskId: "task-alpha", section: "verification", startLine: 5, endLine: 8, excerptHash: "sha256:" + "4".repeat(64) },
          { taskId: "task-gamma", section: "verification", startLine: 3, endLine: 6, excerptHash: "sha256:" + "5".repeat(64) },
        ],
      },
    ];
    report.developments = report.developments.map((development) => ({ ...development, themeId: "theme-merged" }));
  });
}

/** Two disjoint pieces of the merged theme: the un-merge. */
function splitReport() {
  return themeReportFixture((report) => {
    report.themes = [
      {
        id: "theme-alpha2",
        key: "dup-again",
        title: "Duplication, again",
        taskIds: ["task-alpha", "task-beta"],
        evidenceRefs: [{ taskId: "task-alpha", section: "verification", startLine: 5, endLine: 8, excerptHash: "sha256:" + "4".repeat(64) }],
      },
      {
        id: "theme-beta2",
        key: "structure-again",
        title: "Structure, again",
        taskIds: ["task-gamma"],
        evidenceRefs: [{ taskId: "task-gamma", section: "verification", startLine: 3, endLine: 6, excerptHash: "sha256:" + "5".repeat(64) }],
      },
    ];
    report.developments = report.developments.map((development) => ({
      ...development,
      themeId: development.taskId === "task-gamma" ? "theme-beta2" : "theme-alpha2",
    }));
  });
}

test("two subjects that become one theme journal merged_into with the original evidence", (t) => {
  const { observations } = observationsFor(t);
  const { ledger } = ledgerFor(t, "merge");
  const run1 = resolve(ledger, observations, "2026-12-28T02:00:00.000Z");
  const alphaId = T.identityOfObservation(run1.ledger, byNode(observations, "theme:theme-alpha")).id;
  const betaId = T.identityOfObservation(run1.ledger, byNode(observations, "theme:theme-beta")).id;
  assert.ok(alphaId && betaId);

  const { observations: mergedObservations } = observationsFor(t, mergedReport(), "merged-store");
  const run2 = resolve(run1.ledger, mergedObservations, "2026-12-28T02:01:00.000Z");

  const merges = run2.events.filter((event) => event.kind === "merged_into");
  assert.equal(merges.length, 2, `expected two merged_into events, got ${merges.map((event) => event.kind).join(",")}`);
  assert.deepEqual(merges.map((event) => event.from[0]).sort(), [alphaId, betaId].sort());
  for (const event of merges) {
    assert.ok(event.evidenceRefs.length > 0, `merged_into ${event.from[0]} cites no evidence — the merge cannot be audited`);
    assert.equal(run2.ledger.identities[event.from[0]].retired, true, "the absorbed identity must be retired");
  }
  const successor = merges[0].themeId;
  assert.ok(successor && !successor.startsWith("theme-key:"));
  assert.equal(run2.ledger.identities[successor].retired, false);
  assert.deepEqual(run2.ledger.identities[successor].anchors, byNode(mergedObservations, "theme:theme-merged").anchors);

  const replay = T.replayThemeLineage(run2.ledger);
  assert.equal(replay.state, "ok", replay.reason ?? "");
  assert.equal(replay.edges.filter((edge) => edge.kind === "merged_into").length, 2);
  assert.deepEqual(replay.edges.map((edge) => edge.from).sort(), [alphaId, betaId].sort());
});

test("one subject that becomes two themes journals split_from lineage", (t) => {
  const { observations } = observationsFor(t);
  const { ledger } = ledgerFor(t, "split");
  const run1 = resolve(ledger, observations, "2026-12-28T02:00:00.000Z");
  const { observations: mergedObservations } = observationsFor(t, mergedReport(), "split-merged-store");
  const run2 = resolve(run1.ledger, mergedObservations, "2026-12-28T02:01:00.000Z");
  const parentId = run2.events.find((event) => event.kind === "merged_into")?.themeId;
  assert.ok(parentId);

  const { observations: splitObservations } = observationsFor(t, splitReport(), "split-store");
  const run3 = resolve(run2.ledger, splitObservations, "2026-12-28T02:02:00.000Z");

  const splits = run3.events.filter((event) => event.kind === "split_from");
  assert.equal(splits.length, 2, `expected two split_from events, got ${run3.events.map((event) => event.kind).join(",")}`);
  for (const event of splits) {
    assert.equal(event.from[0], parentId, `split child ${event.themeId} points at ${event.from[0]} instead of the parent ${parentId}`);
    assert.ok(event.evidenceRefs.length > 0, `split_from ${event.themeId} cites no evidence`);
    assert.notEqual(event.themeId, parentId);
  }
  assert.equal(run3.ledger.identities[parentId].retired, true, "the split parent must be retired");

  const replay = T.replayThemeLineage(run3.ledger);
  assert.equal(replay.state, "ok", replay.reason ?? "");
  const splitEdges = replay.edges.filter((edge) => edge.kind === "split_from");
  assert.equal(splitEdges.length, 2);
  assert.ok(splitEdges.every((edge) => edge.from === parentId));
});

// ── AC3: unresolved ────────────────────────────────────────────────────────────────────────

function partialReport() {
  return themeReportFixture((report) => {
    report.themes = [
      {
        id: "theme-partial",
        key: "partially-remembered",
        title: "Partially remembered",
        taskIds: ["task-alpha", "task-zeta"],
        evidenceRefs: [{ taskId: "task-alpha", section: "verification", startLine: 5, endLine: 8, excerptHash: "sha256:" + "4".repeat(64) }],
      },
    ];
    report.developments = report.developments.filter((development) => development.taskId === "task-alpha").map((development) => ({ ...development, themeId: "theme-partial" }));
  });
}

test("a partial overlap is unresolved, names its candidates, and allocates no id", (t) => {
  const { observations } = observationsFor(t);
  const { ledger } = ledgerFor(t, "unresolved");
  const run1 = resolve(ledger, observations, "2026-12-28T03:00:00.000Z");
  const alphaId = T.identityOfObservation(run1.ledger, byNode(observations, "theme:theme-alpha")).id;

  const { observations: partialObservations } = observationsFor(t, partialReport(), "partial-store");
  const run2 = resolve(run1.ledger, partialObservations, "2026-12-28T03:01:00.000Z");

  assert.equal(run2.unresolved.length, 1, `expected one unresolved observation, got ${run2.unresolved.length}`);
  const entry = run2.unresolved[0];
  assert.ok(entry.reason.length > 20, "the unresolved observation must carry a real reason");
  assert.ok(entry.candidates.length > 0, "no candidate identity was named");
  assert.ok(entry.candidates.some((candidate) => candidate.id === alphaId), `candidates=${entry.candidates.map((candidate) => candidate.id).join(",")} missing ${alphaId}`);
  assert.ok(entry.candidates.every((candidate) => candidate.anchors.length > 0), "a candidate must carry its anchors — otherwise the reader cannot see why");
  assert.ok(entry.overlappingAnchors.includes("task:task-alpha"), `overlappingAnchors=${JSON.stringify(entry.overlappingAnchors)}`);

  // The decisive claim: no id was minted for the ambiguous anchor set.
  const allocated = Object.values(run2.ledger.identities).filter((record) => !record.retired && record.anchors.includes("task:task-zeta"));
  assert.deepEqual(allocated, [], "an id was silently allocated for the ambiguous anchors");

  const answer = T.identityOfObservation(run2.ledger, partialObservations[0]);
  assert.equal(answer.state, "unresolved");
  assert.equal(answer.id, null);

  // A journal row exists, and it is the ONLY explanation of this observation.
  const unresolvedEvents = run2.events.filter((event) => event.kind === "unresolved");
  assert.equal(unresolvedEvents.length, 1);
  assert.equal(unresolvedEvents[0].themeId, null, "an unresolved event must not name an identity");
  assert.deepEqual(unresolvedEvents[0].anchors, partialObservations[0].anchors);
});

test("a rerun allocates nothing, and only an explicit decision takes it out of limbo", (t) => {
  const { observations } = observationsFor(t);
  const { ledger } = ledgerFor(t, "decision");
  const run1 = resolve(ledger, observations, "2026-12-28T03:00:00.000Z");
  const { observations: partialObservations } = observationsFor(t, partialReport(), "decision-store");
  const run2 = resolve(run1.ledger, partialObservations, "2026-12-28T03:01:00.000Z");

  const run3 = resolve(run2.ledger, partialObservations, "2026-12-28T03:02:00.000Z");
  assert.equal(run3.unresolved.length, 1);
  assert.equal(run3.events.filter((event) => event.kind === "unresolved").length, 0, "the unchanged ambiguity was journaled twice");
  assert.deepEqual(
    Object.values(run3.ledger.identities).filter((record) => !record.retired && record.anchors.includes("task:task-zeta")),
    [],
    "a rerun minted an id for the ambiguous anchors",
  );

  // An `assign` decision pointing at an unknown id is a CALLER error, not a silent new identity.
  const refused = T.resolveThemeIdentities({
    ledger: run3.ledger,
    observations: partialObservations,
    at: "2026-12-28T03:03:00.000Z",
    decisions: [{ anchors: partialObservations[0].anchors, action: "assign", id: "theme-id:does-not-exist" }],
  });
  assert.equal(refused.state, "not-evaluated");
  assert.ok(refused.issues.some((issue) => issue.code === "THEME_DECISION_INVALID"));

  const decided = resolve(run3.ledger, partialObservations, "2026-12-28T03:04:00.000Z", [
    { anchors: partialObservations[0].anchors, action: "create" },
  ]);
  assert.equal(decided.unresolved.length, 0);
  const answer = T.identityOfObservation(decided.ledger, partialObservations[0]);
  assert.equal(answer.state, "anchored");
  assert.ok(answer.id?.startsWith("theme-id:"));
  const created = decided.events.filter((event) => event.kind === "created");
  assert.equal(created.length, 1);
  assert.match(created[0].note, /decision/);
  assert.equal(T.replayThemeLineage(decided.ledger).state, "ok");
});

// ── Plan 4: proposed ──────────────────────────────────────────────────────────────────────

test("a theme with no anchors is proposed, never anchored, and is not promoted later", (t) => {
  const { observations } = observationsFor(t);
  const noAnchor = byNode(observations, "theme:theme-noanchor");
  assert.deepEqual(noAnchor.anchors, []);
  assert.ok(noAnchor.unknown.length > 0, "the projection must record the missing anchors");

  const { ledger } = ledgerFor(t, "proposed");
  const run1 = resolve(ledger, observations, "2026-12-28T04:00:00.000Z");
  const answer = T.identityOfObservation(run1.ledger, noAnchor);
  assert.equal(answer.state, "proposed");
  assert.match(answer.id ?? "", /^theme-key:/);

  const anchoredWithoutAnchors = Object.values(run1.ledger.identities).filter((record) => record.state === "anchored" && record.anchors.length === 0);
  assert.deepEqual(anchoredWithoutAnchors, [], "an anchored identity carries no anchors");
  const anchoredWithoutEvidence = Object.values(run1.ledger.identities).filter((record) => record.state === "anchored" && record.evidenceRefs.length === 0);
  assert.deepEqual(anchoredWithoutEvidence, [], "an anchored identity cites no evidence");

  // Give it an anchor: it becomes anchored under an anchor-derived id, and the PROVISIONAL id is
  // NOT re-labelled — a proposed identity may not be promoted into anchored authority.
  const anchoredReport = themeReportFixture((report) => {
    const theme = report.themes.find((entry) => entry.id === "theme-noanchor");
    theme.taskIds = ["task-gamma"];
    theme.evidenceRefs = [{ taskId: "task-gamma", section: "verification", startLine: 3, endLine: 6, excerptHash: "sha256:" + "5".repeat(64) }];
  });
  const { observations: anchoredObservations } = observationsFor(t, anchoredReport, "proposed-anchored-store");
  const run2 = resolve(run1.ledger, anchoredObservations, "2026-12-28T04:01:00.000Z");
  assert.notEqual(run2.ledger.identities[answer.id].state, "anchored", "the provisional id was promoted to anchored");
  const promoted = T.identityOfObservation(run2.ledger, byNode(anchoredObservations, "theme:theme-noanchor"));
  assert.equal(promoted.state, "anchored");
  assert.match(promoted.id ?? "", /^theme-id:/);
});

// ── AC4: replay from the persisted ledger ─────────────────────────────────────────────────

test("the lineage replays from the ledger on disk, and a journal that lies is refused", (t) => {
  const { observations } = observationsFor(t);
  const { root } = ledgerFor(t, "replay");
  const created = T.createThemeIdentityLedger({ root, workspaceScope: "workspace:fixture", at: "2026-12-28T05:00:00.000Z", overwrite: true });
  assert.equal(created.state, "created");
  const run1 = resolve(created.ledger, observations, "2026-12-28T05:01:00.000Z");
  T.writeThemeIdentityLedger(root, run1.ledger, "2026-12-28T05:02:00.000Z");

  const readBack = T.readThemeIdentityLedger(root);
  assert.equal(readBack.state, "ok", readBack.reason ?? "");
  const replay = T.replayThemeLineage(readBack.ledger);
  assert.equal(replay.state, "ok", replay.reason ?? "");
  assert.deepEqual(Object.keys(replay.identities).sort(), Object.keys(readBack.ledger.identities).sort());

  // A doctored journal (an event that disagrees with the ledger) must be refused, not replayed.
  const doctored = JSON.parse(JSON.stringify(readBack.ledger));
  doctored.events.find((event) => event.kind === "created").anchors = ["task:impostor"];
  const doctoredReplay = T.replayThemeLineage(doctored);
  assert.equal(doctoredReplay.state, "not-evaluated");
  assert.ok(doctoredReplay.issues.length > 0);

  // A truncated journal is not a history.
  const truncated = JSON.parse(JSON.stringify(readBack.ledger));
  truncated.eventsTruncated = true;
  assert.equal(T.replayThemeLineage(truncated).state, "not-evaluated");

  // An identity with no creating event cannot be explained.
  const orphaned = JSON.parse(JSON.stringify(readBack.ledger));
  orphaned.events = orphaned.events.filter((event) => event.kind !== "created");
  assert.equal(T.replayThemeLineage(orphaned).state, "not-evaluated");

  // Writing is deterministic: re-serializing the read-back ledger reproduces the file bytes.
  const onDisk = fs.readFileSync(T.themeIdentityFileFor(root), "utf8");
  assert.equal(T.serializeThemeIdentityLedger(readBack.ledger), onDisk);
});

test("the ledger's four read states are distinct — unreadable is not absent", (t) => {
  const absentRoot = workspace(t, "pec004-absent");
  assert.equal(T.readThemeIdentityLedger(absentRoot).state, "absent");

  const versionRoot = workspace(t, "pec004-version");
  const created = T.createThemeIdentityLedger({ root: versionRoot, workspaceScope: "w", at: "2026-12-28T05:00:00.000Z" });
  assert.equal(created.state, "created");
  const versionFile = JSON.parse(fs.readFileSync(T.themeIdentityFileFor(versionRoot), "utf8"));
  versionFile.schemaVersion = "quay-pec-theme-identity/v99";
  fs.writeFileSync(T.themeIdentityFileFor(versionRoot), JSON.stringify(versionFile, null, 2), "utf8");
  const unsupported = T.readThemeIdentityLedger(versionRoot);
  assert.equal(unsupported.state, "unsupported-version");
  assert.equal(unsupported.declaredVersion, "quay-pec-theme-identity/v99");
  assert.equal(unsupported.ledger, null, "an unreadable ledger must not be returned as an empty one");

  const brokenRoot = workspace(t, "pec004-broken");
  T.createThemeIdentityLedger({ root: brokenRoot, workspaceScope: "w", at: "2026-12-28T05:00:00.000Z" });
  fs.writeFileSync(T.themeIdentityFileFor(brokenRoot), "{not json", "utf8");
  const unreadable = T.readThemeIdentityLedger(brokenRoot);
  assert.equal(unreadable.state, "unreadable");
  assert.ok(unreadable.issues.some((issue) => issue.code === "THEME_LEDGER_NOT_JSON"));

  // A structurally wrong ledger (an identity whose map key disagrees with its id) is ALSO unreadable:
  // returning it would let the allocator key on the wrong ids.
  const driftRoot = workspace(t, "pec004-drift");
  T.createThemeIdentityLedger({ root: driftRoot, workspaceScope: "w", at: "2026-12-28T05:00:00.000Z" });
  const driftFile = JSON.parse(fs.readFileSync(T.themeIdentityFileFor(driftRoot), "utf8"));
  driftFile.identities["theme-id:aaaaaaaaaaaaaaaa"] = {
    id: "theme-id:bbbbbbbbbbbbbbbb",
    state: "anchored",
    anchors: ["task:a"],
    displayKey: "k",
    displayTitle: "t",
    aliases: [],
    evidenceRefs: [],
    coverage: { state: "none", scope: "theme-id:missing", includedSources: [], excludedSources: [], note: null },
    unknown: [],
    firstSeenAt: "2026-12-28T05:00:00.000Z",
    lastSeenAt: "2026-12-28T05:00:00.000Z",
    retired: false,
    retiredAt: null,
  };
  fs.writeFileSync(T.themeIdentityFileFor(driftRoot), JSON.stringify(driftFile, null, 2), "utf8");
  const drift = T.readThemeIdentityLedger(driftRoot);
  assert.equal(drift.state, "unreadable");
  assert.ok(drift.issues.some((issue) => issue.path === "identities.theme-id:aaaaaaaaaaaaaaaa.id"));
});

// ── DoD 2: the real plantuml-js slice ─────────────────────────────────────────────────────

const PLANTUML_RUN_ID = "run-20261227T232252Z-a03121";
const PLANTUML_REPORT = path.join(
  process.env.PLANTUML_JS_ROOT || "/home/yale/work/plantuml-js",
  ".quay",
  "task-history-reports",
  PLANTUML_RUN_ID,
  "report.json",
);

test("the real plantuml-js report's themes keep their ids when every name is rewritten", (t) => {
  if (!fs.existsSync(PLANTUML_REPORT)) {
    t.skip(`no real report at ${PLANTUML_REPORT} on this machine`);
    return;
  }
  const report = JSON.parse(fs.readFileSync(PLANTUML_REPORT, "utf8"));
  const { observations } = observationsFor(t, report, "live-store");
  assert.equal(observations.length, report.themes.length, `the projection lost a theme (${observations.length} vs ${report.themes.length})`);

  const { ledger } = ledgerFor(t, "live-ledger");
  const run1 = resolve(ledger, observations, "2026-12-28T07:00:00.000Z");
  const ids = anchoredIds(run1.ledger);
  assert.equal(ids.length, observations.length, `only ${ids.length}/${observations.length} real themes anchored (unresolved=${run1.unresolved.length})`);
  // The readings the task's Evidence quotes: anchors per theme and the evidence each identity cites.
  for (const observation of observations) {
    assert.ok(observation.anchors.length > 0, `${observation.themeNodeId} carries no anchors`);
  }
  for (const record of Object.values(run1.ledger.identities)) {
    if (record.state !== "anchored") continue;
    assert.ok(record.evidenceRefs.length > 0, `${record.id} cites no evidence`);
    assert.ok(record.evidenceRefs.every((ref) => /^sha256:[a-f0-9]{64}$/.test(ref.excerptHash)), "every cited ref keeps its excerpt hash");
  }

  const rewritten = JSON.parse(JSON.stringify(report));
  rewritten.themes = rewritten.themes.map((theme, index) => ({ ...theme, key: `${theme.key}-rewritten-${index}`, title: `Rewritten name ${index}` }));
  const { observations: rewrittenObservations } = observationsFor(t, rewritten, "live-rewritten-store");
  const run2 = resolve(run1.ledger, rewrittenObservations, "2026-12-28T07:01:00.000Z");
  assert.deepEqual(anchoredIds(run2.ledger), ids, "rewriting the real report's theme names moved an id");
  assert.equal(run2.events.filter((event) => event.kind === "renamed").length, ids.length);
  assert.equal(T.replayThemeLineage(run2.ledger).state, "ok");
});
