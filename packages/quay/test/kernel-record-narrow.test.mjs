// @test-group product
// kernel-record-narrow.test.mjs — the kernel leaf `packages/quay/src/kernel/plain-record.ts`.
//
// Task: gap-routine-semantic-dedup-scan-asrecord-pair. Routine `semantic-dedup-scan` finding
// `asrecord-pair`, runId `semantic-dedup-scan-1798371646316`, ts 2026-12-27T11:40:46.316Z, kind
// `byte-identical-body`, verdict `real-duplication`: the SAME body —
//     v !== null && typeof v === "object" && !Array.isArray(v)
// — was declared as a module-level helper in two sibling files of the same directory
// (`plugin/scripts/ci-red-attribute.ts:197`, `plugin/scripts/suite-evidence-report.ts:296`), each
// inside an identical copy-pasted `asArray`/`asNum`/`asStr` coercer block. The finding's own diagnosis
// is the one this file is written against: 「no asRecord exists in any shared home」.
//
// WHAT THIS FILE IS FOR — and why the obvious test would have been the wrong one.
//
// The tempting test is "the narrower returns null for an array and passes an object through". That
// test PASSED before the fix too — twice over, in two private helpers — and it says nothing about the
// duplication. It is the 硬规则 4 推论三 shape: a criterion the OLD arrangement already satisfied
// measures nothing about the change. A test of the FIX must fail if the duplication returns. So the
// assertions here are structural first, behavioral second:
//
//   ① SINGLE SOURCE, at the granularity the finding measured it. Two halves, because either alone is
//      blind in a direction the finding actually varied:
//      ①a the exact BODY TEXT lives in exactly one production file — the leaf (the finding's own
//          `byte-identical-body` predicate);
//      ①b no production file DECLARES a plain-object guard predicate other than the leaf, in EITHER
//          spelling (`v !== null && …` or the truthiness form `v && typeof v === "object" && …`, which
//          is the same question written differently and is how a copy would most plausibly come back).
//          Without ①b, ①a is satisfied by renaming the body's first conjunct.
//   ② NO PRIVATE COPIES / REAL IMPORTS — every former declaration must reach the leaf by a resolvable
//      import specifier and must not carry the body. ① alone would also pass if the call sites were
//      deleted outright; ② pins that they still REACH the one implementation rather than losing the
//      capability.
//   ③ BEHAVIOR — enumerated, not sampled: `null` is not a record, an ARRAY is not a record, a measured
//      `{}` is a record and is NOT confused with the `{}` FALLBACK a coercion would invent, and the
//      narrowing is usable as a `filter` predicate (that is what a type guard is for).
//   ④ NEGATIVE CONTROLS — (a) the needle really exists in the leaf, so ①a cannot pass by searching for
//      a phantom; (b) the declaration detector must catch a RENAMED-parameter copy in both spellings
//      and both syntactic forms (else ①b is blind to the exact escape route it exists to catch) and
//      must NOT match the near-misses left in place by design (a `{}` default contract, a compounded
//      condition, a domain predicate); (c) dropping either half of the guard really does change the
//      answer, so ③'s arms are load-bearing rather than restatements.
//   ⑤ KERNEL BOUNDARY — the home imports nothing (import-graph-check 第四规则, vacuously satisfied).
//   ⑥ THE ONE EXEMPT DECLARATION — `packages/quay/src/primitives/session-schema.mjs` keeps its private
//      `isPlainObject`, and this test PINS the mechanism that justifies the exemption: that file is
//      sha256-pinned by `plugin/scripts/primitives-drift-manifest.json` and shared with another
//      repository, so editing its bytes to import a `.ts` leaf is not available to this task. The
//      exemption is asserted, not assumed: if the pin disappears, this test fails.
//
// Run: node --no-warnings --experimental-strip-types --test packages/quay/test/kernel-record-narrow.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isPlainRecord, recordOrNull } from "../src/kernel/plain-record.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");

const KERNEL_LEAF = "packages/quay/src/kernel/plain-record.ts";

/** The exact body with a NAMED-BACKREFERENCE parameter. `!== null` must be the FIRST conjunct: that is
 *  the byte-identical text the finding measured (the reordered `typeof v === "object" && v !== null`
 *  spelling is the same predicate — ①b catches THAT one, at declaration granularity). */
const BODY_RE =
  /([A-Za-z_$][\w$]*)\s*!==\s*(?:null|undefined)\s*&&\s*typeof\s+\1\s*===\s*["']object["']\s*&&\s*!\s*Array\.isArray\(\s*\1\s*\)/g;

/** Every production file the finding named, plus the sibling declarations a 硬规则 5b sweep of the same
 *  question turned up under `plugin/scripts/` and `packages/quay/src/`. Each must now IMPORT the leaf
 *  (`importSpecFor` below derives the specifier from the file's own depth, so this list cannot go stale
 *  when a file moves between layers). */
const FORMER_DECLARATIONS = [
  // the two the finding printed (both `asRecord`, both byte-identical)
  "plugin/scripts/ci-red-attribute.ts",
  "plugin/scripts/suite-evidence-report.ts",
  // 硬规则 5b: the same narrowing under four more names, in files the probe did not print
  "plugin/scripts/routine-driver-consistency.ts", // isRecord
  "plugin/scripts/cross-project-dogfood-routine.ts", // isPlainObject
  "plugin/scripts/discovery-closed-loop-report.ts", // isObj
  "plugin/scripts/mcp-blacklist-resolve.ts", // isRecord
  "plugin/scripts/throughput-ab.ts", // objOf  (`{}` default kept, guard body removed)
  "packages/quay/src/init/profiles-carrier.ts", // isPlainMapping
];

/** The same surface the finding's probe scans (plugin + packages), with the probe's own exclusions. */
const SCAN_ROOTS = ["plugin", "packages"];
const SCAN_EXTS = new Set([".ts", ".mjs", ".js"]);
const PROBE_EXCLUDED_SEGMENTS = new Set(["node_modules", "dist", "archive", "vendor", "test", "__tests__", "fixtures"]);
/** `packages/quay/plugin/` is the GITIGNORED npm-pack STAGING MIRROR — a byte copy of `plugin/` made by
 *  delivery-standalone-smoke.sh and `rm -rf`'d right after. Counting it would count the SAME file twice,
 *  not find a second implementation, so it is skipped — and the skip is PRINTED, never silent. */
const STAGING_MIRROR_SEGMENT = "/packages/quay/plugin/";

/** The ONE declaration this task deliberately does NOT converge — and the mechanism that forces it. */
const EXEMPT_DECLARATION = "packages/quay/src/primitives/session-schema.mjs";
const EXEMPT_PIN_MANIFEST = "plugin/scripts/primitives-drift-manifest.json";
const EXEMPT_PINNED_FILE = "session-schema.mjs";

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
      if (!SCAN_EXTS.has(path.extname(entry.name))) continue;
      if (/\.(test|spec)\.[cm]?[jt]s$/.test(entry.name)) continue;
      out.push(abs);
    }
  }
  return out;
}

const relPath = (abs) => path.relative(REPO_ROOT, abs).split(path.sep).join("/");

/** Every production source as `{rel, text}`, with the staging mirror skipped and the skip announced. */
function productionSources() {
  const files = [];
  for (const root of SCAN_ROOTS) {
    for (const abs of walkProductionSources(path.join(REPO_ROOT, root))) {
      const rel = relPath(abs);
      if (rel.startsWith("packages/quay/plugin/")) {
        stagingMirrorSkips++;
        continue;
      }
      files.push({ rel, text: fs.readFileSync(abs, "utf8") });
    }
  }
  if (stagingMirrorSkips > 0) {
    console.log(
      `# skipped ${stagingMirrorSkips} staging-mirror path(s) under packages/quay/plugin/ — byte copies of plugin/, not second implementations`,
    );
  }
  return files.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** The import specifier `rel` must use to reach the leaf — derived, so a moved file cannot silently
 *  drop out of ② (a hardcoded `"../../plugin/scripts/…"`-vs-`"../"` split would). */
function importSpecFor(rel) {
  const spec = path.posix.relative(path.posix.dirname(rel), KERNEL_LEAF);
  return spec.startsWith(".") ? spec : `./${spec}`;
}

const bodiesIn = (text) => [...text.matchAll(BODY_RE)].map((m) => m[1]);

// ── ①b's detector: "a predicate DECLARED whose whole body is the plain-object guard" ─────────────
//
// Granularity is the whole point. A text-only needle cannot tell a private DECLARATION (the finding's
// unit — one more home for the question) from an inline USE (the question asked of a local value, which
// is fine and stays: `isPlainRecord` must be usable at a call site). So the detector looks for a
// function-shaped unit — `function name(param…)` or `const name = (param…) =>` — whose body BEGINS with
// the guard applied to its OWN parameter. Both spellings are recognised, and the guard must be preceded
// by nothing but whitespace/braces/`return`, so a guard appearing mid-body does not register.
const SIGNATURE_RE = new RegExp(
  [
    // `function name(param: unknown): v is X {` / `function name(param) {` — typed or plain JS. The
    // return-type annotation (a type predicate, usually) is part of the signature and must be consumed
    // here, or the body scan starts inside `: payload is Record<…> {`.
    String.raw`function\s+([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*)\s*(?::\s*[\w$.<>\[\]|\s]+)?\s*\)\s*(?::\s*[^{;]+?)?\s*\{`,
    // `const name = (param: unknown) =>` / `const name = (param) =>`
    String.raw`(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*\(\s*([A-Za-z_$][\w$]*)\s*(?::\s*[\w$.<>\[\]|\s]+)?\s*\)\s*(?::[^=\n]+)?=>`,
  ].join("|"),
  "g",
);

/** The guard applied to `p`, in EITHER spelling (`!== null`-first, `!== null`-later, or truthy).
 *  ANCHORED: the caller slices from the start of the body, so an unanchored `.test()` would fire on a
 *  guard sitting anywhere inside the next 400 chars — that is how a first draft flagged
 *  `task-schema.ts#frontmatterGoalAc`, a DOMAIN projection that merely guards before reading a field. */
function guardOn(p) {
  const neq = String.raw`${p}\s*!==\s*(?:null|undefined)`;
  const obj = String.raw`typeof\s+${p}\s*===\s*["']object["']`;
  const notArr = String.raw`!\s*Array\.isArray\(\s*${p}\s*\)`;
  return new RegExp(
    String.raw`^(?:` +
      [
        `${neq}\\s*&&\\s*${obj}\\s*&&\\s*${notArr}`, // the finding's exact spelling
        `${obj}\\s*&&\\s*${neq}\\s*&&\\s*${notArr}`, // same predicate, conjuncts reordered
        `${p}\\s*&&\\s*${obj}\\s*&&\\s*${notArr}`, // truthiness spelling
      ].join("|") +
      `)`,
  );
}

/** What a NARROWING does with the guarded value — the discrimination ①b turns on. A narrowing RETURNS
 *  the parameter (as a boolean, or as itself-or-null). A domain projection returns a FIELD of it
 *  (`? fm.goal_ac : undefined`), which is a different capability that merely guards first; and a
 *  coercion with its own default (`? v : {}`) is a different CONTRACT. Neither is a second home for
 *  this question, so neither is counted. */
function narrowsItsOwnParam(tail, p) {
  const booleanForm = /^\s*[;}]/.test(tail);
  const nullForm = new RegExp(
    String.raw`^\s*\?\s*(?:\(\s*${p}\s+as\s+[^)]*\)|${p}\s+as\s+[^:;?]+?|${p})\s*:\s*(?:null|undefined|void)\s*[;}]`,
  ).test(tail);
  return booleanForm || nullForm;
}

/** Declarations of the plain-object narrowing in `text`, as `{name, param, line}`. */
function guardDeclarations(text) {
  const found = [];
  for (const m of text.matchAll(SIGNATURE_RE)) {
    const name = m[1] ?? m[3];
    const param = m[2] ?? m[4];
    if (!name || !param) continue;
    // Whatever follows the signature must be nothing but braces/whitespace and at most one `return`
    // before the guard — i.e. the guard IS the body's first expression, not a condition inside one.
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 400);
    const lead = after.match(/^[\s{}]*(?:return\s+)?/)[0];
    const body = after.slice(lead.length);
    const guard = guardOn(param).exec(body);
    if (guard === null) continue;
    if (!narrowsItsOwnParam(body.slice(guard[0].length), param)) continue;
    found.push({ name, param, line: text.slice(0, m.index).split("\n").length });
  }
  return found;
}

test("①a the finding's exact body lives in exactly ONE production file — the kernel leaf", () => {
  const hits = productionSources()
    .filter(({ text }) => bodiesIn(text).length > 0)
    .map(({ rel }) => rel);

  // The one home. If the body is ever moved, this line says where it went.
  assert.ok(hits.includes(KERNEL_LEAF), `the kernel leaf must carry the body; found it in: ${JSON.stringify(hits)}`);

  // Re-running the finding's own predicate over the whole tree (not just the two reported files): what
  // used to be nine declarations + sixteen inline copies in eleven files is now one file.
  assert.deepEqual(
    hits,
    [KERNEL_LEAF],
    `expected the body in exactly 1 production file (${KERNEL_LEAF}), got ${hits.length}: ${JSON.stringify(hits)}`,
  );
});

test("①b no production file DECLARES a plain-object guard predicate, in either spelling, except the leaf", () => {
  const declarations = [];
  for (const { rel, text } of productionSources()) {
    for (const decl of guardDeclarations(text)) declarations.push({ rel, ...decl });
  }

  const offenders = declarations.filter((d) => d.rel !== KERNEL_LEAF && d.rel !== EXEMPT_DECLARATION);
  assert.deepEqual(
    offenders.map((d) => `${d.rel}:${d.line} ${d.name}(${d.param})`),
    [],
    "a private copy of the plain-object narrowing came back — import { isPlainRecord, recordOrNull } from the kernel leaf instead",
  );

  // The leaf is really the one being counted (①b cannot pass by finding nothing).
  const inLeaf = declarations.filter((d) => d.rel === KERNEL_LEAF);
  assert.equal(inLeaf.length, 1, `the leaf must carry exactly one guard declaration; found ${JSON.stringify(inLeaf)}`);
  assert.equal(inLeaf[0].name, "isPlainRecord");
});

test("② every former declaration imports the one leaf and carries no local body", () => {
  for (const rel of FORMER_DECLARATIONS) {
    const abs = path.join(REPO_ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} vanished while under judgment (not-evaluated, not clean)`);
    const text = fs.readFileSync(abs, "utf8");

    // No local re-declaration, under ANY parameter name or spelling (①b names it too; this one names
    // the offending file, which is the difference between "one file is dirty" and "you broke this file").
    assert.deepEqual(
      bodiesIn(text),
      [],
      `${rel} must not declare the narrowing body — it belongs to ${KERNEL_LEAF} (finding asrecord-pair)`,
    );
    assert.deepEqual(
      guardDeclarations(text).map((d) => d.name),
      [],
      `${rel} must not re-declare a guard predicate — it belongs to ${KERNEL_LEAF}`,
    );

    // …and it must still REACH the one implementation (① alone would pass if the call site were deleted
    // outright, which would lose the capability rather than converge it).
    const spec = importSpecFor(rel);
    assert.ok(
      text.includes(spec),
      `${rel} must import from '${spec}' — the kernel leaf is the only implementation of this narrowing`,
    );
  }
});

test("③ behavior: null and arrays are not records; a measured `{}` IS one and is never the fallback", () => {
  // Enumerated, not sampled — every arm is a distinct reason the guard exists.
  const measured = {};
  assert.equal(recordOrNull(measured), measured, "an empty record is a READING — it must survive as itself");
  const nested = { a: { b: 1 } };
  assert.equal(recordOrNull(nested), nested);
  assert.equal(recordOrNull({ a: 1 })?.a, 1, "the narrowed value is usable as a record after the check");

  assert.equal(recordOrNull(null), null, "`typeof null === 'object'` — without the null half, null reads as a record");
  assert.equal(recordOrNull(undefined), null);
  assert.equal(recordOrNull([]), null, "an array is typeof object too — `rec.field` on it would read undefined forever");
  assert.equal(recordOrNull([1, 2]), null);
  assert.equal(recordOrNull("{}"), null, "a JSON STRING is not a record — it must not be coerced");
  assert.equal(recordOrNull(0), null);
  assert.equal(recordOrNull(false), null);
  assert.equal(recordOrNull(5n), null);

  // …and `recordOrNull` is NOT `?? {}`: the empty fallback would fabricate a record out of an unreadable
  // carrier (the `throughput-ab.ts#objOf` contract keeps that default at ITS OWN call site, deliberately).
  assert.notDeepEqual(recordOrNull(null), {}, "null must never come back as `{}` — that fabricates a reading");

  // The predicate must agree with the narrower on every arm above (one definition, two shapes).
  const armChecks = [measured, nested, { a: 1 }, null, undefined, [], [1, 2], "{}", 0, false, 5n, new Date(0)];
  for (const v of armChecks) {
    assert.equal(
      isPlainRecord(v),
      recordOrNull(v) !== null,
      `isPlainRecord and recordOrNull must agree on ${typeof v} ${String(v)}`,
    );
  }

  // Filtering a carrier's rows with the guard keeps exactly the records — that is what a type guard is
  // for, and it is how both former copies were used.
  const rows = [{ id: 1 }, null, "x", [2], { id: 3 }];
  assert.deepEqual(
    rows.filter(isPlainRecord).map((r) => r.id),
    [1, 3],
  );
});

test("④ negative controls: the needle is real, the detector sees renamed copies, and each half is load-bearing", () => {
  const leafText = fs.readFileSync(path.join(REPO_ROOT, KERNEL_LEAF), "utf8");
  // (a) The needle is not a phantom: the leaf really carries the body, and the implementation's own
  //     parameter name is recognised by it — so ①a is not a search for a string that appears nowhere.
  assert.ok(bodiesIn(leafText).length > 0, "the BODY needle must match in the kernel leaf itself");
  assert.ok(bodiesIn(leafText).includes("v"), "the implementation's parameter name must be recognised by the needle");

  // (b) The predicate is PARAMETER-NAME-AGNOSTIC in the direction copies actually varied: a renamed
  //     copy must be caught, or ①a is blind to the very escape route it exists for.
  assert.deepEqual(bodiesIn(`return typeof value === "object" && value !== null ? null : null;`), []);
  assert.deepEqual(bodiesIn(`const r = value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;`), ["value"]);
  assert.deepEqual(bodiesIn(`const r = node !== null && typeof node === "object" && !Array.isArray(node);`), ["node"]);
  // …and it must NOT match the near-misses this task deliberately left in place (they are DIFFERENT
  // questions, not copies): the `{}`-default coercion, and a guard with an extra condition folded in.
  assert.deepEqual(bodiesIn(`return v && typeof v === "object" && !Array.isArray(v) ? v : {};`), [], "the truthiness spelling is not this body (①b catches it at declaration granularity)");

  // (b′) The DECLARATION detector catches both spellings, both syntactic forms, and any parameter name…
  const arrowExact = guardDeclarations(`const isObj = (x: unknown): x is Record<string, unknown> =>\n  x !== null && typeof x === "object" && !Array.isArray(x);\n`);
  assert.deepEqual(arrowExact.map((d) => `${d.name}(${d.param})`), ["isObj(x)"]);
  const arrowTruthy = guardDeclarations(`const isObj = (x: unknown): x is Record<string, unknown> =>\n  typeof x === "object" && x !== null && !Array.isArray(x);\n`);
  assert.deepEqual(arrowTruthy.map((d) => d.name), ["isObj"], "the reordered spelling is the same predicate");
  const fnDecl = guardDeclarations(`function isTrusted(payload: any): payload is Record<string, any> {\n  return payload && typeof payload === "object" && !Array.isArray(payload);\n}\n`);
  assert.deepEqual(fnDecl.map((d) => `${d.name}(${d.param})`), ["isTrusted(payload)"], "an untyped/`any` parameter must not escape");
  const plainJs = guardDeclarations(`function isPlainObject(value) {\n  return typeof value === "object" && value !== null && !Array.isArray(value);\n}\n`);
  assert.deepEqual(plainJs.map((d) => d.name), ["isPlainObject"], "a plain-JS declaration has no type annotation to hide behind");
  // …and it does NOT fire for the guards that legitimately stay: a coercion with its own default, a
  // compounded condition, a domain predicate, and an inline use.
  assert.deepEqual(guardDeclarations(`function objOf(v: unknown): Record<string, any> {\n  return (recordOrNull(v) ?? {}) as Record<string, any>;\n}\n`), []);
  assert.deepEqual(guardDeclarations(`function hasPrereqProvision(reading: { prereqProvision?: unknown }): boolean {\n  const p = reading.prereqProvision;\n  return isPlainRecord(p);\n}\n`), []);
  // A DOMAIN PROJECTION guards and then reads a FIELD — the shape that a first draft of this detector
  // wrongly flagged (`task-schema.ts#frontmatterGoalAc`). It is not a second home for the question.
  assert.deepEqual(guardDeclarations(`export function frontmatterGoalAc(fm: unknown): unknown {\n  const s = fm && typeof fm === "object" && !Array.isArray(fm) ? fm.goal_ac : undefined;\n  return s;\n}\n`), [], "returning a FIELD of the guarded value is a domain reader, not the narrowing");
  // A COERCION with its own `{}` default is a different contract (`throughput-ab.ts#objOf` used to be
  // this shape) — the narrowing never invents a record.
  assert.deepEqual(guardDeclarations(`function objOf(v: unknown): Record<string, any> {\n  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {};\n}\n`), [], "a `{}` default is a different contract");
  assert.deepEqual(guardDeclarations(`const fact = facts.find((f) => f !== null && typeof f === "object" && (f as Record<string, unknown>).name === "goal-next");\n`), [], "a task-local `.find` predicate with an extra condition is not a general narrowing");

  // (c) Each half of the guard really does change the answer — so ③'s arms are load-bearing rather than
  //     a restatement of the other half.
  const withoutNullHalf = (v) => typeof v === "object" && !Array.isArray(v);
  assert.equal(withoutNullHalf(null), true, "the null half is what keeps null out; without it null IS a record");
  const withoutArrayHalf = (v) => v !== null && typeof v === "object";
  assert.equal(withoutArrayHalf([1, 2]), true, "the array half is what keeps arrays out; without it an array IS a record");
  assert.equal(isPlainRecord(null), false);
  assert.equal(isPlainRecord([1, 2]), false);
});

test("⑤ the home is a kernel leaf — it imports nothing (import-graph-check 第四规则)", () => {
  const leafText = fs.readFileSync(path.join(REPO_ROOT, KERNEL_LEAF), "utf8");
  const importStatements = leafText.split("\n").filter((line) => /^\s*(import|export)\b[^;]*\bfrom\s+["']/.test(line));
  assert.deepEqual(importStatements, [], `a kernel leaf must not import anything; found: ${JSON.stringify(importStatements)}`);
  assert.ok(!/\bimport\s*\(/.test(leafText), "a kernel leaf must not use a dynamic import() either");
});

test("⑥ the one exemption is forced by a mechanism that still exists — a sha256 pin, not a preference", () => {
  const exemptAbs = path.join(REPO_ROOT, EXEMPT_DECLARATION);
  assert.ok(fs.existsSync(exemptAbs), `${EXEMPT_DECLARATION} vanished — re-measure the exemption instead of keeping it`);
  // It is a PLAIN-JS primitive (it could not import a `.ts` leaf even if the pin allowed it) …
  assert.equal(path.extname(EXEMPT_DECLARATION), ".mjs");
  // … and its bytes are pinned: the drift check compares this file against a recorded sha256, so an
  // edit here is a cross-repository decision, not a dedup sweep.
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, EXEMPT_PIN_MANIFEST), "utf8"));
  const pinned = JSON.stringify(manifest).includes(`"${EXEMPT_PINNED_FILE}"`);
  assert.ok(
    pinned,
    `${EXEMPT_PIN_MANIFEST} no longer pins ${EXEMPT_PINNED_FILE} — without the pin the exemption is a preference, so either migrate the file or name the mechanism that replaces the pin`,
  );
});
