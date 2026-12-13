// @test-group engine
// argv-record-lib.test.mjs — contract pin + POSITIONAL GUARD for the ONE loose argv scanner
// (plugin/scripts/argv-record-lib.ts).
//
// Subject: rework-predictors.ts and runtime-usage-inventory.ts each carried the SAME
// `--key=value | --key value | --flag` string-record loop, and the semantic-dedup-scan routine
// re-filed that pair across at least eight rounds (latest filing `parseargv-six-contracts`, runId
// `semantic-dedup-scan-1797167444623`: "extract the one identical string-record loop and leave the
// four domain dispatchers alone").
//
// TWO JOBS:
//   1. PIN THE CONTRACT both carriers already had — so "extracted" cannot quietly mean "behavior
//      changed": first-`=` split, `--k v` only when the next token is not a flag, bare `--flag`
//      stored as "true", repeated key last-wins, non-flag tokens ignored.
//   2. BE THE STANDING GUARD the module header promises — scan the probe's OWN surfaces
//      (plugin/scripts top-level + packages/<pkg>/src recursively) for the scanner's fingerprint in
//      COMMENT-MASKED code and assert the carrier set is exactly the one shared module. 硬规则 2:
//      the mask makes a comment that MENTIONS this loop (the carriers' own notes do) unable to
//      satisfy the predicate, while a real second implementation always does. Without this guard
//      the routine simply re-finds the pair on its next pass — it already did so eight times.
//
// Run: scripts/test.sh plugin/test/argv-record-lib.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { codeOnlyText } from "../scripts/source-text-lib.ts";
import { parseStringRecordArgv } from "../scripts/argv-record-lib.ts";
import { parseArgv as reworkParseArgv } from "../scripts/rework-predictors.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");
const PACKAGES_DIR = path.join(REPO_ROOT, "packages");
const LIB_NAME = "argv-record-lib.ts";

// ── 1. the contract ─────────────────────────────────────────────────────────────────────────────

test("parseStringRecordArgv: --k=v splits on the FIRST `=`", () => {
  assert.deepEqual(parseStringRecordArgv(["--root=/a/b", "--expr=a=b=c"]), {
    root: "/a/b",
    expr: "a=b=c",
  });
  // `--k=` is present-with-empty-value, distinct from an absent key (硬规则 3b: no shared shape).
  assert.deepEqual(parseStringRecordArgv(["--empty="]), { empty: "" });
});

test("parseStringRecordArgv: --k v consumes the value only when the next token is not a flag", () => {
  assert.deepEqual(parseStringRecordArgv(["--root", "/a", "--json"]), {
    root: "/a",
    json: "true",
  });
  // The next token starts with `--` ⇒ the flag is bare; the next token is scanned on its own.
  assert.deepEqual(parseStringRecordArgv(["--a", "--b", "1"]), { a: "true", b: "1" });
});

test("parseStringRecordArgv: non-flag tokens are ignored; repeated key is last-wins", () => {
  assert.deepEqual(parseStringRecordArgv(["pos", "--a=1", "tail", "--a=2"]), { a: "2" });
  assert.deepEqual(parseStringRecordArgv(["plain"]), {});
  assert.deepEqual(parseStringRecordArgv([]), {});
});

// ── 2. the extraction is real: both carriers ARE the shared function (not equal copies) ─────────

test("the exported carrier's parseArgv IS the shared function object", () => {
  // rework-predictors.ts exported its copy, so the identity is directly observable. The other
  // carrier's copy was PRIVATE (no export), so its extraction is pinned structurally below (the
  // import site) and by the positional guard (no private body is left to reach).
  assert.equal(reworkParseArgv, parseStringRecordArgv);
});

test("both carriers import the shared module (import site, not a private copy)", () => {
  for (const rel of ["rework-predictors.ts", "runtime-usage-inventory.ts"]) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, rel), "utf8");
    assert.match(src, /from "\.\/argv-record-lib\.ts"/, `${rel} must import argv-record-lib.ts`);
  }
});

// ── 3. positional guard: the loop has exactly ONE home on the probe's surfaces ─────────────────

/** Fingerprint of the loose string-record argv scanner. `indexOf("=")` is the anchor (every copy
 *  must split `--k=v`); the rest must appear in the SAME ~900-char window around it. Deliberately
 *  name-scoped to the variables the duplicated body used (`eq`, `argv`): this pins THIS loop, not
 *  "any argv parser" — the four domain dispatchers are not it and must stay untouched. */
const ANCHOR = 'indexOf("=")';
const NEEDLES = ['startsWith("--")', "slice(0, eq)", "slice(eq + 1)", "argv[++i]", '= "true"'];

/** Byte offsets of the anchor where the whole fingerprint co-occurs ([] = not this scanner). */
function fingerprintHits(code) {
  const hits = [];
  for (let at = code.indexOf(ANCHOR); at !== -1; at = code.indexOf(ANCHOR, at + 1)) {
    const window = code.slice(Math.max(0, at - 300), at + 600);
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

test("guard positive+negative control: the predicate fires on the loop and NOT on a comment", () => {
  const real = codeOnlyText(
    'function f(argv: string[]) {\n  const out: Record<string, string> = {};\n' +
      '  const eq = key.indexOf("=");\n  if (eq !== -1) out[key.slice(0, eq)] = key.slice(eq + 1);\n' +
      '  else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) out[key] = argv[++i];\n' +
      '  else out[key] = "true";\n}',
  );
  assert.equal(fingerprintHits(real).length, 1, "the predicate must fire on a known-true sample");
  const mentioned = codeOnlyText(
    '// the same loop: indexOf("=") then key.slice(0, eq) = key.slice(eq + 1), argv[++i],\n' +
      '// startsWith("--") guards, else out[key] = "true".\nexport const unrelated = 1;\n',
  );
  assert.deepEqual(fingerprintHits(mentioned), [], "a comment must never satisfy the predicate");
});

test("guard: the loose string-record argv loop has exactly ONE carrier (argv-record-lib.ts)", () => {
  const files = fs
    .readdirSync(SCRIPTS_DIR)
    .filter((n) => /\.(ts|mjs|js)$/.test(n))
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
    "the loose argv scanner moved, or a private copy reappeared (semantic-dedup-scan finding " +
      "`parseargv-six-contracts` is back). If the new declaration has the SAME contract, import " +
      "parseStringRecordArgv from argv-record-lib.ts; if it is a domain dispatcher, it must not " +
      "carry this body (see the module header's list of the four left alone).",
  );
});
