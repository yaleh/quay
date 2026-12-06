// @test-group engine
// suite-evidence-report.test.mjs — the read-only suite diagnostic surface (tasks/gap-suite-evidence-report).
//
// WHAT THIS FILE PINS (each case is the "judgment can be false" shape):
//   ① a GREEN round reports state/runId/duration/planned+terminal/failures/per-file top-N — every
//      number a real reading, not a placeholder;
//   ② a RED round carries its failures with file:line, and an ABORTED red is NOT-EVALUATED (the
//      three-state distinction the return statement — reason=failed|static-check — depends on);
//   ③ absent/corrupt carriers are NOT-EVALUATED, never 0 and never green: missing state ⇒ exit 3,
//      corrupt state ⇒ exit 3, no per-round carrier ⇒ exit 3;
//   ④ a landed round whose suite log has been PRUNED is read from the durable round record — while a
//      round record for a DIFFERENT runId is never mixed in (the cross-round trap);
//   ⑤ sub-readings that cannot be read (cpu_ms missing on a legacy line, no OOM carrier, unmeasured
//      distributions) are the NOT-EVALUATED sentinel, not 0;
//   ⑥ the build-reading's bundle/source lists are the SAME lists plugin/scripts/prebuilt-dist-preflight.sh
//      uses (a drifted copy would describe a different tree than the gate).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  NOT_EVALUATED,
  PREBUILT_DIST_BUNDLES,
  PREBUILT_DIST_SOURCE_DIRS,
  buildSuiteEvidenceReport,
  deriveVerdict,
  normalizeTimestamp,
  readBuildReading,
  readLatestRoundRecord,
  renderReport,
} from "../scripts/suite-evidence-report.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "suite-evidence-report.ts");

// Every temp root is registered and removed in one top-level `after()` — `tmp-leak-pairing-check`
// requires each mkdtemp to have a paired cleanup, and a mid-test assertion failure must not leak it.
const TMP_ROOTS = [];
after(() => {
  for (const root of TMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* best-effort — a cleanup failure must not turn a green test red */
    }
  }
});
function mkRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "suite-evidence-"));
  TMP_ROOTS.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  return root;
}

function writeState(root, state) {
  fs.writeFileSync(path.join(root, ".quay", "full-suite-state.json"), JSON.stringify(state, null, 2), "utf8");
}
function suiteLogName(task, runId) {
  return `fan-in-suite-${task}~${runId}~1796588696474-85ed9d.log`;
}
function writeSuiteLog(root, runId, lines, task = "t") {
  const file = path.join(root, ".quay", suiteLogName(task, runId));
  fs.writeFileSync(
    file,
    [
      `[full-suite-runner] SUITE-RUN-START ts=2026-12-06T20:25:36.113Z runId=${runId} scope=worktree pid=4242 log=${file}`,
      ...lines,
    ].join("\n") + "\n",
    "utf8",
  );
  return file;
}
function perfileLine({ ms, file, passed = true, endMs = 1796588847444, cpuMs, memKb }) {
  let line = `__PERFILE__ duration_ms=${ms} ${file} passed=${passed} end_ms=${endMs}`;
  if (cpuMs !== undefined) line += ` cpu_ms=${cpuMs}`;
  if (memKb !== undefined) line += ` mem_peak_kb=${memKb}`;
  return line;
}
function writeManifest(root, runId, files) {
  fs.writeFileSync(
    path.join(root, ".quay", `suite-planned-manifest-${runId}.log`),
    JSON.stringify({ runId, capturedAt: "2026-12-06T20:25:36.053Z", source: "probe:test.sh --list-files", root, count: files.length, files: files.map((f) => ({ file: f })), error: null }),
    "utf8",
  );
}
function writeMemory(root, runId, { oom = 0, oomKill = 0, telemetry = "ok" } = {}) {
  fs.writeFileSync(
    path.join(root, ".quay", `suite-memory-evidence-${runId}.json`),
    JSON.stringify({ runId, peakBytes: 123456, memoryMaxBytes: 34359738368, oom, oomKill, telemetry }),
    "utf8",
  );
}
function writeLoad(root, runId, samples) {
  fs.writeFileSync(
    path.join(root, ".quay", `suite-load-${runId}.jsonl`),
    samples.map((s) => JSON.stringify(s)).join("\n") + "\n",
    "utf8",
  );
}
function appendRoundRecord(root, records) {
  fs.appendFileSync(path.join(root, ".quay", "verification-round.jsonl"), records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
}
function runCli(root, args = []) {
  const res = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", SCRIPT, "--root", root, ...args],
    { encoding: "utf8" },
  );
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}
function runJson(root, args = []) {
  const r = runCli(root, ["--json", ...args]);
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    json = null;
  }
  return { ...r, json };
}

// A complete green fixture: state (green) + a suite log that belongs to the round + manifest.
function greenFixture() {
  const root = mkRoot();
  const runId = "mfi-green-1";
  writeState(root, {
    state: "green",
    runner: "inner",
    scope: "worktree",
    startedAt: "2026-12-06T20:25:24.441Z",
    finishedAt: 1796589018, // epoch SECONDS, the runner's real shape
    durationMs: 294034,
    laneCount: 24,
    runId,
    notEvaluatedCheckers: [],
  });
  writeSuiteLog(root, runId, [
    perfileLine({ ms: 9000, file: "plugin/test/slow.test.mjs", cpuMs: 8000, memKb: 90000 }),
    perfileLine({ ms: 1000, file: "plugin/test/fast.test.mjs", cpuMs: 500, memKb: 10000 }),
    // A LEGACY line with no cpu_ms/mem_peak_kb — the "not measured" side of 硬规则 3b.
    perfileLine({ ms: 500, file: "plugin/test/legacy.test.mjs" }),
  ]);
  writeManifest(root, runId, ["plugin/test/slow.test.mjs", "plugin/test/fast.test.mjs", "plugin/test/legacy.test.mjs"]);
  return { root, runId };
}

test("green round: state/runId/duration/planned+terminal/per-file top-N are real readings", () => {
  const { root, runId } = greenFixture();
  const r = buildSuiteEvidenceReport({ root, topN: 2 });
  assert.equal(r.evaluated, true);
  assert.equal(r.evaluatedReason, null);
  assert.equal(r.verdict, "green");
  assert.equal(r.state, "green");
  assert.equal(r.runId, runId);
  assert.equal(r.duration.durationMs, 294034);
  // finishedAt was epoch SECONDS and is normalized to ISO.
  assert.equal(r.duration.finishedAt, new Date(1796589018 * 1000).toISOString());
  assert.equal(r.plannedFiles, 3);
  assert.equal(r.terminalFiles, 3);
  assert.equal(r.missingFiles, 0);
  assert.equal(r.completeness, "complete");
  // Green ⇒ the failures key is absent by contract ⇒ a MEASURED zero, not "not probed".
  assert.equal(r.failures.count, 0);
  assert.deepEqual(r.failures.main, []);
  // Per-file: log-sourced, top-N sorted by wall desc, CPU top sorted by cpu desc.
  assert.equal(r.perFile.source, "suite-log");
  assert.equal(r.perFile.count, 3);
  assert.equal(r.perFile.passed, 3);
  assert.equal(r.perFile.wall.top.length, 2);
  assert.equal(r.perFile.wall.top[0].file, "plugin/test/slow.test.mjs");
  assert.equal(r.perFile.wall.top[0].durationMs, 9000);
  assert.equal(r.perFile.wall.dist.n, 3);
  assert.equal(r.perFile.wall.dist.median, 1000);
  assert.equal(r.perFile.cpu.top[0].file, "plugin/test/slow.test.mjs");
  assert.equal(r.perFile.cpu.top[0].cpuMs, 8000);
  // The legacy line has NO cpu_ms ⇒ NOT measured (counted, not folded to 0).
  assert.equal(r.perFile.cpu.evaluatedFiles, 2);
  assert.equal(r.perFile.cpu.notEvaluatedFiles, 1);
  // Phase segments are not in this fixture's carrier ⇒ NOT-EVALUATED (never 0).
  assert.equal(r.segments.status, NOT_EVALUATED);
  assert.equal(r.segments.staticMs, NOT_EVALUATED);
  // Human summary renders without throwing and names the verdict.
  assert.match(renderReport(r), /verdict: green/);
});

test("red round: failures carry file:line, staticCheck survives, verdict=red", () => {
  const root = mkRoot();
  const runId = "mfi-red-1";
  writeState(root, {
    state: "red",
    reason: "failed",
    runId,
    failures: [{ line: "not ok 1 - boom", file: "plugin/test/boom.test.mjs" }],
    derived: [{ line: "assert cascade", file: "plugin/test/state-assert.test.mjs", derived: "cascade" }],
    unattributed: [{ line: "exit code 1 (no structured failure line)" }],
    notEvaluatedCheckers: [],
  });
  writeSuiteLog(root, runId, [perfileLine({ ms: 100, file: "plugin/test/boom.test.mjs", passed: false, cpuMs: 50 })]);
  const r = buildSuiteEvidenceReport({ root });
  assert.equal(r.verdict, "red");
  assert.equal(r.stateReason, "failed");
  assert.equal(r.failures.count, 3);
  assert.equal(r.failures.main[0].file, "plugin/test/boom.test.mjs");
  assert.equal(r.failures.main[0].line, "not ok 1 - boom");
  assert.equal(r.failures.derived[0].derived, "cascade");
  assert.equal(r.failures.unattributed[0].file, null);
  assert.equal(r.perFile.failed, 1);
});

test("red+aborted is NOT a code verdict: verdict=NOT-EVALUATED, distinct from red", () => {
  const root = mkRoot();
  const runId = "mfi-aborted-1";
  writeState(root, { state: "red", reason: "aborted", runId });
  writeSuiteLog(root, runId, []);
  const r = buildSuiteEvidenceReport({ root });
  assert.equal(r.verdict, NOT_EVALUATED);
  assert.match(r.verdictReason, /aborted/);
  // The raw carrier value is still exposed — the projection hides nothing.
  assert.equal(r.state, "red");
  assert.equal(r.stateReason, "aborted");
});

test("running round: verdict NOT-EVALUATED and failures NOT-EVALUATED (not 0)", () => {
  const root = mkRoot();
  const runId = "mfi-running-1";
  writeState(root, { state: "running", runId, pid: process.pid, startedAt: new Date().toISOString() });
  writeSuiteLog(root, runId, [perfileLine({ ms: 250, file: "plugin/test/x.test.mjs", cpuMs: 100 })]);
  const r = buildSuiteEvidenceReport({ root });
  assert.equal(r.verdict, NOT_EVALUATED);
  assert.equal(r.failures.count, NOT_EVALUATED);
  assert.equal(r.pidAlive, true); // this test process is alive
  assert.equal(r.evaluated, true);
});

test("missing state ⇒ exit 3, evaluated:false (never shaped like green)", () => {
  const root = mkRoot();
  const { status, json } = runJson(root);
  assert.equal(status, 3);
  assert.equal(json.evaluated, false);
  assert.equal(json.verdict, NOT_EVALUATED);
  assert.match(json.evaluatedReason, /state carrier missing/);
});

test("corrupt state ⇒ exit 3, evaluated:false with an unparseable cause", () => {
  const root = mkRoot();
  fs.writeFileSync(path.join(root, ".quay", "full-suite-state.json"), "{not json\n", "utf8");
  const { status, json } = runJson(root);
  assert.equal(status, 3);
  assert.equal(json.evaluated, false);
  assert.equal(json.state, NOT_EVALUATED);
  assert.match(json.evaluatedReason, /unparseable state JSON/);
});

test("valid state but no per-round carrier ⇒ exit 3, evaluated:false, verdict NOT-EVALUATED", () => {
  const root = mkRoot();
  writeState(root, { state: "green", runId: "mfi-nothing-1" });
  const { status, json } = runJson(root);
  assert.equal(status, 3);
  assert.equal(json.evaluated, false);
  // The raw state is still visible, but an undescribable round must NOT expose a green verdict.
  assert.equal(json.state, "green");
  assert.equal(json.verdict, NOT_EVALUATED);
  assert.match(json.verdictReason, /not evaluable/);
  assert.match(json.evaluatedReason, /no suite log and no matching verification-round record/);
});

test("landed round (suite log pruned): the durable round record supplies the per-file reading", () => {
  const root = mkRoot();
  const runId = "mfi-landed-1";
  writeState(root, { state: "green", runId, startedAt: "2026-12-06T20:25:24.441Z", finishedAt: 1796589018 });
  appendRoundRecord(root, [
    { round: 7, runId: "mfi-earlier-0", state: "green", plannedFiles: 1, terminalFiles: 1, completeness: "complete" },
    {
      round: 8,
      runId,
      state: "green",
      plannedFiles: 2,
      terminalFiles: 2,
      completeness: "complete",
      oomKill: 0,
      telemetry: "ok",
      mem_peak_mb: 46.3,
      serial_phase_ms: 1000,
      lowconc_phase_ms: 2000,
      main_phase_ms: 3000,
      cpu_time_s: 12.5,
      effective_parallelism: 7.5,
      phases: [{ phase: "static", wall_ms: 500 }, { phase: "main", wall_ms: 3000 }],
      perFile: [
        { file: "plugin/test/a.test.mjs", durationMs: 4000, passed: true, cpuMs: 3000, memPeakKb: 50000 },
        { file: "plugin/test/b.test.mjs", durationMs: 500, passed: true, cpuMs: 100, memPeakKb: 1000 },
      ],
    },
  ]);
  const r = buildSuiteEvidenceReport({ root });
  assert.equal(r.evaluated, true);
  assert.equal(r.perFile.source, "verification-round");
  assert.equal(r.perFile.count, 2);
  assert.equal(r.plannedFiles, 2);
  assert.equal(r.terminalFiles, 2);
  assert.equal(r.completeness, "complete");
  assert.equal(r.segments.source, "verification-round");
  assert.equal(r.segments.staticMs, 500);
  assert.equal(r.segments.serialMs, 1000);
  assert.equal(r.current.oom.oomKill, 0); // from the matched round record (measured zero)
  assert.equal(r.current.oom.source, "verification-round");
  assert.equal(r.perFile.wall.top[0].file, "plugin/test/a.test.mjs");
});

test("a round record for a DIFFERENT runId is never mixed in (cross-round trap)", () => {
  const root = mkRoot();
  writeState(root, { state: "green", runId: "mfi-this-round" });
  // Only the PREVIOUS round's record exists — its per-file stats describe other files.
  appendRoundRecord(root, [
    { round: 1, runId: "mfi-previous-round", state: "green", plannedFiles: 1, terminalFiles: 1, perFile: [{ file: "plugin/test/other.test.mjs", durationMs: 1, passed: true }] },
  ]);
  const { status, json } = runJson(root);
  assert.equal(status, 3);
  assert.equal(json.evaluated, false);
  assert.equal(json.perFile.source, null);
  assert.equal(json.perFile.count, 0);
  assert.equal(json.perFile.wall.dist.median, NOT_EVALUATED);
  assert.equal(json.plannedFiles, NOT_EVALUATED);
});

test("unreadable sub-readings are NOT-EVALUATED, never 0", () => {
  const root = mkRoot();
  const runId = "mfi-bare-1";
  writeState(root, { state: "green", runId });
  // A readable log with ZERO __PERFILE__ lines: the zero is measured, but its distribution is
  // NOT-EVALUATED (n=0 has no median), and no CPU sample exists.
  writeSuiteLog(root, runId, ["# static checks only, no per-file reporter output"]);
  const r = buildSuiteEvidenceReport({ root });
  assert.equal(r.evaluated, true);
  assert.equal(r.perFile.count, 0);
  assert.equal(r.perFile.wall.dist.n, 0);
  assert.equal(r.perFile.wall.dist.median, NOT_EVALUATED);
  assert.equal(r.perFile.cpu.dist.median, NOT_EVALUATED);
  assert.equal(r.perFile.memPeak.maxKb, NOT_EVALUATED);
  // No memory evidence, no state oomKill ⇒ NOT-EVALUATED. No load series ⇒ NOT-EVALUATED.
  assert.equal(r.current.oom.oomKill, NOT_EVALUATED);
  assert.equal(r.current.oom.status, NOT_EVALUATED);
  assert.equal(r.current.load.status, NOT_EVALUATED);
  // A bare fixture root has no prebuilt bundles: that is a MEASURED "missing", not NOT-EVALUATED.
  assert.equal(r.current.build.status, "missing");
  assert.equal(r.current.build.missing.length, PREBUILT_DIST_BUNDLES.length);
  // Lock slots resolve to the single-slot default and are free in a non-git fixture root.
  assert.equal(r.current.lock.status, "ok");
  assert.equal(r.current.lock.slots, 1);
  assert.equal(r.current.lock.held, 0);
});

test("build reading: ok when every bundle is newer than the newest .ts source; stale when not", () => {
  const root = mkRoot();
  // Source first, then bundles — the preflight's predicate is `bundle mtime >= newest source mtime`.
  const srcDir = path.join(root, "packages", "quay", "src");
  fs.mkdirSync(srcDir, { recursive: true });
  const src = path.join(srcDir, "a.ts");
  fs.writeFileSync(src, "export const a = 1;\n", "utf8");
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(src, old, old);
  for (const rel of PREBUILT_DIST_BUNDLES) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, "// bundle\n", "utf8");
  }
  // The other source roots must exist and be empty so their newest mtime is not "unreadable".
  for (const rel of PREBUILT_DIST_SOURCE_DIRS) fs.mkdirSync(path.join(root, rel), { recursive: true });
  assert.equal(readBuildReading(root).status, "ok");
  // Now a source file NEWER than the bundles ⇒ stale (the same fact the gate refuses on). The mtime
  // is pushed into the future explicitly — a same-millisecond write would compare equal and read ok.
  fs.writeFileSync(src, "export const a = 2;\n", "utf8");
  const future = new Date(Date.now() + 5_000);
  fs.utimesSync(src, future, future);
  const b = readBuildReading(root);
  assert.equal(b.status, "stale");
  assert.equal(b.stale.length, PREBUILT_DIST_BUNDLES.length);
  // Missing one bundle ⇒ missing wins over stale (they are different facts).
  fs.rmSync(path.join(root, PREBUILT_DIST_BUNDLES[0]));
  assert.equal(readBuildReading(root).status, "missing");
});

test("build reading's bundle/source lists are the SAME lists prebuilt-dist-preflight.sh uses", () => {
  const preflight = path.join(REPO_ROOT, "plugin", "scripts", "prebuilt-dist-preflight.sh");
  const out = execFileSync(
    "bash",
    ["-c", `. "${preflight}"; prebuilt_dist_bundles __ROOT__; echo __SEP__; prebuilt_dist_source_dirs __ROOT__`],
    { encoding: "utf8" },
  );
  const [bundleOut, sourceOut] = out.split("__SEP__");
  const bashBundles = bundleOut.split("\n").filter(Boolean).map((l) => l.replace(/^__ROOT__\//, ""));
  const bashSources = sourceOut.split("\n").filter(Boolean).map((l) => l.replace(/^__ROOT__\//, ""));
  assert.deepEqual(bashBundles, [...PREBUILT_DIST_BUNDLES]);
  assert.deepEqual(bashSources, [...PREBUILT_DIST_SOURCE_DIRS]);
});

test("round-record reader: matches by runId across a large tail and ignores a torn last line", () => {
  const root = mkRoot();
  const file = path.join(root, ".quay", "verification-round.jsonl");
  const filler = "x".repeat(2000);
  const lines = [];
  for (let i = 0; i < 50; i++) {
    lines.push(JSON.stringify({ round: i, runId: `r-${i}`, perFile: [{ file: `${filler}.mjs`, durationMs: 1, passed: true }] }));
  }
  lines.push(JSON.stringify({ round: 99, runId: "r-target", perFile: [] }));
  fs.writeFileSync(file, lines.join("\n") + "\n" + '{"round":100,"runId":"r-tor', "utf8"); // torn write
  const hit = readLatestRoundRecord(file, "r-target");
  assert.equal(hit.matched, true);
  assert.equal(hit.record.round, 99);
  const miss = readLatestRoundRecord(file, "r-absent");
  assert.equal(miss.matched, false);
  assert.equal(miss.record, null);
  // With no runId the newest PARSEABLE record is used (the torn tail is skipped).
  const newest = readLatestRoundRecord(file, null);
  assert.equal(newest.matched, null);
  assert.equal(newest.record.round, 99);
});

test("normalizeTimestamp accepts ISO strings, epoch seconds and epoch ms; rejects junk", () => {
  assert.equal(normalizeTimestamp("2026-12-06T20:25:24.441Z"), "2026-12-06T20:25:24.441Z");
  assert.equal(normalizeTimestamp(1796589018), new Date(1796589018 * 1000).toISOString());
  assert.equal(normalizeTimestamp(1796589018000), new Date(1796589018000).toISOString());
  assert.equal(normalizeTimestamp("not-a-date"), null);
  assert.equal(normalizeTimestamp(null), null);
});

test("deriveVerdict is three-valued: voided / incomplete / crashed are NOT red or green", () => {
  assert.equal(deriveVerdict({ state: "green" }).verdict, "green");
  assert.equal(deriveVerdict({ state: "red", reason: "failed" }).verdict, "red");
  assert.equal(deriveVerdict({ state: "red", reason: "static-check" }).verdict, "red");
  assert.equal(deriveVerdict({ state: "red", reason: "aborted" }).verdict, NOT_EVALUATED);
  assert.equal(deriveVerdict({ state: "red", reason: "infra-error" }).verdict, NOT_EVALUATED);
  assert.equal(deriveVerdict({ state: "red", reason: "crashed" }).verdict, NOT_EVALUATED);
  assert.equal(deriveVerdict({ state: "red", void: true }).verdict, NOT_EVALUATED);
  assert.equal(deriveVerdict({ state: "green", notEvaluated: "incomplete" }).verdict, NOT_EVALUATED);
  assert.equal(deriveVerdict({ state: "running" }).verdict, NOT_EVALUATED);
  assert.equal(deriveVerdict(null).verdict, NOT_EVALUATED);
});

test("CLI: --help exits 0; an unknown argument exits 2; neither touches the carriers", () => {
  const root = mkRoot();
  writeState(root, { state: "green", runId: "r" });
  const stateFile = path.join(root, ".quay", "full-suite-state.json");
  const before = fs.readFileSync(stateFile, "utf8");
  const beforeMtime = fs.statSync(stateFile).mtimeMs;
  const help = runCli(root, ["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  const bad = runCli(root, ["--nonsense"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown argument '--nonsense'/);
  assert.equal(fs.readFileSync(stateFile, "utf8"), before);
  assert.equal(fs.statSync(stateFile).mtimeMs, beforeMtime);
});
