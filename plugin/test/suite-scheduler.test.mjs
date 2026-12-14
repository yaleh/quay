// @test-group engine
// suite-scheduler.test.mjs — the unified suite scheduler: the RELIABILITY-CAP semantics
// (gap-suite-scheduler-reliability-cap-not-speed, redefining the waterline established by
// gap-suite-dynamic-waterline-scheduler), plus pass/fail-neutrality and the classification/LPT layer.
//
// Two layers are tested:
//   1. The PURE scheduling core (currentCap / nextDispatch / simulateSchedule) — the reliability
//      invariant (total concurrency ≤ min budget of the currently-active groups, at every event), the
//      low-tier-drain → main-recovers-full-budget regression (AC3), and pass/fail-neutrality (every
//      file dispatched exactly once) are all proven WITHOUT spawning a process.
//   2. The execution entry (runScheduler) — spawns real `node --test` per file; a two-probe run
//      (one passing, one failing) proves the exit-code aggregate = failed-file count (never drops a
//      test, never green-washes a red file).
//
// The OLD "waterline makespan < min-lock makespan" control is REMOVED — that assertion encoded the
// superseded speed target ("min lock is +8% slower"). The replacement AC2 asserts the opposite
// direction: the reliability invariant (total ≤ min active budget) holds at every event.
//
// Run:
//   scripts/test.sh plugin/test/suite-scheduler.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  currentCap,
  nextDispatch,
  simulateSchedule,
  classifyAndOrder,
  toSuiteGroup,
  groupsArgToSuiteGroups,
  buildShardPlan,
  divideBudgets,
  canonicalSelection,
  selectionSha256,
  shardConfigSha256,
  resultSha256,
  sha256Hex,
  verifyShardCertificates,
  verifyShardCertDir,
  normFileKey,
  SHARD_CERT_SCHEMA,
  SHARD_FANIN_SCHEMA,
} from "../scripts/suite-scheduler.ts";
import { readPerFileCpuMs } from "../scripts/measure-suite-reporter.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEDULER_CLI = path.join(__dirname, "..", "scripts", "suite-scheduler.ts");
/** The tested checkout — the shard identity (base/candidate SHA) is resolved from a git repo, so the
 *  shard-mode CLI tests point `--root` here while their fixture test FILES live in a temp dir. */
const REPO_ROOT = path.resolve(__dirname, "..", "..");

const empty = () => ({ serial: 0, lowconc: 0, main: 0 });

test("currentCap — the reliability cap: min budget among the groups with ≥1 file running (none ⇒ +∞)", () => {
  const b = { serial: 8, lowconc: 4, main: 28 };
  // No group active ⇒ no total limit (+∞) — the per-group budgets decide who starts first.
  assert.equal(currentCap(b, { serial: 0, lowconc: 0, main: 0 }), Infinity);
  // Only serial active ⇒ cap = serial budget.
  assert.equal(currentCap(b, { serial: 3, lowconc: 0, main: 0 }), 8);
  // serial + lowconc active ⇒ cap = min(8, 4) = 4 (the lowconc tier dominates).
  assert.equal(currentCap(b, { serial: 3, lowconc: 1, main: 0 }), 4);
  // All three active ⇒ cap = min(8, 4, 28) = 4.
  assert.equal(currentCap(b, { serial: 3, lowconc: 1, main: 5 }), 4);
  // Only main active ⇒ cap = main budget (main recovers its full budget once the low tiers drain).
  assert.equal(currentCap(b, { serial: 0, lowconc: 0, main: 12 }), 28);
});

test("nextDispatch — total ≤ cap: serial fills to its budget first, lowconc/main blocked while it holds the cap", () => {
  const budgets = { serial: 8, lowconc: 4, main: 28 };
  const queues = {
    serial: Array.from({ length: 8 }, (_, i) => `s${i}`),
    lowconc: Array.from({ length: 4 }, (_, i) => `l${i}`),
    main: Array.from({ length: 28 }, (_, i) => `m${i}`),
  };
  const active = empty();
  const started = nextDispatch(budgets, queues, active);
  // Nothing active ⇒ no cap ⇒ serial fills to its OWN budget (8) first.
  assert.equal(active.serial, 8, "serial fills to its budget first (nothing active ⇒ no cap)");
  assert.equal(active.lowconc, 0, "lowconc cannot start while serial holds 8 = the cap (min(8)=8)");
  assert.equal(active.main, 0, "main cannot start while serial holds 8 = the cap");
  assert.equal(started.length, 8);
});

test("nextDispatch — a low tier becoming active lowers the cap below the pre-start total (no overshoot)", () => {
  const budgets = { serial: 8, lowconc: 4, main: 28 };
  // serial is at 7 (just below its budget). lowconc (budget 4) may NOT start: its post-start cap
  // would be min(8, 4) = 4 < 7 + 1 = 8. main (budget 28) MAY fill to total 8 (cap = min(8, 28) = 8).
  const active = { serial: 7, lowconc: 0, main: 0 };
  const queues = { serial: [], lowconc: ["l1"], main: ["m1"] };
  const started = nextDispatch(budgets, queues, active);
  assert.deepEqual(started.map((s) => s.group), ["main"], "main fills the headroom, lowconc is blocked by its own lower cap");
  assert.equal(active.main, 1);
  assert.equal(active.lowconc, 0, "lowconc blocked: post-start total 8 > its cap 4");
  // Once serial drains to 3, lowconc may start ONE (total 4 = cap 4), and no more.
  const active2 = { serial: 3, lowconc: 0, main: 0 };
  const queues2 = { serial: [], lowconc: ["l1", "l2"], main: [] };
  const started2 = nextDispatch(budgets, queues2, active2);
  assert.deepEqual(started2.map((s) => s.group), ["lowconc"], "lowconc starts once serial ≤ 3");
  assert.equal(active2.lowconc, 1, "exactly one lowconc starts (total 4 = cap 4)");
  assert.equal(active2.serial, 3);
});

test("simulateSchedule — reliability invariant: total ≤ min active budget at every event (AC2)", () => {
  const budgets = { serial: 8, lowconc: 4, main: 28 };
  const groups = {
    serial: Array.from({ length: 8 }, (_, i) => `s${i}`),
    lowconc: Array.from({ length: 4 }, (_, i) => `l${i}`),
    main: Array.from({ length: 20 }, (_, i) => `m${i}`),
  };
  const durations = new Map();
  for (const f of groups.serial) durations.set(f, 100);
  for (const f of groups.lowconc) durations.set(f, 50);
  for (const f of groups.main) durations.set(f, 10);

  const r = simulateSchedule(budgets, groups, durations);
  assert.ok(r.trace.length > 0, "the simulation must produce a per-event trace");
  for (const snap of r.trace) {
    if (Number.isFinite(snap.cap)) {
      assert.ok(
        snap.total <= snap.cap,
        `total ${snap.total} must be ≤ cap ${snap.cap} at every event`,
      );
    }
  }
  // Meaningfulness guard (hard rule 4): the cap must actually BIND at the lowest active tier
  // (lowconc budget 4) during the run — the assertion is not "total ≤ +∞ everywhere".
  assert.ok(
    r.trace.some((s) => s.cap === budgets.lowconc),
    "the cap must actually bind at the lowest active tier (lowconc=4) during the run",
  );
});

test("simulateSchedule — pass/fail-neutral: every file is dispatched EXACTLY once (membership unchanged)", () => {
  const budgets = { serial: 2, lowconc: 2, main: 4 };
  const groups = { serial: ["s1", "s2"], lowconc: ["l1"], main: ["m1", "m2", "m3"] };
  const durations = new Map([["s1", 5], ["s2", 5], ["l1", 3], ["m1", 2], ["m2", 2], ["m3", 2]]);
  const r = simulateSchedule(budgets, groups, durations);
  const seen = r.events.map((e) => e.file).sort();
  const all = [...groups.serial, ...groups.lowconc, ...groups.main].sort();
  assert.deepEqual(seen, all, "the scheduler reorders at most — it can never drop or duplicate a file");
});

test("AC3 regression — after serial/lowconc drain, main recovers its FULL budget (no permanent slow-down)", () => {
  // The reliability cap must not REMEMBER tiers that have already drained: once serial (budget 8)
  // and lowconc (budget 4) are gone, main (budget 28) runs at its own full budget.
  const budgets = { serial: 8, lowconc: 4, main: 28 };
  const active = empty();
  const queues = {
    serial: [],
    lowconc: [],
    main: Array.from({ length: 28 }, (_, i) => `m${i}`),
  };
  const started = nextDispatch(budgets, queues, active);
  assert.equal(active.main, 28, "main runs at its full budget once serial/lowconc are drained");
  assert.equal(started.length, 28);
  assert.equal(active.serial, 0);
  assert.equal(active.lowconc, 0);
});

// ── classification + LPT layer (gap-suite-classification-lpt-scheduler-ts-ization) ────────────────
// The scheduler's input contract is now the RAW deduped file list; classification (product+engine → main,
// serial → serial, lowconc → lowconc) and LPT ordering live inside classifyAndOrder. These tests prove
// the bucket mapping, the --groups filter, and that classification is byte-consistent with the metadata
// modes' single-pass classifier.

test("toSuiteGroup — product/engine collapse to main; serial/lowconc map 1:1", () => {
  assert.equal(toSuiteGroup("product"), "main");
  assert.equal(toSuiteGroup("engine"), "main");
  assert.equal(toSuiteGroup("serial"), "serial");
  assert.equal(toSuiteGroup("lowconc"), "lowconc");
});

test("groupsArgToSuiteGroups — product/engine → main, serial/lowconc 1:1, an unknown token matches nothing", () => {
  assert.deepEqual([...groupsArgToSuiteGroups("product,engine,serial,lowconc")].sort(), ["lowconc", "main", "serial"]);
  assert.deepEqual([...groupsArgToSuiteGroups("product,engine")], ["main"]);
  assert.deepEqual([...groupsArgToSuiteGroups("serial")], ["serial"]);
  assert.deepEqual([...groupsArgToSuiteGroups("bogus")], [], "a bogus --group selects no files (same as the old select_files over an unknown group)");
});

test("classifyAndOrder — raw files classify into buckets, --groups filters, LPT fails open on an absent carrier", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-classify-"));
  try {
    const serial = path.join(dir, "s.test.mjs");
    const low = path.join(dir, "l.test.mjs");
    const main1 = path.join(dir, "m1.test.mjs");
    fs.writeFileSync(serial, "// @test-group serial\nimport { test } from 'node:test';\ntest('s', () => {});\n");
    fs.writeFileSync(low, "// @test-group lowconc\nimport { test } from 'node:test';\ntest('l', () => {});\n");
    fs.writeFileSync(main1, "import { test } from 'node:test';\ntest('m', () => {});\n");
    const all = classifyAndOrder([serial, low, main1], { root: dir, rounds: 3, lptEnabled: true });
    assert.deepEqual(all.serial, [serial]);
    assert.deepEqual(all.lowconc, [low]);
    assert.deepEqual(all.main, [main1]);
    const mainOnly = classifyAndOrder([serial, low, main1], { root: dir, rounds: 3, lptEnabled: true, groups: "product,engine" });
    assert.deepEqual(mainOnly.serial, [], "--groups product,engine excludes serial");
    assert.deepEqual(mainOnly.lowconc, [], "--groups product,engine excludes lowconc");
    assert.deepEqual(mainOnly.main, [main1]);
    // lptEnabled=false keeps the classification but skips the carrier read (scheduling-only, unchanged).
    const noLpt = classifyAndOrder([serial, low, main1], { root: dir, rounds: 3, lptEnabled: false });
    assert.deepEqual(noLpt.main, [main1]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// gap-suite-heavy-files-and-phase-concurrency-under-16g-pressure-baseline-comparison — the DECLARED
// heavy bucket. The partition must be a MOVE, never a copy (a file run twice is the silent failure the
// planned-vs-terminal completeness dimension cannot see), it must respect the --groups selection, and
// the tail must actually bound the co-run count.
test("classifyAndOrder — the declared heavy set is PARTITIONED out of the selected buckets (moved, never duplicated)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-heavy-"));
  try {
    const serial = path.join(dir, "s.test.mjs");
    const low = path.join(dir, "l.test.mjs");
    const main1 = path.join(dir, "m1.test.mjs");
    const main2 = path.join(dir, "m2.test.mjs");
    for (const f of [serial, low, main1, main2]) {
      fs.writeFileSync(f, "import { test } from 'node:test';\ntest('t', () => {});\n");
    }
    fs.writeFileSync(serial, "// @test-group serial\nimport { test } from 'node:test';\ntest('t', () => {});\n");
    fs.writeFileSync(low, "// @test-group lowconc\nimport { test } from 'node:test';\ntest('t', () => {});\n");
    let heavySeen = null;
    const q = classifyAndOrder([serial, low, main1, main2], {
      root: dir,
      rounds: 3,
      lptEnabled: false,
      heavyFiles: new Set([main1, main2]),
      onHeavy: (h) => { heavySeen = h; },
    });
    assert.deepEqual(heavySeen?.slice().sort(), [main1, main2].sort(), "both declared files are in the heavy bucket");
    assert.deepEqual(q.main, [], "…and NEITHER remains in its scheduled bucket (a copy would run it twice)");
    assert.deepEqual(q.serial, [serial]);
    assert.deepEqual(q.lowconc, [low]);
    // Membership across the two outputs is exactly the input set — nothing dropped, nothing doubled.
    const all = [...q.serial, ...q.lowconc, ...q.main, ...(heavySeen ?? [])].slice().sort();
    assert.deepEqual(all, [serial, low, main1, main2].slice().sort());
    // The --groups filter still governs: a heavy file the selection excludes never enters the bucket.
    let filteredHeavy = null;
    const filtered = classifyAndOrder([serial, low, main1, main2], {
      root: dir,
      rounds: 3,
      lptEnabled: false,
      groups: "product,engine",
      heavyFiles: new Set([low, main1]),
      onHeavy: (h) => { filteredHeavy = h; },
    });
    assert.deepEqual(filteredHeavy, [main1], "the excluded lowconc file is not dragged into the heavy tail");
    assert.deepEqual(filtered.serial, []);
    assert.deepEqual(filtered.lowconc, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ⛔ PRODUCTION-SHAPE regression (2026-10-16, measured): the SELECTED list arrives ABSOLUTE
// (`test.sh --list-files` emits absolute paths) while the DECLARED heavy set is REPO-RELATIVE (the
// runner reads `perFile[].file` from the round record). The test above feeds absolute paths on BOTH
// sides, so it stayed green while production partitioned 0 heavy files in EVERY round
// (`scheduler: heavy=0≤1` with 5 files declared) — the fixture-only shape of 硬规则 4 推论三.
test("classifyAndOrder — an ABSOLUTE selected list still meets a REPO-RELATIVE heavy set (production spelling)", () => {
  // PRODUCTION SHAPE: the suite runs in a TASK WORKTREE (`filesRoot`) while the LPT/memory carriers
  // live in the MAIN checkout (`root`) — the two roots DIFFER, and `root` is not a prefix of the
  // selected paths at all. Anchoring normalization on `root` (the first version of this fix, measured
  // still-0 in production) leaves every absolute key unmatched.
  const mainCheckout = fs.mkdtempSync(path.join(os.tmpdir(), "sched-heavy-main-"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-heavy-mixed-"));
  try {
    fs.mkdirSync(path.join(dir, "plugin", "test"), { recursive: true });
    const absHeavy = path.join(dir, "plugin", "test", "ac341.test.mjs");
    const absLight = path.join(dir, "plugin", "test", "other.test.mjs");
    for (const f of [absHeavy, absLight]) fs.writeFileSync(f, "import { test } from 'node:test';\ntest('t', () => {});\n");
    // The selected list is what test.sh hands the scheduler: ABSOLUTE, under the TESTED checkout.
    // The heavy set is what the runner computed from the round record: REPO-RELATIVE.
    let heavySeen = null;
    const q = classifyAndOrder([absHeavy, absLight], {
      root: mainCheckout,
      filesRoot: dir,
      rounds: 3,
      lptEnabled: false,
      heavyFiles: new Set(["plugin/test/ac341.test.mjs"]),
      onHeavy: (h) => { heavySeen = h; },
    });
    assert.deepEqual(heavySeen, [absHeavy], "the repo-relative declaration must match the absolute selection");
    assert.deepEqual(q.main, [absLight], "…and the heavy file is MOVED out of its bucket, not copied");
    // Negative control: a key that is genuinely OUTSIDE root must NOT be merged into a same-named file.
    let outsideSeen = null;
    classifyAndOrder([absHeavy], {
      root: mainCheckout,
      filesRoot: dir,
      rounds: 3,
      lptEnabled: false,
      heavyFiles: new Set(["../outside/ac341.test.mjs"]),
      onHeavy: (h) => { outsideSeen = h; },
    });
    assert.deepEqual(outsideSeen, [], "an out-of-root key is not normalized into the selection");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(mainCheckout, { recursive: true, force: true });
  }
});

test("classifyAndOrder — no declared heavy set ⇒ an empty partition (the mechanism is OFF, not a default bound)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-heavy-off-"));
  try {
    const f = path.join(dir, "m.test.mjs");
    fs.writeFileSync(f, "import { test } from 'node:test';\ntest('t', () => {});\n");
    let seen = "unset";
    const q = classifyAndOrder([f], { root: dir, rounds: 3, lptEnabled: false, onHeavy: (h) => { seen = h; } });
    assert.deepEqual(seen, [], "an undeclared heavy set partitions nothing");
    assert.deepEqual(q.main, [f], "…and every file keeps its scheduled bucket");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// gap-suite-main-phase-scheduling-slack-after-floor-drop — the report is what makes "no carrier ⇒ the
// order below is the INPUT order" distinguishable from "the order really changed". Both cases emit a
// perfectly well-formed list of the right length, so a caller that infers reordering from the output
// shape logs a reorder that never happened (硬规则 3b) — which is exactly what the suite did on CI.
test("classifyAndOrder — report distinguishes a REAL reorder from the fail-open identity order, and the committed baseline backstops an absent live carrier", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-report-"));
  try {
    const mk = (name, group) => {
      const p = path.join(dir, name);
      fs.writeFileSync(p, `// @test-group ${group}\nimport { test } from 'node:test';\ntest('t', () => {});\n`);
      return p;
    };
    const files = ["m-a", "m-b", "m-c"].map((n) => mk(`${n}.test.mjs`, "product"));

    // (1) live carrier absent, no baseline ⇒ provenance=none AND mainReordered=false (fail-open identity)
    let seen;
    const none = classifyAndOrder(files, { root: dir, rounds: 3, lptEnabled: true, onReport: (r) => (seen = r) });
    assert.equal(seen.provenance, "none", "an absent carrier must be REPORTED as none, not left implicit");
    assert.equal(seen.entries, 0);
    assert.equal(seen.mainReordered, false, "the identity order must never be reported as a reorder");
    assert.deepEqual(none.main, files, "and the emitted order really is the input order");

    // (2) disabled ⇒ its own provenance value (not "none" — "not evaluated" ≠ "evaluated and empty")
    classifyAndOrder(files, { root: dir, rounds: 3, lptEnabled: false, onReport: (r) => (seen = r) });
    assert.equal(seen.provenance, "disabled");

    // (3) baseline backstops the absent live carrier ⇒ the main bucket IS reordered longest-first
    const baseline = path.join(dir, "baseline.json");
    fs.writeFileSync(baseline, JSON.stringify({ durations: { "m-a.test.mjs": 100, "m-b.test.mjs": 9000, "m-c.test.mjs": 500 } }));
    const ordered = classifyAndOrder(files, { root: dir, rounds: 3, lptEnabled: true, baseline, onReport: (r) => (seen = r) });
    assert.equal(seen.provenance, "committed-baseline", "the baseline is a NAMED provenance, never silently == live");
    assert.equal(seen.entries, 3);
    assert.equal(seen.mainReordered, true, "with real durations the shortest tuple order must change");
    assert.deepEqual(ordered.main.map((f) => path.basename(f)), ["m-b.test.mjs", "m-c.test.mjs", "m-a.test.mjs"],
      "longest-known first: b(9000) c(500) a(100)");

    // (4) the LIVE carrier still wins when both exist (a stale baseline can never override live data)
    fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".quay", "verification-round.jsonl"),
      files.map((f) => JSON.stringify({ perFile: [{ file: f, durationMs: path.basename(f) === "m-c.test.mjs" ? 9999 : 1 }] })).join("\n") + "\n");
    const live = classifyAndOrder(files, { root: dir, rounds: 3, lptEnabled: true, baseline, onReport: (r) => (seen = r) });
    assert.equal(seen.provenance, "rolling-carrier");
    assert.deepEqual(live.main.map((f) => path.basename(f)), ["m-c.test.mjs", "m-a.test.mjs", "m-b.test.mjs"],
      "live durations decide the order, not the committed baseline");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runScheduler — pass/fail-neutral execution: exit aggregate = failed-file count (one red, one green)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-probe-"));
  try {
    const okFile = path.join(dir, "ok.test.mjs");
    const badFile = path.join(dir, "bad.test.mjs");
    fs.writeFileSync(okFile, 'import { test } from "node:test";\ntest("passes", () => {});\n');
    fs.writeFileSync(badFile, 'import { test } from "node:test";\ntest("fails", () => { throw new Error("boom"); });\n');

    // The CLI runs as a SUBPROCESS, never in-process: runScheduler composes spec→stdout, and an
    // in-process call would leak the red probe's `✖ fails` + `Error: boom` into THIS file's stdout
    // (the outer full-suite grep would then count a phantom red — the exact leak that reddened the
    // prior fan-in run's `ℹ fail 1` on a `/tmp/sched-probe-*/bad.test.mjs`). A subprocess captures
    // that spec output in `r.stdout`/`r.stderr` where it cannot pollute the outer stream.
    // NODE_TEST_* is stripped so the CLI's run({isolation:"process"}) children are not mistaken for
    // nested test workers (which would skip their files and report a false green).
    const childEnv = { ...process.env };
    for (const k of Object.keys(childEnv)) {
      // Also scrub the shard-mode env: a suite run under QUAY_SUITE_SHARDS would otherwise make
      // every INNER scheduler spawn in this file enter shard mode against its temp root (no git
      // identity ⇒ the fan-in refuses, and the inner test reds for a reason it never asked for).
      if (k.startsWith("NODE_TEST_") || k.startsWith("QUAY_SUITE_SHARD")) delete childEnv[k];
    }
    // The scheduler now takes a RAW file list (one path per line) — classification + LPT live inside
    // (gap-suite-classification-lpt-scheduler-ts-ization). Both files are undeclared ⇒ engine ⇒ main.
    const manifest = `${okFile}\n${badFile}\n`;
    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCHEDULER_CLI,
        "--root", dir, "--main-root", dir,
        "--serial-concurrency", "1", "--lowconc-concurrency", "1", "--main-concurrency", "2",
        "--groups", "product,engine"],
      { input: manifest, encoding: "utf8", env: childEnv },
    );
    assert.equal(r.status, 1, `one failing file ⇒ exit 1 (stderr: ${r.stderr})`);
    assert.match(r.stderr, new RegExp(`__PERFILE__ .* ${badFile} passed=false`), "the failing file is flagged passed=false");
    assert.match(r.stderr, new RegExp(`__PERFILE__ .* ${okFile} passed=true`), "the passing file is flagged passed=true");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// gap-suite-heavy-files-and-phase-concurrency-under-16g-pressure-baseline-comparison — the heavy
// tail's TWO load-bearing properties, measured by wall-clock overlap (not by reading the schedule):
// (1) heavy files never co-run beyond the DECLARED bound, and (2) the tail runs AFTER the body — so
// the bucket's peak can never be additive with the main phase's, which is the whole point under a
// memory ceiling. Each probe appends its own START/END wall stamps to one shared trace file.
test("runScheduler — the declared heavy tail runs AFTER the body and never co-runs beyond its bound", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-heavy-run-"));
  const trace = path.join(dir, "trace.txt");
  try {
    const probe = (name) =>
      `import { test } from "node:test";\nimport fs from "node:fs";\n` +
      `test(${JSON.stringify(name)}, async () => {\n` +
      `  fs.appendFileSync(process.env.HEAVY_TRACE, "S ${name} " + Date.now() + "\\n");\n` +
      `  await new Promise((r) => setTimeout(r, 400));\n` +
      `  fs.appendFileSync(process.env.HEAVY_TRACE, "E ${name} " + Date.now() + "\\n");\n` +
      `});\n`;
    const body1 = path.join(dir, "body1.test.mjs");
    const body2 = path.join(dir, "body2.test.mjs");
    const heavy1 = path.join(dir, "heavy1.test.mjs");
    const heavy2 = path.join(dir, "heavy2.test.mjs");
    fs.writeFileSync(body1, probe("body1"));
    fs.writeFileSync(body2, probe("body2"));
    fs.writeFileSync(heavy1, probe("heavy1"));
    fs.writeFileSync(heavy2, probe("heavy2"));

    const childEnv = { ...process.env, HEAVY_TRACE: trace, QUAY_SUITE_HEAVY_FILES: `${heavy1}\n${heavy2}`, QUAY_SUITE_HEAVY_MAX_CONCURRENT: "1" };
    for (const k of Object.keys(childEnv)) {
      // Also scrub the shard-mode env: a suite run under QUAY_SUITE_SHARDS would otherwise make
      // every INNER scheduler spawn in this file enter shard mode against its temp root (no git
      // identity ⇒ the fan-in refuses, and the inner test reds for a reason it never asked for).
      if (k.startsWith("NODE_TEST_") || k.startsWith("QUAY_SUITE_SHARD")) delete childEnv[k];
    }
    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCHEDULER_CLI,
        "--root", dir, "--main-root", dir,
        "--serial-concurrency", "2", "--lowconc-concurrency", "2", "--main-concurrency", "2",
        "--groups", "product,engine"],
      { input: `${body1}\n${body2}\n${heavy1}\n${heavy2}\n`, encoding: "utf8", env: childEnv },
    );
    assert.equal(r.status, 0, `all four probes pass ⇒ exit 0 (stderr: ${r.stderr})`);
    assert.match(r.stderr, /scheduler: heavy=2≤1/, "the bucket reports its declared size and bound");

    const spans = new Map();
    for (const line of fs.readFileSync(trace, "utf8").split("\n")) {
      const m = line.trim().match(/^([SE]) (\S+) (\d+)$/);
      if (!m) continue;
      const [, kind, name, ts] = m;
      const span = spans.get(name) ?? {};
      if (kind === "S") span.start = Number(ts);
      else span.end = Number(ts);
      spans.set(name, span);
    }
    for (const name of ["body1", "body2", "heavy1", "heavy2"]) {
      assert.ok(spans.get(name)?.start !== undefined && spans.get(name)?.end !== undefined, `${name} ran exactly once (membership preserved)`);
    }
    const overlap = (a, b) => spans.get(a).start < spans.get(b).end && spans.get(b).start < spans.get(a).end;
    assert.equal(overlap("heavy1", "heavy2"), false, "bound=1 ⇒ the two heavy files never co-run");
    for (const body of ["body1", "body2"]) {
      for (const hv of ["heavy1", "heavy2"]) {
        assert.equal(overlap(body, hv), false, `the heavy tail is not additive with the body (${body} vs ${hv})`);
      }
    }
    // The tail really is a TAIL: every body span ends before every heavy span starts.
    const bodyEnd = Math.max(spans.get("body1").end, spans.get("body2").end);
    const heavyStart = Math.min(spans.get("heavy1").start, spans.get("heavy2").start);
    assert.ok(bodyEnd <= heavyStart, "the body drained before the heavy tail began");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// gap-suite-scheduler-perfile-cpu-emitter-missing — the unified scheduler's __PERFILE__ line was a
// SECOND, independent emission point that never appended cpu_ms (gap-perfile-cpu-cost-collection only
// fixed measure-suite-reporter.mjs's legacy/LPT path). These two tests pin the fix: (1) the scheduler
// REUSES the reporter's single reader (no duplicate read), and (2) an end-to-end subprocess run through
// the unified scheduler path actually emits `cpu_ms=` on its __PERFILE__ line.

test("readPerFileCpuMs — shared single reader exported from measure-suite-reporter.mjs (no duplicate impl in scheduler)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cpu-read-"));
  try {
    const file = path.join(dir, "x.test.mjs");
    // The key MUST be sha256(path.resolve(file))[:16] — byte-identical to per-file-cpu-report.mjs's writer.
    const key = crypto.createHash("sha256").update(path.resolve(file)).digest("hex").slice(0, 16);
    fs.writeFileSync(path.join(dir, `${key}.cpu`), "1234.5\n", "utf8");
    process.env.QUAY_PERFILE_CPU_DIR = dir;
    try {
      assert.equal(readPerFileCpuMs(file), 1234.5, "a written .cpu report reads back as a number");
      // Absent report ⇒ undefined (the caller then OMITS cpu_ms, never fabricates a 0 — 硬规则 3b).
      assert.equal(readPerFileCpuMs(path.join(dir, "absent.test.mjs")), undefined);
    } finally {
      delete process.env.QUAY_PERFILE_CPU_DIR;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runScheduler — unified-scheduler __PERFILE__ line carries cpu_ms (route a preload seam)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-cpu-"));
  const cpuDir = path.join(dir, "cpu");
  try {
    const okFile = path.join(dir, "ok.test.mjs");
    fs.writeFileSync(okFile, 'import { test } from "node:test";\ntest("passes", () => {});\n');
    const childEnv = { ...process.env };
    for (const k of Object.keys(childEnv)) {
      // Also scrub the shard-mode env: a suite run under QUAY_SUITE_SHARDS would otherwise make
      // every INNER scheduler spawn in this file enter shard mode against its temp root (no git
      // identity ⇒ the fan-in refuses, and the inner test reds for a reason it never asked for).
      if (k.startsWith("NODE_TEST_") || k.startsWith("QUAY_SUITE_SHARD")) delete childEnv[k];
    }
    // Wire the route (a) preload seam the same way full-suite-runner.ts's suiteEnv does: the scheduler's
    // run({isolation:"process"}) children inherit NODE_OPTIONS and write their own process.cpuUsage() to
    // QUAY_PERFILE_CPU_DIR on exit; the scheduler's finishFile reads it back via readPerFileCpuMs.
    childEnv.QUAY_PERFILE_CPU_DIR = cpuDir;
    const preload = path.join(__dirname, "..", "scripts", "per-file-cpu-report.mjs");
    childEnv.NODE_OPTIONS = `${childEnv.NODE_OPTIONS ? childEnv.NODE_OPTIONS + " " : ""}--require=${preload}`;

    const manifest = `${okFile}\n`;
    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCHEDULER_CLI,
        "--root", dir, "--main-root", dir,
        "--serial-concurrency", "1", "--lowconc-concurrency", "1", "--main-concurrency", "1",
        "--groups", "product,engine"],
      { input: manifest, encoding: "utf8", env: childEnv },
    );
    assert.equal(r.status, 0, `scheduler should exit 0 (stderr: ${r.stderr})`);
    // The unified scheduler's own __PERFILE__ line must now carry cpu_ms=<digits> — not just the legacy
    // reporter's. This is the exact break that gap-perfile-cpu-cost-collection's unit tests missed.
    assert.match(
      r.stderr,
      new RegExp(`__PERFILE__ .* ${okFile} passed=true .* cpu_ms=[0-9]`),
      `unified-scheduler __PERFILE__ line must carry cpu_ms (stderr: ${r.stderr})`,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// gap-perfile-memory-cost-collection-missing AC5 — the memory mirror of the test above, on the SAME
// production-default path (QUAY_SUITE_SCHEDULER). AC5 forbids repeating
// gap-suite-scheduler-perfile-cpu-emitter-missing's failure mode ("one path verified, the other
// production path never emitted"), so BOTH emission points are pinned by an end-to-end subprocess run.
// This one goes further than mere presence: the fixture allocates a large object, so the assertion is
// that the scheduler's line carries a value that is actually the fixture's PEAK (not a token digit).
test("runScheduler — unified-scheduler __PERFILE__ line carries mem_peak_kb (route a preload seam, memory dimension)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-mem-"));
  const cpuDir = path.join(dir, "cpu");
  try {
    const bigFile = path.join(dir, "big.test.mjs");
    fs.writeFileSync(
      bigFile,
      'import { test } from "node:test";\n' +
        'test("balloon", () => { let b = Buffer.alloc(64 * 1024 * 1024, 1); b.fill(2); b = null; });\n',
    );
    const childEnv = { ...process.env };
    for (const k of Object.keys(childEnv)) {
      // Also scrub the shard-mode env: a suite run under QUAY_SUITE_SHARDS would otherwise make
      // every INNER scheduler spawn in this file enter shard mode against its temp root (no git
      // identity ⇒ the fan-in refuses, and the inner test reds for a reason it never asked for).
      if (k.startsWith("NODE_TEST_") || k.startsWith("QUAY_SUITE_SHARD")) delete childEnv[k];
    }
    // Same route (a) wiring as full-suite-runner.ts's suiteEnv (see the cpu sibling above).
    childEnv.QUAY_PERFILE_CPU_DIR = cpuDir;
    const preload = path.join(__dirname, "..", "scripts", "per-file-cpu-report.mjs");
    childEnv.NODE_OPTIONS = `${childEnv.NODE_OPTIONS ? childEnv.NODE_OPTIONS + " " : ""}--require=${preload}`;

    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCHEDULER_CLI,
        "--root", dir, "--main-root", dir,
        "--serial-concurrency", "1", "--lowconc-concurrency", "1", "--main-concurrency", "1",
        "--groups", "product,engine"],
      { input: `${bigFile}\n`, encoding: "utf8", env: childEnv },
    );
    assert.equal(r.status, 0, `scheduler should exit 0 (stderr: ${r.stderr})`);
    const m = r.stderr.match(new RegExp(`__PERFILE__ .* ${bigFile} passed=true .* mem_peak_kb=([0-9]+)`));
    assert.ok(m, `unified-scheduler __PERFILE__ line must carry mem_peak_kb (stderr: ${r.stderr})`);
    // 64MB allocated ⇒ a node process peak well above the ~60MB baseline. A constant/stub reading
    // (or an exit-time snapshot that already released the buffer) could not reach this.
    assert.ok(
      Number(m[1]) > 90_000,
      `mem_peak_kb must reflect the fixture's real peak (>90000KB); got ${m[1]}KB`,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── gap-suite-parallel-shard-binding — shard plan, certificate binding, fan-in verifier ──────────
// The AC's four negative controls live here (base / candidate / config / test-set). They are
// NEGATIVE CONTROLS, not fixture-only demonstrations of "can produce a hash": each one mutates ONE
// field of ONE real certificate and asserts the fan-in refuses — with `evaluated:true`, i.e. a
// genuine evaluated RED, never "not evaluated" waved through (硬规则 3b).

const SHA_BASE = "a".repeat(40);
const SHA_CAND = "b".repeat(40);
const CFG_HASH = sha256Hex("config-fixture");

/** A well-formed certificate for the fixture round (optionally overridden per field). */
function certFor(files, index, count, over = {}) {
  const assigned = canonicalSelection(files, "");
  const perFile = (over.perFile ?? assigned.map((f) => ({ file: f, passed: true }))).map((p) => ({
    file: p.file,
    passed: p.passed,
  }));
  const exitCode = perFile.some((p) => !p.passed) ? 1 : 0;
  const base = {
    schema: SHARD_CERT_SCHEMA,
    shardIndex: index,
    shardCount: count,
    baseSha: SHA_BASE,
    candidateSha: SHA_CAND,
    configSha256: CFG_HASH,
    selectionSha256: selectionSha256(assigned, ""),
    resultSha256: resultSha256(perFile, exitCode, ""),
    files: assigned,
    perFile,
    counts: { files: perFile.length, failed: perFile.filter((p) => !p.passed).length },
    exitCode,
    startedAtMs: 0,
    endedAtMs: 0,
    wallMs: 0,
  };
  for (const [k, v] of Object.entries(over)) if (k !== "perFile") base[k] = v;
  return base;
}

const FIXTURE_SHARDS = [
  ["plugin/test/a.test.mjs", "plugin/test/d.test.mjs"],
  ["plugin/test/b.test.mjs"],
  ["plugin/test/c.test.mjs"],
];
const FIXTURE_FULL = FIXTURE_SHARDS.flat();
const fixtureExpectations = { shardCount: 3, files: FIXTURE_FULL, root: "", baseSha: SHA_BASE, candidateSha: SHA_CAND, configSha256: CFG_HASH };

test("buildShardPlan — deterministic LPT partition: disjoint, complete, and identical across input spellings/orders", () => {
  const files = ["/r/x.test.mjs", "/r/a.test.mjs", "/r/b.test.mjs", "/r/c.test.mjs"];
  const durations = new Map([
    ["x.test.mjs", 10],
    ["a.test.mjs", 8],
    ["b.test.mjs", 1],
    ["c.test.mjs", 1],
  ]);
  const plan = buildShardPlan(files, 2, durations, "/r");
  assert.equal(plan.length, 2);
  assert.deepEqual(plan.flat().sort(), [...files].sort(), "every file appears exactly once, in its ORIGINAL spelling");
  // LPT greedy: x→s0, a→s1, b→s1 (8 < 10), c→s1 (9 < 10) ⇒ s0={x}, s1={a,b,c}.
  assert.deepEqual(plan[0], ["/r/x.test.mjs"]);
  assert.deepEqual(plan[1], ["/r/a.test.mjs", "/r/b.test.mjs", "/r/c.test.mjs"]);
  // Same plan from the repo-relative spellings and from a shuffled input.
  const rel = buildShardPlan(["x.test.mjs", "a.test.mjs", "b.test.mjs", "c.test.mjs"], 2, durations, "/r");
  assert.deepEqual(rel, [
    ["x.test.mjs"],
    ["a.test.mjs", "b.test.mjs", "c.test.mjs"],
  ]);
  const shuffled = buildShardPlan(["c.test.mjs", "a.test.mjs", "x.test.mjs", "b.test.mjs"], 2, durations, "/r");
  assert.deepEqual(shuffled, rel, "input order must not change the plan");
  // Degenerate counts: more shards than files (some shards are empty, none loses a file) and 1 shard.
  const many = buildShardPlan(files, 6, durations, "/r");
  assert.equal(many.length, 6);
  assert.equal(many.flat().length, files.length);
  assert.deepEqual(buildShardPlan(files, 1, durations, "/r").flat().length, files.length);
});

test("divideBudgets — the parent's aggregate lane budget is DIVIDED across shards (never multiplied)", () => {
  assert.deepEqual(divideBudgets({ serial: 8, lowconc: 4, main: 21 }, 4), { serial: 2, lowconc: 1, main: 5 });
  const d = divideBudgets({ serial: 8, lowconc: 4, main: 21 }, 4);
  assert.ok(d.serial + d.lowconc + d.main <= 33, "the shard arm never gets more lanes than the serial arm");
  assert.deepEqual(divideBudgets({ serial: 1, lowconc: 1, main: 1 }, 8), { serial: 1, lowconc: 1, main: 1 });
});

test("canonicalSelection / selectionSha256 — one file, two spellings, ONE hash (absolute vs repo-relative)", () => {
  assert.deepEqual(canonicalSelection(["/r/plugin/test/x.test.mjs", "plugin/test/x.test.mjs"], "/r"), ["plugin/test/x.test.mjs"]);
  assert.equal(
    selectionSha256(["/r/plugin/test/x.test.mjs", "/r/plugin/test/y.test.mjs"], "/r"),
    selectionSha256(["plugin/test/y.test.mjs", "plugin/test/x.test.mjs"], "/r"),
    "spelling AND order must not change the selection hash",
  );
  assert.notEqual(
    selectionSha256(["plugin/test/x.test.mjs"], "/r"),
    selectionSha256(["plugin/test/x.test.mjs", "plugin/test/y.test.mjs"], "/r"),
    "a different set must change the hash",
  );
});

test("shardConfigSha256 — identical effective config ⇒ identical hash; every bound field changes it", () => {
  const base = {
    shardCount: 4,
    budgetsPerShard: { serial: 2, lowconc: 1, main: 5 },
    groups: "product,engine,serial,lowconc",
    lptEnabled: true,
    lptRounds: 3,
    baseline: "/r/.quay/lpt-baseline.json",
    heavyFiles: ["plugin/test/h1.test.mjs", "plugin/test/h2.test.mjs"],
    heavyMaxConcurrent: 1,
    testNamePatterns: [],
    nodeVersion: "v24.0.0",
  };
  const h = shardConfigSha256(base);
  assert.equal(shardConfigSha256({ ...base, heavyFiles: [...base.heavyFiles].reverse() }), h, "member ORDER is not a config difference");
  const variants = [
    { shardCount: 2 },
    { budgetsPerShard: { serial: 3, lowconc: 1, main: 5 } },
    { groups: "product,engine" },
    { lptEnabled: false },
    { lptRounds: 5 },
    { baseline: null },
    { heavyFiles: [] },
    { heavyMaxConcurrent: null },
    { testNamePatterns: ["ac-1"] },
    { nodeVersion: "v25.0.0" },
  ];
  for (const v of variants) {
    assert.notEqual(shardConfigSha256({ ...base, ...v }), h, `config hash must bind ${JSON.stringify(Object.keys(v))}`);
  }
});

test("verifyShardCertificates — a complete, consistent shard set is ACCEPTED (ok, evaluated, full verdict aggregation)", () => {
  const certs = FIXTURE_SHARDS.map((files, i) => certFor(files, i, 3));
  const v = verifyShardCertificates(certs, fixtureExpectations);
  assert.equal(v.evaluated, true);
  assert.deepEqual(v.mismatches, []);
  assert.equal(v.ok, true);
  assert.equal(v.files, FIXTURE_FULL.length);
  assert.deepEqual(v.failedFiles, []);
  assert.equal(v.verdicts["plugin/test/b.test.mjs"], true);
  // A failed file in one shard is aggregated (and makes the round non-green at the fan-in).
  const withFail = FIXTURE_SHARDS.map((files, i) =>
    i === 1 ? certFor(files, i, 3, { perFile: [{ file: files[0], passed: false }] }) : certFor(files, i, 3),
  );
  const vf = verifyShardCertificates(withFail, fixtureExpectations);
  assert.equal(vf.ok, true, "a failed FILE is a red round, not a broken certificate set");
  assert.deepEqual(vf.failedFiles, ["plugin/test/b.test.mjs"]);
});

test("verifyShardCertificates AC2 负控 ①base ②candidate ③config ④test-set — each splice is a HARD red, never not-evaluated", () => {
  const good = () => FIXTURE_SHARDS.map((files, i) => certFor(files, i, 3));

  // ① base: one shard ran on another base ⇒ the shards disagree on baseSha.
  {
    const certs = good();
    certs[1] = { ...certs[1], baseSha: "c".repeat(40) };
    const v = verifyShardCertificates(certs, fixtureExpectations);
    assert.equal(v.evaluated, true, "a mismatch must be EVALUATED — 'not evaluated' would share the shape of a pass");
    assert.equal(v.ok, false);
    assert.ok(v.mismatches.some((m) => m.kind === "base"), `expected a base mismatch, got ${JSON.stringify(v.mismatches)}`);
  }
  // ② candidate: one shard ran on another candidate commit.
  {
    const certs = good();
    certs[2] = { ...certs[2], candidateSha: "d".repeat(40) };
    const v = verifyShardCertificates(certs, fixtureExpectations);
    assert.equal(v.evaluated, true);
    assert.equal(v.ok, false);
    assert.ok(v.mismatches.some((m) => m.kind === "candidate"), JSON.stringify(v.mismatches));
  }
  // ③ config: one shard ran with a different suite configuration.
  {
    const certs = good();
    certs[0] = { ...certs[0], configSha256: sha256Hex("another-config") };
    const v = verifyShardCertificates(certs, fixtureExpectations);
    assert.equal(v.evaluated, true);
    assert.equal(v.ok, false);
    assert.ok(v.mismatches.some((m) => m.kind === "config"), JSON.stringify(v.mismatches));
  }
  // ④ test-set: shard 0 claims a file that shard 1 also ran (its own selection hash is recomputed so
  //    the splice is INTERNALLY consistent — only the union check can catch it).
  {
    const certs = good();
    const moved = [certs[0].files[0], certs[1].files[0]];
    certs[0] = {
      ...certs[0],
      files: moved,
      selectionSha256: selectionSha256(moved, ""),
      perFile: [...certs[0].perFile, { file: certs[1].files[0], passed: true }],
      counts: { files: certs[0].perFile.length + 1, failed: 0 },
      resultSha256: resultSha256([...certs[0].perFile, { file: certs[1].files[0], passed: true }], 0, ""),
    };
    const v = verifyShardCertificates(certs, fixtureExpectations);
    assert.equal(v.evaluated, true);
    assert.equal(v.ok, false);
    assert.ok(v.mismatches.some((m) => m.kind === "overlap"), JSON.stringify(v.mismatches));
  }
  // A dropped file (shard 1's only file vanishes from its selection) ⇒ missing-file.
  {
    const certs = good();
    certs[1] = { ...certs[1], files: [], perFile: [], selectionSha256: selectionSha256([], ""), counts: { files: 0, failed: 0 }, resultSha256: resultSha256([], 0, "") };
    const v = verifyShardCertificates(certs, fixtureExpectations);
    assert.equal(v.evaluated, true);
    assert.equal(v.ok, false);
    assert.ok(v.mismatches.some((m) => m.kind === "missing-file"), JSON.stringify(v.mismatches));
  }
});

test("verifyShardCertificates — zero certificates / a missing shard / a tampered result are never a pass", () => {
  const none = verifyShardCertificates([], fixtureExpectations);
  assert.equal(none.evaluated, false, "nothing read ⇒ NOT evaluated");
  assert.equal(none.ok, false, "⛔ not-evaluated must not be shaped like a pass");
  assert.ok(none.mismatches.some((m) => m.kind === "incomplete"));

  const missing = verifyShardCertificates([certFor(FIXTURE_SHARDS[0], 0, 3), certFor(FIXTURE_SHARDS[2], 2, 3)], fixtureExpectations);
  assert.equal(missing.evaluated, true);
  assert.equal(missing.ok, false);
  assert.ok(missing.mismatches.some((m) => m.kind === "missing-shard" && m.shard === 1), JSON.stringify(missing.mismatches));

  // A result hash that no longer matches its own payload (a verdict was edited after the run).
  const certs = FIXTURE_SHARDS.map((files, i) => certFor(files, i, 3));
  certs[0] = { ...certs[0], perFile: [{ file: certs[0].files[0], passed: false }] };
  const tampered = verifyShardCertificates(certs, fixtureExpectations);
  assert.equal(tampered.ok, false);
  assert.ok(tampered.mismatches.some((m) => m.kind === "result"), JSON.stringify(tampered.mismatches));
});

test("shard mode CLI — a REAL 3-shard run is fan-ined from disk; the verifier CLI re-verifies it, and the four splices exit 1", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-shard-"));
  const certsDir = path.join(dir, "certs");
  const files = [];
  for (const name of ["fa", "fb", "fc"]) {
    const f = path.join(dir, `${name}.test.mjs`);
    fs.writeFileSync(f, `import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("${name}", () => { assert.equal(1, 1); });\n`);
    files.push(f);
  }
  const childEnv = { ...process.env };
  for (const k of Object.keys(childEnv)) {
    if (k.startsWith("NODE_TEST_") || k.startsWith("QUAY_SUITE_SHARD")) delete childEnv[k];
  }
  delete childEnv.QUAY_SUITE_SHARDS;
  const runSchedulerCli = (args, input) =>
    spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", SCHEDULER_CLI, ...args], {
      input,
      encoding: "utf8",
      env: childEnv,
    });
  try {
    // The REAL run: 3 shards, each child writes its own certificate; the parent verifies from disk.
    const r = runSchedulerCli(
      [
        "--root", REPO_ROOT, "--main-root", REPO_ROOT,
        "--serial-concurrency", "2", "--lowconc-concurrency", "2", "--main-concurrency", "3",
        "--shards", "3", "--shard-certs-dir", certsDir,
      ],
      `${files.join("\n")}\n`,
    );
    assert.equal(r.status, 0, `a complete shard run must be accepted (stderr: ${r.stderr})`);
    assert.match(r.stderr, /__SHARD_FANIN__ evaluated=true ok=true shards=3 files=3 failed=0/, r.stderr);
    const certNames = fs.readdirSync(certsDir).filter((n) => /^shard-\d+\.json$/.test(n)).sort();
    assert.equal(certNames.length, 3, `3 shard certificates: ${certNames}`);
    const certs = certNames.map((n) => JSON.parse(fs.readFileSync(path.join(certsDir, n), "utf8")));
    for (const [i, c] of certs.entries()) {
      assert.equal(c.schema, SHARD_CERT_SCHEMA);
      assert.equal(c.shardIndex, i);
      assert.equal(c.shardCount, 3);
      // AC2 — the FIVE binding fields are all present on every shard certificate.
      assert.match(c.baseSha, /^[0-9a-f]{40}$/, `shard ${i} baseSha`);
      assert.match(c.candidateSha, /^[0-9a-f]{40}$/, `shard ${i} candidateSha`);
      assert.match(c.configSha256, /^[0-9a-f]{64}$/, `shard ${i} configSha256`);
      assert.match(c.selectionSha256, /^[0-9a-f]{64}$/, `shard ${i} selectionSha256`);
      assert.match(c.resultSha256, /^[0-9a-f]{64}$/, `shard ${i} resultSha256`);
      assert.equal(c.counts.files, c.files.length);
      assert.equal(c.files.length, 1, "3 files over 3 shards partitions into one each");
    }
    assert.equal(new Set(certs.map((c) => c.baseSha)).size, 1, "all shards bind ONE base");
    assert.equal(new Set(certs.map((c) => c.candidateSha)).size, 1, "all shards bind ONE candidate");
    assert.equal(new Set(certs.map((c) => c.configSha256)).size, 1, "all shards bind ONE config");
    assert.deepEqual(certs.flatMap((c) => c.files).sort(), [...files].sort(), "the shard selections partition the full set");

    const manifest = JSON.parse(fs.readFileSync(path.join(certsDir, "fan-in.json"), "utf8"));
    assert.equal(manifest.schema, SHARD_FANIN_SCHEMA);
    assert.equal(manifest.verdict.ok, true);
    assert.equal(manifest.verdict.evaluated, true);

    // The verifier CLI re-derives the verdict FROM DISK (the same decision a later auditor gets).
    const verified = runSchedulerCli(["--verify-shard-certs", certsDir], "");
    assert.equal(verified.status, 0, `fan-in must re-verify green (stderr: ${verified.stderr})`);
    const vJson = JSON.parse(verified.stdout);
    assert.deepEqual([vJson.evaluated, vJson.ok, vJson.files], [true, true, 3]);

    // The four splice controls THROUGH THE CLI: copy the round, mutate one field, expect exit 1.
    const copyRound = (tag) => {
      const d = path.join(dir, `splice-${tag}`);
      fs.cpSync(certsDir, d, { recursive: true });
      return d;
    };
    const mutate = (d, name, fn) => {
      const p = path.join(d, name);
      const cert = JSON.parse(fs.readFileSync(p, "utf8"));
      fs.writeFileSync(p, `${JSON.stringify(fn(cert), null, 2)}\n`, "utf8");
    };
    const cases = [
      ["base", "shard-0.json", (c) => ({ ...c, baseSha: "e".repeat(40) }), "base"],
      ["candidate", "shard-1.json", (c) => ({ ...c, candidateSha: "f".repeat(40) }), "candidate"],
      ["config", "shard-2.json", (c) => ({ ...c, configSha256: sha256Hex("spliced-config") }), "config"],
      [
        "test-set",
        "shard-0.json",
        (c) => {
          const extra = JSON.parse(fs.readFileSync(path.join(certsDir, "shard-1.json"), "utf8")).files[0];
          const files = [...c.files, extra].sort();
          const perFile = [...c.perFile, { file: extra, passed: true }];
          return {
            ...c,
            files,
            perFile,
            counts: { files: perFile.length, failed: 0 },
            selectionSha256: selectionSha256(files, ""),
            resultSha256: resultSha256(perFile, 0, ""),
          };
        },
        "overlap",
      ],
    ];
    for (const [tag, name, fn, expectedKind] of cases) {
      const d = copyRound(tag);
      mutate(d, name, fn);
      const res = runSchedulerCli(["--verify-shard-certs", d], "");
      assert.equal(res.status, 1, `splice '${tag}' must exit 1 (stdout: ${res.stdout})`);
      const parsed = JSON.parse(res.stdout);
      assert.equal(parsed.evaluated, true, `splice '${tag}' must be EVALUATED, not 'not evaluated'`);
      assert.equal(parsed.ok, false);
      assert.ok(
        parsed.mismatches.some((m) => m.kind === expectedKind),
        `splice '${tag}' must report kind '${expectedKind}'; got ${JSON.stringify(parsed.mismatches)}`,
      );
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("shard mode CLI — a FAILING file inside a shard is red, but the certificates still verify (the failure travels as a verdict, not as a broken binding)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-shard-red-"));
  const f = path.join(dir, "boom.test.mjs");
  fs.writeFileSync(f, 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("boom", () => { assert.equal(1, 2); });\n');
  const childEnv = { ...process.env };
  for (const k of Object.keys(childEnv)) {
    if (k.startsWith("NODE_TEST_") || k.startsWith("QUAY_SUITE_SHARD")) delete childEnv[k];
  }
  delete childEnv.QUAY_SUITE_SHARDS;
  try {
    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCHEDULER_CLI,
        "--root", REPO_ROOT, "--main-root", REPO_ROOT,
        "--serial-concurrency", "1", "--lowconc-concurrency", "1", "--main-concurrency", "2",
        "--shards", "2", "--shard-certs-dir", path.join(dir, "certs")],
      { input: `${f}\n`, encoding: "utf8", env: childEnv },
    );
    assert.equal(r.status, 1, `a failed file must make the shard round red (stderr: ${r.stderr})`);
    assert.match(r.stderr, /__SHARD_FANIN__ evaluated=true ok=true shards=2 files=1 failed=1/, r.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ══ gap-fan-in-failure-signature-empty-marker-absorbs-tap — the scheduler emission point (AC4) ══════
// The scheduler is the PRODUCTION DEFAULT since 2026-08-31, so a token written only by the reporter's
// legacy/LPT path would be dark exactly where it matters — the same one-sided fix
// gap-suite-scheduler-perfile-cpu-emitter-missing punished. Both arms are read from a REAL run.
test("AC4 — the unified scheduler writes the failure sidecar for the FAILING file only, from the shared helpers", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-failure-token-"));
  try {
    const okFile = path.join(dir, "oktoken.test.mjs");
    const badFile = path.join(dir, "badtoken.test.mjs");
    fs.writeFileSync(okFile, 'import { test } from "node:test";\ntest("passes", () => {});\n');
    fs.writeFileSync(
      badFile,
      'import { test } from "node:test";\nimport assert from "node:assert";\n'
      + 'test("fails", () => { assert.ok(false, "ratchet: ChatMessagesPane 855 > 853"); });\n',
    );
    // Same env scrubs as the pass/fail-neutral probe above: NODE_TEST_* (nested-runner marker) and
    // QUAY_SUITE_SHARD* (a suite run under sharding would send every inner scheduler into shard mode).
    const childEnv = { ...process.env };
    for (const k of Object.keys(childEnv)) {
      if (k.startsWith("NODE_TEST_") || k.startsWith("QUAY_SUITE_SHARD")) delete childEnv[k];
    }
    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCHEDULER_CLI,
        "--root", dir, "--main-root", dir,
        "--serial-concurrency", "1", "--lowconc-concurrency", "1", "--main-concurrency", "2",
        "--groups", "product,engine"],
      { input: `${okFile}\n${badFile}\n`, encoding: "utf8", env: childEnv },
    );
    assert.equal(r.status, 1, `one failing file ⇒ exit 1 (stderr: ${r.stderr})`);
    const badLines = r.stderr.split("\n").filter((l) => l.startsWith("__PERFILE_FAILURE__") && l.includes(badFile));
    assert.equal(badLines.length, 1, `exactly ONE failure sidecar for the failing file, got ${JSON.stringify(badLines)}\nstderr: ${r.stderr}`);
    assert.match(badLines[0], /failure=ratchet: ChatMessagesPane 855 > 853$/,
      `the token must be the assertion text, got ${JSON.stringify(badLines[0])}`);
    const okLines = r.stderr.split("\n").filter((l) => l.includes(okFile) && l.includes("failure="));
    assert.deepEqual(okLines, [], `a passing file must never carry failure=, got ${JSON.stringify(okLines)}`);
    // ⛔ the `__PERFILE__` line's own contract is untouched (other consumers' anchored regexes).
    for (const l of r.stderr.split("\n")) {
      if (!l.startsWith("__PERFILE__ ")) continue;
      assert.doesNotMatch(l, /failure=/, `the __PERFILE__ line's contract must not change: ${l}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
