// @test-group product
// kernel-json-escape.test.mjs — the kernel leaf `packages/quay/src/kernel/json-escape.ts`.
//
// Task: gap-routine-semantic-dedup-scan-json-escape-pair. Routine `semantic-dedup-scan` finding
// `json-escape-pair`, runId `semantic-dedup-scan-1796740856889`, ts 2026-12-08T14:40:56.889Z
// (kind `byte-identical-body`, verdict `real-duplication`): the SAME private escape body was
// declared TWICE, with no import edge between the two copies:
//   · `plugin/scripts/release-branch-janitor.ts`  (the `.quay/release-branch-finish.jsonl` record)
//   · `plugin/scripts/release-reading-sandbox.ts` (the isolated release-shaped reading record)
//
// WHAT THIS FILE IS FOR — and why the obvious test would have been the wrong one.
//
// The tempting test is "the escape function escapes the right characters". That test PASSED before
// the fix too — twice over, in two files, in two private helpers. It is the 硬规则 4 推论三 shape:
// a criterion satisfied by the OLD arrangement measures nothing about the change. A test of the FIX
// must fail if the duplication returns. So the assertions here are structural first and behavioral
// second:
//
//   ① SINGLE-SOURCE — the escape BODY appears in exactly ONE production file, and that file is the
//      kernel leaf. A re-introduced local copy leaves ① red even if its body is byte-identical.
//   ② NO PRIVATE COPIES / REAL IMPORTS — neither former copy declares `function jsonEscape`, and
//      both now import the leaf. ① alone would also pass if both call sites were deleted outright;
//      ② pins that they still REACH the one implementation rather than losing the capability.
//   ③ BEHAVIOR — the two characters that can break a hand-built line are escaped, plain text is
//      untouched, and the motivating shape (a hand-built `{"k":"<value>"}` line) survives a
//      `JSON.parse` round-trip for a value that carries BOTH a backslash and a quote.
//   ④ NEGATIVE CONTROL (硬规则 2's zero-count half) — the same line built WITHOUT escaping does NOT
//      parse, so ③ cannot be passing vacuously. It also proves ①'s needle is a real string: a
//      needle that appears nowhere would make every count assertion below trivially "clean".
//
// Run: node --no-warnings --experimental-strip-types --test packages/quay/test/kernel-json-escape.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { jsonEscape } from "../src/kernel/json-escape.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");

/** The exact escape body, as a fixed string — the thing that must exist ONCE.
 *  `String.raw` so the backslashes are the ones written here; the needle is the assertion's own
 *  input, so an escaping slip in THIS file would silently make every count pass by searching for
 *  something that appears nowhere. ④ guards that from the other side. */
const BODY = String.raw`s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')`;

const KERNEL_LEAF = "packages/quay/src/kernel/json-escape.ts";
const FORMER_COPIES = [
  "plugin/scripts/release-branch-janitor.ts",
  "plugin/scripts/release-reading-sandbox.ts",
];

/** The same surface the finding's probe scans (plugin + packages), with the probe's own exclusions:
 *  node_modules / dist / archive / test / fixtures and dot-directories. */
const SCAN_ROOTS = ["plugin", "packages"];
const SCAN_EXTS = new Set([".ts", ".mjs", ".js"]);
const PROBE_EXCLUDED_SEGMENTS = new Set(["node_modules", "dist", "archive", "test", "__tests__", "fixtures"]);

function walkProductionSources(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    // `packages/quay/plugin/` is the GITIGNORED npm-pack STAGING MIRROR: delivery-standalone-smoke.sh
    // copies the whole `plugin/` tree there, runs `npm pack`, then `rm -rf`s it — while other test
    // files walk this same tree. A directory that vanished between its parent's listing and this
    // readdir is NOT-EVALUATED, not a violation (硬规则 3b): skip it, and SAY SO. Anywhere else
    // ENOENT is still a hard failure (a production directory that vanished is a genuine defect and
    // must not be laundered into "not covered").
    const slashPath = dir.split(path.sep).join("/");
    if (err.code === "ENOENT" && (slashPath.includes("/packages/quay/plugin/") || slashPath.endsWith("/packages/quay/plugin"))) {
      console.log(`# staging-mirror walk→read race: skipped vanished dir ${slashPath} — NOT judged (hard rule 3b)`);
      return out;
    }
    throw err;
  }
  for (const entry of entries) {
    if (PROBE_EXCLUDED_SEGMENTS.has(entry.name)) continue;
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkProductionSources(abs, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (!SCAN_EXTS.has(ext)) continue;
      if (/\.(test|spec)\.[cm]?[jt]s$/.test(entry.name)) continue;
      out.push(abs);
    }
  }
  return out;
}

const relPath = (abs) => path.relative(REPO_ROOT, abs).split(path.sep).join("/");

// ── the walk→read race (the mirror that moves under us) ─────────────────────────────────────────
const STAGING_MIRROR_PREFIX = "packages/quay/plugin/";
const vanishedUnderMirror = [];
const reportedVanished = new Set();

/** readFileSync, tolerating the mirror's list→read race and nothing else. `null` = vanished. */
function readSource(abs) {
  try {
    return fs.readFileSync(abs, "utf8");
  } catch (err) {
    if (err.code !== "ENOENT" || !relPath(abs).startsWith(STAGING_MIRROR_PREFIX)) throw err;
    vanishedUnderMirror.push(relPath(abs));
    return null;
  }
}

/** Report each skipped mirror path ONCE — a skipped file must be visible in the output, never a
 *  silent hole (the difference between "judged clean" and "not judged" is the whole point). */
function reportVanished() {
  const fresh = vanishedUnderMirror.filter((p) => !reportedVanished.has(p));
  if (fresh.length === 0) return;
  for (const p of fresh) reportedVanished.add(p);
  console.log(
    `# staging-mirror walk→read race: skipped ${fresh.length} vanished path(s) under ${STAGING_MIRROR_PREFIX} — NOT judged (hard rule 3b: not-evaluated ≠ violation): ${fresh.join(", ")}`,
  );
}

/** Files whose TEXT contains `needle`, as repo-relative POSIX paths. */
function filesContaining(needle) {
  const hits = [];
  for (const root of SCAN_ROOTS) {
    for (const abs of walkProductionSources(path.join(REPO_ROOT, root))) {
      const text = readSource(abs);
      if (text !== null && text.includes(needle)) hits.push(relPath(abs));
    }
  }
  reportVanished();
  return hits.sort();
}

test("① the escape body exists exactly ONCE in the production tree — in the kernel leaf", () => {
  const hits = filesContaining(BODY);

  // The one home. If the body is ever moved, this line says where it went.
  assert.ok(
    hits.includes(KERNEL_LEAF),
    `the kernel leaf must carry the body; found it in: ${JSON.stringify(hits)}`,
  );

  // THE FINDING'S OWN PREDICATE, re-run: two byte-identical private bodies.
  // The kernel leaf mentions the body twice (its header comment and the implementation), which is
  // ONE file; any other file carrying it is the duplication this task removed.
  assert.equal(
    hits.length,
    1,
    `expected the body in exactly 1 production file (${KERNEL_LEAF}), got ${hits.length}: ${JSON.stringify(hits)}`,
  );

  // And the two former copies must NOT carry it — the fix, stated as a list that fails if reverted.
  const regressed = FORMER_COPIES.filter((f) => hits.includes(f));
  assert.deepEqual(regressed, [], `these files re-introduced a local escape body: ${JSON.stringify(regressed)}`);
});

test("② neither former copy declares a private helper, and both import the one leaf", () => {
  const IMPORT_SPEC = "../../packages/quay/src/kernel/json-escape.ts";

  for (const rel of FORMER_COPIES) {
    const abs = path.join(REPO_ROOT, rel);
    const text = readSource(abs);
    assert.notEqual(text, null, `${rel} vanished while under judgment (not-evaluated, not clean)`);

    // No local declaration under either spelling the family uses.
    assert.doesNotMatch(
      text,
      /function\s+jsonEscape\s*\(/,
      `${rel} must not declare a local jsonEscape — it is the kernel leaf's job (finding json-escape-pair)`,
    );

    // …and it must still REACH the one implementation (① alone would pass if the call site were
    // deleted outright, which would lose the capability rather than converge it).
    assert.ok(
      text.includes(IMPORT_SPEC),
      `${rel} must import jsonEscape from '${IMPORT_SPEC}' — the kernel leaf is the only implementation`,
    );
  }
});

test("③ behavior: backslash and quote are escaped, plain text is untouched, a line round-trips", () => {
  // The two characters the primitive handles, each individually — enumerated, not sampled.
  assert.equal(jsonEscape("a\\b"), "a\\\\b", "a backslash must be doubled (first pass)");
  assert.equal(jsonEscape('a"b'), 'a\\"b', "a double quote must be backslash-escaped");
  // Order matters: the backslash pass runs first, so the quote pass's escape is not re-doubled.
  assert.equal(jsonEscape('a\\"b'), 'a\\\\\\"b', "backslash-then-quote composes in that order");

  // Plain text is a no-op — the escape must not change ordinary values (branch names, shas).
  assert.equal(jsonEscape("release/v0.32.0"), "release/v0.32.0");
  assert.equal(jsonEscape(""), "");

  // THE MOTIVATING SHAPE: a hand-built line carrying BOTH special characters must survive a
  // JSON.parse round-trip. This is the property the two private copies existed to provide.
  const value = 'we"ird\\branch';
  const line = `{"ts":"${jsonEscape("2026-12-08T14:40:56.889Z")}","branch":"${jsonEscape(value)}"}`;
  const parsed = JSON.parse(line);
  assert.equal(parsed.branch, value, "the escaped line must parse back to the original value");
  assert.equal(parsed.ts, "2026-12-08T14:40:56.889Z");
});

test("④ negative control: the SAME line built WITHOUT the escape does not parse (and the needle is real)", () => {
  // The needle is not a phantom: the kernel leaf really contains it (① asserts the file list, this
  // asserts the string itself, so a mis-escaped `String.raw` here cannot pass vacuously).
  const kernelText = fs.readFileSync(path.join(REPO_ROOT, KERNEL_LEAF), "utf8");
  assert.ok(
    kernelText.includes(BODY),
    "the BODY needle must appear in the kernel leaf — otherwise ① is searching for a string that exists nowhere",
  );

  // The unescaped line is invalid JSON: the value's own quote closes the string early. If this ever
  // started parsing, ③ would be measuring nothing.
  const raw = '{"branch":"we"ird\\branch"}';
  assert.throws(() => JSON.parse(raw), SyntaxError, "an unescaped quote must make the line unparseable");
});
