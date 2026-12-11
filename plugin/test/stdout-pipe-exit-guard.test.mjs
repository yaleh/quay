// @test-group engine
// stdout-pipe-exit-guard.test.mjs — the CLASS-LEVEL guard for "JSON goes to stdout, then the process
// kills itself with `process.exit()`" (gap-ac305-sh-census-json-pipe-exit-truncation, AC5).
//
// THE DEFECT THIS COUNTS: Node writes `process.stdout` to a PIPE asynchronously, so `process.exit()`
// in the same tick terminates the process before libuv flushes. A consumer on the far side of a shell
// pipe then receives only the first completed write chunk (measured: 86,187 B → 8,192/16,384 B). The
// SAME script is fine when redirected to a FILE (synchronous writes) — which is why both instances
// looked healthy and neither had a test on the carrier it was actually consumed through.
//
// WHY A COUNT AND NOT A FIX-EVERYTHING SWEEP: this mechanism has now been found FOUR times
// (`fast-mode-telemetry.ts`, the discovery acceptance report, `sh-census-check.ts`,
// `arch-coverage-report.ts` — 硬规则 5b), and each earlier round fixed only the instance it was told
// about. A ratchet converts "the next one" from a future incident into a red test at the moment it
// lands: the count may fall, never rise.
//
// MEASURED (2026-12-11, this checkout, `plugin/scripts/*.ts`, N=349 files) — both axes are counted on
// NON-CODE-MASKED source (`checker-lib.ts` `buildNonCodeMask`: comments + strings + regex blanked,
// 硬规则 2 — this task's own fix comments quote `process.exit(main(...))` and MUST NOT count; the
// "comment/string mention" arm pins exactly that). Values are `git show HEAD:<file>` (before this
// task) vs the working tree (after):
//   axis A — `console.log(` + `JSON.stringify(` + `process.exit(`:   67 → 66  (sh-census-check.ts leaves)
//   axis B — the same class with the JSON also allowed out through
//            `process.stdout.write(`:                                110 → 108 (BOTH instances leave)
// ⛔ The two axes are not redundancy: axis A alone would have missed half this task's own scope —
// arch-coverage-report.ts writes its JSON through `process.stdout.write(json ? JSON.stringify(…))`,
// which is neither `console.log` nor an adjacent `write(JSON.stringify`.
// ⛔ THE PREDICATE IS PRESENCE-BASED, NOT AN ADJACENCY REGEX, and the two numbers a reader is likely
// to compare are therefore NOT comparable: the filing-time "52" was taken with a shell
// `grep -l 'process.exit(' | xargs grep -l 'console.log(JSON.stringify'` pipeline — byte-literal
// (misses the multi-line `console.log(` + `JSON.stringify(` form, i.e. it could not see
// sh-census-check.ts at all) AND position-blind (it counted this task's own explanatory comments, so
// it stayed at 52 even AFTER the fix). Both variants are recorded here rather than reconciled,
// because each was measured on its own predicate; the ratchet's landing-time readings are 66 / 108.
//
// EXCLUSIONS: none, deliberately. The guard's own file is a `.mjs` under `plugin/test/`, which this
// scan (`plugin/scripts/*.ts`) cannot reach, so it needs no entry. A file added to the count may not
// be exempted to make the ratchet green — the safe forms are `process.exitCode = …` (preferred) or
// writing the payload with `fs.writeSync(1, …)`; both make the predicate no longer match.
//
// A "cannot judge" state is NOT the pass state (硬规则 3b): a missing/unreadable directory, or one
// with zero `.ts` files, THROWS `NOT-EVALUATED` instead of returning an empty (green-shaped) list.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildNonCodeMask } from "../scripts/checker-lib.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPT_DIR = path.join(REPO_ROOT, "plugin", "scripts");

/** Only-decrease baselines — the landing-time readings of THIS file's predicates (2026-12-11).
 *  ⛔ LOWER them when a file stops matching; never raise them. */
export const BASELINE_A = 66;
export const BASELINE_B = 108;

/** `source` with COMMENTS, STRINGS and REGEX literals blanked to spaces (length-preserving, so a
 *  `RegExp.test` on the result is a code-position judgment — 硬规则 2). `checker-lib.ts`'s
 *  `buildNonCodeMask` is the repo's canonical mask; ⛔ `source-text-lib.ts`'s `codeOnlyText` masks
 *  COMMENTS ONLY, which is not enough here: this task's fix comments AND its own docs quote
 *  `process.exit(main(...))`, and a string may mention it too (injected arm ③ pins that). */
function codeOnly(source) {
  const mask = buildNonCodeMask(source);
  let out = "";
  for (let i = 0; i < source.length; i++) out += mask[i] === 1 ? " " : source[i];
  return out;
}

/** Axis A — AC5's predicate: the file logs a JSON payload (`console.log` + `JSON.stringify`) and
 *  then calls `process.exit(`. Presence of ALL THREE constructs in code position, deliberately NOT a
 *  single adjacency regex: adjacency spellings vary (`console.log(\n  JSON.stringify(…`,
 *  `process.stdout.write(json ? JSON.stringify(…) : …`) and each variant of the regex silently drops
 *  instances — the byte-literal form reads 51 both before and after this task's fix, i.e. it cannot
 *  see the very file this task fixed (see the header's 51-vs-55). */
export function matchesAxisA(source) {
  const code = codeOnly(source);
  return /process\.exit\s*\(/.test(code) && /console\.log\s*\(/.test(code) && /JSON\.stringify\s*\(/.test(code);
}

/** Axis B — the whole class: the same, with the JSON leaving through `console.log` OR
 *  `process.stdout.write` (arch-coverage-report.ts is the latter — it was invisible to axis A). */
export function matchesAxisB(source) {
  const code = codeOnly(source);
  return (
    /process\.exit\s*\(/.test(code) &&
    /(?:console\.log|process\.stdout\.write)\s*\(/.test(code) &&
    /JSON\.stringify\s*\(/.test(code)
  );
}

/**
 * Scan a directory of `.ts` sources. Returns the sorted list of matching FILE NAMES (枚举, not a
 * boolean — a count that hides which files it counted cannot be audited, 硬规则 2/3).
 * Throws `NOT-EVALUATED …` when the input cannot be judged, so "no such directory" can never be
 * spelled as the same empty list a clean tree produces (硬规则 3b).
 */
export function scanSites(dir, predicate) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`NOT-EVALUATED: no such directory ${dir}`);
  }
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".ts")).sort();
  if (files.length === 0) throw new Error(`NOT-EVALUATED: no .ts sources under ${dir}`);
  return files.filter((f) => predicate(fs.readFileSync(path.join(dir, f), "utf8")));
}

// ── the real tree ───────────────────────────────────────────────────────────────────────────────────

test("axis A: `console.log(JSON.stringify)` + `process.exit(` sites never exceed the baseline", () => {
  const sites = scanSites(SCRIPT_DIR, matchesAxisA);
  assert.ok(
    sites.length <= BASELINE_A,
    `${sites.length} sites > baseline ${BASELINE_A} — fix the new one (process.exitCode), do NOT raise the baseline:\n${sites.join("\n")}`,
  );
  // The two instances this task fixed must be ABSENT — the ratchet must have actually registered the
  // fix, not merely tolerated it (a baseline met by a count that never moved would be luck).
  assert.ok(!sites.includes("sh-census-check.ts"), "sh-census-check.ts was fixed by this task and must no longer be a site");
});

test("axis B: the same class via `process.stdout.write(JSON.stringify)` never exceeds the baseline", () => {
  const sites = scanSites(SCRIPT_DIR, matchesAxisB);
  assert.ok(
    sites.length <= BASELINE_B,
    `${sites.length} sites > baseline ${BASELINE_B} — fix the new one (process.exitCode), do NOT raise the baseline:\n${sites.join("\n")}`,
  );
  // arch-coverage-report.ts is the instance axis A could not see; it must be gone from axis B too.
  assert.ok(!sites.includes("arch-coverage-report.ts"), "arch-coverage-report.ts was fixed by this task and must no longer be a site");
  // …and the wide axis must be a SUPERSET of the narrow one, by construction (if this ever fails the
  // two predicates have drifted apart and one of them is measuring something else).
  const narrow = new Set(scanSites(SCRIPT_DIR, matchesAxisA));
  for (const f of narrow) assert.ok(sites.includes(f), `axis A counts ${f} but axis B does not — the predicates diverged`);
});

// ── the guard must be able to go RED (硬规则 3b / 4 推论三) ──────────────────────────────────────────

/** Write `files` into a fresh dir and return it (caller removes it). */
function fixtureDir(t, files) {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "stdout-pipe-guard-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}

const CLEAN = "export const main = () => 0;\nprocess.exitCode = main();\nconsole.log(JSON.stringify({ ok: true }));\n";
const OFFENDING_A = "const r = { ok: true };\nconsole.log(JSON.stringify(r));\nprocess.exit(0);\n";
const OFFENDING_B = "const r = { ok: true };\nprocess.stdout.write(JSON.stringify(r));\nprocess.exit(0);\n";

test("injected arm ①: a clean fixture reads ZERO on both axes (the predicate is not always-on)", (t) => {
  const dir = fixtureDir(t, { "clean.ts": CLEAN });
  assert.deepEqual(scanSites(dir, matchesAxisA), []);
  assert.deepEqual(scanSites(dir, matchesAxisB), []);
});

test("injected arm ②: adding ONE site turns each axis red, and NAMES the file", (t) => {
  // Axis A's own predicate, on a fixture that differs from arm ① by exactly one file.
  const dirA = fixtureDir(t, { "clean.ts": CLEAN, "new-site.ts": OFFENDING_A });
  assert.deepEqual(scanSites(dirA, matchesAxisA), ["new-site.ts"], "the added `console.log` site must be caught BY NAME");
  assert.ok(scanSites(dirA, matchesAxisA).length > 0, "…and the count must exceed 0, which is what the baseline assertion reads");
  // Axis B's extra spelling: `process.stdout.write` is invisible to axis A and must still be caught here.
  const dirB = fixtureDir(t, { "clean.ts": CLEAN, "new-write-site.ts": OFFENDING_B });
  assert.deepEqual(scanSites(dirB, matchesAxisA), [], "axis A cannot see the stdout.write spelling — that is why axis B exists");
  assert.deepEqual(scanSites(dirB, matchesAxisB), ["new-write-site.ts"], "axis B must catch the stdout.write spelling BY NAME");
});

test("injected arm ③: a MENTION in a comment or a string is not a site (硬规则 2)", (t) => {
  // This is the arm that keeps the ratchet honest in the other direction: this task's own fix
  // comments quote `process.exit(main(...))`, and comments/strings must not satisfy a code-position
  // predicate — otherwise fixing a file would leave it counted and the ratchet could never fall.
  const dir = fixtureDir(t, {
    "fixed-with-story.ts": [
      "// this used to be `process.exit(main())` — see gap-ac305 (it truncated a piped stdout)",
      'const note = "process.exit(main()) is the old form";',
      "const r = { ok: true };",
      "console.log(JSON.stringify(r));",
      "process.exitCode = 0;",
      "",
    ].join("\n"),
  });
  assert.deepEqual(scanSites(dir, matchesAxisA), [], "a comment/string mention must NOT count as a site");
  assert.deepEqual(scanSites(dir, matchesAxisB), []);
});

test("NOT-EVALUATED is its own state, never an empty (green-shaped) list (硬规则 3b)", (t) => {
  assert.throws(() => scanSites(path.join(REPO_ROOT, "plugin", "no-such-dir"), matchesAxisA), /NOT-EVALUATED/);
  const empty = fixtureDir(t, { "readme.txt": "no sources here\n" });
  assert.throws(() => scanSites(empty, matchesAxisA), /NOT-EVALUATED/, "a directory with zero .ts sources must not read as 0 sites");
});
