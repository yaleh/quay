// @test-group product
// plugin-root resolution (tasks/gap-plugin-root-resolution-non-skill-entrypoints, SPEC §6b).
//
// The two negative controls are REQUIRED by AC4 and must actually run red when the resolver
// regresses:
//   ① worktree — the resolved plugin root must NEVER be a linked worktree's copy (AC139-4).
//      If `resolvePluginRoot` is changed to return the worktree path, the `mainCheckoutRoot`
//      unit test and the in-worktree branch of the worktree test below go red.
//   ② no-local-plugin — resolution must NOT be `path.join(process.cwd(), "plugin")`. If the
//      resolver is changed back to workspace-root join, the no-local-plugin test below goes red
//      (its temp cwd has no plugin/, so the returned dir would not contain the kernel).

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

import { resolvePluginRoot, resolvePluginRootFrom, resolvePluginRootReading, resolvePluginScript, resolvePluginScriptExec, resolvePluginScriptRunArgv, isPluginSourceCheckout, mainCheckoutRoot } from "../src/core/plugin-root.ts";

const KERNEL = path.join("scripts", "driver-runtime.ts");

/**
 * Copy the resolver-under-test into `modDir` (a FAKE checkout root's `packages/quay/src`).
 *
 * tasks/gap-src-root-gate-cycle-break moved the implementation DOWN to `core/plugin-root.ts`
 * (`gate/**` must not import the src root, so the leaf utilities all sank one directory), and
 * AC-911 then DELETED the `src/plugin-root.ts` forwarding re-export. `core/plugin-root.ts` is now
 * the ONE implementation and it has no relative imports, so a single copy stands alone at
 * `<modDir>/plugin-root.ts` (the relocation tests below only need its `import.meta.url` to sit
 * inside the fake checkout).
 */
function copyResolverInto(modDir) {
  fs.copyFileSync(
    fileURLToPath(new URL("../src/core/plugin-root.ts", import.meta.url)),
    path.join(modDir, "plugin-root.ts"),
  );
}

test("resolvePluginRoot() returns the plugin root containing scripts/driver-runtime.ts", () => {
  const root = resolvePluginRoot();
  assert.ok(root, "must resolve a plugin root");
  assert.ok(
    fs.existsSync(path.join(root, KERNEL)),
    `resolved root ${root} must contain ${KERNEL}`
  );
});

test("resolvePluginScript() returns an existing absolute kernel path", () => {
  const kernel = resolvePluginScript(KERNEL);
  assert.ok(kernel, "must resolve the kernel script");
  assert.ok(path.isAbsolute(kernel), "must be absolute");
  assert.ok(fs.existsSync(kernel), `kernel must exist: ${kernel}`);
});

test("no-local-plugin negative control: resolves WITHOUT a local plugin/ copy (⛔ workspace-root join is red)", () => {
  // A workspace with a config but NO plugin/ dir — the AC168 post-contraction consumer shape.
  const noPluginDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-noplugin-"));
  fs.mkdirSync(path.join(noPluginDir, ".quay"));
  fs.writeFileSync(
    path.join(noPluginDir, ".quay", "config.yml"),
    "providers:\n  native:\n    enabled: true\n"
  );
  const prevCwd = process.cwd();
  process.chdir(noPluginDir);
  try {
    const root = resolvePluginRoot();
    assert.ok(root, "must resolve a plugin root even with no plugin/ in the cwd");
    assert.ok(
      fs.existsSync(path.join(root, KERNEL)),
      `resolved root ${root} must contain ${KERNEL}`
    );
    assert.notEqual(
      path.resolve(root),
      path.resolve(noPluginDir, "plugin"),
      "must NOT resolve to <cwd>/plugin (the workspace-root join that AC168 makes dead)"
    );
  } finally {
    process.chdir(prevCwd);
    fs.rmSync(noPluginDir, { recursive: true, force: true });
  }
});

test("worktree negative control: resolution never points at a worktree copy (AC139-4)", () => {
  const root = resolvePluginRoot();
  assert.ok(root, "must resolve a plugin root");
  assert.ok(
    !/(^|\/)quay-worktrees(\/|$)/.test(root),
    `resolved plugin root must not be a quay-worktrees path: ${root}`
  );
  // When this suite runs OUT OF a linked worktree (the fan-in scoped suite), the resolver must
  // have relocated to the MAIN checkout, never the worktree it was loaded from.
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const main = mainCheckoutRoot(moduleDir);
  if (main) {
    assert.ok(
      root === main || root.startsWith(main + path.sep),
      `loaded from a linked worktree → must resolve under main checkout ${main}, got ${root}`
    );
  }
});

test("resolvePluginScriptExec() returns the raw .ts with stripTypes:true (dev form)", () => {
  const r = resolvePluginScriptExec("scripts/task-status-drift-check.ts");
  assert.ok(r, "must resolve the raw .ts in the dev tree");
  assert.equal(r.stripTypes, true, "raw .ts runs with --experimental-strip-types");
  assert.ok(r.path.endsWith(path.join("scripts", "task-status-drift-check.ts")), `raw path: ${r.path}`);
});

test("resolvePluginScriptExec() falls back to the shipped dist bundle with stripTypes:false (⛔ no raw .ts ⇒ bundle)", () => {
  // A synthetic plugin root carrying ONLY the bundled dist/*.js (the shipped artifact DELETES raw
  // .ts — gap-shipped-ts-files-are-not-bundled). The env seam (QUAY_PLUGIN_ROOT) makes it hermetic;
  // if the resolver regresses to a workspace-root join it returns null here (the dist dir has no
  // raw .ts) ⇒ red.
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-dist-"));
  const distDir = path.join(fakeRoot, "scripts", "dist");
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, "task-status-drift-check.js"), "// bundled\n");
  const prev = process.env.QUAY_PLUGIN_ROOT;
  process.env.QUAY_PLUGIN_ROOT = fakeRoot;
  try {
    const r = resolvePluginScriptExec("scripts/task-status-drift-check.ts");
    assert.ok(r, "must resolve the dist bundle when the raw .ts is absent");
    assert.equal(r.stripTypes, false, "bundled .js runs WITHOUT --experimental-strip-types");
    assert.ok(
      r.path.endsWith(path.join("scripts", "dist", "task-status-drift-check.js")),
      `bundled path: ${r.path}`
    );
  } finally {
    if (prev === undefined) delete process.env.QUAY_PLUGIN_ROOT; else process.env.QUAY_PLUGIN_ROOT = prev;
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("resolvePluginScriptExec() returns null when neither the raw .ts nor a dist bundle resolves", () => {
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-empty-"));
  const prev = process.env.QUAY_PLUGIN_ROOT;
  process.env.QUAY_PLUGIN_ROOT = fakeRoot;
  try {
    assert.equal(resolvePluginScriptExec("scripts/no-such-tool.ts"), null, "absent .ts ⇒ null (caller fails closed)");
  } finally {
    if (prev === undefined) delete process.env.QUAY_PLUGIN_ROOT; else process.env.QUAY_PLUGIN_ROOT = prev;
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("resolvePluginScriptExec() resolves a .sh with stripTypes:false and NO dist fallback", () => {
  // path.join (not a literal) — same AC1b rationale as observation.ts's RESOURCE_GATE_REL: a bare
  // `"scripts/…"` string literal would collide with the OLD repo-root form the scan forbids.
  const r = resolvePluginScriptExec(path.join("scripts", "resource-gate.sh"));
  assert.ok(r, "must resolve the raw .sh");
  assert.equal(r.stripTypes, false, ".sh runs via bash, never --experimental-strip-types");
  assert.ok(r.path.endsWith(path.join("scripts", "resource-gate.sh")), `sh path: ${r.path}`);
});

// ── the RUNNABLE argv half of the resolver (`resolvePluginScriptRunArgv` / `pluginScriptArgv`) ──────
// routine finding `plugin-runner-argv-triplet` (semantic-dedup-scan run
// `semantic-dedup-scan-1798803948836`): three modules spelled the SAME argv array out byte-for-byte
// in three `{ argv, path, reason }` builders. The array now has ONE definition, so these tests
// assert the shape HERE — a change to the launch form (a dropped `--no-warnings`, the flag added for
// a `.js`) is a red in this file instead of a silent divergence between three copies.
test("resolvePluginScriptRunArgv() — raw .ts ⇒ node --no-warnings --experimental-strip-types <path>", () => {
  const r = resolvePluginScriptRunArgv(path.join("scripts", "task-status-drift-check.ts"));
  assert.equal(r.reason, null, "a resolvable script carries no reason");
  assert.ok(r.path, "the resolved path is handed back alongside the argv");
  assert.deepEqual(r.argv, [process.execPath, "--no-warnings", "--experimental-strip-types", r.path], "the dev form's flag IS present");
});

test("resolvePluginScriptRunArgv() — shipped dist .js ⇒ the strip-types flag is ABSENT (not merely false)", () => {
  // The negative control for the flag: a bundled `.js` runs WITHOUT `--experimental-strip-types`.
  // If the shape regressed to an unconditional flag, this deepEqual goes red.
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-argv-dist-"));
  const distDir = path.join(fakeRoot, "scripts", "dist");
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, "task-status-drift-check.js"), "// bundled\n");
  try {
    const r = withPluginRoot(fakeRoot, () => resolvePluginScriptRunArgv("scripts/task-status-drift-check.ts"));
    const bundled = path.join(fakeRoot, "scripts", "dist", "task-status-drift-check.js");
    assert.deepEqual(r.argv, [process.execPath, "--no-warnings", bundled], "bundled form: NO --experimental-strip-types");
    assert.equal(r.path, bundled);
  } finally {
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("resolvePluginScriptRunArgv() — an absent script is a NAMED failure, never an argv (硬规则 3b)", () => {
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-argv-empty-"));
  try {
    const r = withPluginRoot(fakeRoot, () => resolvePluginScriptRunArgv("scripts/no-such-tool.ts"));
    assert.equal(r.argv, null, "no argv ⇒ the caller cannot spawn something else by accident");
    assert.equal(r.path, null);
    // The three callers render this reason to the operator; it must name WHICH script was missing.
    assert.match(r.reason, /scripts\/no-such-tool\.ts/, "the reason names the script");
    assert.match(r.reason, /was not found/, "the reason says it was not found");
  } finally {
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

// ── shipped layout: raw .ts + dist/*.js COEXIST, and raw is NOT runnable there ───────────────────────
// gap-dist-plugin-missing-node-modules-task-schema-yaml. The published plugin ships BOTH forms (the
// marketplace `directory` source copies the plugin tree as-is, raw .ts included; a github/dist-plugin
// install carries the bundles), and an installed copy has NO node_modules — so a raw plugin `.ts`
// dies on its first bare npm import: measured on the real `~/.claude/plugins/cache/quay/quay/0.6.2`
// install, `quay driver start` reported `ERR_MODULE_NOT_FOUND: Cannot find package 'yaml' imported
// from <cache>/scripts/task-schema.ts` for EVERY kind (the raw kernel's 21-file closure needs `yaml`,
// `@modelcontextprotocol/sdk/*`, `zod`), while `<cache>/scripts/dist/driver-runtime.js` ran the same
// verb fine. `stripTypes` is the discriminator the callers branch on, so it is what these assert.

/** A synthetic plugin root: `<dir>/plugin/scripts/<name>.ts` + `<dir>/plugin/scripts/dist/<name>.js`.
 *  `withCoreSrc` additionally plants `<dir>/packages/quay/src` — the source-checkout marker. */
function makePluginRootFixture(withCoreSrc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-ship-"));
  const pluginRoot = path.join(dir, "plugin");
  fs.mkdirSync(path.join(pluginRoot, "scripts", "dist"), { recursive: true });
  fs.writeFileSync(path.join(pluginRoot, "scripts", "driver-runtime.ts"), 'import { parse } from "yaml";\n');
  fs.writeFileSync(path.join(pluginRoot, "scripts", "dist", "driver-runtime.js"), "// bundled\n");
  if (withCoreSrc) fs.mkdirSync(path.join(dir, "packages", "quay", "src"), { recursive: true });
  return { dir, pluginRoot };
}

function withPluginRoot(root, fn) {
  const prev = process.env.QUAY_PLUGIN_ROOT;
  process.env.QUAY_PLUGIN_ROOT = root;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.QUAY_PLUGIN_ROOT; else process.env.QUAY_PLUGIN_ROOT = prev;
  }
}

test("isPluginSourceCheckout() — true only when Core source sits beside the plugin root", () => {
  const shipped = makePluginRootFixture(false);
  const source = makePluginRootFixture(true);
  try {
    assert.equal(isPluginSourceCheckout(shipped.pluginRoot), false, "no sibling packages/quay/src ⇒ shipped install");
    assert.equal(isPluginSourceCheckout(source.pluginRoot), true, "<root>/plugin beside <root>/packages/quay/src ⇒ source checkout");
    assert.equal(isPluginSourceCheckout(null), false, "unresolvable root ⇒ false");
  } finally {
    fs.rmSync(shipped.dir, { recursive: true, force: true });
    fs.rmSync(source.dir, { recursive: true, force: true });
  }
});

test("resolvePluginScriptExec() prefers the dist bundle when raw .ts and dist COEXIST outside the source checkout", () => {
  const fx = makePluginRootFixture(false);
  try {
    const r = withPluginRoot(fx.pluginRoot, () => resolvePluginScriptExec("scripts/driver-runtime.ts"));
    assert.ok(r, "must still resolve");
    assert.equal(r.stripTypes, false, "shipped install ⇒ the raw .ts cannot load its npm imports ⇒ bundle (no strip-types)");
    assert.ok(r.path.endsWith(path.join("scripts", "dist", "driver-runtime.js")), `bundle path: ${r.path}`);
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test("resolvePluginScriptExec() NEGATIVE CONTROL — the SAME fixture + the source-checkout marker ⇒ raw wins again", () => {
  // Only ONE thing differs from the test above (the `<root>/packages/quay/src` dir), so a pass here
  // is evidence the marker — not some other difference — flips the choice. It also pins the dev
  // behaviour the source checkout depends on (edit `plugin/scripts/*.ts` ⇒ the next spawn sees it,
  // and `driver-runtime.ts::sourceFilesMaxMtimeMs`'s source respawn has a source to watch).
  const fx = makePluginRootFixture(true);
  try {
    const r = withPluginRoot(fx.pluginRoot, () => resolvePluginScriptExec("scripts/driver-runtime.ts"));
    assert.ok(r, "must still resolve");
    assert.equal(r.stripTypes, true, "source checkout ⇒ raw .ts with --experimental-strip-types");
    assert.ok(r.path.endsWith(path.join("scripts", "driver-runtime.ts")), `raw path: ${r.path}`);
  } finally {
    fs.rmSync(fx.dir, { recursive: true, force: true });
  }
});

test("resolvePluginScriptExec() falls back to the raw .ts when the shipped layout has NO bundle for it", () => {
  // A dev-only tool the build never bundles: the bundle is absent, so raw is all there is. The
  // preference must not turn a resolvable script into null (the caller would report "not found").
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-nobundle-"));
  const pluginRoot = path.join(dir, "plugin");
  fs.mkdirSync(path.join(pluginRoot, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(pluginRoot, "scripts", "dev-only-tool.ts"), "// no bundle anywhere\n");
  try {
    const r = withPluginRoot(pluginRoot, () => resolvePluginScriptExec("scripts/dev-only-tool.ts"));
    assert.ok(r, "raw-only tool must still resolve");
    assert.equal(r.stripTypes, true);
    assert.ok(r.path.endsWith(path.join("scripts", "dev-only-tool.ts")), `raw path: ${r.path}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── AC5 (gap-project-quay-pointer-is-init-plugin-root-and-version-records-derive-from-it (C)) ────────
// The resolver is anchored on THIS module's install location. It must NEVER consult the project
// guidance link `<workspace>/.quay/plugin` — that link is a pointer the resolver's answer is later
// compared against, so reading it would make the reading its own input (a stale link would silently
// pin the version it was supposed to merely report).

test("AC5① — `.quay/plugin` pointing at ANOTHER version does NOT move the resolution (no feedback loop)", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-link-"));
  const prev = process.env.QUAY_PLUGIN_ROOT;
  try {
    delete process.env.QUAY_PLUGIN_ROOT;
    // A module tree with its OWN plugin/ copy (the real source of the answer) …
    const modDir = path.join(base, "packages", "quay", "src");
    fs.mkdirSync(modDir, { recursive: true });
    fs.mkdirSync(path.join(base, "plugin", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(base, "plugin", "scripts", "driver-runtime.ts"), "// own kernel\n");
    // … and a `.quay/plugin` link pointing somewhere ELSE entirely (a decoy install).
    const decoy = path.join(base, "decoy-plugin");
    fs.mkdirSync(path.join(decoy, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(decoy, "scripts", "driver-runtime.ts"), "// decoy kernel\n");
    fs.mkdirSync(path.join(base, ".quay"), { recursive: true });
    fs.symlinkSync(decoy, path.join(base, ".quay", "plugin"));
    copyResolverInto(modDir);
    const mod = await import(pathToFileURL(path.join(modDir, "plugin-root.ts")).href + `?t=${Date.now()}`);

    assert.equal(mod.resolvePluginRoot(), path.resolve(base, "plugin"),
      "resolution must be the module's OWN plugin root");
    assert.notEqual(mod.resolvePluginRoot(), path.resolve(decoy),
      "⛔ the resolver must NEVER read `.quay/plugin` — that would make the pointer its own input");
  } finally {
    if (prev === undefined) delete process.env.QUAY_PLUGIN_ROOT; else process.env.QUAY_PLUGIN_ROOT = prev;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("AC5② — a QUAY_PLUGIN_ROOT that differs from this module's own root RAISES a warning (frozen-env pointer)", () => {
  const synthetic = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-warn-"));
  const prev = process.env.QUAY_PLUGIN_ROOT;
  try {
    process.env.QUAY_PLUGIN_ROOT = synthetic;
    const reading = resolvePluginRootReading();
    assert.equal(reading.root, synthetic, "the env pointer still WINS (it is a legitimate override)");
    assert.ok(reading.warnings.some((w) => /QUAY_PLUGIN_ROOT/.test(w) && /differs/.test(w)),
      `an env pointer differing from the module's own root must warn: ${JSON.stringify(reading.warnings)}`);

    // Control: pointing the env at the module's OWN root produces NO warning (so the predicate can be
    // false). The "own root" is read with the env CLEARED — that is exactly the value the warning
    // compares against, including the linked-worktree → main-checkout relocation.
    delete process.env.QUAY_PLUGIN_ROOT;
    const selfRoot = resolvePluginRoot();
    if (selfRoot) {
      process.env.QUAY_PLUGIN_ROOT = selfRoot;
      const r2 = resolvePluginRootReading();
      assert.equal(r2.root, selfRoot);
      assert.deepEqual(r2.warnings, [], `an env pointer at the module's own root must NOT warn: ${JSON.stringify(r2.warnings)}`);
    }
  } finally {
    if (prev === undefined) delete process.env.QUAY_PLUGIN_ROOT; else process.env.QUAY_PLUGIN_ROOT = prev;
    fs.rmSync(synthetic, { recursive: true, force: true });
  }
});

test("mainCheckoutRoot() detects inside a linked worktree, null for the main checkout", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-wt-"));
  const main = path.join(base, "main");
  const wt = path.join(base, "wt");
  const sh = (cmd) =>
    execFileSync(cmd[0], cmd.slice(1), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    fs.mkdirSync(main);
    sh(["git", "init", "-q", "-b", "main", main]);
    sh(["git", "-C", main, "config", "user.email", "t@example.com"]);
    sh(["git", "-C", main, "config", "user.name", "t"]);
    fs.writeFileSync(path.join(main, "f.txt"), "x\n");
    sh(["git", "-C", main, "add", "f.txt"]);
    sh(["git", "-C", main, "commit", "-q", "-m", "init"]);
    sh(["git", "-C", main, "worktree", "add", "-q", "-b", "plugroot-wt", wt]);
    // A deep subdir of the worktree — where a loaded module actually lives.
    const sub = path.join(wt, "packages", "quay", "src");
    fs.mkdirSync(sub, { recursive: true });

    assert.equal(mainCheckoutRoot(wt), path.resolve(main), "worktree root → main checkout");
    assert.equal(
      mainCheckoutRoot(sub),
      path.resolve(main),
      "a subdir of the worktree → main checkout"
    );
    assert.equal(mainCheckoutRoot(main), null, "main checkout is not a worktree");
    assert.equal(mainCheckoutRoot(path.join(main, "sub")), null, "main checkout subdir → null");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

// gap-plugin-dist-entry-derivation-blind-to-core-and-table-refs: the shipped artifact DELETES raw
// plugin .ts, so an installed package only carries the bundled `scripts/dist/driver-runtime.js`. The
// plugin-root anchor must resolve from that dist bundle too — otherwise `quay driver` dies with
// "kernel not found" in any installed project (the gap this task closes).
test("resolvePluginRootFrom() anchors on the BUNDLED dist kernel (npm-global installed layout, no raw .ts)", () => {
  const fakePkg = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-dist-anchor-pkg-"));
  try {
    const fakePlugin = path.join(fakePkg, "plugin");
    fs.mkdirSync(path.join(fakePlugin, "scripts", "dist"), { recursive: true });
    fs.writeFileSync(path.join(fakePlugin, "scripts", "dist", "driver-runtime.js"), "// bundled kernel\n");
    const startDir = path.join(fakePkg, "dist"); // bundled Core lives in <pkg>/dist
    fs.mkdirSync(startDir, { recursive: true });
    assert.equal(
      resolvePluginRootFrom(startDir),
      path.resolve(fakePlugin),
      "must anchor on the bundled dist kernel when raw .ts is absent"
    );
  } finally {
    fs.rmSync(fakePkg, { recursive: true, force: true });
  }
});

test("resolvePluginRootFrom() anchors on the dist kernel in the marketplace layout (scripts/ is direct)", () => {
  const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-dist-anchor-mkt-"));
  try {
    fs.mkdirSync(path.join(fakeRoot, "scripts", "dist"), { recursive: true });
    fs.writeFileSync(path.join(fakeRoot, "scripts", "dist", "driver-runtime.js"), "// bundled kernel\n");
    assert.equal(
      resolvePluginRootFrom(fakeRoot),
      path.resolve(fakeRoot),
      "must anchor on the dist bundle where the plugin root IS the scripts' parent"
    );
  } finally {
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

// ── AC4 (tasks/gap-sea-artifact-plugin-root-toplevel-eval): the THREE resolution paths, explicitly ────
// The task touches plugin-root.ts (lazy self-location, AC-267), so AC4 requires the three paths the
// resolver promises to be covered by name — not merely "the file is green". Each test below names its
// path, and each carries the counterfactual that would flip it (so a pass is evidence, not an echo).

test("AC4 path ① QUAY_PLUGIN_ROOT — the env pointer WINS over every other path (explicit priority)", () => {
  // The module really lives in the quay source checkout, where the walk-up WOULD resolve
  // <repo>/plugin. If the resolver consulted the walk-up before (or instead of) the env, this
  // assertion goes red — so it is a priority assertion, not a "it returned something" assertion.
  const synthetic = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-env-"));
  const prev = process.env.QUAY_PLUGIN_ROOT;
  try {
    process.env.QUAY_PLUGIN_ROOT = synthetic;
    assert.equal(resolvePluginRoot(), synthetic, "env pointer must be returned verbatim");
    // ⛔ deliberately does NOT require a kernel anchor there: the env seam is an explicit operator
    // override (hermetic tests), and silently "fixing up" a bad value would hide a typo'd root.
    assert.notEqual(resolvePluginRoot(), resolvePluginRootFrom(synthetic));
  } finally {
    if (prev === undefined) delete process.env.QUAY_PLUGIN_ROOT; else process.env.QUAY_PLUGIN_ROOT = prev;
    fs.rmSync(synthetic, { recursive: true, force: true });
  }
  assert.ok(resolvePluginRoot(), "with the env cleared the walk-up resolves again (control)");
});

test("AC4 path ② worktree → MAIN checkout: a module loaded FROM a linked worktree relocates (AC139-4)", async () => {
  // The real thing: copy the resolver into a LINKED WORKTREE and import that copy, so moduleDir()
  // genuinely reports the worktree — the resolution-order code path under test then has to relocate.
  // ⛔ The worktree ALSO gets a kernel-bearing plugin/ copy, so a regression to "use the worktree's
  // own copy" is caught rather than silently passing (that is the defect AC139-4 named).
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-reloc-"));
  const main = path.join(base, "main");
  const wt = path.join(base, "wt");
  const prev = process.env.QUAY_PLUGIN_ROOT;
  try {
    delete process.env.QUAY_PLUGIN_ROOT;
    fs.mkdirSync(main);
    execFileSync("git", ["init", "-q", "-b", "main", main]);
    execFileSync("git", ["-C", main, "config", "user.email", "t@example.com"]);
    execFileSync("git", ["-C", main, "config", "user.name", "t"]);
    fs.writeFileSync(path.join(main, "f.txt"), "x\n");
    execFileSync("git", ["-C", main, "add", "f.txt"]);
    execFileSync("git", ["-C", main, "commit", "-q", "-m", "init"]);
    execFileSync("git", ["-C", main, "worktree", "add", "-q", "-b", "reloc-wt", wt]);

    // A kernel-bearing plugin/ in BOTH checkouts — this is what makes the assertion discriminating.
    for (const root of [main, wt]) {
      fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
      fs.writeFileSync(path.join(root, "plugin", "scripts", "driver-runtime.ts"), "// kernel\n");
    }
    // Copy the resolver under test into the worktree and import THAT copy (its dir = the worktree).
    const modDir = path.join(wt, "packages", "quay", "src");
    fs.mkdirSync(modDir, { recursive: true });
    copyResolverInto(modDir);
    const wtModule = await import(pathToFileURL(path.join(modDir, "plugin-root.ts")).href + `?t=${Date.now()}`);

    assert.equal(
      wtModule.mainCheckoutRoot(modDir),
      path.resolve(main),
      "the copy really is inside a linked worktree (precondition of this test)"
    );
    assert.equal(
      wtModule.resolvePluginRoot(),
      path.resolve(main, "plugin"),
      "loaded from a linked worktree ⇒ the MAIN checkout's plugin/, never the worktree's own copy"
    );
    assert.notEqual(
      wtModule.resolvePluginRoot(),
      path.resolve(wt, "plugin"),
      "the worktree copy exists and carries a kernel — so returning it is the AC139-4 defect"
    );
  } finally {
    if (prev === undefined) delete process.env.QUAY_PLUGIN_ROOT; else process.env.QUAY_PLUGIN_ROOT = prev;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("AC4 path ③ walk-up — resolvePluginRootFrom(startDir) climbs to an ANCESTOR's plugin/ (seam form)", () => {
  // The seam is called with a start dir, not read from the module — so this pins the parameterised
  // form the installed-artifact layouts rely on (AC139-4), including a start dir several levels deep.
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-walkup-"));
  try {
    const pluginRoot = path.join(base, "plugin");
    fs.mkdirSync(path.join(pluginRoot, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(pluginRoot, "scripts", "driver-runtime.ts"), "// kernel\n");
    const deep = path.join(base, "packages", "quay", "src", "gate"); // 4 levels below the anchor
    fs.mkdirSync(deep, { recursive: true });
    assert.equal(resolvePluginRootFrom(deep), path.resolve(pluginRoot), "must climb to the ancestor's plugin/");
    assert.ok(resolvePluginRootFrom(deep).endsWith(path.join("plugin")));
    // Negative control: from a sibling tree with NO anchor anywhere above it, the walk-up must
    // return null rather than guessing — and to keep that honest, the temp base must really lack one.
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-bare-"));
    try {
      assert.equal(resolvePluginRootFrom(bare), null, "no anchor up the tree ⇒ null (caller fails closed)");
    } finally {
      fs.rmSync(bare, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

// ── the pack-time staging snapshot must NOT outrank the source checkout it was derived from ─────────
// gap-dashboard-driver-status-card-ci-red (2026-09-16 CI). `packages/quay/scripts/package.sh` stages
// `plugin/` → `packages/quay/plugin/` (rm -rf + mkdir + cp -R) and only AFTERWARDS builds
// `scripts/dist/*.js` and deletes the raw `.ts`. So for the whole staging window that snapshot
// carries `scripts/driver-runtime.ts` with NO `scripts/dist/` beside it — one level NEARER the
// `packages/quay/src` module than the real source `<repo>/plugin` is. Measured on a fresh CI-like
// clone (5/5 runs): the walk-up anchored on the snapshot, its raw `.ts` import threw
// (`ERR_MODULE_NOT_FOUND` on a sibling the staged layout does not carry), `observation.ts` swallowed
// the throw into "no kernel", and the dashboard rendered 未接入 for every kind.
//
// The two arms below are the SAME fixture ± the source-checkout sibling, so a pass on the first is
// evidence that the discriminator — not some other difference — flips the choice.

/** `<base>/plugin/scripts/driver-runtime.ts` (source) + `<base>/packages/quay/src` (its marker)
 *  + the NEARER in-flight snapshot `<base>/packages/quay/plugin/scripts/driver-runtime.ts`. */
function makeStagingSnapshotFixture() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "quay-plugroot-stagesnap-"));
  fs.mkdirSync(path.join(base, "plugin", "scripts"), { recursive: true });
  fs.writeFileSync(path.join(base, "plugin", "scripts", "driver-runtime.ts"), "// source kernel\n");
  const moduleDir = path.join(base, "packages", "quay", "src");
  fs.mkdirSync(moduleDir, { recursive: true });
  fs.mkdirSync(path.join(base, "packages", "quay", "plugin", "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(base, "packages", "quay", "plugin", "scripts", "driver-runtime.ts"),
    'import "./sibling-the-staged-copy-does-not-carry-yet.ts";\n'
  );
  return { base, moduleDir, snapshot: path.join(base, "packages", "quay", "plugin") };
}

test("resolvePluginRootFrom() prefers the source checkout over a NEARER in-flight staging snapshot", () => {
  const fx = makeStagingSnapshotFixture();
  try {
    assert.equal(
      resolvePluginRootFrom(fx.moduleDir),
      path.resolve(fx.base, "plugin"),
      "an in-flight pack snapshot is nearer AND anchored, but it is a DERIVED tree whose raw .ts cannot load — the source checkout must win"
    );
    assert.notEqual(
      resolvePluginRootFrom(fx.moduleDir),
      path.resolve(fx.snapshot),
      "returning the snapshot is the defect: every kind reads as 未接入 while the real kernel sits above"
    );
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});

test("resolvePluginRootFrom() NEGATIVE CONTROL — no source checkout anywhere ⇒ the nearest anchor still wins", () => {
  // Removes ONE thing from the fixture above (the `<base>/plugin` source tree). This is what keeps
  // the change from meaning "always walk to the FARTHEST anchor" — that would break every shipped
  // install (npm-global / marketplace / vendored have no source tree above them, so the nearest
  // anchored candidate IS the answer).
  const fx = makeStagingSnapshotFixture();
  try {
    fs.rmSync(path.join(fx.base, "plugin"), { recursive: true, force: true });
    assert.equal(
      resolvePluginRootFrom(fx.moduleDir),
      path.resolve(fx.snapshot),
      "with no source checkout above it, the nearest anchored candidate is still returned (shipped-install behaviour unchanged)"
    );
  } finally {
    fs.rmSync(fx.base, { recursive: true, force: true });
  }
});
