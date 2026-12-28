// @test-group product
// pec-cockpit-handoff.test.mjs — PEC-010: the Quay → ClaudeCodeUI cockpit handoff contract and its
// receipt.
//
// ── WHAT THIS FILE IS FOR ──────────────────────────────────────────────────────────────────────
// The contract's load-bearing claim is NEGATIVE: "Fast Track all-green (tasks done, gates green, a
// fixture/mock test passing) is not evidence that the deployed entrypoint or the submit port is
// wired." A test that only checked "a good receipt validates" would pass against a validator that
// accepts everything — and would have passed against the real 2026-12-28 state (all green, nothing
// wired). So this file is mostly the REFUSAL side, driven through the real judge
// (`packages/quay/src/semantic/graph/cockpit-contract.ts`) and the same fixtures the checker uses
// (`scripts/analysis/pec-010-handoff.mjs`): one definition of "known good" for both.
//
// ── AC / DoD COVERAGE MAP ─────────────────────────────────────────────────────────────────────
//   AC1 (contract: version / endpoints / fields / compatibility / receipt schema)
//        → "the contract carries the five sections and no field drift" +
//          "a handoff contract from another version is refused" +
//          "the AC command is green" (the --check end-to-end case)
//   AC2 (ownership + no consumer product code)
//        → "the doc's facts block equals the module's facts" (the ownership statements are
//          part of that block's source constants) + the checker's `no-consumer-product-code` arm
//   AC3 (no fabricated cross-project depends_on) → "every PEC dependency edge resolves inside
//          the Quay task store" + "PEC-010's own edge is the known-true sample"
//   AC4 (the Quay-side minimal client can read a projection and emit a receipt; not-evaluated
//          when no external UI is connected)
//        → "the minimal client reads a real projection and still cannot pass" +
//          "a root with no store reads not-evaluated, not zero"
//   AC5 (deployedEntrypoint / submitPort are separate and cannot be inherited from green)
//        → "task status, green gates and fixture mocks cannot produce wired:true" +
//          "the all-green/nothing-wired receipt derives not-evaluated" +
//          "a receipt that declares pass is refused"
//   DoD 1 (this file) · DoD 4 (the negative arm) → "the all-green/nothing-wired receipt ..."
//   DoD 2 (doc + checker readings) → "the doc's facts block equals the module's facts"
//
// Run: scripts/test.sh plugin/test/pec-cockpit-handoff.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as CC from "../../packages/quay/src/semantic/graph/cockpit-contract.ts";
import * as G from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as P from "../../packages/quay/src/semantic/graph/graph-projection.ts";
import {
  REPO_ROOT,
  allGreenNothingWiredReceipt,
  parseFactsBlock,
  passReceipt,
  readTaskGraph,
} from "../../scripts/analysis/pec-010-handoff.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOC_PATH = path.resolve(HERE, "..", "..", "docs", "references", "pec-cockpit-handoff.md");
const EMITTED_AT = "2026-12-28T00:00:00.000Z";
const TEMP_ROOTS = [];

function tempRoot(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pec010-test-${label}-`));
  TEMP_ROOTS.push(root);
  return root;
}

after(() => {
  for (const root of TEMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* a scratch dir we cannot remove is not a verdict */
    }
  }
  TEMP_ROOTS.length = 0;
});

function codesOf(validation) {
  return validation.issues.map((issue) => issue.code);
}

function assertRefused(receipt, expectedCode, why) {
  const validation = CC.validateCockpitReceipt(receipt);
  const codes = codesOf(validation);
  assert.equal(validation.ok, false, `${why}: the receipt was ACCEPTED but must be refused`);
  assert.ok(codes.includes(expectedCode), `${why}: expected ${expectedCode}, got ${codes.join(",") || "(none)"}`);
}

// ── 1. CONTRACT SURFACE / PARSING ───────────────────────────────────────────────────────────

test("the contract carries the five required sections and no field drift", () => {
  const contract = CC.describeCockpitHandoff();
  for (const section of ["contractVersion", "endpoints", "fields", "compatibility", "receiptSchema"]) {
    assert.ok(Object.prototype.hasOwnProperty.call(contract, section), `section ${section} is absent`);
  }
  const validation = CC.validateHandoffContract(contract);
  assert.deepEqual(codesOf(validation), [], "the contract it hands out must validate");

  // AC1: every projection response key is documented, and nothing else is.
  const drift = CC.fieldSemanticsDrift();
  assert.deepEqual(drift, { missing: [], extra: [] });
  assert.deepEqual(
    contract.fields.map((field) => field.key).sort(),
    [...P.PROJECTION_RESPONSE_KEYS].sort(),
  );

  // The version constants are READ from the projection, never re-typed.
  assert.equal(contract.compatibility.projectionSchema, P.GRAPH_PROJECTION_SCHEMA_VERSION);
  assert.equal(CC.HANDOFF_INCREMENTAL_SCHEMA, P.PROJECTION_INCREMENTAL_SCHEMA_VERSION);
  assert.deepEqual([...contract.refusals].sort(), [...P.PROJECTION_REFUSAL_CODES].sort());

  // Every endpoint names a real target: functions exist, routes/flags are code positions.
  assert.ok(contract.endpoints.length > 0);
  for (const endpoint of contract.endpoints) {
    if (endpoint.kind === "api-function") assert.equal(typeof P[endpoint.target], "function", `${endpoint.id} is not exported`);
  }
});

test("a handoff contract from another version is refused (version incompatibility)", () => {
  const contract = CC.describeCockpitHandoff();
  const old = { ...structuredClone(contract), contractVersion: "quay-pec-cockpit-handoff/v0" };
  assert.ok(codesOf(CC.validateHandoffContract(old)).includes("HANDOFF_VERSION_UNSUPPORTED"));

  const text = JSON.stringify(contract);
  const roundTrip = CC.parseHandoffContract(text);
  assert.equal(roundTrip.ok, true);
  assert.equal(roundTrip.document.contractVersion, CC.COCKPIT_HANDOFF_CONTRACT_VERSION);
  assert.equal(JSON.stringify(roundTrip.document), text, "serialization round-trip must not change the contract");

  assert.deepEqual(codesOf(CC.parseHandoffContract("{not json")), ["HANDOFF_NOT_JSON"]);
  assert.deepEqual(codesOf(CC.validateHandoffContract(42)), ["HANDOFF_NOT_OBJECT"]);

  // Ownership prose is contract data: changing it alone is refused (AC2).
  const drifted = structuredClone(contract);
  drifted.consumer = { ...drifted.consumer, trigger: "Quay decides when ClaudeCodeUI may start" };
  assert.ok(codesOf(CC.validateHandoffContract(drifted)).includes("HANDOFF_CONSUMER_OWNERSHIP_DRIFT"));

  // Dropping one field from the table is the "documented nothing" defect.
  const dropped = structuredClone(contract);
  dropped.fields = dropped.fields.slice(1);
  assert.ok(codesOf(CC.validateHandoffContract(dropped)).includes("HANDOFF_FIELD_SEMANTICS_DRIFT"));
});

// ── 2. RECEIPT: THE POSITIVE CONTROL AND ITS REFUSALS ──────────────────────────────────────

test("a genuinely wired receipt passes — and its status is derived, not declared", () => {
  const receipt = passReceipt();
  const validation = CC.validateCockpitReceipt(receipt);
  assert.deepEqual(codesOf(validation), []);
  assert.equal(receipt.status, "pass");
  assert.equal(validation.derivedStatus, "pass");

  // A caller CANNOT hand in `status: "pass"`: createCockpitReceipt derives it from the readings.
  const unwired = CC.createCockpitReceipt({
    consumer: { repo: "claudecodeui" },
    emittedAt: EMITTED_AT,
    consumedViews: ["timeline"],
    fieldCoverage: [{ field: "rows", state: "covered", note: null }],
    deployedEntrypoint: CC.wiringReading({ kind: "none" }),
    submitPort: CC.wiringReading({ kind: "none" }),
    status: "pass",
  });
  assert.notEqual(unwired.status, "pass", "a declared pass survived into the receipt");
  assert.equal(unwired.status, "not-evaluated");
});

test("a receipt that declares an approval its readings do not imply is refused", () => {
  const unwired = passReceipt();
  unwired.deployedEntrypoint = CC.wiringReading({ kind: "none" });
  unwired.status = CC.deriveReceiptStatus(unwired);
  assert.equal(unwired.status, "not-evaluated");
  // The honest not-evaluated receipt is VALID — it is not a malformed one.
  assert.deepEqual(codesOf(CC.validateCockpitReceipt(unwired)), []);

  // ...but the same receipt declaring pass is refused (AC5).
  assertRefused({ ...structuredClone(unwired), status: "pass" }, "RECEIPT_STATUS_MISDECLARED", "forced pass");
});

test("a receipt from an older contract or projection version is refused and never passes", () => {
  const oldContract = passReceipt();
  oldContract.contractVersion = "quay-pec-cockpit-handoff/v0";
  assertRefused(oldContract, "RECEIPT_CONTRACT_VERSION_UNSUPPORTED", "old contract version");
  assert.equal(CC.deriveReceiptStatus(oldContract), "not-evaluated", "an old-version receipt must not derive pass");

  const oldProjection = passReceipt();
  oldProjection.projectionSchema = "quay-pec-graph-projection/v0";
  assertRefused(oldProjection, "RECEIPT_PROJECTION_VERSION_UNSUPPORTED", "old projection version");

  const oldSchema = passReceipt();
  oldSchema.receiptSchema = "quay-pec-cockpit-receipt/v0";
  assertRefused(oldSchema, "RECEIPT_SCHEMA_UNSUPPORTED", "old receipt schema");

  // The version pair cannot be waved through by a shape that is otherwise perfect.
  const mintedAtSecondPrecision = passReceipt();
  mintedAtSecondPrecision.emittedAt = "2026-12-28T00:00:00Z";
  assertRefused(mintedAtSecondPrecision, "RECEIPT_TIMESTAMP_INVALID", "second-precision timestamp");
});

// ── 3. WIRING: THE AC5 / DoD4 NEGATIVE ARM ─────────────────────────────────────────────────

test("task status, green gates and fixture mocks cannot produce wired:true", () => {
  for (const kind of CC.WIRING_RULES.nonEvidenceKinds) {
    const claimed = CC.wiringReading({ kind, locator: `fixture://${kind}`, observedWired: true });
    assert.equal(claimed.wired, false, `${kind} produced wired:true`);
    assert.equal(claimed.state, "not-evaluated", `${kind} produced state=${claimed.state}`);
    assert.ok(claimed.reason.length > 0, "a forced not-evaluated reading must still say why");
  }
  // An admissible kind without a locator or without a boolean reading is not a reading either.
  assert.equal(CC.wiringReading({ kind: "call-site", observedWired: true }).state, "not-evaluated");
  assert.equal(CC.wiringReading({ kind: "runtime-probe", locator: "svc://cockpit#submit" }).state, "not-evaluated");
});

test("the all-green/nothing-wired receipt derives not-evaluated and cannot be declared pass", () => {
  const green = allGreenNothingWiredReceipt();
  assert.notEqual(green.status, "pass", "Fast Track all green + unwired derived PASS");
  assert.equal(green.status, "not-evaluated");
  assert.equal(green.deployedEntrypoint.wired, false);
  assert.equal(green.submitPort.wired, false);
  assert.deepEqual(codesOf(CC.validateCockpitReceipt(green)), [], "the honest not-evaluated receipt must be valid");

  assertRefused({ ...structuredClone(green), status: "pass" }, "RECEIPT_STATUS_MISDECLARED", "declared pass over all-green");

  // The two surfaces are judged independently: one wired does not carry the other.
  const halfWired = passReceipt();
  halfWired.submitPort = CC.wiringReading({ kind: "none" });
  halfWired.status = CC.deriveReceiptStatus(halfWired);
  assert.equal(halfWired.status, "not-evaluated", "a wired entrypoint must not lift an unwired submit port to pass");
});

// ── 4. THE MINIMAL CLIENT (AC4) ────────────────────────────────────────────────────────────

test("a root with no store reads not-evaluated, not zero", () => {
  const root = tempRoot("empty");
  const client = CC.runMinimalCockpitClient({ root, emittedAt: EMITTED_AT });
  assert.equal(client.projection.state, "not-evaluated");
  assert.equal(client.projection.code, "PROJECTION_STORE_ABSENT");
  assert.equal(client.receipt.status, "not-evaluated");
  assert.equal(client.receipt.deployedEntrypoint.wired, false);
  assert.equal(client.receipt.submitPort.wired, false);
  assert.deepEqual(codesOf(client.validation), []);

  // The scaffold keys exist on a not-evaluated answer, but they are NOT readings: the receipt
  // must say not-evaluated for them, while the envelope keys stay covered.
  const coverage = new Map(client.receipt.fieldCoverage.map((entry) => [entry.field, entry.state]));
  assert.equal(coverage.get("state"), "covered");
  assert.equal(coverage.get("store"), "covered");
  for (const readingKey of ["coverage", "unknown", "relationCount", "relations", "datePrecision", "rows"]) {
    assert.equal(coverage.get(readingKey), "not-evaluated", `${readingKey} must not read as covered on a not-evaluated answer`);
  }
});

test("the minimal client reads a real projection and still cannot pass", () => {
  const root = tempRoot("store");
  const created = G.createGraphStore({ root, workspaceScope: "workspace:pec-010-test", at: EMITTED_AT });
  assert.equal(created.state, "created");
  G.writeGraphStore(root, created.store, EMITTED_AT);

  const first = CC.runMinimalCockpitClient({ root, emittedAt: EMITTED_AT });
  assert.equal(first.projection.state, "ok", "the client must read a real on-disk projection");
  assert.equal(first.receipt.consumedViews.length, 1);
  assert.equal(first.receipt.status, "not-evaluated", "reading a projection is not a deployment");
  assert.ok(first.receipt.fieldCoverage.every((entry) => entry.state === "covered"), "an ok answer covers every key");
  assert.deepEqual(codesOf(first.validation), []);

  // Determinism: no clock, no ordering leak — two identical runs are byte-identical.
  const second = CC.runMinimalCockpitClient({ root, emittedAt: EMITTED_AT });
  assert.equal(JSON.stringify(second.receipt), JSON.stringify(first.receipt));
  assert.equal(JSON.stringify(second.projection), JSON.stringify(first.projection));

  // The client's own receipt cannot be forced to pass either.
  assertRefused({ ...structuredClone(first.receipt), status: "pass" }, "RECEIPT_STATUS_MISDECLARED", "client receipt forced pass");
});

// ── 5. DOC ↔ MODULE (DoD 2) ────────────────────────────────────────────────────────────────

test("the doc's facts block equals the module's facts", () => {
  const markdown = fs.readFileSync(DOC_PATH, "utf8");
  const facts = parseFactsBlock(markdown);
  assert.ok(facts, "the doc must carry a `cockpit-handoff-facts` block");
  assert.deepEqual(facts, { ...CC.HANDOFF_DOC_FACTS });

  // The ownership statements are contract data, reproduced verbatim where a human reads them.
  assert.ok(markdown.includes(CC.HANDOFF_EXTERNAL_OWNERSHIP.taskCreation));
  assert.ok(markdown.includes(CC.HANDOFF_EXTERNAL_OWNERSHIP.trigger));
  assert.ok(markdown.includes(CC.HANDOFF_EXTERNAL_OWNERSHIP.acceptanceResponsibility));
});

// ── 6. PEC DEPENDENCY GRAPH (AC3 / DoD 3) ──────────────────────────────────────────────────

test("every PEC dependency edge resolves inside the Quay task store", () => {
  const tasks = readTaskGraph(REPO_ROOT);
  const pecTasks = [...tasks.values()].filter((task) => task.id.startsWith("PEC-"));
  assert.ok(pecTasks.length >= 13, `expected the PEC tasks, found ${pecTasks.length}`);

  // Known-true sample first (硬规则 2): the predicate must find PEC-010 → PEC-008/009.
  const self = tasks.get("PEC-010");
  assert.ok(self, "PEC-010 is missing from the task store");
  assert.deepEqual([...self.dependsOn].sort(), ["PEC-008", "PEC-009"]);

  const external = [];
  for (const task of pecTasks) {
    for (const dep of task.dependsOn) if (!tasks.has(dep)) external.push(`${task.id}->${dep}`);
  }
  assert.deepEqual(external, [], "PEC tasks may only depend on Quay tasks (no fabricated cross-project edge)");

  // Metadata is not an edge: the consumer's ownership is recorded in `extra`, never in depends_on.
  const ownership = Object.values(self.extra ?? {}).map((value) => String(value));
  for (const value of ownership) assert.equal(self.dependsOn.includes(value), false, `external ownership "${value}" was declared as a dependency`);
  assert.equal(CC.describeCockpitHandoff().independence.crossProjectDependencyEdges.length, 0);
});

// ── 7. THE AC COMMAND ITSELF ───────────────────────────────────────────────────────────────

test("the AC command is green and its JSON verdict is pass", () => {
  const stdout = execFileSync(
    process.execPath,
    [path.resolve(HERE, "..", "..", "scripts", "analysis", "pec-010-handoff.mjs"), "--check", "--json"],
    { cwd: path.resolve(HERE, "..", ".."), encoding: "utf8" },
  );
  const result = JSON.parse(stdout);
  assert.equal(result.verdict, "pass");
  assert.equal(result.exitCode, 0);
  assert.equal(result.arms.length, 9);
  for (const arm of result.arms) assert.equal(arm.state, "pass", `${arm.name}: ${arm.detail}`);
  assert.equal(result.readings.contractVersion, CC.COCKPIT_HANDOFF_CONTRACT_VERSION);
});
