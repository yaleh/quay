// @test-group engine
// gap-routine-semantic-dedup-scan-nonempty-string-or-null.test.mjs — semantic-dedup-scan finding
// `nonempty-string-or-null` (routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1797437202012`,
// dupKind `byte-identical-body`, verdict `real-duplication`) named THREE identical bodies:
//
//   plugin/scripts/duration-report.ts          function str            (v) { return typeof v === "string" && v.trim() !== "" ? v : null; }
//   plugin/scripts/relaxed-dispatch-ledger.ts  function asNonEmptyString(v) { return ... }
//   packages/quay/src/serve/view/serve-binding.ts function asNonEmptyString(v) { return ... }
//
// The disposition is the PINNED-MIRROR one, not a cross-layer import:
//   · plugin/scripts is kernel code run standalone (it never imports the `packages/quay` graph), so
//     the plugin pair collapses to ONE home: `duration-report.ts::asNonEmptyString`, imported by
//     `relaxed-dispatch-ledger.ts` (its private copy is gone).
//   · `serve-binding.ts` declares LEAF DISCIPLINE (imports nothing), so it cannot import the plugin
//     home and keeps its own copy. The two homes are DECLARED MIRRORS with reciprocal ⛔ MIRROR notes.
//
// WHAT THIS PINS:
//   ① AGREEMENT — the two homes answer identically on one fixture set (non-empty string ⇒ the
//      ORIGINAL string, blank/non-string ⇒ null), exercised through each module's real surface:
//      `duration-report.ts::asNonEmptyString` directly and `resolveServeBinding` for serve-binding.
//   ② POSITION — exactly those TWO files carry the body on the probe's two surfaces
//      (`plugin/scripts/` + every `packages/*/src/`); the retired counts are enumerated, not boolean.
//      A third private copy anywhere (including re-inlining into relaxed-dispatch-ledger.ts) is red.
//   ③ NEGATIVE CONTROL — the shape predicate can take a false value: the verbatim retired bodies
//      (renamed parameter / spacing variants) match, while lookalikes (no trim, `length`, trimmed
//      return) and a comment mention do NOT.
//
// Run: node --test plugin/test/gap-routine-semantic-dedup-scan-nonempty-string-or-null.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { asNonEmptyString } from "../scripts/duration-report.ts";
import { resolveServeBinding } from "../../packages/quay/src/serve/view/serve-binding.ts";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

/** The two permitted homes — one per shipping surface. */
const CANONICAL = ["packages/quay/src/serve/view/serve-binding.ts", "plugin/scripts/duration-report.ts"];
/** The plugin home (the module relaxed-dispatch-ledger.ts must reach). */
const PLUGIN_HOME = "plugin/scripts/duration-report.ts";
/** Former carriers that must NOT declare the body any more. */
const RETIRED_CARRIERS = ["plugin/scripts/relaxed-dispatch-ledger.ts"];

/** The exact predicate body (the probe's `byte-identical-body` unit: the WHOLE function body is
 *  that one expression), whitespace-insensitive, with a backreference on the binding name so a copy
 *  that renames the parameter still matches. Two spellings: a block body `{ return …; }` and an
 *  expression-bodied arrow `=> …`. Position-based (硬规则 2): callers pass comment-masked source, so
 *  a doc-comment mention is not a declaration. Inline occurrences inside larger bodies (e.g.
 *  `config.ts`'s `parseReleaseConfig` twin or `throughput-ab.ts`'s `readGoalAcCriterion`) are NOT
 *  this concept's byte-identical body and are deliberately outside the pin. */
const BLOCK_BODY_RE =
  /\{\s*return\s+typeof\s+([A-Za-z_$][\w$]*)\s*===\s*["']string["']\s*&&\s*\1\.trim\(\)\s*!==\s*["']{2}\s*\?\s*\1\s*:\s*null\s*;?\s*\}/;
const ARROW_BODY_RE =
  /=>\s*typeof\s+([A-Za-z_$][\w$]*)\s*===\s*["']string["']\s*&&\s*\1\.trim\(\)\s*!==\s*["']{2}\s*\?\s*\1\s*:\s*null\s*;/;
function carriesCopy(code) {
  return BLOCK_BODY_RE.test(code) || ARROW_BODY_RE.test(code);
}

/** The probe's own two surfaces: `plugin/scripts/` and every `packages/*\/src/`. */
function scanSurfaces() {
  const files = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "test" || e.name === "node_modules" || e.name === ".git" || e.name === "dist") continue;
        walk(abs);
      } else if (/\.(ts|mjs|js)$/.test(e.name)) {
        files.push(path.relative(REPO_ROOT, abs).split(path.sep).join("/"));
      }
    }
  };
  walk(path.join(REPO_ROOT, "plugin", "scripts"));
  const packagesDir = path.join(REPO_ROOT, "packages");
  for (const pkg of fs.readdirSync(packagesDir, { withFileTypes: true })) {
    if (!pkg.isDirectory()) continue;
    walk(path.join(packagesDir, pkg.name, "src"));
  }
  return files.sort();
}

function codeOf(rel) {
  return codeOnlyText(fs.readFileSync(path.join(REPO_ROOT, rel), "utf8"));
}

// ── ① agreement across the two homes ─────────────────────────────────────────────────────────────────

const FIXTURES = [
  "", " ", "   ", "\t", "\n", " \t\n ",
  "x", " x ", "x\n", "0", "false", "null",
  0, 1, -1, NaN, Infinity, true, false, [], ["x"], {}, { trim: () => "" }, { trim: () => "x" },
];

test("① agreement — the two mirror homes answer identically on one fixture set", () => {
  for (const fx of FIXTURES) {
    const plugin = asNonEmptyString(fx);
    // The spec itself: a non-blank string comes back UNCHANGED (not trimmed); anything else is null.
    if (typeof fx === "string" && fx.trim() !== "") {
      assert.equal(plugin, fx, `plugin home returns the original string for ${JSON.stringify(fx)}`);
    } else {
      assert.equal(plugin, null, `plugin home returns null for ${JSON.stringify(fx)}`);
    }

    // serve-binding side, via its real public surface (the CLI face never treats null as absent).
    const cli = resolveServeBinding({ cliHost: fx });
    if (plugin === null) {
      assert.equal(cli.kind, "not-evaluated", `serve-binding CLI face refuses ${JSON.stringify(fx)}`);
    } else {
      assert.equal(cli.kind, "resolved", `serve-binding CLI face accepts ${JSON.stringify(fx)}`);
      assert.equal(cli.host, plugin, `serve-binding returns the same host as the plugin home for ${JSON.stringify(fx)}`);
    }

    // serve-binding config face (a null/undefined config value means "absent", so skip null).
    if (fx !== null) {
      const cfg = resolveServeBinding({ config: { serve: { host: fx } } });
      if (plugin === null) {
        assert.equal(cfg.kind, "not-evaluated", `serve-binding config face refuses ${JSON.stringify(fx)}`);
      } else {
        assert.equal(cfg.kind, "resolved", `serve-binding config face accepts ${JSON.stringify(fx)}`);
        assert.equal(cfg.host, plugin, `serve-binding config host agrees for ${JSON.stringify(fx)}`);
      }
    }
  }
});

test("① agreement — null and undefined classify as null in the plugin home", () => {
  assert.equal(asNonEmptyString(null), null);
  assert.equal(asNonEmptyString(undefined), null);
});

// ── ② position: one copy per shipping surface, no third copy ─────────────────────────────────────────

test("② position — the exact body exists only in the two declared mirror homes", () => {
  const surfaces = scanSurfaces();
  const carriers = [];
  for (const rel of surfaces) {
    if (carriesCopy(codeOf(rel))) carriers.push(rel);
  }
  assert.deepEqual(
    carriers,
    CANONICAL,
    `the non-empty-string predicate must live once per shipping surface in ${JSON.stringify(CANONICAL)}; ` +
      `carriers found: ${JSON.stringify(carriers)} — import duration-report.ts::asNonEmptyString (plugin) ` +
      `or the declared mirror (serve-binding.ts) instead of re-writing the body`,
  );
  // The scan surface must not be empty: an unreadable walk would make that assertion vacuous
  // (硬规则 3b — "could not read" must never share the output shape of "read it and it was clean").
  assert.ok(surfaces.length > 100, `scan surface too small (${surfaces.length} files) — the walk is broken`);
});

test("② position — retired carriers no longer declare it; the plugin caller reaches the one home", () => {
  for (const rel of RETIRED_CARRIERS) {
    const code = codeOf(rel);
    assert.equal(carriesCopy(code), false, `${rel} must not carry a private copy of the predicate`);
    assert.match(
      code,
      /import\s*\{[\s\S]*?\basNonEmptyString\b[\s\S]*?\}\s*from\s*["']\.\/duration-report\.ts["']/,
      `${rel} must import asNonEmptyString from ./duration-report.ts`,
    );
  }
  // Reciprocal MIRROR notes on both homes (a reader of either file is told to change both).
  // Raw source here (NOT codeOf): a MIRROR note lives in a comment and codeOnlyText masks it.
  const rawOf = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
  assert.match(rawOf("plugin/scripts/duration-report.ts"), /MIRROR[^\n]*serve-binding\.ts::asNonEmptyString/);
  assert.match(rawOf("packages/quay/src/serve/view/serve-binding.ts"), /MIRROR[^\n]*duration-report\.ts::asNonEmptyString/);
});

// ── ③ negative control: the predicate can take a false value ─────────────────────────────────────────

test("③ negative control — the retired bodies match the shape in every spelling", () => {
  const retired = [
    // duration-report.ts (the `str` copy)
    `function str(v: unknown): string | null {\n  return typeof v === "string" && v.trim() !== "" ? v : null;\n}`,
    // relaxed-dispatch-ledger.ts / serve-binding.ts (the `asNonEmptyString` copies)
    `function asNonEmptyString(v: unknown): string | null {\n  return typeof v === "string" && v.trim() !== "" ? v : null;\n}`,
    // renamed parameter + single quotes + spacing
    `const f = (raw) => typeof raw === 'string' && raw.trim() !== '' ? raw : null;`,
  ];
  for (const body of retired) {
    assert.equal(carriesCopy(body), true, `retired body must be detected: ${body}`);
  }
});

test("③ negative control — lookalikes and a comment mention do NOT match", () => {
  const lookalikes = [
    `function f(v) { return typeof v === "string" ? v : null; }`,
    `function f(v) { return typeof v === "string" && v.length > 0 ? v : null; }`,
    `function f(v) { return typeof v === "string" && v.trim() !== "" ? v.trim() : null; }`,
    `function f(v) { return typeof v === "number" && v.trim() !== "" ? v : null; }`,
    `function f(v) { return typeof v === "string" && v.trim() !== "" ? null : v; }`,
    // A larger body that merely CONTAINS the expression is not the byte-identical unit.
    `function f(r) {\n  const v = r[k];\n  return typeof v === "string" && v.trim() !== "" ? v : null;\n}`,
  ];
  for (const body of lookalikes) {
    assert.equal(carriesCopy(body), false, `lookalike must NOT be detected: ${body}`);
  }
  const commentOnly = `// function f(v) { return typeof v === "string" && v.trim() !== "" ? v : null; }\nconst x = 1;`;
  assert.equal(carriesCopy(codeOnlyText(commentOnly)), false, "a comment mention is not a declaration");
});
