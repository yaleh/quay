// @test-group engine
// seeded-rng-single-source.test.mjs — the POSITION guard for the ONE deterministic PRNG.
//
// Finding `dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded` (routine `architecture-analysis`,
// runId `architecture-analysis-1797055551496`, archguard detect_duplicates group d9b8495ee7523471)
// reported that `shell-exec-bench.ts`'s `mulberry32` was byte-identical to the canonical
// `seededRng` in `gate-script-base.ts` — the increment literal included — and that the copy sat
// BESIDE its own canonical import. The earlier consolidation
// (`seeded-prng-three-copies-two-names-reproducibility-primitive`) closed three sites; this is the
// fourth, and it was invisible to that task's per-file reading.
//
// WHAT THIS PINS — the CLASS, not the one file. The reading is the invariant that CLOSES the
// finding: the mulberry32 increment literal appears in ZERO code positions outside its one home
// (`gate-script-base.ts`), and every historical name the tree still exports is the SAME function
// object as the canonical (`===`, not "an equivalent implementation"). A fifth copy cannot land
// silently: it must carry the literal, and the literal scan turns red.
//
// ⛔ WHY POSITION-BASED (CLAUDE.md 硬规则 2): the increment is discussed in PROSE in
// gate-script-base.ts and in this file's own header. A raw text grep would report a hit for a
// comment that merely names it. The scan therefore runs over `codeOnlyText` (source-text-lib.ts —
// length-preserving comment mask), so a comment mention is not a copy. String literals are NOT
// masked, which is why the needle below is SPLIT: this file must not match itself.
//
// ⛔ WHY THE NEGATIVE HALF MATTERS (硬规则 2 / 3b): "no copy here" read against sources that
// already lack one is an echo — it cannot take a false value, so it proves nothing. The predicate
// is therefore exercised on a fixture carrying the VERBATIM retired body (must read as a copy), on
// its perturbed twin (must not), and on a comment-only mention (must not) — plus the positive half
// on the canonical's own file (the needle is real, so the zero elsewhere is not a blind needle).
//
// Run: node --test plugin/test/seeded-rng-single-source.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { codeOnlyText } from "../scripts/source-text-lib.ts";
import { seededRng } from "../scripts/gate-script-base.ts";
import { mulberry32 as benchMulberry32 } from "../scripts/shell-exec-bench.ts";
import { mulberry32 as reworkMulberry32 } from "../scripts/rework-predictors.ts";
import { mulberry32 as latencyMulberry32 } from "../scripts/defect-latency-pair.ts";
import { makeRng } from "../scripts/discovery-path-classify.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_DIR = path.resolve(__dirname, "..");
const SCRIPTS_DIR = path.join(PLUGIN_DIR, "scripts");
const TEST_DIR = __dirname;

/** The one file allowed to DEFINE the PRNG (and thus to carry the increment literal). */
const DEF_SITE = "gate-script-base.ts";

/** The increment needle, assembled from two halves so THIS file's source never contains it
 *  contiguously — the scanner below reads string-literal contents too, so a one-piece literal here
 *  would make the guard report itself. */
const INCREMENT = "0x6d2b" + "79f5";
const INCREMENT_RE = new RegExp(INCREMENT, "i");

function sourceFiles(dir, exts, { includeDefSite = false } = {}) {
  return fs
    .readdirSync(dir)
    .filter((f) => exts.some((e) => f.endsWith(e)))
    .filter((f) => includeDefSite || f !== DEF_SITE);
}

function sourceOf(dir, rel) {
  return fs.readFileSync(path.join(dir, rel), "utf8");
}

/** True for a source text carrying the mulberry32 increment in a CODE position. */
function carriesIncrement(src) {
  return INCREMENT_RE.test(codeOnlyText(src));
}

function filesCarryingIncrement(dir, exts) {
  return sourceFiles(dir, exts).filter((f) => carriesIncrement(sourceOf(dir, f)));
}

// ── the predicate's own negative/positive controls (硬规则 2: a zero needs a known-true sample) ──

test("control — the predicate reads a CODE-position increment as a copy", () => {
  // The verbatim retired shell-exec-bench.ts:229 body (the finding's object). The function NAME is
  // interpolated for the same reason the increment is assembled: this file is itself scanned.
  const retiredName = "mulberry" + "32";
  const retired = [
    `export function ${retiredName}(seed: number): () => number {`,
    "  let a = seed >>> 0;",
    "  return () => {",
    `    a = (a + ${INCREMENT}) >>> 0;`,
    "    let t = a;",
    "    t = Math.imul(t ^ (t >>> 15), t | 1);",
    "    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);",
    "    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;",
    "  };",
    "}",
  ].join("\n");
  assert.equal(carriesIncrement(retired), true, "the retired body IS a copy — must read as one");

  // Its perturbed twin: same shape, different increment. A predicate that cannot take this false
  // value is an echo, not an instrument.
  const perturbed = retired.replace(INCREMENT, "0x1234" + "5678");
  assert.equal(carriesIncrement(perturbed), false, "a different increment is not this PRNG");
});

test("control — a comment-only mention is NOT a copy (position-based, not keyword-based)", () => {
  const prose = `// the canonical increment is ${INCREMENT}, kept in gate-script-base.ts\nconst x = 1;\n`;
  assert.equal(carriesIncrement(prose), false, "a comment naming the literal is not a duplicate");
});

test("positive half — the canonical home DOES carry the increment (the needle is real)", () => {
  const canonical = sourceOf(SCRIPTS_DIR, DEF_SITE);
  assert.equal(
    carriesIncrement(canonical),
    true,
    `${DEF_SITE} must carry the increment — else the zeros below come from a blind needle`,
  );
});

// ── AC1 — the class is closed: no code copy survives anywhere under plugin/scripts or plugin/test ──

test("AC1 — no plugin/scripts source carries the PRNG increment outside gate-script-base.ts", () => {
  const offenders = filesCarryingIncrement(SCRIPTS_DIR, [".ts", ".mjs", ".js"]);
  assert.deepEqual(
    offenders,
    [],
    `the mulberry32 increment must have exactly one home (${DEF_SITE}.seededRng); ` +
      `still carried by: ${offenders.join(", ") || "none"}`,
  );
});

test("AC1 — no plugin/test source carries the PRNG increment (a test is not an exemption)", () => {
  const offenders = filesCarryingIncrement(TEST_DIR, [".mjs", ".ts"]);
  assert.deepEqual(
    offenders,
    [],
    `a test-side private PRNG is the same class of copy (硬规则 5b sweep); still carried by: ` +
      `${offenders.join(", ") || "none"}`,
  );
});

test("AC1 — seededRng is DEFINED exactly once, and the historical names are not redefined", () => {
  const all = [...sourceFiles(SCRIPTS_DIR, [".ts"], { includeDefSite: true }).map((f) => [SCRIPTS_DIR, f]),
    ...sourceFiles(TEST_DIR, [".mjs"], { includeDefSite: true }).map((f) => [TEST_DIR, f])];
  const defs = all
    .filter(([dir, f]) => /\bfunction\s+seededRng\s*\(/.test(codeOnlyText(sourceOf(dir, f))))
    .map(([, f]) => f);
  assert.deepEqual(defs, [DEF_SITE], `seededRng must have a single definition; found: ${defs.join(", ") || "none"}`);

  const aliasDefs = all
    .filter(([dir, f]) => /\bfunction\s+(?:mulberry32|makeRng)\s*\(/.test(codeOnlyText(sourceOf(dir, f))))
    .map(([, f]) => f);
  assert.deepEqual(
    aliasDefs,
    [],
    `the historical names must be re-exports, never new definitions; defined in: ${aliasDefs.join(", ") || "none"}`,
  );
});

// ── AC1 — identity: every exported historical name IS the canonical function object ──────────────

test("AC1 — mulberry32 / makeRng are identity-equal to gate-script-base.seededRng", () => {
  // `export { seededRng as mulberry32 }` makes the aliases the SAME object. A re-introduced private
  // definition would keep the name but break `===`, so this is the reading a name-based grep misses.
  assert.equal(benchMulberry32, seededRng, "shell-exec-bench.mulberry32 must be the canonical function");
  assert.equal(reworkMulberry32, seededRng, "rework-predictors.mulberry32 must be the canonical function");
  assert.equal(latencyMulberry32, seededRng, "defect-latency-pair.mulberry32 must be the canonical function");
  assert.equal(makeRng, seededRng, "discovery-path-classify.makeRng must be the canonical function");
});

test("AC1 — the alias preserves the recorded seed's draw sequence (reproducibility primitive)", () => {
  // A seed recorded in an artifact must reproduce the same draw for every reader; the re-export
  // must not change a single output value.
  const a = benchMulberry32(20261211), b = seededRng(20261211);
  const drawA = Array.from({ length: 5 }, () => a());
  const drawB = Array.from({ length: 5 }, () => b());
  assert.deepEqual(drawA, drawB, "same seed ⇒ same sequence through the alias");
  // The value is pinned, not only compared to itself: if the algorithm moved, this changes.
  // Measured 2026-12-12 from the canonical `seededRng(20261211)` in this tree.
  assert.deepEqual(drawA, [
    0.5383759145624936, 0.8428401004057378, 0.5141253229230642, 0.8984835273586214, 0.633899049134925,
  ]);
});
