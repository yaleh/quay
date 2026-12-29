// @test-group engine
// release-model-check.test.mjs — tests for the GENERAL release-branch-model meter
// (tasks/gap-release-branch-model-hardcoded-not-configurable).
//
// THE DEFECT THIS CARRIER CLOSES: quay's release model (which branch releases advance, which branch
// they are cut from, which names are release-shaped, what a version tag looks like) lived only as
// literals in quay's own private scripts, so a second quay-driven project could not DECLARE its own
// model and have the invariant checked. This file holds the meter's load-bearing properties:
//
//   (a) FOUR mutually-exclusive readings — pass (0), fail (1), not-evaluated (3), and
//       not-configured (4). The task's AC is exactly that 「没配」/「合格」/「不合格」/「无法评估」
//       do not share a value; the negative control is that a repo with NO `release:` section reads
//       `not-configured`, ⛔ never `pass`.
//   (b) THE MODEL IS DECLARED, NOT HARDCODED — a fixture using `line: main`, `globs: ["rel/*"]` and
//       `tag_prefix: ""` passes with `main`/`1.0.0`, which the historical `master`/`v` literals could
//       never produce.
//   (c) THE FAILURE ARM CAN TAKE FALSE (hard rule 4) — the same fixture gains a commit past its tag
//       and flips to `fail`. A criterion that can only pass is an echo, not a measurement.
//   (d) UNREADABLE ≠ DEFAULT (hard rule 3b) — a present-but-malformed `release:` section is
//       `not-evaluated`, ⛔ never the defaults.
//   (e) THE TWO-LAYER COPY CANNOT DRIFT — the shipped `parseReleaseConfig` (plugin/scripts) and the
//       product `parseReleaseConfig` (packages/quay/src) must be the SAME TEXT (comments aside) AND
//       answer identically over a generated corpus, with the exercised arm set ENUMERATED. This is
//       the guard for the twin reader the two-layer design requires (routine `semantic-dedup-scan`
//       finding `parse-release-config-twin`).
//   (f) `--print-model` is the seam the shell / .mjs carriers read, so they cannot disagree with the
//       meter about the declared model.
//
// All fixtures are self-contained temp git repos + temp config files; nothing in the real checkout is
// mutated (R3 test-isolation).
//
// Run:
//   scripts/test.sh plugin/test/release-model-check.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..", "..");
const SCRIPT = join(repoRoot, "plugin", "scripts", "release-model-check.ts");

const IDENTITY_ENV = {
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

function git(cwd, ...args) {
  const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: { ...process.env, ...IDENTITY_ENV } });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function run(args, opts = {}) {
  const res = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", SCRIPT, ...args], {
    encoding: "utf8",
    ...opts,
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function cleanup(dir) {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* best-effort */ }
}

/** A temp git repo with one commit on `branch`, plus an optional `.quay/config.yml`. */
function makeRepo({ branch = "main", config = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), "release-model-check-"));
  assert.equal(git(root, "init", "-q", "-b", branch).status, 0, "git init must succeed");
  writeFileSync(join(root, "README.md"), "fixture\n");
  assert.equal(git(root, "add", "README.md").status, 0);
  assert.equal(git(root, "commit", "-q", "-m", "fixture: initial commit").status, 0);
  if (config !== null) {
    mkdirSync(join(root, ".quay"), { recursive: true });
    writeFileSync(join(root, ".quay", "config.yml"), config);
  }
  return root;
}

function commitTo(root, file, msg) {
  writeFileSync(join(root, file), msg + "\n");
  assert.equal(git(root, "add", file).status, 0);
  assert.equal(git(root, "commit", "-q", "-m", msg).status, 0);
}

const CUSTOM = [
  "release:",
  '  line: "main"',
  '  baseline: "trunk"',
  '  globs: ["rel/*"]',
  '  tag_prefix: ""',
  '  advance: "manual"',
  "",
].join("\n");

// Every glob starts with `*` ⇒ the derived prefix is the EMPTY string. Used to pin that the seam's
// `branch_prefix=` line is judged by PRESENCE, not by emptiness (硬规则 3b): absent means "this
// reader predates the seam", empty means "the declared model derives no literal prefix".
const WILDCARD = [
  "release:",
  '  line: "main"',
  '  baseline: "trunk"',
  '  globs: ["*"]',
  '  tag_prefix: "v"',
  '  advance: "manual"',
  "",
].join("\n");

function parseJson(out) {
  return JSON.parse(out.trim());
}

// ── (a) the four states do not share a value ────────────────────────────────────────────────────

test("NOT-CONFIGURED (exit 4) is its own reading — a repo with no release: section is ⛔ not a pass", () => {
  const root = makeRepo();
  try {
    const r = run(["--root", root, "--json"]);
    assert.equal(r.status, 4, `expected the not-configured exit code, got ${r.status}: ${r.stdout}${r.stderr}`);
    const o = parseJson(r.stdout);
    assert.equal(o.status, "not-configured");
    assert.equal(o.evaluated, false, "not-configured is NOT an evaluation — the project declared nothing");
    assert.notEqual(o.status, "pass");
    assert.notEqual(o.status, "not-evaluated");
  } finally {
    cleanup(root);
  }
});

test("PASS (exit 0) — the declared line stands on a tag of the declared shape", () => {
  const root = makeRepo({ config: CUSTOM });
  try {
    assert.equal(git(root, "tag", "1.0.0").status, 0);
    const r = run(["--root", root, "--json"]);
    assert.equal(r.status, 0, `expected pass: ${r.stdout}${r.stderr}`);
    const o = parseJson(r.stdout);
    assert.equal(o.status, "pass");
    assert.equal(o.evaluated, true);
    assert.deepEqual(o.config.globs, ["rel/*"]);
    assert.equal(o.config.line, "main");
    assert.equal(o.config.tag_prefix, "");
    assert.ok(o.invariants.every((i) => i.state === "pass" || i.state === "skipped"), JSON.stringify(o.invariants));
  } finally {
    cleanup(root);
  }
});

test("FAIL (exit 1) — a commit landed ON the line past the tag (the criterion can take false)", () => {
  const root = makeRepo({ config: CUSTOM });
  try {
    assert.equal(git(root, "tag", "1.0.0").status, 0);
    commitTo(root, "direct.txt", "direct commit on the release line");
    const r = run(["--root", root, "--json"]);
    assert.equal(r.status, 1, `expected fail: ${r.stdout}${r.stderr}`);
    const o = parseJson(r.stdout);
    assert.equal(o.status, "fail");
    assert.equal(o.evaluated, true);
    const parked = o.invariants.find((i) => i.id === "line-parked-on-tag");
    assert.equal(parked.state, "fail");
    assert.match(parked.detail, /NO tag/);
  } finally {
    cleanup(root);
  }
});

test("NOT-EVALUATED (exit 3) — a present-but-malformed release: section is ⛔ never the defaults", () => {
  const root = makeRepo({ config: "release:\n  line: \"\"\n  baseline: \"develop\"\n" });
  try {
    const r = run(["--root", root, "--json"]);
    assert.equal(r.status, 3, `expected not-evaluated: ${r.stdout}${r.stderr}`);
    const o = parseJson(r.stdout);
    assert.equal(o.status, "not-evaluated");
    assert.equal(o.evaluated, false);
    assert.match(o.reason, /release\.line/);
  } finally {
    cleanup(root);
  }
});

test("all four readings are pairwise distinct (status AND exit code)", () => {
  const seen = new Set();
  const roots = [];
  try {
    const notConfigured = makeRepo();
    roots.push(notConfigured);
    seen.add(`${run(["--root", notConfigured, "--json"]).status}:not-configured`);

    const passing = makeRepo({ config: CUSTOM });
    roots.push(passing);
    git(passing, "tag", "1.0.0");
    seen.add(`${run(["--root", passing, "--json"]).status}:pass`);

    const failing = makeRepo({ config: CUSTOM });
    roots.push(failing);
    git(failing, "tag", "1.0.0");
    commitTo(failing, "x.txt", "past the tag");
    seen.add(`${run(["--root", failing, "--json"]).status}:fail`);

    const unreadable = makeRepo({ config: "release:\n  line: \"\"\n" });
    roots.push(unreadable);
    seen.add(`${run(["--root", unreadable, "--json"]).status}:not-evaluated`);

    assert.equal(seen.size, 4, `the four states must be distinguishable, got ${[...seen].join(" | ")}`);
    assert.deepEqual([...seen].sort(), [
      "0:pass",
      "1:fail",
      "3:not-evaluated",
      "4:not-configured",
    ]);
  } finally {
    for (const r of roots) cleanup(r);
  }
});

// ── (d) unreadable ≠ default, and the config-reader seam ────────────────────────────────────────

test("--print-model reports source=config|default, and an unreadable section exits 3 (⛔ no silent default)", () => {
  const configured = makeRepo({ config: CUSTOM });
  const plain = makeRepo();
  const broken = makeRepo({ config: "release:\n  line: \"\"\n" });
  const wildcard = makeRepo({ config: WILDCARD });
  try {
    const c = run(["--print-model", "--root", configured]);
    assert.equal(c.status, 0, c.stderr);
    assert.match(c.stdout, /#source=config/);
    assert.match(c.stdout, /^line=main$/m);
    assert.match(c.stdout, /^baseline=trunk$/m);
    assert.match(c.stdout, /^glob=rel\/\*$/m);
    // The release-branch prefix is DERIVED HERE and carried to the plain-ESM carriers
    // (`release-cut.mjs`) on this line — the one derivation, not a copy in the carrier
    // (routine `semantic-dedup-scan`, finding `release-branch-prefix`).
    assert.match(c.stdout, /^branch_prefix=rel\/$/m);

    const d = run(["--print-model", "--root", plain]);
    assert.equal(d.status, 0, d.stderr);
    assert.match(d.stdout, /#source=default/);
    assert.match(d.stdout, /^line=master$/m, "the historical model is the fallback for carriers, but source says default");

    // EMPTY ≠ ABSENT: the line is printed even when the derivation yields "". A carrier that judged
    // this by emptiness would refuse a legitimate model; one that judged an absent line as "no
    // prefix" would silently invent one (硬规则 3b).
    const w = run(["--print-model", "--root", wildcard]);
    assert.equal(w.status, 0, w.stderr);
    assert.match(w.stdout, /^glob=\*$/m);
    assert.match(w.stdout, /^branch_prefix=$/m, "an EMPTY derivation is still a PRESENT line");

    const b = run(["--print-model", "--root", broken]);
    assert.equal(b.status, 3, "a present-but-unreadable section must not fall back to defaults");
    assert.match(b.stderr, /release-model-unreadable/);
  } finally {
    cleanup(configured);
    cleanup(plain);
    cleanup(broken);
    cleanup(wildcard);
  }
});

// ── (c) the advance=ci arm really consumes the workflow judge ───────────────────────────────────

test("advance=ci is judged by the release workflow; a missing workflow is NOT-EVALUATED, not a pass", () => {
  const cfg = [
    "release:",
    '  line: "main"',
    '  baseline: "trunk"',
    '  globs: ["rel/*"]',
    '  tag_prefix: ""',
    '  advance: "ci"',
    "",
  ].join("\n");
  const root = makeRepo({ config: cfg });
  try {
    git(root, "tag", "1.0.0");
    // The ci-advance model says CI advances the REMOTE line and the local line mirrors it; a
    // complete fixture therefore carries origin/main at the same commit, so `line-not-stale` can
    // judge (it is `not-evaluated`, ⛔ not `pass`, when the remote mirror is absent — 硬规则 3b).
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
    const missing = run(["--root", root, "--json"]);
    assert.equal(missing.status, 3, `an absent workflow cannot license a pass: ${missing.stdout}${missing.stderr}`);
    const mo = parseJson(missing.stdout);
    assert.equal(mo.invariants.find((i) => i.id === "advance-ci-needs").state, "not-evaluated");

    mkdirSync(join(root, ".github", "workflows"), { recursive: true });
    writeFileSync(
      join(root, ".github", "workflows", "release.yml"),
      [
        "jobs:",
        "  verify:",
        "    runs-on: ubuntu-latest",
        "  create-github-release:",
        "    needs: [verify]",
        "    runs-on: ubuntu-latest",
        "  advance-master:",
        "    needs: [verify, create-github-release]",
        "    runs-on: ubuntu-latest",
        "",
      ].join("\n"),
    );
    const covered = run(["--root", root, "--json"]);
    assert.equal(covered.status, 0, `a covered workflow must pass: ${covered.stdout}${covered.stderr}`);
    assert.equal(parseJson(covered.stdout).invariants.find((i) => i.id === "advance-ci-needs").state, "pass");

    writeFileSync(
      join(root, ".github", "workflows", "release.yml"),
      ["jobs:", "  verify:", "    runs-on: ubuntu-latest", "  advance-master:", "    runs-on: ubuntu-latest", ""].join("\n"),
    );
    const uncovered = run(["--root", root, "--json"]);
    assert.equal(uncovered.status, 1, `an uncovered advancing job must be RED: ${uncovered.stdout}${uncovered.stderr}`);
    assert.equal(parseJson(uncovered.stdout).invariants.find((i) => i.id === "advance-ci-needs").state, "fail");
  } finally {
    cleanup(root);
  }
});

// ── (g) line-not-stale: a local line BEHIND origin/<line> is a stale fossil, ⛔ not a pass ──────

test("line-not-stale: a local line BEHIND origin/<line> flips to FAIL while line-parked-on-tag stays green", () => {
  const cfg = [
    "release:",
    '  line: "main"',
    '  baseline: "trunk"',
    '  globs: ["rel/*"]',
    '  tag_prefix: ""',
    '  advance: "ci"',
    "",
  ].join("\n");
  const root = makeRepo({ config: cfg });
  try {
    mkdirSync(join(root, ".github", "workflows"), { recursive: true });
    writeFileSync(
      join(root, ".github", "workflows", "release.yml"),
      [
        "jobs:",
        "  verify:",
        "    runs-on: ubuntu-latest",
        "  advance-master:",
        "    needs: [verify]",
        "    runs-on: ubuntu-latest",
        "",
      ].join("\n"),
    );
    git(root, "tag", "1.0.0");
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");

    // Baseline: local == origin/main ⇒ the mirror is synced ⇒ pass.
    const green = run(["--root", root, "--json"]);
    assert.equal(green.status, 0, `a synced mirror must pass: ${green.stdout}${green.stderr}`);
    assert.equal(parseJson(green.stdout).invariants.find((i) => i.id === "line-not-stale").state, "pass");

    // Injection: CI advances origin/main past the local line; local main stays on its old tag.
    commitTo(root, "advance.txt", "a commit only the remote line carries");
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(root, "reset", "-q", "--hard", "1.0.0");

    const stale = run(["--root", root, "--json"]);
    assert.equal(stale.status, 1, `a local line behind origin/main must be RED: ${stale.stdout}${stale.stderr}`);
    const j = parseJson(stale.stdout);
    const ns = j.invariants.find((i) => i.id === "line-not-stale");
    assert.equal(ns.state, "fail");
    assert.match(ns.detail, /behind origin\/main/);
    // The stale tip still passes the OLD invariant — that is exactly the blind spot this closes
    // (gap-master-not-advanced-after-green-releases: v0.8.0 qualifies as "parked on a tag").
    assert.equal(j.invariants.find((i) => i.id === "line-parked-on-tag").state, "pass");
  } finally {
    cleanup(root);
  }
});

// ── (e) the two-layer copy cannot drift ─────────────────────────────────────────────────────────
//
// routine `semantic-dedup-scan`, finding `parse-release-config-twin` (runId
// `semantic-dedup-scan-1798544557602`, dupKind `divergent-implementation`): the shipped judge
// (`plugin/scripts/release-model-check.ts`) and the product judge
// (`packages/quay/src/core/config.ts`) carried the same arm names with NON-IDENTICAL bodies, so a
// checker and Core could answer differently about what a valid `release:` block is.
//
// The disposition is the PINNED-MIRROR one, not deletion (the shipped meter runs from the plugin
// alone and cannot import the product tree, so both homes are load-bearing):
//   ① BODY IDENTITY — comment-masked and whitespace-normalized, the two bodies are the SAME TEXT.
//      There is no arm the two homes can disagree about, and editing one alone goes red HERE.
//   ② AGREEMENT — a GENERATED corpus (per-key value domain × base + pairwise cross-products, ~1.7k
//      inputs) through each module's own exported surface answers identically, and the set of
//      distinct outcomes is ENUMERATED (硬规则 3): dropping an arm from the corpus is visible, not
//      a silently narrower green.
//   ③ DEFAULTS IDENTITY — the absent-key answers are module constants, invisible to any input
//      table: `RELEASE_CONFIG_DEFAULTS` / `RELEASE_ADVANCE_VALUES` must be deepEqual.
// NEGATIVE CONTROLS: a one-arm text mutation is DETECTED by ① (the pin can take false), while a
// COMMENT that merely mentions an arm is NOT (position-based, 硬规则 2).

/** Both files' shared signature tail — the anchor for the body slice, so the slice is a POSITION in
 *  code (硬规则 2) and not a text search for a phrase that a doc comment could also satisfy. */
const JUDGE_SIGNATURE = "): { ok: true; config: ReleaseConfig } | { ok: false; reason: string } {";
const SHIPPED_JUDGE_FILE = join(repoRoot, "plugin", "scripts", "release-model-check.ts");
const PRODUCT_JUDGE_FILE = join(repoRoot, "packages", "quay", "src", "core", "config.ts");

/** The `parseReleaseConfig` body (braces included, outer closing `}` excluded) as it sits in `file`.
 *  The outer close is the first LINE-START `}` after the signature — nested blocks are indented. */
function judgeBody(file) {
  const src = readFileSync(file, "utf8");
  const at = src.indexOf(JUDGE_SIGNATURE);
  assert.ok(at >= 0, `signature anchor not found in ${file}`);
  const start = at + JUDGE_SIGNATURE.length;
  const end = src.indexOf("\n}", start);
  assert.ok(end > start, `body end not found in ${file}`);
  return src.slice(start, end);
}

/** Comments blanked, every whitespace run collapsed — the representation-free reading of a body. */
const normalizeBody = (raw) => codeOnlyText(raw).replace(/\s+/g, " ").trim();

/** The value domains the judge's declared keys are exercised over. Deliberately includes the
 *  near-misses each arm exists for: blank strings (the `str()` arm), wrong scalars (the string
 *  arm), empty and mixed arrays (the globs arms), out-of-set enum values (the advance arm). */
const VALUE_DOMAIN = [undefined, null, "", "  ", "main", 3, true, [], {}, ["rel/*"], ["rel/*", 7], ["  "], ["a", "b"]];
const BASE_MODEL = { line: "main", baseline: "trunk", globs: ["rel/*"], tag_prefix: "", advance: "manual" };
const MODEL_KEYS = ["line", "baseline", "globs", "tag_prefix", "advance"];

/** The generated input corpus: whole-value near-misses + every single-key perturbation + every
 *  PAIRWISE perturbation (arms read two keys at once, e.g. presence-of-key + type-of-key) + the
 *  unknown-key family. The hand-written cases that started this test are kept verbatim. */
function parityCorpus() {
  const out = [
    undefined,
    null,
    [],
    "nope",
    {},
    { line: "main" },
    { line: "main", baseline: "trunk" },
    { line: "main", baseline: "trunk", globs: ["rel/*"] },
    { line: "main", baseline: "trunk", globs: [] },
    { line: "main", baseline: "trunk", globs: ["rel/*"], tag_prefix: "" },
    { line: "main", baseline: "trunk", globs: ["rel/*"], tag_prefix: "", advance: "manual" },
    { line: "main", baseline: "trunk", globs: ["rel/*"], tag_prefix: "", advance: "bogus" },
    { line: "main", baseline: "trunk", globs: ["rel/*"], tag_prefix: "", advance: "ci", extra: 1 },
    { line: 3, baseline: "trunk" },
    { line: "main", baseline: "trunk", globs: ["rel/*", 7] },
    BASE_MODEL,
  ];
  for (const key of MODEL_KEYS) {
    for (const value of VALUE_DOMAIN) out.push({ ...BASE_MODEL, [key]: value });
  }
  for (let i = 0; i < MODEL_KEYS.length; i++) {
    for (let j = i + 1; j < MODEL_KEYS.length; j++) {
      for (const a of VALUE_DOMAIN) {
        for (const b of VALUE_DOMAIN) out.push({ ...BASE_MODEL, [MODEL_KEYS[i]]: a, [MODEL_KEYS[j]]: b });
      }
    }
  }
  for (const strayKey of ["extra", "line2", "Release"]) out.push({ ...BASE_MODEL, [strayKey]: 1 });
  return out;
}

/** Every distinct answer the judge can give over the corpus, enumerated (硬规则 3: a count, not a
 *  boolean). A new arm on ONE side, or a corpus that stops reaching an arm, changes this list. */
const EXPECTED_OUTCOMES = [
  "OK",
  "`release:` is absent (the caller decides what absence means)",
  "`release:` is empty — declare line/baseline/globs/tag_prefix/advance, or remove the key",
  "`release:` must be a mapping",
  "`release.line` must be a non-empty string",
  "`release.baseline` must be a non-empty string",
  "`release.globs` must be a non-empty list of branch-name glob patterns",
  "`release.globs` entries must be non-empty strings",
  "`release.tag_prefix` must be a string (may be empty)",
  "`release.advance` must be one of ci|manual|none",
  "unknown `release:` key(s): Release",
  "unknown `release:` key(s): extra",
  "unknown `release:` key(s): line2",
];

test("BODY IDENTITY: the shipped judge and the product judge are the SAME TEXT (comments aside)", () => {
  const shippedBody = judgeBody(SHIPPED_JUDGE_FILE);
  const productBody = judgeBody(PRODUCT_JUDGE_FILE);
  const shipped = normalizeBody(shippedBody);
  const product = normalizeBody(productBody);
  assert.ok(shipped.length > 500, `the slice must be the whole judge, not a fragment (${shipped.length} chars)`);
  assert.equal(
    shipped,
    product,
    "the two `parseReleaseConfig` bodies have DRIFTED — edit BOTH homes (plugin/scripts/release-model-check.ts and packages/quay/src/core/config.ts) in the same commit"
  );

  // NEGATIVE CONTROL ①: a one-arm text mutation IS detected — the pin can take false.
  const mutated = shippedBody.replace("`release:` must be a mapping", "`release:` must be a mapping (object)");
  assert.notEqual(normalizeBody(mutated), product, "a reworded arm must be DETECTED, ⛔ never waved through");
  const droppedArm = shippedBody.replace(/\n\s*if \(!baseline\)[^\n]*\n/, "\n");
  assert.notEqual(normalizeBody(droppedArm), product, "a dropped arm must be DETECTED");

  // NEGATIVE CONTROL ②: a COMMENT naming the same reason string must NOT count — the reading is
  // over code positions, so annotation alone can never satisfy the pin (硬规则 2).
  const annotated = shippedBody.replace(
    "const r = raw as Record<string, unknown>;",
    "// a doc comment that merely SAYS: `release:` must be a mapping\n  const r = raw as Record<string, unknown>;"
  );
  assert.equal(normalizeBody(annotated), product, "a comment must NOT move the reading (position-based)");
});

test("PARITY: the shipped judge and the product judge answer the SAME over a GENERATED corpus", async () => {
  const shipped = await import("../scripts/release-model-check.ts");
  const product = await import(join(repoRoot, "packages", "quay", "src", "config.ts"));
  const cases = parityCorpus();
  assert.ok(cases.length > 1000, `the corpus must stay broad (got ${cases.length} inputs)`);
  const outcomes = new Set();
  let disagreements = 0;
  const first = [];
  for (const input of cases) {
    const a = shipped.parseReleaseConfig(input);
    const b = product.parseReleaseConfig(input);
    outcomes.add(a.ok ? "OK" : a.reason);
    const agree = a.ok !== b.ok
      ? false
      : a.ok
        ? JSON.stringify(a.config) === JSON.stringify(b.config)
        : a.reason === b.reason;
    if (!agree) {
      disagreements++;
      if (first.length < 5) first.push(`${JSON.stringify(input)} shipped=${JSON.stringify(a)} product=${JSON.stringify(b)}`);
    }
  }
  assert.equal(disagreements, 0, `${disagreements}/${cases.length} inputs answered differently:\n  ${first.join("\n  ")}`);
  // ENUMERATED: exactly the declared arms were exercised — a corpus that stops reaching an arm is
  // a narrower green, so it is named here rather than passing silently.
  assert.deepEqual([...outcomes].sort(), [...EXPECTED_OUTCOMES].sort(), "the exercised arm set changed");
});

test("DEFAULTS PARITY: the absent-key answers are one model (module constants, not inputs)", async () => {
  const shipped = await import("../scripts/release-model-check.ts");
  const product = await import(join(repoRoot, "packages", "quay", "src", "config.ts"));
  assert.deepEqual(
    { ...shipped.RELEASE_CONFIG_DEFAULTS, globs: [...shipped.RELEASE_CONFIG_DEFAULTS.globs] },
    { ...product.RELEASE_CONFIG_DEFAULTS, globs: [...product.RELEASE_CONFIG_DEFAULTS.globs] },
    "`RELEASE_CONFIG_DEFAULTS` diverged (the fallback a carrier applies for an ABSENT section)"
  );
  assert.deepEqual(
    [...shipped.RELEASE_ADVANCE_VALUES],
    [...product.RELEASE_ADVANCE_VALUES],
    "`RELEASE_ADVANCE_VALUES` diverged (the enum the `advance` arm names in its message)"
  );
});

// ── glob helpers shared by the carriers ────────────────────────────────────────────────────────

test("makeBranchMatcher / releaseBranchPrefix follow the DECLARED globs (no fixed prefix)", async () => {
  const { makeBranchMatcher, releaseBranchPrefix, globToRegExp } = await import("../scripts/release-model-check.ts");
  const m = makeBranchMatcher(["rel/*", "hotfix-*"]);
  assert.equal(m("rel/1.0"), true);
  assert.equal(m("hotfix-abc"), true);
  assert.equal(m("release/1.0"), false, "the historical namespace is NOT special when the model says otherwise");
  assert.equal(m("rel/"), true);
  assert.equal(releaseBranchPrefix(["rel/*"]), "rel/");
  assert.equal(releaseBranchPrefix(["hotfix-*"]), "hotfix-");
  assert.equal(releaseBranchPrefix(["main"]), "main/");
  assert.equal(globToRegExp("a?c").test("abc"), true);
  assert.equal(globToRegExp("a?c").test("ac"), false);
});

// ── CLI contract ───────────────────────────────────────────────────────────────────────────────

test("CLI: NO ARGUMENTS is a usage error (exit 2), never an implicit judgement of cwd", () => {
  const r = run([]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Usage:/);
});

// ══════════════════════════════════════════════════════════════════════════════════════════════
// The model seam: the release-branch prefix is DERIVED once, in `release-model-check.ts`
// ══════════════════════════════════════════════════════════════════════════════════════════════
//
// routine `semantic-dedup-scan`, finding `release-branch-prefix` (dupKind `byte-identical-body`):
// `release-cut.mjs` used to carry a hand-copied `releaseBranchPrefix()` because it is plain ESM and
// cannot import the TypeScript module. The copy is gone — the renderer reads `branch_prefix=` off
// the `--print-model` seam it already spawns. This arm is the NEGATIVE CONTROL for that merge: a
// reader that predates the seam (a complete model WITHOUT that line) must be REFUSED, ⛔ not
// answered by re-deriving the prefix locally (which would make the two bodies silently agree until
// the day they don't — 硬规则 3b).
//
// ⛔ Cheap by construction: it spawns `node` on a COPY of the renderer beside a fake reader, so it
// needs no clone, no shipped-set artifact and no `run()` (which would trigger the shared build).
// ⛔ It lives HERE (not in `release-cut.test.mjs`): develop deleted that file (commit 8b1cb76f4),
// and this arm is about the SEAM between the two modules, which belongs to the reader's carrier.
test("an ABSENT branch_prefix= on the model seam is REFUSED, ⛔ never re-derived locally", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-cut-model-seam-"));
  try {
    const renderer = join(dir, "release-cut.mjs");
    copyFileSync(join(repoRoot, "plugin", "scripts", "release-cut.mjs"), renderer);
    // A COMPLETE pre-seam model: every other key the renderer needs, and no `branch_prefix=`.
    writeFileSync(
      join(dir, "release-model-check.ts"),
      "process.stdout.write('#source=config\\nline=main\\nbaseline=trunk\\ntag_prefix=v\\nadvance=manual\\nglob=release/*\\n');\n",
    );
    // `--root` only has to exist for the model read to be reached; the refusal happens BEFORE any
    // repository check, which is exactly the property being pinned (a partial model is never acted on).
    const root = join(dir, "root");
    mkdirSync(root);
    const r = spawnSync(process.execPath, [renderer, "9.9.9", "--root", root, "--dry-run"], { encoding: "utf8" });

    assert.equal(r.status, 2, `a partial model is a preflight refusal (exit 2): ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /CAUSE=release-cut-release-model-unreadable/);
    assert.match(r.stderr, /branch_prefix=ABSENT/, "the refusal must NAME the missing seam line, not print a generic 'incomplete model'");
  } finally {
    cleanup(dir);
  }
});
