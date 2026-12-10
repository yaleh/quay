// @test-group engine
// start-drivers-cli-tiers.test.mjs —
// tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout.
//
// The THREE claims this file pins, one `test` each:
//
//   ① The INSTALLED layout is a real layout. `resolvePluginRoot` used to require
//      `<plugin-root>/scripts/start-drivers.ts`, so every install package — whose entry is
//      `<plugin-root>/scripts/dist/start-drivers.js` — derived `null`, skipped the vendor branch,
//      and fell through to `quay` on PATH, which no install flow ever populates.
//   ② The STABLE DIST is tier ②. `resolve-quay-cli.ts` read only the Claude Code install record,
//      so agy/Codex (which write none) got `not-evaluated` on a machine where quay is installed.
//   ③ The READOUT must be able to fail. `--print-cli` names the file the script would EXECUTE, so
//      a resolution pointing at a nonexistent file is `not-evaluated` (exit 3) — that is what
//      `agy-plugin-install.sh --verify` and `host-parity-check.ts` assert on, and it is the
//      assertion both gates lacked while reporting PASS on a host where `/drivers` could not run.
//
// Run: scripts/test.sh plugin/test/start-drivers-cli-tiers.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { resolvePluginRoot, resolveStartDriversCli } from "../scripts/start-drivers.ts";
import { resolveQuayCli, resolveStableDist } from "../scripts/resolve-quay-cli.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "start-drivers.ts");
const RESOLVER = path.join(REPO_ROOT, "plugin", "scripts", "resolve-quay-cli.ts");

const NODE_NOISE = /MODULE_TYPELESS_PACKAGE_JSON|ExperimentalWarning|--trace-warnings|^\(node:\d+\)/;
const stripNodeNoise = (s) => String(s ?? "").split("\n").filter((l) => !NODE_NOISE.test(l)).join("\n").trim();

function tmpdir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), tag));
}

/** A home with NO install record and NO stable dist — the "nothing is installed" home. */
function emptyHome(parent) {
  const home = path.join(parent, "home-empty");
  fs.mkdirSync(home, { recursive: true });
  return home;
}

/** A home carrying only the stable dist (`~/.local/share/quay/quay.js`), +x with a node shebang. */
function stableDistHome(parent) {
  const home = path.join(parent, "home-stable");
  const dist = path.join(home, ".local", "share", "quay", "quay.js");
  fs.mkdirSync(path.dirname(dist), { recursive: true });
  fs.writeFileSync(dist, "#!/usr/bin/env node\n// fake stable dist — never executed by these tests\n", "utf8");
  fs.chmodSync(dist, 0o755);
  return { home, dist };
}

// ── ① the installed layout is `<plugin-root>/scripts/dist/` ──────────────────────────────────

test("① resolvePluginRoot climbs out of the build-output dir: `<plugin>/scripts/dist/` is the INSTALLED layout", () => {
  // Source checkout: unchanged.
  assert.equal(resolvePluginRoot({}, "file:///opt/quay-plugin/scripts/start-drivers.ts"), "/opt/quay-plugin");
  // Installed package (agy: ~/.gemini/config/plugins/quay/scripts/dist/; Codex:
  // ~/.codex/plugins/cache/quay-local/quay/<v>/scripts/dist/) — the shape the old
  // `basename(dir) !== "scripts"` test rejected on every host.
  assert.equal(resolvePluginRoot({}, "file:///home/u/.gemini/config/plugins/quay/scripts/dist/start-drivers.js"),
    "/home/u/.gemini/config/plugins/quay");
  // `CLAUDE_PLUGIN_ROOT` still wins over the derivation.
  assert.equal(resolvePluginRoot({ CLAUDE_PLUGIN_ROOT: "/opt/harness" }, "file:///opt/x/scripts/start-drivers.ts"), "/opt/harness");
  // A layout that is neither ⇒ null (fail-closed; no invented parent).
  assert.equal(resolvePluginRoot({}, "file:///opt/x/bin/start-drivers.js"), null);
  assert.equal(resolvePluginRoot({}, "file:///opt/x/start-drivers.js"), null);
});

test("① an installed package (no packages/, no vendor/) resolves through the install tiers, not PATH", () => {
  const tmp = tmpdir("sdt-installed-");
  try {
    // A plugin root in the INSTALLED shape: scripts/dist/start-drivers.js and nothing else.
    const pluginRoot = path.join(tmp, "quay-plugin");
    fs.mkdirSync(path.join(pluginRoot, "scripts", "dist"), { recursive: true });
    fs.writeFileSync(path.join(pluginRoot, "scripts", "dist", "start-drivers.js"), "", "utf8");
    const workspace = path.join(tmp, "ws");
    fs.mkdirSync(path.join(workspace, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(workspace, ".quay", "config.yml"), "providers: {}\n", "utf8");
    const { home, dist } = stableDistHome(tmp);

    const inv = resolveStartDriversCli(workspace, undefined, { homeDir: home, pluginRoot });
    assert.notEqual(inv, null, "the install tiers must resolve — the pre-fix answer was `quay` on PATH");
    assert.equal(inv.source, "stable-dist");
    assert.equal(inv.entry, dist);
    assert.ok(fs.existsSync(inv.entry));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ② tier ② is the stable dist ─────────────────────────────────────────────────────────────

test("② resolveStableDist — a path always, an executability reading only when the file is there", () => {
  const tmp = tmpdir("sdt-dist-");
  try {
    const { home, dist } = stableDistHome(tmp);
    const present = resolveStableDist(home);
    assert.equal(present.path, dist);
    assert.equal(present.exists, true);
    assert.equal(present.executable, true);

    const empty = resolveStableDist(emptyHome(tmp));
    assert.equal(empty.exists, false);
    assert.equal(empty.executable, null, "⛔ `false` would be a reading of a file that is not there (硬规则 3b)");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("② resolveQuayCli — no install record + a stable dist ⇒ resolved / tier stable-dist / exit 0", () => {
  const tmp = tmpdir("sdt-tier2-");
  try {
    const { home, dist } = stableDistHome(tmp);
    const project = path.join(tmp, "consumer");
    fs.mkdirSync(project, { recursive: true });

    const r = resolveQuayCli({ homeDir: home, projectDir: project });
    assert.equal(r.state, "resolved");
    assert.equal(r.tier, "stable-dist", "the tier is NAMED — a dist win must not look like a record win");
    assert.equal(r.cli, dist);
    assert.equal(r.bundle, dist);
    assert.equal(r.cliExecutable, true);

    // …and through the CLI, because the skills document `--field cli`.
    const cli = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", RESOLVER, "--project", project, "--home", home, "--field", "cli"], { encoding: "utf8" });
    assert.equal(cli.status, 0);
    assert.equal(cli.stdout.trim(), dist);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("② NEITHER tier ⇒ not-evaluated (exit 3) and the reason names both rungs — ⛔ never PATH", () => {
  const tmp = tmpdir("sdt-neither-");
  try {
    const home = emptyHome(tmp);
    const project = path.join(tmp, "consumer");
    fs.mkdirSync(project, { recursive: true });

    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", RESOLVER, "--project", project, "--home", home],
      { encoding: "utf8", env: { ...process.env, PATH: "" } },
    );
    assert.equal(r.status, 3, "not-evaluated has its own exit code — a caller never parses prose");
    const out = stripNodeNoise(`${r.stdout}\n${r.stderr}`);
    assert.match(out, /not-evaluated/);
    assert.match(out, /installed_plugins\.json/, "rung ① is named");
    assert.match(out, /\.local[/\\]share[/\\]quay[/\\]quay\.js/, "rung ② is named");
    assert.match(out, /Not falling back to `quay` on PATH/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ③ the readout can fail ──────────────────────────────────────────────────────────────────

test("③ --print-cli: a resolved rung reports entryExists:true and exits 0", () => {
  const tmp = tmpdir("sdt-print-ok-");
  try {
    const { home, dist } = stableDistHome(tmp);
    const workspace = path.join(tmp, "ws");
    fs.mkdirSync(path.join(workspace, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(workspace, ".quay", "config.yml"), "providers: {}\n", "utf8");
    // A vendor-LESS plugin root, so the ladder falls past rung ③ to the stable dist. (With the
    // real derived root this source checkout would answer `plugin-vendor` — also correct, but then
    // the assertion would not exercise tier ②.)
    const vendorLess = path.join(tmp, "vendor-less-plugin");
    fs.mkdirSync(vendorLess, { recursive: true });

    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCRIPT, "--print-cli", "--json", "--root", workspace],
      { encoding: "utf8", env: { ...process.env, HOME: home, CLAUDE_PLUGIN_ROOT: vendorLess } },
    );
    assert.equal(r.status, 0, stripNodeNoise(r.stderr));
    const j = JSON.parse(r.stdout);
    assert.equal(j.state, "resolved");
    assert.equal(j.source, "stable-dist");
    assert.equal(j.entry, dist);
    assert.equal(j.entryExists, true);
    assert.equal(j.root, workspace);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("③ --print-cli NEGATIVE CONTROL: a resolution naming a NONEXISTENT file is not-evaluated (exit 3)", () => {
  const tmp = tmpdir("sdt-print-bad-");
  try {
    const workspace = path.join(tmp, "ws");
    fs.mkdirSync(path.join(workspace, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(workspace, ".quay", "config.yml"), "providers: {}\n", "utf8");
    const bogus = path.join(tmp, "no-such-dir", "quay.js");

    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCRIPT, "--print-cli", "--json", "--root", workspace, "--cli", bogus],
      { encoding: "utf8", env: { ...process.env, HOME: emptyHome(tmp) } },
    );
    // THIS is the red that `agy-plugin-install.sh --verify` and `host-parity-check.ts` assert on:
    // both require exit 0 + entryExists:true, so a fixture naming a missing file fails both — the
    // reading that was structurally unreachable before (both gates were green while /drivers ENOENT'd).
    assert.equal(r.status, 3, "a readout naming a missing file must not exit 0");
    const j = JSON.parse(r.stdout);
    assert.equal(j.state, "not-evaluated");
    assert.equal(j.entry, bogus);
    assert.equal(j.entryExists, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("③ --print-cli does not need a workspace (no .quay/config.yml) — the verify gates run it in a bare package", () => {
  const tmp = tmpdir("sdt-print-bare-");
  try {
    const bare = path.join(tmp, "no-workspace-here");
    fs.mkdirSync(bare, { recursive: true });
    const r = spawnSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", SCRIPT, "--print-cli", "--json", "--root", bare],
      { encoding: "utf8", env: { ...process.env, HOME: stableDistHome(tmp).home } },
    );
    // The SOURCE tree in this run is `bare` (no packages/), so the stable dist is the rung.
    assert.equal(r.status, 0, stripNodeNoise(r.stderr));
    assert.equal(JSON.parse(r.stdout).state, "resolved");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
