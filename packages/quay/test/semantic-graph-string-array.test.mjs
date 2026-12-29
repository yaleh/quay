// @test-group product
// semantic-graph-string-array.test.mjs — the `semantic/graph/` leaf
// `packages/quay/src/semantic/graph/string-array.ts`.
//
// Task: gap-routine-architecture-analysis-duplication-asstringarray-in-semantic-graph. Routine
// `architecture-analysis` finding `duplication-asstringarray-in-semantic-graph`, runId
// `architecture-analysis-1798555092851`, ts 2026-12-29T14:38:12.851Z, kind `duplication`, verdict
// `real-duplication`: `agent-context.ts` and `cockpit-contract.ts` each declared a byte-identical
// 9-line / 66-token private `asStringArray` (both bodies sha256
// 825717cf44c654eb82bb194b510e583dc5aec59f82ea5b9dcb9a13f8f6aeead4, both non-exported). Both copies
// sit inside ONE package, so no import boundary excused them.
//
// WHAT THIS FILE IS FOR — and why the obvious test would have been the wrong one.
//
// "It returns null for a non-array and the strings for an array" PASSED before the fix too, twice over
// — a criterion the OLD arrangement already satisfied measures nothing about the change (硬规则 4
// 推论三). A test of the FIX must fail if the duplication returns. So the assertions are structural
// first, behavioural second:
//
//   ① SINGLE SOURCE, at the granularity the finding measured it: the null-returning body is declared
//      in exactly ONE production file, the leaf. The predicate is NAME- AND PARAMETER-AGNOSTIC (it
//      keys on the two hallmark statements of this contract, not on `asStringArray`), so a copy that
//      comes back under another name is still caught.
//   ② NO PRIVATE COPIES / REAL IMPORTS — both former declarations reach the leaf by a resolvable
//      specifier and no longer carry the body. ① alone would also pass if the call sites had been
//      deleted outright; ② pins that the capability still exists and that it is the leaf's.
//   ③ BEHAVIOUR — enumerated, not sampled; in particular `[]` (a legal reading) is never conflated
//      with `null` (the refusal), which is the ONE property that makes reusing
//      `kernel/frontmatter.ts`'s `[]`-returning namesake a wrong fix rather than a tidy one.
//   ④ NEGATIVE CONTROLS — (a) the needle really exists in the leaf, so ① cannot pass by searching for
//      a phantom; (b) the detector really catches a renamed copy in both declaration forms (a
//      function declaration and an arrow), so ① is not blind to the escape route it exists to catch;
//      (c) the detector does NOT match the kernel namesake, whose different return value is the
//      reason the two must stay separate.
//   ⑤ LEAF BOUNDARY — the home imports nothing, so it can never participate in a cycle and adds no
//      edge between its two consumers (`directory-cycle.test.mjs`).
//
// Run: node --no-warnings --experimental-strip-types --test packages/quay/test/semantic-graph-string-array.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { asStringArray } from "../src/semantic/graph/string-array.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");
const LEAF = "packages/quay/src/semantic/graph/string-array.ts";
const PRODUCTION_TREE = "packages/quay/src";

/** The hallmark sequence of the NULL-returning contract, in order and within one function body:
 *    if (!Array.isArray(<param>)) return null;
 *    const <out>[: string[]] = [];
 *    for (const <item> of <param>) { if (typeof <item> !== "string") return null; <out>.push(<item>); }
 *  Deliberately name- and parameter-agnostic (a function declaration, an arrow, or a method all
 *  contain it), but NOT so loose that the two near-misses found by the 硬规则 5b sweep match:
 *  `readManifest` (carrier-retention.ts) and the flake reader (ci-red-attribute.ts) also start with
 *  `!Array.isArray(...)) return null;` — what separates them is the `const <x>[: string[]] = []`
 *  accumulator, which is why that statement is part of the predicate. */
const HALLMARK_RE =
  /!\s*Array\.isArray\(\s*(?<param>[A-Za-z_$][\w$]*)\s*\)\s*\)\s*return\s+null\s*;\s*const\s+(?<out>[A-Za-z_$][\w$]*)(?:\s*:\s*string\[\])?\s*=\s*\[\s*\]\s*;[\s\S]{0,160}?typeof\s+[A-Za-z_$][\w$]*\s*!==\s*["']string["']\s*\)\s*return\s+null\s*;/g;

/** Every hallmark occurrence in `text` (with the parameter it refuses on, so a caller can see WHICH
 *  value was narrowed). */
function hallmarks(text) {
  HALLMARK_RE.lastIndex = 0;
  return [...text.matchAll(HALLMARK_RE)].map((m) => ({ index: m.index, param: m.groups.param, out: m.groups.out }));
}

function listTsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listTsFiles(full));
    else if (entry.isFile() && /\.(ts|mts|js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}
const toRel = (full) => path.relative(REPO_ROOT, full).split(path.sep).join("/");
const readRel = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The import specifier a file at `rel` must use to reach the leaf. Derived, not hardcoded, so this
 *  list cannot go stale if a consumer moves within the tree. */
function importSpecFor(rel) {
  const relDir = path.posix.dirname(rel);
  const leafNoExt = LEAF.replace(/\.ts$/, "");
  let spec = path.posix.relative(relDir, leafNoExt);
  if (!spec.startsWith(".")) spec = `./${spec}`;
  return `${spec}.ts`;
}

// The two declarations the finding printed — both must now IMPORT the leaf and carry no body.
const FORMER_DECLARATIONS = [
  "packages/quay/src/semantic/graph/agent-context.ts",
  "packages/quay/src/semantic/graph/cockpit-contract.ts",
];

// The namesake this fix deliberately does NOT reuse: `[]` where the leaf returns `null`.
const KERNEL_NAMESAKE = "packages/quay/src/kernel/frontmatter.ts";

// ── ① SINGLE SOURCE ─────────────────────────────────────────────────────────────────────────

test("① the null-returning body lives in exactly one production file — the leaf", () => {
  const hits = [];
  for (const full of listTsFiles(path.join(REPO_ROOT, PRODUCTION_TREE))) {
    for (const hit of hallmarks(fs.readFileSync(full, "utf8"))) hits.push({ file: toRel(full), index: hit.index });
  }
  assert.equal(
    hits.length,
    1,
    `expected exactly ONE null-returning string-array body under ${PRODUCTION_TREE}, found ${hits.length}: ` +
      JSON.stringify(hits, null, 2),
  );
  assert.equal(hits[0].file, LEAF, `the one copy must be the leaf, got ${hits[0].file}`);
});

test("① negative control: the needle really exists (① cannot pass by searching for a phantom)", () => {
  assert.equal(hallmarks(readRel(LEAF)).length, 1, "the leaf must contain exactly one hallmark occurrence");
});

test("① negative control: the detector catches a renamed function-declaration copy", () => {
  const copy = [
    "function toStringList(raw: unknown): string[] | null {",
    "  if (!Array.isArray(raw)) return null;",
    "  const out: string[] = [];",
    "  for (const element of raw) {",
    '    if (typeof element !== "string") return null;',
    "    out.push(element);",
    "  }",
    "  return out;",
    "}",
  ].join("\n");
  assert.equal(hallmarks(copy).length, 1, "a renamed declaration form must be detected");
});

test("① negative control: the detector catches a renamed arrow-function copy", () => {
  const copy = [
    "const toStrings = (raw: unknown): string[] | null => {",
    "  if (!Array.isArray(raw)) return null;",
    "  const out: string[] = [];",
    "  for (const element of raw) {",
    '    if (typeof element !== "string") return null;',
    "    out.push(element);",
    "  }",
    "  return out;",
    "};",
  ].join("\n");
  assert.equal(hallmarks(copy).length, 1, "an arrow form must be detected");
});

test("① negative control: the kernel namesake is NOT this contract (it returns [])", () => {
  const kernel = readRel(KERNEL_NAMESAKE);
  assert.equal(
    hallmarks(kernel).length,
    0,
    `${KERNEL_NAMESAKE} must not be classified as the null-returning flavour — its different return ` +
      "value is exactly why the two are separate definitions",
  );
});

test("① negative control: near-misses with a DIFFERENT contract are not matched", () => {
  // Both shapes are real code elsewhere in the repo (found by the 硬规则 5b sweep over
  // `plugin/scripts/` + `packages/quay/src/`): an `!Array.isArray(...)) return null;` that precedes a
  // filter/validation of some OTHER shape. Neither declares this contract, so a detector that reported
  // them would be answering a different question.
  const filterInsteadOfRefuse = [
    "function stringsOrNull(value: unknown): string[] | null {",
    "  if (!Array.isArray(value)) return null;",
    "  return value.filter((x) => typeof x === \"string\");", // silently DROPS non-strings
    "}",
  ].join("\n");
  const differentShape = [
    "if (obj === null || !Array.isArray(obj.flakes)) return null;",
    "const flakes: KnownFlake[] = [];",
    "for (const f of obj.flakes) {",
    "  const r = asRecord(f);",
    "  if (r === null) return null;",
    "  if (typeof r.test !== \"string\") return null;",
    "}",
  ].join("\n");
  assert.equal(hallmarks(filterInsteadOfRefuse).length, 0, "a filter-shaped nearer must not be reported");
  assert.equal(hallmarks(differentShape).length, 0, "a different-shape validator must not be reported");
});

// ── ② NO PRIVATE COPIES / REAL IMPORTS ─────────────────────────────────────────────────────

test("② both former declarations import the leaf and carry no private copy", () => {
  for (const rel of FORMER_DECLARATIONS) {
    const text = readRel(rel);
    assert.equal(hallmarks(text).length, 0, `${rel} must no longer declare the body`);
    const spec = importSpecFor(rel);
    assert.ok(
      new RegExp(`import\\s*\\{[^}]*\\basStringArray\\b[^}]*\\}\\s*from\\s*["']` + escapeRe(spec) + `["']`).test(text),
      `${rel} must import asStringArray from ${spec}`,
    );
  }
});

test("② each consumer still CALLS the helper (deleting the capability must not pass either)", () => {
  for (const rel of FORMER_DECLARATIONS) {
    const calls = (readRel(rel).match(/\basStringArray\s*\(/g) ?? []).length;
    assert.ok(calls >= 1, `${rel} must still call asStringArray (found ${calls} call sites)`);
  }
});

// ── ③ BEHAVIOUR (enumerated) ───────────────────────────────────────────────────────────────

test("③ a string array passes through in order, unchanged", () => {
  assert.deepEqual(asStringArray(["b", "a", "b"]), ["b", "a", "b"]);
});

test("③ an EMPTY array is a legal reading ([]), never the refusal (null)", () => {
  const empty = asStringArray([]);
  assert.notEqual(empty, null, "an empty array is readable — conflating it with the refusal is 硬规则 3b");
  assert.deepEqual(empty, []);
});

test("③ every unreadable value yields null, enumerated", () => {
  const refusals = [
    ["not an array at all", "a"],
    ["null", null],
    ["undefined", undefined],
    ["an object that merely looks array-like", { 0: "a", length: 1 }],
    ["an array of mixed types (NOT 'mostly strings')", ["a", 1]],
    ["an array containing null", [null]],
    ["an array of objects", [{ a: 1 }]],
    ["a sparse array (holes are undefined, not strings)", new Array(2)],
    ["an array of numbers", [1, 2]],
  ];
  for (const [label, value] of refusals) {
    assert.equal(asStringArray(value), null, `${label} must be refused as null`);
  }
});

test("③ a mixed array is refused WHOLESALE — no partial prefix is returned", () => {
  assert.equal(asStringArray(["a", "b", 3]), null);
});

// ── ⑤ LEAF BOUNDARY ────────────────────────────────────────────────────────────────────────

test("⑤ the leaf imports nothing (no cycle, no edge between its consumers)", () => {
  const text = readRel(LEAF);
  const imports = text.match(/^\s*(?:import|export)\s[^\n]*from\s*["']/gm) ?? [];
  assert.deepEqual(imports, [], `the leaf must be import-free, found: ${JSON.stringify(imports)}`);
});
