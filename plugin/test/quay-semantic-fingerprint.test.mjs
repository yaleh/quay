// @test-group engine
// quay-semantic-fingerprint.test.mjs — the semantic key: what it binds, and what it must IGNORE
// (task gap-quay-semantic-section-contract-cache, AC2, GOAL-920 S1).
//
// The four arms the AC names, each a COMPUTED reading (never a claim):
//   1  status/labels/history change ⇒ semantic MISS count is 0 — AND the mechanical reading visibly
//                                     DID change (non-vacuous: the fields were read, not skipped).
//   2  one AC character changes     ⇒ EXACTLY the AC section misses; every other section hits.
//   3  the title changes            ⇒ EVERY semantic section of that task misses.
//   4  top-level `depends_on` and legacy `extra.depends_on` are BOTH read (through the one kernel
//                                     precedence rule) and NEITHER lands in the key.
// Plus the structural controls that keep 1-4 from being tautologies: every part of the key is
// load-bearing (mutating it changes the key), and no mechanical field name appears in the parts.
//
// Run: node --test plugin/test/quay-semantic-fingerprint.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { frontmatterDependsOnOrNull, parseFrontmatterCompletely } from "../../packages/quay/src/kernel/frontmatter.ts";
import {
  FINGERPRINT_ALGORITHM,
  MECHANICAL_FIELDS,
  MODEL_NAMESPACE_UNASSIGNED,
  buildTaskSemanticKeys,
  diffSectionKeys,
  mechanicalFacts,
  sectionIdentity,
  semanticFingerprint,
  stableStringify,
  workspaceScopeFor,
} from "../../packages/quay/src/semantic/semantic-fingerprint.ts";

const SCOPE = "ws:fixture";

function long(label) {
  return label + ": a sentence long enough to be a real semantic section, well above the floor.";
}

function bodyOf(pairs) {
  return pairs.map(([heading, text]) => "## " + heading + "\n" + text).join("\n\n") + "\n";
}

const BASE_BODY = bodyOf([
  ["Proposal", long("proposal")],
  ["Plan", long("plan")],
  ["Acceptance Criteria", long("acceptance criteria item")],
  ["Definition of Done", long("definition of done")],
]);

function task(overrides = {}) {
  return {
    id: "gap-fingerprint-fixture",
    title: "the fixture task",
    status: "ready",
    labels: ["gap"],
    depends_on: null,
    body: BASE_BODY,
    ...overrides,
  };
}

function keysFor(taskObj, extra = {}) {
  return buildTaskSemanticKeys({ workspaceScope: SCOPE, task: taskObj, ...extra });
}

const bySlot = (keys, slot) => keys.sections.find((k) => k.section.slot === slot);

// ── 1. mechanical changes ⇒ ZERO semantic misses ────────────────────────────────────────────────

test("1a status/labels/history changes produce 0 semantic misses, while the mechanical reading CHANGES", () => {
  const before = task();
  const after = task({ status: "done", labels: ["gap", "urgent", "shipped"] });
  const diff = diffSectionKeys(keysFor(before).sections, keysFor(after).sections);
  assert.equal(diff.miss.length, 0, "a status/label flip must not invalidate any extraction");
  assert.equal(diff.added.length, 0);
  assert.equal(diff.removed.length, 0);
  assert.equal(diff.hit.length, 4, "all four sections still hit");

  const historyBefore = [{ at: "2026-12-01T00:00:00Z", to: "ready" }];
  const historyAfter = [
    { at: "2026-12-01T00:00:00Z", to: "ready" },
    { at: "2026-12-02T00:00:00Z", to: "done" },
  ];
  const mechBefore = mechanicalFacts(before, historyBefore);
  const mechAfter = mechanicalFacts(after, historyAfter);
  // NON-VACUOUS: the fields this test claims were "read but not hashed" really did differ.
  assert.notEqual(mechBefore.status, mechAfter.status);
  assert.notDeepEqual(mechBefore.labels, mechAfter.labels);
  assert.notEqual(mechBefore.history.records, mechAfter.history.records);
  // ... and the key did not move with them.
  assert.equal(bySlot(keysFor(after), "ac").fingerprint.key, bySlot(keysFor(before), "ac").fingerprint.key);
});

test("1b the key's parts contain NO mechanical field (structural negative control)", () => {
  const parts = bySlot(keysFor(task()), "ac").fingerprint.parts;
  for (const field of MECHANICAL_FIELDS) {
    assert.equal(Object.prototype.hasOwnProperty.call(parts, field), false, field + " must never be a key part");
  }
  // The AC/DoD checkbox state is the most tempting mechanical input of all; the body it lives in is
  // hashed ONLY as a section's own text, never as a task-wide "progress" value.
  assert.deepEqual(Object.keys(parts).sort(), [
    "canonicalizationVersion",
    "extractionContract",
    "occurrence",
    "promptSchema",
    "servedModel",
    "shape",
    "slot",
    "sourceHash",
    "taskId",
    "title",
    "workspaceScope",
  ]);
});

// ── 2. one AC character ⇒ exactly the AC section misses ────────────────────────────────────────

test("2 one changed AC character misses EXACTLY the AC section", () => {
  const changedBody = BASE_BODY.replace(long("acceptance criteria item"), long("acceptance criteria item") + "!");
  assert.notEqual(changedBody, BASE_BODY, "fixture precondition: the body must actually differ");
  const diff = diffSectionKeys(keysFor(task()).sections, keysFor(task({ body: changedBody })).sections);
  assert.equal(diff.miss.length, 1, "exactly one section may miss");
  assert.equal(diff.miss[0].section.slot, "ac");
  assert.equal(diff.hit.length, 3);
  assert.deepEqual(diff.hit.map((k) => k.section.slot).sort(), ["dod", "plan", "proposal"]);
});

test("2b changing a section that is NOT AC misses only that section (the rule is per-section, not per-body)", () => {
  const changedBody = BASE_BODY.replace(long("plan"), long("plan revised"));
  const diff = diffSectionKeys(keysFor(task()).sections, keysFor(task({ body: changedBody })).sections);
  assert.deepEqual(diff.miss.map((k) => k.section.slot), ["plan"]);
  assert.equal(diff.hit.length, 3);
});

// ── 3. title change ⇒ every semantic section misses ────────────────────────────────────────────

test("3 a title change misses every semantic section of that task", () => {
  const diff = diffSectionKeys(keysFor(task()).sections, keysFor(task({ title: "a different title" })).sections);
  assert.equal(diff.miss.length, 4);
  assert.deepEqual(diff.miss.map((k) => k.section.slot).sort(), ["ac", "dod", "plan", "proposal"]);
  assert.equal(diff.hit.length, 0);
  assert.equal(diff.added.length, 0);
  assert.equal(diff.removed.length, 0);
});

// ── 4. depends_on: BOTH frontmatter homes read, neither hashed ─────────────────────────────────

/** Parse a task file's YAML frontmatter block with the kernel's ONE parser (no second YAML reader). */
function frontmatterOf(markdown) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(markdown);
  assert.ok(match, "fixture precondition: the task file carries a frontmatter block");
  return parseFrontmatterCompletely(match[1]);
}

test("4a top-level and legacy extra.depends_on are BOTH read (neither home is silently skipped)", () => {
  const topLevel = frontmatterOf("---\nid: t\ndepends_on:\n  - gap-a\n  - gap-b\n---\n");
  const legacyNested = frontmatterOf("---\nid: t\nextra:\n  depends_on:\n    - gap-a\n    - gap-b\n---\n");
  const both = frontmatterOf("---\nid: t\ndepends_on:\n  - gap-top\nextra:\n  depends_on:\n    - gap-nested\n---\n");
  const declaredEmpty = frontmatterOf("---\nid: t\ndepends_on: []\n---\n");
  const absent = frontmatterOf("---\nid: t\n---\n");

  assert.deepEqual(frontmatterDependsOnOrNull(topLevel), ["gap-a", "gap-b"]);
  assert.deepEqual(frontmatterDependsOnOrNull(legacyNested), ["gap-a", "gap-b"], "the legacy home must not be skipped");
  assert.deepEqual(frontmatterDependsOnOrNull(both), ["gap-top"], "top level wins (the canonical home)");
  assert.deepEqual(frontmatterDependsOnOrNull(declaredEmpty), [], "declared-empty is NOT the same reading as absent");
  assert.equal(frontmatterDependsOnOrNull(absent), null, "absent is its own reading (缺值 ≠ 空)");

  for (const [label, fm] of [
    ["top-level", topLevel],
    ["legacy", legacyNested],
    ["both", both],
    ["declared-empty", declaredEmpty],
    ["absent", absent],
  ]) {
    const facts = mechanicalFacts({ id: "t", depends_on: frontmatterDependsOnOrNull(fm) });
    assert.equal(facts.excludedFromFingerprint.includes("dependsOn"), true, label + ": dependsOn is published as excluded");
  }
  assert.deepEqual(mechanicalFacts({ id: "t", depends_on: frontmatterDependsOnOrNull(declaredEmpty) }).dependsOn, {
    state: "declared",
    ids: [],
  });
  assert.deepEqual(mechanicalFacts({ id: "t", depends_on: frontmatterDependsOnOrNull(absent) }).dependsOn, {
    state: "absent",
    ids: [],
  });
});

test("4b depends_on does NOT enter the key: two tasks identical except their edge share every section key", () => {
  const withTop = task({ depends_on: ["gap-a"] });
  const withLegacy = task({ depends_on: ["gap-a"] });
  const withNone = task({ depends_on: null });
  const a = keysFor(withTop).sections.map((k) => k.fingerprint.key);
  const b = keysFor(withLegacy).sections.map((k) => k.fingerprint.key);
  const c = keysFor(withNone).sections.map((k) => k.fingerprint.key);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
  // NON-VACUOUS: the mechanical reading DID see the edge.
  assert.deepEqual(mechanicalFacts(withTop).dependsOn, { state: "declared", ids: ["gap-a"] });
  assert.deepEqual(mechanicalFacts(withNone).dependsOn, { state: "absent", ids: [] });
});

// ── 5. every key part is load-bearing ─────────────────────────────────────────────────────────

test("5 each key part changes the key when mutated (no part is decorative)", () => {
  const base = {
    workspaceScope: SCOPE,
    taskId: "t1",
    shape: "plan",
    slot: "ac",
    occurrence: 0,
    title: "title",
    sourceHash: "sha256:aaa",
    canonicalizationVersion: "quay-section-canonicalization/v1",
    extractionContract: "quay-section-extraction/v1",
    promptSchema: "quay-section-extract-prompt/v1",
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
  };
  const baseKey = semanticFingerprint(base).key;
  assert.equal(baseKey.startsWith(FINGERPRINT_ALGORITHM + ":"), true);
  const mutations = {
    workspaceScope: "ws:other",
    taskId: "t2",
    shape: "contract",
    slot: "dod",
    occurrence: 1,
    title: "title!",
    sourceHash: "sha256:bbb",
    canonicalizationVersion: "quay-section-canonicalization/v2",
    extractionContract: "quay-section-extraction/v2",
    promptSchema: "quay-section-extract-prompt/v2",
    servedModel: "claude-opus-5-5",
  };
  for (const [part, value] of Object.entries(mutations)) {
    const mutated = { ...base, [part]: value };
    assert.notEqual(semanticFingerprint(mutated).key, baseKey, part + " must be load-bearing");
  }
});

test("5b key stability: same parts in ANY field order hash identically (stableStringify), and a different model namespace cannot collide", () => {
  const one = {
    workspaceScope: SCOPE, taskId: "t", shape: "plan", slot: "ac", occurrence: 0, title: "x",
    sourceHash: "sha256:aaa", canonicalizationVersion: "v1", extractionContract: "e1",
    promptSchema: "p1", servedModel: "unassigned",
  };
  const reordered = Object.fromEntries(Object.entries(one).reverse());
  assert.equal(semanticFingerprint(one).key, semanticFingerprint(reordered).key);
  assert.equal(stableStringify({ b: 1, a: 2 }), stableStringify({ a: 2, b: 1 }));

  const otherModel = keysFor(task(), { servedModel: "claude-opus-5-5" });
  const unassigned = keysFor(task());
  assert.notEqual(otherModel.sections[0].fingerprint.key, unassigned.sections[0].fingerprint.key);
  assert.equal(otherModel.sections[0].fingerprint.parts.servedModel, "claude-opus-5-5");
});

// ── 6. occurrence identity is the pairing key (not the array index) ───────────────────────────

test("6 inserting a section does not silently re-pair the other sections", () => {
  const withExtra = BASE_BODY.replace("## Plan\n", "## Plan\n" + long("plan inserted first") + "\n\n## Plan\n");
  const diff = diffSectionKeys(keysFor(task()).sections, keysFor(task({ body: withExtra })).sections);
  assert.deepEqual(diff.added.map((k) => sectionIdentity(k.section)), ["plan#1"], "the new second plan is an ADDITION");
  assert.deepEqual(diff.miss.map((k) => sectionIdentity(k.section)), ["plan#0"], "the original plan text moved to occurrence 0/1 pairing, so #0 re-pairs against the inserted text");
  assert.equal(diff.removed.length, 0);
  assert.equal(diff.hit.length, 3);
});

// ── 7. workspace scope is the real workspace identity (symlink-stable) ────────────────────────

test("7 workspaceScopeFor is realpath-stable and scope-separating", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sem-scope-"));
  try {
    const real = path.join(dir, "ws");
    fs.mkdirSync(real, { recursive: true });
    const link = path.join(dir, "ws-link");
    fs.symlinkSync(real, link);
    assert.equal(workspaceScopeFor(link), workspaceScopeFor(real), "the same workspace through a symlink is ONE scope");

    const other = path.join(dir, "ws2");
    fs.mkdirSync(other, { recursive: true });
    assert.notEqual(workspaceScopeFor(other), workspaceScopeFor(real), "two workspaces must never share a scope");
    assert.match(workspaceScopeFor(real), /^ws:[0-9a-f]{16}$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
