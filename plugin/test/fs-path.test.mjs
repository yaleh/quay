// @test-group engine
// fs-path.test.mjs — controls the "realpath when it resolves, else path.resolve" predicate.
// It has one canonical implementation per independently shipped surface: the package kernel
// (`packages/quay/src/kernel/fs-path.ts`) and raw plugin scripts (`plugin/scripts/fs-path.ts`). Those
// surfaces cannot import from each other, so the test guards both permitted positions and rejects
// every additional copy. Eight prior filings of the same body make this positional guard necessary.
//
//   ① BEHAVIOR — an existing path (incl. a symlink) resolves to its realpath; a path that does not
//      exist falls back to its ABSOLUTE `path.resolve` spelling; ⛔ never throws.
//   ② POSITION — exactly one copy per shipping surface; no other file in either scan surface declares
//      the body. This keeps the two boundary implementations synchronized and prevents re-filing.
//   ③ REGULAR-FILE PIN — `isRegularFile` (the `statSync(p).isFile()` predicate) is declared only in
//      `plugin/scripts/fs-path.ts`; no scan-surface file may re-declare it under any name (the
//      `isFile` / `fileExists` pair the semantic-dedup-scan routine filed as `isfile-vs-fileexists`).
//
// The wider `realpathOrSelf` (packages/quay/src/core/fs-path.ts) remains a different predicate
// (longest-existing-ancestor walk), and is deliberately not included in the exact-body scan.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { realpathOrResolve as pluginRealpathOrResolve, isRegularFile } from "../scripts/fs-path.ts";
import { realpathOrResolve as kernelRealpathOrResolve } from "../../packages/quay/src/kernel/fs-path.ts";

const implementations = [
  ["plugin scripts", pluginRealpathOrResolve],
  ["package kernel", kernelRealpathOrResolve],
];
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const CANONICAL = ["packages/quay/src/kernel/fs-path.ts", "plugin/scripts/fs-path.ts"];

/** The REGULAR-FILE helper body, pinned at the DECLARATION level (finding `isfile-vs-fileexists`,
 *  runId semantic-dedup-scan-1797437202012): `archguard-runner.ts#isFile` and
 *  `capability-catalog.ts#fileExists` carried it byte-identically with two names, one of which
 *  (`fileExists`) named an existence test the body does not implement. It now lives once, in
 *  `plugin/scripts/fs-path.ts#isRegularFile`.
 *
 *  ⛔ Declaration-level on purpose: the same three statements legitimately appear as INLINE
 *  `filter`/arrow bodies (`suite-bucket-select.ts`, `packages/quay/src/kernel/glob-expand.ts`, …),
 *  which are call-position predicates, not a re-declaration of the helper. A body-only regex would
 *  red those files and force churn outside this finding's scope.
 *  ⛔ Backreference on the parameter name: a copy that renames `p` → `abs` still matches. */
const IS_REGULAR_FILE_DECL_RE =
  /(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*)\s*:[^)]*\)\s*(?::\s*boolean\s*)?\{\s*try\s*\{\s*return\s+fs\.statSync\(\s*\2\s*\)\.isFile\(\)\s*;\s*\}\s*catch\s*\{\s*return\s+false\s*;\s*\}\s*\}/;
const IS_REGULAR_FILE_CANONICAL = "plugin/scripts/fs-path.ts";

/** The exact body, whitespace-insensitive, with a BACKREFERENCE on the parameter name so a copy that
 *  renames the argument (`p` → `abs`) still matches. ⛔ Not a keyword match: the body positions are
 *  what is asserted (hard rule 2) — a comment mentioning the body cannot satisfy this. */
const COPY_BODY_RE =
  /try\s*\{\s*return\s+fs\.realpathSync\(\s*([A-Za-z_$][\w$]*)\s*\)\s*;\s*\}\s*catch\s*\{\s*return\s+path\.resolve\(\s*\1\s*\)\s*;\s*\}/;

/** The probe's own two surfaces: `plugin/scripts/` and every `packages/*\/src/`. */
function scanSurfaces() {
  const files = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "test" || e.name === "node_modules" || e.name === ".git") continue;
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

test("② position — the exact body exists only in the two shipping-boundary leaves", () => {
  const surfaces = scanSurfaces();
  // ENUMERATE, don't boolean (hard rule 3): "which files still carry a copy" is the actionable info.
  const carriers = [];
  for (const rel of surfaces) {
    const text = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    if (COPY_BODY_RE.test(text)) carriers.push(rel);
  }
  assert.deepEqual(
    carriers,
    CANONICAL,
    `the "realpath, else path.resolve" body must live once per shipping surface in ${JSON.stringify(CANONICAL)}; ` +
      `carriers found: ${JSON.stringify(carriers)} — call the canonical realpathOrResolve helper instead of re-writing it`,
  );
  // The scan surface must not be empty: an unreadable tree would make the assertion above vacuous
  // (硬规则 3b — "could not read" must never share the output shape of "read it and it was clean").
  assert.ok(surfaces.length > 100, `scan surface too small (${surfaces.length} files) — the walk is broken`);
});

test("① behavior — both shipping-surface helpers resolve existing symlinks", () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "fs-path-"));
  try {
    const real = path.join(root, "real");
    fs.mkdirSync(real);
    const link = path.join(root, "link");
    fs.symlinkSync(real, link);
    for (const [surface, realpathOrResolve] of implementations) {
      assert.equal(realpathOrResolve(link), fs.realpathSync(real), `${surface} helper resolves a symlink`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("① behavior — both helpers fall back to an absolute path.resolve spelling, never throwing", () => {
  const missing = path.join(os.tmpdir(), `fs-path-missing-${process.pid}`, "nope", "deeper");
  for (const [surface, realpathOrResolve] of implementations) {
    assert.equal(realpathOrResolve(missing), path.resolve(missing), `${surface} helper falls back for a missing path`);
    assert.ok(path.isAbsolute(realpathOrResolve("relative/nope/path")), `${surface} fallback is absolute`);
  }
});

test("③ position — the regular-file helper is declared ONCE, in the plugin-tree leaf", () => {
  const surfaces = scanSurfaces();
  // ENUMERATE, don't boolean (hard rule 3): name every file that still declares its own copy.
  const carriers = [];
  for (const rel of surfaces) {
    if (IS_REGULAR_FILE_DECL_RE.test(fs.readFileSync(path.join(REPO_ROOT, rel), "utf8"))) carriers.push(rel);
  }
  assert.deepEqual(
    carriers,
    [IS_REGULAR_FILE_CANONICAL],
    `the regular-file body must be declared only in ${IS_REGULAR_FILE_CANONICAL}; ` +
      `declarations found: ${JSON.stringify(carriers)} — import isRegularFile instead of re-declaring it`,
  );
  // Vacuous-scan guard, same reason as ②: an unreadable walk must not look like "no copies" (hard rule 3b).
  assert.ok(surfaces.length > 100, `scan surface too small (${surfaces.length} files) — the walk is broken`);
});

test("① behavior — isRegularFile is a REGULAR-FILE test, not an existence test", () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "fs-path-regular-"));
  try {
    const file = path.join(root, "a.txt");
    fs.writeFileSync(file, "x");
    const dir = path.join(root, "dir");
    fs.mkdirSync(dir);
    const linkToFile = path.join(root, "link-to-file");
    fs.symlinkSync(file, linkToFile);
    const dangling = path.join(root, "dangling");
    fs.symlinkSync(path.join(root, "nope"), dangling);

    assert.equal(isRegularFile(file), true, "a regular file is a regular file");
    assert.equal(isRegularFile(linkToFile), true, "a symlink resolving to a regular file is one");
    // The load-bearing half of the finding: `existsSync` would answer TRUE for both of these, so a
    // helper named `fileExists` would have been lying about what it answers.
    assert.equal(isRegularFile(dir), false, "a directory EXISTS but is not a regular file");
    assert.equal(isRegularFile(dangling), false, "a dangling symlink is not a regular file");
    assert.equal(isRegularFile(path.join(root, "absent")), false, "an absent path is not a regular file");
    assert.equal(isRegularFile(path.join(root, "absent", "deeper")), false, "a non-resolvable path never throws");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
