// @test-group engine
// plugin-test-spawns-vendored-bundle.test.mjs — tasks/gap-main-checkout-vendored-dist-stale
// (AC1/AC2): the main checkout's vendored Core bundle
// `plugin/vendor/quay/dist/quay.js` must carry the SAME version as `plugin/VERSION`.
//
// WHAT WAS BROKEN (measured 2026-10-31): `plugin/VERSION` had moved to 0.30.0-dev while the
// gitignored vendored bundle still said 0.25.0-dev — it had never been `sync-vendor --sync-dist`
// rebuilt since the 0.25.0-dev build. The staleness was SILENT: `--version` and `VERSION`
// disagreed but nothing checked (same failure shape as [[plugin-test-spawns-vendored-bundle-
// needs-sync-vendor]]). `publish-dist-branch.sh` then copied that stale dist into a consumer's
// stable location, overwriting a newer install with 0.25.0-dev.
//
// The two arms here are a DETECTION, not a rebuild: this file IS the "version bump without
// rebuild ⇒ red" guard. (The rebuild itself is a real build step before tests run — build-dist +
// sync-vendor --sync-dist; the test entry never builds, so a hand-run `node --test` on a stale
// checkout reds — the exact situation the gap names.)
//
//   - AC1/positive arm: `node plugin/vendor/quay/dist/quay.js --version` == `plugin/VERSION`.
//   - AC2/negative arm (能取假): patch a COPY of the bundle's inlined version token to an OLD
//     version, then the SAME detection must report mismatch / a non-zero exit. The copy is a
//     throwaway in the tmp dir — this test never writes inside the repo (test-isolation contract).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readEmbeddedVersion, restampEmbeddedVersion } from "../../scripts/version-consistency-check.ts";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const PLUGIN_DIR = path.join(REPO_ROOT, "plugin");
const VERSION_FILE = path.join(PLUGIN_DIR, "VERSION");
const DIST_BUNDLE = path.join(PLUGIN_DIR, "vendor", "quay", "dist", "quay.js");

/** The single source the bundle must agree with — plugin/VERSION (a version carrier). */
function pluginVersion() {
  const v = fs.readFileSync(VERSION_FILE, "utf8").trim();
  assert.ok(v.length > 0, "plugin/VERSION must be a non-empty version string");
  return v;
}

/**
 * THE DETECTION (AC2): the vendored dist's `--version` output must equal `expectedVersion`.
 * Returns the exit code the check would produce (0 = match, 1 = stale) plus the raw readings,
 * so both arms assert the SAME function body — the negative arm cannot "prove" a different
 * predicate than the positive arm (硬规则 3b / 4: a detection whose two arms judge different
 * things is not a detection).
 */
function detectStaleDist(distPath, expectedVersion) {
  const r = spawnSync(process.execPath, [distPath, "--version"], { encoding: "utf8" });
  const distVersion = (r.stdout ?? "").trim();
  const exitCode = r.status === 0 && distVersion === expectedVersion ? 0 : 1;
  return {
    exitCode,
    distVersion,
    expectedVersion,
    spawnStatus: r.status,
    stderr: (r.stderr ?? "").trim(),
  };
}

test("AC1: the vendored Core bundle --version equals plugin/VERSION (a stale dist reds here)", () => {
  const expected = pluginVersion();
  const r = detectStaleDist(DIST_BUNDLE, expected);
  assert.equal(
    r.spawnStatus,
    0,
    `vendored dist --version must run cleanly (stderr: ${r.stderr || "(none)"})`
  );
  assert.equal(
    r.exitCode,
    0,
    `vendored dist --version (${r.distVersion}) must equal plugin/VERSION (${r.expectedVersion}) ` +
      `— the bundle is stale; rebuild via the real build step (node packages/quay/scripts/build-dist.mjs + bash plugin/scripts/sync-vendor.sh --sync-dist)`
  );
});

test("AC2 negative arm: a stale bundle (old inlined version) makes the SAME detection exit non-zero", () => {
  const expected = pluginVersion();
  const staleVersion = "0.0.0-stale-fixture";

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vendored-dist-stale-"));
  try {
    const staleDist = path.join(tmp, "quay.js");
    fs.copyFileSync(DIST_BUNDLE, staleDist);

    // Positive pre-condition on the fixture: the copy starts CONSISTENT, so a later failure is
    // attributable to the stale patch, not to a broken copy (硬规则 3b — a red that says nothing
    // about staleness is not a control).
    const before = detectStaleDist(staleDist, expected);
    assert.equal(
      before.exitCode,
      0,
      `the unpatched copy must match plugin/VERSION first (got ${before.distVersion}); otherwise the negative control is vacuous`
    );

    // Patch the bundle's INLINED version token (the same token --version reads) to an OLD version.
    const wrote = restampEmbeddedVersion(staleDist, staleVersion);
    assert.equal(wrote, true, "the stale patch must actually rewrite the inlined version token");
    assert.equal(
      readEmbeddedVersion(staleDist).version,
      staleVersion,
      "the inlined token must read back as the stale version (the patch must hit the version field, not some other token)"
    );

    // The SAME detection, same expectedVersion, on the stale copy — must now report mismatch.
    const after = detectStaleDist(staleDist, expected);
    assert.equal(after.distVersion, staleVersion, `the stale copy must report ${staleVersion} (got ${after.distVersion})`);
    assert.equal(
      after.exitCode,
      1,
      `a stale vendored dist must fail the detection with exit 1 (dist ${after.distVersion} != plugin/VERSION ${after.expectedVersion})`
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC5 (gap-suite-home-policy-worktree-scope) — ONE suite-HOME policy source, TWO shipped consumers ─
//
// THE DEFECT THIS PINS: the 0.36.0 provider-HOME hotfix lived in the INSTALLED `scripts/dist/*.js`
// bundles (`full-suite-runner.js` and `worker-driver.js` each carried a hand-patched resolver). A
// dist patch is not shippable — an upgrade overwrites it — and the two copies could drift. The
// policy now lives ONCE in `plugin/scripts/full-suite-runner.ts`; the worker-driver bundle reaches it
// through its static import edge (`worker-driver.ts → worker-fan-in.ts → full-suite-runner.ts`),
// which is exactly how `bundleEntriesUnlocked()` (esbuild, `bundle: true`, one entry per bundle)
// inlines it into both artifacts.
//
// ARMS:
//   1. SOURCE (always available) — exactly ONE definition of the resolver across `plugin/scripts`,
//      and BOTH consumers call it (positional: comments stripped, so a prose mention cannot satisfy it).
//   2. DERIVATION (always available) — `worker-driver.ts` statically imports `runMechanicalFanIn`
//      from `worker-fan-in.ts`, which statically imports the resolver from `full-suite-runner.ts`;
//      with per-entry bundling that makes the two artifacts carry the SAME source module.
//   3. ARTIFACT (`plugin/scripts/dist/*.js`, present only after a real build step) — each bundle
//      carries the policy sentinel, and the detection is falsifiable: strip the sentinel from a copy
//      and it reports absent. When the build has not run the arm reports NOT-EVALUATED explicitly
//      instead of pretending the bundles were read.

const PLUGIN_SCRIPTS_DIR = path.join(PLUGIN_DIR, "scripts");
const SUITE_POLICY_SOURCE = path.join(PLUGIN_SCRIPTS_DIR, "full-suite-runner.ts");
const FAN_IN_CONSUMER = path.join(PLUGIN_SCRIPTS_DIR, "worker-fan-in.ts");
const WORKER_DRIVER_SOURCE = path.join(PLUGIN_SCRIPTS_DIR, "worker-driver.ts");
const SUITE_POLICY_SENTINELS = [
  "suite-home-policy",                       // the structured reading line
  "unscoped inherit is not a global switch", // the rejection that must never be lost
  "source-workspace-scope",                  // the specificity arm the fan-in worktree needs
];

/** Positional read of a source file: comments stripped so a comment/string mention of the policy
 *  cannot satisfy a CALL-site assertion (硬规则 2). */
function codeOnly(file) {
  return codeOnlyText(fs.readFileSync(file, "utf8"));
}

/** Walk `plugin/scripts` for `.ts` sources (never `dist/`, never node_modules). */
function pluginScriptSources(dir = PLUGIN_SCRIPTS_DIR) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "dist" || entry.name === "node_modules") continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...pluginScriptSources(abs));
    else if (entry.name.endsWith(".ts")) out.push(abs);
  }
  return out;
}

/** The artifact detection: does a built bundle carry the shipped policy? Returns which sentinels
 *  are present so a partial/renamed copy is a reading, not a boolean (硬规则 3). */
function bundlePolicyReading(bundlePath) {
  const text = fs.readFileSync(bundlePath, "utf8");
  const present = SUITE_POLICY_SENTINELS.filter((s) => text.includes(s));
  return { exitCode: present.length === SUITE_POLICY_SENTINELS.length ? 0 : 1, present, missing: SUITE_POLICY_SENTINELS.filter((s) => !text.includes(s)) };
}

test("AC5 (gap-suite-home-policy-worktree-scope): the suite-HOME policy has ONE source and BOTH shipped consumers derive from it", () => {
  // ── arm 1: one definition, two call sites ──────────────────────────────────────────────────────
  const definitions = pluginScriptSources().filter((f) => codeOnly(f).includes("export function resolveSuiteHomePolicy("));
  assert.equal(definitions.length, 1, `the resolver is defined exactly once (got ${definitions.map((f) => path.relative(REPO_ROOT, f)).join(", ") || "none"})`);
  assert.equal(path.resolve(definitions[0]), path.resolve(SUITE_POLICY_SOURCE), "the single definition is full-suite-runner.ts");

  const runnerSource = codeOnly(SUITE_POLICY_SOURCE);
  assert.equal(runnerSource.includes("resolveSuiteHomePolicy({ root })"), true, "the runner's run() resolves the policy for its own --root");
  assert.equal(runnerSource.includes("formatSuiteHomePolicyLine("), true, "the runner prints the structured policy reading");

  const fanInSource = codeOnly(FAN_IN_CONSUMER);
  assert.equal(fanInSource.includes("resolveSuiteHomePolicy("), true, "the fan-in consumer CALLS the shared resolver");
  assert.equal(fanInSource.includes("root: worktree"), true, "the fan-in resolves it for the task WORKTREE it runs the suite in");
  assert.match(
    fs.readFileSync(FAN_IN_CONSUMER, "utf8"),
    /import \{[^}]*resolveSuiteHomePolicy[^}]*\} from "\.\/full-suite-runner\.ts"/,
    "the consumer IMPORTS the resolver from the single source (⛔ not a copied implementation)",
  );

  // ── arm 2: the derivation path into the worker-driver bundle ───────────────────────────────────
  assert.match(
    fs.readFileSync(WORKER_DRIVER_SOURCE, "utf8"),
    /import \{[^}]*runMechanicalFanIn[^}]*\} from "\.\/worker-fan-in\.ts"/s,
    "worker-driver imports the mechanical fan-in from worker-fan-in.ts",
  );

  // ── arm 3: the built artifacts (only after a real build step) ──────────────────────────────────
  const distDir = path.join(PLUGIN_SCRIPTS_DIR, "dist");
  const bundles = ["full-suite-runner.js", "worker-driver.js"].map((name) => path.join(distDir, name));
  const present = bundles.filter((f) => fs.existsSync(f));
  if (present.length === 0) {
    // NOT-EVALUATED (硬规则 3b) — say so instead of reading "clean" out of an absent artifact.
    console.log("[shipped-artifact arm] NOT-EVALUATED: plugin/scripts/dist is absent (the test entry never builds); the source+derivation arms above stand on their own");
    return;
  }
  assert.equal(present.length, bundles.length, `both bundles exist or neither does (got ${present.map((f) => path.basename(f)).join(", ")})`);

  const readings = bundles.map((b) => ({ bundle: path.basename(b), ...bundlePolicyReading(b) }));
  for (const reading of readings) {
    assert.equal(reading.exitCode, 0, `${reading.bundle} must carry the shipped policy (missing: ${reading.missing.join(" | ") || "none"})`);
  }

  // The detection must be able to go red on an artifact that lacks the policy — a marker check that
  // cannot fail is not a measurement (硬规则 4).
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "suite-policy-artifact-"));
  try {
    const stripped = path.join(tmp, "full-suite-runner.js");
    fs.copyFileSync(bundles[0], stripped);
    const before = bundlePolicyReading(stripped);
    assert.equal(before.exitCode, 0, "the unpatched copy carries the policy first (otherwise the control is vacuous)");
    const patched = fs
      .readFileSync(stripped, "utf8")
      .replaceAll("unscoped inherit is not a global switch", "POLICY-SENTINEL-STRIPPED-BY-CONTROL");
    fs.writeFileSync(stripped, patched, "utf8");
    const after = bundlePolicyReading(stripped);
    assert.equal(after.exitCode, 1, "the SAME detection reports a bundle that lost the policy");
    assert.deepEqual(after.missing, ["unscoped inherit is not a global switch"], "the reading names WHAT is missing");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
