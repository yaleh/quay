// @test-group product
// codex-plugin-package.test.mjs — the guard for the Codex plugin PACKAGE + INSTALL loop
// (tasks/gap-codex-skills-pack-parity-and-install-loop, human 2026-12-03).
//
// The defect this file pins: codex resolves a plugin's skills from the PACKAGE ROOT `skills/`
// (via `.codex-plugin/plugin.json`'s `"skills"` field) and NEVER from `.codex-plugin/skills/`, so
// the publish flow's four-skill copy into that directory was a DEAD surface — every Codex install
// stayed on a frozen 4-skill generation, and nothing in the repo could reproduce the hand-assembled
// `~/.codex/quay-marketplace/plugins/quay` package.
//
// Every assertion here is a real reading, not a re-implementation of the predicate:
//   AC1  `codex-plugin-package.ts build` assembles a package root from an assembled artifact: its
//        `skills/` is EXACTLY the `plugin/hosts.json` portable set (package names), and it is the
//        ONE declaration — `plugin/codex-skills.json`, the second source this task deleted, must not
//        come back. `.codex-plugin/plugin.json` declares `"skills": "./skills/"`, and the codex-form
//        `.mcp.json` is present at the package root AND in `.codex-plugin/` (command node / stable
//        dist args[0] / no cwd).
//   AC2  installed into an ISOLATED CODEX_HOME, `codex debug prompt-input` renders
//        `quay:execute`/`quay:loop-driver`/`quay:drivers`; delete one of them from the package root
//        and BOTH readings flip — the offline `verify` exits 1 naming it, and the live prompt-input
//        no longer renders it.
//   AC3  `codex plugin list` reports the assembled artifact's version, the installed cache root's
//        `skills/` equals the include set, and `codex mcp list` carries quay.
//   AC5  a skill placed ONLY under `.codex-plugin/skills/` is invisible to codex (the dead-surface
//        regression cannot come back unnoticed).
//   AC6  the excluded skills (cold-start / manager / routines) are absent from the package root, and
//        a declaration that adds one to `include` reds WITH the exclusion reason.
//   AC7  `publish-dist-branch.sh` installs only under `--install-codex`, and CI never passes it.
//        (The behavioural `--push`-without-flag control was carried by
//        publish-dist-branch-closure-gate.test.mjs until develop's 2026-12-06
//        "remove build verification from automated test paths" commit deleted that whole
//        build-running file family; the positional control below survives HERE, in the file that
//        never builds. The behavioural reading itself was taken against a real publish on
//        2026-12-04 and is recorded in the task's AC7 evidence.)
//
// Run: scripts/test.sh plugin/test/codex-plugin-package.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";
// ⛔ No shared-build import: this test NEVER builds. develop's 2026-12-06 "remove build
// verification from automated test paths" commit deleted the build-running test family because a
// complete publish build inside an automated test process is both against the architecture (builds
// produce artifacts; tests consume them) and ruinous for the scoped-gate budget (measured 2026-12-07:
// 361s of a 600s ceiling, on top of ~320s of static checks). A real artifact is handed in through
// QUAY_E2E_CODEX_ARTIFACT_DIR; its absence is a named precondition, never a pass (硬规则 3b).
// The positional prompt-input parser is the PRODUCT's, not a second copy (硬规则 5b): a `grep -o
// 'quay:[a-z-]*'` over `codex debug prompt-input` invents a `quay:init` from free prose that no
// skill root lists — measured 2026-12-03.
import { extractRenderedQuaySkills, deriveSkillRuntimeClosure, loadClosurePatterns } from "../scripts/codex-plugin-package.ts";
// The publish REWRITE itself, imported rather than re-implemented: the artifact this file hands the
// builder must be shaped exactly as publish-dist-branch.sh shapes it (`.ts` references turned into
// `scripts/dist/<name>.js`, the raw .ts deleted), and a fixture-private rewriter would drift from
// the real one silently (硬规则 5b).
const { rewriteMarkdown } = await import("../../packages/quay/scripts/build-plugin-dist.mjs");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PLUGIN_DIR, "..");
const TOOL = path.join(PLUGIN_DIR, "scripts", "codex-plugin-package.ts");
// ⛔ The ONE declaration. `plugin/codex-skills.json` was the second source and is gone (task
// gap-host-skills-single-source); a test below pins that it cannot come back.
const CONFIG = path.join(PLUGIN_DIR, "hosts.json");
const PUBLISH = path.join(PLUGIN_DIR, "scripts", "publish-dist-branch.sh");
const CI_WORKFLOW = path.join(REPO_ROOT, ".github", "workflows", "publish-plugin-dist.yml");
const CODEX_MCP_SOURCE = path.join(REPO_ROOT, ".codex-plugin", ".mcp.json");
const CODEX_MCP_SYNC = path.join(PLUGIN_DIR, "scripts", "codex-mcp-sync.sh");

const hosts = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
// The Codex include set is DERIVED from the one declaration: portableSkills, named by the package
// directory (the Codex package renames init -> quay-init). hostOnlySkills is the excluded set.
const INCLUDE = hosts.portableSkills.map((e) => e.packageName || e.name);
const EXCLUDE = Object.keys(hosts.hostOnlySkills);
// The runtime-closure patterns are the SAME declaration the builder, the agy installer and
// host-parity-check read (plugin/hosts.json skillRuntimeClosure) — never a list in this file.
const CLOSURE_PATTERNS = loadClosurePatterns(hosts, CONFIG);

/** Apply the publish rewrite to a fixture artifact's skills — the SAME function publish uses, with
 *  the same predicate (a script is rewritten only when the SOURCE plugin tree owns its `.ts`). */
function rewriteSkillTree(root) {
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".md")) {
        const text = fs.readFileSync(p, "utf8");
        const rewritten = rewriteMarkdown(text, (kind, name) => fs.existsSync(path.join(PLUGIN_DIR, kind, `${name}.ts`)));
        if (rewritten !== text) fs.writeFileSync(p, rewritten, "utf8");
      }
    }
  };
  walk(path.join(root, "skills"));
}

/** Materialise the bundles the REWRITTEN fixture skills reference — what the real publish's
 *  `build-plugin-dist` step produces. Derived with the PRODUCT's own function, so the fixture can
 *  never disagree with the builder about what the closure is. */
function stubRuntimeClosure(root) {
  const roots = hosts.portableSkills
    .map((e) => path.join(root, "skills", e.name))
    .filter((p) => fs.existsSync(p));
  const closure = deriveSkillRuntimeClosure(roots, CLOSURE_PATTERNS);
  for (const rel of closure.required) {
    const dest = path.join(root, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, `// synthetic bundle ${rel}\n`);
  }
  return closure;
}

function runTool(args, env) {
  return spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", TOOL, ...args], {
    encoding: "utf8",
    env: env ? { ...process.env, ...env } : process.env,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** A synthetic ASSEMBLED ARTIFACT in the shape publish-dist-branch.sh produces: the FULL skills/
 *  tree (all 15 source skills, so the builder must SELECT from it, not copy it), the codex manifest
 *  at `.codex-plugin/plugin.json`, the plugin's own `hosts.json`, a built vendor dist — and the
 *  POST-PUBLISH skill bodies + `scripts/dist/*.js` bundles the rewrite produces. */
function makeArtifact(tag, opts = {}) {
  const root = makeTmpDir(tag);
  const skillDirs = fs
    .readdirSync(path.join(PLUGIN_DIR, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  assert.ok(skillDirs.length > INCLUDE.length, `the source plugin/skills must be a SUPERSET of the include set (got ${skillDirs.length})`);
  for (const dir of skillDirs) {
    if (opts.dropSkill === dir) continue;
    if (opts.blankDescription === dir) {
      fs.mkdirSync(path.join(root, "skills", dir), { recursive: true });
      fs.writeFileSync(path.join(root, "skills", dir, "SKILL.md"), `---\nname: ${dir}\n---\n\n# ${dir}\n`);
      continue;
    }
    fs.cpSync(path.join(PLUGIN_DIR, "skills", dir), path.join(root, "skills", dir), { recursive: true });
  }
  // The artifact is a POST-PUBLISH tree: run the publish rewrite, then materialise the bundles it
  // now references (a real publish does both in publish-dist-branch.sh). `opts.noRewrite` keeps the
  // pre-publish form on purpose — the negative control for "the artifact was never rewritten".
  if (!opts.noRewrite) {
    rewriteSkillTree(root);
    stubRuntimeClosure(root);
  }
  fs.mkdirSync(path.join(root, ".codex-plugin"), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, ".codex-plugin", "plugin.json"), path.join(root, ".codex-plugin", "plugin.json"));
  fs.copyFileSync(CODEX_MCP_SOURCE, path.join(root, ".codex-plugin", ".mcp.json"));
  fs.copyFileSync(CONFIG, path.join(root, "hosts.json"));
  // the dist the stable-path sync installs from (core + native bundles, the provider manifest, and
  // the kernel anchor — the raw anchor is the dev-tree fallback codex-mcp-sync.sh also accepts)
  for (const rel of [
    "vendor/quay/dist/quay.js",
    "vendor/quay-native/dist/quay-native.js",
    "vendor/quay-native/provider.yml",
    "scripts/driver-runtime.ts",
  ]) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), `// synthetic ${rel}\n`);
  }
  return root;
}

function buildPackage(artifact, tag, extraArgs = []) {
  const out = path.join(makeTmpDir(tag), "package");
  const res = runTool(["build", "--artifact", artifact, "--out", out, "--codex-mcp", CODEX_MCP_SOURCE, ...extraArgs]);
  return { res, out };
}

const codexAvailable = (() => {
  const probe = spawnSync("codex", ["--version"], { encoding: "utf8", timeout: 60_000 });
  return probe.status === 0;
})();

function skillDirsIn(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

// ── AC1: the built package root ──────────────────────────────────────────────────────────────────

test("AC1: the built package root skills/ is EXACTLY the declared include set, with the codex-form mcp at the package root", () => {
  const artifact = makeArtifact("codex-pkg-ac1-");
  const { res, out } = buildPackage(artifact, "codex-pkg-ac1-out-");
  assert.equal(res.status, 0, `build must succeed:\n${res.stdout}\n${res.stderr}`);

  // Position: the package carries a PACKAGE-ROOT skills/ (the directory codex resolves), exactly the
  // include set — not the artifact's full 14-skill tree.
  assert.deepEqual(skillDirsIn(path.join(out, "skills")), [...INCLUDE].sort());
  for (const ex of EXCLUDE) assert.equal(fs.existsSync(path.join(out, "skills", ex)), false, `${ex} must not be in the package`);
  // The dead surface must not be produced at all.
  assert.equal(fs.existsSync(path.join(out, ".codex-plugin", "skills")), false, ".codex-plugin/skills must never be written (codex does not read it)");

  const manifest = JSON.parse(fs.readFileSync(path.join(out, ".codex-plugin", "plugin.json"), "utf8"));
  assert.equal(manifest.skills, "./skills/", "the manifest must point codex at the package-root skills dir");
  assert.equal(manifest.mcpServers, "./.mcp.json");

  for (const rel of [".mcp.json", path.join(".codex-plugin", ".mcp.json")]) {
    const mcp = JSON.parse(fs.readFileSync(path.join(out, rel), "utf8"));
    assert.equal(mcp.mcpServers.quay.command, "node", `${rel}: command must be node`);
    assert.match(mcp.mcpServers.quay.args[0], /^~\/\.local\/share\/quay\//, `${rel}: args[0] must be the stable version-independent dist path`);
    assert.ok(mcp.mcpServers.quay.args.includes("mcp"));
    assert.equal(mcp.mcpServers.quay.cwd, undefined, `${rel}: cwd must be absent (codex spawns with the session cwd)`);
  }

  // The rename is a real content change: `init` ships as `quay-init`, frontmatter included.
  const renamed = fs.readFileSync(path.join(out, "skills", "quay-init", "SKILL.md"), "utf8");
  assert.match(renamed, /^name: quay-init$/m);
  assert.match(fs.readFileSync(path.join(PLUGIN_DIR, "skills", "init", "SKILL.md"), "utf8"), /^name: init$/m, "the SOURCE skill must stay `name: init`");

  // The offline judge agrees (and is the same function the install path runs first).
  const verify = runTool(["verify", "--package", out, "--config", CONFIG]);
  assert.equal(verify.status, 0, `verify must pass on a freshly built package:\n${verify.stdout}\n${verify.stderr}`);
});

// ── AC1/AC4: ONE declaration — plugin/hosts.json ────────────────────────────────────────────────

test("AC1/AC4: hosts.json is the ONLY skill-list declaration, and the include count equals its portable count", () => {
  // The second source was DELETED, not merely left unread — a resurrected copy is the drift this
  // task exists to end.
  assert.equal(
    fs.existsSync(path.join(PLUGIN_DIR, "codex-skills.json")),
    false,
    "plugin/codex-skills.json must not come back — plugin/hosts.json is the single declaration",
  );
  // AC4: the builder's include set is the declaration's portable set, entry-for-entry.
  assert.equal(INCLUDE.length, hosts.portableSkills.length, "the package include count must equal hosts.json portableSkills count");
  // The declaration PARTITIONS the canonical tree: every plugin/skills directory is either portable
  // or host-only. An undeclared new skill is a red here instead of a silent package omission.
  const sourceSkills = fs
    .readdirSync(path.join(PLUGIN_DIR, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const declared = new Set([...hosts.portableSkills.map((e) => e.name), ...Object.keys(hosts.hostOnlySkills)]);
  assert.deepEqual(sourceSkills.filter((n) => !declared.has(n)), [], "every canonical skill must be declared portable or host-only in plugin/hosts.json");
});

test("AC1 negative control: an include whose source skill is absent from the artifact aborts, naming it", () => {
  const artifact = makeArtifact("codex-pkg-ac1-missing-", { dropSkill: "execute" });
  const { res } = buildPackage(artifact, "codex-pkg-ac1-missing-out-");
  assert.equal(res.status, 1, `a package missing a declared skill must not be built:\n${res.stdout}`);
  assert.match(res.stderr, /include execute: .*absent from the artifact/);
});

test("AC1 negative control: an --out directory inside the artifact aborts (the artifact is an input)", () => {
  const artifact = makeArtifact("codex-pkg-ac1-outside-");
  // The fourth bad input AC2 names: writing the package into the artifact would mutate an input
  // and make the artifact's own skills/ ambiguous with the package's.
  const res = runTool(["build", "--artifact", artifact, "--out", path.join(artifact, "package"), "--codex-mcp", CODEX_MCP_SOURCE]);
  assert.equal(res.status, 1, `an --out inside --artifact must not build:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stderr, /--out must NOT be inside --artifact/);
});

test("AC1 negative control: an include with no description: frontmatter aborts (codex hides such a skill)", () => {
  const artifact = makeArtifact("codex-pkg-ac1-nodesc-", { blankDescription: "drivers" });
  const { res } = buildPackage(artifact, "codex-pkg-ac1-nodesc-out-");
  assert.equal(res.status, 1, `a description-less skill must not be silently included:\n${res.stdout}`);
  assert.match(res.stderr, /include drivers: .*no frontmatter "description:"/);
});

test("AC1: the offline verify takes the value false — a package missing one skill is RED and names it", () => {
  const artifact = makeArtifact("codex-pkg-verify-");
  const { res, out } = buildPackage(artifact, "codex-pkg-verify-out-");
  assert.equal(res.status, 0, res.stderr);
  fs.rmSync(path.join(out, "skills", "loop-driver"), { recursive: true, force: true });
  const verify = runTool(["verify", "--package", out, "--config", CONFIG]);
  assert.equal(verify.status, 1, "a missing include must red the offline judge");
  assert.match(verify.stderr, /package root skills\/ is MISSING: loop-driver/);
});

// ── AC1 (gap-portable-skill-runtime-closure): the DERIVED runtime closure ────────────────────────
// The defect this pins: the publish rewrite turns every portable skill's `${CLAUDE_PLUGIN_ROOT}/
// scripts/X.ts` reference into `${CLAUDE_PLUGIN_ROOT}/scripts/dist/X.js` and DELETES the raw .ts;
// the builder used to copy the skill DIRECTORIES only, so every Codex package shipped skill bodies
// pointing at files the package did not carry. The required set is derived from the package's own
// (post-publish) bodies — never a hand-maintained bundle list, which goes stale silently.

test("AC1: the built package carries every runtime file DERIVED from its own post-publish skill bodies", () => {
  const artifact = makeArtifact("codex-pkg-closure-");
  const { res, out } = buildPackage(artifact, "codex-pkg-closure-out-");
  assert.equal(res.status, 0, `build must succeed:\n${res.stdout}\n${res.stderr}`);

  const built = deriveSkillRuntimeClosure(
    INCLUDE.map((n) => path.join(out, "skills", n)),
    CLOSURE_PATTERNS,
  );
  // Value-false precondition: an empty derivation would make every assertion below vacuous.
  assert.ok(built.references > 1, `the derivation must see real references (got ${built.references})`);
  assert.ok(built.required.length > 1, `the derivation must require real files (got ${JSON.stringify(built.required)})`);
  assert.deepEqual(built.prePublish, [], "the package's bodies must be POST-publish (no raw .ts references)");
  for (const rel of built.required) {
    assert.ok(fs.existsSync(path.join(out, rel)), `the package must carry ${rel} (derived from its own skill bodies)`);
  }
  // The build reports the same set it copied (one derivation, two readings).
  const reported = res.stdout.match(/runtime closure \((\d+), derived from the copied skill bodies\)/);
  assert.ok(reported, `the build output must report the derived closure:\n${res.stdout}`);
  assert.equal(Number(reported[1]), built.required.length, "the build's reported closure size must be the derived one");

  // The artifact-side derivation agrees — the package did not invent or drop a name.
  const fromArtifact = deriveSkillRuntimeClosure(
    hosts.portableSkills.map((e) => path.join(artifact, "skills", e.name)),
    CLOSURE_PATTERNS,
  );
  assert.deepEqual(built.required, fromArtifact.required, "the package closure must EQUAL the artifact's derived closure");
});

test("AC1: a bundle referenced ONLY after the fixture is extended still reaches the package (derivation, not a list)", () => {
  // Falsification of "there is a hand-maintained list": add a NEW reference to one skill body in the
  // artifact (and only the bundle it names), rebuild, and require the package to carry it. A list
  // would have shipped without it.
  const artifact = makeArtifact("codex-pkg-closure-new-");
  const probe = "closure-derivation-probe";
  fs.appendFileSync(
    path.join(artifact, "skills", "drivers", "SKILL.md"),
    "\nRun `node ${CLAUDE_PLUGIN_ROOT}/scripts/dist/" + probe + ".js` once.\n",
  );
  fs.mkdirSync(path.join(artifact, "scripts", "dist"), { recursive: true });
  fs.writeFileSync(path.join(artifact, "scripts", "dist", `${probe}.js`), "// probe\n");

  const { res, out } = buildPackage(artifact, "codex-pkg-closure-new-out-");
  assert.equal(res.status, 0, `build must succeed:\n${res.stdout}\n${res.stderr}`);
  assert.ok(
    fs.existsSync(path.join(out, "scripts", "dist", `${probe}.js`)),
    "a newly referenced bundle must reach the package — a hand-maintained list would have missed it",
  );
});

test("AC1 negative control: an artifact that does NOT carry a referenced bundle aborts, naming the relative path", () => {
  const artifact = makeArtifact("codex-pkg-closure-missing-");
  const closure = deriveSkillRuntimeClosure(
    hosts.portableSkills.map((e) => path.join(artifact, "skills", e.name)),
    CLOSURE_PATTERNS,
  );
  assert.ok(closure.required.length > 0, "precondition: the artifact derives a non-empty closure");
  const rel = closure.required.find((r) => r.includes("task-schema-check")) ?? closure.required[0];
  fs.rmSync(path.join(artifact, rel));

  const { res } = buildPackage(artifact, "codex-pkg-closure-missing-out-");
  assert.equal(res.status, 1, `a package missing a derived bundle must not be built:\n${res.stdout}`);
  assert.ok(res.stderr.includes(`'${rel}'`), `the abort must NAME the relative path ${rel}:\n${res.stderr}`);
});

test("AC1 negative control: a PRE-PUBLISH artifact (skills never rewritten) aborts — its bodies name raw .ts", () => {
  const artifact = makeArtifact("codex-pkg-closure-prerewrite-", { noRewrite: true });
  const { res } = buildPackage(artifact, "codex-pkg-closure-prerewrite-out-");
  assert.equal(res.status, 1, `an un-rewritten artifact must not yield a package:\n${res.stdout}`);
  assert.match(res.stderr, /PRE-PUBLISH \.ts reference/);
});

test("AC1: the offline verify re-derives the closure — deleting one carried bundle reds and names it", () => {
  const artifact = makeArtifact("codex-pkg-closure-verify-");
  const { res, out } = buildPackage(artifact, "codex-pkg-closure-verify-out-");
  assert.equal(res.status, 0, res.stderr);
  const closure = deriveSkillRuntimeClosure(
    INCLUDE.map((n) => path.join(out, "skills", n)),
    CLOSURE_PATTERNS,
  );
  const rel = closure.required.find((r) => r.includes("ready-pool-check")) ?? closure.required[0];
  assert.ok(fs.existsSync(path.join(out, rel)), `precondition: the package carries ${rel}`);
  fs.rmSync(path.join(out, rel));

  const verify = runTool(["verify", "--package", out, "--config", CONFIG]);
  assert.equal(verify.status, 1, "a package missing a derived runtime bundle must red the offline judge");
  assert.ok(verify.stderr.includes(`'${rel}'`), `the red must name ${rel}:\n${verify.stderr}`);

  // Recovery arm: restore it and the SAME reading flips green.
  fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
  fs.copyFileSync(path.join(artifact, rel), path.join(out, rel));
  const restored = runTool(["verify", "--package", out, "--config", CONFIG]);
  assert.equal(restored.status, 0, `restoring the bundle must return the judge to pass:\n${restored.stderr}`);
});

// ── AC6: the exclusion set carries its reasons and cannot be quietly re-included ─────────────────

test("AC6: cold-start/manager/routines are excluded WITH reasons, absent from the package, and re-including one reds with its reason", () => {
  assert.deepEqual([...EXCLUDE].sort(), ["cold-start", "manager", "routines"]);
  for (const [name, reason] of Object.entries(hosts.hostOnlySkills)) {
    assert.ok(reason.trim().length >= 20, `${name} carries no substantive exclusion reason`);
  }
  const artifact = makeArtifact("codex-pkg-ac6-");
  const { res, out } = buildPackage(artifact, "codex-pkg-ac6-out-");
  assert.equal(res.status, 0, res.stderr);
  for (const ex of EXCLUDE) assert.equal(fs.existsSync(path.join(out, "skills", ex)), false, `${ex} must not ship`);

  // A declaration that adds `manager` to portableSkills while its host-only exclusion (with reason)
  // still stands is a contradiction — the builder must red and PRINT the reason, not silently comply.
  const mutant = path.join(makeTmpDir("codex-pkg-ac6-config-"), "hosts.json");
  const mutated = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
  mutated.portableSkills.push({ name: "manager" });
  fs.writeFileSync(mutant, JSON.stringify(mutated, null, 2));
  const res2 = runTool(["build", "--artifact", artifact, "--out", path.join(makeTmpDir("codex-pkg-ac6-out2-"), "p"), "--config", mutant, "--codex-mcp", CODEX_MCP_SOURCE]);
  assert.equal(res2.status, 1, `re-including an excluded skill must red:\n${res2.stdout}`);
  assert.match(res2.stderr, /manager is BOTH included and excluded/);
  const reason = hosts.hostOnlySkills.manager;
  assert.ok(res2.stderr.includes(reason), "the red must carry the exclusion reason");
});

// ── AC1 on a REAL artifact (the declaration and the shipped tree must agree) ────────────────────
// The artifact is CONSUMED, never built: point QUAY_E2E_CODEX_ARTIFACT_DIR at an assembled publish
// artifact (what `publish-dist-branch.sh --branch <b>` assembles before it commits). Absent ⇒ a NAMED
// skip, so the reading is honestly "not taken" rather than a green that proves nothing (硬规则 3b).

const PREBUILT_ARTIFACT = process.env.QUAY_E2E_CODEX_ARTIFACT_DIR;

test("AC1 (prebuilt artifact): the published artifact carries every declared include source, and the package built from it verifies", (t) => {
  if (!PREBUILT_ARTIFACT) {
    t.skip(
      "PRECONDITION: QUAY_E2E_CODEX_ARTIFACT_DIR must point at a real assembled publish artifact — this test does not build one (develop 2026-12-06: build verification is not an automated-test step)",
    );
    return;
  }
  const artifact = PREBUILT_ARTIFACT;
  assert.ok(
    fs.existsSync(path.join(artifact, "skills")) && fs.existsSync(path.join(artifact, ".codex-plugin")),
    `QUAY_E2E_CODEX_ARTIFACT_DIR is not an assembled publish artifact (missing skills/ or .codex-plugin/): ${artifact}`,
  );
  // The declaration names source directories; the shipped tree must actually carry them.
  for (const entry of hosts.portableSkills) {
    assert.ok(
      fs.existsSync(path.join(artifact, "skills", entry.name, "SKILL.md")),
      `declared portable skill ${entry.name} has no source skill at skills/${entry.name}/SKILL.md in the real artifact`,
    );
  }
  // The artifact's OWN `skills/` stays the FULL Claude Code set — the Codex include set is a
  // SELECTION copied out of it, never a narrowing of it (that regression already happened once).
  for (const ex of EXCLUDE) {
    assert.ok(
      fs.existsSync(path.join(artifact, "skills", ex, "SKILL.md")),
      `${ex} must still ship in the Claude Code skills/ surface; it is only excluded from the CODEX package`,
    );
  }

  const out = path.join(makeTmpDir("codex-pkg-real-out-"), "package");
  const res = runTool(["build", "--artifact", artifact, "--out", out]);
  assert.equal(res.status, 0, `build against the REAL artifact must succeed:\n${res.stdout}\n${res.stderr}`);
  assert.deepEqual(skillDirsIn(path.join(out, "skills")), [...INCLUDE].sort());
  const manifest = JSON.parse(fs.readFileSync(path.join(out, ".codex-plugin", "plugin.json"), "utf8"));
  const artifactManifest = JSON.parse(fs.readFileSync(path.join(artifact, ".codex-plugin", "plugin.json"), "utf8"));
  assert.equal(
    manifest.version,
    artifactManifest.version,
    "the Codex package must carry the ARTIFACT's stamped version (the generation-parity reading AC4 compares)",
  );
});

// ── AC2/AC3/AC5: the LIVE Codex readings (isolated CODEX_HOME) ───────────────────────────────────

test("AC2/AC3: install into an isolated CODEX_HOME and judge the live readings; deleting a skill flips them", (t) => {
  if (!codexAvailable) {
    t.skip("the codex CLI is not on PATH — the live install closure cannot be evaluated here");
    return;
  }
  const artifact = makeArtifact("codex-pkg-live-");
  const { res, out } = buildPackage(artifact, "codex-pkg-live-out-");
  assert.equal(res.status, 0, res.stderr);
  const home = makeTmpDir("codex-pkg-live-home-");

  const install = runTool(["install", "--package", out, "--dist-root", artifact, "--home", home, "--json"]);
  assert.equal(install.status, 0, `install must pass every live reading:\n${install.stdout}\n${install.stderr}`);
  const readings = JSON.parse(install.stdout).readings;

  // AC3: version + cache-root skills + mcp list.
  const packageVersion = JSON.parse(fs.readFileSync(path.join(out, ".codex-plugin", "plugin.json"), "utf8")).version;
  assert.equal(readings.version, packageVersion, "the artifact's version must be the installed version");
  assert.equal(readings.pluginListVersion, packageVersion, "`codex plugin list` must report the assembled artifact's version");
  assert.deepEqual(readings.cacheSkills, [...INCLUDE].sort(), "the installed cache-root skills/ must equal the include set");
  assert.ok(readings.mcpNames.includes("quay"), `codex mcp list must carry quay, got ${JSON.stringify(readings.mcpNames)}`);

  // AC2: the three named skills are actually rendered.
  for (const name of ["execute", "loop-driver", "drivers"]) {
    assert.ok(readings.renderedSkills.includes(name), `codex debug prompt-input must render quay:${name} (got ${readings.renderedSkills.join(", ")})`);
  }
  // AC6 at the live surface: nothing excluded leaked in.
  for (const ex of EXCLUDE) assert.equal(readings.renderedSkills.includes(ex), false, `excluded quay:${ex} must not be rendered`);

  // AC2's falsification: delete one skill from the package root → the offline judge reds naming it,
  // and the LIVE prompt-input stops rendering it (the reading tracks the package root, not our code).
  fs.rmSync(path.join(out, "skills", "execute"), { recursive: true, force: true });
  const verify = runTool(["verify", "--package", out, "--config", CONFIG]);
  assert.equal(verify.status, 1, "a package missing execute must red the offline judge");
  assert.match(verify.stderr, /MISSING: execute/);

  const cacheExecute = path.join(readings.installRoot, "skills", "execute");
  assert.ok(fs.existsSync(cacheExecute), "precondition: the installed cache root carries execute before the mutation");
  fs.rmSync(cacheExecute, { recursive: true, force: true });
  const promptInput = spawnSync("codex", ["debug", "prompt-input"], {
    cwd: home,
    encoding: "utf8",
    env: { ...process.env, CODEX_HOME: path.join(home, ".codex") },
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180_000,
  });
  assert.equal(promptInput.status, 0, promptInput.stderr);
  const rendered = extractRenderedQuaySkills(JSON.parse(promptInput.stdout));
  assert.equal(rendered.includes("execute"), false, `quay:execute must disappear once the skill is removed from the package root (rendered: ${rendered.join(", ")})`);
  assert.ok(rendered.includes("loop-driver"), "the other skills must survive the single deletion (the reading is not all-or-nothing)");
});

test("AC5: a skill placed ONLY under .codex-plugin/skills/ is invisible to codex (the dead-surface regression)", (t) => {
  if (!codexAvailable) {
    t.skip("the codex CLI is not on PATH — the dead-surface reading cannot be taken here");
    return;
  }
  // A minimal marketplace package that carries one skill at the PACKAGE ROOT and one ONLY under
  // `.codex-plugin/skills/` — exactly the layout the old publish flow produced.
  const pkg = path.join(makeTmpDir("codex-pkg-dead-"), "quay");
  fs.mkdirSync(path.join(pkg, ".codex-plugin", "skills", "codex-only"), { recursive: true });
  fs.mkdirSync(path.join(pkg, "skills", "root-only"), { recursive: true });
  fs.writeFileSync(path.join(pkg, "skills", "root-only", "SKILL.md"), "---\nname: root-only\ndescription: root skill probe\n---\n\n# root\n");
  fs.writeFileSync(
    path.join(pkg, ".codex-plugin", "skills", "codex-only", "SKILL.md"),
    "---\nname: codex-only\ndescription: dead-surface skill probe\n---\n\n# dead\n",
  );
  fs.writeFileSync(
    path.join(pkg, ".codex-plugin", "plugin.json"),
    JSON.stringify(
      {
        name: "quay",
        version: "0.0.1",
        author: { name: "quay" },
        mcpServers: "./.mcp.json",
        skills: "./skills/",
        interface: { displayName: "quay", shortDescription: "probe", category: "Developer Tools", capabilities: ["Interactive"] },
      },
      null,
      2,
    ) + "\n",
  );
  fs.writeFileSync(
    path.join(pkg, ".mcp.json"),
    JSON.stringify({ mcpServers: { quay: { command: "node", args: ["~/.local/share/quay/quay.js", "mcp"] } } }, null, 2) + "\n",
  );

  const home = makeTmpDir("codex-pkg-dead-home-");
  const codexHome = path.join(home, ".codex");
  const mktRoot = path.join(codexHome, "quay-marketplace");
  fs.mkdirSync(path.join(mktRoot, ".agents", "plugins"), { recursive: true });
  fs.cpSync(pkg, path.join(mktRoot, "plugins", "quay"), { recursive: true });
  fs.writeFileSync(
    path.join(mktRoot, ".agents", "plugins", "marketplace.json"),
    JSON.stringify(
      {
        name: "quay-local",
        interface: { displayName: "quay (local)" },
        plugins: [{ name: "quay", source: { source: "local", path: "./plugins/quay" }, policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Developer Tools" }],
      },
      null,
      2,
    ) + "\n",
  );
  fs.writeFileSync(path.join(codexHome, "config.toml"), `[marketplaces.quay-local]\nsource_type = "local"\nsource = "${mktRoot}"\n`);
  const add = spawnSync("codex", ["plugin", "add", "quay@quay-local"], {
    cwd: pkg,
    encoding: "utf8",
    env: { ...process.env, CODEX_HOME: codexHome },
    timeout: 180_000,
  });
  assert.equal(add.status, 0, `plugin add must succeed:\n${add.stdout}\n${add.stderr}`);
  const promptInput = spawnSync("codex", ["debug", "prompt-input"], {
    cwd: pkg,
    encoding: "utf8",
    env: { ...process.env, CODEX_HOME: codexHome },
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180_000,
  });
  assert.equal(promptInput.status, 0, promptInput.stderr);
  const rendered = extractRenderedQuaySkills(JSON.parse(promptInput.stdout));
  assert.ok(rendered.includes("root-only"), `the package-root skill must render (got ${rendered.join(", ")})`);
  assert.equal(
    rendered.includes("codex-only"),
    false,
    `.codex-plugin/skills/ is a DEAD directory for codex — a skill placed only there must never render (got ${rendered.join(", ")})`,
  );
});

// ── AC7: the install is flag-gated, and CI never passes the flag ────────────────────────────────

test("AC7: publish-dist-branch.sh installs ONLY under --install-codex, and the CI workflow never passes it", () => {
  const src = fs.readFileSync(PUBLISH, "utf8");
  assert.match(src, /--install-codex\)\s*INSTALL_CODEX=true/, "the flag must exist and set the gate");
  assert.match(src, /if \$INSTALL_CODEX; then/, "the install block must be gated on the flag");
  // Position, not mere presence: the package build + install invocations must appear AFTER the
  // `if $INSTALL_CODEX; then` line, so the gate actually covers them.
  const gateAt = src.indexOf("if $INSTALL_CODEX; then");
  const buildAt = src.indexOf("codex-plugin-package.ts\" build --artifact \"$WORK\"");
  const installAt = src.indexOf("codex-plugin-install.sh\" --package");
  assert.ok(gateAt > 0 && buildAt > gateAt, `the package build must be inside the --install-codex block (gate@${gateAt}, build@${buildAt})`);
  assert.ok(installAt > buildAt, `the install entry must follow the build (build@${buildAt}, install@${installAt})`);
  // The install command's own entry runs the dist build + rewrite, so it must point at the artifact.
  assert.match(src, /codex-plugin-package\.ts" build --artifact "\$WORK"/);

  // Position, not keyword (硬规则 2): the workflow's COMMENT explains why the flag is absent, so a
  // whole-file grep would red on the explanation itself. Judge the executable `run:` lines.
  const ci = fs.readFileSync(CI_WORKFLOW, "utf8");
  const runLines = ci.split("\n").filter((line) => /^\s*run:/.test(line));
  assert.ok(runLines.length > 0, "the workflow must carry executable run: steps (an empty read is not a pass)");
  for (const line of runLines) {
    assert.doesNotMatch(line, /--install-codex/, `CI must never install a Codex plugin into a runner's $HOME:\n  ${line}`);
  }
  assert.ok(
    runLines.some((line) => /publish-dist-branch\.sh --push/.test(line)),
    "the workflow must still run the publish itself",
  );
});
