// @test-group engine
// gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs —
// semantic-dedup-scan finding `readtext-three-copies-of-readfileornull`
// (runId `semantic-dedup-scan-1798458080879`, kind `byte-identical-body`, verdict `real-duplication`)
// named THREE private re-declarations of gate-script-base's exported `readFileOrNull`, each in a file
// that ALREADY imported that module:
//     codebuddy-stage1-selfcheck.ts:161  readText(p)
//     host-parity-check.ts:81            readText(p)
//     host-doctor.ts:121                 readText(file)
//   → all three were the same body: try { return fs.readFileSync(p, 'utf8') } catch { return null }
//
// WHAT THIS PINS — the CLASS, not the three call sites. The reading that CLOSES the finding is:
// `plugin/scripts` carries ZERO private copies of the "read UTF-8, null on any error" body, and the
// one shared home (`gate-script-base.ts` → `readFileOrNull`) is what every former carrier now calls.
// The 硬规则⑤b sweep for the same principle found a FOURTH member the probe's three-file grouping
// missed — `shell-exec-bench.ts:343 readTextFile`, byte-identical after identifier normalization —
// and it is migrated too, so the class is closed rather than half-closed.
//
// The predicate is STRUCTURAL and NAME-AGNOSTIC: it keys on a function (declaration OR arrow const)
// of exactly ONE parameter whose whole body is `try { return fs.readFileSync(<that param>, utf8) }`
// followed by a catch that returns null. A rename (`readText` / `readTextFile` / anything else) or a
// restyle (single-quote one-liner vs semicolon multi-line) cannot hide it, and look-alikes that are
// NOT this class (an existsSync ternary, the `""`-on-error twin `readFileSafe`, a read-then-parse)
// must not be reported.
//
// ⛔ WHY THE NEGATIVE HALF MATTERS (硬规则 2 / 3b): a predicate that only ever reads "no private copy
// here" against a tree that already lacks one is an echo — it cannot take a false value, so it would
// prove nothing. Both directions are exercised on fixtures below: the VERBATIM retired bodies of all
// four carriers MUST read as private copies, and the adopted / restyled / unrelated spellings MUST NOT.
//
// Run: node --test plugin/test/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

import { readFileOrNull, readFileSafe } from "../scripts/gate-script-base.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(__dirname, "..", "scripts");

function scriptTsFiles() {
  return fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith(".ts"));
}

function sourceOf(rel) {
  return fs.readFileSync(path.join(SCRIPTS_DIR, rel), "utf8");
}

/** The single home of the shared reader — the one file allowed to DEFINE it. */
const DEF_SITE = "gate-script-base.ts";

/** The four former carriers, for failure messages only (none of them is a dead-set script, so a bare
 *  basename here is a live reference, not the `test-pin` trap the readRootRel ratchet documents). */
const FORMER_CARRIERS_NOTE =
  "codebuddy-stage1-selfcheck.ts (readText), host-parity-check.ts (readText), " +
  "host-doctor.ts (readText), shell-exec-bench.ts (readTextFile)";

// ── the structural, name-agnostic predicate ─────────────────────────────────────────────────────────

/** Body text of the brace block whose `{` sits at `open`, by brace matching (string/comment naive —
 *  this shape carries no braces inside strings and the carriers are comment-free one-liners/blocks). */
function blockAt(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return source.slice(open);
}

/** Both definition forms, so the ratchet does not depend on which style a future carrier picks. */
const DEFINITIONS = [
  /\bfunction\s+(\w+)\s*\(([^)]*)\)[^{;]*\{/g,
  /\b(?:const|let|var)\s+(\w+)\s*=\s*\(([^)]*)\)\s*(?::[^=]{0,80})?=>\s*\{/g,
];

/** Whitespace / semicolon / quote-style insensitive form of a body, with the parameter renamed to
 *  `P` so that `readText(p)` and `readText(file)` compare equal. */
function normalizeBody(body, param) {
  return body
    .replace(/\/\/[^\n]*/g, "")
    .replace(/['"`]utf8['"`]/g, "UTF8")
    .replace(new RegExp(`\\b${param}\\b`, "g"), "P")
    .replace(/;/g, "")
    .replace(/\s+/g, "");
}

/** THE SHAPE: `{ try { return fs.readFileSync(P, utf8) } catch { return null } }` */
const SHAPE =
  "{try{returnfs.readFileSync(P,UTF8)}catch{returnnull}}" +
  // the `catch (err)` spelling is the same class — an UNUSED binding does not change the contract
  "";
const CATCH_BOUND_SHAPE =
  "{try{returnfs.readFileSync(P,UTF8)}catch(err){returnnull}}";

/** Names of functions in `source` that ARE a private UTF-8 read-or-null helper. */
function privateNullReaders(source) {
  const found = [];
  for (const re of DEFINITIONS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(source))) {
      const [, name, params] = m;
      // exactly one parameter, typed `: string` or untyped — destructured/0/2-arg forms are not this
      const oneParam = params.split(",").map((s) => s.trim()).filter(Boolean);
      if (oneParam.length !== 1) continue;
      const param = oneParam[0].replace(/:.*$/, "").trim();
      if (!/^[A-Za-z_$][\w$]*$/.test(param)) continue;
      const normalized = normalizeBody(blockAt(source, m.index + m[0].length - 1), param);
      if (normalized === SHAPE || normalized === CATCH_BOUND_SHAPE) found.push(name);
    }
  }
  return found;
}

/** Files under plugin/scripts that CALL the shared reader (the definition site excluded: the regex
 *  below would otherwise match `export function readFileOrNull(` itself). */
function readFileOrNullCallers() {
  return scriptTsFiles().filter((f) => f !== DEF_SITE && /\breadFileOrNull\s*\(/.test(sourceOf(f)));
}

// ── AC1 — the single source (the ratchet: a redefinition turns this RED) ─────────────────────────────

test("AC1 — the shared reader has exactly ONE definition site (gate-script-base.ts)", () => {
  // Name-agnostic on purpose: `host-resource-adapter.ts` happens to define a TWO-ARG
  // `readFileOrNull(dir, file)` that is a DIFFERENT contract (path.join + .trim()), so a test keyed
  // on the NAME would report a duplicate that does not exist — and would miss a renamed copy that
  // does. The invariant is the BODY: exactly one file may define this shape.
  const defs = scriptTsFiles().filter((f) => privateNullReaders(sourceOf(f)).length > 0);
  assert.deepEqual(
    defs,
    [DEF_SITE],
    `the read-UTF-8-or-null body must be DEFINED in exactly ${DEF_SITE}; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
  assert.match(
    sourceOf(DEF_SITE),
    /\bexport function readFileOrNull\(/,
    "…and that one definition must be the EXPORTED shared reader (not a private helper in the same file)",
  );
});

test("AC1 — no plugin/scripts source defines a private read-UTF-8-or-null helper", () => {
  const offenders = scriptTsFiles()
    .filter((f) => f !== DEF_SITE) // the shared home DEFINES this shape; it is the one allowed carrier
    .map((f) => [f, privateNullReaders(sourceOf(f))])
    .filter(([, names]) => names.length > 0)
    .map(([f, names]) => `${f}: ${names.join(", ")}`);
  assert.deepEqual(
    offenders,
    [],
    "the read-UTF-8-or-null body must have exactly one home (gate-script-base.readFileOrNull); " +
      `still privately defined in: ${offenders.join(" | ") || "none"}`,
  );
});

// ── AC2 — the shared reader is CONSUMED, not merely defined ──────────────────────────────────────────

// Derived from the tree rather than listed by name: a hardcoded list could not tell "four" from
// "the list no longer matches the tree", while a tree-derived count drops when a migrated carrier
// disappears (and the same invariant — the class stays closed as the tree evolves — keeps holding).
test("AC2 — the shared reader is genuinely consumed by the migrated sites", () => {
  const callers = readFileOrNullCallers();
  assert.ok(
    callers.length >= 4,
    "readFileOrNull must be CALLED, not just imported (an import alone is inert): the finding named " +
      `three private copies and the 硬规则⑤b sweep found a fourth, so ≥4 migrated sites must consume it ` +
      `(${FORMER_CARRIERS_NOTE}). Found ${callers.length}: ${callers.join(", ") || "none"}`,
  );
});

// ── AC2 — the negative control (both directions, on fixtures) ────────────────────────────────────────

test("AC2 — the predicate can take BOTH values (硬规则 2 negative control)", () => {
  // The VERBATIM retired bodies for all four carriers — these MUST read as private copies.
  const retired = {
    "readText (codebuddy-stage1-selfcheck, retired — single-quote one-liner, no semicolons)": `
function readText(p: string): string | null { try { return fs.readFileSync(p, 'utf8') } catch { return null } }
`,
    "readText (host-parity-check, retired — multi-line)": `
function readText(p: string): string | null {
  try { return fs.readFileSync(p, 'utf8') } catch { return null }
}
`,
    "readText (host-doctor, retired — the file-named parameter spelling)": `
function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}
`,
    "readTextFile (shell-exec-bench, retired — double quotes + semicolons)": `
function readTextFile(p: string): string | null {
  try { return fs.readFileSync(p, "utf8"); } catch { return null; }
}
`,
    "renamed copy (a new name must NOT hide it)": `
function loadOrNull(p: string): string | null { try { return fs.readFileSync(p, 'utf8') } catch { return null } }
`,
    "arrow-form copy (definition style must NOT hide it)": `
const readOrNull = (p: string) => { try { return fs.readFileSync(p, 'utf8') } catch { return null } };
`,
    "bound-catch copy (an unused catch binding is the same contract)": `
function readOrNull(p: string): string | null { try { return fs.readFileSync(p, 'utf8') } catch (err) { return null } }
`,
  };
  for (const [label, src] of Object.entries(retired)) {
    assert.notDeepEqual(privateNullReaders(src), [], `${label} must read as a private null-reader`);
  }

  // What replaced them, plus four look-alikes that are NOT this class — so the predicate is not
  // merely "any function mentioning readFileSync".
  const adopted = {
    "carrier (adopted — the shared reader, called)": `
function readAgents(root: string): string {
  const agents = readFileOrNull(path.join(root, 'AGENTS.md')) || '';
  return agents;
}
`,
    "readFileSafe's \"\"-on-error twin (a DIFFERENT contract — 硬规则 3b)": `
function readFileSafe(p: string): string { try { return fs.readFileSync(p, 'utf8') } catch { return '' } }
`,
    "existsSync-guarded reader (shape arm)": `
function readMaybe(p: string | undefined): string | null {
  if (!p) return null;
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}
`,
    "read-then-parse (a reader PLUS a judgement is a different entity)": `
function readJson(p: string): unknown | null { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return null } }
`,
    "two-parameter form is not this shape (signature arm)": `
function readJoined(dir: string, file: string): string | null { try { return fs.readFileSync(path.join(dir, file), 'utf8') } catch { return null } }
`,
  };
  for (const [label, src] of Object.entries(adopted)) {
    assert.deepEqual(privateNullReaders(src), [], `${label} must NOT read as a private null-reader`);
  }
});

// ── AC2 — semantics: null is a VALUE, not "" (the reason the shared home had to carry a null arm) ────

test("AC2 — readFileOrNull keeps absent/unreadable DISTINCT from empty", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "readfileornull-"));
  try {
    const present = path.join(dir, "present.txt");
    const empty = path.join(dir, "empty.txt");
    fs.writeFileSync(present, "hello\n");
    fs.writeFileSync(empty, "");
    const absent = path.join(dir, "absent.txt");

    assert.equal(readFileOrNull(present), "hello\n");
    assert.equal(readFileOrNull(empty), "", "an EMPTY file is a reading, not an absence");
    assert.equal(readFileOrNull(absent), null, "an ABSENT file is null, never \"\"");

    // 硬规则 3b: on the absence arm the two readers must be DISTINGUISHABLE — `""` and "absent" are
    // the same value under readFileSafe, which is exactly why a null arm exists.
    assert.equal(readFileSafe(absent), "");
    assert.notEqual(readFileOrNull(absent), readFileSafe(absent));

    // A directory is the portable UNREADABLE path (EISDIR): null, and the underlying read really
    // throws — asserted by running it, not by construction (硬规则 2/4).
    assert.equal(fs.existsSync(dir), true);
    assert.throws(() => fs.readFileSync(dir, "utf8"));
    assert.equal(readFileOrNull(dir), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
