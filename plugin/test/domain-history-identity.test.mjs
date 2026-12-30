// @test-group engine
// plugin/test/domain-history-identity.test.mjs — AC-1106's WITNESS
// (task gap-domain-history-identity-legacy-report-compat; GOAL-932 Q6).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// Two identity layers, one lossless import, and a graph-independence claim that is measured rather
// than promised. Every clause has an arm that can be FALSE:
//
//   1 LEGACY-IMPORT      an OLD THSR report supplied as frozen bytes imports with its producer,
//                        version, `generatedAt`, snapshot/input addresses and full report hash
//                        BOUND, its unknown top-level/theme fields preserved VERBATIM, and
//                        `preserved.document` deep-equal to `JSON.parse(bytes)` — the importer adds
//                        a layer, it does not rewrite the producer's data or relabel it as fresh.
//   2 REFUSALS           a stale `reportHash`, an unknown schema/version, an absent producer, a
//                        missing workspace scope and a CLAIMS-ONLY report are each refused by their
//                        OWN name (claims are not domain structure).
//   3 COLLECTIONS        a legacy report that OMITS `relations`, one that carries `relations: []`
//                        and one that carries three are three different documents (`absent` with
//                        count `null`, `evaluated-zero` with `0`, `evaluated-nonzero` with `3`);
//                        multi-label members keep their full label set; developments and open items
//                        keep every field.
//   4 SCOPED-IDENTITY    one local id in two workspaces/runs is two nodes; every edge/anchor/
//                        evidence reference goes through the EXPLICIT remap table, and a reference
//                        with no entry is refused by name rather than passed through.
//   5 SUBJECTS           two declarations over the SAME anchors stay TWO unresolved subjects (each
//                        naming the other as a possible match); a stable id is minted only by an
//                        evidence-bearing merge, which replays to the same id; a merge with no
//                        evidence is refused; a split records lineage.
//   6 RAW-RELATIONS      `same-theme` / `complements` / `precedes` come back through the DOMAIN
//                        lookup with their kind, direction and evidence intact — `complements` is
//                        not weakened to `relates_to`, `same-theme` merges NOTHING, model authority
//                        is not promoted to mechanical, and an unknown kind is preserved with an
//                        explicit unsupported-vocabulary mapping.
//   7 GRAPHLESS          with the whole `.quay/semantic-graph` directory REMOVED, and then with it
//                        replaced by a corrupt file, import + identity + DOMAIN queries +
//                        authoritative publication produce the SAME domain hash, and the published
//                        artifact verifies FROM DISK.
//   8 CONTROLS-BITE      a normalized relation kind, a dropped direction, a dropped evidence ref, a
//                        promoted authority and a graph-requiring shim are each DETECTED — so the
//                        graphless arm above is a measurement, not a tautology.
//   9 TAMPER             a document whose domain hash / node id / evidence anchor / authority was
//                        edited is refused by name; the genuine one verifies.
//  10 CRITERION          `node scripts/analysis/domain-history-identity.mjs --check` exits 0, and
//                        each injected control failure turns exactly its OWN arm red.
//  11 ANTIROLLBACK       the legacy claims default is unchanged and neither new module imports the
//                        graph layer or the report layer.
//
// Run: bash scripts/test.sh plugin/test/domain-history-identity.test.mjs
//      (⛔ no test spawns a model, no test runs a build, every workspace is an isolated mkdtemp)

import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-identity.mjs");
const FIXTURE_PATH = path.join(REPO_ROOT, "plugin", "test", "fixtures", "domain-history-legacy-reports.json");
const DOMAIN_DIR = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "domain-history");

const LI = await import(mod("packages/quay/src/semantic/domain-history/legacy-import.ts"));
const ID = await import(mod("packages/quay/src/semantic/domain-history/identity.ts"));
const C = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const FIXTURE = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
const WS_A = workspaceScopeFor(makeTmpDir("q6-scope-a"));
const WS_B = workspaceScopeFor(makeTmpDir("q6-scope-b"));

/** The exact bytes of one fixture variant (the same serialization the importer will hash). */
function variantBytes(name) {
  const variant = FIXTURE.variants[name];
  assert.ok(variant, `the fixture carries no variant ${JSON.stringify(name)}`);
  return JSON.stringify(variant.report, null, 2);
}

function importFixture(name, overrides = {}) {
  return LI.importLegacyDomainReport({
    bytes: variantBytes(name),
    workspaceScope: WS_A,
    sourcePath: `fixtures/${name}.json`,
    ...overrides,
  });
}

function importedDocument(name, overrides = {}) {
  const result = importFixture(name, overrides);
  assert.equal(result.ok, true, `importing ${name} refused: ${result.code ?? ""} ${result.reason ?? ""}`);
  return result.value;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Mutate a deep path inside a value (test-local; the clones above keep the fixture pristine). */
function setPath(target, dotted, value) {
  const parts = dotted.split(".");
  let cursor = target;
  for (const part of parts.slice(0, -1)) {
    const key = /^\d+$/.test(part) ? Number(part) : part;
    cursor = cursor[key];
  }
  const last = parts[parts.length - 1];
  cursor[/^\d+$/.test(last) ? Number(last) : last] = value;
  return target;
}

/** Canonical JSON + a fake-but-CONSISTENT rehash: the forgery style that only a semantic or a
 *  rederivation check can catch (a stale hash would be caught by the hash alone). */
function stableCanonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map((item) => stableCanonical(item)).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + stableCanonical(value[key])).join(",") + "}";
}

function rehashDocument(document) {
  const forged = clone(document);
  delete forged.identity.domainHash;
  delete forged.identity.documentId;
  const hash = "sha256:" + crypto.createHash("sha256").update(stableCanonical(forged), "utf8").digest("hex");
  forged.identity.domainHash = hash;
  forged.identity.documentId = "legacy-domain:" + hash.slice("sha256:".length, "sha256:".length + 16);
  return forged;
}

/** Re-derive every distinct evidence anchor key from the document's OWN items. */
function rederivedAnchors(document) {
  const anchors = new Set();
  const owners = [
    ...document.domain.themes.items.map((theme) => [`theme:${theme.themeId}`, theme.evidence]),
    ...document.domain.relations.items.map((relation) => [`relation:${relation.relationId}`, relation.evidence]),
    ...document.domain.developments.items.map((development) => [`development:${development.developmentId}`, development.evidence]),
    ...document.domain.openItems.items.map((item) => [`openItem:${item.openItemId}`, item.evidence]),
    ...document.domain.taskSemantics.items.map((task) => [`taskDevelopment:${task.taskId}`, task.evidence]),
  ];
  for (const [, evidenceList] of owners) {
    for (const evidence of Array.isArray(evidenceList) ? evidenceList : []) {
      anchors.add(`${evidence.taskId}\u001f${evidence.section}\u001f${evidence.span.start}\u001f${evidence.span.end}\u001f${evidence.rawHash}`);
    }
  }
  return [...anchors];
}

// ══ 1. LEGACY IMPORT: provenance bound, bytes untouched ══════════════════════════════════════

test("1a a legacy report imports with its producer/version/run-address/hash bound and its bytes preserved verbatim", () => {
  const bytes = variantBytes("full");
  const legacy = FIXTURE.variants.full.report;
  const document = importedDocument("full");

  // Producer + version + clocks: bound, never re-stamped.
  assert.equal(document.schema, LI.LEGACY_DOMAIN_IMPORT_SCHEMA);
  assert.equal(document.source.producerId, legacy.provider.id);
  assert.equal(document.source.producerModel, legacy.provider.model);
  assert.equal(document.source.schema, LI.LEGACY_REPORT_SCHEMA);
  assert.equal(document.source.schemaVersion, legacy.schemaVersion);
  assert.equal(document.source.promptVersion, legacy.promptVersion);
  assert.equal(document.source.generatedAt, legacy.generatedAt, "the legacy `generatedAt` is the legacy's own clock");
  assert.equal(document.source.snapshotHash, legacy.snapshotHash);
  assert.equal(document.source.inputHash, legacy.inputHash);
  assert.equal(document.source.mechanicalFactsHash, legacy.mechanicalFactsHash);
  assert.equal(document.source.reportHash, legacy.reportHash);
  assert.equal(document.source.reportHashRecomputed, LI.legacyReportHashOf(legacy));

  // ⛔ Not relabelled as freshly generated by Quay.
  assert.equal(document.identity.runId, null);
  assert.equal(document.identity.runIdSource, "legacy-report-carries-none");
  assert.equal(document.identity.analysisIdKind, "derived-legacy-analysis");
  assert.equal(document.identity.legacyGeneratedAt, legacy.generatedAt);
  assert.notEqual(document.identity.analysisId, legacy.provider.id);
  assert.equal(document.source.importedBy, LI.LEGACY_IMPORTER_PRODUCER);

  // Source bytes: hashed as given, length recorded.
  assert.equal(document.source.sourceByteHash, LI.legacySourceByteHash(bytes));
  assert.equal(document.source.sourceByteLength, Buffer.byteLength(bytes, "utf8"));

  // ⛔ The payload is carried VERBATIM — deep-equal, not "equivalent after repair".
  assert.deepEqual(document.preserved.document, JSON.parse(bytes));
  assert.deepEqual(document.preserved.unknownTopLevel, { producerAnnotations: legacy.producerAnnotations });
  assert.equal(document.diagnostics.includes("legacy-document-carries-no-run-id"), true);

  const verification = LI.verifyLegacyDomainDocument(document, { sourceBytes: bytes });
  assert.equal(verification.ok, true, `the fresh document must verify: ${JSON.stringify(verification.issues)}`);
  assert.equal(verification.evaluated, true);
  assert.equal(verification.documentId, document.identity.documentId);

  // An absent document is NOT-EVALUATED, never a pass and never a plain failure.
  const absent = LI.verifyLegacyDomainDocument(null);
  assert.equal(absent.ok, false);
  assert.equal(absent.evaluated, false);
  assert.equal(absent.issues[0].code, "not-evaluated");
});

test("1b every refusal is named, and a claims-only report is not read as an empty domain", () => {
  const bytes = variantBytes("full");

  const tamperedHash = clone(FIXTURE.variants.full.report);
  setPath(tamperedHash, "themes.0.title", "A title the producer never wrote");
  const stale = LI.importLegacyDomainReport({ bytes: JSON.stringify(tamperedHash), workspaceScope: WS_A });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, "report-hash-mismatch");

  const wrongSchema = { ...clone(FIXTURE.variants.full.report), schema: "task-history-semantic-report/v9" };
  assert.equal(LI.importLegacyDomainReport({ bytes: JSON.stringify(wrongSchema), workspaceScope: WS_A }).code, "legacy-schema-unknown");

  const wrongVersion = { ...clone(FIXTURE.variants.full.report), schemaVersion: "2.0.0" };
  const versionResult = LI.importLegacyDomainReport({ bytes: JSON.stringify(wrongVersion), workspaceScope: WS_A });
  assert.equal(versionResult.code, "legacy-version-unsupported");
  assert.match(versionResult.reason, /2\.0\.0/);

  const noProducer = clone(FIXTURE.variants.full.report);
  delete noProducer.provider;
  noProducer.reportHash = LI.legacyReportHashOf(noProducer);
  assert.equal(LI.importLegacyDomainReport({ bytes: JSON.stringify(noProducer), workspaceScope: WS_A }).code, "producer-absent");

  assert.equal(LI.importLegacyDomainReport({ bytes, workspaceScope: "" }).code, "scope-required");
  assert.equal(LI.importLegacyDomainReport({ bytes: "{not json", workspaceScope: WS_A }).code, "source-not-json");

  const claimsOnly = LI.importLegacyDomainReport({ bytes: variantBytes("claimsOnly"), workspaceScope: WS_A });
  assert.equal(claimsOnly.ok, false);
  assert.equal(claimsOnly.code, "claims-only-report-unsupported", "claims are not domain structure");

  // A report with NO claims AND no domain semantics is its OWN refusal, not the claims one.
  const noDomain = clone(FIXTURE.variants.claimsOnly.report);
  noDomain.taskSemantics = noDomain.taskSemantics.map((task) => ({ ...task, claims: [] }));
  noDomain.reportHash = LI.legacyReportHashOf(noDomain);
  assert.equal(LI.importLegacyDomainReport({ bytes: JSON.stringify(noDomain), workspaceScope: WS_A }).code, "absent-domain-semantics");
});

// ══ 3. COLLECTIONS: missing ≠ empty; multi-label members; verbatim developments/open items ═══

test("3a absent relations, empty relations and three relations are three different documents", () => {
  const withRelations = importedDocument("full");
  const empty = importedDocument("emptyRelations");
  const absent = importedDocument("absentRelations");

  assert.equal(withRelations.domain.relations.state, "evaluated-nonzero");
  assert.equal(withRelations.domain.relations.count, 3);

  assert.equal(empty.domain.relations.state, "evaluated-zero");
  assert.equal(empty.domain.relations.count, 0, "an evaluated-zero collection carries the count 0");
  assert.equal(empty.domain.relations.present, true);
  assert.equal(empty.domain.relations.reason, null);

  assert.equal(absent.domain.relations.state, "absent");
  assert.equal(absent.domain.relations.count, null, "an ABSENT collection never carries a count (未采集不得携带计数值)");
  assert.equal(absent.domain.relations.present, false);
  assert.equal(absent.domain.relations.reason, "legacy-report-omits-relations");
  assert.equal(absent.source.schemaVersion, "1.0.0", "the pre-relations schema version is the one that omits relations");

  const coverage = Object.fromEntries(absent.coverage.map((row) => [row.collection, row]));
  assert.deepEqual(
    absent.coverage.map((row) => row.collection),
    ["taskSemantics", "themes", "relations", "developments", "openItems", "mechanicalBaseline", "sourceRefs"],
    "every collection is enumerated — a bare count would hide which one was missing",
  );
  assert.equal(coverage.relations.state, "absent");
  assert.equal(coverage.themes.state, "evaluated-nonzero");
  assert.equal(coverage.themes.count, 3);

  // The three variants are NOT the same document.
  const hashes = new Set([withRelations.identity.domainHash, empty.identity.domainHash, absent.identity.domainHash]);
  assert.equal(hashes.size, 3);
  assert.notEqual(LI.compareLegacyDomainSemantics(withRelations, absent).ok, true);
  assert.equal(LI.compareLegacyDomainSemantics(absent, importedDocument("absentRelations")).ok, true, "the same input imports to the same semantics");
});

test("3b multi-label members keep their full label set, and developments/open items keep every field", () => {
  const document = importedDocument("full");
  const legacy = FIXTURE.variants.full.report;

  const publishTheme = document.domain.themes.items.find((theme) => theme.themeId === "thm-publish");
  assert.ok(publishTheme, "thm-publish is present");
  assert.deepEqual(publishTheme.members.map((member) => member.subject.localId), ["task:tsk-gamma"]);
  assert.deepEqual(publishTheme.members[0].labels, ["report", "publish", "ui"], "a three-label member is NOT reduced to one label");

  const coreTheme = document.domain.themes.items.find((theme) => theme.themeId === "thm-core");
  assert.deepEqual(coreTheme.members.map((member) => member.labels), [["domain", "intake", "engine"], ["domain", "identity"]]);
  assert.deepEqual(coreTheme.members.map((member) => member.subject.state), ["unresolved", "unresolved"]);

  // An unknown theme field survives where a closed schema would have dropped it.
  const importTheme = document.domain.themes.items.find((theme) => theme.themeId === "thm-import");
  assert.deepEqual(importTheme.unknownFields, { modelConfidence: 0.82 });

  // Developments: every field, verbatim, with its evidence.
  assert.equal(document.domain.developments.count, 2);
  for (const [index, development] of document.domain.developments.items.entries()) {
    const source = legacy.developments[index];
    assert.equal(development.developmentId, source.id);
    assert.equal(development.themeId, source.themeId);
    assert.equal(development.taskId, source.taskId);
    assert.equal(development.at, source.at);
    assert.equal(development.expectation, source.expectation);
    assert.equal(development.interpretation, source.interpretation);
    assert.equal(development.currentBoundary, source.currentBoundary);
    assert.equal(development.evidence.length, source.evidence.length);
    assert.equal(development.authority, "legacy-model");
  }
  assert.equal(document.domain.developments.items[1].at, null, "a null clock stays null (missing is not an instant)");

  // Open items: the producer's own `source` word AND Quay's reading, side by side.
  const [semanticItem, mechanicalItem] = document.domain.openItems.items;
  assert.equal(semanticItem.source, "semantic");
  assert.equal(semanticItem.authority, "legacy-model");
  assert.equal(semanticItem.question, legacy.openItems[0].question);
  assert.equal(semanticItem.reason, legacy.openItems[0].reason);
  assert.equal(semanticItem.category, "unfinished-task");
  assert.equal(semanticItem.status, "open");
  assert.deepEqual(semanticItem.subjects.map((subject) => subject.localId), ["task:tsk-gamma"]);
  assert.equal(mechanicalItem.source, "mechanical");
  assert.equal(mechanicalItem.authority, "mechanical", "a producer's explicit mechanical reading IS mechanical");
  assert.equal(mechanicalItem.evidence.length, 0);

  // The mechanical baseline is carried as given, not re-derived.
  assert.deepEqual(document.domain.mechanicalBaseline.items, [legacy.mechanicalBaseline]);
  assert.equal(document.domain.mechanicalBaseline.state, "evaluated-nonzero");
});

// ══ 4. SCOPED IDENTITY + the explicit remap table ══════════════════════════════════════════

test("4a one local id in two workspaces/runs is two nodes, and every reference is remapped explicitly", () => {
  const scopeA = { workspaceScope: WS_A, analysisId: "legacy-thsr:aaaa", runId: null };
  const scopeB = { workspaceScope: WS_B, analysisId: "legacy-thsr:aaaa", runId: null };
  const scopeRun = { workspaceScope: WS_A, analysisId: "legacy-thsr:aaaa", runId: "run-2" };

  const a = ID.localNodeIdentity(scopeA, "theme:thm-core");
  const b = ID.localNodeIdentity(scopeB, "theme:thm-core");
  const c = ID.localNodeIdentity(scopeRun, "theme:thm-core");
  for (const result of [a, b, c]) assert.equal(result.ok, true);
  assert.notEqual(a.value.nodeId, b.value.nodeId, "the same local id in two workspaces must not collide");
  assert.notEqual(a.value.nodeId, c.value.nodeId, "the same local id in two runs must not collide");
  assert.equal(a.value.localId, b.value.localId, "the LOCAL id is the same string — which is exactly why it is not the identity");
  assert.equal(ID.sameLocalNode(a.value, b.value), false);
  assert.equal(ID.sameLocalNode(a.value, a.value), true);

  // The imported document's own two imports into different scopes share no node id.
  const inA = importedDocument("full");
  const inB = importedDocument("full", { workspaceScope: WS_B });
  const nodesA = new Set([...inA.domain.taskSemantics.items, ...inA.domain.themes.items].map((item) => item.node.nodeId));
  const nodesB = new Set([...inB.domain.taskSemantics.items, ...inB.domain.themes.items].map((item) => item.node.nodeId));
  for (const nodeId of nodesA) assert.equal(nodesB.has(nodeId), false, `node ${nodeId} leaked across scopes`);
  assert.notEqual(inA.identity.domainHash, inB.identity.domainHash);

  // Every edge in the document goes through the table, and both endpoints are remapped.
  for (const relation of inA.domain.relations.items) {
    const remapped = ID.remapEdge(inA.remap, {
      edgeId: `relation:${relation.relationId}`,
      from: relation.from.localId,
      to: relation.to.localId,
    });
    assert.equal(remapped.ok, true, `relation ${relation.relationId} is not in the explicit remap table: ${remapped.reason ?? ""}`);
    assert.equal(remapped.value.edgeId, relation.edgeId);
    assert.equal(remapped.value.fromNodeId, relation.from.nodeId);
    assert.equal(remapped.value.toNodeId, relation.to.nodeId);
  }

  // A reference with NO entry is refused by name — never passed through.
  const unmapped = ID.remapEdge(inA.remap, { edgeId: "relation:rel-does-not-exist", from: "theme:thm-core", to: "theme:thm-import" });
  assert.equal(unmapped.ok, false);
  assert.equal(unmapped.code, "unmapped-edge");
  const unmappedNode = ID.remapEdge(inA.remap, { edgeId: "relation:rel-core-import", from: "theme:thm-core", to: "theme:nope" });
  assert.equal(unmappedNode.ok, false);
  assert.equal(unmappedNode.code, "unmapped-node", "a half-remapped edge is refused, naming the endpoint");

  const tableCheck = ID.verifyRemapTable(inA.remap, {
    source: inA.remap.source,
    target: inA.remap.target,
    nodes: [...inA.domain.taskSemantics.items.map((task) => `task:${task.taskId}`), ...inA.domain.themes.items.map((theme) => `theme:${theme.themeId}`)],
    edges: [
      ...inA.domain.relations.items.map((relation) => `relation:${relation.relationId}`),
      ...inA.domain.developments.items.map((development) => `development:${development.developmentId}`),
      ...inA.domain.openItems.items.map((item) => `openItem:${item.openItemId}`),
    ],
    // Re-derived from the ITEMS (never echoed from the table — an echo would be a tautology).
    anchors: rederivedAnchors(inA),
    evidence: Object.keys(inA.remap.evidence).map((key) => key.split("#").slice(1).join("#")),
  });
  assert.equal(tableCheck.evaluated, true);
  assert.equal(tableCheck.ok, true, `the remap table is not exactly the reference set: missing ${JSON.stringify(tableCheck.missing)} extra ${JSON.stringify(tableCheck.extra)}`);
});

// ══ 5. STABLE SUBJECTS: anchor equality is not identity ═════════════════════════════════════

test("5a same-anchor declarations stay distinct and unresolved, and only an evidenced merge mints an id", () => {
  const scope = { workspaceScope: WS_A, analysisId: "legacy-thsr:aaaa", runId: null };
  const declarations = [
    { candidateId: "thm-core", scope, declaredKey: "domain-core", localIds: ["theme:thm-core"], anchorIds: ["a1", "a2"], labels: ["identity"] },
    { candidateId: "thm-import", scope, declaredKey: "legacy-import", localIds: ["theme:thm-import"], anchorIds: ["a1"], labels: ["identity"] },
  ];

  // (i) NO decision: two subjects, both unresolved, no stable id, each naming the other.
  const unresolved = ID.resolveStableSubjects({ scope, declarations });
  assert.equal(unresolved.ok, true);
  assert.equal(unresolved.value.subjects.length, 2);
  for (const subject of unresolved.value.subjects) {
    assert.equal(subject.state, "unresolved");
    assert.equal(subject.subjectId, null, "an unresolved subject has NO stable id (subjectId === null ⇔ unresolved)");
    assert.equal(subject.possibleMatches.length, 1, "the anchor overlap is REPORTED, never acted on");
  }
  assert.deepEqual(
    unresolved.value.subjects.map((subject) => subject.possibleMatches[0]).sort(),
    ["thm-core", "thm-import"],
  );

  // (ii) A merge with no evidence is refused — same anchors are a question, not an answer.
  const noEvidence = ID.resolveStableSubjects({
    scope,
    declarations,
    decisions: [{ kind: "merge", candidates: ["thm-core", "thm-import"], evidence: { anchorIds: [], refs: [], reason: "they look alike" } }],
  });
  assert.equal(noEvidence.ok, false);
  assert.equal(noEvidence.code, "merge-without-evidence");

  const noReason = ID.resolveStableSubjects({
    scope,
    declarations,
    decisions: [{ kind: "merge", candidates: ["thm-core", "thm-import"], evidence: { anchorIds: ["a1"], refs: [], reason: "  " } }],
  });
  assert.equal(noReason.code, "merge-without-reason");

  // (iii) An evidenced merge mints exactly one stable id and records the lineage.
  const decision = {
    kind: "merge",
    candidates: ["thm-core", "thm-import"],
    evidence: { anchorIds: ["a1"], refs: ["task:tsk-delta#definition of done"], reason: "the producer states these are one subject" },
  };
  const merged = ID.resolveStableSubjects({ scope, declarations, decisions: [decision] });
  assert.equal(merged.ok, true);
  const resolved = merged.value.subjects.filter((subject) => subject.state === "resolved");
  assert.equal(resolved.length, 1);
  assert.match(resolved[0].subjectId, /^dhsub:/);
  assert.deepEqual(resolved[0].candidates.sort(), ["thm-core", "thm-import"]);
  assert.deepEqual(resolved[0].localIds.sort(), ["theme:thm-core", "theme:thm-import"]);
  assert.equal(resolved[0].lineage.length, 1);
  assert.equal(resolved[0].lineage[0].kind, "merged");
  assert.deepEqual(resolved[0].lineage[0].evidence, { anchorIds: ["a1"], refs: ["task:tsk-delta#definition of done"], reason: "the producer states these are one subject" });

  // (iv) Replay from the ledger ALONE reproduces the same ids; a tampered stored list does not.
  const replay = ID.replaySubjectLineage({ scope, declarations, decisions: [decision] }, merged.value.subjects.map((subject) => subject.subjectId ?? `unresolved:${subject.candidates.join(",")}`));
  assert.equal(replay.evaluated, true);
  assert.equal(replay.ok, true, `the lineage must replay: ${replay.reason ?? ""}`);
  const forged = ID.replaySubjectLineage({ scope, declarations, decisions: [decision] }, ["dhsub:forged0000000000000000"]);
  assert.equal(forged.ok, false);
  assert.equal(forged.code, "lineage-mismatch");

  // (v) A split records lineage on BOTH successors and stays within the parent's evidence.
  const split = ID.resolveStableSubjects({
    scope,
    declarations,
    decisions: [
      {
        kind: "split",
        parent: "thm-core",
        parts: [
          { candidateId: "thm-core.intake", anchorIds: ["a2"] },
          { candidateId: "thm-core.identity", anchorIds: ["a1"], labels: ["identity"] },
        ],
        evidence: { anchorIds: ["a1"], refs: ["task:tsk-beta#plan"], reason: "the two halves rest on different evidence" },
      },
    ],
  });
  assert.equal(split.ok, true);
  const successors = split.value.subjects.filter((subject) => subject.candidates[0].startsWith("thm-core."));
  assert.equal(successors.length, 2);
  for (const successor of successors) {
    assert.equal(successor.lineage.at(-1).kind, "split");
    assert.equal(successor.lineage.at(-1).from[0], "thm-core");
  }
  const invented = ID.resolveStableSubjects({
    scope,
    declarations,
    decisions: [{ kind: "split", parent: "thm-core", parts: [{ candidateId: "x", anchorIds: ["a9"] }, { candidateId: "y", anchorIds: ["a1"] }], evidence: { anchorIds: [], refs: ["task:z"], reason: "r" } }],
  });
  assert.equal(invented.ok, false, "a split may partition evidence, never invent it");
});

// ══ 6. RAW RELATIONS: kind, direction, evidence, authority ══════════════════════════════════

test("6a same-theme/complements/precedes come back verbatim through the DOMAIN lookup and merge nothing", () => {
  const document = importedDocument("full");

  const relations = LI.enumerateLegacyRelations(document);
  assert.deepEqual(relations.map((relation) => relation.kind), ["same-theme", "complements", "precedes"]);
  for (const relation of relations) {
    assert.equal(relation.direction, "forward");
    assert.equal(relation.directionSource, "legacy-from-to-order");
    assert.equal(relation.kindVerbatim, true);
    assert.equal(relation.identityEffect, "none", "no legacy relation merges identities");
    assert.ok(relation.evidence.length > 0, `${relation.relationId} must keep its evidence`);
    assert.equal(relation.mapping.state, "preserved-verbatim");
    assert.equal(relation.authority, "legacy-model");
    assert.equal(relation.provenance.rawReplyHash, null, "a legacy relation is NOT presented as replayable");
    assert.equal(relation.provenance.replayable, false);
  }

  const complement = LI.enumerateLegacyRelations(document, { kind: "complements" });
  assert.equal(complement.length, 1);
  assert.equal(complement[0].kind, "complements", "complements is NOT weakened to relates_to");
  assert.equal(complement[0].evidence.length, 2, "both evidence refs survive");

  // Same-theme is a MODEL RELATIONSHIP between two subjects — the two endpoint nodes stay distinct.
  const sameTheme = LI.enumerateLegacyRelations(document, { kind: "same-theme" })[0];
  assert.notEqual(sameTheme.from.nodeId, sameTheme.to.nodeId, "same-theme must not collapse two subjects into one node");
  assert.equal(LI.lookupLegacyDomainNode(document, { kind: "theme", id: "thm-core" }).node.nodeId, sameTheme.from.nodeId);

  // The evidence is a real citation: locator + line span + the legacy hash, and no invented clock.
  const evidence = complement[0].evidence[0];
  assert.equal(evidence.locator.workspaceScope, WS_A);
  assert.equal(evidence.locator.source, "task");
  assert.equal(evidence.locator.ref, "tsk-gamma");
  assert.equal(evidence.locator.selector, "acceptance criteria");
  assert.deepEqual(evidence.span, { unit: "line", start: 30, end: 44 });
  assert.match(evidence.rawHash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(evidence.observedAt, null, "the legacy report carries no observation clock; none is invented");

  // Enumeration by endpoint is a DOMAIN query, not a graph traversal.
  const touching = LI.enumerateLegacyRelations(document, { nodeId: sameTheme.to.nodeId });
  assert.deepEqual(touching.map((relation) => relation.relationId).sort(), ["rel-core-import", "rel-import-precedes", "rel-import-publish"]);

  // An unknown kind is preserved with an explicit unsupported mapping — never dropped.
  const unknown = importedDocument("unsupportedKind");
  const orthogonal = LI.enumerateLegacyRelations(unknown, { kind: "orthogonal" });
  assert.equal(orthogonal.length, 1);
  assert.equal(orthogonal[0].mapping.state, "unsupported-vocabulary");
  assert.match(orthogonal[0].mapping.note, /no mapping/);
  assert.ok(unknown.diagnostics.some((line) => line.startsWith("unsupported-relation-kind:rel-unknown:orthogonal")));
  assert.equal(LI.enumerateLegacyRelations(unknown).length, 3, "the unsupported relation is not discarded");

  // Task-level semantics keep the mixed authority explicit: mechanical fields vs model prose.
  const task = document.domain.taskSemantics.items.find((item) => item.taskId === "tsk-alpha");
  const authority = Object.fromEntries(task.authorityByField.map((row) => [row.field, row.authority]));
  assert.equal(authority.status, "mechanical");
  assert.equal(authority.development, "legacy-model");
  assert.equal(authority.claims, "legacy-model");
});

// ══ 7. GRAPHLESS OPERATION: the whole point of Q6 ═══════════════════════════════════════════

test("7a import/identity/queries/publication are identical with NO graph directory and with a CORRUPT one", () => {
  const bytes = variantBytes("full");
  const root = makeTmpDir("q6-graphless");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const scope = workspaceScopeFor(root);

  const importOnce = () => {
    const result = LI.importLegacyDomainReport({ bytes, workspaceScope: scope, sourcePath: "fixtures/full.json" });
    assert.equal(result.ok, true, `graphless import refused: ${result.code ?? ""}`);
    return result.value;
  };

  // (i) no `.quay/semantic-graph` at all
  assert.equal(fs.existsSync(path.join(root, ".quay", "semantic-graph")), false);
  const plain = importOnce();
  assert.equal(fs.existsSync(path.join(root, ".quay", "semantic-graph")), false, "the import must not create a graph directory");

  // (ii) a graph directory holding a real-looking but unwired store
  fs.mkdirSync(path.join(root, ".quay", "semantic-graph"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "semantic-graph", "graph-store.json"), JSON.stringify({ schema: "pec-semantic-graph/v1", nodes: [] }));
  const withGraph = importOnce();
  assert.equal(withGraph.identity.domainHash, plain.identity.domainHash);

  // (iii) a CORRUPT graph: a plain file where the directory should be
  fs.rmSync(path.join(root, ".quay", "semantic-graph"), { recursive: true, force: true });
  fs.writeFileSync(path.join(root, ".quay", "semantic-graph"), "this is not a graph store");
  const corrupt = importOnce();
  assert.equal(corrupt.identity.domainHash, plain.identity.domainHash, "a corrupt optional graph must not change the domain");

  // Identity resolution over the DOMAIN data works with the graph in that state too.
  const nodes = [...plain.domain.taskSemantics.items, ...plain.domain.themes.items];
  for (const node of nodes) {
    const verified = ID.verifyLocalNodeIdentity(node.node);
    assert.equal(verified.ok, true, `node ${node.node.localId} does not re-derive without a graph: ${verified.reason ?? ""}`);
  }

  // Authoritative publication + a read-back FROM DISK, still graphless.
  const published = LI.publishLegacyDomainDocument({ root, document: plain, sourceBytes: bytes });
  assert.equal(published.ok, true, `graphless publication refused: ${published.code ?? ""}`);
  assert.equal(fs.existsSync(published.value.documentPath), true);
  const readBack = LI.readPublishedLegacyDomain({ root });
  assert.equal(readBack.ok, true, `read-back refused: ${readBack.code ?? ""}`);
  assert.equal(readBack.value.document.identity.domainHash, plain.identity.domainHash);
  assert.equal(fs.readFileSync(published.value.pointerPath, "utf8").includes(plain.identity.documentId), true);

  // ⛔ The publication path created NO graph directory of its own.
  assert.equal(fs.existsSync(path.join(root, ".quay", "semantic-graph")) && fs.statSync(path.join(root, ".quay", "semantic-graph")).isDirectory(), false);
});

// ══ 8. CONTROLS THAT MUST BITE ═════════════════════════════════════════════════════════════

test("8a a normalized kind, a dropped direction, a dropped evidence ref, a promoted authority and graph coupling are each DETECTED", () => {
  const bytes = variantBytes("full");
  const root = makeTmpDir("q6-controls");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const scope = workspaceScopeFor(root);
  const genuine = LI.importLegacyDomainReport({ bytes, workspaceScope: scope, sourcePath: "fixtures/full.json" });
  assert.equal(genuine.ok, true);
  const baseline = genuine.value;
  assert.equal(LI.compareLegacyDomainSemantics(baseline, baseline).ok, true);

  // Each forged variant forges the HASH too, so the comparison — not the hash — has to catch it.
  const rehash = rehashDocument;

  const normalized = rehash(setPath(clone(baseline), "domain.relations.items.0.kind", "relates_to"));
  const kindDiffs = LI.compareLegacyDomainSemantics(baseline, normalized);
  assert.equal(kindDiffs.ok, false);
  assert.ok(kindDiffs.differences.some((difference) => difference.code === "relation-kind-changed"), JSON.stringify(kindDiffs.differences));

  const directionless = rehash(setPath(clone(baseline), "domain.relations.items.0.direction", null));
  const directionDiffs = LI.compareLegacyDomainSemantics(baseline, directionless);
  assert.ok(directionDiffs.differences.some((difference) => difference.code === "relation-direction-dropped"));

  const evidenceGone = rehash(setPath(clone(baseline), "domain.relations.items.1.evidence", []));
  const evidenceDiffs = LI.compareLegacyDomainSemantics(baseline, evidenceGone);
  assert.ok(evidenceDiffs.differences.some((difference) => difference.code === "relation-evidence-missing"));

  const promoted = rehash(setPath(clone(baseline), "domain.themes.items.0.authority", "mechanical"));
  const promotedDiffs = LI.compareLegacyDomainSemantics(baseline, promoted);
  assert.ok(promotedDiffs.differences.some((difference) => difference.code === "authority-promoted"));
  const promotedVerification = LI.verifyLegacyDomainDocument(promoted);
  assert.equal(promotedVerification.ok, false, "authority promotion is a verification failure even after a rehash");
  assert.equal(promotedVerification.issues[0].code, "authority-promotion");

  // Graph coupling: a wrapper that MUST read the graph fails exactly where the shipping path does not.
  const graphCoupled = () => {
    const storePath = path.join(root, ".quay", "semantic-graph", "graph-store.json");
    const store = JSON.parse(fs.readFileSync(storePath, "utf8")); // ⛔ graph-coupled by construction
    return { ok: true, value: { ...LI.importLegacyDomainReport({ bytes, workspaceScope: scope }).value, graph: store.nodes.length } };
  };
  assert.equal(fs.existsSync(path.join(root, ".quay", "semantic-graph")), false);
  assert.throws(graphCoupled, /ENOENT|no such file/i, "the graph-coupled control must FAIL graphless — otherwise the graphless arm proves nothing");
  const shipping = LI.importLegacyDomainReport({ bytes, workspaceScope: scope });
  assert.equal(shipping.ok, true, "the shipping path passes the SAME condition the control fails");
});

// ══ 9. TAMPER DETECTION ════════════════════════════════════════════════════════════════════

test("9a a forged domain hash, node id, evidence anchor or preserved payload is refused by name", () => {
  const bytes = variantBytes("full");
  const document = importedDocument("full");
  assert.equal(LI.verifyLegacyDomainDocument(document, { sourceBytes: bytes }).ok, true);

  const hashForged = clone(document);
  hashForged.identity.domainHash = "sha256:" + "0".repeat(64);
  const hashResult = LI.verifyLegacyDomainDocument(hashForged);
  assert.equal(hashResult.ok, false);
  assert.equal(hashResult.issues[0].code, "domain-hash-mismatch");

  const idForged = clone(document);
  idForged.identity.documentId = "legacy-domain:0000000000000000";
  // The domain hash blanks BOTH derived fields, so a forged id is caught by its OWN re-derivation.
  assert.equal(LI.verifyLegacyDomainDocument(idForged).issues[0].code, "document-id-mismatch");

  // A forged node id is caught by RE-DERIVATION, even though the forger recomputed the domain hash.
  const nodeRehash = rehashDocument(setPath(clone(document), "domain.themes.items.0.node.nodeId", "dhnode:000000000000000000000000"));
  const nodeResult = LI.verifyLegacyDomainDocument(nodeRehash);
  assert.equal(nodeResult.ok, false);
  assert.equal(nodeResult.issues[0].code, "node-id-mismatch", "a node id that does not re-derive is named, even when the hash was recomputed");

  const anchorRehash = rehashDocument(setPath(clone(document), "domain.relations.items.0.evidence.0.anchorId", "dhanchor:000000000000000000000000"));
  const anchorResult = LI.verifyLegacyDomainDocument(anchorRehash);
  assert.equal(anchorResult.ok, false);
  assert.equal(anchorResult.issues[0].code, "evidence-anchor-changed");

  // A payload forgery that ALSO recomputed the domain hash: only the legacy report-hash re-derivation
  // over the preserved payload can name it.
  const payloadForged = rehashDocument(setPath(clone(document), "preserved.document.themes.0.title", "rewritten after the fact"));
  assert.equal(LI.verifyLegacyDomainDocument(payloadForged).issues[0].code, "legacy-payload-mutated");

  // The BOUND BYTES are checked when the caller still has them.
  const otherBytes = JSON.stringify(FIXTURE.variants.emptyRelations.report, null, 2);
  const byteResult = LI.verifyLegacyDomainDocument(document, { sourceBytes: otherBytes });
  assert.equal(byteResult.ok, false);
  assert.equal(byteResult.issues[0].code, "source-byte-hash-mismatch");

  // Publication is verify-before-write: a forged copy never becomes `latest`.
  const root = makeTmpDir("q6-publish-guard");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  assert.equal(LI.publishLegacyDomainDocument({ root, document }).ok, true);
  const refused = LI.publishLegacyDomainDocument({ root, document: payloadForged });
  assert.equal(refused.ok, false);
  assert.equal(refused.code, "publication-hash-mismatch");
  const after = LI.readPublishedLegacyDomain({ root });
  assert.equal(after.ok, true);
  assert.equal(after.value.document.identity.domainHash, document.identity.domainHash, "the verified artifact is still the published one");
});

// ══ 10. THE CRITERION ══════════════════════════════════════════════════════════════════════

function runChecker(extra = []) {
  const result = spawnSync(process.execPath, [CHECKER, "--check", "--json", ...extra], { encoding: "utf8", timeout: 240_000 });
  let report = null;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    report = null;
  }
  return { status: result.status, report, stderr: result.stderr, stdout: result.stdout };
}

test("10a the criterion exits 0 with every arm passing", () => {
  const run = runChecker();
  assert.ok(run.report, `the criterion produced no JSON (status ${run.status}): ${(run.stderr || "").slice(0, 500)}`);
  const failed = run.report.arms.filter((arm) => arm.state !== "pass");
  assert.deepEqual(failed.map((arm) => `${arm.arm}:${arm.detail}`), [], "every arm must pass");
  assert.equal(run.status, 0);
  assert.equal(run.report.verdict, "pass");
  const names = run.report.arms.map((arm) => arm.arm);
  for (const required of ["IMPORT", "SURFACE", "LEGACY", "COLLECTIONS", "SCOPED-IDENTITY", "SUBJECTS", "RELATIONS", "GRAPHLESS", "CONTROL", "TAMPER", "ANTIROLLBACK"]) {
    assert.ok(names.includes(required), `the criterion is missing the ${required} arm (it has ${names.join(", ")})`);
  }
});

test("10b each injected control failure turns exactly its OWN arm red", () => {
  const cases = [
    ["lost-relation", "RELATIONS"],
    ["anchor-collision", "SCOPED-IDENTITY"],
    ["authority-promotion", "LEGACY"],
    ["corrupt-provenance", "TAMPER"],
    ["graph-coupling", "GRAPHLESS"],
    ["lost-direction", "RELATIONS"],
    ["lost-development", "COLLECTIONS"],
  ];
  const baseline = runChecker();
  assert.ok(baseline.report, "the baseline run produced no JSON");
  const baselineFailing = new Set(baseline.report.arms.filter((arm) => arm.state !== "pass").map((arm) => arm.arm));
  for (const [injection, expectedArm] of cases) {
    const injected = runChecker(["--inject-control-failure", injection]);
    assert.ok(injected.report, `the ${injection} injection produced no JSON`);
    assert.equal(injected.status, 1, `injecting ${injection} must turn the criterion red`);
    const failing = injected.report.arms.filter((arm) => arm.state !== "pass").map((arm) => arm.arm);
    assert.deepEqual(failing, [expectedArm], `injecting ${injection} broke ${failing.join(", ")}`);
    assert.equal(baselineFailing.has(expectedArm), false, `the baseline already fails ${expectedArm}`);
  }
});

// ══ 11. ANTI-ROLLBACK + LAYERING ═══════════════════════════════════════════════════════════

test("11a the legacy claims default is unchanged and neither module reaches the graph or report layer beyond the pure leaf", () => {
  assert.equal(C.DEFAULT_ANALYSIS_KIND, "report-claims", "the default analysis kind must stay the legacy claims kind");
  assert.deepEqual([...C.ANALYSIS_KINDS], ["report-claims", "domain-history"]);

  // ⛔ BY TARGET, NOT BY SPELLING (硬规则 2): the first cut of this test asserted
  // `/semantic\/graph\//.test(specifier)` on the RAW specifier text. A module in this directory
  // reaches the leaf as `../graph/string-array.ts`, which never contains `semantic/` — so the rule
  // could not fire, and the day `legacy-import.ts` gained a real graph edge the test stayed GREEN
  // and blind (硬规则 3b). It now resolves each specifier to a repo-relative path and judges THAT.
  const PURE_LEAF = "packages/quay/src/semantic/graph/string-array.ts";
  const resolveTarget = (file, specifier) =>
    specifier.startsWith(".") ? path.relative(REPO_ROOT, path.resolve(DOMAIN_DIR, file, "..", specifier)).split(path.sep).join("/") : null;
  const edges = [];
  for (const file of ["identity.ts", "legacy-import.ts"]) {
    const source = fs.readFileSync(path.join(DOMAIN_DIR, file), "utf8");
    const importSpecifiers = [...source.matchAll(/^\s*(?:import|export)[\s\S]*?from\s+"([^"]+)"/gm)].map((match) => match[1]);
    assert.ok(importSpecifiers.length > 0, `${file} imports nothing? the scan is broken`);
    for (const specifier of importSpecifiers) {
      const target = resolveTarget(file, specifier) ?? specifier;
      if (target.startsWith("packages/quay/src/semantic/graph/")) {
        // The ONE permitted graph edge is the zero-import pure leaf, and it is re-earned here: if
        // that file ever imports anything it is no longer a pure function and this fails.
        assert.equal(target, PURE_LEAF, `${file} imports the graph layer: ${specifier} → ${target}`);
        const leafSource = fs
          .readFileSync(path.join(REPO_ROOT, PURE_LEAF), "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/\/\/[^\n]*/g, "");
        assert.deepEqual(
          [...leafSource.matchAll(/\bfrom\s+"([^"]+)"|^\s*import\s+"([^"]+)"/gm)].map((match) => match[1] ?? match[2]),
          [],
          "the pure-leaf allowance is void: the leaf now imports something",
        );
        edges.push(`${file}→${target}`);
      }
      assert.equal(/graph-store|graph-contract|theme-identity/.test(target), false, `${file} imports a graph module: ${specifier}`);
      assert.equal(/(^|\/)report\//.test(target), false, `${file} imports the report layer: ${specifier}`);
      const resolved = resolveTarget(file, specifier);
      if (resolved !== null) {
        assert.equal(
          resolved.startsWith("packages/quay/src/semantic/") || resolved.startsWith("packages/quay/src/kernel/"),
          true,
          `${file} reaches an unexpected layer: ${specifier} → ${resolved}`,
        );
      }
    }
  }
  // NEGATIVE CONTROL — the predicate above must REFUSE a graph module that is not the leaf, or the
  // exemption would be a blanket permit and this test would pass for the wrong reason.
  assert.equal(resolveTarget("legacy-import.ts", "../graph/agent-context.ts"), "packages/quay/src/semantic/graph/agent-context.ts");
  assert.notEqual(resolveTarget("legacy-import.ts", "../graph/agent-context.ts"), PURE_LEAF);
  // …and the allowance is EXERCISED, not merely available: exactly one graph edge exists and it is
  // the (re-verified zero-import) leaf. Without this, deleting the import would make every
  // assertion above vacuous and this test would still be green (硬规则 4).
  assert.deepEqual(edges.sort(), [`legacy-import.ts→${PURE_LEAF}`], `graph edges = ${JSON.stringify(edges)}`);

  // The identity module takes no store/directory parameter at all — graph independence is
  // STRUCTURAL, not a promise kept by an unused flag.
  const identitySource = fs.readFileSync(path.join(DOMAIN_DIR, "identity.ts"), "utf8");
  assert.equal(/\bfs\b/.test(identitySource.replace(/\/\/[^\n]*/g, "")), false, "identity.ts must not touch the filesystem");
  assert.equal(ID.IDENTITY_REUSE_DETERMINATION.decision, "not-reused");
  assert.equal(ID.IDENTITY_REUSE_DETERMINATION.reasons.length >= 2, true);
});
