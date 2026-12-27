// @test-group product
// kernel-finite-number.test.mjs — the kernel leaf `packages/quay/src/kernel/finite-number.ts`.
//
// Task: gap-routine-semantic-dedup-scan-number-narrower-fifteen-sites. Routine `semantic-dedup-scan`
// finding `number-narrower-fifteen-sites`, runId `semantic-dedup-scan-1798371646316`, ts
// 2026-12-27T11:40:46.316Z (kind `byte-identical-body`, verdict `real-duplication`): the SAME body
//     typeof v === "number" && Number.isFinite(v) ? v : null
// was re-declared at 15 sites under five different names, and TWICE inside one file
// (`packages/quay/src/observation/liveness.ts:687` and `:732`). The finding's own diagnosis is the one
// this file is written against: no canonical home existed, so the copies could agree only by hand.
//
// WHAT THIS FILE IS FOR — and why the obvious test would have been the wrong one.
//
// The tempting test is "the narrower returns null for NaN and passes 3 through". That test PASSED
// before the fix too — fifteen times over, in fifteen private helpers. It is the 硬规则 4 推论三 shape:
// a criterion satisfied by the OLD arrangement measures nothing about the change. A test of the FIX
// must fail if the duplication returns. So the assertions here are structural first, behavioral second:
//
//   ① SINGLE SOURCE — the body appears in exactly ONE production file, and that file is the kernel
//      leaf. The needle is PARAM-NAME-AGNOSTIC (a backreference), because the finding's copies were
//      byte-identical only up to the parameter's name (`value`, `n`, `x`, `t`, `actualTokens` …): a
//      fixed-`v` needle would call a re-introduced `value`-named copy clean.
//   ② NO PRIVATE COPIES / REAL IMPORTS — every former copy must reach the leaf by a resolvable import
//      specifier and must not carry the body. ① alone would also pass if the call sites were deleted
//      outright; ② pins that they still REACH the one implementation instead of losing the capability.
//   ③ BEHAVIOR — enumerated, not sampled: a measured `0` survives, `NaN`/±`Infinity` do not, and a
//      numeric STRING is `null` (never coerced into a fabricated reading — 硬规则 3b).
//   ④ NEGATIVE CONTROLS — (a) the needle really exists in the leaf, so ① cannot pass by searching for a
//      phantom; (b) the scan predicate must match a RENAMED-parameter copy (else ① is blind to the
//      exact escape route it exists to catch) and must NOT match the near-misses left in place
//      (`Number.isFinite(v) ? v : null` without the typeof half, and `&& v > 0` domain guards);
//      (c) dropping the `Number.isFinite` half really does let `NaN` out — so ③'s NaN arm is load-bearing.
//   ⑤ KERNEL BOUNDARY — the home imports nothing (import-graph-check 第四规则, vacuously satisfied).
//
// Run: node --no-warnings --experimental-strip-types --test packages/quay/test/kernel-finite-number.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { finiteNumberOrNull, isFiniteNumber } from "../src/kernel/finite-number.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");

const KERNEL_LEAF = "packages/quay/src/kernel/finite-number.ts";

/** The exact body with a NAMED-BACKREFERENCE parameter — see ① for why it is not a fixed-`v` string. */
const BODY_RE = /typeof\s+([A-Za-z_$][\w$]*)\s*===\s*["']number["']\s*&&\s*Number\.isFinite\(\1\)\s*\?\s*\1\s*:\s*null/g;

/** Every production file the finding named, plus the sibling copies a 硬规则 5b sweep of the same body
 *  turned up. Each must now IMPORT the leaf (`importSpecFor` below derives the specifier from the
 *  file's own depth, so this list cannot go stale when a file moves between layers). */
const FORMER_COPIES = [
  // the finding's own paymail list
  "plugin/scripts/archguard-runner.ts",
  "plugin/scripts/dispatch-gap-profile.ts",
  "plugin/scripts/duration-report.ts",
  "plugin/scripts/fan-in-critical-path.ts",
  "plugin/scripts/suite-evidence-report.ts",
  "plugin/scripts/throughput-ab.ts",
  "packages/quay/src/observation/liveness.ts",
  "packages/quay/src/observation/records.ts",
  "packages/quay/src/serve/feat/serve-tests.ts",
  // 硬规则 5b: the same body, byte-identical, in files the finding's probe did not print
  "plugin/scripts/design-evolution-readings.ts",
  "plugin/scripts/experiment-manifest.ts",
  "plugin/scripts/report-model-host.ts",
  "plugin/scripts/meta-parking-readings.ts",
  "plugin/scripts/resource-anomaly-detector.ts",
  "plugin/scripts/worker-retry-exemption.ts",
  "plugin/scripts/task-granularity-advice.ts",
  "plugin/scripts/coldstart-carrier-routine.ts",
  "plugin/scripts/arch-discovery-routine.ts",
  "plugin/scripts/inner-wakeup-heartbeat-check.ts",
  "packages/quay/src/observation.ts",
  "packages/quay/src/report/report-model-call.ts",
];

/** The same surface the finding's probe scans (plugin + packages), with the probe's own exclusions. */
const SCAN_ROOTS = ["plugin", "packages"];
const SCAN_EXTS = new Set([".ts", ".mjs", ".js"]);
const PROBE_EXCLUDED_SEGMENTS = new Set(["node_modules", "dist", "archive", "test", "__tests__", "fixtures"]);
/** `packages/quay/plugin/` is the GITIGNORED npm-pack STAGING MIRROR — a byte copy of `plugin/` made by
 *  delivery-standalone-smoke.sh and `rm -rf`'d right after. Counting it would count the SAME file twice,
 *  not find a second implementation, so it is skipped — and the skip is PRINTED, never silent. */
const STAGING_MIRROR_SEGMENT = "/packages/quay/plugin/";

let stagingMirrorSkips = 0;

function walkProductionSources(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    // A directory that vanished between its parent's listing and this readdir is the staging-mirror
    // walk→read race — NOT-EVALUATED, not a violation (硬规则 3b). Anywhere else ENOENT is a real
    // failure (a production directory that disappeared must not be laundered into "not covered").
    const slashPath = dir.split(path.sep).join("/") + "/";
    if (err.code === "ENOENT" && slashPath.includes(STAGING_MIRROR_SEGMENT)) {
      stagingMirrorSkips++;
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

/** Files whose TEXT `predicate(text)` accepts, as repo-relative POSIX paths. */
function filesMatching(predicate) {
  const hits = [];
  for (const root of SCAN_ROOTS) {
    for (const abs of walkProductionSources(path.join(REPO_ROOT, root))) {
      const rel = relPath(abs);
      if (rel.startsWith("packages/quay/plugin/")) {
        stagingMirrorSkips++;
        continue;
      }
      if (predicate(fs.readFileSync(abs, "utf8"))) hits.push(rel);
    }
  }
  if (stagingMirrorSkips > 0) {
    console.log(`# skipped ${stagingMirrorSkips} staging-mirror path(s) under packages/quay/plugin/ — byte copies of plugin/, not second implementations`);
  }
  return hits.sort();
}

/** The import specifier `rel` must use to reach the leaf — derived, so a moved file cannot silently
 *  drop out of ② (a hardcoded "../../plugin/scripts/…"-vs-"../" split would). */
function importSpecFor(rel) {
  const spec = path.posix.relative(path.posix.dirname(rel), KERNEL_LEAF);
  return spec.startsWith(".") ? spec : `./${spec}`;
}

const bodiesIn = (text) => [...text.matchAll(BODY_RE)].map((m) => m[1]);

test("① the body exists exactly ONCE in the production tree — in the kernel leaf", () => {
  const hits = filesMatching((text) => bodiesIn(text).length > 0);

  // The one home. If the body is ever moved, this line says where it went.
  assert.ok(hits.includes(KERNEL_LEAF), `the kernel leaf must carry the body; found it in: ${JSON.stringify(hits)}`);

  // THE FINDING'S OWN PREDICATE, re-run over the whole tree (not just the reported files): fifteen
  // private declarations under five names, two of them in one file. The fix is that the count is 1.
  assert.deepEqual(
    hits,
    [KERNEL_LEAF],
    `expected the body in exactly 1 production file (${KERNEL_LEAF}), got ${hits.length}: ${JSON.stringify(hits)}`,
  );
});

test("② every former copy imports the one leaf and carries no local body", () => {
  for (const rel of FORMER_COPIES) {
    const abs = path.join(REPO_ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} vanished while under judgment (not-evaluated, not clean)`);
    const text = fs.readFileSync(abs, "utf8");

    // No local re-declaration, under ANY parameter name (① catches the body too; this one names the
    // offending file, which is the difference between "one file is dirty" and "you broke this file").
    assert.deepEqual(
      bodiesIn(text),
      [],
      `${rel} must not declare the narrowing body — it belongs to ${KERNEL_LEAF} (finding number-narrower-fifteen-sites)`,
    );

    // …and it must still REACH the one implementation (① alone would pass if the call site were
    // deleted outright, which would lose the capability rather than converge it).
    const spec = importSpecFor(rel);
    assert.ok(
      text.includes(spec),
      `${rel} must import from '${spec}' — the kernel leaf is the only implementation of this narrowing`,
    );
  }
});

test("③ behavior: a measured 0 survives, NaN/±Infinity do not, and a numeric STRING is never coerced", () => {
  // Enumerated, not sampled — every arm is a distinct reason the guard exists.
  assert.equal(finiteNumberOrNull(0), 0, "a measured zero is a READING — it must not collapse to null");
  assert.equal(finiteNumberOrNull(1.5), 1.5);
  assert.equal(finiteNumberOrNull(-42), -42);
  assert.ok(Object.is(finiteNumberOrNull(-0), -0), "negative zero is a finite number and is passed through untouched");

  assert.equal(finiteNumberOrNull(Number.NaN), null, "NaN is typeof number but is NOT a reading");
  assert.equal(finiteNumberOrNull(Number.POSITIVE_INFINITY), null);
  assert.equal(finiteNumberOrNull(Number.NEGATIVE_INFINITY), null);

  assert.equal(finiteNumberOrNull("5"), null, "a numeric STRING must not be coerced — that fabricates a reading");
  assert.equal(finiteNumberOrNull(""), null);
  assert.equal(finiteNumberOrNull(null), null);
  assert.equal(finiteNumberOrNull(undefined), null);
  assert.equal(finiteNumberOrNull(true), null);
  assert.equal(finiteNumberOrNull(5n), null, "a BigInt is not a number field");
  assert.equal(finiteNumberOrNull({}), null);
  assert.equal(finiteNumberOrNull([]), null);
  assert.equal(finiteNumberOrNull(new Number(5)), null, "a boxed Number is an object, not a number");

  // The predicate must agree with the narrower on every arm above (one definition, two shapes).
  const armChecks = [0, 1.5, -42, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "5", "", null, undefined, true, 5n, {}, [], new Number(5)];
  for (const v of armChecks) {
    assert.equal(
      isFiniteNumber(v),
      finiteNumberOrNull(v) !== null,
      `isFiniteNumber and finiteNumberOrNull must agree on ${typeof v} ${String(v)}`,
    );
  }

  // …and the guard makes the value USABLE as a number after the check (that is the type narrowing).
  const raw = [1, "2", Number.NaN, 3, null, Number.POSITIVE_INFINITY];
  const numbers = raw.filter(isFiniteNumber);
  assert.deepEqual(numbers, [1, 3], "filtering a carrier's values with the guard keeps exactly the finite ones");
  assert.equal(numbers.reduce((a, b) => a + b, 0), 4);
});

test("④ negative controls: the needle is real, the predicate sees renamed copies, and the finite half is load-bearing", () => {
  const leafText = fs.readFileSync(path.join(REPO_ROOT, KERNEL_LEAF), "utf8");
  // (a) The needle is not a phantom: the leaf really carries it, so ① is not searching for a string
  //     that appears nowhere (which would make every count "clean").
  assert.ok(bodiesIn(leafText).length > 0, "the BODY needle must match in the kernel leaf itself");
  assert.ok(bodiesIn(leafText).includes("v"), "the implementation's parameter name must be recognised by the needle");

  // (b) The predicate is PARAM-NAME-AGNOSTIC in the direction the finding's copies actually varied —
  //     a renamed copy must be caught, or ① is blind to the very escape route it exists for.
  assert.deepEqual(bodiesIn(`return typeof value === "number" && Number.isFinite(value) ? value : null;`), ["value"]);
  assert.deepEqual(bodiesIn(`const n = typeof x === "number" && Number.isFinite(x) ? x : null;`), ["x"]);
  assert.deepEqual(bodiesIn(`estimated: typeof estimatedTokens === "number" && Number.isFinite(estimatedTokens) ? estimatedTokens : null,`), ["estimatedTokens"]);
  // …and it must NOT match the near-misses this task deliberately left in place (they are DIFFERENT
  // predicates, not copies): the typeof-less form, a domain-bounded form, and a non-null fallback.
  assert.deepEqual(bodiesIn(`return Number.isFinite(v) ? v : null;`), [], "the typeof-less form is not this body");
  assert.deepEqual(bodiesIn(`return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;`), [], "a positive-only guard is a different predicate");
  assert.deepEqual(bodiesIn(`return typeof v === "number" && Number.isFinite(v) ? v : 0;`), [], "a zero fallback is a different contract (it fabricates a reading)");
  // Backreference sanity: a body whose halves name DIFFERENT variables is not this body.
  assert.deepEqual(bodiesIn(`return typeof a === "number" && Number.isFinite(b) ? a : null;`), []);

  // (c) Drop the `Number.isFinite` half and NaN really does escape — so ③'s NaN arm is load-bearing
  //     rather than a restatement of the typeof check.
  const withoutFiniteHalf = (v) => (typeof v === "number" ? v : null);
  assert.ok(Number.isNaN(withoutFiniteHalf(Number.NaN)), "the finite half is what keeps NaN out; without it NaN escapes");
  assert.equal(finiteNumberOrNull(Number.NaN), null);
});

test("⑤ the home is a kernel leaf — it imports nothing (import-graph-check 第四规则)", () => {
  const leafText = fs.readFileSync(path.join(REPO_ROOT, KERNEL_LEAF), "utf8");
  const importStatements = leafText.split("\n").filter((line) => /^\s*(import|export)\b[^;]*\bfrom\s+["']/.test(line));
  assert.deepEqual(importStatements, [], `a kernel leaf must not import anything; found: ${JSON.stringify(importStatements)}`);
  assert.ok(!/\bimport\s*\(/.test(leafText), "a kernel leaf must not use a dynamic import() either");
});
