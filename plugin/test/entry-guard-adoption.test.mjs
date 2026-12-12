// @test-group engine
// entry-guard-adoption.test.mjs — the extraction that closes routine finding `is-direct-arrow`
// (routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1793251416079`).
//
// THE FINDING. `channel-probe-server.ts` and `peer-identity-probe.ts` each carried a BYTE-IDENTICAL
// private "am I the entry point" arrow — a `const isDirect = (() => { … })()` IIFE comparing
// `path.resolve(process.argv[1])` against `path.resolve(fileURLToPath(import.meta.url))` inside a
// try/catch. The shared replacement already existed in `gate-script-base.ts` as `isDirectEntry`
// (NAME identity, `expectedBase` REQUIRED — bundler-safe); the two carriers simply had not adopted it.
//
// SCOPE — the one-liner family this file used to declare OUT OF SCOPE is now CLOSED here too.
// `plugin/scripts` carried ~38 OTHER private entry guards in a one-liner spelling
// (`const isDirect = process.argv[1] && fileURLToPath(…) === path.resolve(process.argv[1])`). Those
// were a separate, still-open family when this file was written; on 2026-12-12
// gap-routine-semantic-dedup-scan-main-entry-guard-divergence (routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1797055050918`, finding `main-entry-guard-divergence`) converted every
// remaining carrier — MEASURED at a code position: 52 files, not the finding's estimated 33 — and
// the `URL_COMPARE_*` predicate below is the half that keeps them converted. Without a mechanical
// pin the next semantic scan re-finds the family and re-files the same task, so the fix and the
// test land together.
//
// WHAT THIS FILE STILL DOES *NOT* COVER (硬规则 3b — a green run here is not "every CLI is guarded"):
// a file that defines `main()` and carries NO guard at all is not read as an offender, by design —
// many of those are libraries whose `main` is an ordinary function. The defect class judged here is
// the URL-IDENTITY guard, whose failure mode is silent (it either never fires, or fires for every
// inlined module in a bundle).
//
// WHAT THIS FILE PINS, in BOTH directions (硬规则 2 / 3b):
//   • no file in `plugin/scripts` re-declares the URL-based `const isDirect = (() => …)()` arrow;
//   • no file in `plugin/scripts` carries a URL-compare entry guard any more (any of the spellings
//     the family used: one-liner, multi-line, realpath pair, template `file://${argv[1]}`);
//   • each carrier IMPORTS `isDirectEntry` from the base and CALLS it with its OWN basename (the
//     "extracted, not deleted" half — a file that drops its copy without wiring the shared guard
//     would leave `main()` dead and no link error would say so);
//   • the guard still takes both values at runtime: direct invocation runs `main()`, and importing
//     the carrier from a DIFFERENT entry script does not.
//
// The source predicate is exercised on FIXTURES first (a source carrying the private copy must read
// true, a source that delegates must read false) before it is run against the real files — a
// predicate that can only ever say "clean" proves nothing about them.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
// The repo's ONE 按位置不按关键词 primitive — a guard MENTIONED in a comment must not be judged.
import { buildNonCodeMask } from "../scripts/checker-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(__dirname, "..", "scripts");
const NODE_FLAGS = ["--no-warnings", "--experimental-strip-types"];

// ── The URL-compare guard family (closed 2026-12-12) ─────────────────────────────────────────────
// POSITIONAL, NOT KEYWORD (硬规则 2). The retired spelling appears VERBATIM in header comments that
// teach AGAINST it (gate-script-base.ts quotes it; dispatch-preference-check.ts forbids it in prose).
// Judged on raw text, those comments would keep this test red forever and the "count" it reported
// would be a comment census — so the source is masked with checker-lib's buildNonCodeMask first,
// the SAME masked judgment symlink-mirror-invocation.test.mjs uses to discover guarded CLIs.
//
// The two orders are separate on purpose: a guard can put either side first, and the operator must
// sit STRUCTURALLY between the two operands — only call-openings / closings / `.href` may intervene.
//
// ⛔ WHY NOT "same statement + operator nearby": that looser predicate was measured and REJECTED on
// a real file (wiring-coverage-check.ts) — `typeof process.argv[1] === "string" && … import.meta.url`
// put `===` between the two tokens while comparing something else entirely. A type-check plus a URL
// use is ordinary code; a predicate that reds on it is a broken instrument (硬规则 3b).
//
// ONE LEVEL OF VARIABLE DERIVATION IS FOLLOWED (added after measuring the pre-fix tree: a purely
// adjacent predicate missed 5 of the 52 real carriers). Five files reached the comparison through a
// local: `const argv1 = process.argv[1]; … fs.realpathSync(argv1) === self` (live-web-address.ts),
// `const entryReal = realpathSync(process.argv[1])` + `pathToFileURL(entryReal)` (wiring-coverage-
// check.ts), `_scriptPath`/`_thisFile` (workflow-baseline-metrics.ts), `__filename` (workflow-
// replay.ts), and `SELF` (cross-machine-verify.ts). `derivedVars` follows exactly one assignment
// hop; a var-of-a-var is NOT followed — that is this file's remaining honest boundary, and it is
// stated rather than implied.
//
// HONEST BOUNDARY: container-mediated compares (`[…argv[1]].includes(import.meta.url)`) and two-hop
// derivations are not matched. Measured 2026-12-12: 0 such carriers in plugin/scripts.
const CALL_PREFIX = String.raw`(?:[A-Za-z_$][\w$.]*\(|\`[^\`]*\$\{)*`;
const CALL_SUFFIX = String.raw`(?:\)|\.href|\.pathname)*`;
const CMP = String.raw`(?:===|!==|==|!=)`;

/** Identifiers assigned (once) an expression CONTAINING `needle`, on the flattened masked text — ONE
 *  hop, so a later `argvVar === urlVar` is judged the same as the adjacent form it replaces.
 *  ⛔ The RHS is cut at the next nested `const/let/var`, not only at `;`: measured on the pre-fix
 *  tree, `const _runAsCli = (() => { … const entryReal = typeof process.argv[1] === …` let a
 *  `[^;]*` RHS swallow the INNER declaration, so `entryReal` was never classified and
 *  wiring-coverage-check.ts went undetected (off by exactly that one file, 51 vs 52). */
function derivedVars(flat, needle) {
  const out = new Set();
  const decl = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g;
  let m;
  while ((m = decl.exec(flat)) !== null) {
    let rhs = flat.slice(decl.lastIndex, decl.lastIndex + 300);
    const semi = rhs.indexOf(";");
    if (semi >= 0) rhs = rhs.slice(0, semi);
    const nested = rhs.search(/\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=/);
    if (nested >= 0) rhs = rhs.slice(0, nested);
    if (rhs.includes(needle)) out.add(m[1]);
  }
  return out;
}

// The mask erases a template literal ENTIRELY, `${…}` included — so the one shape that compares
// against a template URL (`import.meta.url === `file://${process.argv[1]}``, carried by
// dual-source-check.ts and retired-clause-check.ts before the conversion) is INVISIBLE to the masked
// pass above. It is judged on RAW text instead: the literal is unmistakable, so a prose mention could
// only exist as an equally unmistakable false red — measured 2026-12-12: 0 raw occurrences anywhere
// under plugin/scripts once those two carriers were converted. (Deliberately NOT a second masked
// pass: that would re-open the comment-census hole this file's header closes.)
const URL_COMPARE_TEMPLATE =
  /import\.meta\.url\s*(?:===|!==|==|!=)\s*`file:\/\/\$\{\s*process\.argv\[1\]\s*\}/;

/** Every URL-compare entry guard in `src`, judged at CODE positions. Returns the matched spans (so
 *  a failure NAMES the shape it found instead of only counting it). */
function findUrlCompareGuards(src) {
  const mask = buildNonCodeMask(src);
  let maskedText = "";
  for (let i = 0; i < src.length; i++) maskedText += mask[i] ? " " : src[i];
  const flat = maskedText.replace(/\s+/g, " ");
  const argvVars = derivedVars(flat, "process.argv[1]");
  const urlVars = derivedVars(flat, "import.meta.url");
  const operand = (body) => `${CALL_PREFIX}(?:${body})${CALL_SUFFIX}`;
  const urls = [`import\\.meta\\.url`, ...[...urlVars].map((v) => v.replace(/[$]/g, "\\$&"))];
  const argvs = [`process\\.argv\\[1\\]`, ...[...argvVars].map((v) => v.replace(/[$]/g, "\\$&"))];
  const found = new Set();
  for (const u of urls) {
    for (const a of argvs) {
      const U = operand(u);
      const A = operand(a);
      for (const re of [new RegExp(`${U}\\s*${CMP}\\s*${A}`), new RegExp(`${A}\\s*${CMP}\\s*${U}`)]) {
        const m = flat.match(re);
        if (m) found.add(m[0].trim());
      }
    }
  }
  const out = [...found];
  const t = src.match(URL_COMPARE_TEMPLATE);
  if (t) out.push(t[0].trim());
  return out;
}


/** The shapes the family was actually spelled in — every one measured in a real plugin/scripts file
 *  before the conversion (2026-12-12). */
const FIXTURE_URL_COMPARE_SHAPES = {
  "one-liner, argv first": `const isDirect = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];`,
  "one-liner, URL first": `if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {`,
  "multi-line, URL first": `if (\n  process.argv[1] &&\n  import.meta.url === pathToFileURL(process.argv[1]).href &&\n  path.basename(process.argv[1]).replace(/\\.(?:js|ts|mjs)$/, "") === "checker-cost"\n) {`,
  "realpath pair": `const isDirect = process.argv[1] &&\n  fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));`,
  "template file URL": "if (import.meta.url === `file://${process.argv[1]}`) {",
  // The four VARIABLE-MEDIATED spellings measured in the pre-fix tree (one derivation hop).
  "via argv local (live-web-address)": `function isMain(): boolean {\n  const argv1 = process.argv[1];\n  if (!argv1) return false;\n  const self = fileURLToPath(import.meta.url);\n  try { return fs.realpathSync(argv1) === self; } catch { return path.resolve(argv1) === self; }\n}`,
  "via url local, argv raw (workflow-replay)": `const __filename = fileURLToPath(import.meta.url);\nif (process.argv[1] && __filename === process.argv[1]) { main(); }`,
  "both via locals (workflow-baseline-metrics)": `const _scriptPath = path.resolve(process.argv[1] || "");\nconst _thisFile = fileURLToPath(import.meta.url);\nif (_scriptPath === _thisFile) { main(); }`,
  "url raw, argv local (wiring-coverage-check)": `const entryReal = typeof process.argv[1] === "string" ? realpathSync(process.argv[1]) : "";\nconst ok = import.meta.url === pathToFileURL(entryReal).href;`,
};

/** The negative arm: the adopted form, the safe wrapper, a COMMENT quoting the retired shape, and
 *  two independent (non-comparison) uses of the same tokens. */
const FIXTURE_NOT_URL_COMPARE = {
  "adopted isDirectEntry": `if (isDirectEntry(import.meta, process.argv[1], "some-carrier")) main();`,
  "adopted isDirectEntrySafe": `if (isDirectEntrySafe("some-carrier")) main();`,
  "comment quoting the retired shape": `// ⛔ 不手搓 process.argv[1] === fileURLToPath(import.meta.url) —— 用 isDirectEntry\n`,
  "independent uses": `const entryPath = process.argv[1] ?? null;\nconst self = import.meta.url;`,
};

/** The duplicated arrow, recognized STRUCTURALLY: a module-level `isDirect` IIFE whose body derives
 *  identity from `import.meta.url`. Matching the shape (not the variable's spelling alone, and not
 *  the one-liner variant) is what keeps a reformatted copy of THIS arrow red without sweeping in the
 *  separate one-liner family documented in the header. */
const PRIVATE_URL_IIFE =
  /\bisDirect\s*=\s*\(\s*\(\s*\)\s*=>\s*\{[\s\S]{0,400}?fileURLToPath\(\s*import\.meta\.url\s*\)/;

/** The fixture arm of the predicate: the exact body the two carriers carried. */
const FIXTURE_PRIVATE_COPY = `
const isDirect = (() => {
  const a1 = process.argv[1];
  if (!a1) return false;
  try { return path.resolve(a1) === path.resolve(fileURLToPath(import.meta.url)); } catch { return false; }
})();

if (isDirect) main();
`;

/** The fixture arm's negative: the adopted form. */
const FIXTURE_DELEGATING = `
import { isDirectEntry } from "./gate-script-base.ts";
if (isDirectEntry(import.meta, process.argv[1], "some-carrier")) main();
`;

test("the private-copy predicate takes BOTH values on fixtures (not a green-only reading)", () => {
  assert.equal(PRIVATE_URL_IIFE.test(FIXTURE_PRIVATE_COPY), true, "the arrow the finding names must read as a private guard");
  assert.equal(PRIVATE_URL_IIFE.test(FIXTURE_DELEGATING), false, "delegation to the shared guard must not read as a private guard");
  // Negative control for the SCOPE line above: the one-liner family must NOT read as this arrow,
  // otherwise this file would silently claim to cover it.
  assert.equal(
    PRIVATE_URL_IIFE.test('const isDirect = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];'),
    false,
    "the one-liner family is out of scope and must not be counted here",
  );
});

test("no plugin/scripts file re-declares the URL-based isDirect arrow", () => {
  const offenders = fs
    .readdirSync(SCRIPTS_DIR)
    .filter((f) => /\.(?:ts|mjs|js)$/.test(f))
    .filter((f) => PRIVATE_URL_IIFE.test(fs.readFileSync(path.join(SCRIPTS_DIR, f), "utf8")));
  // Named, not merely counted — an empty count alone would not say WHICH file regressed.
  assert.deepEqual(offenders, [], `private entry-guard arrows re-declared in: ${offenders.join(", ")}`);
});

test("the URL-compare predicate takes BOTH values on fixtures (not a green-only reading)", () => {
  for (const [name, src] of Object.entries(FIXTURE_URL_COMPARE_SHAPES)) {
    assert.ok(findUrlCompareGuards(src).length > 0, `fixture "${name}" must read as a URL-compare guard`);
  }
  for (const [name, src] of Object.entries(FIXTURE_NOT_URL_COMPARE)) {
    assert.deepEqual(findUrlCompareGuards(src), [], `fixture "${name}" must NOT read as a URL-compare guard`);
  }
});

test("no plugin/scripts file carries a URL-compare entry guard", () => {
  const offenders = [];
  for (const f of fs.readdirSync(SCRIPTS_DIR).filter((n) => /\.(?:ts|mjs|js)$/.test(n))) {
    const found = findUrlCompareGuards(fs.readFileSync(path.join(SCRIPTS_DIR, f), "utf8"));
    if (found.length) offenders.push(`${f}: ${found[0]}`);
  }
  // Named, not merely counted (硬规则 3): an empty count alone would not say WHICH file regressed.
  assert.deepEqual(offenders, [], `URL-compare entry guard(s) re-introduced in:\n${offenders.join("\n")}`);
});

for (const [carrier, base] of [
  ["channel-probe-server.ts", "channel-probe-server"],
  ["peer-identity-probe.ts", "peer-identity-probe"],
]) {
  test(`${carrier} delegates its entry guard to the shared isDirectEntry`, () => {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, carrier), "utf8");
    assert.match(src, /from\s+["']\.\/gate-script-base\.ts["']/, `${carrier} must import from the base`);
    assert.match(src, /\bisDirectEntry\b/, `${carrier} must import the shared guard`);
    // The call carries its OWN basename — a copied guard with the wrong name would be dead code that
    // still compiles; this is the half that notices.
    assert.match(
      src,
      new RegExp(`isDirectEntry\\(\\s*import\\.meta\\s*,\\s*process\\.argv\\[1\\]\\s*,\\s*["']${base}["']\\s*\\)`),
      `${carrier} must call isDirectEntry(import.meta, process.argv[1], "${base}")`,
    );
  });
}

test("the guard still fires on direct invocation (channel-probe-server --help)", () => {
  const r = spawnSync(process.execPath, [...NODE_FLAGS, path.join(SCRIPTS_DIR, "channel-probe-server.ts"), "--help"], {
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /usage: channel-probe-server\.ts/);
});

test("the guard does NOT fire when the carrier is imported by another entry script", () => {
  // `peer-identity-probe`'s main() with no argv prints USAGE to stderr and exits 1 — so a guard that
  // wrongly fired here would make REACHED absent AND the status non-zero. Both arms are asserted.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "entry-guard-adoption-"));
  try {
    const fixture = path.join(dir, "importer.mjs");
    const carrierUrl = pathToFileURL(path.join(SCRIPTS_DIR, "peer-identity-probe.ts")).href;
    fs.writeFileSync(fixture, `await import(${JSON.stringify(carrierUrl)});\nconsole.log("REACHED");\n`);
    const r = spawnSync(process.execPath, [...NODE_FLAGS, fixture], { encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /REACHED/);
    assert.doesNotMatch(r.stderr, /usage:/, "importing the carrier must not run its CLI");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
