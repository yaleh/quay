// @test-group engine
// RESTORED (2026-08-13 round 140 green: Fix A expiry reached) (2026-08-13, round 133+134 deterministic-under-load): R3's genuine-leak dir is
// removed within the reap-wait bound under full-suite load (identical assertion both rounds, ~800ms
// each) — isolated runs green, but full-suite load is a NECESSARY condition, so it recurs on the
// certification path. TEMPORARILY moved off the default (product,engine) certification path to
// governance. EXPIRY: restore to engine when the removal-source fix lands (R2 reaper / scope
// collision trace) — the trace task owns it. STILL RUNS in --for-task / --group governance scoped
// gates (防真泄漏回归无人发现). WAS @test-group engine.
// @load-sensitive fixture-vs-sweeper
// @load-sensitive-entry 2026-08-13 fixture-vs-sweeper (manager root cause): R3's genuine-leak dir was
// swept by sweepRunNamespace() — the sweeper removes run-root children WITHOUT a live tmux owner, and
// a plain-mkdir fixture (no owner) is judged orphan. Isolated runs don't concurrency-sweep ⇒ green;
// full-suite does ⇒ deterministic red (rounds 133-136). Fix A: fixtures at os.tmpdir()/leakscan-fixture-*
// (outside the run-root the sweeper scans). The --scope isolation from round 131 is preserved.
// tmux-leak-scan.test.mjs — gap-leak-scan-reap-race-false-red: RED/GREEN tests for the suite-tail
// leak scan's BOUNDED REAP-WAIT. The defect: at suite end `tmux-leak-scan.sh --check` raced with
// teardown reaping of test-spawned tmux servers — under load a still-exiting server (its process
// and /tmp/session-liveness-* socket dir are removed asynchronously after kill-session) was swept
// as "NEW residual" → a false red (round 95: tests=4150 all pass, only the leak gate red; round 96
// light-load control: reaping won 2-10s before the scan → green). Fix: --check HOLD JUDGMENT — when
// NEW matches appear it polls up to a HOST-DERIVED reap-wait bound (default reap_wait_default():
// max(10000, nproc×2500), ≥10000 — gap-suite-leak-scan-ol-scd-g-teardown-slow) for them to clear;
// only matches STILL PRESENT at the bound are a REAL leak. A genuine leak never clears, so the gate
// is not weakened — it only stops flagging exit-in-progress.
//
// Covers:
//   - R1  clean delta (no NEW matches) → immediate clean, no reap-wait note (zero added latency)
//   - R2  TRANSIENT NEW residue (appears then clears within the bound — the round-95 shape) →
//        CLEAN + reap-wait note, NOT red
//   - R3  PERSISTENT NEW residue (a genuine leak) → FAIL after the bound, listing the match
//   - R4  pre-existing match recorded in --snapshot → excluded (DELTA form preserved)
//   - R5  fail-closed: --check with no before-run snapshot → FAIL "no before-run snapshot"
//   - R6  the default reap-wait is HOST-DERIVED (reap_wait_default() reads nproc, floor 10000) —
//        not a fixed literal (gap-suite-leak-scan-ol-scd-g-teardown-slow; AC1 read-host mechanic)
//
// Run:
//   scripts/test.sh plugin/test/tmux-leak-scan.test.mjs
//
// NOTE: this test creates /tmp/session-liveness-* dirs (the leak-scan's OWN watched class) and
// always removes them in finally — it must never leave residue behind for the suite-tail scan.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { newHermeticTmux } from "./helpers/hermetic-tmux.mjs";
// AC3 needs a REAL tmux server whose argv carries the run root, on an explicit private socket —
// the shared library (never a hand-rolled spawnSync("tmux", …), same rule as hermetic-tmux.mjs).
import { tmux } from "../scripts/tmux-session.ts";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCAN_SH = path.join(REPO_ROOT, "plugin", "scripts", "tmux-leak-scan.sh");

// A unique /tmp/leakscan-fixture-* dir OUTSIDE the run-root (Fix A, 2026-08-13 manager root cause):
// R3/DELTA's genuine-leak dir was removed by sweepRunNamespace() — the sweeper reads the run-root's
// children and removes any dir WITHOUT a live tmux owner (owner-liveness criterion). A plain-mkdir
// fixture (no live owner) is judged "orphan" and swept under full-suite load (isolated runs don't
// concurrency-sweep ⇒ pass; suite does ⇒ deterministic red, round 133-136). Fix: scope dirs live at
// os.tmpdir()/leakscan-fixture-* — a prefix the sweeper does NOT scan (it only reads quay-run-* and
// the run-root's children). The leak-scan test still passes --scope to point the scan at it.
function makeScopeRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "leakscan-fixture-"));
}

// The fake-leak dir under the test's own scope subroot.
function makeTmpDirPath(scope) {
  return path.join(
    scope,
    `session-liveness-reapwait-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
  );
}

function runSnapshot(scratch, scope) {
  return spawnSync("bash", [SCAN_SH, "--scope", scope, "--snapshot", scratch], { encoding: "utf8", timeout: 30_000 });
}

function runCheck(scratch, scope, { reapWaitMs = "10000", pollMs = "250" } = {}) {
  return spawnSync("bash", [SCAN_SH, "--scope", scope, "--check", scratch], {
    encoding: "utf8",
    timeout: 30_000,
    env: { ...process.env, TMUX_LEAK_REAP_WAIT_MS: reapWaitMs, TMUX_LEAK_REAP_POLL_MS: pollMs },
  });
}

// Extract the REAL reap_wait_default() from tmux-leak-scan.sh and run it with the nproc seam —
// the same extract-and-execute technique resource-gate.test.mjs uses for test.sh's
// default_concurrency_formula (the derivation lives in the script, not in a copied formula). The
// default reap-wait is HOST-DERIVED (gap-suite-leak-scan-ol-scd-g-teardown-slow): teardown latency
// scales with the main-phase lane count, so a fixed 10000ms is a host-dependent constant
// (CLAUDE.md 硬规则 4 推论二). RESOURCE_GATE_NPROC is the seam (no real nproc read → deterministic).
function reapWaitDefault(nproc) {
  const src = fs.readFileSync(SCAN_SH, "utf8");
  const fnMatch = src.match(/reap_wait_default\(\) \{[^]*?\n\}/);
  assert.ok(fnMatch, "tmux-leak-scan.sh must define reap_wait_default()");
  const script = `${fnMatch[0]}\nRESOURCE_GATE_NPROC=${nproc}\nprintf '%s' "$(reap_wait_default)"\n`;
  const res = spawnSync("bash", ["-c", script], { encoding: "utf8", timeout: 30_000 });
  assert.equal(res.status, 0, `reap_wait_default(${nproc}) failed: ${res.stderr}`);
  return parseInt(res.stdout.trim(), 10);
}

test("R1 — a clean delta (no NEW matches) is immediate clean with no reap-wait note", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tmux-leak-reapwait-"));
  const scope = makeScopeRoot();
  try {
    let res = runSnapshot(scratch, scope);
    assert.equal(res.status, 0, `snapshot failed:\n${res.stdout}\n${res.stderr}`);
    res = runCheck(scratch, scope, { reapWaitMs: "5000" });
    assert.equal(res.status, 0, `clean --check must exit 0:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /no NEW residual test tmux servers\/dirs/);
    assert.doesNotMatch(res.stderr, /cleared during reap-wait/, "a clean run must not emit the reap-wait note");
  } finally {
    fs.rmSync(scope, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test("R2 — TRANSIENT NEW residue (the round-95 shape) clears within the bound → CLEAN + note", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tmux-leak-reapwait-"));
  const scope = makeScopeRoot();
  const transientDir = makeTmpDirPath(scope);
  let reaper = null;
  try {
    let res = runSnapshot(scratch, scope);
    assert.equal(res.status, 0, `snapshot failed:\n${res.stdout}\n${res.stderr}`);
    // Create the NEW residue AFTER the snapshot so it is not recorded as pre-existing, then have a
    // detached reaper remove it shortly after --check begins scanning — simulating a test-spawned
    // tmux server that is STILL EXITING at scan time (teardown reaping, not a leak).
    fs.mkdirSync(transientDir, { recursive: true });
    reaper = spawn("bash", ["-c", `sleep 0.6 && rm -rf -- '${transientDir}'`], {
      detached: true,
      stdio: "ignore",
    });
    reaper.unref();
    res = runCheck(scratch, scope, { reapWaitMs: "5000", pollMs: "250" });
    assert.equal(res.status, 0, `transient residue must NOT red (reap-wait holds judgment):\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /no NEW residual test tmux servers\/dirs/);
    assert.match(res.stderr, /cleared during reap-wait/, "the reap-wait note must be emitted when a match clears");
  } finally {
    if (reaper) {
      try { reaper.kill("SIGKILL"); } catch { /* already gone */ }
    }
    fs.rmSync(transientDir, { recursive: true, force: true });
    fs.rmSync(scope, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test("R3 — PERSISTENT NEW residue (a genuine leak) still FAILs after the bound, listing the match", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tmux-leak-reapwait-"));
  const scope = makeScopeRoot();
  const leakDir = makeTmpDirPath(scope);
  try {
    let res = runSnapshot(scratch, scope);
    assert.equal(res.status, 0, `snapshot failed:\n${res.stdout}\n${res.stderr}`);
    fs.mkdirSync(leakDir, { recursive: true }); // NEW residue AFTER the snapshot — a genuine leak
    // Round 133/134 flake (R3 under full-suite load): a genuine-leak dir was judged "cleared during
    // reap-wait" at 400-500ms — the 1200ms bound + 200ms poll raced a load-delayed removal. Bump to
    // the same margin R2 uses (5000ms / 400ms poll) so a persistent leak has far more headroom
    // before the transient judgment. @load-sensitive wall-clock declares the class.
    res = runCheck(scratch, scope, { reapWaitMs: "5000", pollMs: "400" });
    assert.equal(res.status, 1, `a genuine NEW leak must FAIL after the bound:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stderr, /tmux-leak-scan: FAIL/);
    assert.match(res.stderr, /NEW residual test tmux servers\/dirs/);
    assert.match(res.stderr, /STILL PRESENT after/);
    assert.match(res.stderr, new RegExp(path.basename(leakDir)));
    assert.doesNotMatch(res.stderr, /cleared during reap-wait/, "a genuine leak must not emit the transient note");
  } finally {
    fs.rmSync(leakDir, { recursive: true, force: true });
    fs.rmSync(scope, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test("R4 — a pre-existing match recorded in the before-run snapshot is excluded (DELTA preserved)", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tmux-leak-reapwait-"));
  const scope = makeScopeRoot();
  const preDir = makeTmpDirPath(scope);
  try {
    fs.mkdirSync(preDir, { recursive: true }); // BEFORE the snapshot → recorded as pre-existing
    let res = runSnapshot(scratch, scope);
    assert.equal(res.status, 0, `snapshot failed:\n${res.stdout}\n${res.stderr}`);
    res = runCheck(scratch, scope);
    assert.equal(res.status, 0, `a pre-existing match must not trip the DELTA check:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /no NEW residual test tmux servers\/dirs/);
  } finally {
    fs.rmSync(preDir, { recursive: true, force: true });
    fs.rmSync(scope, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test("R5 — fail closed: --check with no before-run snapshot exits 1", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tmux-leak-reapwait-"));
  const scope = makeScopeRoot();
  try {
    const res = runCheck(scratch, scope);
    assert.equal(res.status, 1, "--check without a snapshot must fail closed");
    assert.match(res.stderr, /no before-run snapshot/);
  } finally {
    fs.rmSync(scope, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test("R6 — the default reap-wait is HOST-DERIVED (reap_wait_default reads nproc), not a fixed literal", () => {
  // AC1's read-host mechanic (gap-suite-leak-scan-ol-scd-g-teardown-slow): the 4-round ol-scd-g
  // false-red was the reap-wait 10000ms literal expiring under 16-lane load. The default must now
  // scale with nproc — floor 10000 (the historical 4-core value, unchanged) up to nproc×2500. A
  // fixed 10000ms would return 10000 for EVERY seam here; the scaling asserts it reads the host.
  assert.equal(reapWaitDefault(1), 10000, "1-core floors at the historical 10000ms");
  assert.equal(reapWaitDefault(4), 10000, "4-core (historical box) is unchanged at 10000ms");
  assert.equal(reapWaitDefault(16), 40000, "16-core widens to 40000ms — the 16-lane ol-scd-g false-red fix");
  assert.equal(reapWaitDefault(32), 80000, "32-core scales linearly (nproc × 2500)");
});

// ── prefix coverage (gap-tmux-stale-not-honored-comment-private-socket-leak-scan AC3) ───────────────
// The suite-tail scan's ABSOLUTE mode (no QUAY_RUN_ID, no --scope) matches the historical /tmp
// prefix glob. This pins the three private-socket mkdtemp prefixes the scan must cover: a leaked
// /tmp/<prefix>* dir from a crashed hermetic tmux test is the residue class AC3 re-scopes to.
test("prefix coverage — the absolute-mode scan flags a private-socket mkdtemp dir (quay-init-tmux- / quay-isc- / repro-rmsync-)", () => {
  const dirs = [];
  try {
    for (const prefix of ["quay-init-tmux-leakscan-", "quay-isc-leakscan-", "repro-rmsync-leakscan-"]) {
      dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
    }
    // Un-set QUAY_RUN_ID so the scan takes the ABSOLUTE /tmp-prefix path, not the per-run namespace
    // subtree (the namespaced path would not see these /tmp dirs at all).
    const env = { ...process.env };
    delete env.QUAY_RUN_ID;
    const res = spawnSync("bash", [SCAN_SH], { encoding: "utf8", timeout: 30_000, env });
    assert.equal(res.status, 1, `the scan must FAIL with a private-socket dir present:\n${res.stdout}\n${res.stderr}`);
    for (const d of dirs) {
      assert.match(res.stderr, new RegExp(path.basename(d)),
        `the scan must list the ${path.basename(d)} dir`);
    }
  } finally {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
});

// ── --sweep (gap-tmux-leak-scan-sweep-orphaned-servers AC1–AC3) ───────────────────────────────────
// The CURE for the orphan class --check can only DETECT: a SIGKILL'd/panicked suite strands hermetic
// tmux servers on their private /tmp/<prefix>* sockets (inner-session-check's os.tmpdir()-direct
// mkdtemp) with no teardown left to reap them. --sweep reuses scan_matches + prefixes (single source
// of truth) but forces the LEGACY prefix scope (ignores QUAY_RUN_ID — the run namespace is empty at
// suite start), then per match line: a proc line ("PID tmux -S <socket> ...") → `tmux -S <socket>
// kill-server`; a dir line ("/tmp/<prefix>*") → rm -rf. Servers are reaped FIRST (two passes over the
// sorted matches, because `/` sorts before `0-9` — a single sorted pass would rm -rf the socket dir
// before kill-server could reach the server). best-effort (exit 0 always), idempotent.
//
// TEST CONFINEMENT (round-133 cross-flag class, gap-leak-residue-per-run-namespace-isolation): the
// PRODUCTION sweep mutates the SHARED /tmp/<prefix>* scope, so a test that ran `--sweep` with NO
// --scope would kill CONCURRENT tests' hermetic servers (session-liveness-scd-fire's
// session-liveness-scd-a-* probe, inner-session-check's quay-isc-*) → deterministic suite red. The
// reaping LOGIC is therefore exercised through the script's own `--scope <subroot>` confinement (a
// first-class seam added for exactly this class): the fixture lives UNDER a test-local subroot, so
// `--sweep --scope <subroot>` reaps the in-scope orphan while an out-of-scope server (outside the
// subroot) survives. The production force-legacy scope-selection is pinned separately by the
// source-level "force-legacy scope" test below + AC4's wiring grep.

function runSweep(scope) {
  return spawnSync("bash", [SCAN_SH, "--scope", scope, "--sweep", REPO_ROOT], {
    encoding: "utf8",
    timeout: 30_000,
  });
}

function liveTmuxProcs() {
  const r = spawnSync("pgrep", ["-a", "tmux"], { encoding: "utf8", timeout: 30_000 });
  return r.stdout ?? "";
}

test("AC1 — --sweep reaps an in-scope orphan server + its socket dir", () => {
  const h = newHermeticTmux("leakscan-sweep-");
  h.newSession("orphan", "sleep 10000");
  try {
    assert.ok(fs.existsSync(h.sockDir), `fixture socket dir ${h.sockDir} must exist before the sweep`);
    const res = runSweep(h.tmp);
    assert.equal(res.status, 0, `sweep must exit 0:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /sweep — reaped/, "sweep must emit its success line");
    assert.ok(!liveTmuxProcs().includes(h.sockPath), "the orphan server must be dead after the sweep");
    assert.equal(fs.existsSync(h.sockDir), false, `the orphan socket dir ${h.sockDir} must be removed`);
  } finally {
    h.cleanup();
  }
});

test("AC2 — --sweep leaves an out-of-scope server (outside the --scope subroot) alive", () => {
  const orphan = newHermeticTmux("leakscan-sweep-");
  orphan.newSession("orphan", "sleep 10000");
  const survivor = newHermeticTmux("leakscan-noscope-");
  survivor.newSession("keep", "sleep 10000");
  try {
    const res = runSweep(orphan.tmp);
    assert.equal(res.status, 0, `sweep must exit 0:\n${res.stdout}\n${res.stderr}`);
    assert.ok(!liveTmuxProcs().includes(orphan.sockPath), "the in-scope orphan must be reaped");
    assert.ok(liveTmuxProcs().includes(survivor.sockPath), "out-of-scope server must survive the sweep");
    assert.ok(fs.existsSync(survivor.tmp), "out-of-scope dir must survive the sweep");
  } finally {
    orphan.cleanup();
    survivor.cleanup();
  }
});

test("AC3 — a second --sweep is a no-op (exit 0, no error, no false kill)", () => {
  const orphan = newHermeticTmux("leakscan-sweep-");
  orphan.newSession("orphan", "sleep 10000");
  const survivor = newHermeticTmux("leakscan-noscope-");
  survivor.newSession("keep", "sleep 10000");
  try {
    const res1 = runSweep(orphan.tmp);
    assert.equal(res1.status, 0, `first sweep must exit 0:\n${res1.stdout}\n${res1.stderr}`);
    const res2 = runSweep(orphan.tmp);
    assert.equal(res2.status, 0, `second sweep must exit 0 (idempotent):\n${res2.stdout}\n${res2.stderr}`);
    assert.match(res2.stdout, /sweep — reaped/, "second sweep must emit the success line, not error");
    assert.ok(liveTmuxProcs().includes(survivor.sockPath), "out-of-scope server must survive BOTH sweeps");
  } finally {
    orphan.cleanup();
    survivor.cleanup();
  }
});

test("force-legacy scope — --sweep drops the QUAY_RUN_ID namespace when no --scope is given", () => {
  // Production wiring runs `--sweep "${repo_root}"` with NO --scope under a runner env that carries
  // QUAY_RUN_ID (full-suite-runner.ts exports it to test.sh). If the sweep kept the namespaced
  // run_root it would scan /tmp/quay-run-<id>/ (empty at suite start) and reap NOTHING — the exact
  // orphan class this task exists for. Assert the force-legacy guard (drop run_root when --scope is
  // absent) is present. Source-level because exercising it behaviorally would sweep the SHARED
  // /tmp/<prefix>* scope and kill concurrent tests' hermetic servers (round-133 cross-flag class).
  const src = fs.readFileSync(SCAN_SH, "utf8");
  assert.match(src, /if \[ -z "\$scope_dir" \]; then\s*\n\s*run_root=""/,
    "--sweep must force run_root=\"\" (legacy scope) when --scope is absent");
});

test("AC4 — scripts/test.sh --buckets path runs --sweep BEFORE --snapshot", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "scripts", "test.sh"), "utf8");
  const lines = src.split("\n");
  // The bucket path is identified by its unique marker comment (the full-suite default path carries
  // the same delta pair but no marker). Bound the search AFTER the marker so the assertion is about
  // the --buckets path, not the full-suite path.
  const bucketIdx = lines.findIndex((l) => l.includes("gap-bucket-subset-tmux-leak-scan-missing"));
  assert.ok(bucketIdx >= 0, "test.sh must still carry the bucket-path marker comment");
  const sweepIdx = lines.findIndex((l, i) => i > bucketIdx && l.includes('tmux-leak-scan.sh" --sweep'));
  const snapIdx = lines.findIndex((l, i) => i > bucketIdx && l.includes('tmux-leak-scan.sh" --snapshot'));
  assert.ok(sweepIdx >= 0, "--sweep must be wired into the --buckets path");
  assert.ok(snapIdx >= 0, "--snapshot must still be in the --buckets path");
  assert.ok(sweepIdx < snapIdx,
    `--sweep (line ${sweepIdx + 1}) must precede --snapshot (line ${snapIdx + 1}) in the --buckets path`);
});

// ── namespaced run root vs the RUNNER-OWNED home (gap-tmux-run-root-home-not-residual) ────────────
// The defect: under QUAY_RUN_ID the namespaced scan enumerated EVERY direct child of
// `<tmp>/quay-run-<id>/` and called it residue. But `home/` is the runner's OWN isolated provider HOME
// (full-suite-runner.ts provisionSuiteHome — HOME/CODEX_HOME/CLAUDE_CONFIG_DIR/XDG_*), created before
// the suite and reclaimed by the runner's teardown, so "still present at the end" is not a leak.
// The pre-run snapshot usually masked it; when the snapshot happened to miss it, a fully green suite
// (`# tests 6507 / # pass 6507`) went red on the runner's own home (rounds 108/109, 2026-12-13).
//
// ⛔ AC1 does NOT just create `home` before the snapshot — that would pass on the OLD code too, via
// the DELTA. It creates `home` AFTER a 0-match snapshot and asserts the scan still reads clean,
// which is only true if the path is IGNORED by ownership rather than masked by the baseline.
// AC2/AC3 are the negative controls that keep the fix from being a blanket exemption of the run root:
// a sibling directory and a tmux process referencing the run root must BOTH still fail.
//
// The fixtures live under `<tmp>/leakscan-ns-*` (no watched prefix) so they are invisible to any
// concurrent legacy scan; namespaced fixtures live BELOW their own suite root, never the live
// runner's namespace.

function namespacedFixture() {
  // ⛔ SHORT names, on purpose: AC3 puts a tmux SOCKET under the run root, and a unix socket path is
  // bounded by sun_path (~107 bytes). Under the full suite TMPDIR is already
  // `/tmp/quay-suite-<pid>-<rand>`, so a descriptive fixture name pushes the socket over the bound and
  // tmux fails with "File name too long" instead of starting (measured in the scoped gate). This is
  // the same constraint that makes the runner's own shortRunId 8 chars.
  const suiteRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lkns-"));
  // No watched prefix inside the id: a concurrent legacy scan must not see this fixture.
  const runId = `lk${process.pid.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const runRoot = path.join(suiteRoot, `quay-run-${runId}`);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tmux-leak-ns-"));
  const env = { ...process.env, TMPDIR: suiteRoot, TMP: suiteRoot, TEMP: suiteRoot, QUAY_RUN_ID: runId };
  return {
    suiteRoot,
    runId,
    runRoot,
    scratch,
    env,
    cleanup() {
      fs.rmSync(scratch, { recursive: true, force: true });
      fs.rmSync(suiteRoot, { recursive: true, force: true });
    },
  };
}

function runNsSnapshot(fx) {
  return spawnSync("bash", [SCAN_SH, "--snapshot", fx.scratch], { encoding: "utf8", timeout: 30_000, env: fx.env });
}

function runNsCheck(fx, { reapWaitMs = "5000", pollMs = "250" } = {}) {
  return spawnSync("bash", [SCAN_SH, "--check", fx.scratch], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...fx.env, TMUX_LEAK_REAP_WAIT_MS: reapWaitMs, TMUX_LEAK_REAP_POLL_MS: pollMs },
  });
}

test("AC1 — namespaced: the runner-owned home/ created AFTER a 0-match snapshot still reads clean", () => {
  const fx = namespacedFixture();
  try {
    const snap = runNsSnapshot(fx);
    assert.equal(snap.status, 0, `snapshot failed:\n${snap.stdout}\n${snap.stderr}`);
    // BOTH halves matter for this assertion to mean anything:
    //  (a) the run root does not exist yet ⇒ the baseline really is 0 matches …
    assert.match(snap.stdout, /before-run snapshot recorded \(0 pre-existing match line\(s\)/,
      "the baseline must be empty, otherwise a DELTA pass would mask the very bug this pins");
    //  (b) … and home appears only afterwards, shaped like the real thing (the seeded XDG roots, a dotfile).
    fs.mkdirSync(path.join(fx.runRoot, "home", ".codex"), { recursive: true });
    fs.mkdirSync(path.join(fx.runRoot, "home", ".local", "share", "quay"), { recursive: true });
    fs.writeFileSync(path.join(fx.runRoot, "home", ".claude.json"), "{}\n");
    const res = runNsCheck(fx, { reapWaitMs: "600", pollMs: "200" });
    assert.equal(res.status, 0,
      `the runner-owned home must be IGNORED, not reported as NEW residue:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /no NEW residual test tmux servers\/dirs/);
    assert.doesNotMatch(res.stderr, /tmux-leak-scan: FAIL/);
    assert.equal(res.stderr.includes(path.join(fx.runRoot, "home")), false,
      "the runner-owned home path must never appear in the verdict");
  } finally {
    fx.cleanup();
  }
});

test("AC2 — namespaced: a NEW direct child created after the snapshot still FAILs and is named (home is not a blanket exemption)", () => {
  const fx = namespacedFixture();
  const residue = path.join(fx.runRoot, "leakscan-residue-sibling");
  try {
    const snap = runNsSnapshot(fx);
    assert.equal(snap.status, 0, `snapshot failed:\n${snap.stdout}\n${snap.stderr}`);
    fs.mkdirSync(path.join(fx.runRoot, "home", ".codex"), { recursive: true }); // the owned child, ignored
    fs.mkdirSync(residue, { recursive: true });                                  // a real leak, still flagged
    const res = runNsCheck(fx, { reapWaitMs: "600", pollMs: "200" });
    assert.equal(res.status, 1, `a NEW sibling under the run root is still residue:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stderr, /tmux-leak-scan: FAIL/);
    assert.match(res.stderr, new RegExp(path.basename(residue)), "the FAIL output must NAME the sibling dir");
    assert.equal(res.stderr.includes(path.join(fx.runRoot, "home")), false,
      "the exclusion is ONE exact path — home must still not be listed");
  } finally {
    fx.cleanup();
  }
});

test("AC3 — namespaced: a tmux process whose argv references the run root still FAILs and the proc line is named", () => {
  const fx = namespacedFixture();
  // A REAL tmux server on a private socket UNDER the run root — the exact shape the scan's proc half
  // exists for (`pgrep -a tmux | grep -F <run_root>`): the server's argv carries `-S <run_root>/…`.
  // That socket file is ALSO a direct child of the run root, so the dir half would flag it anyway; the
  // assertions below pin the PROC line specifically, which is the half the home exclusion must NOT
  // touch (a server parked under home/ would be just as invisible otherwise).
  // `s` is the socket ITSELF (a bare filename, the shortest legal shape) — see the sun_path note in
  // namespacedFixture() for why every byte here is deliberate.
  const sockPath = path.join(fx.runRoot, "s");
  let started = false;
  try {
    const snap = runNsSnapshot(fx);
    assert.equal(snap.status, 0, `snapshot failed:\n${snap.stdout}\n${snap.stderr}`);
    fs.mkdirSync(fx.runRoot, { recursive: true, mode: 0o700 }); // the socket lives directly in the run root
    assert.ok(sockPath.length < 100,
      `fixture bug: the tmux socket path must stay under sun_path (~107 bytes), got ${sockPath.length}: ${sockPath}`);
    const env = { ...process.env };
    delete env.TMUX;
    const up = tmux(["new-session", "-d", "-s", "lknstest", "sleep 300"], { socket: sockPath, env });
    assert.equal(up.status, 0, `the fixture tmux server must start:\n${up.stderr}`);
    started = true;
    const res = runNsCheck(fx, { reapWaitMs: "600", pollMs: "200" });
    assert.equal(res.status, 1, `a tmux referencing the run root is still a leak:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stderr, /tmux-leak-scan: FAIL/);
    // The proc line is the raw `pgrep -a` line: "<pid> tmux -S <run root>/…".
    const procLine = res.stderr.split("\n").find((l) => /^\d+ tmux /.test(l) && l.includes(fx.runRoot));
    assert.ok(procLine, `the FAIL output must NAME the tmux proc line referencing ${fx.runRoot}:\n${res.stderr}`);
  } finally {
    if (started) {
      tmux(["kill-server"], { socket: sockPath, env: { ...process.env } });
      for (let i = 0; i < 40; i += 1) {
        if (!liveTmuxProcs().includes(sockPath)) break;
        spawnSync("sleep", ["0.1"]);
      }
    }
    fx.cleanup();
  }
});

test("AC4 — legacy (no QUAY_RUN_ID) prefix scope is UNCHANGED: a NEW matching-prefix dir still FAILs, and run-namespace children stay out of scope", () => {
  // The exclusion above must be scoped to the runner's OWN namespace. With QUAY_RUN_ID unset the scan
  // keeps the historical `/tmp/<prefix>*` glob — so a freshly created skv- dir still reds, and a
  // `quay-run-<id>/home` (not a watched prefix) is still NOT part of the legacy scope.
  const leak = fs.mkdtempSync(path.join(os.tmpdir(), "skv-leakscan-ns-"));
  const nsRoot = path.join(os.tmpdir(), `quay-run-legacyscope${process.pid}`);
  const nsHome = path.join(nsRoot, "home");
  const env = { ...process.env };
  delete env.QUAY_RUN_ID;
  try {
    fs.mkdirSync(nsHome, { recursive: true });
    const res = spawnSync("bash", [SCAN_SH], { encoding: "utf8", timeout: 30_000, env });
    assert.equal(res.status, 1, `the legacy absolute scan must still FAIL on a NEW prefix dir:\n${res.stdout}\n${res.stderr}`);
    assert.match(res.stderr, new RegExp(path.basename(leak)), "the legacy scan must name the new skv- dir");
    assert.equal(res.stderr.includes(nsHome), false,
      "legacy scope is the /tmp prefix glob — run-namespace children were never in it and must not enter it");
  } finally {
    fs.rmSync(leak, { recursive: true, force: true });
    fs.rmSync(nsRoot, { recursive: true, force: true });
  }
});
