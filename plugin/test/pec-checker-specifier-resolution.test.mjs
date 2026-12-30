// @test-group product
// pec-checker-specifier-resolution.test.mjs — AC-1091 (gap-pec-checkers-pin-pre-move-import-specifiers)
//                                             and AC-1096 (gap-pec008-checker-pins-moved-projection-specifiers).
//
// TWO checkers carry the same defect class; both are pinned here, on purpose in ONE file — a parallel
// second mechanism would be free to rot like the first one did.
//   · pec-006-007-residual-decision.mjs   `pec-006:no-redeclaration`         (AC-1091)
//   · pec-008-009-projection-scale.mjs    `pec-008:no-redeclaration` +      (AC-1096)
//                                         `pec-008:serve-reader`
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
import {
  PROJECTION_CONTRACT_REL,
  PROJECTION_REL,
  PROJECTION_REQUIRED_TARGETS,
  REPORT_UI_REL,
  STATE,
  judgeProjectionImports,
  judgeReaderDirection,
  resolveNodes,
  resolvedRelativeEdges,
} from "../../scripts/analysis/pec-008-009-projection-scale.mjs";

const CHECKER = path.join(REPO_ROOT, "scripts", "analysis", "pec-006-007-residual-decision.mjs");
const CLAIM_SOURCE = fs.readFileSync(path.join(REPO_ROOT, CLAIM_REL), "utf8");
const PRE_MOVE_SPEC = "./graph-contract.ts";
const MOVED_SPEC = "./contract/graph-contract.ts";

// AC-1096: the SECOND checker over the same defect (commit 4fafa8377 moved the semantic package into
// `semantic/graph/` and updated every real import; `pec-008:no-redeclaration` and
// `pec-008:serve-reader` kept asserting the pre-move spellings, so AC-1092's criterion stayed red on
// a tree where both layers were in fact correct). Same instrument, same file — the repair does not
// get its own parallel mechanism.
const CHECKER_008_009 = path.join(REPO_ROOT, "scripts", "analysis", "pec-008-009-projection-scale.mjs");
const PROJECTION_SOURCE = fs.readFileSync(path.join(REPO_ROOT, PROJECTION_REL), "utf8");
const UI_SOURCE = fs.readFileSync(path.join(REPO_ROOT, REPORT_UI_REL), "utf8");
const PRE_MOVE_PROJECTION_CONTRACT = "./graph-contract.ts";
const PRE_MOVE_PROJECTION_SPEC = "../semantic/graph-projection.ts";
const NODES = new Set(gitLsFiles(REPO_ROOT));
const MASKED_CONTRACT_SPEC = "./contract/graph-contract.ts";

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

// ── 5. THE SAME DEFECT, THE SECOND CHECKER (AC-1096) ─────────────────────────────────────────
//
// `pec-008:no-redeclaration` and `pec-008:serve-reader` in `pec-008-009-projection-scale.mjs` pinned
// two MORE pre-move spellings of the same `4fafa8377` refactor (`./graph-contract.ts` inside the
// projection's required-import list, and `from "../semantic/graph-projection.ts"` for the report-ui
// reader). Both layers were correct; both arms were red — so AC-1092's criterion was refuted by its
// own meter, and AC-1096 (an achieved-AC-vs-its-own-criterion invariant) could never go green.
//
// These tests drive the ARMS' OWN predicates (`judgeProjectionImports` / `judgeReaderDirection`),
// not a copy of their logic: a re-implementation here would leave the arm free to rot again.

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("the PEC-008/009 judge runs green: --check exits 0, no [fail], and both repaired arms pass on a RESOLVED target", () => {
  const run = spawnSync(process.execPath, [CHECKER_008_009, "--check"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 300_000,
  });
  const stdout = run.stdout ?? "";
  const stderr = run.stderr ?? "";
  assert.equal(run.status, 0, `checker exited ${run.status}${run.error ? ` (${run.error.message})` : ""}\n${stdout}\n${stderr}`);
  assert.ok(!/^\s*\[fail\]/m.test(stdout), `a checker arm failed:\n${stdout}`);
  // The pass line names the RESOLVED repo-relative target — a `line.includes("<specifier>")` arm
  // could not print it, so this also pins "judged on the target, not on the spelling".
  assert.match(stdout, new RegExp(`\\[pass\\] pec-008:no-redeclaration — .*${escapeRe(PROJECTION_CONTRACT_REL)}`), "arm A did not report the resolved contract target");
  assert.match(stdout, new RegExp(`\\[pass\\] pec-008:serve-reader — .*${escapeRe(REPORT_UI_REL)} → ${escapeRe(PROJECTION_REL)}`), "arm B did not report the resolved reader edge");
  assert.match(stdout, /^summary: .*\bfail=0\b/m);
  assert.match(stdout, /^verdict: pass/m);
});

test("the projection's six required modules are each reached by the RESOLVER", () => {
  assert.ok(NODES.has(PROJECTION_CONTRACT_REL), `fixture assumption: ${PROJECTION_CONTRACT_REL} is a tracked module`);
  const judged = judgeProjectionImports({ source: PROJECTION_SOURCE, nodes: NODES });
  assert.deepEqual(judged.problems, []);
  assert.deepEqual(judged.targetMissing, []);
  assert.equal(judged.imported.length, PROJECTION_REQUIRED_TARGETS.length);
  for (const targetRel of PROJECTION_REQUIRED_TARGETS) {
    assert.ok(judged.imported.some((reading) => reading.startsWith(`${targetRel} via `)), `no reading names the resolved target ${targetRel}: ${judged.imported.join(" | ")}`);
  }
});

test("the judgment is the RESOLVED target: a .js-extension contract specifier resolves to the same node", () => {
  const jsForm = PROJECTION_SOURCE.split(MASKED_CONTRACT_SPEC).join("./contract/graph-contract.js");
  assert.notEqual(jsForm, PROJECTION_SOURCE, "fixture assumption: the projection imports the moved specifier");
  assert.deepEqual(judgeProjectionImports({ source: jsForm, nodes: NODES }).problems, []);
  assert.ok(
    resolvedRelativeEdges({ source: jsForm, fromRel: PROJECTION_REL, nodes: NODES }).some((edge) => edge.target === PROJECTION_CONTRACT_REL),
    "the .js spelling did not resolve to the contract node",
  );
});

// ── 6. negative controls: each arm must still go RED for a REAL violation (硬规则 4 推论四) ───

test("negative arm A: the pre-move contract literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails, and NOT as target-missing", () => {
  const stale = PROJECTION_SOURCE.split(MASKED_CONTRACT_SPEC).join(PRE_MOVE_PROJECTION_CONTRACT);
  assert.notEqual(stale, PROJECTION_SOURCE, "fixture assumption: the projection imports the moved specifier");
  const judged = judgeProjectionImports({ source: stale, nodes: NODES });
  assert.equal(judged.problems.length, 1, JSON.stringify(judged.problems));
  assert.match(judged.problems[0], /no import edge that RESOLVES to/);
  assert.doesNotMatch(judged.problems[0], /target-missing/, "a real 'no such import' must not borrow the target-missing value");
  assert.deepEqual(judged.targetMissing, []);
});

test("negative arm A: the contract import removed entirely ⇒ the arm fails for the module, not for the checker", () => {
  const stripped = PROJECTION_SOURCE.replace(/^import \* as G .*$/m, "// (contract import removed by the test)");
  assert.notEqual(stripped, PROJECTION_SOURCE, "fixture assumption: the projection has a single-line contract import");
  const judged = judgeProjectionImports({ source: stripped, nodes: NODES });
  assert.equal(judged.problems.length, 1, JSON.stringify(judged.problems));
  assert.doesNotMatch(judged.problems[0], /target-missing/);
});

test("negative arm B: report-ui with its projection import removed ⇒ the reader arm fails", () => {
  const stripped = UI_SOURCE.replace(/^import \* as GraphProjection .*$/m, "// (projection import removed by the test)");
  assert.notEqual(stripped, UI_SOURCE, "fixture assumption: report-ui has a single-line projection import");
  const judged = judgeReaderDirection({ source: stripped, nodes: NODES });
  assert.equal(judged.state, "fail", judged.detail);
  assert.equal(judged.value, "no-import");
  assert.doesNotMatch(judged.detail, /target-missing/);
});

test("negative arm B: the PRE-MOVE projection spelling (the exact stale red) no longer resolves ⇒ the arm fails", () => {
  const stale = UI_SOURCE.split("../semantic/graph/graph-projection.ts").join(PRE_MOVE_PROJECTION_SPEC);
  assert.notEqual(stale, UI_SOURCE, "fixture assumption: report-ui imports the moved specifier");
  const judged = judgeReaderDirection({ source: stale, nodes: NODES });
  assert.equal(judged.state, "fail", judged.detail);
  assert.equal(judged.value, "no-import");
  assert.doesNotMatch(judged.detail, /target-missing/);
});

// ── 7. target-missing is its own value on BOTH arms ─────────────────────────────────────────

test("target-missing: one stale constant is reported as target-missing (with the expected path) on arm A and arm B alike", () => {
  const expectedContract = path.join(REPO_ROOT, PROJECTION_CONTRACT_REL);
  // Exactly one constant out of six went stale — the shape of the 4fafa8377 accident.
  const oneStale = (targetRel) => targetRel !== PROJECTION_CONTRACT_REL;
  const armA = judgeProjectionImports({ source: PROJECTION_SOURCE, nodes: NODES, targetExists: oneStale });
  assert.equal(armA.problems.length, 1, JSON.stringify(armA.problems));
  assert.match(armA.problems[0], /target-missing/);
  assert.ok(armA.problems[0].includes(expectedContract), `arm A's detail does not name the expected path: ${armA.problems[0]}`);
  assert.deepEqual(armA.targetMissing, [PROJECTION_CONTRACT_REL]);

  // The production path to the same value: the resolver cannot see the node (untracked / moved
  // without updating the constant) — no injection needed.
  const withoutNode = judgeProjectionImports({ source: PROJECTION_SOURCE, nodes: new Set([...NODES].filter((rel) => rel !== PROJECTION_CONTRACT_REL)) });
  assert.equal(withoutNode.problems.length, 1, JSON.stringify(withoutNode.problems));
  assert.match(withoutNode.problems[0], /target-missing/);
  assert.deepEqual(withoutNode.targetMissing, [PROJECTION_CONTRACT_REL]);

  const armB = judgeReaderDirection({ source: UI_SOURCE, nodes: NODES, targetExists: false });
  assert.equal(armB.value, "target-missing");
  assert.ok(armB.detail.includes(path.join(REPO_ROOT, PROJECTION_REL)), `arm B's detail does not name the expected path: ${armB.detail}`);

  // DISTINGUISHABLE from the module-violation value (硬规则 3b): the checker's own staleness may never
  // print in the shape of a code defect.
  const violation = judgeProjectionImports({ source: PROJECTION_SOURCE.split(MASKED_CONTRACT_SPEC).join(PRE_MOVE_PROJECTION_CONTRACT), nodes: NODES });
  assert.notEqual(armA.problems[0], violation.problems[0]);
  assert.equal(violation.targetMissing.length, 0);
});

// ── 8. INSTRUMENT FAILURE IS BLOCKING (gap-pec008-resolver-failure-reads-as-pass) ────────────
//
// `resolveNodes()` returned a NON-blocking `not-evaluated` when `git ls-files` threw, and the exit
// code is driven only by blocking readings — so a checker that could not enumerate its input
// printed `verdict: pass (exit 0)`, indistinguishable from "all 25 arms looked and were clean"
// (硬规则 3b). The two arms that resolve imports honestly said `… this arm did not look` while the
// summary said pass; AC-1092's criterion is this script ALONE, so nothing else caught it.
//
// The repair keeps the STATE (`not-evaluated`, never `fail`: `1374fe9e5` fixed the opposite
// direction, where an enumeration failure was printed as "the module stopped importing") and makes
// it BLOCKING, so the VERDICT changes instead of the value.

test("--check on an injection surface where git cannot be spawned exits 3 (blocking), and is not read as a module violation", () => {
  // The injection is the production failure mode itself, not a fixture: `gitLsFiles` shells out to
  // `git`, so an environment without it on PATH makes enumeration throw exactly as a moved/packed
  // checkout, a non-git root, or a host without git would.
  const run = spawnSync(process.execPath, [CHECKER_008_009, "--check"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 300_000,
    env: { ...process.env, PATH: "/nonexistent" },
  });
  const stdout = run.stdout ?? "";
  const stderr = run.stderr ?? "";
  // RED BEFORE THE REPAIR: status 0, `not-evaluated=2 (blocking=0)`, `verdict: pass`.
  assert.equal(run.status, 3, `checker exited ${run.status} with git unavailable — an instrument failure must not report pass\n${stdout}\n${stderr}`);
  assert.match(stdout, /^summary: .*\bnot-evaluated=[1-9]\d* \(blocking=[1-9]\d*\)/m, "the arms that could not look were not reported as BLOCKING");
  assert.match(stdout, /^verdict: not-evaluated/m);
  assert.ok(!/^\s*\[fail\]/m.test(stdout), `an enumeration failure must not be reported as a module violation:\n${stdout}`);
  assert.match(stdout, /\[not-evaluated\] pec-008:no-redeclaration — cannot enumerate repo modules/, "the unlooked arm no longer says why it did not look");
});

test("resolveNodes(): a throwing enumerator yields a BLOCKING not-evaluated and never a (silently empty) node set", () => {
  const failed = resolveNodes({ lsFiles: () => { throw new Error("git ls-files unavailable (injected by the test)"); } });
  assert.equal(failed.nodes, undefined, "a failed enumeration must not hand back a node set — an empty set resolves every specifier to null");
  assert.ok(failed.unevaluated, "resolveNodes() did not report the failure at all");
  assert.equal(failed.unevaluated.state, STATE.NOT_EVALUATED, "an enumeration failure must not borrow the module-violation state");
  assert.equal(failed.unevaluated.blocking, true, "an instrument failure that does not block reads exactly like 'looked and was clean'");
  assert.match(failed.unevaluated.detail, /cannot enumerate repo modules .*git ls-files unavailable/, "the reading must name the instrument failure it came from");
});

test("resolveNodes(): the production path (no seam) still enumerates the real checkout", () => {
  const ok = resolveNodes();
  assert.ok(ok.nodes instanceof Set, "the default enumerator did not produce a node set");
  assert.ok(ok.nodes.has(PROJECTION_REL), `production node set misses ${PROJECTION_REL} — the seam default is not gitLsFiles`);
  assert.equal(ok.unevaluated, undefined);
});
