// @test-group product
// publish-dist-branch-closure-gate.test.mjs — AC-263 (gap-ac263-marketplace-channel-has-no-dist-
// closure-gate): the marketplace / `dist-plugin` ORPHAN-BRANCH channel had NO dist reference-closure
// assertion while the secondary npm-tarball channel had one (package.sh → build-plugin-dist.mjs
// --verify-closure). orchestration/SPEC-plugin-lifecycle-single-bundle-2026-09-02.md:139 declares
// marketplace the PRIMARY publish channel, so the guarded channel was the secondary one.
//
// Three layers, all against the REAL code (no re-implementation of the predicate in test code):
//   1. AC3 red/green/restore at the gate level — `verifyDistClosureDir` + the `--verify-closure-dir`
//      CLI, on a fixture tree. The mutation is the Contract's own control: delete a `dist/<name>.js`
//      the tree references ⇒ red (exit 1 + the name listed); restore ⇒ green.
//   2. AC2: the REAL publish-dist-branch.sh, run end-to-end in a disposable stub repo, must ABORT —
//      non-zero exit, no orphan commit, no branch — when the tree it is about to commit lost a
//      referenced bundle. The mutation is injected by a PATH shim that acts ONLY on the gate
//      invocation (the build/rewrite/commit steps stay genuine). A warn-and-continue gate would pass
//      step 1 and fail this one, which is why the abort is asserted behaviorally rather than by
//      grepping the script for `exit`.
//   3. The prose filter is pinned: an unfiltered artifact scan reports `X.js` (a doc placeholder in
//      plugin/scripts/quay-init.sh with no backing .ts) — measured on the real tree 2026-09-15, see
//      scanPublishTreeReferences' docstring. This test keeps the filtered/unfiltered distinction
//      from silently collapsing.
//
// Run: scripts/test.sh plugin/test/publish-dist-branch-closure-gate.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
import { verifyDistClosureDir, scanPublishTreeReferences } from "../../packages/quay/scripts/build-plugin-dist.mjs";
import { stripComments } from "../scripts/source-text-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(pluginDir, "..");
const PUBLISH_SCRIPT = path.join(pluginDir, "scripts", "publish-dist-branch.sh");
const BUILD_PLUGIN_DIST = path.join(repoRoot, "packages", "quay", "scripts", "build-plugin-dist.mjs");
const NODE_MODULES = path.join(repoRoot, "node_modules");
const CODEX_MCP_SYNC = path.join(pluginDir, "scripts", "codex-mcp-sync.sh");

function writeFile(p, content, mode) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content, mode === undefined ? undefined : { mode });
}

function git(cwd, ...args) {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  }).trim();
}

/** Run the gate CLI. Returns { status, stdout, stderr } (never throws on a non-zero gate). */
function runGateCli(publishRoot, sourcePluginRoot) {
  const args = ["--experimental-strip-types", BUILD_PLUGIN_DIST, "--verify-closure-dir", publishRoot];
  if (sourcePluginRoot) args.push(sourcePluginRoot);
  return spawnSync(process.execPath, args, { encoding: "utf8" });
}

// ── layer 1: the gate itself, red/green/restore (AC3) ───────────────────────────────────────────────

/** A minimal assembled-tree shape: one real script `alpha-tool`, shipped as a bundle and referenced
 *  by a carrier in the rewritten form the publish step produces. */
function makeFixtureTree(tag) {
  const root = makeTmpDir(tag);
  writeFile(
    path.join(root, "scripts", "alpha-tool.ts"),
    'export function main(): void {\n  console.log("alpha-tool");\n}\n'
  );
  writeFile(
    path.join(root, "skills", "demo", "SKILL.md"),
    "# demo\n\nRun: `node ${CLAUDE_PLUGIN_ROOT}/scripts/dist/alpha-tool.js`\n"
  );
  writeFile(path.join(root, "scripts", "dist", "alpha-tool.js"), "// bundled alpha-tool\n");
  return root;
}

test("AC3: a dist bundle the tree references but does not carry is RED; restore is GREEN", () => {
  const root = makeFixtureTree("ac263-fixture-");
  const bundle = path.join(root, "scripts", "dist", "alpha-tool.js");

  // green side — present ⇒ no missing, CLI exit 0
  const green = verifyDistClosureDir(root, root);
  assert.deepEqual(green.missing, [], "a carried bundle must not be reported missing");
  assert.deepEqual(green.required, ["alpha-tool"], "the required set must come from the real tree");
  const greenCli = runGateCli(root, root);
  assert.equal(greenCli.status, 0, `gate must be green: ${greenCli.stderr}`);
  assert.match(greenCli.stdout, /dist-closure gate OK \(directory\): 1 referenced dist bundles/);
  // the ARTIFACT-side reading alone (no source root ⇒ no entry derivation) must reach the same
  // requirement — that is the "another reading for the directory form" half of AC1, and it is what
  // makes the gate independent of a source tree that happens to be present.
  assert.deepEqual(verifyDistClosureDir(root).required, ["alpha-tool"]);

  // red side — the Contract's mutation: delete a referenced dist bundle
  fs.rmSync(bundle);
  const red = verifyDistClosureDir(root, root);
  assert.deepEqual(red.missing, ["alpha-tool"], "the deleted bundle must be reported missing");
  assert.deepEqual(
    verifyDistClosureDir(root).missing,
    ["alpha-tool"],
    "the artifact-side reading alone must catch the Contract's mutation"
  );
  const redCli = runGateCli(root, root);
  assert.equal(redCli.status, 1, "a gate that cannot take the value false is a false assurance");
  assert.match(redCli.stderr, /dist-closure gate FAILED/);
  assert.match(redCli.stderr, /- alpha-tool\.js/);

  // restore ⇒ green again (both sides, not just one hand-run)
  writeFile(bundle, "// bundled alpha-tool\n");
  assert.deepEqual(verifyDistClosureDir(root, root).missing, []);
  assert.equal(runGateCli(root, root).status, 0);
});

test("AC1/AC3: a rebuilt-but-unreferenced bundle is NOT a closure requirement (the predicate is references, not a file count)", () => {
  const root = makeFixtureTree("ac263-unref-");
  // A bundle nothing references: its absence changes no reading, its presence requires no reference.
  writeFile(path.join(root, "scripts", "dist", "orphan-tool.js"), "// nobody references me\n");
  assert.deepEqual(verifyDistClosureDir(root, root).missing, []);
  fs.rmSync(path.join(root, "scripts", "dist", "orphan-tool.js"));
  assert.deepEqual(verifyDistClosureDir(root, root).missing, []);
  // …while a reference to a name no real plugin script backs is PROSE, not closure (the measured
  // `X.js` case): it must not be reported missing, or the primary publish channel fails on a doc
  // placeholder. Spelling mirrors the real carrier (plugin/scripts/quay-init.sh:1913).
  writeFile(path.join(root, "scripts", "dist", "alpha-tool.js"), "// bundled alpha-tool\n");
  writeFile(
    path.join(root, "skills", "demo", "PLACEHOLDER.md"),
    "# placeholder\n\nthe rewritten form resolves as `$ws/plugin/scripts/dist/X.js`\n"
  );
  assert.equal(scanPublishTreeReferences(root, undefined).has("X"), true, "unfiltered scan sees it");
  assert.deepEqual(verifyDistClosureDir(root, root).missing, [], "filtered by the source's real .ts");
});

// ── layer 2: the real publish script must ABORT (AC2) ───────────────────────────────────────────────

/** The version-stamp inputs the REAL publish script reads before it reaches the gate under test.
 *  Same discipline as the script/bundler copies above: the generator's own entry and source modules
 *  are copied from the repo (a fixture copy would stop testing what ships), while the CARRIERS are
 *  minimal synthetic files — synthetic like the rest of the stub (alpha-tool, SKILL.md), and
 *  deliberately so: a real plugin/README.md or marketplace.json copied in would reference
 *  `dist/<name>.js` bundles this stub does not carry, so the closure gate would end up judging the
 *  copy's prose instead of the stub's closure. The stamp WRITES the version it derives from `VERSION`
 *  + the stub's git state, so any value parseable at each carrier's anchor is a valid starting point;
 *  the anchors are the ones scripts/version-carriers.ts requires (`"version": "…"` JSON fields, a
 *  `quay plugin v<semver>` README line, a bare semver in VERSION).
 *
 *  The four carrier paths are the `plugin/`-prefixed members of the shared carrier table, which is
 *  what `buildCarriers('plugin')` projects into an assembled tree by dropping that prefix — mirrored
 *  here under `plugin/` because the script rsyncs `<stub>/plugin/` to the assembled tree's root.
 *  ⛔ NOT here any more: `plugin/.claude-plugin/marketplace.json`. Its `plugins[].version` left the
 *  carrier table on 2026-09-20 (gap-version-marketplace-omit-and-spec-amendment) once real installs
 *  showed the CLI never reads it, so a stub entry for it would be a synthetic file the generator no
 *  longer touches — i.e. the stub would no longer mirror what ships. */
function addVersionStampInputs(root) {
  for (const rel of [
    "scripts/stamp-version.mjs",
    "scripts/stamp-version.ts",
    "scripts/version-carriers.ts",
    "scripts/resolve-version.ts",
    "VERSION",
  ]) {
    writeFile(path.join(root, rel), fs.readFileSync(path.join(repoRoot, rel)));
  }
  const carriers = {
    "plugin/VERSION": "0.0.0\n",
    "plugin/.claude-plugin/plugin.json": JSON.stringify({ name: "quay", version: "0.0.0" }, null, 2) + "\n",
    "plugin/vendor/quay/package.json": JSON.stringify({ name: "quay", version: "0.0.0" }, null, 2) + "\n",
    "plugin/README.md": "quay plugin v0.0.0 — stub\n",
  };
  for (const [rel, body] of Object.entries(carriers)) writeFile(path.join(root, rel), body);
}

/** The bundle-tree consistency gate the REAL publish script runs in the SAME fail-closed stamp
 *  chain (publish-dist-branch.sh:251): `version-consistency-check.mjs --stamp-bundle-tree` and
 *  `--bundle-tree`, chained after stamp-version with `&&`. Its runner + entry must be copied from
 *  the repo (same discipline as the stamp inputs above); its transitive deps (resolve-version.ts,
 *  version-carriers.ts) are already carried by addVersionStampInputs. Before the stamp chain went
 *  fail-closed (gap-codex-mcp-sync-installs-stale-dist-from-detached-worktree), a missing module
 *  here was a swallowed non-final `&&` failure (set -e exempts it) and the baseline publish
 *  "succeeded" while silently skipping BOTH bundle-tree gates — the stub, not the script, was
 *  incomplete. */
function addVersionConsistencyCheckInputs(root) {
  for (const rel of [
    "scripts/version-consistency-check.mjs",
    "scripts/version-consistency-check.ts",
  ]) {
    writeFile(path.join(root, rel), fs.readFileSync(path.join(repoRoot, rel)));
  }
}

/** The marketplace-name stamp the REAL publish script runs right after its rsync (2026-09-23): the
 *  stamp entry is copied from the repo (same discipline as the version stamp above), the two
 *  marketplaces are minimal synthetic ones in the SHAPE the repo ships — plugin/ named `quay-dev`
 *  (source form, the dogfood slot), the repo root named `quay` (the release channel the stamp reads). */
function addMarketplaceNameStampInputs(root) {
  writeFile(
    path.join(root, "scripts", "stamp-marketplace-name.mjs"),
    fs.readFileSync(path.join(repoRoot, "scripts", "stamp-marketplace-name.mjs"))
  );
  writeFile(
    path.join(root, ".claude-plugin", "marketplace.json"),
    JSON.stringify({ name: "quay", plugins: [{ name: "quay", source: { source: "github", repo: "x/quay", ref: "dist-plugin" } }] }, null, 2) + "\n"
  );
  writeFile(
    path.join(root, "plugin", ".claude-plugin", "marketplace.json"),
    JSON.stringify({ name: "quay-dev", plugins: [{ name: "quay", source: "." }] }, null, 2) + "\n"
  );
}

/** The Codex publish surface the REAL publish script still verifies fail-closed (gap-codex-plugin-
 *  surface-not-installable, successor to gap-publish-dist-branch-does-not-ship-codex-plugin-surface;
 *  layout + args fixed by gap-codex-plugin-mcp-json-nested-in-wrong-level; SOURCE split by
 *  gap-codex-mcp-json-source-collides-with-claude-project-config; artifact-root ownership restored by
 *  gap-codex-mcp-json-overwrites-claude-plugin-mcp-json). The stub carries a minimal synthetic pair in
 *  the SHAPE the repo ships — `.codex-plugin/plugin.json` with `mcpServers` as a PATH STRING
 *  (`"./.mcp.json"`), and the codex `.mcp.json` SOURCE INSIDE `.codex-plugin/` (not the repo root,
 *  which is Claude Code's project config) declaring the quay stdio server against the stable
 *  version-independent path `~/.local/share/quay/quay.js`. The script requires both present and
 *  non-empty; it rsyncs `.codex-plugin/` excluding `.mcp.json` (the artifact's `.codex-plugin/`
 *  carries ONLY `plugin.json`) and does NOT copy that source to the artifact root, so the stub pair's
 *  content does not affect the closure gate under test. */
function addCodexPluginSurfaceInput(root) {
  writeFile(
    path.join(root, ".codex-plugin", "plugin.json"),
    JSON.stringify({ name: "quay", version: "0.0.0", mcpServers: "./.mcp.json" }, null, 2) + "\n"
  );
  writeFile(
    path.join(root, ".codex-plugin", ".mcp.json"),
    JSON.stringify({ mcpServers: { quay: { command: "node", args: ["~/.local/share/quay/quay.js", "mcp"] } } }, null, 2) + "\n"
  );
}

/** The four-skill Codex copy into `.codex-plugin/skills/` is GONE (task
 *  gap-codex-skills-pack-parity-and-install-loop, human 2026-12-03): codex never reads that
 *  directory, so the stub no longer needs any codex-specific skills at all. The Codex package is
 *  assembled by `plugin/scripts/codex-plugin-package.ts` only under `--install-codex`, which this
 *  file's publish runs never pass. ⛔ The artifact's `skills/` surface must stay the one
 *  `makeStubRepo` already writes (`demo`, which is a REAL carrier naming alpha-tool.ts — overwriting
 *  it would drop a bundled entrypoint and change the closure reading). */

/** The Claude Code plugin-level `.mcp.json` the REAL publish script ships at the artifact root — the
 *  repo's `plugin/.mcp.json`, rsynced by the main `plugin/` step, carrying the top-level `{"quay": …}`
 *  shape with `${CLAUDE_PLUGIN_ROOT}`. The stub carries it so the assertion below can pin that the
 *  codex `~` template does NOT overwrite it (gap-codex-mcp-json-overwrites-claude-plugin-mcp-json). */
function addClaudeCodePluginMcpInput(root) {
  writeFile(
    path.join(root, "plugin", ".mcp.json"),
    JSON.stringify(
      { quay: { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/vendor/quay/dist/quay.js", "mcp"], env: {} } },
      null,
      2,
    ) + "\n"
  );
}

const REL_IMPORT_RE = /(?:from\s*|import\s*\(\s*)(["'])(\.{1,2}\/[^"']+)\1/g;

/** The transitive RELATIVE-import closure of a repo-relative module, derived from the source rather
 *  than hand-listed — the same walker shape as precommit-guard.test.mjs's `guardClosure`, for the
 *  same reason (硬规则 5b: a hand-list is a SECOND copy of a set the imports already define, so it
 *  drifts invisibly — the ENTRY still resolves and only a deeper dep goes missing, as a module-load
 *  error inside the thing under test). An unresolvable relative import THROWS rather than being
 *  skipped (硬规则 3b: a silently-short closure is indistinguishable from a complete one).
 *
 *  ⛔ Scanned over `stripComments` output, not raw text (硬规则 2: a mention is not a hit). The
 *  closure includes `source-text-lib.ts`, whose own JSDoc spells a specifier as prose
 *  (`from "./x.ts"`) — matching raw text walked straight into that mention, resolved it
 *  against the real tree, and threw on a file the module never imports. Reusing the repo's ONE
 *  comment definition (硬规则 5b) beats a line-anchoring heuristic: it also keeps multi-line
 *  `import { … } from "./x.ts"` reachable, which a `^import` anchor would silently drop. String
 *  literals are deliberately NOT masked by that helper — a specifier IS one. */
function repoRelativeImportClosure(entryRel) {
  const seen = new Set();
  const queue = [path.normalize(entryRel)];
  while (queue.length > 0) {
    const rel = path.normalize(queue.shift());
    if (seen.has(rel)) continue;
    seen.add(rel);
    const src = stripComments(fs.readFileSync(path.join(repoRoot, rel), "utf8")); // a listed dep that is absent is a hard error
    for (const m of src.matchAll(REL_IMPORT_RE)) {
      const dep = path.normalize(path.join(path.dirname(rel), m[2]));
      if (!fs.existsSync(path.join(repoRoot, dep))) {
        throw new Error(`${rel} imports "${m[2]}" which does not resolve under ${repoRoot}`);
      }
      queue.push(dep);
    }
  }
  return [...seen];
}

/** The shipped-set rule module + its transitive imports + the rule TEXT it parses, copied into the
 *  stub from the repo (same discipline as the stamp inputs above: a fixture copy would stop testing
 *  what ships).
 *
 *  ⛔ Why the stub needs this at all: `publish-dist-branch.sh` reads its exclusion list by SPAWNING
 *  `plugin/scripts/shipped-set-rules.ts --print-rsync-excludes --rules plugin/shipped-set-rules.txt`
 *  (gap-shipped-plugin-tree-excludes-dev-only-content-and-has-a-shrink-only-size-ratchet). That is a
 *  REAL call into the REAL module, so the stub must carry what the call reads. Measured 2026-10-07 on
 *  this branch's first fan-in run: without it the BASELINE publish died with `Cannot find module
 *  '<stub>/plugin/scripts/shipped-set-rules.ts'`, so the green half of AC2 failed and the closure
 *  gate this test exists for was never reached — the stub, not the script, was incomplete (the same
 *  shape as the stamp-version note above).
 *
 *  BOTH halves are load-bearing, and they fail the same way: the module is spawned by path, and
 *  `--rules` points at the file it parses — a rule file that read as empty makes the script abort by
 *  its own design (`--print-rsync-excludes` is fail-closed on zero rules, because an empty exclusion
 *  list would silently restore the full-tree rsync the rules exist to prevent). */
function addShippedSetRuleInputs(root) {
  const files = repoRelativeImportClosure(path.join("plugin", "scripts", "shipped-set-rules.ts"));
  // A closure of size 1 means the walker itself broke, not that the module lost its deps (硬规则 4
  // 推论二: a zero/one-count reading is an instrument fault, not a clean result).
  assert.ok(files.length > 1, `shipped-set-rules closure walker found ${files.length} file(s) — walker is broken`);
  for (const rel of files) writeFile(path.join(root, rel), fs.readFileSync(path.join(repoRoot, rel)));
  const rulesRel = path.join("plugin", "shipped-set-rules.txt");
  writeFile(path.join(root, rulesRel), fs.readFileSync(path.join(repoRoot, rulesRel)));
}

/** The runtime-reachable shell module + its transitive imports, copied into the stub from the repo —
 *  the exact sibling of `addShippedSetRuleInputs` above, added when `publish-dist-branch.sh` began
 *  SPAWNING `plugin/scripts/shipped-shell-reachability.ts --print-excludes` to prune the `.sh` no
 *  runtime surface reaches (tasks/gap-shipped-shell-limited-to-runtime-reachable-set-and-delivery-
 *  verify-tools-leave-the-artifact). It is a REAL call into the REAL module, so the stub must carry
 *  it: without this the baseline publish died with `Cannot find module '<stub>/plugin/scripts/
 *  shipped-shell-reachability.ts'` (measured 2026-10-07 on this branch's first fan-in run) and the
 *  closure gate this test exists for was never reached — the stub, not the script, was incomplete.
 *
 *  The module's rule file is already carried by `addShippedSetRuleInputs` (it reads the SAME
 *  `plugin/shipped-set-rules.txt`), and the catalog is copied BOTH as the module's own root input and
 *  because the module is fail-closed on it: an unreadable catalog means the instrument root would be
 *  silently empty, which it reports as NOT-EVALUATED (exit 2) rather than pruning nothing. */
function addShippedShellReachabilityInputs(root) {
  const files = repoRelativeImportClosure(path.join("plugin", "scripts", "shipped-shell-reachability.ts"));
  assert.ok(files.length > 1, `shipped-shell-reachability closure walker found ${files.length} file(s) — walker is broken`);
  for (const rel of files) writeFile(path.join(root, rel), fs.readFileSync(path.join(repoRoot, rel)));
  const catalogRel = path.join("plugin", "scripts", "capability-catalog-declarations.json");
  writeFile(path.join(root, catalogRel), fs.readFileSync(path.join(repoRoot, catalogRel)));
}

/** A disposable stub repo holding the REAL publish script + the REAL bundler, with one bundleable
 *  script referenced by one carrier — small enough to assemble in seconds, structurally the same
 *  shape the real repo hands the script (plugin/ + packages/quay/scripts + vendor bundle).
 *
 *  ⛔ The shape it must reproduce grew by one step in gap-version-stamp-generator-and-build-wiring:
 *  the script now stamps the assembled tree's version (chained onto the SAME `--rewrite` line, so it
 *  cannot be separated from it) by calling `<repo>/scripts/stamp-version.mjs --mode build`. That is a
 *  REAL call into the REAL generator, so the stub has to carry what the generator reads — the entry,
 *  its source modules, `VERSION`, and the five build carriers. Measured before this was added
 *  (2026-09-20): the green-baseline run died with `Cannot find module '<stub>/scripts/stamp-version.mjs'`
 *  — i.e. the stub, not the script, was incomplete, and the gate this test is about never ran. */
function makeStubRepo(tag) {
  const root = makeTmpDir(tag);
  // esbuild is resolved by walking up from the bundler's own location ⇒ the stub needs node_modules.
  fs.symlinkSync(NODE_MODULES, path.join(root, "node_modules"), "dir");
  writeFile(path.join(root, "README.md"), "stub\n");
  // the REAL script and the REAL bundler — a copy of a fixture would stop testing what ships
  writeFile(path.join(root, "plugin", "scripts", "publish-dist-branch.sh"), fs.readFileSync(PUBLISH_SCRIPT));
  writeFile(
    path.join(root, "packages", "quay", "scripts", "build-plugin-dist.mjs"),
    fs.readFileSync(BUILD_PLUGIN_DIST)
  );
  writeFile(path.join(root, "plugin", "scripts", "alpha-tool.ts"), 'export const alpha = 1;\n');
  // the raw-shipped registry the strip step must preserve (publish-dist-branch.sh's sanity check)
  writeFile(path.join(root, "plugin", "scripts", "runner-static-gate.ts"), "export const registry = 1;\n");
  // the strip step finds over both script dirs ⇒ gate-scripts must exist even when empty
  writeFile(path.join(root, "plugin", "gate-scripts", ".keep"), "");
  writeFile(
    path.join(root, "plugin", "skills", "demo", "SKILL.md"),
    "# demo\n\nRun: `node --experimental-strip-types plugin/scripts/alpha-tool.ts`\n"
  );
  // The js-carrier anchor gate (build-plugin-dist.mjs --rewrite → assertJsCarrierAnchorsInert)
  // scans skills/loop/probes/agents/workflows for `.js` carriers and refuses NOT-EVALUATED on
  // zero (硬规则 3b) — the real tree always ships plugin/workflows/*.js, so the stub must carry
  // ≥1 inert `.js` carrier or the now-fail-closed stamp chain (publish-dist-branch.sh:251) aborts
  // the baseline publish here. Inert means no `${CLAUDE_PLUGIN_ROOT}` anchor (the gate's subject)
  // and no `scripts/dist/*.js` reference (so the closure gate's required-count stays 2).
  writeFile(
    path.join(root, "plugin", "workflows", "demo.js"),
    "// stub workflow carrier — inert: no dist/*.js reference, no plugin-root anchor\n"
  );
  // The bundle-tree gate (version-consistency-check --stamp-bundle-tree/--bundle-tree, now reached
  // because the stamp chain is fail-closed) requires the Core bundle to carry the esbuild-inlined
  // `package_default` object with a `version` field — the stub's minimal bundle must carry it, or
  // `restampEmbeddedVersion` throws "no inlined package_default.version token" and the publish aborts.
  writeFile(
    path.join(root, "plugin", "vendor", "quay", "dist", "quay.js"),
    "package_default = { name: \"quay\", version: \"0.0.0\" };\n"
  );
  addVersionStampInputs(root);
  addVersionConsistencyCheckInputs(root);
  addMarketplaceNameStampInputs(root);
  addCodexPluginSurfaceInput(root);
  addClaudeCodePluginMcpInput(root);
  addShippedSetRuleInputs(root);
  addShippedShellReachabilityInputs(root);
  git(root, "init", "-q", "-b", "master");
  git(root, "add", "-A");
  git(root, "-c", "user.name=ac263", "-c", "user.email=ac263@test.invalid", "commit", "-q", "-m", "stub");
  return root;
}

/** A `node` shim that removes one bundle from the assembled tree at the gate invocation only, then
 *  execs the real node — so the publish run itself is unmodified and the mutation is exactly the
 *  Contract's control ("从待发布树里删掉一个被引用的 scripts/dist/*.js"). */
function makeMutationShim(tag, dropName) {
  const dir = makeTmpDir(tag);
  writeFile(
    path.join(dir, "node"),
    [
      "#!/usr/bin/env bash",
      "prev=''",
      'for a in "$@"; do',
      '  if [ "$prev" = "--verify-closure-dir" ]; then',
      `    rm -f "$a/scripts/dist/${dropName}.js"`,
      '    echo "[ac263-shim] MUTATION: removed scripts/dist/' + `${dropName}.js before the gate"`,
      "  fi",
      '  prev="$a"',
      "done",
      `exec "${process.execPath}" "$@"`,
      "",
    ].join("\n"),
    0o755
  );
  return dir;
}

function runPublish(stubRoot, branch, shimDir) {
  const env = { ...process.env };
  if (shimDir) env.PATH = `${shimDir}:${env.PATH}`;
  return spawnSync("bash", [path.join(stubRoot, "plugin", "scripts", "publish-dist-branch.sh"), "--no-build", "--branch", branch], {
    cwd: stubRoot,
    encoding: "utf8",
    env,
  });
}

test("AC2: the real publish script exits non-zero and commits nothing when a referenced bundle is absent", () => {
  const stub = makeStubRepo("ac263-stub-");
  const branch = "probe-dist";

  // green baseline: the same script, the same tree, no mutation
  const ok = runPublish(stub, branch, undefined);
  assert.equal(ok.status, 0, `baseline publish must succeed:\n${ok.stdout}\n${ok.stderr}`);
  // TWO, not one: the stub now carries `shipped-set-rules.ts` and its import closure (see
  // addShippedSetRuleInputs), and `gate-script-base.ts` — one of those deps — is in the bundler's
  // QUAY_INIT_EXPLICIT table, so it is a derived entry the moment it EXISTS in `plugin/scripts/`.
  // The count is a property of the STUB's file set, not of the gate (the gate's own predicate is
  // pinned by the AC1/AC3 fixture above, which still reads 1); what this line pins is that the gate
  // ran on the green tree and reported the real number rather than an empty required-set.
  assert.match(ok.stdout, /dist-closure gate OK \(directory\): 2 referenced dist bundles/);
  assert.match(ok.stdout, /orphan commit ready/);
  assert.equal(git(stub, "branch", "--list", branch).length > 0, true, "green run must create the branch");
  // the PUBLISHED tree carries the release channel's marketplace name, not plugin/'s source-form
  // `quay-dev` (read from the committed orphan branch — what a consumer or release.yml would fetch)
  const published = JSON.parse(git(stub, "show", `${branch}:.claude-plugin/marketplace.json`));
  assert.equal(published.name, "quay", "publish-dist-branch.sh must stamp the release marketplace name onto the published tree");
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(stub, "plugin", ".claude-plugin", "marketplace.json"), "utf8")).name,
    "quay-dev",
    "the stamp must act on the assembled COPY, never on the source plugin/"
  );
  // The assembled CODEX surface (gap-codex-mcp-json-overwrites-claude-plugin-mcp-json, narrowed by
  // gap-codex-skills-pack-parity-and-install-loop 2026-12-03): the artifact's `.codex-plugin/`
  // carries ONLY `plugin.json` — the source `.mcp.json` is excluded from the rsync (the artifact
  // root `.mcp.json` stays Claude Code's plugin-level config) AND the dead `.codex-plugin/skills/`
  // directory is no longer assembled (codex never reads it; the Codex package is built separately
  // under --install-codex). Reading from the committed orphan branch — the exact artifact a
  // consumer fetches.
  const publishedCodexEntries = git(stub, "ls-tree", "--name-only", `${branch}:.codex-plugin`).split("\n").filter(Boolean);
  assert.deepEqual(
    publishedCodexEntries,
    ["plugin.json"],
    ".codex-plugin/ in the assembled artifact must carry ONLY plugin.json (no nested .mcp.json, no dead skills/ surface)"
  );
  const publishedRootMcp = JSON.parse(git(stub, "show", `${branch}:.mcp.json`));
  assert.equal(
    publishedRootMcp.quay?.args?.[0],
    "${CLAUDE_PLUGIN_ROOT}/vendor/quay/dist/quay.js",
    "the artifact-root .mcp.json must be Claude Code's plugin-level config (${CLAUDE_PLUGIN_ROOT}), never the codex `~` template"
  );
  assert.equal(
    publishedRootMcp.mcpServers?.quay?.args?.[0],
    undefined,
    "the artifact-root .mcp.json must carry NO codex mcpServers.quay (~ template) — that source stays in .codex-plugin/.mcp.json"
  );
  git(stub, "branch", "-D", branch);

  // red: one referenced bundle removed from the tree the gate reads
  const shim = makeMutationShim("ac263-shim-", "alpha-tool");
  const red = runPublish(stub, branch, shim);
  const out = `${red.stdout}\n${red.stderr}`;
  assert.notEqual(red.status, 0, "the gate must abort the publish, not warn");
  assert.match(out, /dist-closure gate FAILED/);
  assert.match(out, /- alpha-tool\.js/);
  assert.ok(!/orphan commit ready/.test(out), "no commit may be created after a failed gate");
  assert.equal(
    git(stub, "branch", "--list", branch),
    "",
    "a failed gate must leave no branch behind (the later commit/push steps must not have run)"
  );
});

// ── CODEX-MCP-SYNC INSTALL SOURCE (gap-codex-mcp-sync-installs-stale-main-checkout-dist) ──────────
// The publish flow's post-push sync used to run `codex-mcp-sync.sh --install-only` with no explicit
// source, so the script walked up from the CALLING checkout's plugin/scripts and installed that
// checkout's `plugin/vendor/quay/dist/quay.js` — which can be a stale generated mirror (the walk-up
// default is exactly the regression this task closes). The fix pins the install SOURCE to the
// freshly-assembled artifact via `--dist-root "$WORK"`.

/** A synthetic dist tree in the shape the sync script reads: core bundle + native provider + the
 *  provider manifest + the kernel anchor, with a real COPY of codex-mcp-sync.sh (so the walk-up
 *  default resolves against THIS tree). The dist body is a marker so the test judges WHICH tree was
 *  installed from. The manifest is required by codex-mcp-sync.sh's fail-closed precheck since
 *  gap-codex-mcp-sync-omits-provider-yml-stable-install (provider.yml travels with the native
 *  bundle). */
function writeCodexSyncTree(root, distMarker) {
  writeFile(path.join(root, "vendor", "quay", "dist", "quay.js"), distMarker);
  writeFile(path.join(root, "vendor", "quay-native", "dist", "quay-native.js"), `${distMarker}-native`);
  writeFile(path.join(root, "vendor", "quay-native", "provider.yml"), `${distMarker}-manifest`);
  writeFile(path.join(root, "scripts", "dist", "driver-runtime.js"), `${distMarker}-kernel`);
  writeFile(path.join(root, "plugin", "scripts", "codex-mcp-sync.sh"), fs.readFileSync(CODEX_MCP_SYNC));
  return root;
}

test("AC1: publish-dist-branch.sh passes --dist-root \"$WORK\" on its post-push sync call (position)", () => {
  const src = fs.readFileSync(PUBLISH_SCRIPT, "utf8");
  assert.match(
    src,
    /codex-mcp-sync\.sh"\s+--install-only\s+--dist-root\s+"\$WORK"/,
    "the post-push sync must install the dist from the assembled artifact root ($WORK), not the walk-up default",
  );
});

test("AC1/AC3: codex-mcp-sync.sh --dist-root installs the named tree; the walk-up default installs the source tree (reverse control)", () => {
  const tmp = makeTmpDir("codex-sync-dist-root-");
  try {
    // The "stale source" tree carries the script, so the walk-up default resolves to it — the exact
    // old-behavior shape. The "built artifact" tree is what publish-dist-branch.sh now passes.
    const stale = writeCodexSyncTree(path.join(tmp, "stale-source"), "STALE-DIST");
    const built = writeCodexSyncTree(path.join(tmp, "built-artifact"), "BUILT-DIST");
    const staleScript = path.join(stale, "plugin", "scripts", "codex-mcp-sync.sh");

    const withDistRoot = spawnSync("bash", [staleScript, "--install-only", "--dist-root", built], {
      encoding: "utf8",
      env: { ...process.env, HOME: path.join(tmp, "home-built") },
    });
    assert.equal(
      withDistRoot.status,
      0,
      `--dist-root run must succeed:\n${withDistRoot.stdout}\n${withDistRoot.stderr}`,
    );
    assert.equal(
      fs.readFileSync(path.join(tmp, "home-built", ".local", "share", "quay", "quay.js"), "utf8"),
      "BUILT-DIST",
      "--dist-root must install the built artifact's dist, not the source tree's",
    );

    const withoutDistRoot = spawnSync("bash", [staleScript, "--install-only"], {
      encoding: "utf8",
      env: { ...process.env, HOME: path.join(tmp, "home-stale") },
    });
    assert.equal(
      withoutDistRoot.status,
      0,
      `walk-up default run must succeed:\n${withoutDistRoot.stdout}\n${withoutDistRoot.stderr}`,
    );
    assert.equal(
      fs.readFileSync(path.join(tmp, "home-stale", ".local", "share", "quay", "quay.js"), "utf8"),
      "STALE-DIST",
      "without --dist-root the walk-up default installs the source tree's (stale) dist — the regression this task closes",
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── THE CODEX INSTALL FLAG (task gap-codex-skills-pack-parity-and-install-loop) ──────────────────
// AC7's BEHAVIOURAL control, next to the stub that makes a real publish runnable: a `--push` publish
// WITHOUT `--install-codex` must never write a Codex home. The package build + install are gated on
// the flag, and CI never passes it, because a publisher's job is to publish, not to mutate a
// developer machine (or a runner's $HOME). The control is built so a "the script never got there"
// green is impossible: the same run must PROVE it reached the post-push stage by syncing the stable
// dist into the temp HOME's `~/.local/share/quay/` — and `.codex` must still be absent.

test("AC7: a --push publish WITHOUT --install-codex reaches the post-push sync and writes NO ~/.codex", () => {
  const stub = makeStubRepo("codex-install-flag-stub-");
  const bare = makeTmpDir("codex-install-flag-remote-");
  const home = makeTmpDir("codex-install-flag-home-");
  const branch = "probe-push";
  const init = spawnSync("git", ["init", "--bare", "-q", bare], { encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  git(stub, "remote", "add", "origin", bare);
  // The post-push stable-dist sync is not what this control judges (it has its own tests); this stub
  // stand-in only has to PROVE the publish reached that step, so "no ~/.codex" cannot be a vacuous
  // green from the script having died earlier.
  writeFile(
    path.join(stub, "plugin", "scripts", "codex-mcp-sync.sh"),
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      'mkdir -p "$HOME/.local/share/quay"',
      'printf "stub-dist\\n" > "$HOME/.local/share/quay/quay.js"',
      "",
    ].join("\n"),
    0o755,
  );

  const res = spawnSync(
    "bash",
    [path.join(stub, "plugin", "scripts", "publish-dist-branch.sh"), "--no-build", "--branch", branch, "--push"],
    {
      cwd: stub,
      encoding: "utf8",
      env: { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    },
  );
  assert.equal(res.status, 0, `the publish must succeed:\n${res.stdout}\n${res.stderr}`);
  // Positive half: the run really reached the post-push sync (otherwise "no .codex" is vacuous).
  assert.ok(
    fs.existsSync(path.join(home, ".local", "share", "quay", "quay.js")),
    "the post-push codex-mcp-sync step must have run (proves the publish ran past the push)"
  );
  // Negative half: no Codex plugin surface was touched.
  assert.equal(
    fs.existsSync(path.join(home, ".codex")),
    false,
    "a --push publish without --install-codex must never write a Codex home (AC7 negative control)"
  );
  // The branch really was pushed (the run is not a no-op).
  const pushed = spawnSync("git", ["-C", bare, "rev-parse", "--verify", `refs/heads/${branch}`], { encoding: "utf8" });
  assert.equal(pushed.status, 0, `the orphan branch must exist on the remote: ${pushed.stderr}`);
});
