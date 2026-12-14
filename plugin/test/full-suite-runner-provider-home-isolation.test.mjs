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
