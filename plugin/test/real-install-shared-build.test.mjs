// @test-group engine
// Regression for gap-driver-activation-fast-safety fan-in: the shared packed-tarball helper must
// create its scratch worktree on a branch, because package.sh's version stamp rejects detached HEAD.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureSharedPackedTarball } from "./helpers/real-install-shared-build.mjs";

function git(root, ...args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

test("shared packed tarball builds on a named branch and is reused", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "real-install-pack-branch-"));
  const cache = path.join(root, "cache");
  const previousCache = process.env.QUAY_TEST_SHARED_BUILD_CACHE;
  process.env.QUAY_TEST_SHARED_BUILD_CACHE = cache;
  t.after(() => {
    if (previousCache === undefined) delete process.env.QUAY_TEST_SHARED_BUILD_CACHE;
    else process.env.QUAY_TEST_SHARED_BUILD_CACHE = previousCache;
    fs.rmSync(root, { recursive: true, force: true });
  });

  git(root, "init", "-q");
  git(root, "config", "user.name", "test");
  git(root, "config", "user.email", "test@example.invalid");
  const pkg = path.join(root, "packages", "quay");
  const scripts = path.join(pkg, "scripts");
  fs.mkdirSync(scripts, { recursive: true });
  fs.writeFileSync(path.join(scripts, "package.sh"), [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    'branch=$(git branch --show-current)',
    '[[ -n "$branch" ]] || { echo "STAMP-VERSION: detached HEAD" >&2; exit 3; }',
    'printf "%s\\n" "$branch" > quay-fixture.tgz',
    "",
  ].join("\n"));
  git(root, "add", "packages/quay/scripts/package.sh");
  git(root, "commit", "-qm", "fixture");

  const first = ensureSharedPackedTarball({ repoRoot: root });
  assert.equal(first.evaluated, true, `branch-backed package build should evaluate: ${JSON.stringify(first)}`);
  assert.equal(first.cacheHit, false, "first request performs one real package.sh invocation");
  assert.match(fs.readFileSync(first.tgzPath, "utf8"), /^shared-package-/,
    "package.sh observes a named scratch branch rather than detached HEAD");

  const second = ensureSharedPackedTarball({ repoRoot: root });
  assert.equal(second.evaluated, true);
  assert.equal(second.cacheHit, true, "same tree reuses the completed packed tarball");
  assert.equal(second.tgzPath, first.tgzPath);
  assert.deepEqual(git(root, "branch", "--list", "shared-package-*").split("\n").filter(Boolean), [],
    "scratch branch is removed after the worktree is cleaned up");
});
