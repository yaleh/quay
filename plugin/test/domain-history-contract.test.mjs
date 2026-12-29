// @test-group engine
// plugin/test/domain-history-contract.test.mjs — AC-1101's WITNESS
// (task gap-domain-history-contract-capabilities; GOAL-932 Q1).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// The committed contract claims six things. Each has an arm here that can be FALSE:
//   1. the representative document is LOSSLESS — 16 many-label themes, multi-label members,
//      original relation kinds/directions, multi-evidence refs, unresolved lineage, all six
//      per-source states, three clocks — and it round-trips byte-identically;
//   2. `absent` and `evaluated-zero` are DIFFERENT documents (different canonical bytes) and a
//      relabel from one to the other is refused by name (this is the defect the contract exists for);
//   3. every state in the contract's vocabulary is accepted in its own shape and refused in every
//      other (coverage counts, collection reasons, interval flags, development/comparison derivation);
//   4. the capability probe is ZERO-MODEL and ZERO-WRITE — proven by a SUBPROCESS run whose PATH holds
//      ONLY sentinel binaries (claude/git/bash/sh/node/quay-launch.sh) that would leave markers if
//      any of them were spawned, plus a workspace tree that must stay byte-empty;
//   5. the probe's machine fields come FROM the contract/registry modules (an injected registry
//      changes the advertisement), so a hardcoded capability table would fail this file;
//   6. the registration seam refuses duplicate/unknown/malformed registrations and dispatches a leaf
//      DEFINED IN THIS FILE — no central conditional edit is needed to add a source family.
//
// ── WHY THE SUBPROCESS ARM IS THE EVIDENCE, NOT THE DOCUMENT'S OWN CLAIM ──────────────────────
// `sideEffects: {modelCalls:"none", …}` is a declaration; a declaration structurally cannot be false
// (硬规则 4). The sentinel PATH is the FALSIFIABLE half: if the probe spawned a launcher, the marker
// appears. The document's declaration is then COMPARED to that observation — the two must agree.
//
// Run: node --test plugin/test/domain-history-contract.test.mjs
//      (or `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs`)

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const FIXTURE_PATH = path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-contract.json");

const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const CAP = await import(mod("packages/quay/src/semantic/domain-history/capabilities.ts"));
const REG = await import(mod("packages/quay/src/semantic/domain-history/registry.ts"));
const { sha256Hex } = await import(mod("packages/quay/src/kernel/sha256.ts"));

const canonical = (value) => C.canonicalJson(value);
const clone = (value) => JSON.parse(JSON.stringify(value));
const fixtureRaw = fs.readFileSync(FIXTURE_PATH, "utf8");

// ── a minimal valid report the negative arms mutate ─────────────────────────────────────────
const EMPTY_COLLECTION = () => ({ state: "unimported", reason: "no collector ships at the contract stage", items: [], omitted: null });

function minimalIdentity() {
  return {
    workspaceScope: "ws:0f1e2d3c4b5a6978",
    analysisId: "analysis/domain-history-probe/v1",
    runId: null,
    reportId: null,
    sourceHash: "1".repeat(64),
    reportHash: null,
    observedThrough: null,
    clocks: {
      event: { basis: "event", precision: "unknown", at: null, interval: null },
      observed: { basis: "observed", precision: "unknown", at: null, interval: null },
      generated: { basis: "generated", precision: "second", at: "2026-12-30T00:00:00Z", interval: null },
    },
  };
}

function minimalReport() {
  return C.sealReportIdentity({
    schema: C.DOMAIN_HISTORY_SCHEMA,
    contractVersion: C.DOMAIN_HISTORY_CONTRACT_VERSION,
    producerVersion: C.DOMAIN_HISTORY_PRODUCER_VERSION,
    analysis: { kind: "domain-history", synthesis: "none", modelCalls: 0 },
    selection: { mode: "all-tasks", roots: [], closure: null, resolvedIds: ["quay-001"], exclusions: [], displayWindow: null },
    coverage: [
      {
        source: "task",
        state: "unimported",
        authority: "unknown",
        authorityByField: [],
        recordCount: null,
        observedThrough: null,
        diagnostics: ["the task collector ships in a later cohort task"],
      },
    ],
    taskSemantics: EMPTY_COLLECTION(),
    themes: EMPTY_COLLECTION(),
    relations: EMPTY_COLLECTION(),
    developments: EMPTY_COLLECTION(),
    openItems: EMPTY_COLLECTION(),
    comparison: null,
    identity: minimalIdentity(),
  });
}

function resealed(report) {
  return C.sealReportIdentity(report);
}

function codesOf(document) {
  const result = C.validateDomainReport(document);
  return result.ok ? [] : result.issues.map((issue) => issue.code);
}

function assertRefused(document, code, label) {
  const codes = codesOf(document);
  assert.ok(codes.includes(code), `${label}: expected refusal ${code}, saw ${JSON.stringify(codes)}`);
}

/** A positive arm always validates a RESEALED copy: the arms below mutate a base document to build
 *  their shape, and an accidental stale hash would otherwise turn a shape assertion into a hash
 *  assertion (the hash defect has its own arm). */
function assertAccepted(document, label) {
  const result = C.validateDomainReport(resealed(clone(document)));
  assert.equal(result.ok, true, result.ok ? label : `${label}: ${JSON.stringify(result.issues)}`);
}

const OBSERVED_THROUGH = "2026-12-29T00:00:00Z";

function observedClock(at = OBSERVED_THROUGH) {
  return { basis: "observed", precision: "second", at, interval: null };
}

function subject(localId = "subj/quay-001", subjectId = "task:quay-001") {
  return { localId, state: "resolved", subjectId, label: localId };
}

function evidenceRef(evidenceId = "ev-1", ref = "quay-001", excerpt = "a cited sentence from the frozen source") {
  return {
    evidenceId,
    locator: { workspaceScope: "ws:0f1e2d3c4b5a6978", source: "task", ref, selector: null },
    spans: [{ start: 0, end: excerpt.length, rawHash: "2".repeat(64), excerpt, excerptHash: sha256Hex(excerpt) }],
    observedAt: observedClock(),
  };
}

function themeRecord(themeId = "theme-01") {
  return { themeId, labels: ["alpha", "beta"], members: [{ subject: subject(), labels: ["alpha", "beta", "gamma"] }], evidence: [] };
}

// A report that HAS taken a reading: evaluated collection + cutoff, so invariants about
// observedThrough are exercised by the same base as the negative arms.
function evaluatedReport() {
  const report = minimalReport();
  report.coverage = [
    {
      source: "task",
      state: "evaluated-nonzero",
      authority: "mixed",
      authorityByField: [{ field: "status", authority: "ref" }, { field: "body", authority: "worktree" }],
      recordCount: 1,
      observedThrough: OBSERVED_THROUGH,
      diagnostics: ["1 of 1 resolved id read"],
    },
  ];
  report.themes = { state: "evaluated-nonzero", reason: null, items: [themeRecord()], omitted: null };
  report.relations = { state: "evaluated-nonzero", reason: null, items: [relationRecord()], omitted: null };
  report.developments = { state: "evaluated-nonzero", reason: null, items: [developmentRecord()], omitted: null };
  report.openItems = { state: "evaluated-nonzero", reason: null, items: [openItemRecord()], omitted: null };
  report.taskSemantics = { state: "evaluated-nonzero", reason: null, items: [taskSemanticsRecord()], omitted: null };
  report.identity.observedThrough = OBSERVED_THROUGH;
  report.identity.clocks.observed = observedClock();
  return resealed(report);
}

function relationRecord() {
  return {
    relationId: "rel-1",
    kind: "plantuml.arrow|left-to-right",
    direction: "reverse",
    from: subject("subj/quay-001", "task:quay-001"),
    to: { localId: "subj/external", state: "unresolved", subjectId: null, label: "upstream" },
    labels: ["uses"],
    evidence: [evidenceRef("ev-1"), evidenceRef("ev-2", "quay-002", "a second, independent citation")],
  };
}

function developmentRecord() {
  return {
    developmentId: "dev-1",
    subject: subject(),
    field: "status",
    from: "todo",
    to: "ready",
    change: "changed",
    at: { basis: "event", precision: "day", at: "2026-12-20", interval: null },
    evidence: [evidenceRef()],
  };
}

function openItemRecord() {
  return {
    openItemId: "open-1",
    subject: { localId: "subj/external", state: "unresolved", subjectId: null, label: "upstream" },
    kind: "unresolved-lineage",
    openedAt: { basis: "observed", precision: "day", at: "2026-12-10", interval: null },
    closedAt: null,
    observedThrough: OBSERVED_THROUGH,
    evidence: [evidenceRef()],
  };
}

function taskSemanticsRecord() {
  return {
    taskId: "quay-001",
    subject: subject(),
    status: { value: "ready", authority: "ref" },
    labels: { value: ["gap"], authority: "worktree" },
    bodyHash: { value: "3".repeat(64), authority: "worktree" },
    sections: [{ slot: "ac", heading: "Acceptance Criteria", state: "present", contentHash: "4".repeat(64) }],
    evidence: [evidenceRef()],
  };
}

// ── 1. the committed fixture, evaluated by the shipping evaluator ───────────────────────────
test("fixture: every committed case evaluates to its own declared reading through the shipping evaluator", () => {
  const bundle = JSON.parse(fixtureRaw);
  const shape = C.validateContractFixture(bundle);
  assert.equal(shape.ok, true, shape.ok ? "" : JSON.stringify(shape.issues));
  const names = Object.keys(bundle.cases);
  assert.ok(names.length >= 15, `expected a substantial sample set, found ${names.length} case(s)`);
  const failures = [];
  for (const name of names) {
    const evaluation = C.evaluateFixtureCase(bundle, name);
    if (!evaluation.ok) failures.push(`${name}: refused (${evaluation.code}) ${evaluation.reason}`);
    else if (!evaluation.evaluation.pass) failures.push(`${name}: ${evaluation.evaluation.reason}`);
  }
  assert.deepEqual(failures, [], `fixture cases that did not read as declared: ${failures.join(" | ")}`);
  // A case name that does not exist is a NAMED refusal, ⛔ not a silently skipped check.
  const missing = C.evaluateFixtureCase(bundle, "no-such-case");
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "fixture-case-missing");
  // A dangling cursor reportRef is also named (the pointer is resolved by the shipping materializer).
  const dangling = clone(bundle);
  dangling.cases["cursor-valid"].document = { reportRef: "nope", cursor: { schema: C.DOMAIN_HISTORY_CURSOR_SCHEMA }, querySnapshot: "q" };
  const danglingEvaluation = C.evaluateFixtureCase(dangling, "cursor-valid");
  assert.equal(danglingEvaluation.ok, false);
  assert.equal(danglingEvaluation.code, "fixture-report-ref-unresolved");
});

// ── 2. losslessness: 16 multilabel themes, original relation kinds, byte-identical round trip ─
test("representative reading: 16 many-label themes, original relation kinds/directions, multi-evidence, and a byte-identical round trip", () => {
  const bundle = JSON.parse(fixtureRaw);
  const document = bundle.cases["representative-lossless-multilabel"].document;
  assertAccepted(document, "the representative document");

  // 16 themes, and at least one theme whose labels are many (the 「多标签」 claim), plus a member
  // that itself carries several labels (a multi-label member is not reduced to one).
  assert.equal(document.themes.items.length, 16, "the representative report must carry exactly 16 themes");
  const multiLabelThemes = document.themes.items.filter((theme) => theme.labels.length > 1);
  assert.ok(multiLabelThemes.length >= 2, `expected several many-label themes, found ${multiLabelThemes.length}`);
  const multiLabelMembers = document.themes.items.flatMap((theme) => theme.members).filter((member) => member.labels.length > 1);
  assert.ok(multiLabelMembers.length >= 1, "expected at least one multi-label theme member");

  // Relations keep the ORIGINAL kind verbatim, an explicit direction, and one-or-more evidence refs.
  const plantuml = document.relations.items.find((relation) => relation.kind.startsWith("plantuml."));
  assert.ok(plantuml, "the representative report must carry the original plantuml relation kind");
  assert.equal(plantuml.kind, "plantuml.arrow|left-to-right", "the kind must NOT be normalized");
  assert.equal(plantuml.direction, "reverse", "the original direction must survive");
  assert.ok(plantuml.evidence.length >= 2, "the multi-evidence relation must keep BOTH references");

  // Round trip: canonical bytes → parse → canonical bytes must be IDENTICAL, with labels and
  // members intact step by step (losslessness is a measurement here, not a promise).
  const once = canonical(document);
  const parsed = C.parseDomainReport(once);
  assert.equal(parsed.ok, true, parsed.ok ? "" : JSON.stringify(parsed.issues));
  assert.equal(canonical(parsed.value), once, "the canonical round trip must be byte-identical");
  assert.deepEqual(parsed.value.themes.items.map((theme) => theme.labels), document.themes.items.map((theme) => theme.labels));
  assert.deepEqual(
    parsed.value.themes.items.map((theme) => theme.members.map((member) => member.labels)),
    document.themes.items.map((theme) => theme.members.map((member) => member.labels)),
  );
});

// ── 3. absent ≠ evaluated-zero (the defect this contract exists for) ────────────────────────
test("absent relations and evaluated-zero relations are DIFFERENT documents and cannot be relabelled into each other", () => {
  const bundle = JSON.parse(fixtureRaw);
  const omitted = C.evaluateFixtureCase(bundle, "relations-omitted-legacy-plantuml");
  const empty = C.evaluateFixtureCase(bundle, "relations-explicit-empty");
  assert.equal(omitted.ok && omitted.evaluation.pass, true);
  assert.equal(empty.ok && empty.evaluation.pass, true);
  assert.notEqual(omitted.evaluation.documentHash, empty.evaluation.documentHash, "the two readings must not canonicalise to the same bytes");

  const omittedDoc = bundle.cases["relations-omitted-legacy-plantuml"].document;
  const emptyDoc = bundle.cases["relations-explicit-empty"].document;
  assert.equal(omittedDoc.relations.state, "absent");
  assert.equal(emptyDoc.relations.state, "evaluated-zero");
  assert.ok(omittedDoc.relations.reason, "an absent collection names WHY nothing was collected");
  assert.equal(emptyDoc.relations.reason, null, "an evaluated collection carries no reason — an evaluation happened");

  // The collapse: state relabelled to `evaluated-zero` while the reason survives.
  const collapsed = clone(omittedDoc);
  collapsed.relations = { ...collapsed.relations, state: "evaluated-zero" };
  assertRefused(resealed(collapsed), "collection-state-mismatch", "absent relabelled as zero");
  // The mirror: an evaluated-empty collection carrying an "unsupported" reason is a different lie.
  const inventedReason = clone(emptyDoc);
  inventedReason.relations = { ...inventedReason.relations, reason: "never collected" };
  assertRefused(resealed(inventedReason), "collection-state-mismatch", "evaluated-zero carrying a reason");
});

// ── 4. the six-state vocabulary cannot collapse ─────────────────────────────────────────────
test("all six source states are accepted in their own shape and refused in every other", () => {
  const base = evaluatedReport();

  const collectionVariants = [
    { state: "absent", reason: "the source is not there", items: [], omitted: null },
    { state: "unsupported", reason: "Quay never collects this family", items: [], omitted: null },
    { state: "unimported", reason: "the collector ships later", items: [], omitted: null },
    { state: "truncated", reason: "stopped at the declared depth", items: [], omitted: 4 },
    { state: "evaluated-zero", reason: null, items: [], omitted: null },
    { state: "evaluated-nonzero", reason: null, items: [themeRecord()], omitted: null },
  ];
  for (const variant of collectionVariants) {
    const document = clone(base);
    document.themes = variant;
    assertAccepted(document, `themes in state ${variant.state}`);
  }

  const coverageVariants = [
    { state: "absent", recordCount: null, diagnostics: ["no such source in this workspace"] },
    { state: "unsupported", recordCount: null, diagnostics: ["never collected by Quay"] },
    { state: "unimported", recordCount: null, diagnostics: ["collector not written yet"] },
    { state: "truncated", recordCount: null, diagnostics: ["read stopped at depth 2"] },
    { state: "evaluated-zero", recordCount: 0, diagnostics: ["read it; it holds nothing"] },
    { state: "evaluated-nonzero", recordCount: 2, diagnostics: ["read 2 records"] },
  ];
  // The varied source is `goal` (which no evidence cites): a source read as `absent` has no bytes
  // to cite, so the state arm must not point existing citations at it — that contradiction has its
  // own arm below (`evidence-cites-absent-source`).
  for (const variant of coverageVariants) {
    const document = clone(base);
    document.coverage = [
      document.coverage[0],
      {
        source: "goal",
        authority: "ref",
        authorityByField: [{ field: "acceptance", authority: "ref" }],
        ...variant,
        observedThrough: variant.state.startsWith("evaluated") || variant.state === "truncated" ? OBSERVED_THROUGH : null,
      },
    ];
    assertAccepted(document, `coverage in state ${variant.state}`);
  }

  // The collapses, each named.
  const zeroWithNullCount = clone(base);
  zeroWithNullCount.coverage = [{ ...zeroWithNullCount.coverage[0], state: "evaluated-zero", recordCount: null }];
  assertRefused(zeroWithNullCount, "coverage-state-mismatch", "evaluated-zero with a null count");

  const absentWithZero = clone(base);
  absentWithZero.coverage = [{ ...absentWithZero.coverage[0], state: "absent", recordCount: 0, observedThrough: null, diagnostics: ["x"] }];
  assertRefused(absentWithZero, "coverage-state-mismatch", "absent with recordCount 0 (未测量 不得携带计数值)");

  const silentAbsent = clone(base);
  silentAbsent.coverage = [{ ...silentAbsent.coverage[0], state: "unimported", recordCount: null, observedThrough: null, diagnostics: [] }];
  assertRefused(silentAbsent, "coverage-state-missing-diagnostic", "unimported with no named diagnostic");

  const truncatedNoOmission = clone(base);
  truncatedNoOmission.themes = { state: "truncated", reason: "truncated", items: [], omitted: null };
  assertRefused(truncatedNoOmission, "truncated-without-omission", "truncated with no omitted count");

  const nonEvaluatedWithItems = clone(base);
  nonEvaluatedWithItems.themes = { state: "unsupported", reason: "never collected", items: [themeRecord()], omitted: null };
  assertRefused(nonEvaluatedWithItems, "collection-state-mismatch", "a non-evaluated collection carrying items");

  const evaluatedEmptyMislabelled = clone(base);
  evaluatedEmptyMislabelled.themes = { state: "evaluated-nonzero", reason: null, items: [], omitted: null };
  assertRefused(evaluatedEmptyMislabelled, "collection-state-mismatch", "evaluated-nonzero with no items");

  // An evaluated reading without an observation cutoff cannot be re-read later.
  const noCutoff = clone(base);
  noCutoff.identity.observedThrough = null;
  noCutoff.identity.clocks.observed = { basis: "observed", precision: "unknown", at: null, interval: null };
  assertRefused(noCutoff, "observed-through-missing", "an evaluated report with no observation cutoff");

  // A cutoff that disagrees with the observed clock is two answers to one question.
  const disagreeingCutoff = clone(base);
  disagreeingCutoff.identity.observedThrough = "2026-12-28T00:00:00Z";
  assertRefused(disagreeingCutoff, "observed-through-mismatch", "identity cutoff != observed clock");
});

// ── 5. clocks: basis × precision are orthogonal; intervals are readings ─────────────────────
test("clock basis and precision are orthogonal axes; coarse precision stays coarse and open intervals are stated", () => {
  const base = evaluatedReport();

  const accepted = [
    { basis: "event", precision: "day", at: "2026-12-20", interval: null },
    { basis: "observed", precision: "instant", at: "2026-12-29T00:00:00Z", interval: null },
    { basis: "generated", precision: "second", at: "2026-12-30T01:02:03.250+08:00", interval: null },
    { basis: "event", precision: "month", at: "2026-12", interval: null },
    { basis: "event", precision: "unknown", at: null, interval: null },
    { basis: "event", precision: "interval", at: null, interval: { start: "2026-12-01T00:00:00Z", end: null, openStart: false, openEnded: true } },
  ];
  for (const reading of accepted) {
    const document = clone(base);
    document.developments.items[0].at = reading;
    assertAccepted(document, `development at ${reading.basis}/${reading.precision}`);
  }

  const refused = [
    [{ basis: "event", precision: "day", at: "2026-12-20T00:00:00Z", interval: null }, "clock-precision-mismatch", "a day reading widened into an instant"],
    [{ basis: "event", precision: "second", at: "2026-12-20", interval: null }, "clock-precision-mismatch", "a second reading narrowed to a date"],
    [{ basis: "event", precision: "unknown", at: "2026-12-20T00:00:00Z", interval: null }, "unknown-clock-carries-instant", "unknown precision carrying an instant"],
    [{ basis: "event", precision: "interval", at: "2026-12-20T00:00:00Z", interval: { start: "2026-12-01T00:00:00Z", end: null, openStart: false, openEnded: true } }, "interval-requires-range", "interval precision carrying a single instant"],
    [{ basis: "event", precision: "interval", at: null, interval: { start: null, end: null, openStart: false, openEnded: true } }, "open-interval-inconsistent", "a null start NOT declared openStart"],
    [{ basis: "event", precision: "interval", at: null, interval: { start: "2026-12-31T00:00:00Z", end: "2026-12-01T00:00:00Z", openStart: false, openEnded: false } }, "interval-inverted", "an interval ending before it starts"],
    [{ basis: "wall-clock", precision: "day", at: "2026-12-20", interval: null }, "clock-basis-unknown", "a basis outside the three clocks"],
    [{ basis: "event", precision: "fortnight", at: "2026-12-20", interval: null }, "clock-precision-unknown", "a precision outside the vocabulary"],
  ];
  for (const [reading, code, label] of refused) {
    const document = clone(base);
    document.openItems.items[0].openedAt = reading;
    assertRefused(document, code, label);
  }

  // A clock may not be relabelled: the reading stored under `observed` must declare basis observed.
  const relabelled = clone(base);
  relabelled.identity.clocks.observed = { basis: "generated", precision: "second", at: OBSERVED_THROUGH, interval: null };
  assertRefused(relabelled, "clock-basis-mismatch", "the observed clock relabelled as generated");

  // A closed item may not be closed AFTER the report's observation cutoff.
  const closedLater = clone(base);
  closedLater.openItems.items[0].closedAt = observedClock("2026-12-30T00:00:00Z");
  assertRefused(closedLater, "closed-after-observation-cutoff", "a closure the report could not have observed");
});

// ── 6. relations first-class; claims strings refused ────────────────────────────────────────
test("relations keep their original kind/direction with one-or-more evidence refs, and claim-encoded structure is refused", () => {
  const base = evaluatedReport();
  assertAccepted(base, "a relation with an unresolved endpoint and two evidence refs");

  const noEvidence = clone(base);
  noEvidence.relations.items[0].evidence = [];
  assertRefused(noEvidence, "evidence-missing", "a relation with no citation");

  const noKind = clone(base);
  noKind.relations.items[0].kind = "";
  assertRefused(noKind, "relation-kind-empty", "a relation with no original kind");

  const badDirection = clone(base);
  badDirection.relations.items[0].direction = "sideways";
  assertRefused(badDirection, "relation-direction-unknown", "a direction outside the vocabulary");

  // Domain structure encoded as claims is refused: it is unqueryable and unverifiable.
  const encoded = clone(base);
  encoded.claims = ["quay-001 --uses--> quay-002"];
  assertRefused(encoded, "domain-structure-encoded-in-claims", "relations flattened into claim strings");

  // An unknown field is refused too: the field set is CLOSED, so a canonical round trip is lossless.
  const extraField = clone(base);
  extraField.relations.items[0].weight = 3;
  assertRefused(extraField, "unknown-field", "an unlisted relation field");
});

// ── 7. subject identity ─────────────────────────────────────────────────────────────────────
test("subject identity keeps report-local ids while resolved and unresolved lineage stay distinguishable", () => {
  const base = evaluatedReport();
  const unresolvedWithId = clone(base);
  unresolvedWithId.relations.items[0].to.subjectId = "task:quay-999";
  assertRefused(unresolvedWithId, "subject-unresolved-with-id", "unresolved lineage claiming a stable subject");

  const resolvedWithoutId = clone(base);
  resolvedWithoutId.relations.items[0].from.subjectId = null;
  assertRefused(resolvedWithoutId, "subject-resolved-without-id", "resolved with no stable id");

  const noLocalId = clone(base);
  noLocalId.relations.items[0].from.localId = "";
  assertRefused(noLocalId, "missing-field", "a subject with no report-local identity");

  // An unresolved subject still carries its localId — that is what keeps two unresolved
  // subjects distinguishable inside one report.
  assert.equal(base.relations.items[0].to.state, "unresolved");
  assert.ok(base.relations.items[0].to.localId.length > 0);
});

// ── 8. evidence locators and hash semantics ─────────────────────────────────────────────────
test("evidence locators are workspace-scoped, cannot escape the workspace, and excerpt hashes are checkable", () => {
  const base = evaluatedReport();

  const escapes = [
    ["../../etc/passwd", "locator-traversal"],
    ["/etc/passwd", "locator-absolute"],
    ["file:///etc/passwd", "locator-scheme"],
    ["~/secrets", "locator-home"],
  ];
  for (const [ref, code] of escapes) {
    const document = clone(base);
    document.relations.items[0].evidence[0].locator.ref = ref;
    assertRefused(document, code, `locator ref ${JSON.stringify(ref)}`);
  }

  const crossScope = clone(base);
  crossScope.relations.items[0].evidence[0].locator.workspaceScope = "ws:ffffffffffffffff";
  assertRefused(crossScope, "evidence-scope-mismatch", "an evidence locator from another workspace");

  const tamperedExcerpt = clone(base);
  tamperedExcerpt.relations.items[0].evidence[0].spans[0].excerpt = "a DIFFERENT sentence";
  assertRefused(tamperedExcerpt, "excerpt-hash-mismatch", "an excerpt whose hash does not cover it");

  const unmatchedPair = clone(base);
  delete unmatchedPair.relations.items[0].evidence[0].spans[0].excerptHash;
  assertRefused(unmatchedPair, "excerpt-hash-pairing", "an excerpt with no hash");

  const invertedSpan = clone(base);
  invertedSpan.relations.items[0].evidence[0].spans[0] = { ...invertedSpan.relations.items[0].evidence[0].spans[0], start: 40, end: 10 };
  assertRefused(invertedSpan, "span-offset-invalid", "an inverted span");

  // Citing a source that is not assessed (or is ABSENT) is refused: a citation must sit inside a
  // source that was actually read.
  const missingCoverage = clone(base);
  missingCoverage.relations.items[0].evidence[0].locator.source = "commit";
  assertRefused(missingCoverage, "coverage-missing-for-source", "evidence citing an unassessed source");

  const absentSource = clone(base);
  absentSource.coverage = [
    ...absentSource.coverage,
    { source: "session-ref", state: "absent", authority: "unknown", authorityByField: [], recordCount: null, observedThrough: null, diagnostics: ["no session refs here"] },
  ];
  absentSource.relations.items[0].evidence[0].locator.source = "session-ref";
  assertRefused(absentSource, "evidence-cites-absent-source", "evidence citing an absent source");

  // By-hash-only and empty-excerpt are DIFFERENT facts.
  const hashOnly = clone(base);
  hashOnly.relations.items[0].evidence[0].spans[0] = { start: 0, end: 10, rawHash: "5".repeat(64), excerpt: null, excerptHash: null };
  assertAccepted(hashOnly, "a span cited by hash only (no excerpt carried)");
  const emptyExcerpt = clone(base);
  emptyExcerpt.relations.items[0].evidence[0].spans[0] = { start: 0, end: 0, rawHash: "5".repeat(64), excerpt: "", excerptHash: sha256Hex("") };
  assertAccepted(emptyExcerpt, "a span carrying a PRESENT but EMPTY excerpt");
  assert.notEqual(C.canonicalJson(hashOnly.relations), C.canonicalJson(emptyExcerpt.relations));
});

// ── 9. derived readings: developments and comparison ─────────────────────────────────────────
test("development changes and comparison states are DERIVED from their values, never asserted", () => {
  const base = evaluatedReport();

  const lyingChange = clone(base);
  lyingChange.developments.items[0] = { ...lyingChange.developments.items[0], from: "todo", to: "todo", change: "changed" };
  assertRefused(lyingChange, "development-change-mismatch", "an unchanged pair labelled changed");

  const added = clone(base);
  added.developments.items[0] = { ...added.developments.items[0], from: null, to: "ready", change: "added" };
  assertAccepted(added, "an added development");
  const removedMislabelled = clone(base);
  removedMislabelled.developments.items[0] = { ...removedMislabelled.developments.items[0], from: "ready", to: null, change: "changed" };
  assertRefused(removedMislabelled, "development-change-mismatch", "a removed value labelled changed");

  const agreeing = clone(base);
  agreeing.comparison = {
    subject: subject(),
    basis: "ref against worktree",
    fields: [{ field: "status", left: { value: "ready", authority: "ref" }, right: { value: "ready", authority: "worktree" }, state: "agree" }],
    state: "agree",
  };
  assertAccepted(agreeing, "a really-agreeing comparison");

  const mislabelledAgree = clone(base);
  mislabelledAgree.comparison = {
    subject: subject(),
    basis: "ref against worktree",
    fields: [{ field: "status", left: { value: "ready", authority: "ref" }, right: { value: "done", authority: "worktree" }, state: "agree" }],
    state: "agree",
  };
  assertRefused(mislabelledAgree, "comparison-state-mismatch", "different values labelled agree");

  // 缺值 != 不一致: an unread side makes the field and the comparison `not-evaluated`, ⛔ not disagree.
  const notEvaluated = clone(base);
  notEvaluated.comparison = {
    subject: subject(),
    basis: "ref against an unreadable worktree",
    fields: [{ field: "status", left: { value: "ready", authority: "ref" }, right: { value: null, authority: "unknown" }, state: "not-evaluated" }],
    state: "not-evaluated",
  };
  assertAccepted(notEvaluated, "a not-evaluated comparison");
  const unknownAsDisagree = clone(notEvaluated);
  unknownAsDisagree.comparison.state = "disagree";
  assertRefused(unknownAsDisagree, "comparison-state-mismatch", "缺值 read as 不一致");

  // A value with no authority, or an authority with no value, are both refused.
  const valueNoAuthority = clone(base);
  valueNoAuthority.comparison = {
    subject: subject(),
    basis: "x",
    fields: [{ field: "status", left: { value: null, authority: "ref" }, right: { value: "ready", authority: "worktree" }, state: "not-evaluated" }],
    state: "not-evaluated",
  };
  assertRefused(valueNoAuthority, "missing-value-with-authority", "缺值 carrying a ref authority");
});

// ── 10. corpus selection vs display window ─────────────────────────────────────────────────
test("corpus selection is declared separately from display; a display window can never filter the corpus", () => {
  const base = evaluatedReport();

  const filtering = clone(base);
  filtering.selection.displayWindow = { affectsCorpus: true, from: null, to: null, basis: "last seven days" };
  assertRefused(filtering, "display-window-affects-corpus", "a display window that filters");

  const displayRestatingSelection = clone(base);
  displayRestatingSelection.selection.displayWindow = { affectsCorpus: false, from: null, to: null, basis: "display", roots: ["quay-001"] };
  assertRefused(displayRestatingSelection, "display-window-affects-corpus", "a display window restating the roots");

  const displayOnly = clone(base);
  displayOnly.selection.displayWindow = { affectsCorpus: false, from: "2026-12-01T00:00:00Z", to: OBSERVED_THROUGH, basis: "display-only window" };
  assertAccepted(displayOnly, "a display-only window");

  const allTasksWithRoots = clone(base);
  allTasksWithRoots.selection = { ...allTasksWithRoots.selection, mode: "all-tasks", roots: ["quay-001"] };
  assertRefused(allTasksWithRoots, "selection-mode-mismatch", "all-tasks narrowed by roots");

  const closureWithoutRule = clone(base);
  closureWithoutRule.selection = { mode: "closure", roots: ["quay-001"], closure: null, resolvedIds: ["quay-001"], exclusions: [], displayWindow: null };
  assertRefused(closureWithoutRule, "selection-closure-missing", "closure mode with no closure rule");

  const excludedAndResolved = clone(base);
  excludedAndResolved.selection.exclusions = [{ id: "quay-001", reason: "out of scope" }];
  assertRefused(excludedAndResolved, "exclusion-also-resolved", "an id both resolved and excluded");

  const unexplainedExclusion = clone(base);
  unexplainedExclusion.selection.exclusions = [{ id: "quay-002", reason: "" }];
  assertRefused(unexplainedExclusion, "missing-field", "an exclusion with no reason");
});

// ── 11. identity / content addressing ───────────────────────────────────────────────────────
test("report identity is content-addressed: a tampered copy is refused by name, and the id re-derives", () => {
  const base = evaluatedReport();
  assert.equal(base.identity.reportId, C.domainReportIdFor(base.identity.reportHash), "reportId must be the content address of reportHash");
  assert.equal(C.computeReportHash(base), base.identity.reportHash, "the hash must cover the document it is attached to");

  const tampered = clone(base);
  tampered.openItems.items[0].kind = "something-else";
  assertRefused(tampered, "report-hash-mismatch", "an edited document keeping its old hash");

  // reportId is one of the two DERIVED fields the hash blanks, so a wrong id keeps the hash valid
  // while the id itself no longer follows from it — exactly the reading this arm pins.
  const wrongId = clone(base);
  wrongId.identity.reportId = "domain-report:0000000000000000";
  assert.equal(codesOf(wrongId).includes("report-hash-mismatch"), false, "the hash must not be what catches a wrong id");
  assertRefused(wrongId, "report-id-mismatch", "a reportId that is not the content address");

  const wrongVersion = clone(base);
  wrongVersion.contractVersion = "quay-domain-history-contract/v0";
  assertRefused(resealed(wrongVersion), "contract-version-mismatch", "a document under semantics the validator does not know");

  const wrongSchema = clone(base);
  wrongSchema.schema = "quay-domain-history-report/v0";
  assertRefused(resealed(wrongSchema), "schema-mismatch", "an earlier schema");

  // 「零模型」 and 「没有模型调用」 must be one statement.
  const syntheticCalls = clone(base);
  syntheticCalls.analysis = { kind: "domain-history", synthesis: "none", modelCalls: 3 };
  assertRefused(resealed(syntheticCalls), "synthesis-calls-mismatch", "synthesis=none with modelCalls=3");
});

// ── 12. claims-only domain reading ─────────────────────────────────────────────────────────
test("a claims-only domain reading says unimported everywhere and never fakes an empty domain", () => {
  const bundle = JSON.parse(fixtureRaw);
  const document = bundle.cases["claims-only-domain-unsupported"].document;
  assertAccepted(document, "the claims-only reading");
  for (const name of C.DOMAIN_COLLECTIONS) {
    assert.equal(document[name].state, "unimported", `${name} must read unimported`);
    assert.ok(document[name].reason, `${name} must name WHY nothing was collected`);
    assert.equal(document[name].items.length, 0);
  }
  assert.equal(document.comparison, null, "no comparison is fabricated when nothing was compared");
  assert.equal(document.identity.observedThrough, null, "no observation cutoff is claimed when nothing was read");
  const states = new Set(C.DOMAIN_COLLECTIONS.map((name) => document[name].state));
  assert.deepEqual([...states], ["unimported"], "every collection reads the SAME non-evaluated state");
  assert.notEqual(document.relations.state, "evaluated-zero", "从未接入 must not read as 采集到零条");
});

// ── 13. capability probe, subprocess, sentinel PATH ────────────────────────────────────────
function writeSentinels(dir, markerDir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(markerDir, { recursive: true });
  const names = ["claude", "git", "bash", "sh", "node", "quay-launch.sh", "curl"];
  for (const name of names) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `#!/bin/sh\n: > "${path.join(markerDir, name + ".fired")}"\nexit 0\n`);
    fs.chmodSync(file, 0o755);
  }
  return names;
}

function runCapabilities(args, cwd, env) {
  return spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CLI, "report", "capabilities", ...args], {
    cwd,
    encoding: "utf8",
    timeout: 180_000,
    env,
  });
}

test("capability probe (subprocess): zero model/launcher calls, no run or latest writes, and machine fields read from the contract", () => {
  const work = makeTmpDir("domain-history-capabilities");
  const binDir = path.join(work, "bin");
  const markerDir = path.join(work, "markers");
  const workspace = path.join(work, "workspace");
  const home = path.join(work, "home");
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const sentinels = writeSentinels(binDir, markerDir);

  // PATH holds ONLY sentinel binaries: if the probe spawned a launcher, a marker appears.
  const env = { PATH: binDir, HOME: home, TMPDIR: home, QUAY_TEST_NO_PROVIDER: "1" };
  const result = runCapabilities(["--json"], workspace, env);
  assert.equal(result.status, 0, `capability probe must exit 0 (stderr: ${result.stderr})`);

  const fired = fs.readdirSync(markerDir);
  assert.deepEqual(fired, [], `no launcher may be spawned; these sentinels fired: ${fired.join(", ")} (checked: ${sentinels.join(", ")})`);
  assert.deepEqual(fs.readdirSync(workspace), [], "the probe must not create anything in the workspace (no .quay, no run, no latest pointer)");
  assert.equal(fs.existsSync(path.join(workspace, ".quay", "reports")), false, "no report store may be initialised");

  const document = JSON.parse(result.stdout);
  const shipping = CAP.buildCapabilitiesDocument();
  assert.equal(shipping.ok, true);
  assert.equal(canonical(document), canonical(shipping.document), "the CLI document must BE the shipping capability document (no second implementation)");

  // The declaration is compared to the observation above — the two must agree.
  assert.deepEqual(document.sideEffects, { modelCalls: "none", runWrites: "none", latestWrites: "none" });

  // Machine fields come from the contract module, not from a retyped table.
  const surface = C.describeDomainContract();
  assert.deepEqual(document.contract.sourceStates, surface.sourceStates);
  assert.deepEqual(document.contract.sourceKinds, surface.sourceKinds);
  assert.deepEqual(document.contract.fieldAuthorities, surface.fieldAuthorities);
  assert.deepEqual(document.contract.clockBases, surface.clockBases);
  assert.deepEqual(document.contract.clockPrecisions, surface.clockPrecisions);
  assert.deepEqual(document.contract.relationDirections, surface.relationDirections);
  assert.deepEqual(document.contract.selectionModes, surface.selectionModes);
  assert.deepEqual(document.contract.collections, surface.collections);
  assert.deepEqual(document.contract.comparisonStates, surface.comparisonStates);
  assert.deepEqual(document.contract.cursorStates, surface.cursorStates);
  assert.equal(document.contract.reportSchema, C.DOMAIN_HISTORY_SCHEMA);
  assert.equal(document.contract.contractVersion, C.DOMAIN_HISTORY_CONTRACT_VERSION);
  assert.equal(document.evaluated, true);
  assert.equal(document.defaultKind, "report-claims");
  assert.equal(document.requestedKind, null);

  // The domain kind is honestly advertised: contract yes, generator no.
  const domain = document.kinds.find((kind) => kind.kind === "domain-history");
  assert.ok(domain, "the domain-history kind must be advertised");
  const run = domain.operations.find((operation) => operation.operation === "run");
  assert.equal(run.state, "unsupported", "the contract stage has NO generator; advertising run would be the defect Q1 prevents");
  assert.equal(domain.operations.find((operation) => operation.operation === "publish").state, "unsupported");
  assert.equal(domain.operations.find((operation) => operation.operation === "contract-validate").state, "implemented");
  const evaluatedSources = document.kinds.flatMap((kind) => kind.sources).filter((source) => source.state.startsWith("evaluated"));
  assert.deepEqual(evaluatedSources, [], "no collector ships at the contract stage, so no source may be advertised as evaluated");
});

test("capability probe (subprocess): an unknown kind is a named nonzero refusal that writes nothing", () => {
  const work = makeTmpDir("domain-history-capabilities-unknown-kind");
  const binDir = path.join(work, "bin");
  const markerDir = path.join(work, "markers");
  const workspace = path.join(work, "workspace");
  fs.mkdirSync(workspace, { recursive: true });
  writeSentinels(binDir, markerDir);
  const env = { PATH: binDir, HOME: path.join(work, "home"), TMPDIR: path.join(work, "home") };
  fs.mkdirSync(env.HOME, { recursive: true });

  const result = runCapabilities(["--kind", "not-a-kind", "--json"], workspace, env);
  assert.notEqual(result.status, 0, "an unknown kind must be a NONZERO exit");
  assert.equal(result.status, 1, `expected exit 1 (refusal), got ${result.status}`);
  const refusal = JSON.parse(result.stdout);
  assert.equal(refusal.evaluated, false, "a refusal is not an evaluated reading");
  assert.equal(refusal.refusal, "unknown-kind");
  assert.equal(refusal.kind, "not-a-kind");
  assert.deepEqual(refusal.supportedKinds.sort(), [...C.ANALYSIS_KINDS].sort());
  assert.equal(refusal.kinds, undefined, "a refusal must not carry an empty kinds array (它会被读成「没有能力」)");

  assert.deepEqual(fs.readdirSync(markerDir), [], "the refusal path must spawn nothing either");
  assert.deepEqual(fs.readdirSync(workspace), [], "the refusal path must write nothing");

  // The known kind is ADDRESSED, not filtered: all kinds are still listed.
  const addressed = runCapabilities(["--kind", "domain-history", "--json"], workspace, env);
  assert.equal(addressed.status, 0);
  const addressedDoc = JSON.parse(addressed.stdout);
  assert.equal(addressedDoc.requestedKind, "domain-history");
  assert.deepEqual(addressedDoc.kinds.map((kind) => kind.kind).sort(), [...C.ANALYSIS_KINDS].sort());

  // Text mode renders the SAME document (never a second source of truth).
  const text = runCapabilities([], workspace, env);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /quay report capabilities/);
  assert.match(text.stdout, /domain-history — planned/);
});

// ── 14. the registration seam ───────────────────────────────────────────────────────────────
test("registry: an externally defined leaf dispatches without a central conditional, and duplicate/unknown/malformed registrations refuse", () => {
  const registry = REG.createFactSourceRegistry();
  // A leaf DEFINED HERE — not in registry.ts and not in contract.ts. If dispatch needed a central
  // `switch`, this registration could not work without editing that switch.
  const leaf = {
    source: "commit",
    registrationId: "test/commit-leaf/v1",
    state: "unimported",
    collect: (input) => ({
      source: "commit",
      state: "unimported",
      recordCount: null,
      diagnostics: [`the test leaf was asked for scope ${input.workspaceScope}`],
      records: [],
    }),
  };
  assert.deepEqual(REG.registerFactSource(registry, leaf), { ok: true });

  const dispatched = REG.dispatchFactSource(registry, "commit", { workspaceScope: "ws:test", analysisId: "analysis/test", sourceHash: null, resolvedIds: [] });
  assert.equal(dispatched.ok, true, dispatched.ok ? "" : `${dispatched.code}: ${dispatched.reason}`);
  assert.equal(dispatched.registrationId, "test/commit-leaf/v1");
  assert.equal(dispatched.reading.state, "unimported");
  assert.match(dispatched.reading.diagnostics[0], /ws:test/);

  // A second leaf for the same family: refused by name.
  const duplicate = REG.registerFactSource(registry, { ...leaf, registrationId: "test/commit-leaf/v2" });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.code, "duplicate-registration");

  // A family outside the contract vocabulary: refused by name (not silently stored).
  const unknown = REG.registerFactSource(registry, { ...leaf, source: "accounts", registrationId: "test/accounts/v1" });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, "unknown-source");

  // A registration with no collector advertises a capability it does not have.
  const malformed = REG.registerFactSource(registry, { source: "event", registrationId: "test/no-collect/v1", state: "unimported" });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.code, "malformed-registration");

  // Dispatching a KNOWN family that nothing registered is its own refusal — 「没有登记」 is not
  // 「采集到零条」.
  const unregistered = REG.dispatchFactSource(registry, "attempt", { workspaceScope: "ws:test", analysisId: "analysis/test", sourceHash: null, resolvedIds: [] });
  assert.equal(unregistered.ok, false);
  assert.equal(unregistered.code, "unregistered-source");

  // A leaf that returns a lie about its own reading is refused, not trusted.
  const lying = REG.createFactSourceRegistry();
  REG.registerFactSource(lying, {
    source: "task",
    registrationId: "test/lying-leaf/v1",
    state: "unimported",
    collect: () => ({ source: "task", state: "evaluated-zero", recordCount: 0, diagnostics: [], records: [{ unexpected: true }] }),
  });
  const lie = REG.dispatchFactSource(lying, "task", { workspaceScope: "ws:test", analysisId: "analysis/test", sourceHash: null, resolvedIds: [] });
  assert.equal(lie.ok, false);
  assert.equal(lie.code, "reading-invalid");
  assert.match(lie.reason, /NO records|records/);
});

// ── 15. the capability document is DERIVED ─────────────────────────────────────────────────
test("capabilities are derived from the registries: an injected registration changes the advertisement", () => {
  const factSources = REG.createFactSourceRegistry();
  REG.registerFactSource(factSources, {
    source: "commit",
    registrationId: "test/commit-leaf/v1",
    state: "unimported",
    collect: () => ({ source: "commit", state: "unimported", recordCount: null, diagnostics: ["test leaf"], records: [] }),
  });
  const derived = CAP.buildCapabilitiesDocument({ factSources });
  assert.equal(derived.ok, true, derived.ok ? "" : `${derived.code}: ${derived.reason}`);
  const commitRow = derived.document.kinds[0].sources.find((source) => source.source === "commit");
  assert.equal(commitRow.registrationId, "test/commit-leaf/v1", "the advertisement must follow the registry, not a hardcoded table");
  assert.equal(commitRow.state, "unimported");
  const shippingCommit = CAP.buildCapabilitiesDocument().document.kinds[0].sources.find((source) => source.source === "commit");
  assert.equal(shippingCommit.registrationId, null, "the SHIPPING registry ships no collector — never advertise one");

  // A contract kind with no registered analyzer is `unregistered-kind`, distinct from `unknown-kind`.
  const emptyAnalyzers = REG.createAnalyzerRegistry();
  const unregistered = CAP.buildCapabilitiesDocument({ kind: "domain-history", analyzers: emptyAnalyzers });
  assert.equal(unregistered.ok, false);
  assert.equal(unregistered.code, "unregistered-kind");
  const unknown = CAP.buildCapabilitiesDocument({ kind: "not-a-kind" });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, "unknown-kind");
  assert.notEqual(unregistered.code, unknown.code, "「契约内但未实现」 and 「不在契约里」 are different refusals");

  // Registering an analyzer from outside is enough for it to be advertised — no central edit.
  const analyzers = REG.createAnalyzerRegistry();
  const registration = REG.registerAnalyzer(analyzers, {
    kind: "domain-history",
    registrationId: "test/domain-analyzer/v1",
    schema: C.DOMAIN_HISTORY_SCHEMA,
    state: "planned",
    operations: [{ operation: "run", state: "unsupported", note: "not implemented; the seam is what is under test" }],
  });
  assert.deepEqual(registration, { ok: true });
  assert.equal(REG.registerAnalyzer(analyzers, { kind: "domain-history", registrationId: "test/dup", schema: "x", state: "planned", operations: [{ operation: "run", state: "unsupported", note: "dup" }] }).code, "duplicate-registration");
  assert.equal(REG.registerAnalyzer(analyzers, { kind: "no-kind", registrationId: "x", schema: "x", state: "planned", operations: [] }).code, "unknown-kind");
});

// ── 16. anti-rollback: the legacy claims report is untouched ────────────────────────────────
test("anti-rollback: the legacy claims kind, schema, snapshot and latest pointer are unchanged and the domain kind claims no coverage", async () => {
  assert.equal(C.DEFAULT_ANALYSIS_KIND, "report-claims", "an unaddressed caller must still get the claims report");
  assert.equal(C.ANALYSIS_KINDS[0], "report-claims");

  const runStore = await import(mod("packages/quay/src/report/report-run-store.ts"));
  const snapshot = await import(mod("packages/quay/src/report/report-snapshot.ts"));
  const layout = await import(mod("packages/quay/src/report/run-store/layout.ts"));
  assert.equal(runStore.REPORT_DOC_SCHEMA, "quay-report/v1");
  assert.equal(snapshot.REPORT_SNAPSHOT_SCHEMA, "quay-report-snapshot/v1");
  assert.equal(layout.REPORT_LAYOUT.latestFile, path.join(".quay", "reports", "latest.json"));

  const document = CAP.buildCapabilitiesDocument();
  assert.equal(document.ok, true);
  const claims = document.document.kinds.find((kind) => kind.kind === "report-claims");
  assert.equal(claims.isDefault, true);
  assert.equal(claims.state, "implemented");
  assert.equal(claims.schema, "quay-report/v1", "the claims kind's schema must not move");
  assert.ok(claims.operations.every((operation) => operation.state === "implemented"), "the shipped claims operations stay implemented");

  const domain = document.document.kinds.find((kind) => kind.kind === "domain-history");
  assert.equal(domain.isDefault, false);
  for (const operation of domain.operations) {
    if (["run", "publish"].includes(operation.operation)) assert.equal(operation.state, "unsupported", `${operation.operation} must stay unsupported at the contract stage`);
  }
  const implementedSources = domain.sources.filter((source) => source.state.startsWith("evaluated"));
  assert.deepEqual(implementedSources, [], "the domain kind may not advertise unimplemented coverage");
  // A validated capability document is a reading of the SHAPE, never of generator availability.
  assert.equal(C.validateCapabilitiesDocument(document.document).ok, true);
});
