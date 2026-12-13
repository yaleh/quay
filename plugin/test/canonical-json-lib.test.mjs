// @test-group engine
// canonical-json-lib.test.mjs — the standing guard for plugin/scripts/canonical-json-lib.ts.
//
// The finding (routine `architecture-analysis`, runId `architecture-analysis-1797168336872`,
// concept_key `architecture-analysis|dup-canonical-json-five-implementations-three-semantics`,
// verdict `confirmed`): FIVE bodies under plugin/scripts were all called "canonical JSON" while
// implementing THREE different contracts — two byte-identical recursive-sort pairs (A), a
// byte-equivalent hand-rolled `json.dumps(sort_keys=True)` pair (B), and one top-level-only sort
// that DOCUMENTED ITSELF as "canonical JSON bytes" (C). A and B already hash the same record to
// different digests whenever it carries an `undefined`, so a third contract under the same name
// made the name carry no meaning. The extraction gives each contract its own name in ONE home.
//
// WHAT THIS FILE PINS, and why each half is here:
//
//   1. ONE DEFINITION PER FAMILY (position-based). A family-wide sweep of plugin/scripts asserts
//      each body exists exactly once, in the shared lib. A structural predicate on purpose — the
//      retired carriers spelled the same body with different identifiers, so a name scan would
//      miss a copy that a rename hid.
//   2. EXTRACTED, NOT DELETED. Each former carrier must IMPORT the symbol it now uses; deleting a
//      private body without importing the shared one would satisfy (1) while proving nothing.
//   3. THE NAMES MEAN SOMETHING. A drops `undefined` object keys, B renders them as `null`, and C
//      sorts the top level only. Both directions are asserted: a suite that only checked "the JSON
//      round-trips" would pass with all three collapsed into one function.
//   4. THE RECEIPT DIGEST IS FROZEN. `manifestRefForReceipt`'s hash for a fixed manifest is pinned
//      to the literal the pre-extraction code produced. This is the reason C was NOT deepened: a
//      deep sort would re-hash every receipt already bound under DIR-124-B, and that needs a
//      versioned migration. The pin is what makes "we chose not to" checkable instead of asserted.
//   5. THE PREDICATES TAKE BOTH VALUES (硬规则 2 / 3b). The retired bodies are dry-run through every
//      predicate; the deliberately-divergent neighbours are asserted NOT to match. A predicate that
//      only ever reads "no copy here" on a tree that already has none is an echo.
//
// HONEST BOUNDARY. Predicates (1) key on the two shapes the finding named plus the arrow form the
// 5b sweep turned up (execution-policy.ts's local `sortValue`); they do not match proposal-
// convergence.ts's retired `_canonicalJSON`, whose sorted-keys local and object/array/primitive
// arms are a third spelling. That carrier is therefore pinned by DECLARATION (test 2's `gone`
// half) rather than by the structural sweep, and the lib's own `shallowSortedJson` is the only
// implementation left that the sweep sees.
//
// Run: scripts/test.sh plugin/test/canonical-json-lib.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  canonicalJson,
  canonicalJsonNullLeaves,
  canonicalValue,
  shallowSortedJson,
} from "../scripts/canonical-json-lib.ts";
// The comment mask, not a hand-rolled stripper: this scan must judge CODE positions (硬规则 2), and
// the retired bodies are quoted verbatim in the headers of several files.
import { codeOnlyText } from "../scripts/source-text-lib.ts";
// The REAL receipt binder: half the point of pin 4 is that the digest comes out of production code.
import { manifestRefForReceipt } from "../scripts/build-evidence-manifest.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(__dirname, "..", "scripts");
const LIB = "canonical-json-lib.ts";

const strip = (s) => s.replace(/\s+/g, "");
function scriptTsFiles() {
  return fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith(".ts"));
}
/** CODE-ONLY source, comments blanked (line structure preserved) — for import statements, where the
 *  identifier boundary matters. */
function rawCodeOf(rel) {
  return codeOnlyText(fs.readFileSync(path.join(SCRIPTS_DIR, rel), "utf8"));
}
/** CODE-ONLY, whitespace-stripped source: a comment cannot satisfy (or trip) a predicate. */
function codeOf(rel) {
  return strip(rawCodeOf(rel));
}

// ── the three predicates (structural, identifier-agnostic) ───────────────────────────────────────
//
// A: recursion over `Array.isArray(X)` → `X.map(F)` feeding an object built by iterating
//    `Object.keys(X).sort()`, with the base case returning X itself. Braces around the inner `for`
//    body are OPTIONAL because the retired carriers disagreed about them (the two copies had none,
//    execution-policy.ts's arrow had none either but was wrapped in `const sortValue = (…) => {…}`).
const A_RE =
  /if\(Array\.isArray\((\w+)\)\)return\1\.map\((\w+)\);if\(\1&&typeof\1==="object"\)\{const(\w+):Record<string,unknown>=\{\};for\(const(\w+)ofObject\.keys\(\1asRecord<string,unknown>\)\.sort\(\)\)\{?\3\[\4\]=\2\(\(\1asRecord<string,unknown>\)\[\4\]\);?\}?return\3;\}return\1;/;

// B: a hand-rolled serializer emitting `"key":<fn>(<obj>[key])` pairs — never `JSON.stringify(obj)`,
// which is what makes the `undefined`-as-`null` arm (the `?? null` base case) expressible.
const B_RE = /`\$\{JSON\.stringify\((\w+)\)\}:\$\{(\w+)\((\w+)\[\1\]\)\}`/;

// C: a bare top-level sorted-copy loop (`for (const k of Object.keys(X).sort()) out[k] = X[k]`).
const C_RE =
  /for\(const(\w+)ofObject\.keys\((\w+)\)\.sort\(\)\)\{?(\w+)\[\1\]=(?:\(\2asRecord<string,unknown>\)|\2)\[\1\];?\}?/;

function definitions(re) {
  return scriptTsFiles().filter((f) => re.test(codeOf(f))).sort();
}

// ── 5: the predicates take BOTH values ───────────────────────────────────────────────────────────
//
// KNOWN-TRUE samples: the retired bodies, verbatim from `develop` before the extraction.
const A_SAMPLES = [
  // dispatch-gap-profile.ts:177 (byte-identical twin at execution-throughput-profile.ts:266)
  `function canonicalValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicalValue);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      out[k] = canonicalValue((v as Record<string, unknown>)[k]);
    }
    return out;
  }
  return v;
}`,
  // execution-policy.ts:130 (the 5b-sweep carrier — arrow form, brace-less inner for)
  `const sortValue = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortValue);
    if (v && typeof v === "object") {
      const o: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) o[k] = sortValue((v as Record<string, unknown>)[k]);
      return o;
    }
    return v;
  };`,
];
const B_SAMPLES = [
  // develop-deliver-python-steps.ts:123
  `function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return \`[\${v.map(canonicalJson).join(",")}]\`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return \`{\${Object.keys(o)
      .sort()
      .map((k) => \`\${JSON.stringify(k)}:\${canonicalJson(o[k])}\`)
      .join(",")}}\`;
  }
  return JSON.stringify(v ?? null);
}`,
  // experiment-manifest.ts:167
  `export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return \`[\${value.map(canonicalJson).join(",")}]\`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return \`{\${keys.map((k) => \`\${JSON.stringify(k)}:\${canonicalJson(obj[k])}\`).join(",")}}\`;
}`,
];
const C_SAMPLES = [
  // build-evidence-manifest.ts:242 (inside manifestRefForReceipt)
  `const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(manifest).sort()) {
    sorted[key] = (manifest as Record<string, unknown>)[key];
  }`,
];

// KNOWN-FALSE samples: neighbours that must NOT be folded — a racthet that reds on legitimate code
// gets "fixed" by weakening it.
const NEGATIVE_SAMPLES = {
  // gate-script-base.ts's serializeSortedJson: TWO levels, and deliberately so (its own ratchet
  // pins it as the single source of that different contract).
  twoLevel: `const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) {
    const v = source[key];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const nested: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) {
        nested[k] = (v as Record<string, unknown>)[k];
      }
      sorted[key] = nested;
    } else {
      sorted[key] = v;
    }
  }
  return JSON.stringify(sorted);`,
  // checker-mutation-check.ts's inline pair formatter: a template that emits `"k":<json>` — a
  // JSON.stringify CALL on the value, not a recursive serializer, so it is not family B.
  pairFormatter: `.map(([n, r]) => \`\${JSON.stringify(n)}:\${JSON.stringify(r)}\`)`,
  // a plain sorted-key iteration that serializes nothing — not family C.
  keyList: `for (const id of Object.keys(firstFor).sort()) { ctx.push(id); }`,
};

test("5 — the family predicates take BOTH values on fixtures (not green-only reading)", () => {
  for (const [i, s] of A_SAMPLES.entries()) {
    assert.match(strip(s), A_RE, `A predicate MISSED retired body sample #${i + 1}`);
  }
  for (const [i, s] of B_SAMPLES.entries()) {
    assert.match(strip(s), B_RE, `B predicate MISSED retired body sample #${i + 1}`);
  }
  for (const [i, s] of C_SAMPLES.entries()) {
    assert.match(strip(s), C_RE, `C predicate MISSED retired body sample #${i + 1}`);
  }
  for (const [name, s] of Object.entries(NEGATIVE_SAMPLES)) {
    for (const [fam, re] of [["A", A_RE], ["B", B_RE], ["C", C_RE]]) {
      // `keyList` is a legitimate C-shaped iteration with no copy; it may match nothing at all.
      assert.doesNotMatch(strip(s), re, `negative sample ${name} must NOT match family ${fam}`);
    }
  }
  // The `gone` predicates of test 2 get the same both-values treatment: each must MATCH the retired
  // declaration it exists to keep out, or a silently reintroduced copy would read as clean.
  const goneSamples = [
    [/constsortValue=/, "const sortValue = (v: unknown): unknown => {"],
    [/function_canonicalJSON\(/, "function _canonicalJSON(obj) {"],
  ];
  for (const [i, [re, s]] of goneSamples.entries()) {
    assert.match(strip(s), re, `gone predicate #${i + 1} missed the retired declaration it guards`);
  }
});

// ── 1: one definition per family, in the shared home ─────────────────────────────────────────────
for (const [family, re] of [["A", A_RE], ["B", B_RE], ["C", C_RE]]) {
  test(`1 — family ${family} is defined exactly ONCE under plugin/scripts, in ${LIB}`, () => {
    assert.deepEqual(
      definitions(re),
      [LIB],
      `family ${family} must have its single definition in ${LIB}; found: ${definitions(re).join(", ") || "none"}`,
    );
  });
}

// ── 2: extracted, not deleted ────────────────────────────────────────────────────────────────────
//
// `symbol`: the export each carrier must import. `gone`: the DECLARATION that must no longer exist
// in that file (for the two carriers whose retired spelling the structural sweep cannot see).
const CARRIERS = [
  { file: "dispatch-gap-profile.ts", symbol: "canonicalJson" },
  { file: "execution-throughput-profile.ts", symbol: "canonicalValue" },
  { file: "execution-policy.ts", symbol: "canonicalJson", gone: /constsortValue=/ },
  { file: "develop-deliver-python-steps.ts", symbol: "canonicalJsonNullLeaves" },
  { file: "experiment-manifest.ts", symbol: "canonicalJsonNullLeaves" },
  { file: "build-evidence-manifest.ts", symbol: "shallowSortedJson" },
  { file: "proposal-convergence.ts", symbol: "shallowSortedJson", gone: /function_canonicalJSON\(/ },
];

test("2 — every former carrier IMPORTS its contract from the shared lib (not merely deleted)", () => {
  const missing = [];
  for (const { file, symbol, gone } of CARRIERS) {
    const code = codeOf(file);
    const imported = new RegExp(
      `import\\s*\\{[^}]*\\b${symbol}\\b[^}]*\\}\\s*from\\s*"\\./canonical-json-lib\\.ts"`,
    ).test(rawCodeOf(file));
    if (!imported) missing.push(`${file} (no import of ${symbol})`);
    if (gone && gone.test(code)) missing.push(`${file} (retired declaration still present: ${gone})`);
  }
  assert.deepEqual(missing, [], `carriers not wired to ${LIB}:\n  ${missing.join("\n  ")}`);
});

// ── 3: the names carry the differences (both directions) ─────────────────────────────────────────
test("3 — A drops an undefined object key; B renders it null; the two disagree on the same record", () => {
  const record = { z: undefined, a: 1 };
  assert.equal(canonicalJson(record), '{"a":1}', "A must DROP the undefined-valued key");
  assert.equal(canonicalJsonNullLeaves(record), '{"a":1,"z":null}', "B must render it as null");
  assert.notEqual(canonicalJson(record), canonicalJsonNullLeaves(record), "A and B are NOT interchangeable");
  // The plain JSON.stringify base case both share, to show A is JSON.stringify semantics, not a bug.
  assert.equal(canonicalJson(record), JSON.stringify(record));
});

test("3 — C sorts the TOP LEVEL only; the deep variant sorts every level", () => {
  const nested = { b: { z: 1, y: 2 }, a: 1 };
  assert.equal(shallowSortedJson(nested), '{"a":1,"b":{"z":1,"y":2}}', "C must leave the nested order alone");
  assert.equal(canonicalJson(nested), '{"a":1,"b":{"y":2,"z":1}}', "A must sort the nested keys too");
  assert.notEqual(shallowSortedJson(nested), canonicalJson(nested), "C is NOT canonical JSON");
});

test("3 — arrays keep their order in both deep variants (the producers sort their own arrays)", () => {
  const v = { xs: ["z", "a"], ys: [{ b: 1, a: 2 }] };
  assert.equal(canonicalJson(v), '{"xs":["z","a"],"ys":[{"a":2,"b":1}]}');
  assert.equal(canonicalJsonNullLeaves(v), '{"xs":["z","a"],"ys":[{"a":2,"b":1}]}');
  assert.deepEqual(canonicalValue([3, 1, 2]), [3, 1, 2]);
});

// ── 4: the receipt digest is FROZEN at the pre-extraction value ──────────────────────────────────
test("4 — manifestRefForReceipt still hashes to the pre-extraction literal (C was not deepened)", () => {
  const manifest = {
    schemaVersion: "1",
    runIdentity: { milestoneId: "M238", taskIds: ["T1"], composite: false, attempt: 1, sessionId: "sess-1" },
    buildAdmissionRef: null,
    baseCommit: "def456",
    candidateCommit: "abc123",
    changedFiles: [],
    testsRun: [],
    plannedAcEvidence: [],
    acEvidence: [],
    runtimeEvidence: [],
    deferredOrUnmet: [],
    iterationArtifactRefs: [],
  };
  const ref = manifestRefForReceipt(manifest, "manifest.json");
  // Produced by the retired inline body (`sort top-level keys → JSON.stringify → sha256`) on
  // 2026-12-13, before the extraction. A deep sort yields a DIFFERENT hash, which is exactly the
  // migration this task declined to perform silently.
  assert.equal(ref.hash, "8dab48c474a5421ddb8d50c33635b4e68d37ef8756c7247c3e73323fdab6725b");
  assert.notEqual(
    createHash("sha256").update(canonicalJson(manifest)).digest("hex"),
    ref.hash,
    "the deep variant must hash differently — otherwise pin 3 would be vacuous",
  );
});
