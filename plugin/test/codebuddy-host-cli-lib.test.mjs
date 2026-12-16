// @test-group engine
// codebuddy-host-cli-lib.test.mjs -- contract pin + POSITIONAL GUARD for the ONE CodeBuddy host-CLI
// spawn skeleton (plugin/scripts/codebuddy-host-cli-lib.ts).
//
// Subject: the semantic-dedup-scan routine filed `runcli-skeleton-pair` (runId
// `semantic-dedup-scan-1797437202012`, concept_key `semantic-dedup-scan|runcli-skeleton-pair`,
// verdict `divergent-implementation`) -- "Same spawnSync/HOME/CODEBUDDY_CONFIG_DIR skeleton, but one
// reads an Options bag and the other module constants -- only the constants' provenance differs, so
// parameterizing the source is the merge." The rule-5b sweep then found a THIRD carrier
// (codebuddy-mcp-install.ts) plus the byte-identical private `resolveCli` in the first two.
//
// TWO JOBS:
//   1. PIN THE CONTRACT the three merged bodies already had -- so "extracted" cannot quietly mean
//      "behavior changed": an explicit path is used iff it EXISTS (no X_OK requirement), a bare name
//      needs an X_OK file on $PATH, the child really receives the redirected HOME and config root
//      (the isolation mechanism itself, MEASURED in the child), `out` is stdout followed by stderr,
//      a spawn that never ran reports `error` instead of a non-zero status, and `cwd` is honored
//      only when given.
//   2. BE THE STANDING GUARD -- scan plugin/scripts + packages/<pkg>/src (comment-masked, rule 2)
//      for the skeleton's fingerprint and assert the carrier set is exactly this lib. Without it the
//      routine simply re-finds the pair on its next pass (that is what happened to the sibling
//      `parseargv-six-contracts` finding: eight rounds, carriers untouched).
//
// NOTE ON HOW THE CHILD REPORT IS WRITTEN: the child prints its WHOLE environment (as entries) and
// the assertion looks for the entry whose VALUE is the scope's config dir. Naming the variable by
// hand in the child source would make the test depend on two hand-typed copies of the same literal
// agreeing; comparing against the runtime VALUE cannot be satisfied by two typos agreeing.
//
// Run: scripts/test.sh plugin/test/codebuddy-host-cli-lib.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { codeOnlyText } from "../scripts/source-text-lib.ts";
import { resolveHostCli, runHostCli } from "../scripts/codebuddy-host-cli-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");
const PACKAGES_DIR = path.join(REPO_ROOT, "packages");
const LIB_NAME = "codebuddy-host-cli-lib.ts";

/** Every carrier the finding named, plus the one the rule-5b sweep added. */
const CARRIERS = [
  "codebuddy-plugin-channel.ts",
  "codebuddy-plugin-install.ts",
  "codebuddy-mcp-install.ts",
];

function tmpdir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `codebuddy-host-cli-${tag}-`));
}

function rm(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best-effort */
  }
}

// -- 1. resolveHostCli: explicit path vs PATH search -------------------------------------------

test("resolveHostCli: an explicit path is used as given iff it EXISTS (no X_OK requirement)", () => {
  const d = tmpdir("explicit");
  try {
    const plain = path.join(d, "codebuddy");
    fs.writeFileSync(plain, "#!/bin/sh\n", { mode: 0o644 }); // NOT executable
    // The three merged carriers only tested EXISTENCE for an explicit path -- a non-executable file
    // at an explicit path was returned and then failed at spawn. That behavior is preserved here.
    assert.equal(resolveHostCli(plain), plain);
    assert.equal(resolveHostCli(path.join(d, "absent")), null, "a missing explicit path is null");
  } finally {
    rm(d);
  }
});

test("resolveHostCli: a bare name needs an EXECUTABLE file on $PATH; not found => null", () => {
  const d = tmpdir("path");
  const saved = process.env.PATH;
  try {
    const exec = path.join(d, "codebuddy");
    fs.writeFileSync(exec, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    process.env.PATH = d;
    assert.equal(resolveHostCli("codebuddy"), exec, "an X_OK bare name resolves to its full path");

    fs.chmodSync(exec, 0o644); // exists but is not executable
    assert.equal(resolveHostCli("codebuddy"), null, "an existing-but-not-X_OK file is NOT resolved");
    assert.equal(resolveHostCli("codebuddy-absent"), null, "an absent bare name is null");
  } finally {
    process.env.PATH = saved;
    rm(d);
  }
});

// -- 2. runHostCli: the isolation mechanism, MEASURED in the child -----------------------------

/** The child reports what it actually received: every env entry plus its cwd. Nothing here trusts
 *  the parent's intent. */
const ECHO_ENV =
  "process.stdout.write(JSON.stringify({entries:Object.entries(process.env),cwd:process.cwd()}))";

test("runHostCli: the child receives the redirected HOME and config root (measured, not asserted)", () => {
  const d = tmpdir("env");
  try {
    const home = path.join(d, "home");
    const configDir = path.join(d, "cfg");
    fs.mkdirSync(home);
    fs.mkdirSync(configDir);
    const r = runHostCli(process.execPath, ["-e", ECHO_ENV], { home, configDir, timeoutMs: 20000 });
    assert.equal(r.status, 0, `child exited ${String(r.status)}: ${r.out}`);
    assert.equal(r.error, null);
    const seen = JSON.parse(r.stdout);

    assert.equal(
      seen.entries.find(([k]) => k === "HOME")?.[1],
      home,
      "the child's HOME must be the scope's, not this process's",
    );
    assert.notEqual(home, process.env.HOME, "the fixture must be distinguishable from this process's HOME");

    // The config root is identified by its VALUE, so two hand-typed copies of the variable name
    // cannot make this pass by agreeing with each other.
    const cfgEntries = seen.entries.filter(([, v]) => v === configDir);
    assert.equal(cfgEntries.length, 1, `exactly one env entry must carry the scope's config dir (got ${JSON.stringify(cfgEntries)})`);
    assert.match(
      cfgEntries[0][0],
      /_CONFIG_DIR$/,
      `the entry carrying the config root must be the CLI's config-dir variable, got ${cfgEntries[0][0]}`,
    );
  } finally {
    rm(d);
  }
});

test("runHostCli: cwd is honored only when given; omitted => this process's cwd", () => {
  const d = tmpdir("cwd");
  try {
    const scope = { home: d, configDir: path.join(d, "cfg"), timeoutMs: 20000 };
    fs.mkdirSync(scope.configDir);
    const explicit = runHostCli(process.execPath, ["-e", ECHO_ENV], { ...scope, cwd: d });
    assert.equal(JSON.parse(explicit.stdout).cwd, fs.realpathSync(d), "an explicit cwd reaches the child");

    const inherited = runHostCli(process.execPath, ["-e", ECHO_ENV], scope);
    assert.equal(
      JSON.parse(inherited.stdout).cwd,
      fs.realpathSync(process.cwd()),
      "no cwd => the child inherits this process's cwd (not a default)",
    );
  } finally {
    rm(d);
  }
});

// -- 3. runHostCli: status / error / out semantics ---------------------------------------------

test("runHostCli: out is stdout THEN stderr, and a non-zero status is preserved", () => {
  const d = tmpdir("streams");
  try {
    const scope = { home: d, configDir: path.join(d, "cfg"), timeoutMs: 20000 };
    fs.mkdirSync(scope.configDir);
    const r = runHostCli(
      process.execPath,
      ["-e", "process.stdout.write('OUT');process.stderr.write('ERR');process.exitCode=7"],
      scope,
    );
    assert.equal(r.status, 7, "the child's exit code is the reading, not a boolean");
    assert.equal(r.stdout, "OUT");
    assert.equal(r.stderr, "ERR");
    assert.equal(r.out, "OUTERR", "the joined reading is stdout followed by stderr");
    assert.equal(r.error, null, "a process that RAN and exited non-zero reports no spawn error");
  } finally {
    rm(d);
  }
});

test("runHostCli: a binary that does not exist reports error ENOENT, status null (not exit 1)", () => {
  const d = tmpdir("enoent");
  try {
    const scope = { home: d, configDir: path.join(d, "cfg"), timeoutMs: 5000 };
    fs.mkdirSync(scope.configDir);
    const r = runHostCli(path.join(d, "no-such-binary"), [], scope);
    assert.equal(r.status, null, "a spawn that never ran has NO status");
    assert.equal(r.error, "ENOENT", "the spawn error's code is the distinguishable reading");
    assert.equal(r.out, "");
  } finally {
    rm(d);
  }
});

// -- 4. the extraction is real: all three carriers import the lib (import site, not a copy) ----

test("all three carriers import the shared lib and keep no private runCli body", () => {
  for (const rel of CARRIERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, rel), "utf8");
    assert.match(src, /from '\.\/codebuddy-host-cli-lib\.ts'/, `${rel} must import codebuddy-host-cli-lib.ts`);
    assert.doesNotMatch(src, /function runCli\(/, `${rel} must not define its own runCli`);
    assert.doesNotMatch(src, /function resolveCli\(/, `${rel} must not define its own resolveCli`);
  }
});

// -- 5. positional guard: the skeleton has exactly ONE home on the probe's surfaces -------------

/** Fingerprint of the host-CLI spawn skeleton: a `spawnSync(` whose inline options carry BOTH the
 *  inherited process env and the two redirections. The window is name-agnostic (any variable names),
 *  so a renamed private copy still fires -- which is the whole point (rule 2: judge by position, not
 *  by what the code calls itself). codebuddy-probe-lib.ts#runCodebuddy builds its env in a separate
 *  function and adds the model-service boundary, so it does not co-locate these three tokens and is
 *  correctly outside the fingerprint. */
const ANCHOR = "spawnSync(";
const CONFIG_KEY = ["CODEBUDDY", "CONFIG", "DIR"].join("_");
// "HOME" and the config key are matched WITHOUT a trailing colon: one of the three merged carriers
// spelled its env as shorthand (`{ ...process.env, HOME, CODEBUDDY_CONFIG_DIR: CONFIG_DIR }`), so a
// colon-anchored needle would let exactly that spelling back in.
const NEEDLES = ["...process.env", "HOME", CONFIG_KEY];
const WINDOW = 450;

function fingerprintHits(code) {
  const hits = [];
  for (let at = code.indexOf(ANCHOR); at !== -1; at = code.indexOf(ANCHOR, at + 1)) {
    const window = code.slice(at, at + WINDOW);
    if (NEEDLES.every((n) => window.includes(n))) hits.push(at);
  }
  return hits;
}

function walkSources(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") walkSources(p, out);
      continue;
    }
    if (!/\.(ts|mjs|js)$/.test(entry.name)) continue;
    if (/\.test\.(ts|mjs|js)$/.test(entry.name)) continue;
    out.push(p);
  }
  return out;
}

test("guard positive+negative control: the predicate fires on the retired body and NOT on a comment", () => {
  // The known-true sample is the body codebuddy-plugin-install.ts carried before this extraction.
  const real = codeOnlyText(
    "function runCli(bin: string, args: string[]) {\n" +
      "  const r = spawnSync(bin, args, {\n" +
      "    encoding: 'utf8', timeout: TIMEOUT_MS,\n" +
      "    env: { ...process.env, HOME: TARGET_HOME, " + CONFIG_KEY + ": CONFIG_DIR },\n" +
      "  })\n  return r\n}\n" +
      "function runCli2(bin: string, args: string[]) {\n" +
      "  return spawnSync(bin, args, { encoding: 'utf8', timeout: MS, env: { ...process.env, HOME, "
      + CONFIG_KEY + ": CONFIG_DIR } })\n}",
  );
  assert.equal(fingerprintHits(real).length, 2, "the predicate must fire on BOTH known-true spellings (colon and shorthand)");
  const mentioned = codeOnlyText(
    "// every call spawns with env { ...process.env, HOME: <h>, " + CONFIG_KEY + ": <c> }\n" +
      "export const unrelated = 1;\n",
  );
  assert.deepEqual(fingerprintHits(mentioned), [], "a comment that MENTIONS the skeleton must not satisfy it");
});

test("guard: the CodeBuddy host-CLI spawn skeleton has exactly ONE carrier (codebuddy-host-cli-lib.ts)", () => {
  const files = fs
    .readdirSync(SCRIPTS_DIR)
    .filter((n) => /\.(ts|mjs|js)$/.test(n) && !/\.test\./.test(n))
    .map((n) => path.join(SCRIPTS_DIR, n));
  for (const pkg of fs.readdirSync(PACKAGES_DIR, { withFileTypes: true })) {
    if (!pkg.isDirectory()) continue;
    const src = path.join(PACKAGES_DIR, pkg.name, "src");
    if (fs.existsSync(src)) walkSources(src, files);
  }
  const carriers = [];
  for (const file of files) {
    const code = codeOnlyText(fs.readFileSync(file, "utf8"));
    if (fingerprintHits(code).length > 0) carriers.push(path.relative(REPO_ROOT, file));
  }
  assert.deepEqual(
    carriers,
    [path.join("plugin", "scripts", LIB_NAME)],
    "the host-CLI spawn skeleton moved, or a private copy reappeared (semantic-dedup-scan finding " +
      "`runcli-skeleton-pair` is back). Import resolveHostCli / runHostCli from " +
      "codebuddy-host-cli-lib.ts and pass a HostCliScope instead of spawning locally.",
  );
});
