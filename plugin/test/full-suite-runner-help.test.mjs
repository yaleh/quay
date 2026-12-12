// @test-group engine
// full-suite-runner-help.test.mjs — `--help` / unknown args must have NO side effects
// (tasks/gap-suite-evidence-report).
//
// THE DEFECT THIS PINS (measured 2026-12-06): the runner's entry block sliced argv and called
// `run(argv)` unconditionally, so a `--help` invocation provisioned a worktree, wrote `running` into
// .quay/full-suite-state.json and started a round (aborted — but the state file was overwritten).
//
// NEGATIVE CONTROLS (AC3): both invocations are spawned with an explicit `--root <tmp>` so a
// REGRESSED guard can only run inside the throwaway fixture (never the real checkout), and the test
// then asserts the two things that must not move:
//   · .quay/full-suite-state.json — byte content AND mtime unchanged;
//   · `git worktree list --porcelain` — unchanged.
// Plus: no `.quay/full-suite.log` appears (the runner opens the log before running a suite).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { parseRunnerCliArgs, runnerUsage } from "../scripts/full-suite-runner.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const RUNNER = path.join(REPO_ROOT, "plugin", "scripts", "full-suite-runner.ts");

const TMP_ROOTS = [];
after(() => {
  for (const root of TMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* best-effort */
    }
  }
});
function mkRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-help-"));
  TMP_ROOTS.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  return root;
}
function spawnRunner(args) {
  const res = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", RUNNER, ...args], {
    encoding: "utf8",
    // Keep the child from doing real work even if a guard regresses: the fixture root has no
    // scripts/test.sh, so the suite command fails immediately and never reaches the real repo.
    cwd: os.tmpdir(),
    timeout: 120_000,
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "", signal: res.signal };
}
function worktreeList() {
  return execFileSync("git", ["-C", REPO_ROOT, "worktree", "list", "--porcelain"], { encoding: "utf8" });
}
/** Snapshot the two negative-control surfaces before/after an invocation. */
function snapshot(root) {
  const stateFile = path.join(root, ".quay", "full-suite-state.json");
  return {
    stateFile,
    bytes: fs.readFileSync(stateFile, "utf8"),
    mtimeMs: fs.statSync(stateFile).mtimeMs,
    worktrees: worktreeList(),
    files: fs.readdirSync(path.join(root, ".quay")).sort(),
  };
}
function assertUntouched(before) {
  assert.equal(fs.readFileSync(before.stateFile, "utf8"), before.bytes, "state CONTENT changed");
  assert.equal(fs.statSync(before.stateFile).mtimeMs, before.mtimeMs, "state MTIME changed");
  assert.equal(worktreeList(), before.worktrees, "git worktree list changed");
  const afterFiles = fs.readdirSync(path.dirname(before.stateFile)).sort();
  assert.deepEqual(afterFiles, before.files, "a carrier file was created/removed in .quay");
  assert.ok(!afterFiles.includes("full-suite.log"), "the runner opened/created full-suite.log");
}

test("--help prints usage and exits 0 without starting anything", () => {
  const root = mkRoot();
  fs.writeFileSync(path.join(root, ".quay", "full-suite-state.json"), '{"state":"green","runId":"sentinel"}\n', "utf8");
  const before = snapshot(root);
  const r = spawnRunner(["--root", root, "--help"]);
  assert.equal(r.signal, null, "the runner was killed — it must exit on its own");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Usage:/);
  assert.match(r.stdout, /--help/);
  assertUntouched(before);
});

test("-h is an alias for --help (exit 0, no side effects)", () => {
  const root = mkRoot();
  fs.writeFileSync(path.join(root, ".quay", "full-suite-state.json"), '{"state":"green","runId":"sentinel"}\n', "utf8");
  const before = snapshot(root);
  const r = spawnRunner(["--root", root, "-h"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Usage:/);
  assertUntouched(before);
});

test("an unknown argument exits 2 without starting anything", () => {
  const root = mkRoot();
  fs.writeFileSync(path.join(root, ".quay", "full-suite-state.json"), '{"state":"green","runId":"sentinel"}\n', "utf8");
  const before = snapshot(root);
  const r = spawnRunner(["--root", root, "--definitely-not-a-flag"]);
  assert.equal(r.signal, null);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown argument '--definitely-not-a-flag'/);
  assert.match(r.stderr, /Usage:/);
  assertUntouched(before);
});

test("a value flag with no value exits 2 without starting anything", () => {
  const root = mkRoot();
  fs.writeFileSync(path.join(root, ".quay", "full-suite-state.json"), '{"state":"green","runId":"sentinel"}\n', "utf8");
  const before = snapshot(root);
  const r = spawnRunner(["--root", root, "--lane-count"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /missing value for --lane-count/);
  assertUntouched(before);
});

test("parseRunnerCliArgs: help wins over the whole argv, known flags run, unknown fails", () => {
  // Help is found BEFORE value consumption — `--root --help` must not swallow it as a root value.
  assert.deepEqual(parseRunnerCliArgs(["--help"]), { kind: "help" });
  assert.deepEqual(parseRunnerCliArgs(["-h"]), { kind: "help" });
  assert.deepEqual(parseRunnerCliArgs(["--root", "/tmp", "--help"]), { kind: "help" });
  assert.deepEqual(parseRunnerCliArgs(["--root", "/tmp", "--bogus"]), { kind: "error", message: "unknown argument '--bogus'" });
  assert.deepEqual(parseRunnerCliArgs(["--root"]), { kind: "error", message: "missing value for --root" });
  // The full surface every real caller uses (fan-in, suite-state-trigger, manual-full-suite.sh).
  assert.deepEqual(
    parseRunnerCliArgs([
      "--buckets", "some-task",
      "--root", "/tmp/wt",
      "--state-dir", "/tmp/.quay",
      "--runner", "inner",
      "--log-file", "/tmp/suite.log",
      "--run-id", "run-1",
      "--lane-count", "8",
      "--serial-concurrency", "4",
      "--lowconc-concurrency", "4",
      "--one-shot-worktree",
      "--no-systemd-run",
      "--sync",
    ]),
    { kind: "run" },
  );
  // A --command value is a single token; a `--help` inside it is part of that value, not the flag.
  assert.deepEqual(parseRunnerCliArgs(["--command", "bash x --help"]), { kind: "run" });
  assert.deepEqual(parseRunnerCliArgs([]), { kind: "run" });
  assert.match(runnerUsage(), /--help/);
  assert.match(runnerUsage(), /Unknown arguments exit 2/);
});
