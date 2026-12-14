// @test-group engine
// gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.test.mjs — semantic-dedup-scan
// finding `fmtnum-sentinel-formatter-pair` (runId `semantic-dedup-scan-1797254740574`, dupKind
// `byte-identical-body`, verdict `real-duplication`) named TWO byte-identical formatter pairs under
// one concept key:
//
//   (1) the NOT_EVALUATED sentinel formatter
//       plugin/scripts/relaxed-dispatch-ledger.ts:525   function fmtNum(v: MaybeNum, digits = 1)
//       plugin/scripts/touches-relax-tighten.ts:150     function fmt   (v: MaybeNum, digits = 3)
//         return v === NOT_EVALUATED ? NOT_EVALUATED : v.toFixed(digits);
//       → byte-identical; the ONLY difference is the DEFAULT digit count, and a default is a
//         PARAMETER, not a behaviour. Merged into `duration-report.ts` → `fmtMaybeNum(v, digits)`.
//
//   (2) the two-decimal / "not available" formatter
//       plugin/scripts/psi-failure-correlation-check.ts:334   … : "  n/a"
//       plugin/scripts/psi-window-join.ts:183                 … : "n/a"
//         return Number.isFinite(n) ? n.toFixed(2) : <fallback>;
//       → identical modulo the fallback literal's leading spaces, which the first caller needs
//         because it pads every cell to a fixed column width. Merged into `psi-window-join.ts` →
//         `fmtFixed2(n, notAvailable)`, with the pad passed in: BOTH callers render the same bytes.
//
// The finding's `suggestedAction` is "merge the two sentinel formatters; leave the four fmtMs (four
// incompatible output ladders)" — so this file pins BOTH named pairs and NONE of the fmtMs.
//
// WHAT THIS PINS — the CLASS, not the named call sites (the same shape as its siblings
// `gap-routine-semantic-dedup-scan-requested-model-byte-identical.test.mjs` and
// `gap-routine-semantic-dedup-scan-read-file-join-root-pair.test.mjs`): `plugin/scripts` carries ZERO
// private copies of either formatter, and the ONE shared home is what every former carrier calls.
//
// The predicates are STRUCTURAL and NAME-AGNOSTIC: they key on the EXPRESSION SHAPE (and, for the
// sentinel, also on the if/return spelling of the same decision) — never on the identifier, the
// parameter names, or the declaration form. A rename, a switch to a `const` arrow, an
// `if (… === NOT_EVALUATED) return …` rewrite, or moving the pad back into the literal cannot hide a
// private copy.
//
// ⛔ WHY THE NEGATIVE HALF MATTERS (硬规则 2 / 3b): a predicate that only ever reads "no private copy
// here" against a tree that already has none is an echo — it cannot take a false value, so it proves
// nothing. Both directions are therefore exercised on fixtures below: the VERBATIM retired bodies (in
// every adopted spelling) must read as private copies, and the sibling ladders the finding told us to
// LEAVE ALONE (`fmtMs`, the null-policy formatter, the percent-suffixed inline, `fmtRunDelay`) plus a
// comment mention must not.
//
// Run: node --test plugin/test/gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fmtMaybeNum } from "../scripts/duration-report.ts";
import { fmtFixed2 } from "../scripts/psi-window-join.ts";
import { NOT_EVALUATED } from "../scripts/dist-stats.ts";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(__dirname, "..", "scripts");

/** The ONE home of the merged sentinel formatter. */
const SENTINEL_DEF_SITE = "duration-report.ts";
/** The ONE home of the merged two-decimal formatter. */
const FIXED2_DEF_SITE = "psi-window-join.ts";

/** The carriers the finding named. They are ALIVE (production modules), and the assertions below
 *  DERIVE the consumer list from the tree: if one is deleted or renamed, this fails with a name. */
const SENTINEL_FORMER_CARRIERS = ["relaxed-dispatch-ledger.ts", "touches-relax-tighten.ts"];
const FIXED2_FORMER_CARRIERS = ["psi-failure-correlation-check.ts"]; // psi-window-join.ts is the def site

function scriptTsFiles() {
  return fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith(".ts"));
}

function sourceOf(rel) {
  return fs.readFileSync(path.join(SCRIPTS_DIR, rel), "utf8");
}

/** Comment-masked source (硬规则 2): a body QUOTED in a comment — and this file's own header quotes
 *  the retired ones — is not a declaration. `codeOnlyText` preserves offsets and line numbers. */
function codeOf(rel) {
  return codeOnlyText(sourceOf(rel));
}

// ── the structural, name-agnostic predicates ─────────────────────────────────────────────────────────
//
// Form A — the ternary, which is how BOTH retired sentinel copies were written. `<ident>.toFixed(…)`
// as the false branch (NOT a template, NOT a suffixed string) with the sentinel itself as the true
// branch.
const SENTINEL_TERNARY_SHAPE =
  /===\s*NOT_EVALUATED\s*\?\s*(?:NOT_EVALUATED|["'`]NOT-EVALUATED["'`])\s*:\s*[A-Za-z_$][\w$]*\s*\.toFixed\(/;

// Form B — the same decision spelled as an early return: compare the SAME binding to the sentinel,
// return the sentinel, then return that binding at fixed precision. The backreference ties the two
// reads to one binding, so `fmtMs` (`return \`${s.toFixed(…)}s\`` — a template with a unit suffix,
// after a `/1000` conversion) is NOT this shape: it is a different output ladder.
const SENTINEL_EARLY_RETURN_SHAPE =
  /if\s*\(\s*([A-Za-z_$][\w$]*)\s*===\s*NOT_EVALUATED\s*\)\s*return\s+(?:NOT_EVALUATED|["'`]NOT-EVALUATED["'`])\s*;?[\s\S]{0,120}?return\s+\1\.toFixed\(/;

/** True when `code` (comment-masked) carries the sentinel formatter in ANY spelling. */
function carriesSentinelFormatter(code) {
  return SENTINEL_TERNARY_SHAPE.test(code) || SENTINEL_EARLY_RETURN_SHAPE.test(code);
}

// The two-decimal / "not available" shape: a finiteness test on a binding, that binding rendered at
// EXACTLY two decimals, else a STRING fallback (any padding). `fmtRunDelay` is excluded by the
// backreference + the `toFixed(2)`: it switches on magnitude and renders µs/ms templates instead.
const FIXED2_SHAPE =
  /Number\.isFinite\(\s*([A-Za-z_$][\w$]*)\s*\)\s*\?\s*\1\.toFixed\(\s*2\s*\)\s*:\s*["'`][^"'`]*n\/a["'`]/;

/** True when `code` (comment-masked) carries the two-decimal-or-"n/a" fallback in ANY spelling. */
function carriesFixed2Formatter(code) {
  return FIXED2_SHAPE.test(code);
}

// ── AC1 — the single sources (the ratchet: a redefinition turns this RED) ────────────────────────────

test("AC1 — the sentinel formatter is carried by exactly ONE plugin/scripts file", () => {
  const offenders = scriptTsFiles().filter((f) => carriesSentinelFormatter(codeOf(f)));
  assert.deepEqual(
    offenders,
    [SENTINEL_DEF_SITE],
    `the NOT_EVALUATED sentinel formatter must have exactly one home (${SENTINEL_DEF_SITE}.fmtMaybeNum); ` +
      `carried elsewhere by: ${offenders.filter((f) => f !== SENTINEL_DEF_SITE).join(", ") || "none"}`,
  );
});

test("AC1 — the two-decimal formatter is carried by NOBODY (its one home takes the fallback as a parameter)", () => {
  const offenders = scriptTsFiles().filter((f) => carriesFixed2Formatter(codeOf(f)));
  assert.deepEqual(
    offenders,
    [],
    `the number-or-"n/a" formatter must exist only as ${FIXED2_DEF_SITE}.fmtFixed2(n, notAvailable); ` +
      `a hardcoded fallback literal survives in: ${offenders.join(", ") || "none"}`,
  );
});

test("AC1 — each shared formatter is declared exactly once, and its varying dimension is a REQUIRED parameter", () => {
  for (const [name, defSite] of [
    ["fmtMaybeNum", SENTINEL_DEF_SITE],
    ["fmtFixed2", FIXED2_DEF_SITE],
  ]) {
    const defs = scriptTsFiles().filter((f) => new RegExp(`\\bfunction\\s+${name}\\s*\\(`).test(codeOf(f)));
    assert.deepEqual(defs, [defSite], `${name} must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`);

    // The merge's whole point: the dimension the copies differed by is a PARAMETER. A default would
    // silently hand one former caller the other's rendering — exactly what the finding called "not a
    // behaviour".
    const decl = codeOf(defSite).match(new RegExp(`function\\s+${name}\\s*\\(([^)]*)\\)`));
    assert.ok(decl, `${name}'s declaration must be findable in ${defSite}`);
    assert.ok(
      !decl[1].includes("="),
      `${name}'s parameters must carry no default (found "${decl[1].trim()}"); every call site states its own rendering`,
    );
  }
});

// ── AC2 — the shared formatters are genuinely CONSUMED, not merely defined ───────────────────────────
//
// ⛔ WHY THE CONSUMERS ARE DERIVED FROM THE TREE INSTEAD OF LISTED AS A COUNT. A hardcoded "2" cannot
// tell "both former carriers consume it" from "the list no longer matches the tree". Reading each
// carrier's own source and requiring BOTH an import naming the helper from the shared home AND a call
// to it means deleting a carrier (or leaving one on a private copy) turns this RED with a named file.
test("AC2 — every former carrier imports its shared formatter from the shared home AND calls it", () => {
  const cases = [
    ...SENTINEL_FORMER_CARRIERS.map((rel) => ({ rel, name: "fmtMaybeNum", home: SENTINEL_DEF_SITE })),
    ...FIXED2_FORMER_CARRIERS.map((rel) => ({ rel, name: "fmtFixed2", home: FIXED2_DEF_SITE })),
  ];
  const missing = [];
  let consumers = 0;
  for (const { rel, name, home } of cases) {
    const p = path.join(SCRIPTS_DIR, rel);
    if (!fs.existsSync(p)) {
      missing.push(`${rel}: file is GONE (update this test's carrier list)`);
      continue;
    }
    const code = codeOf(rel);
    const importsIt = new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*["'][^"']*${home.replace(".", "\\.")}["']`).test(code);
    const callsIt = new RegExp(`\\b${name}\\s*\\(`).test(code);
    if (!importsIt || !callsIt) {
      missing.push(`${rel}: import=${importsIt} call=${callsIt}`);
      continue;
    }
    consumers++;
  }
  assert.deepEqual(
    missing,
    [],
    `every former carrier must import AND call its shared formatter (an import alone is inert): ${missing.join(" | ")}`,
  );
  assert.ok(
    consumers >= SENTINEL_FORMER_CARRIERS.length + FIXED2_FORMER_CARRIERS.length,
    `the finding named four byte-identical carrier bodies, so ≥${SENTINEL_FORMER_CARRIERS.length + FIXED2_FORMER_CARRIERS.length} consumers must exist; found ${consumers}`,
  );
});

// ── AC2 — the negative control (both directions, on fixtures) ────────────────────────────────────────

test("AC2 — both predicates can take BOTH values (硬规则 2 negative control)", () => {
  // The VERBATIM retired bodies and their equivalent spellings — these MUST read as private copies.
  const retiredSentinel = {
    "the finding's body (relaxed-dispatch-ledger, retired)": `
function fmtNum(v: MaybeNum, digits = 1): string {
  return v === NOT_EVALUATED ? NOT_EVALUATED : v.toFixed(digits);
}`,
    "the finding's body (touches-relax-tighten, retired)": `
function fmt(v: MaybeNum, digits = 3): string {
  return v === NOT_EVALUATED ? NOT_EVALUATED : v.toFixed(digits);
}`,
    "renamed params + const arrow (names and form must NOT hide it)": `
const render = (value: MaybeNum, decimals = 2): string =>
  value === NOT_EVALUATED ? NOT_EVALUATED : value.toFixed(decimals);`,
    "early-return spelling (a rewrite must NOT hide it)": `
function render(value: MaybeNum, decimals: number): string {
  if (value === NOT_EVALUATED) return NOT_EVALUATED;
  return value.toFixed(decimals);
}`,
    "sentinel re-spelled as the string literal": `
function render(value: MaybeNum): string {
  return value === NOT_EVALUATED ? "NOT-EVALUATED" : value.toFixed(1);
}`,
  };
  for (const [label, src] of Object.entries(retiredSentinel)) {
    assert.equal(carriesSentinelFormatter(src), true, `${label} must read as a private sentinel formatter`);
  }

  // What replaced them, plus the sibling ladders the finding EXPLICITLY left alone. If any of these
  // read as a copy, the ratchet would demand a merge the finding did not ask for.
  const notSentinel = {
    "adopted — a call, no sentinel arithmetic": `
  L.push(\`median worker-min: \${fmtMaybeNum(r.relaxed.workerMinutesMedian, 1)}\`);`,
    "fmtMs (duration-report) — ms→s conversion, magnitude-dependent rounding, unit suffix": `
function fmtMs(v: MaybeNum): string {
  if (v === NOT_EVALUATED) return NOT_EVALUATED;
  const s = v / 1000;
  return \`\${s.toFixed(s >= 100 ? 0 : 1)}s\`;
}`,
    "defect-latency-pair — NULL policy, fixed 1 digit, no digits parameter": `
function fmt(v: number | null): string {
  return v === null ? String(NOT_EVALUATED) : v.toFixed(1);
}`,
    "fan-in-critical-path — percent-suffixed inline, not a formatter": `
const share = r.shareOfSteps === NOT_EVALUATED ? "NOT-EVALUATED" : \`\${r.shareOfSteps.toFixed(1)}%\`;`,
    "a comment mentioning the sentinel is not a declaration (codeOnlyText)": `
// return v === NOT_EVALUATED ? NOT_EVALUATED : v.toFixed(digits);`,
  };
  for (const [label, src] of Object.entries(notSentinel)) {
    assert.equal(carriesSentinelFormatter(codeOnlyText(src)), false, `${label} must NOT read as a private sentinel formatter`);
  }

  // The two-decimal pair: the verbatim retired bodies (BOTH padding variants) must read as copies…
  const retiredFixed2 = {
    "psi-window-join (retired, unpadded fallback)": `
function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : "n/a";
}`,
    "psi-failure-correlation-check (retired, space-padded fallback — the only difference)": `
function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : "  n/a";
}`,
    "renamed binding + template fallback": `
const render = (value) => (Number.isFinite(value) ? value.toFixed(2) : \`n/a\`);`,
  };
  for (const [label, src] of Object.entries(retiredFixed2)) {
    assert.equal(carriesFixed2Formatter(src), true, `${label} must read as a private two-decimal formatter`);
  }

  // …and the adopted form plus its neighbours must not.
  const notFixed2 = {
    "adopted — the fallback is a parameter": `
export function fmtFixed2(n: number, notAvailable: string): string {
  return Number.isFinite(n) ? n.toFixed(2) : notAvailable;
}`,
    "fmtRunDelay (left alone) — magnitude-switched unit ladder, not a 2dp renderer": `
function fmtRunDelay(ns: number): string {
  if (!Number.isFinite(ns)) return "  n/a";
  if (ns < 1_000_000) return \`\${(ns / 1000).toFixed(1)}µs\`;
  return \`\${(ns / 1_000_000).toFixed(1)}ms\`;
}`,
    "a finiteness test that renders a NUMBER fallback, not a string": `
const ratio = Number.isFinite(r) ? r.toFixed(2) : "∞";`,
    "two decimals asked of a DIFFERENT binding (backreference must not match)": `
const out = Number.isFinite(lo) ? hi.toFixed(2) : "n/a";`,
    "a comment mentioning the fallback is not a declaration (codeOnlyText)": `
// return Number.isFinite(n) ? n.toFixed(2) : "n/a";`,
  };
  for (const [label, src] of Object.entries(notFixed2)) {
    assert.equal(carriesFixed2Formatter(codeOnlyText(src)), false, `${label} must NOT read as a private two-decimal formatter`);
  }
});

// ── AC3 — behaviour: both ladders are preserved byte-for-byte ────────────────────────────────────────

test("AC3 — the sentinel is rendered verbatim, never as 0.0 / NaN / a dash", () => {
  for (const digits of [0, 1, 2, 3]) {
    assert.equal(fmtMaybeNum(NOT_EVALUATED, digits), NOT_EVALUATED, `digits=${digits}: the missing value is NOT a number`);
  }
  assert.notEqual(fmtMaybeNum(NOT_EVALUATED, 1), (0).toFixed(1), "NOT_EVALUATED must not collapse onto 0.0 (硬规则 3b)");
});

test("AC3 — `digits` is the parameter, and the merge reproduced BOTH retired default precisions exactly", () => {
  const v = 1.23456;
  // ledger's retired default (1) and tighten's retired default (3) — the two call sites' current output.
  assert.equal(fmtMaybeNum(v, 1), v.toFixed(1));
  assert.equal(fmtMaybeNum(v, 3), v.toFixed(3));
  assert.equal(fmtMaybeNum(v, 1), "1.2");
  assert.equal(fmtMaybeNum(v, 3), "1.235");
  // An integer-valued reading keeps its trailing zeros (the old bodies did too — this is a rendering
  // contract, not a "prettify" pass): the merge must not change a single byte of a report line.
  assert.equal(fmtMaybeNum(2, 1), "2.0");
  assert.equal(fmtMaybeNum(2, 3), "2.000");
});

test("AC3 — `notAvailable` is the parameter, and each former caller still prints its OWN fallback", () => {
  // The exact bytes each retired copy produced, at both padding widths.
  assert.equal(fmtFixed2(Number.NaN, "n/a"), "n/a", "psi-window-join's inline ladder is unpadded");
  assert.equal(fmtFixed2(Number.NaN, "  n/a"), "  n/a", "psi-failure-correlation-check pads for its column layout");
  assert.equal(fmtFixed2(Number.POSITIVE_INFINITY, "  n/a"), "  n/a", "∞ is not renderable at 2dp either — NOT 'Infinity'");
  assert.equal(fmtFixed2(1.23456, "  n/a"), "1.23", "two decimals, as both retired copies did");
  assert.equal(fmtFixed2(2, "n/a"), "2.00", "trailing zeros preserved");
  // ⛔ The pad must not leak: an available value is identical regardless of the fallback argument.
  assert.equal(fmtFixed2(1.23456, "n/a"), fmtFixed2(1.23456, "  n/a"), "an available value never sees the fallback");
});
