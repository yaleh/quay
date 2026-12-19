// @test-group product
// task gap-routine-semantic-dedup-scan-cli-handler-scaffold-copied — POSITIONAL regression for the
// ONE run-result epilogue in `packages/quay/src/cli/shared.ts`.
//
// The routine `semantic-dedup-scan` (runId `semantic-dedup-scan-1797678836105`, finding
// `cli-handler-scaffold-copied`, kind `byte-identical-body`, verdict `real-duplication`) reported
// `handleLanes` / `handleLiveState` as byte-identical bodies — the three lines that print a
// `run*(flags, resolveRoot(flags.root))` result's stdout, print its message to stderr and set
// `process.exitCode` — and named the same block at cli/driver.ts and cli/report.ts. It now exists
// ONCE (`emitRunResult`). This file is what keeps it there.
//
// WHY A GUARD AND NOT JUST THE REFACTOR: this concept had already been filed twice before under
// other findingIds (`cli-emit-adapter-six` 2026-12-15, `cli-handler-print` 2026-12-17 — the second
// was rate-capped, never worked). A refactor alone leaves the next copy invisible, so the property
// is asserted against the source tree, by POSITION, not by keyword (硬规则 2).
//
// FOUR ARMS (② — ④ are why this is not a tautology):
//   ① the REAL tree has ZERO occurrences of the scaffold, over every `.ts` under
//      `packages/quay/src` — and every former carrier still calls the one emitter (so "zero" is
//      not reachable by deleting the writes);
//   ② the SAME predicate, pointed at a synthetic pre-fix body, counts it (`reason` and `error`
//      spellings) and does NOT count a two-statement fragment — the guard is takeable-false;
//   ③ the same text inside a comment or a string literal is NOT counted (position judgment);
//   ④ an unreadable scan surface is `evaluated:false` — never "0 duplicates" (硬规则 3b).
// Plus behavioral arms: the emitter really writes each channel with the exact byte shape the eight
// former copies wrote (stdout verbatim, human message + ONE newline, kernel `raw` bytes verbatim,
// declared field NAMES not a `??` fallback, `process.exitCode` last).
//
// Run (scoped): node --test packages/quay/test/cli-run-result-emitter.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildNonCodeMask } from "../../../plugin/scripts/checker-lib.ts";
import { emitRunResult } from "../src/cli/shared.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../..");
const SRC_ROOT = path.join(REPO_ROOT, "packages/quay/src");

/** The former carriers, by the routine's own `files` field. Each MUST now delegate to the one
 *  emitter — otherwise "no scaffold here" would be satisfied by a handler that prints nothing. */
const FORMER_CARRIERS = [
  "cli/lanes.ts",
  "cli/live-state.ts",
  "cli/suite.ts",
  "cli/driver.ts",
  "cli/report.ts",
];

/** Every `.ts` file under `root`, relative, sorted. `node_modules`/`dist` cannot exist under a src
 *  tree but are skipped defensively so a fixture cannot smuggle in a counted copy. */
function listTsFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const nextRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === "dist") continue;
        walk(path.join(dir, e.name), nextRel);
      } else if (e.isFile() && e.name.endsWith(".ts")) {
        out.push(nextRel);
      }
    }
  };
  walk(root, "");
  return out.sort();
}

/** Blank every comment/string/template position to a space, length-preserving, so a mention inside
 *  a comment or a literal can neither satisfy nor violate a count (硬规则 2). */
function blankNonCode(src) {
  const mask = buildNonCodeMask(src);
  let out = "";
  for (let i = 0; i < src.length; i++) out += mask[i] === 1 ? (src[i] === "\n" ? "\n" : " ") : src[i];
  return out;
}

/**
 * Line numbers of the three-line scaffold: an `if (<v>.stdout) process.stdout.write(<v>.stdout);`
 * immediately followed by the same variable's message on stderr (either the `process.stderr.write(
 * <v>.<field> + "\n")` or the `console.error(<v>.reason)` spelling) and then
 * `process.exitCode = <v>.exitCode;`. A BACKREFERENCE on the variable name (`\1`) is what makes
 * this "one result object wrote itself" rather than any three unrelated writes.
 */
function scaffoldLines(codeSrc) {
  const lines = codeSrc.split("\n");
  const hits = [];
  const FIRST = /^\s*if \((\w+)\.stdout\) process\.stdout\.write\(\1\.stdout\);\s*$/;
  for (let i = 0; i + 2 < lines.length; i++) {
    const m = FIRST.exec(lines[i]);
    if (!m) continue;
    const v = m[1];
    const second = new RegExp(
      `^\\s*if \\(${v}\\.(?:reason|error|stderr)\\) (?:process\\.stderr\\.write\\(${v}\\.(?:reason|error|stderr) \\+ "\\\\n"\\)|console\\.error\\(${v}\\.reason\\));\\s*$`,
    );
    const third = new RegExp(`^\\s*process\\.exitCode = ${v}\\.exitCode;\\s*$`);
    if (second.test(lines[i + 1]) && third.test(lines[i + 2])) hits.push(i + 1);
  }
  return hits;
}

/**
 * Scan `root` for the scaffold. `evaluated:false` means the surface could not be READ (missing
 * root / no `.ts` files) — a distinct outcome from `evaluated:true` with zero hits (硬规则 3b).
 */
function scanScaffold(root) {
  const out = { evaluated: false, reason: null, scannedFiles: 0, files: [], hits: [] };
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    out.reason = `scan root missing or not a directory: ${root}`;
    return out;
  }
  const files = listTsFiles(root);
  if (files.length === 0) {
    out.reason = "scan surface has no .ts files — nothing was read, so nothing was verified";
    return out;
  }
  out.scannedFiles = files.length;
  out.files = files;
  for (const rel of files) {
    const code = blankNonCode(fs.readFileSync(path.join(root, rel), "utf8"));
    for (const line of scaffoldLines(code)) out.hits.push({ file: rel, line });
  }
  out.evaluated = true;
  return out;
}

// ① the REAL tree — the scaffold exists zero times, and the carriers still emit through the leaf.
test("real tree: zero run-result scaffolds under packages/quay/src", () => {
  const scan = scanScaffold(SRC_ROOT);
  assert.equal(scan.evaluated, true, `scan surface unreadable: ${scan.reason}`);
  // Coverage is asserted BY NAME, not by a file count (⛔ no invented threshold): every former carrier
  // was actually read, so "zero hits" is a statement about the files that used to carry the scaffold.
  for (const rel of FORMER_CARRIERS) {
    assert.ok(scan.files.includes(rel), `${rel} was not in the scanned surface (${scan.scannedFiles} files)`);
  }
  assert.deepEqual(
    scan.hits.map((h) => `${h.file}:${h.line}`),
    [],
    `the run-result epilogue was re-copied; it must stay ONE function (emitRunResult in cli/shared.ts)`,
  );
  // The scaffold is not "gone" by deletion: every former carrier still delegates.
  for (const rel of FORMER_CARRIERS) {
    const src = fs.readFileSync(path.join(SRC_ROOT, rel), "utf8");
    assert.match(src, /emitRunResult\(/, `${rel} must emit its run result through the shared helper`);
  }
});

// ② takeable-false — the predicate fires on the pre-fix bodies (both error spellings) …
test("control: the predicate counts the pre-fix body, in either spelling", () => {
  const reasonBody = [
    "export async function handleX({ flags }) {",
    "  const r = runX(flags, resolveRoot(flags.root));",
    "  if (r.stdout) process.stdout.write(r.stdout);",
    '  if (r.reason) process.stderr.write(r.reason + "\\n");',
    "  process.exitCode = r.exitCode;",
    "}",
  ].join("\n");
  const errorBody = [
    "export async function handleY({ flags }) {",
    "  const outcome = await runY(flags);",
    "  if (outcome.stdout) process.stdout.write(outcome.stdout);",
    '  if (outcome.error) process.stderr.write(outcome.error + "\\n");',
    "  process.exitCode = outcome.exitCode;",
    "}",
  ].join("\n");
  const kernelBody = [
    "  const r = runDriver(sub, kind, rest, flags.root);",
    "  if (r.stdout) process.stdout.write(r.stdout);",
    "  if (r.reason) console.error(r.reason);",
    "  process.exitCode = r.exitCode;",
  ].join("\n");
  assert.equal(scaffoldLines(reasonBody).length, 1);
  assert.equal(scaffoldLines(errorBody).length, 1);
  assert.equal(scaffoldLines(kernelBody).length, 1);
  // … and does NOT fire on a fragment that is not the epilogue (a stdout write alone, a mismatched
  // variable, or the same lines reordered).
  const fragment = [
    "  if (r.stdout) process.stdout.write(r.stdout);",
    '  if (r.reason) process.stderr.write(r.reason + "\\n");',
    "  return r.exitCode;",
  ].join("\n");
  const mismatched = [
    "  if (r.stdout) process.stdout.write(r.stdout);",
    '  if (other.reason) process.stderr.write(other.reason + "\\n");',
    "  process.exitCode = r.exitCode;",
  ].join("\n");
  assert.equal(scaffoldLines(fragment).length, 0);
  assert.equal(scaffoldLines(mismatched).length, 0);
});

// ③ position — a comment or a string quoting the block is not a copy of it.
test("control: the same text in a comment or a string is not counted", () => {
  const quoted = [
    "// Keep the epilogue in one place:",
    "//   if (r.stdout) process.stdout.write(r.stdout);",
    '//   if (r.reason) process.stderr.write(r.reason + "\\n");',
    "//   process.exitCode = r.exitCode;",
    "const note = `if (r.stdout) process.stdout.write(r.stdout);`;",
    "const other = 'if (r.stdout) process.stdout.write(r.stdout);';",
  ].join("\n");
  assert.equal(scaffoldLines(blankNonCode(quoted)).length, 0);
});

// ④ an unreadable surface is NOT "clean" — it is not evaluated.
test("unreadable scan surface reports evaluated:false, never zero hits", () => {
  const missing = scanScaffold(path.join(SRC_ROOT, "no-such-dir-for-this-test"));
  assert.equal(missing.evaluated, false);
  assert.match(missing.reason, /missing or not a directory/);
});

// ── behavioral arms: the ONE emitter writes the same bytes the former copies wrote ──────────────

/** Capture the three channels the emitter touches, restoring them (and `process.exitCode`) no
 *  matter how `fn` exits, so a failing assertion cannot leak a patched stdout into the reporter. */
function captureChannels(fn) {
  const out = [];
  const err = [];
  const prevOut = process.stdout.write;
  const prevErr = process.stderr.write;
  const prevCode = process.exitCode;
  let exitCode;
  process.stdout.write = (c) => (out.push(String(c)), true);
  process.stderr.write = (c) => (err.push(String(c)), true);
  try {
    fn();
    exitCode = process.exitCode;
  } finally {
    process.stdout.write = prevOut;
    process.stderr.write = prevErr;
    process.exitCode = prevCode;
  }
  return { stdout: out.join(""), stderr: err.join(""), exitCode };
}

test("emitter: stdout verbatim, human message + ONE newline, exitCode set last", () => {
  const r = captureChannels(() => emitRunResult({ stdout: "BODY\n", reason: "boom", exitCode: 3 }));
  assert.equal(r.stdout, "BODY\n");
  assert.equal(r.stderr, "boom\n");
  assert.equal(r.exitCode, 3);
});

test("emitter: the error field NAME is declared per call site, never guessed", () => {
  // report's run/preview carry `error`, not `reason`.
  const asError = captureChannels(() => emitRunResult({ stdout: "", error: "bad", exitCode: 1 }, { errors: ["error"] }));
  assert.equal(asError.stderr, "bad\n");
  assert.equal(asError.exitCode, 1);
  // Declaring `error` on a result that only carries `reason` prints NOTHING — "the producer stopped
  // carrying the declared field" must not be laundered into "an error was printed".
  const wrongField = captureChannels(() => emitRunResult({ reason: "only-reason", exitCode: 1 }, { errors: ["error"] }));
  assert.equal(wrongField.stderr, "");
});

test("emitter: kernel `raw` bytes are written VERBATIM (no newline invented)", () => {
  const r = captureChannels(() => emitRunResult({ stderr: "KERNEL", reason: "ours", exitCode: 2 }, { raw: ["stderr"], errors: ["reason"] }));
  assert.equal(r.stderr, "KERNELours\n");
  assert.equal(r.exitCode, 2);
});

test("emitter: opts.stdout overrides the result's stdout (driver's decorated arm)", () => {
  // The override is what the CLI writes; the raw result stdout is NOT emitted a second time.
  const r = captureChannels(() => emitRunResult({ stdout: "RAW", exitCode: 0 }, { stdout: "DECORATED" }));
  assert.equal(r.stdout, "DECORATED");
});
