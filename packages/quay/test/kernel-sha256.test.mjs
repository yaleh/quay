// @test-group product
// kernel-sha256.test.mjs — the kernel leaf `packages/quay/src/kernel/sha256.ts`.
//
// Task: gap-routine-semantic-dedup-scan-sha256hex-triplication. Routine `semantic-dedup-scan`
// finding `sha256hex-triplication`, runId `semantic-dedup-scan-1798198775097`, ts
// 2026-12-25T11:39:35.097Z (kind `byte-identical-body`, verdict `real-duplication`): the SAME
// one-liner
//     createHash("sha256").update(text, "utf8").digest("hex")
// was declared THREE times inside `packages/quay`, once exported and twice module-private, with no
// import edge between any two copies:
//   · `packages/quay/src/report/report-snapshot.ts`        `sha256Hex` (exported)
//   · `packages/quay/src/semantic/semantic-fingerprint.ts` `sha256Hex` (private)
//   · `packages/quay/src/semantic/semantic-store.ts`       `sha256Hex` (private)
//
// WHAT THIS FILE IS FOR — and why the obvious test would have been the wrong one.
//
// The tempting test is "sha256Hex returns the sha256 of the string". That test PASSED before the
// fix too — three times over, in three separate private helpers. It is the 硬规则 4 推论三 shape: a
// criterion satisfied by the OLD arrangement measures nothing about the change. A test of the FIX
// must fail if the duplication returns. So the assertions are structural first, behavioral second:
//
//   ① SINGLE-SOURCE — the one-liner BODY appears in exactly ONE production file under
//      `packages/*/src/**`, and that file is the kernel leaf. A re-introduced local copy leaves ①
//      red even if its body is byte-identical.
//   ② NO PRIVATE COPIES / REAL IMPORTS — none of the three former copies declares `sha256Hex` or
//      imports `node:crypto`, and all three import the leaf; `report-snapshot.ts` still RE-EXPORTS
//      the name (① alone would also pass if the call sites lost the capability outright; ② pins
//      that they still REACH the one implementation, and that the public binding did not move).
//   ③ BEHAVIOR — FIPS 180-4 vectors ("", "abc") plus a UTF-8 vector that only holds if the input
//      is hashed as UTF-8.
//   ④ NEGATIVE CONTROLS (硬规则 2's zero-count half + 硬规则 4's falsifiability half) — (a) the
//      needle really exists in the kernel leaf, so ① is not searching for a phantom string; (b) the
//      non-ASCII vector DIFFERS when the same text is hashed as latin1, so ③'s UTF-8 arm is
//      discriminating rather than vacuous; (c) the walker saw a real tree (a scan that reads nothing
//      cannot report "clean" — 硬规则 3b).
//
// SCOPE OF ①, stated rather than implied: `packages/*/src/**` production sources — the finding's own
// surface ("in a package that has no kernel hash leaf"). Plugin-side hash helpers
// (`plugin/scripts/sha256.ts` and the raw `crypto.createHash` sites in its instruments) are a
// DIFFERENT layer with its own leaf; they are not claimed clean here, and they are not this task's
// scope. Test files are excluded (two `plugin/test/**` fixtures carry the same one-liner as a
// fixture helper — they are fixtures, not production declarations).
//
// Run: node --no-warnings --experimental-strip-types --test packages/quay/test/kernel-sha256.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { sha256Hex } from "../src/kernel/sha256.ts";
import { sha256Hex as sha256HexViaReportSnapshot } from "../src/report/report-snapshot.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");

/** The exact body that must exist ONCE. Written with single quotes inside so THIS file does not
 *  carry the double-quoted form it searches for (the test is not a production file, but a needle
 *  that matches itself is a trap for future edits). ④(a) asserts the needle is real. */
const BODY = "createHash(\"sha256\").update(text, \"utf8\").digest(\"hex\")";

const KERNEL_LEAF = "packages/quay/src/kernel/sha256.ts";
const FORMER_COPIES = [
  "packages/quay/src/report/report-snapshot.ts",
  "packages/quay/src/semantic/semantic-fingerprint.ts",
  "packages/quay/src/semantic/semantic-store.ts",
];
/** From `src/<layer>/<file>.ts` the kernel leaf is always one level up. */
const KERNEL_IMPORT_SPEC = "../kernel/sha256.ts";

const SCAN_EXT = ".ts";
const EXCLUDED_SEGMENTS = new Set(["node_modules", "dist", "archive", "test", "__tests__", "fixtures"]);

/** Every `packages/<pkg>/src` directory that exists. Walking the `src` roots — not `packages` —
 *  keeps the GITIGNORED `packages/quay/plugin/` npm-pack STAGING MIRROR (a copy of the whole
 *  `plugin/` tree, created and `rm -rf`ed by delivery-standalone-smoke.sh while other tests run)
 *  out of the scan surface entirely, rather than racing it. */
function packageSrcRoots() {
  const pkgRoot = path.join(REPO_ROOT, "packages");
  const roots = [];
  for (const entry of fs.readdirSync(pkgRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const src = path.join(pkgRoot, entry.name, "src");
    if (fs.existsSync(src) && fs.statSync(src).isDirectory()) roots.push(src);
  }
  return roots;
}

function walkSources(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (EXCLUDED_SEGMENTS.has(entry.name)) continue;
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSources(abs, out);
    } else if (entry.isFile()) {
      if (path.extname(entry.name) !== SCAN_EXT) continue;
      if (/\.(test|spec)\.[cm]?[jt]s$/.test(entry.name)) continue;
      out.push(abs);
    }
  }
  return out;
}

const relPath = (abs) => path.relative(REPO_ROOT, abs).split(path.sep).join("/");

/** The production source files under evaluation, plus the count (so ① can refuse to read a
 *  zero-file walk as "clean"). */
function productionSources() {
  const files = [];
  for (const root of packageSrcRoots()) walkSources(root, files);
  return files;
}

const SOURCES = productionSources();

test("① the sha256 one-liner exists exactly ONCE under packages/*/src — in the kernel leaf", () => {
  // ④(c) the walker read a real tree. A scan that finds no files would make the count assertion
  // below pass for the wrong reason (硬规则 3b): instrument failure must not share an output shape
  // with "judged clean".
  assert.ok(
    SOURCES.length > 100,
    `the production walk must read a real tree; it read ${SOURCES.length} file(s) — treat this as INSTRUMENT FAILURE, not as 0 duplicates`,
  );

  const hits = SOURCES.filter((abs) => fs.readFileSync(abs, "utf8").includes(BODY)).map(relPath).sort();

  assert.ok(
    hits.includes(KERNEL_LEAF),
    `the kernel leaf must carry the body; found it in: ${JSON.stringify(hits)}`,
  );
  // The kernel leaf mentions the one-liner twice (header comment + implementation) — that is ONE
  // file. Any OTHER file carrying it is the duplication this task removed.
  assert.equal(
    hits.length,
    1,
    `expected the body in exactly 1 production file (${KERNEL_LEAF}), got ${hits.length}: ${JSON.stringify(hits)}`,
  );

  const regressed = FORMER_COPIES.filter((f) => hits.includes(f));
  assert.deepEqual(regressed, [], `these files re-introduced a local sha256 body: ${JSON.stringify(regressed)}`);
});

test("② the three former copies import the one leaf; none re-declares it or its crypto import", () => {
  for (const rel of FORMER_COPIES) {
    const text = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

    // No local declaration under any spelling the family uses.
    assert.doesNotMatch(
      text,
      /function\s+sha256Hex\s*\(/,
      `${rel} must not declare a local sha256Hex — it is the kernel leaf's job (finding sha256hex-triplication)`,
    );
    assert.doesNotMatch(
      text,
      /(?:const|let|var)\s+sha256Hex\s*=/,
      `${rel} must not declare a local sha256Hex binding — it is the kernel leaf's job`,
    );
    // A local copy needs `node:crypto`; the leaf is the only place allowed to reach it. This arm is
    // what makes a RENAMED local copy (e.g. `function hashHex(...)`) still fail ②.
    assert.doesNotMatch(
      text,
      /from\s+["']node:crypto["']/,
      `${rel} must not import node:crypto — the hash lives in ${KERNEL_LEAF}`,
    );

    // …and it must still REACH the one implementation (① alone would pass if the call site were
    // deleted outright, which would lose the capability rather than converge it).
    assert.ok(
      text.includes(`"${KERNEL_IMPORT_SPEC}"`),
      `${rel} must import sha256Hex from '${KERNEL_IMPORT_SPEC}' — the kernel leaf is the only implementation`,
    );
  }

  // The exported name did not move: `report-run-store.ts` / `report-preview.ts` import it from here.
  const snapshotText = fs.readFileSync(path.join(REPO_ROOT, FORMER_COPIES[0]), "utf8");
  assert.match(
    snapshotText,
    /export\s*\{\s*sha256Hex\s*\}/,
    "report-snapshot.ts must RE-EXPORT sha256Hex — moving that public binding is not part of a dedup fix",
  );
});

test("③ the leaf is a leaf (no repo imports) and hashes UTF-8 to the FIPS vectors", () => {
  // KERNEL BOUNDARY: only bare specifiers. A relative import here would make the leaf part of the
  // repo's module graph (and could cycle with its own callers).
  const leafText = fs.readFileSync(path.join(REPO_ROOT, KERNEL_LEAF), "utf8");
  assert.doesNotMatch(
    leafText,
    /^\s*(?:import|export)[^;]*from\s+["']\.{1,2}\//m,
    "the kernel leaf must import nothing from the repo — bare specifiers only (import-graph-check 第四规则)",
  );

  // FIPS 180-4 published vectors — an EXTERNAL source of truth, not a recomputation with the same
  // primitive (that would be tautological).
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "sha256('') per FIPS 180-4");
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256('abc') per FIPS 180-4");

  // The UTF-8 arm: this digest is the UTF-8 encoding's, and ④(b) proves it is not the latin1 one.
  const utf8Digest = sha256Hex("héllo");
  assert.equal(utf8Digest, "3c48591d8d098a4538f5e013dfcf406e948eac4d3277b10bf614e295d6068179", "non-ASCII input hashed as UTF-8");
});

test("③b every carrier that imports the leaf still agrees with it (the re-export is the same binding)", () => {
  // The report layer reads `sha256Hex` from `report-snapshot.ts`; if that module ever exported a
  // DIFFERENT binding under the same name, the snapshot ids would silently change. Same input, same
  // digest — and the inputs are the ones these carriers actually hash.
  for (const input of ["", "abc", "héllo", "{\"tasks\":[]}"]) {
    assert.equal(
      sha256HexViaReportSnapshot(input),
      sha256Hex(input),
      `report-snapshot.ts's re-exported sha256Hex diverged for ${JSON.stringify(input)}`,
    );
  }
});

test("④ negative controls: the needle is real, and the UTF-8 arm is falsifiable", () => {
  // (a) The needle is not a phantom. If the kernel leaf did not carry BODY, ① would be asserting a
  // count over a string that exists nowhere — vacuously "clean".
  const leafText = fs.readFileSync(path.join(REPO_ROOT, KERNEL_LEAF), "utf8");
  assert.ok(
    leafText.includes(BODY),
    "the BODY needle must appear in the kernel leaf — otherwise ① is searching for a string that exists nowhere",
  );

  // (b) The same text hashed as latin1 must give a DIFFERENT digest, so ③'s non-ASCII vector can
  // fail. If the two encodings agreed here, that vector would be measuring nothing.
  const latin1Digest = createHash("sha256").update(Buffer.from("héllo", "latin1")).digest("hex");
  assert.notEqual(
    latin1Digest,
    sha256Hex("héllo"),
    "the UTF-8 and latin1 digests must differ — otherwise the UTF-8 arm is vacuous",
  );

  // and the two published vectors are not degenerate (a broken helper returning a constant, or the
  // first 64 chars of input, would fail this).
  assert.notEqual(sha256Hex(""), sha256Hex("abc"), "distinct inputs must not collide to one digest");
  assert.match(sha256Hex("abc"), /^[0-9a-f]{64}$/, "the result is lowercase hex, 64 chars");
});
