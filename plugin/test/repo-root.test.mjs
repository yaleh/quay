// @test-group engine
// repo-root.test.mjs — the mainCheckoutRoot() order-independent main-checkout derivation
// (gap-main-checkout-root-derivation-recurs-three-sites). The main checkout is the PARENT of the
// repo's shared `.git` dir (`git rev-parse --git-common-dir`), NOT the first `git worktree list
// --porcelain` entry — that list's order is NOT guaranteed to place the main working tree first.
//
//   AC2 — mainCheckoutRoot resolves the main checkout from a linked worktree AND from the main
//         checkout itself; a non-git dir returns "" (fail-open, caller applies its fallback).
//   AC1/AC5 — the derivation is order-independent: under a git shim that flips the `worktree list`
//         block order (the honest equivalent — git 2.43's get_worktrees() always lists main first,
//         so the flip cannot be constructed in a real repo), mainCheckoutRoot still returns main.
//   AC3/AC4 — the three former first-line-parsing sites now delegate to the shared implementation
//         (runner-concurrency.ts + driver-runtime.ts import repo-root.ts; dispatch-worktree-setup.sh
//         sources repo-root.sh and its first-line awk is gone).
//   MIRROR — the Core half (`packages/quay/src/core/plugin-root.ts::mainCheckoutRoot`, which also
//         carries `isLinkedWorktreeRoot`) answers the same question with the same derivation; the
//         two are pinned to agree on ONE set of fixtures, and the RETIRED `worktrees[0]` arm is run
//         under a flipped list so the assertion is falsifiable (finding
//         `main-checkout-root-two-algorithms`).
//
// Run: node --test plugin/test/repo-root.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { mainCheckoutRoot } from "../scripts/repo-root.ts";
// The Core half of the same concept — pinned to agree with this file's derivation below (see the
// MIRROR PAIR section): semantic-dedup-scan finding `main-checkout-root-two-algorithms`.
import {
  mainCheckoutRoot as coreMainCheckoutRoot,
  isLinkedWorktreeRoot,
} from "../../packages/quay/src/core/plugin-root.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(__dirname, "..", "scripts");
/** <repo>/scripts — the repo-root scripts dir, NOT SCRIPTS_DIR (which is plugin/scripts). */
const REPO_SCRIPTS_DIR = path.resolve(__dirname, "..", "..", "scripts");

function git(cwd, args, opts = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" },
    ...opts,
  });
}

/** A real throwaway git repo: main checkout + one linked worktree. */
function makeGitWorktree() {
  const main = fs.mkdtempSync(path.join(os.tmpdir(), "mcr-main-"));
  const wt = path.join(os.tmpdir(), `mcr-wt-${path.basename(main)}`);
  fs.writeFileSync(path.join(main, "a.txt"), "hi\n");
  git(main, ["init", "-q"]);
  git(main, ["config", "user.email", "t@t"]);
  git(main, ["config", "user.name", "t"]);
  git(main, ["add", "-A"]);
  git(main, ["commit", "-qm", "init"]);
  git(main, ["worktree", "add", "-q", wt, "HEAD"]);
  return { main, wt };
}

// ── AC2 — resolves the main checkout from a linked worktree AND from the main checkout ──────────

test("AC2 — mainCheckoutRoot resolves the MAIN checkout from a linked worktree and from the main checkout", () => {
  const { main, wt } = makeGitWorktree();
  try {
    assert.equal(mainCheckoutRoot(wt), main, "from a linked worktree: parent of shared .git dir = main");
    assert.equal(mainCheckoutRoot(main), main, "from the main checkout: same path");
  } finally {
    git(main, ["worktree", "remove", "--force", wt], { stdio: "ignore" });
    fs.rmSync(main, { recursive: true, force: true });
  }
});

test("AC2 — a non-git dir returns \"\" (fail-open, the caller applies its own fallback)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcr-nogit-"));
  try {
    assert.equal(mainCheckoutRoot(dir), "", "non-git start dir must not throw, must return empty");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── AC1/AC5 — order-independent: a flipped `worktree list` order still resolves to main ──────────

test("AC1/AC5 — mainCheckoutRoot is order-independent (a flipped `worktree list` order still resolves to main)", () => {
  const { main, wt } = makeGitWorktree();
  const realGit = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const shimDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcr-shim-"));
  const shim = path.join(shimDir, "git");
  fs.writeFileSync(shim, `#!/usr/bin/env bash
prev=""
for a in "$@"; do
  [ "$prev" = "worktree" ] && [ "$a" = "list" ] && { is_wt_list=1; break; }
  prev="$a"
done
if [ "\${is_wt_list:-0}" = "1" ]; then
  ${realGit} "$@" | awk '/^worktree /{n++} {blocks[n]=blocks[n] $0 "\\n"} END{for(i=n;i>=1;i--) printf "%s", blocks[i]}'
  exit $?
fi
exec ${realGit} "$@"
`);
  fs.chmodSync(shim, 0o755);
  const savedPath = process.env.PATH;
  process.env.PATH = `${shimDir}:${savedPath}`;
  try {
    // Sanity: the shim actually flips the order (the first entry is now the linked worktree).
    const flipped = spawnSync(shim, ["-C", wt, "worktree", "list", "--porcelain"], { encoding: "utf8" }).stdout;
    const first = flipped.split("\n").find((l) => l.startsWith("worktree ")).slice("worktree ".length);
    assert.notEqual(first, main, "shim must list the linked worktree before the main checkout");
    // The order-independent derivation still resolves to main under the flipped order.
    assert.equal(mainCheckoutRoot(wt), main, "order-independent main derivation ignores the list order");
  } finally {
    process.env.PATH = savedPath;
    git(main, ["worktree", "remove", "--force", wt], { stdio: "ignore" });
    fs.rmSync(main, { recursive: true, force: true });
    fs.rmSync(shimDir, { recursive: true, force: true });
  }
});

// ── AC3/AC4 — the three former first-line-parsing sites delegate to the shared implementation ────

test("AC3/AC4 — the three former sites delegate to the shared mainCheckoutRoot (no private first-line parsing)", () => {
  for (const f of ["runner-concurrency.ts", "driver-runtime.ts"]) {
    assert.match(
      fs.readFileSync(path.join(SCRIPTS_DIR, f), "utf8"),
      /from ["']\.\/repo-root\.ts["']/,
      `${f} must import the shared repo-root.ts`,
    );
  }
  const setup = fs.readFileSync(path.join(SCRIPTS_DIR, "dispatch-worktree-setup.sh"), "utf8");
  assert.match(setup, /\. "\$\{SCRIPT_DIR\}\/repo-root\.sh"/, "setup must source repo-root.sh");
  assert.match(setup, /mainCheckoutRoot "\$\{worktree\}"/, "setup must call mainCheckoutRoot");
  assert.doesNotMatch(setup, /print \$2; exit/, "the first-line awk is deleted from setup");

  // The FOURTH site — scripts/worktree-include.sh — carried the identical first-line parsing and was
  // not enumerated here, so nothing noticed it (hard rule 5b: fixing one instance is not fixing the
  // principle). It was the most damaging of the four: there the early-exiting consumer's EPIPE killed
  // the whole script under `set -euo pipefail` (exit 141, 0 bytes, 0 files copied) for EVERY fresh
  // task worktree, not merely for a caller that ignored an empty result
  // (gap-worktree-include-pipefail-sigpipe-141-blocks-fresh-worktree-provisioning).
  const include = fs.readFileSync(path.join(REPO_SCRIPTS_DIR, "worktree-include.sh"), "utf8");
  assert.match(include, /\. "\$\{REPO_ROOT_SH\}"/, "worktree-include must source repo-root.sh");
  assert.match(include, /mainCheckoutRoot "\$WORKTREE"/, "worktree-include must call mainCheckoutRoot");
  assert.doesNotMatch(include, /print \$2; exit/, "the first-line awk must not come back to worktree-include");
});

// ── MIRROR PAIR — the Core half of the same concept ──────────────────────────────────────────────
//
// ONE concept, ONE derivation, TWO homes. `packages/quay/src/core/plugin-root.ts::mainCheckoutRoot`
// used to take `git worktree list --porcelain`'s FIRST entry as "the main checkout" while this file
// derived it from `--git-common-dir` — the two carried the same name and a different algorithm
// (semantic-dedup-scan finding `main-checkout-root-two-algorithms`, verdict
// `divergent-implementation`, runId `semantic-dedup-scan-1797348992009`).
//
// They cannot share an implementation: this file is laid into CONSUMER workspaces
// (packages/quay/src/init/provider-maintenance.ts) where no `packages/quay/src` tree exists, so it
// must stay standalone. The invariant is therefore pinned HERE, on one set of fixtures: both
// derivations answer the same way, and the retired arm still fails under a flipped list — so the
// assertion can go red rather than merely restating the implementation.

/** The RETIRED Core derivation, verbatim (`worktrees[0]` = "the main checkout", `slice(1)` = the
 *  linked ones) — kept only as this test's NEGATIVE CONTROL. */
function retiredFirstEntryDerivation(dir) {
  const out = execFileSync("git", ["-C", dir, "-c", "core.quotepath=false", "worktree", "list", "--porcelain"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const worktrees = out
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => path.resolve(l.slice("worktree ".length).trim()));
  if (worktrees.length < 2) return null;
  const main = worktrees[0];
  const real = path.resolve(dir);
  for (const w of worktrees.slice(1)) if (real === w || real.startsWith(w + path.sep)) return main;
  return null;
}

test("MIRROR — Core's mainCheckoutRoot and this file's agree on ONE set of fixtures", () => {
  const { main, wt } = makeGitWorktree();
  const mainReal = fs.realpathSync(main);
  const sub = path.join(wt, "packages", "quay", "src");
  try {
    fs.mkdirSync(sub, { recursive: true });
    assert.equal(mainCheckoutRoot(wt), mainReal, "plugin arm: linked worktree root → main");
    assert.equal(mainCheckoutRoot(sub), mainReal, "plugin arm: a worktree subdir → main");
    assert.equal(coreMainCheckoutRoot(wt), mainReal, "Core arm: linked worktree root → main");
    assert.equal(coreMainCheckoutRoot(sub), mainReal, "Core arm: a worktree subdir → main");
    assert.equal(isLinkedWorktreeRoot(wt), true, "Core: the worktree root IS a linked worktree root");
    assert.equal(isLinkedWorktreeRoot(sub), false, "Core: a worktree SUBDIR is not a worktree root");

    // The ONE intentional difference, asserted rather than left implicit: Core's copy also answers
    // "must I relocate?" — from the main checkout there is nothing to relocate, so it returns null
    // while this file's copy still reports where main is.
    assert.equal(mainCheckoutRoot(main), mainReal, "plugin arm: main checkout → itself");
    assert.equal(coreMainCheckoutRoot(main), null, "Core arm: main checkout → null (no relocation)");
    assert.equal(coreMainCheckoutRoot(path.join(main, "sub")), null, "Core arm: main-checkout subdir → null");
    assert.equal(isLinkedWorktreeRoot(main), false, "Core: the main checkout is not a linked worktree");
  } finally {
    git(main, ["worktree", "remove", "--force", wt], { stdio: "ignore" });
    fs.rmSync(main, { recursive: true, force: true });
  }
});

test("MIRROR — Core's derivation is order-independent; the RETIRED first-entry arm fails under a flipped list", () => {
  const { main, wt } = makeGitWorktree();
  const mainReal = fs.realpathSync(main);
  const realGit = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const shimDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcr-core-shim-"));
  const shim = path.join(shimDir, "git");
  fs.writeFileSync(shim, `#!/usr/bin/env bash
prev=""
for a in "$@"; do
  [ "$prev" = "worktree" ] && [ "$a" = "list" ] && { is_wt_list=1; break; }
  prev="$a"
done
if [ "\${is_wt_list:-0}" = "1" ]; then
  ${realGit} "$@" | awk '/^worktree /{n++} {blocks[n]=blocks[n] $0 "\\n"} END{for(i=n;i>=1;i--) printf "%s", blocks[i]}'
  exit $?
fi
exec ${realGit} "$@"
`);
  fs.chmodSync(shim, 0o755);
  const savedPath = process.env.PATH;
  process.env.PATH = `${shimDir}:${savedPath}`;
  try {
    // Sanity: the shim really flips the block order (the linked worktree is listed first).
    const flipped = spawnSync(shim, ["-C", wt, "worktree", "list", "--porcelain"], { encoding: "utf8" }).stdout;
    const first = flipped
      .split("\n")
      .find((l) => l.startsWith("worktree "))
      .slice("worktree ".length);
    assert.notEqual(first, main, "shim must list the linked worktree before the main checkout");

    // NEGATIVE CONTROL — the arm this change retired reads that flipped first entry as "main", finds
    // `wt` in the slice it treats as "the linked ones"… and misses it, so it reports "no relocation".
    // If the live arm ever falls back to a list-order read, this is the state it lands in.
    assert.equal(retiredFirstEntryDerivation(wt), null, "the retired first-entry arm must FAIL under the flip");
    assert.notEqual(retiredFirstEntryDerivation(main), main, "…and from the main checkout it must name the WRONG root");

    // The live derivation never consults that list.
    assert.equal(coreMainCheckoutRoot(wt), mainReal, "Core's --git-common-dir derivation ignores the list order");
    assert.equal(isLinkedWorktreeRoot(wt), true, "Core's linked-worktree predicate ignores the list order");
    assert.equal(mainCheckoutRoot(wt), mainReal, "and this file's copy still agrees");
  } finally {
    process.env.PATH = savedPath;
    git(main, ["worktree", "remove", "--force", wt], { stdio: "ignore" });
    fs.rmSync(main, { recursive: true, force: true });
    fs.rmSync(shimDir, { recursive: true, force: true });
  }
});
