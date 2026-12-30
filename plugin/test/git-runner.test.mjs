// @test-group engine
// git-runner.test.mjs — unit tests for the shared git primitives (plugin/scripts/git-runner.ts).
//
// The point of the `ancestry` block is not "does is-ancestor work" — the two callers' own test files
// already assert that end-to-end (plugin/test/cross-machine-verify-characterization.test.mjs,
// plugin/test/direct-to-develop-bypass-check.test.mjs). It is the CONTROL on the one thing the
// extraction deliberately did NOT change and must never silently lose: the predicate answers with
// THREE states, and only the callers fold `null` (hard rule 3b — a library that folds "could not
// look" into `false` prints an instrument failure in the same shape as a real "not an ancestor").
//   found     → true / false   (git exited 0 / 1)
//   NOT found → null           (git exited ≥2, or the process never ran)
//
// The regression block is the guard that makes the extraction stick (the same shape
// plugin/test/source-text-lib.test.mjs uses for its family): the routine that reported
// `is-ancestor-pair` re-finds any surviving copy on its next pass, so the two named carriers are
// pinned to reach the shared module AND to declare no `merge-base --is-ancestor` of their own.
//
// The `hasMergeIntoIntegrationLine` block at the end covers a LATER convergence of this leaf: the
// "did this task's work land on the integration line" probe, which two readers
// (slot-refill's hasFanInMerge and over90-task-gate's makeOver90ExecutorGone) carried with different
// git incantations until finding `merge-record-probe-divergent` (runId
// `semantic-dedup-scan-1798631079045`, suggestedAction `merge`).
//
// Run: scripts/test.sh plugin/test/git-runner.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ancestry, hasMergeIntoIntegrationLine, headExists, showFile } from "../scripts/git-runner.ts";
// The TWO readers of the one question this probe answers — imported here so the parity test exercises
// the real consumers, not a re-derivation of them (finding `merge-record-probe-divergent`).
import { hasFanInMerge } from "../scripts/slot-refill.ts";
import { makeOver90ExecutorGone } from "../scripts/over90-task-gate.ts";
// The Core-layer mirror (`packages/quay/src/core/git-runner.ts`) — a DECLARED twin of the plugin
// runner, for exactly the reason `core/ancestry.ts` is one (Core cannot import the plugin tree).
import { git as coreGit } from "../../packages/quay/src/core/git-runner.ts";
import { buildNonCodeMask } from "../scripts/checker-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");

/** Every temp dir this file creates — cleaned by the single `after()` below (the carrier-array
 *  pattern, so the mkdtemp results are PAIRED and no fixture leaks into /tmp). */
const _createdDirs = [];
function mkTemp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  _createdDirs.push(dir);
  return dir;
}
after(() => {
  for (const d of _createdDirs) fs.rmSync(d, { recursive: true, force: true });
});

/** A throwaway git repo with two commits. Identity via `-c` (the runner's own env carries no
 *  user.name/email — the repo-wide convention for tests that must commit). */
function makeRepo() {
  const dir = mkTemp("git-runner-ancestry-");
  const run = (args) =>
    spawnSync("git", ["-C", dir, "-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
      encoding: "utf8",
      timeout: 30_000,
    });
  assert.equal(run(["init", "-q"]).status, 0, "git init failed");
  fs.writeFileSync(path.join(dir, "a.txt"), "one\n");
  assert.equal(run(["add", "a.txt"]).status, 0, "git add failed");
  assert.equal(run(["commit", "-q", "-m", "one"]).status, 0, "first commit failed");
  const first = run(["rev-parse", "HEAD"]).stdout.trim();
  fs.writeFileSync(path.join(dir, "a.txt"), "one\ntwo\n");
  assert.equal(run(["commit", "-q", "-am", "two"]).status, 0, "second commit failed");
  const second = run(["rev-parse", "HEAD"]).stdout.trim();
  return { dir, first, second, run };
}

// ── ancestry: the three states ────────────────────────────────────────────────────────────────

test("ancestry: an ancestor of a later commit is true", () => {
  const { dir, first, second } = makeRepo();
  assert.equal(ancestry(dir, first, second), true);
});

test("ancestry: a later commit is NOT an ancestor of an earlier one (false, not null)", () => {
  const { dir, first, second } = makeRepo();
  // The state that matters: git ANSWERED "no". This must be `false`, never folded with the null arm.
  assert.equal(ancestry(dir, second, first), false);
});

test("ancestry: a commit is its own ancestor (the same-commit case the callers rely on)", () => {
  const { dir, second } = makeRepo();
  assert.equal(ancestry(dir, second, second), true);
});

test("ancestry: an unknown object is null — the invocation could not be answered", () => {
  const { dir, second } = makeRepo();
  // `git merge-base --is-ancestor <missing> <ref>` exits ≥2, NOT 1: a library that maps every
  // non-zero exit to `false` would report a real "not an ancestor" here.
  assert.equal(ancestry(dir, "0".repeat(40), second), null);
});

test("ancestry: a directory that is not a repository is null", () => {
  const dir = mkTemp("git-runner-nonrepo-");
  assert.equal(ancestry(dir, "HEAD", "HEAD"), null);
});

// ── headExists / showFile: the byte-identical pair the two ratchet checkers carried ──────────
//
// Both checkers use `headExists` as a FAIL-CLOSED bootstrap probe (exit 2 when it is not a usable
// git worktree) and `showFile` as "the committed copy of the data file, or none". The cases below
// pin the states the extraction had to preserve, not just the happy path.

test("headExists: a usable git worktree is true", () => {
  const { dir } = makeRepo();
  assert.equal(headExists(dir), true);
});

test("headExists: a directory that is not a repository is false — git ANSWERED no", () => {
  const dir = mkTemp("git-runner-nonrepo-");
  assert.equal(headExists(dir), false);
});

test("headExists: git missing is null — the process never ran (not folded into false)", () => {
  // The arm the two callers fold themselves (`null ⇒ fail closed`). Reaching it needs a git that
  // does not exist: run the helper in a subprocess whose PATH is empty, launched by absolute path.
  const dir = mkTemp("git-runner-nogit-");
  const libPath = JSON.stringify(path.join(SCRIPTS_DIR, "git-runner.ts"));
  const script = `import { headExists } from ${libPath}; process.stdout.write(JSON.stringify(headExists(process.argv[1])));`;
  const r = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", "-e", script, dir], {
    encoding: "utf8",
    timeout: 30_000,
    env: { ...process.env, PATH: "" },
  });
  assert.equal(r.status, 0, `subprocess failed: ${r.stderr}`);
  assert.equal(r.stdout, "null", "a missing git binary must NOT read as `false` (hard rule 3b)");
});

test("showFile: returns the committed text of <ref>:<rel>", () => {
  const { dir, first } = makeRepo();
  assert.equal(showFile(dir, first, "a.txt"), "one\n");
});

test("showFile: a path absent at that ref is null", () => {
  const { dir, first } = makeRepo();
  assert.equal(showFile(dir, first, "nope.txt"), null);
});

test("showFile: an unresolvable ref is null", () => {
  const { dir } = makeRepo();
  assert.equal(showFile(dir, "0".repeat(40), "a.txt"), null);
});

// ── regression: the predicate lives in ONE place (the guard that makes the extraction stick) ──

/** The carriers that each held a copy with different plumbing before the extraction — the two the
 *  finding named. Every one must now reach git-runner.ts. */
const ANCESTRY_CARRIERS = [
  "cross-machine-verify.ts",
  "direct-to-develop-bypass-check.ts",
];

test("regression: no carrier declares its own `merge-base --is-ancestor` invocation", () => {
  // 硬规则 2 — by POSITION, not keyword: the predicate runs over the non-code mask, so the comments
  // the extraction left behind (which DO spell `merge-base --is-ancestor`) can never satisfy it,
  // while a real invocation always does.
  for (const name of ANCESTRY_CARRIERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    const mask = buildNonCodeMask(src);
    const offenders = [];
    for (const m of src.matchAll(/--is-ancestor/g)) {
      if (mask[m.index] === 0) offenders.push(src.slice(m.index, m.index + 40).split("\n")[0]);
    }
    assert.deepEqual(
      offenders,
      [],
      `${name} still invokes \`merge-base --is-ancestor\` itself (finding \`is-ancestor-pair\` is back). ` +
        `Import \`ancestry\` from ./git-runner.ts instead; if the semantics genuinely differ (e.g. a ` +
        `three-state caller that reads the exit code itself), record why in the module header.`,
    );
  }
});

test("regression: every carrier imports `ancestry` from the shared git-runner module", () => {
  for (const name of ANCESTRY_CARRIERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    assert.match(src, /from "\.\/git-runner\.ts"/, `${name} must import ./git-runner.ts`);
    assert.match(src, /\bancestry\b/, `${name} must use the shared \`ancestry\``);
  }
});

test("regression: the ONE home exports the three-state predicate", () => {
  const lib = fs.readFileSync(path.join(SCRIPTS_DIR, "git-runner.ts"), "utf8");
  assert.match(lib, /export function ancestry\b/);
  assert.match(lib, /boolean \| null/, "`ancestry` must keep the null arm — it is not a boolean fold");
});

// ── regression: headExists / showFile — the `git-showfile-headexists` extraction ──────────────
//
// The pair was byte-identical between the two ratchet checkers (the copy even said it "mirrors"
// the other), so the same guard shape as `ancestry` applies: both carriers must reach the shared
// module, neither may declare the invocation again, and the null arm must survive.

/** The two ratchet checkers that carried the pair — the files the finding named. */
const GIT_READ_CARRIERS = [
  "test-framework-policy-check.ts",
  "test-isolation-check.ts",
];

test("regression: no carrier declares its own HEAD probe or `<ref>:<path>` reader", () => {
  // 硬规则 2 — by POSITION: run over the non-code mask, so the extraction's own comments (which
  // spell these names) cannot satisfy it while a real declaration/invocation always does.
  for (const name of GIT_READ_CARRIERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    const mask = buildNonCodeMask(src);
    const offenders = [];
    for (const needle of ["rev-parse", "function gitHeadExists", "function gitShowFile"]) {
      for (const m of src.matchAll(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))) {
        if (mask[m.index] === 0) offenders.push(src.slice(m.index, m.index + 40).split("\n")[0]);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `${name} still declares/invokes a git probe of its own (finding \`git-showfile-headexists\` is back). ` +
        `Import \`headExists\` / \`showFile\` from ./git-runner.ts instead.`,
    );
  }
});

test("regression: every carrier imports `headExists` and `showFile` from the shared module", () => {
  for (const name of GIT_READ_CARRIERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    assert.match(
      src,
      /import \{[^}]*\bheadExists\b[^}]*\bshowFile\b[^}]*\} from "\.\/git-runner\.ts"/,
      `${name} must import both helpers from ./git-runner.ts`,
    );
  }
});

test("regression: the ONE home exports the pair, with `headExists` keeping its null arm", () => {
  const lib = fs.readFileSync(path.join(SCRIPTS_DIR, "git-runner.ts"), "utf8");
  assert.match(lib, /export function headExists\(root: string\): boolean \| null/);
  assert.match(lib, /export function showFile\(root: string, ref: string, rel: string\): string \| null/);
});

// ── regression: the `plugin-readheadbaseline-x4` convergence (HEAD-file baseline readers) ──────
//
// FOUR checkers each carried the same `git -C root show HEAD:<rel>` + try/catch→null bootstrap seam,
// under divergent plumbing: `checker-mechanical-spine-check` (stderr ignored, no buffer),
// `import-graph-check` (stderr INHERITED, so git's bootstrap `fatal:` leaked into the log),
// `sh-census-check` and `shipped-set-rules` (16 MiB + piped stderr). The invocation is now
// git-runner.ts's `showFile`; each caller keeps only its own baseline SCHEMA.
//
// What this guard pins (硬规则 2 — by POSITION over the non-code mask, so the convergence's own
// comments cannot satisfy it and a real re-declaration always trips it):
//   · no reader invokes `git show HEAD:<rel>` / `rev-parse --verify HEAD` itself;
//   · every reader reaches `showFile` from ./git-runner.ts.

/** The four HEAD-file baseline readers the finding named (they are NOT the `headExists` carriers). */
const HEAD_BASELINE_READERS = [
  "checker-mechanical-spine-check.ts",
  "import-graph-check.ts",
  "sh-census-check.ts",
  "shipped-set-rules.ts",
];

test("regression: no HEAD-baseline reader declares its own HEAD-file read", () => {
  // Same needle/mask shape as the `git-showfile-headexists` guard above: a needle in code position
  // is a declaration/invocation; the same words in the convergence's comments are masked out.
  const needles = ['`HEAD:', '"rev-parse", "--verify", "HEAD"', '"show",'];
  for (const name of HEAD_BASELINE_READERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    const mask = buildNonCodeMask(src);
    const offenders = [];
    for (const needle of needles) {
      for (const m of src.matchAll(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))) {
        if (mask[m.index] === 0) offenders.push(src.slice(m.index, m.index + 40).split("\n")[0]);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `${name} still declares/invokes a HEAD-file read of its own (finding \`plugin-readheadbaseline-x4\` ` +
        `is back). Import \`showFile\` / \`headExists\` from ./git-runner.ts instead.`,
    );
  }
});

test("regression: every HEAD-baseline reader reaches `showFile` from the shared module", () => {
  for (const name of HEAD_BASELINE_READERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    assert.match(
      src,
      /import \{[^}]*\bshowFile\b[^}]*\} from "\.\/git-runner\.ts"/,
      `${name} must import showFile from ./git-runner.ts`,
    );
  }
});

test("regression: the shared reader applies ONE maxBuffer policy, not the spawnSync default", () => {
  const lib = fs.readFileSync(path.join(SCRIPTS_DIR, "git-runner.ts"), "utf8");
  // A default-buffer read would fold an oversized baseline into `status: -1` ⇒ null ⇒ a silently
  // raised bootstrap, indistinguishable from "HEAD has no baseline yet" (硬规则 3b).
  assert.match(lib, /const SHOW_FILE_MAX_BUFFER = \d+ \* 1024 \* 1024;/);
  assert.match(lib, /function showFile\([\s\S]*?maxBuffer: SHOW_FILE_MAX_BUFFER/);
});

// ── regression: the `git-wrapper-eight-contracts` convergence (the runner itself, both layers) ──
//
// FOURTEEN modules each reached git through a private wrapper around the SAME invocation
// (`spawnSync("git", ["-C", root, …])`) with their own fold, their own `quotepath` choice and their
// own never-ran convention. The extraction folded the INVOCATION onto two declared mirrors —
//   plugin/scripts/git-runner.ts           (the plugin tree; vendored/standalone)
//   packages/quay/src/kernel/git-runner.ts (the `packages/quay` graph; `core/git-runner.ts` re-exports it)
// — and left each caller's fold in place, because the conservative direction differs per caller.
//
// The SECOND wave (finding `git-spawn-helper-nine-files`, runId
// `semantic-dedup-scan-1797766620698`) found two more modules that still started git themselves:
// `execution-throughput-profile.ts` (a raw `execFileSync` with a 1 GiB buffer, which ALSO omitted
// `core.quotepath=false` on its path reads) and `domain/control-state.ts` (an inline `spawnSync`
// closure). The former joined the plugin carrier list below; the latter reaches the same leaf from
// `domain/` — the reason the implementation lives in `kernel/` (P2 of
// `packages/quay/test/domain-layer.test.mjs` forbids `domain/ → ../core/`).
//
// What this guard pins (硬规则 2 — by POSITION, over the non-code mask, so the comments the
// extraction left behind can never satisfy OR defeat it):
//   · no carrier invokes git itself any more;
//   · every carrier reaches the shared runner;
//   · the shared leaf really is a mirror of the plugin runner (quotepath off, never-ran = -1).

const CORE_SRC = path.join(REPO_ROOT, "packages", "quay", "src");

/** The eleven plugin carriers the two findings named (`plugin/scripts/<name>`). */
const GIT_WRAPPER_CARRIERS = [
  "conflict-resolution-rules.ts",
  "defect-latency-pair.ts",
  "dev-stats-collect.ts",
  "direct-to-develop-bypass-check.ts",
  "execution-throughput-profile.ts",
  "freshness-producer-coverage-check.ts",
  "gate-script-base.ts",
  "goal-driver.ts",
  "integration-batch-merge.ts",
  "phase-declare.ts",
  "test-group-downgrade-check.ts",
];

/** The four Core carriers the finding named (repo-relative). */
const CORE_GIT_WRAPPER_CARRIERS = [
  "core/branch-model.ts",
  "fan-in/ff-merge.ts",
  "goal-merge.ts",
  "init/delivery-surface.ts",
];

/** The `domain/` carrier (finding `git-spawn-helper-nine-files`): it may NOT reach
 *  `../core/git-runner.ts` (domain sits below core — `domain-layer.test.mjs` P2), so it reaches the
 *  same one implementation through the `kernel/` leaf. */
const DOMAIN_GIT_WRAPPER_CARRIERS = ["domain/control-state.ts"];

/** The ONE documented exception, counted rather than waved through: `readTaskBodies` feeds a
 *  BINARY stdin batch protocol (`git cat-file --batch`) and consumes raw Buffers indexed by BYTE
 *  size — a shape the text runner (`{status, stdout: string, stderr: string}`) cannot express.
 *  A second occurrence ANYWHERE (including a second one here) reds the guard. */
const DOCUMENTED_GIT_INVOCATIONS = new Map([["defect-latency-pair.ts", 1]]);

/** Every spelling of "this module runs git itself". */
const GIT_INVOCATION_RES = [
  /spawnSync\(\s*["']git["']/g,
  /execFileSync\(\s*["']git["']/g,
  /execSync\(\s*[`"']git\s/g,
  /spawn\(\s*["']git["']/g,
];

function codeOffences(src, res) {
  const mask = buildNonCodeMask(src);
  const out = [];
  for (const re of res) {
    for (const m of src.matchAll(re)) {
      if (mask[m.index] === 0) out.push(src.slice(m.index, m.index + 48).split("\n")[0]);
    }
  }
  return out;
}

test("regression: no plugin carrier runs git itself (the finding's named 10)", () => {
  for (const name of GIT_WRAPPER_CARRIERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    const offenders = codeOffences(src, GIT_INVOCATION_RES);
    const allowed = DOCUMENTED_GIT_INVOCATIONS.get(name) ?? 0;
    assert.equal(
      offenders.length,
      allowed,
      `${name} still runs git itself (finding \`git-wrapper-eight-contracts\` is back): ${JSON.stringify(offenders)}. ` +
        `Import \`git\` from ./git-runner.ts and keep only your fold; if the invocation genuinely cannot use ` +
        `the shared runner (binary/stdin/streaming), record it in DOCUMENTED_GIT_INVOCATIONS with the reason.`,
    );
  }
});

test("regression: every plugin carrier reaches the shared runner", () => {
  for (const name of GIT_WRAPPER_CARRIERS) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    assert.match(
      src,
      /import \{[^}]*\bgit as runGit\b[^}]*\} from "\.\/git-runner\.ts"/,
      `${name} must import \`git as runGit\` from ./git-runner.ts`,
    );
  }
});

test("regression: no Core carrier runs git itself (the finding's named 4)", () => {
  for (const rel of CORE_GIT_WRAPPER_CARRIERS) {
    const src = fs.readFileSync(path.join(CORE_SRC, rel), "utf8");
    const offenders = codeOffences(src, GIT_INVOCATION_RES);
    assert.deepEqual(
      offenders,
      [],
      `packages/quay/src/${rel} still runs git itself (finding \`git-wrapper-eight-contracts\` is back). ` +
        `Import \`git\` from the Core leaf (${rel.startsWith("core/") ? "./git-runner.ts" : "../core/git-runner.ts"}).`,
    );
  }
});

/** Where a Core file must reach the leaf FROM — same-directory for `core/`, and `./core/…` for a
 *  `src/` root file, `../core/…` one level down. (The placement is load-bearing: `core/` keeps the
 *  branch-model import edge-free, and the other two specifiers are edges that already exist.) */
function coreLeafSpec(rel) {
  if (rel.startsWith("core/")) return "./git-runner.ts";
  return rel.includes("/") ? "../core/git-runner.ts" : "./core/git-runner.ts";
}

test("regression: every Core carrier reaches the Core leaf", () => {
  for (const rel of CORE_GIT_WRAPPER_CARRIERS) {
    const src = fs.readFileSync(path.join(CORE_SRC, rel), "utf8");
    const spec = coreLeafSpec(rel);
    assert.match(
      src,
      new RegExp(`import \\{ git as runGit \\} from "${spec.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`),
      `packages/quay/src/${rel} must import \`git as runGit\` from ${spec}`,
    );
  }
});

test("regression: the `domain/` carrier runs git through the shared leaf too (the second wave)", () => {
  for (const rel of DOMAIN_GIT_WRAPPER_CARRIERS) {
    const src = fs.readFileSync(path.join(CORE_SRC, rel), "utf8");
    const offenders = codeOffences(src, GIT_INVOCATION_RES);
    assert.deepEqual(
      offenders,
      [],
      `packages/quay/src/${rel} still runs git itself (finding \`git-spawn-helper-nine-files\` is back): ` +
        `${JSON.stringify(offenders)}. Import \`git as runGit\` from "../kernel/git-runner.ts" — NOT from ` +
        `../core/git-runner.ts, which domain-layer.test.mjs P2 forbids (domain sits below core).`,
    );
    assert.match(
      src,
      /import \{ git as runGit \} from "\.\.\/kernel\/git-runner\.ts"/,
      `packages/quay/src/${rel} must import \`git as runGit\` from ../kernel/git-runner.ts`,
    );
  }
});

test("regression: the Core leaf is a declared MIRROR of the plugin runner (quotepath off, never-ran = -1)", () => {
  const pluginLib = fs.readFileSync(path.join(SCRIPTS_DIR, "git-runner.ts"), "utf8");
  // The implementation of the Core-graph leaf lives in `kernel/` (the domain consumer cannot reach
  // `core/`); `core/git-runner.ts` is a re-export shim on the path the four carriers already use.
  const kernelLib = fs.readFileSync(path.join(CORE_SRC, "kernel", "git-runner.ts"), "utf8");
  const coreShim = fs.readFileSync(path.join(CORE_SRC, "core", "git-runner.ts"), "utf8");
  for (const [label, lib] of [["plugin/scripts/git-runner.ts", pluginLib], ["packages/quay/src/kernel/git-runner.ts", kernelLib]]) {
    assert.match(lib, /["']core\.quotepath=false["']/, `${label} must disable C-quoting on its one git exit`);
    assert.match(lib, /status: r\.status \?\? -1/, `${label} must keep the never-ran arm (-1), not fold it to an exit code`);
    assert.match(lib, /export function git\(/, `${label} must export the one runner`);
  }
  assert.match(
    coreShim,
    /export \{[^}]*\bgit\b[^}]*\} from "\.\.\/kernel\/git-runner\.ts"/,
    "packages/quay/src/core/git-runner.ts must RE-EXPORT the kernel leaf, not carry a second implementation",
  );
  // 硬规则 2 by POSITION: the shim may not start a git of its own.
  assert.deepEqual(codeOffences(coreShim, GIT_INVOCATION_RES), [], "the core/ shim must hold no invocation");
});

test("Core git-runner: a real invocation returns status/stdout, and quotepath stays OFF", () => {
  const { dir } = makeRepo();
  // A non-ASCII path is returned RAW (the flag the two layers must agree on).
  const name = "任务-ünïcode.txt";
  fs.writeFileSync(path.join(dir, name), "x\n");
  assert.equal(spawnSync("git", ["-C", dir, "-c", "user.email=t@example.com", "-c", "user.name=t", "add", name]).status, 0);
  assert.equal(spawnSync("git", ["-C", dir, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "-m", "u"]).status, 0);
  const r = coreGit(dir, ["ls-tree", "-r", "--name-only", "HEAD"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n"), ["a.txt", name], "the Core runner must not C-quote non-ASCII paths");
});

test("Core git-runner: a non-repository directory is a non-zero STATUS, never a throw or an empty success", () => {
  const dir = mkTemp("core-git-runner-nonrepo-");
  const r = coreGit(dir, ["rev-parse", "HEAD"]);
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, "");
  assert.notEqual(r.stderr, "", "git's own explanation must survive the runner (the fold is the caller's)");
});

// ── hasMergeIntoIntegrationLine: the ONE record of "did this task's work land" ───────────────────
//
// (finding `merge-record-probe-divergent`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798631079045`, suggestedAction `merge`.) The question "was this task's work
// merged" had TWO implementations, with different git incantations:
//   slot-refill.ts        `log <integrationRef> --merges --grep <id>`       — reachability + bare id
//   over90-task-gate.ts   `log --all            --merges --grep task/<id>`  — existence  + branch name
// so the two readers could answer differently about the SAME task. The discriminating fixture is the
// one below: every worker merges `develop` into its own `task/<id>` branch BEFORE fan-in, so
// `Merge branch 'develop' into task/<id>` exists on the task branch even when the fan-in never lands.
// To the `--all` read that task had LANDED; to the integration-line read it had not. One of those
// answers permanently strands a dispatchable task (slot-refill's use) or silences a stuck task's 90m
// alarm (over90's use) — which is why the two now ask ONE implementation.
//
// The retired incantation stays in these tests as the RED-before CONTROL: the fixtures must make it
// DISAGREE, otherwise the parity assertion below would be vacuous (a probe that answers "false" to
// everything would also "agree").

/** The RETIRED pre-fix read (`git log --all --merges --grep task/<id>`) — test-control only. */
function legacyAllRefsRead(dir, id) {
  const r = spawnSync("git", ["-C", dir, "log", "--all", "--format=%H", "--merges", "--grep", `task/${id}`], {
    encoding: "utf8",
    timeout: 30_000,
  });
  return r.stdout.trim().length > 0;
}

/** Shape A / shape B fixture. `develop` is the integration line; `task/<id>` carries the worker's own
 *  pre-fan-in `Merge branch 'develop' into task/<id>` (it names the id, and it is the ONLY commit that
 *  ever does). Shape B then ff-lands that branch on `develop` and DELETES it — the durable case
 *  `isBranchMerged` cannot see (it needs the branch ref to exist). HEAD ends on `develop`, so the
 *  `isBranchMerged` arm never decides the over90 result in either shape.
 *  `fanInMessage` overrides the landing message (the adhoc `merge: <id> — …` fan-in format), and
 *  `preFanInMerge: false` drops the worker's own merge so a message-only difference can be observed
 *  in isolation (nothing in that repo mentions `task/<id>` at all). */
function makeMergeRecordFixture({ landed, fanInMessage = null, preFanInMerge = true } = {}) {
  const dir = mkTemp(landed ? "merge-record-landed-" : "merge-record-stranded-");
  const run = (args) => {
    const r = spawnSync("git", ["-C", dir, "-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
      encoding: "utf8",
      timeout: 30_000,
    });
    assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout;
  };
  const id = "gap-merge-record-fixture";
  run(["init", "-q"]);
  fs.writeFileSync(path.join(dir, "base.txt"), "base\n");
  run(["add", "-A"]);
  run(["commit", "-qm", "base"]);
  run(["branch", "-M", "develop"]);
  run(["checkout", "-qb", `task/${id}`]);
  fs.writeFileSync(path.join(dir, "work.ts"), "// task work\n");
  run(["add", "-A"]);
  run(["commit", "-qm", "task work"]);
  if (preFanInMerge) {
    run(["checkout", "-q", "develop"]);
    fs.writeFileSync(path.join(dir, "dev.ts"), "// develop work\n");
    run(["add", "-A"]);
    run(["commit", "-qm", "develop work"]);
    run(["checkout", "-q", `task/${id}`]);
    run(["merge", "--no-ff", "develop", "-m", `Merge branch 'develop' into task/${id}`]);
  }
  run(["checkout", "-q", "develop"]);
  if (landed) {
    if (fanInMessage === null) {
      run(["merge", "--ff-only", `task/${id}`]);
    } else {
      run(["merge", "--no-ff", `task/${id}`, "-m", fanInMessage]);
    }
    run(["branch", "-D", `task/${id}`]);
  }
  return { dir, id, run };
}

test("hasMergeIntoIntegrationLine: three states — landed ⇒ true, git answered none ⇒ false, could-not-ask ⇒ null", () => {
  const stranded = makeMergeRecordFixture({ landed: false });
  const landed = makeMergeRecordFixture({ landed: true });
  const id = stranded.id;
  assert.equal(hasMergeIntoIntegrationLine(stranded.dir, id), false,
    "a task-branch-only pre-fan-in merge is NOT a landing (git answered: no naming merge is an ancestor of develop)");
  assert.equal(hasMergeIntoIntegrationLine(landed.dir, id), true,
    "the SAME commit becomes a landing once it is reachable from develop — the assertion above is about reachability, not about the message");
  assert.equal(hasMergeIntoIntegrationLine(landed.dir, "gap-nonexistent-xyz"), false,
    "negative control on the SAME fixture: a real `false`, not a broken read answering false to everything");
  // NOT-ASKED is its own state (hard rule 3b): an absent integration ref is `null`, never `false`.
  assert.equal(hasMergeIntoIntegrationLine(landed.dir, id, "no-such-integration-line"), null,
    "an absent ref is NOT-EVALUATED (null), not `false` — the fold belongs to each caller");
  const nonRepo = mkTemp("merge-record-nonrepo-");
  assert.equal(hasMergeIntoIntegrationLine(nonRepo, id), null,
    "a non-repository directory is likewise null: git could not be asked");
  assert.equal(legacyAllRefsRead(stranded.dir, id), true,
    "RED-before control: the retired `--all` read calls the same never-landed task LANDED — without this the parity test would be vacuous");
});

test("hasMergeIntoIntegrationLine: the BARE id catches the adhoc `merge: <id> — …` fan-in that a `task/<id>` branch-name grep misses", () => {
  const { dir, id } = makeMergeRecordFixture({
    landed: true,
    preFanInMerge: false,
    fanInMessage: "merge: gap-merge-record-fixture — adhoc fan-in",
  });
  assert.equal(hasMergeIntoIntegrationLine(dir, id), true, "an adhoc fan-in message naming the bare id is a landing");
  const branchNameGrep = spawnSync("git", ["-C", dir, "log", "develop", "--format=%H", "--merges", "--grep", `task/${id}`], {
    encoding: "utf8",
    timeout: 30_000,
  }).stdout.trim();
  assert.equal(branchNameGrep, "",
    "the branch-name grep alone finds nothing here — this is the OTHER direction of disagreement the single probe closes");
});

test("MERGE-RECORD PROBE PARITY: both readers of 'did this task's work land' give the SAME answer on the same repo", () => {
  for (const landed of [false, true]) {
    const { dir, id } = makeMergeRecordFixture({ landed });
    const expected = landed;
    const label = landed ? "landed (ff-merged on develop, branch deleted)" : "never landed (pre-fan-in merge only)";
    const probe = hasMergeIntoIntegrationLine(dir, id);
    const slotRefill = hasFanInMerge(dir, id);
    const over90 = makeOver90ExecutorGone(dir)({ taskId: id });
    assert.equal(probe, expected, `[${label}] the shared probe answers ${expected}`);
    assert.equal(slotRefill, expected, `[${label}] slot-refill's fan-in signal agrees with the shared probe`);
    assert.equal(over90.gone, expected, `[${label}] over90-task-gate's executor-gone probe agrees with the shared probe`);
    // Shape B must be decided by the DURABLE RECORD arm, not by the still-existing-branch arm: the
    // fixture deletes task/<id>, so `isBranchMerged` cannot be the reason.
    assert.equal(over90.reason, landed ? "merge-record" : "no-positive-done-evidence",
      `[${label}] the over90 verdict comes from the durable merge record (branch is gone in shape B)`);
    const legacy = legacyAllRefsRead(dir, id);
    if (!landed) {
      assert.notEqual(legacy, slotRefill,
        "RED-before control: on the never-landed shape the retired `--all` read DISAGREES with the live reader — " +
        "this is the finding's actual defect, and it is what the single probe removes");
    }
  }
});

/** "This module builds its own merge-history argv": the match starts at the ARGV ARRAY's opening
 *  bracket, which is CODE — so `codeOffences`' non-code mask (comments AND string literals are masked)
 *  can neither be satisfied nor defeated by a comment mentioning `--merges`. ⚠️ Matching the quoted
 *  flag alone would be VACUOUS here: the mask marks string-literal contents non-code, so
 *  `/["']--grep["']/` can never be an offence (measured — it reported 0 on a file that still carried
 *  the flag, hard rule 4). */
const MERGE_HISTORY_ARGV_RE = /\[[^\]]*["']--merges["']/g;

test("regression: neither reader re-declares its own merge-history git invocation (finding `merge-record-probe-divergent`)", () => {
  // ZERO-COUNT CONTROL (hard rule 2, the zero half): the predicate must flag a KNOWN-TRUE sample —
  // the retired incantation — or a vacuous check would report "no copies" for the real files too.
  const KNOWN_TRUE = 'execFileSync("git", ["-C", root, "log", "--all", "--format=%H", "--merges", "--grep", branch]);';
  assert.equal([...KNOWN_TRUE.matchAll(MERGE_HISTORY_ARGV_RE)].length, 1,
    "the offence predicate must flag the retired `--all --merges` argv (zero-count control)");
  // …and must NOT flag a comment that merely talks about it (POSITION, hard rule 2).
  assert.equal([...("// the old read was `log --all --merges --grep task/<id>`\nconst x = 1;").matchAll(MERGE_HISTORY_ARGV_RE)].length, 0,
    "a comment naming the retired flags is not an offence");
  for (const name of ["slot-refill.ts", "over90-task-gate.ts"]) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8");
    assert.match(src, /import \{[^}]*\bhasMergeIntoIntegrationLine\b[^}]*\} from "\.\/git-runner\.ts"/,
      `${name} must reach the ONE merge-history probe in ./git-runner.ts (a private copy is the finding returning)`);
    const offenders = codeOffences(src, [MERGE_HISTORY_ARGV_RE]);
    assert.deepEqual(offenders, [],
      `${name} still builds its own history query (${JSON.stringify(offenders)}) — ask hasMergeIntoIntegrationLine instead`);
  }
  const over90 = fs.readFileSync(path.join(SCRIPTS_DIR, "over90-task-gate.ts"), "utf8");
  assert.deepEqual(codeOffences(over90, GIT_INVOCATION_RES), [],
    "over90-task-gate.ts must not run git itself any more (it reads the shared probe)");
});

