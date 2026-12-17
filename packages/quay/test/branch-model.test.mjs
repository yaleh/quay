// @test-group product
// branch-model.ts — the landing baseline is ESTABLISHED by `quay init`, never assumed
// (gap-fan-in-merge-target-hardcoded-develop-blocks-third-party-landing).
//
// FALSIFIABILITY (AC3): every test below fails when the fix is reverted. Reverting means (a)
// `packages/quay/src/branch-model.ts` is gone -> these tests cannot even import; or (b) `runInit`
// no longer calls `ensureBranchModel` -> the `[BLOCKED]`/`[CREATED]` assertions fail. The two
// SHAPES the task names are both covered:
//   ① quay's own shape (the default branch is an ancestor of `develop`) -> behavior unchanged;
//   ② a third-party shape (mainline `main`, a foreign forked `develop`) -> decided, not reused.
//
// Run: node --test packages/quay/test/branch-model.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LANDING_BASELINE_ROLE,
  checkDocBranchInvariant,
  classifyBranch,
  detectDefaultBranch,
  ensureBranchModel,
  ensureDocBranch,
  formatBaselineCheckoutReport,
  formatDocBranchInvariantReport,
  formatDocBranchReport,
  landingBaselineEstablishedNow,
  moveCheckoutOntoLandingBaseline,
  resolveCheckedOutBranch,
  resolveDocBranchRole,
  verifyBranchModel,
} from "../src/core/branch-model.ts";
import { runInit } from "../src/init.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const QUAY_CLI = path.join(__dirname, "..", "bin", "quay.ts");

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

// Every mkdtemp is carried so a single teardown removes the whole tree (R6 mkdtemp-no-cleanup:
// a per-run tmpdir leak is a violation the ratchet must not have to absorb).
const TMP_DIRS = [];
after(() => {
  for (const d of TMP_DIRS) fs.rmSync(d, { recursive: true, force: true });
});

function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
}
function commit(cwd, msg) {
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-q", "-m", msg]);
}
function newRepo(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `quay-bm-${tag}-`));
  TMP_DIRS.push(dir);
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", "bm-test"]);
  git(dir, ["config", "user.email", "bm@example.com"]);
  return dir;
}

/**
 * Shape ①: quay's own topology — the default branch IS an ancestor of `develop`
 * (measured on the real repo: master is 17197 commits behind develop and develop==author).
 */
function quayShapedRepo() {
  const dir = newRepo("quay-shape");
  fs.writeFileSync(path.join(dir, "a.txt"), "1\n");
  commit(dir, "base");
  git(dir, ["branch", "develop"]); // develop continues the default branch
  git(dir, ["checkout", "-q", "develop"]);
  fs.writeFileSync(path.join(dir, "b.txt"), "2\n");
  commit(dir, "verified work on develop");
  git(dir, ["branch", "author"]);
  git(dir, ["checkout", "-q", "main"]);
  // AC-331: same as thirdPartyShapedRepo — a real project carries a detectable test command.
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "test.sh"), "#!/bin/bash\necho test\n");
  return dir;
}

/**
 * Shape ②: the third-party topology that broke AC-239 — a `develop` forked 50 commits back and
 * never merged forward, while `main` is the real mainline.
 */
function thirdPartyShapedRepo() {
  const dir = newRepo("thirdparty-shape");
  for (let i = 1; i <= 60; i++) {
    fs.writeFileSync(path.join(dir, `m${i}.txt`), `${i}\n`);
    commit(dir, `mainline commit ${i}`);
  }
  git(dir, ["checkout", "-q", "-b", "develop", "main~50"]);
  fs.writeFileSync(path.join(dir, "legacy.txt"), "ancient\n");
  commit(dir, "ancient develop work (2025)");
  git(dir, ["checkout", "-q", "main"]);
  // AC-331: `quay init`'s fresh/upgrade pipeline now RESOLVES the target's test command and FAILS
  // CLOSED when it cannot (the shipped shell entry's behaviour, ported). A fixture standing in for a
  // real third-party project must therefore carry one — the ladder's first rung is enough.
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "test.sh"), "#!/bin/bash\necho test\n");
  return dir;
}

// ── detectDefaultBranch ──────────────────────────────────────────────────────────────────────────

test("detectDefaultBranch: the conventional main/master pair resolves without a remote", () => {
  const dir = newRepo("detect-main");
  fs.writeFileSync(path.join(dir, "f"), "x\n");
  commit(dir, "base");
  assert.equal(detectDefaultBranch(dir), "main");
});

test("detectDefaultBranch: a clone's origin/HEAD declares the default branch authoritatively", () => {
  const origin = newRepo("detect-origin");
  fs.writeFileSync(path.join(origin, "f"), "x\n");
  commit(origin, "base");
  git(origin, ["branch", "-M", "master"]);
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), "quay-bm-clone-"));
  TMP_DIRS.push(clone);
  execFileSync("git", ["clone", "-q", origin, clone], { encoding: "utf8" });
  assert.equal(detectDefaultBranch(clone), "master");
});

test("detectDefaultBranch: allowCurrentBranch=false refuses the checked-out branch as a proxy", () => {
  // A task worktree's HEAD is `task/<id>` — never a default-branch proxy. Using it would invert
  // the compatibility predicate and misreport every healthy fan-in as a foreign fork.
  const dir = newRepo("detect-noworktree");
  git(dir, ["branch", "-M", "trunk"]); // no conventional main/master pair to fall back on
  fs.writeFileSync(path.join(dir, "f"), "x\n");
  commit(dir, "base");
  git(dir, ["checkout", "-q", "-b", "task/T-1"]);
  assert.equal(detectDefaultBranch(dir), "task/T-1", "last resort on a plain checkout");
  assert.equal(detectDefaultBranch(dir, { allowCurrentBranch: false }), null, "never inside a worktree");
});

// ── classifyBranch: three (four) states, never two ───────────────────────────────────────────────

test("classifyBranch: absent / compatible / divergent / unreadable are distinct values", () => {
  const quayShaped = quayShapedRepo();
  assert.equal(classifyBranch(quayShaped, "nope", "main").state, "absent");
  assert.equal(classifyBranch(quayShaped, LANDING_BASELINE_ROLE, "main").state, "compatible");
  // a foreign line: the very topology that made AC-239's task structurally un-landable
  const thirdParty = thirdPartyShapedRepo();
  assert.equal(classifyBranch(thirdParty, LANDING_BASELINE_ROLE, "main").state, "divergent");
  // unreadable is its OWN state — a judge that cannot read its input must not return the value it
  // returns on approval (hard rule 3b). `develop` exists but the default branch is unresolvable.
  const unreadable = classifyBranch(quayShaped, LANDING_BASELINE_ROLE, null);
  assert.equal(unreadable.state, "unreadable");
  assert.equal(unreadable.reason, "default-branch-unresolvable");
});

test("classifyBranch: a non-git directory is unreadable, NOT compatible", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-bm-nogit-"));
  TMP_DIRS.push(dir);
  const c = classifyBranch(dir, LANDING_BASELINE_ROLE, null);
  assert.equal(c.state, "unreadable");
  assert.equal(c.reason, "not-a-git-worktree");
});

test("classifyBranch: an unborn repo reports no-commits, not a missing branch", () => {
  const dir = newRepo("unborn");
  const c = classifyBranch(dir, LANDING_BASELINE_ROLE, null);
  assert.equal(c.state, "unreadable");
  assert.equal(c.reason, "no-commits");
});

// ── SHAPE ①: quay's own topology ⇒ behavior unchanged (the regression arm) ───────────────────────

test("shape ①: a quay-shaped repo is REUSED untouched — nothing is created, moved or blocked", () => {
  const dir = quayShapedRepo();
  const before = {
    develop: git(dir, ["rev-parse", "develop"]),
    author: git(dir, ["rev-parse", "author"]),
    main: git(dir, ["rev-parse", "main"]),
  };
  const report = ensureBranchModel(dir);
  assert.equal(report.ok, true, "a compatible baseline must never block");
  assert.equal(report.defaultBranch, "main");
  assert.deepEqual(
    report.entries.map((e) => `${e.role}:${e.action}`),
    ["default:reused", "doc-branch:reused", "landing-baseline:reused"],
  );
  // 逐字不变: every ref is bit-identical after `quay init`.
  assert.equal(git(dir, ["rev-parse", "develop"]), before.develop);
  assert.equal(git(dir, ["rev-parse", "author"]), before.author);
  assert.equal(git(dir, ["rev-parse", "main"]), before.main);
});

// ── SHAPE ②: third-party topology ⇒ decided, never silently reused ───────────────────────────────

test("shape ②: a foreign `develop` BLOCKS by default and leaves every ref untouched", () => {
  const dir = thirdPartyShapedRepo();
  const before = git(dir, ["rev-parse", "develop"]);
  const report = ensureBranchModel(dir);
  assert.equal(report.ok, false, "a foreign landing baseline must not be reused silently");
  const bl = report.entries.find((e) => e.role === "landing-baseline");
  assert.equal(bl.action, "blocked");
  assert.match(bl.detail, /NOT a continuation of the project's default branch/);
  // fail-closed means fail-CLEAN: blocking must not have moved anything.
  assert.equal(git(dir, ["rev-parse", "develop"]), before);
  assert.equal(git(dir, ["branch", "--list", "develop-pre-quay-init-*"]), "", "no backup on the non-adopt path");
  assert.match(report.remedy, /adopt-branch-model/);
});

test("shape ②: adoption preserves the old tip as a backup ref and re-points `develop`", () => {
  const dir = thirdPartyShapedRepo();
  const oldDevelop = git(dir, ["rev-parse", "develop"]);
  const main = git(dir, ["rev-parse", "main"]);
  const report = ensureBranchModel(dir, { adopt: true });
  assert.equal(report.ok, true);
  const bl = report.entries.find((e) => e.role === "landing-baseline");
  assert.equal(bl.action, "adopted");
  assert.equal(git(dir, ["rev-parse", "develop"]), main, "develop now continues the mainline");
  assert.equal(git(dir, ["rev-parse", bl.backupRef]), oldDevelop, "the pre-quay tip is preserved, not destroyed");
  // and the result satisfies the predicate that makes the mechanism meaningful
  assert.equal(classifyBranch(dir, LANDING_BASELINE_ROLE, "main").state, "compatible");
});

test("the doc-branch role is DERIVED from the checkout — ensureBranchModel never invents a name", () => {
  // ⛔ Hardcoding a doc-branch NAME here would re-introduce exactly what
  // gap-doc-branch-hardcoded-author-breaks-third-party-develop-sync removed: `author` is quay's own
  // convention, and target-identity-literal-check.ts fails RED on it.
  //
  // This arm is scoped to the PROVISIONING step (`ensureBranchModel`): it reports which branch fills
  // the role and names none. The role can now also be BOOTSTRAPPED — but only by `ensureDocBranch`,
  // which takes the name as a REQUIRED input from the caller and never supplies one itself; a branch
  // it creates is therefore NOT a dead artifact, because the shipped mechanism derives the doc branch
  // at runtime (driver-filters.ts resolveDocBranch = the checked-out branch) and will return exactly
  // that branch. The invariant both share: the judgment layer carries no branch-name literal.
  const dir = thirdPartyShapedRepo();
  assert.equal(resolveDocBranchRole(dir), "main", "the role is the checked-out branch");
  const report = ensureBranchModel(dir, { adopt: true });
  const doc = report.entries.find((e) => e.role === "doc-branch");
  assert.equal(doc.action, "reused");
  assert.equal(doc.ref, "main");
  assert.equal(git(dir, ["branch", "--list", "author"]), "", "no doc branch is invented");
});

test("shape ②: a doc branch parked on a foreign line is NOT a provisioning block", () => {
  // doc divergence from develop is a normal synced state (driver-filters.ts syncs it both ways) —
  // and here the role is not even provisioned, so nothing can block on it.
  const dir = thirdPartyShapedRepo();
  git(dir, ["branch", "author", "develop"]); // an unrelated same-name branch: still not ours to touch
  const foreignDevelop = git(dir, ["rev-parse", "author"]);
  const report = ensureBranchModel(dir, { adopt: true });
  assert.equal(report.ok, true);
  assert.equal(report.entries.find((e) => e.role === "doc-branch").action, "reused");
  assert.equal(git(dir, ["rev-parse", "author"]), foreignDevelop, "left alone — never blocked, never moved");
});

test("dryRun: reports the plan and mutates nothing", () => {
  const dir = thirdPartyShapedRepo();
  const before = git(dir, ["rev-parse", "develop"]);
  const report = ensureBranchModel(dir, { adopt: true, dryRun: true });
  assert.equal(report.entries.find((e) => e.role === "landing-baseline").action, "adopted");
  assert.equal(git(dir, ["rev-parse", "develop"]), before, "dry run writes nothing");
  assert.equal(git(dir, ["branch", "--list", "author"]), "", "dry run creates nothing");
});

// ── the wiring: `quay init` is where this happens ────────────────────────────────────────────────

test("runInit: a foreign landing baseline blocks init and writes NOTHING", () => {
  const dir = thirdPartyShapedRepo();
  const result = runInit({ root: dir, force: true, dryRun: false });
  assert.equal(result.outcome, "branch-model-blocked");
  assert.equal(fs.existsSync(path.join(dir, ".quay", "config.yml")), false, "a blocked init must not half-initialize");
});

test("runInit: --adopt-branch-model initializes a third-party project onto a usable baseline", () => {
  const dir = thirdPartyShapedRepo();
  const result = runInit({ root: dir, force: true, dryRun: false, adoptBranchModel: true });
  assert.equal(result.outcome, "written");
  assert.equal(fs.existsSync(path.join(dir, ".quay", "config.yml")), true);
  assert.equal(classifyBranch(dir, LANDING_BASELINE_ROLE, "main").state, "compatible");
});

test("runInit: on a quay-shaped repo the branch model is a no-op (逐字不变 regression)", () => {
  const dir = quayShapedRepo();
  const before = git(dir, ["rev-parse", "develop"]);
  const result = runInit({ root: dir, force: true, dryRun: false });
  assert.equal(result.outcome, "written");
  assert.equal(git(dir, ["rev-parse", "develop"]), before);
  assert.equal(result.branchModel.entries.every((e) => e.action === "reused"), true);
});

// ── the shipped surface: the CLI actually blocks and actually adopts ──────────────────────────────

function runQuayInit(args, cwd) {
  try {
    return { stdout: execFileSync("node", [QUAY_CLI, ...args], { encoding: "utf8", cwd }), exitCode: 0, stderr: "" };
  } catch (err) {
    return { stdout: err.stdout ?? "", stderr: err.stderr ?? "", exitCode: err.status ?? 1 };
  }
}

test("CLI: `quay init` on a third-party shape exits 1 and names the remedy", () => {
  const dir = thirdPartyShapedRepo();
  const r = runQuayInit(["init", "--root", dir], dir);
  assert.equal(r.exitCode, 1);
  assert.match(r.stderr, /landing baseline is not a continuation/);
  assert.match(r.stderr, /adopt-branch-model/);
  assert.equal(fs.existsSync(path.join(dir, ".quay", "config.yml")), false);
});

test("CLI: `quay init --adopt-branch-model` exits 0 and creates the branch model", () => {
  const dir = thirdPartyShapedRepo();
  const r = runQuayInit(["init", "--adopt-branch-model", "--root", dir], dir);
  assert.equal(r.exitCode, 0, r.stderr);
  assert.match(r.stdout, /\[ADOPTED\] landing-baseline -> develop/);
  assert.equal(git(dir, ["rev-parse", "develop"]), git(dir, ["rev-parse", "main"]));
});

test("shape ②b (AC6 second case): a project with NO develop gets one CREATED at the default tip", () => {
  const dir = newRepo("no-develop");
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "src", "app.txt"), "x\n");
  commit(dir, "base");
  assert.equal(git(dir, ["branch", "--list", "develop"]), "", "premise: no develop exists");

  const report = ensureBranchModel(dir);
  assert.equal(report.ok, true);
  const bl = report.entries.find((e) => e.role === "landing-baseline");
  assert.equal(bl.action, "created");
  assert.equal(git(dir, ["rev-parse", "develop"]), git(dir, ["rev-parse", "main"]));
  // and the mechanism can now diff against it
  assert.equal(classifyBranch(dir, LANDING_BASELINE_ROLE, "main").state, "compatible");
});

test("verifyBranchModel: the read-only verdict agrees with the mutating one", () => {
  const dir = thirdPartyShapedRepo();
  const v = verifyBranchModel(dir);
  assert.equal(v.defaultBranch, "main");
  assert.equal(v.baseline.state, "divergent");
});

// ── the CONFIG-FREE entry: `quay init --branch-model-only` ───────────────────────────────────────
// (gap-upgrade-entry-never-establishes-branch-model)
//
// The shipped upgrade entry (plugin/scripts/quay-init.sh — what a real user runs, and what
// /quay:init runs) works on projects that ALREADY have a `.quay/config.yml`. The full `quay init`
// cannot serve them: it REWRITES the config surface (`generateConfigContent`), so the only remedy
// `ensureBranchModel`'s `branch-model-blocked` message pointed at also destroyed the user's
// `gates:` / `loop:` / `routines:`. These tests pin the entry that makes the remedy reachable
// WITHOUT that write — and pin the write-side negative control (config sha256 unchanged).

/** sha256 of a file — the byte-identity witness for the "config untouched" negative control. */
function sha256(p) {
  return execFileSync("sha256sum", [p], { encoding: "utf8" }).split(" ")[0];
}

/** An ALREADY-initialized project (the shipped upgrade entry's normal input). */
function initializedRepo(tag) {
  const dir = thirdPartyShapedRepo();
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".quay", "config.yml"),
    "providers:\n  native:\n    enabled: true\ngates:\n  custom-user-gate:\n    - name: mine\nloop:\n  routines:\n    - user-owned\n",
  );
  return dir;
}

test("--branch-model-only: a divergent baseline is REPORTED and refused, config sha256 unchanged", () => {
  const dir = initializedRepo("bmo-divergent");
  const cfg = path.join(dir, ".quay", "config.yml");
  const beforeSha = sha256(cfg);
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);

  const result = runInit({ root: dir, force: false, dryRun: false, branchModelOnly: true });
  assert.equal(result.outcome, "branch-model-only");
  assert.equal(result.branchModel.ok, false, "a divergent baseline must not read as ok");
  assert.match(result.branchModelReport, /\[BLOCKED\] landing-baseline -> develop/);
  assert.match(result.branchModelReport, /remedy:.*adopt-branch-model/s);
  // ⛔ THE POINT OF THE ENTRY: an existing config is the normal input, and it is not written.
  assert.equal(sha256(cfg), beforeSha, "config must survive byte-for-byte");
  assert.equal(git(dir, ["rev-parse", "develop"]), beforeDevelop, "the refusal must move nothing");
});

test("--branch-model-only: adoption repairs the baseline and STILL leaves config byte-identical", () => {
  const dir = initializedRepo("bmo-adopt");
  const cfg = path.join(dir, ".quay", "config.yml");
  const beforeSha = sha256(cfg);
  const oldDevelop = git(dir, ["rev-parse", "develop"]);
  const main = git(dir, ["rev-parse", "main"]);

  const result = runInit({ root: dir, force: false, dryRun: false, branchModelOnly: true, adoptBranchModel: true });
  assert.equal(result.outcome, "branch-model-only");
  assert.equal(result.branchModel.ok, true);
  const bl = result.branchModel.entries.find((e) => e.role === "landing-baseline");
  assert.equal(bl.action, "adopted");
  assert.equal(git(dir, ["rev-parse", "develop"]), main, "develop now continues the mainline");
  assert.equal(git(dir, ["rev-parse", bl.backupRef]), oldDevelop, "the foreign tip is preserved, not destroyed");
  assert.equal(classifyBranch(dir, LANDING_BASELINE_ROLE, "main").state, "compatible");
  assert.equal(sha256(cfg), beforeSha, "the repair must not touch the config surface");
  // no other file of the full init was laid down either: this entry establishes a branch model only.
  assert.equal(fs.existsSync(path.join(dir, ".quay", "profiles.yml")), false, "no profiles lay-down");
  assert.equal(fs.existsSync(path.join(dir, ".claude", "launch.settings.json")), false, "no launch-settings lay-down");
  assert.equal(fs.existsSync(path.join(dir, "tasks")), false, "no tasks/ mkdir");
});

test("--branch-model-only: a compatible baseline is a no-op (the AC4 negative control)", () => {
  const dir = initializedRepo("bmo-compatible");
  // Re-point develop onto the mainline first: a compatible project, still already-initialized.
  git(dir, ["branch", "-f", "develop", "main"]);
  const cfg = path.join(dir, ".quay", "config.yml");
  const beforeSha = sha256(cfg);
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);
  const beforeMain = git(dir, ["rev-parse", "main"]);

  const result = runInit({ root: dir, force: false, dryRun: false, branchModelOnly: true });
  assert.equal(result.branchModel.ok, true);
  assert.match(result.branchModelReport, /\[REUSED\] landing-baseline -> develop/);
  // 逐字不变 in BOTH directions: not refused, and not moved.
  assert.equal(git(dir, ["rev-parse", "develop"]), beforeDevelop);
  assert.equal(git(dir, ["rev-parse", "main"]), beforeMain);
  assert.equal(sha256(cfg), beforeSha);
});

test("--branch-model-only: a non-git directory is SKIPPED, not failed (could-not-evaluate ≠ verdict)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-bm-bmo-nogit-"));
  TMP_DIRS.push(dir);
  const result = runInit({ root: dir, force: false, dryRun: false, branchModelOnly: true });
  assert.equal(result.outcome, "branch-model-only");
  assert.equal(result.branchModel.skipped, true, "unreadable input must not be turned into a block");
  assert.equal(result.branchModel.ok, true, "and must not be turned into a pass with a verdict shape either");
  assert.match(result.branchModelReport, /SKIPPED/);
});

test("CLI: `quay init --branch-model-only` on a divergent baseline exits 1 and prints the remedy", () => {
  const dir = initializedRepo("bmo-cli-divergent");
  const cfg = path.join(dir, ".quay", "config.yml");
  const beforeSha = sha256(cfg);
  const r = runQuayInit(["init", "--branch-model-only", "--root", dir], dir);
  assert.equal(r.exitCode, 1, `expected exit 1, got ${r.exitCode}: ${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /\[BLOCKED\] landing-baseline -> develop/);
  assert.match(r.stdout, /adopt-branch-model/, "the remedy must reach the operator verbatim");
  assert.equal(sha256(cfg), beforeSha, "the refusal must leave config byte-identical");
});

test("CLI: `quay init --branch-model-only --adopt-branch-model` exits 0 and repairs the baseline", () => {
  const dir = initializedRepo("bmo-cli-adopt");
  const cfg = path.join(dir, ".quay", "config.yml");
  const beforeSha = sha256(cfg);
  const r = runQuayInit(["init", "--branch-model-only", "--adopt-branch-model", "--root", dir], dir);
  assert.equal(r.exitCode, 0, r.stderr);
  assert.match(r.stdout, /\[ADOPTED\] landing-baseline -> develop/);
  assert.equal(git(dir, ["rev-parse", "develop"]), git(dir, ["rev-parse", "main"]));
  assert.equal(sha256(cfg), beforeSha);
});

test("CLI: `--branch-model-only --dry-run` reports the block but does not fail (a plan is not a refusal)", () => {
  const dir = initializedRepo("bmo-cli-dryrun");
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);
  const r = runQuayInit(["init", "--branch-model-only", "--dry-run", "--root", dir], dir);
  assert.equal(r.exitCode, 0, `a dry run plans, it does not refuse: ${r.stderr}`);
  assert.match(r.stdout, /\[BLOCKED\] landing-baseline -> develop/);
  assert.equal(git(dir, ["rev-parse", "develop"]), beforeDevelop, "--dry-run mutates nothing");
});

test("CLI: the config-free entry supersedes the upgrade refusal it shares a command with", () => {
  // Regression arm for the ordering (GOAL-029 retired the old contract): `quay init` alone on an
  // initialized project no longer exits 1 with "already exists" — it UPGRADES the existing config.
  // This fixture's own values do not validate under this version (`gates.custom-user-gate` is not a
  // recognized gate type key; `loop.routines` carries a bare string), so that upgrade REFUSES —
  // and the branch-model entry must NOT be caught by that refusal: an existing config is its normal
  // input. Falsifiable: move the `branchModelOnly` block after the upgrade pipeline in runInit and
  // this test goes red.
  const dir = initializedRepo("bmo-supersede");
  // A COMPATIBLE baseline, deliberately: `initializedRepo` inherits `thirdPartyShapedRepo`'s
  // DIVERGENT `develop`, and since gap-quay-init-sh-becomes-a-shim-… the branch model runs on the
  // UPGRADE path too (the shipped entry always ran it first) — so a divergent fixture would refuse
  // at the branch model and this arm would never reach the refusal it is about. Re-pointing
  // `develop` at `main`'s tip isolates the config-upgrade refusal the test exists to pin.
  git(dir, ["branch", "-f", "develop", "main"]);
  const plain = runQuayInit(["init", "--root", dir], dir);
  assert.equal(plain.exitCode, 1);
  assert.match(plain.stderr, /upgrade REFUSED/);
  const bmo = runQuayInit(["init", "--branch-model-only", "--root", dir], dir);
  assert.match(bmo.stdout, /landing-baseline/, "the entry must still have run its judgment");
  assert.doesNotMatch(bmo.stderr, /upgrade REFUSED/);
});

// ── `--branch-model-only` RESOLVES the doc-branch name like the full init ───────────────────────
// (gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config, AC4/AC5/AC6)
//
// Measured on 0.38.0: on a project whose `.quay/config.yml` declares `loop: doc_branch: author`, the
// SAME repository answered its own question two ways — `quay init --branch-model-only` printed
// `NOT-EVALUATED (reason: no-doc-branch-name)` and never moved the checkout (the CLI passed
// `docBranchName ?? ""`), while a full `quay init` created and switched to that branch
// (`resolveDocBranchName`: flag > `loop.doc_branch` > the convention). These fixtures pin the config
// half on the CONFIG-FREE entry, with the same collision guard (AC5) and idempotence (AC6) the full
// path already had.

/** An ALREADY-initialized project checked out on `develop`, whose config declares `loop.doc_branch`. */
function docBranchConfiguredRepo(tag, docBranch) {
  const dir = onDevelopRepo(tag);
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".quay", "config.yml"),
    `providers:\n  native:\n    enabled: true\nloop:\n  doc_branch: ${docBranch}\n`,
  );
  // COMMITTED on the baseline: a real initialized project has it in the tree, and the collision
  // fixtures below switch branches — an untracked config would be removed by that checkout (which
  // would silently turn the fixture into "the config declares nothing").
  commit(dir, "declare loop.doc_branch");
  return dir;
}

test("AC4: `--branch-model-only` with NO --doc-branch-name reads `loop.doc_branch` (config declares the convention)", () => {
  const dir = docBranchConfiguredRepo("bmo-cfg-author", "author");
  const developTip = git(dir, ["rev-parse", "develop"]);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "develop", "fixture: the checkout starts on the baseline");

  const r = runQuayInit(["init", "--branch-model-only", "--root", dir], dir);
  assert.equal(r.exitCode, 0, `the config-declared name must be used:\n${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /\[CREATED\] doc-branch -> author/);
  assert.doesNotMatch(r.stdout, /no-doc-branch-name/, "the config's value must not read as an absent name");
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "author", "the main checkout was switched");
  assert.equal(git(dir, ["rev-parse", "author"]), developTip, "created at the landing baseline's tip");
});

test("AC4 (custom name): the project's OWN name wins — and the convention is not also created", () => {
  const dir = docBranchConfiguredRepo("bmo-cfg-custom", "notework");
  const developTip = git(dir, ["rev-parse", "develop"]);

  const r = runQuayInit(["init", "--branch-model-only", "--root", dir], dir);
  assert.equal(r.exitCode, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /\[CREATED\] doc-branch -> notework/);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "notework");
  assert.equal(git(dir, ["rev-parse", "notework"]), developTip);
  assert.equal(git(dir, ["branch", "--list", "author"]), "", "the convention must not ALSO be created");
});

test("DoD: the full init and --branch-model-only land on the SAME config-declared branch", () => {
  // The two entries of one command, on two copies of the same project. Falsifiable: revert the
  // `resolveDocBranchName` call in the branch-model-only arm and `bmo` ends on `develop` (its
  // NOT-EVALUATED arm) while `full` correctly ends on `fromcfg`.
  const bmo = docBranchConfiguredRepo("cfg-parity-bmo", "fromcfg");
  const full = docBranchConfiguredRepo("cfg-parity-full", "fromcfg");
  // The full path also RESOLVES the project's test command and fails closed without one (AC-331).
  fs.mkdirSync(path.join(full, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(full, "scripts", "test.sh"), "#!/usr/bin/env bash\nexit 0\n");

  const a = runQuayInit(["init", "--branch-model-only", "--root", bmo], bmo);
  assert.equal(a.exitCode, 0, `${a.stdout}${a.stderr}`);
  const b = runQuayInit(["init", "--root", full, "--auto-commit-skip"], full);
  assert.equal(b.exitCode, 0, `${b.stdout}${b.stderr}`);

  assert.equal(git(bmo, ["rev-parse", "--abbrev-ref", "HEAD"]), "fromcfg", "--branch-model-only");
  assert.equal(git(full, ["rev-parse", "--abbrev-ref", "HEAD"]), "fromcfg", "full init");
});

test("AC5: a config-declared name colliding with an unrelated branch is still REFUSED without adoption", () => {
  const dir = docBranchConfiguredRepo("bmo-cfg-collision", "docwork");
  // An unrelated line under the very name the config declares.
  git(dir, ["checkout", "-q", "--orphan", "docwork"]);
  fs.writeFileSync(path.join(dir, "foreign.txt"), "x\n");
  commit(dir, "foreign line");
  git(dir, ["checkout", "-q", "develop"]);
  const collisionSha = git(dir, ["rev-parse", "docwork"]);
  const beforeHead = git(dir, ["rev-parse", "HEAD"]);
  const beforeRefs = refsOf(dir);

  const r = runQuayInit(["init", "--branch-model-only", "--root", dir], dir);
  assert.equal(r.exitCode, 1, `a collision must fail closed:\n${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /\[BLOCKED\] doc-branch -> docwork/);
  // NOTHING moved and no backup ref was invented by the refusal.
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "develop");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), beforeHead);
  assert.equal(git(dir, ["rev-parse", "docwork"]), collisionSha);
  assert.equal(refsOf(dir), beforeRefs);
});

test("AC5 (adopt): --adopt-branch-model preserves the colliding tip and re-points the declared name", () => {
  const dir = docBranchConfiguredRepo("bmo-cfg-adopt", "docwork");
  git(dir, ["checkout", "-q", "--orphan", "docwork"]);
  fs.writeFileSync(path.join(dir, "foreign.txt"), "x\n");
  commit(dir, "foreign line");
  git(dir, ["checkout", "-q", "develop"]);
  const collisionSha = git(dir, ["rev-parse", "docwork"]);
  const developTip = git(dir, ["rev-parse", "develop"]);

  const r = runQuayInit(["init", "--branch-model-only", "--adopt-branch-model", "--root", dir], dir);
  assert.equal(r.exitCode, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /\[ADOPTED\] doc-branch -> docwork/);
  assert.equal(git(dir, ["rev-parse", "docwork"]), developTip, "re-pointed at the baseline");
  assert.equal(
    git(dir, ["rev-parse", `docwork-pre-quay-init-${collisionSha.slice(0, 8)}`]),
    collisionSha,
    "the foreign tip is PRESERVED, not destroyed",
  );
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "docwork");
});

test("AC6: two consecutive `--branch-model-only` runs are idempotent — refs, HEAD and tree unchanged", () => {
  const dir = docBranchConfiguredRepo("bmo-cfg-idempotent", "author");
  const first = runQuayInit(["init", "--branch-model-only", "--root", dir], dir);
  assert.equal(first.exitCode, 0, `${first.stdout}${first.stderr}`);

  const refs = refsOf(dir);
  const head = git(dir, ["rev-parse", "HEAD"]);
  const status = git(dir, ["status", "--porcelain"]);

  const second = runQuayInit(["init", "--branch-model-only", "--root", dir], dir);
  assert.equal(second.exitCode, 0, `${second.stdout}${second.stderr}`);
  assert.match(second.stdout, /\[NOOP\] doc-branch -> author/, "the second run must say it was a no-op");
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "author");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), head);
  assert.equal(refsOf(dir), refs, "no branch created, renamed or re-pointed");
  assert.equal(git(dir, ["status", "--porcelain"]), status);
});

// ── the SHIPPED entry: plugin/scripts/quay-init.sh must JUDGE the baseline, never assume it ──────
// (gap-upgrade-entry-never-establishes-branch-model)
//
// This is the entry a REAL USER upgrades an already-initialized project with (SPEC §5; the
// /quay:init skill runs it too) — and it is NOT the TS `quay init` every test above drives. Before
// this task it wrote `fork_baseline: develop` into the target config while never judging or
// establishing that ref, so an upgraded project whose own `develop` was an ancient foreign fork
// stayed structurally un-landable, with the remedy unreachable (the one CLI面 that could repair it
// also rewrote — i.e. destroyed — the user's `gates:` / `loop:` / `routines:`).
//
// The shell is a thin DELEGATOR (the judgment stays in `ensureBranchModel`), so what this test pins
// is the delegation: drop the `ensure_target_branch_model` call site and the shipped entry goes back
// to exiting 0 on a foreign baseline — silently.
//
// The refusal happens BEFORE the closed-set write, so this run is cheap and mutation-free.

const REPO_ROOT = path.join(__dirname, "..", "..", "..");
const SHIPPED_INIT = path.join(REPO_ROOT, "plugin", "scripts", "quay-init.sh");
const VENDORED_CLI = path.join(REPO_ROOT, "plugin", "vendor", "quay", "dist", "quay.js");

test("shipped quay-init.sh: a foreign landing baseline REFUSES the upgrade, config byte-identical", () => {
  // Without the built bundle the shipped entry has NO judgment available (the vendored dist is a
  // gitignored generated artifact; the real build step produces it) — that is the
  // script's own can't-evaluate path (exit 3), a DIFFERENT reading. Assert nothing about it rather
  // than reporting a pass this test did not measure (hard rule 3b).
  if (!fs.existsSync(VENDORED_CLI)) return;

  const dir = initializedRepo("shipped-refusal");
  // The shipped entry detects the target's test command BEFORE the branch-model step and fails
  // closed without one — give it one so this test measures the branch-model step, not that guard.
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "test.sh"), "#!/usr/bin/env bash\nexit 0\n");
  const cfg = path.join(dir, ".quay", "config.yml");
  const beforeSha = sha256(cfg);
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);

  let r;
  try {
    r = {
      stdout: execFileSync(
        "bash",
        [SHIPPED_INIT, "--root", dir, "--repo-root", dir, "--worktree-root", `${dir}-worktrees`, "--auto-commit-skip"],
        { encoding: "utf8", cwd: dir },
      ),
      stderr: "",
      exitCode: 0,
    };
  } catch (err) {
    r = { stdout: err.stdout ?? "", stderr: err.stderr ?? "", exitCode: err.status ?? 1 };
  }

  assert.equal(r.exitCode, 1, `the shipped upgrade entry must refuse a foreign baseline; got exit ${r.exitCode}\n--- stdout ---\n${r.stdout}\n--- stderr ---\n${r.stderr}`);
  assert.match(r.stdout, /\[BLOCKED\] landing-baseline -> develop/, "the judgment must be the delivered CLI's own verdict");
  assert.match(r.stderr, /REFUSES to upgrade/, "the operator must be told the upgrade was refused");
  assert.match(r.stderr, /--adopt-branch-model/, "and handed the remedy verbatim");
  assert.equal(sha256(cfg), beforeSha, "the refusal must leave the user's config byte-for-byte unchanged");
  assert.equal(git(dir, ["rev-parse", "develop"]), beforeDevelop, "and move no ref");
});

test("shipped quay-init.sh: a compatible baseline is NOT refused (the AC4 arm of the shipped entry)", () => {
  if (!fs.existsSync(VENDORED_CLI)) return;
  const dir = initializedRepo("shipped-compatible");
  git(dir, ["branch", "-f", "develop", "main"]); // main is now an ancestor of develop
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "test.sh"), "#!/usr/bin/env bash\nexit 0\n");
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);

  let r;
  try {
    r = {
      stdout: execFileSync(
        "bash",
        [SHIPPED_INIT, "--root", dir, "--repo-root", dir, "--worktree-root", `${dir}-worktrees`, "--auto-commit-skip"],
        { encoding: "utf8", cwd: dir },
      ),
      stderr: "",
      exitCode: 0,
    };
  } catch (err) {
    r = { stdout: err.stdout ?? "", stderr: err.stderr ?? "", exitCode: err.status ?? 1 };
  }

  assert.doesNotMatch(r.stderr, /REFUSES to upgrade/, "a compatible baseline must never be refused");
  assert.match(r.stdout, /\[REUSED\] landing-baseline -> develop/);
  assert.equal(git(dir, ["rev-parse", "develop"]), beforeDevelop, "and no branch is moved");
});

// ── the DOC-branch bootstrap (gap-quay-init-no-doc-branch-bootstrap-leaves-main-checkout-on-develop)
//
// The defect: `ensureBranchModel` establishes the landing baseline but only REPORTS the doc branch,
// so a project can satisfy the whole branch model while its MAIN CHECKOUT sits on `develop` — the one
// branch the shipped mechanism writes to. Human edits and driver commits then share one branch AND
// one git index. Measured 2026-09-13 on a real third-party project (quay-fleet): no doc branch had
// ever existed and `.quay/doc-develop-sync.jsonl` had never contained a line.
//
// The invariant these tests pin is NAME-AGNOSTIC: the only ref compared BY NAME is `develop` (the
// protocol literal). No test below would change if the doc branch were called anything else.
//
// Falsifiability: revert `ensureDocBranch` and every assertion below reads `undefined` on the first
// property access; drop the `--doc-branch-name` pass-through in quay-init.sh and the AC3 default test
// (which drives the SHIPPED entry, not the TS layer) loses its branch.

/** The full local-branch listing, so "no-op" can be asserted as "nothing was created", not merely
 *  "the branch I checked did not change". */
function refsOf(dir) {
  return git(dir, ["for-each-ref", "refs/heads", "--format=%(refname) %(objectname)"]);
}

/** A quay-shaped project with the MAIN CHECKOUT SITTING ON `develop` (state ①) and a free `author`. */
function onDevelopRepo(tag) {
  const dir = newRepo(tag);
  fs.writeFileSync(path.join(dir, "a.txt"), "1\n");
  commit(dir, "base");
  git(dir, ["branch", "develop"]);
  git(dir, ["checkout", "-q", "develop"]);
  fs.writeFileSync(path.join(dir, "b.txt"), "2\n");
  commit(dir, "verified work on develop");
  return dir;
}

test("doc branch ①: on `develop` with the name free ⇒ created AT the baseline tip, HEAD switched", () => {
  const dir = onDevelopRepo("docb-absent");
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);
  const r = ensureDocBranch(dir, { name: "docwork" });

  assert.equal(r.state, "absent");
  assert.equal(r.action, "created");
  assert.equal(r.ok, true);
  assert.equal(r.notEvaluated, false);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "docwork", "the main checkout moved onto the doc branch");
  assert.equal(git(dir, ["rev-parse", "docwork"]), beforeDevelop, "the new branch IS the baseline tip (zero tree difference)");
  assert.equal(git(dir, ["rev-parse", "develop"]), beforeDevelop, "and the baseline did not move");
  assert.match(formatDocBranchReport(r), /\[CREATED\] doc-branch -> docwork/);
});

test("doc branch ②: already on a NON-develop branch ⇒ a true no-op (branch, HEAD sha AND ref list)", () => {
  const dir = newRepo("docb-independent");
  fs.writeFileSync(path.join(dir, "a.txt"), "1\n");
  commit(dir, "base");
  git(dir, ["branch", "develop"]);
  git(dir, ["checkout", "-q", "-b", "some-other-line"]);
  const beforeRefs = refsOf(dir);
  const beforeHead = git(dir, ["rev-parse", "HEAD"]);

  const r = ensureDocBranch(dir, { name: "docwork" });

  assert.equal(r.state, "independent");
  assert.equal(r.action, "noop");
  assert.equal(r.ok, true);
  // ⛔ "looks unchanged but quietly did something" is the failure this arm exists to exclude: the
  // WHOLE local ref list must be identical — not just the two refs this assertion happens to name.
  assert.equal(refsOf(dir), beforeRefs, "no branch may be created on the already-independent arm");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), beforeHead);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "some-other-line");
});

test("doc branch ③: the name is taken by an UNRELATED branch ⇒ BLOCKED, both refs frozen", () => {
  const dir = onDevelopRepo("docb-collision");
  git(dir, ["checkout", "-q", "--orphan", "docwork"]); // no common ancestor with `develop`
  git(dir, ["rm", "-r", "-q", "--cached", "."]);
  fs.writeFileSync(path.join(dir, "orphan.txt"), "unrelated\n");
  commit(dir, "an unrelated line");
  const collisionSha = git(dir, ["rev-parse", "docwork"]);
  git(dir, ["checkout", "-q", "develop"]);
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);
  const beforeHead = git(dir, ["rev-parse", "HEAD"]);

  const r = ensureDocBranch(dir, { name: "docwork" });

  assert.equal(r.state, "blocked");
  assert.equal(r.action, "blocked");
  assert.equal(r.ok, false, "a collision is a refusal, not a verdict-shaped pass");
  assert.equal(git(dir, ["rev-parse", "docwork"]), collisionSha, "the colliding tip is untouched");
  assert.equal(git(dir, ["rev-parse", "develop"]), beforeDevelop, "and so is the baseline");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), beforeHead, "and HEAD did not move");
  assert.match(formatDocBranchReport(r), /\[BLOCKED\] doc-branch -> docwork/);
});

test("doc branch ③ + adoption: the SAME adopt primitive preserves the colliding tip and re-points", () => {
  // The refusal is the DEFAULT, not the only outcome: `--adopt-branch-model` is the operator's
  // declared decision for exactly this shape (its own help text names 'author'), and it is carried
  // out with the primitive `ensureBranchModel` already uses — the old tip stays reachable.
  const dir = onDevelopRepo("docb-adopt");
  git(dir, ["checkout", "-q", "--orphan", "docwork"]);
  git(dir, ["rm", "-r", "-q", "--cached", "."]);
  fs.writeFileSync(path.join(dir, "orphan.txt"), "unrelated\n");
  commit(dir, "an unrelated line");
  const collisionSha = git(dir, ["rev-parse", "docwork"]);
  git(dir, ["checkout", "-q", "develop"]);
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);

  const r = ensureDocBranch(dir, { name: "docwork", adopt: true });

  assert.equal(r.action, "adopted");
  assert.equal(r.ok, true);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "docwork");
  assert.equal(git(dir, ["rev-parse", "docwork"]), beforeDevelop, "re-pointed at the baseline");
  assert.equal(git(dir, ["rev-parse", `docwork-pre-quay-init-${collisionSha.slice(0, 8)}`]), collisionSha, "the colliding tip is preserved, not destroyed");
  // ⛔ The marker must follow the ACTION: an adopted collision is still `state: "blocked"`, and the
  // shell relays the literal `[BLOCKED] doc-branch` as a REFUSAL — printing it here would report a
  // refusal for work that was carried out.
  assert.match(formatDocBranchReport(r), /\[ADOPTED\] doc-branch -> docwork/);
  assert.doesNotMatch(formatDocBranchReport(r), /\[BLOCKED\]/);
});

test("doc branch ④: a detached HEAD is NOT-EVALUATED, never ① or ②", () => {
  const dir = onDevelopRepo("docb-detached");
  git(dir, ["checkout", "-q", "--detach", "develop"]);
  const beforeHead = git(dir, ["rev-parse", "HEAD"]);
  const beforeRefs = refsOf(dir);

  const r = ensureDocBranch(dir, { name: "docwork" });

  assert.equal(r.state, "unreadable", "an unreadable HEAD is its own state (hard rule 3b)");
  assert.equal(r.notEvaluated, true);
  assert.equal(r.ok, true, "not-evaluated is NOT a failure — it is a withheld verdict");
  assert.notEqual(r.state, "absent", "⛔ must not be reported as the create case");
  assert.notEqual(r.state, "independent", "⛔ must not be reported as the already-done case");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), beforeHead);
  assert.equal(refsOf(dir), beforeRefs, "nothing may be created for an unjudged state");
  assert.match(formatDocBranchReport(r), /\[NOT-EVALUATED\] doc-branch -> docwork/);
  // The raw primitive the state rests on: a detached HEAD has NO checked-out branch.
  assert.equal(resolveCheckedOutBranch(dir), null);
  assert.notEqual(resolveDocBranchRole(dir), null, "resolveDocBranchRole substitutes the default branch — a DIFFERENT question");
});

test("doc branch: an absent name is NOT-EVALUATED, and no name is ever invented", () => {
  const dir = onDevelopRepo("docb-noname");
  const beforeRefs = refsOf(dir);
  const r = ensureDocBranch(dir, { name: "" });
  assert.equal(r.state, "unreadable");
  assert.equal(r.notEvaluated, true);
  assert.equal(refsOf(dir), beforeRefs);
  assert.match(r.detail, /--doc-branch-name/);
});

test("doc branch: --dry-run classifies state ① and mutates NOTHING", () => {
  const dir = onDevelopRepo("docb-dryrun");
  const beforeRefs = refsOf(dir);
  const beforeHead = git(dir, ["rev-parse", "HEAD"]);
  const r = ensureDocBranch(dir, { name: "docwork", dryRun: true });
  assert.equal(r.state, "absent");
  assert.equal(r.action, "created");
  assert.equal(refsOf(dir), beforeRefs, "a dry run's job is to say what WOULD happen");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), beforeHead);
  assert.match(r.detail, /would create 'docwork'/);
});

test("doc branch: idempotent — the second run is a no-op on the unchanged repository", () => {
  const dir = onDevelopRepo("docb-idempotent");
  const first = ensureDocBranch(dir, { name: "docwork" });
  assert.equal(first.action, "created");
  const afterFirstRefs = refsOf(dir);
  const afterFirstHead = git(dir, ["rev-parse", "HEAD"]);
  const afterFirstStatus = git(dir, ["status", "--porcelain"]);

  // No state is cleaned between the runs — that is the point of the AC.
  const second = ensureDocBranch(dir, { name: "docwork" });

  assert.equal(second.state, "independent", "the second run lands on the already-done arm");
  assert.equal(second.action, "noop");
  assert.equal(second.ok, true, "⛔ the second run must not error");
  assert.equal(refsOf(dir), afterFirstRefs, "⛔ no second creation, no renamed branch");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), afterFirstHead);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "docwork");
  assert.equal(git(dir, ["status", "--porcelain"]), afterFirstStatus, "⛔ and no file may change");
});

test("doc branch: a RELATED existing branch is switched to, never renamed or re-pointed", () => {
  // The arm the four AC states do not name, kept because its ABSENCE would make the collision rule
  // read as "any existing branch is refused" — the opposite of what the plan specifies.
  const dir = onDevelopRepo("docb-related");
  git(dir, ["checkout", "-q", "-b", "docwork"]);
  fs.writeFileSync(path.join(dir, "doc.txt"), "doc work\n");
  commit(dir, "a doc commit");
  const docSha = git(dir, ["rev-parse", "docwork"]);
  git(dir, ["checkout", "-q", "develop"]);

  const r = ensureDocBranch(dir, { name: "docwork" });
  assert.equal(r.state, "reusable");
  assert.equal(r.action, "switched");
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "docwork");
  assert.equal(git(dir, ["rev-parse", "docwork"]), docSha, "the existing doc branch is used AS IS");
});

// ── AC3: the DEFAULT name lives in the CLI-parameter layer, and the identity check stays GREEN ────

test("AC3: the SHIPPED entry's default doc-branch name is 'author' (no --doc-branch-name passed)", () => {
  if (!fs.existsSync(VENDORED_CLI)) return; // same can't-evaluate convention as the arms above
  const dir = onDevelopRepo("docb-default-name");
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "test.sh"), "#!/usr/bin/env bash\nexit 0\n");
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);

  let r;
  try {
    r = {
      stdout: execFileSync(
        "bash",
        [SHIPPED_INIT, "--root", dir, "--repo-root", dir, "--worktree-root", `${dir}-worktrees`, "--auto-commit-skip"],
        { encoding: "utf8", cwd: dir },
      ),
      stderr: "",
      exitCode: 0,
    };
  } catch (err) {
    r = { stdout: err.stdout ?? "", stderr: err.stderr ?? "", exitCode: err.status ?? 1 };
  }

  assert.equal(r.exitCode, 0, `the shipped entry must establish the doc branch; got ${r.exitCode}\n${r.stdout}\n${r.stderr}`);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "author", "the unspecified default IS 'author'");
  assert.equal(git(dir, ["rev-parse", "author"]), beforeDevelop, "created at the baseline tip");
});

test("AC3: a project's `loop.doc_branch` overrides the default (the config-default half)", () => {
  // The Plan's "名字来自 --doc-branch-name CLI 参数**或** .quay/config.yml 配置项" — the second
  // source, pinned here rather than left to a manual probe. Precedence: flag > config > default.
  if (!fs.existsSync(VENDORED_CLI)) return;
  const dir = onDevelopRepo("docb-config-name");
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "test.sh"), "#!/usr/bin/env bash\nexit 0\n");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".quay", "config.yml"),
    "providers:\n  native:\n    enabled: true\nloop:\n  board: native\n  gates: [acceptance]\n  doc_branch: fromcfg\n",
  );
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);

  let exitCode = 0;
  try {
    execFileSync(
      "bash",
      [SHIPPED_INIT, "--root", dir, "--repo-root", dir, "--worktree-root", `${dir}-worktrees`, "--auto-commit-skip"],
      { encoding: "utf8", cwd: dir },
    );
  } catch (err) {
    exitCode = err.status ?? 1;
  }

  assert.equal(exitCode, 0);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "fromcfg", "the project's own name wins over the default");
  assert.equal(git(dir, ["rev-parse", "fromcfg"]), beforeDevelop);
  assert.equal(git(dir, ["branch", "--list", "author"]), "", "the default must not also be created");
});

test("AC3: the default literal did not turn target-identity-literal-check RED", () => {
  // The direct executable check of the reconciliation: the name default is allowed to EXIST (in the
  // CLI-parameter / config-default layer) without the protocol whitelist being widened. ⛔ Dropping
  // `author` out of `LEGAL_IDENTITY_VALUES`' exclusion — i.e. adding it to that Set — would make
  // this test pass while destroying the invariant it exists to protect, which is why the second
  // assertion pins the Set itself.
  const checker = path.join(REPO_ROOT, "plugin", "scripts", "target-identity-literal-check.ts");
  const out = execFileSync(
    "node",
    ["--no-warnings", "--experimental-strip-types", checker, "--root", REPO_ROOT, "--json"],
    { encoding: "utf8" },
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.ok, true, `identity literals reported: ${JSON.stringify(parsed.violations)}`);
  assert.equal(parsed.status, "pass");
  const src = fs.readFileSync(checker, "utf8");
  assert.match(src, /LEGAL_IDENTITY_VALUES = new Set\(\["develop", "integration", "master", "HEAD", "tasks"\]\)/);
});

// ── the baseline→checkout handoff ────────────────────────────────────────────────────────────────
// (gap-quay-init-doc-branch-noop-when-fresh-develop-not-checked-out)
//
// The scenario pinned here is the one MOST real projects meet quay in: `git init -b main`, so
// `develop` does NOT exist and `ensureBranchModel` CREATES it. Creating a ref does not move the main
// checkout, and the doc-branch judgment reads the CHECKOUT — so before this task the entry printed a
// truthful `[NOOP] doc-branch … the invariant already holds` and the doc branch was never created,
// leaving the user's edits on the one branch fan-in must fast-forward.
//
// FALSIFIABILITY: drop the `moveCheckoutOntoLandingBaseline` call site in `cli/init.ts` and every
// `[SWITCHED] baseline-checkout` assertion below goes red (the AC1 negative-control arm reconstructs
// the pre-fix call order and pins the old reading directly).

/** Scenario B: a brand-new project whose DEFAULT branch is `main` — `develop` does not exist yet. */
function freshMainRepo(tag) {
  const dir = newRepo(tag);
  fs.writeFileSync(path.join(dir, "a.txt"), "1\n");
  commit(dir, "base");
  assert.equal(git(dir, ["branch", "--list", "develop"]), "", "premise: develop does not exist");
  return dir;
}

const HANDOFF_ARGS = ["init", "--branch-model-only", "--doc-branch-name", "author"];

test("AC1: default branch `main` with no develop ⇒ develop is created, the checkout moves, `author` appears", () => {
  const dir = freshMainRepo("handoff-ac1");
  const mainTip = git(dir, ["rev-parse", "main"]);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "main", "premise: the checkout starts on main");

  const r = runQuayInit([...HANDOFF_ARGS, "--root", dir], dir);

  assert.equal(r.exitCode, 0, r.stderr);
  assert.match(r.stdout, /\[CREATED\] landing-baseline -> develop/);
  assert.match(r.stdout, /\[SWITCHED\] baseline-checkout/, "the freshly created baseline must be handed to the checkout");
  assert.match(r.stdout, /\[CREATED\] doc-branch -> author/);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "author", "the main checkout ends on the doc branch");
  assert.equal(git(dir, ["rev-parse", "develop"]), mainTip, "develop sits at the pre-run main tip");
  assert.equal(git(dir, ["rev-parse", "author"]), mainTip, "and so does author — no content was created or moved");
});

test("AC1 negative control: the SAME fixture through the PRE-handoff call order still reads as the no-op", () => {
  // The exact sequence the CLI ran before this task — `ensureBranchModel` then `ensureDocBranch`,
  // nothing in between — on the exact fixture AC1 uses. It must reproduce the defect, otherwise
  // AC1 above would be measuring something other than the handoff.
  const dir = freshMainRepo("handoff-ac1-nc");
  const mainTip = git(dir, ["rev-parse", "main"]);

  const result = runInit({ root: dir, force: false, dryRun: false, branchModelOnly: true });
  assert.equal(landingBaselineEstablishedNow(result.branchModel), true, "premise: develop was CREATED by this run");
  assert.equal(result.branchModel.entries.find((e) => e.role === "landing-baseline").action, "created");

  const doc = ensureDocBranch(dir, { name: "author" }); // ← no handoff in between: the pre-fix order
  assert.equal(doc.state, "independent", "the judgment reads the UNMOVED checkout and calls the invariant satisfied");
  assert.equal(doc.action, "noop");
  assert.equal(doc.ok, true, "and it is not an error — it is the silent no-op the task reports");
  assert.equal(git(dir, ["branch", "--list", "author"]), "", "⛔ the doc branch is NOT created");
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "main", "⛔ and the checkout never moved");
  assert.equal(git(dir, ["rev-parse", "develop"]), mainTip, "develop exists — it simply has no checkout on it");
});

test("AC2: default branch IS `develop` ⇒ unchanged (no handoff line, doc branch created exactly as before)", () => {
  const dir = onDevelopRepo("handoff-ac2");
  const beforeDevelop = git(dir, ["rev-parse", "develop"]);
  const beforeHead = git(dir, ["rev-parse", "HEAD"]);

  const r = runQuayInit([...HANDOFF_ARGS, "--root", dir], dir);

  assert.equal(r.exitCode, 0, r.stderr);
  assert.match(r.stdout, /\[REUSED\] landing-baseline -> develop/);
  assert.doesNotMatch(r.stdout, /baseline-checkout/, "a REUSED baseline is not a fact this run established — nothing to hand off");
  assert.match(r.stdout, /\[CREATED\] doc-branch -> author/);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "author");
  assert.equal(git(dir, ["rev-parse", "author"]), beforeDevelop, "still created at the baseline tip");
  assert.equal(git(dir, ["rev-parse", "develop"]), beforeDevelop);
  assert.equal(beforeHead, beforeDevelop, "premise: the fixture started ON develop");
});

test("AC3: the entry is idempotent — a second run on the same repo changes nothing", () => {
  const dir = freshMainRepo("handoff-ac3");
  const first = runQuayInit([...HANDOFF_ARGS, "--root", dir], dir);
  assert.equal(first.exitCode, 0, first.stderr);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "author", "premise: run 1 landed on the doc branch");

  const refs = refsOf(dir);
  const head = git(dir, ["rev-parse", "HEAD"]);
  const status = git(dir, ["status", "--porcelain"]);

  // No state is cleaned between the runs — that is the point of the AC.
  const second = runQuayInit([...HANDOFF_ARGS, "--root", dir], dir);

  assert.equal(second.exitCode, 0, `⛔ the second run must not error: ${second.stderr}`);
  assert.match(second.stdout, /\[REUSED\] landing-baseline -> develop/);
  assert.doesNotMatch(second.stdout, /baseline-checkout/, "nothing was established this run ⇒ nothing to hand off");
  assert.doesNotMatch(second.stdout, /\[CREATED\] doc-branch/, "⛔ no second creation");
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "author", "the checkout stays on the doc branch");
  assert.equal(refsOf(dir), refs, "⛔ no branch created, renamed or re-pointed");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), head);
  assert.equal(git(dir, ["status", "--porcelain"]), status, "⛔ and no file may change");
});

test("sibling (hard rule 5b): an ADOPTED baseline is handed off too — the same gap, the same fix", () => {
  // `adopted` leaves exactly the state `created` does (baseline re-pointed at the tip of the branch
  // the checkout is on) and produced the same measured symptom through the shipped entry: the
  // doc-branch bootstrap reported `[NOOP]` and never created the branch.
  const dir = thirdPartyShapedRepo();
  const mainTip = git(dir, ["rev-parse", "main"]);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "main", "premise: the checkout starts on main");

  const r = runQuayInit(["init", "--branch-model-only", "--adopt-branch-model", "--doc-branch-name", "author", "--root", dir], dir);

  assert.equal(r.exitCode, 0, r.stderr);
  assert.match(r.stdout, /\[ADOPTED\] landing-baseline -> develop/);
  assert.match(r.stdout, /\[SWITCHED\] baseline-checkout/);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "author");
  assert.equal(git(dir, ["rev-parse", "author"]), mainTip);
});

test("handoff predicate: `created`/`adopted` are handed off; `reused`/`blocked`/`unreadable` are not", () => {
  const report = (action) => ({
    ok: action !== "blocked",
    skipped: false,
    defaultBranch: "main",
    entries: [{ role: "landing-baseline", ref: "develop", action, sha: "0".repeat(40), backupRef: null, detail: "" }],
    remedy: null,
  });
  assert.equal(landingBaselineEstablishedNow(report("created")), true);
  assert.equal(landingBaselineEstablishedNow(report("adopted")), true);
  // `reused` is the common case (scenario ①/②) and the one `--branch-model-only` must stay
  // byte-identical on: the ref predates this run, so the checkout's position is the operator's own.
  assert.equal(landingBaselineEstablishedNow(report("reused")), false);
  assert.equal(landingBaselineEstablishedNow(report("blocked")), false);
  assert.equal(landingBaselineEstablishedNow(report("unreadable")), false);
  // The SKIPPED report carries no entries at all — not a handoff either (缺值 ≠ 为真).
  assert.equal(landingBaselineEstablishedNow({ ok: true, skipped: true, defaultBranch: null, entries: [], remedy: null }), false);
});

test("the handoff is METADATA-ONLY: a `develop` that is not the checked-out commit is left alone", () => {
  const dir = freshMainRepo("handoff-guard");
  fs.writeFileSync(path.join(dir, "b.txt"), "2\n");
  commit(dir, "a second commit on main");
  git(dir, ["branch", "develop", "main~1"]); // exists, but one commit BEHIND the checkout
  const headBefore = git(dir, ["rev-parse", "HEAD"]);

  const r = moveCheckoutOntoLandingBaseline(dir);

  assert.equal(r.action, "not-evaluated", "switching here would change the working tree — not this step's job");
  assert.equal(r.notEvaluated, true);
  assert.equal(r.ok, true, "a withheld verdict is NOT a failure (hard rule 3b)");
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "main");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), headBefore);
});

test("the handoff switches when `develop` IS the checked-out commit — and no-ops when already there", () => {
  const dir = freshMainRepo("handoff-switch");
  const tip = git(dir, ["rev-parse", "main"]);
  git(dir, ["branch", "develop"]);

  const r = moveCheckoutOntoLandingBaseline(dir);
  assert.equal(r.action, "switched");
  assert.equal(r.ok, true);
  assert.equal(r.from, "main");
  assert.equal(r.to, "develop");
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "develop");
  assert.equal(git(dir, ["rev-parse", "HEAD"]), tip, "zero tree change — both point at the same commit");

  const again = moveCheckoutOntoLandingBaseline(dir);
  assert.equal(again.action, "already-on-baseline");
  assert.equal(again.ok, true);
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "develop");
});

test("the handoff withholds its verdict on a detached HEAD (never 'already there')", () => {
  const dir = freshMainRepo("handoff-detached");
  git(dir, ["branch", "develop"]);
  git(dir, ["checkout", "-q", "--detach", "main"]);

  const r = moveCheckoutOntoLandingBaseline(dir);

  assert.equal(r.action, "not-evaluated");
  assert.equal(r.notEvaluated, true);
  assert.equal(r.from, null, "a detached HEAD has no branch position to report");
  assert.equal(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), "HEAD");
});

test("the [FAILED] baseline-checkout marker no longer has a SECOND parser (the cross-file contract is retired)", () => {
  // WHAT THIS USED TO PIN: the shipped shell entry matched the marker LITERALLY (`case "$bm_out" in
  // *"[FAILED] baseline-checkout"*)`), so the two spellings were one contract across two files, and a
  // rename on either side would silently fall through to the entry's "cannot judge the branch model"
  // arm (exit 3 naming the wrong cause).
  //
  // gap-quay-init-sh-becomes-a-shim-over-bin-quay-init-and-callers-switch retired that arm: the entry
  // is a ≤40-line shim, the handoff runs INSIDE `runInit`, and its verdict is a typed value
  // (`doc-branch-blocked` + `failureReason`) rather than a token the shell greps for. The marker is
  // still emitted (operators read it), but nothing parses it — so a rename can no longer desync a
  // consumer. The falsifiable half: if a `case` arm on that token comes back to the shipped entry,
  // this goes red.
  const failed = formatBaselineCheckoutReport({
    action: "failed",
    ok: false,
    notEvaluated: false,
    from: "main",
    to: "develop",
    detail: "boom",
  });
  assert.match(failed, /\[FAILED\] baseline-checkout/, "the marker itself is unchanged");
  const sh = fs.readFileSync(SHIPPED_INIT, "utf8");
  assert.doesNotMatch(sh, /\[FAILED\] baseline-checkout/, "the shim must not parse the marker — the verdict is a typed value now");
  assert.doesNotMatch(sh, /\[BLOCKED\] landing-baseline/, "same for the baseline verdict");
});

// ── GOAL BRANCH role (SPEC-goal-branch-2026-10-03.md §4.1/§4.2) ───────────────────────────────────
// The goal-branch primitives are the AC2 carrier for gap-goal-branch-data-model-and-lifecycle: the
// create function forks `goal/<id>` from the CURRENT develop tip and is idempotent; the discard
// function removes it. The store's ONE call site of each is exercised in goal-store.test.mjs — this
// file tests the primitives directly, in a hermetic repo.
import {
  ensureGoalBranch,
  discardGoalBranch,
  goalBranchName,
  goalBranchRefExists,
  goalBranchTip,
  goalIdFromBranchToken,
} from "../src/core/branch-model.ts";

test("goal branch — name is DERIVED (goal/<id>) and the token parser accepts only GOAL-<3+digits>", () => {
  assert.equal(goalBranchName("GOAL-901"), "goal/GOAL-901");
  assert.equal(goalIdFromBranchToken("goal/GOAL-901"), "GOAL-901");
  assert.equal(goalIdFromBranchToken("goal/GOAL-9"), null, "fewer than 3 digits is not the vocabulary");
  assert.equal(goalIdFromBranchToken("author"), null);
  assert.equal(goalIdFromBranchToken("goal/AC-901"), null);
});

test("goal branch — create forks the CURRENT develop tip, is idempotent, and discard removes it", () => {
  const dir = newRepo("goal-branch");
  fs.writeFileSync(path.join(dir, "f.txt"), "x");
  commit(dir, "seed");
  git(dir, ["branch", "develop"]);
  const base = git(dir, ["rev-parse", "develop"]);

  assert.equal(goalBranchRefExists(dir, "GOAL-901"), false);
  assert.equal(goalBranchTip(dir, "GOAL-901"), null);

  const created = ensureGoalBranch(dir, "GOAL-901");
  assert.equal(created.action, "created");
  assert.equal(created.sha, base);
  assert.equal(git(dir, ["rev-parse", "goal/GOAL-901"]), base, "forked from the develop tip");

  // Idempotent: a second call reuses the ref and NEVER re-points it (a re-point would throw away
  // landed work on the branch).
  const reused = ensureGoalBranch(dir, "GOAL-901");
  assert.equal(reused.action, "reused");
  assert.equal(reused.sha, base);
  assert.equal(git(dir, ["rev-parse", "goal/GOAL-901"]), base);

  assert.equal(goalBranchRefExists(dir, "GOAL-901"), true);
  assert.equal(goalBranchTip(dir, "GOAL-901"), base);

  const del = discardGoalBranch(dir, "GOAL-901");
  assert.equal(del.removed, true);
  assert.equal(del.tipSha, base, "the discarded tip is returned — the rescue handle for the statusLog");
  assert.equal(goalBranchRefExists(dir, "GOAL-901"), false);

  const again = discardGoalBranch(dir, "GOAL-901");
  assert.equal(again.removed, false, "discarding an absent branch is a NORMAL no-op, not an error");
  assert.equal(again.tipSha, null);
});

test("goal branch — a repo with no resolvable develop withholds the verdict, never forks from HEAD", () => {
  const dir = newRepo("goal-branch-nodev");
  fs.writeFileSync(path.join(dir, "f.txt"), "x");
  commit(dir, "seed"); // no `develop` branch exists
  const r = ensureGoalBranch(dir, "GOAL-903");
  assert.equal(r.action, "unreadable", "⛔ not 'blocked' — the input could not be read, not a refusal");
  assert.equal(r.ok, true);
  assert.equal(r.notEvaluated, true);
  assert.equal(goalBranchRefExists(dir, "GOAL-903"), false, "nothing was created");
});

// ── the STANDING doc-branch invariant check ─────────────────────────────────────────────────────
// (gap-quay-init-declined-auto-commit-leaves-doc-branch-unenforced)
//
// The gap: a non-interactive init on a 0-commit repository DECLINES its auto-commit, so it cannot
// create (or re-judge) the doc branch; if the FIRST commit is then created by an EXTERNAL process,
// nothing ever judges the checkout again and the main branch stays on the landing baseline for good.
// These tests pin the READ-ONLY checker that answers that question on demand — and, above all, that
// it can return a NON-violated reading at all (a checker that always says VIOLATED proves nothing).
// ---------------------------------------------------------------------------------------------

/** A repo whose main checkout sits on `develop` with `commits` commits (0 = unborn). */
function developCheckoutRepo(tag, { commits = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `quay-inv-${tag}-`));
  TMP_DIRS.push(dir);
  git(dir, ["init", "-q", "-b", "develop"]);
  git(dir, ["config", "user.name", "inv-test"]);
  git(dir, ["config", "user.email", "inv@example.com"]);
  for (let i = 1; i <= commits; i++) {
    fs.writeFileSync(path.join(dir, `c${i}.txt`), `${i}\n`);
    commit(dir, `c${i}`);
  }
  return dir;
}

/** Write a minimal but REAL config carrying the task's fixture key (`loop.fork_baseline: develop`). */
function writeLoopConfig(dir) {
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".quay", "config.yml"), "loop:\n  fork_baseline: develop\n");
}

test("AC1 (checker): main checkout on `develop`, 1 commit, no doc branch ⇒ VIOLATED with a runnable remedy", () => {
  const dir = developCheckoutRepo("ac1-violated");
  writeLoopConfig(dir);
  // Premise, measured rather than assumed: the repository DOES have a commit and no doc branch.
  assert.equal(git(dir, ["rev-list", "--count", "HEAD"]), "1");
  assert.equal(git(dir, ["branch", "--list", "author"]), "");

  const r = checkDocBranchInvariant(dir, { name: "author" });
  assert.equal(r.state, "violated");
  assert.equal(r.ok, false, "a violation is NOT ok");
  assert.equal(r.notEvaluated, false);
  assert.equal(r.reason, "on-baseline-no-doc-branch");
  assert.equal(r.checkedOut, "develop");
  assert.equal(r.docBranchSha, null);
  assert.match(r.remedy, /quay init --doc-branch-name author/, "the single-command remedy names the real flag");
  // The rendered line is machine-readable: marker + enumerated reason, not prose to be parsed.
  assert.match(formatDocBranchInvariantReport(r), /^doc-branch-invariant: VIOLATED \(reason: on-baseline-no-doc-branch\)/);
  assert.match(formatDocBranchInvariantReport(r), /doc-branch invariant is violated/);
});

test("AC1 (CLI): the check verb exits 1 while violated, then 0 after the remedy — and mutates NOTHING itself", () => {
  const dir = developCheckoutRepo("ac1-cli");
  writeLoopConfig(dir);

  const before = runQuayInit(["init", "--check-doc-branch", "--root", dir], dir);
  assert.equal(before.exitCode, 1, `a violated invariant must be a non-zero exit:\n${before.stdout}${before.stderr}`);
  assert.match(before.stdout, /doc-branch-invariant: VIOLATED/);
  // ⛔ A CHECK is read-only: no branch appeared, the checkout did not move, no file was written.
  assert.equal(git(dir, ["branch", "--list", "author"]), "", "the check must not create the doc branch");
  assert.equal(git(dir, ["symbolic-ref", "--short", "HEAD"]), "develop", "the check must not move HEAD");
  assert.equal(fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8"), "loop:\n  fork_baseline: develop\n");

  // The remedy the task names: `git checkout -b author` on the same checkout.
  git(dir, ["checkout", "-q", "-b", "author"]);
  const after = runQuayInit(["init", "--check-doc-branch", "--root", dir], dir);
  assert.equal(after.exitCode, 0, `the same checker must now report ok:\n${after.stdout}${after.stderr}`);
  assert.match(after.stdout, /doc-branch-invariant: SATISFIED/);
});

test("AC1 (remedy via init): `quay init --doc-branch-name author` flips VIOLATED ⇒ SATISFIED", () => {
  const dir = developCheckoutRepo("ac1-init-remedy");
  writeLoopConfig(dir);
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "test.sh"), "#!/bin/bash\necho test\n");
  assert.equal(checkDocBranchInvariant(dir, { name: "author" }).state, "violated", "fixture premise");

  const init = runQuayInit(["init", "--root", dir, "--doc-branch-name", "author", "--auto-commit-skip"], dir);
  assert.equal(init.exitCode, 0, `${init.stdout}${init.stderr}`);
  assert.equal(git(dir, ["symbolic-ref", "--short", "HEAD"]), "author", "the remedy moved the checkout");
  assert.equal(checkDocBranchInvariant(dir, { name: "author" }).state, "satisfied");
});

test("AC2 (negative control): main checkout already on the doc branch ⇒ SATISFIED / exit 0", () => {
  const dir = developCheckoutRepo("ac2-ok");
  git(dir, ["checkout", "-q", "-b", "author"]);
  const r = checkDocBranchInvariant(dir, { name: "author" });
  assert.equal(r.state, "satisfied");
  assert.equal(r.ok, true);
  assert.equal(r.notEvaluated, false);
  assert.equal(r.reason, "not-on-baseline");
  assert.equal(r.remedy, null, "an invariant that holds needs no remedy");

  const cli = runQuayInit(["init", "--check-doc-branch", "--root", dir], dir);
  assert.equal(cli.exitCode, 0, `the negative control must be able to read OK:\n${cli.stdout}${cli.stderr}`);
  assert.match(cli.stdout, /doc-branch-invariant: SATISFIED/);
});

test("PENDING: on `develop` with ZERO commits the verdict is pending — not satisfied, not violated", () => {
  const dir = developCheckoutRepo("pending", { commits: 0 });
  assert.throws(() => git(dir, ["rev-parse", "--verify", "HEAD"]), /./, "fixture: HEAD is unborn");

  const r = checkDocBranchInvariant(dir, { name: "author" });
  assert.equal(r.state, "pending");
  assert.equal(r.ok, true, "no commits is not a FAILURE (hard rule 3b)");
  assert.equal(r.notEvaluated, false);
  assert.equal(r.reason, "no-commits-yet");
  assert.match(r.remedy, /commit the laid-down workspace/);
  assert.match(formatDocBranchInvariantReport(r), /^doc-branch-invariant: PENDING/);
  assert.notEqual(r.state, "satisfied", "⛔ an unborn repo is NOT the invariant holding");
});

test("NOT-EVALUATED: detached HEAD, an absent name and a non-git dir each WITHHOLD the verdict", () => {
  const detached = developCheckoutRepo("detached");
  git(detached, ["checkout", "-q", "--detach"]);
  const d = checkDocBranchInvariant(detached, { name: "author" });
  assert.equal(d.state, "not-evaluated");
  assert.equal(d.reason, "detached-head");
  assert.equal(d.ok, true);
  assert.equal(d.notEvaluated, true, "a withheld verdict is its own state");

  const named = developCheckoutRepo("no-name");
  const n = checkDocBranchInvariant(named, { name: "" });
  assert.equal(n.state, "not-evaluated");
  assert.equal(n.reason, "no-doc-branch-name");
  assert.equal(n.ok, true);

  const plain = fs.mkdtempSync(path.join(os.tmpdir(), "quay-inv-plain-"));
  TMP_DIRS.push(plain);
  const p = checkDocBranchInvariant(plain, { name: "author" });
  assert.equal(p.state, "not-evaluated");
  assert.equal(p.reason, "not-a-git-worktree");
  assert.equal(p.ok, true, "unreadable input is never a violation and never a pass");
});

test("the doc branch EXISTS but the checkout sits on `develop` ⇒ still VIOLATED, reason names which case", () => {
  // Related branch: switching to it repairs the invariant (the branch is never renamed or re-pointed).
  const related = developCheckoutRepo("elsewhere");
  git(related, ["branch", "docwork"]);
  const r = checkDocBranchInvariant(related, { name: "docwork" });
  assert.equal(r.state, "violated");
  assert.equal(r.reason, "on-baseline-doc-branch-elsewhere");
  assert.notEqual(r.docBranchSha, null);

  // Unrelated branch: a NAME COLLISION, and the remedy carries the adoption decision explicitly.
  const collision = developCheckoutRepo("collision");
  git(collision, ["checkout", "-q", "--orphan", "docwork"]);
  fs.writeFileSync(path.join(collision, "foreign.txt"), "x\n");
  commit(collision, "foreign line");
  git(collision, ["checkout", "-q", "develop"]);
  // `--orphan` + commit left the index empty on the way back; restore the tree state is unnecessary —
  // only the ref topology matters for this judgment.
  const c = checkDocBranchInvariant(collision, { name: "docwork" });
  assert.equal(c.state, "violated");
  assert.equal(c.reason, "on-baseline-doc-branch-collision");
  assert.match(c.remedy, /--adopt-branch-model/, "a collision must not be repaired by silently re-pointing");
});

test("the check is IDEMPOTENT and read-only — two runs on the same repo produce the same reading", () => {
  const dir = developCheckoutRepo("idempotent");
  const first = checkDocBranchInvariant(dir, { name: "author" });
  const second = checkDocBranchInvariant(dir, { name: "author" });
  assert.deepEqual({ ...second }, { ...first });
  assert.equal(git(dir, ["branch", "--list", "author"]), "");
  assert.equal(git(dir, ["symbolic-ref", "--short", "HEAD"]), "develop");
});
