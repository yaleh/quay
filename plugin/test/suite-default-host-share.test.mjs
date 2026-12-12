// @test-group engine
// suite-default-host-share.test.mjs — gap-suite-default-oversubscription-assumes-dedicated-host
// (人 2026-12-12 裁定：候选 1 = host-level share declaration).
//
// The defect this pins: the suite's DEFAULT lane count meant "this host is mine"
// (max(1, floor((nproc − in_use) × oversub / S))). The per-repo suite lock gives NO host-level
// reservation, so on a shared host every workspace without a `suite:` section opened ~nproc lanes at
// the same time (2026-11-06: 25 anchors / 21 project roots / 8 users, loadavg → 158, 88 cgroup OOM
// kills in one window). The fix is a DEFAULT whose meaning is "one workspace's share of a shared
// host", read from ONE host-level declaration every workspace shares.
//
// What is pinned here (one arm per AC):
//   AC2 — the default is strictly below os.availableParallelism() (both numbers printed) and a
//         freshly-shaped workspace inherits it (the derivation reads no workspace path at all).
//   AC3 — the value is HOST-DERIVED: moving the host reading OR the declaration reading moves it, and
//         the generation point carries no machine-spec literal.
//   AC4 — negative control: a workspace with NO `suite:` section gets the SAME bounded default (the
//         fix is not an init-template-only fix).
//   AC5 — an explicit declared ceiling V is the value handed to the spawn line and does NOT vary with
//         the host's core count; the forwarding site is pinned by code position.
//   AC6 — no over-tightening: a single suite on a shared host still gets > 1 lane.
//   plus the fail-closed-direction arms (missing / unreadable / malformed / unknown-key / bad value ⇒
//   CONSERVATIVE share with declared:false + a reason — never the old whole-host default, and never
//   the same output shape as "read a declaration").
//
// ⛔ This file deliberately does NOT spawn scripts/test.sh (test-isolation-check R3: no test spawns the
// whole runner). The end-to-end literal on a REAL spawned `node --test` cmdline is recorded as
// evidence in the task body; here the derivation + the forwarding-site code position are pinned.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  CONSERVATIVE_SHARERS,
  HOST_SHARE_ENV_SEAM,
  applyHostShare,
  divideByHostShare,
  hostShareCandidates,
  hostShareForDefault,
  readHostShare,
} from "../scripts/host-share.ts";
import { defaultPhaseConcurrencyDirect, defaultTestConcurrency } from "../scripts/runner-concurrency.ts";

const SCRIPT_DIR = path.dirname(new URL(import.meta.url).pathname);
const HOST_SHARE_SRC = path.join(SCRIPT_DIR, "..", "scripts", "host-share.ts");
const RUNNER_CONCURRENCY = path.join(SCRIPT_DIR, "..", "scripts", "runner-concurrency.ts");
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..", "..");

/** Every env knob the derivation family reads. Any NOT passed to withEnv is CLEARED for the call
 *  (restored after) — ambient leakage (a driver exporting QUAY_MAX_OVERSUBSCRIPTION, an outer suite
 *  carrying RESOURCE_GATE_NPROC) can otherwise silently re-anchor a fixture. */
const SEAM_ENV = [
  "RESOURCE_GATE_NPROC",
  "RESOURCE_GATE_CONCURRENT_SUITES",
  "RESOURCE_GATE_OVERSUBSCRIPTION",
  "QUAY_MAX_OVERSUBSCRIPTION",
  "QUAY_MAX_CONCURRENT_SUITES",
  "QUAY_PHASE_OVERLAP",
  "RESOURCE_GATE_TEST_NODE_PROCS",
  HOST_SHARE_ENV_SEAM,
];

/** Run `fn` with exactly these seams (everything else in SEAM_ENV cleared), then restore. */
function withEnv(seams, fn) {
  const saved = {};
  for (const k of SEAM_ENV) saved[k] = process.env[k];
  for (const k of SEAM_ENV) delete process.env[k];
  for (const [k, v] of Object.entries(seams)) process.env[k] = v;
  try {
    return fn();
  } finally {
    for (const k of SEAM_ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

/** Write a declaration file into a per-run temp dir and return its absolute path. The text is taken
 *  VERBATIM so the malformed / unknown-key arms are real files, not objects the parser never sees. */
function writeDeclaration(text, dir) {
  const p = path.join(dir, "host-share.yml");
  fs.writeFileSync(p, text, "utf8");
  return p;
}

function tmpDir(t) {
  return fs.mkdtempSync(path.join(os.tmpdir(), "host-share-"));
}

// ── AC2: the default is bounded below availableParallelism ────────────────────────────────────────

test("AC2 — the DEFAULT derived lane count is strictly below os.availableParallelism() (both numbers printed)", (t) => {
  const dir = tmpDir(t);
  try {
    // Hermetic arm: a declaration path that does NOT exist ⇒ the conservative fallback is in force.
    // This is the shape a freshly-initialized workspace sees on a host with no declaration.
    const absent = path.join(dir, "does-not-exist.yml");
    const { derived, avail } = withEnv(
      { RESOURCE_GATE_TEST_NODE_PROCS: "0", [HOST_SHARE_ENV_SEAM]: absent },
      () => ({ derived: defaultTestConcurrency(), avail: os.availableParallelism() }),
    );
    assert.ok(derived >= 1, `the default must stay runnable (>= 1 lane), got ${derived}`);
    assert.ok(
      derived < avail,
      `the DEFAULT must be a SHARE of the host, not the whole host: derived=${derived} vs availableParallelism=${avail}`,
    );

    // Real-host arm (no seam): whatever THIS host resolves must also be bounded. Printed separately
    // because "the host declares sharers:X" and "the fallback is in force" are different states.
    const real = withEnv({ RESOURCE_GATE_TEST_NODE_PROCS: "0" }, () => ({
      derived: defaultTestConcurrency(),
      share: readHostShare(),
    }));
    assert.ok(
      real.derived < os.availableParallelism(),
      `real-host default must also be bounded: derived=${real.derived} vs availableParallelism=${os.availableParallelism()} (source=${real.share.source ?? "conservative-fallback"})`,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AC2 — a freshly-shaped workspace inherits the bounded default: the derivation reads NO workspace path", () => {
  // The derivation is workspace-independent by construction — that is WHY a newly `quay init`ed
  // workspace is bounded with no init-template edit. Pin it structurally (the generation point, not a
  // prose claim): the declaration reader takes no workspace root and reads no workspace config, so a
  // `suite:` section cannot be what bounds the default.
  const shareSrc = fs.readFileSync(HOST_SHARE_SRC, "utf8");
  assert.ok(!/--root/.test(shareSrc), "host-share.ts must not take a workspace root — the default is host-level");
  for (const file of [HOST_SHARE_SRC, RUNNER_CONCURRENCY]) {
    const src = fs.readFileSync(file, "utf8");
    assert.ok(
      !/\.quay[\\/]config\.yml/.test(src),
      `${path.basename(file)} must not read the workspace config — a suite: section is not what bounds the default`,
    );
  }
});

// ── AC3: host-derived (both readings move the value) + no machine-spec literal ────────────────────

test("AC3 — moving the DECLARATION reading moves the derived value (sharers 2 ⇒ 8 ⇒ 32 on the same host)", (t) => {
  const dir = tmpDir(t);
  try {
    const at = (sharers) => {
      const decl = writeDeclaration(`sharers: ${sharers}\n`, dir);
      return withEnv({ RESOURCE_GATE_NPROC: "64", RESOURCE_GATE_TEST_NODE_PROCS: "0", [HOST_SHARE_ENV_SEAM]: decl }, () =>
        defaultTestConcurrency(),
      );
    };
    assert.equal(at(2), 32, "64 cores ÷ 2 sharers = 32");
    assert.equal(at(8), 8, "64 cores ÷ 8 sharers = 8");
    assert.equal(at(32), 2, "64 cores ÷ 32 sharers = 2");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AC3 — moving the HOST reading moves the derived value (same declaration, different nproc seam)", (t) => {
  const dir = tmpDir(t);
  try {
    const decl = writeDeclaration("sharers: 4\n", dir);
    const derivedAt = (nproc) =>
      withEnv({ RESOURCE_GATE_NPROC: String(nproc), RESOURCE_GATE_TEST_NODE_PROCS: "0", [HOST_SHARE_ENV_SEAM]: decl }, () =>
        defaultTestConcurrency(),
      );
    assert.equal(derivedAt(64), 16, "64 ÷ 4 = 16");
    assert.equal(derivedAt(32), 8, "32 ÷ 4 = 8");
    assert.notEqual(derivedAt(64), derivedAt(32), "the ledger value is READ, not a constant");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AC3 — the generation point carries NO machine-spec literal (no 16/32/64/128 token in host-share.ts)", () => {
  const src = fs.readFileSync(HOST_SHARE_SRC, "utf8");
  const hits = [...src.matchAll(/(?:^|[^0-9])(16|32|64|128)(?![0-9])/g)].map((m) => m[1]);
  assert.deepEqual(hits, [], `host-share.ts must carry no machine-spec literal, found: ${hits.join(", ")}`);
});

// ── AC4: the negative control — a workspace with NO `suite:` section is bounded too ───────────────

test("AC4 (negative control) — a workspace with NO `suite:` section runs the SAME bounded default (not an init-template-only fix)", (t) => {
  const dir = tmpDir(t);
  try {
    // A minimal, real workspace config with NO `suite:` section — the shape of every project that
    // was running on the old whole-host default (claudecodeui / cantus / archguard / meta-cc / …).
    fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".quay", "config.yml"), "provider: native\n", "utf8");
    const suiteCfg = execFileSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", path.join(SCRIPT_DIR, "..", "scripts", "suite-params.ts"), "--json", "--root", dir],
      { encoding: "utf8" },
    );
    assert.equal(suiteCfg.trim(), "{}", "precondition: the fixture workspace carries no suite: section");

    const absent = path.join(dir, "no-host-declaration.yml");
    const env = { ...process.env, RESOURCE_GATE_NPROC: "64", RESOURCE_GATE_TEST_NODE_PROCS: "0", [HOST_SHARE_ENV_SEAM]: absent };
    for (const k of ["RESOURCE_GATE_CONCURRENT_SUITES", "RESOURCE_GATE_OVERSUBSCRIPTION", "QUAY_MAX_OVERSUBSCRIPTION"]) delete env[k];
    const run = (cwd) =>
      Number(
        execFileSync(process.execPath, ["--no-warnings", "--experimental-strip-types", RUNNER_CONCURRENCY, "--default-test-concurrency"], {
          cwd,
          env,
          encoding: "utf8",
        }).trim(),
      );
    const fromWorkspace = run(dir); // an "old" workspace without a suite: section
    const fromRepo = run(REPO_ROOT); // this repo (its own gitignored config is NOT read by the derivation)
    assert.equal(fromWorkspace, fromRepo, "the default does not depend on which workspace asks");
    assert.equal(fromWorkspace, 8, "64 cores ÷ the conservative 8 sharers = 8 — bounded without any suite: section");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── AC5: an explicit declared ceiling is authoritative and nproc-independent ──────────────────────

test("AC5 — a declared `max_test_concurrency` V is the derived value and does NOT vary with nproc", (t) => {
  const dir = tmpDir(t);
  try {
    const decl = writeDeclaration("sharers: 8\nmax_test_concurrency: 6\n", dir);
    const at = (nproc) =>
      withEnv({ RESOURCE_GATE_NPROC: String(nproc), RESOURCE_GATE_TEST_NODE_PROCS: "0", [HOST_SHARE_ENV_SEAM]: decl }, () =>
        defaultTestConcurrency(),
      );
    assert.equal(at(128), 6, "explicit ceiling wins over the share division");
    assert.equal(at(16), 6, "…and does not move when the host reading shrinks");
    assert.equal(at(4), 6, "…nor when it shrinks below the ceiling (the declaration is about THIS host)");
    // The phase budgets stay host/shape-derived — the ceiling names the MAIN spawn line only.
    const phase = withEnv({ RESOURCE_GATE_NPROC: "64", RESOURCE_GATE_TEST_NODE_PROCS: "0", [HOST_SHARE_ENV_SEAM]: decl }, () =>
      defaultPhaseConcurrencyDirect(),
    );
    assert.equal(phase, 4, "phase budget = 64 ÷ (S=1 × P=2 × sharers=8) = 4 — the named ceiling does not govern it");
    // A CEILING is a host-level CAP, not a default: it binds even a workspace that declared its own
    // share (an explicit oversubscription), where the sharer DIVISION stands down.
    const capped = withEnv(
      { RESOURCE_GATE_NPROC: "128", RESOURCE_GATE_TEST_NODE_PROCS: "0", QUAY_MAX_OVERSUBSCRIPTION: "0.5", [HOST_SHARE_ENV_SEAM]: decl },
      () => defaultTestConcurrency(),
    );
    assert.equal(capped, 6, "an explicit per-workspace share does not escape a declared host ceiling");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AC5 — the forwarding site hands the derived value to the spawned `node --test` as --test-concurrency (code position)", () => {
  // Positional pin (硬规则 2): the value that reaches the process cmdline is the exec line's, not a
  // prose claim. The REAL spawned-cmdline reading is recorded in the task body.
  const testSh = fs.readFileSync(path.join(REPO_ROOT, "scripts", "test.sh"), "utf8");
  assert.match(
    testSh,
    /exec node --test --test-concurrency="\$\(default_test_concurrency\)"/,
    "test.sh must exec node --test with the derived default spliced into --test-concurrency",
  );
});

// ── AC6: no over-tightening ───────────────────────────────────────────────────────────────────────

test("AC6 — no over-tightening: a single suite on a shared host still gets MORE than one lane", (t) => {
  const dir = tmpDir(t);
  try {
    const decl = writeDeclaration("sharers: 4\n", dir);
    const lanes = withEnv({ RESOURCE_GATE_NPROC: "64", RESOURCE_GATE_TEST_NODE_PROCS: "0", [HOST_SHARE_ENV_SEAM]: decl }, () =>
      defaultTestConcurrency(),
    );
    assert.ok(lanes > 1, `the fix must not crush every suite to one lane, got ${lanes}`);
    assert.equal(lanes, 16, "64 cores ÷ 4 sharers = 16 lanes for the single suite");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AC6 — budgets stay >= 1 on a tiny host (max(1, …) is preserved through the share division)", (t) => {
  const dir = tmpDir(t);
  try {
    const decl = writeDeclaration("sharers: 8\n", dir);
    const lanes = withEnv({ RESOURCE_GATE_NPROC: "1", RESOURCE_GATE_TEST_NODE_PROCS: "0", [HOST_SHARE_ENV_SEAM]: decl }, () =>
      defaultTestConcurrency(),
    );
    assert.equal(lanes, 1, "floor(1/8) clamps at 1 — never 0 lanes");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── fail-closed direction = CONSERVATIVE share, reported as its own state ─────────────────────────

test("declaration arms — missing / empty / malformed / unknown-key / bad value all fall to the CONSERVATIVE share with a reason", (t) => {
  const dir = tmpDir(t);
  try {
    const arm = (text) => withEnv({ [HOST_SHARE_ENV_SEAM]: writeDeclaration(text, dir) }, () => readHostShare());

    const missing = withEnv({ [HOST_SHARE_ENV_SEAM]: path.join(dir, "absent.yml") }, () => readHostShare());
    assert.equal(missing.declared, false, "an absent declaration is NOT reported as 'declared'");
    assert.equal(missing.sharers, CONSERVATIVE_SHARERS, "absent ⇒ conservative share");
    assert.ok((missing.fallbackReason ?? "").length > 0, "absent ⇒ a reason (never silent)");

    for (const [label, text] of [
      ["empty file", ""],
      ["malformed YAML", "sharers: [unclosed\n"],
      ["not a mapping", "- 1\n- 2\n"],
      ["unknown key", "sharers: 4\ncores: 8\n"],
      ["sharers = 0", "sharers: 0\n"],
      ["sharers not an integer", "sharers: 2.5\n"],
      ["sharers as a string", "sharers: \"4\"\n"],
      ["ceiling = 0", "max_test_concurrency: 0\n"],
      ["no keys at all", "{}\n"],
    ]) {
      const got = arm(text);
      assert.equal(got.declared, false, `${label}: must NOT be trusted`);
      assert.equal(got.sharers, CONSERVATIVE_SHARERS, `${label}: conservative share, not the old whole-host default`);
      assert.ok((got.fallbackReason ?? "").length > 0, `${label}: a reason is mandatory (硬规则 3b)`);
      assert.equal(got.source, null, `${label}: no source, so a consumer cannot mistake it for a declaration`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("declaration arms — a valid declaration is DECLARED with its source; the env seam is exclusive", (t) => {
  const dir = tmpDir(t);
  try {
    const decl = writeDeclaration("sharers: 3\n", dir);
    const { got, candidates } = withEnv({ [HOST_SHARE_ENV_SEAM]: decl }, () => ({
      got: readHostShare(),
      candidates: hostShareCandidates(),
    }));
    assert.equal(got.declared, true);
    assert.equal(got.sharers, 3);
    assert.equal(got.source, decl, "the reading names WHERE it came from");
    assert.equal(got.fallbackReason, undefined, "a declared reading carries no fallback reason");
    // The seam is exclusive — the candidate list is exactly the seam (no /etc, no $HOME fallthrough),
    // so a test can never accidentally read the real host's declaration.
    assert.deepEqual(candidates, [decl]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an EXPLICIT per-workspace share declaration stands the host-level default down (no double division)", (t) => {
  const dir = tmpDir(t);
  try {
    const decl = writeDeclaration("sharers: 8\n", dir);
    // 人 2026-11-06 per-project ruling carried `max_oversubscription: 0.1875` = "my share of the host".
    // Stacking the host divisor on top of it would turn 24 lanes into 2 on the same host.
    const lanes = withEnv(
      { RESOURCE_GATE_NPROC: "128", RESOURCE_GATE_TEST_NODE_PROCS: "0", QUAY_MAX_OVERSUBSCRIPTION: "0.1875", [HOST_SHARE_ENV_SEAM]: decl },
      () => defaultTestConcurrency(),
    );
    assert.equal(lanes, 24, "an explicit oversubscription is itself a share declaration ⇒ the host divisor does not stack");
    assert.equal(
      withEnv({ QUAY_MAX_OVERSUBSCRIPTION: "0.1875", [HOST_SHARE_ENV_SEAM]: decl }, () => hostShareForDefault()),
      null,
      "hostShareForDefault() reports the stand-down explicitly (null), it does not silently read the declaration",
    );
    // Negative control: with the knob ABSENT the host-level default IS in force.
    assert.notEqual(
      withEnv({ [HOST_SHARE_ENV_SEAM]: decl }, () => hostShareForDefault()),
      null,
      "no explicit share ⇒ the host-level default applies",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("applyHostShare / divideByHostShare — null (stood down) returns the raw pre-share expression", () => {
  assert.equal(applyHostShare(32, 2, null), 16, "32/2 with no share");
  assert.equal(divideByHostShare(32, 2, null), 16, "32/2 with no share");
  assert.equal(applyHostShare(4, 2, null), 2);
  assert.equal(applyHostShare(1, 8, null), 1, "max(1, …) survives the stood-down path too");
});
