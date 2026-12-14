// @test-group engine
// measure-suite-reporter-wired.test.mjs — AC4 of
// gap-install-suite-cost-instrument-reporter-not-wired: the REAL full suite must
// actually load measure-suite-reporter.mjs. This is the mechanical anti-regression
// guarantee that prevents the "seventh instance" of instrument-exists-but-not-wired.
//
// The reporter EXISTS and its unit tests PASS (measure-suite.test.mjs) — but that only
// proves "the reporter CAN do it in a temp dir", not "it happened in the real suite".
// The failure mode this test kills: someone edits scripts/test.sh (or
// full-suite-runner.ts) and drops the `--test-reporter` wiring; the reporter's unit
// tests stay green, but the real full suite silently stops emitting per-file wall-clock.
// This test reads scripts/test.sh + full-suite-runner.ts and asserts the wiring is
// present, so removing it flips THIS test red.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { readPerFileCpuMs, readPerFileMemPeakKb } from "../scripts/measure-suite-reporter.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");

const WIRING_PATTERN = /test-reporter|measure-suite-reporter/;

test("scripts/test.sh wires measure-suite-reporter.mjs via --test-reporter (AC4 anti-regression)", () => {
  const testSh = readFileSync(join(repoRoot, "scripts", "test.sh"), "utf8");
  const wired = testSh.match(WIRING_PATTERN);
  assert.ok(
    wired,
    "scripts/test.sh must reference --test-reporter / measure-suite-reporter — if this test goes red, the reporter wiring was REMOVED (the 7th instrument-exists-but-not-wired instance)"
  );
  // The reporter flags must be on the REAL suite's node --test invocations, not just
  // mentioned in a comment. Assert the actual invocation carries `--test-reporter=`.
  assert.match(
    testSh,
    /node --test[^\n]*--test-reporter=|\$\{suite_reporter_flags\}|suite_reporter_flags/,
    "a node --test invocation (or the shared flag helper it uses) must pass --test-reporter on the real suite command line"
  );
});

test("full-suite-runner.ts (if present) also references the reporter path (wiring not lost to the runner)", () => {
  const runner = join(repoRoot, "plugin", "scripts", "full-suite-runner.ts");
  if (!existsSync(runner)) {
    // full-suite-runner is a later addition; its absence is not a wiring failure.
    return;
  }
  const src = readFileSync(runner, "utf8");
  // The runner must not actively REMOVE the reporter (e.g. by splicing a bare
  // --test-reporter that overwrites the custom one). It may reference it or not; the
  // hard contract is the scripts/test.sh wiring asserted above. Here we only assert the
  // runner does not strip a custom --test-reporter= path.
  assert.doesNotMatch(src, /--test-reporter=(?!spec)/, "runner must not splice a bare --test-reporter= that would shadow the custom reporter");
});

test("full-suite-runner.ts wires per-file CPU collection (route a: QUAY_PERFILE_CPU_DIR + NODE_OPTIONS --require preload)", () => {
  const runner = join(repoRoot, "plugin", "scripts", "full-suite-runner.ts");
  if (!existsSync(runner)) return;
  const src = readFileSync(runner, "utf8");
  // gap-perfile-cpu-cost-collection AC1 anti-regression: the per-file CPU carrier env (the dir the
  // preload writes each test file's own process.cpuUsage() into) must be set by the runner, else the
  // reporter's `cpu_ms` goes dark on every production round. Mirrors the --test-reporter wiring check.
  assert.match(src, /QUAY_PERFILE_CPU_DIR/, "full-suite-runner.ts must set QUAY_PERFILE_CPU_DIR (the per-file CPU report dir)");
  assert.match(src, /NODE_OPTIONS/, "full-suite-runner.ts must wire NODE_OPTIONS (the --require preload seam)");
  const preload = join(repoRoot, "plugin", "scripts", "per-file-cpu-report.mjs");
  assert.ok(existsSync(preload), "the route (a) preload module must exist next to the reporter");
});

test("readPerFileCpuMs is a shared named export (suite-scheduler.ts reuses it, never a second reader)", () => {
  // gap-suite-scheduler-perfile-cpu-emitter-missing — the __PERFILE__ line has TWO emission points
  // (this reporter's legacy/LPT path + suite-scheduler.ts's own finishFile). The scheduler must import
  // THIS function rather than reimplementing the .cpu read, or the two paths drift apart again.
  assert.equal(typeof readPerFileCpuMs, "function", "measure-suite-reporter.mjs must export readPerFileCpuMs");
});

// ══ gap-perfile-memory-cost-collection-missing — the PEAK-MEMORY dimension (mem_peak_kb) ═══════════
// The memory mirror of the cpu dimension above. AC1 ("the reading is the kernel's peak, not an
// exit-time snapshot") and AC4 ("the reading can take different values — not a constant") are
// behavioural claims about WHICH KERNEL COUNTER the field carries, so they are pinned END-TO-END: a
// real `node --test` subprocess with the real preload seam wired exactly the way full-suite-runner.ts
// wires it, running a fixture that allocates a large object and then RELEASES it. Only a real process
// can be made to have a peak that differs from its exit-time resident set.

/** Spawn `node --test <fixtures...>` with the route (a) preload seam wired the way the runner wires it
 *  (QUAY_PERFILE_CPU_DIR + NODE_OPTIONS --require), and return the per-file `.mem` readings keyed by
 *  fixture absolute path, plus whatever each fixture wrote to $FIXTURE_OUT.
 *
 *  NODE_TEST_* is SCRUBBED from the child env: node:test stamps NODE_TEST_CONTEXT on nested runners and
 *  an inherited value makes the child SKIP its files and report green (silent no-op — the child would
 *  produce no per-file report at all). Same scrub as suite-scheduler.test.mjs's scheduler spawn. */
function runIsolatedFixtures(dir, fixtures, env = {}) {
  const cpuDir = join(dir, "cpu");
  const childEnv = { ...process.env };
  for (const k of Object.keys(childEnv)) {
    if (k.startsWith("NODE_TEST_")) delete childEnv[k];
  }
  childEnv.QUAY_PERFILE_CPU_DIR = cpuDir;
  const preload = join(repoRoot, "plugin", "scripts", "per-file-cpu-report.mjs");
  childEnv.NODE_OPTIONS = `${childEnv.NODE_OPTIONS ? childEnv.NODE_OPTIONS + " " : ""}--require=${preload} --expose-gc`;
  Object.assign(childEnv, env);
  const r = spawnSync(process.execPath, ["--test", ...fixtures], { encoding: "utf8", env: childEnv });
  assert.equal(r.status, 0, `fixture suite should pass (stderr: ${r.stderr})`);
  // Read the fixtures' peak-memory reports through the REPORTER'S OWN reader instead of a hand-rolled
  // `<key>.mem` lookup. The writer's filename contract changed to `<key>.<pid>.mem`
  // (gap-per-file-cpu-report-mem-key-collides-parent-and-isolated-child), so a second, hand-kept copy
  // of the key/filename derivation here would be exactly the "two readers, one changed" drift the
  // shared reader exists to prevent (the old lookup silently read `undefined` once the writer moved).
  const prevDir = process.env.QUAY_PERFILE_CPU_DIR;
  process.env.QUAY_PERFILE_CPU_DIR = cpuDir;
  const memByFile = new Map();
  try {
    for (const f of fixtures) memByFile.set(f, readPerFileMemPeakKb(f));
  } finally {
    if (prevDir === undefined) delete process.env.QUAY_PERFILE_CPU_DIR;
    else process.env.QUAY_PERFILE_CPU_DIR = prevDir;
  }
  return { memByFile, stderr: r.stderr };
}

test("AC1/AC4 — mem_peak_kb is the kernel PEAK (not an exit-time rss snapshot) and takes real, differing values", () => {
  const dir = mkdtempSync(join(os.tmpdir(), "perfile-mem-"));
  try {
    // The balloon fixture: allocate ~128MB, hold it (snapshot "during"), RELEASE it, gc, settle.
    const big = join(dir, "balloon.test.mjs");
    const bigOut = join(dir, "balloon.json");
    writeFileSync(
      big,
      `import { test } from "node:test";\nimport fs from "node:fs";\n` +
        `test("balloon", async () => {\n` +
        `  const rssBeforeKb = Math.round(process.memoryUsage().rss / 1024);\n` +
        `  let big = Buffer.alloc(128 * 1024 * 1024, 1);\n` +
        `  big.fill(2);\n` +
        `  const rssDuringKb = Math.round(process.memoryUsage().rss / 1024);\n` +
        `  big = null;\n` +
        `  if (global.gc) { global.gc(); global.gc(); }\n` +
        `  await new Promise((r) => setTimeout(r, 200));\n` +
        `  const rssAfterKb = Math.round(process.memoryUsage().rss / 1024);\n` +
        `  fs.writeFileSync(process.env.FIXTURE_OUT, JSON.stringify({ rssBeforeKb, rssDuringKb, rssAfterKb }));\n` +
        `});\n`,
    );
    // The negative control (AC4): a plain assertion-only file that allocates nothing notable.
    const tiny = join(dir, "tiny.test.mjs");
    writeFileSync(
      tiny,
      `import { test } from "node:test";\nimport assert from "node:assert/strict";\n` +
        `test("tiny", () => { const a = []; for (let i = 0; i < 1000; i++) a.push(i); assert.equal(a.length, 1000); });\n`,
    );

    const { memByFile } = runIsolatedFixtures(dir, [big, tiny], { FIXTURE_OUT: bigOut });

    const bigMem = memByFile.get(big);
    const tinyMem = memByFile.get(tiny);
    assert.equal(typeof bigMem, "number", "the balloon fixture must produce a .mem report (else the seam went dark)");
    assert.equal(typeof tinyMem, "number", "the tiny fixture must produce a .mem report");

    const obs = JSON.parse(readFileSync(bigOut, "utf8"));
    // (AC1) The field captures the PEAK: it is at least the resident set observed while the 128MB was
    // still held. A snapshot taken at exit could NOT satisfy this, because by then the memory is gone.
    assert.ok(
      bigMem >= obs.rssDuringKb - 4096,
      `mem_peak_kb (${bigMem}) must be >= the rss observed while the balloon was held (${obs.rssDuringKb}) — it is a peak reading, not a snapshot`,
    );
    // (AC1, the differential) The fixture really did release the memory, and the peak reading is
    // far ABOVE the exit-time resident set. THIS is the assertion that distinguishes
    // resourceUsage().maxRSS from an exit-time memoryUsage().rss — the latter would under-report here.
    assert.ok(
      obs.rssDuringKb - obs.rssAfterKb > 64 * 1024,
      `fixture precondition: releasing the 128MB must drop rss by >64MB (during=${obs.rssDuringKb}KB after=${obs.rssAfterKb}KB) — got ${obs.rssDuringKb - obs.rssAfterKb}KB`,
    );
    assert.ok(
      bigMem - obs.rssAfterKb > 64 * 1024,
      `mem_peak_kb (${bigMem}) must sit >64MB above the EXIT-TIME rss (${obs.rssAfterKb}) — otherwise the field is an exit snapshot (memoryUsage().rss), which is the exact under-report this task exists to kill`,
    );
    // (AC4) The reading takes DIFFERENT values across files — it is a measurement, not a constant.
    assert.ok(
      bigMem - tinyMem > 50 * 1024,
      `the balloon fixture's peak (${bigMem}KB) must exceed the assertion-only fixture's (${tinyMem}KB) by >50MB — a constant would make this a non-measurement (硬规则 4)`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readPerFileMemPeakKb — shared named export reading <key>.mem; absent ⇒ undefined (never a fabricated 0)", () => {
  const dir = mkdtempSync(join(os.tmpdir(), "mem-read-"));
  try {
    const file = join(dir, "x.test.mjs");
    // The key MUST be sha256(path.resolve(file))[:16] — byte-identical to per-file-cpu-report.mjs's writer.
    const key = crypto.createHash("sha256").update(path.resolve(file)).digest("hex").slice(0, 16);
    writeFileSync(join(dir, `${key}.mem`), "185728\n", "utf8");
    process.env.QUAY_PERFILE_CPU_DIR = dir;
    try {
      assert.equal(readPerFileMemPeakKb(file), 185728, "a written .mem report reads back as a number");
      // Absent report ⇒ undefined (the caller then OMITS mem_peak_kb, never fabricates a 0 — 硬规则 3b).
      assert.equal(readPerFileMemPeakKb(join(dir, "absent.test.mjs")), undefined);
      // The two dimensions are independent files: a .cpu-only report leaves the memory field absent.
      writeFileSync(join(dir, `${key}.cpu`), "12.5\n", "utf8");
      assert.equal(readPerFileCpuMs(file), 12.5, "cpu dimension unaffected");
    } finally {
      delete process.env.QUAY_PERFILE_CPU_DIR;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ══ gap-per-file-cpu-report-mem-key-collides-parent-and-isolated-child ════════════════════════════
// The writer's report filename is `<key>.<pid>.<ext>` and the reader takes the MAX over every report
// under a key. Both halves exist because a process-isolated run has TWO processes with the same file
// as argv[1] (node:test's isolated child + the runner that spawned it), and with a single pid-less
// filename the runner's own ~50 MB reading overwrote the child's real peak — measured 31x under
// (52,356 KB reported for a file whose child peaked at 1,624,188 KB).

test("AC3 — the reader takes the MAX over a key's per-pid reports (a small reading cannot mask a larger one), and is not a constant", () => {
  const dir = mkdtempSync(join(os.tmpdir(), "mem-pidmax-"));
  try {
    const file = join(dir, "x.test.mjs");
    // key contract, byte-identical to the preload writer
    const key = crypto.createHash("sha256").update(path.resolve(file)).digest("hex").slice(0, 16);
    const pidA = 9_000_001; // pids no live process holds on this host — the reader must not care
    const pidB = 9_000_002;
    process.env.QUAY_PERFILE_CPU_DIR = dir;
    try {
      // NEGATIVE CONTROL FIRST (硬规则 4 — a value that cannot take the other branch is not a
      // measurement): with ONLY the small reading present, the reader returns the small value. A
      // reader that always returned a big/constant number, or one that read some other file, fails HERE.
      writeFileSync(join(dir, `${key}.${pidA}.mem`), "52356\n", "utf8");
      assert.equal(readPerFileMemPeakKb(file), 52356, "only one (small) report ⇒ that value — the reader is not a constant");
      // The isolated child's real reading lands under the SAME key, a different pid.
      writeFileSync(join(dir, `${key}.${pidB}.mem`), "1624188\n", "utf8");
      assert.equal(readPerFileMemPeakKb(file), 1624188, "the child's larger reading must win over the runner's smaller one");
      // ORDER-INDEPENDENCE: in production the runner exits LAST, so the small value is the one written
      // second — last-write-wins is the defect being fixed, so re-write the small one and re-read.
      writeFileSync(join(dir, `${key}.${pidA}.mem`), "52356\n", "utf8");
      assert.equal(readPerFileMemPeakKb(file), 1624188, "the max is order-independent: a small value written last still loses");
      // The shared reader's cpu dimension rides the SAME rule (one reader, both dimensions).
      writeFileSync(join(dir, `${key}.${pidA}.cpu`), "1164.5\n", "utf8");
      writeFileSync(join(dir, `${key}.${pidB}.cpu`), "1222.4\n", "utf8");
      assert.equal(readPerFileCpuMs(file), 1222.4, "cpu takes the max over the same per-pid reports");
      // The pattern is ANCHORED: lookalike names are not this file's reports (硬规则 2 — 按位置判定).
      writeFileSync(join(dir, `${key}extra.mem`), "999999999\n", "utf8");
      writeFileSync(join(dir, `${key}.1.mem.bak`), "999999999\n", "utf8");
      writeFileSync(join(dir, `prefix${key}.mem`), "999999999\n", "utf8");
      assert.equal(readPerFileMemPeakKb(file), 1624188, "only `<key>[.<pid>].<ext>` counts — prefixed/suffixed lookalikes are ignored");
      // …and the pre-fix pid-less dialect still reads (older report dirs / fixtures): the acceptance
      // that keeps the sibling reader test (and suite-scheduler.test.mjs's `<key>.cpu` fixture) green.
      writeFileSync(join(dir, `${key}.mem`), "777\n", "utf8");
      assert.equal(readPerFileMemPeakKb(file), 1624188, "the legacy pid-less dialect is accepted AND still loses the max");
      rmSync(join(dir, `${key}.${pidA}.mem`));
      rmSync(join(dir, `${key}.${pidB}.mem`));
      assert.equal(readPerFileMemPeakKb(file), 777, "with only the legacy pid-less report left, that value is returned");
    } finally {
      delete process.env.QUAY_PERFILE_CPU_DIR;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("AC2 — in a REAL process-isolated run the runner writes NO report of its own, and the reading is the child's true peak (not the runner's ~50 MB)", () => {
  const dir = mkdtempSync(join(os.tmpdir(), "mem-pid-e2e-"));
  try {
    // A fixture whose isolated child really peaks well above any bare node runner's RSS (~50 MB
    // measured on this host), and which RELEASES the memory before exit — so a reading at the
    // runner's ~50 MB band can only be the runner's own, never this file's.
    const fx = join(dir, "balloon.test.mjs");
    writeFileSync(
      fx,
      'import { test } from "node:test";\n' +
        'test("balloon", () => { let b = Buffer.alloc(128 * 1024 * 1024, 1); b.fill(2); b = null; });\n',
    );
    const childEnv = { ...process.env };
    for (const k of Object.keys(childEnv)) {
      if (k.startsWith("NODE_TEST_")) delete childEnv[k];
    }
    const cpuDir = join(dir, "cpu");
    childEnv.QUAY_PERFILE_CPU_DIR = cpuDir;
    const preload = join(repoRoot, "plugin", "scripts", "per-file-cpu-report.mjs");
    childEnv.NODE_OPTIONS = `${childEnv.NODE_OPTIONS ? childEnv.NODE_OPTIONS + " " : ""}--require=${preload}`;
    // The production shape that exposed the defect (and the per-file measurement shape): the isolation
    // flag is on the COMMAND LINE, so the runner carries it in execArgv exactly like its children do.
    const r = spawnSync(process.execPath, ["--test", "--test-isolation=process", fx], { encoding: "utf8", env: childEnv });
    assert.equal(r.status, 0, `fixture suite should pass (stderr: ${r.stderr})`);

    const key = crypto.createHash("sha256").update(path.resolve(fx)).digest("hex").slice(0, 16);
    const names = readdirSync(cpuDir);
    // (1) The runner must not write: spawnSync reports ITS pid, and no report may be keyed to it.
    //     On the pre-fix code this is exactly the file that existed and held the ~50 MB reading.
    assert.ok(
      !names.includes(`${key}.${r.pid}.mem`),
      `the runner (pid ${r.pid}) must not write a peak-memory report for the file it merely drives — reports present: ${names.join(" ")}`,
    );
    // (2) The pid-less dialect must not be written any more either (that was the single overwritten file).
    assert.ok(
      !names.includes(`${key}.mem`),
      `the writer must key reports by pid — a pid-less report means the two processes can still collide (present: ${names.join(" ")})`,
    );
    // (3) The isolated child must still report, and the value read back must be ITS peak.
    assert.ok(
      names.some((n) => n.startsWith(`${key}.`) && n.endsWith(".mem")),
      `the isolated child must still write its report (present: ${names.join(" ")})`,
    );
    const prevDir = process.env.QUAY_PERFILE_CPU_DIR;
    process.env.QUAY_PERFILE_CPU_DIR = cpuDir;
    try {
      const kb = readPerFileMemPeakKb(fx);
      assert.equal(typeof kb, "number", "the fixture's peak must be readable");
      assert.ok(
        kb > 64 * 1024,
        `the reading (${kb} KB) must be the CHILD's peak, not the runner's ~50 MB — the pre-fix code read the runner's 52,356 KB here (a 31x under-report)`,
      );
    } finally {
      if (prevDir === undefined) delete process.env.QUAY_PERFILE_CPU_DIR;
      else process.env.QUAY_PERFILE_CPU_DIR = prevDir;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mem_peak_kb source: the preload reads resourceUsage().maxRSS (the kernel peak), never memoryUsage().rss", () => {
  // Positional anti-regression (硬规则 2 — 按位置判定,不按关键词): the differential above proves the
  // BEHAVIOUR; this pins the SOURCE, so a future "simplification" to process.memoryUsage().rss is caught
  // even if the fixture happens not to diverge on that host.
  //
  // ⛔ The file's COMMENTS legitimately NAME `process.memoryUsage().rss` (to explain what the field
  // deliberately is not) — so this check must strip comment lines FIRST and match the CODE only. A bare
  // `assert.doesNotMatch(src, /memoryUsage\(\)\.rss/)` reds on the documentation, not on a regression:
  // the same "命中注释不算命中" distinction 硬规则 2 exists to enforce (it caught this very test).
  const src = readFileSync(join(repoRoot, "plugin", "scripts", "per-file-cpu-report.mjs"), "utf8");
  const code = src
    .split("\n")
    .filter((l) => !/^\s*\/\//.test(l))
    .join("\n");
  assert.match(code, /process\.resourceUsage\(\)\.maxRSS/, "the memory reading must come from process.resourceUsage().maxRSS");
  assert.doesNotMatch(
    code,
    /memoryUsage\(\)\.rss/,
    "the preload's CODE must NOT read process.memoryUsage().rss — an exit-time snapshot systematically under-reports the peak (mentions in comments are expected and excluded above)",
  );
  assert.match(code, /memPeakKb|\.mem`/, "the preload must be the writer of the .mem report");
});

test("AC5 — the LEGACY/LPT emission path emits mem_peak_kb end-to-end (real reporter as --test-reporter over a real test file)", () => {
  // The other half of AC5's two-paths contract, and the half gap-suite-scheduler-perfile-cpu-emitter-
  // missing proved gets forgotten: the SCHEDULER path's emitter has its own test (suite-scheduler.test.mjs)
  // and this is the reporter's. Both are wired the way scripts/test.sh wires them: the reporter is passed
  // as `--test-reporter`, the route (a) preload seam rides NODE_OPTIONS, and the report dir is
  // QUAY_PERFILE_CPU_DIR. Asserting merely that the source mentions the field would pass even if the
  // emitter never ran — this runs it.
  const dir = mkdtempSync(join(os.tmpdir(), "reporter-mem-"));
  try {
    const fx = join(dir, "balloon.test.mjs");
    writeFileSync(
      fx,
      'import { test } from "node:test";\n' +
        'test("balloon", () => { let b = Buffer.alloc(48 * 1024 * 1024, 1); b.fill(2); b = null; });\n',
    );
    const childEnv = { ...process.env };
    for (const k of Object.keys(childEnv)) {
      if (k.startsWith("NODE_TEST_")) delete childEnv[k];
    }
    childEnv.QUAY_PERFILE_CPU_DIR = join(dir, "cpu");
    const preload = join(repoRoot, "plugin", "scripts", "per-file-cpu-report.mjs");
    const reporter = join(repoRoot, "plugin", "scripts", "measure-suite-reporter.mjs");
    childEnv.NODE_OPTIONS = `${childEnv.NODE_OPTIONS ? childEnv.NODE_OPTIONS + " " : ""}--require=${preload}`;
    const r = spawnSync(
      process.execPath,
      ["--test", `--test-reporter=${reporter}`, fx],
      { encoding: "utf8", env: childEnv },
    );
    assert.equal(r.status, 0, `fixture suite should pass (stderr: ${r.stderr})`);
    const m = r.stderr.match(/__PERFILE__ duration_ms=[0-9.]+ \S+balloon\.test\.mjs passed=true [^\n]*mem_peak_kb=([0-9]+)/);
    assert.ok(m, `the legacy/LPT reporter path must emit mem_peak_kb on its __PERFILE__ line (stderr: ${r.stderr})`);
    assert.ok(Number(m[1]) > 70_000, `the reading must reflect the fixture's real peak; got ${m[1]}KB`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("both __PERFILE__ emission points append mem_peak_kb (reporter legacy path + unified scheduler)", () => {
  // gap-suite-scheduler-perfile-cpu-emitter-missing is the precedent: the __PERFILE__ line has TWO
  // independent emission points, and fixing only one leaves the PRODUCTION default dark. The scheduler
  // path (QUAY_SUITE_SCHEDULER=1, default since 2026-08-31) must carry the field too, and must obtain it
  // from the reporter's shared reader rather than a second hand-rolled read.
  const reporter = readFileSync(join(repoRoot, "plugin", "scripts", "measure-suite-reporter.mjs"), "utf8");
  const scheduler = readFileSync(join(repoRoot, "plugin", "scripts", "suite-scheduler.ts"), "utf8");
  for (const [name, src] of [["measure-suite-reporter.mjs", reporter], ["suite-scheduler.ts", scheduler]]) {
    assert.match(src, /mem_peak_kb=\$\{/, `${name} must append mem_peak_kb to its __PERFILE__ line`);
    assert.match(src, /readPerFileMemPeakKb/, `${name} must read it through the shared readPerFileMemPeakKb`);
  }
  assert.equal(typeof readPerFileMemPeakKb, "function", "measure-suite-reporter.mjs must export readPerFileMemPeakKb");
});

// ══ gap-fan-in-failure-signature-empty-marker-absorbs-tap — the FAILURE TOKEN (AC4) ════════════════
// WHY this lives END-TO-END rather than as a pure unit test: the AC is about what a REAL `node --test`
// run writes into the log. A unit test of the formatter would prove "the formatter can emit" and stay
// green even if the reporter never called it — the instrument-exists-but-not-wired family this file
// exists to kill. So: spawn the real reporter as `--test-reporter` over one red + one green fixture
// and read its stderr, the exact stream the suite log is built from.
test("AC4 — a real reporter run carries `failure=` for the FAILING file only (two-way reading; a passing file never carries it)", () => {
  const dir = mkdtempSync(join(os.tmpdir(), "reporter-failure-token-"));
  try {
    const okFile = join(dir, "oktoken.test.mjs");
    const badFile = join(dir, "badtoken.test.mjs");
    writeFileSync(okFile, 'import { test } from "node:test";\ntest("passes", () => {});\n');
    writeFileSync(
      badFile,
      'import { test } from "node:test";\nimport assert from "node:assert";\n' +
        'test("fails", () => { assert.ok(false, "ratchet: ChatMessagesPane 855 > 853"); });\n',
    );
    const reporter = join(repoRoot, "plugin", "scripts", "measure-suite-reporter.mjs");
    // NODE_TEST_* is SCRUBBED: node stamps NODE_TEST_CONTEXT on nested runners and an inherited value
    // makes the child SKIP its files and report green (a silent no-op — the same scrub the peak-memory
    // probe above needs).
    const childEnv = { ...process.env };
    for (const k of Object.keys(childEnv)) if (k.startsWith("NODE_TEST_")) delete childEnv[k];
    const r = spawnSync(
      process.execPath,
      ["--test", `--test-reporter=${reporter}`, okFile, badFile],
      { encoding: "utf8", env: childEnv },
    );
    assert.equal(r.status, 1, `one failing fixture ⇒ exit 1 (stderr: ${r.stderr})`);
    // ── the FAILING arm: the sidecar must be there and must carry the assertion text ──────────────
    const badLines = r.stderr.split("\n").filter((l) => l.startsWith("__PERFILE_FAILURE__") && l.includes(badFile));
    assert.equal(badLines.length, 1, `exactly ONE failure sidecar for the failing file, got ${JSON.stringify(badLines)}\nstderr: ${r.stderr}`);
    assert.match(badLines[0], /failure=ratchet: ChatMessagesPane 855 > 853$/, `the token must be the assertion text, got ${JSON.stringify(badLines[0])}`);
    // ── the PASSING arm: no field, and ⛔ no fabricated empty value ──────────────────────────────
    const okLines = r.stderr.split("\n").filter((l) => l.includes(okFile) && l.includes("failure="));
    assert.deepEqual(okLines, [], `a passing file must never carry failure= (absent ≠ empty), got ${JSON.stringify(okLines)}`);
    // ── and the existing `__PERFILE__` contract is UNTOUCHED (no token appended to that line) ────
    for (const l of r.stderr.split("\n")) {
      if (!l.startsWith("__PERFILE__ ")) continue;
      assert.doesNotMatch(l, /failure=/, `the __PERFILE__ line's contract must not change: ${l}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("AC4 — both __PERFILE__ emission points write the failure sidecar through the SAME shared helpers (⛔ no second copy)", () => {
  const reporter = readFileSync(join(repoRoot, "plugin", "scripts", "measure-suite-reporter.mjs"), "utf8");
  const scheduler = readFileSync(join(repoRoot, "plugin", "scripts", "suite-scheduler.ts"), "utf8");
  // `grep -c` of the field name in the two emission points (the AC's own measure) — one hit each.
  assert.equal((reporter.match(/failure=\$\{/g) ?? []).length, 1, "measure-suite-reporter.mjs must write exactly one failure= emitter");
  assert.equal((scheduler.match(/failure=\$\{/g) ?? []).length, 0, "suite-scheduler.ts must NOT hand-roll the line (it uses perFileFailureLine)");
  for (const [name, src] of [["measure-suite-reporter.mjs", reporter], ["suite-scheduler.ts", scheduler]]) {
    assert.match(src, /perFileFailure(Line|Token)/, `${name} must go through the shared perFileFailure* helpers`);
  }
});
