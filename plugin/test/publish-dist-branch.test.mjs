// @test-group engine
// publish-dist-branch.test.mjs — AC2 of
// tasks/gap-ac271-dist-publish-scratch-branch-outlives-its-build: the DIST PUBLISHER's
// PREVENTION arm.
//
// THE DEFECT THIS CLOSES (measured 2026-11-01T01:44:21Z → 2026-12-04, 1537 consecutive AC-271
// fail readings): `plugin/scripts/publish-dist-branch.sh` deletes a same-named branch, builds an
// ORPHAN commit and force-updates `refs/heads/<--branch>`. Its `--branch` is a FREE parameter, so
// a caller that passes a release-shaped name writes a branch into the very namespace AC-271
// enumerates — and its own `cleanup()` removes only the throwaway WORKTREE, never the branch.
// The orphan has no tag and no merge base with the baseline, so `release-branch-janitor.ts`
// correctly finds no licence to delete it and leaves it in place: EVERY path that could have
// ended it declines, so the criterion stays red forever.
//
// The guard is not a new mechanism: `release-branch-finish.sh` already owns the DECLARED release
// model (`release.globs` / `release.baseline`) and the "is this name release-shaped?" predicate
// (its property 1). It gains a read-only `--assert-scratch-name` mode, and the publisher runs it
// BEFORE any side effect. Three controls here:
//   (1) a release-shaped scratch name is REFUSED — non-zero exit, a NAMED `CAUSE=`, and the
//       shared ref namespace is byte-identical before/after (a refusal that still created the
//       branch would be indistinguishable on an exit-code-only reading);
//   (2) the ONE legal release-shaped scratch form — `<declared-prefix>cut-preflight-artifact-<pid>`,
//       which `release-cut.mjs`'s shipped-set preflight really uses — is still ACCEPTED (a guard
//       that also refused this would break the release cut itself);
//   (3) the DEFAULT model applies when the project declares no `release:` section, so a project
//       that configures nothing still cannot publish into `release/*` / `release-*`.
//
// The fixture carries the REAL scripts (never re-implementations) and is a temp git repo; the real
// checkout is never touched (test-isolation contract). `--no-build` is passed on every run: the
// build is ~40 s, and the guard runs before it.
//
// Run: scripts/test.sh plugin/test/publish-dist-branch.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const PUBLISH = join(repoRoot, "plugin", "scripts", "publish-dist-branch.sh");
const FINISH = join(repoRoot, "plugin", "scripts", "release-branch-finish.sh");

function git(cwd, ...args) {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** The SAME enumeration AC-271 makes — the reading the guard must leave untouched. */
function releaseRefs(root) {
  return git(root, "for-each-ref", "--format=%(refname:short)", "refs/heads/release-*", "refs/heads/release/*")
    .stdout.split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}

function allHeadRefs(root) {
  return git(root, "for-each-ref", "--format=%(refname)", "refs/heads/").stdout;
}

/**
 * A disposable repo carrying the REAL publisher and the REAL finish carrier at the paths the
 * publisher resolves them from. `declareModel` writes the project's `release:` declaration;
 * without it the historical default model must apply.
 */
function makeRepo(prefix, declareModel) {
  const root = mkdtempSync(join(tmpdir(), `publish-dist-${prefix}-`));
  assert.equal(git(root, "init", "-q", "-b", "develop").status, 0);
  git(root, "config", "user.name", "test");
  git(root, "config", "user.email", "test@example.com");
  mkdirSync(join(root, "plugin", "scripts"), { recursive: true });
  copyFileSync(PUBLISH, join(root, "plugin", "scripts", "publish-dist-branch.sh"));
  copyFileSync(FINISH, join(root, "plugin", "scripts", "release-branch-finish.sh"));
  writeFileSync(join(root, "seed.txt"), "seed\n", "utf8");
  if (declareModel) {
    mkdirSync(join(root, ".quay"), { recursive: true });
    writeFileSync(
      join(root, ".quay", "config.yml"),
      "release:\n  line: master\n  baseline: develop\n  globs: [\"release/*\", \"release-*\"]\n  tag_prefix: \"v\"\n  advance: ci\n",
      "utf8",
    );
  }
  assert.equal(git(root, "add", "-A").status, 0);
  assert.equal(git(root, "commit", "-q", "-m", "seed").status, 0);
  return root;
}

function runPublish(root, branch) {
  const r = spawnSync("bash", [join(root, "plugin", "scripts", "publish-dist-branch.sh"), "--no-build", "--branch", branch], {
    cwd: root,
    encoding: "utf8",
  });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function cleanup(dir) {
  try { rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
}

/** The pre-build sanity failure the accepted arms reach — proof the guard let them THROUGH
 *  (⛔ not proof of "accepted" by the absence of an error, which a crash would also produce). */
const PAST_THE_GUARD = /refusing to publish an empty bundle/;

test("AC2: a release-shaped --branch is REFUSED with a named CAUSE and creates no ref", () => {
  const root = makeRepo("refused", true);
  try {
    const before = allHeadRefs(root);
    assert.deepEqual(releaseRefs(root), [], "fixture must start with an empty release namespace");

    const r = runPublish(root, "release/hotfix-probe");
    const out = `${r.stdout}\n${r.stderr}`;
    assert.notEqual(r.status, 0, `a release-shaped scratch branch must be refused:\n${out}`);
    assert.match(r.stderr, /CAUSE=publish-dist-branch-release-namespace-refused/);
    assert.match(r.stderr, /release\/hotfix-probe/);
    assert.equal(allHeadRefs(root), before, "a refusal must leave EVERY local ref byte-identical");
    assert.deepEqual(releaseRefs(root), [], "no release-named ref may exist after a refusal");
    assert.doesNotMatch(out, /orphan commit ready/, "nothing may be assembled or committed");
  } finally {
    cleanup(root);
  }
});

test("AC2: the mutable-dash release form is refused too (the criterion enumerates both globs)", () => {
  const root = makeRepo("refused-dash", true);
  try {
    const before = allHeadRefs(root);
    const r = runPublish(root, "release-hotfix-probe");
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /CAUSE=publish-dist-branch-release-namespace-refused/);
    assert.equal(allHeadRefs(root), before);
  } finally {
    cleanup(root);
  }
});

test("AC2: the cut's ONE legal scratch form <prefix>cut-preflight-artifact-<pid> still gets through", () => {
  const root = makeRepo("preflight", true);
  try {
    const before = allHeadRefs(root);
    const legal = `release/cut-preflight-artifact-${process.pid}`;
    const r = runPublish(root, legal);
    // ⛔ "accepted" is read from the step it REACHES, never from an empty stderr.
    assert.match(`${r.stdout}\n${r.stderr}`, PAST_THE_GUARD, "the legal preflight form must pass the guard");
    assert.doesNotMatch(r.stderr, /release-namespace-refused/);
    assert.equal(allHeadRefs(root), before, "the accepted arm fails later (no build) and creates no ref");
  } finally {
    cleanup(root);
  }
});

test("AC2: a non-release scratch name is unaffected (the guard is not a general name filter)", () => {
  const root = makeRepo("plain", true);
  try {
    const r = runPublish(root, "dist-plugin");
    assert.match(`${r.stdout}\n${r.stderr}`, PAST_THE_GUARD);
    assert.doesNotMatch(r.stderr, /release-namespace-refused/);
  } finally {
    cleanup(root);
  }
});

test("AC2: with NO declared release: section the historical default model still refuses release names", () => {
  const root = makeRepo("default-model", false);
  try {
    const r = runPublish(root, "release/hotfix-probe");
    assert.notEqual(r.status, 0, "a project that declares nothing must not thereby publish into release/*");
    assert.match(r.stderr, /CAUSE=publish-dist-branch-release-namespace-refused/);
    assert.deepEqual(releaseRefs(root), []);
  } finally {
    cleanup(root);
  }
});

test("AC2: an unreadable release: declaration refuses the run rather than guessing the namespace", () => {
  const root = makeRepo("unreadable", false);
  try {
    mkdirSync(join(root, ".quay"), { recursive: true });
    // A PRESENT `release:` section with no usable globs/baseline — the finish carrier's own
    // fail-closed shape (`CAUSE=release-model-unreadable`); "could not read what you declared"
    // must never be read as "you declared nothing" (hard rule 3b).
    writeFileSync(join(root, ".quay", "config.yml"), "release:\n  line: master\n", "utf8");
    const before = allHeadRefs(root);
    const r = runPublish(root, "release/hotfix-probe");
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /CAUSE=release-model-unreadable/);
    assert.equal(allHeadRefs(root), before);
  } finally {
    cleanup(root);
  }
});
