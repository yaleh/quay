// @test-group lowconc
// @load-sensitive child-spawn
// @load-sensitive-entry 2026-12-21 child-spawn (the AC3b case spawns a real full-suite-runner.ts + fake-suite
//   child, same load-sensitive family as full-suite-runner-cgroup.test.mjs; the rest of this file is pure /
//   temp-dir only)
// suite-round-memory-projection-check.test.mjs — the round memory dimension has ONE measurement.
//
// (tasks/gap-suite-round-mem-peak-mb-projects-journal-not-cgroup AC1–AC6 + DoD.)
//
// WHAT THIS FILE PINS. The round record's `mem_peak_mb` used to be projected from systemd's
// `Consumed … memory peak` journal line while the runner already sampled the suite scope cgroup's
// kernel `memory.peak` (evidence `peakBytes`). Measured 2026-12-21: journal 40.7 MB vs 3,900 MB for
// the same round — a plausible-looking wrong number (硬规则 3b/4). The cases below make the two
// halves falsifiable:
//   • the PROJECTION takes the cgroup value (never the journal one) and reports `null` + a named
//     reason when the cgroup reading is unavailable (AC5);
//   • the CHECKER exits 0 only when every declared-source row is within the declared tolerance, exits
//     1 on missing/inconsistent values, and exits 3 (NOT-EVALUATED) for pre-fix rows / absent
//     evidence — three distinct outcomes, so 「查过且合格」 and 「没查成」 cannot share a shape;
//   • the RUNNER end-to-end lands `mem_peak_mb: null` + `mem_peak_source: "unavailable"` + a named
//     reason (naming the journal value it REFUSED) when the sampler cannot measure (AC3b).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { projectRoundMemPeak } from "../scripts/suite-accounting.ts";
import {
  EXIT_FAIL,
  EXIT_NOT_EVALUATED,
  EXIT_PASS,
  MEM_PEAK_TOLERANCE_PCT,
  evaluateRow,
  runCheck,
} from "../scripts/suite-round-memory-projection-check.ts";
import { fakeSuite, runRunner, waitExit, lastRoundRecord, GREEN_SUITE } from "./helpers/full-suite-runner-harness.mjs";

const MIB = 1024 * 1024;
const CHECKER = new URL("../scripts/suite-round-memory-projection-check.ts", import.meta.url).pathname;

/** A hermetic workspace root: `.quay/verification-round.jsonl` + one evidence file per entry. */
function fixtureRoot(rounds, evidence = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "suite-round-mem-projection-"));
  const stateDir = path.join(root, ".quay");
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, "verification-round.jsonl"), rounds.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  for (const [runId, peakBytes] of Object.entries(evidence)) {
    fs.writeFileSync(
      path.join(stateDir, `suite-memory-evidence-${runId}.json`),
      JSON.stringify({ runId, peakBytes }) + "\n",
      "utf8",
    );
  }
  return root;
}

function cli(root, extra = []) {
  return spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CHECKER, "--root", root, "--check", ...extra], {
    encoding: "utf8",
  });
}

// ── AC5: the projection source (⛔ not an identity) ─────────────────────────────────────────────────

test("AC5 — projection takes evidence peakBytes, NOT the journal mem_peak_mb (40.7 MB / 3900 MB real pair)", () => {
  const real = projectRoundMemPeak({ scopePeakBytes: 4089491456, journalMemPeakMb: 40.7 });
  assert.equal(real.mem_peak_source, "scope-peak", "the value's provenance is the cgroup scope peak");
  assert.equal(real.mem_peak_reason, null, "a successful projection carries no reason");
  assert.ok(Math.abs(real.mem_peak_mb - 3900) < 1, `evidence side wins (got ${real.mem_peak_mb} MB, ≈3900)`);
  assert.notEqual(real.mem_peak_mb, 40.7, "the journal value is REFUSED even though it is readable");

  // NEGATIVE ARM: the reverted implementation (project the journal value) fails the SAME assertion.
  // This is what makes the test red if someone "fixes" it back to `scopeConsumedLoad.mem_peak_mb`.
  const reverted = 40.7;
  assert.ok(Math.abs(reverted - 3900) >= 1, "a journal-priority projection would RED this test's ≈3900 assertion");
});

test("AC5 — projection with evidence unavailable is explicit null + a NAMED reason (never the journal 40.7)", () => {
  const readFail = projectRoundMemPeak({
    scopePeakBytes: "unknown",
    journalMemPeakMb: 40.7,
    scopePeakReason: "the sampler's 283 sample(s) never read the scope cgroup's memory.peak",
  });
  assert.equal(readFail.mem_peak_mb, null, "no evidence ⇒ null, ⛔ not 40.7 (缺值 ≠ 一个合理的错数)");
  assert.equal(readFail.mem_peak_source, "unavailable", "an independent provenance state, not a value");
  assert.match(readFail.mem_peak_reason, /never read the scope cgroup/, "the sampler's own reason is carried");
  assert.match(readFail.mem_peak_reason, /40\.7/, "the refused journal reading is named for diagnosis");

  const noReason = projectRoundMemPeak({ scopePeakBytes: null, journalMemPeakMb: null });
  assert.equal(noReason.mem_peak_mb, null);
  assert.equal(noReason.mem_peak_source, "unavailable");
  assert.ok(noReason.mem_peak_reason && noReason.mem_peak_reason.length > 10, "even the bare case names why");
});

test("projection treats 0 bytes as a REAL zero reading (not 'unknown')", () => {
  const zero = projectRoundMemPeak({ scopePeakBytes: 0, journalMemPeakMb: 3 });
  assert.equal(zero.mem_peak_mb, 0, "a kernel peak of 0 is a measurement, not absence");
  assert.equal(zero.mem_peak_source, "scope-peak");
});

// ── AC4 / AC1: the positive control (two consistent rows ⇒ exit 0) ────────────────────────────────

test("AC4 — two consistent rows ⇒ checker exit 0 and per-row deviation ≈ 0", () => {
  const root = fixtureRoot(
    [
      { runId: "r-a", round: 1, mem_peak_mb: 4000, mem_peak_source: "scope-peak", mem_peak_reason: null },
      { runId: "r-b", round: 2, mem_peak_mb: 512.5, mem_peak_source: "scope-peak", mem_peak_reason: null },
    ],
    { "r-a": 4000 * MIB, "r-b": Math.round(512.5 * MIB) },
  );
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_PASS, `expected pass, got ${r.code}: ${r.reason}`);
    assert.equal(r.counts.pass, 2);
    assert.equal(r.counts.fail, 0);
    assert.equal(r.counts.notEvaluated, 0);
    assert.equal(r.tolerancePct, MEM_PEAK_TOLERANCE_PCT);
    for (const c of r.checks) {
      assert.ok(c.deviationPct !== null && c.deviationPct < 0.01, `deviation is a real measurement (${c.deviationPct})`);
      assert.equal(c.mem_peak_mb !== null && c.peakBytes !== null, true, "both readings are printed");
    }
    const proc = cli(root);
    assert.equal(proc.status, EXIT_PASS, `CLI exit 0 (stderr: ${proc.stderr})`);
    assert.match(proc.stdout, /pass=2 fail=0/, "the CLI prints the counts");
    assert.match(proc.stdout, /tolerance=1%/, "the CLI declares the tolerance");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── AC2 / AC3a / AC3c: definite violations ⇒ exit 1 ───────────────────────────────────────────────

test("AC3a — journal 40 MB / sampler 4000 MB (value vs evidence inconsistent) ⇒ exit 1", () => {
  const root = fixtureRoot(
    [{ runId: "r-bad", round: 9, mem_peak_mb: 40, mem_peak_source: "scope-peak", mem_peak_reason: null }],
    { "r-bad": 4000 * MIB },
  );
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_FAIL, `inconsistent ⇒ FAIL (got ${r.code}: ${r.reason})`);
    assert.equal(r.checks[0].state, "inconsistent");
    assert.ok(r.checks[0].deviationPct > 98, `the measured deviation is reported (${r.checks[0].deviationPct})`);
    assert.equal(cli(root).status, EXIT_FAIL, "CLI exit 1");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2 — round value missing (null) while evidence HAS a value ⇒ exit 1 (缺值 ≠ 合格)", () => {
  const root = fixtureRoot(
    [{ runId: "r-null", round: 10, mem_peak_mb: null, mem_peak_source: "unavailable", mem_peak_reason: "nothing read" }],
    { "r-null": 4000 * MIB },
  );
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_FAIL, `missing value + evidence ⇒ FAIL (got ${r.code}: ${r.reason})`);
    assert.equal(r.checks[0].state, "round-value-missing");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC3c — round record MISSING the mem_peak_mb key while evidence has a value ⇒ exit 1", () => {
  const root = fixtureRoot([{ runId: "r-nokey", round: 11 }], { "r-nokey": 4000 * MIB });
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_FAIL, `missing key + evidence ⇒ FAIL (got ${r.code}: ${r.reason})`);
    assert.equal(r.checks[0].state, "round-key-missing");
    assert.equal(cli(root).status, EXIT_FAIL, "CLI exit 1");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a declared source=unavailable contradicting a numeric value ⇒ exit 1", () => {
  const root = fixtureRoot(
    [{ runId: "r-contra", round: 12, mem_peak_mb: 12, mem_peak_source: "unavailable", mem_peak_reason: "x" }],
    { "r-contra": 4000 * MIB },
  );
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_FAIL);
    assert.equal(r.checks[0].state, "source-contradicts-value");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── AC2 / AC3b: NOT-EVALUATED is its own exit code, never the pass shape ─────────────────────────

test("AC3b — sampler unavailable: round null+reason and evidence peakBytes=unknown ⇒ exit 3, not 0", () => {
  const root = fixtureRoot(
    [
      {
        runId: "r-blind",
        round: 13,
        mem_peak_mb: null,
        mem_peak_source: "unavailable",
        mem_peak_reason: "the suite-memory sampler is disabled on this round (QUAY_TEST_SUITE_MEMORY_SAMPLER=off) — no cgroup peak was measured",
      },
    ],
    { "r-blind": "unknown" },
  );
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_NOT_EVALUATED, `unmeasurable ⇒ NOT-EVALUATED (got ${r.code}: ${r.reason})`);
    assert.equal(r.checks[0].verdict, "not-evaluated");
    assert.equal(r.checks[0].state, "evidence-unavailable");
    assert.notEqual(r.code, EXIT_PASS, "an unmeasurable round must never read as qualified");
    assert.equal(cli(root).status, EXIT_NOT_EVALUATED, "CLI exit 3");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC6 (rule) — a PRE-FIX row is NOT-EVALUATED with its deviation, never qualified and never retro-failed", () => {
  // The real 2026-12-21 pair: journal-projected 40.7 MB vs the same round's cgroup 3,908.9 MB.
  const root = fixtureRoot([{ runId: "r-prefix", round: 81, mem_peak_mb: 40.7 }], { "r-prefix": 4089491456 });
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_NOT_EVALUATED, `pre-fix ⇒ third state (got ${r.code}: ${r.reason})`);
    const c = r.checks[0];
    assert.equal(c.state, "pre-fix");
    assert.equal(c.verdict, "not-evaluated");
    assert.equal(c.declaredSource, null, "no mem_peak_source ⇒ the row predates the projection");
    assert.equal(c.mem_peak_mb, 40.7);
    assert.equal(c.peakBytes, 4089491456);
    assert.ok(c.deviationPct > 98, `the measured deviation is reported (${c.deviationPct}%)`);
    assert.notEqual(c.verdict, "pass", "old rows are never replayed through today's contract as qualified");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("evidence file absent/pruned while a value exists ⇒ NOT-EVALUATED (cannot reconcile), not pass", () => {
  const root = fixtureRoot([{ runId: "r-gone", round: 14, mem_peak_mb: 3900, mem_peak_source: "scope-peak" }]);
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_NOT_EVALUATED);
    assert.equal(r.checks[0].evidenceState, "absent");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an empty ledger ⇒ NOT-EVALUATED (nothing evaluated is not a pass)", () => {
  const root = fixtureRoot([]);
  try {
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_NOT_EVALUATED);
    assert.match(r.reason, /nothing was evaluated/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--window judges only the last N ledger rows", () => {
  const root = fixtureRoot(
    [
      { runId: "r-1", round: 1, mem_peak_mb: 40, mem_peak_source: "scope-peak" }, // inconsistent, but outside the window
      { runId: "r-2", round: 2, mem_peak_mb: 4000, mem_peak_source: "scope-peak" },
    ],
    { "r-1": 4000 * MIB, "r-2": 4000 * MIB },
  );
  try {
    const all = runCheck({ root });
    assert.equal(all.code, EXIT_FAIL, "the full window sees the bad row");
    const lastOne = runCheck({ root, window: 1 });
    assert.equal(lastOne.code, EXIT_PASS, "window=1 judges only the last row");
    assert.equal(lastOne.checks.length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("evaluateRow treats an unknown mem_peak_source as unreadable (independent third state)", () => {
  const c = evaluateRow({ runId: "r-x", mem_peak_mb: 10, mem_peak_source: "future-source" }, { state: "read", peakBytes: 10 * MIB, reason: "" });
  assert.equal(c.state, "unknown-source");
  assert.equal(c.verdict, "not-evaluated");
});

// ── AC3b end-to-end: the RUNNER's round record when the sampler cannot measure ────────────────────

test("AC3b end-to-end — sampler unavailable ⇒ record mem_peak_mb:null + mem_peak_source:unavailable + named reason", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-round-mem-"));
  const { f, dir } = fakeSuite(GREEN_SUITE);
  try {
    const child = runRunner({
      root,
      command: `bash ${f}`,
      laneCount: 2,
      env: {
        QUAY_TEST_SCOPE_UNIT: "run-roundmem-seam.scope",
        QUAY_TEST_JOURNALCTL_OUTPUT:
          "Aug 12 18:42:48 h systemd[2938]: run-roundmem-seam.scope: Consumed 2957.234s CPU time, 1.5G memory peak, 0B memory swap peak.",
        QUAY_TEST_SUITE_MEMORY_SAMPLER: "off",
      },
    });
    const { code } = await waitExit(child);
    assert.equal(code, 0, "a green hermetic round stays green");
    const rec = lastRoundRecord(root);
    assert.equal(rec.mem_peak_mb, null, "no cgroup sampling ⇒ null, ⛔ never the journal's 1536 MB");
    assert.equal(rec.mem_peak_source, "unavailable", "the provenance is a value, not a guess");
    assert.match(rec.mem_peak_reason, /sampler/i, "the reason names the missing instrument");
    assert.match(rec.mem_peak_reason, /1536/, "the reason names the journal reading it REFUSED");
    // The journal's OTHER dimensions are unaffected (the CPU half was never the broken one).
    assert.ok(Math.abs(rec.cpu_time_s - 2957.234) < 1e-6, "cpu_time_s still comes from the Consumed line");
    assert.equal(rec.swap_peak_mb, 0, "swap_peak_mb still comes from the Consumed line");
    // …and the checker must call this row NOT-EVALUATED, not qualified (no evidence file exists).
    const r = runCheck({ root });
    assert.equal(r.code, EXIT_NOT_EVALUATED, `the unmeasurable round is NOT-EVALUATED (got ${r.code}: ${r.reason})`);
    assert.notEqual(r.code, EXIT_PASS);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
