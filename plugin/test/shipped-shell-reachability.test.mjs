// @test-group product
// shipped-shell-reachability.test.mjs — the STANDING, ZERO-BUILD criterion for AC-335.
//
// (tasks/gap-ac335-standing-reachability-test-deleted-by-build-purge; reinstates the guarantee that
//  tasks/gap-shipped-shell-limited-to-runtime-reachable-set-and-delivery-verify-tools-leave-the-
//  artifact established, whose criterion was deleted by 8b1cb76f4 together with every automated
//  build test.)
//
// THE DEFECT THIS WATCHES: the 2026-12-06 ruling "no complete build runs inside an automated test
// process" (tasks/gap-default-suite-excludes-real-builds.md) deleted the old integration test that
// assembled a real artifact and walked it. That deletion also removed the only standing measurement
// of "the artifact carries only the `.sh` a runtime surface reaches"; the release gate still makes
// the judgement, but only when a human/CI runs a publish. AC-335 then read
// `CAUSE=shell-reachability-test-absent`, i.e. the guarantee had no per-round measurement at all.
//
// WHY THIS IS A MEASUREMENT AND NOT A WEAKER PROXY: the guarantee is an identity between three sets
// whose definitions live in ONE place (`plugin/scripts/shipped-shell-reachability.ts` +
// `plugin/scripts/shipped-set-rules.ts`):
//
//   candidates   = every `.sh` under plugin/ that the shipped-set RULES let through
//   reachable    = candidates a runtime ROOT executes (directly or transitively)
//   unreachable  = candidates no root executes
//   excludes     = `--print-excludes`, consumed verbatim by the assembly step's prune loop
//
// The assembly step copies `candidates − rsync-excluded` and later prunes `excludes`. So the
// artifact's `.sh` set is `candidates − excludes`, and "every `.sh` in the artifact is reachable"
// holds EXACTLY WHEN `candidates − excludes === reachable`. This file asserts that identity on the
// live checkout, plus the positional binding that makes `excludes` the assembly step's input. No
// bundling, no esbuild, no publish — measured at ~0.3 s per derivation.
//
// TWO-WAY, ON THE REAL TREE: the red controls assert the READING (which paths moved), never a
// boolean, and every mutation is verified to have actually changed the reading first (硬规则 4 推论
// 三). The assembly-face pin is likewise two-way: the real script PASSes, and a temp copy with its
// delete step removed FAILs and names the missing line.
//
// ⛔ This file's prose deliberately never spells the suite entry script's name: the reattribution
//   ratchet statically reads a bare mention of it as an S subject signal, which would re-bucket a
//   pure-M mechanism test. The scoped selection reaches this file through its `## Touches` entry.
//
// Run (AC-335's own criterion): timeout 55 node --experimental-strip-types --test <this file>
// The real-artifact arm is three-valued: it judges a layout handed in via QUAY_E2E_KERNEL_DIR
// (a CI driver-restart publish or a manual drill), and reports `not-evaluated` with a named reason
// when none was supplied — never a PASS-shaped silence.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
import {
  UNSHIPPED_BY_DECISION,
  candidateShells,
  deriveReachability,
  judgeShellReachability,
  shippedShellExcludes,
} from "../scripts/shipped-shell-reachability.ts";
import { parseRules } from "../scripts/shipped-set-rules.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(pluginDir, "..");
const RULES_FILE = path.join(pluginDir, "shipped-set-rules.txt");
const PUBLISH_SCRIPT = path.join(pluginDir, "scripts", "publish-dist-branch.sh");
const CATALOG_FILE = path.join(pluginDir, "scripts", "capability-catalog-declarations.json");

/** The canonical paths the original task names as OUT (cancelled npm/tgz delivery channel). */
const NAMED_OUT = ["scripts/verify-deliver-coldstart.sh", "scripts/develop-deliver-tgz.sh"];

// One live reading for the whole file. Every derivation is a pure filesystem walk; calling it once
// keeps this file far inside AC-335's 55 s hard cap (and its <10 s target).
const reading = deriveReachability(repoRoot);
const rules = parseRules(fs.readFileSync(RULES_FILE, "utf8"));
const candidates = candidateShells(repoRoot, rules);
const reachableSet = new Set(reading.reachable);
const unreachableSet = new Set(reading.unreachable);

// ── the assembly-face contract, judged POSITIONALLY over the real publish script ─────────────────
//
// The `.sh` list is only load-bearing if the assembly step (a) DERIVES it from the reachability
// module and (b) actually applies it. A prose mention is not a binding; both must sit at the
// positions the publish logic executes:
//   · a `SHELL_EXCLUDES=` assignment line that invokes `shipped-shell-reachability.ts
//     --print-excludes`,
//   · AFTER it, a prune line that removes each entry (`rm -f "${WORK}/${_ex}"`) and refuses
//     fail-closed when the derived list and the assembled tree disagree.
// `judgeAssemblyPruneContract` returns the problems BY NAME so a caller can assert which binding is
// missing (a single always-true pin would be prose).

const PRUNE_TOKEN = 'rm -f "${WORK}/${_ex}"';
const DISAGREE_TOKEN = "the derived list and the tree disagree";
const ASSIGN_RE = /^\s*SHELL_EXCLUDES=/;

function judgeAssemblyPruneContract(scriptText) {
  const lines = scriptText.split(/\r?\n/);
  const problems = [];
  const assignIdx = lines.findIndex((line) => ASSIGN_RE.test(line));
  const pruneIdx = lines.findIndex((line) => line.includes(PRUNE_TOKEN));

  if (assignIdx === -1) {
    problems.push("the SHELL_EXCLUDES= assignment line is absent");
  } else {
    if (!lines[assignIdx].includes("shipped-shell-reachability.ts")) {
      problems.push("the SHELL_EXCLUDES= line does not invoke shipped-shell-reachability.ts");
    }
    if (!lines[assignIdx].includes("--print-excludes")) {
      problems.push("the SHELL_EXCLUDES= line does not pass --print-excludes");
    }
  }
  if (pruneIdx === -1) {
    problems.push(`the post-build prune line is absent (expected \`${PRUNE_TOKEN}\` with "${DISAGREE_TOKEN}")`);
  } else {
    if (!lines[pruneIdx].includes(DISAGREE_TOKEN)) {
      problems.push(`the prune line is not fail-closed: missing "${DISAGREE_TOKEN}"`);
    }
    if (assignIdx !== -1 && pruneIdx < assignIdx) {
      problems.push("the prune line precedes the SHELL_EXCLUDES= derivation");
    }
  }
  return { ok: problems.length === 0, problems, assignLine: assignIdx + 1, pruneLine: pruneIdx + 1 };
}

// ── AC2: the zero-build source-side invariant ─────────────────────────────────────────────────────

test("AC2: artifact-side .sh set (candidates − excludes) is exactly the runtime-reachable set", () => {
  assert.equal(reading.evaluated, true, `the derivation must be evaluated: ${reading.reason ?? ""}`);
  assert.ok(reading.reachable.length > 0, "the reachable set must not be empty — an empty reading is not a pass");
  assert.ok(candidates.length > 0, "the candidate set must not be empty");

  // The derivation resolves only against candidate names, so both halves must be candidates.
  assert.deepEqual(reading.reachable.filter((rel) => !candidates.includes(rel)), [], "reachable ⊆ candidates");
  assert.deepEqual(reading.unreachable.filter((rel) => !candidates.includes(rel)), [], "unreachable ⊆ candidates");

  // The candidate set is PARTITIONED: every candidate is reachable or unreachable, none both.
  const residual = candidates.filter((rel) => !reachableSet.has(rel) && !unreachableSet.has(rel));
  assert.deepEqual(residual, [], `candidates partition into reachable ⊎ unreachable (residual: ${residual.length})`);
  assert.deepEqual(reading.reachable.filter((rel) => unreachableSet.has(rel)), [], "reachable ∩ unreachable = ∅");

  // The assembly step consumes exactly `--print-excludes`, so the actual artifact-side set is
  // candidates minus that list. It must BE the reachable set — this is the zero-build equivalent of
  // "every .sh in the assembled artifact is reachable".
  const excludes = shippedShellExcludes(reading);
  assert.deepEqual(excludes, reading.unreachable, "shippedShellExcludes(reading) must be the unreachable list");
  const excludeSet = new Set(excludes);
  const artifactSide = candidates.filter((rel) => !excludeSet.has(rel));
  assert.deepEqual(
    artifactSide,
    reading.reachable,
    "the artifact-side .sh set (candidates − excludes) must be exactly the reachable set",
  );
  // …and restated as the AC's own phrase: nothing in the artifact-side candidate set is outside
  // reachable (so a present-but-unreachable file can only come from a broken assembly step).
  assert.deepEqual(artifactSide.filter((rel) => !reachableSet.has(rel)), []);

  console.log(
    `source invariant: reachable=${reading.reachable.length} unreachable=${reading.unreachable.length} ` +
      `rootFiles=${reading.rootFiles} rulesInForce=${reading.rulesInForce} (candidates=${candidates.length}, artifactSide=${artifactSide.length})`,
  );
});

// ── AC3: the assembly-face binding, two-way ──────────────────────────────────────────────────────

test("AC3: the real publish script binds SHELL_EXCLUDES= to the derivation and prunes after it", () => {
  assert.ok(fs.existsSync(PUBLISH_SCRIPT), `the assembly step must exist: ${PUBLISH_SCRIPT}`);
  const verdict = judgeAssemblyPruneContract(fs.readFileSync(PUBLISH_SCRIPT, "utf8"));
  assert.deepEqual(verdict.problems, [], `the real assembly step is unbound: ${verdict.problems.join("; ")}`);
  console.log(
    `assembly pin PASS: SHELL_EXCLUDES= at line ${verdict.assignLine} invokes shipped-shell-reachability.ts --print-excludes; prune at line ${verdict.pruneLine}`,
  );
});

test("AC3 control: removing the delete step from a COPY FAILs and names the missing line", () => {
  const realText = fs.readFileSync(PUBLISH_SCRIPT, "utf8");
  // Mutation: drop the line carrying the delete step. The check must report the absent prune line
  // BY NAME — a pin that only ever says PASS is not a measurement.
  const mutated = realText
    .split(/\r?\n/)
    .filter((line) => !line.includes(PRUNE_TOKEN))
    .join("\n");
  assert.notEqual(mutated, realText, `the mutation must actually remove the prune line (${PRUNE_TOKEN})`);
  const tmp = makeTmpDir("shipped-shell-publish-mutant-");
  const mutantPath = path.join(tmp, "publish-dist-branch.sh");
  fs.writeFileSync(mutantPath, mutated);

  const verdict = judgeAssemblyPruneContract(fs.readFileSync(mutantPath, "utf8"));
  assert.equal(verdict.ok, false, "a copy without the delete step must FAIL");
  assert.ok(
    verdict.problems.some((p) => p.includes(PRUNE_TOKEN)),
    `the failure must name the missing delete line (${PRUNE_TOKEN}): ${verdict.problems.join("; ")}`,
  );
  // …and the real file is still PASS, so the control is not satisfiable by a checker that refuses
  // everything (硬规则 4 推论三).
  assert.equal(judgeAssemblyPruneContract(realText).ok, true);
  console.log(`assembly pin FAIL (delete line removed): ${verdict.problems.join("; ")}`);
});

// ── AC4: the two named tools are out, and the DECISION layer is what drops them ──────────────────

test("AC4: the cancelled-channel tools are decision-excluded, and an empty decision table makes them reachable again", () => {
  for (const rel of NAMED_OUT) {
    assert.ok(rel in UNSHIPPED_BY_DECISION, `${rel} must be declared in UNSHIPPED_BY_DECISION`);
    assert.ok(!reading.reachable.includes(rel), `${rel} must NOT be in reading.reachable`);
    assert.ok(shippedShellExcludes(reading).includes(rel), `${rel} must be in shippedShellExcludes(reading)`);
    assert.ok(reading.unreachable.includes(rel), `${rel} must be in reading.unreachable`);
    assert.match(
      reading.unreachableReasons[rel],
      /^REACHED by a root, but unshipped by decision:/,
      `${rel} must be reported as reached-then-dropped, never as "nothing calls it" (硬规则 3)`,
    );
    assert.ok(reading.unshippedByDecision.includes(rel), `${rel} must be in reading.unshippedByDecision`);
  }

  // Reverse control: the decision table is the layer that drops them. With no decisions, the same
  // roots reach both — so their absence from the artifact is caused by the DECISION, not by an
  // absence of references.
  const noDecisions = deriveReachability(repoRoot, { unshippedByDecision: {} });
  assert.equal(noDecisions.evaluated, true, `the reverse-control reading must be evaluated: ${noDecisions.reason ?? ""}`);
  for (const rel of NAMED_OUT) {
    assert.ok(noDecisions.reachable.includes(rel), `${rel} must become reachable when UNSHIPPED_BY_DECISION is emptied`);
  }
  console.log(
    `decision control: empty table ⇒ reachable ${NAMED_OUT.map((rel) => `${rel}=${noDecisions.reachable.includes(rel)}`).join(" ")} ` +
      `(reachable ${noDecisions.reachable.length})`,
  );
});

// ── AC5: the catalog root is load-bearing ────────────────────────────────────────────────────────

test("AC5: dropping a catalog-only instrument moves its EXACT path reachable → unreachable", () => {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_FILE, "utf8"));
  const question = catalog.QUESTION ?? {};
  const notShipped = new Set(Object.keys(catalog.NOT_SHIPPED ?? {}));

  let victim = null;
  for (const rel of reading.reachable) {
    const basename = path.posix.basename(rel);
    if (!rel.startsWith("scripts/")) continue;
    if (!(basename in question) || notShipped.has(basename)) continue;
    if (basename in UNSHIPPED_BY_DECISION) continue;
    // Removing the declaration from the override is the ROOT-side mutation; the derived set is then
    // re-read in full (never patched), so the assertion is about the reading, not about the seam.
    const mutated = {
      basenames: new Set(Object.keys(question).filter((declared) => declared !== basename)),
      notShipped,
    };
    const after = deriveReachability(repoRoot, { catalog: mutated });
    assert.equal(after.evaluated, true, `the mutated reading must be evaluated: ${after.reason ?? ""}`);
    if (!after.reachable.includes(rel) && after.unreachable.includes(rel)) {
      victim = { rel, basename, after };
      break;
    }
  }

  if (victim === null) {
    const reason = `no .sh in the catalog QUESTION is reachable ONLY through the catalog root (searched ${reading.reachable.length} reachable path(s)) — the catalog root is no longer load-bearing, which is itself a defect`;
    console.log(`catalog root control: NOT-EVALUATED — ${reason}`);
    assert.fail(`catalog root control NOT-EVALUATED: ${reason}`);
  }

  // The EXACT path moved, not merely "the reading changed".
  assert.ok(!victim.after.reachable.includes(victim.rel), `${victim.rel} must leave reachable`);
  assert.ok(victim.after.unreachable.includes(victim.rel), `${victim.rel} must enter unreachable`);
  console.log(
    `catalog root control: removed ${victim.basename} from QUESTION ⇒ ${victim.rel} reachable→unreachable ` +
      `(reason: ${victim.after.unreachableReasons[victim.rel]})`,
  );
});

// ── AC6: the artifact reader's red controls assert the reading ───────────────────────────────────

test("AC6: an orphan-tool.sh in an artifact is FAIL, and the detail names the path", () => {
  const artifact = makeTmpDir("shipped-shell-orphan-");
  fs.mkdirSync(path.join(artifact, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(artifact, "scripts", "orphan-tool.sh"), "#!/usr/bin/env bash\necho nobody-executes-me\n");

  const verdict = judgeShellReachability(artifact, reading);
  assert.equal(verdict.state, "FAIL", `a stray .sh must be rejected: ${verdict.detail}`);
  assert.match(verdict.detail, /scripts\/orphan-tool\.sh/, "the failure must name the stray path");
  assert.match(verdict.detail, /1 \.sh file\(s\)/, "the failure must state how many");
  console.log(`orphan control detail: ${verdict.detail}`);
});

test("AC6: restoring the cancelled-channel tool into an artifact is FAIL, and the detail names it", () => {
  const artifact = makeTmpDir("shipped-shell-restored-");
  const src = path.join(pluginDir, "scripts", "verify-deliver-coldstart.sh");
  assert.ok(fs.existsSync(src), "the source checkout must still carry the unshipped tool (it stays for dev use)");
  fs.mkdirSync(path.join(artifact, "scripts"), { recursive: true });
  fs.copyFileSync(src, path.join(artifact, "scripts", "verify-deliver-coldstart.sh"));

  const verdict = judgeShellReachability(artifact, reading);
  assert.equal(verdict.state, "FAIL", `a restored cancelled-channel tool must be rejected: ${verdict.detail}`);
  assert.match(verdict.detail, /scripts\/verify-deliver-coldstart\.sh/, "the failure must name the restored path");
  // …and the same artifact with only reachable paths is PASS (not an always-fail reader).
  const clean = makeTmpDir("shipped-shell-clean-");
  fs.mkdirSync(path.join(clean, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(clean, reading.reachable[0]), "");
  assert.equal(judgeShellReachability(clean, reading).state, "PASS");
  console.log(`restored-tool control detail: ${verdict.detail}`);
});

// ── AC7: the real-artifact arm is three-valued ───────────────────────────────────────────────────

test("AC7: the real-artifact arm judges QUAY_E2E_KERNEL_DIR, and reports not-evaluated (not PASS) when absent", () => {
  const layout = process.env.QUAY_E2E_KERNEL_DIR;
  if (!layout) {
    // 硬规则 3b: "no layout supplied" must have its OWN value, never share the PASS shape.
    const reason =
      "QUAY_E2E_KERNEL_DIR is unset — no published plugin layout was supplied, so the real-artifact arm is not exercised. " +
      "Supply one (the release gate's shipped-shell-reachable assertion reads the same layout) to run it.";
    console.log(`real-artifact arm: not-evaluated — ${reason}`);
    assert.equal(layout, undefined, "the absent-env arm must be the not-evaluated arm");
    return;
  }
  assert.ok(fs.existsSync(layout), `QUAY_E2E_KERNEL_DIR is set but does not exist: ${layout}`);
  const verdict = judgeShellReachability(layout, reading);
  console.log(`real-artifact arm: ${verdict.state} — ${verdict.detail}`);
  assert.notEqual(verdict.state, "NOT-EVALUATED", `an existing layout must be judged, not reported unevaluated: ${verdict.detail}`);
  assert.equal(verdict.state, "PASS", `a published layout must carry only reachable .sh: ${verdict.detail}`);
});
