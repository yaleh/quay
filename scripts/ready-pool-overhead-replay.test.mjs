// ready-pool-overhead-replay.test.mjs — AC5 of
// tasks/gap-ac996-mechanism-readings-independent-replay.
//
// Every fixture is built under a PRIVATE `mkdtemp` dir; the test never reads or writes the
// repository root's `.quay/`. Two kinds of evidence are pinned here:
//   1. the READING SHAPES — duplicate `git show` collapsing, the `cat-file --batch` observation, and
//      the "counter outlet absent ⇒ NOT EVALUATED, never 0" rule;
//   2. the EXIT-CODE CONTRACT the ACs invoke — the validator names each tampered key (exit 1), an
//      unreadable carrier and a nonexistent sandbox root are NOT EVALUATED (exit 3), and one real
//      replay from a fresh sandbox satisfies the band (exit 0).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, spawnReading, collectReadings, judgeReadings } from "./ready-pool-overhead-replay.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, "ready-pool-overhead-replay.mjs");
const REPO_ROOT = path.resolve(HERE, "..");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "ac996-test-"));
}

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    timeout: 240_000,
    cwd: REPO_ROOT,
  });
}

function writeCarrier(dir, readings, name = "carrier.json") {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `${JSON.stringify({ schema: "quay.ac996-mechanism-readings-replay", readings }, null, 2)}\n`);
  return p;
}

const GOOD = {
  max_dup_git_show_per_path: 0,
  cat_file_batch_used: true,
  read_task_status_calls: 40,
};

test("parseArgs resolves paths and rejects unknown flags", () => {
  const dir = tmpDir();
  const opts = parseArgs(["--json", "--out", path.join(dir, "c.json"), "--sandbox-root", dir, "--validate", "--carrier", path.join(dir, "x.json")]);
  assert.equal(opts.json, true);
  assert.equal(opts.validate, true);
  assert.equal(opts.out, path.join(dir, "c.json"));
  assert.equal(opts.sandboxRoot, dir);
  assert.equal(opts.carrier, path.join(dir, "x.json"));
  assert.throws(() => parseArgs(["--nope"]), /unknown argument/);
  assert.throws(() => parseArgs(["--out"]), /requires a value/);
});

test("spawnReading groups duplicate show reads by TASK PATH and sees the batch call", () => {
  const log = [
    "-C /sandbox show abc123:tasks/gap-a.md",
    "-C /sandbox show def456:tasks/gap-a.md",
    "-C /sandbox show def456:tasks/gap-a.md",
    "-C /sandbox show abc123:tasks/gap-b.md",
    "-C /sandbox cat-file --batch",
    "-C /sandbox rev-parse --verify develop",
    "-C /sandbox rev-list --count develop..author",
  ].join("\n");
  const r = spawnReading(log);
  assert.equal(r.gitSpawns, 7);
  assert.equal(r.showCalls, 4);
  assert.equal(r.maxDupShowPerPath, 3, "the worst repeat is over the same tasks/<id>.md path, across refs");
  assert.equal(r.catFileBatch, true);
});

test("spawnReading reports a MEASURED absence (non-empty log, no batch, no show) as false/0", () => {
  const r = spawnReading("-C /sandbox rev-parse --verify develop\n-C /sandbox rev-list --count develop..author");
  assert.equal(r.gitSpawns, 2);
  assert.equal(r.showCalls, 0);
  assert.equal(r.maxDupShowPerPath, 0);
  assert.equal(r.catFileBatch, false, "false here is a reading of absence, not a missing value");
});

test("collectReadings refuses to substitute 0 when the status-read counter outlet is absent", () => {
  const spawn = { gitSpawns: 9, showCalls: 0, maxDupShowPerPath: 0, catFileBatch: true };
  const r = collectReadings({ spawn, cliJson: {} });
  assert.equal(r.evaluated, false);
  assert.match(r.reason, /git_read_stats\.calls/);
  assert.equal("readings" in r, false, "an unevaluated run must not carry zero-valued readings");
});

test("collectReadings refuses a zero-spawn log (the shim was not in effect)", () => {
  const r = collectReadings({
    spawn: { gitSpawns: 0, showCalls: 0, maxDupShowPerPath: 0, catFileBatch: false },
    cliJson: { git_read_stats: { calls: 40 } },
  });
  assert.equal(r.evaluated, false);
  assert.match(r.reason, /zero spawns/);
});

test("collectReadings returns the three readings from their independent surfaces", () => {
  const r = collectReadings({
    spawn: { gitSpawns: 12, showCalls: 0, maxDupShowPerPath: 0, catFileBatch: true },
    cliJson: { git_read_stats: { calls: 40, hits: 40, readSpawns: 0 } },
  });
  assert.deepEqual(r, { evaluated: true, readings: GOOD });
});

test("judgeReadings names each tampered key and passes a good one", () => {
  assert.equal(judgeReadings(GOOD).passed, true);

  const dup = judgeReadings({ ...GOOD, max_dup_git_show_per_path: 3 });
  assert.equal(dup.evaluated, true);
  assert.equal(dup.passed, false);
  assert.deepEqual(dup.failures.map((f) => f.key), ["readings.max_dup_git_show_per_path"]);

  const batch = judgeReadings({ ...GOOD, cat_file_batch_used: false });
  assert.equal(batch.passed, false);
  assert.deepEqual(batch.failures.map((f) => f.key), ["readings.cat_file_batch_used"]);

  const calls = judgeReadings({ ...GOOD, read_task_status_calls: 0 });
  assert.equal(calls.passed, false);
  assert.deepEqual(calls.failures.map((f) => f.key), ["readings.read_task_status_calls"]);
});

test("judgeReadings treats a missing reading as NOT EVALUATED, not as a failure or a pass", () => {
  const r = judgeReadings({ max_dup_git_show_per_path: 0, cat_file_batch_used: true });
  assert.equal(r.evaluated, false);
  assert.match(r.reason, /readings\.read_task_status_calls/);
  assert.equal(judgeReadings(null).evaluated, false);
});

test("validator: exit 0 on the good carrier, exit 1 + key on each tampered one, exit 3 when unreadable", () => {
  const dir = tmpDir();
  const good = writeCarrier(dir, GOOD, "good.json");
  const ok = runCli(["--validate", "--carrier", good, "--json"]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).passed, true);

  const tampered = [
    ["readings.max_dup_git_show_per_path", { ...GOOD, max_dup_git_show_per_path: 3 }],
    ["readings.cat_file_batch_used", { ...GOOD, cat_file_batch_used: false }],
    ["readings.read_task_status_calls", { ...GOOD, read_task_status_calls: 0 }],
  ];
  for (const [key, readings] of tampered) {
    const p = writeCarrier(dir, readings, `${key.split(".").pop()}.json`);
    const r = runCli(["--validate", "--carrier", p, "--json"]);
    assert.equal(r.status, 1, `expected exit 1 for ${key}; stdout=${r.stdout} stderr=${r.stderr}`);
    assert.equal(r.stderr.split("\n")[0].includes(key), true, `stderr's first line must name ${key}: ${r.stderr}`);
    const out = JSON.parse(r.stdout);
    assert.equal(out.evaluated, true);
    assert.equal(out.passed, false);
  }

  const missing = runCli(["--validate", "--carrier", path.join(dir, "absent.json"), "--json"]);
  assert.equal(missing.status, 3, missing.stderr);
  const missingOut = JSON.parse(missing.stdout);
  assert.equal(missingOut.evaluated, false);
  assert.ok(missingOut.reason.length > 0);
  assert.equal("readings" in missingOut, false);
});

test("a nonexistent sandbox root is NOT EVALUATED (exit 3, no readings)", () => {
  const dir = tmpDir();
  const r = runCli(["--sandbox-root", path.join(dir, "does-not-exist"), "--json", "--out", path.join(dir, "carrier.json")]);
  assert.equal(r.status, 3, `stdout=${r.stdout} stderr=${r.stderr}`);
  const out = JSON.parse(r.stdout);
  assert.equal(out.evaluated, false);
  assert.ok(typeof out.reason === "string" && out.reason.length > 0);
  assert.equal("readings" in out, false);
  assert.equal(fs.existsSync(path.join(dir, "carrier.json")), false, "an unevaluated run must not write a carrier");
});

test("a full replay from a fresh sandbox yields the three readings and a carrier", () => {
  const dir = tmpDir();
  const out = path.join(dir, "carrier.json");
  const r = runCli(["--json", "--out", out]);
  assert.equal(r.status, 0, `stdout=${r.stdout} stderr=${r.stderr}`);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.evaluated, true);
  assert.equal(parsed.passed, true);
  assert.ok(parsed.readings.max_dup_git_show_per_path <= 1);
  assert.equal(parsed.readings.cat_file_batch_used, true);
  assert.ok(parsed.readings.read_task_status_calls > 0);

  const carrier = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal(carrier.task, "gap-ac996-mechanism-readings-independent-replay");
  assert.ok(Number.isFinite(Date.parse(carrier.ran_at)), "ran_at is a timestamp");
  assert.match(carrier.develop_sha, /^[0-9a-f]{40}$/);
  assert.equal(carrier.develop_sha, execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "develop"], { encoding: "utf8" }).trim());
  assert.equal(carrier.sandbox.fresh_mkdtemp, true);
  assert.deepEqual(carrier.readings, parsed.readings);
  assert.equal(carrier.band.passed, true);
});
