// @test-group engine
// plugin/test/worktree-disposal.test.mjs — the shared worktree-disposal exit
// (tasks/gap-fan-in-cleanup-locked-worktree-falsifies-landed-round).
//
// WHY THIS FILE USES REAL GIT AND NOT A SEAM. The defect is a git BEHAVIOUR, not a quay convention:
// `git worktree remove --force` refuses a LOCKED worktree with exit 128 no matter how much the caller
// believes otherwise. A fixture that echoes the answer we want proves only that we can write the
// answer down (hard rule 4 推论三: a criterion satisfiable by a fixture proves production, not a
// reading). So every arm below builds a throwaway repository and locks the worktree for real.
//
// THE TWO ARMS THAT MATTER (AC1/AC2):
//   正臂 — locked in, unlock on  ⇒ removed:true (and the worktree leaves the registry).
//   负臂 — locked in, unlock off ⇒ remove exit 128 + `removed:false` + git's verbatim refusal.
// The negative arm is what makes the positive arm mean something: without it, `removed:true` could
// have come from anything.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { disposeWorktree, disposeWorktreeAsync, registeredWorktreePaths } from "../scripts/worktree-disposal.ts";

function git(cwd, args) {
  return spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
}

/** A throwaway repo with one commit, plus a linked worktree on `branch`. Real `git init` — no seam. */
function makeRepo(t, { branch = "task/wt-disp", locked = false, lockReason = "claude session wt-disp (pid 4242)" } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "quay-wt-disp-"));
  const root = path.join(base, "repo");
  const wt = path.join(base, "wt");
  fs.mkdirSync(root, { recursive: true });
  t.after(() => {
    fs.rmSync(base, { recursive: true, force: true });
  });
  assert.equal(git(root, ["init", "-q"]).status, 0, "git init");
  assert.equal(git(root, ["config", "user.email", "t@example.test"]).status, 0);
  assert.equal(git(root, ["config", "user.name", "t"]).status, 0);
  fs.writeFileSync(path.join(root, "f.txt"), "x\n");
  assert.equal(git(root, ["add", "f.txt"]).status, 0);
  assert.equal(git(root, ["commit", "-q", "-m", "init"]).status, 0);
  assert.equal(git(root, ["worktree", "add", "-q", "-b", branch, wt]).status, 0, "git worktree add");
  if (locked) {
    const lock = git(root, ["worktree", "lock", "--reason", lockReason, wt]);
    assert.equal(lock.status, 0, `git worktree lock (${lock.stderr.trim()})`);
    // Precondition, read from git itself: the worktree really is listed as locked.
    const listed = git(root, ["worktree", "list", "--porcelain"]).stdout;
    assert.match(listed, /^locked /m, "precondition: the worktree is registered as locked");
  }
  return { base, root, wt, branch };
}

test("AC1 正臂 — a HARNESS-LOCKED worktree is disposed of (removed:true), and it leaves the registry", (t) => {
  const { root, wt } = makeRepo(t, { locked: true });

  // Precondition (independent of the code under test): the OLD single-force call cannot do it.
  const blocked = git(root, ["worktree", "remove", "--force", wt]);
  assert.equal(blocked.status, 128, "precondition: single --force on a locked worktree exits 128");
  assert.match(blocked.stderr, /cannot remove a locked working tree/);
  assert.ok(registeredWorktreePaths(root).some((p) => path.resolve(p) === path.resolve(wt)), "still registered after the refusal");

  const disposal = disposeWorktree({ root, path: wt });
  assert.equal(disposal.removed, true, "disposeWorktree removes a locked worktree");
  assert.equal(disposal.unlock, "unlocked", "the unlock step is the one that was missing — it reports `unlocked`, not `not-locked`");
  assert.equal(disposal.absentAfterFailure, false, "removed on a clean exit, not via the already-absent arm");
  assert.ok(!registeredWorktreePaths(root).some((p) => path.resolve(p) === path.resolve(wt)), "the registry no longer names it");
  assert.equal(fs.existsSync(wt), false, "the directory is gone too");
});

test("AC2 负臂 — with the unlock step OFF the same input still exits 128 ⇒ removed:false + git's verbatim refusal", (t) => {
  const { root, wt } = makeRepo(t, { locked: true });

  // `unlock:false` alone is not enough to reproduce the OLD failure while `-f -f` is in play: `-f -f`
  // is git's documented override of the same lock. So the arm turns off BOTH the targeted step and the
  // blunt one (`force:1` = exactly the old single `--force`), which is what makes it a proof about the
  // unlock step rather than a proof about the flag count.
  const disposal = disposeWorktree({ root, path: wt, unlock: false, force: 1 });
  assert.equal(disposal.unlock, "skipped", "the unlock step was turned off, and says so (⛔ not folded into `not-locked`)");
  assert.equal(disposal.removeExit, 128, "the remove invocation really exited 128");
  assert.equal(disposal.removed, false, "removed:false — git refused");
  assert.match(disposal.removeStderr, /^fatal: cannot remove a locked working tree, lock reason: claude session wt-disp \(pid 4242\)/m, "verbatim git stderr is carried out");
  assert.equal(disposal.stillRegistered, true, "the registry reading agrees: it is still there");
  assert.ok(registeredWorktreePaths(root).some((p) => path.resolve(p) === path.resolve(wt)), "independent confirmation from git");
});

test("AC2 附读 — `-f -f` alone also overrides the lock (why the negative arm had to disable it too)", (t) => {
  const { root, wt } = makeRepo(t, { locked: true });
  const disposal = disposeWorktree({ root, path: wt, unlock: false });
  assert.equal(disposal.unlock, "skipped");
  assert.equal(disposal.removeExit, 0, "two --force flags override the lock with no unlock at all");
  assert.equal(disposal.removed, true);
});

test("the common case does not regress — an UNLOCKED worktree reads `not-locked` and is still removed", (t) => {
  const { root, wt } = makeRepo(t, { locked: false });
  const disposal = disposeWorktree({ root, path: wt });
  assert.equal(disposal.unlock, "not-locked", "git answered `is not locked`; that is the normal reading, not a failure");
  assert.match(disposal.unlockStderr, /is not locked/, "the ignorable exit≠0 still carries its reason (⛔ not silent)");
  assert.equal(disposal.removeExit, 0);
  assert.equal(disposal.removed, true);
});

test("branch step — `branch` drops the task branch after a successful removal, and stays quiet when omitted", (t) => {
  const withBranch = makeRepo(t, { locked: true, branch: "task/with-branch-step" });
  const disposal = disposeWorktree({ root: withBranch.root, path: withBranch.wt, branch: withBranch.branch });
  assert.equal(disposal.removed, true);
  assert.equal(disposal.branchDeleted, true, "the branch is gone");
  assert.notEqual(git(withBranch.root, ["rev-parse", "--verify", withBranch.branch]).status, 0, "`git rev-parse --verify task/…` no longer resolves");
  assert.equal(disposal.branch, withBranch.branch);

  const noBranch = makeRepo(t, { locked: true, branch: "task/no-branch-step" });
  const omitted = disposeWorktree({ root: noBranch.root, path: noBranch.wt });
  assert.equal(omitted.removed, true);
  assert.equal(omitted.branchDeleted, null, "no `branch` ⇒ the step was not attempted (null, ⛔ not false)");
  assert.equal(git(noBranch.root, ["rev-parse", "--verify", noBranch.branch]).status, 0, "and the branch is still there");
});

test("hard rule 3b — a root that is not a git repository yields removed:null, ⛔ never `true`", (t) => {
  const notRepo = fs.mkdtempSync(path.join(os.tmpdir(), "quay-wt-disp-nogit-"));
  t.after(() => fs.rmSync(notRepo, { recursive: true, force: true }));
  const disposal = disposeWorktree({ root: notRepo, path: path.join(notRepo, "wt") });
  assert.equal(disposal.removed, null, "could-not-ask is its own value, not a success");
  assert.equal(typeof disposal.reason, "string", "and it names why");
  assert.notEqual(disposal.removed, true);
});

test("an already-absent path is `removed:true` with absentAfterFailure — no false negative for a no-op", (t) => {
  const { root, wt } = makeRepo(t, { locked: true });
  assert.equal(git(root, ["worktree", "remove", "--force", "--force", wt]).status, 0);
  const disposal = disposeWorktree({ root, path: wt });
  assert.equal(disposal.removeExit, 128, "git says `is not a working tree` for a path it no longer knows");
  assert.equal(disposal.removed, true, "but the post-condition holds — the worktree is not registered");
  assert.equal(disposal.absentAfterFailure, true, "and the shape of how it held is recorded");
});

test("async twin — same steps, same judge (the resident loop must not block on spawnSync git)", async (t) => {
  const { root, wt, branch } = makeRepo(t, { locked: true });
  const disposal = await disposeWorktreeAsync({ root, path: wt, branch });
  assert.equal(disposal.removed, true);
  assert.equal(disposal.unlock, "unlocked");
  assert.equal(disposal.branchDeleted, true);
  assert.ok(!registeredWorktreePaths(root).some((p) => path.resolve(p) === path.resolve(wt)));

  // Negative arm parity: the async path classifies the refusal identically.
  const locked = makeRepo(t, { locked: true, branch: "task/async-neg" });
  const refused = await disposeWorktreeAsync({ root: locked.root, path: locked.wt, unlock: false, force: 1 });
  assert.equal(refused.removeExit, 128);
  assert.equal(refused.removed, false);
  assert.match(refused.removeStderr, /cannot remove a locked working tree/);
});
