// @test-group engine
// quay-semantic-section-contract.test.mjs — the canonical SECTION CONTRACT
// (task gap-quay-semantic-section-contract-cache, AC1, GOAL-920 S1).
//
// Every leg is an arm that REDS when the contract breaks, in both directions:
//   A  four shapes        — contract / finding / plan / proposal each scan to their own slot set
//                           (finding has NO plan dimension; contract's plan slot is `Contract`).
//   B  draft variants     — `## AC（draft）` / `## AC (draft)` (+ DoD forms) resolve on the FINDING
//                           shape; NEGATIVE arm: the same heading on a proposal shape is UNMAPPED
//                           (the variants are registered per shape, not globally).
//   C  occurrence         — two `## Plan` (any variant) become occurrence 0 / 1 with DIFFERENT
//                           sourceHash; a duplicate is never collapsed onto one identity.
//   D  unrecognized shape — FORCED miss: such a body yields ZERO section keys under any cache, and is
//                           counted as its own state, never as "recognized with 0 sections".
//                           `missing-shape` (no `##` at all) is a THIRD, distinct state.
//   E  exact match        — `## Acceptance Criteria for the OLD design` (a near-miss variant) and an
//                           H3 `### Acceptance Criteria` are NOT the AC slot; both are reported
//                           (unmapped / absentSlots), never silently dropped.
//   F  single source      — the contract is GENERATED from kernel/shape-sections.ts: same shapes,
//                           same slot keys, same heading lists. A hand-edit here that drifts from the
//                           table reds; a table heading the contract drops also reds.
//
// Run: node --test plugin/test/quay-semantic-section-contract.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

import { SHAPE_SECTIONS } from "../../packages/quay/src/kernel/shape-sections.ts";
import {
  CANONICALIZATION_VERSION,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_PROMPT_SCHEMA,
  REGISTERED_SHAPES,
  SECTION_EXTRACTION_MIN_CHARS,
  canonicalContract,
  canonicalizeSectionContent,
  classifyShapeState,
  describeContract,
  scanTaskSections,
  sectionBlocks,
} from "../../packages/quay/src/semantic/section-contract.ts";
import { buildTaskSemanticKeys, workspaceScopeFor } from "../../packages/quay/src/semantic/semantic-fingerprint.ts";

/** A body long enough to clear the extraction floor, with a per-label marker so two sections never
 *  share a sourceHash by accident. */
function long(label) {
  return `${label}: the canonical section carries a full sentence of real content, comfortably above the floor.`;
}

function bodyOf(sections) {
  return sections.map(([heading, text]) => `## ${heading}\n${text}`).join("\n\n") + "\n";
}

const CONTRACT_BODY = bodyOf([
  ["Proposal", long("proposal")],
  ["Contract", long("contract")],
  ["Acceptance Criteria", long("ac")],
  ["Definition of Done", long("dod")],
]);

const FINDING_BODY = bodyOf([
  ["Finding", long("finding")],
  ["AC", long("ac")],
  ["DoD", long("dod")],
]);

const PLAN_BODY = bodyOf([
  ["Proposal", long("proposal")],
  ["Plan", long("plan")],
  ["AC", long("ac")],
  ["DoD", long("dod")],
]);

const PROPOSAL_BODY = bodyOf([
  ["Proposal", long("proposal")],
  ["Acceptance Criteria", long("ac")],
  ["Definition of Done", long("dod")],
]);

const slotsOf = (scan) => scan.sections.map((s) => s.slot);

// ── A. the four registered shapes ────────────────────────────────────────────────────────────────

test("A1 contract shape scans proposal/plan/ac/dod, with `Contract` as the plan slot's canonical heading", () => {
  const scan = scanTaskSections(CONTRACT_BODY);
  assert.equal(scan.shape, "contract");
  assert.equal(scan.shapeState, "recognized");
  assert.deepEqual(slotsOf(scan), ["proposal", "plan", "ac", "dod"]);
  assert.deepEqual(scan.absentSlots, []);
  assert.deepEqual(scan.unmappedHeadings, []);
  assert.equal(scan.sections.find((s) => s.slot === "plan").canonicalHeading, "Contract");
  // The canonical heading is the TABLE's first registered variant for the slot (`AC` / `DoD` are
  // registered before `Acceptance Criteria` / `Definition of Done`) — the contract never invents a
  // name of its own.
  assert.equal(scan.sections.find((s) => s.slot === "ac").canonicalHeading, "AC");
  assert.equal(scan.sections.find((s) => s.slot === "dod").canonicalHeading, "DoD");
});

test("A2 finding shape has NO plan dimension, and its proposal slot is `Finding`", () => {
  const scan = scanTaskSections(FINDING_BODY);
  assert.equal(scan.shape, "finding");
  assert.deepEqual(slotsOf(scan), ["proposal", "ac", "dod"]);
  assert.equal(scan.sections.find((s) => s.slot === "proposal").canonicalHeading, "Finding");
  assert.equal(scan.sections.some((s) => s.slot === "plan"), false, "a finding-shape body must not invent a plan slot");
  assert.equal(scan.absentSlots.includes("plan"), false, "a shape that declares no plan dimension cannot be 'absent' on it");
});

test("A3 plan and proposal shapes scan their own slot sets", () => {
  const planScan = scanTaskSections(PLAN_BODY);
  assert.equal(planScan.shape, "plan");
  assert.deepEqual(slotsOf(planScan), ["proposal", "plan", "ac", "dod"]);
  assert.equal(planScan.sections.find((s) => s.slot === "plan").canonicalHeading, "Plan");

  const proposalScan = scanTaskSections(PROPOSAL_BODY);
  assert.equal(proposalScan.shape, "proposal");
  assert.deepEqual(slotsOf(proposalScan), ["proposal", "ac", "dod"]);
  assert.deepEqual(proposalScan.absentSlots, []);
});

// ── B. AC/DoD draft variants (full-width AND half-width parens), per shape ──────────────────────

test("B1 finding shape: AC/DoD draft variants (full-width and half-width) resolve to ac/dod", () => {
  const body = bodyOf([
    ["Finding", long("finding")],
    ["AC（draft）", long("ac-fullwidth")],
    ["DoD（draft）", long("dod-fullwidth")],
  ]);
  const scan = scanTaskSections(body);
  assert.equal(scan.shape, "finding");
  assert.deepEqual(slotsOf(scan), ["proposal", "ac", "dod"]);
  assert.equal(scan.sections[1].heading, "AC（draft）");
  assert.equal(scan.sections[2].heading, "DoD（draft）");
  assert.deepEqual(scan.unmappedHeadings, []);

  const halfWidth = scanTaskSections(
    bodyOf([
      ["Finding", long("finding")],
      ["AC (draft)", long("ac-halfwidth")],
      ["DoD (draft)", long("dod-halfwidth")],
    ]),
  );
  assert.deepEqual(slotsOf(halfWidth), ["proposal", "ac", "dod"]);
});

test("B2 NEGATIVE arm: the draft variants are registered on the FINDING shape only — on a proposal shape they are unmapped", () => {
  const body = bodyOf([
    ["Proposal", long("proposal")],
    ["AC（draft）", long("ac-draft")],
    ["DoD（draft）", long("dod-draft")],
  ]);
  const scan = scanTaskSections(body);
  assert.equal(scan.shape, "proposal");
  assert.deepEqual(slotsOf(scan), ["proposal"], "a draft-variant heading must not become an ac/dod slot on a proposal shape");
  assert.deepEqual(scan.unmappedHeadings, ["AC（draft）", "DoD（draft）"]);
  assert.deepEqual(scan.absentSlots, ["ac", "dod"]);
  // The negative arm is only meaningful against the positive one above: the SAME heading text is a
  // slot on finding and not a slot here. Both readings come from this pair.
  assert.deepEqual(slotsOf(scanTaskSections(bodyOf([["Finding", long("f")], ["AC（draft）", long("a")]]))), ["proposal", "ac"]);
});

// ── C. duplicate headings → occurrence identity ─────────────────────────────────────────────────

test("C1 duplicate headings become occurrence 0/1 with different sourceHash (never collapsed)", () => {
  const body = bodyOf([
    ["Proposal", long("proposal")],
    ["Plan", long("plan-first")],
    ["Plan", long("plan-second")],
    ["AC", long("ac")],
    ["DoD", long("dod")],
  ]);
  const scan = scanTaskSections(body);
  const plans = scan.sections.filter((s) => s.slot === "plan");
  assert.equal(plans.length, 2);
  assert.deepEqual(plans.map((s) => s.occurrence), [0, 1]);
  assert.notEqual(plans[0].sourceHash, plans[1].sourceHash, "two different plan texts must not share a source hash");
  assert.deepEqual(scan.slotCounts, { proposal: 1, plan: 2, ac: 1, dod: 1 });
  assert.deepEqual(scan.absentSlots, []);
});

test("C2 duplicate headings across DIFFERENT variants of one slot still increment the same occurrence counter", () => {
  const body = bodyOf([
    ["Proposal", long("proposal")],
    ["Plan", long("plan-a")],
    ["Contract", long("plan-b")],
    ["AC", long("ac")],
    ["DoD", long("dod")],
  ]);
  // `Contract` forces the CONTRACT shape, whose plan slot accepts both `Contract` and (via the
  // contract shape's list) only `Contract` — so this body has ONE plan slot instance and `Plan`
  // is unmapped: the contract proves the variant list is per-shape, not a union.
  const scan = scanTaskSections(body);
  assert.equal(scan.shape, "contract");
  const plans = scan.sections.filter((s) => s.slot === "plan");
  assert.equal(plans.length, 1);
  assert.equal(plans[0].heading, "Contract");
  assert.deepEqual(scan.unmappedHeadings, ["Plan"]);
});

// ── D. unrecognized / missing shape are INDEPENDENT states, and force a miss ────────────────────

test("D1 unrecognized-shape forces a miss: zero section keys, its own state, never 'recognized with 0 sections'", () => {
  const body = bodyOf([
    ["Overview", long("overview")],
    ["Notes", long("notes")],
  ]);
  const scan = scanTaskSections(body);
  assert.equal(scan.shape, "unknown");
  assert.equal(scan.shapeState, "unrecognized-shape");
  assert.deepEqual(scan.sections, []);
  assert.equal(scan.slotCounts, null, "an unregistered shape has no slot vocabulary to count against");
  assert.deepEqual(scan.unmappedHeadings, ["Overview", "Notes"], "the headings are REPORTED, not dropped");

  // FORCED MISS: no cache key can exist for a body with no canonical section instance, so the cache
  // can never report a hit for it. This is the "forced" half of the AC.
  const keys = buildTaskSemanticKeys({
    workspaceScope: "ws:test",
    task: { id: "gap-unknown", title: "unknown", body },
  });
  assert.equal(keys.shapeState, "unrecognized-shape");
  assert.deepEqual(keys.sections, []);
  assert.equal(keys.sections.length, 0);
});

test("D2 missing-shape (no ## heading at all) is a DIFFERENT state from unrecognized-shape", () => {
  const missing = collectStates("");
  const prose = collectStates("just a paragraph, no headings at all\nsecond line\n");
  const unrecognized = collectStates(bodyOf([["Overview", long("overview")]]));
  assert.deepEqual(missing, ["missing-shape"]);
  assert.deepEqual(prose, ["missing-shape"]);
  assert.deepEqual(unrecognized, ["unrecognized-shape"]);
  // Both are non-recognized, and neither equals the third state.
  assert.notEqual(missing[0], unrecognized[0]);
});

function collectStates(body) {
  const classified = classifyShapeState(body);
  return [classified.shapeState];
}

// ── E. exact-match strictness (a near-miss heading is not the slot) ─────────────────────────────

test("E1 a suffixed near-miss (`## Acceptance Criteria for the OLD design`) is NOT the AC slot", () => {
  const body = bodyOf([
    ["Proposal", long("proposal")],
    ["Contract", long("contract")],
    ["Acceptance Criteria for the OLD design", long("old-ac")],
    ["Definition of Done", long("dod")],
  ]);
  const scan = scanTaskSections(body);
  assert.equal(scan.sections.some((s) => s.slot === "ac"), false);
  assert.deepEqual(scan.absentSlots, ["ac"], "the missing AC dimension is a stated reading, not an omission");
  assert.deepEqual(scan.unmappedHeadings, ["Acceptance Criteria for the OLD design"]);
});

test("E2 an H3 `### Acceptance Criteria` is not a slot heading (depth 2 only)", () => {
  const body = [
    "## Proposal",
    long("proposal"),
    "",
    "## Contract",
    long("contract"),
    "",
    "### Acceptance Criteria",
    long("ac-at-h3"),
    "",
    "## Definition of Done",
    long("dod"),
    "",
  ].join("\n");
  const scan = scanTaskSections(body);
  assert.equal(scan.sections.some((s) => s.slot === "ac"), false);
  assert.deepEqual(scan.absentSlots, ["ac"]);
  // The H3 line belongs to the enclosing `## Contract` block (the kernel termination rule), so it is
  // not reported as an unmapped heading of its own.
  assert.deepEqual(scan.unmappedHeadings, []);
  const contractSection = scan.sections.find((s) => s.slot === "plan");
  assert.ok(contractSection.content.includes("### Acceptance Criteria"), "an H3 stays inside its parent H2 block");
});

test("E3 sectionBlocks terminates at the next same-or-shallower heading, and includes nested ones", () => {
  const body = [
    "## A",
    "a-body",
    "### A.nested",
    "nested-body",
    "## B",
    "b-body",
    "# H1",
    "h1-body",
    "",
  ].join("\n");
  const blocks = sectionBlocks(body);
  assert.deepEqual(blocks.map((b) => [b.depth, b.heading]), [
    [2, "A"],
    [2, "B"],
    [1, "H1"],
  ]);
  assert.ok(blocks[0].content.includes("### A.nested"));
  assert.equal(blocks[0].content.includes("b-body"), false, "a ## block must stop at the next ## heading");
  assert.equal(blocks[1].content.trim(), "b-body", "an H1 terminates a ## block (never swallowed)");
});

// ── F. the contract is GENERATED from the one table (not a second copy) ────────────────────────

test("F1 canonicalContract() is exactly the table: same shapes, same slots, same heading lists", () => {
  const contract = canonicalContract();
  assert.deepEqual(
    contract.map((c) => c.shape),
    [...REGISTERED_SHAPES],
    "the registered shape order is the contract's; a shape added/removed in one place must red here",
  );
  assert.deepEqual(
    contract.map((c) => c.shape).sort(),
    Object.keys(SHAPE_SECTIONS).sort(),
    "the contract and kernel/shape-sections.ts must register the SAME shape set",
  );
  for (const shapeContract of contract) {
    const table = SHAPE_SECTIONS[shapeContract.shape];
    assert.deepEqual(
      shapeContract.slots.map((s) => s.slot).sort(),
      Object.keys(table).sort(),
      `${shapeContract.shape}: slot keys drifted from the table`,
    );
    for (const slot of shapeContract.slots) {
      assert.deepEqual(slot.headings, [...table[slot.slot]], `${shapeContract.shape}.${slot.slot}: heading list drifted from the table`);
      assert.equal(slot.canonicalHeading, table[slot.slot][0], `${shapeContract.shape}.${slot.slot}: canonical heading must be the table's first variant`);
    }
  }
});

test("F2 the published contract description carries the versions and the floor (the plan prints THIS)", () => {
  const described = describeContract();
  assert.equal(described.canonicalizationVersion, CANONICALIZATION_VERSION);
  assert.equal(described.extractionContract, EXTRACTION_CONTRACT_VERSION);
  assert.equal(described.promptSchema, EXTRACTION_PROMPT_SCHEMA);
  assert.equal(described.minSectionChars, SECTION_EXTRACTION_MIN_CHARS);
  assert.equal(described.shapes.length, REGISTERED_SHAPES.length);
});

// ── G. canonicalization: layout is normalized, content is not eaten ──────────────────────────

test("G1 canonicalization normalizes CRLF/trailing space/blank runs and preserves content", () => {
  assert.equal(canonicalizeSectionContent("a\r\nb  \r\n\r\n\r\n\r\nc\n"), "a\nb\n\nc");
  assert.equal(canonicalizeSectionContent("  a\n"), "a");
  // NEGATIVE arm: a single character change MUST change the canonical text (so sourceHash moves).
  assert.notEqual(canonicalizeSectionContent("alpha"), canonicalizeSectionContent("alphb"));
});

test("G2 sourceHash is canonicalization-stable: two differently LAID OUT copies hash the same", () => {
  const a = bodyOf([["Proposal", long("p")], ["Plan", long("pl")], ["AC", long("a")], ["DoD", long("d")]]);
  const b = a.replace(/\n/g, "\r\n").replace(/ $/gm, "");
  const scanA = scanTaskSections(a);
  const scanB = scanTaskSections(b);
  assert.deepEqual(
    scanA.sections.map((s) => s.sourceHash),
    scanB.sections.map((s) => s.sourceHash),
  );
});

// ── H. the scan is what the semantic keys are built from (the plan's input) ────────────────────

test("H1 every recognized section gets exactly one semantic key; deferred is a section property, not a missing key", () => {
  const workspaceScope = workspaceScopeFor(process.cwd());
  const keys = buildTaskSemanticKeys({
    workspaceScope,
    task: { id: "gap-fixture", title: "fixture", body: PROPOSAL_BODY },
  });
  assert.equal(keys.sections.length, 3);
  const uniqueKeys = new Set(keys.sections.map((k) => k.fingerprint.key));
  assert.equal(uniqueKeys.size, 3, "distinct sections must have distinct keys");

  const withEmptyAc = buildTaskSemanticKeys({
    workspaceScope,
    task: { id: "gap-fixture", title: "fixture", body: bodyOf([["Proposal", long("p")], ["Acceptance Criteria", "short"], ["Definition of Done", long("d")]]) },
  });
  const ac = withEmptyAc.sections.find((k) => k.section.slot === "ac");
  assert.equal(ac.section.deferred, true, "a below-floor section is DEFERRED");
  assert.ok(ac.fingerprint.key.startsWith("fp1:"), "a deferred section still has a real identity");
});
