// @test-group engine
// probe-args-prelude.test.mjs — the ONE help / usage-error / timeout prelude the five probe CLIs
// share (plugin/scripts/probe-args-prelude.ts; task
// gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5, routine `semantic-dedup-scan`,
// concept `semantic-dedup-scan|probe-parseargs-prelude-x5`, runId `semantic-dedup-scan-1798025933549`).
//
// THE DRIFT THIS GUARDS: all five probes already delegated the flag GRAMMAR to
// `gate-script-base.parseArgs`, but each hand-copied the prelude around it — two divergent `--help`
// mechanisms (`process.exit(0)` vs a throwing sentinel), a timeout default that was 120 in four and
// 180 in the six-arm skill probe, and two agy probes with NO positive-timeout guard at all (a
// `--timeout 0` / `--timeout abc` flowed into `timeoutMs` as 0 / NaN and the probe still ran).
//
// ⛔ THE CARRIER ARMS ARE SPAWNS OF THE REAL FILES, not a re-assertion of the helper's unit
// behavior (硬规则 4 推论三): a unit test alone would stay green if a probe drifted back to a local
// copy. The `anti-drift` arm reads each probe's SOURCE POSITIONALLY (comments blanked) and reds a
// re-introduced local prelude, naming the file.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { codeOnlyText } from "../scripts/source-text-lib.ts";
import { ProbeParseExit, parseProbeArgs } from "../scripts/probe-args-prelude.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");

/** The five probe CLIs the finding names — the real carriers, by path. */
const PROBES = [
  "codebuddy-compat-probe.ts",
  "codebuddy-mcp-path-probe.ts",
  "codebuddy-skill-delivery-probe.ts",
  "agy-compat-probe.ts",
  "agy-mcp-path-probe.ts",
];

/** Run one probe with `args`, warnings-off (the same shape scripts/test.sh and the driver use). */
function runProbe(file, args) {
  return spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", path.join(SCRIPTS_DIR, file), ...args],
    { encoding: "utf8", timeout: 60_000, env: { ...process.env, NO_COLOR: "1" } },
  );
}

// ── the helper's own contract (unit arm) ────────────────────────────────────────────────────────

/** Capture `process.stdout`/`process.stderr` writes while `fn` runs; returns them plus fn's result.
 *  A `parseProbeArgs` exit is observed through the throwing sink so the process is never killed
 *  mid-test (the same shape codebuddy-skill-delivery-probe.ts uses in production). */
function captureIO(fn) {
  const out = [];
  const err = [];
  const realOut = process.stdout.write;
  const realErr = process.stderr.write;
  const record = (sink) => (chunk) => {
    sink.push(String(chunk));
    return true;
  };
  process.stdout.write = record(out);
  process.stderr.write = record(err);
  try {
    const result = fn();
    return { result, stdout: out.join(""), stderr: err.join("") };
  } finally {
    process.stdout.write = realOut;
    process.stderr.write = realErr;
  }
}

const USAGE = () => "Usage: node fixture.ts [--timeout <seconds>]\n";

function captureExit(fn) {
  return captureIO(() => {
    try {
      fn();
      return { exited: false, code: null };
    } catch (e) {
      if (e instanceof ProbeParseExit) return { exited: true, code: e.code };
      throw e;
    }
  });
}

const FETCHING_SPEC = {
  program: "fixture",
  usage: "[--timeout <seconds>] [--alpha <v>]",
  usageText: USAGE,
  flags: { timeout: { type: "string" }, alpha: { type: "string" } },
  exit: (code) => {
    throw new ProbeParseExit(code);
  },
};

test("helper: --help prints the caller's usage text and exits 0", () => {
  const { result, stdout } = captureExit(() => parseProbeArgs(["--help"], FETCHING_SPEC));
  assert.deepEqual(result, { exited: true, code: 0 });
  assert.match(stdout, /^Usage: node fixture\.ts/);
});

test("helper: an unknown flag reports `<program>: unknown argument`, prints usage, exits 2", () => {
  const { result, stdout, stderr } = captureExit(() =>
    parseProbeArgs(["--not-a-flag"], FETCHING_SPEC),
  );
  assert.deepEqual(result, { exited: true, code: 2 });
  assert.match(stderr, /^fixture: unknown argument/);
  assert.match(stdout, /^Usage: node fixture\.ts/);
});

test("helper: an absent --timeout yields the caller's default (120 or an explicit override)", () => {
  const dflt = captureIO(() => parseProbeArgs([], FETCHING_SPEC));
  assert.equal(dflt.result.timeoutSec, 120);
  const long = captureIO(() =>
    parseProbeArgs([], { ...FETCHING_SPEC, defaultTimeoutSec: 180 }),
  );
  assert.equal(long.result.timeoutSec, 180, "the six-arm probe's longer default must survive the merge");
});

test("helper: a present --timeout must be a finite positive number (0 / negative / NaN exit 2)", () => {
  const ok = captureIO(() => parseProbeArgs(["--timeout", "45"], FETCHING_SPEC));
  assert.equal(ok.result.timeoutSec, 45);
  for (const bad of ["0", "-5", "abc", "Infinity"]) {
    const { result, stderr } = captureExit(() => parseProbeArgs(["--timeout", bad], FETCHING_SPEC));
    assert.deepEqual(result, { exited: true, code: 2 }, `--timeout ${bad} must be refused`);
    assert.match(stderr, /--timeout must be a positive number of seconds/);
  }
});

test("helper: a non-flag positional is a usage error, never silently ignored", () => {
  const { result, stderr } = captureExit(() => parseProbeArgs(["stray"], FETCHING_SPEC));
  assert.deepEqual(result, { exited: true, code: 2 });
  assert.match(stderr, /unknown argument stray/);
});

// ── the real carriers (spawn arm) ───────────────────────────────────────────────────────────────

test("carriers: every one of the five probes serves --help (exit 0) and rejects an unknown flag (exit 2)", () => {
  for (const file of PROBES) {
    const help = runProbe(file, ["--help"]);
    assert.equal(help.status, 0, `${file} --help must exit 0 (stderr: ${help.stderr})`);
    assert.match(help.stdout, /^Usage: /, `${file} --help must print its usage text`);
    assert.match(help.stdout, /--timeout/, `${file} usage must name --timeout`);

    const bad = runProbe(file, ["--definitely-not-a-flag"]);
    assert.equal(bad.status, 2, `${file} must exit 2 on an unknown flag (got ${bad.status})`);
    assert.match(bad.stderr, /unknown argument/, `${file} must name the unknown argument`);
  }
});

test("carriers: every one of the five probes refuses --timeout 0 and --timeout abc BEFORE probing", () => {
  for (const file of PROBES) {
    for (const bad of ["0", "abc"]) {
      const r = runProbe(file, ["--timeout", bad]);
      assert.equal(r.status, 2, `${file} --timeout ${bad} must exit 2, got ${r.status}`);
      assert.match(
        r.stderr,
        /--timeout must be a positive number of seconds/,
        `${file} must name the bad timeout (stderr: ${r.stderr})`,
      );
    }
  }
});

// ── anti-drift (positional, 硬规则 2) ───────────────────────────────────────────────────────────

test("anti-drift: no probe re-introduces the hand-copied prelude it now imports", () => {
  for (const file of PROBES) {
    const code = codeOnlyText(fs.readFileSync(path.join(SCRIPTS_DIR, file), "utf8"));
    assert.match(code, /import \{[^}]*parseProbeArgs[^}]*\} from '\.\/probe-args-prelude\.ts'/, `${file} must import the shared prelude`);
    // The three drifted shapes: a local positive-timeout guard, a local `120 : Number(...)` read,
    // and a locally-spelled timeout-default/usage-error pair (all now live in the helper). The
    // `--help` / usage-error BEHAVIOR itself is read from the spawn arm above — this arm only pins
    // that the copy is gone, so a future probe cannot quietly reintroduce it beside the import.
    assert.doesNotMatch(code, /Number\.isFinite\(timeoutSec\)/, `${file} still carries the local timeout guard`);
    assert.doesNotMatch(code, /timeout === undefined \? \d+/, `${file} still carries a local timeout default`);
    assert.doesNotMatch(code, /--timeout must be a positive number of seconds/, `${file} still carries the local timeout preamble`);
  }
});
