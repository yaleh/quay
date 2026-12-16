// @test-group serial
// @load-sensitive fixture-vs-sweeper
// @load-sensitive-entry 2026-12-14 fixture-vs-sweeper: AC5 deliberately creates an owner-dead /tmp/quay-run-siblingNN sibling, which is exactly what a concurrent full-suite-runner child's pre-suite sweepRunNamespaces() is allowed to reap; whether it survived therefore depended on whether another runner started mid-run (standalone 5/5 green; full-suite red 4x on 2026-12-13 at 21:50/22:24/22:49/23:01, "the sibling run's namespace is untouched")
// full-suite-runner-provider-home-isolation.test.mjs — task gap-suite-child-provider-home-isolation.
//
// THE DEFECT THESE PIN (measured 2026-12-13): full-suite-runner's `suiteEnv` was
// `{ ...process.env, ... }` with NO HOME override, so a target repo's provider CLIs resolved their
// config roots from the OPERATOR's real home (~/.codex, ~/.claude) while the test fixtures lived in
// a temp dir. The live Cloudpit index showed 709 `/var/tmp/quay-suite-tmp-*` projects: each suite
// round wrote provider transcripts into the operator home, and every cleanup was undone next round.
//
// PATH SHAPE: the runner's per-run namespace is `<run temp root>/quay-run-<shortRunId>/` (the
// namespace is created through `os.tmpdir()` AFTER the run temp root is installed, so it nests
// inside `<tmp>/quay-suite-<shortRunId>-XXXX/`). The isolated provider home is
// `<run temp root>/quay-run-<shortRunId>/home/`, i.e. every assertion below matches
// `…/quay-run-<shortRunId>/home`. `QUAY_TEST_SKIP_SUITE_TMP_ROOT` is deliberately NOT set: with the
// suite temp root disabled the namespace would live directly in the SHARED <tmp>, where a
// concurrent nested runner's pre-suite sweep (which deletes owner-dead quay-run-* dirs) could
// reclaim it mid-run. These tests keep the production shape instead.
//
// Each arm spawns the REAL runner with a fake suite (the same hermetic seams the shared harness
// applies), and the fake suite reports the env it actually received.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { RUNNER, fakeSuite, runRunner, waitExit } from "./helpers/full-suite-runner-harness.mjs";
import {
  canonicalSuiteHomePath,
  resolveSuiteHomePolicy,
  resolveSuiteHomeWorkspace,
} from "../scripts/full-suite-runner.ts";

const TMP_DIRS = [];
after(() => {
  for (const dir of TMP_DIRS) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best-effort */
    }
  }
});

function mkTemp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  TMP_DIRS.push(dir);
  return dir;
}

/** A throwaway workspace root the runner can write its state/log into. */
function mkRoot() {
  const root = mkTemp("fsr-provhome-root-");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  return root;
}

/** The runner's short per-run id (same derivation the runner uses: dashes stripped, 8 chars). */
function shortRunId(runId) {
  return runId.replace(/-/g, "").slice(0, 8);
}

/** `<os.tmpdir()>/quay-run-<shortId>` — the namespace the RUNNER creates (inside its temp root when
 *  QUAY_TEST_SKIP_SUITE_TMP_ROOT is unset, i.e. under `<tmp>/quay-suite-<shortId>-XXXX/`). */
function expectedNamespaceFor(runId) {
  return path.join(os.tmpdir(), `quay-run-${shortRunId(runId)}`);
}

/** The run temp root that owns the namespace: <root>/quay-run-<id>/home ⇒ <root>. */
function runTempRootOf(isolatedHome) {
  return path.dirname(path.dirname(isolatedHome));
}

function readOut(outDir, name) {
  return fs.readFileSync(path.join(outDir, name), "utf8");
}

function listFilesRecursive(dir) {
  const out = [];
  const walk = (abs, rel) => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(abs, entry.name), childRel);
      else out.push(childRel);
    }
  };
  walk(dir, "");
  return out.sort();
}

/** A fake suite that REPORTS the provider config roots it actually received (files + printed lines)
 *  and then emits a green node:test summary. Values are written verbatim; `<unset>` means the child
 *  did not receive the variable at all. */
function providerEnvSuite({ outDir, body = "", fail = false, snapshot = null }) {
  const unset = "__UNSET__";
  // The runner RECLAIMS the whole run temp root (including the isolated home) at teardown — so any
  // post-run assertion about what was IN the home must be read from a snapshot taken WHILE the suite
  // runs. The snapshot is written outside the run root, into the test's own outDir.
  const snapshotBody = snapshot
    ? [
        `mkdir -p '${snapshot}'`,
        `(cd "$HOME" && find . -type f | sort) > '${snapshot}/tree.txt'`,
        'for rel in ".codex/auth.json" ".claude/.credentials.json" ".claude/settings.json" ".claude.json" ".codex/sessions/rollout-1.jsonl" ".claude/projects/p1/session-1.jsonl"; do',
        '  if [ -f "$HOME/$rel" ]; then',
        `    mkdir -p '${snapshot}/files/'$(dirname "$rel")`,
        `    cp "$HOME/$rel" '${snapshot}/files/'$rel`,
        `    stat -c '%a' "$HOME/$rel" > '${snapshot}/files/'$rel.mode`,
        "  fi",
        "done",
      ].join("\n")
    : "";
  return [
    "set -u",
    body,
    snapshotBody,
    `printf '%s' "\${HOME-${unset}}" > '${outDir}/home'`,
    `printf '%s' "\${CODEX_HOME-${unset}}" > '${outDir}/codex_home'`,
    `printf '%s' "\${CLAUDE_CONFIG_DIR-${unset}}" > '${outDir}/claude_config_dir'`,
    `printf '%s' "\${XDG_CONFIG_HOME-${unset}}" > '${outDir}/xdg_config_home'`,
    `printf '%s' "\${XDG_DATA_HOME-${unset}}" > '${outDir}/xdg_data_home'`,
    `printf '%s' "\${XDG_CACHE_HOME-${unset}}" > '${outDir}/xdg_cache_home'`,
    `printf '%s' "\${XDG_STATE_HOME-${unset}}" > '${outDir}/xdg_state_home'`,
    'echo "HOME=${HOME-__UNSET__}"',
    'echo "CODEX_HOME=${CODEX_HOME-__UNSET__}"',
    'echo "CLAUDE_CONFIG_DIR=${CLAUDE_CONFIG_DIR-__UNSET__}"',
    'echo "XDG_CONFIG_HOME=${XDG_CONFIG_HOME-__UNSET__}"',
    'echo "# tests 1"',
    `echo "# pass ${fail ? 0 : 1}"`,
    `echo "# fail ${fail ? 1 : 0}"`,
    'echo "# cancelled 0"',
    `exit ${fail ? 1 : 0}`,
  ].join("\n");
}

/** Spawn a hermetic isolated-mode round. Returns the child (capture: true ⇒ child.captured()). */
function runIsolated({ root, suite, outDir, operatorHome, runId, extraEnv = {} }) {
  return runRunner({
    root,
    command: `bash ${suite}`,
    laneCount: 1,
    runId,
    capture: true,
    env: {
      HOME: operatorHome,
      QUAY_SUITE_HOME_MODE: "isolated",
      TEST_OUT: outDir,
      ...extraEnv,
    },
  });
}

// ── AC1 — env isolation arm ───────────────────────────────────────────────────────────────────────

test("AC1 — the suite receives HOME/CODEX_HOME/CLAUDE_CONFIG_DIR/XDG_CONFIG_HOME under quay-run-<id>/home", async () => {
  const root = mkRoot();
  const outDir = mkTemp("fsr-provhome-out1-");
  const operatorHome = mkTemp("fsr-provhome-operator1-");
  const suite = fakeSuite(providerEnvSuite({ outDir }));
  const runId = "provhm01";

  const child = runIsolated({ root, suite: suite.f, outDir, operatorHome, runId });
  const { code } = await waitExit(child);
  const captured = child.captured();
  assert.equal(code, 0, `runner exits 0 on a green fake suite (stderr: ${captured.stderr})`);

  const home = readOut(outDir, "home");
  const codexHome = readOut(outDir, "codex_home");
  const claudeConfigDir = readOut(outDir, "claude_config_dir");
  const xdgConfigHome = readOut(outDir, "xdg_config_home");

  // The namespace the runner actually created ends in `quay-run-<shortId>`; home is `home/` in it.
  assert.equal(path.basename(home), "home", `HOME is the isolated home dir (got ${home})`);
  assert.equal(path.basename(path.dirname(home)), `quay-run-${shortRunId(runId)}`, `HOME is inside this run's namespace (got ${home})`);
  assert.ok(path.isAbsolute(home) && home.startsWith(os.tmpdir()), `HOME is under <tmp> (got ${home})`);
  // The run temp root that owns the namespace carries this run's short id (production nesting).
  assert.match(
    path.basename(runTempRootOf(home)),
    new RegExp(`^quay-suite-${shortRunId(runId)}-`),
    `the home is inside THIS run's temp root (got ${runTempRootOf(home)})`,
  );

  // All four provider roots are INSIDE the isolated home.
  assert.equal(codexHome, path.join(home, ".codex"));
  assert.equal(claudeConfigDir, path.join(home, ".claude"));
  assert.equal(xdgConfigHome, path.join(home, ".config"));
  assert.equal(readOut(outDir, "xdg_data_home"), path.join(home, ".local", "share"));
  assert.equal(readOut(outDir, "xdg_cache_home"), path.join(home, ".cache"));
  assert.equal(readOut(outDir, "xdg_state_home"), path.join(home, ".local", "state"));

  // The negative half: the child must NOT see the operator's real home.
  assert.notEqual(home, operatorHome, "HOME differs from the operator home that launched the runner");

  // The suite PRINTED the values too (the AC's print arm) — the runner tees suite output to its log.
  const log = fs.readFileSync(path.join(root, ".quay", "full-suite.log"), "utf8");
  assert.ok(log.includes(`HOME=${home}`), `the suite printed the isolated HOME (log: ${log.slice(-400)})`);
  assert.ok(log.includes(`CODEX_HOME=${codexHome}`), "the suite printed the isolated CODEX_HOME");
  assert.ok(log.includes(`CLAUDE_CONFIG_DIR=${claudeConfigDir}`), "the suite printed the isolated CLAUDE_CONFIG_DIR");
  assert.ok(log.includes(`XDG_CONFIG_HOME=${xdgConfigHome}`), "the suite printed the isolated XDG_CONFIG_HOME");

  // Close the child's stdout/stderr capture (the harness leaves the pipes to GC).
  child.stdout.resume();
  child.stderr.resume();
});

// ── AC2 — escape-hatch arm ────────────────────────────────────────────────────────────────────────

test("AC2 — QUAY_SUITE_HOME_MODE=inherit yields the inherited values and is documented", async () => {
  const root = mkRoot();
  const outDir = mkTemp("fsr-provhome-out2-");
  const operatorHome = mkTemp("fsr-provhome-operator2-");
  const suite = fakeSuite(providerEnvSuite({ outDir }));
  const runId = "provhm02";

  const inherited = {
    HOME: operatorHome,
    CODEX_HOME: path.join(operatorHome, "inherited-codex"),
    CLAUDE_CONFIG_DIR: path.join(operatorHome, "inherited-claude"),
    XDG_CONFIG_HOME: path.join(operatorHome, "inherited-xdg"),
  };
  const child = runRunner({
    root,
    command: `bash ${suite.f}`,
    laneCount: 1,
    runId,
    capture: true,
    env: { ...inherited, QUAY_SUITE_HOME_MODE: "inherit", TEST_OUT: outDir },
  });
  const { code } = await waitExit(child);
  const captured = child.captured();
  assert.equal(code, 0, `runner exits 0 on a green fake suite (stderr: ${captured.stderr})`);

  // The escape hatch means "inherit exactly what the runner's process was given" — the same values,
  // not values merely containing them (hard rule 4: an equality, not a substring).
  assert.equal(readOut(outDir, "home"), inherited.HOME);
  assert.equal(readOut(outDir, "codex_home"), inherited.CODEX_HOME);
  assert.equal(readOut(outDir, "claude_config_dir"), inherited.CLAUDE_CONFIG_DIR);
  assert.equal(readOut(outDir, "xdg_config_home"), inherited.XDG_CONFIG_HOME);

  // No isolated home is created in inherit mode.
  assert.equal(fs.existsSync(path.join(expectedNamespaceFor(runId), "home")), false, "inherit creates no isolated home");
  // The bypass is visible in the round's own output (not silent).
  assert.match(captured.stderr, /QUAY_SUITE_HOME_MODE=inherit/);

  // Documented in BOTH places the AC names: the runner's header comment and `--help`.
  const header = fs.readFileSync(RUNNER, "utf8").split("\n").slice(0, 220).join("\n");
  assert.match(header, /QUAY_SUITE_HOME_MODE/, "the header comment documents the variable");
  assert.match(header, /isolated/, "the header comment names the default mode");
  assert.match(header, /inherit/, "the header comment names the escape hatch");
  const help = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", RUNNER, "--help"], {
    encoding: "utf8",
  });
  assert.equal(help.status, 0, "runner --help exits 0");
  assert.match(help.stdout, /QUAY_SUITE_HOME_MODE=isolated/, "--help documents the default mode");
  assert.match(help.stdout, /QUAY_SUITE_HOME_MODE=inherit/, "--help documents the escape hatch");

  child.stdout.resume();
  child.stderr.resume();
});

// ── AC3 — credential seeding arm ──────────────────────────────────────────────────────────────────

test("AC3 — credentials are seeded read-only at mode 0600; transcript dirs are not copied; no secret is logged", async () => {
  const root = mkRoot();
  const outDir = mkTemp("fsr-provhome-out3-");
  const operatorHome = mkTemp("fsr-provhome-operator3-");
  const secret = "SECRET-fake-provider-credential-42";

  const seedSources = {
    ".codex/auth.json": `{"token":"${secret}"}\n`,
    ".claude/.credentials.json": `{"oauth":"${secret}"}\n`,
    ".claude/settings.json": `{"apiKey":"${secret}"}\n`,
    ".claude.json": `{"account":"${secret}"}\n`,
  };
  const decoys = {
    ".claude/sessions/session-1.jsonl": '{"type":"transcript"}\n',
    ".claude/projects/proj-1/project.jsonl": '{"type":"project"}\n',
    ".claude/history.jsonl": '{"type":"history"}\n',
    ".claude/cache/blob.bin": "cache\n",
  };
  for (const [rel, content] of Object.entries({ ...seedSources, ...decoys })) {
    const abs = path.join(operatorHome, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  const sourceBefore = Object.fromEntries(
    Object.keys(seedSources).map((rel) => [rel, fs.readFileSync(path.join(operatorHome, rel), "utf8")]),
  );

  const snapshot = path.join(outDir, "snapshot");
  const suite = fakeSuite(providerEnvSuite({ outDir, snapshot }));
  const runId = "provhm03";
  const child = runIsolated({ root, suite: suite.f, outDir, operatorHome, runId });
  const { code } = await waitExit(child);
  const captured = child.captured();
  assert.equal(code, 0, `runner exits 0 on a green fake suite (stderr: ${captured.stderr})`);

  const home = readOut(outDir, "home");
  assert.notEqual(home, operatorHome, "the suite ran against the isolated home, not the fixture operator home");

  // The home is snapshotted DURING the suite (the runner reclaims it at teardown — AC5).
  for (const [rel, content] of Object.entries(seedSources)) {
    const snap = path.join(snapshot, "files", rel);
    assert.equal(fs.existsSync(snap), true, `${rel} is seeded into the isolated home (snapshot)`);
    assert.equal(fs.readFileSync(snap, "utf8"), content, `${rel} is copied byte-for-byte`);
    assert.equal(fs.readFileSync(`${snap}.mode`, "utf8").trim(), "600", `${rel} is mode 0600`);
    const srcAfter = fs.readFileSync(path.join(operatorHome, rel), "utf8");
    assert.equal(srcAfter, sourceBefore[rel], `${rel} source bytes are unchanged (read-only seeding)`);
  }

  // ⛔ The transcript/history/cache trees are NEVER copied: the home's complete file tree (taken from
  // inside the suite) must not contain the decoys.
  const tree = fs.readFileSync(path.join(snapshot, "tree.txt"), "utf8");
  const treeLines = tree.split("\n").filter(Boolean);
  assert.ok(treeLines.length >= Object.keys(seedSources).length, `the snapshot lists the seeded files (got ${JSON.stringify(treeLines)})`);
  for (const rel of Object.keys(decoys)) {
    assert.equal(treeLines.some((line) => line.replace(/^\.\//, "") === rel), false, `${rel} is NOT copied into the isolated home (tree: ${tree})`);
  }

  // ⛔ No secret reaches the runner's stdout/stderr, nor the suite log.
  const log = fs.readFileSync(path.join(root, ".quay", "full-suite.log"), "utf8");
  for (const [label, text] of [
    ["runner stdout", captured.stdout],
    ["runner stderr", captured.stderr],
    ["suite log", log],
  ]) {
    assert.equal(text.includes(secret), false, `${label} carries no credential content`);
  }
  // The seeding itself IS reported — by relative path only, so "seeded 4" is a reading, not a claim.
  assert.match(captured.stderr, /seeded 4 credential\/config file\(s\)/, "the run reports how many files were seeded");

  child.stdout.resume();
  child.stderr.resume();
});

// ── AC4 — real-write arm (fake provider binaries) ────────────────────────────────────────────────

test("AC4 — fake codex/claude binaries write only inside the isolated home; the operator home gains nothing", async () => {
  const root = mkRoot();
  const outDir = mkTemp("fsr-provhome-out4-");
  const operatorHome = mkTemp("fsr-provhome-operator4-");
  const binDir = mkTemp("fsr-provhome-bin4-");
  // A minimal seeded credential so this arm exercises the "seeded, then used" path.
  fs.mkdirSync(path.join(operatorHome, ".codex"), { recursive: true });
  fs.writeFileSync(path.join(operatorHome, ".codex", "auth.json"), '{"token":"fixture"}\n', "utf8");

  fs.writeFileSync(
    path.join(binDir, "codex"),
    [
      "#!/usr/bin/env bash",
      "set -u",
      // A provider CONFIG READ, not just a directory check: the seeded credential must be readable
      // at the isolated CODEX_HOME (DoD #3 — "seeded" is proven by consumption, not by existence).
      'if [ -f "$CODEX_HOME/auth.json" ] && grep -q \'"token"\' "$CODEX_HOME/auth.json"; then',
      '  echo "codex: provider config read OK from $CODEX_HOME/auth.json"',
      "else",
      '  echo "codex: auth.json NOT readable at $CODEX_HOME" >&2',
      "  exit 1",
      "fi",
      'mkdir -p "$CODEX_HOME/sessions"',
      `printf 'rollout\\n' > "$CODEX_HOME/sessions/rollout-1.jsonl"`,
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(binDir, "claude"),
    '#!/usr/bin/env bash\nset -u\nmkdir -p "$CLAUDE_CONFIG_DIR/projects/p1"\nprintf \'transcript\\n\' > "$CLAUDE_CONFIG_DIR/projects/p1/session-1.jsonl"\n',
    { mode: 0o755 },
  );

  const body = [
    `export PATH="${binDir}:$PATH"`,
    "codex",
    "claude",
  ].join("\n");
  const snapshot = path.join(outDir, "snapshot");
  const suite = fakeSuite(providerEnvSuite({ outDir, body, snapshot }));
  const runId = "provhm04";

  const before = listFilesRecursive(operatorHome);
  const child = runIsolated({ root, suite: suite.f, outDir, operatorHome, runId });
  const { code } = await waitExit(child);
  const captured = child.captured();
  assert.equal(code, 0, `runner exits 0 on a green fake suite (stderr: ${captured.stderr})`);
  const after = listFilesRecursive(operatorHome);

  const home = readOut(outDir, "home");
  const tree = fs.readFileSync(path.join(snapshot, "tree.txt"), "utf8").split("\n").filter(Boolean).map((l) => l.replace(/^\.\//, ""));
  assert.ok(tree.includes(".codex/sessions/rollout-1.jsonl"), `codex's rollout landed in the isolated CODEX_HOME (tree: ${tree})`);
  assert.ok(tree.includes(".claude/projects/p1/session-1.jsonl"), `claude's transcript landed in the isolated CLAUDE_CONFIG_DIR (tree: ${tree})`);
  assert.equal(fs.readFileSync(path.join(snapshot, "files", ".codex/sessions/rollout-1.jsonl"), "utf8"), "rollout\n");
  assert.equal(fs.readFileSync(path.join(snapshot, "files", ".claude/projects/p1/session-1.jsonl"), "utf8"), "transcript\n");
  assert.ok(home.startsWith(os.tmpdir()), "the isolated home the providers wrote into is under <tmp>");
  // The fake provider CONSUMED the seeded credential (a success reading, not a directory listing).
  const log = fs.readFileSync(path.join(root, ".quay", "full-suite.log"), "utf8");
  assert.match(log, /codex: provider config read OK from .*\/home\/\.codex\/auth\.json/, "the provider read the SEEDED credential inside the isolated home");

  assert.deepEqual(after, before, `the fixture operator home gained no file (before=${JSON.stringify(before)}, after=${JSON.stringify(after)})`);
  assert.equal(fs.existsSync(path.join(operatorHome, ".codex", "sessions")), false, "no sessions/ appeared in the operator home");
  assert.equal(fs.existsSync(path.join(operatorHome, ".claude", "projects")), false, "no projects/ appeared in the operator home");

  child.stdout.resume();
  child.stderr.resume();
});

// ── AC5 — reclaim arm (green and failing suites) ─────────────────────────────────────────────────

test("AC5 — the isolated home is reclaimed with the run namespace on both exit paths, and sibling runs are spared", async () => {
  for (const variant of [
    { runId: "provhm05", label: "green exit", fail: false, expectedCode: 0 },
    { runId: "provhm06", label: "failing exit", fail: true, expectedCode: 1 },
  ]) {
    const root = mkRoot();
    const outDir = mkTemp(`fsr-provhome-out5-${variant.runId}-`);
    const operatorHome = mkTemp(`fsr-provhome-operator5-${variant.runId}-`);
    // A SIBLING run namespace, LIVE-OWNED: a bound unix socket is the sweeper's "in-use" signal
    // (`dirHasLiveOwner`, plugin/scripts/run-namespace-sweep.mjs), exactly like a real concurrent
    // run's tmux server. The post-suite cleanup must remove only THIS run's subtree, never another
    // run's. ⛔ A plain-mkdir `quay-run-*` dir (no socket) is indistinguishable from orphan residue:
    // ANY concurrent nested runner's pre-suite sweep deletes it — the `fixture-vs-sweeper` family
    // race (measured 2026-12-14: this assertion red in the full suite, green in an isolated run;
    // sweepRunNamespaces() deletes an owner-less `quay-run-*` dir and spares a socket-owned one).
    // The sibling must therefore exist BEFORE this run starts, so this run's own sweep spares it too.
    const sibling = path.join(os.tmpdir(), `quay-run-sibling${variant.runId.slice(-2)}`);
    TMP_DIRS.push(sibling);
    fs.mkdirSync(path.join(sibling, "keep"), { recursive: true });
    fs.writeFileSync(path.join(sibling, "keep", "marker"), "keep");
    const siblingServer = net.createServer((socket) => socket.end());
    await new Promise((resolve, reject) => {
      siblingServer.once("error", reject);
      siblingServer.listen(path.join(sibling, "sock"), resolve);
    });
    try {
      // BOTH arms report the env first (so the home path is readable), then exit green/red.
      const suite = fakeSuite(providerEnvSuite({ outDir, fail: variant.fail }));
      const child = runIsolated({ root, suite: suite.f, outDir, operatorHome, runId: variant.runId });
      const { code } = await waitExit(child);
      const captured = child.captured();
      assert.equal(code, variant.expectedCode, `[${variant.label}] runner exit code (stderr: ${captured.stderr})`);

      const home = readOut(outDir, "home");
      const namespace = path.dirname(home);
      const tempRoot = runTempRootOf(home);
      assert.equal(path.basename(path.dirname(home)), `quay-run-${shortRunId(variant.runId)}`);
      assert.equal(fs.existsSync(home), false, `[${variant.label}] the isolated home is gone`);
      assert.equal(fs.existsSync(namespace), false, `[${variant.label}] the run namespace is gone`);
      assert.equal(fs.existsSync(tempRoot), false, `[${variant.label}] the whole run temp root is gone (no residue)`);

      assert.equal(fs.existsSync(path.join(sibling, "keep", "marker")), true, `[${variant.label}] the sibling run's namespace is untouched`);

      child.stdout.resume();
      child.stderr.resume();
    } finally {
      await new Promise((resolve) => siblingServer.close(resolve));
      fs.rmSync(sibling, { recursive: true, force: true });
    }
  }
});

// ── gap-suite-home-policy-worktree-scope: explicit WORKSPACE scopes ──────────────────────────────
//
// THE DEFECT THIS HALF PINS: the mode used to be one global switch, so "this suite needs the real
// home" had to be flipped for the whole host. The carrier that grew instead is
// `$XDG_CONFIG_HOME/quay/suite-home-mode` (`<mode> [<workspace-root>]`), and the 0.36.0 INSTALLED-dist
// hotfix that read it compared only `path.resolve(supplied root)` — so a rule naming the PRIMARY
// checkout missed every linked task worktree, and an UNSCOPED `inherit` line silently disabled
// isolation everywhere. These arms pin the shipped policy: specificity (worktree > source workspace
// > default), best-effort realpath, and every fail-closed fallback.

/** A policy carrier (`<mode> [<scope>]` lines). */
function policyCarrier(lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-policy-carrier-"));
  TMP_DIRS.push(dir);
  const file = path.join(dir, "suite-home-mode");
  fs.writeFileSync(file, lines.length ? `${lines.join("\n")}\n` : "", "utf8");
  return file;
}

/** Resolve the policy against a temp carrier. `env` defaults to EMPTY (⛔ the operator's real env,
 *  whose QUAY_SUITE_HOME_MODE / XDG_CONFIG_HOME would otherwise decide these arms). */
function policy(root, { lines = [], env = {}, configFile, readGit } = {}) {
  return resolveSuiteHomePolicy({
    root,
    env,
    configFile: configFile !== undefined ? configFile : policyCarrier(lines),
    readGit,
  });
}

function git(cwd, args, { allowFailure = false } = {}) {
  const r = spawnSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", ...args], {
    cwd,
    encoding: "utf8",
  });
  if (!allowFailure) assert.equal(r.status, 0, `git ${args.join(" ")} failed in ${cwd}: ${r.stderr}`);
  return { status: r.status, stdout: (r.stdout ?? "").trim(), stderr: (r.stderr ?? "").trim() };
}

/** A primary checkout plus a LINKED worktree cut from it (the fan-in shape). Every fixture step is
 *  asserted: a clone whose identity is missing silently no-ops, which would make the worktree
 *  assertions below vacuous. */
function mkWorkspaceFamily(prefix) {
  const base = mkTemp(prefix);
  const primary = path.join(base, "primary");
  fs.mkdirSync(primary);
  git(primary, ["init", "-q", "-b", "main"]);
  fs.writeFileSync(path.join(primary, "README.md"), "primary\n");
  git(primary, ["add", "README.md"]);
  git(primary, ["commit", "-qm", "init"]);
  assert.match(git(primary, ["rev-parse", "HEAD"]).stdout, /^[0-9a-f]{40}$/, "the fixture commit exists");
  const linked = path.join(base, "linked");
  const added = git(primary, ["worktree", "add", "-q", "--detach", linked]);
  assert.equal(added.status, 0, `the linked worktree was created: ${added.stderr}`);
  assert.equal(fs.existsSync(path.join(linked, ".git")), true, "the linked worktree carries a .git entry");
  return { base, primary, linked };
}

// ── AC1 — no matching rule ⇒ isolated; an unscoped inherit is REJECTED, never global ─────────────

test("AC1 (policy) — no matching rule resolves to isolated; an unscoped inherit line is rejected, not applied globally", () => {
  const root = mkTemp("fsr-policy-ac1-root-");
  const other = mkTemp("fsr-policy-ac1-other-");

  // (a) no carrier at all ⇒ the global default
  const absent = resolveSuiteHomePolicy({ root, env: {}, configFile: path.join(root, "no-such-carrier") });
  assert.equal(absent.mode, "isolated");
  assert.equal(absent.reason, "default");
  assert.equal(absent.config.state, "absent");
  assert.deepEqual(absent.rejected, []);

  // (b) a bare `inherit` line is the typo the policy exists to stop: recorded, NOT applied
  const unscoped = policy(root, { lines: ["inherit"] });
  assert.equal(unscoped.mode, "isolated", "an unscoped inherit must not become a global switch");
  assert.equal(unscoped.reason, "default");
  assert.equal(unscoped.config.state, "read");
  assert.equal(unscoped.rejected.length, 1);
  assert.match(unscoped.rejected[0].reason, /unscoped inherit/);

  // (c) an unscoped `isolated` line says the same thing as the default
  const explicitDefault = policy(root, { lines: ["isolated"] });
  assert.equal(explicitDefault.mode, "isolated");
  assert.equal(explicitDefault.reason, "default");
  assert.deepEqual(explicitDefault.rejected, []);

  // (d) a scoped rule for a DIFFERENT workspace leaves this root isolated
  const elsewhere = policy(root, { lines: [`inherit ${other}`] });
  assert.equal(elsewhere.mode, "isolated");
  assert.equal(elsewhere.scope, null, "no rule named this root, so the reading names no scope");

  // (e) an unknown mode is recorded, never treated as a mode
  const typo = policy(root, { lines: [`inhert ${root}`] });
  assert.equal(typo.mode, "isolated");
  assert.match(typo.rejected[0].reason, /unknown mode/);

  // (f) an explicit env override SCOPED to another workspace cannot broaden inherit to this one
  const envScoped = policy(root, {
    env: { QUAY_SUITE_HOME_MODE: "inherit", QUAY_SUITE_HOME_SCOPE: other },
    configFile: path.join(root, "no-such-carrier"),
  });
  assert.equal(envScoped.mode, "isolated", "the override must not apply outside the workspace it names");
  assert.match(JSON.stringify(envScoped.rejected), /does not name this root/);

  // (g) the documented global escape hatch (no scope) is unchanged — the prior task's AC2 pins it
  const envGlobal = policy(root, { env: { QUAY_SUITE_HOME_MODE: "inherit" } });
  assert.equal(envGlobal.mode, "inherit");
  assert.equal(envGlobal.reason, "explicit-env");
  assert.equal(envGlobal.scope, null);

  // (h) an unreadable carrier is a DISTINCT state (⛔ not "no rule matched")
  const carrierDir = path.join(mkTemp("fsr-policy-ac1-dir-"), "carrier-as-dir");
  fs.mkdirSync(carrierDir);
  const unreadable = resolveSuiteHomePolicy({ root, env: {}, configFile: carrierDir });
  assert.equal(unreadable.mode, "isolated", "an unreadable carrier falls back to the safe default");
  assert.equal(unreadable.config.state, "unreadable");
  assert.equal(unreadable.rejected.length, 1);
  assert.match(unreadable.rejected[0].reason, /unreadable/);
});

test("AC1 (runner arm) — the real runner reads the carrier and keeps isolation when the only inherit line is unscoped", async () => {
  const root = mkRoot();
  const outDir = mkTemp("fsr-policy-out1-");
  const operatorHome = mkTemp("fsr-policy-operator1-");
  const configHome = mkTemp("fsr-policy-xdg1-");
  fs.mkdirSync(path.join(configHome, "quay"), { recursive: true });
  fs.writeFileSync(path.join(configHome, "quay", "suite-home-mode"), "inherit\n", "utf8");

  const suite = fakeSuite(providerEnvSuite({ outDir }));
  const runId = "policy01";
  const child = runRunner({
    root,
    command: `bash ${suite.f}`,
    laneCount: 1,
    runId,
    capture: true,
    env: { HOME: operatorHome, XDG_CONFIG_HOME: configHome, TEST_OUT: outDir },
  });
  const { code } = await waitExit(child);
  const captured = child.captured();
  assert.equal(code, 0, `runner exits 0 on a green fake suite (stderr: ${captured.stderr})`);

  const home = readOut(outDir, "home");
  assert.equal(path.basename(home), "home", `the suite still got an isolated HOME (got ${home})`);
  assert.notEqual(home, operatorHome, "an unscoped inherit line did NOT reach the real home");

  const line = captured.stderr.split("\n").find((l) => l.includes("suite-home-policy "));
  assert.ok(line, `the runner printed the structured policy reading (stderr: ${captured.stderr})`);
  const reading = JSON.parse(line.slice(line.indexOf("{")));
  assert.equal(reading.mode, "isolated");
  assert.equal(reading.reason, "default");
  assert.equal(reading.scope, null);
  assert.equal(reading.config.state, "read");
  assert.match(JSON.stringify(reading.rejected), /unscoped inherit/);

  child.stdout.resume();
  child.stderr.resume();
});

// ── AC2 — exact worktree > source workspace > default, on a real git fixture ─────────────────────

test("AC2 — exact worktree rule beats the source-root rule; the source-root rule reaches a linked worktree only when git validation succeeds", () => {
  const { primary, linked } = mkWorkspaceFamily("fsr-policy-ac2-");

  const id = resolveSuiteHomeWorkspace(linked);
  assert.equal(id.probe, "validated-linked-worktree");
  assert.equal(id.linked, true);
  assert.equal(id.sourceWorkspace, canonicalSuiteHomePath(primary), "the source workspace is the primary checkout");

  // (a) a SOURCE-ROOT rule alone applies to the linked worktree
  const fromSource = policy(linked, { lines: [`inherit ${primary}`] });
  assert.equal(fromSource.mode, "inherit");
  assert.equal(fromSource.reason, "source-workspace-scope");
  assert.equal(fromSource.scope, primary);

  // (b) the exact WORKTREE rule is the more specific one
  assert.equal(policy(linked, { lines: [`inherit ${linked}`] }).reason, "worktree-scope");

  // (c) specificity beats line order (both orders of a conflicting pair resolve the same way)
  for (const lines of [
    [`inherit ${primary}`, `inherit ${linked}`],
    [`inherit ${linked}`, `inherit ${primary}`],
  ]) {
    assert.equal(policy(linked, { lines }).reason, "worktree-scope", `worktree scope wins for ${JSON.stringify(lines)}`);
  }

  // (d) an explicit worktree ISOLATED rule overrides a source-root INHERIT — in either line order
  for (const lines of [
    [`inherit ${primary}`, `isolated ${linked}`],
    [`isolated ${linked}`, `inherit ${primary}`],
  ]) {
    const p = policy(linked, { lines });
    assert.equal(p.mode, "isolated", `the worktree's own isolated rule wins (${JSON.stringify(lines)})`);
    assert.equal(p.reason, "worktree-scope");
    assert.equal(p.scope, linked);
  }

  // (e) the primary checkout is not a linked worktree: its rule is a WORKSPACE rule, and a rule
  //     naming the linked worktree never applies to it
  assert.equal(resolveSuiteHomeWorkspace(primary).probe, "not-a-linked-worktree");
  assert.equal(policy(primary, { lines: [`inherit ${primary}`] }).reason, "workspace-scope");
  assert.equal(policy(primary, { lines: [`inherit ${linked}`] }).mode, "isolated");

  // (f) when the git chain does NOT validate, a source-root rule must not be inferred. Inject a
  //     common dir that does not exist (a corrupted installation cannot be staged on disk without
  //     breaking `git` itself).
  const brokenReader = (root, args) => {
    const key = args.join(" ");
    if (key === "rev-parse --is-inside-work-tree") return { ok: true, stdout: "true" };
    if (key === "rev-parse --show-toplevel") return { ok: true, stdout: root };
    if (key === "rev-parse --is-bare-repository") return { ok: true, stdout: "false" };
    if (key === "rev-parse --git-common-dir") return { ok: true, stdout: path.join(root, "no-such-common-dir") };
    return { ok: false, stdout: "" };
  };
  const brokenId = resolveSuiteHomeWorkspace(linked, brokenReader);
  assert.equal(brokenId.probe, "common-dir-missing");
  assert.equal(brokenId.sourceWorkspace, null);

  const broken = policy(linked, { lines: [`inherit ${primary}`], readGit: brokenReader });
  assert.equal(broken.mode, "isolated", "an unvalidated source workspace must never be inferred");
  assert.equal(broken.sourceWorkspace, null);
  // ...while the exact WORKTREE rule still applies: matching itself never needs the git chain
  assert.equal(policy(linked, { lines: [`inherit ${linked}`], readGit: brokenReader }).mode, "inherit");
});

test("AC2 (runner arm) — an explicit source-workspace inherit rule reaches the REAL runner through the linked worktree", async () => {
  const { primary, linked } = mkWorkspaceFamily("fsr-policy-ac2run-");
  const outDir = mkTemp("fsr-policy-out2-");
  const operatorHome = mkTemp("fsr-policy-operator2-");
  const configHome = mkTemp("fsr-policy-xdg2-");
  fs.mkdirSync(path.join(configHome, "quay"), { recursive: true });
  // The rule names the PRIMARY checkout; the runner's root is the LINKED worktree.
  fs.writeFileSync(path.join(configHome, "quay", "suite-home-mode"), `inherit ${primary}\n`, "utf8");
  fs.mkdirSync(path.join(linked, ".quay"), { recursive: true });

  const suite = fakeSuite(providerEnvSuite({ outDir }));
  const runId = "policy02";
  const child = runRunner({
    root: linked,
    command: `bash ${suite.f}`,
    laneCount: 1,
    runId,
    capture: true,
    env: { HOME: operatorHome, XDG_CONFIG_HOME: configHome, TEST_OUT: outDir },
  });
  const { code } = await waitExit(child);
  const captured = child.captured();
  assert.equal(code, 0, `runner exits 0 on a green fake suite (stderr: ${captured.stderr})`);

  assert.equal(readOut(outDir, "home"), operatorHome, "the scoped rule reached the suite: it inherited the operator HOME");

  const line = captured.stderr.split("\n").find((l) => l.includes("suite-home-policy "));
  assert.ok(line, `the runner printed the structured policy reading (stderr: ${captured.stderr})`);
  const reading = JSON.parse(line.slice(line.indexOf("{")));
  assert.equal(reading.mode, "inherit");
  assert.equal(reading.reason, "source-workspace-scope");
  assert.equal(reading.scope, primary);
  assert.equal(reading.sourceWorkspace, canonicalSuiteHomePath(primary));

  child.stdout.resume();
  child.stderr.resume();
});

// ── AC3 — symlink/canonical spellings; realpath failure falls back to normalized equality ────────

test("AC3 — symlink and canonical spellings of one workspace match after realpath; a failed realpath falls back to normalized equality", () => {
  const { base, linked } = mkWorkspaceFamily("fsr-policy-ac3-");

  // (a) a symlink alias of the linked worktree is the SAME workspace after realpath
  const alias = path.join(base, "alias");
  fs.symlinkSync(linked, alias);
  assert.notEqual(alias, linked);
  assert.equal(canonicalSuiteHomePath(alias), canonicalSuiteHomePath(linked), "realpath resolved the alias");
  const viaAlias = policy(alias, { lines: [`inherit ${linked}`] });
  assert.equal(viaAlias.mode, "inherit", "the rule's canonical spelling matches the alias ROOT");
  assert.equal(viaAlias.reason, "worktree-scope");

  // (b) the reverse spelling (rule names the alias, root is canonical)
  assert.equal(policy(linked, { lines: [`inherit ${alias}`] }).mode, "inherit");

  // (c) realpath CANNOT answer on either side (the path never exists) ⇒ normalized equality decides
  const ghost = path.join(base, "ghost");
  const ghostAlt = path.join(base, "ghost", "..", "ghost");
  assert.equal(fs.existsSync(ghost), false, "the fallback arm needs a path realpath cannot resolve");
  assert.equal(canonicalSuiteHomePath(ghost), canonicalSuiteHomePath(ghostAlt), "normalization agrees");
  const ghostPolicy = policy(ghost, { lines: [`inherit ${ghostAlt}`] });
  assert.equal(ghostPolicy.mode, "inherit", "best-effort realpath falls back to normalized equality");
  assert.equal(ghostPolicy.reason, "workspace-scope");

  // (d) ⛔ NEVER a prefix/parent match: parent and child spellings are different workspaces
  assert.equal(policy(linked, { lines: [`inherit ${base}`] }).mode, "isolated", "a parent directory is not this workspace");
  const child = path.join(linked, "sub");
  fs.mkdirSync(child);
  assert.equal(policy(linked, { lines: [`inherit ${child}`] }).mode, "isolated", "a child directory is not this workspace");
  assert.equal(policy(linked, { lines: [`inherit ${linked}${path.sep}`] }).mode, "inherit", "a trailing separator is the same workspace");
});

// ── AC4 — every fail-closed fallback matches ONLY the supplied root ──────────────────────────────

test("AC4 — non-Git, bare, rev-parse failure, missing/invalid common dir and a subdir root each match only the supplied root", () => {
  const base = mkTemp("fsr-policy-ac4-");

  // (1) a non-Git directory: a rule naming its PARENT must not match
  const plain = path.join(base, "plain");
  fs.mkdirSync(plain);
  const plainId = resolveSuiteHomeWorkspace(plain);
  assert.equal(plainId.probe, "not-git");
  assert.equal(plainId.sourceWorkspace, null);
  assert.equal(policy(plain, { lines: [`inherit ${base}`] }).mode, "isolated");
  assert.equal(policy(plain, { lines: [`inherit ${plain}`] }).mode, "inherit");

  // (2) a BARE repository is its own named state, not "not-git"
  const bare = path.join(base, "bare.git");
  git(base, ["init", "-q", "--bare", bare]);
  const bareId = resolveSuiteHomeWorkspace(bare);
  assert.equal(bareId.probe, "bare-repository");
  assert.equal(bareId.sourceWorkspace, null);
  assert.equal(policy(bare, { lines: [`inherit ${base}`] }).mode, "isolated");
  assert.equal(policy(bare, { lines: [`inherit ${bare}`] }).mode, "inherit");

  // (3) a root that carries a `.git` entry pointing nowhere is a CORRUPT repo (rev-parse fails),
  //     distinct from "not git"
  const corrupt = path.join(base, "corrupt");
  fs.mkdirSync(corrupt);
  fs.writeFileSync(path.join(corrupt, ".git"), "gitdir: /nonexistent-git-dir-for-fixture\n");
  const corruptId = resolveSuiteHomeWorkspace(corrupt);
  assert.equal(corruptId.probe, "rev-parse-failed");
  assert.equal(corruptId.sourceWorkspace, null);
  assert.equal(policy(corrupt, { lines: [`inherit ${base}`] }).mode, "isolated");
  assert.equal(policy(corrupt, { lines: [`inherit ${corrupt}`] }).mode, "inherit");

  // (4) a missing/invalid common dir (injected — the on-disk fixture would otherwise have to break
  //     `git` mid-read) and a common dir whose parent is not a readable work tree
  // The reader answers ONLY for the supplied root; probing the candidate source workspace fails —
  // exactly what a real `git -C <non-repo>` does (⛔ a reader that answers every path would "validate"
  // an arbitrary directory and prove nothing).
  const readerWithCommon = (probeRoot, commonDir) => (root, args) => {
    if (root !== probeRoot) return { ok: false, stdout: "" };
    const key = args.join(" ");
    if (key === "rev-parse --is-inside-work-tree") return { ok: true, stdout: "true" };
    if (key === "rev-parse --show-toplevel") return { ok: true, stdout: root };
    if (key === "rev-parse --is-bare-repository") return { ok: true, stdout: "false" };
    if (key === "rev-parse --git-common-dir") return { ok: true, stdout: commonDir };
    return { ok: false, stdout: "" };
  };
  const missingCommon = readerWithCommon(base, path.join(base, "gone", ".git"));
  assert.equal(resolveSuiteHomeWorkspace(base, missingCommon).probe, "common-dir-missing");
  const notAWorkTreeParent = path.join(base, "orphan");
  fs.mkdirSync(path.join(notAWorkTreeParent, ".git"), { recursive: true });
  assert.equal(
    resolveSuiteHomeWorkspace(base, readerWithCommon(base, path.join(notAWorkTreeParent, ".git"))).probe,
    "common-dir-missing",
    "the common dir's parent must itself be a readable work tree",
  );
  for (const reader of [missingCommon, readerWithCommon(base, path.join(notAWorkTreeParent, ".git"))]) {
    const p = policy(base, { lines: [`inherit ${path.dirname(base)}`], readGit: reader });
    assert.equal(p.mode, "isolated", "an unvalidated common dir never widens scope");
    assert.equal(p.sourceWorkspace, null);
  }

  // (5) show-toplevel != supplied root: a SUBDIRECTORY of a repo never widens to the repo root
  const { primary } = mkWorkspaceFamily("fsr-policy-ac4repo-");
  const sub = path.join(primary, "sub");
  fs.mkdirSync(sub);
  const subId = resolveSuiteHomeWorkspace(sub);
  assert.equal(subId.probe, "toplevel-mismatch");
  assert.equal(subId.sourceWorkspace, null);
  assert.equal(policy(sub, { lines: [`inherit ${primary}`] }).mode, "isolated");
  assert.equal(policy(sub, { lines: [`inherit ${sub}`] }).mode, "inherit");
});
