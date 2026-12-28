// @test-group product
// pec-checker-specifier-resolution.test.mjs — AC-1091 (gap-pec-checkers-pin-pre-move-import-specifiers).
//
// ── WHAT WENT WRONG, AND WHAT THIS FILE PINS ─────────────────────────────────────────────────
// `pec-006:no-redeclaration` asserted the claim layer's import with a hand-rolled regex over a
// relative LITERAL (`from "./graph-contract.ts"`). Commit 4fafa8377 legally moved the contract to
// `semantic/graph/contract/graph-contract.ts` and updated every real import — but not that literal.
// The layer still imports the shared contract; the checker reported "the claim layer does not import
// the contract". One value standing for two different facts (硬规则 3b), a stale red that looks
// exactly like a module violation.
//
// Two properties are pinned here, and they are the two halves that were missing:
//   1. THE JUDGE ACTUALLY RUNS. Before this file, `grep -rn "residual-decision.mjs" plugin/test/`
//      only found IMPORT statements: the arm suite was never executed by any test, so an arm could
//      rot while `plugin/test/pec-*.test.mjs` stayed green (硬规则 4 推论三 — the fixture proves the
//      ability to produce a reading, not the reading).
//   2. THE JUDGMENT IS ON THE RESOLVED TARGET, and a missing target is its OWN value
//      (`target-missing`), never the shape of "the module violates the boundary".
//
// The negative controls are the point: if the module really stops importing the contract, the arm
// MUST go red (硬规则 4 推论四). A repair that only showed the green direction would have converted
// the arm into a tautology.
//
// Run: node --test plugin/test/pec-checker-specifier-resolution.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { gitLsFiles } from "../scripts/import-graph-check.ts";
import {
  CLAIM_REL,
  CONTRACT_REL,
  REPO_ROOT,
  contractImportReading,
  judgeContractImport,
} from "../../scripts/analysis/pec-006-007-residual-decision.mjs";

const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "pec-006-007-residual-decision.mjs");
const CLAIM_SOURCE = fs.readFileSync(path.join(REPO_ROOT, CLAIM_REL), "utf8");
const PRE_MOVE_SPEC = "./graph-contract.ts";
const MOVED_SPEC = "./contract/graph-contract.ts";

// ── 1. the judge is executed, not re-implemented ─────────────────────────────────────────────

test("the PEC-006/007 judge runs green: --check exits 0 and reports no failing arm", () => {
  const run = spawnSync(process.execPath, [CHECKER, "--check"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 120_000,
  });
  const stdout = run.stdout ?? "";
  const stderr = run.stderr ?? "";
  assert.equal(run.status, 0, `checker exited ${run.status}${run.error ? ` (${run.error.message})` : ""}\n${stdout}\n${stderr}`);
  assert.ok(!/^\s*\[fail\]/m.test(stdout), `a checker arm failed:\n${stdout}`);
  assert.match(stdout, /\[pass\] pec-006:no-redeclaration/, "the repaired arm did not report a pass line");
  assert.match(stdout, /^summary: .*\bfail=0\b/m);
  assert.match(stdout, /^verdict: pass/m);
});

// ── 2. positive: the real layer resolves to the contract node ────────────────────────────────

test("the real claim layer's contract import is found by resolver, and the edge is reported", () => {
  const nodes = new Set(gitLsFiles(REPO_ROOT));
  assert.ok(nodes.has(CONTRACT_REL), `fixture assumption: ${CONTRACT_REL} is a tracked module`);
  const judged = judgeContractImport({ source: CLAIM_SOURCE, nodes });
  assert.equal(judged.state, "pass", judged.detail);
  assert.match(judged.detail, new RegExp(CONTRACT_REL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "the reading does not name the resolved target");
  const reading = contractImportReading({ source: CLAIM_SOURCE, nodes });
  assert.ok(reading.contractEdges.length >= 2, `expected value + type edges, got ${JSON.stringify(reading.contractEdges)}`);
});

test("the judgment is the RESOLVED target, not the spelling: a .js-extension specifier resolves to the same node", () => {
  const nodes = new Set(gitLsFiles(REPO_ROOT));
  const jsForm = CLAIM_SOURCE.split(MOVED_SPEC).join("./contract/graph-contract.js");
  assert.notEqual(jsForm, CLAIM_SOURCE, "fixture assumption: the layer imports through the moved specifier");
  const judged = judgeContractImport({ source: jsForm, nodes });
  assert.equal(judged.state, "pass", judged.detail);
});

// ── 3. negative control: a module that stops importing the contract goes RED ─────────────────

test("negative: the pre-move literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails", () => {
  const nodes = new Set(gitLsFiles(REPO_ROOT));
  const stale = CLAIM_SOURCE.split(MOVED_SPEC).join(PRE_MOVE_SPEC);
  assert.notEqual(stale, CLAIM_SOURCE, "fixture assumption: the layer imports through the moved specifier");
  const judged = judgeContractImport({ source: stale, nodes });
  assert.equal(judged.state, "fail", "an import of the pre-move path must not satisfy the arm");
  assert.doesNotMatch(judged.detail, /target-missing/, "a real 'no such import' must not borrow the target-missing value");
});

test("negative: a source with the contract import removed entirely ⇒ the arm fails for the module, not for the checker", () => {
  const nodes = new Set(gitLsFiles(REPO_ROOT));
  const stripped = CLAIM_SOURCE.replace(/^.*graph-contract\.ts".*$/gm, "// (contract import removed by the test)");
  const judged = judgeContractImport({ source: stripped, nodes });
  assert.equal(judged.state, "fail", judged.detail);
  assert.doesNotMatch(judged.detail, /target-missing/);
});

// ── 4. the missing target is its own value, and it is not the module's fault ─────────────────

test("target-missing: a contract module the resolver cannot see is reported as target-missing, with the expected path", () => {
  const nodes = new Set(gitLsFiles(REPO_ROOT));
  const expected = path.join(REPO_ROOT, CONTRACT_REL);

  const absentOnDisk = judgeContractImport({ source: CLAIM_SOURCE, nodes, targetExists: false });
  assert.equal(absentOnDisk.state, "fail");
  assert.match(absentOnDisk.detail, /target-missing/);
  assert.ok(absentOnDisk.detail.includes(expected), `detail does not name the expected path ${expected}: ${absentOnDisk.detail}`);

  const inNoNodeSet = judgeContractImport({ source: CLAIM_SOURCE, nodes: new Set([...nodes].filter((rel) => rel !== CONTRACT_REL)) });
  assert.equal(inNoNodeSet.state, "fail");
  assert.match(inNoNodeSet.detail, /target-missing/);

  // The two failure values must be DISTINGUISHABLE (硬规则 3b): "the checker's constant is stale"
  // may never be printed in the shape of "the module violates the boundary".
  const moduleViolation = judgeContractImport({ source: CLAIM_SOURCE.split(MOVED_SPEC).join(PRE_MOVE_SPEC), nodes });
  assert.notEqual(absentOnDisk.detail, moduleViolation.detail);
  assert.doesNotMatch(moduleViolation.detail, /target-missing/);
});
