#!/usr/bin/env node
// ready-pool-apply-overhead-ab.test.mjs — the CONTROL ARMS for the A/B carrier generator
// (scripts/ready-pool-apply-overhead-ab.mjs).
//
// A reading is only worth something if it CAN take the false value. This file proves, arm by arm, that
// the generator's three self-reported quantities are measurements and not echo:
//
//   · THE SPAWN COUNTER is probed with a known number of invocations, and a counter that cannot write
//     its log exits NON-ZERO naming `仪器故障` — it does not quietly report 0 (硬规则 4 推论二).
//   · PARITY can come out NON-ZERO: an injected after-side judgment surface that differs from the
//     before side produces `mismatches > 0` AND a non-zero exit (a `mismatches` that is always 0 is not
//     a comparison).
//   · THE INPUT is a function of (task count, seed) and nothing else — the same pair reproduces the same
//     digest, a different seed changes it.
//   · The judgment surface counts only keys present on BOTH sides (`keys_compared` is never the length
//     of the key list).
//
// The end-to-end arms run the generator on a deliberately SMALL store (24 files, one run per arm). They
// assert instrument behaviour, not the AC-995 thresholds — the thresholds are only meaningful on the
// full 3,582-file store, and pretending a 24-file store could carry them is exactly the fixture-satisfied
// "reading" this generator exists to avoid.
//
// Run: node --test scripts/ready-pool-apply-overhead-ab.test.mjs

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ArgvError,
  buildTaskStore,
  compareParity,
  median,
  medianIndex,
  parseArgs,
  spawnReading,
} from "./ready-pool-apply-overhead-ab.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "ready-pool-apply-overhead-ab.mjs");
const REPO_ROOT = path.resolve(path.dirname(SCRIPT), "..");
const tmpDirs = [];

function tmpDir(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}

after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

function runGenerator(argv) {
  return spawnSync(process.execPath, [SCRIPT, ...argv], { cwd: REPO_ROOT, encoding: "utf8", timeout: 900_000 });
}

describe("the input is a function of (task-count, seed) only", () => {
  it("writes exactly the requested number of task files", () => {
    const store = buildTaskStore({ taskCount: 120, seed: 7 });
    assert.equal(store.files.size, 120);
    assert.equal(store.statuses.total, 120);
  });

  it("reproduces the same digest from the same (count, seed) and a different one otherwise", () => {
    const a = buildTaskStore({ taskCount: 120, seed: 7 });
    const b = buildTaskStore({ taskCount: 120, seed: 7 });
    const c = buildTaskStore({ taskCount: 120, seed: 8 });
    assert.equal(a.digest, b.digest);
    assert.notEqual(a.digest, c.digest);
    assert.match(a.digest, /^sha256:[0-9a-f]{64}$/);
  });

  it("holds the zero-promotion shape: one blocking todo dep, todo candidates waiting on it", () => {
    const store = buildTaskStore({ taskCount: 120, seed: 7 });
    const todoWithDep = [...store.files.entries()].filter(([, body]) => /depends_on: \["ab-dep-blocking"\]/.test(body));
    assert.ok(todoWithDep.length > 0, "the todo candidates must wait on a dependency that is still todo");
    assert.equal(store.statuses.done + store.statuses.ready + store.statuses.todo, 120);
  });
});

describe("parity compares what is actually on both sides", () => {
  const surface = () => ({ pool: 3, floor: 2, deficit: 0, dispatchable_disjoint: 3, criterion_met: true, landing_blocked: false, excluded: [], promotions: [] });

  it("reports zero mismatches on identical surfaces", () => {
    const p = compareParity(surface(), surface());
    assert.equal(p.mismatches, 0);
    assert.equal(p.keys_compared, 8);
  });

  it("CAN report a mismatch — a differing pool is not silently equal", () => {
    const after = surface();
    after.pool = 999;
    const p = compareParity(surface(), after);
    assert.equal(p.mismatches, 1);
    assert.equal(p.keys.pool.equal, false);
    assert.equal(p.keys.pool.before, 3);
    assert.equal(p.keys.pool.after, 999);
  });

  it("does not count a key that only one side carries", () => {
    const after = surface();
    delete after.promotions;
    const p = compareParity(surface(), after);
    assert.equal(p.keys_compared, 7);
    assert.deepEqual(p.missing_keys, [{ key: "promotions", before: true, after: false }]);
    assert.equal(p.mismatches, 0);
  });

  it("does not count a key missing from BOTH sides (a hardcoded width is not a comparison)", () => {
    const before = surface();
    const after = surface();
    delete before.excluded;
    delete after.excluded;
    const p = compareParity(before, after);
    assert.equal(p.keys_compared, 7);
    assert.deepEqual(p.missing_keys, [{ key: "excluded", before: false, after: false }]);
  });
});

describe("spawn bookkeeping over the shim log", () => {
  it("counts spawns, per-path `show` duplication and the batch reader", () => {
    const reading = spawnReading([
      "-C /s rev-parse develop",
      "-C /s cat-file --batch",
      "-C /s show develop:tasks/a.md",
      "-C /s show develop:tasks/a.md",
      "-C /s show author:tasks/a.md",
      "-C /s branch --show-current",
    ]);
    assert.equal(reading.gitSpawns, 6);
    assert.equal(reading.gitShowCalls, 3);
    assert.equal(reading.maxDupShowPerPath, 3);
    assert.equal(reading.catFileBatch, true);
  });

  it("does not mistake `branch --show-current` for a `show` subcommand", () => {
    const reading = spawnReading(["-C /s branch --show-current"]);
    assert.equal(reading.gitShowCalls, 0);
    assert.equal(reading.maxDupShowPerPath, 0);
    assert.equal(reading.catFileBatch, false);
  });

  it("takes the median of an even and an odd series without inventing a run", () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 3, 2]), 2.5);
    assert.equal(medianIndex([900, 1100, 1000]), 2);
  });
});

describe("argv is fail-closed", () => {
  it("refuses to run without --before-rev (no built-in default can go stale)", () => {
    assert.throws(() => parseArgs(["--task-count", "24"]), ArgvError);
  });

  it("refuses an unknown flag", () => {
    assert.throws(() => parseArgs(["--before-rev", "HEAD~1", "--nope"]), ArgvError);
  });

  it("refuses an injected after-side surface aimed at the production carrier path", () => {
    assert.throws(() => parseArgs(["--before-rev", "HEAD~1", "--inject-after-json", "/tmp/x.json"]), ArgvError);
  });
});

describe("end to end: the instrument can fail loudly (AC3) and parity can take false (AC4)", () => {
  // The commit BEFORE the zero-promotion short-circuit landed (d8f64415f "perf(ready-pool): …"). A
  // symbolic `develop^` would NOT do: the fix is already several commits back on develop, so both arms
  // would run the post-fix code and the pre-fix spawn mass this control depends on would be absent.
  const beforeRev = "d8f64415f^";
  const runs = "1";
  const taskCount = "24";

  it("reports a probed counter equal to the known invocation count (AC3, positive arm)", () => {
    const out = path.join(tmpDir("rp-ab-pos-"), "carrier.json");
    const r = runGenerator(["--task-count", taskCount, "--before-rev", beforeRev, "--after-rev", "develop", "--runs", runs, "--out", out]);
    assert.equal(r.status, 0, `generator failed: ${r.stderr}`);
    const carrier = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.equal(carrier.input.task_files, 24);
    assert.equal(carrier.harness.shim.probe_invocations, carrier.harness.shim.counted);
    assert.ok(carrier.harness.shim.counted > 0, "a counter that reads 0 across the probe is an instrument fault, not a reading");
    assert.equal(carrier.harness.shim.ok, true);
    // The measured arms are real spawn counts, recorded per run — not a constant.
    assert.deepEqual(Object.keys(carrier.before).includes("git_spawns_runs"), true);
    assert.ok(carrier.before.git_spawns > carrier.after.git_spawns, `expected the pre-fix arm to spawn more: ${carrier.before.git_spawns} vs ${carrier.after.git_spawns}`);
  });

  it("exits non-zero naming 仪器故障 when the spawn log cannot be written (AC3, negative arm)", () => {
    const ro = tmpDir("rp-ab-ro-");
    const logPath = path.join(ro, "probe.log");
    fs.chmodSync(ro, 0o500); // no write permission for the invoking user
    try {
      const r = runGenerator(["--task-count", taskCount, "--before-rev", beforeRev, "--after-rev", "develop", "--runs", runs, "--out", path.join(ro, "carrier.json"), "--shim-log", logPath]);
      assert.notEqual(r.status, 0, "an un-writable counter log must not exit 0");
      assert.match(r.stderr, /仪器故障/);
      assert.match(r.stderr, /instrument|cannot/i);
    } finally {
      fs.chmodSync(ro, 0o700);
    }
  });

  it("exits non-zero with mismatches > 0 when the after-side surface differs (AC4, positive control)", () => {
    const dir = tmpDir("rp-ab-inject-");
    const out = path.join(dir, "carrier.json");
    const injected = path.join(dir, "after.json");
    fs.writeFileSync(injected, `${JSON.stringify({ pool: 999, floor: 2, deficit: 0, dispatchable_disjoint: 3, criterion_met: true, landing_blocked: false, excluded: [], promotions: [] }, null, 2)}\n`);
    const r = runGenerator(["--task-count", taskCount, "--before-rev", beforeRev, "--after-rev", "develop", "--runs", runs, "--out", out, "--inject-after-json", injected]);
    assert.notEqual(r.status, 0, "a divergent judgment surface must exit non-zero");
    const carrier = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.ok(carrier.parity.mismatches > 0, `expected a positive mismatch count, got ${carrier.parity.mismatches}`);
    // The injected carrier is MARKED — a fixture-satisfied surface can never be read as a measurement.
    assert.equal(carrier.parity.injected, true);
    assert.equal(carrier.parity.injected_from, injected);
  });

  it("writes no carrier at all when the two revisions are the same tree", () => {
    const out = path.join(tmpDir("rp-ab-same-"), "carrier.json");
    const r = runGenerator(["--task-count", taskCount, "--before-rev", "develop", "--after-rev", "develop", "--runs", runs, "--out", out]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /same commit/i);
    assert.equal(fs.existsSync(out), false, "a refused A/B must not leave a carrier behind");
  });
});
