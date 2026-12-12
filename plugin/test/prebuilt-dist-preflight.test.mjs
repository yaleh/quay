// @test-group engine
// prebuilt-dist-preflight.test.mjs — pins plugin/scripts/prebuilt-dist-preflight.sh
// (gap-worktree-prebuild-dist-contract AC1) and its AGREEMENT with
// packages/quay/test/helpers/cli-entry.mjs's freshness predicate.
//
// Why an agreement pin and not two independent assertions: the preflight (what the suite
// entry refuses) and the resolver (which entry a test process actually runs) are two readers of
// the SAME contract. If they disagree there is a tree on which the suite starts and then
// silently runs `bin/quay.ts` — the exact defect this task closes. Both are driven over the
// same temp trees here, so a change to either predicate reds this file.
//
// Hermetic: every tree is an mkdtemp fixture. The library is SOURCED into `bash -c`; the whole
// suite runner is never spawned (the test-isolation contract's R3).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveCliEntry } from "../../packages/quay/test/helpers/cli-entry.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = path.resolve(HERE, "../scripts/prebuilt-dist-preflight.sh");

// Every fixture is removed once at the end of this file — an mkdtemp without cleanup leaks a
// /tmp dir per run (test-isolation R1).
const _tmpDirs = [];
after(() => {
  for (const dir of _tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});

const SOURCES = [
  "packages/quay/src/index.ts",
  "packages/quay/bin/quay.ts",
  "packages/quay-native/src/index.ts",
  "packages/quay-native/bin/quay-native.ts",
];
const BUNDLES = [
  "packages/quay/dist/quay.js",
  "packages/quay-native/dist/quay-native.js",
  "plugin/vendor/quay/dist/quay.js",
  "plugin/vendor/quay-native/dist/quay-native.js",
];

function writeFile(root, rel, mtimeSec) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, `// ${rel}\n`);
  fs.utimesSync(full, mtimeSec, mtimeSec);
}

/** A quay-shaped tree: both packages' src/ + bin/ .ts, and (optionally) the four bundles. */
function makeTree({ withBundles = true, sourceMtime = 1000, bundleMtime = 2000 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prebuilt-dist-preflight-"));
  _tmpDirs.push(root);
  for (const rel of SOURCES) writeFile(root, rel, sourceMtime);
  if (withBundles) for (const rel of BUNDLES) writeFile(root, rel, bundleMtime);
  return root;
}

/** Run the SOURCED preflight against `root`; returns the exit code + both streams. */
function runPreflight(root, env = {}) {
  const r = spawnSync(
    "bash",
    ["-c", 'repo_root="$1"; source "$2"; require_prebuilt_dist', "_", root, LIB],
    { encoding: "utf8", env: { ...process.env, ...env } },
  );
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

// ── AC1: the two failure modes are DIFFERENT named preconditions (硬规则 3b) ─────────────────────

test("AC1 — no dist at all exits 3 PREBUILT_DIST_MISSING and names every absent bundle", () => {
  const root = makeTree({ withBundles: false });
  const { code, stderr } = runPreflight(root);
  assert.equal(code, 3, `named precondition, never 1 (test-red); stderr: ${stderr}`);
  assert.match(stderr, /PREBUILT_DIST_MISSING/);
  assert.doesNotMatch(stderr, /PREBUILT_DIST_STALE/, "missing and stale must not share a reading");
  for (const rel of BUNDLES) {
    assert.ok(stderr.includes(path.join(root, rel)), `the missing list names ${rel}`);
  }
});

test("AC1 — a stale bundle (source newer than bundle) exits 3 PREBUILT_DIST_STALE", () => {
  // Sources edited AFTER the bundles were built — the shape a `git merge develop` leaves behind.
  const root = makeTree({ sourceMtime: 9000, bundleMtime: 3000 });
  const { code, stderr } = runPreflight(root);
  assert.equal(code, 3, `named precondition; stderr: ${stderr}`);
  assert.match(stderr, /PREBUILT_DIST_STALE/);
  assert.doesNotMatch(stderr, /PREBUILT_DIST_MISSING/, "stale and missing must not share a reading");
  assert.ok(stderr.includes("newer source:"), "the stale list names the newer .ts source");
});

test("AC1 — one stale bundle is enough to red the precondition (per-bundle, not aggregate)", () => {
  const root = makeTree({ sourceMtime: 1000, bundleMtime: 2000 });
  // Only the VENDORED native bundle falls behind — the three others are fresh.
  const stale = path.join(root, "plugin/vendor/quay-native/dist/quay-native.js");
  fs.utimesSync(stale, 500, 500);
  const { code, stderr } = runPreflight(root);
  assert.equal(code, 3, `stderr: ${stderr}`);
  assert.match(stderr, /PREBUILT_DIST_STALE/);
  assert.ok(stderr.includes(stale), "the offending bundle is named");
});

// ── AC1 negative control: a fresh tree PASSES and reports its provenance ─────────────────────────

test("AC1 — a fresh tree exits 0 and echoes the prebuilt source token", () => {
  const root = makeTree({ sourceMtime: 1000, bundleMtime: 2000 });
  const { code, stderr } = runPreflight(root, { QUAY_PREBUILT_DIST_SOURCE: "ci-build-step" });
  assert.equal(code, 0, `stderr: ${stderr}`);
  assert.match(stderr, /prebuilt-dist source=ci-build-step fresh/);
});

test("AC1 — an unset provenance reads 'unknown', never a fabricated build token", () => {
  const root = makeTree({ sourceMtime: 1000, bundleMtime: 2000 });
  const { code, stderr } = runPreflight(root, { QUAY_PREBUILT_DIST_SOURCE: "" });
  assert.equal(code, 0, `stderr: ${stderr}`);
  assert.match(stderr, /source=unknown/);
});

// ── The agreement pin: preflight and cli-entry.mjs accept exactly the same trees ────────────────

test("preflight and cli-entry.mjs agree on missing / stale / fresh (equal mtime is FRESH in both)", () => {
  const cases = [
    { name: "missing", withBundles: false, sourceMtime: 1000, bundleMtime: 2000 },
    { name: "stale", withBundles: true, sourceMtime: 9000, bundleMtime: 3000 },
    { name: "fresh", withBundles: true, sourceMtime: 1000, bundleMtime: 2000 },
    // `find -newer` is STRICTLY newer and cli-entry uses `>=`, so an equal mtime must be fresh
    // in BOTH — the boundary that silently drifts if either side is edited alone.
    { name: "equal-mtime", withBundles: true, sourceMtime: 4000, bundleMtime: 4000 },
  ];
  for (const c of cases) {
    const root = makeTree({ withBundles: c.withBundles, sourceMtime: c.sourceMtime, bundleMtime: c.bundleMtime });
    const preflight = runPreflight(root);
    const resolved = resolveCliEntry(path.join(root, "packages/quay"), { binName: "quay.ts", distName: "quay.js" });
    const preflightFresh = preflight.code === 0;
    const resolverFresh = resolved.status === "bundle";
    assert.equal(
      preflightFresh,
      resolverFresh,
      `${c.name}: preflight accepts=${preflightFresh} but cli-entry resolves status=${resolved.status} — the two readers disagree`,
    );
  }
});
