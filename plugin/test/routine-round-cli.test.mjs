// @test-group engine
// routine-round-cli.test.mjs — the SHARED routine-round CLI face (`runRoutineRoundCli` /
// `makeRoutineFact` in gate-script-base.ts).
//
// HISTORY (why this file exists): a `semantic-dedup-scan` pass (routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1797766620698`, finding `routine-cli-main-triplicate`) measured a
// byte-identical ~303-token `main()` in three routine carriers — coldstart-carrier /
// ready-pool-apply-overhead-ab-refresh / report-refresh — and noted the drift that copying had
// already produced (ready-pool carried one extra config field and one extra Fact key). The skeleton
// now lives ONCE in gate-script-base.ts; each carrier supplies only its five values (usage text,
// default config, the two config readers, the no-run Fact, the round runner).
//
// WHAT THIS FILE PINS — the TEMPLATE's behaviour, so the extraction is a measurement rather than a
// relocation. The three carriers' own END-TO-END behaviour is pinned by their own test files, which
// this extraction leaves passing unchanged; what no existing test could see is the shared exit map,
// the assemble-then-section fallback, and the `--no-run` suppression. Both directions are exercised
// on a fake spec first (硬规则 2 / 3b): a predicate that only ever reads the real files proves
// nothing about them.
//
// ⛔ THE EXIT MAP IS THREE-VALUED (硬规则 3b). 0 = the carrier is a verified measurement, 1 = the
// round RAN and failed, 3 = NOT-EVALUATED (disabled / halted / not due / stopped-mid-round). A
// two-valued map would make 「didn't run」 share a shape with 「ran and passed」 (fold 3 into 0) or
// with 「ran and broke」 (fold 3 into 1) — so `not-evaluated` AND `instrument-dark` are both pinned
// to 3 below, never to 0 or 1.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeRoutineFact, runRoutineRoundCli } from "../scripts/gate-script-base.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

/** Run `fn` with stdout/stderr captured, then restore them. `--help` is NOT routed through here:
 *  `helpExit` calls `process.exit(0)`, so the help arm is pinned by the child-process tests below. */
async function capture(fn) {
  const out = { stdout: "", stderr: "" };
  const stdoutWrite = process.stdout.write;
  const stderrWrite = process.stderr.write;
  process.stdout.write = (chunk) => { out.stdout += String(chunk); return true; };
  process.stderr.write = (chunk) => { out.stderr += String(chunk); return true; };
  try {
    const code = await fn();
    return { code, ...out };
  } finally {
    process.stdout.write = stdoutWrite;
    process.stderr.write = stderrWrite;
  }
}

/** A fake round carrier: `overrides` decides what its two readers answer and what its round state is.
 *  `calls` is the observation surface — the fallback arms are asserted on the `read` the runner
 *  actually hands to `run`, not on the runner's internals. */
function fakeSpec(overrides = {}) {
  const calls = { assemble: 0, readConfig: 0, noRun: 0, run: 0, read: null, root: null };
  const fact = makeRoutineFact("fake-routine");
  const spec = {
    usage: "Usage: fake [--root <dir>] [--json] [--no-run]",
    defaultConfig: { enabled: true, intervalMinutes: 60 },
    assemble: () => {
      calls.assemble += 1;
      return { routine: overrides.routine ?? null, error: overrides.assembleError ?? null };
    },
    readConfig: () => {
      calls.readConfig += 1;
      return overrides.section ?? { present: false, config: null, error: null };
    },
    noRun: () => {
      calls.noRun += 1;
      return fact("not-evaluated", { action: "no-run" }, "no-run: the producer was not invoked by request");
    },
    run: ({ root, read }) => {
      calls.run += 1;
      calls.root = root;
      calls.read = read;
      return fact(overrides.state ?? "verified", { action: "ran" }, overrides.reason ?? "ran");
    },
  };
  return { spec, calls };
}

// ── makeRoutineFact ───────────────────────────────────────────────────────────────────────────────

test("makeRoutineFact: binds the carrier's OWN routine name and passes state/value/reason through", () => {
  const fact = makeRoutineFact("coldstart-carrier");
  assert.deepEqual(fact("failed", { a: 1 }, "why"), {
    name: "coldstart-carrier",
    value: { a: 1 },
    state: "failed",
    reason: "why",
  });
  // Two different carriers must not share a name — the name is a `.quay/routine-last-run.json` key.
  assert.notEqual(makeRoutineFact("a")("verified", {}, "x").name, makeRoutineFact("b")("verified", {}, "x").name);
});

// ── the three-valued exit map ────────────────────────────────────────────────────────────────────

test("exit map: verified ⇒ 0, failed ⇒ 1, not-evaluated ⇒ 3 (⛔ never folded)", async () => {
  for (const [state, expected] of [["verified", 0], ["failed", 1], ["not-evaluated", 3]]) {
    const { spec } = fakeSpec({ state });
    const r = await capture(() => runRoutineRoundCli(["node", "fake.mjs"], spec));
    assert.equal(r.code, expected, `state ${state} must exit ${expected}`);
  }
});

test("exit map: instrument-dark is NOT a pass and NOT a defect — it keeps the NOT-EVALUATED code 3", async () => {
  const { spec } = fakeSpec({ state: "instrument-dark" });
  const r = await capture(() => runRoutineRoundCli(["node", "fake.mjs"], spec));
  assert.equal(r.code, 3, "an unreadable instrument must not be reported as verified (0) or failed (1)");
});

test("line output: `${name}: ${state} — ${reason}` on stdout, and a null reason prints empty, never `null`", async () => {
  const { spec } = fakeSpec({ state: "verified", reason: "all good" });
  const r = await capture(() => runRoutineRoundCli(["node", "fake.mjs"], spec));
  assert.equal(r.stdout, "fake-routine: verified — all good\n");

  const nullReason = fakeSpec({ state: "failed" });
  // Make the fake report a null reason (the real Fact type allows it).
  nullReason.spec.run = () => makeRoutineFact("fake-routine")("failed", {}, null);
  const r2 = await capture(() => runRoutineRoundCli(["node", "fake.mjs"], nullReason.spec));
  assert.equal(r2.stdout, "fake-routine: failed — \n");
});

test("--json: emits the round Fact as pretty JSON, not the line form", async () => {
  const { spec } = fakeSpec({ state: "verified", reason: "all good" });
  const r = await capture(() => runRoutineRoundCli(["node", "fake.mjs", "--json"], spec));
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), {
    name: "fake-routine",
    value: { action: "ran" },
    state: "verified",
    reason: "all good",
  });
});

// ── --no-run is a FOURTH answer, not a skipped round ─────────────────────────────────────────────

test("--no-run: records the carrier's no-run Fact and NEVER runs the round", async () => {
  const { spec, calls } = fakeSpec({ state: "verified" });
  const r = await capture(() => runRoutineRoundCli(["node", "fake.mjs", "--no-run", "--json"], spec));
  assert.equal(calls.run, 0, "the producer must not be invoked by request");
  assert.equal(calls.noRun, 1);
  assert.equal(r.code, 3, "not-evaluated keeps code 3 — a kill switch is not a verified measurement");
  const recorded = JSON.parse(r.stdout);
  assert.equal(recorded.state, "not-evaluated");
  assert.equal(recorded.value.action, "no-run");
});

// ── usage errors ─────────────────────────────────────────────────────────────────────────────────

test("an unknown flag is a usage error: message on stderr, exit 2, and NOTHING runs", async () => {
  const { spec, calls } = fakeSpec();
  const r = await capture(() => runRoutineRoundCli(["node", "fake.mjs", "--bogus"], spec));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /unknown argument: --bogus/);
  assert.equal(calls.run + calls.noRun + calls.assemble + calls.readConfig, 0, "no business side effect on a usage error");
});

// ── the assemble-then-section fallback (three arms) ──────────────────────────────────────────────

test("an explicit section WINS — the assembled default config is not substituted", async () => {
  const section = { present: true, config: { enabled: false, intervalMinutes: 5 }, error: null };
  const { spec, calls } = fakeSpec({ section, routine: {} });
  await capture(() => runRoutineRoundCli(["node", "fake.mjs"], spec));
  assert.deepEqual(calls.read, section);
});

test("no section + an assembled routine ⇒ present:true at the DEFAULT config, carrying the assemble error", async () => {
  const { spec, calls } = fakeSpec({ routine: {}, assembleError: "demand unreadable" });
  await capture(() => runRoutineRoundCli(["node", "fake.mjs"], spec));
  assert.deepEqual(calls.read, {
    present: true,
    config: { enabled: true, intervalMinutes: 60 },
    error: "demand unreadable",
  });
});

test("no section + no assembled routine ⇒ present:false with a NULL config (a real third value)", async () => {
  const { spec, calls } = fakeSpec();
  await capture(() => runRoutineRoundCli(["node", "fake.mjs"], spec));
  assert.deepEqual(calls.read, { present: false, config: null, error: null });
});

// ── --root: absolute resolution, and the EMPTY value reads as absent ────────────────────────────

test("--root <dir> is resolved absolute; `--root=` (empty) falls back to cwd, not to \"\"", async () => {
  const explicit = fakeSpec();
  await capture(() => runRoutineRoundCli(["node", "fake.mjs", "--root", "some/rel/dir"], explicit.spec));
  assert.equal(explicit.calls.root, path.resolve("some/rel/dir"));

  const empty = fakeSpec();
  await capture(() => runRoutineRoundCli(["node", "fake.mjs", "--root="], empty.spec));
  assert.equal(empty.calls.root, process.cwd(), "an empty --root= is the same 'not supplied' as an absent flag");
});

// ── end-to-end: the three real carriers go through the template ─────────────────────────────────

const CARRIERS = [
  "coldstart-carrier-routine.ts",
  "ready-pool-apply-overhead-ab-refresh-routine.ts",
  "report-refresh-routine.ts",
];

function runCarrier(file, args) {
  return spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", path.join(REPO_ROOT, "plugin", "scripts", file), ...args],
    { cwd: REPO_ROOT, encoding: "utf8", timeout: 120_000 },
  );
}

for (const file of CARRIERS) {
  test(`${file}: --help prints its OWN usage and exits 0`, () => {
    const res = runCarrier(file, ["--help"]);
    assert.equal(res.status, 0, `--help must exit 0 (stderr: ${res.stderr})`);
    assert.match(res.stdout, new RegExp(`Usage: node --experimental-strip-types plugin/scripts/${file.replace(/\./g, "\\.")}`));
  });

  test(`${file}: an unknown flag exits 2 with the shared message`, () => {
    const res = runCarrier(file, ["--bogus"]);
    assert.equal(res.status, 2, `stderr: ${res.stderr}`);
    assert.match(res.stderr, /unknown argument: --bogus/);
  });

  test(`${file}: --no-run --json answers exit 3 with a not-evaluated Fact and spawns no producer`, () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "routine-round-cli-"));
    try {
      const res = runCarrier(file, ["--root", root, "--no-run", "--json"]);
      assert.equal(res.status, 3, `stderr: ${res.stderr}`);
      const fact = JSON.parse(res.stdout);
      assert.equal(fact.state, "not-evaluated");
      assert.equal(fact.value.action, "no-run");
      assert.equal(typeof fact.name, "string");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

// ── the carriers no longer own a private copy of the skeleton ────────────────────────────────────

test("every routine-round carrier IMPORTS the shared template and keeps no private flag spec", () => {
  for (const file of CARRIERS) {
    const source = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", file), "utf8");
    assert.match(source, /\brunRoutineRoundCli\s*\(/, `${file} must call runRoutineRoundCli`);
    assert.match(source, /from\s*["']\.\/gate-script-base\.ts["']/, `${file} must take the template from the base`);
    assert.doesNotMatch(source, /baseParseArgs\s*\(/, `${file} must not keep a private parser call`);
    assert.doesNotMatch(source, /"no-run"\s*:\s*\{\s*type\s*:\s*"boolean"/, `${file} must not keep a private --no-run spec`);
  }
});
