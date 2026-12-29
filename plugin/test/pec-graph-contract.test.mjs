// @test-group product
// pec-graph-contract.test.mjs — PEC-002: the typed semantic-graph contract.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// The contract's value is entirely in what it REFUSES, so this file is mostly NEGATIVE arms: every
// assertion below drives the real validator (`packages/quay/src/semantic/graph/contract/graph-contract.ts`) with
// an input that must be refused, and asserts the EXACT code. A test that only checked "a good
// document validates" would pass against a validator that returns ok for everything.
//
// The fixtures come from `scripts/analysis/pec-002-graph-contract.mjs` rather than being re-typed
// here: the AC arm and this file must judge the SAME sample set (one definition of "known good"),
// and the `plantuml-typed-relations` fixture carries the REAL plantuml-js excerpt hashes.
//
// ── AC COVERAGE MAP ────────────────────────────────────────────────────────────────────────────
//   AC1 (contract shape)          → "the AC1-named fields are load-bearing" + surface tests
//   AC2 (three named refusals)    → "refuses an unregistered node kind" /
//                                   "refuses an unregistered relation kind" /
//                                   "refuses a relation with no evidence" /
//                                   "unknown is never false"
//   AC3 (explicit 0 relations)    → "an omitted relations block is refused" +
//                                   "evaluated-empty and missing are different readings"
//   AC4 (PEC-003 consumes only)   → "round-trips through JSON preserving identity" +
//                                   "no module outside the contract redeclares the graph fields"
//   DoD (negative arms bite)      → every test in this file that asserts `refused(...)`, plus
//                                   "the self-bite mutations each turn the golden document red"
//
// Run: scripts/test.sh plugin/test/pec-graph-contract.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import {
  VALID_FIXTURES,
  ILLEGAL_FIXTURES,
  REAL,
  goldenDocument,
  findFieldRedefinitions,
  findVocabularyDeclarations,
} from "../../scripts/analysis/pec-002-graph-contract.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");

/** The codes a refused document produced. Empty array ⇒ it was accepted. */
function codesOf(result) {
  return result.ok ? [] : result.issues.map((issue) => issue.code);
}

/** Assert refusal AND that the expected code is among the reasons. Nothing here asserts `ok`. */
function assertRefused(doc, expectedCode, why) {
  const result = G.validateGraphDocument(doc);
  const codes = codesOf(result);
  assert.equal(result.ok, false, `${why}: the document was ACCEPTED but must be refused`);
  assert.ok(
    codes.includes(expectedCode),
    `${why}: expected ${expectedCode}, got ${codes.join(",") || "(no codes)"}`,
  );
  return codes;
}

// ── AC1: the contract's surface, and each named field is load-bearing ────────────────────────

test("AC1: the four relation-reading constructors are four DISTINCT states (not a boolean)", () => {
  const readings = {
    evaluated: G.evaluatedZeroRelations(),
    missing: G.missingRelations("no relation layer"),
    unknown: G.unknownRelations("could not read"),
    "out-of-coverage": G.outOfCoverageRelations("outside the declared scope"),
  };
  for (const [expected, reading] of Object.entries(readings)) {
    assert.equal(reading.state, expected);
    assert.deepEqual(reading.relations, [], "a non-evaluated reading may not carry relations");
  }
  const states = new Set(Object.values(readings).map((r) => r.state));
  assert.equal(states.size, G.RELATION_STATES.length, "the four states must be pairwise distinct");
  assert.deepEqual([...G.RELATION_STATES], ["evaluated", "missing", "unknown", "out-of-coverage"]);
});

test("AC1: evidenceType is exactly mechanical|model|proposed and no fourth word is accepted", () => {
  assert.deepEqual([...G.EVIDENCE_TYPES], ["mechanical", "model", "proposed"]);
  for (const word of G.EVIDENCE_TYPES) {
    const doc = goldenDocument();
    doc.relations.relations[0].evidenceType = word;
    assert.equal(G.validateGraphDocument(doc).ok, true, `evidenceType "${word}" must be legal`);
  }
  const invented = goldenDocument();
  invented.relations.relations[0].evidenceType = "verified";
  assertRefused(invented, "UNKNOWN_EVIDENCE_TYPE", 'evidenceType "verified"');
});

test("AC1: each named document field is load-bearing (deleting it makes the document invalid)", () => {
  const fields = ["contractVersion", "graphId", "workspaceScope", "createdAt", "sourceFingerprint", "coverage", "unknown", "nodes", "relations"];
  for (const field of fields) {
    const doc = goldenDocument();
    delete doc[field];
    const result = G.validateGraphDocument(doc);
    assert.equal(result.ok, false, `deleting "${field}" must be refused — otherwise it is decoration, not contract`);
  }
  // Absence must be reported with the code the doc's table says absence gets: MISSING_FIELD, not
  // the generic "must be an object" a validator only sees once handed `undefined`. A vocabulary the
  // validator does not actually use is a vocabulary the doc invented.
  for (const field of ["coverage", "unknown", "nodes", "graphId"]) {
    const doc = goldenDocument();
    delete doc[field];
    assertRefused(doc, "MISSING_FIELD", `an absent "${field}" must be reported as MISSING_FIELD`);
  }
  // datePrecision lives on both carriers and is load-bearing on each.
  for (const [where, mutate] of [
    ["nodes[0].temporal", (d) => delete d.nodes[0].temporal.datePrecision],
    ["relations[0]", (d) => delete d.relations.relations[0].datePrecision],
  ]) {
    const doc = goldenDocument();
    mutate(doc);
    assert.equal(G.validateGraphDocument(doc).ok, false, `deleting datePrecision on ${where} must be refused`);
  }
});

// ── AC2: the three named refusals + unknown-is-not-false ────────────────────────────────────

test("AC2: refuses an unregistered NODE kind and names the offending value", () => {
  const doc = goldenDocument();
  doc.nodes[0].kind = "concept";
  const codes = assertRefused(doc, "UNKNOWN_NODE_KIND", 'node kind "concept"');
  // The refusal must be about the KIND, not an incidental side effect of the rename.
  const issue = G.validateGraphDocument(doc).issues.find((i) => i.code === "UNKNOWN_NODE_KIND");
  assert.ok(issue.message.includes("concept"), `the issue must name the rejected value, got: ${issue.message}`);
  assert.ok(codes.length >= 1);
});

test("AC2: refuses an unregistered RELATION kind", () => {
  const doc = goldenDocument();
  doc.relations.relations[0].kind = "causes";
  assertRefused(doc, "UNKNOWN_RELATION_KIND", 'relation kind "causes"');
});

test("AC2: refuses a relation with NO evidence — both the missing key and the empty array", () => {
  const missing = goldenDocument();
  delete missing.relations.relations[0].evidenceRefs;
  assertRefused(missing, "RELATION_EVIDENCE_REQUIRED", "relation with the evidenceRefs key absent");

  const empty = goldenDocument();
  empty.relations.relations[0].evidenceRefs = [];
  assertRefused(empty, "RELATION_EVIDENCE_REQUIRED", "relation with evidenceRefs: []");

  // And the positive control: the same relation WITH its real evidence is accepted.
  assert.equal(G.validateGraphDocument(goldenDocument()).ok, true, "the evidenced relation must be accepted");
});

test("AC2: unknown / not-evaluated never shares a value with false", () => {
  // 1. A boolean in a state position is refused with a code of its own.
  for (const [where, mutate] of [
    ["relations.state", (d) => { d.relations.state = false; }],
    ["unknown.state", (d) => { d.unknown.state = false; }],
    ["coverage.state", (d) => { d.coverage.state = false; }],
    ["nodes[0].temporal.datePrecision", (d) => { d.nodes[0].temporal.datePrecision = false; }],
    ["unknown.state (true)", (d) => { d.unknown.state = true; }],
  ]) {
    const doc = goldenDocument();
    mutate(doc);
    assertRefused(doc, "BOOLEAN_STATE_NOT_ALLOWED", `${where} set to a boolean`);
  }

  // 2. The one place that decides it: a boolean resolves to NO verdict; the words resolve to
  //    themselves. `false` therefore cannot be equal to "absent" or to "unknown".
  const fromFalse = G.verdictOf(false);
  const fromAbsent = G.verdictOf("absent");
  const fromUnknown = G.verdictOf("unknown");
  const fromNotEvaluated = G.verdictOf("not-evaluated");
  assert.equal(fromFalse.value, null, "false must not resolve to a verdict");
  assert.equal(fromFalse.rejectedBoolean, true);
  assert.equal(fromAbsent.value, "absent");
  assert.equal(fromUnknown.value, "unknown");
  assert.equal(fromNotEvaluated.value, "not-evaluated");
  assert.notEqual(fromFalse.value, fromAbsent.value);
  assert.notEqual(fromFalse.value, fromUnknown.value);
  // And the two judgement words are themselves different values (a judged absence vs no judgement).
  assert.notEqual(fromAbsent.value, fromUnknown.value);
  assert.notEqual(fromUnknown.value, fromNotEvaluated.value);

  // 3. A boolean is not silently coerced to a *word* by the validator either: the four-valued
  //    vocabulary is closed, and "absent" is a legal WORD even though `false` is not.
  assert.deepEqual([...G.VERDICTS], ["present", "absent", "unknown", "not-evaluated"]);
  for (const word of G.VERDICTS) assert.equal(G.verdictOf(word).value, word);
});

// ── AC3: zero relations must be explicit ───────────────────────────────────────────────────

test("AC3: an omitted relations block is refused (omission is not zero)", () => {
  const doc = goldenDocument();
  delete doc.relations;
  assertRefused(doc, "RELATIONS_OMITTED", "document with no relations field");
});

test("AC3: evaluated-empty and missing are DIFFERENT readings, and both are legal", () => {
  const explicitZero = VALID_FIXTURES.find((f) => f.name === "plantuml-zero-relations-explicit");
  const omittedLayer = VALID_FIXTURES.find((f) => f.name === "plantuml-declared-relations-omitted");
  assert.ok(explicitZero && omittedLayer, "both zero-relation fixtures must exist");

  const zero = G.validateGraphDocument(explicitZero.doc);
  assert.equal(zero.ok, true);
  assert.equal(zero.document.relations.state, "evaluated");
  assert.equal(zero.document.relations.relations.length, 0);
  assert.equal(zero.document.relations.reason, null);

  const missing = G.validateGraphDocument(omittedLayer.doc);
  assert.equal(missing.ok, true);
  assert.equal(missing.document.relations.state, "missing");
  assert.equal(missing.document.relations.relations.length, 0);
  assert.ok(missing.document.relations.reason.length > 0, "the missing reading must say WHY");

  assert.notEqual(zero.document.relations.state, missing.document.relations.state, '"0 relations" and "no relation layer" must not collapse');

  // A hand-rolled `relations: []` without the state word is exactly the omitted-ness AC3 forbids.
  const bare = goldenDocument();
  bare.relations = { relations: [], reason: null };
  assertRefused(bare, "MISSING_FIELD", "relations object with no state word");
});

test("AC3: a non-evaluated reading may not carry relation rows", () => {
  const doc = goldenDocument();
  doc.relations.state = "missing";
  doc.relations.reason = "the source has no relation layer";
  assertRefused(doc, "RELATIONS_NOT_EVALUATED_NONEMPTY", "state=missing carrying one relation");
});

test("AC3: the real plantuml-js sample is the reason the missing state exists", () => {
  // The fixture's provenance mirrors the real report's readings: 8 tasks, 2 themes, and NO
  // declared relation layer. (The live file is re-read by the `--check` arm; here the fixture's
  // own claims are asserted so a silent edit of the fixture is caught by the unit suite too.)
  assert.deepEqual(REAL.counts, { themes: 2, developments: 8, taskSemantics: 8, openItems: 11 });
  assert.equal(REAL.evidence.section, "section-requested-action");
  assert.equal(REAL.evidence.startLine, 34);
  assert.equal(REAL.evidence.endLine, 35);
  assert.match(REAL.evidence.excerptHash, /^sha256:[a-f0-9]{64}$/);

  const typed = VALID_FIXTURES.find((f) => f.name === "plantuml-typed-relations");
  const relation = typed.doc.relations.relations[0];
  assert.equal(relation.evidenceType, "mechanical");
  assert.equal(relation.evidenceRefs[0].excerptHash, REAL.evidence.excerptHash, "the typed relation cites the REAL excerpt hash");
});

// ── datePrecision: no invented precision, no fake "unknown" ─────────────────────────────────

test("datePrecision is derived from the literal; inflation is refused", () => {
  const cases = [
    ["2026-12-23T11:27:55.058Z", "millisecond"],
    ["2026-12-23T11:27:55Z", "second"],
    ["2026-12-23T11:27Z", "minute"],
    ["2026-12-23T11Z", "hour"],
    ["2026-12-23", "day"],
  ];
  for (const [literal, expected] of cases) {
    assert.equal(G.precisionOfDateLiteral(literal), expected, `${literal} carries ${expected}`);
  }
  assert.equal(G.precisionOfDateLiteral("2026-02-30"), null, "a calendar-invalid day is unparseable");
  assert.equal(G.precisionOfDateLiteral("2026-12-23T11:27:55.058+08:00"), null, "offsets are not accepted in v1");
  assert.equal(G.precisionOfDateLiteral(""), null);
  assert.equal(G.precisionOfDateLiteral(null), null);

  // A day-only literal declared as a millisecond instant invents knowledge.
  const inflated = goldenDocument();
  inflated.nodes[1].temporal.at = "2026-12-23";
  inflated.nodes[1].temporal.datePrecision = "millisecond";
  assertRefused(inflated, "PRECISION_MISMATCH", "day literal declared as millisecond");

  // Under-claiming is allowed (not a lie): a precise literal declared "day".
  const under = goldenDocument();
  under.nodes[0].temporal.datePrecision = "day";
  assert.equal(G.validateGraphDocument(under).ok, true, "under-claiming precision must be accepted");
});

test("unknown time is null + a reason — never an epoch, an empty string, or a bare flag", () => {
  const epoch = goldenDocument();
  epoch.nodes[2].temporal.at = "1970-01-01T00:00:00.000Z";
  assertRefused(epoch, "PRECISION_MISMATCH", 'datePrecision "unknown" with an epoch literal');

  const emptyString = goldenDocument();
  emptyString.nodes[2].temporal.at = "";
  assertRefused(emptyString, "PRECISION_MISMATCH", 'datePrecision "unknown" with an empty-string at (only null is legal)');

  const noReason = goldenDocument();
  noReason.nodes[2].temporal.reason = null;
  assertRefused(noReason, "TEMPORAL_UNKNOWN_REASON_REQUIRED", 'datePrecision "unknown" with no reason');

  // The reason must be able to be non-null: the whole point of the unknown state.
  const withReason = goldenDocument();
  withReason.nodes[2].temporal.reason = "reports carry no per-item timestamps";
  assert.equal(G.validateGraphDocument(withReason).ok, true);
});

// ── evidence refs must be re-readable ──────────────────────────────────────────────────────

test("an evidence ref must carry a real excerpt hash and a locator derived from its own fields", () => {
  const noHash = goldenDocument();
  delete noHash.relations.relations[0].evidenceRefs[0].excerptHash;
  assertRefused(noHash, "MISSING_FIELD", "evidence ref with no excerptHash");

  const badHash = goldenDocument();
  badHash.relations.relations[0].evidenceRefs[0].excerptHash = "sha256:not-a-hash";
  assertRefused(badHash, "EVIDENCE_EXCERPT_HASH_INVALID", "malformed excerptHash");

  const driftedLocator = goldenDocument();
  driftedLocator.relations.relations[0].evidenceRefs[0].locator = "task:another-task#section-finding@L1-L2";
  assertRefused(driftedLocator, "EVIDENCE_LOCATOR_MISMATCH", "locator disagreeing with its own fields");

  const unknownKind = goldenDocument();
  unknownKind.relations.relations[0].evidenceRefs[0].kind = "screenshot";
  assertRefused(unknownKind, "UNKNOWN_EVIDENCE_KIND", 'evidence kind "screenshot"');

  // The derived locator is the contract's own function — a ref whose locator equals it is accepted.
  const ref = goldenDocument().relations.relations[0].evidenceRefs[0];
  assert.equal(G.locatorFor(ref), ref.locator);
});

// ── AC4: PEC-003 consumes this module and nothing else ─────────────────────────────────────

test("AC4: a document round-trips through JSON preserving identity, nodes, relations and evidence", () => {
  const original = goldenDocument();
  const parsed = G.parseGraphDocument(JSON.stringify(original));
  assert.equal(parsed.ok, true, `round-trip rejected the document: ${codesOf(parsed).join(",")}`);
  assert.equal(parsed.document.contractVersion, G.GRAPH_CONTRACT_VERSION);
  assert.equal(parsed.document.graphId, original.graphId);
  assert.equal(parsed.document.nodes.length, original.nodes.length);
  assert.equal(parsed.document.relations.state, original.relations.state);
  assert.deepEqual(parsed.document.relations.relations[0].evidenceRefs, original.relations.relations[0].evidenceRefs);

  // Non-JSON must be refused, not turned into an empty document.
  assert.deepEqual(codesOf(G.parseGraphDocument("{not json")), ["DOCUMENT_NOT_JSON"]);
});

test("AC4: createGraphDocument stamps contractVersion (the consumer never spells it)", () => {
  const { contractVersion: _omit, ...input } = goldenDocument();
  const built = G.createGraphDocument(input);
  assert.equal(built.ok, true, `createGraphDocument rejected a valid input: ${codesOf(built).join(",")}`);
  assert.equal(built.document.contractVersion, G.GRAPH_CONTRACT_VERSION);
});

test("AC4: no module outside the contract redeclares the graph fields or vocabulary", () => {
  // Judged by POSITION (comments stripped) and FIELD SHAPE, not by a bare name match — the
  // repo has an unrelated `type UnknownRecord = Record<string, unknown>` that a name-only scan
  // would wrongly flag. The checker itself is excluded: it restates the AC's expected vocabulary
  // to assert it, which is the judge, not a second definition.
  const findings = findFieldRedefinitions(REPO_ROOT, ["scripts/analysis/pec-002-graph-contract.mjs"]);
  assert.deepEqual(findings, [], `graph fields redeclared outside the contract: ${JSON.stringify(findings)}`);
});

// The AC4 judge is only worth what it can still REFUSE and still ALLOW. The three tests below are the
// judge's own arms: the vocabulary lives in exactly one file, a real second declaration is still
// caught, and the shapes that a name-only scan wrongly flagged (nested metadata, a differently-named
// sibling field, a carrier string, a consumer typed THROUGH the contract) are not.
test("AC4: the graph vocabulary is DECLARED in exactly one file per name — zero homes and two homes both fail", () => {
  const declarations = findVocabularyDeclarations(REPO_ROOT);
  const filesByName = new Map();
  for (const decl of declarations) {
    filesByName.set(decl.name, [...(filesByName.get(decl.name) ?? []), decl.file]);
  }
  // The names are enumerated from the judge's own ownership table, not retyped as a second list.
  for (const name of ["GRAPH_NODE_KINDS", "GRAPH_RELATION_KINDS", "EVIDENCE_TYPES", "RELATION_STATES", "GRAPH_CONTRACT_VERSION"]) {
    const files = filesByName.get(name) ?? [];
    assert.equal(files.length, 1, `${name} must be declared in exactly one file, found: ${JSON.stringify(files)}`);
  }
  // `mechanical | model | proposed` is shared with the domain-history contract, so it lives in the
  // neutral leaf and BOTH contracts import it; the PEC module keeps it public by re-export.
  assert.deepEqual(filesByName.get("EVIDENCE_TYPES"), ["packages/quay/src/semantic/evidence-types.ts"]);
  assert.deepEqual(filesByName.get("GRAPH_NODE_KINDS"), ["packages/quay/src/semantic/graph/contract/graph-contract.ts"]);
});

test("AC4 control (positive): a second vocabulary declaration and a locally-spelled graph shape ARE reported", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pec-redefine-pos-"));
  const write = (rel, text) => {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text, "utf8");
  };
  try {
    // The legitimate arrangement: the leaf declares, the contract re-exports.
    write("packages/quay/src/semantic/evidence-types.ts", 'export const EVIDENCE_TYPES = ["mechanical", "model", "proposed"] as const;\n');
    write("packages/quay/src/semantic/graph/contract/graph-contract.ts", [
      'import { EVIDENCE_TYPES } from "../../evidence-types.ts";',
      "export { EVIDENCE_TYPES };",
      'export const GRAPH_NODE_KINDS = ["task"] as const;',
      "",
    ].join("\n"));
    // (a) a second copy of the constant AND of the three-word literal
    write("packages/quay/src/rogue.ts", 'export const EVIDENCE_TYPES = ["mechanical", "model", "proposed"] as const;\n');
    // (b) a module that spells the graph document's fields itself instead of importing them
    write("packages/quay/src/rogue-shape.ts", [
      "export interface SecondGraphDocument {",
      "  contractVersion: string;",
      "  sourceFingerprint: string;",
      "}",
      "",
    ].join("\n"));

    assert.deepEqual(
      findFieldRedefinitions(root).map((f) => `${f.kind}:${f.file}`).sort(),
      [
        "const-redeclaration:packages/quay/src/rogue.ts",
        "evidence-type-literal:packages/quay/src/rogue.ts",
        "field-shape-redeclaration:packages/quay/src/rogue-shape.ts",
      ],
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 control (negative): nested metadata, a sibling field name, a carrier string and a contract-typed consumer are NOT redefinitions", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pec-redefine-neg-"));
  const write = (rel, text) => {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text, "utf8");
  };
  try {
    write("packages/quay/src/semantic/graph/contract/graph-contract.ts", 'export const GRAPH_CONTRACT_VERSION = "quay-pec-graph/v1";\n');
    write("packages/quay/src/carrier.ts", [
      '// a COMMENT may name EVIDENCE_TYPES and even spell ["mechanical","model","proposed"]',
      'export const NOTE = \'the judge restates = ["mechanical","model","proposed"]\';',
      "export interface CapabilityDocument {",
      "  contractVersion: string;",
      "  contract: { evidenceTypes: readonly string[]; nested: { evidenceType: string } };",
      "}",
      "",
    ].join("\n"));
    // A CONSUMER: its two marker-named members are typed from the contract (`G.`) — it carries the
    // contract's readings, so counting names alone would wrongly call it a second definition.
    write("packages/quay/src/consumer.ts", [
      'import * as G from "./semantic/graph/contract/graph-contract.ts";',
      "export interface ProjectionResult {",
      "  contractVersion: typeof G.GRAPH_CONTRACT_VERSION;",
      "  datePrecision: ProjectionDatePrecision;",
      "}",
      "export interface ProjectionDatePrecision { basis: string; rows: Record<string, number>; }",
      "",
    ].join("\n"));

    const findings = findFieldRedefinitions(root);
    assert.deepEqual(findings, [], `expected no findings, got: ${JSON.stringify(findings)}`);
    // …and the same tree IS being walked: the one legitimate declaration in it is still read. Without
    // this, "no findings" would be indistinguishable from "the walk found no files".
    assert.deepEqual(
      findVocabularyDeclarations(root).map((d) => `${d.name}:${d.file}`),
      ["GRAPH_CONTRACT_VERSION:packages/quay/src/semantic/graph/contract/graph-contract.ts"],
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── DoD: the negative arms really bite ─────────────────────────────────────────────────────

test("DoD: every illegal fixture is refused with its predicted code (this is the negative-arm set)", () => {
  let bitten = 0;
  for (const fixture of ILLEGAL_FIXTURES) {
    const doc = goldenDocument();
    fixture.mutate(doc);
    const result = G.validateGraphDocument(doc);
    const codes = codesOf(result);
    assert.equal(result.ok, false, `${fixture.name}: ACCEPTED, expected ${fixture.expect.join("+")}`);
    for (const expected of fixture.expect) {
      assert.ok(codes.includes(expected), `${fixture.name}: expected ${expected}, got ${codes.join(",")}`);
    }
    bitten += 1;
  }
  // The count is asserted so deleting a fixture silently shrinks the suite's bite.
  assert.equal(bitten, ILLEGAL_FIXTURES.length);
  assert.ok(bitten >= 28, `expected at least 28 negative arms, found ${bitten}`);
});

test("DoD: every valid fixture really validates (so the refusals are not vacuous)", () => {
  for (const fixture of VALID_FIXTURES) {
    const result = G.validateGraphDocument(fixture.doc);
    assert.equal(result.ok, true, `${fixture.name} must validate: ${codesOf(result).join(",")}`);
  }
});

test("DoD: the error-code vocabulary has no duplicates and every code is a string constant", () => {
  assert.equal(new Set(G.CONTRACT_ERROR_CODES).size, G.CONTRACT_ERROR_CODES.length, "error codes must not be reused");
  for (const code of G.CONTRACT_ERROR_CODES) {
    assert.match(code, /^[A-Z][A-Z0-9_]+$/, `error code "${code}" must be SCREAMING_SNAKE_CASE`);
  }
  // A validator that only ever emits one code would pass every "refused" assertion above; the
  // fixture set alone already exercises 20+ distinct codes, so assert the breadth explicitly.
  const exercised = new Set();
  for (const fixture of ILLEGAL_FIXTURES) {
    const doc = goldenDocument();
    fixture.mutate(doc);
    for (const code of codesOf(G.validateGraphDocument(doc))) exercised.add(code);
  }
  assert.ok(exercised.size >= 20, `expected the fixtures to exercise >=20 distinct codes, got ${exercised.size}: ${[...exercised].join(",")}`);
});
