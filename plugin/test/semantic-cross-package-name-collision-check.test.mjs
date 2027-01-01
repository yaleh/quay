// @test-group engine
// semantic-cross-package-name-collision-check.test.mjs — the RED/GREEN controls for
// plugin/scripts/semantic-cross-package-name-collision-check.ts
// (task gap-routine-architecture-analysis-cross-package-type-name-collisions-semantic-sibl; routine
// finding `cross-package-type-name-collisions-semantic-siblings`, runId
// architecture-analysis-1798815247515).
//
// What this proves, and why each half is needed:
//   RED   — the predicate FIRES on a known-true sample. Without this half, a scanner that reads
//           nothing and reports "0 collisions" is indistinguishable from a clean tree (硬规则 2/4).
//           Two arms: an `export interface` collision (the shape the finding named) and an
//           `export type` collision (the shape the finding MISSED — `ValidationResult` was exactly
//           that, one declaration keyword away from the three it listed; 硬规则 5b).
//   GREEN — the REAL repo corpus reports evaluated-with-0-collisions AND a non-zero declaration
//           count, so the green reading is a measurement over the whole surface, not an empty read.
//   NOT-EVALUATED — a missing subject surface, a surface with no sibling pair, and a surface that
//           yields no declarations at all each report `evaluated:false` with a NAMED reason. ⛔ None
//           of them may report 0 collisions: "could not look" must never share a value with "looked
//           and found nothing" (硬规则 3b).
//
// Run:
//   scripts/test.sh plugin/test/semantic-cross-package-name-collision-check.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CANARY_NAME,
  declarationsOf,
  classify,
  canary,
  scanCollisions,
  SEMANTIC_DIR_REL,
} from "../scripts/semantic-cross-package-name-collision-check.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

// ── RED: an `export interface` collision between two sibling subpackages ────────────────────────
test("RED (interface): the same name in two subpackages is ONE collision naming both sites", () => {
  const decls = [
    ...declarationsOf("export interface EvidenceRef {\n  evidenceId: string;\n}\n", "a/contract.ts", "a"),
    ...declarationsOf("export interface EvidenceRef {\n  kind: string;\n}\n", "b/contract.ts", "b"),
    // A third declaration inside ONE of the two packages must not change the collision count.
    ...declarationsOf("export interface OnlyInB {\n  x: string;\n}\n", "b/extra.ts", "b"),
  ];
  const { collisions } = classify(decls);
  assert.equal(collisions.length, 1, `expected exactly 1 collision, got ${JSON.stringify(collisions)}`);
  assert.equal(collisions[0].name, "EvidenceRef");
  assert.equal(collisions[0].sites.length, 2);
  assert.deepEqual(
    collisions[0].sites.map((s) => s.subpackage).sort(),
    ["a", "b"],
    "both declaring subpackages must be named",
  );
  assert.deepEqual(
    collisions[0].sites.map((s) => s.file),
    ["a/contract.ts", "b/contract.ts"],
    "both declaring files must be named (a site the reader can open)",
  );
});

// ── RED: the same defect one declaration keyword away (`export type`) ──────────────────────────
test("RED (export type): an `export type` collision is caught too — the ValidationResult shape", () => {
  const decls = [
    ...declarationsOf("export type ValidationResult =\n  | { ok: true; value: string };\n", "a/c.ts", "a"),
    ...declarationsOf("export type ValidationResult =\n  | { ok: true; document: string };\n", "b/c.ts", "b"),
  ];
  const { collisions } = classify(decls);
  assert.equal(collisions.length, 1, "an `export type` collision is the same defect and must fire");
  assert.equal(collisions[0].name, "ValidationResult");
  assert.equal(collisions[0].sites[0].kind, "type");
});

// ── GREEN-control: a same-named NON-exported declaration is not a collision ────────────────────
test("GREEN-control: a non-exported duplicate (and a re-export) is NOT a collision", () => {
  const decls = [
    ...declarationsOf("interface EvidenceRef {\n  evidenceId: string;\n}\n", "a/c.ts", "a"),
    ...declarationsOf("interface EvidenceRef {\n  kind: string;\n}\n", "b/c.ts", "b"),
    // A re-export binds no new contract: `export type { X } from …` is not a declaration.
    ...declarationsOf('export type { EvidenceRef } from "./other.ts";\n', "a/x.ts", "a"),
  ];
  assert.deepEqual(classify(decls).collisions, [], "non-exported names cannot bind to a wrong contract");
});

// ── GREEN-control: a same-name-within-ONE-subpackage repeat is reported, never judged ──────────
test("GREEN-control: within-subpackage repeats are informational and never a collision", () => {
  const decls = [
    ...declarationsOf("export interface SnapshotOutcome {\n  a: string;\n}\n", "a/one.ts", "a"),
    ...declarationsOf("export interface SnapshotOutcome {\n  b: string;\n}\n", "a/two.ts", "a"),
  ];
  const r = classify(decls);
  assert.deepEqual(r.collisions, [], "both declarations are in the SAME subpackage — not this check's defect");
  assert.equal(r.withinSubpackage.length, 1);
  assert.equal(r.withinSubpackage[0].name, "SnapshotOutcome");
});

// ── the instrument's own canary: the predicate it will judge with must fire ────────────────────
test("canary: the shared predicate fires on the known-true sample", () => {
  const c = canary();
  assert.equal(c.ok, true, c.detail);
  assert.match(c.detail, new RegExp(CANARY_NAME));
});

// ── NOT-EVALUATED #1: the subject surface is absent ───────────────────────────────────────────
test("NOT-EVALUATED (absent): a root with no semantic dir reports evaluated:false + a named reason", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "scc-absent-"));
  try {
    const r = scanCollisions(tmp);
    assert.equal(r.evaluated, false);
    assert.match(String(r.reason), /semantic-directory-unreadable/);
    assert.deepEqual(r.collisions, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── NOT-EVALUATED #2: one subpackage — there is no sibling pair to collide ────────────────────
test("NOT-EVALUATED (no sibling pair): a single subpackage reports evaluated:false", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "scc-single-"));
  try {
    const only = path.join(tmp, SEMANTIC_DIR_REL, "domain-history");
    fs.mkdirSync(only, { recursive: true });
    fs.writeFileSync(path.join(only, "contract.ts"), "export interface A {\n  a: string;\n}\n");
    const r = scanCollisions(tmp);
    assert.equal(r.evaluated, false);
    assert.match(String(r.reason), /fewer-than-two-subpackages/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── NOT-EVALUATED #3: two subpackages, zero declarations read (the vacuous-pass shape) ────────
test("NOT-EVALUATED (zero declarations): two empty subpackages are NOT a clean reading", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "scc-empty-"));
  try {
    for (const pkg of ["domain-history", "graph"]) {
      const d = path.join(tmp, SEMANTIC_DIR_REL, pkg);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "empty.ts"), "// no top-level export here\n");
    }
    const r = scanCollisions(tmp);
    assert.equal(r.evaluated, false, "0 declarations read must not read as 0 collisions");
    assert.match(String(r.reason), /zero-declarations/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── GREEN: the REAL corpus — evaluated, non-vacuous, and 0 collisions ─────────────────────────
test("GREEN: the real semantic/ surface has 0 cross-subpackage name collisions", () => {
  const r = scanCollisions(REPO_ROOT);
  assert.equal(r.evaluated, true, `real corpus must be evaluable; reason: ${r.reason}`);
  assert.ok(r.subpackages.length >= 2, `expected sibling subpackages, got ${JSON.stringify(r.subpackages)}`);
  assert.ok(
    r.declarationsScanned > 0,
    "the green reading must be non-vacuous — a scanner that read 0 declarations cannot certify 0 collisions",
  );
  assert.deepEqual(
    r.collisions.map((c) => c.name),
    [],
    `the real corpus must carry no cross-subpackage name collision; got ${JSON.stringify(r.collisions)}`,
  );
});

// ── GREEN: the check is a CHECK — the names the finding named are gone from the colliding set ──
test("GREEN: the four names this task renamed are no longer cross-package duplicates", () => {
  const r = scanCollisions(REPO_ROOT);
  const names = new Set(r.collisions.map((c) => c.name));
  for (const gone of ["EvidenceRef", "LineageReplay", "NormalizedQuery", "ValidationResult"]) {
    assert.equal(names.has(gone), false, `${gone} must no longer be declared by two sibling subpackages`);
  }
});
