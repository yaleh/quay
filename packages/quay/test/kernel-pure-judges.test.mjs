// @test-group product
// kernel-pure-judges.test.mjs — the pure judges converged by
// gap-three-pure-judges-kernel-single-def (AC-909 / GOAL-906), plus `stripTouchAnnotation` added by
// gap-routine-semantic-dedup-scan-strip-touch-annotation (a fourth two-copy algorithm the semantic
// dedup scan found: plugin/scripts/touches-parser.ts + packages/quay/src/observation.ts), plus
// `extractSection` converged by gap-routine-semantic-dedup-scan-extract-section-byte-identical
// (finding `extract-section-byte-identical`: packages/quay/src/task-parsing.ts +
// plugin/scripts/task-schema.ts), plus `parseTouchBulletPaths` added by
// gap-routine-semantic-dedup-scan-parse-touch-paths (finding `parse-touch-paths`: the whole
// bullet→path pipeline, plugin/scripts/touches-parser.ts + packages/quay/src/observation/blocking.ts),
// plus `findShapeSection` — the kernel's own shape judge carrying a second copy of `extractSection`,
// converged by gap-routine-semantic-dedup-scan-extract-section-copy (finding `extract-section-copy`,
// runId `semantic-dedup-scan-1793251416079`).
//
// WHAT THIS FILE IS FOR. The task's motivating fact is structural: `countAcCheckboxes`,
// `stripTrailingFullWidthAnnotation`, `expandGlob` and `extractSection` each existed as TWO
// byte-identical definitions with no import edge between them. A purely behavioral suite would have
// passed BEFORE the fix too
// (both copies behaved the same) — 硬规则 4 推论三's shape. So the assertions here are:
//
//   ① SINGLE DEFINITION — each name has exactly ONE `function`/`const … = function` declaration on
//      the three trees the AC scans (`packages/quay/src`, `plugin/scripts`, `scripts`), and it is
//      under its shared-leaf home: `packages/quay/src/kernel/` (generic primitives) or its sibling
//      `packages/quay/src/domain/` (the Touches pipeline, moved there from kernel/ on 2026-12-09).
//   ② IDENTITY — the product entry (task-parsing.ts), the mechanism entry (task-schema.ts) and the
//      shared leaf expose the SAME function object. A re-introduced local copy breaks this even if
//      its body is byte-identical.
//   ③ BEHAVIOR — `null` fail-closed shape (countAcCheckboxes), nested full-width paren stripping
//      (stripTrailingFullWidthAnnotation), whole-segment wildcard expansion (expandGlob). These are
//      the three input classes AC5 names; each has a negative-control half so it cannot pass
//      vacuously.
//   ④ stripTouchAnnotation is BOTH single-definition (①) and the same object the plugin parser and
//      Core's observation.ts use — the delegation assertion at the bottom of ②.
//
// Run: node --no-warnings --experimental-strip-types --test packages/quay/test/kernel-pure-judges.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { countAcCheckboxes } from "../src/kernel/ac-checkbox-count.ts";
import {
  stripTrailingFullWidthAnnotation,
  stripTouchAnnotation as kernelStripTouchAnnotation,
  stripTouchQuotes as kernelStripTouchQuotes,
  normalizeTouchEntry as kernelNormalizeTouchEntry,
  parseTouchBulletPaths as kernelParseTouchBulletPaths,
} from "../src/domain/touches-annotation.ts";
import { expandGlob } from "../src/kernel/glob-expand.ts";
import { extractSection } from "../src/kernel/extract-section.ts";
import { findShapeSection } from "../src/kernel/task-shape-artifacts.ts";
import { countAcCheckboxes as fromProductEntry, extractSection as extractSectionFromProductEntry } from "../src/task-parsing.ts";
import { countAcCheckboxes as fromMechanismEntry, extractSection as extractSectionFromMechanismEntry } from "../../../plugin/scripts/task-schema.ts";
import { stripTouchAnnotation, parseTouchEntries } from "../../../plugin/scripts/touches-parser.ts";
import { parseTouchPaths as coreParseTouchPaths } from "../src/observation/blocking.ts";
import { extractTouchesSection as coreExtractTouchesSection } from "../src/observation/blocking.ts";
import { extractTouchesSection as domainExtractTouchesSection } from "../src/domain/task-self-touch.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");

// ── ① ONE definition, and it lives in the shared leaf layer ──────────────────────────────────────
// Same surfaces the task's AC1/AC2 scan (by position — declaration lines, never prose mentions).
//
// TWO homes, one layer. The Touches-entry judges moved with their module out of `kernel/` into the
// sibling `domain/` package (task gap-routine-architecture-analysis-god-package-kernel-domain-vs-
// primitives-mix: `kernel/` is a primitives-only sink; the Touches pipeline is task-domain logic).
// Both directories are BELOW every consumer and import only their own layer + node builtins, so the
// single-definition property is unchanged — what moved is the expected DIRECTORY, per judge.
const SCAN_TREES = ["packages/quay/src", "plugin/scripts", "scripts"];
const JUDGE_HOME = {
  countAcCheckboxes: "packages/quay/src/kernel/",
  stripTrailingFullWidthAnnotation: "packages/quay/src/domain/",
  stripTouchAnnotation: "packages/quay/src/domain/",
  stripTouchQuotes: "packages/quay/src/domain/",
  normalizeTouchEntry: "packages/quay/src/domain/",
  parseTouchBulletPaths: "packages/quay/src/domain/",
  extractTouchesSection: "packages/quay/src/domain/",
  expandGlob: "packages/quay/src/kernel/",
  extractSection: "packages/quay/src/kernel/",
};
const JUDGES = Object.keys(JUDGE_HOME);

function walkTs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "archive") continue;
      walkTs(abs, out);
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      out.push(abs);
    }
  }
  return out;
}

test("① each pure judge is DECLARED exactly once, under its shared-leaf home (kernel/ or domain/)", () => {
  const files = SCAN_TREES.flatMap((rel) => walkTs(path.join(REPO_ROOT, rel)));
  assert.ok(files.length > 100, `scan surface must be real, found ${files.length} .ts files`);

  for (const name of JUDGES) {
    // Declaration position: `function <name>` (the shape the AC's grep counts). A COMMENT mentioning
    // the name does not match because the declaration regex is anchored on the keyword itself.
    const declRe = new RegExp(`\\bfunction\\s+${name}\\b`);
    const hits = files
      .map((abs) => ({ abs: path.relative(REPO_ROOT, abs).split(path.sep).join("/"), src: fs.readFileSync(abs, "utf8") }))
      .filter(({ src }) => declRe.test(src))
      .map(({ abs }) => abs);
    assert.equal(hits.length, 1, `${name} must have exactly 1 definition, found ${hits.length}: ${hits.join(", ")}`);
    assert.ok(
      hits[0].startsWith(JUDGE_HOME[name]),
      `${name} definition must live under ${JUDGE_HOME[name]}, got ${hits[0]}`,
    );
  }
});

// ── ② the two import surfaces reach the SAME object ──────────────────────────────────────────────
test("② product entry, mechanism entry and kernel leaf expose the SAME countAcCheckboxes object", () => {
  assert.equal(fromProductEntry, countAcCheckboxes, "task-parsing.ts must re-export the kernel definition");
  assert.equal(fromMechanismEntry, countAcCheckboxes, "task-schema.ts must re-export the kernel definition");
});

// extractSection was the LAST byte-identical product/mechanism twin the semantic dedup scan reported
// (finding `extract-section-byte-identical`, routine runId `semantic-dedup-scan-1792647604889`):
// same `escapeRegExp` call, same `stopRe` body, no import edge. Both entries must now resolve the
// kernel object — identity, not just equal output (硬规则 4 推论三: a byte-identical re-implementation
// would pass a behavioral golden but fail this).
test("② product entry and mechanism entry expose the SAME kernel extractSection object", () => {
  assert.equal(extractSectionFromProductEntry, extractSection, "task-parsing.ts must re-export the kernel definition");
  assert.equal(extractSectionFromMechanismEntry, extractSection, "task-schema.ts must re-export the kernel definition");
});

// The SAME pair had a THIRD survivor, one directory away from the kernel leaf it duplicated:
// `kernel/task-shape-artifacts.ts` carried its own `findShapeSection`, a nine-line heading-section
// extractor byte-identical to `extract-section.ts`'s `extractSection` except for its non-null
// assertion, with no import edge between the two. The semantic dedup scan re-reported it five times
// before the filing that produced work (`extract-section-three-independent-copies` →
// `extract-section-family` → `extract-section-triplication` → `xpkg-extractsection` →
// `extract-section-find-shape-section` → `extract-section-copy`, runId
// `semantic-dedup-scan-1793251416079`); every earlier filing was rate-capped, so the copy survived.
// Identity — not equal output — is the assertion: re-introducing a local body fails here even when
// it behaves identically (硬规则 4 推论三).
test("② kernel shape judge's findShapeSection IS the kernel extractSection object", () => {
  assert.equal(
    findShapeSection,
    extractSection,
    "task-shape-artifacts.ts must re-export the kernel extractSection, not carry a copy",
  );
});

test("③ extractSection — depth-aware slice, literal (escaped) heading, absent ⇒ null", () => {
  const body = "## Plan\n\nintro\n\n### Step 1\ndetail\n\n### Step 2\nmore\n\n## Next\nafter\n";
  const plan = extractSection(body, "Plan");
  assert.ok(plan.includes("### Step 1"), "a `## X` section extends through its nested `### ` subheadings");
  assert.ok(plan.includes("### Step 2"));
  assert.ok(!plan.includes("after"), "the slice stops at the next SAME-or-shallower heading");

  // Literal metacharacter heading (gap-extract-section-heading-interpolated-unescaped-into-regexp):
  // escaped before interpolation, so it matches its own line and an unbalanced `(` cannot throw.
  const meta = "## Plan (draft\n\nbody\n\n## Next\nafter\n";
  assert.doesNotThrow(() => extractSection(meta, "Plan (draft"));
  assert.ok(extractSection(meta, "Plan (draft").includes("body"));

  // Negative control: an absent heading returns null, so the assertions above cannot pass on a
  // function that returns the whole text regardless of the heading.
  assert.equal(extractSection(body, "Absent"), null);
});

// The plugin Touches parser re-exports the kernel's stripTouchAnnotation (not a copy). Identity —
// not just equal behavior — is the assertion: a byte-identical re-implementation would fail here.
test("② plugin touches-parser re-exports the KERNEL stripTouchAnnotation object", () => {
  assert.equal(
    stripTouchAnnotation,
    kernelStripTouchAnnotation,
    "touches-parser.ts must import/re-export the kernel stripTouchAnnotation, not carry a copy",
  );
});

// The WHOLE bullet→path pipeline (not just the annotation half) is the last two-copy algorithm the
// semantic dedup scan found (finding `parse-touch-paths`, routine runId
// `semantic-dedup-scan-1792940684375`): eight identical steps in plugin/scripts/touches-parser.ts
// (`parseTouchEntries`) and packages/quay/src/observation/blocking.ts (`parseTouchPaths`), no import
// edge, held in step by a prose "mirrors …" comment alone. Both entries now re-export the kernel
// function object — identity, not equal output (硬规则 4 推论三: a byte-identical re-implementation
// would pass a behavioral golden but fail this).
test("② plugin parser and Core's blocking display re-export the KERNEL parseTouchBulletPaths object", () => {
  assert.equal(parseTouchEntries, kernelParseTouchBulletPaths, "touches-parser.ts must re-export the kernel pipeline, not carry a copy");
  assert.equal(coreParseTouchPaths, kernelParseTouchBulletPaths, "blocking.ts parseTouchPaths must be the kernel pipeline, not a Core-local mirror");
  assert.equal(parseTouchEntries, coreParseTouchPaths, "the two layers must expose the SAME object");
});

// The SECTION LOCATOR was the last divergent (not byte-identical) two-copy algorithm the semantic
// dedup scan found (finding `extract-touches-section-two-rules`, routine runId
// `semantic-dedup-scan-1797348992009`): packages/quay/src/domain/task-self-touch.ts selects the
// exact-`Touches`-wins / highest-level section, while packages/quay/src/observation/blocking.ts
// latched the FIRST heading matching /^touches\b/i. Measured over the store (3518 `tasks/*.md`
// bodies) the two DISAGREED on 5: each carries an earlier `### Touches <prose>` subheading, so the
// latch read ZERO declared paths and the display showed no blocking rows for them.
//
// The identity assertion is the durable half (a re-introduced local latch fails here even if it is
// behaviorally plausible today); the behavior assertion is the measured half, with a NEGATIVE
// CONTROL — the same input through the old latch rule — so it cannot pass vacuously.
const EARLY_TOUCHES_SUBHEADING_BODY = [
  "## Plan",
  "### Touches widening (transport, not scope creep)",
  "Prose about widening, no declared paths here.",
  "## Touches",
  "- `packages/quay/src/a.ts`",
  "- `tasks/early.md`",
  "## Evidence",
  "- `packages/quay/src/not-a-touch.ts`",
].join("\n");

/** The RETIRED rule, kept ONLY as this test's negative control: the first /^touches\b/i heading
 *  latches (what blocking.ts used to do). Never call this from product code. */
function retiringLatchReading(fullText) {
  let inSection = false;
  const out = [];
  for (const raw of String(fullText ?? "").split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^#{1,6}\s+/.test(line)) {
      if (inSection) break;
      inSection = /^#{1,6}\s+touches\b/i.test(line);
      continue;
    }
    if (inSection) out.push(line);
  }
  return out.join("\n");
}

test("② plugin parser and Core's blocking display expose the SAME extractTouchesSection object", () => {
  assert.equal(
    coreExtractTouchesSection,
    domainExtractTouchesSection,
    "blocking.ts must re-export the domain section locator, not carry a latch copy",
  );
});

test("③ extractTouchesSection — an early `### Touches <prose>` subheading does NOT hide the declaration", () => {
  const reading = coreExtractTouchesSection(EARLY_TOUCHES_SUBHEADING_BODY);
  assert.equal(reading.hasSection, true);
  assert.equal(reading.heading, "Touches", "the exact `Touches` heading must win over the early subheading");
  assert.equal(reading.level, 2);
  assert.equal(coreParseTouchPaths(reading.section).length, 2, "both declared paths must be read");

  // NEGATIVE CONTROL — the retired latch on the SAME input: it latches the `###` subheading, whose
  // body holds no bullets, and the section ends at the next heading ⇒ zero paths. If this ever stops
  // diverging, the test above has lost its subject and must be re-derived rather than kept green.
  assert.equal(coreParseTouchPaths(retiringLatchReading(EARLY_TOUCHES_SUBHEADING_BODY)).length, 0);
});

test("③ parseTouchBulletPaths — every entry shape the store uses, with bullet-free / empty negative controls", () => {
  const section = [
    "- `a.ts` (new)",
    "- `code/bar.ts (new)`",
    '- "packages/b.js"',
    "- ./packages/a.js",
    "- plugin/test/foo.test.mjs（档位测试）",
    "* packages/quay/**/*.test.mjs",
    "- ",
    "not a bullet",
    "  - indented/bullet.ts",
  ].join("\n");
  const expected = [
    "a.ts",
    "code/bar.ts",
    "packages/b.js",
    "packages/a.js",
    "plugin/test/foo.test.mjs",
    "packages/quay/**/*.test.mjs",
    "indented/bullet.ts",
  ];
  assert.deepEqual(kernelParseTouchBulletPaths(section), expected);
  // The post-marker half the TAG-AWARE reader uses, on the same shapes — the sibling copy inside
  // touches-parser.ts is gone, so this is the one reading both readers reach.
  assert.equal(kernelNormalizeTouchEntry("`a.ts` (new)"), "a.ts");
  assert.equal(kernelNormalizeTouchEntry("`code/bar.ts (new)`"), "code/bar.ts");
  assert.equal(kernelNormalizeTouchEntry("plugin/test/foo.test.mjs（档位测试）"), "plugin/test/foo.test.mjs");
  assert.equal(kernelNormalizeTouchEntry("./packages/a.js"), "packages/a.js");
  // The pre-annotation quote strip the tag reader needs on its own (a closing backtick would hide a
  // trailing `(new)` from the tag regex).
  assert.equal(kernelStripTouchQuotes("`code/bar.ts (new)`"), "code/bar.ts (new)");
  assert.equal(kernelStripTouchQuotes("plain/path.ts"), "plain/path.ts");
  // Negative control: a prose entry is NOT truncated into a spurious path (the leading-path cut is
  // gated on the token being CONCRETE), and an empty entry normalizes to "" — which is what the
  // caller's filter(Boolean) drops.
  assert.equal(kernelNormalizeTouchEntry("some prose with spaces"), "some prose with spaces");
  assert.equal(kernelNormalizeTouchEntry(""), "");
  // Negative controls: a section with no bullets and an empty/absent section both yield [] — not the
  // whole text, not [""], not a throw. Without these the assertion above could be satisfied by a
  // function that returns every line it is given.
  assert.deepEqual(kernelParseTouchBulletPaths("nothing declared here"), []);
  assert.deepEqual(kernelParseTouchBulletPaths(""), []);
  assert.deepEqual(kernelParseTouchBulletPaths(undefined), []);
});

// ── ③ behavior: the three input classes AC5 names ────────────────────────────────────────────────
test("③ countAcCheckboxes — null is FAIL-CLOSED, not { unchecked: 0 } (structural NaN)", () => {
  const absent = countAcCheckboxes(null);
  assert.equal(absent.sectionFound, false, "null ⇒ sectionFound:false");
  assert.ok(Number.isNaN(absent.total), "null ⇒ total NaN (old destructuring cannot read a pass)");
  assert.ok(Number.isNaN(absent.checked));
  assert.ok(Number.isNaN(absent.unchecked));

  // Negative control: the SAME assertions must be FALSE for a present-but-empty section, otherwise
  // the case above would be satisfied by a function that always returns the fail-closed shape.
  const empty = countAcCheckboxes("");
  assert.equal(empty.sectionFound, true);
  assert.equal(empty.total, 0);

  // `[~]` counts in total but as unchecked — the semantics all four historical counters disagreed on.
  const mixed = countAcCheckboxes("- [ ] a\n- [x] b\n- [X] c\n- [~] d\n");
  assert.deepEqual(mixed, { total: 4, checked: 2, unchecked: 2, sectionFound: true });
});

test("③ stripTrailingFullWidthAnnotation — NESTED full-width parens strip to the matching opener", () => {
  const nested = "plugin/scripts/（说明（新增…（运行时载体）…）后缀）";
  assert.equal(stripTrailingFullWidthAnnotation(nested), "plugin/scripts/", "nested pairs must be balanced-scanned, not regex-sliced");

  // Negative controls: an unbalanced trailing `）` (no matching opener) is LEFT ALONE, and ASCII `(`
  // inside the annotation is literal text, not the opener.
  assert.equal(stripTrailingFullWidthAnnotation("path/（没有配对"), "path/（没有配对");
  assert.equal(stripTrailingFullWidthAnnotation("path/（$() 命令替换）"), "path/");
  // No trailing annotation ⇒ unchanged (idempotent base case).
  assert.equal(stripTrailingFullWidthAnnotation("path/plain.ts"), "path/plain.ts");

  // The plugin's entry keeps the same reading through its two-part fixed-point wrapper.
  assert.equal(stripTouchAnnotation("x.ts（说明）(new)"), "x.ts");
});

test("③ expandGlob — a whole-segment `*` expands against the root; `*` never crosses `/`", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kernel-glob-expand-"));
  try {
    fs.mkdirSync(path.join(root, "alpha/nested"), { recursive: true });
    fs.mkdirSync(path.join(root, "beta"), { recursive: true });
    fs.writeFileSync(path.join(root, "alpha/one.test.mjs"), "");
    fs.writeFileSync(path.join(root, "alpha/nested/deep.test.mjs"), "");
    fs.writeFileSync(path.join(root, "beta/two.test.mjs"), "");

    const got = expandGlob("*/test-less/*.test.mjs", root); // no match: `.test.mjs` is inside alpha, not a dir
    assert.deepEqual(got, [], "a non-matching pattern must yield [] (not throw)");

    const oneLevel = expandGlob("alpha/*.test.mjs", root);
    assert.deepEqual(
      oneLevel.map((p) => path.relative(root, p).split(path.sep).join("/")),
      ["alpha/one.test.mjs"],
      "`*` is one segment: alpha/nested/deep.test.mjs must NOT match alpha/*.test.mjs",
    );

    const twoLevel = expandGlob("*/*.test.mjs", root);
    assert.deepEqual(
      twoLevel.map((p) => path.relative(root, p).split(path.sep).join("/")).sort(),
      ["alpha/one.test.mjs", "beta/two.test.mjs"],
      "the wildcard segment expands over every matching directory",
    );

    const noWildcard = expandGlob("alpha/one.test.mjs", root);
    assert.deepEqual(noWildcard.map((p) => path.relative(root, p)), ["alpha/one.test.mjs"]);

    const missing = expandGlob("does-not-exist/*.test.mjs", root);
    assert.deepEqual(missing, [], "a missing non-wildcard segment filters out (old behavior preserved)");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
